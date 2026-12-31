/**
 * 둘이 하기 대화방 (시아배구 방식: 서버 표 없이 실시간 채널만).
 *  - 방 목록 채널 'bubble-rooms' (DuoLobby): 둘이 하기 화면에 있는 사람마다 { 방 코드 · 방 이름 · 잠금 · 게임 중 } 을 올린다.
 *    같은 방 코드끼리 묶으면 방 목록 (roomsFrom). 아무도 없는 방은 저절로 사라진다.
 *  - 방 채널 'bubble:<코드>' (DuoRoom): Presence = 대기실 정보 (RoomMeta), Broadcast = 대화 · 시작 · 게임 메시지 (protocol.ts).
 *  - 자리: 들어온 순서(at) 앞 두 사람. 셋째는 '가득 참'.
 *  - 방장(leader): 앞 두 사람 중 확인된(ok) 사람 가운데 **숨긴 탭이 아닌(away 아님)** 첫 사람 (숨긴 탭은 방장을 맡지 않는다 — 시아탱크 규칙).
 *    방장이 하는 일: 들어온 사람 확인(비밀번호 · 가득 참 → welcome / deny), 시작 지역 고르기, 둘 다 준비면 판 시작(그 기기가 판의 방장).
 *  - 비밀번호: 평문은 방을 만든 사람(과 비밀번호를 넣고 들어온 사람)의 기기에만. Presence 에는 sha-256(코드 · 비밀번호) 앞 16자만 올리고
 *    방장이 자기 값과 비교한다 (친목용 — 가볍게. 채널 이름을 아는 사람이 엿듣는 것까지 막지는 않는다).
 *  - 직접 연결 (../net/p2p.ts): 두 자리가 다 확인(ok)되면 WebRTC 로 직접 잇는다. 판 진행 메시지(DIRECT)는 열려 있으면 그 길로,
 *    아니면 방 채널로. 직접 받은 메시지도 방 채널로 받은 것과 똑같이 처리한다. ?p2p=0 이면 쓰지 않는다 (확인용).
 */
import type { Channel, Member, NetMsg } from '../net/channel.ts';
import { debugEvent } from '../ui/debug.ts';
import { diag } from '../net/diag.ts';
import { DIRECT, P2PLink, hasWebRtc, newPc, readSignal, type P2PState, type PcFactory } from '../net/p2p.ts';

export const SEATS = 2;
/** ?p2p=0: 직접 연결을 쓰지 않는다 (방 채널만 — 비교 · 확인용) */
/** 확인용 기록에서 빼는 잦은 메시지 */
const QUIET = new Set(['in', 'gi', 'hold', 'emo', 'rtc', 'me', 'dp', 'dq']);
/** 진단 기록에 사건으로 남기지 않는 잦은 메시지 (횟수 · 바이트만 센다) */
const DIAG_QUIET = new Set(['in', 'gi', 'hold', 'rtc', 'dp', 'dq']);
/** 진단 기록: 왕복 재기 간격 (직접 연결은 매번, 방 채널은 두 번에 한 번 = 10초) */
export const PING_MS = 5000;
const P2P_ON = hasWebRtc() && !(typeof location !== 'undefined' && new URLSearchParams(location.search).get('p2p') === '0');

export interface RoomMeta {
  name: string;
  char: string;
  ready: boolean;
  /** 방에 들어온 순서 (ms). 들어오는 중에는 아주 큰 값 */
  at: number;
  title: string;
  /** 비밀번호 방 (이 사람이 비밀번호를 안다) */
  lock: boolean;
  /** 비밀번호 지문 (없으면 '') */
  pw: string;
  /** 내가 연 지역 (bubble_state unlockedRegion) */
  reg: number;
  /** 방장이 고른 시작 지역 */
  start: number;
  /** 숨긴 탭 */
  away: boolean;
  /** 판 진행 중 */
  busy: boolean;
  /** 방장이 확인했다 (만든 사람은 처음부터) */
  ok: boolean;
  /** 고른 것(SOFT)을 바꾼 횟수 — 방송('me')으로 먼저 온 것과 Presence 중 어느 쪽이 새것인지 가린다 */
  v: number;
}
/**
 * 자주 바뀌는 고른 것. Presence 는 서버 한도 때문에 천천히 올라가므로 (channel.ts TRACK) 바뀔 때마다 방송 'me' 로도 보내고,
 * 받는 쪽은 v 가 더 큰 쪽을 쓴다. 자리 · 확인(at · ok · pw)은 Presence 만 믿는다.
 */
