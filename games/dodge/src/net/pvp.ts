/**
 * 1:1 대전 방 (시아탱크 · 시아배구처럼 서버 표 없이 실시간 채널만):
 *  - 방 목록: 채널 'dodge-rooms' Presence — 방에 들어간 사람이 { room, title, at, busy } 를 올리고, 같은 방 코드끼리 묶는다.
 *    아무도 없는 방은 저절로 사라진다. (HAPPY WORLD 접속 인원은 'dodge-lobby' — shared/presence.js 가 따로 센다)
 *  - 방: 채널 'dodge-room:<코드>' Presence { id, name, at, team, ready, busy } + Broadcast (start · snap · pad · quit · emo).
 *    가장 먼저 들어온 사람이 방장(팀 0, 왼쪽). 둘 다 준비하면 방장이 start { n, seed, host, guest } 를 보낸다.
 *  - 링크 초대: 주소 ?room=<코드>.
 *  - 빠른 대전: 채널 'dodge-quick' Presence { id, name, rating, at, w, v } — 모든 기기가 같은 규칙(pairUp)으로 짝을 짓고,
 *    짝이 된 둘은 quickRoomCode 방으로 들어가 바로 준비한다 (시아공성전 QuickSearch 와 같은 방식).
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import { LocalChannel, SupaChannel, type Channel, type Member, type NetMsg } from './channel.ts';
import { worldSupabase } from './world.ts';

export interface LobbyMeta { name: string; room: string | null; title: string; at: number; busy: boolean }
export interface RoomInfo { code: string; title: string; host: string; count: number; busy: boolean; open: boolean; at: number }
/**
 * 1:1 통신 판본. 조작 · 스냅샷 모양이나 경기 규칙(코트 크기 · 한 방 탈락 …)이 바뀌면 올린다.
 * 판본이 다른 두 기기(배포 전에 열어 둔 탭)는 서로 그림이 어긋나고 결과 보고가 달라지므로 같이 시작하지 않는다.
 * 6 = 2026-12-23 저스트 캐치(스냅샷 just 칸) · 3판 2선승 세트제(세트 사이 lineup · next 알림, 조작 · 상태에 세트 번호 k) · 유니폼 색
 * 2 = 2026-12-08 한 방 탈락 · 코트 780×234 · 던지기/받기 한 버튼 (판본 표시가 없는 옛 기기 = 1)
 */
export const NET_V = 6;
export interface RoomMeta { id: string; name: string; at: number; team: string[]; ready: boolean; busy: boolean; v?: number; /** 유니폼 색 id (data.ts UNIFORMS) */ uniform?: string }
export interface StartMsg { t: 'start'; v?: number; n: number; seed: number; host: { id: string; name: string; team: string[]; uniform?: string }; guest: { id: string; name: string; team: string[]; uniform?: string } }

export function newRoomCode(): string {
  const chars = 'abcdefghjkmnpqrstuvwxyz23456789';
  let s = '';
  for (let i = 0; i < 6; i++) s += chars[Math.floor(Math.random() * chars.length)];
  return s;
}
export const cleanRoomCode = (raw: string | null) => (raw ?? '').toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 24);
export const validRoomCode = (c: string) => /^[a-z0-9]{4,24}$/.test(c);
const cleanTitle = (s: unknown) => String(s ?? '').replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, 16);

export function roomsFrom(members: readonly Member<LobbyMeta>[]): RoomInfo[] {
  const by = new Map<string, Member<LobbyMeta>[]>();
  for (const m of members) {
    const code = m.meta?.room;
    if (typeof code !== 'string' || !validRoomCode(code)) continue;
    by.set(code, [...(by.get(code) ?? []), m]);
  }
  const rooms: RoomInfo[] = [];
  for (const [code, list] of by) {
    list.sort((a, b) => (Number(a.meta.at) || 0) - (Number(b.meta.at) || 0) || (a.key < b.key ? -1 : 1));
    const host = (list.find((m) => cleanTitle(m.meta.title)) ?? list[0]).meta; // 손님이 방장과 같은 at 를 올려도 방장이 정한 제목을 쓴다
    const name = String(host.name ?? '').slice(0, 12) || '이름 없음';
    const busy = list.some((m) => m.meta.busy === true);
    const count = Math.min(2, list.length);
    rooms.push({ code, title: cleanTitle(host.title) || `${name}의 방`, host: name, count, busy, open: !busy && count < 2, at: Number(host.at) || 0 });
  }
  const rank = (r: RoomInfo) => (r.open ? 0 : r.busy ? 1 : 2);
  return rooms.sort((a, b) => rank(a) - rank(b) || a.at - b.at);
}

export interface Me { id: string; name: string }

