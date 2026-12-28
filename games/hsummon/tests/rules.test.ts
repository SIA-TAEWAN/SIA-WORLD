import { describe, expect, it } from 'vitest';
import rankingDialog from '../../../shared/ranking-dialog.js?raw';
import { Battle, autoPlay, replay } from '../../../supabase/functions/_shared/hsummon/battle.ts';
import { BOSSES, CHAR, CHARS, ELEMS, GEARS, K, MOBS, STAGES, dayOf, dgFight, dowOf, edge, stageFight, statsOf, towerFight, weekOf, type Spec } from '../../../supabase/functions/_shared/hsummon/data.ts';
import { Rng } from '../../../supabase/functions/_shared/hsummon/rng.ts';
import { gainXp, stageXp, type Char } from '../../../supabase/functions/_shared/hsummon/rules.ts';
import { ACH, ADMIN_FILL, BAG_MAX, DAILY, RuleError, achReward, cleanState, dexCount, dots, fightMinMs, fightOf, lvCost, newState, runAction, sweepMax, type ActionId, type HsState } from '../../../supabase/functions/_shared/hsummon/rules.ts';

const T0 = Date.UTC(2026, 11, 24, 3, 0, 0); // 목요일 정오(한국)
const DAY = 86_400_000;
function world(seed = 1) {
  const rng = new Rng(seed);
  let s: HsState = newState(T0);
  let now = T0;
  let sia = 1000;
  const act = (a: ActionId, ...args: unknown[]) => {
    const copy = JSON.parse(JSON.stringify(s)) as HsState;
    const r = runAction(copy, a, args, { now, rnd: () => rng.next(), sia });
    s = r.state; sia -= r.spend;
    return r;
  };
  return { act, get s() { return s; }, set s(v: HsState) { s = v; }, get sia() { return sia; }, skip: (ms: number) => { now += ms; }, get now() { return now; } };
}
const err = (f: () => unknown): string => { try { f(); } catch (e) { if (e instanceof RuleError) return e.message; throw e; } return ''; };
const team = (lv: number, st = 1): Spec[] => [{ c: 'k_earth', st, lv }, { c: 'k_fire', st, lv }, { c: 'k_water', st, lv }, { c: 'm_imp', st: Math.min(3, st), lv }];

describe('데이터', () => {
  it('캐릭터 53종 · 장비 24종 · 원소마다 기사 1 · 몬스터 3', () => {
    expect(CHARS.length).toBe(53);
    expect(MOBS.length).toBe(30);
    expect(GEARS.length).toBe(24);
    expect(new Set(CHARS.map((c) => c.id)).size).toBe(53);
    for (const e of ELEMS) {
      expect(CHARS.filter((c) => c.elem === e && c.kind === 'knight').length).toBe(1);
      expect(CHARS.filter((c) => c.elem === e && c.kind === 'boss').length).toBe(e === 'water' || e === 'nature' || e === 'dark' ? 2 : 1);
      expect(CHARS.filter((c) => c.elem === e && c.kind === 'mob').length).toBe(3);
    }
    for (const slot of [0, 1, 2]) expect(GEARS.filter((g) => g.slot === slot).map((g) => g.grade).sort().join('')).toBe('00011122');
  });
  it('상성: 강한 상대 둘', () => {
    expect(edge('fire', 'wind')).toBe(1);
    expect(edge('fire', 'water')).toBe(-1);
    expect(edge('fire', 'earth')).toBe(0);
  });
  it('능력치: 등급 · 단계 · 레벨이 오를수록 높다', () => {
    const a = statsOf({ c: 'm_slime', st: 1, lv: 1 });
    expect(a.hp).toBe(900);
    expect(statsOf({ c: 'm_slime', st: 2, lv: 1 }).hp).toBeGreaterThan(a.hp);
    expect(statsOf({ c: 'm_slime', st: 1, lv: 10 }).atk).toBeGreaterThan(a.atk);
    expect(statsOf({ c: 'b_slime', st: 1, lv: 1 }).hp).toBe(1350);
    expect(statsOf({ c: 'k_fire', st: 1, lv: 1, gear: [['w_r1', 0]] }).atk).toBeGreaterThan(statsOf({ c: 'k_fire', st: 1, lv: 1 }).atk);
  });
  it('하루는 한국 새벽 5시, 주는 월요일에 바뀐다', () => {
    const d = dayOf(Date.UTC(2026, 11, 23, 19, 59)); // 한국 24일 04:59 → 아직 23일(수)
    expect(dowOf(d)).toBe(3);
    expect(dowOf(dayOf(Date.UTC(2026, 11, 23, 20, 0)))).toBe(4);
    const sun = dayOf(Date.UTC(2026, 11, 27, 12)), mon = dayOf(Date.UTC(2026, 11, 28, 12));
    expect(dowOf(mon)).toBe(1);
    expect(weekOf(mon)).toBe(weekOf(sun) + 1);
  });
  it('스테이지 100개 · 탑 · 던전의 적이 만들어진다', () => {
    for (let i = 0; i < STAGES; i++) { const f = stageFight(i); expect(f.waves.length).toBeGreaterThanOrEqual(2); for (const w of f.waves) { expect(w.length).toBeGreaterThan(0); expect(w.length).toBeLessThanOrEqual(4); } }
    expect(stageFight(9).waves[1][0].c).toBe('b_slime');
    expect(towerFight(10).rule).toBe('hard');
    expect(towerFight(5).waves[1][0].boss).toBe(true);
    expect(dgFight(0, 1).waves[1][0].c).toBe('b_giant');
  });
});

