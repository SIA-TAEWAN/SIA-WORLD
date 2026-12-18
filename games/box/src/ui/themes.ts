// 시아상자 테마: 판 · 벽 · 바닥 · 상자 모양만 바꾼다 (규칙과 상관없음).
// 정령 얼굴, 목적지(정령 둥지), 목적지 위 상자의 빛 · 열린 뚜껑은 모든 테마에서 그대로 (art.ts).
// 기본 'basic' 은 무료, 나머지는 해피코인 THEME_PRICE 개 (목록 · 값은 theme-data.ts)
import { drawSeason, drawSnow } from '../../../../shared/season.js';
import { setPageBg } from './sprites.ts';
import type { ThemeId } from './theme-data.ts';
export { THEME_IDS, THEME_PRICE, type ThemeId } from './theme-data.ts';


type Ctx = CanvasRenderingContext2D;

export function rr(x: Ctx, X: number, Y: number, w: number, h: number, r: number) {
  r = Math.max(0, Math.min(r, w / 2, h / 2));
  x.beginPath(); x.moveTo(X + r, Y); x.arcTo(X + w, Y, X + w, Y + h, r); x.arcTo(X + w, Y + h, X, Y + h, r); x.arcTo(X, Y + h, X, Y, r); x.arcTo(X, Y, X + w, Y, r); x.closePath();
}
const hx = (h: string) => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));
/** 두 색 섞기 (t = 0 → a, 1 → b) */
export const mix = (a: string, b: string, t: number) => { const A = hx(a), B = hx(b); return 'rgb(' + A.map((v, i) => Math.round(v + (B[i] - v) * t)).join(',') + ')'; };
const lw = (s: number, f: number) => Math.max(1, s * f);

/** 상자 모양: 몸통 위 · 아래 색, 외곽선, 장식 색 */
export interface BoxLook { top: string; bottom: string; line: string; trim: string; kind: 'wood' | 'jelly' | 'gem' | 'toy' | 'neon' | 'gift' }

export interface Theme {
  id: ThemeId;
  name: string;
  icon: string;
  desc: string;
  /** 판 바닥 (바닥 칸 아래) · 바닥 칸 두 색 */
  board: string; floor: string; floorAlt: string;
  /** 칸 테두리 선 (네온) */
  grid?: string;
  /** 판 둘레 금테 (보석함) */
  frame?: string;
  /** 사탕 지팡이 테두리 · 내리는 눈 (크리스마스) */
  candy?: boolean; snow?: boolean;
  /** 화면 바탕 (없으면 하늘) */
  page?: string;
  /** (X, Y) 에 크기 s 인 벽 한 칸. r · c 는 칸 위치 (색을 돌리는 테마용), below = 아래 칸도 벽 */
  wall(x: Ctx, X: number, Y: number, s: number, r: number, c: number, below: boolean): void;
  box: BoxLook;
  /** 바닥 · 벽 · 상자를 그림(sprites.ts 의 테마 시트)으로 그린다 — 못 불러오면 위의 색 · wall · box 로 코드 그림 */
  art?: boolean;
  /** 그림 상자 맞춤: z = 크기 배율, rim = 열린 상자 앞 테두리 높이 (그림 칸 위에서부터 0~1), lid = 뚜껑을 따로 그린다 (false = 열린 상자 그림에 뚜껑이 붙어 있다) */
  pic?: { z?: number; rim?: number; lid?: boolean };
}

