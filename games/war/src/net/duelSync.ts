/**
 * 1:1 대전 동기화 (전송 방법과 시계를 밖에서 받는 순수 로직 — tests/duelSync.test.ts 가 메모리 전송으로 검사한다).
 *
 * 지도: 방장 기기가 순서를 정한다. 방장은 결정(DuelAct)을 자기 Duel 에 넣어 보고 되면 { t:'act', n } 으로 알린다.
 *   상대(손님)는 결정을 { t:'req' } 로 방장에게 보내고, 받은 'act' 를 번호 순서대로 자기 Duel 에 넣는다 → 두 기기가 같은 엔진으로 같은 상태.
 *   번호가 비면 'need' → 방장이 'sync'(전체 기록)로 답하고, 손님은 다르면 처음부터 다시 돌린다.
 *   손님의 결정은 한 번에 하나만 보낸다(줄 세우기): 방장의 'act' 가 오면(또는 'no' = 못 넣음) 다음 것을 보낸다. 답이 없으면 다시 보낸다.
 *   손님은 판이 안 끝났으면 몇 초마다 'need'(가진 번호)를 보낸다 — 마지막 'act' 를 놓쳐도 끝을 받는다. 방장은 번호가 다를 때만 'sync' 로 답한다.
 * 방장 일 (tick): 명령 60초 → ['e'], 습격 고르기 30초 → ['r', 0], 요새 · 열차 110초 → 빈 기록(실패), 상대가 2분 넘게 없으면 ['q', 상대].
 *   전투: 고르기 없이 늘 실시간 전투 — 방장이 'bgo' 로 연다 (전투 안 🤖 자동은 화면이 맡는다: ui/pvp.ts · ui/pilot.ts).
 * 다시 들어오기 (rejoin): 새로고침 · 닫았다가 2분 안에 돌아온 기기는 rejoin 으로 만든다. 방장 자리를 맡지 않고(손님)
 *   1초마다 'need'(re) 를 보내 상대에게 전체 기록('sync', el = 지금 결정이 시작된 지 ms)을 받으면 그때부터 보통 손님이 된다.
 *   're' 묻기에는 방장이 아니어도 답한다 (상대가 숨긴 탭이라 둘 다 손님일 때도 이어지게). 다시 들어오는 중인 기기는 답하지 않는다.
 * 자리를 비웠다 돌아오기 (reask): 가렸던 화면 · 끊겼던 연결로 돌아온 기기도 그동안의 결정을 놓쳤을 수 있다 (휴대폰은 가린 화면을 멈춘다).
 *   묻지 않으면 옛 기록으로 이어 가다 상대가 둔 것을 되돌리거나, 상대가 이미 끝낸 판을 혼자 이어 가 어긋난 결과를 보낸다.
 *   그래서 rejoin 처럼 전체 기록부터 묻고, 남아 있던 상대의 기록을 따른다. 새로고침한 기기와 달리 내 기록이 있어 (kept)
 *   · 끊긴 줄 모르고 내 차례에 넣은 결정이 상대에게 없으면 다시 요청한다 (unsent)
 *   · 둘 다 돌아와 서로 물으면 기록이 긴 쪽이 답하고, 아무도 답하지 않으면 화면이 서버에 판이 끝났는지 물어 정한다 (keep = 내 기록으로 이어 간다).
 *   자리를 비운 채인 기기(absent)는 자기 기록이 상대보다 짧으면 답하지 않는다 — 놓친 것이 있을 수 있어, 상대가 나아간 것을 되돌리게 된다.
 * 전투 · 액션 틱 입력은 TickStream 으로 쌓고 덩어리(encodeTicks)로 보낸다 — 받는 쪽은 같은 입력으로 같은 시뮬을 돌려 그린다.
 * 방장이 바뀌면(숨긴 탭은 방장을 넘긴다) 새 방장이 'sync' 를 보내고 시간 재기를 이어받는다.
 */
