/** 오늘의 도전 · 주간 보스 (daily.ts · rules.ts start/finish): 날짜로 정해지는 조건, 하루 한 번 보상, 주간 점수와 단계 보상, 저장 모양 */
import { describe, expect, it } from 'vitest';
import { autoPlay } from '../../../supabase/functions/_shared/hsummon/battle.ts';
import { BOSSES, CHAR, HS_RULES, dayOf, weekOf } from '../../../supabase/functions/_shared/hsummon/data.ts';
import { DC, DC_INFO, DC_KINDS, WB, dailyOf, dcOf, dcResOk, dcTeamOk, wbBoss, wbFight, wbOf, wbPts } from '../../../supabase/functions/_shared/hsummon/daily.ts';
import { RuleError, cleanState, fightOf, newState, runAction, type ActionId, type HsState } from '../../../supabase/functions/_shared/hsummon/rules.ts';

const T0 = Date.UTC(2026, 11, 24, 3, 0, 0);
const DAY = 86_400_000;
const ctx = (now: number): any => ({ now, rnd: (() => { let x = 7; return () => (x = (Math.imul(x, 1103515245) + 12345) >>> 0); })(), admin: false }); // eslint-disable-line @typescript-eslint/no-explicit-any
const act = (s: HsState, a: ActionId, args: unknown[], now: number): { s: HsState; out: Record<string, unknown> } => { const r = runAction(s, a, args, ctx(now)); return { s: r.state, out: r.out }; };
/** 기사 넷 (높은 레벨) + 몬스터 둘을 가진, n 스테이지까지 깬 계정 */
function acct(cleared: number, lv = 60): HsState {
  const s = newState(T0);
  s.starter = 'k_fire';
  s.chars = ['k_fire', 'k_water', 'k_wind', 'k_earth', 'm_slime', 'm_bee'].map((c, i) => ({ u: i + 1, c, st: 3, lv, tr: 0, lk: 0, g: [0, 0, 0] as [number, number, number] }));
  s.team = [1, 2, 3, 4];
  for (let i = 0; i < cleared; i++) s.stars[i] = 3;
  s.day = dayOf(T0);
  return cleanState(s, T0);
}
const play = (s: HsState, now: number): { s: HsState; out: Record<string, unknown> } => {
  const run = s.run!; const f = fightOf(run);
  const { inputs } = autoPlay(run.my, f.waves, run.seed, { rule: f.rule, limit: f.limit });
  return act(s, 'finish', [inputs], now + 600_000);
};

