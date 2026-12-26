import { afterEach, describe, expect, it, vi } from 'vitest';
import { OnlineGame, adoptOrder, demote, hostCandidates, type HostView } from '../src/net/online';
import type { MatchStatus, NetMsg, Room } from '../src/net/backend';
import type { RoomSession } from '../src/net/room';
import type { SceneApi, TurnRecord } from '../src/net/protocol';

const view = (p: Partial<HostView> = {}): HostView => ({
  me: 'a',
  meAway: false,
  present: new Set(['a', 'b', 'c']),
  away: new Set(),
  taken: new Set(),
  ...p,
});

describe('기준 기기 고르기', () => {
  it('순서대로 첫 번째 접속한 기기', () => {
    expect(hostCandidates(['a', 'b', 'c'], view())).toEqual(['a', 'b', 'c']);
    expect(hostCandidates(['a', 'b', 'c'], view({ me: 'b', present: new Set(['b', 'c']) }))).toEqual(['b', 'c']);
  });

  it('화면을 가린 기기(away)는 건너뛴다 — 나 자신도', () => {
    expect(hostCandidates(['a', 'b', 'c'], view({ me: 'c', away: new Set(['a']) }))[0]).toBe('b');
    expect(hostCandidates(['a', 'b', 'c'], view({ meAway: true }))).toEqual(['b', 'c']);
  });

  it('AI가 넘겨받은 기기는 건너뛴다', () => {
    expect(hostCandidates(['a', 'b', 'c'], view({ me: 'c', taken: new Set(['a']) }))[0]).toBe('b');
  });

  it('모두 화면을 가렸으면 접속한 기기 중 첫 번째', () => {
    expect(hostCandidates(['a', 'b'], view({ meAway: true, away: new Set(['b']), present: new Set(['a', 'b']) }))[0]).toBe('a');
    expect(hostCandidates(['b', 'a'], view({ meAway: true, away: new Set(['b']), present: new Set(['a', 'b']) }))[0]).toBe('b');
  });

  it('아무도 없으면 나', () => {
    expect(hostCandidates(['b'], view({ present: new Set() }))).toEqual(['a']);
  });

  it('자리를 비운 기기는 순서 맨 뒤로', () => {
    expect(demote(['a', 'b', 'c'], 'a')).toEqual(['b', 'c', 'a']);
    expect(demote(['a', 'b', 'c'], 'c')).toEqual(['a', 'b', 'c']);
    expect(demote(['a', 'b'], 'z')).toEqual(['a', 'b']);
  });

  it('다른 기기의 순서를 받아들일 때 모르는 사람은 빼고 빠진 사람은 붙인다', () => {
    expect(adoptOrder(['a', 'b', 'c'], ['c', 'x', 'a', 'a'])).toEqual(['c', 'a', 'b']);
    expect(adoptOrder(['a', 'b'], 'nope')).toEqual(['a', 'b']);
  });
});

// ---------- OnlineGame (가짜 채널) ----------

function fakeSession(present: string[]) {
  const msgFns = new Set<(m: NetMsg) => void>();
  const presFns = new Set<() => void>();
  const sent: NetMsg[] = [];
  const awayCalls: boolean[] = [];
  const s = {
    present: new Set(present),
    away: new Set<string>(),
    /** 방 채널이 이어져 있는가 */
    up: true,
    online: () => s.up as boolean,
    on(fn: (m: NetMsg) => void) {
      msgFns.add(fn);
      return () => msgFns.delete(fn);
    },
    onPresence(fn: () => void) {
      presFns.add(fn);
      return () => presFns.delete(fn);
    },
    send(m: NetMsg) {
      sent.push(m);
    },
    async setAway(v: boolean) {
      awayCalls.push(v);
    },
    onReconnect: () => () => undefined,
  };
  return {
    session: s as unknown as RoomSession,
    raw: s,
    sent,
    awayCalls,
    recv: (m: NetMsg) => msgFns.forEach((f) => f({ g: 1, ...m })),
    presence: () => presFns.forEach((f) => f()),
  };
}

const room = (ids: string[]): Room => ({
  id: 'r',
  lobby: 'l',
  name: 'n',
  map: 'hill' as Room['map'],
  status: 'playing',
  players: ids.map((id) => ({ id, name: id, tank: 'rat' as never, team: 0, items: [] })),
  seed: 1,
  host_id: ids[0],
  game_no: 1,
  created_at: '',
});

function fakeScene(nTanks: number) {
  const calls = { takeover: [] as number[], loaded: 0, turns: [] as TurnRecord[], lives: [] as unknown[], loads: [] as { turn: number; records: TurnRecord[] }[] };
  const cur = { idx: 1, ai: null as string | null };
  const scene: SceneApi = {
    onRemoteLive: (l) => void calls.lives.push(l),
    onRemoteTurn: (r) => void calls.turns.push(r),
    loadSnapshot: (snap, records) => {
      calls.loaded++;
      calls.loads.push({ turn: snap.turn, records });
    },
    setConn: () => undefined,
    takeover: (i) => void calls.takeover.push(i),
    fullLog: () => [],
    matchState: { tanks: Array.from({ length: nTanks }, () => ({ alive: true })), cur, over: false } as never,
  };
  return { scene, calls, cur };
}

