import { describe, expect, it } from 'vitest';
import { Match } from '../src/game/match';
import { applyTurn, replayRoom, type SeatIn, type TurnLog } from '../src/game/replay';
import type { NetMsg, Room } from '../src/net/backend';
import type { LiveState, TurnRecord } from '../src/net/protocol';
import { Book, SKIP_MS, checkerOf, cleanLive, cleanTurn, gameOf, sameTurn, type Checked, type Known } from '../src/net/trust';

const room = (ids: string[], seed: number): Room => ({
  id: 'r',
  lobby: 'l',
  name: 'n',
  map: 'hill' as Room['map'],
  status: 'playing',
  players: ids.map((id, i) => ({ id, name: id, tank: 'rat' as never, team: (i % 2) as 0 | 1, items: [] })),
  seed,
  host_id: ids[0],
  game_no: 1,
  created_at: '',
});

/** 이 판에서는 a(0번 자리)가 홀수 턴, b(1번 자리)가 짝수 턴을 둔다. 힘 100 은 맵 밖으로 날아가 아무도 다치지 않고, 36턴에 물이 차올라 끝난다 */
const DUO = room(['a', 'b'], 3);
const newMatch = (r: Room) => {
  const g = gameOf(r);
  return new Match(g.setups, g.mapId, g.seed, g.options);
};

type Move = Partial<Pick<TurnLog, 'runs' | 'ai'>> & { power?: number | null; angle?: number };
/** 기록 뒤로 한 턴씩 더 둔다 (moves 하나 = 한 턴. power 가 null 이면 쏘지 않고 넘긴다) */
function play(r: Room, prefix: readonly TurnLog[], ...moves: Move[]): TurnLog[] {
  const m = newMatch(r);
  for (const rec of prefix) {
    m.startTurn();
    applyTurn(m, rec);
  }
  const log = [...prefix];
  for (const { runs = [], power = 100, angle, ai } of moves) {
    m.startTurn();
    if (m.over) throw new Error(`${m.turn}턴에 이미 끝났다`);
    const t = m.cur;
    const rec: TurnLog = { turn: m.turn, runs, input: power === null ? null : { angle: angle ?? t.angle, facing: t.facing, power, weapon: 0, itemSlot: null }, facing: t.facing, used: [], usedAt: [] };
    if (ai) rec.ai = ai;
    applyTurn(m, rec);
    log.push(rec);
  }
  return log;
}
const shots = (n: number): Move[] => Array.from({ length: n }, () => ({}));
/** 기록을 끝까지 돌린 판의 지문 (다음 턴은 시작하지 않았다) */
function hashOf(r: Room, log: readonly TurnLog[]): string {
  const m = newMatch(r);
  for (const rec of log) {
    m.startTurn();
    applyTurn(m, rec);
  }
  return m.stateHash();
}

const T0 = 1_000_000;
/** n 턴이 끝난 때: 한 턴에 10초 */
const at = (n: number) => T0 + n * 10_000;

/** a 의 기기: log 를 함께 두었다 (홀수 턴은 a 가 보냈고, 짝수 턴은 b 에게 받았다) */
function deviceA(log: readonly TurnLog[], opt: { by?: (turn: number) => string; clock?: () => number } = {}) {
  const book = new Book('a', T0, opt.clock);
  for (const r of log) {
    const by = opt.by?.(r.turn) ?? (r.turn % 2 ? 'a' : 'b');
    if (by === 'a') book.send({ ...r, from: 'a' }, at(r.turn), true);
    else book.use({ ...r, from: by }, at(r.turn));
  }
  const known = (o: Partial<Known> = {}): Known => ({ me: 0, from: 'b', log, book, undo: 1, now: at(log.length) + 60_000, ...o });
  return { book, known };
}

/** log 까지 둔 기기가 turn 턴을 막 시작했을 때의 판 상태를 담아 보내는 답 */
const answer = (log: readonly TurnLog[], turn = log.length + 1): NetMsg => ({ t: 'snap', to: 'a', from: 'b', snap: { turn } as never, log: log.slice(0, turn - 1), records: log.slice(turn - 1).map((r) => ({ ...r, from: 'b' })), elapsed: 0 });

const check = checkerOf(DUO);
const turnsOf = (c: Checked | null) => c && [...c.log, ...c.records].map((r) => r.turn);

