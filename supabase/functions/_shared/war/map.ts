/**
 * 시아대전 지도 규칙: 12지역, 부대 이동 · 합치기 · 나누기, 철도 2칸, 보급 열차 · 열차 습격, 새 부대, 배 지원군, 승리 판정.
 * 상태(MapState)는 JSON 으로 그대로 저장할 수 있고, 무작위는 s.rng(숫자 하나)로만 뽑는다.
 *
 * 차례: 첫 턴에 먼저 할 진영(first)은 씨앗이 정하고, 홀수 턴은 first 먼저 · 짝수 턴은 반대 진영 먼저 (firstSide). 진영 차례 처음에 ① 배 지원군(이벤트, 25%) ② 보급(짝수 턴: 철도역마다 돈 5 — 적 부대가 열차 길에
 * 있으면 그 적이 습격할지 고른다) ③ 돈이 10 이상이면 수도에 새 부대 ④ 명령(이동 · 합치기 · 나누기 · 턴 끝).
 * 무언가 결정이 필요하면 s.pending 에 적혀 있다 (orders · battle · fort · raid · train · over). 결정은 아래 함수로 넣는다:
 *   order(s, side, o)          명령
 *   resolveBattle(s, r)        전투 결과 (공격 · 방어 기준, battleTeams 참고)
 *   resolveFort(s, ok)         요새 공격 결과
 *   decideRaid(s, go)          습격할지
 *   resolveTrain(s, ok)        열차 습격 결과
 *   resign(s, side)            항복
 * 수도에도 요새가 있다 (빈 수도도 요새 공격으로만 차지).
 * 끝: 적 수도 차지(capital) · 적 부대 전멸(wipe) · 12턴 끝에 지역이 많은 쪽(regions, 같으면 병력 수, 그래도 같으면 무승부 -1) · 항복(resign).
 */
import { MAP, cloneForce, total, type Force, type Side, type Terrain } from './config.ts';
import { Rng, mixSeed } from './rng.ts';

export interface Region {
  id: number;
  name: string;
  /** 지도 그림용 중심 (960×540 기준) */
  cx: number;
  cy: number;
  terrain: Terrain;
  /** 처음 주인 (-1 = 주인 없음) */
  owner0: -1 | Side;
  /** 이 진영의 수도 */
  capital?: Side;
  fort?: boolean;
  station?: boolean;
  coast?: boolean;
}

/** 청군(0) = 동쪽(7~11), 홍군(1) = 서쪽(0~4), 가운데 5 · 6 은 처음에 주인 없음 */
export const REGIONS: readonly Region[] = [
  { id: 0, name: '서북 숲', cx: 110, cy: 110, terrain: 'forest', owner0: 1, coast: true },
  { id: 1, name: '홍도', cx: 100, cy: 270, terrain: 'field', owner0: 1, capital: 1, fort: true, station: true },
  { id: 2, name: '서남 들', cx: 110, cy: 430, terrain: 'field', owner0: 1, coast: true },
  { id: 3, name: '서쪽 고개', cx: 290, cy: 180, terrain: 'mountain', owner0: 1, fort: true },
  { id: 4, name: '서쪽 강', cx: 290, cy: 370, terrain: 'river', owner0: 1, fort: true },
  { id: 5, name: '가운데 역', cx: 480, cy: 180, terrain: 'field', owner0: -1, station: true },
  { id: 6, name: '가운데 숲', cx: 480, cy: 370, terrain: 'forest', owner0: -1 },
  { id: 7, name: '동쪽 고개', cx: 670, cy: 180, terrain: 'mountain', owner0: 0, fort: true },
  { id: 8, name: '동쪽 강', cx: 670, cy: 370, terrain: 'river', owner0: 0, fort: true },
  { id: 9, name: '동북 숲', cx: 850, cy: 110, terrain: 'forest', owner0: 0, coast: true },
  { id: 10, name: '청도', cx: 860, cy: 270, terrain: 'field', owner0: 0, capital: 0, fort: true, station: true },
  { id: 11, name: '동남 들', cx: 850, cy: 430, terrain: 'field', owner0: 0, coast: true },
];

