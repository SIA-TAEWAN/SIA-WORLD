/**
 * NEXT.md 의 추가 기능 규칙: 서리 현장 잡기 · 복수 서리 · 이번 주 기록 (1단계), 흔적 · 함께 짓는 축제탑 · 수배 (2단계),
 * 하루 마을 이벤트 (3단계), 다른 게임 트로피 장식. 옛 저장본이 그대로 열리는지도 본다.
 */
import { describe, expect, it } from 'vitest';
import { CONST, DAY, HOUR, MIN, kstDay, kstHour, kstWeek } from '../../../supabase/functions/_shared/openvillage/data.ts';
import { newProfile, newWorld, pendingOf, type GameState, type World } from '../../../supabase/functions/_shared/openvillage/rules.ts';
import { runAction, type ActionCtx } from '../../../supabase/functions/_shared/openvillage/action.ts';
import { cleanProfile, cleanWorld } from '../../../supabase/functions/_shared/openvillage/state-json.ts';

/** 2026-12-07 (월) 10:00 KST */
const T0 = Date.UTC(2026, 11, 7, 1, 0, 0);
const SEC = 1000;
let seq = 0;
const ctx = (extra: Partial<ActionCtx> = {}): ActionCtx => ({ newId: () => `f${++seq}`, ...extra });

/** 같은 World 를 쓰는 사람들 (가입한 지 10일 — 서리 보호가 끝난 상태) */
function town(names: string[], t = T0) {
  const world = newWorld();
  const out: Record<string, GameState> = {};
  for (const me of names) {
    out[me] = { me, profile: { ...newProfile(t - 10 * DAY), money: 1e7, wood: 1e5, stone: 1e5 }, world };
    world.joined[me] = t - 10 * DAY;
  }
  return out;
}
function act(s: GameState, action: string, args: unknown[], t: number, c = ctx()) {
  const r = runAction(s, action, args, t, c);
  s.profile = r.state.profile;
  const w = s.world as unknown as Record<string, unknown>;
  for (const k of Object.keys(w)) delete w[k];
  Object.assign(w, r.state.world);
  return r;
}
/** b 의 장터(+ 집)를 짓고 h 시간 쌓이게 한 뒤의 시각과 장터 id */
function shop(b: GameState, hours = 5, x = 0, y = 0) {
  const id = act(b, 'build', ['market', x, y], T0).out.id as string;
  act(b, 'build', ['house', x + 2, y], T0);
  const t = T0 + hours * HOUR;
  act(b, 'state', [], t);
  return { id, t };
}

