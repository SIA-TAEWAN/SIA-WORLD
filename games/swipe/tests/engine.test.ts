import { describe, expect, it } from 'vitest';
import {
  BONUS, bonusOptions, boardScore, canContinue, canMerge, canMove, DECK, encodeLog, lineCells, move, MoveError, newGame, parseLog,
  replay, slide, spawnCells, SIZE, START_TILES, tileScore, verifyRun, VerifyError, type Dir, type SwipeState,
} from '../src/rules.ts';
import { botGame } from '../src/bot.ts';

/** 판을 마음대로 정한 상태 (4줄, 칸은 빈칸으로 나눈 숫자, '.' = 빈 칸) */
function custom(rows: string[], extra: Partial<SwipeState> = {}): SwipeState {
  const st = newGame(1);
  st.board = rows.flatMap(r => r.trim().split(/\s+/).map(t => (t === '.' ? 0 : Number(t))));
  st.maxTile = Math.max(...st.board);
  st.over = false;
  return Object.assign(st, extra);
}
const rowsOf = (b: readonly number[]) => [0, 1, 2, 3].map(r => b.slice(r * 4, r * 4 + 4).map(v => (v ? String(v) : '.')).join(' '));
const UP: Dir = 0, RIGHT: Dir = 1, DOWN: Dir = 2, LEFT: Dir = 3;

describe('합치기 규칙', () => {
  it('1 + 2 = 3 (순서 상관없음), 1+1 · 2+2 는 안 된다', () => {
    expect(canMerge(1, 2)).toBe(true);
    expect(canMerge(2, 1)).toBe(true);
    expect(canMerge(1, 1)).toBe(false);
    expect(canMerge(2, 2)).toBe(false);
  });
  it('3 이상은 같은 숫자끼리만', () => {
    expect(canMerge(3, 3)).toBe(true);
    expect(canMerge(6, 6)).toBe(true);
    expect(canMerge(3, 6)).toBe(false);
    expect(canMerge(3, 1)).toBe(false);
    expect(canMerge(3, 2)).toBe(false);
    expect(canMerge(0, 3)).toBe(false);
  });
  it('밀면 1+2=3, 3+3=6 이 된다', () => {
    const r = slide(custom(['1 2 . .', '3 3 . .', '6 6 . .', '1 1 . .']).board, LEFT);
    expect(rowsOf(r.board)).toEqual(['3 . . .', '6 . . .', '12 . . .', '1 1 . .']);
    expect(r.lines).toEqual([0, 1, 2]);
  });
  it('한 칸만 움직인다 (끝까지 미끄러지지 않음)', () => {
    const r = slide(custom(['. . . 3', '. . . .', '. . . .', '. . . .']).board, LEFT);
    expect(rowsOf(r.board)[0]).toBe('. . 3 .');
  });
  it('한 번 밀 때 줄에서 한 번만 합쳐지고, 뒤 타일들은 한 칸씩 따라온다', () => {
    const r = slide(custom(['3 3 3 3', '6 6 12 12', '1 2 1 2', '. 3 . 3']).board, LEFT);
    expect(rowsOf(r.board)).toEqual(['6 3 3 .', '12 12 12 .', '3 1 2 .', '3 . 3 .']);
  });
  it('방향마다 미는 쪽 끝부터 처리한다', () => {
    const b = custom(['3 . . .', '3 . . .', '6 . . .', '6 . . .']).board;
    expect(rowsOf(slide(b, UP).board)).toEqual(['6 . . .', '6 . . .', '6 . . .', '. . . .']);
    expect(rowsOf(slide(b, DOWN).board)).toEqual(['. . . .', '3 . . .', '3 . . .', '12 . . .']);
    expect(rowsOf(slide(custom(['3 3 1 2', '. . . .', '. . . .', '. . . .']).board, RIGHT).board)[0]).toBe('. 3 3 3');
  });
  it('줄 칸 순서', () => {
    expect(lineCells(UP, 1)).toEqual([1, 5, 9, 13]);
    expect(lineCells(DOWN, 1)).toEqual([13, 9, 5, 1]);
    expect(lineCells(LEFT, 2)).toEqual([8, 9, 10, 11]);
    expect(lineCells(RIGHT, 2)).toEqual([11, 10, 9, 8]);
  });
});

