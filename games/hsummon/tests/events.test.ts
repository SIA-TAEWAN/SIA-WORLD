import { describe, expect, it } from 'vitest';
import { DAY_MS, dayOf, dowOf, weekOf } from '../../../supabase/functions/_shared/hsummon/data.ts';
import { EV, cleanCfg, cleanReward, couponCode, dayStart, dgMul, isWeekend, openEnd, openOn, pickOff, pullsClaimOn, pullsOn, towerPrize, weekEnd, weekendEdge, type EvCfg } from '../../../supabase/functions/_shared/hsummon/events.ts';
import { Rng } from '../../../supabase/functions/_shared/hsummon/rng.ts';
import { RuleError, cleanState, dgLoot, dgOpenToday, dots, evOpenReady, evOpenSt, evPullsReady, evPullsSt, newState, runAction, type ActionId, type Grant, type HsState } from '../../../supabase/functions/_shared/hsummon/rules.ts';

const T0 = Date.UTC(2026, 11, 24, 3, 0, 0); // 목요일 정오(한국)
const HOUR = 3_600_000;
/** 한국 시각으로 2026-12-<d> <h>:<m> */
const kst = (d: number, h: number, m = 0): number => Date.UTC(2026, 11, d, h - 9, m);
function world(ev?: Partial<EvCfg>, seed = 1) {
  const rng = new Rng(seed);
  let s: HsState = newState(T0);
  let now = T0;
  let cfg: unknown = ev;
  let inbox: Grant[] = [];
  const act = (a: ActionId, ...args: unknown[]) => {
    const copy = JSON.parse(JSON.stringify(s)) as HsState;
    const r = runAction(copy, a, args, { now, rnd: () => rng.next(), sia: 1000, inbox, ev: cfg });
    s = r.state; inbox = [];
    return r;
  };
  return {
    act, get s() { return s; }, set s(v: HsState) { s = v; }, get now() { return now; }, set now(v: number) { now = v; },
    skip: (ms: number) => { now += ms; }, setEv: (v: unknown) => { cfg = v; }, mail: (g: Grant[]) => { inbox = g; },
  };
}
const err = (f: () => unknown): string => { try { f(); } catch (e) { if (e instanceof RuleError) return e.message; throw e; } return ''; };
const started = (ev?: Partial<EvCfg>) => { const w = world(ev); w.act('starter', 'k_fire'); return w; };

describe('이벤트 숫자 · 기간', () => {
  it('보상이 한 주의 무료 수입(미션 다이아 약 240 + 뽑기권)을 넘지 않는다 — 오픈 마지막 날의 전설 선택권만 따로', () => {
    const dia = (r: { dia?: number; tc?: number; tg?: number }): number => (r.dia ?? 0) + ((r.tc ?? 0) + (r.tg ?? 0)) * 30;
    expect(EV.open.rewards.length).toBe(7);
    expect(EV.open.rewards[6]).toEqual({ pick: 1 });
    expect(EV.open.rewards.slice(0, 6).reduce((a, r) => a + dia(r), 0)).toBeLessThanOrEqual(400);
    expect(EV.pulls.steps.map((x) => x.need)).toEqual([30, 60, 100]);
    expect(EV.pulls.steps.reduce((a, x) => a + dia(x.r), 0)).toBeLessThanOrEqual(400);
    expect(dia(EV.back.r)).toBeLessThanOrEqual(400);
    expect(EV.open.days).toBeGreaterThanOrEqual(7);
  });
  it('설정 읽기: 없는 칸은 기본값(꺼짐), 이상한 값은 꺼짐', () => {
    // 운영자 픽업 칸(pick)은 tests/pickup.test.ts 가 따로 본다 — 여기서는 없으면 꺼짐인 것만
    const off = { open: 0, pulls: [0, 0], pick: pickOff() };
    expect(cleanCfg(null)).toEqual(off);
    expect(cleanCfg({ open: T0, pulls: [T0, T0 + DAY_MS] })).toEqual({ open: T0, pulls: [T0, T0 + DAY_MS], pick: pickOff() });
    expect(cleanCfg({ open: -5, pulls: [T0, T0] })).toEqual(off);
    expect(cleanCfg({ open: 'x', pulls: 'y' })).toEqual(off);
    expect(cleanCfg({ open: 1.5, pulls: [T0 + 1, T0] })).toEqual(off);
  });
  it('주의 끝 · 주말의 경계 · 순위 다이아', () => {
    expect(dowOf(dayOf(weekEnd(T0)))).toBe(1);
    expect(weekOf(dayOf(weekEnd(T0)))).toBe(weekOf(dayOf(T0)) + 1);
    expect(weekOf(dayOf(weekEnd(T0) - 1))).toBe(weekOf(dayOf(T0)));
    expect(weekendEdge(T0)).toBe(kst(26, 5)); // 목요일 → 토요일 새벽 5시에 시작
    expect(weekendEdge(kst(26, 12))).toBe(kst(28, 5)); // 토요일 → 월요일 새벽 5시에 끝
    expect(dayStart(dayOf(T0))).toBe(kst(24, 5));
    expect([0, 1, 2, 3, 4, 10, 11].map(towerPrize)).toEqual([0, 100, 70, 50, 20, 20, 0]);
  });
});

