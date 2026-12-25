import { describe, expect, it } from 'vitest';
import { Battle, autoPlay, replay, statusOf, type BU } from '../../../supabase/functions/_shared/hsummon/battle.ts';
import { BOSSES, BOSS_HINT, CHAR, CHARS, HARD, HS_RULES, K, REGIONS, ST_INFO, STAGES, basicOf, hardLevel, pasNote, stageFight, stageLevel, towerFight, type Pas, type Spec } from '../../../supabase/functions/_shared/hsummon/data.ts';
import { Rng } from '../../../supabase/functions/_shared/hsummon/rng.ts';
import { ACH, RuleError, cleanState, fightMinMs, hardOpen, hardRegionOpen, hardStars, newState, runAction, type ActionId, type HsState } from '../../../supabase/functions/_shared/hsummon/rules.ts';

/* eslint-disable @typescript-eslint/no-explicit-any */
const T0 = Date.UTC(2026, 11, 24, 3, 0, 0);
const DAY = 86_400_000;
/** 1 대 1 (또는 여럿) 전투판. 적은 pas: true 로 고유 능력을 켠다 */
const duel = (my: (string | Spec)[], foes: (string | Spec)[], seed = 5): Battle => {
  const sp = (x: string | Spec, foe: boolean): Spec => (typeof x === 'string' ? { c: x, st: 3, lv: 40, ...(foe ? { pas: true } : {}) } : x);
  return new Battle(my.map((x) => sp(x, false)), [foes.map((x) => sp(x, true))], seed);
};
const me = (b: Battle, n = 0): BU => b.units.filter((u) => u.side === 0)[n];
const foe = (b: Battle, n = 0): BU => b.units.filter((u) => u.side === 1)[n];
const hit = (b: Battle, u: BU, d: BU, mul = 100): number => (b as any).hit(u, d, mul, 0, basicOf(u.def), false);
/** u 의 차례가 올 때까지 다른 유닛은 자동으로 움직인다 */
const until = (b: Battle, u: BU): boolean => { for (let i = 0; i < 200; i++) { const x = b.turn(); if (!x) return false; if (x === u) return true; const [a, t] = b.ai(x); b.act(a, t); } return false; };
const evs = (b: Battle, t: string, k?: string): any[] => b.ev.filter((e: any) => e.t === t && (k === undefined || e.k === k));

