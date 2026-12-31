/**
 * 시아고스톱 마이그레이션(*_gostop.sql)을 실제 Postgres(PGlite)에서 확인한다 (모든 마이그레이션을 올린 뒤):
 *   방 만들기(나 + AI 2) · 냥 지갑 · 입장 기준 · 정산(판당 해피코인 포함) · 나가리 · 무료 충전 · AI 오링 기준 · 여닫기 · 권한, 그리고 맞고 · 포커가 그대로인지.
 *   node --experimental-strip-types scripts/pg-gostop.ts <pglite 폴더> [마이그레이션 폴더]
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
const svc = (sql: string, params: unknown[] = []) => as(null, sql, params, 'service_role');
const today = (d: string) => db.exec(`create or replace function public._kst_today() returns date language sql stable as $$ select date '${d}' $$`);
const entry = (u: string, wk = '2026-12-07') => db.query('select * from public.league_entries where week = $1 and user_id = $2', [wk, u]).then((r) => r.rows[0] as Row | undefined);
const wallet = (u: string) => db.query('select chips, sia_coins from public.wallets where user_id = $1', [u]).then((r) => r.rows[0] as Row);
const enter = (u: string, game: string, av: string) => as(u, 'select public.league_enter($1, $2) r', [game, av]);
/** 한 판: 레디 → begin_round → 정산(deltas) → finish_round. 시작하지 못했으면 null */
async function round(u: string, room: string, deltas: Record<string, number>): Promise<number | null> {
  await as(u, 'select public.set_ready($1, true) r', [room]);
  const n = await svc('select public.begin_round($1) r', [room]);
  if (n == null) return null;
  await svc('select public.apply_round_result($1, $2, $3) r', [room, n, JSON.stringify(deltas)]);
  await svc('select public.finish_round($1) r', [room]);
  return n;
}


const seats = (room: string) =>
  db.query('select seat_no, user_id, nickname, avatar, ai_stack, ai_user from public.room_seats where room_id = $1 order by seat_no', [room]).then((r) => r.rows as Row[]);
const setMoney = (u: string, chips: number, nyang = chips) => db.query('update public.wallets set chips = $2, nyang = $3 where user_id = $1', [u, chips, nyang]);
let nth = 0;
const user = async (nick: string, chips: number, nyang = chips) => {
  const id = (await db.query('insert into auth.users (email, raw_user_meta_data) values ($1, $2) returning id', [`aib${++nth}@sia-world.local`, { nickname: nick }])).rows[0].id as string;
  await db.query('select public._ensure_wallet($1)', [id]);
  await setMoney(id, chips, nyang);
  return id;
};

const err2 = async (uid: string, sql: string) => err(uid, sql);
const nyang = async (u: string) => (await db.query('select chips, nyang, sia_coins from public.wallets where user_id = $1', [u])).rows[0] as Row;
const host = await user('방장', 7000, 50000);
const rich = await user('냥부자', 100, 900000);
await user('냥둘째', 100, 600000);
const poor = await user('가난', 900000, 4000);

const room = await as(host, `select public.create_room('gostop', '', '', 100, 'tiger') r`);
let s = await seats(room);
ok(s.length === 3 && s[0].user_id === host && s.slice(1).every((x) => !x.user_id), `자리 3개: 나 + AI 2 (${s.length})`);
ok(s[1].ai_user === rich && Number(s[1].ai_stack) === 900000 && Number(s[2].ai_stack) === 600000, 'AI 자리 = 냥 랭킹 순 (칩이 아니라)');
ok(/not enough money/.test(await err2(poor, `select public.create_room('gostop', '', '', 100, 'ox')`)), '칩이 많아도 냥이 모자라면 방을 못 만든다');
ok(/not enough money/.test(await err2(poor, `select public.join_room('${room}', '', 'ox')`)), '냥이 모자라면 못 들어온다');

