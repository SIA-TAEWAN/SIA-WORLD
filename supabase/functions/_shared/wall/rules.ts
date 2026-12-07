/**
 * 시아벽바둑 규칙 (games/wall/PRD.md). 브라우저(테스트 모드 · 쉬움 AI)와 Edge Function wall-action 이 같이 쓴다.
 * 순수 TypeScript, Deno 규칙(.ts 확장자 import), 난수는 모두 씨앗 Rng 로.
 *
 * 판: 7×7 칸. 칸 번호 c = y * 7 + x.
 * 벽 자리(변) 84개: 세로 변(가로로 이웃한 두 칸 사이) 0..41 = y * 6 + x  (칸 (x,y) 와 (x+1,y) 사이)
 *                  가로 변(세로로 이웃한 두 칸 사이) 42..83 = 42 + y * 7 + x  (칸 (x,y) 와 (x,y+1) 사이)
 * 판 가장자리는 처음부터 벽이라 변 번호가 없다 (부술 수도 없다).
 */
import { Rng } from './rng.ts';

export const N = 7;
export const CELLS = N * N;
export const EDGES = 2 * N * (N - 1);
/** 한 차례 제한 시간 (ms) */
export const TURN_MS = 20_000;
/** 시간 초과가 이만큼 이어지면 그 사람이 진다 (자리를 비운 사람 — PRD 에 없던 것, 판이 끝없이 늘어지지 않게) */
export const MAX_TIMEOUTS = 3;
/** 규칙 버전: 같은 입력이 다른 결과를 내게 바뀌면 올린다 */
export const WALL_RULES = 2;

export type Seat = 0 | 1;
export type FirstOpt = 'random' | 'host' | 'guest';
export interface Options {
  /** 벽 부수기 (한 사람당 한 판에 한 번) */
  breaker: boolean;
  /** 선 정하기: 무작위 / 방장(자리 0) 먼저 / 상대(자리 1) 먼저 */
  first: FirstOpt;
}

export type Move =
  | { k: 'place'; c: number }
  /** p = 내 말 번호(0|1), to = 갈 칸 (1~2칸, 제자리는 안 됨 — 규칙 2), w = 세울 변, b = 먼저 부술 변 (선택) */
  | { k: 'move'; p: number; to: number; w: number; b?: number }
  /** 시간 초과 (서버 · 화면이 대신 둔다) */
  | { k: 'timeout' };

export interface Played {
  /** 둔 자리 */
  s: Seat;
  m: Move;
  /** 시간 초과로 실제로 둔 것 (place / move) */
  auto?: Move;
  /** AI 수만: 생각한 시간 (ms, 화면이 이만큼 기다렸다 보인다) */
  t?: number;
  /** AI 수만: 실수 표시 (n = 섞다가 못한 수 · r = 끌려간 반응형 수) — 같은 판에서 되풀이하지 않게 AI 가 다시 읽는다 */
  x?: 'n' | 'r';
}

export interface Result {
  score: [number, number];
  /** 이긴 자리, 무승부 null */
  winner: Seat | null;
  /** normal = 판이 닫힘, timeout = 시간 초과 MAX_TIMEOUTS 번, leave = 나감 */
  reason: 'normal' | 'timeout' | 'leave';
}

export interface State {
  rules: number;
  seed: number;
  opts: Options;
  /** '1번'(먼저 두는 사람)의 자리 */
  first: Seat;
  phase: 'place' | 'play' | 'end';
  /** pieces[자리] = [말0 칸, 말1 칸], 아직 안 놓았으면 -1 */
  pieces: [number[], number[]];
  /** 변마다 0 = 빈 곳, 1 = 자리 0 이 세움, 2 = 자리 1 이 세움 */
  walls: number[];
  /** 둘 차례 */
  turn: Seat;
  /** 놓은 말 수 (배치 단계, 0..4) */
  placed: number;
  breakUsed: [boolean, boolean];
  /** 이어진 시간 초과 수 */
  timeouts: [number, number];
  /** 몇 번째 수 (0부터, 둘 때마다 +1) */
  ply: number;
  log: Played[];
  /** 마지막 수: 움직인 말 · 세운 변 · 부순 변 (화면 강조용) */
  last: { s: Seat; from?: number; to?: number; w?: number; b?: number; c?: number } | null;
  result: Result | null;
}

export class RuleError extends Error {}

const other = (s: Seat): Seat => (s === 0 ? 1 : 0);
export const xy = (c: number) => ({ x: c % N, y: Math.floor(c / N) });