const SOFT = ['char', 'ready', 'start', 'away', 'busy'] as const;
type Soft = Pick<RoomMeta, (typeof SOFT)[number] | 'v'>;
function readSoft(m: NetMsg): Soft {
  const c = cleanMeta(m as Partial<RoomMeta>);
  return { char: c.char, ready: c.ready, start: c.start, away: c.away, busy: c.busy, v: c.v };
}
export interface Mate extends RoomMeta { id: string }

export const JOINING_AT = 9e15;

export function sortMates(list: readonly Mate[]): Mate[] {
  return [...list].sort((a, b) => a.at - b.at || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}
export const seated = (list: readonly Mate[]) => sortMates(list).slice(0, SEATS);
export function seatOf(list: readonly Mate[], id: string): 0 | 1 | -1 {
  const i = seated(list).findIndex((m) => m.id === id);
  return i === 0 ? 0 : i === 1 ? 1 : -1;
}
/** 방장: 앞 두 자리 중 확인된 사람 가운데 숨기지 않은 첫 사람 (모두 숨겼으면 확인된 첫 사람) */
export function leaderOf(list: readonly Mate[]): string | undefined {
  const s = seated(list).filter((m) => m.ok);
  return (s.find((m) => !m.away) ?? s[0])?.id;
}
/** 시작할 수 있나: 두 사람 모두 확인 · 준비 · 다른 캐릭터 */
export function canStart(list: readonly Mate[]): boolean {
  const s = seated(list);
  return s.length === SEATS && s.every((m) => m.ok && m.ready && !m.busy) && s[0].char !== s[1].char;
}
/** 고를 수 있는 시작 지역 끝: 둘 다 연 지역까지 */
export const maxStart = (list: readonly Mate[]) => Math.max(1, Math.min(12, ...seated(list).map((m) => m.reg || 1)));

export const cleanTitle = (raw: unknown) => String(raw ?? '').replace(/\s+/g, ' ').trim().slice(0, 16);
export const cleanCode = (raw: string | null) => (raw ?? '').toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 24);
export const validCode = (c: string) => /^[a-z0-9]{4,24}$/.test(c);
export function newCode(): string {
  const chars = 'abcdefghjkmnpqrstuvwxyz23456789';
  let s = '';
  for (let i = 0; i < 6; i++) s += chars[Math.floor(Math.random() * chars.length)];
  return s;
}

/** 비밀번호 지문 (방 코드와 함께). crypto.subtle 이 없는 곳(http)에서는 FNV */
export async function pwHash(code: string, pw: string): Promise<string> {
  if (!pw) return '';
  const text = `bubble:${code}:${pw}`;
  try {
    const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
    return [...new Uint8Array(d)].slice(0, 8).map((b) => b.toString(16).padStart(2, '0')).join('');
  } catch {
    let h = 0x811c9dc5;
    for (let i = 0; i < text.length; i++) { h ^= text.charCodeAt(i); h = Math.imul(h, 0x01000193); }
    return `f${(h >>> 0).toString(16).padStart(8, '0')}`;
  }
}

/** 받은 Presence 정보 다듬기 (이상한 값은 기본값) */
export function cleanMeta(m: Partial<RoomMeta> | null | undefined): RoomMeta {
  const o = m ?? {};
  const n = (v: unknown, d: number) => (typeof v === 'number' && Number.isFinite(v) ? v : d);
  return {
    name: String(o.name ?? '').slice(0, 16) || '이름 없음',
    char: typeof o.char === 'string' ? o.char.slice(0, 12) : 'rat',
    ready: o.ready === true, at: n(o.at, JOINING_AT), title: cleanTitle(o.title), lock: o.lock === true,
    pw: typeof o.pw === 'string' ? o.pw.slice(0, 32) : '', reg: Math.min(12, Math.max(1, Math.floor(n(o.reg, 1)))),
    start: Math.min(12, Math.max(1, Math.floor(n(o.start, 1)))), away: o.away === true, busy: o.busy === true, ok: o.ok === true, v: Math.max(0, Math.floor(n(o.v, 0))),
  };
}

