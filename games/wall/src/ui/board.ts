/**
 * 판 그리기 (SVG) + 누르기.
 * 칸 90 · 바깥 여백 50 → 730 × 730 (+ 아래 두께 12). 나무 바둑판 위에 벽(칸 사이의 굵은 막대)과 십이지 말.
 * 나무 판 · 벽 · 말 받침은 받은 그림(art.ts)을 쓰고, 그림을 못 읽으면 아래의 코드 그림이 그대로 나온다.
 * 내 말 = 파랑(--team-a), 상대 = 분홍(--team-b). 닫힌 영역은 주인 색으로 칠한다.
 * 말 얼굴만 이미 있는 십이지 그림(shared/images/zodiac/face)을 쓰고, 못 읽으면 코드로 그린 돌이 보인다 (faces.ts).
 */
import { CELLS, EDGES, N, cellsOfEdge, territory, xy, type Seat, type State } from '../../../../supabase/functions/_shared/wall/rules.ts';
import { art } from './art';
import { faceHref, type Side, type ZodiacId } from './faces';

const CELL = 90;
const PAD = 50;
/** 코드로 그리는 나무 면이 시작하는 곳 (칸보다 8 바깥) */
const WOOD = PAD - 8;
const SIZE = PAD * 2 + CELL * N;
/** 판 아래 두께 */
const DEPTH = 12;
const cx = (c: number) => PAD + (xy(c).x + 0.5) * CELL;
const cy = (c: number) => PAD + (xy(c).y + 0.5) * CELL;
/** 안내 그림의 말 얼굴 (내 말 = 쥐, faces.ts MY_FACE 와 같다) */
const MY_GUIDE_FACE: ZodiacId = 'rat';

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
  /** 방금 둔 수를 움직여 보여 준다 (말 미끄러지기 · 벽 쿵). 같은 판을 다시 그릴 때는 끈다 */
  animate?: boolean;
  /** 방금 부서진 벽 (부서지는 모습 한 번) */
  fxBreak?: { e: number; owner: Side | null } | null;
  /** 방금 새로 주인이 정해진 칸 (차례로 칠해지고 '+N칸!' 이 뜬다) */
  claimed?: number[];
  /** 말 얼굴: [내 얼굴, 상대 얼굴] */
  faces?: [ZodiacId, ZodiacId];
}

/** 나뭇결 (가로로 이어지는 물결 선 몇 줄 + 옹이) */
function grain(id: string, w: number, h: number) {
  const lines: string[] = [];
  for (let i = 0; i < 9; i++) {
    const y = 10 + i * (h / 9);
    const a = 5 + (i * 7) % 9, b = 4 + (i * 5) % 8;
    lines.push(`<path d="M0 ${y} C${w * 0.2} ${y - a} ${w * 0.3} ${y + b} ${w * 0.5} ${y} S${w * 0.8} ${y - b} ${w} ${y}" opacity="${0.35 + (i % 3) * 0.15}"/>`);
  }
  return `<pattern id="${id}" width="${w}" height="${h}" patternUnits="userSpaceOnUse"><g fill="none" stroke="var(--nyang-maple-line)" stroke-width="2.4" stroke-linecap="round">${lines.join('')}
    <ellipse cx="${w * 0.72}" cy="${h * 0.3}" rx="16" ry="6" opacity="0.5"/><ellipse cx="${w * 0.72}" cy="${h * 0.3}" rx="7" ry="2.5" opacity="0.6"/>
    <ellipse cx="${w * 0.2}" cy="${h * 0.78}" rx="12" ry="4.5" opacity="0.45"/></g></pattern>`;
}

function defs(p: string) {
  return `<defs>
    <linearGradient id="${p}wood" x1="0" y1="0" x2="1" y2="1"><stop offset="0" style="stop-color:var(--nyang-maple)"/><stop offset="1" style="stop-color:var(--nyang-floor)"/></linearGradient>
    <linearGradient id="${p}frame" x1="0" y1="0" x2="0" y2="1"><stop offset="0" style="stop-color:var(--wood-frame-light)"/><stop offset="1" style="stop-color:var(--nyang-walnut)"/></linearGradient>
    ${grain(`${p}grain`, 320, 210)}
    <clipPath id="${p}clip"><circle r="25"/></clipPath></defs>`;
}

/** 벽 막대의 네모 (가운데 · 세로인지) */
function wallBox(e: number) {
  const [a] = cellsOfEdge(e);
  const { x, y } = xy(a);
  const v = e < N * (N - 1);
  const T = 20, LEN = CELL - 10;
  const mx = v ? PAD + (x + 1) * CELL : PAD + (x + 0.5) * CELL;
  const my = v ? PAD + (y + 0.5) * CELL : PAD + (y + 1) * CELL;
  const w = v ? T : LEN, h = v ? LEN : T;
  return { v, mx, my, x: mx - w / 2, y: my - h / 2, w, h };
}

