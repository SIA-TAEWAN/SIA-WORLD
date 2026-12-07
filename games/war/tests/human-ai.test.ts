import { describe, expect, it } from 'vitest';
import {
  BACK, BattleAi, LogWriter, MapAi, PERSONAS, Solo, WAR_RULES, WAR_RULES_OK, actionBot, aiGenOf, createAction, createBattle, createMap, defenseBot,
  mixSeed, orderAct, personaOf, stepAction, stepBattle, verifySolo, type Difficulty, type Side, type SoloAct, type SoloSetup,
} from '../src/rules.ts';

/** 문자열 지문 (FNV-1a) */
const fnv = (str: string) => {
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h;
};

/** 사람 자리: 예전(판본 1) 보통 지도 AI · 전투는 번갈아 어려움 AI 입력 / 자동 전투 · 액션 봇 · 막기 봇 */
function play(setup: SoloSetup) {
  const g = new Solo(setup);
  const me = new MapAi(setup.side, 'normal', mixSeed(setup.seed, 9), { gen: 1 });
  let k = 0;
  while (!g.over) {
    const p = g.waiting!;
    let a: SoloAct;
    if (p.k === 'orders') a = orderAct(me.nextOrder(g.s));
    else if (p.k === 'battle') {
      if (k++ % 2) a = ['b', 0];
      else {
        const b = createBattle(g.battleConfig());
        const mine = new BattleAi(0, 'hard', mixSeed(setup.seed, 77), { gen: 1 });
        const foe = g.battleAi();
        const w = new LogWriter();
        while (!b.result) {
          const bits = mine.next(b);
          w.push(bits);
          stepBattle(b, bits, foe.next(b));
        }
        a = ['b', 1, w.toString()];
      }
    } else if (p.k === 'raid') a = ['r', 1];
    else {
      const x = createAction(g.actionConfig());
      const w = new LogWriter();
      const def = g.defending;
      while (!x.result) {
        const bits = def ? defenseBot(x) : actionBot(x);
        w.push(bits);
        stepAction(x, bits);
      }
      a = def ? ['d', w.toString()] : [p.k === 'fort' ? 'f' : 't', w.toString()];
    }
    g.act(a);
  }
  return g;
}

describe('사람 같은 AI (규칙 7, AI 판본 2)', () => {
  it('규칙 판본 ↔ AI 판본: 7 = 사람처럼, 6 은 아직 받아 준다', () => {
    expect(WAR_RULES).toBe(7);
    expect(WAR_RULES_OK).toEqual([6, 7]);
    expect(aiGenOf(6)).toBe(1);
    expect(aiGenOf(7)).toBe(2);
    expect(new Solo({ seed: 1, difficulty: 'normal', side: 0 }).ai.gen).toBe(2);
    expect(new Solo({ seed: 1, difficulty: 'normal', side: 0, rules: 6 }).ai.gen).toBe(1);
    expect(() => new Solo({ seed: 1, difficulty: 'normal', side: 0, rules: 5 })).toThrow('old rules');
  });

  it('규칙 6 판은 예전 AI 그대로 다시 돈다 (예전 코드로 둔 판의 끝 상태 지문)', () => {
    // .bench 로 바꾸기 전 코드(규칙 6)에서 같은 사람 입력으로 잰 값 — 바뀌면 저장해 둔 규칙 6 판이 깨진다
    const golden: [number, Difficulty, Side, number, number][] = [
      [101, 'easy', 0, 3040400261, 18],
      [202, 'normal', 1, 2437955240, 35],
      [303, 'hard', 0, 1214089382, 55],
    ];
    for (const [seed, difficulty, side, hash, acts] of golden) {
      const g = play({ seed, difficulty, side, rules: 6 });
      expect(g.acts.length).toBe(acts);
      expect(fnv(JSON.stringify(g.s))).toBe(hash);
      expect(verifySolo({ seed, difficulty, side }, { rules: 6, log: JSON.parse(JSON.stringify(g.acts)) })).toEqual(g.result());
    }
  }, 120_000);

  it('규칙 7 판은 같은 기록이면 같은 결과 (서버 다시 돌리기)', () => {
    for (const difficulty of ['easy', 'hard'] as Difficulty[]) {
      const setup = { seed: 4242, difficulty, side: 1 as Side };
      const g = play(setup);
      expect(verifySolo(setup, { rules: 7, log: JSON.parse(JSON.stringify(g.acts)) })).toEqual(g.result());
    }
  }, 120_000);

  it('성향은 판마다 씨앗으로 고르게, 전투 AI 도 그 판의 성향을 따른다', () => {
    const seen = new Set<string>();
    for (let i = 1; i <= 30; i++) seen.add(personaOf(i));
    expect([...seen].sort()).toEqual([...PERSONAS].sort());
    const g = new Solo({ seed: 77, difficulty: 'normal', side: 0 });
    // 첫 전투가 날 때까지 아무것도 안 하고 턴만 넘긴다
    for (let i = 0; i < 200 && !g.over && g.waiting?.k !== 'battle'; i++) {
      const p = g.waiting!;
      g.act(p.k === 'orders' ? ['e'] : p.k === 'raid' ? ['r', 0] : g.defending ? ['d', ''] : [p.k === 'fort' ? 'f' : 't', '']);
    }
    if (g.waiting?.k === 'battle') expect(g.battleAi().persona).toBe(g.ai.persona);
  });

  it('지도: 힘이 밀리면 모으기, 앞서면 몰아치기', () => {
    const s = createMap(5);
    const ai = new MapAi(1, 'normal', 9);
    // 내(홍군) 부대 하나만 남기면 불리
    const mine = s.armies.filter((a) => a.side === 1);
    s.armies = s.armies.filter((a) => a.side === 0 || a === mine[0]);
    if (s.pending.k === 'orders' && s.pending.side === 1) {
      ai.nextOrder(s);
      expect(ai.mood).toBe('regroup');
    }
    const s2 = createMap(5);
    s2.armies = s2.armies.filter((a) => a.side === 1 || a.id === s2.armies.find((x) => x.side === 0)!.id);
    const ai2 = new MapAi(1, 'normal', 9);
    (ai2 as unknown as { key: string }).key = '';
    // 차례와 상관없이 형세만 본다
    s2.pending = { k: 'orders', side: 1 } as typeof s2.pending;
    s2.side = 1;
    ai2.nextOrder(s2);
    expect(ai2.mood).toBe('push');
  });

  it('전투: 크게 밀리면 보병을 포 쪽으로 물린다 (뒤로 걷기), 예전 AI 는 그러지 않는다', () => {
    const backs = (gen: 1 | 2) => {
      let n = 0;
      for (let seed = 1; seed <= 6; seed++) {
        const b = createBattle({ seed, terrain: 'field', forces: [{ inf: 12, cav: 4, art: 2 }, { inf: 4, cav: 1, art: 1 }], defender: 1 });
        const a0 = new BattleAi(0, 'normal', mixSeed(seed, 3), { gen: 1 });
        const a1 = new BattleAi(1, 'normal', mixSeed(seed, 4), { gen, persona: 'attack' });
        for (let t = 0; t < 1500 && !b.result; t++) {
          const x = a1.next(b);
          if ((x & 3) === 0 && x & BACK) n++;
          stepBattle(b, a0.next(b), x);
        }
      }
      return n;
    };
    expect(backs(1)).toBe(0);
    expect(backs(2)).toBeGreaterThan(0);
  });
});
