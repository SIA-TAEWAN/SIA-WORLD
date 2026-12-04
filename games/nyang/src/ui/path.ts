/**
 * 바닥 길 찾기 (화면만 — DOM 없이 테스트한다: tests/path.test.ts).
 * 바닥(x 0 ~ 1, y 0 ~ 1.04)을 잘게 나눈 격자에 가구 · 그릇 · 화장실 발자리(Rect)를 막힌 칸으로 두고 A* 로 길을 찾은 뒤,
 * 서로 보이는 점끼리 이어(줄 당기기) 꺾이는 점(경유점)만 남긴다. 고양이끼리는 막힘이 아니다.
 * - 막힌 칸 안에서 출발하면(잠자리 · 상자에서 일어날 때) 그 가구 밖으로는 나갈 수 있다 (막힌 칸 → 막힌 칸 · 빈 칸은 되고, 빈 칸 → 막힌 칸은 안 된다).
 * - 목적지가 막힌 칸이면(가구를 쓰러 갈 때) 닿는 칸 중 목적지에 가장 가까운 칸(같으면 앞쪽)까지 가고, enter 면 마지막에 목적지로 한 걸음.
 * - 목적지에 닿을 수 없으면(빈 칸인데 가구에 갇힘) 가장 가까운 닿는 칸에서 멈춘다.
 */
import type { Spot2 } from './cat';

/** 바닥 위 막힌 네모 (바닥 좌표) */
export interface Rect {
  x0: number;
  x1: number;
  y0: number;
  y1: number;
}

export const GRID = { cols: 40, rows: 26, ymax: 1.04 };

export class FloorGrid {
  readonly cols: number;
  readonly rows: number;
  readonly ymax: number;
  readonly blocked: Uint8Array;
  /** 지나갈 수는 있지만 되도록 피하는 칸의 걸음 값 배율 (밥 자리 앞 등) */
  readonly weight: Float32Array;
  constructor(rects: Rect[], o: { cols?: number; rows?: number; ymax?: number; soft?: { rect: Rect; cost: number }[] } = {}) {
    this.cols = o.cols ?? GRID.cols;
    this.rows = o.rows ?? GRID.rows;
    this.ymax = o.ymax ?? GRID.ymax;
    this.blocked = new Uint8Array(this.cols * this.rows);
    this.weight = new Float32Array(this.cols * this.rows).fill(1);
    // 칸 가운데가 네모 안이면 그 칸
    const each = (r: Rect, fn: (c: number) => void) => {
      for (let j = 0; j < this.rows; j++) {
        const cy = this.cy(j);
        if (cy < r.y0 || cy > r.y1) continue;
        for (let i = 0; i < this.cols; i++) {
          const cx = this.cx(i);
          if (cx >= r.x0 && cx <= r.x1) fn(j * this.cols + i);
        }
      }
    };
    for (const r of rects) each(r, (c) => (this.blocked[c] = 1));
    for (const sf of o.soft ?? []) each(sf.rect, (c) => (this.weight[c] = Math.max(this.weight[c], sf.cost)));
  }
  cx(i: number) {
    return (i + 0.5) / this.cols;
  }
  cy(j: number) {
    return ((j + 0.5) / this.rows) * this.ymax;
  }
  cellOf(p: Spot2): number {
    const i = Math.max(0, Math.min(this.cols - 1, Math.floor(p.x * this.cols)));
    const j = Math.max(0, Math.min(this.rows - 1, Math.floor((p.y / this.ymax) * this.rows)));
    return j * this.cols + i;
  }
  center(c: number): Spot2 {
    return { x: this.cx(c % this.cols), y: this.cy(Math.floor(c / this.cols)) };
  }
  isBlocked(p: Spot2): boolean {
    return this.blocked[this.cellOf(p)] === 1;
  }
  /** a → b 가 지나는 칸 (격자 걷기 — 모서리를 정확히 지나면 양옆 칸 모두) */
  cellsOn(a: Spot2, b: Spot2, fn: (c: number) => boolean | void) {
    const ax = a.x * this.cols;
    const ay = (a.y / this.ymax) * this.rows;
    const bx = b.x * this.cols;
    const by = (b.y / this.ymax) * this.rows;
    const clampI = (v: number, n: number) => Math.max(0, Math.min(n - 1, v));
    let i = clampI(Math.floor(ax), this.cols);
    let j = clampI(Math.floor(ay), this.rows);
    const bi = clampI(Math.floor(bx), this.cols);
    const bj = clampI(Math.floor(by), this.rows);
    const dx = bx - ax;
    const dy = by - ay;
    const si = Math.sign(dx);
    const sj = Math.sign(dy);
    const tdx = si ? Math.abs(1 / dx) : Infinity;
    const tdy = sj ? Math.abs(1 / dy) : Infinity;
    let tx = si > 0 ? (Math.floor(ax) + 1 - ax) * tdx : si < 0 ? (ax - Math.floor(ax)) * tdx : Infinity;
    let ty = sj > 0 ? (Math.floor(ay) + 1 - ay) * tdy : sj < 0 ? (ay - Math.floor(ay)) * tdy : Infinity;
    if (fn(j * this.cols + i) === false) return;
    for (let n = 0; n < this.cols + this.rows + 4 && (i !== bi || j !== bj); n++) {
      if (Math.abs(tx - ty) < 1e-9) {
        // 모서리: 양옆 칸도 본다
        if (fn(j * this.cols + clampI(i + si, this.cols)) === false) return;
        if (fn(clampI(j + sj, this.rows) * this.cols + i) === false) return;
        i = clampI(i + si, this.cols);
        j = clampI(j + sj, this.rows);
        tx += tdx;
        ty += tdy;
      } else if (tx < ty) {
        i = clampI(i + si, this.cols);
        tx += tdx;
      } else {
        j = clampI(j + sj, this.rows);
        ty += tdy;
      }
      if (fn(j * this.cols + i) === false) return;
    }
  }
  /** a → b 사이에 막힌 칸이 없는지 */
  clear(a: Spot2, b: Spot2): boolean {
    let ok = true;
    this.cellsOn(a, b, (c) => {
      if (this.blocked[c]) return (ok = false);
    });
    return ok;
  }
}