/** 받은 벽 그림 한 장 (가로 90×35 · 세로 24×99 — 세로는 위에서 내려다본 긴 윗면 + 아래 끝의 짧은 앞면) */
function wallImg(b: ReturnType<typeof wallBox>, href: string, cls = '') {
  const w = b.v ? 24 : 90, h = b.v ? 99 : 35;
  return `<image${cls ? ` class="${cls}"` : ''} href="${href}" x="${b.mx - w / 2}" y="${b.my - h / 2 + (b.v ? 3 : 2)}" width="${w}" height="${h}" preserveAspectRatio="none"/>`;
}

/** 벽돌 같은 벽 막대: 아래 두께 + 몸 + 이음 줄 + 반짝임 */
function wallBar(e: number, cls: string, attr = '') {
  const b = wallBox(e);
  // 받은 그림: 벽돌 세 개 (가로 · 세로 따로). 팀 색이 없는 벽(plain)과 못 읽은 그림은 코드로
  const team = /\bmine\b/.test(cls) ? 'A' : /\btheirs\b/.test(cls) ? 'B' : null;
  const href = team ? art(`wall${b.v ? 'V' : 'H'}${team}`) : null;
  if (href) {
    return `<g class="wall art ${cls}" ${attr}><rect class="w-hl" x="${b.x - 3}" y="${b.y - 3}" width="${b.w + 6}" height="${b.h + 9}" rx="12"/>
      ${wallImg(b, href)}</g>`;
  }
  const seams = [1, 2].map((i) => (b.v
    ? `<line x1="${b.x + 4}" y1="${b.y + (b.h * i) / 3}" x2="${b.x + b.w - 4}" y2="${b.y + (b.h * i) / 3}"/>`
    : `<line x1="${b.x + (b.w * i) / 3}" y1="${b.y + 4}" x2="${b.x + (b.w * i) / 3}" y2="${b.y + b.h - 4}"/>`)).join('');
  const shine = b.v ? `<rect x="${b.x + 5}" y="${b.y + 9}" width="4" height="${b.h - 18}" rx="2"/>` : `<rect x="${b.x + 9}" y="${b.y + 5}" width="${b.w - 18}" height="4" rx="2"/>`;
  return `<g class="wall ${cls}" ${attr}><rect class="w-depth" x="${b.x}" y="${b.y + 5}" width="${b.w}" height="${b.h}" rx="10"/>
    <rect class="w-body" x="${b.x}" y="${b.y}" width="${b.w}" height="${b.h}" rx="10"/><g class="w-seam">${seams}</g><g class="w-shine">${shine}</g></g>`;
}

/** 벽이 내려앉을 때 먼지 + '쿵' */
function dropFx(e: number, by?: number) {
  const b = wallBox(e);
  const puffs = [[-1, -0.5], [1, -0.5], [-0.8, 0.7], [0.8, 0.7], [0, -1], [0, 1]].map(([dx, dy], i) => {
    const px = (b.v ? dx * 30 : dx * 52), py = (b.v ? dy * 46 : dy * 26);
    return `<circle class="fx-dust" cx="${b.mx}" cy="${b.my}" r="${5 + (i % 3)}" style="--px:${px}px;--py:${py}px"/>`;
  }).join('');
  // 글자는 막대 위쪽 끝에, 벽을 세운 말(by = 말이 선 칸)이 있는 쪽은 피해서 반대편에 (판 밖으로 나가지 않게)
  let tx = b.mx, ty = b.y - 10;
  if (by !== undefined) {
    if (b.v) tx = b.mx + (b.mx > cx(by) ? 30 : -30);
    else if (cy(by) < b.my) ty = b.y + b.h + 36;
  }
  tx = Math.min(SIZE - 70, Math.max(70, tx));
  ty = Math.min(SIZE - 12, Math.max(62, ty));
  return `<g class="fx">${puffs}<text class="fx-kung" x="${tx}" y="${ty}" text-anchor="middle">쿵!</text></g>`;
}

