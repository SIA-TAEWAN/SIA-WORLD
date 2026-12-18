/**
 * 새 계정 보상 잠금(_reward_lock, *_new_account_reward_lock.sql)을 실제 Postgres(PGlite)에서 확인한다:
 *   - 잠금 전에 가입한 계정 · 관리자는 그대로 받는다
 *   - 새 계정: 출석 해피코인 0 (연속 일수 · 칩 · 냥은 그대로), 안내는 하루 한 번
 *   - 3일 + 10판 둘 다 채워야 풀린다, 같은 판은 한 번만 센다
 *   - 주말 이벤트: 잠긴 동안 안 주고, 풀리면 그 주말 안에 받는다
 *   - 함께 이벤트: 잠긴 동안 'reward locked', 풀리면 받는다
 *
 *   node --experimental-strip-types scripts/pg-reward-lock.ts <pg 폴더> [마이그레이션 폴더]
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
async function err(uid: string, sql: string, params: unknown[] = []): Promise<string> {
  try { await as(uid, sql, params); return ''; } catch (e) { return (e as Error).message; }
}
const one = async (sql: string, params: unknown[] = []): Promise<any> => ((await db.query(sql, params)).rows as Row[])[0]?.r;
const setToday = (day: string) => db.exec(`create or replace function public._kst_today() returns date language sql stable as $$ select date '${day}' $$`);
/** 가입: daysAgo 일 전에 가입한 것으로 */
const signUp = async (login: string, daysAgo = 0): Promise<string> => {
  const id = (await db.query('insert into auth.users (email, raw_user_meta_data) values ($1, $2) returning id', [`${login}@sia-world.local`, { nickname: login.slice(0, 8) }])).rows[0].id;
  await db.query(`update public.profiles set created_at = now() - make_interval(days => $2::int) where id = $1`, [id, daysAgo]);
  return id;
};
let refSeq = 0;
/** 끝낸 판 n 개 (2026-12-05 토요일 낮, KST) */
async function plays(u: string, n: number, table: 'sia_coin_logs' | 'play_marks' = 'sia_coin_logs') {
  await db.query(`insert into public.${table} (user_id, game, ref, created_at)
    select $1, 'race', 'p' || ($2::int + i), (timestamp '2026-12-05 10:00' at time zone 'Asia/Seoul') + (($2::int + i) * interval '1 second')
    from generate_series(0, $3::int - 1) i`, [u, refSeq, n]);
  refSeq += n;
}
const coins = (u: string) => one('select coalesce((select sia_coins from public.wallets where user_id = $1), 0) r', [u]);
const attend = (u: string) => as(u, 'select public.claim_attendance() r');
const lockOf = (u: string) => one('select public._reward_lock($1) r', [u]);

// 이 검사에서는 2020년부터 가입한 계정을 '새 계정'으로 본다 (운영 값은 배포 시각)
ok((await one(`select public._reward_lock_from() = timestamptz '2026-12-17 07:30:00+00' r`)) === true, '운영 값: 2026-12-17 16:30 KST 부터 가입한 계정');
await db.exec(`create or replace function public._reward_lock_from() returns timestamptz language sql immutable as $$ select timestamptz '2020-01-01 00:00:00+00' $$`);
await setToday('2026-12-05'); // 토요일
await db.exec(`update public.app_settings set value = '"race"'::jsonb where key = 'weekend_game'`);

// ---------- 1. 권한 ----------
const fresh = await signUp('lockfresh');
ok(/permission denied/.test(await err(fresh, 'select public._reward_lock($1) r', [fresh])), 'authenticated 는 _reward_lock 못 부름');

// ---------- 2. 잠금 전 계정 · 관리자 ----------
const old = await signUp('lockold', 0);
await db.query(`update public.profiles set created_at = timestamptz '2019-06-01 00:00:00+00' where id = $1`, [old]);
ok((await lockOf(old)) === null, '잠금 전에 가입한 계정: 안 잠김 (0판이어도)');
let w = await attend(old);
ok(w.siaGot === 10 && w.locked === undefined && (await coins(old)) === 10, '잠금 전 계정: 출석 해피코인 10');
const adm = await signUp('lockadm');
await db.query('update public.profiles set is_admin = true where id = $1', [adm]);
ok((await lockOf(adm)) === null, '관리자: 안 잠김');

