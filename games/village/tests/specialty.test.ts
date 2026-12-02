import { describe, expect, it } from 'vitest';
import { CAPPED, CONST, MASTER_TITLE, PRICES, SPECIALTIES, kstDay, popularOf, pricePct, tablePct } from '../src/data/balance';
import { BUILDING, FREE_N, RECIPES, SPECIALTY_SHOPS, type BuildingType } from '../src/data/buildings';
import { RESIDENT_IDS, SPEC_FAV } from '../src/data/residents';
import { CONST as C } from '../src/data/balance';
import {
  RuleError, build, canMakeRes, charcoalFor, isExtra, cleanState, craft, feast, harvest, isFavAsk, isMaster, makeAsk, newVillage, seoriTake, sellCoins, tableKinds, upCost, upgrade, payOf,
  type Building, type VillageState,
} from '../src/game/rules';
import { runAction } from '../../../supabase/functions/_shared/village/action.ts';

/** PRD-fruit-seori 6장 (163): 특산품 여러 가지 */
const HOUR = 3600_000;
/** 2026-11-15 12:00 KST */
const T = Date.UTC(2026, 10, 15, 3);
let seq = 0;
const ids = () => `s${++seq}`;
const why = (fn: () => unknown) => {
  try {
    fn();
  } catch (e) {
    if (e instanceof RuleError) return e.message;
    throw e;
  }
  return null;
};
function put(s: VillageState, type: BuildingType, x: number, y: number, level = 1): Building {
  const b: Building = { id: ids(), type, level, x, y, state: 'done', finishAt: null, startAt: null, collectedAt: T - HOUR, jobN: 0, banked: 0, accFrom: 0 };
  s.buildings.push(b);
  return b;
}
function town(level = 24): VillageState {
  const s = newVillage(T - 2 * HOUR);
  s.profile.level = level;
  s.profile.landStage = 6;
  s.buildings[0].level = 10;
  for (const k of Object.keys(s.profile.resources) as (keyof typeof s.profile.resources)[]) s.profile.resources[k] = 5000;
  return s;
}

describe('특산품 일곱 가지', () => {
  it('된장은 예전 special (이름만 바뀜), 새 여섯은 창고 제한 없음 · 값은 기준표대로', () => {
    expect(SPECIALTIES).toEqual(['special', 'jam', 'charcoal', 'gulbi', 'makgeolli', 'pottery', 'yakgwa']);
    for (const k of SPECIALTIES) expect(CAPPED).not.toContain(k);
    const base = Object.fromEntries(PRICES.map((p) => [p.res, p.base]));
    expect(SPECIALTIES.map((k) => base[k])).toEqual([4000, 5000, 5000, 4000, 5000, 9000, 6000]);
    // 시세 자리(idx)는 모두 다르다
    expect(new Set(PRICES.map((p) => p.idx)).size).toBe(PRICES.length);
  });

  it('레시피: 과일청은 jam, 공방 다섯은 하나씩', () => {
    const out = Object.fromEntries(RECIPES.map((r) => [r.id, [r.type, r.out, r.sec]]));
    expect(out.fruitjam).toEqual(['jar', 'jam', 3600]);
    expect(out.charcoal).toEqual(['kiln', 'charcoal', 3600]);
    expect(out.gulbi).toEqual(['drying', 'gulbi', 3600]);
    expect(out.makgeolli).toEqual(['brewery', 'makgeolli', 3600]);
    expect(out.pottery).toEqual(['potter', 'pottery', 7200]);
    expect(out.yakgwa).toEqual(['hangwa', 'yakgwa', 5400]);
    expect(SPECIALTY_SHOPS.map((t) => [t, BUILDING[t].unlock, FREE_N[t]])).toEqual([
      ['kiln', [11, 15, 20], 3], ['drying', [13, 19], 2], ['brewery', [14, 20], 2], ['potter', [16, 22], 2], ['hangwa', [18, 24], 2],
    ]);
  });

  it('덕장은 서 있는 호수가 있어야 지을 수 있다', () => {
    const s = town();
    expect(why(() => build(s, 'drying', 3, 3, T, ids()))).toBe('need lake');
    put(s, 'lake', 6, 6);
    expect(build(s, 'drying', 3, 3, T, ids()).type).toBe('drying');
  });

  it('만들어 거두면 도감에 남고, 일곱 가지를 다 채우면 명인의 장터 가판 하나 (칭호 팔도 명인)', () => {
    const s = town();
    const at = (t: BuildingType, r?: string) => {
      const b = put(s, t, 2 + (s.buildings.length % 8), 2 + Math.floor(s.buildings.length / 8));
      craft(s, b.id, 1, T, r);
      return b;
    };
    const shops = [at('jar', 'doenjang'), at('jar', 'fruitjam'), at('kiln'), at('drying'), at('brewery'), at('potter')];
    const done = T + 3 * HOUR;
    const r1 = harvest(s, shops.map((b) => b.id), done, ids);
    expect(s.profile.specDex).toEqual(['special', 'jam', 'charcoal', 'gulbi', 'makgeolli', 'pottery']);
    expect(r1.master).toBeNull();
    const hg = at('hangwa');
    const r2 = harvest(s, [hg.id], done, ids);
    expect(isMaster(s.profile.specDex.length)).toBe(true);
    expect(MASTER_TITLE).toBe('팔도 명인');
    expect(r2.master).not.toBeNull();
    expect(s.buildings.find((b) => b.id === r2.master)).toMatchObject({ type: 'prize_stall', state: 'stored' });
    // 두 번 받지 않는다
    craft(s, hg.id, 1, done);
    expect(harvest(s, [hg.id], done + 2 * HOUR, ids).master).toBeNull();
    // 서버 JSON 으로 오가도 도감은 그대로 (모르는 이름은 버린다)
    expect(cleanState(JSON.parse(JSON.stringify({ ...s, profile: { ...s.profile, specDex: ['jam', 'bogus', 'special'] } }))).profile.specDex).toEqual(['special', 'jam']);
  });

  it('서리는 새 특산품도 가져간다 (한 번에 1개)', () => {
    const s = town();
    const b = put(s, 'potter', 3, 3);
    craft(s, b.id, 2, T);
    expect(seoriTake(s, b, T + 9 * HOUR)).toEqual({ res: 'pottery', n: 1 });
  });
});