describe('1단계: 서리 현장 잡기', () => {
  it('서리는 30초 걸린다: 그 전에는 아무도 받지 않고, 30초 뒤 누구의 settle 이든 도둑 · 주인 우편과 이번 주 기록을 남긴다', () => {
    const { a, b, c } = town(['a', 'b', 'c']);
    const { id, t } = shop(b);
    act(a, 'state', [], t);
    const money = a.profile.money;
    const r = act(a, 'seori', [id], t).out.seori as { n: number; until: number };
    expect(r.n).toBeGreaterThan(0);
    expect(r.until).toBe(t + CONST.heist_ms);
    expect(a.profile.money).toBe(money);
    expect(a.world.items[id].heist).toEqual({ by: 'a', at: t, n: r.n, res: 'money' });
    expect(a.world.items[id].taken).toBe(r.n);
    // 29초: 아직
    act(c, 'state', [], t + 29 * SEC);
    expect(c.world.items[id].heist).toBeTruthy();
    expect(c.world.mail.a).toBeUndefined();
    // 30초: 지나가던 c 의 settle 이 마무리한다 (땅을 저장해야 한다)
    const done = act(c, 'state', [], t + 30 * SEC);
    expect(done.worldChanged).toBe(true);
    expect(c.world.items[id].heist).toBeUndefined();
    expect(c.world.mail.a[0].money).toBe(r.n);
    expect(c.world.mail.b.at(-1)?.revenge).toBe(true);
    expect(c.world.week).toMatchObject({ key: kstWeek(t), seori: { a: 1 }, robbed: { b: 1 } });
    act(a, 'state', [], t + MIN);
    expect(a.profile.money).toBe(money + r.n);
    expect(a.profile.news[0].text).toContain('서리 성공');
    // 주인: 소식 + 복수할 수 있는 상대
    act(b, 'state', [], t + MIN);
    expect(b.profile.news[0]).toMatchObject({ by: 'a', rv: 1 });
    expect(b.profile.revenge.a).toBe(t + MIN + CONST.revenge_ms);
  });

  it('30초 안에 주인이 잡으면: 가져가려던 것은 남고, 벌금 50% 를 받고, 도둑은 벌금을 문다 (0 아래로는 안 간다)', () => {
    const { a, b } = town(['a', 'b']);
    const { id, t } = shop(b);
    const before = pendingOf(b.world, b.world.items[id], t);
    const n = (act(a, 'seori', [id], t).out.seori as { n: number }).n;
    const money = b.profile.money;
    const got = act(b, 'catch', [id], t + 10 * SEC).out.catch as { fine: number; by: string };
    expect(got).toEqual({ fine: Math.floor(n / 2), by: 'a' });
    expect(b.profile.money).toBe(money + got.fine);
    expect(b.world.items[id].heist).toBeUndefined();
    expect(b.world.items[id].taken).toBe(0);
    expect(pendingOf(b.world, b.world.items[id], t)).toBe(before);
    expect(b.world.week.caught).toEqual({ b: 1 });
    expect(b.world.week.seori).toEqual({});
    // 도둑: 가진 돈이 벌금보다 적으면 0 까지만
    a.profile.money = 1;
    act(a, 'state', [], t + MIN);
    expect(a.profile.money).toBe(0);
    expect(a.profile.news[0].text).toContain('붙잡혔어요');
    // 30초가 지나도 아무것도 받지 못한다
    expect(a.world.mail.a).toBeUndefined();
    // 서리가 없는 건물은 잡을 것이 없다 · 남의 건물은 못 잡는다
    expect(() => act(b, 'catch', [id], t + MIN)).toThrow('no heist');
    expect(() => act(a, 'catch', [id], t + MIN)).toThrow('not yours');
  });

  it('목재 · 돌 서리의 벌금은 1개 = 10 으로 친다', () => {
    const { a, b } = town(['a', 'b']);
    const id = act(b, 'build', ['lumber', 0, 0], T0).out.id as string;
    const t = T0 + 6 * HOUR;
    act(b, 'state', [], t);
    const n = (act(a, 'seori', [id], t).out.seori as { n: number }).n;
    expect(n).toBeGreaterThan(0);
    const got = act(b, 'catch', [id], t + SEC).out.catch as { fine: number };
    expect(got.fine).toBe(Math.floor((n * CONST.res_money * CONST.catch_fine_pct) / 100));
  });

  it('서리 중인 건물은 다른 사람이 털 수 없다 (주인이 그사이 수확해도)', () => {
    const { a, b, c } = town(['a', 'b', 'c']);
    const { id, t } = shop(b);
    const n = (act(a, 'seori', [id], t).out.seori as { n: number }).n;
    expect(() => act(c, 'seori', [id], t + SEC)).toThrow('already taken');
    const money = b.profile.money;
    act(b, 'collect', [[id]], t + 2 * SEC);
    expect(b.world.items[id].taken).toBe(0);
    expect(() => act(c, 'seori', [id], t + 3 * SEC)).toThrow('already taken');
    // 수확한 뒤에 잡으면: 덜 받은 만큼을 바로 돌려받는다
    const afterCollect = b.profile.money;
    expect(afterCollect).toBeGreaterThan(money);
    const got = act(b, 'catch', [id], t + 4 * SEC).out.catch as { fine: number };
    expect(b.profile.money).toBe(afterCollect + n + got.fine);
  });
});

