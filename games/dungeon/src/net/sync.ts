/**
 * 둘이 하기 동기화 (순수 모듈: 화면 · 통신을 모른다 — tests/duo-sync.test.ts).
 * 시아보글 games/bubble/src/net/sync.ts 를 옮겼다. 다른 점은 명령(링 · 이어하기 · 상점 · 갈림길 · 저주 무기 · 건너뛰기 · 나가기)뿐이다.
 *
 * 방식: 방장 기기가 엔진을 60틱으로 돌리고(권한), 손님 기기에는 상태 대신 **방장이 틱마다 쓴 입력 · 명령**을 보낸다.
 * 엔진은 정수만 쓰는 결정적 엔진이라(서버 dungeon-finish 도 같은 기록으로 같은 결과를 낸다) 손님 기기도 같은 상태에서
 * 같은 입력 · 명령을 돌리면 방장과 똑같은 상태가 된다. 틱 번호는 상태의 절대 틱(s.tick) — 이어하기(저장 지점)에서 시작해도 같다.
 *
 *  - 손님 → 방장 'gi' { q, l }: 손님 기기의 로컬 틱 번호 q (마지막) 와 그 앞 틱들의 입력 (줄임 글자 l).
 *  - 손님 → 방장 'gc' { id, k, v }: 손님 명령 (id 는 1부터 늘어남). 방장이 받은 다음 틱에 넣고(틱을 매김), 'in' 의 g 로 알려 준다.
 *    답(g ≥ id)이 없으면 GC_RESEND_MS 마다 다시 보낸다 (방장은 id 로 두 번 넣지 않는다).
 *  - 방장 GuestInputQueue: 받은 손님 입력을 틱 하나에 하나씩 꺼낸다. 비었으면 마지막 값을 이어 쓰고(손을 떼지 않은 것),
 *    STALE_MS 넘게 소식이 없으면 0. 너무 밀리면(QUEUE_MAX) 앞을 버리되 누름(공격 · 점프 · 특수 · 아이템 · 대시 · 링)은 다음 값에 합친다.
 *    방장이 실제로 쓴 값이 기록(LogWriter)에 들어가므로 서버 다시 돌리기와 언제나 같다.
 *  - 방장 → 손님 'in' { k, l, q, c?, g?, h? }: 틱 k 부터 쓴 입력(1P | 2P<<11) 줄, 그 마지막 틱에 쓴 손님 q,
 *    그 틱들에 적용한 명령 c (replay.ts encodeCommands — 절대 틱), 넣은 마지막 손님 명령 g, HASH_EVERY 틱마다 상태 지문 h.
 *  - 손님 GuestFeed: 받은 줄을 틱 번호대로 쌓는다. 앞 메시지를 놓쳐 틈이 생기면 'gap' → 'need' 로 전체 상태를 달라고 한다.
 *  - 손님 화면 = 예측한 판 전체(predictAll, 되감아 다시 돌리기): 확정 상태를 cloneState 로 복사해 방장이 아직 쓰지 않은 내 입력과
 *    상대의 마지막 입력(+ 답을 못 받은 내 명령)으로 '지금'까지 앞질러 돌린 판을 그린다.
 *  - 상대(방장) 캐릭터만은 예측하지 않는다: 확정된 틱의 실제 모습을 조금 늦춰 고르게 틀어 준다 (RemoteTrack).
 *  - 직접 연결(WebRTC)일 때는 묶지 않고 틱마다 보낸다(batch 1) — 서버를 거칠 때만 초당 20번 한도 때문에 4틱씩.
 */
