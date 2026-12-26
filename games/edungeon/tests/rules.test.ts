import { describe, expect, it } from 'vitest';
import { BOUNTIES, DIFFS, ELEMS, GRADES, K, KNIGHTS, OPTS, REGIONS, SLOTS } from '../../../supabase/functions/_shared/edungeon/data.ts';
import { genFloor, goalOf } from '../../../supabase/functions/_shared/edungeon/floor.ts';
import { Rng } from '../../../supabase/functions/_shared/edungeon/rng.ts';
import { cleanState, dayOf, enhanceCost, floorOf, floorsOpen, newState, rollItem, runAction, skillPoints, statsOf, xpNeed, type ActionId, type EdState } from '../../../supabase/functions/_shared/edungeon/rules.ts';

const T0 = 1_800_000_000_000;
function game(seed = 1) {
  const rng = new Rng(seed); let n = 0;
  const g = {
    now: T0, st: newState(T0, seed),
    act(a: ActionId, ...args: unknown[]) { const r = runAction(g.st, a, args, { now: g.now, rnd: () => rng.next(), uuid: () => `u${n++}` }); g.st = r.state; return r; },
    /** 층 하나를 다 잡고 깬 것으로 */
    clear(region: number, floor: number, diff = 0, ms = 120_000) { g.act('start', 'story', region, floor, diff); return g.win(ms); },
    win(ms = 120_000) { const run = g.st.run!, all = floorOf(run).mobs.map((_, i) => i); g.now += ms; return g.act('finish', run.id, { won: true, ms, kills: all, picks: Object.keys(run.drops).map(Number), pots: 0 }); },
  };
  return g;
}
const why = (f: () => unknown): string => { try { f(); return ''; } catch (e) { return (e as Error).message; } };

describe('층 만들기', () => {
  it('씨앗이 같으면 똑같고, 모든 몬스터까지 걸어갈 수 있다', () => {
    for (let s = 1; s <= 150; s++) for (const boss of [false, true]) {
      const f = genFloor(s * 7919, 1 + (s % 10), boss);
      expect(genFloor(s * 7919, 1 + (s % 10), boss)).toEqual(f);
      const seen = new Uint8Array(f.w * f.h), q = [(f.start.z | 0) * f.w + (f.start.x | 0)]; seen[q[0]] = 1;
      for (let i = 0; i < q.length; i++) for (const c of [q[i] - 1, q[i] + 1, q[i] - f.w, q[i] + f.w]) if (f.cells[c] && !seen[c]) { seen[c] = 1; q.push(c); }
      for (const m of f.mobs) expect(seen[(m.z | 0) * f.w + (m.x | 0)]).toBe(1);
      const last = f.mobs[goalOf(f)];
      expect(boss ? last.role === 'boss' : last.trait > 0).toBe(true);
      if (!boss) { expect(f.rooms.length).toBeGreaterThanOrEqual(5); expect(f.rooms.length).toBeLessThanOrEqual(7); }
    }
  });
  it('첫 층에는 돌격형만 나온다', () => { const f = genFloor(5, 1, false); expect(f.mobs.slice(0, -1).filter((m) => !m.trait).every((m) => m.role === 'rush')).toBe(true); });
});

describe('표', () => {
  it('등급 확률의 합은 100%', () => expect(GRADES.reduce((a, g) => a + g.pct, 0)).toBeCloseTo(100));
  it('기사 넷, 기술 넷, 갈래 둘 · 지역 넷', () => { expect(ELEMS.every((e) => KNIGHTS[e].skills.length === 4 && KNIGHTS[e].skills.every((s) => s.br.length === 2))).toBe(true); expect(REGIONS).toHaveLength(4); });
});

