/**
 * 하던 판으로 돌아가기 (net/comeback.ts): 대기실에 막 들어온 기기가 낀 판을 찾는다.
 * 서버의 시계와 기기의 시계를 따로 두고, 서버의 답이 늦거나 오지 않는 경우까지 본다.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AGAIN_MS, RESUME_MS, SETTLE_WAIT_MS, askAgain, closeEnded, findGame, readQuickGame, reenter, type Reentry } from '../src/net/comeback';
import { LobbySession } from '../src/net/lobby';
import { MATCH_STATUS, type Backend, type Channel, type MatchStatus, type Room } from '../src/net/backend';
import type { SnapReply } from '../src/net/online';

const ME = '11111111-1111-4111-8111-111111111111';
const FOE = '22222222-2222-4222-8222-222222222222';
const MIN = 60_000;

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(1_800_000_000_000);
});
afterEach(() => {
  vi.useRealTimers();
});
/** 기다리는 일이 끝날 때까지 시계를 돌린다 */
async function run<T>(p: Promise<T>): Promise<T> {
  let done = false;
  const end = () => { done = true; };
  p.then(end, end);
  for (let ms = 0; !done; ms += 20) {
    if (ms > 600_000) throw new Error('10분이 지나도 끝나지 않는다');
    await vi.advanceTimersByTimeAsync(20);
  }
  return p;
}
const lag = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/**
 * 서버 흉내. skew = 기기의 시계가 서버보다 얼마나 빠른가 (ms). 방의 신호 시각은 서버의 시계로 적히고, 오래된 방인지도 서버의 시계로 정한다
 * (sweep_rooms · _tank_quick_live — 진짜 SQL 은 scripts/pg-check.ts 가 본다)
 */
function server(o: { skew?: number; age?: number; quick?: boolean; status?: Room['status'] } = {}) {
  const now = () => Date.now() - (o.skew ?? 0);
  const room: Room = {
    id: 'r1', lobby: o.quick ? '~quick' : 'main', name: '방', map: 'random', status: o.status ?? 'playing', seed: 7, host_id: ME, game_no: 1, created_at: '', gone: [],
    updated_at: new Date(now() - (o.age ?? 20_000)).toISOString(), quick_code: o.quick ? 'q1234' : null,
    players: [{ id: ME, name: '가람', tank: 'tiger', team: 0, items: [] }, { id: FOE, name: '나래', tank: 'rabbit', team: 1, items: [] }],
  };
  let rooms: Room[] = [room];
  const calls: string[] = [];
  const fresh = (r: Room) => now() - Date.parse(String(r.updated_at)) <= 2 * MIN;
  const ch = { onPresence: () => undefined, onMessage: () => undefined, join: async () => undefined, track: async () => undefined, send: () => undefined, leave: async () => undefined };
  const be = {
    channel: () => ch as unknown as Channel<unknown>,
    async listRooms() {
      await lag(40);
      return rooms.filter((r) => !r.quick_code).map((r) => ({ ...r }));
    },
    async getRoom(id: string) {
      await lag(40);
      return rooms.find((r) => r.id === id) ?? null;
    },
    async quickRoom() {
      await lag(40);
      return rooms.find((r) => r.quick_code && r.status === 'playing' && fresh(r) && !r.gone!.includes(ME)) ?? null;
    },
    // 목록 읽기보다 오래 걸린다: 치우기가 끝난 뒤의 목록을 봐야 안다
    async sweepRooms() {
      await lag(200);
      rooms = rooms.filter(fresh);
    },
    async leaveRoom(id: string, who: string) {
      calls.push(`leave ${id}`);
      rooms = rooms.map((r) => (r.id === id ? { ...r, players: r.players.filter((p) => p.id !== who) } : r));
    },
    async quitGame(id: string) {
      calls.push(`quit ${id}`);
    },
  } as unknown as Backend;
  return { be, calls };
}
/** 대기실에 들어간 것처럼: 목록을 한 번 읽었다 (치우기는 뒤에서 돌고 있다 — LobbySession.enter 와 같다) */
async function come(be: Backend) {
  const quick = readQuickGame(be);
  const sess = new LobbySession(be, 'main', { id: ME, name: '가람' });
  await sess.refetch();
  const back = await findGame(sess, quick);
  return { sess, back };
}

