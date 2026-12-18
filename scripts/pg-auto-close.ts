/**
 * 20261207085853_game_auto_close.sql 을 실제 Postgres(PGlite)에서 확인한다 (모든 마이그레이션을 올린 뒤):
 *   - 일주일 자동 닫기는 꺼졌다 (20261218004231_auto_close_off.sql, 2026-12-18 주인): cron 일정이 없고, 닫는 함수는 아무것도 닫지 않음
 *   - 권한 (표 직접 읽기 · 내부 함수 · 관리자 전용 화면 함수)
 *   - 접속 기록(log_game_visit) · 관리자 접속은 세지 않음 · 관리자 화면의 마지막 접속 · 연 때는 그대로
 *   - 예전에 자동으로 닫힌 기록은 다시 열 때까지 보임
 *
 *   node --experimental-strip-types scripts/pg-auto-close.ts <pg 폴더> [마이그레이션 폴더]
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
  create function cron.unschedule(n text) returns boolean language sql as $$ delete from cron.jobs where name = n returning true $$;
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
let fails = 0;
let checks = 0;
const ok = (cond: boolean, msg: string) => {
  checks++;
  console.log(`${cond ? 'OK  ' : 'FAIL'} ${msg}`);
  if (!cond) fails++;
};
const signUp = async (login: string): Promise<string> =>
  (await db.query('insert into auth.users (email, raw_user_meta_data) values ($1, $2) returning id', [`user${login}@sia-world.local`, { nickname: login }])).rows[0].id;
async function as(uid: string | null, sql: string, params: unknown[] = [], role = 'authenticated'): Promise<any> {
  await db.exec(`reset role; select set_config('request.jwt.claim.sub', '${uid ?? ''}', false); set role ${role}`);
  try {
    return ((await db.query(sql, params)).rows as Row[])[0]?.r;
  } finally {
    await db.exec('reset role');
  }
}
async function err(uid: string | null, sql: string, params: unknown[] = [], role = 'authenticated'): Promise<string> {
  try {
    await as(uid, sql, params, role);
    return '';
  } catch (e) {
    return (e as Error).message;
  }
}
const one = async (sql: string, params: unknown[] = []): Promise<any> => ((await db.query(sql, params)).rows as Row[])[0]?.r;
console.log(`마이그레이션 적용 끝 (${migDir})`);

const closeIdle = () => one('select public._auto_close_idle_games() r');
const isOpen = (g: string) => one(`select (value = 'true'::jsonb) r from public.app_settings where key = 'game_open:' || $1`, [g]);
const ago = (days: number) => `now() - interval '${days} days'`;
const setStamp = (g: string, days: number) => db.query(`update public.game_open_stamps set opened_at = ${ago(days)} where game = $1`, [g]);
const setVisits = (g: string, days: number) => db.query(`update public.game_visits set last_at = ${ago(days)} where game = $1`, [g]);
const activity = async (u: string) => Object.fromEntries(((await as(u, 'select public.admin_game_activity() r')) as Row[]).map((r) => [r.game, r]));

// ---------- 1. 배포하자마자 닫히는 게임은 없다 ----------
const openCount = await one(`select count(*)::int r from public.app_settings where key like 'game_open:%' and value = 'true'::jsonb`);
const stamped = await one(`select count(*)::int r from public.app_settings s join public.game_open_stamps t on t.game = substr(s.key, 11) where s.key like 'game_open:%' and s.value = 'true'::jsonb`);
ok(openCount > 0 && stamped === openCount, `열린 게임 ${openCount}개 모두 연 때가 적힘`);
ok((await closeIdle()) === 0, '배포 직후 자동 닫기: 0개');
ok((await one(`select count(*)::int r from cron.jobs where name = 'sia-game-auto-close'`)) === 0, 'cron 일정이 지워짐');

// 모든 게임을 연다 (트리거가 연 때를 적는다)
await db.exec(`update public.app_settings set value = 'true'::jsonb where key like 'game_open:%'`);
ok((await one(`select count(*)::int r from public.game_open_stamps where game in ('pang', 'block', 'race', 'tank') and opened_at > now() - interval '1 minute'`)) === 4, '열면 연 때가 적힘 (트리거)');

// ---------- 2. 권한 ----------
const u1 = await signUp('ac1');
const adm = await signUp('ac2');
await db.query('update public.profiles set is_admin = true where id = $1', [adm]);
ok(/permission denied/.test(await err(u1, 'select public._auto_close_idle_games() r')), 'authenticated 는 _auto_close_idle_games 거절');
ok(/permission denied/.test(await err(u1, 'select count(*) r from public.game_open_stamps')), 'game_open_stamps 는 못 읽음');
ok(/permission denied/.test(await err(u1, 'select count(*) r from public.game_auto_close_log')), 'game_auto_close_log 는 못 읽음');
ok(/not admin/.test(await err(u1, 'select public.admin_game_activity() r')), '관리자가 아니면 admin_game_activity 거절');
ok(/permission denied/.test(await err(null, 'select public.admin_game_activity() r', [], 'anon')), 'anon 은 admin_game_activity 못 부름');

// ---------- 3. 접속 기록 · 관리자는 세지 않음 ----------
await as(u1, `select public.log_game_visit('pang') r`);
await as(u1, `select public.log_game_visit('tank') r`);
await as(adm, `select public.log_game_visit('block') r`);
let act = await activity(adm);
ok(act.pang?.lastAt != null && act.pang.open === true, '사람 접속 → lastAt 적힘');
ok(act.block?.lastAt == null, '관리자 접속은 lastAt 에 안 셈');
ok(act.race?.lastAt == null && act.race?.openedAt != null, '접속 없는 게임: openedAt 만');

// ---------- 4. 오래 접속이 없어도 닫히지 않는다 ----------
for (const g of ['pang', 'block', 'race', 'tank']) await setStamp(g, 30);
await setVisits('pang', 8);   // 8일 전 접속
await setVisits('block', 1);  // 관리자만 1일 전
// race: 접속 없음, 연 때 30일 전
ok((await closeIdle()) === 0, '닫는 함수는 아무것도 닫지 않음');
for (const g of ['pang', 'block', 'race', 'tank']) ok((await isOpen(g)) === true, `${g}: 오래 접속이 없어도 열림`);
ok((await one(`select count(*)::int r from public.game_auto_close_log`)) === 0, '자동 닫힘 기록이 생기지 않음');
act = await activity(adm);
ok(act.pang.open === true && act.pang.autoClosedAt == null && act.pang.lastAt != null, '관리자 화면: 마지막 접속은 그대로 보임');

// ---------- 5. 예전에 자동으로 닫힌 게임: 다시 열 때까지 표시가 남는다 ----------
await db.exec(`update public.app_settings set value = 'false'::jsonb where key = 'game_open:race';
  insert into public.game_auto_close_log (game, last_at, opened_at) values ('race', null, now() - interval '30 days')`);
ok((await activity(adm)).race.autoClosedAt != null, '예전 자동 닫힘 기록은 보임');
await as(adm, `select public.set_app_setting('game_open:race', 'true'::jsonb) r`);
act = await activity(adm);
ok(act.race.open === true && act.race.autoClosedAt == null, '다시 오픈 → 자동 닫힘 표시 없어짐');
ok(Date.parse(act.race.openedAt) > Date.now() - 60000, '다시 오픈 → 연 때 지금');

console.log(`\n${checks - fails}/${checks} 통과`);
if (fails) process.exit(1);
