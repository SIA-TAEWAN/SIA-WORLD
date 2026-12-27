/**
 * 20261208022333_siege.sql 을 실제 Postgres(PGlite)에서 돌려 본다: 모든 마이그레이션을 차례로 올린 뒤
 * siege_state · siege_save_decks · siege_level_up · siege_upgrade · siege_start (판 잠금 · 덱 · 고양이) ·
 * (siege-finish 가 하는 일: 규칙으로 다시 돌리기 → siege_finish_verified) · 별 · 엽전 · 처음 깸 · 영웅 해금 · 도감 · 지역 열림 ·
 * 1:1 open / join (덱 · 필살기를 서버에 둔다) / siege_pvp_report_verified — 20261224234203_siege_pvp_two_reports.sql:
 *   이긴 사람 혼자 보낸 보고는 아무것도 주지 않고 기다린다 · 두 보고가 같으면 한 번 기록 · 진 사람의 보고는 바로 기록 ·
 *   다르면 disputed · 되풀이한 보고는 두 번 주지 않는다 · 흐른 시간보다 긴 판은 too fast · 기다린 판은 settle 이 기록 ·
 *   Elo · 하루 엽전 한도 · 랭킹 뷰 · 고양이 조건 · 권한 ·
 * 하루 미션 (20261208070414_siege_missions.sql: 혼자하기 · 1:1 판이 기록될 때 두 사람, 바로 그만둔 판 · 나중 보고는 안 셈;
 * _mission_const 에 'siege' 줄이 아직 없으면 이 검사 안에서만 덧붙인다).
 *
 *   npm run pgcheck -- <pg 폴더> [마이그레이션 폴더]
 *   <pg 폴더> = @electric-sql/pglite ≥ 0.4 를 설치한 폴더 (npm i @electric-sql/pglite@0.4)
 */
