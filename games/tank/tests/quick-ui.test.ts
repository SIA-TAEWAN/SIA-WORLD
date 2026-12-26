/**
 * 빠른 대전 화면 (ui/quick.ts): 시작된 판을 모르고 떠나지 않는가. 서버는 테스트 모드의 흉내(net/localQuick.ts)를 그대로 쓰고,
 * 상대는 그 서버를 직접 부른다. 창을 그리는 것(DOM)은 시험하지 않는다 — 누른 단추만 흉내 낸다.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../src/ui/app', () => ({ state: { tank: 'tiger' } }));
vi.mock('../src/ui/hud', () => ({ escapeHtml: (s: string) => s }));
vi.mock('../src/ui/sfx', () => ({ sfx: { click: () => undefined } }));
vi.mock('../src/ui/lock', () => ({ lockBadge: '', lockTitle: () => '' }));
vi.mock('../src/ui/tankSvg', () => ({ tankSvg: () => '' }));

import { createQuickUi, type QuickHost } from '../src/ui/quick';
import { createLocalBackend } from '../src/net/local';
import type { Backend, Channel, QuickStep, Room } from '../src/net/backend';
import type { QuickX } from '../src/net/localQuick';
import { LobbySession } from '../src/net/lobby';
import { QUICK_LOST_MS, QUICK_POLL_MS, storeQuickTx } from '../src/net/quickSearch';
import { CLIENT_VERSION, type RoomSession } from '../src/net/room';

const ME = '11111111-1111-4111-8111-111111111111';
const FOE = '22222222-2222-4222-8222-222222222222';

/** 창의 단추에 붙은 누르기 */
const press = new Map<string, () => void>();
const el = (sel = ''): unknown => ({
  textContent: '',
  append: () => undefined,
  remove: () => undefined,
  querySelector: (s: string) => el(s),
  querySelectorAll: () => [],
  addEventListener: (_: string, fn: () => void) => press.set(sel, fn),
});

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(1_800_000_000_000);
  press.clear();
  const on = { addEventListener: () => undefined, removeEventListener: () => undefined };
  vi.stubGlobal('document', { hidden: false, body: el(), createElement: () => el(), ...on });
  vi.stubGlobal('window', { setInterval: (fn: () => void, ms: number) => setInterval(fn, ms), ...on });
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});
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

/** 나(화면) 와 상대(서버를 직접 부른다). 통신은 한 번에 LAG 만큼 걸린다 */
const LAG = 100;
function world() {
  const mem = new Map<string, string>();
  const tx = storeQuickTx<QuickX>({ getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => void mem.set(k, v) }, 'q');
  const foe = createLocalBackend(() => ({ id: FOE, name: '나래' }), { quickTx: tx });
  /** hold = 방 줄을 읽은 답이 이것이 풀릴 때까지 오지 않는다 (읽은 때의 줄이 늦게 온다) */
  const net = { up: true, hold: null as Promise<void> | null };
  const real = createLocalBackend(() => ({ id: ME, name: '가람' }), { quickTx: tx });
  const ch = { onPresence: () => undefined, onMessage: () => undefined, track: async () => undefined } as unknown as Channel<never>;
  const be: Backend = {
    ...real,
    channel: () => ch,
    listRooms: async () => [],
    async getRoom(id) {
      if (!net.up) throw new Error('offline');
      const r = await real.getRoom(id);
      if (net.hold) await net.hold;
      return r;
    },
    leaveRoom: (id, who) => (net.up ? real.leaveRoom(id, who) : Promise.reject(new Error('offline'))),
    // 물음은 LAG/2 뒤 서버에 닿고, 그 답은 LAG/2 뒤 돌아온다. 통신이 끊겼으면 답이 없다 (net/supabase.ts 처럼 null)
    async quick(ver, o): Promise<QuickStep | null> {
      await lag(LAG / 2);
      if (!net.up) return null;
      const a = await real.quick(ver, o);
      await lag(LAG / 2);
      return net.up ? a : null;
    },
  };
  const log: string[] = [];
  let playing: Room | null = null;
  let rs: RoomSession | null = null;
  const sess = new LobbySession(be, 'main', { id: ME, name: '가람' });
  const host: QuickHost = {
    backend: be,
    lobby: sess,
    me: () => ({ id: ME, name: '가람' }),
    inGame: () => !!playing,
    // 방 채널에는 나만 보인다 → 판은 상대가 연다
    openRoom: async (id) => (rs = { roomId: id, present: new Set([ME]), onPresence: () => () => undefined } as unknown as RoomSession),
    roomOpen: (id) => (rs?.roomId === id ? rs : null),
    // 방 채널을 떠나는 일은 서버의 답보다 늦게 끝난다
    closeRoom: async (id) => {
      await lag(LAG * 3);
      if (rs?.roomId === id) rs = null;
    },
    start: (room) => {
      log.push('start');
      playing = room;
    },
    rejoin: async (room, left) => {
      log.push('rejoin');
      await left;
      // 떠나는 일이 끝난 뒤에 다시 붙는다 (한 방에 채널이 둘 열리지 않는다). 대기실 목록에 없는 방이지만 들어갈 수 있다
      if (rs) log.push('아직 앞 채널에 붙어 있다');
      if (sess.room(room.id)?.status !== 'playing') log.push('그 방을 모른다');
      await lag(LAG);
      playing = room;
    },
    unsure: () => void log.push('unsure'),
  };
  const ui = createQuickUi(host);
  /** 두 사람이 짝이 되어 둘 다 앉았다. → 상대가 판을 시작하는 함수 */
  async function meet(): Promise<() => Promise<Room>> {
    ui.begin();
    await vi.advanceTimersByTimeAsync(LAG * 3);
    const p = await foe.quick(CLIENT_VERSION);
    if (p?.state !== 'pair') throw new Error(`짝이 안 됐다 ${JSON.stringify(p)}`);
    await vi.advanceTimersByTimeAsync(QUICK_POLL_MS + LAG * 3);
    const room = await foe.quickSeat(p.pair!.code, 'rabbit');
    expect(room.players.map((x) => x.id).sort()).toEqual([ME, FOE]);
    return () => foe.startGame(room.id, FOE, 5);
  }
  return { ui, host, log, net, foe, meet, game: () => playing, over: () => void (playing = null) };
}

