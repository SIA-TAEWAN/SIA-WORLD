import { describe, expect, it } from 'vitest';
import { ACT, A_DUCK, A_JUMP, A_PUNCH, A_RIGHT, FP, actionBot, createAction, encodeLog, playActionLog, stepAction, type ActionConfig, type Difficulty } from '../src/rules.ts';

const DIFFS: Difficulty[] = ['easy', 'normal', 'hard'];

function botRun(cfg: ActionConfig) {
  const a = createAction(cfg);
  const bits: number[] = [];
  while (!a.result) {
    const b = actionBot(a);
    bits.push(b);
    stepAction(a, b);
  }
  return { a, bits };
}

describe('요새 공격 · 열차 습격', () => {
  for (const kind of ['fort', 'train'] as const) {
    it(`${kind}: 봇은 난이도마다 시간 안에 깨고, 가만히 있으면 실패`, () => {
      for (const difficulty of DIFFS) {
        for (let seed = 1; seed <= 8; seed++) {
          const { a } = botRun({ kind, seed, difficulty });
          expect(a.result, `${difficulty} ${seed}`).toBe('win');
          expect(a.t).toBeLessThan(a.limit);
          expect(a.t).toBeGreaterThan(8 * 60);
        }
        const idle = createAction({ kind, seed: 1, difficulty });
        while (!idle.result) stepAction(idle, 0);
        expect(idle.result).toBe('fail');
        expect(idle.t).toBe(kind === 'fort' ? ACT.fort.limit : ACT.train.limit);
      }
    });
    it(`${kind}: 같은 씨앗 · 같은 입력이면 같은 결과, 기록으로 다시 돌려도 같다`, () => {
      const x = botRun({ kind, seed: 5, difficulty: 'hard' });
      const y = botRun({ kind, seed: 5, difficulty: 'hard' });
      expect(y.bits).toEqual(x.bits);
      expect(y.a.t).toBe(x.a.t);
      expect(playActionLog({ kind, seed: 5, difficulty: 'hard' }, encodeLog(x.bits))).toBe(true);
      // 반만 보내면 실패 (그만둔 것)
      expect(playActionLog({ kind, seed: 5, difficulty: 'hard' }, encodeLog(x.bits.slice(0, x.bits.length >> 1)))).toBe(false);
      expect(() => playActionLog({ kind, seed: 5, difficulty: 'hard' }, encodeLog([...x.bits, 1]))).toThrow('after end');
    });
  }

  it('배치는 씨앗과 난이도로 정해진다', () => {
    const a = createAction({ kind: 'fort', seed: 3, difficulty: 'easy' });
    const b = createAction({ kind: 'fort', seed: 3, difficulty: 'hard' });
    const c = createAction({ kind: 'fort', seed: 4, difficulty: 'easy' });
    expect(b.obs.length).toBeGreaterThan(a.obs.length);
    expect(JSON.stringify(a.obs)).not.toBe(JSON.stringify(c.obs));
    const t = createAction({ kind: 'train', seed: 3, difficulty: 'hard' });
    expect(t.cars.length).toBe(ACT.train.cars.hard);
    expect(t.obs.filter((o) => o.k === 'enemy').length).toBe(ACT.train.enemies.hard);
  });

  it('점프는 누른 순간만, 엎드리면 멈추고, 주먹은 앞의 개를 쓰러뜨린다', () => {
    const a = createAction({ kind: 'fort', seed: 1, difficulty: 'easy' });
    stepAction(a, A_JUMP);
    expect(a.y).toBeGreaterThan(0);
    while (a.y > 0) stepAction(a, A_JUMP);
    stepAction(a, A_JUMP); // 계속 누르고 있으면 다시 뛰지 않는다
    expect(a.y).toBe(0);
    const x = a.x;
    stepAction(a, A_DUCK | A_RIGHT);
    expect(a.x).toBe(x);
    expect(a.duck).toBe(true);
    // 개를 바로 앞에 두고 주먹
    const dog = a.obs.find((o) => o.k === 'dog')!;
    dog.x = a.x + 30 * FP;
    dog.on = false;
    stepAction(a, 0);
    stepAction(a, A_PUNCH);
    for (let i = 0; i < 4; i++) stepAction(a, 0);
    expect(dog.alive).toBe(false);
  });

  it('열차: 객차 사이에 빠지면 앞 객차로 돌아와 잠깐 멈춘다', () => {
    const a = createAction({ kind: 'train', seed: 1, difficulty: 'easy' });
    a.obs = [];
    let fell = false;
    for (let i = 0; i < 400 && !fell; i++) {
      stepAction(a, A_RIGHT);
      fell = a.ev.some((e) => e.k === 'fall');
    }
    expect(fell).toBe(true);
    expect(a.x).toBeLessThanOrEqual(a.cars[0][1]);
    expect(a.stunT).toBeGreaterThan(0);
  });
});
