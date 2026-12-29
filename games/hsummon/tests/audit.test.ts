/**
 * 서버 규칙 전체검사 (2026-12-29): 아무 동작에 아무 값이나 넣어도 상태가 늘 유효한가 (씨앗 고정 무작위 시험) · 깨진 저장의 복구 ·
 * DB 가 거절하는 글자 · 주간 보스의 잣대 · 다시 보기의 입력 꼴
 */
import { describe, expect, it } from 'vitest';
import { arRec, readReplay } from '../../../supabase/functions/_shared/hsummon/arena.ts';
import { autoPlay, replay } from '../../../supabase/functions/_shared/hsummon/battle.ts';
import { WB, wbFight, wbLevel, wbPts } from '../../../supabase/functions/_shared/hsummon/daily.ts';
import { CHARS, HS_RULES, K, cutText, type Spec } from '../../../supabase/functions/_shared/hsummon/data.ts';
import { Rng } from '../../../supabase/functions/_shared/hsummon/rng.ts';
import { ACTIONS, RuleError, cleanState, fightOf, newState, runAction, type ActionId, type HsState, type Run } from '../../../supabase/functions/_shared/hsummon/rules.ts';

const T0 = Date.UTC(2026, 11, 29, 3);
const copy = <T>(x: T): T => JSON.parse(JSON.stringify(x));
/** DB (jsonb) 가 받지 않는 글자가 들어 있나 (짝 없는 이모지 반쪽 · 0번 글자) */
const badText = (s: unknown): boolean => /\\ud[89a-f][0-9a-f]{2}|\\u0000/i.test(JSON.stringify(s));

/** 어기면 안 되는 것: 음수 · 소수 재화, 겹치는 번호, 없는 캐릭터의 편성, 두 명이 낀 장비, 다시 읽으면 달라지는 저장 */
function faults(s: HsState): string[] {
  const out: string[] = [];
  for (const k of ['dia', 'gold', 'exp', 'stone', 'tc', 'tg', 'hsel', 'pickC', 'pickG', 'ess', 'pc', 'pg'] as const) if (!Number.isSafeInteger(s[k]) || s[k] < 0) out.push(k + ' ' + s[k]);
  const us = [...s.chars, ...s.gears].map((x) => x.u);
  if (new Set(us).size !== us.length) out.push('dup u');
  const worn = s.chars.flatMap((c) => c.g).filter(Boolean);
  if (new Set(worn).size !== worn.length || worn.some((u) => !s.gears.some((g) => g.u === u))) out.push('gear');
  const team = s.team.filter(Boolean).map((u) => s.chars.find((c) => c.u === u)?.c);
  if (team.includes(undefined) || new Set(team).size !== team.length) out.push('team');
  if (badText(s)) out.push('text');
  for (const c of s.chars) if (!c.x) delete c.x;
  if (JSON.stringify(sorted(cleanState(copy(s), s.at))) !== JSON.stringify(sorted(copy(s)))) out.push('clean');
  return out;
}
const sorted = (v: unknown): unknown => (Array.isArray(v) ? v.map(sorted) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).filter(([, x]) => x !== undefined).sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, x]) => [k, sorted(x)])) : v);

