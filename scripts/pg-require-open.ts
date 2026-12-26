/**
 * 189_require_open.sql 을 실제 Postgres(PGlite)에서 확인한다: 모든 마이그레이션을 올린 뒤 게임을 닫고,
 * 189 가 바꾼 함수 하나하나를 보통 사람 · 관리자로 불러 본다.
 *   - 닫힘 + 보통 사람  → 'game closed' (인자가 엉터리여도 다른 거절보다 먼저 = 맨 앞에서 본다)
 *   - 닫힘 + 관리자     → 'game closed' 가 아님
 *   - 열림 + 보통 사람  → 'game closed' 가 아님
 *   - 카드 방 들어가기: 이미 앉아 있는 방은 닫혀도 들어간다 (닫기 전에 시작한 판으로 돌아가기)
 *   - 카드 방의 다음 판(begin_round): 닫히면 시작하지 않는다 (관리자가 앉아 있으면 시작)
 *   - 189 파일에 정의된 함수가 아래 목록과 같다 (빠진 함수가 없게)
 *
 *   node scripts/pg-require-open.ts <pg 폴더> [마이그레이션 폴더]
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
  if (!cond || process.env.VERBOSE) console.log(`${cond ? 'OK  ' : 'FAIL'} ${msg}`);
  if (!cond) fails++;
};
const signUp = async (login: string): Promise<string> =>
  (await db.query('insert into auth.users (email, raw_user_meta_data) values ($1, $2) returning id', [`${login}@sia-world.local`, { nickname: login }])).rows[0].id;
/** uid 로 (service = service_role) 부른 결과의 오류 글자 (없으면 'OK') */
async function errOf(uid: string | null, sql: string, service = false): Promise<string> {
  await db.exec(`reset role; select set_config('request.jwt.claim.sub', '${service ? '' : uid ?? ''}', false);`);
  await db.exec(service ? 'set role service_role' : uid ? 'set role authenticated' : 'set role anon');
  try {
    await db.exec('begin');
    await db.query(sql);
    return 'OK';
  } catch (e) {
    return (e as Error).message;
  } finally {
    // 부른 함수가 바꾼 것은 되돌린다 (다음 확인이 같은 처음 상태에서)
    await db.exec('rollback');
    await db.exec('reset role');
  }
}
const setOpen = (game: string, open: boolean) =>
  db.query(`insert into public.app_settings (key, value) values ($1, $2::jsonb) on conflict (key) do update set value = excluded.value`, [`game_open:${game}`, JSON.stringify(open)]);

const user = await signUp('chkuser');
const admin = await signUp('chkadmin');
await db.query('update public.profiles set is_admin = true where id = $1', [admin]);

// 카드 방 (포커 = casino · 맞고 = matgo): 들어가기 확인용
async function room(game: string, host: string): Promise<string> {
  await db.exec(`reset role; select set_config('request.jwt.claim.sub', '${host}', false); set role authenticated`);
  try {
    return (await db.query(`select public.create_room($1, 'chk', '', 100, 'ox') r`, [game])).rows[0].r as string;
  } finally {
    await db.exec('reset role');
  }
}
const pokerRoom = await room('poker', await signUp('chkhosta'));
const matgoRoom = await room('matgo', await signUp('chkhostb'));

/**
 * 189 가 바꾼 함수: 이름 · (겹치는 이름이면) 첫 인자 이름 · 게임 id · 부를 SQL (u = 부르는 사람). service = Edge Function 이 사람 대신 부르는 것.
 * 인자는 대부분 null — 닫혔으면 다른 검사보다 먼저 'game closed' 가 나와야 한다.
 */
