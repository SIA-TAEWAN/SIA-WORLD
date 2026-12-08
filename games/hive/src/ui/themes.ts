// 시아벌집 테마: 판 바탕 · 벌집 칸 색 · 테두리 모양만 바꾼다 (규칙과 상관없음).
// 칸 · 판 바탕은 그림 (public/art/hex-<테마>.webp · bg-<테마>.webp, art/build.py — 여기 색을 바꾸면 거기도), 못 불러오면 아래 색으로 코드가 그린다.
// 내 편 칸 = 분홍 계열, 요괴 칸 = 청록 계열, 빈 칸 = 크림 계열은 모든 테마에서 지킨다 (누가 누구 편인지 한눈에).
// 기본 'basic' 은 무료 (장 바닥 그림을 깐다), 나머지는 해피코인 THEME_PRICE 개 (목록 · 값은 theme-data.ts)
import { drawSeason, drawSnow } from '../../../../shared/season.js';
import { BG_CELL, boardBg, HEX_SHEET, hexPath, hexSheet } from './art.ts';
import type { ThemeId } from './theme-data.ts';
export { THEME_IDS, THEME_PRICE, type ThemeId } from './theme-data.ts';

type Ctx = CanvasRenderingContext2D;

export function rr(x: Ctx, X: number, Y: number, w: number, h: number, r: number) {
  r = Math.max(0, Math.min(r, w / 2, h / 2));
  x.beginPath(); x.moveTo(X + r, Y); x.arcTo(X + w, Y, X + w, Y + h, r); x.arcTo(X + w, Y + h, X, Y + h, r); x.arcTo(X, Y + h, X, Y, r); x.arcTo(X, Y, X + w, Y, r); x.closePath();
}

/** 칸 하나 색: 안 · 테두리 */
export interface Tile { fill: string; line: string }
export type Look = 'basic' | 'honey' | 'jelly' | 'gem' | 'neon' | 'xmas';
export interface Theme {
  id: ThemeId;
  name: string;
  icon: string;
  desc: string;
  /** 판 바탕 (칸 밖) */
  board: string;
  empty: Tile; ally: Tile; foe: Tile;
  /** 바위 칸 바닥 */
  rock: string;
  /** 칸 꾸밈 (look 별로 광택 · 결 · 빛) */
  look: Look;
  /** 장 바닥 그림을 빈 칸에 깐다 (기본) */
  floorArt?: boolean;
  /** 판 테두리 금테 · 사탕 지팡이 · 눈 */
  frame?: string; candy?: boolean; snow?: boolean;
  /** 화면 바탕 */
  page?: string;
}

export const THEMES: Theme[] = [
  { id: 'basic', name: '기본', icon: '✨', desc: '장마다 바뀌는 바닥과 크림 벌집', board: '#5b4a3a', look: 'basic', floorArt: true, rock: '#8f8577',
    empty: { fill: '#FFF4D6', line: '#C9B48E' }, ally: { fill: '#FFB3C8', line: '#E0607E' }, foe: { fill: '#8ED8CB', line: '#3E9C8C' } },
  { id: 'honey', name: '꿀벌집', icon: '🍯', desc: '꿀이 반짝이는 노란 벌집', board: '#8a5a12', look: 'honey', rock: '#a07a3a',
    page: 'linear-gradient(180deg,#ffd76a 0,#ffe9a8 300px,#fff3d1 100%)',
    empty: { fill: '#FFE28A', line: '#C8901A' }, ally: { fill: '#FFA7BF', line: '#D2557A' }, foe: { fill: '#8BD3C4', line: '#2F8E7E' } },
  { id: 'jelly', name: '젤리 사탕', icon: '🍬', desc: '말랑한 젤리 칸과 사탕 바탕', board: '#7a4a98', look: 'jelly', rock: '#b88ad0',
    page: 'linear-gradient(180deg,#ffb8d9 0,#e7c8ff 300px,#ffe6f2 100%)',
    empty: { fill: '#FFF0F8', line: '#C77DB0' }, ally: { fill: '#FF8FB8', line: '#B8336A' }, foe: { fill: '#7FE0D2', line: '#2A9A8C' } },
  { id: 'gem', name: '보석함', icon: '💎', desc: '금테 벨벳 바탕과 보석 칸', board: '#1d1540', look: 'gem', rock: '#4a3a70', frame: '#d9b45a',
    page: 'linear-gradient(180deg,#2c2f6e 0,#5a3f8c 300px,#8a6bb0 100%)',
    empty: { fill: '#E9E2F7', line: '#8A78B8' }, ally: { fill: '#FF86A8', line: '#A8204E' }, foe: { fill: '#5FD3C6', line: '#13756B' } },
  { id: 'neon', name: '네온 오락실', icon: '🌃', desc: '깜깜한 바탕에 빛나는 네온 칸', board: '#07071a', look: 'neon', rock: '#1c1c3a',
    page: 'linear-gradient(180deg,#0b0b1e 0,#22123c 300px,#3a1450 100%)',
    empty: { fill: '#14143a', line: '#5aa8ff' }, ally: { fill: '#5a1a48', line: '#ff7be0' }, foe: { fill: '#0f4a48', line: '#4ff0d8' } },
  { id: 'xmas', name: '크리스마스', icon: '🎄', desc: '눈 덮인 칸과 사탕 지팡이 테두리, 내리는 눈', board: '#123a2a', look: 'xmas', rock: '#3a5a4a', candy: true, snow: true,
    page: 'linear-gradient(180deg,#1b2a5c 0,#3a2a60 300px,#7a1f2e 100%)',
    empty: { fill: '#F4F8FF', line: '#9FB6D2' }, ally: { fill: '#FF9AAE', line: '#C8283A' }, foe: { fill: '#86D6B8', line: '#1E7A4A' } },
];
export const themeOf = (id: string | null | undefined): Theme => THEMES.find(t => t.id === id) ?? THEMES[0];
export const isThemeId = (id: unknown): id is ThemeId => typeof id === 'string' && THEMES.some(t => t.id === id);