describe('받은 기록의 모양', () => {
  const good = { turn: 3, runs: [4, -2], input: { angle: 40.5, facing: 1, power: 61, weapon: 1, itemSlot: null }, facing: -1, used: [0], usedAt: [2], from: 'b' };

  it('아는 칸만 옮겨 담는다 (배열도 새로 만든다)', () => {
    const r = cleanTurn({ ...good, html: '<img>', input: { ...good.input, x: 1 } })!;
    expect(r).toEqual(good);
    expect(r.runs).not.toBe(good.runs);
    expect(cleanTurn({ turn: 1, runs: [], input: null, facing: 1 })).toEqual({ turn: 1, runs: [], input: null, facing: 1, used: [], usedAt: [] });
    expect(cleanTurn({ ...good, ai: 1 })?.ai).toBe(1);
  });

  it('틀린 모양은 버린다', () => {
    const bad: unknown[] = [null, 3, 'x', {}, { ...good, turn: 0 }, { ...good, turn: 1.5 }, { ...good, turn: '3' }, { ...good, turn: 1e9 }, { ...good, runs: ['<b>'] }, { ...good, runs: null }, { ...good, facing: '1' }, { ...good, input: { ...good.input, power: '<img>' } }, { ...good, input: { ...good.input, weapon: 3 } }, { ...good, used: [0, 0, 0, 0] }, { ...good, usedAt: [] }, { ...good, ai: 2 }];
    for (const v of bad) expect(cleanTurn(v), JSON.stringify(v)).toBeNull();
    expect(cleanTurn(good, 4)).toBeNull();
  });

  it('실시간 진행 상황도 같은 규칙으로 본다', () => {
    const live: LiveState = { turn: 3, runs: [5], angle: 33.3, facing: 1, power: 0, charging: false, weapon: 0, itemSlot: null, used: [], usedAt: [], from: 'b' };
    expect(cleanLive(live)).toEqual(live);
    expect(cleanLive({ ...live, used: undefined, usedAt: undefined })).toEqual(live);
    for (const v of [null, 'x', { ...live, power: 'x' }, { ...live, angle: null }, { ...live, runs: [0] }, { ...live, runs: [99999] }]) expect(cleanLive(v), JSON.stringify(v)).toBeNull();
  });

  it('같은 턴인지는 둔 것만 견준다 (보낸 기기 · 빠진 빈 칸은 보지 않는다)', () => {
    const a = { turn: 1, runs: [3], input: null, facing: 1 } as TurnLog;
    expect(sameTurn(a, { ...a, used: [], usedAt: [], from: 'b' } as TurnRecord)).toBe(true);
    expect(sameTurn(a, { ...a, runs: [2] })).toBe(false);
    expect(sameTurn(a, { ...a, ai: 1 })).toBe(false);
    expect(sameTurn(a, undefined)).toBe(false);
    expect(sameTurn(undefined, undefined)).toBe(false);
  });
});

