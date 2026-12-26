/**
 * 같이 하기의 방: 스토리 층에 들어가면 뒤에서 저절로 생긴다 (디아블로 2 처럼). 방을 만드느라 기다리는 일은 없고, 통신이 안 되면 혼자 하는 판 그대로다.
 *
 *  - 방 목록 채널 edungeon-rooms: 방마다 한 사람(차례가 가장 앞인 사람)이 방 모습을 올린다. 심연 입구 창을 여는 동안 읽는다.
 *  - 방 채널 edungeon:<코드>: 사람 목록(presence Seat) · 들어가기 묻기(hi → ok | no) · 직접 연결 신호(rtc) · 직접 연결이 안 될 때의 중계(c).
 *  - 사람마다 직접 연결(p2p.ts)을 하나씩. 싸우는 내용(coop.ts 의 Packet)은 되면 직접, 안 되면 방 채널로 보낸다. 층이 바뀌어도 연결은 그대로 쓴다.
 *  - 다음 층: 먼저 누른 사람이 새 판을 열고, 나머지는 그 판에 들어간다 (next).
 */
import { DIFFS, ELEMS, K, KNIGHTS, REGIONS, type Elem, type Sex } from '../../../../supabase/functions/_shared/edungeon/data.ts';
import type { Run } from '../../../../supabase/functions/_shared/edungeon/rules.ts';
import type { Channel, Member, NetMsg } from './channel.ts';
import { MAX, type Packet, type Wire } from './coop.ts';
import { hasWebRtc, P2PLink, readSignal, type PcFactory } from './p2p.ts';

/** 어느 판의 어느 층인가 (들어가는 데 필요한 것만) */
export interface Floor0 { id: string; region: number; floor: number; diff: number; seed: number }
export interface Seat { /** 고칠 때마다 커진다: 늦게 온 옛 모습이 새 모습을 덮지 않게 */ v: number; ok: boolean; ord: number; name: string; elem: Elem; sex: Sex; lv: number; run: Floor0 | null }
export interface RoomInfo { code: string; id: string; name: string; elem: Elem; sex: Sex; lv: number; n: number; ids: string[]; run: Floor0 }
export interface Mate extends Seat { id: string }
export interface Hooks { channel<M>(name: string, key: string): Promise<Channel<M>>; blocked(id: string, name: string): boolean; now(): number; /** 직접 연결을 쓸 수 있나 */ direct: boolean; makePc?: PcFactory; /** 사람이 바뀌었다 */ change(): void; packet(from: string, p: Packet): void; bye(id: string): void; /** 누가 새 층을 열었다 */ went(m: Mate): void; /** 같은 층을 둘이 동시에 열어 갈라졌다: 차례가 앞인 이 사람의 판으로 옮긴다 */ clash(r: Floor0): void }

