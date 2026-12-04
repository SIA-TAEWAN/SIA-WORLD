/**
 * 둘이 하기 판 하나의 통신 (화면을 모른다 — tests/duo-sync.test.ts 가 메모리 채널로 두 기기를 돌려 본다).
 * 시아보글 games/bubble/src/duo/session.ts 를 옮겼다 (+ 손님 명령 'gc'). 동기화 방식은 ../net/sync.ts 머리말.
 *
 *  HostSession  (방장): 손님 입력을 받아 틱마다 꺼내 주고(guestInput), 손님 명령은 다음 틱에 넣고(beforeTick),
 *                       쓴 입력 · 명령 줄을 'in' 으로 보낸다. 'need' 가 오면 전체 상태('full').
 *  GuestSession (손님): 받은 줄을 오는 대로 같은 엔진으로 돌리고(update — 확정 상태 run), 내 입력을 로컬 60틱으로 'gi' 로 보내며(frame),
 *                       로컬 틱마다 확정 상태에서 아직 확정 안 된 내 입력 · 명령까지 앞질러 돌린 판을 view 에 넣는다(되감아 다시 돌리기).
 *                       화면은 view 를 그린다 — 내 조작은 혼자 할 때처럼 바로, 상대 캐릭터는 확정된 실제 움직임을 고르게(RemoteTrack).
 * 둘 다 lastHeard() 로 상대 소식이 끊긴 시간을 알려 준다 (끊김 처리는 화면 쪽 main.ts).
 *
 * 보낸 사람 확인: peer(상대 id)를 주면 from 이 그 id 인 메시지만 받는다 (DuoRoom.send 가 from 을 붙인다 — 같은 방 채널의 남이 보낸 것은 버림).
 * 판 끝: 방장은 판이 멈춘 동안(끝남 · 고르는 중) 'hold' { k: 지금 틱 } 를 보낸다 → 손님이 아직 그 틱까지 못 받았으면(마지막 줄을 잃음) 'need'
 *        → 방장이 바로 'full'. 손님은 확정 판이 끝나면(틱으로든 full 로든) onOver 를 한 번 부른다.
 */
import type { NetMsg } from '../net/channel.ts';
import type { CommandKind, GameEvent } from '../rules.ts';
import { DT, Run, type Inputs } from '../game/run.ts';
import {
  BATCH_TICKS, GUEST_BATCH, GuestCommands, GuestFeed, GuestInputQueue, GuestInputs, HostFeed, RemoteTrack, combine2, predictAll, readFull, readGuestCmd,
  readGuestInput, readHostInput, syncHash,
} from '../net/sync.ts';

export interface Link {
  send(m: NetMsg): void;
  onMsg(fn: (m: NetMsg) => void): () => void;
  /** 직접 연결(WebRTC)이면 true — 묶지 않고 틱마다 보낸다 (서버를 거치면 초당 20번 한도) */
  fast?(): boolean;
}

/** 상대가 한 일: 예측이 이 틱 수 안에서 같은 사건을 냈으면 확정 때 다시 내지 않는다 */
const NEAR_TICKS = 20;
/** 한 프레임에 돌리는 확정 틱 최대 (숨긴 탭에서 돌아왔을 때 나눠서) */
const CATCHUP_MAX = 600;
/** 손님 입력 q 가 앞서 나갈 수 있는 틱 (지난 소식 뒤 흐른 시간만큼 + 이만큼) — 터무니없이 큰 q 로 진짜 입력이 막히지 않게 */
export const GI_SLACK = 300;
/** 방장 'hold' 가 말하는 틱보다 손님이 뒤처진 채 이만큼 지나면 마지막 줄을 잃은 것 → 'need' */
const BEHIND_MS = 600;
/** 'hold' 가 이만큼 안 오면 기다림 안내를 끈다 */
const HOLD_SHOW_MS = 1500;

