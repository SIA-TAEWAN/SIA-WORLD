import { describe, expect, it } from 'vitest';
import { K } from '../../../supabase/functions/_shared/hsummon/data.ts';
import { newState } from '../../../supabase/functions/_shared/hsummon/rules.ts';
import { OPEN_AT, autoOpen, newlyOpen, speedOpen, toolOpen } from '../src/unlock';

const T0 = Date.UTC(2026, 11, 24, 3, 0, 0);
/** 보통 난이도를 1-n 까지 깬 계정 */
const cleared = (n: number) => { const s = newState(T0); for (let i = 0; i < n; i++) s.stars[i] = 1; return s; };

describe('배속 · 자동이 열리는 때 (src/unlock.ts)', () => {
  it('새 계정은 둘 다 잠겨 있다', () => {
    const s = newState(T0);
    expect(speedOpen(s)).toBe(false);
    expect(autoOpen(s)).toBe(false);
  });
  it('그 스테이지를 깨야 열린다 (바로 앞까지 깬 것으로는 안 된다)', () => {
    expect(speedOpen(cleared(OPEN_AT.speed - 1))).toBe(false);
    expect(speedOpen(cleared(OPEN_AT.speed))).toBe(true);
    expect(autoOpen(cleared(OPEN_AT.auto - 1))).toBe(false);
    expect(autoOpen(cleared(OPEN_AT.auto))).toBe(true);
  });
  it('별 1개로 깨도 열리고, 한 번 열리면 뒤로도 열려 있다', () => {
    const s = cleared(40);
    expect(toolOpen(s, 'speed')).toBe(true);
    expect(toolOpen(s, 'auto')).toBe(true);
  });
  it('배속이 먼저, 자동이 나중. 둘 다 던전이 열리기(1-10) 전에 열린다', () => {
    expect(OPEN_AT.speed).toBeLessThan(OPEN_AT.auto);
    expect(OPEN_AT.auto).toBeLessThanOrEqual(K.dgOpen);
    expect(OPEN_AT.speed).toBeGreaterThanOrEqual(2); // 첫 판은 손으로 · 1배로
  });
  it('newlyOpen: 그 한 판으로 새로 열린 것만 알려 준다', () => {
    expect(newlyOpen(cleared(0), cleared(1))).toEqual([]);
    expect(newlyOpen(cleared(OPEN_AT.speed - 1), cleared(OPEN_AT.speed))).toEqual(['speed']);
    expect(newlyOpen(cleared(OPEN_AT.auto - 1), cleared(OPEN_AT.auto))).toEqual(['auto']);
    expect(newlyOpen(cleared(OPEN_AT.auto), cleared(OPEN_AT.auto + 1))).toEqual([]);
    // 이미 깬 스테이지를 다시 깨면 아무것도 새로 열리지 않는다
    expect(newlyOpen(cleared(30), cleared(30))).toEqual([]);
  });
  it('짧거나 빈 기록에도 죽지 않는다', () => {
    expect(speedOpen({ stars: [] })).toBe(false);
    expect(autoOpen({ stars: [3, 3] })).toBe(false);
  });
});
