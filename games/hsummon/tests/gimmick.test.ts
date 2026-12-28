/** 보스 기믹 (data.ts GM · GIMMICK, battle.ts): 힘 모으기 · 원소 방패 · 반사 태세 · 졸개 소환, 자동 전투의 기본 대응, 재생 */
import { describe, expect, it } from 'vitest';
import { Battle, autoPlay, replay, statusOf, type BU } from '../../../supabase/functions/_shared/hsummon/battle.ts';
import { BOSSES, GIMMICK, GM, GM_INFO, REGIONS, ST_INFO, basicOf, gimmicks, stageFight, stageGm, towerFight, towerGm, wardBreakers, edge, CHAR, type Gm, type Spec } from '../../../supabase/functions/_shared/hsummon/data.ts';
import { handAi, playWith } from '../scripts/hand.ts';

/* eslint-disable @typescript-eslint/no-explicit-any */
const sp = (c: string, lv = 40, x: Partial<Spec> = {}): Spec => ({ c, st: 3, lv, ...x });
const bossOf = (c: string, gm: Gm[], x: Partial<Spec> = {}): Spec => ({ c, st: 1, lv: 40, hpM: 600, boss: true, gm, ...x });
const me = (b: Battle, n = 0): BU => b.units.filter((u) => u.side === 0)[n];
const foe = (b: Battle, n = 0): BU => b.units.filter((u) => u.side === 1)[n];
const hit = (b: Battle, u: BU, d: BU): number => (b as any).hit(u, d, 100, 0, basicOf(u.def), false);
const evs = (b: Battle, k: string): any[] => b.ev.filter((e: any) => e.t === 'st' && e.k === k);

describe('기믹 표', () => {
  it('보스 13 종 모두 기믹이 있고, 설명과 상태 이름이 있다', () => {
    for (const c of BOSSES) { expect(GIMMICK[c]?.length, c).toBeGreaterThanOrEqual(1); for (const k of GIMMICK[c]) { expect(GM_INFO[k].n.length).toBeGreaterThan(0); expect(GM_INFO[k].tip.length).toBeLessThanOrEqual(26); if (GM_INFO[k].st) expect(ST_INFO[GM_INFO[k].st]).toBeTruthy(); } }
  });
  it('세기: 처음 두 지역은 0 · 어려움 2 · 지옥 3 · 탑은 층에 따라', () => {
    expect([stageGm(1, 0), stageGm(2, 0), stageGm(3, 0), stageGm(7, 0), stageGm(8, 0), stageGm(1, 1), stageGm(1, 2)]).toEqual([0, 0, 1, 1, 2, 2, 3]);
    expect([towerGm(5), towerGm(25), towerGm(50), towerGm(75)]).toEqual([0, 1, 2, 3]);
    expect(gimmicks('b_dragon', 1).map((g) => g.k)).toEqual(['charge']);
    expect(gimmicks('b_dragon', 2).map((g) => g.k)).toEqual(['charge', 'ward']);
    expect(gimmicks('m_slime', 3)).toEqual([]);
    expect(GM.charge.pw[0]).toBe(0); // 처음 두 지역: 끊으면 이득일 뿐, 못 끊어도 예전과 같다
  });
  it('지역 보스 · 탑 보스에게만 붙는다 (보스 스테이지의 보스 한 마리)', () => {
    for (let r = 0; r < 10; r++) {
      const w = stageFight(r * 10 + 9).waves.flat();
      expect(w.filter((s) => s.gm).map((s) => s.c)).toEqual([REGIONS[r].boss]);
      expect(stageFight(r * 10 + 4).waves.flat().some((s) => s.gm)).toBe(false);
    }
    expect(towerFight(10).waves.flat().filter((s) => s.gm).length).toBe(1);
    expect(towerFight(11).waves.flat().some((s) => s.gm)).toBe(false);
  });
  it('방패를 깨는 원소는 그 보스에게 유리한 원소다', () => {
    for (const c of BOSSES) { const l = wardBreakers(c); expect(l.length).toBeGreaterThan(0); for (const e of l) expect(edge(e, CHAR[c].elem)).toBeGreaterThan(0); }
  });
});

