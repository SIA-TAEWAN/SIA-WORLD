// 메인 화면 그림: 1 + 2 = 3 … 정령 숫자 타일이 늘어선 모습 (코드 그림, 한 번만 그린다)
import { tile } from './tiles.ts';

/** [칸, 줄 높이(위로 얼마나), 숫자] */
const ART: [number, number, number][] = [[0, 0.1, 1], [1, 0.35, 2], [2, 0.6, 3], [3, 0.35, 12], [4, 0.1, 96]];

export function drawLogo(cv: HTMLCanvasElement) {
  const dpr = window.devicePixelRatio || 1;
  const W = cv.clientWidth || 260, H = cv.clientHeight || 110;
  cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr);
  const x = cv.getContext('2d')!;
  x.setTransform(dpr, 0, 0, dpr, 0, 0);
  x.clearRect(0, 0, W, H);
  const s = Math.min(W / 5.6, H / 1.2);
  const ox = (W - 5 * s * 1.05) / 2;
  for (const [c, up, v] of ART) x.drawImage(tile(v, s, dpr), ox + c * s * 1.05, H - s - up * s * 0.5 - 2, s, s);
}
