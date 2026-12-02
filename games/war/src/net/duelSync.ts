/**
 * 1:1 대전 동기화 (전송 방법과 시계를 밖에서 받는 순수 로직 — tests/duelSync.test.ts 가 메모리 전송으로 검사한다).
 *
 * 지도: 방장 기기가 순서를 정한다. 방장은 결정(DuelAct)을 자기 Duel 에 넣어 보고 되면 { t:'act', n } 으로 알린다.
 *   상대(손님)는 결정을 { t:'req' } 로 방장에게 보내고, 받은 'act' 를 번호 순서대로 자기 Duel 에 넣는다 → 두 기기가 같은 엔진으로 같은 상태.
 *   번호가 비면 'need' → 방장이 'sync'(전체 기록)로 답하고, 손님은 다르면 처음부터 다시 돌린다.
 *   손님의 결정은 한 번에 하나만 보낸다(줄 세우기): 방장의 'act' 가 오면(또는 'no' = 못 넣음) 다음 것을 보낸다. 답이 없으면 다시 보낸다.
 *   손님은 판이 안 끝났으면 몇 초마다 'need'(가진 번호)를 보낸다 — 마지막 'act' 를 놓쳐도 끝을 받는다. 방장은 번호가 다를 때만 'sync' 로 답한다.
 * 방장 일 (tick): 명령 60초 → ['e'], 습격 고르기 30초 → ['r', 0], 요새 · 열차 110초 → 빈 기록(실패), 상대가 2분 넘게 없으면 ['q', 상대].
 *   전투: 두 사람이 직접 · 자동을 고르고('pick', 20초 안에 안 고르면 자동), 둘 다 자동이면 ['b', 0], 아니면 'bgo' 로 실시간 전투를 연다.
 * 전투 · 액션 틱 입력은 TickStream 으로 쌓고 덩어리(encodeTicks)로 보낸다 — 받는 쪽은 같은 입력으로 같은 시뮬을 돌려 그린다.
 * 방장이 바뀌면(숨긴 탭은 방장을 넘긴다) 새 방장이 'sync' 를 보내고 시간 재기를 이어받는다.
 */
import { DUEL_TIME, Duel, type DuelAct, type DuelSetup, type Side } from '../rules.ts';

export type SyncMsg =
  | { t: 'act'; g: string; n: number; a: DuelAct }
  | { t: 'req'; g: string; n: number; a: DuelAct; side: Side }
  /** 방장이 손님의 결정 n 을 넣지 못했다 (그 사이 상태가 바뀜) */
  | { t: 'no'; g: string; n: number }
  | { t: 'need'; g: string; have: number }
  | { t: 'sync'; g: string; acts: DuelAct[] }
  | { t: 'pick'; g: string; k: number; side: Side; auto: boolean }
  | { t: 'bgo'; g: string; k: number; auto: [boolean, boolean] }
  /** 전투 틱 (팀0 | 팀1 << 7) 방장 → 손님 */
  | { t: 'bt'; g: string; k: number; from: number; d: string }
  | { t: 'bneed'; g: string; k: number; have: number }
  /** 손님의 전투 입력 */
  | { t: 'in'; g: string; k: number; side: Side; b: number }
  /** 액션 틱 (공격하는 사람 → 보는 사람) */
  | { t: 'ab'; g: string; k: number; from: number; d: string }
  | { t: 'aneed'; g: string; k: number; have: number };

// ---------------------------------------------------------------- 틱 묶음

/** 틱 값들 → '값.개수' (36진수) 를 ',' 로 이은 글자 (값은 0~16383) */
export function encodeTicks(v: ArrayLike<number>, from = 0, to = v.length): string {
  const out: string[] = [];
  let cur = -1;
  let n = 0;
  for (let i = from; i < to; i++) {
    if (v[i] === cur) n++;
    else {
      if (n) out.push(`${cur.toString(36)}.${n.toString(36)}`);
      cur = v[i];
      n = 1;
    }
  }
  if (n) out.push(`${cur.toString(36)}.${n.toString(36)}`);
  return out.join(',');
}
export function decodeTicks(s: unknown, max = 20000): number[] | null {
  if (typeof s !== 'string') return null;
  if (s === '') return [];
  const out: number[] = [];
  for (const p of s.split(',')) {
    const m = /^([0-9a-z]{1,3})\.([0-9a-z]{1,4})$/.exec(p);
    if (!m) return null;
    const v = parseInt(m[1], 36);
    const n = parseInt(m[2], 36);
    if (!(v >= 0 && v < 16384) || !(n >= 1) || out.length + n > max) return null;
    for (let i = 0; i < n; i++) out.push(v);
  }
  return out;
}

