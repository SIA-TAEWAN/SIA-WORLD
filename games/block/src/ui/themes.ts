// 시아블록 테마: 판과 블록 모양만 바꾼다 (점수 · 규칙과 상관없음). 정령 9종의 색 구별과 얼굴은 모든 테마에서 그대로.
// 기본 'basic' 은 무료, 나머지는 해피코인 THEME_PRICE 개 (목록 · 값은 theme-data.ts)
import * as SPR from '../../../pang/src/game/spirits.js';
import { drawSeason } from '../../../../shared/season.js';

import type { ThemeId } from './theme-data.ts';
export { THEME_IDS, THEME_PRICE, type ThemeId } from './theme-data.ts';

/** 칸 바탕 색 [밝은 위, 아래, 외곽선] — 정령 9종이 서로 겹치지 않게 (시아팡팡 정령 빛 색 PC 를 진하게) */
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

type Ctx = CanvasRenderingContext2D;
export interface Theme {
  id: ThemeId;
  name: string;
  icon: string;
  desc: string;
  /** 판 바닥 · 칸 두 색 */
  board: string; cell: string; cellAlt: string;
  /** 칸 테두리 선 (네온) */
  grid?: string;
  /** 판 둘레 금테 (보석함) */
  frame?: string;
  /** 사탕 지팡이 테두리 · 내리는 눈 (크리스마스) */
  candy?: boolean; snow?: boolean;
  /** 판 바탕 그림 위에 비치게 얹는 칸 두 색 (그림이 없으면 cell · cellAlt) */
  tint: [string, string];
  /** 화면 바탕 (없으면 하늘) */
  page?: string;
  /** px 크기 칸에 정령 k 블록 그리기 */
  tile(x: Ctx, k: string, px: number): void;
}

export function rr(x: Ctx, X: number, Y: number, w: number, h: number, r: number) {
  x.beginPath(); x.moveTo(X + r, Y); x.arcTo(X + w, Y, X + w, Y + h, r); x.arcTo(X + w, Y + h, X, Y + h, r); x.arcTo(X, Y + h, X, Y, r); x.arcTo(X, Y, X + w, Y, r); x.closePath();
}
const hx = (h: string) => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));
/** 두 색 섞기 (t = 0 → a, 1 → b) */
export const mix = (a: string, b: string, t: number) => { const A = hx(a), B = hx(b); return 'rgb(' + A.map((v, i) => Math.round(v + (B[i] - v) * t)).join(',') + ')'; };
/** 정령 얼굴 (몸 반지름 약 20 → 칸의 sc 만큼) */
export function face(x: Ctx, k: string, px: number, sc = 0.7) {
  x.save(); x.translate(px / 2, px / 2 + px * 0.02); const s = (px * sc) / 50; x.scale(s, s); SPR.draw(x, k, 0.4, null, null); x.restore();
}
const lw = (px: number, f: number) => Math.max(1, px * f);

