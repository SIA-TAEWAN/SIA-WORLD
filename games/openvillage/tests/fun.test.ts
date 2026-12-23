/**
 * NEXT.md 의 추가 기능 규칙: 서리 현장 잡기 · 복수 서리 · 이번 주 기록 (1단계), 흔적 · 함께 짓는 축제탑 · 수배 (2단계),
 * 하루 마을 이벤트 (3단계), 다른 게임 트로피 장식. 옛 저장본이 그대로 열리는지도 본다.
 */
import { describe, expect, it } from 'vitest';
import { CONST, DAY, GOLD_MONEY, HOUR, MERCHANT_PRICE, MIN, TROPHY_NEED, dayHash, kstDay, kstHour, kstWeek } from '../../../supabase/functions/_shared/openvillage/data.ts';
import { ageOf, eventNow, isWanted, josa, newProfile, newWorld, pendingOf, rateOf, seoriPctFor, type GameState, type World } from '../../../supabase/functions/_shared/openvillage/rules.ts';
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

describe('2단계: 흔적 (하트 · 낙서)', () => {
  it('하트 하나에 그 건물 수입 +2%, 최대 3개, 7일 뒤 사라진다', () => {
    const { a, b, c, d, e } = town(['a', 'b', 'c', 'd', 'e']);
    const { id, t } = shop(b);
    const base = rateOf(b.world, b.world.items[id], t);
    act(a, 'mark', [id, 'heart'], t);
    expect(rateOf(a.world, a.world.items[id], t)).toBeCloseTo(base * 1.02, 6);
    act(c, 'mark', [id, 'heart'], t + HOUR);
    act(d, 'mark', [id, 'heart'], t + HOUR);
    expect(rateOf(a.world, a.world.items[id], t + HOUR)).toBeCloseTo(base * 1.06, 6);
    expect(() => act(e, 'mark', [id, 'heart'], t + HOUR)).toThrow('mark full');
    // 주인에게 소식
    act(b, 'state', [], t + 2 * HOUR);
    expect(b.profile.news.filter((n) => n.text.includes('하트')).length).toBe(3);
    // 7일: 첫 하트만 사라진다 (수입도 계산에서 빠지고, settle 이 지운다)
    const later = t + CONST.heart_ms + MIN;
    expect(rateOf(b.world, b.world.items[id], later)).toBeCloseTo(base * 1.04, 6);
    act(b, 'state', [], later);
    expect(b.world.items[id].marks?.map((m) => m.by)).toEqual(['c', 'd']);
    act(b, 'state', [], later + HOUR);
    expect(b.world.items[id].marks).toBeUndefined();
  });
  it('같은 사람은 건물마다 하나 · 하루 5번 · 내 건물과 같은 기기 계정에는 못 남긴다', () => {
    const { a, b } = town(['a', 'b']);
    const { id, t } = shop(b);
    const mine = act(a, 'build', ['paddy', 9, 9], T0).out.id as string;
    act(a, 'mark', [id, 'doodle'], t);
    expect(() => act(a, 'mark', [id, 'heart'], t)).toThrow('mark done');
    expect(() => act(a, 'mark', [mine, 'heart'], t)).toThrow('yours');
    expect(() => act(b, 'mark', [mine, 'heart'], t, ctx({ sameNet: () => true }))).toThrow('same device');
    expect(() => act(b, 'mark', [mine, 'star'], t)).toThrow('bad input');
    a.profile.markN = CONST.mark_per_day;
    const house = Object.values(a.world.items).find((p) => p.t === 'house')!.id;
    expect(() => act(a, 'mark', [house, 'heart'], t)).toThrow('mark limit');
    // 날이 바뀌면 다시
    act(a, 'mark', [house, 'heart'], t + DAY);
    expect(a.profile.markN).toBe(1);
  });
  it('낙서는 수입을 바꾸지 않고 주인이 지운다 (하트는 남는다)', () => {
    const { a, b, c } = town(['a', 'b', 'c']);
    const { id, t } = shop(b);
    const base = rateOf(b.world, b.world.items[id], t);
    act(a, 'mark', [id, 'doodle'], t);
    act(c, 'mark', [id, 'heart'], t);
    expect(() => act(a, 'wipe', [id], t)).toThrow('not yours');
    act(b, 'wipe', [id], t);
    expect(b.world.items[id].marks).toEqual([{ by: 'c', k: 'heart', t }]);
    expect(rateOf(b.world, b.world.items[id], t)).toBeCloseTo(base * 1.02, 6);
    expect(() => act(b, 'wipe', [id], t)).toThrow('no doodle');
  });
});

