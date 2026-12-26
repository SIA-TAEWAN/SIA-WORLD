import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { spaced } from '../src/net/spaced';

describe('간격을 두고 다시 하기 (spaced) — 차단 목록 다시 읽기', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('처음에는 바로, 간격 안에 또 부르면 남은 시간 뒤에 한 번만', () => {
    const run = vi.fn();
    const go = spaced(run, 30_000);
    go();
    expect(run).toHaveBeenCalledTimes(1);
    // 10초 뒤 · 20초 뒤에 또 부른다 (탭을 떠났다 돌아왔다) → 버리지 않고 30초가 되는 때 한 번
    vi.advanceTimersByTime(10_000);
    go();
    vi.advanceTimersByTime(10_000);
    go();
    expect(run).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(9_999);
    expect(run).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(1);
    expect(run).toHaveBeenCalledTimes(2);
    // 그 뒤로 아무도 부르지 않으면 더 하지 않는다
    vi.advanceTimersByTime(120_000);
    expect(run).toHaveBeenCalledTimes(2);
  });

  it('간격이 지난 뒤에 부르면 바로 한다', () => {
    const run = vi.fn();
    const go = spaced(run, 30_000);
    go();
    vi.advanceTimersByTime(30_000);
    go();
    expect(run).toHaveBeenCalledTimes(2);
  });

  it('예약해 둔 것이 돈 뒤에는 그때부터 다시 간격을 잰다', () => {
    const run = vi.fn();
    const go = spaced(run, 30_000);
    go(); // 0초
    vi.advanceTimersByTime(20_000);
    go(); // 30초에 예약
    vi.advanceTimersByTime(10_000);
    expect(run).toHaveBeenCalledTimes(2);
    vi.advanceTimersByTime(5_000);
    go(); // 35초 — 마지막(30초)에서 5초 → 60초에 예약
    vi.advanceTimersByTime(24_999);
    expect(run).toHaveBeenCalledTimes(2);
    vi.advanceTimersByTime(1);
    expect(run).toHaveBeenCalledTimes(3);
  });

  it('앞의 것이 실패해 가진 것이 없으면(ok = false) 간격 없이 바로 다시 한다', () => {
    const run = vi.fn();
    let ok = false;
    const go = spaced(run, 30_000, () => ok);
    go();
    vi.advanceTimersByTime(1_000);
    go();
    expect(run).toHaveBeenCalledTimes(2);
    // 읽고 난 뒤에는 간격을 둔다
    ok = true;
    vi.advanceTimersByTime(1_000);
    go();
    expect(run).toHaveBeenCalledTimes(2);
    vi.advanceTimersByTime(29_000);
    expect(run).toHaveBeenCalledTimes(3);
  });
});