describe('OnlineGame', () => {
  const games: OnlineGame[] = [];
  const make = (me: string, ids = ['a', 'b', 'c']) => {
    const f = fakeSession(ids);
    const g = new OnlineGame(f.session, room(ids), me, async () => 'open');
    games.push(g);
    const sc = fakeScene(ids.length);
    g.attach(sc.scene);
    return { g, f, sc };
  };
  afterEach(() => {
    games.splice(0).forEach((g) => g.dispose());
    vi.useRealTimers();
  });

  it('기준 기기가 화면을 가리면 다음 사람이 기준 기기가 되고, 돌아와도 되찾지 않는다', () => {
    const { g, f } = make('b');
    expect(g.isHost()).toBe(false);
    expect(g.isBackup()).toBe(true);
    f.raw.away.add('a');
    f.presence();
    expect(g.isHost()).toBe(true);
    f.raw.away.delete('a');
    f.presence();
    expect(g.isHost()).toBe(true);
  });

  it('기준 기기가 끊기면(접속 목록에서 빠짐) 순서 뒤로 가서 다시 들어와도 기준 기기가 아니다', () => {
    const { g, f } = make('b');
    f.raw.present.delete('a');
    f.presence();
    expect(g.isHost()).toBe(true);
    f.raw.present.add('a');
    f.presence();
    expect(g.isHost()).toBe(true);
  });

  it('보낸 턴 기록에 보낸 기기를 붙인다', () => {
    const { g, f } = make('a');
    g.sendTurn({ turn: 3, runs: [], input: null, facing: 1 });
    expect(f.sent.at(-1)).toMatchObject({ t: 'turn', r: { turn: 3, from: 'a' } });
  });

  it('보낸 사람이 없는 메시지는 기준 기기 것으로 믿지 않는다', () => {
    const { g } = make('c');
    expect(g.trusted(undefined)).toBe(false);
    expect(g.trusted('a')).toBe(true);
  });

  it('턴 기록: 사람 탱크는 그 사람 기기만, 시간 초과 · AI 탱크는 기준 기기만', () => {
    const { g } = make('c');
    // b 의 탱크(1번) 턴
    expect(g.turnFrom('b', 1, false, false)).toBe(true);
    expect(g.turnFrom('a', 1, false, false)).toBe(false); // 기준 기기라도 남의 발사는 안 된다
    expect(g.turnFrom('a', 1, false, true)).toBe(true); // 기준 기기의 시간 초과
    expect(g.turnFrom('c', 1, false, true)).toBe(false); // 기준 기기가 아닌 사람의 시간 초과
    expect(g.turnFrom(undefined, 1, false, false)).toBe(false);
    // AI 탱크 (넘겨받은 탱크 · 2:1 의 AI)
    expect(g.turnFrom('a', 3, true, false)).toBe(true);
    const four = make('d', ['a', 'b', 'c', 'd']).g;
    expect(four.turnFrom('c', 2, true, false)).toBe(false); // 넘겨받은 내 탱크의 오래된 기록 (c 는 기준 기기 후보가 아니다)
    expect(four.turnFrom('c', 2, false, false)).toBe(true);
  });

  it('받은 턴 기록은 보낸 기기가 방 사람일 때만 화면에 넘긴다', () => {
    const { f, sc } = make('c');
    const n0 = sc.calls.turns.length;
    f.recv({ t: 'turn', g: 1, r: { turn: 2, runs: [], input: null, facing: 1 } });
    f.recv({ t: 'turn', g: 1, r: { turn: 2, runs: [], input: null, facing: 1, from: 'zz' } });
    expect(sc.calls.turns.length).toBe(n0);
    f.recv({ t: 'turn', g: 1, r: { turn: 2, runs: [], input: null, facing: 1, from: 'b' } });
    expect(sc.calls.turns.length).toBe(n0 + 1);
  });

  it('진행 상황(live)은 지금 턴 탱크의 기기가 보낸 것만 (AI 탱크면 기준 기기)', () => {
    const { f, sc } = make('c');
    const live = { turn: 1, runs: [], angle: 40, facing: 1, power: 0, charging: false, weapon: 0, itemSlot: null };
    f.recv({ t: 'live', g: 1, l: live });
    f.recv({ t: 'live', g: 1, l: { ...live, from: 'a' } });
    expect(sc.calls.lives.length).toBe(0);
    f.recv({ t: 'live', g: 1, l: { ...live, from: 'b' } });
    expect(sc.calls.lives.length).toBe(1);
    const m4 = make('d', ['a', 'b', 'c', 'd']);
    m4.sc.cur.idx = 2;
    m4.sc.cur.ai = 'normal';
    m4.f.recv({ t: 'live', g: 1, l: { ...live, from: 'c' } });
    expect(m4.sc.calls.lives.length).toBe(0);
    m4.f.recv({ t: 'live', g: 1, l: { ...live, from: 'a' } });
    expect(m4.sc.calls.lives.length).toBe(1);
  });

  it('sync 지문은 기준 기기가 보낸 것만 비교한다', () => {
    const { g, f } = make('c');
    g.turnDone(5, 'mine');
    f.recv({ t: 'sync', turn: 5, hash: 'other', from: 'c' });
    expect(f.sent.some((m) => m.t === 'snapreq')).toBe(false);
    // 후보 첫째·둘째가 아닌 기기 → 무시 (a 는 끊겨서 순서 뒤로, c 자신 제외하면 후보는 b, c)
    f.raw.present.delete('a');
    f.presence();
    f.raw.present.add('a');
    f.presence();
    f.recv({ t: 'sync', turn: 5, hash: 'other', from: 'a' });
    expect(f.sent.some((m) => m.t === 'snapreq')).toBe(false);
    f.recv({ t: 'sync', turn: 5, hash: 'other', from: 'b' });
    expect(f.sent.some((m) => m.t === 'snapreq')).toBe(true);
  });

  it('sync 에 서든데스 설정을 싣고, 내 설정과 다르면 지문이 같아도 기준 기기 판 상태를 받는다', () => {
    const host = make('a');
    host.g.turnDone(1, 'h');
    expect(host.f.sent.at(-1)).toMatchObject({ t: 'sync', sudden: 0 });
    const { g, f } = make('b');
    g.turnDone(1, 'h');
    f.recv({ t: 'sync', turn: 1, hash: 'h', from: 'a', sudden: 0 });
    expect(f.sent.some((m) => m.t === 'snapreq')).toBe(false);
    f.recv({ t: 'sync', turn: 1, hash: 'h', from: 'a', sudden: 30 });
    expect(f.sent.some((m) => m.t === 'snapreq')).toBe(true);
  });

  it('takeover 는 기준 기기(또는 다음 후보)가 보낸 것만 받는다', () => {
    const { f, sc } = make('c', ['a', 'b', 'c', 'd']);
    f.recv({ t: 'takeover', id: 'b', from: 'd' });
    expect(sc.calls.takeover).toEqual([]);
    f.recv({ t: 'takeover', id: 'b', from: 'a' });
    expect(sc.calls.takeover).toEqual([1]);
  });

  it('내 탱크를 넘겨받았다는 소식(sync 목록·takeover·판 중간 거절)이 오면 판에서 나간다', () => {
    for (const msg of [
      { t: 'sync', turn: 1, hash: 'x', from: 'a', taken: ['b'] },
      { t: 'takeover', id: 'b', from: 'a' },
      { t: 'snap', to: 'b', from: 'a', denied: true },
    ]) {
      const { g, f } = make('b');
      const kicked = vi.fn();
      g.whenKicked(kicked);
      f.recv(msg);
      expect(kicked).toHaveBeenCalledTimes(1);
      expect(g.frozen()).toBe(true);
      // 나간 뒤에는 아무것도 보내지 않는다
      const n = f.sent.length;
      g.sendTurn({ turn: 2, runs: [], input: null, facing: 1 });
      expect(f.sent.length).toBe(n);
    }
  });

  it('기준 기기 후보가 아닌 기기가 보낸 넘겨받은 목록 · takeover 로는 나가지도, 남을 AI로 바꾸지도 않는다', () => {
    // 순서 a, b, c 에서 c 는 셋째 — 기준 기기도 다음 후보도 아니다. 보낸 사람이 없는 것도 마찬가지
    for (const msg of [
      { t: 'sync', turn: 1, hash: 'x', from: 'c', taken: ['b', 'a'] },
      { t: 'sync', turn: 1, hash: 'x', taken: ['b'] },
      { t: 'takeover', id: 'b', from: 'c' },
      { t: 'takeover', id: 'b' },
      { t: 'takeover', id: 'a', from: 'c' },
    ]) {
      const { g, f, sc } = make('b');
      const kicked = vi.fn();
      g.whenKicked(kicked);
      f.recv(msg);
      expect(kicked).not.toHaveBeenCalled();
      expect(g.frozen()).toBe(false);
      expect(sc.calls.takeover).toEqual([]);
    }
  });

  it('sync 에 실린 넘겨받은 목록으로 다른 탱크도 AI로 바꾼다', () => {
    const { f, sc } = make('c');
    f.recv({ t: 'sync', turn: 1, hash: 'x', from: 'a', taken: ['b'] });
    expect(sc.calls.takeover).toEqual([1]);
  });

  it('화면을 오래 가렸다 돌아오면 판 상태를 다시 받을 때까지 멈추고 보내지 않는다', async () => {
    vi.useFakeTimers();
    const { g, f, sc } = make('a');
    expect(g.isHost()).toBe(true);
    const vis = (h: boolean) => (g as unknown as { onVisibility(h: boolean): void }).onVisibility(h);
    vis(true);
    vi.advanceTimersByTime(2500);
    expect(f.awayCalls).toEqual([true]);
    expect(g.isHost()).toBe(false);
    g.sendTurn({ turn: 1, runs: [], input: null, facing: 1 });
    expect(f.sent.some((m) => m.t === 'turn')).toBe(false);
    vis(false);
    expect(g.frozen()).toBe(true);
    expect(f.sent.at(-1)).toMatchObject({ t: 'snapreq', from: 'a' });
    // 지금 기준 기기(b)가 답한다 — 순서도 b 의 것으로
    f.recv({ t: 'snap', to: 'a', from: 'b', order: ['b', 'c', 'a'], taken: [], snap: {}, records: [], elapsed: 3 });
    await vi.advanceTimersByTimeAsync(0);
    expect(sc.calls.loaded).toBe(1);
    expect(g.frozen()).toBe(false);
    expect(f.awayCalls).toEqual([true, false]);
    expect(g.isHost()).toBe(false);
  });

  it('잠깐(2초 안) 가렸다 돌아오면 그대로 이어 간다', () => {
    vi.useFakeTimers();
    const { g, f } = make('a');
    const vis = (h: boolean) => (g as unknown as { onVisibility(h: boolean): void }).onVisibility(h);
    vis(true);
    vi.advanceTimersByTime(1000);
    vis(false);
    vi.advanceTimersByTime(3000);
    expect(f.awayCalls).toEqual([]);
    expect(g.frozen()).toBe(false);
    expect(g.isHost()).toBe(true);
  });

  it('청하지 않은 snap 은 기준 기기가 보낸 것만 불러온다', () => {
    const { f, sc } = make('c', ['a', 'b', 'c', 'd']);
    f.recv({ t: 'snap', to: 'c', from: 'd', snap: {}, records: [], elapsed: 0 });
    expect(sc.calls.loaded).toBe(0);
    f.recv({ t: 'snap', to: 'c', from: 'a', snap: {}, records: [], elapsed: 0 });
    expect(sc.calls.loaded).toBe(1);
  });
});