/** 판이 멈춘 까닭 (방장 'hold' 의 w): pick = 친구가 혼자 계속 / 나중에 이어하기를 고르는 중 */
export type HoldWhy = '' | 'pick';

export class HostSession {
  readonly queue = new GuestInputQueue();
  private feed = new HostFeed();
  private needFull = false;
  private off: () => void;
  /** 받은 손님 명령 (다음 틱에 넣는다) · 넣은 마지막 id */
  private cmdIn: { id: number; kind: CommandKind; value: number }[] = [];
  private gotGid = 0;
  usedGid = 0;
  /** 보낸 전체 상태 수 (확인용) */
  fulls = 0;
  /** 받은 손님 입력의 마지막 q · 그때 시각 (q 가 터무니없이 뛰는 것 거르기) */
  private giQ = -1;
  private giAt: number;
  /** 버린 메시지 수 (보낸 사람이 다름 · q 가 너무 뜀 — 확인용) */
  rejected = 0;

  /** peer = 손님 id (주면 from 이 같은 메시지만 받는다) */
  constructor(private link: Link, readonly runId: string, private run: Run, private now: () => number = () => performance.now(), private peer?: string) {
    this.off = link.onMsg((m) => this.onMsg(m));
    this.queue.touch(now());
    this.giAt = now();
    run.beforeTick = () => {
      for (const c of this.cmdIn) { run.queue(1, c.kind, c.value); this.usedGid = c.id; }
      this.cmdIn = [];
    };
    run.afterTick = (arr, cmds, r) => {
      // 혼자 계속: 빈 방에 줄을 보내지 않는다
      if (this.queue.dropped) return;
      const msg = this.feed.add(runId, r.s.tick - 1, combine2(arr[0] ?? 0, arr[1] ?? 0), cmds, this.queue.usedQ, this.usedGid, r.s, link.fast?.() ? 1 : BATCH_TICKS);
      if (msg) link.send(msg);
      if (this.needFull) this.sendFull();
    };
  }

  /** 이번 틱 2P 입력 */
  guestInput(): number { return this.queue.next(this.now(), !!this.link.fast?.()); }

  /** 방장 입력 함수: [내 입력, 손님 입력] */
  inputs(mine: () => number): () => Inputs { return () => [mine(), this.guestInput()]; }

  /** 손님 소식이 끊긴 시간 (ms) */
  lastHeard() { return this.queue.silentMs(this.now()); }

  /** 손님이 끊겼고 혼자 계속한다: 2P 는 이 판 끝까지 0 (엔진에는 'leave' 명령이 따로 간다). 이 뒤로는 아무것도 보내지 않는다 */
  drop() { this.queue.dropped = true; this.cmdIn = []; this.needFull = false; }
  get dropped() { return this.queue.dropped; }

  /** 쌓인 입력 줄을 지금 보낸다 (판을 멈출 때) */
  flush() {
    if (this.queue.dropped) return;
    const rest = this.feed.flush(this.runId, this.queue.usedQ, this.usedGid);
    if (rest) this.link.send(rest);
  }

  /** 기다리는 동안(판이 멈췄을 때 · 끝났을 때) '아직 있어요' + 지금 틱 (손님이 마지막 줄을 잃었는지 알 수 있게) */
  hold(why: HoldWhy = '') {
    if (this.queue.dropped) return;
    this.link.send(why ? { t: 'hold', r: this.runId, k: this.run.s.tick, w: why } : { t: 'hold', r: this.runId, k: this.run.s.tick });
  }

  /** 판이 끝나 닫기 직전: 남은 줄 + 끝난 상태를 한 번 더 (손님이 마지막 줄을 잃었어도 끝 화면으로 가게) */
  finish() {
    if (this.queue.dropped || !this.run.over) return;
    this.sendFull();
  }

  private sendFull() {
    this.needFull = false;
    this.fulls++;
    this.flush();
    this.link.send({ t: 'full', r: this.runId, s: { ...this.run.s, events: [] }, g: this.usedGid });
  }