export const keyOf = (r: Pick<Floor0, 'region' | 'floor' | 'diff' | 'seed'>): string => `${r.seed}.${r.region}.${r.diff}.${r.floor}`;
export const floor0 = (r: Run): Floor0 => ({ id: r.id, region: r.region, floor: r.floor, diff: r.diff, seed: r.seed });
export const validCode = (c: string): boolean => /^[a-z0-9]{6}$/.test(c);
export const cleanCode = (raw: string | null): string => (raw ?? '').toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 6);
const newCode = (): string => { const a = 'abcdefghjkmnpqrstuvwxyz23456789'; return Array.from(crypto.getRandomValues(new Uint32Array(6)), (v) => a[v % a.length]).join(''); };
const goodId = (id: unknown): id is string => typeof id === 'string' && /^(?:[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}|local-[a-z0-9]{1,16})$/i.test(id);
const whole = (v: unknown, lo: number, hi: number): number | null => (Number.isInteger(v) && (v as number) >= lo && (v as number) <= hi ? (v as number) : null);
/** 남이 보낸 것은 모양을 보고 받는다 */
export function readFloor(v: unknown): Floor0 | null {
  const r = v as Partial<Floor0> | null; if (!r || typeof r !== 'object' || typeof r.id !== 'string' || !/^[0-9a-z-]{4,40}(:[0-9.]{1,20})?$/i.test(r.id)) return null;
  const region = whole(r.region, 0, REGIONS.length - 1), floor = whole(r.floor, 1, K.floors), diff = whole(r.diff, 0, DIFFS.length - 1), seed = whole(r.seed, 0, 0xffffffff); return region === null || floor === null || diff === null || seed === null ? null : { id: r.id, region, floor, diff, seed };
}
const nameOf = (v: unknown): string => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, 12) || '이름 없음';
function readSeat(v: unknown): Seat | null {
  const s = v as Partial<Seat> | null; if (!s || typeof s !== 'object' || !ELEMS.includes(s.elem as Elem) || !KNIGHTS[s.elem as Elem]) return null;
  return { v: whole(s.v, 0, 1e15) ?? 0, ok: s.ok === true, ord: whole(s.ord, 0, 1e9) ?? 1e9, name: nameOf(s.name), elem: s.elem as Elem, sex: s.sex === 'f' ? 'f' : 'm', lv: whole(s.lv, 1, 99) ?? 1, run: readFloor(s.run) };
}
/** 방 목록에 올라온 것들 → 들어갈 수 있는 방 (내가 차단한 사람이 있는 방은 뺀다) */
export function roomsFrom(l: Member<{ r: RoomInfo | null }>[], me: string, blocked: (id: string, name: string) => boolean): RoomInfo[] {
  const out = new Map<string, RoomInfo>();
  for (const m of l) {
    const r = m.meta?.r as Partial<RoomInfo> | null; if (!r || typeof r !== 'object' || !goodId(m.key) || m.key === me || !validCode(String(r.code))) continue;
    const s = readSeat({ ...r, v: 0, ord: 0, ok: true }), run = readFloor(r.run), n = whole(r.n, 1, MAX), ids = Array.isArray(r.ids) ? r.ids.filter(goodId).slice(0, MAX) : []; if (!s || !run || !n) continue;
    if (n >= MAX || ids.includes(me) || blocked(m.key, s.name) || ids.some((i) => blocked(i, ''))) continue; out.set(r.code!, { code: r.code!, id: m.key, name: s.name, elem: s.elem, sex: s.sex, lv: s.lv, n, ids, run });
  }
  return [...out.values()].slice(0, 30);
}
const wait = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

/** 방 목록 채널 하나 (읽기와 올리기를 함께) */
export class Lobby {
  private ch: Channel<{ r: RoomInfo | null }> | null = null; private busy: Promise<void> | null = null; private mine: RoomInfo | null = null; private reading = false; private l: Member<{ r: RoomInfo | null }>[] = [];
  /** 목록이 바뀌었다 */ onChange: () => void = () => undefined; private me: string; private h: Hooks;
  constructor(me: string, h: Hooks) { this.me = me; this.h = h; }
  rooms(): RoomInfo[] { return roomsFrom(this.l, this.me, this.h.blocked); }
  get ready(): boolean { return !!this.ch?.connected(); }
  read(on: boolean): void { this.reading = on; if (!on) this.onChange = () => undefined; this.sync(); }
  post(r: RoomInfo | null): void { if (JSON.stringify(r) === JSON.stringify(this.mine)) return; this.mine = r; this.sync(); }
  private sync(): void {
    if (this.busy) return; const want = this.reading || !!this.mine;
    if (want && !this.ch) {
      this.busy = (async () => {
        try { const ch = await this.h.channel<{ r: RoomInfo | null }>('edungeon-rooms', this.me); this.ch = ch; ch.onPresence((l) => { this.l = l; this.onChange(); }); await ch.join({ r: this.mine }); this.onChange(); } catch { const ch = this.ch; this.ch = null; void ch?.leave(); await wait(4000); }
      })().finally(() => { this.busy = null; this.sync(); });
    } else if (!want && this.ch) { const ch = this.ch; this.ch = null; this.l = []; this.busy = ch.leave().catch(() => undefined).finally(() => { this.busy = null; this.sync(); }); }
    else if (this.ch && JSON.stringify(this.mine) !== this.sent) { this.sent = JSON.stringify(this.mine); void this.ch.track({ r: this.mine }); }
  }
  private sent = 'null';
}
export type Why = 'full' | 'gone' | 'net' | 'over';
export class Party implements Wire {
  code = ''; ord = 1; /** 들어온 사람들 (나는 빼고) */ mates = new Map<string, Mate>();
  private ch: Channel<Seat> | null = null; private links = new Map<string, P2PLink>(); private seats: Member<Seat>[] = []; private lost = new Map<string, number>(); private going = new Map<string, { key: string; at: number; ord: number }>(); private wanted = new Map<string, number>(); private dead = false; private timer: ReturnType<typeof setInterval> | null = null; private answer: ((m: NetMsg) => void) | null = null;
  readonly me: string; seat: Seat; private h: Hooks; private lobby: Lobby; private _open: boolean; private _shut = false; /** 떠난 사람과 그때의 자리 번호 */ private left = new Map<string, number>();
  constructor(o: { me: string; seat: Omit<Seat, 'v' | 'ok' | 'ord' | 'run'>; open: boolean; lobby: Lobby; h: Hooks }) { this.me = o.me; this.seat = { ...o.seat, v: 0, ok: false, ord: 0, run: null }; this.h = o.h; this.lobby = o.lobby; this._open = o.open; }
  /** 방 목록에 보인다 */
  get open(): boolean { return this._open; } set open(on: boolean) { if (on !== this._open) { this._open = on; this.post(); } }
  /** 지금은 들어올 수 없다 (층이 끝났거나, 혼자 멈춰 두었다) */
  get shut(): boolean { return this._shut; } set shut(on: boolean) { if (on !== this._shut) { this._shut = on; this.post(); } }
  get list(): Mate[] { return [...this.mates.values()].sort((a, b) => a.ord - b.ord || (a.id < b.id ? -1 : 1)); }
  get online(): boolean { return !!this.ch?.connected(); }

