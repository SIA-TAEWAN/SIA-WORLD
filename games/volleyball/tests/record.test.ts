import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { MatchResult, MatchSetup } from '../src/match/game';
import type { SaveResult, VolleyApi } from '../src/net/api';
import { MatchRecorder, settlePending, type PendingEntry, type PendingStore } from '../src/net/record';
import type { Part } from '../../../supabase/functions/_shared/volleyball/verify.ts';

const setup = (mySide: 0 | 1, matchId: string | null = 'm1'): MatchSetup => ({
  mode: 'online', mySide, seed: 1, bg: 0, matchNo: 1234, startAt: 0, ...(matchId ? { matchId } : {}),
  fighters: [{ id: 'L', name: 'L', char: 'tiger', ai: false }, { id: 'R', name: 'R', char: 'pig', ai: false }],
});
const result = (mySide: 0 | 1, score: [number, number], winner: 0 | 1, reason: 'normal' | 'leave' = 'normal', leaver?: 0 | 1): MatchResult => ({ setup: setup(mySide), score, winner, reason, leaver });
const part = (side: 0 | 1): Part =>
  side === 0 ? { v: 1, side: 0, end: 600, inp: [0, 0], sw: [], pk: [] } : { v: 1, side: 1, end: 600, pk: [], sn: [] };

/** 부른 것을 적어 두는 가짜 서버 */
function fakeApi(over: Partial<VolleyApi> = {}) {
  const calls: string[] = [];
  const api: VolleyApi = {
    kind: 'supabase',
    channel: () => {
      throw new Error('쓰지 않음');
    },
    async syncClock() {},
    async open(room, opp, char) {
      calls.push(`open ${room} ${opp} ${char}`);
      return { match: 'm1', no: 1, seed: 7 };
    },
    async join(m, char) {
      calls.push(`join ${m} ${char}`);
      return { seed: 7, no: 1 };
    },
    async submit(m, p) {
      calls.push(`submit ${m} ${p.side}`);
      return { status: 'done', wins: 4, losses: 2 };
    },
    async settle(m) {
      calls.push(`settle ${m}`);
      return { status: 'done', wins: 4, losses: 2 };
    },
    async h2h() {
      return null;
    },
    async myRecord() {
      calls.push('myRecord');
      return { wins: 1, losses: 1 };
    },
    ...over,
  };
  return { api, calls };
}