describe('힘 모으기', () => {
  const mk = (): Battle => new Battle([sp('k_fire'), sp('k_water'), sp('k_wind')], [[bossOf('b_slime', [{ k: 'charge', v: 2, pw: 30 }])]], 3);
  it('모으는 동안 스킬 · 필살기로 두 번 맞히면 끊긴다: 게이지 0 · 기절', () => {
    const b = mk(), boss = foe(b);
    boss.charging = true; boss.gauge = 100; boss.brk = 0;
    const u = me(b);
    (b as any).cur = u; u.cd = 0;
    b.act(1, boss.i);
    expect(boss.charging).toBe(true); expect(boss.brk).toBe(1);
    const u2 = me(b, 1); (b as any).cur = u2; u2.cd = 0;
    b.act(1, boss.i);
    if (boss.brk === 1) { const u3 = me(b, 2); (b as any).cur = u3; u3.cd = 0; b.act(1, boss.i); } // 둘째가 아군 기술이면 셋째로
    expect(boss.charging).toBe(false);
    expect(boss.gauge).toBe(0);
    expect(boss.stun).toBeGreaterThanOrEqual(1);
    expect(evs(b, 'break').length).toBe(1);
  });
  it('기본 공격은 세지 않는다', () => {
    const b = mk(), boss = foe(b);
    boss.charging = true; boss.gauge = 100;
    for (let n = 0; n < 3; n++) { const u = me(b, n); (b as any).cur = u; b.act(0, boss.i); }
    expect(boss.charging).toBe(true); expect(boss.brk).toBe(0);
  });
});

describe('원소 방패', () => {
  const mk = (): Battle => new Battle([sp('k_fire'), sp('k_water')], [[bossOf('b_treant', [{ k: 'ward', v: 50, at: 2, every: 5 }])]], 3);
  it('보스의 둘째 차례에 두르고, 두 차례 뒤에 풀린다', () => {
    const b = mk(), boss = foe(b);
    boss.max = boss.hp = 10_000_000;
    const st = (): void => (b as any).stance(boss);
    st(); expect(boss.ward).toBe(0);
    st();
    expect(boss.ward).toBe(GM.ward.turns);
    expect(statusOf(boss).some((x) => x.k === 'ward')).toBe(true);
    (b as any).stance(boss); (b as any).stance(boss);
    expect(boss.ward).toBe(0);
    expect(evs(b, 'wardoff').length).toBe(1);
  });
  it('유리하지 않은 공격은 절반만 들어가고, 유리한 속성은 깨뜨리며 감전시킨다', () => {
    const b = mk(), boss = foe(b);
    boss.max = boss.hp = 10_000_000;
    const water = me(b, 1), fire = me(b, 0); // 자연 보스: 불이 유리
    expect(edge(fire.elem, boss.elem)).toBeGreaterThan(0);
    expect(edge(water.elem, boss.elem)).toBeLessThanOrEqual(0);
    water.crit = 0; fire.crit = 0;
    const plain = hit(b, water, boss);
    boss.ward = 2;
    const cut = hit(b, water, boss);
    expect(cut).toBeLessThan(plain * 0.62); expect(cut).toBeGreaterThan(plain * 0.4);
    expect(boss.ward).toBe(2);
    hit(b, fire, boss);
    expect(boss.ward).toBe(0);
    expect(boss.shock).toBeGreaterThan(0);
    expect(evs(b, 'wardbreak').length).toBe(1);
  });
});

