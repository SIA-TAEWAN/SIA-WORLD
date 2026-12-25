/**
 * 픽업 (주간 로테이션 · 운영자가 여는 기간 한정 픽업) 의 규칙 — supabase/functions/_shared/hsummon/events.ts (EV.pick · cleanCfg · featured)
 * 와 rules.ts (rollChar · charRate · pull) — 그리고 운영자 화면(shared/hsummon-admin.js)에 옮겨 적은 명단 · 숫자가 규칙과 같은지.
 */
import { describe, expect, it } from 'vitest';
import { BOSSES, CHAR, CHARS, DAY_MS, ELEMS, K, KNIGHTS, MOBS, dayOf, pickupOf, weekOf } from '../../../supabase/functions/_shared/hsummon/data.ts';
import { EV, PICKABLE, cleanCfg, evDefault, featured, pickKey, pickOff, pickOn, pickable, weekEnd, type EvCfg, type Featured } from '../../../supabase/functions/_shared/hsummon/events.ts';
import { Rng } from '../../../supabase/functions/_shared/hsummon/rng.ts';
import { RuleError, charRate, cleanState, newState, rollChar, runAction, type ActionId, type HsState, type Pull } from '../../../supabase/functions/_shared/hsummon/rules.ts';
import { HS_ADMIN, HS_PICKUP, checkPickup, cleanEvents, errorText, kstInput, pickupName, pickupState, rotationOf, shareText } from '../../../shared/hsummon-admin.js';

const T0 = Date.UTC(2026, 11, 24, 3, 0, 0); // 목요일 정오(한국)
const HOUR = 3_600_000;
/** 이 파일의 운영자 픽업: 어제부터 엿새 뒤까지 */
const FROM = T0 - DAY_MS, TO = T0 + 6 * DAY_MS;
/** 그 주의 주간 픽업과 다른 보스를 운영자 픽업으로 쓴다 (둘을 가를 수 있게) */
const ROT = pickupOf(weekOf(dayOf(T0)));
const OP = ROT === 'b_dragon' ? 'b_sky' : 'b_dragon';
const pickOf = (c: string = OP, from = FROM, to = TO) => ({ pick: { c, from, to } });
const cfgOf = (c: string = OP, from = FROM, to = TO): EvCfg => cleanCfg(pickOf(c, from, to));
const err = (f: () => unknown): string => { try { f(); } catch (e) { if (e instanceof RuleError) return e.message; throw e; } return ''; };

function world(ev?: unknown, seed = 1) {
  const rng = new Rng(seed);
  let s: HsState = newState(T0);
  let now = T0;
  let cfg: unknown = ev;
  let calls = 0;
  const act = (a: ActionId, ...args: unknown[]) => {
    const copy = JSON.parse(JSON.stringify(s)) as HsState;
    const r = runAction(copy, a, args, { now, rnd: () => { calls++; return rng.next(); }, sia: 1000, ev: cfg });
    s = r.state;
    return r;
  };
  return {
    act, get s() { return s; }, set s(v: HsState) { s = v; }, get now() { return now; }, set now(v: number) { now = v; },
    setEv: (v: unknown) => { cfg = v; }, get calls() { return calls; },
    /** 화면이 지금 보여 줄 픽업의 표시 */
    key: (): string => pickKey(featured(s.evc, now)),
  };
}
const started = (ev?: unknown, seed = 1) => { const w = world(ev, seed); w.act('starter', 'k_fire'); w.s = { ...w.s, dia: 100_000 }; return w; };

/** 픽업으로 읽히면 안 되는 값들 (서버 설정에 잘못 적힌 값 · 일부러 꾸민 값) */
const BAD: unknown[] = [
  null, undefined, 0, 1, 'b_dragon', true, [], ['b_dragon', FROM, TO], {},
  { c: 'b_dragon' }, { c: 'b_dragon', from: FROM }, { c: 'b_dragon', to: TO },
  { c: 'b_nobody', from: FROM, to: TO }, { c: KNIGHTS[0], from: FROM, to: TO }, { c: MOBS[0], from: FROM, to: TO },
  { c: 'constructor', from: FROM, to: TO }, { c: '__proto__', from: FROM, to: TO }, { c: 'toString', from: FROM, to: TO }, { c: 'hasOwnProperty', from: FROM, to: TO },
  { c: '', from: FROM, to: TO }, { c: 'B_DRAGON', from: FROM, to: TO }, { c: 'b_dragon ', from: FROM, to: TO }, { c: '<img src=x onerror=alert(1)>', from: FROM, to: TO },
  { c: 5, from: FROM, to: TO }, { c: ['b_dragon'], from: FROM, to: TO }, { c: { toString: () => 'b_dragon' }, from: FROM, to: TO }, { c: null, from: FROM, to: TO },
  { c: 'b_dragon', from: TO, to: FROM }, { c: 'b_dragon', from: FROM, to: FROM }, { c: 'b_dragon', from: 0, to: TO }, { c: 'b_dragon', from: -5, to: TO },
  { c: 'b_dragon', from: FROM + 0.5, to: TO }, { c: 'b_dragon', from: FROM, to: TO + 0.5 }, { c: 'b_dragon', from: String(FROM), to: String(TO) },
  { c: 'b_dragon', from: FROM, to: Infinity }, { c: 'b_dragon', from: NaN, to: TO }, { c: 'b_dragon', from: FROM, to: 2 ** 60 }, { c: 'b_dragon', from: FROM, to: null },
];

