// 받은 그림 (SpriteCook, 2026-12-18 — ASSETS.md): 기본 테마의 타일 바탕 12장 · 밤하늘 판 바닥.
// 먼저 불러 보고, 다 읽은 그림만 쓴다. 못 읽으면 코드로 그린 옛 타일 · 판이 그대로 나온다. 파는 테마는 이 그림을 쓰지 않는다.
import tilesUrl from '../art/tiles.webp';
import boardUrl from '../art/board.webp';

/** tiles.webp 한 칸 (4×3) */
const CELL = 240;
let tilesImg: HTMLImageElement | null = null;
let boardImg: HTMLImageElement | null = null;
const listeners: (() => void)[] = [];
/** 그림이 (늦게) 도착했을 때 — 타일 캐시를 버리고 다시 그린다 */
export const onArt = (cb: () => void) => { listeners.push(cb); };

/** 숫자 → 시트의 몇 번째 칸: 1 · 2 · 3 · 6 · 12 · 24 · 48 · 96 · 192 · 384 · 768 · 그 위 */
export const artIndex = (v: number) => (v <= 2 ? v - 1 : Math.min(11, 2 + Math.round(Math.log2(v / 3))));

/** 타일 바탕 그림을 px 크기로 그린다. 그림이 없으면 false (코드 그림으로) */
export function drawTileArt(x: CanvasRenderingContext2D, v: number, px: number): boolean {
  if (!tilesImg) return false;
  const i = artIndex(v);
  x.drawImage(tilesImg, (i % 4) * CELL, Math.floor(i / 4) * CELL, CELL, CELL, 0, 0, px, px);
  return true;
}
/** 판 바닥 그림 (없으면 null) */
export const boardArt = () => boardImg;

function load(url: string, set: (img: HTMLImageElement) => void): Promise<void> {
  return new Promise((done) => {
    const img = new Image();
    img.onload = () => { if (img.naturalWidth > 0) { set(img); for (const cb of listeners) cb(); } done(); };
    img.onerror = () => done();
    img.src = url;
  });
}

/** 그림을 다 읽었거나(실패 포함) ms 가 지나면 끝난다 — 첫 화면 전에 기다린다. 늦게 온 그림은 onArt 로 알린다 */
export function loadArt(ms = 1500): Promise<void> {
  if (typeof Image === 'undefined') return Promise.resolve();
  const all = Promise.all([load(tilesUrl, (i) => { tilesImg = i; }), load(boardUrl, (i) => { boardImg = i; })]).then(() => undefined);
  return Promise.race([all, new Promise<void>((r) => setTimeout(r, ms))]);
}
