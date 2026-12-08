/**
 * 시아열두길 동작 하나 = 규칙 함수 하나 (Edge Function twelve-action 이 서버 시각으로 부른다 — 139_twelve_action.sql).
 * 이름은 예전 SQL RPC 에서 'twelve_' 를 뺀 것, 인자는 그 RPC 의 인자 순서 그대로:
 *
 *   state()                        twelve_state            (들어올 때: 관리자 계정의 엽전 · 강화석 · 해피코인 1만은 SQL 이 한다)
 *   set_mode(mode) · set_hero(hero)
 *   start(map, mode, hero)         → { run, seed, init }
 *   run_chunk(run, from, log)      → { ticks }              (184) 맵 판의 입력 조각 — 서버가 그만큼 다시 돌려 둔다 (replay.ts)
 *   finish(run, { v, from, log }) → { state, result }  남은 입력으로 끝까지 다시 돌린 결과만 쓴다. 판 씨앗은 서버에만 있다
 *   tower_start(floor, hero)       → { run, seed, base, init }
 *   tower_floor(run, floor, { v, log }) → { state, result }   그 층의 입력을 다시 돌려 깼을 때만
 *   tower_end(run, { v, log })     마지막 층의 입력 (쓴 물약)
 *   tower_run(run)                 → { state, tower: { floor, done } }  탑 판이 어디까지 기록됐는지 (층 보고의 답을 못 받았을 때 — 바꾸는 것 없음)
 *
 * 184 전에 시작한 판(sim 이 없는 줄)은 예전 모양(보고한 숫자)을 그대로 받는다 — 맵 판은 2시간(LIMITS.maxAge) 뒤 'too late',
 * 탑 판도 시작한 지 2시간이 지나면 'old version' 이라, 배포한 뒤 두 시간이 지나면 이 길은 쓰이지 않는다.
 *   equip(item) · unequip(slot) · lock(item, on) · claim(items) · sell(items) · scrap(items) · enhance(item) · buy(what, n)
 *
 * runAction(state, name, args) 는 서버 상태(TwelveServerState)를 고친 복사본과, 화면에 줄 답을 만들 재료를 돌려준다.
 * 화면에 가는 답은 buildReply 가 twelve_commit 의 답(새 상태 · 새 장비 번호 · 새 판 번호 · 해피코인)으로 예전 RPC 와 같은 모양으로 만든다.
 * 거절은 RuleError (글자는 예전 SQL 의 raise exception 과 같다). 인자 모양이 틀리면 RuleError('bad input').
 */
import { mapOf } from './data/maps.ts';
import { floorKind } from './data/tower.ts';
import { LIMITS, applyReport, checkReport, checkStart, coinBonus, dropCtx, loadoutOf, mapReward, potionGrid, setHero, setMode, type RunReport } from './progress.ts';
import {
  REPLAY,
  ReplayError,
  TWELVE_REPLAY,
  decodeLog,
  newMapRun,
  newTowerFloor,
  replayInto,
  reportOf,
  restore,
  snapshot,
  towerNext,
  towerTime,
  type RunInit,
} from './replay.ts';
import { buy, claim, enhance, equip, scrap, sell, setLock, unequip } from './rules.ts';
import { mapRunStats, towerFloorStats, type MissionStats } from './missions.ts';
import { applyTowerFloor, beginTower, checkTowerFloor, checkTowerStart, endTower } from './tower.ts';
import type { EnemyKind } from './data/enemies.ts';
import type { HeroId } from './data/heroes.ts';
import type { Mode } from './data/regions.ts';
import type { MapRun, TwelveServerState } from './state-json.ts';

export class RuleError extends Error {}

const bad = (): never => {
  throw new RuleError('bad input');
};
const why = (w: string | null) => {
  if (w) throw new RuleError(w);
};
/** 정수 인자 (예전 RPC 의 int · bigint). null 은 그대로 null (예전 RPC 도 null 을 받아 제 글자로 거절했다) */
const intOrNull = (v: unknown): number | null => (v === null || v === undefined ? null : typeof v === 'number' && Number.isSafeInteger(v) ? v : bad());
const strOrNull = (v: unknown): string | null => (v === null || v === undefined ? null : typeof v === 'string' ? v : bad());
/** 장비 번호 → 규칙의 id (글자). null 은 '' (없는 장비 → 'no item') */
const itemId = (v: unknown) => {
  const n = intOrNull(v);
  return n === null ? '' : String(n);
};
const itemList = (v: unknown): string[] | null => (v === null || v === undefined ? null : Array.isArray(v) ? v.map(itemId) : bad());
/** uuid (판 번호) — 아니면 '' */
export const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// ---------- 판 결과 읽기 (예전 twelve_finish 의 1) 과 같은 순서 · 같은 글자) ----------

