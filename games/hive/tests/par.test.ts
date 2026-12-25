// 깬 판의 최소 턴 견주기 (src/ui/par.ts, 화면에만 쓰는 값)
import { describe, expect, it } from 'vitest';
import { parHtml, parOf } from '../src/ui/par.ts';
import { runStats } from '../../../supabase/functions/_shared/hive/missions.ts';
import { LEVELS } from '../src/rules.ts';

describe('시아벌집 최소 턴 견주기', () => {
  const level = { minTurns: 9 };
  it('최소보다 더 쓴 턴을 +로 보여 준다', () => {
    expect(parOf(level, 12)).toEqual({ over: 3, best: false, text: '최소 턴 +3' });
    expect(parHtml(parOf(level, 12))).toBe('<div class="par"><span class="">최소 턴 +3</span></div>');
  });
  it('최소 턴이면 메달', () => {
    expect(parOf(level, 9)).toEqual({ over: 0, best: true, text: '🏅 최소 턴 달성!' });
    expect(parHtml(parOf(level, 9))).toBe('<div class="par"><span class="best">🏅 최소 턴 달성!</span></div>');
  });
  it('큰 판의 최소 턴은 위쪽 값이라 더 적게 깨면 그만큼 알려 준다', () => {
    expect(parOf(level, 7)).toEqual({ over: -2, best: true, text: '🏅 최소 턴보다 2턴 빨라요!' });
  });
  it('모든 판에 최소 턴이 있고, 메달은 미션의 best 판정과 같다', () => {
    for (const l of LEVELS) {
      expect(l.minTurns).toBeGreaterThan(0);
      expect(l.maxTurns).toBe(l.minTurns * 2 + 4);
      for (const turns of [l.minTurns - 1, l.minTurns, l.minTurns + 1, l.maxTurns]) {
        if (turns < 1) continue;
        expect(parOf(l, turns).best ? 1 : 0).toBe(runStats(l, { turns, taken: 0, bigTakes: 0, lost: 0 }).best);
      }
    }
  });
});
