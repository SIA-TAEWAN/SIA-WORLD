import type { Backend, Channel, Member, Room, RoomPlayer } from './backend';

/** 대기실 최대 동시 접속 인원 기본값 (운영 설정 app_settings.tank_lobby_max가 있으면 그 값. 2026-11-18부터 모든 게임 30명) */
export const LOBBY_MAX = 30;

export interface LobbyMeta {
  name: string;
  /** 들어온 시각 (먼저 온 사람이 우선) */
  at: number;
  room: string | null;
}

export interface ChatMsg {
  name: string;
  text: string;
  at: number;
  system?: boolean;
  /** 보낸 사람 ID (게임방 말풍선을 그 사람 자리에 띄울 때 · 차단한 사람의 말을 가릴 때. 예전 판본이 보낸 글에는 없다 → 이름으로 찾는다) */
  from?: string;
  /** 안내 글(system)이 누구 이야기인가 (들어왔어요 · 나갔어요 의 그 사람 ID) — 차단한 사람의 안내를 가릴 때 */
  about?: string;
}

/**
 * 차단한 사람인가 (shared/blocks.js 의 isBlocked 와 같은 모양: id 를 알면 id 로만, 모를 때만 이름으로).
 * 화면이 넘긴다 (net/world.ts 의 isBlocked) — 이 파일은 차단 목록을 모른다.
 */
export type Muted = (id: string | null | undefined, name: string | null | undefined) => boolean;

/**
 * 화면에 보일 채팅: 차단한 사람이 보낸 말과 그 사람이 들고 난 안내를 뺀다.
 * 받을 때 버리지 않고 그릴 때 거른다 → 차단하면 앞서 온 말도 바로 사라지고, 풀면 다시 보인다.
 * 보낸 사람은 기기가 스스로 적어 보내는 값이다 (고친 프로그램은 꾸밀 수 있다) — 보통의 화면에서 가리는 것까지가 이 기능의 몫이다.
 */
export function visibleChat<T extends ChatMsg>(chat: readonly T[], muted: Muted): T[] {
  return chat.filter((c) => (c.system ? !(c.about && muted(c.about, null)) : !muted(c.from, c.name)));
}

/** 받은 값에서 보낸 사람 ID 를 꺼낸다 (글자가 아니거나 비었으면 없음) */
export function senderOf(v: unknown): string | undefined {
  return typeof v === 'string' && v ? v.slice(0, 64) : undefined;
}

export class LobbyFullError extends Error {}

/** 대기실에서 본 사람을 몇 명까지 기억하나 (오래 안 보인 사람부터 잊는다) */
export const SEEN_MAX = 200;

/**
 * 다른 기기가 presence 로 보낸 meta 는 그 기기가 마음대로 정한다 → 쓰기 전에 모양을 맞춘다.
 * meta 가 없는 항목은 버리고, 이름은 글자(16자까지) · 들어온 시각은 숫자 · 방은 글자 또는 null.
 * (이름이 글자가 아니면 대기실 그리기가, meta 가 없으면 정렬이 예외로 멈췄다)
 */
export function cleanLobbyMembers(list: readonly Member<LobbyMeta>[]): Member<LobbyMeta>[] {
  const out: Member<LobbyMeta>[] = [];
  for (const m of list) {
    const meta = m?.meta as Partial<LobbyMeta> | null | undefined;
    if (!m || typeof m.key !== 'string' || !meta || typeof meta !== 'object') continue;
    out.push({
      ...m,
      meta: {
        name: String(meta.name ?? '').slice(0, 16),
        at: Number(meta.at) || 0,
        room: typeof meta.room === 'string' ? meta.room : null,
      },
    });
  }
  return out.sort((a, b) => a.meta.at - b.meta.at || a.key.localeCompare(b.key));
}