describe('픽업 숫자 (EV.pick) 와 올릴 수 있는 캐릭터', () => {
  it('주간 픽업의 몫은 예전 그대로 절반, 운영자 픽업은 그보다 크고 다른 보스에게도 몫이 남는다', () => {
    expect([...EV.pick.rot]).toEqual([1, 2]);
    const [n, d] = EV.pick.op;
    expect(n / d).toBeGreaterThan(EV.pick.rot[0] / EV.pick.rot[1]);
    expect(n).toBeLessThan(d);
    expect(n).toBeGreaterThan(0);
    // 분모는 2의 거듭제곱: 32비트 난수를 나눈 나머지가 한쪽으로 쏠리지 않는다
    for (const den of [EV.pick.rot[1], EV.pick.op[1]]) expect(Number.isInteger(Math.log2(den))).toBe(true);
    expect(EV.pick.maxDays).toBe(60);
    expect(EV.pick.days).toBeGreaterThan(0);
    expect(EV.pick.days).toBeLessThanOrEqual(EV.pick.maxDays);
  });
  it('올릴 수 있는 것은 전설 보스뿐 (기사 · 몬스터 · 모르는 글자는 안 된다)', () => {
    expect([...PICKABLE]).toEqual(BOSSES);
    // 보스가 늘어도 그대로 따라간다 (수를 박아 두지 않는다). 다른 보스에게 몫을 나누려면 둘은 있어야 한다
    expect(PICKABLE.length).toBeGreaterThan(1);
    for (const c of PICKABLE) expect(CHAR[c].grade, c).toBe(2);
    for (const c of CHARS) expect(pickable(c.id), c.id).toBe(c.kind === 'boss');
    for (const x of ['', 'constructor', '__proto__', 'toString', 'B_DRAGON', ' b_dragon', 'b_dragon ', 0, null, undefined, {}, [], ['b_dragon'], true]) expect(pickable(x)).toBe(false);
  });
});

describe('설정 읽기 (cleanCfg)', () => {
  it('바른 픽업은 그대로 읽고, 다른 칸(오픈 출석 · 누적 뽑기)과 서로 건드리지 않는다', () => {
    for (const c of BOSSES) expect(cleanCfg(pickOf(c)).pick).toEqual({ c, from: FROM, to: TO });
    expect(cleanCfg({ open: T0, pulls: [T0, T0 + DAY_MS], ...pickOf() })).toEqual({ open: T0, pulls: [T0, T0 + DAY_MS], pick: { c: OP, from: FROM, to: TO } });
    // 칸이 없으면 꺼짐 (픽업을 모르던 때의 설정 · 저장)
    expect(cleanCfg({ open: T0, pulls: [T0, T0 + DAY_MS] }).pick).toEqual(pickOff());
    expect(cleanCfg(null).pick).toEqual(pickOff());
    expect(cleanCfg([]).pick).toEqual(pickOff());
    expect(cleanCfg('pick').pick).toEqual(pickOff());
    expect(evDefault().pick).toEqual(pickOff());
    // 모르는 칸이 더 있어도 버린다
    expect(cleanCfg({ ...pickOf(), pick2: 1, x: 'y' })).toEqual({ open: 0, pulls: [0, 0], pick: { c: OP, from: FROM, to: TO } });
    expect(Object.keys(cleanCfg({ pick: { c: OP, from: FROM, to: TO, more: 1, num: 9, den: 1 } }).pick).sort()).toEqual(['c', 'from', 'to']);
  });
  it('모르는 캐릭터 · 올릴 수 없는 캐릭터 · 이상한 기간은 버린다 (꺼짐 = 주간 픽업 그대로)', () => {
    for (const pick of BAD) {
      const c = cleanCfg({ open: T0, pulls: [T0, T0 + DAY_MS], pick });
      expect(c.pick, JSON.stringify(pick) ?? String(pick)).toEqual(pickOff());
      expect(c.open).toBe(T0);
      expect(c.pulls).toEqual([T0, T0 + DAY_MS]);
      expect(pickOn(c, T0)).toBe(false);
      expect(featured(c, T0)).toEqual(featured(evDefault(), T0));
    }
  });
  it('꾸민 JSON (__proto__ · 깊은 값) 으로도 다른 객체가 물들지 않는다', () => {
    const raw = JSON.parse('{"pick": {"c": "b_dragon", "from": 5, "to": 9, "__proto__": {"hacked": 1}}, "__proto__": {"hacked": 2}}');
    expect(cleanCfg(raw).pick).toEqual({ c: 'b_dragon', from: 5, to: 9 });
    expect(({} as Record<string, unknown>).hacked).toBeUndefined();
    expect((pickOff() as unknown as Record<string, unknown>).hacked).toBeUndefined();
  });
  it('기간의 길이는 여기서 자르지 않는다 (최대 60일은 관리자 함수 · 운영자 화면이 막는다 — SQL 편집기로 넣은 긴 기간도 적힌 대로 돈다)', () => {
    const long = cleanCfg(pickOf(OP, T0, T0 + 400 * DAY_MS));
    expect(long.pick).toEqual({ c: OP, from: T0, to: T0 + 400 * DAY_MS });
    expect(featured(long, T0 + 399 * DAY_MS).op).toBe(true);
  });
  it('저장된 상태: 픽업 칸이 없는 옛 저장은 꺼짐, 있는 저장은 그대로, 이상한 값은 꺼짐', () => {
    const old = JSON.parse(JSON.stringify(newState(T0))) as Record<string, unknown>;
    old.evc = { open: 0, pulls: [0, 0] };
    expect(cleanState(old, T0).evc.pick).toEqual(pickOff());
    old.evc = { open: 0, pulls: [0, 0], ...pickOf() };
    const s = cleanState(old, T0);
    expect(s.evc.pick).toEqual({ c: OP, from: FROM, to: TO });
    expect(cleanState(JSON.parse(JSON.stringify(s)), T0).evc).toEqual(s.evc);
    for (const pick of BAD) { old.evc = { open: 0, pulls: [0, 0], pick }; expect(cleanState(old, T0).evc.pick).toEqual(pickOff()); }
  });
});

