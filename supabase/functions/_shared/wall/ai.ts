/**
 * 시아벽바둑 AI (쉬움 · 보통 · 어려움 — 시아탱크와 같은 세 단계).
 * 같은 상태 + 같은 Rng 면 같은 수 (서버 wall-action 이 AI 판을 돌린다). AI 수는 서버가 그때그때 두고 기록(log)에 남으므로
 * AI 를 바꿔도 기록 다시 돌리기(replay)는 그대로다 — WALL_RULES 는 올리지 않는다 (AI 판본은 WALL_AI, 2 = 사람처럼).
 *
 * 평가: 내 말과 상대 말에서 벽을 피해 걸어간 거리를 재서, 더 가까운 사람의 칸으로 센다 (보로노이 영역).
 *       판이 끝났으면 실제 점수로 크게 (이기면 +1000). 초반(벽 8개 전)에는 말이 갈 수 있는 칸 수(움직일 틈)를 조금 더 본다.
 *
 * 사람처럼 (AI 판본 2, 2026-12-07):
 *   - 후보 수를 모두 평가하고, 가장 좋은 수와 점수 차가 `margin` 안인 후보들 가운데 덜 좋은 수일수록 드물게 섞어 고른다
 *     (난이도별 온도: 쉬움 넓게 · 보통 조금 · 어려움 거의 최선).
 *   - 초반: 정석처럼 가운데 · 두 말을 벌려 자리 잡기 (배치) + 움직일 틈. 중반: 영역 싸움 (보로노이). 끝: 이기며 닫는 수가 있으면
 *     꼭 둔다 (쉬움은 가끔 놓친다), 보통 · 어려움은 지면서 닫히는 수를 피한다.
 *   - 가끔 상대가 방금 둔 곳 가까이에서 받아치는 수 (반응형, 점수 차가 크면 안 한다).
 *   - 같은 판에서 같은 실수를 되풀이하지 않는다: AI 가 최선보다 눈에 띄게 못한 수를 두면 기록에 표시(`x`)를 남기고,
 *     그 표시가 쌓일수록 온도 · 반응형 수가 줄어든다. 방금 떠난 칸으로 말을 되돌리는 왔다 갔다도 피한다.
 *   - 생각하는 시간 `think` (0.5~2초, 수가 어려울수록 · 비슷한 후보가 많을수록 길게): 서버가 기록에 남기고 (`t`) 화면이 그만큼 기다렸다 보인다.
 * 쉬움: 한 수 앞만, 넓게 섞기 · 반응형 많이. 보통: 한 수 앞, 조금 섞기. 어려움: 좋은 후보 16개마다 상대의 가장 좋은 대답까지 (두 수 앞),
 *       벽 부수기도 후보에 넣는다.
 */
import { Rng } from './rng.ts';
import {
  CELLS, N, breakable, neighborsOf, play, plainMoves, sidesOf, type Move, type Played, type Seat, type State,
} from './rules.ts';

export type Level = 'easy' | 'normal' | 'hard';
export const LEVELS: readonly Level[] = ['easy', 'normal', 'hard'];
/** AI 판본 (기록에 남는 수는 그대로라 규칙 판본과 따로) */
export const WALL_AI = 2;

const SIDES: number[][] = Array.from({ length: CELLS }, (_, c) => sidesOf(c));
const NEIGH: number[][] = Array.from({ length: CELLS }, (_, c) => neighborsOf(c));