/** 지금 쓰는 테마 */
let current: Theme = THEMES[0];
let version = 0;
export const theme = () => current;
/** 테마가 바뀔 때마다 올라간다 (판 그림 캐시를 다시 만들게) */
export const themeVersion = () => version;
export function useTheme(id: string) {
  current = themeOf(id);
  version++;
  if (typeof document === 'undefined') return;
  document.body.style.background = current.page ? current.page + ' fixed' : '';
  document.body.dataset.theme = current.id;
}

export type TileKind = 'empty' | 'ally' | 'foe' | 'rock';
const FRAME: Record<TileKind, number> = { empty: 0, ally: 1, foe: 2, rock: 3 };

/** 판 바탕 (둥근 네모 W × H): 테마 색 위에 작은 벌집 무늬 그림. R = 판의 칸 반지름 (무늬 칸은 그 0.4배) */
export function paintBoard(x: Ctx, th: Theme, W: number, H: number, rad: number, R: number) {
  rr(x, 0, 0, W, H, rad); x.fillStyle = th.board; x.fill();
  const bg = boardBg(th.id);
  if (!bg) return;
  x.save();
  x.clip();
  const k = (R * 0.4) / BG_CELL, w = bg.naturalWidth * k, h = bg.naturalHeight * k;
  // 가운데를 기준으로 이어 깐다 (한 장씩 살짝 겹쳐 이음매가 보이지 않게)
  for (let px = W / 2 - Math.ceil(W / 2 / w) * w; px < W; px += w) for (let py = H / 2 - Math.ceil(H / 2 / h) * h; py < H; py += h) x.drawImage(bg, px, py, w + 0.5, h + 0.5);
  // 가장자리를 살짝 어둡게 (판이 가운데로 모여 보이게)
  const g = x.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.35, W / 2, H / 2, Math.hypot(W, H) * 0.6);
  g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(1, 'rgba(0,0,0,.28)');
  x.fillStyle = g; x.fillRect(0, 0, W, H);
  x.restore();
}

/**
 * 벌집 칸 하나 (가운데 cx, cy · 반지름 R). floor = 빈 칸에 깔 바닥 그림 (기본 테마).
 * glow = 0~1 (칸이 막 바뀐 반짝임)
 */
export function paintTile(x: Ctx, th: Theme, kind: TileKind, cx: number, cy: number, R: number, floor: HTMLImageElement | null = null, glow = 0) {
  const sheet = hexSheet(th.id);
  if (!sheet) { paintTileCode(x, th, kind, cx, cy, R, floor, glow); return; }
  x.save();
  if (th.floorArt && kind === 'empty') {
    // 기본 테마 빈 칸 그림은 안쪽이 반투명: 밑에 칸 색, 그 위에 장 바닥 그림 (칸마다 같은 자리 = 이어 깔린 것처럼)
    hexPath(x, cx, cy, R * 0.9);
    x.fillStyle = th.empty.fill; x.fill();
    if (floor) {
      x.save(); x.clip();
      const s = R * 4;
      const ox = Math.floor(cx / s) * s, oy = Math.floor(cy / s) * s;
      for (let dx = -s; dx <= s; dx += s) for (let dy = -s; dy <= s; dy += s) x.drawImage(floor, ox + dx, oy + dy, s, s);
      x.restore();
    }
  }
  const k = R / HEX_SHEET.R, w = HEX_SHEET.w * k, h = HEX_SHEET.h * k;
  x.drawImage(sheet, FRAME[kind] * HEX_SHEET.w, 0, HEX_SHEET.w, HEX_SHEET.h, cx - w / 2, cy - h / 2, w, h);
  if (glow > 0) { hexPath(x, cx, cy, R * 0.94); x.globalAlpha = glow; x.fillStyle = '#FFFFFF'; x.fill(); }
  x.restore();
}