describe('1. 주말 2배', () => {
  it('토 · 일(새벽 5시 기준)만 2배', () => {
    expect(isWeekend(dayOf(kst(26, 4, 59)))).toBe(false); // 토요일 04:59 는 아직 금요일
    expect(isWeekend(dayOf(kst(26, 5)))).toBe(true);
    expect(isWeekend(dayOf(kst(27, 23)))).toBe(true);
    expect(isWeekend(dayOf(kst(28, 4, 59)))).toBe(true); // 월요일 04:59 는 아직 일요일
    expect(isWeekend(dayOf(kst(28, 5)))).toBe(false);
    expect(dgMul(dayOf(kst(25, 12)))).toBe(1);
    expect(dgMul(dayOf(kst(26, 12)))).toBe(EV.weekend.mul);
  });
  it('골드 · 경험치 던전 보상이 두 배, 주말에는 세 던전이 모두 열린다', () => {
    const rnd = () => 0;
    const fri = dayOf(kst(25, 12)), sat = dayOf(kst(26, 12)), sun = dayOf(kst(27, 12));
    expect(dgLoot(0, 3, sat, rnd).gold).toBe(dgLoot(0, 3, fri, rnd).gold! * 2);
    expect(dgLoot(1, 3, sun, rnd).exp).toBe(dgLoot(1, 3, fri, rnd).exp! * 2);
    expect(dgOpenToday(0, fri)).toBe(false);
    for (const d of [sat, sun]) for (const k of [0, 1, 2]) expect(dgOpenToday(k, d)).toBe(true);
    expect(dgOpenToday(0, dayOf(kst(28, 12)))).toBe(true); // 월요일은 원래 골드 던전
    expect(dgOpenToday(1, dayOf(kst(28, 12)))).toBe(false);
  });
  it('소탕 결과에 2배 표시가 온다 (주말에만)', () => {
    const w = started();
    w.s = { ...w.s, stars: w.s.stars.map((x, i) => (i < 10 ? 3 : x)), dg: { best: [2, 2, 2], used: [0, 0, 0] } };
    w.now = kst(28, 12); // 월요일: 골드 던전
    const a = w.act('dgSweep', 0, 1);
    expect(a.out.x2).toBeUndefined();
    w.now = kst(2, 12) + 31 * DAY_MS; // 1월 2일 토요일
    expect(dowOf(dayOf(w.now))).toBe(6);
    const b = w.act('dgSweep', 0, 1);
    expect(b.out.x2).toBe(true);
    expect((b.out.reward as { gold: number }).gold).toBe((a.out.reward as { gold: number }).gold * 2);
  });
});