// ---------- 여러 기기를 잇는 가짜 채널 (메시지·자리 비움이 서로에게 간다) ----------

type Vis = { onVisibility(h: boolean): void; currentHost(): string };

function linkedNet(ids: string[]) {
  const devs = new Map<string, { msgFns: Set<(m: NetMsg) => void>; presFns: Set<() => void>; reconnFns: Set<() => void>; present: Set<string>; away: Set<string>; awayMe: boolean; sent: NetMsg[]; awayCalls: boolean[]; up: boolean; status: MatchStatus | null; asked: number }>();
  /** true 면 자리 비움(presence) 변화가 남에게 가지 않는다 (늦거나 잃어버림) */
  const net = { dropPresence: false };
  const later = (f: () => void) => queueMicrotask(f);
  for (const id of ids) devs.set(id, { msgFns: new Set(), presFns: new Set(), reconnFns: new Set(), present: new Set(ids), away: new Set(), awayMe: false, sent: [], awayCalls: [], up: true, status: 'open', asked: 0 });
  const session = (me: string) => {
    const d = devs.get(me)!;
    return {
      present: d.present,
      away: d.away,
      on: (fn: (m: NetMsg) => void) => (d.msgFns.add(fn), () => d.msgFns.delete(fn)),
      onPresence: (fn: () => void) => (d.presFns.add(fn), () => d.presFns.delete(fn)),
      onReconnect: (fn: () => void) => (d.reconnFns.add(fn), () => d.reconnFns.delete(fn)),
      online: () => d.up,
      send(m: NetMsg) {
        d.sent.push(m);
        if (!d.up) return;
        // 받는 쪽은 복사본을 받는다 (방송은 글자로 오간다)
        for (const [id, o] of devs) if (id !== me && o.up && o.present.has(me)) later(() => o.msgFns.forEach((f) => f(JSON.parse(JSON.stringify(m)))));
      },
      async setAway(v: boolean) {
        d.awayCalls.push(v);
        if (d.awayMe === v) return;
        d.awayMe = v;
        if (net.dropPresence || !d.up) return;
        for (const [id, o] of devs) {
          if (id === me || !o.up) continue;
          if (v) o.away.add(me);
          else o.away.delete(me);
          later(() => o.presFns.forEach((f) => f()));
        }
      },
    } as unknown as RoomSession;
  };
  const games = new Map<string, OnlineGame>();
  const scenes = new Map<string, ReturnType<typeof fakeScene>>();
  const status = (id: string) => async () => {
    devs.get(id)!.asked++;
    return devs.get(id)!.status;
  };
  /** 그 기기에서 turn 턴이 시작됐다 (판 상태 = 그 턴) */
  const at = (id: string, turn: number) => {
    Object.assign(scenes.get(id)!.scene.matchState, { turn, current: turn % ids.length });
    games.get(id)!.turnStarted({ snapshot: () => ({ turn, current: turn % ids.length, tanks: ids.map(() => ({ ai: null })) }), turn } as never);
  };
  for (const id of ids) {
    const g = new OnlineGame(session(id), room(ids), id, status(id));
    const sc = fakeScene(ids.length);
    g.attach(sc.scene);
    games.set(id, g);
    scenes.set(id, sc);
    // 기준 기기가 답할 수 있게 턴 시작 상태를 둔다
    at(id, 1);
  }
  return {
    net,
    devs,
    at,
    g: (id: string) => games.get(id)!,
    sc: (id: string) => scenes.get(id)!.calls,
    /** 그 기기의 판에서 승패가 났다 */
    markOver: (id: string) => void Object.assign(scenes.get(id)!.scene.matchState, { over: true }),
    /** 그 기기가 새로고침했다: 판 상태 없는 새 OnlineGame (장면은 아직 없다) */
    reload(id: string) {
      games.get(id)!.dispose();
      const g = new OnlineGame(session(id), room(ids), id, status(id));
      games.set(id, g);
      return g;
    },
    /** 연결이 끊긴다: 그 기기의 말은 나가지도 들어오지도 않고, 서로의 접속 목록에서 빠진다 */
    cut(...who: string[]) {
      for (const id of who) devs.get(id)!.up = false;
      for (const [k, o] of devs) {
        for (const id of who) if (k !== id) o.present.delete(id);
        if (who.includes(k)) o.present.forEach((x) => x !== k && o.present.delete(x));
      }
      for (const o of devs.values()) o.presFns.forEach((f) => f());
    },
    /** 다시 이어진다 (같은 때에 여럿일 수 있다) */
    heal(...who: string[]) {
      for (const id of who) devs.get(id)!.up = true;
      const on = [...devs].filter(([, o]) => o.up).map(([k]) => k);
      for (const [k, o] of devs) {
        if (!o.up) continue;
        for (const x of on) {
          o.present.add(x);
          if (x !== k && devs.get(x)!.awayMe) o.away.add(x);
          else o.away.delete(x);
        }
        o.presFns.forEach((f) => f());
      }
      for (const id of who) devs.get(id)!.reconnFns.forEach((f) => f());
    },
    vis: (id: string, h: boolean) => (games.get(id)! as unknown as Vis).onVisibility(h),
    /** 기기마다 생각하는 기준 기기 */
    hosts: () => ids.map((id) => (games.get(id)! as unknown as Vis).currentHost()),
    /** 다른 기기들이 본 접속 목록에서 id 가 빠졌다 들어온다 (id 자신은 모른다) */
    blip(id: string) {
      for (const [k, o] of devs) {
        if (k === id) continue;
        o.present.delete(id);
        o.presFns.forEach((f) => f());
        o.present.add(id);
        o.presFns.forEach((f) => f());
      }
    },
    reconnect: (id: string) => devs.get(id)!.reconnFns.forEach((f) => f()),
    dispose: () => games.forEach((g) => g.dispose()),
  };
}

