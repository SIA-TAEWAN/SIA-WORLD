import { afterEach, describe, expect, it, vi } from 'vitest';
import { GRACE_MS, LOBBY_CHANNEL, LOBBY_MAX, LobbyFullError, SETTLE_MS, enterLobby, lobbyOrder, lobbyPlace } from '../src/net/lobby';

describe('10단계: 접속 인원 (village-lobby, 최대 30명)', () => {
  it('먼저 온 순서로 줄 세우고, 같은 계정은 한 번만 센다', () => {
    const m = [{ key: 'b', meta: { seen: 20 } }, { key: 'a', meta: { seen: 30 } }, { key: 'b', meta: { seen: 10 } }, { key: 'c', meta: {} }];
    expect(lobbyOrder(m)).toEqual(['b', 'a', 'c']);
    expect(lobbyPlace(m, 'a')).toBe(1);
    expect(lobbyPlace(m, 'z')).toBe(3);
  });
  it('정원 · 채널 이름은 로비(shared/presence.js)와 같다', () => {
    expect(LOBBY_MAX).toBe(30);
    expect(LOBBY_CHANNEL).toBe('village-lobby');
  });
});

describe('정원 확인은 내 자리가 든 목록이 오면 바로 센다 (900ms 를 다 기다리지 않는다)', () => {
  /** 실시간 채널 흉내: 들어가면 먼저 있던 사람 목록, track 하면 내 자리가 든 목록이 온다 */
  function fakeSb(others: string[]) {
    let sync: (() => void) | null = null;
    let me: unknown = null;
    const state = () => Object.fromEntries([...others.map((k, i) => [k, [{ meta: { seen: i + 1 } }]] as const), ...(me ? [['me', [me]] as const] : [])]);
    const ch = {
      on: (_t: string, _f: unknown, cb: () => void) => ((sync = cb), ch),
      subscribe: (cb: (s: string) => void) => {
        setTimeout(() => {
          cb('SUBSCRIBED');
          sync?.();
        }, 1);
        return ch;
      },
      track: async (m: unknown) => {
        me = m;
        setTimeout(() => sync?.(), 1);
        return 'ok';
      },
      presenceState: state,
    };
    return { channel: () => ch, removeChannel: async () => 'ok' } as unknown as Parameters<typeof enterLobby>[0];
  }
  afterEach(() => vi.useRealTimers());
  it('자리가 있으면 내 자리가 보이고 GRACE_MS 뒤에 들어간다 (SETTLE_MS 를 다 기다리지 않는다)', async () => {
    vi.useFakeTimers();
    let done = false;
    const p = enterLobby(fakeSb(['a', 'b']), { id: 'me', name: '시아' }, Date.now()).then((ch) => ((done = true), ch));
    await vi.advanceTimersByTimeAsync(5 + GRACE_MS);
    expect(GRACE_MS).toBeLessThan(SETTLE_MS);
    expect(done).toBe(true);
    expect(await p).not.toBeNull();
  });
  it('먼저 온 사람이 정원만큼이면 가득 찼다', async () => {
    vi.useFakeTimers();
    const p = enterLobby(fakeSb(['a', 'b']), { id: 'me', name: '시아' }, Date.now(), 2);
    const check = expect(p).rejects.toBeInstanceOf(LobbyFullError);
    await vi.advanceTimersByTimeAsync(SETTLE_MS + 10);
    await check;
  });
});
