/**
 * 20261210091849_duel.sql (도전장) 을 실제 Postgres(PGlite)에서 확인한다 (모든 마이그레이션을 올린 뒤):
 *   - 권한: 표 직접 읽기 · 안쪽 함수 거절, anon 거절
 *   - 만들기: 자기 자신 · 없는 사람 · 모르는 게임 · 닫힌 게임 거절, 같은 두 사람 · 같은 게임 진행 중 1개(방향 무관), 보낸 것 5개까지
 *   - 시작: 각자 한 번 ('duel played'), 같은 시드 · 팡팡 판 번호 11~120, 남의 도전장 거절
 *   - 네 게임의 <게임>_finish_verified 도전장 갈래: 도전장에만 기록 (최고 · 주간 · 별 · 오늘의 도전 · 미션 · 해피코인 그대로), play_marks 는 남김
 *     과일 검사 실패 = 0점, 팡팡 깨지 못한 판도 점수, 상대 점수는 내 판이 끝나기 전엔 안 보임
 *   - 결과: 승 · 패 · 무승부, 3시간 지난 안 끝낸 판 = 0점, 3일 지나면 안 한 쪽 기권패 · 둘 다 안 했으면 무효, 늦은 판은 적지 않음
 *   - 알림 한 번씩 (양쪽), 목록 · 전적, 상대 목록 (나 빼고, 관리자 포함)
 *   - 보통 판 · 리그 갈래는 그대로
 *
 *   node --experimental-strip-types scripts/pg-duel.ts <pg 폴더> [마이그레이션 폴더]
 *   <pg 폴더> = @electric-sql/pglite ≥ 0.4 를 설치한 폴더 (npm i @electric-sql/pglite@0.4)
 */
