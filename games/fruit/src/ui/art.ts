// 과일 그림: assets/fruits/default 의 512×512 PNG 11장 (PRD "과일 그림"). 그림은 고치지 않고 그대로 쓴다.
// 그림 안의 바닥 그림자는 과일이 구르면 같이 돌아 어색해서, 판에 그릴 때만 몸통 원 아래쪽 바깥을 가려 뺀다.
import { FRUITS, TOP } from '../rules.ts';

const urls = import.meta.glob('../../assets/fruits/default/*.png', { eager: true, query: '?url', import: 'default' }) as Record<string, string>;
/** 단계 순서대로 (파일 이름의 번호는 처음 그릴 때의 순서라 단계와 다르다 — 순서는 config.ts 의 FRUITS) */
const FILES = ['01_cherry', '03_grape', '04_tangerine', '02_strawberry', '07_pear', '05_persimmon', '08_peach', '06_apple', '10_melon', '09_pineapple', '11_watermelon'];
/** 그림 주소 (단계 1~11). 결과 창 · 메인의 <img> 에 쓴다 */
export const fruitUrl = (level: number): string => {
  const hit = Object.keys(urls).find(k => k.endsWith('/' + FILES[level - 1] + '.png'));
  return hit ? urls[hit] : '';
};

/** 512 그림 안의 몸통 가운데 · 반지름, 대표 색 (PRD 표) */
export const ART: { cx: number; cy: number; r: number; color: string }[] = [
  { cx: 256, cy: 318, r: 159, color: '#ef2f3f' },
  { cx: 256, cy: 300, r: 178, color: '#8f55de' },
  { cx: 256, cy: 298, r: 189, color: '#ffa126' },
  { cx: 256, cy: 298, r: 186, color: '#f23c4c' },
  { cx: 256, cy: 296, r: 190, color: '#f4d676' },
  { cx: 256, cy: 301, r: 188, color: '#ff8330' },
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
let loading: Promise<void> | null = null;
/** 그림 11장 불러오기 (못 불러온 과일은 코드 그림으로 대신한다) */
export function loadFruits(): Promise<void> {
  loading ??= Promise.all(FILES.map((_, i) => new Promise<void>(res => {
    const im = new Image();
    im.onload = () => { imgs[i] = im; res(); };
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
    const k = px / (a.r + EDGE), S = Math.ceil(512 * k);
    cv.width = cv.height = S;
    const x = cv.getContext('2d')!;
    x.save();
    if (!shadow) {
      // 몸통 가운데보다 조금 아래까지는 그대로 (꼭지 · 잎), 그 아래는 몸통 원 안만
      x.beginPath();
      x.rect(0, 0, S, (a.cy + a.r * 0.5) * k);
      x.arc(a.cx * k, a.cy * k, (a.r + 8) * k, 0, Math.PI * 2);
      x.clip();
    }
    x.imageSmoothingQuality = 'high';
    x.drawImage(im, 0, 0, S, S);
    x.restore();
    sp = { cv, ax: a.cx * k, ay: a.cy * k, r: px };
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