describe('2단계: 함께 짓는 축제탑', () => {
  /** 땅을 반 넘게 채운다 (가운데는 비워 둔다) */
  function fill(w: World) {
    for (let x = -15; x < 15; x++) for (let y = 3; y < 15; y++) w.items[`z${x}:${y}`] = { id: `z${x}:${y}`, o: 'z', t: 'tree', x, y, lv: 1, acc: 0, bank: 0, taken: 0, dev: 1, spent: { m: 1, w: 0, s: 0 }, tint: 0 };
    for (let x = -15; x < 15; x++) for (let y = -15; y < -11; y++) w.items[`z${x}:${y}`] = { id: `z${x}:${y}`, o: 'z', t: 'tree', x, y, lv: 1, acc: 0, bank: 0, taken: 0, dev: 1, spent: { m: 1, w: 0, s: 0 }, tint: 0 };
  }
  it('땅이 50% 넘게 차면 가운데에서 가장 가까운 빈 3×3 에서 시작하고, 그 자리에는 아무도 못 짓는다', () => {
    const { a } = town(['a']);
    act(a, 'state', [], T0);
    expect(a.world.coop).toBeUndefined();
    fill(a.world);
    act(a, 'state', [], T0 + MIN);
    expect(a.world.coop).toMatchObject({ x: -1, y: -1, need: { m: CONST.coop_money, w: CONST.coop_wood, s: CONST.coop_stone }, got: { m: 0, w: 0, s: 0 } });
    expect(() => act(a, 'build', ['paddy', 0, 0], T0 + MIN)).toThrow('not empty');
    expect(() => act(a, 'build', ['paddy', 1, 1], T0 + MIN)).toThrow('not empty');
    act(a, 'build', ['paddy', 2, 2], T0 + MIN);
  });
  it('가운데가 차 있으면 그다음 가까운 자리', () => {
    const { a } = town(['a']);
    act(a, 'build', ['paddy', 0, 0], T0);
    fill(a.world);
    act(a, 'state', [], T0 + MIN);
    const c = a.world.coop!;
    expect(Math.max(Math.abs(c.x + 1), Math.abs(c.y + 1))).toBe(2);
    expect(c.y + 2).toBeLessThan(3);
  });
  it('기부: 남은 필요량 · 가진 것까지만. 다 모이면 마을 것인 축제탑이 서고 기부 비율대로 발전도를 받는다', () => {
    const { a, b } = town(['a', 'b']);
    fill(a.world);
    act(a, 'state', [], T0);
    expect(() => act(a, 'donate', ['gold', 5], T0)).toThrow('bad input');
    expect(() => act(a, 'donate', ['wood', 0], T0)).toThrow('bad input');
    // a: 돈 3/4, b: 돈 1/4 + 목재 · 돌 전부 (= 돈으로 3만)
    expect((act(a, 'donate', ['money', 150_000], T0).out.donate as { n: number }).n).toBe(150_000);
    expect((act(b, 'donate', ['money', 999_999], T0).out.donate as { n: number }).n).toBe(50_000);
    expect(() => act(a, 'donate', ['money', 1], T0)).toThrow('coop enough');
    act(b, 'donate', ['wood', 1500], T0);
    b.profile.stone = 500;
    expect((act(b, 'donate', ['stone', 1500], T0).out.donate as { n: number }).n).toBe(500);
    expect(() => act(b, 'donate', ['stone', 1], T0)).toThrow('not enough');
    b.profile.stone = 5000;
    const coop = a.world.coop!;
    const r = act(b, 'donate', ['stone', 5000], T0 + HOUR);
    expect(r.out.donate).toEqual({ n: 1000, done: true });
    expect(b.profile.stone).toBe(4000);
    expect(b.world.coop).toBeUndefined();
    expect(b.world.coopAt).toBe(T0 + HOUR);
    const tower = b.world.items[coop.id];
    expect(tower).toMatchObject({ o: '*', t: 'festival', x: coop.x, y: coop.y, donors: { a: 150_000, b: 80_000 } });
    // 발전도: 60 × 기부 비율 (a 150000 / 230000 → 39, b → 20), 다음 settle 에서 keep 으로
    act(a, 'state', [], T0 + 2 * HOUR);
    act(b, 'state', [], T0 + 2 * HOUR);
    expect(a.profile.keep).toBe(39);
    expect(b.profile.keep).toBe(20);
    expect(a.profile.dev).toBe(39);
    expect(a.profile.news[0].text).toContain('축제탑');
    // 다음 탑은 7일 뒤부터
    act(a, 'state', [], T0 + 6 * DAY);
    expect(a.world.coop).toBeUndefined();
    act(a, 'state', [], T0 + HOUR + CONST.coop_gap_ms);
    expect(a.world.coop).toBeTruthy();
    expect(() => act(a, 'donate', ['money', 1], T0)).not.toThrow();
  });
  it("마을 것('*')은 철거 · 서리 · 알바 · 흔적 · 재건축 대상이 아니고 낡지도 않는다. 사람이 직접 지을 수도 없다", () => {
    const { a } = town(['a']);
    fill(a.world);
    act(a, 'state', [], T0);
    const id = a.world.coop!.id;
    act(a, 'donate', ['money', 200_000], T0);
    act(a, 'donate', ['wood', 1500], T0);
    act(a, 'donate', ['stone', 1500], T0);
    const t = T0 + 30 * DAY;
    act(a, 'state', [], t);
    expect(ageOf(a.world, '*', t)).toBe('ok');
    expect(() => act(a, 'demolish', [id], t)).toThrow('not ruined');
    expect(() => act(a, 'seori', [id], t)).toThrow('nothing');
    expect(() => act(a, 'alba', [id, 50], t)).toThrow('no alba');
    expect(() => act(a, 'mark', [id, 'heart'], t)).toThrow('no mark');
    expect(() => act(a, 'rebuild', [id, 'cafe'], t)).toThrow('not yours');
    expect(() => act(a, 'build', ['festival', 8, 0], t)).toThrow('bad input');
    // 공공 건물처럼 2칸 안 가게 수입 +10%
    const shopId = act(a, 'build', ['market', a.world.items[id].x + 3, a.world.items[id].y], t).out.id as string;
    act(a, 'state', [], t + HOUR);
    expect(rateOf(a.world, a.world.items[shopId], t + HOUR)).toBeCloseTo(40 * 1.1 * 0.5, 6);
  });
});