/** 난이도별 성격 */
export const STYLE: Record<Level, {
  /** 최선과 이만큼(칸) 차이 나는 수까지 섞어 고른다 */
  margin: number;
  /** 상대 수 가까이에서 받아칠 확률 (%) · 그때 허용하는 점수 차 */
  reactPct: number;
  reactMargin: number;
  /** 이기며 닫는 수를 둘 확률 (%) */
  finishPct: number;
  /** 지면서 닫히는 수를 피하는가 */
  avoidLoss: boolean;
  /** 두 수 앞 (상대 대답) 을 보는 후보 수 (0 = 한 수 앞만) */
  look: number;
  /** 생각 시간 기본 (ms) */
  thinkBase: number;
  /** 섞을 때 최선 쪽으로 쏠리는 정도 (1 = 고르게 … 3 = 최선 쪽) */
  sharp: number;
  /** 덜렁이 수 (%): 크게 못하지 않은 수 아무거나 · 그때 허용하는 점수 차 */
  carelessPct: number;
  carelessMargin: number;
  /** 실수 표시 하나마다 온도가 줄어드는 정도 */
  learn: number;
}> = {
  easy: { margin: 10, reactPct: 30, reactMargin: 8, finishPct: 70, avoidLoss: false, look: 0, thinkBase: 650, sharp: 1, carelessPct: 65, carelessMargin: 30, learn: 0.1 },
  normal: { margin: 1.5, reactPct: 14, reactMargin: 2, finishPct: 100, avoidLoss: true, look: 0, thinkBase: 800, sharp: 3, carelessPct: 0, carelessMargin: 0, learn: 0.5 },
  hard: { margin: 0.6, reactPct: 6, reactMargin: 1, finishPct: 100, avoidLoss: true, look: 16, thinkBase: 950, sharp: 3, carelessPct: 0, carelessMargin: 0, learn: 1 },
};
/** 이만큼(칸) 넘게 최선보다 못한 수 = 실수 (기록에 x 표시) */
const SLIP = 1.5;
export const THINK_MIN = 500;
export const THINK_MAX = 2000;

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

const wallCount = (s: State) => s.walls.reduce((n, w) => n + (w ? 1 : 0), 0);
/** 초반 (정석 자리 잡기): 벽이 아직 적을 때 */
const opening = (s: State) => s.phase === 'play' && wallCount(s) < 8;

/** 두 칸 안에 갈 수 있는 칸 수 (움직일 틈) */
function room(s: State, seat: Seat): number {
  let n = 0;
  for (const c of s.pieces[seat]) {
    if (c < 0) continue;
    const d = dist(s.walls, [c]);
    for (let i = 0; i < CELLS; i++) if (d[i] > 0 && d[i] <= 2) n++;
  }
  return n;
}

/** 배치: 가운데에 가깝고 상대 말과 떨어진 칸, 내 두 말끼리도 떨어지게 (정석) */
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

/** 기록을 따라 말마다 지난 자리들 (왔다 갔다 피하기) — prev[p] = 말 p 가 지금 칸에 오기 바로 전 칸 */
function prevCells(s: State, seat: Seat): number[] {
  const at: [number[], number[]] = [[-1, -1], [-1, -1]];
  const prev = [-1, -1];
  for (const L of s.log) {
    const m = L.auto ?? L.m;
    if (m.k === 'place') {
      const p = at[L.s].indexOf(-1);
      if (p >= 0) at[L.s][p] = m.c;
    } else if (m.k === 'move') {
      if (L.s === seat) prev[m.p] = at[L.s][m.p];
      at[L.s][m.p] = m.to;
    }
  }
  return prev;
}

/** 상대가 방금 둔 곳 (말이 간 칸 · 세운 벽 양쪽 칸) 가까이인가 */
function nearLast(s: State, seat: Seat, m: Move): boolean {
  const L = s.last;
  if (!L || L.s === seat || m.k !== 'move') return false;
  const spots: number[] = [];
  if (L.to !== undefined) spots.push(L.to);
  if (L.w !== undefined) {
    const [a, b] = edgeCells(L.w);
    spots.push(a, b);
  }
  const tx = m.to % N, ty = Math.floor(m.to / N);
  return spots.some((c) => Math.abs((c % N) - tx) + Math.abs(Math.floor(c / N) - ty) <= 2);
}
function edgeCells(e: number): [number, number] {
  if (e < N * (N - 1)) {
    const y = Math.floor(e / (N - 1));
    const x = e % (N - 1);
    return [y * N + x, y * N + x + 1];
  }
  const k = e - N * (N - 1);
  return [Math.floor(k / N) * N + (k % N), (Math.floor(k / N) + 1) * N + (k % N)];
}

