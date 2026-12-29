import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { BOSS_LOOT, BOUNTIES, CORE, DEEDS, DIFFS, ELEMS, GEM_FX, GEM_MAX, GEM_PLACES, GRADES, K, KNIGHTS, OPTS, PACK, REGIONS, SHRINES, SLOTS, TIER3, WELL, gemOpt, gemPlace, monsterLevel, tier3, tierFrom, tierLv, tierOf, type SlotId } from '../../../supabase/functions/_shared/edungeon/data.ts';
import { BASES, BASE_MOD, HEAVY, KINDS, PREFIX, SETS, UNIQUE, FAM_SLOTS, MASTERY, armAt, armOf, isJewel, setBase, setKind, setsAt, sockMax, tierFor, uniqAt } from '../../../supabase/functions/_shared/edungeon/gear.ts';
import { NODES, SKILL_NODE, TREE } from '../../../supabase/functions/_shared/edungeon/tree.ts';
import { PET, PETS } from '../../../supabase/functions/_shared/edungeon/pets.ts';
import { JOURNEY, MIX_N, MYTH, MYTHIC, SEASON, TIDES, WORDS, journeyReward, seasonEnd, seasonOf, tideOf } from '../../../supabase/functions/_shared/edungeon/season.ts';
import { hasArt } from '../src/ui/gearart.ts';
import { MORE, genFloor, goalOf, leastMs } from '../../../supabase/functions/_shared/edungeon/floor.ts';
import { Rng } from '../../../supabase/functions/_shared/edungeon/rng.ts';
import { EARLY_XP, addXp, killXp, baseOf, canWord, canUpgrade, upgradeCost, upgradeTo, lackOf, meets, needOf, nextDayAt, optSpan, canWear, cleanState, journeyNow, mixOf, mythOf, dayOf, enhanceCost, fits, floorOf, itemMain, sellGold, floorsOpen, newState, itemName, kindOf, nodeRank, pieceOf, rollItem, runAction, sexOf, skillNow, skillPoints, statPoints, statsOf, xpNeed, type ActionId, type EdState, type Item } from '../../../supabase/functions/_shared/edungeon/rules.ts';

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

describe('펫', () => {
  const upTo = (g: ReturnType<typeof game>, region = 0) => { for (let q = 1; q <= 5; q++) g.clear(region, q); };
  it('첫 지역의 보스가 첫 알을 꼭 주고, 첫 펫은 바로 따라나선다', () => {
    for (let s = 1; s <= 12; s++) { const g = game(s); expect(g.st.pet).toBe(-1); upTo(g); expect(g.st.pets.s).toEqual([1, 0, 0, 0, 0]); expect(g.st.pet).toBe(0); expect(g.st.last!.pet).toMatchObject({ i: 0, star: 1, isNew: true }); }
  });
  it('보스를 못 잡으면 없다', () => {
    const g = game(); for (let q = 1; q <= 4; q++) g.clear(0, q); g.act('start', 'story', 0, 5, 0); g.now += 60_000; g.act('finish', g.st.run!.id, { won: false, ms: 60_000, kills: [], picks: [], pots: 0 }); expect([g.st.pets.s[0], g.st.last!.pet]).toEqual([0, undefined]);
  });
  it('알 아니면 조각이 나오고, 조각이 모이면 알이 된다. 별이 다 차면 강화 조각으로', () => {
    const g = game(3); upTo(g); let eggs = 0;
    for (let q = 0; q < 60; q++) { const was = structuredClone(g.st.pets); g.clear(0, 5); const r = g.st.last!.pet!; if (r.star) eggs++; expect(g.st.pets.s[0]).toBeLessThanOrEqual(PET.stars); expect(g.st.pets.n[0]).toBeLessThan(PET.need); if (r.star && was.s[0] === PET.stars) expect(r.dust).toBeGreaterThan(0); else expect(r.dust).toBe(0); }
    expect(eggs).toBeGreaterThan(5); expect(g.st.pets.s[0]).toBe(PET.stars);
  });
  it('알이 나올지는 판을 시작할 때 기기에 알리지 않고, 다시 보낸 끝내기는 같은 답을 준다', () => {
    const g = game(); for (let q = 1; q <= 4; q++) g.clear(0, q); g.act('start', 'story', 0, 5, 0); expect(JSON.stringify(g.st.run)).not.toContain('egg'); const id = g.st.run!.id, r = g.win(); g.act('finish', id, r); const was = JSON.stringify([g.st.pets, g.st.last]); g.act('finish', id, r); expect(JSON.stringify([g.st.pets, g.st.last])).toBe(was); expect(g.st.pets.s[0]).toBe(1);
  });
  it('없는 펫 · 못 얻은 색은 고를 수 없고, 데려가면 능력이 오른다', () => {
    const g = game(); expect(why(() => g.act('pet', 0))).toBe('locked'); upTo(g); expect(why(() => g.act('pet', 1))).toBe('locked'); expect(why(() => g.act('pet', 0, 1))).toBe('locked'); expect(why(() => g.act('pet', 9))).toBe('bad input');
    const on = statsOf(g.st).atk; g.act('pet', -1); expect(statsOf(g.st).atk).toBeLessThan(on); g.st.pets.c[0] = 1; g.act('pet', 0, 1); expect([g.st.pet, g.st.petc]).toEqual([0, 1]);
  });
  it('캐릭터끼리 함께 쓰고, 예전 저장과 이상한 값도 읽는다', () => {
    const g = game(); upTo(g); g.act('slot', 2); expect([g.st.pets.s[0], g.st.pet]).toEqual([1, -1]); g.act('knight', 'water'); g.act('pet', 0); g.act('slot', 0); expect([g.st.pet, g.st.pets.s[0]]).toEqual([0, 1]); const c = cleanState(JSON.parse(JSON.stringify(g.st)), g.now); expect([c.pet, c.pets.s, c.alts[2]!.pet]).toEqual([0, [1, 0, 0, 0, 0], 0]);
    const old = JSON.parse(JSON.stringify(g.st)); delete old.pets; delete old.pet; delete old.petc; const o = cleanState(old, g.now); expect([o.pet, o.petc, o.pets.s]).toEqual([-1, 0, [0, 0, 0, 0, 0]]); const bad = cleanState({ ...old, pet: 3, petc: 1, pets: { s: [99, 'x', -4] } }, g.now); expect([bad.pet, bad.petc, bad.pets.s]).toEqual([-1, 0, [5, 0, 0, 0, 0]]);
    expect(PETS).toHaveLength(REGIONS.length);
  });
});

describe('조합', () => {
  const rich = (seed = 1) => { const g = game(seed); g.st.gold = 1e7; g.st.dust = 1e5; g.st.lv = 60; return g; };
  const give = (g: ReturnType<typeof game>, f: number, n: number, slot?: 'helm' | 'ring') => { const r = new Rng(f * 31 + n); return Array.from({ length: n }, () => { const it = rollItem(g.st, r, 50, { force: f, slot: slot ?? 'helm' }); g.st.bag.push(it); return it.id; }); };
  it('같은 등급을 모으면 한 등급 위 하나가 되고 재료는 사라진다', () => {
    for (let f = 0; f < 5; f++) { const g = rich(f + 1), l = give(g, f, MIX_N[f]), was = g.st.gold, it = g.act('mix', l).out.item as { g: number; s: string; l: number }; expect([it.g, it.s]).toEqual([Math.min(4, f + 1), 'helm']); if (it.g < 4) expect(it.l).toBe(50); else expect(it.l).toBeLessThanOrEqual(50); /* 전설은 제 바탕의 단계로 */ expect(g.st.bag).toHaveLength(1); expect(g.st.gold).toBeLessThan(was); }
  });
  it('수가 다르거나 등급이 섞이거나 잠갔거나 신화면 안 된다', () => {
    const g = rich(), l = give(g, 1, 4), h = give(g, 2, 1); for (const bad of [[], l.slice(0, 2), l, [...l.slice(0, 2), h[0]]]) expect(why(() => g.act('mix', bad))).toBe('bad mix');
    expect(why(() => g.act('mix', [l[0], l[0], l[1]]))).toBe('bad input'); expect(why(() => g.act('mix', [l[0], l[1], 99999]))).toBe('no item'); g.act('lock', l[0]); expect(why(() => g.act('mix', l.slice(0, 3)))).toBe('bad mix');
    expect(why(() => g.act('mix', give(g, 5, 3)))).toBe('bad mix'); g.st.gold = 0; expect(why(() => g.act('mix', l.slice(1)))).toBe('no gold');
  });
  it('같은 세트 셋은 그 세트의 다른 조각이 되고, 박힌 보석은 돌려받는다', () => {
    const g = rich(), r = new Rng(4); for (let i = 0; i < 3; i++) g.st.bag.push(rollItem(g.st, r, 40, { set: true, sets: [2] })); g.st.bag[0].j = ['fire2']; const l = g.st.bag.map((x) => x.id); expect(mixOf(g.st.bag)).toMatchObject({ set: 2 }); const it = g.act('mix', l).out.item as never; expect(pieceOf(it)).not.toBe(''); expect((it as { k: number }).k).toBe(2); expect(g.st.gems.fire2).toBe(1);
  });
  it('조합식은 보석을 쓰고 능력이 오른다. 정해진 칸의 희귀 이상에만, 다시 새기면 바뀐다', () => {
    const g = rich(), [id] = give(g, 3, 1, 'ring'), [low] = give(g, 1, 1, 'ring'), at = (w: number) => g.act('word', id, w); expect(why(() => at(4))).toBe('no gem'); for (const e of ['fire', 'water', 'wind', 'earth']) g.st.gems[e + 3] = 5; expect(why(() => at(0))).toBe('bad input'); expect(why(() => g.act('word', low, 4))).toBe('bad input');
    g.act('equip', id); const was = statsOf(g.st).skill; at(4); expect(statsOf(g.st).skill).toBe(was + 10); expect(g.st.gems.fire3).toBe(4); expect(why(() => at(4))).toBe('bad input'); at(6); expect(statsOf(g.st).skill).toBe(was);
    for (const w of WORDS) { expect(w.s.length).toBeGreaterThan(0); for (const [k, n] of Object.entries(w.gem)) { expect(k).toMatch(/^(fire|water|wind|earth)[1-5]$/); expect(n).toBeGreaterThan(0); } }
  });
});