describe('2단계: 도둑 수배판', () => {
  it('수배된 사람(지난 주 서리왕)의 건물은 2배로 털린다 (최대 100%), 주가 바뀌면 풀린다', () => {
    const { a, b } = town(['a', 'b']);
    const { id, t } = shop(b);
    const have = pendingOf(a.world, a.world.items[id], t);
    a.world.wanted = { uid: 'b', key: kstWeek(t), n: 4 };
    expect(isWanted(a.world, 'b', t)).toBe(true);
    expect(seoriPctFor(a.world, a.world.items[id], t)).toBe(100);
    const r = act(a, 'seori', [id], t).out.seori as { n: number; pct: number };
    expect(r).toMatchObject({ n: have, pct: 100 });
    // 허수아비(35%) 옆이면 70%
    const { c } = town(['c']);
    const s2 = shop(c);
    act(c, 'build', ['scarecrow', 1, 0], T0);
    act(c, 'state', [], s2.t);
    c.world.wanted = { uid: 'c', key: kstWeek(s2.t), n: 1 };
    expect(seoriPctFor(c.world, c.world.items[s2.id], s2.t)).toBe(70);
    // 다음 주에는 수배가 아니다
    expect(isWanted(c.world, 'c', s2.t + 7 * DAY)).toBe(false);
  });
});

