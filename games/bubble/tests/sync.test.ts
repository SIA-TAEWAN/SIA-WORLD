/** 둘이 하기 동기화: 입력 줄 · 손님 입력 줄 서기 · 두 기기(메모리 채널)가 같은 상태 · 방장 기록을 서버처럼 다시 돌리면 같은 결과 */
import { describe, expect, it } from 'vitest';
import { botInput, newBotMemo } from '../src/bot.ts';
import { BUBBLE, INPUT, TILE, createGame, replayChunk, resultOf } from '../src/rules.ts';
import { DT, Run } from '../src/game/run.ts';
import { Input, fireInfoOf } from '../src/game/input.ts';
(globalThis as unknown as { document: unknown }).document ??= { addEventListener() {}, hidden: false };
import { defang,
  DRAIN_TICKS, FIRE_HOLD, REMOTE, type RemoteCfg, GuestFeed, GuestInputQueue, GuestInputs, HostFeed, QUEUE_MAX, holdFire, STALE_MS, decodeRuns, encodeRuns, predictAll, readHostInput, syncHash,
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
    hostRun.update(dt, () => [botInput(hostRun.s, 0, hm), host.guestInput()]);
    net.advance(dt);
    guest.update(dt);
    guest.frame(dt, () => botInput(guest.view.s, 1, gm));
    if (guest.ahead > 0) predicted++;
  }
  // 남은 메시지 · 줄을 다 비운다
  host.flush();
  for (let i = 0; i < 200; i++) { net.advance(DT); guest.update(DT); }
  return { hostRun, guestRun, host, guest, predicted };
}

/** 손님이 f 프레임에 want(f) 를 누르는 한 판 (방장은 가만히) — 손님 화면(view)과 확정 판에서 내 거품이 처음 나온 프레임 */
function guestPress(lag: number, want: (f: number) => number, frames = 400) {
  const net = pair(lag);
  const chars = [{ character: 'rat' }, { character: 'ox' }];
  const hostRun = new Run(createGame({ seed: 9, startRegion: 1, players: chars }));
  const guestRun = new Run(createGame({ seed: 9, startRegion: 1, players: chars }));
  const host = new HostSession(net.host, 'run1', hostRun, net.clock);
  const guest = new GuestSession(net.guest, 'run1', guestRun, 1, net.clock);
  const shown: { f: number; t: string }[] = [];
  const confirmed: number[] = [];
  let f = 0;
  guest.view.onTick = (t) => { for (const e of t.events) if ('p' in e && e.p === 1) shown.push({ f, t: e.t }); };
  guestRun.onTick = (t) => { if (t.events.some((e) => e.t === 'fire' && e.p === 1)) confirmed.push(f); };
  let bubbleAt = -1, x0 = 0, moved = false;
  for (; f < frames; f++) {
    hostRun.update(DT, () => [0, host.guestInput()]);
    net.advance(DT);
    guest.update(DT);
    guest.frame(DT, () => want(f));
    const mine = guest.view.s.bubbles.filter((b) => b.owner === 1);
    if (bubbleAt < 0 && mine.length) { bubbleAt = f; x0 = mine[0].x; }
    else if (bubbleAt >= 0 && f === bubbleAt + 5 && mine.length && mine[0].x !== x0) moved = true;
  }
  return { shown, confirmed, bubbleAt, moved, guest, guestRun, hostRun };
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
    inp.fireInfo = () => fireInfoOf(guest.view.s, guest.view.s.players[1]);
    inp.set('fire', INPUT.FIRE);
    const fired: number[] = [];
    hostRun.onTick = (t) => { if (t.events.some((e) => e.t === 'fire' && e.p === 1)) fired.push(hostRun.s.tick); };
    for (let f = 0; f < 900 && !hostRun.over; f++) {
      const dt = f % 4 === 0 ? 20 : DT;
      hostRun.update(dt, () => [0, host.guestInput()]);
      net.advance(dt);
      guest.update(dt);
      guest.frame(dt, () => inp.read());
    }
    const gaps = fired.slice(1).map((v, i) => v - fired[i]);
    expect(fired.length).toBeGreaterThan(15);
    // 대부분 가장 빠른 간격 (요괴에 닿아 죽었다 되살아나는 동안 등은 빼고)
    expect(gaps.filter((g) => g === BUBBLE.fireCd).length / gaps.length).toBeGreaterThan(0.9);
    expect(Math.min(...gaps)).toBe(BUBBLE.fireCd);
  });
});

