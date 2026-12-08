/**
 * 1:1 대전 방 (시아탱크 · 시아배구처럼 서버 표 없이 실시간 채널만):
 *  - 방 목록: 채널 'dodge-rooms' Presence — 방에 들어간 사람이 { room, title, at, busy } 를 올리고, 같은 방 코드끼리 묶는다.
 *    아무도 없는 방은 저절로 사라진다. (HAPPY WORLD 접속 인원은 'dodge-lobby' — shared/presence.js 가 따로 센다)
 *  - 방: 채널 'dodge-room:<코드>' Presence { id, name, at, team, ready, busy } + Broadcast (start · snap · pad · quit · emo).
 *    가장 먼저 들어온 사람이 방장(팀 0, 왼쪽). 둘 다 준비하면 방장이 start { n, seed, host, guest } 를 보낸다.
 *  - 링크 초대: 주소 ?room=<코드>.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import { LocalChannel, SupaChannel, type Channel, type Member, type NetMsg } from './channel.ts';
import { worldSupabase } from './world.ts';

export interface LobbyMeta { name: string; room: string | null; title: string; at: number; busy: boolean }
export interface RoomInfo { code: string; title: string; host: string; count: number; busy: boolean; open: boolean; at: number }
export interface RoomMeta { id: string; name: string; at: number; team: string[]; ready: boolean; busy: boolean }
export interface StartMsg { t: 'start'; n: number; seed: number; host: { id: string; name: string; team: string[] }; guest: { id: string; name: string; team: string[] } }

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
    const host = list[0].meta;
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
  title = '';

  constructor(private local: boolean, readonly code: string, me: Me, team: string[]) {
    this.meta = { id: me.id, name: me.name, at: Date.now(), team, ready: false, busy: false };
  }

  async join() {
    const ch = await makeChannel<RoomMeta>(this.local, `dodge-room:${this.code}`, this.meta.id);
    ch.onPresence((list) => {
      this.members = list.filter((m) => m.meta && typeof m.meta.id === 'string').sort((a, b) => (a.meta.at - b.meta.at) || (a.key < b.key ? -1 : 1));
      this.emit();
      this.maybeStart();
    });
    ch.onMessage((msg) => {
      if (msg.t === 'start') {
        const s = msg as unknown as StartMsg;
        if (s.guest?.id !== this.meta.id || s.n === this.lastStart) return;
        this.lastStart = s.n;
        this.startFns.forEach((f) => f(s));
        return;
      }
      this.msgFns.forEach((f) => f(msg));
    });
    await ch.join(this.meta);
    this.ch = ch;
  }

  /** 들어온 차례 (0 = 방장) */
  get players(): RoomMeta[] {
    return this.members.slice(0, 2).map((m) => m.meta);
  }
  get isHost(): boolean {
    return this.players[0]?.id === this.meta.id;
  }
  /** 셋째로 들어온 사람: 방이 가득 찼다 */
  get full(): boolean {
    return this.members.length > 2 && !this.players.some((p) => p.id === this.meta.id);
  }

  update(part: Partial<RoomMeta>) {
    this.meta = { ...this.meta, ...part };
    void this.ch?.track(this.meta).catch(() => undefined);
    this.emit();
    this.maybeStart();
  }

  /** 방장: 둘 다 준비했으면 시작 알림 (세 번 보낸다 — 하나를 놓쳐도 시작) */
  private maybeStart() {
    if (!this.isHost || this.meta.busy) return;
    const ps = this.players;
    if (ps.length < 2 || !ps.every((p) => p.ready && !p.busy && p.team?.length === 4)) return;
    const guest = ps[1];
    const msg: StartMsg = {
      t: 'start', n: Math.floor(Date.now() / 1000), seed: (Math.random() * 2 ** 31) >>> 0,
      host: { id: this.meta.id, name: this.meta.name, team: this.meta.team }, guest: { id: guest.id, name: guest.name, team: guest.team },
    };
    this.meta = { ...this.meta, busy: true, ready: false };
    void this.ch?.track(this.meta).catch(() => undefined);
    for (const ms of [0, 300, 900]) setTimeout(() => this.ch?.send(msg as unknown as NetMsg), ms);
    this.startFns.forEach((f) => f(msg));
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
    this.fns.clear();
    this.msgFns.clear();
    this.startFns.clear();
    await ch?.leave().catch(() => undefined);
  }
}
