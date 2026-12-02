/** 둘이 하기 동기화: 입력 줄 · 손님 입력 줄 서기 · 두 기기(메모리 채널)가 같은 상태 · 방장 기록을 서버처럼 다시 돌리면 같은 결과 */
import { describe, expect, it } from 'vitest';
import { botInput, newBotMemo } from '../src/bot.ts';
import { BUBBLE, INPUT, TILE, createGame, replayChunk, resultOf } from '../src/rules.ts';
import { DT, Run } from '../src/game/run.ts';
import { Input, fireInfoOf } from '../src/game/input.ts';
(globalThis as unknown as { document: unknown }).document ??= { addEventListener() {}, hidden: false };
import {
  GuestFeed, GuestInputQueue, GuestInputs, HostFeed, PLAYOUT, Playout, QUEUE_MAX, STALE_MS, decodeRuns, encodeRuns, predict, readHostInput, syncHash,
} from '../src/net/sync.ts';
import { GuestSession, HostSession, type Link } from '../src/duo/session.ts';
import { canStart, cleanMeta, leaderOf, maxStart, roomsFrom, seatOf, type Mate } from '../src/duo/room.ts';
import { EmoteGate, readEmote } from '../src/duo/emote.ts';
import type { NetMsg } from '../src/net/channel.ts';

describe('줄임 글자', () => {
  it('값 줄 ↔ 글자', () => {
    const v = [0, 0, 0, 5, 5, 255, 1];
    const s = encodeRuns(v);
    expect(s).toBe('0:3,5:2,73:1,1:1');
    expect(decodeRuns(s, 255, 100)).toEqual(v);
    expect(encodeRuns([])).toBe('');
    expect(decodeRuns('', 15, 10)).toEqual([]);
  });
  it('이상한 글자 · 큰 값 · 너무 긴 줄은 null', () => {
    expect(decodeRuns('x', 15, 10)).toBeNull();
    expect(decodeRuns('g:1', 15, 10)).toBeNull(); // 16 > 15
    expect(decodeRuns('1:b', 15, 10)).toBeNull(); // 11 틱 > 10
    expect(decodeRuns(5, 15, 10)).toBeNull();
  });
});

describe('GuestInputQueue (방장)', () => {
  it('틱마다 하나씩, 비면 마지막 값, 오래 소식이 없으면 0', () => {
    const q = new GuestInputQueue();
    q.push(2, [1, 1, 2], 0);
    expect([q.next(0), q.next(0), q.next(0)]).toEqual([1, 1, 2]);
    expect(q.usedQ).toBe(2);
    expect(q.next(100)).toBe(2);
    expect(q.next(STALE_MS + 1)).toBe(0);
  });
  it('겹쳐 온 것은 한 번만, 너무 밀리면 앞을 버리되 거품 누름은 남긴다', () => {
    const q = new GuestInputQueue();
    q.push(2, [0, 0, 0], 0);
    q.push(3, [0, 0, 0, 0], 0); // 0~3 중 3 만 새것
    expect(q.size).toBe(4);
    const many = Array.from({ length: 20 }, (_, i) => (i === 4 ? INPUT.FIRE : INPUT.RIGHT));
    q.push(23, many, 0);
    expect(q.size).toBe(QUEUE_MAX);
    const got: number[] = [];
    for (let i = 0; i < QUEUE_MAX; i++) got.push(q.next(0));
    expect(got.some((v) => v & INPUT.FIRE)).toBe(true);
  });
  it('거품 연사 줄 (1 · 0 … 반복) 은 4틱 묶음 · 밀려서 버려도 누름 수가 그대로', () => {
    const gap = BUBBLE.fireCdCandy;
    const vals = Array.from({ length: 200 }, (_, i) => (i % gap === 0 ? INPUT.FIRE : 0));
    const edges = (a: number[]) => a.filter((v, i) => v & INPUT.FIRE && !((a[i - 1] ?? 0) & INPUT.FIRE)).length;
    // 제때 받으면 그대로
    const q1 = new GuestInputQueue();
    const got1: number[] = [];
    for (let k = 3; k < vals.length; k += 4) { q1.push(k, vals.slice(k - 3, k + 1), 0); for (let j = 0; j < 4; j++) got1.push(q1.next(0)); }
    expect(got1).toEqual(vals);
    // 방장이 늦게 꺼내 (밀려서 앞을 버림) 도 누름 수는 같다
    const q2 = new GuestInputQueue();
    const got2: number[] = [];
    for (let k = 3; k < vals.length; k += 4) { q2.push(k, vals.slice(k - 3, k + 1), 0); for (let j = 0; j < 2; j++) got2.push(q2.next(0)); }
    while (q2.size) got2.push(q2.next(0));
    expect(got2.length).toBeLessThan(vals.length);
    expect(edges(got2)).toBe(edges(vals));
  });
  it('끊긴 손님은 0', () => {
    const q = new GuestInputQueue();
    q.push(0, [INPUT.LEFT], 0);
    q.dropped = true;
    expect(q.next(0)).toBe(0);
  });
});