describe('하던 판 찾기 (findGame)', () => {
  // 기기의 시계가 서버보다 10분 느리다 · 맞다 · 10분 빠르다
  for (const skew of [-10 * MIN, 0, 10 * MIN]) {
    const name = skew ? `시계가 ${Math.abs(skew) / MIN}분 ${skew > 0 ? '빠른' : '느린'} 기기` : '시계가 맞는 기기';

    it(`${name}: 하던 빠른 대전 판으로 돌아간다 (스스로 나가지 않는다)`, async () => {
      const s = server({ skew, quick: true });
      const { sess, back } = await run(come(s.be));
      expect(back).toMatchObject({ room: { id: 'r1' }, unsure: false });
      // 대기실 목록에 없는 방이지만 이 방으로 들어갈 수 있다
      expect(sess.room('r1')?.status).toBe('playing');
      expect(sess.visibleRooms()).toEqual([]);
      expect(s.calls).toEqual([]);
    });

    it(`${name}: 하던 보통 방의 판으로 돌아간다`, async () => {
      const s = server({ skew });
      const { back } = await run(come(s.be));
      expect(back).toMatchObject({ room: { id: 'r1' }, unsure: false });
      expect(s.calls).toEqual([]);
    });

    it(`${name}: 신호가 끊긴 지 오래된 판에는 들어가지 않는다 (빈 판에서 답을 기다리지 않게)`, async () => {
      for (const quick of [true, false]) {
        const s = server({ skew, quick, age: 3 * MIN });
        const { sess, back } = await run(come(s.be));
        expect(back).toEqual({ room: null, unsure: false });
        expect(sess.room('r1')).toBeUndefined();
        expect(s.calls).toEqual([]);
      }
    });
  }

  it('끝난 판의 방에 남아 있던 내 자리는 정리한다', async () => {
    const s = server({ status: 'waiting' });
    const { sess, back } = await run(come(s.be));
    expect(back).toEqual({ room: null, unsure: false });
    expect(s.calls).toEqual(['leave r1']);
    expect(sess.room('r1')?.players.map((p) => p.id)).toEqual([FOE]);
  });

  it('빠른 대전 판이 있는지 답을 받지 못했으면 없다고 하지 않는다', async () => {
    const s = server({ quick: true });
    s.be.quickRoom = () => Promise.reject(new Error('timeout'));
    const { back } = await run(come(s.be));
    expect(back).toEqual({ room: null, unsure: true });
    // 보통 방의 판이 있으면 그리로 가고, 빠른 대전 판은 나중에 다시 묻는다
    const s2 = server();
    s2.be.quickRoom = () => Promise.reject(new Error('timeout'));
    expect((await run(come(s2.be))).back).toMatchObject({ room: { id: 'r1' }, unsure: true });
  });

  it('살아 있는 판인지 확인하지 못했으면 들어간다 (서버가 답하지 않아도 3초 넘게 붙들지 않는다)', async () => {
    const s = server({ age: 3 * MIN });
    s.be.sweepRooms = () => new Promise<void>(() => undefined);
    const t0 = Date.now();
    expect((await run(come(s.be))).back).toMatchObject({ room: { id: 'r1' } });
    expect(Date.now() - t0).toBeLessThan(3500);
    const s2 = server({ age: 3 * MIN });
    s2.be.sweepRooms = () => Promise.reject(new Error('offline'));
    expect((await run(come(s2.be))).back).toMatchObject({ room: { id: 'r1' } });
    expect([...s.calls, ...s2.calls]).toEqual([]);
  });
});

describe('하던 판에 다시 들어가기 (reenter)', () => {
  const SNAP = { snap: { turn: 3 } } as unknown as SnapReply;
  const [FIRST, MORE] = RESUME_MS.map((ms) => `기기에게 ${ms}`);
  /** 방의 기기들이 준 답(차례로)과 서버의 답 → 끝 + 물은 순서 */
  async function back(replies: (SnapReply | 'denied' | 'timeout')[], st: MatchStatus | null): Promise<[Reentry, string[]]> {
    const asked: string[] = [];
    const end = await reenter(
      async (ms) => {
        asked.push(`기기에게 ${ms}`);
        return replies.shift() ?? 'timeout';
      },
      async () => {
        asked.push('서버에');
        return st;
      },
    );
    return [end, asked];
  }

  it('다른 기기가 답하면 그 상태로 들어간다 (서버의 답을 받지 못했어도)', async () => {
    expect(await back([SNAP], null)).toEqual([{ snap: SNAP }, [FIRST]]);
    for (const st of ['open', null] as const) expect(await back(['timeout', SNAP], st)).toEqual([{ snap: SNAP }, [FIRST, '서버에', MORE]]);
  });

  it('AI 가 이어받았다고 하면 들어가지 못한다', async () => {
    for (const st of ['open', null] as const) {
      expect(await back(['denied'], st)).toEqual(['denied', [FIRST, '서버에']]);
      expect(await back(['timeout', 'denied'], st)).toEqual(['denied', [FIRST, '서버에', MORE, '서버에']]);
    }
  });

  it('AI 가 이어받은 판이 이미 끝났으면 서버가 아는 결과를 알린다', async () => {
    for (const st of MATCH_STATUS) if (st !== 'open') expect(await back(['denied'], st)).toEqual([{ over: st }, [FIRST, '서버에']]);
  });

  it('아무도 답하지 않는데 서버가 끝난 판이라고 하면 더 기다리지 않는다', async () => {
    for (const st of MATCH_STATUS) if (st !== 'open') expect(await back(['timeout', SNAP], st)).toEqual([{ over: st }, [FIRST, '서버에']]);
  });

  it('열린 판인데 아무도 없는 것(alone)과, 서버도 답하지 않은 것(cut — 내 통신이 끊겼다)은 다르다', async () => {
    expect(await back([], 'open')).toEqual(['alone', [FIRST, '서버에', MORE]]);
    expect(await back([], null)).toEqual(['cut', [FIRST, '서버에', MORE]]);
  });
});

