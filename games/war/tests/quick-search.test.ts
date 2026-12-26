import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError, type QuickAnswer, type QuickPair } from '../src/net/api.ts';
import { QUICK_GIVE_UP_MS, QUICK_LOST_MS, QUICK_MEET_MS, QUICK_POLL_MS, RATE_RECHECK_MS, createQuickSearch, settledResult, type QuickEnd } from '../src/net/quick.ts';
import { QUICK_HOLD_MS, QUICK_STALE_MS } from '../../../supabase/functions/_shared/quick.ts';

type Call = { how?: 'stop' | 'rest'; drop?: string | null };
const WAIT = (waited = 0): QuickAnswer => ({ state: 'wait', waited, mine: 1000 });
const PAIR = (code: string, opened = false): QuickAnswer => ({ state: 'pair', waited: 0, mine: 1000, pair: { code, peer: 'peer', name: '상대', rating: 1010, seat: 1, opened } });

/** 가짜 서버: 부른 것을 적고, 답은 차례로 내준다 (함수면 그때 정한다 · 약속이면 늦게 온다) */
function harness() {
  const calls: Call[] = [];
  const answers: (QuickAnswer | null | Error | Promise<QuickAnswer | null> | ((c: Call) => QuickAnswer | null))[] = [];
  let fallback: QuickAnswer | null = WAIT();
  const log: string[] = [];
  const pairs: QuickPair[] = [];
  const ends: QuickEnd[] = [];
  const s = createQuickSearch(async (_ver, o = {}) => {
    calls.push(o);
    if (o.how) return { state: 'none', waited: 0, mine: 1000 };
    const a = answers.length ? answers.shift()! : fallback;
    if (a instanceof Error) throw a;
    return typeof a === 'function' ? a(o) : a;
  }, 701, {
    onWait: (ms) => log.push(`wait ${ms}`),
    onPair: (p) => { log.push(`pair ${p.code}`); pairs.push(p); },
    onUnpair: () => log.push('unpair'),
    onEnd: (why) => { log.push(`end ${why}`); ends.push(why); },
  });
  return { s, calls, answers, log, pairs, ends, set fallback(v: QuickAnswer | null) { fallback = v; } };
}
/** 걸려 있는 답을 모두 흘려보낸다 */
const flush = async () => { for (let i = 0; i < 12; i++) await Promise.resolve(); };
const tick = async (ms: number) => { await vi.advanceTimersByTimeAsync(ms); await flush(); };

beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(1_000_000); });
afterEach(() => { vi.useRealTimers(); });

