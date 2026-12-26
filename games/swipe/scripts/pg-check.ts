// 142_swipe.sql 을 실제 Postgres(PGlite)에서 돌려 본다 (권한 · 시작 · 기록 · 랭킹 · 해피코인 · 테마). npm test 에는 들어가지 않는다.
//
//   1) PGlite 가 있는 폴더:  mkdir pg && cd pg && npm init -y && npm i @electric-sql/pglite   (0.4 이상 — pgcrypto 꾸러미)
//   2) cd games/swipe && node --experimental-strip-types scripts/pg-check.ts <pg 폴더> [마이그레이션 폴더 = ../../supabase/migrations]
//
// 끝난 판의 결과는 swipe-finish 와 같은 코드(verifyRun)로 만들어 swipe_finish_verified 에 넣는다 (service_role 로).
import { readFileSync, readdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { botGame } from '../src/bot.ts';
import { encodeLog, verifyRun } from '../src/rules.ts';

const here = dirname(fileURLToPath(import.meta.url));
const pgDir = resolve(process.argv[2] ?? '.');
const migDir = resolve(process.argv[3] ?? join(here, '../../../supabase/migrations'));
const req = createRequire(join(pgDir, 'x.js'));
const pglitePath = req.resolve('@electric-sql/pglite');
const { PGlite } = await import(pathToFileURL(pglitePath).href);
const pgcrypto = { name: 'pgcrypto', setup: async () => ({ bundlePath: pathToFileURL(join(dirname(pglitePath), 'pgcrypto.tar.gz')) }) };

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
for (const f of readdirSync(migDir).filter(f => f.endsWith('.sql')).sort()) {
  try {
    await db.exec(readFileSync(join(migDir, f), 'utf8').replace(/create extension if not exists pg_(cron|net)[^;]*;/g, ''));
  } catch (e) {
    throw new Error(`${f}: ${(e as Error).message}`);
  }
}
console.log(`마이그레이션 적용 끝 (${migDir})`);
// 189: 닫힌 게임(game_open:<id> = false)은 보통 사람의 시작이 막힌다 — 이 검사는 게임 규칙을 보므로 모두 연다 (닫힘 확인은 scripts/pg-require-open.ts).
// 마이그레이션이 정한 값은 shipped_open (임시 표)에 남겨 둔다
await db.exec(`create temp table shipped_open as select key, value from public.app_settings where key like 'game_open:%'`);
await db.exec(`update public.app_settings set value = 'true'::jsonb where key like 'game_open:%'`);

let fails = 0, checks = 0;
const ok = (cond: unknown, msg: string) => {
  checks++;
  if (!cond || process.env.VERBOSE) console.log(`${cond ? 'OK  ' : 'FAIL'} ${msg}`);
  if (!cond) fails++;
};
type Row = Record<string, unknown>;
const signUp = async (login: string): Promise<string> =>
  ((await db.query('insert into auth.users (email, raw_user_meta_data) values ($1, $2) returning id', [`${login}@sia-world.local`, { nickname: login }])).rows[0] as Row).id as string;
async function as(uid: string | null, role: string, sql: string, params: unknown[] = []): Promise<Row[]> {
  await db.exec(`reset role; select set_config('request.jwt.claim.sub', '${uid ?? ''}', false);`);
  if (role !== 'postgres') await db.exec(`set role ${role}`);
  try {
    return (await db.query(sql, params)).rows as Row[];
  } finally {
    await db.exec('reset role');
  }
}
async function call(uid: string | null, sql: string, params: unknown[] = [], role = uid ? 'authenticated' : 'anon'): Promise<{ ok?: Row; error?: string }> {
  try {
    return { ok: (await as(uid, role, sql, params))[0]?.r as Row };
  } catch (e) {
    return { error: (e as Error).message };
  }
}
const denied = (r: { error?: string }) => /permission denied/.test(r.error ?? '');

// ---------- 권한 ----------
const u1 = await signUp('swipe1');
const u2 = await signUp('swipe2');
ok(denied(await call(null, 'select public.swipe_state() r')), 'anon 은 swipe_state 실행 권한 없음');
ok((await call(u1, 'select public.swipe_state() r')).ok, '로그인하면 swipe_state');
for (const f of ["swipe_finish_verified(gen_random_uuid(), gen_random_uuid(), '{}'::jsonb, 1, '')", '_swipe_const()', '_swipe_week()', '_swipe_theme_ids()', '_swipe_theme_json(auth.uid())']) {
  ok(denied(await call(u1, `select public.${f} r`)), `authenticated 는 ${f} 거절`);
}
for (const t of ['swipe_runs', 'swipe_bests', 'swipe_weekly', 'swipe_owned_themes', 'swipe_theme_pick']) {
  ok(denied(await call(u1, `select count(*) r from public.${t}`)), `${t} 직접 읽기 거절`);
  ok(denied(await call(u1, `delete from public.${t} returning 1 r`)), `${t} 직접 쓰기 거절`);
}
ok((await call(null, 'select count(*) r from public.swipe_ranking')).ok !== undefined, '랭킹 뷰는 누구나 읽기');
const open = await db.query("select value from shipped_open where key = 'game_open:swipe'");
ok((open.rows[0] as Row)?.value === false, 'game_open:swipe = false (닫힌 채로 시작)');

// ---------- 시작 · 기록 ----------
const s0 = (await call(u1, 'select public.swipe_state() r')).ok!;
ok(s0.best === 0 && s0.bestTile === 0 && s0.weekTop === null, `처음 상태 ${JSON.stringify(s0)}`);

async function play(uid: string, noise: number, ageSec = 3600) {
  const st = (await call(uid, 'select public.swipe_start() r')).ok!;
  const seed = Number(st.seed);
  const g = botGame(seed, noise);
  const log = encodeLog(g.moves);
  const v = verifyRun(seed, log);
  await db.query(`update public.swipe_runs set started_at = now() - make_interval(secs => $2) where id = $1`, [st.run, ageSec]);
  return { run: st.run as string, seed, log, v, score: g.state.score };
}
const fin = (uid: string, r: { run: string; v: unknown; log: string }, claimed: number) =>
  call(null, 'select public.swipe_finish_verified($1, $2, $3, $4, $5) r', [uid, r.run, JSON.stringify(r.v), claimed, r.log], 'service_role');

/** 오늘 하루 미션으로 받은 해피코인 (미션은 날마다 달라 첫 판에 깨지는 날도 있다 → 판 코인만 볼 때 뺀다) */
const missionCoins = async (uid: string) =>
  Number(((await db.query(`select coalesce(sum(coins), 0)::int n from public.game_missions where user_id = $1`, [uid])).rows[0] as Row).n);

const a = await play(u1, 1);
ok(a.v.score === a.score, '기기 점수 = 다시 돌린 점수');
const fa = (await fin(u1, a, a.score)).ok!;
ok(fa.verified === true && fa.best === a.score && fa.newBest === true && fa.rank === 1 && fa.weekRank === 1 && fa.gotCoin === true && Number(fa.siaCoins) - await missionCoins(u1) === 1, `첫 판 기록 ${JSON.stringify(fa)}`);
ok(fa.bestTile === a.v.maxTile, '가장 큰 숫자 기록');
ok(/already finished/.test((await fin(u1, a, a.score)).error ?? ''), '같은 판 두 번 거절');
ok(/no run/.test((await fin(u2, a, a.score)).error ?? ''), '남의 판 거절');

const b = await play(u1, 1);
const fb = (await fin(u1, b, b.score + 1)).ok!;
ok(fb.verified === false && fb.best === a.score && fb.gotCoin === false, `점수가 다르면 기록 · 코인 없음 ${JSON.stringify(fb)}`);

const c = await play(u1, 0, 1);
ok(/too fast/.test((await fin(u1, c, c.score)).error ?? ''), '너무 빨리 끝낸 판 거절');
const d = await play(u1, 0, 26 * 3600);
ok(/too late/.test((await fin(u1, d, d.score)).error ?? ''), '24시간 지난 판 거절');
const e = await play(u1, 0);
ok(/bad result/.test((await call(null, 'select public.swipe_finish_verified($1, $2, $3, $4, $5) r', [u1, e.run, JSON.stringify({ score: 1 }), 1, e.log], 'service_role')).error ?? ''), '결과 모양이 이상하면 거절');

const s1 = (await call(u1, 'select public.swipe_state() r')).ok!;
ok(s1.best === a.score && s1.weekBest === a.score && s1.bestTile === a.v.maxTile && (s1.weekTop as Row)?.name === 'swipe1', `상태 ${JSON.stringify(s1)}`);

// 관리자는 랭킹에서 빠진다 (20261210133708_ranking_no_admin.sql)
await db.query('update public.profiles set is_admin = true where id = $1', [u2]);
let big = await play(u2, 0);
for (let i = 0; i < 6 && big.score <= a.score; i++) big = await play(u2, 0);
// 15초 해피코인 간격과 상관없이 기록은 들어간다
const fbig = (await fin(u2, big, big.score)).ok!;
ok(fbig.rank == null, `관리자 순위 없음 ${fbig.rank} (점수 ${big.score} vs ${a.score})`);
const rows = await as(u1, 'authenticated', 'select nickname, best, place, total, best_tile from public.swipe_ranking order by place');
ok(rows.length === 1 && !rows.some(r => r.nickname === 'swipe2'), `랭킹 뷰에 관리자 없음 ${JSON.stringify(rows)}`);
const wrows = await as(u1, 'authenticated', 'select nickname, place from public.swipe_weekly_ranking order by place');
ok(wrows.length === 1, '이번 주 랭킹 1명 (관리자 빠짐)');
// 지난주 1등: 한 줄을 지난주로 옮겨 본다
await db.query('update public.swipe_weekly set week = week - 7 where user_id = $1', [u1]);
const last = (await call(u1, 'select public.swipe_weekly_last_top() r')).ok!;
ok(Array.isArray(last.top) && (last.top as Row[])[0]?.nickname === 'swipe1', `지난주 1등 ${JSON.stringify(last)}`);

// ---------- 테마 ----------
await db.query('update public.wallets set sia_coins = 110 where user_id = $1', [u1]);
const t0 = (await call(u1, 'select public.swipe_themes() r')).ok!;
ok(JSON.stringify(t0) === JSON.stringify({ owned: [], price: 40, current: 'basic', siaCoins: 110 }) || (t0.current === 'basic' && (t0.owned as unknown[]).length === 0 && t0.siaCoins === 110 && t0.price === 40), `처음 테마 ${JSON.stringify(t0)}`);
ok(/not owned/.test((await call(u1, "select public.swipe_set_theme('gem') r")).error ?? ''), '안 산 테마는 못 씀');
const g1 = (await call(u1, "select public.swipe_buy_theme('gem') r")).ok!;
ok(g1.ok === true && g1.current === 'gem' && g1.siaCoins === 70, `테마 사기 ${JSON.stringify(g1)}`);
const g2 = (await call(u1, "select public.swipe_buy_theme('gem') r")).ok!;
ok(g2.ok === false && g2.reason === 'owned' && g2.siaCoins === 70, '이미 산 테마');
ok((await call(u1, "select public.swipe_buy_theme('xmas') r")).ok!.siaCoins === 30, '두 번째 테마');
const g3 = (await call(u1, "select public.swipe_buy_theme('neon') r")).ok!;
ok(g3.ok === false && g3.reason === 'coin', '해피코인이 모자라요');
ok(/bad theme/.test((await call(u1, "select public.swipe_buy_theme('nope') r")).error ?? ''), '없는 테마 거절');
ok((await call(u1, "select public.swipe_set_theme('basic') r")).ok!.current === 'basic', '기본으로 바꾸기');
ok((await call(u1, "select public.swipe_set_theme('gem') r")).ok!.current === 'gem', '산 테마로 바꾸기');
const logs = await db.query("select count(*)::int n from public.sia_coin_logs where game = 'swipe'");
ok((logs.rows[0] as Row).n as number >= 1, '해피코인 기록 (game swipe)');
// 블록 테마와 따로
ok(((await call(u1, 'select public.block_themes() r')).ok!.owned as unknown[]).length === 0, '시아블록 테마는 따로 (산 것 없음)');

console.log(`${checks}개 확인, 실패 ${fails}`);
process.exit(fails ? 1 : 0);