import { BITS_MASK, DUEL_TIME, Duel, type DuelAct, type DuelSetup, type Side } from '../rules.ts';

/** 틱 값 상한 (전투 = 두 팀 14비트씩) */
const TICK_MAX = (BITS_MASK + 1) * (BITS_MASK + 1);

export type SyncMsg =
  | { t: 'act'; g: string; n: number; a: DuelAct }
  | { t: 'req'; g: string; n: number; a: DuelAct; side: Side }
  /** 방장이 손님의 결정 n 을 넣지 못했다 (그 사이 상태가 바뀜) */
  | { t: 'no'; g: string; n: number }
  /** 가진 기록 수 (re = 다시 들어와서 묻는다: 누구든 전체 기록으로 답한다 · kept = 내 기록은 있다, 비웠다 돌아왔을 뿐이다) */
  | { t: 'need'; g: string; have: number; re?: boolean; kept?: boolean }
  /** 전체 기록 · el = 지금 결정이 시작된 지 (ms, 보낸 기기 시계) · at = 보낸 사람이 방에 들어온 때 (rooms.ts PlayerMeta.at — 돌아온 상대가 그 뒤에 선다. 옛 판본 탭은 싣지 않는다) */
  | { t: 'sync'; g: string; acts: DuelAct[]; el?: number; at?: number }
  | { t: 'bgo'; g: string; k: number }
  /** 전투 틱 packTick(팀0, 팀1) = 팀0 + 팀1 × 16384 방장 → 손님 */
  | { t: 'bt'; g: string; k: number; from: number; d: string }
  | { t: 'bneed'; g: string; k: number; have: number }
  /** 손님의 전투 입력 · auto = 전투 안 🤖 자동이 켜짐 (방장이 손님 자리 자동 AI 를 돌린다) */
  | { t: 'in'; g: string; k: number; side: Side; b: number; auto?: boolean }
  /** 액션 틱 (공격하는 사람 → 보는 사람) */
  | { t: 'ab'; g: string; k: number; from: number; d: string }
  | { t: 'aneed'; g: string; k: number; have: number };

// ---------------------------------------------------------------- 틱 묶음

/** 틱 값들 → '값.개수' (36진수) 를 ',' 로 이은 글자 (값은 0 ~ 2^28 − 1: 전투 = 두 팀 14비트씩, 액션 = 한 사람 입력) */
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
    const m = /^([0-9a-z]{1,6})\.([0-9a-z]{1,4})$/.exec(p);
    if (!m) return null;
    const v = parseInt(m[1], 36);
    const n = parseInt(m[2], 36);
    if (!(v >= 0 && v < TICK_MAX) || !(n >= 1) || out.length + n > max) return null;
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

/** 전투 한 틱 두 팀 입력 (14비트씩) → 한 값 · 거꾸로 */
export const packTick = (b0: number, b1: number): number => (b0 & BITS_MASK) + (b1 & BITS_MASK) * (BITS_MASK + 1);
export const unpackTick = (v: number): [number, number] => [v & BITS_MASK, Math.trunc(v / (BITS_MASK + 1)) & BITS_MASK];

/** 두 팀 입력 기록(LogWriter 글자) → 틱마다 packTick(팀0, 팀1) */
export function joinBattleLogs(l0: number[], l1: number[]): number[] {
  const n = Math.min(l0.length, l1.length);
  const out = new Array<number>(n);
  for (let i = 0; i < n; i++) out[i] = packTick(l0[i], l1[i]);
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
  /** 다시 들어온 기기 (상대에게 전체 기록을 받을 때까지 방장을 맡지 않는다) */
  rejoin?: boolean;
  /** 내가 방에 들어온 때 (전체 기록을 보낼 때 함께 싣는다) */
  enteredAt?(): number;
  /**
   * 비웠다 돌아와 (다시 들어와) 상대의 기록을 받았다 = 상대가 남아 있었다. at = 그 상대가 방에 들어온 때
   * (답이 없어 내 기록으로 이어 갈 때 · 내가 답한 쪽일 때는 부르지 않는다)
   */
  onReturn?(at?: number): void;
}

