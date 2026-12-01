// 판 미리 보기 (npm run dev 뒤 http://localhost:5305/games/box/scripts/levels.html). 주인이 판을 훑어보고 이상한 판을 고르는 곳.
import { BOX_LEVELS, FLOOR, LEVELS, WALL, parseLevel, step, type BoxState, type Dir, type LevelDef } from '../src/rules.ts';
import { autoPath } from '../src/bot.ts';

const CELL = 18;
const C = {
  wall: '#8a6a4a', wallTop: '#b08a62', floor: '#fff8e8', floorAlt: '#f6ecd6', goal: '#ffd34d',
  box: '#e08a4f', boxEdge: '#9a6a3a', boxDone: '#4cb86a', player: '#3d8bff', ink: '#2a1a10',
};

function draw(cv: HTMLCanvasElement, st: BoxState) {
  const { board } = st;
  const dpr = devicePixelRatio || 1;
  cv.width = board.w * CELL * dpr; cv.height = board.h * CELL * dpr;
  cv.style.width = `${board.w * CELL}px`; cv.style.height = `${board.h * CELL}px`;
  const x = cv.getContext('2d')!;
  x.setTransform(dpr, 0, 0, dpr, 0, 0);
  x.clearRect(0, 0, board.w * CELL, board.h * CELL);
  const boxes = new Set(st.boxes);
  for (let r = 0; r < board.h; r++) for (let c = 0; c < board.w; c++) {
    const i = r * board.w + c, px = c * CELL, py = r * CELL;
    if (board.cell[i] === WALL) {
      x.fillStyle = C.wall; x.fillRect(px, py, CELL, CELL);
      x.fillStyle = C.wallTop; x.fillRect(px + 1, py + 1, CELL - 2, CELL / 2 - 1);
      continue;
    }
    if (board.cell[i] !== FLOOR) continue;
    x.fillStyle = (r + c) % 2 ? C.floorAlt : C.floor; x.fillRect(px, py, CELL, CELL);
    if (board.goal[i]) {
      x.strokeStyle = C.goal; x.lineWidth = 3;
      x.beginPath(); x.arc(px + CELL / 2, py + CELL / 2, CELL * 0.28, 0, Math.PI * 2); x.stroke();
    }
    if (boxes.has(i)) {
      x.fillStyle = board.goal[i] ? C.boxDone : C.box; x.strokeStyle = C.ink; x.lineWidth = 1.5;
      x.fillRect(px + 2, py + 2, CELL - 4, CELL - 4); x.strokeRect(px + 2, py + 2, CELL - 4, CELL - 4);
      x.strokeStyle = board.goal[i] ? C.ink : C.boxEdge;
      x.beginPath(); x.moveTo(px + 3, py + 3); x.lineTo(px + CELL - 3, py + CELL - 3); x.moveTo(px + CELL - 3, py + 3); x.lineTo(px + 3, py + CELL - 3); x.stroke();
    }
    if (i === st.player) {
      x.fillStyle = C.player; x.strokeStyle = C.ink; x.lineWidth = 1.5;
      x.beginPath(); x.arc(px + CELL / 2, py + CELL / 2, CELL * 0.34, 0, Math.PI * 2); x.fill(); x.stroke();
      x.fillStyle = C.ink;
      x.fillRect(px + CELL / 2 - 3, py + CELL / 2 - 2, 2, 3); x.fillRect(px + CELL / 2 + 1, py + CELL / 2 - 2, 2, 3);
    }
  }
}

function card(lv: LevelDef): HTMLElement {
  const el = document.createElement('div');
  el.className = 'card';
  const st0 = parseLevel(lv.rows);
  el.innerHTML = `<b>${lv.n}판</b> <small>상자 ${lv.boxes} · 최소 밀기 ${lv.minPushes} · 최소 걸음 ${lv.minSteps} · 점수 ${lv.score} · ${st0.board.w}×${st0.board.h}</small>`;
  const cv = document.createElement('canvas');
  el.appendChild(cv);
  const info = document.createElement('small');
  el.appendChild(info);
  draw(cv, st0);
  let timer = 0;
  el.addEventListener('click', () => {
    if (timer) { clearInterval(timer); timer = 0; el.classList.remove('play'); draw(cv, st0); info.textContent = ''; return; }
    const path = autoPath(st0);
    if (!path) { info.textContent = '못 풀었어요'; return; }
    el.classList.add('play');
    let st = st0, k = 0;
    timer = window.setInterval(() => {
      if (k >= path.length) { clearInterval(timer); timer = 0; info.textContent = `다 넣었어요 (걸음 ${st.steps} · 밀기 ${st.pushes})`; setTimeout(() => el.classList.remove('play'), 600); return; }
      st = step(st, path[k++] as Dir).state;
      draw(cv, st);
      info.textContent = `걸음 ${st.steps} · 밀기 ${st.pushes}`;
    }, 140);
  });
  return el;
}

const list = document.getElementById('list')!;
document.getElementById('sum')!.textContent = `모두 ${LEVELS.length}판 · ${Math.ceil(LEVELS.length / 10)}장 · 판 목록 판본 ${BOX_LEVELS}`;
for (let ch = 1; ch <= Math.ceil(LEVELS.length / 10); ch++) {
  const h = document.createElement('h2');
  const lv = LEVELS.slice((ch - 1) * 10, ch * 10);
  h.textContent = `${ch}장 · 상자 ${Math.min(...lv.map(l => l.boxes))}~${Math.max(...lv.map(l => l.boxes))}개 · 최소 밀기 ${Math.min(...lv.map(l => l.minPushes))}~${Math.max(...lv.map(l => l.minPushes))}`;
  list.appendChild(h);
  const g = document.createElement('div');
  g.className = 'grid';
  for (const l of lv) g.appendChild(card(l));
  list.appendChild(g);
}
