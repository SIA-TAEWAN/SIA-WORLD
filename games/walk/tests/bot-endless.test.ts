import { describe, expect, it } from 'vitest';
import { buildEndless, extendEndless } from '../src/rules.ts';
import { solveHard } from '../src/bot.ts';
import { yieldBetweenTests } from './bot-yield.ts';

describe('봇 (지금 돌려 봄) · 끝없는 모드', () => {
  yieldBetweenTests();
  // 씨앗마다 따로 (한 it 이 오래 쉬지 않고 돌면 vitest 일꾼 RPC 가 시간 초과로 실패한다 — CI 에서 136초 걸려 실패함)
  for (const seed of [11, 22, 33]) {
    it(`처음 25조각을 한 번도 안 걸리고 시간 안에 간다 (씨앗 ${seed})`, () => {
      const w = buildEndless(seed);
      extendEndless(w, 25000);
      const r = solveHard(w, { goalX: w.gates[24].x, maxTicks: 60 * 60 * 10 });
      expect(r, `씨앗 ${seed}`).not.toBeNull();
      expect(r!.state.misses).toBe(0);
    }, 120_000);
  }
});
