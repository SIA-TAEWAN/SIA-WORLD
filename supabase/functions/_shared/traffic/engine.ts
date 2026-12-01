/**
 * 시아트래픽 규칙 (자동차 빼기 규칙). 순수 함수만: 판 상태 + 누르기 → 새 판 상태. 무작위 없음.
 * 같은 판 + 같은 누르기 기록이면 결과가 늘 같다 → 서버(traffic-finish)가 기록을 처음부터 다시 돌려 확정한다.
 * 상태는 JSON 으로 옮길 수 있는 값만 담고, 누를 때마다 새 상태를 만든다 (이전 상태는 그대로).
 *
 * ── 화면이 쓰는 것 ──
 *   parseLevel(map, w, h)          → TrafficState (판 글자 형식은 config.ts 주석)
 *   pieceAt(st, x, y)              → 그 칸의 조각 번호 (없거나 나갔거나 바위면 -1)
 *   isRock(st, x, y)               → 바위인가
 *   dirFor(piece, x, y)            → 그 칸을 눌렀을 때 갈 방향 (양쪽 캐릭터는 누른 쪽 절반, 가운데 칸은 첫 번째 대장 = 왼쪽 · 위)
 *   tapAt(st, x, y)                → TapResult | null (빈칸 · 바위 · 나간 조각이면 null: 아무 일 없음, 기록에 안 남음)
 *   tap(st, piece, dir)            → TapResult
 *       { result: 'exit',  state, piece, dir, dist, solved }       길이 비어 판 밖으로 나감. dist = 머리 앞에서 판 끝까지 빈칸 수
 *                                                                  (나가는 연출: 머리가 dist 칸 + 몸 길이만큼 가면 판 밖)
 *       { result: 'bump',  state, piece, dir, dist, blocker, failed }  막힘: 머리가 dist 칸 가서 blocker 칸에 부딪히고 제자리로.
 *                                                                  판 모습은 그대로, 하트 −1. blocker = { x, y, cell, piece(조각 번호 | null = 바위) }
 *                                                                  failed = 이 누르기로 하트가 0 (판 실패)
 *       { result: 'invalid', state, why }                          'no piece' · 'gone' · 'bad dir' · 'solved' · 'failed' (state 는 그대로, 기록에 안 남음)
 *   exitDir(st, piece)             → 지금 바로 나갈 수 있는 방향 (없으면 null) — 풀이기 · 자동 진행용
 *   restart(st)                    → 그 판 처음 모습 (하트 3개)
 *   logOf(st)                      → 서버로 보낼 기록 ('0r,3u' 꼴)
 *   replay(start, log)             → 처음부터 기록을 다시 돌린 상태 (안 되는 누르기는 건너뜀; 하던 판 되살리기용, 검증은 verify.ts)
 *   heads(piece)                   → 대장(머리) 칸과 바라보는 방향 목록 (한쪽 1개, 양쪽 2개) — 그림용
 *   friendOf(levelN, index, len)   → 그 조각의 십이지 id (판 번호 + 조각 번호로 정함, 같은 판은 늘 같은 모습)
 *
 * 칸 번호 = 줄 × w + 칸.
 */
import { BIG_FRIENDS, DIRS, HEARTS, MAX_H, MAX_W, SMALL_FRIENDS, type Dir } from './config.ts';

export type Axis = 'h' | 'v';
export interface Piece {
  /** 왼쪽 위 칸 */
  x: number;
  y: number;
  len: 2 | 3;
  axis: Axis;
  /** 한쪽이면 그 방향, 양쪽이면 'both' */
  dir: Dir | 'both';
  /** 차지한 칸 번호 (왼쪽 → 오른쪽 · 위 → 아래) */
  cells: number[];
}

export interface Board {
  w: number;
  h: number;
  pieces: Piece[];
  /** 바위 칸 번호 (오름차순) */
  rocks: number[];
}