// ---------- 테마 그림 (SpriteCook, art/spritecook/block/build.py) ----------
// 테마마다 블록 9색 시트 (128px 칸 3×3, SPIRITS 순서 · 얼굴 없음) 와 판 바탕 한 장. 기본 테마 것은 바로, 파는 테마 것은 쓸 때 불러온다.
// 못 불러오면 아래 코드 그림 그대로.
const ART_CELL = 128;
const ORDER = ['fire', 'water', 'wind', 'bolt', 'leaf', 'earth', 'light', 'dark', 'heart'];
// 운영 빌드는 base './' 라 주소는 여기서 전체 주소로 만든다 (Vite 가 묶도록 하나씩 적는다)
const TILES: Record<string, string> = {
  basic: new URL('../art/tiles.webp', import.meta.url).href,
  jelly: new URL('../art/tiles-jelly.webp', import.meta.url).href,
  gem: new URL('../art/tiles-gem.webp', import.meta.url).href,
  wood: new URL('../art/tiles-wood.webp', import.meta.url).href,
  neon: new URL('../art/tiles-neon.webp', import.meta.url).href,
  xmas: new URL('../art/tiles-xmas.webp', import.meta.url).href,
};
const BOARDS: Record<string, string> = {
  basic: new URL('../art/board.webp', import.meta.url).href,
  jelly: new URL('../art/board-jelly.webp', import.meta.url).href,
  gem: new URL('../art/board-gem.webp', import.meta.url).href,
  wood: new URL('../art/board-wood.webp', import.meta.url).href,
  neon: new URL('../art/board-neon.webp', import.meta.url).href,
  xmas: new URL('../art/board-xmas.webp', import.meta.url).href,
};
/** 주소 → 그림 (null = 불러오는 중이거나 실패) */
const pics = new Map<string, HTMLImageElement | null>();
let artV = 0;
const artWaiters: (() => void)[] = [];
/** 그림이 불러와질 때마다 올라간다 (칸 · 판 그림 캐시 열쇠에 넣는다) */
export const artVersion = () => artV;
/** 그림이 불러와졌을 때 부를 것 (캐시 비우기 · 테마 창 다시 그리기) */
export const onArt = (fn: () => void) => { artWaiters.push(fn); };
function pic(url: string | undefined, min: number): HTMLImageElement | null {
  if (!url || typeof Image === 'undefined') return null;
  const have = pics.get(url);
  if (have !== undefined) return have;
  pics.set(url, null);
  const im = new Image();
  im.onload = () => { if (im.naturalWidth >= min && im.naturalHeight >= min) { pics.set(url, im); artV++; for (const f of artWaiters) f(); } };
  im.src = url;
  return null;
}
/** 테마 판 바탕 그림 (없으면 null → 한 색 판) */
export const boardArt = (id = 'basic') => pic(BOARDS[id], 1);
pic(TILES.basic, ART_CELL * 3); pic(BOARDS.basic, 1);

/** 테마 시트의 정령 k 칸을 px 칸에 깐다. 그림이 없으면 false (코드 그림으로) */
function sheetTile(x: Ctx, id: string, k: string, px: number): boolean {
  const im = pic(TILES[id], ART_CELL * 3), at = ORDER.indexOf(k);
  if (!im || at < 0) return false;
  const pad = px * 0.02;
  x.imageSmoothingEnabled = true; x.imageSmoothingQuality = 'high';
  x.drawImage(im, (at % 3) * ART_CELL, Math.floor(at / 3) * ART_CELL, ART_CELL, ART_CELL, pad, pad, px - pad * 2, px - pad * 2);
  return true;
}

function basic(x: Ctx, k: string, px: number) {
  if (sheetTile(x, 'basic', k, px)) {
    // 그림 블록은 아래쪽에 두께 띠가 있어 얼굴을 조금 올린다
    x.save(); x.translate(0, -px * 0.035); face(x, k, px, 0.66); x.restore();
    return;
  }
  const [top, bot, line] = TILE[k];
  const pad = px * 0.04, w = px - pad * 2, r = px * 0.2;
  const g = x.createLinearGradient(0, pad, 0, pad + w);
  g.addColorStop(0, top); g.addColorStop(1, bot);
  rr(x, pad, pad, w, w, r); x.fillStyle = g; x.fill();
  x.lineWidth = lw(px, 0.05); x.strokeStyle = line; x.stroke();
  // 윗부분 반짝임
  x.save(); rr(x, pad, pad, w, w, r); x.clip();
  x.fillStyle = 'rgba(255,255,255,0.28)'; x.beginPath(); x.ellipse(px * 0.38, px * 0.2, px * 0.34, px * 0.13, -0.25, 0, Math.PI * 2); x.fill();
  x.restore();
  face(x, k, px, 0.7);
}