describe('신화', () => {
  it('보통 드롭 · 뽑기에는 안 나온다', () => { const g = game(), r = new Rng(3); for (let i = 0; i < 20000; i++) expect(rollItem(g.st, r, 80, { find: 5 }).g).toBeLessThan(5); });
  it('조각을 모으면 고른 칸의 신화를 만든다', () => {
    const g = game(); g.st.lv = 80; g.st.gold = 1e7; g.st.dust = 1e5; g.st.shard = MYTHIC.need - 1; expect(why(() => g.act('forge', 'boots'))).toBe('no shard'); expect(why(() => g.act('forge', 'x'))).toBe('bad input'); g.st.shard++;
    const it = g.act('forge', 'boots').out.item as never as (typeof g.st.bag)[0]; expect([it.g, it.s, it.o.length, it.j.length, g.st.shard]).toEqual([5, 'boots', 4, 3, 0]); expect(itemName(it)).toBe(MYTH.boots.n); expect(mythOf(it)).toBe(MYTH.boots); for (const [o, v] of it.o) expect(v).toBeGreaterThanOrEqual((OPTS[o].v[0] + OPTS[o].v[1]) / 2);
    g.st.stat[g.st.knight] = needOf(it); g.act('equip', it.id); expect(statsOf(g.st).myth.boots).toBe(true); expect(Object.keys(statsOf(g.st).uniq)).toHaveLength(1); g.act('unequip', 'boots'); expect(why(() => g.act('extract', it.id))).toBe('no item'); expect(g.act('melt', [it.id]).out.shard).toBe(MYTHIC.back); expect(Object.keys(MYTH).sort()).toEqual(SLOTS.map((s) => s.id).sort());
  });
  it('보통 보스는 주지 않고, 지옥 보스는 조각과 아주 가끔 신화를 준다. 시작할 때는 알 수 없다', () => {
    const g = game(9); g.st.first = 'fire'; g.st.cleared = [[5, 5, 5, 5, 5], [5, 5, 5, 5, 5], [5, 5, 5, 5, 5]]; g.st.lv = 99; g.clear(0, 5); expect([g.st.shard, g.st.last!.myth]).toEqual([0, undefined]); let n = 0;
    for (let i = 0; i < 400; i++) { g.st.bag = []; g.st.cap.n = g.st.cap.m = 0; /* 하루 제한은 따로 본다 */ g.act('start', 'story', i % 5, 5, 2); expect(JSON.stringify(g.st.run)).not.toContain('"g":5'); g.win(); if (g.st.last!.myth) { n++; expect(g.st.bag.some((x) => x.id === g.st.last!.myth!.id)).toBe(true); } }
    expect(g.st.shard).toBe(400 * MYTHIC.bits[2]); expect(n).toBeGreaterThan(0); expect(n).toBeLessThan(14);
  });
  it('가방과 창고가 가득 차도 신화는 잃지 않는다', () => {
    const r = new Rng(1); for (let s = 0; s < 400; s++) { const g = game(s); g.st.first = 'fire'; g.st.cleared = [[5, 5, 5, 5, 5], [5, 5, 5, 5, 5], [5, 5, 5, 5, 5]]; for (const [l, c] of [[g.st.bag, K.bag], [g.st.stash, K.stash]] as const) while (l.length < c) l.push(rollItem(g.st, r, 5)); g.clear(0, 5, 2); if (!g.st.last!.myth) continue; expect(g.st.bag).toHaveLength(K.bag + 1); return; } throw new Error('신화가 한 번도 안 나왔다');
  });
});

describe('시즌', () => {
  const S0 = SEASON.at + 1000, at = (now: number, seed = 1) => { const g = game(seed); g.now = now; g.st = newState(now, seed); return g; };
  it('여덟 주마다 새벽 5시에 바뀌고, 시즌의 힘은 차례로 돈다', () => {
    expect([seasonOf(0), seasonOf(SEASON.at), seasonOf(seasonEnd(1) - 1), seasonOf(seasonEnd(1))]).toEqual([1, 1, 1, 2]); expect(new Date(SEASON.at + 9 * 3_600_000).toISOString()).toBe('2026-12-28T05:00:00.000Z'); expect(new Date(SEASON.at + 9 * 3_600_000).getUTCDay()).toBe(1); expect([tideOf(0), tideOf(1), tideOf(4), tideOf(5)]).toEqual([0, 0, 3, 0]); expect(TIDES).toHaveLength(4);
  });
  it('모든 캐릭터가 시즌의 힘을 받고, 여정 보상은 한 번씩만 받는다', () => {
    const g = at(S0); g.act('knight', 'fire'); expect(statsOf(g.st).tide).toBe(0); expect(why(() => g.act('journey', 0))).toBe('not yet');
    g.st.lv = 20; const was = g.st.gold; g.act('journey', 0); expect(g.st.gold).toBe(was + journeyReward(0).gold); expect(why(() => g.act('journey', 0))).toBe('claimed');
    g.act('slot', 1); g.act('knight', 'wind', 'm'); expect([statsOf(g.st).tide, journeyNow(g.st, 0)]).toEqual([0, 1]); g.st.lv = 20; expect(why(() => g.act('journey', 0))).toBe('claimed');
  });
  it('시즌 기록은 그 시즌에 깬 심연을 센다', () => {
    const g = at(S0); g.act('knight', 'fire'); g.st.cleared[0][0] = 5; g.st.abyss = { best: 9, ms: 5000 }; g.act('start', 'abyss', 1); g.win(); expect([g.st.abyss.best, g.st.season.best, g.st.season.ms, g.st.last!.season, g.st.last!.record]).toEqual([9, 1, 120_000, true, false]); g.act('start', 'abyss', 1); g.win(90_000); expect(g.st.season.ms).toBe(90_000);
  });
  it('시즌이 바뀌어도 초기화하지 않는다: 시즌 기록만 새로 잰다', () => {
    const g = at(S0), r = new Rng(5); g.act('knight', 'fire'); g.st.lv = 33; g.st.gold = 777; g.st.shard = 9; g.st.abyss = { best: 9, ms: 5000 }; for (let i = 0; i < 3; i++) { g.st.stash.push(rollItem(g.st, r, 5)); g.st.bag.push(rollItem(g.st, r, 5)); } g.st.season = { n: 1, best: 9, ms: 5000, got: JOURNEY.map((_, i) => (i < 2 ? 1 : 0)) }; g.act('slot', 1); g.act('knight', 'wind'); g.act('slot', 0);
    const keep = (): string => { const { season: _s, shop: _h, bounty: _b, nid: _n, cap: _c, ...x } = g.st; return JSON.stringify(x); }, was = keep(), got = [...g.st.season.got]; g.now = seasonEnd(1) + 1; g.act('ping');
    expect(keep()).toBe(was); expect(g.st.season).toEqual({ n: 2, best: 0, ms: 0, got }); expect(statsOf(g.st).tide).toBe(1);
  });
  it('예전 저장도 읽고, 여정을 모두 받으면 신화 하나를 만들 만큼 모인다', () => {
    const g = at(S0), old = JSON.parse(JSON.stringify(g.st)); for (const k of ['shard', 'season']) delete old[k]; const c = cleanState(old, S0); expect([c.shard, c.season.n]).toEqual([0, 1]); expect(JOURNEY.reduce((a, j) => a + j.shard, 0)).toBe(MYTHIC.need);
  });
});

describe('층 만들기', () => {
  it('씨앗이 같으면 똑같고, 모든 몬스터까지 걸어갈 수 있다', () => {
    for (let s = 1; s <= 150; s++) for (const boss of [false, true]) {
      const f = genFloor(s * 7919, 1 + (s % 5), boss, s % 5);
      expect(genFloor(s * 7919, 1 + (s % 5), boss, s % 5)).toEqual(f);
      const seen = new Uint8Array(f.w * f.h), q = [(f.start.z | 0) * f.w + (f.start.x | 0)]; seen[q[0]] = 1;
      for (let i = 0; i < q.length; i++) for (const c of [q[i] - 1, q[i] + 1, q[i] - f.w, q[i] + f.w]) if (f.cells[c] === 1 && !seen[c]) { seen[c] = 1; q.push(c); }
      for (const m of [...f.mobs, ...f.spots]) expect(seen[(m.z | 0) * f.w + (m.x | 0)]).toBe(1);
      const last = f.mobs[goalOf(f)];
      expect(boss ? last.role === 'boss' : last.trait > 0).toBe(true);
      if (!boss) { expect(f.rooms.length).toBeGreaterThanOrEqual(6); expect(f.rooms.length).toBeLessThanOrEqual(13 + MORE); }
      for (const t of f.traps) expect(seen[(t.z | 0) * f.w + (t.x | 0)]).toBe(1);
      for (const o of f.solid) expect(f.cells[(o.z | 0) * f.w + (o.x | 0)]).not.toBe(1);
    }
  });
  it('긴 층의 가운데에는 회복의 샘이 하나 있고, 한 무리의 돌격형은 6~10마리다', () => {
    for (let s = 1; s < 60; s++) { const f = genFloor(s * 131, 3, false, 1 + (s % 4)), w = f.spots.filter((x) => x.kind === 'shrine' && x.v === WELL); if (f.rooms.length > 6) expect(w.length).toBeLessThanOrEqual(1); expect(genFloor(s * 131, 3, false, 1, 0, true).spots.some((x) => x.v === WELL && x.kind === 'shrine')).toBe(false); }
    expect(PACK.rush).toEqual([6, 10]);
  });
  it('첫 층에는 돌격형만 나온다', () => { const f = genFloor(5, 1, false); expect(f.mobs.slice(0, -1).filter((m) => !m.trait).every((m) => m.role === 'rush')).toBe(true); });
});

describe('표', () => {
  it('등급 확률의 합은 100%', () => expect(GRADES.reduce((a, g) => a + g.pct, 0)).toBeCloseTo(100));
  it('직업 여섯, 기술 일곱, 갈래 둘 · 지역 다섯', () => { expect(ELEMS.every((e) => KNIGHTS[e].skills.length === 7 && KNIGHTS[e].skills.every((s) => s.br.length === 2))).toBe(true); expect(ELEMS).toHaveLength(6); expect(REGIONS).toHaveLength(5); });
});