import { readFileSync, readdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const argv = process.argv.slice(2).filter((a) => a !== '--');
const pgDir = resolve(argv[0] ?? '.');
const migDir = resolve(argv[1] ?? join(here, '../supabase/migrations'));
const req = createRequire(join(pgDir, 'x.js'));
const pglitePath = req.resolve('@electric-sql/pglite');
const { PGlite } = await import(pathToFileURL(pglitePath).href);
const pgcrypto = { name: 'pgcrypto', setup: async () => ({ bundlePath: pathToFileURL(join(dirname(pglitePath), 'pgcrypto.tar.gz')) }) };

type Row = Record<string, any>;
const db = new PGlite({ extensions: { pgcrypto } });
await db.exec(`
  create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls;
  grant usage on schema public to anon, authenticated, service_role;
  alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
  alter default privileges in schema public grant all on sequences to anon, authenticated, service_role;
  alter default privileges in schema public grant execute on functions to anon, authenticated, service_role;
  create schema auth; create schema extensions;
  grant usage on schema auth to anon, authenticated;
  create table auth.users (id uuid primary key default gen_random_uuid(), email text, raw_user_meta_data jsonb);
  create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
  grant execute on function auth.uid() to anon, authenticated;
  create publication supabase_realtime;
  create schema cron; create table cron.jobs (name text primary key, sched text, cmd text);
  create function cron.schedule(n text, s text, c text) returns bigint language sql as $$ insert into cron.jobs values (n, s, c) on conflict (name) do update set sched = excluded.sched, cmd = excluded.cmd returning 1::bigint $$;
  create schema net; create table net.calls (id serial, url text, headers jsonb, body jsonb);
  create function net.http_post(url text, headers jsonb, body jsonb) returns bigint language sql as $$ insert into net.calls (url, headers, body) values (url, headers, body) returning id::bigint $$;
`);
for (const f of readdirSync(migDir).filter((f) => f.endsWith('.sql')).sort()) {
  try {
    await db.exec(readFileSync(join(migDir, f), 'utf8').replace(/create extension if not exists pg_(cron|net)[^;]*;/g, ''));
  } catch (e) {
    throw new Error(`${f}: ${(e as Error).message}`);
  }
}
console.log(`마이그레이션 적용 끝 (${migDir})`);
await db.exec(`update public.app_settings set value = 'true'::jsonb where key like 'game_open:%'`);

let fails = 0;
let checks = 0;
const ok = (cond: boolean, msg: string) => {
  checks++;
  console.log(`${cond ? 'OK  ' : 'FAIL'} ${msg}`);
  if (!cond) fails++;
};
const signUp = async (login: string): Promise<string> =>
  (await db.query('insert into auth.users (email, raw_user_meta_data) values ($1, $2) returning id', [`user${login}@sia-world.local`, { nickname: login }])).rows[0].id;
async function as(uid: string | null, sql: string, params: unknown[] = [], role = 'authenticated'): Promise<any> {
  await db.exec(`reset role; select set_config('request.jwt.claim.sub', '${uid ?? ''}', false); set role ${role}`);
  try {
    return ((await db.query(sql, params)).rows as Row[])[0]?.r;
  } finally {
    await db.exec('reset role');
  }
}
async function err(uid: string | null, sql: string, params: unknown[] = [], role = 'authenticated'): Promise<string> {
  try {
    await as(uid, sql, params, role);
    return '';
  } catch (e) {
    return (e as Error).message;
  }
}
const one = async (sql: string, params: unknown[] = []): Promise<any> => ((await db.query(sql, params)).rows as Row[])[0]?.r;
const svc = (sql: string, params: unknown[] = []) => as(null, sql, params, 'service_role');
const create = (u: string, game: string, to: string) => as(u, 'select public.duel_create($1, $2) r', [game, to]);
const start = (u: string, id: string) => as(u, 'select public.duel_start($1) r', [id]);
const get = (u: string, id: string) => as(u, 'select public.duel_get($1) r', [id]);
const backdate = (table: string, run: string, sec: number) => db.query(`update public.${table} set started_at = now() - make_interval(secs => $2) where id = $1`, [run, sec]);
/** 도전장 시각을 앞당긴다 (만든 때 · 기한 · 두 쪽 시작 시각을 함께) */
const age = (id: string, sec: number) => db.query(`update public.duels set created_at = created_at - make_interval(secs => $2), expires_at = expires_at - make_interval(secs => $2),
  from_started_at = from_started_at - make_interval(secs => $2), to_started_at = to_started_at - make_interval(secs => $2) where id = $1`, [id, sec]);
const blockFinish = async (u: string, run: string, score: number) => {
  await backdate('block_runs', run, 600);
  return svc('select public.block_finish_verified($1, $2, $3, $4, $5) r', [u, run, JSON.stringify({ score, lines: 3, maxCombo: 2, moves: 20 }), score, '[]']);
};
const coinLogs = (u: string) => one('select count(*)::int r from public.sia_coin_logs where user_id = $1', [u]);

const admin = await signUp('admin');
await db.query('update public.profiles set is_admin = true where id = $1', [admin]);
const [ua, ub, uc, ud, ue, uf, ug] = await Promise.all(['a', 'b', 'c', 'd', 'e', 'f', 'g'].map((n) => signUp(`du${n}`)));

// ---------- 1. 권한 ----------
ok(/permission denied/.test(await err(null, 'select public.duel_list() r', [], 'anon')), 'anon 은 목록을 못 부름');
ok(/permission denied/.test(await err(null, `select public.duel_create('block', gen_random_uuid()) r`, [], 'anon')), 'anon 은 못 만듦');
for (const f of ["_duel_record(auth.uid(), 'block', gen_random_uuid(), 1)", '_duel_games()', "_duel_side(now(), null, now())"]) {
  ok(/permission denied/.test(await err(ua, `select public.${f} r`)), `authenticated 는 ${f} 거절`);
}
ok(/permission denied/.test(await err(ua, 'select count(*) r from public.duels')), 'duels 직접 읽기 거절');
ok(/permission denied/.test(await err(ua, `insert into public.duels (game, from_user, to_user, seed, expires_at) values ('block', auth.uid(), auth.uid(), 1, now()) returning 1 r`)), 'duels 직접 쓰기 거절');

// ---------- 2. 만들기 ----------
ok(/duel self/.test(await err(ua, `select public.duel_create('block', $1) r`, [ua])), '자기 자신에게 못 보냄');
ok(/no user/.test(await err(ua, `select public.duel_create('block', gen_random_uuid()) r`)), '없는 사람에게 못 보냄');
ok(/bad game/.test(await err(ua, `select public.duel_create('box', $1) r`, [ub])), '점수 퍼즐 넷만');
await db.exec(`update public.app_settings set value = 'false'::jsonb where key = 'game_open:block'`);
ok(/game closed/.test(await err(ua, `select public.duel_create('block', $1) r`, [ub])), '닫힌 게임은 못 만듦');
await db.exec(`update public.app_settings set value = 'true'::jsonb where key = 'game_open:block'`);

const d1 = await create(ua, 'block', ub);
ok(d1?.side === 'from' && d1?.opponent?.nickname === 'dub' && d1?.result === 'pending' && d1?.me?.state === 'none', `보낸 도전장 (${JSON.stringify(d1)})`);
ok(/duel exists/.test(await err(ua, `select public.duel_create('block', $1) r`, [ub])), '같은 두 사람 · 같은 게임 진행 중 1개');
ok(/duel exists/.test(await err(ub, `select public.duel_create('block', $1) r`, [ua])), '반대 방향도 1개');
const d1s = await create(ub, 'swipe', ua);
ok(d1s?.game === 'swipe', '다른 게임이면 또 보낼 수 있음');
// 보낸 것 5개까지
const extra: string[] = [];
// 과일 도전장은 새로 만들 수 없다 (20261224234106_sec_fruit_league.sql). 빼기 전에 보낸 것은 끝까지 치를 수 있어야 하므로 옛 목록으로 잠깐 만들어 둔다
ok(/bad game/.test(await err(ua, `select public.duel_create('fruit', $1) r`, [uc])), '과일 도전장은 새로 만들 수 없다 (bad game)');
await db.exec(`create or replace function public._duel_games() returns text[] language sql immutable as $$ select array['block', 'swipe', 'fruit', 'pang']::text[] $$`);
for (const [g, to] of [['swipe', uc], ['fruit', uc], ['pang', uc], ['block', ud]] as [string, string][]) extra.push((await create(ua, g, to)).id);
await db.exec(`create or replace function public._duel_games() returns text[] language sql immutable as $$ select array['block', 'swipe', 'pang']::text[] $$`);
ok(/duel limit/.test(await err(ua, `select public.duel_create('block', $1) r`, [ue])), '보낸 진행 중 도전장은 5개까지');
ok((await create(uc, 'block', ua))?.side === 'from', '받은 것은 개수에 안 듦 (c → a)');

// 팡팡 판 번호 · 시드
let stagesOk = true;
for (let i = 0; i < 6; i++) {
  const d = await create(ug, 'pang', [ua, ub, uc, ud, ue, uf][i]);
  if (!(d.stage >= 11 && d.stage <= 120)) stagesOk = false;
  await db.query('delete from public.duels where id = $1', [d.id]);
}
ok(stagesOk, '팡팡 판 번호 11~120');
ok((await one('select stage r from public.duels where id = $1', [d1.id])) === null, '블록은 판 번호 없음');

// ---------- 3. 시작 · 기록 (블록) ----------
ok(/no duel/.test(await err(uc, 'select public.duel_start($1) r', [d1.id])), '남의 도전장은 시작 못 함');
ok(/no duel/.test(await err(uc, 'select public.duel_get($1) r', [d1.id])), '남의 도전장은 못 읽음');
const sa = await start(ua, d1.id);
const seed = Number(await one('select seed r from public.duels where id = $1', [d1.id]));
ok(sa?.seed === seed && sa?.game === 'block' && sa?.opponent === 'dub', `보낸 사람 시작 (${JSON.stringify(sa)})`);
ok((await one('select duel::text r from public.block_runs where id = $1', [sa.run])) === d1.id, 'block_runs.duel = 도전장');
ok(/duel played/.test(await err(ua, 'select public.duel_start($1) r', [d1.id])), '보낸 사람 두 번째 시작 거절');
ok((await get(ua, d1.id))?.me?.state === 'playing', '하는 중');
const best0 = await one('select count(*)::int r from public.block_bests where user_id = $1', [ua]);
const fa = await blockFinish(ua, sa.run, 500);
ok(fa?.duel?.recorded === true && fa?.duel?.me?.score === 500 && fa?.duel?.result === 'pending' && fa?.gotCoin === false, `보낸 사람 기록 (${JSON.stringify(fa?.duel)})`);
ok(fa?.daily == null && fa?.league == null && fa?.missions == null, '오늘의 도전 · 리그 · 미션 없음');
ok((await one('select count(*)::int r from public.block_bests where user_id = $1', [ua])) === best0, '블록 최고 기록 그대로');
ok((await one('select count(*)::int r from public.block_weekly where user_id = $1', [ua])) === 0, '블록 주간 기록 그대로');
ok((await one('select count(*)::int r from public.block_missions where user_id = $1', [ua])) === 0, '블록 하루 미션 그대로');
ok((await coinLogs(ua)) === 0, '판마다 해피코인 없음');
ok((await one(`select count(*)::int r from public.play_marks where user_id = $1 and game = 'block' and ref = $2`, [ua, 'duel:' + sa.run])) === 1, 'play_marks 남김 (주말 이벤트)');
const vb = await get(ub, d1.id);
ok(vb?.side === 'to' && vb?.them?.state === 'done' && vb?.them?.score === null, '받은 사람은 내 판 전에 상대 점수를 못 봄');
const sb = await start(ub, d1.id);
ok(sb?.seed === seed, '받은 사람도 같은 시드');
const fb = await blockFinish(ub, sb.run, 700);
ok(fb?.duel?.result === 'win' && fb?.duel?.them?.score === 500 && fb?.duel?.me?.score === 700, `받은 사람 승 (${JSON.stringify(fb?.duel)})`);
ok((await get(ua, d1.id))?.result === 'lose', '보낸 사람 패');
ok(/duel played/.test(await err(ub, 'select public.duel_start($1) r', [d1.id])), '받은 사람 두 번째 시작 거절');
// 결과가 났으니 같은 두 사람 · 같은 게임 새 도전장 가능
const d1b = await create(ub, 'block', ua);
ok(d1b?.result === 'pending', '결과가 난 뒤에는 같은 두 사람 · 같은 게임 다시 보낼 수 있음');

// ---------- 4. 알림 ----------
const na = await as(ua, 'select public.duel_notices() r');
ok(Array.isArray(na) && na.some((x: Row) => x.id === d1.id && x.result === 'lose'), '보낸 사람 결과 알림');
ok(!(await as(ua, 'select public.duel_notices() r')).some((x: Row) => x.id === d1.id), '알림은 한 번');
const nb = await as(ub, 'select public.duel_notices() r');
ok(nb.some((x: Row) => x.id === d1.id && x.result === 'win'), '받은 사람도 알림 한 번');

// ---------- 5. 스와이프 무승부 ----------
const s1 = await start(ub, d1s.id);
await backdate('swipe_runs', s1.run, 600);
await svc('select public.swipe_finish_verified($1, $2, $3, $4, $5) r', [ub, s1.run, JSON.stringify({ score: 333, moves: 40, maxTile: 48 }), 333, '0123']);
const s2 = await start(ua, d1s.id);
await backdate('swipe_runs', s2.run, 600);
const fw = await svc('select public.swipe_finish_verified($1, $2, $3, $4, $5) r', [ua, s2.run, JSON.stringify({ score: 333, moves: 40, maxTile: 48 }), 999, '0123']);
ok(fw?.duel?.result === 'draw' && fw?.verified === false, `스와이프 서버 점수로 무승부 (${JSON.stringify(fw?.duel)})`);
ok((await one('select count(*)::int r from public.swipe_bests where user_id = $1', [ua])) === 0, '스와이프 최고 기록 그대로');
ok((await one(`select count(*)::int r from public.game_missions where user_id in ($1, $2)`, [ua, ub])) === 0, '스와이프 하루 미션 그대로');

// ---------- 6. 과일 검사 실패 = 0점 ----------
const [dFruit] = [extra[1]];
const f1 = await start(ua, dFruit);
await backdate('fruit_runs', f1.run, 600);
const ff = await svc('select public.fruit_finish_verified($1, $2, $3, $4, $5) r',
  [ua, f1.run, JSON.stringify({ score: 900, drops: 30, merges: 20, maxChain: 3, topFruit: 7, lastMs: 100000 }), false, '[]']);
ok(ff?.duel?.recorded === true && ff?.duel?.me?.score === 0, `과일 검사 실패 → 0점 (${JSON.stringify(ff?.duel)})`);
ok((await one(`select count(*)::int r from public.play_marks where user_id = $1 and game = 'fruit'`, [ua])) === 0, '과일 검사 실패 판은 play_marks 없음');
const f2 = await start(uc, dFruit);
await backdate('fruit_runs', f2.run, 600);
const ff2 = await svc('select public.fruit_finish_verified($1, $2, $3, $4, $5) r',
  [uc, f2.run, JSON.stringify({ score: 10, drops: 30, merges: 20, maxChain: 3, topFruit: 7, lastMs: 100000 }), true, '[]']);
ok(ff2?.duel?.result === 'win' && (await one('select count(*)::int r from public.fruit_missions where user_id = $1', [uc])) === 0, '과일 10점이 0점을 이김 · 미션 없음');
ok((await one('select count(*)::int r from public.fruit_bests where user_id = $1', [uc])) === 0, '과일 최고 기록 그대로');

// ---------- 7. 팡팡: 깨지 못한 판도 점수 · 별 그대로 ----------
const dPang = extra[2];
const pStage = await one('select stage r from public.duels where id = $1', [dPang]);
const p1 = await start(ua, dPang);
ok(p1?.stage === pStage, '팡팡 판 번호 그대로 (잠금 무관)');
await backdate('pang_runs', p1.run, 600);
const fp = await svc('select public.pang_finish_verified($1, $2, $3, $4, $5) r',
  [ua, p1.run, JSON.stringify({ won: false, score: 4321, swaps: 15, stage: pStage }), JSON.stringify({ won: false, score: 4321 }), '[]']);
ok(fp?.duel?.me?.score === 4321 && fp?.gotCoin === false && fp?.missions == null, `팡팡 깨지 못한 판도 점수 (${JSON.stringify(fp?.duel)})`);
ok((await one('select coalesce(total_stars, 0) r from public.pang_profiles where user_id = $1', [ua])) === 0, '팡팡 별 그대로');

// ---------- 8. 기한 · 3시간 ----------
// 받은 사람(c)이 시작하고 안 끝냄 → 3시간 뒤 0점 → 보낸 사람 승
const p2 = await start(uc, dPang);
ok((await get(ua, dPang))?.result === 'pending', '상대가 하는 중이면 아직');
await db.query(`update public.duels set to_started_at = now() - interval '3 hours 1 minute' where id = $1`, [dPang]);
const vp = await get(ua, dPang);
ok(vp?.result === 'win' && vp?.them?.score === 0 && vp?.forfeit === false, `안 끝낸 판은 3시간 뒤 0점 (${JSON.stringify(vp)})`);
await backdate('pang_runs', p2.run, 600);
const late = await svc('select public.pang_finish_verified($1, $2, $3, $4, $5) r',
  [uc, p2.run, JSON.stringify({ won: true, score: 9999, swaps: 15, stage: pStage }), JSON.stringify({ won: true, score: 9999 }), '[]']);
ok(late?.duel?.late === true && late?.duel?.result === 'lose', '늦은 판은 적지 않음');

// 한쪽만 하고 3일 → 안 한 쪽 기권패
const dSw = extra[0]; // a → c swipe
const w1 = await start(ua, dSw);
await backdate('swipe_runs', w1.run, 600);
await svc('select public.swipe_finish_verified($1, $2, $3, $4, $5) r', [ua, w1.run, JSON.stringify({ score: 5, moves: 40, maxTile: 3 }), 5, '0123']);
await age(dSw, 3 * 86400 + 60);
const vs = await get(uc, dSw);
ok(vs?.result === 'lose' && vs?.forfeit === true && vs?.them?.score === 5, `안 한 쪽 기권패 (${JSON.stringify(vs)})`);
ok(/duel (over|played)/.test(await err(uc, 'select public.duel_start($1) r', [dSw])), '기한이 지나면 시작 못 함');
// 둘 다 안 함 → 무효
const dB = extra[3]; // a → d block
await age(dB, 3 * 86400 + 60);
ok((await get(ud, dB))?.result === 'void' && (await get(ua, dB))?.result === 'void', '둘 다 안 하면 무효');
const nd = await as(ud, 'select public.duel_notices() r');
ok(nd.some((x: Row) => x.id === dB && x.result === 'void'), '무효도 알림');

// ---------- 9. 목록 · 전적 · 상대 목록 ----------
const la = await as(ua, 'select public.duel_list() r');
ok(Array.isArray(la?.received) && la.received.some((x: Row) => x.id === d1b.id) && la.received.every((x: Row) => x.side === 'to' && x.result === 'pending'), '받은 진행 중 도전장');
ok(la?.sent?.every((x: Row) => x.side === 'from' && x.result === 'pending'), '보낸 진행 중 도전장');
ok(la?.record?.lose >= 1 && la?.record?.draw >= 1 && la?.record?.win >= 1, `전적 (${JSON.stringify(la?.record)})`);
ok(la?.recent?.length >= 4 && la.recent.every((x: Row) => x.result !== 'pending'), '최근 결과');
const users = await as(ua, 'select public.duel_users() r');
ok(Array.isArray(users) && !users.some((x: Row) => x.id === ua) && users.some((x: Row) => x.id === admin), '상대 목록: 나 빼고, 관리자 포함');
ok(users[0]?.recent === true, '최근 상대 먼저');
// 결과가 나면 보낸 개수에서 빠진다
ok((await create(ua, 'block', ue))?.result === 'pending', '끝난 도전장은 5개 제한에서 빠짐');

// ---------- 10. 보통 판 그대로 ----------
const nr = await as(ue, 'select public.block_start() r');
const fn = await blockFinish(ue, nr.run, 300);
ok(fn?.best === 300 && fn?.duel == null && fn?.gotCoin === true, '보통 블록 판은 그대로 (최고 · 해피코인)');
const dPending = await create(ue, 'swipe', uf);
await db.exec(`update public.app_settings set value = 'false'::jsonb where key = 'game_open:swipe'`);
ok(/game closed/.test(await err(uf, 'select public.duel_start($1) r', [dPending.id])), '닫힌 게임은 시작 못 함');
ok(/game closed/.test(await err(admin, 'select public.duel_create($1, $2) r', ['swipe', ua])), '닫힌 게임은 관리자도 못 들어가는 사람에게는 못 보냄');
await db.exec(`update public.app_settings set value = 'true'::jsonb where key = 'game_open:swipe'`);

console.log(`
${checks - fails}/${checks} 통과`);
if (fails) process.exit(1);
