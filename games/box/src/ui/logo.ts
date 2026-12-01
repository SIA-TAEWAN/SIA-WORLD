// 메인 화면 그림: 정령이 나무 상자를 둥지 쪽으로 미는 모습 (코드 그림). 테마가 바뀌면 다시 그린다
import { drawBox, drawPlayer, nestBase, nestGlow } from './art.ts';
import { theme } from './themes.ts';

export function drawLogo(cv: HTMLCanvasElement, T = 0.6, kind = 'fire') {
  const dpr = window.devicePixelRatio || 1;
  const W = cv.clientWidth || 220, H = cv.clientHeight || 110;
  if (cv.width !== Math.round(W * dpr)) { cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr); }
  const x = cv.getContext('2d')!;
  x.setTransform(dpr, 0, 0, dpr, 0, 0);
  x.clearRect(0, 0, W, H);
  const S = Math.min(W / 3.6, H * 0.9);
  const cy = H - S * 0.55;
  const cx = W / 2;
  nestBase(x, cx + S * 1.15, cy, S);
  nestGlow(x, cx + S * 1.15, cy, S, T, 0);
  drawBox(x, theme(), cx, cy, S, 0, 'heart', T);
  drawPlayer(x, kind, cx - S * 1.0, cy, S, T, [0, 1], 1, 0, 0);
}
