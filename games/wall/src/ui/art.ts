/**
 * 받은 그림 (SpriteCook, 2026-12-18 — ASSETS.md): 나무 판 · 벽(가로 · 세로, 내 색 · 상대 색 · 고를 자리 금색) · 부서진 조각 · 말 받침.
 * 먼저 불러 보고, 다 읽은 그림만 쓴다. 못 읽은 그림은 코드로 그린 옛 모습이 그대로 나온다 (board.ts 가 art() 가 null 이면 코드 그림).
 */
import boardUrl from '../art/board.webp';
import wallHA from '../art/wall-h-a.webp';
import wallHB from '../art/wall-h-b.webp';
import wallVA from '../art/wall-v-a.webp';
import wallVB from '../art/wall-v-b.webp';
import wallHC from '../art/wall-h-c.webp';
import wallVC from '../art/wall-v-c.webp';
import chipsA from '../art/chips-a.webp';
import chipsB from '../art/chips-b.webp';
import baseA from '../art/base-a.webp';
import baseB from '../art/base-b.webp';

const URLS = { board: boardUrl, wallHA, wallHB, wallVA, wallVB, wallHC, wallVC, chipsA, chipsB, baseA, baseB };
export type ArtKey = keyof typeof URLS;

const ok = new Set<ArtKey>();
/** 다 읽은 그림의 주소, 아니면 null */
export const art = (k: ArtKey): string | null => (ok.has(k) ? URLS[k] : null);

function load(k: ArtKey): Promise<void> {
  return new Promise((done) => {
    const img = new Image();
    img.onload = () => { if (img.naturalWidth > 0) ok.add(k); done(); };
    img.onerror = () => done();
    img.src = URLS[k];
  });
}

/** 그림을 다 읽었거나(실패 포함) ms 가 지나면 끝난다 — 첫 화면을 그리기 전에 기다린다. 늦게 온 그림은 다음에 그릴 때부터 쓴다 */
export function loadArt(ms = 1500): Promise<void> {
  if (typeof Image === 'undefined') return Promise.resolve();
  const all = Promise.all((Object.keys(URLS) as ArtKey[]).map(load)).then(() => undefined);
  return Promise.race([all, new Promise<void>((r) => setTimeout(r, ms))]);
}