describe('고유 능력', () => {
  it('53 캐릭터 모두 고유 능력이 하나씩 있고, 한 줄 설명이 나온다 (16가지)', () => {
    expect(CHARS.length).toBe(53);
    const kinds = new Set<string>();
    for (const c of CHARS) {
      expect(c.pas, c.id).toBeTruthy();
      const note = pasNote(c.pas);
      expect(note.length, c.id).toBeGreaterThan(4);
      expect(note.length, c.id).toBeLessThanOrEqual(30);
      expect(note).not.toMatch(/undefined|NaN/);
      kinds.add(c.pas.k);
    }
    expect(kinds.size).toBe(16);
  });
  it('내 캐릭터는 늘 켜지고, 적은 pas 가 있을 때만 켜진다 · 덧붙은 능력(ex)은 따로 붙는다', () => {
    const b = new Battle([{ c: 'k_gravity', st: 1, lv: 1 }], [[{ c: 'm_treant', st: 1, lv: 1 }, { c: 'm_treant', st: 1, lv: 1, pas: true }, { c: 'm_slime', st: 1, lv: 1, ex: [{ k: 'rage' }] }]], 1);
    expect(me(b).pas.map((p) => p.k)).toEqual(['thorns']);
    expect(foe(b, 0).pas).toEqual([]);
    expect(foe(b, 1).pas.map((p) => p.k)).toEqual(['thorns']);
    expect(foe(b, 2).pas.map((p) => p.k)).toEqual(['rage']);
  });
  it('vs: 그 상태인 적에게 피해가 는다 (불 기사 · 화상 +25%)', () => {
    const dmg = (burn: boolean): number => { const b = duel(['k_fire'], ['m_ice_golem']); const d = foe(b); d.shield = 0; if (burn) { d.burn = 2; d.burnDmg = 1; } return hit(b, me(b), d); };
    const a = dmg(false), c = dmg(true);
    expect(c).toBeGreaterThan(a);
    expect(Math.abs(c - Math.floor((a * 125) / 100))).toBeLessThanOrEqual(2);
  });
  it('shield: 시작 때 보호막 (빛 기사는 아군 전체 5%, 슬라임은 자기 10%)', () => {
    const b = duel(['k_light', 'm_slime', 'k_fire'], ['m_ice_golem']);
    expect(me(b, 0).shield).toBe(Math.floor((me(b, 0).max * 5) / 100));
    expect(me(b, 1).shield).toBe(Math.floor((me(b, 1).max * 5) / 100) + Math.floor((me(b, 1).max * 10) / 100));
    expect(me(b, 2).shield).toBe(Math.floor((me(b, 2).max * 5) / 100));
    expect(foe(b).shield).toBe(Math.floor((foe(b).max * 15) / 100));
  });
  it('first: 시작 때 행동 게이지 (하늘의 지배자는 가장 먼저 움직인다)', () => {
    const b = duel(['k_fire', 'k_wind'], [{ c: 'b_sky', st: 1, lv: 1, pas: true }, 'm_rabbit']);
    expect(b.turn()).toBe(foe(b, 0));
    const w = duel(['k_wind'], ['m_rabbit']);
    expect(me(w).av).toBeGreaterThanOrEqual(K.ready / 2);
  });
  it('kill: 적을 쓰러뜨리면 게이지 (어둠 기사 +30) · 체력 회복 (박쥐 20%)', () => {
    const b = duel([{ c: 'k_dark', st: 4, lv: 80 }], [{ c: 'm_slime', st: 1, lv: 1 }, { c: 'm_slime', st: 1, lv: 1 }]);
    const u = me(b); u.gauge = 0;
    hit(b, u, foe(b), 900);
    expect(foe(b).dead).toBe(true);
    expect(u.gauge).toBeGreaterThanOrEqual(30);
    const c = duel([{ c: 'm_bat', st: 3, lv: 60 }], [{ c: 'm_slime', st: 1, lv: 1 }, { c: 'm_slime', st: 1, lv: 1 }]);
    const v = me(c); v.hp = 1;
    hit(c, v, foe(c), 900);
    expect(v.hp).toBe(1 + Math.floor((v.max * 20) / 100));
  });
  it('avenge: 아군이 쓰러지면 공격이 오르거나 (3번까지) 모두에게 보호막', () => {
    const b = duel(['m_yeti', 'm_slime', 'm_slime', 'm_slime'], ['m_ice_golem']);
    const y = me(b), base = b.attack(y);
    for (let n = 1; n <= 3; n++) (b as any).kill(me(b, n), null);
    expect(y.avg).toBe(60);
    expect(b.attack(y)).toBe(Math.floor((base * 160) / 100));
    const c = duel(['b_guardian', 'k_fire', 'm_boar'], ['m_ice_golem']);
    (c as any).kill(me(c, 2), null);
    expect(me(c, 0).shield).toBe(Math.floor((me(c, 0).max * 15) / 100));
    expect(me(c, 1).shield).toBe(Math.floor((me(c, 1).max * 15) / 100));
  });
  it('counter: 공격받으면 확률로 반격한다 (한 번의 공격에 한 번, 되받아치지 않는다)', () => {
    let seen = 0;
    for (let seed = 1; seed <= 12; seed++) {
      const b = duel(['k_fire'], [{ c: 'b_tower', st: 1, lv: 40, pas: true, ex: [{ k: 'counter', p: 100 }] }], seed);
      const u = me(b);
      if (!until(b, u)) continue;
      const hp = u.hp, n = b.ev.length;
      b.act(0, foe(b).i);
      const after = b.ev.slice(n) as any[];
      const back = after.filter((e) => e.t === 'hit' && e.tg === u.i);
      expect(after.some((e) => e.t === 'st' && e.k === 'counter')).toBe(true);
      expect(back.length).toBeGreaterThanOrEqual(1);
      expect(back.length).toBeLessThanOrEqual(2);
      expect(u.hp).toBeLessThan(hp);
      seen++;
    }
    expect(seen).toBeGreaterThan(6);
  });
  it('thorns: 받은 피해의 일부를 되돌린다 — 그것으로 쓰러지지는 않는다', () => {
    const b = duel(['k_fire'], ['m_treant'], 3);
    const u = me(b);
    expect(until(b, u)).toBe(true);
    const hp = u.hp, n = b.ev.length;
    b.act(0, foe(b).i);
    const hitEv = (b.ev.slice(n) as any[]).find((e) => e.t === 'hit');
    const th = (b.ev.slice(n) as any[]).find((e) => e.t === 'dot' && e.k === 'thorns');
    expect(th.tg).toBe(u.i);
    expect(th.dmg).toBe(Math.floor((hitEv.dmg * 15) / 100));
    expect(u.hp).toBe(hp - th.dmg);
    const c = duel(['k_fire'], ['m_treant'], 3);
    const w = me(c);
    until(c, w); w.hp = 1;
    c.act(0, foe(c).i);
    expect(w.dead).toBe(false);
    expect(w.hp).toBe(1);
  });
  it('critHeal: 치명타를 내면 체력을 되찾는다', () => {
    let crit = 0;
    for (let seed = 1; seed <= 400 && crit < 3; seed++) {
      const b = duel(['m_boar'], ['m_ice_golem'], seed);
      const u = me(b); u.hp = 1;
      const n = b.ev.length;
      hit(b, u, foe(b));
      const e = (b.ev.slice(n) as any[]).find((x) => x.t === 'hit');
      expect(u.hp).toBe(e.crit ? 1 + Math.floor((u.max * 6) / 100) : 1);
      if (e.crit) crit++;
    }
    expect(crit).toBe(3);
  });
  it('immune: 그 상태에 걸리지 않는다 (땅 기사 · 기절, 미라 · 화상과 독)', () => {
    const b = duel(['k_earth', 'm_mummy', 'k_fire'], ['m_ice_golem']);
    const f = foe(b);
    for (const k of ['stun', 'burn', 'poison'] as const) for (let n = 0; n < 3; n++) (b as any).debuff(f, me(b, n), { k, p: 100, t: 2 }, 100);
    expect([me(b, 0).stun, me(b, 0).burn, me(b, 0).poison]).toEqual([0, 2, 1]);
    expect([me(b, 2).stun, me(b, 2).burn, me(b, 2).poison]).toEqual([2, 2, 1]);
    expect([me(b, 1).stun, me(b, 1).burn, me(b, 1).poison]).toEqual([2, 0, 0]);
    const c = duel(['k_earth'], ['m_ice_golem']);
    (c as any).debuff(foe(c), me(c), { k: 'stun', p: 100, t: 1 }, 0);
    expect(me(c).stun).toBe(0);
    expect(evs(c, 'st', 'immune').length).toBe(1);
  });
  it('cleanse: 회복시킬 때 화상 · 독 · 출혈을 지운다 (독의 회복 절반보다 먼저)', () => {
    const b = duel(['k_water', 'k_fire'], ['m_ice_golem']);
    const d = me(b, 1); d.hp = 1; d.burn = 2; d.poison = 3; d.poisonT = 3; d.bleed = 2;
    (b as any).boon(me(b, 0), d, { k: 'heal', v: 20 }, 100);
    expect([d.burn, d.poison, d.bleed]).toEqual([0, 0, 0]);
    expect(d.hp).toBe(1 + Math.floor((d.max * 20) / 100));
    // 정화가 없는 회복은 독에 걸리면 절반
    const c = duel(['k_light', 'k_fire'], ['m_ice_golem']);
    const e = me(c, 1); e.hp = 1; e.poison = 3; e.poisonT = 3;
    (c as any).boon(me(c, 0), e, { k: 'heal', v: 20 }, 100);
    expect(e.poison).toBe(3);
    expect(e.hp).toBeLessThan(1 + Math.floor((e.max * 20) / 100));
  });
  it('onHit: 기본 공격에 상태를 싣는다 (독 기사는 늘 독)', () => {
    const b = duel(['k_poison'], ['m_ice_golem'], 4);
    const u = me(b);
    expect(until(b, u)).toBe(true);
    const before = foe(b).poison;
    b.act(0, foe(b).i);
    expect(foe(b).poison).toBe(before + 1);
  });
  it('dot: 자기가 건 화상 · 독이 더 아프다 (+50%)', () => {
    const tick = (c: string): number => { const b = duel([c, 'k_fire'], ['m_ice_golem']); (b as any).debuff(me(b, 0), foe(b), { k: 'burn', p: 100, t: 2 }, 1000); return foe(b).burnDmg; };
    expect(tick('m_fire_lizard')).toBe(Math.floor((tick('m_imp') * 150) / 100));
    const b = duel(['b_serpent'], ['m_ice_golem']);
    (b as any).debuff(me(b), foe(b), { k: 'poison', p: 100, n: 1 }, 0);
    expect(foe(b).poisonPm).toBe(15);
  });
  it('revive · rage: 되살아남과 분노는 예전 그대로', () => {
    const b = duel([{ c: 'k_fire', st: 4, lv: 80 }], [{ c: 'b_slime', st: 1, lv: 1, pas: true }], 2);
    for (;;) { const u = b.turn(); if (!u) break; const [a, t] = b.ai(u); b.act(a, t); }
    expect(evs(b, 'revive').length).toBe(1);
    expect(b.over).toBe(1);
    const c = duel(['b_fallen'], ['m_ice_golem']);
    const u = me(c), full = c.attack(u);
    u.hp = Math.floor(u.max / 5);
    expect(c.attack(u)).toBeGreaterThan(Math.floor((full * 135) / 100));
  });
});

