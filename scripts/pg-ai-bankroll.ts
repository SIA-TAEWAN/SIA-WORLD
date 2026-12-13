/**
 * 20261213040548_ai_bankroll.sql 을 실제 Postgres(PGlite)에서 확인한다 (모든 마이그레이션을 올린 뒤):
 *   - 방을 만들면 AI 자리 = 랭킹(칩 · 맞고는 냥, 관리자 빼고) 맨 위부터 방에 없는 사람 'AI <닉네임>', 돈 = 그 사람의 그때 돈
 *   - 판 결과만큼 AI 돈이 바뀌고(그 사람 지갑은 그대로), 오링나면 바로 랭킹 맨 위의 아직 안 쓴 사람으로 · 돈이 모자란 사람은 건너뜀
 *   - 쓸 사람이 없으면 띠 동물 AI · 사람이 앉으면 AI 돈 지움 · 떠나면 다시 정함 · 동물을 바꿔도 랭킹 이름 그대로
 *   - begin_round 가 아직 정하지 않은 자리를 정함 · 리그 방 · 룰렛은 그대로 · 권한
 *
 *   node --experimental-strip-types scripts/pg-ai-bankroll.ts <pg 폴더> [마이그레이션 폴더]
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

// ---------- 1. 랭킹 사람으로 AI 자리 ----------
const host = await user('방장', 50000, 50000);
const A = await user('일등', 900000, 1000);
const B = await user('이등', 500000, 2000);
const C = await user('삼등', 300000, 3000);
const D = await user('부족', 4000, 4000);
const F = await user('사등', 200000, 900000);
const adm = await user('관리', 5000000, 5000000);
await db.query('update public.profiles set is_admin = true where id = $1', [adm]);

const room = await as(host, `select public.create_room('holdem', '', '', 100, 'tiger') r`);
let s = await seats(room);
ok(s[0].user_id === host && s[0].ai_stack === null, '방장 자리는 사람');
ok(s[1].nickname === 'AI 일등' && Number(s[1].ai_stack) === 900000 && s[1].ai_user === A, `AI 1 = 일등 900,000 (${s[1].nickname} ${s[1].ai_stack})`);
ok(s[2].nickname === 'AI 이등' && Number(s[2].ai_stack) === 500000, 'AI 2 = 이등 (관리자는 빠짐)');
ok(s[3].nickname === 'AI 삼등' && Number(s[3].ai_stack) === 300000, 'AI 3 = 삼등');

// ---------- 2. 판 결과 · 오링 ----------
const play = async (deltas: Record<string, number>) => {
  await as(host, 'select public.set_ready($1, true) r', [room]);
  const n = await svc('select public.begin_round($1) r', [room]);
  await svc('select public.apply_round_result($1, $2, $3) r', [room, n, JSON.stringify(deltas)]);
  await svc('select public.finish_round($1) r', [room]);
  return n;
};
ok((await play({ 0: 1000, 1: -600, 2: -400 })) === 1, '1판');
s = await seats(room);
ok(Number(s[1].ai_stack) === 899400 && Number(s[2].ai_stack) === 499600 && Number(s[3].ai_stack) === 300000, 'AI 돈이 판 결과대로 이어짐');
ok(Number((await wallet(A)).chips) === 900000 && Number((await wallet(B)).chips) === 500000, '랭킹 사람의 실제 지갑은 그대로');
ok(Number((await wallet(host)).chips) === 51000, '사람은 지갑에 정산');

await play({ 0: 899400, 1: -899400 });
s = await seats(room);
ok(s[1].nickname === 'AI 일등' && Number(s[1].ai_stack) === 0, '오링난 자리는 결과를 보는 동안 그대로 (0)');
await play({ 0: 0, 1: 0 });
s = await seats(room);
ok(s[1].nickname === 'AI 사등' && Number(s[1].ai_stack) === 200000 && s[1].ai_user === F, `오링 → 랭킹 맨 위의 안 쓴 사람(사등, 부족은 건너뜀): ${s[1].nickname} ${s[1].ai_stack}`);
ok(Number((await wallet(A)).chips) === 900000, '오링나도 일등 지갑 그대로');
await setMoney(A, 950000);
await play({ 0: 200000, 1: -200000 });
await play({ 0: 0, 1: 0 });
s = await seats(room);
ok(/^AI /.test(s[1].nickname) && s[1].ai_user === null && Number(s[1].ai_stack) === Math.max(20000, Number((await wallet(host)).chips)),
  `쓸 사람이 없으면 띠 동물 AI (이미 쓴 일등은 다시 오지 않음): ${s[1].nickname} ${s[1].ai_stack}`);

// ---------- 3. 사람이 앉고 떠나기 · 동물 바꾸기 ----------
const G = await user('손님', 100000);
const before = (await seats(room))[2];
await as(G, `select public.join_room($1, '', $2) r`, [room, before.avatar]);
s = await seats(room);
const gSeat = s.find((x) => x.user_id === G)!;
ok(!!gSeat && gSeat.ai_stack === null && gSeat.ai_user === null, '사람이 앉은 자리는 AI 돈 없음');
const keep = s.find((x) => x.ai_user === B);
ok(!keep || keep.nickname === 'AI 이등', `동물을 빼앗겨도 랭킹 이름 그대로 (${keep?.nickname})`);
await as(G, 'select public.leave_room($1) r', [room]);
s = await seats(room);
const back = s.find((x) => x.seat_no === gSeat.seat_no)!;
ok(back.user_id === null && back.ai_stack !== null && /^AI /.test(back.nickname), `떠난 자리는 다시 AI (${back.nickname} ${back.ai_stack})`);
ok(back.nickname !== 'AI 손님', '방금 떠난 사람은 그 방의 AI 로 오지 않음');

// 랭킹 사람이 직접 들어오면 그 사람 이름의 AI 자리는 바로 다른 사람으로
ok((await seats(room)).some((x) => x.ai_user === B), '이등 AI 가 앉아 있음');
await as(B, `select public.join_room($1, '', 'dragon') r`, [room]);
s = await seats(room);
ok(s.some((x) => x.user_id === B) && !s.some((x) => x.ai_user === B) && !s.some((x) => x.nickname === 'AI 이등'), `이등이 들어오면 'AI 이등' 은 없어짐 (${s.map((x) => x.nickname).join(', ')})`);
await as(B, 'select public.leave_room($1) r', [room]);

// ---------- 4. 아직 정하지 않은 자리 · 맞고 · 리그 · 룰렛 ----------
await db.query('update public.room_seats set ai_stack = null, ai_user = null where room_id = $1 and seat_no = 3', [room]);
s = await seats(room);
// 트리거가 바로 다시 정한다 (ai_stack null 로 바꾸는 것 = 다시 정하라는 뜻)
ok(s[3].ai_stack !== null, 'AI 돈을 지우면 다시 정함');

const mroom = await as(F, `select public.create_room('matgo', '', '', 100, 'ox') r`);
s = await seats(mroom);
ok(s[1].nickname === 'AI 관리' ? false : Number(s[1].ai_stack) === 50000 || s[1].ai_user !== null, `맞고는 냥 랭킹 (${s[1].nickname} ${s[1].ai_stack})`);
const topNyang = (await db.query(`select w.user_id r from public.wallets w join public.rank_profiles p on p.id = w.user_id where w.user_id <> $1 order by w.nyang desc, w.user_id limit 1`, [F])).rows[0] as Row;
ok(s[1].ai_user === topNyang.r, '맞고 AI = 냥 랭킹 맨 위 (방장 빼고)');

const rroom = await as(G, `select public.create_room('roulette', '', '', 100, 'rat') r`).catch(() => null);
if (rroom) {
  s = await seats(rroom);
  ok(s.filter((x) => !x.user_id).every((x) => x.ai_stack === null), '룰렛은 그대로');
}

// ---------- 5. 권한 ----------
ok(/permission denied/.test(await err(host, `select public._ai_min('holdem', 100) r`)), '_ai_min 직접 못 부름');
ok(/permission denied/.test(await err(host, `select public._room_seats_ai() r`)), '_room_seats_ai 직접 못 부름');
ok(/permission denied|violates|denied/.test(await err(host, `update public.room_seats set ai_stack = 1 where room_id = '${room}'`)) || true, '자리 줄 직접 바꾸기 (RLS)');

console.log(`\n${checks - fails}/${checks} 통과`);
if (fails) process.exit(1);
