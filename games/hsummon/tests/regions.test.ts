import { describe, expect, it } from 'vitest';
import { Battle, autoPlay, type BU } from '../../../supabase/functions/_shared/hsummon/battle.ts';
import { BOSSES, BOSS_HINT, CHAR, CHARS, ELEMS, GEARS, HARD, HELL, K, MOBS, REGIONS, STAGES, basicOf, dgFight, hardLevel, hellLevel, pasNote, pickupOf, stageFight, stageLevel, tierLevel, towerBoss, towerFight, type Spec } from '../../../supabase/functions/_shared/hsummon/data.ts';
import { Rng } from '../../../supabase/functions/_shared/hsummon/rng.ts';
import { ACH, RuleError, canTrans, cleanState, dexCount, fightMinMs, hardOpen, hardRegionOpen, hellCleared, hellOpen, hellRegionOpen, hellStars, lvCost, newState, runAction, stageOpen, type ActionId, type HsState } from '../../../supabase/functions/_shared/hsummon/rules.ts';
import { STORY } from '../src/ui/story.ts';

/* eslint-disable @typescript-eslint/no-explicit-any */
const T0 = Date.UTC(2026, 11, 24, 3, 0, 0);
const DAY = 86_400_000;
const NEW_BOSS = ['b_kraken', 'b_queen', 'b_shade'];
const NEW_MOB = ['m_crab', 'm_jelly', 'm_puffer', 'm_fairy', 'm_sylph', 'm_deer', 'm_prism', 'm_wisp', 'm_shadow'];
function world(seed = 1) {
  const rng = new Rng(seed);
  let s: HsState = newState(T0);
  let now = T0;
  const act = (a: ActionId, ...args: unknown[]) => { const r = runAction(JSON.parse(JSON.stringify(s)) as HsState, a, args, { now, rnd: () => rng.next(), sia: 1000 }); s = r.state; return r; };
  return { get s() { return s; }, set s(v: HsState) { s = v; }, act, skip: (ms: number) => { now += ms; } };
}
const err = (f: () => unknown): string => { try { f(); } catch (e) { if (e instanceof RuleError) return e.message; throw e; } return ''; };
/** 끝까지 키운 팀 (4단계 · 100레벨 · 초월 5 · 전설 장비 +5) */
const strong = (seed = 1) => {
  const w = world(seed);
  const s = w.s;
  const leg = GEARS.filter((g) => g.grade === 2);
  let u = 100;
  s.chars = ['k_earth', 'b_giant', 'k_water', 'k_lightning'].map((c, i) => ({ u: i + 1, c, st: 4, lv: 100, tr: 5, lk: 0, g: [0, 1, 2].map((slot) => { const g = leg.find((x) => x.slot === slot) ?? leg[0]; s.gears.push({ u: ++u, g: g.id, p: 5, lk: 0 }); return u; }) as [number, number, number] }));
  s.nid = 1000; s.starter = 'k_fire';
  s.team = [1, 2, 3, 4];
  for (const c of CHARS) s.dex[c.id] = 4;
  return w;
};
const win = (w: ReturnType<typeof world>, id: number, tier: number): ReturnType<typeof runAction>['out'] => {
  w.act('start', 'stage', id, tier);
  const run = w.s.run!;
  const f = stageFight(id, tier);
  const a = autoPlay(run.my, f.waves, run.seed, { rule: f.rule });
  expect(a.result.win, `stage ${id} tier ${tier}`).toBe(true);
  w.skip(fightMinMs(a.result.acts)); // 전투에 걸리는 시간 (바로 낸 승리는 'too fast')
  return w.act('finish', a.inputs).out;
};
const duel = (my: (string | Spec)[], foes: (string | Spec)[], seed = 5): Battle => {
  const sp = (x: string | Spec, foe: boolean): Spec => (typeof x === 'string' ? { c: x, st: 3, lv: 40, ...(foe ? { pas: true } : {}) } : x);
  return new Battle(my.map((x) => sp(x, false)), [foes.map((x) => sp(x, true))], seed);
};
const me = (b: Battle, n = 0): BU => b.units.filter((u) => u.side === 0)[n];
const foe = (b: Battle, n = 0): BU => b.units.filter((u) => u.side === 1)[n];
const hit = (b: Battle, u: BU, d: BU, mul = 100): number => (b as any).hit(u, d, mul, 0, basicOf(u.def), false);