describe('지금의 픽업 (featured)', () => {
  it('기간의 경계: 시작 ≤ 지금 < 끝 에만 운영자 픽업이고, 그때의 몫은 EV.pick.op', () => {
    const c = cfgOf();
    expect(pickOn(c, FROM - 1)).toBe(false);
    expect(pickOn(c, FROM)).toBe(true);
    expect(pickOn(c, TO - 1)).toBe(true);
    expect(pickOn(c, TO)).toBe(false);
    for (const t of [FROM, FROM + 1, T0, TO - 1]) expect(featured(c, t)).toEqual({ c: OP, op: true, num: EV.pick.op[0], den: EV.pick.op[1], until: TO });
    for (const t of [FROM - 1, TO, TO + 1]) {
      const f = featured(c, t);
      expect([f.c, f.op, f.num, f.den]).toEqual([pickupOf(weekOf(dayOf(t))), false, EV.pick.rot[0], EV.pick.rot[1]]);
    }
  });
  it('기간 밖에서는 주간 로테이션이 예전과 똑같다 (설정이 없을 때와 같은 보스 · 같은 몫)', () => {
    const c = cfgOf();
    for (let t = T0 - 80 * DAY_MS; t < T0 + 80 * DAY_MS; t += 5 * HOUR) {
      const f = featured(c, t), base = featured(evDefault(), t);
      expect(base).toEqual({ c: pickupOf(weekOf(dayOf(t))), op: false, num: 1, den: 2, until: weekEnd(t) });
      if (t >= FROM && t < TO) expect(f.op).toBe(true);
      else expect([f.c, f.op, f.num, f.den]).toEqual([base.c, false, 1, 2]);
    }
  });
  it('운영자 픽업은 주가 바뀌어도 기간 내내 그 보스다', () => {
    const c = cfgOf(OP, T0, T0 + 30 * DAY_MS);
    const seen = new Set<string>();
    for (let t = T0; t < T0 + 30 * DAY_MS; t += 7 * HOUR) { expect(featured(c, t).c).toBe(OP); seen.add(pickupOf(weekOf(dayOf(t)))); }
    expect(seen.size).toBeGreaterThanOrEqual(4); // 그 사이 주간 픽업은 네 번 넘게 바뀌었을 것
  });
  it('바뀌는 시각 (until): 운영자 픽업은 끝, 주간 픽업은 주의 끝 또는 그 전에 예약된 운영자 픽업의 시작', () => {
    expect(featured(cfgOf(), T0).until).toBe(TO);
    expect(featured(evDefault(), T0).until).toBe(weekEnd(T0));
    const soon = T0 + 2 * HOUR;
    expect(soon).toBeLessThan(weekEnd(T0));
    expect(featured(cfgOf(OP, soon, soon + DAY_MS), T0).until).toBe(soon);
    const later = weekEnd(T0) + DAY_MS;
    expect(featured(cfgOf(OP, later, later + DAY_MS), T0).until).toBe(weekEnd(T0));
    // 끝난 픽업은 상관없다
    expect(featured(cfgOf(OP, T0 - 9 * DAY_MS, T0 - 2 * DAY_MS), T0).until).toBe(weekEnd(T0));
    for (const f of [featured(cfgOf(), T0), featured(evDefault(), T0)]) expect(f.until).toBeGreaterThan(T0);
  });
  it('표시 (pickKey): 보스 · 운영자 픽업인지 · 몫이 다르면 다르다', () => {
    expect(pickKey(featured(evDefault(), T0))).toBe(`wk:${ROT}:1/2`);
    expect(pickKey(featured(cfgOf(), T0))).toBe(`op:${OP}:${EV.pick.op[0]}/${EV.pick.op[1]}`);
    // 운영자가 그 주의 주간 픽업과 같은 보스를 골라도 표시는 다르다 (몫이 다르므로)
    expect(pickKey(featured(cfgOf(ROT), T0))).not.toBe(pickKey(featured(evDefault(), T0)));
    // 서버가 받는 오류 글 꼴에 맞게 짧고, 표시는 영어 소문자 · 숫자 · : / _ 뿐
    for (const b of BOSSES) expect(pickKey(featured(cfgOf(b), T0))).toMatch(/^op:[a-z0-9_]+:\d+\/\d+$/);
  });
});

/** 예전(픽업 설정이 없던 때)의 뽑기 코드를 그대로 옮긴 것 — 기간 밖의 결과가 한 번도 달라지지 않는지 견준다 */
function oldRoll(rnd: () => number, week: number, hero: boolean): string {
  const r = hero ? rnd() % (K.rateBoss + K.rateKnight) : rnd() % 10000;
  if (r < K.rateBoss) {
    const up = pickupOf(week);
    if (rnd() % 2 === 0) return up;
    const rest = BOSSES.filter((b) => b !== up);
    return rest[rnd() % rest.length];
  }
  if (r < K.rateBoss + K.rateKnight) return KNIGHTS[rnd() % KNIGHTS.length];
  const e = ELEMS[rnd() % ELEMS.length];
  const list = MOBS.filter((m) => CHAR[m].elem === e);
  return list[rnd() % list.length];
}
const gcd = (a: number, b: number): number => (b ? gcd(b, a % b) : a);
const lcm = (...xs: number[]): number => xs.reduce((a, b) => (a * b) / gcd(a, b), 1);
/**
 * rollChar 의 경우의 수. 난수 셋의 나머지가 고르다고 본다: 첫째는 0 ~ 9999 (10번째 확정 칸은 0 ~ 1999),
 * 둘째 · 셋째는 갈래마다 쓰는 나눗수들 (몫의 분모 · 기사 수 · 속성 수 / 다른 보스 수 · 속성마다의 몬스터 수) 의 공배수만큼.
 */
