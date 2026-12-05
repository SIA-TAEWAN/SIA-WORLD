/**
 * 판 그리기 (SVG, 그림 파일 없이 코드로) + 누르기.
 * 칸 90 · 바깥 여백 35 → 700 × 700. 벽은 칸 사이 선 위의 굵은 막대.
 * 내 말 = 파랑(--team-a), 상대 = 분홍(--team-b). 닫힌 영역은 주인 색으로 옅게 칠한다.
 */
import { CELLS, EDGES, N, cellsOfEdge, territory, xy, type Seat, type State } from '../../../../supabase/functions/_shared/wall/rules.ts';

const CELL = 90;
const PAD = 35;
const SIZE = PAD * 2 + CELL * N;
const cx = (c: number) => PAD + (xy(c).x + 0.5) * CELL;
const cy = (c: number) => PAD + (xy(c).y + 0.5) * CELL;

/** 변 e 의 막대 좌표 (x1,y1,x2,y2) */
function edgeLine(e: number): [number, number, number, number] {
  const [a] = cellsOfEdge(e);
  const { x, y } = xy(a);
  if (e < N * (N - 1)) {
    const X = PAD + (x + 1) * CELL;
    return [X, PAD + y * CELL + 6, X, PAD + (y + 1) * CELL - 6];
  }
  const Y = PAD + (y + 1) * CELL;
  return [PAD + x * CELL + 6, Y, PAD + (x + 1) * CELL - 6, Y];
}

export interface Marks {
  /** 고른 말 (내 자리, 말 번호) */
  picked?: number | null;
  /** 갈 수 있는 칸 */
  reach?: number[];
  /** 말을 옮겨 둔 자리 (벽 고르기 중) */
  ghost?: { p: number; to: number } | null;
  /** 세울 수 있는 변 */
  wallChoices?: number[];
  /** 부술 수 있는 변 (부수기 고르는 중) */
  breakChoices?: number[];
  /** 부수기로 고른 변 (보낼 때 같이) */
  broken?: number | null;
  /** 놓을 수 있는 칸 (배치) */
  placeChoices?: number[];
}

/** 귀여운 돌 (몸 · 반짝임 · 눈) */
function stone(x: number, y: number, color: string, label: string, cls = '') {
  return `<g class="stone ${cls}" transform="translate(${x} ${y})">
    <ellipse cx="0" cy="30" rx="28" ry="8" fill="rgba(0,0,0,0.18)"/>
    <circle r="31" fill="${color}" stroke="var(--outline)" stroke-width="5"/>
    <ellipse cx="-11" cy="-14" rx="9" ry="6" fill="rgba(255,255,255,0.55)"/>
    <circle cx="-9" cy="2" r="4.2" fill="var(--outline)"/><circle cx="9" cy="2" r="4.2" fill="var(--outline)"/>
    <path d="M-6 12 Q0 17 6 12" stroke="var(--outline)" stroke-width="3" fill="none" stroke-linecap="round"/>
    <text x="0" y="-36" text-anchor="middle" class="stone-n">${label}</text>
  </g>`;
}

export const SEAT_COLOR = (seat: Seat, me: Seat) => (seat === me ? 'var(--team-a)' : 'var(--team-b)');