describe('새 지역 8 … 10', () => {
  it('지역 10곳 · 스테이지 100개 · 지역마다 새 몬스터 3 + 보스 1, 이야기 30장면', () => {
    expect(REGIONS.length).toBe(10);
    expect(STAGES).toBe(100);
    expect(REGIONS.slice(7).map((r) => r.boss)).toEqual(NEW_BOSS);
    expect(REGIONS.slice(7).flatMap((r) => r.mobs)).toEqual(NEW_MOB);
    for (const [i, r] of REGIONS.entries()) { for (const m of r.mobs) expect(CHAR[m].region, m).toBe(i + 1); expect(CHAR[r.boss].kind).toBe('boss'); }
    expect(STORY.length).toBe(30);
    for (const sc of STORY) { expect(sc.length).toBeGreaterThanOrEqual(3); expect(sc.length).toBeLessThanOrEqual(4); for (const l of sc) expect(l.text.length).toBeLessThanOrEqual(60); }
  });
  it('새 캐릭터 12종: 스킬 · 필살기 · 고유 능력 · 보스 안내가 있고, 역할은 제어 · 지원 · 원거리 위주', () => {
    for (const id of [...NEW_BOSS, ...NEW_MOB]) {
      const c = CHAR[id];
      expect(c, id).toBeTruthy();
      expect(c.sk.n.length, id).toBeGreaterThan(1);
      expect(c.ult.n.length, id).toBeGreaterThan(1);
      expect(c.sk.d.length, id).toBeLessThanOrEqual(34);
      expect(c.ult.d.length, id).toBeLessThanOrEqual(34);
      expect(c.note.length, id).toBeGreaterThan(8);
      expect(pasNote(c.pas).length, id).toBeGreaterThan(4);
    }
    for (const b of NEW_BOSS) { expect(CHAR[b].grade).toBe(2); expect(BOSS_HINT[b].pick.length).toBe(3); for (const p of BOSS_HINT[b].pick) expect(CHAR[p]).toBeTruthy(); }
    for (const m of NEW_MOB) expect(CHAR[m].grade).toBe(0);
    const roles = [...NEW_BOSS, ...NEW_MOB].map((id) => CHAR[id].role);
    expect(roles.filter((r) => r === 'control' || r === 'support' || r === 'ranged').length).toBeGreaterThanOrEqual(9);
    expect(CHARS.filter((c) => c.role === 'tank').length).toBeLessThanOrEqual(12);
  });
  it('새 캐릭터로 싸운 전투가 끝까지 돌고, 같은 씨앗이면 같은 결과', () => {
    for (const [i, id] of [...NEW_BOSS, ...NEW_MOB].entries()) {
      const st = CHAR[id].kind === 'mob' ? 3 : 4;
      const my: Spec[] = [{ c: id, st, lv: 60 }, { c: 'k_earth', st: 4, lv: 60 }, { c: 'k_water', st: 4, lv: 60 }, { c: 'k_light', st: 4, lv: 60 }];
      const f = stageFight(30 + i);
      const a = autoPlay(my, f.waves, 11 + i, { rule: f.rule }), b = autoPlay(my, f.waves, 11 + i, { rule: f.rule });
      expect(a.result, id).toEqual(b.result);
      expect(a.result.win, id).toBe(true);
    }
  });
  it('고유 능력 mend: 자기 턴마다 가장 약한 아군을 회복시킨다', () => {
    const b = duel(['b_queen', 'k_earth'], ['m_slime']);
    const q = me(b, 0), k = me(b, 1);
    k.hp = Math.floor(k.max / 2);
    const before = k.hp;
    for (let i = 0; i < 60; i++) { const x = b.turn(); if (!x) break; if (x === q) break; const [a, t] = b.ai(x); b.act(a, t); if (k.hp !== before) break; }
    // 여왕의 차례가 시작되면 (begin) 회복이 들어간다
    expect(k.hp === before ? (b.turn(), k.hp) : k.hp).toBeGreaterThanOrEqual(before);
    const b2 = duel(['b_queen', 'k_earth'], [{ c: 'm_slime', st: 1, lv: 1 }]);
    const k2 = me(b2, 1); k2.hp = 1;
    (b2 as any).begin(me(b2, 0));
    expect(k2.hp).toBe(1 + Math.floor((k2.max * 6) / 100));
  });
  it('고유 능력 pierce: 보호막을 무시한다', () => {
    const b = duel(['b_shade'], ['k_earth']);
    const d = foe(b); d.shield = 99999;
    const hp = d.hp;
    hit(b, me(b), d);
    expect(d.hp).toBeLessThan(hp);
    expect(d.shield).toBe(99999);
    const b2 = duel(['k_fire'], ['k_earth']);
    const d2 = foe(b2); d2.shield = 99999;
    const hp2 = d2.hp;
    hit(b2, me(b2), d2);
    expect(d2.hp).toBe(hp2);
  });
  it('크라켄: 젖거나 묶인 적에게 피해 +30%', () => {
    const dry = duel(['b_kraken'], [{ c: 'k_earth', st: 3, lv: 40 }], 9), wet = duel(['b_kraken'], [{ c: 'k_earth', st: 3, lv: 40 }], 9);
    foe(wet).wet = 2;
    const a = hit(dry, me(dry), foe(dry)), z = hit(wet, me(wet), foe(wet));
    expect(z).toBeGreaterThan(a);
  });
  it('열림: 7-10 을 깨야 8-1, 차례대로 10-10 까지 · 어려움도 지역 보스를 깨야', () => {
    const w = world(3);
    w.act('starter', 'k_fire');
    const s = w.s;
    for (let i = 0; i < 69; i++) s.stars[i] = 3;
    expect(stageOpen(s, 69)).toBe(true);
    expect(stageOpen(s, 70)).toBe(false);
    s.stars[69] = 1;
    expect(stageOpen(s, 70)).toBe(true);
    expect(stageOpen(s, 80)).toBe(false);
    expect(hardRegionOpen(s, 7)).toBe(false);
    for (let i = 70; i < 100; i++) s.stars[i] = 2;
    expect(stageOpen(s, 99)).toBe(true);
    expect(stageOpen(s, 100)).toBe(false);
    expect([7, 8, 9].map((r) => hardRegionOpen(s, r))).toEqual([true, true, true]);
    expect(hardOpen(s, 70)).toBe(true);
    expect(hardOpen(s, 71)).toBe(false);
    expect(err(() => w.act('start', 'stage', 100, 0))).not.toBe('');
  });
  it('적: 8지역부터 3단계 몬스터, 레벨 71 … 100, 배율은 K.rHp · K.rAtk', () => {
    expect([stageLevel(70), stageLevel(99)]).toEqual([71, 100]);
    for (const id of [70, 85, 98]) { const r = Math.floor(id / 10); for (const x of stageFight(id).waves.flat()) { if (!x.boss && !x.big) expect(x.st).toBe(3); expect(x.hpM!).toBeGreaterThanOrEqual(K.rHp[r]); } }
    expect(stageFight(79).waves.flat().find((x) => x.boss)!.c).toBe('b_kraken');
    expect(stageFight(99).waves.flat().find((x) => x.boss)!.c).toBe('b_shade');
    expect([hardLevel(70), hardLevel(99)]).toEqual([81, 89]);
    expect(HARD.hp.length).toBe(10);
  });
  it('탑 60층까지 · 일일 던전은 예전 몬스터 · 보스만 (초반 속도가 그대로)', () => {
    const fresh = new Set([...NEW_BOSS, ...NEW_MOB]);
    for (let f = 1; f <= 60; f++) for (const x of towerFight(f).waves.flat()) expect(fresh.has(x.c), `tower ${f}`).toBe(false);
    for (let f = 5; f <= 60; f += 5) expect(fresh.has(towerBoss(f))).toBe(false);
    for (let k = 0; k < 3; k++) for (let t = 1; t <= K.dgTiers; t++) for (const x of dgFight(k, t).waves.flat()) expect(fresh.has(x.c)).toBe(false);
    const high = new Set<string>();
    for (let f = 61; f <= 200; f++) for (const x of towerFight(f).waves.flat()) high.add(x.c);
    expect(NEW_BOSS.every((b) => high.has(b))).toBe(true);
  });
  it('이야기: 장면 0 … 29 를 적을 수 있다', () => {
    const w = world(4);
    w.act('starter', 'k_fire');
    w.act('story', 29);
    expect(w.s.story).toContain(29);
    expect(err(() => w.act('story', 30))).toBe('bad args');
  });
});

