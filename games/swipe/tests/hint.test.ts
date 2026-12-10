import { describe, expect, it } from 'vitest';
import { slide, type Dir } from '../src/rules.ts';
import { sameBump } from '../src/ui/hint.ts';

const board = (rows: string[]) => rows.flatMap(r => r.trim().split(/\s+/).map(t => (t === '.' ? 0 : Number(t))));
const bumpOf = (b: number[], d: Dir) => sameBump(b, d, new Set(slide(b, d).slides.map(s => s.from)));

describe('1+1 · 2+2 안내 (sameBump)', () => {
  it('벽에 붙은 1 뒤의 1 은 막혀서 1', () => {
    expect(bumpOf(board(['1 1 . .', '. . . .', '. . . .', '. . . .']), 3)).toBe(1);
  });
  it('2 둘이 붙어 막혀 있으면 2 (거절된 밀기도)', () => {
    const b = board(['2 2 3 6', '3 6 12 24', '6 12 24 48', '12 24 48 96']);
    expect(slide(b, 3).lines.length).toBe(0);
    expect(sameBump(b, 3, new Set())).toBe(2);
  });
  it('앞 타일이 움직여 같이 밀리면 막힌 게 아니다', () => {
    expect(bumpOf(board(['. 1 1 .', '. . . .', '. . . .', '. . . .']), 3)).toBe(0);
  });
  it('1 과 2 는 합쳐지니 0', () => {
    expect(bumpOf(board(['1 2 . .', '. . . .', '. . . .', '. . . .']), 3)).toBe(0);
  });
  it('미는 방향과 다른 쪽에 붙은 같은 수는 상관없다', () => {
    expect(bumpOf(board(['1 . . .', '1 . . .', '. . . .', '. . . .']), 3)).toBe(0);
  });
});
