/**
 * 시아블럭스와이프 규칙. 순수 함수만 · 정수만 · 무작위 없음: 같은 판 + 같은 기록이면 결과가 늘 같다
 * → 서버(bls-finish)가 기록을 처음부터 다시 돌려 확정한다.
 *
 * 구덩이를 한 칸씩 밀어 같은 색 솜뭉치를 삼킨다.
 *  - 구덩이가 새로 덮는 칸은 빈 칸이거나 같은 색 솜뭉치여야 한다 (다른 색 · 다른 구덩이 · 상자 · 벽 · 솟은 가시는 막힘).
 *  - 덮은 솜뭉치는 바로 삼킨다 (남은 수 -1). 남은 수가 0 이 되면 구덩이가 닫혀 사라진다.
 *  - 솜뭉치를 삼킨 칸과 맞닿은 상자는 한 번 맞는다 (hp 0 이면 빈 칸).
 *  - 구덩이 하나가 닫힐 때마다 모든 얼음이 1씩 녹는다. 얼음이 남은 구덩이는 못 움직인다.
 *  - 문: 앞 칸이 비면 다음 솜뭉치가 나온다. 앞 칸을 같은 색 구덩이가 덮고 있으면 바로 떨어진다.
 *  - 가시: 움직임(끌기) 하나가 끝날 때마다 솟음 ↔ 내려감이 바뀐다. 이미 올라선 구덩이는 그대로 있어도 된다.
 *  - 솜뭉치가 (문 안까지) 하나도 없으면 깬 것.
 */
import { BAR, COLORS, DIRS, MAX_H, MAX_W, type Dir } from './config.ts';

/** 칸 종류 */
export const WALL = 1, SPIKE_UP = 2, SPIKE_DOWN = 3;
/** 칸에 놓인 것: 0 없음 · 1~8 솜뭉치(색 번호 + 1) · -1 / -2 상자(남은 hp) */
export type Cell = number;
/** 이 값 이상 = '아직 색을 안 정한 솜뭉치' (판 만들기 scripts/levelgen.ts 전용: 어떤 구덩이든 삼킨다). 실제 판에는 없다 */
export const WILD = 100;

export interface PitDef {
  /** 색 글자 a~h · z = 회색 막대 */
  color: string;
  /** 모양 줄을 '/' 로 이은 것: 'xx' · 'x./xx' · '.x./xxx/.x.' */
  shape: string;
  /** 모양 왼쪽 위의 줄 · 칸 */
  r: number;
  c: number;
  /** 삼킬 수 (막대는 0) */
  n: number;
  /** 얼음: 다른 구덩이가 이만큼 닫혀야 움직인다 */
  ice?: number;
  /** 물음표 얼음: 녹을 때까지 색 · 수가 안 보인다 (화면만) */
  hide?: boolean;
  /** 이 방향으로만 움직인다 */
  axis?: 'h' | 'v';
}
export interface GateDef {
  /** 붙은 쪽: 판의 위 · 아래 · 왼쪽 · 오른쪽에서 들어온다 */
  side: Dir;
  /** 나오는 칸 (줄 · 칸) */
  r: number;
  c: number;
  /** 나올 솜뭉치 색 (앞부터) */
  q: string;
}
export interface LevelSpec {
  rows: readonly string[];
  pits: readonly PitDef[];
  gates?: readonly GateDef[];
}

export interface Board {
  w: number;
  h: number;
  /** 칸마다 0 · WALL · SPIKE_UP · SPIKE_DOWN */
  kind: number[];
  pits: readonly PitDef[];
  /** 구덩이마다 모양 칸 [줄, 칸] */
  cells: readonly (readonly (readonly [number, number])[])[];
  /** 구덩이 색 번호 + 1 (막대 0) */
  col: number[];
  gates: { at: number; side: Dir; q: number[] }[];
  /** 처음 칸 내용 */
  init: Cell[];
}

