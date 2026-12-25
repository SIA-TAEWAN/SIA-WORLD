/**
 * 다시 보기 (기보): 끝난 판을 규칙으로 다시 둬서 본다.
 *  - 다시 둔 판은 수마다 · 마지막까지 실제 판과 똑같다 (보기 화면이 쓰는 buildReplay 로)
 *  - 규칙 버전이 다르거나 저장된 판과 맞지 않으면 보여 주지 않는다
 *  - 보기는 전적 · 해피코인 · 미션 · 기기 저장에 닿을 길이 없다 (파일의 가져오기와 글로 확인)
 */
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { MAX_TIMEOUTS, TURN_MS, WALL_RULES, newGame, play, resign, type Move, type Options, type Seat, type State } from '../../../supabase/functions/_shared/wall/rules.ts';
import { aiRng, decide } from '../../../supabase/functions/_shared/wall/ai.ts';
import { GRACE_MS, act, memoryStore } from '../../../supabase/functions/_shared/wall/server.ts';
import type { LocalMissions } from '../../../supabase/functions/_shared/missions.ts';
import { ApiError, createLocalApi } from '../src/net/api';
import {
  REPLAY_LABEL, REPLAY_LIST_MAX, REPLAY_MAX_PLIES, REPLAY_REFUSED, REPLAY_TOP_MIN_PLIES, SPEEDS, STEP_MS, aiName, buildReplay, canReplay, cleanGame, cleanLists,
  control, endText, moveAt, same, sourceOf, startCursor, stepDelay, whenText, type Cursor,
} from '../src/replay';

/** 규칙으로 끝까지 둔 판 (자리 0 보통 · 자리 1 쉬움 봇). states[i] = i 수를 둔 뒤의 판 */
function botGame(opts: Options, seed: number, late: (s: State) => boolean = () => false): State[] {
  let s = newGame(opts, seed);
  const states = [s];
  for (let i = 0; i < 200 && s.phase !== 'end'; i++) {
    const m: Move = late(s) ? { k: 'timeout' } : decide(s, s.turn, s.turn === 0 ? 'normal' : 'easy', aiRng(s))!;
    s = play(s, s.turn, m);
    states.push(s);
  }
  expect(s.phase).toBe('end');
  return states;
}

/** DB 를 다녀온 것처럼: JSON 으로 바꾸고 열쇠 순서를 뒤집는다 (jsonb 는 열쇠 순서를 지키지 않는다) */
function wire<T>(v: T): T {
  const flip = (x: unknown): unknown => (Array.isArray(x) ? x.map(flip)
    : x && typeof x === 'object' ? Object.fromEntries(Object.entries(x).reverse().map(([k, val]) => [k, flip(val)])) : x);
  return flip(JSON.parse(JSON.stringify(v))) as T;
}

/** 다시 둔 판이 실제 판과 수마다 같은지 */
function expectSameGame(stored: State, states: State[]) {
  const rp = buildReplay(wire(stored))!;
  expect(rp).not.toBeNull();
  expect(rp.frames.length).toBe(states.length);
  states.forEach((s, i) => expect(rp.frames[i], `${i}수 뒤`).toEqual(s));
  return rp;
}

