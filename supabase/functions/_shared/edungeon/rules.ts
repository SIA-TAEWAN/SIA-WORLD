/**
 * 엘리멘탈 던전 규칙: 저장 상태와 동작. 화면 · 테스트 모드(?local=1) · 서버(edungeon-action)가 같은 코드를 쓴다.
 * 전투는 기기에서 돈다 (실시간 3D 라 서버가 똑같이 다시 돌릴 수 없다). 대신 —
 *   start  : 층의 씨앗과 떨어질 장비를 서버가 정해 상태에 적어 둔다
 *   finish : 기기는 '잡은 몬스터 번호 · 주운 장비 번호 · 걸린 시간'만 보낸다. 번호 · 시간 · 마릿수가 말이 되는지 보고, 보상은 여기서 계산한다
 * 장비 · 골드 · 강화 · 기술은 모두 여기서만 바뀐다.
 */
import {
  BASE, BOUNTIES, DIFFS, ELEMS, ELITE, GEM_MAX, GEM_OPT, GRADES, K, KNIGHTS, MOB, OPTS, OPT_IDS, REGIONS, SETS, SET_PCT, SET_SLOTS, SLOTS, WEAR,
  abyssLevel, curve, gemValue, monsterLevel, rankMul, type Elem, type OptId, type SlotId,
} from './data.ts';
import { genFloor, goalOf, type Floor } from './floor.ts';
import { Rng } from './rng.ts';

export const EDUNGEON_STATE = 1;
export class RuleError extends Error {}
const deny = (why: string): never => { throw new RuleError(why); };

export interface Item {
  id: number; s: SlotId; g: number; l: number; o: [OptId, number][];
  /** 강화 */ e: number;
  /** 홈: '' = 빈 홈 */ j: string[];
  /** 세트 (REGIONS 번호, −1 없음) */ k: number;
  /** 잠금: 팔기 · 분해에서 빠진다 */ x?: 1;
}
export type Mode = 'story' | 'abyss';
export interface Run { id: string; mode: Mode; region: number; floor: number; diff: number; lv: number; seed: number; at: number; drops: Record<string, Item>; gems: Record<string, string> }
export interface Reward { id: string; won: boolean; xp: number; gold: number; items: Item[]; melted: number; dust: number; gems: string[]; lvFrom: number; lvTo: number; first: boolean; unlocked: string[]; record: boolean; coin?: boolean }
export interface EdState {
  /** 처음 고른 기사 (아직 안 골랐으면 null). 나머지는 지역 보스를 깰 때마다 ELEMS 차례로 열린다 */ first: Elem | null;
  v: number; knight: Elem; lv: number; xp: number; gold: number; dust: number; nid: number; pity: number;
  bag: Item[]; stash: Item[]; eq: Record<string, Item>; gems: Record<string, number>;
  /** 기사마다 기술 등급 [기본, 1, 2, 3] 과 갈래(−1 아직) */
  sk: Record<Elem, { r: number[]; b: number[] }>;
  /** 난이도 → 지역 → 깬 층 수 (0 … 10) */
  cleared: number[][];
  abyss: { best: number; ms: number };
  shop: { day: number; items: (Item | null)[] };
  bounty: { day: number; ids: number[]; n: number[]; got: number[] };
  run: Run | null; last: Reward | null;
  tot: { kills: number; elites: number; bosses: number; floors: number };
}

