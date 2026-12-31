/**
 * 둘이 하기 대화방 — 시아보글 games/bubble/src/duo/room.ts 를 옮겼다 (시아배구 방식: 서버 표 없이 실시간 채널만).
 * 다른 점: 고르는 것이 캐릭터가 아니라 직업(char 칸에 직업 id), 시작 지역 대신 이어할 판(res), 규칙 버전(rules — 다르면 낡은 쪽이 새로 고침).
 *  - 방 목록 채널 'dungeon-rooms' (DuoLobby): 둘이 하기 화면에 있는 사람마다 { 방 코드 · 방 이름 · 잠금 · 게임 중 } 을 올린다.
 *    같은 방 코드끼리 묶으면 방 목록 (roomsFrom). 아무도 없는 방은 저절로 사라진다.
 *  - 방 채널 'dungeon:<코드>' (DuoRoom): Presence = 대기실 정보 (RoomMeta), Broadcast = 대화 · 시작 · 게임 메시지.
 *  - 자리: 들어온 순서(at) 앞 두 사람. 셋째는 '가득 참'.
 *  - 방장(leader): 앞 두 사람 중 확인된(ok) 사람 가운데 **숨긴 탭이 아닌(away 아님)** 첫 사람 (숨긴 탭은 방장을 맡지 않는다 — 시아탱크 규칙).
 *    방장이 하는 일: 들어온 사람 확인(비밀번호 · 가득 참 → welcome / deny), 둘 다 준비면 판 시작(그 기기가 판의 방장).
 *    이어하기(res)는 그 판을 처음 연 사람(서버의 방장)이 시작한다 — 기록을 보낼 수 있는 사람이 그쪽뿐이라 (ui.ts starterId).
 *  - 비밀번호: 평문은 방을 만든 사람(과 비밀번호를 넣고 들어온 사람)의 기기에만. Presence 에는 sha-256(코드 · 비밀번호) 앞 16자만 올리고
 *    방장이 자기 값과 비교한다 (친목용 — 가볍게. 채널 이름을 아는 사람이 엿듣는 것까지 막지는 않는다).
 *  - 직접 연결 (../net/p2p.ts): 두 자리가 다 확인(ok)되면 WebRTC 로 직접 잇는다. 판 진행 메시지(DIRECT)는 열려 있으면 그 길로,
 *    아니면 방 채널로. 직접 받은 메시지도 방 채널로 받은 것과 똑같이 처리한다. ?p2p=0 이면 쓰지 않는다 (확인용).
 */
import type { Channel, Member, NetMsg } from '../net/channel.ts';
import { debugEvent } from '../ui/debug.ts';
import { DIRECT, P2PLink, hasWebRtc, newPc, readSignal, type P2PState, type PcFactory } from '../net/p2p.ts';

export const SEATS = 2;
/** ?p2p=0: 직접 연결을 쓰지 않는다 (방 채널만 — 비교 · 확인용) */
/** 확인용 기록에서 빼는 잦은 메시지 */
const QUIET = new Set(['in', 'gi', 'hold', 'emo', 'rtc', 'me']);
const P2P_ON = hasWebRtc() && !(typeof location !== 'undefined' && new URLSearchParams(location.search).get('p2p') === '0');