describe('빠른 대전 찾기 제어기', () => {
  it('시작하면 예전 줄을 닫고(stop) 바로 한 걸음, 그 뒤로는 2초마다', async () => {
    const h = harness();
    h.s.start();
    await flush();
    expect(h.calls).toEqual([{ how: 'stop' }, {}]);
    expect(h.log).toEqual(['wait 0']);
    await tick(QUICK_POLL_MS - 1);
    expect(h.calls).toHaveLength(2);
    await tick(1);
    expect(h.calls).toHaveLength(3);
    await tick(QUICK_POLL_MS * 3);
    expect(h.calls).toHaveLength(6);
    expect(h.s.phase()).toBe('seek');
  });

  it('짝은 한 번만 알리고, 만나는 동안에도 계속 묻는다', async () => {
    const h = harness();
    h.answers.push(WAIT(), PAIR('room1'));
    h.fallback = PAIR('room1');
    h.s.start();
    await flush();
    await tick(QUICK_POLL_MS * 3);
    expect(h.log).toEqual(['wait 0', 'pair room1']);
    expect(h.calls.filter((c) => !c.how)).toHaveLength(4);
    expect(h.s.pair()?.code).toBe('room1');
  });

  it('판이 시작되면 그만 묻는다 · 그 뒤의 다른 상대 찾기는 새 찾기다', async () => {
    const h = harness();
    h.answers.push(PAIR('room1'));
    h.s.start();
    await flush();
    h.s.started();
    await tick(QUICK_POLL_MS * 5);
    expect(h.s.phase()).toBe('play');
    expect(h.calls).toEqual([{ how: 'stop' }, {}]);
    expect(h.log).toEqual(['pair room1']);
    // 판이 끝난 뒤
    h.s.start();
    await flush();
    expect(h.calls.slice(2)).toEqual([{ how: 'stop' }, {}]);
    expect(h.s.phase()).toBe('seek');
  });

  it('짝이 풀리면 방에서 나오고 계속 찾는다 · 다른 짝이 오면 그 방으로', async () => {
    const h = harness();
    h.answers.push(PAIR('room1'), WAIT(4000), PAIR('room2'), PAIR('room3'));
    h.s.start();
    await flush();
    await tick(QUICK_POLL_MS * 3);
    expect(h.log).toEqual(['pair room1', 'unpair', 'wait 4000', 'pair room2', 'unpair', 'pair room3']);
  });

  it('만남이 12초를 넘기면 못 만났다고 알리고(drop) 다시 찾는다', async () => {
    const h = harness();
    h.fallback = PAIR('room1');
    h.s.start();
    await flush();
    await tick(QUICK_MEET_MS - QUICK_POLL_MS);
    expect(h.log).toEqual(['pair room1']);
    expect(h.calls.some((c) => c.drop)).toBe(false);
    // 12초째 답에서 포기한다 → 바로 drop 을 실어 한 번 더
    h.answers.push(PAIR('room1'), (c) => (c.drop === 'room1' ? WAIT(14000) : PAIR('room1')));
    await tick(QUICK_POLL_MS);
    expect(h.log).toEqual(['pair room1', 'unpair', 'wait 14000']);
    expect(h.calls.at(-1)).toEqual({ drop: 'room1' });
    // 서버가 들은 뒤에는 drop 을 다시 싣지 않는다
    h.fallback = WAIT(16000);
    await tick(QUICK_POLL_MS);
    expect(h.calls.at(-1)).toEqual({});
  });

  it('포기한 방을 늦게 다시 말해도 들어가지 않는다 · drop 은 답을 받을 때까지 싣는다', async () => {
    const h = harness();
    h.answers.push(PAIR('room1'));
    h.s.start();
    await flush();
    h.s.fail('room1');
    // 통신 실패 → 다음에 다시 싣는다. 그다음 답이 아직 그 방이어도 무시
    h.answers.push(null, PAIR('room1'), WAIT(9000));
    await flush();
    expect(h.calls.at(-1)).toEqual({ drop: 'room1' });
    await tick(QUICK_POLL_MS);
    expect(h.calls.at(-1)).toEqual({ drop: 'room1' });
    await tick(QUICK_POLL_MS);
    expect(h.calls.at(-1)).toEqual({});
    expect(h.log.filter((l) => l.startsWith('pair'))).toEqual(['pair room1']);
    expect(h.log.at(-1)).toBe('wait 9000');
  });

  it('화면이 다른 방을 못 만났다고 해도 지금 짝은 그대로다', async () => {
    const h = harness();
    h.answers.push(PAIR('room1'));
    h.s.start();
    await flush();
    h.s.fail('other');
    await flush();
    expect(h.s.pair()?.code).toBe('room1');
    expect(h.calls.some((c) => c.drop)).toBe(false);
  });

  it('그만 찾기: 방에서 먼저 나오고 서버 줄을 닫는다 · 늦게 온 답은 버린다', async () => {
    const h = harness();
    h.answers.push(PAIR('room1'));
    h.s.start();
    await flush();
    let late!: (a: QuickAnswer) => void;
    h.answers.push(new Promise<QuickAnswer | null>((r) => { late = r; }));
    await tick(QUICK_POLL_MS);
    const done = h.s.stop();
    expect(h.log).toEqual(['pair room1', 'unpair']);
    expect(h.s.phase()).toBe('idle');
    late(PAIR('room9'));
    await done;
    expect(h.calls.at(-1)).toEqual({ how: 'stop' });
    await tick(QUICK_POLL_MS * 4);
    expect(h.log).toEqual(['pair room1', 'unpair']);
    expect(h.calls.at(-1)).toEqual({ how: 'stop' });
  });

  it('쉬기: 가린 동안에는 묻지 않고, 쉰다는 것이 앞서 보낸 걸음 뒤에 간다 · 돌아오면 바로 묻는다', async () => {
    const h = harness();
    h.s.start();
    await flush();
    let late!: (a: QuickAnswer) => void;
    h.answers.push(new Promise<QuickAnswer | null>((r) => { late = r; }));
    await tick(QUICK_POLL_MS);
    const before = h.calls.length;
    h.s.rest();
    await flush();
    // 앞 걸음의 답이 오기 전에는 쉬기를 보내지 않는다 (서버에 뒤바뀌어 닿지 않게)
    expect(h.calls).toHaveLength(before);
    late(PAIR('room1'));
    await flush();
    expect(h.calls.at(-1)).toEqual({ how: 'rest' });
    // 쉬는 중에 온 짝은 알리지 않는다
    expect(h.log.some((l) => l.startsWith('pair'))).toBe(false);
    await tick(QUICK_POLL_MS * 5);
    expect(h.calls.at(-1)).toEqual({ how: 'rest' });
    expect(h.s.phase()).toBe('rest');
    h.s.resume();
    await flush();
    expect(h.calls.at(-1)).toEqual({});
    expect(h.s.phase()).toBe('seek');
  });

  it('만나는 중에 가렸다 돌아오면: 버린 짝을 첫 걸음에 알리고, 서버가 그 짝을 다시 말해도 들어가지 않는다', async () => {
    const h = harness();
    h.fallback = PAIR('room1');
    h.s.start();
    await flush();
    expect(h.log).toEqual(['pair room1']);
    h.s.rest();
    await flush();
    expect(h.log).toEqual(['pair room1', 'unpair']);
    // 상대가 그사이 판을 열었으면 서버는 쉬기로 그 짝을 풀지 않는다 → 돌아온 사람에게 떠난 방을 다시 말한다
    h.fallback = PAIR('room1', true);
    const n = h.calls.length;
    h.s.resume();
    await flush();
    expect(h.calls[n]).toEqual({ drop: 'room1' });
    await tick(QUICK_POLL_MS * 2);
    expect(h.log.filter((x) => x === 'pair room1')).toHaveLength(1);
    expect(h.s.pair()).toBeNull();
    // 새 짝에는 들어간다
    h.fallback = PAIR('room2');
    await tick(QUICK_POLL_MS);
    expect(h.log.at(-1)).toBe('pair room2');
  });

  it('만나는 중에 가리면 방에서 나온다', async () => {
    const h = harness();
    h.answers.push(PAIR('room1'));
    h.s.start();
    await flush();
    h.s.rest();
    await flush();
    expect(h.log).toEqual(['pair room1', 'unpair']);
    expect(h.calls.at(-1)).toEqual({ how: 'rest' });
  });

  it('여러 번 못 만나 서버가 끝내면 줄을 다시 닫지 않고 끝난다', async () => {
    const h = harness();
    h.answers.push({ state: 'none', why: 'meet', waited: 0, mine: 1000 });
    h.s.start();
    await flush();
    expect(h.ends).toEqual(['meet']);
    expect(h.calls).toEqual([{ how: 'stop' }, {}]);
    await tick(QUICK_POLL_MS * 3);
    expect(h.calls).toHaveLength(2);
  });

  it('3분 동안 못 찾으면 그만둔다 (쉬다 돌아오면 다시 센다)', async () => {
    const h = harness();
    h.s.start();
    await flush();
    await tick(QUICK_GIVE_UP_MS - QUICK_POLL_MS * 2);
    expect(h.ends).toEqual([]);
    h.s.rest();
    await flush();
    h.s.resume();
    await flush();
    await tick(QUICK_GIVE_UP_MS - QUICK_POLL_MS * 2);
    expect(h.ends).toEqual([]);
    await tick(QUICK_POLL_MS * 3);
    expect(h.ends).toEqual(['giveup']);
    expect(h.calls.at(-1)).toEqual({ how: 'stop' });
    expect(h.s.phase()).toBe('idle');
  });

  it('게임이 닫혔으면 끝난다 · 서버 답이 20초 없으면 끝난다', async () => {
    const a = harness();
    a.answers.push(new ApiError('game closed'));
    a.s.start();
    await flush();
    expect(a.ends).toEqual(['closed']);

    const b = harness();
    b.answers.push(new ApiError('need login'));
    b.s.start();
    await flush();
    expect(b.ends).toEqual(['refused']);

    const c = harness();
    c.fallback = null;
    c.s.start();
    await flush();
    await tick(QUICK_LOST_MS - QUICK_POLL_MS);
    expect(c.ends).toEqual([]);
    await tick(QUICK_POLL_MS * 2);
    expect(c.ends).toEqual(['lost']);
  });

  it("서버가 'old rules' 로 거절하면 (이 탭이 옛 판본) 'old' 로 끝난다", async () => {
    const h = harness();
    h.answers.push(new ApiError('old rules'));
    h.s.start();
    await flush();
    expect(h.ends).toEqual(['old']);
    expect(h.s.phase()).toBe('idle');
    await tick(QUICK_POLL_MS * 3);
    expect(h.calls.filter((c) => !c.how)).toHaveLength(1);
  });

  it('찾는 중에 start 를 또 불러도 줄을 다시 닫지 않는다', async () => {
    const h = harness();
    h.s.start();
    await flush();
    h.s.start();
    await flush();
    expect(h.calls.filter((c) => c.how === 'stop')).toHaveLength(1);
  });

  it('숫자: 두 번 놓쳐도 줄이 살아 있고, 서버가 짝을 붙드는 동안보다 먼저 포기한다', () => {
    expect(QUICK_POLL_MS * 3).toBeLessThan(QUICK_STALE_MS);
    expect(QUICK_MEET_MS + QUICK_POLL_MS * 2).toBeLessThan(QUICK_HOLD_MS);
  });
});

