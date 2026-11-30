import { describe, expect, it } from 'vitest';
import { PERSONALITY_IDS } from '../src/data/balance';
import { Claims, RECENT_DAMP, paceOf, pickWeight, seedJitter } from '../src/ui/mind';

/** 시험용 고양이: 지금 있는 자리 이름 (예약 자리를 떠나면 예약이 풀린다) */
type Cat = { name: string; at: string | null };
const mk = () => {
  const cats = { a: { name: 'a', at: null }, b: { name: 'b', at: null }, c: { name: 'c', at: null } } as Record<string, Cat>;
  const cl = new Claims<Cat>((c, key) => c.at === key);
  return { cats, cl };
};

describe('가구 · 자리 예약 (한 자리에 한 마리)', () => {
  it('먼저 예약한 고양이만 쓴다 · 다른 고양이는 못 가진다', () => {
    const { cats, cl } = mk();
    cats.a.at = 'box';
    expect(cl.take('box', cats.a)).toBe(true);
    expect(cl.take('box', cats.b)).toBe(false);
    expect(cl.free('box', cats.b)).toBe(false);
    expect(cl.free('box', cats.a)).toBe(true);
    expect(cl.holder('box')).toBe(cats.a);
  });
  it('한 고양이는 한 자리만 — 새로 예약하면 앞의 자리는 풀린다', () => {
    const { cats, cl } = mk();
    cats.a.at = 'box';
    cl.take('box', cats.a);
    cats.a.at = 'cat_tower';
    expect(cl.take('cat_tower', cats.a)).toBe(true);
    expect(cl.holder('box')).toBeUndefined();
    expect(cl.keyOf(cats.a)).toBe('cat_tower');
  });
  it('예약한 고양이가 그 자리를 떠나면 저절로 풀린다', () => {
    const { cats, cl } = mk();
    cats.a.at = 'hideaway';
    cl.take('hideaway', cats.a);
    cats.a.at = null;
    expect(cl.free('hideaway', cats.b)).toBe(true);
    cats.b.at = 'hideaway';
    expect(cl.take('hideaway', cats.b)).toBe(true);
  });
  it('방을 옮기면 (clear) 모두 풀린다', () => {
    const { cats, cl } = mk();
    cats.a.at = 'sofa';
    cl.take('sofa', cats.a);
    cl.clear();
    expect(cl.holder('sofa')).toBeUndefined();
    expect(cl.keyOf(cats.a)).toBeUndefined();
  });
  it('여러 마리가 여러 가구를 아무렇게나 예약해도 한 가구에 두 마리가 있는 순간이 없다', () => {
    const { cats, cl } = mk();
    const keys = ['box', 'trunk', 'cat_tower', 'cushion', 'sofa'];
    const list = Object.values(cats);
    let seed = 7;
    const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
    for (let i = 0; i < 2000; i++) {
      const c = list[Math.floor(rnd() * list.length)];
      const k = keys[Math.floor(rnd() * keys.length)];
      if (rnd() < 0.2) c.at = null;
      else if (cl.take(k, c)) c.at = k;
      // 자리에 있는 고양이 수: 예약한 고양이만 그 자리에 있다
      for (const key of keys) {
        const holders = list.filter((x) => cl.keyOf(x) === key);
        expect(holders.length).toBeLessThanOrEqual(1);
      }
    }
  });
});

describe('잠자리 자리싸움 (도착하면 둘 중 하나만 남는다)', () => {
  it('자는 고양이가 있으면 newcomer 가 이기든 지든 그 잠자리에는 한 마리만', () => {
    for (const r of [0.1, 0.49, 0.5, 0.9]) {
      const { cats, cl } = mk();
      cats.a.at = 'cushion';
      cl.take('cushion', cats.a);
      cats.b.at = 'cushion'; // 잠자리 앞에 도착
      const out = cl.contest('cushion', cats.b, r);
      expect(out.loser).not.toBeNull();
      expect(out.winner).not.toBe(out.loser);
      expect(cl.holder('cushion')).toBe(out.winner);
      expect(cl.keyOf(out.loser!)).toBeUndefined();
      expect([cats.a, cats.b].filter((c) => cl.keyOf(c) === 'cushion')).toHaveLength(1);
      expect(out.winner).toBe(r < 0.5 ? cats.b : cats.a);
    }
  });
  it('비어 있으면 싸우지 않고 newcomer 가 갖는다', () => {
    const { cats, cl } = mk();
    cats.b.at = 'hammock';
    const out = cl.contest('hammock', cats.b, 0.9);
    expect(out).toEqual({ winner: cats.b, loser: null });
    expect(cl.holder('hammock')).toBe(cats.b);
  });
  it('여러 번 해도 이기는 쪽이 반반쯤', () => {
    let newWins = 0;
    for (let i = 0; i < 1000; i++) {
      const { cats, cl } = mk();
      cats.a.at = cats.b.at = 'sofa';
      cl.take('sofa', cats.a);
      if (cl.contest('sofa', cats.b, (i + 0.5) / 1000).winner === cats.b) newWins++;
    }
    expect(newWins).toBe(500);
  });
});

describe('성격 · 고양이마다 다른 행동 고르기', () => {
  it('성격 입맛대로: 장난꾸러기는 캣휠, 겁쟁이는 숨숨집, 게으름뱅이는 낮잠, 먹보는 조르기, 얌전이는 쉬기를 더 고른다', () => {
    const w = (p: (typeof PERSONALITY_IDS)[number], id: string) => pickWeight(1, id, 1, p, false) / seedJitter(1, id);
    expect(w('playful', 'wheel')).toBeGreaterThan(w('lazy', 'wheel'));
    expect(w('timid', 'hide')).toBeGreaterThan(w('playful', 'hide'));
    expect(w('lazy', 'nap')).toBeGreaterThan(w('playful', 'nap'));
    expect(w('glutton', 'beg')).toBeGreaterThan(w('calm', 'beg'));
    expect(w('calm', 'rest')).toBeGreaterThan(w('playful', 'rest'));
  });
  it('고양이별 흔들림은 0.75 ~ 1.35 · 같은 고양이는 늘 같다 · 고양이마다 다르다', () => {
    const vals = [1, 2, 3, 4].map((s) => seedJitter(s, 'nap'));
    for (const v of vals) expect(v).toBeGreaterThanOrEqual(0.75), expect(v).toBeLessThanOrEqual(1.35);
    expect(seedJitter(2, 'nap')).toBe(vals[1]);
    expect(new Set(vals.map((v) => v.toFixed(3))).size).toBeGreaterThan(1);
  });
  it('방금 다른 고양이가 시작한 행동은 덜 고른다', () => {
    expect(pickWeight(2, 'box', 1, 'timid', true)).toBeCloseTo(pickWeight(2, 'box', 1, 'timid', false) * RECENT_DAMP);
  });
  it('쉬는 틈: 게으름뱅이가 장난꾸러기보다 길다', () => {
    for (const s of [1, 2, 3, 4]) expect(paceOf('lazy', s)).toBeGreaterThan(paceOf('playful', s));
  });
});