describe('오늘의 도전', () => {
  it('1-10 을 깨야 열리고, 조건은 날짜로 정해져 누구에게나 같다', () => {
    expect(dailyOf(100, acct(9).stars)).toBeNull();
    const a = dailyOf(100, acct(30).stars)!, b = dailyOf(100, acct(50).stars)!;
    expect(a.k).toBe(b.k);
    expect(a.stage).toBe(29 - DC.back); expect(b.stage).toBe(49 - DC.back);
    const seen = new Set<string>();
    for (let d = 0; d < 60; d++) seen.add(dailyOf(20000 + d, acct(30).stars)!.k);
    expect(seen.size).toBe(DC_KINDS.length);
    for (const k of DC_KINDS) { expect(DC_INFO[k].d.length).toBeLessThanOrEqual(22); expect(DC_INFO[k].n.length).toBeLessThanOrEqual(8); }
  });
  it('팀 조건: 몬스터 둘 · 세 명 이하 · 네 가지 원소', () => {
    expect(dcTeamOk('mobs', ['k_fire', 'm_slime', 'm_bee'])).toBe(true);
    expect(dcTeamOk('mobs', ['k_fire', 'm_slime'])).toBe(false);
    expect(dcTeamOk('trio', ['k_fire', 'k_water', 'k_wind'])).toBe(true);
    expect(dcTeamOk('trio', ['k_fire', 'k_water', 'k_wind', 'k_earth'])).toBe(false);
    expect(dcTeamOk('prism', ['k_fire', 'k_water', 'k_wind', 'k_earth'])).toBe(true);
    expect(dcTeamOk('prism', ['k_fire', 'k_water', 'k_wind', 'm_imp'])).toBe(CHAR.m_imp.elem !== 'fire' && CHAR.m_imp.elem !== 'water' && CHAR.m_imp.elem !== 'wind');
    expect(dcResOk('fast', { win: true, rounds: DC.fast, deaths: 2 })).toBe(true);
    expect(dcResOk('fast', { win: true, rounds: DC.fast + 1, deaths: 0 })).toBe(false);
    expect(dcResOk('alive', { win: true, rounds: 30, deaths: 1 })).toBe(false);
    expect(dcResOk('alive', { win: false, rounds: 3, deaths: 0 })).toBe(false);
  });
  it('조건을 채워 이기면 하루에 한 번 보상을 받고, 스테이지 기록 · 경험치는 그대로다', () => {
    // 날을 바꿔 가며 '세 명 이하' 가 아닌 날을 찾는다 (기사 넷으로 도전할 수 있는 날)
    let now = T0, s = acct(30);
    for (let i = 0; i < 20; i++, now += DAY) { s = cleanState(act(s, 'ping', [], now).s, now); const d = dailyOf(s.day, s.stars)!; if (d.k === 'fast' || d.k === 'alive' || d.k === 'prism') break; }
    const dia = s.dia, gold = s.gold, lv = s.chars[0].lv, stars = s.stars.slice();
    let r = act(s, 'start', ['daily'], now);
    expect(r.s.run?.k).toBe('daily');
    expect(r.s.run?.v).toBe(HS_RULES);
    r = play(r.s, now);
    expect(r.out.win).toBe(true); expect(r.out.ok).toBe(true);
    expect(r.s.dia).toBe(dia + DC.reward.dia); expect(r.s.gold).toBe(gold + DC.reward.gold);
    expect(r.s.dc).toEqual({ day: r.s.day, done: 1 });
    expect(r.s.stars).toEqual(stars); expect(r.s.chars[0].lv).toBe(lv);
    expect(() => act(r.s, 'start', ['daily'], now + 700_000)).toThrow(RuleError);
    // 다음 날에는 다시 할 수 있다
    const next = cleanState(act(r.s, 'ping', [], now + DAY).s, now + DAY);
    expect(dcOf(next.dc, next.day).done).toBe(0);
  });
  it('팀이 조건에 맞지 않으면 시작하지 못한다', () => {
    let now = T0, s = acct(30);
    for (let i = 0; i < 30; i++, now += DAY) { s = cleanState(act(s, 'ping', [], now).s, now); if (dailyOf(s.day, s.stars)!.k === 'mobs') break; }
    expect(dailyOf(s.day, s.stars)!.k).toBe('mobs');
    expect(() => act(s, 'start', ['daily'], now)).toThrow(RuleError);
    const t = act(s, 'team', [[1, 2, 5, 6]], now).s;
    expect(act(t, 'start', ['daily'], now).s.run?.k).toBe('daily');
  });
});

describe('주간 보스', () => {
  it('3-10 을 깨야 열리고, 보스는 주마다 바뀌며 빠진 보스는 나오지 않는다', () => {
    expect(() => act(acct(29), 'start', ['wboss'], T0)).toThrow(RuleError);
    const seen = new Set<string>();
    for (let w = 0; w < 200; w++) seen.add(wbBoss(w));
    expect(seen.size).toBe(BOSSES.length - WB.skip.length);
    for (const c of WB.skip) expect(seen.has(c)).toBe(false);
    const f = wbFight(3, 40);
    expect(f.limit).toBe(WB.limit); expect(f.waves.length).toBe(1); expect(f.waves[0][0].gm?.length).toBeGreaterThan(0);
  });
  it('보스는 쓰러지지 않고, 준 피해가 점수로 쌓인다 · 하루 두 번', () => {
    let s = acct(40);
    const dia = s.dia;
    let r = act(s, 'start', ['wboss'], T0);
    expect(r.s.wb?.used).toBe(1);
    const run = r.s.run!; const f = fightOf(run);
    const res = autoPlay(run.my, f.waves, run.seed, { rule: f.rule, limit: f.limit }).result;
    expect(res.win).toBe(false); expect(res.rounds).toBeLessThanOrEqual(WB.limit + 1); expect(res.dmg).toBeGreaterThan(0);
    r = play(r.s, T0);
    expect(r.out.pts).toBe(wbPts(run.id, run.tier, res.dmg));
    expect(r.s.wb?.pts).toBe(r.out.pts);
    s = r.s;
    r = play(act(s, 'start', ['wboss'], T0 + 700_000).s, T0 + 700_000);
    expect(r.s.wb?.used).toBe(WB.tries);
    expect(() => act(r.s, 'start', ['wboss'], T0 + 2_000_000)).toThrow(RuleError);
    // 넘은 단계만큼 보상이 들어왔다
    const got = r.s.wb!.got;
    const want = WB.rewards.slice(0, got).reduce((a, x) => a + (x.dia ?? 0), 0);
    expect(r.s.dia).toBe(dia + want);
    expect(got).toBe(WB.steps.filter((x) => r.s.wb!.pts >= x).length);
    // 다음 날: 횟수가 돌아오고 점수는 남는다. 다음 주: 모두 새로
    const d1 = wbOf(r.s.wb, r.s.day + 1, weekOf(r.s.day));
    expect(d1.used).toBe(0); expect(d1.pts).toBe(r.s.wb!.pts);
    expect(wbOf(r.s.wb, r.s.day + 7, weekOf(r.s.day) + 1)).toMatchObject({ pts: 0, got: 0, used: 0 });
  });
  it('보상은 주에 한 번씩만: 단계를 다시 넘어도 또 받지 않는다', () => {
    const s = acct(40);
    s.wb = { week: weekOf(s.day), pts: WB.steps[3] + 5, day: s.day, used: 0, got: 4, best: 0 };
    const dia = s.dia;
    const r = play(act(s, 'start', ['wboss'], T0).s, T0);
    expect(r.s.dia).toBe(dia); expect(r.out.reward).toBeUndefined();
  });
});

