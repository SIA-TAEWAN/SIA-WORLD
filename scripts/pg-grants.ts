/**
 * 권한 맞추기(20261227090100_seoul_restore_grants.sql)를 실제 Postgres(PGlite)에서 확인한다.
 *   1. 처음부터 차례로 돌린 DB 에서는 아무것도 바뀌지 않는다 (ov_ranking 의 쓰기 권한만 빠진다)
 *   2. 권한이 기본값인 DB 에 돌리면 1과 똑같아진다 (표 · 뷰 · 열 · 함수 · RLS 를 하나씩 견준다)
 *   3. 목록에 없는 새 표 · 함수는 건드리지 않고, 두 번 돌려도 같다
 *   4. 로그인한 사람이 제 profiles.is_admin 을 바꾸거나, 서버만 부르는 함수를 부르지 못한다
 *
 *   node --experimental-strip-types scripts/pg-grants.ts <pg 폴더> [마이그레이션 폴더]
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
const FIX = '20261227090100_seoul_restore_grants.sql';
const db = new PGlite({ extensions: { pgcrypto } });
await db.exec(`
  create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls;
  grant usage on schema public to anon, authenticated, service_role;
  alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
  alter default privileges in schema public grant all on sequences to anon, authenticated, service_role;
  alter default privileges in schema public grant execute on functions to anon, authenticated, service_role;
  create schema auth; create schema extensions;
  grant usage on schema auth to anon, authenticated;
  create table auth.users (id uuid primary key default gen_random_uuid(), email text, raw_user_meta_data jsonb, encrypted_password text, updated_at timestamptz);
  create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
  grant execute on function auth.uid() to anon, authenticated;
  create publication supabase_realtime;
  create schema cron; create table cron.jobs (name text primary key, sched text, cmd text);
  create function cron.schedule(n text, s text, c text) returns bigint language sql as $$ insert into cron.jobs values (n, s, c) on conflict (name) do update set sched = excluded.sched, cmd = excluded.cmd returning 1::bigint $$;
  create schema net; create table net.calls (id serial, url text, headers jsonb, body jsonb);
  create function net.http_post(url text, headers jsonb, body jsonb) returns bigint language sql as $$ insert into net.calls (url, headers, body) values (url, headers, body) returning id::bigint $$;
`);
const run = async (f: string) => {
  try {
    await db.exec(readFileSync(join(migDir, f), 'utf8').replace(/create extension if not exists pg_(cron|net)[^;]*;/g, ''));
  } catch (e) {
    throw new Error(`${f}: ${(e as Error).message}`);
  }
};
const SNAP = `select 'T' k, c.relname::text n, coalesce((select string_agg(x, ',' order by x) from (select r||':'||p x from unnest(array['anon','authenticated','service_role']) r, unnest(array['SELECT','INSERT','UPDATE','DELETE','TRUNCATE','REFERENCES','TRIGGER']) p where has_table_privilege(r,c.oid,p)) q),'') || '|rls=' || c.relrowsecurity v
   from pg_class c where relnamespace='public'::regnamespace and relkind in ('r','v','m','p')
  union all select 'S', c.relname, coalesce((select string_agg(x, ',' order by x) from (select r||':'||p x from unnest(array['anon','authenticated','service_role']) r, unnest(array['USAGE','SELECT','UPDATE']) p where has_sequence_privilege(r,c.oid,p)) q),'') from pg_class c where relnamespace='public'::regnamespace and relkind='S'
  union all select 'C', c.relname||'.'||a.attname, (select string_agg(x, ',' order by x) from (select r||':'||p x from unnest(array['anon','authenticated']) r, unnest(array['SELECT','INSERT','UPDATE','REFERENCES']) p where has_column_privilege(r,c.oid,a.attnum,p) and not has_table_privilege(r,c.oid,p)) q)
   from pg_class c join pg_attribute a on a.attrelid=c.oid and a.attnum>0 and not a.attisdropped where relnamespace='public'::regnamespace and relkind in ('r','v') and exists (select 1 from unnest(array['anon','authenticated']) r, unnest(array['SELECT','INSERT','UPDATE','REFERENCES']) p where has_column_privilege(r,c.oid,a.attnum,p) and not has_table_privilege(r,c.oid,p))
  union all select 'F', p.oid::regprocedure::text, coalesce((select string_agg(r, ',' order by r) from unnest(array['anon','authenticated','service_role']) r where has_function_privilege(r,p.oid,'EXECUTE')),'') from pg_proc p where pronamespace='public'::regnamespace and not exists(select 1 from pg_depend d where d.objid=p.oid and d.deptype='e')
  order by 1,2`;
const snap = async () => (await db.query(SNAP)).rows as Row[];
const diff = (a: Row[], b: Row[]): string[] => {
  const m = new Map(a.map((x) => [`${x.k} ${x.n}`, x.v]));
  const n = new Map(b.map((x) => [`${x.k} ${x.n}`, x.v]));
  return [...new Set([...m.keys(), ...n.keys()])].filter((k) => m.get(k) !== n.get(k));
};
let fails = 0;
let checks = 0;
const ok = (cond: boolean, msg: string) => {
  checks++;
  console.log(`${cond ? 'OK  ' : 'FAIL'} ${msg}`);
  if (!cond) fails++;
};
/** 그 역할로 돌려 본 오류 글자 (없으면 빈 글자) */
const errAs = async (role: string, sql: string, uid = ''): Promise<string> => {
  await db.exec(`reset role; select set_config('request.jwt.claim.sub', '${uid}', false); set role ${role}`);
  try { await db.exec(sql); return ''; } catch (e) { return (e as Error).message; } finally { await db.exec('reset role'); }
};