/** Postgres 의 '…'::int 처럼: 정수 숫자 또는 정수 글자만 (아니면 null) */
function pgInt(v: unknown): number | null {
  if (typeof v === 'number') return Number.isInteger(v) && Math.abs(v) <= 2147483647 ? v : null;
  if (typeof v === 'string' && /^\s*[+-]?\d+\s*$/.test(v)) {
    const n = Number(v);
    return Math.abs(n) <= 2147483647 ? n : null;
  }
  return null;
}
/** Postgres 의 '…'::boolean 처럼 */
function pgBool(v: unknown): boolean | null {
  if (typeof v === 'boolean') return v;
  const s = typeof v === 'number' ? String(v) : typeof v === 'string' ? v.trim().toLowerCase() : null;
  if (s === null || !s) return null;
  if (['t', 'tr', 'tru', 'true', 'y', 'ye', 'yes', 'on', '1'].includes(s)) return true;
  if (['f', 'fa', 'fal', 'fals', 'false', 'n', 'no', 'of', 'off', '0'].includes(s)) return false;
  return null;
}

/**
 * 화면이 보낸 판 결과(JSON) → RunReport. 모양 검사는 예전 SQL 과 같은 글자로:
 * 값이 빠지거나 숫자 · 참거짓이 아니면 'bad result', kills 가 객체가 아니면 'bad kills' (나머지 검사는 checkReport)
 */
export function parseReport(raw: unknown, run: { id: string; map: string; mode: Mode; hero: string }): RunReport {
  const o = raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, unknown>) : null;
  if (!o) throw new RuleError('bad result');
  const time = pgInt(o.time);
  const cleared = pgBool(o.cleared);
  const elites = pgInt(o.elites);
  const boss = pgBool(o.boss);
  const chest = pgBool(o.chest);
  const deaths = pgInt(o.deaths);
  if (time === null || cleared === null || elites === null || boss === null || chest === null || deaths === null) throw new RuleError('bad result');
  const kills = o.kills === undefined ? {} : o.kills;
  if (!kills || typeof kills !== 'object' || Array.isArray(kills)) throw new RuleError(time < 0 || time > LIMITS.maxTime ? 'bad time' : 'bad kills');
  return {
    run: run.id,
    map: run.map,
    mode: run.mode,
    hero: run.hero as HeroId,
    time,
    cleared,
    kills: kills as Partial<Record<EnemyKind, number>>,
    elites,
    boss,
    chest,
    deaths,
    potions: o.potions === undefined || o.potions === null ? undefined : (o.potions as number[][]),
  };
}

// ---------- 동작 ----------

/** 동작 결과: 새 서버 상태 · 화면에 줄 답의 재료 · 줄 해피코인 (기록 번호) */
export interface ActResult {
  state: TwelveServerState;
  /** 답 모양: state = 새 상태만 (예전 RPC 대부분) · result = { state, result } · run = { run, seed, base?, init } · chunk = { ticks } · tower = { state, tower: result } */
  reply: 'state' | 'result' | 'run' | 'chunk' | 'tower';
  result?: Record<string, unknown>;
  seed?: number;
  base?: number;
  /** 새 판: 전투를 만드는 데 쓴 것 (기기도 이것으로 만든다 — replay.ts) */
  init?: RunInit;
  /** run_chunk: 서버가 지금까지 돌린 간격 수 */
  ticks?: number;
  /** _grant_sia_coin(user, 'twelve', ref) 로 줄 기록 번호 (SQL 이 준다 — 중복 · 15초 · 하루 한도는 SQL 안에서) */
  grants: string[];
  /** 하루 미션 통계 (서버가 다시 돌린 판만 — missions.ts). twelve_commit 이 같은 저장에서 _mission_add('twelve') */
  missions?: MissionStats;
}
type Action = (st: TwelveServerState, a: readonly unknown[]) => ActResult;
const plain = (st: TwelveServerState): ActResult => ({ state: st, reply: 'state', grants: [] });
const itemsOut = (list: { id: string; base: string; box: boolean }[]) => list.map((it) => ({ id: it.id, base: it.base, box: it.box }));

