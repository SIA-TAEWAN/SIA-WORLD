/**
 * 서버 JSON ↔ 규칙의 상태. 화면(games/twelve/src/net/api.ts)과 Edge Function twelve-action 이 같이 쓴다.
 *
 *   parseProfile(json)      _twelve_state_json 이 준 모양 → TwelveProfile (값을 고치지 않는다 — 서버가 다시 저장해도 그대로)
 *   normalize(json)         parseProfile + 화면 · 기기 저장용 손질 (범위 · 모르는 장비 빼기 · 무기는 꼭 하나 · 처음이면 처음 장비)
 *   parseServerState(json)  twelve_load 가 준 state → TwelveServerState (판 · 탑 판 · 씨앗처럼 화면에 보내지 않는 것까지)
 *
 * 판 씨앗(run.seed · tower.seed)은 TwelveServerState 에만 있다. 화면에 가는 답은 action.ts 의 buildReply 가 예전 RPC 와 같은 모양으로 만든다.
 */
import { BAG, MAX_PLUS, POTION, POTION_SIZES } from './data/economy.ts';
import { isHero, type HeroId } from './data/heroes.ts';
import { SLOTS, itemDef, type Item, type Slot } from './data/items.ts';
import { REGIONS, type Mode } from './data/regions.ts';
import type { Pity } from './drops.ts';
import { emptyProfile, type MapRecord, type TowerRecord, type TwelveProfile } from './progress.ts';
import type { MapSim, TowerSim } from './replay.ts';
import type { TowerRun } from './tower.ts';

export const num = (v: unknown, d = 0) =>
  typeof v === 'number' && Number.isFinite(v) ? v : typeof v === 'string' && v.trim() !== '' && Number.isFinite(Number(v)) ? Number(v) : d;
const obj = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
const modeOf = (v: unknown): Mode => (v === 'hard' ? 'hard' : 'normal');
const idOf = (v: unknown): string | null => (v === null || v === undefined || v === '' ? null : String(v));

// ---------- 그대로 읽기 (서버) ----------

function parseMaps(v: unknown): Record<string, MapRecord> {
  const out: Record<string, MapRecord> = {};
  for (const [id, r] of Object.entries(obj(v))) {
    const o = obj(r);
    out[id] = { stars: num(o.stars), clears: num(o.clears), best: num(o.best) };
  }
  return out;
}
function parsePity(v: unknown): Record<string, Pity> {
  const out: Record<string, Pity> = {};
  for (const [r, c] of Object.entries(obj(v))) {
    const o = obj(c);
    out[r] = { elite: num(o.elite), boss: num(o.boss), key: num(o.key) };
  }
  return out;
}
const parseKeys = (v: unknown): number[] => (Array.isArray(v) ? v.map((x) => num(x)) : []);
function parseTower(v: unknown): TowerRecord | null {
  if (!v || typeof v !== 'object') return null;
  const o = obj(v);
  const cps: Record<string, number> = {};
  for (const [f, t] of Object.entries(obj(o.cps))) if (t !== null && t !== '' && Number.isFinite(Number(t))) cps[f] = num(t);
  return { floor: num(o.floor), time: num(o.time), level: num(o.level, 1), hero: String(o.hero ?? 'rat') as HeroId, at: typeof o.at === 'string' ? o.at : '', cps };
}

/** _twelve_state_json 의 모양 그대로 (서버가 읽은 상태를 규칙에 넣을 때) */
export function parseProfile(v: unknown): TwelveProfile {
  const o = obj(v);
  const eq = obj(o.eq);
  const pots = Array.isArray(o.potions) ? o.potions : [];
  return {
    level: num(o.level, 1),
    exp: num(o.exp),
    coins: num(o.coins),
    stones: num(o.stones),
    mode: modeOf(o.mode),
    hero: String(o.hero ?? 'rat') as HeroId,
    bag: num(o.bag, BAG.size),
    potions: [0, 1].map((s) => Array.from({ length: POTION_SIZES }, (_, z) => num((pots[s] as unknown[] | undefined)?.[z]))),
    eq: { weapon: idOf(eq.weapon), armor: idOf(eq.armor), acc: idOf(eq.acc) },
    items: (Array.isArray(o.items) ? o.items : []).map((x) => {
      const it = obj(x);
      return { id: String(it.id ?? ''), base: String(it.base ?? ''), plus: num(it.plus), lock: !!it.lock, box: !!it.box };
    }),
    maps: { normal: parseMaps(obj(o.maps).normal), hard: parseMaps(obj(o.maps).hard) },
    keys: { normal: parseKeys(obj(o.keys).normal), hard: parseKeys(obj(o.keys).hard) },
    pity: { normal: parsePity(obj(o.pity).normal), hard: parsePity(obj(o.pity).hard) },
    codex: Array.isArray(o.codex) ? o.codex.map(String) : [],
    tower: parseTower(o.tower),
  };
}

// ---------- 손질해서 읽기 (화면 · 기기 저장) ----------

