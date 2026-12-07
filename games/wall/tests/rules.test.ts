import { describe, expect, it } from 'vitest';
import {
  CELLS, EDGES, MAX_TIMEOUTS, RuleError, breakable, cellsOfEdge, cleanMove, newGame, placeTurn, play, plainMoves, reach,
  regions, replay, resign, sidesOf, territory, type Move, type Seat, type State,
} from '../../../supabase/functions/_shared/wall/rules.ts';
import { THINK_MAX, THINK_MIN, aiRng, decide, decideMove, type Level } from '../../../supabase/functions/_shared/wall/ai.ts';

const opts = { breaker: false, first: 'host' as const };

function placeAll(s: State, cells: number[]): State {
  for (const c of cells) s = play(s, s.turn, { k: 'place', c });
  return s;
}

describe('판 모양', () => {
  it('변 84개, 칸마다 네 변 · 변마다 두 칸이 서로 맞다', () => {
    expect(EDGES).toBe(84);
    for (let e = 0; e < EDGES; e++) {
      const [a, b] = cellsOfEdge(e);
      expect(sidesOf(a)).toContain(e);
      expect(sidesOf(b)).toContain(e);
    }
    expect(sidesOf(0).filter((e) => e < 0).length).toBe(2);
    expect(sidesOf(24).filter((e) => e < 0).length).toBe(0);
  });
});

describe('배치', () => {
  it('1번 → 2번 → 2번 → 1번 순서', () => {
    expect([0, 1, 2, 3].map((n) => placeTurn(0, n))).toEqual([0, 1, 1, 0]);
    expect([0, 1, 2, 3].map((n) => placeTurn(1, n))).toEqual([1, 0, 0, 1]);
    let s = newGame({ breaker: false, first: 'guest' }, 1);
    expect(s.turn).toBe(1);
    s = placeAll(s, [10, 20, 30, 40]);
    expect(s.pieces).toEqual([[20, 30], [10, 40]]);
    expect(s.phase).toBe('play');
    expect(s.turn).toBe(1);
  });
  it('같은 칸에는 못 놓는다', () => {
    const s = play(newGame(opts, 1), 0, { k: 'place', c: 5 });
    expect(() => play(s, 1, { k: 'place', c: 5 })).toThrow(RuleError);
  });
  it('선 무작위는 씨앗으로 정해지고 둘 다 나온다', () => {
    const seen = new Set<number>();
    for (let seed = 1; seed < 40; seed++) seen.add(newGame({ breaker: false, first: 'random' }, seed).first);
    expect(seen.size).toBe(2);
    expect(newGame({ breaker: false, first: 'random' }, 7).first).toBe(newGame({ breaker: false, first: 'random' }, 7).first);
  });
});

