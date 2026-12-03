import { describe, expect, it } from 'vitest';
import { CONST, LAND_SIZES, kstDay } from '../src/data/balance';
import { makeShowcase } from '../src/data/showcase';
import { MONUMENTS } from '../src/data/monuments';
import { RESIDENT_IDS } from '../src/data/residents';
import {
  RuleError, adminBoost, adminMonuments, adminSetState, grantMonuments, build, cleanState, craft, expand, feast, marketLimit, newVillage, requestDone, sell, sellCoins, settle, upgrade, type VillageState,
} from '../src/game/rules';
import { ApiError, createLocalApi, type Store } from '../src/net/api';

/** 관리자 계정 (062): 최고 레벨 · 제한 없음 · 값 없음 · 전시 마을. SQL 은 supabase/migrations/062_village_admin.sql */

const T = 1_800_000_000_000;
const zero = (s: VillageState) => Object.assign(s.profile.resources, { rice: 0, wood: 0, stone: 0, cake: 0, coin: 0, special: 0, fruit: 0, fish: 0, jam: 0, charcoal: 0, gulbi: 0, makgeolli: 0, pottery: 0, yakgwa: 0 });
const memStore = (): Store => {
  const m = new Map<string, string>();
  return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => void m.set(k, v), removeItem: (k) => void m.delete(k) };
};

