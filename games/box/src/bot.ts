/**
 * 시아상자 풀이기 (판 만들기 · 판 검사 · 자동 플레이 &solve=1 겸용).
 *
 * 상자 위치 기준 A* 탐색. 한 마디 = 상자 한 번 밀기 (그 사이 정령은 상자를 건드리지 않고 걸어간다).
 *  - 'push' (최소 밀기): 비용 = 밀기 1. 정령 자리는 '닿을 수 있는 칸 가운데 가장 작은 번호'로 맞춰 같은 상태를 한 번만 본다.
 *  - 'step' (최소 걸음): 비용 = 걸어간 칸 수 + 1. 정령 자리는 민 뒤의 칸 그대로 (걸음 수가 달라지므로).
 *    밀기 사이 걸음은 늘 가장 짧은 길이므로 이것이 정확한 최소 걸음이다 (최소 밀기 해답과는 다른 해답일 수 있다).
 * 어림값 h = 상자와 목적지를 하나씩 짝지을 때 '당겨서 닿는' 거리 합의 최솟값 (밀기 · 걸음 모두 넘지 않으므로 답이 최소임이 지켜진다;
 *   짝을 못 지으면 그 상태는 막힌 것).
 * 막다른 상태 잘라 내기: 죽은 칸(어느 목적지로도 못 가는 칸)으로 밀기, 얼어붙은 상자(가로 · 세로 모두 못 움직이는 상자 무리에 목적지 밖 상자가 있음).
 */
import { DIR_KEYS, FLOOR, deadSquares, isSolved, type BoxState, type Dir } from './rules.ts';

export type SolveMode = 'push' | 'step';

export interface Solution {
  /** 'udlr' 소문자 걸음 */
  path: string;
  steps: number;
  pushes: number;
  /** 펼쳐 본 상태 수 (판의 갈림길 · 어려움 어림) */
  nodes: number;
}

interface Ctx {
  w: number;
  n: number;
  floor: Uint8Array;
  goal: Uint8Array;
  dead: Uint8Array;
  goals: number[];
  /** 목적지마다, 칸 → 그 목적지까지 당겨서 닿는 밀기 수 (못 가면 INF) */
  gd: Uint16Array[];
  delta: number[];
}
const INF = 0xffff;

function prepare(st: BoxState): Ctx {
  const b = st.board, n = b.w * b.h, w = b.w;
  const floor = new Uint8Array(n), goal = new Uint8Array(n), dead = new Uint8Array(n);
  const ds = deadSquares(b);
  for (let i = 0; i < n; i++) { floor[i] = b.cell[i] === FLOOR ? 1 : 0; goal[i] = b.goal[i] ? 1 : 0; dead[i] = ds[i] ? 1 : 0; }
  const gd = b.goals.map(g => {
    const d = new Uint16Array(n).fill(INF);
    d[g] = 0;
    const q = [g];
    for (let h = 0; h < q.length; h++) {
      const c = q[h];
      for (const k of [-w, w, -1, 1]) {
        const to = c + k, back = c + 2 * k;
        if (floor[to] && floor[back] && d[to] === INF) { d[to] = d[c] + 1; q.push(to); }
      }
    }
    return d;
  });
  return { w, n, floor, goal, dead, goals: b.goals.slice(), gd, delta: DIR_KEYS.map(d => (d === 'u' ? -w : d === 'd' ? w : d === 'l' ? -1 : 1)) };
}

/** 상자 ↔ 목적지 짝짓기 최소 거리 합 (부분집합 DP, 상자 ≤ 10 개). 짝을 못 지으면 INF */
function matchCost(c: Ctx, boxes: ArrayLike<number>, dp: Uint32Array): number {
  const nb = boxes.length, full = (1 << nb) - 1;
  dp.fill(0xffffffff, 0, full + 1);
  dp[0] = 0;
  for (let mask = 0; mask < full; mask++) {
    const cur = dp[mask];
    if (cur === 0xffffffff) continue;
    // 다음에 짝지을 상자 = 지금까지 짝지은 수
    let k = 0;
    for (let m = mask; m; m &= m - 1) k++;
    const b = boxes[k];
    for (let g = 0; g < nb; g++) {
      if (mask & (1 << g)) continue;
      const d = c.gd[g][b];
      if (d === INF) continue;
      const nm = mask | (1 << g);
      if (cur + d < dp[nm]) dp[nm] = cur + d;
    }
  }
  return dp[full] === 0xffffffff ? INF : dp[full];
}

