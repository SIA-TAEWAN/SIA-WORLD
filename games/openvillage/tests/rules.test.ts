import { describe, expect, it } from 'vitest';
import { CONST, DAY, HOUR, MIN, BUILDING_BY_ID, kstDay } from '../../../supabase/functions/_shared/openvillage/data.ts';
import {
  RuleError, TUT_DONE, ageOf, buildCost, newProfile, newWorld, pendingOf, rateOf, seoriPctOf, settle, usedCells, type GameState,
} from '../../../supabase/functions/_shared/openvillage/rules.ts';
import { runAction, type ActionCtx } from '../../../supabase/functions/_shared/openvillage/action.ts';
import { cleanProfile, cleanWorld } from '../../../supabase/functions/_shared/openvillage/state-json.ts';

/** 2026-12-07 (월) 10:00 KST — 월요일은 공공 건물 할인 */
const T0 = Date.UTC(2026, 11, 7, 1, 0, 0);
let seq = 0;
const ctx = (extra: Partial<ActionCtx> = {}): ActionCtx => ({ newId: () => `id${++seq}`, ...extra });

function game(me = 'a', t = T0): GameState {
  return { me, profile: newProfile(t), world: newWorld() };
}
/** 같은 World 를 쓰는 두 사람 */
function pair(t = T0) {
  const w = newWorld();
  const a: GameState = { me: 'a', profile: newProfile(t), world: w };
  const b: GameState = { me: 'b', profile: newProfile(t), world: w };
  return { a, b };
}
/** 동작 하나 (World 는 결과로 바꿔 끼운다) */
function act(s: GameState, action: string, args: unknown[], t: number, c = ctx()) {
  const r = runAction(s, action, args, t, c);
  s.profile = r.state.profile;
  Object.assign(s.world, r.state.world);
  for (const k of Object.keys(s.world) as (keyof typeof s.world)[]) if (!(k in r.state.world)) delete s.world[k];
  for (const k of Object.keys(s.world.items)) if (!r.state.world.items[k]) delete s.world.items[k];
  return r;
}
const rich = (s: GameState) => {
  s.profile.money = 1e7;
  s.profile.wood = 1e5;
  s.profile.stone = 1e5;
};

describe('짓기', () => {
  it('빈 칸에 짓고, 공사가 끝나면 완성된다', () => {
    const s = game();
    const r = act(s, 'build', ['paddy', 0, 0], T0);
    const id = r.out.id as string;
    expect(s.world.items[id].job?.k).toBe('build');
    expect(s.profile.money).toBe(CONST.start_money + CONST.attend_money - 60);
    act(s, 'state', [], T0 + 11 * MIN);
    expect(s.world.items[id].job).toBeUndefined();
  });
  it('겹치거나 땅 밖이면 거절', () => {
    const s = game();
    rich(s);
    act(s, 'build', ['paddy', 0, 0], T0);
    expect(() => act(s, 'build', ['paddy', 0, 0], T0)).toThrow('not empty');
    expect(() => act(s, 'build', ['paddy', 15, 0], T0)).toThrow('not empty');
  });
  it('동시 공사는 2개까지', () => {
    const s = game();
    rich(s);
    act(s, 'build', ['paddy', 0, 0], T0);
    act(s, 'build', ['paddy', 1, 0], T0);
    expect(() => act(s, 'build', ['paddy', 2, 0], T0)).toThrow('busy');
  });
  it('아직 안 열린 단계는 못 짓는다', () => {
    const s = game();
    rich(s);
    expect(() => act(s, 'build', ['cafe', 0, 0], T0)).toThrow('locked');
  });
  it('요일 할인: 월요일은 공공 건물 20%', () => {
    const s = game();
    expect(buildCost(s, BUILDING_BY_ID.well, T0).m).toBe(120);
    expect(buildCost(s, BUILDING_BY_ID.market, T0).m).toBe(200);
  });
  it('가진 건물이 많을수록 비싸진다', () => {
    const s = game();
    rich(s);
    for (let i = 0; i < 8; i++) {
      act(s, 'build', ['house', i, 0], T0 + i * HOUR);
    }
    expect(buildCost(s, BUILDING_BY_ID.market, T0).m).toBe(218);
  });
  it('거절되면 상태가 그대로다', () => {
    const s = game();
    const before = JSON.stringify(s);
    expect(() => runAction(s, 'build', ['shrine', 0, 0], T0, ctx())).toThrow(RuleError);
    expect(JSON.stringify(s)).toBe(before);
  });
});

