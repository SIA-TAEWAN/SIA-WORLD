import { describe, expect, it } from 'vitest';
import {
  ALLY, EMPTY, FOE, HIVE_LEVELS, HIVE_RULES, LEVELS, LevelError, OFF, ROCK, TOTEM, VerifyError, WISP,
  checkLevel, foeMove, hexDist, isDanger, isFoe, legalMoves, logOf, makeGeo, parseLevel, parseMoves, replay, step, verifyRun,
  type HiveState, type LevelDef, type Move,
} from '../src/rules.ts';
import { levelStats, solve, solveAny } from '../src/bot.ts';

// 판 글자: ' ' 판 밖 · '.' 빈 칸 · 'A' 내 편 · 'y' 요괴 · 's' 돌장승 · 'w' 도깨비불 · '#' 바위. 홀수 줄은 반 칸 오른쪽.
// 방향 0 a 오른쪽 · 1 b 오른쪽 아래 · 2 c 왼쪽 아래 · 3 d 왼쪽 · 4 e 왼쪽 위 · 5 f 오른쪽 위
const lv = (rows: string[], maxTurns = 20) => parseLevel(rows, maxTurns);
const mv = (from: number, dir: number): Move => ({ from, dir });
const rep = (stage: number, log: string, levels: readonly LevelDef[] = LEVELS) => verifyRun(stage, { stage, log, rules: HIVE_RULES, levels: HIVE_LEVELS }, levels);

describe('판 읽기', () => {
  it('칸 종류 · 크기', () => {
    const st = lv(['A.y#', ' sw.']);
    expect(st.geo.w).toBe(4);
    expect(st.geo.h).toBe(2);
    expect(st.cells).toEqual([ALLY, EMPTY, FOE, ROCK, OFF, TOTEM, WISP, EMPTY]);
    expect(st.status).toBe('play');
    expect(st.turn).toBe(0);
  });
  it('잘못된 판은 거절', () => {
    expect(() => lv(['A.x'])).toThrow(LevelError);
    expect(() => lv(['A.......'])).toThrow(LevelError); // 가로 8칸
    expect(() => lv(Array.from({ length: 12 }, () => 'A.y'))).toThrow(LevelError); // 세로 12줄
    expect(() => lv([])).toThrow(LevelError);
  });
  it('판 검사: 내 편 · 요괴 · 움직일 수', () => {
    expect(checkLevel(lv(['A.y']))).toBeNull();
    expect(checkLevel(lv(['..y']))).toBe('no ally');
    expect(checkLevel(lv(['A..']))).toBe('no foe');
    expect(checkLevel(lv(['A#', '#y']))).toBe('stuck');
  });
});

describe('벌집 이웃', () => {
  it('이웃은 서로 맞은편 방향이고 거리 1', () => {
    const rows = Array.from({ length: 11 }, () => '.......');
    const g = makeGeo(7, 11, lv(rows).cells);
    let pairs = 0;
    for (let i = 0; i < 77; i++) {
      for (let d = 0; d < 6; d++) {
        const j = g.nb[i * 6 + d];
        if (j < 0) continue;
        pairs++;
        expect(g.nb[j * 6 + ((d + 3) % 6)]).toBe(i);
        expect(hexDist(g, i, j)).toBe(1);
      }
    }
    // 가운데 칸은 이웃 6개
    expect([0, 1, 2, 3, 4, 5].filter(d => g.nb[(5 * 7 + 3) * 6 + d] >= 0).length).toBe(6);
    expect(pairs).toBeGreaterThan(300);
  });
  it('홀수 줄은 반 칸 오른쪽: 0줄 0칸의 오른쪽 아래는 1줄 0칸, 1줄 0칸의 오른쪽 아래는 2줄 1칸', () => {
    const g = lv(['...', '...', '...']).geo;
    expect(g.nb[0 * 6 + 1]).toBe(3);
    expect(g.nb[0 * 6 + 2]).toBe(-1);
    expect(g.nb[3 * 6 + 1]).toBe(7);
    expect(g.nb[3 * 6 + 2]).toBe(6);
    expect(g.nb[3 * 6 + 5]).toBe(1);
  });
  it('판 밖 칸은 이웃이 아니다', () => {
    const g = lv(['. .']).geo;
    expect(g.nb[0 * 6 + 0]).toBe(-1);
  });
});