describe('반사 태세', () => {
  it('때린 쪽이 준 피해의 일부를 돌려받지만 쓰러지지는 않는다 · 다음 차례에 풀린다', () => {
    const b = new Battle([sp('k_fire'), sp('k_water')], [[bossOf('b_fallen', [{ k: 'reflect', v: 100, at: 2, every: 3 }])]], 3);
    const boss = foe(b), u = me(b);
    boss.max = boss.hp = 10_000_000;
    boss.reflect = 100;
    (b as any).cur = u;
    const hp0 = u.hp;
    b.act(0, boss.i);
    expect(u.hp).toBeLessThan(hp0);
    u.hp = 5; (b as any).cur = u;
    b.act(0, boss.i);
    expect(u.dead).toBe(false); expect(u.hp).toBeGreaterThanOrEqual(1);
    (b as any).stance(boss);
    expect(boss.reflect).toBe(0);
  });
  it('자동 전투는 반사 중인 보스 대신 부하를 고른다', () => {
    const b = new Battle([sp('k_fire')], [[bossOf('b_fallen', [{ k: 'reflect', v: 50, at: 2, every: 3 }]), sp('m_slime', 40), sp('m_bee', 40)]], 3);
    const boss = foe(b), u = me(b);
    boss.hp = 1; // 평소라면 체력이 가장 낮은 보스를 친다
    expect(b.pick(u, basicOf(u.def))).toBe(boss.i);
    boss.reflect = 50;
    expect(b.pick(u, basicOf(u.def))).not.toBe(boss.i);
  });
});

describe('졸개 소환', () => {
  it('체력이 절반 아래로 내려가면 한 번, 빈 자리에 부른다', () => {
    const add = [sp('m_slime', 40), sp('m_bee', 40)];
    const b = new Battle([sp('k_fire')], [[bossOf('b_kraken', [{ k: 'summon', v: 50, add }])]], 3);
    const boss = foe(b), u = me(b);
    boss.hp = Math.floor(boss.max / 2) + 1;
    (b as any).cur = u;
    b.act(0, boss.i);
    expect(boss.called).toBe(true);
    expect(b.alive(1).length).toBe(3);
    expect(new Set(b.alive(1).map((x) => x.slot)).size).toBe(3);
    expect(b.ev.filter((e: any) => e.t === 'join').length).toBe(2);
    (b as any).cur = u; b.act(0, boss.i);
    expect(b.units.filter((x) => x.side === 1).length).toBe(3);
  });
  it('불려 온 졸개까지 쓰러뜨려야 이긴다', () => {
    const b = new Battle([sp('k_fire', 60)], [[bossOf('b_kraken', [{ k: 'summon', v: 50, add: [sp('m_slime', 1)] }], { hpM: 100, lv: 5 })]], 3);
    const r = playWith(b, (x, u) => x.ai(u));
    expect(r.win).toBe(true);
    expect(b.units.filter((x) => x.side === 1).every((x) => x.dead)).toBe(true);
    expect(b.units.filter((x) => x.side === 1).length).toBe(2);
  });
});

describe('기믹과 재생 · 손 플레이', () => {
  const my = [sp('k_earth', 30), sp('k_fire', 30), sp('k_water', 30), sp('k_wind', 30)];
  it('기믹 보스전도 같은 씨앗 · 같은 입력이면 같은 결과', () => {
    for (const id of [29, 39, 59, 69]) {
      const f = stageFight(id);
      const { result, inputs } = autoPlay(my, f.waves, 4242 + id, { rule: f.rule });
      expect(replay(my, f.waves, 4242 + id, { rule: f.rule }, inputs), String(id)).toEqual(result);
    }
  });
  it('손 플레이 (scripts/hand.ts) 의 입력도 서버 재생을 통과한다', () => {
    const f = stageFight(49, 1);
    const b = new Battle(my.map((s) => ({ ...s, lv: 60 })), f.waves, 99, { rule: f.rule });
    const r = playWith(b, handAi);
    expect(replay(my.map((s) => ({ ...s, lv: 60 })), f.waves, 99, { rule: f.rule }, r.inputs)).toEqual(b.result());
  });
});
