import { describe, expect, it } from 'vitest';
import { CONST, kstDay } from '../src/data/balance';
import { BUILDING, isReward } from '../src/data/buildings';
import { AFF_NEED, RESIDENTS, type ResidentId } from '../src/data/residents';
import {
  FEST_GOALS, FUN, GUESTS, HEROES, SIEGE_PRIZES, STORIES, TREASURES, TREASURE_PRIZES, TRIPS, Siege, YOKAI, amt, autoPosts, cleanFun, festClaim, festDecor, festGive, festMonth, freshStories, guardOn, guestPick, newFun, prevMonth,
  quarrelEnd, runSiege, siegeCrewMax, siegeFight, siegeLeft, siegeLoot, siegeNext, siegeSetup, siegeWaves, storyRead, tripBack, tripGo,
} from '../src/game/fun';
import { RuleError, cleanState, cloneState, newVillage, seori, seoriBlock, seoriChance, seoriFine, settle, storageCap, type VillageState } from '../src/game/rules';
import { runAction, unchanged } from '../../../supabase/functions/_shared/village/action.ts';
import { bestStage, villageAt } from '../scripts/siege-sweep';

/** 마을 일 (2026-12-15) */
const HOUR = 3600_000;
const T = Date.UTC(2026, 11, 15, 3);
let seq = 0;
const id = () => `n${++seq}`;
const why = (fn: () => unknown) => {
  try {
    fn();
  } catch (e) {
    if (e instanceof RuleError) return e.message;
    throw e;
  }
  return null;
};
/** 주민이 사는 레벨 level 마을 */
function town(level: number, at = T): VillageState {
  const s = newVillage(at);
  s.profile.level = level;
  s.profile.resources = { ...s.profile.resources, rice: 400, wood: 400, stone: 400, cake: 200, fruit: 100, coin: 1000 };
  s.residents = RESIDENTS.filter((r) => r.level <= level && !r.buy).map((r) => ({ id: r.id, affinity: 0, building: null, gifted: false }));
  for (let i = 0; i < 3; i++) s.buildings.push({ ...s.buildings[0], id: `st${i}`, type: 'storage', level: 5, x: 6 + i, y: 6 });
  settle(s, at);
  return s;
}
const guest = (s: VillageState, g: (typeof GUESTS)[number]['id']) => (s.profile.fun.guest = { id: g, until: T + HOUR });

describe('표', () => {
  it('그림 · 상 · 이야기가 빠짐없다', () => {
    for (const t of [...SIEGE_PRIZES, ...TREASURE_PRIZES].map((p) => p.type)) expect(isReward(t), t).toBe(true);
    for (let m = 1; m <= 12; m++) expect(isReward(festDecor(202600 + m))).toBe(true);
    expect(STORIES).toHaveLength(RESIDENTS.length * 2);
    expect(Object.keys(HEROES).sort()).toEqual(RESIDENTS.map((r) => r.id).sort());
    // 보물은 모두 어딘가에서 나온다
    expect(TREASURES.every((t) => TRIPS.some((p) => p.treasures.includes(t.id)))).toBe(true);
    expect(BUILDING.watchtower.kind).toBe('main');
  });
  it('달 번호는 한국 시간, 지난달은 해를 넘긴다', () => {
    expect(festMonth(Date.UTC(2026, 11, 31, 15))).toBe(202701);
    expect(festMonth(Date.UTC(2026, 11, 31, 14, 59))).toBe(202612);
    expect(prevMonth(202701)).toBe(202612);
    expect(prevMonth(202612)).toBe(202611);
  });
});

