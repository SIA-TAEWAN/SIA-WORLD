/** 다른 사람과 이어지는 것: 주간 보스 순위 · 도우미 (캐릭터 빌리기) · 아레나 방어 전투 다시 보기. SQL 쪽은 scripts/pg-hsummon.ts 가 본다 */
import { describe, expect, it } from 'vitest';
import { botTeam, teamPower, type ArReplay } from '../../../supabase/functions/_shared/hsummon/arena.ts';
import { HS_RULES } from '../../../supabase/functions/_shared/hsummon/data.ts';
import { autoPlay, replay } from '../../../supabase/functions/_shared/hsummon/battle.ts';
import { HP } from '../../../supabase/functions/_shared/hsummon/helper.ts';
import { WB, wbPrize } from '../../../supabase/functions/_shared/hsummon/daily.ts';
import { RuleError, cleanState, fightOf, newState, runAction, type ActionId, type Ctx, type HsState } from '../../../supabase/functions/_shared/hsummon/rules.ts';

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

const pool = [{ i: 11, n: '하나', s: { c: 'b_dragon', st: 4, lv: 100, tr: 5, gear: [['w_l1', 5]], dex: 80 } }, { i: 12, n: '둘', s: { c: 'k_fire', st: 3, lv: 52, tr: 0, gear: [], dex: 9 } }, { i: 0, n: '이상함', s: { c: 'k_wind', st: 1, lv: 1 } }, { i: 13, n: '없는 캐릭터', s: { c: 'zz', st: 1, lv: 1 } }];
const find = (s: HsState, ...a: unknown[]): HsState => run(s, 'hpFind', a, { soc: { helpers: pool } }).state;

