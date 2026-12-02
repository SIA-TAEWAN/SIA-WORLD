/**
 * 시아산책 판 데이터 → 세계 (땅 · 장애물 · 위험물 · 아이템). 판(stages.ts)과 끝없는 모드가 같은 조각(chunk)을 쓴다.
 * 조각 형식은 config.ts 맨 위 설명. 모든 값은 px 정수 (시뮬레이션 안에서는 × SUB).
 * 움직이는 것(발판 · 덩굴 · 공 · 통나무 · 요괴)의 자리는 판 시작부터 센 틱 t 만의 함수 (아래 *At 함수, 화면도 같은 함수로 그린다).
 */
import {
  ENDLESS, GROUND_Y, HOURGLASS_TICKS, PHYS, REGION_LIMIT, SIZES, SUB, TICKS_PER_SEC, TIER, VIEW_W, FOOT_HW, tierOf,
} from './config.ts';
import { Rng, mixSeed } from './rng.ts';

export type ItemKind = 'pouch' | 'gold' | 'hourglass' | 'bell';
export type ChunkSpec = readonly [string, ...number[]];
export type ItemSpec = readonly [ItemKind, number, number];

export interface StageDef {
  /** 1~36 */
  n: number;
  region: number;
  /** 지역 안 1~3 */
  stage: number;
  /** 제한시간 (초) */
  limit: number;
  chunks: readonly ChunkSpec[];
  items: readonly ItemSpec[];
}

/** 땅 (x0 ~ x1, 윗면 GROUND_Y). 땅 사이는 물 (웅덩이 · 연못) */
export interface Seg { x0: number; x1: number }
/** 울타리 · 돌담: x ~ x+w, 땅에서 h 높이 */
export interface Fence { x: number; w: number; h: number }
/** 북 (트램펄린): x ~ x+w, 높이 SIZES.drumH */
export interface Drum { x: number; w: number }
/** 발판 (위에서만 밟힘, 아래에서는 통과). y = 윗면. 움직이면 (dx, dy) 만큼 period 틱마다 갔다 옴 (period 0 = 가만히).
 *  step = 1 이면 계단 칸 (규칙 4 'stairs', 가만히 있는 통나무 · 돌 기둥 — 판정은 다른 발판과 같고 그리기만 다르다) */
export interface Plat { x: number; y: number; w: number; dx: number; dy: number; period: number; phase: number; step?: number }
/** 덩굴: 매단 점 (x, y), 길이 len, 좌우 흔들폭 amp (끝의 x 변화), 주기 period (4의 배수) */
export interface Vine { x: number; y: number; len: number; amp: number; period: number; phase: number }
/** 굴러오는 것을 내보내는 곳: x 에서 phase + k·period 틱마다 하나씩 나와 speed(SUB/틱)로 왼쪽으로 range px 가서 사라진다 */
export interface Emitter { kind: 'ball' | 'log'; x: number; period: number; phase: number; speed: number; range: number; hop: number; hopT: number; r: number }
/** 꼬마 요괴: x0 ~ x1 을 period 틱마다 오가고, 가운데가 땅에서 h 높이 (위아래로 조금 흔들림) */
export interface Yokai { x0: number; x1: number; h: number; period: number; phase: number }
export interface Item { kind: ItemKind; x: number; y: number }
/** 점수 단위 장애물: x1 을 처음 지날 때 (그 안에서 실수 없으면) +50 */
export interface Obstacle { x0: number; x1: number; kind: string }
/** 끝없는 모드: x 를 지나면 시간 add 틱 */
export interface Gate { x: number; add: number }

interface Bin { f: number[]; d: number[]; p: number[]; v: number[]; e: number[]; y: number[]; i: number[] }
export const BIN = 256;

export interface World {
  endless: boolean;
  seed: number;
  /** 판 번호 (끝없는 모드 0) */
  n: number;
  region: number;
  stage: number;
  startX: number;
  /** 왼쪽 끝 (더 못 감) */
  minX: number;
  /** 결승 깃발 x (끝없는 모드 -1) */
  goal: number;
  /** 처음 제한시간 (틱) */
  limit: number;
  ground: Seg[];
  fences: Fence[];
  drums: Drum[];
  plats: Plat[];
  vines: Vine[];
  emitters: Emitter[];
  yokai: Yokai[];
  items: Item[];
  obstacles: Obstacle[];
  /** 중간 깃발 x */
  flags: number[];
  gates: Gate[];
  /** 지금까지 만든 오른쪽 끝 (끝없는 모드는 늘어난다) */
  builtTo: number;
  chunkCount: number;
  /** 아래부터 계산용 (상태 아님) */
  bins: Bin[];
  binOff: number;
}

