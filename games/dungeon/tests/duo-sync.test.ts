/**
 * 둘이 하기 동기화 (src/net/sync.ts · src/duo/session.ts): 두 기기를 가짜 시간 · 가짜 망(지연 · 흔들림 · 잃어버림 · 순서 바뀜)으로
 * 봇 입력 · 봇 명령을 넣어 돌리고, 손님의 확정 상태가 방장과 같은지(hashState), 방장 기록을 서버처럼 다시 돌리면 같은지 본다.
 */
import { describe, expect, it } from 'vitest';
import {
  INPUT, cloneState, createGame, decodeCommands, hashState, replayInto, type ClassId, type Command, type GameState,
} from '../src/rules.ts';
import { Run } from '../src/game/run.ts';
import { GuestSession, HostSession, type Link } from '../src/duo/session.ts';
import { defang,
  GuestCommands, GuestFeed, GuestInputQueue, HostFeed, RemoteTrack, combine2, decodeRuns, encodeRuns, predictAll, readGuestCmd, readHostInput, split2,
} from '../src/net/sync.ts';
import type { NetMsg } from '../src/net/channel.ts';
import { botCommands, botInput, newBotMemo } from '../src/bot.ts';
import { chunkResult, newRunState } from '../../../supabase/functions/_shared/dungeon/server.ts';

// ---------------- 가짜 망 ----------------

/** 시드 난수 (테스트가 늘 같게) */
function rng(seed: number) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

interface NetOpts {
  /** 기본 지연 · 흔들림 (ms) */
  lat: number;
  jitter: number;
  /** 가끔 크게 늦음 (확률, ms) */
  spike?: [number, number];
  /** 잃어버림 확률 */
  loss?: number;
  /** 순서대로 (WebRTC 처럼) — false 면 흔들림만큼 순서가 바뀐다 (방 채널) */
  ordered?: boolean;
  /** 직접 연결이라 틱마다 보냄 */
  fast?: boolean;
}

class Sim {
  t = 0;
  private q: { at: number; seq: number; to: 'h' | 'g'; m: NetMsg }[] = [];
  private seq = 0;
  private fns = { h: new Set<(m: NetMsg) => void>(), g: new Set<(m: NetMsg) => void>() };
  private lastAt = { h: 0, g: 0 };
  sent = { h: 0, g: 0, lost: 0 };
  lossOn = true;
  /** 이쪽이 보내는 것을 모두 잃는다 */
  cut = { h: false, g: false };
  constructor(public o: NetOpts, private r = rng(7)) {}
  link(me: 'h' | 'g'): Link {
    const to = me === 'h' ? 'g' : 'h';
    return {
      send: (m0) => {
        this.sent[me]++;
        // DuoRoom.send 처럼 보낸 사람을 붙인다
        const m = m0.from === undefined ? { ...m0, from: me } : m0;
        if (this.cut[me] || (this.lossOn && this.o.loss && this.r() < this.o.loss)) { this.sent.lost++; return; }
        let d = this.o.lat + this.r() * this.o.jitter;
        if (this.o.spike && this.r() < this.o.spike[0]) d += this.o.spike[1];
        let at = this.t + d;
        if (this.o.ordered) { at = Math.max(at, this.lastAt[to]); this.lastAt[to] = at; }
        this.q.push({ at, seq: this.seq++, to, m: JSON.parse(JSON.stringify(m)) as NetMsg });
      },
      onMsg: (fn) => { this.fns[me].add(fn); return () => { this.fns[me].delete(fn); }; },
      fast: () => !!this.o.fast,
    };
  }
  /** 가짜 메시지를 그대로 (from 을 붙이지 않고) 바로 다음 deliver 에 넣는다 */
  raw(to: 'h' | 'g', m: NetMsg) { this.q.push({ at: this.t, seq: this.seq++, to, m }); }
  /** 지금까지 도착한 것을 전한다 */
  deliver() {
    this.q.sort((a, b) => a.at - b.at || a.seq - b.seq);
    while (this.q.length && this.q[0].at <= this.t) {
      const x = this.q.shift()!;
      for (const f of [...this.fns[x.to]]) f(x.m);
    }
  }
  get inFlight() { return this.q.length; }
}