describe('3단계: 하루 마을 이벤트', () => {
  /** 12/7 (월) 13:00 KST — 이벤트가 열려 있는 시각 */
  const NOON = T0 + 3 * HOUR;
  it('그날 첫 settle 이 날짜 씨앗으로 정한다: 같은 날 같은 땅이면 같은 종류 · 같은 자리, 날이 바뀌면 새로', () => {
    const { a } = town(['a']);
    const { b } = town(['b']);
    act(a, 'state', [], T0);
    act(b, 'state', [], T0 + 5 * HOUR);
    expect(a.world.event).toEqual(b.world.event);
    const e = a.world.event!;
    expect(e.day).toBe(kstDay(T0));
    const side = 2 * a.world.r;
    const i = dayHash(e.day) % (side * side);
    expect([e.x, e.y]).toEqual([-a.world.r + (i % side), -a.world.r + Math.floor(i / side)]);
    expect(e.k).toBe((dayHash(e.day) >>> 8) % 2 === 0 ? 'gold' : 'merchant');
    // 같은 날에는 그대로 (누가 가져가도 자리는 안 바뀐다)
    act(a, 'state', [], T0 + 6 * HOUR);
    expect(a.world.event).toEqual(e);
    const next = act(a, 'state', [], T0 + DAY);
    expect(next.worldChanged).toBe(true);
    expect(a.world.event!.day).toBe(e.day + 1);
    // 두 종류가 다 나온다
    const kinds = new Set(Array.from({ length: 30 }, (_, d) => ((dayHash(e.day + d) >>> 8) % 2 === 0 ? 'gold' : 'merchant')));
    expect(kinds.size).toBe(2);
  });
  it('빈 칸에만 놓는다: 씨앗 자리가 차 있으면 그다음 빈 칸, 축제탑 자리도 피한다', () => {
    const { a } = town(['a']);
    const day = kstDay(T0);
    const side = 2 * a.world.r;
    const i = dayHash(day) % (side * side);
    const cell = (k: number) => ({ x: -a.world.r + (((i + k) % (side * side)) % side), y: -a.world.r + Math.floor(((i + k) % (side * side)) / side) });
    const put = (k: number) => {
      const { x, y } = cell(k);
      a.world.items[`t${k}`] = { id: `t${k}`, o: 'z', t: 'tree', x, y, lv: 1, acc: 0, bank: 0, taken: 0, dev: 1, spent: { m: 1, w: 0, s: 0 }, tint: 0 };
    };
    put(0);
    put(1);
    const c = cell(2);
    a.world.coop = { id: 'festq', x: c.x, y: c.y, need: { m: 1, w: 1, s: 1 }, got: { m: 0, w: 0, s: 0 }, donors: {}, start: T0 };
    act(a, 'state', [], T0);
    const e = a.world.event!;
    const usedNow = (x: number, y: number) => Object.values(a.world.items).some((p) => p.x === x && p.y === y) || (x >= c.x && x < c.x + 3 && y >= c.y && y < c.y + 3);
    expect(usedNow(e.x, e.y)).toBe(false);
    // 씨앗 자리에서 줄 순서로 처음 만나는 빈 칸
    let k = 0;
    while (usedNow(cell(k).x, cell(k).y)) k++;
    expect([e.x, e.y]).toEqual([cell(k).x, cell(k).y]);
  });
  it('황금 작물: 낮 12시 전에는 못 잡고, 먼저 잡은 한 사람만 내 단계만큼 받는다', () => {
    const { a, b } = town(['a', 'b']);
    act(a, 'state', [], T0);
    act(b, 'state', [], T0);
    a.world.event = { day: kstDay(T0), k: 'gold', x: 5, y: 5 };
    expect(eventNow(a.world, T0)).toBeNull();
    expect(() => act(a, 'grab', [], T0)).toThrow('not yet');
    expect(eventNow(a.world, NOON)?.k).toBe('gold');
    b.profile.stage = 1;
    const money = b.profile.money;
    expect(act(b, 'grab', [], NOON).out.grab).toEqual({ money: GOLD_MONEY[1] });
    expect(b.profile.money).toBe(money + 6000);
    expect(b.world.event!.by).toBe('b');
    expect(() => act(a, 'grab', [], NOON + MIN)).toThrow('event taken');
    expect(() => act(b, 'grab', [], NOON + MIN)).toThrow('event taken');
    expect(() => act(a, 'trade', ['buywood', 1], NOON)).toThrow('no event');
    // 어제 것은 못 잡는다 (다음 날 settle 이 새로 정한다)
    a.world.event = { day: kstDay(T0) - 1, k: 'gold', x: 5, y: 5 };
    expect(GOLD_MONEY).toEqual([2000, 6000, 20000]);
  });
  it('떠돌이 상인: 누구나 하루 한 번 — 목재 ↔ 돌 1:1 로 50개까지, 돈으로 20% 싸게 100개까지', () => {
    const { a, b } = town(['a', 'b']);
    act(a, 'state', [], T0);
    act(b, 'state', [], T0);
    a.world.event = { day: kstDay(T0), k: 'merchant', x: 5, y: 5 };
    expect(() => act(a, 'trade', ['buywood', 10], T0)).toThrow('not yet');
    expect(() => act(a, 'grab', [], NOON)).toThrow('no event');
    expect(() => act(a, 'trade', ['wood2stone', 51], NOON)).toThrow('trade max');
    expect(() => act(a, 'trade', ['buystone', 101], NOON)).toThrow('trade max');
    expect(() => act(a, 'trade', ['sell', 1], NOON)).toThrow('bad input');
    const p0 = { ...a.profile };
    expect(act(a, 'trade', ['wood2stone', 50], NOON).out.trade).toEqual({ kind: 'wood2stone', n: 50, cost: 0 });
    expect([a.profile.wood, a.profile.stone, a.profile.money]).toEqual([p0.wood - 50, p0.stone + 50, p0.money]);
    expect(() => act(a, 'trade', ['buywood', 1], NOON + HOUR)).toThrow('trade done');
    // 다른 사람은 따로 한 번: 돈으로 사기 (1개 8)
    expect(MERCHANT_PRICE).toBe(8);
    const q0 = { ...b.profile };
    expect(act(b, 'trade', ['buystone', 100], NOON).out.trade).toEqual({ kind: 'buystone', n: 100, cost: 800 });
    expect([b.profile.stone, b.profile.money]).toEqual([q0.stone + 100, q0.money - 800]);
    // 모자라면 거절하고 오늘 기회는 남는다
    const { c } = town(['c']);
    act(c, 'state', [], T0);
    c.world.event = { day: kstDay(T0), k: 'merchant', x: 5, y: 5 };
    c.profile.money = 7;
    c.profile.wood = 3;
    expect(() => act(c, 'trade', ['buywood', 1], NOON)).toThrow('not enough');
    expect(() => act(c, 'trade', ['wood2stone', 4], NOON)).toThrow('not enough');
    act(c, 'trade', ['wood2stone', 3], NOON);
    expect(c.profile.wood).toBe(0);
  });
});

