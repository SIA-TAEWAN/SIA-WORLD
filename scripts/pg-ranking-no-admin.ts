/**
 * 20261210133708_ranking_no_admin.sql 을 실제 Postgres(PGlite)에서 확인한다 (모든 마이그레이션을 올린 뒤):
 *   - 관리자(profiles.is_admin)는 랭킹 뷰 · 오늘의 도전 랭킹 · 주간 1위에서 빠지고, 다른 사람의 순위 · 전체 수가 당겨진다
 *   - 관리자를 풀면 다시 나온다 (rank_profiles 는 뷰라서 바로 반영)
 *   - 탱크 뷰(tank_points_ranking · tank_target_ranking) · _ach_firsts(탱크 · 카지노 1위 비교, 관리자는 0)
 *   - rank_profiles 는 클라이언트가 직접 못 읽는다
 *
 *   node --experimental-strip-types scripts/pg-ranking-no-admin.ts <pg 폴더> [마이그레이션 폴더]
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
await db.exec(`update public.app_settings set value = 'true'::jsonb where key like 'game_open:%'`);

let fails = 0;
const ok = (cond: unknown, msg: string) => {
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
const one = async (sql: string, params: unknown[] = []): Promise<any> => ((await db.query(sql, params)).rows as Row[])[0]?.r;
const rows = async (sql: string, params: unknown[] = []): Promise<Row[]> => (await db.query(sql, params)).rows as Row[];

const adm = await signUp('admin1');
const a = await signUp('aa');
const b = await signUp('bb');
await db.query('update public.profiles set is_admin = true where id = $1', [adm]);
for (const [u, s] of [[adm, 900], [a, 500], [b, 300]] as const) {
  await db.query('insert into public.block_bests (user_id, best, best_at, plays) values ($1, $2, now(), 1)', [u, s]);
  await db.query(`insert into public.daily_scores (game, day, user_id, score) values ('running', public._daily_day(), $1, $2)`, [u, s]);
}

let r = await rows('select user_id, place, total from public.block_ranking order by place');
ok(r.length === 2 && r[0].user_id === a && r[0].place === 1 && r[0].total === 2 && r[1].user_id === b && r[1].place === 2, 'block_ranking: 관리자 빠지고 1 · 2위가 당겨짐');

const dr = await as(a, `select public.daily_ranking('running') r`);
const top = (dr?.top ?? []) as Row[];
ok(top.length === 2 && !JSON.stringify(dr).includes(adm), 'daily_ranking: 관리자 없음');
ok(dr?.mine?.place === 1 && dr?.total === 2, `daily_ranking: 내 순위 1 / 2 (${JSON.stringify(dr?.mine)} · ${dr?.total})`);

const bs = await as(a, 'select public.block_state() r');
ok(!JSON.stringify(bs).includes('admin1'), 'block_state: 이번 주 1위에 관리자 없음');

for (const [u, w, t] of [[adm, 50, 999], [a, 10, 400], [b, 5, 200]] as const) {
  await db.query('insert into public.player_points (user_id, wins, losses) values ($1, $2, 0) on conflict (user_id) do update set wins = excluded.wins', [u, w]);
  await db.query('insert into public.target_scores (user_id, best) values ($1, $2) on conflict (user_id) do update set best = excluded.best', [u, t]);
}
const tp = await rows('select user_id from public.tank_points_ranking');
const tt = await rows('select user_id from public.tank_target_ranking');
ok(tp.length === 2 && tt.length === 2 && !tp.concat(tt).some((x) => x.user_id === adm), '탱크 뷰: 관리자 없음');
const tpa = await as(a, 'select count(*)::int r from public.tank_points_ranking');
ok(tpa === 2, 'tank_points_ranking: 로그인 사용자가 읽음');
const fa = Number(await one('select public._ach_firsts($1) r', [a]));
const fadm = Number(await one('select public._ach_firsts($1) r', [adm]));
ok(fadm === 0, `_ach_firsts: 관리자는 0 (${fadm})`);
ok(fa >= 3, `_ach_firsts: 블록 · 탱크 승수 · 백발백중 1위가 a 에게 (${fa})`);

await db.query('update public.profiles set is_admin = false where id = $1', [adm]);
r = await rows('select user_id, place from public.block_ranking order by place');
ok(r.length === 3 && r[0].user_id === adm, '관리자를 풀면 다시 1위');

let denied = '';
try {
  await as(a, 'select count(*) r from public.rank_profiles');
} catch (e) {
  denied = (e as Error).message;
}
ok(/permission denied/.test(denied), 'rank_profiles: authenticated 직접 읽기 거절');

// 모든 *_ranking 뷰가 실행되는지 (뷰 정의가 깨지지 않았는지)
for (const v of await rows(`select table_name from information_schema.views where table_schema = 'public' and table_name like '%ranking' order by 1`)) {
  try {
    await db.query(`select * from public.${v.table_name} limit 1`);
  } catch (e) {
    ok(false, `${v.table_name}: ${(e as Error).message}`);
  }
}
console.log(fails ? `실패 ${fails}` : '모두 통과');
process.exit(fails ? 1 : 0);