describe('무작위 입력', () => {
  it('어떤 동작에 어떤 값을 보내도 규칙의 거절 (RuleError) 이거나 유효한 상태다', () => {
    const g = new Rng(20261229);
    const pick = <T>(l: readonly T[]): T => l[g.int(l.length)];
    const weird = (): unknown => pick([null, -1, 0, 1, 2, 3, 1.5, 1e308, 9007199254740991, '', '1', 'c', 'g', 'p', '__proto__', 'constructor', [], {}, [[]], [1, 2, 3, 4], true, '가나다라마바사😀', 'a\u0000b']);
    const done = new Set<string>();
    for (let round = 0; round < 24; round++) {
      let now = T0 + g.int(30) * 86_400_000;
      const rnd = (): number => g.next();
      let s = runAction(newState(now), 'starter', ['k_fire'], { now, rnd }).state;
      if (round % 3) {
        for (const k of ['dia', 'gold', 'exp', 'stone', 'tc', 'tg', 'hsel', 'pickC', 'pickG', 'ess'] as const) s[k] = pick([0, 3, 100_000]);
        const n = pick([5, 20, 60, 100]);
        for (let i = 0; i < n; i++) { s.stars[i] = 3; if (n === 100) s.hstars[i] = 3; }
        for (let i = 0; i < 20; i++) { const c = pick(CHARS), st = 1 + g.int(c.kind === 'mob' ? 3 : 4); s.chars.push({ u: s.nid++, c: c.id, st, lv: K.lvCap[st - 1], tr: 0, lk: 0, g: [0, 0, 0] }); }
      }
      for (let k = 0; k < 150; k++) {
        const cu = (): number => pick(s.chars).u, gu = (): number => (s.gears.length ? pick(s.gears).u : 0);
        const a: ActionId = pick([...ACTIONS, 'start', 'start', 'start', 'finish', 'finish', 'finish'] as ActionId[]);
        let args: unknown[] = [weird(), weird(), weird(), weird()];
        if (g.int(4)) {
          const good: Partial<Record<ActionId, unknown[]>> = {
            pull: [pick(['c', 'g']), pick([1, 10]), g.int(2)], level: [cu(), pick([1, 100])], fuse: [cu(), cu()], trans: [cu(), pick([0, cu()])], sell: [[cu(), cu()]], lock: [cu()], equip: [cu(), gu()],
            autoEquip: [cu()], enh: [gu(), pick([0, gu()])], team: [[cu(), cu(), 0, cu()]], saveTeam: [g.int(5), weird()], loadTeam: [g.int(5)], sweep: [g.int(100), pick([1, 10]), g.int(3)],
            start: pick([['stage', g.int(101), g.int(3)], ['stage', g.int(20), 0, pick([-1, -2, 11, 12])], ['tower', s.tower.best + 1], ['dg', g.int(3), 1], ['arena', g.int(3)], ['daily'], ['wboss']]),
            buyDia: [g.int(6)], arDef: [[cu(), 0, cu(), 0]], hpSet: [pick([-1, 0, cu()])], mission: [pick(['d', 'w']), g.int(6) - 1], bond: [pick(s.chars).c, g.int(3)],
          };
          args = good[a] ?? args;
        }
        if (a === 'finish' && s.run && g.int(4)) { const f = fightOf(s.run); args = [autoPlay(s.run.my, f.waves, s.run.seed, { rule: f.rule, limit: f.limit, duel: f.duel }).inputs]; }
        now += pick([10, 60_000, 60_000, 3_600_000, 86_400_000]);
        const soc = { helpers: pick<unknown>([undefined, 'x', [null, { i: 11, n: '가'.repeat(19) + '😀', s: { c: 'b_dragon', st: 4, lv: 100, tr: 5, gear: [['w_l1', 9]], dex: 80 } }]]) };
        const inbox = g.int(20) ? [] : [{ id: 1, title: 'x'.repeat(39) + '😀', reward: { gold: 5 } }, { id: 2, title: '', reward: { gold: -5 } }];
        const before = copy(s);
        try {
          const r = runAction(cleanState(copy(s), now), a, copy(args), { now, rnd, sia: pick([0, 1000]), inbox, soc });
          s = r.state; done.add(a);
          const bad = faults(s);
          if (bad.length || !Number.isSafeInteger(r.spend) || r.spend < 0) throw new Error(`${a} ${JSON.stringify(args).slice(0, 200)}: ${bad.join(', ')} spend ${r.spend}`);
        } catch (e) {
          if (!(e instanceof RuleError)) throw e;
          s = before;
        }
      }
    }
    expect(done.size).toBeGreaterThan(35);
  }, 60_000);
});