describe('다시 두기: 규칙으로 다시 둔 판 = 실제 판 (수마다 · 마지막까지)', () => {
  const cases: [Options, number][] = [
    [{ breaker: false, first: 'host' }, 11], [{ breaker: true, first: 'guest' }, 2024], [{ breaker: true, first: 'random' }, 7],
    [{ breaker: false, first: 'random' }, 0xfffffff0], [{ breaker: true, first: 'host' }, 31337],
  ];
  it.each(cases)('봇끼리 끝까지 둔 판 %j 씨앗 %i', (opts, seed) => {
    const states = botGame(opts, seed);
    const end = states[states.length - 1];
    const rp = expectSameGame(end, states);
    expect(rp.result).toEqual(end.result);
    expect(rp.result.reason).toBe('normal');
    expect(rp.frames[0]).toEqual(newGame(opts, seed));
    // 수마다 판에 놓인 것: 기록의 수 그대로
    end.log.forEach((p, i) => expect(moveAt(rp, i + 1)).toEqual(p.m));
    expect(moveAt(rp, 0)).toBeNull();
    expect(moveAt(rp, end.log.length + 1)).toBeNull();
  });
  it('시간 초과로 대신 둔 수가 섞인 판', () => {
    const states = botGame({ breaker: true, first: 'host' }, 99, (s) => s.ply % 7 === 3);
    const end = states[states.length - 1];
    const autos = end.log.filter((p) => p.m.k === 'timeout');
    expect(autos.length).toBeGreaterThan(2);
    const rp = expectSameGame(end, states);
    // 시간 초과 수는 대신 둔 수(auto)가 판에 놓인다
    end.log.forEach((p, i) => expect(moveAt(rp, i + 1)).toEqual(p.m.k === 'timeout' ? p.auto : p.m));
  });
  it('시간을 3번 넘겨 끝난 판: 마지막 기록에는 놓인 수가 없고 결과는 시간 초과', () => {
    const states = botGame({ breaker: false, first: 'host' }, 5, (s) => s.phase === 'play' && s.turn === 1);
    const end = states[states.length - 1];
    expect(end.result).toMatchObject({ winner: 0, reason: 'timeout' });
    const rp = expectSameGame(end, states);
    expect(rp.result).toEqual(end.result);
    expect(moveAt(rp, end.log.length)).toBeNull();
    expect(moveAt(rp, end.log.length - 1)).not.toBeNull();
    expect(end.timeouts[1]).toBe(MAX_TIMEOUTS);
  });
  it('나간 판: 기권은 기록에 없다 — 둔 수까지만 보이고 결과는 저장된 것과 같다', () => {
    const states = botGame({ breaker: true, first: 'random' }, 404).slice(0, 12);
    const before = states[states.length - 1];
    expect(before.phase).toBe('play');
    for (const seat of [0, 1] as Seat[]) {
      const stored = resign(before, seat);
      const rp = expectSameGame(stored, states);
      expect(rp.frames[rp.frames.length - 1].result).toBeNull();
      expect(rp.result).toEqual(stored.result);
      expect(rp.result).toMatchObject({ winner: seat === 0 ? 1 : 0, reason: 'leave' });
    }
    // 한 수도 두기 전에 나간 판
    const fresh = newGame({ breaker: false, first: 'host' }, 1);
    expect(expectSameGame(resign(fresh, 0), [fresh]).frames.length).toBe(1);
  });
  it('서버가 둔 AI 판 (AI 수의 생각 시간 · 실수 표시가 붙은 기록)', async () => {
    let t = 1_000_000;
    const store = memoryStore(() => t, { a: '토끼' });
    let g = (await act(store, 'a', 'ai', { level: 'normal', opts: { breaker: true, first: 'guest' } })).game!;
    const seen = new Map<number, State>([[g.state!.ply, g.state!]]);
    for (let i = 0; i < 200 && g.status === 'playing'; i++) {
      const s = g.state!;
      t += 400;
      g = (await act(store, 'a', 'move', { id: g.id, ply: s.ply, move: decide(s, 0, 'easy', aiRng(s))! })).game!;
      seen.set(g.state!.ply, g.state!);
    }
    expect(g.status).toBe('done');
    const stored = store.rows.get(g.id)!.state!;
    expect(stored.log.some((p) => typeof p.t === 'number')).toBe(true);
    const rp = buildReplay(wire(stored))!;
    expect(rp).not.toBeNull();
    expect(rp.frames.length).toBe(stored.log.length + 1);
    for (const [ply, s] of seen) expect(rp.frames[ply], `${ply}수 뒤`).toEqual(s);
    expect(rp.frames[rp.frames.length - 1]).toEqual(stored);
    expect(rp.result).toEqual(stored.result);
  });
  it('서버가 끝낸 1:1 판: 나가서 · 자리를 비워서 끝난 판도 저장된 그대로 다시 둔다', async () => {
    let t = 1_000_000;
    const store = memoryStore(() => t, { a: '토끼', b: '호랑이' });
    const begin = async () => {
      const id = (await act(store, 'a', 'create', { opts: { first: 'host', breaker: true } })).game!.id;
      await act(store, 'b', 'join', { id });
      return (await act(store, 'a', 'start', { id })).game!;
    };
    // 몇 수 두다가 b 가 나간다
    let g = await begin();
    for (let i = 0; i < 9; i++) {
      const s = g.state!;
      t += 500;
      g = (await act(store, s.turn === 0 ? 'a' : 'b', 'move', { id: g.id, ply: s.ply, move: decide(s, s.turn, 'easy', aiRng(s))! })).game!;
    }
    await act(store, 'b', 'leave', { id: g.id });
    const left = store.rows.get(g.id)!.state!;
    expect(left.result).toMatchObject({ winner: 0, reason: 'leave' });
    const rp = buildReplay(wire(left))!;
    expect(rp.frames.length).toBe(10);
    expect(rp.result).toEqual(left.result);
    // a 가 자리를 비워 3번 시간을 넘긴다 (b 만 둔다)
    g = await begin();
    for (let i = 0; i < 30 && g.status === 'playing'; i++) {
      const s = g.state!;
      if (s.turn === 1) g = (await act(store, 'b', 'move', { id: g.id, ply: s.ply, move: decide(s, 1, 'easy', aiRng(s))! })).game!;
      else {
        t += TURN_MS + GRACE_MS + 10;
        g = (await act(store, 'b', 'state', { id: g.id })).game!;
      }
    }
    const away = store.rows.get(g.id)!.state!;
    expect(away.result).toMatchObject({ winner: 1, reason: 'timeout' });
    const rp2 = buildReplay(wire(away))!;
    expect(rp2.frames[rp2.frames.length - 1]).toEqual(away);
    expect(rp2.result).toEqual(away.result);
  });
});

