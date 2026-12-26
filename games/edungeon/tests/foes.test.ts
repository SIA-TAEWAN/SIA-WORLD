import { describe, expect, it } from 'vitest';
import { K, REGIONS } from '../../../supabase/functions/_shared/edungeon/data.ts';
import { genFloor, goalOf } from '../../../supabase/functions/_shared/edungeon/floor.ts';
import { HUES, RULES, VARY, bossMoves } from '../../../supabase/functions/_shared/edungeon/foes.ts';
import { Rng } from '../../../supabase/functions/_shared/edungeon/rng.ts';
import { floorOf, newState, runAction, type EdState } from '../../../supabase/functions/_shared/edungeon/rules.ts';
import { DT, World, type Input, type Mob } from '../src/sim/world.ts';

const idle = (): Input => ({ mx: 0, mz: 0, attack: false, skill: 0, potion: false, aim: null });
const T0 = 1.8e12;
/** 그 지역 · 난이도의 4층 (rule 을 주면 그 특별 규칙이 나올 때까지) */
function start(region = 0, diff = 0, rule = -1, floor = 4): { w: World; st: EdState } {
  const rng = new Rng(region * 10 + diff + 1), st = newState(T0, 1); st.first = 'fire'; st.lv = 50;
  for (let d = 0; d <= diff; d++) for (let r = 0; r < 5; r++) st.cleared[d][r] = d < diff || r < region ? K.floors : r === region ? floor - 1 : 0;
  for (let i = 0; i < 400; i++) { const s = runAction(st, 'start', ['story', region, floor, diff], { now: T0, rnd: () => rng.next(), uuid: () => 'a' }).state; if (rule < 0 || floorOf(s.run!).rule === rule) return { st: s, w: new World({ st: s, run: s.run, rnd: () => rng.next() / 4294967296 }) }; }
  throw new Error('그 규칙의 층이 안 나왔다');
}
/** 한 마리만 남겨 곁에 세운다 */
function duel(w: World, pick: (m: Mob) => boolean, far: number): Mob { const m = w.mobs.find(pick)!; w.mobs = [m]; m.hp = m.max = 1e9; m.x = w.hero.x; m.z = w.hero.z - far; m.st = 'move'; m.artT = 0; m.cd = 99; w.stats.hp = w.hero.hp = 1e9; w.stats.crit = 0; return m; }
const run = (w: World, sec: number) => { for (let i = 0; i < sec / DT; i++) w.step(idle()); };