import { readFileSync, readdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import {
  ECON, HERO, SIEGE_RULES, SiegeAi, createSim, dailyDef, dailyScore, endlessCoins, playAi, replay, soloCoins, stepSim, type Input, type MatchConfig, type Side,
} from '../src/rules.ts';
import { missionConst } from '../../../supabase/functions/_shared/missions.ts';
import { MISSIONS, missionStats } from '../../../supabase/functions/_shared/siege/missions.ts';

const here = dirname(fileURLToPath(import.meta.url));
const argv = process.argv.slice(2).filter((a) => a !== '--');
const pgDir = resolve(argv[0] ?? '.');
const migDir = resolve(argv[1] ?? join(here, '../../../supabase/migrations'));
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
async function as(uid: string | null, sql: string, params: unknown[] = []): Promise<Row[]> {
  await db.exec(`reset role; select set_config('request.jwt.claim.sub', '${uid ?? ''}', false);`);
  await db.exec(uid ? 'set role authenticated' : 'set role anon');
  try {
    return (await db.query(sql, params)).rows as Row[];
  } finally {
    await db.exec('reset role');
  }
}
async function call(uid: string | null, sql: string, params: unknown[] = []): Promise<{ ok?: any; error?: string }> {
  try {
    return { ok: (await as(uid, sql, params))[0]?.r };
  } catch (e) {
    return { error: (e as Error).message };
  }
}
async function svc(sql: string, params: unknown[] = []): Promise<{ ok?: any; error?: string }> {
  await db.exec(`reset role; select set_config('request.jwt.claim.sub', '', false); set role service_role`);
  try {
    return { ok: ((await db.query(sql, params)).rows as Row[])[0]?.r };
  } catch (e) {
    return { error: (e as Error).message };
  } finally {
    await db.exec('reset role');
  }
}
const D0 = ['rat', 'ox', 'tiger', 'rabbit', 'dragon', 'snake'];
const state = async (u: string) => (await call(u, 'select public.siege_state() r')).ok;
const start = (u: string, stage: string, deck = D0) => call(u, 'select public.siege_start($1, $2) r', [stage, deck]);
const backdate = (run: number) => db.query(`update public.siege_runs set started_at = now() - interval '10 minutes' where id = $1`, [run]);
const ageCoins = () => db.query(`update public.sia_coin_logs set created_at = created_at - interval '1 minute'`);
const addCoins = (u: string, n: number) => db.query('update public.siege_profiles set coins = coins + $2 where user_id = $1', [u, n]);

/** Edge Function siege-finish (혼자하기): 판 읽기 → 다시 돌리기 → siege_finish_verified */
async function finishSolo(user: string, runId: number, inputs: unknown): Promise<{ ok?: any; error?: string }> {
  const ru = (await db.query('select * from public.siege_runs where id = $1', [runId])).rows[0] as Row | undefined;
  if (!ru || ru.user_id !== user) return { error: 'no run' };
  if (ru.done) return { error: 'done' };
  if (ru.rules !== SIEGE_RULES) return { error: 'old rules' };
  let out;
  try {
    out = replay({ mode: 'solo', seed: Number(ru.seed), stage: ru.stage, decks: [ru.deck, []], levels: ru.levels, upgrades: ru.upgrades }, inputs);
  } catch (e) {
    return { error: (e as Error).message };
  }
  const slim = { winner: out.winner, ticks: out.ticks, stars: out.stars, castle: out.castle, mvp: out.mvp, foesSeen: out.foesSeen, bossKilled: out.bossKilled, overtime: out.overtime };
  return svc('select public.siege_finish_verified($1, $2) r', [runId, slim]);
}
/** 어려움 봇이 왼쪽을 맡아 입력 목록을 만든다 */
function botInputs(cfg: MatchConfig, sides: (Side | null)[] = [0]): Input[] {
  const sim = createSim(cfg);
  const ais = [0, 1].map((s) => (sides.includes(s as Side) ? new SiegeAi(s as Side, 'hard', cfg.seed) : null));
  return playAi(sim, ais, (s, i) => {
    stepSim(s, i);
  });
}
/** 판을 시작해 봇으로 끝낸다 (이길 때까지 몇 번) → finish 결과 */
async function playSolo(u: string, stage: string, wantWin = true, deck = D0): Promise<any> {
  for (let i = 0; i < 6; i++) {
    const s = await start(u, stage, deck);
    if (s.error) return s;
    const cfg: MatchConfig = { mode: 'solo', seed: s.ok.seed, stage, decks: [deck, []], levels: s.ok.levels, upgrades: s.ok.upgrades };
    const inputs = wantWin ? botInputs(cfg) : [[0, 0, 'quit'] as Input];
    const r = replay(cfg, inputs);
    if (wantWin && r.winner !== 0) {
      await backdate(s.ok.run);
      await finishSolo(u, s.ok.run, inputs);
      continue;
    }
    await backdate(s.ok.run);
    await ageCoins();
    const f = await finishSolo(u, s.ok.run, inputs);
    return f.ok ?? f;
  }
  return { error: 'bot never won' };
}

const a = await signUp('siegea');
const b = await signUp('siegeb');
const c = await signUp('siegec');
const adm = await signUp('siegeadm');
await db.query('update public.profiles set is_admin = true where id = $1', [adm]);

// ---- 닫힘 · 권한 ----
ok((await db.query(`select value from public.app_settings where key = 'game_open:siege'`)).rows[0]?.value === false, 'game_open:siege = false 로 시작');
ok((await start(a, '1-1')).error?.includes('game closed') === true, '닫힌 게임은 siege_start 가 막힌다');
ok(!(await start(adm, '1-1')).error, '관리자는 닫혀 있어도 시작');
await db.exec(`update public.app_settings set value = 'true'::jsonb where key = 'game_open:siege'`);
ok((await call(null, 'select public.siege_state() r')).error !== undefined, 'anon 은 siege_state 못 부름');
ok((await call(a, `select public.siege_finish_verified(1, '{}'::jsonb) r`)).error?.includes('permission') === true, '사람은 siege_finish_verified 못 부름');
ok((await call(a, `select public.siege_pvp_report_verified(1, $1, '{}'::jsonb) r`, [a])).error?.includes('permission') === true, '사람은 siege_pvp_report_verified 못 부름');
ok((await call(a, `select public._siege_pvp_record(1, '{}'::jsonb) r`)).error?.includes('permission') === true, '사람은 _siege_pvp_record 못 부름');
ok((await call(a, `select public._siege_pvp_settle($1) r`, [a])).error?.includes('permission') === true, '사람은 _siege_pvp_settle 못 부름');
ok((await call(a, `select public.siege_pvp_verified(1, $1, '{}'::jsonb, '[]'::jsonb, null, null) r`, [a])).error?.includes('does not exist') === true, '옛 siege_pvp_verified 는 없다');
ok((await call(a, 'select count(*) r from public.siege_profiles')).error?.includes('permission') === true, '표는 직접 못 읽음');

// ---- 상태 ----
let st = await state(a);
ok(st.coins === 0 && st.rating === ECON.eloStart && st.tier === '청동' && st.rules === SIEGE_RULES, `첫 상태 ${JSON.stringify({ c: st.coins, r: st.rating, t: st.tier })}`);
ok(JSON.stringify(st.unlocked) === JSON.stringify(D0) && st.decks.length === 3 && st.levels.cat === 1 && st.levels.rat === 1, '처음 영웅 6 · 덱 3 · 레벨 1');
ok(st.codex.foes.length === 0 && st.total_stars === 0 && st.cleared === 0 && st.pvp_today === 0, '빈 도감 · 별 0');

// ---- 덱 ----
ok((await call(a, 'select public.siege_save_decks($1) r', [JSON.stringify([D0, D0])])).error?.includes('bad deck') === true, '덱 2개 → bad deck');
ok((await call(a, 'select public.siege_save_decks($1) r', [JSON.stringify([D0, D0, ['rat', 'rat', 'ox', 'tiger', 'rabbit', 'dragon']])])).error?.includes('bad deck') === true, '같은 영웅 두 번 → bad deck');
ok((await call(a, 'select public.siege_save_decks($1) r', [JSON.stringify([D0, D0, ['horse', 'ox', 'tiger', 'rabbit', 'dragon', 'snake']])])).error?.includes('locked hero') === true, '안 연 영웅 → locked hero');
ok((await call(a, 'select public.siege_save_decks($1) r', [JSON.stringify([D0, D0, ['cat', 'ox', 'tiger', 'rabbit', 'dragon', 'snake']])])).error?.includes('locked character') === true, '안 산 고양이 → locked character');
const D0r = [...D0].reverse();
ok((await call(a, 'select public.siege_save_decks($1) r', [JSON.stringify([D0, D0r, D0])])).ok?.decks?.[1]?.[0] === 'snake', '덱 저장');

// ---- 판 잠금 ----
ok((await start(a, '1-2')).error?.includes('locked stage') === true, '1-2 는 1-1 을 깨야');
ok((await start(a, '2-1')).error?.includes('locked stage') === true, '2-1 은 1-3 + 별 5 개');
ok((await start(a, '13-1')).error?.includes('bad stage') === true, '없는 판');
ok((await start(a, '1-1', ['rat', 'ox'])).error?.includes('bad deck') === true, '덱 6명 아님');

// ---- 혼자하기: 진 판 ----
const lost = await playSolo(a, '1-1', false);
ok(lost.ok === true && lost.winner === 1 && lost.stars === 0 && lost.coins === ECON.lose && lost.firstClear === false, `진 판 엽전 ${ECON.lose} (${JSON.stringify({ w: lost.winner, c: lost.coins })})`);
ok(lost.gotCoin === true, '진 판도 해피코인');

// ---- 혼자하기: 이긴 판 (다시 돌린 결과) ----
const w1 = await playSolo(a, '1-1');
ok(w1.ok === true && w1.winner === 0 && w1.firstClear === true && w1.stars >= 1, `1-1 처음 깸 별 ${w1.stars}`);
ok(w1.coins === soloCoins(true, 1, true, w1.stars, 0), `1-1 엽전 = soloCoins (${w1.coins})`);
ok(Array.isArray(w1.codexNew) && w1.codexNew.length > 0 && w1.state.codex.foes.length === w1.codexNew.length, `도감 새로 ${w1.codexNew?.join(',')}`);
ok(w1.state.stages['1-1'] === w1.stars && w1.state.total_stars === w1.stars && w1.state.cleared === 1, '판 별 · 합 · 깬 수');
const runs = (await db.query(`select id from public.siege_runs where user_id = $1 and done order by id desc limit 1`, [a])).rows[0] as Row;
ok((await svc('select public.siege_finish_verified($1, $2) r', [runs.id, { winner: 0, stars: 3, ticks: 100 }])).error?.includes('done') === true, '끝난 판 다시 → done');

// 빨리 끝냄 · 판 없음 · 이상한 결과
const fast = await start(a, '1-1');
ok((await svc('select public.siege_finish_verified($1, $2) r', [fast.ok.run, { winner: 0, stars: 3, ticks: 3000 }])).error?.includes('too fast') === true, '판 시간의 절반보다 빠르면 too fast');
ok((await svc('select public.siege_finish_verified($1, $2) r', [fast.ok.run, { winner: 5, stars: 3, ticks: 10 }])).error?.includes('bad result') === true, 'bad result');
ok((await svc('select public.siege_finish_verified($1, $2) r', [999999, { winner: 0, stars: 3, ticks: 10 }])).error?.includes('no run') === true, 'no run');
ok((await finishSolo(a, fast.ok.run, 'x')).error === 'bad inputs', '입력이 배열이 아니면 bad inputs');

// 같은 판을 별 더 많이: 새 별만 엽전, 처음 깸 아님 (결과를 직접 넣어 본다)
await backdate(fast.ok.run);
const before = (await state(a)).coins;
const prevStars = w1.stars;
const more = (await svc('select public.siege_finish_verified($1, $2) r', [fast.ok.run, { winner: 0, stars: 3, ticks: 1000, foesSeen: ['imp', 'bigDokkaebi', 'nope'] }])).ok;
ok(more.firstClear === false && more.newStars === 3 - prevStars && more.coins === soloCoins(true, 1, false, 3 - prevStars, 0), `다시 깸: 새 별 ${more.newStars}, 엽전 ${more.coins}`);
ok(more.state.coins === before + more.coins, '엽전이 프로필에');
ok(more.state.codex.bosses.includes('bigDokkaebi') && !JSON.stringify(more.state.codex).includes('nope'), '보스는 bosses 로, 모르는 id 는 버림');

// ---- 1지역 끝까지 → 말 해금 · 2지역 열림 ----
const fakeWin = async (u: string, stage: string, stars = 3) => {
  const s = await start(u, stage);
  if (s.error) return s;
  await backdate(s.ok.run);
  return (await svc('select public.siege_finish_verified($1, $2) r', [s.ok.run, { winner: 0, stars, ticks: 1000, foesSeen: [] }])).ok;
};
const w12 = await playSolo(a, '1-2');
ok(w12.ok === true && w12.firstClear === true, `1-2 깸 (봇) 별 ${w12.stars}`);
const w13 = await fakeWin(a, '1-3', 1);
ok(w13.unlocked === 'horse' && w13.state.unlocked.includes('horse'), '1-3 처음 깸 → 말 해금');
const again13 = await fakeWin(a, '1-3', 2);
ok(again13.unlocked === null, '다시 깨도 해금은 한 번');
st = await state(a);
ok(st.total_stars >= 5 ? !(await start(a, '2-1')).error : (await start(a, '2-1')).error?.includes('locked stage') === true, `2-1 열림 = 별 ${st.total_stars} ≥ 5`);
// 별이 모자라면 2지역이 닫혀 있다
const d = await signUp('sieged');
await fakeWin(d, '1-1', 1); await fakeWin(d, '1-2', 1); await fakeWin(d, '1-3', 1);
ok((await start(d, '2-1')).error?.includes('locked stage') === true, '1-3 깨도 별 3 < 5 면 2지역 닫힘');
await fakeWin(d, '1-1', 3);
ok(!(await start(d, '2-1')).error, '별 5 → 2-1 열림');

// ---- 레벨업 · 강화 ----
ok((await call(a, `select public.siege_level_up('pig') r`)).error?.includes('locked hero') === true, '안 연 영웅 레벨업 → locked hero');
await db.query('update public.siege_profiles set coins = 0 where user_id = $1', [b]).catch(() => null);
await state(b);
ok((await call(b, `select public.siege_level_up('rat') r`)).error?.includes('not enough coins') === true, '엽전 없음');
await addCoins(b, 10000);
let lv = (await call(b, `select public.siege_level_up('rat') r`)).ok;
ok(lv.levels.rat === 2 && lv.coins === 10000 - (ECON.levelA + ECON.levelB), `레벨 1→2 비용 ${ECON.levelA + ECON.levelB}`);
for (let i = 2; i < 12; i++) lv = (await call(b, `select public.siege_level_up('rat') r`)).ok;
ok(lv.levels.rat === 12, '레벨 12');
ok((await call(b, `select public.siege_level_up('rat') r`)).error?.includes('max level') === true, 'max level');
let up = (await call(b, `select public.siege_upgrade('coin') r`)).ok;
ok(up.upgrades.coin === 1 && up.coins === lv.coins - ECON.upgradeStep, '강화 1단계 100');
for (let i = 1; i < 5; i++) up = (await call(b, `select public.siege_upgrade('coin') r`)).ok;
ok(up.upgrades.coin === 5, '강화 5단계');
ok((await call(b, `select public.siege_upgrade('coin') r`)).error?.includes('max upgrade') === true, 'max upgrade');
ok((await call(b, `select public.siege_upgrade('gold') r`)).error?.includes('bad upgrade') === true, 'bad upgrade');
// 판에 레벨 · 강화가 담긴다 → 엽전 강화가 보상에 들어간다
const sb = await start(b, '1-1');
ok(sb.ok.levels.rat === 12 && sb.ok.upgrades.coin === 5 && sb.ok.rules === SIEGE_RULES, 'siege_start 가 레벨 · 강화를 돌려준다');
await backdate(sb.ok.run);
const bw = (await svc('select public.siege_finish_verified($1, $2) r', [sb.ok.run, { winner: 0, stars: 2, ticks: 1000 }])).ok;
ok(bw.coins === soloCoins(true, 1, true, 2, 5), `엽전 강화 5 → ${bw.coins}`);

// ---- 고양이 ----
ok((await call(a, `select public._cat_progress_siege($1) r`, [a])).error !== undefined, '_cat_progress_siege 는 안에서만');
const prog = (await db.query(`select public._character_progress($1, 'siege') r`, [d])).rows[0].r;
ok(prog.have === 1 && prog.need === 3, `고양이 조건 ${JSON.stringify(prog)}`);
await db.query(`insert into public.owned_characters (user_id, game, character_id, price) values ($1, 'siege', 'cat', 80)`, [a]);
ok(!(await start(a, '1-1', ['cat', 'ox', 'tiger', 'rabbit', 'dragon', 'snake'])).error, '산 고양이는 덱에');
ok((await call(a, `select public.siege_level_up('cat') r`)).ok?.levels?.cat === 2, '고양이 레벨업');
ok((await db.query(`select 'siege' = any(public._character_games()) r`)).rows[0].r === true, '_character_games 에 siege');
ok((await db.query(`select count(*)::int r from public._weekend_games() where id = 'siege' and plays = array['siege']`)).rows[0].r === 1, '_weekend_games 에 siege');

// ---- 1:1 (덱 · 필살기는 서버에, 두 사람 보고를 맞춰 본다) ----
const D1 = ['horse', 'sheep', 'monkey', 'rooster', 'dog', 'pig'];
ok(D1.every((h) => HERO[h]), 'D1 영웅');
type Res = { ok?: any; error?: string };
const J = (v: unknown) => (v == null ? null : JSON.stringify(v));
const pvpOpen = (h: string, g: string, mode: string, dh: unknown = D0, dg: unknown = D0, sk: [string, string] = ['drum', 'drum']): Promise<Res> =>
  call(h, 'select public.siege_pvp_open($1, $2, $3, $4, $5, $6) r', [g, mode, J(dh), sk[0], J(dg), sk[1]]);
const pvpJoin = (g: string, match: number, dg: unknown = D0, sk = 'drum'): Promise<Res> =>
  call(g, 'select public.siege_pvp_join($1, $2, $3) r', [match, J(dg), sk]);
const report = (match: number, u: string, result: unknown, stats: unknown = null, extra: unknown = null): Promise<Res> =>
  svc('select public.siege_pvp_report_verified($1, $2, $3, $4, $5) r', [match, u, J(result), J(stats), J(extra)]);
/** 손님이 들어온 때를 뒤로 (판 길이 ≤ 흐른 시간 확인을 지나게) */
const ageMatch = (match: number, min = 10) => db.query(`update public.siege_matches set joined_at = joined_at - make_interval(mins => $2) where id = $1`, [match, min]);
/** 열고 · 들어가고 · 시간을 보낸 판 */
async function pvpMatch(h: string, g: string, mode: string, dh = D0, dg = D0, sk: [string, string] = ['drum', 'drum']): Promise<{ match: number; seed: number }> {
  const o = await pvpOpen(h, g, mode, dh, dg, sk);
  if (o.error) throw new Error(`open: ${o.error}`);
  const j = await pvpJoin(g, o.ok.match, dg, sk[1]);
  if (j.error) throw new Error(`join: ${j.error}`);
  await ageMatch(o.ok.match);
  return o.ok;
}
const mrowOf = async (match: number) => (await db.query('select * from public.siege_matches where id = $1', [match])).rows[0] as Row;
const snap = async (u: string) => {
  const s = await state(u);
  const sia = (await db.query(`select count(*)::int n from public.sia_coin_logs where user_id = $1 and game = 'siege' and ref like 'pvp:%'`, [u])).rows[0].n;
  return JSON.stringify([s.rating, s.wins, s.losses, s.draws, s.coins, s.pvp_today, sia]);
};
// 1:1 덱도 쓸 수 있는 영웅만 (전에는 확인이 없었다)
ok((await pvpOpen(a, b, 'ranked')).error?.includes('bad game') === true, '모르는 mode');
ok((await pvpOpen(a, a, 'quick')).error?.includes('bad game') === true, '나와는 못 함');
ok((await call(a, `select public.siege_pvp_open($1, 'quick') r`, [b])).error?.includes('does not exist') === true, '옛 siege_pvp_open(상대, 방식) 은 없다 (옛 기기는 판을 못 연다)');
ok((await call(b, 'select public.siege_pvp_join(1) r')).error?.includes('does not exist') === true, '옛 siege_pvp_join(판) 은 없다');
await state(b);
await state(c);
ok((await pvpOpen(b, a, 'quick', D1, D0)).error?.includes('locked hero') === true, '방장: 안 열린 영웅 덱 → locked hero');
ok((await pvpOpen(a, b, 'quick', D0, ['rat', 'rat', 'ox', 'tiger', 'rabbit', 'dragon'])).error?.includes('bad deck') === true, '상대 덱 모양이 틀리면 bad deck');
ok((await pvpOpen(a, b, 'quick', D0, D0, ['drum', 'gong'])).error?.includes('bad skill') === true, '모르는 필살기 → bad skill');
const lockedJoin = (await pvpOpen(a, b, 'quick', D0, D1)).ok;
ok((await pvpJoin(b, lockedJoin.match, D1)).error?.includes('locked hero') === true, '손님: 안 열린 영웅 덱 → locked hero (판이 서지 않는다)');
ok((await mrowOf(lockedJoin.match)).joined_at === null, '거절된 손님은 들어온 것이 아니다');
await db.query(`delete from public.siege_matches where id = $1`, [lockedJoin.match]);
await db.query(`update public.siege_profiles set unlocked = unlocked || $2::text[] where user_id = any($1::uuid[])`, [[b, c], D1]);

const op = (await pvpOpen(a, b, 'quick', D0, D1, ['drum', 'bell'])).ok;
ok(op.match > 0 && op.seed >= 0 && op.rules === SIEGE_RULES, `판 열기 ${JSON.stringify(op)}`);
ok((await pvpJoin(c, op.match, D1, 'bell')).error?.includes('no match') === true, '상대가 아니면 못 들어감');
ok((await report(op.match, a, { winner: 0, ticks: 0 })).error?.includes('not joined') === true, '손님 전 보고 → not joined');
ok((await pvpJoin(b, op.match, D0, 'bell')).error?.includes('bad deck') === true, '손님 덱이 방장이 적은 것과 다르면 bad deck');
ok((await pvpJoin(b, op.match, D1, 'horn')).error?.includes('bad skill') === true, '손님 필살기가 다르면 bad skill');
const jn = (await pvpJoin(b, op.match, D1, 'bell')).ok;
ok(jn.seed === op.seed && jn.host === a && jn.guest === b && jn.mode === 'quick', '손님 들어가기');
ok(JSON.stringify(jn.decks) === JSON.stringify([D0, D1]) && JSON.stringify(jn.skills) === '["drum","bell"]', '들어간 답에 서버에 적힌 두 덱 · 필살기');
ok((await report(op.match, c, { winner: 0, ticks: 0 })).error?.includes('not player') === true, '다른 사람 보고 → not player');
// Edge Function 처럼 서버에 적힌 덱 · 필살기로 양쪽 봇 입력을 다시 돌린다
const pcfg: MatchConfig = { mode: 'pvp', seed: op.seed, decks: [D0, D1], skills: ['drum', 'bell'] };
const pin = botInputs(pcfg, [0, 1]);
const pout = replay(pcfg, pin);
const pres = { winner: pout.winner, ticks: pout.ticks };
// 판 길이가 흐른 시간보다 길다 (손님이 방금 들어왔다) → too fast, 아무것도 남지 않는다
const [sa0, sb0] = [await snap(a), await snap(b)];
ok((await report(op.match, a, { winner: 0, ticks: 3000 })).error?.includes('too fast') === true, '흐른 시간보다 긴 판 → too fast');
ok((await report(op.match, a, { winner: 0, quitBy: 1, ticks: 2400 })).error?.includes('too fast') === true, '지어낸 긴 판 뒤 상대 항복도 too fast');
ok((await mrowOf(op.match)).claim_host === null && (await snap(a)) === sa0, 'too fast 는 보고로 남지 않는다');
ok((await report(op.match, a, { winner: 2, ticks: 0 })).error?.includes('bad result') === true, '모르는 결과 → bad result');
await ageMatch(op.match);
// 이긴 사람(무승부면 방장)이 혼자 먼저 보낸다 → 기다린다. Elo · 승패 · 엽전 · 해피코인 · 미션 모두 그대로
const [first, second] = pout.winner === 1 ? [b, a] : [a, b];
await ageCoins();
const rep1 = (await report(op.match, first, pres, null, { bans: [-1, -1] })).ok;
ok(rep1.pending === true && rep1.recorded === false && rep1.done === false && rep1.winner == null && rep1.delta == null && rep1.coins == null, `이긴 사람 혼자 보낸 보고는 기다린다 ${JSON.stringify({ ...rep1, state: 0 })}`);
ok((await snap(a)) === sa0 && (await snap(b)) === sb0, '기다리는 동안 두 사람의 점수 · 승패 · 엽전 · 해피코인은 그대로');
ok((await mrowOf(op.match)).status === 'playing' && (await db.query(`select count(*)::int n from public.game_missions where game = 'siege' and user_id = any($1::uuid[])`, [[a, b]])).rows[0].n === 0, '판은 아직 열려 있고 미션도 그대로');
const rep1b = (await report(op.match, first, pres, null, { bans: [-1, -1] })).ok;
ok(rep1b.pending === true && rep1b.recorded === false && (await snap(a)) === sa0 && (await snap(b)) === sb0, '같은 보고를 또 보내도 그대로 기다린다');
ok((await report(op.match, first, null)).ok?.pending === true, '상태만 묻기 → 기다리는 중');
ok((await report(op.match, second, null)).ok?.pending === false, '아직 안 보낸 사람은 기다리는 것이 없다');
await state(first);
ok((await mrowOf(op.match)).status === 'playing', 'settle 시간이 안 된 판은 siege_state 가 기록하지 않는다');
// 상대의 같은 결과 → 한 번 기록
const ra0 = (await state(a)).rating;
const rep2 = (await report(op.match, second, pres, null, { bans: [-1, -1] })).ok;
const exp = pout.winner === -1 ? 0 : 16; // 같은 점수면 이긴 쪽 +16
ok(rep2.recorded === true && rep2.done === true && rep2.winner === pout.winner && rep2.pending === false, `두 보고가 같으면 기록 (이긴 편 ${pout.winner})`);
ok(Math.abs(rep2.delta) === exp, `Elo 변화 ±${exp} (${rep2.delta})`);
const coinOf = (side: number) => (pout.winner === side ? ECON.pvpWin : pout.winner === -1 ? ECON.pvpDraw : ECON.pvpLose);
ok(rep2.coins === coinOf(second === a ? 0 : 1), `두 번째 보고한 사람의 대전 엽전 ${rep2.coins}`);
const sa = await state(a);
const dA = second === a ? rep2.delta : -rep2.delta;
ok(sa.rating === ra0 + dA && sa.wins + sa.losses + sa.draws === 1 && sa.pvp_today === 1, '방장 점수 · 승패 · 오늘 판 수');
// 되풀이한 보고 (어느 쪽이든, 다른 결과라도): 저장된 결과만, 두 번 주지 않는다
const [sa1, sb1] = [await snap(a), await snap(b)];
const rep3 = (await report(op.match, first, pres)).ok;
ok(rep3.recorded === false && rep3.done === true && rep3.winner === pout.winner && rep3.delta === -rep2.delta && rep3.coins === coinOf(first === a ? 0 : 1), '먼저 보낸 사람이 다시 물으면 저장된 결과');
const rep4 = (await report(op.match, second, { winner: second === a ? 0 : 1, ticks: 10 })).ok;
ok(rep4.recorded === false && rep4.winner === pout.winner && rep4.disputed === false, '끝난 판에 다른 결과를 보내도 저장된 결과');
ok((await report(op.match, a, { void: true })).ok?.done === true, '끝난 판의 무효 알림은 아무것도 바꾸지 않는다');
ok((await snap(a)) === sa1 && (await snap(b)) === sb1, '되풀이한 보고는 두 번 주지 않는다');
ok((await db.query(`select count(*)::int n from public.sia_coin_logs where game = 'siege' and ref = $1`, [`pvp:${op.match}`])).rows[0].n <= 2, '해피코인은 판마다 한 사람에 한 번');

// 진 사람의 보고는 바로 기록: 점수 차에 따른 Elo (K 32)
const q2 = await pvpMatch(a, b, 'quick', D0, D1);
const [ra, rb] = [(await state(a)).rating, (await state(b)).rating];
const want = Math.round(ECON.eloK * (1 - 1 / (1 + 10 ** ((rb - ra) / 400))));
const q2r = (await report(q2.match, b, { winner: 0, ticks: 1000 })).ok;
ok(q2r.recorded === true && q2r.done === true && q2r.delta === -want && q2r.rating === rb - want && (await state(a)).rating === ra + want, `진 사람(손님)의 보고는 바로 기록: 방장 승 Elo +${want}`);
ok((await state(a)).wins >= 1, '빠른 대전 승 셈');
const q2a = (await report(q2.match, a, { winner: 0, ticks: 1000 })).ok;
ok(q2a.recorded === false && q2a.delta === want && (await state(a)).rating === ra + want, '이긴 사람의 나중 보고는 저장된 결과 (다시 주지 않는다)');

// 두 보고가 다르다 → disputed: 아무것도 주지 않고 점수도 그대로
{
  const [s0, s1] = [await snap(a), await snap(b)];
  const d1 = await pvpMatch(a, b, 'quick', D0, D1);
  ok((await report(d1.match, a, { winner: 0, quitBy: 1, ticks: 20 })).ok?.pending === true, '방장: 상대가 항복했다 (지어낸 보고) → 기다림');
  const dr = (await report(d1.match, b, { winner: 1, ticks: 2000 })).ok;
  ok(dr.disputed === true && dr.recorded === false && dr.done === false && dr.pending === false && dr.winner == null, '손님: 내가 이겼다 → disputed');
  ok((await mrowOf(d1.match)).status === 'disputed' && (await snap(a)) === s0 && (await snap(b)) === s1, 'disputed: 두 사람 모두 그대로');
  const dr2 = (await report(d1.match, a, { winner: 1, ticks: 2000 })).ok;
  ok(dr2.disputed === true && dr2.recorded === false && (await snap(a)) === s0, 'disputed 뒤에는 진 쪽 보고를 보내도 기록하지 않는다');
  // 같은 사람이 처음과 다른 결과를 또 보낸다
  const d2 = await pvpMatch(a, b, 'quick', D0, D1);
  await report(d2.match, a, { winner: 0, ticks: 100 });
  ok((await report(d2.match, a, { winner: -1, ticks: 100 })).ok?.disputed === true, '한 사람이 다른 결과를 또 보내면 disputed');
  // 무효 알림 (해시 어긋남 · 시작 못 한 기기)
  const d3 = await pvpMatch(a, b, 'quick', D0, D1);
  await report(d3.match, a, { winner: 0, quitBy: 1, ticks: 0 });
  ok((await report(d3.match, b, { void: true })).ok?.disputed === true, '이겼다는 보고 + 상대의 무효 알림 → disputed');
  const d4 = await pvpMatch(a, b, 'quick', D0, D1);
  ok((await report(d4.match, b, { void: true })).ok?.disputed === true, '무효 알림이 먼저 와도 disputed');
  ok((await report(d4.match, a, { winner: 0, quitBy: 1, ticks: 0 })).ok?.disputed === true && (await snap(a)) === s0, '그 뒤의 이겼다는 보고는 기록되지 않는다');
  // 밴이 다르다 (기기끼리 정한 값이라 보고의 한 부분)
  const d5 = await pvpMatch(a, b, 'quick', D0, D1);
  await report(d5.match, a, { winner: -1, ticks: 4800 }, null, { bans: [1, 2] });
  ok((await report(d5.match, b, { winner: -1, ticks: 4800 }, null, { bans: [0, 2] })).ok?.disputed === true, '결과는 같아도 밴이 다르면 disputed');
  ok((await snap(a)) === s0 && (await snap(b)) === s1, '어긋난 판들은 아무것도 바꾸지 않았다');
  const d6 = await pvpMatch(a, c, 'friend');
  ok((await report(d6.match, c, { winner: 0, ticks: 100 }, null, { bans: [1, -1] })).error?.includes('bad result') === true, '친구 대전의 밴 → bad result');
  ok((await report(d6.match, c, { winner: 0, ticks: 100 }, null, { bans: [9, -1] })).error?.includes('bad result') === true, '밴 모양이 틀리면 bad result');
  await db.query(`delete from public.siege_matches where id = $1`, [d6.match]);
}

// 이긴 사람만 보냈고 상대 보고가 끝내 없다 → 기다린 뒤(pending_min · settle_min) 다음 호출이 기록한다 (시아대전과 같다)
{
  const w1 = await pvpMatch(a, b, 'quick', D0, D1);
  const [r0, r1] = [(await state(a)).rating, (await state(b)).rating];
  const wd = Math.round(ECON.eloK * (1 - 1 / (1 + 10 ** ((r1 - r0) / 400))));
  ok((await report(w1.match, a, { winner: 0, ticks: 3000 }, null, { bans: [-1, -1] })).ok?.pending === true, '이긴 사람만 보냄 → 기다림');
  const [pm, sm] = (await db.query(`select public._siege_pvp_const('pending_min') p, public._siege_pvp_const('settle_min') s`)).rows.map((r: Row) => [r.p, r.s])[0];
  ok(pm === 3 && sm === 15, `기다리는 분 ${pm} · ${sm}`);
  await db.query(`update public.siege_matches set claim_at = now() - interval '4 minutes' where id = $1`, [w1.match]);
  await state(a);
  ok((await mrowOf(w1.match)).status === 'playing', '보고한 지 3분이 지나도 들어온 지 15분이 안 됐으면 기다린다');
  await db.query(`update public.siege_matches set joined_at = now() - interval '16 minutes', claim_at = now() - interval '2 minutes' where id = $1`, [w1.match]);
  await state(a);
  ok((await mrowOf(w1.match)).status === 'playing', '들어온 지 15분이 지나도 보고한 지 3분이 안 됐으면 기다린다');
  await db.query(`update public.siege_matches set claim_at = now() - interval '4 minutes' where id = $1`, [w1.match]);
  await ageCoins();
  ok((await state(b)).rating === r1 - wd && (await state(a)).rating === r0 + wd, `두 시간이 다 지나면 다음 siege_state 가 기록 (Elo ±${wd})`);
  const wrow = await mrowOf(w1.match);
  ok(wrow.status === 'done' && wrow.winner === 0 && wrow.claim === null && wrow.recorded_by === a, '기다린 판이 기록됨');
  const lateRep = (await report(w1.match, b, { winner: 1, ticks: 3000 })).ok;
  ok(lateRep.recorded === false && lateRep.done === true && lateRep.winner === 0 && (await state(a)).rating === r0 + wd, '기록된 뒤 온 상대 보고는 저장된 결과 (두 번 주지 않는다)');
  // 기다리는 판은 판 열기의 치우기(사흘)에서 빠진다
  const w2 = await pvpMatch(a, b, 'quick', D0, D1);
  await report(w2.match, a, { winner: 0, ticks: 100 });
  await db.query(`update public.siege_matches set created_at = now() - interval '4 days', joined_at = now() - interval '4 days', claim_at = now() - interval '4 days' where id = $1`, [w2.match]);
  const w3 = await pvpMatch(c, b, 'friend');
  ok((await mrowOf(w2.match)) !== undefined, '기다리는 보고가 있는 판은 남이 판을 열어도 지워지지 않는다');
  await db.query(`delete from public.siege_matches where id = $1`, [w3.match]);
  const w4 = (await pvpOpen(a, c, 'friend')).ok;
  ok((await mrowOf(w2.match)).status === 'done', '그 판의 사람이 판을 열면(siege_pvp_open) 기록된다');
  await db.query(`delete from public.siege_matches where id = $1`, [w4.match]);
}

// 두 사람 중 하나의 보고가 틀렸다 (상대 기기가 입력을 쏟아부어 목록이 한도를 넘음 등): siege-finish 가 그 사람의 무효로 남긴다
// → 상대가 혼자 보낸 '내가 이겼다' 는 기다린 시간이 지났어도 기록되지 않는다 (settle 이 돌기 전이면 언제든)
{
  const [s0, s1] = [await snap(a), await snap(b)];
  /** siege-finish 흉내: 틀린 보고는 거절하면서 무효로 남긴다 */
  const badReport = (match: number, u: string) => report(match, u, { void: true });
  const v1 = await pvpMatch(a, b, 'quick', D0, D1);
  ok((await report(v1.match, a, { winner: 0, ticks: 3000 })).ok?.pending === true, '공격자: 내가 이겼다 → 기다림');
  await db.query(`update public.siege_matches set joined_at = now() - interval '14 minutes', claim_at = now() - interval '10 minutes' where id = $1`, [v1.match]);
  ok((await badReport(v1.match, b)).ok?.disputed === true, '피해자의 틀린 보고(무효) → disputed');
  await db.query(`update public.siege_matches set joined_at = now() - interval '30 minutes' where id = $1`, [v1.match]);
  await state(a);
  await state(b);
  ok((await mrowOf(v1.match)).status === 'disputed' && (await snap(a)) === s0 && (await snap(b)) === s1, '시간이 지나도 그 판은 기록되지 않는다 (아무것도 주지 않음)');
  // 기다린 시간이 이미 다 지난 뒤(아직 아무도 settle 을 부르지 않음)에 온 무효 · 다른 결과도 막는다
  const v2 = await pvpMatch(a, b, 'quick', D0, D1);
  await report(v2.match, a, { winner: 0, ticks: 3000 });
  await db.query(`update public.siege_matches set joined_at = now() - interval '40 minutes', claim_at = now() - interval '30 minutes' where id = $1`, [v2.match]);
  ok((await badReport(v2.match, b)).ok?.disputed === true && (await snap(a)) === s0, '기다린 시간이 지난 뒤라도 기록 전이면 무효가 막는다');
  const v3 = await pvpMatch(a, b, 'quick', D0, D1);
  await report(v3.match, a, { winner: 0, ticks: 3000 });
  await db.query(`update public.siege_matches set joined_at = now() - interval '40 minutes', claim_at = now() - interval '30 minutes' where id = $1`, [v3.match]);
  const v3r = (await report(v3.match, b, { winner: 1, ticks: 3000 })).ok;
  ok(v3r.disputed === true && v3r.done === false && (await snap(a)) === s0 && (await snap(b)) === s1, '기다린 시간이 지난 뒤라도 기록 전이면 다른 결과가 막는다');
  // too fast 로 거절된 보고도 siege-finish 가 무효로 남긴다 (거절 자체는 남지 않으므로 따로 부른다)
  const v4 = await pvpMatch(a, b, 'quick', D0, D1);
  await report(v4.match, a, { winner: 0, ticks: 100 });
  ok((await report(v4.match, b, { winner: 1, ticks: 999999 })).error?.includes('too fast') === true && (await badReport(v4.match, b)).ok?.disputed === true, 'too fast 로 거절된 보고 → 무효 → disputed');
  ok((await snap(a)) === s0 && (await snap(b)) === s1, '틀린 보고가 낀 판들은 아무것도 바꾸지 않았다');
}

// 한 호출은 기다린 판을 하나만 기록한다 (두 사람의 줄을 판마다 잠그므로 — 여러 판을 이어 잠그지 않는다)
{
  const o1 = await pvpMatch(a, c, 'friend');
  const o2 = await pvpMatch(a, c, 'friend');
  await report(o1.match, a, { winner: 0, ticks: 100 });
  await report(o2.match, a, { winner: 0, ticks: 100 });
  await db.query(`update public.siege_matches set joined_at = now() - interval '20 minutes', claim_at = now() - interval '10 minutes' where id = any($1::bigint[])`, [[o1.match, o2.match]]);
  await state(a);
  const n1 = (await db.query(`select count(*)::int n from public.siege_matches where id = any($1::bigint[]) and status = 'done'`, [[o1.match, o2.match]])).rows[0].n;
  await state(c);
  const n2 = (await db.query(`select count(*)::int n from public.siege_matches where id = any($1::bigint[]) and status = 'done'`, [[o1.match, o2.match]])).rows[0].n;
  ok(n1 === 1 && n2 === 2, `siege_state 한 번에 한 판씩 기록 (${n1} → ${n2})`);
  // 보고가 이 판을 기록했으면 같은 호출에서 다른 판은 기록하지 않는다
  const o3 = await pvpMatch(a, c, 'friend');
  const o4 = await pvpMatch(a, c, 'friend');
  await report(o3.match, a, { winner: 0, ticks: 100 });
  await db.query(`update public.siege_matches set joined_at = now() - interval '20 minutes', claim_at = now() - interval '10 minutes' where id = $1`, [o3.match]);
  ok((await report(o4.match, c, { winner: 0, ticks: 100 })).ok?.recorded === true && (await mrowOf(o3.match)).status === 'playing', '판을 기록한 보고는 다른 기다린 판을 같이 기록하지 않는다');
  ok((await report(o4.match, c, null)).ok?.done === true && (await mrowOf(o3.match)).status === 'done', '다음 호출이 기록한다');
}

// 덱을 서버에 두기 전에 연 판 (옛 방식): 들어갈 수 없고 기록되지 않는다
{
  const o = (await pvpOpen(a, b, 'quick', D0, D1)).ok;
  await db.query(`update public.siege_matches set decks = null, skills = null where id = $1`, [o.match]);
  ok((await pvpJoin(b, o.match, D1)).error?.includes('old rules') === true, '덱이 없는 판에는 못 들어감 (old rules)');
  await db.query(`update public.siege_matches set joined_at = now() - interval '10 minutes', status = 'playing' where id = $1`, [o.match]);
  const s0 = await snap(b);
  const r = (await report(o.match, a, { winner: 1, ticks: 100 })).ok;
  ok(r.recorded === false && r.done === false && (await snap(b)) === s0, '덱이 없는 판은 진 사람 보고로도 기록하지 않는다');
  await db.query(`delete from public.siege_matches where id = $1`, [o.match]);
}

// 친구 대전은 점수가 안 바뀐다 · 하루 엽전 10판
const raF = (await state(a)).rating;
const fr = await pvpMatch(a, c, 'friend');
await ageCoins();
const frr = (await report(fr.match, c, { winner: 0, ticks: 2000 })).ok;
ok(frr.recorded === true && frr.delta === 0 && frr.coins === ECON.pvpLose && (await state(a)).rating === raF, '친구 대전: 점수 그대로, 엽전은 받음');
ok((await report(fr.match, a, null)).ok?.coins === ECON.pvpWin, '친구 대전 이긴 사람 엽전');
ok((await state(c)).wins === 0 && (await state(c)).losses === 0, '친구 대전은 승패에 안 셈');
// 시작하자마자(600틱 안) 항복한 판: 엽전 · 해피코인 없음 (둘이 바로 항복을 되풀이해 받는 것 막기). 600틱 뒤 항복은 그대로 받는다
const eq = await pvpMatch(a, c, 'friend');
const eqr = (await report(eq.match, c, { winner: 0, quitBy: 1, ticks: 40 })).ok;
ok(eqr.recorded === true && eqr.coins === 0 && eqr.gotCoin === false && (await report(eq.match, a, null)).ok?.coins === 0, '1:1 바로 항복: 엽전 · 해피코인 없음');
const lq = await pvpMatch(a, c, 'friend');
const lqr = (await report(lq.match, c, { winner: 0, quitBy: 1, ticks: 600 })).ok;
ok(lqr.coins === ECON.pvpLose && (await report(lq.match, a, null)).ok?.coins === ECON.pvpWin, '1:1 30초 뒤 항복: 엽전은 받음');
// 빠른 대전의 바로 항복: 엽전은 없고 승패 · Elo 는 남는다 (20261216102227 의 규칙 그대로) — 진 사람이 스스로 보낸 판만
{
  const e1 = await pvpMatch(a, b, 'quick', D0, D1);
  const [r0, l0] = [(await state(b)).rating, (await state(b)).losses];
  const er = (await report(e1.match, b, { winner: 0, quitBy: 1, ticks: 40 })).ok;
  ok(er.recorded === true && er.coins === 0 && er.delta < 0 && (await state(b)).rating === r0 + er.delta && (await state(b)).losses === l0 + 1, '빠른 대전 바로 항복(진 사람의 보고): 엽전 없음, 승패 · Elo 는 남김');
  const e2 = await pvpMatch(a, b, 'quick', D0, D1);
  const r1 = (await state(b)).rating;
  ok((await report(e2.match, a, { winner: 0, quitBy: 1, ticks: 40 })).ok?.pending === true && (await state(b)).rating === r1, '상대가 바로 항복했다는 보고 혼자서는 상대 Elo 를 움직이지 못한다');
  await db.query(`delete from public.siege_matches where id = $1`, [e2.match]);
}
await db.query(`update public.siege_profiles set pvp_today = $2, pvp_day = public._kst_today() where user_id = $1`, [a, ECON.pvpDailyCap]);
const fr2 = await pvpMatch(a, c, 'friend');
await report(fr2.match, c, { winner: 0, ticks: 2000 });
const capped = (await report(fr2.match, a, null)).ok;
ok(capped.done === true && capped.coins === 0, '하루 10판 넘으면 대전 엽전 0');
// 5분 지나면 못 들어감
const late = (await pvpOpen(a, c, 'quick')).ok;
await db.query(`update public.siege_matches set created_at = now() - interval '6 minutes' where id = $1`, [late.match]);
ok((await pvpJoin(c, late.match)).error?.includes('too late') === true, '5분 지나면 too late');

// ---- 랭킹 ----
const sr = await as(b, 'select * from public.siege_stage_ranking order by place');
ok(sr.length >= 2 && sr[0].total_stars >= sr[sr.length - 1].total_stars && sr.every((r) => r.user_id !== adm), `공략 랭킹 ${sr.map((r) => `${r.nickname}:${r.total_stars}`).join(' ')}`);
ok('reached_at' in sr[0] && 'cleared' in sr[0] && sr[0].total === sr.length, '공략 랭킹 열');
const pr = await as(null, 'select * from public.siege_pvp_ranking order by place');
ok(pr.length === 2 && pr.every((r) => typeof r.tier === 'string' && r.top_heroes.length === 3), `대전 랭킹 (빠른 대전만) ${pr.map((r) => `${r.nickname}:${r.rating}:${r.tier}:${r.top_heroes}`).join(' ')}`);
ok(!pr.some((r) => r.user_id === c), '친구 대전만 한 사람은 대전 랭킹에 없음');
ok((await db.query(`select public._siege_tier(899)->>'name' a, public._siege_tier(900)->>'name' b, public._siege_tier(1450)->>'name' c, public._siege_tier(-50)->>'name' d`)).rows
  .every((r: Row) => r.a === '나무' && r.b === '돌' && r.c === '용' && r.d === '나무'), '등급 경계');

// ---- 하루 미션 ----
if (!(await db.query(`select public._mission_const('siege') k`)).rows[0].k) {
  ok((await report(op.match, a, null)).ok?.missions == null, "미션 표가 없으면 미션만 건너뜀");
  await db.exec(`alter function public._mission_const(text) rename to _mission_const_base;
    create function public._mission_const(p text) returns jsonb language sql immutable as $$
      select case when p = 'siege' then '${JSON.stringify(missionConst(MISSIONS))}'::jsonb else public._mission_const_base(p) end $$;`);
}
const runsOf = async (u: string) => Number((await db.query(`select coalesce((stats->>'runs')::int, 0) n from public.game_missions where user_id = $1 and game = 'siege'`, [u])).rows[0]?.n ?? 0);
{
  const s = await start(c, '1-1');
  const cfg: MatchConfig = { mode: 'solo', seed: s.ok.seed, stage: '1-1', decks: [D0, []], levels: s.ok.levels, upgrades: s.ok.upgrades };
  const ins = botInputs(cfg);
  const out = replay(cfg, ins);
  await backdate(s.ok.run);
  const r = (await svc('select public.siege_finish_verified($1, $2, $3) r', [s.ok.run, { winner: out.winner, ticks: out.ticks, stars: out.stars }, missionStats(out, 0, 'solo')])).ok;
  ok(r?.missions?.list?.length === 3 && (await runsOf(c)) === 1, '혼자하기 판 → 미션 (판 1)');
  const q = await start(c, '1-1');
  const qr = (await svc('select public.siege_finish_verified($1, $2, $3) r', [q.ok.run, { winner: 1, ticks: 10, stars: 0, quitBy: 0 }, { runs: 1 }])).ok;
  ok(qr && qr.missions == null && (await runsOf(c)) === 1, '바로 그만둔 판은 미션 안 셈');
  const mt = (await call(c, `select public.mission_today('siege') r`)).ok;
  ok(mt?.list?.length === 3, "mission_today('siege')");
}
{
  const [ra0, rc0] = [await runsOf(a), await runsOf(c)];
  const m = await pvpMatch(a, c, 'friend', D0, D1);
  const cfg: MatchConfig = { mode: 'pvp', seed: m.seed, decks: [D0, D1] };
  const out = replay(cfg, botInputs(cfg, [0, 1]));
  const st = [missionStats(out, 0, 'pvp'), missionStats(out, 1, 'pvp')];
  const res = { winner: out.winner, ticks: out.ticks };
  // 이긴 사람(무승부면 방장)이 먼저: 기다리는 동안은 미션도 세지 않는다
  const [w, l] = out.winner === 1 ? [c, a] : [a, c];
  const r0 = (await report(m.match, w, res, st)).ok;
  ok(r0?.pending === true && r0?.missions == null && (await runsOf(a)) === ra0 && (await runsOf(c)) === rc0, '1:1 기다리는 보고는 미션을 세지 않는다');
  const r1 = (await report(m.match, l, res, st)).ok;
  ok(r1?.recorded === true && r1?.missions?.list?.length === 3, '1:1 판이 기록될 때 → 보고한 사람의 미션');
  ok((await runsOf(a)) === ra0 + 1 && (await runsOf(c)) === rc0 + 1, '1:1 판이 기록될 때 두 사람 모두 판 1');
  const r2 = (await report(m.match, w, res, st)).ok;
  ok(r2?.recorded === false && r2?.missions == null && (await runsOf(a)) === ra0 + 1 && (await runsOf(c)) === rc0 + 1, '나중 보고는 다시 안 셈');
}

// ---- 판본 2: 성 필살기 · 오늘의 도전 · 무한 방어 · 밴 · 다시 보기 (20261223112024_siege_fun.sql) ----
{
  const e = await signUp('siegee');
  const coinLogs = async () => (await db.query(`select count(*)::int n from public.sia_coin_logs where game = 'siege' and user_id = $1`, [e])).rows[0].n;
  const special = (u: string, kind: string, deck = D0) => call(u, 'select public.siege_special_start($1, $2) r', [kind, deck]);
  const s0 = await state(e);
  ok(s0.skill === 'drum' && s0.endless_best === 0 && s0.endless_today === 0 && Number.isInteger(s0.daily?.seed) && /^\d{4}-\d\d-\d\d$/.test(s0.daily?.day), `상태에 skill · endless · daily ${JSON.stringify(s0.daily)}`);
  ok((await call(e, `select public.siege_save_skill('fire') r`)).error?.includes('bad skill') === true, '모르는 필살기 → bad skill');
  ok((await call(e, `select public.siege_save_skill('bell') r`)).ok?.skill === 'bell', '필살기 저장');
  const st1 = await start(e, '1-1');
  ok(st1.ok?.skill === 'bell' && (await db.query('select skill, kind from public.siege_runs where id = $1', [st1.ok.run])).rows[0].skill === 'bell', 'siege_start 가 필살기를 판에 적는다');
  ok((await call(e, `select public.siege_special_verified(1, '{}'::jsonb, 1) r`)).error?.includes('permission') === true, '사람은 siege_special_verified 못 부름');
  ok((await special(e, 'weekly')).error?.includes('bad kind') === true, '모르는 방식 → bad kind');
  ok((await special(e, 'daily')).error?.includes('locked stage') === true, '오늘의 도전: 1지역을 깨기 전에는 잠김');
  await db.query(`insert into public.siege_stages (user_id, stage, stars) values ($1, '1-1', 1), ($1, '1-2', 1), ($1, '1-3', 1)`, [e]);
  ok((await special(e, 'endless')).error?.includes('locked stage') === true, '무한 방어: 3지역을 깨기 전에는 잠김');
  ok((await special(e, 'daily', ['rat', 'ox', 'tiger', 'rabbit', 'dragon', 'horse'])).error?.includes('locked hero') === true, '오늘의 도전도 덱 검사');

  // 오늘의 도전: Edge Function 처럼 다시 돌려 점수를 넘긴다
  const finishSpecial = async (run: number, inputs: Input[], cfgOf: (ru: Row) => MatchConfig) => {
    const ru = (await db.query('select * from public.siege_runs where id = $1', [run])).rows[0] as Row;
    const out = replay(cfgOf(ru), inputs);
    const r = await svc('select public.siege_special_verified($1, $2, $3) r', [run, { winner: out.winner, ticks: out.ticks, stars: out.stars, castle: out.castle, quitBy: out.quitBy ?? null }, ru.kind === 'daily' ? dailyScore(out) : out.ticks]);
    return { r, out };
  };
  const dailyCfg = (ru: Row): MatchConfig => ({ mode: 'solo', seed: Number(ru.seed), daily: true, decks: [ru.deck, []], skills: [ru.skill] });
  const d1 = await special(e, 'daily');
  ok(d1.ok?.seed === s0.daily.seed && d1.ok?.kind === 'daily' && d1.ok?.day === s0.daily.day && d1.ok?.skill === 'bell', `오늘의 도전 시작: 모두 같은 씨앗 ${d1.ok?.seed}`);
  await db.query(`insert into public.siege_stages (user_id, stage, stars) values ($1, '1-3', 1) on conflict do nothing`, [c]);
  ok((await special(c, 'daily')).ok?.seed === d1.ok.seed, '다른 사람도 같은 씨앗');
  const dcfg: MatchConfig = { mode: 'solo', seed: d1.ok.seed, daily: true, decks: [D0, []], skills: ['bell'] };
  const dIn = botInputs(dcfg);
  ok((await finishSpecial(d1.ok.run, dIn, dailyCfg)).r.error?.includes('too fast') === true, '오늘의 도전: 너무 빨리 끝난 판은 too fast');
  await backdate(d1.ok.run);
  const n0 = await coinLogs();
  const c0 = (await state(e)).coins;
  const f1 = await finishSpecial(d1.ok.run, dIn, dailyCfg);
  ok(f1.r.ok?.kind === 'daily' && f1.r.ok.score === dailyScore(f1.out) && f1.r.ok.best === f1.r.ok.score && f1.r.ok.improved === true && f1.r.ok.coins === ECON.dailyCoins,
    `오늘의 도전 기록: ${dailyDef(d1.ok.seed).mod} 점수 ${f1.r.ok?.score} 엽전 ${f1.r.ok?.coins}`);
  ok(f1.r.ok.place === 1 && f1.r.ok.total === 1 && f1.r.ok.state.coins === c0 + ECON.dailyCoins && f1.r.ok.state.daily.best === f1.r.ok.score && f1.r.ok.state.daily.plays === 1, '오늘의 도전: 등수 · 엽전 · 상태');
  ok((await coinLogs()) === n0, '오늘의 도전은 해피코인을 주지 않는다');
  ok((await finishSpecial(d1.ok.run, dIn, dailyCfg)).r.error?.includes('done') === true, '같은 판 두 번 → done');
  // 두 번째 판: 엽전 없음, 가장 좋은 점수만 남는다. 바로 그만둔 판은 0점 · 엽전 없음
  const d2 = await special(e, 'daily');
  await backdate(d2.ok.run);
  const f2 = await finishSpecial(d2.ok.run, [[0, 0, 'quit']], dailyCfg);
  ok(f2.r.ok?.coins === 0 && f2.r.ok.score === 0 && f2.r.ok.best === f1.r.ok.score && f2.r.ok.improved === false && f2.r.ok.state.daily.plays === 2, '오늘의 도전 두 번째 판: 엽전 0, 최고 점수 유지');
  // 관리자는 순위에서 빠진다
  await db.query(`insert into public.siege_stages (user_id, stage, stars) values ($1, '1-3', 1) on conflict do nothing`, [adm]);
  const da = await special(adm, 'daily');
  await backdate(da.ok.run);
  await svc('select public.siege_special_verified($1, $2, $3) r', [da.ok.run, { winner: 0, ticks: 2000 }, 99999]);
  const rk = (await call(e, 'select public.siege_daily_ranking() r')).ok;
  ok(rk.total === 1 && rk.top.length === 1 && rk.top[0].me === true && rk.mine.place === 1 && rk.mine.plays === 2 && rk.seed === d1.ok.seed, `오늘의 도전 순위 (관리자 제외) ${JSON.stringify(rk.top)}`);
  ok((await call(e, `select public.siege_daily_ranking('2020-01-01') r`)).error?.includes('bad day') === true, '너무 옛 날짜 → bad day');
  ok((await call(null, 'select public.siege_daily_ranking() r')).error !== undefined, 'anon 은 순위 못 부름');
  // 스테이지 판 함수로는 끝낼 수 없다 / 스테이지 판을 특수 함수로도
  const d3 = await special(e, 'daily');
  ok((await svc('select public.siege_finish_verified($1, $2) r', [d3.ok.run, { winner: 0, stars: 3, ticks: 1000 }])).error !== undefined, '오늘의 도전 판은 siege_finish_verified 로 못 끝냄');
  ok((await svc('select public.siege_special_verified($1, $2, $3) r', [st1.ok.run, { winner: 0, ticks: 1000 }, 5])).error?.includes('no run') === true, '스테이지 판은 siege_special_verified 로 못 끝냄');

  // 무한 방어
  await db.query(`insert into public.siege_stages (user_id, stage, stars) select $1, r || '-' || s, 1 from generate_series(2, 3) r, generate_series(1, 3) s`, [e]);
  const en = await special(e, 'endless');
  ok(en.ok?.kind === 'endless' && en.ok.levels.rat === 1 && en.ok.skill === 'bell', '무한 방어 시작');
  const endCfg = (ru: Row): MatchConfig => ({ mode: 'solo', seed: Number(ru.seed), endless: true, decks: [ru.deck, []], levels: ru.levels, upgrades: ru.upgrades, skills: [ru.skill] });
  const eIn = botInputs({ mode: 'solo', seed: en.ok.seed, endless: true, decks: [D0, []], levels: en.ok.levels, upgrades: en.ok.upgrades, skills: ['bell'] });
  await db.query(`update public.siege_runs set started_at = now() - interval '30 minutes' where id = $1`, [en.ok.run]);
  const c1 = (await state(e)).coins;
  const fe = await finishSpecial(en.ok.run, eIn, endCfg);
  const wantC = Math.min(ECON.endlessDailyCap, endlessCoins(fe.out.ticks, ECON.endlessTicksPerCoin));
  ok(fe.r.ok?.kind === 'endless' && fe.r.ok.score === fe.out.ticks && fe.r.ok.best === fe.out.ticks && fe.r.ok.improved === true && fe.r.ok.coins === wantC && fe.r.ok.place === 1,
    `무한 방어 기록: ${fe.out.ticks}틱 → 엽전 ${fe.r.ok?.coins} (${JSON.stringify(fe.r.error ?? '')})`);
  ok(fe.r.ok.state.coins === c1 + wantC && fe.r.ok.state.endless_best === fe.out.ticks && fe.r.ok.state.endless_today === wantC, '무한 방어: 엽전 · 최고 기록 · 오늘 받은 엽전');
  // 하루 한도 · 바로 그만두기 · 더 낮은 기록
  await db.query('update public.siege_profiles set endless_today = $2 where user_id = $1', [e, ECON.endlessDailyCap - 3]);
  const en2 = await special(e, 'endless');
  await db.query(`update public.siege_runs set started_at = now() - interval '30 minutes' where id = $1`, [en2.ok.run]);
  const fe2 = (await svc('select public.siege_special_verified($1, $2, $3) r', [en2.ok.run, { winner: 1, ticks: 2000 }, 2000])).ok;
  ok(fe2.coins === 3 && fe2.improved === false && fe2.best === fe.out.ticks && fe2.state.endless_today === ECON.endlessDailyCap, '무한 방어 하루 엽전 한도');
  const en3 = await special(e, 'endless');
  const fe3 = (await svc('select public.siege_special_verified($1, $2, $3) r', [en3.ok.run, { winner: 1, ticks: 100, quitBy: 0 }, 100])).ok;
  ok(fe3.coins === 0, '무한 방어 바로 그만두기: 엽전 없음');
  await db.query(`update public.siege_profiles set endless_best = 99999, endless_at = now() where user_id = $1`, [adm]);
  const er = await as(e, 'select * from public.siege_endless_ranking order by place');
  ok(er.length === 1 && er[0].user_id === e && er[0].ticks === fe.out.ticks && er[0].place === 1 && er[0].total === 1, '무한 방어 랭킹 (관리자 제외)');
  ok((await coinLogs()) === n0, '무한 방어도 해피코인을 주지 않는다');

  // 1:1: 필살기 · 밴 저장 + 빠른 대전 다시 보기
  const q = await pvpMatch(a, b, 'quick', D0, D1, ['horn', 'bell']);
  const qcfg: MatchConfig = { mode: 'pvp', seed: q.seed, decks: [D0, D1], skills: ['horn', 'bell'], bans: [2, 0] };
  const qin = botInputs(qcfg, [0, 1]);
  const qout = replay(qcfg, qin);
  const extra = { bans: qcfg.bans, inputs: qin };
  const qres = { winner: qout.winner, ticks: qout.ticks };
  const [qw, ql] = qout.winner === 1 ? [b, a] : [a, b];
  const nRep = (await db.query('select count(*)::int n from public.siege_replays')).rows[0].n;
  ok((await report(q.match, qw, qres, null, extra)).ok?.pending === true && (await db.query('select count(*)::int n from public.siege_replays')).rows[0].n === nRep, '기다리는 보고는 다시 보기에 없다');
  const qr = (await report(q.match, ql, qres, null, extra)).ok;
  ok(qr?.recorded === true, '필살기 · 밴이 있는 빠른 대전 기록');
  const mrow = (await db.query('select skills, bans from public.siege_matches where id = $1', [q.match])).rows[0];
  ok(JSON.stringify(mrow.skills) === '["horn","bell"]' && JSON.stringify(mrow.bans) === '[2,0]', '판에 필살기 · 밴 저장');
  const rl = (await call(a, 'select public.siege_replay_list() r')).ok;
  ok(rl.mine.length === 1 && Number(rl.mine[0].match) === Number(q.match) && rl.mine[0].me === 0 && rl.mine[0].names.length === 2 && rl.mine[0].ticks === qout.ticks, `내 다시 보기 목록 ${JSON.stringify(rl.mine[0]?.names)}`);
  const rlc = (await call(e, 'select public.siege_replay_list() r')).ok;
  ok(rlc.mine.length === 0 && rlc.top.length === 1 && rlc.top[0].place >= 1, '상위권 다시 보기 목록 (다른 사람이 본다)');
  const rg = (await call(e, 'select public.siege_replay_get($1) r', [q.match])).ok;
  const again = replay({ mode: 'pvp', seed: rg.seed, decks: rg.decks, skills: rg.skills, bans: rg.bans }, rg.inputs);
  ok(rg.rules === SIEGE_RULES && again.hash === qout.hash && again.winner === qout.winner && rg.me === -1, '받은 다시 보기를 돌리면 같은 판');
  // 상위권도 내 판도 아닌 판: 관리자는 랭킹에서 빠지므로 두 사람을 잠깐 관리자로
  await db.query('update public.profiles set is_admin = true where id = any($1)', [[a, b]]);
  ok((await call(e, 'select public.siege_replay_get($1) r', [q.match])).error?.includes('no match') === true, '목록에 나오지 않는 남의 판 → no match');
  ok((await call(a, 'select public.siege_replay_get($1) r', [q.match])).ok?.me === 0, '내 판은 언제나 본다');
  await db.query('update public.profiles set is_admin = false where id = any($1)', [[a, b]]);
  ok((await call(e, 'select public.siege_replay_get(999999) r')).error?.includes('no match') === true, '없는 다시 보기 → no match');
  ok((await call(null, 'select public.siege_replay_list() r')).error !== undefined, 'anon 은 다시 보기 못 부름');
  ok((await as(a, 'select 1').then(() => db.query('set role authenticated').then(() => db.query('select * from public.siege_replays')).then(() => false, () => true).finally(() => db.exec('reset role')))), '사람은 siege_replays 표를 직접 못 읽음');
  // 친구 대전 · 입력 없는 보고는 보관하지 않는다
  const fq = await pvpMatch(a, b, 'friend', D0, D1);
  ok((await report(fq.match, b, { winner: 0, ticks: 3000 }, null, { bans: [-1, -1], inputs: qin })).ok?.recorded === true, '친구 대전 기록');
  const oq = await pvpMatch(a, b, 'quick', D0, D1);
  ok((await report(oq.match, b, { winner: 0, ticks: 3000 })).ok?.recorded === true, '입력 없는 보고도 기록');
  ok((await db.query('select count(*)::int n from public.siege_replays')).rows[0].n === 1, '친구 대전 · 입력 없는 보고는 다시 보기에 없음');
}

// 같은 두 사람의 빠른 대전: 하루 rated_pair_day 판까지만 Elo · 승패 (둘이 짜고 바로 항복을 되풀이해 점수를 옮기는 것 막기)
{
  const cap = (await db.query(`select public._siege_pvp_const('rated_pair_day') n`)).rows[0].n as number;
  const ratedToday = async () => (await db.query(`select count(*)::int n from public.siege_matches where status = 'done' and mode = 'quick'
    and ((host = $1 and guest = $2) or (host = $2 and guest = $1))`, [a, b])).rows[0].n as number;
  ok(cap === 10, `하루 점수 판 수 ${cap}`);
  let last: any = null;
  for (let n = await ratedToday(); n < cap; n++) {
    // 방장 · 손님을 바꿔 가며 (두 방향을 한 쌍으로 센다): 진 쪽이 0틱에 항복했다고 스스로 보낸다
    const [h, g, dh, dg] = n % 2 ? [b, a, D1, D0] : [a, b, D0, D1];
    const m = await pvpMatch(h, g, 'quick', dh, dg);
    last = (await report(m.match, g, { winner: 0, quitBy: 1, ticks: 0 })).ok;
  }
  ok((await ratedToday()) === cap && (last === null || last.delta !== 0), `${cap}판째까지는 점수가 움직인다`);
  const [sa0, sb0] = [await state(a), await state(b)];
  const m = await pvpMatch(a, b, 'quick', D0, D1);
  const over = (await report(m.match, b, { winner: 0, quitBy: 1, ticks: 0 })).ok;
  const [sa1, sb1] = [await state(a), await state(b)];
  ok(over.recorded === true && over.delta === 0 && sa1.rating === sa0.rating && sb1.rating === sb0.rating && sa1.wins === sa0.wins && sb1.losses === sb0.losses, `${cap + 1}판째부터는 Elo · 승패가 그대로`);
  ok((await mrowOf(m.match)).deltas[0].rated === false, 'deltas 에 rated = false');
  // 다른 상대와의 판은 그대로 센다
  await state(c);
  const m2 = await pvpMatch(a, c, 'quick', D0, D0);
  ok((await report(m2.match, c, { winner: 0, quitBy: 1, ticks: 0 })).ok?.delta < 0 && (await mrowOf(m2.match)).deltas[0].rated === true, '다른 상대와의 빠른 대전은 점수가 움직인다');
}

// 해피코인 기록
const logs = (await db.query(`select count(*)::int n from public.sia_coin_logs where game = 'siege'`)).rows[0].n;
ok(logs > 0, `sia_coin_logs siege ${logs}줄`);

console.log(`\n${checks - fails}/${checks} 통과`);
if (fails) process.exit(1);
