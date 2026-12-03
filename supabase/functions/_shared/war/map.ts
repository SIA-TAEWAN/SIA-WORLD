/**
 * 시아대전 지도 규칙: 17지역 (규칙 6: 맨 위 북쪽 줄 5지역 + 가운데 광산), 부대 이동 · 합치기 · 나누기, 철도 2칸, 계절, 보급 열차 · 열차 습격(매복), 모병, 배 이동, 보급선, 배 지원군, 승리 판정.
 * 상태(MapState)는 JSON 으로 그대로 저장할 수 있고, 무작위는 s.rng(숫자 하나)로만 뽑는다.
 *
 * 차례: 첫 턴에 먼저 할 진영(first)은 씨앗이 정하고, 홀수 턴은 first 먼저 · 짝수 턴은 반대 진영 먼저 (firstSide). 한 턴 = 계절 하나 (seasonOf: 1턴 봄).
 * 진영 차례 처음 (s.step 1 → 5):
 *   ① 겨울이면 수도와 이어지지 않은(보급이 끊긴) 부대가 병사 1명씩 잃는다 (0명이면 사라짐)
 *   ② 지난 차례에 배를 탄 부대가 내린다 (적 부대가 있으면 그 부대가 공격하는 전투 → 끝나면 ③ 부터 이어서)
 *   ③ 배 지원군 (이벤트, 25%, 수도와 이어진 내 바닷가)
 *   ④ 보급 열차 (매 차례: 철도역마다 돈 3 + 진영 특성 + 가을 수확 — 적 부대가 열차 길 위나 그 옆에 있으면 그 적이 습격할지 고른다)
 *   ⑤ 명령(이동 · 합치기 · 나누기 · 모병 · 배 타기 · 턴 끝).
 * 무언가 결정이 필요하면 s.pending 에 적혀 있다 (orders · battle · fort · raid · train · over). 결정은 아래 함수로 넣는다:
 *   order(s, side, o)          명령
 *   resolveBattle(s, r)        전투 결과 (공격 · 방어 기준, battleTeams 참고)
 *   resolveFort(s, ok)         요새 공격 결과
 *   decideRaid(s, go)          습격할지
 *   resolveTrain(s, ok)        열차 습격 결과
 *   resign(s, side)            항복
 * 수도에도 요새가 있다 (빈 수도도 요새 공격으로만 차지).
 * 광산 (규칙 6, 북쪽 광산 14): 주인이 자기 보급 때 MAP.mineMoney 를 더 받는다 (supplyAmount, 열차에 함께 실린다).
 * 계절: 봄 = 강 지역 전투의 다리가 약함 (pending.bridgeHp) · 가을 = 보급에 수확 더 · 겨울 = 산 지역(3 · 7 · 13 · 14 · 15)에 못 들어가고 철도 두 칸 이동 없음 + ①.
 * 끝: 적 수도 차지(capital) · 적 부대 전멸(wipe, 바다 위 부대도 센다) · MAP.turns 턴 끝에 지역이 많은 쪽(regions, 17지역 중, 같으면 병력 수, 그래도 같으면 무승부 -1) · 항복(resign).
 */
import { BUY, BUY_ARMY, FACTION_MAP, MAP, cloneForce, seasonOf, total, type BuyKind, type Force, type Side, type Terrain } from './config.ts';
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
  /** 광산: 주인이 자기 보급 때 MAP.mineMoney 를 더 받는다 (규칙 6) */
  mine?: boolean;
}

/**
 * 청군(0) = 동쪽(7~11 · 15 · 16), 홍군(1) = 서쪽(0~4 · 12 · 13), 가운데 5 · 6 · 14 는 처음에 주인 없음.
 * 규칙 6 (2026-12-03): 맨 위에 북쪽 줄 12~16 (설원 숲 · 고원 산 · 광산 산) — 철도 없는 느린 산길. 번호 0~11 은 그대로.
 * 그림 자리 (960×540): 북쪽 줄 y 72~88 · 위 줄 y 200 · 수도 줄 y 320 · 아래 줄 y 390~455
 */