  // ── 만들기 · 들어가기 ──
  /** 새 방 (층에 들어간 뒤 뒤에서). 안 되면 조용히 다시 해 본다 */
  async create(run: Floor0): Promise<void> {
    this.seat = { ...this.seat, v: Date.now(), ok: true, ord: 1, run };
    for (let i = 0; !this.dead; i++) { this.code = newCode(); if (await this.connect()) { if (this.seat.v) void this.ch?.track(this.seat); this.post(); return; } await wait(Math.min(30_000, 5000 * (i + 1))); }
  }
  /** 남의 방에 묻는다. 되면 지금 그 방이 있는 층 */
  async enter(code: string): Promise<Floor0 | Why> {
    this.code = code; if (!(await this.connect())) { this.leave(); return 'net'; }
    for (let i = 0; i < 6 && !this.dead; i++) {
      const got = await new Promise<NetMsg | null>((r) => { this.answer = r; this.ch?.send({ t: 'hi', from: this.me, name: this.seat.name, i }); setTimeout(() => r(null), i ? 1600 : 1100); }); this.answer = null;
      if (got?.t === 'no') { this.leave(); return got.why === 'full' || got.why === 'over' ? got.why : 'gone'; }
      const run = got && readFloor(got.run); if (run) { this.ord = whole(got.ord, 1, 1e9) ?? 9; return run; }
    }
    this.leave(); return 'gone';
  }
  /** 이 층에서 함께한다 (새로 열었거나 들어갔다) */
  settle(run: Floor0): void { if (this.dead) return; this._shut = false; this.settled = this.h.now(); this.seat = { ...this.seat, v: Math.max(this.seat.v + 1, Date.now()), ok: true, ord: this.ord, run }; this.going.delete(this.me); void this.ch?.track(this.seat); this.ch?.send({ t: 'go', from: this.me, ord: this.ord, seat: this.seat }); this.read(); this.post(); for (const m of this.list) this.split(m); }
  private settled = -1e9;
  /** 5초 안에 갈라진 것만: 그 뒤에 여는 사람은 이미 앞사람의 판을 알고 있다 */
  private split(m: Mate): void { const a = this.seat.run, b = m.run; if (a && b && this.h.now() - this.settled < 5000 && (m.ord < this.ord || (m.ord === this.ord && m.id < this.me)) && a.region === b.region && a.floor === b.floor && a.diff === b.diff && keyOf(a) !== keyOf(b) && keyOf(b) !== this.done) { this.settled = -1e9; setTimeout(() => { if (!this.dead) this.h.clash(b); }, 0); } }
  private done = '';
  private async connect(): Promise<boolean> {
    try {
      const ch = await this.h.channel<Seat>('edungeon:' + this.code, this.me); if (this.dead) return false; this.ch = ch;
      ch.onPresence((l) => { this.seats = l; this.read(); }); ch.onMessage((m) => this.on(m)); await ch.join(this.seat); if (this.dead) { void ch.leave(); return false; }
      this.timer ??= setInterval(() => this.read(), 2000); return true;
    } catch { const ch = this.ch; this.ch = null; void ch?.leave(); return false; }
  }
  leave(): void {
    if (this.dead) return; this.dead = true; if (this.timer) clearInterval(this.timer); this.lobby.post(null); this.ch?.send({ t: 'bye', from: this.me }); const ch = this.ch; this.ch = null;
    // 인사가 나갈 틈을 준다
    setTimeout(() => { for (const l of this.links.values()) l.close(); this.links.clear(); void ch?.leave(); }, 120); this.mates.clear();
  }