const zeros = () => REGIONS.map(() => 0);
export function newState(now: number, seed: number): EdState {
  const st: EdState = {
    first: null, v: EDUNGEON_STATE, knight: 'fire', lv: 1, xp: 0, gold: 100, dust: 0, nid: 1, pity: 0, bag: [], stash: [], eq: {}, gems: {},
    sk: Object.fromEntries(ELEMS.map((e) => [e, { r: [0, 0, 0, 0], b: [-1, -1, -1, -1] }])) as EdState['sk'],
    cleared: DIFFS.map(zeros), abyss: { best: 0, ms: 0 }, shop: { day: 0, items: [] }, bounty: { day: 0, ids: [], n: [], got: [] },
    run: null, last: null, tot: { kills: 0, elites: 0, bosses: 0, floors: 0 },
  };
  st.eq.weapon = { id: st.nid++, s: 'weapon', g: 0, l: 1, o: [], e: 0, j: [], k: -1 };
  st.eq.armor = { id: st.nid++, s: 'armor', g: 0, l: 1, o: [], e: 0, j: [], k: -1 };
  daily(st, now, new Rng(seed));
  return st;
}
/** 저장된 상태를 지금 모양으로 (빠진 칸은 새 상태의 값으로) */
export function cleanState(raw: unknown, now: number): EdState {
  const base = newState(now, 1);
  if (!raw || typeof raw !== 'object') return base;
  const s = structuredClone(raw) as Partial<EdState>;
  const out = { ...base, ...s, tot: { ...base.tot, ...s.tot }, abyss: { ...base.abyss, ...s.abyss }, sk: { ...base.sk, ...s.sk } } as EdState;
  // 고르는 화면이 생기기 전의 저장: 한 층이라도 깼으면 불 기사로 시작한 것
  if (s.first === undefined && s.cleared?.[0]?.some((x) => x > 0)) out.first = 'fire';
  out.cleared = DIFFS.map((_, d) => REGIONS.map((__, r) => s.cleared?.[d]?.[r] ?? 0));
  return out;
}

// ── 날짜 ── 하루는 한국 시간 새벽 5시에 바뀐다
export const dayOf = (now: number): number => Math.floor((now + 4 * 3_600_000) / 86_400_000);
export const nextDayAt = (now: number): number => (dayOf(now) + 1) * 86_400_000 - 4 * 3_600_000;
function daily(st: EdState, now: number, r: Rng): void {
  const day = dayOf(now);
  if (st.bounty.day !== day) {
    const ids = BOUNTIES.map((_, i) => i).filter((i) => BOUNTIES[i].id !== 'boss' || st.tot.bosses > 0);
    const pick: number[] = [];
    while (pick.length < 3) pick.push(ids.splice(r.int(ids.length), 1)[0]);
    st.bounty = { day, ids: pick, n: [0, 0, 0], got: [0, 0, 0] };
  }
  if (st.shop.day !== day) {
    const items: Item[] = [];
    for (let i = 0; i < 6; i++) items.push(rollItem(st, r, itemLevel(st), { min: i === 0 ? 2 : 1, find: 1 }));
    st.shop = { day, items };
  }
}
const itemLevel = (st: EdState): number => Math.max(1, st.lv);

// ── 레벨 ──
export const regionsDone = (st: EdState): number => st.cleared[0].filter((n) => n >= K.floors).length;
export const levelCap = (st: EdState): number => K.capByRegion[regionsDone(st)];
const mobXp = (lv: number): number => Math.round(BASE.xp * (1 + 0.12 * (lv - 1)));
/** 다음 레벨까지: 그 레벨 층 하나의 0.6 … 1.8배 */
export const xpNeed = (lv: number): number => Math.round(290 * mobXp(lv) * (0.6 + 0.012 * lv));
/** 레벨 차이: 너무 쉬운 몬스터는 덜 준다 */
const xpGap = (hero: number, mob: number): number => (hero - mob <= 4 ? 1 : Math.max(0.1, 1 - (hero - mob - 4) * 0.1));
export const skillPoints = (st: EdState, k: Elem): number => st.lv - 1 - st.sk[k].r.reduce((a, b) => a + b, 0);