describe('그대로가 아니면 보여 주지 않는다', () => {
  const states = botGame({ breaker: true, first: 'host' }, 77, (s) => s.ply === 9);
  const good = (): State => wire(states[states.length - 1]);
  it('온전한 판은 본다 (아래 거절들의 기준)', () => {
    expect(buildReplay(good())).not.toBeNull();
    expect(good().log[9]).toMatchObject({ m: { k: 'timeout' } });
  });
  it('규칙 버전이 지금과 다른 판', () => {
    for (const rules of [WALL_RULES - 1, WALL_RULES + 1, 0, String(WALL_RULES), null, undefined]) {
      expect(buildReplay({ ...good(), rules }), String(rules)).toBeNull();
    }
    expect(canReplay(WALL_RULES)).toBe(true);
    expect(canReplay(WALL_RULES - 1)).toBe(false);
    expect(canReplay(WALL_RULES + 1)).toBe(false);
  });
  it('끝나지 않은 판 · 결과가 없는 판', () => {
    expect(buildReplay(wire(states[14]))).toBeNull();
    expect(buildReplay({ ...good(), result: null })).toBeNull();
    const cut = good();
    expect(buildReplay({ ...cut, log: cut.log.slice(0, -1) })).toBeNull();
  });
  it('손댄 판: 결과 · 벽 · 말 · 기록의 수가 규칙으로 다시 둔 것과 다르면 거절', () => {
    const g = good();
    const r = g.result!;
    expect(buildReplay({ ...g, result: { ...r, winner: r.winner === 0 ? 1 : 0 } })).toBeNull();
    expect(buildReplay({ ...g, result: { ...r, score: [r.score[0] + 1, r.score[1]] } })).toBeNull();
    expect(buildReplay({ ...g, result: { ...r, reason: 'leave' } })).toBeNull();
    expect(buildReplay({ ...g, result: { ...r, reason: 'timeout' } })).toBeNull();
    const w = g.walls.indexOf(0);
    expect(buildReplay({ ...g, walls: g.walls.map((v, i) => (i === w ? 1 : v)) })).toBeNull();
    expect(buildReplay({ ...g, pieces: [[g.pieces[0][1], g.pieces[0][0]], g.pieces[1]] })).toBeNull();
    expect(buildReplay({ ...g, turn: g.turn === 0 ? 1 : 0 })).toBeNull();
    expect(buildReplay({ ...g, breakUsed: [!g.breakUsed[0], g.breakUsed[1]] })).toBeNull();
    expect(buildReplay({ ...g, extra: 1 })).toBeNull();
    // 기록의 수 하나를 바꾼다 (둘 수 없는 수 · 둘 수 있지만 다른 수 · 남의 차례)
    const edit = (i: number, p: unknown) => ({ ...g, log: g.log.map((x, k) => (k === i ? p : x)) });
    expect(buildReplay(edit(0, { s: g.log[0].s, m: { k: 'place', c: 99 } }))).toBeNull();
    expect(buildReplay(edit(0, { s: g.log[0].s, m: { k: 'place', c: (g.log[0].m as { c: number }).c === 0 ? 1 : 0 } }))).toBeNull();
    expect(buildReplay(edit(0, { s: g.log[0].s === 0 ? 1 : 0, m: g.log[0].m }))).toBeNull();
    expect(buildReplay(edit(5, { s: g.log[5].s, m: { k: 'move', p: 0, to: 48, w: 0 } }))).toBeNull();
    expect(buildReplay(edit(5, null))).toBeNull();
    expect(buildReplay(edit(5, { s: g.log[5].s }))).toBeNull();
    // 시간 초과로 대신 둔 수(auto)는 규칙이 다시 정한 것과 같아야 한다
    const auto = g.log[9].auto as { k: 'move'; p: number; to: number; w: number };
    expect(buildReplay(edit(9, { ...g.log[9], auto: { ...auto, w: (auto.w + 1) % 84 } }))).toBeNull();
    expect(buildReplay(edit(9, { s: g.log[9].s, m: g.log[9].m }))).toBeNull();
    expect(buildReplay({ ...g, log: [...g.log, g.log[g.log.length - 1]] })).toBeNull();
  });
  it('나간 판의 결과를 바꾼 것', () => {
    const before = states[10];
    const left = wire(resign(before, 0));
    expect(buildReplay(left)).not.toBeNull();
    expect(buildReplay({ ...left, result: { ...left.result!, winner: null } })).toBeNull();
    expect(buildReplay({ ...left, result: { ...left.result!, reason: 'normal' } })).toBeNull();
    expect(buildReplay({ ...left, result: { ...left.result!, score: [40, 9] } })).toBeNull();
  });
  it('판이 아닌 것 · 모양이 틀린 것 · 너무 긴 기록', () => {
    for (const v of [null, undefined, 0, 'x', [], {}, { rules: WALL_RULES }]) expect(buildReplay(v)).toBeNull();
    const g = good();
    expect(buildReplay({ ...g, opts: null })).toBeNull();
    expect(buildReplay({ ...g, opts: { breaker: 'yes', first: 'host' } })).toBeNull();
    expect(buildReplay({ ...g, opts: { breaker: true, first: 'me' } })).toBeNull();
    expect(buildReplay({ ...g, seed: '77' })).toBeNull();
    expect(buildReplay({ ...g, log: 'none' })).toBeNull();
    expect(buildReplay({ ...g, log: Array.from({ length: REPLAY_MAX_PLIES + 1 }, () => g.log[0]) })).toBeNull();
    expect(REPLAY_MAX_PLIES).toBeGreaterThanOrEqual(4 + 84 + 2 + 1);
  });
  it('same: 열쇠 순서는 보지 않고 값은 모두 본다', () => {
    expect(same({ a: 1, b: [1, { c: null }] }, { b: [1, { c: null }], a: 1 })).toBe(true);
    expect(same({ a: 1, b: undefined }, { a: 1 })).toBe(true);
    expect(same({ a: 1 }, { a: 1, b: 2 })).toBe(false);
    expect(same([1, 2], [2, 1])).toBe(false);
    expect(same([], {})).toBe(false);
    expect(same(null, {})).toBe(false);
    expect(same(0, false)).toBe(false);
    expect(same({ a: null }, { a: undefined })).toBe(false);
  });
});

