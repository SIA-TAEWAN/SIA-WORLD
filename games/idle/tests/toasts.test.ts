import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LAST_MS, SHORT_MS, makeToasts } from '../src/ui/toasts';

describe('알림이 차례로 보인다', () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });
  const setup = () => {
    const seen: string[] = [];
    let on = false;
    const q = makeToasts({ show: (h) => { seen.push(h); on = true; }, hide: () => { on = false; } });
    return { q, seen, shown: () => on };
  };
  it('하나뿐이면 바로 뜨고 LAST_MS 뒤에 사라진다', () => {
    const { q, seen, shown } = setup();
    q.push('장비 획득');
    expect(seen).toEqual(['장비 획득']);
    vi.advanceTimersByTime(LAST_MS - 1);
    expect(shown()).toBe(true);
    vi.advanceTimersByTime(1);
    expect(shown()).toBe(false);
  });
  it('겹쳐 오면 덮지 않고 차례로: 앞의 것을 SHORT_MS 는 보여 준다', () => {
    const { q, seen, shown } = setup();
    q.push('장비 획득');
    q.push('해피코인 +1');
    q.push('가방이 가득');
    expect(seen).toEqual(['장비 획득']);
    expect(q.size()).toBe(2);
    vi.advanceTimersByTime(SHORT_MS);
    expect(seen).toEqual(['장비 획득', '해피코인 +1']);
    vi.advanceTimersByTime(SHORT_MS);
    expect(seen).toEqual(['장비 획득', '해피코인 +1', '가방이 가득']);
    vi.advanceTimersByTime(LAST_MS);
    expect(shown()).toBe(false);
    expect(seen.length).toBe(3);
  });
  it('앞의 것이 충분히 보인 뒤에 온 것은 바로 바뀐다', () => {
    const { q, seen } = setup();
    q.push('a');
    vi.advanceTimersByTime(SHORT_MS + 100);
    q.push('b');
    expect(seen).toEqual(['a', 'b']);
    // b 도 제 시간을 다 채운다
    vi.advanceTimersByTime(LAST_MS - 1);
    expect(seen).toEqual(['a', 'b']);
  });
  it('같은 알림은 쌓지 않는다 · 사라진 뒤에는 다시 뜬다', () => {
    const { q, seen } = setup();
    q.push('골드가 모자라요');
    q.push('골드가 모자라요');
    q.push('b');
    q.push('b');
    expect(q.size()).toBe(1);
    vi.advanceTimersByTime(SHORT_MS + LAST_MS);
    q.push('골드가 모자라요');
    expect(seen).toEqual(['골드가 모자라요', 'b', '골드가 모자라요']);
  });
  it('너무 밀리면 오래 기다린 것부터 버린다', () => {
    const { q, seen } = setup();
    for (let i = 0; i < 10; i++) q.push('n' + i);
    expect(q.size()).toBe(4);
    vi.advanceTimersByTime(SHORT_MS * 10 + LAST_MS);
    expect(seen).toEqual(['n0', 'n6', 'n7', 'n8', 'n9']);
  });
});
