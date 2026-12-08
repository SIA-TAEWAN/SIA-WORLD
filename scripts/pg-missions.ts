/**
 * 20261207085547_puzzle_missions_cleanup.sql 을 실제 Postgres(PGlite)에서 확인한다 (모든 마이그레이션을 올린 뒤):
 *   - 권한: mission_today 는 로그인한 사람만, _mission_* · _mission_cleanup 은 아무도, 표(game_missions · mission_coin_totals)는 직접 못 읽고 못 씀
 *   - 고르기 SQL = TS: 팡팡 · 스와이프 · 상자 · 트래픽 120일 (supabase/functions/_shared/<게임>/missions.ts 와 같은 3개) · 표 값 같음
 *   - 판 → 미션: 네 게임 finish_verified 가 그날 줄에 더하고, 깬 미션마다 10 · 3개 다 깨면 20 (게임마다 하루 최대 50), 두 번 주지 않음,
 *     안 센 판(스와이프 기기 점수 다름 · 상자 / 트래픽 시험 판)은 null, p_stats 없는 옛 함수 호출도 받음, 이상한 값은 0 · 상한
 *   - 업적 '받은 시아코인'(_ach_stats coins)에 네 게임 미션 코인이 들어감
 *   - 정리(_mission_cleanup): 35일 지난 블록 · 과일 · 네 게임 줄만 지우고 mission_coin_totals 로 옮김 → 정리 전후 coins 같음, 두 번 돌려도 같음, cron 04:45 KST
 *
 *   node --experimental-strip-types scripts/pg-missions.ts <pg 폴더> [마이그레이션 폴더]
 *   <pg 폴더> = @electric-sql/pglite ≥ 0.4 를 설치한 폴더 (npm i @electric-sql/pglite)
 */
