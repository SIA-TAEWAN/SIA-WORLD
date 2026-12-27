/**
 * 같이 하기의 맞추기 (순수 모듈: 화면 · 통신 길을 모른다. tests/coop.test.ts 가 나쁜 통신을 흉내 내어 돌린다).
 *
 * 누가 무엇을 정하나
 *  - 내 기사는 언제나 내 기기가 정한다. 통신을 기다리지 않으므로 조작이 늦어지거나 되돌려지지 않는다. 맞았는지도 내 화면을 보고 내 기기가 정한다.
 *  - 몬스터는 방장(host) 한 기기가 움직인다. 손님은 방장이 알려 준 자리를 조금 늦춰(Clock) 이어 그린다. 손님이 때린 것은 손님 화면에 바로 나오고(체력 · 밀림 · 쓰러짐), 방장에게 모아 보낸다.
 *  - 장비 · 상자 · 경험치는 저마다 자기 서버 판의 것을 받는다 (서로 뺏지 않는다).
 *
 * 끊기지 않게
 *  - 모든 기기가 층 전체를 갖고 있다. 방장이 나가거나 화면을 끄거나 SILENT 동안 조용하면 다음 사람이 보이는 그대로 이어서 움직인다(promote). 차례(term)가 큰 쪽이 방장이고, 같으면 id 가 작은 쪽.
 *    둘 다 살아 있는데 길만 끊겼다면 각자 이어서 하다가, 다시 이어지면 차례가 큰 쪽에 맞춘다. 그 사이 쓰러진 것은 양쪽 모두 쓰러진 것이 된다.
 *  - 꼭 닿아야 하는 것(피해 · 죽음 · 예고 · 연출)은 상대마다 번호를 붙여 받았다는 답(a)이 올 때까지 갖고 있다가 다시 보낸다. 직접 연결과 방 채널을 오가도 겹치거나 빠지지 않는다.
 *  - 자리와 몸짓은 새 것이 옛 것을 덮으므로 다시 보내지 않는다.
 */
import { KNIGHTS, type BossMove, type Elem, type Role, type Sex } from '../../../../supabase/functions/_shared/edungeon/data.ts';
import { goalOf } from '../../../../supabase/functions/_shared/edungeon/floor.ts';
import type { SkillNow } from '../../../../supabase/functions/_shared/edungeon/rules.ts';
import { type Ally, type Cue, type Ev, type Hero, type Hit, type Mob, type Pal, type Pet, type Shot, type World, type Zone, newPal, walkPal } from '../sim/world.ts';
import { PETS } from '../../../../supabase/functions/_shared/edungeon/pets.ts';

/** 보내는 간격 (ms): 직접 연결 · 방 채널(초당 20번 한도) */
export const EVERY = { direct: 33, relay: 100 };
/** 이만큼 소식이 없으면 방장을 넘겨받는다 (직접 · 방 채널) · 사람을 뺀다 */
export const SILENT = { direct: 1200, relay: 2200 }, LOST = 12_000;
export const MAX = 4;
/** 사람이 하나 늘 때마다 몬스터 체력 +60% */
export const hpOf = (n: number): number => 1 + 0.6 * (n - 1);

export interface Info { name: string; elem: Elem; sex: Sex; arm: number; lv: number; load: number[]; /** 펫 번호 (−1 없음) · 희귀한 색 */ pet?: number; petc?: number }
/** 통신 길 (party.ts). path: 지금 그 사람에게 가는 길 */
export interface Wire { path(id: string): 'direct' | 'relay' | null; send(id: string, p: Packet): void }
type Item = [ts: number, kind: string, ...rest: unknown[]];
export interface Packet { t: 'c'; f: string; /** 이 사람과 새로 만난 번호: 바뀌면 번호를 처음부터 센다 */ e: number; s: number; q: number; w: string; h: number[]; /** 받은 번호 */ a: number; /** 갖고 있는 가장 앞 번호 · 이번에 보내는 첫 번호 */ b: number; n: number; r: Item[]; z?: 1; m?: number[][]; u?: number; /** 함께 싸우는 것 */ p?: number[]; o: number }

const ST = ['idle', 'move', 'wind', 'rest', 'fuse', 'stun'] as const, MV: BossMove[] = ['slam', 'beam', 'ring', 'cone', 'rain', 'call', 'cross', 'march', 'spiral'], ROLE: Role[] = ['rush', 'shoot', 'shield', 'bomb', 'boss', 'goblin'];
const R = Math.round, hyp = Math.hypot, num = (v: unknown, lo: number, hi: number): number => (typeof v === 'number' && Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : 0);
const turn = (a: number, b: number, k: number): number => a + Math.atan2(Math.sin(b - a), Math.cos(b - a)) * k;

/**
 * 상대의 시계를 조금 늦춰 튼다. 늦는 정도는 통신이 흔들리는 만큼 저절로 늘고 준다: 늘릴 때도 줄일 때도 재생 빠르기를 살짝 바꿀 뿐 건너뛰지 않는다.
 */