describe('층의 몬스터', () => {
  it('씨앗이 같으면 변종 · 섞임 · 규칙까지 똑같고, 목표는 늘 맨 뒤다', () => {
    for (let s = 1; s < 120; s++) { const a = [s * 77, 1 + (s % 5), s % 5 === 4, s % 5, s % 3] as const, f = genFloor(...a); expect(genFloor(...a)).toEqual(f); const g = f.mobs[goalOf(f)]; expect(f.boss ? g.role === 'boss' : g.trait > 0 && g.room === f.rooms.length - 1).toBe(true); for (const m of f.mobs) expect(f.cells[(m.z | 0) * f.w + (m.x | 0)]).toBe(1); }
  });
  it('첫 두 층은 배우는 층이라 변종도 규칙도 없다. 뒤로 갈수록 는다', () => {
    const n = [0, 0, 0]; for (let s = 1; s < 200; s++) { for (const fl of [1, 2]) { const f = genFloor(s, fl, false, 0); expect([f.rule, f.mobs.some((m) => m.v || m.kin !== undefined)]).toEqual([0, false]); } for (const w of [0, 1, 2]) { const f = genFloor(s, 4, false, 2, w); if (f.rule) n[w]++; if (!w) expect(f.mobs.some((m) => m.kin !== undefined)).toBe(false); } }
    expect(n[0]).toBeGreaterThan(35); expect(n[1]).toBeGreaterThan(n[0]); expect(n[2]).toBeGreaterThan(n[1]);
  });
  it('다섯 지역 · 네 종류 · 세 모습이 모두 나온다 (60종)', () => { const seen = new Set<string>(); for (let r = 0; r < 5; r++) for (let s = 1; s < 60; s++) for (const m of genFloor(s, 5, false, r).mobs) if (m.role in VARY) seen.add(`${r}${m.role}${m.v ?? 0}`); expect(seen.size).toBe(60); expect(HUES).toHaveLength(REGIONS.length); });
  it('악몽 · 지옥에는 다른 지역의 몬스터가 섞인다. 종류마다 한 곳에서만 온다', () => { let mix = 0; for (let s = 1; s < 60; s++) { const f = genFloor(s, 4, false, 1, 2), by = new Map<string, number>(); for (const m of f.mobs) if (m.kin !== undefined) { mix++; expect(m.kin).not.toBe(1); expect(by.get(m.role) ?? m.kin).toBe(m.kin); by.set(m.role, m.kin); } } expect(mix).toBeGreaterThan(1000); });
  it('특별 규칙: 떼 · 보물 · 정예', () => {
    for (let s = 1; s < 300; s++) { const f = genFloor(s, 4, false, 3, 2), id = RULES[f.rule].id, n = f.rooms.length; if (id === 'horde') expect(f.mobs.filter((m) => m.tiny).length).toBeGreaterThan((n - 1) * 9); else expect(f.mobs.some((m) => m.tiny)).toBe(false); if (id === 'hoard') { expect(f.spots.filter((x) => x.kind === 'chest').length).toBeGreaterThanOrEqual(n - 2); expect(f.mobs.filter((m) => m.role === 'goblin')).toHaveLength(1); } if (id === 'den') for (let i = 1; i < n; i++) expect(f.mobs.some((m) => m.room === i && m.trait)).toBe(true); }
  });
  it('작은 떼는 장비를 주지 않고 경험치도 적다. 어려운 규칙은 보상이 는다', () => {
    const { st } = start(1, 0, 3), f = floorOf(st.run!), tiny = f.mobs.map((m, i) => (m.tiny ? i : -1)).filter((i) => i >= 0); expect(tiny.some((i) => st.run!.drops[i])).toBe(false);
    const fin = (s: EdState, kills: number[]) => runAction(s, 'finish', [s.run!.id, { won: false, ms: 60_000, kills, picks: [], pots: 0 }], { now: T0 + 90_000, rnd: () => 5, uuid: () => 'b' }).state.last!; const big = f.mobs.map((m, i) => (m.role === 'rush' && !m.tiny && !m.trait ? i : -1)).filter((i) => i >= 0).slice(0, 10);
    expect(fin(st, tiny.slice(0, 10)).xp / fin(st, big).xp).toBeCloseTo(0.3, 1);
  });
});

