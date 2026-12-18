// 로비 카드 그림 만들기 (shared/images/card-box.png, 640×400).
// npm run dev 뒤 http://localhost:5305/games/box/scripts/card.html 을 열고, 제목이 'ready' 가 되면 캔버스를 PNG 로 저장한다 (Playwright 로 찍음).
// 저장한 뒤 저장소 맨 위에서 python scripts/make-webp.py shared/images/card-box.png — 로비는 같은 이름 .webp 를 받는다 (scripts/check-webp.mjs 가 확인).
// 지금 게임 화면 모습 그대로 (2026-12-18): 밤의 정령 창고 바탕 + 크림 판 안의 기본 테마 판 그림, 정령이 나무 상자를 둥지로 미는 모습.
import * as SPR from '../../pang/src/game/spirits.js';
import { COLOR, css } from '../../../shared/theme.js';
import { parseLevel } from '../src/rules.ts';
import { drawBox, drawPlayer, nestGlow, paintStatic } from '../src/ui/art.ts';
import { rr, THEMES } from '../src/ui/themes.ts';

const W = 640, H = 400;
const cv = document.getElementById('card') as HTMLCanvasElement;
cv.width = W; cv.height = H;
const x = cv.getContext('2d')!;

// 바탕: 게임 화면 바탕 그림(밤의 정령 창고)을 가로에 맞춰 깔고 아래쪽을 보여 준다. 그림 · 정령 그림을 다 불러온 뒤에 그린다
const load = (url: string) => new Promise<HTMLImageElement | null>(res => { const im = new Image(); im.onload = () => res(im); im.onerror = () => res(null); im.src = url; });
const bg = await load(new URL('../src/ui/art/bg.webp', import.meta.url).href);
await new Promise(r => setTimeout(r, 1500));   // 판 그림 시트 · 팡팡 정령 그림이 불러와질 틈
if (bg) { const h = (bg.naturalHeight * W) / bg.naturalWidth; x.drawImage(bg, 0, -(h - H) * 1, W, h); }
else { x.fillStyle = '#8fd3ff'; x.fillRect(0, 0, W, H); }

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
