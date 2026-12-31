/**
 * 1:1 방 · 빠른 대전 짝짓기 · 테스트용 봇 상대.
 *
 * 친구 방: 채널 `siege-room:<code>` (presence = 누가 있는지 · 덱 · 준비, broadcast = 판 메시지). 링크 `?room=<code>`.
 *   방장 = 먼저 들어온 사람 (meta.at 이 작은 쪽, 같으면 id) = 0편. 둘 다 준비되면 방장 기기가 siege_pvp_open → 'go' 를 보낸다
 *   { t:'go', m: 판, s: 씨앗, d: [덱0, 덱1], n: [이름0, 이름1], mode } (손님이 락스텝 메시지를 보낼 때까지 1.5초마다 다시).
 *   손님은 siege_pvp_join 으로 동의하고 같은 판을 시작한다. 재대결 = 둘 다 'rm' → 방장이 새 판을 연다.
 *   덱 · 필살기는 서버에도 적힌다: 방장이 siege_pvp_open 에 자기 것과 대기실에서 본 상대 것을 내고, 손님이 siege_pvp_join 에 자기 것을 낸다
 *   (다르면 서버가 받지 않는다). 손님은 join 의 답(서버에 적힌 것)으로 판을 만든다 — 끝 기록은 서버가 그것으로 다시 돌린다.
 *   go 에는 k: [필살기0, 필살기1] (presence meta.skill) 과 ban: 밴 단계를 거치는가 (빠른 대전) 도 실린다.
 *   밴 단계 (빠른 대전, 10초): 저마다 상대 덱에서 1장을 고른다. 손님은 'bp' { m, b: 방장 덱의 칸 } 를 방장에게 (받았다는 'bs' 가 올 때까지 1초마다),
 *   방장은 둘 다 골랐거나 시간이 다 되면 'bs' { m, b: [0편 덱의 금지 칸, 1편 덱의 금지 칸] } (−1 = 없음) 를 보내고 (손님의 첫 락스텝 메시지까지 1초마다) 판을 시작한다.
 * 빠른 대전: presence 채널 `siege-quick` (meta: id · 이름 · 점수 · 들어온 때 · 넓히기 단계 w). 모든 기기가 같은 규칙(pairUp)으로
 *   짝을 정한다 → 짝끼리 방 `q<두 id 앞 6자리>` 로 옮겨 자동 준비. 30초가 지나면 w=1(점수 차 400까지), 50초 w=2(제한 없음).
 * presence track 은 드물게만 (Supabase 한도: 한꺼번에 여러 번 · 몇 초마다 계속이면 채널이 닫힌다) — 덱 · 준비가 바뀔 때만, 2초 간격으로 모아서.
 */
import { HERO_IDS, SIEGE_RULES, SiegeAi, createSim, hashState, isSkill, stepSim, type MatchConfig, type Sim, type SkillId } from '../rules.ts';
import { channelFactory, type Channel, type Member, type NetMsg } from './channel.ts';
import { HASH_EVERY, Lockstep, type HashMsg, type LsMsg } from './lockstep.ts';
import type { PvpLink } from '../ui/battle.ts';

export interface RoomMeta {
  id: string;
  name: string;
  deck: string[];
  ready: boolean;
  /** 방에 처음 들어온 때 (ms) — 방장 정하기 */
  at: number;
  rating: number;
  rules: number;
  /** 고른 성 필살기 (옛 판본 기기는 없음 → 천둥 북) */
  skill?: SkillId;
}

/** 판에 쓸 수 있는 덱 = 아는 영웅 6명, 겹침 없음 (siege-finish 의 isDeck · createSim 의 'bad deck' 과 같은 판정) */
export function isFullDeck(d: unknown): d is string[] {
  return Array.isArray(d) && d.length === 6 && d.every((h) => typeof h === 'string' && HERO_IDS.includes(h)) && new Set(d).size === 6;
}

/**
 * 상대 기기가 presence 로 보낸 값은 그 기기가 마음대로 정한다 → 화면(innerHTML) · 규칙에 쓰기 전에 모양을 맞춘다.
 * 같은 객체를 고쳐 돌려준다 (받은 쪽이 ready 를 바꿔 두는 곳이 있다).
 * 덱이 6명 · 겹침 없음이 아니면 준비 안 됨으로 본다 (그대로 판을 열면 createSim 이 'bad deck' 을 던져 방장 화면이 비었다).
 */