describe('장비', () => {
  it('등급 비율이 표와 맞고 옵션 수 · 값이 범위 안이다', () => {
    const st = newState(T0, 1), r = new Rng(3), n = [0, 0, 0, 0, 0, 0], N = 40_000;
    for (let i = 0; i < N; i++) { const it = rollItem(st, r, 10); n[it.g]++; expect(it.o.length).toBe(it.g === 4 ? 3 : GRADES[it.g].opts); for (const [o, v] of it.o) { expect(v).toBeGreaterThanOrEqual(OPTS[o].v[0]); expect(v).toBeLessThanOrEqual(OPTS[o].v[1]); } expect(it.j.length).toBeGreaterThanOrEqual(GRADES[it.g].sockets); expect(it.j.length).toBeLessThanOrEqual(3); if (isJewel(it.s)) expect(it.j.length).toBe(GRADES[it.g].sockets); }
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
    const g = game(), it = rollItem(g.st, new Rng(1), 5, { force: 4 }); it.s = 'weapon'; g.st.bag = [it]; g.st.stat.fire = needOf(it); g.act('equip', it.id); g.st.gems = { fire1: 4 }; g.st.gold = 1e6;
    const atk = statsOf(g.st).atk; g.act('gem', it.id, 0, 'fire1'); expect(statsOf(g.st).atk).toBeGreaterThan(atk);
    g.act('gemUp', 'fire1'); expect(g.st.gems).toEqual({ fire2: 1 });
    g.act('gem', it.id, 0, null); expect(g.st.gems.fire1).toBe(1);
    expect(why(() => g.act('gem', it.id, 0, '__proto__'))).toBe('no gem');
  });
  it('보석: 같은 보석도 무기 · 방어구 · 장신구마다 효과가 다르고, 방어구에서는 공격이 나오지 않는다', () => {
    expect(SLOTS.map((s) => gemPlace(s.id))).toEqual(['weapon', 'weapon', 'armor', 'armor', 'armor', 'armor', 'armor', 'jewel', 'jewel']);
    expect(GEM_PLACES.map((p) => gemPlace(p.s))).toEqual(['weapon', 'armor', 'jewel']);
    for (const p of GEM_PLACES) expect(new Set(CORE.map((e) => GEM_FX[p.id][e][0])).size).toBe(4); // 묶음 안에서 네 보석이 서로 다른 효과
    for (const e of CORE) expect(new Set(GEM_PLACES.map((p) => gemOpt(e + 1, p.s)![0])).size).toBe(3); // 같은 보석이 묶음마다 다른 효과
    for (const s of SLOTS) for (const e of CORE) for (let l = 1; l <= GEM_MAX; l++) {
      const [o, v] = gemOpt(e + l, s.id)!; expect(OPTS[o], e + l).toBeDefined(); expect(v).toBeGreaterThan(l > 1 ? gemOpt(e + (l - 1), s.id)![1] : 0);
      if (gemPlace(s.id) === 'armor') expect(['hp', 'mana', 'speed', 'dr'], `${s.id} ${e}`).toContain(o);
      if (gemPlace(s.id) === 'jewel') expect(['atk', 'cdmg', 'skill', 'aspd'], `${s.id} ${e}`).not.toContain(o);
    }
    expect(gemOpt('fire1', 'weapon')![0]).toBe('atk'); expect(gemOpt('fire1', 'off')).toEqual(gemOpt('fire1', 'weapon')); expect(gemOpt('fire1', 'gloves')![0]).toBe('hp'); expect(gemOpt('earth5', 'boots')).toEqual(['dr', 6]);
    for (const bad of ['', 'fire', 'fire0', 'fire6', 'dark1', '__proto__1', 'constructor1']) expect(gemOpt(bad, 'weapon'), bad).toBeNull();
  });
  it('보석: 방어구에 박힌 불 · 바람 보석(옛 저장)은 그대로 남고 새 효과로 계산된다', () => {
    const g = game(), base = statsOf(g.st), raw = JSON.parse(JSON.stringify(g.st)) as EdState; raw.eq.armor.j = ['fire2', 'wind3']; raw.eq.weapon.j = ['fire2', 'zzz9'];
    const st = cleanState(raw, g.now), s = statsOf(st); expect(st.eq.armor.j).toEqual(['fire2', 'wind3']); expect(st.v).toBe(raw.v);
    const one = { ...st, eq: { ...st.eq, weapon: { ...st.eq.weapon, j: [] } } }, a = statsOf(one); // 방어구의 보석만: 공격은 그대로, 체력 · 이동 속도가 오른다
    expect(a.atk).toBe(base.atk); expect(a.cdmg).toBe(base.cdmg); expect(a.crit).toBe(base.crit); expect(a.hp).toBeGreaterThan(base.hp); expect(a.speed).toBeGreaterThan(base.speed);
    expect(s.atk).toBeGreaterThan(base.atk); expect(s.hp).toBe(a.hp); expect(Number.isFinite(s.power)).toBe(true); // 모르는 보석 열쇠는 아무 효과 없이 넘어간다
    g.st = st; g.st.gold = 1e6; g.act('gem', st.eq.armor.id, 0, null); expect(g.st.gems.fire2).toBe(1); expect(statsOf(g.st).hp).toBeLessThan(s.hp); // 빼면 보석이 그대로 돌아온다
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
    expect(send({ ms: 1900, kills: [all.length - 1] }, 1900)).toBe('bad result'); // 너무 빨리 깼다
    expect(send({ kills: all.slice(0, -1) })).toBe('bad result'); // 목표를 안 잡고 이겼다
    expect(send({ picks: [no] })).toBe('bad result'); // 떨어지지 않은 장비
    expect(send({ kills: [...all, 0] })).toBe('bad input'); // 같은 몬스터를 두 번
    expect(send({ kills: [9999] })).toBe('bad input');
    expect(send({ pots: K.potions + K.manas + 5 })).toBe('bad input');
    expect(send({ won: false, ms: 500 }, 500)).toBe('bad result'); // 0.5초에 모두
    expect(send({})).toBe('');
  });
  it('관리자 계정만 5배속으로 깰 수 있고, 접속하면 소모품이 가득하다', () => {
    const send = (admin: boolean): string => { const g = game(); g.act('start', 'story', 0, 1, 0); const run = g.st.run!, all = floorOf(run).mobs.map((_, i) => i); return why(() => runAction(g.st, 'finish', [run.id, { won: true, ms: 60_000, kills: all, picks: [], pots: 0, open: [] }], { now: run.at + 13_000, rnd: () => 7, uuid: () => 'x', admin })); };
    expect(send(false)).toBe('bad result'); expect(send(true)).toBe('');
    const g = game(), cx = { now: g.now, rnd: () => 7, uuid: () => 'x' }, plain = runAction(g.st, 'ping', [], cx).state, rich = runAction(g.st, 'ping', [], { ...cx, admin: true }).state;
    expect(plain.gold).toBe(g.st.gold); expect(rich.gold).toBeGreaterThan(1e7); expect(rich.dust).toBeGreaterThan(1e6); expect(rich.shard).toBeGreaterThan(1000); expect(rich.gems.fire5).toBe(999); expect(cleanState(rich, g.now).gems.wind1).toBe(999);
  });
  it('들어가자마자 잡았다는 보스는 치지 않는다 (조각 · 신화 · 펫을 되풀이해 받지 못하게)', () => {
    const boss = (ms: number, wait: number) => { const g = game(); g.st.lv = 80; for (const c of g.st.cleared) c.fill(5); g.act('start', 'story', 4, 5, 2); const run = g.st.run!, b = floorOf(run).mobs.findIndex((m) => m.role === 'boss'); g.now += wait; g.act('finish', run.id, { won: false, ms, kills: [b], picks: run.drops[b] ? [b] : [], pots: 0, open: [] }); return [g.st.shard, g.st.tot.bosses, g.st.bag.length > 0, !!g.st.last!.pet]; };
    expect(boss(0, 300)).toEqual([0, 0, false, false]); expect(boss(4000, 1500)).toEqual([0, 0, false, false]); expect(boss(26_000, 26_000)).toEqual([MYTHIC.bits[2], 1, true, true]);
    // 이어서 하면 다섯까지는 몰아서, 그 뒤로는 8초에 하나꼴 (캐릭터를 바꿔도 같다)
    const g = game(); g.st.lv = 80; for (const c of g.st.cleared) c.fill(5); const from = g.now;
    for (let i = 0; i < 40; i++) { g.act('start', 'story', 4, 5, 2); const run = g.st.run!, b = floorOf(run).mobs.findIndex((m) => m.role === 'boss'); const ms = leastMs(floorOf(run)) + 50; g.now += ms; g.act('finish', run.id, { won: false, ms, kills: [b], picks: [], pots: 0, open: [] }); }
    expect(g.st.tot.bosses).toBeLessThanOrEqual(5 + (g.now - from) / 8000); expect(g.st.tot.bosses).toBeGreaterThan(20); const was = g.st.pace; g.act('slot', 1); expect(g.st.pace).toBe(was);
  });
  it('신화 조각과 바로 떨어지는 신화는 하루에 정해진 만큼만 (계정마다, 새벽 5시에 다시)', () => {
    const g = game(); g.st.lv = 80; for (const c of g.st.cleared) c.fill(5); let drops = 0;
    const boss = () => { const p = g.st.cap.day; g.act('start', 'story', 4, 5, 2); const run = g.st.run!, b = floorOf(run).mobs.findIndex((m) => m.role === 'boss'); g.now += 20_000; g.act('finish', run.id, { won: false, ms: 20_000, kills: [b], picks: [], pots: 0, open: [] }); if (g.st.cap.day === p && g.st.last!.myth) drops++; };
    g.now = nextDayAt(g.now) + 1; g.act('ping'); const day = g.st.cap.day; for (let i = 0; i < 49; i++) boss(); expect([g.st.shard, g.st.last!.full]).toEqual([98, undefined]); boss(); expect([g.st.shard, g.st.last!.full]).toEqual([MYTHIC.day, true]); boss(); expect([g.st.shard, g.st.last!.shard, g.st.last!.full]).toEqual([MYTHIC.day, undefined, true]);
    for (let i = 0; i < 900; i++) boss(); expect(g.st.cap.day).toBe(day); expect(g.st.shard).toBe(MYTHIC.day); expect(drops).toBe(MYTHIC.dayDrop);
    const was = { ...g.st.cap }; g.act('slot', 1); expect(g.st.cap).toEqual(was); g.now = nextDayAt(g.now) + 1; g.act('ping'); expect(g.st.cap).toMatchObject({ n: 0, m: 0 });
    const old = JSON.parse(JSON.stringify(g.st)); delete old.cap; delete old.pace; expect(cleanState(old, g.now)).toMatchObject({ cap: { day: 0, n: 0, m: 0 }, pace: 0 });
  });
  it('싸우지 않고 깼다고 되풀이해도 빨리 나아가지 못한다', () => {
    // 처치 수는 지난 시간만큼만
    const g = game(); g.act('start', 'story', 0, 1, 0); const id = g.st.run!.id, n = floorOf(g.st.run!).mobs.length - 1; g.now += 400;
    expect(why(() => g.act('finish', id, { won: false, ms: 400, kills: Array.from({ length: Math.min(n, 40) }, (_, i) => i), picks: [], pots: 0, open: [] }))).toBe('bad result');
    // 새로 깬 층은 다섯까지는 몰아서, 그 뒤로는 10초에 하나꼴 (캐릭터를 바꿔도 같다)
    const q = game(); q.st.lv = 80; const from = q.now; let done = 0;
    for (let i = 0; i < 60; i++) { const r = q.st.cleared[0].findIndex((c) => c < 5); if (r < 0) break; q.act('start', 'story', r, q.st.cleared[0][r] + 1, 0); const run = q.st.run!, f = floorOf(run), ms = leastMs(f); q.now += ms; try { q.act('finish', run.id, { won: true, ms, kills: [goalOf(f)], picks: [], pots: 0, open: [] }); done++; } catch { /* 걸음에 걸렸다 */ } }
    expect(done).toBeGreaterThan(5); expect(done).toBeLessThanOrEqual(5 + (q.now - from) / 10_000); const was = q.st.step; q.act('slot', 1); expect(q.st.step).toBe(was);
    // 심연은 그 공격력으로 잡을 수 있는 목표만
    const a = game(); a.st.cleared[0].fill(5); a.st.abyss.best = 199; a.act('start', 'abyss', 200); expect(why(() => a.win(200_000))).toBe('bad result');
  });
  it('끝내지 않고 다시 시작해도 떨어질 것이 바뀌지 않고, 받은 것은 다시 나오지 않는다', () => {
    const g = game(5); g.st.lv = 80; for (const c of g.st.cleared) c.fill(5); const bare = (l: { b: number; g: number }[]) => l.map((x) => [x.b, x.g].join());
    const box = () => { g.act('start', 'story', 4, 5, 2); return bare(g.st.run!.box.b.items as never).join('|'); }, one = box(); for (let i = 0; i < 30; i++) expect(box()).toBe(one);
    // 바로 끝내도 (목표를 잡지 않았으면) 그대로
    const id = g.st.run!.id; g.now += 1000; g.act('finish', id, { won: false, ms: 900, kills: [], picks: [], pots: 0, open: [] }); expect(box()).toBe(one);
    // 하나를 줍고 바로 나가면 그것은 다시 나오지 않는다
    const run = g.st.run!, i = Number(Object.keys(run.drops)[0]); g.now += 3000; g.act('finish', run.id, { won: false, ms: 2900, kills: [i], picks: [i], pots: 0, open: [] }); expect(g.st.luck.no).toContain('m' + i); expect(box()).toBe(one); expect(g.st.run!.drops[i]).toBeUndefined();
    // 보스를 잡으면 새로 정해진다
    const last = g.st.run!, b = goalOf(floorOf(last)); g.now += 60_000; g.act('finish', last.id, { won: true, ms: 59_000, kills: [b], picks: [], pots: 0, open: [] }); expect(g.st.luck.no).toEqual([]); const two = box(); expect(two).not.toBe(one);
    // 깼다고 하지 않고 목표만 잡아서는 씨앗이 바뀌지 않는다
    { const run = g.st.run!; g.act('finish', run.id, { won: false, ms: 0, kills: [goalOf(floorOf(run))], picks: [], pots: 0, open: [] }); expect(box()).toBe(two); }
    // 받은 것이 있어도 30초가 지나 다시 들어가면 새로 정해진다 (상자가 비지 않는다)
    { const run = g.st.run!, i = Number(Object.keys(run.drops)[0]); g.now += 5000; g.act('finish', run.id, { won: false, ms: 4900, kills: [i], picks: [i], pots: 0, open: [] }); expect(g.st.luck.no.length).toBeGreaterThan(0); g.now += 30_000; g.act('start', 'story', 4, 5, 2); expect(g.st.luck.no).toEqual([]); }
    const old = JSON.parse(JSON.stringify(g.st)); delete old.luck; delete old.step; delete old.work; expect(cleanState(old, g.now)).toMatchObject({ luck: { s: 0, at: 0, no: [] }, step: 0, work: 0 });
  });
  it('상자를 열고 일찍 쓰러져도 다음 층의 상자가 비지 않고, 다시 시작해도 바뀌지 않는다', () => {
    let seen = 0;
    for (let s = 0; s < 20; s++) {
      const g = game(100 + s), same = new Map<string, string>(); g.st.cleared[0][0] = 3; const chests = () => floorOf(g.st.run!).spots.flatMap((x, i) => (x.kind === 'chest' ? [i] : []));
      g.act('start', 'story', 0, 3, 0); const open = chests().slice(0, 1); if (!open.length) continue;
      g.now += 24_000; g.act('finish', g.st.run!.id, { won: false, ms: 23_900, kills: [], picks: [], pots: 0, open }); expect(g.st.luck.no).toContain('x' + open[0]);
      for (let n = 0; n < 8; n++) {
        g.act('start', 'story', 0, 3, 0); const run = g.st.run!, f = floorOf(run);
        for (const i of chests()) { const b = run.box[i]; expect(b).toBeDefined(); seen++; const key = `${i}:${f.spots[i].v}`, what = JSON.stringify([b.items.map((x) => [x.b, x.g]), b.gem]); expect(same.get(key) ?? what).toBe(what); same.set(key, what); }
      }
    }
    expect(seen).toBeGreaterThan(10);
  });
  it('이미 깬 층을 쉬지 않고 돌아도 처치는 초당 12마리꼴', () => {
    const g = game(); g.st.lv = 80; for (const c of g.st.cleared) c.fill(5); const from = g.now; let kills = 0;
    for (let i = 0; i < 120; i++) { g.act('start', 'story', 4, 3, 2); const run = g.st.run!, n = floorOf(run).mobs.length, ms = leastMs(floorOf(run)) + 50; g.now += ms; try { g.act('finish', run.id, { won: true, ms, kills: Array.from({ length: n }, (_, k) => k), picks: [], pots: 0, open: [] }); kills += n; } catch { /* 걸음에 걸렸다 */ } }
    expect(kills).toBeGreaterThan(720); expect(kills).toBeLessThanOrEqual(720 + ((g.now - from) / 1000) * 12);
  });
  it('같이 하다 화면이 꺼졌던 사람도 보상을 받는다 (기기의 시간은 멈춰 있었다)', () => {
    const g = game(); g.act('start', 'story', 0, 1, 0); const run = g.st.run!, all = floorOf(run).mobs.map((_, i) => i); g.now += 54_000;
    expect(why(() => g.act('finish', run.id, { won: true, ms: 1900, kills: all, picks: [], pots: 0, open: [] }))).toBe(''); expect(g.st.cleared[0][0]).toBe(1);
  });
  it('가장 빠른 시간: 가장 빠른 기사가 곧장 달린 것보다 늘 짧다', () => {
    for (let region = 0; region < 5; region++) for (let floor = 1; floor <= 5; floor++) for (let i = 0; i < 12; i++) {
      const f = genFloor(i * 7919 + region * 13 + floor, floor, floor === 5, region, i % 3), g = f.mobs[goalOf(f)], crow = Math.hypot(g.x - f.start.x, g.z - f.start.z), ms = leastMs(f);
      expect(ms).toBeGreaterThanOrEqual(2000); expect(ms).toBeLessThan(25_000); if (ms > 2000) expect(ms / 1000).toBeGreaterThan((crow * 0.9 - 24) / 17);
    }
  });
  it('지난 시즌에 들어간 판은 새 시즌 기록이 되지 않는다', () => { const g = game(); g.now = seasonEnd(1) - 60_000; g.st.cleared[0][0] = 5; g.act('start', 'abyss', 1); g.win(); expect([g.st.season.n, g.st.season.best, g.st.abyss.best]).toEqual([2, 0, 1]); });
  it('신화의 옵션은 다시 뽑아도 위쪽 절반에서 나온다', () => { const g = game(), it0 = rollItem(g.st, new Rng(3), 50, { force: 5 }); g.st.bag.push(it0); for (let i = 0; i < 60; i++) { g.st.gold = 1e8; g.st.dust = 1e6; for (const [o, v] of (g.act('reroll', it0.id, 0), g.st.roll!.c)) expect(v).toBeGreaterThanOrEqual(optSpan(o, 5)[0]); g.act('rerollPick', 0); } });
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
  it('5층 보스가 다음 지역 · 기사 · 심연 · 악몽을 열고 희귀 이상을 준다', () => {
    const g = game(); g.act('knight', 'fire'); expect(why(() => g.act('start', 'story', 1, 1, 0))).toBe('locked'); expect(why(() => g.act('start', 'abyss', 1))).toBe('locked'); expect(why(() => g.act('knight', 'water'))).toBe('locked');
    for (let f = 1; f <= K.floors; f++) { g.st.bag = []; g.clear(0, f); }
    expect(g.st.last!.items.some((x) => x.g >= 2)).toBe(true); expect(g.st.last!.unlocked.length).toBeGreaterThanOrEqual(2);
    g.clear(1, 1); expect(why(() => g.act('start', 'story', 0, 1, 1))).toBe('locked');
  });
  it('캐릭터 칸: 저마다 따로 크고 창고만 함께 쓴다', () => {
    const g = game(); g.act('knight', 'fire', 'f'); g.st.lv = 20; g.st.gold = 777; const it = rollItem(g.st, new Rng(1), 9, { force: 3 }); g.st.bag = [it]; g.act('stash', it.id, true); g.clear(0, 1);
    g.act('slot', 3); expect([g.st.first, g.st.lv, g.st.gold, g.st.bag.length, g.st.cleared[0][0]]).toEqual([null, 1, 100, 0, 0]); g.act('knight', 'water'); expect(g.st.stash.map((x) => x.id)).toEqual([it.id]); g.act('stash', it.id, false); expect(g.st.bag[0].id).toBe(it.id);
    const ids = [...g.st.bag, ...Object.values(g.st.eq), ...g.st.alts[0]!.bag, ...Object.values(g.st.alts[0]!.eq)].map((x) => x.id); expect(new Set(ids).size).toBe(ids.length);
    g.act('slot', 0); expect([g.st.knight, g.st.lv, g.st.gold > 777, sexOf(g.st), g.st.stash.length]).toEqual(['fire', 20, true, 'f', 0]); expect(g.st.alts[3]!.knight).toBe('water'); expect(g.st.alts[0]).toBe(null);
    expect(cleanState(JSON.parse(JSON.stringify(g.st)), T0)).toEqual(g.st); expect(why(() => g.act('slot', K.slots))).toBe('bad input');
  });
  it('캐릭터를 지우면 그 칸만 비고, 옮겨 가면 하던 판은 버린다', () => {
    const g = game(); g.act('knight', 'dark'); g.act('stash', g.st.bag[0]?.id ?? (g.st.bag.push(rollItem(g.st, new Rng(1), 1)), g.st.bag[0].id), true); g.act('start', 'story', 0, 1, 0); g.act('slot', 1); g.act('knight', 'wind'); expect(g.st.alts[0]!.run).toBe(null);
    g.act('drop', 0); expect(g.st.alts.every((c) => !c)).toBe(true); expect(why(() => g.act('drop', 0))).toBe('no item'); g.act('drop', 1); expect([g.st.first, g.st.slot, g.st.stash.length]).toEqual([null, 1, 1]); g.act('knight', 'earth'); expect(g.st.lv).toBe(1);
  });
  it('10층이던 때의 저장은 절반으로 옮기고 다시 줄이지 않는다', () => { const o = newState(T0, 1); o.v = 1; o.first = 'fire'; o.cleared[0] = [10, 9, 0, 0, 0]; const a = cleanState(o, T0); expect(a.cleared[0]).toEqual([5, 4, 0, 0, 0]); expect(cleanState(a, T0).cleared[0]).toEqual([5, 4, 0, 0, 0]); });
  it('보스는 제 전리품 칸을 더 잘 주고, 다시 잡아도 준다', () => { const g = game(); g.act('knight', 'fire'); g.st.cleared[0][0] = 5; let own = 0, n = 0; for (let i = 0; i < 60; i++) { g.st.bag = []; g.act('start', 'story', 0, 5, 0); const l = g.st.run!.box.b.items; expect(l).toHaveLength(2); for (const x of l) { n++; if (BOSS_LOOT[0].slots.includes(x.s)) own++; } g.win(100_000); expect(g.st.last!.items.length).toBeGreaterThanOrEqual(2); } expect(own / n).toBeGreaterThan(0.55); });
  it('업적은 단계마다 한 번씩', () => { const g = game(); g.act('knight', 'fire'); expect(why(() => g.act('deed', 0))).toBe('not yet'); g.st.tot.kills = 3000; g.act('deed', 0); g.act('deed', 0); expect(g.st.deed[0]).toBe(2); expect(why(() => g.act('deed', 0))).toBe('not yet'); g.st.deed[0] = DEEDS[0].goals.length; expect(why(() => g.act('deed', 0))).toBe('claimed'); });
  it('고르는 화면이 없던 때의 저장은 불 기사로 이어 간다', () => {
    const old = newState(T0, 1) as Partial<EdState>; delete old.first; expect(cleanState(old, T0).first).toBe(null);
    old.cleared![0][0] = 3; expect(cleanState(old, T0).first).toBe('fire');
  });
  it('고를 수 있는 층: 깬 층 모두와 이어서 할 층', () => { const g = game(); expect(floorsOpen(g.st, 0, 0)).toEqual([1]); g.st.cleared[0][0] = 3; expect(floorsOpen(g.st, 0, 0)).toEqual([1, 2, 3, 4]); expect(why(() => g.act('start', 'story', 0, 5, 0))).toBe('locked'); g.st.cleared[0][0] = 5; expect(floorsOpen(g.st, 0, 0)).toEqual([1, 2, 3, 4, 5]); expect(why(() => g.act('start', 'story', 0, 2, 0))).toBe(''); });
  it('레벨은 지역에 막히지 않고 99에서 끝난다', () => { const g = game(); g.st.lv = 30; g.st.xp = xpNeed(30) - 1; g.clear(0, 1); expect(g.st.lv).toBe(31); g.st.lv = 98; g.st.xp = xpNeed(98) - 1; g.clear(0, 1); expect([g.st.lv, g.st.xp]).toEqual([99, 0]); g.clear(0, 1); expect([g.st.lv, g.st.xp]).toEqual([99, 0]); });
  it('첫 층을 깨면 3레벨(둘째 스킬을 배울 점수 둘)이고, 6레벨부터의 필요 경험치는 그대로다', () => {
    for (let s = 1; s <= 40; s++) { const g = game(s); g.clear(0, 1); expect(g.st.lv).toBe(3); expect(skillPoints(g.st)).toBe(2); g.act('skillAuto'); expect(skillNow(g.st, 2, 0).open).toBe(true); }
    const was = (lv: number) => Math.round(185 * Math.round(10 * (1 + 0.12 * (lv - 1))) * (0.8 + 0.011 * lv) * (1 + 0.12 * Math.max(0, lv - 80))); let cut = 0;
    for (let lv = 1; lv < K.maxLv; lv++) { if (lv > EARLY_XP.length) expect(xpNeed(lv)).toBe(was(lv)); else { expect(xpNeed(lv)).toBeLessThan(was(lv)); cut += was(lv) - xpNeed(lv); } if (lv > 1) expect(xpNeed(lv)).toBeGreaterThan(xpNeed(lv - 1)); }
    expect(cut).toBeLessThan(xpNeed(30) * 0.6); // 줄인 몫을 다 합쳐도 30레벨 한 번의 절반 남짓: 뒤의 속도는 그대로
  });
  it('사냥 중 미리 보는 경험치 · 레벨(killXp · addXp)은 층이 끝난 뒤 서버의 결과와 같다', () => {
    for (let s = 1; s <= 6; s++) { const g = game(s); g.st.cleared[0] = [5, 5, 0, 0, 0]; if (s > 3) { g.st.lv = 12; g.st.xp = 77; }
      for (const [region, floor, part, won] of [[0, 1, 1, true], [0, 2, 0.5, false], [0, 5, 1, true], [1, 3, 0.8, true], [1, 1, 0.3, false]] as const) {
        g.act('start', 'story', region, floor, 0); const run = g.st.run!, f = floorOf(run), kills = f.mobs.map((_, i) => i).filter((i) => (won && i === goalOf(f)) || (i < f.mobs.length * part && (won || f.mobs[i].role !== 'boss'))), at = { lv: g.st.lv, xp: g.st.xp };
        const see = killXp(run, f, kills, at.lv, won); g.now += 200_000; g.act('finish', run.id, { won, ms: 200_000, kills, picks: [], pots: 0 });
        expect(g.st.last!.xp).toBe(see); expect(addXp(at.lv, at.xp, see)).toEqual({ lv: g.st.lv, xp: g.st.xp }); expect([g.st.last!.lvFrom, g.st.last!.lvTo]).toEqual([at.lv, g.st.lv]);
      } }
    expect(addXp(98, 0, 1e9)).toEqual({ lv: 99, xp: 0 }); expect(addXp(5, 10, 0)).toEqual({ lv: 5, xp: 10 }); const g = game(); g.act('start', 'story', 0, 1, 0); expect(killXp(g.st.run!, floorOf(g.st.run!), [-1, 99_999], 1, true)).toBe(0);
  });
  it('필요 경험치를 줄이기 전의 저장: 레벨은 내려가지 않고, 이미 넘친 경험치만큼만 오른다', () => {
    const g = game(); g.clear(0, 1); const raw = JSON.parse(JSON.stringify(g.st)) as EdState, read = (lv: number, xp: number) => { const c = cleanState({ ...raw, lv, xp }, T0); return [c.lv, c.xp]; };
    expect(read(1, 936)).toEqual([3, 936 - xpNeed(1) - xpNeed(2)]); expect(read(2, 1600)[0]).toBeGreaterThan(2); expect(read(5, 2300)).toEqual([6, 2300 - xpNeed(5)]); expect(read(6, 2500)).toEqual([6, 2500]); expect(read(40, 5)).toEqual([40, 5]); expect(read(99, 0)).toEqual([99, 0]);
    for (const [lv, xp] of [[1, 0], [1, 1499], [2, 1672], [3, 1848], [4, 2000], [5, 2372], [30, 9000]]) { const [a, b] = read(lv, xp); expect(a).toBeGreaterThanOrEqual(lv); expect(b).toBeLessThan(xpNeed(a)); }
    g.act('slot', 1); g.act('knight', 'water'); const two = JSON.parse(JSON.stringify(g.st)) as EdState; two.alts[0]!.lv = 1; two.alts[0]!.xp = 1400; expect(cleanState(two, T0).alts[0]!.lv).toBeGreaterThan(1);
  });
  it('악몽은 보통의 다섯 지역을 모두 깨야 열린다', () => { const g = game(); g.st.cleared[0] = [5, 5, 5, 5, 4]; expect(why(() => g.act('start', 'story', 0, 1, 1))).toBe('locked'); g.clear(4, 5); expect(g.st.last!.unlocked).toContain('악몽'); g.act('start', 'story', 0, 1, 1); expect(g.st.run!.lv).toBe(31); expect(why(() => g.act('start', 'story', 1, 1, 1))).toBe('locked'); });
  it('심연: 한 깊이씩, 제한 시간 안에만 · 같은 깊이는 빠른 시간', () => {
    const g = game(); g.st.cleared[0][0] = 5; g.act('start', 'abyss', 1); g.win(200_000); expect(g.st.abyss).toEqual({ best: 1, ms: 200_000 });
    g.act('start', 'abyss', 1); g.win(150_000); expect(g.st.abyss.ms).toBe(150_000);
    expect(why(() => g.act('start', 'abyss', 3))).toBe('locked'); g.act('start', 'abyss', 2); expect(why(() => g.win(300_000))).toBe('bad result');
  });
});

