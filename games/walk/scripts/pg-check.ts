/**
 * 152_walk.sql 을 실제 Postgres(PGlite)에서 돌려 본다: 모든 마이그레이션을 차례로 올린 뒤
 * walk_state · walk_start (판 잠금 · 띠 잠금 · 고양이 · 목숨) · (walk-finish 가 하는 일: 규칙으로 다시 돌리기 → walk_finish_verified) ·
 * 목숨 채우기 · 지역 띠 열기 · 끝없는 모드 · 랭킹 뷰 · 밀린 해피코인 · 권한.
 *
 *   npm run pgcheck -- <pg 폴더> [마이그레이션 폴더]
 *   <pg 폴더> = @electric-sql/pglite ≥ 0.4 를 설치한 폴더 (npm i @electric-sql/pglite@0.4)
 */
import { readFileSync, readdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { WALK_RULES, createRun, encodeLog, step, verifyRun } from '../src/rules.ts';

const here = dirname(fileURLToPath(import.meta.url));
const argv = process.argv.slice(2).filter((a) => a !== '--');
const pgDir = resolve(argv[0] ?? '.');
const migDir = resolve(argv[1] ?? join(here, '../../../supabase/migrations'));
const req = createRequire(join(pgDir, 'x.js'));
const pglitePath = req.resolve('@electric-sql/pglite');
const { PGlite } = await import(pathToFileURL(pglitePath).href);
const pgcrypto = { name: 'pgcrypto', setup: async () => ({ bundlePath: pathToFileURL(join(dirname(pglitePath), 'pgcrypto.tar.gz')) }) };
const BOT = JSON.parse(readFileSync(join(here, '../tests/fixtures/bot.json'), 'utf8')) as { n: number; ticks: number; score: number; log: string }[];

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
const backdate = (run: string, sec: number) => db.query(`update public.walk_runs set started_at = now() - make_interval(secs => $2) where id = $1`, [run, sec]);
const ageCoins = (u: string) => db.query(`update public.sia_coin_logs set created_at = created_at - interval '1 minute' where user_id = $1`, [u]);
const setProfile = (u: string, set: string, params: unknown[] = []) => db.query(`update public.walk_profiles set ${set} where user_id = $1`, [u, ...params]);
const start = (u: string, stage: number | null, ch = 'rat') => call(u, 'select public.walk_start($1, $2) r', [stage, ch]);
const FINISH = 'select public.walk_finish_verified($1, $2, $3, $4, $5, $6, $7, $8) r';

/** Edge Function walk-finish 가 하는 일 (읽기 → 다시 돌리기 → 저장) */
async function finish(user: string, runId: string, log: string): Promise<{ ok?: any; error?: string }> {
  const run = (await db.query('select * from public.walk_runs where id = $1', [runId])).rows[0] as Row | undefined;
  if (!run || run.user_id !== user) return { error: 'no run' };
  if (run.finished_at) return { error: 'already finished' };
  let v;
  try { v = verifyRun({ stage: run.stage, seed: Number(run.seed) }, { log, rules: WALK_RULES }); } catch (e) { return { error: (e as Error).message }; }
  return svc(FINISH, [user, runId, v.result, v.score, v.stars, v.ticks, v.distance, log]);
}
/** 판 n 을 봇 기록으로 깬다 (시작 → 시간 당기기 → 끝) */
async function clearStage(u: string, n: number, ch = 'rat'): Promise<any> {
  const r = await start(u, n, ch);
  if (r.error) return r;
  await backdate(r.ok.run, 600);
  return (await finish(u, r.ok.run, BOT[n - 1].log)).ok ?? { error: 'finish' };
}

const a = await signUp('walka');
const b = await signUp('walkb');
const adm = await signUp('walkadm');
await db.query('update public.profiles set is_admin = true where id = $1', [adm]);

// ---- 상태 ----
let s = (await call(a, 'select public.walk_state() r')).ok;
ok(s?.lives === 5 && s.nextLife === 0 && s.cleared === 0 && s.lastStage === 36 && s.endlessOpen === false && JSON.stringify(s.unlocked) === '["rat"]'
  && s.isAdmin === false && s.rank === null && s.title === null && s.character === 'rat', `처음 상태 ${JSON.stringify(s)}`);
ok(!!(await call(null, 'select public.walk_state() r')).error, '로그인 안 하면 walk_state 못 부름');

// ---- 시작 잠금 ----
ok((await start(a, 2)).error?.includes('locked stage') === true, '앞 판을 안 깨면 다음 판 잠김');
ok((await start(a, null)).error?.includes('locked endless') === true, '36판 전에는 끝없는 모드 잠김');
ok((await start(a, 1, 'ox')).error?.includes('locked character') === true, '소는 2지역을 깨야');
ok((await start(a, 1, 'cat')).error?.includes('locked character') === true, '고양이는 사야');
ok((await start(a, 1, 'unicorn')).error?.includes('bad character') === true, '없는 캐릭터');
ok((await start(a, 37)).error?.includes('bad stage') === true, '없는 판');
// 규칙 판이 다른 탭 (탭을 연 뒤 새 규칙 배포): 목숨을 쓰기 전에 거절, 같은 판이면 그대로 (인자 없는 예전 호출도 그대로)
ok((await call(a, 'select public.walk_start($1, $2, $3) r', [1, 'rat', WALK_RULES - 1])).error?.includes('old rules') === true, '다른 규칙 판은 old rules');
ok((await call(a, 'select public.walk_state() r')).ok?.lives === 5, 'old rules 로 거절된 시작은 목숨을 쓰지 않음');
ok((await call(a, 'select count(*)::int r from public.walk_runs')).error?.includes('permission') === true, 'walk_runs 직접 못 읽음');

// ---- 1판 ----
const r1 = (await start(a, 1)).ok;
ok(typeof r1?.run === 'string' && r1.stage === 1 && r1.lives === 4 && r1.nextLife === 1200 && Number.isInteger(Number(r1.seed)), `1판 시작 ${JSON.stringify(r1)}`);
ok((await finish(a, r1.run, BOT[0].log)).error?.includes('too fast') === true, '너무 빨리 끝냄');
await backdate(r1.run, 600);
ok((await call(a, FINISH, [a, r1.run, 'clear', 100, 3, 10, 0, 'x'])).error?.includes('permission') === true, '사용자는 walk_finish_verified 를 못 부름');
ok((await svc(FINISH, [a, r1.run, 'clear', 100, 0, 10, 0, 'x'])).error?.includes('bad result') === true, '깼는데 별 0');
ok((await svc(FINISH, [a, r1.run, 'clear', 50001, 3, 10, 0, 'x'])).error?.includes('bad result') === true, '점수 상한');
ok((await svc(FINISH, [a, r1.run, 'fail', 100, 0, 10, 0, 'x'])).error?.includes('bad result') === true, '실패에 점수');
ok((await svc(FINISH, [b, r1.run, 'fail', 0, 0, 10, 0, 'x'])).error?.includes('no run') === true, '다른 사람 판');
let f = (await finish(a, r1.run, BOT[0].log)).ok;
ok(f?.verified === true && f.result === 'clear' && f.stage === 1 && f.score === BOT[0].score && f.stars === 3 && f.best === BOT[0].score && f.bestStars === 3
  && f.newRecord === true && f.cleared === 1 && f.lives === 5 && f.lifeBack === true && f.gotCoin === true && f.siaCoins === 1 && f.rank === 1 && f.weekRank === 1
  && f.total === BOT[0].score && f.newUnlock === null, `1판 깸 ${JSON.stringify(f)}`);
ok((await finish(a, r1.run, BOT[0].log)).error === 'already finished', '같은 판 두 번');
ok((await svc(FINISH, [a, r1.run, 'clear', 100, 3, 10, 0, 'x'])).error?.includes('already finished') === true, 'SQL 도 두 번은 거절');

// ---- 포기 (실패) · 15초 규칙 · 밀린 코인 ----
const r2 = (await start(a, 2)).ok;
ok(r2?.lives === 4, `2판 시작 목숨 4 ${JSON.stringify(r2)}`);
await backdate(r2.run, 30);
f = (await finish(a, r2.run, '2a')).ok;
ok(f?.result === 'fail' && f.score === 0 && f.stars === 0 && f.lifeBack === false && f.lives === 4 && f.gotCoin === false && f.cleared === 1, `포기 = 실패, 15초 안이라 코인 없음 ${JSON.stringify(f)}`);
await ageCoins(a);
const r3 = (await start(a, 2)).ok;
s = (await call(a, 'select public.walk_state() r')).ok;
ok(r3?.lives === 3 && s?.siaCoins === 2, `못 받은 판 코인은 다음 시작 때 ${JSON.stringify(s?.siaCoins)}`);
ok((await db.query(`select count(*)::int n from public.sia_coin_logs where user_id = $1 and game = 'walk'`, [a])).rows[0]['n'] === 2, '판마다 한 번');
await backdate(r3.run, 7 * 3600);
ok((await finish(a, r3.run, '2a')).error?.includes('too late') === true, '6시간 지난 판');

// ---- 목숨 ----
await setProfile(a, `lives = 0, lives_at = now() - interval '41 minutes'`);
s = (await call(a, 'select public.walk_state() r')).ok;
ok(s?.lives === 2 && s.nextLife > 0 && s.nextLife <= 1200 - 60, `20분마다 1개 ${JSON.stringify([s?.lives, s?.nextLife])}`);
await setProfile(a, `lives = 0, lives_at = now()`);
ok((await start(a, 2)).error?.includes('no lives') === true, '목숨이 없으면 시작 못 함');
await setProfile(a, `lives = 5, lives_at = null`);

// ---- 지역 띠 · 칭호 · 고양이 ----
await setProfile(a, `cleared = 5`);
await ageCoins(a);
f = await clearStage(a, 6);
ok(f?.result === 'clear' && f.cleared === 6 && f.regions === 2 && f.newUnlock === 'ox' && f.title === '첫걸음' && f.unlocked.includes('ox'), `2지역 깸 → 소 ${JSON.stringify(f)}`);
ok(!(await start(a, 7, 'ox')).error, '소로 시작');
let cp = (await call(a, `select public.character_progress('walk') r`)).ok;
ok(cp?.have === 2 && cp.need === 3, `고양이 조건 ${JSON.stringify(cp)}`);
ok((await call(a, `select public.buy_character('walk', 'cat') r`)).ok?.reason === 'condition', '3지역 전에는 고양이 못 삼');
await setProfile(a, `cleared = 9`);
await db.query('update public.wallets set sia_coins = 150 where user_id = $1', [a]);
ok((await call(a, `select public.buy_character('walk', 'cat') r`)).ok?.ok === true, '3지역 깨면 고양이 삼');
const rc = (await start(a, 10, 'cat')).ok;
ok(!!rc?.run, '고양이로 시작');
s = (await call(a, 'select public.walk_state() r')).ok;
ok(s?.character === 'cat' && s.unlocked.length === 3, `마지막 캐릭터 · 띠 ${JSON.stringify([s?.character, s?.unlocked])}`);

// ---- 끝없는 모드 ----
await setProfile(a, `cleared = 36`);
const re = (await start(a, null)).ok;
ok(re?.stage === null && Number.isInteger(Number(re.seed)), `끝없는 모드 시작 ${JSON.stringify(re)}`);
const run = createRun({ endless: true, seed: Number(re.seed) });
const bits: number[] = [];
while (!run.s.result) {
  // 아무렇게나 달리다 처음 걸리는 데서 끝
  bits.push(bits.length % 50 < 12 ? 6 : 2);
  step(run, bits[bits.length - 1], null);
}
await backdate(re.run, 600);
await ageCoins(a);
f = (await finish(a, re.run, encodeLog(bits))).ok;
ok(f?.result === 'fail' && f.stage === null && f.score === run.s.score && f.endlessBest === run.s.score && f.gotCoin === true, `끝없는 모드 끝 ${JSON.stringify(f)} (거리 ${run.s.score})`);
const re2 = (await start(a, null)).ok;
await backdate(re2.run, 600);
const bad = await svc(FINISH, [a, re2.run, 'clear', 10, 0, 100, 10, 'x']);
ok(bad.error?.includes('bad result') === true, `끝없는 모드는 깸이 없다 ${JSON.stringify(bad)}`);

// ---- 관리자 ----
s = (await call(adm, 'select public.walk_state() r')).ok;
ok(s?.isAdmin === true && s.endlessOpen === true && s.unlocked.length === 12, `관리자 상태 ${JSON.stringify(s)}`);
const ra = (await start(adm, 30, 'pig')).ok;
ok(ra?.lives === 5, `관리자는 아무 판 · 띠, 목숨 그대로 ${JSON.stringify(ra)}`);

// ---- b: 랭킹 ----
f = await clearStage(b, 1);
ok(f?.rank === 2 || f?.rank === 1, `b 1판 ${JSON.stringify(f?.rank)}`);
const rows = await as(b, `select nickname, value, place, total from public.walk_ranking where mode = 'adventure' order by place`);
ok(rows.length === 2 && rows[0].nickname === 'walka' && rows[0].value === BOT[0].score + BOT[5].score && rows[0].total === 2, `모험 랭킹 ${JSON.stringify(rows)}`);
const er = await as(null, `select nickname, value, place from public.walk_ranking where mode = 'endless'`);
ok(er.length === (run.s.score > 0 ? 1 : 0), `끝없는 모드 랭킹 (로그인 안 해도) ${JSON.stringify(er)}`);
const wr = await as(null, `select nickname, value from public.walk_weekly_ranking where mode = 'adventure' order by place`);
ok(wr.length === 2 && wr[0].value === BOT[0].score + BOT[5].score, `이번 주 랭킹 ${JSON.stringify(wr)}`);
await db.query(`update public.walk_weekly set week = week - 7`);
ok((await as(null, `select count(*)::int n from public.walk_weekly_ranking`))[0].n === 0, '새 주는 0부터');
s = (await call(a, 'select public.walk_state() r')).ok;
ok(s?.rank === 1 && s.weekRank === null && s.weekTotal === 0, `순위 ${JSON.stringify([s?.rank, s?.weekRank])}`);

// ---- 표 · 도우미는 막혀 있다 ----
for (const t of ['walk_profiles', 'walk_runs', 'walk_weekly']) {
  ok((await call(a, `select count(*) r from public.${t}`)).error?.includes('permission') === true, `${t} 직접 읽기 막힘`);
}
for (const fn of [`_walk_refill('${a}')`, `_walk_pay_owed('${a}')`, `_cat_progress_walk('${a}')`, '_walk_const()']) {
  ok((await call(a, `select public.${fn} r`)).error?.includes('permission') === true, `${fn} 직접 못 부름`);
}
ok((await db.query(`select value from shipped_open where key = 'game_open:walk'`)).rows[0]?.['value'] === false, '닫힌 채로 시작');

console.log(`${checks - fails}/${checks} 통과`);
if (fails) process.exit(1);