describe('장비', () => {
  it('등급 비율이 표와 맞고 옵션 수 · 값이 범위 안이다', () => {
    const st = newState(T0, 1), r = new Rng(3), n = [0, 0, 0, 0, 0], N = 40_000;
    for (let i = 0; i < N; i++) { const it = rollItem(st, r, 10); n[it.g]++; expect(it.o.length).toBe(it.g === 4 ? 3 : GRADES[it.g].opts); for (const [o, v] of it.o) { expect(v).toBeGreaterThanOrEqual(OPTS[o].v[0]); expect(v).toBeLessThanOrEqual(OPTS[o].v[1]); } expect(it.j.length).toBe(GRADES[it.g].sockets); }
    GRADES.forEach((g, i) => expect(Math.abs((n[i] / N) * 100 - g.pct)).toBeLessThan(0.8));
  });
  it('200개 동안 전설이 없으면 다음 장비는 전설', () => { const g = game(); g.st.pity = K.pity; g.act('start', 'story', 0, 1, 0); const first = Object.keys(g.st.run!.drops).map(Number).sort((a, b) => a - b)[0]; expect(g.st.run!.drops[first].g).toBe(4); });
  it('강화에 실패해도 장비는 남고, +10까지만', () => {
    const g = game(); g.st.gold = g.st.dust = 1e9; const id = g.st.eq.weapon.id;
    let fails = 0;
    for (let i = 0; i < 400 && g.st.eq.weapon.e < K.maxEnh; i++) { const before = g.st.eq.weapon.e; const r = g.act('enhance', id); if (!r.out.ok) { fails++; expect(g.st.eq.weapon.e).toBe(before); } }
    expect(g.st.eq.weapon.e).toBe(K.maxEnh); expect(fails).toBeGreaterThan(0);
    expect(why(() => g.act('enhance', id))).toBe('max');
  });
  it('재료가 모자라면 강화할 수 없다', () => { const g = game(); g.st.gold = 0; expect(why(() => g.act('enhance', g.st.eq.weapon.id))).toBe('no gold'); expect(enhanceCost(g.st.eq.weapon).gold).toBeGreaterThan(0); });
  it('끼우고 빼고 · 잠근 것은 분해되지 않는다', () => {
    const g = game(), a = rollItem(g.st, new Rng(1), 5, { force: 2 }), b = rollItem(g.st, new Rng(2), 5, { force: 2 }); a.s = b.s = 'ring'; g.st.bag = [a, b];
    g.act('equip', a.id); g.act('equip', b.id); expect(g.st.eq.ring1.id).toBe(a.id); expect(g.st.eq.ring2.id).toBe(b.id);
    g.act('unequip', 'ring1'); g.act('lock', a.id); expect(why(() => g.act('melt', [a.id]))).toBe('no item'); expect(g.st.bag).toHaveLength(1);
    g.act('lock', a.id); g.act('melt', [a.id]); expect(g.st.bag).toHaveLength(0); expect(g.st.dust).toBeGreaterThan(0);
  });
  it('보석: 넣고 빼고 셋을 합친다', () => {
    const g = game(), it = rollItem(g.st, new Rng(1), 5, { force: 4 }); it.s = 'weapon'; g.st.bag = [it]; g.act('equip', it.id); g.st.gems = { fire1: 4 }; g.st.gold = 1e6;
    const atk = statsOf(g.st).atk; g.act('gem', it.id, 0, 'fire1'); expect(statsOf(g.st).atk).toBeGreaterThan(atk);
    g.act('gemUp', 'fire1'); expect(g.st.gems).toEqual({ fire2: 1 });
    g.act('gem', it.id, 0, null); expect(g.st.gems.fire1).toBe(1);
    expect(why(() => g.act('gem', it.id, 0, '__proto__'))).toBe('no gem');
  });
  it('보관함으로 옮긴다', () => { const g = game(), it = rollItem(g.st, new Rng(1), 5); g.st.bag = [it]; g.act('stash', it.id, true); expect([g.st.bag.length, g.st.stash.length]).toEqual([0, 1]); g.act('stash', it.id, false); expect([g.st.bag.length, g.st.stash.length]).toEqual([1, 0]); });
});

