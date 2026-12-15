/**
 * 풀이기 (판 만들기 · 자동 진행 &solve=1 · 테스트용, 규칙에는 영향 없음).
 * 움직임 하나 = '구덩이 하나로 닿는 같은 색을 다 삼키고 어딘가에 세우기'. 빔 탐색이라 찾은 답이 늘 가장 짧은 것은 아니다 (par = 기준).
 */
import { DIR_KEYS, DIRS, type Dir } from '../../../supabase/functions/_shared/bls/config.ts';
import { clone, cover, endMove, fits, keyOf, logOf, movable, stepIn, type BlsState, type Move } from '../../../supabase/functions/_shared/bls/engine.ts';

interface Reach { pos: number[]; path: string[]; food: number }
/** 구덩이 p 가 삼키면서라도 닿는 자리들 (가까운 순서). food = 삼킬 것이 있는 첫 자리 번호 (-1 없음) */
export function reach(st: BlsState, p: number, stopAtFood: boolean): Reach {
  const { w, h, cells, pits } = st.board;
  const cov = cover(st), ax = pits[p].axis;
  const start = st.pr[p] * w + st.pc[p];
  const seen = new Uint8Array(w * h);
  const pos = [start], path = [''];
  seen[start] = 1;
  let food = -1;
  for (let i = 0; i < pos.length; i++) {
    const c0 = pos[i] % w, r0 = (pos[i] - c0) / w;
    for (const d of DIR_KEYS) {
      if ((ax === 'h' && (d === 'u' || d === 'd')) || (ax === 'v' && (d === 'l' || d === 'r'))) continue;
      const r = r0 + DIRS[d][0], c = c0 + DIRS[d][1];
      if (r < 0 || c < 0 || r >= h || c >= w || seen[r * w + c] || !fits(st, cov, p, r, c)) continue;
      seen[r * w + c] = 1;
      pos.push(r * w + c); path.push(path[i] + d);
      if (cells[p].some(([dr, dc]) => st.cell[(r + dr) * w + c + dc] > 0)) {
        if (food < 0) food = pos.length - 1;
        if (stopAtFood) return { pos, path, food };
      }
    }
  }
  return { pos, path, food };
}

/** 닿는 같은 색을 다 삼킨다 → [상태(움직임 끝내기 전), 길] */
function sweep(st: BlsState, p: number): [BlsState, string] {
  const s = clone(st);
  let path = '';
  while (s.pr[p] >= 0 && !s.solved) {
    const r = reach(s, p, true);
    if (r.food < 0) break;
    for (const d of r.path[r.food]) { stepIn(s, p, d as Dir); path += d; if (s.pr[p] < 0) break; }
  }
  return [s, path];
}

/** 낮을수록 좋음: 남은 솜뭉치 - 바로 삼킬 수 있는 것 */
function evalOf(st: BlsState): number {
  let v = st.fluffs;
  for (let p = 0; p < st.pr.length; p++) {
    if (st.pr[p] < 0) { v -= 0.5; continue; }
    if (!st.board.col[p]) continue;
    if (st.ice[p]) { v += 0.5; continue; }
    const { w, cells } = st.board;
    const hit = new Set<number>();
    for (const q of reach(st, p, false).pos) for (const [dr, dc] of cells[p]) { const at = q + dr * w + dc; if (st.cell[at] > 0) hit.add(at); }
    v -= Math.min(hit.size, st.left[p]) * 0.6;
  }
  return v;
}

export interface Solution { moves: Move[]; log: string; nodes: number }

export function solve(start: BlsState, opts: { beam?: number; maxMoves?: number } = {}): Solution | null {
  const beam = opts.beam ?? 24, maxMoves = opts.maxMoves ?? 60;
  type Node = { st: BlsState; from: Node | null; move: Move | null; v: number };
  let layer: Node[] = [{ st: clone(start), from: null, move: null, v: 0 }];
  if (start.solved) return { moves: [], log: '', nodes: 0 };
  const seen = new Set<string>([keyOf(start)]);
  let nodes = 0;
  const trace = (n: Node): Solution => {
    const moves: Move[] = [];
    for (let x: Node | null = n; x?.move; x = x.from) moves.unshift(x.move);
    return { moves, log: logOf(moves), nodes };
  };
  for (let depth = 0; depth < maxMoves && layer.length; depth++) {
    const next: Node[] = [];
    const add = (st: BlsState, from: Node, pit: number, path: string): Node | null => {
      endMove(st);
      const k = keyOf(st);
      if (seen.has(k)) return null;
      seen.add(k); nodes++;
      const n: Node = { st, from, move: { pit, path }, v: 0 };
      next.push(n);
      return st.solved ? n : null;
    };
    for (const n of layer) {
      for (let p = 0; p < n.st.pr.length; p++) {
        if (!movable(n.st, p)) continue;
        const [s, path] = sweep(n.st, p);
        if (s.pr[p] < 0 || s.solved) { const done = add(s, n, p, path); if (done) return trace(done); continue; }
        const r = reach(s, p, false);
        for (let i = 0; i < r.pos.length; i++) {
          if (!path && !i) continue;
          const t = clone(s);
          for (const d of r.path[i]) stepIn(t, p, d as Dir);
          const done = add(t, n, p, path + r.path[i]);
          if (done) return trace(done);
        }
      }
    }
    for (const n of next) n.v = evalOf(n.st);
    next.sort((a, b) => a.v - b.v);
    layer = next.slice(0, beam);
  }
  return null;
}

/** 지금 상태에서 다음 움직임들 (&solve=1) */
export const autoMoves = (st: BlsState): Move[] | null => solve(st, { beam: 24 })?.moves ?? solve(st, { beam: 120 })?.moves ?? null;

/** 서툰 사람 흉내: 삼킬 수 있는 구덩이를 아무거나 골라 다 삼키고 아무 데나 세운다. 깰 때까지 움직임 수 (cap 에서 포기) */
export function naiveRun(start: BlsState, rnd: () => number, cap = 80): number {
  const s = clone(start);
  let n = 0;
  while (!s.solved && n < cap) {
    const ps = s.pr.map((_, i) => i).filter(i => movable(s, i));
    if (!ps.length) return cap;
    const eaters = ps.filter(i => s.board.col[i] && reach(s, i, true).food >= 0);
    const from = eaters.length ? eaters : ps, p = from[Math.floor(rnd() * from.length)];
    const [t] = sweep(s, p);
    if (t.pr[p] >= 0 && !t.solved) {
      const r = reach(t, p, false);
      for (const d of r.path[Math.floor(rnd() * r.pos.length)]) stepIn(t, p, d as Dir);
    }
    endMove(t);
    Object.assign(s, t);
    n++;
  }
  return n;
}