const EDGES: [number, number][] = [
  [0, 1], [1, 2], [0, 3], [1, 3], [1, 4], [2, 4], [3, 4], [3, 5], [4, 6], [5, 6],
  [5, 7], [6, 8], [7, 8], [7, 9], [7, 10], [8, 10], [8, 11], [9, 10], [10, 11],
];
/** 철도 (서 → 동). 이어진 두 지역 사이 + 철도로 두 칸 이동 */
export const RAIL_LINE = [1, 3, 5, 7, 10] as const;

export const ADJ: readonly (readonly number[])[] = REGIONS.map((r) =>
  EDGES.filter(([a, b]) => a === r.id || b === r.id).map(([a, b]) => (a === r.id ? b : a)).sort((x, y) => x - y),
);
export const isRail = (a: number, b: number): boolean => {
  const i = RAIL_LINE.indexOf(a as never);
  const j = RAIL_LINE.indexOf(b as never);
  return i >= 0 && j >= 0 && Math.abs(i - j) === 1;
};
export const CAPITAL: readonly [number, number] = [10, 1];

/** 지역 사이 걸음 수 (이웃 기준): DIST[a][b] */
export const DIST: readonly (readonly number[])[] = REGIONS.map((r) => {
  const d = REGIONS.map(() => 99);
  d[r.id] = 0;
  const q = [r.id];
  while (q.length) {
    const x = q.shift()!;
    for (const n of ADJ[x]) if (d[n] > d[x] + 1) {
      d[n] = d[x] + 1;
      q.push(n);
    }
  }
  return d;
});
/** 동서 거울 대칭 (청군 지역 ↔ 홍군 지역). 두 진영이 똑같이 고르게 하는 순서 */
export const MIRROR = [9, 10, 11, 7, 8, 5, 6, 3, 4, 0, 1, 2] as const;
export const mirrorKey = (side: Side, r: number): number => (side === 0 ? r : MIRROR[r]);

export interface Army extends Force {
  id: number;
  side: Side;
  region: number;
  moved: boolean;
}

export type Pending =
  | { k: 'orders'; side: Side }
  /** 공격 부대 army 가 from 에서 region 으로 들어가 그곳 적 부대(def)와 싸운다 */
  | { k: 'battle'; side: Side; army: number; from: number; region: number; def: number[]; terrain: Terrain; seed: number }
  | { k: 'fort'; side: Side; army: number; from: number; region: number; seed: number }
  /** side(습격하는 쪽)가 victim 의 열차(amount)를 습격할지 고른다 */
  | { k: 'raid'; side: Side; victim: Side; amount: number; region: number }
  | { k: 'train'; side: Side; victim: Side; amount: number; region: number; seed: number }
  | { k: 'over' };

export type EndWhy = 'capital' | 'wipe' | 'regions' | 'resign';

export type MapEvent =
  | { k: 'turn'; turn: number; side: Side }
  | { k: 'ship'; side: Side; region: number; inf: number }
  | { k: 'supply'; side: Side; amount: number }
  | { k: 'raided'; side: Side; victim: Side; amount: number; ok: boolean }
  | { k: 'buy'; side: Side; region: number }
  | { k: 'move'; side: Side; army: number; from: number; to: number }
  | { k: 'capture'; side: Side; region: number }
  | { k: 'battle'; side: Side; region: number; won: boolean }
  | { k: 'fort'; side: Side; region: number; ok: boolean }
  | { k: 'end'; winner: -1 | Side; why: EndWhy };

export interface MapState {
  seed: number;
  /** 지도 난수 상태 (배 지원군 · AI 액션 확률) */
  rng: number;
  /** 배 지원군 이벤트 켜짐 */
  events: boolean;
  turn: number;
  /** 홀수 턴에 먼저 하는 진영 (씨앗이 정함) */
  first: Side;
  side: Side;
  money: [number, number];
  /** 지역 주인 (-1 = 없음) */
  owner: (-1 | Side)[];
  armies: Army[];
  nextId: number;
  /** 전투 · 액션 씨앗 번호 */
  seq: number;
  pending: Pending;
  winner: null | -1 | Side;
  why: EndWhy | null;
  /** 지금까지 일어난 일 (화면이 뒤에서부터 읽는다) */
  log: MapEvent[];
}

