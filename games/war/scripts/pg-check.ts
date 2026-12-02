/**
 * 156_war.sql 을 실제 Postgres(PGlite)에서 돌려 본다: 모든 마이그레이션을 차례로 올린 뒤
 * war_state · war_start (난이도 · 진영 · 장군 · 고양이) · war_save / war_load · (war-finish 가 하는 일: 규칙으로 다시 돌리기 → war_finish_verified) ·
 * 별 · 어려움 최단 턴 · 시아코인 · 1:1 승수 기록 · 고양이 조건 · 랭킹 뷰 · 권한.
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

// ---- 1:1 대전 ----
const PVP = 'select public.war_pvp_record_verified($1, $2, $3, $4) r';
ok((await call(a, PVP, ['room1', a, b, 5])).error?.includes('permission') === true, '사용자는 승수 기록 못 함');
ok((await svc(PVP, ['room1', a, a, 5])).error?.includes('bad result') === true, '자기 자신과 대전');
await ageCoins(a);
await ageCoins(b);
const p1 = await svc(PVP, ['room1', b, a, 7]);
ok(p1.ok?.recorded === true && p1.ok.winnerWins === 1 && p1.ok.winnerCoin === true && p1.ok.loserCoin === true, `대전 기록 ${JSON.stringify(p1)}`);
const p1b = (await svc(PVP, ['room1', b, a, 7])).ok;
ok(p1b?.recorded === false && p1b.winnerCoin === true && p1b.loserCoin === true, `같은 방 판은 한 번만 · 받은 시아코인은 알려 줌 ${JSON.stringify(p1b)}`);
{
  // 15초 제한으로 못 받은 사람은 false (화면이 +1 을 보이지 않는다)
  const p2 = (await svc(PVP, ['room2', b, a, 7])).ok;
  ok(p2?.recorded === true && p2.winnerCoin === false && p2.loserCoin === false, `15초 안 두 번째 판은 시아코인 없음 ${JSON.stringify(p2)}`);
  // 169: 못 받은 대전 코인은 나중에 _war_pay_owed 가 준다 (15초가 지난 뒤)
  await ageCoins(a);
  await ageCoins(b);
  const OWED = 'select public._war_pay_owed($1) r';
  ok((await call(b, OWED, [b])).error?.includes('permission') === true, '_war_pay_owed 직접 못 부름');
  ok((await svc(OWED, [b])).ok === true, '이긴 사람 밀린 대전 코인');
  const owed = await db.query(`select user_id from public.sia_coin_logs where ref = 'pvp:room2'`);
  ok(owed.rows.length === 1, `밀린 대전 코인은 한 번 ${owed.rows.length}`);
  await ageCoins(b);
  ok((await svc(OWED, [b])).ok === false, '다 받았으면 더 없음');
  // 상태 검사를 위해 되돌린다
  await db.query(`delete from public.sia_coin_logs where ref = 'pvp:room2'`);
  await db.query('update public.wallets set sia_coins = sia_coins - 1 where user_id = $1', [b]);
  await db.query(`delete from public.war_pvp_results where room_key = 'room2'`);
  await db.query(`update public.war_profiles set pvp_wins = pvp_wins - 1, pvp_games = pvp_games - 1 where user_id = $1`, [b]);
  await db.query(`update public.war_profiles set pvp_games = pvp_games - 1 where user_id = $1`, [a]);
}
const sb = (await call(b, 'select public.war_state() r')).ok;
ok(sb?.pvpWins === 1 && sb.pvpGames === 1 && sb.pvpRank === 1 && sb.siaCoins === 1, `대전 이긴 사람 상태 ${JSON.stringify(sb)}`);
const sa = (await call(a, 'select public.war_state() r')).ok;
ok(sa?.pvpWins === 0 && sa.pvpGames === 1, '대전 진 사람 판 수');
ok((await call(b, `select public._cat_progress_war($1) r`, [b])).error?.includes('permission') === true, '_cat_progress_war 직접 못 부름');
const prog = (await svc(`select public._cat_progress_war($1) r`, [b])).ok;
ok(prog?.have === 1 && prog.need === 3, `대전 승도 고양이 조건 ${JSON.stringify(prog)}`);

// ---- 랭킹 ----
const rows = await as(b, `select mode, nickname, value, place from public.war_ranking order by mode, place`);
ok(rows.length === 2 && rows.some((r) => r.mode === 'pvp' && r.nickname === 'warb' && r.value === 1) && rows.some((r) => r.mode === 'hard' && r.nickname === 'wara'),
  `랭킹 ${JSON.stringify(rows)}`);
ok((await db.query(`select value::boolean v from public.app_settings where key = 'game_open:war'`)).rows[0]?.v === false, 'game_open:war 닫힘');
ok((await svc(`select ('war' = any(public._character_games())) r`)).ok === true, '_character_games 에 war');

console.log(`${checks - fails}/${checks} 통과`);
if (fails) process.exit(1);
