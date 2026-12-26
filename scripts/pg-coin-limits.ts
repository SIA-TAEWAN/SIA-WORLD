/**
 * 20261217031117_coin_economy_limits.sql 을 실제 Postgres(PGlite)에서 확인한다 (모든 마이그레이션을 올린 뒤):
 *   - 권한: 새 도우미 함수는 아무도 직접 못 부름
 *   - 판당 코인: 최소 시간에 못 미친 판 · 틱이 모자란 판 · 백발백중은 코인도 '끝낸 판' 표시도 없음, 충분한 판은 줌, 그 게임의 간격, 판 기록이 없는 게임은 그대로
 *   - 밀린 코인: 짧은 판을 건너뛰고 뒤의 판을 줌
 *   - 하루 미션: 모든 게임 합쳐 150, 넘으면 capped, 서바이벌 · 디펜스 25, 과일 40
 *   - 오늘의 도전 1위: 레이스만, 3명 이상일 때만
 *   - 주간리그(카지노 · 퍼즐): 순위에 든 사람이 3명 미만이면 상금 없음 (순위는 적음)
 *
 *   node --experimental-strip-types scripts/pg-coin-limits.ts <pg 폴더> [마이그레이션 폴더]
 *   <pg 폴더> = @electric-sql/pglite ≥ 0.4 를 설치한 폴더 (npm i @electric-sql/pglite)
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
for (const f of readdirSync(migDir).filter((x) => x.endsWith('.sql')).sort()) {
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
let seq = 0;
const signUp = async (): Promise<string> => {
  const login = `coin${++seq}`;
  const id = (await db.query('insert into auth.users (email, raw_user_meta_data) values ($1, $2) returning id', [`${login}@sia-world.local`, { nickname: login }])).rows[0].id;
  // 새 계정 보상 잠금(_reward_lock)에 걸리지 않게 잠금 전에 가입한 것으로 (다시 돌려 보지 않는 게임의 코인 · 순위 상금은 잠긴 계정에 안 나온다)
  await db.query(`update public.profiles set created_at = timestamptz '2026-12-01 00:00:00+00' where id = $1`, [id]);
  return id;
};
const one = async (sql: string, params: unknown[] = []): Promise<any> => ((await db.query(sql, params)).rows as Row[])[0]?.r;
async function err(uid: string, sql: string): Promise<string> {
  await db.exec(`reset role; select set_config('request.jwt.claim.sub', '${uid}', false); set role authenticated`);
  try {
    await db.query(sql);
    return '';
  } catch (e) {
    return (e as Error).message;
  } finally {
    await db.exec('reset role');
  }
}
const coins = async (u: string) => Number(await one('select sia_coins r from public.wallets where user_id = $1', [u]) ?? 0);
const grant = (u: string, game: string, ref: string) => one('select public._grant_sia_coin($1, $2, $3) r', [u, game, ref]);
const logs = async (u: string) => Number(await one('select count(*)::int r from public.sia_coin_logs where user_id = $1', [u]));
const marks = async (u: string) => Number(await one('select count(*)::int r from public.play_marks where user_id = $1', [u]));
/** 방금 받은 코인을 오래전 일로 (간격에 걸리지 않게) */
const age = (u: string) => db.query(`update public.sia_coin_logs set created_at = created_at - interval '10 minutes' where user_id = $1`, [u]);
/** 판 하나: secs 초 걸려 방금 끝남 */
const walkRun = (u: string, secs: number, ticks: number) => one(
  `insert into public.walk_runs (user_id, stage, seed, character, started_at, finished_at, result, ticks)
   values ($1, 1, 1, 'rat', now() - make_interval(secs => $2), now(), 'fail', $3) returning id::text r`, [u, secs, ticks]);
const warRun = (u: string, secs: number, ago = 0) => one(
  `insert into public.war_runs (user_id, difficulty, side, general, seed, started_at, finished_at, result, why, turns)
   values ($1, 'easy', 0, 'rat', 1, now() - make_interval(secs => $2::int + $3::int), now() - make_interval(secs => $3::int), 'lose', 'resign', 1) returning id::text r`, [u, secs, ago]);

