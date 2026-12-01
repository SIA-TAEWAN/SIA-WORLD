import { describe, expect, it } from 'vitest';
import {
  BIG_FRIENDS, HEARTS, LevelError, MAX_H, MAX_W, SMALL_FRIENDS, TRAFFIC_LEVELS, TRAFFIC_RULES, VerifyError,
  dirFor, exitDir, friendOf, heads, isRock, logCap, logOf, parseLevel, pieceAt, replay, restart, splitLog, tap, tapAt, toMap, toRows,
  verifyRun, type Dir, type LevelDef, type TrafficState,
} from '../src/rules.ts';
import { levelStats, solve } from '../src/bot.ts';

/** 누르기를 차례로 (안 되는 누르기가 섞이면 실패) */
function press(st: TrafficState, log: string): TrafficState {
  for (const t of splitLog(log)!) {
    const r = tap(st, t.piece, t.dir);
    if (r.result === 'invalid') throw new Error(`invalid ${t.piece}${t.dir}: ${r.why}`);
    st = r.state;
  }
  return st;
}

/*
 * 시험 판 (5×5)
 *   A A B . .     A = 00r2 (가로 2칸, 오른쪽) → B 에 막힘
 *   . . B . .     B = 20d2 (세로 2칸, 아래) → 바로 나감
 *   C C C . #     C = 02h3 (가로 3칸, 양쪽) — 왼쪽은 바로, 오른쪽은 바위에 막힘... (3,2) 는 비었고 (4,2) 바위
 *   . . . . .     # = 42 바위
 *   . . . . .
 */
const SMALL = '00r2 20d2 02h3 42#';
const small = () => parseLevel(SMALL, 5, 5);

describe('판 읽기', () => {
  it('조각 · 바위 · 칸', () => {
    const st = small();
    expect(st.board.pieces.length).toBe(3);
    expect(st.board.pieces[0]).toMatchObject({ x: 0, y: 0, len: 2, axis: 'h', dir: 'r', cells: [0, 1] });
    expect(st.board.pieces[1]).toMatchObject({ x: 2, y: 0, len: 2, axis: 'v', dir: 'd', cells: [2, 7] });
    expect(st.board.pieces[2]).toMatchObject({ axis: 'h', dir: 'both', cells: [10, 11, 12] });
    expect(st.board.rocks).toEqual([14]);
    expect(st.hearts).toBe(HEARTS);
    expect(st.left).toBe(3);
    expect(toRows(st)).toEqual(['AAB..', '..B..', 'CCC.#', '.....', '.....']);
    expect(toMap(st)).toBe(SMALL);
    expect(pieceAt(st, 1, 0)).toBe(0);
    expect(pieceAt(st, 4, 2)).toBe(-1);
    expect(isRock(st, 4, 2)).toBe(true);
    expect(pieceAt(st, 9, 9)).toBe(-1);
  });
  it('잘못된 판은 거절', () => {
    expect(() => parseLevel('00r2 10d2', 5, 5)).toThrow(LevelError); // 겹침
    expect(() => parseLevel('40r2', 5, 5)).toThrow(LevelError); // 판 밖으로 삐져나옴
    expect(() => parseLevel('00x2', 5, 5)).toThrow(LevelError); // 모르는 방향
    expect(() => parseLevel('00r4', 5, 5)).toThrow(LevelError); // 길이 4
    expect(() => parseLevel('11#', 5, 5)).toThrow(LevelError); // 조각 없음
    expect(() => parseLevel('00r2', MAX_W + 1, 5)).toThrow(LevelError);
    expect(() => parseLevel('00r2', 5, MAX_H + 1)).toThrow(LevelError);
    expect(() => parseLevel('00r2 00#', 5, 5)).toThrow(LevelError);
  });
});

