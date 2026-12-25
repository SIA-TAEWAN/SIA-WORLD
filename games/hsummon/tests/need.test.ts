import { describe, expect, it } from 'vitest';
import { autoPlay } from '../../../supabase/functions/_shared/hsummon/battle.ts';
import { CHAR, dgFight, maxStage, powerOf, stageFight, towerFight, type Fight, type Spec } from '../../../supabase/functions/_shared/hsummon/data.ts';
import { NEED, needOf, needRun } from '../src/need';

const stFor = (c: string, lv: number): number => Math.min(maxStage(CHAR[c]), lv > 60 ? 4 : lv > 40 ? 3 : lv > 20 ? 2 : 1);
const RARE: [string, number][] = [['w_r1', 3], ['a_r1', 3], ['x_r1', 3]];
const LEG: [string, number][] = [['w_l1', 5], ['a_l1', 5], ['x_l1', 5]];
/** 탱커 · 근접 · 지원 · 원거리 */
const team = (lv: number, gear: [string, number][] = [], tr = 0): Spec[] => ['k_earth', 'k_fire', 'k_water', 'k_lightning'].map((c) => ({ c, st: stFor(c, lv), lv, tr, gear }));
const scaled = (my: Spec[], s: number): Spec[] => my.map((x) => ({ ...x, hpM: s, atkM: s }));
const power = (my: Spec[]): number => my.reduce((a, x) => a + powerOf(x), 0);
/** 계산에 쓰지 않은 시드로 싸운 승률(%) */
const rate = (my: Spec[], f: Fight, n = 30): number => {
  let w = 0;
  for (let i = 0; i < n; i++) if (autoPlay(my, f.waves, 5000 + i * 7919, { rule: f.rule }).result.win) w++;
  return (w * 100) / n;
};
const battles = (my: (Spec | null)[], f: Fight): number => { let n = 0; const it = needRun(my, f); while (!it.next().done) n++; return n; };

describe('필요한 전투력', () => {
  const CASES: [string, Fight, Spec[]][] = [
    ['보통 5-10', stageFight(49), team(45, RARE)],
    ['보통 9-6', stageFight(85), team(75, RARE)],
    ['어려움 3-10', stageFight(29, 1), team(80, RARE)],
    ['지옥 1-10', stageFight(9, 2), team(100, LEG, 3)],
    ['지옥 6-4', stageFight(53, 2), team(100, LEG, 5)],
    ['탑 50층', towerFight(50), team(100, LEG, 3)],
    ['던전 6단계', dgFight(1, 6), team(40, RARE)],
  ];
  it('같은 팀 · 같은 전투면 늘 같은 답이고, 돌리는 판 수는 한도 안이다', () => {
    for (const [, f, my] of CASES) {
      expect(needOf(my, f)).toEqual(needOf(my, f));
      expect(battles(my, f)).toBeLessThanOrEqual(NEED.n * (NEED.steps + 2));
    }
  });
  it('필요한 전투력 = 찾은 배율을 곱한 팀의 전투력, 내 전투력 = 팀의 전투력', () => {
    for (const [, f, my] of CASES) {
      const nd = needOf(my, f);
      expect(nd.mine).toBe(power(my));
      expect(nd.need).toBe(power(scaled(my, nd.s)));
      expect(nd.need > nd.mine).toBe(nd.s > 100);
    }
  });
  it('실제 전투로 확인: 필요한 만큼보다 넉넉한 팀은 거의 이기고, 한참 모자란 팀은 거의 못 이긴다', () => {
    for (const [name, f, my] of CASES) {
      const nd = needOf(my, f);
      expect(nd.over, name).toBe(false);
      expect(rate(scaled(my, Math.round(nd.s * 1.3)), f), name + ' 위').toBeGreaterThanOrEqual(80);
      expect(rate(scaled(my, Math.round(nd.s * 0.75)), f), name + ' 아래').toBeLessThanOrEqual(20);
    }
  });
  it('훨씬 센 팀은 바닥(lo)까지 내려가고, 턱없이 약한 팀은 천장(hi)으로도 못 이긴다', () => {
    const easy = needOf(team(100, LEG, 5), stageFight(0));
    expect(easy.over).toBe(false);
    expect(easy.s).toBeLessThanOrEqual(NEED.lo + 2);
    expect(easy.need).toBeLessThan(easy.mine);
    const far = needOf(team(1), stageFight(99, 2));
    expect(far).toMatchObject({ over: true, s: NEED.hi });
    expect(far.need).toBeGreaterThan(far.mine);
    // 천장에서는 두 번(100% · hi%)만 재고 끝낸다
    expect(battles(team(1), stageFight(99, 2))).toBeLessThanOrEqual(NEED.n * 2);
  });
  it('빈 팀은 싸워 보지 않는다', () => {
    expect(needOf([null, null, null, null], stageFight(0))).toEqual({ need: 0, mine: 0, s: 100, over: false });
    expect(battles([null, null, null, null], stageFight(0))).toBe(0);
  });
  it('자리가 빈 팀도 잰다 (둘뿐인 팀은 넷인 팀보다 더 많이 필요하다)', () => {
    const f = stageFight(49), full = team(45, RARE);
    const two: (Spec | null)[] = [full[0], full[1], null, null];
    const a = needOf(full, f), b = needOf(two, f);
    expect(b.s).toBeGreaterThan(a.s);
    expect(b.mine).toBe(powerOf(full[0]) + powerOf(full[1]));
  });
});