for (const f of readdirSync(migDir).filter((f) => f.endsWith('.sql') && f < FIX).sort()) await run(f);
const before = await snap();
await run(FIX);
const good = await snap();
ok(diff(before, good).join() === 'T ov_ranking', `처음부터 돌린 DB: ov_ranking 말고는 그대로 (${diff(before, good).slice(0, 5).join(', ')})`);
ok(good.length > 1000, `견준 것 ${good.length}개`);

const UID = '00000000-0000-4000-8000-000000000001';
await db.exec(`insert into auth.users (id, email, raw_user_meta_data) values ('${UID}', 'grants1@sia.local', '{"login_id":"grants1","nickname":"권한시험"}')`);
const open = async () => db.exec(`
  grant all on all tables in schema public to anon, authenticated;
  grant all on all functions in schema public to public, anon, authenticated;
  alter table public.accounts disable row level security;`);
await open();
ok(diff(good, await snap()).length > 500, '시험용으로 모두 열었다');
ok((await errAs('authenticated', `update public.profiles set is_admin = true where id = '${UID}'`, UID)) === '', '열린 DB 에서는 제 is_admin 을 바꿀 수 있다 (맞추기 전)');
await db.exec(`update public.profiles set is_admin = false; create table public.zz_new (a int); create function public.zz_new_f() returns int language sql as 'select 1';`);
await run(FIX);
const fixed = (await snap()).filter((x) => !String(x.n).includes('zz_new'));
ok(diff(good, fixed).length === 0, `열린 DB 를 되돌리면 똑같다 (${diff(good, fixed).slice(0, 5).join(', ')})`);
ok((await errAs('anon', 'select * from public.zz_new; select public.zz_new_f()')) === '', '목록에 없는 새 표 · 함수는 그대로');
await run(FIX);
ok(diff(good, (await snap()).filter((x) => !String(x.n).includes('zz_new'))).length === 0, '두 번 돌려도 같다');

ok(/permission denied/.test(await errAs('authenticated', `update public.profiles set is_admin = true where id = '${UID}'`, UID)), '제 is_admin 을 바꾸지 못한다');
ok(/permission denied/.test(await errAs('anon', 'select login_id from public.profiles')), '로그인 아이디를 읽지 못한다');
ok((await errAs('anon', 'select id, nickname, created_at from public.profiles')) === '', '닉네임은 읽는다');
for (const role of ['anon', 'authenticated'])
  ok(/permission denied/.test(await errAs(role, `select public._grant_sia_coin('${UID}', 'tank', 'x')`, UID)), `${role}: 코인을 주는 내부 함수를 부르지 못한다`);
console.log(`\n${checks - fails}/${checks} 통과`);
process.exit(fails ? 1 : 0);
