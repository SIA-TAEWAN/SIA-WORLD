/**
 * 20261207094056_puzzle_league.sql (퍼즐 주간리그) 을 실제 Postgres(PGlite)에서 확인한다 (모든 마이그레이션을 올린 뒤):
 *   - 주의 게임 고르기 (해시 · 지난 주 게임 빼기 · 닫힌 게임 빼기) · 스테이지 범위 · 모두 같은 시드 · 관리자 끄기 / 게임 바꾸기 ('league started')
 *   - 도전 한 번: puzzle_league_start 두 번째는 'league played', 이번 주 게임만, 상자 · 트래픽은 안 끝낸 판 이어하기
 *   - 여섯 게임의 <게임>_finish_verified 리그 갈래: 리그 줄에만 기록 (최고 · 주간 · 진행 · 별 · 해피코인 · 미션 그대로), play_marks 는 남김
 *     과일 검사 실패 = 기록 없이 끝, 블록 기기 점수 불일치 = 서버 점수로 기록
 *   - 순위: 점수 높은 순 → 먼저 / 시간 짧은 순 → 걸음 적은 순 → 먼저, 관리자 제외
 *   - 정산: 200 · 100 · 50, 두 번 안 줌, 정산 뒤 끝난 판은 기록 안 함(late), 알림 한 번, 업적 · 받은 해피코인 합계, 주말 이벤트 판정
 *   - 보통 판은 그대로
 *
 *   node --experimental-strip-types scripts/pg-puzzle-league.ts <pg 폴더> [마이그레이션 폴더]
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
const signUp = async (login: string): Promise<string> => {
  const id = (await db.query('insert into auth.users (email, raw_user_meta_data) values ($1, $2) returning id', [`user${login}@sia-world.local`, { nickname: login }])).rows[0].id;
  // 새 계정 보상 잠금(_reward_lock)에 걸리지 않게 잠금 전에 가입한 것으로 (다시 돌려 보지 않는 게임의 코인 · 순위 상금은 잠긴 계정에 안 나온다)
  await db.query(`update public.profiles set created_at = timestamptz '2026-12-01 00:00:00+00' where id = $1`, [id]);
  return id;
};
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
const svcErr = (sql: string, params: unknown[] = []) => err(null, sql, params, 'service_role');
const today = (d: string) => db.exec(`create or replace function public._kst_today() returns date language sql stable as $$ select date '${d}' $$`);
const entry = (u: string, wk: string) => db.query('select * from public.pleague_entries where week = $1 and user_id = $2', [wk, u]).then((r) => r.rows[0] as Row | undefined);
const coins = async (u: string) => Number((await db.query('select sia_coins from public.wallets where user_id = $1', [u])).rows[0]?.sia_coins ?? 0);
const start = (u: string, game: string) => as(u, 'select public.puzzle_league_start($1) r', [game]);
const status = (u: string) => as(u, 'select public.puzzle_league_status() r');
/** 판 줄 시작 시각을 앞당긴다 ('too fast' 를 피하고, 상자 · 트래픽 시간은 이 값으로 정해진다) */
const backdate = (table: string, run: string, sec: number) => db.query(`update public.${table} set started_at = now() - make_interval(secs => $2) where id = $1`, [run, sec]);
// 시아과일은 리그에서 뺐다 (20261224234106_sec_fruit_league.sql: 서버가 물리를 다시 돌리지 않는 게임)
const GAMES = ['pang', 'block', 'box', 'swipe', 'traffic', 'hive', 'bls'];

const admin = await signUp('admin');
await db.query('update public.profiles set is_admin = true where id = $1', [admin]);
const users: string[] = [];
for (const n of ['a', 'b', 'c', 'd', 'e']) users.push(await signUp(`pl${n}`));
const [ua, ub, uc, ud, ue] = users;

