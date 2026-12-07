import { describe, expect, it } from 'vitest';
import {
  BOX_LEVELS, BOX_RULES, LEVELS, LevelError, VerifyError, deadSquares, isCorner, logCap, logOf, parseLevel, replay, restart,
  step, stuckBoxes, toRows, undo, verifyRun, type BoxState, type Dir, type LevelDef,
} from '../src/rules.ts';
import { levelStats, solve } from '../src/bot.ts';

/** 방향 글자를 차례로 (못 가는 걸음이 섞이면 실패) */
function walk(st: BoxState, dirs: string): BoxState {
  for (const ch of dirs) {
    const r = step(st, ch as Dir);
    if (!r.moved) throw new Error(`blocked at ${ch}`);
    st = r.state;
  }
  return st;
}
const rowsOf = (st: BoxState) => toRows(st.board, st.player, st.boxes);

const LINE = ['######', '#@$ .#', '######'];
const TWO = ['#######', '#@$$ .#', '#    .#', '#######'];

describe('판 읽기', () => {
  it('칸 종류 · 상자 · 목적지 · 정령', () => {
    const st = parseLevel(['######', '#+*$ #', '#    #', '######']);
    expect(st.board.w).toBe(6);
    expect(st.board.h).toBe(4);
    expect(st.player).toBe(7);
    expect(st.boxes).toEqual([8, 9]);
    expect(st.board.goals).toEqual([7, 8]);
    expect(() => parseLevel(['#####', '#+*$#', '# . #', '#####'])).toThrow('boxes != goals');
  });
  it('잘못된 판은 거절', () => {
    expect(() => parseLevel(['#####', '#@$.#', '#####'])).not.toThrow();
    expect(() => parseLevel(['#####', '#@$ #', '#####'])).toThrow(LevelError); // 목적지 없음
    expect(() => parseLevel(['#####', '#@@.#', '#####'])).toThrow(LevelError); // 정령 둘
    expect(() => parseLevel(['#####', '# $.#', '#####'])).toThrow(LevelError); // 정령 없음
    expect(() => parseLevel(['#####', '#@$. ', '#####'])).toThrow(LevelError); // 열린 판
    expect(() => parseLevel(['#####', '#@$x#', '#####'])).toThrow(LevelError); // 모르는 글자
    expect(() => parseLevel(['###########', '#@$.      #', '###########'])).toThrow(LevelError); // 가로 11칸
  });
  it('정령에서 닿지 않는 빈칸은 판 바깥', () => {
    const st = parseLevel(['  ####', '###@ #', '#  $.#', '######']);
    expect(st.board.cell[0]).toBe(0);
    expect(st.board.cell[1 * 6 + 1]).toBe(1);
  });
  it('되돌려 쓰기', () => {
    expect(rowsOf(parseLevel(TWO))).toEqual(TWO);
  });
});

describe('걷기와 밀기', () => {
  it('빈 칸으로 걷고, 상자는 하나만 민다', () => {
    let st = parseLevel(TWO);
    // 오른쪽: 상자 두 개가 이어져 있어 못 민다
    const r = step(st, 'r');
    expect(r.moved).toBe(false);
    expect(r.state).toBe(st);
    st = walk(st, 'dr'); // 아래로 비켜 오른쪽
    expect(st.steps).toBe(2);
    expect(st.pushes).toBe(0);
    const u = step(st, 'u'); // 위 상자를 위로 → 벽이라 못 민다
    expect(u.moved).toBe(false);
  });
  it('벽 쪽으로는 안 움직인다 (기록에 안 남음)', () => {
    const st = parseLevel(LINE);
    for (const d of ['u', 'd', 'l'] as Dir[]) {
      const r = step(st, d);
      expect(r.moved).toBe(false);
      expect(r.state.log).toBe('');
    }
  });
  it('당기기는 없다: 상자 반대쪽으로 걸으면 상자는 그대로', () => {
    let st = parseLevel(['#######', '#  @$.#', '#######']);
    st = walk(st, 'l');
    expect(st.boxes).toEqual([11]);
    expect(st.pushes).toBe(0);
  });
  it('밀기 결과: 목적지에 들어감 · 나옴 · 깸', () => {
    let st = parseLevel(['#######', '#@$. .#', '#   $ #', '#######']);
    let r = step(st, 'r');
    expect(r.pushed).toBe(true);
    expect(r.goalIn).toBe(true);
    expect(r.box).toEqual({ from: 9, to: 10 });
    expect(r.solved).toBe(false);
    st = r.state;
    r = step(st, 'r');
    expect(r.goalOut).toBe(true);
    expect(r.goalIn).toBe(false);
    expect(r.state.pushes).toBe(2);
  });
  it('모든 상자가 목적지에 들어가야 깬다', () => {
    let st = parseLevel(['########', '#@$ $ .#', '#    . #', '########']);
    st = walk(st, 'r');
    expect(st.solved).toBe(false);
    st = parseLevel(LINE);
    st = walk(st, 'rr');
    expect(st.solved).toBe(true);
    expect(st.steps).toBe(2);
    expect(st.pushes).toBe(2);
    // 깬 뒤에는 움직이지 않는다
    expect(step(st, 'l').moved).toBe(false);
  });
  it('같은 판 + 같은 기록 → 늘 같은 결과', () => {
    const a = replay(parseLevel(TWO), 'drrurdrr');
    const b = replay(parseLevel(TWO), 'drrurdrr');
    expect(rowsOf(a)).toEqual(rowsOf(b));
    expect([a.steps, a.pushes, a.solved]).toEqual([b.steps, b.pushes, b.solved]);
  });
});