describe('손님 화면은 예측한 판 전체 (되감아 다시 돌리기)', () => {
  it('누른 프레임에 내 거품이 손님 화면에 생겨 날아가고 소리 사건도 한 번 · 확정 판에는 한참 뒤', () => {
    const r = guestPress(150, (f) => (f >= 200 && f < 203 ? INPUT.FIRE : 0)); // 방장까지 150 ms (서버가 멀다)
    const fires = r.shown.filter((x) => x.t === 'fire');
    expect(fires).toHaveLength(1);
    expect(fires[0].f).toBe(200);
    expect(r.bubbleAt).toBe(200);
    expect(r.moved).toBe(true);
    expect(r.confirmed).toHaveLength(1);
    expect(r.confirmed[0]).toBeGreaterThan(200 + 15); // 확정은 왕복만큼 뒤
  });

  it('직접 연결(fast)이면 묶지 않고 틱마다 보낸다 · 서버를 거치면 4틱씩', () => {
    const sent: NetMsg[] = [];
    let fast = true;
    const link: Link = { send: (m) => sent.push(m), onMsg: () => () => {}, fast: () => fast };
    const g = new GuestSession(link, 'run1', new Run(createGame({ seed: 1, startRegion: 1, players: [{ character: 'rat' }, { character: 'ox' }] })), 1, () => 0);
    g.frame(DT * 8 + 1, () => 0);
    expect(sent.filter((m) => m.t === 'gi')).toHaveLength(8);
    fast = false;
    sent.length = 0;
    g.frame(DT * 8, () => 0);
    expect(sent.filter((m) => m.t === 'gi')).toHaveLength(2);
  });
});

