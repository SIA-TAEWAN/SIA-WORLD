/**
 * 183_charge_verify.sql 을 실제 Postgres(PGlite)에서 돌려 본다: 모든 마이그레이션을 차례로 올린 뒤
 * charge_start (강화 · 규칙 판본을 판에 적음) · (charge-finish 가 하는 일: 판 줄로 코스를 만들고 입력 기록을 다시 돌리기 →
 * charge_finish_verified) · 별 · 엽전 · 다음 스테이지 · 끝없는 길 최고 · 오늘의 길 순위 · 시아코인 · 위조 거절 · 권한.
 *
 *   npm run pgcheck -- <pg 폴더> [마이그레이션 폴더]
 *   <pg 폴더> = @electric-sql/pglite ≥ 0.4 를 설치한 폴더 (npm i @electric-sql/pglite@0.4)
 */
import { readFileSync, readdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { autopilot } from '../../../supabase/functions/_shared/charge/autopilot.ts';
import {
  CHARGE_RULES,
  LogWriter,
  aimOf,
  courseOf,
  encodeLog,
  isOver,
  newRun,
  tick,
  verifyWhole,
  type RunMode,
} from '../../../supabase/functions/_shared/charge/replay.ts';
import type { StageDef } from '../../../supabase/functions/_shared/charge/stages.ts';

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
/** 판 시작 시각을 앞으로 당긴다. 판마다 300초씩 덜 당겨 (봇 판은 300초 안) 같은 사람의 판끼리 시간이 겹치지 않게 */
let age = 7000;
const backdate = (run: string, sec?: number) =>
  db.query(`update public.charge_runs set started_at = now() - make_interval(secs => $2) where id = $1`, [run, sec ?? (age -= 300)]);
const start = (u: string, stage: string, leader = 'rat', mode: RunMode = 'normal', day: string | null = null) =>
  call(u, 'select public.charge_start($1, $2, $3, $4) r', [stage, leader, mode, day]);
const FINISH = 'select public.charge_finish_verified($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11) r';

/** Edge Function charge-finish 가 하는 일 (판 줄 읽기 → 코스 만들기 → 다시 돌리기 → 저장) */
async function finish(user: string, runId: string, log: string, rules = CHARGE_RULES): Promise<{ ok?: any; error?: string; v?: ReturnType<typeof verifyWhole> }> {
  if (rules !== CHARGE_RULES) return { error: 'old rules' };
  const run = (await db.query('select * from public.charge_runs where id = $1', [runId])).rows[0] as Row | undefined;
  if (!run || run.user_id !== user) return { error: 'no run' };
  if (run.finished_at) return { error: 'already finished' };
  if (run.rules !== CHARGE_RULES) return { error: 'old rules' };
  const day = run.daily_day == null ? null : new Date(run.daily_day).toISOString().slice(0, 10);
  const course = courseOf(run.stage_id, run.mode, day);
  if (!course) return { error: 'bad stage' };
  let v;
  try {
    v = verifyWhole(course, run.leader, run.upgrades ?? {}, log);
  } catch (e) {
    return { error: (e as Error).message };
  }
  const r = await svc(FINISH, [user, runId, CHARGE_RULES, v.ticks, v.cleared, v.troops, v.kills, v.progress, v.meters, v.bosses, v.crate]);
  return { ...r, v };
}

/** 기기처럼 자동 조종으로 한 판 (maxSec 초에서 그만두기) */
function botLog(stage: StageDef, leader: string, upgrades: Record<string, number>, maxSec = 1800): { log: string; s: ReturnType<typeof newRun>; ticks: number } {
  const s = newRun(stage, leader, upgrades);
  const w = new LogWriter();
  while (!isOver(s) && w.ticks < maxSec * 60) {
    const aim = aimOf(autopilot(s) + 0.4);
    tick(s, aim);
    s.events.length = 0;
    w.push(aim);
  }
  return { log: encodeLog(w.segs), s, ticks: w.ticks };
}

const a = await signUp('chargea');
const b = await signUp('chargeb');

// ---- 권한 ----
ok((await call(a, 'select public.charge_finish($1, 60, true, 9999, 1, 1, 0, 0, 0) r', ['00000000-0000-0000-0000-000000000000'])).error?.includes('does not exist') === true, '기기 값을 믿던 charge_finish 는 없다');
ok((await call(a, FINISH, [a, '00000000-0000-0000-0000-000000000000', 1, 3600, true, 9999, 0, 1, 0, 0, 0])).error?.includes('permission') === true, '사용자는 charge_finish_verified 를 못 부름');
ok((await call(null, FINISH, [a, '00000000-0000-0000-0000-000000000000', 1, 3600, true, 9999, 0, 1, 0, 0, 0])).error?.includes('permission') === true, 'anon 도 못 부름');

// ---- 스테이지 1-1: 시작 → 다시 돌리기 → 기록 ----
const t1 = (await start(a, '1-1')).ok;
ok(typeof t1?.run === 'string' && t1.rules === CHARGE_RULES && JSON.stringify(t1.upgrades) === '{}', `시작 답 ${JSON.stringify(t1)}`);
const row1 = (await db.query('select upgrades, rules from public.charge_runs where id = $1', [t1.run])).rows[0] as Row;
ok(row1.rules === CHARGE_RULES && JSON.stringify(row1.upgrades) === '{}', `판에 강화 · 규칙 판본 ${JSON.stringify(row1)}`);
const bot11 = botLog(courseOf('1-1', 'normal')!, 'rat', {});
ok(bot11.s.phase === 'clear', `봇이 1-1 클리어 (${bot11.s.troops}명, ${Math.round(bot11.ticks / 60)}초)`);
ok((await finish(a, t1.run, bot11.log)).error?.includes('too early') === true, '판 시간보다 빨리 끝냄');
await backdate(t1.run);
ok((await svc(FINISH, [b, t1.run, CHARGE_RULES, bot11.ticks, true, 50, 0, 1, 0, 0, 0])).error?.includes('no run') === true, '다른 사람 판');
ok((await svc(FINISH, [a, t1.run, 0, bot11.ticks, true, 50, 0, 1, 0, 0, 0])).error?.includes('old rules') === true, '규칙 판본이 다르면 거절');
ok((await finish(a, t1.run, `${bot11.log},0*a`)).error === 'after end', '끝난 뒤 입력이 있는 기록');
let f = await finish(a, t1.run, bot11.log);
const stars11 = f.v!.stars;
ok(!f.error && f.ok?.result?.stars === stars11 && stars11 >= 1 && f.ok.result.first === true && f.ok.result.siaCoin === true && f.ok.profile.stages['1-1'] === stars11,
  `1-1 클리어 기록 ${JSON.stringify(f.ok?.result ?? f.error)}`);
const r11 = (await db.query('select time, troops, cleared, ticks from public.charge_runs where id = $1', [t1.run])).rows[0] as Row;
ok(r11.troops === bot11.s.troops && r11.cleared === true && r11.ticks === bot11.ticks && r11.time === Math.floor(bot11.ticks / 60), `판 줄에 다시 돌린 값 ${JSON.stringify(r11)}`);
ok((await finish(a, t1.run, bot11.log)).error === 'already finished', '같은 판 두 번');
ok(!(await start(a, '1-2')).error, '1-2 가 열림');

// ---- 위조: 가운데에 서 있기만 한 기록은 클리어가 아니다 (기기가 무엇을 주장하든) ----
const t2 = (await start(a, '1-2')).ok;
await backdate(t2.run);
f = await finish(a, t2.run, '0*3c');
ok(!f.error && f.ok.result.stars === 0 && f.v!.cleared === false && f.ok.profile.stages['1-2'] === undefined, `1초 서 있다 그만두기 = 실패 ${JSON.stringify(f.ok?.result ?? f.error)}`);

// ---- 강화: 판을 시작할 때의 강화로 다시 돌린다 ----
await db.query(`update public.charge_profiles set upgrades = '{"troops": 20, "attack": 20, "rate": 10, "boss": 10}'::jsonb where user_id = $1`, [a]);
const t3 = (await start(a, '1-2')).ok;
ok(t3?.upgrades?.troops === 20, `강화가 시작 답에 ${JSON.stringify(t3?.upgrades)}`);
const bot12 = botLog(courseOf('1-2', 'normal')!, 'rat', t3.upgrades);
await backdate(t3.run);
// 판 도중에 강화가 바뀌어도(다른 기기) 시작할 때의 값으로
await db.query(`update public.charge_profiles set upgrades = '{}'::jsonb where user_id = $1`, [a]);
f = await finish(a, t3.run, bot12.log);
ok(!f.error && f.v!.troops === bot12.s.troops && f.v!.cleared === true, `시작할 때의 강화로 다시 돌림 (${f.v?.troops}명) ${f.error ?? ''}`);

// ---- 엽전 강화: 판을 시작할 때의 값으로 (판 도중 다른 탭에서 산 강화는 이 판 엽전에 안 든다) ----
await db.query(`update public.charge_profiles set upgrades = '{}'::jsonb where user_id = $1`, [a]);
const t4 = (await start(a, '1-1')).ok;
const bot4 = botLog(courseOf('1-1', 'normal')!, 'rat', {});
await backdate(t4.run);
await db.query(`update public.charge_profiles set upgrades = '{"coin": 5}'::jsonb where user_id = $1`, [a]);
f = await finish(a, t4.run, bot4.log);
const base4 = 15 + 5 * 1 + 5 * f.v!.stars;
ok(!f.error && f.ok.result.coins === base4, `판 도중 산 엽전 강화는 무시 (${f.ok?.result?.coins} = ${base4}) ${f.error ?? ''}`);
const t5 = (await start(a, '1-1')).ok;
ok(t5?.upgrades?.coin === 5, '다음 판은 새 강화로 시작');
await backdate(t5.run);
await db.query(`update public.charge_profiles set upgrades = '{}'::jsonb where user_id = $1`, [a]);
f = await finish(a, t5.run, bot4.log);
ok(!f.error && f.ok.result.coins === Math.floor(base4 * 1.25), `시작할 때 엽전 강화 5 → ×1.25 (${f.ok?.result?.coins}) ${f.error ?? ''}`);

// ---- 끝없는 길 ----
ok((await start(b, 'endless', 'rat', 'endless')).error?.includes('endless locked') === true, '1-5 전에는 끝없는 길 잠김');
await db.query(`insert into public.charge_stages (user_id, stage_id, stars) values ($1, '1-5', 1)`, [b]);
const te = (await start(b, 'endless', 'rat', 'endless')).ok;
const bote = botLog(courseOf('endless', 'endless')!, 'rat', {}, 240);
await backdate(te.run);
f = await finish(b, te.run, bote.log);
const best = (await db.query('select best_meters from public.charge_endless where user_id = $1', [b])).rows[0] as Row | undefined;
ok(!f.error && f.v!.meters > 0 && best?.best_meters === f.v!.meters && f.ok.result.best === true, `끝없는 길 ${f.v?.meters}m 기록 ${JSON.stringify(best)} ${f.error ?? ''}`);

// ---- 오늘의 길 ----
const today = ((await db.query(`select to_char(public._daily_day(), 'YYYY-MM-DD') d`)).rows[0] as Row).d as string;
const td = (await start(b, 'daily', 'ox', 'daily', today)).ok;
ok(!!td?.run, `오늘의 길 시작 ${today}`);
const botd = botLog(courseOf('daily', 'daily', today)!, 'ox', {}, 200);
await backdate(td.run);
f = await finish(b, td.run, botd.log);
const ds = (await db.query(`select score from public.daily_scores where user_id = $1 and game = 'charge'`, [b])).rows[0] as Row | undefined;
ok(!f.error && Number(ds?.score) === f.v!.meters && f.ok.result.daily?.improved === true, `오늘의 길 ${f.v?.meters}m 순위 ${JSON.stringify(ds)} ${f.error ?? ''}`);
const endlessAfter = (await db.query('select best_meters from public.charge_endless where user_id = $1', [b])).rows[0] as Row;
ok(endlessAfter.best_meters === best?.best_meters, '오늘의 길은 끝없는 길 최고 기록을 건드리지 않는다');

// ---- 규칙 판본 없는 옛 판 ----
const old = (await db.query(`insert into public.charge_runs (user_id, stage_id, leader, mode) values ($1, '1-1', 'rat', 'normal') returning id`, [a])).rows[0] as Row;
await backdate(old.id);
ok((await finish(a, old.id, bot11.log)).error === 'old rules', '183 전에 시작한 판은 다시 하게');
ok((await svc(FINISH, [a, old.id, CHARGE_RULES, bot11.ticks, true, 50, 0, 1, 0, 0, 0])).error?.includes('old rules') === true, 'SQL 도 규칙 판본 없는 판은 거절');

console.log(`${checks - fails}/${checks} 통과`);
if (fails) process.exit(1);
