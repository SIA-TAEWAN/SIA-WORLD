// 시아스와이프 테마: 판과 타일 모양만 바꾼다 (점수 · 규칙과 상관없음). 정령의 색 구별 · 얼굴 · 숫자 읽기 쉬움은 모든 테마에서 그대로.
// 기본 'basic' 은 무료, 나머지는 해피코인 THEME_PRICE 개 (목록 · 값은 theme-data.ts)
import * as SPR from '../../../pang/src/game/spirits.js';
import { drawSeason } from '../../../../shared/season.js';
import { COLOR, css, PANG } from '../../../../shared/theme.js';
import type { ThemeId } from './theme-data.ts';
import { drawTileArt, needArt, onArt } from './art.ts';
export { THEME_IDS, THEME_PRICE, type ThemeId } from './theme-data.ts';


/** 칸 바탕 색 [밝은 위, 아래, 외곽선] (시아블록과 같은 값 — 시아팡팡 정령 빛 색 PC 를 진하게) */
export const TILE: Record<string, [string, string, string]> = {
  fire: ['#FFB067', '#F26A21', '#8A3510'],
  water: ['#8FD0FF', '#2F86E8', '#123E7A'],
  wind: ['#A8F5DD', '#2FBF9C', '#145A4C'],
  bolt: ['#FFF09A', '#F4C21C', '#7A5A08'],
  leaf: ['#B5EE8C', '#4FAE36', '#21561A'],
  earth: ['#E0B080', '#9C6436', '#4A2A12'],
  light: ['#FFFFFF', '#F3E6BE', '#9A7A2A'],
  dark: ['#B48BF0', '#5B2FA8', '#24104C'],
  heart: ['#FFC2DA', '#F2649C', '#7A1F48'],
};

/** 숫자 → 정령: 1 물(파랑) · 2 불(빨강) 두 아기 정령, 3 부터는 숫자 카드에 정령 아홉이 차례로 (768 위는 왕관 쓴 빛 정령) */
const CARD_SPIRITS = ['wind', 'leaf', 'bolt', 'earth', 'heart', 'dark', 'water', 'fire', 'light'];
export function spiritOf(v: number): string {
  if (v === 1) return 'water';
  if (v === 2) return 'fire';
  const n = Math.round(Math.log2(Math.max(3, v) / 3));
  return CARD_SPIRITS[Math.min(CARD_SPIRITS.length - 1, n)];
}
/** 768 보다 큰 숫자: 왕관 */
export const crowned = (v: number) => v > 768;

type Ctx = CanvasRenderingContext2D;
type Pal = [string, string, string];
export interface Theme {
  id: ThemeId;
  name: string;
  icon: string;
  desc: string;
  /** 판 바닥 · 빈 칸 두 색 */
  board: string; cell: string; cellAlt: string;
  /** 칸 테두리 선 (네온) */
  grid?: string;
  /** 판 둘레 금테 (보석함) */
  frame?: string;
  /** 사탕 지팡이 테두리 · 내리는 눈 (크리스마스) */
  candy?: boolean; snow?: boolean;
  /** 받은 그림(art.ts)을 쓴다: 타일 바탕 12장 · 판(기본 = 밤하늘 한 장, 파는 테마 = 빈 칸 그림) · 화면 바탕(style.css). 못 읽으면 body · cell · page 로 그린다 */
  art?: boolean;
  /** 화면 바탕 (없으면 하늘) */
  page?: string;
  /** 숫자 카드(3 이상) 바탕을 얼마나 희게 (0 = 정령 색 그대로) */
  cardWhite: number;
  /** px 크기 칸에 타일 바탕 그리기 (pal = [위, 아래, 외곽선]) */
  body(x: Ctx, pal: Pal, px: number, k: string, card: boolean): void;
  /** 숫자 글자 [채움, 외곽선] */
  ink(pal: Pal, k: string, card: boolean): [string, string];
}

