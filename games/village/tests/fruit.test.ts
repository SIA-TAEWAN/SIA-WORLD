import { describe, expect, it } from 'vitest';
import { CONST, MARKET_LIMIT, PRICES, START_RES, kstMonth } from '../src/data/balance';
import { BUILDING, FREE_N, PROP_TOTAL, isProp, recipeOf, type BuildingType } from '../src/data/buildings';
import { RESIDENT, type ResidentId } from '../src/data/residents';
import {
  RuleError, build, buildCost, canHarvest, canHaveMore, propLeft, cleanState, cloneState, costPct, craft, goalStatus, harvest, isFavAsk, isRipe, limitOf, makeAsk, newVillage, nextCost, prosperityOf,
  requestDone, sell, sellCoins, sellLeft, settle, store, stored, upCost, upgrade, upgradeCost, type Building, type VillageState,
} from '../src/game/rules';
import { runAction } from '../../../supabase/functions/_shared/village/action.ts';

/** PRD-fruit-seori 1 · 3 · 4장 (163): 과일 · 건물 제한 완화 · 엽전 조정 */
const SEC = 1000;
const HOUR = 3600 * SEC;
/** 2026-11-15 12:00 KST (11월) · 2026-12-15 12:00 KST (12월) */
const NOV = Date.UTC(2026, 10, 15, 3);
const DEC = Date.UTC(2026, 11, 15, 3);
let seq = 0;
const id = () => `f${++seq}`;
const why = (fn: () => unknown) => {
  try {
    fn();
  } catch (e) {
    if (e instanceof RuleError) return e.message;
    throw e;
  }
  return null;
};
function put(s: VillageState, type: BuildingType, x: number, y: number, at: number, level = 1): Building {
  const b: Building = { id: id(), type, level, x, y, state: 'done', finishAt: null, startAt: null, collectedAt: at, jobN: 0, banked: 0, accFrom: 0 };
  s.buildings.push(b);
  return b;
}
/** 넓은 땅 · 마을 레벨 30 · 자원 넉넉 */
function town(t: number, n = 100000): VillageState {
  const s = newVillage(t);
  s.profile.level = 30;
  s.profile.landStage = 6;
  for (const k of Object.keys(s.profile.resources) as (keyof typeof s.profile.resources)[]) s.profile.resources[k] = n;
  s.buildings[0].level = 10;
  return s;
}

describe('과일 자원', () => {
  it('새 마을은 과일 0, 창고 용량 제한을 받고 장터 기준 값은 100개에 120엽전', () => {
    expect(START_RES.fruit).toBe(0);
    expect(newVillage(NOV).profile.resources.fruit).toBe(0);
    expect(PRICES.find((p) => p.res === 'fruit')!.base).toBe(120);
  });

  it('예전 마을(과일 · 새 칸이 없는 JSON)도 읽힌다', () => {
    const s = cleanState({ profile: { resources: { rice: 5, wood: 1, stone: 0, cake: 0, coin: 3 }, marketSold: 9 }, buildings: [{ id: 'j', type: 'jar', recipe: 'nope' }], requests: [{ slot: 0, state: 'open', resident: 'rat', res: 'fruit', n: 3, item: 'durian' }] });
    expect(s.profile.resources.fruit).toBe(0);
    expect(s.profile.marketSideSold).toBe(0);
    expect(s.buildings[0].recipe).toBeUndefined();
    expect(s.requests[0].item).toBe('');
    const t = cleanState({ buildings: [{ id: 'j', type: 'jar', recipe: 'fruitjam' }, { id: 'm', type: 'mill', recipe: 'fruitjam' }] });
    expect(t.buildings.map((b) => b.recipe)).toEqual(['fruitjam', undefined]);
  });
});