// ---------- 1. 고르기 ----------
const picks: string[] = [];
for (let i = 0; i < 12; i++) {
  const wk = new Date(Date.UTC(2026, 11, 7 + 7 * i)).toISOString().slice(0, 10);
  const prev = picks[i - 1] ?? null;
  const g = await one('select public._pleague_pick($1::date, $2) r', [wk, prev]);
  ok(GAMES.includes(g) && g !== prev, `${wk} 주 게임 ${g} (지난 주 ${prev} 아님)`);
  ok((await one('select public._pleague_pick($1::date, $2) r', [wk, prev])) === g, `${wk} 같은 주는 같은 게임`);
  picks.push(g);
}
ok(!picks.includes('fruit') && (await one(`select 'fruit' = any (public._pleague_games()) r`)) === false, '과일은 주의 게임으로 뽑히지 않는다');
ok(new Set(picks).size >= 3, `12주에 여러 게임 (${picks.join(',')})`);
await db.exec(`update public.app_settings set value = 'false'::jsonb where key in ('game_open:pang', 'game_open:block', 'game_open:box', 'game_open:fruit', 'game_open:swipe', 'game_open:hive', 'game_open:bls')`);
ok((await one(`select public._pleague_pick('2026-12-07', null) r`)) === 'traffic', '열린 게임(트래픽)만 고른다');
ok((await one(`select public._pleague_pick('2026-12-07', 'traffic') r`)) !== 'traffic', '열린 게임이 지난 주 게임뿐이면 나머지 다섯에서');
await db.exec(`update public.app_settings set value = 'true'::jsonb where key like 'game_open:%'`);
for (const [g, lo, hi] of [['pang', 11, 120], ['box', 11, 60], ['traffic', 11, 100]] as [string, number, number][]) {
  let inRange = true;
  for (let i = 0; i < 20; i++) {
    const s = await one('select public._pleague_stage($1, $2::date) r', [g, new Date(Date.UTC(2026, 11, 7 + 7 * i)).toISOString().slice(0, 10)]);
    if (!(s >= lo && s <= hi)) inRange = false;
  }
  ok(inRange, `${g} 스테이지 ${lo}~${hi}`);
}
ok((await one(`select public._pleague_stage('block', '2026-12-07') r`)) === null, '블록은 스테이지 없음');
ok((await one(`select count(*)::int r from cron.jobs where name = 'sia-pleague-weekly' and sched = '20 15 * * 0'`)) === 1, 'cron: 월요일 00:20 KST');

// ---------- 2. 권한 ----------
ok(/permission denied/.test(await err(null, 'select public.puzzle_league_status() r', [], 'anon')), 'anon 은 상태를 못 부름');
for (const f of ["_pleague_settle('2026-12-07')", '_pleague_settle_due()', '_pleague_now()', "_pleague_record(auth.uid(), 'block', gen_random_uuid(), 1, null, null, null)", "_pleague_ranked('2026-12-07')"]) {
  ok(/permission denied/.test(await err(ua, `select public.${f} r`)), `authenticated 는 ${f} 거절`);
}
for (const t of ['pleague_entries', 'pleague_prizes', 'pleague_weeks']) {
  ok(/permission denied/.test(await err(ua, `select count(*) r from public.${t}`)), `${t} 직접 읽기 거절`);
}
ok(/not admin/.test(await err(ua, `select public.set_puzzle_league_game('block') r`)), '보통 사람은 게임을 못 바꿈');
ok(/bad value/.test(await err(admin, `select public.set_puzzle_league_game('tank') r`)), '퍼즐이 아닌 게임은 안 됨');

/** 그 주를 열고 관리자가 게임을 고른다 */
async function week(day: string, game: string) {
  await today(day);
  await as(admin, 'select public.set_puzzle_league_game($1) r', [game]);
  const st = await status(ua);
  ok(st?.active === true && st?.game === game, `${day}: 이번 주 ${game} (${st?.game}, 스테이지 ${st?.stage})`);
  return st;
}

