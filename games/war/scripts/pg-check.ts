/**
 * 156_war.sql 을 실제 Postgres(PGlite)에서 돌려 본다: 모든 마이그레이션을 차례로 올린 뒤
 * war_state · war_start (난이도 · 진영 · 장군 · 고양이) · war_save / war_load · (war-finish 가 하는 일: 규칙으로 다시 돌리기 → war_finish_verified) ·
 * 별 · 어려움 최단 턴 · 해피코인 · 1:1 승수 기록 · 고양이 조건 · 랭킹 뷰 · 권한.
 *
 *   npm run pgcheck -- <pg 폴더> [마이그레이션 폴더]
 *   <pg 폴더> = @electric-sql/pglite ≥ 0.4 를 설치한 폴더 (npm i @electric-sql/pglite@0.4)
 */
import { readFileSync, readdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { PVP_VOID_MS, WAR_RULES, verifySolo, type Difficulty, type Side } from '../src/rules.ts';
import { autoplay } from '../tests/helpers.ts';
import { SCENARIOS, WHO, runScenario, type QuickBackend, type Reply, type Who } from '../tests/quick-scenarios.ts';
import { QUICK_MEET_MS, QUICK_POLL_MS } from '../src/net/quick.ts';
import { QUICK_GC_MS, QUICK_HOLD_MS, QUICK_KEEP_MS, QUICK_MAX_FAILS, QUICK_STALE_MS } from '../../../supabase/functions/_shared/quick.ts';
import { PAIR_WIDEN_MS, PAIR_WINDOW, RATED_PAIR_DAY, pairFits, ratedAfter, tierOf } from '../../../supabase/functions/_shared/rating.ts';

const here = dirname(fileURLToPath(import.meta.url));
const argv = process.argv.slice(2).filter((a) => a !== '--');
const pgDir = resolve(argv[0] ?? '.');
const migDir = resolve(argv[1] ?? join(here, '../../../supabase/migrations'));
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
// 189: 닫힌 게임(game_open:<id> = false)은 보통 사람의 시작이 막힌다 — 이 검사는 게임 규칙을 보므로 모두 연다 (닫힘 확인은 scripts/pg-require-open.ts).
// 마이그레이션이 정한 값은 shipped_open (임시 표)에 남겨 둔다
await db.exec(`create temp table shipped_open as select key, value from public.app_settings where key like 'game_open:%'`);
await db.exec(`update public.app_settings set value = 'true'::jsonb where key like 'game_open:%'`);

let fails = 0;
let checks = 0;
const ok = (cond: boolean, msg: string) => {
  checks++;
  if (!cond || process.env.VERBOSE) console.log(`${cond ? 'OK  ' : 'FAIL'} ${msg}`);
  if (!cond) fails++;
};
const signUp = async (login: string): Promise<string> =>
  (await db.query('insert into auth.users (email, raw_user_meta_data) values ($1, $2) returning id', [`${login}@sia-world.local`, { nickname: login }])).rows[0].id;
async function as(uid: string | null, sql: string, params: unknown[] = []): Promise<Row[]> {
  await db.exec(`reset role; select set_config('request.jwt.claim.sub', '${uid ?? ''}', false);`);
  await db.exec(uid ? 'set role authenticated' : 'set role anon');
  try {
    return (await db.query(sql, params)).rows as Row[];
  } finally {
    await db.exec('reset role');
  }
}
async function call(uid: string | null, sql: string, params: unknown[] = []): Promise<{ ok?: any; error?: string }> {
  try {
    return { ok: (await as(uid, sql, params))[0]?.r };
  } catch (e) {
    return { error: (e as Error).message };
  }
}
async function svc(sql: string, params: unknown[] = []): Promise<{ ok?: any; error?: string }> {
  await db.exec(`reset role; select set_config('request.jwt.claim.sub', '', false); set role service_role`);
  try {
    return { ok: ((await db.query(sql, params)).rows as Row[])[0]?.r };
  } catch (e) {
    return { error: (e as Error).message };
  } finally {
    await db.exec('reset role');
  }
}
const backdate = (run: string, sec: number) => db.query(`update public.war_runs set started_at = now() - make_interval(secs => $2) where id = $1`, [run, sec]);
const ageCoins = (u: string) => db.query(`update public.sia_coin_logs set created_at = created_at - interval '1 minute' where user_id = $1`, [u]);
const start = (u: string, d: string, side: number, g: string) => call(u, 'select public.war_start($1, $2, $3) r', [d, side, g]);
const FINISH = 'select public.war_finish_verified($1, $2, $3, $4, $5, $6) r';

/** Edge Function war-finish 가 하는 일 (읽기 → 다시 돌리기 → 저장) */
async function finish(user: string, runId: string, log: unknown): Promise<{ ok?: any; error?: string }> {
  const run = (await db.query('select * from public.war_runs where id = $1', [runId])).rows[0] as Row | undefined;
  if (!run || run.user_id !== user) return { error: 'no run' };
  if (run.finished_at) return { error: 'already finished' };
  let v;
  try {
    v = verifySolo({ seed: Number(run.seed), difficulty: run.difficulty, side: run.side }, { log, rules: WAR_RULES });
  } catch (e) {
    return { error: (e as Error).message };
  }
  const result = v.winner === -1 ? 'draw' : v.playerWon ? 'win' : 'lose';
  return svc(FINISH, [user, runId, result, v.why, v.turns, JSON.stringify(log)]);
}
/** 이 난이도 · 진영에서 AI 대신하기로 이기는 씨앗과 그 기록 */
function winningSeed(difficulty: Difficulty, side: Side): { seed: number; acts: unknown[]; turns: number } {
  for (let seed = 1; ; seed++) {
    const { acts, result } = autoplay({ seed, difficulty, side }, { battles: 'auto', actions: true });
    if (result.playerWon) return { seed, acts, turns: result.turns };
  }
}
/** 이기는 판 하나 (시작 → 씨앗 바꾸기 → 시간 당기기 → 끝) */
async function win(u: string, difficulty: Difficulty, side: Side, general: string): Promise<any> {
  const r = await start(u, difficulty, side, general);
  if (r.error) return r;
  const w = winningSeed(difficulty, side);
  await db.query('update public.war_runs set seed = $2 where id = $1', [r.ok.run, w.seed]);
  await backdate(r.ok.run, 600);
  await ageCoins(u);
  return { ...(await finish(u, r.ok.run, w.acts)), turns: w.turns };
}

const a = await signUp('wara');
const b = await signUp('warb');

// ---- 규칙 판본 (config.ts WAR_RULES = 마지막 _war_const, 162 에서 2) ----
{
  const r = (await db.query(`select (public._war_const()->>'rules')::int as rules`)).rows[0] as Row;
  ok(r.rules === WAR_RULES, `_war_const.rules = WAR_RULES (${r.rules} / ${WAR_RULES})`);
}

// ---- 상태 ----
let s = (await call(a, 'select public.war_state() r')).ok;
ok(JSON.stringify(s?.stars) === '[]' && s.soloWins === 0 && s.pvpWins === 0 && s.hardBest === null && s.saved === null && s.pvpRank === null,
  `처음 상태 ${JSON.stringify(s)}`);
ok(!!(await call(null, 'select public.war_state() r')).error, '로그인 안 하면 war_state 못 부름');

// ---- 시작 ----
ok((await start(a, 'insane', 0, 'rat')).error?.includes('bad difficulty') === true, '없는 난이도');
ok((await start(a, 'easy', 2, 'rat')).error?.includes('bad side') === true, '없는 진영');
ok((await start(a, 'easy', 0, 'unicorn')).error?.includes('bad character') === true, '없는 캐릭터');
ok((await start(a, 'easy', 0, 'cat')).error?.includes('locked character') === true, '고양이는 사야');
ok((await start(a, 'easy', 0, 'horse')).error?.includes('wrong side') === true, '청군 장군은 청군 띠');
ok((await start(a, 'easy', 1, 'rat')).error?.includes('wrong side') === true, '홍군 장군은 홍군 띠');
const r1 = (await start(a, 'normal', 1, 'horse')).ok;
ok(typeof r1?.run === 'string' && r1.difficulty === 'normal' && r1.side === 1 && Number.isInteger(Number(r1.seed)), `시작 ${JSON.stringify(r1)}`);
ok((await call(a, 'select count(*)::int r from public.war_runs')).error?.includes('permission') === true, 'war_runs 직접 못 읽음');

// ---- 저장 · 이어하기 ----
ok((await call(a, 'select public.war_save($1, $2) r', [r1.run, JSON.stringify([['e']])])).ok?.ok === true, '저장');
let ld = (await call(a, 'select public.war_load() r')).ok;
ok(ld?.run === r1.run && JSON.stringify(ld.acts) === '[["e"]]' && ld.side === 1 && ld.general === 'horse', `이어하기 ${JSON.stringify(ld)}`);
ok((await call(b, 'select public.war_save($1, $2) r', [r1.run, '[]'])).error?.includes('no run') === true, '남의 판 저장 못 함');
ok((await call(a, 'select public.war_save($1, $2) r', [r1.run, '{"x":1}'])).error?.includes('bad log') === true, '배열이 아닌 기록');
ok((await call(a, 'select public.war_save($1, $2) r', [r1.run, JSON.stringify([['x'.repeat(600001)]])])).error?.includes('too long') === true, '너무 긴 기록');
{
  // 화면 상한(JSON.stringify ≤ 400000)에 맞는 짧은 행동 많은 기록: jsonb::text 는 띄어 써서 더 길지만 받아야 한다
  const many: unknown[] = [];
  while (JSON.stringify(many).length < 399_000) many.push(['m', 10, 11]);
  ok((await call(a, 'select public.war_save($1, $2) r', [r1.run, JSON.stringify(many)])).ok?.ok === true, '화면 상한 안의 기록은 저장 (jsonb 띄어쓰기)');
  await call(a, 'select public.war_save($1, $2) r', [r1.run, JSON.stringify([['e']])]);
}
s = (await call(a, 'select public.war_state() r')).ok;
ok(s?.saved?.run === r1.run, 'war_state 에도 저장된 판');

// ---- 끝: 항복 ----
ok((await call(a, FINISH, [a, r1.run, 'lose', 'resign', 1, '[]'])).error?.includes('permission') === true, '사용자는 war_finish_verified 를 못 부름');
ok((await svc(FINISH, [a, r1.run, 'win', 'resign', 1, '[]'])).error?.includes('bad result') === true, '항복인데 이김');
ok((await svc(FINISH, [a, r1.run, 'win', 'capital', 13, '[]'])).error?.includes('bad result') === true, '턴 상한');
ok((await svc(FINISH, [b, r1.run, 'lose', 'resign', 1, '[]'])).error?.includes('no run') === true, '다른 사람 판');
// 코인은 30초를 넘긴 판만 (20261217031117_coin_economy_limits.sql — 바로 항복한 판은 scripts/pg-coin-limits.ts 가 확인)
await backdate(r1.run, 60);
const q = await finish(a, r1.run, [['q']]);
ok(q.ok?.verified === true && q.ok.result === 'lose' && q.ok.why === 'resign' && q.ok.gotCoin === true && q.ok.siaCoins === 1, `항복 ${JSON.stringify(q)}`);
ok((await finish(a, r1.run, [['q']])).error === 'already finished', '두 번 끝내기');
ok((await call(a, 'select public.war_load() r')).ok === null, '끝난 판은 이어하기 없음');

// ---- 너무 빨리 이김 ----
{
  const r = (await start(a, 'easy', 0, 'rat')).ok;
  const w = winningSeed('easy', 0);
  await db.query('update public.war_runs set seed = $2 where id = $1', [r.run, w.seed]);
  ok((await finish(a, r.run, w.acts)).error?.includes('too fast') === true, '1분 안에 이김 = 거절');
  // 새로 시작하면 안 끝난 판은 버린다
  const r2 = (await start(a, 'easy', 0, 'rat')).ok;
  ok((await db.query('select count(*)::int n from public.war_runs where user_id = $1 and finished_at is null', [a])).rows[0].n === 1 && r2.run !== r.run,
    '새로 시작하면 저장된 판은 하나만');
  ok(!!(await finish(a, r.run, w.acts)).error, '버린 판은 끝낼 수 없음');
}

// ---- 이김: 별 · 어려움 기록 · 고양이 조건 ----
const w1 = await win(a, 'easy', 0, 'rat');
ok(w1.ok?.result === 'win' && w1.ok.newStar === true && JSON.stringify(w1.ok.stars) === '["easy"]' && w1.ok.soloWins === 1 && w1.ok.gotCoin === true,
  `쉬움 이김 ${JSON.stringify(w1)}`);
const w2 = await win(a, 'easy', 1, 'pig');
ok(w2.ok?.newStar === false && w2.ok.soloWins === 2, `쉬움 또 이김 = 별 그대로 ${JSON.stringify(w2.ok)}`);
ok((await call(a, `select public.buy_character('war', 'cat') r`)).ok?.reason === 'condition', '2승이면 고양이 못 삼');
const w3 = await win(a, 'hard', 0, 'dragon');
ok(w3.ok?.newStar === true && w3.ok.newRecord === true && w3.ok.hardBest === w3.turns && w3.ok.hardRank === 1, `어려움 이김 ${JSON.stringify(w3.ok)}`);
await db.query('update public.wallets set sia_coins = 150 where user_id = $1', [a]);
ok((await call(a, `select public.buy_character('war', 'cat') r`)).ok?.ok === true, '3승이면 고양이 삼');
ok(!!(await start(a, 'normal', 1, 'cat')).ok?.run, '고양이 장군은 어느 진영이든');

// ---- 1:1 대전 (178: 서버가 연 판만 · 두 사람 결과) ----
const OLD = 'select public.war_pvp_record_verified($1, $2, $3, $4) r';
ok((await call(a, OLD, ['room1', a, b, 5])).error?.includes('permission') === true, '사용자는 승수 기록 못 함');
ok((await svc(OLD, ['room1', b, a, 5])).error?.includes('permission') === true, '예전 길(기기가 보낸 두 사람 그대로)은 service_role 도 못 부름');
const OPEN = 'select public.war_pvp_open($1, $2, $3) r';
const JOIN = 'select public.war_pvp_join($1) r';
const REP = 'select public.war_pvp_report_verified($1, $2, $3, $4) r';
ok((await call(a, OPEN, ['abcd12', a, 0])).error?.includes('bad game') === true, '자기 자신과 판 열기');
ok((await call(a, OPEN, ['AB', b, 0])).error?.includes('bad game') === true, '방 코드 모양');
ok((await call(a, REP, ['x', a, 0, 5])).error?.includes('permission') === true, '사용자는 결과를 직접 못 보냄');
/** a = 방장 · 청군(0), b = 홍군(1). 판 열기 → 방 키 */
const openRoom = async (code: string, join = true): Promise<string> => {
  const o = (await call(a, OPEN, [code, b, 0])).ok;
  const key = `${code}:${o.no}`;
  if (join) {
    const j = (await call(b, JOIN, [key])).ok;
    ok(j?.seed === o.seed && j.players[0] === a && j.players[1] === b, `손님 들어가기 = 서버 씨앗 · 두 사람 ${JSON.stringify(j)}`);
  }
  return key;
};
await ageCoins(a);
await ageCoins(b);
{
  const k = await openRoom('room1', false);
  ok((await svc(REP, [k, b, 1, 7])).error?.includes('not joined') === true, '손님이 안 들어온 판은 기록 못 함');
  ok((await call(a, JOIN, [k])).error?.includes('no game') === true, '방장은 자기 판에 손님으로 못 들어감');
  const c = signUp('warc');
  ok((await call(await c, JOIN, [k])).error?.includes('no game') === true, '남의 판에 못 들어감');
  ok((await call(b, JOIN, [k])).ok?.seed != null, '손님 들어감');
  // 1:1 코인은 둘이 모인 지 30초가 넘은 판만
  await db.query(`update public.war_pvp_matches set joined_at = now() - interval '120 seconds' where room_key = $1`, [k]);
  ok((await svc(REP, [k, await c, 1, 7])).error?.includes('no game') === true, '판에 없는 사람의 결과');
  // 진 사람(a)이 '홍군 이김' → 바로 기록
  const r1 = (await svc(REP, [k, a, 1, 7])).ok;
  ok(r1?.recorded === true && r1.winnerWins === 1 && r1.gotCoin === true && r1.pending === false, `진 사람 결과 = 바로 기록 ${JSON.stringify(r1)}`);
  const r2 = (await svc(REP, [k, b, 1, 7])).ok;
  ok(r2?.recorded === true && r2.gotCoin === true, `이긴 사람이 나중에 보내도 같은 판 ${JSON.stringify(r2)}`);
  ok((await db.query('select count(*)::int n from public.war_pvp_results')).rows[0].n === 1, '기록은 한 번');
}
{
  // 이긴 사람만 '내가 이김' → 기다림, 진 사람이 다른 결과 → 기록 없음
  const k = await openRoom('room2');
  const r1 = (await svc(REP, [k, b, 1, 7])).ok;
  ok(r1?.recorded === false && r1.pending === true, `이긴 사람만 보냄 = 기다림 ${JSON.stringify(r1)}`);
  const r2 = (await svc(REP, [k, a, 0, 7])).ok;
  ok(r2?.recorded === false && r2.disputed === true, `두 결과가 다르면 기록 안 함 ${JSON.stringify(r2)}`);
  // 보안 점검 12-25: 어긋난 판은 두 사람 모두 pvp_disputes 에 한 번 (다시 보내도 더 세지 않는다)
  await svc(REP, [k, a, 0, 7]);
  ok(Number((await db.query(`select n from public.pvp_disputes where user_id = $1 and game = 'war'`, [a])).rows[0]?.n ?? 0) === 1 && Number((await db.query(`select n from public.pvp_disputes where user_id = $1 and game = 'war'`, [b])).rows[0]?.n ?? 0) === 1, '어긋난 판: 두 사람 모두 pvp_disputes 1');
  await db.query(`update public.war_pvp_matches set claim_at = now() - interval '1 hour' where room_key = $1`, [k]);
  await call(b, 'select public.war_state() r');
  ok((await db.query('select count(*)::int n from public.war_pvp_results where room_key = $1', [k])).rows[0].n === 0, '어긋난 판은 시간이 지나도 기록 안 함');
}
{
  // 이긴 사람만 보내고 상대가 끝내 안 보냄 → 둘이 모인 지 settle_min(720분 = 규칙으로 센 가장 긴 판 + 여유)이 지난 뒤 war_state 때 기록
  // (20261207073856_war_pvp_settle_wait_longer.sql _war_pvp_settle: claim_at 이 pending_min 3분을 넘고 joined_at 이 settle_min 을 넘어야 한다)
  const k = await openRoom('room3');
  ok((await svc(REP, [k, b, 1, 9])).ok?.pending === true, '이긴 사람만 보냄');
  await call(b, 'select public.war_state() r');
  ok((await db.query('select count(*)::int n from public.war_pvp_results where room_key = $1', [k])).rows[0].n === 0, '3분 전에는 기다림');
  const settled = async () => (await db.query('select count(*)::int n from public.war_pvp_results where room_key = $1', [k])).rows[0].n as number;
  await db.query(`update public.war_pvp_matches set claim_at = now() - interval '4 minutes' where room_key = $1`, [k]);
  await call(b, 'select public.war_state() r');
  ok((await settled()) === 0, '3분이 지나도 둘이 모인 지 settle_min 이 안 됐으면 기다림 (상대가 아직 두고 있을 수 있다)');
  await db.query(`update public.war_pvp_matches set joined_at = now() - interval '719 minutes' where room_key = $1`, [k]);
  await call(b, 'select public.war_state() r');
  ok((await settled()) === 0, '둘이 모인 지 719분: 아직 기다림');
  await db.query(`update public.war_pvp_matches set joined_at = now() - interval '721 minutes' where room_key = $1`, [k]);
  await ageCoins(a);
  await ageCoins(b);
  await call(b, 'select public.war_state() r');
  const row = (await db.query('select winner, loser, turns from public.war_pvp_results where room_key = $1', [k])).rows[0] as Row | undefined;
  ok(row?.winner === b && row.loser === a && row.turns === 9, `둘이 모인 지 721분: 기다린 판 기록 ${JSON.stringify(row)}`);
  const r = (await svc(REP, [k, a, 0, 9])).ok;
  ok(r?.recorded === true && r.disputed === false, `기록된 뒤 다른 결과는 바꾸지 못함 ${JSON.stringify(r)}`);
}
{
  // 무승부는 기록하지 않는다 (두 사람 다 무승부면 닫힘)
  const k = await openRoom('room4');
  const r = (await svc(REP, [k, a, -1, 12])).ok;
  ok(r?.recorded === false && r.pending === false && r.disputed === false, `무승부 ${JSON.stringify(r)}`);
  ok((await svc(REP, [k, a, 2, 12])).error?.includes('bad result') === true, '결과 값 검사');
  const r2 = (await svc(REP, [k, b, -1, 12])).ok;
  ok(r2?.recorded === false && (await db.query('select state from public.war_pvp_matches where room_key = $1', [k])).rows[0]?.state === 'draw', `두 사람 무승부 ${JSON.stringify(r2)}`);
}
{
  // 무승부라고 먼저 보내도 상대가 다른 결과면 disputed
  const k = await openRoom('room6');
  await svc(REP, [k, a, -1, 12]);
  ok((await svc(REP, [k, b, 1, 12])).ok?.disputed === true, '무승부 · 이김이 어긋나면 기록 안 함');
}
{
  // 같은 사람이 '내가 이김'(기다림) 뒤에 '내가 짐'을 보내도 처음 결과로 바로 기록되지 않는다
  const k = await openRoom('room7');
  ok((await svc(REP, [k, a, 0, 5])).ok?.pending === true, '청군 이김 기다림');
  const r = (await svc(REP, [k, a, 1, 5])).ok;
  ok(r?.recorded === false && r.disputed === true, `한 사람이 결과를 바꾸면 기록 안 함 ${JSON.stringify(r)}`);
  {
    const na = Number((await db.query(`select n from public.pvp_disputes where user_id = $1 and game = 'war'`, [a])).rows[0]?.n ?? 0);
    const nb = Number((await db.query(`select n from public.pvp_disputes where user_id = $1 and game = 'war'`, [b])).rows[0]?.n ?? 0);
    ok(na >= 2 && nb === na - 1, `혼자 말을 바꾼 판은 그 사람만 센다 (a ${na} · b ${nb})`);
  }
  ok((await db.query('select count(*)::int n from public.war_pvp_results where room_key = $1', [k])).rows[0].n === 0, '그 판은 기록 없음');
}
{
  // 손님은 JOIN_MIN 분 안에만 들어온다
  const k = await openRoom('room5', false);
  await db.query(`update public.war_pvp_matches set created_at = now() - interval '6 minutes' where room_key = $1`, [k]);
  ok((await call(b, JOIN, [k])).error?.includes('too late') === true, '늦은 손님');
  await db.query(`update public.war_pvp_matches set created_at = now() where room_key = $1`, [k]);
}
{
  // 손님이 안 들어온 판은 OPEN_MAX(10)개까지 (room5 = 1개)
  let n = 1;
  let err = '';
  for (let i = 0; i < 12 && !err; i++) {
    const r = await call(a, OPEN, ['idle' + i + 'x', b, 0]);
    if (r.error) err = r.error;
    else n++;
  }
  ok(n === 10 && err.includes('busy'), `안 들어온 판 수 제한 ${n} ${err}`);
  // 5분이 지난 안 들어온 판은 다음 열기 때 치운다
  await db.query(`update public.war_pvp_matches set created_at = now() - interval '6 minutes' where joined_at is null`);
  ok((await call(a, OPEN, ['idlezz', b, 0])).ok?.no != null, '치운 뒤 다시 열 수 있음');
  ok((await db.query('select count(*)::int n from public.war_pvp_matches where joined_at is null')).rows[0].n === 1, '안 들어온 옛 판을 치움');
  await db.query(`update public.war_pvp_matches set created_at = now() - interval '6 minutes' where joined_at is null`);
}
{
  // 같은 두 사람은 하루 PAIR_PER_DAY(20) 판까지 — 손님이 들어온 판만 센다 (지금 room1·2·3·4·6·7 = 6판)
  let n = 6;
  let err = '';
  for (let i = 0; i < 20 && !err; i++) {
    const r = await call(a, OPEN, ['lim' + i + 'xx', b, 0]);
    if (r.error) err = r.error;
    else {
      n++;
      await call(b, JOIN, [`lim${i}xx:${r.ok.no}`]);
    }
  }
  ok(n === 20 && err.includes('daily limit'), `하루 판 수 제한 ${n} ${err}`);
  ok((await call(b, OPEN, ['limzz', a, 1])).error?.includes('daily limit') === true, '상대가 열어도 같은 제한');
}
const sb = (await call(b, 'select public.war_state() r')).ok;
ok(sb?.pvpWins === 2 && sb.pvpGames === 2 && sb.pvpRank === 1 && sb.siaCoins === 2, `대전 이긴 사람 상태 ${JSON.stringify(sb)}`);
const sa = (await call(a, 'select public.war_state() r')).ok;
ok(sa?.pvpWins === 0 && sa.pvpGames === 2, '대전 진 사람 판 수');
ok((await call(b, `select public._cat_progress_war($1) r`, [b])).error?.includes('permission') === true, '_cat_progress_war 직접 못 부름');
const prog = (await svc(`select public._cat_progress_war($1) r`, [b])).ok;
ok(prog?.have === 2 && prog.need === 3, `대전 승도 고양이 조건 ${JSON.stringify(prog)}`);

// ---- 랭킹 ----
const rows = await as(b, `select mode, nickname, value, place from public.war_ranking order by mode, place`);
ok(rows.length === 2 && rows.some((r) => r.mode === 'pvp' && r.nickname === 'warb' && r.value === 2) && rows.some((r) => r.mode === 'hard' && r.nickname === 'wara'),
  `랭킹 ${JSON.stringify(rows)}`);
ok((await db.query(`select value::boolean v from shipped_open where key = 'game_open:war'`)).rows[0]?.v === false, 'game_open:war 닫힘');
ok((await svc(`select ('war' = any(public._character_games())) r`)).ok === true, '_character_games 에 war');

// ---- 하루 미션 (20261208070407_war_missions.sql) ----
{
  const misToday = async (u: string) => (await db.query(`select * from public.game_missions where user_id = $1 and game = 'war'`, [u])).rows[0] as Row | undefined;
  const st = { runs: 1, wins: 1, strong: 1, battles: 7, regions: 11, turns: 8 };
  // 표 줄이 아직 없으면(하루 미션 표 모음 마이그레이션 전) 미션은 건너뛰고 판 기록은 그대로
  if ((await svc(`select public._mission_const('war') r`)).ok == null) {
    const c = await signUp('warm0');
    const s0 = (await start(c, 'easy', 0, 'tiger')).ok;
    await backdate(s0.run, 600);
    const f0 = await svc('select public.war_finish_verified($1, $2, $3, $4, $5, $6, $7) r', [c, s0.run, 'win', 'capital', 6, '[]', st]);
    ok(f0.ok?.verified === true && f0.ok.missions === null && !(await misToday(c)), `표 줄 없음: 기록은 되고 미션은 없음 ${f0.error ?? ''}`);
    // 검사용 표 줄 (실제 줄은 _shared/war/missions.ts missionConst)
    const { MISSIONS } = await import('../../../supabase/functions/_shared/war/missions.ts');
    const { missionConst } = await import('../../../supabase/functions/_shared/missions.ts');
    await db.exec(`alter function public._mission_const(text) rename to _mission_const_base;
      create function public._mission_const(p_game text) returns jsonb language sql immutable as $$
        select coalesce(public._mission_const_base(p_game), case when p_game = 'war' then '${JSON.stringify(missionConst(MISSIONS))}'::jsonb end) $$;`);
  }
  const c = await signUp('warm1');
  const s1 = (await start(c, 'normal', 0, 'tiger')).ok;
  await backdate(s1.run, 600);
  const f1 = await svc('select public.war_finish_verified($1, $2, $3, $4, $5, $6, $7) r', [c, s1.run, 'win', 'capital', 8, '[]', st]);
  const row = await misToday(c);
  ok(f1.ok?.missions?.list?.length === 3 && row?.stats?.battles === 7 && row.stats.regions === 11, `혼자 하기 판 → 미션 ${JSON.stringify(f1.ok?.missions ?? f1.error)}`);
  const coins = f1.ok?.siaCoins;
  ok(!!row && coins === 1 + row.coins, `미션 코인은 지갑에 (${coins}, 미션 ${row?.coins})`);
  const s2 = (await start(c, 'normal', 0, 'tiger')).ok;
  const f2 = await svc(FINISH, [c, s2.run, 'lose', 'resign', 1, '[]']);
  ok(f2.ok?.verified === true && f2.ok.missions === null && (await misToday(c))?.stats?.battles === 7, 'p_stats 없는 옛 호출은 미션을 세지 않음');
  // 1:1: 진 사람(홍)이 먼저 보내면 바로 기록 → 두 사람 모두
  const d = await signUp('warm2');
  const o = (await call(c, OPEN, ['misroom', d, 0])).ok;
  const room = `misroom:${o.no}`;
  await call(d, JOIN, [room]);
  // 하루 미션은 둘이 모인 지(joined_at) _coin_min_sec('war') 초가 넘은 판만 센다 (20261218035941_review_2026_12_18.sql _war_pvp_record) → joined_at 도 같이 당긴다
  await db.query(`update public.war_pvp_matches set created_at = created_at - interval '10 minutes', joined_at = joined_at - interval '10 minutes' where room_key = $1`, [room]);
  const pst = [{ ...st, battles: 3, regions: 12 }, { runs: 1, wins: 0, strong: 0, battles: 3, regions: 4, turns: 8 }];
  const REP = 'select public.war_pvp_report_verified($1, $2, $3, $4, $5) r';
  const r1 = await svc(REP, [room, d, 0, 8, JSON.stringify(pst)]);
  ok(r1.ok?.recorded === true && r1.ok.missions?.list?.length === 3, `1:1 진 사람 보고 → 기록 · 그 사람 미션 ${JSON.stringify(r1.ok ?? r1.error)}`);
  ok((await misToday(c))?.stats?.battles === 10 && (await misToday(c))?.stats?.regions === 12 && (await misToday(d))?.stats?.regions === 4, '1:1 두 사람 모두 미션');
  const r2 = await svc(REP, [room, c, 0, 8, JSON.stringify([{ ...st, battles: 99 }, st])]);
  ok(r2.ok?.recorded === true && (await misToday(c))?.stats?.battles === 10, '두 번째 보고는 다시 더하지 않음');
  ok((await call(c, REP, [room, c, 0, 8, '[]'])).error?.includes('permission') === true, '사용자는 war_pvp_report_verified 를 못 부름');
}

// ---- 늦게 기록되는 1:1 판의 코인 · 하루 미션 (20261226123930_war_late_coin.sql) ----
// 이긴 사람만 결과를 보낸 판은 상대를 기다려 12시간 뒤에 기록된다. 30초(_coin_min_sec('war'))는 첫 결과가 온 때까지로 잰다:
// 기록된 때로 재면 들어오자마자 끝낸 판도 두 사람 모두 받는다
{
  const REP = 'select public.war_pvp_report_verified($1, $2, $3, $4, $5) r';
  const st = { runs: 1, wins: 1, strong: 0, battles: 3, regions: 4, turns: 8 };
  const count = async (sql: string, args: unknown[]): Promise<number> => (await db.query(sql, args)).rows[0].n;
  const x = await signUp('latex');
  const y = await signUp('latey');
  /**
   * 둘이 모인 지 secs 초에 이긴 사람(방장)만 결과를 보내고 after 초가 지났다. 그 뒤:
   * settle = 정산된다 · agree = 진 사람이 같은 결과를 보낸다 · both = 정산된 다음 진 사람이 보낸다 · gone = 정산되고 사흘이 지나 판 줄이 지워진다
   * → 코인 · 미션을 받은 사람 (이긴 사람 / 진 사람)
   */
  const late = async (code: string, secs: number, after: number, how: 'settle' | 'agree' | 'both' | 'gone'): Promise<string> => {
    const h = await signUp(`${code}h`);
    const g = await signUp(`${code}g`);
    const key = `${code}:${(await call(h, OPEN, [code, g, 0])).ok.no}`;
    await call(g, JOIN, [key]);
    await db.query('update public.war_pvp_matches set joined_at = now() - make_interval(secs => $2) where room_key = $1', [key, secs]);
    const first = (await svc(REP, [key, h, 0, 3, JSON.stringify([st, st])])).ok;
    const age = (col: string, by: number) => db.query(`update public.war_pvp_matches set ${col} = ${col} - make_interval(secs => $2) where room_key = $1`, [key, by]);
    for (const col of ['created_at', 'joined_at', 'claim_at']) await age(col, after);
    if (how !== 'agree') await call(h, 'select public.war_state() r');
    if (how === 'agree' || how === 'both') await svc(REP, [key, g, 0, 3, JSON.stringify([st, st])]);
    if (how === 'gone') {
      await age('created_at', 72 * 3600);
      await call(x, OPEN, [`${code}x`, y, 0]);   // 누가 판을 열 때 사흘 지난 판 줄을 치운다
      ok((await count('select count(*)::int n from public.war_pvp_matches where room_key = $1', [key])) === 0, '사흘 지난 판 줄이 지워짐');
    }
    const got: number[] = [];
    for (const u of [h, g]) {
      // 밀린 코인으로 다시 와도 같은 답이다
      for (let i = 0; i < 2; i++) {
        await ageCoins(u);
        await db.query('select public._war_pay_owed($1)', [u]);
      }
      got.push(await count(`select count(*)::int n from public.sia_coin_logs where user_id = $1 and game = 'war' and ref = $2`, [u, `pvp:${key}`]));
      got.push(await count(`select count(*)::int n from public.game_missions where user_id = $1 and game = 'war'`, [u]));
    }
    const recorded = await count('select count(*)::int n from public.war_pvp_results where room_key = $1', [key]);
    return `기다림 ${first?.pending} · 기록 ${recorded} · 코인 ${got[0]}/${got[2]} · 미션 ${got[1]}/${got[3]}`;
  };
  const H13 = 13 * 3600;
  const paid = (who: string) => `기다림 true · 기록 1 · 코인 ${who} · 미션 ${who}`;
  const cases: [string, string, number, number, 'settle' | 'agree' | 'both' | 'gone', string][] = [
    ['1초 판이 13시간 뒤 정산됨', 'latea', 1, H13, 'settle', '0/0'],
    ['1초 판을 진 사람이 13시간 뒤에 보냄', 'lateb', 1, H13, 'agree', '0/0'],
    ['1초 판이 정산된 다음 진 사람이 보냄', 'latec', 1, H13, 'both', '0/0'],
    ['1초 판이 정산되고 판 줄이 지워진 뒤의 밀린 코인', 'lated', 1, H13, 'gone', '0/0'],
    ['25초 판이 13시간 뒤 정산됨', 'latee', 25, H13, 'settle', '0/0'],
    ['31초 판이 13시간 뒤 정산됨', 'latef', 31, H13, 'settle', '1/1'],
    ['31초 판을 진 사람이 13시간 뒤에 보냄', 'lateg', 31, H13, 'agree', '1/1'],
    ['상대가 5초에 미리 보낸 판을 20분 두고 짐: 진 사람은 받는다', 'latei', 5, 1200, 'agree', '0/1'],
  ];
  for (const [name, code, secs, after, how, who] of cases) {
    const got = await late(code, secs, after, how);
    ok(got === paid(who), `${name}: ${got} (기대: ${paid(who)})`);
  }
}

// ================= 빠른 대전 줄 (20261225145711_war_quick.sql) =================
// (가) 숫자: SQL _quick_const 와 _shared/quick.ts · rating.ts · 화면(src/net/quick.ts)이 같은 값을 쓴다
{
  const c = (await db.query('select public._quick_const() r')).rows[0].r as Row;
  ok(c.staleMs === QUICK_STALE_MS && c.keepMs === QUICK_KEEP_MS && c.meetMs === QUICK_HOLD_MS && c.gcMin * 60_000 === QUICK_GC_MS && c.maxFails === QUICK_MAX_FAILS,
    `_quick_const = _shared/quick.ts ${JSON.stringify(c)}`);
  ok(JSON.stringify(c.window) === JSON.stringify(PAIR_WINDOW.map((w) => (Number.isFinite(w) ? w : null))) && JSON.stringify(c.widenMs) === JSON.stringify(PAIR_WIDEN_MS),
    '_quick_const 의 점수 차 · 넓히는 때 = rating.ts');
  ok(QUICK_POLL_MS * 3 < c.staleMs && QUICK_MEET_MS + QUICK_POLL_MS * 2 < c.meetMs, '화면이 묻는 간격 · 만남을 기다리는 시간이 서버 숫자 안이다');
  let diff = '';
  for (const gap of [0, 1, 149, 150, 151, 399, 400, 401, 5000, -150, -151, -400, -401]) {
    for (const waited of [0, 1, 29_999, 30_000, 30_001, 49_999, 50_000, 50_001, 9_999_999]) {
      const sql = (await db.query('select public._quick_fits($1, $2) r', [gap, waited])).rows[0].r as boolean;
      // 두 사람 가운데 더 오래 기다린 쪽이 waited 다 (어느 쪽이 오래 기다렸든 같다)
      if (sql !== pairFits(1000, waited, 1000 + gap, 0) || sql !== pairFits(1000, 0, 1000 + gap, waited)) diff += ` (${gap},${waited})`;
    }
  }
  ok(diff === '', `_quick_fits = rating.ts pairFits${diff}`);
}
// (나) 규칙: 시나리오 한 벌 (tests/quick-scenarios.ts) 을 SQL _quick_seek · _quick_open 에 그대로 — vitest 는 같은 것을 _shared/quick.ts 에 돌린다
{
  // 같은 차이 · 같은 때면 id 순이다: 글자 순서(a < b …)와 id 순서를 맞춘다
  const ids = (await Promise.all(WHO.map((w) => signUp(`quick${w}`)))).sort();
  const id = (w: Who) => ids[WHO.indexOf(w)];
  const who = (u: string) => WHO[ids.indexOf(u)];
  const G = 'qtest';
  const list = (ws: Who[]) => `{${ws.map(id).join(',')}}`;
  const be: QuickBackend = {
    async reset() {
      await db.query('delete from public.quick_seeks where game = $1', [G]);
      await db.query('delete from public.user_blocks where user_id = any($1::uuid[])', [list(WHO)]);
    },
    // 시간이 흐른다 = 줄에 적힌 때를 그만큼 과거로 민다
    async wait(ms) {
      await db.query(`update public.quick_seeks set since = since - $2::interval, touched_at = touched_at - $2::interval,
        paired_at = paired_at - $2::interval, opened_at = opened_at - $2::interval where game = $1`, [G, `${ms} milliseconds`]);
    },
    async seek(u, o) {
      const r = (await db.query('select public._quick_seek($1, $2, $3, $4, $5, $6, $7::uuid[]) r', [G, id(u), o.ver, o.rating, o.how, o.drop, list(o.skip)])).rows[0].r as Row;
      return { ...r, ...(r.peer ? { peer: who(r.peer) } : {}) } as Reply;
    },
    async open(u, code) {
      try {
        const r = (await db.query('select public._quick_open($1, $2, $3) r', [G, id(u), code])).rows[0].r as Row;
        return { peer: who(r.peer), seat: r.seat };
      } catch (e) {
        if ((e as Error).message.includes('no pair')) return null;
        throw e;
      }
    },
    async block(a2, b2) { await db.query('insert into public.user_blocks (user_id, blocked) values ($1, $2)', [id(a2), id(b2)]); },
    async rows() { return (await db.query('select count(*)::int n from public.quick_seeks where game = $1', [G])).rows[0].n as number; },
  };
  for (const sc of SCENARIOS) {
    const bad = await runScenario(sc, be);
    ok(bad.length === 0, `줄 시나리오 — ${sc.name}${bad.length ? `\n     ${bad.join('\n     ')}` : ''}`);
  }
  await be.reset();
}

// ================= 시아대전 빠른 대전 · 실력 점수 =================
{
  const QK = 'select public.war_quick($1, $2, $3) r';
  const QOPEN = 'select public.war_quick_open($1) r';
  const REP5 = 'select public.war_pvp_report_verified($1, $2, $3, $4, $5) r';
  // 방 판본 = ROOM_VERSION (src/net/rooms.ts — 지워지는 문법만 쓰는 파일이 아니라 불러오지 않고 숫자만 읽는다)
  const VER = WAR_RULES * 100 + Number(/export const PVP_PROTO = (\d+);/.exec(readFileSync(join(here, '../src/net/rooms.ts'), 'utf8'))?.[1]);
  const qa = await signUp('warqa');
  const qb = await signUp('warqb');
  const qc = await signUp('warqc');
  const seek = (u: string, how: string | null = null, drop: string | null = null, ver = VER) => call(u, QK, [ver, how, drop]);
  const prof = async (u: string) => (await db.query('select rating, rated_wins, rated_losses, rating_at, pvp_wins, pvp_games from public.war_profiles where user_id = $1', [u])).rows[0] as Row | undefined;
  const coins = async (u: string) => Number((await db.query('select sia_coins from public.wallets where user_id = $1', [u])).rows[0]?.sia_coins ?? 0);
  const clearSeeks = () => db.query(`delete from public.quick_seeks where game = 'war'`);
  /** 두 사람을 짝지어 판을 열고 손님이 들어온다 → 방 키 · 진영 (둘이 모인 지 2분 지난 것으로) */
  async function quickMatch(u1: string, u2: string): Promise<{ key: string; blue: string; red: string; code: string }> {
    await clearSeeks();
    await seek(u1);
    // 점수 차가 커도 만나게: 먼저 온 사람이 1분 기다린 것으로 (50초부터는 누구와도 짝이 된다)
    await db.query(`update public.quick_seeks set since = since - interval '60 seconds' where game = 'war' and user_id = $1`, [u1]);
    const p = (await seek(u2)).ok as Row;
    if (p?.state !== 'pair' || p.peer !== u1) throw new Error(`짝이 안 됐다 ${JSON.stringify(p)}`);
    const host = p.seat === 0 ? u2 : u1;
    const o = await call(host, QOPEN, [p.code]);
    if (!o.ok?.no) throw new Error(`판을 못 열었다 ${JSON.stringify(o)}`);
    const key = `${p.code}:${o.ok.no}`;
    const j = await call(host === u1 ? u2 : u1, JOIN, [key]);
    if (j.ok?.seed !== o.ok.seed) throw new Error(`손님이 못 들어왔다 ${JSON.stringify(j)}`);
    await db.query(`update public.war_pvp_matches set joined_at = now() - interval '120 seconds' where room_key = $1`, [key]);
    const m = (await db.query('select blue, red from public.war_pvp_matches where room_key = $1', [key])).rows[0] as Row;
    return { key, blue: m.blue, red: m.red, code: p.code };
  }
  /** 청(0) · 홍(1) 이 이긴 것으로 두 사람이 보낸다 (진 사람 먼저 → 바로 기록) → [진 사람이 받은 답, 이긴 사람이 받은 답] */
  async function settle(m: { key: string; blue: string; red: string }, winner: 0 | 1): Promise<[Row, Row]> {
    const [w, l] = winner === 0 ? [m.blue, m.red] : [m.red, m.blue];
    const r1 = (await svc(REP5, [m.key, l, winner, 9, null])).ok as Row;
    const r2 = (await svc(REP5, [m.key, w, winner, 9, null])).ok as Row;
    return [r1, r2];
  }

  // ---- 권한 · 인자 ----
  ok((await call(null, QK, [VER, null, null])).error?.includes('permission') === true, '로그인 없이 war_quick 못 부름');
  ok((await call(null, QOPEN, ['abcd12'])).error?.includes('permission') === true, '로그인 없이 war_quick_open 못 부름');
  ok((await seek(qa, null, null, 0)).error?.includes('bad game') === true && (await seek(qa, 'pause')).error?.includes('bad game') === true
    && (await seek(qa, null, 'AB')).error?.includes('bad game') === true, 'war_quick 인자 검사');
  ok((await call(qa, QOPEN, ['AB'])).error?.includes('bad game') === true, 'war_quick_open 방 코드 모양');
  for (const [sql, params] of [
    [`select public._quick_seek('war', $1, 1, 1000, null, null, null) r`, [qa]], [`select public._quick_open('war', $1, 'abcd12') r`, [qa]],
    ['select public._quick_const() r', []], ['select public._quick_fits(0, 0) r', []],
    [`select public._war_pvp_open($1, 'abcd12', $2, 0, now()) r`, [qa, qb]], [`select public._war_rate('x', $1, $2) r`, [qa, qb]],
    ['select count(*) r from public.quick_seeks', []],
  ] as [string, unknown[]][]) {
    ok((await call(qa, sql, params)).error?.includes('permission') === true, `사용자는 못 부름: ${sql.slice(0, 44)}`);
  }

  // ---- 찾기 → 짝 → 판 열기 ----
  const w1 = (await seek(qa)).ok as Row;
  ok(w1?.state === 'wait' && w1.mine === 1000 && w1.waited >= 0 && w1.code === undefined, `혼자면 기다린다 ${JSON.stringify(w1)}`);
  ok((await prof(qa))?.rating === 1000, '찾기를 부르면 내 줄(war_profiles)이 생기고 점수는 1000');
  const p1 = (await seek(qb)).ok as Row;
  ok(p1?.state === 'pair' && p1.peer === qa && p1.name === 'warqa' && p1.rating === 1000 && p1.mine === 1000 && /^q[0-9a-f]{20}$/.test(p1.code) && p1.opened === false && [0, 1].includes(p1.seat),
    `둘이면 짝: 상대 이름 · 점수 · 방 · 자리 ${JSON.stringify(p1)}`);
  const p2 = (await seek(qa)).ok as Row;
  ok(p2?.state === 'pair' && p2.peer === qb && p2.name === 'warqb' && p2.code === p1.code && p2.seat === 1 - p1.seat, `상대도 같은 방 · 다른 자리 ${JSON.stringify(p2)}`);
  ok((await call(qc, QOPEN, [p1.code])).error?.includes('no pair') === true, '짝이 아닌 사람은 그 방의 판을 못 연다');
  ok((await call(qa, QOPEN, ['q00000000000000000000'])).error?.includes('no pair') === true, '다른 방 코드로는 못 연다');
  const opened = await call(qa, QOPEN, [p1.code]);
  const key1 = `${p1.code}:${opened.ok?.no}`;
  const m1 = (await db.query('select blue, red, host, quick_at, rated, rules from public.war_pvp_matches where room_key = $1', [key1])).rows[0] as Row | undefined;
  ok(opened.ok?.no > 0 && Number.isInteger(opened.ok.seed) && m1?.host === qa && m1.quick_at != null && m1.rated === null && m1.rules === WAR_RULES
    && (p2.seat === 0 ? m1.blue === qa && m1.red === qb : m1.blue === qb && m1.red === qa), `판 열기: 진영은 서버가 정한 자리 · quick_at ${JSON.stringify(m1)}`);
  ok((await call(qa, QOPEN, [p1.code])).error?.includes('no pair') === true && (await call(qb, QOPEN, [p1.code])).error?.includes('no pair') === true, '판은 한 번만 열린다');
  ok((await db.query('select count(*)::int n from public.war_pvp_matches where room_key like $1', [`${p1.code}:%`])).rows[0].n === 1, '그 방의 판은 하나');
  ok(((await seek(qb)).ok as Row)?.opened === true, '열린 뒤 다시 물으면 opened');
  ok((await call(qb, JOIN, [key1])).ok?.seed === opened.ok.seed, '손님은 war_pvp_join 그대로');
  await db.query(`update public.war_pvp_matches set joined_at = now() - interval '120 seconds' where room_key = $1`, [key1]);

  // ---- 점수: 판이 전적에 들어가는 그때 ----
  const loser1 = m1!.red as string;
  const winner1 = m1!.blue as string;
  const c0 = [await coins(winner1), await coins(loser1)];
  const rl = (await svc(REP5, [key1, loser1, 0, 9, null])).ok as Row;
  ok(rl?.recorded === true && rl.quick === true && rl.rated?.before === 1000 && rl.rated.after === ratedAfter(1000, 1000)[1], `진 사람의 보고 → 기록 · 점수 ${JSON.stringify(rl)}`);
  const rw = (await svc(REP5, [key1, winner1, 0, 9, null])).ok as Row;
  ok(rw?.recorded === true && rw.quick === true && rw.rated?.before === 1000 && rw.rated.after === ratedAfter(1000, 1000)[0], `이긴 사람이 받은 답의 점수 ${JSON.stringify(rw?.rated)}`);
  const pw = await prof(winner1);
  const pl = await prof(loser1);
  ok(pw?.rating === 1016 && pw.rated_wins === 1 && pw.rated_losses === 0 && pw.rating_at != null && pl?.rating === 984 && pl.rated_wins === 0 && pl.rated_losses === 1,
    `두 사람의 점수 · 승패 ${JSON.stringify([pw, pl])}`);
  ok(pw?.pvp_wins === 1 && pw.pvp_games === 1 && pl?.pvp_games === 1, '전적(승수 · 판 수)은 전처럼 들어간다');
  ok((await coins(winner1)) === c0[0] + 1 && (await coins(loser1)) === c0[1] + 1, '해피코인은 전처럼 판당 한 번씩 — 점수로 더 주는 것은 없다');
  const m1b = (await db.query('select rated, rated_at from public.war_pvp_matches where room_key = $1', [key1])).rows[0] as Row;
  ok(JSON.stringify(m1b.rated) === JSON.stringify({ by: [[1000, 1016], [1000, 984]] }) && m1b.rated_at != null && !JSON.stringify(m1b.rated).includes(qa.slice(0, 8)),
    `판에는 자리 순서 [청, 홍] 로 적고 사람 id 는 없다 ${JSON.stringify(m1b.rated)}`);
  const again = (await svc(REP5, [key1, winner1, 0, 9, null])).ok as Row;
  ok(again?.rated?.after === 1016 && (await prof(winner1))?.rating === 1016, '다시 보내도 점수는 한 번만');
  const st = (await call(winner1, 'select public.war_state() r')).ok as Row;
  ok(st?.rating === 1016 && st.ratedWins === 1 && st.ratedLosses === 0 && st.pvpWins === 1, `war_state 에 실력 점수 ${JSON.stringify([st?.rating, st?.ratedWins, st?.ratedLosses])}`);

  // ---- 방에서 연 판 · 무승부 · 어긋난 판은 점수가 없다 ----
  {
    const o = (await call(qa, OPEN, ['roomxy', qb, 0])).ok;
    const k = `roomxy:${o.no}`;
    await call(qb, JOIN, [k]);
    const before = [(await prof(qa))?.rating, (await prof(qb))?.rating];
    const r = (await svc(REP5, [k, qb, 0, 9, null])).ok as Row;
    ok(r?.recorded === true && r.quick === false && r.rated === null && (await prof(qa))?.rating === before[0] && (await prof(qb))?.rating === before[1],
      `방에서 연 판은 전적만 — 점수는 그대로 ${JSON.stringify([r?.quick, r?.rated])}`);
    ok((await db.query('select quick_at, rated from public.war_pvp_matches where room_key = $1', [k])).rows[0].quick_at === null, 'war_pvp_open 으로 연 판에는 quick_at 이 없다');
  }
  {
    const m = await quickMatch(qa, qb);
    const before = [(await prof(m.blue))?.rating, (await prof(m.red))?.rating];
    await svc(REP5, [m.key, m.blue, -1, 12, null]);
    const r = (await svc(REP5, [m.key, m.red, -1, 12, null])).ok as Row;
    ok(r?.recorded === false && r.quick === true && r.rated === null && (await prof(m.blue))?.rating === before[0] && (await prof(m.red))?.rating === before[1], '무승부는 점수가 없다');
  }
  {
    const m = await quickMatch(qa, qb);
    const before = [(await prof(m.blue))?.rating, (await prof(m.red))?.rating];
    await svc(REP5, [m.key, m.blue, 0, 9, null]);
    const r = (await svc(REP5, [m.key, m.red, 1, 9, null])).ok as Row;
    ok(r?.disputed === true && r.rated === null && (await prof(m.blue))?.rating === before[0] && (await prof(m.red))?.rating === before[1], '두 기기의 결과가 어긋난 판은 점수가 없다');
  }
  // ---- 이긴 사람만 보낸 판: 전적과 같이 열두 시간쯤 뒤에, 그때의 점수로 ----
  {
    const m = await quickMatch(qa, qb);
    const before = [(await prof(m.blue))!.rating as number, (await prof(m.red))!.rating as number];
    const r = (await svc(REP5, [m.key, m.blue, 0, 9, null])).ok as Row;
    ok(r?.pending === true && r.quick === true && r.rated === null && (await prof(m.blue))?.rating === before[0], '이긴 사람만 보냈으면 점수도 기다린다');
    await db.query(`update public.war_pvp_matches set claim_at = now() - interval '4 minutes', joined_at = now() - interval '721 minutes' where room_key = $1`, [m.key]);
    await call(m.red, 'select public.war_state() r');
    const [wa, la] = ratedAfter(before[0], before[1]);
    ok((await prof(m.blue))?.rating === wa && (await prof(m.red))?.rating === la, `기다리던 판이 기록될 때 점수도 반영 ${JSON.stringify([before, wa, la])}`);
    const late = (await svc(REP5, [m.key, m.blue, 0, 9, null])).ok as Row;
    ok(late?.recorded === true && late.rated?.before === before[0] && late.rated.after === wa, '나중에 다시 물으면 그 판의 점수 변화를 받는다');
  }

  // ---- 같은 두 사람은 하루(한국 시간) 10판까지만 점수에 ----
  {
    const u1 = await signUp('warqd');
    const u2 = await signUp('warqe');
    const cap = (await db.query(`select (public._rating_const()->>'pairPerDay')::int n`)).rows[0].n as number;
    ok(cap === RATED_PAIR_DAY, `하루 한도 = rating.ts RATED_PAIR_DAY (${cap})`);
    for (let i = 0; i < cap; i++) await settle(await quickMatch(u1, u2), 0);
    const mid = [(await prof(u1))!, (await prof(u2))!];
    ok(mid[0].rated_wins + mid[0].rated_losses === cap && mid[0].rating + mid[1].rating === 2000, `${cap}판까지는 점수에 들어간다 (두 사람 점수의 합은 그대로) ${JSON.stringify(mid.map((x) => x.rating))}`);
    const m = await quickMatch(u1, u2);
    const [r1, r2] = await settle(m, 0);
    const end = [(await prof(u1))!, (await prof(u2))!];
    ok(r1?.recorded === true && r1.rated?.skip === 'pair' && r2?.rated?.skip === 'pair' && end[0].rating === mid[0].rating && end[1].rating === mid[1].rating
      && end[0].rated_wins + end[0].rated_losses === cap && end[0].pvp_games === cap + 1, `그 뒤 판은 전적만 (rated = {"skip":"pair"}) ${JSON.stringify(r1?.rated)}`);
    // 어제 매긴 판은 오늘 한도에 들어가지 않는다
    await db.query(`update public.war_pvp_matches set rated_at = rated_at - interval '1 day' where rated ? 'by' and ((blue = $1 and red = $2) or (blue = $2 and red = $1))`, [u1, u2]);
    const [r3] = await settle(await quickMatch(u1, u2), 0);
    ok(typeof r3?.rated?.after === 'number', '날이 바뀌면 다시 점수에 들어간다');
    // 다른 사람과의 판은 따로 센다
    const [r4] = await settle(await quickMatch(u1, qc), 0);
    ok(typeof r4?.rated?.after === 'number', '상대가 다르면 한도도 따로다');
  }
  // ---- 점수는 0 아래로 내려가지 않는다 · 식은 rating.ts 와 같다 ----
  {
    const u1 = await signUp('warqf');
    const u2 = await signUp('warqg');
    for (const [w, l] of [[1000, 0], [1500, 1000], [1000, 1500], [3, 2]] as [number, number][]) {
      const m = await quickMatch(u1, u2);
      await db.query('update public.war_profiles set rating = $2 where user_id = $1', [m.blue, w]);
      await db.query('update public.war_profiles set rating = $2 where user_id = $1', [m.red, l]);
      await settle(m, 0);
      const [wa, la] = ratedAfter(w, l);
      ok((await prof(m.blue))?.rating === wa && (await prof(m.red))?.rating === la && la >= 0, `점수 ${w} 가 ${l} 을 이기면 ${wa} · ${la}`);
    }
  }

  // ---- 짝이 되지 않는 사이: 차단 · 오늘 판을 다 한 상대 · 판본 ----
  {
    const u1 = await signUp('warqh');
    const u2 = await signUp('warqi');
    await clearSeeks();
    await db.query('insert into public.user_blocks (user_id, blocked) values ($1, $2)', [u1, u2]);
    await seek(u1);
    ok(((await seek(u2)).ok as Row)?.state === 'wait' && ((await seek(u1)).ok as Row)?.state === 'wait', '차단한 사이는 짝이 되지 않는다');
    await db.query('delete from public.user_blocks where user_id = $1', [u1]);
    ok(((await seek(u2)).ok as Row)?.state === 'pair', '차단을 풀면 짝이 된다');
    await clearSeeks();
    // 같은 두 사람의 판이 하루 한도(pair_per_day)만큼이면 war_quick 이 그 상대를 건너뛴다 (열어 봐야 'daily limit' 이다)
    const lim = (await db.query(`select public._war_pvp_const('pair_per_day') n`)).rows[0].n as number;
    for (let i = 0; i < lim - 1; i++) {
      await db.query(`insert into public.war_pvp_matches (room_key, blue, red, host, seed, rules, joined_at) values ($1, $2, $3, $2, 1, $4, now())`, [`fill${i}xx:1`, u1, u2, WAR_RULES]);
    }
    await seek(u1);
    ok(((await seek(u2)).ok as Row)?.state === 'pair', `오늘 ${lim - 1}판까지는 짝이 된다`);
    await clearSeeks();
    await db.query(`insert into public.war_pvp_matches (room_key, blue, red, host, seed, rules, joined_at) values ('filllastx:1', $2, $1, $2, 1, $3, now())`, [u1, u2, WAR_RULES]);
    await seek(u1);
    ok(((await seek(u2)).ok as Row)?.state === 'wait' && ((await seek(u1)).ok as Row)?.state === 'wait', `오늘 ${lim}판을 다 한 상대는 고르지 않는다`);
    ok(((await seek(qc)).ok as Row)?.state === 'pair', '다른 사람과는 짝이 된다');
    await clearSeeks();
    // 서버의 판본과 다른 기기는 찾지 못한다 (옛 탭 · 새 탭 모두). 줄도 생기지 않는다 — 그만 찾기 · 쉬기는 판본을 보지 않는다
    const olds = [VER - 100, VER - 1, VER + 1, VER + 100, WAR_RULES];
    const errs: unknown[] = [];
    for (const v of olds) errs.push((await seek(qa, null, null, v)).error?.includes('old rules'));
    ok(errs.every((e) => e === true), `판본이 다르면 찾지 못한다 — old rules ${JSON.stringify(errs)}`);
    ok((await db.query(`select count(*)::int n from public.quick_seeks where game = 'war'`)).rows[0].n === 0, '거절된 찾기는 줄을 만들지 않는다');
    ok(((await seek(qa)).ok as Row)?.state === 'wait', `지금 판본(${VER})은 찾는다`);
    ok(((await seek(qa, 'rest', null, VER - 100)).ok as Row)?.state === 'none' && ((await seek(qa, 'stop', null, VER - 100)).ok as Row)?.state === 'none', '옛 탭도 쉬기 · 그만 찾기는 된다');
    await clearSeeks();
  }

  // ---- 쉬기 · 그만 찾기 · 못 만남 (war_quick 을 거쳐) ----
  {
    await clearSeeks();
    await seek(qa);
    ok(((await seek(qa, 'rest')).ok as Row)?.state === 'none' && ((await seek(qc)).ok as Row)?.state === 'wait', '쉬는 사람은 고르지 않는다');
    ok(((await seek(qa)).ok as Row)?.state === 'pair', '돌아오면 다시 찾는다');
    const code = ((await seek(qc)).ok as Row).code as string;
    ok(((await seek(qc, null, code)).ok as Row)?.state === 'wait' && ((await seek(qa)).ok as Row)?.state === 'wait', '못 만났다고 알리면 두 줄이 풀리고 서로 다시 고르지 않는다');
    ok(((await seek(qa, 'stop')).ok as Row)?.state === 'none' && (await db.query(`select count(*)::int n from public.quick_seeks where game = 'war' and user_id = $1`, [qa])).rows[0].n === 0, '그만 찾으면 줄이 지워진다');
    ok((await call(qc, QOPEN, [code])).error?.includes('no pair') === true, '풀린 짝의 방은 못 연다');
    // 판을 열지 못하면(같은 상대와 오늘 한도 등) 줄도 그대로다 — 한 트랜잭션
    await clearSeeks();
    await seek(qa);
    const p = (await seek(qc)).ok as Row;
    await db.query(`insert into public.war_pvp_matches (room_key, blue, red, host, seed, rules, joined_at) select 'cap' || g || 'xx:1', $1, $2, $1, 1, $3, now() from generate_series(1, 20) g`, [qa, qc, WAR_RULES]);
    const fail = await call(qc, QOPEN, [p.code]);
    ok(fail.error?.includes('daily limit') === true && (await db.query(`select count(*)::int n from public.quick_seeks where game = 'war' and opened_at is not null`)).rows[0].n === 0,
      `판을 열지 못하면 줄은 열림이 되지 않는다 ${JSON.stringify(fail)}`);
    await db.query(`delete from public.war_pvp_matches where room_key like 'cap%'`);
    await clearSeeks();
  }

  // ---- 닫힌 게임: 새로 찾기 · 판 열기는 막히고, 그만 찾기 · 쉬기는 된다. 관리자는 지나간다 ----
  {
    await clearSeeks();
    await seek(qa);
    const p = (await seek(qc)).ok as Row;
    await db.exec(`update public.app_settings set value = 'false'::jsonb where key = 'game_open:war'`);
    ok((await seek(qa)).error?.includes('game closed') === true, '닫힌 게임에서는 찾지 못한다');
    ok((await call(qc, QOPEN, [p.code])).error?.includes('game closed') === true, '닫힌 게임에서는 판을 열지 못한다');
    ok(((await seek(qa, 'rest')).ok as Row)?.state === 'none' && ((await seek(qc, 'stop')).ok as Row)?.state === 'none', '닫힌 뒤에도 쉬기 · 그만 찾기는 된다');
    await db.query('update public.profiles set is_admin = true where id = $1', [qc]);
    ok(((await seek(qc)).ok as Row)?.state === 'wait', '관리자는 닫힌 게임에서도 찾을 수 있다');
    await db.exec(`update public.app_settings set value = 'true'::jsonb where key = 'game_open:war'`);
    await clearSeeks();
  }

  // ---- 실력 점수 랭킹: 점수 판을 한 사람만 · 점수 순 · 관리자는 빠진다 (qc 는 위에서 관리자가 됐다) ----
  {
    const rows = await as(null, 'select * from public.war_rating_ranking order by place');
    ok(rows.length > 0 && rows.every((r, i) => r.place === i + 1 && r.total === rows.length && (i === 0 || rows[i - 1].rating >= r.rating)), `랭킹은 점수 순 (${rows.length}명)`);
    ok(rows.every((r) => r.wins + r.losses > 0) && !rows.some((r) => r.user_id === qc) && (await prof(qc))!.rated_wins + (await prof(qc))!.rated_losses > 0, '점수 판을 한 사람만 나오고 관리자는 빠진다');
    const top = rows[0];
    const tier = (await db.query('select public._rating_tier($1) r', [top.rating])).rows[0].r as Row;
    ok(top.tier === tier.name && top.tier_id === tier.id && top.tier === tierOf(top.rating).name && typeof top.nickname === 'string' && top.reached_at != null, `등급 이름 = rating.ts ${JSON.stringify([top.rating, top.tier])}`);
    ok(JSON.stringify(Object.keys(top).sort()) === JSON.stringify(['losses', 'nickname', 'place', 'rating', 'reached_at', 'tier', 'tier_id', 'total', 'user_id', 'wins']), '랭킹 뷰의 열은 벽바둑 것과 같다 (로비가 같은 코드로 읽는다)');
    ok((await call(qa, `insert into public.war_rating_ranking (user_id) values ('${qa}') returning 1 r`)).error != null, '랭킹 뷰에는 못 쓴다');
  }

  // ---- 판 접기 (war_pvp_void): 막 열린 판만 없던 일로 한다 — 지운 판은 누구의 기록도 되지 않는다 ----
  {
    const VOID = 'select public.war_pvp_void($1) r';
    const va = await signUp('warva');
    const vb = await signUp('warvb');
    const vc = await signUp('warvc');
    const has = async (k: string) => (await db.query('select count(*)::int n from public.war_pvp_matches where room_key = $1', [k])).rows[0].n === 1;
    const stateOf = async (k: string) => (await db.query('select state from public.war_pvp_matches where room_key = $1', [k])).rows[0]?.state as string | undefined;
    /** va = 방장 · 청군(0), vb = 홍군(1) */
    const open = async (code: string, join: boolean): Promise<string> => {
      const o = (await call(va, OPEN, [code, vb, 0])).ok;
      const k = `${code}:${o?.no}`;
      if (join && (await call(vb, JOIN, [k])).ok?.seed !== o.seed) throw new Error(`손님이 못 들어왔다 ${k}`);
      return k;
    };
    /** 손님이 들어온 지 sec 초 지난 것으로 */
    const age = (k: string, sec: number) => db.query('update public.war_pvp_matches set joined_at = now() - make_interval(secs => $2) where room_key = $1', [k, sec]);

    // 권한 · 숫자
    ok((await call(null, VOID, ['voidaa:1'])).error?.includes('permission') === true, '로그인 없이 war_pvp_void 못 부름');
    ok((await call(va, `select public._war_pvp_const('void_sec') r`)).error?.includes('permission') === true, '사용자는 _war_pvp_const 를 못 부른다');
    const c = (await db.query(`select public._war_pvp_const('void_sec') v, public._war_pvp_const('pair_per_day') p, public._war_pvp_const('pending_min') pm,
      public._war_pvp_const('join_min') j, public._war_pvp_const('open_max') o, public._war_pvp_const('settle_min') s`)).rows[0] as Row;
    ok(c.v * 1000 === PVP_VOID_MS, `_war_pvp_const('void_sec') = duel.ts PVP_VOID_MS (${c.v}초)`);
    {
      // 빠른 대전 판에 들어갈 수 있는 시간: 기기가 만나기를 기다리는 시간(QUICK_MEET_MS)보다 길고, 방 판(join_min)보다 훨씬 짧다
      const qj = Number((await db.query(`select public._war_pvp_const('quick_join_sec') v`)).rows[0].v);
      ok(qj * 1000 > QUICK_MEET_MS && qj < c.j * 60, `_war_pvp_const('quick_join_sec') ${qj}초: 만나는 시간 ${QUICK_MEET_MS / 1000}초보다 길고 join_min 보다 짧다`);
    }
    ok(c.p === 20 && c.pm === 3 && c.j === 5 && c.o === 10 && c.s === 720, `_war_pvp_const 의 다른 숫자는 그대로 ${JSON.stringify(c)}`);

    // 없는 판 · 남의 판: true (접을 판이 서버에 없다) — 남의 판은 건드리지 않는다
    ok((await call(va, VOID, ['voidaa:1'])).ok === true && (await call(va, VOID, [null])).ok === true, '없는 판은 true');
    const k0 = await open('voidaa', true);
    ok((await call(vc, VOID, [k0])).ok === true && (await has(k0)), '남의 판은 true 지만 판은 그대로다');
    // 손님이 들어온 지 30초 안 + 부른 사람의 보고가 없다 → 지운다 (어느 쪽이든)
    await age(k0, 20);
    ok((await call(vb, VOID, [k0])).ok === true && !(await has(k0)), '들어온 지 30초 안이면 없던 일로 한다 (손님)');
    ok((await svc(REP5, [k0, va, 0, 1, null])).error?.includes('no game') === true && (await svc(REP5, [k0, vb, 1, 1, null])).error?.includes('no game') === true, '지운 판은 누구의 보고도 받지 않는다 (no game)');
    const k0b = await open('voidaa', true);
    ok((await call(va, VOID, [k0b])).ok === true && !(await has(k0b)) && (await call(va, VOID, [k0b])).ok === true, '방장도 같다 · 두 번 불러도 true');

    // 손님이 아직 안 들어온 판: 언제든 지운다. 뒤늦은 들어가기는 no game
    const k1 = await open('voidab', false);
    await db.query(`update public.war_pvp_matches set created_at = now() - interval '4 minutes' where room_key = $1`, [k1]);
    ok((await call(vb, VOID, [k1])).ok === true && !(await has(k1)), '안 들어온 판은 손님 자리의 사람도 지운다');
    ok((await call(vb, JOIN, [k1])).error?.includes('no game') === true, '지운 판에는 뒤늦게 들어가지 못한다');
    const k1b = await open('voidab', false);
    ok((await call(va, VOID, [k1b])).ok === true && !(await has(k1b)), '방장이 연 판을 쓰지 않을 때도 지운다');

    // 들어온 지 30초가 지난 판은 무를 수 없다
    const k2 = await open('voidac', true);
    await age(k2, 40);
    ok((await call(va, VOID, [k2])).ok === false && (await call(vb, VOID, [k2])).ok === false && (await has(k2)) && (await stateOf(k2)) === 'open', '들어온 지 30초가 지나면 무를 수 없다 (판은 그대로)');
    // 보고를 보낸 사람은 무를 수 없다. 상대 혼자 보낸 '내가 이김'이 걸려 있어도 보고가 없는 쪽은 없던 일로 할 수 있다
    await age(k2, 20);
    const pend = (await svc(REP5, [k2, va, 0, 1, null])).ok as Row;
    ok(pend?.pending === true && (await stateOf(k2)) === 'open', `이긴 사람만 보낸 판은 기다린다 ${JSON.stringify(pend)}`);
    ok((await call(va, VOID, [k2])).ok === false && (await has(k2)), '보고를 보낸 사람은 그 판을 무를 수 없다');
    // (war_state 가 내 줄을 만든다 — 앞뒤를 같은 모양으로 견주려고 먼저 부른다)
    await call(va, 'select public.war_state() r');
    await call(vb, 'select public.war_state() r');
    const before = [await prof(va), await prof(vb)];
    ok((await call(vb, VOID, [k2])).ok === true && !(await has(k2)), "상대 혼자 보낸 '내가 이김'이 걸려 있어도 없던 일로 한다");
    await call(va, 'select public.war_state() r');
    await call(vb, 'select public.war_state() r');
    const after = [await prof(va), await prof(vb)];
    ok(JSON.stringify(after) === JSON.stringify(before) && (after[0]?.pvp_wins ?? 0) === 0 && (after[1]?.pvp_games ?? 0) === 0, `그 보고는 전적이 되지 않는다 ${JSON.stringify(after)}`);
    // 무승부라고 보낸 사람도 자기 보고가 있으니 무를 수 없다
    const k2b = await open('voidac', true);
    await svc(REP5, [k2b, vb, -1, 1, null]);
    ok((await call(vb, VOID, [k2b])).ok === false && (await has(k2b)) && (await call(va, VOID, [k2b])).ok === true && !(await has(k2b)), '무승부 보고도 보고다: 보낸 사람은 못 무르고 상대는 무른다');

    // 끝난 판은 무를 수 없다: 기록됨 · 어긋남 · 무승부
    const k3 = await open('voidad', true);
    const rec = (await svc(REP5, [k3, vb, 0, 1, null])).ok as Row;
    ok(rec?.recorded === true && (await stateOf(k3)) === 'recorded' && (await call(va, VOID, [k3])).ok === false && (await call(vb, VOID, [k3])).ok === false && (await has(k3)),
      `기록된 판은 무를 수 없다 (진 사람의 '내가 졌다'는 30초 안이라도 바로 기록된다) ${JSON.stringify(rec?.recorded)}`);
    const k4 = await open('voidae', true);
    await svc(REP5, [k4, va, 0, 1, null]);
    await svc(REP5, [k4, vb, 1, 1, null]);
    ok((await stateOf(k4)) === 'disputed' && (await call(va, VOID, [k4])).ok === false && (await call(vb, VOID, [k4])).ok === false && (await has(k4)), '어긋난 판은 무를 수 없다');
    const k5 = await open('voidaf', true);
    await svc(REP5, [k5, va, -1, 1, null]);
    await svc(REP5, [k5, vb, -1, 1, null]);
    ok((await stateOf(k5)) === 'draw' && (await call(va, VOID, [k5])).ok === false && (await has(k5)), '무승부로 닫힌 판은 무를 수 없다');

    // war_pvp_status: 비웠다 돌아온 기기가 상대의 답을 못 받을 때 묻는다 — 끝난 판을 혼자 이어 가지 않게
    {
      const STATUS = 'select public.war_pvp_status($1) r';
      const seen = async (k: string | null) => [(await call(va, STATUS, [k])).ok, (await call(vb, STATUS, [k])).ok, (await call(vc, STATUS, [k])).ok].join();
      ok((await call(null, STATUS, [k3])).error?.includes('permission') === true, '로그인 없이 war_pvp_status 못 부름');
      ok((await seen('voidzz:1')) === 'none,none,none' && (await seen(null)) === 'none,none,none', "없는 판은 'none'");
      ok((await seen(k3)) === 'win,lose,none', `기록된 판은 이겼는지 졌는지 (남에게는 'none') ${await seen(k3)}`);
      ok((await seen(k4)) === 'none,none,none' && (await seen(k5)) === 'none,none,none', "어긋난 판 · 무승부로 닫힌 판은 'none' (전적에 남지 않는다)");
      // 진 사람이 뒤에 다른 결과를 또 보내도 (고친 기기) 기록된 결과를 말한다
      await svc(REP5, [k3, va, 1, 1, null]);
      ok((await seen(k3)) === 'win,lose,none', '기록된 뒤에 온 보고는 답을 바꾸지 않는다');
      // 판 줄이 치워진 뒤에도 기록(war_pvp_results)으로 답한다
      await db.query('delete from public.war_pvp_matches where room_key = $1', [k3]);
      ok((await seen(k3)) === 'win,lose,none', '사흘 지나 치워진 판도 기록으로 답한다');
      const k6 = await open('voidag', true);
      ok((await seen(k6)) === 'open,open,none', "열려 있고 보고가 없으면 두 사람에게만 'open'");
      await svc(REP5, [k6, va, 0, 1, null]);
      ok((await seen(k6)) === 'open,claimed,none' && (await stateOf(k6)) === 'open', "상대의 보고가 와 있으면 'claimed' (내 보고만 있으면 'open')");
      await db.query(`update public.app_settings set value = 'false'::jsonb where key = 'game_open:war'`);
      ok((await seen(k6)) === 'open,claimed,none', '게임이 닫혀 있어도 물을 수 있다');
      await db.query(`update public.app_settings set value = 'true'::jsonb where key = 'game_open:war'`);
      await call(vb, VOID, [k6]);
      ok((await seen(k6)) === 'none,none,none', "없던 일이 된 판은 'none'");
    }

    // 빠른 대전 판: 열리자마자 한쪽이 혼자 '내가 이김'을 보내도, 상대가 그 판을 접으면 점수도 전적도 움직이지 않는다
    {
      const m = await quickMatch(va, vb);
      await age(m.key, 5);
      const [w, l] = [m.blue, m.red];
      const r0 = [await prof(w), await prof(l)];
      const solo = (await svc(REP5, [m.key, w, 0, 1, null])).ok as Row;
      ok(solo?.pending === true && solo.quick === true, `빠른 대전: 혼자 보낸 승리는 기다린다 ${JSON.stringify(solo)}`);
      ok((await call(l, VOID, [m.key])).ok === true && !(await has(m.key)), '빠른 대전 판도 막 열렸으면 없던 일로 한다');
      // 열두 시간이 지나도 (정산이 돌아도) 기록될 판이 없다
      await call(w, 'select public.war_state() r');
      const r1 = [await prof(w), await prof(l)];
      ok(JSON.stringify(r1) === JSON.stringify(r0), `접은 판은 점수 · 전적에 들어가지 않는다 ${JSON.stringify(r1.map((x) => [x?.rating, x?.pvp_games]))}`);
      ok((await svc(REP5, [m.key, w, 0, 1, null])).error?.includes('no game') === true, '다시 물어도 no game');
      // 2분 지난 빠른 대전 판은 무를 수 없다 → 지는 판을 접어 점수를 지킬 수 없다
      const m2 = await quickMatch(va, vb);
      ok((await call(m2.red, VOID, [m2.key])).ok === false && (await call(m2.blue, VOID, [m2.key])).ok === false && (await has(m2.key)), '시간이 지난 빠른 대전 판은 무를 수 없다');
      const [lr] = await settle(m2, 0);
      ok(lr?.recorded === true && typeof lr.rated?.after === 'number', '그 판은 그대로 기록되고 점수에 들어간다');
      await clearSeeks();
    }

    // 빠른 대전 판에는 연 지 quick_join_sec(30초) 안에만 들어갈 수 있다 — 방 판은 join_min(5분) 그대로
    {
      await clearSeeks();
      await seek(va);
      await db.query(`update public.quick_seeks set since = since - interval '60 seconds' where game = 'war' and user_id = $1`, [va]);
      const pair = (await seek(vb)).ok as Row;
      if (pair?.state !== 'pair' || pair.peer !== va) throw new Error(`짝이 안 됐다 ${JSON.stringify(pair)}`);
      const [host, guest] = [va, vb];
      const o = (await call(host, QOPEN, [pair.code])).ok as Row;
      if (!o?.no) throw new Error(`판을 못 열었다 ${JSON.stringify(o)}`);
      const key = `${pair.code}:${o.no}`;
      await db.query(`update public.war_pvp_matches set created_at = now() - interval '31 seconds' where room_key = $1`, [key]);
      ok((await call(guest, JOIN, [key])).error?.includes('too late') === true, '빠른 대전 판: 연 지 31초 뒤에는 들어갈 수 없다 (too late)');
      ok((await svc(REP5, [key, host, 0, 1, null])).error?.includes('not joined') === true, '들어오지 않은 빠른 대전 판은 기록되지 않는다 (not joined)');
      await db.query(`update public.war_pvp_matches set created_at = now() - interval '25 seconds' where room_key = $1`, [key]);
      ok((await call(guest, JOIN, [key])).ok?.seed === o.seed, '빠른 대전 판: 30초 안에는 들어간다');
      await db.query(`update public.war_pvp_matches set created_at = now() - interval '10 minutes' where room_key = $1`, [key]);
      ok((await call(guest, JOIN, [key])).ok?.seed === o.seed, '이미 들어온 판은 뒤에 다시 불러도 그대로 답한다');
      await db.query('delete from public.war_pvp_matches where room_key = $1', [key]);
      await clearSeeks();
      // 방 판은 31초 뒤에도 들어간다
      const kr = await open('voidah', false);
      await db.query(`update public.war_pvp_matches set created_at = now() - interval '31 seconds' where room_key = $1`, [kr]);
      ok((await call(vb, JOIN, [kr])).ok?.seed !== undefined, '방 판은 31초 뒤에도 들어간다 (join_min 5분)');
      await db.query('delete from public.war_pvp_matches where room_key = $1', [kr]);
    }

    // 판을 연 사람이 무른 판은 '안 들어온 판' 수에 그대로 센다: 열고 무르기를 되풀이해 씨앗을 고를 수 없다 (open_max 10, join_min 5분)
    {
      const vd = await signUp('warvd');
      const ve = await signUp('warve');
      const voids = async (u: string) => (await db.query('select void_n, void_at from public.war_profiles where user_id = $1', [u])).rows[0] as Row | undefined;
      let opened = 0;
      let err = '';
      const seeds = new Set<number>();
      for (let i = 0; i < 14 && !err; i++) {
        const r = await call(vd, OPEN, ['voidsh', ve, 0]);
        if (r.error) { err = r.error; break; }
        opened++;
        seeds.add(r.ok.seed);
        if ((await call(vd, VOID, [`voidsh:${r.ok.no}`])).ok !== true) err = '무르지 못했다';
      }
      ok(opened === c.o && err.includes('busy') && seeds.size > 1, `열고 무르기는 ${c.o}번까지: ${opened}번 뒤 ${err}`);
      ok((await voids(vd))?.void_n === c.o && (await db.query('select count(*)::int n from public.war_pvp_matches where host = $1', [vd])).rows[0].n === 0, `무른 판 수가 남는다 (${(await voids(vd))?.void_n}) · 판 줄은 없다`);
      // 손님 자리의 사람이 무른 판은 그 사람의 수에 세지 않는다 (연 사람만 씨앗을 골라 열 수 있다)
      ok((await voids(ve)) === undefined || (await voids(ve))?.void_n === 0, '손님 자리의 사람은 세지 않는다');
      // 열린 채 남은 판과 합쳐서 센다
      await db.query(`update public.war_profiles set void_n = $2 where user_id = $1`, [vd, c.o - 1]);
      const last = await call(vd, OPEN, ['voidsh', ve, 0]);
      ok(last.ok?.no != null && (await call(vd, OPEN, ['voidsi', ve, 0])).error?.includes('busy') === true, '무른 판 9 + 열어 둔 판 1 = 10 → busy');
      await call(vd, VOID, [`voidsh:${last.ok.no}`]);
      // join_min 이 지나면 다시 연다 · 그 뒤 첫 무르기에서 1 부터 다시 센다
      await db.query(`update public.war_profiles set void_at = now() - interval '6 minutes' where user_id = $1`, [vd]);
      const again = await call(vd, OPEN, ['voidsh', ve, 0]);
      ok(again.ok?.no != null, '5분이 지나면 다시 열 수 있다');
      await call(vd, VOID, [`voidsh:${again.ok.no}`]);
      ok((await voids(vd))?.void_n === 1, `지난 셈은 버리고 1 부터 다시 센다 (${(await voids(vd))?.void_n})`);
    }

    // 닫힌 게임에서도 접을 수 있다 (닫기만 하므로 _require_open 을 부르지 않는다)
    const k6 = await open('voidag', true);
    await db.exec(`update public.app_settings set value = 'false'::jsonb where key = 'game_open:war'`);
    ok((await call(va, VOID, [k6])).ok === true && !(await has(k6)), '닫힌 게임에서도 판 접기는 된다');
    await db.exec(`update public.app_settings set value = 'true'::jsonb where key = 'game_open:war'`);
  }
}

console.log(`${checks - fails}/${checks} 통과`);
if (fails) process.exit(1);
