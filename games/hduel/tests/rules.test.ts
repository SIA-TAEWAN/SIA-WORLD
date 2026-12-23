import { describe, expect, it } from 'vitest';
import { K, PAIR, STRONG, UNITS, UNIT_IDS, ELEMS, STARTERS, isDeck } from '../../../supabase/functions/_shared/hduel/data.ts';
import { RuleError, aiDeck, applyInput, botInputs, newMatch, verifyRun, type Input } from '../../../supabase/functions/_shared/hduel/match.ts';
import { Battle } from '../../../supabase/functions/_shared/hduel/battle.ts';
import { Rng } from '../../../supabase/functions/_shared/hduel/rng.ts';
import { MISSIONS } from '../../../supabase/functions/_shared/hduel/missions.ts';

function playOut(seed: number, deck: string[], kind: 'easy' | 'normal' | 'hard' | 'saved', opp = aiDeck(seed, kind)) {
  const m = newMatch(seed, deck, opp, kind);
  const r = new Rng(seed ^ 0x5555);
  const log: Input[] = [];
  for (let g = 0; g < 40 && m.phase !== 'over'; g++) log.push(...botInputs(m, r));
  return { m, log, opp };
}

describe('유닛 · 상성', () => {
  it('유닛 20종: 원소마다 기사 하나 보스 하나', () => {
    expect(UNITS.length).toBe(20);
    for (const e of ELEMS) expect(PAIR[e].length).toBe(2);
    expect(isDeck(STARTERS)).toBe(true);
  });
  it('원소마다 강한 상대 둘 · 약한 상대 둘', () => {
    for (const e of ELEMS) {
      expect(new Set(STRONG[e]).size).toBe(2);
      expect(ELEMS.filter((o) => STRONG[o].includes(e)).length).toBe(2);
    }
  });
});

describe('한 판', () => {
  it('같은 씨앗 · 같은 입력이면 같은 결과 (서버 확인)', () => {
    for (let seed = 1; seed <= 30; seed++) {
      const { m, log, opp } = playOut(seed * 7919, STARTERS, seed % 2 ? 'normal' : 'hard');
      expect(m.phase).toBe('over');
      const v = verifyRun(seed * 7919, STARTERS, opp, seed % 2 ? 'normal' : 'hard', JSON.parse(JSON.stringify(log)));
      expect(v.winner).toBe(m.winner);
      expect(v.stats).toEqual(m.stats);
      expect(m.round).toBeLessThanOrEqual(K.rounds);
    }
  });
  it('끝나지 않은 기록 · 고친 기록은 거절', () => {
    const { log, opp } = playOut(4242, STARTERS, 'normal');
    expect(() => verifyRun(4242, STARTERS, opp, 'normal', log.slice(0, -1))).toThrow(RuleError);
    expect(() => verifyRun(4242, STARTERS, opp, 'normal', [...log, ['r']])).toThrow(RuleError);
    expect(() => verifyRun(4242, STARTERS, opp, 'normal', [['m', 0, 1], ...log])).toThrow(RuleError);
    expect(() => verifyRun(4242, STARTERS, opp, 'normal', [['r'], ['r'], ['b', 5]])).toThrow(RuleError);
    expect(() => verifyRun(4242, [...STARTERS.slice(0, 4), 'k_fire'], opp, 'normal', log)).toThrow(RuleError);
  });
  it('마나 없이 소환 · 빈 칸에서 옮기기는 안 됨', () => {
    const m = newMatch(1, STARTERS, aiDeck(1, 'normal'), 'normal');
    for (let i = 0; i < (K.manaBase + K.manaRound) / K.summonCost; i++) applyInput(m, ['s']);
    expect(m.sides[0].mana).toBe(0);
    expect(() => applyInput(m, ['s'])).toThrow(RuleError);
    expect(() => applyInput(m, ['r', 'x'.repeat(100)] as unknown as Input)).toThrow(RuleError);
    expect(() => applyInput(m, ['m', 0, 1, 2] as unknown as Input)).toThrow(RuleError);
    expect(() => applyInput(m, [] as unknown as Input)).toThrow(RuleError);
    const empty = m.sides[0].board.findIndex((c) => !c);
    expect(() => applyInput(m, ['m', empty, 0])).toThrow(RuleError);
  });
  it('같은 유닛 · 같은 별만 합쳐지고 별이 하나 오른다', () => {
    const m = newMatch(1, STARTERS, aiDeck(1, 'normal'), 'normal');
    m.sides[0].board[0] = { u: 'k_fire', s: 1 }; m.sides[0].board[1] = { u: 'k_fire', s: 1 }; m.sides[0].board[2] = { u: 'k_water', s: 1 };
    applyInput(m, ['m', 0, 1]);
    expect(m.sides[0].board[1]).toEqual({ u: 'k_fire', s: 2 });
    expect(m.sides[0].board[0]).toBeNull();
    applyInput(m, ['m', 1, 2]); // 다른 유닛: 맞바꾸기
    expect(m.sides[0].board[2]).toEqual({ u: 'k_fire', s: 2 });
    expect(m.sides[0].board[1]).toEqual({ u: 'k_water', s: 1 });
  });
});

describe('전투', () => {
  const setup = (a: (null | [string, number])[], b: (null | [string, number])[]) => [a, b].map((x) => ({
    board: Array.from({ length: 9 }, (_, i) => (x[i] ? { u: x[i]![0], s: x[i]![1] } : null)), boost: null, boostElem: null, hearts: 3 })) as [never, never];
  it('30초 안에 끝나고 별이 높은 쪽이 이긴다', () => {
    const r = new Battle(setup([null, null, ['k_fire', 3]], [null, null, ['k_fire', 1]]), 5).run();
    expect(r.winner).toBe(0);
    expect(r.ticks).toBeLessThanOrEqual(K.battleTicks);
  });
  it('유리한 원소가 같은 유닛 싸움을 이긴다', () => {
    const r = new Battle(setup([null, null, ['k_water', 2], null, null, ['k_fire', 2]], [null, null, ['k_water', 2], null, null, ['k_wind', 2]]), 9).run();
    expect(r.winner).toBe(0);
  });
  it('모든 유닛의 기술이 오류 없이 돈다', () => {
    for (const id of UNIT_IDS) for (const star of [1, 4]) {
      const r = new Battle(setup([[id, star], null, ['k_earth', 3], null, null, ['b_slime', 2]], [null, [id, star], ['b_tower', 3], null, null, ['k_dark', 2]]), 77).run();
      expect(r.ticks).toBeGreaterThan(0);
    }
  });
});

describe('하루 미션 표', () => {
  it('단계마다 4개 이상, 통계 이름이 맞다', () => {
    for (const t of [0, 1, 2]) expect(MISSIONS.pool.filter((m) => m.tier === t).length).toBeGreaterThanOrEqual(4);
    for (const m of MISSIONS.pool) expect(MISSIONS.stats).toContain(m.stat);
  });
});