describe('저장 모양', () => {
  it('cleanFun: 빈 칸은 처음 값, 이상한 값은 버리고, 제 값은 그대로 돌아온다', () => {
    expect(cleanFun({})).toEqual(newFun());
    expect(cleanFun(null)).toEqual(newFun());
    expect(cleanFun({ guest: { id: 'nope', until: 1 }, trip: { to: 'hill', crew: ['x'] }, siege: 9999, grudges: [1, null], quarrel: { a: 'ox', b: 'ox' } })).toEqual({ ...newFun(), siege: FUN.siege_stages });
    const s = town(20);
    tripGo(s, 'hill', ['rat'], T);
    storyReady(s, 'rat');
    storyRead(s, 'rat1', T);
    expect(cleanState(JSON.parse(JSON.stringify(s))).profile.fun).toEqual(s.profile.fun);
    // 복사본을 바꿔도 원본은 그대로
    const c = cloneState(s);
    c.profile.fun.trip!.crew.push('ox');
    c.profile.fun.stories.push('x');
    c.profile.fun.fest.gave = 9;
    expect([s.profile.fun.trip!.crew, s.profile.fun.stories, s.profile.fun.fest.gave]).toEqual([['rat'], ['rat1'], 0]);
  });
  it('같은 시각에 다시 읽으면 바뀌는 것이 없다 (1분마다 읽기가 저장을 부르지 않는다)', () => {
    const s = town(20);
    const c = cloneState(s);
    settle(c, T + 60_000);
    expect(unchanged(s, c)).toBe(true);
  });
});
const storyReady = (s: VillageState, who: ResidentId, lv = 2) => (s.residents.find((r) => r.id === who)!.affinity = AFF_NEED[lv - 1]);

describe('손님', () => {
  it('레벨 3부터 오고, 6시간 뒤 떠나고, 맞으면 3시간 뒤 다음 손님', () => {
    expect(town(2).profile.fun.guest).toBeNull();
    const s = town(10);
    expect(s.profile.fun.guest).not.toBeNull();
    guest(s, 'child');
    // 보이던 손님이 아니면 거절
    expect(why(() => guestPick(s, 1, T, 1, id, 'fox'))).toBe('no guest');
    const g = guestPick(s, 1, T, 1, id);
    expect(g.res).toEqual({ coin: amt(5, 10) });
    expect(s.profile.fun).toMatchObject({ guest: null, guestNext: T + FUN.guest_gap, met: ['child'] });
    expect(why(() => guestPick(s, 1, T, 1, id))).toBe('no guest');
    settle(s, T + FUN.guest_gap - 1);
    expect(s.profile.fun.guest).toBeNull();
    settle(s, T + FUN.guest_gap);
    expect(s.profile.fun.guest).not.toBeNull();
  });
  it('모자라면 거절하고 손님은 그대로, 그냥 보내면 아무 일도 없다', () => {
    const s = town(10);
    guest(s, 'child');
    s.profile.resources.rice = 0;
    expect(why(() => guestPick(s, 0, T, 1, id))).toBe('not enough');
    expect(s.profile.fun.guest).not.toBeNull();
    const coin = s.profile.resources.coin;
    guestPick(s, 2, T, 1, id);
    expect([s.profile.resources.coin, s.profile.fun.met]).toEqual([coin, []]);
  });
  it('여덟 손님의 선택지가 모두 돌아가고, 다 만나면 도깨비 박을 한 번만 받는다', () => {
    const s = town(20);
    s.buildings.push({ ...s.buildings[0], id: 'w', type: 'paddy', level: 1, x: 12, y: 12, state: 'building', startAt: T, finishAt: T + 3 * HOUR });
    for (const pick of [0, 1]) {
      for (const g of GUESTS) {
        guest(s, g.id);
        guestPick(s, pick, T, seq * 31 + 5, id);
      }
    }
    expect(s.buildings.filter((b) => b.type === 'prize_gourd')).toHaveLength(1);
    expect(s.buildings.find((b) => b.id === 'w')!.finishAt).toBe(T + HOUR);
    expect(Object.values(s.profile.resources).every((n) => Number.isSafeInteger(n) && n >= 0)).toBe(true);
  });
  it('도깨비 상자: 오래 하면 엽전이 조금 는다 (가장 좋은 장사는 아니다)', () => {
    let sum = 0;
    for (let i = 0; i < 400; i++) {
      const s = town(10);
      guest(s, 'dokkaebi');
      const before = s.profile.resources.coin;
      guestPick(s, 0, T, i * 7919, id);
      sum += s.profile.resources.coin - before;
    }
    expect(sum / 400).toBeGreaterThan(0);
    expect(sum / 400).toBeLessThan(amt(30, 10));
  });
  it('목수: 짓는 일이 없으면 거절', () => {
    const s = town(10);
    guest(s, 'carpenter');
    expect(why(() => guestPick(s, 0, T, 1, id))).toBe('no work now');
    // 돌 칸이 가득하면 나무만 내는 일이 없게 거절
    s.profile.resources.stone = 1e6;
    const wood = s.profile.resources.wood;
    expect(why(() => guestPick(s, 1, T, 1, id))).toBe('storage full');
    expect(s.profile.resources.wood).toBe(wood);
    s.profile.resources.stone = 0;
  });
});

