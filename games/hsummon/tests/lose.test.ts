/** 졌을 때의 안내 (src/lose.ts): 끝난 전투판에서 까닭을 읽어 세 줄 안으로, 줄마다 갈 곳과 함께 */
import { describe, expect, it } from 'vitest';
import { Battle } from '../../../supabase/functions/_shared/hsummon/battle.ts';
import { edge, stageFight, type Spec } from '../../../supabase/functions/_shared/hsummon/data.ts';
import { loseTips, type LoseInfo } from '../src/lose.ts';
import { playWith } from '../scripts/hand.ts';

const sp = (c: string, lv: number): Spec => ({ c, st: 2, lv });
const info = (ids: string[], lv: number, foeLv: number, x: Partial<LoseInfo> = {}): LoseInfo => ({ foeLv, team: ids.map((c, i) => ({ u: i + 1, c, lv, cap: 40, empty: 3 })), gearOpen: true, spareGear: false, ...x });
const lose = (ids: string[], lv: number, id: number, tier = 0): Battle => { const f = stageFight(id, tier); const b = new Battle(ids.map((c) => sp(c, lv)), f.waves, 11, { rule: f.rule }); playWith(b, (x, u) => x.ai(u)); expect(b.result().win).toBe(false); return b; };

describe('패배 안내', () => {
  it('세 줄을 넘지 않고, 줄마다 갈 곳 (성장 · 편성 · 장비) 이 있다', () => {
    const ids = ['k_fire', 'm_imp', 'm_lava_slime', 'm_fire_lizard'];
    const tips = loseTips(lose(ids, 12, 49), info(ids, 12, 40));
    expect(tips.length).toBeGreaterThanOrEqual(2);
    expect(tips.length).toBeLessThanOrEqual(3);
    for (const t of tips) { expect(['grow', 'team', 'gear']).toContain(t.go); expect(t.text.length).toBeLessThanOrEqual(26); expect(t.fix.length).toBeLessThanOrEqual(24); }
    expect(new Set(tips.map((t) => t.id)).size).toBe(tips.length);
  });
  it('레벨이 낮으면 레벨 차이를 숫자로 알려 주고, 가장 낮은 캐릭터의 성장 화면으로 보낸다', () => {
    const ids = ['k_earth', 'k_fire', 'k_water', 'k_wind'];
    const i = info(ids, 10, 30);
    i.team[2].lv = 4;
    const t = loseTips(lose(ids, 10, 49), i).find((x) => x.id === 'level');
    expect(t).toBeTruthy();
    expect(t!.go).toBe('grow');
    expect(t!.u).toBe(3);
    expect(t!.text).toContain('낮아요');
  });
  it('다 자란 몬스터로는 보내지 않는다: 별을 더 올릴 수 있는 캐릭터로, 아무도 없으면 편성으로', () => {
    const ids = ['m_imp', 'k_fire', 'm_slime', 'm_lava_slime'];
    const b = lose(ids, 10, 49), i = info(ids, 60, 80);
    for (const x of i.team) x.cap = 60;
    expect(loseTips(b, i, 9).find((x) => x.id === 'level')).toMatchObject({ go: 'grow', u: 2 });
    i.team = i.team.filter((x) => x.c !== 'k_fire');
    expect(loseTips(b, i, 9).find((x) => x.id === 'level')).toMatchObject({ go: 'team', u: 0 });
  });
  it('보스에게 불리한 캐릭터가 둘 이상이면 속성을 짚고 편성으로 보낸다', () => {
    const ids = ['k_nature', 'm_slime', 'k_wind', 'k_earth'];
    const b = lose(ids, 14, 39);
    const boss = b.units.find((u) => u.boss) ?? b.units.filter((u) => u.side === 1 && !u.dead).sort((x, y) => y.max - x.max)[0];
    const weak = b.units.filter((u) => u.side === 0 && edge(u.elem, boss.elem) < 0).length;
    const t = loseTips(b, info(ids, 14, 0, { gearOpen: false }), 9).find((x) => x.id === 'elem');
    if (weak >= 2) { expect(t?.go).toBe('team'); expect(t?.text).toContain(weak + '명'); }
    else if (t) expect(t.text).toContain('유리한 캐릭터가 없어요');
  });
  it('장비가 아직 안 열렸으면 장비 이야기를 하지 않는다 · 남는 장비가 있으면 앞에 온다', () => {
    const ids = ['k_earth', 'k_fire', 'k_water', 'k_wind'];
    const b = lose(ids, 10, 49);
    expect(loseTips(b, info(ids, 10, 30, { gearOpen: false }), 9).some((x) => x.go === 'gear')).toBe(false);
    const withSpare = loseTips(b, info(ids, 28, 30, { spareGear: true }), 9);
    expect(withSpare.find((x) => x.id === 'gear')?.fix).toContain('가방');
  });
  it('팀이 비어 있으면 자리를 채우라고 맨 먼저 말한다', () => {
    const ids = ['k_fire', 'k_water'];
    expect(loseTips(lose(ids, 10, 49), info(ids, 10, 30))[0].id).toBe('slot');
  });
  it('힘 모으기를 한 번도 끊지 못하고 필살기를 맞았으면 그것을 짚는다', () => {
    const ids = ['k_earth', 'k_fire', 'k_water', 'k_wind'];
    const b = lose(ids, 20, 49);
    if (b.tally.bossUlts > 0 && b.tally.breaks === 0) expect(loseTips(b, info(ids, 20, 30), 9).some((x) => x.id === 'charge')).toBe(true);
    else expect(loseTips(b, info(ids, 20, 30), 9).some((x) => x.id === 'charge')).toBe(false);
  });
});