ok((await round(host, room, { 0: 1200, 1: -600, 2: -600 })) === 1, '한 판 시작 · 정산');
let w = await nyang(host);
ok(Number(w.nyang) === 51200 && Number(w.chips) === 7000, `정산은 냥으로 (냥 ${w.nyang} · 칩 ${w.chips})`);
ok(Number(w.sia_coins) >= 0 && (await db.query(`select count(*)::int r from public.sia_coin_logs where user_id = $1 and game = 'gostop'`, [host])).rows.length === 1, '코인 기록을 읽을 수 있다');
const marks = await one(`select count(*)::int r from public.play_marks where user_id = $1 and game = 'gostop'`, [host]);
const coins = await one(`select count(*)::int r from public.sia_coin_logs where user_id = $1 and game = 'gostop'`, [host]);
ok(marks + coins >= 1, `판 기록이 gostop 으로 남는다 (표시 ${marks} · 코인 ${coins})`);
await round(host, room, { 0: 0, 1: 0, 2: 0 });
ok((await one(`select round_no r from public.game_rooms where id = $1`, [room])) === 2 && Number((await nyang(host)).nyang) === 51200, '나가리: 돈은 그대로');
await svc('select public.apply_round_result($1, $2, $3) r', [room, 2, JSON.stringify({ 0: 5000 })]).catch(() => null);
ok(Number((await nyang(host)).nyang) === 51200, '같은 판을 두 번 정산하지 않는다');

ok((await one(`select public._ai_min('gostop', 100) r`)) == 600 && (await one(`select public._ai_min('matgo', 100) r`)) == 700 && (await one(`select public._ai_min('holdem', 100) r`)) == 200, 'AI 최소 돈: 고스톱 6배, 맞고 7배 · 홀덤 2배 그대로');
await db.query('update public.room_seats set ai_stack = 599 where room_id = $1 and seat_no = 1', [room]);
await round(host, room, { 0: 0, 1: 0, 2: 0 });
s = await seats(room);
ok(s[1].ai_user !== rich && Number(s[1].ai_stack) >= 600, `오링난 AI 는 다음 판에 바뀐다 (${s[1].nickname} ${s[1].ai_stack})`);

const g2 = await user('손님', 0, 30000);
const g3 = await user('손님둘', 0, 30000);
const g4 = await user('손님셋', 0, 30000);
await as(g2, `select public.join_room('${room}', '', 'ox') r`);
await as(g3, `select public.join_room('${room}', '', 'rabbit') r`);
ok((await seats(room)).filter((x) => x.user_id).length === 3, '사람 셋까지 앉는다');
ok((await err2(g4, `select public.join_room('${room}', '', 'pig')`)) !== '', '넷째는 못 앉는다');

// 무료 충전: 냥 방에 앉아 있으면 그 방의 입장 기준까지
await setMoney(g2, 0, 100);
await as(g2, `select public.refill('nyang', 0) r`).catch((e) => ok(false, `충전 ${(e as Error).message}`));
ok(Number((await nyang(g2)).nyang) > 100, '냥 무료 충전');

// 여닫기
await db.exec(`update public.app_settings set value = 'false'::jsonb where key = 'game_open:gostop'`);
ok(/game closed/.test(await err2(g4, `select public.create_room('gostop', '', '', 100, 'pig')`)), '고스톱을 닫으면 방을 못 만든다');
ok((await err2(g4, `select public.create_room('matgo', '', '', 100, 'pig')`)) === '', '맞고는 따로 열려 있다');
await db.exec(`update public.app_settings set value = 'true'::jsonb where key = 'game_open:gostop'`);
await db.exec(`update public.app_settings set value = 'false'::jsonb where key = 'game_open:casino'`);
ok((await err2(g4, `select public.create_room('gostop', '', '', 100, 'pig')`)) === '', '카지노를 닫아도 고스톱은 열려 있다');
await db.exec(`update public.app_settings set value = 'true'::jsonb where key = 'game_open:casino'`);
ok((await seats(await as(rich, `select public.create_room('matgo', '', '', 100, 'cat') r`).catch(() => as(rich, `select public.create_room('matgo', '', '', 100, 'dog') r`)))).length === 2, '맞고 자리 2개 그대로');
const pk = await as(poor, `select public.create_room('poker', '', '', 100, 'dog') r`);
ok((await seats(pk)).length === 4, '포커 자리 4개 그대로');
ok(/bad game/.test(await err2(poor, `select public.create_room('zzz', '', '', 100, 'dog')`)), '모르는 게임은 거절');

for (const f of [`_card_open_id('gostop')`, `_card_currency('gostop')`, `_ai_min('gostop', 100)`, `_balance('${host}', 'gostop')`, `begin_round('${room}')`, `apply_round_result('${room}', 9, '{}')`, `_card_create_room_unchecked('gostop', '', '', 100, 'ox')`])
  ok(/permission denied/.test(await err2(host, `select public.${f}`)), `직접 못 부름: ${f}`);
ok(/permission denied/.test(await err(null, `select public.create_room('gostop', '', '', 100, 'ox')`, [], 'anon')), '로그인 없이 create_room 못 부름');

console.log(`\n${checks - fails}/${checks} 통과`);
if (fails) process.exit(1);
