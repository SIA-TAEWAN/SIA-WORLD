// 로비 카드 그림 만들기 (shared/images/card-walk.png, 640×400).
// npm run dev 뒤 http://localhost:5307/games/walk/scripts/card.html 을 열고 캔버스를 PNG 로 저장한다 (Playwright 로 찍음, 제목이 'ready' 가 되면) → PIL 256색으로 줄임.
// 게임 화면 그대로: 봇 기록으로 2-1 논밭을 돌려 뛰어오른 순간을 놀이 화면 그리기(Scene)로 그린다. ?n=판 &t=틱 &hero=캐릭터 &dx=카메라 밀기 &s=배율 &bot=카드 아래 끝의 세계 y
import { createRun, decodeLog, step, CAMERA_LEAD, STAGES } from '../src/rules.ts';
import { Scene } from '../src/ui/scene.ts';
import { heroUrl, img, onArt, bgUrl, propUrl } from '../src/assets.ts';
import { lookOf } from '../src/ui/regions.ts';
import bots from '../tests/fixtures/bot.json';

const q = new URLSearchParams(location.search);
const n = Number(q.get('n') ?? 4), T = Number(q.get('t') ?? 600), hero = q.get('hero') ?? 'rat', dx = Number(q.get('dx') ?? -115);
const S = Number(q.get('s') ?? 1.3), BOT = Number(q.get('bot') ?? 490);
const W = 640, H = 400;
const cv = document.getElementById('card') as HTMLCanvasElement;
cv.width = W; cv.height = H;
const x = cv.getContext('2d')!;

const run = createRun(STAGES[n - 1]);
const segs = decodeLog((bots as { n: number; log: string }[]).find(b => b.n === n)!.log, 1e6);
let t = 0;
outer: for (const [bits, k] of segs) for (let i = 0; i < k; i++) { if (t++ >= T) break outer; step(run, bits, null); }
const sc = new Scene(run, hero);

const look = lookOf(run.world.region);
const urls = [heroUrl(hero), bgUrl(look.bg), propUrl('bell'), propUrl('clock'), propUrl('log'), propUrl('goalFlag')];
await new Promise<void>(res => {
  const ok = () => urls.every(u => !u || img(u));
  if (ok()) return res();
  const off = onArt(() => { if (ok()) { off(); res(); } });
  setTimeout(res, 4000);
});
await new Promise(r => setTimeout(r, 300));
// 카드는 960×540 보다 덜 넓다 → 한가운데 보이게 카메라를 살짝 민다
sc.cam = run.s.x / 256 - CAMERA_LEAD + dx;
const s = S;
sc.draw(x, { s, offX: (W - 960 * s) / 2, offY: H - BOT * s, cssW: W, cssH: H, dpr: 1 });
document.title = 'ready';
