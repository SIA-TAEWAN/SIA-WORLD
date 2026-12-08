// 로비 카드 그림 만들기 (shared/images/card-traffic.png, 640×400).
// npm run dev 뒤 http://localhost:5306/games/traffic/scripts/card.html 을 열고 캔버스를 PNG 로 저장한다 (Playwright 로 찍음, 제목이 'ready' 가 되면).
// 저장한 뒤 저장소 맨 위에서 python scripts/make-webp.py shared/images/card-traffic.png — 로비는 같은 이름 .webp 를 받는다 (scripts/check-webp.mjs 가 확인).
// 시아상자 카드처럼: 마을 마당 흙길 위 크림 판 안에 꽉 막힌 친구 줄들, 그 사이로 호랑이 줄이 오른쪽 길로 걸어 나가는 모습 (열두길 대원 시트).
import { COLOR, css } from '../../../shared/theme.js';
import { parseLevel } from '../src/rules.ts';
import { drawFriend, preloadFriends, sheetOf } from '../src/ui/art.ts';
import { geoOf, paintStatic, pushPiece, type Sprite } from '../src/ui/board.ts';
import { FLOORS, floorImage } from '../src/ui/floors.ts';
import { preloadThemeArt, rr, THEMES, useTheme, villageUrl } from '../src/ui/themes.ts';

const W = 640, H = 400;
const cv = document.getElementById('card') as HTMLCanvasElement;
cv.width = W; cv.height = H;
const x = cv.getContext('2d')!;

useTheme('basic');
preloadThemeArt();
const th = THEMES[0];
// 막힌 판 (호랑이 줄은 2줄에서 오른쪽으로 나가는 중이라 판에 없다)
const st = parseLevel('00d2 10r2 30l2 11u2 21r2 02d2 13l2 33r2 41#', 5, 4);
const IDS = ['rabbit', 'dog', 'rooster', 'monkey', 'sheep', 'rat', 'pig', 'horse'];
preloadFriends([...IDS, 'tiger']);
const fl = FLOORS[24]; // 마을 잔디
floorImage(fl);

const load = (u: string | null) => new Promise<void>(res => { if (!u) return res(); const im = new Image(); im.onload = im.onerror = () => res(); im.src = u; });
await Promise.all(['tile-yard', 'n-rocks', 'n-tree', 'n-pine', 'n-flowers', 'n-bush'].map(n => load(villageUrl(n))));
for (let i = 0; i < 60 && ([...IDS, 'tiger'].some(id => !sheetOf(id)?.ok) || !floorImage(fl)); i++) await new Promise(r => setTimeout(r, 100));

// 바탕: 마을 마당 흙길 + 네 모서리 장식
th.road(x, W, H, 70, 56);
th.deco(x, W, H, 96);

// 판 (조금 기울임)
const b = st.board, g = geoOf(b, 62), pad = 10;
x.save();
x.translate(258, H / 2 + 6);
x.rotate(-0.035);
x.fillStyle = 'rgba(0,0,0,0.25)'; rr(x, -g.W / 2 - pad + 4, -g.H / 2 - pad + 10, g.W + pad * 2, g.H + pad * 2, 26); x.fill();
x.fillStyle = css(COLOR.panel); x.strokeStyle = css(COLOR.outline); x.lineWidth = 5;
rr(x, -g.W / 2 - pad, -g.H / 2 - pad, g.W + pad * 2, g.H + pad * 2, 26); x.fill(); x.stroke();
x.translate(-g.W / 2, -g.H / 2);
x.save(); rr(x, 0, 0, g.W, g.H, 18); x.clip();
paintStatic(x, b, g, th, fl);
x.restore();
const out: Sprite[] = [];
b.pieces.forEach((p, i) => pushPiece(out, x, b, g, p, IDS[i], {}, 0.6 + i, fl.shadow));
out.sort((a, c) => a.y - c.y);
for (const s of out) s.draw();
x.restore();

// 호랑이 줄: 판 오른쪽 길로 걸어 나간다 (걷기 A · B) + 먼지
const fy = 262;
const tigers: [number, number, 'walkA' | 'walkB'][] = [[438, 78, 'walkB'], [506, 80, 'walkA'], [590, 104, 'walkB']];
x.fillStyle = 'rgba(236,226,206,.85)';
for (const [dx, dy, r] of [[404, 4, 16], [386, -8, 11], [374, 8, 8]]) { x.beginPath(); x.arc(dx, fy - 10 + dy, r, 0, Math.PI * 2); x.fill(); }
for (const [X, s, f] of tigers) drawFriend(x, 'tiger', X, fy, s, { face: 'r', frame: f }, 0.3);
document.title = 'ready';