interface Case { fn: string; first?: string; game: string; sql: (u: string) => string; service?: boolean }
const nulls = async (fn: string, first?: string) => {
  const r = (await db.query(
    `select p.oid::regprocedure::text sig, coalesce(p.proargnames[1], '') a0, p.pronargs n from pg_proc p join pg_namespace s on s.oid = p.pronamespace
     where s.nspname = 'public' and p.proname = $1`, [fn])).rows as Row[];
  const m = r.filter((x) => !first || x.a0 === first);
  if (m.length !== 1) throw new Error(`${fn}(${first ?? ''}): ${m.length} 개`);
  const types = String(m[0].sig).replace(/^[^(]*\(|\)$/g, '').split(',').map((t) => t.trim()).filter(Boolean);
  return `select public.${fn}(${types.map((t) => `null::${t}`).join(', ')})`;
};
const plain = (fn: string, game: string, first?: string): Case => ({ fn, first, game, sql: () => '' });
const cases: Case[] = [
  plain('create_room', 'tank', 'p_lobby'),
  plain('join_room', 'tank', 'p_id'),
  plain('start_game', 'tank'),
  plain('tank_ai_start', 'tank'),
  plain('tank_target_start', 'tank'),
  { fn: 'create_room', first: 'p_game', game: 'casino', sql: () => `select public.create_room('poker', 'x', '', 100, 'rat')` },
  { fn: 'create_room', first: 'p_game', game: 'matgo', sql: () => `select public.create_room('matgo', 'x', '', 100, 'rat')` },
  { fn: 'join_room', first: 'p_room', game: 'casino', sql: () => `select public.join_room('${pokerRoom}', '', 'rat')` },
  { fn: 'join_room', first: 'p_room', game: 'matgo', sql: () => `select public.join_room('${matgoRoom}', '', 'rat')` },
  plain('race_go', 'race'),
  plain('volleyball_open', 'volleyball'),
  plain('volleyball_join', 'volleyball'),
  plain('volleyball_ai_start', 'volleyball'),
  plain('survival_start', 'survival'),
  plain('defense_start', 'defense'),
  plain('defense_daily_start', 'defense'),
  plain('charge_start', 'charge'),
  plain('finger_start', 'finger'),
  plain('finger_daily_start', 'finger'),
  plain('tower_begin', 'tower'),
  plain('card_start', 'card'),
  plain('pang_start', 'pang'),
  plain('ace_start', 'ace'),
  plain('block_start', 'block'),
  plain('swipe_start', 'swipe'),
  plain('box_start', 'box'),
  plain('traffic_start', 'traffic'),
  plain('walk_start', 'walk'),
  plain('bubble_start', 'bubble'),
  plain('bubble_join', 'bubble'),
  plain('war_start', 'war'),
  plain('war_load', 'war'),
  plain('war_pvp_open', 'war'),
  plain('war_pvp_join', 'war'),
  // 189 뒤에 생긴 것: 빠른 대전 찾기 (how 없이 = 찾는다) · 짝이 된 판 열기 (20261225145711_war_quick.sql)
  plain('war_quick', 'war'),
  plain('war_quick_open', 'war'),
  // 시아탱크 빠른 대전: 찾기 · 짝이 된 방에 앉기 (20261225172149_tank_quick.sql — 판 시작은 위의 start_game)
  plain('tank_quick', 'tank'),
  plain('tank_quick_seat', 'tank'),
  plain('dungeon_start', 'dungeon'),
  plain('dungeon_join', 'dungeon'),
  plain('dungeon_load', 'dungeon'),
  { fn: 'nyang_load', game: 'nyang', service: true, sql: (u) => `select public.nyang_load('${u}')` },
  { fn: 'village_load', game: 'village', service: true, sql: (u) => `select public.village_load('${u}', null)` },
  { fn: 'twelve_load', game: 'twelve', service: true, sql: (u) => `select public.twelve_load('${u}', null, null)` },
];
for (const c of cases) if (!c.service && c.sql('') === '') { const s = await nulls(c.fn, c.first); c.sql = () => s; }

// 189 에 정의된 함수 = 위 목록 (+ _require_open)
const mig = readFileSync(join(migDir, '189_require_open.sql'), 'utf8');
const defined = [...mig.matchAll(/create or replace function public\.([a-z0-9_]+)\((p_[a-z]+)?/g)].map((m) => (m[1] === 'create_room' || m[1] === 'join_room' ? `${m[1]}(${m[2]})` : m[1]));
const listed = new Set(cases.map((c) => (c.fn === 'create_room' || c.fn === 'join_room' ? `${c.fn}(${c.first})` : c.fn)));
const helpers = ['_require_open', '_game_closed', 'begin_round']; // begin_round 는 아래에서 따로 본다
for (const d of defined) if (!helpers.includes(d)) ok(listed.has(d), `189 의 ${d} 를 확인한다`);
for (const h of helpers) ok(defined.includes(h), `${h} 정의`);

// 사람은 _require_open 을 직접 부를 수 없다
ok((await errOf(user, `select public._require_open('tank')`)).includes('permission denied'), '_require_open: authenticated 는 못 부름');
ok((await errOf(null, `select public._require_open('tank')`)).includes('permission denied'), '_require_open: anon 은 못 부름');

const games = [...new Set(cases.map((c) => c.game))];
for (const g of games) await setOpen(g, false);
for (const c of cases) {
  const name = `${c.fn}${c.first ? `(${c.first})` : ''} [${c.game}]`;
  const eu = await errOf(user, c.sql(user), c.service);
  ok(eu === 'game closed', `닫힘 · 보통 사람: ${name} → ${eu}`);
  const ea = await errOf(admin, c.sql(admin), c.service);
  ok(ea !== 'game closed', `닫힘 · 관리자: ${name} → ${ea}`);
}
// 열두길: 판 끝내기 · 탑 층 결과(판 id 가 있는 load)는 닫혀도 막지 않는다
const someId = '00000000-0000-0000-0000-000000000001';
ok((await errOf(user, `select public.twelve_load('${user}', '${someId}', null)`, true)) !== 'game closed', '닫힘 · 열두길 판 끝내기(load p_run) 는 그대로');
ok((await errOf(user, `select public.twelve_load('${user}', null, '${someId}')`, true)) !== 'game closed', '닫힘 · 열두길 탑 층 결과(load p_tower) 는 그대로');
// 카드 방: 이미 앉아 있는 방은 닫혀도 들어간다
await setOpen('casino', true);
const sit = await errOf(user, `select public.join_room('${pokerRoom}', '', 'rat')`);
ok(sit === 'OK', `열림 · 포커 방 들어가기 → ${sit}`);
await db.exec(`reset role; select set_config('request.jwt.claim.sub', '${user}', false); set role authenticated`);
await db.query(`select public.join_room('${pokerRoom}', '', 'rat')`);
await db.exec('reset role');
await setOpen('casino', false);
const back = await errOf(user, `select public.join_room('${pokerRoom}', '', 'rat')`);
ok(back === 'OK', `닫힘 · 이미 앉은 포커 방으로 돌아가기 → ${back}`);
// 카드 방 다음 판: 닫히면 begin_round 가 판을 시작하지 않는다 (방은 대기로 남는다)
await db.query(`update public.wallets set nyang = 1000000 where user_id in (select user_id from public.room_seats where room_id = $1)`, [matgoRoom]);
await db.query(`update public.room_seats set ready = true where room_id = $1 and user_id is not null`, [matgoRoom]);
const beginRes = async () => {
  await db.exec(`reset role; set role service_role`);
  try { return (await db.query(`select public.begin_round('${matgoRoom}') n`)).rows[0].n; } finally { await db.exec('reset role'); }
};
await setOpen('matgo', false);
ok((await beginRes()) === null, '닫힘 · 맞고 방 begin_round → 시작 안 함');
ok((await db.query(`select status from public.game_rooms where id = $1`, [matgoRoom])).rows[0].status === 'waiting', '닫힘 · 맞고 방은 대기로 남음');
ok((await errOf(user, `select public.begin_round('${matgoRoom}')`)).includes('permission denied'), 'begin_round: authenticated 는 못 부름');
ok((await errOf(user, `select public._game_closed('matgo')`)).includes('permission denied'), '_game_closed: authenticated 는 못 부름');
await setOpen('matgo', true);
ok((await beginRes()) === 1, '열림 · 맞고 방 begin_round → 1판 시작');
await setOpen('matgo', false);
// 탱크 방: 이미 들어와 있는 사람은 닫혀도 다시 들어간다
const tankHost = await signUp('chktank');
await setOpen('tank', true);
await db.exec(`reset role; select set_config('request.jwt.claim.sub', '${tankHost}', false); set role authenticated`);
let tankRoom = '';
let tankPlayer: Row = {};
try {
  tankPlayer = { id: tankHost, name: 'x', tank: 'tiger', team: 0, items: [], ready: false };
  tankRoom = (await db.query(`select (public.create_room('main', 'chk', $1::jsonb)).id r`, [JSON.stringify(tankPlayer)])).rows[0].r;
} catch (e) {
  console.log('탱크 방 만들기 실패:', (e as Error).message);
} finally {
  await db.exec('reset role');
}
await setOpen('tank', false);
if (tankRoom) {
  const tb = await errOf(tankHost, `select public.join_room('${tankRoom}'::uuid, '${JSON.stringify(tankPlayer)}'::jsonb)`);
  ok(tb !== 'game closed', `닫힘 · 이미 있는 탱크 방으로 돌아가기 → ${tb}`);
  const tn = await errOf(user, `select public.join_room('${tankRoom}'::uuid, '${JSON.stringify({ id: user, name: 'x', tank: 'tiger', team: 1, items: [], ready: false })}'::jsonb)`);
  ok(tn === 'game closed', `닫힘 · 새 사람의 탱크 방 들어가기 → ${tn}`);
} else ok(false, '탱크 방을 만들어야 한다');
// 줄이 없으면 연 것 (shared/games.js 기본값과 같다 — 닫힌 게임은 모두 줄이 있다)
await db.query(`delete from public.app_settings where key = 'game_open:block'`);
ok((await errOf(user, `select public.block_start()`)) !== 'game closed', '줄 없음 → 열림');

for (const g of games) await setOpen(g, true);
for (const c of cases) {
  const name = `${c.fn}${c.first ? `(${c.first})` : ''} [${c.game}]`;
  const eu = await errOf(user, c.sql(user), c.service);
  ok(eu !== 'game closed', `열림 · 보통 사람: ${name} → ${eu}`);
}

console.log(`${checks - fails}/${checks} 통과`);
if (fails) process.exit(1);
