// 메인 화면 그림: 솜뭉치들이 통통 뛰고 하나가 구덩이로 쏙 들어간다 (코드 그림)
import { shapeCells } from '../rules.ts';
import { drawFluff, drawPit } from './art.ts';

const PIT = { color: 'h', shape: 'xx', r: 0, c: 0, n: 3 };
const CELLS = shapeCells(PIT.shape);
export function drawLogo(cv: HTMLCanvasElement, T = 0.6) {
  const dpr = window.devicePixelRatio || 1;
  const W = cv.clientWidth || 260, H = cv.clientHeight || 118;
  if (cv.width !== Math.round(W * dpr)) { cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr); }
  const x = cv.getContext('2d')!;
  x.setTransform(dpr, 0, 0, dpr, 0, 0);
  x.clearRect(0, 0, W, H);
  const S = Math.min(W / 5, H * 0.52), cx = W / 2, y = H - S * 1.1;
  drawPit(x, PIT, CELLS, 8, cx - S, y, S, { left: 3, ice: 0, T });
  // 분홍 솜뭉치가 위에서 구덩이로
  const t = (T * 0.45) % 1, fall = Math.min(1, t * 1.6);
  if (t < 0.72) drawFluff(x, 8, cx - S * 0.5, y - S * 0.62 + fall * fall * S * 1.1, S, dpr, { T, seed: 1, happy: 1, scale: 1 - Math.max(0, fall - 0.6) * 1.9 });
  [[1, -1.95, 0], [3, -1.25, -0.72], [5, 1.5, 0], [7, 0.95, -0.78], [4, 2.0, -0.7]].forEach(([c, dx, dy], i) => drawFluff(x, c, cx + dx * S, y + (0.5 + dy) * S, S, dpr, { T, seed: i * 2.3, happy: 0.5 }));
}
