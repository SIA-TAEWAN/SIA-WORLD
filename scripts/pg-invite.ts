/**
 * 20261218004232_invite_event.sql 을 실제 Postgres(PGlite)에서 확인한다 (모든 마이그레이션을 올린 뒤):
 *   - 권한 (표는 직접 못 읽음 · 내부 함수 · 로그인)
 *   - 초대 코드 · 가입 직후에만 적을 수 있음 · 자기 자신 · 한 번만 · 5명 한도
 *   - 코인은 초대받은 계정의 새 계정 잠금(가입 3일 + 10판)이 풀릴 때 두 사람에게 (50 · 100), 두 번 주지 않음
 *   - 알림은 한 번만 · 초대받은 캐릭터가 지워져도 한도는 다시 생기지 않음
 *
 *   node --experimental-strip-types scripts/pg-invite.ts <pg 폴더> [마이그레이션 폴더]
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

let seqN = 0;
/** 가입 (daysAgo 일 전에 만든 계정으로) */
const mk = async (nick: string, daysAgo = 0): Promise<string> => {
  const login = `inv${String(++seqN).padStart(4, '0')}`;
  await db.query('insert into auth.users (email, raw_user_meta_data) values ($1, $2)', [`${login}@sia-world.local`, { nickname: nick }]);
  const id = await one(`select id r from auth.users where email = $1`, [`${login}@sia-world.local`]);
  if (daysAgo) await db.query(`update public.profiles set created_at = now() - make_interval(days => $2::int) where id = $1`, [id, daysAgo]);
  return id;
};
/** 서버가 확인한 판 n 개 (play_marks) */
const plays = async (u: string, n: number) => {
  for (let i = 0; i < n; i++) await db.query(`insert into public.play_marks (user_id, game, ref) values ($1, 'race', $2) on conflict do nothing`, [u, `inv-${u}-${i}`]);
};
/** 새 계정 잠금을 푼다: 가입 4일 전 + 10판 */
const unlock = async (u: string) => {
  await db.query(`update public.profiles set created_at = now() - interval '4 days' where id = $1`, [u]);
  await plays(u, 10);
};
const coins = (u: string) => one(`select coalesce((select sia_coins from public.wallets where user_id = $1), 0)::int r`, [u]);
const status = (u: string) => as(u, `select public.invite_status() r`);
const accept = (u: string, code: unknown) => as(u, `select public.invite_accept($1) r`, [code]);
const acceptErr = (u: string | null, code: unknown, role = 'authenticated') => err(u, `select public.invite_accept($1) r`, [code], role);

const A = await mk('초대왕', 30); // 오래된 계정
const sA = await status(A);
ok(/^[a-z0-9]{10}$/.test(sA.code) && sA.max === 5 && sA.inviterCoins === 50 && sA.inviteeCoins === 100, `초대 코드 · 값 ${JSON.stringify(sA)}`);
ok(sA.paid === 0 && sA.left === 5 && sA.waiting.length === 0 && sA.mine === null && sA.notices.length === 0, '처음: 0명');
ok((await status(A)).code === sA.code, '코드는 바뀌지 않음');

// ---------- 권한 ----------
ok(/permission denied/.test(await err(null, `select public.invite_status() r`, [], 'anon')), 'anon 은 invite_status 못 부름');
ok(/permission denied/.test(await acceptErr(null, sA.code, 'anon')), 'anon 은 invite_accept 못 부름');
ok(/permission denied/.test(await err(A, `select count(*) r from public.invites`)), 'invites 표는 직접 못 읽음');
ok(/permission denied/.test(await err(A, `select count(*) r from public.invite_codes`)), 'invite_codes 표는 직접 못 읽음');
ok(/permission denied/.test(await err(A, `select public._invite_settle($1) r`, [A])), '내부 함수 _invite_settle 거절');
ok(/permission denied/.test(await err(A, `select public._invite_code($1) r`, [A])), '내부 함수 _invite_code 거절');

// ---------- 적기 ----------
const B = await mk('새친구');
for (const bad of [null, '', 'ABCDEFGHIJ', 'short', "x' or 1=1 --", 'zzzzzzzzzz']) ok(/bad invite/.test(await acceptErr(B, bad)), `코드 ${JSON.stringify(bad)} → bad invite`);
const selfU = await mk('혼자서');
ok(/bad invite/.test(await acceptErr(selfU, (await status(selfU)).code)), '자기 코드 → bad invite');
const old = await mk('오래된이', 2);
ok(/invite late/.test(await acceptErr(old, sA.code)), '가입한 지 하루가 지난 계정 → invite late');
const adm = await mk('운영자');
await db.query(`update public.profiles set is_admin = true where id = $1`, [adm]);
ok(/invite late/.test(await acceptErr(adm, sA.code)), '관리자 → invite late');
const reset = await mk('다시만듦');
await db.query(`insert into public.character_resets (user_id) values ($1)`, [reset]);
ok(/invite late/.test(await acceptErr(reset, sA.code)), '캐릭터를 지우고 다시 만든 계정 → invite late');

