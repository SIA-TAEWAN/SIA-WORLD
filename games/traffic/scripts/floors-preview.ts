// 바닥 미리 보기 (npm run dev 뒤 http://localhost:5306/games/traffic/scripts/floors.html, PRD 12-1).
// 바닥 40가지를 번호와 함께, 친구 줄 · 바위 · 길(기본 테마 '마을 마당')을 세워 한눈에 본다. ?theme=neon 처럼 테마를 바꿔 볼 수 있다.
import { parseLevel } from '../src/rules.ts';
import { preloadFriends } from '../src/ui/art.ts';
import { geoOf, paintStatic, pushPiece, type Sprite } from '../src/ui/board.ts';
import { FLOOR_ORDER, FLOORS, type Floor } from '../src/ui/floors.ts';
import { themeOf, useTheme } from '../src/ui/themes.ts';

const theme = themeOf(new URLSearchParams(location.search).get('theme'));
useTheme(theme.id);
const MINI = parseLevel('00r2 01d3 12l2 31u3 20#', 4, 4);
const IDS = ['rabbit', 'tiger', 'rooster', 'dragon'];
preloadFriends(IDS);

function card(fl: Floor): HTMLElement {
  const el = document.createElement('div');
  el.className = 'card';
  const where = FLOOR_ORDER.map((id, i) => (id === fl.id ? i + 1 : 0)).filter(Boolean);
  el.innerHTML = `<b>${fl.id}. ${fl.name}</b><small>${fl.file}${fl.pixel ? ' (칸 1번, 16px 도트)' : ` · 한 장 ${fl.tile}칸`}</small>
    <small>그림자 ${fl.shadow} · 번갈이 ${fl.checker} · 테두리 ${fl.grid} · 판 ${where.join(', ')}, …</small>`;
  const cv = document.createElement('canvas');
  el.appendChild(cv);
  const b = MINI.board, g = geoOf(b, 44), dpr = devicePixelRatio || 1;
  cv.width = g.W * dpr; cv.height = g.H * dpr; cv.style.width = g.W + 'px'; cv.style.height = g.H + 'px';
  const draw = () => {
    const x = cv.getContext('2d')!;
    x.setTransform(dpr, 0, 0, dpr, 0, 0);
    x.clearRect(0, 0, g.W, g.H);
    paintStatic(x, b, g, theme, fl, draw);
    const out: Sprite[] = [];
    b.pieces.forEach((p, i) => pushPiece(out, x, b, g, p, IDS[i], {}, 0.4, fl.shadow));
    out.sort((a, c) => a.y - c.y);
    for (const s of out) s.draw();
  };
  draw();
  // 캐릭터 · 마을 그림이 늦게 오면 몇 번 다시 그린다
  for (const t of [400, 1200, 3000]) setTimeout(draw, t);
  return el;
}

const list = document.getElementById('list')!;
document.getElementById('sum')!.textContent = `바닥 ${FLOORS.length}가지 · 테마 ${theme.name}`;
const grid = document.createElement('div');
grid.className = 'grid';
for (const fl of FLOORS) grid.appendChild(card(fl));
list.appendChild(grid);