describe('다른 게임 트로피 장식', () => {
  const none = { dodgeChamps: 0, dodgeHard: 0, siegeStars: 14, siegeRating: 1099 };
  it('조건을 채운 사람만 놓을 수 있고 (서버가 읽어 준 기록), 한 사람에 하나씩 · 내 건물 2칸 안 · 발전도 소량', () => {
    const { a } = town(['a']);
    act(a, 'build', ['house', 0, 0], T0);
    for (const id of ['dodgecup', 'dodgegold', 'siegeflag', 'siegecrest']) {
      expect(() => act(a, 'deco', [id, 1, 1], T0)).toThrow('need trophy');
      expect(() => act(a, 'deco', [id, 1, 1], T0, ctx({ trophy: none }))).toThrow('need trophy');
    }
    // 피구 리그 우승 1번 → 우승컵만
    const champ = { ...none, dodgeChamps: 1 };
    expect(() => act(a, 'deco', ['dodgegold', 1, 1], T0, ctx({ trophy: champ }))).toThrow('need trophy');
    expect(() => act(a, 'deco', ['dodgecup', 5, 5], T0, ctx({ trophy: champ }))).toThrow('too far');
    act(a, 'deco', ['dodgecup', 1, 1], T0, ctx({ trophy: champ }));
    expect(a.profile.dev).toBe(3);
    expect(() => act(a, 'deco', ['dodgecup', 1, 0], T0, ctx({ trophy: champ }))).toThrow('trophy have');
    // 공성전: 별 15개 → 깃발, 대전 1,100점 → 군기. 어려움 우승 → 황금 우승컵
    const all = { dodgeChamps: 2, dodgeHard: 1, siegeStars: 15, siegeRating: 1100 };
    act(a, 'deco', ['siegeflag', 1, 0], T0, ctx({ trophy: all }));
    act(a, 'deco', ['siegecrest', 0, 1], T0, ctx({ trophy: all }));
    act(a, 'deco', ['dodgegold', 2, 2], T0, ctx({ trophy: all }));
    expect(a.profile.dev).toBe(3 + 3 + 6 + 6);
    expect(TROPHY_NEED.siegeTier.ok({ ...all, siegeRating: 1099 })).toBe(false);
    // 치우면 발전도가 빠지고 다시 놓을 수 있다
    const cup = Object.values(a.world.items).find((p) => p.t === 'dodgecup')!.id;
    act(a, 'demolish', [cup], T0);
    expect(a.profile.dev).toBe(15);
    act(a, 'deco', ['dodgecup', 1, 1], T0, ctx({ trophy: all }));
    // 저장했다 읽어도 같다
    expect(cleanWorld(JSON.parse(JSON.stringify(a.world)))).toEqual(a.world);
  });
  it('해피코인은 쓰지도 받지도 않는다 (게임 안 돈만)', () => {
    const { a } = town(['a']);
    act(a, 'build', ['house', 0, 0], T0);
    const money = a.profile.money;
    const r = act(a, 'deco', ['siegecrest', 1, 1], T0, ctx({ trophy: { dodgeChamps: 0, dodgeHard: 0, siegeStars: 0, siegeRating: 1200 } }));
    expect(r.spend).toBeNull();
    expect(r.coin).toBeNull();
    expect(a.profile.money).toBe(money - 2000);
  });
});