describe('1단계: 복수 서리', () => {
  it('하루 3번을 다 썼고 오늘 이미 턴 이웃이어도 한 번은 된다 · 두 번째는 막힌다 · 24시간 뒤에는 사라진다', () => {
    const { a, b } = town(['a', 'b']);
    const { id, t } = shop(b);
    // b 도 a 가 털 건물이 있어야 한다
    const mine = act(a, 'build', ['market', 8, 8], T0).out.id as string;
    act(a, 'build', ['house', 10, 8], T0);
    const mine2 = act(a, 'build', ['paddy', 8, 10], t - HOUR).out.id as string;
    act(a, 'seori', [id], t);
    act(b, 'state', [], t + MIN);
    expect(b.profile.revenge.a).toBeGreaterThan(t);
    b.profile.seoriN = CONST.seori_per_day;
    b.profile.seoriDone = ['a'];
    const r = act(b, 'seori', [mine], t + 2 * MIN).out.seori as { revenge: boolean };
    expect(r.revenge).toBe(true);
    expect(b.profile.revenge.a).toBeUndefined();
    expect(b.profile.seoriN).toBe(CONST.seori_per_day);
    expect(() => act(b, 'seori', [mine2], t + 3 * MIN)).toThrow('seori limit');
    // 24시간이 지나면 사라진다
    b.profile.revenge.a = t + DAY;
    act(b, 'state', [], t + DAY + MIN);
    expect(b.profile.revenge.a).toBeUndefined();
  });
  it('하루 횟수가 남아 있으면 복수를 아껴 둔다', () => {
    const { a, b } = town(['a', 'b']);
    const { id, t } = shop(b);
    const mine = act(a, 'build', ['market', 8, 8], T0).out.id as string;
    act(a, 'build', ['house', 10, 8], T0);
    act(a, 'seori', [id], t);
    act(b, 'state', [], t + MIN);
    const r = act(b, 'seori', [mine], t + 2 * MIN).out.seori as { revenge: boolean };
    expect(r.revenge).toBe(false);
    expect(b.profile.revenge.a).toBeGreaterThan(t);
    expect(b.profile.seoriN).toBe(1);
  });
});

describe('공통 바탕: 이번 주 기록', () => {
  it('주가 바뀌면 기록을 비우고 지난 주 서리왕을 수배한다 (같은 수면 id 가 앞선 사람)', () => {
    const { a } = town(['a']);
    act(a, 'state', [], T0);
    const k = kstWeek(T0);
    expect(a.world.week.key).toBe(k);
    a.world.week.seori = { x: 2, b: 3, a: 3 };
    a.world.week.caught = { a: 1 };
    // 같은 주 일요일 밤까지는 그대로
    act(a, 'state', [], T0 + 6 * DAY + 13 * HOUR);
    expect(a.world.week.seori).toEqual({ x: 2, b: 3, a: 3 });
    expect(a.world.wanted).toBeUndefined();
    // 월요일 0시 (KST)
    const r = act(a, 'state', [], T0 + 6 * DAY + 14 * HOUR);
    expect(r.worldChanged).toBe(true);
    expect(a.world.week).toEqual({ key: k + 1, seori: {}, caught: {}, robbed: {} });
    expect(a.world.wanted).toEqual({ uid: 'a', key: k + 1, n: 3 });
    // 다음 주에 아무도 서리하지 않았으면 수배도 풀린다
    act(a, 'state', [], T0 + 14 * DAY);
    expect(a.world.wanted).toBeUndefined();
  });
  it('kstWeek 는 월요일 0시(KST)에 바뀌고 kstHour 는 한국 시각', () => {
    const mon = Date.UTC(2026, 11, 6, 15, 0, 0); // 12/7 (월) 00:00 KST
    expect(kstWeek(mon) - kstWeek(mon - 1)).toBe(1);
    expect(kstWeek(mon + 7 * DAY - 1)).toBe(kstWeek(mon));
    expect(kstHour(mon)).toBe(0);
    expect(kstHour(T0)).toBe(10);
    expect(kstDay(mon) - kstDay(mon - 1)).toBe(1);
  });
});

