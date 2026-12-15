// 시아블럭스와이프 테마: 판 틀 · 바닥 · 나무 상자 모양만 바꾼다 (규칙과 상관없음). 솜뭉치 · 구덩이 색은 모든 테마에서 그대로 (art.ts).
// 기본 'basic' 은 무료, 나머지는 해피코인 THEME_PRICE 개 (목록 · 값은 theme-data.ts)
import { drawSeason, drawSnow } from '../../../../shared/season.js';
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
  /** 내리는 눈 (크리스마스) */
  snow?: boolean;
  /** 화면 바탕 (없으면 하늘) */
  page?: string;
  /** 판 틀 색 · 틀 바깥 선 */
  edge: string; edgeLine: string;
  box: BoxLook;
}

export const THEMES: Theme[] = [
  { id: 'basic', name: '기본', icon: '✨', desc: '밤하늘 판과 나무 상자', board: '#2b2350', floor: '#352b5e', floorAlt: '#3c3268', edge: '#6A55C8', edgeLine: '#2A1A10',
    box: { top: '#E8B270', bottom: '#C98A45', line: '#4A2A12', trim: '#8A5A2A', kind: 'wood' } },
  { id: 'jelly', name: '젤리 사탕', icon: '🍬', desc: '말랑한 분홍 판과 젤리 상자', board: '#5a3a78', floor: '#6a4688', floorAlt: '#744f92', edge: '#FFA6CF', edgeLine: '#7A2A58',
    page: 'linear-gradient(180deg,#ffb8d9 0,#e7c8ff 300px,#ffe6f2 100%)',
    box: { top: '#FFC2DA', bottom: '#F2649C', line: '#7A1F48', trim: '#FFFFFF', kind: 'jelly' } },
  { id: 'gem', name: '보석함', icon: '💎', desc: '보석 상자와 금테 벨벳 바닥', board: '#141634', floor: '#4a1f5e', floorAlt: '#53246a', edge: '#3A2C6E', edgeLine: '#D9B45A',
    page: 'linear-gradient(180deg,#2c2f6e 0,#5a3f8c 300px,#8a6bb0 100%)',
    box: { top: '#B48BF0', bottom: '#5B2FA8', line: '#24104C', trim: '#E8C86A', kind: 'gem' } },
  { id: 'wood', name: '원목 장난감', icon: '🪵', desc: '나뭇결 판과 장난감 상자', board: '#4a2e1a', floor: '#7a5234', floorAlt: '#83593a', edge: '#D79A58', edgeLine: '#4A2A12',
    page: 'linear-gradient(180deg,#8fcf8a 0,#cfe8c2 300px,#f3e2bf 100%)',
    box: { top: '#FF8A7A', bottom: '#D9483A', line: '#5A1A10', trim: '#FFD34D', kind: 'toy' } },
  { id: 'neon', name: '네온 오락실', icon: '🌃', desc: '깜깜한 판에 빛나는 테두리', board: '#07071a', floor: '#0f0f2a', floorAlt: '#121232', grid: 'rgba(120,200,255,.16)', edge: '#123A5A', edgeLine: '#3CE0FF',
    page: 'linear-gradient(180deg,#0b0b1e 0,#22123c 300px,#3a1450 100%)',
    box: { top: '#FF7BE0', bottom: '#C02AA8', line: '#FF7BE0', trim: '#FFFFFF', kind: 'neon' } },
  { id: 'xmas', name: '크리스마스', icon: '🎄', desc: '선물 상자와 내리는 눈', board: '#123a2a', floor: '#184833', floorAlt: '#1c5039', snow: true, edge: '#C8443A', edgeLine: '#FFFFFF',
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
}

/** 판 위에 내리는 눈 · 계절 꾸미기 */
export function decorateBoard(x: Ctx, W: number, H: number, T: number) {
  const th = current;
  if (!th.snow) drawSeason(x, W, H, T, Math.round((W * H) / 9000), 0.7); // 계절 꾸미기 (shared/season.js): 파는 눈 테마가 아니면 계절 것을 옅게
  if (th.snow) drawSnow(x, W, H, T, Math.round((W * H) / 5000), 0.85);
}
