/**
 * 20261207025351_weekend_ach_checks.sql 을 실제 Postgres(PGlite)에서 확인한다 (모든 마이그레이션을 올린 뒤):
 *   - _grant_sia_coin: 코인을 못 주는 판(15초 안 · 하루 100개 넘김)도 play_marks 에 남는다. sia_coin_logs 줄 수 ·
 *     my_play_counts · 업적 판 수(_ach_stats plays)는 그대로
 *   - weekend_event(): 코인 기록 없이 play_marks 만 있는 판으로도 주말 보상을 받는다. 판이 없으면 못 받는다
 *   - check_achievements(): 10분 안 · 새 활동 없음 → skipped. 게임 입장 · 판 끝내기 · 10분 지남 → 다시 센다.
 *     새로 깬 업적은 그대로 fresh 로 온다
 *
 *   node scripts/pg-weekend-ach.ts <pg 폴더> [마이그레이션 폴더]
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

let fails = 0;
let checks = 0;
const ok = (cond: boolean, msg: string) => {
  checks++;
  console.log(`${cond ? 'OK  ' : 'FAIL'} ${msg}`);
  if (!cond) fails++;
};
// 새 계정 보상 잠금(_reward_lock, scripts/pg-reward-lock.ts 가 따로 확인)에 걸리지 않게 잠금이 생기기 전에 가입한 것으로 둔다
const signUp = async (login: string): Promise<string> => {
  const id = (await db.query('insert into auth.users (email, raw_user_meta_data) values ($1, $2) returning id', [`${login}@sia-world.local`, { nickname: login }])).rows[0].id;
  await db.query(`update public.profiles set created_at = timestamptz '2026-12-01 00:00:00+00' where id = $1`, [id]);
  return id;
};
/** uid 로 부른 결과 첫 줄의 r */
async function as(uid: string, sql: string, params: unknown[] = []): Promise<any> {
  await db.exec(`reset role; select set_config('request.jwt.claim.sub', '${uid}', false); set role authenticated`);
  try {
    return ((await db.query(sql, params)).rows as Row[])[0]?.r;
  } finally {
    await db.exec('reset role');
  }
}
const one = async (sql: string, params: unknown[] = []): Promise<any> => ((await db.query(sql, params)).rows as Row[])[0]?.r;
const grant = (u: string, game: string, ref: string) => one('select public._grant_sia_coin($1, $2, $3) r', [u, game, ref]);
const logs = (u: string) => one('select count(*)::int r from public.sia_coin_logs where user_id = $1', [u]);
const marks = (u: string, game: string) => one('select count(*)::int r from public.play_marks where user_id = $1 and game = $2', [u, game]);
const markAt = (u: string, game: string, ref: string) =>
  one('select created_at r from public.play_marks where user_id = $1 and game = $2 and ref = $3', [u, game, ref]);
const playCounts = (u: string) => as(u, 'select public.my_play_counts() r');
/** 이 사람의 지금까지 기록을 한 시간 전으로 (15초 규칙 · 업적 확인 30초 여유를 넘기려고) */
const age = async (u: string) => {
  for (const [t, col] of [['sia_coin_logs', 'created_at'], ['play_marks', 'created_at'], ['game_visits', 'last_at'], ['attendance_logs', 'created_at']]) {
    await db.query(`update public.${t} set ${col} = ${col} - interval '1 hour' where user_id = $1`, [u]);
  }
};

// 사람은 표를 직접 읽거나 쓸 수 없다
const a = await signUp('wkuser');
for (const t of ['play_marks', 'ach_checks']) {
  let denied = false;
  try { await as(a, `select count(*) r from public.${t}`); } catch (e) { denied = /permission denied/.test((e as Error).message); }
  ok(denied, `${t}: authenticated 는 읽을 수 없다`);
}

