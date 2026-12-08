import { describe, expect, it } from 'vitest';
import { faceLeft, gridRoute, stepWalk, type WalkBody } from '../src/scenes/walk';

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

describe('건물 칸 돌아가기 (gridRoute)', () => {
  const CELL = 96;
  const bounds = { x0: 0, y0: 0, x1: 10, y1: 10 };
  it('막힌 칸을 지나가지 않고 목적지에 닿는다 (걸어 보아도)', () => {
    const r = rng(11);
    for (let t = 0; t < 200; t++) {
      // 칸의 25% 를 건물로
      const wall = new Set<number>();
      for (let i = 0; i < 25; i++) wall.add(Math.floor(r() * 100));
      const blocked = (cx: number, cy: number) => wall.has(cy * 10 + cx);
      const spot = () => {
        for (;;) {
          const p = { x: 30 + r() * 900, y: 30 + r() * 900 };
          if (!blocked(Math.floor(p.x / CELL), Math.floor(p.y / CELL))) return p;
        }
      };
      const from = spot();
      const to = spot();
      const route = gridRoute(from, to, CELL, blocked, bounds);
      if (!route) continue;
      expect(route[route.length - 1]).toEqual(to);
      // walk.ts 로 실제로 걸어 본다 (VillageScene.moveWalkers 와 같이 18 안쪽이면 다음 점)
      const b: WalkBody = { x: from.x, y: from.y, tx: route[0].x, ty: route[0].y, head: r() * Math.PI * 2, spd: 0 };
      const via = route.slice(1);
      let steps = 0;
      for (;;) {
        if (via.length && Math.hypot(b.tx - b.x, b.ty - b.y) < 18) Object.assign(b, { tx: via[0].x, ty: via[0].y }), via.shift();
        const done = stepWalk(b, 16, SPEED);
        // 건물 칸 안으로는 많아야 몸 반 너비(16)까지 — 막 출발할 때 둥글게 도는 만큼만 (곧게 가로지르지 않는다)
        const cx = Math.floor(b.x / CELL);
        const cy = Math.floor(b.y / CELL);
        if (blocked(cx, cy)) expect(Math.min(b.x - cx * CELL, (cx + 1) * CELL - b.x, b.y - cy * CELL, (cy + 1) * CELL - b.y)).toBeLessThan(16);
        if (done && !via.length) break;
        if (done) Object.assign(b, { tx: via[0].x, ty: via[0].y }), via.shift();
        expect(++steps).toBeLessThan(20000);
      }
    }
  });
  it('갈 수 없으면 null, 곧게 갈 수 있으면 목적지 하나', () => {
    const boxed = (cx: number, cy: number) => (cx === 5 && cy !== 5) || (cy === 5 && cx !== 5) || (cx === 5 && cy === 5);
    expect(gridRoute({ x: 100, y: 100 }, { x: 800, y: 800 }, CELL, boxed, bounds)).toBeNull();
    expect(gridRoute({ x: 100, y: 100 }, { x: 300, y: 120 }, CELL, () => false, bounds)).toEqual([{ x: 300, y: 120 }]);
  });
});