// ---------- 3. 새 계정 출석 ----------
let lk = await lockOf(fresh);
ok(lk?.plays === 0 && lk.needPlays === 10 && lk.needDays === 3 && Date.parse(lk.unlockAt) > Date.now() + 2.9 * 86400000, `새 계정: 잠김 (${JSON.stringify(lk)})`);
w = await attend(fresh);
ok(w.siaGot === 0 && w.siaDaily === 0 && (await coins(fresh)) === 0, '새 계정 출석: 해피코인 0');
ok(w.streak === 1 && w.locked?.needPlays === 10, '새 계정 출석: 연속 1일 · 잠금 안내 붙음');
ok((await one('select sia_bonus r from public.attendance_logs where user_id = $1', [fresh])) === 0, '출석 기록의 코인 0');
w = await attend(fresh);
ok(w.locked === undefined && w.siaGot === 0, '같은 날 다시: 안내 없음 (하루 한 번)');

// ---------- 4. 3일 + 10판 둘 다 ----------
const quick = await signUp('lockquick');          // 오늘 가입 + 10판
await plays(quick, 10);
lk = await lockOf(quick);
ok(lk?.plays === 10, '10판을 했어도 3일 전이면 잠김');
const idle = await signUp('lockidle', 4);         // 4일 전 가입 + 9판
await plays(idle, 5);
await plays(idle, 4, 'play_marks');
lk = await lockOf(idle);
ok(lk?.plays === 9 && Date.parse(lk.unlockAt) < Date.now(), '3일이 지났어도 9판이면 잠김 (코인 판 5 + 코인 없는 판 4)');
// 같은 판이 두 표에 다 있으면 한 번만
await db.query(`insert into public.play_marks (user_id, game, ref) select user_id, game, ref from public.sia_coin_logs where user_id = $1`, [idle]);
ok((await lockOf(idle))?.plays === 9, '같은 판(게임 + ref)은 한 번만 센다');
// 서버가 다시 돌려 보지 않는 게임의 판은 세지 않는다 (오픈빌리지 알바 포함)
await db.query(`insert into public.play_marks (user_id, game, ref) select $1, g, 'x1' from unnest(array['openvillage', 'fruit', 'dodge']) g`, [idle]);
ok((await lockOf(idle))?.plays === 9, '오픈빌리지 · 과일 · 피구 판은 잠금의 판 수에 안 들어감');
await db.query(`delete from public.play_marks where user_id = $1 and ref = 'x1'`, [idle]);
w = await attend(idle);
ok(w.siaGot === 0 && w.locked?.plays === 9, '9판: 출석 해피코인 0');
await plays(idle, 1);
ok((await lockOf(idle)) === null, '10번째 판 → 풀림');
await setToday('2026-12-06');
w = await attend(idle);
ok(w.siaGot === 10 && w.streak === 2 && w.locked === undefined && (await coins(idle)) >= 10, '풀린 다음 날 출석: 해피코인 10 · 연속 2일 (잠긴 날도 연속으로 침)');
await setToday('2026-12-05');

// ---------- 5. 주말 이벤트 ----------
const wk = await signUp('lockwk', 4);
await plays(wk, 3);
let ev = await as(wk, 'select public.weekend_event() r');
ok(ev.active === true && ev.played === true && ev.claimed === false && ev.granted === false && ev.locked?.plays === 3, `잠긴 계정: 주말 보상 안 줌 (${JSON.stringify(ev.locked)})`);
ok((await coins(wk)) === 0 && (await one('select count(*)::int r from public.weekend_claims where user_id = $1', [wk])) === 0, '지갑 · 받은 기록 그대로');
await plays(wk, 7);
ev = await as(wk, 'select public.weekend_event() r');
ok(ev.granted === true && ev.claimed === true && ev.locked === null && (await coins(wk)) === 100, '풀리면 같은 주말 안에 받음 (+100)');
ev = await as(old, 'select public.weekend_event() r');
ok(ev.locked === null, '잠금 전 계정: locked 없음');

// ---------- 6. 함께 이벤트 ----------
await db.exec(`insert into public.community_events (id, name, from_day, to_day, claim_until, goals, rewards, min_gifts, day_cap)
  values ('locktest', '잠금 검사', '2026-12-01', '2026-12-31', '2027-01-07', '[1]', '[30]', 1, 30)`);
const ce = await signUp('lockce', 4);
await plays(ce, 2);
ok(/reward locked/.test(await err(ce, `select public.community_event_claim('locktest') r`)), '잠긴 계정: 함께 이벤트 받기 → reward locked');
ok((await coins(ce)) === 0 && (await one(`select count(*)::int r from public.community_event_claims where user_id = $1`, [ce])) === 0, '지갑 · 받은 기록 그대로');
await plays(ce, 8);
const got = await as(ce, `select public.community_event_claim('locktest') r`);
ok(got.granted === 30 && (await coins(ce)) === 30, '풀리면 받음 (+30)');

console.log(`\n${checks - fails}/${checks} 통과`);
if (fails) process.exit(1);