describe('수입', () => {
  it('가게는 근처에 집이 없으면 50%, 집 · 도로 · 공공 건물이 있으면 보너스', () => {
    const s = game();
    rich(s);
    const shop = act(s, 'build', ['market', 0, 0], T0).out.id as string;
    act(s, 'state', [], T0 + HOUR);
    expect(rateOf(s.world, s.world.items[shop], T0 + HOUR)).toBe(20);
    act(s, 'build', ['house', 2, 0], T0 + HOUR);
    act(s, 'build', ['well', 0, 2], T0 + HOUR);
    act(s, 'state', [], T0 + 2 * HOUR);
    act(s, 'deco', ['dirt', -1, 0], T0 + 2 * HOUR);
    // 집 1 → +2%, 도로 +5%, 공공 +10%
    expect(rateOf(s.world, s.world.items[shop], T0 + 2 * HOUR)).toBeCloseTo(40 * 1.17);
  });
  it('수확: 12시간까지 쌓인다', () => {
    const s = game();
    rich(s);
    const id = act(s, 'build', ['lumber', 0, 0], T0).out.id as string;
    const done = T0 + 20 * MIN;
    const r = act(s, 'collect', [[id]], done + 30 * HOUR);
    expect((r.out.got as { wood: number }).wood).toBe(6 * 12);
  });
  it('튜토리얼: 논밭 짓기 → 수확 → 가게 → 알바 → 규칙', () => {
    const { a, b } = pair();
    rich(a);
    rich(b);
    const f = act(a, 'build', ['paddy', 0, 0], T0).out.id as string;
    expect(a.profile.tut).toBe(1);
    act(a, 'collect', [[f]], T0 + HOUR);
    expect(a.profile.tut).toBe(2);
    act(a, 'build', ['market', 3, 3], T0 + HOUR);
    expect(a.profile.tut).toBe(3);
    const shop = act(b, 'build', ['market', 8, 8], T0).out.id as string;
    act(a, 'alba', [shop, 80], T0 + 2 * HOUR);
    expect(a.profile.tut).toBe(4);
    const m = a.profile.money;
    act(a, 'tutorial', ['rules'], T0 + 2 * HOUR);
    expect(a.profile.tut).toBe(TUT_DONE);
    expect(a.profile.money).toBe(m + CONST.tutorial_money);
  });
});