/**
 * 틱 입력 흐름 (전투 · 액션). 보내는 쪽은 push → chunk(), 받는 쪽은 add(from, d) → next() 로 하나씩 꺼낸다.
 * add 결과: 'ok' · 'gap'(앞이 빠짐 → need 를 보낸다) · 'reset'(이미 받은 것과 다름 → 처음부터 다시: 그리는 쪽이 시뮬을 새로 돌린다)
 */
export class TickStream {
  v: number[] = [];
  /** 보낸 곳까지 (보내는 쪽) */
  sent = 0;
  /** 꺼낸 곳까지 (받는 쪽) */
  read = 0;
  push(x: number): void {
    this.v.push(x);
  }
  /** 아직 안 보낸 덩어리 (없으면 null) */
  chunk(): { from: number; d: string } | null {
    if (this.sent >= this.v.length) return null;
    const from = this.sent;
    this.sent = this.v.length;
    return { from, d: encodeTicks(this.v, from) };
  }
  from(i: number): string {
    return encodeTicks(this.v, Math.max(0, i));
  }
  add(from: number, d: string): 'ok' | 'gap' | 'reset' | 'bad' {
    const xs = decodeTicks(d);
    if (!xs || !Number.isInteger(from) || from < 0) return 'bad';
    if (from > this.v.length) return 'gap';
    let reset = false;
    for (let i = 0; i < xs.length; i++) {
      const at = from + i;
      if (at < this.v.length) {
        if (this.v[at] !== xs[i]) {
          // 이미 받은 것과 다르다: 그 뒤를 버리고 새 것으로 (이미 꺼냈으면 처음부터 다시)
          if (at < this.read) reset = true;
          this.v.length = at;
          this.v.push(xs[i]);
        }
      } else this.v.push(xs[i]);
    }
    if (reset) this.read = 0;
    return reset ? 'reset' : 'ok';
  }
  /** 다 받은 기록으로 바꾸기 (끝 결정이 왔을 때) */
  setAll(xs: number[]): 'ok' | 'reset' {
    let reset = false;
    for (let i = 0; i < Math.min(this.read, xs.length); i++) if (this.v[i] !== xs[i]) { reset = true; break; }
    if (this.read > xs.length) reset = true;
    this.v = xs.slice();
    if (reset) this.read = 0;
    return reset ? 'reset' : 'ok';
  }
  next(): number | null {
    return this.read < this.v.length ? this.v[this.read++] : null;
  }
  get backlog(): number {
    return this.v.length - this.read;
  }
}

/** 두 팀 입력 기록(LogWriter 글자) → 틱마다 (팀0 | 팀1 << 7) */
export function joinBattleLogs(l0: number[], l1: number[]): number[] {
  const n = Math.min(l0.length, l1.length);
  const out = new Array<number>(n);
  for (let i = 0; i < n; i++) out[i] = (l0[i] & 127) | ((l1[i] & 127) << 7);
  return out;
}

/**
 * 전투 · 요새 · 열차 화면: 그 결정(k > key)이 기록에 들어왔을 때 지금 닫아야 하는가.
 * 아직 안 끝난 화면(done false) = 받은 기록으로 끝을 못 그렸으니 닫는다. 끝 장면이 이미 지나갔다(ended = onEnd 가 불렸다) = 닫는다.
 * 끝 장면 중(done · !ended)이면 기다린다 — onEnd 가 k > key 를 보고 닫는다. (손님 쪽 공격 · 손님 전투는 onEnd 가 먼저 온다)
 */
export function closeOnDecision(done: boolean, ended: boolean): boolean {
  return !done || ended;
}

// ---------------------------------------------------------------- 지도 동기화

export interface SyncOpts {
  /** 이 판 번호 (방 코드:판 번호) — 다른 판의 메시지는 버린다 */
  gameId: string;
  setup: DuelSetup;
  me: Side;
  send(m: SyncMsg): void;
  now(): number;
  /** 손님: 보낸 결정을 방장이 넣지 못했을 때 */
  onRefuse?(a: DuelAct): void;
}

