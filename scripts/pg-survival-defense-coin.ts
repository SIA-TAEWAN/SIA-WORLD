/**
 * 서바이벌 · 디펜스 해피코인 조이기(*_survival_defense_coin_time.sql)를 실제 Postgres(PGlite)에서 확인한다:
 *   - 시작하자마자 끝낸 것처럼 보고한 판은 하루 미션에 안 들어가고, 실제로 걸린 판은 들어간다
 *   - 판당 코인: 같은 게임의 앞 코인과 60초 (15초 간격으로 열어 둔 판은 코인 없음), 60초 뒤에는 다시 받는다
 *   - 새 계정 보상 잠금의 10판: 서바이벌 · 디펜스 · 피구 · 과일 판은 세지 않는다
 *
 *   node --experimental-strip-types scripts/pg-survival-defense-coin.ts <pg 폴더> [마이그레이션 폴더]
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

let fails = 0;
let checks = 0;
const ok = (cond: boolean, msg: string) => {
  checks++;
  console.log(`${cond ? 'OK  ' : 'FAIL'} ${msg}`);
  if (!cond) fails++;
};
async function as(uid: string, sql: string, params: unknown[] = []): Promise<any> {
  await db.exec(`reset role; select set_config('request.jwt.claim.sub', '${uid}', false); set role authenticated`);
  try {
    return ((await db.query(sql, params)).rows as Row[])[0]?.r;
  } finally {
    await db.exec('reset role');
  }
}
const one = async (sql: string, params: unknown[] = []): Promise<any> => ((await db.query(sql, params)).rows as Row[])[0]?.r;
const signUp = async (login: string): Promise<string> => {
  const id = (await db.query('insert into auth.users (email, raw_user_meta_data) values ($1, $2) returning id', [`${login}@sia-world.local`, { nickname: login.slice(0, 8) }])).rows[0].id;
  await db.query(`update public.profiles set created_at = timestamptz '2026-12-01 00:00:00+00' where id = $1`, [id]);
  return id;
};
await db.exec(`update public.app_settings set value = 'true'::jsonb where key in ('game_open:survival', 'game_open:defense')`);
const logs = (u: string, g: string) => one('select count(*)::int r from public.sia_coin_logs where user_id = $1 and game = $2', [u, g]);
const marks = (u: string, g: string) => one('select count(*)::int r from public.play_marks where user_id = $1 and game = $2', [u, g]);
const missionRuns = (u: string, g: string) => one(`select coalesce((select (stats->>'runs')::int from public.game_missions where user_id = $1 and game = $2), 0) r`, [u, g]);
/** 이 사람의 지금까지 판 · 코인 기록을 sec 초 전으로 */
const age = async (u: string, sec: number) => {
  for (const t of ['survival_runs', 'defense_runs']) await db.query(`update public.${t} set started_at = started_at - make_interval(secs => $2::int), created_at = created_at - make_interval(secs => $2::int) where user_id = $1`, [u, sec]);
  for (const t of ['sia_coin_logs', 'play_marks']) await db.query(`update public.${t} set created_at = created_at - make_interval(secs => $2::int) where user_id = $1`, [u, sec]);
};

// ---------- 서바이벌 ----------
const u = await signUp('sdcoinsv');
const map = await one('select map_id r from public._survival_maps() order by ord limit 1');
const svStart = async (secAgo: number) => {
  const id = await as(u, 'select public.survival_start($1, $2) r', [map, 'rat']);
  await db.query('update public.survival_runs set started_at = now() - make_interval(secs => $2::int) where id = $1', [id, secAgo]);
  return id as string;
};
const svFinish = (id: string, time: number, kills = 0) =>
  as(u, `select public.survival_finish($1, $2, $3, 1, 0, false, 0, 0, '{}'::jsonb) r`, [id, time, kills]);

let r = await svFinish(await svStart(0), 30, 100);
ok(r.result.valid === true && r.missions == null && (await missionRuns(u, 'survival')) === 0, '서바이벌: 시작하자마자 끝낸 30초 판 → 미션에 안 들어감');
await age(u, 600);
r = await svFinish(await svStart(13), 30, 100);
ok(r.missions != null && (await missionRuns(u, 'survival')) === 1, '서바이벌: 실제 13초 걸린 30초 판(2배속) → 미션에 들어감');
await age(u, 600);
r = await svFinish(await svStart(110), 240, 400);
ok(r.missions == null && (await missionRuns(u, 'survival')) === 1, '서바이벌: 110초 만에 끝낸 4분 판(2배속으로도 120초) → 미션에 안 들어감');
await age(u, 600);
r = await svFinish(await svStart(118), 240, 400);
ok(r.missions != null && (await missionRuns(u, 'survival')) === 2, '서바이벌: 118초 걸린 4분 판 → 미션에 들어감');
await age(u, 600);