describe('발전도 · 강화 · 재건축', () => {
  it('공공 건물이 다 지어지면 발전도, 강화하면 50% · 100% 더', () => {
    const s = game();
    rich(s);
    const id = act(s, 'build', ['shrine', 0, 0], T0).out.id as string;
    act(s, 'state', [], T0 + 2 * HOUR);
    expect(s.profile.dev).toBe(6);
    act(s, 'upgrade', [id], T0 + 2 * HOUR);
    act(s, 'state', [], T0 + 4 * HOUR);
    expect(s.profile.dev).toBe(9);
    act(s, 'upgrade', [id], T0 + 4 * HOUR);
    act(s, 'state', [], T0 + 8 * HOUR);
    expect(s.profile.dev).toBe(12);
    expect(() => act(s, 'upgrade', [id], T0 + 8 * HOUR)).toThrow('max level');
  });
  it('발전도 100 이면 도심이 열리고, 발전도가 줄어도 닫히지 않는다', () => {
    const s = game();
    rich(s);
    const id = act(s, 'build', ['shrine', 0, 0], T0).out.id as string;
    act(s, 'state', [], T0 + 2 * HOUR);
    s.world.items[id].dev = 100;
    act(s, 'state', [], T0 + 3 * HOUR);
    expect(s.profile.stage).toBe(1);
    act(s, 'demolish', [id], T0 + 3 * HOUR);
    expect(s.profile.dev).toBe(0);
    expect(s.profile.stage).toBe(1);
  });
  it('없는 id 는 객체에 원래 있는 이름이어도 no item', () => {
    const s = game();
    for (const id of ['constructor', '__proto__', 'toString', 'nope']) expect(() => act(s, 'demolish', [id], T0)).toThrow('no item');
  });
  it('재건축: 발전도를 넘겨받고 목재 · 돌 50% 를 돌려받는다', () => {
    const s = game();
    rich(s);
    s.profile.stage = 1;
    const id = act(s, 'build', ['shrine', 0, 0], T0).out.id as string;
    act(s, 'state', [], T0 + 2 * HOUR);
    const wood = s.profile.wood;
    act(s, 'rebuild', [id, 'park'], T0 + 2 * HOUR);
    // 월요일 공공 할인: 사당 목재 24 → 반 12 돌려받고, 공원 목재 24
    expect(s.profile.wood).toBe(wood + 12 - 24);
    expect(s.profile.dev).toBe(6);
    act(s, 'state', [], T0 + 6 * HOUR);
    expect(s.world.items[id].t).toBe('park');
    expect(s.profile.dev).toBe(18);
  });
  it('재건축은 더 낮은 단계로는 못 한다', () => {
    const s = game();
    rich(s);
    s.profile.stage = 1;
    s.world.items.x = { id: 'x', o: 'a', t: 'cafe', x: 0, y: 0, lv: 1, acc: T0, bank: 0, taken: 0, dev: 0, spent: { m: 1, w: 0, s: 0 }, tint: 0 };
    expect(() => act(s, 'rebuild', ['x', 'market'], T0)).toThrow('lower stage');
  });
});

describe('철거', () => {
  it('3일 넘게 안 들어온 사람 건물만 철거: 철거비, 목재 · 돌 50%, 주인은 30% 환불 · 발전도 반', () => {
    const { a, b } = pair();
    rich(b);
    const id = act(b, 'build', ['shrine', 0, 0], T0).out.id as string;
    act(b, 'state', [], T0 + 2 * HOUR);
    expect(b.profile.dev).toBe(6);
    rich(a);
    expect(() => act(a, 'demolish', [id], T0 + 2 * DAY)).toThrow('not ruined');
    expect(ageOf(a.world, 'b', T0 + 2 * DAY + 3 * HOUR)).toBe('old');
    const t = T0 + 2 * HOUR + 3 * DAY;
    const r = act(a, 'demolish', [id], t);
    // 월요일 공공 할인으로 사당 = 돈 640 · 목재 24 · 돌 16
    expect(r.out.demolish).toEqual({ wood: 12, stone: 8, fee: 64 });
    expect(a.world.items[id]).toBeUndefined();
    const m = b.profile.money;
    act(b, 'state', [], t + HOUR);
    expect(b.profile.money).toBe(m + 192 + CONST.attend_money);
    expect(b.profile.dev).toBe(3);
    expect(b.profile.news[0].text).toContain('철거');
  });
  it('하루 3번까지', () => {
    const { a, b } = pair();
    rich(b);
    for (let i = 0; i < 4; i++) b.world.items[`d${i}`] = { id: `d${i}`, o: 'b', t: 'tree', x: i, y: 0, lv: 1, acc: T0, bank: 0, taken: 0, dev: 1, spent: { m: 60, w: 0, s: 0 }, tint: 0 };
    act(b, 'state', [], T0);
    rich(a);
    const t = T0 + 4 * DAY;
    for (let i = 0; i < 3; i++) act(a, 'demolish', [`d${i}`], t);
    expect(() => act(a, 'demolish', ['d3'], t)).toThrow('demolish limit');
  });
  it('같은 기기 · 인터넷 계정의 폐가는 철거 못 한다 (내 것은 된다)', () => {
    const { a, b } = pair();
    b.world.items.d0 = { id: 'd0', o: 'b', t: 'tree', x: 0, y: 0, lv: 1, acc: T0, bank: 0, taken: 0, dev: 1, spent: { m: 60, w: 0, s: 0 }, tint: 0 };
    act(b, 'state', [], T0);
    rich(a);
    const same = ctx({ sameNet: (o) => o === 'b' });
    expect(() => act(a, 'demolish', ['d0'], T0 + 4 * DAY, same)).toThrow('same device');
    a.world.items.mine = { id: 'mine', o: 'a', t: 'tree', x: 3, y: 0, lv: 1, acc: T0, bank: 0, taken: 0, dev: 1, spent: { m: 60, w: 0, s: 0 }, tint: 0 };
    act(a, 'demolish', ['mine'], T0 + 4 * DAY, ctx({ sameNet: () => true }));
    expect(a.world.items.mine).toBeUndefined();
  });
});