// ---------- 3. 블록 주 (점수 · 도전 한 번 · 동점 · 관리자 제외) ----------
const W1 = '2026-12-07';
let st = await week('2026-12-09', 'block');
ok(st?.me === null && st?.participants === 0 && st?.stage === null && st?.timed === false, '처음엔 내 도전 없음');
ok(/league game/.test(await err(ua, `select public.puzzle_league_start('swipe') r`)), '이번 주 게임이 아니면 거절');
const blockRun = async (u: string, score: number, claimed = score) => {
  const s = await start(u, 'block');
  await backdate('block_runs', s.run, 600);
  return svc('select public.block_finish_verified($1, $2, $3, $4, $5) r',
    [u, s.run, JSON.stringify({ score, lines: 3, maxCombo: 2, moves: 20 }), claimed, '[]']);
};
const s0 = await start(ua, 'block');
ok(typeof s0?.run === 'string' && s0?.seed === Number(await one(`select public._daily_seed('pleague:block', '${W1}') r`)) && s0?.resume === false, `시작 → 그 주 시드 (${JSON.stringify(s0)})`);
ok((await one('select league::text r from public.block_runs where id = $1', [s0.run])) === W1, 'block_runs.league = 주');
ok(/league played/.test(await err(ua, `select public.puzzle_league_start('block') r`)), '두 번째 시작은 거절 (도전 한 번)');
st = await status(ua);
ok(st?.me?.started === true && st?.me?.finished === false && st?.me?.recorded === false, `시작만 한 도전 (${JSON.stringify(st?.me)})`);
ok(/league started/.test(await err(admin, `select public.set_puzzle_league_game('swipe') r`)), '누가 시작한 주는 게임을 못 바꿈');
await backdate('block_runs', s0.run, 600);
const coinsA = await coins(ua);
const fa = await svc('select public.block_finish_verified($1, $2, $3, $4, $5) r', [ua, s0.run, JSON.stringify({ score: 500, lines: 3, maxCombo: 2, moves: 20 }), 500, '[]']);
ok(fa?.league?.recorded === true && fa?.league?.score === 500 && fa?.league?.place === 1 && fa?.league?.total === 1 && fa?.gotCoin === false,
  `블록 리그 판 기록 (${JSON.stringify(fa?.league)})`);
ok((await coins(ua)) === coinsA, '리그 판은 해피코인 없음');
ok((await one('select count(*)::int r from public.block_bests where user_id = $1', [ua])) === 0, '최고 기록 · 랭킹에 안 들어감');
ok((await one('select count(*)::int r from public.block_weekly where user_id = $1', [ua])) === 0, '주간 기록에 안 들어감');
ok((await one('select count(*)::int r from public.block_missions where user_id = $1', [ua])) === 0, '하루 미션에 안 들어감');
ok((await one('select count(*)::int r from public.daily_scores where user_id = $1', [ua])) === 0, '오늘의 도전에 안 들어감');
ok((await one(`select count(*)::int r from public.play_marks where user_id = $1 and game = 'block'`, [ua])) === 1, "play_marks 'block' (주말 이벤트 판정)");
ok(/league played/.test(await err(ua, `select public.puzzle_league_start('block') r`)), '끝낸 뒤에도 다시 못 함');
st = await status(ua);
ok(st?.me?.finished === true && st?.me?.score === 500 && st?.me?.place === 1, '내 상태: 끝 · 500 · 1위');
// 기기 점수와 서버 점수가 달라도 서버 점수로
const fb = await blockRun(ub, 700, 650);
ok(fb?.verified === false && fb?.league?.score === 700, `기기 점수 불일치 → 서버 점수로 기록 (${JSON.stringify(fb?.league)})`);
await blockRun(uc, 700);
await blockRun(admin, 99999);
// 시작만 하고 버린 사람 (기록 없음)
await start(ud, 'block');
const bd = await as(ua, 'select public.puzzle_league_board() r');
const ord = (bd?.rows ?? []).map((r: Row) => r.nickname).join(',');
ok(ord === 'plb,plc,pla', `순위: 점수 → 먼저 기록, 관리자 · 기록 없는 사람 제외 (${ord})`);
ok(bd?.total === 3 && bd?.mine?.place === 3 && bd?.game === 'block', '보드 total · 내 줄');
ok((await status(admin))?.me?.place == null, '관리자는 순위 없음');
st = await status(ud);
ok(st?.me?.started === true && st?.me?.recorded === false && st?.me?.resumable === false, '블록은 버린 판 이어하기 없음');
ok(/league played/.test(await err(ud, `select public.puzzle_league_start('block') r`)), '버린 도전도 한 번으로 셈');