// ---------- 1. 권한 ----------
const u = await signUp();
for (const f of ["_coin_min_sec('walk')", "_coin_play_ok(auth.uid(), 'walk', 'run:x')", '_mission_day_cap()', '_mission_day_left(auth.uid(), current_date)', "_mission_pay('box')",
  '_prize_min_players()', '_daily_top_games()', "_grant_sia_coin(auth.uid(), 'walk', 'x')"]) {
  ok(/permission denied/.test(await err(u, `select public.${f}`)), `authenticated 는 ${f} 거절`);
}

// ---------- 2. 판당 코인 ----------
ok((await grant(u, 'walk', 'run:' + await walkRun(u, 5, 300))) === false, '산책: 5초 판은 코인 없음');
ok((await grant(u, 'walk', 'run:' + await walkRun(u, 40, 0))) === false, '산책: 40초 기다렸어도 빈 기록(0틱)은 코인 없음');
ok((await logs(u)) === 0 && (await marks(u)) === 0, '짧은 판은 코인 기록도 끝낸 판 표시도 없음');
ok((await grant(u, 'walk', 'run:' + await walkRun(u, 40, 2400))) === true && (await coins(u)) === 1, '산책: 40초 · 2400틱 판은 1코인');
const again = await walkRun(u, 40, 2400);
ok((await grant(u, 'walk', 'run:' + again)) === false && (await marks(u)) === 1, '바로 이어진 판은 간격에 걸림 (끝낸 판 표시는 남음)');
await db.query(`update public.sia_coin_logs set created_at = now() - interval '17 seconds' where user_id = $1`, [u]);
ok((await grant(u, 'walk', 'run:' + again)) === false, '산책: 17초 뒤에도 아직 (간격 20초)');
ok((await grant(u, 'matgo', 'room:1')) === true, '판 기록이 없는 게임은 17초 뒤면 줌 (간격 15초 그대로)');
await age(u);
ok((await grant(u, 'walk', 'run:' + again)) === true, '간격이 지나면 줌');
await age(u);
ok((await grant(u, 'target', '1')) === false, '백발백중은 코인 없음');
ok((await grant(u, 'walk', 'run:not-a-uuid')) === true, '판 번호 모양이 아닌 ref 는 막지 않음');
await age(u);
ok((await grant(u, 'siege', 'run:abc')) === true, '공성전: 숫자가 아닌 판 번호도 막지 않음');
await age(u);
for (const [game, sql] of [
  ['dodge', `insert into public.dodge_runs (user_id, level, stage, team, seed, started_at, finished_at, won) values ($1, 'easy', 1, '{rat}', 1, now() - make_interval(secs => $2), now(), false) returning 'run:' || id::text r`],
  ['charge', `insert into public.charge_runs (user_id, stage_id, leader, started_at, finished_at) values ($1, 's1', 'rat', now() - make_interval(secs => $2), now()) returning id::text r`],
  ['siege', `insert into public.siege_runs (user_id, stage, seed, deck, levels, upgrades, rules, started_at, finished_at) values ($1, 's1', 1, '{}', '{}', '{}', 1, now() - make_interval(secs => $2), now()) returning 'run:' || id::text r`],
  ['fruit', `insert into public.fruit_runs (user_id, seed, started_at, finished_at) values ($1, 1, now() - make_interval(secs => $2), now()) returning 'run:' || id::text r`],
] as const) {
  ok((await grant(u, game, await one(sql, [u, game === 'dodge' ? 12 : 3]))) === false, `${game}: 짧은 판은 코인 없음`);
  ok((await grant(u, game, await one(sql, [u, 90]))) === true, `${game}: 90초 판은 1코인`);
  await age(u);
}
// 피구: 이긴 판은 minWinSec(8초)만 넘으면 (한 번 맞으면 탈락이라 금방 끝나기도 한다)
await age(u);
const win = (secs: number) => one(`insert into public.dodge_runs (user_id, level, stage, team, seed, started_at, finished_at, won) values ($1, 'easy', 1, '{rat}', 1, now() - make_interval(secs => $2), now(), true) returning 'run:' || id::text r`, [u, secs]);
ok((await grant(u, 'dodge', await win(3))) === false, '피구: 3초 만에 이긴 판은 코인 없음');
ok((await grant(u, 'dodge', await win(12))) === true, '피구: 12초에 이긴 판은 1코인');
// 다른 게임의 코인과는 15초 간격 그대로
await db.query(`update public.sia_coin_logs set created_at = now() - interval '17 seconds' where user_id = $1 and created_at > now() - interval '1 minute'`, [u]);
ok((await grant(u, 'walk', 'run:' + await walkRun(u, 40, 2400))) === true, '다른 게임 코인 17초 뒤의 산책 판은 줌');
await age(u);
// 피구 1:1: 줄이 생긴 지 얼마 안 된 경기
const v = await signUp();
await db.query(`insert into public.dodge_pvp (room, match, host, guest, status, created_at, settled_at) values ('r:1', 7, $1, $2, 'done', now() - interval '2 seconds', now())`, [u, v]);
await db.query(`insert into public.dodge_pvp (room, match, host, guest, status, created_at, settled_at) values ('r:1', 8, $1, $2, 'done', now() - interval '60 seconds', now())`, [u, v]);
ok((await grant(u, 'dodge', 'pvp:r:1:7')) === false, '피구 1:1: 2초 만에 끝난 경기는 코인 없음');
ok((await grant(u, 'dodge', 'pvp:r:1:8')) === true, '피구 1:1: 60초 경기는 1코인');