describe('받은 판 상태 확인', () => {
  const log = play(DUO, [], ...shots(8));

  it('시험이 기대는 판: a 가 홀수 턴, b 가 짝수 턴이고 36턴에 물이 차올라 끝난다', () => {
    const m = newMatch(DUO);
    const who: number[] = [];
    for (const r of play(DUO, [], ...shots(36))) {
      m.startTurn();
      who.push(m.current);
      applyTurn(m, r);
    }
    expect(who).toEqual(Array.from({ length: 36 }, (_, i) => i % 2));
    expect(m.over).toBe(false);
    m.startTurn();
    expect(m.over).toBe(true);
  });

  it('받은 체력 · 지형은 쓰지 않는다: 기록을 다시 돌린 것이 판 상태다', () => {
    const { known } = deviceA(log.slice(0, 6));
    const m = answer(log.slice(0, 6));
    const honest = check(m, known())!;
    const lie = check({ ...m, snap: { ...honest.snap, winner: 1, tanks: honest.snap.tanks.map((t) => ({ ...t, hp: 1 })) } }, known())!;
    expect(lie).toEqual(honest);
    expect(honest.snap.turn).toBe(7);
    expect(honest.snap.current).toBe(0);
    expect(honest.snap.winner).toBeNull();
    // 이어서 두면 서버가 돌리는 것과 같은 판이다
    const again = Match.fromSnapshot(honest.snap);
    applyTurn(again, log[6]);
    expect(again.stateHash()).toBe(hashOf(DUO, log.slice(0, 7)));
  });

  it('같은 판이면 받는다: 답이 더 나아갔든 뒤처졌든 달라진 것이 없다', () => {
    const { known } = deviceA(log.slice(0, 6));
    const same = check(answer(log.slice(0, 6)), known())!;
    expect([same.same, same.news, same.undone, turnsOf(same)]).toEqual([true, [], 0, [1, 2, 3, 4, 5, 6]]);
    expect(same.since).toBe(at(6));
    // 답한 기기가 아직 내 5턴을 받지 못했다
    const behind = check(answer(log.slice(0, 4)), deviceA(log.slice(0, 5)).known())!;
    expect([behind.same, behind.news, behind.snap.turn, behind.records]).toEqual([true, [], 5, []]);
    // b 의 8턴까지 갔다 (7턴은 시간이 지나 넘어갔다)
    const far = play(DUO, log.slice(0, 6), { power: null }, {});
    const ahead = check(answer(far, 8), known())!;
    expect([ahead.same, ahead.news, ahead.snap.turn, ahead.records.map((r) => r.turn)]).toEqual([true, [7, 8], 8, [8]]);
  });

  it('내가 둔 적 없는 턴을 내 이름으로 지어내지 못한다', () => {
    const mine = log.slice(0, 6);
    const { known } = deviceA(mine);
    // 아직 두지 않은 7턴을 내가 쏜 것으로
    expect(check(answer(log.slice(0, 7), 8), known())).toBeNull();
    // 이미 쏜 5턴을 다르게 쏜 것으로
    const other = play(DUO, log.slice(0, 4), { power: 31 }, {});
    expect(check(answer(other), known())).toBeNull();
    // 걷지 않은 걸음으로 넘긴 것으로
    expect(check(answer(play(DUO, mine, { power: null, runs: [30] })), known())).toBeNull();
  });

  it('내 차례가 넘어가려면 그만큼의 시간이 정말 지나야 한다 (여러 번이면 그 수만큼)', () => {
    const mine = log.slice(0, 6);
    const { known } = deviceA(mine);
    const one = answer(play(DUO, mine, { power: null }, {}));
    expect(check(one, known({ now: at(6) + SKIP_MS - 1 }))).toBeNull();
    expect(check(one, known({ now: at(6) + SKIP_MS }))).not.toBeNull();
    const two = answer(play(DUO, mine, { power: null }, {}, { power: null }));
    expect(check(two, known({ now: at(6) + 2 * SKIP_MS - 1 }))).toBeNull();
    const ok = check(two, known({ now: at(6) + 2 * SKIP_MS }))!;
    expect(ok.news).toEqual([7, 8, 9]);
    // 다음 턴이 시작됐을 수 있는 때도 그만큼 뒤다
    expect(ok.since).toBe(at(6) + 2 * SKIP_MS);
  });

  it('넘어간 내 차례의 걸음은 내가 알린 데까지다', () => {
    const mine = log.slice(0, 6);
    const { book, known } = deviceA(mine);
    book.walk({ turn: 7, runs: [12, -3], used: [] });
    const got = (runs: number[]) => check(answer(play(DUO, mine, { power: null, runs })), known());
    expect(got([])).not.toBeNull();
    expect(got([12])).not.toBeNull();
    expect(got([12, -3])).not.toBeNull();
    expect(got([12, -4])).toBeNull();
    expect(got([-3])).toBeNull();
  });

  it('판을 다시 받아 그 턴을 처음부터 다시 했으면, 앞서 알린 걸음으로 넘어갔을 수도 있다', () => {
    const mine = log.slice(0, 6);
    const { book, known } = deviceA(mine);
    book.walk({ turn: 7, runs: [5], used: [] });
    // 화면을 잠깐 가렸다 돌아와 처음부터 다시: 남은 앞의 것(5걸음)을 들고 있을 수 있다
    book.walk({ turn: 7, runs: [], used: [] });
    book.walk({ turn: 7, runs: [-2], used: [] });
    const got = (runs: number[]) => check(answer(play(DUO, mine, { power: null, runs })), known());
    for (const runs of [[], [3], [5], [-2]]) expect(got(runs), JSON.stringify(runs)).not.toBeNull();
    for (const runs of [[6], [-3], [5, -2]]) expect(got(runs), JSON.stringify(runs)).toBeNull();
    // 그 뒤에 쏜 것을 보냈어도 (닿지 않아 넘어갔다)
    book.send({ ...play(DUO, mine, { runs: [-2] })[6], from: 'a' }, at(7), true);
    expect(got([5])?.undone).toBe(1);
  });

  it('닿았을 내 한 발이 없던 일이 되는 것은 정해진 수까지만 받아 준다', () => {
    const mine = log.slice(0, 6);
    const { known } = deviceA(mine);
    // 상대는 내 5턴을 받지 못해 넘겼다
    const undone = answer(play(DUO, log.slice(0, 4), { power: null }, {}));
    const c = check(undone, known())!;
    expect([c.same, c.undone, c.news]).toEqual([false, 1, [5]]);
    expect(check(undone, known({ undo: 0 }))).toBeNull();
    // 한 답에서 둘
    const twice = answer(play(DUO, log.slice(0, 2), { power: null }, {}, { power: null }, {}));
    expect(check(twice, known())).toBeNull();
    expect(check(twice, known({ undo: 2 }))?.undone).toBe(2);
  });

  it('이어 가던 중에: 시작하는 것도 못 본 내 차례가 넘어갔다는 것도 그 수에 넣는다', () => {
    // b 의 6턴을 기다리고 있는데, b 는 이미 쏘았고 내 7턴도 넘어갔다고 한다
    const { known } = deviceA(log.slice(0, 5));
    const late = { now: at(5) + 2 * SKIP_MS };
    const gone = answer(play(DUO, log.slice(0, 5), {}, { power: null }));
    expect(check(gone, known({ ...late, on: true }))?.undone).toBe(1);
    expect(check(gone, known({ ...late, on: true, undo: 0 }))).toBeNull();
    // 비웠다 돌아온 것이면 그럴 수 있다
    expect(check(gone, known({ ...late, undo: 0 }))?.undone).toBe(0);
    // 두고 있던 내 차례가 넘어간 것은 시간만 본다
    const { known: mine } = deviceA(log.slice(0, 6));
    expect(check(answer(play(DUO, log.slice(0, 6), { power: null })), mine({ on: true, undo: 0 }))?.undone).toBe(0);
  });

  it('그 앞 턴의 기록을 이미 들었으면 내 화면이 아직 거기까지 가지 못했어도 세지 않는다. 대신 들은 때부터 센다', () => {
    const { book, known } = deviceA(log.slice(0, 5));
    const gone = answer(play(DUO, log.slice(0, 6), { power: null }));
    const heard = { ...log[5], from: 'b' };
    const from = at(5) + 20_000;
    book.hear(heard, from);
    const got = (now: number, r: TurnRecord) => check(gone, known({ on: true, undo: 0, heard: new Map([[6, r]]), now }));
    expect(got(from + SKIP_MS, heard)?.undone).toBe(0);
    expect(got(from + SKIP_MS - 1, heard)).toBeNull();
    // 답과 다른 것을 들었으면 (남이 꾸며 보냈다) 들은 것이 아니다
    expect(got(from + SKIP_MS, { ...heard, runs: [1] })).toBeNull();
  });

  it('끊긴 줄 모르고 쏜 것은 그 수에 넣지 않는다 (그래도 끝없이는 아니다)', () => {
    const { book, known } = deviceA(log);
    // 1턴이 끝난 뒤로 아무것도 듣지 못했다
    book.cut(at(1));
    const skipped = (from: number) => {
      const moves: Move[] = [];
      for (let n = from; n <= 8; n++) moves.push(n % 2 ? { power: null } : {});
      return answer(play(DUO, log.slice(0, from - 1), ...moves));
    };
    const c = check(skipped(3), known({ undo: 0, now: at(8) + 200_000 }))!;
    expect([c.same, c.undone, c.news]).toEqual([false, 0, [3, 5, 7]]);
    // 그 앞(1턴)에 보낸 것은 닿았을 것이다
    expect(check(skipped(1), known({ undo: 0, now: at(8) + 200_000 }))).toBeNull();
    const long = play(DUO, [], ...shots(12));
    const d = deviceA(long);
    d.book.cut(at(1));
    const many = answer(play(DUO, long.slice(0, 2), ...Array.from({ length: 10 }, (_, i): Move => (i % 2 ? {} : { power: null }))));
    expect(check(many, d.known({ now: at(12) + 400_000 }))).toBeNull();
  });

  it('쏘지 않고 넘긴 내 차례는 바뀌어도 잃는 것이 없다', () => {
    const mine = play(DUO, log.slice(0, 4), { power: null, runs: [20] }, {});
    const { known } = deviceA(mine);
    const c = check(answer(play(DUO, log.slice(0, 4), { power: null, runs: [8] }, {})), known({ undo: 0 }))!;
    expect([c.same, c.undone, c.news]).toEqual([false, 0, [5]]);
  });

  it('답한 기기는 제가 보냈던 턴을 바꾸거나 되돌리지 못한다', () => {
    const { known } = deviceA(log);
    // b 의 8턴을 다르게
    expect(check(answer(play(DUO, log.slice(0, 7), { power: 44 })), known())).toBeNull();
    // b 의 8턴이 아직 없다고
    expect(check(answer(log.slice(0, 7)), known())).toBeNull();
    // 내 7턴이 닿지 않았다면서, 그 뒤에 보낸 8턴을 빼고
    expect(check(answer(play(DUO, log.slice(0, 6), { power: null })), known())).toBeNull();
  });

  it('새로고침한 기기는 아는 것이 없다: 규칙대로 둔 판인지만 본다', () => {
    const blank: Partial<Known> = { log: null, book: new Book('a', at(8)), undo: 0, now: at(8) };
    const c = check(answer(log, 7), deviceA([]).known(blank))!;
    expect([c.snap.turn, c.records.length, c.news, c.since]).toEqual([7, 2, [1, 2, 3, 4, 5, 6, 7, 8], 0]);
    // 판이 끝난 뒤에 더 두었다
    const whole = play(DUO, [], ...shots(36));
    expect(check(answer(whole, 36), deviceA([]).known(blank))?.records.length).toBe(1);
    const extra: TurnLog = { turn: 37, runs: [], input: null, facing: 1 };
    expect(check(answer([...whole, extra], 36), deviceA([]).known(blank))?.records.length).toBe(1);
    expect(check(answer([...whole, extra], 37), deviceA([]).known(blank))).toBeNull();
  });

  it('내 탱크를 AI 가 두고 있는 판에는 다시 들어가지 않는다', () => {
    const taken = play(DUO, log.slice(0, 6), { ai: 1 }, {});
    for (const l of [log.slice(0, 6), null]) expect(check(answer(taken), deviceA(log.slice(0, 6)).known({ log: l, now: at(6) + 200_000 }))).toBeNull();
    // 상대 탱크는 괜찮다
    expect(check(answer(play(DUO, log.slice(0, 7), { ai: 1 })), deviceA(log.slice(0, 7)).known())).not.toBeNull();
  });

  it('끝까지 본 기기의 답: 마지막 한 발까지 받는다', () => {
    const whole = play(DUO, [], ...shots(36));
    const c = check({ ...answer(whole, 36), end: true }, deviceA(whole.slice(0, 35)).known())!;
    expect([c.snap.turn, c.records.map((r) => r.turn), c.news]).toEqual([36, [36], [36]]);
  });

  it('마지막 기록까지 둔 판의 지문을 함께 준다 (내 화면의 판이 기록대로인지 볼 수 있게)', () => {
    const { known } = deviceA(log.slice(0, 6));
    expect(check(answer(log.slice(0, 6)), known())!.end).toEqual({ turn: 6, hash: hashOf(DUO, log.slice(0, 6)) });
    expect(check(answer(log.slice(0, 6), 6), known())!.end).toEqual({ turn: 6, hash: hashOf(DUO, log.slice(0, 6)) });
    expect(check(answer([], 1), deviceA([]).known())!.end).toBeUndefined();
  });

  it('빠지거나 깨진 답은 없는 답이다 (예외를 던지지 않는다)', () => {
    const { known } = deviceA(log.slice(0, 6));
    const m = answer(log.slice(0, 6));
    const bad: NetMsg[] = [
      { ...m, log: undefined },
      { ...m, log: 'x' },
      { ...m, log: log.slice(1, 6) },
      { ...m, records: 'x' },
      { ...m, log: Array.from({ length: 5000 }, () => log[0]) },
      { ...m, snap: undefined },
      { ...m, snap: { turn: NaN } },
      { ...m, snap: { turn: '7' } },
      { ...m, snap: { turn: 1e9 } },
      { ...m, log: [null, ...log.slice(1, 6)] },
      { ...m, log: [{ ...log[0], runs: ['<img onerror=x>'] }, ...log.slice(1, 6)] },
      { ...m, log: [{ ...log[0], turn: 2 }, ...log.slice(1, 6)] },
    ];
    for (const x of bad) {
      expect(check(x, known())).toBeNull();
      expect(check(x, known({ log: null }))).toBeNull();
    }
  });

  it('셋이서 하는 판: 기준 기기가 남의 턴을 다르게 알고 있으면 그것을 따른다 (내 턴은 아니다)', () => {
    const trio = room(['a', 'b', 'c'], 6);
    const seats = () => {
      const m = newMatch(trio);
      const who: number[] = [];
      for (let i = 0; i < 8; i++) {
        m.startTurn();
        who.push(m.current);
        applyTurn(m, { turn: m.turn, runs: [], input: null, facing: m.cur.facing });
      }
      return who;
    };
    const who = seats();
    const c = who.indexOf(2);
    const a = who.indexOf(0);
    expect([a, c].every((x) => x >= 0)).toBe(true);
    const all = play(trio, [], ...Array.from({ length: 6 }, (): Move => ({ power: null })));
    const swap = (i: number): TurnLog[] => all.map((r, k) => (k === i ? { ...r, runs: [2] } : r));
    const book = new Book('a', T0);
    for (const r of all) {
      const by = ['a', 'b', 'c', 'b'][who[r.turn - 1]];
      if (by === 'a') book.send({ ...r, from: 'a' }, at(r.turn), true);
      else book.use({ ...r, from: by }, at(r.turn));
    }
    const known: Known = { me: 0, from: 'b', log: all, book, undo: 0, now: at(20) };
    const got = checkerOf(trio)(answer(swap(c)), known)!;
    expect([got.same, got.news, got.undone]).toEqual([false, [c + 1], 0]);
    expect(checkerOf(trio)(answer(swap(a)), known)).toBeNull();
  });
});