// 보통 블록 판은 그대로
const nb = await as(ue, 'select public.block_start() r');
await backdate('block_runs', nb.run, 600);
const fn = await svc('select public.block_finish_verified($1, $2, $3, $4, $5) r', [ue, nb.run, JSON.stringify({ score: 300, lines: 3, maxCombo: 2, moves: 20 }), 300, '[]']);
ok(fn?.league === undefined && fn?.best === 300 && fn?.gotCoin === true, '보통 블록 판: 최고 기록 · 해피코인');

// 주말 이벤트: 리그 판 (play_marks) 으로 '블록 한 판'
await today('2026-12-12');
await db.exec(`update public.app_settings set value = '"block"'::jsonb where key = 'weekend_game'`);
await db.query(`update public.play_marks set created_at = '2026-12-12 12:00+09' where user_id = $1`, [ua]);
const wke = await as(ua, 'select public.weekend_event() r');
ok(wke?.game === 'block' && wke?.played === true, `주말: 리그 판으로 한 판 (${JSON.stringify(wke)})`);
await db.exec(`update public.app_settings set value = '"auto"'::jsonb where key = 'weekend_game'`);

// 일요일 밤에 시작해 정산 뒤에 끝낸 판
await today('2026-12-13');
const lateRun = await start(ue, 'block');

// ---------- 4. 정산 ----------
await today('2026-12-14');
const before = Object.fromEntries(await Promise.all([ua, ub, uc, admin].map(async (u) => [u, await coins(u)])));
ok((await one('select public._pleague_settle_due() r')) === 3, '상금 3명');
const prizes = (await db.query('select place, user_id, coins from public.pleague_prizes where week = $1 order by place', [W1])).rows as Row[];
ok(prizes.map((p) => `${p.place}:${p.user_id === ub ? 'b' : p.user_id === uc ? 'c' : p.user_id === ua ? 'a' : '?'}:${p.coins}`).join(',') === '1:b:200,2:c:100,3:a:50',
  `1 · 2 · 3등 200 · 100 · 50 (${JSON.stringify(prizes)})`);
for (const [u, c] of [[ub, 200], [uc, 100], [ua, 50], [admin, 0]] as [string, number][]) ok((await coins(u)) - before[u] === c, `해피코인 +${c}`);
ok((await one('select public._pleague_settle_due() r')) === 0, '두 번 정산 안 함');
ok((await entry(ud, W1))?.final_place === null && (await entry(ub, W1))?.final_place === 1, '최종 순위 (기록 없는 사람 · 관리자 없음)');
await backdate('block_runs', lateRun.run, 600);
const fl = await svc('select public.block_finish_verified($1, $2, $3, $4, $5) r', [ue, lateRun.run, JSON.stringify({ score: 99999, lines: 3, maxCombo: 2, moves: 20 }), 99999, '[]']);
ok(fl?.league?.late === true && (await entry(ue, W1))?.score === null, '정산 뒤 끝낸 판은 기록 안 함 (late)');
const n1 = await as(ub, 'select public.puzzle_league_notices() r');
ok(Array.isArray(n1) && n1.length === 1 && n1[0].place === 1 && n1[0].coins === 200 && n1[0].game === 'block' && n1[0].score === 700, `알림 (${JSON.stringify(n1)})`);
ok((await as(ub, 'select public.puzzle_league_notices() r'))?.length === 0, '알림은 한 번만');
const ach = await as(ub, 'select public.check_achievements() r');
ok(ach?.fresh?.includes('league_win1') && ach?.fresh?.includes('league_top3') && ach?.stats?.league_wins === 1, `업적: 주간리그 우승 · 입상 (${JSON.stringify(ach?.fresh)})`);
ok(Number(ach?.stats?.coins) >= 200, `받은 해피코인에 상금 (${ach?.stats?.coins})`);
const ach3 = await as(ua, 'select public.check_achievements() r');
ok(!ach3?.fresh?.includes('league_win1') && ach3?.fresh?.includes('league_top3'), '3등은 입상만');