describe('스킬 트리', () => {
  it('선 · 갈래가 어긋나지 않고, 추천대로 99레벨까지 모두 쓴다', () => {
    for (const e of ELEMS) {
      const T = TREE[e]; expect(T).toHaveLength(NODES);
      T.forEach((o, i) => { if (o.need) { expect(T[o.need[0]].y).toBeLessThan(o.y); expect(T[o.need[0]].max).toBeGreaterThanOrEqual(o.need[1]); expect(T[o.need[0]].lv).toBeLessThanOrEqual(o.lv); } if (o.not >= 0) expect(T[o.not].not).toBe(i); });
      for (const lv of [2, 3, 8, 17, 30, 60, 99]) { const g = game(); g.act('knight', e); g.st.lv = lv; g.act('skillAuto'); expect(skillPoints(g.st), `${e} ${lv}`).toBe(0); if (lv >= 8) expect(skillNow(g.st, 3).open).toBe(true); }
    }
  });
  it('스킬 1점은 피해 +15%, 기본 공격은 +7%. 추천은 끼운 스킬 넷을 10등급까지 먼저 올린다', () => {
    const g = game(), m = (i: number, r: number) => skillNow(g.st, i, 0, r).m; expect(m(1, 2) / m(1, 1)).toBeCloseTo(1.15); expect(m(1, 20) / m(1, 1)).toBeCloseTo(3.85); expect(m(0, 2) / m(0, 1)).toBeCloseTo(1.07);
    for (const e of ELEMS) {
      const h = game(); h.act('knight', e); h.st.lv = 46; h.act('skillAuto'); const four = h.st.load[e];
      for (const i of four) expect(nodeRank(h.st, SKILL_NODE[i]), `${e} ${i}`).toBe(10);
      const low = game(); low.act('knight', e); low.st.lv = 6; low.act('skillAuto'); expect(skillNow(low.st, four[3], 0).open, `${e} 넷째`).toBe(true);
    }
  });
  it('레벨 · 앞 노드 · 둘 중 하나 · 최고 등급을 지킨다', () => {
    const g = game(); g.act('knight', 'fire'); g.st.gold = 1e6; expect(why(() => g.act('skill', 3))).toBe('no point'); expect(skillNow(g.st, 1).open).toBe(true); expect(skillNow(g.st, 2).open).toBe(false);
    g.st.lv = 2; expect(why(() => g.act('skill', 8))).toBe('level low'); g.st.lv = 40; expect(why(() => g.act('skill', 8))).toBe('need node');
    g.act('skill', 3, 4); g.act('skill', 8); g.act('skill', 7); expect(why(() => g.act('skill', 9))).toBe('chosen'); expect(why(() => g.act('skill', 3, 16))).toBe('max');
    expect(why(() => g.act('skill', 20))).toBe('need node'); const r = skillNow(g.st, 1).dur; g.act('skillReset'); expect(skillPoints(g.st)).toBe(39); expect(skillNow(g.st, 1).dur).toBeLessThan(r);
  });
  it('기사마다 따로 찍고, 예전 저장은 점수를 돌려받는다', () => {
    const g = game(); g.act('knight', 'fire'); g.st.lv = 20; g.st.cleared[0][0] = 5; g.act('skillAuto'); expect(skillPoints(g.st)).toBe(0); g.act('slot', 1); g.act('knight', 'water'); g.st.lv = 20; expect(skillPoints(g.st)).toBe(19);
    const old = { ...newState(T0, 1), lv: 12, sk: { fire: { r: [5, 6, 0, 0], b: [1, -1, -1, -1] } } } as Partial<EdState>; delete old.tree; delete old.stat; const s = cleanState(old, T0); expect([skillPoints(s), statPoints(s)]).toEqual([11, 33]); expect('sk' in s).toBe(false);
  });
});
describe('능력치', () => {
  it('레벨마다 3점, 찍으면 오르고 골드로 되돌린다', () => {
    const g = game(); g.act('knight', 'fire'); expect(why(() => g.act('stat', 0))).toBe('no point'); g.st.lv = 11; g.st.gold = 1e5; expect(statPoints(g.st)).toBe(30); const a = statsOf(g.st);
    g.act('stat', 0, 10); g.act('stat', 1, 10); g.act('stat', 2, 5); g.act('stat', 3, 5); const b = statsOf(g.st);
    expect(b.atk).toBeGreaterThan(a.atk); expect(b.hp).toBeGreaterThan(a.hp); expect(b.dr).toBeGreaterThan(a.dr); expect(b.crit).toBeGreaterThan(a.crit); expect(b.speed).toBeGreaterThan(a.speed); expect(b.skill).toBeGreaterThan(a.skill); expect(b.mana).toBeGreaterThan(a.mana);
    expect(why(() => g.act('stat', 0))).toBe('no point'); g.act('statReset'); expect(statPoints(g.st)).toBe(30); g.act('statAuto'); expect(statPoints(g.st)).toBe(0);
  });
});
describe('장비의 단계 (디아블로 2 처럼)', () => {
  const mk = (l: number, g = 0, s: SlotId = 'weapon', kind = 0): Item => { const it = rollItem(newState(T0, 1), new Rng(7), l, { force: g }); it.s = s; it.b = kind; it.k = -1; it.o = []; it.e = 0; return it; };
  const FROM = [1, 7, 13, 19, 25, 31, 36, 41, 46, 51, 56, 61, 66, 71, 76];
  it('한 단계 안에서는 기본 수치 · 필요 능력치 · 값 · 이름이 같다', () => {
    for (const [a, b] of [[1, 6], [7, 12], [13, 18], [25, 30], [31, 35], [76, 99]]) { const x = mk(a), y = mk(b); expect(tierOf(a)).toBe(tierOf(b)); expect(itemMain(x)).toEqual(itemMain(y)); expect(needOf(x)).toEqual(needOf(y)); expect(sellGold(x)).toBe(sellGold(y)); expect(enhanceCost(x)).toEqual(enhanceCost(y)); expect(itemName(x)).toBe(itemName(y)); }
  });
  it('단계가 오르면 이름이 바뀌고 기본 수치가 오른다. 열다섯 단계 = 등급 셋 × 바탕 다섯', () => {
    expect(TIER3).toHaveLength(3); let was = 0;
    FROM.forEach((l, t) => { const it = mk(l), atk = itemMain(it).atk; expect(tierOf(l)).toBe(t); expect(tier3(l)).toBe(Math.floor(t / 5)); expect(tierFrom(l)).toBe(l); if (l > 1) expect(tierOf(l - 1)).toBe(t - 1); expect(itemName(it)).toBe(BASES.weapon[0][t]); expect(baseOf(it)).toBe(BASES.weapon[0][t]); expect(atk).toBeGreaterThan(was * 1.08); was = atk; });
    expect(tierOf(100)).toBe(14); expect(tierLv(99)).toBe(79); expect(tierLv(1)).toBe(7); expect(tierLv(30)).toBe(28); expect(tierLv(55)).toBe(54);
  });
  it('바탕 장비: 종류마다 열다섯 이름, 모두 다르다. 등급 이름 · 접두어와 겹치지 않는다', () => {
    const all: string[] = [];
    for (const s of SLOTS) { if (isJewel(s.id)) { expect(BASES[s.id]).toHaveLength(0); continue; } expect(BASES[s.id]).toHaveLength(KINDS[s.id].length); for (const l of BASES[s.id]) { expect(l).toHaveLength(15); all.push(...l); } }
    expect(new Set(all).size).toBe(all.length);
    for (const n of all) { expect(n.length).toBeGreaterThan(1); expect(n.length).toBeLessThanOrEqual(9); for (const w of [...GRADES.map((g) => g.n), ...Object.values(PREFIX), ...TIER3]) expect(n.startsWith(w + ' ')).toBe(false); }
    // 옵션이 있으면 접두어가 앞에 붙는다
    const it = mk(36, 1, 'armor', 2); it.o = [['hp', 5]]; expect(itemName(it)).toBe(`${PREFIX.hp} ${BASES.armor[2][6]}`);
    // 종류 번호가 어긋난 예전 저장은 첫 종류로
    expect(baseOf({ ...mk(1, 0, 'helm'), b: 9 })).toBe(BASES.helm[0][0]);
    // 반지 · 목걸이는 바탕도 등급도 없다: 어느 레벨에서나 종류 이름
    for (const l of [1, 40, 80]) { expect(itemName(mk(l, 0, 'ring', 1))).toBe(KINDS.ring[1].n); expect(canUpgrade(mk(l, 0, 'neck'))).toBe(false); }
  });
  it('같은 단계에서는 등급이 높을수록 좋다. 한 단계 위의 일반은 지금 단계의 전설보다 낮다', () => {
    FROM.forEach((l, t) => { const a = [0, 1, 2, 3, 4, 5].map((g) => itemMain(mk(l, g)).atk); for (let g = 1; g < 6; g++) expect(a[g]).toBeGreaterThan(a[g - 1]); if (t < 14) expect(itemMain(mk(FROM[t + 1], 0)).atk).toBeLessThan(a[4]); });
  });
  it('난이도의 레벨: 보통 1~30 · 악몽 31~55 · 지옥 56~80. 앞선 저장의 장비는 같은 단계로 옮기고 캐릭터 레벨은 그대로', () => {
    expect([0, 1, 2].map((d) => [monsterLevel(0, 1, d), monsterLevel(4, 5, d)])).toEqual([[1, 30], [31, 55], [56, 80]]);
    const st = newState(T0, 1); st.lv = 47; st.bag.push(mk(50), mk(75), mk(100)); st.eq.weapon = mk(22);
    const old = { ...structuredClone(st), v: 2 }, now = cleanState(old, T0);
    expect(now.lv).toBe(47); expect([...now.bag, now.eq.weapon].map((x) => tierOf(x.l))).toEqual([4, 9, 14, 2]); expect(now.bag.map((x) => x.l)).toEqual([25, 51, 76]);
    expect(cleanState(now, T0).bag.map((x) => x.l)).toEqual([25, 51, 76]); // 두 번 옮기지 않는다
  });
  it('난이도마다 지역 하나에 한 단계: 보통은 기본, 악몽은 상급, 지옥은 정예', () => {
    for (let r = 0; r < 5; r++) for (let d = 0; d < 3; d++) expect(new Set([1, 2, 3, 4, 5].map((f) => tierOf(monsterLevel(r, f, d))))).toEqual(new Set([d * 5 + r]));
  });
  it('세트 · 전설은 제 이름을 쓰고, 바탕 이름은 따로 읽는다', () => { const st = newState(T0, 1), it = rollItem(st, new Rng(1), 30, { force: 4 }); expect(itemName(it)).toBe(UNIQUE[it.s][it.u ?? 0].n); expect(isJewel(it.s) ? KINDS[it.s].map((x) => x.n) : BASES[it.s].flat()).toContain(baseOf(it)); });
  it('앞선 바탕도 섞여 나온다: 지금 단계가 가장 많고, 지옥에서는 세 등급이 다 나온다. 장신구는 늘 지금 레벨', () => {
    const st = newState(T0, 1), r = new Rng(3), n = Array(15).fill(0); let jew = 0;
    for (let i = 0; i < 4000; i++) { const it = rollItem(st, r, 78, { force: 0 === i % 2 ? undefined : undefined }); if (isJewel(it.s)) { expect(it.l).toBe(78); jew++; continue; } if (it.g >= 3) continue; n[tierOf(it.l)]++; }
    const all = n.reduce((a, b) => a + b, 0); expect(jew).toBeGreaterThan(400); expect(n[14] / all).toBeGreaterThan(0.6); expect(n[13] / all).toBeGreaterThan(0.12);
    expect(n.slice(0, 5).some((x) => x)).toBe(true); expect(n.slice(5, 10).some((x) => x)).toBe(true);
    // 고른 칸으로 뽑는 것(뽑기 · 신화 만들기)과 첫 지역은 지금 단계만
    for (let i = 0; i < 200; i++) { expect(tierOf(rollItem(st, r, 78, { slot: 'armor' }).l) % 5 <= 4).toBe(true); expect(tierOf(rollItem(st, r, 5, {}).l)).toBe(0); }
    for (let i = 0; i < 200; i++) { const it = rollItem(st, r, 78, { slot: 'armor', force: 1 }); expect(tierOf(it.l)).toBe(14); }
  });
  it('전설은 정해진 바탕에만 붙는다: 종류와 바탕이 정해져 있고, 아직 안 나온 바탕의 전설은 나오지 않는다', () => {
    const st = newState(T0, 1), r = new Rng(5);
    for (const lv of [3, 15, 30, 40, 78]) for (let i = 0; i < 300; i++) {
      const it = rollItem(st, r, lv, { force: 4 }), cur = tierOf(lv); if (isJewel(it.s)) { expect(it.l).toBe(lv); continue; }
      const [kb, base] = uniqAt(it.s, it.u!); expect(tierOf(it.l) % 5).toBe(base); expect(tierOf(it.l)).toBe(tierFor(base, cur)); expect(tierOf(it.l)).toBeLessThanOrEqual(cur);
      expect(it.b).toBe(it.s === 'weapon' ? armOf(st.knight, kb) : kb);
    }
    expect(tierFor(3, 2)).toBe(-1); expect(tierFor(3, 7)).toBe(3); expect(tierFor(3, 8)).toBe(8); expect(tierFor(0, 14)).toBe(10);
    // 세트 조각도 세트가 처음 나오는 지역의 바탕으로
    for (let i = 0; i < 200; i++) { const it = rollItem(st, r, 78, { set: true }); if (!isJewel(it.s)) expect(tierOf(it.l) % 5).toBe(setBase(it.k)); }
  });
  it('무기는 한 곳에서 가벼운 바탕과 무거운 바탕이 함께 나온다: 이름과 치는 방식이 다르고 수치는 같다', () => {
    expect(HEAVY).toHaveLength(KINDS.weapon.length); const all = [...BASES.weapon.flat(), ...HEAVY.flat()]; for (const l of HEAVY) expect(l).toHaveLength(15); expect(new Set(all).size).toBe(all.length);
    for (const M of BASE_MOD) { expect(M.spd * M.m).toBeGreaterThan(0.98); expect(M.spd * M.m).toBeLessThan(1.02); }
    const A = KINDS.weapon[0].arm!; expect(armAt(0, false).spd).toBeGreaterThan(A.spd); expect(armAt(0, true).m).toBeGreaterThan(A.m); expect(armAt(0, true).r).toBeGreaterThan(A.r);
    const st = newState(T0, 1), a = mk(13), b: Item = { ...mk(13), h: 1 }; expect(itemMain(a)).toEqual(itemMain(b)); expect(itemName(a)).toBe(BASES.weapon[0][2]); expect(itemName(b)).toBe(HEAVY[0][2]);
    st.eq.weapon = a; const sa = statsOf(st); st.eq.weapon = b; const sb = statsOf(st); expect([sa.armBase, sb.armBase]).toEqual([0, 1]); expect(sb.aspd / sa.aspd).toBeCloseTo(0.92 / 1.07, 5); expect(Math.abs(sb.power / sa.power - 1)).toBeLessThan(0.03);
    const r = new Rng(9); let h = 0; for (let i = 0; i < 400; i++) h += rollItem(st, r, 13, { slot: 'weapon' }).h ? 1 : 0; expect(h).toBeGreaterThan(150); expect(h).toBeLessThan(250);
    expect(rollItem(st, r, 13, { slot: 'armor' }).h).toBeUndefined();
  });
  it('홈은 바탕이 품을 수 있는 데까지 운으로: 일반 장비에도 뚫려 나오고, 홈이 둘 이상이면 조합식을 새길 수 있다', () => {
    expect([0, 2].map((b) => sockMax('weapon', b))).toEqual([2, 3]); expect([0, 4].map((b) => sockMax('boots', b))).toEqual([1, 2]); expect(sockMax('ring', 2)).toBe(0);
    const st = newState(T0, 1), r = new Rng(11), n = [0, 0, 0, 0];
    for (let i = 0; i < 2000; i++) { const it = rollItem(st, r, 13, { force: 0, slot: 'armor' }); expect(it.j.length).toBeLessThanOrEqual(3); n[it.j.length]++; }
    expect(n[0]).toBeGreaterThan(1100); expect(n[1]).toBeGreaterThan(350); expect(n[2]).toBeGreaterThan(120); expect(n[3]).toBeGreaterThan(20);
    for (let i = 0; i < 300; i++) { expect(rollItem(st, r, 3, { force: 0, slot: 'boots' }).j.length).toBeLessThanOrEqual(1); expect(rollItem(st, r, 13, { force: 4, slot: 'boots' }).j.length).toBe(2); expect(rollItem(st, r, 13, { force: 2, slot: 'ring' }).j).toHaveLength(1); expect(rollItem(st, r, 13, { force: 2, slot: 'armor' }).j.length).toBeGreaterThanOrEqual(1); }
    const plain: Item = { ...mk(13, 0, 'weapon'), j: ['', ''] }; expect(canWord(plain, 0)).toBe(true); expect(canWord({ ...plain, j: [''] }, 0)).toBe(false); expect(canWord({ ...plain, g: 2, j: [''] }, 0)).toBe(true);
  });
  it('승급: 같은 바탕의 다음 등급으로 (기본 → 상급 → 정예). 강화 · 옵션은 그대로, 레벨이 모자라면 못 한다', () => {
    const g = game(); g.st.gold = 1e7; g.st.dust = 1e6; const it = mk(13, 2); it.id = 9001; it.e = 3; it.o = [['hp', 5]]; g.st.bag.push(it);
    expect(canUpgrade(it)).toBe(true); expect(baseOf(upgradeTo(it))).toBe(BASES.weapon[0][7]); expect(upgradeCost(it).gold).toBeGreaterThan(0);
    g.st.lv = 20; expect(why(() => g.act('upgrade', 9001))).toBe('low level');
    g.st.lv = 99; const was = itemMain(it).atk, gold = g.st.gold; g.act('upgrade', 9001); const now = g.st.bag.find((x) => x.id === 9001)!;
    expect(tierOf(now.l)).toBe(7); expect(now.e).toBe(3); expect(now.o).toEqual([['hp', 5]]); expect(itemMain(now).atk).toBeGreaterThan(was * 2); expect(g.st.gold).toBeLessThan(gold);
    g.act('upgrade', 9001); expect(tierOf(g.st.bag.find((x) => x.id === 9001)!.l)).toBe(12); expect(why(() => g.act('upgrade', 9001))).toBe('max');
  });
});

