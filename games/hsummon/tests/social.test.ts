/** 다른 사람과 이어지는 것: 주간 보스 순위 · 도우미 (캐릭터 빌리기) · 아레나 방어 전투 다시 보기. SQL 쪽은 scripts/pg-hsummon.ts 가 본다 */
import { describe, expect, it } from 'vitest';
import { WB, wbPrize } from '../../../supabase/functions/_shared/hsummon/daily.ts';
import { RuleError, cleanState, newState, runAction, type ActionId, type Ctx, type HsState } from '../../../supabase/functions/_shared/hsummon/rules.ts';

const T0 = Date.UTC(2026, 11, 24, 3, 0, 0);
function acct(cleared: number, lv = 50): HsState {
  const s = newState(T0);
  s.starter = 'k_fire'; s.nid = 100;
  s.chars = ['k_fire', 'k_water', 'k_wind', 'k_earth', 'm_slime'].map((c, i) => ({ u: i + 1, c, st: 3, lv: lv - i, tr: 0, lk: 0, g: [0, 0, 0] as [number, number, number] }));
  s.team = [1, 2, 3, 4];
  for (let i = 0; i < cleared; i++) s.stars[i] = 3;
  return cleanState(s, T0);
}
const run = (s: HsState, a: ActionId, args: unknown[] = [], extra: Partial<Ctx> = {}, now = T0) => {
  let x = 7;
  return runAction(cleanState(JSON.parse(JSON.stringify(s)), now), a, args, { now, rnd: () => (x = (Math.imul(x, 1103515245) + 12345) >>> 0), ...extra });
};
const err = (f: () => unknown): string => { try { f(); } catch (e) { if (e instanceof RuleError) return e.message; throw e; } return ''; };

describe('주간 보스 순위', () => {
  it('순위 보상은 단계 보상의 절반 이하이고 10위까지다', () => {
    expect([1, 2, 3, 4, 10, 11, 0].map(wbPrize)).toEqual([20, 15, 10, 5, 5, 0, 0]);
    expect(wbPrize(1) * 2).toBeLessThanOrEqual(WB.rewards.reduce((a, x) => a + (x.dia ?? 0), 0));
  });
  it('서버가 준 순위를 그대로 넘긴다 · 3-10 전에는 잠겨 있다', () => {
    const s = acct(30);
    const rank = { now: { week: 1, rows: [], me: null, total: 0 }, last: { week: 0, rows: [], me: null, total: 0 } };
    expect(run(s, 'wbRank', [], { soc: { wbRank: rank } }).out.rank).toEqual(rank);
    expect(run(s, 'wbRank').out.rank).toBeNull();
    expect(err(() => run(acct(29), 'wbRank'))).toBe('locked');
  });
});