describe('한 차례', () => {
  const base = () => placeAll(newGame(opts, 3), [24, 0, 6, 48]);
  it('한 칸이나 두 칸 (제자리는 안 됨), 벽은 도착 칸 옆에 하나 꼭', () => {
    const s = base();
    const r = reach(s, 0, 0);
    expect(r).not.toContain(24);
    expect(r).toContain(26);
    expect(r).not.toContain(27);
    expect(r.length).toBe(12);
    expect(() => play(s, 0, { k: 'move', p: 0, to: 24, w: sidesOf(24)[0] })).toThrow('cannot reach');
    const to = 26;
    const w = sidesOf(to)[0];
    const s2 = play(s, 0, { k: 'move', p: 0, to, w });
    expect(s2.pieces[0][0]).toBe(26);
    expect(s2.walls[w]).toBe(1);
    expect(s2.turn).toBe(1);
    expect(() => play(s, 0, { k: 'move', p: 0, to: 26, w: sidesOf(24)[0] })).toThrow(RuleError);
    expect(() => play(s, 1, { k: 'move', p: 0, to: 0, w: sidesOf(0)[0] })).toThrow('not your turn');
  });
  it('벽과 말은 넘지 못한다', () => {
    let s = base();
    s = play(s, 0, { k: 'move', p: 0, to: 25, w: sidesOf(25)[0] }); // 25 로 옮기고 25 오른쪽 벽
    expect(reach(s, 0, 0)).not.toContain(26);
  });
  it('벽 부수기: 옵션이 켜져야 하고 한 번만', () => {
    let s = placeAll(newGame({ breaker: true, first: 'host' }, 3), [24, 0, 6, 48]);
    const w = sidesOf(25)[1]; // 24 와 25 사이
    s = play(s, 0, { k: 'move', p: 0, to: 25, w });
    s = play(s, 1, { k: 'move', p: 0, to: 1, w: sidesOf(1)[2] });
    expect(breakable(s, 0)).toEqual([w]);
    s = play(s, 0, { k: 'move', p: 0, to: 24, w: sidesOf(24)[2], b: w });
    expect(s.walls[w]).toBe(0);
    expect(s.breakUsed[0]).toBe(true);
    s = play(s, 1, { k: 'move', p: 0, to: 2, w: sidesOf(2)[2] });
    expect(breakable(s, 0)).toEqual([]);
    const noOpt = placeAll(newGame(opts, 3), [24, 0, 6, 48]);
    expect(breakable(noOpt, 0)).toEqual([]);
  });
  it('시간 초과: 말 하나를 1~2칸 아무 데로 옮기고 그 옆에 벽 하나 · 이어서 3번이면 패배', () => {
    let s = base();
    const before = [...s.pieces[0]];
    s = play(s, 0, { k: 'timeout' });
    const moved = s.pieces[0].findIndex((c, i) => c !== before[i]);
    expect(moved).toBeGreaterThanOrEqual(0);
    expect(s.pieces[0].filter((c, i) => c !== before[i]).length).toBe(1);
    expect(s.walls.filter((w) => w === 1).length).toBe(1);
    const e = s.walls.findIndex((w) => w === 1);
    expect(sidesOf(s.pieces[0][moved])).toContain(e);
    for (let i = 1; i < MAX_TIMEOUTS; i++) {
      s = play(s, 1, plainMoves(s, 1)[0]);
      s = play(s, 0, { k: 'timeout' });
    }
    expect(s.phase).toBe('end');
    expect(s.result).toMatchObject({ winner: 1, reason: 'timeout' });
  });
  it('나가면 상대 승', () => {
    expect(resign(base(), 1).result).toMatchObject({ winner: 0, reason: 'leave' });
  });
  it('기기에서 온 수 모양 확인', () => {
    expect(cleanMove({ k: 'move', p: 1, to: 3, w: 2 })).toEqual({ k: 'move', p: 1, to: 3, w: 2 });
    expect(cleanMove({ k: 'move', p: 2, to: 3, w: 2 })).toBeNull();
    expect(cleanMove({ k: 'place', c: 49 })).toBeNull();
    expect(cleanMove({ k: 'timeout', x: 1 })).toEqual({ k: 'timeout' });
  });
});

describe('영역과 끝', () => {
  it('벽 없는 판은 한 구역', () => {
    expect(regions(new Array(EDGES).fill(0)).sizes).toEqual([CELLS]);
  });
  it('두 사람 말이 다른 구역으로 나뉘면 끝, 칸 수로 승패 · 같으면 무승부', () => {
    const walls = new Array(EDGES).fill(0);
    // 3열과 4열 사이 세로 벽 (x=3 | x=4) 으로 가르면 왼쪽 28칸 · 오른쪽 21칸
    for (let y = 0; y < 7; y++) walls[y * 6 + 3] = 1;
    const t = territory({ walls, pieces: [[0, 1], [6, 5]] });
    expect(t.done).toBe(true);
    expect(t.score).toEqual([28, 21]);
    const mixed = territory({ walls, pieces: [[0, 6], [5, 1]] });
    expect(mixed.done).toBe(false);
  });
});

