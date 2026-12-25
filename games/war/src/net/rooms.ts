/**
 * 1:1 대전 방 (시아배구 net/lobby.ts · net/room.ts 방식: 서버 표 없이 Realtime Presence + Broadcast).
 *
 * 방 목록 채널 'war-rooms': 방에 들어간 사람이 자기 방 정보를 Presence 로 올린다 → 같은 방 코드끼리 묶어 목록 (아무도 없는 방은 저절로 사라진다).
 *   (접속 인원 채널 'war-lobby'(shared/presence.js)와는 따로 둔다)
 * 방 채널 'war:<코드>': 두 사람의 진영 · 장군 · 준비 · 들어온 시각 · 자리 비움(away). 먼저 들어온 사람이 왼쪽.
 *   진영은 먼저 고른 사람 것 (같은 진영을 동시에 고르면 먼저 들어온 사람). 둘 다 준비 + 진영이 갈리면 방장이 'start' 를 알린다.
 *   방장 = 두 사람 중 자리 비움이 아닌 먼저 들어온 사람 (숨긴 탭은 방장을 맡지 않는다 — 시아탱크 규칙).
 *   판 중에 자리를 비웠다 돌아온 사람은 '방금 들어온 사람'이 된다 → 남아 있던 상대가 그대로 방장이다 (yieldHost · standBehind).
 *   판 중 메시지(SyncMsg · emo)는 onMsg 로 그대로 넘긴다.
 * 규칙 판본(WAR_RULES): presence meta 와 'start' 에 싣는다. 두 사람 판본이 다르면 시작하지 않는다
 *   (같은 기록을 다른 규칙으로 다시 돌리면 두 기기 지도가 어긋난다) — 옛 판본 쪽에 새로고침 안내 (rulesGap).
 */
import type { Channel, Member, NetMsg } from './channel.ts';
import { WAR_RULES, type Side } from '../rules.ts';

/**
 * 방 판본 = 규칙 판본 × 100 + 대전 방식. 대전 방식 1 = 서버가 여는 판 (178_war_pvp_match.sql) — 그 전 탭(규칙 판본 그대로)과는
 * 짝이 되지 않고, rulesGap 이 옛 탭에 새로고침을 안내한다. presence meta · 'start' · 다시 들어오기 기록의 rules 칸에 이 값이 들어간다.
 */
export const PVP_PROTO = 1;
export const ROOM_VERSION = WAR_RULES * 100 + PVP_PROTO;

export const SEATS = 2;

export interface PlayerMeta {
  name: string;
  /** 고른 진영 (-1 = 아직) */
  side: -1 | Side;
  general: string;
  ready: boolean;
  /** 방에 들어온 시각 (ms) */
  at: number;
  /** 탭을 숨겼다 (방장을 맡지 않는다 · 상대에게는 자리 비움) */
  away: boolean;
  title: string;
  /** 판 중 (방 목록에 '대전 중') */
  busy: boolean;
  /** 방 판본 (ROOM_VERSION = WAR_RULES × 100 + PVP_PROTO, 그 전 탭은 WAR_RULES) — 옛 탭은 이 칸이 없다 */
  rules?: number;
}
export interface MemberInfo extends PlayerMeta {
  id: string;
}

/** 상대 기기가 보낸 자리 정보는 모양을 맞춘 뒤에 쓴다 (이름이 글자가 아니면 방 화면 그리기가 멈춘다) */
export function cleanMeta(m: PlayerMeta): PlayerMeta {
  const out: PlayerMeta = {
    name: String(m.name ?? '').slice(0, 12),
    side: m.side === 0 || m.side === 1 ? m.side : -1,
    general: typeof m.general === 'string' ? m.general.slice(0, 24) : '',
    ready: m.ready === true,
    at: +m.at,
    away: m.away === true,
    title: String(m.title ?? '').slice(0, 16),
    busy: m.busy === true,
  };
  if (Number.isFinite(m.rules)) out.rules = m.rules;
  return out;
}

export const cleanTitle = (raw: unknown) => String(raw ?? '').replace(/\s+/g, ' ').trim().slice(0, 16);
export const cleanRoomCode = (raw: string | null) => (raw ?? '').toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 24);
export const validRoomCode = (c: string) => /^[a-z0-9]{4,24}$/.test(c);
/** 빠른 대전에서 서버가 정한 방 코드인가 ('q' + 16진수 20자 — SQL _quick_seek · 테스트 모드 quickStepOn). 사람이 만든 방(newRoomCode 6자)과 겹치지 않는다 */
export const isQuickCode = (c: string) => /^q[0-9a-f]{20}$/.test(c);
export function newRoomCode(): string {
  const chars = 'abcdefghjkmnpqrstuvwxyz23456789';
  let s = '';
  for (let i = 0; i < 6; i++) s += chars[Math.floor(Math.random() * chars.length)];
  return s;
}