// 대전 1:1: 둘이 모인 때부터
const pvpWar = (key: string, secs: number) => db.query(`insert into public.war_pvp_matches (room_key, blue, red, host, seed, rules, created_at, joined_at) values ($1, $2, $3, $2, 1, 1, now() - interval '1 hour', now() - make_interval(secs => $4))`, [key, u, v, secs]);
await pvpWar('k1', 4);
await pvpWar('k2', 200);
await age(u);
ok((await grant(u, 'war', 'pvp:k1')) === false, '대전 1:1: 모이자마자 끝난 판은 코인 없음');
ok((await grant(u, 'war', 'pvp:k2')) === true, '대전 1:1: 200초 판은 1코인');
// 이긴 쪽만 결과를 보내 13시간 뒤에 적은 판: 첫 결과가 온 때(claim_at)까지로 잰다 (20261226123930_war_late_coin.sql)
const lateWar = async (key: string, secs: number) => {
  await pvpWar(key, 13 * 3600);
  await db.query('update public.war_pvp_matches set claim_at = joined_at + make_interval(secs => $2) where room_key = $1', [key, secs]);
};
await lateWar('k3', 1);
await lateWar('k4', 200);
await age(u);
ok((await grant(u, 'war', 'pvp:k3')) === false, '대전 1:1: 1초 만에 끝난 판은 늦게 적어도 코인 없음');
ok((await grant(u, 'war', 'pvp:k4')) === true, '대전 1:1: 200초 판은 늦게 적어도 1코인');
await age(u);
ok((await grant(u, 'war', 'pvp:gone')) === false, '대전 1:1: 판 줄이 지워져 얼마나 뒀는지 모르면 코인 없음');

