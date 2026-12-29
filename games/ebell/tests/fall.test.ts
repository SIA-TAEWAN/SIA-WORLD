/** 보스마다 다른 쓰러지는 모습(gfx/fall.ts): 자세의 계산만 본다. 그리는 것은 실제 화면에서 확인한다 */
import { describe, expect, it } from 'vitest';
import { BOSS } from '../src/data/foes.ts';
import type { BossId } from '../src/data/types.ts';

const { BREAK, GONE, LATE, POSE, Pose, kneel } = await import('../src/gfx/fall.ts');

const KNEEL: BossId[] = ['ashen', 'serael'], STAY: string[] = ['golem', 'judge'], ids = Object.keys(POSE) as (keyof typeof POSE)[];
const at = (id: keyof typeof POSE, t: number, calm = false, y0 = 0): InstanceType<typeof Pose> => { const p = new Pose(); POSE[id](p, t, y0, calm); return p; };
const nums = (p: InstanceType<typeof Pose>): number[] => [p.side, p.y, p.rx, p.rz, p.sy, p.sw, p.gone, ...Object.values(p.bend).flat()];

describe('보스의 쓰러지는 모습', () => {
  it('보스마다 제 모습이 있고, 서로 같은 것이 없다', () => {
    expect([...ids, ...KNEEL].sort()).toEqual(Object.keys(BOSS).sort());
    const seen = new Set(ids.map((id) => JSON.stringify([0.4, 0.8, 1.1].map((t) => nums(at(id, t)).map((n) => n.toFixed(2)))))); expect(seen.size).toBe(ids.length);
    expect(kneel('ashen', 0.5)).not.toEqual(kneel('serael', 0.5));
  });
  it('어느 순간에도 값이 수이고, 이어지는 순간 사이에 갑자기 튀지 않는다', () => {
    for (const id of ids) for (const calm of [false, true]) for (const y0 of [0, 2.4]) { let was = nums(at(id, 0, calm, y0)); for (let t = 0; t <= 3; t += 1 / 60) { const p = at(id, t, calm, y0), n = nums(p); for (const v of n) expect(Number.isFinite(v)).toBe(true); if (calm) n.forEach((v, i) => expect(Math.abs(v - was[i]), `${id} ${t.toFixed(2)} #${i}`).toBeLessThan(0.45)); was = n; } }
  });
  it('선 자리에서 시작한다: 쓰러진 순간에는 보이는 몸이 그대로다', () => {
    for (const id of ids) { const p = at(id, 0, true, 2.4); expect(p.y).toBeCloseTo(2.4, 5); expect(p.gone).toBe(0); expect(p.sy).toBeCloseTo(1, 5); }
  });
  it('한 번 지워지기 시작하면 되돌아오지 않고, 이어지는 장면이 열리기 전에 사라진다 (돌무더기 · 빈 갑옷은 장면 동안 남는다)', () => {
    for (const id of ids) { let g = 0; for (let t = 0; t <= 3; t += 0.02) { const n = at(id, t).gone; expect(n).toBeGreaterThanOrEqual(g); g = n; } const end = STAY.includes(id) ? LATE : GONE; expect(at(id, end).gone).toBe(1); if (STAY.includes(id)) expect(at(id, 2.4).gone).toBe(0); }
    expect(GONE).toBeLessThan(2.2); expect(LATE).toBeLessThan(3); for (const [t] of Object.values(BREAK)) expect(t).toBeLessThan(GONE);
  });
  it('기사 둘은 무릎을 꿇은 채 머문다', () => {
    for (const id of KNEEL) { for (let t = 1.6; t <= 3; t += 0.05) { const k = kneel(id, t); expect(k.knee).toBeGreaterThan(0.25); expect(k.knee).toBeLessThan(0.45); expect(k).toEqual(kneel(id, 1.6)); } expect(kneel(id, 0).knee).toBe(0); }
  });
});