describe('두 기기 (메모리 채널)', () => {
  it('손님 기기가 방장과 똑같은 상태가 되고, 방장 기록을 서버처럼 다시 돌려도 같다', () => {
    const { hostRun, guestRun, guest, predicted } = duo(42, 70, 3000);
    expect(hostRun.n).toBeGreaterThan(2500);
    expect(guestRun.n).toBe(hostRun.n);
    expect(syncHash(guestRun.s)).toBe(syncHash(hostRun.s));
    expect(guest.desyncs).toBe(0);
    expect(predicted).toBeGreaterThan(2500);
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
 * 프레임도 고르지 않게 (14~20 ms). 손님 화면(view)이 프레임마다 넘어간 틱 수 · 내 캐릭터가 튄 횟수를 모은다.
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
  let myJumps = 0, myFires = 0, last: { x: number; y: number } | null = null;
  guest.view.onTick = (t) => { myFires += t.events.filter((e) => e.t === 'fire' && e.p === 1).length; };
  for (let f = 0; f < frames && !hostRun.over; f++) {
    const dt = 14 + rnd() * 6;
    now += dt;
    hostRun.update(dt, () => [botInput(hostRun.s, 0, hm), host.guestInput()]);
    deliver();
    guest.update(dt);
    const n0 = guest.view.n;
    guest.frame(dt, () => botInput(guest.view.s, 1, gm));
    perFrame.push(guest.view.n - n0);
    const p = guest.view.s.players[1];
    // 내 캐릭터가 한 틱에 한 칸 넘게 튀는 일 (되살아남 · 위아래 넘어감 제외) = 예측이 크게 고쳐짐
    if (guest.view.s.phase === 'play' && p.mode === 'play' && last && Math.abs(p.x - last.x) > TILE && Math.abs(p.x - last.x) < 3 * TILE) myJumps++;
    last = { x: p.x, y: p.y };
  }
  host.flush();
  for (let i = 0; i < 600; i++) { now += DT; deliver(); guest.update(DT); }
  return { hostRun, guestRun, guest, perFrame, myJumps, myFires };
}

describe('흔들리는 망 (40~150 ms + 가끔 300 ms)', () => {
  it('손님 화면은 망이 흔들려도 로컬 시계대로 고르게 넘어가고, 끝 상태는 방장과 같다', () => {
    for (const seed of [11, 12]) {
      const r = jitterRun(seed, 5400); // 약 90초
      expect(r.guestRun.n).toBe(r.hostRun.n);
      expect(syncHash(r.guestRun.s)).toBe(syncHash(r.hostRun.s));
      expect(r.guest.desyncs).toBe(0);
      // 프레임(14~20 ms)마다 0~2틱 — 멈췄다 몰아 돌리는 일이 없다
      const after = r.perFrame.slice(10);
      expect(Math.max(...after)).toBeLessThanOrEqual(2);
      let run0 = 0, worst = 0;
      for (const n of after) { run0 = n ? 0 : run0 + 1; worst = Math.max(worst, run0); }
      expect(worst).toBeLessThanOrEqual(1);
      console.log(`seed ${seed}: 내 캐릭터 튐 ${r.myJumps} · 손님 화면 내 거품 ${r.myFires}`);
      expect(r.myJumps).toBeLessThan(5);
      expect(r.myFires).toBeGreaterThan(10);
    }
  });
});

describe('예측', () => {
  it('내 입력(오른쪽)을 먼저 돌려 본 판: 내 캐릭터는 확정 상태보다 오른쪽 · 틱마다 사건 · 원래 상태는 그대로', () => {
    const s = createGame({ seed: 3, startRegion: 1, players: [{ character: 'rat' }, { character: 'ox' }] });
    const run = new Run(s);
    for (let i = 0; i < 120; i++) run.tick([0, 0]); // intro 지나기
    const r = predictAll(run.s, run.n, 1, 0, Array(20).fill(INPUT.RIGHT));
    expect(r.s.players[1].x).toBeGreaterThan(run.s.players[1].x);
    expect(r.steps.map((x) => x.n)).toEqual(Array.from({ length: 20 }, (_, i) => 121 + i));
    expect(run.n).toBe(120); // 원래 상태는 그대로
    expect(predictAll(run.s, run.n, 1, 0, []).steps).toHaveLength(0);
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

/**
 * 망 흉내 한 판: delay() ms 뒤에 닿는다 (앞 메시지보다 먼저 닿지 않는다).
 * 손님 화면에 그려지는 방장(1P) 캐릭터가 프레임마다 넘어간 틱 수를 모은다.
 */
function trackRun(seed: number, frames: number, o: { delay: (rnd: () => number) => number; fast: boolean; cfg?: RemoteCfg }) {
  let now = 0;
  let r = seed;
  const rnd = () => { r = (Math.imul(r, 1664525) + 1013904223) >>> 0; return r / 2 ** 32; };
  const q: { at: number; to: 'h' | 'g'; m: NetMsg }[] = [];
  const lastAt = { h: 0, g: 0 };
  const fns = { h: new Set<(m: NetMsg) => void>(), g: new Set<(m: NetMsg) => void>() };
  let needs = 0;
  const link = (me: 'h' | 'g'): Link => ({
    fast: () => o.fast,
    send: (m) => {
      const to = me === 'h' ? 'g' : 'h';
      if (m.t === 'need') needs++;
      const at = Math.max(lastAt[to], now + o.delay(rnd));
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
  const game = () => { const g = createGame({ seed, startRegion: 3, players: chars }); for (const p of g.players) p.lives = 99; return g; };
  const hostRun = new Run(game());
  const guestRun = new Run(game());
  const host = new HostSession(link('h'), 'run1', hostRun, () => now);
  const guest = new GuestSession(link('g'), 'run1', guestRun, 1, () => now, o.cfg);
  const hm = newBotMemo(), gm = newBotMemo();
  const steps: number[] = [];
  let behind = 0;
  for (let f = 0; f < frames && !hostRun.over; f++) {
    const dt = 14 + rnd() * 6;
    now += dt;
    hostRun.update(dt, () => [botInput(hostRun.s, 0, hm), host.guestInput()]);
    deliver();
    guest.update(dt);
    guest.frame(dt, () => botInput(guest.view.s, 1, gm));
    const p0 = guest.track.playing;
    const shown = guest.view.override?.(0);
    if (f > 300 && shown && !Number.isNaN(p0)) {
      steps.push(guest.track.playing - p0);
      behind += hostRun.n - guest.track.playing;
    }
  }
  host.flush();
  for (let i = 0; i < 300; i++) { now += DT; deliver(); guest.update(DT); }
  return { hostRun, guestRun, guest, steps, needs, behind: behind / Math.max(1, steps.length) };
}

describe('손님 화면의 방장 캐릭터 (RemoteTrack)', () => {
  const stats = (steps: number[]) => ({
    stalled: steps.filter((d) => d < 0.3).length / steps.length,
    jumped: steps.filter((d) => d > 2.2).length / steps.length,
  });

  it('서버를 거치는 길(4틱 묶음 · 40~150 ms 흔들림)에서도 방장 캐릭터가 멈췄다 튀지 않고 고르게 움직인다', () => {
    const r = trackRun(11, 3000, { delay: (rnd) => 40 + rnd() * 110, fast: false });
    const s = stats(r.steps);
    expect(r.steps.length).toBeGreaterThan(2000);
    expect(s.stalled).toBeLessThan(0.03);
    expect(s.jumped).toBeLessThan(0.01);
    expect(syncHash(r.guestRun.s)).toBe(syncHash(r.hostRun.s));
  });

  it('직접 연결(틱마다 · 15~35 ms)에서는 방장 캐릭터가 5틱 안팎만 늦는다', () => {
    const r = trackRun(12, 2000, { delay: (rnd) => 15 + rnd() * 20, fast: true });
    const s = stats(r.steps);
    expect(s.stalled).toBeLessThan(0.02);
    expect(r.behind).toBeLessThan(6);
  });

  // 실기기 진단 기록(12-08, 아이폰 방장 · 안드로이드 손님, 직접 연결 왕복 약 80 ms): 몇 초마다 한 번 0.15~0.2초씩 밀려 와서
  // (믿을 수 있는 데이터 채널이라 뒤 메시지도 함께 기다린다) 창 안 '가장 늦은 것'에 맞추면 늘 12~16틱 늦게 보였다.
  it('직접 연결에 몇 초마다 한 번 크게 밀려 와도: 늘 늦추지 않고(8틱 안쪽) 딱 멈추는 일도 절반 아래', () => {
    const spiky = (rnd: () => number) => (rnd() < 1 / 360 ? 150 + rnd() * 80 : 30 + rnd() * 15);
    const freezes = (steps: number[]) => { let n = 0, run = 0; for (const d of steps) { if (d < 0.1) run++; else { if (run >= 4) n++; run = 0; } } return n; };
    let now = 0, old = 0, nowFreeze = 0, oldFreeze = 0;
    for (const seed of [21, 22, 23]) {
      const a = trackRun(seed, 5000, { delay: spiky, fast: true });
      const b = trackRun(seed, 5000, { delay: spiky, fast: true, cfg: { ...REMOTE, pick: 1, brake: 0 } }); // 12-08 전 방식
      now += a.behind / 3; old += b.behind / 3;
      nowFreeze += freezes(a.steps); oldFreeze += freezes(b.steps);
      expect(stats(a.steps).jumped).toBeLessThan(0.01);
    }
    expect(now).toBeLessThan(9);
    expect(old - now).toBeGreaterThan(3);
    expect(nowFreeze).toBeLessThanOrEqual(oldFreeze / 2);
    expect(oldFreeze).toBeGreaterThanOrEqual(4);
  }, 60000);
});

describe('손님 화면: 방장이 한 일의 사건', () => {
  it('방장이 거품을 쏘면 손님 화면에도 쏘기 사건이 한 번씩 난다 (쏘는 자세 · 소리)', () => {
    const net = pair(60);
    const chars = [{ character: 'rat' }, { character: 'ox' }];
    const hostRun = new Run(createGame({ seed: 9, startRegion: 1, players: chars }));
    const guestRun = new Run(createGame({ seed: 9, startRegion: 1, players: chars }));
    const host = new HostSession(net.host, 'run1', hostRun, net.clock);
    const guest = new GuestSession(net.guest, 'run1', guestRun, 1, net.clock);
    let hostFires = 0, guestFires = 0, seen = 0, mine = 0;
    hostRun.onTick = (t) => {
      hostFires += t.events.filter((e) => e.t === 'fire' && e.p === 0).length;
      guestFires += t.events.filter((e) => e.t === 'fire' && e.p === 1).length;
    };
    guest.view.onTick = (t) => {
      seen += t.events.filter((e) => e.t === 'fire' && e.p === 0).length;
      mine += t.events.filter((e) => e.t === 'fire' && e.p === 1).length;
    };
    for (let f = 0; f < 900; f++) {
      // 방장: 100프레임마다 한 틱 누름 · 손님: 150프레임마다
      hostRun.update(DT, () => [f > 150 && f % 100 === 0 ? INPUT.FIRE : 0, host.guestInput()]);
      net.advance(DT);
      guest.update(DT);
      guest.frame(DT, () => (f > 150 && f % 150 === 7 ? INPUT.FIRE : 0));
    }
    for (let i = 0; i < 60; i++) { net.advance(DT); guest.update(DT); guest.frame(DT, () => 0); }
    expect(hostFires).toBeGreaterThan(5);
    expect(seen).toBe(hostFires);
    // 내 것은 예측에서 한 번만 (확정 때 다시 내지 않는다)
    expect(guestFires).toBeGreaterThan(2);
    expect(mine).toBe(guestFires);
  });
});

describe('밀린 손님 입력 줄 줄이기 (직접 연결)', () => {
  /** 직접 연결(틱마다 보냄, 한쪽 15 ms)에서 손님 → 방장 길이 3초마다 150 ms 막혔다가 한꺼번에 온다 */
  function burstRun(frames: number) {
    let now = 0;
    const q: { at: number; to: 'h' | 'g'; m: NetMsg }[] = [];
    const fns = { h: new Set<(m: NetMsg) => void>(), g: new Set<(m: NetMsg) => void>() };
    const link = (me: 'h' | 'g'): Link => ({
      send: (m) => {
        const stall = me === 'g' && now % 3000 < 150 ? 150 - (now % 3000) : 0;
        q.push({ at: now + 15 + stall, to: me === 'h' ? 'g' : 'h', m: JSON.parse(JSON.stringify(m)) });
      },
      onMsg: (fn) => { fns[me].add(fn); return () => fns[me].delete(fn); },
      fast: () => true,
    });
    const chars = [{ character: 'rat' }, { character: 'tiger' }];
    const game = () => { const g = createGame({ seed: 5, startRegion: 2, players: chars }); for (const p of g.players) p.lives = 99; return g; };
    const hostRun = new Run(game()), guestRun = new Run(game());
    const host = new HostSession(link('h'), 'run1', hostRun, () => now);
    const guest = new GuestSession(link('g'), 'run1', guestRun, 1, () => now);
    const hm = newBotMemo(), gm = newBotMemo();
    const ahead: number[] = [], size: number[] = [];
    for (let f = 0; f < frames && !hostRun.over; f++) {
      hostRun.update(DT, () => [botInput(hostRun.s, 0, hm), host.guestInput()]);
      now += DT;
      q.sort((a, b) => a.at - b.at);
      while (q.length && q[0].at <= now) { const x = q.shift()!; fns[x.to].forEach((fn) => fn(x.m)); }
      guest.update(DT);
      guest.frame(DT, () => botInput(guest.view.s, 1, gm));
      ahead.push(guest.ahead); size.push(host.queue.size);
    }
    return { host, guest, hostRun, guestRun, ahead, size };
  }
  const median = (a: number[]) => [...a].sort((x, y) => x - y)[a.length >> 1];

  it('몰려와 쌓인 줄은 1초쯤 안에 줄어, 손님 화면이 앞질러 예측하는 폭이 작게 유지된다', () => {
    const r = burstRun(1500); // 25초
    // 막힘이 풀리고 1.5초 뒤 ~ 다음 막힘 전: 줄은 한두 개, 예측은 왕복(2틱) + 여유
    const calm = (a: number[]) => a.filter((_, f) => { const ms = (f * DT) % 3000; return ms > 1700 && ms < 2900 && f > 200; });
    expect(Math.max(...calm(r.size))).toBeLessThanOrEqual(2);
    expect(median(calm(r.ahead))).toBeLessThanOrEqual(5);
    expect(r.host.queue.drained).toBeGreaterThan(0);
    expect(r.guest.desyncs).toBe(0);
  });
});

describe('밀린 줄 줄이기 · 거품 누름 미루기 (작은 것)', () => {
  it('누름 사이의 뗌은 건너뛰지 않는다 (점프 · 뗌 · 점프 가 이어 붙지 않게) · 서버를 거칠 때는 2초를 본다', () => {
    const q = new GuestInputQueue();
    const J = INPUT.JUMP;
    const vals = [...Array(DRAIN_TICKS + 2).fill(0), J, 0, J, 0, 0, 0, 0, 0];
    q.push(vals.length - 1, vals, 0);
    const got: number[] = [];
    // 줄을 길게 유지 (4개 여유) 하며 하나씩 꺼낸다
    let fed = vals.length - 1;
    for (let i = 0; i < DRAIN_TICKS + 6; i++) { got.push(q.next(0)); q.push(++fed, [0], 0); }
    expect(q.drained).toBeGreaterThan(0);
    const edges = got.filter((v, i) => v & J && !((got[i - 1] ?? 0) & J)).length;
    expect(edges).toBe(2);
    const slow = new GuestInputQueue();
    slow.push(29, Array(30).fill(0), 0);
    for (let i = 0; i < DRAIN_TICKS + 6; i++) slow.next(0, false);
    expect(slow.drained).toBe(0);
  });
  it('일찍 닿은 2P 거품 누름은 쏠 수 있는 틱에 나간다 · 라운드 시작 글자 동안에는 미루지 않는다', () => {
    const s = createGame({ seed: 1, startRegion: 1, players: [{ character: 'rat' }, { character: 'ox' }] });
    const hold = { carry: 0, n: 0 };
    s.players[1].fireCd = 3;
    expect(holdFire(s, 1, INPUT.FIRE, hold)).toBe(INPUT.FIRE); // intro: 그대로
    expect(hold.carry).toBe(0);
    s.phase = 'play';
    expect(holdFire(s, 1, INPUT.FIRE | INPUT.LEFT, hold)).toBe(INPUT.LEFT);
    s.players[1].fireCd = 2;
    expect(holdFire(s, 1, 0, hold)).toBe(0);
    s.players[1].fireCd = 1;
    expect(holdFire(s, 1, 0, hold)).toBe(INPUT.FIRE);
    expect(hold).toEqual({ carry: 0, n: 0 });
    s.players[1].fireCd = FIRE_HOLD + 2; // 너무 이르면 미루지 않는다 (원래처럼 버려짐)
    expect(holdFire(s, 1, INPUT.FIRE, hold)).toBe(INPUT.FIRE);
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
