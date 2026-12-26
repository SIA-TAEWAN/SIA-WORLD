import { describe, expect, it } from 'vitest';
import { LobbySession, SEEN_MAX, cleanLobbyMembers, senderOf, visibleChat, type ChatMsg, type LobbyMeta, type Muted } from '../src/net/lobby';
import type { Backend, Channel, Member, NetMsg, Room } from '../src/net/backend';

describe('대기실 presence 값 정리 (cleanLobbyMembers)', () => {
  it('모양이 이상한 meta 를 맞추고, meta 없는 항목은 버리고, 들어온 순서로 정렬한다', () => {
    const list = [
      { key: 'b', meta: { name: 12345, at: '200', room: 7 } },
      { key: 'x', meta: null },
      { key: 'y' },
      { key: 'a', meta: { name: '가'.repeat(30), at: 100, room: 'r1' } },
      { key: 'c', meta: { name: null, at: 'abc' } },
    ] as unknown as Member<LobbyMeta>[];
    const out = cleanLobbyMembers(list);
    expect(out.map((m) => m.key)).toEqual(['c', 'a', 'b']);
    expect(out[0].meta).toEqual({ name: '', at: 0, room: null });
    expect(out[1].meta).toEqual({ name: '가'.repeat(16), at: 100, room: 'r1' });
    expect(out[2].meta).toEqual({ name: '12345', at: 200, room: null });
  });

  it('같은 시각이면 key 순서', () => {
    const list: Member<LobbyMeta>[] = [
      { key: 'z', meta: { name: 'Z', at: 5, room: null } },
      { key: 'm', meta: { name: 'M', at: 5, room: null } },
    ];
    expect(cleanLobbyMembers(list).map((m) => m.key)).toEqual(['m', 'z']);
  });
});