describe('HostFeed · GuestFeed', () => {
  it('4틱마다 보내고, 놓친 조각은 gap', () => {
    const s = createGame({ seed: 1, startRegion: 1, players: [{ character: 'rat' }, { character: 'ox' }] });
    const hf = new HostFeed();
    const msgs = [];
    for (let i = 0; i < 12; i++) { const m = hf.add('r', i, i % 4, i, s); if (m) msgs.push(m); }
    expect(msgs.map((m) => m.k)).toEqual([0, 4, 8]);
    const gf = new GuestFeed();
    expect(gf.push(readHostInput(msgs[0], 'r')!)).toBe('ok');
    expect(gf.push(readHostInput(msgs[0], 'r')!)).toBe('old');
    expect(gf.push(readHostInput(msgs[2], 'r')!)).toBe('gap');
    expect(gf.size).toBe(4);
    expect(gf.take()!.idx).toBe(0);
    expect(readHostInput({ ...msgs[1], r: 'other' }, 'r')).toBeNull();
  });
});

/** 메모리 채널: 보낸 것을 lag ms 뒤에 상대에게 (JSON 으로 복사). drop(m) 이 true 면 버린다 */
function pair(lag: number, drop: (m: NetMsg, from: 'h' | 'g') => boolean = () => false) {
  let now = 0;
  const q: { at: number; to: 'h' | 'g'; m: NetMsg }[] = [];
  const fns = { h: new Set<(m: NetMsg) => void>(), g: new Set<(m: NetMsg) => void>() };
  const link = (me: 'h' | 'g'): Link => ({
    send: (m) => { if (!drop(m, me)) q.push({ at: now + lag, to: me === 'h' ? 'g' : 'h', m: JSON.parse(JSON.stringify(m)) }); },
    onMsg: (fn) => { fns[me].add(fn); return () => fns[me].delete(fn); },
  });
  return {
    host: link('h'), guest: link('g'), clock: () => now,
    advance(ms: number) {
      now += ms;
      q.sort((a, b) => a.at - b.at);
      while (q.length && q[0].at <= now) { const x = q.shift()!; fns[x.to].forEach((f) => f(x.m)); }
    },
  };
}

function duo(seed: number, lag: number, frames: number, drop?: (m: NetMsg, from: 'h' | 'g') => boolean) {
  const net = pair(lag, drop);
  const chars = [{ character: 'rat' }, { character: 'tiger' }];
  // 봇이 일찍 게임오버되지 않게 목숨을 넉넉히 (두 기기 같은 값이라 결정성은 그대로)
  const game = () => { const g = createGame({ seed, startRegion: 2, players: chars }); for (const p of g.players) p.lives = 99; return g; };
  const hostRun = new Run(game());
  const guestRun = new Run(game());
  const host = new HostSession(net.host, 'run1', hostRun, net.clock);
  const guest = new GuestSession(net.guest, 'run1', guestRun, 1, net.clock);
  const hm = newBotMemo(), gm = newBotMemo();
  let predicted = 0;
  for (let f = 0; f < frames && !hostRun.over; f++) {
    const dt = f % 4 === 0 ? 20 : DT; // 고르지 않은 프레임
    guest.frame(dt, () => botInput(guest.run.s, 1, gm));
    hostRun.update(dt, () => [botInput(hostRun.s, 0, hm), host.guestInput()]);
    net.advance(dt);
    guest.update(dt);
    if (guest.predicted()) predicted++;
  }
  // 남은 메시지 · 줄을 다 비운다
  host.flush();
  for (let i = 0; i < 200; i++) { net.advance(DT); guest.update(DT); }
  return { hostRun, guestRun, host, guest, predicted };
}

