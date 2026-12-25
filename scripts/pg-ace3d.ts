/**
 * *_ace3d.sql (해피에이스 3D: 판 시작과 끝 · 점수 · 랭킹 · 해피코인) 을 실제 Postgres(PGlite)에서 확인한다 (모든 마이그레이션을 올린 뒤).
 *
 *   node --experimental-strip-types scripts/pg-ace3d.ts <pg 폴더> [마이그레이션 폴더]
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
const signUp = async (login: string): Promise<string> => {
  const id = (await db.query('insert into auth.users (email, raw_user_meta_data) values ($1, $2) returning id', [`${login}@sia-world.local`, { nickname: login }])).rows[0].id;
  // 새 계정 보상 잠금(_reward_lock)에 걸리지 않게 잠금 전에 가입한 것으로 (다시 돌려 보지 않는 게임의 코인 · 순위 상금은 잠긴 계정에 안 나온다)
  await db.query(`update public.profiles set created_at = timestamptz '2026-12-01 00:00:00+00' where id = $1`, [id]);
  return id;
};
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


import { scoreOf } from '../games/ace3d/src/rules.ts';

const START = 'select public.ace3d_start($1, $2) as r';
const FIN = 'select public.ace3d_finish($1, $2, $3, $4, $5, $6) as r';
/** 판을 열고 서버 시작 시각을 sec 초 앞으로 */
async function run(uid: string, mission: number, diff: number, sec: number): Promise<string> {
  const id = await as(uid, START, [mission, diff]);
  await db.query(`update public.ace3d_runs set started_at = now() - make_interval(secs => $2) where id = $1`, [id, sec]);
  return id;
}
const coins = (u: string) => one('select sia_coins as r from public.wallets where user_id = $1', [u]);
/** 앞 코인과의 간격을 지난 것으로 */
const later = () => db.query(`update public.sia_coin_logs set created_at = created_at - interval '2 minutes'`);

const a = await signUp('pilota'), b = await signUp('pilotb'), admin = await signUp('chief');
await db.query('update public.profiles set is_admin = true where id = $1', [admin]);

ok((await err(a, START, [0, 1])).includes('game closed'), '처음에는 닫혀 있다');
ok((await err(admin, START, [0, 1])) === '', '관리자는 닫혀 있어도 시작한다');
await db.query(`update public.app_settings set value = 'true'::jsonb where key = 'game_open:ace3d'`);
ok((await err(a, START, [6, 1])).includes('bad mission') && (await err(a, START, [0, null])).includes('bad mission'), '없는 임무 · 난이도는 거절');
const s0 = await as(a, 'select public.ace3d_state() as r');
ok(JSON.stringify(s0.best) === '{}', '처음에는 기록이 없다');

let id = await run(a, 0, 1, 100);
ok((await err(b, FIN, [id, true, 90, 9, 4500, 50])).includes('no run'), '남의 판은 못 끝낸다');
for (const [name, p] of Object.entries({
  '시간 초과': [true, 301, 9, 4500, 50], '격추 수': [true, 90, 10, 4500, 50], '점수 상한': [true, 90, 9, 4501, 50], '기체 상한': [true, 90, 9, 4500, 101],
  '목표를 다 못 잡은 승리': [true, 90, 8, 4000, 50], '한 대로 다 채운 점수': [true, 90, 1, 4500, 50], '격추 없이 점수': [false, 90, 0, 500, 0], '25초 안의 승리': [true, 24, 9, 4500, 50], '기체 0 승리': [true, 90, 9, 4500, 0], 'null': [true, 90, null, 4500, 50],
})) ok((await err(a, FIN, [id, ...p])).includes('bad result'), `거절: ${name}`);
ok((await err(a, FIN, [id, true, 110, 9, 4500, 50])).includes('too early'), '서버 시간보다 오래 싸웠다는 판은 거절');
const c0 = Number(await coins(a));
let f = await as(a, FIN, [id, true, 90, 9, 4500, 50]);
const r = { won: true, time: 90, kills: 9, base: 4500, hp: 50 };
ok(f.score === scoreOf(0, 1, r) && f.newBest && f.place === 1 && f.info.best['0'] === f.score, '승리: 점수 · 최고 기록 · 순위');
ok(f.gotCoin && Number(await coins(a)) === c0 + 1, '60초 넘은 판: 해피코인 1개');
ok((await err(a, FIN, [id, true, 90, 9, 4500, 50])).includes('already finished'), '두 번 끝낼 수 없다');