/** 이 판에서 seat(AI) 가 이미 한 실수 수 (기록의 x 표시) */
function slipsOf(s: State, seat: Seat): { noise: number; react: number } {
  let noise = 0, react = 0;
  for (const L of s.log as readonly Played[]) {
    if (L.s !== seat) continue;
    if (L.x === 'n') noise++;
    else if (L.x === 'r') react++;
  }
  return { noise, react };
}

interface Cand { m: Move; v: number; after: State; ends: -1 | 0 | 1; bonus: number }

/** 섞어 고르기: best 와 margin 안의 후보 중, 가까울수록 자주 */
function soft(c: Cand[], margin: number, rng: Rng, sharp = 3): Cand {
  let best = c[0];
  for (const x of c) if (x.v > best.v) best = x;
  if (margin <= 0) return best;
  const pool = c.filter((x) => x.v >= best.v - margin);
  const w = pool.map((x) => {
    const k = (margin - (best.v - x.v)) / margin; // 1 = 최선 … 0 = 끝자락
    let w = 1;
    for (let i = 0; i < sharp; i++) w *= k; // k^sharp (곱셈만)
    return w + 0.002;
  });
  let r = rng.next() * w.reduce((n, x) => n + x, 0);
  for (let i = 0; i < pool.length; i++) {
    r -= w[i];
    if (r <= 0) return pool[i];
  }
  return pool[pool.length - 1];
}

export interface Decision {
  move: Move;
  /** 생각하는 시간 (ms, 화면이 이만큼 기다렸다 보인다) */
  think: number;
  /** 실수로 남길 표시: n = 섞다가 못한 수 · r = 끌려간 반응형 수 */
  slip?: 'n' | 'r';
}

const clampThink = (ms: number) => Math.max(THINK_MIN, Math.min(THINK_MAX, Math.round(ms)));