describe('되돌리기 · 처음부터', () => {
  it('한 걸음씩 무제한, 기록에서도 빠진다', () => {
    const st0 = parseLevel(TWO);
    let st = walk(st0, 'drrrl');
    expect(st.log).toBe('drrrl');
    for (let i = 0; i < 5; i++) st = undo(st).state;
    expect(rowsOf(st)).toEqual(rowsOf(st0));
    expect(st.steps).toBe(0);
    expect(undo(st).undone).toBe(false);
  });
  it('밀기를 되돌리면 상자도 제자리', () => {
    const st0 = parseLevel(LINE);
    let st = walk(st0, 'rr');
    expect(st.solved).toBe(true);
    const u = undo(st);
    expect(u.box).toEqual({ from: 10, to: 9 });
    st = undo(u.state).state;
    expect(rowsOf(st)).toEqual(LINE);
    expect([st.steps, st.pushes, st.solved]).toEqual([0, 0, false]);
  });
  it('처음부터 = 처음 모습', () => {
    const st0 = parseLevel(TWO);
    const st = restart(walk(st0, 'drrr'));
    expect(rowsOf(st)).toEqual(TWO);
    expect(st.log).toBe('');
  });
  it('기록은 소문자로 보낸다', () => {
    expect(logOf(walk(parseLevel(LINE), 'rr'))).toBe('rr');
    expect(walk(parseLevel(LINE), 'rr').log).toBe('RR');
  });
});

describe('막힘 알림', () => {
  it('구석에 박힌 상자', () => {
    let st = parseLevel(['######', '#    #', '#.@$ #', '#    #', '######']);
    st = walk(st, 'r');
    expect(stuckBoxes(st)).toEqual([]);
    expect(stuckBoxes(st, 'dead')).toEqual([16]); // 벽에 붙어 위아래로만 — 목적지 없음
    st = walk(parseLevel(['######', '#   $#', '#.@  #', '######']), 'u');
    expect(stuckBoxes(st)).toEqual([10]);
    expect(isCorner(st.board, 10)).toBe(true);
  });
  it('목적지 구석은 막힘이 아니다', () => {
    const st = parseLevel(['#####', '#@$.#', '#####']);
    expect(isCorner(st.board, 8)).toBe(false);
    expect(deadSquares(st.board)[8]).toBe(false);
  });
});

/** 시험용 판 목록 */
const T_LEVELS: LevelDef[] = [
  { n: 1, rows: LINE, minSteps: 2, minPushes: 2, boxes: 1, score: 1 },
  { n: 2, rows: ['#######', '#     #', '#.@$  #', '#     #', '#######'], minSteps: 6, minPushes: 2, boxes: 1, score: 2 },
];
const rep = (stage: number, log: unknown, over: object = {}) => ({ stage, log, rules: BOX_RULES, levels: BOX_LEVELS, ...over });