// ---------- 벽 ----------
/** 벽 한 칸: 윗면 + 아래 두께 (DESIGN.md: 외곽선과 아래 두께로 입체감) */
function block(x: Ctx, X: number, Y: number, s: number, top: string, side: string, line: string, below: boolean, r = 0.16) {
  const p = s * 0.03, w = s - p * 2, rad = s * r;
  const th = below ? 0 : s * 0.16;
  rr(x, X + p, Y + p, w, w, rad); x.fillStyle = side; x.fill();
  rr(x, X + p, Y + p, w, w - th, rad); x.fillStyle = top; x.fill();
  rr(x, X + p, Y + p, w, w, rad); x.lineWidth = lw(s, 0.05); x.strokeStyle = line; x.stroke();
}
function wallBasic(x: Ctx, X: number, Y: number, s: number, _r: number, _c: number, below: boolean) {
  block(x, X, Y, s, '#FFF4DC', '#D9C29A', '#2A1A10', below);
  // 벽돌 줄
  x.strokeStyle = 'rgba(138,106,74,.45)'; x.lineWidth = lw(s, 0.035);
  const h = below ? s : s * 0.84;
  x.beginPath(); x.moveTo(X + s * 0.14, Y + h * 0.5); x.lineTo(X + s * 0.86, Y + h * 0.5);
  x.moveTo(X + s * 0.5, Y + h * 0.16); x.lineTo(X + s * 0.5, Y + h * 0.5); x.stroke();
}
function wallJelly(x: Ctx, X: number, Y: number, s: number, r: number, c: number, below: boolean) {
  const pink = (r + c) % 2 === 0;
  block(x, X, Y, s, pink ? '#FFB8D9' : '#C9F2E4', pink ? '#E37FB0' : '#7FCDB2', '#7A2A58', below, 0.3);
  // 사탕 줄무늬
  x.save(); rr(x, X + s * 0.03, Y + s * 0.03, s * 0.94, below ? s * 0.94 : s * 0.78, s * 0.3); x.clip();
  x.strokeStyle = 'rgba(255,255,255,.7)'; x.lineWidth = s * 0.11;
  for (let i = -1; i < 3; i++) { x.beginPath(); x.moveTo(X + i * s * 0.45, Y + s); x.lineTo(X + i * s * 0.45 + s, Y); x.stroke(); }
  x.restore();
  x.fillStyle = 'rgba(255,255,255,.7)'; x.beginPath(); x.ellipse(X + s * 0.32, Y + s * 0.2, s * 0.14, s * 0.06, -0.4, 0, 7); x.fill();
}
function wallGem(x: Ctx, X: number, Y: number, s: number, _r: number, _c: number, below: boolean) {
  block(x, X, Y, s, '#3A2C6E', '#22184A', '#D9B45A', below, 0.1);
  // 금테 안쪽 무늬
  x.strokeStyle = 'rgba(217,180,90,.55)'; x.lineWidth = lw(s, 0.03);
  rr(x, X + s * 0.18, Y + s * 0.16, s * 0.64, (below ? s : s * 0.84) - s * 0.32, s * 0.06); x.stroke();
  x.fillStyle = 'rgba(255,240,200,.85)'; x.beginPath();
  const cx = X + s * 0.5, cy = Y + (below ? s : s * 0.84) * 0.5, z = s * 0.07;
  x.moveTo(cx, cy - z); x.lineTo(cx + z, cy); x.lineTo(cx, cy + z); x.lineTo(cx - z, cy); x.closePath(); x.fill();
}
const TOY = [['#FF6B6B', '#C94040'], ['#5AA9FF', '#3474C4'], ['#FFD34D', '#D9A21E'], ['#6CCB7A', '#3E9A4E']];
function wallWood(x: Ctx, X: number, Y: number, s: number, r: number, c: number, below: boolean) {
  const [t, b] = TOY[(r * 3 + c * 5) % 4];
  block(x, X, Y, s, t, b, '#4A2A12', below, 0.12);
  // 나뭇결
  x.strokeStyle = 'rgba(60,30,10,.18)'; x.lineWidth = lw(s, 0.025);
  for (let j = 0; j < 3; j++) { const y = Y + s * (0.22 + j * 0.2); x.beginPath(); x.moveTo(X + s * 0.1, y); x.bezierCurveTo(X + s * 0.4, y - s * 0.05, X + s * 0.6, y + s * 0.05, X + s * 0.9, y); x.stroke(); }
}
function wallNeon(x: Ctx, X: number, Y: number, s: number, _r: number, _c: number, _below: boolean) {
  const p = s * 0.12, w = s - p * 2;
  rr(x, X + p, Y + p, w, w, s * 0.16); x.fillStyle = 'rgba(60,220,255,.12)'; x.fill();
  x.save(); x.shadowColor = '#3CE0FF'; x.shadowBlur = s * 0.25; x.lineWidth = Math.max(1.5, s * 0.07); x.strokeStyle = '#3CE0FF';
  rr(x, X + p, Y + p, w, w, s * 0.16); x.stroke(); x.restore();
  x.lineWidth = lw(s, 0.025); x.strokeStyle = 'rgba(255,255,255,.85)'; rr(x, X + p, Y + p, w, w, s * 0.16); x.stroke();
}
function wallXmas(x: Ctx, X: number, Y: number, s: number, _r: number, _c: number, below: boolean) {
  block(x, X, Y, s, '#C8443A', '#8E2A22', '#3A1410', below, 0.12);
  x.strokeStyle = 'rgba(255,220,200,.35)'; x.lineWidth = lw(s, 0.035);
  const h = below ? s : s * 0.84;
  x.beginPath(); x.moveTo(X + s * 0.08, Y + h * 0.62); x.lineTo(X + s * 0.92, Y + h * 0.62);
  x.moveTo(X + s * 0.36, Y + h * 0.62); x.lineTo(X + s * 0.36, Y + h * 0.92);
  x.moveTo(X + s * 0.7, Y + h * 0.3); x.lineTo(X + s * 0.7, Y + h * 0.62); x.stroke();
  // 위에 쌓인 눈
  x.fillStyle = '#FFFFFF'; x.beginPath();
  x.moveTo(X + s * 0.04, Y + s * 0.2);
  x.quadraticCurveTo(X + s * 0.04, Y + s * 0.03, X + s * 0.2, Y + s * 0.03);
  x.lineTo(X + s * 0.8, Y + s * 0.03); x.quadraticCurveTo(X + s * 0.96, Y + s * 0.03, X + s * 0.96, Y + s * 0.2);
  for (const [a, y] of [[0.84, 0.3], [0.72, 0.24], [0.6, 0.34], [0.46, 0.25], [0.34, 0.31], [0.2, 0.24], [0.1, 0.3]]) x.lineTo(X + s * a, Y + s * y);
  x.closePath(); x.fill();
  x.strokeStyle = 'rgba(150,180,210,.6)'; x.lineWidth = lw(s, 0.02); x.stroke();
}