// 다음 주: 자동 고르기는 지난 주(블록)를 뺀다 · 지난 주 우승자
st = await status(ua);
ok(st?.week === '2026-12-14' && st?.game !== 'block' && st?.me === null, `다음 주 자동 게임 ${st?.game} (블록 아님)`);
const b2 = await as(ua, 'select public.puzzle_league_board() r');
ok(b2?.last?.week === W1 && b2?.last?.game === 'block' && b2?.last?.top?.[0]?.nickname === 'plb' && b2?.last?.top?.[0]?.score === 700, `지난 주 1~3등 (${JSON.stringify(b2?.last)})`);
const info = await as(admin, 'select public.puzzle_league_admin_info() r');
ok(info?.setting === 'auto' && info?.current === st?.game && info?.next !== st?.game && info?.started === false, `관리자 정보 (${JSON.stringify(info)})`);

// ---------- 5. 상자 주 (시간 · 걸음 · 이어하기) ----------
st = await week('2026-12-16', 'box');
const W2 = '2026-12-14';
const boxStage = st.stage;
ok(boxStage >= 11 && boxStage <= 60 && st.timed === true, `상자 스테이지 ${boxStage}`);
const boxStage0 = await one('select stage r from public.box_profiles where user_id = $1', [ua]);
const sb = await start(ua, 'box');
ok(sb?.stage === boxStage && (await one('select test r from public.box_runs where id = $1', [sb.run])) === true, '상자 리그 판 = 그 주 스테이지 · test 판');
const sb2 = await start(ua, 'box');
ok(sb2?.run === sb.run && sb2?.resume === true, '안 끝낸 상자 판은 이어하기 (같은 판)');
ok((await status(ua))?.me?.resumable === true, '상태: 이어하기 가능');
await backdate('box_runs', sb.run, 95);
const fx = await svc('select public.box_finish_verified($1, $2, $3, $4, $5, $6) r', [ua, sb.run, boxStage, 40, 10, 'u'.repeat(40)]);
ok(fx?.league?.recorded === true && fx.league.timeMs >= 95000 && fx.league.timeMs < 100000 && fx.league.moves === 40 && fx?.test === true,
  `상자 깬 시간 · 걸음 (${JSON.stringify(fx?.league)})`);
ok((await one('select stage r from public.box_profiles where user_id = $1', [ua])) === (boxStage0 ?? 1), '상자 진행 그대로 (1)');
ok((await one(`select count(*)::int r from public.sia_coin_logs where user_id = $1 and game = 'box'`, [ua])) === 0, '상자 해피코인 없음');
ok(/league played/.test(await err(ua, `select public.puzzle_league_start('box') r`)), '깬 뒤에는 다시 못 함');
for (const [u, sec, steps] of [[ub, 80, 50], [uc, 80, 30], [ud, 200, 20]] as [string, number, number][]) {
  const s = await start(u, 'box');
  await backdate('box_runs', s.run, sec);
  await svc('select public.box_finish_verified($1, $2, $3, $4, $5, $6) r', [u, s.run, boxStage, steps, 5, 'u'.repeat(steps)]);
}
// 같은 시간이면 걸음 적은 사람 (b · c 를 같은 시간으로 맞춘다)
await db.query(`update public.pleague_entries set time_ms = 80000 where week = $1 and user_id in ($2, $3)`, [W2, ub, uc]);
const bx = await as(ua, 'select public.puzzle_league_board() r');
ok((bx?.rows ?? []).map((r: Row) => r.nickname).join(',') === 'plc,plb,pla,pld', `상자 순위: 시간 → 걸음 (${(bx?.rows ?? []).map((r: Row) => `${r.nickname}:${r.timeMs}/${r.moves}`).join(',')})`);
// 보통 상자 판은 리그 판을 이어하지 않는다
const ns = await as(ue, 'select public.box_start() r');
ok(ns?.test === false && ns?.run !== undefined && (await one('select league r from public.box_runs where id = $1', [ns.run])) === null, '보통 상자 시작은 리그 판과 상관없음');