function space(f: Featured, hero: boolean) {
  const n1 = hero ? K.rateBoss + K.rateKnight : 10000;
  const n2 = lcm(f.den, KNIGHTS.length, ELEMS.length);
  const n3 = lcm(BOSSES.length - 1, ...ELEMS.map((e) => MOBS.filter((m) => CHAR[m].elem === e).length));
  let a = 0, b = 0, c = 0, i = 0;
  const rnd = (): number => { const k = i++; return k === 0 ? a : k === 1 ? b : c; };
  const roll = (x: number, y: number, z: number): string => { a = x; b = y; c = z; i = 0; return rollChar(rnd, f, hero); };
  return { n1, n2, n3, roll };
}
const rates = (count: Map<string, number>, all: number): Map<string, number> => new Map([...count].map(([k, v]) => [k, (v * 100) / all]));
/** 모든 경우를 하나하나 센 확률(%) — 느리다 (보스 10 · 기사 10 · 몬스터 21종일 때 한 번에 360만 가지). 아래 exact 가 같은 값을 내는지 한 번 견주는 데만 쓴다 */
function brute(f: Featured, hero: boolean): Map<string, number> {
  const { n1, n2, n3, roll } = space(f, hero);
  const count = new Map<string, number>();
  for (let a = 0; a < n1; a++) for (let b = 0; b < n2; b++) for (let c = 0; c < n3; c++) { const id = roll(a, b, c); count.set(id, (count.get(id) ?? 0) + 1); }
  return rates(count, n1 * n2 * n3);
}
/**
 * 같은 값을 빠르게: 첫 난수는 세 갈래(전설 · 영웅 · 일반) 가운데 어디인지만 정한다. 그것을 확인하고 —
 * 첫 난수의 모든 값을 갈래로 나누고, 값마다 다른 세 자리에서도 그 갈래의 표와 같은지, 갈래의 처음 · 가운데 · 끝 값은 표 전체가 같은지 —
 * 갈래마다 둘째 · 셋째 난수의 모든 경우를 한 번만 센다.
 */
function exact(f: Featured, hero: boolean): Map<string, number> {
  const { n1, n2, n3, roll } = space(f, hero);
  const tableOf = (a: number): string[] => { const ids: string[] = []; for (let b = 0; b < n2; b++) for (let c = 0; c < n3; c++) ids.push(roll(a, b, c)); return ids; };
  const members: number[][] = [[], [], []];
  for (let a = 0; a < n1; a++) members[CHAR[roll(a, 0, 0)].grade].push(a);
  const count = new Map<string, number>();
  const probes = [[7 % n2, 11 % n3], [13 % n2, 5 % n3], [n2 - 1, n3 - 1]];
  for (const list of members) {
    if (!list.length) continue;
    const base = tableOf(list[0]);
    for (const a of new Set([list[1], list[list.length >> 1], list[list.length - 2], list[list.length - 1]])) if (a != null) expect(tableOf(a)).toEqual(base);
    let off = 0;
    for (const a of list) for (const [b, c] of probes) if (roll(a, b, c) !== base[b * n3 + c]) off++;
    expect(off).toBe(0);
    for (const id of base) count.set(id, (count.get(id) ?? 0) + list.length);
  }
  return rates(count, n1 * n2 * n3);
}
const sumOf = (m: Map<string, number>, ids: readonly string[]): number => ids.reduce((a, c) => a + (m.get(c) ?? 0), 0);