export function sortMembers(list: readonly MemberInfo[]): MemberInfo[] {
  return [...list].sort((a, b) => a.at - b.at || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}
/** 두 자리 (먼저 들어온 둘) */
export const playersOf = (members: readonly MemberInfo[]) => sortMembers(members).slice(0, SEATS);
/** 방장: 자리 비움이 아닌 사람 중 먼저 들어온 사람 (모두 비웠으면 먼저 들어온 사람) */
export function hostOf(members: readonly MemberInfo[]): string | undefined {
  const p = playersOf(members);
  return (p.find((m) => !m.away) ?? p[0])?.id;
}
/** 진영 주인: 그 진영을 고른 사람 중 먼저 들어온 사람 */
export function sideOwner(members: readonly MemberInfo[], side: Side): string | undefined {
  return playersOf(members).find((m) => m.side === side)?.id;
}
/** 시작할 수 있는가: 두 사람 · 둘 다 준비 · 같은 규칙 판본 · 진영이 갈림 */
export function canStart(members: readonly MemberInfo[]): boolean {
  const p = playersOf(members);
  if (p.length < SEATS || !p.every((m) => m.ready)) return false;
  if (!p.every((m) => Number.isInteger(m.rules) && m.rules === p[0].rules)) return false;
  const o0 = sideOwner(members, 0);
  const o1 = sideOwner(members, 1);
  return !!o0 && !!o1 && o0 !== o1 && p.every((m) => m.id === o0 || m.id === o1);
}

/**
 * 두 사람 규칙 판본이 다른가 (나 me 기준): 'mine' = 내 판본이 옛것 (내가 새로고침),
 * 'theirs' = 상대가 옛 판본이거나 판본을 싣지 않는 옛 탭 (상대가 새로고침), null = 같거나 상대가 없다.
 */
export function rulesGap(members: readonly MemberInfo[], me: string): 'mine' | 'theirs' | null {
  const p = playersOf(members);
  const mine = p.find((m) => m.id === me);
  const opp = p.find((m) => m.id !== me);
  if (!mine || !opp || opp.rules === mine.rules) return null;
  return Number.isInteger(opp.rules) && (opp.rules as number) > (mine.rules ?? 0) ? 'mine' : 'theirs';
}

export interface StartPlayer {
  id: string;
  name: string;
  side: Side;
  general: string;
}
export interface StartMsg {
  t: 'start';
  /** 판 번호 (방 코드와 묶어 기록 키) */
  no: number;
  seed: number;
  players: StartPlayer[];
  /** 방장의 방 판본 (ROOM_VERSION, 옛 메시지는 0) — 내 판본과 다르면 시작하지 않는다 */
  rules: number;
}

export function cleanStart(raw: unknown): StartMsg | null {
  const m = raw as Partial<StartMsg> | null;
  if (!m || m.t !== 'start' || !Number.isInteger(m.no) || !Number.isInteger(m.seed) || !Array.isArray(m.players) || m.players.length !== 2) return null;
  const ps = m.players.map((p) => ({ id: String(p?.id ?? ''), name: String(p?.name ?? '').slice(0, 12), side: p?.side === 1 ? 1 : 0, general: String(p?.general ?? 'rat') })) as StartPlayer[];
  if (ps[0].side === ps[1].side || !ps[0].id || ps[0].id === ps[1].id) return null;
  return { t: 'start', no: m.no!, seed: m.seed!, players: ps, rules: Number.isInteger(m.rules) ? m.rules! : 0 };
}

// ---------------------------------------------------------------- 방 목록

export interface LobbyMeta {
  name: string;
  room: string | null;
  title: string;
  at: number;
  busy: boolean;
}
export interface RoomInfo {
  code: string;
  title: string;
  host: string;
  count: number;
  busy: boolean;
  open: boolean;
  at: number;
}

export function roomsFrom(members: readonly Member<LobbyMeta>[]): RoomInfo[] {
  const by = new Map<string, Member<LobbyMeta>[]>();
  for (const m of members) {
    const code = m.meta?.room;
    // 빠른 대전 방은 남이 들어올 방이 아니다 (정상 기기는 올리지도 않는다 — ui/pvp.ts syncLobby)
    if (typeof code !== 'string' || !validRoomCode(code) || isQuickCode(code)) continue;
    by.set(code, [...(by.get(code) ?? []), m]);
  }
  const rooms: RoomInfo[] = [];
  for (const [code, list] of by) {
    list.sort((a, b) => (Number(a.meta.at) || 0) - (Number(b.meta.at) || 0) || (a.key < b.key ? -1 : 1));
    const host = list[0].meta;
    const name = String(host.name ?? '').slice(0, 12) || '이름 없음';
    const count = Math.min(SEATS, list.length);
    const busy = list.some((m) => m.meta.busy === true);
    rooms.push({ code, title: cleanTitle(host.title) || `${name}의 방`, host: name, count, busy, open: !busy && count < SEATS, at: Number(host.at) || 0 });
  }
  const rank = (r: RoomInfo) => (r.open ? 0 : r.busy ? 1 : 2);
  return rooms.sort((a, b) => rank(a) - rank(b) || a.at - b.at || (a.code < b.code ? -1 : 1));
}

export type ChannelFactory = <M>(name: string, key: string) => Channel<M>;

export class WarLobby {
  private ch: Channel<LobbyMeta> | null = null;
  private meta: LobbyMeta;
  private fns = new Set<() => void>();
  rooms: RoomInfo[] = [];
  status: 'connecting' | 'ok' | 'error' = 'connecting';
  private joining: Promise<void> | null = null;

  constructor(private make: ChannelFactory, readonly me: { id: string; name: string }) {
    this.meta = { name: me.name, room: null, title: '', at: 0, busy: false };
  }

  join(): Promise<void> {
    if (this.status === 'ok') return Promise.resolve();
    this.joining ??= (async () => {
      this.status = 'connecting';
      this.emit();
      const ch = this.make<LobbyMeta>('war-rooms', this.me.id);
      ch.onPresence((list) => {
        this.rooms = roomsFrom(list);
        this.emit();
      });
      try {
        await ch.join(this.meta);
        this.ch = ch;
        this.status = 'ok';
        void ch.track(this.meta);
      } catch {
        void ch.leave().catch(() => undefined);
        this.status = 'error';
      } finally {
        this.joining = null;
        this.emit();
      }
    })();
    return this.joining;
  }

  setRoom(room: { code: string; title: string; at: number; busy: boolean } | null): void {
    const next: LobbyMeta = room ? { name: this.me.name, room: room.code, title: room.title, at: room.at, busy: room.busy } : { name: this.me.name, room: null, title: '', at: 0, busy: false };
    if (JSON.stringify(next) === JSON.stringify(this.meta)) return;
    this.meta = next;
    void this.ch?.track(next);
  }

  onChange(fn: () => void): () => void {
    this.fns.add(fn);
    return () => this.fns.delete(fn);
  }
  private emit(): void {
    this.fns.forEach((f) => f());
  }
  async leave(): Promise<void> {
    const ch = this.ch;
    this.ch = null;
    this.status = 'connecting';
    this.fns.clear();
    await ch?.leave().catch(() => undefined);
  }
}

// ---------------------------------------------------------------- 방

const START_RESEND_MS = [400, 1200, 2400] as const;
/** 보낸 사람이 아직 접속 목록에 없는 'start' 를 들고 있는 시간 (접속 정보는 메시지보다 1~2초 늦게 올 수 있다). 넘으면 거절한다 */
const START_HOLD_MS = 5000;
/** 돌아온 기기가 답해 준 상대를 접속 목록에 없어도 방장으로 보는 시간 (standBehind). 넘으면 그 상대는 나간 것이다 */
export const BEHIND_MS = 5000;
/** 판 접기(dropGame)를 서버에 물었는데 답을 못 받았을 때 다시 묻는 간격 */
const VOID_RETRY_MS: readonly number[] = [1500, 4000];

/**
 * 서버가 여는 1:1 판 (178_war_pvp_match.sql). 있으면 방장은 판 번호 · 씨앗을 서버에서 받아 'start' 를 보내고,
 * 손님은 'start' 를 받으면 join 해서 서버의 씨앗 · 두 사람이 같을 때만 시작한다 (아니면 'refuse' 를 보내 방장도 방으로).
 * 없으면 (테스트) 예전처럼 방장 기기가 정한다.
 *
 * 서버에 열린 · 들어간 판은 기록될 수 있는 판이다. 그 판을 이 기기가 하지 않게 되면 (상대가 못 들어왔다고 알려 왔다 ·
 * 들어가는 사이 방을 나갔다 · 연 판을 쓰지 않는다) void 로 없던 일로 한다 — 그냥 두면 내 기기에 없는 판이 서버에 남아,
 * 상대 혼자 보낸 '내가 이김'이 열두 시간 뒤 기록된다 (…_war_quick.sql '판 접기').
 */
export interface PvpServer {
  open(code: string, opp: string, side: Side): Promise<{ no: number; seed: number } | null>;
  join(room: string): Promise<{ seed: number; players: [string, string] } | null>;
  /** 막 열린 판을 없던 일로 한다 (war_pvp_void). true = 서버에 그 판이 (이제) 없다 · false = 서버가 받아 주지 않았다. 통신 실패는 던진다 */
  void(room: string): Promise<boolean>;
}

export class WarRoom {
  private ch: Channel<PlayerMeta>;
  members: MemberInfo[] = [];
  /** 채널에 지금 있는 사람 (presence) */
  readonly present = new Set<string>();
  private meta: PlayerMeta;
  private changeFns = new Set<() => void>();
  private msgFns = new Set<(m: NetMsg) => void>();
  private startFns = new Set<(s: StartMsg) => void>();
  /** 판본이 달라 받지 않은 'start' 의 판 번호 (같은 판 다시 보내기는 한 번만 알린다) */
  private refusedNo = 0;
  /** 판본이 다른 'start' 를 받았다 (방장 판본) */
  onRulesRefused: ((rules: number) => void) | null = null;
  private left = false;
  private joined = false;
  /** 이 방에 들어온 때 (방 목록 순서). meta.at 은 판 중에 자리를 비웠다 돌아오면 늦춰진다 (yieldHost) */
  private enteredAt = 0;
  /** 돌아온 내가 뒤에 선 상대 (standBehind) · 접속 목록에 없어도 방장으로 보는 때까지. 목록에 보이면 지운다 */
  private behind: { id: string; until: number } | null = null;
  /** 떠났지만 채널을 열어 둔 방 (linger): 그사이 아주 나가면 부른다 */
  private onLeft: (() => void) | null = null;
  /** 지금 판 (없으면 null) */
  current: StartMsg | null = null;
  private lastNo = 0;
  private resend: ReturnType<typeof setTimeout>[] = [];
  /** 서버 판 (없으면 방장 기기가 정한다) */
  server: PvpServer | null = null;
  /** 방장: 서버에 판을 여는 중 */
  private opening = false;
  /** 손님: 이 판 번호로 서버에 들어가는 중 · 들어감 */
  private joiningNo = 0;
  /** 손님: 서버 판에 들어가기를 보내고 답을 기다리는 수 */
  private joinFlight = 0;
  /** 손님: 보낸 사람이 아직 접속 목록에 보이지 않아 들고 있는 'start' (holdStart) */
  private held: { s: StartMsg; timer: ReturnType<typeof setTimeout> } | null = null;
  /** 그 'start' 를 들고 있는 시간 (테스트가 줄인다) */
  startHoldMs = START_HOLD_MS;
  /** 판 접기(dropGame)를 서버에 물어본 판 번호 (한 판에 한 번만 묻는다) */
  private dropAsked = 0;
  /** 판 접기 답을 못 받았을 때 다시 묻는 간격 (테스트가 줄인다) */
  voidRetryMs: readonly number[] = VOID_RETRY_MS;
  /** 서버에 판을 열지 못했다 (방장, 까닭 글) */
  onOpenFailed: ((why: string) => void) | null = null;
  /** 판에 들어가지 못했다 (손님: 내가 못 들어감 · 방장: 상대가 못 들어옴) */
  onRefused: ((mine: boolean) => void) | null = null;

  constructor(make: ChannelFactory, readonly code: string, readonly me: { id: string; name: string }, general: string, title = '', private now: () => number = () => Date.now(), readonly rules: number = ROOM_VERSION) {
    this.meta = { name: me.name, side: -1, general, ready: false, at: 0, away: false, title: cleanTitle(title), busy: false, rules };
    this.ch = make<PlayerMeta>(`war:${code}`, me.id);
    this.ch.onPresence((list) => this.onPresence(list));
    this.ch.onMessage((m) => this.onMessage(m));
  }

  async join(): Promise<void> {
    if (this.joined) return;
    this.joined = true;
    this.enteredAt = this.now();
    this.meta = { ...this.meta, at: this.enteredAt };
    this.members = [{ id: this.me.id, ...this.meta }];
    this.present.add(this.me.id);
    await this.ch.join(this.meta);
  }

  private onPresence(list: Member<PlayerMeta>[]): void {
    if (this.left) return;
    const others = list.filter((m) => m.key !== this.me.id && m.meta && Number.isFinite(m.meta.at)).map((m) => ({ id: m.key, ...cleanMeta(m.meta) }));
    this.members = sortMembers([...others, { id: this.me.id, ...this.meta }]);
    this.present.clear();
    this.members.forEach((m) => this.present.add(m.id));
    // 뒤에 선 상대가 목록에 보인다: 이제부터는 목록대로 (떠나면 바로 내가 맡는다)
    if (this.behind && this.present.has(this.behind.id)) this.behind = null;
    // 내 진영을 먼저 고른 사람이 있으면 내 것은 내려놓는다
    if (this.meta.side !== -1 && sideOwner(this.members, this.meta.side) !== this.me.id && !this.current) this.update({ side: -1, ready: false });
    this.emit();
    this.check();
    this.retryHeld();
  }

  private onMessage(m: NetMsg): void {
    if (this.left || !m || typeof m !== 'object') return;
    if (m.t === 'start') {
      this.applyStart(m);
      return;
    }
    if (m.t === 'over') {
      if (this.current && this.current.no === Number(m.no)) this.endGame();
      return;
    }
    if (m.t === 'refuse') {
      // 상대가 서버 판에 들어가지 못했다고 알려 왔다. 그 말만 믿고 접지 않는다: 서버가 그 판을 없던 일로 해 줬을 때만 방으로 (dropGame)
      if (this.current && this.current.no === Number(m.no) && m.from !== this.me.id) {
        void this.dropGame().then((ok) => { if (ok) this.onRefused?.(false); });
      }
      return;
    }
    this.msgFns.forEach((f) => f(m));
  }

  /**
   * 'start' 를 받는다 (own = 내가 방장으로 보낸 것).
   * 남이 보낸 'start' 는 내가 하려던 판일 때만 받는다 — 판 중이 아니고 · 내가 준비했고 · 두 사람이 지금 이 방의 두 자리일 때.
   * 그렇지 않으면 서버 판에 들어가지도 않고 'refuse' 로 답한다 (보낸 기기가 그 판을 두고 있으면 서버에 물어 접는다 — dropGame):
   *   · 판 중에 다른 판을 받으면 지금 판(current)이 화면의 판과 달라진다. 그러면 그 새 판을 '없던 일'로 한 답으로 두고 있던 판을
   *     보고 없이 접게 되고 (dropGame 은 current 를 묻는다), 들어가 둔 새 판에는 상대 혼자 보낸 '내가 이김'이 남는다.
   *   · 준비하지 않은 사람 · 자리에 없는 사람과의 판은 누가 방 채널에 'start' 만 보내도 시작돼 버린다.
   * 다만 두 가지는 거절하지 않는다 (거절하면 방장이 멀쩡한 판을 접는다):
   *   · 이미 들어가는 중인 판을 다시 보낸 'start' — 들어가는 사이 준비를 풀었어도 그 판은 곧 시작된다.
   *   · 준비하고 기다리는데 보낸 사람이 아직 내 접속 목록에 없는 'start' — 목록에 보일 때까지 잠깐 들고 있는다 (holdStart).
   */
  private applyStart(raw: unknown, own = false): void {
    const s = cleanStart(raw);
    if (!s || s.no <= this.lastNo || !s.players.some((p) => p.id === this.me.id)) return;
    if (!own && this.current) {
      this.ch.send({ t: 'refuse', no: s.no, from: this.me.id });
      return;
    }
    if (s.rules !== this.rules) {
      // 다른 규칙으로 돌리면 지도가 어긋난다: 받지 않고 준비를 푼다 (화면이 새로고침 안내)
      if (s.no !== this.refusedNo) {
        this.refusedNo = s.no;
        if (this.meta.ready) this.update({ ready: false });
        this.onRulesRefused?.(s.rules);
      }
      return;
    }
    // 손님: 이미 들어가는 중이거나 답을 받은 판 (다시 보낸 'start'). 아래의 '내가 하려던 판인가'를 다시 묻지 않는다 —
    // 들어가는 사이 준비를 풀었다고 거절하면, 방장은 판을 접는데 내 들어가기는 성공해 나 혼자 판에 남는다
    if (!own && this.joiningNo >= s.no) {
      // 답이 왔는데 시작하지 않은 판이다: 그때 보낸 'refuse' 가 닿지 않아 다시 보낸 것일 수 있다 → 한 번 더 알린다
      if (this.joinFlight === 0) this.ch.send({ t: 'refuse', no: s.no, from: this.me.id });
      return;
    }
    if (!own && !this.wanted(s)) {
      if (this.meta.ready && !this.allSeen(s)) this.holdStart(s);
      else this.ch.send({ t: 'refuse', no: s.no, from: this.me.id });
      return;
    }
    this.unhold(s.no);
    if (!own && this.server) {
      // 손님: 서버 판에 들어가 씨앗 · 두 사람이 같은지 본다
      this.joiningNo = s.no;
      this.joinFlight++;
      void this.server.join(`${this.code}:${s.no}`).catch(() => null).then((m) => {
        this.joinFlight--;
        // 들어가는 사이 방을 나갔다 · 다른 판이 시작됐다(또는 그 판까지 끝났다): 내 화면은 그 판의 것이다
        const moved = this.left || s.no <= this.lastNo || !!this.current;
        if (!moved && !!m && m.seed === s.seed && s.players.every((p) => m.players[p.side] === p.id)) {
          this.begin(s);
          return;
        }
        // 이 판은 하지 않는다 (그사이 다른 데로 갔다 · 서버 판과 다르다 · 들어가지 못했다). 들어가기가 서버에 닿았을 수 있으니
        // (답만 잃었을 수도 있다) 없던 일로 해 둔다 — 서버에 '들어온 판'으로 남으면 상대 혼자 보낸 결과가 기록된다
        this.unuse(s.no);
        if (this.left) return; // 방을 나갈 때 이미 알렸다 (leave)
        // 보낸 쪽은 이 판을 두고 있다: 내가 없다고 알려 서버에 묻고 접게 한다 (알리지 않으면 혼자 남아 끊김 규칙을 기다린다)
        this.ch.send({ t: 'refuse', no: s.no, from: this.me.id });
        if (moved) return;
        if (this.meta.ready) this.update({ ready: false });
        this.onRefused?.(true);
      });
      return;
    }
    this.begin(s);
  }

  /** 남이 보낸 'start' 가 내가 하려던 판인가: 내가 준비했고, 두 사람이 지금 이 방의 두 자리다 */
  private wanted(s: StartMsg): boolean {
    const seats = playersOf(this.members);
    return this.meta.ready && s.players.every((p) => seats.some((m) => m.id === p.id));
  }

  /** 그 판의 두 사람이 모두 내 접속 목록에 보이나 */
  private allSeen(s: StartMsg): boolean {
    return s.players.every((p) => this.present.has(p.id));
  }
  /**
   * 보낸 사람이 아직 내 접속 목록에 없다: 접속 정보는 메시지와 다른 길로 와서 늦을 수 있다 (둘 다 막 들어온 빠른 대전 방에서 흔하다).
   * 거절하지 않고 들고 있다가 목록에 보이면 그때 다시 본다 (retryHeld). 끝내 안 보이면 거절한다 —
   * 접속 목록에 없는 기기가 'start' 만 보내 판에 끌어들일 수는 없다.
   */
  private holdStart(s: StartMsg): void {
    if (this.held?.s.no === s.no) return; // 다시 보낸 것: 처음 받은 때부터 센다
    this.unhold();
    this.held = { s, timer: setTimeout(() => this.unhold(), this.startHoldMs) };
  }
  /** 들고 있던 'start' 를 내려놓는다: 이제 받으려는 판(no)이 아니면 거절한다 (보낸 쪽이 혼자 판에 남지 않게) */
  private unhold(no = 0): void {
    const h = this.held;
    if (!h) return;
    clearTimeout(h.timer);
    this.held = null;
    if (h.s.no !== no) this.ch.send({ t: 'refuse', no: h.s.no, from: this.me.id });
  }
  private retryHeld(): void {
    const h = this.held;
    if (!h || !this.allSeen(h.s)) return;
    this.unhold(h.s.no);
    this.applyStart(h.s);
  }

  /** 손님: 'start' 를 받아 서버 판에 들어가는 중이다 (곧 판이 시작되거나 'refuse' 를 보낸다) */
  get joining(): boolean {
    return this.joinFlight > 0;
  }

  /** 이 기기가 하지 않을 서버 판을 없던 일로 한다 (답은 기다리지 않는다. 답을 못 받으면 몇 번 다시 보낸다 — 방을 나간 뒤에도) */
  private unuse(no: number): void {
    const server = this.server;
    if (!server) return;
    const room = `${this.code}:${no}`;
    void (async () => {
      for (let i = 0; i <= this.voidRetryMs.length; i++) {
        if (i > 0) await new Promise((done) => setTimeout(done, this.voidRetryMs[i - 1]));
        try {
          await server.void(room);
          return;
        } catch { /* 다시 보낸다 */ }
      }
    })();
  }

  /**
   * 지금 판을 접는다 — 상대가 이 판에 없다고 알려 왔을 때 (못 들어왔다 'refuse' · 빠른 대전에서 만나기를 그만뒀다 'bye').
   * 상대의 말만 믿고 접지 않는다: 접으면 내 보고가 없어, 상대 혼자 보낸 '내가 이김'이 뒤에 기록된다.
   * 서버가 그 판을 없던 일로 해 줬을 때만 접고 true (PvpServer.void — 막 열린 판만 받아 준다).
   * 받아 주지 않았거나 답을 못 받았으면 판은 그대로 간다 (상대가 정말 없으면 끊김 규칙이 맡는다). 한 판에 한 번만 묻는다.
   */
  async dropGame(): Promise<boolean> {
    const cur = this.current;
    if (!cur || this.left) return false;
    if (!this.server) {
      this.endGame();
      return true;
    }
    if (this.dropAsked === cur.no) return false;
    this.dropAsked = cur.no;
    const room = `${this.code}:${cur.no}`;
    let gone: boolean | null = null;
    for (let i = 0; gone === null && i <= this.voidRetryMs.length; i++) {
      if (i > 0) {
        await new Promise((done) => setTimeout(done, this.voidRetryMs[i - 1]));
        if (this.left || this.current !== cur) return false;
      }
      gone = await this.server.void(room).catch(() => null);
    }
    if (gone !== true || this.left || this.current !== cur) return false;
    this.endGame();
    return true;
  }

  private begin(s: StartMsg): void {
    this.current = s;
    this.lastNo = s.no;
    this.update({ ready: false, busy: true });
    this.startFns.forEach((f) => f(s));
  }

  /**
   * 다시 들어오기: join 전에 부른다. 하던 판(s)을 지금 판으로 두고 내 진영 · 장군 · 판 중으로 들어간다
   * (들어온 시각은 지금이라 남아 있던 상대가 먼저 들어온 사람 = 방장, 나는 손님으로 돌아온다).
   */
  resume(s: StartMsg): boolean {
    const mine = s.players.find((p) => p.id === this.me.id);
    if (!mine || this.joined || s.rules !== this.rules) return false;
    this.current = s;
    this.lastNo = Math.max(this.lastNo, s.no);
    this.meta = { ...this.meta, side: mine.side, general: mine.general, ready: false, busy: true };
    return true;
  }

  /** 판이 끝났다 (방으로 돌아온다) */
  endGame(tell = false): void {
    if (!this.current) return;
    const no = this.current.no;
    this.current = null;
    this.resend.forEach((t) => clearTimeout(t));
    this.resend = [];
    if (tell) this.ch.send({ t: 'over', no });
    this.update({ busy: false });
  }

  private check(): void {
    if (this.left || this.current || this.opening || !this.isHost() || !canStart(this.members)) return;
    const players = playersOf(this.members).map((m) => ({ id: m.id, name: m.name, side: m.side as Side, general: m.general }));
    if (!this.server) {
      this.sendStart(Math.max(Math.floor(this.now()), this.lastNo + 1), Math.floor(Math.random() * 0x7fffffff), players);
      return;
    }
    const mine = players.find((p) => p.id === this.me.id);
    const opp = players.find((p) => p.id !== this.me.id);
    if (!mine || !opp) return;
    this.opening = true;
    const same = () => {
      const now = playersOf(this.members);
      return players.every((p) => now.some((m) => m.id === p.id && m.side === p.side && m.general === p.general));
    };
    this.server.open(this.code, opp.id, mine.side).then(
      (r) => {
        this.opening = false;
        // 여는 사이 방을 나갔거나 다른 판이 시작됐다: 연 판은 쓰지 않는다 → 없던 일로
        if (this.left || this.current) {
          if (r) this.unuse(r.no);
          return;
        }
        if (!r) {
          this.onOpenFailed?.('통신이 잠깐 안 돼요 — 다시 준비해 주세요');
          if (this.meta.ready) this.update({ ready: false });
          return;
        }
        // 기다리는 사이 상대가 나갔거나 준비를 풀었다: 이 판은 쓰지 않는다 (없던 일로)
        if (!this.isHost() || !canStart(this.members) || !same()) {
          this.unuse(r.no);
          this.check();
          return;
        }
        this.sendStart(r.no, r.seed, players);
      },
      (e: unknown) => {
        this.opening = false;
        if (this.left) return;
        const msg = e instanceof Error ? e.message : '';
        // 글은 api.ts rejectText 와 같게 (rooms 는 api 를 들이지 않는다)
        this.onOpenFailed?.(msg.includes('daily limit') ? '오늘은 이 상대와 대전을 많이 했어요 — 내일 다시 겨뤄요'
          : msg.includes('busy') ? '상대가 아직 들어오지 않은 판이 많아요 — 잠시 뒤 다시 준비해 주세요'
            : '판을 열지 못했어요 — 다시 준비해 주세요');
        if (this.meta.ready) this.update({ ready: false });
      },
    );
  }

  private sendStart(no: number, seed: number, players: StartPlayer[]): void {
    if (no <= this.lastNo) {
      this.unuse(no);
      return;
    }
    const msg: StartMsg = { t: 'start', no, seed, players, rules: this.rules };
    this.ch.send(msg);
    for (const ms of START_RESEND_MS) this.resend.push(setTimeout(() => { if (!this.left && this.current?.no === msg.no) this.ch.send(msg); }, ms));
    this.applyStart(msg, true);
  }

  isHost(): boolean {
    // 판 중에는 그 판의 두 사람 사이에서만 정한다 (구경하러 잠깐 들어온 사람이 방장 자리를 차지하지 않게)
    const ps = this.current?.players;
    if (ps && this.behind && !this.present.has(this.behind.id) && this.now() < this.behind.until) return false;
    return hostOf(ps ? this.members.filter((m) => ps.some((p) => p.id === m.id)) : this.members) === this.me.id;
  }
  seat(): number {
    return playersOf(this.members).findIndex((m) => m.id === this.me.id);
  }
  isFull(): boolean {
    return this.seat() < 0;
  }
  players(): MemberInfo[] {
    return playersOf(this.members);
  }
  opponent(): MemberInfo | undefined {
    return this.players().find((m) => m.id !== this.me.id);
  }
  /** 상대가 방에 있고 탭을 보고 있는가 */
  opponentHere(id: string): boolean {
    return this.present.has(id) && !this.members.find((m) => m.id === id)?.away;
  }
  title(): string {
    const h = sortMembers(this.members)[0];
    return h ? cleanTitle(h.title) || `${h.name || '이름 없음'}의 방` : '';
  }
  /** 방을 만든 사람이 정한 이름 (없으면 '') — 다시 들어올 때 그대로 넣는다 */
  customTitle(): string {
    for (const m of sortMembers(this.members)) {
      const t = cleanTitle(m.title);
      if (t) return t;
    }
    return '';
  }
  get mine(): PlayerMeta {
    return this.meta;
  }
  get joinedAt(): number {
    return this.enteredAt;
  }

  /** 진영 고르기: 이미 다른 사람이 가진 진영이면 false */
  setSide(side: -1 | Side, general: string): boolean {
    if (side !== -1) {
      const owner = sideOwner(this.members, side);
      if (owner && owner !== this.me.id) return false;
    }
    this.update({ side, general, ready: side === -1 ? false : this.meta.ready });
    return true;
  }
  setReady(ready: boolean): void {
    if (ready && this.meta.side === -1) return;
    this.update({ ready });
  }
  setAway(away: boolean): void {
    if (away === this.meta.away) return;
    this.update(!away && this.current ? { away, at: this.lateAt() } : { away });
  }
  /**
   * 판 중에 자리를 비운 (숨긴 탭 · 끊긴 연결) 기기는 돌아올 때 '방금 들어온 사람'이 된다 — 새로고침해서 다시 들어온 기기와 같다.
   * 먼저 들어온 사람이 돌아오자마자 방장을 되찾으면 그동안의 결정 · 전투 틱을 놓친 옛 기록이 앞서게 된다 (지고 있는 전투를 되감을 수 있다).
   * 끊긴 연결은 끊긴 것을 안 때 부른다: 다시 이어지면 채널이 이 정보를 바로 올린다
   */
  yieldHost(): void {
    if (this.current && !this.left) this.update({ at: this.lateAt() });
  }
  /**
   * 돌아온 내가 판을 물었더니 상대(id)가 답했다: 그 뒤에 선다 = 상대가 그대로 방장이다. at = 상대가 답장에 적어 보낸 '들어온 때' (옛 판본 탭은 적지 않는다).
   * 접속 목록만 보고는 알 수 없다: 막 다시 이어졌을 때 목록은 옛것이거나 비어 있고, 내가 없는 사이 상대도 비웠다 돌아왔으면 그 때가 늦춰져 있다
   * (두 기기의 시계도 다르다). 그대로 두면 새 목록이 온 뒤 내가 먼저 들어온 사람이 되어 방장을 되찾는다.
   * 목록에 상대가 아직 없는 동안에도 (BEHIND_MS 까지) 나는 방장이 아니다 — 두 기기가 함께 방장이 되면 서로의 결정을 듣지 않는다
   */
  standBehind(id: string, at?: number): void {
    if (!this.current || this.left) return;
    this.behind = { id, until: this.now() + BEHIND_MS };
    this.update({ at: Math.max(this.lateAt(), Number.isSafeInteger(at) ? at! + 1 : 0) });
  }
  /** 상대보다 늦은 '들어온 시각' (기기 시계가 느려도) */
  private lateAt(): number {
    return Math.max(this.now(), ...this.members.filter((m) => m.id !== this.me.id).map((m) => m.at + 1));
  }

  private update(patch: Partial<PlayerMeta>): void {
    this.meta = { ...this.meta, ...patch };
    this.members = sortMembers(this.members.map((m) => (m.id === this.me.id ? { id: m.id, ...this.meta } : m)));
    // 나간 방에는 올리지 않는다 (판 화면은 방을 나간 뒤에도 잠깐 남는다 — ui/pvp.ts stopWaiting)
    if (!this.left) void this.ch.track(this.meta);
    this.emit();
    this.check();
  }

  private emit(): void {
    this.changeFns.forEach((f) => f());
  }
  onChange(fn: () => void): () => void {
    this.changeFns.add(fn);
    return () => this.changeFns.delete(fn);
  }
  onStart(fn: (s: StartMsg) => void): () => void {
    this.startFns.add(fn);
    return () => this.startFns.delete(fn);
  }
  onMsg(fn: (m: NetMsg) => void): () => void {
    this.msgFns.add(fn);
    return () => this.msgFns.delete(fn);
  }
  send(m: NetMsg): void {
    if (!this.left) this.ch.send(m);
  }
  online(): boolean {
    return this.ch.connected() && (typeof navigator === 'undefined' || navigator.onLine !== false);
  }
  /**
   * 끝난 판의 방을 떠나되, 채널은 길어야 ms 동안 열어 둔다 (ui/pvp.ts release 가 부른다).
   *   판이 끝난 순간 연결이 끊겼던 상대는 돌아와서 전체 기록을 묻는다 ('need'). 내가 이미 나갔으면 아무도 답하지 않아, 상대는
   *   2분 뒤 '상대가 나갔다'며 자기가 이긴 것으로 보고한다 → 두 결과가 어긋나 판이 기록되지 않는다 (disputed).
   * 그동안 온 판 메시지는 onMsg 로만 간다 — true 를 돌려주면 (상대가 끝을 받았다) 바로 닫는다. 화면 · 방 목록에서는 이미 나간 방이다.
   * 접속 정보는 그대로 둔다: 내가 안 보이거나 '자리 비움'이면 상대가 방장을 넘겨받아 더는 묻지 않는다.
   * → 채널까지 닫히면 끝난다
   */
  linger(ms: number, onMsg: (m: NetMsg) => boolean): Promise<void> {
    if (this.left || this.current || !(ms > 0)) return this.leave();
    this.changeFns.clear();
    this.startFns.clear();
    this.msgFns.clear();
    this.onRulesRefused = this.onOpenFailed = this.onRefused = null;
    // 방에 돌아와 준비를 눌러 둔 채 나갔을 수 있다: 화면에 없는 방에서 새 판이 시작되지 않게 푼다
    this.unhold();
    if (this.meta.ready) this.update({ ready: false });
    return new Promise((resolve) => {
      const close = () => {
        clearTimeout(timer);
        this.onLeft = null;
        void this.leave().then(resolve);
      };
      const timer = setTimeout(close, ms);
      this.onLeft = close; // 그사이 아주 나갔다 (같은 방에 다시 들어간다 · 화면을 떠난다)
      this.msgFns.add((m) => { if (onMsg(m)) close(); });
    });
  }

  async leave(): Promise<void> {
    if (this.left) return;
    // 서버 판에 들어가는 중에 나간다: 들어가기가 서버에 닿으면 상대는 없는 나를 기다리게 된다 → 못 들어간 것으로 알린다
    // (상대는 서버에 물어 그 판을 접는다. 내 쪽도 답이 오면 그 판을 없던 일로 한다 — applyStart)
    if (this.joinFlight > 0 && this.joiningNo > this.lastNo) this.ch.send({ t: 'refuse', no: this.joiningNo, from: this.me.id });
    this.unhold();
    this.left = true;
    this.resend.forEach((t) => clearTimeout(t));
    this.changeFns.clear();
    this.msgFns.clear();
    this.startFns.clear();
    await this.ch.leave().catch(() => undefined);
    this.onLeft?.();
  }
}