// ---------- 움직이는 것의 자리 (틱 t 의 함수) ----------

/** 0 → 1 → 0 삼각파: 0 ≤ 값 ≤ period/2 */
const tri = (t: number, period: number, phase: number): number => {
  const u = (((t + phase) % period) + period) % period;
  return u * 2 < period ? u : period - u;
};

/** 발판의 지금 왼쪽 위 (px) */
export function platAt(p: Plat, t: number): { x: number; y: number } {
  if (!p.period) return { x: p.x, y: p.y };
  const f = tri(t, p.period, p.phase);
  return { x: p.x + Math.floor((p.dx * 2 * f) / p.period), y: p.y + Math.floor((p.dy * 2 * f) / p.period) };
}

const VS = 4096;
/** 덩굴 끝 (px). 흔들림은 조각난 포물선(사인 비슷), 높이는 sqrt (IEEE 에서 정확) */
export function vineTip(v: Vine, t: number): { x: number; y: number } {
  const P = v.period;
  const q = (((t + v.phase) % P) + P) % P;
  const P2 = P * P;
  let c: number;
  if (q * 4 < P) c = VS - Math.floor((16 * VS * q * q) / P2);
  else if (q * 4 < 3 * P) { const r = q * 2 - P; c = -VS + Math.floor((4 * VS * r * r) / P2); }
  else { const r = P - q; c = VS - Math.floor((16 * VS * r * r) / P2); }
  // c: q=0 → +VS (오른쪽 끝), q=P/2 → -VS (왼쪽 끝)
  const dx = Math.floor((v.amp * c) / VS);
  const dy = Math.floor(Math.sqrt(v.len * v.len - dx * dx));
  return { x: v.x + dx, y: v.y + dy };
}

/** 내보내는 곳에서 나온 것들 (지금 화면에 있는 것): 가운데 x, 바닥 y (px), 번호 k */
export function emittedAt(e: Emitter, t: number): { k: number; x: number; y: number }[] {
  const out: { k: number; x: number; y: number }[] = [];
  if (t < e.phase) return out;
  const maxAge = Math.floor((e.range * SUB) / e.speed);
  for (let k = Math.floor((t - e.phase) / e.period); k >= 0; k--) {
    const age = t - (e.phase + k * e.period);
    if (age > maxAge) break;
    out.push({ k, x: e.x - Math.floor((e.speed * age) / SUB), y: GROUND_Y - hopOf(e, age) });
  }
  return out;
}
const hopOf = (e: Emitter, age: number): number => {
  if (!e.hop) return 0;
  const u = age % e.hopT;
  return Math.floor((4 * e.hop * u * (e.hopT - u)) / (e.hopT * e.hopT));
};

/** 요괴 가운데 (px) */
export function yokaiAt(y: Yokai, t: number): { x: number; y: number } {
  const f = tri(t, y.period, y.phase);
  const bob = tri(t, 60, y.phase) - 15; // -15 ~ +15 → ±7px 정도
  return { x: y.x0 + Math.floor(((y.x1 - y.x0) * 2 * f) / y.period), y: GROUND_Y - y.h + Math.floor(bob / 2) };
}

// ---------- 점프 거리 (모든 수치의 기준) ----------