export function cleanMeta(m: RoomMeta): RoomMeta {
  m.name = String(m.name ?? '').slice(0, 20);
  m.deck = (Array.isArray(m.deck) ? m.deck : []).filter((id) => typeof id === 'string' && HERO_IDS.includes(id)).slice(0, 6);
  m.ready = !!m.ready && isFullDeck(m.deck);
  m.at = Number.isFinite(+m.at) ? +m.at : 0;
  m.rating = Number.isFinite(+m.rating) ? Math.trunc(+m.rating) : 1000;
  m.rules = Number.isFinite(+m.rules) ? +m.rules : 0;
  m.skill = isSkill(m.skill) ? m.skill : 'drum';
  return m;
}

export const cleanRoomCode = (s: string | null | undefined) => (s ?? '').toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 16);
export const newRoomCode = () => {
  const a = 'abcdefghjkmnpqrstuvwxyz23456789';
  let s = '';
  for (let i = 0; i < 6; i++) s += a[Math.floor(Math.random() * a.length)];
  return s;
};

type Factory = <M>(name: string, key: string) => Channel<M>;

/** 2초에 한 번까지만 presence 를 올린다 (마지막 값만) */
class TrackPacer<M> {
  private want: M | null = null;
  private last = 0;
  private timer = 0;
  constructor(private ch: Channel<M>) {}
  set(meta: M) {
    this.want = meta;
    const wait = 2000 - (Date.now() - this.last);
    if (wait <= 0) this.flush();
    else if (!this.timer) this.timer = window.setTimeout(() => this.flush(), wait);
  }
  private flush() {
    this.timer = 0;
    if (!this.want) return;
    this.last = Date.now();
    void this.ch.track(this.want).catch(() => undefined);
    this.want = null;
  }
  stop() {
    clearTimeout(this.timer);
  }
}

export class Room {
  readonly code: string;
  readonly ch: Channel<RoomMeta>;
  meta: RoomMeta;
  members: Member<RoomMeta>[] = [];
  private pacer: TrackPacer<RoomMeta>;
  private listeners = new Set<(m: NetMsg) => void>();
  private presenceCbs = new Set<() => void>();
  closed = false;

  constructor(ch: Channel<RoomMeta>, code: string, meta: RoomMeta) {
    this.ch = ch;
    this.code = code;
    this.meta = meta;
    this.pacer = new TrackPacer(ch);
    ch.onPresence((list) => {
      this.members = list;
      this.presenceCbs.forEach((f) => f());
    });
    ch.onMessage((m) => this.listeners.forEach((f) => f(m)));
  }

  join() {
    return this.ch.join(this.meta);
  }
  update(p: Partial<RoomMeta>) {
    this.meta = { ...this.meta, ...p };
    this.pacer.set(this.meta);
  }
  onPresence(cb: () => void) {
    this.presenceCbs.add(cb);
    return () => this.presenceCbs.delete(cb);
  }
  on(cb: (m: NetMsg) => void) {
    this.listeners.add(cb);
    return () => this.listeners.delete(cb);
  }
  send(m: NetMsg) {
    this.ch.send(m);
  }
  /** 나 말고 방에 있는 사람 (가장 먼저 들어온 한 명) */
  peer(): RoomMeta | null {
    const others = this.members.filter((m) => m.meta && typeof m.meta.id === 'string' && m.meta.id && m.meta.id !== this.meta.id).map((m) => cleanMeta(m.meta));
    others.sort((a, b) => a.at - b.at || (a.id < b.id ? -1 : 1));
    return others[0] ?? null;
  }
  /** 내가 방장(0편)인가 */
  isHost(): boolean {
    const p = this.peer();
    if (!p) return true;
    return this.meta.at < p.at || (this.meta.at === p.at && this.meta.id < p.id);
  }
  link(): PvpLink {
    return { send: (m) => this.send(m), on: (cb) => this.on(cb), peerHere: () => !!this.peer(), online: () => this.ch.connected() };
  }
  async leave() {
    if (this.closed) return;
    this.closed = true;
    this.pacer.stop();
    try {
      this.ch.send({ t: 'bye', id: this.meta.id });
    } catch { /* 그대로 */ }
    this.listeners.clear();
    this.presenceCbs.clear();
    await this.ch.leave().catch(() => undefined);
  }
}

export async function openRoom(local: boolean, code: string, meta: RoomMeta, factoryIn?: Factory): Promise<Room> {
  const factory = factoryIn ?? (await channelFactory(local));
  const ch = factory<RoomMeta>(`siege-room:${code}`, meta.id);
  const room = new Room(ch, code, meta);
  await room.join();
  return room;
}

// ---------- 빠른 대전 ----------

