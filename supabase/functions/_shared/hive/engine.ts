/**
 * 시아벌집 규칙 (PRD 2). 순수 함수 · 무작위 없음: 같은 판 + 같은 내 수 목록이면 결과가 늘 같다 (서버 다시 돌리기의 바탕).
 *
 * 한 턴 = 내 수 하나 (step):
 *   1. 내 캐릭터 하나가 맞닿은 빈 칸으로 한 칸.
 *   2. 옮긴 그 캐릭터 둘레 6칸의 요괴(일반 · 돌장승 · 도깨비불)를 모두 쓰러뜨리고 그 칸들을 내 편으로 (연쇄 없음).
 *   3. 요괴가 0이면 깸.
 *   4. 요괴 하나가 한 칸 (foeMove: 정해진 순서, 아래), 옮긴 요괴 둘레의 내 편을 모두 요괴(일반)로 (연쇄 없음).
 *   5. 내 편 0 → 실패 'wiped' · 최대 턴 → 'time' · 내가 움직일 수 없음 → 'stuck'.
 *
 * 요괴 AI (foeMove) — 후보는 일반 요괴 · 도깨비불의 '맞닿은 빈 칸으로 한 칸' 전부 (돌장승은 움직이지 않는다):
 *   1. 뺏을 수 있으면: 뺏는 내 편 수가 가장 많은 수 → 같으면 옮긴 뒤 내가 다음 차례에 한 번에 되뺏을 수 있는 요괴 수(bestCapture)가 적은 수.
 *   2. 없으면 다가오기: 일반 요괴는 옮긴 칸이 내 다음 차례에 바로 잡히지 않는 수 중 가장 가까운 내 편과의 거리가 줄어드는 수
 *      (거리 = 벌집 칸 거리, 바위 · 판 밖을 따지지 않는 곧은 거리). 도깨비불은 위험해도 · 줄지 않아도 늘 움직인다.
 *      거리가 가장 많이 줄어드는 수 (도깨비불이 거리를 늘리는 수는 가장 뒤).
 *   3. 둘 다 없으면 쉰다 (null).
 *   같은 점수면 요괴 번호(칸 번호)가 작은 순 → 방향 순서(DIR_KEYS: 오른쪽부터 시계 방향) 순으로 첫 번째.
 * Deno 규칙: 상대 경로 + .ts 확장자.
 */
import { DIR_KEYS, EVEN_STEPS, ODD_STEPS, MAX_H, MAX_W, type Dir } from './config.ts';

/** 칸 내용 */
export const OFF = 0, EMPTY = 1, ALLY = 2, FOE = 3, TOTEM = 4, WISP = 5, ROCK = 6;
export type Cell = typeof OFF | typeof EMPTY | typeof ALLY | typeof FOE | typeof TOTEM | typeof WISP | typeof ROCK;

const CHAR: Record<string, Cell> = { ' ': OFF, '.': EMPTY, A: ALLY, y: FOE, s: TOTEM, w: WISP, '#': ROCK };
export const CHAR_OF: Record<Cell, string> = { [OFF]: ' ', [EMPTY]: '.', [ALLY]: 'A', [FOE]: 'y', [TOTEM]: 's', [WISP]: 'w', [ROCK]: '#' } as Record<Cell, string>;

export const isFoe = (c: number) => c === FOE || c === TOTEM || c === WISP;
/** 스스로 움직이는 요괴 */
export const isMover = (c: number) => c === FOE || c === WISP;

/** 판 모양 (판마다 한 번 만들어 같이 쓴다) */
export interface Geo {
  w: number;
  h: number;
  /** nb[칸 * 6 + 방향] = 이웃 칸 번호 (판 밖 · 판 아님 → -1) */
  nb: Int16Array;
  /** 큐브 좌표 (거리) */
  qx: Int16Array;
  qz: Int16Array;
}

export type Reason = 'wiped' | 'stuck' | 'time';

