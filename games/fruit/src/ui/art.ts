// 과일 그림: assets/fruits/default 의 512×512 그림 11장 (무손실 WebP — PNG 와 픽셀까지 같다) (PRD "과일 그림"). 그림은 고치지 않고 그대로 쓴다.
// 그림 안의 바닥 그림자는 과일이 구르면 같이 돌아 어색해서, 판에 그릴 때는 그림자를 뺀 그림(unshadow)을 쓴다.
import { FRUITS, TOP } from '../rules.ts';

const urls = import.meta.glob('../../assets/fruits/default/*.webp', { eager: true, query: '?url', import: 'default' }) as Record<string, string>;
/** 단계 순서대로 (파일 이름의 번호는 처음 그릴 때의 순서라 단계와 다르다 — 순서는 config.ts 의 FRUITS) */
const FILES = ['01_cherry', '03_grape', '04_tangerine', '02_strawberry', '07_pear', '05_persimmon', '08_peach', '06_apple', '10_melon', '09_pineapple', '11_watermelon'];
/** 그림 주소 (단계 1~11). 결과 창 · 메인의 <img> 에 쓴다 */
export const fruitUrl = (level: number): string => {
  const hit = Object.keys(urls).find(k => k.endsWith('/' + FILES[level - 1] + '.webp'));
  return hit ? urls[hit] : '';
};

/**
 * 512 그림 안의 몸통 가운데 · 반지름, 대표 색 (PRD 표).
 * round: 판에 그릴 때 몸통 가로:세로 비를 이만큼 둥글게 (가로 ÷√round, 세로 ×√round). 감은 몸통이 가로 213 · 세로 177
 * (0.83) 로 다른 과일(0.91~0.93)보다 훨씬 납작해서 0.92 쯤으로 맞춘다 (0.92 / 0.83 ≈ 1.11)
 */
export const ART: { cx: number; cy: number; r: number; color: string; round?: number }[] = [
  { cx: 256, cy: 318, r: 159, color: '#ef2f3f' },
  { cx: 256, cy: 300, r: 178, color: '#8f55de' },
  { cx: 256, cy: 298, r: 189, color: '#ffa126' },
  { cx: 256, cy: 298, r: 186, color: '#f23c4c' },
  { cx: 256, cy: 296, r: 190, color: '#f4d676' },
  { cx: 256, cy: 301, r: 188, color: '#ff8330', round: 1.11 },
  { cx: 256, cy: 298, r: 194, color: '#ffb3a8' },
  { cx: 256, cy: 297, r: 192, color: '#ee3338' },
  { cx: 256, cy: 294, r: 191, color: '#bce678' },
  { cx: 256, cy: 332, r: 155, color: '#ffcb3c' },
  { cx: 256, cy: 286, r: 196, color: '#5dc24f' },
];
export const colorOf = (level: number) => ART[level - 1].color;
export const nameOf = (level: number) => FRUITS[level - 1].name;
/** '#rrggbb' → 'r,g,b' */
export const rgbOf = (level: number) => { const h = colorOf(level); return [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16)).join(','); };

/** 외곽선(굵기 9)의 바깥 절반만큼 몸통을 조금 크게 본다 */
const EDGE = 3;
const imgs: (HTMLImageElement | null)[] = new Array(TOP).fill(null);
/** 바닥 그림자를 뺀 그림 (구르는 과일용). 못 만들면 null → 예전처럼 몸통 원으로 가린다 */
const bare: (HTMLCanvasElement | null)[] = new Array(TOP).fill(null);
/** 그림자의 알파는 140 아래 (재 보니 가장 진한 곳 134), 과일 몸통은 255 */
export const SHADOW_ALPHA = 140;
/** 아래쪽 알파를 SHADOW_ALPHA 이하는 0 으로, 그 위는 0~255 로 다시 펴기 (외곽선 가장자리는 부드럽게 남는다) */
export const unshadowAlpha = (al: number) => al <= SHADOW_ALPHA ? 0 : Math.round((al - SHADOW_ALPHA) * 255 / (255 - SHADOW_ALPHA));

/**
 * 몸통 가운데보다 조금 아래(꼭지 · 잎은 위쪽이라 그대로)부터 반투명한 바닥 그림자를 지운 512 그림.
 * 예전에는 몸통을 반지름 r+8 원으로 가렸는데, 감(가로 반지름 ≈ 213 > 196)·사과처럼 옆으로 넓은 과일은
 * 몸통 아래 옆구리가 잘려 나가 기울면 찌그러져 보였고, 원 안에 남은 그림자 조각이 같이 돌았다.
 */
function unshadow(im: HTMLImageElement, a: { cy: number; r: number }): HTMLCanvasElement | null {
  try {
    const cv = document.createElement('canvas');
    cv.width = im.naturalWidth; cv.height = im.naturalHeight;
    const x = cv.getContext('2d', { willReadFrequently: true });
    if (!x) return null;
    x.drawImage(im, 0, 0);
    const y0 = Math.round((a.cy + a.r * 0.5) * cv.height / 512);
    if (y0 >= cv.height) return cv;
    const d = x.getImageData(0, y0, cv.width, cv.height - y0);
    for (let i = 3; i < d.data.length; i += 4) d.data[i] = unshadowAlpha(d.data[i]);
    x.putImageData(d, 0, y0);
    return cv;
  } catch { return null; }
}

let loading: Promise<void> | null = null;
/** 그림 11장 불러오기 (못 불러온 과일은 코드 그림으로 대신한다) */
export function loadFruits(): Promise<void> {
  loading ??= Promise.all(FILES.map((_, i) => new Promise<void>(res => {
    const im = new Image();
    im.onload = () => { imgs[i] = im; bare[i] = unshadow(im, ART[i]); res(); };
    im.onerror = () => res();
    im.src = fruitUrl(i + 1);
  }))).then(() => { cache.clear(); });
  return loading;
}