/** 칸 c 의 네 변: [오른쪽, 왼쪽, 아래, 위] — 가장자리는 -1 */
export function sidesOf(c: number): number[] {
  const { x, y } = xy(c);
  return [
    x < N - 1 ? y * (N - 1) + x : -1,
    x > 0 ? y * (N - 1) + x - 1 : -1,
    y < N - 1 ? N * (N - 1) + y * N + x : -1,
    y > 0 ? N * (N - 1) + (y - 1) * N + x : -1,
  ];
}
/** 네 변 너머의 칸 (sidesOf 와 같은 순서), 가장자리는 -1 */
export function neighborsOf(c: number): number[] {
  const { x, y } = xy(c);
  return [x < N - 1 ? c + 1 : -1, x > 0 ? c - 1 : -1, y < N - 1 ? c + N : -1, y > 0 ? c - N : -1];
}
/** 변 e 의 양쪽 칸 */
export function cellsOfEdge(e: number): [number, number] {
  if (e < N * (N - 1)) {
    const y = Math.floor(e / (N - 1));
    const x = e % (N - 1);
    return [y * N + x, y * N + x + 1];
  }
  const k = e - N * (N - 1);
  const y = Math.floor(k / N);
  const x = k % N;
  return [y * N + x, (y + 1) * N + x];
}

// 칸마다 변 · 이웃을 미리 (AI 가 자주 쓴다)
const SIDES: number[][] = Array.from({ length: CELLS }, (_, c) => sidesOf(c));
const NEIGH: number[][] = Array.from({ length: CELLS }, (_, c) => neighborsOf(c));

export function pickFirst(opts: Options, seed: number): Seat {
  if (opts.first === 'host') return 0;
  if (opts.first === 'guest') return 1;
  return (new Rng(seed ^ 0x5eed).int(2) as Seat);
}

export function newGame(opts: Options, seed: number): State {
  const first = pickFirst(opts, seed);
  return {
    rules: WALL_RULES,
    seed: seed >>> 0,
    opts: { breaker: !!opts.breaker, first: opts.first },
    first,
    phase: 'place',
    pieces: [[-1, -1], [-1, -1]],
    walls: new Array(EDGES).fill(0),
    turn: first,
    placed: 0,
    breakUsed: [false, false],
    timeouts: [0, 0],
    ply: 0,
    log: [],
    last: null,
    result: null,
  };
}

/** 배치 차례: 1번 → 2번 → 2번 → 1번 */
export function placeTurn(first: Seat, placed: number): Seat {
  return placed === 0 || placed === 3 ? first : other(first);
}

const occupied = (s: State) => {
  const o = new Array(CELLS).fill(-1);
  for (const seat of [0, 1] as const) s.pieces[seat].forEach((c) => { if (c >= 0) o[c] = seat; });
  return o as number[];
};

/** 말 p(자리 seat) 가 갈 수 있는 칸 (1~2칸, 벽 · 다른 말을 넘지 못함). 제자리는 없다 (주인 2026-12-06, 규칙 2) */
export function reach(s: State, seat: Seat, p: number, walls = s.walls): number[] {
  const from = s.pieces[seat][p];
  if (from < 0) return [];
  const occ = occupied(s);
  const seen = new Set<number>([from]);
  let front = [from];
  for (let step = 0; step < 2; step++) {
    const next: number[] = [];
    for (const c of front) {
      for (let i = 0; i < 4; i++) {
        const e = SIDES[c][i];
        const n = NEIGH[c][i];
        if (n < 0 || walls[e] || occ[n] >= 0 || seen.has(n)) continue;
        seen.add(n);
        next.push(n);
      }
    }
    front = next;
  }
  seen.delete(from);
  return [...seen];
}

/** 칸 c 옆의 빈 변 */
export function freeSides(walls: readonly number[], c: number): number[] {
  return SIDES[c].filter((e) => e >= 0 && !walls[e]);
}

/** 자리 seat 가 부술 수 있는 변 (내 말에 붙은 벽) */
export function breakable(s: State, seat: Seat): number[] {
  if (!s.opts.breaker || s.breakUsed[seat] || s.phase !== 'play') return [];
  const out = new Set<number>();
  for (const c of s.pieces[seat]) if (c >= 0) for (const e of SIDES[c]) if (e >= 0 && s.walls[e]) out.add(e);
  return [...out].sort((a, b) => a - b);
}