export interface HiveState {
  geo: Geo;
  /** 칸 내용 (길이 w × h) — 바꾸지 않는다 (step 이 새 배열을 만든다) */
  cells: readonly number[];
  /** 둔 턴 수 */
  turn: number;
  maxTurns: number;
  status: 'play' | 'won' | 'lost';
  reason: Reason | null;
}

export interface Move { from: number; dir: number }

export interface FoeMove { from: number; to: number; took: number[] }

/** 한 턴의 일 (화면 연출) */
export interface TurnEvents {
  from: number;
  to: number;
  /** 내가 뺏은 칸 (요괴 → 내 편) */
  took: number[];
  /** 요괴 수 (쉬었거나 내가 깼으면 null) */
  foe: FoeMove | null;
}

export class LevelError extends Error {}

/** 판 글자 줄 → 처음 상태 */
export function parseLevel(rows: readonly string[], maxTurns: number): HiveState {
  const h = rows.length;
  const w = Math.max(0, ...rows.map(r => r.length));
  if (h < 1 || h > MAX_H || w < 1 || w > MAX_W) throw new LevelError('size');
  const cells: number[] = [];
  for (const r of rows) {
    for (let c = 0; c < w; c++) {
      const v = CHAR[r[c] ?? ' '];
      if (v === undefined) throw new LevelError('char');
      cells.push(v);
    }
  }
  return { geo: makeGeo(w, h, cells), cells, turn: 0, maxTurns, status: 'play', reason: null };
}

export function makeGeo(w: number, h: number, cells: readonly number[]): Geo {
  const nb = new Int16Array(w * h * 6).fill(-1);
  const qx = new Int16Array(w * h), qz = new Int16Array(w * h);
  for (let r = 0; r < h; r++) {
    for (let c = 0; c < w; c++) {
      const i = r * w + c;
      qx[i] = c - ((r - (r & 1)) >> 1);
      qz[i] = r;
      if (cells[i] === OFF) continue;
      const steps = r & 1 ? ODD_STEPS : EVEN_STEPS;
      for (let d = 0; d < 6; d++) {
        const rr = r + steps[d][0], cc = c + steps[d][1];
        if (rr < 0 || rr >= h || cc < 0 || cc >= w) continue;
        const j = rr * w + cc;
        if (cells[j] !== OFF) nb[i * 6 + d] = j;
      }
    }
  }
  return { w, h, nb, qx, qz };
}

/** 벌집 칸 거리 */
export function hexDist(g: Geo, a: number, b: number): number {
  const dx = g.qx[a] - g.qx[b], dz = g.qz[a] - g.qz[b];
  return (Math.abs(dx) + Math.abs(dz) + Math.abs(dx + dz)) / 2;
}

export const neighbor = (g: Geo, i: number, d: number): number => g.nb[i * 6 + d];

/** 두 칸이 맞닿았으면 그 방향 (아니면 -1) */
export function dirTo(g: Geo, from: number, to: number): number {
  for (let d = 0; d < 6; d++) if (g.nb[from * 6 + d] === to) return d;
  return -1;
}

export const count = (cells: readonly number[], pred: (c: number) => boolean) => { let n = 0; for (const c of cells) if (pred(c)) n++; return n; };
export const allyCount = (s: Pick<HiveState, 'cells'>) => count(s.cells, c => c === ALLY);
export const foeCount = (s: Pick<HiveState, 'cells'>) => count(s.cells, isFoe);

/** 칸 i 둘레에서 pred 를 만족하는 칸들 */
function around(g: Geo, cells: readonly number[], i: number, pred: (c: number) => boolean): number[] {
  const out: number[] = [];
  for (let d = 0; d < 6; d++) { const j = g.nb[i * 6 + d]; if (j >= 0 && pred(cells[j])) out.push(j); }
  return out;
}

/** 내 수 하나로 뺏을 요괴 칸 (to 로 들어갔을 때) */
export const takesAt = (g: Geo, cells: readonly number[], to: number) => around(g, cells, to, isFoe);