describe('전투', () => {
  it('같은 씨앗 · 같은 입력이면 같은 결과, 다시 돌리기와 같다', () => {
    for (let seed = 1; seed < 30; seed++) {
      const f = stageFight((seed * 7) % STAGES);
      const lv = ((seed * 7) % STAGES) + 1;
      const a = autoPlay(team(lv), f.waves, seed);
      const b = autoPlay(team(lv), f.waves, seed);
      expect(b).toEqual(a);
      expect(replay(team(lv), f.waves, seed, {}, a.inputs)).toEqual(a.result);
    }
  });
  it('규칙에 맞지 않는 기록은 거절한다', () => {
    const f = stageFight(0);
    const a = autoPlay(team(1), f.waves, 5);
    expect(replay(team(1), f.waves, 5, {}, a.inputs.slice(0, -1))).toBeNull();
    expect(replay(team(1), f.waves, 5, {}, [...a.inputs, [0, 0]])).toBeNull();
    expect(replay(team(1), f.waves, 5, {}, a.inputs.map(() => [2, -1]))).toBeNull(); // 게이지 없이 필살기
    expect(replay(team(1), f.waves, 5, {}, a.inputs.map(() => [0, 99]))).toBeNull(); // 없는 대상
    expect(replay(team(1), f.waves, 5, {}, 'x')).toBeNull();
  });
  it('근접은 앞줄이 서 있으면 앞줄만 고를 수 있다', () => {
    const b = new Battle([{ c: 'k_fire', st: 1, lv: 50 }], [[{ c: 'm_slime', st: 1, lv: 1 }, { c: 'm_slime', st: 1, lv: 1 }, { c: 'm_imp', st: 1, lv: 1 }]], 1);
    let u = b.turn()!;
    while (u.side !== 0) { const [a, t] = b.ai(u); b.act(a, t); u = b.turn()!; }
    const back = b.units.find((x) => x.side === 1 && x.slot === 2)!;
    expect(b.legal(u, 0, back.i)).toBe(false);
    expect(b.legal(u, 0, b.units.find((x) => x.side === 1 && x.slot === 0)!.i)).toBe(true);
  });
  it('30턴이 지나면 진다 · 배치 보너스가 켜진다', () => {
    const weak: Spec[] = [{ c: 'm_droplet', st: 1, lv: 1 }];
    const r = autoPlay(weak, [[{ c: 'm_treant', st: 3, lv: 80, hpM: 1000, atkM: 1 }]], 3).result;
    expect(r.win).toBe(false);
    expect(r.rounds).toBeLessThanOrEqual(K.limit + 1);
    const b = new Battle([{ c: 'm_imp', st: 1, lv: 1 }, { c: 'm_fire_lizard', st: 1, lv: 1 }, { c: 'k_fire', st: 1, lv: 1 }], [[{ c: 'm_slime', st: 1, lv: 1 }]], 1);
    expect(b.set.fire).toBe(15);
  });
  it('킹 슬라임은 한 번 다시 일어난다', () => {
    const b = new Battle([{ c: 'k_fire', st: 4, lv: 80 }], [[{ c: 'b_slime', st: 1, lv: 1, pas: true }]], 2);
    for (;;) { const u = b.turn(); if (!u) break; const [a, t] = b.ai(u); b.act(a, t); }
    expect(b.ev.some((e) => e.t === 'revive')).toBe(true);
    expect(b.over).toBe(1);
  });
});