export class MapError extends Error {}

export type Order =
  | { t: 'move'; army: number; to: number }
  | { t: 'merge'; a: number; b: number }
  | { t: 'split'; army: number; f: Force }
  | { t: 'end' };

export function createMap(seed: number, opts: { events?: boolean } = {}): MapState {
  const first = (new Rng(mixSeed(seed, 5)).u32() & 1) as Side;
  const s: MapState = {
    seed: seed >>> 0, rng: mixSeed(seed, 7), events: opts.events ?? true, turn: 1, first, side: first, money: [0, 0],
    owner: REGIONS.map((r) => r.owner0), armies: [], nextId: 1, seq: 0, pending: { k: 'orders', side: first }, winner: null, why: null, log: [],
  };
  // 처음 부대: 수도 + 요새 두 곳
  for (const [side, regions] of [[0, [10, 7, 8]], [1, [1, 3, 4]]] as [Side, number[]][]) {
    for (const r of regions) addArmy(s, side, r, MAP.baseForce);
  }
  // 나중에 하는 진영은 돈을 들고 시작하고, 철도역 쪽 요새 부대에 보병을 더 받는다 (먼저 하는 쪽이 가운데를 먼저 차지하는 만큼)
  s.money[1 - first] = MAP.secondMoney;
  addForce(s.armies.find((a) => a.side !== first && a.region === (first === 0 ? 3 : 7))!, MAP.secondForce);
  beginSide(s);
  return s;
}

function addArmy(s: MapState, side: Side, region: number, f: Force): Army {
  const a: Army = { id: s.nextId++, side, region, moved: false, ...cloneForce(f) };
  s.armies.push(a);
  return a;
}

const rand = (s: MapState): Rng => new Rng(s.rng);
/** 지도 난수 하나 (pct % 확률) */
export function mapChance(s: MapState, pct: number): boolean {
  const r = rand(s);
  const v = r.chance(pct);
  s.rng = r.s;
  return v;
}
function mapPick<T>(s: MapState, list: readonly T[]): T {
  const r = rand(s);
  const v = r.pick(list);
  s.rng = r.s;
  return v;
}
const nextSeed = (s: MapState) => mixSeed(s.seed, 100 + s.seq++);

export const armiesOf = (s: MapState, side: Side): Army[] => s.armies.filter((a) => a.side === side);
export const armiesAt = (s: MapState, region: number, side?: Side): Army[] =>
  s.armies.filter((a) => a.region === region && (side === undefined || a.side === side));
export const armyById = (s: MapState, id: number): Army | undefined => s.armies.find((a) => a.id === id);
export const regionCount = (s: MapState, side: Side): number => s.owner.filter((o) => o === side).length;
export const stationsOf = (s: MapState, side: Side): number => REGIONS.filter((r) => r.station && s.owner[r.id] === side).length;
export const isFort = (r: number): boolean => !!REGIONS[r].fort;
const fits = (a: Force, b: Force) => a.inf + b.inf <= MAP.cap.inf && a.cav + b.cav <= MAP.cap.cav && a.art + b.art <= MAP.cap.art;
const addForce = (a: Force, b: Force) => {
  a.inf += b.inf;
  a.cav += b.cav;
  a.art += b.art;
};

/** 열차 길: victim 수도에서 가장 먼 victim 철도역까지 (철도 위 지역들) */
export function trainRoute(s: MapState, victim: Side): number[] {
  const cap = RAIL_LINE.indexOf(CAPITAL[victim] as never);
  let far = cap;
  RAIL_LINE.forEach((r, i) => {
    if (REGIONS[r].station && s.owner[r] === victim && Math.abs(i - cap) > Math.abs(far - cap)) far = i;
  });
  const lo = Math.min(cap, far);
  const hi = Math.max(cap, far);
  return RAIL_LINE.slice(lo, hi + 1) as number[];
}

// ---------- 진영 차례 시작 ----------

