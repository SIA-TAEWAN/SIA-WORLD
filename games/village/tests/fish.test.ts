import { describe, expect, it } from 'vitest';
import { CONST, FISH, NO_SEORI, PRICES, SIDE_MARKET, fishOf } from '../src/data/balance';
import { BUILDING, isReward, type BuildingType } from '../src/data/buildings';
import { ASKS, FISH_LOVER } from '../src/data/residents';
import {
  RuleError, canHaveMore, canMakeRes, cleanState, feast, fishCast, fishEnergy, fishMax, fishReel, isAngler, isFavAsk, makeAsk, newVillage, settle, storageCap, type Building, type VillageState,
} from '../src/game/rules';
import { hideCast, runAction } from '../../../supabase/functions/_shared/village/action.ts';

/** PRD-fruit-seori 5장 (163): 호수와 낚시 */
const HOUR = 3600_000;
const MIN = 60_000;
/** 2026-11-15 12:00 KST (12월이 아니다) */
const T = Date.UTC(2026, 10, 15, 3);
/** 2026-12-15 12:00 KST */
const DEC = Date.UTC(2026, 11, 15, 3);
let seq = 0;
const ids = () => `f${++seq}`;
const why = (fn: () => unknown) => {
  try {
    fn();
  } catch (e) {
    if (e instanceof RuleError) return e.message;
    throw e;
  }
  return null;
};
function put(s: VillageState, type: BuildingType, x: number, y: number, id = ids()): Building {
  const b: Building = { id, type, level: 1, x, y, state: 'done', finishAt: null, startAt: null, collectedAt: T - HOUR, jobN: 0, banked: 0, accFrom: 0 };
  s.buildings.push(b);
  return b;
}
/** 호수 하나가 있는 레벨 12 마을 */
function village(at = T): { s: VillageState; lake: Building } {
  const s = newVillage(at - 2 * HOUR);
  s.profile.level = 12;
  s.profile.landStage = 6;
  s.buildings[0].level = 5;
  const lake = put(s, 'lake', 2, 2, 'lake');
  return { s, lake };
}
/** roll 로 정한 물고기를 던지고 dt 뒤에 서버가 받는다 (오가는 시간 lag) */
function catchOne(s: VillageState, lake: string, roll: number, at: number, bite = 2000, dt = bite + 100, lag = 100) {
  fishCast(s, lake, at, roll, bite);
  return fishReel(s, dt, at + dt + lag, ids);
}