describe('동작', () => {
  it('관리자 계정은 경험치 물약도 가득 찬다 (다른 계정은 그대로, 더 많으면 줄이지 않는다)', () => {
    const s = newState(T0), a = runAction(structuredClone(s), 'ping', [], { now: T0, rnd: () => 0.5 }).state, b = runAction(structuredClone(s), 'ping', [], { now: T0, rnd: () => 0.5, admin: true }).state;
    expect(a.exp).toBe(s.exp); expect(b.exp).toBe(ADMIN_FILL.exp);
    b.exp = ADMIN_FILL.exp + 3; expect(runAction(b, 'ping', [], { now: T0, rnd: () => 0.5, admin: true }).state.exp).toBe(ADMIN_FILL.exp + 3);
  });
  it('전투 경험치: 스테이지 적 레벨의 K.winXp %, 다음 레벨의 물약 값을 채우면 골드 없이 오르고, 레벨 상한에서는 쌓이지 않는다', () => {
    expect(K.winXp).toBe(15); expect(stageXp(0, 0)).toBe(1); expect(stageXp(9, 0)).toBe(1); expect(stageXp(39, 0)).toBe(6);
    expect(stageXp(9, 1)).toBeGreaterThan(stageXp(9, 0));
    const a: Char = { u: 1, c: 'k_fire', st: 1, lv: 1, tr: 0, lk: 0, g: [0, 0, 0] };
    expect(gainXp(a, 1)).toMatchObject({ lv0: 1, lv1: 1, x0: 0, x1: 1, n0: lvCost(2).exp });
    expect(gainXp(a, lvCost(2).exp + lvCost(3).exp)).toMatchObject({ lv0: 1, lv1: 3, x1: 1 });
    a.lv = K.lvCap[0] - 1; a.x = 0;
    expect(gainXp(a, 9999)).toMatchObject({ lv1: K.lvCap[0], x1: 0, n1: 0 });
    expect(gainXp(a, 50)).toMatchObject({ lv0: K.lvCap[0], lv1: K.lvCap[0], x1: 0 });
  });
  it('스테이지를 이기면 출전한 캐릭터가 모두 전투 경험치를 받고, 물약 · 골드는 줄지 않는다 (결과에 캐릭터별로 실린다)', () => {
    const w = world();
    w.act('starter', 'k_fire');
    { const s = w.s; s.chars[0].lv = 15; w.s = s; }
    w.act('start', 'stage', 0, 0);
    const run = w.s.run!, f = fightOf(run), res = autoPlay(run.my, f.waves, run.seed, { rule: f.rule });
    expect(res.result.win).toBe(true);
    w.skip(fightMinMs(res.result.acts));
    const gold = w.s.gold, exp = w.s.exp, r = w.act('finish', res.inputs);
    const xp = r.out.xp as { u: number; lv0: number; lv1: number; x1: number }[];
    expect(xp.length).toBe(w.s.team.filter((u) => u > 0).length);
    for (const g of xp) { const c = w.s.chars.find((x) => x.u === g.u)!; expect(c.lv).toBe(g.lv1); expect(c.x ?? 0).toBe(g.x1); expect(g.lv1 * 100 + g.x1).toBeGreaterThan(g.lv0 * 100); }
    expect(w.s.gold).toBeGreaterThanOrEqual(gold); expect(w.s.exp).toBeGreaterThanOrEqual(exp);
    // 저장했다 불러와도 그대로 (cleanState)
    expect(cleanState(JSON.parse(JSON.stringify(w.s)), w.now).chars.map((c) => c.x ?? 0)).toEqual(w.s.chars.map((c) => c.x ?? 0));
  });
  it('관리자 계정은 접속할 때마다 다이아 · 골드가 가득 찬다. 다른 계정은 그대로', () => {
    const s = newState(T0), a = runAction(structuredClone(s), 'ping', [], { now: T0, rnd: () => 0.5 }).state, b = runAction(structuredClone(s), 'ping', [], { now: T0, rnd: () => 0.5, admin: true }).state;
    expect([a.dia, a.gold]).toEqual([s.dia, s.gold]); expect([b.dia, b.gold]).toEqual([ADMIN_FILL.dia, ADMIN_FILL.gold]);
    b.dia = 5; b.gold = ADMIN_FILL.gold + 7; const c = runAction(b, 'ping', [], { now: T0, rnd: () => 0.5, admin: true }).state; expect([c.dia, c.gold]).toEqual([ADMIN_FILL.dia, ADMIN_FILL.gold + 7]);
  });
  it('시작: 기사 고르기 → 무료 10연 (기사 이상 1명 보장)', () => {
    const w = world();
    expect(err(() => w.act('free10'))).toBe('need starter');
    w.act('starter', 'k_fire');
    expect(err(() => w.act('starter', 'k_water'))).toBe('already');
    const r = w.act('free10');
    const pulls = r.out.pulls as { c: string }[];
    expect(pulls.length).toBe(10);
    expect(pulls.some((p) => CHAR[p.c].grade >= 1)).toBe(true);
    expect(w.s.chars.length).toBe(11);
    expect(w.s.pc).toBeGreaterThan(0);
    expect(err(() => w.act('free10'))).toBe('already');
  });
  it('뽑기 확률과 천장', () => {
    const w = world(7);
    w.act('starter', 'k_fire');
    const by = [0, 0, 0];
    let picks = 0;
    for (let i = 0; i < 400; i++) {
      w.s = { ...w.s, dia: 300, chars: w.s.chars.slice(0, 1) };
      for (const p of w.act('pull', 'c', 10, false).out.pulls as { c?: string; pick?: boolean }[]) { if (p.pick) picks++; else by[CHAR[p.c!].grade]++; }
    }
    const n = by[0] + by[1] + by[2];
    expect(by[2] / n).toBeGreaterThan(0.02);
    expect(by[2] / n).toBeLessThan(0.045);
    expect(by[1] / n).toBeGreaterThan(0.17); // 10연 보장만큼 조금 높다
    expect(by[1] / n).toBeLessThan(0.27);
    expect(picks).toBeGreaterThan(0);
    expect(w.s.pickC).toBe(picks);
    expect(err(() => w.act('pick', 'c', 'k_fire'))).toBe('bad char');
    w.act('pick', 'c', BOSSES[3]);
    expect(w.s.pickC).toBe(picks - 1);
    expect(w.s.pc).toBeLessThan(K.pityC);
    expect(err(() => w.act('pull', 'c', 1, false))).toBe('no dia');
  });
  it('전투: 시작 → 입력 기록 → 보상, 틀린 기록은 보상 없음', () => {
    const w = world(3);
    w.act('starter', 'k_earth');
    w.act('free10');
    w.act('team', [w.s.chars[0].u, w.s.chars[1].u, w.s.chars.find((c) => c.c !== w.s.chars[0].c && c.c !== w.s.chars[1].c)!.u, 0]);
    expect(err(() => w.act('start', 'stage', 1))).toBe('locked');
    w.act('start', 'stage', 0);
    const run = w.s.run!;
    const f = stageFight(0);
    const a = autoPlay(run.my, f.waves, run.seed);
    expect(a.result.win).toBe(true);
    const gold = w.s.gold;
    // 시작하자마자 낸 승리는 받지 않는다 (전투는 그대로 남는다) — 전투에 걸리는 시간이 지나면 받는다
    expect(err(() => w.act('finish', a.inputs))).toBe('too fast');
    expect(w.s.run).not.toBeNull();
    expect(w.s.gold).toBe(gold);
    w.skip(fightMinMs(a.result.acts) - 1);
    expect(err(() => w.act('finish', a.inputs))).toBe('too fast');
    w.skip(1);
    const r = w.act('finish', a.inputs);
    expect(r.out.win).toBe(true);
    expect(w.s.stars[0]).toBeGreaterThan(0);
    expect(w.s.gold).toBe(gold + 100);
    expect(w.s.dia).toBeGreaterThanOrEqual(K.firstDia);
    expect(w.s.run).toBeNull();
    expect(err(() => w.act('finish', a.inputs))).toBe('no run');
    w.act('start', 'stage', 1);
    const bad = w.act('finish', [[0, 0]]);
    expect(bad.out.bad).toBe(true);
    expect(w.s.stars[1]).toBe(0);
  });
  it('레벨업 · 합성 진급 · 초월', () => {
    const w = world(4);
    w.act('starter', 'k_fire');
    const a = w.s.chars[0];
    w.s = { ...w.s, gold: 10_000_000, exp: 100_000 };
    w.act('level', a.u, 80);
    expect(w.s.chars[0].lv).toBe(20);
    expect(err(() => w.act('level', a.u, 1))).toBe('max level');
    const st = w.s;
    st.chars.push({ u: 900, c: 'k_fire', st: 1, lv: 1, tr: 0, lk: 0, g: [0, 0, 0] }, { u: 901, c: 'k_water', st: 1, lv: 1, tr: 0, lk: 0, g: [0, 0, 0] });
    w.s = st;
    expect(err(() => w.act('fuse', a.u, 901))).toBe('bad material');
    w.act('fuse', a.u, 900);
    expect(w.s.chars[0].st).toBe(2);
    expect(w.s.chars.length).toBe(2);
    expect(dexCount(w.s)).toBe(2);
    // 4단계 진급은 같은 속성 3단계 몬스터로도
    const s2 = w.s;
    s2.chars[0].st = 3; s2.chars[0].lv = 60;
    s2.chars.push({ u: 902, c: 'm_imp', st: 3, lv: 1, tr: 0, lk: 0, g: [0, 0, 0] }, { u: 903, c: 'm_slime', st: 3, lv: 1, tr: 0, lk: 0, g: [0, 0, 0] });
    w.s = s2;
    expect(err(() => w.act('fuse', a.u, 903))).toBe('bad material');
    w.act('fuse', a.u, 902);
    expect(w.s.chars[0].st).toBe(4);
    const s3 = w.s;
    s3.chars[0].lv = 80;
    s3.chars.push({ u: 904, c: 'k_fire', st: 4, lv: 1, tr: 0, lk: 1, g: [0, 0, 0] });
    w.s = s3;
    expect(err(() => w.act('trans', a.u, 904))).toBe('bad material'); // 잠금
    w.act('lock', 904);
    w.act('trans', a.u, 904);
    expect(w.s.chars[0].tr).toBe(1);
  });
  it('장비: 끼기 · 자동 장착 · 강화 · 일괄 강화', () => {
    const w = world(5);
    w.act('starter', 'k_fire');
    const st = w.s;
    st.stars[4] = 3;
    st.gears.push({ u: 800, g: 'w_c1', p: 0, lk: 0 }, { u: 801, g: 'w_c1', p: 0, lk: 0 }, { u: 802, g: 'w_r1', p: 0, lk: 0 }, { u: 803, g: 'a_c1', p: 0, lk: 0 }, { u: 804, g: 'w_c1', p: 0, lk: 0 });
    st.stone = 10; st.gold = 100000;
    w.s = st;
    const a = w.s.chars[0].u;
    w.act('equip', a, 800);
    expect(w.s.chars[0].g[0]).toBe(800);
    w.act('autoEquip', a);
    expect(w.s.chars[0].g).toEqual([802, 803, 0]);
    w.act('enh', 800, 801);
    expect(w.s.gears.find((g) => g.u === 800)!.p).toBe(1);
    expect(w.s.gears.some((g) => g.u === 801)).toBe(false);
    w.act('enh', 802, 0);
    expect(w.s.stone).toBe(9);
    w.act('enhAll');
    expect(w.s.gears.find((g) => g.u === 800)!.p).toBe(2);
    expect(w.s.gears.some((g) => g.u === 804)).toBe(false);
    // 더 강화할 것이 없을 때의 답은 '받을 것이 없어요' 가 아니라 따로 (화면이 '강화에 쓸 남는 장비가 없어요' 라고 알린다)
    expect(err(() => w.act('enhAll'))).toBe('no enhance');
    expect(err(() => w.act('fuseAll'))).toBe('no fuse');
  });
  it('소탕: 별 3개만, 하루 횟수 · 추가 구매 · 다음 날 다시', () => {
    const w = world(6);
    w.act('starter', 'k_fire');
    expect(err(() => w.act('sweep', 0, 1))).toBe('locked');
    const st = w.s; st.stars[0] = 3; st.dia = 100; w.s = st;
    w.act('sweep', 0, 5);
    expect(err(() => w.act('sweep', 0, 1))).toBe('no entry');
    w.act('sweepBuy');
    expect(sweepMax(w.s, w.now)).toBe(10);
    w.act('sweep', 0, 5);
    expect(w.s.dm.p[0]).toBe(10);
    w.act('mission', 'd', 0);
    expect(w.s.dia).toBe(100 - 10 + K.dmDia);
    expect(w.s.pass.xp).toBe(K.dmXp);
    w.skip(DAY);
    w.act('ping');
    expect(w.s.sweep.used).toBe(0);
    expect(w.s.dm.p[0]).toBe(0);
  });
  it('출석 · 우편 · 월정액 · 상점은 해피코인을 쓴다', () => {
    const w = world(8);
    w.act('starter', 'k_fire');
    w.act('attend');
    expect(err(() => w.act('attend'))).toBe('already');
    expect(w.act('buyDia', 1).spend).toBe(100);
    expect(w.s.dia).toBe(110);
    expect(w.sia).toBe(900);
    w.act('buySub', 'n');
    expect(w.s.dia).toBe(160);
    expect(w.s.mail.length).toBe(1);
    w.act('mailAll');
    expect(w.s.dia).toBe(165);
    w.skip(DAY);
    w.act('ping');
    expect(w.s.mail.length).toBe(1);
    w.act('buyPkg');
    expect(err(() => w.act('buyPkg'))).toBe('already');
  });
  it('해피코인이 모자라면 거절', () => {
    const s = newState(T0);
    expect(err(() => runAction(s, 'buyDia', [3], { now: T0, rnd: () => 1, sia: 10 }))).toBe('no coins');
  });
  it('탑: 2-10 뒤에 열리고 한 층씩, 주가 바뀌면 주간 보상 우편', () => {
    const w = world(9);
    w.act('starter', 'k_fire');
    expect(err(() => w.act('start', 'tower', 1))).toBe('locked');
    const st = w.s;
    for (let i = 0; i < 20; i++) st.stars[i] = 1;
    st.chars[0].lv = 80; st.chars[0].st = 4;
    w.s = st;
    expect(err(() => w.act('start', 'tower', 2))).toBe('locked');
    w.act('start', 'tower', 1);
    const run = w.s.run!;
    const a = autoPlay(run.my, towerFight(1).waves, run.seed);
    w.act('finish', a.inputs);
    expect(w.s.tower.best).toBe(a.result.win ? 1 : 0);
    const s2 = w.s; s2.tower.best = 30; w.s = s2;
    w.skip(7 * DAY);
    w.act('ping');
    expect(w.s.mail.some((m) => m.r.dia === 40)).toBe(true);
    expect(w.s.tower.tried).toBe(0);
  });
  it('서버 우편(주간 순위)을 받아 넣는다 · 옛 저장을 읽는다', () => {
    const s = newState(T0);
    const r = runAction(s, 'ping', [], { now: T0, rnd: () => 1, inbox: [{ id: 7, title: '탑 주간 1위', dia: 100 }] });
    expect(r.took).toEqual([7]);
    expect(r.state.mail[0].r.dia).toBe(100);
    const old = cleanState({ dia: 5, chars: [{ u: 1, c: 'nope' }] }, T0);
    expect(old.dia).toBe(5);
    expect(old.chars.length).toBe(0);
    expect(old.stars.length).toBe(STAGES);
  });
  it('업적 · 도감 보상', () => {
    const w = world(10);
    w.act('starter', 'k_fire');
    w.act('dexAll');
    expect(w.s.dia).toBe(K.dexDia);
    expect(err(() => w.act('dexAll'))).toBe('nothing');
    const st = w.s; st.att.total = 7; w.s = st;
    w.act('achAll');
    expect(w.s.ach.attend).toBe(1);
    expect(ACH.length).toBeGreaterThan(10);
  });
  it('랭킹 창의 캐릭터 이름표(shared/ranking-dialog.js)가 규칙의 이름과 같다', () => {
    const m = /HSUMMON_NAMES = (\{[^\n]*\})/.exec(rankingDialog as string);
    expect(m).toBeTruthy();
    expect(JSON.parse(m![1])).toEqual(Object.fromEntries(CHARS.map((c) => [c.id, c.name])));
  });
});