describe('재건축 돈', () => {
  it('원래 건물에 쌓인 돈을 먼저 받아서 값을 낸다', () => {
    const s = game();
    s.profile.stage = 1;
    s.profile.wood = 1e5;
    s.profile.stone = 1e5;
    s.world.items.m = { id: 'm', o: 'a', t: 'market', x: 0, y: 0, lv: 1, acc: T0 - 12 * HOUR, bank: 0, taken: 0, dev: 0, spent: { m: 250, w: 0, s: 0 }, tint: 0 };
    act(s, 'state', [], T0);
    const pend = pendingOf(s.world, s.world.items.m, T0);
    const cost = buildCost(s, BUILDING_BY_ID.cafe, T0).m;
    expect(pend).toBeGreaterThan(0);
    s.profile.money = cost - 1;
    expect(pend).toBeGreaterThanOrEqual(1);
    act(s, 'rebuild', ['m', 'cafe'], T0);
    expect(s.profile.money).toBe(cost - 1 + pend - cost);
  });
});

describe('알바 · 서리', () => {
  it('알바: 점수에 따라 품삯, 하루 5번, 같은 가게는 하루 한 번, 주인 보너스, 해피코인 기록', () => {
    const { a, b } = pair();
    rich(b);
    const ids = [0, 1, 2, 3, 4, 5].map((i) => act(b, 'build', ['market', i * 2, 0], T0 + i * HOUR).out.id as string);
    act(b, 'state', [], T0 + 7 * HOUR);
    const t = T0 + 8 * HOUR;
    const m = a.profile.money;
    const r = act(a, 'alba', [ids[0], 100], t);
    expect(r.out.alba).toEqual({ wage: 60, game: 'checkout' });
    expect(r.coin).toBe(`alba:${kstDay(t)}:1`);
    expect(a.profile.money).toBe(m + CONST.attend_money + 60);
    expect(() => act(a, 'alba', [ids[0], 100], t)).toThrow('alba done');
    for (let i = 1; i < 5; i++) act(a, 'alba', [ids[i], 0], t);
    expect(() => act(a, 'alba', [ids[5], 0], t)).toThrow('alba limit');
    expect(a.world.items[ids[0]].bank).toBeGreaterThan(0);
    expect(() => act(b, 'alba', [ids[0], 0], t)).toThrow('yours');
  });
  it('같은 기기 · IP 의 계정끼리는 못 한다', () => {
    const { a, b } = pair();
    rich(b);
    const id = act(b, 'build', ['market', 0, 0], T0).out.id as string;
    act(b, 'state', [], T0 + HOUR);
    expect(() => act(a, 'alba', [id, 50], T0 + HOUR, ctx({ sameNet: (o) => o === 'b' }))).toThrow('same device');
  });
  it('서리: 가입 3일 보호, 쌓인 것의 50%, 다시 털려면 주인이 수확해야', () => {
    const { a, b } = pair();
    rich(b);
    const id = act(b, 'build', ['market', 0, 0], T0).out.id as string;
    act(b, 'build', ['house', 2, 0], T0);
    act(a, 'state', [], T0);
    expect(() => act(a, 'seori', [id], T0 + DAY)).toThrow('new player');
    const t = T0 + 3 * DAY + HOUR;
    act(b, 'state', [], t - HOUR);
    const have = pendingOf(a.world, a.world.items[id], t);
    const r = act(a, 'seori', [id], t);
    expect((r.out.seori as { n: number }).n).toBe(Math.floor(have / 2));
    expect(() => act(a, 'seori', [id], t)).toThrow('seori done');
    a.profile.seoriDone = [];
    expect(() => act(a, 'seori', [id], t)).toThrow('already taken');
    act(b, 'collect', [[id]], t + 10 * MIN);
    expect(b.world.items[id].taken).toBe(0);
    expect(b.profile.news.some((n) => n.text.includes('서리'))).toBe(true);
  });
  it('서리 방어: 허수아비 35%, CCTV 25%, 가장 강한 것 하나', () => {
    const s = game();
    rich(s);
    s.profile.stage = 1;
    const id = act(s, 'build', ['market', 0, 0], T0).out.id as string;
    act(s, 'build', ['scarecrow', 2, 0], T0);
    act(s, 'state', [], T0 + HOUR);
    expect(seoriPctOf(s.world, s.world.items[id])).toBe(35);
    act(s, 'build', ['cctv', 0, 3], T0 + HOUR);
    act(s, 'state', [], T0 + 4 * HOUR);
    expect(seoriPctOf(s.world, s.world.items[id])).toBe(25);
  });
});