// ---------- 1. _grant_sia_coin ----------
ok((await grant(a, 'race', 'r1')) === true, '첫 판: 코인 받음');
ok((await marks(a, 'race')) === 0, '코인을 받은 판: play_marks 없음 (sia_coin_logs 가 기록)');
const pc1 = JSON.stringify(await playCounts(a));
const plays1 = await one(`select (public._ach_stats($1) ->> 'plays')::int r`, [a]);
ok((await grant(a, 'race', 'r2')) === false, '15초 안 두 번째 판: 코인 없음');
ok((await logs(a)) === 1, '15초 안 두 번째 판: sia_coin_logs 그대로 1줄');
const m2 = await markAt(a, 'race', 'r2');
ok(!!m2, '15초 안 두 번째 판: play_marks 줄');
ok((await grant(a, 'block', 'b1')) === false && (await marks(a, 'block')) === 1, '15초 안 다른 게임: 코인 없음 · play_marks 줄');
ok(JSON.stringify(await playCounts(a)) === pc1, `my_play_counts 그대로 (${pc1})`);
ok((await one(`select (public._ach_stats($1) ->> 'plays')::int r`, [a])) === plays1, `업적 판 수 그대로 (${plays1})`);
await age(a);
// 밀린 코인 다시 주기(같은 ref): 코인 받은 ref 는 표시 없음, 못 받았던 ref 는 처음 시각 그대로
ok((await grant(a, 'race', 'r1')) === false, '같은 판 다시 보내기(15초 지남): 코인 없음');
ok((await logs(a)) === 1, '같은 판 다시 보내기: sia_coin_logs 그대로');
ok((await markAt(a, 'race', 'r1')) == null, '같은 판 다시 보내기: play_marks 안 생김');
const m2old = await markAt(a, 'race', 'r2');
ok((await grant(a, 'race', 'r2')) === true, '못 받은 판 나중에 받기: 코인 받음');
ok(String(await markAt(a, 'race', 'r2')) === String(m2old), '못 받은 판 나중에 받기: play_marks 시각은 처음 그대로');
ok((await one('select sia_coins r from public.wallets where user_id = $1', [a])) === 2, '지갑 해피코인 2');
ok((await grant('00000000-0000-0000-0000-00000000dead', 'race', 'x')) === false, '없는 사람: false');
ok((await one(`select count(*)::int r from public.play_marks where user_id = '00000000-0000-0000-0000-00000000dead'`)) === 0, '없는 사람: play_marks 없음');

// ---------- 2. 주말 이벤트 ----------
// 오늘을 토요일로 (2026-12-05 = 토요일, 지금 시각보다 앞)
await db.exec(`create or replace function public._kst_today() returns date language sql stable as $$ select date '2026-12-05' $$`);
await db.exec(`update public.app_settings set value = '"race"'::jsonb where key = 'weekend_game'`);
await db.exec(`insert into public.app_settings (key, value) values ('game_open:race', 'true'::jsonb) on conflict (key) do update set value = excluded.value`);
// b: 오늘 이미 100개 → race 판은 코인 기록 없이 끝난다 (예전 판정이면 놓쳤다)
const b = await signUp('wkfull');
await db.query(`insert into public.sia_coin_logs (user_id, game, ref, created_at)
  select $1, 'block', 'f' || i, now() - interval '1 minute' from generate_series(1, 100) i`, [b]);
ok((await grant(b, 'race', 'x1')) === false, '100개 넘긴 날 race 판: 코인 없음');
ok((await one(`select count(*)::int r from public.sia_coin_logs where user_id = $1 and game = 'race'`, [b])) === 0, '100개 넘긴 날 race 판: race 코인 기록 없음');
const wb = await as(b, 'select public.weekend_event() r');
ok(wb?.active === true && wb?.game === 'race', `주말 이벤트 race (${JSON.stringify(wb)})`);
ok(wb?.played === true && wb?.granted === true, '코인 기록 없는 판으로도 주말 보상 받음');
const wb2 = await as(b, 'select public.weekend_event() r');
ok(wb2?.claimed === true && wb2?.granted === false, '두 번째 부름: 이미 받음');
// c: 판이 없으면 못 받는다 · 다른 게임 판으로도 못 받는다
const c = await signUp('wknone');
await grant(c, 'block', 'c1');
const wc = await as(c, 'select public.weekend_event() r');
ok(wc?.played === false && wc?.granted === false, '이벤트 게임 판 없음: 못 받음');
// 주말 전에 못 받은 판의 밀린 코인을 주말에 다시 주려다 못 줘도(100개 넘김) 주말 판이 아니다
await db.query(`insert into public.play_marks (user_id, game, ref, created_at) values ($1, 'race', 'fri', now() - interval '30 days')`, [c]);
await db.query(`insert into public.sia_coin_logs (user_id, game, ref, created_at)
  select $1, 'block', 'g' || i, now() - interval '1 minute' from generate_series(1, 100) i`, [c]);