export class Clock {
  private l: { d: number; at: number }[] = []; private shift: number | null = null; private want = 0; private n = 0; private last = 0;
  /** 화면이 상대보다 늦은 정도 (ms, 확인용) */ get delay(): number { return this.shift === null ? 0 : R(this.shift - Math.min(...this.l.map((x) => x.d))); }
  add(ts: number, now: number, gap: number): void {
    this.l.push({ d: now - ts, at: now }); while (this.l.length > 160 || (this.l.length > 8 && now - this.l[0].at > 6000)) this.l.shift();
    if (this.n++ % 4 && this.l.length > 8) return;
    const s = this.l.map((x) => x.d).sort((a, b) => a - b), late = s[Math.min(s.length - 1, Math.floor(s.length * 0.96))] - s[0];
    this.want = s[0] + Math.min(450, late + gap * 1.15 + 10);
  }
  /** 지금 틀 상대의 시각 */
  play(now: number): number {
    const dt = Math.min(100, now - this.last); this.last = now;
    if (this.shift === null || Math.abs(this.want - this.shift) > 900) this.shift = this.want;
    else this.shift += Math.max(-dt * 0.06, Math.min(dt * 0.22, this.want - this.shift));
    return now - this.shift;
  }
}
interface HeroAt { ts: number; x: number; z: number; vx: number; vz: number; dir: number; v: number[] }
interface MobAt { ts: number; x: number; z: number; dir: number; st: number; t: number; led: boolean; b: number[] | null }
/** 동료 하나 */
export interface Peer {
  id: string; info: Info | null; ally: Ally; ghost: World | null; at: number; clock: Clock; heard: number; path: 'direct' | 'relay' | null; away: boolean; done: boolean;
  hero: HeroAt[]; pet: number[] | null; ex: number; ez: number; loose: boolean; queue: Item[];
  /** 보낼 것 */ out: { n: number; sent: number; it: Item }[]; next: number; ack: number; got: number; /** 내 만남 번호 · 상대의 만남 번호 */ mine: number; theirs: number; sentAt: number; mobAt: number; full: boolean; seen: Map<number, { sig: string; at: number }>;
}
export class Coop {
  peers = new Map<string, Peer>(); term: number; host: string; /** 방장에게 층의 상태를 다 받았다 */ synced: boolean;
  private bufs = new Map<number, MobAt[]>(); private net = new Map<number, number>(); private sent: { n: number; l: [number, number][] }[] = []; private mobTs = 0; private prevTs = 0; private told = new Set<number>(); private hidden = false; private born: number; private placed: boolean; private lastT = 0; private slept = 0;
  /** 방장이 바뀌었다 · 사람이 드나들었다 (화면 알림) */ onNews: (k: 'host' | 'in' | 'out', p: Peer | null) => void = () => undefined;

  readonly w: World; readonly me: string; readonly key: string; private info: Info; private order: number; private wire: Wire; private now: () => number;
  constructor(o: { w: World; me: string; key: string; info: Info; /** 들어온 차례 (작을수록 먼저) */ order: number; wire: Wire; now: () => number }) {
    this.w = o.w; this.me = o.me; this.key = o.key; this.info = o.info; this.order = o.order; this.wire = o.wire; this.now = o.now;
    this.synced = this.placed = !o.w.guest; this.term = o.w.guest ? 0 : 1; this.host = o.w.guest ? '' : o.me; this.born = this.lastT = o.now();
  }
  get hosting(): boolean { return this.host === this.me; }
  /** 소식이 온 사람까지 센 수 (나 포함) */
  get count(): number { let n = 1; for (const e of this.peers.values()) if (e.hero.length) n++; return n; }
  get list(): Peer[] { return [...this.peers.values()]; }

