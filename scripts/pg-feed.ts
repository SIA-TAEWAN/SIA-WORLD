/**
 * 20261210020310_lobby_feed.sql (로비 '친구 소식') 을 실제 Postgres(PGlite)에서 확인한다 (모든 마이그레이션을 올린 뒤):
 *   - 로그인 안 했으면 빈 목록 · anon 은 부를 수 없음
 *   - 나 자신 · 관리자는 빠짐, 7일 지난 일은 빠짐
 *   - 종류마다 한 줄 (업적 · 판 · 최고 기록 · 상금 · 오늘 많이 한 게임), 내 기록보다 높으면 b
 *   - 한 사람은 3줄까지, 새것부터
 *
 *   node --experimental-strip-types scripts/pg-feed.ts <pg 폴더> [마이그레이션 폴더]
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

const [me, a, b, boss] = [await signUp('me'), await signUp('aaa'), await signUp('bbb'), await signUp('boss')];
await db.query('update public.profiles set is_admin = true where id = $1', [boss]);
const feed = async (uid: string | null, n = 20): Promise<Row[]> => (await as(uid, 'select public.lobby_feed($1) r', [n])) as Row[];

ok((await err(null, 'select public.lobby_feed(20) r', [], 'anon')).includes('permission denied'), 'anon 은 부를 수 없다');
ok((await feed(me)).length === 0, '아무 일도 없으면 빈 목록');

// 판 (팡팡): a 12판 · 나 5판 · 관리자 99판
await db.query(`insert into public.pang_profiles (user_id, cleared, stars_at) values ($1, 12, now() - interval '1 hour'), ($2, 5, now()), ($3, 99, now())`, [a, me, boss]);
// 최고 기록 (블록): a 3000점(8일 전 → 빠짐), b 900점 · 나 1000점
await db.query(`insert into public.block_bests (user_id, best, best_at) values ($1, 3000, now() - interval '8 days'), ($2, 900, now() - interval '2 hours'), ($3, 1000, now())`, [a, b, me]);
// 업적: b 가 3개 (새것 하나 + 외 2개)
const ach = (await db.query(`select id from public._ach_defs() limit 3`).catch(() => ({ rows: [] }))).rows as Row[];
const ids = ach.length === 3 ? ach.map((r) => r.id) : ['days1', 'days7', 'streak7'];
await db.query(`insert into public.user_achievements (user_id, ach_id, achieved_at) values ($1, $2, now() - interval '3 hours'), ($1, $3, now() - interval '4 hours'), ($1, $4, now() - interval '5 hours')`, [b, ...ids]);
// 오늘 많이 한 게임: a 가 트래픽 10판, b 는 9판 (모자람)
await db.query(`insert into public.sia_coin_logs (user_id, game, ref, amount) select $1, 'traffic', 'r' || g, 1 from generate_series(1, 10) g`, [a]);
await db.query(`insert into public.sia_coin_logs (user_id, game, ref, amount) select $1, 'traffic', 'r' || g, 1 from generate_series(1, 9) g`, [b]);

let rows = await feed(me);
const find = (k: string, g: string, n: string) => rows.find((r) => r.k === k && r.g === g && r.n === n);
console.log(JSON.stringify(rows));
ok(!rows.some((r) => r.n === 'me' || r.n === 'boss'), '나 · 관리자는 없다');
ok(find('stage', 'pang', 'aaa')?.v === 12 && find('stage', 'pang', 'aaa')?.b === true, '팡팡 12판 · 내 5판보다 높음');
ok(!find('best', 'block', 'aaa'), '8일 전 기록은 없다');
ok(find('best', 'block', 'bbb')?.v === 900 && find('best', 'block', 'bbb')?.b === false, '블록 900점 · 내 기록보다 낮음');
ok(rows.filter((r) => r.k === 'ach').length === 1 && find('ach', ids[0], 'bbb')?.more === 2, '업적은 사람마다 한 줄 + 외 2개');
ok(find('hot', 'traffic', 'aaa')?.v === 10 && !find('hot', 'traffic', 'bbb'), '오늘 10판부터');
ok(rows.every((r, i) => i === 0 || Date.parse(rows[i - 1].at) >= Date.parse(r.at)), '새것부터');

// 한 사람 3줄까지: a 에게 기록을 더 준다
await db.query(`insert into public.swipe_bests (user_id, best, best_at) values ($1, 500, now())`, [a]);
await db.query(`insert into public.fruit_bests (user_id, best, best_at) values ($1, 700, now())`, [a]);
await db.query(`insert into public.traffic_profiles (user_id, stage, cleared_at) values ($1, 31, now())`, [a]);
rows = await feed(me);
ok(rows.filter((r) => r.n === 'aaa').length === 3, '한 사람은 3줄까지');
ok(find('stage', 'traffic', 'aaa')?.v === 30 && find('stage', 'traffic', 'aaa')?.b === false, '트래픽 30판 (stage - 1) · 내 기록이 없으면 b 는 false');
ok((await feed(me, 1)).length === 1, 'p_limit');
ok((await feed(a)).some((r) => r.n === 'me' && r.k === 'stage'), '다른 사람에게는 내 소식이 보인다');

console.log(`\n${checks - fails}/${checks} 통과`);
process.exit(fails ? 1 : 0);
