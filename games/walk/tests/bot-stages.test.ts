import { describe, expect, it } from 'vitest';
import { STAGES, WALK_RULES, buildStage, verifyRun } from '../src/rules.ts';
import { solveHard } from '../src/bot.ts';
import { yieldBetweenTests } from './bot-yield.ts';

describe('봇 (지금 돌려 봄) · 모험 판', () => {
  yieldBetweenTests();
  for (const n of [1, 13, 24, 36]) {
    it(`${n}판을 노미스로 깬다`, () => {
      const d = STAGES[n - 1];
      const r = solveHard(buildStage(d), { maxTicks: d.limit * 60 });
      expect(r).not.toBeNull();
      const res = verifyRun({ stage: n, seed: 0 }, { log: r!.log, rules: WALK_RULES });
      expect([res.result, res.misses]).toEqual(['clear', 0]);
    }, 120_000);
  }
});
