// 깬 판의 최소 밀기 · 최소 걸음 견주기 (src/ui/par.ts, 화면에만 쓰는 값)
import { describe, expect, it } from 'vitest';
import { parHtml, parOf } from '../src/ui/par.ts';
import { runStats } from '../../../supabase/functions/_shared/box/missions.ts';
import { LEVELS } from '../src/rules.ts';

describe('시아상자 최소 밀기 · 걸음 견주기', () => {
  const level = { minPushes: 12, minSteps: 40 };
  it('최소보다 더 쓴 만큼 +로 보여 준다', () => {
    const v = parOf(level, { pushes: 15, steps: 1240 });
    expect(v.push).toEqual({ over: 3, best: false, text: '최소 밀기 +3' });
    expect(v.step).toEqual({ over: 1200, best: false, text: '최소 걸음 +1,200' });
    expect(v.perfect).toBe(false);
  });
  it('최소로 깨면 메달, 둘 다면 완벽', () => {
    const one = parOf(level, { pushes: 12, steps: 44 });
    expect(one.push.text).toBe('🏅 최소 밀기 달성!');
    expect(one.step.best).toBe(false);
    expect(one.perfect).toBe(false);
    const both = parOf(level, { pushes: 12, steps: 40 });
    expect(both.perfect).toBe(true);
    expect(parHtml(both)).toContain('👑 완벽한 풀이예요!');
    expect(parHtml(one)).not.toContain('👑');
    expect(parHtml(one)).toContain('<span class="best">🏅 최소 밀기 달성!</span><span class="">최소 걸음 +4</span>');
  });
  it('최소보다 적어도 음수는 보이지 않는다', () => {
    expect(parOf(level, { pushes: 11, steps: 39 }).push).toEqual({ over: 0, best: true, text: '🏅 최소 밀기 달성!' });
  });
  it('모든 판에 최소값이 있고, 메달은 미션의 최소 판정과 같다', () => {
    for (const l of LEVELS) {
      expect(l.minPushes).toBeGreaterThan(0);
      expect(l.minSteps).toBeGreaterThanOrEqual(l.minPushes);
      for (const r of [{ pushes: l.minPushes, steps: l.minSteps }, { pushes: l.minPushes + 1, steps: l.minSteps + 2 }]) {
        const v = parOf(l, r), m = runStats(l, r);
        expect(v.push.best ? 1 : 0).toBe(m.bestPush);
        expect(v.step.best ? 1 : 0).toBe(m.bestStep);
      }
    }
  });
});