describe('관리자 규칙', () => {
  it('서버 답의 admin 을 읽는다 (없으면 일반 사용자)', () => {
    expect(cleanState({}).admin).toBe(false);
    expect(cleanState({ admin: true }).admin).toBe(true);
    expect(cleanState({ admin: 'true' }).admin).toBe(false);
  });

  it('최고 레벨 · 땅 끝까지 (일반 사용자는 그대로)', () => {
    const s = newVillage(T);
    expect(adminBoost(s)).toBe(false);
    expect([s.profile.level, s.profile.landStage]).toEqual([1, 0]);
    s.admin = true;
    expect(adminBoost(s)).toBe(true);
    expect([s.profile.level, s.profile.exp, s.profile.landStage]).toEqual([CONST.max_level, 0, LAND_SIZES.length - 1]);
    expect(adminBoost(s)).toBe(false);
  });

  it('기념물 (099): 관리자는 아직 없는 기념물을 모두 열고 보관함에 넣는다. 이미 있는 것은 그대로, 두 번 불러도 같은 것이 또 생기지 않는다', () => {
    const u = newVillage(T);
    expect(adminMonuments(u, T, (t) => t)).toEqual([]);
    expect(u.monuments).toEqual([]);
    const s = newVillage(T);
    s.admin = true;
    // 하나는 이미 열려 있고 마을에 놓여 있다
    grantMonuments(s, { tank_wins: 1 }, T, () => 'old-tank');
    Object.assign(s.buildings.find((b) => b.id === 'old-tank')!, { state: 'done', x: 6, y: 6 });
    let n = 0;
    const got = adminMonuments(s, T + 1, () => `adm-${++n}`);
    expect(got.map((b) => b.type)).toEqual(MONUMENTS.slice(1).map((m) => m.id));
    expect(got.every((b) => b.state === 'stored')).toBe(true);
    expect(s.monuments).toEqual(MONUMENTS.map((m) => m.id));
    expect(s.buildings.find((b) => b.id === 'old-tank')).toMatchObject({ state: 'done', x: 6, y: 6 });
    expect(adminMonuments(s, T + 2, () => 'again')).toEqual([]);
    for (const m of MONUMENTS) expect([m.id, s.buildings.filter((b) => b.type === m.id).length]).toEqual([m.id, 1]);
  });

  it('기념물 (099): 기기 모드에서도 관리자가 들어오면 모든 기념물이 보관함에 (두 번 들어와도 한 번만)', async () => {
    const store = memStore();
    const api = createLocalApi(store, () => T, 1, { id: 'me', name: '나' }, undefined, true);
    const a = await api.load();
    expect(a.monuments).toEqual(MONUMENTS.map((m) => m.id));
    expect(a.buildings.filter((b) => b.state === 'stored' && b.type.startsWith('mon_'))).toHaveLength(MONUMENTS.length);
    const b = await api.load();
    expect(b.buildings.filter((v) => v.type.startsWith('mon_'))).toHaveLength(MONUMENTS.length);
  });

  it('짓기: 개수 · 해금 · 건설 슬롯 · 값 · 시아코인을 보지 않는다. 마을 회관은 하나, 자리는 그대로', () => {
    const s = newVillage(T);
    s.admin = true;
    adminBoost(s);
    zero(s);
    let x = 0;
    for (let i = 0; i < 10; i++) build(s, 'paddy', x++, 0, T, `p${i}`);
    for (const t of ['pavilion', 'pavilion', 'shrine'] as const) {
      build(s, t, x, 2, T, `${t}${x}`);
      x += 2;
    }
    for (const t of ['gift_rat', 'mon_def12', 'stonetower'] as const) build(s, t, x++, 0, T, t);
    expect(s.buildings.filter((b) => b.type === 'paddy')).toHaveLength(10);
    expect(s.buildings.filter((b) => b.state === 'building').length).toBeGreaterThan(3);
    expect(s.profile.resources).toEqual({ rice: 0, wood: 0, stone: 0, cake: 0, coin: 0, special: 0, fruit: 0, fish: 0, jam: 0, charcoal: 0, gulbi: 0, makgeolli: 0, pottery: 0, yakgwa: 0 });
    expect(s.sia).toBe(0);
    expect(() => build(s, 'hall', 0, 18, T, 'h2')).toThrow(new RuleError('limit'));
    expect(() => build(s, 'paddy', 0, 0, T, 'dup')).toThrow(new RuleError('occupied'));
    // 일반 사용자는 그대로
    const u = newVillage(T);
    expect(() => build(u, 'pavilion', 6, 6, T, 'pv')).toThrow(new RuleError('locked'));
    expect(() => build(u, 'gift_rat', 6, 6, T, 'g')).toThrow(new RuleError('locked'));
    build(u, 'paddy', 6, 6, T, 'p');
    expect([u.profile.resources.rice, u.profile.resources.wood]).toEqual([45, 40]);
  });

  it('업그레이드: 마을 회관 레벨 · 건설 슬롯 · 값 없이 (최고 레벨 10 은 그대로) · 땅 넓히기도 값 없이', () => {
    const s = newVillage(T);
    s.admin = true;
    zero(s);
    for (let i = 0; i < 5; i++) build(s, 'paddy', 6 + i, 6, T, `p${i}`);
    const later = T + 3600_000;
    for (let i = 0; i < 5; i++) upgrade(s, `p${i}`, later);
    expect(s.buildings.filter((b) => b.state === 'upgrading')).toHaveLength(5);
    const top = s.buildings.find((b) => b.id === 'p0')!;
    Object.assign(top, { state: 'done', finishAt: null, startAt: null, level: CONST.building_max_level });
    expect(() => upgrade(s, 'p0', later)).toThrow(new RuleError('max level'));
    // 쌀은 업그레이드 전에 거둔 생산이다. 낸 것은 없다
    expect([s.profile.resources.wood, s.profile.resources.stone, s.profile.resources.coin]).toEqual([0, 0, 0]);
    expect(s.profile.resources.rice).toBeGreaterThan(0);
    expand(s, later);
    expect([s.profile.landStage, s.sia]).toEqual([1, 0]);
    const u = newVillage(T);
    expect(() => expand(u, T)).toThrow(new RuleError('village level'));
  });

  it('전시 마을: makeShowcase 를 그대로 받는다 (짓는 중 없음 · 주민 배치 · 기념물). 관리자가 아니면 거절', () => {
    const show = makeShowcase(T);
    const u = newVillage(T);
    expect(() => adminSetState(u, show, T, () => 'x')).toThrow(new RuleError('not admin'));
    const s = newVillage(T);
    s.admin = true;
    let n = 0;
    adminSetState(s, show, T + 1000, () => `n${++n}`);
    expect(s.buildings).toHaveLength(show.buildings.length);
    expect(s.buildings.map((b) => [b.type, b.level, b.x, b.y])).toEqual(show.buildings.map((b) => [b.type, b.level, b.x, b.y]));
    expect(s.buildings.every((b) => b.state === 'done' && b.finishAt === null)).toBe(true);
    expect([s.profile.level, s.profile.landStage, s.profile.name]).toEqual([CONST.max_level, LAND_SIZES.length - 1, show.profile.name]);
    expect(s.residents.map((r) => r.id)).toEqual(RESIDENT_IDS);
    for (const r of s.residents) {
      const want = show.residents.find((v) => v.id === r.id)!;
      const sent = show.buildings.findIndex((b) => b.id === want.building);
      expect(r.building, r.id).toBe(sent < 0 ? null : s.buildings[sent].id);
    }
    expect(s.monuments).toEqual(MONUMENTS.map((m) => m.id));
    expect(s.requests).toHaveLength(3);
    expect(s.daily).toHaveLength(3);
    // 겹치면 통째로 거절 (그대로 남는다)
    const before = JSON.stringify(s);
    const bad = makeShowcase(T);
    bad.buildings.push({ ...bad.buildings[0], id: 'again' });
    expect(() => adminSetState(s, bad, T, () => 'z')).toThrow(new RuleError('bad state'));
    expect(JSON.stringify(s)).toBe(before);
  });

  it('가공 · 장터 판매 · 잔치 · 부탁도 무료 (063. 받는 것은 그대로, 일반 사용자는 그대로)', () => {
    const mk = (admin: boolean) => {
      const s = makeShowcase(T);
      s.admin = admin;
      zero(s);
      s.profile.dailyDay = kstDay(T);
      return s;
    };
    const idOf = (s: VillageState, t: string) => s.buildings.find((b) => b.type === t)!.id;
    // 가공: 재료 없이 만든다
    const a = mk(true);
    craft(a, idOf(a, 'mill'), 10, T);
    craft(a, idOf(a, 'jar'), 2, T);
    expect(a.profile.resources).toEqual({ rice: 0, wood: 0, stone: 0, cake: 0, coin: 0, special: 0, fruit: 0, fish: 0, jam: 0, charcoal: 0, gulbi: 0, makgeolli: 0, pottery: 0, yakgwa: 0 });
    expect(a.buildings.find((b) => b.type === 'mill')!).toMatchObject({ state: 'working', jobN: 10 });
    const u = mk(false);
    expect(() => craft(u, idOf(u, 'mill'), 10, T)).toThrow(new RuleError('not enough'));
    // 장터: 가진 것이 없어도 · 한도를 넘어도 팔고, 자원은 줄지 않는다
    const coins = sell(a, 'special', 300, T);
    expect(coins).toBeGreaterThan(marketLimit(a));
    sell(a, 'rice', 100000, T);
    expect([a.profile.resources.special, a.profile.resources.rice, a.profile.resources.coin]).toEqual([0, 0, coins + sellCoins(a, 'rice', 100000, T)]);
    expect(() => sell(u, 'rice', 100, T)).toThrow(new RuleError('not enough'));
    u.profile.resources.special = 300;
    expect(() => sell(u, 'special', 300, T)).toThrow(new RuleError('sell limit'));
    // 잔치: 떡 없이
    const cake0 = a.profile.resources.cake;
    feast(a, T);
    expect([a.profile.resources.cake, a.profile.feastUntil > T]).toEqual([cake0, true]);
    expect(() => feast(u, T)).toThrow(new RuleError('not enough'));
    // 부탁: 자원을 내지 않고 엽전 · 경험치 · 친밀도는 받는다
    settle(a, T);
    const q = { ...a.requests.find((v) => v.state === 'open')! };
    const before = { ...a.profile.resources };
    requestDone(a, q.slot, T, 'gift-x');
    expect(a.profile.resources).toEqual({ ...before, coin: before.coin + q.coin });
    expect(q.n).toBeGreaterThan(0);
    settle(u, T);
    const uq = u.requests.find((v) => v.state === 'open')!;
    expect(() => requestDone(u, uq.slot, T, 'g')).toThrow(new RuleError('not enough'));
  });

  it('테스트 모드: 관리자는 랭킹에 나오지 않는다', async () => {
    const api = createLocalApi(memStore(), () => T, 1, undefined, undefined, true);
    await api.load();
    const rk = await api.ranking();
    expect(rk.mine).toBeNull();
    expect(rk.rows.map((r) => r.place)).toEqual(rk.rows.map((_, i) => i + 1));
    expect(rk.rows.some((r) => r.userId === 'local')).toBe(false);
    const plain = await createLocalApi(memStore(), () => T).ranking();
    expect(plain.mine).not.toBeNull();
    expect(plain.total).toBe(rk.total + 1);
    // 관리자 마을은 따로 구경 갈 수 있게 목록에 나온다
    expect(rk.admins.map((r) => r.userId)).toEqual(['local']);
    expect(plain.admins).toEqual([]);
  });

  it('테스트 모드 (?admin=1)', async () => {
    const api = createLocalApi(memStore(), () => T, 1, undefined, undefined, true);
    const s = await api.load();
    expect([s.admin, s.profile.level, s.profile.landStage]).toEqual([true, CONST.max_level, 6]);
    const next = await api.adminSetState(makeShowcase(api.now()));
    expect(next.buildings.length).toBe(makeShowcase(T).buildings.length);
    const plain = createLocalApi(memStore(), () => T);
    await expect(plain.adminSetState(makeShowcase(T))).rejects.toThrow(ApiError);
    expect((await plain.load()).admin).toBe(false);
  });
});