describe('이야기와 다툼', () => {
  it('친밀도 단계가 되면 열리고 한 번만 받는다', () => {
    const s = town(10);
    expect(freshStories(s)).toEqual([]);
    expect(why(() => storyRead(s, 'rat1', T))).toBe('no story');
    storyReady(s, 'rat', 4);
    expect(freshStories(s).map((x) => x.id)).toEqual(['rat1', 'rat2']);
    expect(storyRead(s, 'rat2', T).res).toEqual({ coin: 200 });
    expect(why(() => storyRead(s, 'rat2', T))).toBe('no story');
  });
  it('다툼: 다른 두 주민, 떡을 나누면 둘 다 · 편들면 한쪽, 하루 안 말리면 스스로 풀린다', () => {
    const s = town(10);
    const q = s.profile.fun.quarrel!;
    expect(q.a).not.toBe(q.b);
    const aff = (who: string) => s.residents.find((r) => r.id === who)!.affinity;
    expect(why(() => quarrelEnd(s, 'cake', T, id, ['cat', 'dog']))).toBe('no quarrel');
    quarrelEnd(s, 'cake', T, id);
    expect([aff(q.a), aff(q.b)]).toEqual([FUN.quarrel_both, FUN.quarrel_both]);
    expect(why(() => quarrelEnd(s, 'a', T, id))).toBe('no quarrel');
    settle(s, T + FUN.quarrel_gap);
    const q2 = s.profile.fun.quarrel!;
    const was = aff(q2.b);
    quarrelEnd(s, 'b', T + FUN.quarrel_gap, id);
    expect(aff(q2.b)).toBe(was + FUN.quarrel_side);
  });
  it('친밀도가 5단계가 되면 이 길로도 선물을 받는다', () => {
    const s = town(10);
    const q = s.profile.fun.quarrel!;
    s.residents.find((r) => r.id === q.a)!.affinity = AFF_NEED[4] - 1;
    expect(quarrelEnd(s, 'a', T, id).gifts).toEqual([`gift_${q.a}`]);
  });
});

