/**
 * 시아열두길 동작 하나 = 규칙 함수 하나 (Edge Function twelve-action 이 서버 시각으로 부른다 — 139_twelve_action.sql).
 * 이름은 예전 SQL RPC 에서 'twelve_' 를 뺀 것, 인자는 그 RPC 의 인자 순서 그대로:
 *
 *   state()                        twelve_state            (들어올 때: 관리자 계정의 엽전 · 강화석 · 시아코인 1만은 SQL 이 한다)
 *   set_mode(mode) · set_hero(hero)
 *   start(map, mode, hero)         → { run, seed }
 *   finish(run, report)            → { state, result }      판 씨앗은 서버에만 있다 (twelve_load 가 읽어 준다)
 *   tower_start(floor, hero)       → { run, seed, base }
 *   tower_floor(run, floor, time, potions) → { state, result }
 *   tower_end(run, potions)
 *   equip(item) · unequip(slot) · lock(item, on) · claim(items) · sell(items) · scrap(items) · enhance(item) · buy(what, n)
 *
 * runAction(state, name, args) 는 서버 상태(TwelveServerState)를 고친 복사본과, 화면에 줄 답을 만들 재료를 돌려준다.
 * 화면에 가는 답은 buildReply 가 twelve_commit 의 답(새 상태 · 새 장비 번호 · 새 판 번호 · 시아코인)으로 예전 RPC 와 같은 모양으로 만든다.
 * 거절은 RuleError (글자는 예전 SQL 의 raise exception 과 같다). 인자 모양이 틀리면 RuleError('bad input').
 */
import { mapOf } from './data/maps.ts';
import { floorKind } from './data/tower.ts';
import { LIMITS, applyReport, checkReport, checkStart, coinBonus, mapReward, potionGrid, setHero, setMode, type RunReport } from './progress.ts';
import { buy, claim, enhance, equip, scrap, sell, setLock, unequip } from './rules.ts';
import { applyTowerFloor, beginTower, checkTowerFloor, checkTowerStart, endTower } from './tower.ts';
import type { EnemyKind } from './data/enemies.ts';
import type { HeroId } from './data/heroes.ts';
import type { Mode } from './data/regions.ts';
import type { TwelveServerState } from './state-json.ts';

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

/** 동작 결과: 새 서버 상태 · 화면에 줄 답의 재료 · 줄 시아코인 (기록 번호) */
export interface ActResult {
  state: TwelveServerState;
  /** 답 모양: state = 새 상태만 (예전 RPC 대부분) · result = { state, result } · run = { run, seed, base? } */
  reply: 'state' | 'result' | 'run';
  result?: Record<string, unknown>;
  seed?: number;
  base?: number;
  /** _grant_sia_coin(user, 'twelve', ref) 로 줄 기록 번호 (SQL 이 준다 — 중복 · 15초 · 하루 한도는 SQL 안에서) */
  grants: string[];
}
type Action = (st: TwelveServerState, a: readonly unknown[]) => ActResult;
const plain = (st: TwelveServerState): ActResult => ({ state: st, reply: 'state', grants: [] });
const itemsOut = (list: { id: string; base: string; box: boolean }[]) => list.map((it) => ({ id: it.id, base: it.base, box: it.box }));

