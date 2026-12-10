import { describe, expect, it } from 'vitest';
import { HIT_LOSS, addFinish, adviceLines, finishCount, isBeginner } from '../src/game/coach';

const mem = () => {
  const m = new Map<string, string>();
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) };
};
const none = { hurdle: 0, banana: 0, log: 0, bar: 0 };

describe('처음 온 사람', () => {
  it('완주 전에는 초보, 한 번 완주하거나 서버 기록이 있으면 아님', () => {
    const s = mem();
    expect(isBeginner('u', null, s)).toBe(true);
    expect(isBeginner('u', 31000, s)).toBe(false);
    addFinish('u', s);
    expect(finishCount('u', s)).toBe(1);
    expect(isBeginner('u', null, s)).toBe(false);
    expect(isBeginner('v', null, s)).toBe(true);
  });
});

describe('결과 화면의 왜 줄', () => {
  it('깔끔하게 완주하면 없음, 실격도 없음', () => {
    expect(adviceLines('finish', none, 300)).toEqual([]);
    expect(adviceLines('foul', { ...none, bar: 3 }, null)).toEqual([]);
  });
  it('넘어진 횟수 · 잃은 시간 · 가장 많이 걸린 것의 요령', () => {
    const lines = adviceLines('finish', { hurdle: 1, banana: 0, log: 0, bar: 2 }, 400);
    const loss = HIT_LOSS.hurdle + 2 * HIT_LOSS.bar;
    expect(lines).toEqual([`💥 넘어짐 3번 · 약 ${loss.toFixed(1)}초 손해`, expect.stringContaining('슬라이딩')]);
  });
  it('같은 횟수면 막대 요령이 먼저', () => {
    expect(adviceLines('finish', { hurdle: 1, banana: 0, log: 0, bar: 1 }, 300)[1]).toContain('막대');
    expect(adviceLines('finish', { hurdle: 2, banana: 0, log: 0, bar: 1 }, 300)[1]).toContain('허들');
  });
  it('늦은 출발 · 미완주 이유', () => {
    const lines = adviceLines('dnf', none, 3100);
    expect(lines[0]).toContain('15초');
    expect(lines[1]).toContain('3.1초 늦었어요');
  });
});