export interface TrafficState {
  board: Board;
  /** 조각마다 나갔나 */
  gone: boolean[];
  /** 칸마다: 조각 번호, -1 빈칸, -2 바위 */
  occ: number[];
  hearts: number;
  /** 남은 조각 수 */
  left: number;
  /** 누른 수 (나감 + 부딪힘) · 부딪힌 수 */
  taps: number;
  bumps: number;
  /** 누르기 기록 ('3r' 꼴) */
  log: string[];
  solved: boolean;
  failed: boolean;
}

export interface Blocker { x: number; y: number; cell: number; piece: number | null }
export type TapResult =
  | { result: 'exit'; state: TrafficState; piece: number; dir: Dir; dist: number; solved: boolean }
  | { result: 'bump'; state: TrafficState; piece: number; dir: Dir; dist: number; blocker: Blocker; failed: boolean }
  | { result: 'invalid'; state: TrafficState; why: 'no piece' | 'gone' | 'bad dir' | 'solved' | 'failed' };

export class LevelError extends Error {}

export const ROCK = -2, EMPTY = -1;

const DIR_OF_CH: Record<string, Dir | 'both'> = { u: 'u', d: 'd', l: 'l', r: 'r', h: 'both', v: 'both' };

/** 판 글자를 읽어 처음 상태를 만든다. 모양이 이상하면 LevelError */
export function parseLevel(map: string, w: number, h: number): TrafficState {
  if (!Number.isInteger(w) || !Number.isInteger(h) || w < 2 || h < 2) throw new LevelError('too small');
  if (w > MAX_W || h > MAX_H) throw new LevelError('too big');
  const occ = new Array<number>(w * h).fill(EMPTY);
  const pieces: Piece[] = [];
  const rocks: number[] = [];
  for (const tok of map.trim().split(/\s+/).filter(Boolean)) {
    const m = /^(\d)(\d)(?:([udlrhv])([23])|(#))$/.exec(tok);
    if (!m) throw new LevelError(`bad token ${JSON.stringify(tok)}`);
    const x = Number(m[1]), y = Number(m[2]);
    if (x >= w || y >= h) throw new LevelError(`outside ${tok}`);
    if (m[5]) {
      const i = y * w + x;
      if (occ[i] !== EMPTY) throw new LevelError(`overlap ${tok}`);
      occ[i] = ROCK;
      rocks.push(i);
      continue;
    }
    const ch = m[3], len = Number(m[4]) as 2 | 3;
    const axis: Axis = ch === 'l' || ch === 'r' || ch === 'h' ? 'h' : 'v';
    const cells: number[] = [];
    for (let k = 0; k < len; k++) {
      const cx = axis === 'h' ? x + k : x, cy = axis === 'v' ? y + k : y;
      if (cx >= w || cy >= h) throw new LevelError(`outside ${tok}`);
      const i = cy * w + cx;
      if (occ[i] !== EMPTY) throw new LevelError(`overlap ${tok}`);
      occ[i] = pieces.length;
      cells.push(i);
    }
    pieces.push({ x, y, len, axis, dir: DIR_OF_CH[ch], cells });
  }
  if (!pieces.length) throw new LevelError('no piece');
  rocks.sort((a, b) => a - b);
  const board: Board = { w, h, pieces, rocks };
  return fresh(board);
}

function fresh(board: Board): TrafficState {
  const occ = new Array<number>(board.w * board.h).fill(EMPTY);
  for (const r of board.rocks) occ[r] = ROCK;
  board.pieces.forEach((p, i) => { for (const c of p.cells) occ[c] = i; });
  return {
    board, gone: board.pieces.map(() => false), occ, hearts: HEARTS, left: board.pieces.length,
    taps: 0, bumps: 0, log: [], solved: false, failed: false,
  };
}

/** 처음부터: 그 판의 처음 모습 (하트도 처음대로) */
export function restart(st: TrafficState): TrafficState {
  return fresh(st.board);
}

/** 그 조각이 갈 수 있는 방향 */
export function dirsOf(p: Piece): Dir[] {
  if (p.dir !== 'both') return [p.dir];
  return p.axis === 'h' ? ['l', 'r'] : ['u', 'd'];
}

/** 대장(머리) 칸과 바라보는 방향 (한쪽 1개, 양쪽 2개: 첫 번째 = 왼쪽 · 위) */
export function heads(p: Piece): { cell: number; dir: Dir }[] {
  const first = p.cells[0], last = p.cells[p.cells.length - 1];
  if (p.dir === 'both') return p.axis === 'h' ? [{ cell: first, dir: 'l' }, { cell: last, dir: 'r' }] : [{ cell: first, dir: 'u' }, { cell: last, dir: 'd' }];
  return [{ cell: p.dir === 'l' || p.dir === 'u' ? first : last, dir: p.dir }];
}

/** 그 칸을 눌렀을 때 갈 방향. 양쪽 캐릭터는 누른 쪽 절반 (가운데 칸은 첫 번째 대장 = 왼쪽 · 위) */
export function dirFor(p: Piece, x: number, y: number): Dir {
  if (p.dir !== 'both') return p.dir;
  const k = p.axis === 'h' ? x - p.x : y - p.y;
  const back = k * 2 >= p.len; // 2칸: 0 → 앞, 1 → 뒤 · 3칸: 0, 1 → 앞, 2 → 뒤
  if (p.axis === 'h') return back ? 'r' : 'l';
  return back ? 'd' : 'u';
}

export function pieceAt(st: TrafficState, x: number, y: number): number {
  const { w, h } = st.board;
  if (x < 0 || y < 0 || x >= w || y >= h) return -1;
  const v = st.occ[y * w + x];
  return v >= 0 ? v : -1;
}

export function isRock(st: TrafficState, x: number, y: number): boolean {
  const { w, h } = st.board;
  return x >= 0 && y >= 0 && x < w && y < h && st.occ[y * w + x] === ROCK;
}

/** 머리 앞에서 판 끝까지 살펴, 처음 막는 칸 (없으면 null) 과 그 앞 빈칸 수 */
function look(st: TrafficState, p: Piece, dir: Dir): { dist: number; hit: number | null } {
  const { w, h } = st.board;
  const head = heads(p).find(hd => hd.dir === dir) ?? heads(p)[0];
  const [dx, dy] = DIRS[dir];
  let x = head.cell % w + dx, y = Math.floor(head.cell / w) + dy, dist = 0;
  while (x >= 0 && y >= 0 && x < w && y < h) {
    const i = y * w + x;
    if (st.occ[i] !== EMPTY) return { dist, hit: i };
    dist++; x += dx; y += dy;
  }
  return { dist, hit: null };
}

/** 지금 바로 나갈 수 있는 방향 (양쪽 캐릭터는 첫 번째 대장 쪽부터). 못 나가면 null */
export function exitDir(st: TrafficState, i: number): Dir | null {
  const p = st.board.pieces[i];
  if (!p || st.gone[i]) return null;
  for (const d of dirsOf(p)) if (look(st, p, d).hit === null) return d;
  return null;
}

/** 조각을 그 방향으로 누른다 */
export function tap(st: TrafficState, i: number, dir: Dir): TapResult {
  if (st.solved) return { result: 'invalid', state: st, why: 'solved' };
  if (st.failed) return { result: 'invalid', state: st, why: 'failed' };
  const p = Number.isInteger(i) ? st.board.pieces[i] : undefined;
  if (!p) return { result: 'invalid', state: st, why: 'no piece' };
  if (st.gone[i]) return { result: 'invalid', state: st, why: 'gone' };
  if (!dirsOf(p).includes(dir)) return { result: 'invalid', state: st, why: 'bad dir' };
  const { dist, hit } = look(st, p, dir);
  const log = [...st.log, `${i}${dir}`];
  if (hit === null) {
    const occ = st.occ.slice();
    for (const c of p.cells) occ[c] = EMPTY;
    const gone = st.gone.slice();
    gone[i] = true;
    const left = st.left - 1;
    const state: TrafficState = { ...st, occ, gone, left, taps: st.taps + 1, log, solved: left === 0 };
    return { result: 'exit', state, piece: i, dir, dist, solved: state.solved };
  }
  const hearts = st.hearts - 1;
  const state: TrafficState = { ...st, hearts, taps: st.taps + 1, bumps: st.bumps + 1, log, failed: hearts <= 0 };
  const v = st.occ[hit];
  const { w } = st.board;
  return {
    result: 'bump', state, piece: i, dir, dist,
    blocker: { x: hit % w, y: Math.floor(hit / w), cell: hit, piece: v >= 0 ? v : null },
    failed: state.failed,
  };
}

/** 칸을 눌렀을 때 (빈칸 · 바위면 null: 아무 일 없음) */
export function tapAt(st: TrafficState, x: number, y: number): TapResult | null {
  const i = pieceAt(st, x, y);
  if (i < 0) return null;
  return tap(st, i, dirFor(st.board.pieces[i], x, y));
}

/** 서버로 보낼 기록 */
export function logOf(st: TrafficState): string {
  return st.log.join(',');
}

/** 기록 글자 → 누르기 목록 (모양만 본다. 틀리면 null) */
export function splitLog(log: string): { piece: number; dir: Dir }[] | null {
  if (log === '') return [];
  if (!/^\d{1,2}[udlr](,\d{1,2}[udlr])*$/.test(log)) return null;
  return log.split(',').map(t => ({ piece: Number(t.slice(0, -1)), dir: t.slice(-1) as Dir }));
}

/** 처음 상태에서 기록을 차례로 적용. 안 되는 누르기는 건너뛴다 (화면에서 하던 판 되살리기용; 검증은 verify.ts) */
export function replay(start: TrafficState, log: string): TrafficState {
  let st = restart(start);
  for (const t of splitLog(log) ?? []) st = tap(st, t.piece, t.dir).state;
  return st;
}

/** 조각 번호 → 글자 (미리 보기 · 테스트용): A~Z 다음 a~z */
const LABEL = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';

/** 지금 상태를 글자 줄로 (미리 보기 · 테스트용): '.' 빈칸, '#' 바위, 조각은 번호 글자 */
export function toRows(st: TrafficState): string[] {
  const { w, h } = st.board;
  const rows: string[] = [];
  for (let y = 0; y < h; y++) {
    let s = '';
    for (let x = 0; x < w; x++) {
      const v = st.occ[y * w + x];
      s += v === ROCK ? '#' : v === EMPTY ? '.' : LABEL[v] ?? '?';
    }
    rows.push(s);
  }
  return rows;
}

/** 지금 남은 조각 · 바위를 판 글자로 (처음 모습이면 parseLevel 에 넣은 것과 같은 뜻) */
export function toMap(st: TrafficState): string {
  const { w } = st.board;
  const out: string[] = [];
  st.board.pieces.forEach((p, i) => {
    if (st.gone[i]) return;
    const ch = p.dir === 'both' ? (p.axis === 'h' ? 'h' : 'v') : p.dir;
    out.push(`${p.x}${p.y}${ch}${p.len}`);
  });
  for (const r of st.board.rocks) out.push(`${r % w}${Math.floor(r / w)}#`);
  return out.join(' ');
}

/** 그 조각의 십이지 id (그림 역할만). 3칸 = 소·호랑이·용·말·뱀·돼지, 2칸 = 쥐·토끼·양·원숭이·닭·개 */
export function friendOf(levelN: number, index: number, len: number): string {
  const list = len === 3 ? BIG_FRIENDS : SMALL_FRIENDS;
  // 5 는 6 과 서로소: 한 판 안에서 이웃한 조각 번호끼리 다른 친구가 되고, 판마다 시작이 달라진다
  const k = ((levelN * 7 + index * 5) % list.length + list.length) % list.length;
  return list[k];
}