/** 손님: 답이 없으면 같은 결정을 다시 보내는 간격 · 번호 묻기 간격 · 줄 길이 */
export const REQ_RESEND_MS = 1500;
export const POLL_MS = 3000;
const QUEUE_MAX = 8;

type Listener = (a: DuelAct | null) => void;

export class DuelSync {
  duel: Duel;
  readonly me: Side;
  readonly opp: Side;
  readonly gameId: string;
  host = false;
  /** 지금 결정이 시작된 때 (이 기기 시계) — 화면의 남은 시간 */
  since: number;
  private sinceKey = '';
  /** 상대가 없어진 때 (있으면 null) */
  awaySince: number | null = null;
  /** 전투 고르기: [청군, 홍군] (k = 그 전투의 기록 번호) */
  picks: [boolean | null, boolean | null] = [null, null];
  private pickK = -1;
  /** 실시간 전투가 열렸다 (k, 자동 여부) */
  live: { k: number; auto: [boolean, boolean] } | null = null;
  private fns = new Set<Listener>();
  private battleFns = new Set<(k: number, auto: [boolean, boolean]) => void>();
  private lastNeed = 0;
  private lastBgo = 0;
  private lastPoll = 0;
  /** 손님: 방장의 답을 기다리는 결정 하나 · 그 뒤에 줄 선 결정들 */
  private inflight: { a: DuelAct; n: number; at: number } | null = null;
  private queue: DuelAct[] = [];
  private o: SyncOpts;

  constructor(o: SyncOpts) {
    this.o = o;
    this.gameId = o.gameId;
    this.me = o.me;
    this.opp = (1 - o.me) as Side;
    this.duel = new Duel(o.setup);
    this.since = o.now();
    this.mark();
  }

  /** 결정이 넣어지거나(a) 처음부터 다시 돌렸을 때(null) */
  onChange(fn: Listener): () => void {
    this.fns.add(fn);
    return () => this.fns.delete(fn);
  }
  /** 실시간 전투가 열렸다 */
  onBattle(fn: (k: number, auto: [boolean, boolean]) => void): () => void {
    this.battleFns.add(fn);
    return () => this.battleFns.delete(fn);
  }

  /** 지금 결정의 번호 (전투 · 액션 흐름의 k) */
  get k(): number {
    return this.duel.acts.length;
  }

  private mark(): void {
    const s = this.duel.s;
    const p = s.pending;
    // 명령은 진영 차례 하나에 시간 하나 (부대를 움직여도 다시 재지 않는다), 나머지는 결정마다
    if (p.k !== 'battle') this.live = null;
    const key = p.k === 'orders' ? `o:${p.side}:${s.turn}` : `${p.k}:${this.k}`;
    if (key !== this.sinceKey) {
      this.sinceKey = key;
      this.since = this.o.now();
      if (p.k === 'battle' && this.pickK !== this.k) {
        this.pickK = this.k;
        this.picks = [null, null];
        if (this.live && this.live.k !== this.k) this.live = null;
      }
    }
  }

  /** 지금 결정의 남은 시간 (ms, 시간 제한이 없으면 null) */
  timeLeft(): number | null {
    const p = this.duel.s.pending;
    const lim = p.k === 'orders' ? DUEL_TIME.orders : p.k === 'raid' ? DUEL_TIME.raid : p.k === 'fort' || p.k === 'train' ? DUEL_TIME.action
      : p.k === 'battle' && !this.live ? DUEL_TIME.battlePick : null;
    return lim === null ? null : Math.max(0, lim - (this.o.now() - this.since));
  }

  private apply(a: DuelAct): boolean {
    try {
      this.duel.act(a);
    } catch {
      return false;
    }
    this.mark();
    this.fns.forEach((f) => f(a));
    return true;
  }

  /** 방장: 넣고 알린다 */
  private commit(a: DuelAct): boolean {
    const n = this.k;
    if (!this.apply(a)) return false;
    this.o.send({ t: 'act', g: this.gameId, n, a });
    return true;
  }

  /** 이 기기 사람의 결정. 방장이면 바로, 손님이면 방장에게 보낸다. 내 차례가 아니면 false */
  request(a: DuelAct): boolean {
    if (this.duel.over) return false;
    if (!this.mayAct(this.me, a)) return false;
    if (this.host) return this.commit(a);
    if (a[0] === 'q') {
      // 항복은 줄을 건너뛴다 (방장은 번호와 상관없이 받는다)
      this.queue = [];
      this.sendReq(a);
      return true;
    }
    if (this.inflight) {
      if (this.queue.length >= QUEUE_MAX) return false;
      this.queue.push(a);
      return true;
    }
    this.sendReq(a);
    return true;
  }

