import { describe, expect, it } from 'vitest';
import { ATTIC_BLOCKED, ATTIC_FURNITURE, BLOCKED, CAT_NEED, CONST, FOODS, FURNITURE, POT_PRICES, SHOP } from '../src/data/balance';

/** 수치 파일(balance.ts) 안에서 서로 맞아야 하는 것 (예전에는 tests/sql.test.ts 가 SQL 사본과 함께 보던 것) */
describe('수치끼리 맞다', () => {
  it('화분 칸 값 수 = 늘릴 수 있는 칸 수', () => {
    expect(POT_PRICES.length).toBe(CONST.pot_max - CONST.pot_start);
  });

  it('거실 · 다락방의 막힌 칸은 격자 안 (가구를 놓을 자리가 남는다)', () => {
    for (const c of [...BLOCKED, ...ATTIC_BLOCKED]) {
      const m = /^([fw])(\d+)_(\d+)$/.exec(c);
      expect(m, c).toBeTruthy();
      const [cols, rows] = m![1] === 'f' ? [CONST.grid_cols, CONST.grid_rows] : [CONST.wall_cols, CONST.wall_rows];
      expect(Number(m![2]) < cols && Number(m![3]) < rows, c).toBe(true);
    }
  });

  it('다락방: 첫 고양이 6단계에 열리고 가구 12개는 가구 표 · 상점(가구 탭, 하나만, 엽전)에 있다', () => {
    expect(CONST.attic_need).toBe(6);
    expect(ATTIC_FURNITURE.length).toBe(12);
    for (const id of ATTIC_FURNITURE) {
      expect(FURNITURE.some((f) => f.id === id), id).toBe(true);
      expect(SHOP.find((i) => i.id === `furniture:${id}`), id).toMatchObject({ tab: 'furniture', once: 1, sia: 0 });
    }
  });

  it('입양: 첫 고양이 친밀도 4 · 6 · 8 단계에 둘째 · 셋째 · 넷째 (2026-12-18 사용자)', () => {
    expect(CAT_NEED).toEqual([4, 6, 8]);
  });

  it('츄르는 해피코인 4개 (PRD) · 기본 사료는 공짜 (엽전 0 이어도 밥은 준다)', () => {
    const churu = SHOP.filter((x) => x.tab === 'churu');
    expect(churu.length).toBeGreaterThan(0);
    for (const i of churu) expect([i.price, i.sia]).toEqual([0, 4]);
    expect(FOODS[0]).toMatchObject({ id: 'basic', price: 0 });
  });
});
