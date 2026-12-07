/**
 * 시아상자 판 만들기 (PRD 14).  npm run levels -- <개수> [--dry]
 *
 * 1. 방 모양: 네모 몇 개를 겹쳐 파고, 안에 벽 조각을 조금 흩뿌린 뒤 가장 큰 한 덩어리만 남긴다.
 * 2. 상자를 목적지 위에 두고 '거꾸로 당겨' 흩어 놓는다 (당기기 = 밀기의 반대 → 늘 풀 수 있는 판).
 * 3. 풀이기(src/bot.ts)로 다시 풀어 최소 밀기 · 최소 걸음을 구하고, 장(10판)마다 정한 조건으로 고른다:
 *    최소 밀기 범위, 해답이 모든 상자를 움직임(상자 하나만 움직이면 끝나는 판 버림), 같은 벽 모양(돌리기 · 뒤집기 포함) 버림, 크기.
 * 4. 난이도 점수(최소 밀기 · 상자 수 · 풀이기가 펼친 상태 수 · 최소 걸음)로 장 안에서 쉬운 판부터 늘어놓는다.
 * 5. supabase/functions/_shared/box/levels.ts 맨 뒤에만 덧붙이고 config.ts 의 BOX_LEVELS 를 올린다. 이미 있는 판은 건드리지 않는다.
 *
 * 뒤쪽 장(상자 5~7개)은 후보 하나에 1초 가까이 걸린다: 장마다 따로 '--pool <장> <폴더>/ch<장>.json [개수] [시드]' 를 여러 프로세스로 함께 돌린 뒤
 *   'npm run levels -- <개수> --pools <폴더>' 로 고르면 빠르다 (ch<장>-b.json 처럼 한 장에 여러 파일도 된다. 후보가 모자라면 그 자리에서 더 만든다).
 * 난수는 이 스크립트 안의 시드 난수(지금 판 개수에서 시작)라서 같은 파일에서 돌리면 늘 같은 판이 나온다.
 * 판이 하나도 없으면 1 · 2판(직접 만든 안내 판)부터 넣는다.
 */
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { LEVELS, MAX_H, MAX_W, parseLevel, step, toRows, type Dir, type LevelDef } from '../src/rules.ts';
import { levelStats } from '../src/bot.ts';

const SHARED = fileURLToPath(new URL('../../../supabase/functions/_shared/box/', import.meta.url));
const LEVELS_FILE = SHARED + 'levels.ts';
const CONFIG_FILE = SHARED + 'config.ts';
const MARK = '  // ↑ 새 판은 이 줄 위에 덧붙는다 (npm run levels)';

/** 1 · 2판: 직접 만든 안내 판 (1판: 밀어서 넣기, 2판: 당길 수 없어요 — 오른쪽으로 밀면 벽에 붙어 못 꺼냄 → 되돌리기 · 돌아가서 밀기) */
export const TUTORIALS: string[][] = [
  ['#######', '#@ $ .#', '#######'],
  ['#######', '#     #', '#.@$  #', '#     #', '#######'],
];