interface Pair {
  sim: Sim;
  host: Run;
  guest: Run;
  hs: HostSession;
  gs: GuestSession;
  start: GameState;
  /** 방장 틱별 지문 */
  hostHash: Map<number, string>;
  guestCmds: number;
  hostCmds: number;
  frames: number;
  /** 한 손님 프레임에 예측으로 다시 돈 틱 (최대) */
  maxAhead: number;
}

function makePair(o: NetOpts, classes: [ClassId, ClassId] = ['knight', 'cleric'], seed = 4242, start?: GameState): Pair {
  const sim = new Sim(o);
  const s0 = start ?? newRunState(seed, classes);
  const host = new Run(cloneState(s0));
  const guest = new Run(JSON.parse(JSON.stringify(s0)) as GameState);
  const now = () => sim.t;
  const hs = new HostSession(sim.link('h'), 'run1', host, now, 'g');
  const gs = new GuestSession(sim.link('g'), 'run1', guest, 1, now, 'h');
  return { sim, host, guest, hs, gs, start: cloneState(s0), hostHash: new Map(), guestCmds: 0, hostCmds: 0, frames: 0, maxAhead: 0 };
}

/**
 * 두 기기를 frames 프레임 돌린다 (방장 · 손님 모두 14~20ms 흔들리는 프레임). 방장 = 1P 봇, 손님 = 2P 봇 (예측한 판을 보고 누름).
 * until(host 상태) 이 참이면 멈춘다.
 */
function play(p: Pair, maxMs: number, until: (s: GameState) => boolean, hooks: { atMs?: number; fn?: (p: Pair) => void } = {}) {
  const r = rng(99);
  const m0 = newBotMemo(), m1 = newBotMemo();
  const hostIn = () => {
    const s = p.host.s;
    for (const c of botCommands(s, 0, m0)) { p.host.queue(0, c.kind, c.value); p.hostCmds++; }
    return [botInput(s, 0, m0), p.hs.guestInput()];
  };
  let hostNext = 0, guestNext = 3;
  let hookDone = false;
  const end = p.sim.t + maxMs;
  let lastG = p.sim.t, lastH = p.sim.t;
  while (p.sim.t < end) {
    const t = Math.min(hostNext, guestNext);
    p.sim.t = t;
    p.sim.deliver();
    if (t === hostNext) {
      const before = p.host.s.tick;
      p.host.update(t - lastH, hostIn);
      lastH = t;
      if (p.host.s.tick !== before) p.hostHash.set(p.host.s.tick, hashState(p.host.s));
      hostNext = t + 14 + r() * 6;
      if (until(p.host.s)) break;
    } else {
      const v = p.gs.view.s;
      // 손님 봇의 명령: 같은 것을 아직 기다리는 중이면 다시 내지 않는다
      for (const c of botCommands(v, 1, m1)) {
        if (p.gs.cmds.pending.some((x) => x.kind === c.kind && x.value === c.value)) continue;
        p.gs.command(c.kind, c.value);
        p.guestCmds++;
      }
      p.gs.view.update(t - lastG, () => botInput(p.gs.view.s, 1, m1));
      lastG = t;
      p.frames++;
      p.maxAhead = Math.max(p.maxAhead, p.gs.ahead);
      guestNext = t + 14 + r() * 6;
    }
    if (!hookDone && hooks.atMs !== undefined && p.sim.t >= hooks.atMs) { hookDone = true; hooks.fn?.(p); }
  }
}

