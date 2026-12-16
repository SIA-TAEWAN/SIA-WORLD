/**
 * 20261208022333_siege.sql 을 실제 Postgres(PGlite)에서 돌려 본다: 모든 마이그레이션을 차례로 올린 뒤
 * siege_state · siege_save_decks · siege_level_up · siege_upgrade · siege_start (판 잠금 · 덱 · 고양이) ·
 * (siege-finish 가 하는 일: 규칙으로 다시 돌리기 → siege_finish_verified) · 별 · 엽전 · 처음 깸 · 영웅 해금 · 도감 · 지역 열림 ·
 * 1:1 open / join / siege_pvp_verified (처음 보고만 기록, Elo, 하루 엽전 한도) · 랭킹 뷰 · 고양이 조건 · 권한 ·
 * 하루 미션 (20261208070414_siege_missions.sql: 혼자하기 · 1:1 첫 보고에서 두 사람, 바로 그만둔 판 · 나중 보고는 안 셈;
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
  ECON, HERO, SIEGE_RULES, SiegeAi, createSim, playAi, replay, soloCoins, stepSim, type Input, type MatchConfig, type Side,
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
ok((await call(a, `select public.siege_pvp_verified(1, $1, '{}'::jsonb, '[]'::jsonb) r`, [a])).error?.includes('permission') === true, '사람은 siege_pvp_verified 못 부름');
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

// ---- 1:1 ----
ok((await call(a, `select public.siege_pvp_open($1, 'ranked') r`, [b])).error?.includes('bad game') === true, '모르는 mode');
ok((await call(a, `select public.siege_pvp_open($1, 'quick') r`, [a])).error?.includes('bad game') === true, '나와는 못 함');
const op = (await call(a, `select public.siege_pvp_open($1, 'quick') r`, [b])).ok;
ok(op.match > 0 && op.seed >= 0 && op.rules === SIEGE_RULES, `판 열기 ${JSON.stringify(op)}`);
ok((await call(c, 'select public.siege_pvp_join($1) r', [op.match])).error?.includes('no match') === true, '상대가 아니면 못 들어감');
ok((await svc('select public.siege_pvp_verified($1, $2, $3, $4) r', [op.match, a, { winner: 0 }, [D0, D0]])).error?.includes('not joined') === true, '손님 전 보고 → not joined');
const jn = (await call(b, 'select public.siege_pvp_join($1) r', [op.match])).ok;
ok(jn.seed === op.seed && jn.host === a && jn.guest === b && jn.mode === 'quick', '손님 들어가기');
ok((await svc('select public.siege_pvp_verified($1, $2, $3, $4) r', [op.match, c, { winner: 0 }, [D0, D0]])).error?.includes('not player') === true, '다른 사람 보고 → not player');
// Edge Function 처럼 양쪽 봇 입력을 다시 돌린다
const D1 = ['horse', 'sheep', 'monkey', 'rooster', 'dog', 'pig'];
ok(D1.every((h) => HERO[h]), 'D1 영웅');
const pcfg: MatchConfig = { mode: 'pvp', seed: op.seed, decks: [D0, D1] };
const pin = botInputs(pcfg, [0, 1]);
const pout = replay(pcfg, pin);
const ra0 = (await state(a)).rating;
await ageCoins();
const rep1 = (await svc('select public.siege_pvp_verified($1, $2, $3, $4) r', [op.match, b, { winner: pout.winner, ticks: pout.ticks }, [D0, D1]])).ok;
const exp = pout.winner === -1 ? 0 : 16; // 같은 점수면 이긴 쪽 +16
ok(rep1.recorded === true && rep1.winner === pout.winner, `첫 보고 기록 (이긴 편 ${pout.winner})`);
ok(Math.abs(rep1.delta) === exp, `Elo 변화 ±${exp} (${rep1.delta})`);
const coinB = pout.winner === 1 ? ECON.pvpWin : pout.winner === 0 ? ECON.pvpLose : ECON.pvpDraw;
ok(rep1.coins === coinB, `손님 대전 엽전 ${coinB}`);
const sa = await state(a);
ok(sa.rating === ra0 - rep1.delta && sa.wins + sa.losses + sa.draws === 1 && sa.pvp_today === 1, '방장 점수 · 승패 · 오늘 판 수');
const rep2 = (await svc('select public.siege_pvp_verified($1, $2, $3, $4) r', [op.match, a, { winner: pout.winner === 0 ? 1 : 0 }, [D0, D1]])).ok;
ok(rep2.recorded === false && rep2.winner === pout.winner && rep2.delta === -rep1.delta, '두 번째 보고는 저장된 결과');
ok((await svc('select public.siege_pvp_verified($1, $2, null, null) r', [op.match, a])).ok?.recorded === false, '끝난 판은 결과 없이도 저장된 것');

// 이긴 빠른 대전: 점수 차에 따른 Elo (K 32)
const q2 = (await call(a, `select public.siege_pvp_open($1, 'quick') r`, [b])).ok;
await call(b, 'select public.siege_pvp_join($1) r', [q2.match]);
const [ra, rb] = [(await state(a)).rating, (await state(b)).rating];
const want = Math.round(ECON.eloK * (1 - 1 / (1 + 10 ** ((rb - ra) / 400))));
const q2r = (await svc('select public.siege_pvp_verified($1, $2, $3, $4) r', [q2.match, a, { winner: 0 }, [D0, D1]])).ok;
ok(q2r.delta === want && q2r.rating === ra + want && (await state(b)).rating === rb - want, `방장 승 Elo +${want} (${q2r.delta})`);
ok((await state(a)).wins >= 1, '빠른 대전 승 셈');

// 친구 대전은 점수가 안 바뀐다 · 하루 엽전 10판
const raF = (await state(a)).rating;
const fr = (await call(a, `select public.siege_pvp_open($1, 'friend') r`, [c])).ok;
await call(c, 'select public.siege_pvp_join($1) r', [fr.match]);
const frr = (await svc('select public.siege_pvp_verified($1, $2, $3, $4) r', [fr.match, a, { winner: 0 }, [D0, D0]])).ok;
ok(frr.delta === 0 && frr.coins === ECON.pvpWin && frr.rating === raF, '친구 대전: 점수 그대로, 엽전은 받음');
ok((await state(c)).wins === 0, '친구 대전은 승패에 안 셈');
// 시작하자마자(600틱 안) 항복한 판: 엽전 · 해피코인 없음 (둘이 바로 항복을 되풀이해 받는 것 막기). 600틱 뒤 항복은 그대로 받는다
const eq = (await call(a, `select public.siege_pvp_open($1, 'friend') r`, [c])).ok;
await call(c, 'select public.siege_pvp_join($1) r', [eq.match]);
const eqr = (await svc('select public.siege_pvp_verified($1, $2, $3, $4) r', [eq.match, a, { winner: 0, quitBy: 1, ticks: 40 }, [D0, D0]])).ok;
ok(eqr.recorded === true && eqr.coins === 0 && eqr.gotCoin === false, '1:1 바로 항복: 엽전 · 해피코인 없음');
const lq = (await call(a, `select public.siege_pvp_open($1, 'friend') r`, [c])).ok;
await call(c, 'select public.siege_pvp_join($1) r', [lq.match]);
const lqr = (await svc('select public.siege_pvp_verified($1, $2, $3, $4) r', [lq.match, a, { winner: 0, quitBy: 1, ticks: 600 }, [D0, D0]])).ok;
ok(lqr.coins === ECON.pvpWin, '1:1 30초 뒤 항복: 엽전은 받음');
await db.query(`update public.siege_profiles set pvp_today = $2, pvp_day = public._kst_today() where user_id = $1`, [a, ECON.pvpDailyCap]);
const fr2 = (await call(a, `select public.siege_pvp_open($1, 'friend') r`, [c])).ok;
await call(c, 'select public.siege_pvp_join($1) r', [fr2.match]);
const capped = (await svc('select public.siege_pvp_verified($1, $2, $3, $4) r', [fr2.match, a, { winner: 0 }, [D0, D0]])).ok;
ok(capped.coins === 0, '하루 10판 넘으면 대전 엽전 0');
// 5분 지나면 못 들어감
const late = (await call(a, `select public.siege_pvp_open($1, 'quick') r`, [c])).ok;
await db.query(`update public.siege_matches set created_at = now() - interval '6 minutes' where id = $1`, [late.match]);
ok((await call(c, 'select public.siege_pvp_join($1) r', [late.match])).error?.includes('too late') === true, '5분 지나면 too late');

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
  ok((await svc('select public.siege_pvp_verified($1, $2, null, null) r', [op.match, a])).ok?.missions == null, "미션 표가 없으면 미션만 건너뜀");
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
  const m = (await call(a, `select public.siege_pvp_open($1, 'friend') r`, [c])).ok;
  await call(c, 'select public.siege_pvp_join($1) r', [m.match]);
  const cfg: MatchConfig = { mode: 'pvp', seed: m.seed, decks: [D0, D1] };
  const out = replay(cfg, botInputs(cfg, [0, 1]));
  const st = [missionStats(out, 0, 'pvp'), missionStats(out, 1, 'pvp')];
  const r1 = (await svc('select public.siege_pvp_verified($1, $2, $3, $4, $5) r', [m.match, c, { winner: out.winner }, [D0, D1], JSON.stringify(st)])).ok;
  ok(r1?.recorded === true && r1?.missions?.list?.length === 3, '1:1 첫 보고 → 보고한 사람의 미션');
  ok((await runsOf(a)) === ra0 + 1 && (await runsOf(c)) === rc0 + 1, '1:1 첫 보고에서 두 사람 모두 판 1');
  const r2 = (await svc('select public.siege_pvp_verified($1, $2, $3, $4, $5) r', [m.match, a, { winner: out.winner }, [D0, D1], JSON.stringify(st)])).ok;
  ok(r2?.recorded === false && r2?.missions == null && (await runsOf(a)) === ra0 + 1, '나중 보고는 다시 안 셈');
}

// 해피코인 기록
const logs = (await db.query(`select count(*)::int n from public.sia_coin_logs where game = 'siege'`)).rows[0].n;
ok(logs > 0, `sia_coin_logs siege ${logs}줄`);

console.log(`\n${checks - fails}/${checks} 통과`);
if (fails) process.exit(1);
