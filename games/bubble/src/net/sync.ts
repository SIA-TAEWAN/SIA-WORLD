/**
 * 둘이 하기 동기화 (순수 모듈: 화면 · 통신을 모른다 — tests/sync.test.ts).
 *
 * 방식: 방장 기기가 엔진을 60틱으로 돌리고(권한), 손님 기기에는 상태 대신 **방장이 틱마다 쓴 입력**을 보낸다.
 * 엔진은 정수만 쓰는 결정적 엔진이라(서버도 같은 기록으로 같은 결과를 낸다) 손님 기기도 같은 seed 에서 같은 입력을 돌리면
 * 방장과 똑같은 상태가 된다 → 메시지가 아주 작고(입력 줄), 소리 · 연출도 방장과 똑같이 나온다.
 *
 *  - 손님 → 방장 'gi' { q, l }: 손님 기기의 로컬 틱 번호 q (마지막) 와 그 앞 틱들의 입력 (줄임 글자 l). 3틱마다.
 *  - 방장 GuestInputQueue: 받은 손님 입력을 틱 하나에 하나씩 꺼낸다. 비었으면 마지막 값을 이어 쓰고(손을 떼지 않은 것),
 *    STALE_MS 넘게 소식이 없으면 0 (탭을 내렸거나 끊김 — 한쪽으로 계속 걷지 않게). 너무 밀리면(QUEUE_MAX) 앞을 버리되
 *    거품 · 점프 누름은 다음 값에 합친다. 방장이 실제로 쓴 값이 기록(LogWriter)에 들어가므로 서버 다시 돌리기와 언제나 같다.
 *  - 방장 → 손님 'in' { k, l, q, h? }: 틱 k 부터 쓴 입력(1P | 2P<<4) 줄, 그 마지막 틱에 쓴 손님 q, HASH_EVERY 틱마다 상태 지문 h.
 *  - 손님 GuestFeed: 받은 줄을 틱 번호대로 쌓는다. 앞 메시지를 놓쳐 틈이 생기면 'gap' → 'need' 로 전체 상태를 달라고 한다.
 *  - 손님 내 캐릭터 예측(predict): 확정 상태를 복사해, 방장이 아직 쓰지 않은 내 입력(q 다음)을 먼저 돌려 본 내 캐릭터만 그린다.
 *  - 손님 재생 속도(Playout): 받은 줄을 '완충'만큼 늦게 튼다. 완충 목표는 도착 흔들림(지터)을 재서 정하고(6~14틱),
 *    멈췄다 몰아 돌리지 않게 재생 속도를 0.9~1.1배로 살살 바꿔 목표에 맞춘다. 많이 밀렸을 때만 2배 · 4배(프레임당 틱 수 상한).
 */
import { INPUT, INPUT_BITS, INPUT_MASK, hashState, isOver, step, type Bubble, type GameEvent, type GameState, type Player } from '../rules.ts';

/** 방장이 입력 줄을 보내는 간격 (틱) — 초당 15번 (realtime eventsPerSecond 20 안에 여유) */
export const BATCH_TICKS = 4;
/** 손님이 입력을 보내는 간격 (틱) */
export const GUEST_BATCH = 4;
/** 상태 지문을 함께 보내는 간격 (틱) */
export const HASH_EVERY = 120;
/** 손님 입력 소식이 이만큼 없으면 0 으로 본다 (ms) */
export const STALE_MS = 500;
/** 방장 쪽 손님 입력 줄이 이보다 길면 앞을 버린다 (틱) */
export const QUEUE_MAX = 8;
/** 예측으로 앞서 돌리는 최대 틱 (직접 연결 ≈ 10~20틱, 시드니 서버를 거치면 40~60틱) */
export const PREDICT_MAX = 90;
/** 거품 · 점프: 버려지는 값에서도 누름은 살린다 */
const PRESS = INPUT.JUMP | INPUT.FIRE;

// ---------------- 줄임 글자 ----------------

