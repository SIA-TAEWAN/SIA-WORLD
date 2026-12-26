// E2E 가 두는 판의 씨앗(e2eSeeds.ts)이 지금 규칙에서도 그대로인가. 여기가 깨지면 규칙이 바뀐 것이다 → npm run e2e:seeds 로 새로 고른다
import { describe, expect, it } from 'vitest';
import { fits } from './e2ePlay';
import { E2E_GAME } from './e2eSeeds';

describe('E2E 가 두는 판의 씨앗', () => {
  it.each(E2E_GAME.seeds)('%i: 한 번씩 쏘고 걸어도, 첫 턴에 걸어도 걷는 사람이 떨어져 진다 (앉는 순서와 상관없이)', (seed) => {
    expect(fits(seed, E2E_GAME.tank, E2E_GAME.power, E2E_GAME.dir)).toBe(true);
  });

  it('씨앗은 넷 이상이고 16진수 첫 숫자가 서로 다르다', () => {
    const { seeds } = E2E_GAME;
    expect(seeds.length).toBeGreaterThanOrEqual(4);
    expect(new Set(seeds.map((s) => Math.floor(s / 0x10000000))).size).toBe(seeds.length);
  });
});