/** 방장을 멈추고 남은 것을 보낸 뒤 손님이 다 받을 때까지 */
function drain(p: Pair) {
  p.sim.lossOn = false;
  p.host.paused = true;
  p.hs.flush();
  for (let i = 0; i < 400; i++) {
    p.sim.t += 20;
    p.sim.deliver();
    p.gs.view.update(20, () => 0);
    if (p.guest.s.tick === p.host.s.tick && !p.sim.inFlight) break;
    // 판이 멈춘 뒤에 틈을 알면 'need' → 방장이 바로 'full'
  }
}

/** 방장 기록을 서버처럼 처음 상태부터 다시 돌린다 */
function serverReplay(p: Pair) {
  const s = cloneState(p.start);
  const c = p.host.cut();
  replayInto(s, c.log, c.cmds);
  return { s, cmds: decodeCommands(c.cmds) };
}

const reached2 = (s: GameState) => s.chapter >= 2 && s.phase === 'play';

// ---------------- 작은 조각 ----------------

describe('줄임 글자 · 메시지', () => {
  it('입력 22비트(1P | 2P<<11) 를 줄였다 풀어도 같다', () => {
    const vals = [0, 0, combine2(2047, 2047), combine2(INPUT.ATTACK, INPUT.JUMP), 5, 5, 5];
    expect(decodeRuns(encodeRuns(vals), (1 << 22) - 1, 100)).toEqual(vals);
    expect(split2(combine2(INPUT.LEFT | INPUT.ATTACK, INPUT.DASH))).toEqual([INPUT.LEFT | INPUT.ATTACK, INPUT.DASH]);
    expect(decodeRuns('zzzzzz:1', 1e9, 10)).toBeNull();
  });
  it('방장 줄: 명령은 그 묶음의 틱 안에 있어야 받는다 · 손님 명령은 고를 수 있는 것만', () => {
    const f = new HostFeed();
    const s = createGame({ seed: 1, players: [{ cls: 'knight' }, { cls: 'mage' }] });
    const cmd: Command = { tick: 10, p: 1, kind: 'buy', value: 3 };
    expect(f.add('r', 9, 1, [], 0, 0, s, 4)).toBeNull();
    const msg = f.add('r', 10, 1, [cmd], 0, 2, s, 4)!;
    const v = readHostInput(msg, 'r')!;
    expect(v.k).toBe(9);
    expect(v.cmds).toEqual([cmd]);
    expect(v.g).toBe(2);
    expect(readHostInput({ ...msg, c: '1.1.buy.3' }, 'r')).toBeNull();
    expect(readGuestCmd({ t: 'gc', r: 'r', id: 1, k: 'leave', v: 0 }, 'r')).toBeNull();
    expect(readGuestCmd({ t: 'gc', r: 'r', id: 1, k: 'route', v: 1 }, 'r')).toEqual({ id: 1, kind: 'route', value: 1 });
  });
  it('손님 줄: 틈이 생기면 gap · 명령은 그 틱에 꺼낸다', () => {
    const g = new GuestFeed(100);
    expect(g.push({ k: 100, values: [1, 2], q: 0, cmds: [{ tick: 101, p: 0, kind: 'skip', value: 0 }], g: -1, h: null })).toBe('ok');
    expect(g.take()).toEqual({ idx: 100, inputs: [1, 0], cmds: [] });
    expect(g.take()?.cmds).toEqual([{ tick: 101, p: 0, kind: 'skip', value: 0 }]);
    expect(g.push({ k: 105, values: [1], q: 0, cmds: [], g: -1, h: null })).toBe('gap');
  });
  it('손님 명령 gc 가 순서가 바뀌어 와도 (2 → 1) 빠지지 않는다: 방장은 바로 다음 id 만 받고, 다시 보낸 2 로 틈을 메운다', () => {
    const run = new Run(createGame({ seed: 1, players: [{ cls: 'knight' }, { cls: 'mage' }] }));
    let deliver: (m: NetMsg) => void = () => {};
    const link: Link = { send: () => {}, onMsg: (fn) => { deliver = fn; return () => {}; } };
    const hs = new HostSession(link, 'r', run, () => 0);
    const gc = (id: number, v: number): NetMsg => ({ t: 'gc', r: 'r', id, k: 'skip', v });
    deliver(gc(2, 0)); // 2 가 먼저 (1 은 늦게) → 아직 받지 않는다
    run.tick([0, 0]);
    expect(hs.usedGid).toBe(0);
    deliver(gc(1, 0));
    run.tick([0, 0]);
    expect(hs.usedGid).toBe(1);
    deliver(gc(1, 0)); // 다시 보낸 1 은 버린다
    deliver(gc(2, 0)); // 손님이 800ms 뒤 다시 보낸 2
    run.tick([0, 0]);
    expect(hs.usedGid).toBe(2);
    const got = decodeCommands(run.cut().cmds).filter((c) => c.p === 1).map((c) => c.kind);
    expect(got).toEqual(['skip', 'skip']);
    // 손님 쪽: 다시 보낼 때 가장 앞(낮은 id)부터, 답 g 는 g 이하만 지운다
    const gcs = new GuestCommands();
    gcs.add('skip', 0, 0); gcs.add('route', 1, 0); gcs.add('route', 0, 0);
    gcs.ack(1);
    expect(gcs.due(10_000).map((c) => c.id)).toEqual([2, 3]);
  });
  it('방장 쪽 손님 입력 줄: 한 번 몰려와 밀린 줄은 줄어든다 · 넘쳐도 연타가 합쳐지지 않는다', () => {
    const A = INPUT.ATTACK, R = INPUT.RIGHT;
    // 12틱이 한꺼번에 온 뒤 1틱씩 넣고 꺼내기 → 줄이 여유 (DRAIN_KEEP) 안팎으로 줄어든다
    const q = new GuestInputQueue();
    let n = 0;
    q.push(11, Array.from({ length: 12 }, () => R), 0); n = 12;
    for (let t = 0; t < 600; t++) { q.push(n, [R], t * 16); n++; q.next(t * 16, true); }
    expect(q.size).toBeLessThanOrEqual(3);
    expect(q.drained).toBeGreaterThan(0);
    // 공격 3연타 (누름 · 뗌 번갈아) 가 밀린 줄에 한꺼번에 닿아도 방장이 꺼내는 값에 누른 순간이 3번
    const q2 = new GuestInputQueue();
    q2.push(7, [0, 0, 0, 0, 0, 0, 0, 0], 0);
    q2.push(19, [A, 0, 0, A, 0, 0, A, 0, 0, 0, 0, 0], 0);
    let prev = 0, presses = 0;
    for (let t = 0; t < 40; t++) { const v = q2.next(t * 16, false); if (v & A & ~prev) presses++; prev = v; }
    expect(presses).toBe(3);
    // 줄이는 동안에도 누름 사이의 뗌은 남는다 (A · 0 · A 를 직접 연결 빠르기로)
    const q3 = new GuestInputQueue();
    let m = 0, p3 = 0, last3 = 0;
    q3.push(9, Array.from({ length: 10 }, () => 0), 0); m = 10;
    for (let t = 0; t < 300; t++) {
      const v = t % 6 < 2 ? A : 0;
      q3.push(m, [v], t * 16); m++;
      const u = q3.next(t * 16, true); if (u & A & ~last3) p3++; last3 = u;
    }
    for (let t = 0; t < 30; t++) { const u = q3.next(5000 + t, true); if (u & A & ~last3) p3++; last3 = u; }
    expect(p3).toBe(50);
  });

  it('방장 쪽 손님 입력 줄: 밀리면 앞을 버리되 누름은 남긴다', () => {
    const q = new GuestInputQueue();
    q.push(11, [INPUT.ATTACK, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], 0);
    expect(q.next(0) & INPUT.ATTACK).toBeTruthy();
  });
  it('예측: 내 입력이 바로 보인다 (확정 상태는 그대로)', () => {
    const s = createGame({ seed: 3, players: [{ cls: 'knight' }, { cls: 'mage' }] });
    s.phase = 'play';
    const h = hashState(s);
    const r = predictAll(s, 1, 0, Array(30).fill(INPUT.RIGHT));
    expect(r.steps.length).toBe(30);
    expect(r.s.players[1].x).toBeGreaterThan(s.players[1].x);
    expect(hashState(s)).toBe(h);
  });
  it('상대 캐릭터 재생: 늦게 · 고르게 · 숨은 방은 사이를 긋지 않음', () => {
    const tr = new RemoteTrack();
    const s = createGame({ seed: 3, players: [{ cls: 'knight' }, { cls: 'mage' }] });
    const h = s.players[0];
    for (let n = 0; n < 40; n++) tr.push(n, { ...h, x: n * 100 }, Math.floor(n / 4) * 66.7 + 30);
    tr.sample(380);
    const a = tr.sample(400)!;
    expect(a.x).toBeGreaterThan(1000);
    expect(a.x).toBeLessThan(39 * 100);
    expect(tr.delay).toBeGreaterThanOrEqual(2);
  });
});

