/**
 * 둘이 하기 판 하나의 통신 (화면을 모른다 — tests/sync.test.ts 가 메모리 채널로 두 기기를 돌려 본다).
 * 동기화 방식은 ../net/sync.ts 머리말.
 *
 *  HostSession  (방장): 손님 입력을 받아 틱마다 꺼내 주고(guestInput), 쓴 입력 줄을 'in' 으로 보낸다. 'need' 가 오면 전체 상태('full').
 *  GuestSession (손님): 내 입력을 로컬 60틱으로 모아 'gi' 로 보내고(frame), 받은 줄을 같은 엔진으로 돌린다(update).
 *                       내 캐릭터 · 내 거품(가둔 요괴째)은 예측해서 그린다(predicted · predictedView). 내 거품 쏘기 · 점프 · 가두기 소리와 자세도 예측에서 바로(takeLocal).
 * 둘 다 lastHeard() 로 상대 소식이 끊긴 시간을 알려 준다 (끊김 처리는 화면 쪽).
 */
import type { NetMsg } from '../net/channel.ts';
import { H, TILE, type GameEvent, type Player } from '../rules.ts';
import { DT, type Run } from '../game/run.ts';
import {
  GuestFeed, GuestInputQueue, GuestInputs, HostFeed, Playout, combine2, predictTick, readFull, type PredView, readGuestInput, readHostInput, syncHash,
} from '../net/sync.ts';

export interface Link {
  send(m: NetMsg): void;
  onMsg(fn: (m: NetMsg) => void): () => void;
}

/** 예측한 내 캐릭터를 고쳐 그릴 때: 한 틱에 남은 차이의 이만큼 다가간다 (나머지는 다음 틱들에) */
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
  /** 재생 속도 (적응형 완충) */
  readonly playout = new Playout();
  /** 예측 캐시 (확정 틱 · 내 q · 확정 q 가 같으면 다시 돌리지 않는다) */
  private memo: { key: string; p: Player | null; events: GameEvent[]; q: number; view: PredView | null } = { key: '', p: null, events: [], q: -1, view: null };
  /** 예측에서 바로 낸 내 사건 (화면이 가져간다) · 이미 낸 내 틱 */
  private local: GameEvent[] = [];
  private localQ = -1;
  /** 화면에 그린 내 캐릭터 위치 (예측이 고쳐질 때 부드럽게) */
  private shown: { x: number; y: number; at: number } | null = null;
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
    // 방금 내 틱에 거품을 쐈거나 뛰었으면 확정을 기다리지 않고 소리 · 자세 (틱마다 한 번만)
    if (this.mine.q > this.localQ && this.started) {
      this.predictedRaw();
      if (this.memo.q === this.mine.q) {
        for (const e of this.memo.events) this.local.push(e);
        this.localQ = this.mine.q;
      }
    }
  }

  /** 예측에서 먼저 난 내 사건 (가져가면 비운다) */
  takeLocal(): GameEvent[] {
    if (!this.local.length) return this.local;
    const out = this.local;
    this.local = [];
    return out;
  }

  /** 받은 줄을 돌린다 (프레임마다). 돈 틱 수 */
  update(deltaMs: number): number {
    const t = this.now();
    if (!this.started) {
      if (this.feed.size < this.playout.target && !this.feed.gap) return 0;
      this.started = true;
    }
    const rate = this.playout.rate(this.feed.size, deltaMs, t);
    let dry = false;
    const n = this.run.update(deltaMs * rate, () => {
      const x = this.feed.take();
      if (!x) { dry = true; return null; }
      this.hostLast = x.inputs[this.me === 1 ? 0 : 1];
      return x.inputs;
    }, rate > 2 ? 250 * rate : undefined);
    if (dry && !this.run.over && !this.run.paused) this.playout.starve(t);
    return n;
  }

  /** 내 캐릭터 예측 (방장이 아직 쓰지 않은 내 입력을 먼저 돌려 본 모습) — 고쳐질 때는 몇 프레임에 걸쳐 다가간다 */
  predicted(): Player | null {
    const p = this.predictedRaw();
    if (!p) { this.shown = null; return null; }
    const t = this.now();
    const sh = this.shown;
    if (!sh || p.mode !== 'play' || Math.abs(p.x - sh.x) > SNAP || Math.abs(p.y - sh.y) > Math.min(SNAP, H / 2)) {
      this.shown = { x: p.x, y: p.y, at: t };
      return p;
    }
    const k = 1 - Math.pow(1 - SMOOTH, Math.max(0, t - sh.at) / DT);
    sh.x += (p.x - sh.x) * k;
    sh.y += (p.y - sh.y) * k;
    sh.at = t;
    return { ...p, x: Math.round(sh.x), y: Math.round(sh.y) };
  }

  /** 예측해서 그릴 내 거품 · 살아 있는 요괴 (없으면 null = 확정 판 그대로) */
  predictedView(): PredView | null {
    this.predictedRaw();
    return this.memo.view;
  }

  /** 예측한 내 캐릭터 그대로 (부드럽게 하기 전 — 거품 연사가 fireCd 를 본다) */
  predictedRaw(): Player | null {
    const key = `${this.run.n}:${this.mine.q}:${this.confirmedQ}`;
    if (this.memo.key !== key) {
      const mine = this.mine.after(this.confirmedQ);
      const r = predictTick(this.run.s, this.me, this.hostLast, mine);
      this.memo = { key, p: r?.p ?? null, events: r?.events ?? [], q: r && mine.length ? this.mine.q : -1, view: r?.view ?? null };
    }
    return this.memo.p;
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
      const r = this.feed.push(v);
      if (r === 'gap') this.askFull();
      else if (r === 'ok') this.playout.arrive(this.lastAt, v.k + v.values.length - 1);
    } else if (m.t === 'full') {
      const f = readFull(m, this.runId, this.run.s.players.length);
      if (!f) return;
      this.lastAt = this.now();
      this.run.reset(f.s, f.n);
      this.feed.reset(f.n);
      this.playout.reset();
      // 같은 틱 번호로 갈아 끼울 수도 있어 예측 캐시를 버린다
      this.memo = { key: '', p: null, events: [], q: -1, view: null };
      this.started = true;
    } else if (m.t === 'hold') {
      this.lastAt = this.now();
    }
  }

  dispose() { this.off(); this.run.afterTick = null; }
}
