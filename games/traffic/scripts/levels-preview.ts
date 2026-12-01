// 판 미리 보기 (npm run dev 뒤 http://localhost:5306/games/traffic/scripts/levels.html). 주인이 판을 훑어보고 이상한 판을 고르는 곳.
// 판 바닥은 게임과 같이 그 판의 바닥(src/ui/floors.ts)으로 깔고, 그 위는 코드로만 그린다: 조각 = 십이지 이모지 줄 (대장 칸은 크게 + 바라보는 쪽 화살표), 바위 = 회색 돌, 양쪽 캐릭터는 양 끝에 화살표.
import { LEVELS, TRAFFIC_LEVELS, friendOf, heads, parseLevel, tap, type LevelDef, type TrafficState } from '../src/rules.ts';
import { levelStats, nextTap } from '../src/bot.ts';
import { floorOf, paintFloor } from '../src/ui/floors.ts';

const CELL = 24;
const EMOJI: Record<string, string> = {
  rat: '🐭', ox: '🐮', tiger: '🐯', rabbit: '🐰', dragon: '🐲', snake: '🐍', horse: '🐴', sheep: '🐑', monkey: '🐵', rooster: '🐔', dog: '🐶', pig: '🐷',
};
const ARROW = { u: '▲', d: '▼', l: '◀', r: '▶' } as const;
const C = { rock: '#9a9a9a', rockEdge: '#5a5a5a', ink: '#2a1a10', piece: '#ffe9b8', both: '#d8f0ff' };

function draw(cv: HTMLCanvasElement, st: TrafficState, n: number) {
  const { w, h, pieces } = st.board;
  const dpr = devicePixelRatio || 1;
  cv.width = w * CELL * dpr; cv.height = h * CELL * dpr;
  cv.style.width = `${w * CELL}px`; cv.style.height = `${h * CELL}px`;
  const x = cv.getContext('2d')!;
  x.setTransform(dpr, 0, 0, dpr, 0, 0);
  // 그 판의 바닥 (그림이 늦게 오면 다시 그린다)
  paintFloor(x, floorOf(n), 0, 0, w, h, CELL, () => draw(cv, st, n));
  for (const i of st.board.rocks) {
    const px = (i % w) * CELL, py = Math.floor(i / w) * CELL;
    x.fillStyle = C.rock; x.strokeStyle = C.rockEdge; x.lineWidth = 1.5;
    x.beginPath(); x.ellipse(px + CELL / 2, py + CELL / 2 + 1, CELL * 0.4, CELL * 0.32, 0, 0, Math.PI * 2); x.fill(); x.stroke();
  }
  x.textAlign = 'center'; x.textBaseline = 'middle';
  pieces.forEach((p, i) => {
    if (st.gone[i]) return;
    const pw = p.axis === 'h' ? p.len : 1, ph = p.axis === 'v' ? p.len : 1;
    x.fillStyle = p.dir === 'both' ? C.both : C.piece; x.strokeStyle = C.ink; x.lineWidth = 1.5;
    x.beginPath(); x.roundRect(p.x * CELL + 2, p.y * CELL + 2, pw * CELL - 4, ph * CELL - 4, 6); x.fill(); x.stroke();
    const em = EMOJI[friendOf(n, i, p.len)] ?? '?';
    const hd = heads(p);
    for (const cell of p.cells) {
      const head = hd.find(q => q.cell === cell);
      const cx = (cell % w) * CELL + CELL / 2, cy = Math.floor(cell / w) * CELL + CELL / 2;
      x.font = `${head ? 17 : 12}px sans-serif`;
      x.fillText(em, cx, cy);
      if (head) {
        x.font = 'bold 9px sans-serif'; x.fillStyle = C.ink;
        const off = { u: [0, -9], d: [0, 9], l: [-9, 0], r: [9, 0] }[head.dir];
        x.fillText(ARROW[head.dir], cx + off[0], cy + off[1]);
      }
    }
  });
}

function card(lv: LevelDef): HTMLElement {
  const el = document.createElement('div');
  el.className = 'card';
  const st0 = parseLevel(lv.map, lv.w, lv.h);
  const s = levelStats(st0);
  el.innerHTML = `<b>${lv.n}판</b> <small>바닥 ${floorOf(lv.n).id} ${floorOf(lv.n).name} · ${lv.w}×${lv.h} · 조각 ${lv.pieces} · 바위 ${lv.rocks} · 깊이 ${lv.depth} · 점수 ${lv.score}` +
    (s ? ` · 처음 나감 ${s.startFree} · 빈칸 ${Math.round(s.emptyRatio * 100)}% · 함정 ${s.traps}` : ' · 못 풂') + '</small>';
  const cv = document.createElement('canvas');
  el.appendChild(cv);
  const info = document.createElement('small');
  el.appendChild(info);
  draw(cv, st0, lv.n);
  let timer = 0;
  el.addEventListener('click', () => {
    if (timer) { clearInterval(timer); timer = 0; el.classList.remove('play'); draw(cv, st0, lv.n); info.textContent = ''; return; }
    el.classList.add('play');
    let st = st0;
    timer = window.setInterval(() => {
      const t = nextTap(st);
      if (!t) { clearInterval(timer); timer = 0; info.textContent = st.solved ? `다 빼냈어요 (누른 수 ${st.taps})` : '막혔어요'; setTimeout(() => el.classList.remove('play'), 600); return; }
      st = tap(st, t.piece, t.dir).state;
      draw(cv, st, lv.n);
      info.textContent = `누른 수 ${st.taps} · 남은 친구 ${st.left}`;
    }, 260);
  });
  return el;
}

const list = document.getElementById('list')!;
document.getElementById('sum')!.textContent = `모두 ${LEVELS.length}판 · ${Math.ceil(LEVELS.length / 10)}장 · 판 목록 판본 ${TRAFFIC_LEVELS}`;
for (let ch = 1; ch <= Math.ceil(LEVELS.length / 10); ch++) {
  const h = document.createElement('h2');
  const lv = LEVELS.slice((ch - 1) * 10, ch * 10);
  const rng = (f: (l: LevelDef) => number) => `${Math.min(...lv.map(f))}~${Math.max(...lv.map(f))}`;
  h.textContent = `${ch}장 · ${lv[0].w}×${lv[0].h} · 조각 ${rng(l => l.pieces)} · 바위 ${rng(l => l.rocks)} · 깊이 ${rng(l => l.depth)}`;
  list.appendChild(h);
  const grid = document.createElement('div');
  grid.className = 'grid';
  for (const l of lv) grid.appendChild(card(l));
  list.appendChild(grid);
}