describe('뽑기 확률 (rollChar · charRate)', () => {
  const rot = featured(evDefault(), T0), op = featured(cfgOf(), T0);
  const cases: [string, Featured, boolean][] = [['주간 픽업', rot, false], ['운영자 픽업', op, false], ['주간 픽업 · 10번째 확정', rot, true], ['운영자 픽업 · 10번째 확정', op, true]];
  const table = new Map(cases.map(([name, f, hero]) => [name, exact(f, hero)]));

  it('기간 밖의 뽑기는 예전 코드와 한 번도 다르지 않다 (같은 난수에 같은 결과 · 같은 난수 개수)', () => {
    const c = cfgOf();
    for (const t of [FROM - 1, TO, TO + 30 * DAY_MS, FROM - 100 * DAY_MS, T0 + 400 * DAY_MS]) {
      const x = new Rng(11), y = new Rng(11);
      let nx = 0, ny = 0, diff = 0;
      const f = featured(c, t), week = weekOf(dayOf(t));
      for (let i = 0; i < 40_000; i++) {
        const hero = i % 10 === 9;
        if (rollChar(() => { nx++; return x.next(); }, f, hero) !== oldRoll(() => { ny++; return y.next(); }, week, hero)) diff++;
      }
      expect(diff).toBe(0);
      expect(nx).toBe(ny);
    }
  });
  it('등급 확률은 픽업과 상관없이 적힌 그대로: 전설 3% · 영웅 17% · 일반 80%, 10번째 확정 칸은 전설 15% · 영웅 85%', () => {
    for (const [name, , hero] of cases) {
      const m = table.get(name)!;
      const all = hero ? K.rateBoss + K.rateKnight : 10000;
      expect(sumOf(m, BOSSES), name).toBeCloseTo((K.rateBoss * 100) / all, 9);
      expect(sumOf(m, KNIGHTS), name).toBeCloseTo((K.rateKnight * 100) / all, 9);
      expect(sumOf(m, MOBS), name).toBeCloseTo(((all - K.rateBoss - K.rateKnight) * 100) / all, 9);
      expect(sumOf(m, CHARS.map((c) => c.id)), name).toBeCloseTo(100, 9);
      expect([...m.keys()].every((id) => !!CHARS.find((c) => c.id === id)), name).toBe(true);
    }
    expect(sumOf(table.get('주간 픽업')!, BOSSES)).toBeCloseTo(3, 9);
    expect(sumOf(table.get('운영자 픽업')!, BOSSES)).toBeCloseTo(3, 9);
    expect(sumOf(table.get('운영자 픽업 · 10번째 확정')!, BOSSES)).toBeCloseTo(15, 9);
  });
  it('픽업 보스의 몫: 주간 1.5% (전설의 절반), 운영자 픽업 2.25% (전설의 3/4) — 나머지는 다른 보스들이 똑같이', () => {
    const r = table.get('주간 픽업')!, o = table.get('운영자 픽업')!;
    // 픽업 보스의 숫자는 보스가 몇 종이든 같다. 다른 보스 한 종의 몫만 보스 수에 따라 달라진다 (10종일 때 0.1667% · 0.0833%)
    const rest = BOSSES.length - 1;
    expect(r.get(ROT)).toBeCloseTo(1.5, 9);
    expect(o.get(OP)).toBeCloseTo(2.25, 9);
    for (const b of BOSSES) {
      if (b !== ROT) expect(r.get(b)).toBeCloseTo(1.5 / rest, 9);
      if (b !== OP) expect(o.get(b)).toBeCloseTo(0.75 / rest, 9);
    }
    // 기사 · 몬스터 하나하나는 픽업에 따라 달라지지 않는다
    for (const c of [...KNIGHTS, ...MOBS]) expect(o.get(c)).toBeCloseTo(r.get(c)!, 9);
    expect(r.get(KNIGHTS[0])).toBeCloseTo(17 / KNIGHTS.length, 9);
  });
  it('빠르게 센 표가 하나하나 센 표와 같다 (운영자 픽업 · 모든 경우)', () => {
    const slow = brute(op, false), fast = table.get('운영자 픽업')!;
    expect([...fast].sort()).toEqual([...slow].sort());
    expect(slow.size).toBe(CHARS.length);
  });
  it('확률 창에 적는 숫자(charRate)는 뽑는 코드(rollChar)의 모든 경우를 센 값과 같다', () => {
    for (const [name, f, hero] of cases) {
      const m = table.get(name)!;
      for (const c of CHARS) expect(charRate(c.id, f, hero), `${name} ${c.id}`).toBeCloseTo(m.get(c.id) ?? 0, 9);
    }
    expect(charRate('nobody', rot)).toBe(0);
    expect(charRate('constructor', op)).toBe(0);
    // 몫을 바꾸면 둘이 같이 바뀐다 (적힌 숫자가 따로 놀지 않는다)
    const odd: Featured = { c: BOSSES[7], op: true, num: 5, den: 8, until: TO };
    const m = exact(odd, false);
    for (const c of CHARS) expect(charRate(c.id, odd), c.id).toBeCloseTo(m.get(c.id) ?? 0, 9);
    expect(m.get(BOSSES[7])).toBeCloseTo((3 * 5) / 8, 9);
  });
  it('씨앗을 준 난수로 30만 번: 전설은 3% 안팎, 그 가운데 픽업 보스는 운영자 픽업 75% · 주간 픽업 50% 안팎', () => {
    for (const [f, share] of [[op, 0.75], [rot, 0.5]] as const) {
      const rng = new Rng(2026);
      const N = 300_000;
      let legend = 0, up = 0, hero = 0;
      const other = new Map<string, number>();
      for (let i = 0; i < N; i++) {
        const c = rollChar(() => rng.next(), f, false);
        if (CHAR[c].grade === 1) hero++;
        if (CHAR[c].grade !== 2) continue;
        legend++;
        if (c === f.c) up++; else other.set(c, (other.get(c) ?? 0) + 1);
      }
      expect(legend / N).toBeGreaterThan(0.028);
      expect(legend / N).toBeLessThan(0.032);
      expect(hero / N).toBeGreaterThan(0.166);
      expect(hero / N).toBeLessThan(0.174);
      expect(up / legend).toBeGreaterThan(share - 0.03);
      expect(up / legend).toBeLessThan(share + 0.03);
      // 다른 보스들도 모두 나오고, 어느 하나가 픽업 보스만큼 나오지는 않는다
      expect(other.size).toBe(BOSSES.length - 1);
      expect(Math.max(...other.values())).toBeLessThan(up / 2);
    }
  });
});

