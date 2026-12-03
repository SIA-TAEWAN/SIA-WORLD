/**
 * 둘이 하기 판 하나의 통신 (화면을 모른다 — tests/sync.test.ts 가 메모리 채널로 두 기기를 돌려 본다).
 * 동기화 방식은 ../net/sync.ts 머리말.
 *
 *  HostSession  (방장): 손님 입력을 받아 틱마다 꺼내 주고(guestInput), 쓴 입력 줄을 'in' 으로 보낸다. 'need' 가 오면 전체 상태('full').
 *  GuestSession (손님): 받은 줄을 오는 대로 같은 엔진으로 돌리고(update — 확정 상태 run), 내 입력을 로컬 60틱으로 'gi' 로 보내며(frame),
 *                       로컬 틱마다 확정 상태에서 아직 확정 안 된 내 입력까지 앞질러 돌린 판을 view 에 넣는다(되감아 다시 돌리기).
 *                       화면은 view 를 그린다 — 내 조작은 혼자 할 때처럼 바로, 상대는 예측이 고쳐질 때 부드럽게(smoothed).
 * 둘 다 lastHeard() 로 상대 소식이 끊긴 시간을 알려 준다 (끊김 처리는 화면 쪽).
 */
import type { NetMsg } from '../net/channel.ts';
import { H, TILE, type GameEvent, type Player } from '../rules.ts';
import { DT, Run } from '../game/run.ts';
import {
  BATCH_TICKS, GUEST_BATCH, GuestFeed, GuestInputQueue, GuestInputs, HostFeed, combine2, predictAll, readFull, readGuestInput, readHostInput, syncHash,
} from '../net/sync.ts';

export interface Link {
  send(m: NetMsg): void;
  onMsg(fn: (m: NetMsg) => void): () => void;
  /** 직접 연결(WebRTC)이면 true — 묶지 않고 틱마다 보낸다 (서버를 거치면 초당 20번 한도) */
  fast?(): boolean;
}

/** 한 프레임에 돌리는 확정 틱 최대 (숨긴 탭에서 돌아왔을 때 나눠서) */
const CATCHUP_MAX = 600;
/** 예측이 고쳐진 상대 캐릭터를 그릴 때: 한 틱에 남은 차이의 이만큼 다가간다 (나머지는 다음 틱들에) */
const SMOOTH = 0.45;
/** 이보다 크게 어긋나면 (되살아남 · 위아래 넘어감 · 라운드 시작) 바로 옮긴다 */
const SNAP = 3 * TILE;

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

  /** 이번 틱 2P 입력 */
  guestInput(): number { return this.queue.next(this.now()); }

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
  /** 화면에 그린 상대 캐릭터 위치 (예측이 고쳐질 때 부드럽게) */
  private shown: ({ x: number; y: number; at: number } | null)[] = [];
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
    this.view.override = (i) => (i === this.me ? null : this.smoothed(i));
    this.off = link.onMsg((m) => this.onMsg(m));
    run.afterTick = (_arr, r) => {
      const idx = r.n - 1;
      const h = this.feed.hashAt(idx);
      if (h && h !== syncHash(r.s)) { this.desyncs++; this.askFull(true); }
      const q = this.feed.qAt(idx);
      this.confirmedQ = q ?? this.confirmedQ + 1;
      if (r.n > this.frontier && r.s.events.length) this.pending.push({ n: r.n, events: r.s.events.slice() });
    };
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
    if (ticks && this.started) this.repredict();
    this.view.acc = this.localAcc;
  }

  /** 받은 줄을 오는 대로 확정 상태에 돌린다 (완충 없음 — 늦게 온 만큼은 예측이 덮는다). 돈 틱 수 */
  update(_deltaMs = 0): number {
    let n = 0;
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
    for (const [k, n] of this.fired) if (n <= base) this.fired.delete(k);
    this.ahead = r.steps.length;
    this.frontier = base + r.steps.length;
    this.view.adopt(r.s, events, this.quiet);
    this.quiet = false;
  }

  /** 상대 캐릭터 그릴 위치: 예측이 고쳐지면 몇 프레임에 걸쳐 다가간다 (되살아남 · 위아래 넘어감처럼 크게 어긋나면 바로) */
  private smoothed(i: number): Player | null {
    const v = this.view;
    const p = v.s.players[i];
    if (!p) return null;
    const at = v.lerp(`p${i}`, p.x, p.y);
    const t = this.now();
    const sh = this.shown[i];
    if (!sh || p.mode !== 'play' || Math.abs(at.x - sh.x) > SNAP || Math.abs(at.y - sh.y) > Math.min(SNAP, H / 2)) {
      this.shown[i] = { x: at.x, y: at.y, at: t };
      return { ...p, x: Math.round(at.x), y: Math.round(at.y) };
    }
    const k = 1 - Math.pow(1 - SMOOTH, Math.max(0, t - sh.at) / DT);
    sh.x += (at.x - sh.x) * k;
    sh.y += (at.y - sh.y) * k;
    sh.at = t;
    return { ...p, x: Math.round(sh.x), y: Math.round(sh.y) };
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