describe('장비의 필요 능력치', () => {
  const at = (g: ReturnType<typeof game>, s: Item['s'], b: number, l: number): Item => { const it = rollItem(g.st, new Rng(3), l, { force: 1 }); it.s = s; it.b = b; it.k = -1; it.o = []; it.j = []; g.st.bag.push(it); return it; };
  it('모자라면 못 끼고, 찍으면 낀다. 되돌리면 그 장비는 힘을 잃는다', () => {
    const g = game(); g.act('knight', 'fire'); g.st.lv = 41; g.st.gold = 1e6; const it = at(g, 'armor', 0, 41), need = needOf(it);
    expect(need).toEqual([33, 14, 0, 0]); expect(why(() => g.act('equip', it.id))).toBe('need stat');
    g.act('stat', 0, 33); expect(lackOf(g.st, it)).toEqual([0, 14, 0, 0]); expect(why(() => g.act('equip', it.id))).toBe('need stat'); g.act('stat', 1, 14); g.act('equip', it.id); expect(g.st.eq.armor.id).toBe(it.id);
    const on = statsOf(g.st); g.act('statReset'); const off = statsOf(g.st); expect(off.hp).toBeLessThan(on.hp * 0.7); expect(off.mast).toBe(on.mast - 1); expect(statsOf(g.st, g.st.eq, it.id).mast).toBe(on.mast);
  });
  it('첫 장비와 장신구는 조건이 없다', () => { const g = game(); for (const s of ['neck', 'ring'] as const) expect(needOf(at(g, s, 0, 90))).toEqual([0, 0, 0, 0]); for (const it of Object.values(g.st.eq)) expect(meets(g.st, it)).toBe(true); });
  it('무기와 방어구는 저마다 조건이 있고, 추천대로 찍으면 제 직업의 것을 모두 낀다', () => {
    for (const s of ['weapon', 'off', ...FAM_SLOTS] as const) for (const k of KINDS[s]) expect(k.q!.some((x) => x > 0), k.n).toBe(true);
    for (const e of ELEMS) for (const lv of [10, 30, 60, 99]) {
      const g = game(); g.act('knight', e); g.st.lv = lv; g.act('statAuto'); g.st.bag = [];
      for (const v of [0, 1]) expect(lackOf(g.st, at(g, 'weapon', armOf(e, v), lv)), `${e} ${lv}`).toEqual([0, 0, 0, 0]);
      for (const s of FAM_SLOTS) KINDS[s].forEach((k, b) => { if (k.fam === MASTERY[e].fam) expect(lackOf(g.st, at(g, s, b, lv)), `${e} ${lv} ${k.n}`).toEqual([0, 0, 0, 0]); });
    }
  });
  it('한 능력치에만 몰면 제 무기도 못 낀다', () => { for (const e of ELEMS) for (const v of [0, 1]) { const q = KINDS.weapon[armOf(e, v)].q!; expect(q.filter((x) => x).length).toBe(2); } });
});
describe('장비의 종류와 세트', () => {
  it('모든 종류 · 세트 조각에 그림과 이름이 있다', () => {
    for (const s of SLOTS) { expect(KINDS[s.id].length).toBeGreaterThanOrEqual(3); expect(UNIQUE[s.id]).toHaveLength(6); for (const k of KINDS[s.id]) expect(hasArt(k.pic), k.pic).toBe(true); }
    for (const x of SETS) { const p = Object.entries(x.piece); expect(x.fx.at(-1)!.n).toBeLessThanOrEqual(p.length); for (const [s, [, b]] of p) expect(KINDS[s as keyof typeof KINDS][b], x.n).toBeTruthy(); }
  });
  it('나온 장비의 종류 · 세트가 표 안에 있고, 세트는 그 칸에만 나온다', () => {
    const st = newState(T0, 1), r = new Rng(9), kinds = new Set<string>(); let sets = 0;
    for (let i = 0; i < 24_000; i++) { st.knight = ELEMS[i % 6]; const it = rollItem(st, r, 10, { find: 3, sets: [i % SETS.length] }); kinds.add(kindOf(it).pic); expect(itemName(it)).not.toMatch(/undefined/); if (it.k >= 0) { sets++; expect(it.g).toBe(3); expect(pieceOf(it)).toBeTruthy(); expect(it.b).toBe(setKind(it.k, it.s, it.s === 'weapon' ? kindOf(it).who! : st.knight)); } }
    expect(kinds.size).toBe(SLOTS.reduce((a, s) => a + KINDS[s.id].length, 0)); expect(sets).toBeGreaterThan(500);
  });
  it('세트는 지역이 아니라 몬스터 레벨로 나온다 (디아블로처럼)', () => {
    expect(setsAt(1)).toEqual([0]); expect(setsAt(6)).toEqual([0]); expect(setsAt(7)).toEqual([0, 1]); expect(setsAt(30)).toEqual([0, 1, 2, 3, 6]); expect(setsAt(35)).toEqual([0, 1, 2, 3, 5, 6]); expect(setsAt(100)).toEqual([0, 1, 2, 3, 4, 5, 6]);
    const st = newState(T0, 1), seen = (lv: number): number[] => { const r = new Rng(lv), l = new Set<number>(); for (let i = 0; i < 4000; i++) { const it = rollItem(st, r, lv, { find: 3 }); if (it.k >= 0) l.add(it.k); } return [...l].sort((a, b) => a - b); };
    expect(seen(5)).toEqual([0]); expect(seen(15)).toEqual([0, 1, 2]); expect(seen(80)).toEqual([0, 1, 2, 3, 4, 5, 6]);
  });
  it('세트 효과는 조각 수대로 켜지고, 같은 조각 둘은 하나로 센다', () => {
    const st = newState(T0, 1), r = new Rng(4); st.eq = {}; const put = (k: number, s: string, key = s) => { const it = rollItem(st, r, 1, { set: true, sets: [k] }); st.eq[key] = { ...it, s: s as 'ring', b: SETS[k].piece[s as 'ring']![1], o: [] }; };
    put(0, 'helm'); const a = statsOf(st).skill; put(0, 'belt'); expect(statsOf(st).sets[0]).toBe(2); expect(statsOf(st).skill).toBe(a + 15);
    put(4, 'ring', 'ring1'); put(4, 'ring', 'ring2'); expect(statsOf(st).sets[4]).toBe(1);
  });
  it('착용 레벨이 없다: 능력치만 채우면 레벨이 낮아도 낀다', () => { const g = game(), it = rollItem(g.st, new Rng(2), 90, { force: 4 }); it.s = 'weapon'; it.b = 0; g.st.bag = [it]; const a = statsOf(g.st).atk; g.st.lv = 60; for (const [i, n] of needOf(it).entries()) if (n) g.act('stat', i, n); g.act('equip', it.id); expect(g.st.eq.weapon.id).toBe(it.id); expect(statsOf(g.st).atk).toBeGreaterThan(a * 5); });
  it('종류가 없던 예전 장비도 읽는다', () => { const st = newState(T0, 1); delete st.eq.weapon.b; expect(itemName(st.eq.weapon)).toBe('무쇠 검'); expect(statsOf(st).atk).toBeGreaterThan(0); });
});