  // ── 받기 ──
  recv(from: string, p: Packet): void {
    if (from === this.me || p.f !== this.key || !Array.isArray(p.h) || !Array.isArray(p.r)) return;
    const now = this.now(); let e = this.peers.get(from);
    if (!e) { if (this.peers.size >= MAX - 1) return; e = this.join(from, now); }
    const ep = num(p.e, 0, 1e9);
    if (e.theirs && ep !== e.theirs) { // 저쪽이 나를 잊었다가 다시 만났다 (화면을 오래 껐다 켬): 처음 만난 것처럼
      if (e.hero.length && p.s < e.hero[e.hero.length - 1].ts) return; // 옛 만남의 늦은 메시지
      e.got = 0; e.queue = []; e.hero = []; e.clock = new Clock(); e.full = this.hosting; this.put(e, 'i', this.info); if (from === this.host && !this.hosting) { this.mobTs = this.prevTs = 0; this.put(e, 'f', [...this.w.dead()]); }
    }
    e.theirs = ep; e.heard = now; e.at = num(p.o, 0, 1e15); e.away = !!p.z; e.ally.away = e.away;
    const host = from === this.host || (p.q > this.term && p.w === from), gap = (this.wire.path(from) === 'relay' ? EVERY.relay : EVERY.direct) * (host && this.wire.path(from) !== 'relay' ? 2 : 1);
    e.clock.add(p.s, now, gap); if ((p.w === from || this.peers.has(p.w)) && p.q <= this.term + 1000) this.adopt(num(p.q, 0, 1e9), p.w); // 모르는 사람을 방장이라 하거나 차례를 터무니없이 올린 것은 믿지 않는다
   
    // 답을 받은 것은 버린다
    while (e.out.length && e.out[0].n <= p.a) e.out.shift(); if (from === this.host) this.sent = this.sent.filter((x) => x.n > p.a);
    if (p.b > e.got + 1) e.got = p.b - 1;
    p.r.slice(0, 400).forEach((it, i) => { if (p.n + i !== e.got + 1) return; e.got++; if (Array.isArray(it) && typeof it[0] === 'number') this.item(e, it); });
    const first = !e.hero.length, h = p.h.map((v) => num(v, -1e6, 1e6)); if (!e.hero.length || p.s > e.hero[e.hero.length - 1].ts) { e.hero.push({ ts: p.s, x: h[0] / 100, z: h[1] / 100, vx: h[2] / 50, vz: h[3] / 50, dir: h[4] / 100, v: h }); if (e.hero.length > 60) e.hero.shift(); }
    if (first && this.hosting) this.w.setMul(hpOf(this.count));
    e.pet = Array.isArray(p.p) ? p.p : null;
    if (p.m && from === this.host && !this.hosting && this.synced) this.mobs(p);
  }
  private join(id: string, now: number): Peer {
    const e: Peer = { id, info: null, ally: { id, x: this.w.hero.x, z: this.w.hero.z, hp: 1, dead: false, away: true }, ghost: null, at: 1e15, clock: new Clock(), heard: now, path: null, away: false, done: false, hero: [], pet: null, ex: 0, ez: 0, loose: false, queue: [], out: [], next: 1, ack: 0, got: 0, mine: 1 + Math.floor(Math.random() * 1e9), theirs: 0, sentAt: -1e9, mobAt: -1e9, full: this.hosting, seen: new Map() };
    this.peers.set(id, e); this.w.allies.push(e.ally); this.put(e, 'i', this.info); return e;
  }
  /** 방에 있는 사람을 미리 만난다 (첫 소식을 기다리지 않게) */
  meet(id: string): void { if (id !== this.me && !this.peers.has(id) && this.peers.size < MAX - 1) this.join(id, this.now()); }
  /** 나간 사람 */
  drop(id: string): void {
    const e = this.peers.get(id); if (!e) return; this.peers.delete(id); this.w.allies = this.w.allies.filter((a) => a !== e.ally); this.w.helps.delete(id); if (e.info) this.onNews('out', e);
    if (this.hosting) this.w.setMul(hpOf(this.count)); else if (id === this.host) this.elect(this.now(), true);
  }
  /** 차례가 더 큰 방장을 따른다 */
  private adopt(q: number, id: string): void {
    if (!id || q < this.term || (q === this.term && (id >= this.host && this.host))) return; if (id === this.me) return;
    const was = this.hosting; this.term = q; this.host = id; if (was) this.w.demote();
    this.bufs.clear(); this.net.clear(); this.sent = []; this.mobTs = this.prevTs = 0; for (const m of this.w.mobs) { m.bx = m.x; m.bz = m.z; }
    const e = this.peers.get(id)!; this.put(e, 'f', this.synced ? [...this.w.dead()] : []);
  }
  private item(e: Peer, it: Item): void {
    const k = it[1];
    if (k === 'h') { if (this.hosting) this.w.take(readHits(it[2])); return; }
    if (k === 'u') { this.w.useThing(Math.round(num(it[2], 0, 2000)), true); return; }
    if (k === 'i') { const i = readInfo(it[2]); if (i) { const first = !e.info; e.info = i; e.ghost = ghost(this.w, i); if (first) { for (const o of this.w.things) if (o.kind === 'seal' ? o.used : o.curse && o.wave === 9) this.put(e, 'u', o.kind === 'seal' ? o.i : 1000 + o.i); this.onNews('in', e); } } return; }
    if (k === 'f') { if (this.hosting) { for (const id of ids(it[2])) this.w.fell(id, 'kill'); e.full = true; } return; }
    if (k === 'F') { if (!this.hosting && e.id === this.host) this.whole(ids(it[2]), ids(it[3]), ids(it[4])); return; }
    if (e.queue.length < 1500 && (k === 'c' ? goodCue(it[2]) : k === 'v' ? goodEv(it[2]) : k === 's' ? fit(it[2], SHOT) : k === 'z' && fit(it[2], ZONE))) e.queue.push(it);
  }
  /** 방장이 알려 준 층의 상태 전부: 쓰러진 것 · 불려 나온 것 · 움직이고 있는 것 */
  private whole(dead: number[], called: number[], moving: number[]): void {
    const w = this.w, D = new Set(dead), M = new Set(moving), C = new Set(called);
    for (const id of dead) { this.told.add(id); w.fell(id, 'kill', !this.synced); }
    for (const m of [...w.mobs]) { if (m.summoned) { if (!C.has(m.id)) w.fell(m.id, 'gone'); } else if (!D.has(m.id) && !M.has(m.id) && m.st !== 'idle') { const o = w.floor.mobs[m.id]; m.st = 'idle'; m.x = m.bx = o.x; m.z = m.bz = o.z; m.hp = m.max; } }
    // 목표가 이미 쓰러진 층에 막 들어왔다: 끝나지 않는 층에 남지 않게 바로 끝낸다
    const goal = goalOf(w.floor); if (!this.synced && D.has(goal)) w.late();
    this.synced = true;
  }
  /** 방장이 보낸 몬스터들 */
  private mobs(p: Packet): void {
    if (p.s <= this.mobTs) return; this.prevTs = this.mobTs; this.mobTs = p.s; const w = this.w;
    if (p.u && Math.abs(p.u - w.mul) > 1e-3) w.setMul(num(p.u, 1, 9));
    for (const a of p.m!.slice(0, 400)) {
      if (!Array.isArray(a) || a.length < 8) continue; const [id, x, z, dir, hp, st, t, fl] = a.map((v) => num(v, -1e6, 1e9)); if (this.told.has(id)) continue;
      let m = w.mobs.find((o) => o.id === id);
      if (!m) { // 불려 나온 것이거나, 내 화면에서는 쓰러졌는데 방장에게는 살아 있는 것
        if (w.dead().has(id) && (this.sent.some((s) => s.l.some((q) => q[0] === id)) || w.time - (w.downAt.get(id) ?? -9) < 0.6)) continue;
        const o = w.floor.mobs[id]; if (o) m = w.mob(id, o.role, o.trait, x / 50, z / 50, o.room, false); else if (id >= 100_000 && a.length >= 11 && w.mobs.length < 700 && w.mobs.filter((q) => q.summoned && !q.dead).length < CROWD) { m = w.mob(id, ROLE[a[8]] ?? 'rush', 0, x / 50, z / 50, -1, true); m.max *= num(a[9], 1, 1e6) / 100; m.scale = num(a[10], 1, 1000) / 100; } else continue;
        w.mobs.push(m);
      }
      this.net.set(id, hp / 2000);
      const s: MobAt = { ts: p.s, x: x / 50, z: z / 50, dir: dir / 20, st, t: t / 50, led: !!(fl & 1), b: m.role === 'boss' ? a.slice(8) : null }, l = this.bufs.get(id) ?? [], last = l[l.length - 1];
      if (!last) { l.push({ ...s, x: m.bx ?? m.x, z: m.bz ?? m.z, ts: p.s - 60, st: ST.indexOf(m.st) }); this.bufs.set(id, l); }
      // 앞 묶음에 없었다 = 그때까지는 그대로 있었다
      else if (last.ts < this.prevTs) l.push({ ...last, ts: this.prevTs, t: last.t - (this.prevTs - last.ts) / 1000 });
      l.push(s); while (l.length > 24) l.shift();
    }
    // 체력 = 방장이 아는 체력 − 방장이 아직 모르는 내 피해
    const mine = new Map<number, number>(); for (const s of this.sent) for (const [id, d] of s.l) mine.set(id, (mine.get(id) ?? 0) + d); for (const h of w.hits.values()) mine.set(h.id, (mine.get(h.id) ?? 0) + h.d);
    for (const m of w.mobs) { const n = this.net.get(m.id); if (n !== undefined) m.hp = Math.max(1e-3, Math.min(m.max, n * m.max - (mine.get(m.id) ?? 0))); }
  }