describe('호수와 낚시 (163)', () => {
  it('자원 · 장터 · 서리 · 호수 건물', () => {
    expect(PRICES.find((p) => p.res === 'fish')?.base).toBe(150);
    expect(SIDE_MARKET).toEqual(['fruit', 'fish']);
    expect(NO_SEORI).toContain('fish');
    const d = BUILDING.lake;
    expect([d.kind, d.w, d.h, d.wood, d.stone, d.coin, d.buildSec, d.points, d.unlock]).toEqual(['deco', 2, 2, 100, 200, 2000, 1800, 10, [12, 20]]);
    expect(isReward('prize_angler') && isReward('prize_lantern')).toBe(true);
    const { s } = village();
    s.buildings = s.buildings.filter((b) => b.type !== 'lake');
    s.profile.level = 11;
    expect(canHaveMore(s, 'lake')).toBe(false);
    s.profile.level = 12;
    expect(canHaveMore(s, 'lake')).toBe(true);
  });

  it('잡히는 물고기: 확률표 · 12월엔 빙어가 붕어 몫 20%p', () => {
    const count = (month: number) => {
      const n: Record<string, number> = {};
      for (let r = 0; r < 100; r++) n[fishOf(r, month)] = (n[fishOf(r, month)] ?? 0) + 1;
      return n;
    };
    expect(count(11)).toEqual({ crucian: 60, carp: 25, catfish: 10, goldfish: 4, scale: 1 });
    expect(count(12)).toEqual({ crucian: 40, carp: 25, catfish: 10, goldfish: 4, smelt: 20, scale: 1 });
    expect(FISH.map((f) => f.name)).toEqual(['붕어', '잉어', '메기', '금붕어', '빙어', '용왕의 비늘']);
    // 서버 날짜로: 12월에 던지면 빙어 몫이 있다
    const { s, lake } = village(DEC);
    fishCast(s, lake.id, DEC, 50, 1000);
    expect(s.profile.fishCast?.fish).toBe('smelt');
  });

  it('기력: 최대 10 · 30분마다 1 · 던질 때 1 (놓쳐도) · 호수 둘이면 15', () => {
    const { s, lake } = village();
    expect(fishEnergy(s, T)).toEqual({ n: 10, max: 10, next: 0 });
    for (let i = 0; i < 10; i++) catchOne(s, lake.id, 0, T + i * 10_000, 1000, 0);
    expect(fishEnergy(s, T + 100_000).n).toBe(0);
    expect(why(() => fishCast(s, lake.id, T + 100_000, 0, 1000))).toBe('no energy');
    // 가득했을 때 처음 쓴 시각(T)부터 30분마다 1
    expect(fishEnergy(s, T + 30 * MIN - 1).n).toBe(0);
    expect(fishEnergy(s, T + 30 * MIN).n).toBe(1);
    expect(fishEnergy(s, T + 30 * MIN).next).toBe(T + 60 * MIN);
    fishCast(s, lake.id, T + 45 * MIN, 0, 1000);
    // 쓰고 나도 남은 몫(15분)은 이어진다
    expect(fishEnergy(s, T + 60 * MIN).n).toBe(1);
    expect(fishEnergy(s, T + 10 * HOUR)).toEqual({ n: 10, max: 10, next: 0 });
    put(s, 'lake', 6, 2);
    expect(fishMax(s)).toBe(15);
    expect(fishEnergy(s, T + 20 * HOUR).n).toBe(15);
    // 가득한 동안 두 번째 호수가 다 지어지면: 묵은 시각으로 한꺼번에 차지 않고 그때부터 30분마다 1 (163 검토)
    const v = village().s;
    v.buildings.push({ id: 'lake2', type: 'lake', level: 1, x: 6, y: 2, state: 'building', finishAt: T + 5 * HOUR, startAt: T + 4 * HOUR, collectedAt: T + 4 * HOUR, jobN: 0, banked: 0, accFrom: 0 });
    settle(v, T + 4 * HOUR);
    expect(fishEnergy(v, T + 4 * HOUR)).toEqual({ n: 10, max: 10, next: 0 });
    settle(v, T + 6 * HOUR);
    expect(fishEnergy(v, T + 6 * HOUR).n).toBe(10);
    expect(fishEnergy(v, T + 6 * HOUR + 30 * MIN).n).toBe(11);
    expect(fishEnergy(v, T + 6 * HOUR + 3 * HOUR)).toMatchObject({ n: 15, max: 15 });
    // 관리자는 기력을 쓰지 않는다
    const a = village().s;
    a.admin = true;
    a.profile.fishN = 0;
    a.profile.fishAt = T;
    expect(why(() => fishCast(a, 'lake', T, 0, 1000))).toBe(null);
    expect(a.profile.fishN).toBe(0);
  });

  it('챔질: 기기가 잰 dt 가 입질 뒤 0.6초 안 (희귀는 0.4초). 서버 시각은 말이 되는지만 (dt 보다 0.2초 넘게 이르면 · 허용 + 6초를 넘으면 놓친다)', () => {
    const { s, lake } = village();
    const at = T;
    const at2 = (k: number) => at + k * MIN;
    // 붕어(roll 0): 입질 2초
    expect(catchOne(s, lake.id, 0, at2(1), 2000, 2000, 0).ok).toBe(true);
    expect(catchOne(s, lake.id, 0, at2(2), 2000, 2600, 300).ok).toBe(true);
    expect(catchOne(s, lake.id, 0, at2(3), 2000, 2601, 0).ok).toBe(false);
    expect(catchOne(s, lake.id, 0, at2(4), 2000, 1999, 0).ok).toBe(false);
    // 서버 시각: 기기가 잰 것보다 0.2초 넘게 빨리 올 수 없다 · 허용 + 6초 안 (콜드 스타트 · 충돌 재시도) (휴대폰의 느린 오가는 시간은 괜찮다)
    fishCast(s, lake.id, at2(5), 0, 2000);
    expect(fishReel(s, 2300, at2(5) + 2099, ids).ok).toBe(false); // late 99 < 300 − 200
    fishCast(s, lake.id, at2(11), 0, 2000);
    expect(fishReel(s, 2300, at2(11) + 2100, ids).ok).toBe(true); // late 100 = 300 − 200
    fishCast(s, lake.id, at2(6), 0, 2000);
    expect(fishReel(s, 2100, at2(6) + 2000 + 600 + 6000, ids).ok).toBe(true);
    fishCast(s, lake.id, at2(7), 0, 2000);
    expect(fishReel(s, 2100, at2(7) + 2000 + 600 + 6001, ids).ok).toBe(false);
    // 제때 누른 것은 오가는 시간이 1초여도 잡힌다
    s.profile.fishN = CONST.fish_energy;
    s.profile.fishAt = at2(12);
    expect(catchOne(s, lake.id, 0, at2(12), 2000, 2300, 1000).ok).toBe(true);
    // 금붕어(roll 95): 0.4초
    expect(catchOne(s, lake.id, 95, at2(8), 3000, 3400, 0)).toMatchObject({ ok: true, fish: 'goldfish', n: 5 });
    expect(catchOne(s, lake.id, 95, at2(9), 3000, 3401, 0).ok).toBe(false);
    // 찌가 없으면
    expect(why(() => fishReel(s, 1000, at2(10), ids))).toBe('no cast');
    // 성공이든 아니든 찌는 거둔다
    expect(s.profile.fishCast).toBe(null);
  });

  it('잡은 만큼 물고기 · 도감 · 창고 가득', () => {
    const { s, lake } = village();
    expect(catchOne(s, lake.id, 0, T)).toMatchObject({ ok: true, fish: 'crucian', n: 1, dexNew: true });
    expect(catchOne(s, lake.id, 70, T + MIN)).toMatchObject({ fish: 'carp', n: 3, dexNew: true });
    expect(catchOne(s, lake.id, 0, T + 2 * MIN)).toMatchObject({ n: 1, dexNew: false });
    expect(catchOne(s, lake.id, 90, T + 3 * MIN)).toMatchObject({ fish: 'catfish', n: 5 });
    expect(s.profile.resources.fish).toBe(10);
    expect(s.profile.fishDex).toEqual(['crucian', 'carp', 'catfish']);
    // 창고가 가득하면 던질 수 없다 · 거의 가득이면 들어갈 만큼만
    s.profile.resources.fish = storageCap(s);
    expect(why(() => fishCast(s, lake.id, T + 4 * MIN, 0, 1000))).toBe('storage full');
    s.profile.resources.fish = storageCap(s) - 2;
    expect(catchOne(s, lake.id, 90, T + 5 * MIN).n).toBe(2);
    // 짓는 중인 호수 · 없는 호수
    const b = put(s, 'lake', 6, 2);
    b.state = 'building';
    b.finishAt = T + HOUR;
    s.profile.resources.fish = 0;
    expect(why(() => fishCast(s, b.id, T + 6 * MIN, 0, 1000))).toBe('not ready');
    expect(why(() => fishCast(s, 'nope', T + 6 * MIN, 0, 1000))).toBe('no building');
    expect(why(() => fishCast(s, s.buildings[0].id, T + 6 * MIN, 0, 1000))).toBe('no building');
  });

  it('용왕의 비늘: 처음엔 용궁 석등(하나만) · 도감을 다 채우면 강태공 + 낚시꾼 허수아비', () => {
    const { s, lake } = village(DEC);
    const r1 = catchOne(s, lake.id, 99, DEC, 2000, 2300, 0);
    expect(r1).toMatchObject({ ok: true, fish: 'scale', n: 0, dexNew: true, angler: false });
    expect(r1.gifts).toHaveLength(1);
    expect(s.buildings.find((b) => b.id === r1.gifts[0])).toMatchObject({ type: 'prize_lantern', state: 'stored' });
    const r2 = catchOne(s, lake.id, 99, DEC + MIN, 2000, 2300, 0);
    expect(r2).toMatchObject({ ok: true, n: CONST.fish_scale_again, gifts: [], dexNew: false });
    for (const [roll, i] of [[0, 2], [70, 3], [90, 4], [95, 5]] as const) catchOne(s, lake.id, roll, DEC + i * MIN, 2000, 2300, 0);
    expect(isAngler(s.profile.fishDex.length)).toBe(false);
    const last = catchOne(s, lake.id, 50, DEC + 6 * MIN, 2000, 2300, 0);
    expect(last).toMatchObject({ fish: 'smelt', n: 2, dexNew: true, angler: true });
    expect(s.buildings.find((b) => b.id === last.gifts[0])?.type).toBe('prize_angler');
    expect(s.profile.fishDex).toEqual(FISH.map((f) => f.id));
    expect(isAngler(s.profile.fishDex.length)).toBe(true);
    expect(s.buildings.filter((b) => b.type === 'prize_lantern' || b.type === 'prize_angler')).toHaveLength(2);
  });

  it('물고기 부탁은 마을 레벨 12부터 · 야옹이는 친밀도 +50%', () => {
    expect(ASKS.find((a) => a.res === 'fish')?.from).toBe(12);
    expect(FISH_LOVER).toBe('cat');
    let cat: ReturnType<typeof makeAsk> | null = null;
    let other: ReturnType<typeof makeAsk> | null = null;
    // 서 있는 호수가 없으면 물고기 부탁 대신 보통 부탁 (8×8 마을에는 호수 자리가 없다)
    let fish = 0;
    for (let seq = 0; seq < 400; seq++) {
      if (makeAsk(seq, 20, ['cat', 'rat'], 0, () => true).res === 'fish') fish++;
      expect(makeAsk(seq, 20, ['cat', 'rat'], 0, (r) => r !== 'fish').res).not.toBe('fish');
    }
    expect(fish).toBeGreaterThan(0);
    const { s: v } = village();
    expect(canMakeRes(v, 'fish')).toBe(true);
    v.buildings.find((b) => b.type === 'lake')!.state = 'stored';
    expect(canMakeRes(v, 'fish')).toBe(false);
    for (let seq = 0; seq < 400 && (!cat || !other); seq++) {
      const low = makeAsk(seq, 11, ['cat', 'rat']);
      expect(low.res).not.toBe('fish');
      const q = makeAsk(seq, 12, ['cat', 'rat']);
      if (q.res !== 'fish') continue;
      if (q.resident === 'cat') cat ??= q;
      else other ??= q;
    }
    expect(cat && other).toBeTruthy();
    expect(isFavAsk(cat!)).toBe(true);
    expect(isFavAsk(other!)).toBe(false);
    // 같은 번호 · 레벨이면 친밀도 기본값은 2 ~ 4: 고양이는 1.5배 (버림)
    expect(cat!.aff).toBeGreaterThanOrEqual(3);
    expect(other!.aff).toBeLessThanOrEqual(4);
  });

  it('잔치: 물고기 20개를 더 내면 +5%p', () => {
    const { s } = village();
    put(s, 'feast', 6, 6);
    s.profile.resources.cake = 200;
    s.profile.resources.fish = 19;
    expect(why(() => feast(cloneOf(s), T, true))).toBe('not enough');
    s.profile.resources.fish = 30;
    const a = cloneOf(s);
    feast(a, T, true);
    expect([a.profile.feastPct, a.profile.resources.fish, a.profile.resources.cake]).toEqual([CONST.feast_pct + CONST.feast_fish_pct, 10, 200 - CONST.feast_cake]);
    const b = cloneOf(s);
    feast(b, T);
    expect([b.profile.feastPct, b.profile.resources.fish]).toEqual([CONST.feast_pct, 30]);
  });

  it('서버 동작: fish_cast 는 서버의 roll · bite 로, 답에서는 물고기를 숨긴다. fish_reel · feast(true)', () => {
    const { s, lake } = village();
    settle(s, T);
    const ctx = { newId: ids, roll: 70, bite: 1500 };
    const c = runAction(s, 'fish_cast', [lake.id], T, ctx);
    expect(c.out).toEqual({ cast: { bite: 1500 } });
    expect(c.state.profile.fishCast).toEqual({ lake: lake.id, at: T, bite: 1500, fish: 'carp' });
    // 저장된 모양(JSON)을 다시 읽어도 같다 · 숨기면 물고기만 빠진다
    const json = JSON.parse(JSON.stringify(c.state));
    expect(cleanState(json).profile.fishCast).toEqual(c.state.profile.fishCast);
    hideCast(json);
    expect(json.profile.fishCast).toEqual({ lake: lake.id, at: T, bite: 1500, fish: '' });
    expect(cleanState(json).profile.fishCast?.fish).toBe('');
    expect(() => runAction(s, 'fish_cast', [lake.id], T, { newId: ids })).toThrow(RuleError);
    const r = runAction(c.state, 'fish_reel', [1600], T + 1700, ctx);
    expect(r.out.fish).toMatchObject({ ok: true, fish: 'carp', n: 3 });
    expect(() => runAction(c.state, 'fish_reel', [-1], T + 1700, ctx)).toThrow('bad input');
    expect(() => runAction(c.state, 'fish_reel', [1.5], T + 1700, ctx)).toThrow('bad input');
    // 처음 상태(163 전)의 JSON: 기력은 가득, 도감 · 찌 없음
    const old = cleanState({ profile: { level: 3 } });
    expect([old.profile.fishN, old.profile.fishAt, old.profile.fishDex, old.profile.fishCast, old.profile.resources.fish]).toEqual([10, 0, [], null, 0]);
  });
});

function cloneOf(s: VillageState): VillageState {
  return cleanState(JSON.parse(JSON.stringify(s)));
}