/** 다시 돌려 보기의 거절 → 규칙의 거절 */
function replayed<T>(fn: () => T): T {
  try {
    return fn();
  } catch (e) {
    if (e instanceof ReplayError) throw new RuleError(e.message);
    throw e;
  }
}
const objArg = (v: unknown): Record<string, unknown> | null => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : null);
/** 기기가 보낸 다시 돌려 보기 인자 ({ v, … }) — 판본이 다르면 'old version' (기기는 새로 고친다) */
function replayArg(v: unknown, sim: { init: RunInit } | null | undefined): Record<string, unknown> {
  const o = objArg(v);
  if (!sim || !o || o.v !== TWELVE_REPLAY || sim.init.v !== TWELVE_REPLAY) throw new RuleError('old version');
  return o;
}

/** 끝내지 않은 맵 판 (판 번호가 맞아야) */
function openRun(st: TwelveServerState, id: unknown): MapRun {
  const run = st.run;
  if (!run || typeof id !== 'string' || id.toLowerCase() !== run.id.toLowerCase()) throw new RuleError('no run');
  if (run.done) throw new RuleError('already finished');
  return run;
}
/** 맵 판의 전투를 서버가 돌려 둔 데까지 연다 */
function mapState(run: MapRun) {
  const map = mapOf(run.map)!;
  const sim = run.sim!;
  return sim.snap ? replayed(() => restore(map, sim.snap!)) : newMapRun(map, run.mode, run.seed, sim.init);
}
/** 서버가 잰 시간보다 전투 시간이 길면 'too early', 너무 오래된 판은 'too late' */
function checkElapsed(st: TwelveServerState, since: number, simSec: number) {
  const elapsed = (st.now - since) / 1000;
  if (elapsed < simSec - LIMITS.timeSlack) throw new RuleError('too early');
  if (elapsed > LIMITS.maxAge) throw new RuleError('too late');
}

/** 맵 판의 입력 조각: 서버가 그만큼 다시 돌려 상태를 판 줄에 둔다 (판이 길어 끝에 한 번에 돌리면 CPU 한도를 넘을 수 있다) */
function runChunk(st: TwelveServerState, a: readonly unknown[]): ActResult {
  const run = openRun(st, a[0]);
  if (!run.sim || run.sim.init.v !== TWELVE_REPLAY) throw new RuleError('old version');
  const sim = run.sim;
  const from = intOrNull(a[1]);
  if (from === null || from < 0) bad();
  const log = replayed(() => decodeLog(a[2]));
  // 앞서 보낸 같은 조각 (답만 못 받았다): 이미 돌렸다
  if (log.ticks > 0 && from! + log.ticks === sim.ticks) return { state: st, reply: 'chunk', ticks: sim.ticks, grants: [] };
  if (from !== sim.ticks) throw new RuleError('bad tick');
  if (sim.ticks + log.ticks > REPLAY.maxTicks) throw new RuleError('bad log');
  const s = mapState(run);
  replayed(() => replayInto(s, log));
  checkElapsed(st, run.startedAt, s.t);
  sim.ticks += log.ticks;
  sim.snap = snapshot(s);
  return { state: st, reply: 'chunk', ticks: sim.ticks, grants: [] };
}

