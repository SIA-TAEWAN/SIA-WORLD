import { expect, it } from 'vitest';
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
  for (const [floor, seed] of [[1, 5], [5, 9], [10, 3]]) {
    const { w } = world(floor, seed, (s) => { s.cleared[0][0] = 10; }), h = w.hero; let a = w.guide(), n = 0;
    for (; a !== null && n < 4000; n++) { const s = Math.sin(a) * 0.1, c = Math.cos(a) * 0.1; if (w.open(h.x + s, h.z)) h.x += s; if (w.open(h.x, h.z + c)) h.z += c; a = w.guide(); }
    const g = w.mobs[w.mobs.length - 1]; expect(n).toBeGreaterThan(20); expect(a).toBeNull(); expect(Math.hypot(g.x - h.x, g.z - h.z)).toBeLessThan(10);
  }
});
