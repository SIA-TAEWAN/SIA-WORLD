import { describe, expect, it } from 'vitest';
import { autoPlay } from '../../../supabase/functions/_shared/hsummon/battle.ts';
import { CHAR, CHARS, ROLE, dgFight, maxStage, powerOf, stageFight, towerFight, type Fight } from '../../../supabase/functions/_shared/hsummon/data.ts';
import { newState, specOf, type HsState } from '../../../supabase/functions/_shared/hsummon/rules.ts';
import { recommend } from '../src/reco';

const T0 = Date.UTC(2026, 11, 24, 3, 0, 0);
const stFor = (c: string, lv: number): number => Math.min(maxStage(CHAR[c]), lv > 60 ? 4 : lv > 40 ? 3 : lv > 20 ? 2 : 1);
/** [캐릭터, 레벨] 목록으로 계정을 만든다 */
function account(list: [string, number][]): HsState {
  const s = newState(T0);
  for (const [c, lv] of list) s.chars.push({ u: s.nid++, c, st: stFor(c, lv), lv, tr: 0, lk: 0, g: [0, 0, 0] });
  return s;
}
const roles = (s: HsState, team: number[]): string[] => team.filter(Boolean).map((u) => CHAR[s.chars.find((c) => c.u === u)!.c].role);
const count = (r: string[], ...want: string[]): number => r.filter((x) => want.includes(x)).length;
const DEALERS = ['melee', 'fast', 'ranged'];
const specs = (s: HsState, team: number[]) => team.map((u) => { const ch = s.chars.find((c) => c.u === u); return ch ? specOf(s, ch) : null; });
const wins = (s: HsState, team: number[], fights: Fight[], n = 6): number => {
  let w = 0;
  for (const f of fights) for (let i = 0; i < n; i++) if (autoPlay(specs(s, team), f.waves, 700 + i * 7919, { rule: f.rule }).result.win) w++;
  return w;
};
/** 전투력만 보고 넷 (예전 추천이 탱커 넷을 고르던 경우와 같은 팀) */
const byPower = (s: HsState): number[] => s.chars.slice().sort((a, z) => powerOf(specOf(s, z)) - powerOf(specOf(s, a))).slice(0, 4).map((c) => c.u);
const TANKS = CHARS.filter((c) => c.role === 'tank').map((c) => c.id);
const FIGHTS: Fight[] = [stageFight(4), stageFight(19), stageFight(34), stageFight(47), stageFight(52), stageFight(64), stageFight(69), towerFight(5), towerFight(10), towerFight(23), dgFight(0, 5), dgFight(2, 8)];

describe('추천 편성', () => {
  it('모든 캐릭터가 같은 레벨이어도: 딜러 둘 이상 · 탱커 둘 이하 · 지원이나 제어 하나 · 근접 하나', () => {
    for (const lv of [10, 30, 50, 60]) {
      const s = account(CHARS.map((c) => [c.id, lv]));
      for (const f of FIGHTS) {
        const team = recommend(s, f);
        const r = roles(s, team);
        expect(team.length).toBe(4);
        expect(new Set(team).size).toBe(4);
        expect(count(r, ...DEALERS)).toBeGreaterThanOrEqual(2);
        expect(count(r, 'tank')).toBeLessThanOrEqual(2);
        expect(count(r, 'support', 'control')).toBeGreaterThanOrEqual(1);
        expect(r.some((x) => !ROLE[x as keyof typeof ROLE].ranged)).toBe(true);
      }
    }
  });
  it('센 캐릭터가 탱커뿐인 계정: 탱커 서넛이 아니라 역할을 맞춘 팀을 고른다', () => {
    const s = account([...TANKS.slice(0, 4).map((c): [string, number] => [c, 50]), ['k_fire', 47], ['k_lightning', 46], ['k_dark', 45], ['k_water', 46], ['m_imp', 44]]);
    expect(count(roles(s, byPower(s)), 'tank')).toBeGreaterThanOrEqual(3);
    for (const f of FIGHTS) {
      const r = roles(s, recommend(s, f));
      expect(count(r, 'tank')).toBeLessThanOrEqual(2);
      expect(count(r, ...DEALERS)).toBeGreaterThanOrEqual(2);
    }
  });
  it('실제 전투: 탱커가 몰린 계정에서 전투력 순서 넷보다 많이 이긴다', () => {
    // 몬스터만 키운 계정: 탱커 넷이 네 레벨 높아 전투력으로는 맨 위다
    let reco = 0, power = 0, n = 0;
    for (const lv of [20, 30, 40]) {
      const s = account([['m_slime', lv], ['m_treant', lv], ['m_mummy', lv], ['m_armor', lv], ['m_boar', lv - 4], ['m_imp', lv - 4], ['m_bat', lv - 4], ['m_scorpion', lv - 4], ['m_droplet', lv - 4]]);
      expect(count(roles(s, byPower(s)), 'tank')).toBe(4);
      // 그 레벨보다 조금 아래의 스테이지
      for (const id of [lv - 10, lv - 8, lv - 6]) { const f = stageFight(id); reco += wins(s, recommend(s, f), [f]); power += wins(s, byPower(s), [f]); n += 6; }
    }
    // 2026-12-25: 추천 42 / 54, 전투력 순서 12 / 54
    expect(reco).toBeGreaterThanOrEqual(power + 12);
    expect(reco * 100).toBeGreaterThanOrEqual(n * 60);
  });
  it('실제 전투: 고루 키운 계정에서는 전투력 순서 넷보다 나쁘지 않다', () => {
    const s = account(CHARS.map((c) => [c.id, 40]));
    const fights = [33, 36, 38, 39, 41, 43].map((id) => stageFight(id));
    let reco = 0, power = 0;
    for (const f of fights) { reco += wins(s, recommend(s, f), [f]); power += wins(s, byPower(s), [f]); }
    expect(reco).toBeGreaterThanOrEqual(power);
  });
  it('가진 캐릭터가 모자라거나 한 역할뿐이어도 답을 낸다 · 같은 입력이면 같은 답', () => {
    const two = account([['k_fire', 5], ['m_slime', 3]]);
    const t2 = recommend(two, stageFight(0));
    expect(t2.filter(Boolean).length).toBe(2);
    expect(t2.slice(2)).toEqual([0, 0]);
    expect(recommend(newState(T0), stageFight(0))).toEqual([0, 0, 0, 0]);
    const tanksOnly = account(TANKS.slice(0, 5).map((c) => [c, 20]));
    expect(recommend(tanksOnly, stageFight(10)).filter(Boolean).length).toBe(4);
    // 같은 캐릭터가 여럿이면 가장 센 한 명만
    const dup = account([['k_fire', 5], ['k_fire', 30], ['k_fire', 12], ['m_slime', 3], ['m_imp', 3], ['m_droplet', 3], ['m_bee', 3]]);
    const td = recommend(dup, stageFight(3));
    expect(td.filter((u) => dup.chars.find((c) => c.u === u)!.c === 'k_fire')).toEqual([dup.chars[1].u]);
    const all = account(CHARS.map((c) => [c.id, 35]));
    for (const f of FIGHTS) expect(recommend(all, f)).toEqual(recommend(JSON.parse(JSON.stringify(all)) as HsState, f));
  });
});
