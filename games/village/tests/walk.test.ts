import { describe, expect, it } from 'vitest';
import { faceLeft, stepWalk, type WalkBody } from '../src/scenes/walk';

const SPEED = 44;
/** 작은 난수 (같은 결과가 나오게) */
const rng = (seed: number) => () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);

describe('주민 걷기 (walk.ts)', () => {
  it('어디로 가든 목적지에 닿는다 (맴돌지 않는다) · 빠르기를 넘지 않는다 · 너무 크게 돌아가지 않는다', () => {
    const r = rng(7);
    for (let i = 0; i < 500; i++) {
      const b: WalkBody = { x: 0, y: 0, tx: (r() - 0.5) * 600, ty: (r() - 0.5) * 600, head: r() * Math.PI * 2, spd: r() < 0.3 ? SPEED * r() : 0 };
      const straight = Math.hypot(b.tx, b.ty);
      let t = 0;
      let path = 0;
      let fast = 0;
      const limit = ((straight / SPEED) * 2 + 3) * 1000;
      for (;;) {
        const px = b.x;
        const py = b.y;
        const done = stepWalk(b, 16, SPEED);
        path += Math.hypot(b.x - px, b.y - py);
        fast = Math.max(fast, b.spd);
        t += 16;
        if (done) break;
        // 곧장 걷는 시간의 넉넉히 두 배 + 3초 안에는 닿는다
        if (t > limit) break;
      }
      expect(t).toBeLessThanOrEqual(limit);
      expect(fast).toBeLessThanOrEqual(SPEED + 1e-9);
      expect(b.x).toBe(b.tx);
      expect(b.y).toBe(b.ty);
      expect(b.spd).toBe(0);
      expect(path).toBeLessThan(straight * 1.6 + 80);
    }
  });

  it('출발은 천천히 빨라진다', () => {
    const b: WalkBody = { x: 0, y: 0, tx: 400, ty: 0, head: 0, spd: 0 };
    stepWalk(b, 16, SPEED);
    expect(b.spd).toBeLessThan(SPEED / 2);
    for (let i = 0; i < 120; i++) stepWalk(b, 16, SPEED);
    expect(b.spd).toBeCloseTo(SPEED, 5);
  });

  it('위아래로 걸을 때는 좌우로 뒤집히지 않는다 · 옆으로 갈 때만 바뀐다', () => {
    const up: WalkBody = { x: 0, y: 0, tx: 3, ty: -300, head: -Math.PI / 2 + 0.2, spd: SPEED };
    expect(faceLeft(up, true)).toBe(true);
    expect(faceLeft(up, false)).toBe(false);
    expect(faceLeft({ ...up, head: Math.PI }, false)).toBe(true);
    expect(faceLeft({ ...up, head: 0 }, true)).toBe(false);
    // 거의 멈춰 있으면 그대로
    expect(faceLeft({ ...up, head: Math.PI, spd: 2 }, false)).toBe(false);
  });
});
