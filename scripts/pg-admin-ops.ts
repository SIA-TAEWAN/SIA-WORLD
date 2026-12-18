/**
 * 20261218014428_admin_ops.sql 을 실제 Postgres(PGlite)에서 확인한다 (모든 마이그레이션을 올린 뒤):
 *   - 관리자 권한 주기 · 빼기: 관리자만, 자기 자신 · 없는 사람 · 마지막 관리자, 기록(admin_role_log), 랭킹에서 빠짐
 *   - admin_list_accounts 의 is_admin
 *   - 게임 소식: 관리자만 만들기 · 목록 · 끝내기, 게임 이름 · 파일 이름 · 기간 형식, 보이는 소식(기간 · 게임 · 'all' · 3개)
 *   - grant (anon 거절, 표는 직접 못 읽음)
 *
 *   node --experimental-strip-types scripts/pg-admin-ops.ts <pg 폴더> [마이그레이션 폴더]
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
// admin_reset_password 가 쓰는 auth.users 열 (이 검사의 가짜 auth.users 에는 없다)
await db.exec(`alter table auth.users add column if not exists encrypted_password text, add column if not exists updated_at timestamptz`);

const mk = async (login: string, nick: string): Promise<string> => {
  await db.query('insert into auth.users (email, raw_user_meta_data) values ($1, $2)', [`${login}@sia-world.local`, { nickname: nick }]);
  return one(`select id r from auth.users where email = $1`, [`${login}@sia-world.local`]);
};
const ADM = await mk('admin001', '운영자');
const A = await mk('user0001', '일반이');
const B = await mk('user0002', '다른이');
await db.query(`update public.profiles set is_admin = true where id = $1`, [ADM]);
const isAdm = (u: string) => one(`select is_admin r from public.profiles where id = $1`, [u]);
const NOBODY = '00000000-0000-0000-0000-000000000001';

// ---------- 1. 관리자 권한 ----------
const setAdm = `select public.admin_set_admin($1::uuid, $2::boolean) r`;
ok(/permission denied/.test(await err(null, setAdm, [A, true], 'anon')), 'anon 은 admin_set_admin 못 부름');
ok(/need login/.test(await err(null, setAdm, [A, true])), '로그인 없이 → need login');
ok(/not admin/.test(await err(A, setAdm, [A, true])), '관리자가 아니면 (자기 자신에게도) not admin');
ok(/not admin/.test(await err(A, setAdm, [B, true])), '관리자가 아니면 남에게도 not admin');
ok(/self/.test(await err(ADM, setAdm, [ADM, false])), '자기 자신은 못 바꿈 → self');
ok(/no user/.test(await err(ADM, setAdm, [NOBODY, true])), '없는 사람 → no user');
ok(/no user/.test(await err(ADM, setAdm, [null, true])), 'null → no user');
ok(/bad value/.test(await err(ADM, setAdm, [A, null])), 'p_admin null → bad value');
ok((await isAdm(A)) === false && (await one(`select count(*)::int r from public.admin_role_log`)) === 0, '거절된 것은 아무것도 안 바꿈');

const r1 = await as(ADM, setAdm, [A, true]);
ok(r1?.ok === true && r1?.is_admin === true && (await isAdm(A)) === true, 'A 에게 관리자 권한 → { ok, is_admin: true }');
const log1 = (await db.query(`select user_id, is_admin, changed_by from public.admin_role_log`)).rows as Row[];
ok(log1.length === 1 && log1[0].user_id === A && log1[0].is_admin === true && log1[0].changed_by === ADM, '기록: 누가 누구를 (admin_role_log)');
const r1b = await as(ADM, setAdm, [A, true]);
ok(r1b?.ok === true && (await one(`select count(*)::int r from public.admin_role_log`)) === 1, '같은 값으로 다시 → ok, 기록은 늘지 않음');
// 새 관리자는 기존 is_admin 효과를 그대로: 랭킹 프로필(rank_profiles)에서 빠진다
ok((await one(`select count(*)::int r from public.rank_profiles where id = $1`, [A])) === 0, '관리자가 된 A 는 rank_profiles 에서 빠짐');
// A 는 운영자 페이지에서 권한을 받은 관리자 (주인 아님): 주인의 권한을 빼거나 남에게 권한을 줄 수 없다
const me = (u: string | null) => as(u, `select public.admin_me() r`);
const mA = await me(A), mADM = await me(ADM), mB = await me(B);
ok(mADM.is_admin === true && mADM.owner === true, 'admin_me: SQL 로 직접 준 ADM 은 주인');
ok(mA.is_admin === true && mA.owner === false, 'admin_me: 권한을 받은 A 는 관리자지만 주인 아님');
ok(mB.is_admin === false && mB.owner === false, 'admin_me: 보통 사람은 둘 다 false');
ok(/need login/.test(await err(null, `select public.admin_me() r`)) && /permission denied/.test(await err(null, `select public.admin_me() r`, [], 'anon')), 'admin_me: 로그인 필요, anon 거절');
ok(/not owner/.test(await err(A, setAdm, [ADM, false])), '주인 아닌 관리자 A 가 주인 권한 빼기 → not owner');
ok(/not owner/.test(await err(A, setAdm, [B, true])), '주인 아닌 관리자 A 가 권한 주기 → not owner');
ok((await isAdm(ADM)) === true && (await isAdm(B)) === false, '거절돼 아무것도 안 바뀜');
// 비밀번호 초기화: 관리자 대상은 주인만, 보통 사람은 관리자 누구나
const reset = `select public.admin_reset_password($1::uuid) r`;
ok(/not owner/.test(await err(A, reset, [ADM])), '주인 아닌 관리자 A 가 주인 비밀번호 초기화 → not owner');
ok((await as(A, reset, [B])) === 'user0002', 'A 도 보통 사람(B) 비밀번호는 초기화 (아이디를 돌려줌)');
ok((await as(ADM, reset, [A])) === 'user0001', '주인은 관리자(A) 비밀번호도 초기화');
ok(/not admin/.test(await err(B, reset, [A])), '보통 사람은 초기화 못 함');
// 주인이 A 의 권한을 뺐다가 다시 준다
const r2 = await as(ADM, setAdm, [A, false]);
ok(r2?.is_admin === false && (await isAdm(A)) === false, '주인이 A 의 권한을 뺌');
ok(/not admin/.test(await err(A, setAdm, [ADM, false])), '권한이 빠진 A 는 더 못 바꿈');
ok(/self/.test(await err(ADM, setAdm, [ADM, false])), '주인은 자기 자신을 못 빼 (관리자는 늘 남는다)');
await as(ADM, setAdm, [A, true]);
ok((await isAdm(A)) === true && (await me(A)).owner === false, '다시 받은 A 도 주인 아님');
ok((await one(`select count(*)::int r from public.admin_role_log`)) === 3, '기록 3줄 (주기 · 빼기 · 다시 주기)');
ok((await one(`select has_function_privilege('authenticated', 'public._is_root_admin(uuid)', 'execute') r`)) === false, '_is_root_admin 은 클라이언트가 못 부름');
ok(/permission denied/.test(await err(A, `select count(*) r from public.admin_role_log`)), 'admin_role_log 는 직접 못 읽음');
ok(/permission denied/.test(await err(A, `update public.profiles set is_admin = true where id = '${B}' returning 1 r`)), '클라이언트가 profiles.is_admin 을 직접 못 바꿈');

// ---------- 2. 계정 목록 ----------
const list = (await db.exec(`reset role; select set_config('request.jwt.claim.sub', '${ADM}', false); set role authenticated;`),
  (await db.query(`select * from public.admin_list_accounts()`)).rows as Row[]);
await db.exec('reset role');
ok(list.length === 3 && list.every((x) => typeof x.is_admin === 'boolean'), 'admin_list_accounts 가 is_admin 을 돌려줌');
ok(list.find((x) => x.id === A)?.is_admin === true && list.find((x) => x.id === B)?.is_admin === false, 'is_admin 값이 맞음');
ok(/not admin/.test(await err(B, `select count(*) r from public.admin_list_accounts()`)), 'admin_list_accounts 는 관리자만');

// ---------- 3. 게임 소식 ----------
const create = `select public.admin_game_news_create($1, $2, $3::timestamptz, $4::timestamptz, $5) r`;
const inDays = (d: number) => new Date(Date.now() + d * 86400_000).toISOString();
ok(/permission denied/.test(await err(null, create, ['lobby', 'a.png', null, inDays(1), ''], 'anon')), 'anon 은 소식 못 만듦');
ok(/not admin/.test(await err(B, create, ['lobby', 'a.png', null, inDays(1), ''])), '관리자가 아니면 not admin');
ok(/not admin/.test(await err(B, `select public.admin_game_news_list() r`)), '관리자 목록도 관리자만');
ok(/not admin/.test(await err(B, `select public.admin_game_news_end(gen_random_uuid()) r`)), '끝내기도 관리자만');
for (const g of ['', 'Tank', 'tank game', 'a'.repeat(25), 'tank;drop', null]) ok(/bad game/.test(await err(ADM, create, [g, 'a.png', null, inDays(1), ''])), `게임 ${JSON.stringify(g)} → bad game`);
ok(!(await err(ADM, create, ['lobby', '0b7c9e2a-1f3d-4c5e-9a8b-7c6d5e4f3a2b.jpg', null, inDays(1), ''])), '운영자 페이지 파일 이름 <uuid>.jpg 는 통과');
await db.query(`delete from public.game_news`);
for (const p of ['', 'a.gif', 'A.png', 'dir/a.png', '../a.png', 'a.png.exe', 'a .png', null]) ok(/bad path/.test(await err(ADM, create, ['lobby', p, null, inDays(1), ''])), `파일 ${JSON.stringify(p)} → bad path`);
ok(/bad time/.test(await err(ADM, create, ['lobby', 'a.png', null, null, ''])), '끝 없음 → bad time');
ok(/bad time/.test(await err(ADM, create, ['lobby', 'a.png', inDays(2), inDays(1), ''])), '끝 < 시작 → bad time');
ok(/bad time/.test(await err(ADM, create, ['lobby', 'a.png', inDays(-3), inDays(-1), ''])), '이미 끝난 기간 → bad time');
ok(/bad time/.test(await err(ADM, create, ['lobby', 'a.png', null, inDays(61), ''])), '60일 넘게 → bad time');
ok((await one(`select count(*)::int r from public.game_news`)) === 0, '거절된 것은 안 만듦');

ok(/bad memo/.test(await err(ADM, create, ['lobby', 'a.png', null, inDays(1), 'x'.repeat(61)])), '메모 61자 → bad memo');
const n1 = await as(ADM, create, ['lobby', 'lobby-1.png', null, inDays(60), '  로비   공지 ' + 'x'.repeat(54)]);
ok(typeof n1?.id === 'string', '로비 소식 → { id }');
ok((await one(`select char_length(memo)::int r from public.game_news where id = $1`, [n1.id])) === 60, '메모는 공백을 정리해 넣음 (60자)');
const n2 = await as(ADM, create, ['all', 'all-1.webp', inDays(-1), inDays(5), '']);
const n3 = await as(ADM, create, ['tank', 'tank-1.jpg', null, inDays(5), '']);
const n4 = await as(ADM, create, ['tank', 'tank-2.jpg', inDays(1), inDays(5), '곧 시작']);
await db.query(`update public.game_news set created_at = created_at + make_interval(secs => $2) where id = $1`, [n2.id, 1]);
await db.query(`update public.game_news set created_at = created_at + make_interval(secs => $2) where id = $1`, [n3.id, 2]);

const see = (u: string, g: string | null) => as(u, `select public.game_news_list($1) r`, [g]);
ok(/permission denied/.test(await err(null, `select public.game_news_list('lobby') r`, [], 'anon')), 'anon 은 game_news_list 못 부름');
ok(/permission denied/.test(await err(B, `select count(*) r from public.game_news`)), 'game_news 는 직접 못 읽음');
const lobby = await see(B, 'lobby');
ok(lobby.length === 2 && lobby[0].id === n1.id && lobby[1].id === n2.id && lobby[1].path === 'all-1.webp', "로비: 'lobby' 전용이 'all' 보다 먼저 [{ id, path }]");
ok(Object.keys(lobby[0]).sort().join() === 'id,path', '보통 사람에게는 id · path 만');
const tank = await see(B, 'tank');
ok(tank.length === 2 && tank[0].id === n3.id && tank[1].id === n2.id, "탱크: 'tank' + 'all', 시작 전(n4)은 안 보임");
ok((await see(B, 'pang')).length === 1, "다른 게임: 'all' 만");
ok((await see(B, 'Bad Game')).length === 0 && (await see(B, null)).length === 0, '형식이 틀린 이름 → 빈 목록');
for (let i = 0; i < 3; i++) await as(ADM, create, ['tank', `more-${i}.png`, null, inDays(2), '']);
const tank5 = await see(B, 'tank');
ok(tank5.length === 5 && tank5[4].id === n2.id && tank5.slice(0, 4).every((x: Row) => x.id !== n2.id), "탱크 전용 4개 (최신순) 다음에 'all' — 자르기는 화면이 한다");
for (let i = 0; i < 25; i++) await db.query(`insert into public.game_news (game, path, starts_at, ends_at) values ('pang', $1, now() - interval '1 minute', now() + interval '1 day')`, [`p-${i}.png`]);
ok((await see(B, 'pang')).length === 20, '최대 20개');
await db.query(`delete from public.game_news where game = 'pang'`);

const alist = await as(ADM, `select public.admin_game_news_list() r`);
ok(alist.length === 7 && alist.some((x: Row) => x.id === n4.id && x.memo === '곧 시작'), '관리자 목록: 끝나지 않은 것 모두 (시작 전 포함)');
ok(['id', 'game', 'path', 'memo', 'starts_at', 'ends_at', 'created_at'].every((k) => k in alist[0]), '관리자 목록 항목 모양');

const e1 = await as(ADM, `select public.admin_game_news_end($1::uuid) r`, [n2.id]);
ok(e1?.ok === true && !(await see(B, 'lobby')).some((x: Row) => x.id === n2.id), '끝내면 바로 안 보임');
ok(!(await as(ADM, `select public.admin_game_news_list() r`)).some((x: Row) => x.id === n2.id), '끝낸 것은 관리자 목록에서도 빠짐');
const e2 = await as(ADM, `select public.admin_game_news_end($1::uuid) r`, [n4.id]);
ok(e2?.ok === true && (await one(`select (ends_at > starts_at) r from public.game_news where id = $1`, [n4.id])) === true, '시작 전 소식도 끝낼 수 있음 (끝 > 시작 유지)');
ok((await as(ADM, `select public.admin_game_news_end($1::uuid) r`, [n2.id]))?.ok === true, '이미 끝난 것을 다시 끝내도 ok');
ok(/no news/.test(await err(ADM, `select public.admin_game_news_end($1::uuid) r`, [NOBODY])), '없는 소식 → no news');

// ---------- 4. 함수 권한 한눈에 ----------
for (const f of ['admin_set_admin(uuid,boolean)', 'admin_list_accounts()', 'admin_game_news_create(text,text,timestamptz,timestamptz,text)',
  'admin_game_news_list()', 'admin_game_news_end(uuid)', 'game_news_list(text)', '_is_admin_me()', 'admin_me()', 'admin_reset_password(uuid)']) {
  const anon = await one(`select has_function_privilege('anon', 'public.${f}', 'execute') r`);
  const auth = await one(`select has_function_privilege('authenticated', 'public.${f}', 'execute') r`);
  ok(anon === false && auth === true, `${f}: anon 거절 · authenticated 허용`);
}
ok((await as(B, `select public._is_admin_me() r`)) === false && (await as(ADM, `select public._is_admin_me() r`)) === true, '_is_admin_me 는 나 자신만');

console.log(`\n${checks - fails}/${checks} 통과`);
process.exit(fails ? 1 : 0);
