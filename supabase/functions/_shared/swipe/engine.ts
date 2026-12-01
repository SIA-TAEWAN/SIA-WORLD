/**
 * 시아스와이프 판 규칙 (순수 함수): 판 상태 + 미는 방향 → 새 판 상태. 규칙은 Threes! 와 같다.
 * 무작위는 상태 안의 시드 Rng(rng)로만 → 같은 시드 + 같은 방향 기록이면 결과가 항상 같다 (서버 swipe-finish 가 다시 돌려 확인).
 * '다음 타일'은 미리 뽑아 둔다 (화면 위 미리 보기). Deno 규칙: 상대 경로 + .ts 확장자.
 */
import { BONUS, DECK, SCORE_BASE, SIZE, START_TILES, type Dir } from './config.ts';
import { nextRandom, seedState } from './rng.ts';

export interface SwipeState {
  /** 판: SIZE×SIZE 칸 (줄 × SIZE + 칸), 0 = 빈 칸, 그 밖에는 숫자 (1 · 2 · 3 · 6 · 12 …) */
  board: number[];
  /** 카드 묶음에 남은 카드 (앞에서부터 뽑는다) */
  deck: number[];
  /** 다음에 들어올 타일 (미리 뽑아 둠) */
  next: number;
  /** 다음 타일이 보너스면 그때 나올 수 있던 가장 큰 숫자 (미리 보기 '+6~24' 용), 아니면 0 */
  nextHi: number;
  /** Rng 상태 */
  rng: number;
  /** 민 횟수 */
  moves: number;
  /** 지금 판 점수 (판에 있는 타일로만) */
  score: number;
  /** 판의 가장 큰 숫자 */
  maxTile: number;
  /** 보너스 타일이 나온 횟수 */
  bonuses: number;
  over: boolean;
}

/** 한 번 밀 때 타일 하나가 한 일 (화면 연출용. 규칙에는 쓰지 않는다) */
export interface Slide {
  from: number;
  to: number;
  /** 움직인 타일 숫자 */
  v: number;
  /** 앞 타일과 합쳐졌으면 합친 뒤 숫자 */
  merged?: number;
}

export interface MoveEvent {
  dir: Dir;
  /** 움직인 타일 (제자리 타일은 없음) */
  slides: Slide[];
  /** 합쳐진 칸과 새 숫자 */
  merges: { at: number; v: number }[];
  /** 새 타일이 들어온 칸 · 숫자 · 보너스였나 */
  spawn: { at: number; v: number; bonus: boolean };
  /** 움직인 줄 번호 */
  lines: number[];
  over: boolean;
}

export class MoveError extends Error {}

const N = SIZE * SIZE;
const ALL: Dir[] = [0, 1, 2, 3];

/** 1 + 2 = 3, 3 이상은 같은 수끼리 */
export function canMerge(a: number, b: number): boolean {
  if (!a || !b) return false;
  if (a + b === 3) return a !== b;
  return a >= 3 && a === b;
}

/** 방향 d 로 밀 때 줄 l 의 칸들 (미는 쪽 끝부터) */
export function lineCells(d: Dir, l: number): number[] {
  const out: number[] = [];
  for (let k = 0; k < SIZE; k++) {
    if (d === 0) out.push(k * SIZE + l);
    else if (d === 2) out.push((SIZE - 1 - k) * SIZE + l);
    else if (d === 3) out.push(l * SIZE + k);
    else out.push(l * SIZE + (SIZE - 1 - k));
  }
  return out;
}

/** 무작위 없이 판만 민다: 미는 쪽 끝 타일부터 차례로 한 칸 이동 · 합치기 · 제자리 */
export function slide(board: readonly number[], d: Dir): { board: number[]; slides: Slide[]; lines: number[] } {
  const b = board.slice();
  const slides: Slide[] = [];
  const lines: number[] = [];
  for (let l = 0; l < SIZE; l++) {
    const cells = lineCells(d, l);
    let moved = false;
    for (let k = 1; k < SIZE; k++) {
      const from = cells[k], to = cells[k - 1], v = b[from];
      if (!v) continue;
      const t = b[to];
      if (!t) { b[to] = v; b[from] = 0; slides.push({ from, to, v }); moved = true; }
      else if (canMerge(t, v)) { b[to] = t + v; b[from] = 0; slides.push({ from, to, v, merged: t + v }); moved = true; }
    }
    if (moved) lines.push(l);
  }
  return { board: b, slides, lines };
}

export const canMove = (board: readonly number[], d: Dir) => slide(board, d).lines.length > 0;
export const canContinue = (board: readonly number[]) => ALL.some(d => canMove(board, d));