import {
  INPUT, INPUT_BITS, INPUT_MASK, TPS, cloneState, decodeCommands, encodeCommands, hashState, isOver, step,
  type Command, type CommandKind, type GameEvent, type GameState, type Hero,
} from '../rules.ts';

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
/** 값이 틱마다 달라 버릴 것이 없을 때만 여기까지 늘어난다 (그 뒤에는 앞을 버리며 누름을 합친다) */
export const QUEUE_HARD = 24;
/** 밀린 줄 줄이기: 이 틱 수 동안 줄이 DRAIN_KEEP 보다 길기만 했으면 하나 건너뛴다 (직접 연결 · 서버 경유는 늦게 오는 묶음이 흔해 2초) */
export const DRAIN_TICKS = 12;
export const DRAIN_TICKS_SLOW = 120;
/** 꺼내기 전 길이 — 여유 한 개는 남긴다 (조금 늦게 와도 빈 줄이 되지 않게) */
export const DRAIN_KEEP = 2;
/** 예측으로 앞서 돌리는 최대 틱. 넘으면 손님 화면이 거기서 기다린다 */
export const PREDICT_MAX = 90;
/** 손님 명령: 답이 없으면 다시 보내는 간격 (ms) */
export const GC_RESEND_MS = 800;
/** 누름: 버려지는 값에서도 살린다 */
const PRESS = INPUT.ATTACK | INPUT.JUMP | INPUT.SPECIAL | INPUT.ITEM | INPUT.DASH | INPUT.RING_NEXT | INPUT.RING_PREV;
/** 손님이 보낼 수 있는 명령 (나가기는 'leave' 메시지로 따로 — 방장이 넣는다) */
export const GUEST_KINDS: readonly CommandKind[] = ['ring', 'continue', 'skip', 'buy', 'shopDone', 'route', 'curse'];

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
    const m = /^([0-9a-z]{1,5}):([0-9a-z]{1,4})$/.exec(part);
    if (!m) return null;
    const v = parseInt(m[1], 36), n = parseInt(m[2], 36);
    if (!(v >= 0 && v <= maxV && n >= 1) || out.length + n > maxTicks) return null;
    for (let i = 0; i < n; i++) out.push(v);
  }
  return out;
}

export const combine2 = (a: number, b: number) => (a & INPUT_MASK) | ((b & INPUT_MASK) << INPUT_BITS);
export const split2 = (v: number): [number, number] => [v & INPUT_MASK, (v >>> INPUT_BITS) & INPUT_MASK];
const MAX2 = (1 << (INPUT_BITS * 2)) - 1;

/** 지문 (replay.ts hashState — 틱마다 바뀌는 events 는 빼고) */
export const syncHash = (s: GameState) => hashState(s);

// ---------------- 메시지 ----------------

export interface GuestInputMsg { t: 'gi'; r: string; q: number; l: string }
export interface GuestCmdMsg { t: 'gc'; r: string; id: number; k: CommandKind; v: number }
export interface HostInputMsg { t: 'in'; r: string; k: number; l: string; q: number; c?: string; g?: number; h?: string }
export interface FullMsg { t: 'full'; r: string; s: GameState; g: number }

const int = (v: unknown, max = 1e9): v is number => typeof v === 'number' && Number.isInteger(v) && v >= -1 && v <= max;

export function readGuestInput(m: unknown, run: string): { q: number; values: number[] } | null {
  const v = m as Partial<GuestInputMsg> | null;
  if (!v || v.t !== 'gi' || v.r !== run || !int(v.q)) return null;
  const values = decodeRuns(v.l, INPUT_MASK, 60);
  return values ? { q: v.q, values } : null;
}

export function readGuestCmd(m: unknown, run: string): { id: number; kind: CommandKind; value: number } | null {
  const v = m as Partial<GuestCmdMsg> | null;
  if (!v || v.t !== 'gc' || v.r !== run || !int(v.id) || v.id < 1 || !GUEST_KINDS.includes(v.k as CommandKind) || !int(v.v, 999)) return null;
  return { id: v.id, kind: v.k as CommandKind, value: v.v };
}