/** 벽 부수기 없이 둘 수 있는 수 전부 */
export function plainMoves(s: State, seat: Seat, walls = s.walls): Move[] {
  const out: Move[] = [];
  for (let p = 0; p < 2; p++) {
    for (const to of reach(s, seat, p, walls)) for (const w of freeSides(walls, to)) out.push({ k: 'move', p, to, w });
  }
  return out;
}

export function canMove(s: State, seat: Seat): boolean {
  for (let p = 0; p < 2; p++) for (const to of reach(s, seat, p)) if (freeSides(s.walls, to).length) return true;
  return false;
}

/** 칸을 벽으로 나눈 구역: region[c] = 구역 번호, sizes[구역] = 칸 수 */
export function regions(walls: readonly number[]): { region: number[]; sizes: number[] } {
  const region = new Array(CELLS).fill(-1);
  const sizes: number[] = [];
  for (let c0 = 0; c0 < CELLS; c0++) {
    if (region[c0] >= 0) continue;
    const id = sizes.length;
    let n = 0;
    const stack = [c0];
    region[c0] = id;
    while (stack.length) {
      const c = stack.pop()!;
      n++;
      for (let i = 0; i < 4; i++) {
        const e = SIDES[c][i];
        const nb = NEIGH[c][i];
        if (nb < 0 || walls[e] || region[nb] >= 0) continue;
        region[nb] = id;
        stack.push(nb);
      }
    }
    sizes.push(n);
  }
  return { region, sizes };
}

/** 지금 판의 점수와 끝났는지: 모든 말이 서로 다른 사람 말과 다른 구역에 있으면 끝 */
export function territory(s: Pick<State, 'walls' | 'pieces'>): { done: boolean; score: [number, number]; owner: number[] } {
  const { region, sizes } = regions(s.walls);
  const who = new Array(sizes.length).fill(0); // 비트: 1 = 자리 0, 2 = 자리 1
  for (const seat of [0, 1] as const) for (const c of s.pieces[seat]) if (c >= 0) who[region[c]] |= 1 << seat;
  const done = !who.some((w) => w === 3);
  const score: [number, number] = [0, 0];
  const owner = new Array(CELLS).fill(-1);
  for (let c = 0; c < CELLS; c++) {
    const w = who[region[c]];
    if (w === 1 || w === 2) owner[c] = w - 1;
  }
  sizes.forEach((n, id) => {
    if (who[id] === 1) score[0] += n;
    else if (who[id] === 2) score[1] += n;
  });
  return { done, score, owner };
}

export function clone(s: State): State {
  return {
    ...s,
    opts: { ...s.opts },
    pieces: [[...s.pieces[0]], [...s.pieces[1]]],
    walls: [...s.walls],
    breakUsed: [...s.breakUsed] as [boolean, boolean],
    timeouts: [...s.timeouts] as [number, number],
    log: [...s.log],
    last: s.last ? { ...s.last } : null,
    result: s.result ? { ...s.result, score: [...s.result.score] as [number, number] } : null,
  };
}

const isInt = (v: unknown, lo: number, hi: number): v is number => typeof v === 'number' && Number.isInteger(v) && v >= lo && v <= hi;

/** 기기 · 서버에서 온 수를 깨끗한 Move 로 (모양이 틀리면 null) */
export function cleanMove(v: unknown): Move | null {
  if (!v || typeof v !== 'object') return null;
  const m = v as Record<string, unknown>;
  if (m.k === 'place' && isInt(m.c, 0, CELLS - 1)) return { k: 'place', c: m.c };
  if (m.k === 'timeout') return { k: 'timeout' };
  if (m.k === 'move' && isInt(m.p, 0, 1) && isInt(m.to, 0, CELLS - 1) && isInt(m.w, 0, EDGES - 1)) {
    if (m.b === undefined || m.b === null) return { k: 'move', p: m.p, to: m.to, w: m.w };
    if (isInt(m.b, 0, EDGES - 1)) return { k: 'move', p: m.p, to: m.to, w: m.w, b: m.b };
  }
  return null;
}