describe('오늘의 인기 특산품', () => {
  it('날짜로만 정해지고 (잠긴 것도 된다) 장터 값 +30%', () => {
    const days = Array.from({ length: 70 }, (_, i) => popularOf(20000 + i));
    for (const k of SPECIALTIES) expect(days).toContain(k);
    expect(popularOf(20005)).toBe(popularOf(20005));
    const s = town();
    const day = kstDay(T);
    const hot = popularOf(day);
    const cold = SPECIALTIES.find((k) => k !== hot)!;
    const raw = (res: string) => {
      const p = PRICES.find((v) => v.res === res)!;
      return Math.floor((10 * p.base * pricePct(day, p.idx) * 100) / 1000000);
    };
    expect(sellCoins(s, hot, 10, T)).toBe(Math.floor((raw(hot) * 130) / 100));
    expect(sellCoins(s, cold, 10, T)).toBe(raw(cold));
  });
});

describe('잔치 상차림 · 좋아하는 특산품 · 숯', () => {
  it('상차림: 가진 종류마다 1개씩, 3 · 5 · 7가지 → +5 · 10 · 15 %p, 물고기와 더해진다', () => {
    expect([2, 3, 4, 5, 6, 7].map(tablePct)).toEqual([0, 5, 5, 10, 10, 15]);
    const s = town();
    const f = put(s, 'feast', 4, 4);
    for (const k of SPECIALTIES) s.profile.resources[k] = 0;
    s.profile.resources.jam = 2;
    s.profile.resources.gulbi = 1;
    expect(why(() => feast(s, T, false, true))).toBe('not enough');
    s.profile.resources.pottery = 3;
    expect(tableKinds(s)).toEqual(['jam', 'gulbi', 'pottery']);
    feast(s, T, true, true);
    expect(s.profile.feastPct).toBe(CONST.feast_pct + CONST.feast_pct_per * (f.level - 1) + CONST.feast_fish_pct + 5);
    expect([s.profile.resources.jam, s.profile.resources.gulbi, s.profile.resources.pottery]).toEqual([1, 0, 2]);
  });

  it('상차림은 닿은 단계만큼만, 장터 값이 싼 것부터 낸다 (4가지 → 3가지, 6가지 → 5가지)', () => {
    const s = town();
    put(s, 'feast', 4, 4);
    for (const k of SPECIALTIES) s.profile.resources[k] = 1;
    s.profile.resources.makgeolli = 0;
    s.profile.resources.yakgwa = 0;
    s.profile.resources.charcoal = 0;
    // 된장 4000 · 과일청 5000 · 굴비 4000 · 도자기 9000 → 싼 셋
    expect(tableKinds(s)).toEqual(['special', 'jam', 'gulbi']);
    s.profile.resources.makgeolli = 1;
    s.profile.resources.yakgwa = 1;
    // 여섯 가지 → 다섯: 도자기(9000)는 남는다
    expect(tableKinds(s)).toEqual(['special', 'jam', 'gulbi', 'makgeolli', 'yakgwa']);
    feast(s, T, false, true);
    expect(SPECIALTIES.map((k) => s.profile.resources[k])).toEqual(SPECIALTIES.map((k) => (k === 'pottery' ? 1 : 0)));
  });

  it('레벨 14부터 주민이 좋아하는 특산품을 부탁하고, 들어주면 친밀도 + 50%', () => {
    expect(RESIDENT_IDS.every((id) => SPEC_FAV[id])).toBe(true);
    const seen = new Set<string>();
    for (let q = 1; q < 400; q++) {
      const a = makeAsk(q, 13, ['rat']);
      expect(['jam', 'yakgwa']).not.toContain(a.res);
      const b = makeAsk(q, 20, ['rat', 'ox']);
      if (b.res === 'yakgwa' || b.res === 'makgeolli') {
        seen.add(b.res);
        expect(b.res).toBe(SPEC_FAV[b.resident as 'rat' | 'ox']);
        expect(isFavAsk(b)).toBe(true);
      }
    }
    expect([...seen].sort()).toEqual(['makgeolli', 'yakgwa']);
    // 만들 수 없는 특산품은 부탁하지 않는다 (보통 부탁으로)
    for (let q = 1; q < 400; q++) {
      const b = makeAsk(q, 20, ['rat', 'ox'], 0, (res) => res === 'makgeolli');
      expect(['yakgwa', 'jam', 'gulbi', 'pottery', 'charcoal']).not.toContain(b.res);
    }
    const v = town();
    expect(canMakeRes(v, 'yakgwa')).toBe(false);
    put(v, 'hangwa', 3, 3);
    expect([canMakeRes(v, 'yakgwa'), canMakeRes(v, 'jam')]).toEqual([true, false]);
    put(v, 'jar', 4, 3);
    expect([canMakeRes(v, 'special'), canMakeRes(v, 'jam')]).toEqual([true, true]);
    // 된장 부탁(레벨 8부터)은 스르르 · 꼬꼬댁이면 좋아하는 것
    expect(isFavAsk({ resident: 'snake', res: 'special', item: '' })).toBe(true);
    expect(isFavAsk({ resident: 'rat', res: 'special', item: '' })).toBe(false);
  });

  it('숯: 가마터 · 한과방 · 양조장을 레벨 6 이상으로 올릴 때 숯 1개 = 엽전 50닢, 가진 만큼', () => {
    const s = town();
    const hall = s.buildings[0];
    hall.level = 10;
    const pt = put(s, 'potter', 3, 3, 4);
    expect(charcoalFor(s, pt)).toBe(0);
    pt.level = 5;
    s.profile.resources.charcoal = 3;
    expect(charcoalFor(s, pt)).toBe(3);
    const coin = s.profile.resources.coin;
    const need = payOf(s, upCost(s, pt)).coin;
    upgrade(s, pt.id, T, true);
    expect(s.profile.resources.charcoal).toBe(0);
    expect(coin - s.profile.resources.coin).toBe(need - 150);
    // 숯가마 같은 다른 건물은 숯으로 낼 수 없다
    const kl = put(s, 'kiln', 4, 3, 5);
    s.profile.resources.charcoal = 10;
    expect(charcoalFor(s, kl)).toBe(0);
    // 끄면 쓰지 않는다
    const br = put(s, 'brewery', 5, 3, 5);
    upgrade(s, br.id, T, false);
    expect(s.profile.resources.charcoal).toBe(10);
  });

  it('village-action: upgrade [id, true] 는 숯을 쓴다', () => {
    const s = town();
    const pt = put(s, 'potter', 3, 3, 5);
    s.profile.resources.charcoal = 2;
    const r = runAction(s, 'upgrade', [pt.id, true], T, { newId: ids });
    expect(r.state.profile.resources.charcoal).toBe(0);
  });
});

describe('수확 경험치 (163 속도 맞추기)', () => {
  it('예전 최대 개수(FREE_N)를 넘는 생산 건물은 수확 경험치를 extra_exp_pct % 만', () => {
    const s = town();
    const fields = Array.from({ length: 9 }, (_, i) => put(s, 'paddy', 2 + i, 2));
    expect(fields.map((b) => isExtra(s, b))).toEqual([false, false, false, false, false, false, false, false, true]);
    const at = T + 10 * HOUR;
    const one = (b: Building) => {
      const v = structuredClone(s);
      return harvest(v, [b.id], at).exp;
    };
    const a = one(fields[0]);
    const z = one(fields[8]);
    expect(a).toBeGreaterThan(0);
    expect(z).toBeLessThan(a);
    const h = harvest(structuredClone(s), [fields[8].id], at);
    const have = h.per[fields[8].id] + h.lost;
    expect(z).toBe(Math.floor((have * C.extra_exp_pct) / (100 * C.harvest_exp_div)));
    expect(a).toBe(Math.floor(have / C.harvest_exp_div));
  });
});
