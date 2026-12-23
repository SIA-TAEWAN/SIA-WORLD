/**
 * 오픈빌리지 추가 기능의 SQL (*_ov_week_ranking.sql · *_ov_trophy_load.sql) 을 실제 Postgres(PGlite)에서 확인한다 (모든 마이그레이션을 올린 뒤).
 * 이번 주 서리왕 · 잡기왕 뷰, ov_load 의 trophy(다른 게임 기록) · names(땅에 나오는 사람들), 규칙(_shared/openvillage)이 만든 상태가 ov_commit → ov_load 로 그대로 돌아오는지.
 *
 *   node --experimental-strip-types scripts/pg-ov-fun.ts <pg 폴더> [마이그레이션 폴더]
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


import { DAY, HOUR, TROPHY_NEED, kstWeek } from '../supabase/functions/_shared/openvillage/data.ts';
import { newProfile, type GameState } from '../supabase/functions/_shared/openvillage/rules.ts';
import { runAction } from '../supabase/functions/_shared/openvillage/action.ts';
import { cleanProfile, cleanWorld } from '../supabase/functions/_shared/openvillage/state-json.ts';

const a = await signUp('ovalpha'), b = await signUp('ovbeta'), c = await signUp('ovgamma'), admin = await signUp('ovchief');
await db.query('update public.profiles set is_admin = true where id = $1', [admin]);
await db.query(`insert into public.app_settings (key, value) values ('game_open:openvillage', 'true'::jsonb) on conflict (key) do update set value = 'true'::jsonb`);

const LOAD = 'select public.ov_load($1) as r';
const COMMIT = 'select public.ov_commit($1, $2, $3, $4, $5, 0, null, null) as r';
/** Edge Function 처럼: 읽기 → 규칙 → 저장 (service role) */
let seq = 0;
async function act(uid: string, action: string, args: unknown[] = [], edit?: (s: GameState) => void) {
  const l = await one(LOAD, [uid]);
  const t = Number(l.now);
  const s: GameState = { me: uid, profile: cleanProfile(l.state, t), world: cleanWorld(l.world) };
  edit?.(s);
  const tr = l.trophy ?? {};
  const r = runAction(s, action, args, t, { newId: () => `pg${++seq}`, trophy: tr });
  await one(COMMIT, [uid, l.version, JSON.stringify(r.state.profile), l.worldVersion, JSON.stringify(r.state.world)]);
  return { r, t, loaded: l };
}
const sortJson = (v: unknown): unknown =>
  Array.isArray(v) ? v.map(sortJson) : v && typeof v === 'object' ? Object.fromEntries(Object.keys(v as object).sort().map((k) => [k, sortJson((v as Record<string, unknown>)[k])])) : v;
const same = (x: unknown, y: unknown) => JSON.stringify(sortJson(x)) === JSON.stringify(sortJson(y));

// ---- 1. ov_load: trophy (다른 게임 기록) ----
let l = await one(LOAD, [a]);
ok(same(l.trophy, { dodgeChamps: 0, dodgeHard: 0, siegeStars: 0, siegeRating: 0 }), '다른 게임을 안 했으면 trophy 는 모두 0');
ok(['now', 'state', 'version', 'world', 'worldVersion', 'nickname', 'admin', 'names', 'plays', 'coins'].every((k) => k in l), 'ov_load 의 옛 값들은 그대로 있다');
await db.query(`insert into public.dodge_profiles (user_id, league) values ($1, $2)`, [a, JSON.stringify({ easy: { cleared: 8, champs: 2, games: 20 }, hard: { cleared: 8, champs: 1, games: 9 } })]);
await db.query(`insert into public.siege_profiles (user_id, total_stars, rating, wins) values ($1, 20, 1150, 3)`, [a]);
await db.query(`insert into public.dodge_profiles (user_id, league) values ($1, $2)`, [b, JSON.stringify({ normal: { cleared: 3, champs: 0, games: 4 }, hard: { champs: 'x' } })]);
await db.query(`insert into public.siege_profiles (user_id, total_stars, rating) values ($1, 14, 1000)`, [b]);
l = await one(LOAD, [a]);
ok(same(l.trophy, { dodgeChamps: 3, dodgeHard: 1, siegeStars: 20, siegeRating: 1150 }), `피구 우승 수(쉬움 2 + 어려움 1) · 공성 별 · 대전 점수를 읽는다 (${JSON.stringify(l.trophy)})`);
ok(Object.values(TROPHY_NEED).every((n) => n.ok(l.trophy)), '이 기록이면 트로피 4종을 모두 놓을 수 있다');
const lb = await one(LOAD, [b]);
ok(same(lb.trophy, { dodgeChamps: 0, dodgeHard: 0, siegeStars: 14, siegeRating: 0 }), `우승이 없고 대전을 안 했으면 0 (이상한 값도 0) (${JSON.stringify(lb.trophy)})`);
ok(!Object.values(TROPHY_NEED).some((n) => n.ok(lb.trophy)), '이 기록이면 하나도 못 놓는다');

