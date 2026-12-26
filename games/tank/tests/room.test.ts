import { describe, expect, it } from 'vitest';
import { RoomSession, roomSweeper, type RoomMeta } from '../src/net/room';
import type { Backend, Channel, Member, NetMsg } from '../src/net/backend';

describe('대기방에서 끊긴 사람을 빼는 기기 (roomSweeper)', () => {
  const v = (p: Partial<Parameters<typeof roomSweeper>[1]> = {}) => ({
    me: 'a',
    meWatching: true,
    present: new Set(['a', 'b', 'c']),
    watching: new Set(['b', 'c']),
    ...p,
  });

  it('방 화면을 보고 있는 명단 첫 사람', () => {
    expect(roomSweeper(['a', 'b', 'c'], v())).toBe('a');
    expect(roomSweeper(['a', 'b', 'c'], v({ me: 'c', watching: new Set(['a', 'b']) }))).toBe('a');
  });

  it('결과 화면에 머물거나 탭을 숨긴 첫 사람은 건너뛴다', () => {
    // 내가(a) 결과 화면에 있으면 b 가 맡는다
    expect(roomSweeper(['a', 'b', 'c'], v({ meWatching: false }))).toBe('b');
    // b 입장: a 는 접속해 있지만 방 화면을 안 본다(숨은 아이폰 탭 등) → b 가 맡는다
    expect(roomSweeper(['a', 'b', 'c'], v({ me: 'b', watching: new Set(['c']) }))).toBe('b');
  });

  it('접속이 안 보이는 사람은 맡지 않는다', () => {
    expect(roomSweeper(['a', 'b', 'c'], v({ me: 'c', present: new Set(['c']), watching: new Set(['a', 'b']) }))).toBe('c');
  });

  it('아무도 방 화면을 안 보면 null', () => {
    expect(roomSweeper(['a', 'b'], v({ meWatching: false, watching: new Set() }))).toBeNull();
  });
});

describe('RoomSession 방 화면 표시', () => {
  function fake() {
    const tracked: RoomMeta[] = [];
    let pres: ((m: Member<RoomMeta>[]) => void) | null = null;
    const ch: Channel<RoomMeta> = {
      onPresence: (cb) => void (pres = cb),
      onMessage: () => undefined,
      join: async (m) => void tracked.push(m),
      track: async (m) => void tracked.push(m),
      send: (_m: NetMsg) => undefined,
      leave: async () => undefined,
    } as Channel<RoomMeta>;
    const backend = { channel: () => ch } as unknown as Backend;
    return { tracked, backend, emit: (l: Member<RoomMeta>[]) => pres!(l) };
  }

  it('setWatching 은 바뀔 때만 접속 정보에 올리고, 다른 기기의 watch 를 모은다', async () => {
    const f = fake();
    const rs = new RoomSession(f.backend, 'r1', { id: 'a', name: '가' });
    await rs.join();
    expect(f.tracked.at(-1)?.watch).toBeUndefined();
    await rs.setWatching(true);
    await rs.setWatching(true);
    expect(f.tracked.filter((m) => m.watch)).toHaveLength(1);
    expect(rs.meWatching).toBe(true);
    f.emit([
      { key: 'a', meta: { name: '가', watch: true } },
      { key: 'b', meta: { name: '나', watch: true } },
      { key: 'c', meta: { name: '다' } },
    ]);
    expect([...rs.watching]).toEqual(['b']);
    expect(rs.isSweeper(['a', 'b', 'c'])).toBe(true);
    await rs.setWatching(false);
    expect(f.tracked.at(-1)?.watch).toBeUndefined();
    expect(rs.isSweeper(['a', 'b', 'c'])).toBe(false);
  });

  it('첫 접속 목록을 받기 전에는 빼는 일을 맡지 않는다', async () => {
    const f = fake();
    const rs = new RoomSession(f.backend, 'r1', { id: 'a', name: '가' });
    await rs.join();
    await rs.setWatching(true);
    expect(rs.isSweeper(['a', 'b'])).toBe(false);
    f.emit([{ key: 'a', meta: { name: '가', watch: true } }]);
    expect(rs.isSweeper(['a', 'b'])).toBe(true);
  });
});

