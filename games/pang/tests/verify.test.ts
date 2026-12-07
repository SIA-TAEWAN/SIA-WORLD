import { describe, expect, it } from 'vitest';
import { LEVELS } from '../../../supabase/functions/_shared/pang/levels.ts';
import { LOG_EXTRA, verifyRun } from '../../../supabase/functions/_shared/pang/verify.ts';
import { autoplay } from './autoplay';

describe('판 끝 다시 돌리기 (pang-finish 와 같은 코드)', () => {
  it('자동 플레이 기록을 다시 돌리면 같은 결과 (시즌1 · 시즌2 여러 판, 이긴 판 · 진 판)', () => {
    let wins = 0, losses = 0;
    for (let stage = 1; stage <= 200; stage += 7) {
      for (const [seed, rnd] of [[stage * 977 + 3, 0], [stage * 131 + 1, 0.5], [4294967295 - stage, 1]] as const) {
        const p = autoplay(LEVELS[stage - 1], seed, rnd, stage);
        const v = verifyRun(stage, seed, p.log);
        expect(v, `${stage}판 시드 ${seed}`).toEqual({ stage, won: p.won, score: p.score, swaps: p.log.length, stars: p.stars, stats: expect.any(Object) });
        if (p.won) wins++; else losses++;
      }
    }
    expect(wins).toBeGreaterThan(10);
    expect(losses).toBeGreaterThan(10);
  });
  it('JSON 으로 오간 기록도 같다', () => {
    const p = autoplay(LEVELS[120], 99, 0.2, 5);
    expect(verifyRun(121, 99, JSON.parse(JSON.stringify(p.log))).score).toBe(p.score);
  });
  it('다른 시드 · 다른 판으로는 맞지 않는다', () => {
    const p = autoplay(LEVELS[4], 1234, 0, 1);
    const other = (() => { try { return verifyRun(5, 1235, p.log); } catch (e) { return (e as Error).message; } })();
    expect(other === 'bad move' || other === 'after end' || other === 'not over' || (typeof other === 'object' && other.score !== p.score)).toBe(true);
    expect(() => verifyRun(201, 1234, p.log)).toThrow('no level');
    expect(() => verifyRun(5, -1, p.log)).toThrow('bad seed');
    expect(() => verifyRun(5, 2 ** 32, p.log)).toThrow('bad seed');
  });
  it('고친 기록은 거절한다', () => {
    const p = autoplay(LEVELS[9], 777, 0, 1);
    expect(() => verifyRun(10, 777, p.log.slice(0, -1))).toThrow('not over');
    expect(() => verifyRun(10, 777, [...p.log, p.log[0]])).toThrow('after end');
    expect(() => verifyRun(10, 777, [[0, 0, 0, 0], ...p.log.slice(1)])).toThrow('bad move');
    expect(() => verifyRun(10, 777, [[0, 0, 5, 5], ...p.log.slice(1)])).toThrow('bad move');
    expect(() => verifyRun(10, 777, [])).toThrow('bad log');
    expect(() => verifyRun(10, 777, 'xx')).toThrow('bad log');
    expect(() => verifyRun(10, 777, [[0, 0, 0, 1.5]])).toThrow('bad log');
    expect(() => verifyRun(10, 777, [[0, 0, 0, 16]])).toThrow('bad log');
    expect(() => verifyRun(10, 777, Array(LEVELS[9].moves + LOG_EXTRA + 1).fill([0, 0, 0, 1]))).toThrow('bad log');
  });
});