/** 장(10판)마다 조건. 상자 수 · 방 크기(벽 포함) · 최소 밀기 범위 · 방 안 벽 조각 비율 */
export interface ChapterRule { boxes: [number, number]; w: [number, number]; h: [number, number]; pushes: [number, number]; walls: number }
export function chapterRule(ch: number): ChapterRule {
  // 30장(300판): 1장 상자 1~2개 작은 방 → 20장 상자 7개 → 30장 상자 8개. 방은 가로 10 · 세로 12 칸 안 (벽 포함)
  const T: ChapterRule[] = [
    { boxes: [1, 2], w: [5, 7], h: [5, 7], pushes: [3, 10], walls: 0.08 },
    { boxes: [2, 2], w: [6, 8], h: [6, 8], pushes: [6, 16], walls: 0.1 },
    { boxes: [2, 3], w: [6, 8], h: [6, 9], pushes: [9, 20], walls: 0.12 },
    { boxes: [3, 3], w: [7, 8], h: [7, 9], pushes: [12, 24], walls: 0.12 },
    { boxes: [3, 3], w: [7, 9], h: [7, 9], pushes: [15, 28], walls: 0.13 },
    { boxes: [3, 4], w: [7, 9], h: [8, 10], pushes: [17, 32], walls: 0.13 },
    { boxes: [4, 4], w: [8, 9], h: [8, 10], pushes: [19, 36], walls: 0.14 },
    { boxes: [4, 4], w: [8, 10], h: [8, 10], pushes: [22, 40], walls: 0.14 },
    { boxes: [4, 4], w: [8, 10], h: [9, 11], pushes: [25, 44], walls: 0.15 },
    { boxes: [4, 5], w: [8, 10], h: [9, 11], pushes: [27, 48], walls: 0.15 },
    { boxes: [5, 5], w: [8, 10], h: [9, 11], pushes: [26, 50], walls: 0.15 },
    { boxes: [5, 5], w: [9, 10], h: [9, 12], pushes: [27, 52], walls: 0.15 },
    { boxes: [5, 5], w: [9, 10], h: [10, 12], pushes: [28, 56], walls: 0.16 },
    { boxes: [5, 6], w: [9, 10], h: [10, 12], pushes: [28, 58], walls: 0.16 },
    { boxes: [6, 6], w: [9, 10], h: [10, 12], pushes: [28, 60], walls: 0.16 },
    { boxes: [6, 6], w: [9, 10], h: [10, 12], pushes: [30, 64], walls: 0.16 },
    { boxes: [6, 6], w: [9, 10], h: [10, 12], pushes: [31, 66], walls: 0.17 },
    { boxes: [6, 7], w: [9, 10], h: [10, 12], pushes: [32, 70], walls: 0.17 },
    { boxes: [6, 7], w: [9, 10], h: [10, 12], pushes: [33, 74], walls: 0.17 },
    { boxes: [7, 7], w: [9, 10], h: [10, 12], pushes: [34, 78], walls: 0.17 },
    // 21~30장(201~300판, 12-07 덧붙임): 방 크기는 상한 그대로, 최소 밀기 아래쪽을 한 장에 1씩 올리고 26장부터 상자 8개를 섞고 29장부터는 모두 8개
    { boxes: [7, 7], w: [9, 10], h: [10, 12], pushes: [36, 80], walls: 0.17 },
    { boxes: [7, 7], w: [9, 10], h: [10, 12], pushes: [37, 82], walls: 0.17 },
    { boxes: [7, 7], w: [9, 10], h: [10, 12], pushes: [38, 84], walls: 0.18 },
    { boxes: [7, 7], w: [9, 10], h: [10, 12], pushes: [39, 86], walls: 0.18 },
    { boxes: [7, 7], w: [9, 10], h: [10, 12], pushes: [40, 88], walls: 0.18 },
    { boxes: [7, 8], w: [9, 10], h: [10, 12], pushes: [40, 90], walls: 0.18 },
    { boxes: [7, 8], w: [9, 10], h: [10, 12], pushes: [41, 92], walls: 0.18 },
    { boxes: [7, 8], w: [9, 10], h: [10, 12], pushes: [42, 94], walls: 0.19 },
    { boxes: [8, 8], w: [9, 10], h: [10, 12], pushes: [42, 96], walls: 0.19 },
    { boxes: [8, 8], w: [9, 10], h: [10, 12], pushes: [43, 100], walls: 0.19 },
  ];
  return T[Math.min(ch, T.length) - 1];
}

/**
 * 텅 빈 넓은 방은 지루하다: 벽 없는 3×3 빈터 수 · 바닥 칸 수의 상한 (상자 수에 맞춰).
 * 빈터가 많거나 바닥이 상자에 비해 너무 넓으면 버린다.
 */
export function roomTooOpen(W: number, H: number, floor: boolean[], nb: number): boolean {
  let open = 0;
  for (let r = 0; r + 2 < H; r++) for (let c = 0; c + 2 < W; c++) {
    let all = true;
    for (let dr = 0; dr < 3 && all; dr++) for (let dc = 0; dc < 3; dc++) if (!floor[(r + dr) * W + c + dc]) { all = false; break; }
    if (all) open++;
  }
  const cells = floor.filter(Boolean).length;
  return open > 1 + Math.floor(nb / 2) || cells > 14 + nb * 7;
}

/* ---------- 시드 난수 ---------- */
export function rngOf(seed: number) {
  let a = seed >>> 0;
  const next = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return { next, int: (lo: number, hi: number) => lo + Math.floor(next() * (hi - lo + 1)), pick: <T>(a: readonly T[]) => a[Math.floor(next() * a.length)] };
}
type Rng = ReturnType<typeof rngOf>;