describe('서리 지키기와 되갚기', () => {
  const A = '00000000-0000-4000-8000-0000000000a1';
  const B = '00000000-0000-4000-8000-0000000000b2';
  function pair() {
    const s = town(10);
    const v = town(10);
    v.buildings.push({ ...v.buildings[0], id: 'p', type: 'paddy', level: 5, x: 12, y: 12, collectedAt: T - 10 * HOUR });
    return { s, v };
  }
  it('멍뭉이가 지키면 −15%p · 12시간, 떡을 낸다', () => {
    const { v } = pair();
    if (!v.residents.some((r) => r.id === 'dog')) {
      expect(why(() => guardOn(v, T))).toBe('no dog');
      v.residents.push({ id: 'dog', affinity: 0, building: null, gifted: false });
    }
    const cake = v.profile.resources.cake;
    guardOn(v, T);
    expect(v.profile.resources.cake).toBe(cake - FUN.guard_cake);
    expect(why(() => guardOn(v, T))).toBe('on guard');
    expect(seoriChance(v, T)).toBe(CONST.seori_base_pct - FUN.guard_pct);
    expect(seoriChance(v, T + FUN.guard_ms)).toBe(CONST.seori_base_pct);
  });
  it('당하면 이틀 안에 한 번 되갚는다: 확률 + · 하루 횟수를 쓰지 않는다 · 되갚은 것은 다시 되갚지 않는다', () => {
    const { s, v } = pair();
    s.buildings.push({ ...s.buildings[0], id: 'p', type: 'paddy', level: 5, x: 12, y: 12, collectedAt: T - 10 * HOUR });
    expect(seori(s, A, v, B, 'p', T, 0).ok).toBe(true);
    expect(v.profile.fun.grudges.map((g) => g.who)).toEqual([A]);
    v.profile.seoriDay = kstDay(T);
    v.profile.seoriDone = ['x', 'y', 'z'];
    expect(seoriBlock(v, B, s, A, T)).toBeNull();
    expect(seoriChance(s, T, A, v)).toBe(CONST.seori_base_pct + FUN.grudge_pct);
    expect(seori(v, B, s, A, 'p', T, 0).ok).toBe(true);
    expect([v.profile.fun.grudges, s.profile.fun.grudges, v.profile.seoriDone.length]).toEqual([[], [], 3]);
    expect(seoriBlock(v, B, s, A, T)).toBe('seori limit');
  });
  it('이틀이 지나면 되갚을 수 없다', () => {
    const { s, v } = pair();
    seori(s, A, v, B, 'p', T, 0);
    settle(v, T + FUN.grudge_ms);
    expect(v.profile.fun.grudges).toEqual([]);
  });
  it('덫: 들키면 더 물고, 그만큼 없으면 서리하지 못한다', () => {
    const { s, v } = pair();
    v.buildings.push({ ...v.buildings[0], id: 'sn', type: 'snare', level: 1, x: 5, y: 5 });
    expect(seoriFine(v)).toBe(CONST.seori_fine + FUN.snare_fine);
    s.profile.resources.coin = seoriFine(v) - 1;
    expect(seoriBlock(s, A, v, B, T)).toBe('need coin');
    s.profile.resources.coin = seoriFine(v);
    expect(seori(s, A, v, B, 'p', T, 99)).toMatchObject({ ok: false, fine: seoriFine(v) });
    expect(s.profile.resources.coin).toBe(0);
  });
});

describe('탐험', () => {
  it('도시락을 내고 다녀와서 전리품 · 친밀도를 받는다', () => {
    const s = town(10);
    const rice = s.profile.resources.rice;
    tripGo(s, 'hill', ['rat', 'ox'], T);
    expect(s.profile.resources.rice).toBe(rice - amt(6, 10) * 2);
    expect(why(() => tripGo(s, 'hill', ['tiger'], T))).toBe('on trip');
    expect(why(() => tripBack(s, T + HOUR - 1, 1, id))).toBe('not back');
    const g = tripBack(s, T + HOUR, 1, id);
    expect(g.res.wood).toBe(amt(8, 10) * 2);
    expect(s.residents.find((r) => r.id === 'rat')!.affinity).toBe(1);
    expect(s.profile.fun).toMatchObject({ trip: null, trips: 1 });
  });
  it('거절: 잠긴 곳 · 없는 주민 · 겹친 주민 · 넷', () => {
    const s = town(8);
    expect(why(() => tripGo(s, 'palace', ['rat'], T))).toBe('locked');
    expect(why(() => tripGo(s, 'hill', ['cat'], T))).toBe('no resident');
    expect(why(() => tripGo(s, 'hill', ['rat', 'rat'], T))).toBe('bad crew');
    expect(why(() => tripGo(s, 'hill', ['rat', 'ox', 'tiger', 'rabbit'], T))).toBe('bad crew');
    expect(why(() => tripGo(s, 'hill', [], T))).toBe('bad crew');
  });
  it('보물 4 · 8가지에 장식물, 다 모은 곳에서는 엽전', () => {
    const s = town(20);
    let t = T;
    for (let i = 0; i < 400 && s.profile.fun.treasures.length < TREASURES.length; i++) {
      const p = TRIPS[i % TRIPS.length];
      s.profile.resources = { ...s.profile.resources, rice: 400, cake: 200 };
      tripGo(s, p.id, ['rat', 'ox', 'tiger'], t);
      t += p.hours * HOUR;
      tripBack(s, t, i * 104729, id);
    }
    expect(s.profile.fun.treasures).toHaveLength(8);
    for (const type of ['prize_ginseng', 'prize_shell']) expect(s.buildings.filter((b) => b.type === type)).toHaveLength(1);
  });
});

