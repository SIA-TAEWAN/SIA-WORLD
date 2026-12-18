// 시아과일 테마: 상자 배경만 바꾼다 (점수 · 규칙 · 과일 그림과 상관없음). id 는 시아블록과 같다.
// 기본 'basic'(나무 상자)은 무료, 나머지는 해피코인 THEME_PRICE 개 (목록 · 값은 theme-data.ts)
import { drawSeason } from '../../../../shared/season.js';
import { BOX_H, BOX_W, LINE_Y } from '../rules.ts';
import type { ThemeId } from './theme-data.ts';
export { THEME_IDS, THEME_PRICE, type ThemeId } from './theme-data.ts';
import boxUrl from '../../assets/art/box.webp?url';
import backUrl from '../../assets/art/back.webp?url';

type Ctx = CanvasRenderingContext2D;
export interface Theme {
  id: ThemeId;
  name: string;
  icon: string;
  desc: string;
  /** 상자 안 바탕 (위 → 아래) */
  top: string; bottom: string;
  /** 상자 테두리 (CSS --box-frame) */
  frame: string;
  /** 게임오버 선 · 떨어질 자리 안내 선 */
  line: string; guide: string;
  /** 바탕 무늬 */
  pattern?: 'planks' | 'dots' | 'grid' | 'velvet' | 'trees';
  /** 무늬 색 */
  ink?: string;
  /** 상자 안쪽 금테 (보석함) · 사탕 지팡이 테두리 · 내리는 눈 (크리스마스) */
  gold?: string; candy?: boolean; snow?: boolean;
  /** 화면 바탕 (없으면 하늘) */
  page?: string;
  /** 그림 바탕 (assets/art, SpriteCook): 상자 안 box.webp · 화면 바탕 back.webp. 못 불러오면 위의 색 · 무늬 그대로 */
  art?: boolean;
}

/** 상자 안 그림 (기본 테마). 아직 없거나 못 불러왔으면 null → 코드 무늬 */
let boxImg: HTMLImageElement | null = null;
let artLoading: Promise<void> | null = null;
/** 그림이 실린 뒤 바뀌는 값 — 미리 그려 둔 상자 바탕을 다시 그릴지 볼 때 쓴다 */
export const boxArtKey = () => (boxImg ? 'a' : '');
/** 화면 바탕 그림을 깔 자리 (body 바로 아래, 모든 것의 뒤) */
let pageEl: HTMLElement | null = null;
let pageReady = false;
function showPage() {
  if (pageEl) pageEl.style.opacity = pageReady && current.art ? '1' : '0';
}
/** 테마 그림 불러오기 (상자 안 · 화면 바탕). 실패해도 끝난다 — 그때는 코드로 그린 바탕이 남는다 */
export function loadThemeArt(): Promise<void> {
  if (typeof document === 'undefined') return Promise.resolve();
  artLoading ??= Promise.all([
    new Promise<void>(res => {
      const im = new Image();
      im.onload = () => { boxImg = im; res(); };
      im.onerror = () => res();
      im.src = boxUrl;
    }),
    new Promise<void>(res => {
      const im = new Image();
      // 주소는 빌드가 바꿔 준 것(절대 · 상대 모두)을 문서 기준 온전한 주소로 — CSS 변수에 상대 url 을 넣지 않는다
      const href = new URL(backUrl, location.href).href;
      im.onload = () => {
        pageEl = document.createElement('div');
        pageEl.className = 'pageback';
        pageEl.setAttribute('aria-hidden', 'true');
        pageEl.style.backgroundImage = 'url("' + href + '")';
        document.body.prepend(pageEl);
        pageReady = true;
        // 한 박자 뒤에 켜야 서서히 나타난다
        requestAnimationFrame(showPage);
        res();
      };
      im.onerror = () => res();
      im.src = href;
    }),
  ]).then(() => {});
  return artLoading;
}

export function rr(x: Ctx, X: number, Y: number, w: number, h: number, r: number) {
  x.beginPath(); x.moveTo(X + r, Y); x.arcTo(X + w, Y, X + w, Y + h, r); x.arcTo(X + w, Y + h, X, Y + h, r); x.arcTo(X, Y + h, X, Y, r); x.arcTo(X, Y, X + w, Y, r); x.closePath();
}

