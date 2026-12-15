import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createOwedClaimer, OWED_EVERY_MS, OWED_MAX_MISS, type OwedResult } from '../src/net/owed.ts';

// 다 깬 뒤 밀린 코인 받기: _grant_sia_coin 의 15초 규칙(모든 게임 공통)을 오래 막지 않게 드물게 · 보일 때만
describe('밀린 코인 받기 간격 (net/owed.ts)', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());
  const setup = (answers: OwedResult[], st = { ready: true, visible: true }) => {
    let i = 0;
    const claim = vi.fn(async () => answers[Math.min(i++, answers.length - 1)]);
    const c = createOwedClaimer({ claim, ready: () => st.ready, visible: () => st.visible, onResult: () => {}, now: () => Date.now() });
    return { c, claim, st };
  };
  it('15초 규칙을 거의 비워 두게 60초 이상 간격 · 두 번 못 받으면 멈춤', () => {
    expect(OWED_EVERY_MS).toBeGreaterThanOrEqual(60_000);
    expect(OWED_MAX_MISS).toBeLessThanOrEqual(2);
  });
  it('kick 하면 바로 하나, 그 뒤 60초마다, owed 0 이면 멈춤', async () => {
    const { c, claim } = setup([{ paid: true, owed: 2, siaCoins: 1 }, { paid: true, owed: 1, siaCoins: 2 }, { paid: true, owed: 0, siaCoins: 3 }]);
    c.kick();
    await vi.advanceTimersByTimeAsync(0);
    expect(claim).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(OWED_EVERY_MS - 1000);
    expect(claim).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1000);
    expect(claim).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(OWED_EVERY_MS * 5);
    expect(claim).toHaveBeenCalledTimes(3);
  });
  it('두 번 연달아 못 받으면 멈춤', async () => {
    const { c, claim } = setup([{ paid: false, owed: 5, siaCoins: 0 }]);
    c.kick();
    await vi.advanceTimersByTimeAsync(OWED_EVERY_MS * 10);
    expect(claim).toHaveBeenCalledTimes(OWED_MAX_MISS);
  });
  it('가려진 동안 · 홈이 아니면 부르지 않고, 다시 kick 해도 60초 간격은 지킨다', async () => {
    const { c, claim, st } = setup([{ paid: true, owed: 5, siaCoins: 0 }], { ready: true, visible: false });
    c.kick();
    await vi.advanceTimersByTimeAsync(OWED_EVERY_MS * 3);
    expect(claim).toHaveBeenCalledTimes(0);
    st.visible = true;
    c.kick();
    await vi.advanceTimersByTimeAsync(0);
    expect(claim).toHaveBeenCalledTimes(1);
    c.stop();
    c.kick(); // 바로 다시 보여도 60초 전에는 안 부른다
    await vi.advanceTimersByTimeAsync(1000);
    expect(claim).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(OWED_EVERY_MS);
    expect(claim).toHaveBeenCalledTimes(2);
    st.ready = false;
    await vi.advanceTimersByTimeAsync(OWED_EVERY_MS * 3);
    expect(claim).toHaveBeenCalledTimes(2);
  });
});