function jelly(x: Ctx, k: string, px: number) {
  if (sheetTile(x, 'jelly', k, px)) { face(x, k, px, 0.62); return; }
  const [t, b, l] = TILE[k];
  const p = px * 0.05, w = px - p * 2, r = px * 0.34;
  const g = x.createLinearGradient(0, p, 0, p + w); g.addColorStop(0, mix(t, '#ffffff', 0.25)); g.addColorStop(1, mix(b, t, 0.15));
  rr(x, p, p, w, w, r); x.fillStyle = g; x.fill(); x.lineWidth = lw(px, 0.05); x.strokeStyle = mix(l, b, 0.3); x.stroke();
  x.save(); rr(x, p, p, w, w, r); x.clip();
  x.fillStyle = 'rgba(255,255,255,.5)'; x.beginPath(); x.ellipse(px * 0.36, px * 0.22, px * 0.28, px * 0.11, -0.3, 0, 7); x.fill();
  x.fillStyle = 'rgba(255,255,255,.75)'; x.beginPath(); x.arc(px * 0.76, px * 0.76, px * 0.06, 0, 7); x.fill();
  x.fillStyle = 'rgba(0,0,0,.08)'; x.fillRect(p, px * 0.78, w, px * 0.2);
  x.restore();
  face(x, k, px, 0.66);
}

function gem(x: Ctx, k: string, px: number) {
  if (sheetTile(x, 'gem', k, px)) { face(x, k, px, 0.5); return; }
  const [t, b, l] = TILE[k];
  const p = px * 0.05, w = px - p * 2, c = px * 0.2, i = px * 0.2, iw = px - i * 2;
  const outline = () => {
    x.beginPath();
    [[p + c, p], [p + w - c, p], [p + w, p + c], [p + w, p + w - c], [p + w - c, p + w], [p + c, p + w], [p, p + w - c], [p, p + c]]
      .forEach(([X, Y], n) => (n ? x.lineTo(X, Y) : x.moveTo(X, Y)));
    x.closePath();
  };
  const quad = (a: number[][], fill: string) => { x.fillStyle = fill; x.beginPath(); a.forEach(([X, Y], n) => (n ? x.lineTo(X, Y) : x.moveTo(X, Y))); x.closePath(); x.fill(); };
  outline(); x.fillStyle = b; x.fill();
  quad([[p + c, p], [p + w - c, p], [i + iw, i], [i, i]], mix(t, '#ffffff', 0.1));
  quad([[p + c, p + w], [p + w - c, p + w], [i + iw, i + iw], [i, i + iw]], mix(b, '#000000', 0.25));
  quad([[p, p + c], [p, p + w - c], [i, i + iw], [i, i]], mix(t, b, 0.45));
  quad([[p + w, p + c], [p + w, p + w - c], [i + iw, i + iw], [i + iw, i]], mix(b, '#000000', 0.1));
  const g = x.createLinearGradient(i, i, i + iw, i + iw); g.addColorStop(0, mix(t, b, 0.2)); g.addColorStop(1, b);
  x.fillStyle = g; x.fillRect(i, i, iw, iw);
  outline(); x.lineWidth = lw(px, 0.04); x.strokeStyle = l; x.stroke();
  // 반짝 별
  quad([[0.3, 0.12], [0.33, 0.2], [0.41, 0.23], [0.33, 0.26], [0.3, 0.34], [0.27, 0.26], [0.19, 0.23], [0.27, 0.2]].map(([X, Y]) => [X * px, Y * px]), 'rgba(255,255,255,.9)');
  face(x, k, px, 0.5);
}

