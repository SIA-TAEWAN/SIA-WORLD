import { describe, expect, it } from 'vitest';
import { EngineError, seededRng } from './engine.ts';
import type { SeatInfo } from './engine.ts';
import { ENGINES } from './engines.ts';
import { gostop } from './gostop.ts';
import { CARDS, dealOrder, makeTestState } from './matgo.ts';
import type { MatgoAction, MatgoState, MatgoSummary, MatgoTestSetup } from './matgo.ts';

const R = seededRng(1);
const act = (s: MatgoState, seat: number, a: MatgoAction) => gostop.apply(s, seat, a, R);
const summary = (s: MatgoState) => gostop.settle(s).summary as MatgoSummary;
const seats = (stacks: (number | null)[] = [null, null, null]): SeatInfo[] => stacks.map((stack, seat) => ({ seat, kind: 'ai', name: `P${seat}`, stack }));
const types = (s: MatgoState) => s.events.map((e) => e.t);

const GW3 = ['m01-gwang', 'm03-gwang', 'm08-gwang'];
/** 첫째 자리가 m10-pi1 로 바닥 m10-pi2 를 먹고 스톱하는 판 (다른 두 사람도 패가 한 장씩 남는다) */
function winBy(w: string[], a: string[], b: string[], o: Partial<MatgoTestSetup> = {}, pre?: (s: MatgoState) => void) {
  const s = makeTestState({ hands: [['m10-pi1'], ['m05-pi1'], ['m05-pi2']], floor: ['m10-pi2', 'm11-pi1'], pile: ['m07-pi1', 'm07-pi2', 'm12-tti'], captured: [w, a, b], ...o });
  pre?.(s);
  const out = act(s, 0, { type: 'play', card: 'm10-pi1' });
  return out.phase === 'done' ? out : act(out, 0, { type: 'stop' });
}

describe('고스톱: 나누기 · 차례', () => {
  it('7장씩 셋, 바닥 6장, 더미 21장. 3명이 아니면 거절', () => {
    const d = dealOrder(CARDS.map((c) => c.id), 3)!;
    expect([d.hands.map((h) => h.length), d.floor.length, d.pile.length]).toEqual([[7, 7, 7], 6, 21]);
    const s = gostop.newRound({ seats: seats(), baseUnit: 100, carry: { first: 1, nagari: 1 }, rng: seededRng(2) });
    expect(s.hands.map((h) => h.length)).toEqual([7, 7, 7]);
    expect(s.floor.length + s.pile.length).toBe(27);
    expect(s.pile).toHaveLength(21);
    expect(() => gostop.newRound({ seats: seats([null, null]), baseUnit: 100, carry: null, rng: R })).toThrow(EngineError);
    expect(ENGINES.gostop).toBe(gostop);
  });
  it('차례는 0 → 1 → 2 → 0, 남의 손패 · 더미는 공개 상태에 없다', () => {
    let s = gostop.newRound({ seats: seats(), baseUnit: 100, carry: { first: 0, nagari: 1 }, rng: seededRng(4) });
    const order: number[] = [];
    const rng = seededRng(9);
    while (!gostop.done(s) && order.length < 6) {
      const seat = gostop.pending(s)[0];
      if (order.at(-1) !== seat) order.push(seat);
      const v = gostop.view(s);
      const text = JSON.stringify(v.public);
      for (const id of s.pile) expect(text).not.toContain(`"${id}"`);
      for (const h of s.hands) for (const id of h) expect(text).not.toContain(`"${id}"`);
      s = gostop.apply(s, seat, gostop.ai(v.public, v.private[seat], seat, rng), rng);
    }
    expect(order).toEqual([0, 1, 2, 0, 1, 2]);
  });
  it('3점이면 고/스톱을 묻고, 2점이면 묻지 않는다', () => {
    const at = (w: string[]) => act(makeTestState({ hands: [['m10-pi1', 'm02-pi1'], ['m05-pi1'], ['m05-pi2']], floor: ['m10-pi2', 'm11-pi1'], pile: ['m07-pi1', 'm07-pi2', 'm12-tti'], captured: [w, [], []] }), 0, { type: 'play', card: 'm10-pi1' });
    expect(gostop.view(at(GW3)).public.choice).toMatchObject({ kind: 'goStop', seat: 0, score: 3 });
    const two = at(['m01-gwang', 'm03-gwang', 'm12-gwang']);
    expect(two.phase).toBe('play');
    expect(gostop.pending(two)).toEqual([1]);
  });
});

describe('고스톱: 피는 두 사람에게서', () => {
  it('쪽: 상대마다 1장씩', () => {
    const s = act(makeTestState({ hands: [['m10-pi1', 'm02-pi1'], ['m05-pi1'], ['m05-pi2']], floor: ['m11-pi1'], pile: ['m10-pi2', 'm07-pi2', 'm12-tti'], captured: [[], ['m06-pi1', 'm06-pi2'], ['m04-pi1']] }), 0, { type: 'play', card: 'm10-pi1' });
    expect(s.captured[0].sort()).toEqual(['m04-pi1', 'm06-pi1', 'm10-pi1', 'm10-pi2']);
    expect(s.captured[1]).toEqual(['m06-pi2']);
    expect(s.captured[2]).toEqual([]);
  });
});