describe('층 결과 검사', () => {
  it('정상 결과는 경험치 · 골드 · 장비를 주고, 다시 보내도 한 번만 준다', () => {
    const g = game(); const id = (g.act('start', 'story', 0, 1, 0), g.st.run!.id); g.win();
    expect(g.st.cleared[0][0]).toBe(1); expect(g.st.last!.xp).toBeGreaterThan(0); const gold = g.st.gold, bag = g.st.bag.length;
    g.act('finish', id, { won: true, ms: 1, kills: [], picks: [], pots: 0 }); expect(g.st.gold).toBe(gold); expect(g.st.bag.length).toBe(bag);
  });
  it('말이 안 되는 결과는 거절한다', () => {
    const g = game(); g.act('start', 'story', 0, 1, 0); const run = g.st.run!, all = floorOf(run).mobs.map((_, i) => i), no = all.find((i) => !run.drops[i])!;
    const send = (q: object, wait = 60_000) => { g.now = T0 + wait; return why(() => g.act('finish', run.id, { won: true, ms: 50_000, kills: all, picks: [], pots: 0, ...q })); };
    expect(send({}, 10_000)).toBe('bad result'); // 시계보다 오래 싸웠다
    expect(send({ ms: 5000 })).toBe('bad result'); // 너무 빨리 깼다
    expect(send({ kills: all.slice(0, -1) })).toBe('bad result'); // 목표를 안 잡고 이겼다
    expect(send({ picks: [no] })).toBe('bad result'); // 떨어지지 않은 장비
    expect(send({ kills: [...all, 0] })).toBe('bad input'); // 같은 몬스터를 두 번
    expect(send({ kills: [9999] })).toBe('bad input');
    expect(send({ pots: 9 })).toBe('bad input');
    expect(send({ won: false, ms: 1000 })).toBe('bad result'); // 1초에 모두
    expect(send({})).toBe('');
  });
  it('쓰러져도 주운 장비와 경험치는 남지만 층은 깨지지 않는다', () => {
    const g = game(); g.act('start', 'story', 0, 1, 0); const run = g.st.run!, d = Number(Object.keys(run.drops)[0]); g.now += 60_000;
    g.act('finish', run.id, { won: false, ms: 50_000, kills: [d], picks: [d], pots: 1 });
    expect(g.st.cleared[0][0]).toBe(0); expect(g.st.bag).toHaveLength(1); expect(g.st.xp).toBeGreaterThan(0);
  });
  it('가방이 넘치면 좋은 것부터 넣고 나머지는 분해한다', () => {
    const g = game(); for (let i = 0; i < K.bag - 1; i++) g.st.bag.push(rollItem(g.st, new Rng(i), 1));
    g.clear(0, 1); expect(g.st.bag).toHaveLength(K.bag); expect(g.st.last!.melted).toBeGreaterThan(0); expect(g.st.last!.dust).toBeGreaterThan(0);
  });
});

describe('진행', () => {
  it('10층 보스가 다음 지역 · 기사 · 심연 · 악몽을 열고 희귀 이상을 준다', () => {
    const g = game(); g.act('knight', 'fire'); expect(why(() => g.act('start', 'story', 1, 1, 0))).toBe('locked'); expect(why(() => g.act('start', 'abyss', 1))).toBe('locked'); expect(why(() => g.act('knight', 'water'))).toBe('locked');
    for (let f = 1; f <= 10; f++) g.clear(0, f);
    expect(g.st.last!.items.some((x) => x.g >= 2)).toBe(true); expect(g.st.last!.unlocked.length).toBeGreaterThanOrEqual(3);
    g.act('knight', 'water'); g.clear(1, 1); g.act('start', 'story', 0, 1, 1); expect(g.st.run!.diff).toBe(1);
  });
  it('처음 한 번은 아무 기사나 고르고, 나머지는 지역 보스를 깰 때마다 차례로 열린다', () => {
    for (const first of ELEMS) {
      const g = game(), rest = ELEMS.filter((e) => e !== first); expect(g.st.first).toBe(null); g.act('knight', first); expect([g.st.first, g.st.knight]).toEqual([first, first]);
      for (const e of rest) expect(why(() => g.act('knight', e))).toBe('locked');
      for (let f = 1; f <= 10; f++) g.clear(0, f);
      expect(g.st.last!.unlocked).toContain(KNIGHTS[rest[0]].name); g.act('knight', rest[0]); expect(g.st.first).toBe(first); expect(why(() => g.act('knight', rest[1]))).toBe('locked'); g.act('knight', first);
    }
  });
  it('고르는 화면이 없던 때의 저장은 불 기사로 이어 간다', () => {
    const old = newState(T0, 1) as Partial<EdState>; delete old.first; expect(cleanState(old, T0).first).toBe(null);
    old.cleared![0][0] = 3; expect(cleanState(old, T0).first).toBe('fire');
  });
  it('순간이동 지점: 1 · 5 · 10층과 이어서 할 층만', () => { const g = game(); g.st.cleared[0][0] = 7; expect(floorsOpen(g.st, 0, 0)).toEqual([1, 5, 8]); g.st.cleared[0][0] = 10; expect(floorsOpen(g.st, 0, 0)).toEqual([1, 5, 10]); expect(why(() => g.act('start', 'story', 0, 3, 0))).toBe('locked'); });
  it('레벨은 지역마다의 최고 레벨을 넘지 않는다', () => { const g = game(); g.st.lv = 30; g.st.xp = xpNeed(30) - 1; g.clear(0, 1); expect(g.st.lv).toBe(30); });
  it('심연: 한 깊이씩, 제한 시간 안에만 · 같은 깊이는 빠른 시간', () => {
    const g = game(); g.st.cleared[0][0] = 10; g.act('start', 'abyss', 1); g.win(200_000); expect(g.st.abyss).toEqual({ best: 1, ms: 200_000 });
    g.act('start', 'abyss', 1); g.win(150_000); expect(g.st.abyss.ms).toBe(150_000);
    expect(why(() => g.act('start', 'abyss', 3))).toBe('locked'); g.act('start', 'abyss', 2); expect(why(() => g.win(300_000))).toBe('bad result');
  });
});

