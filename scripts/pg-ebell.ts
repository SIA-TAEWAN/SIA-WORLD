/**
 * *_ebell.sql (멈춘 종: 저장 칸 · 판 시작과 끝 · 보스 기록 · 랭킹 · 해피코인) 을 실제 Postgres(PGlite)에서 확인한다 (모든 마이그레이션을 올린 뒤).
 *
 *   node --experimental-strip-types scripts/pg-ebell.ts <pg 폴더> [마이그레이션 폴더]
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

const START = 'select public.ebell_start($1) as r';
const FIN = 'select public.ebell_finish($1, $2, $3, $4, $5) as r';
const SAVE = 'select public.ebell_save($1, $2) as r';
const STATE = 'select public.ebell_state() as r';
/** 판을 열고 서버 시작 시각을 sec 초 앞으로 */
async function run(uid: string, zone: string, sec: number): Promise<string> {
  const id = await as(uid, START, [zone]);
  await db.query(`update public.ebell_runs set started_at = now() - make_interval(secs => $2) where id = $1`, [id, sec]);
  return id;
}
const coins = async (u: string) => Number(await one('select sia_coins as r from public.wallets where user_id = $1', [u]));
const later = () => db.query(`update public.sia_coin_logs set created_at = created_at - interval '2 minutes'`);
/** 구역을 깬다 (서버 시간 sec 초) */
async function clear(uid: string, zone: string, sec = 100): Promise<any> { const id = await run(uid, zone, sec); const f = await as(uid, FIN, [id, true, Math.min(sec, 90), false, 1]); await later(); return f; }

const a = await signUp('knighta'), b = await signUp('knightb'), admin = await signUp('chief');
await db.query('update public.profiles set is_admin = true where id = $1', [admin]);

ok((await err(a, START, ['1-2'])).includes('game closed') && (await err(a, STATE)).includes('game closed') && (await err(a, SAVE, [0, { v: 1, zone: '1-1' }])).includes('game closed'), '처음에는 닫혀 있다 (시작 · 들어오기 · 저장)');
ok((await err(admin, STATE)) === '', '관리자는 닫혀 있어도 들어온다');
await db.query(`update public.app_settings set value = 'true'::jsonb where key = 'game_open:ebell'`);

let s = await as(a, STATE);
ok(s.slots.length === 4 && s.slots.every((x: unknown) => x === null) && JSON.stringify(s.best) === '{}' && s.cleared.length === 0, '처음: 빈 칸 넷 · 기록 없음');
await as(a, SAVE, [1, { v: 1, zone: '1-1', lv: 1 }]);
await as(a, SAVE, [1, { v: 1, zone: '1-2', lv: 2 }]);
s = await as(a, STATE);
ok(s.slots[1].zone === '1-2' && s.slots[0] === null && s.times[1] !== null, '저장: 그 칸에 덮어쓴다');
ok((await as(b, STATE)).slots[1] === null, '남의 저장은 보이지 않는다');
for (const [name, p] of Object.entries({ '없는 칸': [4, { v: 1, zone: '1-1' }], '음수 칸': [-1, { v: 1, zone: '1-1' }], '객체가 아님': [0, [1]], '판 번호 없음': [0, { zone: '1-1' }], '없는 구역': [0, { v: 1, zone: '9-9' }], '너무 큼': [0, { v: 1, zone: '1-1', x: 'a'.repeat(61000) }] }))
  ok((await err(a, SAVE, p)).includes(name === '없는 칸' || name === '음수 칸' ? 'bad slot' : 'bad save'), `저장 거절: ${name}`);
await as(a, 'select public.ebell_drop($1) as r', [1]);
ok((await as(a, STATE)).slots[1] === null, '저장 지우기');

ok((await err(a, START, ['1-1'])).includes('bad zone') && (await err(a, START, ['zz'])).includes('bad zone') && (await err(a, START, [null])).includes('bad zone'), '마을 · 없는 구역은 판이 없다');
let id = await run(a, '1-2', 100);
ok((await err(b, FIN, [id, true, 50, false, 1])).includes('no run'), '남의 판은 못 끝낸다');
for (const [name, p] of Object.entries({ '8초 안의 승리': [true, 7, false, 1], '없는 난이도': [true, 50, false, 3], '시간 범위': [true, 3601, false, 1], '보스가 아닌 곳의 기록 도전': [true, 50, true, 1], '빈 값': [null, 50, false, 1] }))
  ok((await err(a, FIN, [id, ...p])).includes('bad result'), `거절: ${name}`);