/** 맵 판 끝: 남은 입력으로 끝까지 다시 돌린 전투가 결과다 (184 전에 시작한 판만 예전처럼 보고를 받는다) */
function finish(st: TwelveServerState, a: readonly unknown[]): ActResult {
  const run = openRun(st, a[0]);
  const map = mapOf(run.map);
  if (!map) throw new RuleError('bad map');
  let r: RunReport;
  const verified = !!run.sim;
  if (run.sim) {
    const o = replayArg(a[1], run.sim);
    const from = pgInt(o.from);
    if (from === null) throw new RuleError('bad result');
    let log = replayed(() => decodeLog(o.log));
    if (from !== run.sim.ticks) {
      // 마지막 조각(run_chunk)이 닿았는데 답만 못 받아, 기기가 같은 입력을 끝에 다시 보냈다: 이미 돌렸다
      if (log.ticks > 0 && from + log.ticks === run.sim.ticks) log = { codes: [], counts: [], ticks: 0 };
      else throw new RuleError('bad tick');
    }
    if (from + log.ticks > REPLAY.maxTicks) throw new RuleError('bad log');
    const s = mapState(run);
    replayed(() => replayInto(s, log));
    // '안 쓰러지고' 별: 기기가 보낸 deaths 는 쓰지 않는다 — 서버가 센 앞의 깨지 못한 판 수 (twelve_load 의 fails)
    r = reportOf(s, run, run.fails ?? 0);
  } else r = parseReport(a[1], run);
  why(checkReport(r));
  // 서버가 잰 시간 (예전 twelve_finish 와 같다)
  checkElapsed(st, run.startedAt, r.time);
  // 겹침 (101): 두 판의 최소 판 시간이 실제로 겹칠 때만
  for (const o of st.near) {
    const hit = o.startedAt > run.startedAt ? run.startedAt + (r.time - LIMITS.timeSlack) * 1000 > o.startedAt : o.startedAt + (o.time - LIMITS.timeSlack) * 1000 > run.startedAt;
    if (hit) throw new RuleError('overlap');
  }
  const p = st.profile;
  const before = p.level;
  const res = applyReport(p, r, run.seed, run.coinPct);
  const grants: string[] = [];
  // 해피코인: 깬 맵마다 1. 너무 짧은 판 · 내 레벨이 권장 레벨보다 coinLevelGap 이상 높은 맵은 없음
  if (r.cleared && r.time >= LIMITS.coinMinTime && before - mapReward(map, r.mode).level < LIMITS.coinLevelGap) grants.push(run.id);
  run.done = true;
  run.time = r.time;
  run.cleared = r.cleared;
  run.exp = res.exp;
  run.coins = res.coins;
  run.report = { time: r.time, cleared: r.cleared, kills: r.kills, elites: r.elites, boss: r.boss, chest: r.chest, deaths: r.deaths, potions: potionGrid(r.potions) };
  // 하루 미션: 서버가 입력을 다시 돌린 판만 (184 전 판은 기기가 보고한 숫자라 세지 않는다)
  const missions = verified ? mapRunStats(r, res.stars) : undefined;
  return { state: st, reply: 'result', result: { ...res, siaCoin: false, items: itemsOut(res.items) }, grants, missions };
}

/** 끝없는 탑 판 (판 번호가 맞아야) */
function openTower(st: TwelveServerState, id: unknown) {
  const run = st.tower;
  if (!run || typeof id !== 'string' || id.toLowerCase() !== run.id.toLowerCase()) throw new RuleError('no run');
  // 184 전에 시작한 판은 시작한 지 LIMITS.maxAge 안에서만 예전처럼 받는다
  if (!run.sim && !run.done && st.now - (run.startedAt ?? 0) > LIMITS.maxAge * 1000) throw new RuleError('old version');
  return run;
}