describe('대기실을 떠나는 순간 상대가 판을 시작했다', () => {
  it('그만 찾기보다 시작이 먼저 닿았으면 떠나지 않고 그 판으로 들어간다', async () => {
    const w = world();
    const start = await w.meet();
    const room = await start();
    expect(await run(w.ui.leave())).toBe(false);
    await vi.advanceTimersByTimeAsync(1000);
    expect(w.log).toEqual(['rejoin']);
    expect(w.game()?.id).toBe(room.id);
  });

  it('[그만 찾기]를 누르고 그 답이 오기 전에 떠나도 같다', async () => {
    const w = world();
    const start = await w.meet();
    await start();
    press.get('#qk-stop')!();
    await vi.advanceTimersByTimeAsync(LAG / 4);
    expect(await run(w.ui.leave())).toBe(false);
    await vi.advanceTimersByTimeAsync(1000);
    expect(w.log).toEqual(['rejoin']);
    expect(w.game()).not.toBeNull();
  });

  it('그 판으로 들어가는 중에 떠나려 해도 들어간다', async () => {
    const w = world();
    const start = await w.meet();
    await start();
    press.get('#qk-stop')!();
    await vi.advanceTimersByTimeAsync(LAG + 20);
    // 앞 채널을 떠나는 중이라 아직 판이 뜨지 않았다
    expect(w.log).toEqual(['rejoin']);
    expect(w.game()).toBeNull();
    expect(await run(w.ui.leave())).toBe(false);
    await vi.advanceTimersByTimeAsync(1000);
    expect(w.game()).not.toBeNull();
  });

  it('만나는 동안 읽기 시작한 방 정보가 늦게 와도, 시작된 판을 시작하지 않은 방으로 되돌리지 않는다', async () => {
    const w = world();
    const start = await w.meet();
    // 방을 다시 읽는 물음이 떠 있다 (읽은 것은 '대기 중')
    let open!: () => void;
    w.net.hold = new Promise<void>((r) => (open = r));
    await vi.advanceTimersByTimeAsync(2000);
    const room = await start();
    press.get('#qk-stop')!();
    await vi.advanceTimersByTimeAsync(LAG + 20);
    expect(w.log).toEqual(['rejoin']);
    // 앞 채널을 떠나는 사이에 옛 답이 왔다 → 하던 판에서 나가지 않고 들어간다 (ui/online.ts enterRoom 은 시작하지 않은 빠른 대전 방이면 나간다)
    open();
    await vi.advanceTimersByTimeAsync(1000);
    expect(w.log).toEqual(['rejoin']);
    expect(w.game()?.id).toBe(room.id);
  });

  it('그만 찾기가 먼저 닿았으면 판은 열리지 않고, 떠난다', async () => {
    const w = world();
    const start = await w.meet();
    expect(await run(w.ui.leave())).toBe(true);
    await expect(start()).rejects.toThrow('no pair');
    expect(w.log).toEqual([]);
    // 떠난 뒤에는 아무 판에도 들어가지 않는다
    w.ui.enter({ id: 'late', players: [] } as unknown as Room);
    await vi.advanceTimersByTimeAsync(1000);
    expect(w.log).toEqual([]);
  });

  it('떠나는 동안에는 새로 찾지 않는다 (떠난 뒤에 못 보는 점수 판이 열린다)', async () => {
    const w = world();
    const start = await w.meet();
    const left = w.ui.leave();
    await vi.advanceTimersByTimeAsync(LAG / 4);
    // 답을 기다리는 사이에 [빠른 대전] → [상대 찾기]
    press.clear();
    w.ui.open();
    expect([...press.keys()]).toEqual([]);
    w.ui.begin();
    expect(await run(left)).toBe(true);
    await expect(start()).rejects.toThrow('no pair');
    expect(w.ui.busy()).toBe(false);
    await vi.advanceTimersByTimeAsync(5000);
    expect((await w.foe.quick(CLIENT_VERSION))?.state).toBe('wait');
    await vi.advanceTimersByTimeAsync(5000);
    expect((await w.foe.quick(CLIENT_VERSION))?.state).toBe('wait');
    expect(w.log).toEqual([]);
  });

  it('찾지 않던 사람은 바로 떠난다', async () => {
    const w = world();
    expect(await run(w.ui.leave())).toBe(true);
    expect(w.log).toEqual([]);
  });
});