export const THEMES: Theme[] = [
  { id: 'basic', name: '나무 상자', icon: '📦', desc: '햇볕 드는 과일 가게 나무 상자', top: '#fff6dc', bottom: '#ffe3ad', frame: '#c98f55', line: '#e8843c', guide: 'rgba(120,80,40,.35)', pattern: 'planks', ink: 'rgba(170,110,50,.13)', art: true },
  { id: 'jelly', name: '젤리 사탕', icon: '🍬', desc: '말랑한 분홍 젤리 상자', top: '#fff0f8', bottom: '#ffcfe6', frame: '#ff8fc0', line: '#f2649c', guide: 'rgba(200,80,140,.35)', pattern: 'dots', ink: 'rgba(255,255,255,.55)', page: 'linear-gradient(180deg,#ffb8d9 0,#e7c8ff 300px,#ffe6f2 100%)' },
  { id: 'gem', name: '보석함', icon: '💎', desc: '금테를 두른 남색 벨벳 보석함', top: '#262a5e', bottom: '#141634', frame: '#d9b45a', line: '#ffd76a', guide: 'rgba(255,230,150,.35)', pattern: 'velvet', ink: 'rgba(255,255,255,.05)', gold: '#d9b45a', page: 'linear-gradient(180deg,#2c2f6e 0,#5a3f8c 300px,#8a6bb0 100%)' },
  { id: 'wood', name: '원목 장난감', icon: '🪵', desc: '결이 고운 원목 장난감 상자', top: '#ecd3a8', bottom: '#d9b58a', frame: '#8a5a34', line: '#a8552a', guide: 'rgba(90,50,20,.35)', pattern: 'planks', ink: 'rgba(90,50,20,.16)', page: 'linear-gradient(180deg,#8fcf8a 0,#cfe8c2 300px,#f3e2bf 100%)' },
  { id: 'neon', name: '네온 오락실', icon: '🌃', desc: '깜깜한 화면에 빛나는 네온 선', top: '#0d0d26', bottom: '#07071a', frame: '#4de0ff', line: '#ff4fd8', guide: 'rgba(120,220,255,.45)', pattern: 'grid', ink: 'rgba(120,200,255,.14)', page: 'linear-gradient(180deg,#0b0b1e 0,#22123c 300px,#3a1450 100%)' },
  { id: 'xmas', name: '크리스마스', icon: '🎄', desc: '눈 내리는 전나무 숲 상자', top: '#1f5a40', bottom: '#123a2a', frame: '#e0303a', line: '#ffe08a', guide: 'rgba(255,255,255,.4)', pattern: 'trees', ink: 'rgba(255,255,255,.07)', candy: true, snow: true, page: 'linear-gradient(180deg,#1b2a5c 0,#3a2a60 300px,#7a1f2e 100%)' },
];
export const themeOf = (id: string | null | undefined): Theme => THEMES.find(t => t.id === id) ?? THEMES[0];
export const isThemeId = (id: unknown): id is ThemeId => typeof id === 'string' && THEMES.some(t => t.id === id);

/** 지금 쓰는 테마 (상자 · 화면 바탕이 따른다) */
let current: Theme = THEMES[0];
export const theme = () => current;
export function useTheme(id: string) {
  current = themeOf(id);
  document.body.style.background = current.page ? current.page + ' fixed' : '';
  document.body.dataset.theme = current.id;
  document.documentElement.style.setProperty('--box-frame', current.frame);
  showPage();
}