describe('방어구 숙련', () => {
  const wear = (e: (typeof ELEMS)[number], fam: string, n = 5) => { const st = newState(T0, 1), r = new Rng(3); st.knight = e; st.eq = {}; st.stat[e] = [30, 30, 30, 30]; for (const s of FAM_SLOTS.slice(0, n)) { const it = rollItem(st, r, 10, { force: 0 }); st.eq[s] = { ...it, s, b: KINDS[s].findIndex((k) => k.fam === fam) }; } return statsOf(st); };
  it('칸마다 세 갈래가 다 있고, 다른 칸에는 없다', () => { for (const s of SLOTS) expect(new Set(KINDS[s.id].map((k) => k.fam)).size, s.id).toBe(FAM_SLOTS.includes(s.id) ? 3 : 1); });
  it('맞는 갈래를 입은 수만큼 켜지고, 맞춰 입는 쪽이 늘 더 세다', () => {
    for (const e of ELEMS) { const own = MASTERY[e].fam; expect(wear(e, own).mast).toBe(5); expect(wear(e, own, 3).mast).toBe(3); for (const f of ['heavy', 'light', 'cloth']) if (f !== own) { expect(wear(e, f).mast).toBe(0); expect(wear(e, own).power, `${e} ${f}`).toBeGreaterThan(wear(e, f).power * 1.1); } }
  });
  it('세트 조각은 모든 직업에 맞는다', () => { const st = newState(T0, 1), r = new Rng(4); for (const e of ELEMS) { st.knight = e; for (let i = 0; i < 30; i++) { const it = rollItem(st, r, 1, { set: true }); expect(fits(e, it)).toBe(FAM_SLOTS.includes(it.s)); } } });
});

