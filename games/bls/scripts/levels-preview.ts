// 판 미리 보기 (npm run dev 뒤 http://localhost:5318/games/bls/scripts/levels.html). 주인이 판을 훑어보고 이상한 판을 고르는 곳.
import { applyMove, BLS_LEVELS, LEVELS, parseLevel, type BlsState, type LevelDef } from '../src/rules.ts';
import { autoMoves } from '../src/bot.ts';
import { margins, paintLevel } from '../src/ui/art.ts';
import { THEMES } from '../src/ui/themes.ts';

const CELL = 26;
function draw(cv: HTMLCanvasElement, st: BlsState) {
  const m = margins(st.board), dpr = devicePixelRatio || 1;
  const W = (st.board.w + m.l + m.r) * CELL, H = (st.board.h + m.t + m.b) * CELL;
  cv.width = W * dpr; cv.height = H * dpr; cv.style.width = `${W}px`; cv.style.height = `${H}px`;
  const x = cv.getContext('2d')!;
  x.setTransform(dpr, 0, 0, dpr, m.l * CELL * dpr, m.t * CELL * dpr);
  paintLevel(x, st, CELL, THEMES[0], dpr);
}
function card(lv: LevelDef): HTMLElement {
  const el = document.createElement('div');
  el.className = 'card';
  const st0 = parseLevel(lv);
  el.innerHTML = `<b>${lv.n}판</b> <small>구덩이 ${lv.pits.length} · 기준 움직임 ${lv.par} · 솜뭉치 ${st0.fluffs} · ${st0.board.w}×${st0.board.h}</small>`;
  const cv = document.createElement('canvas'), info = document.createElement('small');
  el.append(cv, info);
  draw(cv, st0);
  let timer = 0;
  el.addEventListener('click', () => {
    if (timer) { clearInterval(timer); timer = 0; el.classList.remove('play'); draw(cv, st0); info.textContent = ''; return; }
    const moves = autoMoves(st0);
    if (!moves) { info.textContent = '못 풀었어요'; return; }
    el.classList.add('play');
    let st = st0, k = 0;
    timer = window.setInterval(() => {
      if (k >= moves.length) { clearInterval(timer); timer = 0; el.classList.remove('play'); return; }
      st = applyMove(st, moves[k++])!;
      draw(cv, st);
      info.textContent = `움직임 ${k}`;
    }, 600);
  });
  return el;
}

const list = document.getElementById('list')!;
document.getElementById('sum')!.textContent = `모두 ${LEVELS.length}판 · ${Math.ceil(LEVELS.length / 10)}장 · 판 목록 판본 ${BLS_LEVELS}`;
for (let ch = 1; ch <= Math.ceil(LEVELS.length / 10); ch++) {
  const lv = LEVELS.slice((ch - 1) * 10, ch * 10), h = document.createElement('h2'), g = document.createElement('div');
  h.textContent = `${ch}장 · 기준 움직임 ${Math.min(...lv.map(l => l.par))}~${Math.max(...lv.map(l => l.par))}`;
  g.className = 'grid';
  g.append(...lv.map(card));
  list.append(h, g);
}