describe('상태와 연계', () => {
  it('상태마다 이름과 한 줄 설명이 있다', () => {
    for (const k of ['burn', 'poison', 'stun', 'bind', 'slow', 'atkdn', 'wet', 'shock', 'bleed', 'taunt', 'shield', 'defup', 'dmgdn', 'haste', 'atkup', 'charging']) {
      expect(ST_INFO[k].n.length, k).toBeGreaterThan(0);
      expect(ST_INFO[k].d.length, k).toBeLessThanOrEqual(46);
    }
    const b = duel(['k_fire'], ['m_ice_golem']);
    const d = foe(b); d.wet = 2; d.bleed = 1; d.shock = 2;
    expect(statusOf(d).map((x) => x.k)).toEqual(['wet', 'shock', 'bleed', 'shield']);
  });
  it('젖음: 물 속성에게 맞으면 젖는다 (2턴)', () => {
    const b = duel(['k_water'], ['m_ice_golem']);
    hit(b, me(b), foe(b));
    expect(foe(b).wet).toBe(K.wetTurns);
    expect(evs(b, 'st', 'wet').length).toBe(1);
    const c = duel(['k_fire'], ['m_ice_golem']);
    hit(c, me(c), foe(c));
    expect(foe(c).wet).toBe(0);
  });
  it('젖음 + 번개: 피해 +30%, 젖음이 사라지고 감전된다 · 감전은 받는 피해 +15%', () => {
    const dmg = (wet: boolean, shock = false, by = 'm_doll'): number => { const b = duel([{ c: by, st: 3, lv: 40 }, 'k_fire'], ['m_ice_golem']); const d = foe(b); d.shield = 0; if (wet) d.wet = 2; if (shock) d.shock = 2; const v = hit(b, me(b), d); if (wet && by === 'm_doll') { expect(d.wet).toBe(0); expect(d.shock).toBe(K.shockTurns); } return v; };
    // m_doll (번개) 은 감전된 적에게 +25% 가 더 붙으니 감전 배율은 다른 속성으로 잰다
    const a = dmg(false), w = dmg(true);
    expect(Math.abs(w - Math.floor((a * 130) / 100))).toBeLessThanOrEqual(2);
    const f = dmg(false, false, 'm_imp'), s = dmg(false, true, 'm_imp');
    expect(Math.abs(s - Math.floor((f * 115) / 100))).toBeLessThanOrEqual(2);
  });
  it('출혈: 맞을 때마다 최대 체력의 1.5% (보스는 0.8%) — 여러 번 때리면 그만큼', () => {
    const b = duel(['k_fire'], ['m_ice_golem', { c: 'b_tower', st: 1, lv: 40, boss: true }]);
    const d = foe(b, 0), bo = foe(b, 1); d.shield = 0;
    d.bleed = 2; bo.bleed = 2;
    hit(b, me(b), d); hit(b, me(b), d); hit(b, me(b), bo);
    const bl = evs(b, 'dot', 'bleed');
    expect(bl.map((e) => e.dmg)).toEqual([Math.floor((d.max * 15) / 1000), Math.floor((d.max * 15) / 1000), Math.floor((bo.max * 8) / 1000)]);
    // 출혈을 거는 기술
    for (const c of ['m_snow_wolf', 'm_bat', 'b_fallen']) expect(CHAR[c].sk.fx?.some((f) => f.k === 'bleed'), c).toBe(true);
  });
  it('화상 + 바람: 불이 옆 적 하나에게 번진다 (한 번의 행동에 한 번)', () => {
    const b = duel(['k_wind'], ['m_ice_golem', 'm_ice_golem', 'm_ice_golem'], 6);
    const u = me(b);
    foe(b, 0).burn = 2; foe(b, 0).burnDmg = 77;
    expect(until(b, u)).toBe(true);
    foe(b, 0).burn = 2; foe(b, 0).burnDmg = 77;
    b.act(0, foe(b, 0).i);
    const burning = [0, 1, 2].filter((n) => foe(b, n).burn > 0);
    expect(burning.length).toBe(2);
    expect(foe(b, burning[1]).burnDmg).toBe(77);
  });
  it('턴이 지나면 풀린다 · 쓰러지면 지워진다', () => {
    const b = duel(['k_fire'], ['m_ice_golem']);
    const d = foe(b); d.wet = 1; d.shock = 1; d.bleed = 1;
    (b as any).finish(d);
    expect([d.wet, d.shock, d.bleed]).toEqual([0, 0, 0]);
    d.wet = 2; d.shock = 2; d.bleed = 2;
    (b as any).kill(d, null);
    expect([d.wet, d.shock, d.bleed]).toEqual([0, 0, 0]);
  });
  it('자동 전투: 정화하는 캐릭터는 화상 · 독에 걸린 아군이 있으면 회복 기술을 쓴다', () => {
    const b = duel(['k_water', 'k_fire'], ['m_ice_golem'], 9);
    const u = me(b);
    expect(until(b, u)).toBe(true);
    for (const x of b.units) if (x.side === 0) x.hp = x.max;
    me(b, 1).poison = 3; me(b, 1).poisonT = 3; u.cd = 0;
    expect(b.ai(u)[0]).toBe(1);
  });
  it('새 규칙으로도 같은 씨앗 · 같은 입력이면 같은 결과 (서버 재현)', () => {
    for (const id of [9, 29, 39, 69]) for (const hard of [false, true]) {
      const f = stageFight(id, hard);
      const my: Spec[] = ['k_earth', 'k_wind', 'k_water', 'k_lightning'].map((c) => ({ c, st: 4, lv: 80, gear: [['w_r1', 5], ['a_r1', 5], ['x_r1', 5]] }));
      const a = autoPlay(my, f.waves, 4242 + id, { rule: f.rule });
      const r = replay(my, f.waves, 4242 + id, { rule: f.rule }, a.inputs);
      expect(r).toEqual(a.result);
    }
  });
});