/* ---------- 방 모양 ---------- */
/** W×H (벽 포함) 격자에 바닥(true)을 판다. 실패하면 null */
function makeRoom(rng: Rng, W: number, H: number, wallRate: number): boolean[] | null {
  const floor = new Array<boolean>(W * H).fill(false);
  const rects = rng.int(2, 4);
  for (let k = 0; k < rects; k++) {
    const rw = rng.int(2, W - 2), rh = rng.int(2, H - 2);
    const r0 = rng.int(1, H - 1 - rh), c0 = rng.int(1, W - 1 - rw);
    for (let r = r0; r < r0 + rh; r++) for (let c = c0; c < c0 + rw; c++) floor[r * W + c] = true;
  }
  // 방 안 벽 조각
  for (let i = 0; i < floor.length; i++) if (floor[i] && rng.next() < wallRate) floor[i] = false;
  // 벽 없는 3×3 빈터는 대개 가운데나 한쪽에 기둥을 세운다 (텅 빈 넓은 방은 지루하다)
  for (let r = 0; r + 2 < H; r++) for (let c = 0; c + 2 < W; c++) {
    let all = true;
    for (let dr = 0; dr < 3 && all; dr++) for (let dc = 0; dc < 3; dc++) if (!floor[(r + dr) * W + c + dc]) { all = false; break; }
    if (all && rng.next() < 0.75) floor[(r + rng.int(0, 2)) * W + c + rng.int(0, 2)] = false;
  }
  // 막다른 한 칸(세 쪽이 벽)은 대개 메운다
  for (let pass = 0; pass < 2; pass++) {
    for (let i = 0; i < floor.length; i++) {
      if (!floor[i]) continue;
      const open = [i - W, i + W, i - 1, i + 1].filter(j => floor[j]).length;
      if (open <= 1 && rng.next() < 0.7) floor[i] = false;
    }
  }
  // 가장 큰 덩어리만
  const seen = new Array<number>(floor.length).fill(-1);
  let bestId = -1, bestN = 0;
  for (let i = 0; i < floor.length; i++) {
    if (!floor[i] || seen[i] >= 0) continue;
    const st = [i]; seen[i] = i; let n = 0;
    while (st.length) {
      const x = st.pop()!; n++;
      for (const j of [x - W, x + W, x - 1, x + 1]) if (floor[j] && seen[j] < 0) { seen[j] = i; st.push(j); }
    }
    if (n > bestN) { bestN = n; bestId = i; }
  }
  for (let i = 0; i < floor.length; i++) if (floor[i] && seen[i] !== bestId) floor[i] = false;
  return bestN >= 6 ? floor : null;
}

/* ---------- 거꾸로 당겨 흩기 ---------- */
/**
 * 다 맞춘 모습(상자가 모두 목적지 위, 정령은 남은 빈 곳 어디든)에서 거꾸로 '당기기'로 너비 우선 탐색한다.
 * 당기기 한 번 = 밀기 한 번의 반대라서, 깊이 d 에서 처음 만난 상태는 정확히 최소 밀기 d 로 풀린다 (늘 풀 수 있는 판).
 * 정령 자리는 닿는 칸 가운데 가장 작은 번호로 맞춘다. 상태 수가 cap 을 넘으면 거기서 멈춘다 (그때까지 본 깊이는 정확).
 */