const int = (v: unknown, min: number, max: number, dflt = min) => (Number.isFinite(Number(v)) ? Math.max(min, Math.min(max, Math.floor(Number(v)))) : dflt);

/** 저장된 값(기기·서버)을 프로필 모양으로. 장비가 하나도 없는(처음이거나 깨진) 기록은 처음 장비로 */
export function normalize(v: unknown): TwelveProfile {
  const o = obj(v);
  const p = parseProfile(v);
  const e = emptyProfile();
  const seen = new Set<string>();
  const items: Item[] = [];
  for (const it of p.items) {
    if (!it.id || seen.has(it.id) || !itemDef(it.base)) continue;
    seen.add(it.id);
    items.push({ ...it, plus: int(it.plus, 0, MAX_PLUS) });
  }
  const fresh = !items.length;
  const eq: Record<Slot, string | null> = { ...e.eq };
  if (!fresh) {
    for (const slot of SLOTS) {
      const it = items.find((x) => x.id === p.eq[slot]);
      eq[slot] = it && !it.box && itemDef(it.base)!.slot === slot ? it.id : null;
    }
    // 무기는 꼭 하나 들고 있어야 한다
    eq.weapon ??= items.find((x) => !x.box && itemDef(x.base)!.slot === 'weapon')?.id ?? null;
  }
  const recs = (m: Record<string, MapRecord>) => {
    const out: Record<string, MapRecord> = {};
    for (const [id, r] of Object.entries(m)) if (r.clears > 0) out[id] = { stars: r.stars & 7, clears: Math.floor(r.clears), best: Math.max(0, r.best || 0) };
    return out;
  };
  const regions = (list: number[]) => [...new Set(list.filter((n) => Number.isInteger(n) && n >= 1 && n <= REGIONS))].sort((a, b) => a - b);
  const pities = (m: Record<string, Pity>) => {
    const out: Record<string, Pity> = {};
    for (const [r, c] of Object.entries(m)) {
      if (!(Number(r) >= 1 && Number(r) <= REGIONS)) continue;
      const row = { elite: int(c.elite, 0, 9999), boss: int(c.boss, 0, 9999), key: int(c.key, 0, 9999) };
      if (row.elite || row.boss || row.key) out[String(Number(r))] = row;
    }
    return out;
  };
  const t = p.tower;
  const tower: TowerRecord | null = t
    ? {
        floor: int(t.floor, 0, 1e6),
        time: int(t.time, 0, 1e9),
        level: int(t.level, 1, 99),
        hero: isHero(t.hero) ? t.hero : 'rat',
        at: t.at,
        cps: Object.fromEntries(Object.entries(t.cps).filter(([f]) => Number.isInteger(Number(f)) && Number(f) > 0).map(([f, s]) => [String(Number(f)), Math.max(0, Math.floor(s))])),
      }
    : null;
  return {
    level: int(o.level, 1, 99),
    exp: int(o.exp, 0, 1e12),
    coins: int(o.coins, 0, 1e12),
    stones: int(o.stones, 0, 1e9),
    mode: p.mode,
    hero: isHero(p.hero) ? p.hero : e.hero,
    bag: int(o.bag, BAG.size, BAG.max),
    potions: [0, 1].map((s) =>
      Array.from({ length: POTION_SIZES }, (_, z) => (Array.isArray((o.potions as unknown[] | undefined)?.[s]) ? int(p.potions[s][z], 0, POTION.max) : e.potions[s][z])),
    ),
    eq,
    items: fresh ? e.items : items,
    maps: { normal: recs(p.maps.normal), hard: recs(p.maps.hard) },
    keys: { normal: regions(p.keys.normal), hard: regions(p.keys.hard) },
    pity: { normal: pities(p.pity.normal), hard: pities(p.pity.hard) },
    codex: [...new Set(p.codex.filter((b) => itemDef(b)))],
    tower,
  };
}

// ---------- 서버 안에서만 쓰는 상태 ----------

/** 끝내지 않은(또는 이번에 끝낸) 맵 판 — twelve_runs 의 한 줄. seed 는 화면에 가지 않는다 */
export interface MapRun {
  id: string;
  map: string;
  mode: Mode;
  hero: string;
  seed: number;
  /** 시작할 때의 레벨 · 엽전 획득 장신구 (%) */
  level: number;
  coinPct: number;
  /** 시작 시각 (ms) */
  startedAt: number;
  done: boolean;
  /** 184: 이 판 바로 앞에 같은 맵 · 모드로 이어서 깨지 못한 판 수 (twelve_load 가 센다 → '안 쓰러지고' 별의 deaths) */
  fails?: number;
  /** 끝낸 뒤 (twelve_finish 가 적던 것) */
  time?: number;
  cleared?: boolean;
  exp?: number;
  coins?: number;
  report?: Record<string, unknown>;
  /** 서버가 다시 돌려 보는 전투 (replay.ts — 184 부터. null = 184 전에 시작한 판: 예전처럼 보고를 받는다) */
  sim: MapSim | null;
}
/** 새로 시작하는 맵 판 (twelve_commit 이 줄을 만들고 판 번호를 정한다) */
export interface NewRun {
  map: string;
  mode: Mode;
  hero: string;
  seed: number;
  level: number;
  coinPct: number;
  sim: MapSim;
}
/** 겹침 검사에 쓰는, 끝난 다른 판 (시작 시각 ms · 판 시간 초) */
export interface NearRun {
  startedAt: number;
  time: number;
}