describe('보기 조작: 처음 · 한 수 뒤로 · 자동 재생 · 한 수 앞으로 · 끝 · 속도', () => {
  const at = (i: number, playing = false, speed: Cursor['speed'] = 1): Cursor => ({ i, playing, speed });
  it('열면 빈 판에서 자동 재생으로 시작한다 (수가 없는 판은 멈춘 채)', () => {
    expect(startCursor(48)).toEqual(at(0, true));
    expect(startCursor(0)).toEqual(at(0, false));
  });
  it('자동 재생은 한 수씩 나아가 마지막 수에서 멈춘다', () => {
    let c = startCursor(3);
    const seen = [c.i];
    for (let k = 0; k < 10 && c.playing; k++) {
      c = control(c, 3, 'tick');
      seen.push(c.i);
    }
    expect(seen).toEqual([0, 1, 2, 3]);
    expect(c).toEqual(at(3, false));
    expect(control(c, 3, 'tick')).toEqual(c);
    // 멈춘 동안의 시계는 아무것도 바꾸지 않는다
    expect(control(at(1), 3, 'tick')).toEqual(at(1));
  });
  it('손으로 옮기면 멈추고, 처음과 끝을 넘지 않는다', () => {
    expect(control(at(2, true), 5, 'prev')).toEqual(at(1));
    expect(control(at(0, true), 5, 'prev')).toEqual(at(0));
    expect(control(at(2, true), 5, 'next')).toEqual(at(3));
    expect(control(at(5), 5, 'next')).toEqual(at(5));
    expect(control(at(3, true, 4), 5, 'first')).toEqual(at(0, false, 4));
    expect(control(at(3, true, 2), 5, 'end')).toEqual(at(5, false, 2));
  });
  it('재생 · 멈춤: 끝에서 누르면 처음부터 다시', () => {
    expect(control(at(2, true), 5, 'toggle')).toEqual(at(2, false));
    expect(control(at(2), 5, 'toggle')).toEqual(at(2, true));
    expect(control(at(5), 5, 'toggle')).toEqual(at(0, true));
    expect(control(at(0), 0, 'toggle')).toEqual(at(0));
  });
  it('속도는 1× → 2× → 4× → 1× 로 돌고 재생 상태 · 자리는 그대로', () => {
    expect([...SPEEDS]).toEqual([1, 2, 4]);
    let c = at(4, true);
    const speeds = [];
    for (let k = 0; k < 4; k++) {
      c = control(c, 9, 'speed');
      speeds.push(c.speed);
      expect(c.i).toBe(4);
      expect(c.playing).toBe(true);
    }
    expect(speeds).toEqual([2, 4, 1, 2]);
    expect(SPEEDS.map(stepDelay)).toEqual([STEP_MS, STEP_MS / 2, STEP_MS / 4]);
  });
});

describe('글', () => {
  it('화면에 내내 떠 있는 표시 · 볼 수 없는 판', () => {
    expect(REPLAY_LABEL).toBe('다시 보기 — 기록되지 않아요');
    expect(REPLAY_REFUSED).toBe('이 판은 다시 볼 수 없어요');
  });
  it('끝난 모습: 누가 · 어떻게 (기권 · 시간 초과는 결과에서 읽는다)', () => {
    const names = ['토끼', 'AI 보통'] as const;
    expect(endText({ score: [27, 22], winner: 0, reason: 'normal' }, names)).toEqual({ head: '토끼 승', how: '땅 27 : 22' });
    expect(endText({ score: [20, 29], winner: 1, reason: 'normal' }, names, 0)).toEqual({ head: 'AI 보통 승', how: '땅 29 : 20' });
    expect(endText({ score: [24, 24], winner: null, reason: 'normal' }, names)).toEqual({ head: '무승부', how: '땅 24 : 24' });
    expect(endText({ score: [3, 2], winner: 0, reason: 'leave' }, names, 0)).toEqual({ head: '토끼 승', how: '상대가 나갔어요' });
    expect(endText({ score: [3, 2], winner: 1, reason: 'leave' }, names, 0)).toEqual({ head: 'AI 보통 승', how: '나가서 졌어요' });
    expect(endText({ score: [3, 2], winner: 1, reason: 'leave' }, names)).toEqual({ head: 'AI 보통 승', how: '상대가 나갔어요' });
    expect(endText({ score: [3, 2], winner: 1, reason: 'timeout' }, names, 0).how).toBe(`시간을 ${MAX_TIMEOUTS}번 넘겼어요`);
    expect(endText({ score: [3, 2], winner: 1, reason: 'timeout' }, names, 1).how).toBe(`상대가 시간을 ${MAX_TIMEOUTS}번 넘겼어요`);
    expect(endText({ score: [3, 2], winner: 0, reason: 'timeout' }, names).how).toBe(`상대가 시간을 ${MAX_TIMEOUTS}번 넘겼어요`);
  });
  it('날짜 · AI 이름', () => {
    expect(whenText(new Date(2026, 11, 25, 9, 5).getTime())).toBe('12.25 09:05');
    expect(whenText(0)).toBe('');
    expect(whenText(NaN)).toBe('');
    expect(aiName('easy')).toBe('AI 쉬움');
    expect(aiName('hard')).toBe('AI 어려움');
    expect(aiName(null)).toBe('AI 보통');
  });
});