// ── 장비 ──
const slotOf = (s: SlotId) => SLOTS.find((x) => x.id === s)!;
/** 강화까지 더한 기본 능력 */
export function itemMain(it: Item): { atk: number; hp: number } {
  const s = slotOf(it.s), m = curve(it.l) * GRADES[it.g].mul * (1 + 0.08 * it.e);
  return { atk: s.atk * BASE.heroAtk * m, hp: s.hp * BASE.heroHp * m };
}
export function rollItem(st: EdState, r: Rng, lv: number, o: { min?: number; find?: number; force?: number; region?: number } = {}): Item {
  let g = 0;
  if (o.force !== undefined) g = o.force;
  else {
    // 0.01% 단위. 좋은 난이도는 희귀 이상의 몫이 커진다 (일반에서 뺀다)
    const f = o.find ?? 1, x = r.int(10_000);
    let left = x;
    for (g = 4; g > 0; g--) { const p = Math.round(GRADES[g].pct * 100 * (g >= 2 ? f : 1)); if (left < p) break; left -= p; }
  }
  g = Math.max(g, o.min ?? 0);
  const s = SLOTS[r.int(SLOTS.length)].id;
  const pool = [...OPT_IDS], opts: [OptId, number][] = [];
  // 전설은 넷 가운데 하나가 칸마다 정해진 고유 효과라 숫자 옵션은 셋
  for (let i = g === 4 ? 3 : GRADES[g].opts; i > 0; i--) {
    const id = pool.splice(r.int(pool.length), 1)[0], [lo, hi] = OPTS[id].v;
    opts.push([id, lo + r.int(hi - lo + 1)]);
  }
  const k = g >= 3 && SET_SLOTS.includes(s) && r.chance(SET_PCT) ? (o.region ?? r.int(REGIONS.length)) : -1;
  return { id: st.nid++, s, g, l: Math.max(1, Math.min(lv, 100)), o: opts, e: 0, j: Array(GRADES[g].sockets).fill(''), k };
}

// ── 기사 능력치 ──
export interface Stats {
  atk: number; hp: number; crit: number; cdmg: number; speed: number; aspd: number; status: number; cdr: number; skill: number; mana: number; gold: number; dr: number;
  uniq: Partial<Record<SlotId, true>>; sets: number[]; power: number;
}
/** eq 를 넘기면 그 장비로 (비교 창) */
export function statsOf(st: EdState, eq: Record<string, Item> = st.eq): Stats {
  const kn = KNIGHTS[st.knight], b = Object.fromEntries(OPT_IDS.map((i) => [i, 0])) as Record<OptId, number>;
  let atk = 0.35 * BASE.heroAtk * curve(st.lv), hp = 0.6 * BASE.heroHp * curve(st.lv);
  const uniq: Stats['uniq'] = {}, sets = REGIONS.map(() => 0);
  for (const { key } of WEAR) {
    const it = eq[key];
    if (!it) continue;
    const m = itemMain(it); atk += m.atk; hp += m.hp;
    for (const [o, v] of it.o) b[o] += v;
    for (const j of it.j) if (j) { const e = j.slice(0, -1) as Elem; b[GEM_OPT[e]] += gemValue(e, Number(j.slice(-1))); }
    if (it.g === 4) uniq[it.s] = true;
    if (it.k >= 0) sets[it.k]++;
  }
  if (sets[0] >= 2) b.skill += 15;
  if (sets[1] >= 2) b.hp += 15;
  if (sets[2] >= 2) b.speed += 8;
  if (sets[3] >= 2) b.dr += 10;
  const s = {
    atk: atk * kn.atk * (1 + b.atk / 100), hp: Math.round(hp * kn.hp * (1 + b.hp / 100)),
    crit: Math.min(75, 5 + b.crit), cdmg: 50 + b.cdmg, speed: kn.speed * (1 + Math.min(35, b.speed) / 100), aspd: kn.aspd * (sets[2] >= 4 ? 1.2 : 1),
    status: b.status, cdr: Math.min(45, b.cdr), skill: b.skill, mana: b.mana, gold: b.gold, dr: Math.min(60, b.dr), uniq, sets,
  };
  const dps = s.atk * (1 + (s.crit / 100) * (s.cdmg / 100)) * s.aspd * (1 + s.skill / 200 + s.cdr / 150);
  return { ...s, power: Math.round((dps * 6 + (s.hp / (1 - s.dr / 100)) * 0.5) * (1 + 0.1 * Object.keys(uniq).length)) };
}
/** 기술의 지금 값 (등급 · 갈래까지) */
export function skillNow(st: EdState, i: number) {
  const sk = KNIGHTS[st.knight].skills[i], { r, b } = st.sk[st.knight];
  const br = b[i] >= 0 ? sk.br[b[i]] : null;
  return {
    ...sk, m: sk.m * rankMul(r[i]) * (br?.m ?? 1), r: sk.r * (br?.r ?? 1), cd: sk.cd * (br?.cd ?? 1), mp: sk.mp * (br?.mp ?? 1),
    dur: (sk.dur ?? 0) * (br?.dur ?? 1), hits: (sk.hits ?? 1) + (br?.hits ?? 0), stun: (sk.stun ?? 0) + (br?.stun ?? 0), heal: (sk.heal ?? 0) + (br?.heal ?? 0),
  };
}
export type SkillNow = ReturnType<typeof skillNow>;