/** 걷는 속도로 끝까지 누른 점프가 땅으로 돌아올 때까지의 틱 · 거리(px) · 높이(px) */
function measureJump(vy0: number): { ticks: number; dist: number; height: number } {
  let y = 0;
  let vy = -vy0;
  let n = 0;
  let top = 0;
  do {
    vy = Math.min(vy + (vy < 0 ? PHYS.gravity : PHYS.fallGravity), PHYS.maxFall);
    y += vy;
    n++;
    top = Math.min(top, y);
  } while (y < 0);
  return { ticks: n, dist: Math.floor((n * PHYS.walkSpeed) / SUB), height: Math.floor(-top / SUB) };
}
export const JUMP = measureJump(PHYS.jumpVy);
export const DRUM_JUMP = measureJump(PHYS.drumVy);
/** 최대 점프 거리 (px) = 연못 폭 비율의 기준 */
export const JUMP_DIST = JUMP.dist;
/** 웅덩이 폭: 비율(%) × 최대 점프 거리 + 발 판정 여유 (양쪽 발 끝) */
export const pondWidth = (pct: number): number => Math.floor((JUMP_DIST * pct) / 100) + 2 * FOOT_HW;
/** 폭 → 비율 (시험용) */
export const pondRatio = (w: number): number => (w - 2 * FOOT_HW) / JUMP_DIST;

// ---------- 세계 만들기 ----------

function newWorld(endless: boolean, seed: number): World {
  return {
    endless, seed, n: 0, region: 0, stage: 0, startX: 160, minX: 40, goal: -1, limit: 0,
    ground: [], fences: [], drums: [], plats: [], vines: [], emitters: [], yokai: [], items: [], obstacles: [], flags: [], gates: [],
    builtTo: 0, chunkCount: 0, bins: [], binOff: 8,
  };
}

function binAdd(w: World, key: keyof Bin, idx: number, x0: number, x1: number): void {
  const a = Math.floor(x0 / BIN) + w.binOff;
  const b = Math.floor(x1 / BIN) + w.binOff;
  for (let i = Math.max(0, a); i <= b; i++) {
    let bin = w.bins[i];
    if (!bin) bin = w.bins[i] = { f: [], d: [], p: [], v: [], e: [], y: [], i: [] };
    bin[key].push(idx);
  }
}

/** 조각을 이어 붙이는 도구 */
class Builder {
  segStart: number;
  w: World;
  x: number;
  constructor(w: World, x: number, segStart: number) {
    this.w = w;
    this.x = x;
    this.segStart = segStart;
  }
  private open(): void {
    const last = this.w.ground[this.w.ground.length - 1];
    if (last && last.x0 === this.segStart) last.x1 = this.x;
    else if (this.x > this.segStart) this.w.ground.push({ x0: this.segStart, x1: this.x });
  }
  run(len: number): void {
    this.x += len;
  }
  /** 물 (폭 width) → 물 시작 x */
  gap(width: number): number {
    this.open();
    const a = this.x;
    this.x += width;
    this.segStart = this.x;
    return a;
  }
  flush(): void {
    this.open();
    this.w.builtTo = this.x;
  }
  obst(x0: number, x1: number, kind: string): void {
    this.w.obstacles.push({ x0, x1, kind });
  }
  fence(x: number, w: number, h: number): void {
    const i = this.w.fences.push({ x, w, h }) - 1;
    binAdd(this.w, 'f', i, x, x + w);
  }
  drum(x: number): void {
    const i = this.w.drums.push({ x, w: SIZES.drumW }) - 1;
    binAdd(this.w, 'd', i, x, x + SIZES.drumW);
  }
  plat(p: Plat): void {
    const i = this.w.plats.push(p) - 1;
    binAdd(this.w, 'p', i, p.x + Math.min(0, p.dx), p.x + p.w + Math.max(0, p.dx));
  }
  vine(v: Vine): void {
    const i = this.w.vines.push(v) - 1;
    binAdd(this.w, 'v', i, v.x - v.amp - 40, v.x + v.amp + 40);
  }
  emit(e: Emitter): void {
    const i = this.w.emitters.push(e) - 1;
    binAdd(this.w, 'e', i, e.x - e.range - e.r - 8, e.x + e.r + 8);
  }
  yokai(y: Yokai): void {
    const i = this.w.yokai.push(y) - 1;
    binAdd(this.w, 'y', i, y.x0 - SIZES.yokaiR - 8, y.x1 + SIZES.yokaiR + 8);
  }
}

export function addItem(w: World, it: Item): void {
  const i = w.items.push(it) - 1;
  binAdd(w, 'i', i, it.x - SIZES.itemR - 8, it.x + SIZES.itemR + 8);
}

const num = (v: number | undefined, d = 0) => (typeof v === 'number' && Number.isFinite(v) ? Math.floor(v) : d);

