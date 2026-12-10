import { describe, expect, it } from 'vitest';
import { emptyProfile } from '../src/game/progress';
import { TIPS_KEY, TURNS_WARN, hudTurns, isNewbie, tipFor, tipMemory } from '../src/ui/tips';
import { createRun, type SimEvent } from '../src/sim';
import { cfgOf, foe, hero } from './helpers';

/** 처음 하는 사람 안내 (화면만): 말풍선 · HUD 턴 글 · 첫 판 판정 */
describe('HUD 턴 글', () => {
  it('별 기준 턴 안이면 턴과 ★기준을 함께, 넘으면 턴만 (빨갛게 하지 않음)', () => {
    expect(hudTurns(0, 18, 40)).toEqual({ text: '턴 0 · ★18턴 안', warn: false });
    expect(hudTurns(17, 18, 40)).toEqual({ text: '턴 17 · ★18턴 안', warn: false });
    expect(hudTurns(18, 18, 40)).toEqual({ text: '턴 18', warn: false });
    expect(hudTurns(25, 18, 40)).toEqual({ text: '턴 25', warn: false });
  });

  it(`상한이 ${TURNS_WARN}턴 남으면 '남은 턴' 경고`, () => {
    expect(hudTurns(30, 18, 40)).toEqual({ text: '남은 턴 10', warn: true });
    expect(hudTurns(39, 18, 40)).toEqual({ text: '남은 턴 1', warn: true });
    expect(hudTurns(29, 18, 40).warn).toBe(false);
  });

  it('끝없는 탑(par 0)은 턴/상한', () => {
    expect(hudTurns(12, 0, 200)).toEqual({ text: '턴 12/200', warn: false });
    expect(hudTurns(195, 0, 200)).toEqual({ text: '남은 턴 5', warn: true });
  });
});

describe('말풍선', () => {
  const mem = () => {
    const box = new Map<string, string>();
    return { box, store: { getItem: (k: string) => box.get(k) ?? null, setItem: (k: string, v: string) => void box.set(k, v) } };
  };

  it('한 번 본 말풍선은 저장돼 다시 뜨지 않는다 · 깨진 값은 무시', () => {
    const { box, store } = mem();
    const a = tipMemory(store);
    expect(a.has('wall')).toBe(false);
    a.mark('wall');
    expect(JSON.parse(box.get(TIPS_KEY)!)).toEqual(['wall']);
    expect(tipMemory(store).has('wall')).toBe(true);
    box.set(TIPS_KEY, '{oops');
    expect(tipMemory(store).has('wall')).toBe(false);
  });

  it('벽 튕김 · 우정 콤보 · 세 번째 발부터 빨리 가기 · 필살기 준비', () => {
    const s = createRun(cfgOf([hero('rat'), hero('ox')], [[foe(320, 200)]]));
    const none = () => false;
    const wall: SimEvent = { t: 'wall', x: 0, y: 0, n: 1 };
    expect(tipFor([wall], s, none)).toBe('wall');
    expect(tipFor([wall], s, (id) => id === 'wall')).toBe(null);
    expect(tipFor([{ t: 'combo', hero: 0, kind: 'laser', x: 0, y: 0, r: 0, lines: [], targets: [] } as unknown as SimEvent], s, none)).toBe('combo');
    const shot: SimEvent = { t: 'shot', hero: 0, a: 0, p: 50 };
    expect(tipFor([shot], s, none)).toBe(null);
    expect(tipFor([shot], { ...s, turn: 3 }, none)).toBe('fast');
    // 필살기 게이지가 찼을 때 (조준 차례)
    const full = { ...s, heroes: s.heroes.map((h) => ({ ...h, charge: h.chargeMax })) };
    expect(tipFor([], full, none)).toBe('special');
  });
});

describe('첫 판', () => {
  it('1-1 을 깨지 않았으면 처음 하는 사람', () => {
    expect(isNewbie(emptyProfile())).toBe(true);
    expect(isNewbie({ ...emptyProfile(), stages: { '1-1': 1 } })).toBe(false);
  });
});
