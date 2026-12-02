/**
 * 시아대전 화면 (1단계: 자리만). 화면 · 로비 연결은 2단계에서 만든다.
 * 지금은 규칙 엔진이 브라우저에서 돌아가는지만 보여 준다: AI 끼리 자동 전투로 한 판을 끝까지 돌려 결과를 적는다.
 */
import { MapAi, Solo, mixSeed, type SoloAct } from './rules.ts';

const out = document.getElementById('out')!;
const seed = 12345;
const g = new Solo({ seed, difficulty: 'normal', side: 0 });
const me = new MapAi(0, 'normal', mixSeed(seed, 9));
while (!g.over) {
  const p = g.waiting!;
  let a: SoloAct;
  if (p.k === 'orders') {
    const o = me.nextOrder(g.s);
    a = o.t === 'move' ? ['m', o.army, o.to] : o.t === 'merge' ? ['g', o.a, o.b] : o.t === 'split' ? ['s', o.army, o.f.inf, o.f.cav, o.f.art] : ['e'];
  } else if (p.k === 'battle') a = ['b', 0];
  else if (p.k === 'raid') a = ['r', 0];
  else a = [p.k === 'fort' ? 'f' : 't', ''];
  g.act(a);
}
const r = g.result()!;
out.textContent = `AI 끼리 한 판: ${r.playerWon ? '청군' : r.winner === 1 ? '홍군' : '무승부'} · ${r.turns}턴 · 지역 ${r.regions.join(' : ')}`;
