import {
  BattleAi, LogWriter, MapAi, Solo, actionBot, createAction, createBattle, defenseBot, mixSeed, stepAction, stepBattle,
  type SoloAct, type SoloSetup,
} from '../src/rules.ts';

/**
 * 사람 자리를 AI 가 대신하는 한 판.
 * battles: 'auto' = 자동 전투, 'play' = 어려움 전투 AI 의 입력을 사람 입력처럼 기록, 'mix' = 번갈아
 * actions: true = 액션 봇으로 요새 공격 · 열차 습격 (습격도 한다) · 막기 봇으로 요새 · 열차 지키기, false = 습격 안 함 · 요새 · 막기는 빈 기록(실패)
 */
export function autoplay(setup: SoloSetup, opts: { battles: 'auto' | 'play' | 'mix'; actions: boolean }) {
  const g = new Solo(setup);
  const me = new MapAi(setup.side, setup.difficulty, mixSeed(setup.seed, 9));
  let n = 0;
  while (!g.over) {
    const p = g.waiting!;
    let a: SoloAct;
    if (p.k === 'orders') {
      const o = me.nextOrder(g.s);
      a = o.t === 'move' ? ['m', o.army, o.to] : o.t === 'merge' ? ['g', o.a, o.b] : o.t === 'split' ? ['s', o.army, o.f.inf, o.f.cav, o.f.art] : ['e'];
    } else if (p.k === 'battle') {
      const play = opts.battles === 'play' || (opts.battles === 'mix' && n++ % 2 === 0);
      if (!play) a = ['b', 0];
      else {
        const cfg = g.battleConfig();
        const b = createBattle(cfg);
        const enemy = g.battleAi();
        const mine = new BattleAi(0, 'hard', mixSeed(cfg.seed, 77));
        const w = new LogWriter();
        while (!b.result) {
          const bits = mine.next(b);
          w.push(bits);
          stepBattle(b, bits, enemy.next(b));
        }
        a = ['b', 1, w.toString()];
      }
    } else if (p.k === 'raid') a = ['r', opts.actions ? 1 : 0];
    else {
      const w = new LogWriter();
      const def = g.defending;
      if (opts.actions) {
        const act = createAction(g.actionConfig());
        while (!act.result) {
          const bits = def ? defenseBot(act) : actionBot(act);
          w.push(bits);
          stepAction(act, bits);
        }
      }
      a = def ? ['d', w.toString()] : [p.k === 'fort' ? 'f' : 't', w.toString()];
    }
    g.act(a);
  }
  return { game: g, acts: g.acts, result: g.result()! };
}

export const why = (f: () => unknown): string | null => {
  try {
    f();
    return null;
  } catch (e) {
    return (e as Error).message;
  }
};
