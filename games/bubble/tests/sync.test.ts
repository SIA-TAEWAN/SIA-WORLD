/** 둘이 하기 동기화: 입력 줄 · 손님 입력 줄 서기 · 두 기기(메모리 채널)가 같은 상태 · 방장 기록을 서버처럼 다시 돌리면 같은 결과 */
import { describe, expect, it } from 'vitest';
import { botInput, newBotMemo } from '../src/bot.ts';
import { INPUT, createGame, replayChunk, resultOf } from '../src/rules.ts';
import { DT, Run } from '../src/game/run.ts';
import {
  GuestFeed, GuestInputQueue, GuestInputs, HostFeed, QUEUE_MAX, STALE_MS, decodeRuns, encodeRuns, predict, readHostInput, syncHash,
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
  const hostRun = new Run(createGame({ seed, startRegion: 2, players: chars }));
  const guestRun = new Run(createGame({ seed, startRegion: 2, players: chars }));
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
