/** 손맛의 시간(gfx/pace.ts): 멈춤 · 느린 화면은 화면 쪽 시간만 줄이고, 싸움의 판정 · 피해 · 기록 시간은 그대로다 */
import { describe, expect, it } from 'vitest';
import { KNIGHT } from '../src/data/knights.ts';
import { Pace, SLOW_MAX, STOP_BANK, STOP_MAX } from '../src/gfx/pace.ts';
import { knightStat } from '../src/sim/rules.ts';
import { World, member, noInput } from '../src/sim/world.ts';

const STEP = 1 / 60;
describe('멈춤 · 느린 화면', () => {
  it('멈춘 동안에는 규칙에 시간을 넘기지 않고, 끝나면 제 빠르기로 돌아온다', () => {
    const p = new Pace(); p.stop(0.06); expect(p.stopped).toBe(true);
    p.step(0.016); expect(p.sim).toBe(0); expect(p.view).toBeGreaterThan(0); expect(p.view).toBeLessThan(0.016);
    let sim = 0; for (let i = 0; i < 10; i++) { p.step(0.016); sim += p.sim; }
    expect(p.stopped).toBe(false); expect(sim).toBeCloseTo(0.016 * 11 - 0.06, 5);
    p.step(0.016); expect(p.sim).toBeCloseTo(0.016, 9); expect(p.view).toBeCloseTo(0.016, 9);
  });
  it('한 번의 멈춤에는 상한이 있고, 잇따라 걸어도 게임이 굳지 않는다', () => {
    const p = new Pace(); p.stop(5); let held = 0; for (let i = 0; i < 60; i++) { p.step(STEP); held += STEP - p.sim; }
    expect(held).toBeCloseTo(STOP_MAX, 5);
    // 화면마다 멈춤을 걸어도 (스킬 연타) 10초 동안 멈춘 시간은 3할을 넘지 않는다
    const q = new Pace(); let stopT = 0; for (let i = 0; i < 600; i++) { q.stop(0.1); q.step(STEP); stopT += STEP - q.sim; }
    expect(stopT).toBeLessThan(10 * 0.3); expect(stopT).toBeGreaterThan(STOP_BANK);
  });
  it('느린 화면은 정한 시간 안에 풀리고, 끝난 직후에는 다시 걸리지 않는다', () => {
    const p = new Pace(); p.slow(0.3, 99); let t = 0, sim = 0; while (p.slowed && t < 5) { p.step(STEP); t += STEP; sim += p.sim; }
    expect(t).toBeLessThanOrEqual(SLOW_MAX + STEP * 2); expect(sim).toBeLessThan(t); expect(sim).toBeGreaterThan(t * 0.25);
    p.slow(0.3, 0.5); expect(p.slowed).toBe(false); p.step(STEP); expect(p.sim).toBeCloseTo(STEP, 9);
    for (let i = 0; i < 60; i++) p.step(STEP); p.slow(0.3, 0.5); expect(p.slowed).toBe(true);
  });
});

describe('규칙은 그대로다', () => {
  /** 화면이 싸움을 돌리는 방식 그대로: 들쭉날쭉한 화면 시간을 모아 1/60초 걸음으로 규칙을 민다. feel 이면 타격마다 멈춤 · 느린 화면을 건다 */
  function play(feel: boolean): { log: string[]; time: number; steps: number; frames: number } {
    const s = knightStat(KNIGHT.kai, 3, 0, 0), w = new World({ w: 40, lv: 3, diff: 1, party: [member('kai', s.hp, s.atk), member('rina', s.hp, s.atk)], potions: 3, seed: 7 });
    for (const [x, z] of [[4, 0], [5, 1], [5.5, -1], [7, 0.5]]) { const m = w.spawn('boar', x, z); m.bornT = 0; }
    const p = new Pace(), log: string[] = []; let acc = 0, steps = 0, frames = 0, seed = 1;
    const rnd = (): number => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    while (steps < 60 * 12 && frames < 60 * 200) {
      frames++; const dt = 0.008 + rnd() * 0.02; if (feel) p.step(dt); acc += feel ? p.sim : dt;
      let n = 0; while (acc >= STEP && n++ < 5 && steps < 60 * 12) {
        acc -= STEP; const i = noInput(); i.atk = true; i.atkTap = steps % 9 === 0; i.mx = steps % 120 < 80 ? 1 : -0.4; i.s1 = steps % 200 === 50; i.s2 = steps % 260 === 130; i.jump = steps % 170 === 90; i.swap = steps % 300 === 220;
        w.ev = []; w.step(STEP, i); steps++;
        for (const e of w.ev) { if (e.t === 'hit') { log.push(`${steps}:hit:${e.dmg}:${e.kill}`); if (feel) { p.stop(e.big ? 0.1 : 0.04); if (e.kill) p.slow(0.3, 0.6); } } else if (e.t === 'hurt') { log.push(`${steps}:hurt:${e.dmg}`); if (feel) p.stop(0.05); } else if (e.t === 'die') log.push(`${steps}:die`); }
      }
    }
    return { log, time: w.time, steps, frames };
  }
  it('멈춤 · 느린 화면을 걸어도 같은 걸음에 같은 타격 · 피해 · 처치가 나고, 싸움의 시간이 같다', () => {
    const a = play(false), b = play(true);
    expect(a.log.length).toBeGreaterThan(10); expect(b.log).toEqual(a.log); expect(b.time).toBe(a.time); expect(b.steps).toBe(a.steps);
    expect(b.frames).toBeGreaterThan(a.frames); // 화면 쪽 시간만 더 흘렀다
  });
});