/** 지금 둘 수 있는 내 수 전부 (칸 번호 순 → 방향 순) */
export function legalMoves(s: Pick<HiveState, 'geo' | 'cells'>): Move[] {
  const out: Move[] = [];
  const { geo: g, cells } = s;
  for (let i = 0; i < cells.length; i++) {
    if (cells[i] !== ALLY) continue;
    for (let d = 0; d < 6; d++) { const j = g.nb[i * 6 + d]; if (j >= 0 && cells[j] === EMPTY) out.push({ from: i, dir: d }); }
  }
  return out;
}

function hasMove(g: Geo, cells: readonly number[]): boolean {
  for (let i = 0; i < cells.length; i++) {
    if (cells[i] !== ALLY) continue;
    for (let d = 0; d < 6; d++) { const j = g.nb[i * 6 + d]; if (j >= 0 && cells[j] === EMPTY) return true; }
  }
  return false;
}

/** 내가 한 수로 한 번에 뺏을 수 있는 요괴 수의 최댓값 (내 편이 맞닿은 빈 칸마다 둘레 요괴 수) */
export function bestCapture(g: Geo, cells: readonly number[]): number {
  let best = 0;
  for (let e = 0; e < cells.length; e++) {
    if (cells[e] !== EMPTY) continue;
    let ally = false, foes = 0;
    for (let d = 0; d < 6; d++) {
      const j = g.nb[e * 6 + d];
      if (j < 0) continue;
      const c = cells[j];
      if (c === ALLY) ally = true; else if (isFoe(c)) foes++;
    }
    if (ally && foes > best) best = foes;
  }
  return best;
}

/** 칸 t 의 요괴를 내가 다음 차례에 잡을 수 있나 (t 에 맞닿은 빈 칸 중 내 편이 맞닿은 칸이 있나) */
function exposed(g: Geo, cells: readonly number[], t: number): boolean {
  for (let d = 0; d < 6; d++) {
    const e = g.nb[t * 6 + d];
    if (e < 0 || cells[e] !== EMPTY) continue;
    for (let k = 0; k < 6; k++) { const j = g.nb[e * 6 + k]; if (j >= 0 && cells[j] === ALLY) return true; }
  }
  return false;
}

function nearestAlly(g: Geo, cells: readonly number[], i: number): number {
  let best = 1e9;
  for (let j = 0; j < cells.length; j++) if (cells[j] === ALLY) { const d = hexDist(g, i, j); if (d < best) best = d; }
  return best;
}

/** 요괴가 둘 수 (위 규칙 1~3). 쉬면 null */
export function foeMove(g: Geo, cells: readonly number[]): FoeMove | null {
  // 점수: [갈래(2 뺏기 · 1 다가오기), 첫째, 둘째] — 사전 순으로 큰 것, 같으면 먼저 본 것
  let best: FoeMove | null = null;
  let bk = [0, 0, 0];
  const better = (k: number[]) => k[0] > bk[0] || (k[0] === bk[0] && (k[1] > bk[1] || (k[1] === bk[1] && k[2] > bk[2])));
  for (let f = 0; f < cells.length; f++) {
    const kind = cells[f];
    if (!isMover(kind)) continue;
    let before = -1;
    for (let d = 0; d < 6; d++) {
      const t = g.nb[f * 6 + d];
      if (t < 0 || cells[t] !== EMPTY) continue;
      const took = around(g, cells, t, c => c === ALLY);
      let k: number[];
      if (took.length > 0) {
        const after = applyFoe(cells, f, t, took);
        k = [2, took.length, -bestCapture(g, after)];
      } else {
        if (before < 0) before = nearestAlly(g, cells, f);
        const red = before - nearestAlly(g, cells, t);
        if (kind === WISP) k = [1, red, 0];
        else {
          if (red <= 0) continue;
          const moved = cells.slice(); moved[f] = EMPTY; moved[t] = kind;
          if (exposed(g, moved, t)) continue;
          k = [1, red, 0];
        }
      }
      if (!best || better(k)) { best = { from: f, to: t, took }; bk = k; }
    }
  }
  return best;
}