describe('장부 (Book)', () => {
  const rec = (turn: number, from: string, input: TurnRecord['input'] = null, runs: number[] = []): TurnRecord => ({ turn, runs, input, facing: 1, used: [], usedAt: [], from });
  const shot: TurnRecord['input'] = { angle: 45, facing: 1, power: 50, weapon: 0, itemSlot: null };

  it('턴이 시작됐을 수 있는 가장 이른 때 = 앞의 기록을 모두 안 때', () => {
    const b = new Book('a', T0);
    expect(b.openAt(1)).toBe(T0);
    // 적용한 때가 아니라 들은 때다 (내 화면이 앞 턴을 보여 주는 동안 먼저 왔다)
    const r = rec(1, 'b');
    b.hear(r, T0 + 5000);
    b.use(r, T0 + 9000);
    expect([b.openAt(1), b.openAt(2), b.openAt(3)]).toEqual([T0, T0 + 5000, T0 + 5000]);
    b.send(rec(2, 'a', shot), T0 + 20_000, true);
    expect(b.openAt(3)).toBe(T0 + 20_000);
  });

  it('다음 턴은 앞 턴의 결과를 다 보여 준 뒤에 시작된다: 그 시간은 화면 시계로 잰다', () => {
    let clock = 0;
    const b = new Book('a', T0, () => clock);
    b.begin(1);
    b.send(rec(1, 'a', shot), T0 + 5000, true);
    clock = 5;
    b.finish(1);
    // 내 한 발이 6초 동안 날아가는 사이에 상대의 다음 기록이 왔다
    const early = rec(2, 'b', shot);
    b.hear(early, T0 + 6000);
    clock = 11;
    b.begin(2);
    expect(b.openAt(2)).toBe(T0 + 11_000);
    b.use(early, T0 + 11_000);
    clock = 12;
    b.finish(2);
    clock = 16;
    b.begin(3);
    expect(b.openAt(3)).toBe(T0 + 15_000);
    expect(b.passed(rec(3, 'b'), T0 + 15_000 + SKIP_MS - 1)).toBe(false);
    expect(b.passed(rec(3, 'b'), T0 + 15_000 + SKIP_MS)).toBe(true);
  });

  it('미리 보낸 꾸민 기록은 그 턴의 때를 앞당기지 못한다 (내 차례를 시작하자마자 넘기려고)', () => {
    const b = new Book('a', T0);
    b.hear(rec(2, 'b', shot), T0 + 10);
    b.send(rec(1, 'a', shot), T0 + 1000, true);
    expect(b.openAt(3)).toBe(T0 + 1000);
    const real = rec(2, 'b', shot, [4]);
    b.hear(real, T0 + 40_000);
    b.use(real, T0 + 40_100);
    expect(b.openAt(3)).toBe(T0 + 40_000);
    expect(b.passed(rec(3, 'b'), T0 + 41_000)).toBe(false);
    expect(b.passed(rec(3, 'b'), T0 + 40_000 + SKIP_MS)).toBe(true);
  });

  it('내 차례를 지나갈 수 있는 것은 내가 보낸 바로 그 기록, 아니면 시간이 지나 넘어간 것뿐이다', () => {
    const b = new Book('a', T0);
    const late = T0 + SKIP_MS;
    // 내 이름으로 꾸민 것 · 남이 나 대신 쏜 것 · 너무 이른 것
    expect(b.passed(rec(1, 'a'), late)).toBe(false);
    expect(b.passed(rec(1, 'b', shot), late)).toBe(false);
    expect(b.passed(rec(1, 'b'), late - 1)).toBe(false);
    expect(b.passed(rec(1, 'b'), late)).toBe(true);
    // 걷지 않은 걸음
    expect(b.passed(rec(1, 'b', null, [3]), late)).toBe(false);
    b.walk({ turn: 1, runs: [5], used: [] });
    expect(b.passed(rec(1, 'b', null, [3]), late)).toBe(true);
    const mine = rec(1, 'a', shot, [5]);
    b.send(mine, T0 + 9000, true);
    expect(b.passed(mine, T0 + 9000)).toBe(true);
    expect(b.passed({ ...mine }, T0 + 9000)).toBe(false);
  });

  it('확인한 답을 받으면 그 기기에게서 들은 것이 된다: 나중에 다른 말로 바꾸지 못한다', () => {
    const log = play(DUO, [], ...shots(6));
    const { book, known } = deviceA(log);
    const other = play(DUO, log.slice(0, 4), { power: null }, {});
    const now = at(6) + 60_000;
    const c = check(answer(other), known({ now }))!;
    book.take(c, 'b', now - 3000, now - 500, now);
    expect(book.page(5)).toMatchObject({ by: 'b', at: now - 3000 });
    expect(book.openAt(7)).toBe(now - 3000);
    // 다시 내 한 발로 (유리한 쪽을 골라 가며) 바꾸지 못한다
    expect(check(answer(log), known({ log: other, now: now + 1000, undo: 9 }))).toBeNull();
    // 갈라진 뒤의 것은 지운다: 청한 뒤의 것만 남긴다
    book.use(rec(8, 'b'), now + 1000);
    book.use(rec(9, 'b'), now + 5000);
    book.take({ ...c, snap: { ...c.snap, turn: 7 } }, 'b', now - 3000, now + 4000, now + 6000);
    expect([book.page(8), book.page(9)]).toEqual([undefined, { at: now + 5000, by: 'b', told: false }]);
  });

  it('판을 다시 맞춘 뒤에 적용하는 방송은 청한 뒤에 보낸 것이다 (잠든 사이에 온 것으로 적혀 있어도)', () => {
    const log = play(DUO, [], ...shots(6));
    const { book, known } = deviceA(log);
    const now = at(6) + 60_000;
    const c = check(answer(log), known({ now }))!;
    // 7턴은 내 차례, 8턴은 b 의 차례다
    book.take(c, 'b', now - 3000, now - 500, now);
    const late = rec(8, 'b', shot);
    book.hear(late, at(6));
    book.use(late, now + 1000);
    expect(book.openAt(9)).toBe(now - 500);
  });

  it('판 상태를 받고서야 안 한 발에는 화면에서 보여 준 시간을 더하지 않는다: 답한 기기에서는 그때 이미 날아가고 있었다', () => {
    let clock = 0;
    const log = play(DUO, [], ...shots(6));
    const { book, known } = deviceA(log.slice(0, 5), { clock: () => clock });
    const now = at(6) + 60_000;
    const c = check(answer(log, 6), known({ now }))!;
    expect([c.snap.turn, c.news]).toEqual([6, [6]]);
    book.take(c, 'b', now - 7000, now - 500, now, 'back');
    // 화면은 6턴의 처음부터 다시 보여 준다 (날아가는 데 6초)
    clock = 1;
    book.finish(6);
    clock = 7;
    book.begin(7);
    expect(book.openAt(7)).toBe(now);
    // 그 차례에 3초 동안 멈췄다
    book.thaw(7, 3000, now + 15_000);
    expect(book.openAt(7)).toBe(now + 3000);
    // 그 뒤의 턴은 다시 들은 때에 보여 준 시간을 더한다
    book.send(rec(7, 'a', shot), now + 20_000, true);
    clock = 27;
    book.finish(7);
    clock = 33;
    book.begin(8);
    expect(book.openAt(8)).toBe(now + 26_000);
  });

  it('돌아와 받은 한 발도 그 턴이 시작된 뒤에 쏜 것이다: 시작된 때에 날아간 시간을 더한 때보다 다음 턴이 이르지 않다', () => {
    let clock = 0;
    const log = play(DUO, [], ...shots(6));
    const { book, known } = deviceA(log.slice(0, 5), { clock: () => clock });
    const now = at(6) + 60_000;
    // 6턴은 2초 전에 시작됐는데 벌써 쏘았다고 한다
    book.take(check(answer(log, 6), known({ now }))!, 'b', now - 2000, now - 500, now, 'back');
    book.finish(6);
    clock = 6;
    book.begin(7);
    expect(book.openAt(7)).toBe(now + 4000);
  });

  it('돌아와 받은 답이라도, 답한 기기가 아직 보여 주지 않은 턴에는 안 때에 보여 준 시간을 더한다', () => {
    let clock = 0;
    const log = play(DUO, [], ...shots(6));
    const { book, known } = deviceA(log.slice(0, 5), { clock: () => clock });
    const now = at(6) + 60_000;
    // 답한 기기는 아직 내가 쏜 5턴을 보여 주고 있는데, 6턴을 벌써 쏘았다고 한다
    const c = check(answer(log, 5), known({ now }))!;
    expect([c.snap.turn, c.news]).toEqual([5, [6]]);
    book.take(c, 'b', now - 7000, now - 500, now, 'back');
    for (const [turn, fly] of [[5, 6], [6, 8]]) {
      book.finish(turn);
      clock += fly;
      book.begin(turn + 1);
    }
    expect([6, 7].map((t) => book.openAt(t) - now)).toEqual([-1000, 8000]);
  });

  it('이어 가며 청한 답에서 안 한 발에는 보여 준 시간을 더한다: 방송하지 않고 답에만 실어 내 다음 차례를 줄이지 못한다', () => {
    let clock = 0;
    const log = play(DUO, [], ...shots(6));
    const { book, known } = deviceA(log.slice(0, 5), { clock: () => clock });
    const now = at(6) + 60_000;
    book.take(check(answer(log, 6), known({ now }))!, 'b', now - 7000, now - 500, now);
    book.finish(6);
    clock = 6;
    book.begin(7);
    expect(book.openAt(7)).toBe(now + 6000);
  });

  it('화면은 그대로 두고 몰랐던 턴만 받으면, 이미 시작한 턴의 때는 바뀌지 않는다', () => {
    const log = play(DUO, [], ...shots(6));
    const { book, known } = deviceA(log.slice(0, 5));
    book.begin(6);
    const now = at(6) + 60_000;
    const c = check(answer(log, 3), known({ now }))!;
    expect([c.same, c.news]).toEqual([true, [6]]);
    book.take(c, 'b', now, now - 500, now, 'keep');
    expect([book.openAt(6), book.openAt(7), book.page(6)?.by, book.page(5)?.by]).toEqual([at(5), now, 'b', 'a']);
  });

  it('답에서 안 턴이라도, 갈라졌다가 다시 방송으로 들은 것이면 보여 준 시간을 더한다', () => {
    let clock = 0;
    const log = play(DUO, [], ...shots(6));
    const { book, known } = deviceA(log.slice(0, 5), { clock: () => clock });
    const now = at(6) + 60_000;
    book.take(check(answer(log, 6), known({ now }))!, 'b', now - 7000, now - 500, now, 'back');
    const again = rec(6, 'b', shot);
    book.hear(again, now + 1000);
    book.use(again, now + 1000);
    book.finish(6);
    clock = 6;
    book.begin(7);
    expect(book.openAt(7)).toBe(now + 7000);
  });

  it('멈춰 있던 만큼 늦춘다: 두던 턴이 시작된 때 · 남이 그 턴에 둔 때', () => {
    const b = new Book('a', T0);
    b.use(rec(2, 'b', shot), T0 + 10_000);
    b.begin(3);
    // 20초를 두다가 8초 동안 멈췄다
    b.thaw(3, 8000, T0 + 38_000);
    expect([b.page(2)?.at, b.openAt(3)]).toEqual([T0 + 10_000, T0 + 18_000]);
    expect(b.passed(rec(3, 'b'), T0 + 18_000 + SKIP_MS - 1)).toBe(false);
    expect(b.passed(rec(3, 'b'), T0 + 18_000 + SKIP_MS)).toBe(true);
    b.send(rec(3, 'a', shot), T0 + 40_000, true);
    // 상대의 4턴이 날아가는 사이에 20초 동안 멈췄다
    b.begin(4);
    b.use(rec(4, 'b', shot), T0 + 45_000);
    b.thaw(4, 20_000, T0 + 67_000);
    expect(b.openAt(5)).toBe(T0 + 65_000);
    // 이미 지나간 턴이 시작된 때는 그대로다
    expect(b.openAt(3)).toBe(T0 + 18_000);
    // 멈춘 사이에 온 것이면 지금이다
    b.thaw(4, 20_000, T0 + 70_000);
    expect(b.openAt(5)).toBe(T0 + 70_000);
  });

  it('멈춰 있었어도 내가 보낸 것의 때는 그대로다: 그 뒤에 무언가 들었으면 닿은 것이다', () => {
    const b = new Book('a', T0);
    b.send(rec(1, 'a', shot), T0 + 10_000, true);
    b.thaw(1, 30_000, T0 + 45_000);
    // 다음 턴이 시작됐을 수 있는 때는 늦춰진다 (한 번 더 멈췄으면 한 번 더)
    expect([b.openAt(1), b.openAt(2)]).toEqual([T0, T0 + 40_000]);
    b.thaw(1, 10_000, T0 + 60_000);
    expect(b.openAt(2)).toBe(T0 + 50_000);
    b.cut(T0 + 12_000);
    expect(b.page(1)).toMatchObject({ at: T0 + 10_000, lost: false });
  });

  it('아무도 답하지 않아 혼자 이어 가면, 들었지만 아직 적용하지 않은 기록은 청한 때의 것으로 친다', () => {
    const b = new Book('a', T0);
    b.send(rec(1, 'a', shot), T0 + 5000, true);
    // 잠든 사이에 온 것으로 적힌 기록
    const late = rec(2, 'b', shot);
    b.hear(late, T0 + 6000);
    b.alone(T0 + 60_000);
    b.use(late, T0 + 70_000);
    expect(b.openAt(3)).toBe(T0 + 60_000);
    expect(b.passed(rec(3, 'b'), T0 + 61_000)).toBe(false);
  });
});

it('판 설정은 서버가 다시 돌리는 것과 같다', () => {
  const log = play(DUO, [], ...shots(36));
  const seats = DUO.players as unknown as SeatIn[];
  const r = replayRoom({ seed: DUO.seed!, map: DUO.map, mode: 'normal', wind: 'slow', players: seats }, log);
  expect(r.match.stateHash()).toBe(
    (() => {
      const m = newMatch(DUO);
      for (const x of log) {
        m.startTurn();
        applyTurn(m, x);
      }
      if (!m.over) m.startTurn();
      return m.stateHash();
    })(),
  );
});
