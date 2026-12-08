// 메인 화면 그림: 벌집 칸 위에서 호랑이가 도깨비 셋 쪽으로 뛰어드는 모습. 테마가 바뀌면 다시 그린다
import { drawFoe, drawHero, drawSlash, zodOf } from './art.ts';
import { SQ3 } from './geom.ts';
import { paintTile, theme, type TileKind } from './themes.ts';

export function drawLogo(cv: HTMLCanvasElement, T = 0.6, stage = 1) {
  const dpr = window.devicePixelRatio || 1;
  const W = cv.clientWidth || 260, H = cv.clientHeight || 118;
  if (cv.width !== Math.round(W * dpr)) { cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr); }
  const x = cv.getContext('2d')!;
  x.setTransform(dpr, 0, 0, dpr, 0, 0);
  x.clearRect(0, 0, W, H);
  const R = Math.min(W / 9, H / 3.4);
  const cy0 = H - R * 1.25, cy1 = cy0 - R * 1.5;
  const cx = W / 2;
  const th = theme();
  // 아래 줄 다섯 칸 · 윗줄 네 칸 (벌집 모양)
  const cells: [number, number, TileKind][] = [];
  for (let k = -2; k <= 2; k++) cells.push([cx + k * SQ3 * R, cy0, k === -1 ? 'ally' : k >= 1 ? 'foe' : 'empty']);
  for (let k = -1.5; k <= 1.5; k++) cells.push([cx + k * SQ3 * R, cy1, k > 0 ? 'foe' : 'empty']);
  for (const [X, Y, kind] of cells) paintTile(x, th, kind, X, Y, R);
  const bob = Math.sin(T * 3) * R * 0.08;
  drawFoe(x, 3, 'foe', cx + 0.5 * SQ3 * R, cy1 + R * 0.55, R * 1.8, T, 0);
  drawFoe(x, 3, 'foe', cx + 1.5 * SQ3 * R, cy1 + R * 0.55, R * 1.8, T, 1);
  drawFoe(x, 3, 'foe', cx + 1 * SQ3 * R, cy0 + R * 0.55, R * 1.8, T, 2);
  drawFoe(x, 3, 'foe', cx + 2 * SQ3 * R, cy0 + R * 0.55, R * 1.8, T, 3);
  drawHero(x, zodOf(stage), cx - 0.2 * SQ3 * R, cy0 + R * 0.55 + bob, R * 2.6, 0, 'attack');
  drawSlash(x, cx + 0.9 * SQ3 * R, cy0 - R * 0.6, R * 0.9, (T * 0.8) % 1);
}