describe('뽑기: 등급 확률은 그대로, 새 캐릭터도 나온다', () => {
  it('전설 3% · 영웅 17% · 일반 80% 안에서 고르게', () => {
    expect([K.rateBoss, K.rateKnight]).toEqual([300, 1700]);
    expect(BOSSES.length).toBe(13);
    expect(MOBS.length).toBe(30);
    for (const e of ELEMS) expect(MOBS.filter((m) => CHAR[m].elem === e).length, e).toBe(3);
    // 픽업은 13주에 한 바퀴
    expect(new Set(Array.from({ length: 13 }, (_, i) => pickupOf(i))).size).toBe(13);
    const w = world(21);
    w.act('starter', 'k_fire');
    const by = [0, 0, 0];
    const seen = new Set<string>();
    for (let i = 0; i < 1500; i++) {
      w.s = { ...w.s, dia: 3000, chars: w.s.chars.slice(0, 1), pity: 0 } as HsState;
      for (const p of w.act('pull', 'c', 10, false).out.pulls as { c?: string; pick?: boolean }[]) { if (p.pick || !p.c) continue; by[CHAR[p.c].grade]++; seen.add(p.c); }
    }
    const n = by[0] + by[1] + by[2];
    expect(by[2] / n).toBeGreaterThan(0.025); expect(by[2] / n).toBeLessThan(0.04);
    expect(by[1] / n).toBeGreaterThan(0.155); expect(by[1] / n).toBeLessThan(0.185);
    expect(by[0] / n).toBeGreaterThan(0.78); expect(by[0] / n).toBeLessThan(0.82);
    expect(seen.size).toBe(53);
  });
});