/** seat 가 둘 수와 생각 시간 (둘 수 없으면 null) */
export function decideMove(s: State, seat: Seat, level: Level, rng: Rng): Decision | null {
  if (s.phase === 'end' || s.turn !== seat) return null;
  const st = STYLE[level];
  if (s.phase === 'place') {
    const taken = new Set([...s.pieces[0], ...s.pieces[1]]);
    const cands: Cand[] = [];
    // 배치는 정석: 쉬움일수록 덜 꼼꼼하게 (흔들림이 크다)
    const shake = level === 'easy' ? 3 : level === 'normal' ? 0.8 : 0.3;
    for (let c = 0; c < CELLS; c++) if (!taken.has(c)) cands.push({ m: { k: 'place', c }, v: placeScore(s, seat, c) + rng.next() * shake, after: s, ends: 0, bonus: 0 });
    const pick = soft(cands, level === 'easy' ? 2 : 0, rng);
    return { move: pick.m, think: clampThink(THINK_MIN + rng.int(400)) };
  }

  const moves = allMoves(s, seat, level === 'hard');
  if (!moves.length) return null;
  const opp: Seat = seat === 0 ? 1 : 0;
  const early = opening(s);
  const prev = prevCells(s, seat);
  const slips = slipsOf(s, seat);
  const one: Cand[] = moves.map((m) => {
    const after = play(s, seat, m);
    const ends: Cand['ends'] = after.phase === 'end' ? (after.result?.winner === seat ? 1 : after.result?.winner === opp ? -1 : 0) : 0;
    // 같은 점수끼리는 씨앗에 따라 고르게 (작은 흔들림)
    let bonus = rng.next() * 0.01;
    if (after.phase !== 'end') {
      if (early) bonus += (room(after, seat) - room(after, opp)) * 0.15;
      // 방금 떠난 칸으로 되돌아가기 (왔다 갔다) 는 덜
      if (m.k === 'move' && prev[m.p] === m.to) bonus -= 0.8;
    }
    return { m, v: evaluate(after, seat) + bonus, after, ends, bonus };
  }).sort((a, b) => b.v - a.v);

  // 끝내기: 이기며 닫는 수
  const wins = one.filter((c) => c.ends === 1);
  if (wins.length && rng.int(100) < st.finishPct) return { move: wins[0].m, think: clampThink(THINK_MIN + rng.int(250)) };
  if (one.length === 1) return { move: one[0].m, think: clampThink(THINK_MIN + rng.int(200)) };

  // 두 수 앞 (어려움): 좋은 후보마다 상대의 가장 좋은 대답
  let cands = one;
  if (st.look > 0) {
    cands = one.slice(0, st.look).map((c) => {
      if (c.after.phase === 'end' || c.after.turn !== opp) return c;
      let worst = Infinity;
      for (const r of plainMoves(c.after, opp)) {
        const v = evaluate(play(c.after, opp, r), seat);
        if (v < worst) worst = v;
      }
      return worst === Infinity ? c : { ...c, v: worst + c.bonus };
    }).sort((a, b) => b.v - a.v);
  }
  // 지면서 닫히는 수는 피한다 (다른 수가 있으면)
  if (st.avoidLoss) {
    const safe = cands.filter((c) => c.ends !== -1);
    if (safe.length) cands = safe;
  }
  const best = cands[0];

  // 같은 실수를 되풀이하지 않게: 표시가 쌓일수록 덜 섞고 덜 끌려간다
  const margin = st.margin / (1 + st.learn * slips.noise);
  const reactPct = Math.trunc(st.reactPct / (1 + 4 * st.learn * slips.react));
  let pick: Cand | null = null;
  let kind: 'n' | 'r' = 'n';
  // 덜렁이 수 (쉬움): 크게 손해 보지 않는 수 아무거나 — 처음 하는 사람이 이길 틈
  const carelessPct = Math.trunc(st.carelessPct / (1 + st.learn * slips.noise));
  if (carelessPct > 0 && rng.int(100) < carelessPct) {
    const ok = cands.filter((c) => c.v >= best.v - st.carelessMargin);
    pick = ok[rng.int(ok.length)];
  }
  if (!pick && reactPct > 0 && s.last && s.last.s === opp && rng.int(100) < reactPct) {
    const near = cands.filter((c) => nearLast(s, seat, c.m) && c.v >= best.v - st.reactMargin);
    if (near.length) {
      pick = soft(near, Math.min(margin, 1), rng);
      kind = 'r';
    }
  }
  if (!pick) pick = soft(cands, margin, rng, st.sharp);

  // 생각 시간: 비슷한 후보가 많을수록 · 어려움일수록 길게
  const close = cands.filter((c) => c.v >= best.v - 1).length;
  const think = clampThink(st.thinkBase + Math.min(700, (close - 1) * 70) + (early ? -150 : 0) + rng.int(300));
  const slipped = best.v - pick.v > SLIP;
  return slipped ? { move: pick.m, think, slip: kind } : { move: pick.m, think };
}

/** seat 가 둘 수 (둘 수 없으면 null) */
export function decide(s: State, seat: Seat, level: Level, rng: Rng): Move | null {
  return decideMove(s, seat, level, rng)?.move ?? null;
}

/** 이 상태에서 AI 의 난수 (서버와 테스트 모드가 같은 수를 두게: 씨앗 + 몇 번째 수) */
export const aiRng = (s: State) => new Rng((s.seed ^ 0xa11ce ^ Math.imul(s.ply + 7, 0x85ebca6b)) >>> 0);