export interface BlsState {
  board: Board;
  cell: Cell[];
  /** 구덩이 왼쪽 위 줄 · 칸 (닫혔으면 pr = -1) */
  pr: number[];
  pc: number[];
  /** 남은 삼킬 수 */
  left: number[];
  ice: number[];
  /** 문마다 나온 수 */
  out: number[];
  /** 끝난 움직임 수 (홀짝이 가시 모양) */
  moves: number;
  steps: number;
  /** 남은 솜뭉치 (문 안 포함) */
  fluffs: number;
  solved: boolean;
}

/** 한 칸 움직여 생긴 일 (화면 연출용) */
export interface StepEvent {
  /** 삼킨 솜뭉치: 칸 · 색 번호 + 1 · 문에서 바로 떨어진 것이면 문 번호 */
  ate: { at: number; color: number; gate?: number }[];
  /** 닫힌 구덩이 번호 */
  closed: number[];
  /** 맞은 상자: 칸 · 남은 hp */
  crates: { at: number; hp: number }[];
  /** 문에서 칸으로 나온 솜뭉치 */
  came: { gate: number; at: number; color: number }[];
  /** 얼음이 다 녹은 구덩이 */
  thawed: number[];
}

export class LevelError extends Error {}

/** 모양 글자 → 칸 목록 */
export function shapeCells(shape: string): [number, number][] {
  const out: [number, number][] = [];
  shape.split('/').forEach((row, r) => { for (let c = 0; c < row.length; c++) if (row[c] === 'x') out.push([r, c]); });
  return out;
}

export function parseLevel(lv: LevelSpec): BlsState {
  const h = lv.rows.length, w = Math.max(0, ...lv.rows.map(r => r.length));
  if (h < 1 || w < 1 || w > MAX_W || h > MAX_H) throw new LevelError('bad size');
  const kind: number[] = [], init: Cell[] = [];
  for (let r = 0; r < h; r++) for (let c = 0; c < w; c++) {
    const ch = lv.rows[r][c] ?? '#';
    const ci = COLORS.indexOf(ch);
    kind.push(ch === '#' ? WALL : ch === '^' ? SPIKE_UP : ch === 'v' ? SPIKE_DOWN : 0);
    if (ci >= 0) init.push(ci + 1);
    else if (ch === '1' || ch === '2') init.push(-Number(ch));
    else if (ch === '#' || ch === '.' || ch === '^' || ch === 'v') init.push(0);
    else throw new LevelError('bad char');
  }
  const cells = lv.pits.map(p => shapeCells(p.shape));
  const col = lv.pits.map(p => (p.color === BAR ? 0 : COLORS.indexOf(p.color) + 1));
  const used = new Set<number>();
  lv.pits.forEach((p, i) => {
    if (!cells[i].length || (p.color !== BAR && col[i] < 1)) throw new LevelError('bad pit');
    if (p.color === BAR ? p.n !== 0 : p.n < 1) throw new LevelError('bad count');
    for (const [dr, dc] of cells[i]) {
      const r = p.r + dr, c = p.c + dc, at = r * w + c;
      if (r < 0 || c < 0 || r >= h || c >= w || kind[at] === WALL || init[at] !== 0 || used.has(at)) throw new LevelError('pit overlap');
      used.add(at);
    }
  });
  const gates = (lv.gates ?? []).map(g => {
    const at = g.r * w + g.c;
    if (!(g.r >= 0 && g.c >= 0 && g.r < h && g.c < w) || kind[at] !== 0) throw new LevelError('bad gate');
    const q = [...g.q].map(ch => COLORS.indexOf(ch) + 1);
    if (!q.length || q.some(v => v < 1)) throw new LevelError('bad gate color');
    return { at, side: g.side, q };
  });
  return fresh({ w, h, kind, pits: lv.pits, cells, col, gates, init });
}

function fresh(board: Board): BlsState {
  const st: BlsState = {
    board, cell: board.init.slice(), pr: board.pits.map(p => p.r), pc: board.pits.map(p => p.c),
    left: board.pits.map(p => p.n), ice: board.pits.map(p => p.ice ?? 0), out: board.gates.map(() => 0),
    moves: 0, steps: 0, fluffs: 0, solved: false,
  };
  st.fluffs = st.cell.filter(v => v > 0).length + board.gates.reduce((s, g) => s + g.q.length, 0);
  st.solved = st.fluffs === 0;
  return st;
}
/** 처음부터: 그 판의 처음 모습 */
export const restart = (st: BlsState): BlsState => fresh(st.board);