describe('서버 검증', () => {
  it('맞는 기록은 받고 걸음 · 밀기를 센다', () => {
    expect(verifyRun(1, rep(1, 'rr'), T_LEVELS)).toEqual({ stage: 1, steps: 2, pushes: 2 });
    expect(verifyRun(2, rep(2, 'urrdll'), T_LEVELS)).toEqual({ stage: 2, steps: 6, pushes: 2 });
  });
  const bad = (stage: number, r: ReturnType<typeof rep>, why: string) => {
    expect(() => verifyRun(stage, r, T_LEVELS)).toThrow(VerifyError);
    expect(() => verifyRun(stage, r, T_LEVELS)).toThrow(why);
  };
  it('모양이 이상한 기록', () => {
    bad(1, rep(1, 'rrx'), 'bad log');
    bad(1, rep(1, 'RR'), 'bad log');
    bad(1, rep(1, ''), 'bad log');
    bad(1, rep(1, ['r', 'r']), 'bad log');
    bad(1, rep(1, null), 'bad log');
  });
  it('벽으로 가는 걸음이 섞임', () => bad(2, rep(2, 'uurrddll'), 'bad move'));
  it('밀 수 없는 상자 쪽으로 가는 걸음', () => {
    const lv: LevelDef[] = [{ n: 1, rows: TWO, minSteps: 20, minPushes: 5, boxes: 2, score: 1 }];
    expect(() => verifyRun(1, rep(1, 'r'), lv)).toThrow('bad move');
  });
  it('다 깬 뒤에 또 움직임', () => bad(2, rep(2, 'urrdllr'), 'after solved'));
  it('안 깬 판', () => bad(2, rep(2, 'urrdl'), 'not solved'));
  it('내 지금 판이 아닌 판', () => {
    bad(2, rep(1, 'rr'), 'wrong stage');
    bad(3, rep(3, 'rr'), 'no level');
  });
  it('규칙 판본 · 판 목록 판본', () => {
    bad(1, rep(1, 'rr', { rules: BOX_RULES + 1 }), 'old rules');
    bad(1, rep(1, 'rr', { levels: BOX_LEVELS + 1 }), 'new levels');
    bad(1, rep(1, 'rr', { levels: 'x' }), 'bad levels');
  });
  it('기록 길이 상한 = 최소 걸음 × 배수 (넉넉히)', () => {
    const cap = logCap(T_LEVELS[1]);
    expect(cap).toBeGreaterThanOrEqual(6 * 10);
    // max(최소 걸음 × 40, 최소 걸음 + 3000), 20000 을 넘지 않음
    expect(logCap({ minSteps: 10 })).toBe(3010);
    expect(logCap({ minSteps: 200 })).toBe(8000);
    expect(logCap({ minSteps: 1000 })).toBe(20000);
    // 위아래를 오가며 상한을 넘기면 거절
    const wander = 'ud'.repeat(Math.ceil(cap / 2));
    bad(2, rep(2, wander + 'urrdll'), 'bad log');
    // 상한 안의 헤맨 걸음은 받는다
    expect(verifyRun(2, rep(2, 'ud'.repeat(10) + 'urrdll'), T_LEVELS).steps).toBe(26);
  });
});