/** 대기실 하나 = 실시간 채널 lobby:{코드}. 접속자 목록, 채팅, 게임방 목록 */
export class LobbySession {
  private ch: Channel<LobbyMeta>;
  members: Member<LobbyMeta>[] = [];
  rooms: Room[] = [];
  chat: ChatMsg[] = [];
  private meta: LobbyMeta;
  private listeners = new Set<() => void>();
  private unwatch: (() => void) | null = null;
  private poll: ReturnType<typeof setInterval> | null = null;
  private refetchTimer: ReturnType<typeof setTimeout> | null = null;
  private known = new Set<string>();
  /**
   * 이 대기실에서 접속자 명단으로 본 사람 (ID → 그때의 이름): 지금 있는 사람과, 있다가 나간 사람.
   * 채팅 줄의 이름 단추가 누구의 프로필을 여는지 확인할 때 쓴다 (seenName) — 말에 적힌 보낸 사람만 믿지 않는다.
   */
  private seen = new Map<string, string>();
  /** 이 대기실의 최대 인원 (들어갈 때 서버 설정을 읽는다) */
  max = LOBBY_MAX;
  /** 게임이 화면에 떠 있나 (화면 쪽이 정한다) — 그동안은 8초마다 방 목록을 다시 읽지 않는다 */
  busy: () => boolean = () => false;
  /**
   * 차단한 사람인가 (화면이 정한다 — net/world.ts 의 isBlocked). 여기서는 채팅이 넘칠 때 무엇부터 버릴지에만 쓴다:
   * 그릴 때 가리는 것은 visibleChat 이 한다 (받은 말은 들고 있어야 풀었을 때 다시 보인다).
   */
  muted: Muted = () => false;
  /** 대기실 목록에서 읽은 방 (rooms = 이것 + 따라가는 방) */
  private listed: Room[] = [];
  /**
   * 따라가는 방 (빠른 대전 방): 대기실 목록(listRooms)에 없는 방 하나를 id 로 같이 읽어 rooms 에 넣는다 —
   * room(id) · myRoom() 이 보통 방과 똑같이 동작한다. 목록 화면에는 나오지 않는다 (visibleRooms)
   */
  private followId: string | null = null;
  private followed: Room | null = null;
  /**
   * 따라가는 방을 읽은 횟수 (시작한 순서) · 지금 가진 줄이 몇 번째 것인가. 먼저 시작했는데 늦게 온 답은 버린다 (take):
   * 만나던 방을 그만 따라갔다가 판이 열려 다시 따라갈 때, 앞서 읽던 '대기 중'이 이제야 와서 새 줄을 덮으면
   * 시작하지 않은 방으로 알고 하던 판에서 나가 버린다 (ui/online.ts enterRoom)
   */
  private reads = 0;
  private have = 0;
  private onShow: (() => void) | null = null;

  constructor(
    readonly backend: Backend,
    readonly code: string,
    readonly me: { id: string; name: string },
  ) {
    this.meta = { name: me.name, at: Date.now(), room: null };
    this.ch = backend.channel<LobbyMeta>(`lobby:${code}`, me.id);
    this.ch.onPresence((list) => {
      const sorted = cleanLobbyMembers(list);
      // 들고 나는 사람 알림
      const keys = new Set(sorted.map((m) => m.key));
      if (this.known.size) {
        for (const m of sorted) if (!this.known.has(m.key) && m.key !== me.id) this.system(`${m.meta.name} 님이 들어왔어요`, m.key);
        for (const k of this.known) if (!keys.has(k)) {
          const old = this.members.find((m) => m.key === k);
          if (old) this.system(`${old.meta.name} 님이 나갔어요`, k);
        }
      }
      this.known = keys;
      this.members = sorted;
      for (const m of sorted) {
        this.seen.delete(m.key); // 다시 넣어 맨 뒤로 → 지금 있는 사람은 잊히지 않는다
        this.seen.set(m.key, m.meta.name);
      }
      while (this.seen.size > SEEN_MAX) this.seen.delete(this.seen.keys().next().value as string);
      this.emit();
    });
    this.ch.onMessage((m) => {
      if (m.t === 'chat') {
        this.chat.push({ name: String(m.name).slice(0, 10), text: String(m.text).slice(0, 120), at: Date.now(), from: senderOf(m.from) });
        this.trimChat();
        this.emit();
      }
    });
  }

  /** 그 ID 로 이 대기실 명단에서 본 사람의 이름 (지금 있거나, 있다가 나간 사람). 본 적이 없으면 undefined */
  seenName(id: string | null | undefined): string | undefined {
    return id ? this.seen.get(id) : undefined;
  }

  /** about: 누구 이야기인가 (그 사람 ID. 대기실 자체의 안내는 없음) */
  private system(text: string, about?: string) {
    this.chat.push({ name: '', text, at: Date.now(), system: true, about });
    this.trimChat();
  }