export const THEMES: Theme[] = [
  { id: 'basic', name: '기본', icon: '✨', desc: '밤하늘 창고와 나무 상자', board: '#2b2350', floor: '#352b5e', floorAlt: '#3c3268', wall: wallBasic, art: true,
    box: { top: '#E8B270', bottom: '#C98A45', line: '#4A2A12', trim: '#8A5A2A', kind: 'wood' } },
  { id: 'jelly', name: '젤리 사탕', icon: '🍬', desc: '말랑한 젤리 상자와 사탕 벽', board: '#5a3a78', floor: '#6a4688', floorAlt: '#744f92', wall: wallJelly, art: true, pic: { rim: 0.33 },
    page: 'linear-gradient(180deg,#ffb8d9 0,#e7c8ff 300px,#ffe6f2 100%)',
    box: { top: '#FFC2DA', bottom: '#F2649C', line: '#7A1F48', trim: '#FFFFFF', kind: 'jelly' } },
  { id: 'gem', name: '보석함', icon: '💎', desc: '보석 상자와 금테 벨벳 바닥', board: '#141634', floor: '#4a1f5e', floorAlt: '#53246a', frame: '#d9b45a', wall: wallGem, art: true, pic: { rim: 0.47, lid: false },
    page: 'linear-gradient(180deg,#2c2f6e 0,#5a3f8c 300px,#8a6bb0 100%)',
    box: { top: '#B48BF0', bottom: '#5B2FA8', line: '#24104C', trim: '#E8C86A', kind: 'gem' } },
  { id: 'wood', name: '원목 장난감', icon: '🪵', desc: '색칠한 나무 블록 벽과 장난감 상자', board: '#4a2e1a', floor: '#7a5234', floorAlt: '#83593a', wall: wallWood, art: true, pic: { rim: 0.2 },
    page: 'linear-gradient(180deg,#8fcf8a 0,#cfe8c2 300px,#f3e2bf 100%)',
    box: { top: '#FF8A7A', bottom: '#D9483A', line: '#5A1A10', trim: '#FFD34D', kind: 'toy' } },
  { id: 'neon', name: '네온 오락실', icon: '🌃', desc: '깜깜한 바닥에 빛나는 네온 벽과 상자', board: '#07071a', floor: '#0f0f2a', floorAlt: '#121232', grid: 'rgba(120,200,255,.16)', wall: wallNeon, art: true, pic: { rim: 0.2 },
    page: 'linear-gradient(180deg,#0b0b1e 0,#22123c 300px,#3a1450 100%)',
    box: { top: '#FF7BE0', bottom: '#C02AA8', line: '#FF7BE0', trim: '#FFFFFF', kind: 'neon' } },
  { id: 'xmas', name: '크리스마스', icon: '🎄', desc: '선물 상자와 눈 덮인 벽, 내리는 눈', board: '#123a2a', floor: '#184833', floorAlt: '#1c5039', candy: true, snow: true, wall: wallXmas, art: true, pic: { rim: 0.25 },
    page: 'linear-gradient(180deg,#1b2a5c 0,#3a2a60 300px,#7a1f2e 100%)',
    box: { top: '#3FA65A', bottom: '#1E7A3A', line: '#0E3A1C', trim: '#E0303A', kind: 'gift' } },
];
export const themeOf = (id: string | null | undefined): Theme => THEMES.find(t => t.id === id) ?? THEMES[0];
export const isThemeId = (id: unknown): id is ThemeId => typeof id === 'string' && THEMES.some(t => t.id === id);

/** 지금 쓰는 테마 (판 · 상자 · 화면 바탕이 따른다) */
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
  setPageBg(current.id);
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