/** 틱마다 값 → "<값 36진수>:<틱 수 36진수>" 를 ',' 로 (기록 replay.ts 와 같은 모양) */
export function encodeRuns(values: readonly number[]): string {
  const out: string[] = [];
  let v = -1, n = 0;
  for (const x of values) {
    if (x === v) { n++; continue; }
    if (n) out.push(`${v.toString(36)}:${n.toString(36)}`);
    v = x; n = 1;
  }
  if (n) out.push(`${v.toString(36)}:${n.toString(36)}`);
  return out.join(',');
}

/** 줄임 글자 → 값 배열. 모양이 틀리거나 값이 maxV 를 넘거나 maxTicks 보다 길면 null */
export function decodeRuns(s: unknown, maxV: number, maxTicks: number): number[] | null {
  if (typeof s !== 'string' || s.length > 4000) return null;
  if (s === '') return [];
  const out: number[] = [];
  for (const part of s.split(',')) {
    const m = /^([0-9a-z]{1,3}):([0-9a-z]{1,4})$/.exec(part);
    if (!m) return null;
    const v = parseInt(m[1], 36), n = parseInt(m[2], 36);
    if (!(v >= 0 && v <= maxV && n >= 1) || out.length + n > maxTicks) return null;
    for (let i = 0; i < n; i++) out.push(v);
  }
  return out;
}

export const combine2 = (a: number, b: number) => (a & INPUT_MASK) | ((b & INPUT_MASK) << INPUT_BITS);
export const split2 = (v: number): [number, number] => [v & INPUT_MASK, (v >> INPUT_BITS) & INPUT_MASK];
const MAX2 = (1 << (INPUT_BITS * 2)) - 1;

/** 지문 (틱마다 바뀌는 events 는 빼고) */
export const syncHash = (s: GameState) => hashState({ ...s, events: [] });

// ---------------- 메시지 ----------------

export interface GuestInputMsg { t: 'gi'; r: string; q: number; l: string }
export interface HostInputMsg { t: 'in'; r: string; k: number; l: string; q: number; h?: string }
export interface FullMsg { t: 'full'; r: string; n: number; s: GameState }

const int = (v: unknown, max = 1e9): v is number => typeof v === 'number' && Number.isInteger(v) && v >= -1 && v <= max;

export function readGuestInput(m: unknown, run: string): { q: number; values: number[] } | null {
  const v = m as Partial<GuestInputMsg> | null;
  if (!v || v.t !== 'gi' || v.r !== run || !int(v.q)) return null;
  const values = decodeRuns(v.l, INPUT_MASK, 60);
  return values ? { q: v.q, values } : null;
}

export function readHostInput(m: unknown, run: string): { k: number; values: number[]; q: number; h: string | null } | null {
  const v = m as Partial<HostInputMsg> | null;
  if (!v || v.t !== 'in' || v.r !== run || !int(v.k) || v.k < 0 || !int(v.q)) return null;
  const values = decodeRuns(v.l, MAX2, 600);
  if (!values || !values.length) return null;
  return { k: v.k, values, q: v.q, h: typeof v.h === 'string' && /^[0-9a-f]{8}$/.test(v.h) ? v.h : null };
}

/** 전체 상태 메시지 (같은 판 · 모양이 맞는 것만) */
export function readFull(m: unknown, run: string, players: number): { n: number; s: GameState } | null {
  const v = m as Partial<FullMsg> | null;
  if (!v || v.t !== 'full' || v.r !== run || !int(v.n) || v.n < 0) return null;
  const s = v.s as GameState | undefined;
  if (!s || typeof s !== 'object' || !Array.isArray(s.players) || s.players.length !== players || !Array.isArray(s.bubbles) || !Array.isArray(s.enemies)) return null;
  return { n: v.n, s };
}

// ---------------- 방장: 손님 입력 받기 ----------------

export class GuestInputQueue {
  private queue: { v: number; q: number }[] = [];
  /** 받은 마지막 q */
  private lastQ = -1;
  private last = 0;
  private lastAt = -Infinity;
  /** 마지막으로 쓴 손님 q (-1 = 아직 없음) */
  usedQ = -1;
  /** 끊긴 손님: 이 판 끝까지 0 */
  dropped = false;