/** 작은 이진 힙 (f 작은 순, 같으면 g 큰 순) */
class Heap {
  private f: number[] = [];
  private g: number[] = [];
  private id: number[] = [];
  get size() { return this.id.length; }
  private less(a: number, b: number) { return this.f[a] < this.f[b] || (this.f[a] === this.f[b] && this.g[a] > this.g[b]); }
  private swap(a: number, b: number) {
    const f = this.f, g = this.g, id = this.id;
    let t = f[a]; f[a] = f[b]; f[b] = t;
    t = g[a]; g[a] = g[b]; g[b] = t;
    t = id[a]; id[a] = id[b]; id[b] = t;
  }
  push(f: number, g: number, id: number) {
    this.f.push(f); this.g.push(g); this.id.push(id);
    let i = this.id.length - 1;
    while (i > 0) { const p = (i - 1) >> 1; if (!this.less(i, p)) break; this.swap(i, p); i = p; }
  }
  pop(): number {
    const top = this.id[0], last = this.id.length - 1;
    this.swap(0, last); this.f.pop(); this.g.pop(); this.id.pop();
    let i = 0;
    for (;;) {
      const l = i * 2 + 1, r = l + 1; let m = i;
      if (l < this.id.length && this.less(l, m)) m = l;
      if (r < this.id.length && this.less(r, m)) m = r;
      if (m === i) break;
      this.swap(i, m); i = m;
    }
    return top;
  }
}

/** 정령이 상자를 건드리지 않고 닿는 칸: dist[칸] = 걸음 수 (-1 = 못 감). 닿는 칸 가운데 가장 작은 번호를 돌려준다 */
function reach(c: Ctx, occ: Uint8Array, from: number, dist: Int16Array, queue: Int16Array): number {
  dist.fill(-1);
  dist[from] = 0; queue[0] = from;
  let head = 0, tail = 1, min = from;
  const d0 = c.delta[0], d1 = c.delta[1], d2 = c.delta[2], d3 = c.delta[3];
  while (head < tail) {
    const i = queue[head++], nd = dist[i] + 1;
    let j = i + d0; if (c.floor[j] && !occ[j] && dist[j] < 0) { dist[j] = nd; queue[tail++] = j; if (j < min) min = j; }
    j = i + d1; if (c.floor[j] && !occ[j] && dist[j] < 0) { dist[j] = nd; queue[tail++] = j; if (j < min) min = j; }
    j = i + d2; if (c.floor[j] && !occ[j] && dist[j] < 0) { dist[j] = nd; queue[tail++] = j; if (j < min) min = j; }
    j = i + d3; if (c.floor[j] && !occ[j] && dist[j] < 0) { dist[j] = nd; queue[tail++] = j; if (j < min) min = j; }
  }
  return min;
}

/** 닿는 칸 가운데 가장 작은 번호만 (거리 없이, 표시 배열 재사용) */
function minReach(c: Ctx, occ: Uint8Array, from: number, mark: Uint32Array, stamp: number, queue: Int16Array): number {
  mark[from] = stamp; queue[0] = from;
  let head = 0, tail = 1, min = from;
  while (head < tail) {
    const i = queue[head++];
    for (let k = 0; k < 4; k++) {
      const j = i + c.delta[k];
      if (c.floor[j] && !occ[j] && mark[j] !== stamp) { mark[j] = stamp; queue[tail++] = j; if (j < min) min = j; }
    }
  }
  return min;
}

/**
 * 얼어붙음: t 의 상자가 가로로도 세로로도 못 움직이고(벽 · 양쪽 죽은 칸 · 얼어붙은 이웃 상자), 그렇게 묶인 상자 가운데
 * 목적지 밖 상자가 있으면 막힌 상태. (검사 중인 상자는 벽으로 본다)
 */
function freezeDeadlock(c: Ctx, occ: Uint8Array, t: number): boolean {
  const held = new Set<number>();
  const chain: number[] = [];
  const wallish = (x: number) => !c.floor[x] || held.has(x);
  const axis = (b: number, d: number): boolean => {
    const a = b - d, z = b + d;
    if (wallish(a) || wallish(z)) return true;
    if (c.dead[a] && c.dead[z]) return true;
    if (occ[a] && frozen(a)) return true;
    if (occ[z] && frozen(z)) return true;
    return false;
  };
  const frozen = (b: number): boolean => {
    held.add(b);
    const r = axis(b, 1) && axis(b, c.w);
    held.delete(b);
    if (r) chain.push(b);
    return r;
  };
  if (!frozen(t)) return false;
  return chain.some(b => !c.goal[b]);
}

