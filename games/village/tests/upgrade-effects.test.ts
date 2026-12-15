import { describe, expect, it } from 'vitest';
import { CONST } from '../src/data/balance';
import { BUILDING, upgradable, type BuildingType } from '../src/data/buildings';
import { REQ } from '../src/data/residents';
import { houseCoinPct, makeAsk, newVillage, prosperityOf, shrinePct, type Building, type VillageState } from '../src/game/rules';

const T0 = Date.UTC(2026, 11, 7, 3);
let seq = 0;
function put(s: VillageState, type: BuildingType, level: number, state: Building['state'] = 'done'): Building {
  const b: Building = { id: `t${++seq}`, type, level, x: 0, y: 0, state, finishAt: null, startAt: null, collectedAt: T0, jobN: 0, banked: 0, accFrom: 0 };
  s.buildings.push(b);
  return b;
}

describe('업그레이드 효과 (주민 집 · 열두 지신 문 · 십이지 사당)', () => {
  it('업그레이드할 수 있는 건물은 모두 레벨에 따라 달라지는 효과가 있다', () => {
    // 번영도 +1 말고도 효과가 있는 건물들 (효과를 넣지 않은 새 건물이 생기면 이 목록에서 걸린다)
    const withEffect = new Set(['hall', 'paddy', 'house', 'lumber', 'storage', 'market', 'quarry', 'mill', 'jar', 'orchard', 'melon', 'kiln', 'drying', 'brewery', 'potter', 'hangwa', 'pavilion', 'feast', 'jisin', 'shrine', 'watchtower']);
    const ups = (Object.keys(BUILDING) as BuildingType[]).filter(upgradable);
    expect(ups.filter((t) => !withEffect.has(t))).toEqual([]);
  });

  it('사당: 레벨마다 부탁 친밀도 % 가 오른다', () => {
    const s = newVillage(T0);
    expect(shrinePct(s)).toBe(0);
    const b = put(s, 'shrine', 1);
    expect(shrinePct(s)).toBe(REQ.shrine_pct);
    b.level = 10;
    expect(shrinePct(s)).toBe(REQ.shrine_pct + 9 * REQ.shrine_pct_per);
    b.state = 'building';
    expect(shrinePct(s)).toBe(0);
  });

  it('열두 지신 문: 레벨마다 번영도 점수가 더 오른다', () => {
    const s = newVillage(T0);
    const base = prosperityOf(s);
    const b = put(s, 'jisin', 1);
    expect(prosperityOf(s) - base).toBe(1 + BUILDING.jisin.points);
    b.level = 10;
    expect(prosperityOf(s) - base).toBe(10 + BUILDING.jisin.points + 9 * CONST.jisin_points_per);
  });

  it('주민 집: 올린 레벨만큼 새 부탁의 엽전이 늘고, 최대가 있다', () => {
    const s = newVillage(T0);
    const h = put(s, 'house', 1);
    expect(houseCoinPct(s)).toBe(0);
    h.level = 5;
    put(s, 'house', 3);
    put(s, 'house', 10, 'stored'); // 보관함의 집은 세지 않는다
    expect(houseCoinPct(s)).toBe(6 * REQ.house_coin_pct);
    for (let i = 0; i < 12; i++) put(s, 'house', 10);
    expect(houseCoinPct(s)).toBe(REQ.house_coin_max);
    const a = makeAsk(7, 10, ['rat']);
    const b = makeAsk(7, 10, ['rat'], 0, () => true, 20);
    expect(b.coin).toBeGreaterThan(a.coin);
    expect(b.exp).toBe(a.exp);
  });
});
