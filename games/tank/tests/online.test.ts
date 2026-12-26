import { afterEach, describe, expect, it, vi } from 'vitest';
import { OnlineGame, adoptOrder, demote, hostCandidates, type HostView } from '../src/net/online';
import type { NetMsg } from '../src/net/backend';
import type { RoomSession } from '../src/net/room';
import type { SceneApi, TurnRecord } from '../src/net/protocol';
import type { Checker } from '../src/net/trust';
import { linkedRoom, roomOf } from './linked';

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

/**
 * 답을 그대로 믿는다: 이 파일의 장면에는 진짜 판이 없다. 누가 언제 묻고 답하는지만 본다
 * (답을 정말로 확인하는 것은 trust.test.ts, 진짜 판으로 이어 가는 것은 online-play.test.ts)
 */
const believe: Checker = (a) => {
  const turn: number = a.snap.turn ?? 1;
  const records: TurnRecord[] = [];
  for (let r; (r = (a.records as TurnRecord[]).find((x) => x.turn === turn + records.length)); ) records.push(r);
  return { snap: a.snap, log: a.log ?? [], records, same: false, news: [turn], since: 0, undone: 0 };
};

function fakeScene(nTanks: number) {
  const calls = { order: [] as string[], takeover: [] as number[], loaded: 0, turns: [] as TurnRecord[], lives: [] as unknown[], loads: [] as { turn: number; records: TurnRecord[] }[] };
  const cur = { idx: 1, ai: null as string | null };
  const scene: SceneApi = {
    onRemoteLive: (l) => void calls.lives.push(l),
    onRemoteTurn: (r) => {
      calls.turns.push(r);
      calls.order.push(`turn ${r.turn}`);
    },
    loadSnapshot: (snap, records) => {
      calls.order.push('load');
      calls.loaded++;
      calls.loads.push({ turn: snap.turn, records });
    },
    setConn: () => undefined,
    takeover: (i) => {
      calls.takeover.push(i);
      calls.order.push(`takeover ${i}`);
    },
    fullLog: () => [],
    clock: 0,
    matchState: { tanks: Array.from({ length: nTanks }, () => ({ alive: true })), cur, over: false } as never,
  };
  return { scene, calls, cur };
}

