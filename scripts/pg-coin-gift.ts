/**
 * 20261217082758_admin_coin_gift.sql 을 실제 Postgres(PGlite)에서 확인한다 (모든 마이그레이션을 올린 뒤):
 *   - 권한 (관리자만 보내기 · 기록 보기, 표는 직접 못 읽음)
 *   - 한 사람에게 / 관리자를 뺀 모두에게, 1~1,000개, 지갑에 들어감, sia_coin_logs 에는 안 씀
 *   - 받은 사람 알림은 한 번만
 *
 *   node --experimental-strip-types scripts/pg-coin-gift.ts <pg 폴더> [마이그레이션 폴더]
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


const mk = async (login: string, nick: string): Promise<string> => {
  await db.query('insert into auth.users (email, raw_user_meta_data) values ($1, $2)', [`${login}@sia-world.local`, { nickname: nick }]);
  return one(`select id r from auth.users where email = $1`, [`${login}@sia-world.local`]);
};
const ADM = await mk('admin001', '운영자');
const A = await mk('user0001', '받는이');
const B = await mk('user0002', '다른이');
await db.query(`update public.profiles set is_admin = true where id = $1`, [ADM]);
const coins = (u: string) => one(`select coalesce((select sia_coins from public.wallets where user_id = $1), 0)::int r`, [u]);
const send = `select public.admin_send_coins($1::uuid, $2::int, $3, gen_random_uuid()) r`;
const sendB = `select public.admin_send_coins($1::uuid, $2::int, $3, $4::uuid) r`;

ok(/permission denied/.test(await err(null, send, [A, 10, ''], 'anon')), 'anon 은 보내지 못함');
ok(/not admin/.test(await err(A, send, [A, 10, ''])), '관리자가 아니면 not admin');
ok(/not admin/.test(await err(A, `select public.admin_coin_gifts(5) r`)), '기록 보기도 관리자만');
ok(/permission denied/.test(await err(A, `select count(*) r from public.coin_gifts`)), '표는 직접 못 읽음');
for (const n of [0, -5, 1001, null]) ok(/bad coins/.test(await err(ADM, send, [A, n, ''])), `개수 ${n} → bad coins`);
ok(/no user/.test(await err(ADM, send, ['00000000-0000-0000-0000-000000000001', 10, ''])), '없는 계정 → no user');
ok((await coins(A)) === 0 && (await one(`select count(*)::int r from public.coin_gifts`)) === 0, '거절된 것은 아무것도 안 바꿈');

const a0 = await coins(A);
const r1 = await as(ADM, send, [A, 100, '  오류 제보   감사 선물 ']);
ok(r1.count === 1 && r1.coins === 100 && r1.total === 100, '한 사람에게 100개');
ok((await coins(A)) === a0 + 100 && (await coins(B)) === 0, '그 사람 지갑에만 들어감');
ok((await one(`select count(*)::int r from public.sia_coin_logs`)) === 0, 'sia_coin_logs 에는 쓰지 않음');
const r2 = await as(ADM, send, [A, 1000, 'x'.repeat(200)]);
ok(r2.total === 1000 && (await coins(A)) === a0 + 1100, '한도 1,000개까지');
ok((await one(`select max(length(memo))::int r from public.coin_gifts`)) === 60, '메모는 60자로 자름');

const adm0 = await coins(ADM);
const r3 = await as(ADM, send, [null, 5, '오픈 기념']);
ok(r3.count === 2 && r3.total === 10, '모두에게 = 관리자를 뺀 2명');
ok((await coins(A)) === a0 + 1105 && (await coins(B)) === 5 && (await coins(ADM)) === adm0, '모두 5개씩, 관리자는 그대로');

const n1 = await as(A, `select public.coin_gift_notices() r`);
ok(Array.isArray(n1) && n1.length === 3 && n1[0].coins === 100 && n1[0].memo === '오류 제보 감사 선물', '받은 사람 알림 3개 (메모 공백 정리)');
ok((await as(A, `select public.coin_gift_notices() r`)).length === 0, '알림은 한 번만');
ok((await as(B, `select public.coin_gift_notices() r`)).length === 1, '다른 사람은 자기 것만');
ok(/need login/.test(await err(null, `select public.coin_gift_notices() r`)), '로그인 없이 알림 → need login');

// 같은 요청(batch)을 다시 보내면 두 번 주지 않는다
const BT = '11111111-2222-3333-4444-555555555555';
const b0 = await coins(B);
const s1 = await as(ADM, sendB, [null, 7, '다시', BT]);
const s2 = await as(ADM, sendB, [null, 7, '다시', BT]);
ok(s1.again === false && s2.again === true && s2.count === 2 && s2.total === 14, '같은 batch 다시 → again, 그때 결과');
ok((await coins(B)) === b0 + 7 && (await one(`select count(*)::int r from public.coin_gifts where batch = $1`, [BT])) === 2, '두 번 주지 않음');
ok(/bad batch/.test(await err(ADM, sendB, [A, 1, '', null])), 'batch 없으면 bad batch');
await as(A, `select public.coin_gift_notices() r`); await as(B, `select public.coin_gift_notices() r`);

const log = await as(ADM, `select public.admin_coin_gifts(10) r`);
ok(log.length === 4 && log[1].count === 2 && log[1].coins === 5 && log[1].to === null, '기록: 모두에게 보낸 것은 한 줄 (2명)');
ok(log.some((x: Row) => x.count === 1 && x.to === '받는이' && x.coins === 100), '기록: 한 사람에게 보낸 것은 닉네임');

console.log(`\n${checks - fails}/${checks} 통과`);
process.exit(fails ? 1 : 0);