  private onMsg(m: NetMsg) {
    if (m.r !== this.runId || this.queue.dropped) return;
    if (this.peer !== undefined && m.from !== this.peer) { this.rejected++; return; }
    if (m.t === 'gi') {
      const g = readGuestInput(m, this.runId);
      if (!g) return;
      const t = this.now();
      // 손님 q 는 로컬 60틱으로 는다: 지난 소식 뒤 흐른 시간보다 훨씬 앞선 q 는 버린다 (받아 버리면 그 아래 진짜 입력이 모두 '지난 것'이 된다)
      const first = g.q - g.values.length + 1;
      // 첫 gi 는 기준이 없으니 받는다 (손님이 방장보다 먼저 시작했으면 q 가 이미 커 있다 — 보낸 사람은 위에서 짝으로 확인했다)
      if (this.giQ >= 0 && first > this.giQ + 1 + GI_SLACK + Math.ceil(((t - this.giAt) / DT) * 1.5)) { this.rejected++; return; }
      if (g.q > this.giQ) { this.giQ = g.q; this.giAt = t; }
      this.queue.push(g.q, g.values, t);
    } else if (m.t === 'gc') {
      const c = readGuestCmd(m, this.runId);
      // id 순서대로 한 번씩만: 바로 다음 id 만 받는다. 다시 보낸 것(<= gotGid)은 버리고, 앞 것을 건너뛰고 먼저 온 것(> gotGid + 1)도 버린다
      // — 받아 버리면 늦게 온 앞 명령이 영영 빠진다. 손님은 답(g)이 올 때까지 800ms 마다 남은 것을 id 순서대로 다시 보내므로 틈이 메워진다
      if (c && c.id === this.gotGid + 1 && !this.queue.dropped) { this.gotGid = c.id; this.cmdIn.push(c); }
    } else if (m.t === 'need') {
      this.needFull = true;
      // 판이 멈춰 있으면(끝남 · 고르는 중) 지금 바로
      if (this.run.paused || this.run.over) this.sendFull();
    }
  }

  dispose() { this.off(); this.run.afterTick = null; this.run.beforeTick = null; }
}

export class GuestSession {
  readonly feed: GuestFeed;
  readonly mine = new GuestInputs();
  readonly cmds = new GuestCommands();
  /** 화면이 그리는 판: 확정 상태(run)에서 내 입력을 앞질러 돌린 것. 로컬 틱마다 한 틱씩 넘어간다 (adopt) */
  readonly view: Run;
  /** 마지막 예측에서 확정 상태보다 앞서 돈 틱 수 (확인용) */
  ahead = 0;
  /** 다시 예측한 횟수 · 그 틱 합 (확인용: 되감기 양) */
  rollbacks = 0;
  rolledTicks = 0;
  private off: () => void;
  private lastAt: number;
  private needAt = -Infinity;
  private started = false;
  private localAcc = 0;
  /** 이미 낸 사건 ('틱:내용' → 틱) — 다시 돌린 예측에서 같은 사건을 두 번 내지 않는다 */
  private fired = new Map<string, number>();
  /** 예측 창 밖에서 확정된 틱의 사건 */
  private pending: { n: number; events: GameEvent[] }[] = [];
  /** 마지막으로 예측한 틱 번호 */
  private frontier = 0;
  /** 상대 캐릭터: 확정된 틱의 실제 모습을 고르게 틀어 준다 (예측하지 않는다) */
  readonly track = new RemoteTrack();
  /** 이번 update 에서 틱을 돈 시각 */
  private ranAt = 0;
  /** 방장이 마지막으로 쓴 내 q (추정) */
  private confirmedQ = -1;
  private hostLast = 0;
  /** 지문이 달랐던 횟수 · 전체 상태를 받은 횟수 (테스트 · 확인용) */
  desyncs = 0;
  resyncs = 0;
  /** 내 입력을 보낸다 (판이 끝나면 끈다) */
  sending = true;
  /** 확정 판이 끝났을 때 한 번 (틱으로 끝났든 full 로 끝난 상태를 받았든 — full 은 사건을 내지 않는다) */
  onOver: (() => void) | null = null;
  private overFired = false;
  /** 마지막 'hold' 시각 · 까닭 */
  private holdAt = -Infinity;
  private holdWhy: HoldWhy = '';
  /** 방장 'hold' 의 틱보다 뒤처진 것을 처음 본 시각 */
  private behindAt = -Infinity;
  /** 버린 메시지 수 (보낸 사람이 다름 — 확인용) */
  rejected = 0;