  /** 손님: 방장에게 보냈지만 아직 답이 없는 결정 수 */
  get waiting(): number {
    return (this.inflight ? 1 : 0) + this.queue.length;
  }

  private sendReq(a: DuelAct): void {
    this.inflight = { a, n: this.k, at: this.o.now() };
    this.o.send({ t: 'req', g: this.gameId, n: this.k, a, side: this.me });
  }

  /** 손님: 기록이 늘었으면 기다리던 결정은 끝 — 줄의 다음 것을 (아직 낼 수 있으면) 보낸다 */
  private advance(): void {
    if (this.host) return;
    if (this.inflight && (this.k > this.inflight.n || this.duel.over)) this.inflight = null;
    if (this.duel.over) { this.queue = []; return; }
    while (!this.inflight && this.queue.length) {
      const a = this.queue.shift()!;
      if (this.mayAct(this.me, a)) this.sendReq(a);
    }
  }

  /** side 가 a 를 낼 수 있는 때인가 (전투 결과는 방장만) */
  private mayAct(side: Side, a: DuelAct): boolean {
    if (!Array.isArray(a)) return false;
    if (a[0] === 'q') return a[1] === side;
    if (a[0] === 'b') return this.host && side === this.me;
    return this.duel.actor === side;
  }

  /** 방장 자리를 맡거나 내려놓는다 */
  setHost(h: boolean): void {
    if (h === this.host) return;
    this.host = h;
    if (h) {
      // 손님 때 줄 세운 결정은 버린다 (방장이 된 뒤에는 바로 넣는다)
      this.inflight = null;
      this.queue = [];
      // 새 방장: 내 기록을 알리고 시간을 새로 잰다
      this.since = this.o.now();
      this.o.send({ t: 'sync', g: this.gameId, acts: this.duel.acts });
      if (this.live) this.o.send({ t: 'bgo', g: this.gameId, k: this.live.k, auto: this.live.auto });
    }
  }

  /** 상대가 방에 있는가 (숨긴 탭 · 끊김 = 없음) */
  setOpponentPresent(p: boolean): void {
    if (p) this.awaySince = null;
    else this.awaySince ??= this.o.now();
  }

  /** 전투 직접(false) · 자동(true) 고르기 */
  pick(auto: boolean): void {
    const p = this.duel.s.pending;
    if (p.k !== 'battle' || this.live) return;
    this.picks[this.me] = auto;
    if (!this.host) this.o.send({ t: 'pick', g: this.gameId, k: this.k, side: this.me, auto });
    this.tick();
  }

  receive(m: SyncMsg): void {
    if (!m || typeof m !== 'object' || m.g !== this.gameId) return;
    switch (m.t) {
      case 'act':
        if (this.host) return;
        if (m.n === this.k) {
          if (!this.apply(m.a)) this.need();
          this.advance();
        } else if (m.n > this.k) this.need();
        return;
      case 'req': {
        if (!this.host || m.side !== this.opp || this.duel.over || !Array.isArray(m.a)) return;
        const q = m.a[0] === 'q';
        // 항복은 번호와 상관없이 (mayAct 가 누구 것인지 본다). 나머지는 지금 번호에 낸 것만
        if (!q && m.n < this.k) {
          // 이미 넣었거나 늦은 결정: 손님이 놓친 기록을 다시 보낸다
          this.o.send({ t: 'sync', g: this.gameId, acts: this.duel.acts });
          return;
        }
        if (!q && m.n !== this.k) return;
        if (m.a[0] === 'b' || !this.mayAct(this.opp, m.a) || !this.commit(m.a)) this.o.send({ t: 'no', g: this.gameId, n: m.n });
        return;
      }
      case 'no':
        if (!this.host && this.inflight && this.inflight.n === m.n && this.k === m.n) {
          const a = this.inflight.a;
          this.inflight = null;
          this.o.onRefuse?.(a);
          this.advance();
        }
        return;
      case 'need':
        if (this.host && m.have !== this.k) this.o.send({ t: 'sync', g: this.gameId, acts: this.duel.acts });
        return;
      case 'sync':
        if (!this.host) { this.adopt(m.acts); this.advance(); }
        return;
      case 'pick':
        if (this.host && m.k === this.k && m.side === this.opp && this.duel.s.pending.k === 'battle') {
          this.picks[this.opp] = !!m.auto;
          this.tick();
        }
        return;
      case 'bgo':
        if (!this.host && m.k === this.k && this.duel.s.pending.k === 'battle' && !this.live) this.openLive(m.k, m.auto);
        return;
    }
  }