describe('건물 제한 완화: 늘어난 만큼 비싸게', () => {
  it('예전 최대 개수를 넘는 것부터 앞 것의 1.3배씩 (논 9번째 × 1.3, 10번째 × 1.69)', () => {
    expect(CONST.grow_pct).toBe(130);
    expect([1, 8, 9, 10, 11].map((n) => costPct('paddy', n))).toEqual([100, 100, 130, 169, 219]);
    expect(buildCost('paddy', 8)).toEqual(buildCost('paddy'));
    expect(buildCost('paddy', 10)).toEqual({ rice: Math.floor((5 * 169) / 100), wood: Math.floor((10 * 169) / 100), stone: 0, coin: 0 });
    expect(buildCost('jar', 4)).toEqual({ rice: 0, wood: 130, stone: 78, coin: 65 });
    // 과수원 · 수박밭은 3개를 넘으면, 개수가 늘지 않은 건물은 오르지 않는다
    expect([costPct('orchard', 3), costPct('orchard', 4), costPct('house', 12), costPct('storage', 6)]).toEqual([100, 130, 100, 100]);
    expect(FREE_N.house).toBeUndefined();
  });

  it('짓기 · 업그레이드는 그 건물의 차례로 값을 낸다', () => {
    const s = town(NOV);
    for (let i = 0; i < 8; i++) put(s, 'paddy', i, 2, NOV);
    expect(nextCost(s, 'paddy')).toEqual(buildCost('paddy', 9));
    const r0 = s.profile.resources.rice;
    const w0 = s.profile.resources.wood;
    const ninth = build(s, 'paddy', 0, 3, NOV, id());
    expect([r0 - s.profile.resources.rice, w0 - s.profile.resources.wood]).toEqual([6, 13]);
    settle(s, NOV + HOUR);
    // 1번째 논과 9번째 논의 업그레이드 값
    const first = s.buildings.find((b) => b.type === 'paddy')!;
    expect(upCost(s, first)).toEqual(upgradeCost('paddy', 1));
    expect(upCost(s, ninth)).toEqual(upgradeCost('paddy', 1, 9));
    const c = upCost(s, ninth);
    const before = { ...s.profile.resources };
    upgrade(s, ninth.id, NOV + HOUR);
    expect([before.rice - s.profile.resources.rice, before.wood - s.profile.resources.wood]).toEqual([c.rice, c.wood]);
    // 업그레이드 엽전도 오른 값이 기준 (레벨 4 부터)
    expect(upgradeCost('paddy', 4, 9).coin).toBeGreaterThan(upgradeCost('paddy', 4).coin);
  });

  it('장식물 개수 · 소품 (번영도 0, 경험치 0, 마을 목표의 장식물에 세지 않는다)', () => {
    for (const t of ['straw', 'jangdok', 'firewood', 'laundry', 'coop', 'fruitbasket', 'tangerine'] as const) {
      expect([t, isProp(t), BUILDING[t].points, BUILDING[t].buildExp, BUILDING[t].cap]).toEqual([t, true, 0, 0, 400]);
    }
    expect([BUILDING.persimmon.coin, BUILDING.persimmon.points, BUILDING.persimmon.cap, BUILDING.persimmon.unlock]).toEqual([300, 4, 10, [7]]);
    expect([BUILDING.hut.coin, BUILDING.hut.points, BUILDING.hut.cap, BUILDING.hut.unlock]).toEqual([800, 6, 4, [10]]);
    const s = town(NOV);
    const p0 = prosperityOf(s);
    build(s, 'straw', 2, 2, NOV, id());
    expect(prosperityOf(s)).toBe(p0);
    s.profile.goal = 0;
    const g = goalStatus(s);
    if (g?.def.kind === 'deco') expect(g.have).toBe(0);
  });

  it('소품은 모두 합쳐 100개까지 (보관함에 든 것도 센다, 관리자는 제한 없음)', () => {
    expect(PROP_TOTAL).toBe(100);
    const s = town(NOV, 1e7);
    s.profile.landStage = 6;
    for (let i = 0; i < 99; i++) put(s, i % 2 ? 'straw' : 'jangdok', i % 18, 1 + Math.floor(i / 18), NOV);
    s.buildings[s.buildings.length - 1].state = 'stored';
    expect(propLeft(s)).toBe(1);
    build(s, 'firewood', 0, 12, NOV, id());
    expect(propLeft(s)).toBe(0);
    expect(canHaveMore(s, 'coop')).toBe(false);
    expect(why(() => build(s, 'coop', 1, 12, NOV, id()))).toBe('prop limit');
    // 소품이 아닌 장식물은 따로
    expect(canHaveMore(s, 'tree')).toBe(true);
    s.admin = true;
    expect(why(() => build(s, 'coop', 1, 12, NOV, id()))).toBe(null);
  });
});

describe('엽전 조정', () => {
  it('장터 하루 한도 · 업그레이드 엽전 35%', () => {
    expect(MARKET_LIMIT).toEqual([1000, 1500, 2000, 2400, 2800, 3400, 4000, 4600, 5200, 5800]);
    expect(CONST.up_coin_pct).toBe(35);
  });

  it('과일은 장터 한도와 따로 과일·물고기 한도(그날 장터 한도의 50%)를 쓴다', () => {
    const s = town(NOV);
    put(s, 'market', 4, 4, NOV);
    expect(limitOf(s, 'fruit')).toBe(500);
    expect(limitOf(s, 'rice')).toBe(1000);
    // 쌀로 일반 한도를 다 써도 과일은 팔 수 있다
    let n = 100000;
    while (sellCoins(s, 'rice', n, NOV) > 1000) n -= 100;
    sell(s, 'rice', n, NOV);
    const left = sellLeft(s, NOV, 'rice');
    expect(sellLeft(s, NOV, 'fruit')).toBe(500);
    let f = 1000;
    while (sellCoins(s, 'fruit', f, NOV) > 500) f -= 10;
    const got = sell(s, 'fruit', f, NOV);
    expect(s.profile.marketSideSold).toBe(got);
    expect(sellLeft(s, NOV, 'rice')).toBe(left);
    expect(sellLeft(s, NOV, 'fruit')).toBe(500 - got);
    expect(why(() => sell(s, 'fruit', 1000, NOV))).toBe('sell limit');
    // 다음 날은 두 한도 모두 처음부터
    const next = NOV + 24 * HOUR;
    sell(s, 'fruit', 50, next);
    expect(s.profile.marketSold).toBe(0);
    expect(sellLeft(s, next, 'rice')).toBe(1000);
  });
});