/** 작은 이진 힙 (값이 작은 칸부터) */
class Heap {
  private items: number[] = [];
  private keys: number[] = [];
  get size() {
    return this.items.length;
  }
  push(item: number, key: number) {
    const it = this.items;
    const ks = this.keys;
    let i = it.length;
    it.push(item);
    ks.push(key);
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (ks[p] <= key) break;
      it[i] = it[p];
      ks[i] = ks[p];
      i = p;
    }
    it[i] = item;
    ks[i] = key;
  }
  pop(): number {
    const it = this.items;
    const ks = this.keys;
    const top = it[0];
    const lastI = it.pop()!;
    const lastK = ks.pop()!;
    const n = it.length;
    if (n) {
      let i = 0;
      for (;;) {
        const l = 2 * i + 1;
        if (l >= n) break;
        const r = l + 1;
        const m = r < n && ks[r] < ks[l] ? r : l;
        if (ks[m] >= lastK) break;
        it[i] = it[m];
        ks[i] = ks[m];
        i = m;
      }
      it[i] = lastI;
      ks[i] = lastK;
    }
    return top;
  }
}

/** 화면에서 거리 재기: 바닥은 가로가 세로보다 넓게 보인다 (세로 1 ≈ 가로 0.6) */
const DY = 0.6;
const dist = (a: Spot2, b: Spot2) => Math.hypot(a.x - b.x, (a.y - b.y) * DY);

/**
 * from → to 경유점 (from 은 빼고, 마지막이 도착점). 빈 배열이면 이미 거기 있다.
 * enter: 목적지가 막힌 칸이면 마지막에 목적지로 들어간다 (가구 쓰기 · 잠자리 · 밥 먹기). false 면 그 앞 칸에서 멈춘다.
 */