export const clone = (st: BlsState): BlsState => ({
  ...st, cell: st.cell.slice(), pr: st.pr.slice(), pc: st.pc.slice(), left: st.left.slice(), ice: st.ice.slice(), out: st.out.slice(),
});

/** 지금 가시가 솟아 있나 */
export const spikeUp = (st: Pick<BlsState, 'board' | 'moves'>, at: number): boolean => {
  const k = st.board.kind[at];
  return k === SPIKE_UP ? st.moves % 2 === 0 : k === SPIKE_DOWN ? st.moves % 2 === 1 : false;
};
export const alive = (st: BlsState, p: number): boolean => st.pr[p] >= 0;
export const movable = (st: BlsState, p: number): boolean => st.pr[p] >= 0 && st.ice[p] === 0;

/** 칸마다 덮고 있는 구덩이 번호 (-1 없음) */
export function cover(st: BlsState): Int8Array {
  const { w, h, cells } = st.board;
  const g = new Int8Array(w * h).fill(-1);
  for (let p = 0; p < cells.length; p++) if (st.pr[p] >= 0) for (const [dr, dc] of cells[p]) g[(st.pr[p] + dr) * w + st.pc[p] + dc] = p;
  return g;
}

/** 구덩이 p 의 왼쪽 위를 (r, c) 에 둘 수 있나 — 바로 옆 칸에서 온 것으로 보고 (덮개 cov 는 cover(st)) */
export function fits(st: BlsState, cov: Int8Array, p: number, r: number, c: number): boolean {
  const { w, h, kind, cells, col } = st.board;
  for (const [dr, dc] of cells[p]) {
    const R = r + dr, C = c + dc;
    if (R < 0 || C < 0 || R >= h || C >= w) return false;
    const at = R * w + C;
    if (cov[at] === p) continue;
    if (kind[at] === WALL || cov[at] >= 0) return false;
    const v = st.cell[at];
    if (v < 0 || (v > 0 && (v < WILD ? v !== col[p] : col[p] === 0))) return false;
    if (spikeUp(st, at)) return false;
  }
  return true;
}

export function canStep(st: BlsState, p: number, dir: Dir, cov: Int8Array = cover(st)): boolean {
  if (st.solved || !movable(st, p)) return false;
  const ax = st.board.pits[p].axis;
  if ((ax === 'h' && (dir === 'u' || dir === 'd')) || (ax === 'v' && (dir === 'l' || dir === 'r'))) return false;
  return fits(st, cov, p, st.pr[p] + DIRS[dir][0], st.pc[p] + DIRS[dir][1]);
}

/** 구덩이를 한 칸 민다 (st 를 바꾼다). 못 가면 null */
export function stepIn(st: BlsState, p: number, dir: Dir): StepEvent | null {
  const cov = cover(st);
  if (!canStep(st, p, dir, cov)) return null;
  const { w } = st.board;
  const ev: StepEvent = { ate: [], closed: [], crates: [], came: [], thawed: [] };
  for (const [dr, dc] of st.board.cells[p]) cov[(st.pr[p] + dr) * w + st.pc[p] + dc] = -1;
  st.pr[p] += DIRS[dir][0]; st.pc[p] += DIRS[dir][1]; st.steps++;
  for (const [dr, dc] of st.board.cells[p]) cov[(st.pr[p] + dr) * w + st.pc[p] + dc] = p;
  for (const [dr, dc] of st.board.cells[p]) {
    const at = (st.pr[p] + dr) * w + st.pc[p] + dc;
    if (st.cell[at] > 0) {
      const color = st.cell[at];
      st.cell[at] = 0;
      eat(st, cov, p, at, color, ev);
      if (st.left[p] === 0) break;
    }
  }
  settleGates(st, cov, ev);
  st.solved = st.fluffs === 0;
  return ev;
}