export interface RoomMeta {
  name: string;
  /** 고른 직업 (ClassId) */
  char: string;
  ready: boolean;
  /** 방에 들어온 순서 (ms). 들어오는 중에는 아주 큰 값 */
  at: number;
  title: string;
  /** 비밀번호 방 (이 사람이 비밀번호를 안다) */
  lock: boolean;
  /** 비밀번호 지문 (없으면 '') */
  pw: string;
  /** 규칙 버전 (DUNGEON_RULES) — 둘이 다르면 시작하지 않는다 */
  rules: number;
  /** 이어할 둘이 판 (dungeon_state savedDuo 의 run, '' = 새로 시작) */
  res: string;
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
const SOFT = ['char', 'ready', 'res', 'away', 'busy'] as const;
type Soft = Pick<RoomMeta, (typeof SOFT)[number] | 'v'>;
function readSoft(m: NetMsg): Soft {
  const c = cleanMeta(m as Partial<RoomMeta>);
  return { char: c.char, ready: c.ready, res: c.res, away: c.away, busy: c.busy, v: c.v };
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
/** 시작할 수 있나: 두 사람 모두 확인 · 준비 · 다른 직업 · 같은 규칙 · 같은 판(새로 / 같은 이어하기) */
export function canStart(list: readonly Mate[]): boolean {
  const s = seated(list);
  return s.length === SEATS && s.every((m) => m.ok && m.ready && !m.busy) && s[0].char !== s[1].char && s[0].rules === s[1].rules && s[0].res === s[1].res;
}

/**
 * Presence 키(= 사람 id)로 받아 주는 것: 로그인 사용자 UUID · 테스트 모드 'local-…'. 키는 들어오는 기기가 정하므로
 * 그 밖의 것(따옴표 · 꺾쇠 같은 것이 섞인 키)은 사람으로 치지 않는다 — 화면의 data-seat · data-say 속성에 들어간다.
 */
export const validMateId = (id: unknown): id is string =>
  typeof id === 'string' && /^(?:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|local-[a-z0-9]{1,16})$/i.test(id);

export const cleanTitle =(raw: unknown) => String(raw ?? '').replace(/\s+/g, ' ').trim().slice(0, 16);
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
  const text = `dungeon:${code}:${pw}`;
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
    char: typeof o.char === 'string' ? o.char.slice(0, 12) : 'knight',
    ready: o.ready === true, at: n(o.at, JOINING_AT), title: cleanTitle(o.title), lock: o.lock === true,
    pw: typeof o.pw === 'string' ? o.pw.slice(0, 32) : '', rules: Math.max(0, Math.floor(n(o.rules, 0))),
    res: typeof o.res === 'string' && /^[0-9a-zA-Z-]{1,40}$/.test(o.res) ? o.res : '', away: o.away === true, busy: o.busy === true, ok: o.ok === true, v: Math.max(0, Math.floor(n(o.v, 0))),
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
    if (!validMateId(m.key)) continue;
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
    rooms.push({ code, title: cleanTitle(h.title) || `${name}의 방`, host: name, hostChar: typeof h.char === 'string' ? h.char : 'knight', count, busy, lock: list.some((m) => m.meta.lock === true), open: !busy && count < SEATS, at: Number(h.at) || 0 });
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
    this.meta = { name: me.name, room: null, title: '', at: 0, char: 'knight', busy: false, lock: false };
  }

  join(): Promise<void> {
    if (this.status === 'ok') return Promise.resolve();
    this.joining ??= (async () => {
      this.status = 'connecting';
      this.emit();
      const ch = this.open<LobbyMeta>('dungeon-rooms', this.me.id);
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
    init: { title: string; char: string; rules: number; creator: boolean; pwHash: string },
    /** 직접 연결 만들기 (null = 쓰지 않음). 테스트는 가짜를 넣는다 */
    private makePc: PcFactory | null = P2P_ON ? newPc : null,
  ) {
    this.meta = {
      name: me.name, char: init.char, ready: false, at: init.creator ? Date.now() : JOINING_AT, title: cleanTitle(init.title), lock: !!init.pwHash,
      pw: init.pwHash, rules: init.rules, res: '', away: typeof document !== 'undefined' && document.hidden, busy: false, ok: init.creator, v: 0,
    };
    this.ch = open<RoomMeta>(`dungeon:${code}`, me.id);
    this.ch.onPresence((list) => this.onPresence(list));
    this.ch.onMessage((m) => this.onMessage(m));
  }

  async join() { await this.ch.join(this.meta); }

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

  /** 방 메시지 보내기: 보낸 사람(from = 내 id)을 늘 붙인다 — 받는 쪽은 짝의 id 인 것만 받는다 (판 메시지 · end · drop · leave …) */
  send(m: NetMsg) {
    if (this.left) return;
    if (!QUIET.has(m.t)) debugEvent(`보냄 ${m.t}`);
    const msg = m.from === this.me.id ? m : { ...m, from: this.me.id };
    if (DIRECT.has(msg.t) && this.p2p?.send(msg)) return;
    this.ch.send(msg);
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
    await this.ch.leave().catch(() => undefined);
  }

  private mergeMe() {
    this.mates = [...this.mates.filter((m) => m.id !== this.me.id), { ...this.meta, id: this.me.id }];
  }

  private onPresence(list: Member<RoomMeta>[]) {
    if (this.left) return;
    this.mates = list.filter((m) => m.key !== this.me.id && validMateId(m.key)).map((m) => {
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
      (m) => this.onMessage(m),
      (st) => { debugEvent(`직접 연결 ${st}`); if (this.p2p === link) this.emit(); },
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

  private onMessage(m: NetMsg) {
    if (this.left || !m || typeof m !== 'object') return;
    if (!QUIET.has(m.t)) debugEvent(`받음 ${m.t}${m.why ? ' ' + String(m.why) : ''}`);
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

  private emit() { this.changeFns.forEach((f) => f()); }
}