// ── 층 ──
/** 고를 수 있는 층: 1층, 닿은 순간이동 지점(5 · 10층), 이어서 할 층, 방금 깬 층의 다음 */
export function floorsOpen(st: EdState, region: number, diff: number): number[] {
  if (!regionOpen(st, region, diff)) return [];
  const c = st.cleared[diff][region], next = Math.min(K.floors, c + 1), out = new Set([1, next]);
  if (next >= 5) out.add(5);
  if (next >= K.floors) out.add(K.floors);
  const l = st.last;
  if (l?.won && lastFloor(st)?.region === region && lastFloor(st)?.diff === diff) out.add(Math.min(next, lastFloor(st)!.floor + 1));
  return [...out].sort((a, b) => a - b);
}
const lastFloor = (st: EdState): { region: number; diff: number; floor: number } | null => {
  const m = /:(\d)\.(\d)\.(\d+)$/.exec(st.last?.id ?? '');
  return m ? { region: +m[1], diff: +m[2], floor: +m[3] } : null;
};
/** 지역은 앞 지역의 보스를, 난이도는 그 지역의 앞 난이도 보스를 잡으면 열린다 */
export const regionOpen = (st: EdState, region: number, diff: number): boolean =>
  !!REGIONS[region] && !!DIFFS[diff] && (region === 0 || st.cleared[diff][region - 1] >= K.floors) && (diff === 0 || st.cleared[diff - 1][region] >= K.floors);
export const abyssOpen = (st: EdState): boolean => st.cleared[0][0] >= K.floors;
/** 기사가 열리는 차례: 처음 고른 기사, 그다음 나머지 */
export const knightOrder = (st: EdState): Elem[] => { const f = st.first ?? 'fire'; return [f, ...ELEMS.filter((e) => e !== f)]; };
export const knightOpen = (st: EdState, k: Elem): boolean => { const i = knightOrder(st).indexOf(k); return !st.first || i === 0 || st.cleared[0][i - 1] >= K.floors; };
export const floorOf = (run: Run): Floor => genFloor(run.seed, run.mode === 'abyss' ? 10 : run.floor, run.mode === 'story' && run.floor === K.floors);
const mobGold = (lv: number): number => Math.round(BASE.gold * (1 + 0.15 * (lv - 1)));

export interface Ctx { now: number; rnd(): number; uuid(): string }
export interface RunOp { op: 'start' | 'end'; id: string; ms?: number; kills?: number; won?: boolean }
export interface Out { state: EdState; out: Record<string, unknown>; /** 판 기록 (해피코인 · 랭킹은 SQL 이 이것으로) */ run: RunOp | null }

export type ActionId = 'ping' | 'start' | 'finish' | 'equip' | 'unequip' | 'melt' | 'sell' | 'enhance' | 'gem' | 'gemUp' | 'skill' | 'branch' | 'skillReset' | 'knight' | 'stash' | 'lock' | 'buy' | 'bounty';
const ACTIONS = new Set<string>(['ping', 'start', 'finish', 'equip', 'unequip', 'melt', 'sell', 'enhance', 'gem', 'gemUp', 'skill', 'branch', 'skillReset', 'knight', 'stash', 'lock', 'buy', 'bounty']);
export const isAction = (a: unknown): a is ActionId => typeof a === 'string' && ACTIONS.has(a);

