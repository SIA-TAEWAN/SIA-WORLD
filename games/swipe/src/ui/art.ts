// 받은 그림 (SpriteCook, 2026-12-18 — ASSETS.md): 테마마다 타일 바탕 12장 (+ 파는 테마는 판의 빈 칸), 기본 테마의 밤하늘 판 바닥.
// 먼저 불러 보고, 다 읽은 그림만 쓴다. 못 읽으면 코드로 그린 옛 타일 · 판이 그대로 나온다.
// 지금 쓰는 테마의 시트만 읽는다 (테마 창은 열 때 나머지를 읽는다 — needArt).
import tilesUrl from '../art/tiles.webp';
import boardUrl from '../art/board.webp';
import jellyUrl from '../art/tiles-jelly.webp';
import gemUrl from '../art/tiles-gem.webp';
import woodUrl from '../art/tiles-wood.webp';
import neonUrl from '../art/tiles-neon.webp';
import xmasUrl from '../art/tiles-xmas.webp';

/** 시트 한 칸 (4칸 × 3줄, 파는 테마는 4줄째에 빈 칸 그림) */
const CELL = 240;
const SHEETS: Record<string, string> = { basic: tilesUrl, jelly: jellyUrl, gem: gemUrl, wood: woodUrl, neon: neonUrl, xmas: xmasUrl };
const sheets: Record<string, HTMLImageElement> = {};
const asked: Record<string, Promise<void>> = {};
let boardImg: HTMLImageElement | null = null;
const listeners: (() => void)[] = [];
/** 그림이 (늦게) 도착했을 때 — 타일 캐시를 버리고 다시 그린다 */
export const onArt = (cb: () => void) => { listeners.push(cb); };

/** 숫자 → 시트의 몇 번째 칸: 1 · 2 · 3 · 6 · 12 · 24 · 48 · 96 · 192 · 384 · 768 · 그 위 */
export const artIndex = (v: number) => (v <= 2 ? v - 1 : Math.min(11, 2 + Math.round(Math.log2(v / 3))));

/** 테마 id 의 타일 바탕 그림을 px 크기로 그린다. 그림이 없으면 false (코드 그림으로) */
export function drawTileArt(x: CanvasRenderingContext2D, id: string, v: number, px: number): boolean {
  const img = sheets[id];
  if (!img) return false;
  const i = artIndex(v);
  x.drawImage(img, (i % 4) * CELL, Math.floor(i / 4) * CELL, CELL, CELL, 0, 0, px, px);
  if (id === 'jelly') jellyGloss(x, px);
  return true;
}
/** 젤리 타일: 받은 그림이 기본 타일과 거의 같아 보여서, 그림 위에만(source-atop) 반들반들한 윤기 · 속 비침 · 아래 그늘을 얹는다 */
function jellyGloss(x: CanvasRenderingContext2D, px: number) {
  x.save();
  x.globalCompositeOperation = 'source-atop';
  // 속이 비쳐 보이는 밝은 가운데
  const g = x.createRadialGradient(px * 0.5, px * 0.56, 0, px * 0.5, px * 0.56, px * 0.42);
  g.addColorStop(0, 'rgba(255,255,255,.3)'); g.addColorStop(1, 'rgba(255,255,255,0)');
  x.fillStyle = g; x.fillRect(0, 0, px, px);
  // 위쪽 큰 윤기 띠 + 왼쪽 위 반짝 점
  x.fillStyle = 'rgba(255,255,255,.42)';
  x.beginPath(); x.ellipse(px * 0.5, px * 0.135, px * 0.34, px * 0.07, 0, 0, Math.PI * 2); x.fill();
  x.fillStyle = 'rgba(255,255,255,.8)';
  x.beginPath(); x.ellipse(px * 0.2, px * 0.2, px * 0.045, px * 0.07, 0.6, 0, Math.PI * 2); x.fill();
  x.beginPath(); x.arc(px * 0.82, px * 0.76, px * 0.032, 0, Math.PI * 2); x.fill();
  // 아래쪽 말랑한 그늘
  const b = x.createLinearGradient(0, px * 0.7, 0, px);
  b.addColorStop(0, 'rgba(80,30,90,0)'); b.addColorStop(1, 'rgba(80,30,90,.2)');
  x.fillStyle = b; x.fillRect(0, px * 0.7, px, px * 0.3);
  x.restore();
}
/** 파는 테마의 빈 칸 그림 (시트 4줄째, alt = 엇갈리는 칸). 그림이 없으면 false */
export function drawCellArt(x: CanvasRenderingContext2D, id: string, alt: boolean, X: number, Y: number, s: number): boolean {
  const img = sheets[id];
  if (!img || img.naturalHeight < CELL * 4) return false;
  x.drawImage(img, (alt ? 2 : 0) * CELL, 3 * CELL, CELL, CELL, X, Y, s, s);
  return true;
}
/** 판 바닥 그림 (기본 테마. 없으면 null) */
export const boardArt = () => boardImg;

function load(url: string, set: (img: HTMLImageElement) => void): Promise<void> {
  return new Promise((done) => {
    const img = new Image();
    img.onload = () => { if (img.naturalWidth > 0) { set(img); for (const cb of listeners) cb(); } done(); };
    img.onerror = () => done();
    img.src = url;
  });
}

/** 테마 id 의 시트를 읽기 시작한다 (이미 불렀으면 그 약속). 다 읽으면 onArt 로 알린다 */
export function needArt(id: string): Promise<void> {
  if (typeof Image === 'undefined' || !SHEETS[id]) return Promise.resolve();
  asked[id] ??= Promise.all([
    load(SHEETS[id], (i) => { sheets[id] = i; }),
    id === 'basic' ? load(boardUrl, (i) => { boardImg = i; }) : Promise.resolve(),
  ]).then(() => undefined);
  return asked[id];
}

/** 지금 테마(id)의 그림을 다 읽었거나(실패 포함) ms 가 지나면 끝난다 — 첫 화면 전에 기다린다. 늦게 온 그림은 onArt 로 알린다 */
export function loadArt(id = 'basic', ms = 1500): Promise<void> {
  if (typeof Image === 'undefined') return Promise.resolve();
  return Promise.race([needArt(id), new Promise<void>((r) => setTimeout(r, ms))]);
}