describe('밸런스 숫자', () => {
  it('레벨업 값은 구간(20 · 40 · 60 · 80)마다 1 · 2 · 4 · 6배', () => {
    expect(lvCost(20)).toEqual({ gold: 1000, exp: 20 });
    expect(lvCost(21)).toEqual({ gold: 2100, exp: 42 });
    expect(lvCost(41)).toEqual({ gold: 8200, exp: 164 });
    expect(lvCost(80)).toEqual({ gold: 24000, exp: 480 });
  });
  it('스테이지의 적은 지역마다 세지고, 탑 · 던전의 적은 그대로', () => {
    expect(K.rHp.length).toBe(10);
    expect(K.rAtk.length).toBe(10);
    const foe = (id: number) => stageFight(id).waves[0].find((x) => x)!;
    expect([foe(0).hpM, foe(0).atkM]).toEqual([60, 105]);
    expect([foe(60).hpM, foe(60).atkM]).toEqual([190, 460]);
    const boss = stageFight(69).waves.flat().find((x) => x && x.boss)!;
    expect([boss.hpM, boss.atkM]).toEqual([Math.floor((190 * K.bossHp) / 100), Math.floor((460 * K.bossAtk) / 100)]);
    expect(towerFight(1).waves[0].find((x) => x && !x.boss)!.hpM).toBe(K.eHp);
    expect(dgFight(0, 1).waves[0].find((x) => x && !x.boss)!.atkM).toBe(K.eAtk);
    for (let r = 1; r < 7; r++) { expect(K.rHp[r]).toBeGreaterThanOrEqual(K.rHp[r - 1]); expect(K.rAtk[r]).toBeGreaterThanOrEqual(K.rAtk[r - 1]); }
  });
  it('권장 레벨에 맞게 키운 팀은 지역 보스를 자동 전투로 이긴다', () => {
    const gear: [string, number][] = [['w_r1', 0], ['a_r1', 0], ['x_r1', 0]];
    for (let r = 1; r <= 7; r++) {
      const lv = r * 10, st = Math.min(4, Math.ceil(lv / 20));
      const my: Spec[] = ['k_earth', 'k_fire', 'k_water', 'k_lightning'].map((c) => ({ c, st, lv, gear: r >= 2 ? gear : [] }));
      const f = stageFight(r * 10 - 1);
      let win = 0;
      for (let i = 0; i < 5; i++) if (autoPlay(my, f.waves, 100 + i, { rule: f.rule }).result.win) win++;
      expect(win).toBeGreaterThanOrEqual(4);
    }
  });
  it('일일 미션: 하나에 다이아 10, 다섯을 다 깨면 20 더 (하루 70)', () => {
    expect([K.dmDia, K.dmAll]).toEqual([10, 20]);
    const w = world(21);
    w.act('starter', 'k_fire');
    const s = w.s; s.dm.p = DAILY.map((d) => d.need); w.s = s;
    const dia = w.s.dia;
    expect(w.act('mission', 'd', 0).out.reward).toMatchObject({ dia: 10 });
    w.act('missionAll');
    expect(w.s.dia - dia).toBe(DAILY.length * 10 + 20);
    expect(w.s.dia - dia).toBe(70);
    expect(err(() => w.act('missionAll'))).toBe('nothing');
  });
  it('끝없는 탑 업적은 10 · 20 · 40 · 60층', () => {
    expect(ACH.find((a) => a.id === 'tower')!.tiers).toEqual([10, 20, 40, 60]);
    const w = world(22);
    w.act('starter', 'k_fire');
    const s = w.s; s.tower.best = 20; w.s = s;
    expect(w.act('ach', 'tower').out.reward).toMatchObject(achReward(0));
    expect(w.act('ach', 'tower').out.reward).toMatchObject(achReward(1));
    expect(err(() => w.act('ach', 'tower'))).toBe('nothing');
    const s2 = w.s; s2.tower.best = 60; w.s = s2;
    w.act('achAll');
    expect(w.s.ach.tower).toBe(4);
    expect(err(() => w.act('ach', 'tower'))).toBe('nothing');
  });
  it('옛 단계(10 · 30 · 50 · 100층)로 받아 둔 탑 업적: 받은 횟수가 그대로라 두 번 받지도, 잃지도 않는다', () => {
    const load = (got: number, best: number): HsState => {
      const w = world(23);
      w.act('starter', 'k_fire');
      const raw = JSON.parse(JSON.stringify(w.s)) as HsState;
      raw.ach.tower = got; raw.tower.best = best;
      return cleanState(raw, T0);
    };
    const claim = (s: HsState): { err: string; dia: number; got: number } => {
      const dia = s.dia;
      try { const r = runAction(s, 'ach', ['tower'], { now: T0, rnd: () => 1, sia: 0 }); return { err: '', dia: r.state.dia - dia, got: r.state.ach.tower }; }
      catch (e) { if (e instanceof RuleError) return { err: e.message, dia: 0, got: s.ach.tower }; throw e; }
    };
    // 10 · 30층을 받고 35층에 있던 계정: 새 2번째(20층)는 이미 받은 것으로 치고, 3번째(40층)는 아직
    expect(claim(load(2, 35))).toEqual({ err: 'nothing', dia: 0, got: 2 });
    expect(dots(load(2, 35), T0).ach).toBe(false);
    // 같은 계정이 40층에 닿으면 3번째 보상을 한 번만
    expect(claim(load(2, 40))).toEqual({ err: '', dia: achReward(2).dia, got: 3 });
    // 10층만 받고 25층에 있던 계정: 새 2번째(20층)를 바로 받을 수 있다
    expect(claim(load(1, 25))).toEqual({ err: '', dia: achReward(1).dia, got: 2 });
    // 10 · 30 · 50층을 다 받은 계정: 55층에서는 더 없고 60층에서 마지막 하나
    expect(claim(load(3, 55)).err).toBe('nothing');
    expect(claim(load(3, 60))).toEqual({ err: '', dia: achReward(3).dia, got: 4 });
    // 다 받은 계정 · 이상한 값
    expect(claim(load(4, 200)).err).toBe('nothing');
    expect(claim(load(9, 200)).err).toBe('nothing');
  });
  it('바람 기사 · 자연 기사의 기술 배율 (가장 센 기사를 넘지 않는다)', () => {
    expect([CHAR.k_wind.sk.mul, CHAR.k_wind.sk.hits, CHAR.k_wind.ult.mul]).toEqual([80, 3, 140]);
    expect([CHAR.k_nature.sk.mul, CHAR.k_nature.ult.mul]).toEqual([160, 140]);
    const others = CHARS.filter((c) => c.kind === 'knight' && c.id !== 'k_wind' && c.id !== 'k_nature');
    const atk = (id: string): number => statsOf({ c: id, st: 1, lv: 1 }).atk;
    // 적 하나에게 주는 스킬 피해 합 · 전체 필살기 피해 (역할의 공격력까지 넣어서) 가 불 · 번개 · 어둠 기사 가운데 가장 센 값 이하
    const skill = (c: typeof others[number]): number => (c.sk.tg === 'one' ? (c.sk.mul ?? 0) * (c.sk.hits ?? 1) * atk(c.id) : 0);
    const ult = (c: typeof others[number]): number => (c.ult.tg === 'all' ? (c.ult.mul ?? 0) * atk(c.id) : 0);
    for (const id of ['k_wind', 'k_nature']) {
      expect(skill(CHAR[id])).toBeLessThanOrEqual(Math.max(...others.map(skill)));
      expect(ult(CHAR[id])).toBeLessThanOrEqual(Math.max(...others.map(ult)));
    }
  });
});