const int = (v: unknown, lo: number, hi: number): number => (typeof v === 'number' && Number.isInteger(v) && v >= lo && v <= hi ? v : deny('bad input'));
const elem = (v: unknown): Elem => (ELEMS.includes(v as Elem) ? (v as Elem) : deny('bad input'));
/** 겹치지 않는 번호 목록 */
function ids(v: unknown, max: number, hi = 1e9): number[] {
  if (!Array.isArray(v) || v.length > max) return deny('bad input');
  const out = v.map((x) => int(x, 0, hi));
  return new Set(out).size === out.length ? out : deny('bad input');
}

// ── 값 ──
export const enhanceCost = (it: Item) => ({ gold: Math.round(12 * (1 + 0.15 * it.l) * (it.e + 1) * (1 + it.g * 0.4)), dust: Math.round((it.e + 1) * (1 + it.g) * (1 + it.l / 25)) });
export const enhancePct = (e: number): number => [100, 100, 95, 85, 75, 65, 55, 45, 35, 25][e] ?? 0;
export const meltDust = (it: Item): number => Math.round([1, 3, 8, 20, 60][it.g] * (1 + it.l / 25));
export const sellGold = (it: Item): number => Math.round(6 * (1 + 0.15 * it.l) * [1, 2, 4, 9, 25][it.g]);
export const buyGold = (it: Item): number => sellGold(it) * 12;
export const resetGold = (st: EdState): number => 50 * st.lv;
export const gemOutGold = (st: EdState): number => 20 * st.lv;
export const bountyReward = (st: EdState) => ({ gold: 150 + 60 * st.lv, dust: 10 + st.lv });