/** 조각 하나를 펼친다 (모르는 종류면 throw) */
export function buildChunk(b: Builder, spec: ChunkSpec): void {
  const [kind, ...a] = spec;
  const p = (i: number, d = 0) => num(a[i], d);
  const G = GROUND_Y;
  switch (kind) {
    case 'run':
      b.run(p(0));
      return;
    case 'flag':
      b.run(96);
      b.w.flags.push(b.x);
      b.run(128);
      return;
    case 'pond': {
      b.run(p(0));
      const x = b.gap(p(1));
      b.obst(x, x + p(1), 'pond');
      return;
    }
    case 'fence': {
      b.run(p(0));
      const x = b.x;
      b.fence(x, p(2, SIZES.fenceW), p(1));
      b.run(p(2, SIZES.fenceW));
      b.obst(x, b.x, p(1) > SIZES.fenceLow ? 'wall' : 'fence');
      return;
    }
    case 'wallpond': {
      b.run(p(0));
      const fx = b.x;
      b.fence(fx, SIZES.fenceW, p(1));
      b.run(SIZES.fenceW + p(2));
      const x = b.gap(p(3));
      b.obst(fx, x + p(3), 'wallpond');
      return;
    }
    case 'stones': {
      b.run(p(0));
      const n = p(1);
      for (let i = 0; i <= n; i++) {
        const x = b.gap(p(3));
        b.obst(x, x + p(3), 'pond');
        if (i < n) b.run(p(2));
      }
      return;
    }
    case 'drum': {
      b.run(p(0));
      const dx = b.x;
      b.drum(dx);
      b.run(SIZES.drumW);
      const x = b.gap(p(1));
      b.obst(dx, x + p(1), 'drum');
      return;
    }
    case 'drumwall': {
      b.run(p(0));
      const dx = b.x;
      b.drum(dx);
      // 담은 북 바로 뒤 (규칙 3: 64 → DRUMWALL_GAP, 걸어서 밟고 튀어 오른 동안 담 위를 지나게)
      b.run(SIZES.drumW + DRUMWALL_GAP);
      b.fence(b.x, SIZES.fenceW, p(1));
      b.run(SIZES.fenceW);
      b.obst(dx, b.x, 'drumwall');
      return;
    }
    case 'vine': {
      b.run(p(0));
      const w = p(1);
      const x = b.gap(w);
      const len = p(2);
      b.vine({ x: x + Math.floor(w / 2), y: G - VINE_LOW - len, len, amp: p(3), period: p(4), phase: p(5) });
      b.obst(x, x + w, 'vine');
      return;
    }
    case 'vine2': {
      // 규칙 4: 덩굴 하나로는 못 건너는 넓은 연못 + 덩굴 둘. 첫 덩굴을 놓고 날아가며 둘째 덩굴을 잡는다
      b.run(p(0));
      const w = p(1);
      const len = p(2);
      const gap = p(6);
      const x = b.gap(w);
      const v1 = x + Math.floor((w - gap) / 2);
      // 첫 덩굴은 rise(인자 8) 만큼 높게 매단다 (놓은 뒤 둘째 덩굴까지 내려가며 날아갈 높이)
      b.vine({ x: v1, y: G - VINE_LOW - p(8) - len, len, amp: p(3), period: p(4), phase: p(5) });
      b.vine({ x: v1 + gap, y: G - VINE_LOW - len, len, amp: p(3), period: p(4), phase: p(5) + p(7) });
      b.obst(x, x + w, 'vine2');
      return;
    }
    case 'stairs': {
      // 규칙 4: 연못 위 계단 — 칸마다 dh 씩 높아지는 발판 n 개, 꼭대기에서 다시 한 칸씩 내려온다 (모두 2n−1 칸). 칸 사이는 물
      b.run(p(0));
      const n = Math.max(1, p(1));
      const dh = p(2);
      const sw = p(3);
      const g = p(4);
      const k = 2 * n - 1;
      const w = k * sw + (k + 1) * g;
      const x = b.gap(w);
      for (let i = 0; i < k; i++) {
        const up = i < n ? i + 1 : k - i;
        b.plat({ x: x + g + i * (sw + g), y: G - up * dh, w: sw, dx: 0, dy: 0, period: 0, phase: 0, step: 1 });
      }
      b.obst(x, x + w, 'stairs');
      return;
    }
    case 'logs':
    case 'balls': {
      b.run(p(0));
      const z0 = b.x;
      b.run(p(1));
      const log = kind === 'logs';
      b.emit({
        kind: log ? 'log' : 'ball', x: b.x, range: p(1), period: p(2), phase: p(3), speed: p(4),
        hop: log ? 0 : p(5), hopT: log ? 1 : Math.max(2, p(6)), r: log ? SIZES.logR : SIZES.ballR,
      });
      // 내보내는 곳(언덕 · 문)을 지나 조금 더
      b.run(48);
      b.obst(z0, b.x, kind);
      return;
    }
    case 'movers': {
      b.run(p(0));
      const w = p(1);
      const pw = p(2);
      const x = b.gap(w);
      b.plat({ x: x + 40, y: G, w: pw, dx: w - 80 - pw, dy: 0, period: p(3), phase: p(4) });
      b.obst(x, x + w, 'movers');
      return;
    }
    case 'moveryokai': {
      b.run(p(0));
      const w = p(1);
      const pw = p(2);
      const x = b.gap(w);
      b.plat({ x: x + 40, y: G, w: pw, dx: w - 80 - pw, dy: 0, period: p(3), phase: p(4) });
      b.yokai({ x0: x - 40, x1: x + w + 40, h: p(5), period: p(6), phase: p(7) });
      b.obst(x, x + w, 'moveryokai');
      return;
    }
    case 'lift': {
      b.run(p(0));
      const w = p(1);
      const pw = p(2);
      const x = b.gap(w);
      b.plat({ x: x + Math.floor((w - pw) / 2), y: G + 12, w: pw, dx: 0, dy: -p(3), period: p(4), phase: p(5) });
      b.obst(x, x + w, 'lift');
      return;
    }
    case 'yokai': {
      b.run(p(0));
      const z0 = b.x;
      b.run(p(1));
      b.yokai({ x0: z0, x1: b.x, h: p(2), period: p(3), phase: p(4) });
      b.obst(z0, b.x, 'yokai');
      return;
    }
    case 'yokaipond': {
      b.run(p(0));
      const w = p(1);
      const x = b.gap(w);
      b.yokai({ x0: x - 40, x1: x + w + 40, h: p(2), period: p(3), phase: p(4) });
      b.obst(x, x + w, 'yokaipond');
      return;
    }
    default:
      throw new Error(`unknown chunk ${kind}`);
  }
}