describe('누르기', () => {
  it('길이 열리면 나가고, 막히면 부딪히고 판은 그대로 · 하트 −1', () => {
    let st = small();
    // A 는 B 에 막힘: 머리 앞 빈칸 0, 막은 조각 B
    const r = tap(st, 0, 'r');
    expect(r.result).toBe('bump');
    if (r.result !== 'bump') throw new Error();
    expect(r.dist).toBe(0);
    expect(r.blocker).toEqual({ x: 2, y: 0, cell: 2, piece: 1 });
    expect(r.state.hearts).toBe(HEARTS - 1);
    expect(r.state.bumps).toBe(1);
    expect(r.state.taps).toBe(1);
    expect(r.state.occ).toEqual(st.occ);
    expect(r.state.gone).toEqual([false, false, false]);
    expect(r.failed).toBe(false);
    // 이전 상태는 그대로 (순수 함수)
    expect(st.hearts).toBe(HEARTS);
    // B 는 아래로 나감: 머리(2,1) 아래 (2,2) 는 C → 막힘!
    const rb = tap(st, 1, 'd');
    expect(rb.result).toBe('bump');
    // C 를 왼쪽으로 빼면 B 가 나갈 수 있다
    const rc = tap(st, 2, 'l');
    expect(rc).toMatchObject({ result: 'exit', dist: 0, solved: false });
    st = rc.state;
    expect(st.left).toBe(2);
    expect(pieceAt(st, 0, 2)).toBe(-1);
    const rb2 = tap(st, 1, 'd');
    expect(rb2).toMatchObject({ result: 'exit', dist: 3 });
    st = rb2.state;
    const ra = tap(st, 0, 'r');
    expect(ra).toMatchObject({ result: 'exit', dist: 3, solved: true });
    st = ra.state;
    expect(st.solved).toBe(true);
    expect(st.taps).toBe(3);
    expect(st.bumps).toBe(0);
    expect(logOf(st)).toBe('2l,1d,0r');
  });
  it('바위에 부딪힘 (blocker.piece = null) · 바위 앞 빈칸 수', () => {
    const st = small();
    const r = tap(st, 2, 'r');
    expect(r.result).toBe('bump');
    if (r.result !== 'bump') throw new Error();
    expect(r.dist).toBe(1);
    expect(r.blocker).toEqual({ x: 4, y: 2, cell: 14, piece: null });
  });
  it('양쪽 캐릭터는 고른 방향만 (반대쪽이 열려 있어도 고른 쪽이 막혔으면 부딪힘)', () => {
    const st = small();
    expect(tap(st, 2, 'r').result).toBe('bump');
    expect(tap(st, 2, 'l').result).toBe('exit');
    expect(tap(st, 2, 'u')).toMatchObject({ result: 'invalid', why: 'bad dir' });
    // 누른 쪽 절반: 3칸은 0·1 칸 → 왼쪽, 2 칸 → 오른쪽 (가운데는 첫 번째 대장 = 왼쪽)
    const p = st.board.pieces[2];
    expect([dirFor(p, 0, 2), dirFor(p, 1, 2), dirFor(p, 2, 2)]).toEqual(['l', 'l', 'r']);
    const v2 = parseLevel('11v2', 4, 4).board.pieces[0];
    expect([dirFor(v2, 1, 1), dirFor(v2, 1, 2)]).toEqual(['u', 'd']);
    expect(heads(p)).toEqual([{ cell: 10, dir: 'l' }, { cell: 12, dir: 'r' }]);
    expect(heads(st.board.pieces[0])).toEqual([{ cell: 1, dir: 'r' }]);
    expect(tapAt(st, 2, 2)?.result).toBe('bump');
    expect(tapAt(st, 0, 2)?.result).toBe('exit');
  });
  it('한쪽 캐릭터는 반대 방향 거절', () => {
    const st = small();
    expect(tap(st, 0, 'l')).toMatchObject({ result: 'invalid', why: 'bad dir', state: st });
    expect(tap(st, 1, 'u')).toMatchObject({ result: 'invalid', why: 'bad dir' });
    expect(tap(st, 0, 'd')).toMatchObject({ result: 'invalid', why: 'bad dir' });
  });
  it('빈칸 · 바위를 누르면 아무 일 없음 · 없는 · 나간 조각은 invalid', () => {
    let st = small();
    expect(tapAt(st, 4, 4)).toBeNull();
    expect(tapAt(st, 4, 2)).toBeNull();
    expect(tap(st, 7, 'r')).toMatchObject({ result: 'invalid', why: 'no piece' });
    expect(tap(st, -1, 'r')).toMatchObject({ result: 'invalid', why: 'no piece' });
    st = tap(st, 2, 'l').state;
    expect(tap(st, 2, 'l')).toMatchObject({ result: 'invalid', why: 'gone' });
    expect(tapAt(st, 0, 2)).toBeNull();
    expect(st.log).toEqual(['2l']);
  });
  it('하트 0 에서 실패 · 그 뒤에는 못 누름', () => {
    let st = small();
    for (let k = 1; k <= HEARTS; k++) {
      const r = tap(st, 0, 'r');
      expect(r.result).toBe('bump');
      expect(r.result === 'bump' && r.failed).toBe(k === HEARTS);
      st = r.state;
    }
    expect(st.failed).toBe(true);
    expect(st.hearts).toBe(0);
    expect(tap(st, 2, 'l')).toMatchObject({ result: 'invalid', why: 'failed' });
    // 처음부터: 하트도 처음대로
    const re = restart(st);
    expect(re).toMatchObject({ hearts: HEARTS, taps: 0, bumps: 0, failed: false, left: 3, log: [] });
  });
  it('모든 조각이 나가야 깸 · 깬 뒤에는 못 누름', () => {
    let st = press(small(), '2l,1d');
    expect(st.solved).toBe(false);
    st = press(st, '0r');
    expect(st.solved).toBe(true);
    expect(tap(st, 0, 'r')).toMatchObject({ result: 'invalid', why: 'solved' });
  });
  it('같은 판 + 같은 기록 → 같은 결과', () => {
    const log = '0r,2r,2l,1d,0r';
    const a = press(small(), log), b = press(small(), log);
    expect(a).toEqual(b);
    expect(a).toMatchObject({ solved: true, taps: 5, bumps: 2, hearts: 1 });
    expect(replay(small(), log)).toEqual(a);
    // 기록 모양
    expect(splitLog('0r,12u')).toEqual([{ piece: 0, dir: 'r' }, { piece: 12, dir: 'u' }]);
    for (const bad of ['0r,', ',0r', '0x', 'r0', '0r;1d', '123r', '0R']) expect(splitLog(bad)).toBeNull();
  });
  it('지금 나갈 수 있는 방향', () => {
    const st = small();
    expect(exitDir(st, 0)).toBeNull();
    expect(exitDir(st, 1)).toBeNull();
    expect(exitDir(st, 2)).toBe('l');
  });
});