export function runAction(before: EdState, action: ActionId, args: unknown[], cx: Ctx): Out {
  const st = structuredClone(before);
  const r = new Rng(cx.rnd());
  daily(st, cx.now, r);
  const res: Out = { state: st, out: {}, run: null };
  const own = (id: unknown): { it: Item; at: 'bag' | 'eq'; key: string; i: number } => {
    const i = st.bag.findIndex((x) => x.id === id);
    if (i >= 0) return { it: st.bag[i], at: 'bag', key: '', i };
    const key = Object.keys(st.eq).find((k) => st.eq[k].id === id);
    return key ? { it: st.eq[key], at: 'eq', key, i: -1 } : deny('no item');
  };
  const pay = (gold: number, dust = 0) => { if (st.gold < gold) deny('no gold'); if (st.dust < dust) deny('no dust'); st.gold -= gold; st.dust -= dust; };
  /** 가방에서 여러 개 꺼내기 (팔기 · 분해) */
  const take = (v: unknown): Item[] => {
    const want = new Set(ids(v, K.bag)), out = st.bag.filter((x) => want.has(x.id) && !x.x);
    if (!out.length) deny('no item');
    st.bag = st.bag.filter((x) => !out.includes(x));
    for (const it of out) for (const j of it.j) if (j) st.gems[j] = (st.gems[j] ?? 0) + 1; // 박힌 보석은 돌려준다
    return out;
  };

  switch (action) {
    case 'ping': break;
    case 'start': res.run = start(st, args, cx, r); break;
    case 'finish': res.run = finish(st, args, cx); res.out.reward = st.last; break;
    case 'equip': {
      const f = own(args[0]);
      if (f.at !== 'bag') deny('no item');
      let key = f.it.s as string;
      if (f.it.s === 'ring') key = args[1] === 'ring1' || args[1] === 'ring2' ? (args[1] as string) : !st.eq.ring1 ? 'ring1' : 'ring2';
      const old = st.eq[key];
      st.bag.splice(f.i, 1); st.eq[key] = f.it;
      if (old) st.bag.push(old);
      break;
    }
    case 'unequip': {
      const key = String(args[0]);
      if (!Object.hasOwn(st.eq, key)) deny('no item');
      if (st.bag.length >= K.bag) deny('bag full');
      st.bag.push(st.eq[key]); delete st.eq[key];
      break;
    }
    case 'melt': { const l = take(args[0]), d = l.reduce((a, x) => a + meltDust(x), 0); st.dust += d; res.out = { dust: d, n: l.length }; break; }
    case 'sell': { const l = take(args[0]), g = l.reduce((a, x) => a + sellGold(x), 0); st.gold += g; res.out = { gold: g, n: l.length }; break; }
    case 'enhance': {
      const { it } = own(args[0]);
      if (it.e >= K.maxEnh) deny('max');
      const c = enhanceCost(it); pay(c.gold, c.dust);
      const ok = r.chance(enhancePct(it.e)); // 실패해도 장비는 그대로
      if (ok) it.e++;
      res.out = { ok };
      break;
    }
    case 'gem': { // 홈에 넣기(보석 열쇠) · 빼기(null)
      const { it } = own(args[0]), i = int(args[1], 0, it.j.length - 1), key = args[2];
      if (key === null) { if (!it.j[i]) deny('no gem'); pay(gemOutGold(st)); st.gems[it.j[i]] = (st.gems[it.j[i]] ?? 0) + 1; it.j[i] = ''; break; }
      if (typeof key !== 'string' || !Object.hasOwn(st.gems, key) || !(st.gems[key] > 0)) return deny('no gem');
      if (it.j[i]) deny('socket used');
      if (!--st.gems[key]) delete st.gems[key];
      it.j[i] = key;
      break;
    }
    case 'gemUp': {
      const key = String(args[0]), lv = Number(key.slice(-1));
      if (!Object.hasOwn(st.gems, key) || st.gems[key] < 3) deny('no gem');
      if (!(lv < GEM_MAX)) deny('max');
      st.gems[key] -= 3; if (!st.gems[key]) delete st.gems[key];
      const up = key.slice(0, -1) + (lv + 1); st.gems[up] = (st.gems[up] ?? 0) + 1;
      res.out = { gem: up };
      break;
    }
    case 'skill': {
      const i = int(args[0], 0, 3), n = int(args[1] ?? 1, 1, K.maxRank), s = st.sk[st.knight];
      if (skillPoints(st, st.knight) < n) deny('no point');
      if (s.r[i] + n > K.maxRank) deny('max');
      s.r[i] += n;
      break;
    }
    case 'branch': { // 갈래는 5등급에 열리고, 초기화 전에는 바꿀 수 없다
      const i = int(args[0], 0, 3), b = int(args[1], 0, 1), s = st.sk[st.knight];
      if (s.r[i] < K.branchRank) deny('rank low');
      if (s.b[i] >= 0) deny('chosen');
      s.b[i] = b;
      break;
    }
    case 'skillReset': pay(resetGold(st)); st.sk[st.knight] = { r: [0, 0, 0, 0], b: [-1, -1, -1, -1] }; break;
    case 'knight': { const k = elem(args[0]); if (!knightOpen(st, k)) deny('locked'); st.first ??= k; st.knight = k; break; }
    case 'stash': { // 보관함으로(true) · 가방으로(false)
      const [a, b, cap, full] = args[1] ? [st.bag, st.stash, K.stash, 'stash full'] as const : [st.stash, st.bag, K.bag, 'bag full'] as const;
      const i = a.findIndex((x) => x.id === args[0]);
      if (i < 0) deny('no item');
      if (b.length >= cap) deny(full);
      b.push(a.splice(i, 1)[0]);
      break;
    }
    case 'lock': { const { it } = own(args[0]); if (it.x) delete it.x; else it.x = 1; break; }
    case 'buy': {
      const i = int(args[0], 0, st.shop.items.length - 1), it = st.shop.items[i];
      if (!it) return deny('no item');
      if (st.bag.length >= K.bag) deny('bag full');
      pay(buyGold(it)); st.bag.push(it); st.shop.items[i] = null;
      break;
    }
    case 'bounty': {
      const i = int(args[0], 0, 2), b = st.bounty;
      if (b.got[i]) deny('claimed');
      if (b.n[i] < BOUNTIES[b.ids[i]].goal) deny('not yet');
      b.got[i] = 1;
      const w = bountyReward(st), gem = ELEMS[r.int(4)] + (1 + Math.min(2, Math.floor(st.lv / 35)));
      st.gold += w.gold; st.dust += w.dust; st.gems[gem] = (st.gems[gem] ?? 0) + 1;
      res.out = { ...w, gem };
      break;
    }
  }
  return res;
}