describe('저장 모양', () => {
  it('한 번도 안 한 저장에는 칸이 생기지 않고, 이상한 값은 고쳐진다', () => {
    const s = acct(40);
    expect('dc' in s).toBe(false); expect('wb' in s).toBe(false);
    (s as any).wb = { week: weekOf(s.day), pts: -5, day: s.day, used: 99, got: 99, best: 'x' }; // eslint-disable-line @typescript-eslint/no-explicit-any
    (s as any).dc = { day: s.day, done: 7 }; // eslint-disable-line @typescript-eslint/no-explicit-any
    const c = cleanState(JSON.parse(JSON.stringify(s)), T0);
    expect(c.wb).toEqual({ week: weekOf(s.day), pts: 0, day: s.day, used: WB.tries, got: WB.steps.length, best: 0 });
    expect(c.dc).toEqual({ day: s.day, done: 1 });
  });
  it('예전 규칙 버전의 전투는 버려진다 (진행 중이던 판)', () => {
    const s = act(acct(40), 'start', ['stage', 0, 0], T0).s;
    s.run!.v = HS_RULES - 1;
    expect(cleanState(JSON.parse(JSON.stringify(s)), T0).run).toBeNull();
  });
});

describe('깊은 인연의 보상', () => {
  it('세 편을 모두 읽은 캐릭터만 체력 · 공격이 오른다 (전투에 들어가는 값도)', async () => {
    const { specOf } = await import('../../../supabase/functions/_shared/hsummon/rules.ts');
    const { statsOf, K } = await import('../../../supabase/functions/_shared/hsummon/data.ts');
    const { BOND_N } = await import('../../../supabase/functions/_shared/hsummon/bonds.ts');
    const { cleanSpec } = await import('../../../supabase/functions/_shared/hsummon/arena.ts');
    const s = acct(40);
    const a = specOf(s, s.chars[0]);
    expect(a.bd).toBeUndefined();
    s.bond = { k_fire: BOND_N - 1 };
    expect(specOf(s, s.chars[0]).bd).toBeUndefined();
    s.bond = { k_fire: BOND_N };
    const b = specOf(s, s.chars[0]);
    expect(b.bd).toBe(1);
    expect(specOf(s, s.chars[1]).bd).toBeUndefined();
    const x = statsOf(a), y = statsOf(b);
    expect(y.hp).toBe(Math.floor((x.hp * (100 + K.bondStat)) / 100));
    expect(y.atk).toBe(Math.floor((x.atk * (100 + K.bondStat)) / 100));
    expect(y.def).toBe(x.def); expect(y.spd).toBe(x.spd);
    // 아레나 방어 팀에 저장될 때도 남는다
    expect(cleanSpec(JSON.parse(JSON.stringify(b)))?.bd).toBe(1);
    expect(cleanSpec(JSON.parse(JSON.stringify(a)))?.bd).toBeUndefined();
  });
});