// ---------------- 방 목록 ----------------

export interface LobbyMeta { name: string; room: string | null; title: string; at: number; char: string; busy: boolean; lock: boolean }
export interface RoomInfo { code: string; title: string; host: string; hostChar: string; count: number; busy: boolean; lock: boolean; open: boolean; at: number }

export function roomsFrom(members: readonly Member<LobbyMeta>[]): RoomInfo[] {
  const by = new Map<string, Member<LobbyMeta>[]>();
  for (const m of members) {
    const code = m.meta?.room;
    if (typeof code !== 'string' || !validCode(code)) continue;
    const list = by.get(code) ?? [];
    if (!list.some((x) => x.key === m.key)) list.push(m);
    by.set(code, list);
  }
  const rooms: RoomInfo[] = [];
  for (const [code, list] of by) {
    list.sort((a, b) => (Number(a.meta.at) || 0) - (Number(b.meta.at) || 0) || (a.key < b.key ? -1 : 1));
    const h = list[0].meta;
    const name = String(h.name ?? '').slice(0, 12) || '이름 없음';
    const count = Math.min(SEATS, list.length);
    const busy = list.some((m) => m.meta.busy === true);
    rooms.push({ code, title: cleanTitle(h.title) || `${name}의 방`, host: name, hostChar: typeof h.char === 'string' ? h.char : 'rat', count, busy, lock: list.some((m) => m.meta.lock === true), open: !busy && count < SEATS, at: Number(h.at) || 0 });
  }
  const rank = (r: RoomInfo) => (r.open ? 0 : r.busy ? 1 : 2);
  return rooms.sort((a, b) => rank(a) - rank(b) || a.at - b.at || (a.code < b.code ? -1 : 1));
}

export type ChannelFactory = <M>(name: string, key: string) => Channel<M>;

export class DuoLobby {
  private ch: Channel<LobbyMeta> | null = null;
  private meta: LobbyMeta;
  private fns = new Set<() => void>();
  private joining: Promise<void> | null = null;
  rooms: RoomInfo[] = [];
  count = 0;
  status: 'connecting' | 'ok' | 'error' = 'connecting';

  constructor(private open: ChannelFactory, readonly me: { id: string; name: string }) {
    this.meta = { name: me.name, room: null, title: '', at: 0, char: 'rat', busy: false, lock: false };
  }