describe('기준 기기가 둘이거나 없어지지 않게', () => {
  let n: ReturnType<typeof linkedNet> | null = null;
  afterEach(() => {
    n?.dispose();
    n = null;
    vi.useRealTimers();
  });

  it('기준 기기가 가렸다 돌아왔는데 away 타이머가 못 돌았으면(아이폰 잠금) 먼저 away를 알리고 다음 기기가 답한다', async () => {
    vi.useFakeTimers();
    n = linkedNet(['a', 'b']);
    expect(n.hosts()).toEqual(['a', 'a']);
    n.vis('a', true);
    vi.setSystemTime(Date.now() + 2500); // 시계만 가고 타이머는 안 돎
    n.vis('a', false);
    await vi.advanceTimersByTimeAsync(0);
    expect(n.devs.get('a')!.awayCalls[0]).toBe(true);
    await vi.advanceTimersByTimeAsync(3000);
    expect(n.g('a').frozen()).toBe(false);
    expect(n.devs.get('b')!.sent.some((m) => m.t === 'snap' && m.to === 'a')).toBe(true);
    expect(n.hosts()).toEqual(['b', 'b']);
    expect([n.g('a').isHost(), n.g('b').isHost()]).toEqual([false, true]);
    expect(n.devs.get('a')!.awayCalls).toEqual([true, false]);
  });

  it('away 알림이 늦거나 사라져도, 기준 기기로 알던 기기가 판 상태를 청하면 다음 기기가 넘겨받아 답한다', async () => {
    vi.useFakeTimers();
    n = linkedNet(['a', 'b']);
    n.net.dropPresence = true;
    n.vis('a', true);
    vi.setSystemTime(Date.now() + 2500);
    n.vis('a', false);
    await vi.advanceTimersByTimeAsync(3000);
    expect(n.g('a').frozen()).toBe(false);
    expect(n.hosts()).toEqual(['b', 'b']);
    expect([n.g('a').isHost(), n.g('b').isHost()]).toEqual([false, true]);
  });

  it('기준 기기의 연결이 끊겼다 다시 이어지면(남들만 나갔다 들어온 것으로 봄) 스스로 뒤로 가서 기준 기기가 하나', async () => {
    vi.useFakeTimers();
    n = linkedNet(['a', 'b']);
    n.blip('a');
    expect(n.hosts()).toEqual(['a', 'b']); // 고치기 전에는 여기서 그대로 둘 다 기준 기기
    n.reconnect('a');
    expect(n.g('a').frozen()).toBe(true);
    await vi.advanceTimersByTimeAsync(3000);
    expect(n.g('a').frozen()).toBe(false);
    expect(n.hosts()).toEqual(['b', 'b']);
    expect([n.g('a').isHost(), n.g('b').isHost()]).toEqual([false, true]);
    expect(n.g('a').trusted('b')).toBe(true);
  });

  it('세 기기: 기준 기기가 다시 이어져도 모두 같은 기기를 기준으로 본다', async () => {
    vi.useFakeTimers();
    n = linkedNet(['a', 'b', 'c']);
    n.blip('a');
    n.reconnect('a');
    await vi.advanceTimersByTimeAsync(3000);
    expect(n.hosts()).toEqual(['b', 'b', 'b']);
    expect(['a', 'b', 'c'].filter((id) => n!.g(id).isHost())).toEqual(['b']);
  });

  it('다시 맞추는 사이에 화면을 또 가리면 away 그대로 두고, 돌아오면 다시 맞춘다', async () => {
    vi.useFakeTimers();
    n = linkedNet(['a', 'b']);
    n.vis('a', true);
    await vi.advanceTimersByTimeAsync(2500);
    expect(n.devs.get('a')!.awayCalls).toEqual([true]);
    n.vis('a', false); // snapreq 보냄
    n.vis('a', true); // 답이 오기 전에 또 가림
    await vi.advanceTimersByTimeAsync(3000);
    expect(n.devs.get('a')!.awayCalls).toEqual([true]);
    expect(n.hosts()).toEqual(['b', 'b']);
    const reqs = n.devs.get('a')!.sent.filter((m) => m.t === 'snapreq').length;
    n.vis('a', false);
    await vi.advanceTimersByTimeAsync(3000);
    expect(n.devs.get('a')!.sent.filter((m) => m.t === 'snapreq').length).toBeGreaterThan(reqs);
    expect(n.devs.get('a')!.awayCalls).toEqual([true, false]);
    expect(n.g('a').frozen()).toBe(false);
    expect(n.hosts()).toEqual(['b', 'b']);
  });

  it('사람이 두는 다른 자리가 없으면(모두 AI 가 넘겨받음) 다시 이어져도 기다리지 않는다', async () => {
    vi.useFakeTimers();
    n = linkedNet(['a', 'b']);
    n.cut('b');
    await vi.advanceTimersByTimeAsync(31_000);
    expect(n.sc('a').takeover).toEqual([1]);
    n.reconnect('a');
    await vi.advanceTimersByTimeAsync(0);
    expect(n.g('a').frozen()).toBe(false);
    expect(n.devs.get('a')!.sent.some((m) => m.t === 'snapreq')).toBe(false);
    expect(n.devs.get('a')!.asked).toBe(0);
  });
});