// ---------- 6. 트래픽 주 (실패 = 기록 없음) ----------
st = await week('2026-12-23', 'traffic');
const tStage = st.stage;
ok(tStage >= 11 && tStage <= 100, `트래픽 스테이지 ${tStage}`);
const st1 = await start(ua, 'traffic');
await backdate('traffic_runs', st1.run, 50);
const ft = await svc('select public.traffic_finish_verified($1, $2, $3, $4, $5, $6) r', [ua, st1.run, tStage, 12, 1, '0r']);
ok(ft?.league?.recorded === true && ft.league.moves === 12 && ft.league.timeMs >= 50000, `트래픽 기록 (${JSON.stringify(ft?.league)})`);
ok((await one(`select count(*)::int r from public.sia_coin_logs where user_id = $1 and game = 'traffic'`, [ua])) === 0, '트래픽 해피코인 없음');
await start(ub, 'traffic'); // 하트를 다 잃고 그만둔 사람: 끝을 보내지 않는다
ok((await status(ub))?.me?.recorded === false, '실패한 트래픽 = 기록 없음');
ok((await status(ub))?.me?.resumable === true, '실패 전: 이어하기 가능');
const fo = await as(ub, `select public.puzzle_league_forfeit('traffic') r`);
ok(fo?.finished === true && fo?.recorded === false && fo?.resumable === false, `기록 없이 끝내기 (${JSON.stringify(fo)})`);
ok(/league played/.test(await err(ub, `select public.puzzle_league_start('traffic') r`)), '끝낸 뒤 이어하기 · 다시 시작 못 함');

// ---------- 7. 팡팡 주 (깨지 못한 판도 점수) ----------
st = await week('2026-12-30', 'pang');
const pStage = st.stage;
const pangStars0 = await one('select coalesce(total_stars, 0) r from public.pang_profiles where user_id = $1', [ua]);
const sp = await start(ua, 'pang');
ok(sp?.stage === pStage && sp?.seed === Number(await one(`select public._daily_seed('pleague:pang', '2026-12-28') r`)), '팡팡: 그 주 스테이지 · 시드');
await backdate('pang_runs', sp.run, 600);
const fp = await svc('select public.pang_finish_verified($1, $2, $3, $4, $5) r',
  [ua, sp.run, JSON.stringify({ won: false, score: 4321, swaps: 15, stage: pStage }), JSON.stringify({ won: false, score: 4321 }), '[]']);
ok(fp?.league?.recorded === true && fp.league.score === 4321 && fp?.gotCoin === false, `팡팡 깨지 못한 판도 점수 (${JSON.stringify(fp?.league)})`);
ok((await one('select coalesce(total_stars, 0) r from public.pang_profiles where user_id = $1', [ua])) === (pangStars0 ?? 0), '팡팡 별 그대로');
ok((await one(`select count(*)::int r from public.sia_coin_logs where user_id = $1 and game = 'pang'`, [ua])) === 0, '팡팡 해피코인 없음');