export interface Sprite { cv: HTMLCanvasElement; /** 캔버스 안의 몸통 가운데 (px) */ ax: number; ay: number; /** 몸통 반지름 (px) */ r: number }
const cache = new Map<string, Sprite>();
export const clearSprites = () => cache.clear();

/** 못 불러온 그림 대신: 대표 색 공에 눈 · 입 */
function fallback(x: CanvasRenderingContext2D, level: number, c: number, r: number) {
  const g = x.createRadialGradient(c - r * 0.3, c - r * 0.35, r * 0.1, c, c, r);
  g.addColorStop(0, '#ffffff'); g.addColorStop(0.25, colorOf(level)); g.addColorStop(1, colorOf(level));
  x.beginPath(); x.arc(c, c, r * 0.95, 0, 7); x.fillStyle = g; x.fill();
  x.lineWidth = Math.max(1, r * 0.08); x.strokeStyle = 'rgba(60,30,20,.7)'; x.stroke();
  x.fillStyle = '#3a2218';
  for (const s of [-1, 1]) { x.beginPath(); x.arc(c + s * r * 0.3, c + r * 0.1, Math.max(1, r * 0.09), 0, 7); x.fill(); }
  x.lineWidth = Math.max(1, r * 0.06); x.strokeStyle = '#3a2218'; x.lineCap = 'round';
  x.beginPath(); x.arc(c, c + r * 0.22, r * 0.14, 0.2, Math.PI - 0.2); x.stroke();
}

/**
 * 몸통 반지름이 px 인 과일 그림 (한 번 만들어 두고 다시 쓴다).
 * grey: 끝난 판의 회색 과일. shadow: 그림의 바닥 그림자를 남길까 (가만히 놓인 그림에만)
 */
export function sprite(level: number, px: number, grey = false, shadow = false): Sprite {
  px = Math.max(2, Math.round(px));
  const key = level + ':' + px + (grey ? 'g' : '') + (shadow ? 's' : '');
  const hit = cache.get(key);
  if (hit) return hit;
  const a = ART[level - 1], im = imgs[level - 1];
  const cv = document.createElement('canvas');
  let sp: Sprite;
  if (im) {
    // 납작한 몸통(감)은 가로를 조금 줄이고 세로를 조금 늘려 다른 과일만큼 둥글게 (넓이는 그대로) — 물리는 원이라
    // 기울면 옆으로 넓은 몸통이 위아래로 솟아 찌그러져 보이던 것
    const q = Math.sqrt(a.round ?? 1), k = px / (a.r + EDGE), kx = k / q, ky = k * q;
    cv.width = Math.ceil(512 * kx); cv.height = Math.ceil(512 * ky);
    const x = cv.getContext('2d')!;
    x.save();
    x.scale(kx, ky);
    const clean = shadow ? null : bare[level - 1];
    if (!shadow && !clean) {
      // (그림자 뺀 그림을 못 만들었을 때) 몸통 가운데보다 조금 아래까지는 그대로 (꼭지 · 잎), 그 아래는 몸통 원 안만
      x.beginPath();
      x.rect(0, 0, 512, a.cy + a.r * 0.5);
      x.arc(a.cx, a.cy, a.r + 8, 0, Math.PI * 2);
      x.clip();
    }
    x.imageSmoothingQuality = 'high';
    x.drawImage(clean ?? im, 0, 0, 512, 512);
    x.restore();
    sp = { cv, ax: a.cx * kx, ay: a.cy * ky, r: px };
  } else {
    const S = px * 2 + 4;
    cv.width = cv.height = S;
    fallback(cv.getContext('2d')!, level, S / 2, px);
    sp = { cv, ax: S / 2, ay: S / 2, r: px };
  }
  if (grey) {
    const x = cv.getContext('2d')!;
    const keep = document.createElement('canvas'); keep.width = cv.width; keep.height = cv.height;
    keep.getContext('2d')!.drawImage(cv, 0, 0);
    x.globalCompositeOperation = 'saturation'; x.fillStyle = '#808080'; x.fillRect(0, 0, cv.width, cv.height);
    x.globalCompositeOperation = 'destination-in'; x.drawImage(keep, 0, 0);
    x.globalCompositeOperation = 'source-over';
  }
  if (cache.size > 300) cache.clear();
  cache.set(key, sp);
  return sp;
}

/** (X, Y) 를 몸통 가운데로, 몸통 반지름 r (지금 좌표계 단위) 로 그린다. dpr·배율은 pxPer(= 좌표 1 이 몇 px 인가)로 알려 준다 */
export function drawFruit(x: CanvasRenderingContext2D, level: number, X: number, Y: number, r: number, pxPer: number, angle = 0, grey = false, shadow = false) {
  // 크기를 약 9% 간격의 칸으로 올려 잡아 그 그림을 줄여 그린다: 자라는 · 튀는 과일이 프레임마다 새 그림을 만들어
  // 캐시가 넘치고(300개) 가만히 있는 그림까지 다 버리던 것을 막는다 (그림 수 = 단계 × 몇 칸)
  const want = Math.max(2, r * pxPer);
  const sp = sprite(level, Math.pow(2, Math.ceil(Math.log2(want) * 8) / 8), grey, shadow);
  const u = r / sp.r;
  if (angle) { x.save(); x.translate(X, Y); x.rotate(angle); x.drawImage(sp.cv, -sp.ax * u, -sp.ay * u, sp.cv.width * u, sp.cv.height * u); x.restore(); }
  else x.drawImage(sp.cv, X - sp.ax * u, Y - sp.ay * u, sp.cv.width * u, sp.cv.height * u);
}