describe('성장: 레벨 100 · 원소 정수 초월', () => {
  it('4단계는 100레벨까지, 81레벨부터 값이 뛴다 · 초월은 80레벨부터', () => {
    expect(K.lvCap).toEqual([20, 40, 60, 100]);
    expect(lvCost(80)).toEqual({ gold: 80 * K.lvGold * 6, exp: 80 * 6 });
    expect(lvCost(81)).toEqual({ gold: 81 * K.lvGold * K.lvBand[4], exp: 81 * K.lvBand[4] });
    expect(K.lvBand[4]).toBeGreaterThan(K.lvBand[3]);
    const w = world(5);
    w.act('starter', 'k_fire');
    const a = w.s.chars[0];
    a.st = 4; a.lv = 80; w.s.gold = 1e9; w.s.exp = 1e9;
    expect(canTrans(a)).toBe(true);
    w.act('level', a.u, 100);
    expect(w.s.chars[0].lv).toBe(100);
    expect(err(() => w.act('level', a.u, 1))).not.toBe('');
  });
  it('원소 정수로 초월: 재료 캐릭터 없이, 정수와 골드가 든다', () => {
    const w = world(6);
    w.act('starter', 'k_fire');
    const a = w.s.chars[0];
    a.st = 4; a.lv = 80;
    w.s.gold = K.trGold * 3; w.s.ess = K.trEss + 5;
    expect(err(() => w.act('trans', a.u, 0))).toBe('');
    expect([w.s.chars[0].tr, w.s.ess, w.s.gold, w.s.chars.length]).toEqual([1, 5, K.trGold * 2, 1]);
    expect(err(() => w.act('trans', a.u, 0))).toBe('no essence');
    w.s.ess = 999; w.s.chars[0].tr = K.maxTr;
    expect(err(() => w.act('trans', a.u, 0))).toBe('not ready');
  });
});

