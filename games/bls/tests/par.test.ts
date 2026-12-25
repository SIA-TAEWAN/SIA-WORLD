// 깬 판의 기준 움직임 견주기 (src/ui/par.ts, 화면에만 쓰는 값)
import { describe, expect, it } from 'vitest';
import { parHtml, parOf } from '../src/ui/par.ts';
import { runStats } from '../../../supabase/functions/_shared/bls/missions.ts';
import { LEVELS } from '../src/rules.ts';

describe('시아블럭스와이프 기준 움직임 견주기', () => {
  const level = { par: 6 };
  it('기준보다 더 움직인 만큼 +로 보여 준다', () => {
    expect(parOf(level, 9)).toEqual({ over: 3, best: false, text: '기준 움직임 +3' });
    expect(parHtml(parOf(level, 9))).toBe('<div class="par"><span class="">기준 움직임 +3</span></div>');
    expect(parOf({ par: 10 }, 1500).text).toBe('기준 움직임 +1,490');
  });
  it('기준이면 메달', () => {
    expect(parOf(level, 6)).toEqual({ over: 0, best: true, text: '🏅 기준 움직임 달성!' });
    expect(parHtml(parOf(level, 6))).toBe('<div class="par"><span class="best">🏅 기준 움직임 달성!</span></div>');
  });
  it('기준은 풀이기의 답(위쪽 값)이라 더 적게 깨면 그만큼 알려 준다', () => {
    expect(parOf(level, 4)).toEqual({ over: -2, best: true, text: '🏅 기준보다 2번 적어요!' });
  });
  it('모든 판에 기준이 있고, 메달은 미션의 best 판정과 같다', () => {
    for (const l of LEVELS) {
      expect(l.par).toBeGreaterThan(0);
      for (const moves of [l.par - 1, l.par, l.par + 1, l.par * 2]) {
        if (moves < 1) continue;
        expect(parOf(l, moves).best ? 1 : 0).toBe(runStats(l, { moves, fluffs: 0, pits: 0, combo: 0 }).best);
      }
    }
  });
});