describe('옛 저장본', () => {
  /** 이 기능들이 생기기 전의 저장 모양 (week · wanted · coop · event · heist · marks · revenge 가 없다) */
  const OLD_WORLD = {
    r: 15,
    items: { i1: { id: 'i1', o: 'b', t: 'market', x: 0, y: 0, lv: 2, acc: T0, bank: 3, taken: 5, dev: 0, spent: { m: 200, w: 0, s: 0 }, tint: 1 } },
    seen: { b: T0 }, joined: { b: T0 - 10 * DAY }, mail: { b: [{ t: T0, text: '옛 소식', money: 5, by: 'a' }] }, net: { b: ['d:abc'] },
  };
  const OLD_PROFILE = {
    money: 1234, wood: 5, stone: 6, dev: 7, keep: 1, stage: 1, joinedAt: T0 - 10 * DAY, day: kstDay(T0), albaN: 1, albaDone: ['i9'], seoriN: 2, seoriDone: ['z'],
    demolishN: 0, attendDay: kstDay(T0), upkeepDay: kstDay(T0), tut: 3, seq: 4, news: [{ t: T0, text: '안녕', by: 'a' }], monsters: [{ id: 'imp', home: null }],
  };
  it('새 필드가 없는 저장본이 cleanWorld / cleanProfile 로 그대로 열리고 기본값이 채워진다', () => {
    const w: World = cleanWorld(JSON.parse(JSON.stringify(OLD_WORLD)));
    const p = cleanProfile(JSON.parse(JSON.stringify(OLD_PROFILE)), T0);
    expect(w.items.i1).toEqual(OLD_WORLD.items.i1);
    expect(w).toMatchObject({ r: 15, seen: OLD_WORLD.seen, joined: OLD_WORLD.joined, mail: OLD_WORLD.mail, net: OLD_WORLD.net });
    expect(w.week).toEqual({ key: 0, seori: {}, caught: {}, robbed: {} });
    expect(w.wanted).toBeUndefined();
    expect(p).toMatchObject(OLD_PROFILE);
    expect(p.revenge).toEqual({});
    // 그대로 동작한다: 첫 settle 이 이번 주 번호를 적고, 옛 우편도 받는다
    const s: GameState = { me: 'b', profile: p, world: w };
    const r = act(s, 'collect', [['i1']], T0 + HOUR);
    expect(r.worldChanged).toBe(true);
    expect(s.world.week.key).toBe(kstWeek(T0));
    expect(s.profile.news[0].text).toBe('옛 소식');
  });
  it('새 상태도 JSON 으로 저장했다가 읽으면 같다 (서리 중 · 복수 · 이번 주 기록 · 수배)', () => {
    const { a, b } = town(['a', 'b']);
    const { id, t } = shop(b);
    act(a, 'seori', [id], t);
    a.world.wanted = { uid: 'b', key: kstWeek(t), n: 2 };
    a.profile.revenge = { b: t + HOUR };
    expect(cleanWorld(JSON.parse(JSON.stringify(a.world)))).toEqual(a.world);
    expect(cleanProfile(JSON.parse(JSON.stringify(a.profile)), t)).toEqual(a.profile);
    act(b, 'state', [], t + MIN);
    expect(cleanWorld(JSON.parse(JSON.stringify(b.world)))).toEqual(b.world);
    expect(cleanProfile(JSON.parse(JSON.stringify(b.profile)), t + MIN)).toEqual(b.profile);
  });
});