// ---------- 비웠다 돌아온 기기 · 끝난 판 ----------

const rec = (turn: number, from: string, power = 50): TurnRecord => ({ turn, runs: [], input: { weapon: 0, angle: 45, power, facing: 1, itemSlot: null } as never, facing: 1, from });

describe('비웠다 돌아온 기기', () => {
  let n: ReturnType<typeof linkedNet> | null = null;
  const start = (...ids: string[]) => {
    vi.useFakeTimers();
    n = linkedNet(ids);
    return n;
  };
  const pass = (ms: number) => vi.advanceTimersByTimeAsync(ms);
  const sent = (id: string, t: string) => n!.devs.get(id)!.sent.filter((m) => m.t === t);
  afterEach(() => {
    n?.dispose();
    n = null;
    vi.useRealTimers();
  });

  it('연결이 끊긴 기기는 판을 멈추고, 남의 탱크를 AI 로 넘기지 않는다. 이어지면 판 상태부터 받는다', async () => {
    const n = start('a', 'b');
    n.cut('a');
    await pass(1000);
    expect(n.g('a').frozen()).toBe(true);
    await pass(9000);
    n.heal('a');
    expect(n.g('a').frozen()).toBe(true);
    await pass(100);
    expect(n.sc('a').loaded).toBe(1);
    expect(n.g('a').frozen()).toBe(false);
    expect([n.sc('a').takeover, n.sc('b').takeover]).toEqual([[], []]);
    expect(n.hosts()).toEqual(['b', 'b']);
  });

  it('30초 넘게 끊기면 이어진 쪽만 넘겨받고, 돌아온 기기는 판에서 나간다', async () => {
    const n = start('a', 'b');
    const kicked = vi.fn();
    n.g('a').whenKicked(kicked);
    n.cut('a');
    await pass(45_000);
    expect(n.sc('a').takeover).toEqual([]);
    expect(n.sc('b').takeover).toEqual([0]);
    n.heal('a');
    await pass(100);
    expect(kicked).toHaveBeenCalledTimes(1);
    expect(n.sc('a').loaded).toBe(0);
  });

  it('끝까지 본 기기는 기준 기기가 아니어도 돌아온 기기에게 끝을 알려 주고, 모두 봤으면 알린다', async () => {
    for (const [first, late] of [['a', 'b'], ['b', 'a']]) {
      const n = start('a', 'b');
      n.at('a', 7);
      n.at('b', 7);
      n.cut(late);
      await pass(3000);
      n.g(first).sendTurn(rec(7, first));
      n.g(first).end();
      const all = vi.fn();
      n.g(first).whenAllDone(all);
      expect(n.g(first).allDone()).toBe(false);
      n.heal(late);
      await pass(100);
      expect(sent(first, 'snap').at(-1)).toMatchObject({ to: late, end: true });
      expect(n.sc(late).loads).toEqual([{ turn: 7, records: [expect.objectContaining({ turn: 7, from: first })] }]);
      expect(n.g(late).frozen()).toBe(false);
      // 돌아온 기기도 끝까지 봤다 → 더 답할 일이 없다
      expect(all).not.toHaveBeenCalled();
      n.g(late).end();
      await pass(10);
      expect(all).toHaveBeenCalledTimes(1);
      expect([n.g('a').allDone(), n.g('b').allDone()]).toEqual([true, true]);
      n.dispose();
    }
  });

  it('두 기기가 모두 끝까지 봤으면 바로 안다 (더 기다리지 않는다)', async () => {
    const n = start('a', 'b');
    n.g('a').end();
    n.g('b').end();
    await pass(10);
    expect([n.g('a').allDone(), n.g('b').allDone()]).toEqual([true, true]);
    const now = vi.fn();
    n.g('a').whenAllDone(now);
    expect(now).toHaveBeenCalledTimes(1);
  });

  it('AI 가 넘겨받은 사람은 판이 끝난 뒤에 돌아와도 거절된다 (그 사람을 기다리지도 않는다)', async () => {
    const n = start('a', 'b');
    const kicked = vi.fn();
    n.g('b').whenKicked(kicked);
    n.cut('b');
    await pass(31_000);
    n.g('a').end();
    expect(n.g('a').allDone()).toBe(true);
    n.heal('b');
    await pass(100);
    expect(kicked).toHaveBeenCalledTimes(1);
  });

  it('아무도 답하지 않으면 서버에 묻는다: 아직 열린 판이면 이어 간다', async () => {
    const n = start('a', 'b');
    n.cut('b');
    await pass(1000);
    n.reconnect('a');
    await pass(3900);
    expect(n.g('a').frozen()).toBe(true);
    await pass(200);
    expect(n.g('a').frozen()).toBe(false);
    expect(n.sc('a').loaded).toBe(0);
    expect(n.devs.get('a')!.asked).toBe(1);
  });

  it('이미 끝난 판이면 이어 가지 않고 서버의 답을 알린다', async () => {
    for (const st of ['win', 'lose', 'draw', 'disputed', 'sent', 'none'] as const) {
      const n = start('a', 'b');
      const over = vi.fn();
      n.g('a').whenOver(over);
      n.devs.get('a')!.status = st;
      n.cut('b');
      n.reconnect('a');
      await pass(4100);
      expect(over.mock.calls, st).toEqual([[st]]);
      expect(n.g('a').frozen()).toBe(true);
      // 그 뒤로는 아무 말도 하지 않는다
      const said = n.devs.get('a')!.sent.length;
      n.g('a').sendTurn(rec(1, 'a'));
      await pass(5000);
      expect(n.devs.get('a')!.sent.length).toBe(said);
      n.dispose();
    }
  });

  it('상대의 결과만 와 있으면(claimed) 잠깐 비웠을 때만 이어 간다 (혼자 보낸 거짓 결과로 판이 접히지 않게)', async () => {
    for (const [ms, goes] of [[20_000, true], [70_000, false]] as const) {
      const n = start('a', 'b');
      const over = vi.fn();
      n.g('a').whenOver(over);
      n.devs.get('a')!.status = 'claimed';
      n.cut('a', 'b');
      await pass(ms);
      n.heal('a');
      await pass(4500);
      expect([n.g('a').frozen(), over.mock.calls.length], String(ms)).toEqual([!goes, goes ? 0 : 1]);
      n.dispose();
    }
  });

  it('서버도 답하지 않으면 30초쯤 뒤에 그만둔다. 연결이 끊겨 있는 동안은 세지 않는다', async () => {
    const n = start('a', 'b');
    const over = vi.fn();
    n.g('a').whenOver(over);
    n.devs.get('a')!.status = null;
    n.cut('b');
    n.reconnect('a');
    await pass(20_000);
    n.cut('a');
    await pass(60_000);
    expect(over).not.toHaveBeenCalled();
    n.heal('a');
    await pass(25_000);
    expect(over).not.toHaveBeenCalled();
    await pass(12_000);
    expect(over.mock.calls).toEqual([[null]]);
  });

  it('두 기기가 같은 때에 끊겼다 돌아오면 더 나아간 기기 하나만 이어 가고, 다른 기기는 그 상태를 받는다', async () => {
    for (const far of ['a', 'b']) {
      const n = start('a', 'b');
      const near = far === 'a' ? 'b' : 'a';
      n.at('a', 5);
      n.at('b', 5);
      n.cut('a', 'b');
      n.at(far, 6);
      await pass(8000);
      n.heal('a', 'b');
      await pass(5000);
      expect([n.sc(far).loaded, n.sc(near).loaded], far).toEqual([0, 1]);
      expect(n.sc(near).loads[0].turn).toBe(6);
      expect([n.g('a').frozen(), n.g('b').frozen()]).toEqual([false, false]);
      expect(n.hosts()).toEqual([far, far]);
      n.dispose();
    }
  });

  it('같은 곳까지 간 두 기기면 자리가 앞선 기기가 이어 간다 (서버가 답하지 않아도)', async () => {
    const n = start('a', 'b');
    n.devs.get('a')!.status = null;
    n.devs.get('b')!.status = null;
    n.cut('a', 'b');
    await pass(8000);
    n.heal('a', 'b');
    await pass(3000);
    expect([n.sc('a').loaded, n.sc('b').loaded]).toEqual([0, 1]);
    expect(n.hosts()).toEqual(['a', 'a']);
  });

  it('세 기기 · 네 기기가 같은 때에 돌아와도 이어 가는 기기는 하나다', async () => {
    for (const ids of [['a', 'b', 'c'], ['a', 'b', 'c', 'd']]) {
      const n = start(...ids);
      ids.forEach((id) => n.at(id, 5));
      n.cut(...ids);
      n.at('b', 6);
      await pass(8000);
      n.heal(...ids);
      await pass(6000);
      expect(ids.map((id) => n.sc(id).loaded)).toEqual(ids.map((id) => (id === 'b' ? 0 : 1)));
      expect(n.hosts()).toEqual(ids.map(() => 'b'));
      expect(ids.every((id) => !n.g(id).frozen())).toBe(true);
      n.dispose();
    }
  });

  it('멈춰 있던 시간은 턴 시간으로 세지 않는다 (같이 돌아온 기기의 남은 시간이 맞게)', async () => {
    const n = start('a', 'b');
    n.at('a', 5);
    n.at('b', 5);
    await pass(3000);
    n.cut('a', 'b');
    await pass(15_000);
    n.heal('a', 'b');
    await pass(3000);
    const snap = sent('a', 'snap').at(-1)!;
    expect(snap.elapsed).toBeGreaterThan(2);
    expect(snap.elapsed).toBeLessThan(4.6);
  });

  it('상대가 화면을 가린 사이에 새로고침한 기기도 판 상태를 받는다 (가린 사이에 쌓인 기록까지)', async () => {
    const n = start('a', 'b');
    n.at('a', 5);
    n.at('b', 5);
    n.vis('b', true);
    await pass(2500);
    n.g('a').sendTurn(rec(5, 'a'));
    n.at('a', 6);
    n.g('a').sendTurn({ ...rec(6, 'a'), input: null });
    n.at('a', 7);
    await pass(10);
    const g = n.reload('a');
    const got = g.resume(5000);
    await pass(100);
    const r = await got;
    expect(typeof r === 'object' && [r.snap.turn, r.records.map((x) => x.turn)]).toEqual([5, [5]]);
    // 그 뒤 턴의 기록은 장면이 붙을 때 넘겨받는다
    const sc = fakeScene(2);
    g.attach(sc.scene);
    expect(sc.calls.turns.map((x) => x.turn)).toEqual([5, 6]);
    // 이어 갈 기기는 보고 있는 쪽이다
    expect(n.hosts()).toEqual(['a', 'a']);
  });

  it('보고 있는 기기가 있으면 화면을 가린 기기는 답하지 않는다', async () => {
    const n = start('a', 'b', 'c');
    ['a', 'b', 'c'].forEach((id) => n.at(id, 5));
    n.vis('b', true);
    await pass(2500);
    n.cut('c');
    await pass(1000);
    n.heal('c');
    await pass(3000);
    expect(sent('b', 'snap')).toEqual([]);
    expect(sent('a', 'snap').length).toBeGreaterThan(0);
    expect(n.sc('c').loaded).toBe(1);
  });

  it('기다리는 사이에 온 기록이 받은 판 상태에 없으면 다시 넘긴다 (빠지면 그 턴에서 멈춘다)', async () => {
    const n = start('a', 'b');
    n.at('a', 5);
    n.at('b', 5);
    n.vis('a', true);
    await pass(2500);
    n.vis('a', false);
    // 이 턴(5 — b 의 차례)과 다음 턴의 기록이 판 상태보다 먼저 닿는다
    const d = n.devs.get('a')!;
    const say = (m: NetMsg) => d.msgFns.forEach((f) => f({ g: 1, ...m }));
    say({ t: 'turn', r: rec(5, 'b') });
    say({ t: 'turn', r: { ...rec(6, 'b'), input: null } });
    say({ t: 'snap', to: 'a', from: 'b', order: ['b', 'a'], taken: [], snap: { turn: 5, current: 1, tanks: [{ ai: null }, { ai: null }] }, records: [], elapsed: 1 });
    await pass(0);
    // b 도 물음에 답했다 = 같은 답이 두 번 왔다. 두 번째 답에도 그 기록이 없지만 버리지 않는다
    const kept = { turn: 5, records: [expect.objectContaining({ turn: 5, from: 'b' })] };
    expect(n.sc('a').loads).toEqual([kept, kept]);
    expect(n.sc('a').turns.at(-1)).toMatchObject({ turn: 6 });
  });

  it('끊긴 줄 모르고 혼자 이어 간 기록은 판 상태를 받으면 버린다', async () => {
    const n = start('a', 'b');
    n.at('a', 5);
    n.at('b', 5);
    // a 의 말이 나가지 않는데 아직 모른다
    n.devs.get('b')!.present.delete('a');
    n.g('a').sendTurn(rec(5, 'a', 11));
    n.at('a', 6);
    n.g('a').sendTurn({ ...rec(6, 'a', 22), input: null });
    n.at('a', 7);
    await pass(10);
    n.devs.get('b')!.present.add('a');
    n.reconnect('a');
    await pass(100);
    expect(n.sc('a').loads).toEqual([{ turn: 5, records: [] }]);
    expect(n.sc('a').turns).toEqual([]);
  });

  it('기준 기기가 이미 계산한 턴의 기록이 오지 않으면 판 상태를 다시 청한다', async () => {
    const n = start('a', 'b');
    n.at('a', 5);
    n.at('b', 5);
    n.devs.get('b')!.msgFns.forEach((f) => f({ g: 1, t: 'sync', turn: 5, hash: 'x', from: 'a', taken: [], sudden: 0 }));
    await pass(1500);
    expect(sent('b', 'snapreq')).toEqual([]);
    await pass(1500);
    expect(sent('b', 'snapreq').length).toBe(1);
    expect(n.g('b').frozen()).toBe(false);
    expect(n.sc('b').loaded).toBe(1);
  });

  it('상대가 끝까지 봤다는데 나는 이번 턴의 기록이 없으면 끝을 청해 받는다', async () => {
    const n = start('a', 'b');
    n.at('a', 5);
    n.at('b', 5);
    // b 의 마지막 한 발(5턴)이 a 에게 닿지 않았다
    n.devs.get('a')!.present.delete('b');
    n.g('b').sendTurn(rec(5, 'b'));
    n.devs.get('a')!.present.add('b');
    n.g('b').end();
    await pass(3500);
    expect(n.sc('a').loads).toEqual([{ turn: 5, records: [expect.objectContaining({ turn: 5, from: 'b' })] }]);
  });

  it('화면을 보고 있는데 기기가 잠들었다 깨면(타이머가 멈췄다) 돌아온 것처럼 다시 맞춘다', async () => {
    const n = start('a', 'b');
    await pass(1000);
    vi.setSystemTime(Date.now() + 20_000);
    await pass(600);
    expect(n.devs.get('a')!.sent.some((m) => m.t === 'snapreq') || n.devs.get('b')!.sent.some((m) => m.t === 'snapreq')).toBe(true);
    await pass(6000);
    expect([n.g('a').frozen(), n.g('b').frozen()]).toEqual([false, false]);
    expect(new Set(n.hosts()).size).toBe(1);
  });

  it('승패가 난 뒤(결과 화면으로 가는 몇 초)에는 다시 맞추지 않는다', async () => {
    const n = start('a', 'b');
    n.markOver('a');
    n.reconnect('a');
    await pass(100);
    expect(n.g('a').frozen()).toBe(false);
    expect(sent('a', 'snapreq')).toEqual([]);
  });

  it('치운 판(dispose)은 묻지도 답하지도 않는다', async () => {
    const n = start('a', 'b');
    n.g('a').end();
    n.g('a').dispose();
    const g = n.reload('b');
    const got = g.resume(5000);
    await pass(100);
    expect(sent('a', 'snap')).toEqual([]);
    g.dispose();
    const said = sent('b', 'snapreq').length;
    await expect(got).resolves.toBe('timeout');
    await pass(5000);
    expect(sent('b', 'snapreq').length).toBe(said);
  });
});