export function findPath(g: FloorGrid, from: Spot2, to: Spot2, enter = true): Spot2[] {
  // 좌표가 수가 아니면(0 크기 방의 0/0 등) 길을 찾지 않는다 — 칸 번호가 NaN 이면 아래 되짚기가 끝나지 않았다
  if (![from.x, from.y, to.x, to.y].every(Number.isFinite)) return Number.isFinite(to.x) && Number.isFinite(to.y) ? [to] : [];
  const start = g.cellOf(from);
  const goal = g.cellOf(to);
  // 바로 보이면 그대로 (출발이 가구 안이면 막힌 칸 → 빈 칸은 되므로, 목적지 쪽이 비어 있고 가는 길이 출발 가구 밖에서 막히지 않으면)
  if (!g.blocked[goal] && straight(g, from, to) && softFree(g, from, to)) return [to];
  // 가구 쪽으로 곧장 들어가는 길이면 (가구에 닿기 전까지 막힌 칸이 없으면) 그대로
  if (g.blocked[goal] && enter && !g.blocked[start] && from.y >= to.y && straight(g, to, from)) return [to];
  const C = g.cols;
  const N = g.blocked.length;
  const cost = new Float64Array(N).fill(Infinity);
  const prev = new Int32Array(N).fill(-1);
  const done = new Uint8Array(N);
  const open = new Heap();
  open.push(start, 0);
  cost[start] = 0;
  const ux = 1 / g.cols;
  const uy = (g.ymax / g.rows) * DY;
  const h = (c: number) => Math.hypot(((c % C) - (goal % C)) * ux, (Math.floor(c / C) - Math.floor(goal / C)) * uy);
  // 목적지가 막혔거나 닿지 않으면 닿은 칸 중 목적지에 가장 가까운 칸 (같으면 앞쪽 = y 가 큰 쪽)
  let best = start;
  let bestD = Infinity;
  const consider = (c: number) => {
    if (g.blocked[c]) return;
    const p = g.center(c);
    // 가구(막힌 목적지)는 앞쪽(y 가 큰 쪽)에서 다가간다
    const d = dist(p, to) - p.y * 1e-3 + (g.blocked[goal] && p.y < to.y ? 0.25 : 0);
    if (d < bestD) (bestD = d), (best = c);
  };
  consider(start);
  while (open.size) {
    // 놀이(레이저 쫓기)에서는 목적지가 바뀔 때마다 부르므로 힙으로 (40 × 26 칸)
    const c = open.pop();
    if (done[c]) continue;
    done[c] = 1;
    consider(c);
    if (c === goal) break;
    const ci = c % C;
    const cj = Math.floor(c / C);
    for (let dj = -1; dj <= 1; dj++)
      for (let di = -1; di <= 1; di++) {
        if (!di && !dj) continue;
        const ni = ci + di;
        const nj = cj + dj;
        if (ni < 0 || nj < 0 || ni >= C || nj >= g.rows) continue;
        const n = nj * C + ni;
        if (done[n]) continue;
        // 빈 칸에서 막힌 칸으로는 못 간다 (막힌 칸에서 시작했으면 밖으로는 나간다) · 대각선은 모서리를 깎지 않게
        if (g.blocked[n] && !g.blocked[c]) continue;
        if (di && dj && !g.blocked[c] && (g.blocked[cj * C + ni] || g.blocked[nj * C + ci])) continue;
        const nc = cost[c] + Math.hypot(di * ux, dj * uy) * g.weight[n];
        if (nc < cost[n]) {
          cost[n] = nc;
          prev[n] = c;
          open.push(n, nc + h(n));
        }
      }
  }
  const end = done[goal] && !g.blocked[goal] ? goal : best;
  const cells: number[] = [];
  for (let c = end; c !== -1 && c !== undefined && cells.length <= prev.length; c = prev[c]) cells.push(c);
  cells.reverse();
  // 칸 가운데 점들 → 줄 당기기 (출발 가구 안의 칸은 가구 밖 첫 칸까지 곧장)
  let k0 = cells.findIndex((c) => !g.blocked[c]);
  if (k0 < 0) k0 = cells.length - 1;
  const pts: Spot2[] = cells.slice(k0).map((c) => g.center(c));
  const last: Spot2 = end === goal ? to : pts[pts.length - 1];
  if (end === goal) pts[pts.length - 1] = to;
  const out: Spot2[] = [];
  let cur = from;
  let i = -1;
  if (k0 > 0) {
    // 가구 밖 첫 칸 (거기서부터 다시 당긴다)
    out.push(pts[0]);
    cur = pts[0];
    i = 0;
  }
  while (i < pts.length - 1) {
    let j = pts.length - 1;
    while (j > i + 1 && !(g.clear(cur, pts[j]) && softFree(g, cur, pts[j]))) j--;
    if (j <= i) break;
    out.push(pts[j]);
    cur = pts[j];
    i = j;
  }
  if (!out.length || dist(out[out.length - 1], last) > 1e-9) out.push(last);
  if (end !== goal && g.blocked[goal] && enter && dist(last, to) > 1e-9) out.push(to);
  return out;
}

/** from 이 가구 안이면 가구 밖으로 나가는 부분은 봐주고, 그 뒤로 막힌 칸이 없는지 */
function straight(g: FloorGrid, a: Spot2, b: Spot2): boolean {
  if (!g.isBlocked(a)) return g.clear(a, b);
  let out = false;
  let ok = true;
  g.cellsOn(a, b, (c) => {
    if (!g.blocked[c]) out = true;
    else if (out) return (ok = false);
  });
  return ok;
}

/** 곧장 가는 길이 피하는 칸(weight > 1)을 새로 지나지 않는지 (출발 · 도착이 그 안이면 봐준다) */
function softFree(g: FloorGrid, a: Spot2, b: Spot2): boolean {
  const wa = g.weight[g.cellOf(a)];
  const wb = g.weight[g.cellOf(b)];
  let ok = true;
  g.cellsOn(a, b, (c) => {
    const w = g.weight[c];
    if (w > 1 && w !== wa && w !== wb) return (ok = false);
  });
  return ok;
}

/** 길이 (바닥 좌표, 화면 비율) — 시험용 */
export const pathLength = (from: Spot2, pts: Spot2[]) => pts.reduce((s, p, i) => s + dist(i ? pts[i - 1] : from, p), 0);