  /** peer = 방장 id (주면 from 이 같은 메시지만 받는다) */
  constructor(private link: Link, readonly runId: string, readonly run: Run, readonly me: number, private now: () => number = () => performance.now(), private peer?: string) {
    this.lastAt = now();
    this.feed = new GuestFeed(run.s.tick);
    run.record = false;
    this.view = new Run(structuredClone(run.s));
    this.view.record = false;
    // 장면(PlayScene)은 view 를 그냥 Run 처럼 그리고 update 를 부른다 → 받은 줄을 확정 판에 돌리고(update) 내 입력을 보내며 예측(frame)
    this.view.update = (deltaMs: number, input: () => Inputs) => {
      const n = this.update();
      this.frame(deltaMs, () => { const v = input(); return typeof v === 'number' ? v : v[this.me] ?? 0; });
      return n;
    };
    this.frontier = run.s.tick;
    this.off = link.onMsg((m) => this.onMsg(m));
    run.afterTick = (_arr, _cmds, r) => {
      const idx = r.s.tick - 1;
      const h = this.feed.hashAt(idx);
      if (h && h !== syncHash(r.s)) { this.desyncs++; this.askFull(true); }
      const q = this.feed.qAt(idx);
      this.confirmedQ = q ?? this.confirmedQ + 1;
      const g = this.feed.gAt(idx);
      if (g !== null) this.cmds.ack(g);
      const other = r.s.players[1 - this.me];
      if (other) this.track.push(r.s.tick, other, this.ranAt);
      if (r.s.tick > this.frontier) { if (r.s.events.length) this.pending.push({ n: r.s.tick, events: r.s.events.slice() }); }
      else {
        // 예측 창 안에서 확정된 틱: 상대(방장)가 한 일은 예측이 미리 알 수 없다 — 이미 낸 것이 아니면 지금 낸다
        const late = r.s.events.filter((e) => 'p' in e && e.p !== this.me && !this.firedNear(r.s.tick, e));
        if (late.length) this.pending.push({ n: r.s.tick, events: late });
      }
    };
  }

  private firedNear(n: number, e: GameEvent): boolean {
    const body = JSON.stringify(e);
    for (const [k, at] of this.fired) if (Math.abs(at - n) <= NEAR_TICKS && k.slice(k.indexOf(':') + 1) === body) return true;
    return false;
  }

  /** 방장 소식이 끊긴 시간 (ms) */
  lastHeard() { return this.now() - this.lastAt; }