describe('보스 공략', () => {
  it('보스 10종 모두 하는 일 · 맞서는 법 · 추천 캐릭터가 있다', () => {
    for (const id of BOSSES) {
      const h = BOSS_HINT[id];
      expect(h, id).toBeTruthy();
      expect(h.does.length + h.tip.length, id).toBeLessThanOrEqual(52);
      expect(h.pick.length).toBeGreaterThanOrEqual(2);
      for (const c of h.pick) expect(CHAR[c], c).toBeTruthy();
    }
  });
  it('보통: 보스와 중간 대장만 고유 능력을 쓴다 · 탑은 40층부터 몬스터도 쓴다', () => {
    for (let id = 0; id < STAGES; id++) for (const s of stageFight(id).waves.flat()) expect(!!s.pas, `${id} ${s.c}`).toBe(!!s.boss || !!s.big);
    expect(towerFight(39).waves.flat().filter((s) => !s.boss).every((s) => !s.pas)).toBe(true);
    expect(towerFight(40).waves.flat().every((s) => s.pas)).toBe(true);
  });
  it('맞서는 편성이 실제로 통한다: 지하 호수의 대뱀에게는 정화, 서리 드래곤에게는 기절 면역', () => {
    const rate = (id: number, hard: boolean, lv: number, team: string[]): number => { const f = stageFight(id, hard); const my: Spec[] = team.map((c) => ({ c, st: 3, lv, gear: [['w_r1', 0], ['a_r1', 0], ['x_r1', 0]] })); let w = 0; for (let i = 0; i < 20; i++) if (autoPlay(my, f.waves, 900 + i * 31, { rule: f.rule }).result.win) w++; return w; };
    const hurt = (id: number, team: string[], k: 'poison' | 'stun'): number => { const f = stageFight(id); const my: Spec[] = team.map((c) => ({ c, st: 3, lv: stageLevel(id) })); let n = 0; for (let i = 0; i < 10; i++) { const b = new Battle(my, f.waves, 70 + i, { rule: f.rule }); for (;;) { const u = b.turn(); if (!u) break; if (u.side === 0 && u[k] > 0) n++; const [a, t] = b.ai(u); b.act(a, t); } } return n; };
    // 지하 호수의 대뱀 (3지역): 물 기사가 있으면 독에 걸린 채 맞는 턴이 줄어든다
    expect(hurt(29, ['k_earth', 'k_fire', 'k_water', 'k_lightning'], 'poison')).toBeLessThan(hurt(29, ['k_earth', 'k_fire', 'k_light', 'k_lightning'], 'poison'));
    // 서리 드래곤 (5지역): 땅 기사는 얼지 않는다
    expect(hurt(49, ['k_earth'], 'stun')).toBe(0);
    expect(rate(49, false, 50, ['k_earth', 'k_fire', 'k_water', 'k_lightning'])).toBeGreaterThanOrEqual(18);
  });
});