// 밀린 코인: 짧은 판이 앞에 있어도 뒤의 판을 준다
const w = await signUp();
await warRun(w, 2, 600);
const longWar = await warRun(w, 120, 300);
ok((await one('select public._war_pay_owed($1) r', [w])) === true, '대전 밀린 코인: 짧은 판을 건너뜀');
ok((await one(`select ref r from public.sia_coin_logs where user_id = $1`, [w])) === 'run:' + longWar, '대전 밀린 코인: 긴 판으로 받음');
await age(w);
ok((await one('select public._war_pay_owed($1) r', [w])) === false, '대전 밀린 코인: 짧은 판만 남으면 없음');
await db.query(`insert into public.walk_runs (user_id, stage, seed, character, started_at, finished_at, result, ticks) values ($1, 1, 1, 'rat', now() - interval '500 seconds', now() - interval '495 seconds', 'fail', 100)`, [w]);
await db.query(`insert into public.walk_runs (user_id, stage, seed, character, started_at, finished_at, result, ticks) values ($1, 1, 1, 'rat', now() - interval '400 seconds', now() - interval '350 seconds', 'clear', 3000)`, [w]);
ok((await one('select public._walk_pay_owed($1) r', [w])) === true && (await coins(w)) === 2, '산책 밀린 코인: 짧은 판을 건너뜀');

// ---------- 3. 하루 미션 ----------
const day = await one(`select public._daily_day()::text r`);
const full = async (game: string) => Object.fromEntries(((await one('select public._mission_const($1) r', [game])).stats as string[]).map((k) => [k, 999999999]));
const m1 = await signUp();
const a = await one(`select public._mission_add('box', $1, $2) r`, [m1, await full('box')]);
ok(a.gained === 50 && a.capped === false && a.dayCap === 150, '상자: 미션 셋 + 보너스 50, 상한 안');
ok((await one(`select public._mission_add('survival', $1, $2) r`, [m1, await full('survival')])).gained === 25, '서바이벌: 미션 5 × 3 + 보너스 10 = 25');
ok((await one(`select public._mission_add('defense', $1, $2) r`, [m1, await full('defense')])).gained === 25, '디펜스: 25');
ok((await one(`select public._mission_add('pang', $1, $2) r`, [m1, await full('pang')])).gained === 50 && (await coins(m1)) === 150, '팡팡 50 → 합계 150');
const over = await one(`select public._mission_add('swipe', $1, $2) r`, [m1, await full('swipe')]);
ok(over.gained === 0 && over.capped === true && over.list.every((x: Row) => x.done) && (await coins(m1)) === 150, '상한을 넘으면 0 · capped, 미션은 깬 것으로 남음');
ok(Number(await one(`select public._mission_day_left($1, $2::date) r`, [m1, day])) === 0, '남은 미션 코인 0');
const fk = (await one('select public._fruit_mission_const() r')) as Row;
const fstats = Object.fromEntries((fk.stats as string[]).map((k) => [k, 999999999]));
ok((await one(`select public._fruit_mission_add($1, $2, 3) r`, [m1, fstats])).gained === 0 && (await coins(m1)) === 150, '과일도 같은 상한');
const m2 = await signUp();
const fr = await one(`select public._fruit_mission_add($1, $2, 3) r`, [m2, fstats]);
ok(fr.gained === 25 && fr.melonGained === 3 && fr.melonCoin === 5 && (await coins(m2)) === 40, '과일: 미션 25 + 수박 팡 5 × 3 = 40');
const m3 = await signUp();
await db.query(`insert into public.game_missions (user_id, game, day, coins) values ($1, 'pang', $2::date, 120)`, [m3, day]);
const cut = await one(`select public._fruit_mission_add($1, $2, 3) r`, [m3, fstats]);
ok(cut.gained === 25 && cut.melonGained === 1 && cut.capped === true && (await coins(m3)) === 30, '과일: 남은 30 = 미션 25 + 수박 팡 1번');
const bk = (await one('select public._block_mission_const() r')) as Row;
const b = await one(`select public._block_mission_add($1, $2) r`, [m3, Object.fromEntries((bk.stats as string[]).map((k) => [k, 999999999]))]);
ok(b.gained === 0 && b.capped === true, '블록도 같은 상한');

// ---------- 4. 오늘의 도전 1위 ----------
const yday = await one(`select (public._daily_day() - 1)::text r`);
const p = [await signUp(), await signUp(), await signUp()];
const score = (game: string, d: string, who: string, s: number) =>
  db.query(`insert into public.daily_scores (game, day, user_id, score, best_at) values ($1, $2::date, $3, $4, public._daily_top_cutoff($2::date) - interval '1 hour')`, [game, d, who, s]);