describe('2. 오픈 기념 7일 출석', () => {
  const start = kst(25, 12); // 금요일 정오에 시작
  it('시작 전 · 꺼짐 · 끝난 뒤에는 보이지 않고 받을 수 없다', () => {
    const w = started({ open: start });
    expect(openOn(w.s.evc, w.now)).toBe(false);
    expect(err(() => w.act('evOpen'))).toBe('ended');
    expect(dots(w.s, w.now).event).toBe(false);
    w.now = start - 1;
    expect(err(() => w.act('evOpen'))).toBe('ended');
    w.now = start;
    expect(w.act('evOpen').out.n).toBe(1);
    // 끝: 시작한 날부터 14번째 날이 끝나는 새벽 5시
    expect(openEnd(w.s.evc)).toBe(kst(25, 5) + EV.open.days * DAY_MS);
    w.now = openEnd(w.s.evc) - 1;
    expect(w.act('evOpen').out.n).toBe(2);
    w.now = openEnd(w.s.evc);
    expect(err(() => w.act('evOpen'))).toBe('ended');
    expect(dots(w.s, w.now).event).toBe(false);
    const off = started({ open: 0 });
    expect(err(() => off.act('evOpen'))).toBe('ended');
    expect(err(() => started().act('evOpen'))).toBe('ended'); // 설정이 없으면 기본값(꺼짐)
  });
  it('하루 한 번, 일곱 번: 마지막 날은 전설 보스 선택권', () => {
    const w = started({ open: start });
    w.now = start + HOUR;
    expect(evOpenReady(w.s, w.now)).toBe(true);
    expect(dots(w.s, w.now).event).toBe(true);
    const dia0 = w.s.dia;
    expect(w.act('evOpen').out.reward).toEqual(EV.open.rewards[0]);
    expect(w.s.dia).toBe(dia0 + 30);
    expect(err(() => w.act('evOpen'))).toBe('already');
    expect(dots(w.s, w.now).event).toBe(false);
    w.now = kst(26, 4, 59); // 아직 같은 날
    expect(err(() => w.act('evOpen'))).toBe('already');
    w.now = kst(26, 5); // 새 날
    expect(w.act('evOpen').out.n).toBe(2);
    w.skip(3 * DAY_MS); // 며칠 건너뛰어도 받은 횟수대로 이어진다
    for (let n = 3; n <= 7; n++) { expect(w.act('evOpen').out.n).toBe(n); w.skip(DAY_MS); }
    expect(w.s.pickC).toBe(1);
    expect(evOpenSt(w.s).n).toBe(7);
    expect(openOn(w.s.evc, w.now)).toBe(true);
    expect(err(() => w.act('evOpen'))).toBe('already');
    expect(evOpenReady(w.s, w.now)).toBe(false);
    // 받은 선택권으로 전설 보스를 고른다 (이미 있던 선택권과 같은 것)
    w.act('pick', 'c', 'b_dragon');
    expect(w.s.chars.some((c) => c.c === 'b_dragon')).toBe(true);
  });
  it('기사를 고르기 전에는 못 받는다 · 같은 요청을 다시 보내도 한 번만', () => {
    const w = world({ open: start });
    w.now = start + HOUR;
    expect(err(() => w.act('evOpen'))).toBe('need starter');
    w.act('starter', 'k_fire');
    const before = JSON.parse(JSON.stringify(w.s)) as HsState;
    w.act('evOpen');
    // 저장된 상태에서 다시 (재시도): 이미 받았다
    expect(err(() => w.act('evOpen'))).toBe('already');
    // 옛 상태로 두 번 처리하려 해도 (서버는 version 으로 막는다) 결과는 같은 한 번치
    const again = runAction(before, 'evOpen', [], { now: w.now, rnd: () => 0, ev: { open: start } });
    expect(again.state.ev.open).toEqual(w.s.ev.open);
  });
  it('이벤트를 껐다 켜도 진행은 그대로, 시작 시각이 바뀌면 새 이벤트', () => {
    const w = started({ open: start });
    w.now = start + HOUR;
    w.act('evOpen');
    w.setEv({ open: 0 });
    expect(err(() => w.act('evOpen'))).toBe('ended');
    w.setEv({ open: start });
    w.skip(DAY_MS);
    expect(w.act('evOpen').out.n).toBe(2);
    w.setEv({ open: start + DAY_MS });
    w.skip(DAY_MS);
    expect(w.act('evOpen').out.n).toBe(1);
  });
});