// ---------------- 두 기기 ----------------

describe('두 기기 (봇 둘, 가짜 망)', () => {
  it('직접 연결(순서대로 · 40~150ms + 가끔 300ms): 1장을 끝까지 · 상점 · 갈림길 · 2장 시작 — 손님 확정 = 방장, 서버 다시 돌리기 = 방장', () => {
    // 시드 5 (규칙 17 에서 다시 고름): 손님 봇이 상점에서 실제로 무언가 사는 판 (아래 'buy' 확인 — 규칙을 바꿔 금화가 달라지면 시드를 다시 고른다)
    const p = makePair({ lat: 40, jitter: 110, spike: [0.02, 300], ordered: true, fast: true }, ['knight', 'cleric'], 5);
    play(p, 40 * 60_000, reached2);
    expect(reached2(p.host.s)).toBe(true);
    drain(p);
    expect(p.guest.s.tick).toBe(p.host.s.tick);
    expect(hashState(p.guest.s)).toBe(hashState(p.host.s));
    expect(p.gs.desyncs).toBe(0);
    expect(p.gs.resyncs).toBe(0);
    const { s, cmds } = serverReplay(p);
    expect(hashState(s)).toBe(hashState(p.host.s));
    // 두 사람의 명령이 다 기록에 (상점 · 갈림길 포함)
    const kinds = (pl: number) => new Set(cmds.filter((c) => c.p === pl).map((c) => c.kind));
    expect(kinds(1).has('buy')).toBe(true);
    expect(kinds(1).has('shopDone')).toBe(true);
    expect(kinds(1).has('route')).toBe(true);
    expect(kinds(0).has('route')).toBe(true);
    expect(p.host.s.players[1].routePick).toBe(-1);
    // 예측이 실제로 앞서 돌았다
    expect(p.maxAhead).toBeGreaterThan(2);
    console.log(`[직접] 틱 ${p.host.s.tick} · 손님 명령 ${p.guestCmds} · 방장 명령 ${p.hostCmds} · 예측 ${p.gs.rollbacks}번 평균 ${(p.gs.rolledTicks / p.gs.rollbacks).toFixed(1)}틱 최대 ${p.maxAhead}틱 · 방장 캐릭터 늦춤 ${p.gs.track.delay.toFixed(1)}틱 멈춤 ${p.gs.track.stalls}`);
  });

  it('서버 거침(4틱 묶음 · 150~300ms · 3% 잃어버림 · 순서 바뀜): 틈 → need → full 로 다시 맞추고 끝은 같다', () => {
    const p = makePair({ lat: 150, jitter: 150, loss: 0.03, ordered: false, fast: false }, ['elf', 'thief'], 777);
    play(p, 40 * 60_000, reached2);
    expect(reached2(p.host.s)).toBe(true);
    drain(p);
    expect(p.guest.s.tick).toBe(p.host.s.tick);
    expect(hashState(p.guest.s)).toBe(hashState(p.host.s));
    expect(p.gs.resyncs).toBeGreaterThan(0);
    const { s, cmds } = serverReplay(p);
    expect(hashState(s)).toBe(hashState(p.host.s));
    expect(cmds.some((c) => c.p === 1 && c.kind === 'shopDone')).toBe(true);
    expect(cmds.some((c) => c.p === 1 && c.kind === 'route')).toBe(true);
    console.log(`[서버 거침] 틱 ${p.host.s.tick} · 잃어버림 ${p.sim.sent.lost}/${p.sim.sent.h + p.sim.sent.g} · 다시 맞춤 ${p.gs.resyncs} · 지문 다름 ${p.gs.desyncs} · 예측 평균 ${(p.gs.rolledTicks / p.gs.rollbacks).toFixed(1)}틱 최대 ${p.maxAhead}틱 · 방장 캐릭터 늦춤 ${p.gs.track.delay.toFixed(1)}틱`);
  });

  it('손님이 판 도중에 나감: 방장이 leave 명령 → 혼자 계속 (alone) · 기록은 서버와 같다', () => {
    const p = makePair({ lat: 60, jitter: 60, ordered: true, fast: true }, ['knight', 'mage'], 31);
    let leftAt = -1;
    play(p, 3 * 60_000, (s) => leftAt >= 0 && s.tick > leftAt + 600, {
      atMs: 40_000,
      fn: (q) => {
        // 손님 화면: 'leave' 를 보내고 판을 멈춘다 → 방장: 2P 입력은 0, 엔진에 나가기 명령
        q.gs.sending = false;
        q.gs.dispose();
        q.hs.drop();
        q.host.queue(1, 'leave', 0);
        leftAt = q.host.s.tick;
      },
    });
    expect(p.host.s.players[1].mode).toBe('gone');
    expect(chunkResult(p.host.s).alone).toBe(true);
    const { s } = serverReplay(p);
    expect(hashState(s)).toBe(hashState(p.host.s));
  });

  it('손님 상태가 어긋나면(일부러 망가뜨림) 지문으로 알아채고 전체 상태로 다시 맞춘다', () => {
    const p = makePair({ lat: 50, jitter: 50, ordered: true, fast: true }, ['knight', 'cleric'], 5);
    play(p, 60_000, () => false, { atMs: 20_000, fn: (q) => { q.guest.s.players[0].gold += 7; } });
    expect(p.gs.desyncs).toBeGreaterThan(0);
    expect(p.gs.resyncs).toBeGreaterThan(0);
    expect(p.hs.fulls).toBeGreaterThan(0);
    drain(p);
    expect(hashState(p.guest.s)).toBe(hashState(p.host.s));
  });
});

