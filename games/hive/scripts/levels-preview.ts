// 판 미리 보기 (npm run dev 뒤 http://localhost:5317/games/hive/scripts/levels.html). 주인이 판을 훑어보고 이상한 판을 고르는 곳.
import { ALLY, HIVE_LEVELS, LEVELS, OFF, ROCK, TOTEM, WISP, isFoe, parseLevel, parseMoves, step, type HiveState, type LevelDef } from '../src/rules.ts';
import { solveAny } from '../src/bot.ts';
import { center, layoutOf } from '../src/ui/geom.ts';
import { hexPath } from '../src/ui/art.ts';

const R = 11;
const C = { board: '#5b4a3a', empty: '#fff4d6', ally: '#ffb3c8', foe: '#8ed8cb', rock: '#8f8577', line: '#2a1a10' };

function draw(cv: HTMLCanvasElement, st: HiveState) {
  const L = layoutOf(st.geo.w, st.geo.h, R);
  const dpr = devicePixelRatio || 1;
  cv.width = L.W * dpr; cv.height = L.H * dpr; cv.style.width = `${L.W}px`; cv.style.height = `${L.H}px`;
  const x = cv.getContext('2d')!;
  x.setTransform(dpr, 0, 0, dpr, 0, 0);
  x.fillStyle = C.board; x.fillRect(0, 0, L.W, L.H);
  st.cells.forEach((c, i) => {
    if (c === OFF) return;
    const [cx, cy] = center(L, i);
    hexPath(x, cx, cy, R * 0.94);
    x.fillStyle = c === ROCK ? C.rock : c === ALLY ? C.ally : isFoe(c) ? C.foe : C.empty; x.fill();
    x.strokeStyle = C.line; x.lineWidth = 1; x.stroke();
    const t = c === ALLY ? '🐾' : c === TOTEM ? '🗿' : c === WISP ? '🔥' : isFoe(c) ? '👹' : c === ROCK ? '🪨' : '';
    if (t) { x.font = `${R}px sans-serif`; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText(t, cx, cy + 1); }
  });
}

function card(lv: LevelDef): HTMLElement {
  const el = document.createElement('div');
  el.className = 'card';
  const st0 = parseLevel(lv.rows, lv.maxTurns);
  const a = st0.cells.filter(c => c === ALLY).length, f = st0.cells.filter(isFoe).length;
  el.innerHTML = `<b>${lv.n}판</b> <small>친구 ${a} · 요괴 ${f} · 최소 ${lv.minTurns}턴 / 최대 ${lv.maxTurns}턴 · 점수 ${lv.score} · ${st0.geo.w}×${st0.geo.h}</small>`;
  const cv = document.createElement('canvas');
  el.appendChild(cv);
  const info = document.createElement('small');
  el.appendChild(info);
  draw(cv, st0);
  let timer = 0;
  el.addEventListener('click', () => {
    if (timer) { clearInterval(timer); timer = 0; el.classList.remove('play'); draw(cv, st0); info.textContent = ''; return; }
    const sol = solveAny(st0);
    const moves = sol ? parseMoves(sol.path) : null;
    if (!moves) { info.textContent = '못 풀었어요'; return; }
    el.classList.add('play');
    let st = st0, k = 0;
    timer = window.setInterval(() => {
      if (k >= moves.length) { clearInterval(timer); timer = 0; info.textContent = `깼어요 (${st.turn}턴)`; setTimeout(() => el.classList.remove('play'), 600); return; }
      st = step(st, moves[k++])!.state;
      draw(cv, st);
      info.textContent = `${st.turn}턴`;
    }, 500);
  });
  return el;
}

const list = document.getElementById('list')!;
document.getElementById('sum')!.textContent = `모두 ${LEVELS.length}판 · ${Math.ceil(LEVELS.length / 10)}장 · 판 목록 판본 ${HIVE_LEVELS}`;
for (let ch = 1; ch <= Math.ceil(LEVELS.length / 10); ch++) {
  const h = document.createElement('h2');
  const lv = LEVELS.slice((ch - 1) * 10, ch * 10);
  h.textContent = `${ch}장 · 최소 ${Math.min(...lv.map(l => l.minTurns))}~${Math.max(...lv.map(l => l.minTurns))}턴`;
  list.appendChild(h);
  const g = document.createElement('div');
  g.className = 'grid';
  for (const l of lv) g.appendChild(card(l));
  list.appendChild(g);
}