describe('어려움 난이도', () => {
  function world(seed = 1) {
    const rng = new Rng(seed);
    let s: HsState = newState(T0);
    let now = T0;
    const act = (a: ActionId, ...args: unknown[]) => { const r = runAction(JSON.parse(JSON.stringify(s)) as HsState, a, args, { now, rnd: () => rng.next(), sia: 1000 }); s = r.state; return r; };
    return { get s() { return s; }, set s(v: HsState) { s = v; }, act, skip: (ms: number) => { now += ms; } };
  }
  const err = (f: () => unknown): string => { try { f(); } catch (e) { if (e instanceof RuleError) return e.message; throw e; } return ''; };
  /** 최고로 키운 팀을 쥔 세계 */
  const strong = (seed = 1) => {
    const w = world(seed);
    const s = w.s;
    s.chars = ['k_earth', 'b_giant', 'k_water', 'k_lightning'].map((c, i) => ({ u: i + 1, c, st: 4, lv: 80, tr: 5, lk: 0, g: [0, 0, 0] }));
    s.nid = 10; s.starter = 'k_fire';
    s.team = [1, 2, 3, 4];
    for (const c of CHARS) s.dex[c.id] = 4;
    return w;
  };
  const win = (w: ReturnType<typeof world>, id: number, hard: boolean): ReturnType<typeof runAction>['out'] => {
    w.act('start', 'stage', id, hard ? 1 : 0);
    const run = w.s.run!;
    const f = stageFight(id, hard);
    const a = autoPlay(run.my, f.waves, run.seed, { rule: f.rule });
    expect(a.result.win, `stage ${id} hard ${hard}`).toBe(true);
    w.skip(fightMinMs(a.result.acts)); // 전투에 걸리는 시간 (바로 낸 승리는 'too fast')
    return w.act('finish', a.inputs).out;
  };
  it('적: 레벨 61 … 89, 모든 적이 고유 능력 + 지역 특성, 보통보다 세다', () => {
    expect([hardLevel(0), hardLevel(69), hardLevel(99)]).toEqual([61, 80, 89]);
    for (let id = 1; id < STAGES; id++) expect(hardLevel(id)).toBeGreaterThanOrEqual(hardLevel(id - 1));
    expect(HARD.affix.length).toBe(10);
    for (let id = 0; id < STAGES; id++) {
      const r = Math.floor(id / 10), n = stageFight(id), h = stageFight(id, true);
      expect(h.waves.length).toBe(n.waves.length);
      for (const s of h.waves.flat()) { expect(s.pas).toBe(true); expect(s.ex).toEqual([HARD.affix[r].pas]); expect(s.lv).toBe(hardLevel(id)); expect(s.hpM!).toBeGreaterThanOrEqual(HARD.hp[r]); }
      expect(h.waves.flat().map((s) => s.c)).toEqual(n.waves.flat().map((s) => s.c));
    }
    for (let r = 1; r < 10; r++) { expect(HARD.hp[r]).toBeGreaterThanOrEqual(HARD.hp[r - 1]); expect(HARD.atk[r]).toBeGreaterThanOrEqual(HARD.atk[r - 1]); }
    for (const a of HARD.affix) expect(pasNote(a.pas as Pas).length).toBeGreaterThan(4);
    // 지역 특성이 실제로 붙는다: 1지역은 보호막을 두르고 시작
    const b = new Battle([{ c: 'k_fire', st: 4, lv: 80 }], stageFight(0, true).waves, 1);
    for (const u of b.units.filter((x) => x.side === 1)) expect(u.shield).toBeGreaterThanOrEqual(Math.floor((u.max * 15) / 100));
  });
  it('열림: 그 지역의 보통 보스를 깨야 열리고, 지역 안에서는 차례대로', () => {
    const w = strong();
    expect(hardRegionOpen(w.s, 0)).toBe(false);
    expect(err(() => w.act('start', 'stage', 0, 1))).toBe('locked');
    for (let i = 0; i < 10; i++) w.s.stars[i] = 3;
    expect(hardRegionOpen(w.s, 0)).toBe(true);
    expect(hardRegionOpen(w.s, 1)).toBe(false);
    expect([hardOpen(w.s, 0), hardOpen(w.s, 1), hardOpen(w.s, 10)]).toEqual([true, false, false]);
    expect(err(() => w.act('start', 'stage', 1, 1))).toBe('locked');
    expect(err(() => w.act('start', 'stage', 10, 1))).toBe('locked');
    win(w, 0, true);
    expect(hardOpen(w.s, 1)).toBe(true);
    // 2지역은 앞 지역의 어려움과 상관없이, 2지역 보통 보스만 깨면 열린다
    for (let i = 10; i < 20; i++) w.s.stars[i] = 1;
    expect(hardOpen(w.s, 10)).toBe(true);
  });
  it('보상: 별 · 첫 클리어 다이아가 보통과 따로, 보스 첫 클리어는 장비 뽑기권', () => {
    const w = strong(3);
    for (let i = 0; i < 10; i++) w.s.stars[i] = 3;
    const normal = [...w.s.stars];
    const dia0 = w.s.dia, gold0 = w.s.gold;
    const out = win(w, 0, true) as any;
    expect(out.hard).toBe(true);
    expect(out.first).toBe(true);
    expect(w.s.hstars[0]).toBe(out.stars);
    expect(w.s.stars).toEqual(normal);
    expect(w.s.dia - dia0).toBe(K.hFirstDia + (out.stars === 3 ? K.hStarDia : 0));
    expect(w.s.gold - gold0).toBe(hardLevel(0) * K.hGold);
    expect(w.s.run).toBeNull();
    // 다시 깨면 첫 클리어 보상은 없다
    const dia1 = w.s.dia;
    const again = win(w, 0, true) as any;
    expect(again.first).toBeFalsy();
    expect(w.s.dia - dia1).toBe(out.stars < 3 && again.stars === 3 ? K.hStarDia : 0);
    // 보스
    for (let i = 0; i < 9; i++) w.s.hstars[i] = 3;
    const tg0 = w.s.tg, dia2 = w.s.dia;
    const boss = win(w, 9, true) as any;
    expect(w.s.tg - tg0).toBe(K.hBossTg);
    expect(w.s.dia - dia2).toBe(K.hFirstBossDia + (boss.stars === 3 ? K.hStarDia : 0));
    expect(hardStars(w.s)).toBe(27 + boss.stars);
  });
  it('미션 · 업적: 어려움도 스테이지 클리어로 세고, 어려움 업적이 따로 있다', () => {
    const w = strong(5);
    for (let i = 0; i < 10; i++) w.s.stars[i] = 3;
    const before = JSON.stringify(w.s.dm) + JSON.stringify(w.s.wm);
    win(w, 0, true);
    expect(JSON.stringify(w.s.dm) + JSON.stringify(w.s.wm)).not.toBe(before);
    const hs = ACH.find((a) => a.id === 'hstars')!, hr = ACH.find((a) => a.id === 'hregion')!;
    expect(hs.tiers).toEqual([30, 100, 210, 300]);
    expect(hr.tiers).toEqual([1, 3, 5, 7, 10]);
    expect(hr.val(w.s)).toBe(0);
    for (let i = 0; i < 10; i++) w.s.hstars[i] = 3;
    expect([hs.val(w.s), hr.val(w.s)]).toEqual([30, 1]);
    const dia = w.s.dia;
    w.act('ach', 'hstars');
    w.act('ach', 'hregion');
    expect(w.s.dia).toBeGreaterThan(dia);
    expect(err(() => w.act('ach', 'hstars'))).not.toBe('');
  });
  it('소탕: 어려움 별 3개인 곳만, 하루 3번을 보통 소탕과 따로 센다', () => {
    const w = strong(7);
    for (let i = 0; i < 10; i++) w.s.stars[i] = 3;
    expect(err(() => w.act('sweep', 0, 1, 1))).toBe('locked');
    w.s.hstars[0] = 2;
    expect(err(() => w.act('sweep', 0, 1, 1))).toBe('locked');
    w.s.hstars[0] = 3;
    const gold = w.s.gold;
    w.act('sweep', 0, 1, 1);
    expect(w.s.gold - gold).toBe(hardLevel(0) * K.hGold);
    expect([w.s.sweep.h, w.s.sweep.used]).toEqual([1, 0]);
    expect(err(() => w.act('sweep', 0, 3, 1))).toBe('no entry');
    w.act('sweep', 0, 1, 1); w.act('sweep', 0, 1, 1);
    expect(err(() => w.act('sweep', 0, 1, 1))).toBe('no entry');
    // 보통 소탕은 그대로 남아 있다
    w.act('sweep', 0, 5);
    expect([w.s.sweep.h, w.s.sweep.used]).toEqual([3, 5]);
    // 다음 날 다시 찬다
    w.skip(DAY);
    w.act('sweep', 0, 3, 1);
    expect(w.s.sweep.h).toBe(3);
  });
  it('옛 저장: 어려움 기록이 없으면 빈 기록으로 읽는다 · 이상한 값은 고친다', () => {
    const old = JSON.parse(JSON.stringify(newState(T0))) as any;
    delete old.hstars; delete old.sweep.h;
    old.stars[0] = 3; old.dia = 777;
    const s = cleanState(old, T0);
    expect(s.hstars).toEqual(Array.from({ length: STAGES }, () => 0));
    expect(s.sweep.h).toBe(0);
    expect([s.stars[0], s.dia]).toEqual([3, 777]);
    const bad = JSON.parse(JSON.stringify(newState(T0))) as any;
    // 짧은 기록 (스테이지가 적던 때의 저장)은 지우지 않고 뒤를 0 으로 채운다
    bad.hstars = [9, -1, 2.7, 'x'];
    expect(cleanState(bad, T0).hstars).toEqual(Array.from({ length: STAGES }, (_, i) => [3, 0, 2, 0][i] ?? 0));
    bad.hstars = Array.from({ length: STAGES }, (_, i) => (i === 0 ? 9 : i === 1 ? -4 : i === 2 ? 2.7 : 1));
    expect(cleanState(bad, T0).hstars.slice(0, 4)).toEqual([3, 0, 2, 1]);
    // 옛 규칙 버전으로 시작한 전투는 버린다
    const run = JSON.parse(JSON.stringify(newState(T0))) as any;
    run.run = { k: 'stage', id: 0, tier: 0, seed: 1, my: [], at: T0, v: HS_RULES - 1 };
    expect(cleanState(run, T0).run).toBeNull();
  });
  it('보통 전투는 어려움 기록을 건드리지 않는다', () => {
    const w = strong(9);
    win(w, 0, false);
    expect(w.s.stars[0]).toBeGreaterThan(0);
    expect(hardStars(w.s)).toBe(0);
    expect(REGIONS.length).toBe(10);
  });
});