describe('OnlineGame', () => {
  const games: OnlineGame[] = [];
  const make = (me: string, ids = ['a', 'b', 'c']) => {
    const f = fakeSession(ids);
    const g = new OnlineGame(f.session, roomOf(ids), me, async () => 'open', believe);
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
    const input = { angle: 45, facing: 1, power: 50, weapon: 0, itemSlot: null } as const;
    const ok = (g: OnlineGame, from: string | undefined, idx: number, ai: boolean, skip: boolean) => g.accepts({ turn: 2, runs: [], input: skip ? null : input, facing: 1, from }, idx, ai, false);
    const { g } = make('c');
    // b 의 탱크(1번) 턴
    expect(ok(g, 'b', 1, false, false)).toBe(true);
    expect(ok(g, 'a', 1, false, false)).toBe(false); // 기준 기기라도 남의 발사는 안 된다
    expect(ok(g, 'a', 1, false, true)).toBe(true); // 기준 기기의 시간 초과
    expect(ok(g, 'c', 1, false, true)).toBe(false); // 기준 기기가 아닌 사람의 시간 초과
    expect(ok(g, undefined, 1, false, false)).toBe(false);
    // AI 탱크 (넘겨받은 탱크 · 2:1 의 AI)
    expect(ok(g, 'a', 3, true, false)).toBe(true);
    const four = make('d', ['a', 'b', 'c', 'd']).g;
    expect(ok(four, 'c', 2, true, false)).toBe(false); // 넘겨받은 내 탱크의 오래된 기록 (c 는 기준 기기 후보가 아니다)
    expect(ok(four, 'c', 2, false, false)).toBe(true);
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

  it('takeover 는 기준 기기(또는 다음 후보)가 보낸 것만 받는다', () => {
    const { f, sc } = make('c', ['a', 'b', 'c', 'd']);
    f.recv({ t: 'takeover', id: 'b', from: 'd' });
    expect(sc.calls.takeover).toEqual([]);
    f.recv({ t: 'takeover', id: 'b', from: 'a' });
    expect(sc.calls.takeover).toEqual([1]);
  });

  it('그 사람이 이미 둔 턴을 돌리는 중에 넘겨받으면, 그 턴이 끝난 뒤에 AI 로 바꾼다 (사람이 쏜 한 발의 계산이 달라지지 않게)', () => {
    const input = { angle: 45, facing: 1, power: 50, weapon: 0, itemSlot: null } as const;
    const { g, f, sc } = make('c');
    Object.assign(sc.scene.matchState, { turn: 4, current: 1 });
    expect(g.accepts({ turn: 4, runs: [], input, facing: 1, from: 'b' }, 1, false, false)).toBe(true);
    f.recv({ t: 'takeover', id: 'b', from: 'a' });
    expect(sc.calls.takeover).toEqual([]);
    g.turnDone(4, 'h4');
    expect(sc.calls.takeover).toEqual([1]);
    // 아직 두지 않은 턴이면 바로
    const m = make('c');
    Object.assign(m.sc.scene.matchState, { turn: 4, current: 1 });
    m.f.recv({ t: 'takeover', id: 'b', from: 'a' });
    expect(m.sc.calls.takeover).toEqual([1]);
  });

  it('떠나기 전에 둔 턴이 아직 뒤에 남아 있으면, 그 턴이 끝난 뒤에 AI 로 바꾼다. 차례가 왔는데 둔 것이 없으면 바로', () => {
    const input = { angle: 45, facing: 1, power: 50, weapon: 0, itemSlot: null } as const;
    const at = (turn: number, current: number) => ({ turn, current, tanks: [{}, {}, {}], snapshot: () => ({ turn }) });
    const m = make('c');
    const go = (turn: number, current: number) => {
      Object.assign(m.sc.scene.matchState, at(turn, current));
      m.g.turnStarted(m.sc.scene.matchState);
    };
    go(3, 2);
    m.f.recv({ t: 'turn', r: { turn: 5, runs: [], input, facing: 1, from: 'b' } });
    m.f.recv({ t: 'takeover', id: 'b', from: 'a' });
    m.g.turnDone(3, 'h3');
    go(4, 0);
    m.g.turnDone(4, 'h4');
    go(5, 1);
    expect(m.sc.calls.takeover).toEqual([]);
    m.g.turnDone(5, 'h5');
    expect(m.sc.calls.takeover).toEqual([1]);
    // 뒤 턴의 기록이라고 꾸민 것이 와 있어도, 그 탱크의 차례가 되면 더 기다리지 않는다
    const k = make('c');
    Object.assign(k.sc.scene.matchState, at(3, 2));
    k.f.recv({ t: 'turn', r: { turn: 200, runs: [], input, facing: 1, from: 'b' } });
    k.f.recv({ t: 'takeover', id: 'b', from: 'a' });
    expect(k.sc.calls.takeover).toEqual([]);
    Object.assign(k.sc.scene.matchState, at(5, 1));
    k.g.turnStarted(k.sc.scene.matchState);
    expect(k.sc.calls.takeover).toEqual([1]);
  });

  it('판 상태를 불러온 뒤에는 넘겨받은 탱크를 먼저 AI 로 적고 나서 기록을 넘긴다 (사람 탱크로 보고 AI 의 기록을 버리지 않게)', async () => {
    vi.useFakeTimers();
    const { g, f, sc } = make('c');
    const vis = (h: boolean) => (g as unknown as { onVisibility(h: boolean): void }).onVisibility(h);
    Object.assign(sc.scene.matchState, { turn: 5, current: 1 });
    vis(true);
    vi.advanceTimersByTime(2500);
    vis(false);
    f.recv({ t: 'takeover', id: 'b', from: 'a' });
    f.recv({ t: 'turn', r: { turn: 5, runs: [], input: null, facing: 1, ai: 1, from: 'a' } });
    sc.calls.order.length = 0;
    f.recv({ t: 'snap', to: 'c', from: 'a', order: ['a', 'b', 'c'], taken: ['b'], snap: { turn: 5 }, records: [], elapsed: 3 });
    await vi.advanceTimersByTimeAsync(0);
    expect(sc.calls.order.slice(sc.calls.order.indexOf('load'))).toEqual(['load', 'takeover 1', 'turn 5']);
    // 새로고침한 기기가 게임 화면을 불러오는 동안 온 것도 같다
    const r = fakeSession(['a', 'b', 'c']);
    const again = new OnlineGame(r.session, roomOf(['a', 'b', 'c']), 'c', async () => 'open', believe);
    games.push(again);
    const got = again.resume(5000);
    r.recv({ t: 'snap', to: 'c', from: 'a', order: ['a', 'b', 'c'], taken: ['b'], snap: { turn: 5 }, records: [], elapsed: 3 });
    r.recv({ t: 'turn', r: { turn: 5, runs: [], input: null, facing: 1, ai: 1, from: 'a' } });
    await got;
    const late = fakeScene(3);
    Object.assign(late.scene.matchState, { turn: 5, current: 1 });
    again.attach(late.scene);
    expect(late.calls.order).toEqual(['takeover 1', 'turn 5']);
  });

  it('30초 가까이 끊겼다 돌아온 뒤에 내 탱크를 넘겨받았다는 소식(sync 목록·takeover·거절)이 오면 판에서 나간다', () => {
    vi.useFakeTimers();
    for (const [out, msg] of [
      [27_000, { t: 'sync', turn: 1, hash: 'x', from: 'a', taken: ['b'] }],
      [27_000, { t: 'takeover', id: 'b', from: 'a' }],
      [27_000, { t: 'snap', to: 'b', from: 'a', denied: true }],
      [20_000, { t: 'takeover', id: 'b', from: 'a' }],
      [20_000, { t: 'snap', to: 'b', from: 'a', denied: true }],
    ] as const) {
      const { g, f } = make('b');
      const kicked = vi.fn();
      g.whenKicked(kicked);
      f.raw.up = false;
      vi.advanceTimersByTime(out);
      f.raw.up = true;
      vi.advanceTimersByTime(500);
      expect(g.frozen()).toBe(true);
      f.recv(msg);
      // 그만큼 끊기지 않았으면 믿지 않는다 (꾸민 말 한마디로 나를 내보내지 못하게)
      expect(kicked).toHaveBeenCalledTimes(out > 25_000 ? 1 : 0);
      if (out < 25_000) continue;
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

  it('이어 가는 중에 온 snap 은 내가 방금 청했을 때, 기준 기기의 답 하나만 본다', () => {
    vi.useFakeTimers();
    const { g, f, sc } = make('c', ['a', 'b', 'c', 'd']);
    const say = (from: string) => f.recv({ t: 'snap', to: 'c', from, snap: {}, records: [], elapsed: 0 });
    say('a');
    expect(sc.calls.loaded).toBe(0);
    const ask = () => {
      g.turnDone(1, 'mine');
      f.recv({ t: 'sync', turn: 1, hash: 'other' + Date.now(), from: 'a' });
    };
    ask();
    expect(f.sent.filter((m) => m.t === 'snapreq').length).toBe(1);
    say('d');
    say('c');
    expect(sc.calls.loaded).toBe(0);
    say('a');
    say('a');
    expect(sc.calls.loaded).toBe(1);
    // 한참 뒤에 온 것은 청한 답이 아니다
    vi.advanceTimersByTime(6000);
    ask();
    vi.advanceTimersByTime(5500);
    say('a');
    expect(sc.calls.loaded).toBe(1);
  });
});

// ---------- 이어진 여러 기기 (장면은 가짜) ----------

type Vis = { onVisibility(h: boolean): void; currentHost(): string };

function linkedNet(ids: string[]) {
  const link = linkedRoom(ids);
  const { session, status } = link;
  const games = new Map<string, OnlineGame>();
  const scenes = new Map<string, ReturnType<typeof fakeScene>>();
  /** 그 기기에서 turn 턴이 시작됐다 (판 상태 = 그 턴) */
  const at = (id: string, turn: number) => {
    Object.assign(scenes.get(id)!.scene.matchState, { turn, current: turn % ids.length });
    games.get(id)!.turnStarted({ snapshot: () => ({ turn, current: turn % ids.length, tanks: ids.map(() => ({ ai: null })) }), turn } as never);
  };
  for (const id of ids) {
    const g = new OnlineGame(session(id), roomOf(ids), id, status(id), believe);
    const sc = fakeScene(ids.length);
    g.attach(sc.scene);
    games.set(id, g);
    scenes.set(id, sc);
    // 기준 기기가 답할 수 있게 턴 시작 상태를 둔다
    at(id, 1);
  }
  return {
    ...link,
    at,
    g: (id: string) => games.get(id)!,
    sc: (id: string) => scenes.get(id)!.calls,
    /** 그 기기의 판에서 승패가 났다 */
    markOver: (id: string) => void Object.assign(scenes.get(id)!.scene.matchState, { over: true }),
    /** 그 기기가 새로고침했다: 판 상태 없는 새 OnlineGame (장면은 아직 없다) */
    reload(id: string) {
      games.get(id)!.dispose();
      const g = new OnlineGame(session(id), roomOf(ids), id, status(id), believe);
      games.set(id, g);
      return g;
    },
    vis: (id: string, h: boolean) => (games.get(id)! as unknown as Vis).onVisibility(h),
    /** 기기마다 생각하는 기준 기기 */
    hosts: () => ids.map((id) => (games.get(id)! as unknown as Vis).currentHost()),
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

  it('물음이 하나 빠져도 (때를 두고 거듭 청하는 것이 끊겨 보여도) 더 나아간 기기 하나만 이어 간다', async () => {
    for (const far of ['a', 'b']) {
      const n = start('a', 'b');
      const near = far === 'a' ? 'b' : 'a';
      n.at('a', 5);
      n.at('b', 5);
      n.cut('a', 'b');
      n.at(far, 6);
      await pass(8000);
      let asked = 0;
      n.net.lose = (m, to) => m.t === 'snapreq' && to === far && ++asked === 2;
      n.heal('a', 'b');
      await pass(5000);
      expect([n.sc(far).loaded, n.sc(near).loaded], far).toEqual([0, 1]);
      expect(n.sc(near).loads[0].turn).toBe(6);
      expect([n.g('a').frozen(), n.g('b').frozen(), new Set(n.hosts()).size]).toEqual([false, false, 1]);
      n.dispose();
    }
  });

  it('더 나아간 기기의 물음을 아직 한 번밖에 듣지 못했어도, 뒤진 기기가 먼저 나서서 이어 가지 않는다', async () => {
    const ids = ['a', 'b', 'c'];
    const n = start(...ids);
    ids.forEach((id) => n.at(id, 5));
    n.cut(...ids);
    n.at('b', 6);
    await pass(8000);
    // b 의 두 번째 물음이 남에게, 남의 두 번째 물음이 b 에게 닿지 않는다: a 는 c 의 물음을 먼저 거듭 듣는다
    const asked = new Map<string, number>();
    n.net.lose = (m, to) => {
      if (m.t !== 'snapreq') return false;
      const nth = (asked.get(m.from + to) ?? 0) + 1;
      asked.set(m.from + to, nth);
      return nth === 2 && (m.from === 'b' || to === 'b');
    };
    n.heal(...ids);
    await pass(6000);
    expect(ids.map((id) => n.sc(id).loads.map((l) => l.turn))).toEqual([[6], [], [6]]);
    expect(ids.map((id) => n.g(id).frozen())).toEqual([false, false, false]);
    expect(new Set(n.hosts()).size).toBe(1);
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
    expect(typeof r === 'object' && [r.snap.turn, r.records.map((x) => x.turn)]).toEqual([5, [5, 6]]);
    // 확인한 기록은 판 상태와 함께 넘긴 것뿐이다 (장면이 붙을 때 또 넘기지 않는다)
    const sc = fakeScene(2);
    g.attach(sc.scene);
    expect(sc.calls.turns).toEqual([]);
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
    const n = start('a', 'b', 'c');
    n.at('a', 5);
    n.at('b', 5);
    n.vis('a', true);
    await pass(2500);
    n.vis('a', false);
    // 이 턴(5)과 다음 턴의 기록이 판 상태보다 먼저 닿는다. 5턴은 c 가 꾸민 것이 b 의 것보다 먼저 왔다
    const d = n.devs.get('a')!;
    const say = (m: NetMsg) => d.msgFns.forEach((f) => f({ g: 1, ...m }));
    say({ t: 'turn', r: rec(5, 'c') });
    say({ t: 'turn', r: rec(5, 'b') });
    say({ t: 'turn', r: { ...rec(6, 'b'), input: null } });
    const before = n.sc('a').turns.length;
    say({ t: 'snap', to: 'a', from: 'b', order: ['b', 'a'], taken: [], snap: { turn: 5, current: 1, tanks: [{ ai: null }, { ai: null }] }, records: [], elapsed: 1 });
    await pass(0);
    // 판 상태를 불러온 뒤에 다시 넘긴다: 써도 되는 기록인지는 장면이 그 턴이 시작될 때 묻는다 (b 의 진짜 답도 왔지만 한 번 청할 때 기기마다 하나만 본다)
    expect(n.sc('a').loads).toEqual([{ turn: 5, records: [] }]);
    expect(n.sc('a').turns.slice(before).map((x) => [x.turn, x.from]).sort()).toEqual([[5, 'b'], [5, 'c'], [6, 'b']]);
  });

  it.each([
    [true, [3, 4], [3]],
    [false, [], []],
  ])('답이 내 판의 앞부분일 뿐이면 내 판의 나머지를 이어 붙이고 내가 둔 것은 다시 보낸다. 갈라진 판이면 버린다 (같은 판 = %s)', async (same, kept, again) => {
    vi.useFakeTimers();
    const f = fakeSession(['a', 'b']);
    const g = new OnlineGame(f.session, roomOf(['a', 'b']), 'a', async () => 'open', (a, k) => ({ ...believe(a, k)!, same }));
    const sc = fakeScene(2);
    const log = [1, 2, 3, 4].map((turn): TurnRecord => ({ turn, runs: [], input: null, facing: 1, used: [], usedAt: [] }));
    sc.scene.fullLog = () => log;
    sc.cur.idx = 0;
    g.attach(sc.scene);
    g.sendTurn(log[2]);
    f.raw.up = false;
    await pass(1000);
    f.raw.up = true;
    await pass(500);
    f.sent.length = 0;
    f.recv({ t: 'snap', to: 'a', from: 'b', order: ['b', 'a'], taken: [], snap: { turn: 3 }, log: log.slice(0, 2), records: [], elapsed: 1 });
    await pass(0);
    expect(sc.calls.loads.map((l) => l.records.map((r) => r.turn))).toEqual([kept]);
    expect(f.sent.filter((m) => m.t === 'turn').map((m) => (m.r as TurnRecord).turn)).toEqual(again);
    g.dispose();
  });

  it.each([
    ['화면을 그대로 두고 몰랐던 기록만 넘긴다', {}, false],
    ['처음부터의 기록이 없으면 다시 불러온다 (기록이 다시 갖춰지게)', { log: null }, true],
    ['화면의 판이 기록과 어긋나 있으면 다시 불러온다', { hash: 'x' }, true],
    ['끊긴 줄 모르고 AI 로 넘긴 탱크가 있으면 다시 불러온다', { took: true }, true],
    ['그 기기도 AI 로 알고 있으면 그대로 둔다', { took: true, taken: ['c'] }, false],
    ['이번 턴을 이미 다른 기록으로 돌리고 있으면 다시 불러온다', { heard: [5], power: 77 }, true],
    ['다음 턴의 기록을 다르게 들어 두었으면 다시 불러온다', { heard: [6], power: 77 }, true],
    ['같은 기록이면 그대로 둔다', { heard: [5, 6] }, false],
  ] as const)('화면을 가린 기기의 답에 새것이 없는 데까지 이미 와 있다: %s', async (_, opt: { log?: null; hash?: string; took?: boolean; taken?: readonly string[]; heard?: readonly number[]; power?: number }, loads) => {
    vi.useFakeTimers();
    const ids = ['a', 'b', 'c'];
    const f = fakeSession(ids);
    const g = new OnlineGame(f.session, roomOf(ids), 'a', async () => 'open', (a, k) => ({ ...believe(a, k)!, same: true, news: [5, 6], end: { turn: 3, hash: 'h3' } }));
    const sc = fakeScene(3);
    const turn = (t: number): TurnRecord => ({ turn: t, runs: [], input: null, facing: 1, used: [], usedAt: [] });
    sc.scene.fullLog = () => (opt.log === null ? null : [1, 2, 3, 4].map(turn));
    g.attach(sc.scene);
    if (opt.took) f.recv({ t: 'takeover', id: 'c', from: 'b' });
    g.turnDone(3, opt.hash ?? 'h3');
    Object.assign(sc.scene.matchState, { turn: 5, current: 1 });
    g.turnStarted({ turn: 5, snapshot: () => ({ turn: 5 }) } as never);
    const vis = (h: boolean) => (g as unknown as { onVisibility(h: boolean): void }).onVisibility(h);
    const ask = async () => {
      vis(true);
      await pass(2500);
      vis(false);
      await pass(0);
      return f.sent.filter((m) => m.t === 'snapreq').at(-1)!.at;
    };
    for (const t of opt.heard ?? []) f.recv({ t: 'turn', r: { ...turn(t), input: opt.power ? rec(t, 'b', opt.power).input : null, from: 'b' } });
    sc.calls.turns.length = 0;
    expect(await ask()).toBe(opt.heard?.includes(5) ? 5 + opt.heard.length : 5);
    f.recv({ t: 'snap', to: 'a', from: 'b', order: ['a', 'c', 'b'], taken: opt.taken ?? [], snap: { turn: 4 }, log: [1, 2, 3].map(turn), records: [4, 5, 6].map((t) => ({ ...turn(t), from: 'b' })), elapsed: 90 });
    await pass(0);
    expect([g.frozen(), g.isHost(), sc.calls.loaded]).toEqual([false, true, loads ? 1 : 0]);
    expect(sc.calls.turns.map((r) => r.turn)).toEqual(loads ? [] : [5, 6]);
    // 이제 6턴까지 안다
    expect(await ask()).toBe(7);
    g.dispose();
  });

  it('판 상태로 받아 안 턴이라도, 사람이 쏜 것은 그 탱크의 주인이 보낸 것으로 이어 붙인다 (답해 준 기기가 아니라)', async () => {
    vi.useFakeTimers();
    const ids = ['a', 'b', 'c', 'd'];
    const f = fakeSession(ids);
    const g = new OnlineGame(f.session, roomOf(ids), 'b', async () => 'open', (a, k) => ({ ...believe(a, k)!, same: true, news: [3, 4].filter((t) => a.records.some((r: TurnRecord) => r.turn === t)) }));
    const sc = fakeScene(4);
    const input = { angle: 45, facing: 1, power: 50, weapon: 0, itemSlot: null } as const;
    // 3턴은 a 가 넘긴 d 의 차례, 4턴은 c 가 쏜 것이다. b 는 둘 다 a 의 답에서 알았다
    const log: TurnRecord[] = [1, 2, 3, 4].map((turn) => ({ turn, runs: [], input: turn === 4 ? input : null, facing: 1, used: [], usedAt: [] }));
    sc.scene.fullLog = () => log.slice(0, 2);
    g.attach(sc.scene);
    const away = async () => {
      f.raw.up = false;
      await pass(1000);
      f.raw.up = true;
      await pass(500);
    };
    const say = (from: string, records: TurnRecord[]) => f.recv({ t: 'snap', to: 'b', from, order: [from, 'b'], taken: [], snap: { turn: 3 }, log: log.slice(0, 2), records, elapsed: 1 });
    await away();
    say('a', [{ ...log[2], from: 'a' }, { ...log[3], from: 'c' }]);
    await pass(0);
    sc.scene.fullLog = () => log;
    for (const [turn, current] of [[3, 3], [4, 2]] as const) {
      Object.assign(sc.scene.matchState, { turn, current });
      g.turnDone(turn, 'h' + turn);
    }
    // 이번에는 그 두 턴을 모르는 d 가 답한다
    await away();
    say('d', []);
    await pass(0);
    expect(sc.calls.loads.map((l) => l.records.map((r) => [r.turn, r.from]))).toEqual([[[3, 'a'], [4, 'c']], [[3, 'a'], [4, 'c']]]);
    g.dispose();
  });

  it('넘겨받았다는 말을 놓쳤다가 목록에서 알면, 벌써 와서 거절된 이번 턴의 AI 기록을 다시 묻는다 (다음 턴의 것은 그 턴에)', async () => {
    vi.useFakeTimers();
    const ids = ['a', 'b', 'c'];
    const f = fakeSession(ids);
    const g = new OnlineGame(f.session, roomOf(ids), 'b', async () => 'open', believe);
    const sc = fakeScene(3);
    Object.assign(sc.scene.matchState, { turn: 4, current: 2 });
    g.attach(sc.scene);
    for (const t of [4, 5]) f.recv({ t: 'turn', r: { ...rec(t, 'a'), ai: 1 } });
    f.recv({ t: 'sync', turn: 4, hash: 'h4', from: 'a', taken: ['c'] });
    expect(sc.calls.order).toEqual(['turn 4', 'turn 5', 'takeover 2', 'turn 4']);
    // 이미 아는 탱크면 다시 묻지 않는다
    f.recv({ t: 'sync', turn: 5, hash: 'h5', from: 'a', taken: ['c'] });
    expect(sc.calls.order.length).toBe(4);
    g.dispose();
  });

  it('판을 다시 받는 중에 답의 목록에서 알았으면, 화면을 새로 불러온 뒤에만 넘긴다', async () => {
    vi.useFakeTimers();
    const ids = ['a', 'b', 'c'];
    const f = fakeSession(ids);
    const g = new OnlineGame(f.session, roomOf(ids), 'b', async () => 'open', believe);
    const sc = fakeScene(3);
    Object.assign(sc.scene.matchState, { turn: 4, current: 2 });
    g.attach(sc.scene);
    f.raw.up = false;
    await pass(1000);
    f.raw.up = true;
    await pass(500);
    f.recv({ t: 'turn', r: { ...rec(4, 'a'), ai: 1 } });
    f.recv({ t: 'snap', to: 'b', from: 'a', order: ['a', 'b', 'c'], taken: ['c'], snap: { turn: 4 }, log: [], records: [], elapsed: 1 });
    await pass(0);
    expect(sc.calls.order.filter((x) => x !== 'takeover 2')).toEqual(['turn 4', 'load', 'turn 4']);
    g.dispose();
  });

  it("끝까지 봤다는 말을 듣고 판을 받는 것은 비웠다 돌아온 것으로 치지 않는다 (그 말은 꾸밀 수 있다)", async () => {
    vi.useFakeTimers();
    const ids = ['a', 'b'];
    const f = fakeSession(ids);
    const on: unknown[] = [];
    const g = new OnlineGame(f.session, roomOf(ids), 'b', async () => 'open', (a, k) => (on.push(k.on), believe(a, k)));
    const sc = fakeScene(2);
    // 5턴은 a 의 차례다
    Object.assign(sc.scene.matchState, { turn: 5, current: 0 });
    g.attach(sc.scene);
    const sees = g as unknown as { sentSince(now: number): number; onVisibility(h: boolean): void };
    const asks = () => f.sent.filter((m) => m.t === 'snapreq').length;
    const answer = () => f.recv({ t: 'snap', to: 'b', from: 'a', order: ids, taken: [], snap: { turn: 5 }, log: [], records: [], elapsed: 1 });
    // 5초 잠들었다 깨어난 바로 뒤에 온 '끝까지 봤다': 판을 다시 받기는 하지만, 깨어난 지 4초가 지나 들은 말은 지금 온 것이다
    await pass(1000);
    vi.setSystemTime(Date.now() + 5000);
    await pass(500);
    f.recv({ t: 'done', from: 'a' });
    await pass(4000);
    expect([asks() > 0, g.frozen(), sees.sentSince(Date.now())]).toEqual([true, true, Date.now()]);
    answer();
    await pass(100);
    expect(g.frozen()).toBe(false);
    // 화면을 가렸다 돌아와 받는 것
    const n0 = asks();
    sees.onVisibility(true);
    await pass(3000);
    sees.onVisibility(false);
    await pass(100);
    expect(asks()).toBeGreaterThan(n0);
    answer();
    await pass(100);
    expect(on).toEqual([true, false]);
    g.dispose();
  });

  it.each([
    ["끝까지 봤다는 말을 듣고 받는 사이에 정말 비웠다 돌아왔으면 비웠다 돌아온 것이다", 'done', 3000, false],
    ["끝까지 봤다는 말을 듣고 받는 사이에 잠깐 가렸다 온 것은 비운 것이 아니다", 'done', 300, true],
    ['정말 비웠다 돌아와 받는 사이에 잠깐 가렸다 와도 비웠다 돌아온 것이다', 'hide', 300, false],
  ] as const)('판을 다시 받는 까닭: %s', async (_, why, ms, going) => {
    vi.useFakeTimers();
    const ids = ['a', 'b'];
    const f = fakeSession(ids);
    const on: unknown[] = [];
    const g = new OnlineGame(f.session, roomOf(ids), 'b', async () => 'open', (a, k) => (on.push(k.on), believe(a, k)));
    const sc = fakeScene(2);
    Object.assign(sc.scene.matchState, { turn: 5, current: 0 });
    g.attach(sc.scene);
    const hide = (h: boolean) => (g as unknown as { onVisibility(h: boolean): void }).onVisibility(h);
    if (why === 'done') {
      f.recv({ t: 'done', from: 'a' });
      await pass(3000);
    } else {
      hide(true);
      await pass(3000);
      hide(false);
      await pass(100);
    }
    expect(g.frozen()).toBe(true);
    hide(true);
    await pass(ms);
    hide(false);
    await pass(100);
    f.recv({ t: 'snap', to: 'b', from: 'a', order: ids, taken: [], snap: { turn: 5 }, log: [], records: [], elapsed: 1 });
    await pass(100);
    expect(on).toEqual([going]);
    g.dispose();
  });

  describe('보낸 기록이 닿지 않은 것 같으면 다시 보낸다', () => {
    /** 5턴(b 의 차례)을 둔 me 의 기기 */
    const shoot = (me: string) => {
      vi.useFakeTimers();
      const ids = ['a', 'b', 'c'];
      const f = fakeSession(ids);
      const g = new OnlineGame(f.session, roomOf(ids), me, async () => 'open', believe);
      n = { dispose: () => g.dispose() } as never;
      const sc = fakeScene(3);
      Object.assign(sc.scene.matchState, { turn: 5, current: 1 });
      g.attach(sc.scene);
      g.sendTurn(me === 'b' ? rec(5, 'b') : { ...rec(5, 'b'), input: null });
      const news = (turn: number, from: string) => f.recv({ t: 'sync', turn, hash: 'x', from, taken: [] });
      const hide = (h: boolean) => (g as unknown as { onVisibility(h: boolean): void }).onVisibility(h);
      return { f, g, news, hide, told: () => f.sent.filter((m) => m.t === 'turn').map((m) => m.r.turn) };
    };

    it('기준 기기가 그 턴을 돌렸다고 알릴 때까지 3초마다', async () => {
      const { f, news, told } = shoot('b');
      await pass(2900);
      expect(told()).toEqual([5]);
      await pass(600);
      expect(told()).toEqual([5, 5]);
      // 앞 턴의 소식 · 기준 기기가 아닌 기기의 소식은 그 턴을 돌렸다는 말이 아니다
      news(4, 'a');
      news(5, 'c');
      await pass(3500);
      expect(told()).toEqual([5, 5, 5]);
      expect(f.sent.filter((m) => m.t === 'turn').every((m) => m.r.from === 'b' && m.r.input.power === 50)).toBe(true);
      news(5, 'a');
      await pass(20_000);
      expect(told()).toEqual([5, 5, 5]);
    });

    it('그 소식이 빠졌으면 다음 턴의 소식으로도 안다', async () => {
      const { news, told } = shoot('b');
      news(6, 'a');
      await pass(10_000);
      expect(told()).toEqual([5]);
    });

    it('내가 기준 기기면 한 번만 보낸다 (받지 못한 기기가 소식을 듣고 청한다)', async () => {
      const { told } = shoot('a');
      await pass(10_000);
      expect(told()).toEqual([5]);
    });

    it('보낸 뒤에 내가 기준 기기가 됐으면 한 번만 더 보낸다 (그 턴의 소식을 보낸 기기가 없다)', async () => {
      const { f, told } = shoot('b');
      f.raw.away.add('a');
      f.presence();
      await pass(3500);
      expect(told()).toEqual([5, 5]);
      await pass(10_000);
      expect(told()).toEqual([5, 5]);
    });

    it('뒤의 것을 보냈어도 앞의 것까지 다시 보낸다: 앞의 것이 없으면 뒤의 것을 돌리지 못한다', async () => {
      const { g, news, told } = shoot('b');
      await pass(2000);
      g.sendTurn(rec(7, 'b'));
      await pass(3500);
      expect(told()).toEqual([5, 7, 5, 7]);
      news(5, 'a');
      await pass(3500);
      expect(told()).toEqual([5, 7, 5, 7, 7]);
      news(7, 'a');
      await pass(10_000);
      expect(told()).toEqual([5, 7, 5, 7, 7]);
    });

    it('기준 기기가 끝내 소식이 없어도 가까운 세 개까지만 다시 보낸다', async () => {
      const { g, told } = shoot('b');
      for (const t of [6, 7, 8, 9]) g.sendTurn(rec(t, 'b'));
      const n0 = told().length;
      await pass(3500);
      expect(told().slice(n0)).toEqual([7, 8, 9]);
    });

    it('화면을 가린 동안에는 보내지 않고, 돌아와 받은 답에 들어 있으면 더 보내지 않는다', async () => {
      const { f, hide, told } = shoot('b');
      hide(true);
      await pass(10_000);
      expect(told()).toEqual([5]);
      hide(false);
      await pass(100);
      f.recv({ t: 'snap', to: 'b', from: 'a', order: ['a', 'b', 'c'], taken: [], snap: { turn: 5 }, log: [], records: [rec(5, 'b')], elapsed: 1 });
      await pass(10_000);
      expect(told()).toEqual([5]);
    });
  });

  it.each([
    ['넘긴 것', { input: null }],
    ['AI 로 둔 것', { ai: 1 }],
  ] as const)('지금 턴이라도 내가 기준 기기로서 %s이면, 그 탱크의 주인이 아니라 내가 보낸 것이다 (닿지 않았으면 다시 보낸다)', async (_, how) => {
    vi.useFakeTimers();
    const ids = ['a', 'b', 'c'];
    const f = fakeSession(ids);
    const g = new OnlineGame(f.session, roomOf(ids), 'a', async () => 'open', (a, k) => ({ ...believe(a, k)!, same: true, news: [] }));
    const sc = fakeScene(3);
    // 4턴은 c 의 차례다
    Object.assign(sc.scene.matchState, { turn: 4, current: 2 });
    const log = [1, 2, 3].map((t): TurnRecord => ({ ...rec(t, 'b'), from: undefined }));
    const last: TurnRecord = { ...rec(4, 'c'), from: undefined, ...how };
    sc.scene.fullLog = () => [...log, last];
    g.attach(sc.scene);
    g.sendTurn(last);
    g.turnDone(4, 'h4');
    f.raw.up = false;
    await pass(1000);
    f.raw.up = true;
    await pass(500);
    f.recv({ t: 'snap', to: 'a', from: 'b', order: ['b', 'a', 'c'], taken: [], snap: { turn: 4 }, log, records: [], elapsed: 1 });
    await pass(0);
    expect(f.sent.filter((m) => m.t === 'turn').map((m) => [m.r.turn, m.r.from])).toEqual([[4, 'a'], [4, 'a']]);
    expect(sc.calls.loads.map((l) => l.records.map((r) => [r.turn, r.from]))).toEqual([[[4, 'a']]]);
    g.dispose();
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

  it('기준 기기가 이미 계산한 턴의 기록이 오지 않으면 판 상태를 다시 청한다 (내 차례는 시간이 지나 넘어갔을 수 있을 때부터)', async () => {
    const n = start('a', 'b');
    // 5턴은 b 의 차례다
    n.at('a', 5);
    n.at('b', 5);
    n.tell('b', { t: 'sync', turn: 5, hash: 'x', from: 'a', taken: [] });
    await pass(15_000);
    expect(sent('b', 'snapreq')).toEqual([]);
    n.at('a', 6);
    n.at('b', 6);
    n.tell('b', { t: 'sync', turn: 6, hash: 'x', from: 'a', taken: [] });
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