/** 방장은 멈춘 채 (끝남 · 고르는 중) 0.4초마다 hold, 손님은 20ms 프레임 — ms 동안 */
function idle(p: Pair, ms: number, holdWhy?: 'pick') {
  let nextHold = p.sim.t;
  const end = p.sim.t + ms;
  while (p.sim.t < end) {
    p.sim.t += 20;
    p.sim.deliver();
    if (p.sim.t >= nextHold) { p.hs.hold(holdWhy); nextHold = p.sim.t + 400; }
    p.gs.view.update(20, () => 0);
  }
}

describe('판 끝 · 끊김 · 보낸 사람 (리뷰에서 찾은 것)', () => {
  it('방장의 마지막 줄을 잃어도: hold { k } 로 뒤처진 것을 알고 need → 끝난 상태 full → 손님 onOver', () => {
    const p = makePair({ lat: 50, jitter: 30, ordered: true, fast: true }, ['knight', 'mage'], 11);
    let overs = 0;
    p.gs.onOver = () => { overs++; };
    play(p, 8_000, () => false);
    // 방장 → 손님 줄을 끊고 조금 더 돈 뒤 판이 끝남 (마지막 줄들을 손님이 못 받는다)
    p.sim.cut.h = true;
    for (let i = 0; i < 30; i++) p.host.update(1000 / 60, () => [0, p.hs.guestInput()]);
    p.host.s.phase = 'over';
    p.hs.flush();
    idle(p, 300);
    expect(p.guest.s.tick).toBeLessThan(p.host.s.tick);
    expect(overs).toBe(0);
    p.sim.cut.h = false;
    idle(p, 3000);
    expect(p.guest.over).toBe(true);
    expect(p.guest.s.tick).toBe(p.host.s.tick);
    expect(overs).toBe(1);
    expect(p.hs.fulls).toBeGreaterThan(0);
  });

  it('판을 닫기 직전 finish(): 끝난 상태를 한 번 더 보내 손님이 끝 화면으로', () => {
    const p = makePair({ lat: 50, jitter: 30, ordered: true, fast: true }, ['elf', 'cleric'], 12);
    let overs = 0;
    p.gs.onOver = () => { overs++; };
    play(p, 5_000, () => false);
    p.sim.cut.h = true;
    for (let i = 0; i < 10; i++) p.host.update(1000 / 60, () => [0, p.hs.guestInput()]);
    p.host.s.phase = 'over';
    p.sim.cut.h = false;
    p.hs.finish();
    p.hs.dispose();
    for (let i = 0; i < 20; i++) { p.sim.t += 20; p.sim.deliver(); p.gs.view.update(20, () => 0); }
    expect(p.guest.over).toBe(true);
    expect(overs).toBe(1);
  });

  it("고르는 중 hold('pick') 은 손님이 알 수 있다 · 끊기면 사라진다", () => {
    const p = makePair({ lat: 40, jitter: 20, ordered: true, fast: true });
    play(p, 3_000, () => false);
    p.host.paused = true;
    p.hs.flush();
    idle(p, 1000, 'pick');
    expect(p.gs.holding()).toBe('pick');
    expect(p.gs.lastHeard()).toBeLessThan(1000);
    p.sim.cut.h = true;
    idle(p, 2000, 'pick');
    expect(p.gs.holding()).toBe(null);
  });

  it('혼자 계속(drop) 뒤로 방장은 손님에게 아무것도 보내지 않는다 (줄 · hold · need 에 대한 full 모두)', () => {
    const p = makePair({ lat: 40, jitter: 20, ordered: true, fast: true });
    play(p, 3_000, () => false);
    p.hs.drop();
    const sent = p.sim.sent.h;
    const fulls = p.hs.fulls;
    for (let i = 0; i < 120; i++) {
      p.sim.t += 1000 / 60;
      p.host.update(1000 / 60, () => [0, p.hs.guestInput()]);
      if (i % 30 === 0) { p.sim.link('g').send({ t: 'need', r: 'run1', k: 0 }); p.hs.hold(); p.hs.flush(); }
      p.sim.deliver();
    }
    p.host.paused = true;
    p.sim.link('g').send({ t: 'need', r: 'run1', k: 0 });
    p.sim.t += 100;
    p.sim.deliver();
    expect(p.sim.sent.h).toBe(sent);
    expect(p.hs.fulls).toBe(fulls);
  });

  it('보낸 사람이 다르거나 없는 메시지는 버린다 · 터무니없이 큰 손님 q 는 진짜 입력을 막지 못한다', () => {
    const p = makePair({ lat: 40, jitter: 20, ordered: true, fast: true }, ['knight', 'thief'], 21);
    play(p, 3_000, () => false);
    const tick = p.guest.s.tick;
    // 손님에게: 남(from 'x') · from 없음 — 끝난 상태 full · 끝 줄
    const bad = { ...cloneState(p.host.s), phase: 'over' as const, events: [] };
    p.sim.raw('g', { t: 'full', r: 'run1', s: bad, g: 0, from: 'x' });
    p.sim.raw('g', { t: 'full', r: 'run1', s: bad, g: 0 });
    p.sim.raw('g', { t: 'in', r: 'run1', k: p.guest.s.tick + 1, l: '0', q: 0 });
    // 방장에게: 남이 보낸 손님 명령 · from 없는 need · q 가 터무니없는 gi
    p.sim.raw('h', { t: 'gc', r: 'run1', id: 1, k: 'continue', v: 1, from: 'x' });
    p.sim.raw('h', { t: 'need', r: 'run1', k: 0 });
    p.sim.raw('h', { t: 'gi', r: 'run1', q: 1e9, l: encodeRuns([0, 0, 0, 0]), from: 'g' });
    p.sim.deliver();
    expect(p.gs.rejected).toBe(3);
    expect(p.hs.rejected).toBe(3);
    expect(p.gs.resyncs).toBe(0);
    expect(p.guest.over).toBe(false);
    expect(p.guest.s.tick).toBe(tick);
    // 그 뒤로도 손님 입력이 그대로 쓰이고 두 기기가 같다
    const usedQ = p.hs.queue.usedQ;
    play(p, 3_000, () => false);
    expect(p.hs.queue.usedQ).toBeGreaterThan(usedQ + 60);
    expect(p.hs.queue.usedQ).toBeLessThan(1e6);
    drain(p);
    expect(hashState(p.guest.s)).toBe(hashState(p.host.s));
    expect(p.hs.fulls).toBe(0);
  });
});

