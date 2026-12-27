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
 *  - 손님 화면 = 예측한 판 전체(predictAll, 되감아 다시 돌리기): 받은 줄은 오는 대로 바로 확정 상태에 돌리고(완충 없음),
 *    그 확정 상태를 복사해 방장이 아직 쓰지 않은 내 입력(q 다음)과 상대의 마지막 입력으로 '지금'까지 앞질러 돌린 판을 그린다.
 *    내 조작은 내 기기에서 혼자 할 때처럼 바로 보이고, 상대 입력이 예측과 달랐던 것만 확정이 올 때 고쳐진다.
 *  - 상대(방장) 캐릭터만은 예측하지 않는다: 확정된 틱의 실제 위치를 조금 늦춰 고르게 틀어 준다 (RemoteTrack).
 *    마지막 입력이 이어진다고 앞질러 그리면 방향을 바꾸거나 멈추거나 뛸 때마다 틀린 자리에서 끌려와 끊겨 보인다.
 *  - 직접 연결(WebRTC)일 때는 묶지 않고 틱마다 보낸다(batch 1) — 서버를 거칠 때만 초당 20번 한도 때문에 4틱씩.
 */
import { H, INPUT, INPUT_BITS, INPUT_MASK, TPS, hashState, isOver, step, type GameEvent, type GameState, type Player } from '../rules.ts';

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
/** 방장 쪽 손님 입력 줄: 이 틱 수 동안 줄이 DRAIN_KEEP 보다 길기만 했으면 하나 건너뛴다 (밀린 줄 줄이기) */
export const DRAIN_TICKS = 12;
/** 서버를 거칠 때 (4틱 묶음 · 40~150 ms 들쭉날쭉): 2초 */
export const DRAIN_TICKS_SLOW = 120;
/** 일찍 닿은 거품 누름을 미뤄 주는 최대 틱 (줄이 한 번에 당겨질 수 있는 만큼 ≈ QUEUE_MAX) */
export const FIRE_HOLD = 8;
export const DRAIN_KEEP = 2; // 꺼내기 전 길이 — 여유 한 개는 남긴다 (조금 늦게 와도 빈 줄이 되지 않게)
/** 예측으로 앞서 돌리는 최대 틱 (직접 연결 ≈ 5~15틱, 시드니 서버를 거치던 때 40~60틱 — 서울로 옮긴 뒤엔 더 짧다). 넘으면 손님 화면이 거기서 기다린다 */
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

/** 상태 덩어리를 살피는 깊이 (이보다 깊은 값은 버린다) */
const DEFANG_DEPTH = 40;

/**
 * 상대 기기가 보낸 상태 덩어리를 화면에 쓰기 전에: 그 안의 글자에서 HTML 을 만들 수 있는 문자(< > " ' `)를 뺀다 (그런 이름의 칸은 지운다).
 * 숫자 자리에 글자를 넣어 보내면 결과 창 · HUD 의 innerHTML 로 그대로 들어가 상대 화면에서 스크립트가 돌 수 있었다 (2026-12-16 보안 검사).
 * 제대로 된 상태의 글자는 id · 판 줄('#', '.')뿐이라 바뀌는 것이 없다 → 규칙 결과 · 해시는 그대로. 같은 객체를 고쳐 돌려준다.
 */