/**
 * twelve_load 가 준 상태. 규칙(action.ts)은 이것을 고쳐 twelve_commit 으로 넘긴다.
 *   now   서버 시각 (ms) — 규칙은 이 시각으로 돈다
 *   cat   이 게임의 고양이를 샀는지 (071 owned_characters)
 *   rand  서버가 고른 무작위 수 (0 ~ 2³¹-2, 예전 twelve_start 의 floor(random() * 2147483647)) — 새 판 씨앗
 *   run · near  끝내려는 맵 판과 그 앞뒤에 끝난 판들 (twelve_finish 만)
 *   tower       보고하는 탑 판 (twelve_tower_floor · _end 만)
 *   newRun · newTower  이번 동작으로 시작한 판 (규칙이 채운다)
 */
export interface TwelveServerState {
  profile: TwelveProfile;
  now: number;
  cat: boolean;
  rand: number;
  run: MapRun | null;
  near: NearRun[];
  tower: TowerRun | null;
  newRun: NewRun | null;
  newTower: TowerRun | null;
}

/** 판 줄의 sim (twelve_runs.sim) — 서버가 적은 것이라 모양만 본다 */
function parseMapSim(v: unknown): MapSim | null {
  const o = obj(v);
  if (!o.init || typeof o.init !== 'object') return null;
  return { init: o.init as MapSim['init'], ticks: num(o.ticks), snap: typeof o.snap === 'string' ? o.snap : null };
}
function parseTowerSim(v: unknown): TowerSim | null {
  const o = obj(v);
  if (!o.init || typeof o.init !== 'object' || !Array.isArray(o.stock)) return null;
  const c = o.carry && typeof o.carry === 'object' ? obj(o.carry) : null;
  return { init: o.init as TowerSim['init'], stock: o.stock as number[][], carry: c ? { hp: num(c.hp), mp: num(c.mp) } : null };
}

function parseRun(v: unknown): MapRun | null {
  if (!v || typeof v !== 'object') return null;
  const o = obj(v);
  const r: MapRun = {
    id: String(o.id ?? ''),
    map: String(o.map ?? ''),
    mode: modeOf(o.mode),
    hero: String(o.hero ?? ''),
    seed: num(o.seed),
    level: num(o.level, 1),
    coinPct: num(o.coinPct),
    startedAt: num(o.startedAt),
    done: o.done === true,
    sim: parseMapSim(o.sim),
  };
  if (o.fails !== undefined && o.fails !== null) r.fails = num(o.fails);
  if (o.time !== undefined && o.time !== null) r.time = num(o.time);
  if (typeof o.cleared === 'boolean') r.cleared = o.cleared;
  if (o.exp !== undefined && o.exp !== null) r.exp = num(o.exp);
  if (o.coins !== undefined && o.coins !== null) r.coins = num(o.coins);
  if (o.report && typeof o.report === 'object') r.report = o.report as Record<string, unknown>;
  return r;
}
function parseNewRun(v: unknown): NewRun | null {
  if (!v || typeof v !== 'object') return null;
  const o = obj(v);
  return { map: String(o.map ?? ''), mode: modeOf(o.mode), hero: String(o.hero ?? ''), seed: num(o.seed), level: num(o.level, 1), coinPct: num(o.coinPct), sim: parseMapSim(o.sim)! };
}
function parseTowerRun(v: unknown): TowerRun | null {
  if (!v || typeof v !== 'object') return null;
  const o = obj(v);
  return {
    id: String(o.id ?? ''),
    hero: String(o.hero ?? 'rat') as HeroId,
    seed: num(o.seed),
    coinPct: num(o.coinPct),
    floor: num(o.floor),
    base: num(o.base),
    played: num(o.played),
    at: num(o.at),
    done: o.done === true,
    startedAt: num(o.startedAt),
    sim: parseTowerSim(o.sim),
  };
}

export function parseServerState(v: unknown): TwelveServerState {
  const o = obj(v);
  return {
    profile: parseProfile(o.profile),
    now: num(o.now),
    cat: o.cat === true,
    rand: num(o.rand),
    run: parseRun(o.run),
    near: (Array.isArray(o.near) ? o.near : []).map((x) => ({ startedAt: num(obj(x).startedAt), time: num(obj(x).time) })),
    tower: parseTowerRun(o.tower),
    newRun: parseNewRun(o.newRun),
    newTower: parseTowerRun(o.newTower),
  };
}
