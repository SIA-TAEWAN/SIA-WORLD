/**
 * 20261208035024_hive.sql 을 실제 Postgres(PGlite)에서 돌려 본다: 모든 마이그레이션을 차례로 올린 뒤
 * hive_state · hive_start · (hive-finish 가 하는 일: 규칙으로 다시 돌리기 → hive_finish_verified) · 랭킹 뷰 · 지난주 1등 · 테마 사기/쓰기 · 권한.
 *
 *   npm run pgcheck -- <pg 폴더> [마이그레이션 폴더]
 *   <pg 폴더> = @electric-sql/pglite ≥ 0.4 를 설치한 폴더 (npm i @electric-sql/pglite@0.4)
 */
import { readFileSync, readdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { solveAny } from '../src/bot.ts';
import { HIVE_LEVELS, HIVE_RULES, LEVELS, parseLevel, verifyRun } from '../src/rules.ts';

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
const backdate = (run: string, sec: number) => db.query(`update public.hive_runs set started_at = now() - make_interval(secs => $2) where id = $1`, [run, sec]);
const solLog = (stage: number) => solveAny(parseLevel(LEVELS[stage - 1].rows, LEVELS[stage - 1].maxTurns))!.path;
/** 기록의 턴 수 (내 수 개수) */
const turnsOf = (log: string) => log.split(',').length;
/**
 * 오늘 벌집 하루 미션으로 받은 해피코인. 미션 코인은 지갑에 바로 더해진다 (sia_coin_logs 에는 없다).
 * 오늘의 미션은 날마다 다르게 뽑혀서, '판 2개 깨기'가 뽑힌 날에는 2판을 깰 때 지갑에 10이 더 들어온다
 * → 판 코인만 보는 검사는 지갑에서 이 값을 뺀다 (안 빼면 그런 날에만 틀린다).
 */
const misCoins = async (u: string) =>
  Number((await db.query(`select coalesce(sum(coins), 0)::int n from public.game_missions where user_id = $1 and game = 'hive'`, [u])).rows[0]['n']);
/** 지갑 값에서 하루 미션 코인을 뺀 것 = 판 코인 */
const playCoins = async (u: string, wallet: unknown) => Number(wallet) - (await misCoins(u));

/** Edge Function hive-finish 가 하는 일 (읽기 → 다시 돌리기 → 저장) */
async function finish(user: string, runId: string | null, stage: number, log: string): Promise<{ ok?: any; error?: string }> {
  let serverStage: number;
  let test = false;
  if (runId) {
    const run = (await db.query('select * from public.hive_runs where id = $1', [runId])).rows[0] as Row | undefined;
    if (!run || run.user_id !== user) return { error: 'no run' };
    if (run.finished_at) return { error: 'already finished' };
    test = run.test;
    serverStage = run.stage;
  } else serverStage = 0;
  if (!test) {
    const cur = Number((await db.query('select stage from public.hive_profiles where user_id = $1', [user])).rows[0]?.['stage'] ?? 1);
    if (runId && serverStage !== cur) return { error: 'wrong stage' };
    serverStage = cur;
  }
  let v;
  try { v = verifyRun(serverStage, { stage, log, rules: HIVE_RULES, levels: HIVE_LEVELS }); } catch (e) { return { error: (e as Error).message }; }
  return svc('select public.hive_finish_verified($1, $2, $3, $4, $5, null) r', [user, runId, v.stage, v.turns, log]);
}

const a = await signUp('hivea');
const b = await signUp('hiveb');
const adm = await signUp('hiveadm');
await db.query('update public.profiles set is_admin = true where id = $1', [adm]);

// 상태
let s = (await call(a, 'select public.hive_state() r')).ok;
ok(s?.stage === 1 && s.cleared === 0 && s.lastStage === LEVELS.length && s.weekTop === null && s.isAdmin === false && s.weekCleared === 0, `처음 상태 ${JSON.stringify(s)}`);
ok(!!(await call(null, 'select public.hive_state() r')).error, '로그인 안 하면 hive_state 못 부름');

// 시작 · 끝
const r1 = (await call(a, 'select public.hive_start() r')).ok;
ok(r1?.stage === 1 && r1.test === false && typeof r1.run === 'string', `시작 ${JSON.stringify(r1)}`);
ok((await call(a, 'select public.hive_start(5) r')).error?.includes('not admin') === true, '관리자가 아니면 판을 못 고름');
ok((await call(a, 'select public.hive_start() r')).ok?.run === r1.run, '같은 판을 다시 시작하면 같은 판 id (이어하기)');
ok(Number((await db.query('select count(*)::int n from public.hive_runs where user_id = $1', [a])).rows[0]['n']) === 1, '판을 새로 만들지 않는다');
// 12시간이 넘은 안 끝난 판은 다시 주지 않는다 (다시 준 판도 24시간 '너무 늦음'까지 넉넉히)
await backdate(r1.run, 11 * 3600);
ok((await call(a, 'select public.hive_start() r')).ok?.run === r1.run, '11시간 된 판은 그대로');
await backdate(r1.run, 13 * 3600);
const r1b = (await call(a, 'select public.hive_start() r')).ok;
ok(!!r1b?.run && r1b.run !== r1.run, '13시간 된 판은 새 판');
await db.query('delete from public.hive_runs where id = $1', [r1b.run]);
await backdate(r1.run, 0);
ok((await call(adm, 'select public.hive_start(1) r')).ok?.run !== r1.run, '시험 판은 따로');
const log1 = solLog(1);
ok((await finish(a, r1.run, 1, log1)).error?.includes('too fast') === true, '너무 빨리 끝냄');
await backdate(r1.run, 600);
ok((await finish(a, r1.run, 2, log1)).error === 'wrong stage', '다른 판 번호');
ok(['not solved', 'bad log'].includes((await finish(a, r1.run, 1, log1.split(',').slice(0, -1).join(','))).error ?? ''), '안 깬 기록');
ok((await call(a, 'select public.hive_finish_verified($1, $2, 1, 10, $3) r', [a, r1.run, log1])).error?.includes('permission') === true, '사용자는 hive_finish_verified 를 못 부름');
let f = (await finish(a, r1.run, 1, log1)).ok;
ok(f?.verified === true && f.stage === 2 && f.cleared === 1 && f.gotCoin === true && f.siaCoins === 1 && f.rank === 1 && f.weekRank === 1 && f.test === false, `1판 깸 ${JSON.stringify(f)}`);
ok((await finish(a, r1.run, 1, log1)).error === 'already finished', '같은 판 두 번');
ok((await svc('select public.hive_finish_verified($1, $2, 1, $3, $4) r', [a, r1.run, 50, log1])).error?.includes('already finished') === true, 'SQL 도 두 번은 거절');

// 기기에서 이어서 깬 판 (run 없음) — 지금 판이어야 한다
const log2 = solLog(2);
ok((await svc('select public.hive_finish_verified($1, null, 3, 10, $2) r', [a, 'x'])).error?.includes('wrong stage') === true, 'run 없는 기록도 지금 판만');
// run 없는 기록의 시간: 마지막으로 서버에서 시작한 판(1판)의 시작부터 1판 + 2판 턴 × 0.3초
await backdate(r1.run, (turnsOf(log1) + turnsOf(log2)) * 0.3 - 0.5);
ok((await finish(a, null, 2, log2)).error?.includes('too fast') === true, 'run 없는 기록도 너무 빠르면 거절');
await backdate(r1.run, 600);
f = (await finish(a, null, 2, log2)).ok;
ok(f?.verified === true && f.stage === 3 && f.cleared === 2 && f.gotCoin === false, `run 없이 2판 (15초 안이라 해피코인 없음) ${JSON.stringify(f)}`);
const offline = (await db.query('select count(*)::int n from public.hive_runs where user_id = $1 and offline', [a])).rows[0] as Row;
ok(offline.n === 1, 'run 없는 기록도 hive_runs 에 남는다');

// 두 번째 run 없는 기록: 1판 시작부터 1 · 2 · 3판 턴을 다 센다
const log3 = solLog(3);
await backdate(r1.run, (turnsOf(log1) + turnsOf(log2) + turnsOf(log3)) * 0.3 - 0.5);
ok((await finish(a, null, 3, log3)).error?.includes('too fast') === true, 'run 없는 기록이 이어지면 턴을 모두 센다');
await backdate(r1.run, 600);

// 15초 규칙으로 못 받은 2판 코인은 다음 시작 · 깨기 때 (hive_state 는 읽기만)
ok((await playCoins(a, (await call(a, 'select public.hive_state() r')).ok?.siaCoins)) === 1, '15초 안이면 아직 못 받음');
// 여기까지 a 는 두 판을 깼다: 하루 미션은 '판 2개 깨기'가 오늘 뽑혔을 때만 하나 (10) — 판 코인과 따로 센다
ok([0, 10].includes(await misCoins(a)), `하루 미션 코인은 오늘 미션에 따라 0 또는 10 (지금 ${await misCoins(a)})`);
await db.query(`update public.sia_coin_logs set created_at = now() - interval '1 minute' where user_id = $1`, [a]);
s = (await call(a, 'select public.hive_state() r')).ok;
ok((await playCoins(a, s?.siaCoins)) === 1, `hive_state 는 못 준 판 코인을 주지 않는다 ${JSON.stringify(s)}`);
const ra3 = (await call(a, 'select public.hive_start() r')).ok;
ok(ra3?.stage === 3, `3판 시작 ${JSON.stringify(ra3)}`);
s = (await call(a, 'select public.hive_state() r')).ok;
ok((await playCoins(a, s?.siaCoins)) === 2, `못 받은 판 코인을 hive_start 때 ${JSON.stringify(s)}`);
ok((await db.query(`select count(*)::int n from public.sia_coin_logs where user_id = $1 and game = 'hive'`, [a])).rows[0]['n'] === 2, '판마다 한 번');
await db.query(`update public.sia_coin_logs set created_at = now() - interval '1 minute' where user_id = $1`, [a]);
ok((await call(a, 'select public.hive_start() r')).ok?.run === ra3.run && (await playCoins(a, (await call(a, 'select public.hive_state() r')).ok?.siaCoins)) === 2, '더 줄 판 코인이 없으면 그대로');

// 다른 사람 판으로 보내기
const rb = (await call(b, 'select public.hive_start() r')).ok;
await backdate(rb.run, 600);
ok((await finish(a, rb.run, 1, log1)).error === 'no run', '다른 사람 판');
ok((await svc('select public.hive_finish_verified($1, $2, 1, 10, $3) r', [a, rb.run, log1])).error?.includes('no run') === true, 'SQL 도 다른 사람 판 거절');
// 24시간 지난 판
await backdate(rb.run, 25 * 3600);
ok((await finish(b, rb.run, 1, log1)).error?.includes('too late') === true, '24시간 지난 판');
const rb2 = (await call(b, 'select public.hive_start() r')).ok;
await backdate(rb2.run, 600);
f = (await finish(b, rb2.run, 1, log1)).ok;
ok(f?.stage === 2 && f.rank === 2 && f.weekRank === 2, `b 1판 → 2등 ${JSON.stringify(f)}`);

// 관리자 시험 판: 진행 · 랭킹 · 해피코인에 안 들어감
s = (await call(adm, 'select public.hive_state() r')).ok;
ok(s?.isAdmin === true, '관리자 상태');
ok((await call(adm, 'select public.hive_start(0) r')).error?.includes('no level') === true, '없는 판 0');
ok((await call(adm, `select public.hive_start(${LEVELS.length + 1}) r`)).error?.includes('no level') === true, '없는 판 끝+1');
const rt = (await call(adm, 'select public.hive_start(3) r')).ok;
ok(rt?.stage === 3 && rt.test === true, `관리자 3판 시험 ${JSON.stringify(rt)}`);
await backdate(rt.run, 600);
ok((await finish(adm, rt.run, 3, log1)).error !== undefined, '시험 판도 그 판 기록이어야');
f = (await finish(adm, rt.run, 3, solLog(3))).ok;
ok(f?.verified === true && f.test === true && f.stage === 1 && f.gotCoin === false && f.rank === null, `시험 판은 진행 그대로 ${JSON.stringify(f)}`);

// 랭킹
const rows = await as(b, 'select nickname, cleared, place, total from public.hive_ranking order by place');
ok(rows.length === 2 && rows[0].nickname === 'hivea' && rows[0].cleared === 2 && rows[1].place === 2 && rows[0].total === 2, `전체 랭킹 ${JSON.stringify(rows)}`);
const wrows = await as(null, 'select nickname, cleared, place from public.hive_weekly_ranking order by place');
ok(wrows.length === 2 && wrows[0].cleared === 2, `이번 주 랭킹 (로그인 안 해도) ${JSON.stringify(wrows)}`);
s = (await call(b, 'select public.hive_state() r')).ok;
ok(s?.weekTop?.name === 'hivea' && s.weekTop.cleared === 2 && s.weekCleared === 1 && s.stage === 2, `이번 주 1등 ${JSON.stringify(s)}`);
await db.query(`update public.hive_weekly set week = week - 7`);
const last = (await call(null, 'select public.hive_weekly_last_top() r')).ok;
ok(last?.top?.length === 2 && last.top[0].nickname === 'hivea' && last.top[0].cleared === 2 && last.top[0].place === 1, `지난주 1등 ${JSON.stringify(last)}`);
s = (await call(b, 'select public.hive_state() r')).ok;
ok(s?.weekTop === null && s.weekCleared === 0, '새 주는 0부터');

// 모든 판을 깸
await db.query('update public.hive_profiles set stage = $2 where user_id = $1', [b, LEVELS.length + 1]);
ok((await call(b, 'select public.hive_start() r')).error?.includes('all cleared') === true, '다 깼으면 all cleared');
// 다 깬 뒤 밀린 판 코인 (150 hive_claim_owed): hive_start 는 던지므로 따로 받는다
await db.query(`update public.sia_coin_logs set created_at = created_at - interval '1 minute' where user_id = $1`, [b]);
const owedBefore = (await db.query(`select public._hive_owed_count($1) n`, [b])).rows[0] as Row;
const coinsB = ((await db.query('select sia_coins from public.wallets where user_id = $1', [b])).rows[0] as Row).sia_coins;
let cl = (await call(b, 'select public.hive_claim_owed() r')).ok;
ok(cl?.paid === true && cl.owed === owedBefore.n - 1 && cl.siaCoins === coinsB + 1, `다 깬 뒤 밀린 코인 하나 ${JSON.stringify(cl)} (전 ${owedBefore.n})`);
cl = (await call(b, 'select public.hive_claim_owed() r')).ok;
ok(cl?.paid === false && cl.owed === owedBefore.n - 1, `15초 안에는 더 안 줌 ${JSON.stringify(cl)}`);
cl = (await call(a, 'select public.hive_claim_owed() r')).ok;
ok(cl?.paid === false && cl.owed === 0, `아직 할 판이 있으면 안 줌 (hive_start 가 준다) ${JSON.stringify(cl)}`);
ok((await call(null, 'select public.hive_claim_owed() r')).error !== undefined, '로그인 안 하면 못 부름');
ok((await call(b, `select public._hive_owed_count('${b}') r`)).error?.includes('permission') === true, '_hive_owed_count 직접 못 부름');

// 표는 막혀 있다
for (const t of ['hive_profiles', 'hive_runs', 'hive_weekly', 'hive_owned_themes', 'hive_theme_pick']) {
  ok((await call(a, `select count(*) r from public.${t}`)).error?.includes('permission') === true, `${t} 직접 읽기 막힘`);
}

// 테마
let th = (await call(a, 'select public.hive_themes() r')).ok;
ok(th?.current === 'basic' && th.owned.length === 0 && th.price === 40 && (await playCoins(a, th.siaCoins)) === 2, `테마 처음 ${JSON.stringify(th)}`);
th = (await call(a, `select public.hive_buy_theme('jelly') r`)).ok;
ok(th?.ok === false && th.reason === 'coin', '해피코인 모자람');
ok((await call(a, `select public.hive_buy_theme('basic') r`)).error?.includes('bad theme') === true, 'basic 은 못 삼');
ok((await call(a, `select public.hive_buy_theme('rainbow') r`)).error?.includes('bad theme') === true, '없는 테마');
await db.query('update public.wallets set sia_coins = 120 where user_id = $1', [a]);
th = (await call(a, `select public.hive_buy_theme('jelly') r`)).ok;
ok(th?.ok === true && th.current === 'jelly' && th.siaCoins === 80 && th.owned[0] === 'jelly', `젤리 삼 ${JSON.stringify(th)}`);
th = (await call(a, `select public.hive_buy_theme('jelly') r`)).ok;
ok(th?.ok === false && th.reason === 'owned' && th.siaCoins === 80, '이미 산 테마');
ok((await call(a, `select public.hive_set_theme('gem') r`)).error?.includes('not owned') === true, '안 산 테마는 못 씀');
ok((await call(a, `select public.hive_set_theme('basic') r`)).ok?.current === 'basic', '기본으로');
ok((await call(a, `select public.hive_set_theme('jelly') r`)).ok?.current === 'jelly', '산 테마로');
ok((await call(b, 'select public.hive_themes() r')).ok?.current === 'basic', '다른 사람은 그대로');
const spent = (await db.query(`select count(*)::int n from public.sia_coin_logs where user_id = $1 and game = 'hive'`, [a])).rows[0] as Row;
ok(spent.n >= 1, '해피코인 기록 게임 id hive');

console.log(`${checks - fails}/${checks} 통과`);
if (fails) process.exit(1);