  private need(): void {
    const t = this.o.now();
    if (t - this.lastNeed < 500) return;
    this.lastNeed = t;
    this.o.send({ t: 'need', g: this.gameId, have: this.k });
  }

  /** 방장의 전체 기록을 받아들인다 (같은 앞부분이면 뒤만, 다르면 처음부터) */
  private adopt(acts: unknown): void {
    if (!Array.isArray(acts)) return;
    const mine = this.duel.acts;
    const same = mine.length <= acts.length && mine.every((a, i) => JSON.stringify(a) === JSON.stringify(acts[i]));
    if (same) {
      for (let i = mine.length; i < acts.length; i++) if (!this.apply(acts[i] as DuelAct)) return;
      return;
    }
    const d = new Duel(this.duel.setup);
    try {
      for (const a of acts) d.act(a as DuelAct);
    } catch {
      return;
    }
    this.duel = d;
    this.sinceKey = '';
    this.mark();
    this.fns.forEach((f) => f(null));
  }

  private openLive(k: number, auto: [boolean, boolean]): void {
    this.live = { k, auto: [!!auto[0], !!auto[1]] };
    this.battleFns.forEach((f) => f(k, this.live!.auto));
  }

  /** 방장: 전체 기록을 다시 알린다 (판이 끝났을 때 손님이 마지막 결정을 놓쳤을 수 있다) */
  resendAll(): void {
    if (this.host) this.o.send({ t: 'sync', g: this.gameId, acts: this.duel.acts });
  }

  /** 손님 일: 답이 없는 결정 다시 보내기 · 몇 초마다 번호 묻기 (마지막 결정을 놓쳐도 끝을 받는다) */
  private guestTick(): void {
    if (this.duel.over) return;
    const now = this.o.now();
    const f = this.inflight;
    if (f && this.k === f.n && now - f.at >= REQ_RESEND_MS) {
      f.at = now;
      this.o.send({ t: 'req', g: this.gameId, n: f.n, a: f.a, side: this.me });
    }
    if (now - this.lastPoll >= POLL_MS) {
      this.lastPoll = now;
      this.o.send({ t: 'need', g: this.gameId, have: this.k });
    }
  }

  /** 자주 부른다. 방장 일: 시간 제한 · 전투 열기 · 끊긴 상대. 손님 일: guestTick */
  tick(): void {
    if (!this.host) { this.guestTick(); return; }
    if (this.duel.over) return;
    const now = this.o.now();
    if (this.awaySince !== null && now - this.awaySince >= DUEL_TIME.away) {
      this.commit(['q', this.opp]);
      return;
    }
    const p = this.duel.s.pending;
    const late = (ms: number) => now - this.since >= ms;
    if (p.k === 'orders' && late(DUEL_TIME.orders)) this.commit(['e']);
    else if (p.k === 'raid' && late(DUEL_TIME.raid)) this.commit(['r', 0]);
    else if ((p.k === 'fort' || p.k === 'train') && late(DUEL_TIME.action)) this.commit([p.k === 'fort' ? 'f' : 't', '']);
    else if (p.k === 'battle' && this.live) {
      // 손님이 열림 알림을 놓쳤을 수 있다: 가끔 다시 알린다
      if (now - this.lastBgo >= 2000) {
        this.lastBgo = now;
        this.o.send({ t: 'bgo', g: this.gameId, k: this.live.k, auto: this.live.auto });
      }
    } else if (p.k === 'battle' && !this.live) {
      const timeUp = late(DUEL_TIME.battlePick);
      if (this.picks[0] === null || this.picks[1] === null) {
        if (!timeUp) return;
        this.picks = [this.picks[0] ?? true, this.picks[1] ?? true];
      }
      const auto: [boolean, boolean] = [this.picks[0]!, this.picks[1]!];
      if (auto[0] && auto[1]) this.commit(['b', 0]);
      else {
        this.lastBgo = now;
        this.o.send({ t: 'bgo', g: this.gameId, k: this.k, auto });
        this.openLive(this.k, auto);
      }
    }
  }
}