ok((await err(a, FIN, [id, true, 110, false, 1])).includes('too early'), '서버 시간보다 오래 싸웠다는 판은 거절');
const c0 = await coins(a);
let f = await as(a, FIN, [id, true, 90, false, 1]);
ok(f.first && f.gotCoin && (await coins(a)) === c0 + 1, '처음 깬 구역: 해피코인 1개');
ok((await err(a, FIN, [id, true, 90, false, 1])).includes('already finished'), '두 번 끝낼 수 없다');
await later();
f = await clear(a, '1-2');
ok(!f.first && !f.gotCoin && (await coins(a)) === c0 + 1, '이미 깬 구역은 다시 주지 않는다');
id = await run(a, '1-3', 30);
f = await as(a, FIN, [id, true, 25, false, 1]);
ok(f.first && !f.gotCoin, '서버 시간 60초가 안 된 판은 코인 없음 (깬 것은 적힌다)');
await later();
id = await run(a, '1-4', 100);
f = await as(a, FIN, [id, false, 80, false, 1]);
ok(!f.first && !f.gotCoin && !(await as(a, STATE)).cleared.includes('1-4'), '진 판: 깬 것도 코인도 없다');
await clear(a, '1-4');
id = await run(a, '1-5', 100);
ok((await err(a, FIN, [id, true, 19, false, 1])).includes('bad result'), '20초 안에 이긴 보스는 거절');
id = await run(a, '1-5', 100);
const c1 = await coins(a);
f = await as(a, FIN, [id, true, 70, false, 1]);
ok(f.first && f.gotCoin && (await coins(a)) === c1 + 1 && f.place === null, '보스 첫 승리: 코인 · 기록은 아직 없음');
await later();
id = await run(a, '1-5', 100);
f = await as(a, FIN, [id, true, 70, false, 0]);
ok(!f.first && f.gotCoin, '보스는 다시 이겨도 코인 (간격 · 하루 한도 안에서)');
id = await run(a, '1-5', 100);
f = await as(a, FIN, [id, true, 70, false, 0]);
ok(!f.gotCoin, '앞 코인과 60초 안이면 코인 없음');
await later();
id = await run(a, '1-5', 100);
f = await as(a, FIN, [id, true, 64, true, 1]);
ok(f.newBest && f.place === 1 && (await as(a, STATE)).best['1-5'] === 64, '기록 도전: 기록 · 순위');
await later();
id = await run(a, '1-5', 100);
f = await as(a, FIN, [id, true, 80, true, 1]);
ok(!f.newBest && (await as(a, STATE)).best['1-5'] === 64, '느린 기록은 바꾸지 않는다');
await later();
id = await run(a, '1-5', 100);
f = await as(a, FIN, [id, true, 50, true, 1]);
ok(f.newBest && (await as(a, STATE)).best['1-5'] === 50, '빠른 기록으로 바뀐다');
ok((await as(a, STATE)).cleared.join() === '1-2,1-3,1-4,1-5', '깬 구역 목록');

const old = await run(b, '1-2', 100);
await as(b, START, ['1-2']);
ok((await err(b, FIN, [old, true, 90, false, 1])).includes('no run'), '새 판을 열면 앞의 열린 판은 사라진다 (한 번에 하나)');
ok((await one('select count(*)::int as r from public.ebell_runs where user_id = $1 and finished_at is null', [b])) === 1, '열린 판은 하나');
await db.query(`update public.ebell_runs set started_at = now() - interval '7 hours' where user_id = $1 and finished_at is null`, [b]);
ok((await err(b, FIN, [await one('select id as r from public.ebell_runs where user_id = $1 and finished_at is null', [b]), true, 90, false, 1])).includes('too late'), '여섯 시간 넘게 열어 둔 판은 거절');

for (const z of ['1-2', '1-3', '1-4', '1-5']) await clear(admin, z);
id = await run(admin, '1-5', 100);
f = await as(admin, FIN, [id, true, 30, true, 1]);
ok(f.place === null && ((await db.query('select * from public.ebell_ranking')).rows as Row[]).length === 1, '관리자는 랭킹에 없다');
ok((await one('select public._ach_firsts($1) as r', [a])) >= 1, '업적의 1위 수에 든다');
// 깬 것이 서버에 안 적힌 저장의 기록 도전 (20261227100000): 거절하지 않고, 기록이 오르고 깬 것으로도 적힌다
id = await run(b, '1-5', 100);
f = await as(b, FIN, [id, true, 60, true, 1]);
ok(f.newBest && f.place === 2 && (await as(b, STATE)).cleared.includes('1-5'), '서버에 깬 것이 없는 보스의 기록 도전: 기록이 오르고 깬 것으로 적힌다');
id = await run(b, '1-2', 100);
ok((await err(b, FIN, [id, true, 60, true, 1])).includes('bad result'), '보스가 아닌 곳의 기록 도전은 여전히 거절');
for (const t of ['ebell_runs', 'ebell_best', 'ebell_saves', 'ebell_cleared']) ok((await err(a, `select count(*) as r from public.${t}`)).includes('permission denied'), `기기는 ${t} 를 직접 못 읽는다`);
ok((await err(a, 'select public._ebell_json($1) as r', [b])).includes('permission denied') && (await err(a, 'select count(*) as r from public._ebell_zones()')).includes('permission denied'), '내부 함수는 못 부른다');
ok((await one(`select public._coin_min_sec('ebell') as r`)) === 60 && (await one(`select public._coin_min_sec('edungeon') as r`)) === 60 && (await one(`select public._coin_min_sec('walk') as r`)) === 20, '코인 시간: 멈춘 종 60초, 다른 게임은 그대로');
ok((await one(`select 'ebell' = any(public._coin_unverified_games()) as r`)) === true && (await one(`select 'edungeon' = any(public._coin_unverified_games()) as r`)) === true, '다시 돌려 보지 않는 게임 목록에 든다');
// 새 계정: 멈춘 종의 판은 잠금을 푸는 판 수에 들지 않고, 잠긴 동안은 코인도 없다
const n = await signUp('newbie');
await db.query(`update public.profiles set created_at = now() where id = $1`, [n]);
const n0 = await coins(n).catch(() => 0);
f = await clear(n, '1-2');
ok(f.first && !f.gotCoin && ((await coins(n).catch(() => 0)) || 0) === (n0 || 0), '새 계정 잠금 중에는 코인 없음');
ok((await one('select (public._reward_lock($1)->>\'plays\')::int as r', [n])) === 0, '멈춘 종의 판은 잠금 해제 판 수에 들지 않는다');
console.log(`\n${checks - fails}/${checks} 통과`);
process.exit(fails ? 1 : 0);
