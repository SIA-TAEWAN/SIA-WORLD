// 첫 판 안내: 2048 처럼 1+1 · 2+2 를 합치려다 안 붙는 사람에게 한 번 알려 준다 (화면만, 규칙에는 쓰지 않는다)
import { lineCells, SIZE, type Dir } from '../rules.ts';

/**
 * 방향 d 로 밀 때 1 이나 2 가 바로 앞의 같은 숫자에 막혀 제자리에 남았으면 그 숫자 (없으면 0).
 * moved = 이번 밀기에서 움직인 타일의 원래 칸 (거절된 밀기면 빈 집합).
 */
export function sameBump(board: readonly number[], d: Dir, moved: ReadonlySet<number>): 0 | 1 | 2 {
  for (let l = 0; l < SIZE; l++) {
    const cells = lineCells(d, l);
    for (let k = 1; k < SIZE; k++) {
      const v = board[cells[k]];
      if ((v === 1 || v === 2) && board[cells[k - 1]] === v && !moved.has(cells[k]) && !moved.has(cells[k - 1])) return v;
    }
  }
  return 0;
}

export const sameBumpText = (v: 1 | 2) =>
  v === 1 ? '1끼리는 안 붙어요! 1은 2를 만나야 3이 돼요' : '2끼리는 안 붙어요! 2는 1을 만나야 3이 돼요';
