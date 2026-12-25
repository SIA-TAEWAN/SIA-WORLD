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
  /** 이 대기실의 최대 인원 (들어갈 때 서버 설정을 읽는다) */
  max = LOBBY_MAX;
  /** 게임이 화면에 떠 있나 (화면 쪽이 정한다) — 그동안은 8초마다 방 목록을 다시 읽지 않는다 */
  busy: () => boolean = () => false;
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

  /** about: 누구 이야기인가 (그 사람 ID. 대기실 자체의 안내는 없음) */
  private system(text: string, about?: string) {
    this.chat.push({ name: '', text, at: Date.now(), system: true, about });
    this.trimChat();
  }

  private trimChat() {
    if (this.chat.length > 60) this.chat.splice(0, this.chat.length - 60);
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
      this.rooms = rooms;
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

  /** 화면을 다시 그리게 알린다 (랭킹이 늦게 도착했을 때 등) */
  repaint() {
    this.emit();
  }

  async refetch() {
    this.sweep();
    try {
      this.rooms = await this.backend.listRooms(this.code);
      this.emit();
    } catch {
      /* 다음 갱신 때 다시 */
    }
  }

  /** 그 방에 아직 들어가 있는 사람이 하나도 없는 방(모두 나갔거나 브라우저를 닫은 경우)은 숨긴다 */
  visibleRooms(): Room[] {
    const inRoom = new Map(this.members.map((m) => [m.key, m.meta.room]));
    return this.rooms.filter((r) => r.players.some((p) => inRoom.get(p.id) === r.id && !(r.gone ?? []).includes(p.id)));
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