let sbP: Promise<SupabaseClient> | null = null;
async function makeChannel<M>(local: boolean, name: string, key: string): Promise<Channel<M>> {
  if (local) return new LocalChannel<M>(name, key);
  sbP ??= worldSupabase();
  return new SupaChannel<M>(await sbP, name, key);
}

/** 방 목록 (대기실) */
export class RoomList {
  rooms: RoomInfo[] = [];
  status: 'connecting' | 'ok' | 'error' = 'connecting';
  private ch: Channel<LobbyMeta> | null = null;
  private meta: LobbyMeta;
  private fns = new Set<() => void>();
  constructor(private local: boolean, private me: Me) {
    this.meta = { name: me.name, room: null, title: '', at: 0, busy: false };
  }
  async join() {
    if (this.ch) return;
    try {
      const ch = await makeChannel<LobbyMeta>(this.local, 'dodge-rooms', this.me.id);
      ch.onPresence((list) => { this.rooms = roomsFrom(list); this.emit(); });
      await ch.join(this.meta);
      this.ch = ch;
      this.status = 'ok';
    } catch {
      this.status = 'error';
    }
    this.emit();
  }
  setRoom(r: { code: string; title: string; at: number; busy: boolean } | null) {
    const next: LobbyMeta = r ? { name: this.me.name, room: r.code, title: r.title, at: r.at, busy: r.busy } : { name: this.me.name, room: null, title: '', at: 0, busy: false };
    if (JSON.stringify(next) === JSON.stringify(this.meta)) return;
    this.meta = next;
    void this.ch?.track(next).catch(() => undefined);
  }
  onChange(fn: () => void) {
    this.fns.add(fn);
    return () => this.fns.delete(fn);
  }
  private emit() { this.fns.forEach((f) => f()); }
  async leave() {
    const ch = this.ch;
    this.ch = null;
    await ch?.leave().catch(() => undefined);
  }
}

/** 대전 방 하나 */
export class Room {
  members: Member<RoomMeta>[] = [];
  private ch: Channel<RoomMeta> | null = null;
  meta: RoomMeta;
  private fns = new Set<() => void>();
  private msgFns = new Set<(m: NetMsg) => void>();
  private startFns = new Set<(s: StartMsg) => void>();
  private lastStart = 0;
  private pair: string[] = [];
  private sent = '';
  private trackT: ReturnType<typeof setTimeout> | null = null;
  title = '';

  constructor(private local: boolean, readonly code: string, me: Me, team: string[], uniform = 'blue') {
    this.meta = { id: me.id, name: me.name, at: Date.now(), team, ready: false, busy: false, v: NET_V, uniform };
  }

  async join() {
    const ch = await makeChannel<RoomMeta>(this.local, `dodge-room:${this.code}`, this.meta.id);
    ch.onPresence((list) => {
      const all = list.filter((m) => m.meta && typeof m.meta.id === 'string');
      // 상대 기기가 보낸 값은 모양을 맞춘 뒤에 쓴다 (팀이 배열이 아니면 방 카드 그리기가 멈춘다)
      for (const m of all) {
        m.meta.team = (Array.isArray(m.meta.team) ? m.meta.team : []).filter((t) => typeof t === 'string').slice(0, 4);
        m.meta.name = String(m.meta.name ?? '').slice(0, 12); // 이름이 글자가 아니면 방 카드 그리기가 멈춘다
        m.meta.uniform = typeof m.meta.uniform === 'string' ? m.meta.uniform.slice(0, 12) : 'blue';
      }
      all.sort((a, b) => (a.meta.at - b.meta.at) || (a.key < b.key ? -1 : 1));
      // 이미 둘이 정해진 방: 그 둘이 남아 있는 동안은 앞자리 (기기 시계가 이른 셋째가 들어와도 밀려나지 않는다)
      const here = this.pair.length === 2 && this.pair.every((id) => all.some((m) => m.meta.id === id));
      // 경기 중인 짝: 한 사람이 잠깐 안 보여도(휴대폰 소켓 재접속) 그대로 둔다 — 기다리던 셋째가 그 자리를 차지해 원래 사람이 밀려나지 않게.
      // 남은 짝의 busy 로 판단하므로 그 짝을 아는 기기(남은 사람 · 돌아온 사람 · 둘을 본 셋째)는 같은 답을 낸다
      const kept = here || (this.pair.length === 2 && all.some((m) => this.pair.includes(m.meta.id) && m.meta.busy === true));
      this.members = kept ? [...all.filter((m) => this.pair.includes(m.meta.id)), ...all.filter((m) => !this.pair.includes(m.meta.id))] : all;
      // 새 짝은 경기 중인 사람과는 맺지 않는다 (경기 도중 들어온 셋째가, 한 사람이 잠깐 안 보인 사이 남은 사람과 짝이 됐다고 여기지 않게)
      if (!kept) this.pair = all.length === 2 && (this.meta.busy || !all.some((m) => m.meta.busy === true)) ? all.map((m) => m.meta.id) : [];
      this.emit();
      this.maybeStart();
    });
    ch.onMessage((msg) => {
      if (msg.t === 'start') {
        const s = msg as unknown as StartMsg;
        if (s.guest?.id !== this.meta.id || s.n === this.lastStart || s.v !== NET_V || this.players[0]?.id !== s.host?.id) return; // 내 방장이 아닌 사람의 시작도 // 판본이 다른 방장(옛 탭)의 시작은 받지 않는다
        this.lastStart = s.n;
        // 방장 기기가 보낸 값도 모양을 맞춘다 (팀이 배열이 아니거나 이름이 글자가 아니면 경기 준비가 멈춘다)
        for (const p of [s.host, s.guest]) {
          p.name = String(p.name ?? '').slice(0, 12);
          p.team = (Array.isArray(p.team) ? p.team : []).filter((t) => typeof t === 'string').slice(0, 4);
          p.uniform = typeof p.uniform === 'string' ? p.uniform.slice(0, 12) : 'blue';
        }
        this.startFns.forEach((f) => f(s));
        return;
      }
      this.msgFns.forEach((f) => f(msg));
    });
    const joined = JSON.stringify(this.meta);
    await ch.join(this.meta);
    this.sent = joined;
    this.ch = ch;
    this.track(); // 들어가는 동안 바뀐 것 (준비 등)
  }