// 판당 코인: 15초 간격으로 열어 둔 판 (위의 4분 판들도 코인을 받았으므로 지금 수에서 센다)
const l0 = await logs(u, 'survival');
const m0 = await marks(u, 'survival');
r = await svFinish(await svStart(61), 60);
ok(r.result.siaCoin === true && (await logs(u, 'survival')) === l0 + 1, '서바이벌: 실제 60초 판 → 코인 1');
await age(u, 20);   // 앞 판이 20초 전에 끝난 것으로 (그 판의 시작은 81초 전)
r = await svFinish(await svStart(62), 60);
ok(r.result.siaCoin === false && (await logs(u, 'survival')) === l0 + 1, '서바이벌: 앞 코인 20초 뒤에 끝난 겹친 판 → 코인 없음');
ok((await marks(u, 'survival')) === m0 + 1, '코인 없는 판은 play_marks 에만');
await age(u, 600);
r = await svFinish(await svStart(61), 60);
ok(r.result.siaCoin === true && (await logs(u, 'survival')) === l0 + 2, '서바이벌: 60초 지난 뒤의 판 → 다시 코인');
// 다른 게임의 코인은 15초 규칙 그대로
await age(u, 20);
ok((await one(`select public._grant_sia_coin($1, 'pang', 'x1') r`, [u])) === true, '다른 게임은 15초 뒤 코인 (그대로)');

// ---------- 디펜스 ----------
const d = await signUp('sdcoindf');
const stage = await one('select stage_id r from public._defense_stages() order by region, no limit 1');
const squad = await one(`select (public._defense_profile_row($1)).unlocked_characters r`, [d]);
const dfStart = async (secAgo: number) => {
  const out = await as(d, 'select public.defense_start($1, $2) r', [stage, (squad as string[]).slice(0, 1)]);
  const id = out.run ?? out.runId ?? out.id;
  await db.query('update public.defense_runs set started_at = now() - make_interval(secs => $2::int) where id = $1', [id, secAgo]);
  return id as string;
};
const dfFinish = (id: string, time: number) =>
  as(d, `select public.defense_finish($1, $2, false, 5, 0, 10, 1, 2, 0) r`, [id, time]);
r = await dfFinish(await dfStart(0), 30);
ok(r.result.valid === true && r.missions == null && (await missionRuns(d, 'defense')) === 0, '디펜스: 시작하자마자 끝낸 30초 판 → 미션에 안 들어감');
await db.query(`update public.defense_runs set started_at = started_at - interval '10 minutes', created_at = created_at - interval '10 minutes' where user_id = $1`, [d]);
r = await dfFinish(await dfStart(13), 30);
ok(r.missions != null && (await missionRuns(d, 'defense')) === 1, '디펜스: 실제 13초 걸린 30초 판 → 미션에 들어감');
const age2 = async (sec: number) => {
  await db.query(`update public.defense_runs set started_at = started_at - make_interval(secs => $2::int), created_at = created_at - make_interval(secs => $2::int) where user_id = $1`, [d, sec]);
  for (const t of ['sia_coin_logs', 'play_marks']) await db.query(`update public.${t} set created_at = created_at - make_interval(secs => $2::int) where user_id = $1`, [d, sec]);
};
await age2(600);
r = await dfFinish(await dfStart(61), 60);
ok(r.result.siaCoin === true && (await logs(d, 'defense')) === 1, '디펜스: 실제 60초 판 → 코인 1');
await age2(20);
r = await dfFinish(await dfStart(62), 60);
ok(r.result.siaCoin === false && (await logs(d, 'defense')) === 1 && (await marks(d, 'defense')) === 1, '디펜스: 앞 코인 20초 뒤에 끝난 겹친 판 → 코인 없음');
await age2(600);
r = await dfFinish(await dfStart(61), 60);
ok(r.result.siaCoin === true && (await logs(d, 'defense')) === 2, '디펜스: 60초 지난 뒤의 판 → 다시 코인');

// ---------- 새 계정 보상 잠금의 판 수 ----------
await db.exec(`create or replace function public._reward_lock_from() returns timestamptz language sql immutable as $$ select timestamptz '2020-01-01 00:00:00+00' $$`);
const n = await signUp('sdcoinlk');
await db.query(`update public.profiles set created_at = now() - interval '4 days' where id = $1`, [n]);
await db.query(`insert into public.sia_coin_logs (user_id, game, ref) select $1, g, 'r' || i from unnest(array['survival', 'defense', 'dodge', 'fruit']) g, generate_series(1, 5) i`, [n]);
await db.query(`insert into public.play_marks (user_id, game, ref) select $1, 'survival', 'm' || i from generate_series(1, 5) i`, [n]);
ok((await one('select (public._reward_lock($1)->>\'plays\')::int r', [n])) === 0, '잠금: 서바이벌 · 디펜스 · 피구 · 과일 25판 → 0판으로 셈');
await db.query(`insert into public.sia_coin_logs (user_id, game, ref) select $1, 'pang', 'p' || i from generate_series(1, 9) i`, [n]);
ok((await one('select (public._reward_lock($1)->>\'plays\')::int r', [n])) === 9, '잠금: 팡팡 9판 → 9판');
await db.query(`insert into public.play_marks (user_id, game, ref) values ($1, 'poker', 'h1')`, [n]);
ok((await one('select public._reward_lock($1) r', [n])) === null, '잠금: 서버가 확인하는 게임 10판 → 풀림');

console.log(`\n${checks - fails}/${checks} 통과`);
if (fails) process.exit(1);
