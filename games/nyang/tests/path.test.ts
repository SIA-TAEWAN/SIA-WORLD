import { describe, expect, it } from 'vitest';
import { FloorGrid, findPath, pathLength, type Rect } from '../src/ui/path';
import type { Spot2 } from '../src/ui/cat';

/** 경유점을 따라 걸으며 막힌 칸을 밟는지 (from 이 가구 안이면 처음 가구 밖으로 나가는 부분, enter 면 마지막 들어가는 부분은 빼고) */
function crosses(g: FloorGrid, from: Spot2, pts: Spot2[], o: { leave?: boolean; enter?: boolean } = {}) {
  const all = [from, ...pts];
  const hits: Spot2[] = [];
  for (let k = 1; k < all.length; k++) {
    if (o.leave && k === 1) continue;
    if (o.enter && k === all.length - 1) continue;
    const a = all[k - 1];
    const b = all[k];
    for (let t = 0; t <= 1; t += 0.01) {
      const p = { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
      if (g.isBlocked(p)) hits.push(p);
    }
  }
  return hits;
}

const sofa: Rect = { x0: 0.3, x1: 0.7, y0: 0.35, y1: 0.6 };

describe('바닥 길 찾기', () => {
  it('막힌 것이 없으면 곧장 간다', () => {
    const g = new FloorGrid([]);
    expect(findPath(g, { x: 0.1, y: 0.2 }, { x: 0.9, y: 0.9 })).toEqual([{ x: 0.9, y: 0.9 }]);
  });
  it('가구를 뚫지 않고 돌아간다 · 돌아가는 길은 곧장보다 길다', () => {
    const g = new FloorGrid([sofa]);
    const from = { x: 0.5, y: 0.9 };
    const to = { x: 0.5, y: 0.1 };
    const p = findPath(g, from, to);
    expect(p.length).toBeGreaterThan(1);
    expect(p[p.length - 1]).toEqual(to);
    expect(crosses(g, from, p)).toEqual([]);
    expect(pathLength(from, p)).toBeGreaterThan(pathLength(from, [to]));
  });
  it('가구 여러 개 사이로 · 모서리를 깎지 않는다', () => {
    const g = new FloorGrid([sofa, { x0: 0.0, x1: 0.32, y0: 0.55, y1: 0.7 }, { x0: 0.78, x1: 1, y0: 0.2, y1: 0.3 }]);
    const from = { x: 0.1, y: 0.95 };
    const to = { x: 0.9, y: 0.1 };
    const p = findPath(g, from, to);
    expect(crosses(g, from, p)).toEqual([]);
    expect(p[p.length - 1]).toEqual(to);
  });
  it('가구를 쓰러 갈 때는 그 가구 앞 칸까지 돌아가서 마지막에 들어간다', () => {
    const g = new FloorGrid([sofa]);
    const from = { x: 0.5, y: 0.1 };
    const bed = { x: 0.5, y: 0.55 };
    const p = findPath(g, from, bed);
    expect(p[p.length - 1]).toEqual(bed);
    expect(crosses(g, from, p, { enter: true })).toEqual([]);
    // 들어가기 직전 점은 가구 밖 · 가구 가까이
    const before = p[p.length - 2];
    expect(g.isBlocked(before)).toBe(false);
  });
  it('enter 가 아니면 가구 앞에서 멈춘다 (가장 가까운 닿는 칸, 같으면 앞쪽)', () => {
    const g = new FloorGrid([sofa]);
    const p = findPath(g, { x: 0.5, y: 0.9 }, { x: 0.5, y: 0.5 }, false);
    const end = p[p.length - 1];
    expect(g.isBlocked(end)).toBe(false);
    expect(end.y).toBeGreaterThan(0.6);
    expect(Math.abs(end.x - 0.5)).toBeLessThan(0.05);
  });
  it('가구 바로 앞에서 들어가면 곧장', () => {
    const g = new FloorGrid([sofa]);
    const to = { x: 0.5, y: 0.55 };
    expect(findPath(g, { x: 0.5, y: 0.7 }, to)).toEqual([to]);
  });
  it('가구 안에서 출발하면 밖으로 나와서 간다 (나온 뒤에는 뚫지 않는다)', () => {
    const g = new FloorGrid([sofa]);
    const from = { x: 0.5, y: 0.5 };
    const to = { x: 0.5, y: 0.1 };
    const p = findPath(g, from, to);
    expect(p[p.length - 1]).toEqual(to);
    expect(crosses(g, from, p, { leave: true })).toEqual([]);
  });
  it('갇힌 곳이면 가장 가까운 닿는 칸에서 멈춘다', () => {
    // 가운데 빈 곳을 가구가 둘러쌌다
    const ring: Rect[] = [
      { x0: 0.3, x1: 0.7, y0: 0.3, y1: 0.38 }, { x0: 0.3, x1: 0.7, y0: 0.62, y1: 0.7 },
      { x0: 0.3, x1: 0.38, y0: 0.3, y1: 0.7 }, { x0: 0.62, x1: 0.7, y0: 0.3, y1: 0.7 },
    ];
    const g = new FloorGrid(ring);
    const from = { x: 0.1, y: 0.9 };
    const p = findPath(g, from, { x: 0.5, y: 0.5 }, false);
    const end = p[p.length - 1];
    expect(g.isBlocked(end)).toBe(false);
    expect(Math.hypot(end.x - 0.5, end.y - 0.5)).toBeGreaterThan(0.1);
    expect(crosses(g, from, p)).toEqual([]);
  });
  it('이미 거기 있으면 그 점 하나', () => {
    const g = new FloorGrid([sofa]);
    const at = { x: 0.1, y: 0.1 };
    expect(findPath(g, at, at)).toEqual([at]);
  });
  it('피하는 칸(밥 자리 앞)은 돌아갈 수 있으면 돌아간다 · 그 안이 목적지면 들어간다', () => {
    const zone = { x0: 0, x1: 0.5, y0: 0.4, y1: 0.8 };
    const g = new FloorGrid([], { soft: [{ rect: zone, cost: 4 }] });
    const from = { x: 0.1, y: 0.95 };
    const to = { x: 0.1, y: 0.2 };
    const p = findPath(g, from, to);
    const inZone = (q: Spot2) => q.x >= zone.x0 && q.x <= zone.x1 && q.y >= zone.y0 && q.y <= zone.y1;
    // 지나는 점 대부분이 피하는 칸 밖 (오른쪽으로 돌아간다)
    expect(p.some((q) => q.x > 0.5)).toBe(true);
    expect(p.filter(inZone)).toEqual([]);
    expect(findPath(g, from, { x: 0.2, y: 0.6 }).at(-1)).toEqual({ x: 0.2, y: 0.6 });
  });
  it('가구가 많은 방에서도 빠르다 (놀이에서 목적지가 바뀔 때마다 부른다)', () => {
    const rects: Rect[] = [];
    for (let i = 0; i < 12; i++) rects.push({ x0: (i % 4) * 0.25 + 0.03, x1: (i % 4) * 0.25 + 0.17, y0: Math.floor(i / 4) * 0.33 + 0.1, y1: Math.floor(i / 4) * 0.33 + 0.22 });
    const g = new FloorGrid(rects);
    let seed = 7;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    const t0 = performance.now();
    for (let i = 0; i < 300; i++) {
      const from = { x: rnd(), y: rnd() };
      const p = findPath(g, from, { x: rnd(), y: rnd() });
      expect(crosses(g, from, p, { leave: true, enter: true })).toEqual([]);
    }
    expect(performance.now() - t0).toBeLessThan(1500);
  });
});

describe('좌표가 수가 아닐 때', () => {
  it('출발이 NaN 이면 멈추지 않고 곧장 목적지 (예전엔 되짚기가 끝나지 않았다)', () => {
    const g = new FloorGrid([{ x0: 0.4, x1: 0.6, y0: 0.4, y1: 0.6 }]);
    expect(findPath(g, { x: NaN, y: NaN }, { x: 0.5, y: 0.5 })).toEqual([{ x: 0.5, y: 0.5 }]);
    expect(findPath(g, { x: 0.1, y: 0.1 }, { x: NaN, y: 0.5 })).toEqual([]);
  });
});