describe('요괴 습격', () => {
  it('같은 씨앗이면 같은 결과, 요괴는 단계마다 정해져 있다', () => {
    const s = villageAt(12, true);
    const o = siegeSetup(s, 9, autoPosts(s, 9), 77);
    expect(runSiege(o)).toEqual(runSiege(JSON.parse(JSON.stringify(o))));
    expect(siegeWaves(10).filter((w) => YOKAI[w.id].boss)).toHaveLength(1);
    expect(siegeWaves(11).filter((w) => YOKAI[w.id].boss)).toHaveLength(0);
  });
  it('자리는 모두 정수 · 땅 둘레 안이고, 150초 안에 끝난다', () => {
    for (const [lv, stage] of [[5, 3], [15, 14], [30, 30], [5, 30]]) {
      const s = villageAt(lv, true);
      const sim = new Siege(siegeSetup(s, stage, autoPosts(s, stage), 5));
      while (!sim.done) {
        sim.step();
        for (const u of [...sim.foes, ...sim.heroes]) if (![u.x, u.y, u.hp].every(Number.isSafeInteger)) throw new Error(`${u.id} ${u.x} ${u.y} ${u.hp}`);
      }
      expect(sim.t).toBeLessThanOrEqual(1500);
    }
  });
  it('난이도: 레벨에 맞는 단계까지 이기고, 망루와 덫을 갖추면 더 멀리 간다', () => {
    const at = (lv: number, full: boolean) => bestStage(villageAt(lv, full), 5);
    expect(at(5, false)).toBeGreaterThanOrEqual(3);
    expect(at(5, true)).toBeLessThanOrEqual(10);
    expect(at(30, true)).toBe(30);
    expect(at(30, false)).toBeLessThan(30);
  });
  it('이기면 전리품, 처음 막은 단계는 두 배 + 5단계 승전고, 하루 세 번까지 · 지면 그대로', () => {
    const s = villageAt(20, true);
    s.profile.level = 20;
    expect(storageCap(s)).toBeGreaterThan(0);
    const fight = (stage: number, at = T) => siegeFight(s, stage, autoPosts(s, stage), at, 1, id);
    expect(why(() => fight(2))).toBe('bad stage');
    const a = fight(1);
    expect(a).toMatchObject({ win: true, first: true, paid: true, stage: 1, lv: 20 });
    expect(a.res.coin).toBe(siegeLoot(1, true).coin);
    expect(siegeNext(s)).toBe(2);
    for (let i = 2; i <= 5; i++) expect(fight(i).paid).toBe(true);
    expect(siegeLeft(s, T)).toBe(0);
    expect(s.buildings.filter((b) => b.type === 'prize_drum')).toHaveLength(1);
    // 오늘 몫이 끝난 뒤 이미 막은 단계: 이겨도 전리품 없음
    expect(fight(3)).toMatchObject({ win: true, first: false, paid: false, res: {} });
    expect(fight(3, T + 24 * HOUR)).toMatchObject({ paid: true, first: false });
    // 혼자서 30단계 → 진다, 아무것도 잃지 않는다
    s.profile.fun.siege = 29;
    const before = JSON.stringify(s.profile.resources);
    expect(siegeFight(s, 30, autoPosts(s, 30).slice(0, 1), T + 24 * HOUR, 1, id).win).toBe(false);
    expect([JSON.stringify(s.profile.resources), s.profile.fun.siege]).toEqual([before, 29]);
  });
  it('거절: 탐험 간 주민 · 너무 많이 · 회관 위 · 땅 밖 · 같은 자리', () => {
    const s = villageAt(12, true);
    const p = autoPosts(s, 1);
    expect(p.length).toBe(siegeCrewMax(s));
    const go = (posts: typeof p) => why(() => siegeFight(s, 1, posts, T, 1, id));
    const hall = s.buildings[0];
    expect(go([{ ...p[0], x: hall.x, y: hall.y }])).toBe('bad post');
    expect(go([{ ...p[0], x: -1 }])).toBe('bad post');
    expect(go([{ ...p[0], x: 1.5 }])).toBe('bad post');
    expect(go([p[0], { ...p[1], x: p[0].x, y: p[0].y }])).toBe('bad post');
    expect(go([p[0], p[0]])).toBe('bad crew');
    expect(go([])).toBe('bad crew');
    s.profile.resources.rice = 400;
    tripGo(s, 'hill', [p[0].id], T);
    expect(go(p)).toBe('bad crew');
    expect(autoPosts(s, 1).some((x) => x.id === p[0].id)).toBe(false);
  });
});

