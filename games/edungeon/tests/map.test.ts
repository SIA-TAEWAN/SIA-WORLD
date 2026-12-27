/** 층의 장치: 봉인(봉인석 · 열쇠지기 · 소탕) · 저주받은 상자 · 차원문 · 떠도는 구슬 */
import { describe, expect, it } from 'vitest';
import { K } from '../../../supabase/functions/_shared/edungeon/data.ts';
import { genFloor, goalOf, shareOf, type Floor } from '../../../supabase/functions/_shared/edungeon/floor.ts';
import { Rng } from '../../../supabase/functions/_shared/edungeon/rng.ts';
import { newState, runAction, thinOf, type EdState } from '../../../supabase/functions/_shared/edungeon/rules.ts';
import { BLADE, CURSE, DT, GATE, World, type Input } from '../src/sim/world.ts';

const idle = (): Input => ({ mx: 0, mz: 0, attack: false, skill: 0, potion: false, aim: null });
const hit = (id: number) => ({ id, d: 1e12, kx: 0, kz: 0, stun: 0, slow: 0, soft: 0, px: 0, pz: 0, dead: true, cut: false });
function world(seed: number, region = 1, floor = 2, mod?: (s: EdState) => void) {
  const rng = new Rng(seed), st = newState(1.8e12, 1); st.lv = 30; for (let r = 0; r < region; r++) st.cleared[0][r] = K.floors; st.cleared[0][region] = floor - 1; mod?.(st);
  const r = runAction(st, 'start', ['story', region, floor, 0], { now: 1.8e12, rnd: () => rng.next(), uuid: () => 'a' });
  return new World({ st: r.state, run: r.state.run, rnd: () => rng.next() / 4294967296 });
}
/** 바라는 층이 나올 때까지 씨앗을 바꾼다 */
function find(want: (w: World) => boolean, region = 1, floor = 2): World { for (let s = 1; s < 400; s++) { const w = world(s, region, floor); if (want(w)) return w; } throw new Error('no such floor'); }
const run = (w: World, sec: number, each?: () => void): void => { for (let i = 0; i < sec / DT; i++) { each?.(); w.step(idle()); } };
const cell = (f: Floor, x: number, z: number): number => f.cells[(z | 0) * f.w + (x | 0)];