describe('한 턴', () => {
  it('옮긴 친구 둘레의 요괴가 모두 내 편 → 요괴가 없으면 깸', () => {
    // 0 → 1: 1 의 둘레 = 2(요괴) · 4(요괴) · 3 · 0
    const st = lv(['A.y', '.y.']);
    const r = step(st, mv(0, 0))!;
    expect(r.events).toEqual({ from: 0, to: 1, took: [2, 4], foe: null });
    expect(r.state.status).toBe('won');
    expect(r.state.turn).toBe(1);
    expect(r.state.cells[2]).toBe(ALLY);
  });
  it('빈 칸으로만, 한 칸만, 내 편만 움직인다', () => {
    const st = lv(['A#y', '.y.']);
    expect(step(st, mv(0, 0))).toBeNull(); // 바위
    expect(step(st, mv(2, 3))).toBeNull(); // 요괴는 못 움직임
    expect(step(st, mv(0, 4))).toBeNull(); // 판 밖
    expect(step(st, mv(0, 9))).toBeNull(); // 없는 방향
    expect(step(st, mv(99, 0))).toBeNull();
    expect(legalMoves(st)).toEqual([mv(0, 1)]);
  });
  it('돌장승은 움직이지 않지만 옆으로 가면 내 편', () => {
    const r = step(lv(['A.s']), mv(0, 0))!;
    expect(r.events.took).toEqual([2]);
    expect(r.state.status).toBe('won');
    expect(foeMove(lv(['A..s']).geo, lv(['A..s']).cells)).toBeNull();
  });
  it('요괴 차례: 둘레 내 편을 뺏는다 → 내 편이 없으면 실패 (wiped)', () => {
    // 0 → 1, 요괴(5) 가 2 나 4 로 와서 1 을 뺏는다
    const st = lv(['A..', '..y']);
    expect(isDanger(st, mv(0, 0))).toBe(true);
    const r = step(st, mv(0, 0))!;
    expect(r.events.foe).not.toBeNull();
    expect(r.events.foe!.took).toEqual([1]);
    expect(r.state.cells[1]).toBe(FOE);
    expect(r.state.status).toBe('lost');
    expect(r.state.reason).toBe('wiped');
  });
  it('최대 턴이 되면 실패 (time)', () => {
    const r = step(lv(['A....', '....y'], 1), mv(0, 0))!;
    expect(r.state.status).toBe('lost');
    expect(r.state.reason).toBe('time');
  });
  it('보통 요괴는 바로 잡힐 칸으로 다가오지 않고, 도깨비불은 늘 다가온다', () => {
    const y = step(lv(['A...y']), mv(0, 0))!;
    expect(y.events.foe).toBeNull();
    const w = step(lv(['A...w']), mv(0, 0))!;
    expect(w.events.foe).toEqual({ from: 4, to: 3, took: [] });
    expect(w.state.cells[3]).toBe(WISP);
  });
  it('요괴는 가장 많이 뺏는 수를 고른다 (여러 판에서 모든 요괴 수와 비교)', () => {
    let seed = 7;
    const rnd = () => ((seed = (seed * 1103515245 + 12345) >>> 0) / 2 ** 32);
    for (let k = 0; k < 300; k++) {
      const rows: string[] = [];
      for (let r = 0; r < 5; r++) {
        let s = '';
        for (let c = 0; c < 5; c++) { const v = rnd(); s += v < 0.3 ? 'A' : v < 0.55 ? 'y' : v < 0.6 ? 'w' : v < 0.65 ? '#' : '.'; }
        rows.push(s);
      }
      const st = lv(rows);
      const fm = foeMove(st.geo, st.cells);
      let best = 0;
      st.cells.forEach((c, f) => {
        if (c !== FOE && c !== WISP) return;
        for (let d = 0; d < 6; d++) {
          const t = st.geo.nb[f * 6 + d];
          if (t < 0 || st.cells[t] !== EMPTY) continue;
          let n = 0;
          for (let e = 0; e < 6; e++) { const j = st.geo.nb[t * 6 + e]; if (j >= 0 && st.cells[j] === ALLY) n++; }
          best = Math.max(best, n);
        }
      });
      if (best > 0) expect(fm?.took.length, rows.join('/')).toBe(best);
      else if (fm) expect(fm.took).toEqual([]);
    }
  });
  it('같은 판 + 같은 수 → 늘 같은 결과', () => {
    const st = lv(['A.y..', '.y..y', '..A..', 'y....'], 30);
    const a = step(st, mv(0, 0))!, b = step(st, mv(0, 0))!;
    expect(a).toEqual(b);
    expect(st.cells[0]).toBe(ALLY); // 원래 상태는 그대로
  });
  it('끝난 판에는 더 못 둔다', () => {
    const won = step(lv(['A.y', '.y.']), mv(0, 0))!.state;
    expect(legalMoves(won).length).toBeGreaterThan(0);
    expect(step(won, legalMoves(won)[0])).toBeNull();
  });
});