describe('차단한 사람의 채팅 가리기 (visibleChat · LobbySession)', () => {
  const A = '11111111-1111-4111-8111-111111111111';
  const B = '22222222-2222-4222-8222-222222222222';
  /** shared/blocks.js 의 isBlocked 와 같은 규칙: id 를 알면 id 로만, 모를 때만 이름으로 */
  const mutedBy = (ids: string[], names: string[]): Muted => (id, name) => (id ? ids.includes(id) : !!name && names.includes(name));

  it('차단한 사람이 보낸 말과 그 사람이 들고 난 안내만 빠진다', () => {
    const chat: ChatMsg[] = [
      { name: '', text: '대기실에 들어왔어요', at: 1, system: true },
      { name: '가', text: '안녕', at: 2, from: A },
      { name: '나', text: '싫은 말', at: 3, from: B },
      { name: '', text: '나 님이 나갔어요', at: 4, system: true, about: B },
      { name: '', text: '가 님이 나갔어요', at: 5, system: true, about: A },
    ];
    expect(visibleChat(chat, mutedBy([B], ['나'])).map((c) => c.at)).toEqual([1, 2, 5]);
    // 아무도 차단하지 않았으면 그대로 (새 배열)
    const all = visibleChat(chat, () => false);
    expect(all).toEqual(chat);
    expect(all).not.toBe(chat);
  });

  it('보낸 사람 ID 가 없는 말(예전 판본)은 이름으로 가린다 — ID 가 있으면 이름이 같아도 가리지 않는다', () => {
    const chat: ChatMsg[] = [
      { name: '나', text: '예전 판본이 보낸 말', at: 1 },
      { name: '나', text: '닉네임이 같은 다른 사람', at: 2, from: A },
    ];
    expect(visibleChat(chat, mutedBy([B], ['나'])).map((c) => c.at)).toEqual([2]);
  });

  it('senderOf: 글자가 아닌 값 · 빈 글자는 없음, 긴 값은 64자까지', () => {
    expect(senderOf(A)).toBe(A);
    expect(senderOf('')).toBeUndefined();
    expect(senderOf(123)).toBeUndefined();
    expect(senderOf(null)).toBeUndefined();
    expect(senderOf({ toString: () => A })).toBeUndefined();
    expect(senderOf('x'.repeat(200))).toHaveLength(64);
  });

  function fake() {
    const sent: NetMsg[] = [];
    let pres: ((m: Member<LobbyMeta>[]) => void) | null = null;
    let msg: ((m: NetMsg) => void) | null = null;
    const ch: Channel<LobbyMeta> = {
      onPresence: (cb) => void (pres = cb),
      onMessage: (cb) => void (msg = cb),
      join: async () => undefined,
      track: async () => undefined,
      send: (m: NetMsg) => void sent.push(m),
      leave: async () => undefined,
    } as Channel<LobbyMeta>;
    const backend = { channel: () => ch } as unknown as Backend;
    return { sent, backend, presence: (l: Member<LobbyMeta>[]) => pres!(l), message: (m: NetMsg) => msg!(m) };
  }

  it('대기실 채팅: 보낼 때 내 ID 를 함께 보내고, 받은 말의 ID 는 글자일 때만 적는다', () => {
    const f = fake();
    const sess = new LobbySession(f.backend, 'main', { id: A, name: '가' });
    sess.sendChat('  안녕  ');
    expect(f.sent).toEqual([{ t: 'chat', name: '가', text: '안녕', from: A }]);
    expect(sess.chat.at(-1)).toMatchObject({ name: '가', text: '안녕', from: A });

    f.message({ t: 'chat', name: '나', text: '반가워', from: B });
    f.message({ t: 'chat', name: '다', text: '예전 판본' });
    f.message({ t: 'chat', name: '라', text: '이상한 값', from: { id: B } });
    expect(sess.chat.slice(-3).map((c) => c.from)).toEqual([B, undefined, undefined]);
    // 차단한 사람(B)의 말만 빠진다 — 받은 것은 그대로 들고 있다 (풀면 다시 보인다)
    expect(visibleChat(sess.chat, mutedBy([B], [])).map((c) => c.text)).toEqual(['안녕', '예전 판본', '이상한 값']);
    expect(sess.chat).toHaveLength(4);
  });

  it('들고 나는 안내에는 그 사람 ID 가 붙는다 (차단한 사람의 안내를 가릴 수 있게)', () => {
    const f = fake();
    const sess = new LobbySession(f.backend, 'main', { id: A, name: '가' });
    const me = { key: A, meta: { name: '가', at: 1, room: null } };
    const other = { key: B, meta: { name: '나', at: 2, room: null } };
    f.presence([me]);
    f.presence([me, other]);
    f.presence([me]);
    expect(sess.chat.map((c) => [c.text, c.about])).toEqual([
      ['나 님이 들어왔어요', B],
      ['나 님이 나갔어요', B],
    ]);
    expect(visibleChat(sess.chat, mutedBy([B], []))).toEqual([]);
  });

  it('차단한 사람이 말을 쏟아 내도 남들의 말이 밀려 나가지 않는다 (넘치면 가려진 줄부터 버린다)', () => {
    const f = fake();
    const sess = new LobbySession(f.backend, 'main', { id: A, name: '가' });
    sess.muted = mutedBy([B], []);
    const C = '33333333-3333-4333-8333-333333333333';
    for (let i = 0; i < 5; i++) f.message({ t: 'chat', name: '다', text: `남의 말 ${i}`, from: C });
    for (let i = 0; i < 200; i++) f.message({ t: 'chat', name: '나', text: `도배 ${i}`, from: B });
    expect(sess.chat.length).toBe(60);
    expect(visibleChat(sess.chat, sess.muted).map((c) => c.text)).toEqual(['남의 말 0', '남의 말 1', '남의 말 2', '남의 말 3', '남의 말 4']);
    // 가려진 줄 가운데서는 오래된 것부터 버린다 (가장 최근 것이 남는다)
    expect(sess.chat.at(-1)?.text).toBe('도배 199');
    // 차단하지 않았을 때는 예전처럼 오래된 순서로 버린다
    const g = fake();
    const plain = new LobbySession(g.backend, 'main', { id: A, name: '가' });
    for (let i = 0; i < 70; i++) g.message({ t: 'chat', name: '나', text: `말 ${i}`, from: B });
    expect(plain.chat.length).toBe(60);
    expect(plain.chat[0].text).toBe('말 10');
  });

  it('muted 가 예외를 내도 채팅은 그대로 쌓이고 60줄을 넘지 않는다', () => {
    const f = fake();
    const sess = new LobbySession(f.backend, 'main', { id: A, name: '가' });
    sess.muted = () => {
      throw new Error('공용 모듈 오류');
    };
    for (let i = 0; i < 65; i++) f.message({ t: 'chat', name: '나', text: `말 ${i}`, from: B });
    expect(sess.chat.length).toBe(60);
    expect(sess.chat[0].text).toBe('말 5');
  });

  it('seenName: 접속자 명단에서 본 사람의 이름 — 나간 뒤에도 남고, 명단에 없던 ID 는 없다', () => {
    const f = fake();
    const sess = new LobbySession(f.backend, 'main', { id: A, name: '가' });
    const me: Member<LobbyMeta> = { key: A, meta: { name: '가', at: 1, room: null } };
    const other: Member<LobbyMeta> = { key: B, meta: { name: '나', at: 2, room: null } };
    expect(sess.seenName(B)).toBeUndefined();
    f.presence([me, other]);
    expect(sess.seenName(B)).toBe('나');
    expect(sess.seenName(A)).toBe('가');
    // 나가도 남는다 (나간 사람의 말에서도 프로필 · 신고로 갈 수 있게)
    f.presence([me]);
    expect(sess.seenName(B)).toBe('나');
    // 이름을 바꿔 다시 들어오면 새 이름
    f.presence([me, { key: B, meta: { name: '나나', at: 3, room: null } }]);
    expect(sess.seenName(B)).toBe('나나');
    // 말에 적어 보낸 ID 는 명단이 아니다
    const C = '33333333-3333-4333-8333-333333333333';
    f.message({ t: 'chat', name: '다', text: '명단에 없는 사람', from: C });
    expect(sess.seenName(C)).toBeUndefined();
    expect(sess.seenName(undefined)).toBeUndefined();
    expect(sess.seenName('')).toBeUndefined();
  });

  it('seenName: SEEN_MAX 명까지만 기억하고, 지금 있는 사람은 잊지 않는다', () => {
    const f = fake();
    const sess = new LobbySession(f.backend, 'main', { id: A, name: '가' });
    const me: Member<LobbyMeta> = { key: A, meta: { name: '가', at: 1, room: null } };
    f.presence([me]);
    // 한 명씩 들어왔다 나간다 (SEEN_MAX 보다 많이)
    for (let i = 0; i < SEEN_MAX + 50; i++) f.presence([me, { key: `u${i}`, meta: { name: `n${i}`, at: 10 + i, room: null } }]);
    expect(sess.seenName('u0')).toBeUndefined();
    expect(sess.seenName(`u${SEEN_MAX + 49}`)).toBe(`n${SEEN_MAX + 49}`);
    // 처음부터 계속 있던 나는 그대로
    expect(sess.seenName(A)).toBe('가');
  });
});