function reverseSearch(W: number, floor: boolean[], goals: number[], cap: number) {
  const n = floor.length, nb = goals.length;
  const D = [-W, W, -1, 1];
  const occ = new Uint8Array(n), mark = new Int32Array(n).fill(-1), q = new Int32Array(n);
  let stamp = 0;
  /** from 에서 닿는 칸을 stamp 로 표시하고 가장 작은 번호를 돌려준다 */
  const region = (from: number): number => {
    stamp++;
    mark[from] = stamp; q[0] = from;
    let h = 0, t = 1, min = from;
    while (h < t) {
      const i = q[h++];
      for (const d of D) { const j = i + d; if (floor[j] && !occ[j] && mark[j] !== stamp) { mark[j] = stamp; q[t++] = j; if (j < min) min = j; } }
    }
    return min;
  };
  const keyOf = (bx: number[], p: number) => String.fromCharCode(...bx, p);
  const keys: string[] = [], depth: number[] = [];
  const seen = new Set<string>();
  const sg = goals.slice().sort((x, y) => x - y);
  for (const g of sg) occ[g] = 1;
  const done = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    if (!floor[i] || occ[i] || done[i]) continue;
    const min = region(i);
    for (let j = 0; j < n; j++) if (mark[j] === stamp) done[j] = 1;
    const k = keyOf(sg, min);
    if (!seen.has(k)) { seen.add(k); keys.push(k); depth.push(0); }
  }
  occ.fill(0);
  const bx = new Array<number>(nb);
  for (let h = 0; h < keys.length && keys.length < cap; h++) {
    const k = keys[h];
    for (let i = 0; i < nb; i++) { bx[i] = k.charCodeAt(i); occ[bx[i]] = 1; }
    region(k.charCodeAt(nb));
    const here = stamp;
    const moves: [number, number, number][] = [];
    for (let i = 0; i < nb; i++) for (const d of D) {
      const b = bx[i], p = b + d, back = p + d;
      if (mark[p] === here && floor[back] && !occ[back]) moves.push([i, p, back]);
    }
    for (const [i, p, back] of moves) {
      const b = bx[i];
      occ[b] = 0; occ[p] = 1;
      const min = region(back);
      occ[p] = 0; occ[b] = 1;
      const nbx = bx.slice(); nbx[i] = p; nbx.sort((x, y) => x - y);
      const nk = keyOf(nbx, min);
      if (!seen.has(nk)) { seen.add(nk); keys.push(nk); depth.push(depth[h] + 1); }
    }
    for (let i = 0; i < nb; i++) occ[bx[i]] = 0;
  }
  return { keys, depth, nb, region: (k: string) => {
    for (let i = 0; i < nb; i++) occ[k.charCodeAt(i)] = 1;
    region(k.charCodeAt(nb));
    const cells: number[] = [];
    for (let j = 0; j < n; j++) if (mark[j] === stamp) cells.push(j);
    occ.fill(0);
    return cells;
  } };
}

/** 거꾸로 탐색에서 깊이 lo~hi 가운데 되도록 깊은 상태 하나 (목적지 위에 남은 상자가 적은 것) → { boxes, player, depth } */
function deepState(rng: Rng, W: number, floor: boolean[], goals: number[], lo: number, hi: number, cap: number) {
  const rs = reverseSearch(W, floor, goals, cap);
  const maxD = rs.depth[rs.depth.length - 1];
  if (maxD < lo) return null;
  const top = Math.min(hi, maxD);
  const t = rng.int(Math.max(lo, top - 2), top);
  const gs = new Set(goals);
  let picks: string[] = [];
  for (let allow = 0; allow <= rs.nb && !picks.length; allow++) {
    picks = rs.keys.filter((k, i) => {
      if (rs.depth[i] !== t) return false;
      let on = 0;
      for (let j = 0; j < rs.nb; j++) if (gs.has(k.charCodeAt(j))) on++;
      return on <= allow;
    });
  }
  if (!picks.length) return null;
  const k = rng.pick(picks);
  const boxes = Array.from({ length: rs.nb }, (_, j) => k.charCodeAt(j));
  return { boxes, player: rng.pick(rs.region(k)), depth: t };
}

/** 쓰지 않는 벽(바닥에 닿지 않는 벽)은 판 바깥으로, 바깥 테두리는 잘라 낸다 */
function toLevelRows(W: number, H: number, floor: boolean[], goals: number[], boxes: number[], player: number): string[] {
  let r0 = H, r1 = 0, c0 = W, c1 = 0;
  floor.forEach((f, i) => { if (f) { const r = Math.floor(i / W), c = i % W; r0 = Math.min(r0, r); r1 = Math.max(r1, r); c0 = Math.min(c0, c); c1 = Math.max(c1, c); } });
  const g = new Set(goals), b = new Set(boxes);
  const rows: string[] = [];
  for (let r = r0 - 1; r <= r1 + 1; r++) {
    let s = '';
    for (let c = c0 - 1; c <= c1 + 1; c++) {
      const i = r * W + c;
      if (floor[i]) s += i === player ? (g.has(i) ? '+' : '@') : b.has(i) ? (g.has(i) ? '*' : '$') : g.has(i) ? '.' : ' ';
      else {
        let near = false;
        for (let dr = -1; dr <= 1; dr++) for (let dc = -1; dc <= 1; dc++) {
          const rr = r + dr, cc = c + dc;
          if (rr >= 0 && rr < H && cc >= 0 && cc < W && floor[rr * W + cc]) near = true;
        }
        s += near ? '#' : ' ';
      }
    }
    rows.push(s.replace(/\s+$/, ''));
  }
  return rows;
}