/** 벽이 부서질 때: 흔들리다 사라지는 벽 + 번쩍 + 금 + 조각 */
function breakFx(e: number, owner: Side | null) {
  const b = wallBox(e);
  const sheet = owner ? art(owner === 'mine' ? 'chipsA' : 'chipsB') : null;
  const chips = Array.from({ length: 10 }, (_, i) => {
    const ang = (i / 10) * Math.PI * 2 + (e % 5) * 0.3;
    const far = 38 + ((i * 17 + e * 7) % 30);
    const px = Math.cos(ang) * far, py = Math.sin(ang) * far - 12;
    const along = ((i % 5) - 2) * 14;
    const sx = b.mx + (b.v ? 0 : along), sy = b.my + (b.v ? along : 0);
    const s = 10 + (i % 3) * 4;
    const style = `--px:${px.toFixed(1)}px;--py:${py.toFixed(1)}px;--pr:${(i % 2 ? 1 : -1) * (120 + i * 30)}deg`;
    // 받은 조각 그림 (4개 한 줄, 64px 칸)에서 하나씩. 팀 색이 없는 벽 · 못 읽은 그림은 코드 네모
    if (sheet) {
      const k = s + 14;
      return `<g class="fx-chip art" style="${style}"><svg x="${sx - k / 2}" y="${sy - k / 2}" width="${k}" height="${k}" viewBox="${(i % 4) * 64} 0 64 64"><image href="${sheet}" width="256" height="64"/></svg></g>`;
    }
    return `<rect class="fx-chip ${i % 3 === 2 ? 'dark' : ''}" x="${sx - s / 2}" y="${sy - s / 2}" width="${s}" height="${s * 0.8}" rx="2" style="${style}"/>`;
  }).join('');
  const crack = b.v
    ? `M${b.mx - 3} ${b.y + 6} l7 16 l-9 12 l10 14 l-8 12 l6 12`
    : `M${b.x + 6} ${b.my - 3} l16 7 l12 -9 l14 10 l12 -8 l12 6`;
  const star = Array.from({ length: 12 }, (_, i) => {
    const r = i % 2 ? 14 : 34, a = (i / 12) * Math.PI * 2;
    return `${(b.mx + Math.cos(a) * r).toFixed(1)},${(b.my + Math.sin(a) * r).toFixed(1)}`;
  }).join(' ');
  return `<g class="fx fx-break ${owner ?? 'plain'}">${wallBar(e, `${owner ?? 'plain'} breaking`)}<polygon class="fx-flash" points="${star}"/>
    <path class="fx-crack" d="${crack}"/>${chips}</g>`;
}

/** 십이지 말: 팀 색 고리 안에 얼굴 + 말 번호 딱지. 얼굴 그림이 없으면 눈 · 입을 그린 돌 */
function stone(x: number, y: number, side: Side, label: string, face: ZodiacId | null, p: string, cls = '', style = '') {
  const href = face ? faceHref(face) : null;
  // 받은 그림: 팀 색 받침 위에 얼굴이 올라앉는다 (얼굴은 조금 위로). 못 읽으면 팀 색 고리 돌
  const base = art(side === 'mine' ? 'baseA' : 'baseB');
  const fy = base ? -11 : 0;
  const img = href
    ? `<g class="zwrap" transform="translate(0 ${fy})"><circle r="25" fill="var(--panel)" stroke="var(--outline)" stroke-width="3"/>
       <image class="zface" data-z="${face}" href="${href}" x="-28" y="-26" width="56" height="56" clip-path="url(#${p}clip)" preserveAspectRatio="xMidYMid slice"/></g>`
    : '';
  const body = base
    ? `<image class="s-base" href="${base}" x="-37" y="-25" width="74" height="60" preserveAspectRatio="none"/>
      <g transform="translate(0 ${fy})"><circle r="25" fill="var(--team-${side === 'mine' ? 'a' : 'b'})" stroke="var(--outline)" stroke-width="3"/>
      <circle cx="-8" cy="0" r="3.6" fill="var(--outline)"/><circle cx="8" cy="0" r="3.6" fill="var(--outline)"/>
      <path d="M-5 9 Q0 13 5 9" stroke="var(--outline)" stroke-width="2.6" fill="none" stroke-linecap="round"/></g>`
    : `<circle class="s-ring" r="33"/><path class="s-shine" d="M-26 -12 A28 28 0 0 1 -8 -27"/>
      <ellipse cx="-11" cy="-14" rx="9" ry="6" fill="var(--white)" opacity="0.5"/>
      <circle cx="-9" cy="2" r="4.2" fill="var(--outline)"/><circle cx="9" cy="2" r="4.2" fill="var(--outline)"/>
      <path d="M-6 12 Q0 17 6 12" stroke="var(--outline)" stroke-width="3" fill="none" stroke-linecap="round"/>`;
  return `<g transform="translate(${x} ${y})"><g class="stone ${side} ${cls}${base ? ' on-base' : ''}"${style ? ` style="${style}"` : ''}>
    <ellipse class="s-shadow" cx="0" cy="${base ? 33 : 31}" rx="${base ? 32 : 27}" ry="8"/>
    <g class="s-body"><circle class="s-halo" r="41"/>
      <circle class="s-spot" r="38"/>${body}
      ${img}
      <g class="s-badge"><circle cx="25" cy="-25" r="12.5"/><text x="25" y="-18.5" text-anchor="middle" class="stone-n">${label}</text></g>
    </g></g></g>`;
}