  // ── 사람 목록 ──
  private read(): void {
    if (this.dead) return; const now = this.h.now(); let ch = false;
    for (const m of this.seats) { const s = readSeat(m.meta); if (!s?.ok || m.key === this.me || !goodId(m.key)) continue; ch = this.sit(m.key, s) || ch; }
    for (const id of [...this.mates.keys()]) {
      if (this.seats.some((m) => m.key === id) || this.links.get(id)?.usable) { this.lost.delete(id); continue; }
      const at = this.lost.get(id); if (!at) this.lost.set(id, now); else if (now - at > 12_000) { this.gone(id); ch = true; }
    }
    if (ch) this.h.change(); this.post();
  }
  private sit(id: string, s: Seat): boolean {
    const old = this.mates.get(id); if ((old && s.v < old.v) || s.v <= (this.left.get(id) ?? -1)) return false; if (!old && this.mates.size >= MAX - 1) return false; if (this.h.blocked(id, s.name)) s = { ...s, name: '기사' };
    this.wanted.delete(id); if (old && JSON.stringify({ ...old, id: undefined }) === JSON.stringify(s)) return false; this.mates.set(id, { ...s, id });
    if (!old && this.seat.ok) this.link(id); if (s.run && this.seat.run && s.run.id !== old?.run?.id && keyOf(s.run) !== keyOf(this.seat.run)) this.h.went(this.mates.get(id)!); this.split(this.mates.get(id)!); return true;
  }
  private link(id: string): void {
    if (this.links.has(id) || !this.h.direct || (!this.h.makePc && !hasWebRtc())) return;
    const l = new P2PLink((m) => this.ch?.send(m), this.me, id, (m) => { if (m.t === 'c') this.h.packet(id, m as unknown as Packet); else if (m.t === 'bye') this.gone(id, true); }, () => undefined, this.h.makePc); this.links.set(id, l); l.start();
  }
  private gone(id: string, tell = false): void { const m = this.mates.get(id); if (!m) return; this.mates.delete(id); if (tell) this.left.set(id, m.v); if (this.left.size > 50) this.left.delete(this.left.keys().next().value!); this.links.get(id)?.close(); this.links.delete(id); this.lost.delete(id); this.going.delete(id); this.h.bye(id); if (tell) { this.seats = this.seats.filter((m) => m.key !== id); this.h.change(); this.post(); } }
  /** 방 목록에는 차례가 가장 앞인 사람만 올린다 */
  private post(): void {
    const s = this.seat, first = !this.list.some((m) => m.ord < this.ord || (m.ord === this.ord && m.id < this.me));
    this.lobby.post(this._open && !this._shut && !this.dead && this.online && s.ok && s.run && first ? { code: this.code, id: this.me, name: s.name, elem: s.elem, sex: s.sex, lv: s.lv, n: this.mates.size + 1, ids: [this.me, ...this.mates.keys()], run: s.run } : null);
  }
  private on(m: NetMsg): void {
    if (this.dead || !m || typeof m !== 'object' || !goodId(m.from) || m.from === this.me) return;
    if (m.t === 'c') { if (m.to === this.me && this.mates.has(m.from)) this.h.packet(m.from, m as unknown as Packet); return; }
    if (m.t === 'rtc') { const s = readSignal(m); if (s && s.to === this.me && this.mates.has(s.from)) { this.link(s.from); this.links.get(s.from)?.onSignal(s); } return; }
    if (m.t === 'bye') { this.gone(m.from, true); return; }
    if ((m.t === 'ok' || m.t === 'no') && m.to === this.me) { this.answer?.(m); return; }
    if (m.t === 'hi' && this.seat.ok) this.door(m.from, nameOf(m.name), whole(m.i, 0, 20) ?? 0);
    if (m.t === 'go') { const s = readSeat(m.seat); if (s?.ok && this.mates.has(m.from)) { this.going.delete(m.from); if (this.sit(m.from, s)) this.h.change(); const q = this.seats.find((x) => x.key === m.from); if (q) q.meta = s; this.post(); } }
    if (m.t === 'going' && typeof m.key === 'string' && this.mates.has(m.from)) this.going.set(m.from, { key: m.key, at: this.h.now(), ord: whole(m.ord, 0, 1e9) ?? 1e9 });
  }
  /** 문지기: i 번째 물음에는 차례가 i 번째인 사람이 답한다 (앞사람이 화면을 껐어도 들어올 수 있게) */
  private door(id: string, name: string, i: number): void {
    const all = [...this.list.map((m) => ({ id: m.id, ord: m.ord })), { id: this.me, ord: this.ord }].sort((a, b) => a.ord - b.ord || (a.id < b.id ? -1 : 1)); if (all[i % all.length].id !== this.me) return; const now = this.h.now();
    for (const [k, t] of this.wanted) if (now - t > 10_000) this.wanted.delete(k);
    if (this.h.blocked(id, name)) { this.ch?.send({ t: 'no', to: id, from: this.me, why: 'gone' }); return; }
    if (this._shut) { this.ch?.send({ t: 'no', to: id, from: this.me, why: 'over' }); return; }
    if (!this.mates.has(id) && !this.wanted.has(id) && this.mates.size + this.wanted.size >= MAX - 1) { this.ch?.send({ t: 'no', to: id, from: this.me, why: 'full' }); return; }
    if (!this.mates.has(id)) this.wanted.set(id, now); this.ch?.send({ t: 'ok', to: id, from: this.me, ord: Math.max(...all.map((x) => x.ord)) + 1 + [...this.wanted.keys()].indexOf(id), run: this.seat.run });
  }

