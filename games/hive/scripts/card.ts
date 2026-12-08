// 로비 카드 그림 만들기 (shared/images/card-hive.png, 640×400).
// npm run dev 뒤 http://localhost:5317/games/hive/scripts/card.html 을 열고 캔버스를 PNG 로 저장한다 (Playwright 로 찍음, 제목이 'ready' 가 되면).
// 벌집 판 위에서 호랑이가 회오리 베기로 둘레 요괴 셋을 한꺼번에 베는 모습. 바닥은 열두길 호랑이 고개 바닥 그림.
import { COLOR, css } from '../../../shared/theme.js';
import { drawFoe, drawHero, drawPop, drawSlash, floorImg, onArtLoad, preload } from '../src/ui/art.ts';
import { center, layoutOf } from '../src/ui/geom.ts';
import { paintTile, rr, THEMES, type TileKind } from '../src/ui/themes.ts';

const W = 640, H = 400;
const cv = document.getElementById('card') as HTMLCanvasElement;
cv.width = W; cv.height = H;
const x = cv.getContext('2d')!;
const STAGE = 23; // 3장 = 호랑이, 요괴 = 도깨비

// 판 7칸 × 4줄. 가운데(9) 호랑이가 회오리 베기로 둘레 요괴 셋(2 · 3 · 10)을 베어 분홍(내 편)으로, 오른쪽은 아직 요괴
const KIND: TileKind[] = [
  'empty', 'empty', 'ally', 'ally', 'empty', 'foe', 'empty',
  'empty', 'ally', 'ally', 'ally', 'empty', 'foe', 'empty',
  'empty', 'empty', 'empty', 'empty', 'empty', 'foe', 'empty',
  'empty', 'empty', 'empty', 'empty', 'empty', 'empty', 'empty',
];
function paint() {
  const th = THEMES[0];
  const fl = floorImg(STAGE);
  x.fillStyle = '#9fd6ff'; x.fillRect(0, 0, W, H);
  const sky = x.createLinearGradient(0, 0, 0, H); sky.addColorStop(0, '#4aa8ff'); sky.addColorStop(0.6, '#9fd6ff'); sky.addColorStop(1, '#ffe9b8');
  x.fillStyle = sky; x.fillRect(0, 0, W, H);
  const L = layoutOf(7, 4, 40);
  const ox = (W - L.W) / 2, oy = (H - L.H) / 2 + 8;
  x.save();
  x.translate(ox, oy);
  x.fillStyle = 'rgba(0,0,0,.25)'; rr(x, 4, 10, L.W, L.H, 24); x.fill();
  x.fillStyle = th.board; x.strokeStyle = css(COLOR.outline); x.lineWidth = 5; rr(x, 0, 0, L.W, L.H, 24); x.fill(); x.stroke();
  KIND.forEach((k, i) => { const [cx, cy] = center(L, i); paintTile(x, th, k, cx, cy, L.R, fl); });
  const foot = L.R * 0.55;
  // 아직 요괴 (오른쪽)
  for (const i of [5, 12, 19]) { const [cx, cy] = center(L, i); drawFoe(x, STAGE, 'foe', cx, cy + foot, L.R * 1.9, 0.4, i, false, 1, true); }
  // 막 베인 셋: 맞는 그림 + 펑
  for (const i of [2, 3, 10]) {
    const [cx, cy] = center(L, i);
    drawFoe(x, STAGE, 'foe', cx, cy + foot, L.R * 1.9, 0.4, i, true, 0.95);
  }
  // 친구 호랑이 (왼쪽)
  { const [cx, cy] = center(L, 8); drawHero(x, 'tiger', cx, cy + foot, L.R * 2.45, 0, 'stand'); }
  // 가운데 호랑이: 회오리 베기
  const [hx, hy] = center(L, 9);
  drawSlash(x, hx, hy - L.R * 0.2, L.R * 1.5, 0.45);
  drawHero(x, 'tiger', hx, hy + foot, L.R * 2.9, 0, 'attack');
  x.restore();
  // 글자
  x.font = `52px Jua, sans-serif`; x.textAlign = 'center'; x.textBaseline = 'middle'; x.lineJoin = 'round';
  x.strokeStyle = css(COLOR.outline); x.lineWidth = 10; x.strokeText('3마리!', W - 104, 46);
  x.fillStyle = '#FFB3C8'; x.fillText('3마리!', W - 104, 46);
}
preload(STAGE);
onArtLoad(paint);
paint();
setTimeout(() => { paint(); document.title = 'ready'; }, 2500);