describe('손님 거품 연사 (메모리 채널)', () => {
  it('손님이 거품을 누르고 있으면 방장 엔진에서도 거의 가장 빠른 간격으로 계속 쏜다', () => {
    const net = pair(70);
    const chars = [{ character: 'rat' }, { character: 'ox' }];
    const hostRun = new Run(createGame({ seed: 9, startRegion: 1, players: chars }));
    const guestRun = new Run(createGame({ seed: 9, startRegion: 1, players: chars }));
    const host = new HostSession(net.host, 'run1', hostRun, net.clock);
    const guest = new GuestSession(net.guest, 'run1', guestRun, 1, net.clock);
    const inp = new Input({ addEventListener() {} } as unknown as Window);
    inp.enabled = true;
    inp.fireInfo = () => fireInfoOf(guestRun.s, guest.predictedRaw() ?? guestRun.s.players[1]);
    inp.set('fire', INPUT.FIRE);
    const fired: number[] = [];
    hostRun.onTick = (t) => { if (t.events.some((e) => e.t === 'fire' && e.p === 1)) fired.push(hostRun.s.tick); };
    for (let f = 0; f < 900 && !hostRun.over; f++) {
      const dt = f % 4 === 0 ? 20 : DT;
      guest.frame(dt, () => inp.read());
      hostRun.update(dt, () => [0, host.guestInput()]);
      net.advance(dt);
      guest.update(dt);
    }
    const gaps = fired.slice(1).map((v, i) => v - fired[i]);
    expect(fired.length).toBeGreaterThan(15);
    // 대부분 가장 빠른 간격 (요괴에 닿아 죽었다 되살아나는 동안 등은 빼고)
    expect(gaps.filter((g) => g === BUBBLE.fireCd).length / gaps.length).toBeGreaterThan(0.9);
    expect(Math.min(...gaps)).toBe(BUBBLE.fireCd);
  });
});

describe('손님 내 거품 · 점프는 예측에서 바로 (takeLocal)', () => {
  it('누른 프레임에 바로 나오고 한 번만 · 확정 판에는 한참 뒤에 생긴다', () => {
    const net = pair(150); // 방장까지 150 ms (서버가 멀다)
    const chars = [{ character: 'rat' }, { character: 'ox' }];
    const hostRun = new Run(createGame({ seed: 9, startRegion: 1, players: chars }));
    const guestRun = new Run(createGame({ seed: 9, startRegion: 1, players: chars }));
    const host = new HostSession(net.host, 'run1', hostRun, net.clock);
    const guest = new GuestSession(net.guest, 'run1', guestRun, 1, net.clock);
    let want = 0;
    const local: { f: number; t: string }[] = [];
    const confirmed: number[] = [];
    guestRun.onTick = (t) => { if (t.events.some((e) => e.t === 'fire' && e.p === 1)) confirmed.push(f); };
    let f = 0;
    for (; f < 400; f++) {
      // 시작 글자(intro)가 지난 뒤 한 번 거품
      want = f >= 200 && f < 203 ? INPUT.FIRE : 0;
      guest.frame(DT, () => want);
      hostRun.update(DT, () => [0, host.guestInput()]);
      net.advance(DT);
      guest.update(DT);
      for (const e of guest.takeLocal()) local.push({ f, t: e.t });
    }
    const fires = local.filter((x) => x.t === 'fire');
    expect(fires).toHaveLength(1);
    expect(fires[0].f).toBe(200);
    expect(confirmed).toHaveLength(1);
    expect(confirmed[0]).toBeGreaterThan(fires[0].f + 15); // 확정은 왕복 + 완충만큼 뒤
  });
});

describe('손님 내 거품은 예측에서 바로 그린다 (predictedView)', () => {
  it('누른 프레임에 예측 거품이 생기고 앞으로 날아간다 · 확정 판에는 한참 뒤 · 요괴는 확정 판과 같다(아무도 안 갇혔을 때)', () => {
    const net = pair(150);
    const chars = [{ character: 'rat' }, { character: 'ox' }];
    const hostRun = new Run(createGame({ seed: 9, startRegion: 1, players: chars }));
    const guestRun = new Run(createGame({ seed: 9, startRegion: 1, players: chars }));
    const host = new HostSession(net.host, 'run1', hostRun, net.clock);
    const guest = new GuestSession(net.guest, 'run1', guestRun, 1, net.clock);
    let firstPred = -1, firstConfirmed = -1, x0 = 0, moved = false;
    for (let f = 0; f < 400; f++) {
      guest.frame(DT, () => (f >= 200 && f < 203 ? INPUT.FIRE : 0));
      hostRun.update(DT, () => [0, host.guestInput()]);
      net.advance(DT);
      guest.update(DT);
      const v = guest.predictedView();
      const mine = v?.bubbles.filter((b) => b.owner === 1) ?? [];
      if (firstPred < 0 && mine.length) { firstPred = f; x0 = mine[0].x; }
      else if (firstPred >= 0 && f === firstPred + 5 && mine.length && mine[0].x !== x0) moved = true;
      if (firstConfirmed < 0 && guestRun.s.bubbles.some((b) => b.owner === 1)) firstConfirmed = f;
      if (v && f < 200) expect([...v.enemyIds].sort()).toEqual(guestRun.s.enemies.map((e) => e.id).sort());
    }
    expect(firstPred).toBe(200);
    expect(moved).toBe(true);
    expect(firstConfirmed).toBeGreaterThan(firstPred + 15);
  });
});