describe('RoomSession: 연결 · 판이 끝난 뒤의 채널', () => {
  function fake(connected?: () => boolean) {
    const tracked: RoomMeta[] = [];
    let pres: ((m: Member<RoomMeta>[]) => void) | null = null;
    let msg: ((m: NetMsg) => void) | null = null;
    let left = 0;
    const ch: Channel<RoomMeta> = {
      onPresence: (cb) => void (pres = cb),
      onMessage: (cb) => void (msg = cb),
      join: async (m) => void tracked.push(m),
      track: async (m) => void tracked.push(m),
      send: (_m: NetMsg) => undefined,
      leave: async () => void left++,
      ...(connected ? { connected } : {}),
    } as Channel<RoomMeta>;
    return { tracked, backend: { channel: () => ch } as unknown as Backend, emit: (l: Member<RoomMeta>[]) => pres!(l), recv: (m: NetMsg) => msg!(m), left: () => left };
  }

  it('online: 채널이 끊긴 것을 알면 false. 끊긴 것을 말해 주지 않는 채널은 이어진 것으로 본다', () => {
    let up = true;
    const rs = new RoomSession(fake(() => up).backend, 'r1', { id: 'a', name: '가' });
    expect(rs.online()).toBe(true);
    up = false;
    expect(rs.online()).toBe(false);
    expect(new RoomSession(fake().backend, 'r1', { id: 'a', name: '가' }).online()).toBe(true);
  });

  it('linger: 화면을 떠난 뒤에도 판 메시지는 계속 듣는다. 접속 · 채팅 · 감정 표현 · 새 판본 알림과 방 화면을 보는 표시는 그친다', async () => {
    const f = fake();
    const rs = new RoomSession(f.backend, 'r1', { id: 'a', name: '가' });
    const heard: string[] = [];
    rs.on((m) => heard.push(m.t));
    rs.onPresence(() => heard.push('presence'));
    rs.onChat(() => heard.push('chat'));
    rs.onEmote(() => heard.push('emote'));
    rs.onNewerVersion = () => heard.push('newer');
    await rs.join();
    await rs.setWatching(true);
    rs.linger();
    await Promise.resolve();
    expect(f.tracked.at(-1)?.watch).toBeUndefined();
    f.emit([{ key: 'b', meta: { name: '나', ver: 99 } }]);
    f.recv({ t: 'chat', name: '나', text: '안녕', from: 'b' });
    f.recv({ t: 'emote', from: 'b', i: 0 });
    f.recv({ t: 'snapreq', from: 'b' });
    expect(heard).toEqual(['snapreq']);
    // 접속 목록은 계속 따라간다 · 채널은 떠날 때까지 열려 있다
    expect(rs.present.has('b')).toBe(true);
    expect(f.left()).toBe(0);
    await rs.leave();
    f.recv({ t: 'snapreq', from: 'b' });
    expect(heard).toEqual(['snapreq']);
    expect(f.left()).toBe(1);
  });
});

