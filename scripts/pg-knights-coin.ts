/**
 * *_knights_coin.sql (엘리멘탈 나이츠: 해피코인으로 사기) 를 실제 Postgres(PGlite)에서 확인한다 (모든 마이그레이션을 올린 뒤):
 *   - 같은 주문 번호로는 한 번만 빠지고, 다시 부르면 그때 낸 코인을 알려 준다
 *   - 모자라면 아무것도 안 바뀐다, 이상한 값 · 로그인 없음 · 닫힌 게임(관리자 빼고)은 거절
 *   - 남의 주문은 보이지 않는다, 받은 기록(sia_coin_logs)에는 남지 않는다
 *
 *   node --experimental-strip-types scripts/pg-knights-coin.ts <pg 폴더> [마이그레이션 폴더]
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
const signUp = async (login: string): Promise<string> =>
  (await db.query('insert into auth.users (email, raw_user_meta_data) values ($1, $2) returning id', [`${login}@sia-world.local`, { nickname: login }])).rows[0].id;
/** uid 로 부른 결과 첫 줄의 r */
async function as(uid: string, sql: string, params: unknown[] = []): Promise<any> {
  await db.exec(`reset role; select set_config('request.jwt.claim.sub', '${uid}', false); set role authenticated`);
  try {
    return ((await db.query(sql, params)).rows as Row[])[0]?.r;
  } finally {
    await db.exec('reset role');
  }
}
/** 오류 글자 (오류가 없으면 '') */
async function err(uid: string, sql: string, params: unknown[] = []): Promise<string> {
  try { await as(uid, sql, params); return ''; } catch (e) { return (e as Error).message; }
}
const one = async (sql: string, params: unknown[] = []): Promise<any> => ((await db.query(sql, params)).rows as Row[])[0]?.r;

const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const coins = async (u: string) => Number(await one('select sia_coins r from public.wallets where user_id = $1', [u]));
const pay = (u: string, ref: number, n: number) => as(u, 'select public.knights_pay($1, $2) r', [uuid(ref), n]);
const payErr = (u: string, ref: string | null, n: number | null) => err(u, 'select public.knights_pay($1, $2) r', [ref, n]);
const wallet = (u: string, refs: number[]) => as(u, 'select public.knights_wallet($1) r', [refs.map(uuid)]);

const a = await signUp('coina');
const b = await signUp('coinb');
const boss = await signUp('coinboss');
await db.query('update public.profiles set is_admin = true where id = $1', [boss]);

// ---------- 닫힌 게임 ----------
await db.exec(`update public.app_settings set value = 'false'::jsonb where key = 'game_open:knights'`);
ok((await payErr(a, uuid(1), 10)).includes('game closed') && (await err(a, 'select public.knights_wallet() r')).includes('game closed'), '닫힌 게임: 거절');
ok((await as(boss, 'select public.knights_wallet() r')).coins >= 0, '닫혀 있어도 관리자는 된다');
await db.exec(`update public.app_settings set value = 'true'::jsonb where key = 'game_open:knights'`);

// ---------- 사기 ----------
ok((await wallet(a, [])).coins >= 0, '지갑이 없던 사람도 잔액이 보인다');
await db.query('update public.wallets set sia_coins = 120 where user_id = $1', [a]);
let r = await pay(a, 1, 49);
ok(r.ok && r.coins === 71 && r.paid === 49 && (await coins(a)) === 71, '49 코인 쓰기');
r = await pay(a, 1, 49);
ok(r.ok && r.coins === 71 && r.paid === 49 && (await coins(a)) === 71, '같은 주문 번호: 또 빠지지 않는다');
r = await pay(a, 1, 1);
ok(r.paid === 49 && (await coins(a)) === 71, '같은 주문을 다른 값으로 불러도 처음 낸 값을 알려 준다');
r = await pay(a, 2, 99);
ok(r.ok === false && r.reason === 'coin' && r.coins === 71 && (await coins(a)) === 71, '모자라면 아무것도 안 바뀐다');
const w = await wallet(a, [1, 2]);
ok(w.coins === 71 && JSON.stringify(w.paid) === JSON.stringify({ [uuid(1)]: 49 }), '낸 주문만 알려 준다');
ok(JSON.stringify((await wallet(b, [1])).paid) === '{}', '남의 주문은 보이지 않는다');
ok(Number(await one(`select count(*)::int r from public.sia_coin_logs where user_id = $1`, [a])) === 0, '받은 기록에는 남지 않는다 (하루 한도에 영향 없음)');
ok(Number(await one(`select sum(amount)::int r from public.sia_coin_spends where user_id = $1 and game = 'knights'`, [a])) === 49, '쓴 기록 한 줄');

// ---------- 거절 ----------
for (const [ref, n] of [[null, 10], [uuid(3), null], [uuid(3), 0], [uuid(3), -5], [uuid(3), 1001]] as const) ok((await payErr(a, ref, n)).includes('bad order'), `이상한 값 거절 (${ref ? '번호' : 'null'}, ${n})`);
ok((await payErr('', uuid(3), 10)).includes('need login'), '로그인 없음');
await db.exec('set role anon');
for (const q of [`select public.knights_pay('${uuid(3)}', 10)`, 'select public.knights_wallet()']) ok(/permission denied/.test(await db.query(q).then(() => '', (e) => e.message)), 'anon 은 부를 수 없다');
await db.exec('reset role');
ok((await coins(a)) === 71, '거절된 것은 코인을 건드리지 않는다');

console.log(`확인 ${checks}개, 실패 ${fails}개`);
process.exit(fails ? 1 : 0);
