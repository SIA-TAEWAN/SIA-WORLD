import { Vector4 } from 'three';
import { describe, expect, it } from 'vitest';
import { LAMPS, pickLamps } from '../src/gfx/air';

const slots = (): Vector4[] => Array.from({ length: LAMPS }, () => new Vector4(9, 9, 9, 9));
describe('공기 중의 빛: 등불 고르기', () => {
  it('가까운 것부터 LAMPS 개만 고른다', () => {
    const out = slots(), all = Array.from({ length: 20 }, (_, i) => ({ x: 20 - i, z: 0 })); pickLamps(all, 0, 0, out);
    expect(out.map((v) => v.x)).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
  });
  it('멀어질수록 서서히 꺼지고, 남는 칸은 앞 구역의 등불을 남기지 않는다', () => {
    const out = slots(); pickLamps([{ x: 3, z: 0 }, { x: 14, z: 0, y: 0.6 }, { x: 40, z: 0 }], 0, 0, out);
    expect(out[0].w).toBe(1); expect(out[1].w).toBeCloseTo(0.5); expect(out[1].y).toBe(0.6); expect(out.slice(2).every((v) => v.w === 0)).toBe(true);
  });
});