/* ---------- 같은 모양 찾기 (돌리기 · 뒤집기 8가지) ---------- */
function shapes(rows: readonly string[], keep: (ch: string) => string): string[] {
  const h = rows.length, w = Math.max(...rows.map(r => r.length));
  const at = (r: number, c: number) => keep(rows[r][c] ?? ' ');
  const out: string[] = [];
  for (let t = 0; t < 8; t++) {
    const tw = t & 4 ? h : w, th = t & 4 ? w : h;
    const lines: string[] = [];
    for (let r = 0; r < th; r++) {
      let s = '';
      for (let c = 0; c < tw; c++) {
        let rr = t & 4 ? c : r, cc = t & 4 ? r : c;
        if (t & 1) rr = h - 1 - rr;
        if (t & 2) cc = w - 1 - cc;
        s += at(rr, cc);
      }
      lines.push(s);
    }
    out.push(lines.join('/'));
  }
  return out;
}
/** 벽 모양 열쇠 (상자 · 목적지 무시) */
export const wallKey = (rows: readonly string[]) => shapes(rows, ch => (ch === '#' ? '#' : ' ')).sort()[0];

/* ---------- 한 판 만들어 보기 ---------- */
export interface Candidate extends Omit<LevelDef, 'n'> { key: string; nodes: number }

/** 풀이기가 찾은 최소 걸음 해답에서 움직인 상자 수 */
function movedBoxes(rows: readonly string[], path: string): number {
  const st0 = parseLevel(rows);
  const ids = st0.boxes.slice();
  const moved = new Set<number>();
  let st = st0;
  for (const ch of path) {
    const before = st.boxes;
    const next = step(st, ch as Dir).state;
    if (next.boxes !== before) {
      const from = before.find(b => !next.boxes.includes(b))!;
      const to = next.boxes.find(b => !before.includes(b))!;
      const k = ids.indexOf(from); ids[k] = to; moved.add(k);
    }
    st = next;
  }
  return moved.size;
}

export function scoreOf(c: { minPushes: number; minSteps: number; boxes: number; nodes: number }): number {
  return Math.round(c.minPushes * 3 + c.boxes * 6 + 4 * Math.log2(1 + c.nodes) + c.minSteps / 4);
}

/** 최소 걸음 탐색에서 펼칠 상태 수 상한 */
export const STEP_NODES = 150_000;

/** 버린 까닭 세기 (손맛 맞추기용) */
export const REJECT: Record<string, number> = {};
const no = (why: string) => { REJECT[why] = (REJECT[why] ?? 0) + 1; return null; };

export function tryOne(rng: Rng, rule: ChapterRule, maxNodes = 400_000): Candidate | null {
  const W = rng.int(rule.w[0], Math.min(MAX_W, rule.w[1])), H = rng.int(rule.h[0], Math.min(MAX_H, rule.h[1]));
  const nb = rng.int(rule.boxes[0], rule.boxes[1]);
  const floor = makeRoom(rng, W, H, rule.walls);
  if (!floor) return no('room');
  const cells = floor.map((f, i) => (f ? i : -1)).filter(i => i >= 0);
  if (cells.length < nb * 3 + 5) return no('small');
  if (roomTooOpen(W, H, floor, nb)) return no('open');
  const goals: number[] = [];
  while (goals.length < nb) { const g = rng.pick(cells); if (!goals.includes(g)) goals.push(g); }
  const sc = deepState(rng, W, floor, goals, rule.pushes[0], rule.pushes[1], nb >= 5 ? 120_000 : 80_000);
  if (!sc) return no('shallow');
  const rows = toLevelRows(W, H, floor, goals, sc.boxes, sc.player);
  let st;
  try { st = parseLevel(rows); } catch { return null; }
  if (st.solved) return no('solved');
  // 최소 걸음 탐색이 너무 큰 판은 버린다 (npm run solve · 테스트가 모든 판을 금방 다시 풀 수 있게)
  const s = levelStats(st, maxNodes, STEP_NODES);
  if (!s) return no('solver');
  if (sc.depth >= 0 && s.minPushes !== sc.depth) throw new Error(`풀이기 ${s.minPushes} ≠ 거꾸로 탐색 ${sc.depth} ${rows.join('/')}`);
  if (s.minPushes < rule.pushes[0]) return no('few pushes');
  if (s.minPushes > rule.pushes[1]) return no('many pushes');
  if (nb >= 2 && movedBoxes(rows, s.path) < nb) return no('idle box');
  const c = { rows, minSteps: s.minSteps, minPushes: s.minPushes, boxes: nb, nodes: s.nodes, key: wallKey(rows), score: 0 };
  c.score = scoreOf(c);
  return c;
}