describe('판 목록', () => {
  it('번호가 1부터 이어지고 모양 · 상자 수 · 크기가 맞다', () => {
    expect(LEVELS.length).toBeGreaterThan(0);
    LEVELS.forEach((lv, i) => {
      expect(lv.n).toBe(i + 1);
      const st = parseLevel(lv.rows);
      expect(st.boxes.length).toBe(lv.boxes);
      expect(st.solved).toBe(false);
      expect(lv.minSteps).toBeGreaterThanOrEqual(lv.minPushes);
      expect(lv.rows.length).toBeLessThanOrEqual(12);
      expect(Math.max(...lv.rows.map(r => r.length))).toBeLessThanOrEqual(10);
    });
  });
  it('이미 내보낸 판은 한 글자도 바뀌지 않는다 (지문)', () => {
    // 판을 덧붙일 때 앞 판이 바뀌면 진행 중인 사람의 판이 바뀐다. 판을 덧붙여 내보낼 때마다 [개수, 지문] 한 줄을 더한다 (옛 줄은 그대로).
    const SHIPPED: [number, string][] = [
      [200, '23918:9babd125'], // 1~20장 (145_box.sql)
      [300, '37289:e9467fe'], // 21~30장 (12-07, BOX_LEVELS 2)
    ];
    for (const [count, fp] of SHIPPED) {
      const s = JSON.stringify(LEVELS.slice(0, count).map(l => [l.n, l.rows, l.minSteps, l.minPushes, l.boxes, l.score]));
      let h = 0x811c9dc5;
      for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193) >>> 0;
      expect([count, LEVELS.length >= count, `${s.length}:${h.toString(16)}`]).toEqual([count, true, fp]);
    }
  });
  it('같은 판이 두 번 나오지 않는다', () => {
    expect(new Set(LEVELS.map(l => l.rows.join('/'))).size).toBe(LEVELS.length);
  });
  // 모든 판을 다시 푸는 검사는 npm run solve (판이 많고 뒤쪽 판은 오래 걸린다). 여기서는 앞쪽 판 + 장마다 한 판
  it('풀이기로 다시 풀면 기록된 최소 걸음 · 최소 밀기와 같고, 그 해답은 서버 검증을 통과한다 (표본)', () => {
    for (const lv of LEVELS.filter(l => l.n <= 12 || l.n % 10 === 3)) {
      const s = levelStats(parseLevel(lv.rows));
      expect(s, `${lv.n}판`).not.toBeNull();
      expect([lv.n, s!.minPushes, s!.minSteps]).toEqual([lv.n, lv.minPushes, lv.minSteps]);
      expect(verifyRun(lv.n, rep(lv.n, s!.path)).steps).toBe(lv.minSteps);
    }
  });
});

describe('풀이기', () => {
  it('최소 밀기와 최소 걸음은 다른 해답일 수 있다', () => {
    // 상자를 돌아가며 밀면 걸음은 적고 밀기는 많다
    const st = parseLevel(T_LEVELS[1].rows);
    expect(solve(st, 'push')!.pushes).toBe(2);
    expect(solve(st, 'step')!.steps).toBe(6);
  });
  it('막힌 판은 null', () => {
    const st = walk(parseLevel(['######', '#    #', '#.@$ #', '#    #', '######']), 'r');
    expect(solve(st)).toBeNull();
  });
  it('여러 상자 판도 푼다', () => {
    const st = parseLevel(['#######', '#     #', '#@$$ .#', '#    .#', '#######']);
    const s = solve(st)!;
    expect(replay(st, s.path).solved).toBe(true);
  });
});

describe('풀이기 맞춤 검사 (모든 걸음을 다 보는 너비 우선 탐색과 비교)', () => {
  /** 정령 자리 + 상자 자리 전체를 상태로 보는 단순한 탐색: 최소 걸음 · 최소 밀기(밀기 수만 비용인 0-1 탐색) */
  function brute(st0: BoxState) {
    const key = (s: BoxState) => `${s.player}|${s.boxes.join(',')}`;
    const seen = new Map([[key(st0), 0]]);
    let layer = [st0], steps = -1;
    for (let d = 0; layer.length && steps < 0; d++) {
      const next: BoxState[] = [];
      for (const s of layer) {
        if (s.solved) { steps = d; break; }
        for (const dir of ['u', 'd', 'l', 'r'] as Dir[]) {
          const r = step(s, dir);
          if (r.moved && !seen.has(key(r.state))) { seen.set(key(r.state), d + 1); next.push(r.state); }
        }
      }
      layer = next;
    }
    // 최소 밀기: 걷기 0 · 밀기 1 비용의 0-1 BFS
    const dist = new Map([[key(st0), 0]]);
    const dq: BoxState[] = [st0];
    let pushes = -1;
    while (dq.length) {
      const s = dq.shift()!;
      const g = dist.get(key(s))!;
      if (s.solved) { pushes = g; break; }
      for (const dir of ['u', 'd', 'l', 'r'] as Dir[]) {
        const r = step(s, dir);
        if (!r.moved) continue;
        const ng = g + (r.pushed ? 1 : 0), k = key(r.state);
        if (dist.has(k) && dist.get(k)! <= ng) continue;
        dist.set(k, ng);
        if (r.pushed) dq.push(r.state); else dq.unshift(r.state);
      }
    }
    return { steps, pushes };
  }
  it('앞 20판의 최소 걸음 · 최소 밀기가 단순 탐색과 같다', () => {
    for (const lv of LEVELS.slice(0, 20)) {
      expect([lv.n, ...Object.values(brute(parseLevel(lv.rows)))]).toEqual([lv.n, lv.minSteps, lv.minPushes]);
    }
  });
});