describe('새 동작은 해피코인을 주지 않는다', () => {
  it('catch · mark · donate · grab · trade 의 결과에 coin · spend 가 없다', () => {
    const { a, b } = town(['a', 'b']);
    const { id, t } = shop(b);
    const noon = T0 + 5 * HOUR;
    expect(t).toBe(noon);
    const free = (r: { coin: unknown; spend: unknown }) => expect([r.coin, r.spend]).toEqual([null, null]);
    free(act(a, 'seori', [id], t));
    free(act(b, 'catch', [id], t + SEC));
    free(act(a, 'mark', [id, 'heart'], t));
    a.world.coop = { id: 'festz', x: 9, y: 9, need: { m: 10, w: 1, s: 1 }, got: { m: 0, w: 0, s: 0 }, donors: {}, start: t };
    free(act(a, 'donate', ['money', 5], t));
    a.world.event = { day: kstDay(t), k: 'gold', x: 5, y: 5 };
    free(act(a, 'grab', [], t));
    a.world.event = { day: kstDay(t), k: 'merchant', x: 5, y: 5 };
    free(act(a, 'trade', ['buywood', 5], t));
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
    expect(p.markN).toBe(0);
    expect(p.tradeDay).toBe(-1);
    expect(w.event).toBeUndefined();
    expect(w.coop).toBeUndefined();
    expect(w.items.i1.marks).toBeUndefined();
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
    act(a, 'mark', [id, 'heart'], t + MIN);
    b.world.coop = { id: 'festx', x: 3, y: 3, need: { m: 9, w: 8, s: 7 }, got: { m: 1, w: 2, s: 3 }, donors: { a: 21 }, start: t };
    b.world.coopAt = t - DAY;
    b.world.event = { day: kstDay(t), k: 'gold', x: -3, y: 4, by: 'a' };
    b.profile.tradeDay = kstDay(t);
    b.world.items.fest0 = { id: 'fest0', o: '*', t: 'festival', x: 8, y: 8, lv: 1, acc: t, bank: 0, taken: 0, dev: 0, spent: { m: 0, w: 0, s: 0 }, tint: 0, donors: { a: 5, b: 3 } };
    expect(cleanWorld(JSON.parse(JSON.stringify(b.world)))).toEqual(b.world);
    expect(cleanProfile(JSON.parse(JSON.stringify(b.profile)), t + MIN)).toEqual(b.profile);
  });
});

describe('조사 (받침에 맞게)', () => {
  it('이/가 · 을/를 · 으로/로', () => {
    expect(josa('장터', '이', '가')).toBe('장터가');
    expect(josa('우물', '이', '가')).toBe('우물이');
    expect(josa('논밭', '을', '를')).toBe('논밭을');
    expect(josa('카페', '으로', '로')).toBe('카페로');
    expect(josa('우물', '으로', '로')).toBe('우물로'); // ㄹ 받침
    expect(josa('식당', '으로', '로')).toBe('식당으로');
    expect(josa('시아7', '이', '가')).toBe('시아7이');
    expect(josa('Tom', '이', '가')).toBe('Tom이(가)');
    expect(josa('Tom', '으로', '로')).toBe('Tom(으)로');
  });
});
