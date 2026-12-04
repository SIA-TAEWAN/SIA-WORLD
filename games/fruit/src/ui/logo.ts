// 메인 화면 그림: 과일 몇 개가 쌓인 모습 (그림이 준비된 뒤 한 번 그린다)
import { drawFruit } from './art.ts';

/** [단계, x, 바닥에서 위로, 반지름] (220×120 기준) */
const PILE: [number, number, number, number][] = [
  [11, 110, 0, 46], [8, 46, 0, 28], [6, 176, 0, 26], [4, 22, 44, 14], [2, 72, 50, 11], [3, 152, 46, 13], [5, 196, 46, 15], [1, 110, 92, 9],
];

export function drawLogo(cv: HTMLCanvasElement) {
  const dpr = window.devicePixelRatio || 1;
  const W = cv.clientWidth || 220, H = cv.clientHeight || 120;
  cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr);
  const x = cv.getContext('2d')!;
  const s = Math.min(W / 220, H / 120);
  x.setTransform(dpr * s, 0, 0, dpr * s, ((W - 220 * s) / 2) * dpr, (H - 120 * s) * dpr);
  for (const [lv, X, up, r] of PILE) drawFruit(x, lv, X, 118 - up - r, r, dpr * s, 0, false, up === 0);
}