export const ACTIONS: Record<string, Action> = {
  state: (st) => plain(st),
  set_mode: (st, a) => {
    why(setMode(st.profile, strOrNull(a[0]) ?? ''));
    return plain(st);
  },
  set_hero: (st, a) => {
    why(setHero(st.profile, strOrNull(a[0]) ?? '', st.cat));
    return plain(st);
  },
  start: (st, a) => {
    const map = strOrNull(a[0]) ?? '';
    const mode = (strOrNull(a[1]) ?? '') as Mode;
    const hero = strOrNull(a[2]) ?? '';
    why(checkStart(st.profile, map, mode, hero, st.cat));
    // 전투를 만드는 데 쓰는 것을 지금 정해 둔다 (그사이 장비 · 레벨 · 물약이 바뀌어도 이 판은 이것으로 다시 돌린다)
    const init: RunInit = {
      v: TWELVE_REPLAY,
      lo: loadoutOf(st.profile, hero as HeroId),
      stock: st.profile.potions.map((r) => [...r]),
      drops: dropCtx(st.profile, map, mode, st.rand),
    };
    st.newRun = { map, mode, hero, seed: st.rand, level: st.profile.level, coinPct: coinBonus(st.profile), sim: { init, ticks: 0, snap: null } };
    return { state: st, reply: 'run', seed: st.rand, init, grants: [] };
  },
  run_chunk: runChunk,
  finish,
  tower_start: (st, a) => {
    const floor = intOrNull(a[0]);
    const hero = strOrNull(a[1]) ?? '';
    why(checkTowerStart(st.profile, floor ?? NaN, hero, st.cat));
    // 한 번에 한 판: 끝내지 않은 앞 판은 twelve_commit 이 끝난 것으로 한다
    const init: RunInit = { v: TWELVE_REPLAY, lo: loadoutOf(st.profile, hero as HeroId), stock: st.profile.potions.map((r) => [...r]) };
    st.newTower = beginTower(st.profile, floor!, hero as HeroId, '', st.rand, st.now);
    st.newTower.sim = { init, stock: init.stock, carry: null };
    return { state: st, reply: 'run', seed: st.newTower.seed, base: st.newTower.base, init, grants: [] };
  },
  tower_floor: (st, a) => {
    const run = openTower(st, a[0]);
    const floor = intOrNull(a[1]);
    let time: number | null;
    let used: unknown;
    let next: ReturnType<typeof towerNext> | null = null;
    let missions: MissionStats | undefined;
    if (run.sim) {
      const o = replayArg(a[2], run.sim);
      // 예전 순서: 끝난 판 → 층 → (다시 돌려 본) 시간
      if (run.done) throw new RuleError('already finished');
      if (floor === null || floor !== run.floor + 1) throw new RuleError('bad floor');
      const s = newTowerFloor(floor, run.seed, run.sim.init, run.sim.stock, run.sim.carry);
      replayed(() => replayInto(s, decodeLog(o.log, REPLAY.floorTicks)));
      if (s.phase !== 'clear') throw new RuleError('not cleared');
      time = towerTime(run.played, s, floor);
      used = s.used.map((r) => [...r]);
      next = towerNext(s, floor);
      missions = towerFloorStats(s, true);
    } else {
      time = intOrNull(a[2]);
      used = a[3] ?? undefined;
    }
    // 예전 순서: 끝난 판 → 층 → 시간 (checkTowerFloor 가 같은 순서로 본다)
    why(checkTowerFloor(run, floor ?? NaN, time ?? NaN, used, st.now));
    const res = applyTowerFloor(st.profile, run, floor!, time!, used as number[][] | undefined, st.now);
    if (run.sim && next) {
      run.sim.stock = next.stock;
      run.sim.carry = next.carry;
    }
    const grants = floorKind(floor!) === 'boss' ? [`${run.id}:${floor}`] : [];
    return { state: st, reply: 'result', result: { ...res, siaCoin: false, items: itemsOut(res.items) }, grants, missions };
  },
  tower_end: (st, a) => {
    const run = openTower(st, a[0]);
    let used: unknown = a[1] ?? undefined;
    let missions: MissionStats | undefined;
    if (run.sim) {
      if (run.done) throw new RuleError('already finished');
      const o = replayArg(a[1], run.sim);
      // 마지막 층(깨지 못했거나 보고하지 못한 층)의 입력: 쓴 물약만 빠진다
      const s = newTowerFloor(run.floor + 1, run.seed, run.sim.init, run.sim.stock, run.sim.carry);
      replayed(() => replayInto(s, decodeLog(o.log, REPLAY.floorTicks)));
      used = s.used.map((r) => [...r]);
      // 마지막 층 (깨지 못한 층): 쓰러뜨린 요괴만 센다
      missions = towerFloorStats(s, false);
    }
    why(endTower(st.profile, run, used));
    return { ...plain(st), missions };
  },
  tower_run: (st, a) => {
    // 읽기만 한다 (판 씨앗은 주지 않는다) — 끝난 판도 답한다 (그사이 다른 요청이 끝냈을 수 있다)
    const run = st.tower;
    if (!run || typeof a[0] !== 'string' || a[0].toLowerCase() !== run.id.toLowerCase()) throw new RuleError('no run');
    return { state: st, reply: 'tower', result: { floor: run.floor, done: run.done }, grants: [] };
  },
  equip: (st, a) => {
    why(equip(st.profile, itemId(a[0])));
    return plain(st);
  },
  unequip: (st, a) => {
    why(unequip(st.profile, strOrNull(a[0]) ?? ''));
    return plain(st);
  },
  lock: (st, a) => {
    why(setLock(st.profile, itemId(a[0]), a[1] === true));
    return plain(st);
  },
  claim: (st, a) => {
    why(claim(st.profile, itemList(a[0]) ?? []));
    return plain(st);
  },
  sell: (st, a) => {
    why(sell(st.profile, itemList(a[0]) ?? []));
    return plain(st);
  },
  scrap: (st, a) => {
    why(scrap(st.profile, itemList(a[0]) ?? []));
    return plain(st);
  },
  enhance: (st, a) => {
    why(enhance(st.profile, itemId(a[0])));
    return plain(st);
  },
  buy: (st, a) => {
    const what = strOrNull(a[0]);
    if (what === null) throw new RuleError('bad item');
    // p_n 은 빠지면 1, null 이면 'bad count' (예전 twelve_buy(p_what, p_n default 1))
    const n = a.length < 2 ? 1 : intOrNull(a[1]);
    why(buy(st.profile, what, n ?? NaN));
    return plain(st);
  },
};