  push(q: number, values: readonly number[], now: number) {
    if (this.dropped) return;
    this.lastAt = now;
    const first = q - values.length + 1;
    for (let i = 0; i < values.length; i++) {
      const qq = first + i;
      if (qq <= this.lastQ) continue;
      this.queue.push({ v: values[i] & INPUT_MASK, q: qq });
      this.lastQ = qq;
    }
    while (this.queue.length > QUEUE_MAX) {
      const a = this.queue.shift()!;
      this.queue[0].v |= a.v & PRESS;
    }
  }

  /** 이번 틱에 쓸 손님 입력 */
  next(now: number): number {
    if (this.dropped) return 0;
    const a = this.queue.shift();
    if (a) { this.last = a.v; this.usedQ = a.q; return a.v; }
    if (now - this.lastAt > STALE_MS) this.last = 0;
    return this.last;
  }

  /** 판 시작: 아직 소식이 없어도 지금부터 센다 */
  touch(now: number) { this.lastAt = now; }

  /** 마지막 소식 뒤 지난 시간 (ms) */
  silentMs(now: number) { return now - this.lastAt; }
  get size() { return this.queue.length; }
}

// ---------------- 방장: 쓴 입력 줄 보내기 ----------------

export class HostFeed {
  private vals: number[] = [];
  private start = 0;
  /**
   * 틱 하나 (idx = 0부터 센 틱 번호, v = 1P | 2P<<4, q = 이 틱에 쓴 손님 q, s = 이 틱을 돈 뒤 상태).
   * 보낼 때가 되면 메시지를 돌려준다.
   */
  add(run: string, idx: number, v: number, q: number, s: GameState, force = false): HostInputMsg | null {
    if (!this.vals.length) this.start = idx;
    this.vals.push(v & MAX2);
    const hashTick = (idx + 1) % HASH_EVERY === 0;
    if (this.vals.length < BATCH_TICKS && !hashTick && !force && !isOver(s)) return null;
    const msg: HostInputMsg = { t: 'in', r: run, k: this.start, l: encodeRuns(this.vals), q };
    if (hashTick) msg.h = syncHash(s);
    this.vals = [];
    return msg;
  }
  /** 쌓인 것을 지금 보낸다 (전체 상태를 보내기 전에) */
  flush(run: string, q: number): HostInputMsg | null {
    if (!this.vals.length) return null;
    const msg: HostInputMsg = { t: 'in', r: run, k: this.start, l: encodeRuns(this.vals), q };
    this.vals = [];
    return msg;
  }
}

// ---------------- 손님: 받은 입력 줄 ----------------

export class GuestFeed {
  private vals: number[] = [];
  /** vals[0] 의 틱 번호 */
  private head = 0;
  /** 틱 번호 → 그 틱(을 돈 뒤)의 지문 · 그 틱에 쓴 내 q */
  private hashes = new Map<number, string>();
  private qs = new Map<number, number>();
  /** 앞 메시지를 놓쳤다 (전체 상태를 기다린다) */
  gap = false;

  /** 다음에 받아야 할 틱 번호 */
  get expected() { return this.head + this.vals.length; }
  get size() { return this.vals.length; }

  push(m: { k: number; values: readonly number[]; q: number; h: string | null }): 'ok' | 'old' | 'gap' {
    if (this.gap) return 'gap';
    const exp = this.expected;
    if (m.k > exp) { this.gap = true; return 'gap'; }
    const skip = exp - m.k;
    if (skip >= m.values.length) return 'old';
    for (let i = skip; i < m.values.length; i++) this.vals.push(m.values[i]);
    const lastIdx = m.k + m.values.length - 1;
    this.qs.set(lastIdx, m.q);
    if (m.h) this.hashes.set(lastIdx, m.h);
    return 'ok';
  }

  /** 다음 틱 입력 [1P, 2P] (없으면 null) — 그 틱 번호도 */
  take(): { idx: number; inputs: [number, number] } | null {
    if (!this.vals.length) return null;
    const idx = this.head++;
    return { idx, inputs: split2(this.vals.shift()!) };
  }