function eat(st: BlsState, cov: Int8Array, p: number, at: number, color: number, ev: StepEvent, gate?: number) {
  const { w, h, cells } = st.board;
  ev.ate.push(gate === undefined ? { at, color } : { at, color, gate });
  st.fluffs--;
  const c = at % w, r = (at - c) / w;
  for (const [R, C] of [[r - 1, c], [r + 1, c], [r, c - 1], [r, c + 1]]) {
    if (R < 0 || C < 0 || R >= h || C >= w) continue;
    const n = R * w + C;
    if (st.cell[n] < 0) { st.cell[n]++; ev.crates.push({ at: n, hp: -st.cell[n] }); }
  }
  if (--st.left[p] > 0) return;
  // 닫힘: 덮었던 칸을 비우고, 다른 구덩이의 얼음을 하나씩 녹인다
  for (const [dr, dc] of cells[p]) cov[(st.pr[p] + dr) * w + st.pc[p] + dc] = -1;
  st.pr[p] = -1; st.pc[p] = -1;
  ev.closed.push(p);
  for (let i = 0; i < st.ice.length; i++) if (st.ice[i] > 0 && --st.ice[i] === 0) ev.thawed.push(i);
}

/** 문 앞 칸이 비었으면 하나씩 내보낸다 (더 바뀌지 않을 때까지, 문 번호 순서) */
function settleGates(st: BlsState, cov: Int8Array, ev: StepEvent) {
  const { gates, col } = st.board;
  for (let again = true; again;) {
    again = false;
    for (let g = 0; g < gates.length; g++) {
      const { at, q } = gates[g];
      if (st.out[g] >= q.length || st.cell[at] !== 0) continue;
      const p = cov[at], color = q[st.out[g]];
      if (p >= 0) {
        if ((color < WILD ? col[p] !== color : col[p] === 0) || st.ice[p] > 0) continue;
        st.out[g]++;
        eat(st, cov, p, at, color, ev, g);
      } else {
        st.out[g]++;
        st.cell[at] = color;
        ev.came.push({ gate: g, at, color });
      }
      again = true;
    }
  }
}

/** 움직임(끌기) 하나를 끝낸다: 가시가 바뀐다 (st 를 바꾼다) */
export function endMove(st: BlsState): void { st.moves++; }

/** 움직임 하나: 구덩이 번호 + 간 길 */
export interface Move { pit: number; path: string }

const PIT_KEYS = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ';
export const MAX_PITS = PIT_KEYS.length;
/** 기록 글자: '0rrd3lu' = 0번 구덩이를 rrd, 3번을 lu */
export const logOf = (moves: readonly Move[]): string => moves.map(m => PIT_KEYS[m.pit] + m.path).join('');
export function parseMoves(log: string): Move[] | null {
  if (!/^([0-9A-Z][udlr]+)+$/.test(log)) return null;
  return (log.match(/[0-9A-Z][udlr]+/g) ?? []).map(s => ({ pit: PIT_KEYS.indexOf(s[0]), path: s.slice(1) }));
}

/** 움직임 하나를 새 상태에 적용. 한 칸이라도 못 가거나, 닫힌 뒤 · 깬 뒤에 더 가면 null */
export function applyMove(st: BlsState, m: Move): BlsState | null {
  if (!(m.pit >= 0 && m.pit < st.board.pits.length) || !m.path) return null;
  const s = clone(st);
  for (const d of m.path) if (!stepIn(s, m.pit, d as Dir)) return null;
  endMove(s);
  return s;
}
/** 처음부터 기록을 차례로. 하나라도 안 되면 null */
export function replay(start: BlsState, moves: readonly Move[]): BlsState | null {
  let s: BlsState | null = restart(start);
  for (const m of moves) { s = applyMove(s, m); if (!s) return null; }
  return s;
}

/** 풀이기 · 판 만들기용: 상태 열쇠 */
export function keyOf(st: BlsState): string {
  let s = st.board.kind.some(k => k > 1) ? String(st.moves % 2) : '';
  for (let i = 0; i < st.pr.length; i++) s += String.fromCharCode(40 + (st.pr[i] < 0 ? 0 : 1 + st.pr[i] * 10 + st.pc[i]), 200 + st.left[i]);
  for (const v of st.cell) s += String.fromCharCode(50 + v);
  return s + st.out.join(',');
}
