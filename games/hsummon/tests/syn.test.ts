/** 팀 조합 효과 (data.ts SYN · synOf, battle.ts): 켜지는 조건 · '하나만 더' · 전투에 실제로 들어가는 값 · 재생 */
import { describe, expect, it } from 'vitest';
import { CHAR, SET, SYN, SYNS, stageFight, synOf, type Spec } from '../../../supabase/functions/_shared/hsummon/data.ts';
import { Battle, autoPlay, replay } from '../../../supabase/functions/_shared/hsummon/battle.ts';

const sp = (c: string, lv = 30, st = 2): Spec => ({ c, st, lv });
const on = (ids: string[]): Record<string, number> => synOf(ids).on as Record<string, number>;
const row = (ids: string[], id: string) => synOf(ids).rows.find((r) => r.id === id);

describe('조합 효과: 조건', () => {
  it('여덟 가지가 모두 이름 · 그림 · 값을 가진다', () => {
    expect(SYNS.length).toBe(8);
    for (const k of SYNS) { expect(SYN[k].n.length).toBeGreaterThan(0); expect(SYN[k].ic.length).toBeGreaterThan(0); expect(SYN[k].v.length).toBeGreaterThan(0); for (const v of SYN[k].v) expect(Number.isInteger(v) && v > 0).toBe(true); }
  });
  it('종류: 몬스터 · 기사 · 보스가 2 · 3 · 4명일 때 단계가 오른다', () => {
    expect(on(['m_slime', 'k_fire']).pack).toBeUndefined();
    expect(on(['m_slime', 'm_bee', 'k_fire', 'k_water']).pack).toBe(SYN.pack.v[0]);
    expect(on(['m_slime', 'm_bee', 'm_boar', 'k_water']).pack).toBe(SYN.pack.v[1]);
    expect(on(['m_slime', 'm_bee', 'm_boar', 'm_bat']).pack).toBe(SYN.pack.v[2]);
    expect(on(['k_fire', 'k_water', 'k_wind', 'k_earth']).order).toBe(SYN.order.v[2]);
    expect(on(['b_slime', 'b_dragon', 'k_wind', 'k_earth']).lords).toBe(SYN.lords.v[0]);
    expect(on(['b_slime', 'b_dragon', 'k_wind', 'k_earth']).order).toBe(SYN.order.v[0]);
  });
  it('역할: 탱커 + 지원 · 빠른 2 · 원거리 2 · 제어 + 근접', () => {
    expect(on(['k_earth', 'k_water']).wall).toBe(SYN.wall.v[0]);
    expect(on(['k_earth', 'k_fire']).wall).toBeUndefined();
    expect(on(['k_wind', 'k_poison']).blitz).toBe(SYN.blitz.v[0]);
    expect(on(['k_lightning', 'k_nature']).snipe).toBe(SYN.snipe.v[0]);
    expect(on(['b_dragon', 'k_fire']).lock).toBe(SYN.lock.v[0]);
    expect(on(['b_dragon', 'k_wind']).lock).toBeUndefined();
  });
  it('무지개: 네 명의 원소가 모두 달라야 한다 (셋이면 꺼짐)', () => {
    expect(on(['k_fire', 'k_water', 'k_wind', 'k_earth']).prism).toBe(SYN.prism.v[0]);
    expect(on(['k_fire', 'k_water', 'k_wind']).prism).toBeUndefined();
    expect(on(['k_fire', 'k_water', 'k_wind', 'm_slime']).prism).toBeUndefined();
  });
  it('같은 속성 배치 보너스는 예전 그대로 (2 · 3 · 4명)', () => {
    expect(synOf(['k_fire', 'm_imp']).set.fire).toBe(SET.fire.v[0]);
    expect(synOf(['k_fire', 'm_imp', 'm_lava_slime']).set.fire).toBe(SET.fire.v[1]);
    expect(synOf(['k_fire', 'm_imp', 'm_lava_slime', 'm_fire_lizard']).set.fire).toBe(SET.fire.v[2]);
    expect(synOf(['k_fire', 'k_water']).set.fire).toBeUndefined();
  });
  it("'하나만 더': 한 명이 모자란 것만 near 로 나오고, 켜진 것이 앞에 온다", () => {
    const r = synOf(['k_earth', 'k_fire', 'm_slime']).rows;
    expect(row(['k_earth', 'k_fire', 'm_slime'], 'wall')).toMatchObject({ on: false, near: true }); // 지원 하나만 더
    expect(row(['k_earth', 'k_fire', 'm_slime'], 'order')).toMatchObject({ on: true, near: false });
    expect(row(['k_earth', 'k_fire', 'm_slime'], 'pack')).toMatchObject({ near: true });
    expect(row(['k_earth', 'k_fire', 'm_slime'], 'lords')).toBeUndefined(); // 보스는 둘이 모자란다
    const firstNear = r.findIndex((x) => x.near);
    expect(r.slice(0, firstNear).every((x) => x.on)).toBe(true);
    expect(r.slice(firstNear).every((x) => x.near)).toBe(true);
    // 단계가 더 있는 것은 다음 값을 알려 준다
    expect(row(['m_slime', 'm_bee', 'k_fire'], 'pack')?.next).toBe(SYN.pack.v[1]);
    expect(row(['m_slime', 'm_bee', 'm_boar', 'm_bat'], 'pack')?.next).toBe(0);
  });
  it('모르는 id · 빈 팀은 조용히 넘긴다', () => {
    expect(synOf([]).rows).toEqual([]);
    expect(synOf(['nope', 'k_fire']).rows.some((r) => r.on)).toBe(false);
  });
});