describe('층 만들기', () => {
  it('같은 씨앗은 같은 층 (기기와 서버가 같은 것을 본다)', () => { for (const s of [1, 77, 4242]) expect(JSON.stringify(genFloor(s, 3, false, 2, 1))).toBe(JSON.stringify(genFloor(s, 3, false, 2, 1))); });
  it('이야기 층에는 모두 봉인이 있고, 풀 수 있게 놓인다', () => {
    const kinds = new Set<string>(); let gates = 0, curses = 0, blades = 0;
    for (let s = 1; s <= 300; s++) {
      const region = s % 5, floor = 1 + (s % K.floors), boss = floor === K.floors, f = genFloor(s * 7919, floor, boss, region, s % 3 === 0 ? 1 : 0), goal = goalOf(f); kinds.add(f.seal.kind);
      expect(f.seal.kind).not.toBe(''); expect(f.seal.need).toBeGreaterThan(0);
      const stones = f.spots.filter((o) => o.kind === 'seal'), keys = f.mobs.filter((m) => m.key);
      if (f.seal.kind === 'stones') { expect(stones.length).toBe(f.seal.need); expect(new Set(stones.map((o) => o.room)).size).toBe(stones.length); } else expect(stones.length).toBe(0);
      if (f.seal.kind === 'keys') { expect(keys.length).toBe(f.seal.need); expect(f.mobs[goal].key).toBeFalsy(); for (const m of keys) expect(m.trait).toBeGreaterThan(0); } else expect(keys.length).toBe(0);
      if (f.seal.kind === 'purge') expect(f.seal.need).toBeLessThan(f.mobs.length - 1);
      if (boss) expect(f.seal.kind).toBe('stones');
      // 차원문은 서로를 가리키는 한 쌍, 다른 방에
      const g = f.spots.map((o, i) => ({ o, i })).filter((x) => x.o.kind === 'gate'); if (g.length) { gates++; expect(g.length).toBe(2); expect(g[0].o.v).toBe(g[1].i); expect(g[1].o.v).toBe(g[0].i); expect(g[0].o.room).not.toBe(g[1].o.room); }
      const c = f.spots.filter((o) => o.curse); if (c.length) { curses++; expect(c.length).toBe(1); expect(c[0].kind).toBe('chest'); expect(c[0].v).toBe(1); }
      for (const o of f.spots) expect(cell(f, o.x, o.z)).toBe(1);
      if (f.blades.length) blades++; expect(f.blades.length).toBeLessThanOrEqual(4);
      for (const b of f.blades) { expect(Math.hypot(b.x2 - b.x1, b.z2 - b.z1)).toBeGreaterThanOrEqual(5); const n = Math.ceil(Math.hypot(b.x2 - b.x1, b.z2 - b.z1) * 2); for (let k = 0; k <= n; k++) expect(cell(f, b.x1 + ((b.x2 - b.x1) * k) / n, b.z1 + ((b.z2 - b.z1) * k) / n)).toBe(1); }
    }
    expect([...kinds].sort()).toEqual(['keys', 'purge', 'stones']); expect(gates).toBeGreaterThan(30); expect(curses).toBeGreaterThan(30); expect(blades).toBeGreaterThan(60);
  });
  it('맨 처음 층은 봉인석 둘뿐, 심연에는 장치가 없다', () => {
    for (let s = 1; s < 40; s++) { const f = genFloor(s, 1, false, 0, 0); expect(f.seal).toEqual({ kind: 'stones', need: 2 }); expect(f.spots.some((o) => o.kind === 'gate' || o.curse)).toBe(false); expect(f.blades.length).toBe(0);
      const a = genFloor(s, 3, false, 2, 0, true); expect(a.seal.kind).toBe(''); expect(a.spots.some((o) => o.kind === 'seal' || o.kind === 'gate' || o.curse)).toBe(false); expect(a.blades.length).toBe(0); }
  });
  it('몬스터가 줄어든 층은 한 마리의 몫이 크다', () => {
    expect(shareOf(0, 1, 0, false)).toBe(1); expect(shareOf(0, 2, 0, false)).toBe(2); expect(shareOf(2, 3, 0, false)).toBe(1); expect(shareOf(2, 4, 0, false)).toBeCloseTo(1.6); expect(shareOf(2, 5, 0, true)).toBe(1);
    expect(thinOf('abyss', 0, 9, 0)).toBe(1); expect(thinOf('story', 1, 4, 0)).toBeCloseTo(K.thin * 1.6); expect(thinOf('story', 1, K.floors, 0)).toBe(K.thin);
  });
});
describe('봉인', () => {
  it('봉인된 목표는 다치지 않고, 봉인석을 모두 깨면 풀린다', () => {
    const w = find((x) => x.seal.kind === 'stones'), goal = goalOf(w.floor), g = w.mobs.find((m) => m.id === goal)!; w.mobs = [g];
    expect(w.seal.open).toBe(false); w.take([hit(goal)]); expect(g.dead).toBeFalsy(); expect(g.hp).toBe(g.max); expect(w.nearest(999)).toBeNull();
    const stones = w.things.filter((o) => o.kind === 'seal'); let seen = 0;
    for (const [i, o] of stones.entries()) { w.hero.x = o.x; w.hero.z = o.z + 1; w.events.length = 0; w.step(idle()); seen += w.events.filter((e) => e.t === 'seal').length; expect(w.seal.got).toBe(i + 1); expect(w.seal.open).toBe(i === stones.length - 1); }
    expect(seen).toBe(stones.length); expect(w.events.some((e) => e.t === 'unseal')).toBe(true); expect(w.nearest(999)).toBe(g);
    w.take([hit(goal)]); run(w, 0.2); expect(g.dead).toBeTruthy();
  });
  it('열쇠지기를 모두 잡으면 풀린다', () => {
    const w = find((x) => x.seal.kind === 'keys'), keys = w.mobs.filter((m) => m.key); expect(keys.length).toBe(w.seal.need);
    for (const [i, m] of keys.entries()) { expect(w.seal.open).toBe(false); w.take([hit(m.id)]); w.step(idle()); expect(w.seal.got).toBe(i + 1); }
    expect(w.seal.open).toBe(true);
  });
  it('소탕: 정한 수만큼 잡으면 풀린다 (불려 나온 적은 세지 않는다)', () => {
    const w = find((x) => x.seal.kind === 'purge'), goal = goalOf(w.floor), l = w.mobs.filter((m) => m.id !== goal && m.role !== 'goblin').slice(0, w.seal.need);
    w.take(l.slice(0, -1).map((m) => hit(m.id))); w.step(idle()); expect(w.seal.got).toBe(w.seal.need - 1); expect(w.seal.open).toBe(false);
    w.take([hit(l[l.length - 1].id)]); w.step(idle()); expect(w.seal.open).toBe(true);
  });
});
describe('장치', () => {
  it('차원문: 잠깐 서 있으면 짝으로 건너가고, 내려서기 전에는 되돌아가지 않는다', () => {
    const w = find((x) => x.things.some((o) => o.kind === 'gate')), a = w.things.find((o) => o.kind === 'gate')!, b = w.things[a.v]; w.mobs = []; w.orbs.length = 0; w.floor.blades.length = 0;
    w.hero.x = a.x; w.hero.z = a.z; run(w, GATE.hold - 0.1); expect(Math.hypot(w.hero.x - a.x, w.hero.z - a.z)).toBeLessThan(0.1);
    run(w, 0.2); expect(Math.hypot(w.hero.x - b.x, w.hero.z - b.z)).toBeLessThan(0.1); run(w, 2); expect(Math.hypot(w.hero.x - b.x, w.hero.z - b.z)).toBeLessThan(0.1);
    // 스쳐 지나가면 타지 않는다
    w.hero.x = b.x + 3; run(w, 0.2); w.hero.x = b.x; run(w, GATE.hold * 0.5); w.hero.x = b.x + 3; run(w, 0.2); w.hero.x = b.x; run(w, GATE.hold * 0.7); expect(Math.hypot(w.hero.x - b.x, w.hero.z - b.z)).toBeLessThan(0.1);
    run(w, GATE.hold * 0.5); expect(Math.hypot(w.hero.x - a.x, w.hero.z - a.z)).toBeLessThan(0.1);
  });
  it('저주받은 상자: 다가가면 두 번 몰려오고, 다 물리쳐야 열린다', () => {
    const w = find((x) => x.things.some((o) => o.curse)), o = w.things.find((x) => x.curse)!; w.mobs = w.mobs.filter((m) => m.id === goalOf(w.floor)); w.orbs.length = 0; w.floor.blades.length = 0;
    const keep = (): void => { w.hero.hp = w.stats.hp; }, wave = (): number[] => w.mobs.filter((m) => m.cur === o.i && !m.dead).map((m) => m.id);
    w.hero.x = o.x; w.hero.z = o.z + CURSE.near + 2; run(w, 6, keep); expect(o.wave).toBeFalsy(); expect(wave().length).toBe(0);
    w.hero.z = o.z + 1; run(w, 0.1, keep); expect(o.wave).toBe(1); const n1 = wave().length; expect(n1).toBeGreaterThanOrEqual(4);
    run(w, 6, keep); expect(o.used).toBeFalsy(); expect(o.wave).toBe(1);
    w.take(wave().map(hit)); run(w, 0.1, keep); expect(o.wave).toBe(2); expect(wave().length).toBeGreaterThan(n1 - 1); expect(o.used).toBeFalsy();
    w.take(wave().map(hit)); run(w, 0.1, keep); expect(o.wave).toBe(9); expect(w.events.some((e) => e.t === 'uncurse')).toBe(true);
    run(w, 6, keep); expect(o.used).toBeTruthy(); expect(w.opened).toContain(o.i);
  });
  it('떠도는 구슬: 닿으면 다치고, 붙어 있어도 0.9초에 한 번', () => {
    const w = find((x) => x.orbs.length > 0); w.mobs = []; const o = w.orbs[0]; let hits = 0;
    run(w, 0.5); const hp = w.hero.hp; for (let i = 0; i < 2 / DT; i++) { w.hero.x = o.x; w.hero.z = o.z; w.hero.hp = w.stats.hp; w.step(idle()); const n = w.events.filter((e) => e.t === 'blade').length; hits += n; if (n) expect(w.hero.hp).toBeLessThan(w.stats.hp); w.events.length = 0; }
    expect(hp).toBe(w.stats.hp); expect(hits).toBeGreaterThanOrEqual(2); expect(hits).toBeLessThanOrEqual(3); expect(BLADE.r).toBeLessThan(1.2);
    // 길을 벗어나지 않는다
    const b = w.floor.blades[0]; for (let i = 0; i < 600; i++) { w.hero.x = w.floor.start.x; w.hero.z = w.floor.start.z; w.step(idle()); expect(Math.min(b.x1, b.x2) - 0.01).toBeLessThanOrEqual(o.x); expect(Math.max(b.x1, b.x2) + 0.01).toBeGreaterThanOrEqual(o.x); expect(w.open(o.x, o.z)).toBe(true); }
  });
});