describe('예측 성능 (PRD: 90틱 다시 계산 4ms 이내 — 이 PC 기준 참고값)', () => {
  it('2장 상태에서 90틱 예측 시간', () => {
    const p = makePair({ lat: 40, jitter: 20, ordered: true, fast: true });
    play(p, 90_000, () => false);
    const s = p.host.s;
    const mine = Array.from({ length: 90 }, (_, i) => (i % 3 ? INPUT.RIGHT | INPUT.ATTACK : INPUT.ATTACK));
    for (let i = 0; i < 5; i++) predictAll(s, 1, INPUT.ATTACK, mine);
    const t0 = performance.now();
    const N = 30;
    for (let i = 0; i < N; i++) predictAll(s, 1, INPUT.ATTACK, mine);
    const ms = (performance.now() - t0) / N;
    console.log(`[성능] 90틱 예측 한 번 ${ms.toFixed(2)}ms (요괴 ${s.enemies.length} · 투사체 ${s.shots.length})`);
    expect(ms).toBeLessThan(20);
  });
});

describe('상대가 보낸 상태에서 HTML 이 될 수 있는 글자를 뺀다', () => {
  const BAD = '<img src=x onerror=1>';
  const wrap = (n: number): unknown => { let v: unknown = BAD; for (let i = 0; i < n; i++) v = [v]; return v; };
  it('몇 겹으로 싸도 화면 글자에 < 가 남지 않는다', () => {
    for (const n of [0, 1, 2, 37, 38, 39, 40, 41, 45, 200]) {
      const s = defang({ players: [{ score: wrap(n) }] }) as unknown as { players: { score: unknown }[] };
      expect(`${s.players[0].score}`, `${n}겹`).not.toMatch(/[<>"'`]/);
      expect(JSON.stringify(s), `${n}겹`).not.toContain('<');
    }
  });
  it('이름에 든 것도 빼고, 제대로 된 값은 그대로 둔다', () => {
    expect(JSON.stringify(defang({ [BAD]: 1, a: { [BAD]: 2, b: 3 } }))).toBe('{"a":{"b":3}}');
    const good = { tick: 3, players: [{ id: 'tiger', x: 1.5, items: [1, null, true, 'a#.'] }] };
    expect(defang(structuredClone(good))).toEqual(good);
  });
});