function start(st: EdState, args: unknown[], cx: Ctx, r: Rng): RunOp {
  st.first ??= st.knight;
  const mode: Mode = args[0] === 'abyss' ? 'abyss' : args[0] === 'story' ? 'story' : deny('bad input');
  let region = 0, floor = 1, diff = 0, lv = 1;
  const seed = cx.rnd() >>> 0;
  if (mode === 'story') {
    region = int(args[1], 0, REGIONS.length - 1); floor = int(args[2], 1, K.floors); diff = int(args[3], 0, DIFFS.length - 1);
    if (!floorsOpen(st, region, diff).includes(floor)) deny('locked');
    lv = monsterLevel(region, floor, diff);
  } else {
    if (!abyssOpen(st)) deny('locked');
    floor = int(args[1], 1, 9999);
    // 다음 깊이까지만. 아래로는 언제든 다시 갈 수 있다
    if (floor > st.abyss.best + 1) deny('locked');
    lv = abyssLevel(floor); region = seed % REGIONS.length;
  }
  const run: Run = { id: `${cx.uuid()}:${region}.${diff}.${mode === 'abyss' ? 0 : floor}`, mode, region, floor, diff, lv, seed, at: cx.now, drops: {}, gems: {} };
  const f = floorOf(run), find = mode === 'abyss' ? Math.min(3, 1 + floor / 25) : DIFFS[diff].find;
  let k = 0;
  f.mobs.forEach((m, i) => {
    const boss = m.role === 'boss', first = boss && st.cleared[diff][region] < K.floors;
    if (!boss && !r.chance(m.trait ? K.dropElite : K.dropMob)) return;
    // 200개가 나오는 동안 전설이 없었으면 다음 것은 전설
    const pity = st.pity + ++k > K.pity;
    if (pity) k = -1e6;
    run.drops[i] = rollItem(st, r, lv, { find, region, min: first ? 2 : boss ? 1 : 0, force: pity ? 4 : undefined });
  });
  f.mobs.forEach((m, i) => {
    if (m.role === 'boss' || (m.trait && r.chance(20))) run.gems[i] = ELEMS[r.chance(50) ? region : r.int(4)] + (1 + Math.min(2, Math.floor(lv / 35)));
  });
  st.run = run; st.last = st.last ? { ...st.last, items: [] } : null;
  return { op: 'start', id: run.id };
}