describe('결과 저장 순서 (서버가 다시 돌려 보는 방식)', () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  it('상대(오른쪽): 경기 시작 때 서버가 연 경기에 들어가고(join), 끝나면 내 몫을 올린다', async () => {
    const { api, calls } = fakeApi();
    const rec = new MatchRecorder(api, setup(1));
    const out = await rec.finish(result(1, [3, 2], 0), part(1));
    expect(calls).toEqual(['join m1 pig', 'submit m1 1']);
    expect(out).toEqual({ state: 'saved', wins: 4, losses: 2 });
  });

  it('방장(왼쪽): 경기는 이미 열었으므로(room.start) 끝나면 몫만 올린다', async () => {
    const { api, calls } = fakeApi();
    expect(await new MatchRecorder(api, setup(0)).finish(result(0, [3, 2], 0), part(0))).toEqual({ state: 'saved', wins: 4, losses: 2 });
    expect(calls).toEqual(['submit m1 0']);
  });

  it("내 몫이 먼저라 'waiting'이면 잠깐씩 기다리며 기록됐는지 물어본다", async () => {
    let n = 0;
    const { api, calls } = fakeApi({
      async submit() {
        return { status: 'waiting' };
      },
      async settle(m): Promise<SaveResult> {
        calls.push(`settle ${m}`);
        return ++n < 2 ? { status: 'waiting' } : { status: 'done', wins: 2, losses: 0 };
      },
    });
    const p = new MatchRecorder(api, setup(0)).finish(result(0, [3, 1], 0), part(0));
    await vi.advanceTimersByTimeAsync(4100);
    expect(await p).toEqual({ state: 'saved', wins: 2, losses: 0 });
    expect(calls).toEqual(['settle m1', 'settle m1']);
  });

  it('상대 몫이 끝내 없으면 기다리는 중으로 알리고, 확인할 경기로 적어 둔다', async () => {
    const store = memStore();
    const { api } = fakeApi({
      async submit() {
        return { status: 'waiting' };
      },
      async settle() {
        return { status: 'waiting' };
      },
    });
    const p = new MatchRecorder(api, setup(0), { store }).finish(result(0, [3, 1], 0), part(0));
    await vi.advanceTimersByTimeAsync(12100);
    expect(await p).toEqual({ state: 'waiting' });
    expect(store.list.map((e) => e.id)).toEqual(['m1']);
  });

  it('방장이 경기를 열 때 하루 한도 · 잠긴 캐릭터로 거절됐으면 그렇게 알린다 (올리지 않는다)', async () => {
    const { api, calls } = fakeApi();
    expect(await new MatchRecorder(api, setup(0, null), { openError: 'daily limit' }).finish(result(0, [3, 1], 0), part(0))).toEqual({ state: 'limit' });
    expect(await new MatchRecorder(api, setup(0, null), { openError: 'locked character' }).finish(result(0, [3, 1], 0), part(0))).toEqual({ state: 'locked' });
    expect(calls).toEqual([]);
  });

  it('상대: 들어가기(join)가 거절되면 기록되지 않는다고 알린다. 통신 실패면 잠깐 뒤 한 번 더', async () => {
    let n = 0;
    const { api, calls } = fakeApi({
      async join(m) {
        calls.push(`join ${m}`);
        return ++n < 2 ? null : { error: 'locked character' };
      },
    });
    const p = new MatchRecorder(api, setup(1)).finish(result(1, [3, 1], 0), part(1));
    await vi.advanceTimersByTimeAsync(3000);
    expect(await p).toEqual({ state: 'locked' });
    expect(calls).toEqual(['join m1', 'join m1']);
  });

  it('서버가 연 경기가 아니면(id 없음) 올리지 않고 실패로만 알린다', async () => {
    const { api, calls } = fakeApi();
    expect(await new MatchRecorder(api, setup(1, null)).finish(result(1, [3, 1], 0), part(1))).toEqual({ state: 'failed' });
    expect(calls).toEqual([]);
  });

  it('서버 확인이 맞지 않으면(void) 기록되지 않았다고 알리고 내 전적만 읽는다', async () => {
    const { api, calls } = fakeApi({
      async submit() {
        return { status: 'void' };
      },
    });
    expect(await new MatchRecorder(api, setup(0)).finish(result(0, [3, 1], 0), part(0))).toEqual({ state: 'void', wins: 1, losses: 1 });
    expect(calls).toEqual(['myRecord']);
  });

  it('내가 나간 경기: 내 몫(나갔다는 알림)을 올리고 기다리지 않는다', async () => {
    const { api, calls } = fakeApi({
      async submit(m, p) {
        calls.push(`submit ${m} ${p.side} left=${p.left}`);
        return { status: 'done', wins: 0, losses: 1 };
      },
    });
    const out = await new MatchRecorder(api, setup(1)).finish({ reason: 'leave', leaver: 1 }, { ...part(1), left: 300, oppWins: true });
    expect(out).toEqual({ state: 'left' });
    expect(calls).toEqual(['join m1 pig', 'submit m1 1 left=300']);
  });

  it('빠졌지만 나갔다고 알리지 않은 몫(taken 만 받음): 나간 경기로 치지 않고 서버 결과를 기다린다 (무효면 무효로 보인다)', async () => {
    const { api } = fakeApi({
      async submit(): Promise<SaveResult> {
        return { status: 'void' };
      },
    });
    const out = await new MatchRecorder(api, setup(1)).finish({ reason: 'leave', leaver: 1 }, part(1));
    expect(out).toEqual({ state: 'void', wins: 1, losses: 1 });
  });

  it('올리기가 통신 실패면 1~2초 뒤 다시 보낸다. 끝내 안 되면 몫을 기기에 적어 둔다', async () => {
    const store = memStore();
    let n = 0;
    const { api } = fakeApi({
      async submit(): Promise<SaveResult> {
        n++;
        return { status: 'error' };
      },
    });
    const p = new MatchRecorder(api, setup(0), { store }).finish(result(0, [3, 1], 0), part(0));
    await vi.advanceTimersByTimeAsync(4000);
    expect(await p).toEqual({ state: 'failed' });
    expect(n).toBe(3);
    expect(store.list).toEqual([{ id: 'm1', at: expect.any(Number), part: part(0) }]);
  });

  it('테스트 모드(local)는 서버를 부르지 않는다', async () => {
    const { api, calls } = fakeApi({ kind: 'local' });
    expect(await new MatchRecorder(api, setup(0)).finish(result(0, [3, 0], 0), part(0))).toEqual({ state: 'none' });
    expect(calls).toEqual([]);
  });
});

/** 메모리에 두는 가짜 저장소 */
function memStore(init: PendingEntry[] = []): PendingStore & { list: PendingEntry[] } {
  const st = {
    list: [...init],
    load: () => [...st.list],
    save: (l: PendingEntry[]) => {
      st.list = [...l];
    },
  };
  return st;
}

describe('기록을 확인하지 못하고 떠난 경기', () => {
  it('기다리는 중 · 통신 실패는 남기고, 서버가 거절한 것 · 오래된 것은 지운다. 못 올린 몫은 몫부터 다시 보낸다', async () => {
    const now = Date.now();
    const store = memStore([
      { id: 'wait', at: now },
      { id: 'net', at: now },
      { id: 'gone', at: now },
      { id: 'old', at: now - 3 * 60 * 60 * 1000 },
      { id: 'void', at: now },
      { id: 'part', at: now, part: part(1) },
      { id: 'partnet', at: now, part: part(1) },
    ]);
    const { api, calls } = fakeApi({
      async settle(m): Promise<SaveResult> {
        calls.push(`settle ${m}`);
        if (m === 'wait') return { status: 'waiting' };
        if (m === 'net') return { status: 'error' };
        if (m === 'gone') return { status: 'error', code: 'no match' };
        return { status: 'void' };
      },
      async submit(m): Promise<SaveResult> {
        calls.push(`submit ${m}`);
        return m === 'part' ? { status: 'waiting' } : { status: 'error' };
      },
    });
    expect(await settlePending(api, store, now)).toBe(1);
    expect(calls).toEqual(['settle wait', 'settle net', 'settle gone', 'settle void', 'submit part', 'submit partnet']);
    expect(store.list).toEqual([{ id: 'wait', at: now }, { id: 'net', at: now }, { id: 'part', at: now }, { id: 'partnet', at: now, part: part(1) }]);
  });

  it('테스트 모드(local)는 서버를 부르지 않는다', async () => {
    const store = memStore([{ id: 'x', at: Date.now() }]);
    const { api, calls } = fakeApi({ kind: 'local' });
    expect(await settlePending(api, store)).toBe(0);
    expect(calls).toEqual([]);
  });
});