function finish(st: TwelveServerState, a: readonly unknown[]): ActResult {
  const run = st.run;
  if (!run || typeof a[0] !== 'string' || a[0].toLowerCase() !== run.id.toLowerCase()) throw new RuleError('no run');
  if (run.done) throw new RuleError('already finished');
  const map = mapOf(run.map);
  if (!map) throw new RuleError('bad map');
  const r = parseReport(a[1], run);
  why(checkReport(r));
  // 서버가 잰 시간 (예전 twelve_finish 와 같다)
  const elapsed = (st.now - run.startedAt) / 1000;
  if (elapsed < r.time - LIMITS.timeSlack) throw new RuleError('too early');
  if (elapsed > LIMITS.maxAge) throw new RuleError('too late');
  // 겹침 (101): 두 판의 최소 판 시간이 실제로 겹칠 때만
  for (const o of st.near) {
    const hit = o.startedAt > run.startedAt ? run.startedAt + (r.time - LIMITS.timeSlack) * 1000 > o.startedAt : o.startedAt + (o.time - LIMITS.timeSlack) * 1000 > run.startedAt;
    if (hit) throw new RuleError('overlap');
  }
  const p = st.profile;
  const before = p.level;
  const res = applyReport(p, r, run.seed, run.coinPct);
  const grants: string[] = [];
  // 시아코인: 깬 맵마다 1. 너무 짧은 판 · 내 레벨이 권장 레벨보다 coinLevelGap 이상 높은 맵은 없음
  if (r.cleared && r.time >= LIMITS.coinMinTime && before - mapReward(map, r.mode).level < LIMITS.coinLevelGap) grants.push(run.id);
  run.done = true;
  run.time = r.time;
  run.cleared = r.cleared;
  run.exp = res.exp;
  run.coins = res.coins;
  run.report = { time: r.time, cleared: r.cleared, kills: r.kills, elites: r.elites, boss: r.boss, chest: r.chest, deaths: r.deaths, potions: potionGrid(r.potions) };
  return { state: st, reply: 'result', result: { ...res, siaCoin: false, items: itemsOut(res.items) }, grants };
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
    st.newRun = { map, mode, hero, seed: st.rand, level: st.profile.level, coinPct: coinBonus(st.profile) };
    return { state: st, reply: 'run', seed: st.rand, grants: [] };
  },
  finish,
  tower_start: (st, a) => {
    const floor = intOrNull(a[0]);
    const hero = strOrNull(a[1]) ?? '';
    why(checkTowerStart(st.profile, floor ?? NaN, hero, st.cat));
    // 한 번에 한 판: 끝내지 않은 앞 판은 twelve_commit 이 끝난 것으로 한다
    st.newTower = beginTower(st.profile, floor!, hero as HeroId, '', st.rand, st.now);
    return { state: st, reply: 'run', seed: st.newTower.seed, base: st.newTower.base, grants: [] };
  },
  tower_floor: (st, a) => {
    const run = st.tower;
    if (!run || typeof a[0] !== 'string' || a[0].toLowerCase() !== run.id.toLowerCase()) throw new RuleError('no run');
    const floor = intOrNull(a[1]);
    const time = intOrNull(a[2]);
    // 예전 순서: 끝난 판 → 층 → 시간 (checkTowerFloor 가 같은 순서로 본다)
    why(checkTowerFloor(run, floor ?? NaN, time ?? NaN, a[3] ?? undefined, st.now));
    const res = applyTowerFloor(st.profile, run, floor!, time!, (a[3] ?? undefined) as number[][] | undefined, st.now);
    const grants = floorKind(floor!) === 'boss' ? [`${run.id}:${floor}`] : [];
    return { state: st, reply: 'result', result: { ...res, siaCoin: false, items: itemsOut(res.items) }, grants };
  },
  tower_end: (st, a) => {
    const run = st.tower;
    if (!run || typeof a[0] !== 'string' || a[0].toLowerCase() !== run.id.toLowerCase()) throw new RuleError('no run');
    why(endTower(st.profile, run, a[1] ?? undefined));
    return plain(st);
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

/** twelve_load 에 넘길 판 번호: finish → 맵 판, tower_floor · tower_end → 탑 판 (uuid 가 아니면 없음 → 'no run') */
export function loadArgs(name: string, args: readonly unknown[]): { run: string | null; tower: string | null } {
  const id = typeof args[0] === 'string' && UUID.test(args[0]) ? args[0] : null;
  return { run: name === 'finish' ? id : null, tower: name === 'tower_floor' || name === 'tower_end' ? id : null };
}

/** 저장해도 되는 상태인지: 숫자는 모두 유한한 정수 (규칙이 실수로 NaN · 소수를 만들면 저장하지 않는다) */
export function checkState(st: unknown): void {
  const walk = (v: unknown, path: string): void => {
    if (typeof v === 'number') {
      if (!Number.isSafeInteger(v)) throw new Error(`state ${path} = ${v}`);
    } else if (Array.isArray(v)) v.forEach((x, i) => walk(x, `${path}[${i}]`));
    else if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) walk(x, `${path}.${k}`);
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
  /** 시아코인을 받았는지 */
  sia?: boolean;
}

/** 화면에 줄 답 — 예전 RPC 가 돌려주던 모양 그대로 (판 씨앗은 start · tower_start 가 예전처럼 주는 것 말고는 없다) */
export function buildReply(r: ActResult, saved: Saved): unknown {
  if (r.reply === 'run') return r.base === undefined ? { run: saved.run ?? null, seed: r.seed } : { run: saved.tower ?? null, seed: r.seed, base: r.base };
  if (r.reply === 'result') {
    const ids = saved.ids ?? {};
    const res = r.result ?? {};
    const items = (Array.isArray(res.items) ? res.items : []) as { id: string; base: string; box: boolean }[];
    return { state: saved.state, result: { ...res, siaCoin: saved.sia === true, items: items.map((it) => ({ ...it, id: ids[it.id] ?? it.id })) } };
  }
  return saved.state;
}