for (let i = 0; i < 3; i++) await score('block', yday, p[i], 100 - i);
for (let i = 0; i < 2; i++) await score('running', yday, p[i], 100 - i);
ok(Number(await one(`select public._daily_top_settle($1::date) r`, [yday])) === 0, '1위 보상: 레이스 2명 · 블록(숨긴 도전) 3명 → 없음');
await score('running', yday, p[2], 50);
ok(Number(await one(`select public._daily_top_settle($1::date) r`, [yday])) === 1 && (await coins(p[0])) === 50, '1위 보상: 레이스 3명이면 1위 50');
ok(Number(await one(`select count(*)::int r from public.daily_top_rewards where day = $1::date`, [yday])) === 1, '1위 보상 줄은 레이스 하나');
// 마감(다음 날 00:10) 뒤에 올라온 기록은 세지 않는다
const d2 = await one(`select (public._daily_day() - 2)::text r`);
for (let i = 0; i < 2; i++) await db.query(`insert into public.daily_scores (game, day, user_id, score, best_at) values ('running', $1::date, $2, $3, public._daily_top_cutoff($1::date) - interval '1 hour')`, [d2, p[i], 100 - i]);
await db.query(`insert into public.daily_scores (game, day, user_id, score, best_at) values ('running', $1::date, $2, 999, public._daily_top_cutoff($1::date) + interval '1 hour')`, [d2, p[2]]);
ok(Number(await one(`select public._daily_top_settle($1::date) r`, [d2])) === 0, '1위 보상: 마감 뒤 기록으로 3명이 되어도 없음');

// ---------- 5. 주간리그 ----------
const wk = (n: number) => one(`select (public._league_week(public._kst_today()) - $1 * 7)::text r`, [n]);
const [w1, w2] = [await wk(1), await wk(2)];
const q = [await signUp(), await signUp(), await signUp()];
const entry = (week: string, who: string, chips: number) =>
  db.query(`insert into public.league_entries (week, user_id, game, chips, plays) values ($1::date, $2, 'poker', $3, 1)`, [week, who, chips]);
for (let i = 0; i < 2; i++) await entry(w2, q[i], 1000 - i);
ok(Number(await one(`select public._league_settle($1::date) r`, [w2])) === 0 && (await coins(q[0])) === 0, '카지노 리그: 2명인 주는 상금 없음');
ok(Number(await one(`select final_place r from public.league_entries where week = $1::date and user_id = $2`, [w2, q[0]])) === 1, '카지노 리그: 순위는 적음');
for (let i = 0; i < 3; i++) await entry(w1, q[i], 1000 - i);
ok(Number(await one(`select public._league_settle($1::date) r`, [w1])) === 3 && (await coins(q[0])) === 200 && (await coins(q[2])) === 50, '카지노 리그: 3명이면 200 · 100 · 50');
const pentry = (week: string, who: string, s: number) =>
  db.query(`insert into public.pleague_entries (week, user_id, game, run_id, score, recorded_at) values ($1::date, $2, 'block', gen_random_uuid(), $3, now())`, [week, who, s]);
const r3 = [await signUp(), await signUp(), await signUp()];
for (let i = 0; i < 2; i++) await pentry(w2, r3[i], 1000 - i);
ok(Number(await one(`select public._pleague_settle($1::date) r`, [w2])) === 0 && (await coins(r3[0])) === 0, '퍼즐 리그: 2명인 주는 상금 없음');
for (let i = 0; i < 3; i++) await pentry(w1, r3[i], 1000 - i);
ok(Number(await one(`select public._pleague_settle($1::date) r`, [w1])) === 3 && (await coins(r3[0])) === 200, '퍼즐 리그: 3명이면 200 · 100 · 50');

console.log(fails ? `\n실패 ${fails} / ${checks}` : `\n모두 통과 (${checks})`);
process.exit(fails ? 1 : 0);