describe('서버 답 고르기 (목록 · 판 하나)', () => {
  const id = '0b9d6c1e-2f3a-4b5c-8d7e-9f0a1b2c3d4e';
  it('목록: 모양이 맞는 줄만, 한 쪽에 10개까지', () => {
    const mine = { id, at: '2026-12-25T05:00:00+00:00', kind: 'ai', level: 'hard', opp: null, seat: 0, winner: 1, plies: 48, rules: WALL_RULES };
    const top = { id, at: 1_800_000_000_000, names: ['토끼', '호랑이'], winner: null, plies: 30, rules: 1 };
    const got = cleanLists({ mine: [mine, { ...mine, id: 'bad id!' }, { ...mine, seat: 2 }, { ...mine, kind: 'x' }, null, 3], top: [top, { ...top, names: ['토끼'] }, { ...top, names: ['토끼', ''] }] })!;
    expect(got.mine).toEqual([{ ...mine, at: Date.parse(mine.at) }]);
    expect(got.top).toEqual([top]);
    expect(cleanLists({ mine: Array.from({ length: 30 }, () => mine), top: Array.from({ length: 30 }, () => top) })).toMatchObject({ mine: { length: REPLAY_LIST_MAX }, top: { length: REPLAY_LIST_MAX } });
    // 모르는 값은 안전한 쪽으로
    expect(cleanLists({ mine: [{ ...mine, level: 'god', opp: 7, winner: 5, plies: -1, rules: '2', at: 'never' }], top: [] })!.mine[0])
      .toEqual({ id, at: 0, kind: 'ai', level: null, opp: null, seat: 0, winner: null, plies: 0, rules: 0 });
    for (const v of [null, [], 'x', {}, { mine: [] }, { mine: {}, top: [] }]) expect(cleanLists(v)).toBeNull();
    expect(REPLAY_TOP_MIN_PLIES).toBe(6);
  });
  it('판 하나: 이름 · 자리 · 상태', () => {
    const state = { rules: WALL_RULES };
    expect(cleanGame({ id, kind: 'pvp', level: null, me: -1, names: ['토끼', '호랑이'], state })).toEqual({ id, kind: 'pvp', level: null, me: -1, names: ['토끼', '호랑이'], state });
    expect(cleanGame({ id, kind: 'ai', level: 'easy', me: 0, names: ['토끼', null], state })).toEqual({ id, kind: 'ai', level: 'easy', me: 0, names: ['토끼', null], state });
    expect(cleanGame({ id, kind: 'pvp', level: null, me: 7, names: 'x', state })).toMatchObject({ me: -1, names: [null, null] });
    for (const v of [null, {}, { id, kind: 'pvp', state: null }, { id: '', kind: 'pvp', state }, { id, kind: 'solo', state }, { id, kind: 'pvp', state: [] }]) expect(cleanGame(v)).toBeNull();
  });
  it('보기 화면에 넘길 이름: 방장 · 상대, AI 판의 상대는 난이도', () => {
    const base = { id, me: 0 as const, state: {} };
    expect(sourceOf({ ...base, kind: 'ai', level: 'hard', names: ['토끼', null] }).names).toEqual(['토끼', 'AI 어려움']);
    expect(sourceOf({ ...base, kind: 'pvp', level: null, names: ['토끼', '호랑이'] }).names).toEqual(['토끼', '호랑이']);
    expect(sourceOf({ ...base, kind: 'pvp', level: null, names: ['토끼', null] }).names).toEqual(['토끼', '상대']);
    expect(sourceOf({ ...base, me: -1, kind: 'pvp', level: null, names: ['토끼', '호랑이'] })).toMatchObject({ id, me: -1 });
  });
});

