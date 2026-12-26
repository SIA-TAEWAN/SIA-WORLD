import { describe, expect, it } from 'vitest';
import { ELEMS, K, KNIGHTS } from '../../../supabase/functions/_shared/edungeon/data.ts';
import { Rng } from '../../../supabase/functions/_shared/edungeon/rng.ts';
import { floorOf, newState, runAction, type EdState } from '../../../supabase/functions/_shared/edungeon/rules.ts';
import { Bot } from '../src/sim/bot.ts';
import { STRIDE, footAt } from '../src/sim/gait.ts';
import { DT, STRIKE, World, type Input } from '../src/sim/world.ts';

const idle = (): Input => ({ mx: 0, mz: 0, attack: false, skill: 0, potion: false, aim: null });
function world(floor = 1, seed = 5, mod?: (s: EdState) => void) {
  const rng = new Rng(seed), st = newState(1.8e12, 1); mod?.(st);
  const r = runAction(st, 'start', ['story', 0, floor, 0], { now: 1.8e12, rnd: () => rng.next(), uuid: () => 'a' });
  return { w: new World({ st: r.state, run: r.state.run, rnd: () => rng.next() / 4294967296 }), st: r.state, rng };
}
it('디딘 발은 땅에서 미끄러지지 않는다', () => {
  for (const side of [0, 1] as const) {
    let at: number | null = null, steps = 0;
    for (let d = 0; d < STRIDE * 6; d += 0.013) { const f = footAt(d, side); if (!f.down) { at = null; continue; } const ground = d + f.along; if (at === null) { at = ground; steps++; } else expect(Math.abs(ground - at)).toBeLessThan(1e-9); }
    expect(steps).toBeGreaterThanOrEqual(6);
  }
});
it('누른 뒤 0.1초 안에 공격 판정이 난다', () => {
  expect(STRIKE).toBeLessThanOrEqual(0.1); const { w } = world(), inp = idle(); inp.attack = true;
  let n = 0; while (!w.events.some((e) => e.t === 'swing') && n < 60) { w.step(inp); n++; } expect(n * DT).toBeLessThanOrEqual(0.1);
});
it('이동 입력은 0.1초 안에 최고 속도의 90%에 닿는다', () => { const { w } = world(), inp = idle(); inp.mz = -1; for (let i = 0; i < 6; i++) w.step(inp); expect(Math.hypot(w.hero.vx, w.hero.vz)).toBeGreaterThan(w.stats.speed * 0.9); });
it('기사는 벽을 지나가지 못한다', () => { const { w, rng } = world(), inp = idle(); w.mobs = []; for (let i = 0; i < 6000; i++) { if (i % 40 === 0) { const a = rng.next(); inp.mx = Math.sin(a); inp.mz = Math.cos(a); } if (i % 200 === 0) { inp.skill = 1; w.hero.cds.fill(0); w.hero.mp = 100; } w.step(inp); expect(w.open(w.hero.x, w.hero.z)).toBe(true); } });
it('물약은 셋까지, 체력 40%', () => { const { w } = world(), inp = idle(); w.mobs = []; let used = 0; for (let i = 0; i < 5; i++) { w.hero.hp = w.stats.hp * 0.2; inp.potion = true; w.step(inp); if (w.hero.hp > w.stats.hp * 0.55) used++; for (let k = 0; k < 70; k++) w.step(idle()); } expect(used).toBe(K.potions); });
it('펫은 곁을 따라오고, 자는 적은 깨우지 않고, 싸움이 붙은 적만 친다', () => {
  for (const i of [0, 1, 2, 3, 4]) {
    const { w } = world(1, 5, (x) => { x.pets.s[i] = 5; x.pet = i; }), p = w.pal!, m = w.mobs[0], inp = idle(); w.mobs = [m]; w.stats.crit = 100; m.hp = m.max = 1e6; m.x = w.hero.x; m.z = w.hero.z - 1.5; m.atk = 0;
    m.st = 'idle'; m.speed = 0; (w as unknown as { wake(): void }).wake = () => undefined; let hits = 0; for (let k = 0; k < 120; k++) { m.st = 'idle'; w.step(inp); } expect(m.hp).toBe(1e6);
    w.events = []; for (let k = 0; k < 600; k++) { m.st = 'stun'; m.t = 9; m.x = w.hero.x; m.z = w.hero.z - 1.5; w.step(inp); } hits = w.events.filter((e) => e.t === 'pal').length; expect(hits).toBeGreaterThanOrEqual(4); expect(hits).toBeLessThanOrEqual(7);
    expect((1e6 - m.hp) / hits / w.stats.atk).toBeLessThan(0.55 * 1.6); expect(w.events.some((e) => e.t === 'hit' && e.crit)).toBe(false);
    w.mobs = []; w.hero.x = w.floor.start.x; w.hero.z = w.floor.start.z; for (let k = 0; k < 240; k++) w.step(inp); expect(Math.hypot(p.x - w.hero.x, p.z - w.hero.z)).toBeLessThan(2.4); expect(w.open(p.x, p.z)).toBe(true);
  }
});
it('방패형은 정면에서 맞으면 피해가 절반', () => {
  const hit = (dir: number) => { const { w } = world(4, 5, (x) => { x.cleared[0][0] = 3; }), m = w.mobs.find((x) => x.role === 'shield')!; w.mobs = [m]; w.stats.crit = 0; m.st = 'rest'; m.t = 9; m.hp = m.max = 1e6; m.x = w.hero.x; m.z = w.hero.z - 1.4; m.dir = dir; const inp = idle(); inp.attack = true; let s = 0; for (let i = 0; i < 6; i++) { w.step(inp); inp.attack = false; } for (const e of w.events) if (e.t === 'hit') s += e.dmg; return s; };
  const front = hit(0), back = hit(Math.PI); expect(front).toBeGreaterThan(0); expect(front / back).toBeGreaterThan(0.38); expect(front / back).toBeLessThan(0.62);
});
it.each(ELEMS)('%s: 봇이 1층을 깨고, 그 결과를 규칙이 받아들인다', (e) => {
  let won = 0;
  for (let s = 1; s <= 6 && !won; s++) {
    const { w, st, rng } = world(1, s * 31, (x) => { x.knight = e; x.cleared[0] = [10, 10, 10, 0]; x.lv = 3; x.cleared[0][0] = 10; }), b = new Bot(0.8, () => rng.next() / 4294967296), inp = idle();
    for (let i = 0; i < 60 * 400 && w.endT < 1.5; i++) { b.think(w, inp); w.step(inp); w.events.length = 0; }
    if (w.done !== 'won') continue;
    won++; if (w.time < 26) w.time = 26;
    const r = runAction(st, 'finish', [st.run!.id, w.result()], { now: st.run!.at + w.time * 1000, rnd: () => 1, uuid: () => 'b' }); expect(r.state.last!.won).toBe(true);
    expect(w.kills.length).toBeGreaterThan(floorOf(st.run!).mobs.length * 0.7);
  }
  expect(won, KNIGHTS[e].name).toBe(1);
});
it('길 안내를 따라가면 목표 앞에 닿는다', () => {
  for (const [floor, seed] of [[1, 5], [3, 9], [5, 3]]) {
    const { w } = world(floor, seed, (s) => { s.cleared[0][0] = 5; }), h = w.hero; let a = w.guide(), n = 0;
    for (; a !== null && n < 4000; n++) { const s = Math.sin(a) * 0.1, c = Math.cos(a) * 0.1; if (w.open(h.x + s, h.z)) h.x += s; if (w.open(h.x, h.z + c)) h.z += c; a = w.guide(); }
    const g = w.mobs[w.mobs.length - 1]; expect(n).toBeGreaterThan(20); expect(a).toBeNull(); expect(Math.hypot(g.x - h.x, g.z - h.z)).toBeLessThan(10);
  }
});
describe('멀리서 싸우는 두 직업', () => {
  const far = (e: 'lightning' | 'dark') => { const r = world(1, 5, (x) => { x.knight = e; x.cleared[0][0] = 10; x.lv = 40; }), m = r.w.mobs[0]; r.w.mobs = [m]; m.st = 'rest'; m.t = 99; m.atk = 0; m.hp = m.max = 1e6; m.x = r.w.hero.x; m.z = r.w.hero.z; for (const [dx, dz] of [[0, -4], [0, 4], [4, 0], [-4, 0]]) { let ok = true; for (let i = 1; i <= 12; i++) ok &&= r.w.open(r.w.hero.x + (dx * i) / 10, r.w.hero.z + (dz * i) / 10); if (ok) { m.x += dx; m.z += dz; break; } } for (const s of r.w.skills) s.open = true; r.w.hero.mp = 100; return { ...r, m }; };
  it.each(['lightning', 'dark'] as const)('%s: 떨어진 적을 기본 공격으로 맞힌다', (e) => { const { w, m } = far(e), inp = idle(); expect(Math.hypot(m.x - w.hero.x, m.z - w.hero.z)).toBeGreaterThan(3); inp.attack = true; for (let i = 0; i < 90; i++) w.step(inp); expect(m.hp).toBeLessThan(m.max); });
  it('그림자 이동 · 번개 구르기는 자리를 옮긴다', () => { for (const e of ['lightning', 'dark'] as const) { const { w } = far(e), inp = idle(), x = w.hero.x, z = w.hero.z; inp.skill = 1; w.step(inp); inp.skill = 0; for (let i = 0; i < 40; i++) w.step(inp); expect(Math.hypot(w.hero.x - x, w.hero.z - z), e).toBeGreaterThan(1); expect(w.open(w.hero.x, w.hero.z)).toBe(true); } });
  it('운석은 떨어진 뒤에 맞는다', () => { const { w, m } = far('dark'), inp = idle(); inp.skill = 3; w.step(inp); inp.skill = 0; const hp = m.hp; for (let i = 0; i < 6; i++) w.step(inp); expect(m.hp).toBe(hp); for (let i = 0; i < 120; i++) w.step(inp); expect(m.hp).toBeLessThan(hp); });
});
it('넷째 스킬은 15레벨부터 쓴다', () => { for (const lv of [14, 15]) { const { w } = world(1, 5, (s) => { s.lv = lv; s.tree[s.knight].fill(5); }); expect(w.skills).toHaveLength(5); expect(w.skills[4].open).toBe(lv === 15); } });