describe('도우미', () => {
  it('1-10 을 깨야 열린다 · 후보는 하루에 한 번 정하고, 모자란 자리는 용병이 채운다', () => {
    expect(err(() => run(acct(9), 'hpFind'))).toBe('locked');
    const s = find(acct(10));
    expect(s.hp!.list.map((x) => x.i)).toEqual([11, 12, -3]);
    expect(new Set(s.hp!.list.map((x) => x.s.c)).size).toBe(HP.list);
    expect(run(s, 'hpFind', [], { soc: { helpers: [] } }).state.hp!.list).toEqual(s.hp!.list);
    expect(run(s, 'hpFind', [1], { soc: { helpers: [] } }).state.hp!.list.every((x) => x.i < 0)).toBe(true);
    const low = run(acct(10, 12), 'hpFind').state;
    for (const x of low.hp!.list) expect(x.s.lv).toBeLessThanOrEqual(12);
  });
  it('데려가면 상태에 있는 능력치로만 싸운다: 기기가 능력치를 보내도 쓰지 않는다 · 레벨은 내 최고까지', () => {
    const s = find(acct(20));
    const r = run(s, 'start', ['stage', 5, 0, 11]);
    const my = r.state.run!.my, at = r.state.run!.hp!.at;
    expect(my[at]).toMatchObject({ c: 'b_dragon', lv: 50, st: 3, tr: 0 });
    expect(r.state.run!.u![at]).toBe(0);
    expect(my.filter(Boolean).length).toBe(4);
    // 가장 약한 내 캐릭터 (전투력이 가장 낮은 물의 기사) 자리에 들어갔다
    expect(my.some((x) => x?.c === 'k_water')).toBe(false);
    expect(r.soc).toEqual({ lend: 11 });
    expect(r.state.hp!.used).toBe(1);
    expect(r.state.team).toEqual(s.team);
    for (const bad of [{ c: 'b_dragon', lv: 100 }, '11', 1.5]) expect(err(() => run(s, 'start', ['stage', 5, 0, bad]))).toBe('bad args');
    expect(err(() => run(s, 'start', ['stage', 5, 0, 999]))).toBe('no helper');
    expect(run(s, 'start', ['stage', 5, 0]).soc).toBeUndefined();
  });
  it('빌린 캐릭터의 장비와 도감 보너스는 내 수준까지만', () => {
    const at = (s: HsState, gear: [string, number][], dex = 80) => {
      const t = run(s, 'hpFind', [], { soc: { helpers: [{ i: 11, n: '하나', s: { c: 'b_dragon', st: 4, lv: 100, tr: 5, gear, dex } }] } }).state;
      const r = run(t, 'start', ['stage', 5, 0, 11]).state.run!;
      return r.my[r.hp!.at]!;
    };
    const s = acct(20);
    s.dex = { k_fire: 2, k_water: 1 };
    // 가진 장비가 없으면 뺀다
    expect(at(s, [['w_l1', 5], ['a_l2', 5]])).toMatchObject({ gear: [], dex: 3 });
    s.gears = [{ u: 50, g: 'w_l2', p: 2, lk: 0 }, { u: 51, g: 'w_r1', p: 5, lk: 0 }, { u: 52, g: 'a_r1', p: 3, lk: 0 }] as HsState['gears'];
    // 등급이 같으면 강화만, 더 높으면 내 것으로, 내 것보다 못하면 그대로
    expect(at(s, [['w_l1', 5], ['a_l2', 5], ['x_l1', 5]]).gear).toEqual([['w_l1', 2], ['a_r1', 3]]);
    expect(at(s, [['w_r2', 5], ['a_r2', 1]], 2)).toMatchObject({ gear: [['w_r2', 5], ['a_r2', 1]], dex: 2 });
  });
  it('같은 캐릭터가 있으면 그 자리, 빈자리가 있으면 거기 · 앞줄 차례를 지킨다', () => {
    const s = find(acct(20));
    const a = run(s, 'start', ['stage', 5, 0, 12]).state.run!;
    expect(a.my.filter((x) => x?.c === 'k_fire').length).toBe(1);
    expect(a.my[a.hp!.at]!.lv).toBe(50);
    s.team = [2, 3, 0, 0];
    const b = run(s, 'start', ['stage', 5, 0, 11]).state.run!;
    expect(b.my.filter(Boolean).length).toBe(3);
    s.team = [1, 0, 0, 0];
    expect(err(() => run(s, 'start', ['stage', 5, 0, 12]))).toBe('empty team');
  });
  it('스테이지에서만: 아레나 · 주간 보스 · 오늘의 도전 · 탑 · 던전에는 데려갈 수 없다', () => {
    const s = find(acct(40));
    for (const k of ['arena', 'wboss', 'daily', 'tower', 'dg']) expect(err(() => run(s, 'start', [k, 0, 1, 11])), k).toBe('bad args');
  });
  it('하루 세 번까지 · 다음 날 다시 찬다 · 용병은 SQL 이 할 일이 없다', () => {
    let s = find(acct(20));
    for (let i = 0; i < HP.tries; i++) { const r = run(s, 'start', ['stage', 5, 0, i ? 12 : -3]); expect(r.soc).toEqual(i ? { lend: 12 } : undefined); s = r.state; }
    expect(err(() => run(s, 'start', ['stage', 5, 0, 12]))).toBe('no entry');
    const d = T0 + 86_400_000;
    expect(err(() => run(s, 'start', ['stage', 5, 0, 12], {}, d))).toBe('no helper');
    const n = run(s, 'hpFind', [], { soc: { helpers: pool } }, d).state;
    expect(run(n, 'start', ['stage', 5, 0, 12], {}, d).state.hp!.used).toBe(1);
  });
  it('이기면 내 캐릭터만 경험치를 받고, 전투는 다시 돌려 확인된다', () => {
    const s = run(find(acct(20)), 'start', ['stage', 0, 0, 11]).state;
    const f = fightOf(s.run!);
    const r = run(s, 'finish', [autoPlay(s.run!.my, f.waves, s.run!.seed, { rule: f.rule }).inputs], {}, T0 + 600_000);
    expect(r.out.win).toBe(true);
    expect((r.out.xp as { u: number }[]).map((x) => x.u).sort()).toEqual([1, 3, 4]);
  });
  it('내 대표: 처음에는 가장 센 캐릭터, 고를 수 있고, 거둘 수 있다 · 창을 연 적이 없으면 아무것도 나가지 않는다', () => {
    expect(run(acct(20), 'ping').state.hp).toBeUndefined();
    let s = find(acct(20));
    expect(s.hp!.snap?.c).toBe('k_fire'); expect(s.hp!.prog).toBe(20);
    s = run(s, 'hpSet', [5]).state;
    expect(s.hp!.snap?.c).toBe('m_slime');
    expect(err(() => run(s, 'hpSet', [777]))).toBe('no char');
    expect(run(s, 'hpSet', [-1]).state.hp!.snap).toBeNull();
    s.chars = s.chars.filter((c) => c.u !== 5);
    expect(run(s, 'ping').state.hp!.snap?.c).toBe('k_fire');
  });
});