  /** 내 명령 (링 · 이어하기 · 상점 · 갈림길 · 저주 무기 · 건너뛰기): 방장에게 보내고, 답이 올 때까지 예측에 넣는다 */
  command(kind: CommandKind, value: number) {
    if (!this.sending) return;
    const c = this.cmds.add(kind, value, this.now());
    this.link.send({ t: 'gc', r: this.runId, id: c.id, k: kind, v: value });
  }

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
    if (this.sending) for (const c of this.cmds.due(this.now())) this.link.send({ t: 'gc', r: this.runId, id: c.id, k: c.kind, v: c.value });
    if (ticks && this.started) this.repredict();
    this.view.acc = this.localAcc;
  }

  /** 받은 줄을 오는 대로 확정 상태에 돌린다 (완충 없음 — 늦게 온 만큼은 예측이 덮는다). 돈 틱 수 */
  update(): number {
    let n = 0;
    this.ranAt = this.now();
    // 틈이 난 채로 기다리는 중: 'need' 나 답 'full' 이 사라졌을 수 있어 1초마다 다시 묻는다 (방장 줄이 멈춰도)
    if (this.feed.gap) this.askFull();
    while (n < CATCHUP_MAX && !this.run.over) {
      const x = this.feed.take();
      if (!x) break;
      this.hostLast = x.inputs[this.me === 1 ? 0 : 1];
      this.run.tick(x.inputs, x.cmds);
      n++;
    }
    if (n) this.started = true;
    this.checkOver();
    return n;
  }

  private checkOver() {
    if (this.overFired || !this.run.over) return;
    this.overFired = true;
    this.onOver?.();
  }

  /** 방장이 판을 멈추고 기다리는 중이면 그 까닭 ('pick' = 친구가 고르는 중), 아니면 null */
  holding(): HoldWhy | null { return this.now() - this.holdAt < HOLD_SHOW_MS ? this.holdWhy : null; }

  /** 확정 상태 + 아직 확정 안 된 내 입력 · 명령 → 그릴 판 (사건은 '틱:내용' 마다 한 번만) */
  private repredict() {
    const base = this.run.s.tick;
    const r = predictAll(this.run.s, this.me, this.hostLast, this.mine.after(this.confirmedQ), this.cmds.pending);
    this.rollbacks++;
    this.rolledTicks += r.steps.length;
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
    this.frontier = base + r.steps.length;
    // 상대 캐릭터는 확정된 실제 모습을 고르게 (예측한 것 대신)
    const o = 1 - this.me;
    if (r.s.players[o]) { const t = this.track.sample(this.now()); if (t) r.s.players[o] = t; }
    this.view.adopt(r.s, events);
  }

  private askFull(force = false) {
    const t = this.now();
    if (!force && t - this.needAt < 1000) return;
    this.needAt = t;
    this.link.send({ t: 'need', r: this.runId, k: this.feed.expected });
  }

  private onMsg(m: NetMsg) {
    if (m.r !== this.runId) return;
    if (this.peer !== undefined && m.from !== this.peer) { this.rejected++; return; }
    if (m.t === 'in') {
      const v = readHostInput(m, this.runId);
      if (!v) return;
      this.lastAt = this.now();
      if (this.feed.push(v) === 'gap') this.askFull();
    } else if (m.t === 'full') {
      const f = readFull(m, this.runId, this.run.s.players.length);
      if (!f) return;
      this.lastAt = this.now();
      this.resyncs++;
      this.run.reset(f.s);
      this.feed.reset(f.s.tick);
      this.cmds.ack(f.g);
      this.track.reset();
      // 같은 틱 번호로 갈아 끼울 수도 있어 낸 사건 기록을 버린다
      this.fired.clear();
      this.pending = [];
      this.frontier = f.s.tick;
      this.started = true;
      this.behindAt = -Infinity;
      this.checkOver();
    } else if (m.t === 'hold') {
      const t = this.now();
      this.lastAt = t;
      this.holdAt = t;
      this.holdWhy = m.w === 'pick' ? 'pick' : '';
      // 방장은 멈췄는데 나는 그 틱까지 못 받았다: 잠깐(오는 중일 수 있다) 지나도 그대로면 마지막 줄을 잃은 것 → 전체 상태
      const k = typeof m.k === 'number' && Number.isInteger(m.k) ? m.k : -1;
      if (k > this.feed.expected && !this.run.over) {
        if (this.behindAt === -Infinity) this.behindAt = t;
        else if (t - this.behindAt >= BEHIND_MS) this.askFull();
      } else this.behindAt = -Infinity;
    }
  }

  dispose() { this.off(); this.run.afterTick = null; }
}