describe('서버 검증', () => {
  const T_LEVELS: LevelDef[] = [
    { n: 1, w: 5, h: 5, map: SMALL, pieces: 3, rocks: 1, depth: 0, score: 0 },
    { n: 2, w: 4, h: 4, map: '00r2 21d2', pieces: 2, rocks: 0, depth: 0, score: 0 },
  ];
  const rep = (stage: number, log: unknown, extra: Record<string, unknown> = {}) => ({ stage, log, rules: TRAFFIC_RULES, levels: TRAFFIC_LEVELS, ...extra });
  const bad = (stage: number, report: ReturnType<typeof rep>, why: string, server = stage) =>
    expect(() => verifyRun(server, report, T_LEVELS)).toThrow(new VerifyError(why));

  it('깬 기록은 누른 수 · 부딪힌 수를 센다', () => {
    expect(verifyRun(1, rep(1, '2l,1d,0r'), T_LEVELS)).toEqual({ stage: 1, taps: 3, bumps: 0 });
    expect(verifyRun(1, rep(1, '0r,2r,2l,1d,0r'), T_LEVELS)).toEqual({ stage: 1, taps: 5, bumps: 2 });
  });
  it('틀린 기록 거절', () => {
    bad(1, rep(1, '2l,1d'), 'not solved');
    bad(1, rep(1, '2l,2l,1d,0r'), 'bad piece'); // 이미 나간 조각
    bad(1, rep(1, '5l,2l,1d,0r'), 'bad piece'); // 없는 조각
    bad(1, rep(1, '0l,2l,1d,0r'), 'bad move'); // 갈 수 없는 방향
    bad(1, rep(1, '0r,0r,0r,2l'), 'after failed'); // 하트 0 뒤에 또
    bad(1, rep(1, '2l,1d,0r,0r'), 'after solved'); // 깬 뒤에 또 (상한 = 조각 3 + 2 = 5 안)
  });
  it('깬 뒤에 또 누름', () => {
    // 2판: 조각 2개 → 상한 4
    bad(2, rep(2, '0r,1d,0r'), 'after solved');
  });
  it('기록 모양 · 길이 상한 (조각 수 + 하트 − 1)', () => {
    expect(logCap({ pieces: 3 })).toBe(3 + HEARTS - 1);
    bad(1, rep(1, ''), 'bad log');
    bad(1, rep(1, 42), 'bad log');
    bad(1, rep(1, '0r,,1d'), 'bad log');
    bad(1, rep(1, '0r,2r,2l,1d,0r,0r'), 'bad log'); // 6번 > 5
    bad(2, rep(2, '0r,1d,0r,1d,0r'), 'bad log');
  });
  it('다른 판 · 규칙 판본 · 판 목록 판본', () => {
    bad(1, rep(2, '0r,1d'), 'wrong stage', 1);
    bad(3, rep(3, '0r'), 'no level');
    bad(1, rep(1, '2l,1d,0r', { rules: TRAFFIC_RULES + 1 }), 'old rules');
    bad(1, rep(1, '2l,1d,0r', { levels: TRAFFIC_LEVELS + 1 }), 'new levels');
    bad(1, rep(1, '2l,1d,0r', { levels: 0 }), 'bad levels');
  });
});

