/**
 * 시아상자 규칙 (소코반 규칙). 순수 함수만: 판 상태 + 방향 → 새 판 상태. 무작위 없음.
 * 같은 판 + 같은 방향 기록이면 결과가 늘 같다 → 서버(box-finish)가 기록을 처음부터 다시 돌려 확정한다.
 *
 * 판 글자: '#' 벽, ' ' 바닥, '.' 목적지, '$' 상자, '*' 목적지 위 상자, '@' 정령, '+' 목적지 위 정령.
 * 정령에서 닿지 않는 ' ' 는 판 바깥(그리지 않는 칸)이다.
 * 칸 번호 = 줄 × w + 칸.
 */
import { DIRS, MAX_H, MAX_W, type Dir } from './config.ts';

/** 칸 종류 */
export const VOID = 0, WALL = 1, FLOOR = 2;

export interface Board {
  w: number;
  h: number;
  /** 칸마다 VOID · WALL · FLOOR (목적지도 FLOOR) */
  cell: number[];
  /** 칸마다 목적지인가 */
  goal: boolean[];
  /** 목적지 칸 번호 (오름차순) */
  goals: number[];
  /** 처음 모습 (처음부터 하기용) */
  start: { player: number; boxes: number[] };
}

export interface BoxState {
  board: Board;
  player: number;
  /** 상자 칸 번호 (늘 오름차순) */
  boxes: number[];
  /** 지금까지의 걸음. 소문자 = 걷기, 대문자 = 상자 밀기. 서버로는 소문자로 보낸다 (logOf) */
  log: string;
  steps: number;
  pushes: number;
  solved: boolean;
}

export interface StepResult {
  state: BoxState;
  /** 움직였나 (벽 · 밀 수 없는 상자 · 이미 깬 판이면 false, state 는 그대로) */
  moved: boolean;
  pushed: boolean;
  /** 민 상자: 어디서 어디로 */
  box?: { from: number; to: number };
  /** 민 상자가 목적지에 들어감 / 목적지에서 나옴 */
  goalIn?: boolean;
  goalOut?: boolean;
  /** 이 걸음으로 판을 깼나 */
  solved?: boolean;
}

export class LevelError extends Error {}

const DELTA = (w: number, d: Dir) => DIRS[d][0] * w + DIRS[d][1];

/** 판 글자 줄을 읽어 처음 상태를 만든다. 모양이 이상하면 LevelError */
export function parseLevel(rows: readonly string[]): BoxState {
  const h = rows.length;
  const w = Math.max(0, ...rows.map(r => r.length));
  if (h < 3 || w < 3) throw new LevelError('too small');
  if (w > MAX_W || h > MAX_H) throw new LevelError('too big');
  const n = w * h;
  const cell = new Array<number>(n).fill(VOID);
  const goal = new Array<boolean>(n).fill(false);
  const boxes: number[] = [];
  let player = -1;
  const open: boolean[] = new Array<boolean>(n).fill(false);
  for (let r = 0; r < h; r++) {
    for (let c = 0; c < w; c++) {
      const ch = rows[r][c] ?? ' ';
      const i = r * w + c;
      switch (ch) {
        case '#': cell[i] = WALL; break;
        case ' ': open[i] = true; break;
        case '.': open[i] = true; goal[i] = true; break;
        case '$': open[i] = true; boxes.push(i); break;
        case '*': open[i] = true; goal[i] = true; boxes.push(i); break;
        case '@': open[i] = true; if (player >= 0) throw new LevelError('two players'); player = i; break;
        case '+': open[i] = true; goal[i] = true; if (player >= 0) throw new LevelError('two players'); player = i; break;
        default: throw new LevelError(`bad char ${JSON.stringify(ch)}`);
      }
    }
  }
  if (player < 0) throw new LevelError('no player');
  // 정령에서 닿는 칸 = 판 안 (상자가 있어도 지나갈 수 있다고 본다)
  const stack = [player];
  cell[player] = FLOOR;
  while (stack.length) {
    const i = stack.pop()!;
    const r = Math.floor(i / w), c = i % w;
    if (r === 0 || c === 0 || r === h - 1 || c === w - 1) throw new LevelError('open');
    for (const j of [i - w, i + w, i - 1, i + 1]) {
      if (open[j] && cell[j] === VOID) { cell[j] = FLOOR; stack.push(j); }
    }
  }
  const goals: number[] = [];
  for (let i = 0; i < n; i++) {
    if (goal[i]) { if (cell[i] !== FLOOR) throw new LevelError('goal outside'); goals.push(i); }
  }
  for (const b of boxes) if (cell[b] !== FLOOR) throw new LevelError('box outside');
  if (boxes.length === 0) throw new LevelError('no box');
  if (boxes.length !== goals.length) throw new LevelError('boxes != goals');
  boxes.sort((a, b) => a - b);
  const board: Board = { w, h, cell, goal, goals, start: { player, boxes: boxes.slice() } };
  return fresh(board);
}

