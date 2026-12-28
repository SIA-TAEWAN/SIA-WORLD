/** 판 화면의 글자 계산 (src/hud.ts): 위쪽 '라운드 N' · '준 피해' 표의 줄 */
import { describe, expect, it } from 'vitest';
import { K, STARTERS } from '../../../supabase/functions/_shared/hduel/data.ts';
import { aiDeck, applyInput, botInputs, newMatch } from '../../../supabase/functions/_shared/hduel/match.ts';
import { Rng } from '../../../supabase/functions/_shared/hduel/rng.ts';
import { damageRows, shownRound } from '../src/hud.ts';

describe('라운드 숫자 (shownRound)', () => {
  it('라운드 결과가 떠 있는 동안에는 방금 싸운 라운드, 다음 준비 화면부터 다음 숫자', () => {
    for (const seed of [3, 77, 578, 4242]) {
      const m = newMatch(seed, STARTERS, aiDeck(seed, 'normal'), 'normal');
      const r = new Rng(seed);
      for (let g = 0; g < 40 && m.phase !== 'over'; g++) {
        const fought = m.round;
        expect(shownRound(m)).toBe(fought);
        const boost = m.phase === 'boost';
        for (const input of botInputs(JSON.parse(JSON.stringify(m)), r)) applyInput(m, input);
        if (boost) continue; // 강화를 고른 입력: 전투가 없었다
        // 준비 완료가 들어간 직후 (화면에는 라운드 결과가 떠 있다)
        expect(shownRound(m, true)).toBe(fought);
        if (m.phase === 'prep') expect(shownRound(m)).toBe(fought + 1);
        if (m.phase === 'boost') expect(shownRound(m)).toBe(fought);
      }
      expect(m.phase).toBe('over');
      expect(shownRound(m)).toBe(m.history.length);
    }
  });
  it('아직 한 라운드도 안 했으면 1', () => {
    expect(shownRound({ round: 1, phase: 'prep', history: [] }, true)).toBe(1);
  });
});

describe("'준 피해' 표 (damageRows)", () => {
  const board = [{ u: 'k_fire' }, null, { u: 'k_earth' }, { u: 'k_fire' }, null, { u: 'b_slime' }, null, null, { u: 'k_water' }];
  it('같은 유닛이 두 칸에 서 있어도 한 줄로 모은다', () => {
    const rows = damageRows(board, [100, 0, 50, 30, 0, 200, 0, 0, 0]);
    expect(rows).toEqual([{ u: 'b_slime', d: 200 }, { u: 'k_fire', d: 130 }, { u: 'k_earth', d: 50 }, { u: 'k_water', d: 0 }]);
    expect(new Set(rows.map((r) => r.u)).size).toBe(rows.length);
  });
  it('피해가 같으면 먼저 나온 칸이 위 · 빈칸은 세지 않는다 · 많아도 다섯 줄', () => {
    expect(damageRows(board, new Array(K.cells).fill(0)).map((r) => r.u)).toEqual(['k_fire', 'k_earth', 'b_slime', 'k_water']);
    expect(damageRows(board, [0, 999, 0, 0, 999, 0, 0, 0, 0]).every((r) => r.d === 0)).toBe(true);
    const many = ['a', 'b', 'c', 'd', 'e', 'f', 'g'].map((u) => ({ u }));
    expect(damageRows(many, [1, 2, 3, 4, 5, 6, 7])).toHaveLength(5);
    expect(damageRows(many, [1, 2, 3, 4, 5, 6, 7])[0]).toEqual({ u: 'g', d: 7 });
  });
});