describe('고스톱: 정산', () => {
  it('기본: 두 사람이 같은 금액을 낸다', () => {
    const r = summary(winBy(GW3, ['m11-gwang'], ['m12-gwang']));
    expect(r).toMatchObject({ winner: 0, loser: null, score: 3, multiplier: 1, amount: 600 });
    expect(r.net).toEqual({ 0: 600, 1: -300, 2: -300 });
  });
  it('광박 · 피박은 그 사람만 두 배', () => {
    const pi = ['m02-pi1', 'm02-pi2', 'm04-pi1', 'm04-pi2', 'm06-pi1', 'm06-pi2', 'm09-pi1', 'm09-pi2'];
    const s = winBy([...GW3, ...pi], ['m11-gwang', 'm08-pi1'], ['m03-pi1', 'm03-pi2', 'm08-pi2', 'm01-pi1', 'm01-pi2', 'm12-ssangpi']);
    const r = summary(s);
    // 3광 3점 + 피 10장 1점 = 4점. 1번: 피 1장 → 피박, 2번: 광 0장 → 광박 (피 7장은 피박 아님)
    expect(r.score).toBe(4);
    expect(r.payers).toEqual([
      { seat: 1, multipliers: ['피박'], multiplier: 2, amount: 800, covers: false, covered: false },
      { seat: 2, multipliers: ['광박'], multiplier: 2, amount: 800, covers: false, covered: false },
    ]);
    expect(types(s)).toEqual(expect.arrayContaining(['pibak', 'gwangbak']));
    // 피 5장까지 피박, 6장부터 아님
    const six = summary(winBy([...GW3, ...pi], ['m11-gwang', 'm08-pi1', 'm08-pi2', 'm03-pi1', 'm03-pi2', 'm01-pi1'], ['m12-gwang', 'm01-pi2', 'm12-ssangpi', 'm11-pi2', 'm11-ssangpi']));
    expect(six.payers!.map((p) => p.multipliers)).toEqual([['피박'], []]);
  });
  it('독박: 고를 부르고 진 사람이 두 사람 몫을 낸다. 둘 다면 나중에 부른 사람', () => {
    const one = summary(winBy(GW3, ['m11-gwang'], ['m12-gwang'], { go: [0, 1, 0] }));
    expect(one.net).toEqual({ 0: 600, 1: -600, 2: 0 });
    expect(one.payers!.map((p) => [p.covers, p.covered])).toEqual([[true, false], [false, true]]);
    const both = summary(winBy(GW3, ['m11-gwang'], ['m12-gwang'], { go: [0, 2, 1] }, (s) => (s.goAt = [0, 10, 20])));
    expect(both.net).toEqual({ 0: 600, 1: 0, 2: -600 });
    // 광박을 쓴 사람의 두 배 몫도 독박이 대신 낸다
    const bak = summary(winBy(GW3, ['m11-gwang'], [], { go: [0, 1, 0] }));
    expect(bak.net).toEqual({ 0: 900, 1: -900, 2: 0 });
  });
  it('가진 만큼까지만 내고, 합은 늘 0', () => {
    const r = summary(winBy(GW3, ['m11-gwang'], ['m12-gwang'], {}, (s) => (s.stacks = [null, 120, 1000])));
    expect(r.net).toEqual({ 0: 420, 1: -120, 2: -300 });
  });
  it('뻑 보너스는 두 사람에게서 각각 받는다 (이긴 사람에게 낼 돈과 함께 셈)', () => {
    const r = summary(winBy(GW3, ['m11-gwang'], ['m12-gwang'], { ppeokCount: [0, 1, 0], ppeokUnits: [0, 2, 0] }));
    // 1번: 뻑으로 두 사람에게서 200씩 받고 이긴 사람에게 300 을 낸다. 0번: 600 - 200, 2번: -300 - 200
    expect(r.net).toEqual({ 0: 400, 1: 100, 2: -500 });
  });
  it('여러 판: 48장 유지 · 증감 합 0 · 가진 돈보다 많이 잃지 않음 · 모든 자리에 증감이 있다', () => {
    let carry = null as ReturnType<typeof gostop.settle>['carry'] | null;
    const seen = { nagari: 0, dok: 0, win: new Set<number>() };
    for (let seed = 1; seed <= 400; seed++) {
      const rng = seededRng(seed);
      const stacks = [null, rng.int(3000), 100000];
      let s = gostop.newRound({ seats: seats(stacks), baseUnit: 100, carry, rng });
      for (let i = 0; i < 400 && !gostop.done(s); i++) {
        const seat = gostop.pending(s)[0];
        const v = gostop.view(s);
        s = gostop.apply(s, seat, gostop.ai(v.public, v.private[seat], seat, rng), rng);
      }
      expect(gostop.done(s)).toBe(true);
      const all = [...s.hands.flat(), ...s.floor, ...s.pile, ...s.captured.flat()];
      expect([all.length, new Set(all).size]).toEqual([48, 48]);
      const z = gostop.settle(s);
      expect(Object.keys(z.deltas)).toEqual(['0', '1', '2']);
      expect(Object.values(z.deltas).reduce((a, x) => a + x, 0)).toBe(0);
      expect(z.deltas[1]).toBeGreaterThanOrEqual(-stacks[1]!);
      const r = z.summary as MatgoSummary;
      if (r.winner === null) seen.nagari++;
      else seen.win.add(r.winner);
      if (r.payers?.some((p) => p.covers)) seen.dok++;
      carry = z.carry;
      expect(carry!.first === r.winner || r.winner === null).toBe(true);
    }
    expect(seen.win.size).toBe(3);
    expect(seen.nagari).toBeGreaterThan(0);
    expect(seen.dok).toBeGreaterThan(0);
  });
});