function fresh(board: Board): BoxState {
  const boxes = board.start.boxes.slice();
  return { board, player: board.start.player, boxes, log: '', steps: 0, pushes: 0, solved: isSolved(board, boxes) };
}

/** 모든 상자가 목적지에 있나 */
export function isSolved(board: Board, boxes: readonly number[]): boolean {
  return boxes.every(b => board.goal[b]);
}

/** 처음부터: 그 판의 처음 모습 */
export function restart(st: BoxState): BoxState {
  return fresh(st.board);
}

/** 정령을 한 칸 움직인다. 상자가 있으면 그 너머가 비었을 때 하나만 민다. 못 가면 moved false (기록에 안 남음) */
export function step(st: BoxState, dir: Dir): StepResult {
  const { board } = st;
  if (st.solved || !(dir in DIRS)) return { state: st, moved: false, pushed: false };
  const d = DELTA(board.w, dir);
  const to = st.player + d;
  if (board.cell[to] !== FLOOR) return { state: st, moved: false, pushed: false };
  const bi = st.boxes.indexOf(to);
  if (bi < 0) {
    return {
      state: { ...st, player: to, log: st.log + dir, steps: st.steps + 1 },
      moved: true, pushed: false,
    };
  }
  const beyond = to + d;
  if (board.cell[beyond] !== FLOOR || st.boxes.includes(beyond)) return { state: st, moved: false, pushed: false };
  const boxes = st.boxes.slice();
  boxes[bi] = beyond;
  boxes.sort((a, b) => a - b);
  const solved = isSolved(board, boxes);
  return {
    state: { ...st, player: to, boxes, log: st.log + dir.toUpperCase(), steps: st.steps + 1, pushes: st.pushes + 1, solved },
    moved: true, pushed: true,
    box: { from: to, to: beyond },
    goalIn: board.goal[beyond] && !board.goal[to],
    goalOut: board.goal[to] && !board.goal[beyond],
    solved,
  };
}

export interface UndoResult {
  state: BoxState;
  undone: boolean;
  /** 되돌린 걸음 (소문자) · 상자를 되돌렸으면 그 상자가 어디서 어디로 */
  dir?: Dir;
  box?: { from: number; to: number };
}

/** 한 걸음 되돌리기 (되돌린 걸음은 기록에서도 빠진다). 깬 뒤에도 되돌릴 수 있다 */
export function undo(st: BoxState): UndoResult {
  if (!st.log) return { state: st, undone: false };
  const ch = st.log[st.log.length - 1];
  const dir = ch.toLowerCase() as Dir;
  const pushed = ch !== dir;
  const d = DELTA(st.board.w, dir);
  const prev = st.player - d;
  const log = st.log.slice(0, -1);
  if (!pushed) return { state: { ...st, player: prev, log, steps: st.steps - 1, solved: isSolved(st.board, st.boxes) }, undone: true, dir };
  const from = st.player + d;
  const boxes = st.boxes.slice();
  boxes[boxes.indexOf(from)] = st.player;
  boxes.sort((a, b) => a - b);
  return {
    state: { ...st, player: prev, boxes, log, steps: st.steps - 1, pushes: st.pushes - 1, solved: isSolved(st.board, boxes) },
    undone: true, dir, box: { from, to: st.player },
  };
}