export const REGIONS: readonly Region[] = [
  { id: 0, name: '서북 숲', cx: 110, cy: 196, terrain: 'forest', owner0: 1, coast: true },
  { id: 1, name: '홍도', cx: 100, cy: 322, terrain: 'field', owner0: 1, capital: 1, fort: true, station: true },
  { id: 2, name: '서남 들', cx: 120, cy: 458, terrain: 'field', owner0: 1, coast: true },
  { id: 3, name: '서쪽 고개', cx: 290, cy: 214, terrain: 'mountain', owner0: 1, fort: true },
  { id: 4, name: '서쪽 강', cx: 290, cy: 396, terrain: 'river', owner0: 1, fort: true },
  { id: 5, name: '가운데 역', cx: 480, cy: 214, terrain: 'field', owner0: -1, station: true },
  { id: 6, name: '가운데 숲', cx: 480, cy: 396, terrain: 'forest', owner0: -1 },
  { id: 7, name: '동쪽 고개', cx: 670, cy: 214, terrain: 'mountain', owner0: 0, fort: true },
  { id: 8, name: '동쪽 강', cx: 670, cy: 396, terrain: 'river', owner0: 0, fort: true },
  { id: 9, name: '동북 숲', cx: 850, cy: 196, terrain: 'forest', owner0: 0, coast: true },
  { id: 10, name: '청도', cx: 860, cy: 322, terrain: 'field', owner0: 0, capital: 0, fort: true, station: true },
  { id: 11, name: '동남 들', cx: 840, cy: 458, terrain: 'field', owner0: 0, coast: true },
  { id: 12, name: '북서 설원', cx: 110, cy: 72, terrain: 'forest', owner0: 1, coast: true },
  { id: 13, name: '서북 고원', cx: 300, cy: 88, terrain: 'mountain', owner0: 1 },
  { id: 14, name: '북쪽 광산', cx: 480, cy: 88, terrain: 'mountain', owner0: -1, mine: true },
  { id: 15, name: '동북 고원', cx: 660, cy: 88, terrain: 'mountain', owner0: 0 },
  { id: 16, name: '북동 설원', cx: 850, cy: 72, terrain: 'forest', owner0: 0, coast: true },
];