  // ── 매 순간: 판을 한 걸음 돌리기 전에 ──
  before(): void {
    const now = this.now(), dt = Math.min(0.1, (now - this.lastT) / 1000); this.lastT = now;
    for (const e of this.list) { const T = e.clock.play(now); this.moveMate(e, T, dt); this.release(e, T); if (e.id === this.host && !this.hosting) this.moveMobs(T); }
    this.elect(now);
  }
  private moveMate(e: Peer, T: number, dt: number): void {
    const l = e.hero; if (!l.length) return; while (l.length > 2 && l[1].ts <= T) l.shift();
    const a = l[0], b = l[1]; let x: number, z: number, dir: number, vx: number, vz: number, loose = false;
    if (T <= a.ts || !b) { const q = Math.min(160, Math.max(0, T - a.ts)) / 1000; loose = T > a.ts + 1; [x, z, dir, vx, vz] = [a.x + a.vx * q, a.z + a.vz * q, a.dir, a.vx, a.vz]; if (T - a.ts > 260) vx = vz = 0; if (!this.w.open(x, z)) { x = a.x; z = a.z; } }
    else if (T >= b.ts) { const q = Math.min(160, T - b.ts) / 1000; loose = true; [x, z, dir, vx, vz] = [b.x + b.vx * q, b.z + b.vz * q, b.dir, b.vx, b.vz]; if (T - b.ts > 260) vx = vz = 0; if (!this.w.open(x, z)) { x = b.x; z = b.z; } }
    else { // 두 자리와 두 빠르기를 잇는 부드러운 곡선 (순간이동은 잇지 않는다)
      const d = (b.ts - a.ts) / 1000, u = (T - a.ts) / (b.ts - a.ts), far = hyp(b.x - a.x, b.z - a.z);
      if (far / d > 34) [x, z] = [a.x, a.z]; else { const u2 = u * u, u3 = u2 * u, h0 = 2 * u3 - 3 * u2 + 1, h1 = u3 - 2 * u2 + u, h2 = 3 * u2 - 2 * u3, h3 = u3 - u2, k = far > 0.02 && !((a.v[6] | b.v[6]) & 4) ? d : 0; x = h0 * a.x + h1 * k * a.vx + h2 * b.x + h3 * k * b.vx; z = h0 * a.z + h1 * k * a.vz + h2 * b.z + h3 * k * b.vz; if (!k) { x = a.x + (b.x - a.x) * u; z = a.z + (b.z - a.z) * u; } }
      dir = turn(a.dir, b.dir, u); vx = a.vx + (b.vx - a.vx) * u; vz = a.vz + (b.vz - a.vz) * u;
    }
    const s = b && T >= b.ts ? b : a, v = s.v, f = v[6], ago = Math.max(0, T - s.ts) / 1000, al = e.ally;
    // 소식이 끊겨 어림잡던 자리에서 진짜 자리로: 건너뛰지 않고 미끄러져 간다
    if (e.loose && !loose) { e.ex += al.x - (x + e.ex); e.ez += al.z - (z + e.ez); if (hyp(e.ex, e.ez) > 3) e.ex = e.ez = 0; } e.loose = loose;
    const k = Math.exp(-dt / 0.09); e.ex *= k; e.ez *= k; x += e.ex; z += e.ez;
    al.x = x; al.z = z; al.hp = num(v[5], 0, 1000) / 1000; al.dead = !!(f & 2); e.done = !!(f & 128);
    const g = e.ghost; if (!g) return; const h = g.hero, was = h.walk; if (hyp(x - h.x, z - h.z) < 3) h.walk = was + hyp(x - h.x, z - h.z);
    h.x = x; h.z = z; h.dir = dir; h.vx = vx; h.vz = vz; h.moving = !!(f & 1) && hyp(vx, vz) > 0.4; h.dead = al.dead; h.hp = al.hp * g.stats.hp;
    h.atkT = Math.max(0, num(v[7], 0, 5000) / 1000 - ago); h.atkLen = num(v[8], 50, 5000) / 1000; h.combo = R(num(v[9], 0, 3)); h.cast = Math.max(0, num(v[10], 0, 5000) / 1000 - ago); h.castI = R(num(v[11], 0, 4)); h.shield = v[12]; h.hurtT = Math.max(0, v[13] / 1000 - ago);
    h.dash = f & 4 ? h.dash ?? { t: 0.2, vx: Math.sin(dir), vz: Math.cos(dir), hit: new Set(), sk: g.skills[h.castI] ?? g.skills[1], n: 1, soft: !!(f & 8), land: f & 64 ? g.skills[h.castI] : undefined, len: 0.42 } : null; if (h.dash) { h.dash.t = Math.max(0.01, num(v[14], 0, 3000) / 1000 - ago); h.dash.vx = v[2]; h.dash.vz = v[3]; if (hyp(v[2], v[3]) < 1) { h.dash.vx = Math.sin(dir); h.dash.vz = Math.cos(dir); } }
    h.buff = f & 16 ? h.buff ?? { t: 1, k: g.skills[h.castI] ?? g.skills[1] } : null; h.rage = f & 32 ? 1 : 0;
    this.stepGhost(g, dt, e.pet);
    if (!this.placed && this.synced && e.id === this.host) this.place(x, z);
  }
  /** 막 들어온 사람은 방장 곁에 선다 */
  private place(x: number, z: number): void { this.placed = true; const h = this.w.hero; for (let q = 0; q < 24; q++) { const a = q * 2.4, d = 1.2 + q * 0.08, px = x + Math.sin(a) * d, pz = z + Math.cos(a) * d; if (this.w.open(px - 0.35, pz - 0.35) && this.w.open(px + 0.35, pz + 0.35) && this.w.open(px + 0.35, pz - 0.35) && this.w.open(px - 0.35, pz + 0.35)) { h.x = px; h.z = pz; return; } } h.x = x; h.z = z; }
  /** 들어가서 싸울 준비가 됐다 */
  get ready(): boolean { return this.synced && this.placed; }
  private stepGhost(g: World, dt: number, pet: number[] | null): void {
    for (const s of g.shots) { s.x += s.vx * dt; s.z += s.vz * dt; s.life -= dt; if (!this.w.open(s.x, s.z) && !s.wave) { const c = this.w.floor.cells[(s.z | 0) * this.w.floor.w + (s.x | 0)]; if (c !== 3) s.life = 0; } if (!s.wave && !s.pierce) for (const m of this.w.mobs) if (hyp(m.x - s.x, m.z - s.z) < s.r + m.r) { s.life = 0; break; } }
    g.shots = g.shots.filter((s) => s.life > 0);
    for (const o of g.zones) { o.t -= dt; o.next -= dt; if (o.follow) { o.x = g.hero.x; o.z = g.hero.z; } if (o.vx || o.vz) { const x = o.x + o.vx! * dt, z = o.z + o.vz! * dt; if (this.w.open(x, z)) { o.x = x; o.z = z; } } if (o.kind === 'meteor' && o.next <= 0) o.t = 0; if (o.up !== undefined && o.next <= 0) o.up += dt; }
    g.zones = g.zones.filter((o) => o.t > 0);
    if (g.pal) { const q = g.pal; walkPal(q, g.hero, null, dt, (dx, dz) => { q.x += dx; q.z += dz; }); } // 동료의 펫은 주고받지 않고 곁을 걷게만 한다
    const p = g.pets[0]; if (!pet) { if (p) g.pets = []; return; } const [x, z, d, hit, walk] = pet.map((v) => num(v, -1e6, 1e6) / 100);
    if (!p) g.pets = [{ elem: g.elem, x, z, dir: d, t: 9, max: 9.3, next: 1, every: 1, k: g.skills[1], hit, walk }]; else { const k = 1 - Math.exp(-dt / 0.06); if (hyp(p.x - x, p.z - z) > 4) { p.x = x; p.z = z; } p.x += (x - p.x) * k; p.z += (z - p.z) * k; p.dir = turn(p.dir, d, k); p.hit = hit; p.walk = walk; p.t = 9; }
  }
  /** 때가 된 일을 꺼낸다. 너무 옛 일(화면을 껐다 켠 뒤)은 죽음만 남기고 버린다 */
  private release(e: Peer, T: number): void {
    const w = this.w; let n = 0; while (n < e.queue.length && e.queue[n][0] <= T) n++; if (!n) return;
    for (const it of e.queue.splice(0, n)) {
      const old = T - it[0] > 1400, k = it[1], v = it[2] as never;
      if (k === 'c') { const c = v as Cue, boss = e.id === this.host; if (!boss || this.hosting) continue; if (c.t === 'dead') { this.told.add(c.id); this.bufs.delete(c.id); this.net.delete(c.id); w.fell(c.id, c.how); } else if (old) continue; else if (c.t === 'hurt') { if (c.to === this.me) w.struck(c.m, num(c.dmg, 0, this.cap())); } else if (c.t === 'shot') w.cue({ t: 'shot', s: { ...c.s, dmg: num(c.s.dmg, 0, this.cap()), mine: false, hit: null } }); else if (c.t === 'tell') w.cue({ t: 'tell', tell: { ...c.tell, dmg: num(c.tell.dmg, 0, this.cap()), hurtMobs: false } }); else if (c.t === 'bomb') w.cue({ ...c, dmg: num(c.dmg, 0, this.cap()) }); else w.cue(c); continue; }
      const g = e.ghost; if (old || !g || w.done) continue;
      if (k === 'v') this.fxs.push({ e: v as Ev, g }); else if (k === 's') { if (g.shots.length < MESS) g.shots.push({ ...(v as Shot), hit: null, mine: true }); } else if (k === 'z' && g.zones.length < MESS) { const z = { ...(v as Zone) }; g.zones.push(z); }
    }
  }
  /** 남이 보낸 피해는 이 층의 가장 센 공격까지만 믿는다 */
  private cap(): number { return (this.most ||= Math.max(1, ...this.w.mobs.map((m) => m.atk)) * 3); }
  private most = 0;
  /** 동료가 한 일의 연출: 화면이 꺼내 간다 */
  fxs: { e: Ev; g: World }[] = [];
  private moveMobs(T: number): void {
    const w = this.w;
    for (const m of w.mobs) {
      const l = this.bufs.get(m.id); if (!l) continue; while (l.length > 2 && l[1].ts <= T) l.shift();
      const a = l[0], b = l[1] as MobAt | undefined; let x = a.x, z = a.z, dir = a.dir, s = a, loose = false;
      if (b && T < b.ts && T > a.ts) { const u = (T - a.ts) / (b.ts - a.ts); if (hyp(b.x - a.x, b.z - a.z) < 2.6) { x = a.x + (b.x - a.x) * u; z = a.z + (b.z - a.z) * u; } dir = turn(a.dir, b.dir, u); }
      else if (b && T >= b.ts) { s = b; x = b.x; z = b.z; dir = b.dir; if (b.ts === this.mobTs && b.st === 1 && T > b.ts + 1) { loose = true; const d = (b.ts - a.ts) / 1000, q = Math.min(0.18, (T - b.ts) / 1000); if (d > 0.01 && d < 0.3 && hyp(b.x - a.x, b.z - a.z) < 1.5) { const nx = x + ((b.x - a.x) / d) * q, nz = z + ((b.z - a.z) / d) * q; if (w.open(nx, nz)) { x = nx; z = nz; } } } }
      const wasLoose = this.looseIds.has(m.id); if (wasLoose && !loose && m.bx !== undefined) { const ex = m.bx - x, ez = m.bz! - z; if (hyp(ex, ez) < 1.6) { m.ox = (m.ox ?? 0) + ex; m.oz = (m.oz ?? 0) + ez; } } if (loose) this.looseIds.add(m.id); else this.looseIds.delete(m.id);
      m.bx = x; m.bz = z; m.dir = dir; const st = ST[s.st] ?? 'move', ago = Math.max(0, T - s.ts) / 1000; const slept = m.st === 'idle' && st !== 'idle'; m.st = st; m.t = Math.max(0, s.t - ago); m.led = s.led ? w.time + 0.3 : 0;
      if (slept) w.events.push({ t: 'aggro' });
      if (m.role === 'goblin' && slept) w.events.push({ t: 'goblin', how: 'seen' });
      if (s.b && s.b.length >= 4) { const [ph, weak, mv, len] = s.b; w.weak = Math.max(0, weak / 50 - ago); m.mv = MV[mv] ?? null; m.mvLen = len / 50; if (st !== 'idle' && !w.bossSeen) { w.bossSeen = true; w.events.push({ t: 'boss' }); } if (ph && !w.phase) { w.phase = 1; w.tells = []; w.events.push({ t: 'phase' }, { t: 'shake', v: 0.4 }); } w.boss = m; }
    }
  }
  private looseIds = new Set<number>();