/** 서버로 보낼 기록 ('udlr' 소문자 문자열) */
export function logOf(st: BoxState): string {
  return st.log.toLowerCase();
}

/** 처음 상태에서 방향 기록을 차례로 적용. 못 가는 걸음은 건너뛴다 (화면에서 하던 판 되살리기용; 검증은 verify.ts) */
export function replay(start: BoxState, log: string): BoxState {
  let st = restart(start);
  for (const ch of log.toLowerCase()) st = step(st, ch as Dir).state;
  return st;
}

/** 지금 상태를 판 글자 줄로 (미리 보기 · 테스트용) */
export function toRows(board: Board, player: number, boxes: readonly number[]): string[] {
  const set = new Set(boxes);
  const rows: string[] = [];
  for (let r = 0; r < board.h; r++) {
    let s = '';
    for (let c = 0; c < board.w; c++) {
      const i = r * board.w + c;
      if (board.cell[i] === WALL) s += '#';
      else if (board.cell[i] === VOID) s += ' ';
      else if (i === player) s += board.goal[i] ? '+' : '@';
      else if (set.has(i)) s += board.goal[i] ? '*' : '$';
      else s += board.goal[i] ? '.' : ' ';
    }
    rows.push(s.replace(/\s+$/, ''));
  }
  return rows;
}

/** 칸이 막혀 있나 (벽 · 판 바깥) */
const blocked = (board: Board, i: number) => board.cell[i] !== FLOOR;

/** 목적지가 아닌 구석 칸인가 (위·아래 중 하나와 왼쪽·오른쪽 중 하나가 벽) — 상자가 들어가면 다시 못 나온다 */
export function isCorner(board: Board, i: number): boolean {
  if (board.cell[i] !== FLOOR || board.goal[i]) return false;
  const { w } = board;
  return (blocked(board, i - w) || blocked(board, i + w)) && (blocked(board, i - 1) || blocked(board, i + 1));
}

/**
 * 죽은 칸: 다른 상자가 없어도 상자가 거기서 어느 목적지로도 갈 수 없는 칸 (구석과 그 구석 사이 벽 줄 등).
 * 목적지에서 거꾸로 '당겨' 닿는 칸이 산 칸이다. 풀이기 · 판 만들기에서 쓴다.
 */
export function deadSquares(board: Board): boolean[] {
  const { w, cell } = board;
  const live = new Array<boolean>(cell.length).fill(false);
  const stack = board.goals.slice();
  for (const g of stack) live[g] = true;
  while (stack.length) {
    const b = stack.pop()!;
    for (const d of [-w, w, -1, 1]) {
      // 상자 b 를 d 쪽으로 당기려면 정령이 b+d 에 서서 b+2d 로 물러나야 한다
      const to = b + d, back = b + 2 * d;
      if (cell[to] === FLOOR && cell[back] === FLOOR && !live[to]) { live[to] = true; stack.push(to); }
    }
  }
  return cell.map((k, i) => k === FLOOR && !live[i]);
}

/**
 * 막힘 알림용 (규칙에는 영향 없음): 다시는 목적지로 못 가는 상자 칸 번호.
 * mode 'corner' = 구석에 박힌 상자만 (PRD 의 단순한 경우), 'dead' = 죽은 칸 전체 (벽을 따라 갈 곳 없는 상자 포함).
 */
export function stuckBoxes(st: BoxState, mode: 'corner' | 'dead' = 'corner', dead?: boolean[]): number[] {
  if (mode === 'corner') return st.boxes.filter(b => isCorner(st.board, b));
  const ds = dead ?? deadSquares(st.board);
  return st.boxes.filter(b => ds[b]);
}