  /** 틱 idx 를 돈 뒤 확인할 지문 · 그 틱의 q (한 번 꺼내면 지운다) */
  hashAt(idx: number) { const h = this.hashes.get(idx) ?? null; this.hashes.delete(idx); return h; }
  qAt(idx: number) { const q = this.qs.get(idx); this.qs.delete(idx); return q ?? null; }

  /** 전체 상태로 갈아 끼운 뒤: n 틱부터 다시 받는다 */
  reset(n: number) {
    this.vals = [];
    this.head = n;
    this.hashes.clear();
    this.qs.clear();
    this.gap = false;
  }
}

// ---------------- 손님: 재생 속도 (적응형 완충) ----------------

export const PLAYOUT = {
  /** 완충 목표 (틱) 범위 · 처음 값 */
  min: 6, max: 14, start: 8,
  /** 도착 흔들림을 재는 창 (ms) */
  windowMs: 4000,
  /** 줄이 비어 멈췄을 때 목표에 더하는 틱 (최대 extraMax) · 그것이 1틱씩 줄어드는 간격 (ms) */
  underrunAdd: 2, extraMax: 6, extraDecayMs: 5000,
  /** 쌓인 양을 고르게 보는 시간 상수 (ms) — 4틱 묶음의 톱니 모양을 지운다 */
  levelMs: 300,
  /** 목표와 1틱 차이마다 속도 조절 · 살살 조절 한도 (±) */
  gain: 0.025, fine: 0.1,
} as const;

/**
 * 손님 재생 속도: arrive(받은 시각, 묶음 마지막 틱 번호) · rate(지금 쌓인 틱 수, 프레임 ms) → 이번 프레임 재생 배속.
 * 목표 = 최근 도착 흔들림(가장 이른 도착 대비 두 번째로 늦은 도착 — 한 번 튄 것은 빼고) + 4틱 (묶음 반 + 여유),
 * 줄이 비어 멈출 때마다 +2 (5초마다 1씩 빠진다).
 */
export class Playout {
  target: number = PLAYOUT.start;
  /** 고르게 본 쌓인 양 (틱) */
  level = -1;
  /** 줄이 비어 멈춘 횟수 */
  underruns = 0;
  private offs: { t: number; off: number }[] = [];
  private extra = 0;
  private extraAt = 0;
  private dry = false;

  /** 방장 입력 묶음이 도착했다 (t = ms, last = 그 묶음 마지막 틱 번호) */
  arrive(t: number, last: number) {
    this.offs.push({ t, off: t - last * (1000 / 60) });
    while (this.offs.length > 2 && this.offs[0].t < t - PLAYOUT.windowMs) this.offs.shift();
    this.retarget(t);
  }

  /** 줄이 비어 재생이 멈췄다 (한 번 멈춘 동안 한 번만 센다) */
  starve(t: number) {
    if (this.dry) return;
    this.dry = true;
    this.underruns++;
    this.extra = Math.min(PLAYOUT.extraMax, this.extra + PLAYOUT.underrunAdd);
    this.extraAt = t;
    this.retarget(t);
  }

  /** 전체 상태로 갈아 끼웠다: 쌓인 양 다시 재기 */
  reset() { this.level = -1; this.dry = false; }

  /** 이번 프레임 재생 배속 (size = 지금 쌓인 틱 수) */
  rate(size: number, dtMs: number, t: number): number {
    if (size > 0) this.dry = false;
    if (this.extra > 0 && t - this.extraAt > PLAYOUT.extraDecayMs) { this.extra--; this.extraAt = t; this.retarget(t); }
    const k = 1 - Math.exp(-Math.max(dtMs, 0) / PLAYOUT.levelMs);
    this.level = this.level < 0 ? size : this.level + (size - this.level) * k;
    const err = this.level - this.target;
    // 아주 많이 밀림 (숨긴 탭에서 돌아옴 · 긴 끊김 뒤): 빨리, 그래도 프레임당 몇 틱으로 끊어서
    if (size > 240) return 8;
    if (size > this.target + 60) return 4;
    if (err > 8) return Math.min(2, 1 + PLAYOUT.fine + (err - 8) * 0.1);
    return 1 + Math.max(-PLAYOUT.fine, Math.min(PLAYOUT.fine, err * PLAYOUT.gain));
  }