describe('과수원 · 수박밭', () => {
  it('과수원: 시간당 과일 20, 마을 레벨 7 부터', () => {
    expect([BUILDING.orchard.product, BUILDING.orchard.rate, BUILDING.melon.product, BUILDING.melon.rate]).toEqual(['fruit', 20, 'fruit', 30]);
    const s = town(NOV);
    s.profile.level = 6;
    expect(why(() => build(s, 'orchard', 2, 2, NOV, id()))).toBe('locked');
    s.profile.level = 7;
    const o = build(s, 'orchard', 2, 2, NOV, id());
    s.profile.resources.fruit = 0;
    const t = NOV + BUILDING.orchard.buildSec * SEC + 3 * HOUR;
    settle(s, t);
    expect(stored(s, o, t)).toBe(60);
    expect(harvest(s, [o.id], t).gained.fruit).toBe(60);
  });

  it('수박밭은 마지막 수확 뒤 6시간이 지나야 거둘 수 있다 (쌓이기는 그대로)', () => {
    const s = town(NOV);
    s.profile.resources.fruit = 0;
    const m = put(s, 'melon', 3, 3, NOV);
    const t5 = NOV + 5 * HOUR;
    expect(stored(s, m, t5)).toBe(150);
    expect([isRipe(m, t5), canHarvest(s, m, t5)]).toEqual([false, false]);
    const r = harvest(s, [m.id], t5);
    expect(r.gained).toEqual({});
    expect(s.profile.resources.fruit).toBe(0);
    const t6 = NOV + 6 * HOUR;
    expect(canHarvest(s, m, t6)).toBe(true);
    expect(harvest(s, [m.id], t6).gained.fruit).toBe(180);
    // 거둔 뒤에는 다시 6시간
    expect(canHarvest(s, m, t6 + 3 * HOUR)).toBe(false);
    expect(canHarvest(s, m, t6 + 6 * HOUR)).toBe(true);
    // 과수원은 익는 시간이 없다
    const o = put(s, 'orchard', 5, 5, NOV);
    expect(canHarvest(s, o, NOV + HOUR)).toBe(true);
  });

  it('익지 않은 수박은 보관 · 업그레이드로도 거두지 못한다 (보관 → 다시 놓기로 익는 시간을 건너뛰지 못하게)', () => {
    const s = town(NOV);
    s.profile.resources.fruit = 0;
    const m = put(s, 'melon', 3, 3, NOV);
    const t5 = NOV + 5 * HOUR;
    expect(stored(s, m, t5)).toBe(150);
    store(s, m.id, t5);
    expect(s.profile.resources.fruit).toBe(0);
    const m2 = put(s, 'melon', 5, 5, NOV);
    upgrade(s, m2.id, t5);
    expect(s.profile.resources.fruit).toBe(0);
  });
});