describe('3. 누적 뽑기 보상', () => {
  const from = T0 + HOUR, to = from + 7 * DAY_MS;
  const rich = () => { const w = started({ pulls: [from, to] }); w.s = { ...w.s, dia: 100000, tc: 100, stars: w.s.stars.map((x, i) => (i < 5 ? 3 : x)) }; return w; };
  const sell = (w: ReturnType<typeof world>) => { w.s = { ...w.s, chars: w.s.chars.slice(0, 1), gears: [] }; };
  it('기간 안의 뽑기만 센다 (캐릭터 + 장비 · 다이아 + 뽑기권, 무료 10번은 아니다)', () => {
    const w = rich();
    w.act('free10');
    w.act('pull', 'c', 10, false); // 시작 전
    expect(evPullsSt(w.s).n).toBe(0);
    w.now = from;
    w.act('pull', 'c', 10, false);
    w.act('pull', 'c', 1, true);
    w.act('pull', 'g', 10, false);
    expect(evPullsSt(w.s).n).toBe(21);
    w.now = to; // 끝난 뒤
    w.act('pull', 'c', 10, false);
    expect(evPullsSt(w.s).n).toBe(21);
    expect(pullsOn(w.s.evc, w.now)).toBe(false);
  });
  it('30 · 60 · 100번에 한 번씩 받는다', () => {
    const w = rich();
    w.now = from;
    expect(err(() => w.act('evPulls', 0))).toBe('not ready');
    for (let i = 0; i < 3; i++) { w.act('pull', 'c', 10, false); sell(w); }
    expect(evPullsReady(w.s, w.now)).toBe(true);
    expect(dots(w.s, w.now).event).toBe(true);
    const tc0 = w.s.tc;
    expect(w.act('evPulls', 0).out.reward).toEqual(EV.pulls.steps[0].r);
    expect(w.s.tc).toBe(tc0 + 3);
    expect(err(() => w.act('evPulls', 0))).toBe('already');
    expect(err(() => w.act('evPulls', 1))).toBe('not ready');
    expect(err(() => w.act('evPulls', 3))).toBe('bad args');
    expect(err(() => w.act('evPulls', -1))).toBe('bad args');
    expect(dots(w.s, w.now).event).toBe(false);
    for (let i = 0; i < 7; i++) { w.act('pull', 'c', 10, false); sell(w); }
    expect(evPullsSt(w.s).n).toBe(100);
    w.act('evPulls', 2);
    expect(w.s.hsel).toBe(1);
    w.act('evPulls', 1);
    expect(evPullsSt(w.s).got.slice().sort()).toEqual([0, 1, 2]);
    expect(err(() => w.act('evPulls', 2))).toBe('already');
  });
  it('끝난 뒤 며칠은 받기만 되고, 그 뒤에는 끝', () => {
    const w = rich();
    w.now = from;
    for (let i = 0; i < 3; i++) { w.act('pull', 'c', 10, false); sell(w); }
    w.now = to + EV.pulls.graceDays * DAY_MS - 1;
    expect(pullsClaimOn(w.s.evc, w.now)).toBe(true);
    w.act('evPulls', 0);
    const v = rich();
    v.now = from;
    for (let i = 0; i < 3; i++) { v.act('pull', 'c', 10, false); sell(v); }
    v.now = to + EV.pulls.graceDays * DAY_MS;
    expect(err(() => v.act('evPulls', 0))).toBe('ended');
    expect(dots(v.s, v.now).event).toBe(false);
    v.setEv({ pulls: [0, 0] });
    v.now = from + HOUR;
    expect(err(() => v.act('evPulls', 0))).toBe('ended');
  });
  it('기간이 새로 잡히면 처음부터', () => {
    const w = rich();
    w.now = from;
    for (let i = 0; i < 3; i++) { w.act('pull', 'c', 10, false); sell(w); }
    w.act('evPulls', 0);
    w.setEv({ pulls: [to + DAY_MS, to + 8 * DAY_MS] });
    w.now = to + DAY_MS;
    w.act('ping');
    expect(evPullsSt(w.s)).toEqual({ id: to + DAY_MS, n: 0, got: [] });
    w.act('pull', 'c', 1, false);
    expect(evPullsSt(w.s).n).toBe(1);
  });
});

describe('5. 쿠폰 · 서버 우편', () => {
  it('쿠폰 글자: 대문자 · 숫자 · - 4 ~ 24자', () => {
    expect(couponCode(' happy-2027 ')).toBe('HAPPY-2027');
    expect(couponCode('abc')).toBe('');
    expect(couponCode('A'.repeat(25))).toBe('');
    expect(couponCode("A' OR 1=1")).toBe('');
    expect(couponCode(123)).toBe('');
  });
  it('보상은 아는 칸만 · 양의 정수만 · 상한까지', () => {
    expect(cleanReward({ dia: 100, tc: 3 })).toEqual({ dia: 100, tc: 3 });
    expect(cleanReward({ dia: 999999, gold: 1e12, pick: 5, hsel: 9 })).toEqual({ dia: EV.coupon.cap.dia, gold: EV.coupon.cap.gold, pick: 1, hsel: 1 });
    expect(cleanReward({ dia: -5, tc: 0, exp: 'x', chars: ['b_sky'], gear: ['w_l1'], sia: 100 })).toEqual({});
    expect(cleanReward({ dia: 10.9 })).toEqual({ dia: 10 });
    expect(cleanReward(null)).toEqual({});
  });
  it('서버 우편의 reward 를 게임 우편에 넣고, 빈 것은 넣지 않는다 · 쿠폰 동작은 규칙에서는 아무것도 주지 않는다', () => {
    const w = started();
    const before = JSON.stringify({ ...w.s, at: 0 });
    w.act('coupon', 'ANY-CODE');
    expect(JSON.stringify({ ...w.s, at: 0 })).toBe(before);
    w.mail([{ id: 11, title: '테스트 쿠폰', reward: { dia: 50, tc: 2, pick: 1, sia: 999 } }, { id: 12, title: '빈 것', reward: { sia: 5 } }, { id: 13, title: '순위', dia: 70 }, { id: 14, title: 'x' }]);
    const r = w.act('coupon', 'ANY-CODE');
    // 줄 것이 없는 줄 (12 · 14) 은 우편에 넣지 않되 받은 것으로 친다 — 받을 줄 자리를 계속 차지하지 않게
    expect(r.took).toEqual([11, 12, 13, 14]);
    expect(w.s.mail.map((m) => m.r)).toEqual([{ dia: 50, tc: 2, pick: 1 }, { dia: 70 }]);
    const dia0 = w.s.dia;
    w.act('mailAll');
    expect(w.s.dia).toBe(dia0 + 120);
    expect(w.s.tc).toBe(2);
    expect(w.s.pickC).toBe(1);
  });
});

