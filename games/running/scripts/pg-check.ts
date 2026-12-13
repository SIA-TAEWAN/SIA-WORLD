/**
 * 182_race_verify.sql 을 실제 Postgres(PGlite)에서 돌려 본다: 모든 마이그레이션을 차례로 올린 뒤
 * race_go → (race-finish 가 하는 일: 누름 기록을 그날 트랙에서 다시 달리기 → race_finish_verified) →
 * 역대 기록 · 오늘의 도전 · 주간 · 고스트 · 해피코인 · 고양이 판 수, 그리고 거절(권한 · 시간 · 판 · 날짜 · 캐릭터 · 두 번)과 예전 길이 막혔는지.
 *
 *   npm run pgcheck -- <pg 폴더> [마이그레이션 폴더]
 *   <pg 폴더> = @electric-sql/pglite ≥ 0.4 를 설치한 폴더 (npm i @electric-sql/pglite@0.4)
 */
import { readFileSync, readdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { dailyTrack } from '../../../supabase/functions/_shared/race/daily.ts';
import { newRunner, stepRunner } from '../../../supabase/functions/_shared/race/sim.ts';
import { RACE_RULES, pressKindOf, verifyRun, type PressLog } from '../../../supabase/functions/_shared/race/verify.ts';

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
async function call(uid: string | null, sql: string, params: unknown[] = []): Promise<{ ok?: any; error?: string }> {
  await db.exec(`reset role; select set_config('request.jwt.claim.sub', '${uid ?? ''}', false);`);
  await db.exec(uid ? 'set role authenticated' : 'set role anon');
  try {
    return { ok: ((await db.query(sql, params)).rows as Row[])[0]?.r };
  } catch (e) {
    return { error: (e as Error).message };
  } finally {
    await db.exec('reset role');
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
const one = async (sql: string, params: unknown[] = []) => ((await db.query(sql, params)).rows as Row[])[0];

const today: string = (await one(`select to_char(public._daily_day(), 'YYYY-MM-DD') d`)).d;
const obs = dailyTrack(today);

/** 출발 걸음과 점프 걸음들로 달린 판 (실제로 들어간 누름만 적는다 — 기기와 같이) */
function run(startStep: number, jumpEvery = 0): { ms: number; presses: PressLog } {
  const r = newRunner();
  const presses: PressLog = [];
  for (let step = 1; r.finishMs === null && step <= 10800; step++) {
    const p = step === startStep ? true : jumpEvery && step > startStep && step % jumpEvery === 0 ? 'jump' : false;
    stepRunner(r, obs, p);
    const k = p ? pressKindOf(r.events) : null;
    if (k !== null) presses.push([step, k]);
    r.events.length = 0;
  }
  return { ms: r.finishMs!, presses };
}
// 오늘의 트랙은 날짜마다 달라서, 어떤 누름이 더 빠른지는 날마다 다르다 — 두 판을 달려 보고 느린 쪽 · 빠른 쪽을 고른다
const [slow, fast] = [run(30), run(24, 61)].sort((x, y) => y.ms - x.ms);
ok(slow.ms > fast.ms, `느린 판 ${slow.ms} · 빠른 판 ${fast.ms}`);

const go = async (u: string, room: string) => (await call(u, 'select public.race_go($1) r', [room])).ok as { round: number };
/** GO 를 sec 초 앞으로 (그만큼 달린 뒤에 보낸 것처럼) · 다음 race_go 'too soon' 도 피한다 */
const backdate = (room: string, round: number, sec: number) =>
  db.query(`update public.race_rounds set go_at = now() - make_interval(secs => $3), created_at = now() - make_interval(secs => $3 + 10)
    where room_key = $1 and round = $2`, [room, round, sec]);
const FIN = 'select public.race_finish_verified($1, $2, $3, $4, $5, $6, $7, $8) r';
/** Edge Function race-finish 가 하는 일 (다시 달리기 → 남기기) */
async function finish(u: string, room: string, round: number, ch: string, input: { ms: number; presses: unknown }, day = today) {
  let v;
  try {
    v = verifyRun({ rules: RACE_RULES, day, presses: input.presses, ms: input.ms });
  } catch (e) {
    return { error: (e as Error).message };
  }
  return svc(FIN, [u, room, round, day, ch, v.ms, JSON.stringify(v.presses), RACE_RULES]);
}

const a = await signUp('racea');
const b = await signUp('raceb');

// ---- 예전 길은 막혔다 ----
const r0 = await go(a, 'dailyaaaa0001');
ok(typeof r0?.round === 'number', `race_go ${JSON.stringify(r0)}`);
await backdate('dailyaaaa0001', r0.round, 27.2);
ok((await call(a, `select public.race_submit('dailyaaaa0001', $1, 27000, 'rat') r`, [r0.round])).error?.includes('permission') === true, 'race_submit 못 부름 (27초 위조)');
ok((await call(a, `select public.race_daily_submit('dailyaaaa0001', $1, null) r`, [r0.round])).error?.includes('permission') === true, 'race_daily_submit 못 부름');
ok((await call(a, `select public.race_ghost_submit('dailyaaaa0001', $1, '{}'::jsonb) r`, [r0.round])).error?.includes('permission') === true, 'race_ghost_submit 못 부름');
ok((await call(a, FIN, [a, 'dailyaaaa0001', r0.round, today, 'rat', 27000, '[[1,0]]', RACE_RULES])).error?.includes('permission') === true, '사용자는 race_finish_verified 못 부름');
ok((await finish(a, 'dailyaaaa0001', r0.round, 'rat', { ms: 27000, presses: slow.presses })).error === 'bad result', '27초라고 우겨도 다시 달린 기록과 달라 거절');

// ---- 정상 판 ----
await backdate('dailyaaaa0001', r0.round, slow.ms / 1000 - 1);
ok((await finish(a, 'dailyaaaa0001', r0.round, 'rat', slow)).error?.includes('bad time') === true, '아직 달릴 수 없었던 기록 (GO 뒤 흐른 시간보다 김)');
await backdate('dailyaaaa0001', r0.round, slow.ms / 1000 + 1);
const f1 = (await finish(a, 'dailyaaaa0001', r0.round, 'rat', slow)).ok;
ok(f1?.accepted === true && f1.time_ms === slow.ms && f1.best_ms === slow.ms && f1.improved === true && f1.day === today && f1.ghost_saved === true
  && f1.daily?.first === true, `첫 판 ${JSON.stringify(f1)}`);
ok((await finish(a, 'dailyaaaa0001', r0.round, 'rat', slow)).error?.includes('already submitted') === true, '같은 판 두 번');
let rec = await one('select best_ms, plays, character from public.race_records where user_id = $1', [a]);
ok(rec?.best_ms === slow.ms && rec.plays === 1, `race_records ${JSON.stringify(rec)}`);
let daily = await one(`select score, detail from public.daily_scores where game = 'running' and user_id = $1`, [a]);
ok(Number(daily?.score) === -slow.ms && daily.detail.ms === slow.ms, `daily_scores ${JSON.stringify(daily)}`);
let wk = await one('select best_ms, plays, character from public.race_weekly where user_id = $1', [a]);
ok(wk?.best_ms === slow.ms && wk.plays === 1 && wk.character === 'rat', `race_weekly ${JSON.stringify(wk)}`);
let gh = await one('select ms, ghost from public.race_ghosts where user_id = $1', [a]);
ok(gh?.ms === slow.ms && JSON.stringify(gh.ghost.presses) === JSON.stringify(slow.presses) && gh.ghost.day === today, '고스트 = 다시 달려 본 누름 그대로');
const coins = await one(`select count(*)::int n from public.sia_coin_logs where user_id = $1 and game = 'race'`, [a]);
ok(coins?.n === 1, `해피코인 1번 ${JSON.stringify(coins)}`);
const prog = (await svc('select public._cat_progress_race($1) r', [a])).ok;
ok(prog?.have === 1, `고양이 판 수 ${JSON.stringify(prog)}`);
const top = (await call(b, 'select public.race_ghost_top($1) r', [today])).ok;
ok(top?.ms === slow.ms && top.day_place === 1, `race_ghost_top ${JSON.stringify(top && { ms: top.ms, place: top.day_place })}`);

// ---- 더 빠른 판: 기록 · 고스트 · 주간이 바뀐다 ----
await db.query(`update public.race_rounds set created_at = now() - interval '1 minute' where created_by = $1`, [a]);
const r1 = await go(a, 'dailyaaaa0001');
await backdate('dailyaaaa0001', r1.round, fast.ms / 1000 + 3);
const f2 = (await finish(a, 'dailyaaaa0001', r1.round, 'rat', fast)).ok;
ok(f2?.best_ms === fast.ms && f2.improved === true && f2.ghost_saved === true && f2.daily?.improved === true, `빠른 판 ${JSON.stringify(f2)}`);
wk = await one('select best_ms, plays from public.race_weekly where user_id = $1', [a]);
ok(wk?.best_ms === fast.ms && wk.plays === 2, `주간 ${JSON.stringify(wk)}`);
gh = await one('select ms from public.race_ghosts where user_id = $1', [a]);
ok(gh?.ms === fast.ms, '고스트도 빠른 판으로');
// 느린 판은 고스트를 바꾸지 않는다
await db.query(`update public.race_rounds set created_at = now() - interval '1 minute' where created_by = $1`, [a]);
const r2 = await go(a, 'dailyaaaa0001');
await backdate('dailyaaaa0001', r2.round, slow.ms / 1000 + 100);
const f3 = (await finish(a, 'dailyaaaa0001', r2.round, 'rat', slow)).ok;
ok(f3?.improved === false && f3.ghost_saved === false && f3.best_ms === fast.ms, `느린 판 (늦게 왔어도 2분 안이면 받음) ${JSON.stringify(f3)}`);
rec = await one('select best_ms, plays from public.race_records where user_id = $1', [a]);
ok(rec?.best_ms === fast.ms && rec.plays === 3, `race_records ${JSON.stringify(rec)}`);

// ---- 거절 ----
await db.query(`update public.race_rounds set created_at = now() - interval '1 minute' where created_by = $1`, [a]);
const r3 = await go(a, 'dailyaaaa0001');
await backdate('dailyaaaa0001', r3.round, slow.ms / 1000 + 200);
ok((await finish(a, 'dailyaaaa0001', r3.round, 'rat', slow)).error?.includes('bad time') === true, '2분 넘게 늦으면 거절');
await backdate('dailyaaaa0001', r3.round, slow.ms / 1000 + 1);
ok((await finish(b, 'dailyaaaa0001', r3.round, 'rat', slow)).error?.includes('not yours') === true, '남의 판');
ok((await finish(a, 'dailyaaaa0001', 999, 'rat', slow)).error?.includes('no round') === true, '없는 판');
ok((await finish(a, 'dailyaaaa0001', r3.round, 'cat', slow)).error?.includes('locked character') === true, '안 산 고양이');
const prev = (await one(`select to_char(public._daily_day() - 1, 'YYYY-MM-DD') d`)).d as string;
const prevTrack = (() => {
  const o = dailyTrack(prev);
  const r = newRunner();
  for (let s = 1; r.finishMs === null; s++) {
    stepRunner(r, o, s === 30);
    r.events.length = 0;
  }
  return { ms: r.finishMs!, presses: [[30, 0]] as PressLog };
})();
await backdate('dailyaaaa0001', r3.round, prevTrack.ms / 1000 + 1);
const goTime = (await one(`select ((go_at at time zone 'Asia/Seoul')::time >= time '00:10') late from public.race_rounds where room_key = 'dailyaaaa0001' and round = $1`, [r3.round])).late;
if (goTime) ok((await finish(a, 'dailyaaaa0001', r3.round, 'rat', prevTrack, prev)).error?.includes('bad day') === true, '어제 트랙 (자정 10분 뒤 GO)');
ok((await svc(FIN, [a, 'roomabcd', r3.round, today, 'rat', slow.ms, JSON.stringify(slow.presses), RACE_RULES])).error?.includes('not daily') === true, '오늘의 도전 방이 아님');
ok((await svc(FIN, [a, 'dailyaaaa0001', r3.round, today, 'rat', slow.ms, JSON.stringify(slow.presses), RACE_RULES + 1])).error?.includes('old rules') === true, '규칙 판본');
ok((await svc(FIN, [a, 'dailyaaaa0001', r3.round, today, 'rat', 21000, JSON.stringify(slow.presses), RACE_RULES])).error?.includes('bad time') === true, '22초 미만');

// ---- 규칙 2 (20261213004849_race_skill.sql): 카운트 3초 · 고스트 규칙 판본 ----
gh = await one('select ghost from public.race_ghosts where user_id = $1', [a]);
ok(Number(gh?.ghost.rules) === RACE_RULES, `고스트에 규칙 판본 ${JSON.stringify(gh?.ghost.rules)}`);
// a 의 고스트를 옛 규칙(판본 없음)으로 돌려 놓으면: race_ghost_top 이 내놓지 않고, 느린 판이어도 새 규칙 고스트로 바꾼다
await db.query(`update public.race_ghosts set ghost = ghost - 'rules' where user_id = $1`, [a]);
ok((await call(b, 'select public.race_ghost_top($1) r', [today])).ok === null, '옛 규칙 고스트는 race_ghost_top 이 내놓지 않는다');
await db.query(`update public.race_rounds set created_at = now() - interval '1 minute' where created_by = $1`, [a]);
const r4 = await go(a, 'dailyaaaa0001');
const gap = await one(`select round(extract(epoch from (go_at - ready_at)) * 1000)::int ms from public.race_rounds where room_key = 'dailyaaaa0001' and round = $1`, [r4.round]);
ok(gap?.ms === 3000, `race_go: 준비 뒤 정확히 3초에 GO ${JSON.stringify(gap)}`);
await backdate('dailyaaaa0001', r4.round, slow.ms / 1000 + 1);
const f4 = (await finish(a, 'dailyaaaa0001', r4.round, 'rat', slow)).ok;
ok(f4?.ghost_saved === true, `옛 규칙 고스트는 느린 판으로도 바뀐다 ${JSON.stringify(f4?.ghost_saved)}`);
const top2 = (await call(b, 'select public.race_ghost_top($1) r', [today])).ok;
ok(top2?.ms === slow.ms && Number(top2.ghost.rules) === RACE_RULES, `race_ghost_top 은 새 규칙 고스트 ${JSON.stringify(top2 && top2.ms)}`);

console.log(`${checks - fails}/${checks} 통과`);
if (fails) process.exit(1);