describe('뽑기 동작 (runAction)', () => {
  it('서버가 준 픽업 설정이 상태에 적히고, 그 기간에만 뽑기에 쓰인다', () => {
    const w = started(pickOf());
    expect(w.s.evc.pick).toEqual({ c: OP, from: FROM, to: TO });
    expect(w.key()).toBe(pickKey(featured(cfgOf(), T0)));
    // 서버 설정이 꺼지면 다음 동작부터 주간 픽업
    w.setEv({ open: 0, pulls: [0, 0] });
    w.act('ping');
    expect(w.s.evc.pick).toEqual(pickOff());
    expect(w.key()).toBe(`wk:${ROT}:1/2`);
    // 잘못된 설정은 꺼짐으로 적힌다
    w.setEv({ pick: { c: KNIGHTS[0], from: FROM, to: TO } });
    w.act('ping');
    expect(w.s.evc.pick).toEqual(pickOff());
  });
  it('운영자 픽업 기간에는 화면이 보여 준 픽업(pickKey)을 같이 보내야 뽑힌다 — 없거나 다르면 뽑지 않고 아무것도 쓰지 않는다', () => {
    const w = started(pickOf());
    const before = JSON.stringify(w.s);
    expect(err(() => w.act('pull', 'c', 1, false))).toBe('pickup changed');
    expect(err(() => w.act('pull', 'c', 10, false, `wk:${ROT}:1/2`))).toBe('pickup changed');
    expect(err(() => w.act('pull', 'c', 10, true, `op:${OP}:1/2`))).toBe('pickup changed');
    expect(err(() => w.act('pull', 'c', 1, false, `op:${ROT}:${EV.pick.op[0]}/${EV.pick.op[1]}`))).toBe('pickup changed');
    for (const junk of [7, null, true, {}, [w.key()], '']) expect(err(() => w.act('pull', 'c', 1, false, junk))).toBe('pickup changed');
    expect(JSON.stringify(w.s)).toBe(before);
    const r = w.act('pull', 'c', 10, false, w.key());
    expect((r.out.pulls as Pull[]).length).toBe(10);
    expect(w.s.dia).toBe(100_000 - K.pullC * 10);
  });
  it('주간 픽업일 때는 예전처럼 표시 없이도 뽑히고, 보낸 표시가 틀리면 뽑지 않는다', () => {
    const w = started();
    expect((w.act('pull', 'c', 1, false).out.pulls as Pull[]).length).toBe(1);
    expect((w.act('pull', 'c', 1, false, w.key()).out.pulls as Pull[]).length).toBe(1);
    expect(err(() => w.act('pull', 'c', 1, false, pickKey(featured(cfgOf(), T0))))).toBe('pickup changed');
    expect(err(() => w.act('pull', 'c', 1, false, `wk:${OP}:1/2`))).toBe('pickup changed');
    expect(w.s.dia).toBe(100_000 - K.pullC * 2);
  });
  it('픽업이 바뀌는 순간: 옛 화면의 표시로는 뽑히지 않고, 새 표시로는 뽑힌다 (시작 · 끝 · 주가 바뀜)', () => {
    // 끝: 운영자 픽업을 보던 화면
    const w = started(pickOf());
    const opKey = w.key();
    w.now = TO;
    expect(err(() => w.act('pull', 'c', 1, false, opKey))).toBe('pickup changed');
    w.act('ping');
    expect(w.key().startsWith('wk:')).toBe(true);
    expect((w.act('pull', 'c', 1, false, w.key()).out.pulls as Pull[]).length).toBe(1);
    // 시작: 주간 픽업을 보던 화면 (설정은 이미 받아 둔 예약)
    const v = started(pickOf(OP, T0 + HOUR, T0 + DAY_MS));
    const wkKey = v.key();
    expect(wkKey).toBe(`wk:${ROT}:1/2`);
    v.now = T0 + HOUR;
    expect(err(() => v.act('pull', 'c', 1, false, wkKey))).toBe('pickup changed');
    expect(err(() => v.act('pull', 'c', 1, false))).toBe('pickup changed');
    expect((v.act('pull', 'c', 1, false, pickKey(featured(v.s.evc, v.now))).out.pulls as Pull[]).length).toBe(1);
    // 주가 바뀜: 지난주의 주간 픽업 표시
    const u = started();
    const last = u.key();
    u.now = weekEnd(T0);
    expect(pickupOf(weekOf(dayOf(u.now)))).not.toBe(ROT);
    expect(err(() => u.act('pull', 'c', 1, false, last))).toBe('pickup changed');
    expect((u.act('pull', 'c', 1, false).out.pulls as Pull[]).length).toBe(1);
  });
  it('처음 무료 10번도 같은 약속: 표시가 다르면 받지 않은 채로 남고, 운영자 픽업 동안에는 표시 없이는 안 된다 (주간 픽업 때는 된다)', () => {
    const w = world(pickOf());
    w.act('starter', 'k_fire');
    expect(err(() => w.act('free10', `wk:${ROT}:1/2`))).toBe('pickup changed');
    // 표시를 보내지 않는 옛 화면은 주간 픽업을 보여 주고 있다 — 무료여도 적힌 것과 다른 확률로는 뽑아 주지 않는다
    expect(err(() => w.act('free10'))).toBe('pickup changed');
    expect(err(() => w.act('free10', null))).toBe('pickup changed');
    expect(w.s.free10).toBe(0);
    expect(w.s.chars.length).toBe(1);
    expect((w.act('free10', w.key()).out.pulls as Pull[]).length).toBe(10);
    expect(w.s.free10).toBe(1);
    expect(err(() => w.act('free10', w.key()))).toBe('already');
    // 주간 픽업 때: 표시가 없어도 받는다 (옛 화면이 보여 주는 픽업이 맞다) · 틀린 표시는 받지 않는다
    const v = world();
    v.act('starter', 'k_fire');
    expect(err(() => v.act('free10', `op:${OP}:3/4`))).toBe('pickup changed');
    expect(v.s.free10).toBe(0);
    expect((v.act('free10').out.pulls as Pull[]).length).toBe(10);
    const u = world();
    u.act('starter', 'k_fire');
    expect((u.act('free10', u.key()).out.pulls as Pull[]).length).toBe(10);
  });
  it('장비 뽑기는 픽업과 상관없다 (표시가 없어도 · 틀려도 된다)', () => {
    const w = started(pickOf());
    w.s = { ...w.s, stars: w.s.stars.map((x, i) => (i < K.gearOpen ? 3 : x)) };
    expect((w.act('pull', 'g', 1, false).out.pulls as Pull[]).length).toBe(1);
    expect((w.act('pull', 'g', 10, false, 'nonsense').out.pulls as Pull[]).length).toBe(10);
  });
  it('천장은 그대로: 전설 없이 49번이면 50번째는 선택권, 10번째의 영웅 이상 확정도 같다 — 운영자 픽업 중에도 결과가 한 글자도 다르지 않다', () => {
    const run = (ev: unknown) => {
      // 일반만 나오는 난수 (5000 → 일반 칸, 확정 칸에서는 5000 % 2000 = 1000 → 영웅)
      const ctx = () => ({ now: T0, rnd: () => 5000, sia: 0, ev });
      let s = runAction(newState(T0), 'starter', ['k_fire'], ctx()).state;
      s.dia = 100_000;
      const key = pickKey(featured(s.evc, T0));
      const seen: Pull[] = [];
      for (let i = 0; i < K.pityC - 1; i++) { const r = runAction(s, 'pull', ['c', 1, false, key], ctx()); s = r.state; seen.push(...(r.out.pulls as Pull[])); }
      expect(s.pc).toBe(K.pityC - 1);
      expect(s.pickC).toBe(0);
      const last = runAction(s, 'pull', ['c', 1, false, key], ctx());
      s = last.state;
      expect(last.out.pulls).toEqual([{ pick: true }]);
      expect([s.pc, s.pickC]).toEqual([0, 1]);
      const ten = runAction(s, 'pull', ['c', 10, false, key], ctx());
      s = ten.state;
      const got = (ten.out.pulls as Pull[]).map((p) => CHAR[p.c!].grade);
      expect(got).toEqual([0, 0, 0, 0, 0, 0, 0, 0, 0, 1]);
      expect(s.pc).toBe(10);
      return { seen, ten: ten.out.pulls, s: { ...s, evc: null } };
    };
    const a = run(undefined), b = run(pickOf());
    expect(a.seen.every((p) => p.c && CHAR[p.c].grade === 0)).toBe(true);
    expect(JSON.stringify(b)).toBe(JSON.stringify(a));
  });
  it('전설이 나오면 천장을 다시 세고, 선택권으로는 픽업이 아닌 보스도 고를 수 있다', () => {
    for (const ev of [undefined, pickOf()]) {
      // 0 → 전설 칸의 픽업 보스
      const ctx = (rnd: () => number) => ({ now: T0, rnd, sia: 0, ev });
      let s = runAction(newState(T0), 'starter', ['k_fire'], ctx(() => 5000)).state;
      s.dia = 100_000;
      const f = featured(s.evc, T0), key = pickKey(f);
      for (let i = 0; i < 30; i++) s = runAction(s, 'pull', ['c', 1, false, key], ctx(() => 5000)).state;
      expect(s.pc).toBe(30);
      const r = runAction(s, 'pull', ['c', 1, false, key], ctx(() => 0));
      s = r.state;
      expect(r.out.pulls).toEqual([{ c: f.c, fresh: true }]);
      expect(s.pc).toBe(0);
      s.pickC = 1;
      const other = BOSSES.find((b) => b !== f.c)!;
      s = runAction(s, 'pick', ['c', other], ctx(() => 5000)).state;
      expect(s.pickC).toBe(0);
      expect(s.chars.some((c) => c.c === other)).toBe(true);
      expect(err(() => runAction(s, 'pick', ['c', other], ctx(() => 5000)))).toBe('no pick');
    }
  });
  it('기간 밖의 픽업 설정은 뽑기 결과를 바꾸지 않는다 (같은 씨앗 = 같은 결과 · 같은 난수 개수)', () => {
    const run = (ev: unknown) => {
      const w = started(ev, 5);
      const out: string[] = [];
      for (let i = 0; i < 80; i++) { w.s = { ...w.s, chars: w.s.chars.slice(0, 1) }; out.push(JSON.stringify(w.act('pull', 'c', 10, false).out.pulls)); }
      return { out, calls: w.calls, pc: w.s.pc, pickC: w.s.pickC };
    };
    const base = run(undefined);
    expect(run(pickOf(OP, T0 + DAY_MS, T0 + 8 * DAY_MS))).toEqual(base);
    expect(run(pickOf(OP, T0 - 9 * DAY_MS, T0 - 2 * DAY_MS))).toEqual(base);
    expect(run({ pick: { c: 'b_nobody', from: FROM, to: TO } })).toEqual(base);
  });
  it('운영자 픽업 동안의 10연 뽑기 3,000번: 전설의 약 75% 가 픽업 보스이고 전설 · 선택권의 수는 주간 픽업 때와 비슷하다', () => {
    const run = (ev: unknown) => {
      const w = started(ev, 9);
      const f = featured(w.s.evc, T0);
      let legend = 0, up = 0, picks = 0, n = 0;
      for (let i = 0; i < 3000; i++) {
        w.s = { ...w.s, dia: 300, chars: w.s.chars.slice(0, 1) };
        for (const p of w.act('pull', 'c', 10, false, pickKey(f)).out.pulls as Pull[]) {
          n++;
          if (p.pick) picks++;
          else if (CHAR[p.c!].grade === 2) { legend++; if (p.c === f.c) up++; }
        }
      }
      return { legend: legend / n, share: up / legend, picks: picks / n };
    };
    const o = run(pickOf()), r = run(undefined);
    expect(o.share).toBeGreaterThan(0.69);
    expect(o.share).toBeLessThan(0.81);
    expect(r.share).toBeGreaterThan(0.44);
    expect(r.share).toBeLessThan(0.56);
    // 10번째 확정만큼 3% 보다 조금 높다 — 두 경우가 같은 분포
    for (const x of [o, r]) { expect(x.legend).toBeGreaterThan(0.028); expect(x.legend).toBeLessThan(0.04); }
    expect(Math.abs(o.legend - r.legend)).toBeLessThan(0.005);
    expect(Math.abs(o.picks - r.picks)).toBeLessThan(0.003);
  });
});