describe('판이 끝난 방 닫기 (closeEnded)', () => {
  /** 부른 때(ms)들. sent = 빠른 대전 방: 결과 보내기가 700ms 뒤에 끝난다 (더 보낼 것이 없나) · fail = 앞의 몇 번은 서버에 닿지 않는다 · open = 다시 읽어도 게임 중인 방 */
  async function calls(o: { sent?: boolean; host: boolean; fail?: number; open?: boolean }) {
    const t0 = Date.now();
    const at: number[] = [];
    await run(closeEnded({
      upload: o.sent === undefined ? null : lag(700).then(() => o.sent!),
      host: o.host,
      end: async () => {
        at.push(Date.now() - t0);
        if (at.length <= (o.fail ?? 0)) throw new Error('timeout');
      },
      playing: async () => o.open ?? true,
    }));
    return at;
  }

  it('빠른 대전 방은 두 기기가 다 부른다 — 결과를 보낸 뒤에 (보내기 전에 새로고침한 사람은 판으로 돌아가 보낸다)', async () => {
    for (const host of [true, false]) for (const open of [true, false]) expect(await calls({ sent: true, host, open }), `${host} ${open}`).toEqual([700]);
  });

  it('빠른 대전 결과가 서버에 닿지 않았으면 부르지 않는다 (새로고침하면 판으로 돌아가 다시 보낸다)', async () => {
    for (const host of [true, false]) expect(await calls({ sent: false, host })).toEqual([]);
  });

  it('보통 방은 기준 기기가 닫고, 다른 기기는 기다렸다가 아직 열려 있을 때만 닫는다', async () => {
    expect(await calls({ host: true })).toEqual([0]);
    expect(await calls({ host: false, open: false })).toEqual([]);
    expect(await calls({ host: false, open: true })).toEqual([SETTLE_WAIT_MS]);
  });

  it('서버에 닿지 않으면 몇 번 더 부르고 그만둔다', async () => {
    expect(await calls({ host: true, fail: 2 })).toEqual([0, 1500, 4500]);
    expect(await calls({ sent: true, host: false, fail: 9 })).toHaveLength(4);
  });
});

describe('답을 받을 때까지 다시 묻기 (askAgain)', () => {
  /** 답 목록을 차례로 내는 물음 ('!' = 통신 실패) + 물은 때 */
  function asker(answers: unknown[]) {
    const t0 = Date.now();
    const at: number[] = [];
    return {
      at,
      ask: async () => {
        at.push(Date.now() - t0);
        const a = answers.shift();
        if (a === '!') throw new Error('offline');
        return a;
      },
    };
  }

  it('받지 못했으면 간격을 늘려 가며 다시 묻고, 답을 받으면 그만둔다 (없다는 답도 답이다)', async () => {
    const q = asker(['!', '!', '!', '!', '!', '!', null, 'x']);
    expect(await run(askAgain(q.ask, () => 'ask'))).toBeNull();
    const last = AGAIN_MS[AGAIN_MS.length - 1];
    let t = 0;
    expect(q.at).toEqual([...AGAIN_MS, last, last].map((ms) => (t += ms)));
  });

  it('방 · 판에 들어가 있는 동안은 묻지 않다가, 대기실로 돌아오면 곧 묻는다', async () => {
    const q = asker(['!', 'room']);
    let at: 'ask' | 'wait' = 'ask';
    const p = askAgain(q.ask, () => at);
    await vi.advanceTimersByTimeAsync(AGAIN_MS[0]);
    expect(q.at).toHaveLength(1);
    at = 'wait';
    await vi.advanceTimersByTimeAsync(5 * MIN);
    expect(q.at).toHaveLength(1);
    at = 'ask';
    const back = Date.now();
    expect(await run(p)).toBe('room');
    expect(Date.now() - back).toBeLessThanOrEqual(AGAIN_MS[0] + 100);
  });

  it('묻는 사이 다른 방에 들어갔으면 그 답으로 데려가지 않고, 돌아온 뒤 다시 묻는다 (그때는 이미 끝난 판일 수 있다)', async () => {
    let at: 'ask' | 'wait' = 'ask';
    let n = 0;
    const ask = async () => {
      n++;
      await lag(100);
      return n === 1 ? 'room' : null;
    };
    const p = askAgain<string | null>(ask, () => at);
    await vi.advanceTimersByTimeAsync(AGAIN_MS[0] + 50);
    at = 'wait';
    await vi.advanceTimersByTimeAsync(MIN);
    expect(n).toBe(1);
    at = 'ask';
    expect(await run(p)).toBeNull();
    expect(n).toBe(2);
  });

  it('대기실을 떠나면 그만둔다', async () => {
    const q = asker(['!', '!', 'room']);
    let at: 'ask' | 'stop' = 'ask';
    const p = askAgain(q.ask, () => at);
    await vi.advanceTimersByTimeAsync(AGAIN_MS[0]);
    at = 'stop';
    expect(await run(p)).toBeUndefined();
    expect(q.at).toHaveLength(1);
  });
});