describe('장식 · 랜드마크 · 땅', () => {
  it('장식은 내 건물에서 2칸 안에만, 발전도가 오른다', () => {
    const s = game();
    rich(s);
    act(s, 'build', ['house', 0, 0], T0);
    act(s, 'deco', ['tree', 2, 2], T0);
    expect(s.profile.dev).toBe(1);
    expect(() => act(s, 'deco', ['tree', 3, 3], T0)).toThrow('too far');
  });
  it('랜드마크: 발전도 500 에 하나, 해피코인 200, 종류마다 마을에 하나', () => {
    const { a, b } = pair();
    rich(a);
    rich(b);
    a.profile.keep = 500;
    b.profile.keep = 500;
    const r = act(a, 'build', ['ferris', 0, 0], T0);
    expect(r.spend).toEqual({ n: 200, ref: 'landmark:1' });
    expect(() => act(b, 'build', ['ferris', 6, 6], T0)).toThrow('landmark taken');
    expect(() => act(a, 'build', ['stadium', 6, 6], T0)).toThrow('need dev');
  });
  it('땅이 70% 차면 한 줄씩 넓어진다', () => {
    const s = game();
    const w = s.world;
    for (let x = -15; x < 15; x++) for (let y = -15; y < 7; y++) w.items[`${x}:${y}`] = { id: `${x}:${y}`, o: 'z', t: 'tree', x, y, lv: 1, acc: 0, bank: 0, taken: 0, dev: 1, spent: { m: 1, w: 0, s: 0 }, tint: 0 };
    expect(usedCells(w)).toBe(660);
    settle(s, T0);
    expect(w.r).toBe(16);
  });
});

