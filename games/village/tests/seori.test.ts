import { describe, expect, it } from 'vitest';
import { CONST, RES_IDS, SEORI_CAP, kstDay, seoriCap, seoriTitle } from '../src/data/balance';
import { BUILDINGS, RECIPES, SEORI_GUARDS, canSeoriType, type BuildingType } from '../src/data/buildings';
import {
  RuleError, cleanState, cloneState, newVillage, raidedToday, seori, seoriChance, seoriLeft, seoriLook, seoriTake, settle, storageCap, stored, type Building, type VillageState,
} from '../src/game/rules';
import { runAction } from '../../../supabase/functions/_shared/village/action.ts';

/** PRD-fruit-seori 2장 (163): 서리 */
const HOUR = 3600_000;
/** 2026-12-15 12:00 KST */
const T = Date.UTC(2026, 11, 15, 3);
const ME = '00000000-0000-4000-8000-0000000000a1';
const YOU = '00000000-0000-4000-8000-0000000000b2';
const THEM = ['c1', 'c2', 'c3'].map((x) => `00000000-0000-4000-8000-0000000000${x}`);
let seq = 0;
const why = (fn: () => unknown) => {
  try {
    fn();
  } catch (e) {
    if (e instanceof RuleError) return e.message;
    throw e;
  }
  return null;
};
function put(s: VillageState, type: BuildingType, x: number, y: number, at: number, level = 1, id = `s${++seq}`): Building {
  const b: Building = { id, type, level, x, y, state: 'done', finishAt: null, startAt: null, collectedAt: at, jobN: 0, banked: 0, accFrom: 0 };
  s.buildings.push(b);
  return b;
}
/** 서리하는 마을 (엽전 넉넉) */
function raider(): VillageState {
  const s = newVillage(T - 30 * HOUR);
  s.nickname = '서리꾼';
  s.profile.level = 10;
  s.profile.resources.coin = 500;
  return s;
}
/** 서리당하는 마을: 레벨 10, 12시간 쌓인 논 · 다 만든 떡 · 익은 수박밭 · 덜 익은 수박밭 · 장독대 */
function victim() {
  const v = newVillage(T - 30 * HOUR);
  v.nickname = '주인';
  v.profile.level = 10;
  v.profile.landStage = 6;
  v.buildings[0].level = 10;
  v.profile.resources.coin = 100;
  const paddy = put(v, 'paddy', 2, 2, T - 12 * HOUR, 5, 'paddy');
  const mill = put(v, 'mill', 4, 2, T - 3 * HOUR, 1, 'mill');
  Object.assign(mill, { state: 'working', jobN: 30, startAt: T - 3 * HOUR, finishAt: T - HOUR });
  const ripe = put(v, 'melon', 6, 2, T - 7 * HOUR, 3, 'ripe');
  const green = put(v, 'melon', 8, 2, T - 2 * HOUR, 3, 'green');
  const jar = put(v, 'jar', 10, 2, T - 3 * HOUR, 1, 'jar');
  Object.assign(jar, { state: 'working', jobN: 4, startAt: T - 3 * HOUR, finishAt: T - HOUR, recipe: 'fruitjam' });
  const small = put(v, 'lumber', 12, 2, T - 60_000, 1, 'small');
  return { v, paddy, mill, ripe, green, jar, small };
}