/** 판 하나의 세계 */
export function buildStage(def: StageDef): World {
  const w = newWorld(false, 0);
  w.n = def.n;
  w.region = def.region;
  w.stage = def.stage;
  w.limit = def.limit * TICKS_PER_SEC;
  const b = new Builder(w, w.startX + 160, -VIEW_W);
  for (const c of def.chunks) buildChunk(b, c);
  b.run(160);
  w.goal = b.x;
  b.run(VIEW_W + 240);
  b.flush();
  w.chunkCount = def.chunks.length;
  for (const [kind, x, y] of def.items) addItem(w, { kind, x, y });
  return w;
}

/** 시험용: 조각 목록만으로 세계 (제한시간 limit 초) */
export function buildChunks(chunks: readonly ChunkSpec[], limit = 600, items: readonly ItemSpec[] = []): World {
  return buildStage({ n: 0, region: 1, stage: 1, limit, chunks, items });
}

// ---------- 조각 만들기 (판 생성기 · 끝없는 모드 공용) ----------

/** 조각 난이도: 연못 최대 비율(%) · 장애물 사이 최소 평지(px) · 위험물 세기 0~100 */
export interface ChunkLevel { ratio: number; lead: number; heat: number; /** 앞평지에 더할 수 있는 16px 칸 수 (기본 6, 촘촘한 판은 작게) */ spread?: number }

export const CHUNK_KINDS = [
  'pond', 'fence', 'wall', 'wallpond', 'stones', 'yokai', 'yokaipond', 'drum', 'drumwall', 'vine', 'logs', 'longpond', 'movers', 'lift', 'balls', 'moveryokai',
  // 규칙 4
  'stairs', 'vine2',
] as const;
export type ChunkKind = (typeof CHUNK_KINDS)[number];