describe('밀기와 새 타일', () => {
  it('안 움직이는 방향은 밀 수 없다 (판 · 기록 그대로)', () => {
    const st = custom(['3 . . .', '6 . . .', '3 . . .', '6 . . .']);
    expect(canMove(st.board, LEFT)).toBe(false);
    expect(canMove(st.board, UP)).toBe(false);
    expect(() => move(st, LEFT)).toThrow(MoveError);
    expect(() => move(st, LEFT)).toThrow('no move');
    expect(st.moves).toBe(0);
    expect(canMove(st.board, RIGHT)).toBe(true);
  });
  it('새 타일은 움직인 줄의 반대쪽 끝에만 들어온다', () => {
    for (let seed = 1; seed <= 60; seed++) {
      let st = newGame(seed);
      for (let i = 0; i < 30 && !st.over; i++) {
        const d = ([0, 1, 2, 3] as Dir[]).find(x => canMove(st.board, x))!;
        const ends = spawnCells(st.board, d);
        const after = slide(st.board, d).board;
        const next = st.next;
        const { state, ev } = move(st, d);
        expect(ends).toContain(ev.spawn.at);
        expect(after[ev.spawn.at]).toBe(0);
        expect(state.board[ev.spawn.at]).toBe(next);
        expect(ev.spawn.v).toBe(next);
        // 새 타일 말고는 미기만 한 판과 같다
        const back = state.board.slice(); back[ev.spawn.at] = 0;
        expect(back).toEqual(after);
        st = state;
      }
    }
  });
  it('움직인 줄이 하나면 그 줄 끝', () => {
    const st = custom(['. 3 . .', '3 . . .', '6 . . .', '3 . . .']);
    const { ev } = move(st, LEFT);
    expect(ev.lines).toEqual([0]);
    expect(ev.spawn.at).toBe(3);
  });
  it('원래 상태는 바뀌지 않는다', () => {
    const st = newGame(5);
    const copy = JSON.parse(JSON.stringify(st));
    const d = ([0, 1, 2, 3] as Dir[]).find(x => canMove(st.board, x))!;
    move(st, d);
    expect(st).toEqual(copy);
  });
});

describe('카드 묶음 · 보너스', () => {
  it('묶음은 12장, 1 · 2 · 3 네 장씩', () => {
    expect(DECK).toHaveLength(12);
    for (const v of [1, 2, 3]) expect(DECK.filter(x => x === v)).toHaveLength(4);
  });
  it('시작 판은 9장 + 다음 1장 = 묶음에서 10장 (남은 2장)', () => {
    for (let seed = 1; seed <= 30; seed++) {
      const st = newGame(seed);
      expect(st.board.filter(v => v).length).toBe(START_TILES);
      const used = [...st.board.filter(v => v), st.next];
      for (const v of [1, 2, 3]) expect(used.filter(x => x === v).length + st.deck.filter(x => x === v).length).toBe(4);
      expect(st.deck).toHaveLength(2);
    }
  });
  it('보너스 없이 나오는 타일은 12장마다 1 · 2 · 3 네 장씩', () => {
    const { moves } = botGame(11, 0, 200);
    let st = newGame(11);
    const seq: number[] = [...st.board.filter(v => v)];
    // 시작 9장 + 이어서 나온 타일 (보너스 제외)
    for (const d of moves) { const { state, ev } = move(st, d); if (!ev.spawn.bonus) seq.push(ev.spawn.v); st = state; }
    // 시작 9장은 판 칸 순서라 묶음 순서와 다르다 → 12장 단위로 세기만
    for (let i = 0; i + 12 <= seq.length; i += 12) {
      const chunk = seq.slice(i, i + 12);
      for (const v of [1, 2, 3]) expect(chunk.filter(x => x === v)).toHaveLength(4);
    }
  });
  it('보너스는 가장 큰 숫자가 48 이상일 때만, 6 ~ 가장 큰 숫자/8', () => {
    expect(bonusOptions(24)).toEqual([]);
    expect(bonusOptions(48)).toEqual([6]);
    expect(bonusOptions(96)).toEqual([6, 12]);
    expect(bonusOptions(768)).toEqual([6, 12, 24, 48, 96]);
    expect(BONUS.chance).toBeCloseTo(1 / 21);
  });
  it('48 아래 판에서는 보너스가 안 나오고, 나온 보너스는 범위 안', () => {
    let seen = 0;
    for (let seed = 1; seed <= 25; seed++) {
      const { moves } = botGame(seed * 13, 0.5);
      let st = newGame(seed * 13);
      for (const d of moves) {
        const max = st.maxTile, next = st.next, hi = st.nextHi;
        if (hi) { seen++; expect(bonusOptions(max)).toContain(next); expect(hi).toBe(bonusOptions(max).at(-1)); }
        else expect([1, 2, 3]).toContain(next);
        st = move(st, d).state;
      }
    }
    expect(seen).toBeGreaterThan(10);
  });
  it('보너스가 나와도 묶음은 줄지 않는다', () => {
    // 보너스가 나오는 시드를 찾아, 그 앞뒤로 묶음 길이를 본다
    for (let seed = 1; seed <= 40; seed++) {
      const { moves } = botGame(seed, 0);
      let st = newGame(seed);
      for (const d of moves) {
        const before = st.deck.length;
        const { state } = move(st, d);
        if (state.nextHi) { expect(state.deck.length).toBe(before); return; }
        st = state;
      }
    }
    throw new Error('보너스가 나온 판이 없다');
  });
});

