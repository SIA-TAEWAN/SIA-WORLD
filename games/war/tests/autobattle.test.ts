import { describe, expect, it } from 'vitest';
import { autoBattle, forcePower, total, type Force } from '../src/rules.ts';

const BASE: Force = { inf: 6, cav: 3, art: 1 };

describe('자동 전투', () => {
  it('같은 씨앗이면 같은 결과', () => {
    expect(autoBattle(9, 'forest', [BASE, BASE], 1)).toEqual(autoBattle(9, 'forest', [BASE, BASE], 1));
  });
  it('훨씬 센 쪽이 이기고, 살아남은 수는 처음 병력 이하', () => {
    const big: Force = { inf: 12, cav: 6, art: 3 };
    for (let seed = 1; seed <= 30; seed++) {
      const r = autoBattle(seed, 'field', [big, BASE], 1);
      expect(r.winner).toBe(0);
      expect(total(r.survivors[0])).toBeGreaterThan(0);
      expect(r.survivors[0].inf).toBeLessThanOrEqual(big.inf);
      expect(r.survivors[1].inf).toBeLessThanOrEqual(BASE.inf);
    }
  });
  it('지키는 쪽 지형 · 요새 보너스', () => {
    let field = 0;
    let fort = 0;
    for (let seed = 1; seed <= 200; seed++) {
      if (autoBattle(seed, 'field', [BASE, BASE], 1).winner === 1) field++;
      if (autoBattle(seed, 'mountain', [BASE, BASE], 1, true).winner === 1) fort++;
    }
    expect(field).toBeGreaterThan(70);
    expect(field).toBeLessThan(130);
    expect(fort).toBeGreaterThan(185);
  });
  it('한쪽이 비어 있으면 다른 쪽이 이긴다', () => {
    expect(autoBattle(1, 'field', [{ inf: 0, cav: 0, art: 0 }, BASE], 0).winner).toBe(1);
    expect(forcePower(BASE)).toBe(6 * 10 + 3 * 14 + 18);
  });
});