export const isAction = (name: unknown): name is string => typeof name === 'string' && Object.prototype.hasOwnProperty.call(ACTIONS, name);

/** twelve_load 에 넘길 판 번호: finish · run_chunk → 맵 판, tower_floor · tower_end · tower_run → 탑 판 (uuid 가 아니면 없음 → 'no run') */
export function loadArgs(name: string, args: readonly unknown[]): { run: string | null; tower: string | null } {
  const id = typeof args[0] === 'string' && UUID.test(args[0]) ? args[0] : null;
  return { run: name === 'finish' || name === 'run_chunk' ? id : null, tower: name === 'tower_floor' || name === 'tower_end' || name === 'tower_run' ? id : null };
}

/** 저장해도 되는 상태인지: 숫자는 모두 유한한 정수 (규칙이 실수로 NaN · 소수를 만들면 저장하지 않는다) */
export function checkState(st: unknown): void {
  const walk = (v: unknown, path: string): void => {
    if (typeof v === 'number') {
      if (!Number.isSafeInteger(v)) throw new Error(`state ${path} = ${v}`);
    } else if (Array.isArray(v)) v.forEach((x, i) => walk(x, `${path}[${i}]`));
    // sim = 다시 돌려 보는 전투 (replay.ts — 체력 · 능력치는 소수다. 전투 상태는 글자로 둔다)
    else if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) if (k !== 'sim') walk(x, `${path}.${k}`);
  };
  walk(st, 'state');
}

export function runAction(st: TwelveServerState, name: string, args: readonly unknown[]): ActResult {
  if (!isAction(name)) throw new RuleError('bad action');
  const r = ACTIONS[name](structuredClone(st), Array.isArray(args) ? args : []);
  checkState(r.state);
  return r;
}

/** twelve_commit 의 답 */
export interface Saved {
  /** 새 상태 (_twelve_state_json) */
  state: unknown;
  version: number;
  /** 이번에 만든 장비: 규칙이 붙인 임시 번호 → 표의 번호 */
  ids?: Record<string, string>;
  /** 새로 시작한 맵 판 · 탑 판 번호 */
  run?: string | null;
  tower?: string | null;
  /** 해피코인을 받았는지 */
  sia?: boolean;
  /** 하루 미션 (이 동작이 미션 통계를 넘겼고 서버에 미션 표가 있을 때) */
  missions?: unknown;
}

/** 화면에 줄 답 — 예전 RPC 가 돌려주던 모양 그대로 (판 씨앗은 start · tower_start 가 예전처럼 주는 것 말고는 없다) */
export function buildReply(r: ActResult, saved: Saved): unknown {
  if (r.reply === 'run') return r.base === undefined ? { run: saved.run ?? null, seed: r.seed, init: r.init } : { run: saved.tower ?? null, seed: r.seed, base: r.base, init: r.init };
  if (r.reply === 'chunk') return { ticks: r.ticks };
  if (r.reply === 'tower') return { state: saved.state, tower: r.result };
  if (r.reply === 'result') {
    const ids = saved.ids ?? {};
    const res = r.result ?? {};
    const items = (Array.isArray(res.items) ? res.items : []) as { id: string; base: string; box: boolean }[];
    return {
      state: saved.state,
      result: {
        ...res, siaCoin: saved.sia === true, items: items.map((it) => ({ ...it, id: ids[it.id] ?? it.id })),
        ...(saved.missions !== undefined ? { missions: saved.missions } : {}),
      },
    };
  }
  return saved.state;
}
