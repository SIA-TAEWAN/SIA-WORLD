/**
 * 가구 자리 계산 (화면만 — DOM 없이 테스트한다: tests/furn-geo.test.ts).
 * - 그림 겹침: 꾸미기에서 같은 줄 가구의 그림(칸보다 넓을 수 있다)이 옆 가구 그림과 겹치는지
 * - 발자리: 길 찾기(path.ts)의 막힌 네모
 * - 닿기 검사: 가구를 빽빽이 놓아 고양이가 못 가는 곳(밥 자리 · 화장실 · 문 · 가구 쓰는 자리 · 빈 바닥)이 생겼는지
 * - 좌우 뒤집기: 그림 속 자리(가로 비율) · 바닥 위 옆 자리를 거울로
 *
 * 좌표: 바닥 x 0 ~ 1 은 방 너비의 0.06 ~ 0.94 (room.ts 의 floorRect), 그림 너비는 방 너비 비율 × 원근(0.9 + 0.2 × 바닥 y).
 * 그래서 가로 겹침은 방 화면의 가로세로 비와 상관없이 방 너비 비율만으로 정해진다.
 */
import { CONST, type Furniture } from '../data/balance';
import type { Spot2 } from './cat';
import { FloorGrid, type Rect } from './path';

/** 바닥 좌표 x → 방 너비 비율 (floorRect: left 0.06 · width 0.88) */
const FLOOR_L = 0.06;
const FLOOR_W = 0.88;
/** 앞뒤 원근: 앞(바닥 y 1)일수록 크게 */
export const persp = (y: number) => 0.9 + 0.2 * y;
/**
 * 옆 가구와 그림이 이만큼(방 너비 비율)까지 겹치는 것은 봐준다 — 살짝 겹치는 건 괜찮고 크게 겹치는 것만 막는다 (12-01 사용자: 0.02 는 너무 빡빡). 윤곽(FURN_PROFILE)은 띠마다 가장 넓은 곳이라 실제 겹침은 이보다 작다.
 */
export const ART_TOL = 0.06;

/** 가구 그림 모양: 너비(방 너비 비율, 바닥 가구는 원근 전) · 높이/너비 · 가로 윤곽(아래에서 위로 띠마다 [왼쪽, 오른쪽] 그림 너비 비율 — 없으면 네모) */
export interface ArtShape {
  w: number;
  ratio: number;
  prof?: [number, number][];
}
/** 바닥 격자 칸 → 가구의 발 자리 (가운데 아래) */
export const cellAt = (f: Furniture, x: number, y: number): Spot2 => ({
  x: (x + f.w / 2) / CONST.grid_cols,
  y: (y + f.h) / CONST.grid_rows - 0.05,
});

export interface PlacedLike {
  id: string;
  x: number;
  y: number;
  flip?: boolean;
}

/** 그림이 차지하는 가로 범위 (방 너비 비율). 바닥 가구: 그림 너비 w × 원근, 벽 가구: 벽 칸 너비 × 칸 수 × 0.96 (deco.ts layout 과 같다) */
export function artSpan(f: Furniture, x: number, y: number, w: number): [number, number] {
  if (f.kind === 'wall') {
    const cw = 1 / CONST.wall_cols;
    const aw = cw * f.w * 0.96;
    const c = (x + f.w / 2) * cw;
    return [c - aw / 2, c + aw / 2];
  }
  const at = cellAt(f, x, y);
  const c = FLOOR_L + at.x * FLOOR_W;
  const aw = w * persp(at.y);
  return [c - aw / 2, c + aw / 2];
}

/** 그림의 띠마다 가로 범위 (방 너비 비율) · 띠 높이 (방 너비 비율 — 높이도 너비 × 비율이라 화면 가로세로 비와 상관없다). 뒤집으면 윤곽도 거울로 */
export function artBands(f: Furniture, it: PlacedLike, sh: ArtShape): { h: number; spans: [number, number][] } {
  const [a0, a1] = artSpan(f, it.x, it.y, sh.w);
  const aw = a1 - a0;
  const prof = sh.prof ?? [[0, 1]];
  return {
    h: (aw * sh.ratio) / prof.length,
    spans: prof.map(([l, r]) => (it.flip ? [a0 + (1 - r) * aw, a0 + (1 - l) * aw] : [a0 + l * aw, a0 + r * aw])),
  };
}

/** 두 그림이 가로로 겹치는 너비 (방 너비 비율, 같은 바닥선에서 같은 높이의 띠끼리) */
function bandOverlap(a: { h: number; spans: [number, number][] }, b: { h: number; spans: [number, number][] }): number {
  let best = -1;
  a.spans.forEach(([al, ar], i) => {
    if (ar <= al) return;
    b.spans.forEach(([bl, br], j) => {
      if (br <= bl) return;
      // 높이가 겹치는 띠끼리만
      if (Math.min((i + 1) * a.h, (j + 1) * b.h) <= Math.max(i * a.h, j * b.h)) return;
      best = Math.max(best, Math.min(ar, br) - Math.max(al, bl));
    });
  });
  return best;
}