const EDGES: [number, number][] = [
  [0, 1], [1, 2], [0, 3], [1, 3], [1, 4], [2, 4], [3, 4], [3, 5], [4, 6], [5, 6],
  [5, 7], [6, 8], [7, 8], [7, 9], [7, 10], [8, 10], [8, 11], [9, 10], [10, 11],
  // 규칙 6: 북쪽 줄 (철도 없음)
  [12, 0], [12, 13], [13, 3], [13, 14], [14, 5], [14, 15], [15, 7], [15, 16], [16, 9],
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
export const MIRROR = [9, 10, 11, 7, 8, 5, 6, 3, 4, 0, 1, 2, 16, 15, 14, 13, 12] as const;
export const mirrorKey = (side: Side, r: number): number => (side === 0 ? r : MIRROR[r]);

export interface Army extends Force {
  id: number;
  side: Side;
  region: number;
  moved: boolean;
}

/** 배를 탄 부대: region = 떠난 바닷가, to = 내릴 바닷가 (다음 자기 차례 처음에 내린다) */
export interface Sail extends Army {
  to: number;
}

export type Pending =
  | { k: 'orders'; side: Side }
  /**
   * 공격 부대 army 가 from 에서 region 으로 들어가 그곳 적 부대(def)와 싸운다.
   * landing = 배에서 내리며 싸움 (끝나면 진영 차례 처음 단계를 이어 간다) · bridgeHp = 봄의 약한 다리 (없으면 보통)
   */
  | { k: 'battle'; side: Side; army: number; from: number; region: number; def: number[]; terrain: Terrain; seed: number; landing?: true; bridgeHp?: number }
  | { k: 'fort'; side: Side; army: number; from: number; region: number; seed: number }
  /** side(습격하는 쪽)가 victim 의 열차(amount)를 습격할지 고른다. region = 습격하는 부대가 있는 곳 (열차 길 위 또는 그 옆 = 매복) */
  | { k: 'raid'; side: Side; victim: Side; amount: number; region: number }
  | { k: 'train'; side: Side; victim: Side; amount: number; region: number; seed: number }
  | { k: 'over' };

export type EndWhy = 'capital' | 'wipe' | 'regions' | 'resign';

export type MapEvent =
  | { k: 'turn'; turn: number; side: Side }
  | { k: 'ship'; side: Side; region: number; inf: number }
  | { k: 'supply'; side: Side; amount: number }
  | { k: 'raided'; side: Side; victim: Side; amount: number; ok: boolean }
  | { k: 'buy'; side: Side; region: number; kind: BuyKind }
  | { k: 'move'; side: Side; army: number; from: number; to: number }
  | { k: 'capture'; side: Side; region: number }
  | { k: 'battle'; side: Side; region: number; won: boolean }
  | { k: 'fort'; side: Side; region: number; ok: boolean }
  /** 배 타기 · 내리기 */
  | { k: 'sail'; side: Side; army: number; from: number; to: number }
  | { k: 'land'; side: Side; army: number; region: number }
  /** 겨울에 보급이 끊겨 잃은 병사 */
  | { k: 'winter'; side: Side; region: number; lost: number }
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
  /** 바다 위 부대 */
  sea: Sail[];
  nextId: number;
  /** 전투 · 액션 씨앗 번호 */
  seq: number;
  /** 진영 차례 처음 단계 (1 겨울 · 2 상륙 · 3 배 지원군 · 4 보급 · 5 명령) */
  step: number;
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
  /** 모병: region(수도 또는 수도와 이어진 내 철도역)에 BUY[kind] */
  | { t: 'buy'; region: number; kind: BuyKind }
  /** 배 타기: 내 바닷가의 부대가 다른 바닷가로 (이번 턴 이동을 쓰고, 다음 내 차례 처음에 내린다) */
  | { t: 'ship'; army: number; to: number }
  | { t: 'end' };

export function createMap(seed: number, opts: { events?: boolean } = {}): MapState {
  const first = (new Rng(mixSeed(seed, 5)).u32() & 1) as Side;
  const s: MapState = {
    seed: seed >>> 0, rng: mixSeed(seed, 7), events: opts.events ?? true, turn: 1, first, side: first, money: [MAP.startMoney + FACTION_MAP.startMoney[0], MAP.startMoney + FACTION_MAP.startMoney[1]],
    owner: REGIONS.map((r) => r.owner0), armies: [], sea: [], nextId: 1, seq: 0, step: 0, pending: { k: 'orders', side: first }, winner: null, why: null, log: [],
  };
  // 처음 부대: 수도 + 요새 두 곳 (홍군 기마 특성: 부대마다 기병을 더)
  for (const [side, regions] of [[0, [10, 7, 8]], [1, [1, 3, 4]]] as [Side, number[]][]) {
    for (const r of regions) addArmy(s, side, r, { ...MAP.baseForce, cav: MAP.baseForce.cav + FACTION_MAP.startCav[side] });
  }
  // 나중에 하는 진영은 돈을 들고 시작하고, 철도역 쪽 요새 부대에 보병을 더 받는다 (먼저 하는 쪽이 가운데를 먼저 차지하는 만큼)
  s.money[1 - first] += MAP.secondMoney;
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
/** 가진 광산 수 (규칙 6) */
export const minesOf = (s: MapState, side: Side): number => REGIONS.filter((r) => r.mine && s.owner[r.id] === side).length;
/** 진영 부대 수 (바다 위 포함) */
export const armyCount = (s: MapState, side: Side): number => armiesOf(s, side).length + s.sea.filter((a) => a.side === side).length;
export const fits = (a: Force, b: Force): boolean => a.inf + b.inf <= MAP.cap.inf && a.cav + b.cav <= MAP.cap.cav && a.art + b.art <= MAP.cap.art;
export const addForce = (a: Force, b: Force): void => {
  a.inf += b.inf;
  a.cav += b.cav;
  a.art += b.art;
};

/** 열차 길: victim 수도에서 가장 먼 victim 철도역까지 (철도 위 지역들, 철도 순서) */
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

/**
 * victim 열차를 습격할 수 있는 적 부대 자리: 열차 길 위가 먼저 (수도에서 가까운 곳부터), 없으면 열차 길 옆 지역(매복, 거울 대칭 번호 순). 없으면 null
 */
export function raidSpot(s: MapState, victim: Side): number | null {
  const enemy = (1 - victim) as Side;
  const route = trainRoute(s, victim);
  const capD = DIST[CAPITAL[victim]];
  const on = [...route].sort((a, b) => capD[a] - capD[b]).find((r) => armiesAt(s, r, enemy).length > 0);
  if (on !== undefined) return on;
  const near = ambushRegions(s, victim).filter((r) => armiesAt(s, r, enemy).length > 0).sort((a, b) => mirrorKey(victim, a) - mirrorKey(victim, b));
  return near.length ? near[0] : null;
}

/** 매복 자리: 열차 길 밖이면서 수도가 아닌 열차 길 지역(열차가 달리는 철도)의 이웃. 철도역이 수도뿐이면 열차가 달리지 않아 없다 */
export function ambushRegions(s: MapState, victim: Side): number[] {
  const route = trainRoute(s, victim);
  const run = route.filter((r) => r !== CAPITAL[victim]);
  return REGIONS.map((r) => r.id).filter((r) => !route.includes(r) && run.some((x) => ADJ[x].includes(r)));
}

/** side 가 그 턴(turn) 보급에서 받는 돈 (철도역 · 진영 특성 · 가을 수확 · 광산, 광산 돈도 열차에 실려 습격당할 수 있다). 철도역이 없으면 0 */
export function supplyAmount(s: MapState, side: Side, turn = s.turn): number {
  const st = stationsOf(s, side);
  if (!st) return 0;
  const base = Math.max(0, st * (MAP.moneyPerStation + FACTION_MAP.stationBonus[side]) - FACTION_MAP.supplyCut[side]);
  return base + (seasonOf(turn) === 2 ? MAP.harvest : 0) + minesOf(s, side) * (MAP.mineMoney + FACTION_MAP.stationBonus[side]);
}

/**
 * victim 의 다음 열차 (화면용): 몇 턴 뒤(0 = 이번 턴, 아직 victim 차례 전) · 그 턴 · 열차 길 · 실을 돈 (지금 철도역 기준). 판이 끝나기 전 마지막이면 null
 */
export function nextTrain(s: MapState, victim: Side): { turns: 0 | 1; turn: number; route: number[]; amount: number } | null {
  if (s.winner !== null) return null;
  const done = s.side === victim ? s.step >= 5 : firstSide(s, s.turn) === victim;
  const turns = (done ? 1 : 0) as 0 | 1;
  const turn = s.turn + turns;
  if (turn > MAP.turns) return null;
  const amount = supplyAmount(s, victim, turn);
  if (!amount) return null;
  return { turns, turn, route: trainRoute(s, victim), amount };
}

/** 보급선: 수도에서 내 땅만 밟고 갈 수 있는 지역 (true = 이어짐). 수도를 잃었으면 모두 false */
export function linked(s: MapState, side: Side): boolean[] {
  const ok = REGIONS.map(() => false);
  const cap = CAPITAL[side];
  if (s.owner[cap] !== side) return ok;
  ok[cap] = true;
  const q = [cap];
  while (q.length) {
    const x = q.shift()!;
    for (const n of ADJ[x]) if (!ok[n] && s.owner[n] === side) {
      ok[n] = true;
      q.push(n);
    }
  }
  return ok;
}
export const isLinked = (s: MapState, a: Army): boolean => linked(s, a.side)[a.region];

/** 모병할 수 있는 곳: 수도 · 수도와 이어진 내 철도역 (적 부대 없음) */
export function buySpots(s: MapState, side: Side): number[] {
  const ok = linked(s, side);
  return REGIONS.filter((r) => ok[r.id] && (r.capital === side || r.station) && !armiesAt(s, r.id, (1 - side) as Side).length).map((r) => r.id);
}

/** 이 모병이 될 수 있는가 (돈 · 자리 · 부대 수 · 최대 병력) */
export function canBuy(s: MapState, side: Side, region: number, kind: BuyKind): boolean {
  const b = BUY[kind];
  if (!b || s.money[side] < b.cost || !buySpots(s, side).includes(region)) return false;
  if (armyCount(s, side) < MAP.maxArmies) return true;
  return armiesAt(s, region, side).some((a) => fits(a, b.force));
}

/** 배를 탈 수 있는 부대인가 · 내릴 수 있는 곳 */
export const canEmbark = (s: MapState, a: Army): boolean => !a.moved && !!REGIONS[a.region].coast && s.owner[a.region] === a.side;
export const shipTargets = (s: MapState, a: Army): number[] =>
  canEmbark(s, a) ? REGIONS.filter((r) => r.coast && r.id !== a.region).map((r) => r.id) : [];

// ---------- 진영 차례 시작 ----------

function beginSide(s: MapState): void {
  const side = s.side;
  for (const a of s.armies) if (a.side === side) a.moved = false;
  s.log.push({ k: 'turn', turn: s.turn, side });
  s.step = 1;
  runBegin(s);
}

/** 진영 차례 처음 단계를 s.step 부터 이어 간다 (전투 · 습격 결정으로 멈췄다가 다시 부른다) */
function runBegin(s: MapState): void {
  const side = s.side;
  while (s.winner === null) {
    if (s.step === 1) {
      s.step = 2;
      if (seasonOf(s.turn) === 3) winterLoss(s, side);
      checkWipe(s);
    } else if (s.step === 2) {
      const i = s.sea.findIndex((a) => a.side === side);
      if (i < 0) s.step = 3;
      else if (land(s, i)) return;
    } else if (s.step === 3) {
      s.step = 4;
      shipEvent(s, side);
    } else if (s.step === 4) {
      s.step = 5;
      if (supply(s, side)) return;
    } else {
      s.pending = { k: 'orders', side };
      return;
    }
  }
}

/** 겨울: 보급이 끊긴 부대는 병사를 잃는다 (보병부터) */
function winterLoss(s: MapState, side: Side): void {
  const ok = linked(s, side);
  for (const a of armiesOf(s, side)) {
    if (ok[a.region]) continue;
    let lost = 0;
    for (let i = 0; i < MAP.winterLoss && total(a) > 0; i++) {
      if (a.inf > 0) a.inf--;
      else if (a.cav > 0) a.cav--;
      else a.art--;
      lost++;
    }
    if (lost) s.log.push({ k: 'winter', side, region: a.region, lost });
  }
  s.armies = s.armies.filter((a) => total(a) > 0);
}

/** 배에서 내린다. 적 부대가 있으면 전투(true = 멈춤) */
function land(s: MapState, i: number): boolean {
  const [sail] = s.sea.splice(i, 1);
  const { to, ...rest } = sail;
  const a: Army = { ...rest, moved: false };
  const side = a.side;
  const enemy = (1 - side) as Side;
  const from = a.region;
  s.armies.push(a);
  s.armies.sort((x, y) => x.id - y.id);
  const def = armiesAt(s, to, enemy);
  if (def.length) {
    a.moved = true;
    a.region = to;
    s.pending = { k: 'battle', side, army: a.id, from, region: to, def: def.map((d) => d.id), terrain: REGIONS[to].terrain, seed: nextSeed(s), landing: true, ...bridgeOf(s, to) };
    return true;
  }
  // 바닷가에는 요새가 없다 (있으면 그냥 차지하지 않게 이곳을 고쳐야 한다)
  s.log.push({ k: 'land', side, army: a.id, region: to });
  a.region = to;
  capture(s, side, to);
  return false;
}

/** 배 지원군: 수도와 이어진 내 바닷가에 보병 */
function shipEvent(s: MapState, side: Side): void {
  if (!s.events || !mapChance(s, MAP.shipPct)) return;
  const ok = linked(s, side);
  const coast = REGIONS.filter((r) => r.coast && s.owner[r.id] === side && ok[r.id]).map((r) => r.id);
  if (!coast.length) return;
  const region = mapPick(s, coast);
  const add = { inf: MAP.shipInf, cav: 0, art: 0 };
  const host = armiesAt(s, region, side).find((a) => fits(a, add));
  if (host) host.inf += add.inf;
  else if (armyCount(s, side) < MAP.maxArmies) addArmy(s, side, region, add);
  else return;
  s.log.push({ k: 'ship', side, region, inf: add.inf });
}

/** 보급 열차. 적이 습격할 수 있으면 pending raid (true = 멈춤) */
function supply(s: MapState, side: Side): boolean {
  const amount = supplyAmount(s, side);
  if (amount <= 0) return false;
  const at = raidSpot(s, side);
  if (at !== null) {
    s.pending = { k: 'raid', side: (1 - side) as Side, victim: side, amount, region: at };
    return true;
  }
  s.money[side] += amount;
  s.log.push({ k: 'supply', side, amount });
  return false;
}

/** 봄: 강 지역 전투의 다리가 약하다 */
function bridgeOf(s: MapState, region: number): { bridgeHp?: number } {
  return seasonOf(s.turn) === 0 && REGIONS[region].terrain === 'river' ? { bridgeHp: MAP.springBridge } : {};
}

// ---------- 명령 ----------

/**
 * 부대가 갈 수 있는 곳: [도착, 마지막 걸음을 시작한 곳]. 이웃 한 칸 + 철도로 두 칸 (가운데는 내 땅 · 적 부대 없음).
 * 겨울에는 산 지역에 못 들어가고 철도 두 칸도 없다.
 */
export function reachable(s: MapState, a: Army): [number, number][] {
  const winter = seasonOf(s.turn) === 3;
  const out: [number, number][] = ADJ[a.region].filter((n) => !winter || REGIONS[n].terrain !== 'mountain').map((n) => [n, a.region] as [number, number]);
  if (winter) return out;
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
    if (total(f) === 0 || total(f) === total(a) || armyCount(s, side) >= MAP.maxArmies) throw new MapError('bad split');
    a.inf -= f.inf;
    a.cav -= f.cav;
    a.art -= f.art;
    const n = addArmy(s, side, a.region, f);
    n.moved = a.moved;
    return;
  }
  if (o.t === 'buy') {
    if (!Number.isInteger(o.kind) || o.kind < 0 || o.kind >= BUY.length || !canBuy(s, side, o.region, o.kind)) throw new MapError('bad buy');
    const b = BUY[o.kind];
    s.money[side] -= b.cost;
    const host = o.kind === BUY_ARMY && armyCount(s, side) < MAP.maxArmies ? undefined : armiesAt(s, o.region, side).find((a) => fits(a, b.force));
    if (host) addForce(host, b.force);
    else addArmy(s, side, o.region, b.force);
    s.log.push({ k: 'buy', side, region: o.region, kind: o.kind });
    return;
  }
  if (o.t === 'ship') {
    const a = armyById(s, o.army);
    if (!a || a.side !== side || !shipTargets(s, a).includes(o.to)) throw new MapError('bad ship');
    s.armies = s.armies.filter((x) => x !== a);
    a.moved = true;
    s.sea.push({ ...a, to: o.to });
    s.log.push({ k: 'sail', side, army: a.id, from: a.region, to: o.to });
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
    s.pending = { k: 'battle', side, army: a.id, from, region: to, def: def.map((d) => d.id), terrain: REGIONS[to].terrain, seed: nextSeed(s), ...bridgeOf(s, to) };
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
    if (!armyCount(s, side)) return over(s, (1 - side) as Side, 'wipe');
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
  const troops = (side: Side) => [...armiesOf(s, side), ...s.sea.filter((a) => a.side === side)].reduce((n, a) => n + total(a), 0);
  const t0 = troops(0);
  const t1 = troops(1);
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
    // 배에서 내리다 진 부대: 떠난 바닷가가 아직 내 땅(적 부대 없음)이면 그리로, 아니면 잃는다
    const back = s.owner[p.from] === p.side && !armiesAt(s, p.from, enemy).length;
    if (total(attLeft) > 0 && back) {
      Object.assign(a, attLeft);
      a.region = p.from;
    } else s.armies = s.armies.filter((x) => x !== a);
  }
  s.armies.sort((x, y) => x.id - y.id);
  if (p.landing) {
    checkWipe(s);
    runBegin(s);
  } else backToOrders(s, p.side);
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
  runBegin(s);
}

export function resolveTrain(s: MapState, ok: boolean): void {
  const p = s.pending;
  if (p.k !== 'train') throw new MapError('no train');
  s.money[ok ? p.side : p.victim] += p.amount;
  s.log.push({ k: 'raided', side: p.side, victim: p.victim, amount: p.amount, ok });
  if (!ok) s.log.push({ k: 'supply', side: p.victim, amount: p.amount });
  runBegin(s);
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