describe('저장', () => {
  it('글자를 자를 때 이모지가 반쪽으로 남지 않는다 (DB 가 저장을 통째로 거절한다): 팀 이름 · 우편 제목', () => {
    expect(cutText('가나다라마바사😀', 8)).toBe('가나다라마바사');
    expect(cutText('가나다라마바😀', 8)).toBe('가나다라마바😀');
    expect(cutText('a\u0000b\n', 8)).toBe('ab');
    const s = runAction(newState(T0), 'starter', ['k_fire'], { now: T0, rnd: () => 1 }).state;
    const r = runAction(s, 'saveTeam', [0, '가나다라마바사😀'], { now: T0, rnd: () => 1, inbox: [{ id: 1, title: 'x'.repeat(39) + '😀', reward: { gold: 5 } }] });
    expect(r.state.teams[0].n).toBe('가나다라마바사');
    expect(r.state.mail.length).toBe(1);
    expect(badText(r.state)).toBe(false);
  });
  it('한 칸이 깨진 저장도 읽힌다: 나머지는 그대로 두고 그 칸만 처음 값으로', () => {
    const s = runAction(newState(T0), 'starter', ['k_fire'], { now: T0, rnd: () => 1 }).state;
    s.gold = 777;
    const broken = { ...copy(s), dia: null, tc: -3, dm: { p: null, c: 'x' }, wm: 5, nid: 1, team: [1, 99, 0, 0], run: { k: 'stage', id: 0, tier: 0, seed: 1, my: [null, 'x'], at: T0, v: HS_RULES } } as Record<string, unknown>;
    (broken.chars as Record<string, unknown>[])[0].g = null;
    const c = cleanState(broken, T0);
    expect([c.gold, c.dia, c.tc, c.run]).toEqual([777, 0, 0, null]);
    expect(c.chars[0].g).toEqual([0, 0, 0]);
    expect(c.team).toEqual([1, 0, 0, 0]);
    expect(c.nid).toBeGreaterThan(1);
    expect(c.dm).toEqual({ p: [0, 0, 0, 0, 0], c: [0, 0, 0, 0, 0], all: 0 });
    for (const a of ['ping', 'missionAll', 'finish'] as ActionId[]) { try { runAction(copy(c), a, [], { now: T0, rnd: () => 1 }); } catch (e) { expect(e).toBeInstanceOf(RuleError); } }
  });
});

describe('주간 보스의 잣대', () => {
  const team = (...lv: number[]): Spec[] => ['m_slime', 'k_fire', 'm_imp', 'k_water'].map((c, i) => ({ c, lv: lv[i], st: lv[i] > 60 && c[0] === 'k' ? 4 : lv[i] > 40 ? 3 : 1 }));
  it('보스의 레벨은 평균이지만 가장 높은 캐릭터보다 WB.lvGap 넘게 낮아지지 않는다', () => {
    expect(wbLevel(team(60, 60, 50, 50))).toBe(55);
    expect(wbLevel(team(1, 100, 1, 1))).toBe(100 - WB.lvGap);
    expect(wbLevel([null, null])).toBe(1);
  });
  it('레벨이 아주 낮은 캐릭터를 섞는 것이 고른 팀보다 유리하지 않다', () => {
    const avg = (my: Spec[]): number => {
      let sum = 0;
      for (let w = 0; w < 6; w++) for (let i = 0; i < 4; i++) { const lv = wbLevel(my), f = wbFight(w, lv); sum += wbPts(w, lv, autoPlay(my, f.waves, 1 + i * 77, { rule: f.rule, limit: f.limit }).result.dmg); }
      return sum;
    };
    expect(avg(team(1, 100, 1, 1))).toBeLessThan(avg(team(60, 100, 60, 100)));
  });
});

it('다시 보기: 기기가 숫자를 글자로 보내도 서버가 재생한 것과 같은 숫자로 남는다', () => {
  const my: Spec[] = [{ c: 'k_fire', st: 3, lv: 50, atkM: 250 }], foe: Spec[] = [{ c: 'k_water', st: 1, lv: 30, atkM: 250, pas: true }];
  const { inputs, result } = autoPlay(my, [foe], 5, { duel: true });
  const sent = inputs.map(([a, t]) => [String(a), ' '.repeat(50) + t]);
  expect(replay(my, [foe], 5, { duel: true }, sent)).toEqual(result);
  const run = { k: 'arena', id: 0, tier: 0, seed: 5, my, foe, at: T0, v: HS_RULES, opp: { id: 'x', bot: 0, n: '', r: 1000, pw: 1 } } as Run;
  const rec = arRec(run, sent)!;
  expect(rec.inputs).toEqual(inputs);
  const back = readReplay({ ...copy(rec), n: '가', win: result.win }, (m) => { throw new RuleError(m); });
  expect(replay(back.my, [back.foe], back.seed, { duel: true }, back.inputs)).toEqual(result);
});