  // ── 방장 정하기 ──
  private elect(now: number, gone = false): void {
    for (const e of this.list) if (now - e.heard > LOST) { this.drop(e.id); return; }
    if (this.hosting || this.hidden || this.w.done) return; const h = this.peers.get(this.host);
    if (!this.host) { if (now - this.born > 5000 && !this.list.some((e) => now - e.heard < 1500)) this.claim(); return; }
    const quiet = h ? now - h.heard : 1e9, lim = SILENT[this.wire.path(this.host) === 'direct' ? 'direct' : 'relay']; if (!gone && h && !h.away && quiet < lim) return;
    // 먼저 들어온 차례대로. 앞사람이 응답하지 않으면 조금 뒤 다음 사람
    const l = this.list.filter((e) => e.id !== this.host && !e.away && !e.done && now - e.heard < 1200).filter((e) => e.at < this.order || (e.at === this.order && e.id < this.me));
    if (l.length && quiet < lim + 700 * l.length && !(gone || h?.away)) return; if (l.length && (gone || h?.away)) { this.slept ||= now; if (now - this.slept < 500 * l.length) return; }
    this.claim();
  }
  private claim(): void {
    this.term++; this.host = this.me; this.slept = 0; this.synced = this.placed = true; this.w.promote(); this.w.setMul(hpOf(this.count)); this.sent = []; this.bufs.clear();
    for (const e of this.list) { e.full = true; e.seen.clear(); e.sentAt = -1e9; } this.onNews('host', null);
  }

