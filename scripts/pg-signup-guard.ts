/**
 * 20261217061216_signup_guard.sql 을 실제 Postgres(PGlite)에서 확인한다 (모든 마이그레이션을 올린 뒤):
 *   - 권한 (훅 · 내부 함수 · 표 · 관리자 함수)
 *   - 같은 IP 3계정까지, 다른 IP 는 따로, 24시간 지나면 다시
 *   - 실패한 가입(profiles 안 생김)은 60초만 세고, 같은 아이디 다시 시도는 세지 않음
 *   - 전체 1시간 · 24시간 제한, 관리자가 바꾸기
 *   - @sia-world.local 이 아닌 이메일 거절, IP 를 못 읽으면 전체 제한만, 검사가 고장 나면 통과
 *
 *   node --experimental-strip-types scripts/pg-signup-guard.ts <pg 폴더> [마이그레이션 폴더]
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
  create role supabase_auth_admin nologin;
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
let fails = 0;
let checks = 0;
const ok = (cond: boolean, msg: string) => {
  checks++;
  console.log(`${cond ? 'OK  ' : 'FAIL'} ${msg}`);
  if (!cond) fails++;
};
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

/** Auth 가 하는 대로: 훅을 supabase_auth_admin 으로 부른다 → '' (통과) | 거절 이유 */
async function hook(login: string, ip: string | null, email = `${login}@sia-world.local`): Promise<string> {
  const event = { metadata: { name: 'before-user-created', ip_address: ip }, user: { email } };
  const r = await as(null, 'select public.hook_before_user_created($1::jsonb) r', [JSON.stringify(event)], 'supabase_auth_admin');
  return r?.error?.message ?? '';
}
/** 가입 한 번: 훅이 통과시키면 auth.users 에 넣는다 (트리거가 profiles 를 만든다) */
async function signUp(login: string, ip: string | null): Promise<string> {
  const why = await hook(login, ip);
  if (why) return why;
  await db.query('insert into auth.users (email, raw_user_meta_data) values ($1, $2)', [`${login}@sia-world.local`, { nickname: login.slice(0, 8) }]);
  return '';
}
/** 지금까지의 가입을 n 시간 전 일로 만든다 */
const age = (hours: number) => db.exec(`
  update public.signup_log set at = at - interval '${hours} hours';
  update public.profiles set created_at = created_at - interval '${hours} hours';`);

// 시작: 마이그레이션이 만든 계정은 없어야 전체 제한을 처음부터 셀 수 있다
await age(48);

// ---------- 1. 권한 ----------
const ev = JSON.stringify({ metadata: { ip_address: '1.1.1.1' }, user: { email: 'perm1@sia-world.local' } });
ok(/permission denied/.test(await err(null, 'select public.hook_before_user_created($1::jsonb) r', [ev], 'anon')), 'anon 은 훅을 못 부름');
ok(/permission denied/.test(await err(null, 'select public.hook_before_user_created($1::jsonb) r', [ev])), 'authenticated 는 훅을 못 부름');
ok(/permission denied/.test(await err(null, `select public._signup_check('perm1@sia-world.local', '1.1.1.1') r`)), 'authenticated 는 _signup_check 못 부름');
ok(/permission denied/.test(await err(null, 'select count(*) r from public.signup_log')), 'signup_log 는 못 읽음');
ok(/permission denied/.test(await err(null, 'select count(*) r from public.signup_log', [], 'anon')), 'anon 도 signup_log 못 읽음');
ok((await one('select count(*)::int r from public.signup_log')) === 0, '거절된 호출은 기록을 남기지 않음');

// ---------- 2. 같은 IP 3계정 ----------
ok((await signUp('ipa1', '10.0.0.1')) === '', '같은 IP 1번째 가입');
ok((await signUp('ipa2', '10.0.0.1')) === '', '같은 IP 2번째 가입');
ok((await signUp('ipa3', '10.0.0.1')) === '', '같은 IP 3번째 가입');
ok((await signUp('ipa4', '10.0.0.1')) === 'signup_ip_limit', '같은 IP 4번째 → signup_ip_limit');
ok((await one(`select count(*)::int r from public.profiles where login_id = 'ipa4'`)) === 0, '거절된 가입은 계정이 없음');
ok((await signUp('ipb1', '10.0.0.2')) === '', '다른 IP 는 가입됨');
ok((await one(`select count(*)::int r from public.signup_log where ip_hash ~ '^[0-9a-f]{64}$'`)) === 4, 'IP 는 해시로만 적힘');
ok((await one(`select count(*)::int r from public.signup_log where ip_hash like '%10.0.0%'`)) === 0, '원래 IP 글자는 없음');
await age(25);
ok((await signUp('ipa5', '10.0.0.1')) === '', '24시간 지나면 같은 IP 다시 가입됨');
await age(48);