/** 연못 위를 나는 요괴의 가운데 높이 (px): 짧은 점프(약 35 px)의 머리는 밑으로 지나고, 끝까지 누른 점프(68 px)의 머리는 닿는다 */
export const YOKAI_FLY = 100;
/** 덩굴: 끝이 가장 낮을 때 땅에서 이만큼 위 (px) · [줄 길이, 흔들폭, 주기] · 연못 폭 (16px 칸: 쉬움 최소, 중간, 어려움 최대) */
export const VINE_LOW = 64;
/** 규칙 3 (걷기): [140, 100, 150] → [120, 64, 150] (끝이 가장 빠를 때 약 3.4 px/틱 ≈ 걷는 속도), 폭 14~17 → 9~11칸 */
export const VINE = [120, 64, 150] as const;
export const VINE_W = [9, 10, 11] as const;
/** 규칙 4 덩굴 두 번 (games/walk/tests/sim.test.ts 가 아래 놓는 때를 확인):
 *  gap 덩굴 사이 (px) — 끝 둘이 가장 가까울 때도 160 − 2×64 = 32px 떨어져 (잡는 범위 26px 밖) 놓은 뒤 8~14틱 날아가 둘째를 잡는다
 *    (128 이면 끝이 맞닿아 날지 않고 옮겨 잡기만, 168 이면 놓는 때가 1~2틱뿐).
 *  side 가장자리 ~ 덩굴 (px, 덩굴 하나 연못의 반폭 9칸과 같다 — 둘째에서 건너편까지 놓는 때 28틱, 80 이면 10틱).
 *  dphase 둘째 덩굴 위상차 (틱, 반 주기 — 첫 덩굴이 앞으로 가장 멀리 갈 때 둘째가 뒤로 가장 가까이 온다).
 *  rise 첫 덩굴을 이만큼 높게 매단다 (px — 놓은 뒤 내려가며 날 높이, 끝까지 누른 점프 머리 높이 108px 안이라 땅에서 뛰어 잡힌다).
 *  첫 덩굴에서 놓는 때 = 주기 150틱 중 약 12틱 (0.2초, 못 맞추면 한 번 더 흔들릴 때까지 매달려 기다리면 된다). 첫 덩굴만으로는 건너편에 못 닿는다 */
export const VINE2 = { gap: 160, side: 72, dphase: 75, rise: 48 } as const;
/** 북+높은 담: 북 끝 → 담 사이 평지 (px) */
export const DRUMWALL_GAP = 24;

/** 최소 간격 × 걷는 속도 (px). 끝없는 모드 조각의 앞평지 바닥값 · 판 첫 조각 앞평지 (36판의 나머지 앞평지는 생성기가 착지 → 점프 간격으로 정한다) */
export const minLead = (tier: 1 | 2 | 3): number => Math.ceil((TIER[tier].minGapTicks * PHYS.walkSpeed) / SUB);