/** 손님: 답이 없으면 같은 결정을 다시 보내는 간격 · 번호 묻기 간격 · 줄 길이 */
export const REQ_RESEND_MS = 1500;
export const POLL_MS = 3000;
/** 다시 들어온 기기: 전체 기록을 묻는 간격 */
export const REJOIN_POLL_MS = 1000;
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
  /** 실시간 전투가 열렸다 (k = 그 전투의 기록 번호) */
  live: { k: number } | null = null;
  /** 다시 들어와서 상대의 전체 기록을 아직 못 받았다 (이동안은 방장을 맡지 않는다) */
  rejoining: boolean;
  /** 다시 들어오기 시작한 때 (비웠다 돌아왔으면 묻기 시작한 때) */
  rejoinAt: number;
  /** 다시 들어오는 중이지만 내 기록이 있다 (reask) */
  private kept = false;
  /** 화면을 가렸거나 연결이 끊긴 채다 (ui/pvp.ts 가 적는다): 놓친 결정이 있을 수 있다 */
  absent = false;
  private fns = new Set<Listener>();
  private battleFns = new Set<(k: number) => void>();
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
    this.rejoining = !!o.rejoin;
    this.rejoinAt = o.now();
    this.mark();
  }

  /** 결정이 넣어지거나(a) 처음부터 다시 돌렸을 때(null) */
  onChange(fn: Listener): () => void {
    this.fns.add(fn);
    return () => this.fns.delete(fn);
  }
  /** 실시간 전투가 열렸다 */
  onBattle(fn: (k: number) => void): () => void {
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
      if (this.live && this.live.k !== this.k) this.live = null;
    }
  }

  /** 지금 결정의 남은 시간 (ms, 시간 제한이 없으면 null) */
  timeLeft(): number | null {
    const p = this.duel.s.pending;
    const lim = p.k === 'orders' ? DUEL_TIME.orders : p.k === 'raid' ? DUEL_TIME.raid : p.k === 'fort' || p.k === 'train' ? DUEL_TIME.action : null;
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

  /** 손님: 기록이 늘었으면 기다리던 결정은 끝 — 줄의 다음 것을 (아직 낼 수 있으면) 보낸다. 항복은 판이 끝날 때까지 기다린다 */
  private advance(): void {
    if (this.host) return;
    if (this.inflight && (this.duel.over || (this.k !== this.inflight.n && this.inflight.a[0] !== 'q'))) this.inflight = null;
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
    // 다시 들어와 아직 기록을 못 받은 기기는 방장을 맡지 않는다 (빈 기록으로 판을 덮어쓰지 않게)
    if (this.rejoining) h = false;
    if (h === this.host) return;
    this.host = h;
    if (h) {
      // 손님 때 보냈지만 답을 못 받은 결정들은 이제 내가 넣는다 (사람은 이미 눌렀다. 그사이 낼 수 없게 된 것은 버린다)
      const wait = [...(this.inflight ? [this.inflight.a] : []), ...this.queue];
      this.inflight = null;
      this.queue = [];
      // 새 방장: 내 기록을 알리고 시간을 새로 잰다
      this.since = this.o.now();
      this.sendSync();
      if (this.live) this.o.send({ t: 'bgo', g: this.gameId, k: this.live.k });
      for (const a of wait) if (!this.duel.over && this.mayAct(this.me, a)) this.commit(a);
    }
  }

  /**
   * gone ms 를 비웠다 돌아왔다: 그동안 놓친 결정이 있을 수 있으니 상대의 전체 기록부터 묻는다 (이미 묻는 중이면 지금부터 다시 센다).
   * → 내 기록이 있는가 (false = 새로고침하고 아직 아무것도 못 받았다 · 끝난 판)
   */
  reask(gone = 0): boolean {
    if (this.duel.over) return false;
    const now = this.o.now();
    // 내가 못 본 동안은 상대도 비웠는지 알 수 없다: 그만큼은 세지 않는다
    if (this.awaySince !== null) this.awaySince = Math.min(now, this.awaySince + gone);
    if (!this.rejoining) {
      this.rejoining = this.kept = true;
      this.host = false;
    }
    this.rejoinAt = now;
    this.lastPoll = 0;
    return this.kept;
  }
  /** 비웠다 돌아와 물었지만 답이 없다: 가진 기록으로 이어 간다 (reask 한 기기만 — 새로고침한 기기에는 이어 갈 기록이 없다) */
  keep(): void {
    if (this.rejoining && this.kept) this.rejoined();
  }
  private rejoined(): void {
    this.rejoining = false;
    this.kept = false;
    this.fns.forEach((f) => f(null));
  }

  /** 상대가 방에 있는가 (숨긴 탭 · 끊김 = 없음) */
  setOpponentPresent(p: boolean): void {
    if (p) this.awaySince = null;
    else this.awaySince ??= this.o.now();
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
          this.sendSync();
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
        // 나는 자리를 비운 채이고 상대는 비웠다 돌아와 나보다 더 가졌다: 답하지 않는다 (상대가 자기 기록으로 이어 간다)
        if (m.kept && this.absent && this.k < m.have) return;
        // 다시 들어오는 중인 기기는 답하지 않는다 (빈 기록을 퍼뜨리지 않게).
        // re = 다시 들어와서 묻는다 → 방장이 아니어도 답한다. 그 밖에는 방장이 (또는 상대가 나보다 덜 가졌을 때) 답한다
        if (this.rejoining) {
          // 나도 비웠다 돌아와 묻는 중이다. 상대도 묻는다 = 어느 쪽에서도 판이 끝나지 않았다 → 한쪽만 자기 기록으로 답하고 이어 간다
          // (기록이 긴 쪽, 같으면 청군. 새로고침한 상대는 기록이 없으니 내가 답한다)
          const first = !m.kept || this.k > m.have || (this.k === m.have && this.me === 0);
          if (!m.re || !this.kept || !first) return;
          this.rejoined();
        }
        if (m.re || (m.have !== this.k && (this.host || m.have < this.k))) this.sendSync();
        return;
      case 'sync':
        if (this.host) return;
        if (this.rejoining) {
          const mine = this.kept ? this.unsent(m.acts) : [];
          // 다시 들어와 처음 받는 기록: 하나씩 알리지 않고 조용히 다시 만든 뒤 한 번만 알린다 (지난 함락 소리 · 소식 줄이 쏟아지지 않게).
          // 비웠다 돌아온 기기는 내 기록에 이어 놓친 것만 더한다
          if (!this.adopt(m.acts, m.el, !this.kept)) return;
          this.o.onReturn?.(m.at);
          this.rejoined();
          if (mine.length) {
            this.queue = [...mine, ...(this.inflight ? [this.inflight.a] : []), ...this.queue];
            this.inflight = null;
          }
        } else this.adopt(m.acts, m.el);
        this.advance();
        return;
      case 'bgo':
        if (!this.host && m.k === this.k && this.duel.s.pending.k === 'battle' && !this.live) this.openLive(m.k);
        return;
    }
  }

  /**
   * 상대의 기록(acts) 뒤로 내가 더 이어 둔 결정: 연결이 끊긴 줄 모르고 방장으로 넣은 것이다. 모두 내 차례에 내가 정한 것이면 다시 요청한다.
   * 상대 차례 · 전투가 섞였으면 빈 목록 — 상대 없이 나아간 것이라 남아 있던 상대의 기록이 맞다 (손 놓은 상대와 싸워 이긴 전투를 들고 올 수 없게)
   */
  private unsent(acts: unknown): DuelAct[] {
    const mine = this.duel.acts;
    if (!Array.isArray(acts) || acts.length >= mine.length || !acts.every((a, i) => JSON.stringify(a) === JSON.stringify(mine[i]))) return [];
    const d = new Duel(this.duel.setup);
    for (let i = 0; i < mine.length; i++) {
      if (i >= acts.length && d.actor !== this.me) return [];
      d.act(mine[i]);
    }
    return mine.slice(acts.length);
  }

  private sendSync(): void {
    const at = this.o.enteredAt?.();
    this.o.send({ t: 'sync', g: this.gameId, acts: this.duel.acts, el: Math.max(0, this.o.now() - this.since), ...(at === undefined ? {} : { at }) });
  }

  private need(): void {
    const t = this.o.now();
    if (t - this.lastNeed < 500) return;
    this.lastNeed = t;
    this.o.send({ t: 'need', g: this.gameId, have: this.k });
  }

  /**
   * 방장의 전체 기록을 받아들인다 (같은 앞부분이면 뒤만, 다르면 처음부터). el = 지금 결정이 시작된 지 (남은 시간 맞추기).
   * silent = 늘 처음부터 다시 만들고 알리지 않는다 (부른 쪽이 한 번 알린다). 받아들이지 못했으면 false
   */
  private adopt(acts: unknown, el?: unknown, silent = false): boolean {
    if (!Array.isArray(acts)) return false;
    const mine = this.duel.acts;
    const same = mine.length <= acts.length && mine.every((a, i) => JSON.stringify(a) === JSON.stringify(acts[i]));
    const fixSince = () => {
      if (typeof el === 'number' && Number.isFinite(el) && el >= 0 && el < 3_600_000 && this.duel.acts.length === acts.length) this.since = this.o.now() - el;
    };
    if (same && !silent) {
      for (let i = mine.length; i < acts.length; i++) if (!this.apply(acts[i] as DuelAct)) return false;
      fixSince();
      return true;
    }
    const d = new Duel(this.duel.setup);
    try {
      for (const a of acts) d.act(a as DuelAct);
    } catch {
      return false;
    }
    this.duel = d;
    this.sinceKey = '';
    this.mark();
    fixSince();
    if (!silent) this.fns.forEach((f) => f(null));
    return true;
  }

  private openLive(k: number): void {
    this.live = { k };
    this.battleFns.forEach((f) => f(k));
  }

  /** 방장: 전체 기록을 다시 알린다 (판이 끝났을 때 손님이 마지막 결정을 놓쳤을 수 있다) */
  resendAll(): void {
    if (this.host) this.sendSync();
  }

  /** 손님 일: 답이 없는 결정 다시 보내기 · 몇 초마다 번호 묻기 (마지막 결정을 놓쳐도 끝을 받는다) */
  private guestTick(): void {
    const now = this.o.now();
    if (this.rejoining) {
      // 다시 들어옴: 전체 기록을 받을 때까지 자주 묻는다 (판이 이미 끝났어도 상대가 끝난 기록으로 답한다)
      if (now - this.lastPoll >= REJOIN_POLL_MS) {
        this.lastPoll = now;
        this.o.send({ t: 'need', g: this.gameId, have: this.k, re: true, ...(this.kept ? { kept: true } : {}) });
      }
      return;
    }
    if (this.duel.over) return;
    const f = this.inflight;
    if (f && (this.k === f.n || f.a[0] === 'q') && now - f.at >= REQ_RESEND_MS) {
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
      // 손님이 열림 알림을 놓쳤을 수 있다 (다시 들어온 손님도): 가끔 다시 알린다
      if (now - this.lastBgo >= 2000) {
        this.lastBgo = now;
        this.o.send({ t: 'bgo', g: this.gameId, k: this.live.k });
      }
    } else if (p.k === 'battle') {
      // 고르기 없이 바로 실시간 전투
      this.lastBgo = now;
      this.o.send({ t: 'bgo', g: this.gameId, k: this.k });
      this.openLive(this.k);
    }
  }
}