describe('하루 · 우편 · 저장', () => {
  it('첫 접속 돈은 하루 한 번, 날이 바뀌면 횟수가 비워진다', () => {
    const s = game();
    act(s, 'state', [], T0);
    const m = s.profile.money;
    act(s, 'state', [], T0 + HOUR);
    expect(s.profile.money).toBe(m);
    s.profile.albaN = 5;
    act(s, 'state', [], T0 + DAY);
    expect(s.profile.money).toBe(m + CONST.attend_money);
    expect(s.profile.albaN).toBe(0);
  });
  it('땅을 바꾸지 않는 다른 동작도 접속 시각만으로는 World 를 다시 쓰지 않는다', () => {
    const s = game();
    act(s, 'state', [], T0);
    expect(runAction(s, 'tutorial', ['skip'], T0 + 10 * MIN, ctx()).worldChanged).toBe(false);
    expect(runAction(s, 'tutorial', ['skip'], T0 + 2 * HOUR, ctx()).worldChanged).toBe(true);
  });
  it('강화가 끝나도 그전에 쌓인 것에는 새 배수가 붙지 않는다', () => {
    const s = game();
    rich(s);
    const id = act(s, 'build', ['house', 0, 0], T0).out.id as string;
    act(s, 'upgrade', [id], T0 + 5 * HOUR);
    const end = s.world.items[id].job!.end;
    const before = pendingOf(s.world, s.world.items[id], end);
    act(s, 'state', [], end);
    expect(s.world.items[id].lv).toBe(2);
    expect(Math.abs(pendingOf(s.world, s.world.items[id], end) - before)).toBeLessThanOrEqual(1);
    // 그 뒤로는 새 단계 수입 (시간당 10 × 1.5)
    expect(pendingOf(s.world, s.world.items[id], end + HOUR) - pendingOf(s.world, s.world.items[id], end)).toBeGreaterThanOrEqual(14);
  });
  it('그냥 읽기에서 접속 시각만 바뀌면 World 를 다시 쓰지 않는다 (1시간에 한 번)', () => {
    const s = game();
    act(s, 'state', [], T0);
    expect(runAction(s, 'state', [], T0 + 10 * MIN, ctx()).worldChanged).toBe(false);
    expect(runAction(s, 'state', [], T0 + 2 * HOUR, ctx()).worldChanged).toBe(true);
  });
  it('JSON 으로 저장했다가 읽어도 같다', () => {
    const { a, b } = pair();
    rich(a);
    rich(b);
    act(a, 'build', ['market', 0, 0], T0);
    const h = act(a, 'build', ['house', 2, 0], T0).out.id as string;
    act(b, 'build', ['paddy', 6, 6], T0);
    act(a, 'state', [], T0 + DAY);
    a.profile.monsters.push({ id: 'imp', home: h });
    const w2 = cleanWorld(JSON.parse(JSON.stringify(a.world)));
    const p2 = cleanProfile(JSON.parse(JSON.stringify(a.profile)), T0 + DAY);
    expect(w2).toEqual(a.world);
    expect(p2).toEqual(a.profile);
  });
  it('몬스터 주민: 판 수가 모자라면 못 데려오고, 집 크기만큼 산다', () => {
    const s = game();
    rich(s);
    const h = act(s, 'build', ['house', 0, 0], T0).out.id as string;
    act(s, 'state', [], T0 + HOUR);
    expect(() => act(s, 'monster', ['imp', h], T0 + HOUR, ctx({ plays: { defense: 3 } }))).toThrow('not unlocked');
    act(s, 'monster', ['imp', h], T0 + HOUR, ctx({ plays: { defense: 10 } }));
    expect(() => act(s, 'monster', ['wisp', h], T0 + HOUR, ctx({ plays: { defense: 10 } }))).toThrow('home full');
    act(s, 'monster', ['yeomra', null], T0 + HOUR, ctx({ plays: { defense: 30 } }));
    expect(s.profile.monsters.map((m) => m.id)).toEqual(['imp', 'yeomra']);
  });
});
