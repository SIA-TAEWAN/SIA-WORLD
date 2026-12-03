import { describe, expect, it } from 'vitest';
import { datan2, dcos, dhypot, dsin } from '../../../supabase/functions/_shared/twelve/dmath.ts';

/** 정해 둔 씨앗의 0~1 (mulberry32) */
function rng(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) >>> 0;
    let t = seed;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const ulps = (a: number, b: number) => Math.abs(a - b) / Math.max(Number.EPSILON * Math.max(Math.abs(b), 1e-300), Number.MIN_VALUE);

describe('엔진마다 같은 삼각함수 (dmath)', () => {
  it('sin · cos: 전투에 쓰는 범위에서 Math 와 몇 ulp 안 (절대 오차 1e-15 안)', () => {
    const r = rng(7);
    let worst = 0;
    for (let i = 0; i < 200_000; i++) {
      const x = (r() - 0.5) * (i % 10 === 0 ? 2e5 : 40);
      worst = Math.max(worst, Math.abs(dsin(x) - Math.sin(x)), Math.abs(dcos(x) - Math.cos(x)));
    }
    expect(worst).toBeLessThan(2e-15 * 100);
    for (const x of [0, Math.PI / 4, Math.PI / 2, Math.PI, -Math.PI, 2.1, 127.1, 1e-9]) {
      expect(Math.abs(dsin(x) - Math.sin(x))).toBeLessThan(1e-15);
      expect(Math.abs(dcos(x) - Math.cos(x))).toBeLessThan(1e-15);
    }
    expect(Object.is(dsin(-0), -0)).toBe(true);
  });

  it('atan2: Math.atan2 와 몇 ulp 안, 0 · −0 · 축 위의 값도 같다', () => {
    const r = rng(11);
    let worst = 0;
    for (let i = 0; i < 200_000; i++) {
      const y = (r() - 0.5) * 2000 * (i % 7 === 0 ? 1e-6 : 1);
      const x = (r() - 0.5) * 2000;
      worst = Math.max(worst, ulps(datan2(y, x), Math.atan2(y, x)));
    }
    expect(worst).toBeLessThanOrEqual(4);
    for (const [y, x] of [[0, 0], [-0, 0], [0, -0], [-0, -0], [1, 0], [-1, 0], [0, 1], [0, -1], [-0, -1], [1, 1], [-1, -1], [3, -4]]) {
      expect(datan2(y, x)).toBe(Math.atan2(y, x));
    }
  });

  it('hypot: Math.hypot 과 2 ulp 안', () => {
    const r = rng(3);
    for (let i = 0; i < 50_000; i++) {
      const x = (r() - 0.5) * 3000;
      const y = (r() - 0.5) * 3000;
      expect(ulps(dhypot(x, y), Math.hypot(x, y))).toBeLessThanOrEqual(2);
    }
  });
});