describe('기록', () => {
  it('칸 번호 + 방향 글자, 쉼표로 잇는다', () => {
    const ms = [mv(12, 0), mv(5, 2), mv(76, 5)];
    expect(logOf(ms)).toBe('12a,5c,76f');
    expect(parseMoves('12a,5c,76f')).toEqual(ms);
    expect(parseMoves('')).toEqual([]);
    for (const bad of ['12g', 'a12', '123a', '12a,', ',12a', '12 a', '12A']) expect(parseMoves(bad), bad).toBeNull();
  });
});

describe('서버 검증', () => {
  const T: LevelDef[] = [
    { n: 1, rows: ['A.y', '.y.'], maxTurns: 6, minTurns: 1, score: 1 },
    { n: 2, rows: ['A..', '..y'], maxTurns: 6, minTurns: 1, score: 1 },
  ];
  const bad = (stage: number, log: string, why: string) => expect(() => rep(stage, log, T)).toThrow(new VerifyError(why));
  it('맞는 기록은 받고 판 통계를 센다', () => {
    expect(rep(1, '0a', T)).toEqual({ stage: 1, turns: 1, alliesStart: 1, alliesEnd: 3, taken: 2, maxTake: 2, bigTakes: 0, lost: 0 });
  });
  it('모양이 이상한 기록', () => {
    bad(1, '', 'bad log');
    bad(1, 'zz', 'bad log');
    bad(1, Array.from({ length: 7 }, () => '0a').join(','), 'bad log'); // 최대 턴 넘음
  });
  it('못 두는 수 · 깬 뒤 · 진 뒤 · 안 깬 판', () => {
    bad(1, '0d', 'bad move');
    bad(1, '0a,1a', 'after solved');
    bad(2, '0a,1a', 'after lost');
    bad(2, '0b', 'not solved');
  });
  it('내 지금 판 · 규칙 판본 · 판 목록 판본', () => {
    expect(() => verifyRun(2, { stage: 1, log: '0a', rules: HIVE_RULES, levels: HIVE_LEVELS }, T)).toThrow('wrong stage');
    expect(() => verifyRun(1, { stage: 1, log: '0a', rules: HIVE_RULES + 1, levels: HIVE_LEVELS }, T)).toThrow('old rules');
    expect(() => verifyRun(1, { stage: 1, log: '0a', rules: HIVE_RULES, levels: HIVE_LEVELS + 1 }, T)).toThrow('new levels');
    expect(() => verifyRun(1, { stage: 1, log: '0a', rules: HIVE_RULES, levels: 0 }, T)).toThrow('bad levels');
    expect(() => verifyRun(3, { stage: 3, log: '0a', rules: HIVE_RULES, levels: HIVE_LEVELS }, T)).toThrow('no level');
  });
  it('결과 화면과 같은 셈 (replay)', () => {
    const r = replay(T[1], [mv(0, 0)]);
    expect(r.won).toBe(false);
    expect(r.lost).toBe(1);
    expect(r.alliesEnd).toBe(0);
  });
});