describe('두 기기 (메모리 채널)', () => {
  it('손님 기기가 방장과 똑같은 상태가 되고, 방장 기록을 서버처럼 다시 돌려도 같다', () => {
    const { hostRun, guestRun, guest, predicted } = duo(42, 70, 3000);
    expect(hostRun.n).toBeGreaterThan(2500);
    expect(guestRun.n).toBe(hostRun.n);
    expect(syncHash(guestRun.s)).toBe(syncHash(hostRun.s));
    expect(guest.desyncs).toBe(0);
    expect(predicted).toBeGreaterThan(0);
    // 2P 도 움직였다 (손님 입력이 방장에게 닿았다)
    expect(hostRun.s.players[1].score + hostRun.s.players[1].x).not.toBe(0);
    const { log } = hostRun.takeChunk();
    const again = createGame({ seed: 42, startRegion: 2, players: [{ character: 'rat' }, { character: 'tiger' }] });
    for (const p of again.players) p.lives = 99;
    replayChunk(again, log);
    expect(syncHash(again)).toBe(syncHash(hostRun.s));
    expect(resultOf(again).scores).toEqual(resultOf(hostRun.s).scores);
  });

  it('방장 메시지를 놓치면 전체 상태를 받아 다시 맞춘다', () => {
    let n = 0;
    const { hostRun, guestRun } = duo(7, 40, 1500, (m, from) => from === 'h' && m.t === 'in' && ++n === 50);
    expect(guestRun.n).toBe(hostRun.n);
    expect(syncHash(guestRun.s)).toBe(syncHash(hostRun.s));
  });
});

/**
 * 실제 같은 망: 메시지마다 40~150 ms 지연, 가끔(2%) 300 ms 튐. 웹소켓은 순서를 지키므로 앞 메시지보다 먼저 닿지 않는다.
 * 프레임도 고르지 않게 (14~20 ms). 손님 프레임마다 돈 틱 수를 모은다.
 */
function jitterRun(seed: number, frames: number) {
  let now = 0;
  let r = seed;
  const rnd = () => { r = (Math.imul(r, 1664525) + 1013904223) >>> 0; return r / 2 ** 32; };
  const q: { at: number; to: 'h' | 'g'; m: NetMsg }[] = [];
  const lastAt = { h: 0, g: 0 };
  const fns = { h: new Set<(m: NetMsg) => void>(), g: new Set<(m: NetMsg) => void>() };
  const link = (me: 'h' | 'g'): Link => ({
    send: (m) => {
      const to = me === 'h' ? 'g' : 'h';
      const d = rnd() < 0.02 ? 300 : 40 + rnd() * 110;
      const at = Math.max(lastAt[to], now + d);
      lastAt[to] = at;
      q.push({ at, to, m: JSON.parse(JSON.stringify(m)) });
    },
    onMsg: (fn) => { fns[me].add(fn); return () => fns[me].delete(fn); },
  });
  const deliver = () => {
    q.sort((a, b) => a.at - b.at);
    while (q.length && q[0].at <= now) { const x = q.shift()!; fns[x.to].forEach((f) => f(x.m)); }
  };
  const chars = [{ character: 'rat' }, { character: 'tiger' }];
  const hostRun = new Run(createGame({ seed, startRegion: 3, players: chars }));
  const guestRun = new Run(createGame({ seed, startRegion: 3, players: chars }));
  const host = new HostSession(link('h'), 'run1', hostRun, () => now);
  const guest = new GuestSession(link('g'), 'run1', guestRun, 1, () => now);
  const hm = newBotMemo(), gm = newBotMemo();
  const perFrame: number[] = [];
  const times: number[] = [];
  let corrections = 0, last: { x: number; y: number } | null = null;
  for (let f = 0; f < frames && !hostRun.over; f++) {
    const dt = 14 + rnd() * 6;
    now += dt;
    hostRun.update(dt, () => [botInput(hostRun.s, 0, hm), host.guestInput()]);
    deliver();
    guest.frame(dt, () => botInput(guest.run.s, 1, gm));
    perFrame.push(guest.update(dt));
    times.push(now);
    const p = guest.predicted();
    // 예측 캐릭터가 한 프레임에 한 칸 넘게 튀는 일 (되살아남 · 위아래 넘어감 제외)
    if (p && last && p.mode === 'play' && Math.abs(p.x - last.x) > TILE && Math.abs(p.x - last.x) < 3 * TILE) corrections++;
    last = p ? { x: p.x, y: p.y } : null;
  }
  host.flush();
  for (let i = 0; i < 600; i++) { now += DT; deliver(); guest.update(DT); }
  // 시작 완충이 찬 뒤부터: 멈춘 프레임 줄 · 한 프레임 최대 틱
  const from = perFrame.findIndex((n) => n > 0);
  const play = perFrame.slice(from);
  // 틱이 하나도 안 돈 가장 긴 시간 (ms) · 그런 멈춤(50 ms 넘게)에 쓴 시간의 합
  let lastTickAt = times[from], longestMs = 0, stallMs = 0;
  for (let i = from; i < perFrame.length; i++) {
    if (perFrame[i] > 0) {
      const gap = times[i] - lastTickAt;
      longestMs = Math.max(longestMs, gap);
      if (gap > 50) stallMs += gap;
      lastTickAt = times[i];
    }
  }
  const span = times[times.length - 1] - times[from];
  return { hostRun, guestRun, guest, play, longestMs, stall: stallMs / span, maxTicks: Math.max(...play), corrections };
}