describe('풀이기', () => {
  it('막힌 판은 null', () => {
    // 서로 막는 두 조각: A 는 오른쪽 B 에, B 는 왼쪽 A 에
    const st = parseLevel('00r2 20l2', 4, 1 + 1);
    expect(solve(st)).toBeNull();
    expect(levelStats(st)).toBeNull();
  });
  it('해답은 부딪힘 없이 모두 뺀다', () => {
    const s = solve(small())!;
    expect(s.path).toBe('2l,1d,0r');
    expect(replay(small(), s.path).solved).toBe(true);
  });
  it('난이도 값', () => {
    const s = levelStats(small())!;
    expect(s).toMatchObject({ pieces: 3, rocks: 1, depth: 3, startFree: 1 });
  });
});

describe('캐릭터', () => {
  it('3칸은 큰 친구, 2칸은 작은 친구, 같은 판 같은 조각은 늘 같고 이웃한 조각은 다르다', () => {
    for (let n = 1; n <= 200; n++) {
      for (let i = 0; i < 30; i++) {
        expect(BIG_FRIENDS).toContain(friendOf(n, i, 3));
        expect(SMALL_FRIENDS).toContain(friendOf(n, i, 2));
        expect(friendOf(n, i, 2)).toBe(friendOf(n, i, 2));
        expect(friendOf(n, i, 2)).not.toBe(friendOf(n, i + 1, 2));
      }
    }
  });
});

// Dir 형 사용 (형 검사용)
const _d: Dir = 'u';
void _d;