ok((await grant(c, 'race', 'fri')) === false, '주말 전 판의 밀린 코인: 100개 넘겨 못 줌');
ok((await as(c, 'select public.weekend_event() r'))?.played === false, '주말 전 판의 밀린 코인 다시 주기: 주말 판으로 안 침');

// ---------- 3. 업적 확인 간격 ----------
const d = await signUp('achuser');
const check = () => as(d, 'select public.check_achievements() r');
const visit = (g: string) => as(d, 'select public.log_game_visit($1) r', [g]);
const counted = (r: any) => r && r.skipped === undefined && Array.isArray(r.list) && r.list.length > 0;
for (const g of ['tank', 'race', 'pang', 'block']) await visit(g);
const c1 = await check();
ok(counted(c1), '처음: 센다');
ok(!(c1?.fresh ?? []).includes('tried5'), '게임 4가지: tried5 아직');
ok(counted(await check()), '활동 30초 안: 한 번 더 센다 (겹친 판 놓치지 않게)');
await age(d);
const c2 = await check();
ok(c2?.skipped === true && JSON.stringify(c2.fresh) === '[]', '새 활동 없이 바로 다시: 세지 않음');
await visit('swipe');
const c3 = await check();
ok(counted(c3) && (c3?.fresh ?? []).includes('tried5'), `게임에 들어간 뒤: 다시 세고 tried5 를 깸 (${JSON.stringify(c3?.fresh)})`);
await age(d);
ok((await check())?.skipped === true, '또 바로: 세지 않음');
await grant(d, 'race', 'd1');
ok(counted(await check()), '코인 받은 판을 끝낸 뒤: 다시 센다');
await age(d);
ok((await check())?.skipped === true, '또 바로: 세지 않음');
// 코인 못 받은 판만 새 활동: d2 는 받고 d3 은 15초 규칙으로 못 받음 → 받은 기록은 예전으로 돌려 play_marks 만 남긴다
ok((await grant(d, 'race', 'd2')) === true && (await grant(d, 'race', 'd3')) === false && (await marks(d, 'race')) === 1, 'd3: 코인 없이 play_marks');
await db.query(`update public.sia_coin_logs set created_at = created_at - interval '1 hour' where user_id = $1`, [d]);
ok(counted(await check()), '코인 못 받은 판(play_marks)을 끝낸 뒤: 다시 센다');
await age(d);
ok((await check())?.skipped === true, '또 바로: 세지 않음');
await db.query(`update public.ach_checks set checked_at = now() - interval '11 minutes' where user_id = $1`, [d]);
ok(counted(await check()), '10분 지남: 다시 센다');
await age(d);
await db.query(`update public.ach_checks set checked_at = now() - interval '9 minutes' where user_id = $1`, [d]);
ok((await check())?.skipped === true, '9분 · 새 활동 없음: 세지 않음');
// 세지 않고 넘긴 사이 깬 조건도 다음에 셀 때 fresh 로 온다 (조건을 표에 직접 맞춰 둔다: 활동 표시 없이)
await db.query(`insert into public.game_visits (user_id, game, visits, last_at, counted_at)
  select $1, g, 1, now() - interval '1 hour', now() - interval '1 hour' from unnest(array['ace','box','traffic','walk','war']) g`, [d]);
ok((await check())?.skipped === true, '활동 표시 없이 바뀐 값: 10분 안이면 아직');
await db.query(`update public.ach_checks set checked_at = now() - interval '11 minutes' where user_id = $1`, [d]);
const c9 = await check();
ok((c9?.fresh ?? []).includes('tried10'), `10분 뒤: tried10 이 fresh 로 (${JSON.stringify(c9?.fresh)})`);
// 프로필(get_profile)은 간격과 상관없다
const pf = await as(d, 'select public.get_profile($1) r', [d]);
ok(Array.isArray(pf?.list) && pf.list.length > 0, 'get_profile: 업적 진행도 그대로');

console.log(`\n${checks - fails}/${checks} 통과`);
if (fails) process.exit(1);