describe('테스트 모드 (?local=1): 내 끝난 판 목록 · 판 하나 읽기', () => {
  it('끝난 판만 목록에 있고, 읽은 판은 그대로 다시 둘 수 있다. 읽기는 아무것도 기록하지 않는다', async () => {
    let saved: LocalMissions | null = null;
    let saves = 0;
    const api = createLocalApi('나', { load: () => saved, save: (m) => void (saves++, saved = JSON.parse(JSON.stringify(m))) });
    expect(await api.replays()).toEqual({ mine: [], top: [] });
    let g = (await api.act('ai', { level: 'normal', opts: { first: 'host', breaker: true } })).game!;
    // 두는 중인 판은 목록에 없고 읽을 수도 없다
    expect((await api.replays()).mine).toEqual([]);
    await expect(api.replay(g.id)).rejects.toThrow('no game');
    for (let i = 0; i < 200 && g.status === 'playing'; i++) {
      const s = g.state!;
      g = (await api.act('move', { id: g.id, ply: s.ply, move: decide(s, 0, 'easy', aiRng(s))! })).game!;
    }
    expect(g.status).toBe('done');
    const savesAfterGame = saves;
    const missions = JSON.stringify(await api.missions());
    const stats = JSON.stringify((await api.act('lobby')).stats);
    for (let k = 0; k < 3; k++) {
      const lists = await api.replays();
      expect(lists.top).toEqual([]);
      expect(lists.mine).toHaveLength(1);
      expect(lists.mine[0]).toMatchObject({
        id: g.id, kind: 'ai', level: 'normal', opp: null, seat: 0, winner: g.state!.result!.winner, plies: g.state!.log.length, rules: WALL_RULES,
      });
      expect(lists.mine[0].at).toBeGreaterThan(0);
      const one = await api.replay(g.id);
      expect(one).toMatchObject({ id: g.id, kind: 'ai', level: 'normal', me: 0, names: ['나', null] });
      const rp = buildReplay(sourceOf(one).state)!;
      expect(rp.frames.length).toBe(g.state!.log.length + 1);
      expect(rp.frames[rp.frames.length - 1]).toEqual(g.state);
      expect(sourceOf(one).names).toEqual(['나', 'AI 보통']);
    }
    // 읽기만 했다: 미션 저장 · 전적 · 오늘 AI 기록이 그대로
    expect(saves).toBe(savesAfterGame);
    expect(JSON.stringify(await api.missions())).toBe(missions);
    expect(JSON.stringify((await api.act('lobby')).stats)).toBe(stats);
    const none = await api.replay('nope').catch((e: unknown) => e);
    expect(none).toBeInstanceOf(ApiError);
    expect((none as Error).message).toBe('no game');
  }, 30_000);
});

// ---------------- 길이 막혀 있다 (파일의 가져오기와 글로 확인) ----------------

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '../../..');
const text = (p: string) => readFileSync(p, 'utf8').replace(/\r\n/g, '\n');
const rel = (p: string) => p.slice(root.length + 1).replace(/\\/g, '/');
const VIEW = resolve(here, '../src/ui/replay.ts');
const CORE = resolve(here, '../src/replay.ts');
const APP = resolve(here, '../src/ui/app.ts');