describe('몬스터의 기술', () => {
  it('변종마다 바닥에 먼저 보이고 나서 때린다', () => {
    for (const [role, v, far, shape] of [['rush', 1, 4, 'beam'], ['rush', 2, 3.5, 'circle'], ['shoot', 1, 5, 'circle'], ['shield', 1, 1.8, 'cone'], ['shield', 2, 1.5, 'circle']] as const) {
      const { w } = start(0); let m = w.mobs.find((x) => x.role === role && !x.trait)!; m.v = v; m = duel(w, (x) => x === m, far); w.step(idle()); expect([role, v, m.st, w.tells[0]?.shape]).toEqual([role, v, 'wind', shape]); expect(w.tells[0].t).toBeGreaterThan(0.6); const hp = w.hero.hp; run(w, 0.5); expect(w.hero.hp).toBe(hp); run(w, 1.4); expect(w.hero.hp).toBeLessThan(hp);
    }
  });
  it('돌진과 뛰어 찍기는 겨눈 자리까지 간다', () => { const { w } = start(0); let m = w.mobs.find((x) => x.role === 'rush' && !x.trait)!; m.v = 1; m = duel(w, (x) => x === m, 4); m.speed = 0; w.step(idle()); const ax = m.ax!, az = m.az!; run(w, 1.15); expect(Math.hypot(m.x - ax, m.z - az)).toBeLessThan(0.8); });
  it('부채꼴 화살은 다섯 발, 고향의 원소로', () => { const { w } = start(0); let m = w.mobs.find((x) => x.role === 'shoot' && !x.trait)!; m.v = 2; m.kin = 1; m = duel(w, (x) => x === m, 5); let n = 0; for (let i = 0; i < 60; i++) { w.step(idle()); n = Math.max(n, w.shots.length); } expect(n).toBe(5); expect(w.shots.every((s) => s.e === 'water')).toBe(true); });
  it('정예는 고향마다 다른 큰 기술을 쓴다', () => {
    const got = REGIONS.map((_, r) => { const { w } = start(1); let m = w.mobs.find((x) => x.trait)!; m.kin = r; m = duel(w, (x) => x === m, 4); let n = 0; for (let i = 0; i < 90; i++) { w.step(idle()); n = Math.max(n, w.tells.length); } return n; }); expect(got.slice(0, 4)).toEqual([5, 7, 3, 8]); expect(got[4]).toBeGreaterThan(1);
  });
  it('쓰러뜨리거나 기절시키면 예고가 사라진다', () => { for (const kill of [true, false]) { const { w } = start(1); const m = duel(w, (x) => !!x.trait && x.trait !== 3, 4); m.kin = 3; w.step(idle()); expect(w.tells.length).toBeGreaterThan(3); if (kill) { m.dead = true; } else { m.st = 'stun'; m.t = 1; } run(w, 0.1); expect(w.tells).toHaveLength(0); } });
  it('한 몬스터의 공격이 겹친 자리에서도 한 번만 맞는다', () => { const { w } = start(1), one = (n: number) => { w.mobs.forEach((m) => { m.st = 'stun'; m.t = 99; }); w.tells = Array.from({ length: n }, () => ({ shape: 'circle' as const, x: w.hero.x, z: w.hero.z, r: 3, dir: 0, w: 0, t: 0.05, max: 1, dmg: 100, hurtMobs: false, from: w.mobs[0].id })); w.time += 5; w.events = []; run(w, 0.1); return w.events.filter((e) => e.t === 'hurt').length; }; expect([one(1), one(6)]).toEqual([1, 1]); });
  it('재앙의 층에서는 싸우는 동안 하늘에서 떨어진다', () => { const { w } = start(1, 0, 2); w.hero.hp = w.stats.hp = 1e9; run(w, 6); expect(w.tells).toHaveLength(0); const m = w.mobs.find((x) => !x.trait && x.role === 'rush')!; m.st = 'stun'; m.t = 1e9; let n = 0; for (let i = 0; i < 360; i++) { w.step(idle()); n = Math.max(n, w.tells.filter((t) => t.sky).length); } expect(n).toBeGreaterThanOrEqual(3); });
  it('질풍의 층은 나도 적도 빠르다', () => { const a = start(1, 0, 6).w, b = start(1, 0, 0).w; expect(a.stats.speed / b.stats.speed).toBeCloseTo(1.15, 2); });
});

describe('난이도마다 다른 보스', () => {
  it('보통은 그대로, 악몽은 하나 · 지옥은 둘을 더 쓴다', () => { for (let r = 0; r < 5; r++) for (const p of [0, 1]) { const b = REGIONS[r].moves[p]; expect(bossMoves(b, r, 0, p)).toEqual(b); expect([1, 2].map((w) => bossMoves(b, r, w, p).filter((m) => ['march', 'cross', 'spiral'].includes(m)).length)).toEqual([1, 2]); } });
  it('새 공격 셋은 모두 피할 자리가 있다', () => {
    for (const mv of ['march', 'cross', 'spiral'] as const) for (const phase of [0, 1]) { const { w } = start(0, 2, -1, 5), b = w.boss!; w.phase = phase; w.mobs = [b]; w.hero.x = b.x; w.hero.z = b.z + 4; (w as unknown as { bossMove(b: Mob, m: string): void }).bossMove(b, mv); const inT = (w as unknown as { inTell(t: unknown, x: number, z: number, r: number): boolean }).inTell.bind(w), first = Math.min(...w.tells.map((t) => t.max)); let safe = 0; for (let x = -6; x <= 6; x += 0.5) for (let z = -6; z <= 6; z += 0.5) if (w.open(b.x + x, b.z + z) && !w.tells.some((t) => t.max < first + 0.2 && inT(t, b.x + x, b.z + z, 0.35))) safe++; expect(safe).toBeGreaterThan(60); }
  });
});
