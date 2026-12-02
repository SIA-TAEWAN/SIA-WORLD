/**
 * 둘이 하기 판 하나의 통신 (화면을 모른다 — tests/sync.test.ts 가 메모리 채널로 두 기기를 돌려 본다).
 * 동기화 방식은 ../net/sync.ts 머리말.
 *
 *  HostSession  (방장): 손님 입력을 받아 틱마다 꺼내 주고(guestInput), 쓴 입력 줄을 'in' 으로 보낸다. 'need' 가 오면 전체 상태('full').
 *  GuestSession (손님): 내 입력을 로컬 60틱으로 모아 'gi' 로 보내고(frame), 받은 줄을 같은 엔진으로 돌린다(update).
 *                       내 캐릭터는 예측해서 그린다(predicted).
 * 둘 다 lastHeard() 로 상대 소식이 끊긴 시간을 알려 준다 (끊김 처리는 화면 쪽).
 */
import type { NetMsg } from '../net/channel.ts';
import type { Player } from '../rules.ts';
import { DT, type Run } from '../game/run.ts';
import {
  GuestFeed, GuestInputQueue, GuestInputs, HostFeed, combine2, predict, readFull, readGuestInput, readHostInput, syncHash,
} from '../net/sync.ts';

export interface Link {
  send(m: NetMsg): void;
  onMsg(fn: (m: NetMsg) => void): () => void;
}

/** 손님: 처음 이만큼(틱) 모이면 그리기 시작 (흔들림 완충) */
const START_BUFFER = 3;
/** 손님: 쌓인 줄이 이보다 길면 빨리 따라잡는다 */
const BACKLOG = 10;

export class HostSession {
  readonly queue = new GuestInputQueue();
  private feed = new HostFeed();
  private needFull = false;
  private off: () => void;

  constructor(private link: Link, readonly runId: string, private run: Run, private now: () => number = () => performance.now()) {
    this.off = link.onMsg((m) => this.onMsg(m));
    this.queue.touch(now());
    run.afterTick = (arr, r) => {
      const msg = this.feed.add(runId, r.n - 1, combine2(arr[0] ?? 0, arr[1] ?? 0), this.queue.usedQ, r.s);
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
  private off: () => void;
  private lastAt: number;
  private needAt = -Infinity;
  private started = false;
  private localAcc = 0;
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
    this.off = link.onMsg((m) => this.onMsg(m));
    run.afterTick = (_arr, r) => {
      const idx = r.n - 1;
      const h = this.feed.hashAt(idx);
      if (h && h !== syncHash(r.s)) { this.desyncs++; this.askFull(true); }
      const q = this.feed.qAt(idx);
      this.confirmedQ = q ?? this.confirmedQ + 1;
    };
  }

  /** 방장 소식이 끊긴 시간 (ms) */
  lastHeard() { return this.now() - this.lastAt; }

  /** 로컬 60틱으로 내 입력을 모아 보낸다. read = 이번 틱 내 입력 */
  frame(deltaMs: number, read: () => number) {
    this.localAcc += Math.min(Math.max(deltaMs, 0), 1000);
    while (this.localAcc >= DT) {
      this.localAcc -= DT;
      const out = this.mine.add(this.sending ? read() : 0);
      if (out && this.sending) this.link.send({ t: 'gi', r: this.runId, q: out.q, l: out.l });
    }
  }

  /** 받은 줄을 돌린다 (프레임마다). 돈 틱 수 */
  update(deltaMs: number): number {
    if (!this.started) {
      if (this.feed.size < START_BUFFER && !this.feed.gap) return 0;
      this.started = true;
    }
    const backlog = this.feed.size;
    const extra = backlog > BACKLOG ? (backlog - START_BUFFER) * DT : 0;
    return this.run.update(deltaMs + extra, () => {
      const t = this.feed.take();
      if (!t) return null;
      this.hostLast = t.inputs[this.me === 1 ? 0 : 1];
      return t.inputs;
    }, extra ? 60_000 : undefined);
  }

  /** 내 캐릭터 예측 (방장이 아직 쓰지 않은 내 입력을 먼저 돌려 본 모습) */
  predicted(): Player | null {
    return predict(this.run.s, this.me, this.hostLast, this.mine.after(this.confirmedQ));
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
      this.started = true;
    } else if (m.t === 'hold') {
      this.lastAt = this.now();
    }
  }

  dispose() { this.off(); this.run.afterTick = null; }
}