  private retarget(_t: number) {
    const o = this.offs.map((a) => a.off).sort((a, b) => a - b);
    let jitter = 0;
    if (o.length >= 2) jitter = (o[Math.max(0, o.length - (o.length >= 8 ? 2 : 1))] - o[0]) / (1000 / 60);
    const want = Math.ceil(jitter - 0.05) + 4 + this.extra;
    this.target = Math.max(PLAYOUT.min, Math.min(PLAYOUT.max, want));
  }
}

// ---------------- 손님: 내 입력 · 예측 ----------------

/** 손님 기기의 로컬 틱마다 내 입력. q = 0부터. 보낼 묶음과 예측용 최근 기록 */
export class GuestInputs {
  q = -1;
  private hist: number[] = [];
  private histStart = 0;
  private batch: number[] = [];

  /** 로컬 틱 하나: 내 입력 v. 보낼 때가 되면 메시지 몸 { q, l } */
  add(v: number): { q: number; l: string } | null {
    this.q++;
    v &= INPUT_MASK;
    this.hist.push(v);
    if (this.hist.length > 240) { this.hist.splice(0, 60); this.histStart += 60; }
    this.batch.push(v);
    if (this.batch.length < GUEST_BATCH) return null;
    const out = { q: this.q, l: encodeRuns(this.batch) };
    this.batch = [];
    return out;
  }

  /** q 다음부터 지금까지 내 입력 (방장이 아직 안 쓴 것), 최대 PREDICT_MAX 개 */
  after(q: number): number[] {
    const from = Math.max(q + 1 - this.histStart, 0, this.hist.length - PREDICT_MAX);
    return this.hist.slice(from);
  }
}

/**
 * 내 캐릭터 예측: 확정 상태 s 를 복사해 me 자리에 내 입력(mine)을, 다른 자리에 상대 마지막 입력(other)을 넣어 돌린 뒤 내 캐릭터.
 * 판이 끝났거나 내가 없으면 null.
 */
export function predict(s: GameState, me: number, other: number, mine: readonly number[]): Player | null {
  return predictTick(s, me, other, mine)?.p ?? null;
}

/** 예측해서 그릴 것: 내 거품 (가둔 요괴째) · 예측에서도 살아 있는 요괴 id (예측에서 갇히거나 죽은 요괴는 확정 판에서도 감춘다) */
export interface PredView { round: number; bubbles: Bubble[]; enemyIds: Set<number> }

/** 내 사건으로 손님 기기에서 바로 내는 것 (소리 · 자세) */
const LOCAL_EVENTS = new Set(['fire', 'jump', 'trap']);

/**
 * predict + 마지막(= 지금 내 틱) 틱에 난 내 사건 (거품 쏘기 · 점프 · 가두기 — 손님 기기에서 바로 소리 · 자세)
 * + 그릴 것(view: 판이 진행 중이고 확정 판과 같은 라운드일 때만).
 */
export function predictTick(s: GameState, me: number, other: number, mine: readonly number[]): { p: Player; events: GameEvent[]; view: PredView | null } | null {
  if (!mine.length || isOver(s) || !s.players[me]) return null;
  const c = structuredClone(s);
  const inp = [0, 0];
  for (const v of mine) {
    inp[me] = v;
    inp[1 - me] = other;
    step(c, inp);
    if (isOver(c)) break;
  }
  const view = c.phase === 'play' && s.phase === 'play' && c.round === s.round
    ? { round: c.round, bubbles: c.bubbles.filter((b) => b.owner === me), enemyIds: new Set(c.enemies.map((e) => e.id)) }
    : null;
  return { p: c.players[me], events: c.events.filter((e) => LOCAL_EVENTS.has(e.t) && 'p' in e && e.p === me), view };
}