// IPv6 은 /64 로 묶고, IPv4 를 감싼 IPv6 은 IPv4 로 본다
ok((await signUp('six1', '2001:db8:1:2::1')) === '', 'IPv6 1');
ok((await signUp('six2', '2001:db8:1:2:aaaa::2')) === '', 'IPv6 2 (같은 /64)');
ok((await signUp('six3', '2001:db8:1:2:bbbb::3')) === '', 'IPv6 3 (같은 /64)');
ok((await signUp('six4', '2001:db8:1:2:cccc::4')) === 'signup_ip_limit', 'IPv6 같은 /64 4번째 → 거절');
ok((await signUp('six5', '2001:db8:1:3::1')) === '', 'IPv6 다른 /64 는 가입됨');
await age(48);
ok((await one(`select public._signup_ip_hash('::ffff:10.9.9.9') = public._signup_ip_hash('10.9.9.9') r`)) === true, '::ffff:IPv4 = IPv4');
ok((await one(`select public._signup_ip_hash('::ffff:10.9.9.9') <> public._signup_ip_hash('::ffff:10.9.9.8') r`)) === true, '::ffff:IPv4 끼리 서로 다름');

// ---------- 3. 실패한 가입 · 다시 시도 ----------
// 훅만 지나가고 계정은 안 생긴 요청 3개 (닉네임 겹침 같은 실패)
ok((await hook('fail1', '10.0.1.1')) === '' && (await hook('fail2', '10.0.1.1')) === '' && (await hook('fail3', '10.0.1.1')) === '', '실패한 요청 3개 통과');
ok((await hook('fail4', '10.0.1.1')) === 'signup_ip_limit', '방금 실패한 요청도 60초 동안은 셈 (동시에 여러 개 막기)');
ok((await hook('fail1', '10.0.1.1')) === '', '같은 아이디 다시 시도는 세지 않음');
await db.exec(`update public.signup_log set at = at - interval '2 minutes'`);
ok((await signUp('fail4', '10.0.1.1')) === '', '60초 지나면 실패한 요청은 세지 않음');
// 이미 있는 아이디로 온 요청은 새 가입으로 세지 않는다 (계정이 요청보다 먼저 생김)
await age(48);
ok((await hook('ipa1', '10.0.2.1')) === '' && (await hook('ipa2', '10.0.2.1')) === '' && (await hook('ipa3', '10.0.2.1')) === '', '있는 아이디로 온 요청 3개');
await db.exec(`update public.signup_log set at = at - interval '2 minutes' where at > now() - interval '1 hour'`);
ok((await signUp('late1', '10.0.2.1')) === '', '있는 아이디 요청은 가입 수에 안 들어감');
await age(48);

// ---------- 4. 전체 제한 ----------
// 한꺼번에 온 요청: 훅만 먼저 지나가고 계정은 아직 없어도 서로를 센다
let burst = '';
for (let i = 1; i <= 5; i++) burst += await hook(`burst${i}`, `10.8.0.${i}`);
ok(burst === '', '한꺼번에 온 요청 5개 통과 (IP 모두 다름)');
ok((await hook('burst6', '10.8.0.6')) === 'signup_hour_limit', '계정이 생기기 전이어도 6번째 → signup_hour_limit');
ok((await hook('burst7', 'not-an-ip')) === 'signup_hour_limit', 'IP 를 못 읽는 요청도 마찬가지');
await age(48);
// 다른 IP 에서 먼저 실패한 요청에 남의 가입이 붙지 않는다
await hook('moved1', '10.8.1.1');
await db.exec(`update public.signup_log set at = at - interval '2 minutes' where login_id = 'moved1'`);
await signUp('moved1', '10.8.1.2');
ok((await signUp('movea', '10.8.1.1')) === '' && (await signUp('moveb', '10.8.1.1')) === '' && (await signUp('movec', '10.8.1.1')) === '', '실패했던 IP 는 남의 가입을 떠안지 않음 (3계정 그대로)');
await age(48);
await db.exec(`update public.app_settings set value = '1e30'::jsonb where key = 'signup_ip_day'`);
ok((await one(`select public._signup_limit('signup_ip_day', 3) r`)) === 100000, '너무 큰 값은 잘라서 읽음 (예외로 제한이 꺼지지 않음)');
await db.exec(`update public.app_settings set value = '3'::jsonb where key = 'signup_ip_day'`);
for (let i = 1; i <= 5; i++) ok((await signUp(`hour${i}`, `10.1.0.${i}`)) === '', `1시간 안 ${i}번째 (IP 모두 다름)`);
ok((await signUp('hour6', '10.1.0.6')) === 'signup_hour_limit', '1시간 6번째 → signup_hour_limit');
ok((await signUp('hour6', null)) === 'signup_hour_limit', 'IP 를 몰라도 전체 제한은 걸림');
await age(2);
ok((await signUp('hour6', '10.1.0.6')) === '', '1시간 지나면 다시 가입됨');
for (let k = 0; k < 3; k++) {
  await age(2);
  for (let i = 1; i <= (k < 2 ? 5 : 4); i++) await signUp(`day${k}x${i}`, `10.2.${k}.${i}`);
}
ok((await one(`select count(*)::int r from public.profiles where created_at > now() - interval '24 hours'`)) === 20, '24시간 안 20계정');
await age(2);
ok((await signUp('day21', '10.3.0.1')) === 'signup_day_limit', '24시간 21번째 → signup_day_limit');
await age(48);