function wood(x: Ctx, k: string, px: number) {
  if (sheetTile(x, 'wood', k, px)) { x.save(); x.translate(0, -px * 0.03); face(x, k, px, 0.62); x.restore(); return; }
  const [t, b, l] = TILE[k];
  const p = px * 0.04, w = px - p * 2, r = px * 0.12;
  const base = mix(b, '#c9a27a', 0.18), hi = mix(t, '#e9d2b0', 0.2);
  rr(x, p, p, w, w, r); x.fillStyle = mix(b, '#3a2210', 0.35); x.fill();
  rr(x, p, p, w, w - px * 0.08, r); x.fillStyle = base; x.fill();
  rr(x, p + px * 0.08, p + px * 0.06, w - px * 0.16, w - px * 0.22, r * 0.7); x.fillStyle = mix(hi, base, 0.45); x.fill();
  // 나뭇결
  x.save(); rr(x, p, p, w, w - px * 0.08, r); x.clip();
  x.strokeStyle = 'rgba(60,30,10,.14)'; x.lineWidth = lw(px, 0.02);
  for (let j = 0; j < 4; j++) { const y = px * (0.22 + j * 0.19); x.beginPath(); x.moveTo(p, y); x.bezierCurveTo(px * 0.35, y - px * 0.05, px * 0.65, y + px * 0.05, p + w, y); x.stroke(); }
  x.restore();
  rr(x, p, p, w, w, r); x.lineWidth = lw(px, 0.04); x.strokeStyle = mix(l, '#3a2210', 0.3); x.stroke();
  face(x, k, px, 0.62);
}

function neon(x: Ctx, k: string, px: number) {
  if (sheetTile(x, 'neon', k, px)) { face(x, k, px, 0.54); return; }
  const pc = (SPR.PC as Record<string, string>)[k];
  const c = 'rgb(' + pc + ')';
  const p = px * 0.1, w = px - p * 2, r = px * 0.2;
  rr(x, p, p, w, w, r); x.fillStyle = 'rgba(' + pc + ',.16)'; x.fill();
  x.save(); x.shadowColor = c; x.shadowBlur = px * 0.22; x.lineWidth = Math.max(1.5, px * 0.07); x.strokeStyle = c; rr(x, p, p, w, w, r); x.stroke(); x.stroke(); x.restore();
  x.lineWidth = lw(px, 0.025); x.strokeStyle = 'rgba(255,255,255,.85)'; rr(x, p, p, w, w, r); x.stroke();
  face(x, k, px, 0.56);
}

function xmas(x: Ctx, k: string, px: number) {
  if (sheetTile(x, 'xmas', k, px)) { x.save(); x.translate(0, px * 0.05); face(x, k, px, 0.56); x.restore(); return; }
  const [t, b, l] = TILE[k];
  const p = px * 0.05, w = px - p * 2, r = px * 0.2;
  const g = x.createLinearGradient(0, p, 0, p + w); g.addColorStop(0, t); g.addColorStop(1, b);
  rr(x, p, p, w, w, r); x.fillStyle = g; x.fill(); x.lineWidth = lw(px, 0.05); x.strokeStyle = l; x.stroke();
  // 위에 소복이 쌓인 눈
  x.save(); rr(x, p, p, w, w, r); x.clip();
  x.fillStyle = '#ffffff'; x.beginPath(); x.moveTo(p, p); x.lineTo(p + w, p); x.lineTo(p + w, px * 0.24);
  for (const [a, y] of [[0.86, 0.2], [0.78, 0.3], [0.7, 0.22], [0.58, 0.24], [0.5, 0.34], [0.42, 0.24], [0.3, 0.22], [0.22, 0.31], [0.14, 0.21]]) x.lineTo(px * a, px * y);
  x.lineTo(p, px * 0.25); x.closePath(); x.fill();
  x.fillStyle = 'rgba(170,200,230,.5)'; x.fillRect(p, px * 0.2, w, px * 0.015);
  x.restore();
  rr(x, p, p, w, w, r); x.strokeStyle = l; x.stroke();
  face(x, k, px, 0.58);
}

