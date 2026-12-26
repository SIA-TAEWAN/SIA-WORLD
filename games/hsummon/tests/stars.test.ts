import { describe, expect, it } from 'vitest';
import { K } from '../../../supabase/functions/_shared/hsummon/data.ts';
import { starCrit } from '../src/stars';

describe('결과 창의 별 조건 표시 (src/stars.ts)', () => {
  it('별 2개: 한 명 쓰러졌지만 빨리 깼으면 "모두 생존" 이 아니라 "빠른 클리어" 가 켜진다', () => {
    expect(starCrit({ stars: 2, deaths: 1, rounds: 11 }, K.fastRounds)).toEqual([true, false, true]);
  });
  it('별 2개: 아무도 안 쓰러졌지만 늦었으면 "모두 생존" 만 켜진다', () => {
    expect(starCrit({ stars: 2, deaths: 0, rounds: K.fastRounds + 1 }, K.fastRounds)).toEqual([true, true, false]);
  });
  it('별 1개 · 3개', () => {
    expect(starCrit({ stars: 1, deaths: 2, rounds: 25 }, K.fastRounds)).toEqual([true, false, false]);
    expect(starCrit({ stars: 3, deaths: 0, rounds: K.fastRounds }, K.fastRounds)).toEqual([true, true, true]);
  });
  it('켜진 조건의 수는 규칙의 별 수와 같다 (별 = 1 + 생존 + 빠름)', () => {
    for (const deaths of [0, 1, 3]) for (const rounds of [5, K.fastRounds, K.fastRounds + 1, 30]) {
      const stars = 1 + (deaths === 0 ? 1 : 0) + (rounds <= K.fastRounds ? 1 : 0);
      expect(starCrit({ stars, deaths, rounds }, K.fastRounds).filter(Boolean).length).toBe(stars);
    }
  });
  it('쓰러진 수 · 턴 수가 없는 옛 답은 별의 개수만큼 앞에서부터', () => {
    expect(starCrit({ stars: 2 }, K.fastRounds)).toEqual([true, true, false]);
    expect(starCrit({}, K.fastRounds)).toEqual([false, false, false]);
  });
});