/** 조각 하나 (rng 로 인자를 고른다) */
export function makeChunk(kind: ChunkKind, L: ChunkLevel, rng: Rng): ChunkSpec {
  const lead = L.lead + rng.int(0, L.spread ?? 6) * 16;
  const h = Math.max(0, Math.min(100, L.heat));
  const lo = (a: number, b: number) => a + Math.floor(((b - a) * h) / 100);
  const ratio = (from: number) => rng.int(Math.min(from, L.ratio), L.ratio);
  switch (kind) {
    case 'pond':
      return ['pond', lead, pondWidth(ratio(Math.max(30, L.ratio - 30)))];
    case 'longpond':
      // 긴 연못: 최대 점프의 80% 넘게 (걸으며 길게 뛰어야만 건넌다 — 서서 뛰면 제자리, 묶음 상한 안에서)
      return ['pond', lead, pondWidth(rng.int(Math.max(80, L.ratio - 5), Math.max(84, L.ratio)))];
    case 'fence':
      return ['fence', lead, SIZES.fenceLow, SIZES.fenceW];
    case 'wall':
      return ['fence', lead, SIZES.fenceHigh, SIZES.fenceW + rng.int(0, 1) * 8];
    case 'wallpond':
      return ['wallpond', lead, SIZES.fenceHigh, rng.int(2, 4) * 16, pondWidth(rng.int(20, 32))];
    case 'stones': {
      const n = rng.int(2, 3 + Math.floor(h / 50));
      return ['stones', lead, n, L.lead + rng.int(0, 3) * 8, pondWidth(ratio(Math.max(25, L.ratio - 35)) - 10)];
    }
    case 'yokai':
      // 땅을 걷는 요괴: 높은 점프로 넘는다
      // 규칙 3: 걷는 사람을 덮치지 않게 주기 1.25배 (느리게)
      return ['yokai', lead, rng.int(3, 5) * 64, rng.int(18, 22), rng.int(lo(28, 19), lo(35, 24)) * 10, rng.int(0, 400)];
    case 'yokaipond':
      // 연못 위를 나는 요괴 (높이 YOKAI_FLY): 낮게 멀리 뛰어 밑으로 (높게 뛰면 머리가 닿는다)
      return ['yokaipond', lead, pondWidth(rng.int(34, 46)), YOKAI_FLY, rng.int(lo(22, 15), lo(26, 18)) * 10, rng.int(0, 400)];
    case 'drum':
      // 규칙 3: 북 + 연못이 점프 한 번보다 넓다 (연못만으로는 걸어서 밟은 북이 건네주는 폭, 넓은 쪽은 북 안쪽에 뛰어 올라야)
      return ['drum', lead, pondWidth(rng.int(lo(72, 80), lo(80, 92)))];
    case 'drumwall':
      return ['drumwall', lead, SIZES.fenceTall];
    case 'vine':
      // 폭 VINE_W: 점프로는 못 건너고 (최대 JUMP_DIST) 덩굴로는 건넌다
      return ['vine', lead, rng.int(lo(VINE_W[0], VINE_W[1]), lo(VINE_W[1], VINE_W[2])) * 16, VINE[0], VINE[1], VINE[2], rng.int(0, VINE[2] - 1)];
    case 'logs':
      // 규칙 3: 속도 3/4 (1.5~2.5 px/틱) · 주기 1.25배
      return ['logs', lead, rng.int(6, 9) * 64, rng.int(lo(20, 14), lo(25, 17)) * 10, rng.int(0, 199), rng.int(lo(384, 512), lo(480, 640))];
    case 'movers':
      return ['movers', lead, rng.int(lo(20, 23), lo(23, 26)) * 16, rng.int(lo(8, 6), lo(9, 7)) * 16, rng.int(lo(19, 14), lo(22, 17)) * 10, rng.int(0, 219)];
    case 'lift': {
      const half = Math.floor((JUMP_DIST * ratio(Math.max(40, L.ratio - 25))) / 100);
      const pw = 96;
      return ['lift', lead, 2 * half + pw, pw, rng.int(2, 4) * 16, rng.int(lo(12, 9), lo(15, 11)) * 10, rng.int(0, 149)];
    }
    case 'moveryokai':
      return ['moveryokai', lead, rng.int(lo(20, 22), lo(22, 25)) * 16, rng.int(7, 9) * 16, rng.int(lo(19, 15), lo(22, 18)) * 10, rng.int(0, 219), YOKAI_FLY, rng.int(22, 27) * 10, rng.int(0, 400)];
    case 'vine2':
      // 규칙 4 덩굴 두 번: 수치는 VINE2 (때 맞추기는 위상만 판마다 다르다)
      return ['vine2', lead, VINE2.gap + 2 * VINE2.side, VINE[0], VINE[1], VINE[2], rng.int(0, VINE[2] - 1), VINE2.gap, VINE2.dphase, VINE2.rise];
    case 'stairs': {
      // 규칙 4 통나무 계단: n 칸 오르고 n−1 칸 내려온다 (칸마다 dh). 쉬우면 칸 넓게 · 물 좁게, 어려우면 칸 좁게 · 물 넓게
      const n = rng.int(3, h >= 50 ? 4 : 3);
      return ['stairs', lead, n, rng.int(lo(2, 3), 3) * 8, rng.int(lo(4, 3), lo(5, 4)) * 16, rng.int(lo(2, 3), lo(3, 4)) * 16];
    }
    case 'balls':
      // 규칙 3: 속도 3/4 · 주기 1.25배
      return ['balls', lead, rng.int(6, 9) * 64, rng.int(lo(20, 14), lo(25, 17)) * 10, rng.int(0, 199), rng.int(lo(384, 480), lo(432, 576)), rng.int(5, 8) * 8, rng.int(26, 38)];
  }
}