const r1 = await accept(B, sA.code);
ok(r1.ok === true && r1.again === false && r1.nick === '초대왕', `적힘 ${JSON.stringify(r1)}`);
const r2 = await accept(B, sA.code);
ok(r2.again === true && (await one(`select count(*)::int r from public.invites`)) === 1, '다시 불러도 한 줄');
const C = await mk('다른초대', 30);
const sC = await status(C);
ok((await accept(B, sC.code)).nick === '초대왕', '다른 사람 코드로 바꿀 수 없음');

// ---------- 잠금이 풀릴 때까지는 주지 않음 ----------
let a = await status(A);
ok(a.waiting.length === 1 && a.waiting[0] === '새친구' && a.paid === 0 && a.left === 4, `기다리는 중 ${JSON.stringify(a.waiting)}`);
let b = await status(B);
ok(b.mine?.from === '초대왕' && b.mine.paid === false && b.mine.lock?.needPlays === 10, `초대받은 쪽: 잠김 ${JSON.stringify(b.mine)}`);
ok((await coins(A)) === 0 && (await coins(B)) === 0, '가입만으로는 코인 없음');
await plays(B, 10);
await status(B);
ok((await coins(B)) === 0, '10판만 채워도 (3일 전) 아직 없음');

// ---------- 잠금이 풀리면 두 사람에게 ----------
await unlock(B);
b = await status(B); // 초대받은 쪽이 먼저 로비에 와도 둘 다 받는다
ok((await coins(B)) === 100 && (await coins(A)) === 50, `풀리면 100 · 50 (지금 ${await coins(B)} · ${await coins(A)})`);
ok(b.siaCoins === 100 && b.mine.paid === true && b.notices.length === 1 && b.notices[0].kind === 'invitee' && b.notices[0].coins === 100 && b.notices[0].nick === '초대왕', `초대받은 쪽 알림 ${JSON.stringify(b.notices)}`);
ok((await status(B)).notices.length === 0, '알림은 한 번만');
a = await status(A);
ok(a.paid === 1 && a.waiting.length === 0 && a.left === 4 && a.notices.length === 1 && a.notices[0].kind === 'inviter' && a.notices[0].coins === 50 && a.notices[0].nick === '새친구', `초대한 쪽 알림 ${JSON.stringify(a.notices)}`);
await status(A); await status(B);
ok((await coins(B)) === 100 && (await coins(A)) === 50, '다시 불러도 두 번 주지 않음');
ok((await one(`select count(*)::int r from public.sia_coin_logs`)) === 0, 'sia_coin_logs 에는 쓰지 않음');

// ---------- 5명 한도 ----------
const more: string[] = [];
for (let i = 0; i < 4; i++) { const u = await mk(`친구${i}`); more.push(u); ok((await accept(u, sA.code)).ok === true, `${i + 2}번째 친구 적힘`); }
const sixth = await mk('여섯째');
ok(/invite full/.test(await acceptErr(sixth, sA.code)), '여섯 번째 → invite full');
ok((await status(A)).left === 0, '남은 자리 0');
for (const u of more) await unlock(u);
a = await status(A); // 초대한 쪽이 와도 모두 받는다
ok(a.paid === 5 && a.notices.length === 4 && (await coins(A)) === 250, `5명 = 250개 (지금 ${await coins(A)})`);
for (const u of more) ok((await coins(u)) === 100, '친구도 100개');
ok(/invite full/.test(await acceptErr(sixth, sA.code)), '다 받은 뒤에도 여섯 번째는 안 됨');

// 초대받은 캐릭터가 지워져도 한도는 다시 생기지 않는다
await db.query(`delete from public.profiles where id = $1`, [more[0]]);
a = await status(A);
ok(a.paid === 5 && a.left === 0, '초대받은 캐릭터가 지워져도 한도 그대로');
ok(/invite full/.test(await acceptErr(sixth, sA.code)), '그래도 여섯 번째는 안 됨');
ok((await accept(sixth, sC.code)).nick === '다른초대', '다른 사람의 링크로는 초대받을 수 있음');

// 기다리는 중에 초대받은 캐릭터가 지워지면 자리가 돌아온다
await db.query(`delete from public.profiles where id = $1`, [sixth]);
ok((await status(C)).left === 5, '받기 전에 지워진 초대는 자리로 돌아옴');
ok((await coins(C)) === 0, '받은 것 없음');

// ---------- 초대한 사람도 아직 잠긴 새 계정이면 둘 다 기다린다 ----------
const N1 = await mk('새초대');   // 방금 가입 (잠김)
const N2 = await mk('새손님');
await accept(N2, (await status(N1)).code);
await unlock(N2);
await status(N2); await status(N1);
ok((await coins(N1)) === 0 && (await coins(N2)) === 0, '초대한 쪽이 잠겨 있으면 아직 없음');
await unlock(N1);
await status(N2);
ok((await coins(N1)) === 50 && (await coins(N2)) === 100, '초대한 쪽도 풀리면 50 · 100');

console.log(`\n${checks - fails}/${checks} 통과`);
process.exit(fails ? 1 : 0);