/**
 * 그림이 옆 가구와 겹치는 가구 id → 겹친 가구들 (같은 줄 — 바닥은 바닥끼리 · 벽은 벽끼리, 줄이 하나라도 같은 것).
 * 앞뒤 줄이 다른 가구는 원근상 앞 가구가 뒤 가구를 가리는 것이 자연스러워 보지 않는다. 러그는 바닥에 깔려 겹쳐도 된다.
 * 같은 줄 가구는 바닥선이 같아 그림 윤곽을 높이마다 맞대 본다 (흔들의자 다리 옆 빈 곳에 작은 가구가 들어가도 된다).
 */
export function artClashes(items: PlacedLike[], fOf: (id: string) => Furniture | undefined, shapeOf: (id: string) => ArtShape, tol = ART_TOL): Map<string, string[]> {
  const out = new Map<string, string[]>();
  const list = items
    .map((it) => ({ it, f: fOf(it.id) }))
    .filter((e): e is { it: PlacedLike; f: Furniture } => !!e.f && e.f.use !== 'rug')
    .map((e) => ({ ...e, b: artBands(e.f, e.it, shapeOf(e.it.id)) }));
  for (let i = 0; i < list.length; i++)
    for (let j = i + 1; j < list.length; j++) {
      const a = list[i];
      const b = list[j];
      if (a.f.kind !== b.f.kind) continue;
      if (a.it.y + a.f.h <= b.it.y || b.it.y + b.f.h <= a.it.y) continue;
      if (bandOverlap(a.b, b.b) > tol) {
        out.set(a.it.id, [...(out.get(a.it.id) ?? []), b.it.id]);
        out.set(b.it.id, [...(out.get(b.it.id) ?? []), a.it.id]);
      }
    }
  return out;
}

/**
 * 바닥 가구가 바닥에서 차지하는 자리 (길 찾기의 막힌 네모, 바닥 좌표) — 러그 · 벽 가구는 없음.
 * 가로: 그림 너비의 70% (그림 양옆 투명한 곳 · 둥근 가장자리는 빼고), 세로: 발 자리(그림 아래 끝)에서 칸 깊이의 80% 뒤까지.
 * (너무 넓게 잡으면 가구가 많은 방이 앞뒤로 막혀 고양이가 갇힌다). 발 가운데에 맞춘 네모라 좌우로 뒤집어도 같다.
 */
export function footRect(f: Furniture, at: Spot2, w: number): Rect | null {
  if (f.kind !== 'floor' || f.use === 'rug') return null;
  const half = ((w * persp(at.y)) / FLOOR_W / 2) * 0.7;
  return { x0: at.x - half, x1: at.x + half, y0: at.y - (f.h / CONST.grid_rows) * 0.8, y1: at.y + 0.01 };
}

// ---------- 좌우 뒤집기 ----------

/** 그림 속 가로 자리(그림 너비 비율 0 ~ 1)를 뒤집힌 가구면 거울로 */
export const mirrorFrac = (flip: boolean | undefined, f: number) => (flip ? 1 - f : f);
/** 바닥 위 옆으로 비킨 거리(가구 발 자리 기준)를 뒤집힌 가구면 반대로 */
export const mirrorDx = (flip: boolean | undefined, dx: number) => (flip ? -dx : dx);
/**
 * 가구 옆에 서는 쪽: 1 = 가구 왼쪽에 서서 오른쪽(가구)을 본다, -1 = 오른쪽에 서서 왼쪽을 본다.
 * pref 는 뒤집지 않은 그림에서 고양이가 서는 쪽 — 뒤집혔으면 반대. 그 자리가 방 밖(lo ~ hi 밖)이면 다른 쪽.
 */
export function sideOf(at: number, gap: number, pref: 1 | -1, flip: boolean | undefined, lo = 0.05, hi = 0.95): 1 | -1 {
  const s = (flip ? -pref : pref) as 1 | -1;
  const x = at - gap * s;
  return x < lo || x > hi ? (-s as 1 | -1) : s;
}

// ---------- 닿기 검사 ----------