/** 칸 그림을 못 불러왔을 때: 코드로 그린 칸 (색 · 광택) */
function paintTileCode(x: Ctx, th: Theme, tk: TileKind, cx: number, cy: number, R: number, floor: HTMLImageElement | null, glow: number) {
  const kind = tk === 'rock' ? 'empty' : tk;
  const t = tk === 'rock' ? { fill: th.rock, line: th.empty.line } : th[tk];
  if (tk === 'rock') floor = null;
  const r = R * 0.94;
  x.save();
  if (tk === 'rock') x.globalAlpha *= 0.9;
  hexPath(x, cx, cy, r);
  x.fillStyle = t.fill; x.fill();
  if (th.floorArt && floor) {
    // 장 바닥 그림: 칸마다 같은 자리 (이어 깔린 것처럼), 위에 칸 색을 옅게
    x.save(); x.clip();
    const s = R * 4;
    const ox = Math.floor(cx / s) * s, oy = Math.floor(cy / s) * s;
    for (let dx = -s; dx <= s; dx += s) for (let dy = -s; dy <= s; dy += s) x.drawImage(floor, ox + dx, oy + dy, s, s);
    x.globalAlpha = kind === 'empty' ? 0.45 : 0.72; x.fillStyle = t.fill; x.fillRect(cx - R, cy - R, R * 2, R * 2);
    x.restore();
    hexPath(x, cx, cy, r);
  }
  if (th.look === 'honey' || th.look === 'jelly' || th.look === 'xmas') {
    // 위쪽 광택
    x.save(); x.clip();
    x.fillStyle = 'rgba(255,255,255,.35)';
    x.beginPath(); x.ellipse(cx - R * 0.15, cy - R * 0.42, R * 0.55, R * 0.22, -0.3, 0, Math.PI * 2); x.fill();
    if (th.look === 'honey') { x.fillStyle = 'rgba(200,120,10,.18)'; x.beginPath(); x.ellipse(cx + R * 0.2, cy + R * 0.45, R * 0.6, R * 0.25, 0, 0, Math.PI * 2); x.fill(); }
    x.restore();
    hexPath(x, cx, cy, r);
  }
  if (th.look === 'gem') {
    x.save(); x.clip();
    x.fillStyle = 'rgba(255,255,255,.22)';
    x.beginPath(); x.moveTo(cx, cy - r); x.lineTo(cx + r * 0.87, cy - r * 0.5); x.lineTo(cx, cy); x.closePath(); x.fill();
    x.fillStyle = 'rgba(0,0,0,.12)';
    x.beginPath(); x.moveTo(cx, cy + r); x.lineTo(cx - r * 0.87, cy + r * 0.5); x.lineTo(cx, cy); x.closePath(); x.fill();
    x.restore();
    hexPath(x, cx, cy, r);
  }
  if (th.look === 'xmas' && kind === 'empty') {
    x.save(); x.clip();
    x.fillStyle = '#FFFFFF';
    x.beginPath(); x.ellipse(cx, cy - r * 0.85, r * 0.9, r * 0.32, 0, 0, Math.PI * 2); x.fill();
    x.restore();
    hexPath(x, cx, cy, r);
  }
  if (th.look === 'neon') { x.shadowColor = t.line; x.shadowBlur = R * 0.35; }
  x.lineWidth = Math.max(1.5, R * (th.look === 'neon' ? 0.08 : 0.07)); x.strokeStyle = t.line; x.stroke();
  x.shadowBlur = 0;
  if (glow > 0) { x.globalAlpha = glow; x.fillStyle = '#FFFFFF'; x.fill(); }
  x.restore();
}

/** 판 장식 (금테 · 사탕 지팡이 테두리 · 내리는 눈). 판 위에 그린다 */
export function decorateBoard(x: Ctx, W: number, H: number, T: number) {
  const th = current;
  if (th.frame) { x.lineWidth = 3; x.strokeStyle = th.frame; rr(x, 1.5, 1.5, W - 3, H - 3, 12); x.stroke(); }
  if (th.candy) {
    x.save(); x.lineWidth = 5; x.strokeStyle = '#ffffff'; rr(x, 2.5, 2.5, W - 5, H - 5, 12); x.stroke();
    x.setLineDash([9, 9]); x.lineDashOffset = -T * 6; x.strokeStyle = '#e0303a'; x.stroke(); x.restore();
  }
  if (!th.snow) drawSeason(x, W, H, T, Math.round((W * H) / 9000), 0.7); // 계절 꾸미기 (shared/season.js): 파는 눈 테마가 아니면 계절 것을 옅게
  if (th.snow) drawSnow(x, W, H, T, Math.round((W * H) / 5000), 0.85);
}