describe('6. 복귀 보상', () => {
  it('7일 넘게 쉬다 오면 우편 한 통, 한 번만', () => {
    const w = started();
    w.skip(6 * DAY_MS);
    w.act('ping');
    expect(w.s.mail.length).toBe(0);
    w.skip(6 * DAY_MS); // 6일씩은 아니다
    w.act('ping');
    expect(w.s.mail.length).toBe(0);
    w.skip(7 * DAY_MS);
    w.act('ping');
    expect(w.s.mail.map((m) => m.r)).toEqual([EV.back.r]);
    w.act('ping'); w.act('ping');
    expect(w.s.mail.length).toBe(1);
    const dia0 = w.s.dia;
    w.act('mailAll');
    expect(w.s.dia).toBe(dia0 + EV.back.r.dia!);
  });
  it('날짜의 경계: 새벽 5시 기준 7일', () => {
    const w = started();
    w.now = kst(24, 23); w.act('ping'); // 목요일 밤에 마지막으로 함
    w.now = kst(31, 4, 59); w.act('ping'); // 6일 뒤의 날 (아직 수요일)
    expect(w.s.mail.length).toBe(0);
    const v = started();
    v.now = kst(24, 23); v.act('ping');
    v.now = kst(31, 5); v.act('ping');
    expect(v.s.mail.length).toBe(1);
  });
  it('받은 뒤 30일 안에는 또 쉬다 와도 없다 · 그 뒤에는 다시', () => {
    const w = started();
    w.skip(8 * DAY_MS); w.act('ping');
    w.act('mailAll');
    w.skip(8 * DAY_MS); w.act('ping');
    w.skip(8 * DAY_MS); w.act('ping');
    expect(w.s.mail.length).toBe(0);
    w.skip(EV.back.coolDays * DAY_MS); w.act('ping');
    expect(w.s.mail.length).toBe(1);
  });
  it('기사를 고르기 전의 계정 · 시각이 거꾸로 가는 경우에는 없다', () => {
    const w = world();
    w.skip(30 * DAY_MS);
    w.act('ping');
    expect(w.s.mail.length).toBe(0);
    const v = started();
    v.skip(-30 * DAY_MS);
    v.act('ping');
    expect(v.s.mail.length).toBe(0);
    expect(v.s.at).toBe(T0);
  });
});

describe('옛 저장', () => {
  it('이벤트 칸이 없는 저장 · 이상한 값도 읽는다', () => {
    const old = JSON.parse(JSON.stringify(newState(T0))) as Record<string, unknown>;
    delete old.ev; delete old.evc;
    const s = cleanState(old, T0);
    expect(s.ev).toEqual({ open: { id: 0, n: 0, day: 0 }, pulls: { id: 0, n: 0, got: [] }, back: 0 });
    expect(s.evc).toEqual({ open: 0, pulls: [0, 0], pick: pickOff() });
    const bad = cleanState({ ...old, ev: { open: 'x', pulls: { n: -3, got: 'no' }, back: null }, evc: 7 }, T0);
    expect(bad.ev).toEqual({ open: { id: 0, n: 0, day: 0 }, pulls: { id: 0, n: 0, got: [] }, back: 0 });
    expect(bad.evc).toEqual({ open: 0, pulls: [0, 0], pick: pickOff() });
    expect(() => runAction(bad, 'ping', [], { now: T0, rnd: () => 0 })).not.toThrow();
    expect(dots(bad, T0).event).toBe(false);
  });
});