function beginSide(s: MapState): void {
  const side = s.side;
  for (const a of s.armies) if (a.side === side) a.moved = false;
  s.log.push({ k: 'turn', turn: s.turn, side });
  // 배 지원군
  if (s.events && mapChance(s, MAP.shipPct)) {
    const coast = REGIONS.filter((r) => r.coast && s.owner[r.id] === side).map((r) => r.id);
    if (coast.length) {
      const region = mapPick(s, coast);
      const add = { inf: MAP.shipInf, cav: 0, art: 0 };
      const host = armiesAt(s, region, side).find((a) => fits(a, add));
      let landed = true;
      if (host) host.inf += add.inf;
      else if (armiesOf(s, side).length < MAP.maxArmies) addArmy(s, side, region, add);
      else landed = false;
      if (landed) s.log.push({ k: 'ship', side, region, inf: add.inf });
    }
  }
  // 보급 열차
  if (s.turn % MAP.supplyEvery === 0) {
    const amount = stationsOf(s, side) * MAP.moneyPerStation;
    if (amount > 0) {
      const enemy = (1 - side) as Side;
      const route = trainRoute(s, side);
      const at = route.find((r) => armiesAt(s, r, enemy).length > 0);
      if (at !== undefined) {
        s.pending = { k: 'raid', side: enemy, victim: side, amount, region: at };
        return;
      }
      s.money[side] += amount;
      s.log.push({ k: 'supply', side, amount });
    }
  }
  afterSupply(s);
}

function afterSupply(s: MapState): void {
  const side = s.side;
  const cap = CAPITAL[side];
  if (s.money[side] >= MAP.unitCost && s.owner[cap] === side) {
    const host = armiesAt(s, cap, side).find((a) => fits(a, MAP.baseForce));
    if (host || armiesOf(s, side).length < MAP.maxArmies) {
      s.money[side] -= MAP.unitCost;
      if (host) addForce(host, MAP.baseForce);
      else addArmy(s, side, cap, MAP.baseForce);
      s.log.push({ k: 'buy', side, region: cap });
    }
  }
  s.pending = { k: 'orders', side };
}

// ---------- 명령 ----------

/** 부대가 갈 수 있는 곳: [도착, 마지막 걸음을 시작한 곳]. 이웃 한 칸 + 철도로 두 칸 (가운데는 내 땅 · 적 부대 없음) */
export function reachable(s: MapState, a: Army): [number, number][] {
  const out: [number, number][] = ADJ[a.region].map((n) => [n, a.region] as [number, number]);
  const enemy = (1 - a.side) as Side;
  for (const m of ADJ[a.region]) {
    if (!isRail(a.region, m) || s.owner[m] !== a.side || armiesAt(s, m, enemy).length) continue;
    for (const n of ADJ[m]) {
      if (n === a.region || !isRail(m, n) || out.some(([t]) => t === n)) continue;
      out.push([n, m]);
    }
  }
  return out;
}

function needOrders(s: MapState, side: Side): void {
  if (s.pending.k !== 'orders' || s.pending.side !== side) throw new MapError('not your turn');
}

export function order(s: MapState, side: Side, o: Order): void {
  needOrders(s, side);
  if (o.t === 'end') return endSide(s);
  if (o.t === 'merge') {
    const a = armyById(s, o.a);
    const b = armyById(s, o.b);
    if (!a || !b || a === b || a.side !== side || b.side !== side || a.region !== b.region) throw new MapError('bad merge');
    const take = { inf: Math.min(b.inf, MAP.cap.inf - a.inf), cav: Math.min(b.cav, MAP.cap.cav - a.cav), art: Math.min(b.art, MAP.cap.art - a.art) };
    if (take.inf < 0 || take.cav < 0 || take.art < 0 || total(take) === 0) throw new MapError('bad merge');
    addForce(a, take);
    b.inf -= take.inf;
    b.cav -= take.cav;
    b.art -= take.art;
    a.moved = a.moved || b.moved;
    if (total(b) === 0) s.armies = s.armies.filter((x) => x !== b);
    return;
  }
  if (o.t === 'split') {
    const a = armyById(s, o.army);
    const f = o.f;
    const ok = (n: unknown, max: number) => Number.isInteger(n) && (n as number) >= 0 && (n as number) <= max;
    if (!a || a.side !== side || !f || !ok(f.inf, a.inf) || !ok(f.cav, a.cav) || !ok(f.art, a.art)) throw new MapError('bad split');
    if (total(f) === 0 || total(f) === total(a) || armiesOf(s, side).length >= MAP.maxArmies) throw new MapError('bad split');
    a.inf -= f.inf;
    a.cav -= f.cav;
    a.art -= f.art;
    const n = addArmy(s, side, a.region, f);
    n.moved = a.moved;
    return;
  }
  if (o.t !== 'move') throw new MapError('bad order');
  const a = armyById(s, o.army);
  if (!a || a.side !== side || a.moved) throw new MapError('bad move');
  const hop = reachable(s, a).find(([t]) => t === o.to);
  if (!hop) throw new MapError('bad move');
  const [to, from] = hop;
  const enemy = (1 - side) as Side;
  a.moved = true;
  const def = armiesAt(s, to, enemy);
  if (def.length) {
    s.pending = { k: 'battle', side, army: a.id, from, region: to, def: def.map((d) => d.id), terrain: REGIONS[to].terrain, seed: nextSeed(s) };
    return;
  }
  if (s.owner[to] === enemy && isFort(to)) {
    s.pending = { k: 'fort', side, army: a.id, from, region: to, seed: nextSeed(s) };
    return;
  }
  s.log.push({ k: 'move', side, army: a.id, from: a.region, to });
  a.region = to;
  capture(s, side, to);
}