describe('AI', () => {
  function game(levels: [Level, Level], seed: number, breaker = false): State {
    let s = newGame({ breaker, first: 'random' }, seed);
    for (let i = 0; i < 200 && s.phase !== 'end'; i++) {
      const m = decide(s, s.turn, levels[s.turn], aiRng(s)) as Move;
      expect(m).not.toBeNull();
      s = play(s, s.turn, m);
    }
    return s;
  }
  it('끝까지 두고, 다시 돌려도 같은 결과', () => {
    const s = game(['normal', 'easy'], 11, true);
    expect(s.phase).toBe('end');
    expect(replay(s.opts, s.seed, s.log).result).toEqual(s.result);
  });
  it('어려움 > 보통 > 쉬움 (여러 판 승수)', () => {
    const wins = (a: Level, b: Level) => {
      let w = 0;
      for (let seed = 1; seed <= 16; seed++) {
        const s = game([a, b], seed);
        if (s.result?.winner === 0) w++;
      }
      return w;
    };
    expect(wins('normal', 'easy')).toBeGreaterThanOrEqual(12);
    expect(wins('hard', 'normal')).toBeGreaterThanOrEqual(9);
  }, 120_000);
  /** AI 끼리 한 판, 서버처럼 생각 시간 · 실수 표시를 기록에 남긴다. 지나간 판(상태)들도 돌려준다 */
  function marked(levels: [Level, Level], seed: number, breaker = false): State[] {
    let s = newGame({ breaker, first: 'random' }, seed);
    const out: State[] = [];
    for (let i = 0; i < 200 && s.phase !== 'end'; i++) {
      out.push(s);
      const d = decideMove(s, s.turn, levels[s.turn], aiRng(s))!;
      const n = play(s, s.turn, d.move);
      n.log[n.log.length - 1] = { ...n.log[n.log.length - 1], t: d.think, ...(d.slip ? { x: d.slip } : {}) };
      s = n;
    }
    out.push(s);
    return out;
  }
  const endsAs = (s: State, seat: Seat, m: Move) => {
    const a = play(s, seat, m);
    return a.phase !== 'end' ? 0 : a.result!.winner === seat ? 1 : a.result!.winner === null ? 0 : -1;
  };
  it('사람처럼: 같은 판이면 같은 수 · 생각 시간은 0.5~2초', () => {
    for (const lv of ['easy', 'normal', 'hard'] as Level[]) {
      for (const s of marked([lv, lv], 3, true).slice(0, -1)) {
        const a = decideMove(s, s.turn, lv, aiRng(s))!;
        expect(decideMove(s, s.turn, lv, aiRng(s))).toEqual(a);
        expect(a.think).toBeGreaterThanOrEqual(THINK_MIN);
        expect(a.think).toBeLessThanOrEqual(THINK_MAX);
        expect(Number.isInteger(a.think)).toBe(true);
      }
    }
  }, 60_000);
  it('끝: 보통 · 어려움은 이기며 닫는 수를 꼭 두고, 지면서 닫는 수는 피한다', () => {
    let wins = 0, risks = 0;
    for (let seed = 1; seed <= 8; seed++) {
      for (const s of marked(['easy', 'easy'], seed).slice(0, -1)) {
        if (s.phase !== 'play') continue;
        const seat = s.turn;
        const all = plainMoves(s, seat);
        const kinds = all.map((m) => endsAs(s, seat, m));
        for (const lv of ['normal', 'hard'] as Level[]) {
          const m = decide(s, seat, lv, aiRng(s))!;
          if (kinds.includes(1)) {
            wins++;
            expect(endsAs(s, seat, m)).toBe(1);
          } else if (kinds.includes(-1) && kinds.some((k) => k !== -1)) {
            risks++;
            expect(endsAs(s, seat, m)).not.toBe(-1);
          }
        }
      }
    }
    expect(wins).toBeGreaterThan(0);
    expect(risks).toBeGreaterThan(0);
  }, 60_000);
  it('같은 판에서 실수가 쌓이면 덜 섞는다 (실수 표시 x)', () => {
    let fresh = 0, learned = 0;
    for (let seed = 1; seed <= 6; seed++) {
      for (const s of marked(['easy', 'easy'], seed).slice(0, -1)) {
        if (s.phase !== 'play') continue;
        if (decideMove(s, s.turn, 'easy', aiRng(s))!.slip) fresh++;
        // 같은 판인데 이 AI 가 앞에서 실수를 20번 했다고 표시된 기록
        const t = { ...s, log: [...s.log, ...Array.from({ length: 20 }, () => ({ s: s.turn, m: { k: 'timeout' as const }, x: 'n' as const }))] };
        if (decideMove(t, s.turn, 'easy', aiRng(s))!.slip) learned++;
      }
    }
    expect(fresh).toBeGreaterThan(10);
    expect(learned).toBeLessThan(fresh);
  }, 60_000);
  it('어려움 한 수는 빠르다 (서버 한 번 부를 때)', () => {
    let s = placeAll(newGame({ breaker: true, first: 'host' }, 5), [24, 10, 38, 16]);
    const t = performance.now();
    for (let i = 0; i < 6; i++) s = play(s, s.turn, decide(s, s.turn, 'hard', aiRng(s))!);
    expect((performance.now() - t) / 6).toBeLessThan(400);
  });
});