  join(): Promise<void> {
    if (this.status === 'ok') return Promise.resolve();
    this.joining ??= (async () => {
      this.status = 'connecting';
      this.emit();
      const ch = this.open<LobbyMeta>('bubble-rooms', this.me.id);
      ch.onPresence((list) => {
        this.count = new Set(list.map((m) => m.key)).size;
        this.rooms = roomsFrom(list);
        this.emit();
      });
      try {
        await ch.join(this.meta);
        this.ch = ch;
        this.status = 'ok';
        void ch.track(this.meta).catch(() => undefined);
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

  setRoom(room: { code: string; title: string; at: number; char: string; busy: boolean; lock: boolean } | null) {
    const next: LobbyMeta = room ? { name: this.me.name, room: room.code, title: room.title, at: room.at, char: room.char, busy: room.busy, lock: room.lock }
      : { name: this.me.name, room: null, title: '', at: 0, char: this.meta.char, busy: false, lock: false };
    if (JSON.stringify(next) === JSON.stringify(this.meta)) return;
    this.meta = next;
    void this.ch?.track(next).catch(() => undefined);
  }

  onChange(fn: () => void) { this.fns.add(fn); return () => { this.fns.delete(fn); }; }
  private emit() { this.fns.forEach((f) => f()); }

  async leave() {
    const ch = this.ch;
    this.ch = null;
    this.status = 'connecting';
    this.fns.clear();
    await ch?.leave().catch(() => undefined);
  }
}

// ---------------- 방 ----------------

export type DenyWhy = 'full' | 'pw';

/**
 * 방 하나. 만든 사람(creator)은 바로 확인된 상태, 들어오는 사람은 방장의 welcome 을 기다린다 (ready()).
 */
export class DuoRoom {
  private ch: Channel<RoomMeta>;
  meta: RoomMeta;
  mates: Mate[] = [];
  private changeFns = new Set<() => void>();
  private msgFns = new Set<(m: NetMsg) => void>();
  private left = false;
  private synced = false;
  /** 방송으로 먼저 받은 상대의 고른 것 */
  private soft = new Map<string, Soft>();
  /** 방장으로서 이미 답한 것 (id:pw → welcome / deny) — 같은 답을 계속 보내지 않게 */
  private answered = new Map<string, string>();
  /** 들어가기 결과를 기다리는 쪽 */
  private waitFns: ((r: 'ok' | DenyWhy) => void)[] = [];
  /** 기다리기 전에 먼저 온 거절 (채널에 들어가는 사이에 방장이 답할 수 있다) */
  private denied: DenyWhy | null = null;
  /** 짝과의 직접 연결 (없으면 방 채널만) */
  private p2p: P2PLink | null = null;

  constructor(
    open: ChannelFactory,
    readonly code: string,
    readonly me: { id: string; name: string },
    init: { title: string; char: string; reg: number; creator: boolean; pwHash: string },
    /** 직접 연결 만들기 (null = 쓰지 않음). 테스트는 가짜를 넣는다 */
    private makePc: PcFactory | null = P2P_ON ? newPc : null,
  ) {
    this.meta = {
      name: me.name, char: init.char, ready: false, at: init.creator ? Date.now() : JOINING_AT, title: cleanTitle(init.title), lock: !!init.pwHash,
      pw: init.pwHash, reg: init.reg, start: 1, away: typeof document !== 'undefined' && document.hidden, busy: false, ok: init.creator, v: 0,
    };
    this.ch = open<RoomMeta>(`bubble:${code}`, me.id);
    this.ch.onPresence((list) => this.onPresence(list));
    this.ch.onMessage((m) => this.onMessage(m, 'c'));
  }

  async join() {
    diag.begin(this.code, 'join');
    this.diagSession = diag.session;
    diag.setProbe('room', () => this.diagProbe());
    try {
      await this.ch.join(this.meta);
    } catch (e) {
      diag.ev('joinFail', { e: String((e as Error)?.message ?? e).slice(0, 80) });
      throw e;
    }
    if (diag.active && !this.left) this.pingTimer = setInterval(() => this.ping(), PING_MS);
  }

  // ---------------- 진단 기록 (../net/diag.ts) ----------------

  /** 판 중 역할 (main 이 판 시작 · 끝에 알려 준다). null = 대기실 */
  private playing: 'host' | 'guest' | null = null;
  private pingTimer: ReturnType<typeof setInterval> | null = null;
  private pingN = 0;
  /** 이 방의 진단 세션 id (나갈 때 이 세션만 끝낸다) */
  private diagSession: string | null = null;
  /** 마지막으로 본 직접 연결 사용 가능 여부 (경로 전환 ⚡↔🌐 기록) */
  private lastFast: boolean | null = null;

  /** 판 시작 · 끝 (진단 기록 역할) */
  setPlaying(role: 'host' | 'guest' | null, run?: string | null) {
    this.playing = role;
    this.noteRole(run);
  }

  private noteRole(run?: string | null) {
    if (!diag.active) return;
    const role = this.playing ?? (this.meta.ok ? (this.amLeader ? 'leader' : 'member') : 'join');
    diag.setRole(role, run);
  }

  private diagProbe(): Record<string, unknown> {
    const pc = this.p2p;
    return { n: this.mates.length, up: this.ch.connected() ? 1 : 0, p2p: pc?.state ?? '-', fast: this.fast() ? 1 : 0, lead: this.amLeader ? 1 : 0, ok: this.meta.ok ? 1 : 0, away: this.meta.away ? 1 : 0 };
  }

  /** 왕복 재기: 직접 연결(열려 있으면) 5초마다, 방 채널 10초마다. 직접 연결 경로(후보 종류 · 왕복)도 10초마다 */
  private ping() {
    const p = this.partner;
    if (this.left || !diag.active || !p || !p.ok || !this.meta.ok) return;
    this.pingN++;
    const at = Math.round(performance.now() * 10) / 10;
    if (this.p2p?.usable) this.p2p.send({ t: 'dp', to: p.id, from: this.me.id, i: this.pingN, p: 'd', a: at });
    if (this.pingN % 2 === 0) {
      this.ch.send({ t: 'dp', to: p.id, from: this.me.id, i: this.pingN, p: 'c', a: at });
      if (this.p2p?.open) void this.p2p.pathStats().then((st) => { if (st) diag.ev('rtcPath', st); }, () => undefined);
    }
  }

  /** 받은 왕복 재기 메시지 (답하거나 잰다). 처리했으면 true */
  private onPing(m: NetMsg, via: 'c' | 'd'): boolean {
    if (m.t !== 'dp' && m.t !== 'dq') return false;
    if (m.to !== this.me.id) return true;
    if (m.t === 'dp') {
      const back = { t: 'dq', to: m.from, from: this.me.id, i: m.i, p: m.p, a: m.a, w: Date.now() };
      if (!(via === 'd' && this.p2p?.send(back))) this.ch.send(back);
    } else if (typeof m.a === 'number' && typeof m.w === 'number') {
      const ms = performance.now() - m.a;
      // 상대 시계 - 내 시계 (왕복 절반을 가는 길로 본 어림) — 두 기기 기록을 시간순으로 맞출 때 쓴다
      diag.ev('rtt', { p: m.p, via, ms: Math.round(ms), off: Math.round(m.w - (Date.now() - ms / 2)) });
      diag.peak(`rtt.${m.p}`, ms);
    }
    return true;
  }

  /** 직접 연결을 쓸 수 있는지가 바뀌었다 (판 메시지를 보낼 때 본다) */
  private notePath(fast: boolean) {
    if (this.lastFast === fast) return;
    const was = this.lastFast;
    this.lastFast = fast;
    if (was !== null || fast) diag.ev('path', { d: fast ? 1 : 0, st: this.p2p?.state ?? '-' });
  }

  /** 방장의 확인을 기다린다 (만든 사람은 바로 'ok'). ms 안에 답이 없으면 'timeout', 방이 비어 있으면 'empty' */
  waitWelcome(ms = 7000): Promise<'ok' | DenyWhy | 'timeout' | 'empty'> {
    if (this.meta.ok) return Promise.resolve('ok');
    if (this.denied) { const d = this.denied; this.denied = null; return Promise.resolve(d); }
    return new Promise((resolve) => {
      let done = false;
      const fin = (r: 'ok' | DenyWhy | 'timeout' | 'empty') => { if (!done) { done = true; clearTimeout(t1); clearTimeout(t2); resolve(r); } };
      const t1 = setTimeout(() => fin('timeout'), ms);
      // 잠깐 기다려도 아무도 없으면 없는 방
      const t2 = setTimeout(() => { if (!this.mates.some((m) => m.id !== this.me.id)) fin('empty'); }, 2500);
      this.waitFns.push(fin);
    });
  }

  get seat() { return seatOf(this.mates, this.me.id); }
  get leader() { return leaderOf(this.mates); }
  get amLeader() { return this.leader === this.me.id; }
  get partner(): Mate | null { return seated(this.mates).find((m) => m.id !== this.me.id) ?? null; }
  get title() { const h = seated(this.mates)[0]; return h ? cleanTitle(h.title) || `${h.name}의 방` : this.meta.title || `${this.me.name}의 방`; }
  get locked() { return this.mates.some((m) => m.lock) || this.meta.lock; }
  get connected() { return this.ch.connected(); }
  /** 직접 연결 상태 (null = 짝이 없거나 쓰지 않음) */
  get direct(): P2PState | null { return this.p2p?.state ?? null; }
  /** 직접 연결이 열려 있고 지금 지나갈 수 있다 (둘이 하기 판: 입력을 묶지 않고 틱마다 보낸다) */
  fast() { return this.p2p?.usable ?? false; }

  set(patch: Partial<RoomMeta>) {
    const next = { ...this.meta, ...patch };
    if (JSON.stringify(next) === JSON.stringify(this.meta)) return;
    const soft = SOFT.some((k) => next[k] !== this.meta[k]);
    if (soft) next.v = this.meta.v + 1;
    this.meta = next;
    this.mergeMe();
    void this.ch.track(next).catch(() => undefined);
    if (soft && !this.left) this.ch.send({ t: 'me', from: this.me.id, ...readSoft(next as unknown as NetMsg) });
    this.linkPartner();
    this.emit();
  }

  send(m: NetMsg) {
    if (this.left) return;
    if (!QUIET.has(m.t)) debugEvent(`보냄 ${m.t}`);
    const rec = diag.active;
    if (rec && !DIAG_QUIET.has(m.t)) diag.ev('tx', diagMsg(m));
    if (DIRECT.has(m.t)) {
      const ok = !!this.p2p?.send(m);
      if (rec) { this.notePath(ok); diag.count(`o.${ok ? 'd' : 'c'}.${m.t}`, JSON.stringify(m).length); }
      if (ok) return;
    } else if (rec) diag.count(`o.c.${m.t === 'rtc' ? `rtc.${m.k}` : m.t}`, JSON.stringify(m).length);
    this.ch.send(m);
  }
  onChange(fn: () => void) { this.changeFns.add(fn); return () => { this.changeFns.delete(fn); }; }
  onMsg(fn: (m: NetMsg) => void) { this.msgFns.add(fn); return () => { this.msgFns.delete(fn); }; }

  async leave() {
    if (this.left) return;
    this.left = true;
    this.changeFns.clear();
    this.msgFns.clear();
    this.p2p?.close();
    this.p2p = null;
    if (this.pingTimer) clearInterval(this.pingTimer);
    this.pingTimer = null;
    await this.ch.leave().catch(() => undefined);
    // 채널을 닫은 뒤 (닫힘 사건까지 들어가게) · 이 방의 세션일 때만
    if (this.diagSession) diag.end('leave', false, this.diagSession);
  }

  private mergeMe() {
    this.mates = [...this.mates.filter((m) => m.id !== this.me.id), { ...this.meta, id: this.me.id }];
  }

  private onPresence(list: Member<RoomMeta>[]) {
    if (this.left) return;
    this.mates = list.filter((m) => m.key !== this.me.id).map((m) => {
      const mate = { ...cleanMeta(m.meta), id: m.key };
      const soft = this.soft.get(m.key);
      return soft && soft.v > mate.v ? { ...mate, ...soft } : mate;
    });
    for (const id of this.soft.keys()) if (!list.some((m) => m.key === id)) this.soft.delete(id);
    for (const id of this.answered.keys()) if (!list.some((m) => m.key === id)) this.answered.delete(id);
    this.mergeMe();
    // 들어오는 사람: 앞사람들 뒤 순서로 (시계가 달라도 먼저 있던 사람보다 앞서지 않게)
    if (!this.synced && this.meta.at === JOINING_AT) {
      const others = this.mates.filter((m) => m.id !== this.me.id && m.at < JOINING_AT);
      if (others.length) {
        this.synced = true;
        this.set({ at: Math.max(Date.now(), ...others.map((m) => m.at + 1)) });
      }
    }
    if (this.amLeader) this.gatekeep();
    this.linkPartner();
    this.emit();
  }

  /** 짝(두 자리 모두 확인됨)이 생기거나 바뀌면 직접 연결을 새로, 없어지면 닫는다 */
  private linkPartner() {
    const p = this.partner;
    const want = this.makePc !== null && this.meta.ok && p?.ok ? p.id : null;
    if (this.p2p && this.p2p.peer === want) return;
    this.p2p?.close();
    this.p2p = null;
    if (!want) return;
    const link: P2PLink = new P2PLink(
      (m) => this.ch.send(m),
      this.me.id,
      want,
      (m, n) => this.onMessage(m, 'd', n),
      (st) => { debugEvent(`직접 연결 ${st}`); diag.ev('p2p', { s: st }); if (this.p2p === link) this.emit(); },
      this.makePc!,
    );
    this.p2p = link;
    link.start();
  }

  /** 방장: 새로 온 사람 확인 */
  private gatekeep() {
    const seats = seated(this.mates);
    for (const m of this.mates) {
      if (m.id === this.me.id) continue;
      // 확인이 끝난 사람의 답은 잊는다: 나갔다 다시 오면 새로 답해야 한다 (안 그러면 '방장이 답하지 않아요')
      if (m.ok || m.at >= JOINING_AT) this.answered.delete(m.id);
      if (m.at >= JOINING_AT) continue;
      const inSeat = seats.some((s) => s.id === m.id);
      let ans: 'ok' | DenyWhy;
      if (!inSeat) ans = 'full';
      else if (m.ok) continue;
      else if (this.meta.pw && m.pw !== this.meta.pw) ans = 'pw';
      else ans = 'ok';
      const key = `${m.id}:${m.pw}:${ans}`;
      if (this.answered.get(m.id) === key) continue;
      this.answered.set(m.id, key);
      this.send(ans === 'ok' ? { t: 'welcome', to: m.id } : { t: 'deny', to: m.id, why: ans });
    }
  }

  private onMessage(m: NetMsg, via: 'c' | 'd' = 'c', bytes = -1) {
    if (this.left || !m || typeof m !== 'object') return;
    if (!QUIET.has(m.t)) debugEvent(`받음 ${m.t}${m.why ? ' ' + String(m.why) : ''}`);
    if (diag.active) {
      diag.count(`i.${via}.${m.t === 'rtc' ? `rtc.${m.k}` : m.t}`, bytes >= 0 ? bytes : JSON.stringify(m).length);
      if (!DIAG_QUIET.has(m.t)) diag.ev('rx', { ...diagMsg(m), via });
    }
    if (this.onPing(m, via)) return;
    if (m.t === 'me') {
      const from = typeof m.from === 'string' ? m.from : '';
      const i = this.mates.findIndex((x) => x.id === from);
      if (!from || from === this.me.id || i < 0) return;
      const soft = readSoft(m);
      if (soft.v <= this.mates[i].v) return;
      this.soft.set(from, soft);
      this.mates = this.mates.map((x, j) => (j === i ? { ...x, ...soft } : x));
      this.emit();
      return;
    }
    if (m.t === 'rtc') {
      const sig = readSignal(m);
      if (sig && sig.to === this.me.id) {
        // 내가 아직 짝을 못 본 사이에 온 신호: 짝을 다시 확인하고 넘긴다
        if (!this.p2p) this.linkPartner();
        this.p2p?.onSignal(sig);
      }
      return;
    }
    if ((m.t === 'welcome' || m.t === 'deny') && m.to === this.me.id) {
      if (m.t === 'welcome') {
        if (!this.meta.ok) this.set({ ok: true });
        this.waitFns.splice(0).forEach((f) => f('ok'));
      } else if (!this.meta.ok) {
        const why: DenyWhy = m.why === 'pw' ? 'pw' : 'full';
        if (this.waitFns.length) this.waitFns.splice(0).forEach((f) => f(why));
        else this.denied = why;
      }
      return;
    }
    this.msgFns.forEach((f) => f(m));
  }

  /** 비밀번호를 다시 넣었다: 방장에게 다시 묻는다 */
  async retryPw(code: string, pw: string) {
    const h = await pwHash(code, pw);
    this.answered.clear();
    this.denied = null;
    this.set({ pw: h, lock: !!h });
  }

  private emit() {
    this.noteRole();
    this.changeFns.forEach((f) => f());
  }
}

/** 진단 기록에 남길 메시지 요약 (종류와 짧은 값만 — 이름 · 상태 JSON 은 뺀다) */
function diagMsg(m: NetMsg): Record<string, unknown> {
  const o: Record<string, unknown> = { t: m.t };
  for (const k of ['why', 'kind', 'ok', 'v', 'ready', 'busy', 'away', 'char', 'n', 'k', 'q', 'i', 'region'] as const) {
    const v = m[k];
    if (v !== undefined && (typeof v !== 'string' || v.length <= 24) && typeof v !== 'object') o[k] = v;
  }
  if (typeof m.r === 'string') o.r = m.r.slice(0, 8);
  if (typeof m.from === 'string') o.from = m.from.slice(0, 6);
  if (typeof m.to === 'string') o.to = m.to.slice(0, 6);
  return o;
}