describe('서버의 답을 받지 못했다: 판이 없다고 치지 않고 대기실이 다시 묻게 한다 (unsure)', () => {
  it('만나던 중에 통신이 끊겨 찾기가 끝났다', async () => {
    const w = world();
    const start = await w.meet();
    w.net.up = false;
    await start();
    await vi.advanceTimersByTimeAsync(QUICK_LOST_MS + 5000);
    expect(w.ui.busy()).toBe(false);
    expect(w.log).toEqual(['unsure']);
    // 대기실이 다시 물어 찾은 판으로 들어간다. 같은 판을 또 말해도 한 번만
    w.net.up = true;
    const room = (await w.foe.quickRoom())!;
    w.ui.enter(room);
    w.ui.enter(room);
    await vi.advanceTimersByTimeAsync(1000);
    expect(w.log).toEqual(['unsure', 'rejoin']);
    expect(w.game()?.id).toBe(room.id);
  });

  it('들어가는 중에 통신이 끊겨 대기실로 돌아왔으면, 그 판을 다시 찾았을 때 또 들어간다', async () => {
    const w = world();
    const start = await w.meet();
    const room = await start();
    const ok = w.host.rejoin;
    w.host.rejoin = async () => void w.log.push('실패');
    press.get('#qk-stop')!();
    await vi.advanceTimersByTimeAsync(1000);
    expect(w.log).toEqual(['실패']);
    expect(w.game()).toBeNull();
    w.host.rejoin = ok;
    w.ui.enter(room);
    await vi.advanceTimersByTimeAsync(1000);
    expect(w.log).toEqual(['실패', 'rejoin']);
    expect(w.game()?.id).toBe(room.id);
    // 들어갔던 판이 끝난 뒤에 늦게 온 답으로는 다시 들어가지 않는다
    w.over();
    w.ui.enter(room);
    await vi.advanceTimersByTimeAsync(1000);
    expect(w.log).toEqual(['실패', 'rejoin']);
  });

  it('[그만 찾기]의 답이 오지 않았다', async () => {
    const w = world();
    const start = await w.meet();
    w.net.up = false;
    await start();
    press.get('#qk-stop')!();
    await vi.advanceTimersByTimeAsync(1000);
    expect(w.log).toEqual(['unsure']);
  });

  it('답을 받았으면 다시 묻지 않는다', async () => {
    const w = world();
    await w.meet();
    press.get('#qk-stop')!();
    await vi.advanceTimersByTimeAsync(1000);
    expect(w.log).toEqual([]);
    // 서버가 일부러 거절한 것(닫힌 게임)도 답이다
    const v = world();
    v.host.backend.quick = async () => { throw new Error('game closed'); };
    v.ui.begin();
    await vi.advanceTimersByTimeAsync(1000);
    expect(v.ui.busy()).toBe(false);
    expect(await run(v.ui.leave())).toBe(true);
    expect(v.log).toEqual([]);
  });
});