function capture(s: MapState, side: Side, region: number): void {
  if (s.owner[region] !== side) {
    s.owner[region] = side;
    s.log.push({ k: 'capture', side, region });
  }
  if (REGIONS[region].capital === 1 - side) over(s, side, 'capital');
}

function over(s: MapState, winner: -1 | Side, why: EndWhy): void {
  if (s.winner !== null) return;
  s.winner = winner;
  s.why = why;
  s.pending = { k: 'over' };
  s.log.push({ k: 'end', winner, why });
}

function checkWipe(s: MapState): void {
  if (s.winner !== null) return;
  for (const side of [0, 1] as Side[]) {
    if (!s.armies.some((a) => a.side === side)) return over(s, (1 - side) as Side, 'wipe');
  }
}

/** 그 턴에 먼저 하는 진영: 홀수 턴 s.first, 짝수 턴 그 반대 (먼저 움직이는 쪽이 가운데를 먼저 차지해 크게 유리했다) */
export const firstSide = (s: MapState, turn: number): Side => (turn % 2 === 1 ? s.first : ((1 - s.first) as Side));

function endSide(s: MapState): void {
  if (s.side === firstSide(s, s.turn)) s.side = (1 - s.side) as Side;
  else {
    if (s.turn >= MAP.turns) return finalCount(s);
    s.turn++;
    s.side = firstSide(s, s.turn);
  }
  beginSide(s);
}

function finalCount(s: MapState): void {
  const r0 = regionCount(s, 0);
  const r1 = regionCount(s, 1);
  if (r0 !== r1) return over(s, r0 > r1 ? 0 : 1, 'regions');
  const t0 = armiesOf(s, 0).reduce((n, a) => n + total(a), 0);
  const t1 = armiesOf(s, 1).reduce((n, a) => n + total(a), 0);
  over(s, t0 > t1 ? 0 : t1 > t0 ? 1 : -1, 'regions');
}

/** 다시 명령 차례로 (전투 · 요새가 끝나고). 이미 끝났으면 그대로 */
function backToOrders(s: MapState, side: Side): void {
  checkWipe(s);
  if (s.winner === null) s.pending = { k: 'orders', side };
}

// ---------- 전투 ----------

/** 지금 전투의 [공격 병력, 방어 병력] */
export function battleForces(s: MapState): [Force, Force] {
  const p = s.pending;
  if (p.k !== 'battle') throw new MapError('no battle');
  const att = armyById(s, p.army)!;
  const def = { inf: 0, cav: 0, art: 0 };
  for (const id of p.def) addForce(def, armyById(s, id)!);
  return [cloneForce(att), def];
}

export interface BattleOutcome {
  attackerWon: boolean;
  att: Force;
  def: Force;
}

