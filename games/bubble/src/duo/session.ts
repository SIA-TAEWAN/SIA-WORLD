/**
 * 둘이 하기 판 하나의 통신 (화면을 모른다 — tests/sync.test.ts 가 메모리 채널로 두 기기를 돌려 본다).
 * 동기화 방식은 ../net/sync.ts 머리말.
 *
 *  HostSession  (방장): 손님 입력을 받아 틱마다 꺼내 주고(guestInput), 쓴 입력 줄을 'in' 으로 보낸다. 'need' 가 오면 전체 상태('full').
 *  GuestSession (손님): 받은 줄을 오는 대로 같은 엔진으로 돌리고(update — 확정 상태 run), 내 입력을 로컬 60틱으로 'gi' 로 보내며(frame),
 *                       로컬 틱마다 확정 상태에서 아직 확정 안 된 내 입력까지 앞질러 돌린 판을 view 에 넣는다(되감아 다시 돌리기).
 *                       화면은 view 를 그린다 — 내 조작은 혼자 할 때처럼 바로, 상대 캐릭터는 확정된 실제 움직임을 고르게(RemoteTrack).
 * 둘 다 lastHeard() 로 상대 소식이 끊긴 시간을 알려 준다 (끊김 처리는 화면 쪽).
 */
import type { NetMsg } from '../net/channel.ts';
import { INPUT, type GameEvent } from '../rules.ts';
import { DT, Run } from '../game/run.ts';
import {
  BATCH_TICKS, GUEST_BATCH, GuestFeed, GuestInputQueue, GuestInputs, HostFeed, RemoteTrack, combine2, predictAll, readFull, readGuestInput, readHostInput, syncHash,
} from '../net/sync.ts';

export interface Link {
  send(m: NetMsg): void;
  onMsg(fn: (m: NetMsg) => void): () => void;
  /** 직접 연결(WebRTC)이면 true — 묶지 않고 틱마다 보낸다 (서버를 거치면 초당 20번 한도) */
  fast?(): boolean;
}

/** 상대가 한 일: 예측이 이 틱 수 안에서 같은 사건을 냈으면 확정 때 다시 내지 않는다 */
const NEAR_TICKS = 20;
/** 일찍 닿은 손님 거품 누름을 미뤄 주는 최대 틱 */
const FIRE_HOLD = 3;
/** 한 프레임에 돌리는 확정 틱 최대 (숨긴 탭에서 돌아왔을 때 나눠서) */
const CATCHUP_MAX = 600;
export class HostSession {
  readonly queue = new GuestInputQueue();
  private feed = new HostFeed();
  private needFull = false;
  private off: () => void;

  constructor(private link: Link, readonly runId: string, private run: Run, private now: () => number = () => performance.now()) {
    this.off = link.onMsg((m) => this.onMsg(m));
    this.queue.touch(now());
    run.afterTick = (arr, r) => {
      const msg = this.feed.add(runId, r.n - 1, combine2(arr[0] ?? 0, arr[1] ?? 0), this.queue.usedQ, r.s, false, link.fast?.() ? 1 : BATCH_TICKS);
      if (msg) link.send(msg);
      if (this.needFull) this.sendFull();
    };
  }

  /** 한 틱 미룬 거품 누름 */
  private carry = 0;

  /**
   * 이번 틱 2P 입력. 손님의 거품 누름이 한두 틱 일찍 닿으면(밀린 줄을 줄이거나 버려서 당겨졌을 때 — 손님은 다시 쏠 수 있는
   * 바로 그 틱에 누름을 보낸다) 엔진이 그 누름을 버려 한 발이 통째로 빠진다. 쏠 수 있는 틱까지 누름을 미뤄 준다.
   */
  guestInput(): number {
    let v = this.queue.next(this.now()) | this.carry;
    this.carry = 0;
    const p = this.run.s.players[1];
    if (v & INPUT.FIRE && p && p.mode === 'play' && !(p.prev & INPUT.FIRE) && p.fireCd > 1 && p.fireCd <= FIRE_HOLD + 1) {
      v &= ~INPUT.FIRE;
      this.carry = INPUT.FIRE;
    }
    return v;
  }

  /** 손님 소식이 끊긴 시간 (ms) */
  lastHeard() { return this.queue.silentMs(this.now()); }

  /** 손님이 끊겼고 혼자 계속한다: 2P 는 이 판 끝까지 가만히 */
  drop() { this.queue.dropped = true; }

  /** 쌓인 입력 줄을 지금 보낸다 (판을 멈출 때) */
  flush() {
    const rest = this.feed.flush(this.runId, this.queue.usedQ);
    if (rest) this.link.send(rest);
  }