export function rr(x: Ctx, X: number, Y: number, w: number, h: number, r: number) {
  x.beginPath(); x.moveTo(X + r, Y); x.arcTo(X + w, Y, X + w, Y + h, r); x.arcTo(X + w, Y + h, X, Y + h, r); x.arcTo(X, Y + h, X, Y, r); x.arcTo(X, Y, X + w, Y, r); x.closePath();
}
const hx = (h: string) => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));
const toHex = (a: number[]) => '#' + a.map(v => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('');
/** 두 색 섞기 (t = 0 → a, 1 → b) */
export const mix = (a: string, b: string, t: number) => { const A = hx(a), B = hx(b); return toHex(A.map((v, i) => v + (B[i] - v) * t)); };
const lw = (px: number, f: number) => Math.max(1, px * f);
/** 어두운 글자 + 흰 테. 빛 정령(768 부터)의 금색은 크림 바탕에서 흐려 보여 갈색 쪽으로 진하게 */
const darkInk = (pal: Pal, k?: string): [string, string] => [k === 'light' ? mix(pal[2], '#3a2408', 0.6) : pal[2], '#ffffff'];
const whiteInk = (pal: Pal): [string, string] => ['#ffffff', pal[2]];

function basic(x: Ctx, [top, bot, line]: Pal, px: number, _k: string, card: boolean) {
  const pad = px * 0.04, w = px - pad * 2, r = px * 0.18;
  // 아래 두께 (스티커 · 장난감 카드 느낌)
  rr(x, pad, pad + px * 0.05, w, w - px * 0.05, r); x.fillStyle = card ? mix(bot, line, 0.35) : line; x.fill();
  const g = x.createLinearGradient(0, pad, 0, pad + w);
  g.addColorStop(0, top); g.addColorStop(1, bot);
  rr(x, pad, pad, w, w - px * 0.06, r); x.fillStyle = g; x.fill();
  rr(x, pad, pad, w, w, r); x.lineWidth = lw(px, 0.04); x.strokeStyle = line; x.stroke();
  x.save(); rr(x, pad, pad, w, w - px * 0.06, r); x.clip();
  x.fillStyle = 'rgba(255,255,255,0.3)'; x.beginPath(); x.ellipse(px * 0.36, px * 0.16, px * 0.32, px * 0.1, -0.2, 0, Math.PI * 2); x.fill();
  x.restore();
}

function jelly(x: Ctx, [t, b, l]: Pal, px: number) {
  const p = px * 0.05, w = px - p * 2, r = px * 0.32;
  const g = x.createLinearGradient(0, p, 0, p + w); g.addColorStop(0, mix(t, '#ffffff', 0.25)); g.addColorStop(1, mix(b, t, 0.15));
  rr(x, p, p, w, w, r); x.fillStyle = g; x.fill(); x.lineWidth = lw(px, 0.05); x.strokeStyle = mix(l, b, 0.3); x.stroke();
  x.save(); rr(x, p, p, w, w, r); x.clip();
  x.fillStyle = 'rgba(255,255,255,.5)'; x.beginPath(); x.ellipse(px * 0.36, px * 0.18, px * 0.26, px * 0.09, -0.3, 0, 7); x.fill();
  x.fillStyle = 'rgba(255,255,255,.75)'; x.beginPath(); x.arc(px * 0.8, px * 0.8, px * 0.05, 0, 7); x.fill();
  x.fillStyle = 'rgba(0,0,0,.07)'; x.fillRect(p, px * 0.8, w, px * 0.2);
  x.restore();
}

function gem(x: Ctx, [t, b]: Pal, px: number) {
  const p = px * 0.05, w = px - p * 2, c = px * 0.18, i = px * 0.13, iw = px - i * 2;
  const outline = () => {
    x.beginPath();
    [[p + c, p], [p + w - c, p], [p + w, p + c], [p + w, p + w - c], [p + w - c, p + w], [p + c, p + w], [p, p + w - c], [p, p + c]]
      .forEach(([X, Y], n) => (n ? x.lineTo(X, Y) : x.moveTo(X, Y)));
    x.closePath();
  };
  const quad = (a: number[][], fill: string) => { x.fillStyle = fill; x.beginPath(); a.forEach(([X, Y], n) => (n ? x.lineTo(X, Y) : x.moveTo(X, Y))); x.closePath(); x.fill(); };
  outline(); x.fillStyle = b; x.fill();
  quad([[p + c, p], [p + w - c, p], [i + iw, i], [i, i]], mix(t, '#ffffff', 0.2));
  quad([[p + c, p + w], [p + w - c, p + w], [i + iw, i + iw], [i, i + iw]], mix(b, '#000000', 0.2));
  quad([[p, p + c], [p, p + w - c], [i, i + iw], [i, i]], mix(t, b, 0.45));
  quad([[p + w, p + c], [p + w, p + w - c], [i + iw, i + iw], [i + iw, i]], mix(b, '#000000', 0.08));
  const g = x.createLinearGradient(i, i, i + iw, i + iw); g.addColorStop(0, mix(t, '#ffffff', 0.15)); g.addColorStop(1, mix(t, b, 0.4));
  x.fillStyle = g; x.fillRect(i, i, iw, iw);
  outline(); x.lineWidth = lw(px, 0.04); x.strokeStyle = '#d9b45a'; x.stroke();
}

function wood(x: Ctx, [t, b, l]: Pal, px: number) {
  const p = px * 0.04, w = px - p * 2, r = px * 0.12;
  const base = mix(b, '#c9a27a', 0.18), hi = mix(t, '#e9d2b0', 0.2);
  rr(x, p, p, w, w, r); x.fillStyle = mix(b, '#3a2210', 0.35); x.fill();
  rr(x, p, p, w, w - px * 0.07, r); x.fillStyle = base; x.fill();
  rr(x, p + px * 0.07, p + px * 0.05, w - px * 0.14, w - px * 0.2, r * 0.7); x.fillStyle = mix(hi, base, 0.45); x.fill();
  x.save(); rr(x, p, p, w, w - px * 0.07, r); x.clip();
  x.strokeStyle = 'rgba(60,30,10,.12)'; x.lineWidth = lw(px, 0.02);
  for (let j = 0; j < 4; j++) { const y = px * (0.2 + j * 0.2); x.beginPath(); x.moveTo(p, y); x.bezierCurveTo(px * 0.35, y - px * 0.05, px * 0.65, y + px * 0.05, p + w, y); x.stroke(); }
  x.restore();
  rr(x, p, p, w, w, r); x.lineWidth = lw(px, 0.035); x.strokeStyle = mix(l, '#3a2210', 0.3); x.stroke();
}

function neon(x: Ctx, _pal: Pal, px: number, k: string, card: boolean) {
  const pc = (SPR.PC as Record<string, string>)[k];
  const c = 'rgb(' + pc + ')';
  const p = px * 0.08, w = px - p * 2, r = px * 0.2;
  rr(x, p, p, w, w, r); x.fillStyle = 'rgba(' + pc + ',' + (card ? 0.1 : 0.22) + ')'; x.fill();
  x.save(); x.shadowColor = c; x.shadowBlur = px * 0.2; x.lineWidth = Math.max(1.5, px * (card ? 0.05 : 0.07)); x.strokeStyle = c; rr(x, p, p, w, w, r); x.stroke(); x.stroke(); x.restore();
  x.lineWidth = lw(px, 0.02); x.strokeStyle = 'rgba(255,255,255,.85)'; rr(x, p, p, w, w, r); x.stroke();
}

function xmas(x: Ctx, pal: Pal, px: number) {
  const [t, b, l] = pal;
  const p = px * 0.05, w = px - p * 2, r = px * 0.18;
  const g = x.createLinearGradient(0, p, 0, p + w); g.addColorStop(0, t); g.addColorStop(1, b);
  rr(x, p, p, w, w, r); x.fillStyle = g; x.fill();
  // 위에 소복이 쌓인 눈
  x.save(); rr(x, p, p, w, w, r); x.clip();
  x.fillStyle = '#ffffff'; x.beginPath(); x.moveTo(p, p); x.lineTo(p + w, p); x.lineTo(p + w, px * 0.17);
  for (const [a, y] of [[0.86, 0.14], [0.78, 0.21], [0.7, 0.15], [0.58, 0.17], [0.5, 0.24], [0.42, 0.17], [0.3, 0.15], [0.22, 0.22], [0.14, 0.15]]) x.lineTo(px * a, px * y);
  x.lineTo(p, px * 0.18); x.closePath(); x.fill();
  x.restore();
  rr(x, p, p, w, w, r); x.lineWidth = lw(px, 0.045); x.strokeStyle = l; x.stroke();
}

const neonInk = (_pal: Pal, k: string): [string, string] => ['#ffffff', 'rgb(' + (SPR.PC as Record<string, string>)[k] + ')'];

export const THEMES: Theme[] = [
  { id: 'basic', name: '기본', icon: '✨', desc: '밤하늘 판에 정령 무늬 숫자 카드', art: true, board: css(PANG.board), cell: css(PANG.cell), cellAlt: css(PANG.cellAlt), cardWhite: 0.86, body: basic, ink: (p, k, card) => (card ? darkInk(p, k) : whiteInk(p)) },
  { id: 'jelly', art: true, name: '젤리 사탕', icon: '🍬', desc: '말랑하고 동글동글한 젤리 타일', board: '#5a3a78', cell: '#6a4688', cellAlt: '#744f92', page: 'linear-gradient(180deg,#ffb8d9 0,#e7c8ff 300px,#ffe6f2 100%)', cardWhite: 0.62, body: jelly, ink: (p, k, card) => (card ? darkInk(p, k) : whiteInk(p)) },
  { id: 'gem', art: true, name: '보석함', icon: '💎', desc: '깎은 보석 타일과 금테 벨벳 판', board: '#141634', cell: '#1d2048', cellAlt: '#222552', frame: '#d9b45a', page: 'linear-gradient(180deg,#2c2f6e 0,#5a3f8c 300px,#8a6bb0 100%)', cardWhite: 0.55, body: gem, ink: (p, k, card) => (card ? darkInk(p, k) : whiteInk(p)) },
  { id: 'wood', art: true, name: '원목 장난감', icon: '🪵', desc: '색칠한 나무 숫자 블록과 원목 판', board: '#6b4428', cell: '#d9b58a', cellAlt: '#cfa87c', page: 'linear-gradient(180deg,#8fcf8a 0,#cfe8c2 300px,#f3e2bf 100%)', cardWhite: 0.55, body: wood, ink: (p, k, card) => (card ? darkInk(p, k) : whiteInk(p)) },
  { id: 'neon', art: true, name: '네온 오락실', icon: '🌃', desc: '깜깜한 화면에 빛나는 네온 숫자', board: '#07071a', cell: '#0f0f2a', cellAlt: '#121232', grid: 'rgba(120,200,255,.18)', page: 'linear-gradient(180deg,#0b0b1e 0,#22123c 300px,#3a1450 100%)', cardWhite: 0, body: neon, ink: neonInk },
  { id: 'xmas', art: true, name: '크리스마스', icon: '🎄', desc: '눈 덮인 타일, 사탕 지팡이 테두리, 내리는 눈', board: '#123a2a', cell: '#184833', cellAlt: '#1c5039', candy: true, snow: true, page: 'linear-gradient(180deg,#1b2a5c 0,#3a2a60 300px,#7a1f2e 100%)', cardWhite: 0.8, body: xmas, ink: (p, k, card) => (card ? darkInk(p, k) : whiteInk(p)) },
];
export const themeOf = (id: string | null | undefined): Theme => THEMES.find(t => t.id === id) ?? THEMES[0];
export const isThemeId = (id: unknown): id is ThemeId => typeof id === 'string' && THEMES.some(t => t.id === id);

/** 지금 쓰는 테마 (판 · 타일 · 화면 바탕이 따른다) */
let current: Theme = THEMES[0];
export const theme = () => current;
const listeners: (() => void)[] = [];
/** 테마가 바뀔 때 (타일 그림 다시 만들기 등) */
export const onTheme = (cb: () => void) => { listeners.push(cb); };
// 그림이 늦게 오면 타일을 다시 만든다
onArt(() => { for (const cb of listeners) cb(); });
export function useTheme(id: string) {
  current = themeOf(id);
  if (current.art) void needArt(current.id);
  document.body.style.background = current.page ? current.page + ' fixed' : '';
  document.body.dataset.theme = current.id;
  for (const cb of listeners) cb();
}

/** 타일 하나 그리기 (px 크기 정사각형): 바탕 → 숫자(위) → 정령 얼굴(아래) → 왕관 */
export function paintTile(x: Ctx, v: number, px: number, th: Theme = current, font = 'sans-serif') {
  const k = spiritOf(v), card = v >= 3;
  const base = TILE[k];
  const pal: Pal = card && th.cardWhite ? [mix(base[0], '#ffffff', th.cardWhite), mix(base[1], '#ffffff', th.cardWhite * 0.78), base[2]] : base;
  // 받은 타일 그림 (단계마다 다른 테두리 · 무늬, 아래 두께 포함) — 없으면 코드로 그린 바탕
  const pic = !!th.art && drawTileArt(x, th.id, v, px);
  if (!pic) th.body(x, pal, px, k, card);
  // 정령 얼굴 (아래쪽. 타일 그림은 아래에 두께가 있어 조금 올린다)
  x.save(); x.translate(px / 2, px * (pic ? 0.665 : 0.7)); const s = (px * (card ? 0.4 : 0.46)) / 50; x.scale(s, s); SPR.draw(x, k, 0.4, null, null); x.restore();
  // 왕관 (768 위): 숫자 아래 · 별 머리 위. 숫자와 겹치지 않게 작게 그리고 숫자를 조금 올린다
  const crown = crowned(v);
  if (crown) drawCrown(x, px / 2, px * (pic ? 0.5 : 0.53), px * 0.115);
  // 숫자 (위쪽, 4자리도 칸 안에 들어가게 줄인다)
  const [fill, stroke] = th.ink(pal, k, card);
  const label = String(v);
  let size = px * (pic ? 0.35 : 0.38);
  x.font = `${Math.round(size)}px ${font}`;
  const maxW = px * (pic ? 0.64 : 0.78), tw = x.measureText(label).width;
  if (tw > maxW) { size *= maxW / tw; x.font = `${Math.round(size)}px ${font}`; }
  x.textAlign = 'center'; x.textBaseline = 'middle'; x.lineJoin = 'round';
  const y = px * (pic ? 0.32 : 0.33) - (crown ? px * 0.035 : 0);
  x.lineWidth = Math.max(2, size * 0.16); x.strokeStyle = stroke; x.strokeText(label, px / 2, y);
  x.fillStyle = fill; x.fillText(label, px / 2, y);
}

/** 작은 왕관 (가운데 아래 X, Y · 너비 w) */
export function drawCrown(x: Ctx, X: number, Y: number, w: number) {
  x.save();
  x.beginPath();
  x.moveTo(X - w, Y); x.lineTo(X - w, Y - w * 0.7); x.lineTo(X - w * 0.5, Y - w * 0.25); x.lineTo(X, Y - w * 0.95); x.lineTo(X + w * 0.5, Y - w * 0.25); x.lineTo(X + w, Y - w * 0.7); x.lineTo(X + w, Y);
  x.closePath();
  x.fillStyle = css(COLOR.primary); x.fill(); x.lineWidth = Math.max(1, w * 0.14); x.strokeStyle = css(COLOR.ink); x.stroke();
  x.fillStyle = css(COLOR.pink); x.beginPath(); x.arc(X, Y - w * 0.35, w * 0.14, 0, 7); x.fill();
  x.restore();
}

/** 판 장식 (금테 · 사탕 지팡이 테두리 · 내리는 눈). 판 타일 위에 그린다 */
export function decorateBoard(x: Ctx, W: number, T: number) {
  const th = current;
  if (th.frame) { x.lineWidth = 3; x.strokeStyle = th.frame; rr(x, 1.5, 1.5, W - 3, W - 3, 12); x.stroke(); }
  if (th.candy) {
    x.save(); x.lineWidth = 5; x.strokeStyle = '#ffffff'; rr(x, 2.5, 2.5, W - 5, W - 5, 12); x.stroke();
    x.setLineDash([9, 9]); x.lineDashOffset = -T * 6; x.strokeStyle = '#e0303a'; x.stroke(); x.restore();
  }
  if (!th.snow) drawSeason(x, W, W, T, 18, 0.6); // 계절 꾸미기 (shared/season.js): 파는 눈 테마가 아니면 계절 것을 옅게
  if (th.snow) {
    x.fillStyle = 'rgba(255,255,255,.8)';
    for (let i = 0; i < 26; i++) {
      const sx = (((i * 73.1) % W) + Math.sin(T * 0.8 + i) * 6 + W) % W, sy = (i * 41.7 + T * 14 * (0.6 + (i % 5) * 0.15)) % W;
      x.beginPath(); x.arc(sx, sy, 1 + (i % 3) * 0.7, 0, 7); x.fill();
    }
  }
}