describe('흔들리는 망 (40~150 ms + 가끔 300 ms)', () => {
  it('손님 재생이 고르다 (오래 멈추지 않고, 한꺼번에 몰아 돌리지 않는다) · 끝 상태는 방장과 같다', () => {
    for (const seed of [11, 12]) {
      const r = jitterRun(seed, 5400); // 약 90초
      expect(r.guestRun.n).toBe(r.hostRun.n);
      expect(syncHash(r.guestRun.s)).toBe(syncHash(r.hostRun.s));
      expect(r.guest.desyncs).toBe(0);
      // 50 ms 넘게 멈춘 시간은 2% 미만, 가장 긴 멈춤은 300 ms 튐 하나보다 짧다
      expect(r.stall).toBeLessThan(0.02);
      expect(r.longestMs).toBeLessThan(250);
      // 한 프레임에 많아야 3틱 (예전: 줄이 비어 멈췄다가 10틱 넘게 몰아 돌림)
      expect(r.maxTicks).toBeLessThanOrEqual(3);
      // 프레임 90% 이상은 1틱 근처 (0 · 2 틱이 섞여도 고르게)
      expect(r.play.filter((n) => n === 1).length / r.play.length).toBeGreaterThan(0.7);
      console.log(`seed ${seed}: 목표 ${r.guest.playout.target}틱 · 빈 줄 ${r.guest.playout.underruns}번 · 최장 멈춤 ${r.longestMs.toFixed(0)}ms · 멈춤 ${(r.stall * 100).toFixed(2)}% · 프레임당 최대 ${r.maxTicks}틱 · 1틱 프레임 ${(100 * r.play.filter((n) => n === 1).length / r.play.length).toFixed(1)}% · 예측 튐 ${r.corrections}`);
      expect(r.guest.playout.target).toBeGreaterThanOrEqual(PLAYOUT.min);
      expect(r.guest.playout.target).toBeLessThanOrEqual(PLAYOUT.max);
      expect(r.corrections).toBeLessThan(5);
    }
  });
  it('완충 목표: 흔들림이 없으면 작게, 크면 크게, 멈추면 늘었다가 천천히 돌아온다', () => {
    const calm = new Playout();
    for (let i = 0; i < 60; i++) calm.arrive(i * 4 * DT + 80, i * 4 + 3);
    expect(calm.target).toBe(PLAYOUT.min);
    const rough = new Playout();
    for (let i = 0; i < 60; i++) rough.arrive(i * 4 * DT + 40 + ((i * 37) % 110), i * 4 + 3);
    expect(rough.target).toBeGreaterThanOrEqual(10);
    expect(rough.target).toBeLessThanOrEqual(PLAYOUT.max);
    calm.starve(5000);
    calm.rate(1, DT, 5001);
    calm.starve(5002);
    const raised = calm.target;
    expect(raised).toBeGreaterThan(PLAYOUT.min);
    calm.rate(0, DT, 5002 + PLAYOUT.extraDecayMs + 1);
    expect(calm.target).toBe(raised - 1);
    // 속도: 목표 근처면 1배 가까이, 조금 모자라면 살짝 느리게, 많이 밀리면 빠르게 (상한 있음)
    const p = new Playout();
    expect(p.rate(p.target, DT, 0)).toBeCloseTo(1, 5);
    const q = new Playout();
    expect(q.rate(2, DT, 0)).toBeLessThan(1);
    expect(q.rate(2, DT, 0)).toBeGreaterThanOrEqual(1 - PLAYOUT.fine);
    expect(new Playout().rate(100, DT, 0)).toBe(4);
    expect(new Playout().rate(500, DT, 0)).toBe(8);
  });
});