// ---- 2. 규칙으로 한 바퀴: 짓기 → 트로피 장식 → 저장한 것이 그대로 읽힌다 ----
await act(a, 'state');
const built = await act(a, 'build', ['house', 0, 0], (s) => { s.profile.money = 100000; });
ok(typeof built.r.out.id === 'string', '집을 지었다');
const deco = await act(a, 'deco', ['dodgegold', 1, 1]);
ok(typeof deco.r.out.id === 'string' && deco.r.state.profile.dev === 6, '조건을 채운 a 는 피구 황금 우승컵을 놓는다 (발전도 +6)');
l = await one(LOAD, [a]);
ok(same(cleanWorld(l.world), deco.r.state.world) && same(cleanProfile(l.state, Number(l.now)), deco.r.state.profile), '규칙이 저장한 땅 · 내 상태가 jsonb 를 거쳐 그대로 돌아온다');
await act(b, 'build', ['house', 5, 5], (s) => { s.profile.money = 100000; });
let refused = '';
try { await act(b, 'deco', ['siegeflag', 6, 6]); } catch (e) { refused = (e as Error).message; }
ok(refused === 'need trophy', `조건을 못 채운 b 는 거절 (${refused})`);
ok(Number((await one('select dev as r from public.ov_profiles where user_id = $1', [a]))) === 6, 'ov_profiles.dev (랭킹용) 도 6');

// ---- 3. 새 필드가 있는 땅: names 에 건물이 없는 사람들도 ----
const now = Date.now();
const week = kstWeek(now);
await act(a, 'state', [], (s) => {
  const w = s.world;
  const house = Object.values(w.items).find((p) => p.o === a && p.t === 'house')!;
  house.heist = { by: c, at: now, n: 1, res: 'money' };      // c 는 건물이 없다
  house.marks = [{ by: admin, k: 'heart', t: now }];
  w.week = { key: week, seori: { [a]: 3, [b]: 1, [admin]: 5, ghost: 9 }, caught: { [b]: 2, [c]: 1 }, robbed: { [a]: 1 } };
  w.wanted = { uid: b, key: week, n: 4 };
  w.coop = { id: 'festpg', x: 20, y: 20, need: { m: 10, w: 1, s: 1 }, got: { m: 0, w: 0, s: 0 }, donors: { [c]: 5 }, start: now };
  w.event = { day: Math.floor((now + 9 * HOUR) / DAY), k: 'gold', x: 9, y: 9, by: c };
  for (const u of [a, b, c, admin]) w.seen[u] = now;
});
l = await one(LOAD, [b]);
ok([a, b, c, admin].every((u) => typeof l.names[u] === 'string'), `names: 주인 · 도둑 · 흔적 · 기부자 · 수배 · 서리 기록의 사람들 (${Object.keys(l.names).length}명)`);
ok(!('ghost' in l.names), '없는 사람은 names 에 없다');
const w3 = cleanWorld(l.world);
ok(w3.wanted?.uid === b && w3.coop?.id === 'festpg' && w3.event?.by === c && Object.values(w3.items).some((p) => p.heist?.by === c && p.marks?.[0].by === admin), '새 필드(수배 · 축제탑 · 이벤트 · 서리 중 · 흔적)가 저장되고 읽힌다');

// ---- 4. 이번 주 서리왕 · 잡기왕 뷰 ----
ok(Number(await one('select public._ov_week_now() as r')) === week, `_ov_week_now() = 규칙의 kstWeek (${week})`);
const rows = async (uid: string, view: string): Promise<Row[]> => {
  await db.exec(`reset role; select set_config('request.jwt.claim.sub', '${uid}', false); set role authenticated`);
  try { return (await db.query(`select user_id, nickname, n, place, total from public.${view} order by place`)).rows as Row[]; } finally { await db.exec('reset role'); }
};
let sr = await rows(b, 'ov_week_seori');
ok(sr.length === 2 && sr[0].user_id === a && sr[0].n === 3 && sr[0].place === 1 && sr[1].user_id === b && sr[1].n === 1 && sr[1].total === 2 && sr[0].nickname === 'ovalpha',
  `서리왕: a 3번 · b 1번 (관리자 5번과 없는 사람은 빠진다) ${JSON.stringify(sr.map((x) => [x.nickname, x.n, x.place]))}`);