/** args: 판 번호, { won, ms, kills: 번호[], picks: 번호[], pots } */
function finish(st: EdState, args: unknown[], cx: Ctx): RunOp | null {
  const id = args[0];
  if (st.last && st.last.id === id) return null; // 답을 못 받아 다시 보낸 것: 받은 보상을 그대로 다시 알려 준다
  const run = st.run;
  if (!run || run.id !== id) return deny('no run');
  const q = (args[1] ?? {}) as Record<string, unknown>, f = floorOf(run);
  const ms = int(q.ms, 0, 6 * 3_600_000), pots = int(q.pots, 0, K.potions);
  const kills = ids(q.kills, f.mobs.length, f.mobs.length - 1), dead = new Set(kills), picks = ids(q.picks, f.mobs.length, f.mobs.length - 1);
  const won = q.won === true;
  // 말이 되는 판인가: 서버가 잰 시간보다 오래 싸웠을 수 없고, 시간에 견줘 너무 많이 잡았을 수 없다
  if (cx.now - run.at < ms - 3000 || kills.length > 60 + (ms / 1000) * 12) deny('bad result');
  if (won && (!dead.has(goalOf(f)) || ms < K.minRunMs)) deny('bad result');
  if (run.mode === 'abyss' && won && ms > K.abyssSec * 1000 + 500) deny('bad result');
  if (picks.some((i) => !dead.has(i) || !run.drops[i])) deny('bad result');

  const lvFrom = st.lv, gm = run.mode === 'abyss' ? 1.2 : DIFFS[run.diff].gold, s = statsOf(st);
  let xp = 0, gold = 0, elites = 0, bosses = 0;
  const gems: string[] = [];
  for (const i of kills) {
    const m = f.mobs[i], k = MOB[m.role].xp * (m.trait ? ELITE.xp : 1);
    xp += mobXp(run.lv) * k; gold += mobGold(run.lv) * k;
    if (m.trait) elites++; if (m.role === 'boss') bosses++;
    if (run.gems[i]) gems.push(run.gems[i]);
    if (run.drops[i]) st.pity = run.drops[i].g === 4 ? 0 : st.pity + 1;
  }
  xp *= xpGap(st.lv, run.lv);
  // 층 클리어 보상: 잡은 만큼의 25%를 더 (쓰러지거나 돌아가면 이것만 못 받는다)
  if (won) { xp *= 1.25; gold *= 1.25; }
  gold *= gm * (1 + s.gold / 100);
  xp = Math.round(xp); gold = Math.round(gold);
  const rw: Reward = { id: run.id, won, xp, gold, items: [], melted: 0, dust: 0, gems, lvFrom, lvTo: lvFrom, first: false, unlocked: [], record: false };
  st.gold += gold;
  const picked = picks.map((i) => run.drops[i]).sort((a, b) => b.g - a.g);
  for (const it of picked) {
    // 가방이 차면 희귀 이상은 보관함으로, 나머지는 분해
    if (st.bag.length < K.bag) { st.bag.push(it); rw.items.push(it); } else if (it.g >= 2 && st.stash.length < K.stash) { st.stash.push(it); rw.items.push(it); } else { rw.melted++; rw.dust += meltDust(it); }
  }
  st.dust += rw.dust;
  for (const g of gems) st.gems[g] = (st.gems[g] ?? 0) + 1;
  st.tot.kills += kills.length; st.tot.elites += elites; st.tot.bosses += bosses;

  if (won) {
    st.tot.floors++;
    if (run.mode === 'story') {
      const c = st.cleared[run.diff];
      if (run.floor > c[run.region]) {
        c[run.region] = run.floor; rw.first = true;
        if (run.floor === K.floors) {
          if (run.diff === 0 && REGIONS[run.region + 1]) rw.unlocked.push(REGIONS[run.region + 1].name, KNIGHTS[knightOrder(st)[run.region + 1]].name);
          if (run.diff === 0 && run.region === 0) rw.unlocked.push('끝없는 심연');
          if (DIFFS[run.diff + 1] && regionOpen(st, run.region, run.diff + 1)) rw.unlocked.push(`${REGIONS[run.region].name} ${DIFFS[run.diff + 1].name}`);
        }
      }
    } else if (run.floor > st.abyss.best || (run.floor === st.abyss.best && ms < st.abyss.ms)) { st.abyss = { best: run.floor, ms }; rw.record = true; }
  }
  // 경험치는 지역을 깬 뒤의 최고 레벨로
  const cap = levelCap(st);
  st.xp += xp;
  while (st.lv < cap && st.xp >= xpNeed(st.lv)) { st.xp -= xpNeed(st.lv); st.lv++; }
  if (st.lv >= cap) st.xp = Math.min(st.xp, xpNeed(st.lv) - 1);
  rw.lvTo = st.lv;
  const add: Record<string, number> = { kill: kills.length, elite: elites, boss: bosses, floor: won ? 1 : 0, pure: won && !pots ? 1 : 0, fast: won && ms <= 180_000 ? 1 : 0 };
  st.bounty.ids.forEach((b, i) => { st.bounty.n[i] = Math.min(BOUNTIES[b].goal, st.bounty.n[i] + add[BOUNTIES[b].id]); });
  st.last = rw; st.run = null;
  return { op: 'end', id: run.id, ms, kills: kills.length, won };
}
/** 세트가 켜 주는 효과 글 */
export const setText = (k: number): [string, string] => [SETS[k].d2, SETS[k].d4];