describe('예측', () => {
  it('내 입력(오른쪽)을 먼저 돌려 본 캐릭터는 확정 상태보다 오른쪽', () => {
    const s = createGame({ seed: 3, startRegion: 1, players: [{ character: 'rat' }, { character: 'ox' }] });
    const run = new Run(s);
    for (let i = 0; i < 120; i++) run.tick([0, 0]); // intro 지나기
    const p = predict(run.s, 1, 0, Array(20).fill(INPUT.RIGHT))!;
    expect(p.x).toBeGreaterThan(run.s.players[1].x);
    expect(run.n).toBe(120); // 원래 상태는 그대로
    const gi = new GuestInputs();
    for (let i = 0; i < 10; i++) gi.add(i === 9 ? INPUT.FIRE : 0);
    expect(gi.after(7)).toEqual([0, INPUT.FIRE]);
  });
});

describe('대화방', () => {
  const mate = (id: string, o: Partial<Mate>): Mate => ({ ...cleanMeta({ name: id, at: 1, ok: true, reg: 3, ...o }), id });
  it('자리 · 방장 (숨긴 탭은 방장을 맡지 않는다) · 시작 조건 · 시작 지역', () => {
    const a = mate('a', { at: 1, char: 'rat', ready: true, reg: 5 });
    const b = mate('b', { at: 2, char: 'ox', ready: true, reg: 3 });
    const c = mate('c', { at: 3 });
    expect(seatOf([c, b, a], 'c')).toBe(-1);
    expect(seatOf([c, b, a], 'b')).toBe(1);
    expect(leaderOf([a, b])).toBe('a');
    expect(leaderOf([{ ...a, away: true }, b])).toBe('b');
    expect(leaderOf([a, { ...b, ok: false }].map((m) => ({ ...m, away: m.id === 'a' })))).toBe('a');
    expect(canStart([a, b])).toBe(true);
    expect(canStart([a, { ...b, char: 'rat' }])).toBe(false);
    expect(canStart([a, { ...b, ready: false }])).toBe(false);
    expect(maxStart([a, b])).toBe(3);
  });
  it('방 목록', () => {
    const rooms = roomsFrom([
      { key: 'a', meta: { name: '가', room: 'abcd12', title: '', at: 1, char: 'rat', busy: false, lock: true } },
      { key: 'b', meta: { name: '나', room: 'abcd12', title: '', at: 2, char: 'ox', busy: false, lock: false } },
      { key: 'c', meta: { name: '다', room: 'zzzz99', title: '같이 해요', at: 3, char: 'pig', busy: false, lock: false } },
      { key: 'd', meta: { name: '라', room: null, title: '', at: 0, char: 'pig', busy: false, lock: false } },
    ]);
    expect(rooms.map((r) => [r.code, r.title, r.count, r.open, r.lock])).toEqual([['zzzz99', '같이 해요', 1, true, false], ['abcd12', '가의 방', 2, false, true]]);
  });
  it('이모티콘: 상대가 보낸 것만 · 간격 제한', () => {
    expect(readEmote({ t: 'emo', from: 'b', i: 4 }, 'b')).toBe(4);
    expect(readEmote({ t: 'emo', from: 'c', i: 4 }, 'b')).toBe(-1);
    expect(readEmote({ t: 'emo', from: 'b', i: 99 }, 'b')).toBe(-1);
    const g = new EmoteGate(1000);
    expect(g.pass(0)).toBe(true);
    expect(g.pass(500)).toBe(false);
    expect(g.pass(1000)).toBe(true);
  });
});