export function defang<T>(v: T, depth = 0): T {
  if (typeof v === 'string') return v.replace(/[<>"'`]/g, '') as unknown as T;
  if (v && typeof v === 'object') {
    // 제대로 된 상태는 몇 겹뿐이다. 한도보다 깊은 것은 살피지 않은 채로 돌려주지 않고 버린다
    if (depth >= DEFANG_DEPTH) return null as unknown as T;
    const o = v as unknown as Record<string, unknown>;
    for (const k of Object.keys(o)) {
      if (/[<>"'`]/.test(k)) {
        delete o[k];
        continue;
      }
      const x = o[k];
      if (typeof x === 'string' || (x && typeof x === 'object')) o[k] = defang(x, depth + 1);
    }
  }
  return v;
}

/** 전체 상태 메시지 (같은 판 · 모양이 맞는 것만) */
export function readFull(m: unknown, run: string, players: number): { n: number; s: GameState } | null {
  const v = m as Partial<FullMsg> | null;
  if (!v || v.t !== 'full' || v.r !== run || !int(v.n) || v.n < 0) return null;
  const s = v.s as GameState | undefined;
  if (!s || typeof s !== 'object' || !Array.isArray(s.players) || s.players.length !== players || !Array.isArray(s.bubbles) || !Array.isArray(s.enemies)) return null;
  return { n: v.n, s: defang(s) };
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
  /** 최근 틱 동안 줄이 가장 짧았을 때의 길이 · 센 틱 수 · 건너뛴 입력 수 (확인용) */
  private low = Infinity;
  private lowTicks = 0;
  drained = 0;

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
  next(now: number, fast = true): number {
    if (this.dropped) return 0;
    // 밀린 줄 줄이기: 손님과 방장은 같은 빠르기로 넣고 꺼내므로, 한 번 몰려와 쌓인 줄은 저절로 줄지 않는다 (QUEUE_MAX 까지 차서
    // 손님 입력이 늘 0.1초쯤 늦게 쓰였고, 그만큼 손님 화면이 길게 앞질러 예측해 자주 고쳐졌다). 최근 DRAIN_TICKS 틱 동안 줄이
    // 한 번도 DRAIN_KEEP 아래로 내려가지 않았으면 남는 것이므로 하나를 건너뛴다 (거품 · 점프 누름은 다음 값에 합친다).
    // 들쭉날쭉 와서 줄이 바닥까지 내려가는 동안에는 건드리지 않는다 — 그만큼은 필요한 여유다. 서버를 거칠 때(fast 아님)는
    // 늦게 오는 묶음이 흔하므로 훨씬 길게(2초) 지켜본 뒤에만 줄인다.
    this.low = Math.min(this.low, this.queue.length);
    if (++this.lowTicks >= (fast ? DRAIN_TICKS : DRAIN_TICKS_SLOW)) {
      let wait = false;
      if (this.low > DRAIN_KEEP && this.queue.length > 1) {
        const a = this.queue[0], b = this.queue[1];
        // 누름 사이의 뗌(JUMP · 0 · JUMP 의 0)을 건너뛰면 두 누름이 이어 붙어 둘째가 사라진다 → 다음 틱에 다시 본다
        if (this.last & b.v & ~a.v & PRESS) wait = true;
        else { this.queue.shift(); b.v |= a.v & PRESS; this.drained++; }
      }
      if (!wait) { this.low = Infinity; this.lowTicks = 0; }
    }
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

/**
 * 손님(2P) 거품 누름 미루기 — 방장이 실제로 쓸 값과 다음 틱으로 넘길 누름. 손님은 다시 쏠 수 있는 바로 그 틱에 누름을 보내는데,
 * 줄이 당겨져(밀린 줄 줄이기 · 넘쳐서 버림) 몇 틱 일찍 닿으면 엔진이 그 누름을 버려 한 발이 통째로 빠진다.
 * 쏠 수 있는 틱까지(최대 FIRE_HOLD) 미뤄 준다. 손님 예측(predictAll)도 같은 규칙을 써야 화면이 방장과 같다.
 * hold = { carry: 넘긴 누름, n: 이어서 미룬 틱 수 } 를 고쳐 쓴다.
 */
export function holdFire(s: GameState, pi: number, v: number, hold: { carry: number; n: number }): number {
  v |= hold.carry;
  hold.carry = 0;
  const p = s.players[pi];
  if (v & INPUT.FIRE && p && s.phase !== 'intro' && p.mode === 'play' && !p.carried && !(p.prev & INPUT.FIRE)
    && p.fireCd > 1 && p.fireCd <= FIRE_HOLD + 1 && hold.n < FIRE_HOLD) {
    hold.carry = INPUT.FIRE; hold.n++;
    return v & ~INPUT.FIRE;
  }
  hold.n = 0;
  return v;
}

// ---------------- 방장: 쓴 입력 줄 보내기 ----------------

export class HostFeed {
  private vals: number[] = [];
  private start = 0;
  /**
   * 틱 하나 (idx = 0부터 센 틱 번호, v = 1P | 2P<<4, q = 이 틱에 쓴 손님 q, s = 이 틱을 돈 뒤 상태).
   * 보낼 때가 되면 메시지를 돌려준다.
   */
  add(run: string, idx: number, v: number, q: number, s: GameState, force = false, batch = BATCH_TICKS): HostInputMsg | null {
    if (!this.vals.length) this.start = idx;
    this.vals.push(v & MAX2);
    const hashTick = (idx + 1) % HASH_EVERY === 0;
    if (this.vals.length < batch && !hashTick && !force && !isOver(s)) return null;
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

// ---------------- 손님: 내 입력 · 예측 ----------------

/** 손님 기기의 로컬 틱마다 내 입력. q = 0부터. 보낼 묶음과 예측용 최근 기록 */
export class GuestInputs {
  q = -1;
  private hist: number[] = [];
  private histStart = 0;
  private batch: number[] = [];

  /** 로컬 틱 하나: 내 입력 v. 보낼 때가 되면 메시지 몸 { q, l } */
  add(v: number, batch = GUEST_BATCH): { q: number; l: string } | null {
    this.q++;
    v &= INPUT_MASK;
    this.hist.push(v);
    if (this.hist.length > 240) { this.hist.splice(0, 60); this.histStart += 60; }
    this.batch.push(v);
    if (this.batch.length < batch) return null;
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

/** 예측한 판 한 틱: 틱 번호(확정 n 다음부터 1, 2, …를 더한 값)와 그 틱의 사건 */
export interface PredStep { n: number; events: GameEvent[] }

/**
 * 손님 화면에 그릴 판: 확정 상태 s (n 틱까지 돈 것)를 복사해 me 자리에 내 입력(mine)을, 다른 자리에 상대 마지막 입력(other)을
 * 넣어 앞질러 돌린 판 전체 + 틱마다 난 사건. 판이 끝나면 거기서 멈춘다. mine 이 비면 확정 상태 그대로(복사).
 */
export function predictAll(s: GameState, n: number, me: number, other: number, mine: readonly number[]): { s: GameState; steps: PredStep[] } {
  const c = structuredClone(s);
  const steps: PredStep[] = [];
  if (isOver(c) || !c.players[me]) return { s: c, steps };
  const inp = c.players.map(() => 0);
  const k = Math.min(mine.length, PREDICT_MAX);
  // 방장이 손님(2P) 거품 누름을 미뤄 주는 규칙을 똑같이 (방장이 넘겨 둔 누름은 알 수 없어 0 에서 시작)
  const hold = { carry: 0, n: 0 };
  for (let i = 0; i < k; i++) {
    inp[me] = me === 1 ? holdFire(c, 1, mine[i], hold) : mine[i];
    if (inp.length > 1) inp[1 - me] = other;
    step(c, inp);
    steps.push({ n: n + i + 1, events: c.events.slice() });
    if (isOver(c)) break;
  }
  return { s: c, steps };
}

// ---------------- 손님: 상대(방장) 캐릭터 틀어 주기 ----------------

const TICK_MS = 1000 / TPS;
/**
 * 상대 캐릭터 재생: 도착 시각을 보는 창(ms) · 여유(틱) · 늦추는 폭(틱) · 따라잡는 빠르기 · 이보다 벌어지면 바로 옮김(틱) ·
 * pick = 창 안 늦음 중 이 백분위까지 기다린다 (창에 100개 넘게 있어야 맨 위 몇 개를 넘긴다 — 직접 연결은 초당 60개, 서버 경유는 15개라 거의 최대) ·
 * brake · quiet · floor = 방장 소식이 평소 도착 간격의 quiet 배(최소 2틱)보다 오래 끊긴 동안, 받아 둔 틱이 brake 보다 적게 남으면
 * 남은 만큼에 비례해 재생을 늦춘다(최저 floor 배). 소식이 제때 오는 동안에는 늦추지 않는다 (서버 경유 4틱 묶음에서 출렁이지 않게).
 * (2026-12-08: 창 안 '가장 늦은 것'에 맞추던 것을 99 % 로 · 미리 늦추기 추가 — 실기기 직접 연결에서 몇 초마다 한 번 0.15~0.2초씩
 *  밀려 오는 것 하나 때문에 8초 내내 12~16틱 늦게 보였다. 모의 망에서 ≈ 12.3 → 6.9틱, 4프레임 넘는 멈춤 분당 1.6 → 0.6번.)
 */
export const REMOTE = Object.freeze({ window: 8000, margin: 2, min: 2, max: 16, rate: 0.15, snap: 30, pick: 0.99, brake: 6, quiet: 1.5, floor: 0.1 });
export type RemoteCfg = Readonly<Record<keyof typeof REMOTE, number>>;

/**
 * 확정된 틱마다 상대 캐릭터를 받아 두고(push), 화면이 그릴 때(sample) 일정한 빠르기로 틀어 준다.
 * 틱 n 이 도착한 시각 − n × 틱 길이 = 그 틱의 '늦음'. 최근 창에서 거의 가장 늦었던 만큼(pick, +여유) 늦춰 틀면
 * 묶음으로 오거나 들쭉날쭉 와도 그릴 틱이 거의 늘 와 있다. 늦춤이 바뀌면 재생 빠르기를 ±15 % 안에서 조절해 따라간다.
 * 드물게 그보다 늦게 오면 미리 천천히 틀어(brake) 딱 멈추는 대신 잠깐 느려진다.
 */
export class RemoteTrack {
  private snaps: Player[] = [];
  /** snaps[0] 의 틱 번호 */
  private head = 0;
  /** 지금 그리는 틱 (소수) */
  private pt = NaN;
  private lastMs = 0;
  private offs: { at: number; off: number }[] = [];
  /** offs 의 가장 이른 늦음 · pick 백분위 늦음 (offs 가 바뀔 때만 다시 센다) */
  private lo = 0;
  private hi = 0;
  private dirty = true;
  /** 묶음 도착 간격 평균 (ms) */
  private gapAvg = 0;

  get newest() { return this.head + this.snaps.length - 1; }
  /** 지금 그리는 틱 (확인용) */
  get playing() { return this.pt; }
  /** 늦추기로 한 폭 · 실제로 늦게 그리고 있는 폭 (틱, 미리 늦추기까지 포함) · 그릴 틱이 아직 안 와서 멈춘 횟수 (확인용) */
  delay = 0;
  lag = 0;
  stalls = 0;
  private dry = false;

  constructor(private cfg: RemoteCfg = REMOTE) {}

  reset() { this.snaps = []; this.offs = []; this.pt = NaN; this.dirty = true; this.gapAvg = 0; }

  /** 틱 n 을 돈 뒤의 상대. now = 이 틱이 도착한(돌린) 시각 — 한 번에 여러 틱이 오면 같은 값 */
  push(n: number, p: Player, now: number) {
    if (this.snaps.length && n !== this.newest + 1) this.reset();
    if (!this.snaps.length) this.head = n;
    this.snaps.push({ ...p });
    // 한 묶음에서는 첫 틱이 가장 늦게 온 셈이다
    const last = this.offs[this.offs.length - 1];
    if (!last || last.at !== now) {
      if (last) this.gapAvg = this.gapAvg ? this.gapAvg * 0.9 + (now - last.at) * 0.1 : now - last.at;
      this.offs.push({ at: now, off: now - n * TICK_MS });
      this.dirty = true;
    }
  }

  private measure() {
    const xs = this.offs.map((o) => o.off).sort((a, b) => a - b);
    this.lo = xs[0];
    this.hi = xs[Math.min(xs.length - 1, Math.floor(xs.length * this.cfg.pick))];
    this.dirty = false;
  }

  /** 지금 그릴 상대 (아직 받은 것이 없으면 null) */
  sample(now: number): Player | null {
    if (!this.snaps.length) return null;
    const R = this.cfg;
    while (this.offs.length > 1 && now - this.offs[0].at > R.window) { this.offs.shift(); this.dirty = true; }
    if (this.dirty) this.measure();
    const delay = Math.min(R.max, Math.max(R.min, (this.hi - this.lo) / TICK_MS + R.margin));
    const target = (now - this.lo) / TICK_MS - delay;
    const dt = Math.max(0, (now - this.lastMs) / TICK_MS);
    this.lastMs = now;
    if (Number.isNaN(this.pt) || Math.abs(target - (this.pt + dt)) > R.snap) this.pt = target;
    else {
      const err = target - (this.pt + dt);
      let adv = dt + Math.max(-R.rate * dt, Math.min(R.rate * dt, err));
      const room = this.newest - this.pt;
      const quiet = now - this.offs[this.offs.length - 1].at;
      if (room < R.brake && adv > 0 && quiet > Math.max(2 * TICK_MS, R.quiet * this.gapAvg)) adv *= Math.max(R.floor, room / R.brake);
      this.pt += adv;
    }
    this.delay = delay;
    const dryNow = this.pt > this.newest;
    if (dryNow && !this.dry) this.stalls++;
    this.dry = dryNow;
    this.pt = Math.max(this.head, Math.min(this.newest, this.pt));
    this.lag = (now - this.lo) / TICK_MS - this.pt;
    const i = Math.floor(this.pt) - this.head;
    if (i > 0) { this.snaps.splice(0, i); this.head += i; }
    const a = this.snaps[0], b = this.snaps[1] ?? a;
    const k = this.pt - this.head;
    // 되살아남 · 위아래 넘어감 · 죽음: 사이를 긋지 않는다
    if (a.mode !== b.mode || Math.abs(a.y - b.y) > H / 2 || Math.abs(a.x - b.x) > H / 2) return k < 0.5 ? a : b;
    return { ...a, x: Math.round(a.x + (b.x - a.x) * k), y: Math.round(a.y + (b.y - a.y) * k) };
  }
}