let cr = await rows(a, 'ov_week_caught');
ok(cr.length === 2 && cr[0].user_id === b && cr[0].n === 2 && cr[1].user_id === c && cr[1].total === 2, `잡기왕: b 2번 · c 1번 ${JSON.stringify(cr.map((x) => [x.nickname, x.n]))}`);
await db.exec('set role anon');
const anonN = Number(((await db.query('select count(*) as r from public.ov_week_seori')).rows as Row[])[0].r);
await db.exec('reset role');
ok(anonN === 2, '로그인하지 않아도 읽을 수 있다 (anon)');
// 3일 넘게 안 들어온 사람은 뺀다
await db.query(`update public.ov_world set state = jsonb_set(state, array['seen', $1::text], to_jsonb($2::bigint)) where id = 1`, [b, now - 4 * DAY]);
sr = await rows(a, 'ov_week_seori');
cr = await rows(a, 'ov_week_caught');
ok(sr.length === 1 && sr[0].user_id === a && sr[0].total === 1 && cr.length === 1 && cr[0].user_id === c, '3일 넘게 들어오지 않은 사람(폐가)은 빠진다');
await db.query(`update public.ov_world set state = jsonb_set(state, array['seen', $1::text], to_jsonb($2::bigint)) where id = 1`, [b, now]);
// 지난 주 기록이 남아 있으면 빈 판
await db.query(`update public.ov_world set state = jsonb_set(state, '{week,key}', to_jsonb($1::int)) where id = 1`, [week - 1]);
ok((await rows(a, 'ov_week_seori')).length === 0 && (await rows(a, 'ov_week_caught')).length === 0, '주가 바뀐 뒤 아직 아무도 안 들어왔으면 (지난 주 기록) 빈 판');
// 이상한 값이 들어 있어도 뷰가 죽지 않는다
await db.query(`update public.ov_world set state = jsonb_set(jsonb_set(state, '{week,key}', to_jsonb($1::int)), '{week,seori}', $2::jsonb) where id = 1`, [week, JSON.stringify({ [a]: 'x', [b]: -1, [c]: 2.5, [admin]: 1 })]);
ok((await rows(a, 'ov_week_seori')).length === 0, '숫자가 아닌 값 · 음수 · 소수는 건너뛴다');
await db.query(`update public.ov_world set state = state - 'week' where id = 1`);
ok((await rows(a, 'ov_week_seori')).length === 0 && (await rows(a, 'ov_week_caught')).length === 0, 'week 가 없는 옛 땅에서도 빈 판 (오류 없음)');
// 옛 발전도 랭킹은 그대로
const dv = await rows(a, 'ov_week_seori').then(async () => {
  await db.exec(`reset role; select set_config('request.jwt.claim.sub', '${a}', false); set role authenticated`);
  try { return (await db.query('select user_id, dev, place from public.ov_ranking order by place')).rows as Row[]; } finally { await db.exec('reset role'); }
});
ok(dv.length === 1 && dv[0].user_id === a && dv[0].dev === 6, 'ov_ranking (발전도) 은 그대로');

// ---- 5. 권한 ----
ok((await err(a, 'select count(*) as r from public.ov_world')).includes('permission denied'), '기기는 땅 표를 직접 못 읽는다');
ok((await err(a, LOAD, [a])).includes('permission denied'), '기기는 ov_load 를 못 부른다 (service role 만)');
ok((await err(a, `insert into public.ov_week_seori (user_id) values ('${a}')`)) !== '', '뷰에 쓸 수 없다');

// ---- 6. 해피코인: 새 동작으로 지갑이 바뀌지 않는다 ----
const coins = (u: string) => one('select sia_coins as r from public.wallets where user_id = $1', [u]);
const before = Number(await coins(a));
await act(a, 'state');
ok(Number(await coins(a)) === before && Number((await one('select count(*) as r from public.sia_coin_logs where user_id = $1', [a]))) === 0, '트로피 · 서리 기록으로 해피코인이 생기지 않는다');
void newProfile;

console.log(`\n${checks - fails}/${checks} 통과`);
process.exit(fails ? 1 : 0);