describe('장독대 레시피 고르기', () => {
  it('된장(떡 3 + 쌀 10) · 과일청(과일 20 + 떡 1), 둘 다 1시간에 특산품 1개. 고른 레시피는 건물에 남는다', () => {
    expect(recipeOf('jar')!.id).toBe('doenjang');
    expect(recipeOf('jar', 'fruitjam')).toMatchObject({ in1: 'fruit', n1: 20, in2: 'cake', n2: 1, out: 'jam', sec: 3600 });
    const s = town(NOV, 1000);
    const j = put(s, 'jar', 2, 2, NOV);
    const before = { ...s.profile.resources };
    craft(s, j.id, 2, NOV, 'fruitjam');
    expect(j.recipe).toBe('fruitjam');
    expect([before.fruit - s.profile.resources.fruit, before.cake - s.profile.resources.cake, before.rice - s.profile.resources.rice]).toEqual([40, 2, 0]);
    const done = NOV + 2 * HOUR;
    expect(harvest(s, [j.id], done).gained.jam).toBe(2);
    // 레시피를 주지 않으면 건물에 남은 것 (과일청)
    const b2 = { ...s.profile.resources };
    craft(s, j.id, 1, done);
    expect(b2.fruit - s.profile.resources.fruit).toBe(20);
    // 된장으로 바꾸기
    harvest(s, [j.id], done + HOUR);
    const b3 = { ...s.profile.resources };
    craft(s, j.id, 1, done + HOUR, 'doenjang');
    expect([j.recipe, b3.cake - s.profile.resources.cake, b3.rice - s.profile.resources.rice]).toEqual(['doenjang', 3, 10]);
    // 다른 건물의 레시피 · 모르는 레시피는 거절. 방앗간은 레시피를 적지 않는다
    harvest(s, [j.id], done + 2 * HOUR);
    expect(why(() => craft(s, j.id, 1, done + 2 * HOUR, 'cake'))).toBe('bad recipe');
    expect(why(() => craft(s, j.id, 1, done + 2 * HOUR, 'kimchi'))).toBe('bad recipe');
    const mill = put(s, 'mill', 4, 4, NOV);
    craft(s, mill.id, 1, done + 2 * HOUR);
    expect(mill.recipe).toBeUndefined();
  });

  it('village-action 의 craft 셋째 인자, JSON 을 거쳐도 그대로', () => {
    const s = town(NOV, 1000);
    const j = put(s, 'jar', 2, 2, NOV);
    const r = runAction(s, 'craft', [j.id, 1, 'fruitjam'], NOV, { newId: id });
    const back = cleanState(JSON.parse(JSON.stringify(r.state)));
    expect(back.buildings.find((b) => b.id === j.id)!.recipe).toBe('fruitjam');
    expect(() => runAction(s, 'craft', [j.id, 1, 3], NOV, { newId: id })).toThrow(new RuleError('bad input'));
  });
});

describe('귤 상자: 12월에만 (서버 날짜, 한국 시간)', () => {
  it('12월이 아니면 out of season, 이미 놓은 것은 그대로 남는다. 관리자는 언제나', () => {
    expect([kstMonth(NOV), kstMonth(DEC), kstMonth(Date.UTC(2026, 10, 30, 15)), kstMonth(Date.UTC(2026, 11, 31, 15))]).toEqual([11, 12, 12, 1]);
    const s = town(NOV);
    expect(why(() => build(s, 'tangerine', 2, 2, NOV, id()))).toBe('out of season');
    const box = build(s, 'tangerine', 2, 2, DEC, id());
    expect(box.state).toBe('done');
    const jan = Date.UTC(2027, 0, 5);
    settle(s, jan);
    expect(s.buildings.some((b) => b.id === box.id)).toBe(true);
    expect(why(() => build(s, 'tangerine', 3, 2, jan, id()))).toBe('out of season');
    const a = cloneState(s);
    a.admin = true;
    expect(build(a, 'tangerine', 3, 2, jan, id()).type).toBe('tangerine');
  });
});

describe('주민의 과일 부탁', () => {
  it('마을 레벨 7 부터. 과일 이름표가 있고, 좋아하는 과일이면 친밀도 50% 더', () => {
    const ids: ResidentId[] = ['rat', 'ox', 'tiger', 'monkey', 'dog', 'pig'];
    let fav = 0;
    let other = 0;
    for (let q = 1; q < 2000; q++) {
      const a = makeAsk(q, 10, ids);
      if (a.res !== 'fruit') {
        expect(a.item).toBe('');
        continue;
      }
      expect(a.item).not.toBe('');
      const base = 2 + (((q * 7919 + 4 * 104729 + 12345) % 1000003) % 3);
      if (isFavAsk(a)) {
        fav++;
        expect(a.aff).toBe(Math.floor((base * 150) / 100));
      } else {
        other++;
        expect(a.aff).toBe(base);
      }
    }
    expect(fav).toBeGreaterThan(0);
    expect(other).toBeGreaterThan(0);
    expect([RESIDENT.monkey.fruit, RESIDENT.dog.fruit, RESIDENT.pig.fruit, RESIDENT.tiger.fruit]).toEqual(['nectarine', 'melon', 'melon', 'gotgam']);
  });

  it('들어주면 과일을 내고, 친밀도는 부탁에 적힌 만큼 오른다', () => {
    const s = town(NOV, 1000);
    put(s, 'house', 0, 0, NOV);
    settle(s, NOV);
    const q = s.requests[0];
    Object.assign(q, { state: 'open', resident: 'rat', res: 'fruit', n: 30, coin: 10, exp: 5, aff: 6, item: 'grape' });
    expect(isFavAsk(q)).toBe(true);
    requestDone(s, q.slot, NOV, id());
    expect(s.profile.resources.fruit).toBe(970);
    expect(s.residents[0].affinity).toBe(6);
  });
});