export interface ReachInput {
  /** 막힌 네모: 가구 발자리 + (거실) 그릇 줄 · 화장실 */
  blocked: Rect[];
  /** 가구마다 발자리 (러그 · 벽 · 장식 가구는 빼고) — 이 네모 둘레 빈 칸에 닿아야 쓸 수 있다 */
  furn: { id: string; foot: Rect }[];
  /** 거실: 밥 자리(그릇 줄들) · 화장실 — 닿지 않으면 저장을 막는다 */
  care?: { bowls: Rect[]; litter: Rect };
  /** 꼭 닿아야 하는 곳 (문 앞 · 다락방에 올라오는 자리) — 닿지 않으면 경고 */
  anchors?: Spot2[];
  /** 이만큼(격자 칸 수) 이상인 따로 떨어진 빈 바닥만 '못 가는 곳' 으로 (작은 틈은 빼고) */
  minPocket?: number;
}
export interface ReachResult {
  grid: FloorGrid;
  /** 밥 자리에 못 간다 */
  bowls: boolean;
  /** 화장실에 못 간다 */
  litter: boolean;
  /** 문 앞 · 올라오는 자리에 못 간다 */
  anchor: boolean;
  /** 쓰는 자리에 닿지 않는 가구 */
  furn: string[];
  /** 고양이가 들어갈 수 없는 빈 바닥 (격자 칸 번호 묶음) */
  pockets: number[][];
}
/** 꼭 닿아야 하는 곳(문 앞 등)은 이만큼(바닥 좌표) 둘레 안에 닿으면 된다 */
export const ANCHOR_R = 0.15;
/** 고양이 몸(가로 ≈ 바닥 0.1 · 세로 ≈ 0.08)이 들어갈 만한 빈 바닥 칸 수 (40 × 26 격자) */
export const MIN_POCKET = 8;

/**
 * 가구 배치에서 고양이가 갈 수 있는 곳을 본다. 길 찾기와 같은 격자(FloorGrid, 막힌 칸은 가구 발자리)에서
 * 빈 칸을 이웃끼리 묶어, 밥 자리(거실) — 없으면 가장 넓은 묶음 — 을 '고양이가 다니는 바닥' 으로 본다.
 */
export function checkReach(o: ReachInput): ReachResult {
  const care = o.care;
  const g = new FloorGrid([...o.blocked, ...(care ? [...care.bowls, care.litter] : [])]);
  const C = g.cols;
  const N = g.blocked.length;
  const comp = new Int32Array(N).fill(-1);
  const sizes: number[] = [];
  for (let s = 0; s < N; s++) {
    if (g.blocked[s] || comp[s] >= 0) continue;
    const id = sizes.length;
    let n = 0;
    const stack = [s];
    comp[s] = id;
    while (stack.length) {
      const c = stack.pop()!;
      n++;
      const i = c % C;
      const j = Math.floor(c / C);
      for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const ni = i + di;
        const nj = j + dj;
        if (ni < 0 || nj < 0 || ni >= C || nj >= g.rows) continue;
        const k = nj * C + ni;
        if (g.blocked[k] || comp[k] >= 0) continue;
        comp[k] = id;
        stack.push(k);
      }
    }
    sizes.push(n);
  }
  /** 네모 둘레(한 칸 바깥까지) 빈 칸이 속한 묶음들 */
  const around = (r: Rect): Set<number> => {
    const ux = 1 / g.cols;
    const uy = g.ymax / g.rows;
    const out = new Set<number>();
    for (let j = 0; j < g.rows; j++) {
      const cy = g.cy(j);
      if (cy < r.y0 - uy || cy > r.y1 + uy) continue;
      for (let i = 0; i < C; i++) {
        const cx = g.cx(i);
        if (cx < r.x0 - ux || cx > r.x1 + ux) continue;
        const k = j * C + i;
        if (!g.blocked[k]) out.add(comp[k]);
      }
    }
    return out;
  };
  /** 그 자리 둘레(ANCHOR_R) — 문 앞에 캣타워를 두는 것처럼 바로 그 칸을 가구가 덮어도 옆까지 가면 된다 */
  const near = (p: Spot2): Set<number> => around({ x0: p.x - ANCHOR_R, x1: p.x + ANCHOR_R, y0: p.y - ANCHOR_R, y1: p.y + ANCHOR_R });
  // 고양이가 다니는 바닥: 거실은 밥 자리 둘레의 가장 넓은 묶음, 다락방은 가장 넓은 묶음
  let main = -1;
  const best = (ids: Iterable<number>) => {
    for (const id of ids) if (main < 0 || sizes[id] > sizes[main]) main = id;
  };
  if (care) best(new Set(care.bowls.flatMap((r) => [...around(r)])));
  const bowls = !!care && main < 0;
  if (main < 0) best(sizes.keys());
  const reach = (r: Rect) => main >= 0 && around(r).has(main);
  return {
    grid: g,
    bowls,
    litter: !!care && !reach(care.litter),
    anchor: (o.anchors ?? []).some((p) => !(main >= 0 && near(p).has(main))),
    furn: o.furn.filter((x) => !reach(x.foot)).map((x) => x.id),
    pockets: sizes
      .map((n, id) => ({ n, id }))
      .filter((e) => e.id !== main && e.n >= (o.minPocket ?? MIN_POCKET))
      .map((e) => {
        const cells: number[] = [];
        for (let k = 0; k < N; k++) if (comp[k] === e.id) cells.push(k);
        return cells;
      }),
  };
}