describe('아레나 방어 전투 다시 보기', () => {
  /** 사람 (id = 계정 번호) 또는 연습 상대와 싸우는 중인 상태 */
  const fighting = (bot = 0): HsState => {
    const s = acct(20);
    const foe = botTeam(5, 1000);
    s.ar.on = 1; s.ar.od = s.ar.day;
    s.ar.opp = [{ id: bot ? 'bot:5' : '00000000-0000-4000-8000-000000000001', bot, n: '상대', r: 1000, pw: teamPower(foe), team: foe, done: 0 }];
    return run(s, 'start', ['arena', 0], { ar: { on: true, rating: 1000, log: [] } }).state;
  };
  const inputsOf = (s: HsState): [number, number][] => autoPlay(s.run!.my, [s.run!.foe!], s.run!.seed, { duel: true }).inputs;
  it('사람과 싸운 판의 입력만 저장하고, 꺼내서 다시 돌리면 똑같은 결과가 나온다', () => {
    const s = fighting(), inputs = inputsOf(s);
    const r = run(s, 'finish', [inputs], { ar: { on: true, rating: 1000 } });
    const rec = r.soc!.rec!;
    expect(Object.keys(rec).sort()).toEqual(['foe', 'inputs', 'my', 'rules', 'seed']);
    const back = run(r.state, 'arReplay', [1], { ar: { on: true, rating: 1000, replay: { ...JSON.parse(JSON.stringify(rec)), n: '공격자', win: r.out.win, mine: true } } }).out.replay as ArReplay;
    const a = replay(s.run!.my, [s.run!.foe!], s.run!.seed, { duel: true }, inputs), b = replay(back.my, [back.foe], back.seed, { duel: true }, back.inputs);
    expect(b).toEqual(a); expect(b!.win).toBe(r.out.win);
    expect(JSON.stringify(rec).length).toBeLessThan(20_000);
  });
  it('연습 상대와의 판 · 틀린 기록 · 나간 판은 남기지 않는다', () => {
    const b = fighting(1);
    expect(run(b, 'finish', [inputsOf(b)], { ar: { on: true, rating: 1000 } }).soc).toBeUndefined();
    expect(run(fighting(), 'finish', [[[9, 9]]], { ar: { on: true, rating: 1000 } }).soc).toBeUndefined();
    expect(run(fighting(), 'quit', [], { ar: { on: true, rating: 1000 } }).soc).toBeUndefined();
  });
  it('규칙 버전이 바뀐 기록은 old rules · 없으면 no replay · 방어 기록이 버전을 들고 온다', () => {
    const s = acct(20), ar = { on: true, rating: 1000 };
    expect(err(() => run(s, 'arReplay', [1], { ar: { ...ar, replay: { rules: HS_RULES - 1, my: [], foe: [], seed: 1, inputs: [] } } }))).toBe('old rules');
    expect(err(() => run(s, 'arReplay', [1], { ar }))).toBe('no replay');
    const log = [{ i: 2, n: '가', r: 1000, win: true, d: -5, at: 1, v: HS_RULES }, { i: 1, n: '나', r: 1000, win: true, d: -5, at: 1, v: null }];
    expect(run(s, 'ping', [], { ar: { ...ar, log } }).state.ar.log.map((x) => x.v)).toEqual([HS_RULES, undefined]);
  });
});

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
