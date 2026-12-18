// 로비 카드 그림 만들기 (shared/images/card-bls.png, 640×400).
// npm run dev 뒤 http://localhost:5318/games/bls/scripts/card.html 을 열고 캔버스를 PNG 로 저장한다 (Playwright 로 찍음, 제목이 'ready' 가 되면).
// 저장한 뒤 저장소 맨 위에서 python scripts/make-webp.py shared/images/card-bls.png — 로비는 같은 이름 .webp 를 받는다 (scripts/check-webp.mjs 가 확인).
// 지금 게임 화면 모습 (2026-12-18): 화면 바탕 그림(src/art/bg.webp) + 게임과 같은 paintLevel 판(누빔 바닥 · 솜뭉치 · 구덩이 · 나무 상자) + 앞의 큰 솜뭉치 둘.
// 글자는 넣지 않는다 (다른 로비 카드처럼).
import bgUrl from '../src/art/bg.webp';
import { parseLevel } from '../src/rules.ts';
import { artVersion, drawFluff, paintLevel } from '../src/ui/art.ts';
import { THEMES } from '../src/ui/themes.ts';

const W = 640, H = 400;
const cv = document.getElementById('card') as HTMLCanvasElement;
cv.width = W; cv.height = H;
const x = cv.getContext('2d')!;

async function draw() {
  // 바닥 · 소품 · 솜뭉치 그림이 올 때까지 (4초까지) 기다린다
  for (let i = 0; i < 40 && artVersion() < 2; i++) await new Promise(r => setTimeout(r, 100));
  await new Promise(r => setTimeout(r, 600));
  const bg = new Image();
  await new Promise<void>(r => { bg.onload = () => r(); bg.onerror = () => r(); bg.src = bgUrl; });
  if (bg.naturalWidth) {
    // 하늘 · 솜 구름과 아래 털실 뭉치 윗부분이 보이게 가로로 맞춰 자른다
    const sh = bg.naturalWidth * H / W;
    x.drawImage(bg, 0, bg.naturalHeight - sh - bg.naturalHeight * 0.04, bg.naturalWidth, sh, 0, 0, W, H);
  } else {
    const sky = x.createLinearGradient(0, 0, 0, H);
    sky.addColorStop(0, '#4aa8ff'); sky.addColorStop(0.6, '#9fd6ff'); sky.addColorStop(1, '#ffe9b8');
    x.fillStyle = sky; x.fillRect(0, 0, W, H);
  }
  const st = parseLevel({
    rows: ['hhc..b', 'h..2bb', '.eeddb', 'ee1dd.'],
    pits: [{ color: 'h', shape: 'xx', r: 1, c: 1, n: 3 }, { color: 'b', shape: 'xx', r: 0, c: 3, n: 4 }, { color: 'e', shape: 'x', r: 2, c: 0, n: 4 }, { color: 'd', shape: 'x', r: 3, c: 5, n: 4 }],
  });
  const S = 72;
  x.save();
  x.translate(W / 2, H / 2 - 2); x.rotate(-0.04); x.translate(-st.board.w * S / 2, -st.board.h * S / 2);
  x.shadowColor = 'rgba(42,26,16,.35)'; x.shadowBlur = 18; x.shadowOffsetY = 8;
  x.fillStyle = 'rgba(42,26,16,.01)'; x.fillRect(0, 0, st.board.w * S, st.board.h * S);
  x.shadowColor = 'transparent';
  paintLevel(x, st, S, THEMES[0], 1, 0.6);
  x.restore();
  // 앞으로 튀어나온 솜뭉치 둘
  drawFluff(x, 7, 70, 322, 132, 1, { T: 0.6, seed: 1, happy: 1, look: [1, -1] });
  drawFluff(x, 3, 576, 86, 112, 1, { T: 0.75, seed: 2, happy: 1, look: [-1, 1] });
  document.title = 'ready';
}
void draw();