  /** 기다리는 동안(판이 멈췄을 때) '아직 있어요' */
  hold() { this.link.send({ t: 'hold', r: this.runId }); }

  private sendFull() {
    this.needFull = false;
    const rest = this.feed.flush(this.runId, this.queue.usedQ);
    if (rest) this.link.send(rest);
    this.link.send({ t: 'full', r: this.runId, n: this.run.n, s: { ...this.run.s, events: [] } });
  }

  private onMsg(m: NetMsg) {
    if (m.r !== this.runId) return;
    if (m.t === 'gi') {
      const g = readGuestInput(m, this.runId);
      if (g) this.queue.push(g.q, g.values, this.now());
    } else if (m.t === 'need') {
      this.needFull = true;
      // 판이 멈춰 있으면(끝남 · 고르는 중) 지금 바로
      if (this.run.paused || this.run.over) this.sendFull();
    }
  }

  dispose() { this.off(); this.run.afterTick = null; }
}

export class GuestSession {
  readonly feed = new GuestFeed();
  readonly mine = new GuestInputs();
  /** 화면이 그리는 판: 확정 상태(run)에서 내 입력을 앞질러 돌린 것. 로컬 틱마다 한 틱씩 넘어간다 (adopt) */
  readonly view: Run;
  /** 마지막 예측에서 확정 상태보다 앞서 돈 틱 수 (확인용) */
  ahead = 0;
  /** 최근 예측 한 번에 걸린 가장 긴 시간 (ms, 확인용 — watchDuo 가 읽고 0 으로) */
  predictMs = 0;
  /** 이 판에서: 예측 한 번에 걸린 가장 긴 시간 (ms) · 화면 판이 한 번에 3틱 넘게 건너뛴 횟수 · 뒤로 간 횟수 (확인용) */
  predictMax = 0;
  skips = 0;
  backs = 0;
  private off: () => void;
  private lastAt: number;
  private needAt = -Infinity;
  private started = false;
  private localAcc = 0;
  /** 이미 낸 사건 ('틱:내용' → 틱) — 다시 돌린 예측에서 같은 사건을 두 번 내지 않는다 */
  private fired = new Map<string, number>();
  /** 예측 창 밖에서 확정된 틱의 사건 (예측이 확정보다 뒤처졌을 때 — 다음 예측과 함께 낸다) */
  private pending: { n: number; events: GameEvent[] }[] = [];
  /** 마지막으로 예측한 틱 번호 */
  private frontier = 0;
  /** 전체 상태로 갈아 끼웠다: 다음 예측에서 사라진 것을 연출하지 않는다 */
  private quiet = false;
  /** 상대 캐릭터: 확정된 틱의 실제 위치를 고르게 틀어 준다 (예측하지 않는다) */
  readonly track = new RemoteTrack();
  /** 이번 update 에서 틱을 돌린 시각 */
  private ranAt = 0;
  /** 방장이 마지막으로 쓴 내 q (추정) */
  private confirmedQ = -1;
  private hostLast = 0;
  /** 지문이 달랐던 횟수 (테스트 · 확인용) */
  desyncs = 0;
  /** 내 입력을 보낸다 (판이 끝나면 끈다) */
  sending = true;

  constructor(private link: Link, readonly runId: string, readonly run: Run, readonly me: number, private now: () => number = () => performance.now()) {
    this.lastAt = now();
    run.record = false;
    this.view = new Run(structuredClone(run.s));
    this.view.record = false;
    this.view.n = run.n;
    this.frontier = run.n;
    this.view.override = (i) => (i === this.me ? null : this.track.sample(this.now()));
    this.off = link.onMsg((m) => this.onMsg(m));
    run.afterTick = (_arr, r) => {
      const idx = r.n - 1;
      const h = this.feed.hashAt(idx);
      if (h && h !== syncHash(r.s)) { this.desyncs++; this.askFull(true); }
      const q = this.feed.qAt(idx);
      this.confirmedQ = q ?? this.confirmedQ + 1;
      const other = r.s.players[1 - this.me];
      if (other) this.track.push(r.n, other, this.ranAt);
      if (r.n > this.frontier) { if (r.s.events.length) this.pending.push({ n: r.n, events: r.s.events.slice() }); }
      else {
        // 예측 창 안에서 확정된 틱: 상대(방장)가 한 일은 예측이 미리 알 수 없다 (거품 쏘기는 한 틱 누름이라 늘 빗나간다).
        // 예측에서 이미 낸 것(같은 내용이 가까운 틱에)이 아니면 지금 낸다 — 쏘는 자세 · 소리 · 먹기 · 터뜨리기 연출.
        const late = r.s.events.filter((e) => 'p' in e && e.p !== this.me && !this.firedNear(r.n, e));
        if (late.length) this.pending.push({ n: r.n, events: late });
      }
    };
  }