describe('기술', () => {
  it('레벨마다 1점, 5등급에 갈래, 골드로 초기화', () => {
    const g = game(); expect(why(() => g.act('skill', 0))).toBe('no point'); g.st.lv = 11; g.st.gold = 1e5; expect(skillPoints(g.st, 'fire')).toBe(10);
    expect(why(() => g.act('branch', 1, 0))).toBe('rank low'); g.act('skill', 1, 5); g.act('branch', 1, 0); expect(why(() => g.act('branch', 1, 1))).toBe('chosen');
    g.act('skillReset'); expect(skillPoints(g.st, 'fire')).toBe(10); expect(g.st.sk.fire.b).toEqual([-1, -1, -1, -1]);
  });
});

describe('하루', () => {
  it('새벽 5시(한국)에 바뀐다', () => { const five = Date.UTC(2026, 11, 25, 20); expect(dayOf(five) - dayOf(five - 1)).toBe(1); });
  it('현상금은 다 해야 받고 한 번만 받는다', () => {
    const g = game(); g.st.bounty = { day: dayOf(g.now), ids: [0, 1, 2], n: [BOUNTIES[0].goal, 0, 0], got: [0, 0, 0] };
    g.act('bounty', 0); expect(why(() => g.act('bounty', 0))).toBe('claimed'); expect(why(() => g.act('bounty', 1))).toBe('not yet');
    g.now += 86_400_000; g.act('ping'); expect(g.st.bounty.got).toEqual([0, 0, 0]);
  });
  it('상점은 하루 여섯 개, 산 것은 없어진다', () => { const g = game(); g.st.gold = 1e7; g.act('buy', 0); expect(g.st.shop.items[0]).toBeNull(); expect(why(() => g.act('buy', 0))).toBe('no item'); });
});

it('이상한 입력은 모두 규칙 오류로 끝난다', () => {
  const g = game(); const bad = [undefined, null, -1, 1.5, 'x', {}, [], '__proto__', 1e99, NaN];
  for (const a of ['start', 'finish', 'equip', 'unequip', 'melt', 'sell', 'enhance', 'gem', 'gemUp', 'skill', 'branch', 'knight', 'stash', 'lock', 'buy', 'bounty'] as ActionId[])
    for (const x of bad) for (const y of bad) { try { g.act(a, x, y, x); } catch (e) { expect((e as Error).constructor.name, `${a} ${String(x)} ${String(y)}: ${(e as Error).stack}`).toBe('RuleError'); } }
});
it('빠진 칸이 있는 저장도 고쳐 읽는다', () => { const s = cleanState({ lv: 9, cleared: [[3]] } as unknown as EdState, T0); expect(s.lv).toBe(9); expect(s.cleared).toHaveLength(DIFFS.length); expect(s.cleared[0]).toEqual([3, 0, 0, 0]); expect(SLOTS.length).toBe(9); });