interface Edge { from: string; to: string; names: string[]; typeOnly: boolean }
/** 파일 하나의 가져오기 (상대 길만 따라간다. 꾸러미 이름은 to 에 그대로) */
function importsOf(file: string): Edge[] {
  const src = text(file);
  const out: Edge[] = [];
  const add = (spec: string, clause: string, typeOnly: boolean) => {
    const names = [...clause.matchAll(/(?:^|[{,])\s*(?:type\s+)?([A-Za-z_$][\w$]*)/g)].map((m) => m[1]);
    if (!spec.startsWith('.')) return void out.push({ from: file, to: spec, names, typeOnly });
    const base = resolve(dirname(file), spec);
    const hit = [base, `${base}.ts`, `${base}.js`, resolve(base, 'index.ts')].find((p) => existsSync(p) && !readdirSafe(p));
    if (!hit) throw new Error(`가져온 파일을 찾지 못했다: ${spec} (${rel(file)})`);
    out.push({ from: file, to: hit, names, typeOnly });
  };
  // 줄 어디에 있든 찾는다 (한 줄에 문장이 둘이어도). 주석 속의 글이 걸려도 좋다 — 더 엄하게 보는 쪽이다
  for (const m of src.matchAll(/\bimport\s+(type\s+)?([^'"`;()]*?)\s*from\s*['"]([^'"]+)['"]/g)) add(m[3], m[2], !!m[1]);
  for (const m of src.matchAll(/\bimport\s*['"]([^'"]+)['"]/g)) add(m[1], '', false);
  for (const m of src.matchAll(/\bexport\s+(type\s+)?([^'"`;()=]*?)\s*from\s*['"]([^'"]+)['"]/g)) add(m[3], m[2], !!m[1]);
  return out;
}
const readdirSafe = (p: string) => {
  try {
    readdirSync(p);
    return true;
  } catch {
    return false;
  }
};
/** file 에서 시작해 실행 때 실제로 딸려 오는 파일 모두 (type 만 가져오는 것은 빌드에서 사라지므로 뺀다) */
function closure(file: string): { files: Set<string>; edges: Edge[] } {
  const files = new Set<string>([file]);
  const edges: Edge[] = [];
  const todo = [file];
  while (todo.length) {
    const f = todo.pop()!;
    if (!/\.(ts|js)$/.test(f)) continue;
    for (const e of importsOf(f)) {
      if (e.typeOnly) continue;
      edges.push(e);
      if (e.to.startsWith('.') || !/[\\/]/.test(e.to) || files.has(e.to) || !existsSync(e.to)) continue;
      files.add(e.to);
      todo.push(e.to);
    }
  }
  return { files, edges };
}

describe('보기 화면은 기록 · 지급 길에 닿지 않는다', () => {
  const { files, edges } = closure(VIEW);
  const names = [...files].map(rel);
  it('보기 화면이 가져오는 것: 규칙 · 다시 두기 계산 · 판 그리기 · 얼굴뿐', () => {
    expect(importsOf(VIEW).map((e) => rel(e.to)).sort()).toEqual([
      'games/wall/src/replay.ts', 'games/wall/src/ui/board.ts', 'games/wall/src/ui/faces.ts', 'supabase/functions/_shared/wall/rules.ts',
    ]);
    // 계산 부분은 규칙만
    expect(importsOf(CORE).map((e) => rel(e.to))).toEqual(['supabase/functions/_shared/wall/rules.ts']);
  });
  it('딸려 오는 파일 어디에도 서버 연결 · 판 화면 · 심판 · 미션이 없다', () => {
    expect(names).toContain('games/wall/src/replay.ts');
    expect(names).toContain('supabase/functions/_shared/wall/rules.ts');
    for (const bad of [
      'games/wall/src/net/api.ts', 'games/wall/src/net/lobby.ts', 'games/wall/src/ui/app.ts', 'games/wall/src/main.ts',
      'supabase/functions/_shared/wall/server.ts', 'supabase/functions/_shared/wall/missions.ts', 'supabase/functions/_shared/wall/ai.ts',
      'supabase/functions/_shared/missions.ts', 'shared/missions-ui.js',
    ]) expect(names, bad).not.toContain(bad);
    expect(names.filter((n) => /missions|server|api|lobby|wallet|reward/i.test(n))).toEqual([]);
    // 꾸러미(@supabase/…)를 실행 때 가져오는 파일이 없다
    expect(edges.filter((e) => !/[\\/]/.test(e.to) || e.to.startsWith('@')).map((e) => `${rel(e.from)} → ${e.to}`)).toEqual([]);
  });
  it('공통 모듈 연결(net/world.ts)에서는 얼굴 그림 주소만 가져온다 (Supabase · 로그인 · 소리를 부르는 것은 가져오지 않는다)', () => {
    const world = edges.filter((e) => rel(e.to) === 'games/wall/src/net/world.ts');
    expect(world.map((e) => rel(e.from))).toEqual(['games/wall/src/ui/faces.ts']);
    expect(world.flatMap((e) => e.names)).toEqual(['zodiacFace']);
    // 그 밖의 파일은 실행 중에 다른 모듈을 불러오지 않는다
    for (const f of files) {
      if (!/\.ts$/.test(f) || rel(f) === 'games/wall/src/net/world.ts') continue;
      expect(text(f), rel(f)).not.toMatch(/\bimport\s*\(/);
    }
  });
  it('보기 화면 · 계산 부분의 글에 서버 · 저장 · 결과 · 미션에 닿는 이름이 없다', () => {
    const banned = [
      'api', 'Api', 'world', 'worldSupabase', 'localStorage', 'sessionStorage', 'indexedDB', 'cookie', 'fetch(', 'XMLHttpRequest', 'WebSocket', 'sendBeacon',
      '.rpc(', '.invoke(', '.channel(', '.act(', 'act(', 'send(', 'listen(', 'ping(', 'leaveTo', 'showResult', 'showGame', 'showHome', 'pollNow', 'enter(',
      'rematch', 'mission', 'Mission', 'coin', 'Coin', 'record', 'wallet', 'store(', 'navigator.', 'location', 'history.',
      'require(', 'import.meta', 'Worker', 'postMessage', 'BroadcastChannel', 'EventSource',
    ];
    for (const f of [VIEW, CORE]) for (const word of banned) expect(text(f), `${rel(f)} 에 ${word}`).not.toContain(word);
    // 보기 화면이 스스로 하는 일: 그리기 · 시계 · 글쇠 듣기뿐
    const view = text(VIEW);
    expect(view).toContain('export function mountReplay(');
    expect(view).toContain('buildReplay(src.state)');
    expect(view).toContain('REPLAY_LABEL');
    expect(view).toContain('REPLAY_REFUSED');
  });
  it('조작 버튼의 이름 (aria-label) · 나가기', () => {
    const view = text(VIEW);
    for (const label of ['처음', '한 수 뒤로', '자동 재생', '멈춤', '한 수 앞으로', '끝']) expect(view, label).toContain(`'${label}'`);
    expect(view).toContain('aria-label="${label}"');
    expect(view).toContain('id="rpExit">나가기</button>');
    // 속도: 1× → 2× → 4×
    expect(view).toContain('`${cur.speed}×`');
  });
});

describe('홈 · 결과 창의 다시 보기 (app.ts)', () => {
  const app = text(APP);
  const section = (() => {
    const from = app.indexOf('// ---------------- 다시 보기');
    expect(from).toBeGreaterThan(0);
    const to = app.indexOf('\n// ----------------', from + 10);
    expect(to).toBeGreaterThan(from);
    return app.slice(from, to);
  })();
  it('다시 보기 구역이 서버에 하는 일은 목록 읽기 · 판 하나 읽기뿐이다', () => {
    expect([...new Set([...section.matchAll(/\bapi\.(\w+)/g)].map((m) => m[1]))].sort()).toEqual(['replay', 'replays']);
    for (const word of ['.act(', 'store(', 'localStorage', 'mis.', 'createMissionWatch', 'recordMissions', 'showGame(', 'showResult', 'leaveTo', 'pollNow', 'enter(', 'listen(', 'ping(', 'rematch']) {
      expect(section, word).not.toContain(word);
    }
    expect(section).toContain('function showReplay(');
    expect(section).toContain('mountReplay(');
    expect(section).toContain("setScreen('<div class=\"screen replay\"");
    // 다시 볼 수 없는 판은 화면을 바꾸기 전에 거른다
    expect(section).toMatch(/if \(!buildReplay\(src\.state\)\) return toast\(REPLAY_REFUSED\)/);
  });
  it('보기 화면은 판 화면(.screen.game)이 아니다: 판 화면의 늦은 답 · 시계가 끼어들지 않는다', () => {
    expect(section).not.toContain('screen game');
    // 화면을 바꾸는 setScreen 은 앞 화면의 끄기(시계 · 읽기 · 알림 듣기)를 먼저 부른다
    expect(app).toMatch(/function setScreen\(html: string, onLeave\?: \(\) => void\) \{\n\s*cleanup\?\.\(\);/);
    // 판 화면을 떠나면 그 화면의 서버 읽기는 끝이다: 시계 · 알림 듣기를 거두고, 느린 읽기가 예약해 둔 '다음 읽기'도 나가지 않는다 (closed)
    expect(app).toMatch(/<\/div>`, \(\) => \{\n\s*closed = true;\n\s*clearInterval\(poller\);\n\s*clearInterval\(ticker\);\n\s*unlisten\(\);/);
    expect(app).toMatch(/const pollNow = async \(ping = false\) => \{\n\s*if \(closed\) return;/);
    expect(app).toContain("if (closed || !document.querySelector('.screen.game')) return;");
  });
  it('결과 창의 다시 보기: 메모리에 있는 판으로 바로 (서버를 부르지 않는다), 재대결을 눌러 둔 동안은 막는다', () => {
    const m = /rpl\.addEventListener\('click', \(\) => \{\n([\s\S]*?)\n    \}\);/.exec(app);
    expect(m).not.toBeNull();
    expect(m![1]).toContain('showReplay({ id: g.id, state: g.state, me,');
    expect(m![1]).not.toContain('api.');
    expect(app).toContain('rpl.disabled = asking || (g.kind === \'pvp\' && mine && !left);');
    // 돌아오면 결과 창을 조용히 다시 (소리 · 다음 난이도 기억은 처음 한 번만)
    expect(app).toContain('() => showGame(g, record, true)');
    expect(app).toContain("if (!quiet) sfx(win ? 'win' : lose ? 'lose' : 'flip');");
    expect(app).toContain("if (!quiet && easyWin && savedLevel() === 'easy') store(LEVEL_KEY, 'normal');");
  });
  it('글: 버튼 · 목록 제목 · 탭 · 빈 목록 · 못 불러옴 · 이전 버전', () => {
    for (const s of ['🎬 다시 보기', '🎬 지난 판 다시 보기', '내 대국', '고수 대국', '이전 버전', '아직 다시 볼 판이 없어요', '불러오지 못했어요']) expect(app, s).toContain(s);
    // 홈의 시작 버튼 길은 그대로 (e2e: #ai → #start → #coachGo → svg.board), 다시 보기는 더한 버튼
    for (const id of ['id="ai"', 'id="mk"', 'id="rank"', 'id="help"', 'id="replays"', 'id="start"', 'id="coachGo"', 'id="home"', 'id="again"', 'id="see"', 'id="rpl"']) expect(app, id).toContain(id);
  });
});

describe('서버: 다시 보기 SQL 은 읽기만 한다', () => {
  const dir = resolve(root, 'supabase/migrations');
  const file = readdirSync(dir).filter((f) => f.endsWith('_wall_replay.sql'));
  const sql = file.length === 1 ? text(resolve(dir, file[0])).replace(/--[^\n]*/g, '') : '';
  it('함수는 모두 stable · immutable 이고 (Postgres 가 그 안의 쓰기를 거절한다) 쓰는 문장이 없다', () => {
    expect(file).toHaveLength(1);
    const fns = [...sql.matchAll(/create or replace function public\.(\w+)\([^)]*\)[\s\S]*?language (?:sql|plpgsql) (\w+)/g)].map((m) => [m[1], m[2]]);
    expect(fns).toEqual([['_wall_replay_min_plies', 'immutable'], ['_wall_replay_top', 'stable'], ['wall_replay_list', 'stable'], ['wall_replay_get', 'stable']]);
    expect(sql).not.toMatch(/\b(insert|update|delete|truncate|merge|perform|alter|drop|nextval|pg_notify)\b/i);
    for (const word of ['wall_record', '_grant_sia_coin', '_mission_add', '_count_play', 'wall_rankings', 'wallets', '_require_open', 'wall_check']) expect(sql, word).not.toContain(word);
  });
  it('권한: 모두 거둔 뒤 로그인한 사람에게 목록 · 판 하나만. 로그인이 없으면 거절', () => {
    for (const fn of ['_wall_replay_min_plies()', '_wall_replay_top()', 'wall_replay_list()', 'wall_replay_get(uuid)']) {
      expect(sql, fn).toContain(`revoke all on function public.${fn} from public, anon, authenticated;`);
    }
    expect([...sql.matchAll(/grant execute on function public\.([\w()]+) to (\w+);/g)].map((m) => `${m[1]} ${m[2]}`))
      .toEqual(['wall_replay_list() authenticated', 'wall_replay_get(uuid) authenticated']);
    expect(sql.match(/security definer set search_path = public/g)).toHaveLength(3);
    expect(sql.match(/if me is null then raise exception 'need login'; end if;/g)).toHaveLength(2);
    // 남의 판 · 없는 판 · 끝나지 않은 판은 모두 같은 답
    expect(sql.match(/raise exception 'no game'/g)).toHaveLength(2);
  });
});