export function boardSvg(s: State, me: Seat, mk: Marks = {}): string {
  const t = territory(s);
  const walls = [...s.walls];
  if (mk.broken !== undefined && mk.broken !== null) walls[mk.broken] = 0;
  const parts: string[] = [];
  parts.push(`<rect x="8" y="8" width="${SIZE - 16}" height="${SIZE - 16}" rx="26" fill="var(--panel)" stroke="var(--outline)" stroke-width="8"/>`);
  // 칸
  for (let c = 0; c < CELLS; c++) {
    const { x, y } = xy(c);
    // 말을 놓는 동안은 판 전체가 한 구역이라 땅 칠하기를 하지 않는다
    const own = s.phase === 'place' ? -1 : t.owner[c];
    const fill = own < 0 ? ((x + y) % 2 ? 'var(--panel-strong)' : 'var(--panel)') : own === me ? 'var(--wall-mine-soft)' : 'var(--wall-theirs-soft)';
    const cls = mk.reach?.includes(c) ? 'cell reach' : mk.placeChoices?.includes(c) ? 'cell can' : 'cell';
    parts.push(`<rect class="${cls}" data-cell="${c}" x="${PAD + x * CELL + 3}" y="${PAD + y * CELL + 3}" width="${CELL - 6}" height="${CELL - 6}" rx="14" fill="${fill}"/>`);
  }
  // 칸 사이 점 (벽 자리 표시)
  for (let y = 1; y < N; y++) for (let x = 1; x < N; x++) parts.push(`<circle cx="${PAD + x * CELL}" cy="${PAD + y * CELL}" r="4" fill="var(--empty-line)"/>`);
  // 마지막 수 표시
  const L = s.last;
  if (L && L.to !== undefined && L.from !== undefined && L.from !== L.to) {
    parts.push(`<line x1="${cx(L.from)}" y1="${cy(L.from)}" x2="${cx(L.to)}" y2="${cy(L.to)}" class="trail"/>`);
  }
  // 벽
  for (let e = 0; e < EDGES; e++) {
    if (!walls[e]) continue;
    const [x1, y1, x2, y2] = edgeLine(e);
    const owner = (walls[e] - 1) as Seat;
    const cls = `wall ${owner === me ? 'mine' : 'theirs'}${L?.w === e ? ' fresh' : ''}${mk.breakChoices?.includes(e) ? ' breakable' : ''}`;
    parts.push(`<line class="${cls}" data-break="${e}" x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}"/>`);
  }
  if (L?.b !== undefined && !walls[L.b]) {
    const [x1, y1, x2, y2] = edgeLine(L.b);
    parts.push(`<line class="wall broken-mark" x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}"/>`);
  }
  if (mk.broken !== undefined && mk.broken !== null) {
    const [x1, y1, x2, y2] = edgeLine(mk.broken);
    parts.push(`<line class="wall broken-mark" x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}"/>`);
  }
  // 말
  for (const seat of [0, 1] as const) {
    s.pieces[seat].forEach((c, p) => {
      if (c < 0) return;
      const moving = seat === me && mk.ghost && mk.ghost.p === p;
      const at = moving ? mk.ghost!.to : c;
      const cls = [seat === me ? 'mine' : 'theirs', seat === me && mk.picked === p ? 'picked' : '', moving ? 'ghost' : '', L?.s === seat && (L.to === c || L.c === c) ? 'fresh' : ''].join(' ');
      parts.push(`<g data-piece="${seat === me ? p : -1}">${stone(cx(at), cy(at), SEAT_COLOR(seat, me), String(p + 1), cls)}</g>`);
    });
  }
  // 세울 벽 후보 (맨 위, 누르기 쉽게 굵게)
  for (const e of mk.wallChoices ?? []) {
    const [x1, y1, x2, y2] = edgeLine(e);
    parts.push(`<line class="wall-choice" data-wall="${e}" x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}"/>`);
    parts.push(`<line class="wall-hit" data-wall="${e}" x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}"/>`);
  }
  for (const e of mk.breakChoices ?? []) {
    const [x1, y1, x2, y2] = edgeLine(e);
    parts.push(`<line class="wall-hit" data-break="${e}" x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}"/>`);
  }
  return `<svg class="board" viewBox="0 0 ${SIZE} ${SIZE}" xmlns="http://www.w3.org/2000/svg">${parts.join('')}</svg>`;
}

/** 누른 곳: 말 · 칸 · 세울 변 · 부술 변 */
export type Hit = { k: 'piece'; p: number } | { k: 'cell'; c: number } | { k: 'wall'; e: number } | { k: 'break'; e: number } | null;
export function hitOf(target: EventTarget | null): Hit {
  const el = target instanceof Element ? target : null;
  if (!el) return null;
  const w = el.closest('[data-wall]');
  if (w) return { k: 'wall', e: Number(w.getAttribute('data-wall')) };
  const b = el.closest('[data-break]');
  if (b) return { k: 'break', e: Number(b.getAttribute('data-break')) };
  const p = el.closest('[data-piece]');
  if (p && Number(p.getAttribute('data-piece')) >= 0) return { k: 'piece', p: Number(p.getAttribute('data-piece')) };
  const c = el.closest('[data-cell]');
  if (c) return { k: 'cell', c: Number(c.getAttribute('data-cell')) };
  return null;
}

/** 로비 · 카드용 작은 판 그림 */
export function logoSvg(): string {
  const cells = Array.from({ length: 16 }, (_, i) => {
    const x = i % 4, y = Math.floor(i / 4);
    return `<rect x="${8 + x * 26}" y="${8 + y * 26}" width="24" height="24" rx="6" fill="${(x + y) % 2 ? 'var(--panel-strong)' : 'var(--panel)'}"/>`;
  }).join('');
  return `<svg viewBox="0 0 120 120" class="logo-board"><rect x="3" y="3" width="114" height="114" rx="16" fill="var(--panel)" stroke="var(--outline)" stroke-width="5"/>${cells}
    <line x1="60" y1="12" x2="60" y2="56" class="wall mine"/><line x1="12" y1="60" x2="56" y2="60" class="wall theirs"/><line x1="86" y1="64" x2="86" y2="108" class="wall mine"/>
    <circle cx="34" cy="34" r="11" fill="var(--team-a)" stroke="var(--outline)" stroke-width="4"/><circle cx="86" cy="86" r="11" fill="var(--team-b)" stroke="var(--outline)" stroke-width="4"/></svg>`;
}