// ---------- 8. 과일 주 (검사 실패 = 기록 없이 끝) ----------
// 과일은 리그에서 빠졌다: 관리자도 고를 수 없고 새로 시작할 수 없다.
// 빼기 전에 시작한 판은 끝까지 치를 수 있어야 하므로, 옛 목록으로 잠깐 과일 주를 만들어 시작만 해 둔다
await today('2027-01-06');
ok(/bad value/.test(await err(admin, `select public.set_puzzle_league_game('fruit') r`)), '관리자도 과일을 고를 수 없다 (bad value)');
ok(/bad game/.test(await err(ua, `select public.puzzle_league_start('fruit') r`)), '과일 리그 판은 새로 시작할 수 없다 (bad game)');
await db.exec(`create or replace function public._pleague_games() returns text[] language sql immutable as $$ select array['pang', 'block', 'box', 'fruit', 'swipe', 'traffic', 'hive', 'bls']::text[] $$`);
await week('2027-01-06', 'fruit');
const sf = await start(ua, 'fruit');
await backdate('fruit_runs', sf.run, 600);
const ff = await svc('select public.fruit_finish_verified($1, $2, $3, $4, $5) r',
  [ua, sf.run, JSON.stringify({ score: 900, drops: 30, merges: 20, maxChain: 3, topFruit: 7, lastMs: 100000 }), false, '[]']);
ok(ff?.verified === false && ff?.league?.recorded === false && ff?.league?.finished === true, `과일 검사 실패 → 기록 없이 끝 (${JSON.stringify(ff?.league)})`);
ok(/league played/.test(await err(ua, `select public.puzzle_league_start('fruit') r`)), '과일 다시 못 함');
const sf2 = await start(ub, 'fruit');
await db.exec(`create or replace function public._pleague_games() returns text[] language sql immutable as $$ select array['pang', 'block', 'box', 'swipe', 'traffic', 'hive', 'bls']::text[] $$`);
ok(/bad game/.test(await err(uc, `select public.puzzle_league_start('fruit') r`)), '과일 주가 남아 있어도 새로 시작은 못 한다');
await backdate('fruit_runs', sf2.run, 600);
const ff2 = await svc('select public.fruit_finish_verified($1, $2, $3, $4, $5) r',
  [ub, sf2.run, JSON.stringify({ score: 1200, drops: 30, merges: 20, maxChain: 3, topFruit: 7, lastMs: 100000 }), true, '[]']);
ok(ff2?.league?.score === 1200 && (await one('select count(*)::int r from public.fruit_missions where user_id = $1', [ub])) === 0, '과일 기록 · 미션 없음');

// ---------- 9. 스와이프 주 ----------
await week('2027-01-13', 'swipe');
const sw = await start(ua, 'swipe');
await backdate('swipe_runs', sw.run, 600);
const fw = await svc('select public.swipe_finish_verified($1, $2, $3, $4, $5) r', [ua, sw.run, JSON.stringify({ score: 333, moves: 40, maxTile: 48 }), 333, '0123']);
ok(fw?.league?.score === 333 && (await one('select count(*)::int r from public.swipe_bests where user_id = $1', [ua])) === 0, '스와이프 리그 기록 · 최고 기록 그대로');
ok((await one('select count(*)::int r from public.game_missions')) === 0, '팡팡 · 스와이프 · 상자 · 트래픽 리그 판은 하루 미션에 안 들어감');

// ---------- 10. 끄기 · 닫힌 게임 ----------
await as(admin, `select public.set_puzzle_league_game('off') r`);
st = await status(ua);
ok(st?.active === false && st?.off === true, '끄기');
ok(/league closed/.test(await err(uc, `select public.puzzle_league_start('swipe') r`)), '꺼지면 시작 못 함');
await as(admin, `select public.set_puzzle_league_game('auto') r`);
ok((await status(ua))?.game === 'swipe', '자동으로 되돌려도 시작한 주는 그 게임 그대로');
await db.exec(`update public.app_settings set value = 'false'::jsonb where key = 'game_open:swipe'`);
ok(/game closed/.test(await err(uc, `select public.puzzle_league_start('swipe') r`)), '게임이 닫히면 시작 못 함');
ok((await status(uc))?.open === false, '닫히면 open false');
await db.exec(`update public.app_settings set value = 'true'::jsonb where key = 'game_open:swipe'`);

console.log(`
${checks - fails}/${checks} 통과`);
if (fails) process.exit(1);