/** 새 타일이 들어올 수 있는 칸 (움직일 줄들의 반대쪽 끝) — 끌면서 미리 보기용 */
export function spawnCells(board: readonly number[], d: Dir): number[] {
  return slide(board, d).lines.map(l => lineCells(d, l)[SIZE - 1]);
}

/** 타일 하나 점수: 1 · 2 = 0, 3 이상은 3^(log₂(v/3)+1) */
export function tileScore(v: number): number {
  if (v < 3) return 0;
  return Math.round(Math.pow(SCORE_BASE, Math.log2(v / 3) + 1));
}
export const boardScore = (board: readonly number[]) => board.reduce((s, v) => s + tileScore(v), 0);

/** 보너스로 나올 수 있는 숫자 (가장 큰 숫자 max 기준). 보너스가 안 되면 [] */
export function bonusOptions(max: number): number[] {
  if (max < BONUS.minMax) return [];
  const out: number[] = [];
  for (let v = BONUS.from; v <= max / BONUS.divisor; v *= 2) out.push(v);
  return out;
}

// ---------- 무작위 (상태의 rng 만) ----------
function rand(s: SwipeState): number { const [r, n] = nextRandom(s.rng); s.rng = n; return r; }
function randInt(s: SwipeState, n: number): number { return Math.floor(rand(s) * n); }
function shuffle<T>(s: SwipeState, a: T[]): T[] {
  for (let i = a.length - 1; i > 0; i--) { const j = randInt(s, i + 1); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}
function fromDeck(s: SwipeState): number {
  if (!s.deck.length) s.deck = shuffle(s, [...DECK]);
  return s.deck.shift()!;
}
/** 다음 타일 뽑기: 가장 큰 숫자가 48 이상이면 1/21 로 보너스 (묶음은 그대로), 아니면 묶음에서 */
function drawNext(s: SwipeState) {
  const opts = bonusOptions(s.maxTile);
  if (opts.length && rand(s) < BONUS.chance) {
    s.next = opts[randInt(s, opts.length)];
    s.nextHi = opts[opts.length - 1];
    return;
  }
  s.next = fromDeck(s);
  s.nextHi = 0;
}

/** 새 판: 묶음에서 9장을 뽑아 무작위 칸 9곳에. start 를 주면 그 판으로 시작 (개발용 &big=1) */
export function newGame(seed: number, start?: readonly number[]): SwipeState {
  const s: SwipeState = { board: new Array(N).fill(0), deck: [], next: 0, nextHi: 0, rng: seedState(seed), moves: 0, score: 0, maxTile: 0, bonuses: 0, over: false };
  if (start && start.length === N) s.board = start.slice();
  else {
    const cells = shuffle(s, Array.from({ length: N }, (_, i) => i));
    for (let i = 0; i < START_TILES; i++) s.board[cells[i]] = fromDeck(s);
  }
  s.maxTile = Math.max(...s.board);
  s.score = boardScore(s.board);
  drawNext(s);
  s.over = !canContinue(s.board);
  return s;
}

const copy = (st: SwipeState): SwipeState => ({ ...st, board: st.board.slice(), deck: st.deck.slice() });

/** 한 번 밀기. 아무 타일도 안 움직이는 방향 · 끝난 판이면 MoveError */
export function move(st: SwipeState, d: Dir): { state: SwipeState; ev: MoveEvent } {
  if (st.over) throw new MoveError('game over');
  if (d !== 0 && d !== 1 && d !== 2 && d !== 3) throw new MoveError('bad dir');
  const res = slide(st.board, d);
  if (!res.lines.length) throw new MoveError('no move');
  const s = copy(st);
  s.board = res.board;
  // 움직인 줄 가운데 하나의 반대쪽 끝에 새 타일
  const line = res.lines[randInt(s, res.lines.length)];
  const at = lineCells(d, line)[SIZE - 1];
  const bonus = s.nextHi > 0;
  const v = s.next;
  s.board[at] = v;
  if (bonus) s.bonuses++;
  s.moves++;
  s.maxTile = Math.max(s.maxTile, ...s.board);
  s.score = boardScore(s.board);
  drawNext(s);
  s.over = !canContinue(s.board);
  const merges = res.slides.filter(x => x.merged).map(x => ({ at: x.to, v: x.merged! }));
  return { state: s, ev: { dir: d, slides: res.slides, merges, spawn: { at, v, bonus }, lines: res.lines, over: s.over } };
}

/** 시드부터 방향 기록대로 다시 돌린다 */
export function replay(seed: number, dirs: readonly Dir[], start?: readonly number[]): SwipeState {
  let st = newGame(seed, start);
  for (const d of dirs) st = move(st, d).state;
  return st;
}

/** 방향 기록 → 서버로 보낼 글자 ('0' 위 · '1' 오른쪽 · '2' 아래 · '3' 왼쪽) */
export const encodeLog = (dirs: readonly Dir[]) => dirs.join('');