const keyOf = (boxes: ArrayLike<number>, p: number) => String.fromCharCode(...Array.from(boxes), p);

/**
 * 지금 상태부터 푼다. 못 풀면(막힌 판 · 펼친 상태 수 maxNodes 초과 · 비용 bound 초과) null.
 * mode 'push' = 최소 밀기 해답, 'step' = 최소 걸음 해답. bound = 이보다 비싼 해답은 찾지 않음 (알고 있는 해답의 비용)
 */
export function solve(st: BoxState, mode: SolveMode = 'step', maxNodes = 2_000_000, bound = Infinity): Solution | null {
  if (isSolved(st.board, st.boxes)) return { path: '', steps: 0, pushes: 0, nodes: 0 };
  const c = prepare(st);
  const nb = st.boxes.length;
  if (nb > 10) throw new Error('too many boxes');
  if (st.boxes.some(b => c.dead[b])) return null;
  const occ = new Uint8Array(c.n), dist = new Int16Array(c.n), queue = new Int16Array(c.n), mark = new Uint32Array(c.n);
  const dp = new Uint32Array(1 << nb);
  let stamp = 0;

  const keys: string[] = [], gs: number[] = [], parent: number[] = [], pFrom: number[] = [], pDir: number[] = [];
  const best = new Map<string, number>();
  const closed = new Set<string>();
  const heap = new Heap();
  /** 'step' 일 때 걸음 어림: 목적지 밖 상자 옆까지 가는 맨해튼 거리 최솟값 (넘지 않음) */
  const walkH = (bx: ArrayLike<number>, p: number) => {
    if (mode !== 'step') return 0;
    const pr = Math.floor(p / c.w), pc = p % c.w;
    let m = INF;
    for (let i = 0; i < bx.length; i++) {
      const b = bx[i];
      if (c.goal[b]) continue;
      const d = Math.abs(Math.floor(b / c.w) - pr) + Math.abs((b % c.w) - pc) - 1;
      if (d < m) m = d;
    }
    return m === INF ? 0 : m;
  };
  const add = (key: string, g: number, par: number, from: number, dir: number, h: number) => {
    const id = keys.length;
    keys.push(key); gs.push(g); parent.push(par); pFrom.push(from); pDir.push(dir);
    best.set(key, g);
    heap.push(g + h, g, id);
  };
  const boxes0 = st.boxes.slice().sort((a, b) => a - b);
  const m0 = matchCost(c, boxes0, dp);
  if (m0 === INF) return null;
  const h0 = m0 + walkH(boxes0, st.player);
  if (h0 > bound) return null;
  let p0 = st.player;
  if (mode === 'push') { for (const b of boxes0) occ[b] = 1; p0 = minReach(c, occ, p0, mark, ++stamp, queue); occ.fill(0); }
  add(keyOf(boxes0, p0), 0, -1, -1, -1, h0);
  const boxes = new Array<number>(nb);
  let expanded = 0;

  while (heap.size) {
    const id = heap.pop();
    const key = keys[id], g = gs[id];
    // 'step' 의 어림값은 걸음 어림을 더해 일관되지 않을 수 있다 → 닫지 않고 더 싼 길이 나오면 다시 연다 (best 로만 거른다)
    if (best.get(key)! < g || closed.has(key)) continue;
    if (mode === 'push') closed.add(key);
    for (let i = 0; i < nb; i++) boxes[i] = key.charCodeAt(i);
    const player = key.charCodeAt(nb);
    let solved = true;
    for (let i = 0; i < nb; i++) if (!c.goal[boxes[i]]) { solved = false; break; }
    if (solved) return rebuild(st, id, parent, pFrom, pDir, expanded);
    if (++expanded > maxNodes) return null;
    for (const b of boxes) occ[b] = 1;
    reach(c, occ, player, dist, queue);
    for (let bi = 0; bi < nb; bi++) {
      const b = boxes[bi];
      for (let di = 0; di < 4; di++) {
        const d = c.delta[di], pp = b - d, t = b + d;
        if (dist[pp] < 0 || !c.floor[t] || occ[t] || c.dead[t]) continue;
        const ng = g + (mode === 'push' ? 1 : dist[pp] + 1);
        if (ng >= bound + 1) continue;
        occ[b] = 0; occ[t] = 1;
        const stuck = freezeDeadlock(c, occ, t);
        let np = b;
        if (!stuck && mode === 'push') np = minReach(c, occ, b, mark, ++stamp, queue);
        occ[t] = 0; occ[b] = 1;
        if (stuck) continue;
        const nbx = boxes.slice(); nbx[bi] = t; nbx.sort((x, y) => x - y);
        const nk = keyOf(nbx, np);
        if (closed.has(nk)) continue;
        const old = best.get(nk);
        if (old !== undefined && old <= ng) continue;
        const m = matchCost(c, nbx, dp);
        if (m === INF) continue;
        const h = m + walkH(nbx, np);
        if (ng + h > bound) continue;
        add(nk, ng, id, b, di, h);
      }
    }
    for (const b of boxes) occ[b] = 0;
  }
  return null;
}