  // ── 보내기 ──
  private put(e: Peer, kind: string, ...v: unknown[]): number {
    const n = e.next++; e.out.push({ n, sent: -1, it: [R(this.now()), kind, ...v] as Item });
    // 오래 답이 없으면(화면을 끈 사람) 처음 것부터 버린다. 돌아오면 전부 다시 받는다
    if (e.out.length > 700) { e.out.splice(0, 200); e.full = this.hosting; } return n;
  }
  /** 판을 돌린 뒤: 생긴 일을 모으고, 때가 됐으면 보낸다 */
  after(): void {
    const w = this.w, now = this.now(), l = this.list;
    if (l.length) {
      for (const c of w.cues) for (const e of l) if (c.t === 'dead' || (!e.away && (c.t !== 'hurt' || c.to === e.id))) this.put(e, 'c', c);
      const seen = l.filter((e) => !e.away && e.info); let n = 0;
      if (seen.length) {
        for (const v of w.events) if ((v.t === 'swing' || v.t === 'skill' || v.t === 'cut' || v.t === 'zap' || v.t === 'pet' || v.t === 'potion' || v.t === 'rise' || (v.t === 'boom' && v.elem === w.elem)) && n++ < 14) for (const e of seen) this.put(e, 'v', small(v));
        for (const s of w.shots) if (s.mine && !this.marked.has(s)) { this.marked.add(s); for (const e of seen) this.put(e, 's', { x: r2(s.x), z: r2(s.z), vx: r2(s.vx), vz: r2(s.vz), r: r2(s.r), life: r2(s.life), basic: s.basic, pierce: s.pierce, arrow: s.arrow, wave: s.wave }); }
        for (const z of w.zones) if (!this.marked.has(z)) { this.marked.add(z); for (const e of seen) this.put(e, 'z', { x: r2(z.x), z: r2(z.z), r: r2(z.r), t: r2(z.t), next: r2(z.next), every: 9, dmg: 0, pull: z.pull, follow: z.follow, kind: z.kind, small: z.small, vx: z.vx, vz: z.vz, up: z.up }); }
      }
    }
    // 내가 쓴 장치 (봉인석 · 저주받은 상자)를 모두에게 알린다
    if (w.uses.length) { for (const i of w.uses) for (const e of this.list) this.put(e, 'u', i); w.uses.length = 0; }
    w.cues.length = 0; this.flush(now);
  }
  private marked = new WeakSet<object>();
  /** 화면이 서 있는 동안(결과 창 · 숨긴 탭)에도 부른다 */
  flush(now = this.now(), force = false): void {
    for (const e of this.list) {
      const path = this.wire.path(e.id); if (!path) continue; if (path !== e.path) { e.path = path; e.seen.clear(); for (const o of e.out) o.sent = -1; }
      const relays = this.list.filter((x) => x.path === 'relay').length, every = path === 'direct' ? EVERY.direct : Math.max(EVERY.relay, 75 * relays);
      if (!force && now - e.sentAt < every - 4) continue; e.sentAt = now; this.wire.send(e.id, this.packet(e, now, path));
    }
  }
  private packet(e: Peer, now: number, path: 'direct' | 'relay'): Packet {
    const w = this.w, h = w.hero, D = h.dash;
    if (this.hosting && e.full) { e.full = false; e.seen.clear(); e.mobAt = -1e9; this.put(e, 'F', [...w.dead()], w.mobs.filter((m) => m.summoned && !m.dead).map((m) => m.id), w.mobs.filter((m) => touched(m)).map((m) => m.id)); }
    if (e.id === this.host && w.hits.size && this.synced) { const l = [...w.hits.values()]; w.hits.clear(); const n = this.put(e, 'h', l.map(packHit)); this.sent.push({ n, l: l.map((x) => [x.id, x.d]) }); if (this.sent.length > 200) this.sent.shift(); }
    // 번호 붙은 것: 새 것만. 답이 늦으면 처음 것부터 다시
    const again = e.out.length && e.out[0].sent > 0 && now - e.out[0].sent > (path === 'direct' ? 900 : 450), l = (again ? e.out : e.out.filter((o) => o.sent < 0)).slice(0, 160); for (const o of l) o.sent = now;
    const p: Packet = { t: 'c', f: this.key, e: e.mine, s: R(now), q: this.term, w: this.host, o: this.order, a: e.got, b: e.out[0]?.n ?? e.next, n: l[0]?.n ?? e.next, r: l.map((o) => o.it), h: [R(h.x * 100), R(h.z * 100), R((D ? D.vx : h.vx) * 50), R((D ? D.vz : h.vz) * 50), R(h.dir * 100), R((h.hp / w.stats.hp) * 1000), (h.moving ? 1 : 0) | (h.dead ? 2 : 0) | (D ? 4 : 0) | (D?.soft ? 8 : 0) | (h.buff ? 16 : 0) | (h.rage > 0 ? 32 : 0) | (D?.land ? 64 : 0) | (w.done ? 128 : 0), R(h.atkT * 1000), R(h.atkLen * 1000), h.combo, R(Math.max(0, h.cast) * 1000), h.castI, h.shield > 0 ? 1 : 0, R(h.hurtT * 1000), D ? R(D.t * 1000) : 0] };
    if (this.hidden) p.z = 1; const t = w.pets[0]; if (t) p.p = [t.x, t.z, t.dir, t.hit, t.walk].map((v) => R(v * 100));
    if (this.hosting && now - e.mobAt >= (path === 'direct' ? EVERY.direct * 2 : EVERY.relay) - 6) { e.mobAt = now; p.m = this.packMobs(e, now, path); p.u = w.mul; }
    return p;
  }
  /** 앞에 보낸 것과 달라진 몬스터만 (가끔은 그대로여도 다시) */
  private packMobs(e: Peer, now: number, path: 'direct' | 'relay'): number[][] {
    const out: number[][] = [], w = this.w;
    for (const m of w.mobs) {
      if (m.dead || !touched(m)) continue; const boss = m.role === 'boss', a = [m.id, R(m.x * 50), R(m.z * 50), R(Math.atan2(Math.sin(m.dir), Math.cos(m.dir)) * 20), Math.max(1, Math.ceil((m.hp / m.max) * 2000)), ST.indexOf(m.st), R(Math.max(0, m.t) * 50), m.led && m.led > w.time ? 1 : 0], sig = `${a[1]},${a[2]},${a[3]},${a[4]},${a[5]},${a[7]}` + (boss ? `,${w.phase},${w.weak > 0},${m.mv}` : ''), was = e.seen.get(m.id);
      if (was && was.sig === sig && now - was.at < (path === 'direct' ? 1500 : 450)) continue; e.seen.set(m.id, { sig, at: now });
      if (boss) a.push(w.phase, R(w.weak * 50), MV.indexOf(m.mv as BossMove), R((m.mvLen ?? 0) * 50)); else if (m.summoned) a.push(ROLE.indexOf(m.role), R((m.max / w.mob(m.id, m.role, 0, m.x, m.z, -1, true).max) * 100), R(m.scale * 100)); out.push(a);
    }
    return out;
  }
  /** 화면을 껐다 · 켰다. 끄는 순간 바로 알려 다음 사람이 곧장 이어받게 한다 */
  away(on: boolean): void { if (this.hidden === on) return; this.hidden = on; this.flush(this.now(), true); }
}
const r2 = (v: number): number => R(v * 100) / 100, touched = (m: Mob): boolean => m.st !== 'idle' || m.hp < m.max || m.summoned;
const small = (e: Ev): Ev => { const o = { ...e } as Record<string, unknown>; for (const k of Object.keys(o)) if (typeof o[k] === 'number') o[k] = r2(o[k] as number); return o as unknown as Ev; };
const packHit = (h: Hit): number[] => [h.id, Math.ceil(h.d * 10) / 10, r2(h.kx), r2(h.kz), r2(h.stun), r2(h.slow), r2(h.soft), r2(h.px), r2(h.pz), (h.dead ? 1 : 0) | (h.cut ? 2 : 0)];
function readHits(v: unknown): Hit[] {
  if (!Array.isArray(v)) return [];
  return v.slice(0, 200).filter((a): a is number[] => Array.isArray(a) && a.length === 10).map((a) => ({ id: num(a[0], 0, 1e9), d: num(a[1], 0, 1e12), kx: num(a[2], -60, 60), kz: num(a[3], -60, 60), stun: num(a[4], 0, 8), slow: num(a[5], 0, 20), soft: num(a[6], 0, 20), px: num(a[7], -3, 3), pz: num(a[8], -3, 3), dead: !!(num(a[9], 0, 3) & 1), cut: !!(num(a[9], 0, 3) & 2) }));
}
// 남이 보낸 것은 모양을 보고 받는다
/** 숫자마다 말이 되는 범위. 넘으면 끝값으로 (큰 값 하나로 화면이 멎지 않게) */
const LIM: Record<string, [number, number]> = { x: [-9, 600], z: [-9, 600], tx: [-9, 600], tz: [-9, 600], r: [0, 20], w: [0, 20], vx: [-60, 60], vz: [-60, 60], dir: [-7, 7], n: [0, 3], i: [0, 4], v: [0, 1], life: [0, 6], t: [0, 30], next: [0, 30], every: [0.05, 30], max: [0.05, 30], up: [0, 30], pierce: [0, 99], boom: [0, 6], stun: [0, 8], dmg: [0, 1e12], m: [0, 1e9], id: [0, 1e9], from: [-1, 1e9] };
/** 있어야 할 숫자가 다 있나 보고, 나머지는 범위 안으로 맞추거나 (모르는 것은) 지운다 */
function fit(v: unknown, keys: string[]): boolean {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return false; const o = v as Record<string, unknown>; if (!keys.every((k) => Number.isFinite(o[k]))) return false;
  for (const k of Object.keys(o)) { const q = o[k]; if (typeof q === 'boolean') continue; if (typeof q === 'number' && Number.isFinite(q) && LIM[k]) o[k] = k === 'dir' ? Math.atan2(Math.sin(q), Math.cos(q)) : num(q, ...LIM[k]); else if (typeof q !== 'string' || q.length > 60 || (LIM[k] && k !== 't')) delete o[k]; }
  return true;
}
const SHOT = ['x', 'z', 'vx', 'vz', 'r', 'life'], ZONE = ['x', 'z', 'r', 't', 'next'], TELL = ['x', 'z', 'r', 'dir', 'w', 't', 'max', 'dmg', 'from'];
const EV: Record<string, string[]> = { swing: ['x', 'z', 'dir', 'r', 'n'], skill: ['i', 'x', 'z', 'dir', 'r'], cut: ['x', 'z', 'dir'], zap: ['x', 'z', 'tx', 'tz'], pet: ['x', 'z'], potion: [], rise: [], boom: ['x', 'z', 'r'], shoot: ['x', 'z'], drain: ['x', 'z'], warp: ['x', 'z', 'tx', 'tz'], claw: ['x', 'z', 'dir', 'r'], shake: ['v'] };
/** 원소가 적혀 있으면 아는 원소여야 한다 */
const elemOk = (o: { e?: unknown }): boolean => o.e === undefined || Object.hasOwn(KNIGHTS, String(o.e));
function goodEv(v: unknown): boolean { const t = (v as { t?: unknown } | null)?.t; return typeof t === 'string' && Object.hasOwn(EV, t) && fit(v, EV[t]) && (t !== 'skill' || [1, 2, 3, 4].includes((v as { i: number }).i)) && ((t !== 'boom' && t !== 'claw') || 'elem' in (v as object)) && (!('elem' in (v as object)) || Object.hasOwn(KNIGHTS, String((v as { elem: unknown }).elem))); }
function goodCue(v: unknown): boolean {
  const c = v as Cue | null; if (!c || typeof c !== 'object') return false;
  return c.t === 'tell' ? fit(c.tell, TELL) && elemOk(c.tell) && ['circle', 'beam', 'ring', 'cone'].includes(c.tell.shape) : c.t === 'shot' ? fit(c.s, SHOT) && elemOk(c.s) : c.t === 'ev' ? goodEv(c.e) : c.t === 'bomb' ? fit(c, ['x', 'z', 'dmg']) : c.t === 'hurt' ? fit(c, ['m', 'dmg']) : c.t === 'dead' && fit(c, ['id']);
}
/** 남이 보낸 것으로 화면이 넘치지 않게: 살아 있는 불려 나온 몬스터 · 한 사람의 화살과 장판 */
const CROWD = 60, MESS = 80;
const ids = (v: unknown): number[] => (Array.isArray(v) ? v.filter((x): x is number => Number.isInteger(x)).slice(0, 2000) : []);
export function readInfo(v: unknown): Info | null {
  const i = v as Partial<Info> | null; if (!i || typeof i !== 'object' || !i.elem || !Object.hasOwn(KNIGHTS, i.elem)) return null;
  return { name: String(i.name ?? '').slice(0, 16) || '기사', elem: i.elem, sex: i.sex === 'f' ? 'f' : 'm', arm: R(num(i.arm, 0, 99)), lv: R(num(i.lv, 1, 99)), load: Array.isArray(i.load) && i.load.length === 4 && i.load.every((x) => Number.isInteger(x) && x >= 1 && x <= 6) ? [...i.load] : [1, 2, 3, 4], pet: Number.isInteger(i.pet) && PETS[i.pet!] ? i.pet! : -1, petc: i.petc === 1 ? 1 : 0 };
}
/** 동료를 그리기 위한 껍데기: 층과 몬스터는 내 판의 것을 보고, 기사 · 화살 · 장판만 따로 갖는다 */
function ghost(w: World, i: Info): World {
  const skills = [0, ...i.load].map((n) => ({ ...KNIGHTS[i.elem].skills[n], i: n, open: true, dur0: 1, dur: 1, hits: 1, stun: 0, heal: 0 }) as unknown as SkillNow);
  const hero: Hero = { ...w.hero, x: w.hero.x, z: w.hero.z, dead: false, dash: null, buff: null, cuts: null, bar: null, bless: null, cds: [0, 0, 0, 0, 0], hurtT: 0, atkT: 0, cast: 0, shield: 0, rage: 0, haste: 0, walk: 0, combo: 0 };
  const own = { elem: i.elem, sex: i.sex, skills, hero, stats: { ...w.stats, arm: i.arm, hp: 1000 }, shots: [] as Shot[], zones: [] as Zone[], pets: [] as Pet[], pal: (i.pet !== undefined && i.pet >= 0 ? newPal(i.pet, !!i.petc, w.hero) : null) as Pal | null, events: [] as Ev[] };
  return Object.create(w, Object.fromEntries(Object.entries(own).map(([k, value]) => [k, { value, writable: true }]))) as World;
}