describe('축제', () => {
  const totals = (now: number, old = 0) => ({ now, old });
  it('하루 60개까지 내고, 10개 이상 낸 사람이 모인 단계의 보상을 한 번씩 받는다', () => {
    const s = town(10);
    expect(why(() => festClaim(s, 'now', totals(5000), T, id))).toBe('fest min');
    festGive(s, 59, T);
    expect(why(() => festGive(s, 2, T))).toBe('fest limit');
    festGive(s, 1, T);
    expect(why(() => festClaim(s, 'now', totals(FEST_GOALS[0] - 1), T, id))).toBe('not done');
    expect(festClaim(s, 'now', totals(FEST_GOALS[0]), T, id).res).toEqual({ coin: amt(40, 10) });
    expect(why(() => festClaim(s, 'now', totals(FEST_GOALS[0]), T, id))).toBe('not done');
    const g = festClaim(s, 'now', totals(FEST_GOALS[2]), T, id);
    expect(g.gifts).toEqual([festDecor(202612)]);
    s.profile.resources.cake = 100;
    expect(festGive(s, 60, T + 24 * HOUR)).toBe(60);
  });
  it('달이 바뀌면 지난달 것으로 넘어가고, 그 다음 달에는 사라진다. 이미 있는 장식물은 엽전으로', () => {
    const s = town(10);
    festGive(s, 20, T);
    const jan = Date.UTC(2027, 0, 5);
    settle(s, jan);
    expect(s.profile.fun.festOld).toEqual({ id: 202612, gave: 20, got: 0 });
    s.buildings.push({ ...s.buildings[0], id: 'have', type: festDecor(202612), state: 'stored' });
    const g = festClaim(s, 'old', totals(0, 9999), jan, id);
    expect([g.gifts, g.res.coin]).toEqual([[], amt(40, 10) + amt(80, 10) + amt(120, 10)]);
    settle(s, Date.UTC(2027, 1, 5));
    expect(s.profile.fun.festOld).toEqual({ id: 202701, gave: 0, got: 0 });
  });
});

describe('동작 (runAction)', () => {
  it('이상한 인자는 거절하고, 씨앗은 기기에서 받지 않는다', () => {
    const s = town(10);
    const ctx = { newId: id, seed: 1, fest: { now: 0, old: 0 } };
    expect(why(() => runAction(s, 'siege_fight', [1, 'x'], T, ctx))).toBe('bad input');
    expect(why(() => runAction(s, 'siege_fight', [1, [['nope', 0, 0]]], T, ctx))).toBe('bad crew');
    expect(why(() => runAction(s, 'trip_go', ['hill', [1]], T, ctx))).toBe('bad input');
    expect(why(() => runAction(s, 'fest_give', [-5], T, ctx))).toBe('bad input');
    expect(why(() => runAction(s, 'guest_pick', [7, s.profile.fun.guest?.id], T, ctx))).toBe('bad input');
    expect(why(() => runAction(s, 'fest_claim', ['x'], T, ctx))).toBe('bad input');
    expect(runAction(s, 'fest_give', [5], T, ctx).out).toEqual({ gave: 5 });
  });
});