  /** 들어온 차례 (0 = 방장) */
  get players(): RoomMeta[] {
    return this.members.slice(0, 2).map((m) => m.meta);
  }
  get isHost(): boolean {
    return this.players[0]?.id === this.meta.id;
  }
  /** 둘 중 상대 기기의 판본이 나와 다르다 (한쪽이 새로고침해야 같이 할 수 있다) */
  get otherVersion(): boolean {
    return this.players.some((p) => p.id !== this.meta.id && p.v !== NET_V);
  }
  /** 셋째로 들어온 사람: 방이 가득 찼다 */
  get full(): boolean {
    return this.members.length > 2 && !this.players.some((p) => p.id === this.meta.id);
  }

  update(part: Partial<RoomMeta>) {
    this.meta = { ...this.meta, ...part };
    this.track();
    this.emit();
    this.maybeStart();
  }

  /** 방장: 둘 다 준비했으면 시작 알림 (세 번 보낸다 — 하나를 놓쳐도 시작) */
  private maybeStart() {
    if (!this.isHost || this.meta.busy) return;
    const ps = this.players;
    if (ps.length < 2 || !ps.every((p) => p.ready && !p.busy && p.team?.length === 4 && p.v === NET_V)) return;
    const guest = ps[1];
    const msg: StartMsg = {
      t: 'start', v: NET_V, n: Math.floor(Date.now() / 1000), seed: (Math.random() * 2 ** 31) >>> 0,
      host: { id: this.meta.id, name: this.meta.name, team: this.meta.team, uniform: this.meta.uniform }, guest: { id: guest.id, name: guest.name, team: guest.team, uniform: guest.uniform },
    };
    this.meta = { ...this.meta, busy: true, ready: false };
    this.track();
    for (const ms of [0, 300, 900]) setTimeout(() => this.ch?.send(msg as unknown as NetMsg), ms);
    this.startFns.forEach((f) => f(msg));
  }

  /** presence 알림을 0.4초에 한 번으로 묶고, 같은 내용은 다시 보내지 않는다 (자주 부르면 서버가 채널을 닫는다) */
  private track() {
    if (this.trackT) return;
    this.trackT = setTimeout(() => {
      this.trackT = null;
      const now = JSON.stringify(this.meta);
      if (!this.ch || now === this.sent) return; // 들어가는 중이면 join 뒤에 다시 보낸다
      this.sent = now;
      void this.ch?.track(this.meta).catch(() => { this.sent = ''; });
    }, 400);
  }
  send(msg: NetMsg) { this.ch?.send(msg); }
  onMsg(fn: (m: NetMsg) => void) {
    this.msgFns.add(fn);
    return () => { this.msgFns.delete(fn); };
  }
  onStart(fn: (s: StartMsg) => void) {
    this.startFns.add(fn);
    return () => this.startFns.delete(fn);
  }
  onChange(fn: () => void) {
    this.fns.add(fn);
    return () => this.fns.delete(fn);
  }
  private emit() { this.fns.forEach((f) => f()); }
  async leave() {
    const ch = this.ch;
    this.ch = null;
    if (this.trackT) clearTimeout(this.trackT);
    this.fns.clear();
    this.msgFns.clear();
    this.startFns.clear();
    await ch?.leave().catch(() => undefined);
  }
}

// ------------------------------------------------------------------ 빠른 대전

