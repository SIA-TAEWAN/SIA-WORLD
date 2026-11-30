/**
 * 캐릭터 미리보기 (DOM 캔버스): 레이어 6장(칼 뒤 → 몸 → 얼굴 → 옷 → 머리 → 칼 앞)을 같은 칸에서 잘라 겹친다.
 * 캐릭터 만들기 화면과 처음 화면이 쓴다 (게임 화면은 Phaser 가 같은 시트를 쓴다).
 */
import { layerSheets } from '../art/load';
import { FRAME_H, FRAME_W, frameIndex, layerNames, walkCol, COLS } from '../art/sheets';
import type { Look } from '../game/progress';

export async function lookLayers(look: Look): Promise<HTMLCanvasElement[]> {
  // 사람 레이어 4장 중 하나라도 파일을 못 쓰면 모두 코드 그림 (art/load.ts)
  return layerSheets(layerNames(look));
}

/** 한 칸 그리기 (scale 배 정수 확대, 캔버스의 아래 가운데에 맞춘다 — 칸 64×80) */
export function drawFrame(cv: HTMLCanvasElement, layers: HTMLCanvasElement[], dir: number, col: number, scale: number) {
  const g = cv.getContext('2d')!;
  g.imageSmoothingEnabled = false;
  g.clearRect(0, 0, cv.width, cv.height);
  const f = frameIndex(dir, col);
  const sx = (f % COLS) * FRAME_W;
  const sy = Math.floor(f / COLS) * FRAME_H;
  const ox = Math.round((cv.width - FRAME_W * scale) / 2);
  const oy = cv.height - FRAME_H * scale;
  for (const l of layers) g.drawImage(l, sx, sy, FRAME_W, FRAME_H, ox, oy, FRAME_W * scale, FRAME_H * scale);
}

/** 정지 그림 (아래를 보고 서 있는 모습) */
export async function stillImage(cv: HTMLCanvasElement, look: Look, scale: number, dir = 0) {
  drawFrame(cv, await lookLayers(look), dir, 0, scale);
}

/** 걸으며 도는 미리보기 (아래 → 오른쪽 → 위 → 왼쪽, 1.4초마다) */
export function makePreview(cv: HTMLCanvasElement, look: Look, scale: number) {
  let layers: HTMLCanvasElement[] | null = null;
  let want = 0;
  let raf = 0;
  const t0 = performance.now();
  const setLook = (l: Look) => {
    const my = ++want;
    void lookLayers(l).then((ls) => {
      if (my === want) layers = ls;
    });
  };
  const ORDER = [0, 2, 3, 1];
  const tick = (now: number) => {
    const t = (now - t0) / 1000;
    if (layers) drawFrame(cv, layers, ORDER[Math.floor(t / 1.4) % 4], walkCol(t), scale);
    raf = requestAnimationFrame(tick);
  };
  setLook(look);
  raf = requestAnimationFrame(tick);
  return {
    setLook,
    destroy: () => cancelAnimationFrame(raf),
  };
}