function applyFoe(cells: readonly number[], f: number, t: number, took: readonly number[]): number[] {
  const out = cells.slice();
  out[t] = out[f];
  out[f] = EMPTY;
  for (const j of took) out[j] = FOE;
  return out;
}

/** 이 수가 둘 수 있는 수인가 */
export function canMove(s: HiveState, m: Move): boolean {
  if (s.status !== 'play' || !Number.isInteger(m.from) || m.from < 0 || m.from >= s.cells.length || s.cells[m.from] !== ALLY) return false;
  if (!Number.isInteger(m.dir) || m.dir < 0 || m.dir > 5) return false;
  const t = s.geo.nb[m.from * 6 + m.dir];
  return t >= 0 && s.cells[t] === EMPTY;
}

/** 한 턴 (내 수 + 요괴 수). 못 두는 수면 null */
export function step(s: HiveState, m: Move): { state: HiveState; events: TurnEvents } | null {
  if (!canMove(s, m)) return null;
  const g = s.geo;
  const to = g.nb[m.from * 6 + m.dir];
  const cells = s.cells.slice();
  cells[to] = ALLY;
  cells[m.from] = EMPTY;
  const took = around(g, cells, to, isFoe);
  for (const j of took) cells[j] = ALLY;
  const turn = s.turn + 1;
  const events: TurnEvents = { from: m.from, to, took, foe: null };
  if (count(cells, isFoe) === 0) return { state: { ...s, cells, turn, status: 'won', reason: null }, events };
  const fm = foeMove(g, cells);
  let next = cells;
  if (fm) { next = applyFoe(cells, fm.from, fm.to, fm.took); events.foe = fm; }
  let status: HiveState['status'] = 'play';
  let reason: Reason | null = null;
  if (count(next, c => c === ALLY) === 0) { status = 'lost'; reason = 'wiped'; }
  else if (turn >= s.maxTurns) { status = 'lost'; reason = 'time'; }
  else if (!hasMove(g, next)) { status = 'lost'; reason = 'stuck'; }
  return { state: { ...s, cells: next, turn, status, reason }, events };
}

/** 내가 to 로 들어가면 다음 요괴 차례에 내 편을 뺏기나 (빨간 테두리. 깨는 수면 false) */
export function isDanger(s: HiveState, m: Move): boolean {
  if (!canMove(s, m)) return false;
  const g = s.geo;
  const to = g.nb[m.from * 6 + m.dir];
  const cells = s.cells.slice();
  cells[to] = ALLY;
  cells[m.from] = EMPTY;
  for (const j of around(g, cells, to, isFoe)) cells[j] = ALLY;
  if (count(cells, isFoe) === 0) return false;
  const fm = foeMove(g, cells);
  return !!fm && fm.took.length > 0;
}

/** 처음 상태의 내 편 · 요괴 · 빈 칸이 맞는 판인가 (판 만들기 · 시험) */
export function checkLevel(s: HiveState): string | null {
  if (allyCount(s) < 1) return 'no ally';
  if (foeCount(s) < 1) return 'no foe';
  if (!hasMove(s.geo, s.cells)) return 'stuck';
  return null;
}

// ---------- 기록 ----------

/** 수 하나 = 출발 칸 번호 + 방향 글자 ('12a'), 쉼표로 묶는다 */
export const moveText = (m: Move) => `${m.from}${DIR_KEYS[m.dir]}`;
export const logOf = (moves: readonly Move[]) => moves.map(moveText).join(',');

const MOVE_RE = /^(\d{1,2})([a-f])$/;
/** 기록 글자 → 수 목록 (모양이 틀리면 null) */
export function parseMoves(log: string): Move[] | null {
  if (log === '') return [];
  const out: Move[] = [];
  for (const p of log.split(',')) {
    const m = MOVE_RE.exec(p);
    if (!m) return null;
    out.push({ from: Number(m[1]), dir: DIR_KEYS.indexOf(m[2] as Dir) });
  }
  return out;
}

/** 상태 열쇠 (풀이기) */
export const keyOf = (cells: readonly number[]) => String.fromCharCode(...cells.map(c => 48 + c));