/** 시간 초과로 대신 둘 수: 배치는 빈 칸 아무 곳, 본게임은 갈 수 있는 1~2칸 중 아무 데로 옮기고 그 칸 옆 빈 변 아무 곳 (규칙 2) */
export function autoMove(s: State): Move | null {
  const rng = new Rng((s.seed ^ Math.imul(s.ply + 1, 0x9e3779b1)) >>> 0);
  const seat = s.turn;
  if (s.phase === 'place') {
    const occ = occupied(s);
    const free = [];
    for (let c = 0; c < CELLS; c++) if (occ[c] < 0) free.push(c);
    return { k: 'place', c: free[rng.int(free.length)] };
  }
  // 제자리가 없으니 (규칙 2) 갈 수 있는 1~2칸 중 아무 데로 옮기고 그 칸 옆 빈 변 아무 곳에 벽
  const all = plainMoves(s, seat);
  return all.length ? all[rng.int(all.length)] : null;
}

function finish(s: State, reason: Result['reason'], loser?: Seat) {
  const { score } = territory(s);
  let winner: Seat | null;
  if (loser !== undefined) winner = other(loser);
  else winner = score[0] === score[1] ? null : score[0] > score[1] ? 0 : 1;
  s.phase = 'end';
  s.result = { score, winner, reason };
}

/** 차례 넘기기: 둘 수 없는 사람은 건너뛴다 */
function advance(s: State) {
  const t = territory(s);
  if (t.done) return finish(s, 'normal');
  const nxt = other(s.turn);
  if (canMove(s, nxt)) s.turn = nxt;
  else if (!canMove(s, s.turn)) finish(s, 'normal');
  // 다음 사람이 못 두면 지금 사람이 한 번 더
}

/**
 * seat 가 수 m 을 둔다 (새 상태를 돌려준다, 원래 상태는 그대로). 규칙에 맞지 않으면 RuleError.
 */
export function play(s0: State, seat: Seat, m0: Move): State {
  if (s0.phase === 'end') throw new RuleError('game over');
  if (s0.turn !== seat) throw new RuleError('not your turn');
  const s = clone(s0);
  let m = m0;
  let auto: Move | undefined;
  if (m.k === 'timeout') {
    const a = autoMove(s);
    s.timeouts[seat]++;
    if (s.timeouts[seat] >= MAX_TIMEOUTS || !a) {
      s.log.push({ s: seat, m: m0 });
      s.ply++;
      finish(s, 'timeout', seat);
      return s;
    }
    m = auto = a;
  } else {
    s.timeouts[seat] = 0;
  }

  if (s.phase === 'place') {
    if (m.k !== 'place') throw new RuleError('place first');
    if (occupied(s)[m.c] >= 0) throw new RuleError('cell taken');
    const p = s.pieces[seat].indexOf(-1);
    if (p < 0) throw new RuleError('all placed');
    s.pieces[seat][p] = m.c;
    s.placed++;
    s.last = { s: seat, c: m.c };
    s.log.push(auto ? { s: seat, m: m0, auto } : { s: seat, m });
    s.ply++;
    if (s.placed >= 4) {
      s.phase = 'play';
      s.turn = s.first;
      // 놓자마자 서로 나뉘어 있을 수는 없다 (벽이 없으니 판 전체가 한 구역)
      if (!canMove(s, s.turn)) advance(s);
    } else {
      s.turn = placeTurn(s.first, s.placed);
    }
    return s;
  }

  if (m.k !== 'move') throw new RuleError('move required');
  if (m.b !== undefined) {
    if (!breakable(s, seat).includes(m.b)) throw new RuleError('cannot break');
    s.walls[m.b] = 0;
    s.breakUsed[seat] = true;
  }
  const from = s.pieces[seat][m.p];
  if (!reach(s, seat, m.p).includes(m.to)) throw new RuleError('cannot reach');
  if (!freeSides(s.walls, m.to).includes(m.w)) throw new RuleError('bad wall');
  s.pieces[seat][m.p] = m.to;
  s.walls[m.w] = seat + 1;
  s.last = { s: seat, from, to: m.to, w: m.w, ...(m.b !== undefined ? { b: m.b } : {}) };
  s.log.push(auto ? { s: seat, m: m0, auto } : { s: seat, m });
  s.ply++;
  advance(s);
  return s;
}

/** seat 가 나갔다: 상대 승 */
export function resign(s0: State, seat: Seat): State {
  const s = clone(s0);
  if (s.phase === 'end') return s;
  finish(s, 'leave', seat);
  return s;
}

/** 저장된 JSON 을 State 로 (모양이 틀리면 RuleError) — 서버가 기록을 다시 돌려 확인하는 데 쓴다 */
export function replay(opts: Options, seed: number, log: readonly Played[]): State {
  let s = newGame(opts, seed);
  for (const p of log) s = play(s, p.s, p.m);
  return s;
}