describe('점수와 끝', () => {
  it('타일 점수 = 3^(log₂(v/3)+1), 1 · 2 는 0점', () => {
    expect([1, 2, 3, 6, 12, 24, 48, 96, 192, 384, 768].map(tileScore)).toEqual([0, 0, 3, 9, 27, 81, 243, 729, 2187, 6561, 19683]);
    expect(boardScore([3, 6, 1, 2, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0])).toBe(12);
  });
  it('네 방향 모두 막히면 끝, 끝난 뒤엔 못 민다', () => {
    const full = custom(['1 3 1 3', '3 1 3 1', '1 3 1 3', '3 6 3 1']).board;
    expect(canContinue(full)).toBe(false);
    // 한 번 밀면 끝나는 판: 오른쪽 아래 칸만 비어 있다 (오른쪽으로만 밀 수 있다)
    const st = custom(['1 3 1 3', '3 1 3 1', '1 6 1 3', '3 6 12 .'], { next: 12, nextHi: 0 });
    const { state, ev } = move(st, RIGHT);
    expect(rowsOf(state.board)[3]).toBe('12 3 6 12');
    expect(ev.over).toBe(true);
    expect(state.over).toBe(true);
    expect(() => move(state, RIGHT)).toThrow('game over');
  });
  it('시작하자마자 끝나는 판은 없다', () => {
    for (let s = 1; s <= 50; s++) expect(newGame(s).over).toBe(false);
  });
});

describe('같은 시드 + 같은 방향 → 같은 결과', () => {
  it('자동 플레이를 다시 돌리면 판 · 점수가 같고, 서버 검증 점수 = 기기 점수', () => {
    for (const seed of [1, 42, 123, 99999, 7, 2026, 31337, 5]) {
      for (const noise of [0, 1]) {
        const { state, moves } = botGame(seed, noise);
        expect(state.over).toBe(true);
        expect(replay(seed, moves)).toEqual(state);
        const v = verifyRun(seed, encodeLog(moves));
        expect(v.score).toBe(state.score);
        expect(v.moves).toBe(state.moves);
        expect(v.maxTile).toBe(state.maxTile);
      }
    }
  });
  it('시드가 다르면 판이 다르다', () => {
    expect(newGame(1).board).not.toEqual(newGame(2).board);
  });
  it('JSON 으로 저장했다 되살려도 같게 이어진다', () => {
    const { moves } = botGame(7, 1);
    let st = newGame(7);
    for (const d of moves.slice(0, 40)) st = move(JSON.parse(JSON.stringify(st)), d).state;
    for (const d of moves.slice(40)) st = move(st, d).state;
    expect(st).toEqual(replay(7, moves));
  });
  it('개발용 시작 판(&big=1)도 같은 판으로 다시 돌린다', () => {
    const start = [192, 96, 48, 24, 3, 6, 12, 3, 1, 2, 0, 0, 0, 0, 0, 0];
    let st = newGame(9, start);
    const dirs: Dir[] = [];
    while (!st.over && dirs.length < 3000) { const d = ([0, 1, 2, 3] as Dir[]).find(x => canMove(st.board, x))!; dirs.push(d); st = move(st, d).state; }
    expect(verifyRun(9, encodeLog(dirs), start).score).toBe(st.score);
  });
});

describe('서버 검증', () => {
  const { moves } = botGame(5, 0.5);
  const log = encodeLog(moves);
  it('기록 모양', () => {
    expect(parseLog('0123')).toEqual([0, 1, 2, 3]);
    for (const bad of [123, '0124', '01 2', null, ['0']]) expect(() => parseLog(bad)).toThrow('bad log');
    expect(() => parseLog('0'.repeat(50001))).toThrow('bad log');
  });
  it('틀린 기록은 거절', () => {
    expect(() => verifyRun(5, 'x')).toThrow(VerifyError);
    expect(() => verifyRun(5, log.slice(0, 10))).toThrow('not over');
    expect(() => verifyRun(5, log + '0')).toThrow('bad move');
    expect(() => verifyRun(5, log + '1')).toThrow('bad move');
    // 밀 수 없는 방향이 섞인 기록
    const st = newGame(5);
    const stuck = ([0, 1, 2, 3] as Dir[]).find(d => !canMove(st.board, d));
    if (stuck != null) expect(() => verifyRun(5, String(stuck) + log)).toThrow('bad move');
    let bad = false;
    try { verifyRun(6, log); } catch (e) { bad = e instanceof VerifyError; }
    expect(bad).toBe(true);
  });
  it('밀 수 없는 방향은 언제든 거절된다', () => {
    let st = newGame(5);
    for (let i = 0; i < moves.length; i++) {
      const stuck = ([0, 1, 2, 3] as Dir[]).find(d => !canMove(st.board, d));
      if (stuck != null) { expect(() => verifyRun(5, log.slice(0, i) + stuck + log.slice(i))).toThrow('bad move'); return; }
      st = move(st, moves[i]).state;
    }
  });
});

describe('손맛 (자동 플레이)', () => {
  it('판이 너무 짧거나 끝없이 길지 않다', () => {
    const lens: number[] = [];
    for (let s = 1; s <= 20; s++) lens.push(botGame(s * 31, 1).state.moves);
    const avg = lens.reduce((x, y) => x + y, 0) / lens.length;
    expect(avg).toBeGreaterThan(60);
    expect(Math.max(...lens)).toBeLessThan(5000);
  });
  it('판 크기는 4', () => expect(SIZE).toBe(4));
});