/**
 * 후보 가운데 want 개를 골라 쉬운 순으로. 점수 순으로 늘어놓은 후보의 [lo, hi] 백분위 구간에서 고르게 뽑는다
 * (흩어 만든 판은 쉬운 쪽으로 몰리므로 1장이 아니면 아래쪽을 덜 쓴다).
 */
function pickSpread(cands: Candidate[], want: number, lo: number, hi: number): Candidate[] {
  const sorted = cands.slice().sort((a, b) => a.score - b.score || a.minSteps - b.minSteps);
  if (sorted.length <= want) return sorted;
  const out: Candidate[] = [];
  const last = sorted.length - 1;
  let at = -1;
  for (let k = 0; k < want; k++) {
    const p = lo + ((hi - lo) * k) / Math.max(1, want - 1);
    at = Math.max(at + 1, Math.round(p * last));
    out.push(sorted[Math.min(last - (want - 1 - k), at)]);
  }
  return out;
}

function fmt(lv: LevelDef): string {
  return [
    '  {',
    `    n: ${lv.n}, boxes: ${lv.boxes}, minPushes: ${lv.minPushes}, minSteps: ${lv.minSteps}, score: ${lv.score},`,
    '    rows: [',
    ...lv.rows.map(r => `      '${r}',`),
    '    ],',
    '  },',
  ].join('\n');
}