export function resolveBattle(s: MapState, r: BattleOutcome): void {
  const p = s.pending;
  if (p.k !== 'battle') throw new MapError('no battle');
  const [att0, def0] = battleForces(s);
  const lim = (x: Force, y: Force): Force => ({ inf: Math.min(Math.max(0, x.inf), y.inf), cav: Math.min(Math.max(0, x.cav), y.cav), art: Math.min(Math.max(0, x.art), y.art) });
  const attLeft = lim(r.att, att0);
  const defLeft = lim(r.def, def0);
  const a = armyById(s, p.army)!;
  const enemy = (1 - p.side) as Side;
  const defArmies = p.def.map((id) => armyById(s, id)!);
  // 방어 부대는 하나로 모은다
  s.armies = s.armies.filter((x) => !p.def.includes(x.id));
  s.log.push({ k: 'battle', side: p.side, region: p.region, won: r.attackerWon });
  if (r.attackerWon) {
    if (total(defLeft) > 0) {
      // 진 방어 쪽은 이웃한 자기 땅(공격 부대 없는 곳) 중 자기 수도에 가장 가까운 곳으로 물러난다. 없으면 잃는다
      const to = ADJ[p.region]
        .filter((n) => s.owner[n] === enemy && !armiesAt(s, n, p.side).length)
        .sort((x, y) => DIST[CAPITAL[enemy]][x] - DIST[CAPITAL[enemy]][y] || mirrorKey(enemy, x) - mirrorKey(enemy, y))[0];
      if (to !== undefined) {
        const host = armiesAt(s, to, enemy)[0];
        if (host) addForce(host, defLeft);
        else s.armies.push({ ...defArmies[0], ...defLeft, region: to, moved: true });
      }
    }
    Object.assign(a, total(attLeft) ? attLeft : { inf: 1, cav: 0, art: 0 });
    s.log.push({ k: 'move', side: p.side, army: a.id, from: a.region, to: p.region });
    a.region = p.region;
    capture(s, p.side, p.region);
  } else {
    if (total(defLeft) > 0) s.armies.push({ ...defArmies[0], ...defLeft });
    if (total(attLeft) > 0) {
      Object.assign(a, attLeft);
      a.region = p.from;
    } else s.armies = s.armies.filter((x) => x !== a);
  }
  s.armies.sort((x, y) => x.id - y.id);
  backToOrders(s, p.side);
}

// ---------- 요새 ----------

export function resolveFort(s: MapState, ok: boolean): void {
  const p = s.pending;
  if (p.k !== 'fort') throw new MapError('no fort');
  const a = armyById(s, p.army)!;
  s.log.push({ k: 'fort', side: p.side, region: p.region, ok });
  if (ok) {
    s.log.push({ k: 'move', side: p.side, army: a.id, from: a.region, to: p.region });
    a.region = p.region;
    capture(s, p.side, p.region);
  } else {
    a.inf = Math.max(0, a.inf - MAP.fortFailInf);
    a.region = p.from;
    if (total(a) === 0) s.armies = s.armies.filter((x) => x !== a);
  }
  backToOrders(s, p.side);
}

// ---------- 열차 습격 ----------

export function decideRaid(s: MapState, go: boolean): void {
  const p = s.pending;
  if (p.k !== 'raid') throw new MapError('no raid');
  if (go) {
    s.pending = { k: 'train', side: p.side, victim: p.victim, amount: p.amount, region: p.region, seed: nextSeed(s) };
    return;
  }
  s.money[p.victim] += p.amount;
  s.log.push({ k: 'supply', side: p.victim, amount: p.amount });
  afterSupply(s);
}

export function resolveTrain(s: MapState, ok: boolean): void {
  const p = s.pending;
  if (p.k !== 'train') throw new MapError('no train');
  s.money[ok ? p.side : p.victim] += p.amount;
  s.log.push({ k: 'raided', side: p.side, victim: p.victim, amount: p.amount, ok });
  if (!ok) s.log.push({ k: 'supply', side: p.victim, amount: p.amount });
  afterSupply(s);
}

export function resign(s: MapState, side: Side): void {
  if (s.winner !== null) throw new MapError('over');
  over(s, (1 - side) as Side, 'resign');
}

/** 결정할 진영 (끝났으면 null) */
export function actor(s: MapState): Side | null {
  const p = s.pending;
  return p.k === 'over' ? null : p.side;
}