export interface QuickMeta {
  id: string;
  name: string;
  rating: number;
  at: number;
  /** 넓히기 단계 0 · 1 · 2 */
  w: number;
  /** 통신 판본 — 같은 판본끼리만 짝이 된다 */
  v: number;
}
/** 허용 점수 차: 처음 150점, 30초 뒤 400점, 50초 뒤 누구나 */
const QUICK_WINDOW = [150, 400, Infinity];
export const QUICK_WIDEN_MS = [30_000, 50_000];

/** 모든 기기가 같은 짝을 얻는 규칙: 먼저 온 사람부터, 허용 점수 차 안에서 가장 가까운 사람 (같으면 먼저 온 사람) */
export function pairUp(list: QuickMeta[]): [QuickMeta, QuickMeta][] {
  const ms = list.filter((m) => m && m.id && m.v === NET_V).sort((a, b) => a.at - b.at || (a.id < b.id ? -1 : 1));
  const used = new Set<string>();
  const out: [QuickMeta, QuickMeta][] = [];
  for (const a of ms) {
    if (used.has(a.id)) continue;
    let best: QuickMeta | null = null;
    for (const b of ms) {
      if (b.id === a.id || used.has(b.id)) continue;
      const lim = Math.max(QUICK_WINDOW[a.w] ?? 150, QUICK_WINDOW[b.w] ?? 150);
      const d = Math.abs(a.rating - b.rating);
      if (d > lim) continue;
      if (!best || d < Math.abs(a.rating - best.rating)) best = b;
    }
    if (best) {
      used.add(a.id);
      used.add(best.id);
      out.push([a, best]);
    }
  }
  return out;
}

/** 짝 둘의 방 코드 (두 기기가 같은 값을 얻게 presence 값만 쓴다) */
export const quickRoomCode = (a: QuickMeta, b: QuickMeta): string => {
  const [x, y] = [a, b].sort((p, q) => (p.id < q.id ? -1 : 1));
  return `q${cleanRoomCode(x.id).slice(0, 5)}${cleanRoomCode(y.id).slice(0, 5)}${(Math.abs(Math.trunc(Math.min(a.at, b.at))) % 46656).toString(36)}`;
};

/** 빠른 대전 찾기: 짝이 되면 onMatch(상대, 방 코드) 를 한 번 부르고 채널을 떠난다 */
export class QuickSearch {
  private ch: Channel<QuickMeta> | null = null;
  private meta: QuickMeta;
  private timers: ReturnType<typeof setTimeout>[] = [];
  private done = false;
  constructor(private local: boolean, me: { id: string; name: string; rating: number }, private onMatch: (opp: QuickMeta, code: string) => void, private onCount: (n: number) => void) {
    this.meta = { id: me.id, name: me.name, rating: Math.trunc(Number(me.rating) || 1000), at: Date.now(), w: 0, v: NET_V };
  }
  async start() {
    const ch = await makeChannel<QuickMeta>(this.local, 'dodge-quick', this.meta.id);
    if (this.done) return;
    this.ch = ch;
    ch.onPresence((list) => {
      if (this.done) return;
      // 다른 기기가 보낸 값: 모양이 맞는 것만, 숫자 칸은 숫자로 (pairUp · quickRoomCode 가 기기마다 다른 답을 내거나 멈추지 않게)
      const fin = (v: unknown, d: number) => (Number.isFinite(Number(v)) ? Number(v) : d);
      const metas = list
        .map((m) => m.meta)
        .filter((m) => m && typeof m.id === 'string' && m.id)
        .map((m) => ({ id: m.id, name: String(m.name ?? '').slice(0, 12), rating: Math.trunc(fin(m.rating, 1000)), at: fin(m.at, 0), w: fin(m.w, 0), v: fin(m.v, 0) }));
      this.onCount(metas.filter((m) => m.v === NET_V).length);
      const pair = pairUp(metas).find(([a, b]) => a.id === this.meta.id || b.id === this.meta.id);
      if (pair) {
        const opp = pair[0].id === this.meta.id ? pair[1] : pair[0];
        const code = quickRoomCode(pair[0], pair[1]);
        void this.stop();
        this.onMatch(opp, code);
      }
    });
    await ch.join(this.meta);
    // 30초 · 50초에 넓힌다 (presence 는 이 두 번만 다시 올린다)
    QUICK_WIDEN_MS.forEach((ms, i) => this.timers.push(setTimeout(() => {
      if (this.done || !this.ch) return;
      this.meta = { ...this.meta, w: i + 1 };
      void this.ch.track(this.meta).catch(() => undefined);
    }, ms)));
  }
  async stop() {
    this.done = true;
    this.timers.forEach((t) => clearTimeout(t));
    this.timers = [];
    const ch = this.ch;
    this.ch = null;
    await ch?.leave().catch(() => undefined);
  }
}