  /** 같은 내용의 사건을 이 틱 가까이에서 이미 냈는가 (예측이 한두 틱 어긋나게 맞힌 것을 두 번 내지 않게) */
  private firedNear(n: number, e: GameEvent): boolean {
    const body = JSON.stringify(e);
    for (const [k, at] of this.fired) if (Math.abs(at - n) <= NEAR_TICKS && k.slice(k.indexOf(':') + 1) === body) return true;
    return false;
  }

  /** 방장 소식이 끊긴 시간 (ms) */
  lastHeard() { return this.now() - this.lastAt; }

  /** 로컬 60틱으로 내 입력을 보내고, 틱이 넘어갔으면 그릴 판을 다시 예측한다. read = 이번 틱 내 입력 */
  frame(deltaMs: number, read: () => number) {
    this.localAcc += Math.min(Math.max(deltaMs, 0), 1000);
    const batch = this.link.fast?.() ? 1 : GUEST_BATCH;
    let ticks = 0;
    while (this.localAcc >= DT) {
      this.localAcc -= DT;
      ticks++;
      const out = this.mine.add(this.sending ? read() : 0, batch);
      if (out && this.sending) this.link.send({ t: 'gi', r: this.runId, q: out.q, l: out.l });
    }
    if (ticks && this.started) {
      const t0 = performance.now();
      this.repredict();
      this.predictMs = Math.max(this.predictMs, performance.now() - t0);
      this.predictMax = Math.max(this.predictMax, this.predictMs);
    }
    this.view.acc = this.localAcc;
  }

  /** 받은 줄을 오는 대로 확정 상태에 돌린다 (완충 없음 — 늦게 온 만큼은 예측이 덮는다). 돈 틱 수 */
  update(_deltaMs = 0): number {
    let n = 0;
    this.ranAt = this.now();
    while (n < CATCHUP_MAX && !this.run.over && !this.run.paused) {
      const x = this.feed.take();
      if (!x) break;
      this.hostLast = x.inputs[this.me === 1 ? 0 : 1];
      this.run.tick(x.inputs);
      n++;
    }
    if (n) this.started = true;
    return n;
  }

  /** 확정 상태 + 아직 확정 안 된 내 입력 → 그릴 판 (사건은 '틱:내용' 마다 한 번만) */
  private repredict() {
    const base = this.run.n;
    const r = predictAll(this.run.s, base, this.me, this.hostLast, this.mine.after(this.confirmedQ));
    const events: GameEvent[] = [];
    const fire = (n: number, list: readonly GameEvent[]) => {
      for (const e of list) {
        const k = `${n}:${JSON.stringify(e)}`;
        if (this.fired.has(k)) continue;
        this.fired.set(k, n);
        events.push(e);
      }
    };
    for (const p of this.pending) fire(p.n, p.events);
    this.pending = [];
    for (const st of r.steps) fire(st.n, st.events);
    for (const [k, n] of this.fired) if (n <= base - NEAR_TICKS) this.fired.delete(k);
    this.ahead = r.steps.length;
    const next = base + r.steps.length;
    if (!this.quiet) { if (next - this.frontier > 3) this.skips++; else if (next < this.frontier) this.backs++; }
    this.frontier = next;
    this.view.adopt(r.s, events, this.quiet);
    this.quiet = false;
  }

  private askFull(force = false) {
    const t = this.now();
    if (!force && t - this.needAt < 1000) return;
    this.needAt = t;
    this.link.send({ t: 'need', r: this.runId, k: this.feed.expected });
  }

  private onMsg(m: NetMsg) {
    if (m.r !== this.runId) return;
    if (m.t === 'in') {
      const v = readHostInput(m, this.runId);
      if (!v) return;
      this.lastAt = this.now();
      if (this.feed.push(v) === 'gap') this.askFull();
    } else if (m.t === 'full') {
      const f = readFull(m, this.runId, this.run.s.players.length);
      if (!f) return;
      this.lastAt = this.now();
      this.run.reset(f.s, f.n);
      this.feed.reset(f.n);
      this.track.reset();
      // 같은 틱 번호로 갈아 끼울 수도 있어 낸 사건 기록을 버린다
      this.fired.clear();
      this.pending = [];
      this.frontier = f.n;
      this.quiet = true;
      this.started = true;
    } else if (m.t === 'hold') {
      this.lastAt = this.now();
    }
  }

  dispose() { this.off(); this.run.afterTick = null; }
}