export const THEMES: Theme[] = [
  { id: 'basic', name: '기본', icon: '✨', desc: '밤하늘 판에 반짝이는 정령 블록', board: '#2b2350', cell: '#352b5e', cellAlt: '#3c3268', tint: ['rgba(150,135,225,.16)', 'rgba(150,135,225,.25)'], tile: basic },
  { id: 'jelly', name: '젤리 사탕', icon: '🍬', desc: '말랑하고 동글동글한 젤리 블록', board: '#5a3a78', cell: '#6a4688', cellAlt: '#744f92', tint: ['rgba(255,190,235,.13)', 'rgba(255,190,235,.21)'], page: 'linear-gradient(180deg,#ffb8d9 0,#e7c8ff 300px,#ffe6f2 100%)', tile: jelly },
  { id: 'gem', name: '보석함', icon: '💎', desc: '깎은 보석 블록과 금테 벨벳 판', board: '#141634', cell: '#1d2048', cellAlt: '#222552', tint: ['rgba(150,160,255,.10)', 'rgba(150,160,255,.17)'], frame: '#d9b45a', page: 'linear-gradient(180deg,#2c2f6e 0,#5a3f8c 300px,#8a6bb0 100%)', tile: gem },
  { id: 'wood', name: '원목 장난감', icon: '🪵', desc: '색칠한 나무 블록과 원목 판', board: '#6b4428', cell: '#d9b58a', cellAlt: '#cfa87c', tint: ['rgba(90,50,20,.16)', 'rgba(90,50,20,.26)'], page: 'linear-gradient(180deg,#8fcf8a 0,#cfe8c2 300px,#f3e2bf 100%)', tile: wood },
  { id: 'neon', name: '네온 오락실', icon: '🌃', desc: '깜깜한 화면에 빛나는 네온 블록', board: '#07071a', cell: '#0f0f2a', cellAlt: '#121232', tint: ['rgba(110,150,255,.07)', 'rgba(110,150,255,.12)'], grid: 'rgba(120,200,255,.18)', page: 'linear-gradient(180deg,#0b0b1e 0,#22123c 300px,#3a1450 100%)', tile: neon },
  { id: 'xmas', name: '크리스마스', icon: '🎄', desc: '눈 덮인 블록과 전나무 숲 판', board: '#123a2a', cell: '#184833', cellAlt: '#1c5039', tint: ['rgba(170,255,210,.09)', 'rgba(170,255,210,.16)'], candy: true, snow: true, page: 'linear-gradient(180deg,#1b2a5c 0,#3a2a60 300px,#7a1f2e 100%)', tile: xmas },
];
export const themeOf = (id: string | null | undefined): Theme => THEMES.find(t => t.id === id) ?? THEMES[0];
export const isThemeId = (id: unknown): id is ThemeId => typeof id === 'string' && THEMES.some(t => t.id === id);

/** 지금 쓰는 테마 (판 · 블록 · 화면 바탕이 따른다) */
let current: Theme = THEMES[0];
export const theme = () => current;
export function useTheme(id: string) {
  current = themeOf(id);
  document.body.style.background = current.page ? current.page + ' fixed' : '';
  document.body.dataset.theme = current.id;
}

/** 판 장식 (금테 · 사탕 지팡이 테두리 · 내리는 눈). 판 블록 위에 그린다 */
export function decorateBoard(x: Ctx, W: number, T: number, under: boolean) {
  const th = current;
  if (under) return;
  if (th.frame) { x.lineWidth = 3; x.strokeStyle = th.frame; rr(x, 1.5, 1.5, W - 3, W - 3, 12); x.stroke(); }
  if (th.candy) {
    x.save(); x.lineWidth = 5; x.strokeStyle = '#ffffff'; rr(x, 2.5, 2.5, W - 5, W - 5, 12); x.stroke();
    x.setLineDash([9, 9]); x.lineDashOffset = -T * 6; x.strokeStyle = '#e0303a'; x.stroke(); x.restore();
  }
  if (!th.snow) drawSeason(x, W, W, T, 26, 0.8); // 계절 꾸미기 (shared/season.js): 파는 눈 테마가 아니면 계절 것을 옅게
  if (th.snow) {
    x.fillStyle = 'rgba(255,255,255,.8)';
    for (let i = 0; i < 26; i++) {
      const sx = (((i * 73.1) % W) + Math.sin(T * 0.8 + i) * 6 + W) % W, sy = (i * 41.7 + T * 14 * (0.6 + (i % 5) * 0.15)) % W;
      x.beginPath(); x.arc(sx, sy, 1 + (i % 3) * 0.7, 0, 7); x.fill();
    }
  }
}
