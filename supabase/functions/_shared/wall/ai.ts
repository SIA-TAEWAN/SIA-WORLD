/**
 * 시아벽바둑 AI (쉬움 · 보통 · 어려움 — 시아탱크와 같은 세 단계).
 * 같은 상태 + 같은 Rng 면 같은 수 (서버 wall-action 이 AI 판을 돌린다).
 *
 * 평가: 내 말과 상대 말에서 벽을 피해 걸어간 거리를 재서, 더 가까운 사람의 칸으로 센다 (보로노이 영역).
 *       판이 끝났으면 실제 점수로 크게 (이기면 +1000).
 * 쉬움: 절반은 아무 수, 절반은 한 수 앞만 보고 가장 좋은 수.
 * 보통: 한 수 앞을 보고 가장 좋은 수.
 * 어려움: 한 수 앞으로 고른 후보 12개마다 상대의 가장 좋은 대답을 보고 (두 수 앞) 고른다. 벽 부수기도 후보에 넣는다.
 */
import { Rng } from './rng.ts';
import {
  CELLS, N, breakable, neighborsOf, play, plainMoves, sidesOf, type Move, type Seat, type State,
} from './rules.ts';

export type Level = 'easy' | 'normal' | 'hard';
export const LEVELS: readonly Level[] = ['easy', 'normal', 'hard'];

const SIDES: number[][] = Array.from({ length: CELLS }, (_, c) => sidesOf(c));
const NEIGH: number[][] = Array.from({ length: CELLS }, (_, c) => neighborsOf(c));

function dist(walls: readonly number[], from: readonly number[]): Int16Array {
  const d = new Int16Array(CELLS).fill(999);
  const q: number[] = [];
  for (const c of from) if (c >= 0) { d[c] = 0; q.push(c); }
  for (let h = 0; h < q.length; h++) {
    const c = q[h];
    for (let i = 0; i < 4; i++) {
      const n = NEIGH[c][i];
      if (n < 0 || walls[SIDES[c][i]] || d[n] <= d[c] + 1) continue;
      d[n] = d[c] + 1;
      q.push(n);
    }
  }
  return d;
}

/** seat 쪽에서 본 점수 (클수록 좋다) */
export function evaluate(s: State, seat: Seat): number {
  const opp: Seat = seat === 0 ? 1 : 0;
  if (s.phase === 'end' && s.result) {
    const r = s.result;
    const diff = r.score[seat] - r.score[opp];
    if (r.winner === seat) return 1000 + diff;
    if (r.winner === opp) return -1000 + diff;
    return diff;
  }
  const a = dist(s.walls, s.pieces[seat]);
  const b = dist(s.walls, s.pieces[opp]);
  let v = 0;
  for (let c = 0; c < CELLS; c++) {
    if (a[c] < b[c]) v += 1;
    else if (b[c] < a[c]) v -= 1;
  }
  return v;
}

/** 배치: 가운데에 가깝고 상대 말과 떨어진 칸, 내 두 말끼리도 떨어지게 */
function placeScore(s: State, seat: Seat, c: number): number {
  const x = c % N, y = Math.floor(c / N);
  let v = -(Math.abs(x - 3) + Math.abs(y - 3)) * 0.6;
  for (const o of s.pieces[seat === 0 ? 1 : 0]) if (o >= 0) v += Math.min(4, Math.abs((o % N) - x) + Math.abs(Math.floor(o / N) - y)) * 0.5;
  for (const o of s.pieces[seat]) if (o >= 0) v += Math.min(5, Math.abs((o % N) - x) + Math.abs(Math.floor(o / N) - y)) * 0.8;
  return v;
}

function allMoves(s: State, seat: Seat, withBreak: boolean): Move[] {
  const out = plainMoves(s, seat);
  if (withBreak) {
    for (const b of breakable(s, seat)) {
      const walls = [...s.walls];
      walls[b] = 0;
      for (const m of plainMoves(s, seat, walls)) if (m.k === 'move') out.push({ ...m, b });
    }
  }
  return out;
}

function scored(s: State, seat: Seat, moves: Move[], rng: Rng): { m: Move; v: number; after: State }[] {
  return moves.map((m) => {
    const after = play(s, seat, m);
    // 같은 점수끼리는 씨앗에 따라 고르게 (작은 흔들림)
    return { m, v: evaluate(after, seat) + rng.next() * 0.01, after };
  });
}

/** seat 가 둘 수 (둘 수 없으면 null) */
export function decide(s: State, seat: Seat, level: Level, rng: Rng): Move | null {
  if (s.phase === 'end' || s.turn !== seat) return null;
  if (s.phase === 'place') {
    const taken = new Set([...s.pieces[0], ...s.pieces[1]]);
    const free: number[] = [];
    for (let c = 0; c < CELLS; c++) if (!taken.has(c)) free.push(c);
    if (level === 'easy' && rng.next() < 0.6) return { k: 'place', c: free[rng.int(free.length)] };
    let best = free[0], bv = -Infinity;
    for (const c of free) {
      const v = placeScore(s, seat, c) + rng.next() * 0.3;
      if (v > bv) { bv = v; best = c; }
    }
    return { k: 'place', c: best };
  }

  const moves = allMoves(s, seat, level === 'hard');
  if (!moves.length) return null;
  if (level === 'easy' && rng.next() < 0.5) return moves[rng.int(moves.length)];
  const one = scored(s, seat, moves, rng).sort((a, b) => b.v - a.v);
  if (level !== 'hard') return one[0].m;

  // 어려움: 상대의 가장 좋은 대답까지
  const opp: Seat = seat === 0 ? 1 : 0;
  let best = one[0].m, bv = -Infinity;
  for (const c of one.slice(0, 12)) {
    let worst: number;
    if (c.after.phase === 'end' || c.after.turn !== opp) worst = c.v;
    else {
      worst = Infinity;
      for (const r of plainMoves(c.after, opp)) {
        const v = evaluate(play(c.after, opp, r), seat);
        if (v < worst) worst = v;
        if (worst <= bv) break; // 이미 더 좋은 후보가 있다
      }
      if (worst === Infinity) worst = c.v;
    }
    if (worst > bv) { bv = worst; best = c.m; }
  }
  return best;
}

/** 이 상태에서 AI 의 난수 (서버와 테스트 모드가 같은 수를 두게: 씨앗 + 몇 번째 수) */
export const aiRng = (s: State) => new Rng((s.seed ^ 0xa11ce ^ Math.imul(s.ply + 7, 0x85ebca6b)) >>> 0);