describe('판 목록', () => {
  it('번호가 1부터 이어지고, 크기 · 판 검사 · 최대 턴이 맞다', () => {
    expect(LEVELS.length).toBe(120);
    LEVELS.forEach((l, i) => {
      expect(l.n).toBe(i + 1);
      const st = parseLevel(l.rows, l.maxTurns);
      expect(checkLevel(st), `${l.n}판`).toBeNull();
      expect(l.maxTurns).toBe(l.minTurns * 2 + 4);
      expect(l.rows.length).toBeLessThanOrEqual(11);
      expect(Math.max(...l.rows.map(r => r.length))).toBeLessThanOrEqual(7);
    });
  });
  it('칸 종류는 장마다 차례로: 바위 3장 · 돌장승 4장 · 도깨비불 7장부터', () => {
    const first = (ch: string) => Math.floor(LEVELS.findIndex(l => l.rows.some(r => r.includes(ch))) / 10) + 1;
    expect(first('#')).toBeGreaterThanOrEqual(3);
    expect(first('s')).toBeGreaterThanOrEqual(4);
    expect(first('w')).toBeGreaterThanOrEqual(7);
  });
  it('처음 두 판은 안내 판: 1판은 한 수, 2판은 두 수 이상', () => {
    expect(LEVELS[0].minTurns).toBe(1);
    expect(LEVELS[1].minTurns).toBeGreaterThanOrEqual(2);
  });
  it('이미 내보낸 판은 한 글자도 바뀌지 않는다 (지문)', () => {
    // 판을 덧붙일 때 앞 판이 바뀌면 진행 중인 사람의 판이 바뀐다. 판을 덧붙여 내보낼 때마다 [개수, 지문] 한 줄을 더한다 (옛 줄은 그대로).
    const SHIPPED: [number, string][] = [
      [120, FINGERPRINT_120], // 1~12장 (첫 공개)
    ];
    for (const [count, fp] of SHIPPED) {
      expect([count, LEVELS.length >= count, fingerprint(count)]).toEqual([count, true, fp]);
    }
  });
  it('같은 판이 두 번 나오지 않는다', () => {
    expect(new Set(LEVELS.map(l => l.rows.join('/'))).size).toBe(LEVELS.length);
  });
  // 모든 판을 다시 푸는 검사는 npm run solve. 여기서는 앞쪽 판 + 장마다 한 판
  it('풀이기로 다시 풀면 기록된 최소 턴과 같고, 그 해답은 서버 검증을 통과한다 (표본)', { timeout: 60_000 }, () => {
    for (const l of LEVELS.filter(l => l.n <= 10 || l.n % 10 === 3)) {
      const s = solveAny(parseLevel(l.rows, l.maxTurns));
      expect(s, `${l.n}판`).not.toBeNull();
      expect([l.n, s!.turns]).toEqual([l.n, l.minTurns]);
      expect(rep(l.n, s!.path).turns).toBe(l.minTurns);
    }
  });
});

describe('풀이기', () => {
  it('가장 적은 턴', () => {
    const s = solve(lv(['A.y', '.y.']))!;
    expect(s.turns).toBe(1);
    expect(s.path).toBe('0a');
  });
  it('못 푸는 판은 null', () => {
    expect(solve(lv(['A..', '..y'], 1))).toBeNull();
  });
  it('판 분석: 첫 수 개수 · 최소 턴 · 아무렇게나 둬도 이기는 비율', () => {
    const s = levelStats(lv(['A.y', '.y.']), 20_000, 4)!;
    expect(s).toMatchObject({ minTurns: 1, exact: true, firstMoves: 2, path: '0a' });
    expect(s.randomWins).toBeGreaterThan(0);
    // 혼자인 친구는 안전하게 버티는 요괴를 못 잡는다
    expect(levelStats(lv(['A....', '.....', '..y..']), 20_000, 4)).toBeNull();
  });
});

/** 판 목록 앞 count 개의 지문 (글자 수 : FNV-1a) */
function fingerprint(count: number) {
  const s = JSON.stringify(LEVELS.slice(0, count).map(l => [l.n, l.rows, l.maxTurns, l.minTurns, l.score]));
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193) >>> 0;
  return `${s.length}:${h.toString(16)}`;
}
const FINGERPRINT_120 = '8634:7170bbae';
// 사용하지 않는 이름 경고 막기
void isFoe; void ([] as HiveState[]);