/** 밀기 목록을 따라가며 그 사이 걸음(가장 짧은 길)을 채워 전체 걸음 문자열을 만든다 */
function rebuild(st: BoxState, id: number, parent: number[], pFrom: number[], pDir: number[], nodes: number): Solution {
  const pushes: [number, number][] = [];
  for (let i = id; parent[i] >= 0; i = parent[i]) pushes.push([pFrom[i], pDir[i]]);
  pushes.reverse();
  const c = prepare(st);
  const occ = new Uint8Array(c.n);
  const boxes = st.boxes.slice();
  let player = st.player, path = '';
  for (const [b, di] of pushes) {
    for (const x of boxes) occ[x] = 1;
    path += walk(c, occ, player, b - c.delta[di]);
    for (const x of boxes) occ[x] = 0;
    path += DIR_KEYS[di];
    boxes[boxes.indexOf(b)] = b + c.delta[di];
    player = b;
  }
  return { path, steps: path.length, pushes: pushes.length, nodes };
}

/** from → to 가장 짧은 길 (상자를 건드리지 않고). 같은 거리면 u d l r 순서로 먼저 찾은 길 */
function walk(c: Ctx, occ: Uint8Array, from: number, to: number): string {
  if (from === to) return '';
  const prev = new Int16Array(c.n).fill(-1), pd = new Int8Array(c.n);
  const q = [from]; prev[from] = from;
  for (let h = 0; h < q.length; h++) {
    const i = q[h];
    if (i === to) break;
    for (let di = 0; di < 4; di++) {
      const j = i + c.delta[di];
      if (c.floor[j] && !occ[j] && prev[j] < 0) { prev[j] = i; pd[j] = di; q.push(j); }
    }
  }
  if (prev[to] < 0) throw new Error('unreachable');
  let s = '';
  for (let i = to; i !== from; i = prev[i]) s = DIR_KEYS[pd[i]] + s;
  return s;
}

export interface LevelStats {
  minPushes: number;
  minSteps: number;
  /** 최소 걸음 해답 */
  path: string;
  /** 최소 밀기 탐색에서 펼친 상태 수 (판의 갈림길 어림) */
  nodes: number;
}

/**
 * 판 하나의 최소 밀기 · 최소 걸음 (판 만들기 · npm run solve). 못 풀면(상태 수 초과 포함) null.
 * 최소 걸음 탐색은 최소 밀기 해답의 걸음 수를 상한으로 써서 그보다 비싼 갈래는 보지 않는다.
 */
export function levelStats(st: BoxState, maxNodes = 2_000_000, stepNodes = maxNodes): LevelStats | null {
  const p = solve(st, 'push', maxNodes);
  if (!p) return null;
  const s = solve(st, 'step', stepNodes, p.steps);
  if (!s) return null;
  return { minPushes: p.pushes, minSteps: s.steps, path: s.path, nodes: p.nodes };
}

/** 자동 플레이: 지금 상태에서 끝까지 가는 걸음 (못 풀면 null). 화면은 받아 두고 한 걸음씩 쓴다 */
export function autoPath(st: BoxState): string | null {
  const s = solve(st, 'step', 300_000) ?? solve(st, 'push', 300_000);
  return s ? s.path : null;
}

/** 자동 플레이: 다음 한 걸음 */
export function nextDir(st: BoxState): Dir | null {
  const p = autoPath(st);
  return p ? (p[0] as Dir) : null;
}