describe('빠른 대전 결과 다시 묻기 (settledResult)', () => {
  type R = { pending?: boolean; error?: string; n: number };
  /** 답을 차례로 내주는 가짜 보내기 + 잔 시간 기록 */
  const run = (answers: (R | null | Error)[], alive: () => boolean = () => true) => {
    const slept: number[] = [];
    let sent = 0;
    const p = settledResult<R>(async () => {
      const a = answers[sent++] ?? null;
      if (a instanceof Error) throw a;
      return a;
    }, alive, RATE_RECHECK_MS, async (ms) => { slept.push(ms); });
    return { p, slept, sent: () => sent };
  };

  it('기다리는 중이면 더 묻고, 기록된 답이 오면 그것을 돌려준다', async () => {
    const a = run([{ pending: true, n: 1 }, { pending: false, n: 2 }]);
    expect(await a.p).toEqual({ pending: false, n: 2 });
    expect(a.sent()).toBe(2);
    expect(a.slept).toEqual([...RATE_RECHECK_MS]);

    // 첫 물음에 기록돼 있으면 한 번만 묻는다
    const b = run([{ n: 7 }]);
    expect(await b.p).toEqual({ n: 7 });
    expect(b.sent()).toBe(1);
    expect(b.slept).toEqual([RATE_RECHECK_MS[0]]);
  });

  it('끝내 기다리는 중 · 거절 · 못 보냄이면 null (창은 처음 그대로 둔다)', async () => {
    const a = run([{ pending: true, n: 1 }, { pending: true, n: 2 }, { n: 3 }]);
    expect(await a.p).toBeNull();
    expect(a.sent()).toBe(RATE_RECHECK_MS.length);
    expect(await run([{ error: 'no game', n: 1 }, null]).p).toBeNull();
    expect(await run([new Error('net'), new Error('net')]).p).toBeNull();
  });

  it('창을 닫았으면 더 묻지 않는다 — 보내는 사이 닫혀도 답을 버린다', async () => {
    const a = run([{ n: 1 }], () => false);
    expect(await a.p).toBeNull();
    expect(a.sent()).toBe(0);

    let open = true;
    const slept: number[] = [];
    const p = settledResult<R>(async () => { open = false; return { n: 1 }; }, () => open, RATE_RECHECK_MS, async (ms) => { slept.push(ms); });
    expect(await p).toBeNull();
    expect(slept).toEqual([RATE_RECHECK_MS[0]]);
  });
});