  /**
   * 60줄까지 들고 있는다. 넘치면 가려진 줄(차단한 사람의 말 · 그 사람이 들고 난 안내)부터 버린다 —
   * 가려진 줄도 자리를 차지하므로, 오래된 순서로만 버리면 차단한 사람이 말을 쏟아 낼 때 남들의 말이 내 화면에서 밀려 나간다.
   */
  private trimChat() {
    while (this.chat.length > 60) {
      const i = this.chat.findIndex((c) => this.hidden(c));
      this.chat.splice(i >= 0 ? i : 0, 1);
    }
  }

  private hidden(c: ChatMsg): boolean {
    try {
      return visibleChat([c], this.muted).length === 0;
    } catch {
      return false;
    }
  }

  /** 들어가서 정원(운영 설정, 기본 30명)을 확인한다 (사람은 계정 ID로 구분하므로 이름 중복은 없다) */
  async enter() {
    // 정원 설정 읽기와 채널 입장은 함께 (예전엔 차례로)
    const [max] = await Promise.all([this.backend.getLobbyMax().catch(() => LOBBY_MAX), this.ch.join(this.meta)]);
    this.max = max;
    // 다른 사람 정보가 도착할 시간을 잠깐 준다. 그 사이 방 목록을 미리 읽어 둔다 (읽기만 — 정원이 차면 버린다)
    const first = this.backend.listRooms(this.code).catch(() => null);
    await new Promise((r) => setTimeout(r, 900));
    const idx = this.members.findIndex((m) => m.key === this.me.id);
    if (idx >= this.max) {
      await this.ch.leave();
      throw new LobbyFullError();
    }
    this.system(`대기실에 들어왔어요 (${this.code === 'main' ? '기본 대기실' : this.code})`);
    this.unwatch = this.backend.watchRooms(this.code, () => this.refetchSoon());
    // 가려진 탭 · 게임 중에는 8초마다 읽지 않는다 (방이 바뀌면 watchRooms 가 알려 준다. 게임이 끝나면 화면 쪽이 refetch 를 부른다)
    const hidden = () => typeof document !== 'undefined' && document.hidden;
    this.poll = setInterval(() => {
      if (!hidden() && !this.busy()) void this.refetch();
    }, 8000);
    if (typeof document !== 'undefined') {
      // 가려졌다 돌아오면 한 번 바로 읽는다
      this.onShow = () => {
        if (!hidden() && !this.busy()) void this.refetch();
      };
      document.addEventListener('visibilitychange', this.onShow);
    }
    const rooms = await first;
    if (rooms) {
      this.listed = rooms;
      this.merge();
      this.emit();
      // 오래 비어 있는 방 정리는 화면을 붙잡지 않고 뒤에서 (지워지면 watchRooms 가 목록을 다시 읽게 한다)
      this.sweep();
    } else await this.refetch();
  }

  private refetchSoon() {
    if (this.refetchTimer) clearTimeout(this.refetchTimer);
    this.refetchTimer = setTimeout(() => this.refetch(), 120);
  }

  private lastSweep = 0;

  /** 오래 비어 있는 방은 가끔 (30초에 한 번) 서버에서 정리한다 — 기다리지 않는다 */
  private sweep() {
    if (Date.now() - this.lastSweep <= 30_000) return;
    this.lastSweep = Date.now();
    void this.backend.sweepRooms(this.code).catch(() => undefined);
  }

  /**
   * 신호가 끊긴 방을 서버가 치우게 하고 (오래됐는지는 서버 시각으로 정한다) 목록을 다시 읽는다.
   * 그래도 남아 있는 '게임 중'인 방은 아직 누가 하고 있는 판이다
   */
  async tidy() {
    this.lastSweep = Date.now();
    await this.backend.sweepRooms(this.code).catch(() => undefined);
    await this.refetch();
  }

  /** 화면을 다시 그리게 알린다 (랭킹이 늦게 도착했을 때 등) */
  repaint() {
    this.emit();
  }

  async refetch() {
    this.sweep();
    try {
      const id = this.followId;
      const n = ++this.reads;
      const [rooms, one] = await Promise.all([this.backend.listRooms(this.code), id ? this.backend.getRoom(id) : null]);
      this.listed = rooms;
      if (id) this.take(id, n, one);
      this.merge();
      this.emit();
    } catch {
      /* 다음 갱신 때 다시 */
    }
  }