describe('방 하나 따라가기 (빠른 대전 방 — 대기실 목록에 없는 방)', () => {
  const A = '11111111-1111-4111-8111-111111111111';
  const B = '22222222-2222-4222-8222-222222222222';
  const room = (id: string, over: Partial<Room> = {}): Room => ({
    id, lobby: 'main', name: id, map: 'random', status: 'waiting', seed: null, host_id: A, game_no: 0, created_at: '',
    players: [{ id: A, name: '가', tank: 'tiger', team: 0, items: [] }], ...over,
  });
  function fake() {
    const state = { listed: [] as Room[], one: new Map<string, Room | null>(), reads: [] as string[], hold: null as null | Promise<void> };
    let pres: ((m: Member<LobbyMeta>[]) => void) | null = null;
    const ch = {
      onPresence: (cb: (m: Member<LobbyMeta>[]) => void) => void (pres = cb), onMessage: () => undefined,
      join: async () => undefined, track: async () => undefined, send: () => undefined, leave: async () => undefined,
    } as unknown as Channel<LobbyMeta>;
    const backend = {
      channel: () => ch,
      listRooms: async () => state.listed,
      getRoom: async (id: string) => {
        state.reads.push(id);
        const r = state.one.get(id) ?? null;
        if (state.hold) await state.hold;
        return r;
      },
      sweepRooms: async () => undefined,
    } as unknown as Backend;
    const sess = new LobbySession(backend, 'main', { id: A, name: '가' });
    return { state, sess, presence: (l: Member<LobbyMeta>[]) => pres!(l) };
  }

  it('따라가는 방은 room(id) 로 보이고, 목록 화면(visibleRooms)에는 나오지 않는다', async () => {
    const f = fake();
    const listed = room('r1');
    const q = room('q1', { lobby: '~quick', quick_code: 'qabcd1' });
    f.state.listed = [listed];
    f.presence([{ key: A, meta: { name: '가', at: 1, room: 'r1' } }]);
    let drawn = 0;
    f.sess.subscribe(() => drawn++);
    f.sess.follow('q1', q);
    expect(drawn).toBe(1);
    expect(f.sess.room('q1')).toBe(q);
    // 목록을 다시 읽어도 남는다 (서버가 그 방을 다시 준다)
    const q2 = { ...q, players: [...q.players, { id: B, name: '나', tank: 'rabbit' as const, team: 1 as const, items: [] }] };
    f.state.one.set('q1', q2);
    await f.sess.refetch();
    expect(f.sess.rooms.map((r) => r.id)).toEqual(['r1', 'q1']);
    expect(f.sess.room('q1')?.players).toHaveLength(2);
    expect(f.sess.visibleRooms().map((r) => r.id)).toEqual(['r1']);
    // 빠른 대전 방 표시가 없는 방이라도 따라가는 방은 목록에 내지 않는다 · 목록에 섞여 온 빠른 대전 방도 내지 않는다
    f.state.listed = [listed, room('q9', { quick_code: 'qzzzz9' })];
    f.presence([{ key: A, meta: { name: '가', at: 1, room: 'r1' } }, { key: B, meta: { name: '나', at: 2, room: 'q9' } }]);
    await f.sess.refetch();
    expect(f.sess.visibleRooms().map((r) => r.id)).toEqual(['r1']);
  });

  it('따라가는 방이 사라지면 rooms 에서도 빠진다 · 그만 따라가기는 그 방일 때만', async () => {
    const f = fake();
    f.sess.follow('q1', room('q1', { quick_code: 'qabcd1' }));
    // 다른 방 이름으로는 풀리지 않는다 (늦게 온 정리가 새 방을 놓치게 하지 않는다)
    f.sess.unfollow('q0');
    expect(f.sess.room('q1')).toBeDefined();
    f.state.one.set('q1', null);
    await f.sess.refollow();
    expect(f.sess.room('q1')).toBeUndefined();
    // 방이 다시 보이면 다시 들어온다 (아직 따라가는 중이다)
    f.state.one.set('q1', room('q1', { status: 'playing', game_no: 1 }));
    await f.sess.refollow();
    expect(f.sess.room('q1')?.status).toBe('playing');
    f.sess.unfollow('q1');
    expect(f.sess.rooms).toEqual([]);
    f.state.reads.length = 0;
    await f.sess.refollow();
    await f.sess.refetch();
    expect(f.state.reads).toEqual([]);
  });

  it('읽는 사이 다른 방을 따라가게 됐으면 늦게 온 답은 버린다', async () => {
    const f = fake();
    f.sess.follow('q1', room('q1'));
    f.state.one.set('q1', room('q1', { status: 'playing', game_no: 1 }));
    let open!: () => void;
    f.state.hold = new Promise<void>((r) => (open = r));
    const slow = f.sess.refollow();
    const slow2 = f.sess.refetch();
    f.sess.follow('q2', room('q2'));
    open();
    await Promise.all([slow, slow2]);
    expect(f.sess.rooms.map((r) => [r.id, r.status])).toEqual([['q2', 'waiting']]);
  });

  it('그만 따라갔다가 같은 방을 다시 따라가면, 그 전에 시작한 읽기의 답은 버린다 (시작된 판이 대기 중으로 되돌아가지 않게)', async () => {
    for (const read of ['refollow', 'refetch'] as const) {
      const f = fake();
      f.sess.follow('q1', room('q1'));
      f.state.one.set('q1', room('q1'));
      let open!: () => void;
      f.state.hold = new Promise<void>((r) => (open = r));
      const slow = f.sess[read]();
      f.sess.unfollow('q1');
      f.sess.follow('q1', room('q1', { status: 'playing', game_no: 1 }));
      open();
      await slow;
      expect(f.sess.room('q1')?.status, read).toBe('playing');
      // 그 뒤에 시작한 읽기는 받는다
      f.state.hold = null;
      f.state.one.set('q1', null);
      await f.sess[read]();
      expect(f.sess.room('q1'), read).toBeUndefined();
    }
  });

  it('그만 따라간 뒤에 늦게 온 답은 넣지 않는다 (목록에 빠른 대전 방이 나오지 않게)', async () => {
    for (const read of ['refollow', 'refetch'] as const) {
      const f = fake();
      f.sess.follow('q1', room('q1'));
      f.state.one.set('q1', room('q1'));
      let open!: () => void;
      f.state.hold = new Promise<void>((r) => (open = r));
      const slow = f.sess[read]();
      f.sess.unfollow('q1');
      open();
      await slow;
      expect(f.sess.rooms, read).toEqual([]);
    }
  });

  it('먼저 시작한 읽기의 답이 나중에 와도 새 줄을 덮지 않는다', async () => {
    for (const read of ['refollow', 'refetch'] as const) {
      const f = fake();
      f.sess.follow('q1', room('q1'));
      f.state.one.set('q1', room('q1'));
      let open!: () => void;
      f.state.hold = new Promise<void>((r) => (open = r));
      const slow = f.sess[read]();
      f.state.hold = null;
      f.state.one.set('q1', room('q1', { status: 'playing', game_no: 1 }));
      await f.sess.refollow();
      open();
      await slow;
      expect(f.sess.room('q1')?.status, read).toBe('playing');
    }
  });
});