describe('지옥 난이도', () => {
  it('적: 레벨 91 … 110, 모두 3단계 · 고유 능력 + 지역 특성 둘, 보스만 격노', () => {
    expect([hellLevel(0), hellLevel(99)]).toEqual([91, 110]);
    expect([tierLevel(5, 0), tierLevel(5, 1), tierLevel(5, 2)]).toEqual([stageLevel(5), hardLevel(5), hellLevel(5)]);
    expect(HELL.affix.length).toBe(10);
    for (const a of HELL.affix) { expect(a.pas.length).toBe(2); expect(a.n.length).toBeLessThanOrEqual(8); for (const p of a.pas) expect(pasNote(p).length).toBeGreaterThan(4); }
    for (let r = 0; r < 10; r++) { expect(HELL.hp[r]).toBeGreaterThan(HARD.hp[r]); expect(HELL.atk[r]).toBeGreaterThan(HARD.atk[r]); }
    for (let id = 0; id < STAGES; id++) {
      const r = Math.floor(id / 10), h = stageFight(id, 2), n = stageFight(id);
      expect(h.waves.flat().map((s) => s.c)).toEqual(n.waves.flat().map((s) => s.c));
      for (const s of h.waves.flat()) { expect(s.pas).toBe(true); expect(s.ex).toEqual(HELL.affix[r].pas); expect(s.lv).toBe(hellLevel(id)); expect(!!s.enr).toBe(!!s.boss); if (!s.boss && !s.big) expect(s.st).toBe(3); }
    }
    // 어려움 · 보통에는 격노가 없다
    for (const t of [0, 1]) expect(stageFight(9, t).waves.flat().some((s) => s.enr)).toBe(false);
    expect(stageFight(9, true)).toEqual(stageFight(9, 1));
  });
  it('격노: 지옥의 보스는 체력이 절반 아래로 내려가면 한 번, 공격 · 속도가 오른다', () => {
    const b = new Battle([{ c: 'k_fire', st: 4, lv: 100, tr: 5 }], [[{ c: 'b_slime', st: 3, lv: 90, boss: true, pas: true, enr: 1 }]], 3);
    const boss = foe(b), k = me(b);
    const atk0 = (b as any).atkOf ? (b as any).atkOf(boss) : 0, spd0 = b.speed(boss);
    boss.hp = Math.floor(boss.max / 2) + 1;
    hit(b, k, boss);
    expect(boss.mad).toBe(true);
    expect(b.ev.filter((e: any) => e.t === 'st' && e.k === 'enrage').length).toBe(1);
    expect(b.speed(boss)).toBeGreaterThan(spd0);
    if ((b as any).atkOf) expect((b as any).atkOf(boss)).toBeGreaterThan(atk0);
    hit(b, k, boss);
    expect(b.ev.filter((e: any) => e.t === 'st' && e.k === 'enrage').length).toBe(1);
    // 격노 표시가 없는 보스는 그대로
    const c = new Battle([{ c: 'k_fire', st: 4, lv: 100 }], [[{ c: 'b_slime', st: 3, lv: 90, boss: true, pas: true }]], 3);
    foe(c).hp = 10; hit(c, me(c), foe(c), 1);
    expect(foe(c).mad).toBe(false);
  });
  it('열림: 그 지역의 어려움 보스를 깨야 열리고, 지역 안에서는 차례대로', () => {
    const w = strong(2);
    const s = w.s;
    for (let i = 0; i < STAGES; i++) s.stars[i] = 3;
    expect(hellRegionOpen(s, 0)).toBe(false);
    expect(err(() => w.act('start', 'stage', 0, 2))).toBe('locked');
    for (let i = 0; i < 10; i++) s.hstars[i] = 1;
    expect(hellRegionOpen(s, 0)).toBe(true);
    expect([hellOpen(s, 0), hellOpen(s, 1), hellOpen(s, 10)]).toEqual([true, false, false]);
    s.xstars[0] = 1;
    expect(hellOpen(s, 1)).toBe(true);
    expect(hellRegionOpen(s, 10)).toBe(false);
  });
  it('보상: 별 · 첫 클리어가 따로, 원소 정수 · 보스는 뽑기권, 5 · 10지역 보스는 전설 선택권', () => {
    const w = strong(3);
    for (let i = 0; i < STAGES; i++) { w.s.stars[i] = 3; w.s.hstars[i] = 3; }
    const dia = w.s.dia;
    const out = win(w, 0, 2);
    expect(out.hell).toBe(true);
    expect(out.first).toBe(true);
    const st = out.stars as number;
    expect(w.s.xstars[0]).toBe(st);
    expect([w.s.stars[0], w.s.hstars[0]]).toEqual([3, 3]);
    expect(w.s.dia - dia).toBe(K.xFirstDia + (st === 3 ? K.xStarDia : 0));
    expect(w.s.ess).toBe(K.xEss + K.xRunEss + (st === 3 ? K.xStarEss : 0));
    expect((out.reward as any).gold).toBe(hellLevel(0) * K.xGold);
    expect(hellCleared(w.s)).toBe(1);
    expect(hellStars(w.s)).toBe(st);
    // 다시 깨면 첫 클리어 보상은 없다
    const ess = w.s.ess, d2 = w.s.dia;
    const again = win(w, 0, 2);
    expect(again.first).toBeFalsy();
    if (st === 3) { expect(w.s.ess - ess).toBe(K.xRunEss); expect(w.s.dia).toBe(d2); }
    // 보스: 첫 클리어 표시만 지우고 보상 계산을 본다
    let won = 0;
    for (const [id, pick] of [[9, 0], [49, 1], [99, 1]] as const) {
      const x = strong(4);
      for (let i = 0; i < STAGES; i++) { x.s.stars[i] = 3; x.s.hstars[i] = 3; x.s.xstars[i] = i < id ? 3 : 0; }
      // 가장 센 지역은 이 팀으로 못 이길 수 있어, 기록 없이 규칙만 확인한다: 적을 1레벨로 낮춘 판은 만들 수 없으므로 이긴 경우만 본다
      x.act('start', 'stage', id, 2);
      const run = x.s.run!, f = stageFight(id, 2);
      const a = autoPlay(run.my, f.waves, run.seed, { rule: f.rule });
      if (!a.result.win) continue;
      const tc = x.s.tc, pk = x.s.pickC, e0 = x.s.ess;
      won++;
      x.skip(fightMinMs(a.result.acts));
      const o = x.act('finish', a.inputs).out;
      expect(o.first).toBe(true);
      expect(x.s.tc - tc).toBe(K.xBossTc);
      expect(x.s.pickC - pk).toBe(pick);
      expect(x.s.ess - e0).toBeGreaterThanOrEqual(K.xBossEss + K.xRunEss);
    }
    // 끝까지 키운 팀은 적어도 1지역 보스와 5지역 보스를 이긴다 (지옥이 깰 수 있는 것임을 본다)
    expect(won).toBeGreaterThanOrEqual(2);
  });
  it('소탕: 지옥 별 3개인 곳만, 하루 횟수를 따로 센다', () => {
    const w = strong(5);
    for (let i = 0; i < STAGES; i++) { w.s.stars[i] = 3; w.s.hstars[i] = 3; }
    expect(err(() => w.act('sweep', 0, 1, 2))).toBe('locked');
    w.s.xstars[0] = 3;
    const used = w.s.sweep.used, h = w.s.sweep.h;
    const r = w.act('sweep', 0, K.xSweepDay, 2).out.reward as any;
    expect(r.ess).toBe(K.xSweepDay * K.xRunEss);
    expect(r.gold).toBe(K.xSweepDay * hellLevel(0) * K.xGold);
    expect([w.s.sweep.x, w.s.sweep.used, w.s.sweep.h]).toEqual([K.xSweepDay, used, h]);
    expect(err(() => w.act('sweep', 0, 1, 2))).toBe('no entry');
    // 보통 · 어려움 소탕은 그대로 된다
    expect(err(() => w.act('sweep', 0, 1, 1))).toBe('');
    expect(err(() => w.act('sweep', 0, 1))).toBe('');
    w.skip(DAY);
    expect(err(() => w.act('sweep', 0, 1, 2))).toBe('');
    expect(w.s.sweep.x).toBe(1);
  });
  it('업적: 지역 10 · 별 300, 지옥 업적이 따로 · 캐릭터 53 · 보스 13 · 도감 182', () => {
    const by = (id: string) => ACH.find((a) => a.id === id)!;
    expect(by('region').tiers).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    expect(by('stars').tiers.at(-1)).toBe(300);
    expect(by('xregion').tiers).toEqual([1, 3, 5, 7, 10]);
    expect(by('xstars').tiers).toEqual([30, 100, 210, 300]);
    expect(by('collect').tiers.at(-1)).toBe(53);
    expect(by('bosses').tiers.at(-1)).toBe(13);
    const s = newState(T0);
    for (let i = 0; i < 30; i++) s.xstars[i] = 3;
    expect(by('xregion').val(s)).toBe(3);
    expect(by('xstars').val(s)).toBe(90);
    expect(by('region').val(s)).toBe(0);
    for (const c of CHARS) s.dex[c.id] = c.kind === 'mob' ? 3 : 4;
    expect(dexCount(s)).toBe(182);
  });
});

