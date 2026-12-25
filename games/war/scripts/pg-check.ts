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
import { WAR_RULES, verifySolo, type Difficulty, type Side } from '../src/rules.ts';
import { autoplay } from '../tests/helpers.ts';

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

console.log(`${checks - fails}/${checks} 통과`);
if (fails) process.exit(1);