describe('RoomSession: 차단한 사람의 말 · 감정 표현은 받을 때 버린다', () => {
  const ME = '11111111-1111-4111-8111-111111111111';
  const BAD = '22222222-2222-4222-8222-222222222222';
  const OK = '33333333-3333-4333-8333-333333333333';

  function fake() {
    let msg: ((m: NetMsg) => void) | null = null;
    const ch: Channel<RoomMeta> = {
      onPresence: () => undefined,
      onMessage: (cb) => void (msg = cb),
      join: async () => undefined,
      track: async () => undefined,
      send: (_m: NetMsg) => undefined,
      leave: async () => undefined,
    } as Channel<RoomMeta>;
    const backend = { channel: () => ch } as unknown as Backend;
    return { backend, message: (m: NetMsg) => msg!(m) };
  }
  /** shared/blocks.js 의 isBlocked 와 같은 규칙: id 를 알면 id 로만, 모를 때만 이름으로 */
  const muted = (id: string | null | undefined, name: string | null | undefined) => (id ? id === BAD : name === '나쁜말');

  it('채팅: 차단한 사람의 말은 기록에도 알림에도 들어가지 않는다 (ID 가 없으면 이름으로)', () => {
    const f = fake();
    const rs = new RoomSession(f.backend, 'r1', { id: ME, name: '가' });
    rs.muted = muted;
    let told = 0;
    rs.onChat(() => told++);
    f.message({ t: 'chat', name: '나쁜말', text: '싫은 말', from: BAD });
    f.message({ t: 'chat', name: '나쁜말', text: '예전 판본으로 보낸 싫은 말' });
    expect(rs.chat).toEqual([]);
    expect(told).toBe(0);
    f.message({ t: 'chat', name: '다', text: '안녕', from: OK });
    // 이름은 같아도 ID 가 다른 사람은 가리지 않는다
    f.message({ t: 'chat', name: '나쁜말', text: '닉네임만 같은 사람', from: OK });
    expect(rs.chat.map((c) => c.text)).toEqual(['안녕', '닉네임만 같은 사람']);
    expect(told).toBe(2);
    // 내가 보낸 말은 그대로
    rs.sendChat('내 말');
    expect(rs.chat.at(-1)).toMatchObject({ text: '내 말', from: ME });
  });

  it('감정 표현: 차단한 사람의 것은 알리지 않는다', () => {
    const f = fake();
    const rs = new RoomSession(f.backend, 'r1', { id: ME, name: '가' });
    rs.muted = muted;
    const got: [string, number][] = [];
    rs.onEmote((from, i) => got.push([from, i]));
    f.message({ t: 'emote', from: BAD, i: 0 });
    f.message({ t: 'emote', from: OK, i: 1 });
    expect(got).toEqual([[OK, 1]]);
  });

  it('판 진행 메시지는 차단과 상관없이 그대로 전달된다 (같은 판은 이어진다)', () => {
    const f = fake();
    const rs = new RoomSession(f.backend, 'r1', { id: ME, name: '가' });
    rs.muted = () => true;
    const got: NetMsg[] = [];
    rs.on((m) => got.push(m));
    f.message({ t: 'turn', from: BAD, n: 3 });
    expect(got).toEqual([{ t: 'turn', from: BAD, n: 3 }]);
  });

  it('muted 가 예외를 내면 말은 그대로 보인다', () => {
    const f = fake();
    const rs = new RoomSession(f.backend, 'r1', { id: ME, name: '가' });
    rs.muted = () => {
      throw new Error('공용 모듈 오류');
    };
    f.message({ t: 'chat', name: '다', text: '안녕', from: OK });
    expect(rs.chat.map((c) => c.text)).toEqual(['안녕']);
  });

  it('기본값: 아무도 가리지 않는다', () => {
    const f = fake();
    const rs = new RoomSession(f.backend, 'r1', { id: ME, name: '가' });
    f.message({ t: 'chat', name: '나쁜말', text: '보임', from: BAD });
    expect(rs.chat).toHaveLength(1);
  });

  it('dropMuted: 받은 뒤에 차단한 사람의 말을 버리고 알린다 (내 말 · 남의 말은 그대로)', () => {
    const f = fake();
    const rs = new RoomSession(f.backend, 'r1', { id: ME, name: '가' });
    f.message({ t: 'chat', name: '나쁜말', text: '차단하기 전에 온 말', from: BAD });
    f.message({ t: 'chat', name: '다', text: '안녕', from: OK });
    rs.sendChat('내 말');
    const same = rs.chat;
    let told = 0;
    rs.onChat(() => told++);
    // 아직 차단하지 않았다 → 그대로, 알리지 않는다
    rs.dropMuted();
    expect(rs.chat).toHaveLength(3);
    expect(told).toBe(0);
    rs.muted = muted;
    rs.dropMuted();
    expect(rs.chat.map((c) => c.text)).toEqual(['안녕', '내 말']);
    expect(rs.chat).toBe(same); // 같은 배열을 고친다 (게임 중 채팅이 이 배열을 들고 있다)
    expect(told).toBe(1);
    rs.dropMuted();
    expect(told).toBe(1);
  });
});
