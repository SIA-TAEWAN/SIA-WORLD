// 로비 카드 그림 만들기 (shared/images/card-box.png, 640×400).
// npm run dev 뒤 http://localhost:5305/games/box/scripts/card.html 을 열고 캔버스를 PNG 로 저장한다 (Playwright 로 찍음).
// 저장한 뒤 저장소 맨 위에서 python scripts/make-webp.py shared/images/card-box.png — 로비는 같은 이름 .webp 를 받는다 (scripts/check-webp.mjs 가 확인).
// 시아블록 카드처럼: 정령 마당 숲 배경 + 크림 판 안의 밤하늘 창고, 정령이 나무 상자를 둥지로 미는 모습.
import * as SPR from '../../pang/src/game/spirits.js';
import * as PangScene from '../../pang/src/ui/scene.js';
import { COLOR, css } from '../../../shared/theme.js';
import { parseLevel } from '../src/rules.ts';
import { drawBox, drawPlayer, nestGlow, paintStatic } from '../src/ui/art.ts';
import { rr, THEMES } from '../src/ui/themes.ts';

const W = 640, H = 400;
const cv = document.getElementById('card') as HTMLCanvasElement;
cv.width = W; cv.height = H;
const x = cv.getContext('2d')!;

// 숲 배경: 정령 마당(scene.js)을 그대로 640×400 으로 한 장
const bg = document.createElement('canvas');
bg.style.width = W + 'px'; bg.style.height = H + 'px';
const scene = PangScene.create(bg, SPR);
scene.setup(0, []);
scene.resize(W, H);
scene.st.on = true;
scene.draw();
x.drawImage(bg, 0, 0, W, H);

// 작은 창고 판 (조금 기울임)
const st = parseLevel([
  '#######',
  '#.   *#',
  '# $@  #',
  '#  $ .#',
  '#######',
]);
const th = THEMES[0], b = st.board, S = 56, BW = b.w * S, BH = b.h * S, pad = 12;
x.save();
x.translate(W / 2, H / 2 + 12);
x.rotate(-0.04);
x.fillStyle = 'rgba(0,0,0,0.25)'; rr(x, -BW / 2 - pad + 4, -BH / 2 - pad + 10, BW + pad * 2, BH + pad * 2, 26); x.fill();
x.fillStyle = css(COLOR.panel); x.strokeStyle = css(COLOR.outline); x.lineWidth = 5;
rr(x, -BW / 2 - pad, -BH / 2 - pad, BW + pad * 2, BH + pad * 2, 26); x.fill(); x.stroke();
x.translate(-BW / 2, -BH / 2);
paintStatic(x, b, S, th);
const at = (i: number): [number, number] => [(i % b.w + 0.5) * S, (Math.floor(i / b.w) + 0.5) * S];
for (const g of b.goals) if (!st.boxes.includes(g)) nestGlow(x, ...at(g), S, 0.5, g);
for (const bi of st.boxes) drawBox(x, th, ...at(bi), S, b.goal[bi] ? 1 : 0, 'heart', 0.5);
// 정령이 왼쪽 상자를 민다
const [px, py] = at(st.player);
drawPlayer(x, 'fire', px, py, S, 0.6, [0, -1], 1, 0, 0);
x.restore();
// 정령 둘 (양옆)
for (const [k, X, Y, s] of [['water', 70, 320, 1.5], ['leaf', 572, 318, 1.4], ['light', 90, 90, 1.1]] as const) {
  x.save(); x.translate(X, Y); x.scale(s, s); SPR.draw(x, k, 0.6, null, [2, 0]); x.restore();
}
document.title = 'ready';