/** 상자 안 바탕 (과일 아래). 좌표는 W×H (상자 논리 크기 또는 미리보기) */
export function drawBox(x: Ctx, th: Theme, W: number, H: number) {
  const g = x.createLinearGradient(0, 0, 0, H);
  g.addColorStop(0, th.top); g.addColorStop(1, th.bottom);
  x.fillStyle = g; x.fillRect(0, 0, W, H);
  if (th.art && boxImg) {
    // 그림은 상자와 같은 5:7. 미리보기처럼 비가 다르면 가운데를 채워 자른다
    const k = Math.max(W / boxImg.naturalWidth, H / boxImg.naturalHeight), w = boxImg.naturalWidth * k, h = boxImg.naturalHeight * k;
    x.save(); x.beginPath(); x.rect(0, 0, W, H); x.clip();
    x.imageSmoothingQuality = 'high';
    x.drawImage(boxImg, (W - w) / 2, H - h, w, h);
    x.restore();
    return;
  }
  if (!th.pattern || !th.ink) return;
  const u = W / BOX_W;
  x.save();
  x.strokeStyle = th.ink; x.fillStyle = th.ink; x.lineWidth = Math.max(1, 2 * u);
  if (th.pattern === 'planks') {
    // 세로 널빤지 이음매 + 옅은 나뭇결
    for (let i = 1; i < 5; i++) { x.beginPath(); x.moveTo((W * i) / 5, 0); x.lineTo((W * i) / 5, H); x.stroke(); }
    x.lineWidth = Math.max(0.6, u);
    for (let i = 0; i < 5; i++) for (let j = 0; j < 4; j++) {
      const X = (W * (i + 0.5)) / 5, Y = H * (0.12 + j * 0.25) + ((i * 37) % 50) * u;
      x.beginPath(); x.moveTo(X - 14 * u, Y); x.bezierCurveTo(X - 6 * u, Y + 26 * u, X + 6 * u, Y + 26 * u, X + 14 * u, Y); x.stroke();
    }
  } else if (th.pattern === 'dots') {
    for (let j = 0; j * 44 * u < H + 44 * u; j++) for (let i = 0; i * 44 * u < W + 44 * u; i++) {
      x.beginPath(); x.arc((i + (j % 2) * 0.5) * 44 * u, j * 44 * u, 7 * u, 0, 7); x.fill();
    }
  } else if (th.pattern === 'grid') {
    x.lineWidth = Math.max(0.6, u);
    for (let X = 0; X <= W; X += 40 * u) { x.beginPath(); x.moveTo(X, 0); x.lineTo(X, H); x.stroke(); }
    for (let Y = 0; Y <= H; Y += 40 * u) { x.beginPath(); x.moveTo(0, Y); x.lineTo(W, Y); x.stroke(); }
  } else if (th.pattern === 'velvet') {
    // 마름모 누빔
    x.lineWidth = Math.max(0.6, u);
    for (let d = -H; d < W + H; d += 56 * u) { x.beginPath(); x.moveTo(d, 0); x.lineTo(d + H, H); x.stroke(); x.beginPath(); x.moveTo(d + H, 0); x.lineTo(d, H); x.stroke(); }
  } else if (th.pattern === 'trees') {
    for (let i = 0; i < 6; i++) {
      const X = W * (0.08 + i * 0.17), s = (60 + ((i * 53) % 40)) * u, Y = H;
      x.beginPath(); x.moveTo(X, Y - s * 2.2); x.lineTo(X + s * 0.7, Y); x.lineTo(X - s * 0.7, Y); x.closePath(); x.fill();
    }
  }
  x.restore();
}

/** 게임오버 선 (warn 0~1: 가까울수록 빨갛게 깜빡인다) */
export function drawLine(x: Ctx, T: number, warn: number) {
  const th = current;
  x.save();
  x.setLineDash([10, 8]); x.lineDashOffset = -T * 12; x.lineCap = 'round';
  const blink = warn > 0 ? 0.55 + 0.45 * Math.sin(T * (10 + warn * 8)) : 0;
  x.lineWidth = warn > 0 ? 4 : 3;
  x.strokeStyle = warn > 0 ? `rgba(240,50,50,${0.5 + blink * 0.5})` : th.line;
  x.globalAlpha = warn > 0 ? 1 : 0.75;
  x.beginPath(); x.moveTo(6, LINE_Y); x.lineTo(BOX_W - 6, LINE_Y); x.stroke();
  x.restore();
  if (warn > 0) { x.fillStyle = `rgba(240,50,50,${0.05 + blink * 0.08 * (0.5 + warn)})`; x.fillRect(0, 0, BOX_W, LINE_Y); }
}

/** 상자 장식 (금테 · 사탕 지팡이 테두리 · 눈 · 계절). 과일 위에 그린다 */
export function decorateBox(x: Ctx, T: number) {
  const th = current, W = BOX_W, H = BOX_H;
  if (th.gold) { x.lineWidth = 3; x.strokeStyle = th.gold; rr(x, 1.5, 1.5, W - 3, H - 3, 10); x.stroke(); }
  if (th.candy) {
    x.save(); x.lineWidth = 5; x.strokeStyle = '#ffffff'; rr(x, 2.5, 2.5, W - 5, H - 5, 10); x.stroke();
    x.setLineDash([9, 9]); x.lineDashOffset = -T * 6; x.strokeStyle = '#e0303a'; x.stroke(); x.restore();
  }
  if (!th.snow) drawSeason(x, W, H, T, 22, 0.7); // 계절 꾸미기 (shared/season.js): 파는 눈 테마가 아니면 계절 것을 옅게
  else {
    x.fillStyle = 'rgba(255,255,255,.8)';
    for (let i = 0; i < 30; i++) {
      const sx = (((i * 73.1) % W) + Math.sin(T * 0.8 + i) * 6 + W) % W, sy = (i * 41.7 + T * 14 * (0.6 + (i % 5) * 0.15)) % H;
      x.beginPath(); x.arc(sx, sy, 1 + (i % 3) * 0.7, 0, 7); x.fill();
    }
  }
}