export interface QuickMeta {
  id: string;
  name: string;
  rating: number;
  at: number;
  /** 넓히기 단계 0 · 1 · 2 */
  w: number;
  rules: number;
}
const WINDOW = [150, 400, Infinity];

/** 모든 기기가 같은 짝을 얻는 규칙: 먼저 온 사람부터, 허용 점수 차 안에서 가장 가까운 사람 (같으면 먼저 온 사람) */
export function pairUp(list: QuickMeta[]): [QuickMeta, QuickMeta][] {
  const ms = list.filter((m) => m && m.id && m.rules === SIEGE_RULES).sort((a, b) => a.at - b.at || (a.id < b.id ? -1 : 1));
  const used = new Set<string>();
  const out: [QuickMeta, QuickMeta][] = [];
  for (const a of ms) {
    if (used.has(a.id)) continue;
    let best: QuickMeta | null = null;
    for (const b of ms) {
      if (b.id === a.id || used.has(b.id)) continue;
      const lim = Math.max(WINDOW[a.w] ?? 150, WINDOW[b.w] ?? 150);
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
export const quickRoomCode = (a: QuickMeta, b: QuickMeta) => {
  const [x, y] = [a, b].sort((p, q) => (p.id < q.id ? -1 : 1));
  return `q${cleanRoomCode(x.id).slice(0, 5)}${cleanRoomCode(y.id).slice(0, 5)}${(Math.min(a.at, b.at) % 46656).toString(36)}`;
};

export class QuickSearch {
  private ch: Channel<QuickMeta> | null = null;
  private meta: QuickMeta;
  private timer = 0;
  private done = false;
  started = Date.now();
  constructor(private local: boolean, me: { id: string; name: string; rating: number }, private onMatch: (opp: QuickMeta, code: string) => void, private onCount: (n: number) => void) {
    this.meta = { ...me, at: Date.now(), w: 0, rules: SIEGE_RULES };
  }
  async start() {
    const factory = await channelFactory(this.local);
    if (this.done) return; // 준비하는 사이 그만뒀다
    const ch = factory<QuickMeta>('siege-quick', this.meta.id);
    this.ch = ch;
    ch.onPresence((list) => {
      if (this.done) return;
      // 다른 기기가 보낸 값: 모양이 맞는 것만, 숫자 칸은 숫자로 (pairUp · quickRoomCode 가 기기마다 다른 답을 내거나 멈추지 않게)
      const fin = (v: unknown, d: number) => (Number.isFinite(Number(v)) ? Number(v) : d);
      const metas = list
        .map((m) => m.meta)
        .filter((m) => m && typeof m.id === 'string' && m.id)
        .map((m) => ({ ...m, name: String(m.name ?? '').slice(0, 20), rating: Math.trunc(fin(m.rating, 1000)), at: fin(m.at, 0), w: fin(m.w, 0), rules: fin(m.rules, 0) }));
      this.onCount(metas.length);
      const pair = pairUp(metas).find(([a, b]) => a.id === this.meta.id || b.id === this.meta.id);
      if (pair) {
        const opp = pair[0].id === this.meta.id ? pair[1] : pair[0];
        this.done = true;
        const code = quickRoomCode(this.meta, opp);
        void this.stop();
        this.onMatch(opp, code);
      }
    });
    await ch.join(this.meta);
    // 30초 · 50초에 넓힌다 (presence 는 이 두 번만 다시 올린다)
    const widen = (w: number, ms: number) => window.setTimeout(() => {
      if (this.done || !this.ch) return;
      this.meta = { ...this.meta, w };
      void this.ch.track(this.meta).catch(() => undefined);
    }, ms);
    this.timer = widen(1, 30_000);
    window.setTimeout(() => widen(2, 0), 50_000);
  }
  async stop() {
    this.done = true;
    clearTimeout(this.timer);
    const ch = this.ch;
    this.ch = null;
    await ch?.leave().catch(() => undefined);
  }
}

// ---------- 테스트 모드 봇 상대 (&bot=1) ----------

/** 메모리 안에서 이어진 채널 한 쌍 (조금 늦게 전달) */
class LoopChannel<M> implements Channel<M> {
  other: LoopChannel<M> | null = null;
  meta: M | null = null;
  private pcb: ((m: Member<M>[]) => void)[] = [];
  private mcb: ((m: NetMsg) => void)[] = [];
  closed = false;
  constructor(readonly key: string) {}
  onPresence(cb: (m: Member<M>[]) => void) {
    this.pcb.push(cb);
  }
  onMessage(cb: (m: NetMsg) => void) {
    this.mcb.push(cb);
  }
  emit() {
    const list: Member<M>[] = [];
    if (this.meta && !this.closed) list.push({ key: this.key, meta: this.meta });
    const o = this.other;
    if (o && o.meta && !o.closed) list.push({ key: o.key, meta: o.meta });
    this.pcb.forEach((f) => f(list));
  }
  async join(meta: M) {
    this.meta = meta;
    this.emit();
    this.other?.emit();
  }
  async track(meta: M) {
    return this.join(meta);
  }
  send(msg: NetMsg) {
    const o = this.other;
    const copy = JSON.parse(JSON.stringify(msg));
    if (o && !o.closed) setTimeout(() => !o.closed && o.mcb.forEach((f) => f(copy)), 40 + Math.random() * 30);
  }
  connected() {
    return !this.closed;
  }
  async leave() {
    this.closed = true;
    this.other?.emit();
  }
}

/** 친구 방에 들어와 준비하고, 판이 열리면 SiegeAi(보통)로 손님(1편) 기기를 흉내 낸다 — 락스텝 전체를 한 탭에서 시험 */
export function botFactory(): Factory {
  return <M>(_name: string, key: string): Channel<M> => {
    const mine = new LoopChannel<M>(key);
    const bot = new LoopChannel<RoomMeta>('bot');
    mine.other = bot as unknown as LoopChannel<M>;
    bot.other = mine as unknown as LoopChannel<RoomMeta>;
    startBot(bot);
    return mine;
  };
}

function startBot(ch: LoopChannel<RoomMeta>) {
  const meta: RoomMeta = { id: 'bot-0000', name: '봇 어흥이', deck: ['rat', 'ox', 'tiger', 'rabbit', 'dragon', 'snake'], ready: false, at: Date.now() + 1e7, rules: SIEGE_RULES, rating: 1000, skill: 'bell' };
  let game: { ls: Lockstep; sim: Sim; ai: SiegeAi; timer: number; match: string } | null = null;
  setTimeout(() => void ch.join(meta), 600);
  setTimeout(() => void ch.track({ ...meta, ready: true }), 1500);
  /** 밴 단계를 기다리는 판 (go 는 왔고 bs 는 아직) */
  let pend: NetMsg | null = null;
  ch.onMessage((m0) => {
    let m = m0;
    if (m.t === 'go' && m.ban && (!game || game.match !== m.m)) {
      // 밴 단계: 조금 뒤 방장 덱의 한 칸을 고르고, 방장의 'bs' 를 기다린다
      if (!pend || pend.m !== m.m) {
        pend = m;
        setTimeout(() => ch.send({ t: 'bp', m: m0.m, b: 1 + Math.floor(Math.random() * 5) }), 1800);
      }
      return;
    }
    if (m.t === 'bs' && pend && pend.m === m.m) {
      m = { ...pend, bans: m.b };
      pend = null;
    }
    if (m.t === 'go' && (!game || game.match !== m.m)) {
      if (game) clearInterval(game.timer);
      const cfg: MatchConfig = { mode: 'pvp', seed: m.s, decks: m.d, skills: m.k, bans: m.bans };
      const g = { ls: new Lockstep(1, m.m), sim: createSim(cfg), ai: new SiegeAi(1, 'normal', m.s), timer: 0, match: m.m as string };
      game = g;
      let n = 0;
      let c = 0;
      g.timer = window.setInterval(() => {
        c++;
        if (!g.sim.over) {
          for (const i of g.ai.think(g.sim)) g.ls.push(i[2], i[3]);
          g.ls.advance(g.sim.tick);
          for (let k = 0; k < 3 && g.ls.ready(g.sim.tick) && !g.sim.over; k++) {
            stepSim(g.sim, g.ls.inputsAt(g.sim.tick));
            if (g.sim.tick % HASH_EVERY === 0) ch.send(g.ls.myHashAt(g.sim.tick, hashState(g.sim)) as unknown as NetMsg);
          }
        } else if (++n > 60) clearInterval(g.timer);
        if (c % 2 === 0) ch.send(g.ls.outgoing() as unknown as NetMsg);
      }, 50);
      void ch.track({ ...meta, ready: false });
    } else if (m.t === 'ls' && game) game.ls.receive(m as unknown as LsMsg);
    else if (m.t === 'h' && game) game.ls.receiveHash(m as unknown as HashMsg);
    else if (m.t === 'rm') setTimeout(() => ch.send({ t: 'rm', m: m.m }), 800);
    else if (m.t === 'emo') setTimeout(() => ch.send({ t: 'emo', m: m.m, e: 1 }), 700);
  });
}