  // ── 다음 층 ──
  /** 이 층에 이미 들어가 있는 사람의 판 (방금 끝낸 판은 뺀다) */
  find(t: { region: number; floor: number; diff: number }, last: string, before = 1e9): Floor0 | null { return this.list.find((m) => m.ord < before && m.run && m.run.region === t.region && m.run.floor === t.floor && m.run.diff === t.diff && keyOf(m.run) !== last)?.run ?? null; }
  /**
   * 다음 층으로: 먼저 연 사람이 있으면 그 판에 들어가고, 막 여는 중인 사람이 있으면 잠깐 기다리고, 없으면 내가 연다.
   * 둘이 똑같이 눌렀으면 차례가 앞인 사람의 판으로 모인다
   */
  async next(t: { region: number; floor: number; diff: number }, o: { start: (() => Promise<Floor0 | null>) | null; join: (r: Floor0) => Promise<Floor0 | null> }): Promise<Floor0 | null> {
    const last = (this.done = this.seat.run ? keyOf(this.seat.run) : ''), key = `${t.region}.${t.floor}.${t.diff}`, opening = (before: number) => [...this.going].some(([id, g]) => this.mates.has(id) && g.key === key && g.ord < before && this.h.now() - g.at < 6000);
    const other = async (before: number): Promise<Floor0 | null> => { while (!this.dead && !this.find(t, last, before) && opening(before)) await wait(80); const r = this.dead ? null : this.find(t, last, before); return r && o.join(r); };
    let run = await other(1e9); if (!run && o.start && !this.dead) {
      this.ch?.send({ t: 'going', from: this.me, key, ord: this.ord });
      run = await o.start(); const first = await other(this.ord); if (first) run = first;
    }
    if (this.dead) return null; // 기다리는 사이에 떠났다
    if (run) this.settle(run); return run;
  }

  // ── 싸우는 동안의 길 (coop.ts 가 쓴다) ──
  path(id: string): 'direct' | 'relay' | null { return this.links.get(id)?.usable ? 'direct' : this.mates.has(id) && this.ch?.connected() ? 'relay' : null; }
  send(id: string, p: Packet): void { const m = p as unknown as NetMsg; if (!this.links.get(id)?.send(m)) this.ch?.send({ ...m, to: id, from: this.me }); }
}