export interface HostInput { k: number; values: number[]; q: number; cmds: Command[]; g: number; h: string | null }
export function readHostInput(m: unknown, run: string): HostInput | null {
  const v = m as Partial<HostInputMsg> | null;
  if (!v || v.t !== 'in' || v.r !== run || !int(v.k) || v.k < 0 || !int(v.q)) return null;
  const values = decodeRuns(v.l, MAX2, 600);
  if (!values || !values.length) return null;
  let cmds: Command[] = [];
  if (v.c !== undefined) {
    try { cmds = decodeCommands(v.c); } catch { return null; }
    if (cmds.some((c) => c.tick < v.k! || c.tick >= v.k! + values.length)) return null;
  }
  return { k: v.k, values, q: v.q, cmds, g: int(v.g) ? v.g : -1, h: typeof v.h === 'string' && /^[0-9a-f]{8}$/.test(v.h) ? v.h : null };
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
export function readFull(m: unknown, run: string, players: number): { s: GameState; g: number } | null {
  const v = m as Partial<FullMsg> | null;
  if (!v || v.t !== 'full' || v.r !== run) return null;
  const s = v.s as GameState | undefined;
  if (!s || typeof s !== 'object' || !int(s.tick) || !Array.isArray(s.players) || s.players.length !== players || !Array.isArray(s.enemies)) return null;
  return { s: defang(s), g: int(v.g) ? v.g : -1 };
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

  /**
   * 줄에서 하나를 버린다 — 바로 앞 값과 같은 것만 (같은 값이 한 틱 줄어들 뿐, 누름 · 뗌이 그대로 남는다).
   * 앞을 버리며 누름을 다음 값에 합치면 누름 사이의 뗌이 사라져 연타가 한 번으로 줄었다 (공격 3연타 → 1번).
   */
  private dropOne(): boolean {
    let prev = this.last;
    for (let i = 0; i < this.queue.length; i++) {
      if (this.queue[i].v === prev) { this.queue.splice(i, 1); this.drained++; return true; }
      prev = this.queue[i].v;
    }
    return false;
  }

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
      if (this.dropOne()) continue;
      // 틱마다 값이 달라 버릴 것이 없다 (사람 손으로는 거의 없음): 조금 더 쌓아 두고, 그래도 넘치면 앞을 버리며 누름만 살린다
      if (this.queue.length <= QUEUE_HARD) break;
      const a = this.queue.shift()!;
      this.queue[0].v |= a.v & PRESS;
    }
  }

  /** 이번 틱에 쓸 손님 입력. fast = 직접 연결 (서버 경유보다 빨리 줄인다) */
  next(now: number, fast = true): number {
    if (this.dropped) return 0;
    // 밀린 줄 줄이기 (시아보글 12-04 와 같은 규칙): 손님과 방장은 같은 빠르기로 넣고 꺼내므로 한 번 몰려와 쌓인 줄은 저절로 줄지 않는다
    // (손님 입력이 늘 0.1초쯤 늦게 쓰이고, 그만큼 손님 화면이 길게 앞질러 예측해 자주 고쳐진다). 최근 DRAIN_TICKS 틱 동안 줄이
    // 한 번도 DRAIN_KEEP 아래로 내려가지 않았으면 남는 것이므로 하나 줄인다. 들쭉날쭉 와서 바닥까지 내려가는 동안에는 건드리지 않는다.
    // 버릴 것 (앞과 같은 값) 이 없으면 다음 틱에 다시 본다.
    this.low = Math.min(this.low, this.queue.length);
    if (++this.lowTicks >= (fast ? DRAIN_TICKS : DRAIN_TICKS_SLOW)) {
      const want = this.low > DRAIN_KEEP && this.queue.length > 1;
      if (!want || this.dropOne()) { this.low = Infinity; this.lowTicks = 0; }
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

// ---------------- 방장: 쓴 입력 줄 보내기 ----------------

export class HostFeed {
  private vals: number[] = [];
  private cmds: Command[] = [];
  private start = 0;
  /**
   * 틱 하나 (idx = 이 틱의 절대 번호 = step 전 s.tick, v = 1P | 2P<<11, cmds = 이 틱에 적용한 명령, q = 이 틱에 쓴 손님 q,
   * g = 지금까지 넣은 손님 명령 id, s = 이 틱을 돈 뒤 상태). 보낼 때가 되면 메시지를 돌려준다.
   */
  add(run: string, idx: number, v: number, cmds: readonly Command[], q: number, g: number, s: GameState, batch = BATCH_TICKS): HostInputMsg | null {
    if (!this.vals.length) this.start = idx;
    this.vals.push(v & MAX2);
    for (const c of cmds) this.cmds.push(c);
    const hashTick = (idx + 1) % HASH_EVERY === 0;
    if (this.vals.length < batch && !hashTick && !cmds.length && !isOver(s)) return null;
    const msg = this.make(run, q, g);
    if (hashTick) msg.h = syncHash(s);
    return msg;
  }
  /** 쌓인 것을 지금 보낸다 (전체 상태를 보내기 전에 · 판을 멈출 때) */
  flush(run: string, q: number, g: number): HostInputMsg | null {
    return this.vals.length ? this.make(run, q, g) : null;
  }
  private make(run: string, q: number, g: number): HostInputMsg {
    const msg: HostInputMsg = { t: 'in', r: run, k: this.start, l: encodeRuns(this.vals), q };
    if (this.cmds.length) msg.c = encodeCommands(this.cmds);
    if (g > 0) msg.g = g;
    this.vals = [];
    this.cmds = [];
    return msg;
  }
}

// ---------------- 손님: 받은 입력 줄 ----------------

export class GuestFeed {
  private vals: number[] = [];
  /** vals[0] 의 틱 번호 (절대 틱) */
  private head = 0;
  /** 틱 번호 → 그 틱(을 돈 뒤)의 지문 · 그 틱에 쓴 내 q · 넣은 내 명령 id · 그 틱의 명령 */
  private hashes = new Map<number, string>();
  private qs = new Map<number, number>();
  private gs = new Map<number, number>();
  private cmds = new Map<number, Command[]>();
  /** 앞 메시지를 놓쳤다 (전체 상태를 기다린다) */
  gap = false;

  constructor(start = 0) { this.head = start; }

  /** 다음에 받아야 할 틱 번호 */
  get expected() { return this.head + this.vals.length; }
  get size() { return this.vals.length; }

  push(m: HostInput): 'ok' | 'old' | 'gap' {
    if (this.gap) return 'gap';
    const exp = this.expected;
    if (m.k > exp) { this.gap = true; return 'gap'; }
    const skip = exp - m.k;
    if (skip >= m.values.length) return 'old';
    for (let i = skip; i < m.values.length; i++) this.vals.push(m.values[i]);
    for (const c of m.cmds) {
      if (c.tick < exp) continue;
      const list = this.cmds.get(c.tick) ?? [];
      list.push(c);
      this.cmds.set(c.tick, list);
    }
    const lastIdx = m.k + m.values.length - 1;
    this.qs.set(lastIdx, m.q);
    if (m.g > 0) this.gs.set(lastIdx, m.g);
    if (m.h) this.hashes.set(lastIdx, m.h);
    return 'ok';
  }

  /** 다음 틱 입력 [1P, 2P] · 그 틱의 명령 (없으면 null) — 그 틱 번호도 */
  take(): { idx: number; inputs: [number, number]; cmds: Command[] } | null {
    if (!this.vals.length) return null;
    const idx = this.head++;
    const cmds = this.cmds.get(idx) ?? [];
    this.cmds.delete(idx);
    return { idx, inputs: split2(this.vals.shift()!), cmds };
  }

  /** 틱 idx 를 돈 뒤 확인할 지문 · 그 틱의 q · g (한 번 꺼내면 지운다) */
  hashAt(idx: number) { const h = this.hashes.get(idx) ?? null; this.hashes.delete(idx); return h; }
  qAt(idx: number) { const q = this.qs.get(idx); this.qs.delete(idx); return q ?? null; }
  gAt(idx: number) { const g = this.gs.get(idx); this.gs.delete(idx); return g ?? null; }

  /** 전체 상태로 갈아 끼운 뒤: n 틱부터 다시 받는다 */
  reset(n: number) {
    this.vals = [];
    this.head = n;
    this.hashes.clear();
    this.qs.clear();
    this.gs.clear();
    this.cmds.clear();
    this.gap = false;
  }
}

// ---------------- 손님: 내 입력 · 명령 · 예측 ----------------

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

/** 손님 명령: 보낸 뒤 방장 답(g)을 받을 때까지 들고 있다 (예측에 넣고, 답이 없으면 다시 보낸다) */
export class GuestCommands {
  private id = 0;
  pending: { id: number; kind: CommandKind; value: number; at: number }[] = [];
  add(kind: CommandKind, value: number, now: number) {
    const c = { id: ++this.id, kind, value, at: now };
    this.pending.push(c);
    return c;
  }
  /** 방장이 g 번까지 넣었다 */
  ack(g: number) { if (g > 0) this.pending = this.pending.filter((c) => c.id > g); }
  /** 다시 보낼 것 (보낸 지 GC_RESEND_MS 지남) */
  due(now: number) {
    const out = this.pending.filter((c) => now - c.at >= GC_RESEND_MS);
    for (const c of out) c.at = now;
    return out;
  }
}

/** 예측한 판 한 틱: 틱 번호(절대 틱, 돈 뒤)와 그 틱의 사건 */
export interface PredStep { n: number; events: GameEvent[] }

/**
 * 손님 화면에 그릴 판: 확정 상태 s 를 복사해 me 자리에 내 입력(mine)을, 다른 자리에 상대 마지막 입력(other)을 넣어
 * 앞질러 돌린 판 전체 + 틱마다 난 사건. 답을 못 받은 내 명령(cmds)은 첫 틱에 넣는다. 판이 끝나면 거기서 멈춘다.
 */
export function predictAll(
  s: GameState, me: number, other: number, mine: readonly number[], cmds: readonly { kind: CommandKind; value: number }[] = [],
): { s: GameState; steps: PredStep[] } {
  const c = cloneState(s);
  const steps: PredStep[] = [];
  if (isOver(c) || !c.players[me]) return { s: c, steps };
  const inp = c.players.map(() => 0);
  const k = Math.min(mine.length, PREDICT_MAX);
  for (let i = 0; i < k; i++) {
    inp[me] = mine[i];
    if (inp.length > 1) inp[1 - me] = other;
    step(c, inp, i === 0 ? cmds.map((x) => ({ tick: c.tick, p: me, kind: x.kind, value: x.value })) : []);
    steps.push({ n: c.tick, events: c.events.slice() });
    if (isOver(c)) break;
  }
  return { s: c, steps };
}

// ---------------- 손님: 상대(방장) 캐릭터 틀어 주기 ----------------

const TICK_MS = 1000 / TPS;
/** 상대 캐릭터 재생: 도착 시각을 보는 창(ms) · 여유(틱) · 늦추는 폭(틱) · 따라잡는 빠르기 · 이보다 벌어지면 바로 옮김(틱) */
export const REMOTE = { window: 8000, margin: 2, min: 2, max: 16, rate: 0.15, snap: 30 } as const;
/** 이만큼(엔진 단위, 100px) 넘게 한 틱에 옮기면 사이를 긋지 않는다 (순간 이동 · 구간 바뀜) */
const JUMP = 1600;

/**
 * 확정된 틱마다 상대 캐릭터를 받아 두고(push), 화면이 그릴 때(sample) 일정한 빠르기로 틀어 준다 (시아보글 RemoteTrack 그대로).
 * 틱 n 이 도착한 시각 − n × 틱 길이 = 그 틱의 '늦음'. 최근 창에서 가장 늦었던 만큼(+여유) 늦춰 틀면
 * 묶음으로 오거나 들쭉날쭉 와도 그릴 틱이 늘 와 있다. 늦춤이 바뀌면 재생 빠르기를 ±15 % 안에서 조절해 따라간다.
 */
export class RemoteTrack {
  private snaps: Hero[] = [];
  /** snaps[0] 의 틱 번호 */
  private head = 0;
  /** 지금 그리는 틱 (소수) */
  private pt = NaN;
  private lastMs = 0;
  private offs: { at: number; off: number }[] = [];

  get newest() { return this.head + this.snaps.length - 1; }
  /** 지금 그리는 틱 (확인용) */
  get playing() { return this.pt; }
  /** 지금 늦추는 폭 (틱) · 그릴 틱이 아직 안 와서 멈춘 횟수 (확인용) */
  delay = 0;
  stalls = 0;
  private dry = false;

  reset() { this.snaps = []; this.offs = []; this.pt = NaN; }

  /** 틱 n 을 돈 뒤의 상대. now = 이 틱이 도착한(돌린) 시각 — 한 번에 여러 틱이 오면 같은 값 */
  push(n: number, p: Hero, now: number) {
    if (this.snaps.length && n !== this.newest + 1) this.reset();
    if (!this.snaps.length) this.head = n;
    this.snaps.push({ ...p, ring: p.ring.slice(), acc: p.acc.slice(), hitIds: [] });
    if (this.snaps.length > 600) { this.snaps.splice(0, 300); this.head += 300; }
    const last = this.offs[this.offs.length - 1];
    if (!last || last.at !== now) this.offs.push({ at: now, off: now - n * TICK_MS });
  }

  /** 지금 그릴 상대 (아직 받은 것이 없으면 null) */
  sample(now: number): Hero | null {
    if (!this.snaps.length) return null;
    while (this.offs.length > 1 && now - this.offs[0].at > REMOTE.window) this.offs.shift();
    let lo = Infinity, hi = -Infinity;
    for (const o of this.offs) { if (o.off < lo) lo = o.off; if (o.off > hi) hi = o.off; }
    const delay = Math.min(REMOTE.max, Math.max(REMOTE.min, (hi - lo) / TICK_MS + REMOTE.margin));
    const target = (now - lo) / TICK_MS - delay;
    const dt = Math.max(0, (now - this.lastMs) / TICK_MS);
    this.lastMs = now;
    if (Number.isNaN(this.pt) || Math.abs(target - (this.pt + dt)) > REMOTE.snap) this.pt = target;
    else {
      const err = target - (this.pt + dt);
      this.pt += dt + Math.max(-REMOTE.rate * dt, Math.min(REMOTE.rate * dt, err));
    }
    this.delay = delay;
    const dryNow = this.pt > this.newest;
    if (dryNow && !this.dry) this.stalls++;
    this.dry = dryNow;
    this.pt = Math.max(this.head, Math.min(this.newest, this.pt));
    const i = Math.floor(this.pt) - this.head;
    if (i > 0) { this.snaps.splice(0, i); this.head += i; }
    const a = this.snaps[0], b = this.snaps[1] ?? a;
    const k = this.pt - this.head;
    // 되살아남 · 순간 이동 · 다른 화면(숨은 방) · 나감: 사이를 긋지 않는다
    if (a.mode !== b.mode || a.where !== b.where || Math.abs(a.y - b.y) > JUMP || Math.abs(a.x - b.x) > JUMP) return k < 0.5 ? a : b;
    const base = k < 0.5 ? a : b;
    return { ...base, x: Math.round(a.x + (b.x - a.x) * k), y: Math.round(a.y + (b.y - a.y) * k), z: Math.round(a.z + (b.z - a.z) * k) };
  }
}
