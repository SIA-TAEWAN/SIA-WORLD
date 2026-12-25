// 메인 화면 그림: 벌집 칸 위에서 호랑이가 도깨비 셋 쪽으로 뛰어드는 모습. 테마가 바뀌면 다시 그린다
import { drawFoe, drawHero, drawSlash, zodOf } from './art.ts';
import { SQ3 } from './geom.ts';
import { paintTile, theme, type TileKind } from './themes.ts';

/** 잰 캔버스 크기 — 그릴 때마다 clientWidth 를 읽으면 레이아웃 계산을 부른다. 한 번 재 두고 창 크기가 바뀌면 다시 잰다 */
let sized: { cv: HTMLCanvasElement; W: number; H: number } | null = null;
if (typeof addEventListener === 'function') addEventListener('resize', () => { sized = null; });

export function drawLogo(cv: HTMLCanvasElement, T = 0.6, stage = 1) {
  const dpr = window.devicePixelRatio || 1;
  if (sized?.cv !== cv) {
    // 아직 보이지 않아 크기가 0 이면 적어 두지 않는다 (다음에 다시 잰다)
    const w = cv.clientWidth, h = cv.clientHeight;
    sized = w && h ? { cv, W: w, H: h } : null;
  }
  const W = sized?.W ?? 260, H = sized?.H ?? 118;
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