describe('옛 저장 (스테이지 70개 · 지옥 없음)', () => {
  it('기록을 지우지 않고 뒤를 채운다 · 없는 값은 0', () => {
    const old = JSON.parse(JSON.stringify(newState(T0))) as any;
    old.stars = Array.from({ length: 70 }, (_, i) => (i < 42 ? 3 : 0));
    old.hstars = Array.from({ length: 70 }, (_, i) => (i < 12 ? 2 : 0));
    delete old.xstars; delete old.ess; delete old.sweep.x;
    old.dia = 4321; old.ach = { region: 4, tower: 2 };
    const s = cleanState(old, T0);
    expect([s.stars.length, s.hstars.length, s.xstars.length]).toEqual([100, 100, 100]);
    expect(s.stars.slice(0, 42).every((x) => x === 3)).toBe(true);
    expect(s.stars.slice(42).every((x) => x === 0)).toBe(true);
    expect(s.hstars.filter((x) => x === 2).length).toBe(12);
    expect(s.xstars.every((x) => x === 0)).toBe(true);
    expect([s.ess, s.sweep.x, s.dia]).toEqual([0, 0, 4321]);
    expect(s.ach.region).toBe(4);
    // 다 깬 옛 계정: 8-1 이 바로 열린다
    old.stars = Array.from({ length: 70 }, () => 3);
    const done = cleanState(old, T0);
    expect(stageOpen(done, 70)).toBe(true);
    expect(stageOpen(done, 71)).toBe(false);
    // 이상한 값
    const bad = JSON.parse(JSON.stringify(newState(T0))) as any;
    bad.xstars = 'x'; bad.ess = -5; bad.stars = null;
    const c = cleanState(bad, T0);
    expect([c.xstars.length, c.ess, c.stars.length]).toEqual([100, 0, 100]);
    bad.xstars = [9, -2, 1.9]; bad.ess = 12.7;
    const c2 = cleanState(bad, T0);
    expect([c2.xstars.slice(0, 4), c2.ess]).toEqual([[3, 0, 1, 0], 12]);
  });
  it('옛 레벨 80 · 초월 캐릭터는 그대로이고 더 키울 수 있다', () => {
    const old = JSON.parse(JSON.stringify(newState(T0))) as any;
    old.starter = 'k_fire';
    old.chars = [{ u: 1, c: 'k_fire', st: 4, lv: 80, tr: 2, lk: 0, g: [0, 0, 0] }];
    old.team = [1, 0, 0, 0]; old.nid = 5; old.gold = 1e8; old.exp = 1e8;
    const s = cleanState(old, T0);
    expect([s.chars[0].lv, s.chars[0].tr]).toEqual([80, 2]);
    expect(canTrans(s.chars[0])).toBe(true);
    const r = runAction(s, 'level', [1, 1], { now: T0, rnd: () => 1, sia: 0 });
    expect(r.state.chars[0].lv).toBe(81);
  });
});
