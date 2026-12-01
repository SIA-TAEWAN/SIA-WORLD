/**
 * 자동 플레이 (시험 · 손맛 맞추기용). 밀 수 있는 방향마다, 다음 타일이 들어올 수 있는 칸을 모두 놓아 보고(평균)
 * 한 수 더 앞까지 민 판의 좋은 정도를 본다: 빈 칸이 많고 · 큰 숫자가 모서리에 모이고 · 줄이 한쪽으로 커지고 · 이웃끼리 합치기 좋은 쪽.
 * noise 가 크면 사람처럼 가끔 덜 좋은 수를 둔다.
 */
import { canMerge, lineCells, move, newGame, slide, SIZE, tileScore, type Dir, type SwipeState } from './rules.ts';

const DIRS: Dir[] = [0, 1, 2, 3];
const lg = (v: number) => (v >= 3 ? Math.log2(v / 3) + 1 : 0.3);

/** 판 좋은 정도 (클수록 좋다) */
export function evaluate(b: readonly number[]): number {
  let empty = 0, merges = 0, mono = 0, ones = 0, twos = 0, sc = 0;
  for (let i = 0; i < b.length; i++) {
    const v = b[i];
    if (!v) { empty++; continue; }
    if (v === 1) ones++; else if (v === 2) twos++;
    sc += tileScore(v);
    const r = Math.floor(i / SIZE), c = i % SIZE;
    if (c < SIZE - 1 && canMerge(v, b[i + 1])) merges += 1 + lg(v) * 0.3;
    if (r < SIZE - 1 && canMerge(v, b[i + SIZE])) merges += 1 + lg(v) * 0.3;
  }
  // 줄마다 한쪽으로 커지는지 (작은 쪽 방향은 상관없이 더 나은 쪽)
  for (let l = 0; l < SIZE; l++) for (const pair of [[0, 2], [3, 1]] as [Dir, Dir][]) {
    let a = 0, z = 0;
    const cells = lineCells(pair[0], l);
    for (let k = 1; k < SIZE; k++) {
      const p = lg(b[cells[k - 1]]), q = lg(b[cells[k]]);
      if (p > q) a += p - q; else z += q - p;
    }
    mono -= Math.min(a, z);
  }
  // 가장 큰 숫자가 모서리에
  let max = 0, at = 0;
  for (let i = 0; i < b.length; i++) if (b[i] > max) { max = b[i]; at = i; }
  const r = Math.floor(at / SIZE), c = at % SIZE;
  const corner = (r === 0 || r === SIZE - 1) && (c === 0 || c === SIZE - 1) ? lg(max) * 2 : (r === 0 || r === SIZE - 1 || c === 0 || c === SIZE - 1) ? lg(max) * 0.8 : 0;
  return empty * 3 + merges * 1.6 + mono * 1.2 + corner - Math.abs(ones - twos) * 0.8 + Math.log2(1 + sc) * 2;
}

/** 다음 한 수 (못 밀면 null) */
export function botMove(st: SwipeState, rand: () => number = Math.random, noise = 0, depth = 2): Dir | null {
  let best: Dir | null = null, bestScore = -Infinity;
  for (const d of DIRS) {
    const res = slide(st.board, d);
    if (!res.lines.length) continue;
    // 새 타일이 들어올 수 있는 칸마다 (평균)
    let sum = 0;
    for (const l of res.lines) {
      const b = res.board.slice();
      b[lineCells(d, l)[SIZE - 1]] = st.next;
      let v = evaluate(b);
      if (depth > 1) {
        let m = -Infinity;
        for (const d2 of DIRS) { const r2 = slide(b, d2); if (r2.lines.length) m = Math.max(m, evaluate(r2.board)); }
        v = m === -Infinity ? -1000 : v * 0.4 + m * 0.6;
      }
      sum += v;
    }
    let s = sum / res.lines.length;
    s += noise * rand() * 8;
    if (s > bestScore) { bestScore = s; best = d; }
  }
  return best;
}

/** 시드부터 끝날 때까지 자동으로 민다 */
export function botGame(seed: number, noise = 0, maxMoves = 20000, depth = 2): { state: SwipeState; moves: Dir[] } {
  let st = newGame(seed);
  const moves: Dir[] = [];
  let a = (seed * 7 + 3) & 0x7fffffff;
  const rand = () => { a = (Math.imul(a, 1103515245) + 12345) & 0x7fffffff; return a / 0x7fffffff; };
  while (!st.over && moves.length < maxMoves) {
    const d = botMove(st, rand, noise, depth);
    if (d == null) break;
    moves.push(d);
    st = move(st, d).state;
  }
  return { state: st, moves };
}
