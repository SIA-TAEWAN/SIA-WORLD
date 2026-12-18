// 로비 카드 그림 만들기 (shared/images/card-wall.png, 640×400) — 지금 게임 화면 모습 (2026-12-18).
// npm run dev 뒤 http://localhost:5313/games/wall/scripts/card.html 을 열고 #card 를 PNG 로 찍는다 (Playwright, 배율 1, 제목이 ready 가 되면).
// 저장한 뒤 저장소 맨 위에서 python scripts/make-webp.py shared/images/card-wall.png.
// 한옥 마당 바탕(art/bg.webp) + 게임과 같은 판(boardSvg: 나무 판 · 벽 · 받침 · 십이지 얼굴, 땅이 칠해진 중반 모습) + 양옆 큰 말.
import '../src/style.css';
import bgUrl from '../src/art/bg.webp';
import { art, loadArt } from '../src/ui/art';
import { boardSvg } from '../src/ui/board';
import { faceHref } from '../src/ui/faces';
import type { State } from '../../../supabase/functions/_shared/wall/rules.ts';

async function draw() {
  await loadArt(8000);
  try { await document.fonts.load('40px Jua', '12'); } catch { /* 글꼴 없이 */ }
  const walls = Array<number>(84).fill(0);
  for (const e of [2, 8, 14, 20, 63, 64, 65, 10]) walls[e] = 1;       // 내 벽 (파랑): 왼쪽 위 3×4 땅
  for (const e of [27, 33, 39, 67, 68, 69, 54, 78]) walls[e] = 2;     // 상대 벽 (분홍): 오른쪽 아래 3×3 땅
  const s = { walls, pieces: [[8, 15], [32, 40]], phase: 'play', last: null } as unknown as State;
  const card = document.getElementById('card')!;
  const big = (side: 'A' | 'B', face: 'rat' | 'tiger', css: string) => `<div style="position:absolute;width:150px;height:150px;${css}">
    <img src="${art(`base${side}`) ?? ''}" style="position:absolute;left:0;top:44px;width:150px;height:122px"/>
    <div style="position:absolute;left:23px;top:0;width:104px;height:104px;border-radius:50%;background:var(--panel);border:6px solid var(--outline);box-sizing:border-box;overflow:hidden">
      <img src="${faceHref(face) ?? ''}" style="width:100%;height:100%;object-fit:cover"/></div></div>`;
  card.innerHTML = `<img src="${bgUrl}" style="position:absolute;left:0;top:-330px;width:640px"/>
    <div style="position:absolute;left:149px;top:22px;width:342px;transform:rotate(-3deg);filter:drop-shadow(0 8px 0 rgba(42,26,16,.25))">${boardSvg(s, 0, { faces: ['rat', 'tiger'] })}</div>
    ${big('A', 'rat', 'left:6px;top:214px;transform:rotate(-6deg)')}${big('B', 'tiger', 'right:6px;top:214px;transform:rotate(6deg)')}`;
  await Promise.all([...card.querySelectorAll('img, image')].map((i) => (i as HTMLImageElement).decode?.().catch(() => {})));
  await new Promise((r) => setTimeout(r, 600));
  document.title = 'ready';
}
void draw();
