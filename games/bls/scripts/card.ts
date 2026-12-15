// 로비 카드 그림 만들기 (shared/images/card-bls.png, 640×400).
// npm run dev 뒤 http://localhost:5318/games/bls/scripts/card.html 을 열고 캔버스를 PNG 로 저장한다 (Playwright 로 찍음, 제목이 'ready' 가 되면).
// 저장한 뒤 저장소 맨 위에서 python scripts/make-webp.py shared/images/card-bls.png — 로비는 같은 이름 .webp 를 받는다 (scripts/check-webp.mjs 가 확인).
// 글자는 넣지 않는다 (다른 로비 카드처럼).
import { parseLevel } from '../src/rules.ts';
import { drawFluff, paintLevel } from '../src/ui/art.ts';
import { THEMES } from '../src/ui/themes.ts';

const W = 640, H = 400;
const cv = document.getElementById('card') as HTMLCanvasElement;
cv.width = W; cv.height = H;
const x = cv.getContext('2d')!;
const sky = x.createLinearGradient(0, 0, 0, H);
sky.addColorStop(0, '#4aa8ff'); sky.addColorStop(0.6, '#9fd6ff'); sky.addColorStop(1, '#ffe9b8');
x.fillStyle = sky; x.fillRect(0, 0, W, H);

const st = parseLevel({
  rows: ['hhc..b', 'h..cbb', '.eeddb', 'ee.dd.'],
  pits: [{ color: 'h', shape: 'xx', r: 1, c: 1, n: 3 }, { color: 'b', shape: 'xx', r: 0, c: 3, n: 4 }, { color: 'e', shape: 'x', r: 2, c: 0, n: 4 }, { color: 'd', shape: 'x', r: 3, c: 5, n: 4 }],
});
const S = 76;
x.save();
x.translate(W / 2, H / 2 + 4); x.rotate(-0.04); x.translate(-st.board.w * S / 2, -st.board.h * S / 2);
paintLevel(x, st, S, THEMES[0], 1, 0.6);
x.restore();
// 앞으로 튀어나온 솜뭉치 둘
drawFluff(x, 7, 74, 316, 140, 1, { T: 0.6, seed: 1, happy: 1, look: [1, -1] });
drawFluff(x, 3, 572, 92, 120, 1, { T: 0.75, seed: 2, happy: 1, look: [-1, 1] });
document.title = 'ready';