// ---------- 끝없는 모드 ----------

/** 끝없는 모드 i 번째 조각의 종류 후보 (갈수록 늘어난다) */
const ENDLESS_POOL: readonly [number, ChunkKind][] = [
  [0, 'pond'], [0, 'fence'], [2, 'wall'], [4, 'stones'], [5, 'yokai'], [7, 'drum'], [8, 'logs'], [10, 'vine'], [11, 'longpond'],
  [13, 'movers'], [14, 'balls'], [16, 'lift'], [18, 'yokaipond'], [20, 'wallpond'], [22, 'drumwall'], [26, 'moveryokai'],
  // 규칙 4
  [6, 'stairs'], [15, 'vine2'],
];

/** 끝없는 모드 i 번째 조각 (씨앗 + 번호로만 정해진다) */
export function endlessChunk(seed: number, i: number): { spec: ChunkSpec; hourglass: boolean } {
  const rng = new Rng(mixSeed(seed, i));
  const tier = i < 10 ? 1 : i < 25 ? 2 : 3;
  const L: ChunkLevel = { ratio: Math.min(TIER[3].pondRatio * 100, 55 + i), lead: minLead(tier as 1 | 2 | 3), heat: Math.min(100, i * 2) };
  const pool = ENDLESS_POOL.filter(([from]) => from <= i).map(([, k]) => k);
  const kind = rng.pick(pool);
  return { spec: makeChunk(kind, L, rng), hourglass: i > 0 && i % 6 === 0 };
}

/** 끝없는 모드 세계 (처음 몇 조각). 더 가면 extendEndless 로 늘린다 */
export function buildEndless(seed: number): World {
  const w = newWorld(true, seed >>> 0);
  w.limit = ENDLESS.startSec * TICKS_PER_SEC;
  const b = new Builder(w, w.startX + ENDLESS.lead, -VIEW_W);
  b.flush();
  endlessBuilders.set(w, b);
  extendEndless(w, w.startX + 3 * VIEW_W);
  return w;
}

const endlessBuilders = new WeakMap<World, Builder>();

/** 끝없는 모드: 오른쪽 끝이 untilX 를 넘을 때까지 조각을 더한다 (같은 씨앗이면 언제 늘려도 같은 세계) */
export function extendEndless(w: World, untilX: number): void {
  const b = endlessBuilders.get(w);
  if (!b) return;
  while (w.builtTo < untilX) {
    const i = w.chunkCount;
    const { spec, hourglass } = endlessChunk(w.seed, i);
    const x0 = b.x;
    if (hourglass) {
      b.run(96);
      addItem(w, { kind: 'hourglass', x: b.x, y: GROUND_Y - 24 });
      b.run(96);
    }
    buildChunk(b, spec);
    b.run(96);
    const pct = ENDLESS.parFrom - Math.floor(((ENDLESS.parFrom - ENDLESS.parTo) * Math.min(i, ENDLESS.parSteps)) / ENDLESS.parSteps);
    // 때를 맞추는 조각은 기다릴 시간 1.5초 (덩굴 두 번은 두 번 기다려 2.5초)
    const timed = spec[0] === 'vine2' ? 150 : ['logs', 'balls', 'movers', 'lift', 'vine', 'yokai', 'yokaipond', 'moveryokai'].includes(spec[0]) ? 90 : 0;
    // 조각 길이 ÷ 2.25px/틱 (ENDLESS.parSpeed) × 비율
    const add = Math.floor(((b.x - x0) * 4 * pct) / 900) + timed;
    w.gates.push({ x: b.x, add });
    w.chunkCount = i + 1;
    b.flush();
  }
}

/** 판 하나의 최대 틱 (제한시간 + 모래시계) */
export function maxTicks(w: World): number {
  return w.limit + w.items.filter(i => i.kind === 'hourglass').length * HOURGLASS_TICKS;
}

/** 지역 · 스테이지 → 제한시간 (초) */
export const stageLimit = (region: number): number => REGION_LIMIT[region - 1];
export { tierOf };