describe('서리 (163)', () => {
  it('서리할 수 있는 건물은 건물 표에서 정해진다: 생산 건물 · 레시피가 있는 가공 건물 전부 (새 가공 건물도 레시피만 넣으면)', () => {
    const can = BUILDINGS.filter((d) => canSeoriType(d.id)).map((d) => d.id).sort();
    const want = [...new Set([...BUILDINGS.filter((d) => d.product).map((d) => d.id), ...RECIPES.map((r) => r.type)])].sort();
    expect(can).toEqual(want);
    expect(can).toEqual(expect.arrayContaining(['paddy', 'lumber', 'quarry', 'orchard', 'melon', 'mill', 'jar']));
    for (const d of ['house', 'storage', 'market', 'hall', 'scarecrow'] as BuildingType[]) expect(canSeoriType(d)).toBe(false);
    // 자원별 최대: 쌀 · 나무 · 돌 · 과일 20, 떡 5, 특산품 1, 앞으로 생길 자원은 1
    expect([seoriCap('rice'), seoriCap('wood'), seoriCap('stone'), seoriCap('fruit'), seoriCap('cake'), seoriCap('special')]).toEqual([20, 20, 20, 20, 5, 1]);
    expect(Object.keys(SEORI_CAP).every((k) => RES_IDS.includes(k as never))).toBe(true);
  });

  it('가져갈 것: 쌓인 것의 10% (적어도 1, 자원별 최대), 익은 수박밭만, 엽전 · 쌓인 것이 적으면 안 된다', () => {
    const { v, paddy, mill, ripe, green, jar, small } = victim();
    settle(v, T);
    const have = stored(v, paddy, T);
    expect(seoriTake(v, paddy, T)).toEqual({ res: 'rice', n: Math.min(20, Math.floor(have / 10)) });
    expect(seoriTake(v, mill, T)).toEqual({ res: 'cake', n: 3 });
    expect(seoriTake(v, ripe, T)?.res).toBe('fruit');
    expect(seoriTake(v, green, T)).toBeNull();
    // 장독대 4개 → 10% 는 0 이지만 적어도 1, 특산품은 1까지
    expect(seoriTake(v, jar, T)).toEqual({ res: 'jam', n: 1 });
    expect(stored(v, small, T)).toBeLessThan(CONST.seori_min_have);
    expect(seoriTake(v, small, T)).toBeNull();
    expect(seoriTake(v, v.buildings[0], T)).toBeNull();
  });

  it('성공 확률: 70%, 허수아비 −15%p, 멍뭉이의 집 −20%p, 덫 −10%p, 최소 20%', () => {
    const { v } = victim();
    expect(seoriChance(v)).toBe(70);
    put(v, 'scarecrow', 1, 9, T);
    expect(seoriChance(v)).toBe(55);
    put(v, 'gift_dog', 2, 9, T);
    expect(seoriChance(v)).toBe(35);
    expect(SEORI_GUARDS).toEqual({ scarecrow: 15, gift_dog: 20, snare: 10 });
    // 보관함에 넣은 것은 지키지 않는다
    for (const b of v.buildings.filter((x) => x.type === 'scarecrow')) b.state = 'stored';
    expect(seoriChance(v)).toBe(50);
    const w = victim().v;
    for (let i = 0; i < 3; i++) w.buildings.push({ ...w.buildings[0], id: `g${i}`, type: 'gift_dog' });
    put(w, 'scarecrow', 1, 9, T);
    expect(seoriChance(w)).toBe(35);
    put(w, 'snare', 3, 9, T);
    expect(seoriChance(w)).toBe(25);
    // 최소 20% (지키는 것이 더 늘어도)
    expect(CONST.seori_min_pct).toBe(20);
  });

  it('성공: 내 창고에 들어오고 주인 건물에서 그만큼 빠진다 (익은 채로) · 성공 누적 · 주인 소식', () => {
    const s = raider();
    const { v, paddy, ripe } = victim();
    const before = (() => {
      const c = cloneState(v);
      settle(c, T);
      return stored(c, c.buildings.find((b) => b.id === paddy.id)!, T);
    })();
    const rice0 = s.profile.resources.rice;
    const r = seori(s, ME, v, YOU, paddy.id, T, 0);
    expect(r).toEqual({ ok: true, res: 'rice', n: Math.min(20, Math.floor(before / 10)), fine: 0, chance: 70 });
    expect(s.profile.resources.rice).toBe(rice0 + r.n);
    expect(stored(v, v.buildings.find((b) => b.id === paddy.id)!, T)).toBe(before - r.n);
    expect(s.profile.seoriWins).toBe(1);
    expect(s.profile.seoriDone).toEqual([YOU]);
    expect(s.profile.seoriDay).toBe(kstDay(T));
    expect(v.profile.raidN).toBe(1);
    expect(v.profile.news[0]).toEqual({ t: T, kind: 'took', who: ME, nick: '서리꾼', res: 'rice', n: r.n });
    // 수박밭: 서리당해도 익은 채로 남는다
    const s2 = raider();
    const { v: v2 } = victim();
    const x = seori(s2, ME, v2, YOU, ripe.id, T, 69);
    expect(x.ok).toBe(true);
    const m = v2.buildings.find((b) => b.id === ripe.id)!;
    expect(seoriTake(v2, m, T)?.res).toBe('fruit');
  });

  it('실패 (roll ≥ 확률): 아무것도 못 가져오고 엽전 20닢을 주인에게 · 소식', () => {
    const s = raider();
    const { v, mill } = victim();
    const r = seori(s, ME, v, YOU, mill.id, T, 70);
    expect(r).toEqual({ ok: false, res: 'cake', n: 0, fine: 20, chance: 70 });
    expect(s.profile.resources.coin).toBe(480);
    expect(v.profile.resources.coin).toBe(120);
    expect(v.buildings.find((b) => b.id === mill.id)!.jobN).toBe(30);
    expect(s.profile.seoriWins).toBe(0);
    expect(v.profile.news[0]).toEqual({ t: T, kind: 'caught', who: ME, nick: '서리꾼', res: 'cake', n: 20 });
  });

  it('제한: 내 마을 · 하루 3번 · 같은 마을 하루 한 번 · 엽전 20 · 레벨 5 미만 · 하루 5번 당함 · 다음 날 다시', () => {
    const s = raider();
    const { v, paddy, green } = victim();
    expect(why(() => seori(s, ME, v, ME, paddy.id, T, 0))).toBe('self');
    expect(why(() => seori(s, ME, v, YOU, green.id, T, 0))).toBe('nothing to take');
    expect(why(() => seori(s, ME, v, YOU, 'nope', T, 0))).toBe('no building');
    seori(s, ME, v, YOU, paddy.id, T, 0);
    expect(why(() => seori(s, ME, v, YOU, paddy.id, T, 0))).toBe('already raided');
    for (const id of THEM.slice(0, 2)) seori(s, ME, victim().v, id, paddy.id, T, 99);
    expect(seoriLeft(s, T)).toBe(0);
    expect(why(() => seori(s, ME, victim().v, THEM[2], paddy.id, T, 0))).toBe('seori limit');
    // 다음 날은 다시
    expect(seoriLeft(s, T + 24 * HOUR)).toBe(3);
    // 엽전
    const poor = raider();
    poor.profile.resources.coin = 19;
    expect(why(() => seori(poor, ME, victim().v, YOU, paddy.id, T, 0))).toBe('need coin');
    // 레벨 5 미만은 당하지 않는다
    const low = victim().v;
    low.profile.level = 4;
    expect(why(() => seori(raider(), ME, low, YOU, paddy.id, T, 0))).toBe('too small');
    // 하루 5번까지 당한다
    const v5 = victim().v;
    for (let i = 0; i < 5; i++) seori(raider(), `00000000-0000-4000-8000-00000000000${i}`, v5, YOU, paddy.id, T, 99);
    expect(raidedToday(v5, T)).toBe(5);
    expect(why(() => seori(raider(), ME, v5, YOU, paddy.id, T, 0))).toBe('raided enough');
    expect(raidedToday(v5, T + 24 * HOUR)).toBe(0);
    // 내 창고가 가득하면
    const full = raider();
    full.profile.resources.rice = storageCap(full);
    expect(why(() => seori(full, ME, victim().v, YOU, paddy.id, T, 0))).toBe('storage full');
  });

  it('서리 보기는 아무것도 바꾸지 않는다 · 소식은 최근 30개 · 칭호 10 · 50 · 200', () => {
    const s = raider();
    const { v, paddy, mill, ripe, green, jar } = victim();
    const a = JSON.stringify(s);
    const b = JSON.stringify(v);
    const l = seoriLook(s, ME, v, YOU, T);
    expect(JSON.stringify(s)).toBe(a);
    expect(JSON.stringify(v)).toBe(b);
    expect(l.block).toBeNull();
    expect(l.chance).toBe(70);
    expect(l.left).toBe(3);
    expect(l.items.map((x) => x.id).sort()).toEqual([paddy.id, mill.id, ripe.id, jar.id].sort());
    expect(l.items.some((x) => x.id === green.id)).toBe(false);
    expect(seoriLook(s, ME, v, ME, T).block).toBe('self');
    for (let i = 0; i < 40; i++) v.profile.news.push({ t: i, kind: 'caught', who: YOU, nick: '', res: 'rice', n: 20 });
    seori(s, ME, v, YOU, paddy.id, T, 99);
    expect(v.profile.news.length).toBe(CONST.news_max);
    expect(v.profile.news[0].t).toBe(T);
    expect([0, 9, 10, 49, 50, 199, 200].map(seoriTitle)).toEqual([null, null, '서리 새내기', '서리 새내기', '서리꾼', '서리꾼', '전설의 서리꾼']);
  });

  it('동작 seori: 서버가 뽑은 roll 로, 두 마을을 바꿔 돌려주고 넘긴 상태는 그대로 · JSON 으로 오가도 같다', () => {
    const s = raider();
    const { v, paddy } = victim();
    const a = JSON.stringify(s);
    const b = JSON.stringify(v);
    const r = runAction(s, 'seori', [YOU, paddy.id], T, { newId: () => 'x', me: ME, other: v, roll: 3 });
    expect(JSON.stringify(s)).toBe(a);
    expect(JSON.stringify(v)).toBe(b);
    expect((r.out.seori as { ok: boolean }).ok).toBe(true);
    expect(r.other!.profile.news[0].who).toBe(ME);
    expect(cleanState(JSON.parse(JSON.stringify({ ...r.other, now: T })))).toEqual({ ...r.other });
    expect(cleanState(JSON.parse(JSON.stringify(r.state)))).toEqual(r.state);
    const err = (args: unknown[], ctx: object) => {
      try {
        runAction(s, 'seori', args, T, { newId: () => 'x', me: ME, ...ctx });
      } catch (e) {
        return (e as Error).message;
      }
      return null;
    };
    expect(err([ME, paddy.id], { other: v, roll: 0 })).toBe('self');
    expect(err(['B', paddy.id], { other: v, roll: 0 })).toBe('no village');
    expect(err([YOU, paddy.id], { other: null, roll: 0 })).toBe('no village');
    expect(err([YOU, 5], { other: v, roll: 0 })).toBe('bad input');
    // roll 이 없으면 (서버가 뽑지 않았으면) 하지 않는다
    expect(err([YOU, paddy.id], { other: v })).toBe('bad input');
    const look = runAction(s, 'seori_look', [YOU], T, { newId: () => 'x', me: ME, other: v });
    expect((look.out.look as { items: unknown[] }).items.length).toBe(4);
    expect(look.other).toBeNull();
  });

  it('예전 마을(서리 칸이 없는 JSON)도 읽힌다', () => {
    const s = cleanState({ profile: { resources: { rice: 1 } }, buildings: [] });
    expect([s.nickname, s.profile.seoriDay, s.profile.seoriDone, s.profile.seoriWins, s.profile.raidDay, s.profile.raidN, s.profile.news]).toEqual(['', 0, [], 0, 0, 0, []]);
    const t = cleanState({ nickname: '얀별', profile: { news: [{ t: 5, kind: 'took', who: 'u', nick: 'n', res: 'rice', n: 3 }, { kind: 'nope', who: 'x' }, { t: 1, kind: 'caught', who: 7 }] } });
    expect(t.nickname).toBe('얀별');
    expect(t.profile.news).toEqual([{ t: 5, kind: 'took', who: 'u', nick: 'n', res: 'rice', n: 3 }]);
  });
});