  private merge() {
    const f = this.followed;
    this.rooms = f ? [...this.listed.filter((r) => r.id !== f.id), f] : this.listed;
  }

  /** n 번째로 읽은 그 방의 줄을 넣는다 → 넣었나. 그 사이 다른 방을 따라가게 됐거나 더 새 줄이 있으면 버린다 */
  private take(id: string, n: number, one: Room | null): boolean {
    if (id !== this.followId || n < this.have) return false;
    this.have = n;
    this.followed = one;
    return true;
  }

  /** 방 하나를 따라가기 시작한다 (room = 방금 서버에서 받은 그 방 줄, 있으면 바로 넣는다). 한 번에 하나만 따라간다 */
  follow(id: string, room?: Room | null) {
    if (this.followId !== id) this.followed = null;
    this.followId = id;
    if (room && room.id === id) this.followed = room;
    // 앞서 시작한 읽기는 모두 이보다 옛것이다
    this.have = ++this.reads;
    this.merge();
    this.emit();
  }

  /** 그 방을 그만 따라간다 (지금 따라가는 방이 그 방일 때만) */
  unfollow(id: string) {
    if (this.followId !== id) return;
    this.followId = null;
    this.followed = null;
    this.merge();
    this.emit();
  }

  /** 따라가는 방만 다시 읽는다 (목록은 그대로) — 방이 사라졌으면 rooms 에서도 빠진다 */
  async refollow() {
    const id = this.followId;
    if (!id) return;
    const n = ++this.reads;
    try {
      if (!this.take(id, n, await this.backend.getRoom(id))) return;
      this.merge();
      this.emit();
    } catch {
      /* 다음에 다시 */
    }
  }

  /**
   * 그 방에 아직 들어가 있는 사람이 하나도 없는 방(모두 나갔거나 브라우저를 닫은 경우)은 숨긴다.
   * 빠른 대전 방(따라가는 방)도 목록에 나오지 않는다: 서버가 짝지은 두 사람만 앉는 방이다
   */
  visibleRooms(): Room[] {
    const inRoom = new Map(this.members.map((m) => [m.key, m.meta.room]));
    return this.rooms.filter((r) => !r.quick_code && r.id !== this.followId && r.players.some((p) => inRoom.get(p.id) === r.id && !(r.gone ?? []).includes(p.id)));
  }

  room(id: string): Room | undefined {
    return this.rooms.find((r) => r.id === id);
  }

  myRoom(): Room | undefined {
    return this.meta.room ? this.room(this.meta.room) : undefined;
  }

  async setMyRoom(id: string | null) {
    this.meta = { ...this.meta, room: id };
    await this.ch.track(this.meta);
  }

  async createRoom(player: RoomPlayer): Promise<Room> {
    const r = await this.backend.createRoom(this.code, `${this.me.name}의 방`, player);
    await this.setMyRoom(r.id);
    await this.refetch();
    return r;
  }

  async joinRoom(id: string, player: RoomPlayer): Promise<Room> {
    const r = await this.backend.joinRoom(id, player);
    await this.setMyRoom(r.id);
    await this.refetch();
    return r;
  }

  async leaveRoom() {
    const id = this.meta.room;
    if (!id) return;
    await this.setMyRoom(null);
    await this.backend.leaveRoom(id, this.me.id).catch(() => undefined);
    await this.refetch();
  }

  sendChat(text: string) {
    const t = text.trim().slice(0, 120);
    if (!t) return;
    // from: 받는 쪽이 보낸 사람을 가려낼 때 쓴다 (차단 · 프로필 열기). 예전 판본은 이 값을 무시한다
    this.ch.send({ t: 'chat', name: this.me.name, text: t, from: this.me.id });
    this.chat.push({ name: this.me.name, text: t, at: Date.now(), from: this.me.id });
    this.trimChat();
    this.emit();
  }

  subscribe(fn: () => void) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  private emit() {
    this.listeners.forEach((f) => f());
  }

  async leave() {
    await this.leaveRoom();
    this.unwatch?.();
    if (this.poll) clearInterval(this.poll);
    if (this.onShow) document.removeEventListener('visibilitychange', this.onShow);
    this.onShow = null;
    this.listeners.clear();
    await this.ch.leave();
  }
}