export function boardSvg(s: State, me: Seat, mk: Marks = {}): string {
  const t = territory(s);
  const walls = [...s.walls];
  if (mk.broken !== undefined && mk.broken !== null) walls[mk.broken] = 0;
  const side = (seat: Seat): Side => (seat === me ? 'mine' : 'theirs');
  const P = 'wb-';
  const parts: string[] = [defs(P)];
  // 나무 판: 아래 두께 → 진한 틀 → 틀 안쪽 빗면 선 → 밝은 판 + 나뭇결
  const boardArt = art('board');
  parts.push(boardArt
    // 받은 나무 판 그림 (틀 + 빈 단풍나무 면). 아래 두께와 시간 경고 띠는 코드로
    ? `<rect x="3" y="${3 + DEPTH}" width="${SIZE - 6}" height="${SIZE - 6}" rx="42" fill="var(--outline)"/>
    <rect x="3" y="3" width="${SIZE - 6}" height="${SIZE - 6}" rx="42" fill="var(--outline)"/>
    <image class="b-art" href="${boardArt}" x="0" y="0" width="${SIZE}" height="${SIZE}" preserveAspectRatio="none"/>
    <rect class="b-hurry" x="20" y="20" width="${SIZE - 40}" height="${SIZE - 40}" rx="26"/>`
    : `<rect x="5" y="${5 + DEPTH}" width="${SIZE - 10}" height="${SIZE - 10}" rx="34" fill="var(--outline)"/>
    <rect x="5" y="5" width="${SIZE - 10}" height="${SIZE - 10}" rx="34" fill="url(#${P}frame)" stroke="var(--outline)" stroke-width="7"/>
    <rect class="b-hurry" x="20" y="20" width="${SIZE - 40}" height="${SIZE - 40}" rx="24"/>
    <rect x="14" y="14" width="${SIZE - 28}" height="${SIZE - 28}" rx="26" fill="none" stroke="var(--wood-frame-light)" stroke-width="2.5" opacity="0.8"/>
    <rect x="${WOOD}" y="${WOOD}" width="${SIZE - WOOD * 2}" height="${SIZE - WOOD * 2}" rx="16" fill="url(#${P}wood)" stroke="var(--outline)" stroke-width="5"/>
    <rect x="${WOOD + 2.5}" y="${WOOD + 2.5}" width="${SIZE - WOOD * 2 - 5}" height="${SIZE - WOOD * 2 - 5}" rx="14" fill="url(#${P}grain)" pointer-events="none"/>
    <rect x="${WOOD + 5}" y="${WOOD + 5}" width="${SIZE - WOOD * 2 - 10}" height="${SIZE - WOOD * 2 - 10}" rx="12" fill="none" stroke="var(--nyang-walnut-line)" stroke-width="3" opacity="0.28" pointer-events="none"/>`);
  // 마지막 수 (상대가 둔 수는 잠깐 빛난다)
  const L = s.last;
  const spot = !!mk.animate && !!L && L.s !== me;
  // 새로 정해진 땅: 방금 세운 벽에서 가까운 칸부터 차례로 칠한다
  const claimed = mk.claimed ?? [];
  const from = L?.w !== undefined ? xy(cellsOfEdge(L.w)[0]) : { x: 3, y: 3 };
  const order = [...claimed].sort((a, b) => Math.abs(xy(a).x - from.x) + Math.abs(xy(a).y - from.y) - (Math.abs(xy(b).x - from.x) + Math.abs(xy(b).y - from.y)));
  const stepMs = claimed.length ? Math.min(45, 520 / claimed.length) : 0;
  // 칸 (얕게 파인 홈)
  const dots: string[] = [];
  for (let c = 0; c < CELLS; c++) {
    const { x, y } = xy(c);
    // 말을 놓는 동안은 판 전체가 한 구역이라 땅 칠하기를 하지 않는다
    const own = s.phase === 'place' ? -1 : t.owner[c];
    const reach = mk.reach?.includes(c), can = mk.placeChoices?.includes(c);
    const ci = order.indexOf(c);
    const cls = `cell${reach ? ' reach' : can ? ' can' : ''}${own < 0 ? ((x + y) % 2 ? ' alt' : '') : own === me ? ' own mine' : ' own theirs'}${ci >= 0 ? ' claim' : ''}`;
    parts.push(`<rect class="${cls}" data-cell="${c}"${ci >= 0 ? ` style="--d:${Math.round(ci * stepMs)}ms"` : ''} x="${PAD + x * CELL + 3}" y="${PAD + y * CELL + 3}" width="${CELL - 6}" height="${CELL - 6}" rx="13"/>`);
    if (reach) dots.push(`<circle class="reach-dot" cx="${cx(c)}" cy="${cy(c)}" r="11"/>`);
    else if (can) dots.push(`<circle class="can-dot" cx="${cx(c)}" cy="${cy(c)}" r="6"/>`);
  }
  // 칸 사이 점 (벽 자리 표시)
  for (let y = 1; y < N; y++) for (let x = 1; x < N; x++) parts.push(`<circle class="pin" cx="${PAD + x * CELL}" cy="${PAD + y * CELL}" r="4.5"/>`);
  parts.push(dots.join(''));
  // 마지막 수 표시
  if (L && L.to !== undefined && L.from !== undefined && L.from !== L.to) {
    parts.push(`<line x1="${cx(L.from)}" y1="${cy(L.from)}" x2="${cx(L.to)}" y2="${cy(L.to)}" class="trail"/>`);
  }
  // 부서진 자리 (옅게)
  const marksAt = new Set<number>();
  if (L?.b !== undefined && !walls[L.b]) marksAt.add(L.b);
  if (mk.broken !== undefined && mk.broken !== null) marksAt.add(mk.broken);
  for (const e of marksAt) {
    const [x1, y1, x2, y2] = edgeLine(e);
    parts.push(`<line class="broken-mark" x1="${x1 + (x1 === x2 ? 0 : 8)}" y1="${y1 + (x1 === x2 ? 8 : 0)}" x2="${x2 - (x1 === x2 ? 0 : 8)}" y2="${y2 - (x1 === x2 ? 8 : 0)}"/>`);
  }
  // 벽 · 말. 받침 그림을 쓸 때는 위에서 아래 순서로 그린다 (칸 아래쪽 벽이 말 앞에 온다 — 벽 자리가 말에 가리지 않게)
  const layer: { y: number; html: string }[] = [];
  const sorted = !!(art('baseA') || art('baseB'));
  const fx: string[] = [];
  for (let e = 0; e < EDGES; e++) {
    if (!walls[e]) continue;
    const fresh = !!mk.animate && L?.w === e;
    const cls = `${side((walls[e] - 1) as Seat)}${L?.w === e ? ' last' : ''}${fresh ? ' fresh' : ''}${mk.breakChoices?.includes(e) ? ' breakable' : ''}`;
    const b = wallBox(e);
    const glow = spot && L?.w === e ? `<rect class="fx-glow" x="${b.x - 7}" y="${b.y - 7}" width="${b.w + 14}" height="${b.h + 18}" rx="16"/>` : '';
    layer.push({ y: b.my, html: glow + wallBar(e, cls, `data-break="${e}"`) });
    if (fresh) fx.push(dropFx(e, L?.to));
  }
  if (mk.fxBreak && !walls[mk.fxBreak.e]) fx.push(breakFx(mk.fxBreak.e, mk.fxBreak.owner));
  // 말
  for (const seat of [0, 1] as const) {
    s.pieces[seat].forEach((c, p) => {
      if (c < 0) return;
      const mine = seat === me;
      const moving = mine && mk.ghost && mk.ghost.p === p;
      const at = moving ? mk.ghost!.to : c;
      const isLast = L?.s === seat && (L.to === c || L.c === c);
      const slide = !!mk.animate && isLast && !moving && L!.from !== undefined && L!.from !== c;
      const drop = !!mk.animate && isLast && L!.c === c;
      const cls = [mine && mk.picked === p ? 'picked' : '', moving ? 'ghost' : '', isLast ? 'fresh' : '', slide ? 'slide' : '', drop ? 'drop' : '', spot && isLast ? 'spot' : ''].filter(Boolean).join(' ');
      const style = slide ? `--dx:${cx(L!.from!) - cx(c)}px;--dy:${cy(L!.from!) - cy(c)}px` : '';
      let html = '';
      if (moving && at !== c) {
        html = (`<line x1="${cx(c)}" y1="${cy(c)}" x2="${cx(at)}" y2="${cy(at)}" class="trail mine"/><circle class="origin" cx="${cx(c)}" cy="${cy(c)}" r="30"/>`);
      }
      layer.push({ y: cy(at), html: html + `<g data-piece="${mine ? p : -1}">${stone(cx(at), cy(at), side(seat), String(p + 1), mk.faces ? mk.faces[mine ? 0 : 1] : null, P, cls, style)}</g>` });
    });
  }
  if (sorted) layer.sort((a, b) => a.y - b.y);
  parts.push(layer.map((l) => l.html).join(''));
  // 새 땅 '+N칸!' (주인 색, 그 칸들의 가운데쯤에서 떠오른다)
  for (const seat of [0, 1] as const) {
    const mineCells = claimed.filter((c) => t.owner[c] === seat);
    if (!mineCells.length) continue;
    const mxc = mineCells.reduce((a, c) => a + cx(c), 0) / mineCells.length, myc = mineCells.reduce((a, c) => a + cy(c), 0) / mineCells.length;
    fx.push(`<g class="fx"><text class="fx-claim ${side(seat)}" x="${Math.min(SIZE - 110, Math.max(110, mxc)).toFixed(0)}" y="${Math.min(SIZE - 60, Math.max(90, myc + 14)).toFixed(0)}" text-anchor="middle" style="--d:${Math.round(mineCells.length * stepMs * 0.5)}ms">+${mineCells.length}칸!</text></g>`);
  }
  parts.push(fx.join(''));
  // 세울 벽 후보: 굵고 밝은 막대 + 넓은 누르는 자리 (갈 칸의 그쪽 4분의 1 + 변 너머 반 칸 가까이)
  const hits: string[] = [];
  for (const e of mk.wallChoices ?? []) {
    const b = wallBox(e);
    const g = 4;
    // 받은 그림: 금색 벽(고를 자리) + 손가락이 닿으면 내 벽 그림으로 바뀐다 (.aim). 못 읽으면 노란 막대
    const gold = art(b.v ? 'wallVC' : 'wallHC'), mine = art(b.v ? 'wallVA' : 'wallHA');
    parts.push(gold && mine
      ? `<g class="wall-choice art" data-choice="${e}">${wallImg(b, gold, 'wc-gold')}${wallImg(b, mine, 'wc-mine')}
      <path class="wc-plus" d="M${b.mx - 6} ${b.my}h12M${b.mx} ${b.my - 6}v12"/></g>`
      : `<g class="wall-choice" data-choice="${e}"><rect class="wc-depth" x="${b.x - g}" y="${b.y - g + 5}" width="${b.w + g * 2}" height="${b.h + g * 2}" rx="13"/><rect class="wc-body" x="${b.x - g}" y="${b.y - g}" width="${b.w + g * 2}" height="${b.h + g * 2}" rx="13"/>
      <path class="wc-plus" d="M${b.mx - 7} ${b.my}h14M${b.mx} ${b.my - 7}v14"/></g>`);
    const to = mk.ghost?.to;
    if (to === undefined) {
      const [x1, y1, x2, y2] = edgeLine(e);
      hits.push(`<line class="wall-hit" data-wall="${e}" x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}"/>`);
      continue;
    }
    const X = cx(to), Y = cy(to), H = CELL / 2, IN = 15, OUT = H + 40;
    const dx = Math.sign(Math.round(b.mx - X)), dy = Math.sign(Math.round(b.my - Y));
    // (앞으로 a, 옆으로 l) → 판 좌표
    const pt = (a: number, l: number) => `${X + dx * a + (dx ? 0 : l)},${Y + dy * a + (dy ? 0 : l)}`;
    hits.push(`<polygon class="wall-hit" data-wall="${e}" points="${pt(IN, -IN)} ${pt(H, -H)} ${pt(OUT, -H)} ${pt(OUT, H)} ${pt(H, H)} ${pt(IN, IN)}"/>`);
  }
  parts.push(hits.join(''));
  for (const e of mk.breakChoices ?? []) {
    const [x1, y1, x2, y2] = edgeLine(e);
    parts.push(`<line class="wall-hit" data-break="${e}" x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}"/>`);
  }
  return `<svg class="board${boardArt ? ' has-art' : ''}" viewBox="0 0 ${SIZE} ${SIZE + DEPTH}" xmlns="http://www.w3.org/2000/svg">${parts.join('')}</svg>`;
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

/** 홈 화면의 작은 나무 판 (4×4, 벽 몇 개 + 말 둘) */
export function logoSvg(faces?: [ZodiacId, ZodiacId]): string {
  const P = 'wl-';
  const C = 30, O = 20;
  const cells = Array.from({ length: 16 }, (_, i) => {
    const x = i % 4, y = Math.floor(i / 4);
    const own = x < 2 && y < 2 ? ' own mine' : x >= 2 && y >= 2 ? ' own theirs' : (x + y) % 2 ? ' alt' : '';
    return `<rect class="cell${own}" x="${O + x * C + 1.5}" y="${O + y * C + 1.5}" width="${C - 3}" height="${C - 3}" rx="5"/>`;
  }).join('');
  const bar = (x: number, y: number, v: boolean, cls: string) => {
    const w = v ? 8 : C - 4, h = v ? C - 4 : 8;
    const href = art(`wall${v ? 'V' : 'H'}${cls === 'mine' ? 'A' : 'B'}`);
    if (href) { const iw = v ? 8.5 : C, ih = v ? C + 3 : 12; return `<image href="${href}" x="${x - iw / 2}" y="${y - ih / 2 + 0.5}" width="${iw}" height="${ih}" preserveAspectRatio="none"/>`; }
    return `<g class="wall ${cls}"><rect class="w-depth" x="${x - w / 2}" y="${y - h / 2 + 2}" width="${w}" height="${h}" rx="4"/><rect class="w-body" x="${x - w / 2}" y="${y - h / 2}" width="${w}" height="${h}" rx="4"/></g>`;
  };
  const piece = (x: number, y: number, side: Side, face: ZodiacId | undefined) => {
    const href = face ? faceHref(face) : null;
    // 받은 받침 그림이 있으면 게임 판의 말과 같은 모습으로 (받침 위에 얼굴). 못 읽으면 아래의 팀 색 고리 돌
    const base = art(side === 'mine' ? 'baseA' : 'baseB');
    if (base && href) {
      return `<g transform="translate(${x} ${y})"><image href="${base}" x="-14.5" y="-9" width="29" height="23.5" preserveAspectRatio="none"/><g transform="translate(0 -4.5)"><circle r="9.5" fill="var(--team-${side === 'mine' ? 'a' : 'b'})" stroke="var(--outline)" stroke-width="1.6"/><circle cx="-3" cy="0.5" r="1.4" fill="var(--outline)"/><circle cx="3" cy="0.5" r="1.4" fill="var(--outline)"/></g>
      <g class="zwrap" transform="translate(0 -4.5)"><circle r="9.5" fill="var(--panel)" stroke="var(--outline)" stroke-width="1.6"/><image class="zface" data-z="${face}" href="${href}" x="-10.5" y="-10" width="21" height="21" clip-path="url(#${P}clip)" preserveAspectRatio="xMidYMid slice"/></g></g>`;
    }
    return `<g transform="translate(${x} ${y})"><ellipse cx="0" cy="12" rx="11" ry="3.5" fill="var(--outline)" opacity="0.22"/>
      <circle r="13" fill="var(--team-${side === 'mine' ? 'a' : 'b'})" stroke="var(--outline)" stroke-width="3"/>
      <circle cx="-3.5" cy="1" r="1.8" fill="var(--outline)"/><circle cx="3.5" cy="1" r="1.8" fill="var(--outline)"/>
      ${href ? `<g class="zwrap"><circle r="9.5" fill="var(--panel)" stroke="var(--outline)" stroke-width="1.6"/><image class="zface" data-z="${face}" href="${href}" x="-10.5" y="-10" width="21" height="21" clip-path="url(#${P}clip)" preserveAspectRatio="xMidYMid slice"/></g>` : ''}</g>`;
  };
  return `<svg viewBox="0 0 160 166" class="logo-board" aria-hidden="true">${defs(P).replace('<circle r="25"/>', '<circle r="9.5"/>')}
    <rect x="4" y="10" width="152" height="152" rx="20" fill="var(--outline)"/>
    ${art('board')
      ? `<rect x="2.5" y="2.5" width="155" height="155" rx="21" fill="var(--outline)"/><image href="${art('board')}" x="4" y="4" width="152" height="152" preserveAspectRatio="none"/>`
      : `<rect x="4" y="4" width="152" height="152" rx="20" fill="url(#${P}frame)" stroke="var(--outline)" stroke-width="5"/>
    <rect x="15" y="15" width="130" height="130" rx="9" fill="url(#${P}wood)" stroke="var(--outline)" stroke-width="3.5"/>
    <rect x="17" y="17" width="126" height="126" rx="8" fill="url(#${P}grain)"/>`}${cells}
    ${bar(O + 2 * C, O + C * 0.5, true, 'mine')}${bar(O + 2 * C, O + C * 1.5, true, 'mine')}${bar(O + C * 0.5, O + 2 * C, false, 'mine')}${bar(O + C * 1.5, O + 2 * C, false, 'mine')}
    ${bar(O + 2 * C, O + C * 2.5, true, 'theirs')}${bar(O + 2 * C, O + C * 3.5, true, 'theirs')}${bar(O + C * 2.5, O + 2 * C, false, 'theirs')}${bar(O + C * 3.5, O + 2 * C, false, 'theirs')}
    ${piece(O + C * 0.5 + 2, O + C * 0.5 + 2, 'mine', faces?.[0])}${piece(O + C * 3.5 - 2, O + C * 3.5 - 2, 'theirs', faces?.[1])}</svg>`;
}

/**
 * 홈의 '처음이면 이렇게!' 3단계 그림 (작은 판: 말 고르기 → 두 칸까지 이동 → 벽 세우기).
 * 판 면 · 말 받침 + 쥐 얼굴 · 세로 벽은 게임과 같은 받은 그림을 쓰고, 못 읽으면 코드 그림 (단풍나무 색 면 · 파란 돌 · 파란 막대).
 */
export function guideSvg(): string {
  const C = 28, OX = 6, OY = 4;
  const board = art('board'), base = art('baseA'), wallV = art('wallVA');
  const face = faceHref(MY_GUIDE_FACE);
  // 판: 받은 나무 판의 왼쪽 위 귀퉁이(틀 + 면)를 잘라 보여 준다
  const frame = board
    ? `<rect x="2" y="3" width="92" height="61" rx="9" fill="var(--outline)"/><clipPath id="wg-clip"><rect x="2" y="1" width="92" height="59" rx="8"/></clipPath>
      <g clip-path="url(#wg-clip)"><svg x="2" y="1" width="92" height="59" viewBox="46 46 280 180" preserveAspectRatio="xMidYMid slice"><image href="${board}" width="730" height="730"/></svg></g>
      <rect x="2" y="1" width="92" height="59" rx="9" fill="none" stroke="var(--outline)" stroke-width="2.5"/>`
    : `<rect x="2" y="2" width="92" height="62" rx="9" fill="var(--outline)"/><rect x="2" y="1" width="92" height="59" rx="9" fill="var(--nyang-maple)" stroke="var(--outline)" stroke-width="2.5"/>`;
  const cell = (x: number, y: number, cls = '') => `<rect class="g-cell ${cls}" x="${OX + x * C + 1.5}" y="${OY + y * C + 1.5}" width="${C - 3}" height="${C - 3}" rx="5"/>`;
  const grid = (cls: (x: number, y: number) => string) => [0, 1].map((y) => [0, 1, 2].map((x) => cell(x, y, cls(x, y))).join('')).join('');
  const at = (x: number, y: number) => `${OX + (x + 0.5) * C} ${OY + (y + 0.5) * C}`;
  const stoneArt = base
    ? `<image href="${base}" x="-12.5" y="-7.5" width="25" height="20.5" preserveAspectRatio="none"/>
      <g transform="translate(0 -4)"><circle r="8.6" fill="var(--panel)" stroke="var(--outline)" stroke-width="1.6"/>
      ${face ? `<image class="zface" data-z="${MY_GUIDE_FACE}" href="${face}" x="-9.4" y="-8.8" width="18.8" height="18.8" clip-path="circle(8px at 9.4px 8.8px)" preserveAspectRatio="xMidYMid slice"/>` : `<circle cx="-2.8" cy="-0.5" r="1.4" fill="var(--outline)"/><circle cx="2.8" cy="-0.5" r="1.4" fill="var(--outline)"/>`}</g>`
    : `<circle r="10" fill="var(--team-a)" stroke="var(--outline)" stroke-width="2.5"/>
    <circle cx="-3.2" cy="-0.5" r="1.6" fill="var(--outline)"/><circle cx="3.2" cy="-0.5" r="1.6" fill="var(--outline)"/><path d="M-2.4 3.6 Q0 5.6 2.4 3.6" stroke="var(--outline)" stroke-width="1.4" fill="none" stroke-linecap="round"/>`;
  const piece = (x: number, y: number, extra = '') => `<g transform="translate(${at(x, y)})">${extra}${stoneArt}</g>`;
  const one = `${frame}${grid(() => '')}${piece(1, 0, `<circle class="g-halo" r="13.5"${base ? ' cy="-1"' : ''}/>`)}
    <g transform="translate(58 34) rotate(-28)"><rect x="-5" y="-2" width="10" height="22" rx="5" fill="var(--white)" stroke="var(--outline)" stroke-width="2.2"/><path d="M-9 -7 L-12 -12 M0 -9 V-15 M9 -7 L12 -12" stroke="var(--outline)" stroke-width="2.2" stroke-linecap="round"/></g>`;
  const two = `${frame}${grid((x, y) => (x === 0 && y === 1 ? '' : x + (1 - y) <= 2 && !(x === 2 && y === 0) ? 'reach' : ''))}
    <path class="g-arrow" d="M${OX + 0.5 * C + 13} ${OY + 1.5 * C} H${OX + 2.5 * C - 5}"/><path d="M${OX + 2.5 * C + 3} ${OY + 1.5 * C} l-8 -5.5 v11 z" fill="var(--outline)"/>${piece(0, 1)}
    <path class="g-loop" d="M${OX + 0.5 * C - 7} ${OY + 1.5 * C - 13} a8 8 0 1 1 14 0"/><path d="M${OX + 0.5 * C + 10.5} ${OY + 1.5 * C - 13.5} l-6.5 -1 l4.5 -5 z" fill="var(--outline)"/>`;
  const wx = OX + 2 * C;
  // 벽: 받은 세로 벽 그림 두 칸 (칸마다 하나씩, 게임 판과 같다)
  const wall = wallV
    ? [0, 1].map((y) => `<image href="${wallV}" x="${wx - 3.8}" y="${OY + y * C - 0.5}" width="7.6" height="${C + 2.6}" preserveAspectRatio="none"/>`).join('')
    : `<rect x="${wx - 4.5}" y="${OY + 7.5}" width="9" height="${C * 2 - 13}" rx="4.5" fill="var(--outline)"/><rect x="${wx - 4.5}" y="${OY + 5}" width="9" height="${C * 2 - 13}" rx="4.5" fill="var(--team-a)" stroke="var(--outline)" stroke-width="2.2"/>`;
  const three = `${frame}${grid((x) => (x < 2 ? 'own' : ''))}${piece(1, 1)}${wall}
    <path d="M${wx + 9} ${OY + 10} l6 -4 M${wx + 10} ${OY + 28} h7 M${wx + 9} ${OY + 46} l6 4" stroke="var(--outline)" stroke-width="2.2" stroke-linecap="round"/>`;
  const step = (n: number, pic: string, text: string) => `<li><svg viewBox="0 0 96 66" class="${board ? 'has-art' : ''}" aria-hidden="true">${pic}</svg><span><i>${n}</i>${text}</span></li>`;
  return `<ol class="guide-steps">${step(1, one, '말 고르기')}${step(2, two, '1~2칸 이동<small>제자리는 안 돼요</small>')}${step(3, three, '벽 하나 세우기<small>땅을 넓혀요</small>')}</ol>`;
}