// ---------- 5. 이상한 값 ----------
ok((await hook('gmail1', '10.4.0.1', 'gmail1@gmail.com')) === 'signup_bad_email', '다른 이메일 → signup_bad_email');
ok((await hook('ab', '10.4.0.1')) === 'signup_bad_email', '아이디 규칙에 안 맞는 이메일 → 거절');
ok((await hook('', '10.4.0.1', '')) === 'signup_bad_email', '빈 이메일 → 거절');
ok((await signUp('noip1', null)) === '' && (await signUp('noip2', '')) === '' && (await signUp('noip3', 'not-an-ip')) === '' && (await signUp('noip4', 'not-an-ip')) === '', 'IP 를 못 읽으면 IP 제한 없이 통과');
ok((await one(`select count(*)::int r from public.signup_log where login_id like 'noip%' and ip_hash is null`)) === 4, '못 읽은 IP 는 null');
const badEvent = await as(null, `select public.hook_before_user_created('{}'::jsonb) r`, [], 'supabase_auth_admin');
ok(badEvent?.error?.message === 'signup_bad_email', '빈 event → 거절');
await age(48);
// 검사가 고장 나면 가입을 막지 않는다
await db.exec('alter table public.signup_log rename to signup_log_x');
ok((await hook('broke1', '10.5.0.1')) === '', '검사가 고장 나면 통과 (가입 전체가 막히지 않게)');
await db.exec('alter table public.signup_log_x rename to signup_log');

// ---------- 6. 관리자 ----------
const user = await one(`select id r from public.profiles where login_id = 'ipa1'`);
const adm = await one(`select id r from public.profiles where login_id = 'ipa2'`);
await db.query('update public.profiles set is_admin = true where id = $1', [adm]);
ok(/not admin/.test(await err(user, 'select public.admin_signup_guard() r')), '관리자가 아니면 admin_signup_guard 거절');
ok(/not admin/.test(await err(user, 'select public.set_signup_limits(1, 1, 1) r')), '관리자가 아니면 set_signup_limits 거절');
ok(/permission denied/.test(await err(null, 'select public.admin_signup_guard() r', [], 'anon')), 'anon 은 admin_signup_guard 못 부름');
const st = await as(adm, 'select public.admin_signup_guard() r');
ok(st.ipDay === 3 && st.hour === 5 && st.day === 20, `처음 값 3 · 5 · 20 (${JSON.stringify(st)})`);
ok(/bad value/.test(await err(adm, 'select public.set_signup_limits(-1, 5, 20) r')), '음수 거절');
const st2 = await as(adm, 'select public.set_signup_limits(1, 2, 20) r');
ok(st2.ipDay === 1 && st2.hour === 2, '관리자가 제한을 바꿈');
ok((await signUp('lim1', '10.6.0.1')) === '', '바꾼 뒤 1번째');
ok((await signUp('lim2', '10.6.0.1')) === 'signup_ip_limit', 'IP 1계정으로 줄이면 2번째 거절');
ok((await signUp('lim2', '10.6.0.2')) === '', '다른 IP 2번째');
ok((await signUp('lim3', '10.6.0.3')) === 'signup_hour_limit', '1시간 2계정으로 줄이면 3번째 거절');
await as(adm, 'select public.set_signup_limits(3, 0, 20) r');
await age(48);
ok((await signUp('lim4', '10.6.0.4')) === 'signup_hour_limit', '0 = 가입 닫기');

// ---------- 7. 오래된 기록 지우기 ----------
await as(adm, 'select public.set_signup_limits(3, 5, 20) r');
await age(100);
await signUp('clean1', '10.7.0.1');
ok((await one('select count(*)::int r from public.signup_log')) === 1, '3일 지난 기록은 지워짐');

console.log(`\n${checks - fails}/${checks} 통과`);
if (fails) process.exit(1);