function main() {
  const args = process.argv.slice(2);
  // 후보만 만들기: --pool <장> <파일> [개수] [시드] (장마다 다른 프로세스로 함께 돌려 시간을 줄인다 → 본 실행에 --pools <폴더>)
  if (args[0] === '--pool') {
    const ch = Number(args[1]), out = args[2], want = Number(args[3] ?? 60);
    const rule = chapterRule(ch);
    const rng = rngOf(0x5a17 + ch * 104729 + Number(args[4] ?? 0) * 7);
    const cands: Candidate[] = [];
    const local = new Set<string>();
    let tries = 0;
    const t0 = Date.now();
    while (cands.length < want && tries < 60000) {
      tries++;
      const c = tryOne(rng, rule);
      if (!c || local.has(c.key)) continue;
      local.add(c.key); cands.push(c);
    }
    writeFileSync(out, JSON.stringify(cands));
    console.error(`${ch}장 후보 ${cands.length}개 (시도 ${tries}, ${((Date.now() - t0) / 1000).toFixed(0)}초) ${JSON.stringify(REJECT)}`);
    return;
  }
  const count = Number(args.find(a => /^\d+$/.test(a)) ?? 10);
  const dry = args.includes('--dry');
  const pi = args.indexOf('--pools');
  const pools = pi >= 0 ? args[pi + 1] : '';
  const have = LEVELS.slice();
  const keys = new Set(have.map(l => wallKey(l.rows)));
  const added: LevelDef[] = [];
  const all = () => [...have, ...added];
  const t0 = Date.now();

  for (const rows of TUTORIALS) {
    if (all().length >= TUTORIALS.length || added.length >= count) break;
    if (all().length !== TUTORIALS.indexOf(rows)) continue;
    const s = levelStats(parseLevel(rows))!;
    const nb = parseLevel(rows).boxes.length;
    const lv = { n: all().length + 1, rows, minSteps: s.minSteps, minPushes: s.minPushes, boxes: nb, score: 0 };
    lv.score = scoreOf({ ...lv, nodes: s.nodes });
    added.push(lv); keys.add(wallKey(rows));
  }

  while (added.length < count) {
    const n = all().length + 1;
    const ch = Math.ceil(n / 10);
    const need = Math.min(ch * 10 - n + 1, count - added.length);
    const rule = chapterRule(ch);
    const rng = rngOf(0x5a17 + n * 7919);
    // 장 안에서는 쉬운 판부터 (이미 있는 판보다 쉬운 후보는 버림), 새 장은 앞 장 아래쪽 30% 판보다 쉽지 않게 (장 경계에서 갑자기 쉬워지지 않게).
    // 21장부터는 방 크기 상한 · 거꾸로 탐색 한계에 닿아 점수가 장마다 조금씩만 오른다: 앞 장 아래쪽 10% 판 기준, 후보 아래쪽까지 고르게 쓴다
    // (30% 를 그대로 쓰면 장마다 기준이 후보 분포 꼬리로 밀려 올라가 몇 장 만에 후보가 바닥난다)
    const late = ch > 20;
    const prev = all().filter(l => Math.ceil(l.n / 10) === ch - 1 && l.n > TUTORIALS.length).map(l => l.score).sort((x, y) => x - y);
    const floorScore = Math.max(0, ...all().filter(l => Math.ceil(l.n / 10) === ch).map(l => l.score), prev.length ? prev[Math.floor(prev.length * (late ? 0.1 : 0.3))] : 0);
    const cands: Candidate[] = [];
    const local = new Set<string>();
    // 미리 만든 후보 (--pools <폴더>: 장마다 따로 돌린 --pool 결과 ch<장>.json · ch<장>-<아무거나>.json)
    const poolFiles = pools ? readdirSync(pools).filter(f => (f === `ch${ch}.json` || f.startsWith(`ch${ch}-`))).map(f => `${pools}/${f}`) : [];
    for (const f of poolFiles) {
      for (const c of JSON.parse(readFileSync(f, 'utf8')) as Candidate[]) {
        if (keys.has(c.key) || local.has(c.key) || c.score < floorScore) continue;
        local.add(c.key); cands.push(c);
      }
    }
    let tries = 0;
    while (cands.length < need * (poolFiles.length ? (late ? 1.2 : 2) : 8) && tries < 60000) {
      tries++;
      const c = tryOne(rng, rule);
      if (!c || keys.has(c.key) || local.has(c.key) || c.score < floorScore) continue;
      local.add(c.key); cands.push(c);
    }
    if (cands.length < need) throw new Error(`${ch}장: 후보 ${cands.length}개뿐 (필요 ${need}, 시도 ${tries})`);
    for (const c of pickSpread(cands, need, ch === 1 || late ? 0 : 0.1, 0.9)) {
      const lv: LevelDef = { n: all().length + 1, rows: c.rows, minSteps: c.minSteps, minPushes: c.minPushes, boxes: c.boxes, score: c.score };
      added.push(lv); keys.add(c.key);
    }
    console.error(`${ch}장: 후보 ${cands.length}개 (시도 ${tries}) → ${need}판`);
  }

  for (const lv of added) {
    console.log(`${String(lv.n).padStart(3)}판 ${Math.ceil(lv.n / 10)}장 상자 ${lv.boxes} 밀기 ${lv.minPushes} 걸음 ${lv.minSteps} 점수 ${lv.score}`);
    console.log(toRows(parseLevel(lv.rows).board, parseLevel(lv.rows).player, parseLevel(lv.rows).boxes).map(r => '      ' + r).join('\n'));
  }
  console.error(`${added.length}판 ${((Date.now() - t0) / 1000).toFixed(1)}초`);
  if (dry || !added.length) return;

  const src = readFileSync(LEVELS_FILE, 'utf8');
  if (!src.includes(MARK)) throw new Error('levels.ts 에 덧붙일 자리 표시가 없어요');
  // 바꿀 글자는 함수로 넘긴다 (문자열로 넘기면 판 글자 '$$' 가 바꾸기 기호로 읽혀 '$' 하나가 된다)
  writeFileSync(LEVELS_FILE, src.replace(MARK, () => added.map(fmt).join('\n') + '\n' + MARK));
  const cfg = readFileSync(CONFIG_FILE, 'utf8');
  const m = /export const BOX_LEVELS = (\d+);/.exec(cfg);
  if (!m) throw new Error('config.ts 에 BOX_LEVELS 가 없어요');
  // 처음 판을 넣을 때는 1 그대로 (아직 내보낸 판이 없다)
  const next = have.length ? Number(m[1]) + 1 : Number(m[1]);
  writeFileSync(CONFIG_FILE, cfg.replace(m[0], () => `export const BOX_LEVELS = ${next};`));
  console.error(`levels.ts 에 ${added.length}판 덧붙임 (모두 ${all().length}판, BOX_LEVELS ${next})`);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) main();