describe('전체 검사(2026-12-25)에서 고친 규칙', () => {
  /** 2-10까지 깬, 키운 팀의 계정 */
  const grown = (seed: number) => {
    const w = world(seed);
    w.act('starter', 'k_fire');
    const s = w.s;
    s.chars = ['k_earth', 'k_fire', 'k_water', 'k_lightning'].map((c, i) => ({ u: i + 1, c, st: 4, lv: 80, tr: 0, lk: 0, g: [0, 0, 0] }));
    s.nid = 100; s.team = [1, 2, 3, 4];
    for (let i = 0; i < 20; i++) s.stars[i] = 3;
    w.s = s;
    return w;
  };
  const playDg = (w: ReturnType<typeof world>, kind: number) => {
    w.act('start', 'dg', kind, 1);
    const run = w.s.run!, f = fightOf(run);
    const a = autoPlay(run.my, f.waves, run.seed, { rule: f.rule });
    expect(a.result.win).toBe(true);
    return a.inputs;
  };

  it('전투 시작 효과 (장비의 보호막 15% · 게이지 30%, 초월 5의 게이지 30%) 는 적 편의 유닛도 받는다 — 아레나의 방어 팀', () => {
    const who: Spec = { c: 'k_earth', st: 4, lv: 80, tr: 5, gear: [['w_l1', 0], ['a_l1', 0]] };
    const mine = new Battle([who], [[{ c: 'm_slime', st: 1, lv: 1 }]], 1).units.find((u) => u.side === 0)!;
    const foe = new Battle([{ c: 'm_slime', st: 1, lv: 1 }], [[{ ...who, pas: true }]], 1).units.find((u) => u.side === 1)!;
    expect(mine.gauge).toBe(60);
    expect(mine.shield).toBeGreaterThan(0);
    expect(foe.gauge).toBe(mine.gauge);
    expect(foe.shield).toBe(mine.shield);
    // 장비도 초월도 없는 적 (스테이지 · 탑 · 던전) 은 그대로다
    const plain = new Battle([who], stageFight(0).waves, 1).units.filter((u) => u.side === 1);
    expect(plain.every((u) => u.gauge === 0)).toBe(true);
  });

  it('던전: 들고 있던 전투를 그 던전이 닫힌 날에 끝내면 보상이 없다 (열린 날이면 그날의 횟수로 센다)', () => {
    // T0 = 목요일. 골드 던전(0)은 월 · 목 · 주말에 열린다
    const w = grown(21);
    const held = playDg(w, 0);
    w.skip(DAY); // 금요일: 골드 던전이 닫힌 날
    const gold = w.s.gold;
    const r = w.act('finish', held);
    expect(r.out.win).toBe(true);
    expect(r.out.none).toBe(true);
    expect(r.out.reward).toBeUndefined();
    expect(w.s.gold).toBe(gold);
    expect(w.s.dg.used[0]).toBe(0);
    expect(w.s.run).toBeNull();
    // 같은 날에 끝내면 받는다
    const w2 = grown(22);
    const now = playDg(w2, 0);
    const g2 = w2.s.gold;
    const r2 = w2.act('finish', now);
    expect(r2.out.none).toBeUndefined();
    expect(w2.s.gold).toBeGreaterThan(g2);
    expect(w2.s.dg.used[0]).toBe(1);
    // 주말로 넘겨 끝내면 (열린 날) 그날의 한 번으로 센다
    const w3 = grown(23);
    const later = playDg(w3, 0);
    w3.skip(2 * DAY); // 토요일
    const g3 = w3.s.gold;
    w3.act('finish', later);
    expect(w3.s.gold).toBeGreaterThan(g3);
    expect(w3.s.dg.used[0]).toBe(1);
  });

  it('가방: 넣으려는 쪽만 본다 — 장비 가방이 가득 차도 캐릭터 뽑기 · 다이아뿐인 우편은 된다', () => {
    const w = grown(24);
    const s = w.s;
    s.dia = 100_000;
    s.gears = Array.from({ length: BAG_MAX + 1 }, (_, i) => ({ u: 1000 + i, g: 'w_c1', p: 0, lk: 0 })); // 전투 보상으로 300을 넘긴 가방
    s.nid = 5000;
    s.mail.push({ i: 4000, t: '다이아', r: { dia: 7 }, at: w.now }, { i: 4001, t: '장비', r: { gear: ['w_c1'] }, at: w.now });
    w.s = s;
    expect(err(() => w.act('pull', 'g', 1, false))).toBe('bag full');
    expect((w.act('pull', 'c', 10, false).out.pulls as unknown[]).length).toBe(10);
    const dia = w.s.dia;
    w.act('mail', 4000);
    expect(w.s.dia).toBe(dia + 7);
    expect(err(() => w.act('mail', 4001))).toBe('bag full'); // 장비가 든 우편은 자리가 나야 받는다
    expect(err(() => w.act('sweep', 0, 1))).toBe('bag full');
    // 골드 던전 소탕은 장비를 주지 않으므로 된다 (한 번 깬 단계만 소탕할 수 있다)
    const t = w.s; t.dg.best[0] = 1; w.s = t;
    expect(w.act('dgSweep', 0, 1).out.reward).toBeTruthy();
  });
});