describe('조합 효과: 전투', () => {
  const waves = stageFight(12).waves;
  it('몬스터 무리: 몬스터만 체력 · 공격이 오른다', () => {
    const a = new Battle([sp('m_slime'), sp('k_fire'), null, null], waves, 1);
    const b = new Battle([sp('m_slime'), sp('m_bee'), sp('k_fire'), null], waves, 1);
    const hp = (x: Battle, c: string): number => x.units.find((u) => u.side === 0 && u.c === c)!.max;
    const atk = (x: Battle, c: string): number => x.units.find((u) => u.side === 0 && u.c === c)!.atk;
    expect(hp(b, 'm_slime')).toBe(Math.floor((hp(a, 'm_slime') * (100 + SYN.pack.v[0])) / 100));
    expect(atk(b, 'm_slime')).toBe(Math.floor((atk(a, 'm_slime') * (100 + SYN.pack.v[0])) / 100));
    expect(hp(b, 'k_fire')).toBe(hp(a, 'k_fire'));
  });
  it('기사단: 기사가 게이지를 채우고 시작한다 · 기습: 치명타 · 집중 사격: 원거리 공격', () => {
    const b = new Battle([sp('k_fire'), sp('k_wind'), sp('k_poison'), sp('m_slime')], waves, 1);
    for (const u of b.units.filter((x) => x.side === 0)) expect(u.gauge).toBe(CHAR[u.c].kind === 'knight' ? SYN.order.v[1] : 0);
    expect(b.syn.blitz).toBe(SYN.blitz.v[0]);
    const solo = new Battle([sp('k_fire'), null, null, null], waves, 1);
    expect(b.units[0].crit).toBe(solo.units[0].crit + SYN.blitz.v[0]);
    const r1 = new Battle([sp('k_lightning'), null, null, null], waves, 1), r2 = new Battle([sp('k_lightning'), sp('k_nature'), null, null], waves, 1);
    expect(r2.units[0].atk).toBe(Math.floor((r1.units[0].atk * (100 + SYN.snipe.v[0])) / 100));
  });
  it('적에게는 켜지지 않는다', () => {
    const b = new Battle([sp('k_fire'), null, null, null], [[{ c: 'm_slime', st: 1, lv: 5 }, { c: 'm_bee', st: 1, lv: 5 }, { c: 'm_boar', st: 1, lv: 5 }]], 1);
    expect(b.syn.pack).toBeUndefined();
    const plain = new Battle([sp('k_water'), null, null, null], [[{ c: 'm_slime', st: 1, lv: 5 }]], 1);
    expect(b.units.find((u) => u.side === 1 && u.c === 'm_slime')!.max).toBe(plain.units.find((u) => u.side === 1)!.max);
  });
  it('아레나 (duel) 에서는 조합 효과가 꺼지고, 같은 속성 배치 보너스는 남는다', () => {
    const my = [sp('k_fire'), sp('m_imp'), sp('k_wind'), sp('k_poison')];
    const a = new Battle(my, waves, 1), d = new Battle(my, waves, 1, { duel: true });
    expect(Object.keys(a.syn).length).toBeGreaterThan(0);
    expect(d.syn).toEqual({});
    expect(d.set).toEqual(a.set);
    expect(d.units[0].gauge).toBe(0);
  });
  it('조합이 켜진 전투도 같은 씨앗 · 같은 입력이면 같은 결과로 다시 돌아간다', () => {
    const my = [sp('k_earth', 20), sp('k_fire', 20), sp('k_water', 20), sp('k_wind', 20)];
    const { result, inputs } = autoPlay(my, waves, 77);
    expect(replay(my, waves, 77, {}, inputs)).toEqual(result);
  });
});