import { readFileSync, readdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { fnv, kstDay, MISSION_BONUS, MISSION_REWARD, missionConst, missionsOf, type MissionTable } from '../supabase/functions/_shared/missions.ts';
import { MISSIONS as PANG } from '../supabase/functions/_shared/pang/missions.ts';
import { MISSIONS as SWIPE } from '../supabase/functions/_shared/swipe/missions.ts';
import { MISSIONS as BOX } from '../supabase/functions/_shared/box/missions.ts';
import { MISSIONS as TRAFFIC } from '../supabase/functions/_shared/traffic/missions.ts';
import { MISSIONS as M_RACE } from '../supabase/functions/_shared/race/missions.ts';
import { MISSIONS as M_CHARGE } from '../supabase/functions/_shared/charge/missions.ts';
import { MISSIONS as M_FINGER } from '../supabase/functions/_shared/finger/missions.ts';
import { MISSIONS as M_TOWER } from '../supabase/functions/_shared/tower/missions.ts';
import { MISSIONS as M_TWELVE } from '../supabase/functions/_shared/twelve/missions.ts';
import { MISSIONS as M_WALL } from '../supabase/functions/_shared/wall/missions.ts';
import { MISSIONS as M_WAR } from '../supabase/functions/_shared/war/missions.ts';
import { MISSIONS as M_SIEGE } from '../supabase/functions/_shared/siege/missions.ts';
import { MISSIONS as M_TANK } from '../supabase/functions/_shared/tank/missions.ts';
import { MISSIONS as M_BUBBLE } from '../supabase/functions/_shared/bubble/missions.ts';
import { MISSIONS as M_DUNGEON } from '../supabase/functions/_shared/dungeon/missions.ts';
import { MISSIONS as M_YOKAI } from '../supabase/functions/_shared/yokai/missions.ts';
import { MISSIONS as M_VOLLEYBALL } from '../supabase/functions/_shared/volleyball/missions.ts';
import { MISSIONS as M_SURVIVAL } from '../supabase/functions/_shared/survival/missions.ts';
import { MISSIONS as M_DEFENSE } from '../supabase/functions/_shared/defense/missions.ts';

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
const migs = readdirSync(migDir).filter((f) => f.endsWith('.sql')).sort();
for (const f of migs) {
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
  if (!cond || process.env.VERBOSE) console.log(`${cond ? 'OK  ' : 'FAIL'} ${msg}`);
  if (!cond) fails++;
};
const signUp = async (login: string): Promise<string> =>
  (await db.query('insert into auth.users (email, raw_user_meta_data) values ($1, $2) returning id', [`${login}@sia-world.local`, { nickname: login }])).rows[0].id;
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
const coins = async (u: string) => Number(await one('select sia_coins r from public.wallets where user_id = $1', [u]) ?? 0);
const achCoins = async (u: string) => Number(await one(`select (public._ach_stats($1)->>'coins')::bigint r`, [u]));
const denied = (m: string) => /permission denied/.test(m);
const TABLES: Record<string, MissionTable> = { pang: PANG, swipe: SWIPE, box: BOX, traffic: TRAFFIC };
/** 20261208081846_missions_all_games.sql 로 더한 15개 게임: 표 값 · 고르기만 확인 (판 → 미션은 게임마다 pgcheck · tests/missions.test.ts) */
const MORE: Record<string, MissionTable> = { race: M_RACE, charge: M_CHARGE, finger: M_FINGER, tower: M_TOWER, twelve: M_TWELVE, wall: M_WALL, war: M_WAR, siege: M_SIEGE, tank: M_TANK, bubble: M_BUBBLE, dungeon: M_DUNGEON, yokai: M_YOKAI, volleyball: M_VOLLEYBALL, survival: M_SURVIVAL, defense: M_DEFENSE };

// ---------- 1. 권한 ----------
const u1 = await signUp('mis1');
ok(denied(await err(null, `select public.mission_today('box') r`, [], 'anon')), 'anon 은 mission_today 못 부름');
for (const f of ["_mission_add('box', auth.uid(), '{}')", "_mission_const('box')", "_missions_of('box', current_date)", '_mission_cleanup(35)',
  "_mission_view('box', current_date, '{}', '{}', false, 0, 0, '{}')"]) {
  ok(denied(await err(u1, `select public.${f} r`)), `authenticated 는 ${f} 거절`);
}
for (const t of ['game_missions', 'mission_coin_totals']) {
  ok(denied(await err(u1, `select count(*) r from public.${t}`)), `${t} 직접 읽기 거절`);
  ok(denied(await err(u1, `delete from public.${t} returning 1 r`)), `${t} 직접 쓰기 거절`);
}
ok(/bad game/.test(await err(u1, `select public.mission_today('block') r`)), '모르는 게임은 bad game');
ok(/need login/.test(await err(null, `select public.mission_today('box') r`)), '로그인 안 하면 need login');
for (const g of ['box', 'traffic']) {
  ok(denied(await err(u1, `select public.${g}_finish_verified(auth.uid(), null, 1, 5, 1, 'r', '{}') r`)), `authenticated 는 ${g}_finish_verified 거절`);
  ok((await one(`select count(*)::int r from pg_proc where proname = '${g}_finish_verified'`)) === 1, `${g}_finish_verified 는 하나만 (옛 6인자 지움)`);
}

// ---------- 2. 고르기 · 표: SQL = TS ----------
for (const [g, t] of Object.entries({ ...TABLES, ...MORE })) {
  const k = await one('select public._mission_const($1) r', [g]);
  const c = missionConst(t);
  ok(JSON.stringify([k.reward, k.bonus, k.stats, k.max, k.pool]) === JSON.stringify([c.reward, c.bonus, c.stats, c.max, c.pool]), `${g}: 표 값 SQL = TS`);
  let same = 0;
  for (let i = 0; i < 120; i++) {
    const day = kstDay(Date.parse('2026-12-01T00:00:00Z') + i * 86_400_000);
    const got = (await one('select public._missions_of($1, $2::date) r', [g, day])) as Row[];
    const want = missionsOf(t, day);
    if (got.length === 3 && want.every((m, j) => got[j].id === m.id && got[j].tier === m.tier && got[j].stat === m.stat && got[j].need === m.need)) same++;
    else console.log('다름', g, day, JSON.stringify(got), JSON.stringify(want));
  }
  ok(same === 120, `${g}: 120일 동안 SQL 과 TS 가 같은 미션을 고른다 (${same})`);
}
for (const s of ['pang-mission:2026-12-07:0', 'traffic-mission:2027-01-31:2']) ok(Number(await one('select public._block_fnv($1) r', [s])) === fnv(s), `fnv('${s}') 같음`);

// ---------- 3. 판 → 미션 ----------
const today = String(await one(`select to_char(public._daily_day(), 'YYYY-MM-DD') r`));
/** 그날 미션을 모두 넘기는 판 통계 */
const full = (t: MissionTable) => Object.fromEntries(t.stats.map((k) => [k, Math.max(0, ...missionsOf(t, today).filter((m) => m.stat === k).map((m) => m.need))]));
const half = (t: MissionTable, i: number) => { const m = missionsOf(t, today)[i]; return { [m.stat]: m.need }; };

const runs: Record<string, (u: string, stats: Record<string, unknown> | null, opt?: { test?: boolean; bad?: boolean }) => Promise<Row>> = {
  async pang(u, stats) {
    // 다음 스테이지 (깬 판이 늘수록 앞으로 — 처음 깬 스테이지 'fresh' 가 늘게), 목숨은 넉넉히
    const stage = Number(await one('select coalesce((select cleared from public.pang_profiles where user_id = $1), 0) + 1 r', [u]));
    await db.query('update public.pang_profiles set lives = 5 where user_id = $1', [u]);
    const st = await as(u, 'select public.pang_start($1) r', [stage]);
    await db.query(`update public.pang_runs set started_at = now() - interval '1 hour' where id = $1`, [st.run]);
    const res = { stage, won: true, score: 999999, swaps: 10, stars: 3, ...(stats ? { stats } : {}) };
    return svc('select public.pang_finish_verified($1, $2, $3, $4, $5) r', [u, st.run, JSON.stringify(res), JSON.stringify({ won: true, score: 999999 }), '[]']);
  },
  async swipe(u, stats, o) {
    const st = await as(u, 'select public.swipe_start() r');
    await db.query(`update public.swipe_runs set started_at = now() - interval '1 hour' where id = $1`, [st.run]);
    const res = { score: 1234, moves: 50, maxTile: 96, over: true, ...(stats ? { stats } : {}) };
    return svc('select public.swipe_finish_verified($1, $2, $3, $4, $5) r', [u, st.run, JSON.stringify(res), o?.bad ? 1 : 1234, '0123']);
  },
  async box(u, stats, o) { return stageRun('box', u, stats, o); },
  async traffic(u, stats, o) { return stageRun('traffic', u, stats, o); },
};
async function stageRun(g: 'box' | 'traffic', u: string, stats: Record<string, unknown> | null, o?: { test?: boolean }): Promise<Row> {
  if (o?.test) await db.query('update public.profiles set is_admin = true where id = $1', [u]);
  const cur = Number(await one(`select coalesce((select stage from public.${g}_profiles where user_id = $1), 1) r`, [u]));
  const st = await as(u, `select public.${g}_start(${o?.test ? 1 : 'null'}) r`);
  await db.query(`update public.${g}_runs set started_at = now() - interval '1 hour' where id = $1`, [st.run]);
  const r = await svc(`select public.${g}_finish_verified($1, $2, $3, 5, 1, 'rrrrr'${stats ? ', $4' : ''}) r`, [u, st.run, o?.test ? 1 : cur, ...(stats ? [JSON.stringify(stats)] : [])]);
  if (o?.test) await db.query('update public.profiles set is_admin = false where id = $1', [u]);
  return r;
}

for (const [g, t] of Object.entries(TABLES)) {
  const u = await signUp(`m${g.slice(0, 4)}`);
  await db.query('select public._ensure_wallet($1)', [u]);
  const v0 = await as(u, 'select public.mission_today($1) r', [g]);
  ok(v0.day === today && JSON.stringify(v0.list.map((m: Row) => m.id)) === JSON.stringify(missionsOf(t, today).map((m) => m.id)), `${g}: 홈에 오늘 미션 3개`);
  ok(v0.list.every((m: Row) => m.have === 0 && !m.done) && v0.coins === 0, `${g}: 처음엔 진행 0`);

  const c0 = await coins(u), a0 = await achCoins(u);
  // 쉬움 하나만 (팡팡의 판 · 별 값은 SQL 이 세므로 깰 때까지 몇 판)
  let r1: Row = {};
  for (let i = 0; i < 10 && !r1.missions?.list?.[0]?.done; i++) r1 = await runs[g](u, { ...half(t, 0), bogus: 5 });
  const m1 = r1.missions;
  const easyAlsoOthers = m1.newly.length;
  ok(m1 && m1.newly.includes(missionsOf(t, today)[0].id), `${g}: 쉬움 미션 깸 ${JSON.stringify(m1?.newly)}`);
  const pay1 = easyAlsoOthers * MISSION_REWARD + (easyAlsoOthers >= 3 ? MISSION_BONUS : 0);
  const got1 = (await coins(u)) - c0;
  ok(m1.gained === pay1 && got1 >= m1.coins, `${g}: 깬 만큼 지갑에 (+${m1.gained}, 오늘 ${m1.coins}, 지갑 +${got1})`);
  // 모두
  let r2: Row = {};
  for (let i = 0; i < 12 && !r2.missions?.bonus; i++) r2 = await runs[g](u, full(t));
  ok(r2.missions.bonus === true && r2.missions.coins === 3 * MISSION_REWARD + MISSION_BONUS, `${g}: 3개 다 깨면 하루 50 (${r2.missions.coins})`);
  ok(r2.missions.list.every((m: Row) => m.done), `${g}: 3개 모두 done`);
  // 또 해도 더 안 줌
  const c2 = await coins(u);
  const r3 = await runs[g](u, full(t));
  const gotRun = r3.gotCoin ? 1 : 0;
  ok(r3.missions.gained === 0 && r3.missions.newly.length === 0 && (await coins(u)) - c2 <= gotRun + 0, `${g}: 같은 날 또 깨도 미션 코인 없음`);
  const row = (await db.query('select coins, stats from public.game_missions where user_id = $1 and game = $2', [u, g])).rows[0] as Row;
  ok(row.coins === 50, `${g}: 줄에 50 (${row.coins})`);
  ok(!('bogus' in row.stats), `${g}: 표에 없는 통계는 버림`);
  ok((await achCoins(u)) - a0 >= 50, `${g}: 업적 받은 시아코인에 미션 50 포함 (${(await achCoins(u)) - a0})`);
  ok((await as(u, 'select public.mission_today($1) r', [g])).coins === 50, `${g}: 홈 카드 오늘 50`);
}

// 이상한 값 · 옛 함수 호출 · 안 센 판
{
  const u = await signUp('misodd');
  const r = await runs.box(u, { clears: -5, steps: 'x', pushes: 1e15, boxes: 2.7 });
  const st = (await db.query(`select stats from public.game_missions where user_id = $1 and game = 'box'`, [u])).rows[0] as Row;
  ok(st.stats.clears === 0 && st.stats.steps === 0 && st.stats.pushes === 1e9 && st.stats.boxes === 2, `음수 0 · 글자 0 · 상한 · 소수 버림 ${JSON.stringify(st.stats)}`);
  ok(r.missions != null, '상자: 결과에 missions');
  const r2 = await runs.box(u, null);
  const st2 = (await db.query(`select stats from public.game_missions where user_id = $1 and game = 'box'`, [u])).rows[0] as Row;
  ok(r2.missions != null && st2.stats.clears === 1 && st2.stats.steps === 5, `p_stats 없는 옛 호출: 걸음 · 밀기로 셈 ${JSON.stringify(st2.stats)}`);
  const r3 = await runs.traffic(u, null);
  const st3 = (await db.query(`select stats from public.game_missions where user_id = $1 and game = 'traffic'`, [u])).rows[0] as Row;
  ok(r3.missions != null && st3.stats.clears === 1 && st3.stats.perfect === 0, `트래픽 옛 호출: 깬 판 1, 부딪혔으니 perfect 0 ${JSON.stringify(st3.stats)}`);
  const rt = await runs.traffic(u, { clears: 1, exits: 100 }, { test: true });
  ok(rt.test === true && rt.missions == null, '트래픽 시험 판은 미션에 안 셈');
  const rb = await runs.box(u, { clears: 1 }, { test: true });
  ok(rb.test === true && rb.missions == null, '상자 시험 판은 미션에 안 셈');
  const rs = await runs.swipe(u, { runs: 1 }, { bad: true });
  ok(rs.verified === false && rs.missions == null, '스와이프 기기 점수가 다른 판은 안 셈');
  const rs2 = await runs.swipe(u, null);
  const ss = (await db.query(`select stats from public.game_missions where user_id = $1 and game = 'swipe'`, [u])).rows[0] as Row;
  ok(rs2.missions != null && ss.stats.runs === 1 && ss.stats.tile === 96 && ss.stats.score === 1234, `스와이프 옛 호출: 점수 · 숫자로 셈 ${JSON.stringify(ss.stats)}`);
  const rp = await runs.pang(u, null);
  const ps = (await db.query(`select stats from public.game_missions where user_id = $1 and game = 'pang'`, [u])).rows[0] as Row;
  ok(rp.missions != null && ps.stats.runs === 1 && ps.stats.clears === 1 && ps.stats.stars === rp.stars && ps.stats.fresh === 1 && ps.stats.specials === 0,
    `팡팡: 판 · 깬 판 · 별 · 처음 깬 판은 SQL 값 ${JSON.stringify(ps.stats)} (별 ${rp.stars})`);
  const rp2 = await runs.pang(u, { specials: 3, combo: 4, runs: 9, clears: 9, stars: 9, fresh: 9 });
  const ps2 = (await db.query(`select stats from public.game_missions where user_id = $1 and game = 'pang'`, [u])).rows[0] as Row;
  ok(ps2.stats.runs === 2 && ps2.stats.stars === ps.stats.stars + rp2.stars && ps2.stats.fresh === 2 && ps2.stats.specials === 3 && ps2.stats.combo === 4 && rp2.missions != null,
    `팡팡: 보낸 통계의 판 · 별 · 처음 깬 판 값은 무시 (다음 스테이지라 fresh 2) ${JSON.stringify(ps2.stats)}`);
  // 같은 스테이지를 다시 깨면 fresh 그대로
  await db.query('update public.pang_profiles set lives = 5 where user_id = $1', [u]);
  const again = await as(u, 'select public.pang_start(1) r');
  await db.query(`update public.pang_runs set started_at = now() - interval '1 hour' where id = $1`, [again.run]);
  await svc('select public.pang_finish_verified($1, $2, $3, $4, $5) r', [u, again.run, JSON.stringify({ stage: 1, won: true, score: 999999, swaps: 10, stars: 3 }), '{}', '[]']);
  const ps3 = (await db.query(`select stats from public.game_missions where user_id = $1 and game = 'pang'`, [u])).rows[0] as Row;
  ok(ps3.stats.fresh === 2 && ps3.stats.clears === 3, `팡팡: 깬 스테이지를 다시 깨면 fresh 그대로 ${JSON.stringify(ps3.stats)}`);
  // 진 판: 판 수만
  await db.query('update public.pang_profiles set lives = 5 where user_id = $1', [u]);
  const lose = await as(u, 'select public.pang_start(1) r');
  await db.query(`update public.pang_runs set started_at = now() - interval '1 hour' where id = $1`, [lose.run]);
  await svc('select public.pang_finish_verified($1, $2, $3, $4, $5) r', [u, lose.run, JSON.stringify({ stage: 1, won: false, score: 10, swaps: 10, stars: 0 }), '{}', '[]']);
  const ps4 = (await db.query(`select stats from public.game_missions where user_id = $1 and game = 'pang'`, [u])).rows[0] as Row;
  ok(ps4.stats.runs === 4 && ps4.stats.clears === 3 && ps4.stats.stars === ps3.stats.stars, `팡팡: 진 판은 판 수만 ${JSON.stringify(ps4.stats)}`);
}

// ---------- 4. 정리 ----------
{
  ok((await one(`select count(*)::int r from cron.jobs where name = 'sia-mission-cleanup' and sched = '45 19 * * *' and cmd like '%_mission_cleanup(35)%'`)) === 1, 'cron: 매일 04:45 KST');
  const users = [await signUp('clean1'), await signUp('clean2')];
  const d0 = new Date(today + 'T00:00:00Z').getTime();
  const day = (n: number) => kstDay(d0 - n * 86_400_000 - 9 * 3_600_000 + 1);
  for (const [i, u] of users.entries()) {
    for (const n of [0, 10, 35, 36, 60, 400]) {
      await db.query(`insert into public.block_missions (user_id, day, coins) values ($1, $2, $3) on conflict do nothing`, [u, day(n), 10 + n + i]);
      await db.query(`insert into public.fruit_missions (user_id, day, coins, melon_coins) values ($1, $2, $3, $4) on conflict do nothing`, [u, day(n), 20 + i, n % 3 * 10]);
      for (const g of Object.keys(TABLES)) await db.query(`insert into public.game_missions (user_id, game, day, coins) values ($1, $2, $3, $4) on conflict do nothing`, [u, g, day(n), 30 + n % 7]);
    }
  }
  const before = await Promise.all(users.map(achCoins));
  const nb = Number(await one('select count(*)::int r from public.block_missions where user_id = any($1)', [users]));
  const res = await one('select public._mission_cleanup(35) r');
  const after = await Promise.all(users.map(achCoins));
  ok(JSON.stringify(before) === JSON.stringify(after), `정리 전후 업적 coins 같음 ${before} → ${after}`);
  const left = (await db.query(`select min(day)::text a, count(*)::int n from public.block_missions where user_id = any($1)`, [users])).rows[0] as Row;
  ok(left.n === nb - 6 && left.a === day(35), `35일 지난 줄만 지움 (남은 ${left.n}, 가장 옛날 ${left.a}) ${JSON.stringify(res)}`);
  ok(Number(await one(`select count(*)::int r from public.game_missions where user_id = any($1) and day < $2::date`, [users, day(35)])) === 0, '네 게임 줄도 정리');
  ok(Number(await one(`select count(*)::int r from public.fruit_missions where user_id = any($1) and day < $2::date`, [users, day(35)])) === 0, '과일 줄도 정리');
  const tot = (await db.query(`select game, coins::int c from public.mission_coin_totals where user_id = $1 order by game`, [users[0]])).rows as Row[];
  ok(tot.find((x) => x.game === 'block')?.c === (10 + 36) + (10 + 60) + (10 + 400) && tot.find((x) => x.game === 'fruit')?.c === 20 * 3 + 0 + 0 + 10 && tot.length === 6,
    `누적 표: 게임마다 한 줄 ${JSON.stringify(tot)}`);
  await one('select public._mission_cleanup(35) r');
  ok(JSON.stringify(await Promise.all(users.map(achCoins))) === JSON.stringify(before), '두 번 돌려도 같음');
  // 오늘 줄은 그대로 진행
  const r = await runs.box(users[0], { clears: 1 });
  ok(r.missions != null && Number(await one(`select coins r from public.game_missions where user_id = $1 and game = 'box' and day = $2::date`, [users[0], today])) >= 30, '정리 뒤에도 오늘 줄에 더함');
}

console.log(`
${checks - fails}/${checks} 통과`);
if (fails) process.exit(1);
