// 로비 카드 그림 만들기 (shared/images/card-fruit.png, 640×400).
// npm run dev 뒤 http://localhost:5311/games/fruit/scripts/card.html 을 열고 캔버스를 PNG 로 저장한다 (Playwright 로 찍음).
// 저장한 뒤 저장소 맨 위에서 python scripts/make-webp.py shared/images/card-fruit.png — 로비는 같은 이름 .webp 를 받는다 (scripts/check-webp.mjs 가 확인).
// 하늘 아래 나무 상자에 과일 11종이 쌓여 있고, 위에서 체리가 떨어지는 모습. 과일은 assets/fruits/default 그림 그대로.
import { COLOR, css } from '../../../shared/theme.js';
import { drawFruit, loadFruits } from '../src/ui/art.ts';
import { drawBox, rr, THEMES } from '../src/ui/themes.ts';

/** [단계, x, y, 반지름, 기울기] — 상자 안 (380×300) */
const PILE: [number, number, number, number, number][] = [
  [11, 96, 204, 92, -0.08], [9, 262, 222, 76, 0.1], [10, 330, 96, 46, 0.2], [7, 196, 96, 50, -0.2],
  [5, 88, 72, 40, 0.15], [8, 262, 44, 30, -0.3], [6, 150, 30, 24, 0.3], [3, 24, 124, 20, 0],
  [2, 354, 174, 18, -0.2], [4, 200, 168, 13, 0.4],
];

async function draw() {
  await loadFruits();
  const W = 640, H = 400;
  const cv = document.getElementById('card') as HTMLCanvasElement;
  cv.width = W; cv.height = H;
  const x = cv.getContext('2d')!;
  const sky = x.createLinearGradient(0, 0, 0, H);
  sky.addColorStop(0, '#4aa8ff'); sky.addColorStop(0.6, '#a9dcff'); sky.addColorStop(1, '#ffe9c4');
  x.fillStyle = sky; x.fillRect(0, 0, W, H);
  // 구름
  x.fillStyle = 'rgba(255,255,255,.75)';
  for (const [cx, cy, s] of [[90, 70, 1], [540, 50, 0.8], [600, 150, 0.6], [40, 190, 0.7]]) {
    for (const [dx, dy, r] of [[0, 0, 26], [28, 6, 20], [-28, 8, 18], [8, -14, 18]]) { x.beginPath(); x.arc(cx + dx * s, cy + dy * s, r * s, 0, 7); x.fill(); }
  }
  // 나무 상자
  const BW = 380, BH = 300, bx = (W - BW) / 2, by = 88;
  x.fillStyle = 'rgba(0,0,0,.22)'; rr(x, bx - 12 + 4, by - 12 + 10, BW + 24, BH + 24 + 40, 26); x.fill();
  x.fillStyle = THEMES[0].frame; x.strokeStyle = css(COLOR.outline); x.lineWidth = 5;
  rr(x, bx - 12, by - 12, BW + 24, BH + 24 + 40, 26); x.fill(); x.stroke();
  x.save();
  x.translate(bx, by);
  rr(x, 0, 0, BW, BH + 40, 14); x.clip();
  drawBox(x, THEMES[0], BW, BH + 40);
  // 게임오버 선
  x.setLineDash([12, 9]); x.lineCap = 'round'; x.lineWidth = 4; x.strokeStyle = THEMES[0].line; x.globalAlpha = 0.8;
  x.beginPath(); x.moveTo(10, 26); x.lineTo(BW - 10, 26); x.stroke();
  x.setLineDash([]); x.globalAlpha = 1;
  for (const [lv, X, Y, r, a] of PILE) drawFruit(x, lv, X, Y + 36, r, 2, a);
  x.restore();
  // 떨어지는 체리 + 안내 선
  x.setLineDash([4, 10]); x.lineCap = 'round'; x.lineWidth = 3; x.strokeStyle = 'rgba(120,80,40,.4)';
  x.beginPath(); x.moveTo(bx + 150, 66); x.lineTo(bx + 150, by + 34); x.stroke(); x.setLineDash([]);
  drawFruit(x, 1, bx + 150, 46, 17, 2, 0.15);
  document.title = 'ready';
}
void draw();