describe('직업의 무기와 남녀', () => {
  it('직업마다 무기가 둘이고, 줍는 무기는 거의 지금 직업 것이다', () => {
    for (const e of ELEMS) { expect(KINDS.weapon.filter((k) => k.who === e)).toHaveLength(2); expect(KINDS.weapon[armOf(e, 0)].who).toBe(e); expect(KINDS.weapon[armOf(e, 1)].who).toBe(e); }
    const st = newState(T0, 1), r = new Rng(11); st.knight = st.first = 'dark'; let own = 0, n = 0; for (let i = 0; i < 6000; i++) { const it = rollItem(st, r, 5); if (it.s === 'weapon') { n++; if (kindOf(it).who === 'dark') own++; } } expect(own / n).toBeGreaterThan(0.8);
  });
  it('다른 직업의 무기는 못 끼고, 창고로 건네면 그 직업이 낀다', () => {
    const g = game(); g.act('knight', 'fire'); const it = rollItem(g.st, new Rng(1), 5, { force: 4 }); it.s = 'weapon'; it.b = armOf('water', 1); it.o = []; it.j = []; g.st.bag = [it]; expect(canWear(g.st, it)).toBe(false); expect(why(() => g.act('equip', it.id))).toBe('other knight');
    g.act('stash', it.id, true); g.act('slot', 1); g.act('knight', 'water'); g.act('stash', it.id, false); g.act('equip', it.id); expect(g.st.eq.weapon.id).toBe(it.id);
  });
  it('남녀는 직업마다 기억한다', () => { const g = game(); g.act('knight', 'dark', 'f'); expect(sexOf(g.st)).toBe('f'); g.act('knight', 'dark', 'm'); expect(sexOf(g.st)).toBe('m'); g.act('knight', 'dark'); expect(sexOf(g.st)).toBe('m'); });
  it('다른 캐릭터의 무기도 가끔 나온다', () => { const g = game(); g.act('knight', 'dark'); g.act('slot', 1); g.act('knight', 'fire'); const r = new Rng(5), who = new Set<string>(); for (let i = 0; i < 4000; i++) { const it = rollItem(g.st, r, 5); if (it.s === 'weapon') who.add(kindOf(it).who!); } expect([...who].sort()).toEqual(['dark', 'fire']); });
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
  for (const a of ['start', 'finish', 'equip', 'unequip', 'melt', 'sell', 'enhance', 'gem', 'gemUp', 'skill', 'skillAuto', 'stat', 'statAuto', 'knight', 'slot', 'drop', 'deed', 'stash', 'lock', 'buy', 'bounty', 'mix', 'word', 'forge', 'journey', 'pet'] as ActionId[])
    for (const x of bad) for (const y of bad) { try { g.act(a, x, y, x); } catch (e) { expect((e as Error).constructor.name, `${a} ${String(x)} ${String(y)}: ${(e as Error).stack}`).toBe('RuleError'); } }
});
it('빠진 칸이 있는 저장도 고쳐 읽는다', () => { const s = cleanState({ v: 2, lv: 9, cleared: [[3]] } as unknown as EdState, T0); expect(s.lv).toBe(9); expect(s.cleared).toHaveLength(DIFFS.length); expect(s.cleared[0]).toEqual([3, 0, 0, 0, 0]); expect(SLOTS.length).toBe(9); });
it('스킬 칸은 넷, 셋이던 저장은 하나를 채운다', () => {
  const g = game(); expect(g.st.load.fire).toHaveLength(4); const old = JSON.parse(JSON.stringify(g.st)) as EdState; old.load.fire = [4, 1, 6]; expect(cleanState(old, T0).load.fire).toEqual([4, 1, 6, 2]);
  g.st.lv = 40; g.act('skillAuto'); g.act('load', 3, 1); expect(g.st.load.fire[3]).toBe(1); expect(new Set(g.st.load.fire).size).toBe(4); expect(why(() => g.act('load', 4, 1))).toBe('bad input');
});
describe('같이 하기: 남의 판에 들어가기', () => {
  const host = (n = 0) => { const h = game(9); h.st.cleared[0][0] = n; h.act('start', 'story', 0, n + 1, 0); return h; };
  const at = (g: ReturnType<typeof game>) => { const { region, floor, diff, seed } = g.st.run!; return { region, floor, diff, seed }; };
  it('같은 층이 열리고 떨어지는 것은 따로 정해진다', () => { const h = host(), g = game(3); g.act('join', at(h)); expect(floorOf(g.st.run!)).toEqual(floorOf(h.st.run!)); expect(JSON.stringify(g.st.run!.drops)).not.toBe(JSON.stringify(h.st.run!.drops)); g.win(); expect(g.st.cleared[0][0]).toBe(1); });
  it('앞선 층도 함께 깰 수 있지만 진행은 차례대로만 오른다', () => { const h = host(3), g = game(3); expect(why(() => g.act('start', 'story', 0, 4, 0))).toBe('locked'); g.act('join', at(h)); const r = g.win(); expect((r.out.reward as { won: boolean; first: boolean })).toMatchObject({ won: true, first: false }); expect(g.st.cleared[0][0]).toBe(0); });
  it('닫힌 지역 · 이상한 층은 거절한다', () => { const g = game(3); expect(why(() => g.act('join', { region: 2, floor: 1, diff: 0, seed: 5 }))).toBe('locked'); expect(why(() => g.act('join', { region: 0, floor: 1, diff: 1, seed: 5 }))).toBe('locked'); expect(why(() => g.act('join', 'x'))).toBe('no party'); for (const a of [undefined, {}, { region: 0, floor: 9, diff: 0, seed: 5 }, { region: 0, floor: 1, diff: 0, seed: -1 }, { region: 0, floor: 1, diff: 0, seed: 1.5 }]) expect(why(() => g.act('join', a))).toBe('bad input'); });
  it('끝나 갈 때 들어온 사람은 깬 것으로 치지 않고 주운 것만 받는다', () => { const h = host(), g = game(3); g.act('join', at(h)); const r = g.win(5000); expect((r.out.reward as { won: boolean }).won).toBe(false); expect(g.st.cleared[0][0]).toBe(0); expect(why(() => { h.win(1500); })).toBe('bad result'); });
  it('제 차례가 아닌 보스 층에 따라 들어가면 첫 처치 보상을 되풀이해 받지 못한다', () => { const low = (n: number) => { let k = 0; for (let i = 0; i < 60; i++) { const g = game(500 + i); g.st.cleared[0][0] = n; g.act('join', { region: 0, floor: 5, diff: 0, seed: 900 + i }); const r = g.st.run!, boss = floorOf(r).mobs.findIndex((m) => m.role === 'boss'); if (r.drops[boss].g < 2) k++; } return k; }; expect(low(0)).toBeGreaterThan(10); expect(low(4)).toBe(0); });
  it('화면에 쓰는 아이콘은 모두 파일이 있다', () => {
    const src = ['app', 'core', 'guide', 'panels', 'together', 'talk'].map((f) => readFileSync(new URL(`../src/ui/${f}.ts`, import.meta.url), 'utf8')).join('\n'), used = [...src.matchAll(/\b(?:draw|ic|ico)\('([a-z_0-9-]+)'\)/g)].map((m) => m[1]);
    expect(used.length).toBeGreaterThan(10); for (const n of [...used, 'gem-fire', 'gem-water', 'gem-wind', 'gem-earth', ...SHRINES.filter((x) => x.sec).map((x) => 'sh_' + x.id), 'st0', 'st1', 'st2', 'st3', 'potion']) expect(hasArt(n), n).toBe(true);
  });
});