describe('운영자 화면 (shared/hsummon-admin.js) 에 옮겨 적은 것이 규칙과 같다', () => {
  it('픽업 보스 명단: 글자 · 이름 · 순서가 규칙의 전설 보스와 같다', () => {
    expect(HS_PICKUP.map((x) => x[0])).toEqual(BOSSES);
    expect(HS_PICKUP.map((x) => x[0])).toEqual([...PICKABLE]);
    expect(HS_PICKUP.map((x) => x[1])).toEqual(BOSSES.map((b) => CHAR[b].name));
    for (const row of HS_PICKUP) expect(row.length).toBe(2);
    for (const b of BOSSES) expect(pickupName(b)).toBe(CHAR[b].name);
    for (const x of ['', 'constructor', '__proto__', 'toString', KNIGHTS[0], MOBS[0], 'b_nobody', null, undefined, 5]) expect(pickupName(x)).toBe('');
  });
  it('숫자: 최대 기간 · 기본 기간 · 몫', () => {
    expect(HS_ADMIN.pickMaxDays).toBe(EV.pick.maxDays);
    expect(HS_ADMIN.pickDays).toBe(EV.pick.days);
    expect(HS_ADMIN.pickShare).toEqual([...EV.pick.op]);
    expect(HS_ADMIN.rotShare).toEqual([...EV.pick.rot]);
    expect(shareText(HS_ADMIN.pickShare)).toBe('75%');
    expect(shareText(HS_ADMIN.rotShare)).toBe('50%');
  });
  it('주간 픽업 계산이 규칙과 같다 (월요일 새벽 5시에 바뀐다)', () => {
    for (let t = T0 - 200 * DAY_MS; t < T0 + 200 * DAY_MS; t += 3 * HOUR) expect(rotationOf(t)).toBe(pickupOf(weekOf(dayOf(t))));
    const edge = weekEnd(T0);
    expect(rotationOf(edge - 1)).toBe(ROT);
    expect(rotationOf(edge)).toBe(pickupOf(weekOf(dayOf(edge))));
    expect(rotationOf(edge)).not.toBe(ROT);
    expect(rotationOf(0)).toBe(pickupOf(weekOf(dayOf(0))));
  });
  it('픽업 칸 읽기가 규칙의 cleanCfg 와 같다 — 화면에 보이는 모습이 게임에서 실제로 도는 모습', () => {
    const good = BOSSES.map((c) => ({ c, from: FROM, to: TO }));
    for (const pick of [...good, ...BAD, { c: '', from: 0, to: 0 }]) {
      const mine = cleanEvents({ open: T0, pulls: [T0, T0 + DAY_MS], pick });
      expect(mine.pick, JSON.stringify(pick) ?? String(pick)).toEqual(cleanCfg({ pick }).pick);
      expect([mine.open, mine.pulls]).toEqual([T0, [T0, T0 + DAY_MS]]);
    }
    for (const raw of [null, undefined, 5, 'x', [], {}]) expect(cleanEvents(raw).pick).toEqual(cleanCfg(raw).pick);
    // 읽지 못한 값이 적혀 있으면 알려 준다 (꺼짐 · 칸 없음 · 바른 값은 아니다)
    for (const pick of good) expect(cleanEvents({ pick }).pickBad).toBe(false);
    for (const raw of [{}, { open: 0, pulls: [0, 0] }, { pick: null }, { pick: { c: '', from: 0, to: 0 } }, null]) expect(cleanEvents(raw).pickBad).toBe(false);
    for (const pick of BAD.filter((x) => x != null)) expect(cleanEvents({ pick }).pickBad, JSON.stringify(pick)).toBe(true);
  });
  it('지금 모습 (pickupState): 꺼짐 · 예약됨 · 진행 중 · 끝남 · 잘못된 값 — 진행 중은 규칙의 pickOn 과 같다', () => {
    const cfg = cleanEvents(pickOf());
    expect(pickupState(cleanEvents({}), T0)).toEqual({ st: 'off', c: '', from: 0, to: 0 });
    for (const [t, st] of [[FROM - 1, 'soon'], [FROM, 'on'], [T0, 'on'], [TO - 1, 'on'], [TO, 'done'], [TO + DAY_MS, 'done']] as const) {
      expect(pickupState(cfg, t)).toEqual({ st, c: OP, from: FROM, to: TO });
      expect(pickupState(cfg, t).st === 'on').toBe(pickOn(cfgOf(), t));
    }
    expect(pickupState(cleanEvents({ pick: { c: KNIGHTS[0], from: FROM, to: TO } }), T0).st).toBe('bad');
    expect(pickupState(cleanEvents({ pick: { c: OP, from: TO, to: FROM } }), T0).st).toBe('bad');
  });
  it('저장 칸 검사 (checkPickup): 명단의 보스 · 끝 > 시작 · 끝 > 지금 · 최대 60일 — 서버(admin_hsummon_set_pickup)와 같은 기준', () => {
    const at = (ms: number): string => kstInput(ms);
    expect(checkPickup({ c: OP, from: at(T0), to: at(T0 + 7 * DAY_MS) }, T0)).toEqual({ ok: true, args: { c: OP, from: T0, to: T0 + 7 * DAY_MS } });
    // 이미 지난 시작 (바로 시작) · 딱 60일은 된다
    expect(checkPickup({ c: OP, from: at(T0 - 3 * DAY_MS), to: at(T0 + DAY_MS) }, T0).ok).toBe(true);
    expect(checkPickup({ c: OP, from: at(T0), to: at(T0 + EV.pick.maxDays * DAY_MS) }, T0).ok).toBe(true);
    const no = (f: Record<string, unknown>): string => { const r = checkPickup(f, T0) as { ok: boolean; error?: unknown }; return r.ok ? '' : String(r.error); };
    expect(no({ c: OP, from: at(T0), to: at(T0 + EV.pick.maxDays * DAY_MS + 60_000) })).toContain('최대 60일');
    expect(no({ c: OP, from: at(T0), to: at(T0) })).toContain('끝은 시작보다 뒤');
    expect(no({ c: OP, from: at(T0), to: at(T0 - HOUR) })).toContain('끝은 시작보다 뒤');
    expect(no({ c: OP, from: at(T0 - 3 * DAY_MS), to: at(T0 - HOUR) })).toContain('이미 지났어요');
    expect(no({ c: OP, from: at(T0 - 3 * DAY_MS), to: at(T0) })).toContain('이미 지났어요');
    expect(no({ c: OP, from: '', to: at(T0 + DAY_MS) })).toContain('시작하는 때');
    expect(no({ c: OP, from: at(T0), to: '' })).toContain('끝은 시작보다 뒤');
    for (const c of ['', KNIGHTS[0], MOBS[0], 'b_nobody', 'constructor', null, undefined]) expect(no({ c, from: at(T0), to: at(T0 + DAY_MS) })).toContain('픽업 보스를 골라');
    // 서버가 거절한 말
    expect(errorText({ message: 'bad period' })).toContain('최대 60일');
    expect(errorText({ message: 'bad char' })).toContain('픽업 보스');
  });
});
