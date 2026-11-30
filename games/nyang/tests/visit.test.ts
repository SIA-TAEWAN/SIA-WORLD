import { describe, expect, it } from 'vitest';
import { kstDay } from '../src/data/balance';
import { RuleError, adopt, levelsOf, needs, newState } from '../src/game/rules';
import { PRAISE_PER_DAY, givePraise, homeCat, homeOf, inboxOf, praiseNotice, seenAfter, type PraiseRec } from '../src/game/visit';

const T = 1767193200 + 330 * 86400 + 9 * 3600;

describe('이웃집 구경 · 칭찬 (game/visit.ts)', () => {
  it('집 모습: 기본 배치 · 기본 무늬 · 고양이 모습만', () => {
    const s = adopt(newState(), 'cheese', 'glutton', '보리', T).state;
    const h = homeOf(s, 'b', '보리언니', 'a', [], T);
    expect(h).toMatchObject({ userId: 'b', nickname: '보리언니', mine: false, praised: false, praiseLeft: PRAISE_PER_DAY, praiseCount: 0 });
    expect(h.layout).toEqual({ items: [{ id: 'desk', x: 0, y: 0 }, { id: 'cushion', x: 3, y: 4 }], wall: 'wall_cream', floor: 'floor_wood', window: 'window_basic', vase: null });
    expect(h.cats).toEqual([{ slot: 1, name: '보리', color: 'cheese', pattern: null, personality: 'glutton', love: 0 }]);
    expect(() => homeOf(newState(), 'b', '', 'a', [], T)).toThrow(new RuleError('no home'));
  });

  it('칭찬: 나는 안 되고, 같은 집은 하루 한 번, 하루 다섯 번까지 — 다음 날 다시', () => {
    let log: PraiseRec[] = [];
    expect(() => givePraise(log, 'a', 'a', true, T)).toThrow('self');
    expect(() => givePraise(log, 'a', 'x', false, T)).toThrow('no home');
    log = givePraise(log, 'a', 'b', true, T);
    expect(() => givePraise(log, 'a', 'b', true, T + 60)).toThrow('already praised');
    for (const u of ['c', 'd', 'e', 'f']) log = givePraise(log, 'a', u, true, T);
    expect(() => givePraise(log, 'a', 'g', true, T)).toThrow('praise limit');
    expect(homeOf(adopt(newState(), 'white', 'calm', '나비', T).state, 'b', '', 'a', log, T)).toMatchObject({ praised: true, praiseLeft: 0, praiseCount: 1 });
    const next = T + 86400;
    expect(kstDay(next)).toBe(kstDay(T) + 1);
    log = givePraise(log, 'a', 'b', true, next);
    expect(log.filter((x) => x.to === 'b')).toHaveLength(2);
  });

  it('받은 칭찬 목록 · 알림 · 다 봤음', () => {
    const log: PraiseRec[] = [
      { from: 'b', to: 'a', day: kstDay(T - 100), at: T - 100 },
      { from: 'c', to: 'a', day: kstDay(T - 5000), at: T - 5000 },
      { from: 'a', to: 'b', day: kstDay(T), at: T },
    ];
    const nick = (id: string) => ({ b: '보리', c: '까미' })[id] ?? '';
    const box = inboxOf(log, 'a', T - 1000, T, nick);
    expect(box).toMatchObject({ now: T, fresh: 1, freshUsers: 1 });
    expect(box.rows.map((r) => [r.userId, r.fresh])).toEqual([['b', true], ['c', false]]);
    expect(praiseNotice(box)).toEqual({ text: '보리 님이 칭찬했어요', visit: 'b', count: 1 });
    expect(praiseNotice(inboxOf(log, 'a', 0, T, nick))).toEqual({ text: '보리 님 외 1명이 칭찬했어요', visit: null, count: 2 });
    expect(praiseNotice(inboxOf(log, 'a', T, T, nick))).toBeNull();
    expect(seenAfter(10, T + 999, T)).toBe(T);
    expect(seenAfter(T, 5, T + 9)).toBe(T);
    expect(seenAfter(0, null, T)).toBe(T);
  });

  it('구경하는 고양이는 돌보기가 모두 채워져 있다 (배고픔 · 감기는 보이지 않는다)', () => {
    const c = homeCat({ slot: 2, name: '쿠키', color: 'gray', pattern: null, personality: 'playful', love: 500 }, T);
    expect(needs(c, T + 3600)).toEqual({ food: false, water: false, litter: false, mood: false, sick: false });
    expect(levelsOf(c, T).sick).toBe(false);
  });
});