id = await run(a, 0, 2, 100);
f = await as(a, FIN, [id, true, 95, 9, 4500, 80]);
ok(f.newBest && f.score === scoreOf(0, 2, { ...r, time: 95, hp: 80 }), '어려움 배수 · 최고 기록 바뀜');
ok(!f.gotCoin, '앞 코인과 60초 안이면 코인 없음');
await later();
id = await run(a, 0, 0, 100);
const best = f.score;
f = await as(a, FIN, [id, true, 95, 9, 4500, 10]);
ok(!f.newBest && f.info.best['0'] === best, '낮은 점수는 최고 기록을 바꾸지 않는다');
await later();
id = await run(a, 1, 1, 70);
f = await as(a, FIN, [id, false, 50, 3, 1500, 0]);
ok(f.score === 0 && !f.newBest && !f.gotCoin && !('1' in f.info.best), '60초 안에 진 판: 기록 · 코인 없음');
id = await run(a, 1, 1, 70);
f = await as(a, FIN, [id, false, 70, 0, 0, 0]);
ok(!f.gotCoin, '하나도 격추하지 않은 판은 코인 없음');
id = await run(a, 1, 1, 70);
f = await as(a, FIN, [id, false, 70, 2, 1000, 0]);
ok(f.gotCoin, '진 판도 60초 이상 싸웠으면 코인');

ok((await err(b, START, [1, 1])).includes('locked mission'), '앞 임무를 끝내지 않으면 다음 임무는 잠겨 있다');
ok((await err(a, START, [2, 1])).includes('locked mission') && (await err(a, START, [1, 1])) === '', '끝낸 임무의 다음 임무까지만 열린다 (진 임무 다음은 잠김)');
const sa = await as(a, 'select public.ace3d_state() as r');
ok(sa.all === false && (await as(admin, 'select public.ace3d_state() as r')).all === true && (await err(admin, START, [5, 1])) === '', '관리자는 모든 임무가 열려 있다');
const old = await run(b, 0, 1, 100);
await as(b, START, [0, 1]);
ok((await err(b, FIN, [old, true, 90, 9, 4500, 50])).includes('no run'), '새 판을 열면 앞의 열린 판은 사라진다 (한 번에 하나)');
ok((await one('select count(*)::int as r from public.ace3d_runs where user_id = $1 and finished_at is null', [b])) === 1, '열린 판은 하나');
id = await run(admin, 0, 2, 100);
f = await as(admin, FIN, [id, true, 60, 9, 4500, 100]);
ok(f.score === scoreOf(0, 2, { won: true, time: 60, kills: 9, base: 4500, hp: 100 }), '가장 높은 점수에 가까운 판도 같은 셈');
ok(f.place === null && ((await db.query('select * from public.ace3d_ranking')).rows as Row[]).length === 1, '관리자는 랭킹에 없다');
ok((await one('select public._ach_firsts($1) as r', [a])) >= 1, '업적의 1위 수에 든다');
ok((await err(a, 'select count(*) as r from public.ace3d_runs')).includes('permission denied') && (await err(a, 'select count(*) as r from public.ace3d_best')).includes('permission denied'), '기기는 표를 직접 못 읽는다');
ok((await err(a, 'select public._ace3d_json($1) as r', [b])).includes('permission denied'), '내부 함수는 못 부른다');
ok((await one(`select public._coin_min_sec('hduel') as r`)) === 60 && (await one(`select public._coin_min_sec('walk') as r`)) === 20, '다른 게임의 코인 시간은 그대로');

id = await run(a, 1, 1, 100);
f = await as(a, FIN, [id, true, 90, 4, 4800, 60]);
ok(f.newBest && (await err(a, START, [2, 1])) === '' && (await err(a, START, [3, 1])).includes('locked mission'), '임무 2를 끝내면 임무 3이 열린다');
id = await run(a, 2, 1, 100);
ok((await err(a, FIN, [id, true, 90, 3, 4000, 60])).includes('bad result') && (await err(a, FIN, [id, true, 90, 4, 4001, 60])).includes('bad result'), '새 임무의 범위 검사 (격추 수 · 한 대 최고 점수)');
console.log(`\n${checks - fails}/${checks} 통과`);
process.exit(fails ? 1 : 0);
