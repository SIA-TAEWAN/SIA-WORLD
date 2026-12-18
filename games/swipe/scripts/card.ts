// 로비 카드 그림 만들기 (shared/images/card-swipe.png, 640×400).
// npm run dev 뒤 http://localhost:5304/games/swipe/scripts/card.html 을 열고 캔버스를 PNG 로 저장한다 (Playwright 로 찍음).
// 저장한 뒤 저장소 맨 위에서 python scripts/make-webp.py shared/images/card-swipe.png — 로비는 같은 이름 .webp 를 받는다 (scripts/check-webp.mjs 가 확인).
// 지금 게임 화면 모습 (2026-12-18): 정령 들판 바탕 그림(art/bg.webp) + 크림 판 안의 밤하늘 판 그림(art/board.webp) + 받은 타일 그림, 위에 '1 + 2'.
import * as SPR from '../../pang/src/game/spirits.js';
import bgUrl from '../src/art/bg.webp';
import { boardArt, loadArt } from '../src/ui/art.ts';
import { COLOR, css, FONT, PANG } from '../../../shared/theme.js';
import { rr, tile } from '../src/ui/tiles.ts';

async function draw() {
  // 글꼴 CSS 가 늦게 오면 Jua 숫자 글자가 준비될 때까지 (3초까지) 기다린다
  for (let i = 0; i < 30; i++) {
    try { if ((await document.fonts.load(`40px ${FONT}`, '0123456789+')).length) break; } catch { /* 글꼴 없이 */ }
    await new Promise(r => setTimeout(r, 100));
  }
  const W = 640, H = 400;
  const cv = document.getElementById('card') as HTMLCanvasElement;
  cv.width = W; cv.height = H;
  const x = cv.getContext('2d')!;

  await loadArt('basic', 8000);
  // 바탕: 정령 들판 그림의 아래쪽(나무 · 버섯 · 꽃)이 보이게 가로로 맞춰 자른다
  const bg = new Image();
  await new Promise<void>(r => { bg.onload = () => r(); bg.onerror = () => r(); bg.src = bgUrl; });
  if (bg.naturalWidth) { const sh = bg.naturalWidth * H / W; x.drawImage(bg, 0, bg.naturalHeight - sh - 40, bg.naturalWidth, sh, 0, 0, W, H); }
  else { x.fillStyle = css(COLOR.skyMid); x.fillRect(0, 0, W, H); }

  // 판 (조금 기울임)
  const N = 4, S = 66, B = N * S, pad = 12;
  x.save();
  x.translate(W / 2 - 20, H / 2 + 16);
  x.rotate(-0.05);
  x.fillStyle = 'rgba(0,0,0,0.25)'; rr(x, -B / 2 - pad + 4, -B / 2 - pad + 10, B + pad * 2, B + pad * 2, 26); x.fill();
  x.fillStyle = css(COLOR.panel); x.strokeStyle = css(COLOR.outline); x.lineWidth = 5;
  rr(x, -B / 2 - pad, -B / 2 - pad, B + pad * 2, B + pad * 2, 26); x.fill(); x.stroke();
  x.fillStyle = css(PANG.board); rr(x, -B / 2, -B / 2, B, B, 14); x.fill();
  const floor = boardArt();
  if (floor) { x.save(); rr(x, -B / 2, -B / 2, B, B, 14); x.clip(); x.drawImage(floor, -B / 2, -B / 2, B, B); x.restore(); }
  for (let r = 0; r < N; r++) for (let c = 0; c < N; c++) {
    x.fillStyle = floor ? ((r + c) % 2 ? 'rgba(255,255,255,0.09)' : 'rgba(255,255,255,0.13)') : css((r + c) % 2 ? PANG.cell : PANG.cellAlt);
    rr(x, -B / 2 + c * S + 3, -B / 2 + r * S + 3, S - 6, S - 6, 10); x.fill();
    if (floor) { x.strokeStyle = 'rgba(255,255,255,0.16)'; x.lineWidth = 1.5; x.stroke(); }
  }
  const BOARD = [
    [96, 48, 12, 3],
    [24, 12, 6, 2],
    [6, 3, 0, 1],
    [3, 0, 2, 0],
  ];
  BOARD.forEach((row, r) => row.forEach((v, c) => { if (v) x.drawImage(tile(v, S - 6, 2), -B / 2 + c * S + 3, -B / 2 + r * S + 3, S - 6, S - 6); }));
  // 합쳐지는 12 반짝임
  x.save(); x.globalCompositeOperation = 'lighter';
  const g = x.createRadialGradient(-B / 2 + 1.5 * S, -B / 2 + 1.5 * S, 0, -B / 2 + 1.5 * S, -B / 2 + 1.5 * S, S);
  g.addColorStop(0, 'rgba(255,240,160,0.5)'); g.addColorStop(1, 'rgba(255,240,160,0)');
  x.fillStyle = g; x.fillRect(-B / 2 + 0.5 * S, -B / 2 + 0.5 * S, S * 2, S * 2); x.restore();
  x.restore();

  // 1 + 2 = 3 (오른쪽 위)
  x.save();
  x.translate(450, 40); x.rotate(0.08);
  const P = 52;
  x.shadowColor = 'rgba(0,0,0,0.35)'; x.shadowBlur = 10; x.shadowOffsetY = 5;
  x.drawImage(tile(1, P, 2), 0, 0, P, P);
  x.drawImage(tile(2, P, 2), P + 20, 0, P, P);
  x.shadowColor = 'transparent';
  x.font = `30px ${FONT}`; x.textAlign = 'center'; x.textBaseline = 'middle'; x.lineJoin = 'round';
  x.lineWidth = 6; x.strokeStyle = css(COLOR.outline); x.fillStyle = css(COLOR.white);
  x.strokeText('+', P + 10, P / 2); x.fillText('+', P + 10, P / 2);
  x.restore();
  // 정령 (양옆)
  for (const [k, X, Y, s] of [['water', 90, 300, 1.5], ['fire', 560, 300, 1.5], ['light', 100, 100, 1.1]] as const) {
    x.save(); x.translate(X, Y); x.scale(s, s); SPR.draw(x, k, 0.6, null, [2, 0]); x.restore();
  }
  document.title = 'ready';
}
void draw();
