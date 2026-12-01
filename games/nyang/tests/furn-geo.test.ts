import { describe, expect, it } from 'vitest';
import { FURNITURE_OF } from '../src/data/balance';
import { ART_TOL, artClashes, artSpan, cellAt, checkReach, footRect, mirrorDx, mirrorFrac, sideOf, type PlacedLike } from '../src/ui/furn-geo';
import type { Rect } from '../src/ui/path';
import { furnShape, furnWidth } from '../src/ui/deco';

/** 실제 가구 그림 모양 (deco.ts · attic.ts 의 너비 + 그림 윤곽 furn-profile.gen.ts) */
const fOf = (id: string) => FURNITURE_OF[id];
const wOf = furnWidth;
const clash = (items: PlacedLike[]) => artClashes(items, fOf, furnShape);

describe('가구 그림 겹침 (꾸미기)', () => {
  it('그림 범위: 칸 가운데 기준 · 앞줄일수록 넓다', () => {
    const f = fOf('desk');
    const [a0, a1] = artSpan(f, 0, 0, 0.22);
    const [b0, b1] = artSpan(f, 0, 4, 0.22);
    expect((a0 + a1) / 2).toBeCloseTo(0.06 + 0.88 * (1 / 8), 6);
    expect(b1 - b0).toBeGreaterThan(a1 - a0);
  });
  it('흔들의자(1칸, 그림 0.36)는 바로 옆 가구와는 겹치고, 한 칸 띄우면 괜찮다 (살짝 겹침은 ART_TOL 까지 봐준다)', () => {
    expect(clash([{ id: 'rocking_chair', x: 3, y: 2 }, { id: 'scratcher', x: 4, y: 2 }]).get('rocking_chair')).toEqual(['scratcher']);
    expect(clash([{ id: 'rocking_chair', x: 3, y: 2 }, { id: 'scratcher', x: 5, y: 2 }]).size).toBe(0);
  });
  it('해먹 · 소파처럼 큰 2칸 가구도 같은 줄 옆 가구와 겹치면 둘 다 표시', () => {
    const m = clash([{ id: 'sofa', x: 2, y: 3 }, { id: 'hammock', x: 4, y: 3 }]);
    expect([...m.keys()].sort()).toEqual(['hammock', 'sofa']);
  });
  it('다른 줄(앞뒤)은 원근으로 가리는 것이라 보지 않는다 · 러그는 겹쳐도 된다', () => {
    expect(clash([{ id: 'rocking_chair', x: 3, y: 2 }, { id: 'scratcher', x: 4, y: 3 }]).size).toBe(0);
    expect(clash([{ id: 'knit_rug', x: 3, y: 2 }, { id: 'rocking_chair', x: 5, y: 2 }]).size).toBe(0);
  });
  it('기본 배치(책상 · 방석 · 상자) · 칸에 맞는 가구 나란히는 괜찮다 (윤곽 겹침 ART_TOL 까지 봐준다)', () => {
    expect(clash([{ id: 'desk', x: 0, y: 0 }, { id: 'cushion', x: 3, y: 4 }, { id: 'box', x: 6, y: 3 }]).size).toBe(0);
    expect(clash([{ id: 'desk', x: 0, y: 1 }, { id: 'box', x: 2, y: 1 }]).size).toBe(0);
    expect(clash([{ id: 'vase', x: 0, y: 1 }, { id: 'scratcher', x: 1, y: 1 }]).size).toBe(0);
    // 책상 바로 옆 방석은 살짝 겹치지만 봐준다 (12-01: 0.02 는 너무 빡빡해서 0.06)
    expect(clash([{ id: 'desk', x: 0, y: 1 }, { id: 'cushion', x: 2, y: 1 }]).size).toBe(0);
    // 크게 겹치면 막는다
    expect(clash([{ id: 'hammock', x: 0, y: 3 }, { id: 'cushion', x: 2, y: 3 }]).size).toBe(2);
    expect(ART_TOL).toBeGreaterThan(0.05);
    expect(ART_TOL).toBeLessThan(0.1);
  });
  it('벽 가구는 칸 너비 안에 그려져 나란히 걸어도 겹치지 않는다 · 바닥과 벽은 따로', () => {
    expect(clash([{ id: 'star_lights', x: 0, y: 0 }, { id: 'cat_steps', x: 2, y: 0 }]).size).toBe(0);
    expect(clash([{ id: 'star_lights', x: 0, y: 0 }, { id: 'sofa', x: 0, y: 0 }]).size).toBe(0);
  });
  it('뒤집으면 윤곽도 거울로 — 좌우를 통째로 뒤집은 배치는 겹침 결과가 같다', () => {
    const cols = 8;
    const mirror = (i: PlacedLike) => ({ ...i, x: cols - i.x - fOf(i.id).w, flip: !i.flip });
    const cases: PlacedLike[][] = [
      [{ id: 'cat_tower', x: 0, y: 2 }, { id: 'cat_wheel', x: 2, y: 2 }],
      [{ id: 'rocking_chair', x: 0, y: 2 }, { id: 'box', x: 1, y: 2 }],
      [{ id: 'rocking_chair', x: 0, y: 2 }, { id: 'box', x: 2, y: 2 }],
      [{ id: 'sofa', x: 1, y: 3 }, { id: 'hammock', x: 4, y: 3 }],
    ];
    for (const c of cases) expect([...clash(c.map(mirror)).keys()].sort()).toEqual([...clash(c).keys()].sort());
  });
});

describe('좌우 뒤집기 (고양이 자리)', () => {
  it('그림 속 가로 자리 · 옆으로 비킨 거리를 거울로', () => {
    expect(mirrorFrac(false, 0.41)).toBe(0.41);
    expect(mirrorFrac(true, 0.41)).toBeCloseTo(0.59, 9);
    expect(mirrorFrac(true, 0.5)).toBe(0.5);
    expect(mirrorDx(undefined, -0.02)).toBe(-0.02);
    expect(mirrorDx(true, -0.02)).toBe(0.02);
  });
  it('옆에 서는 쪽: 뒤집으면 반대쪽, 그쪽이 방 끝이면 다시 반대쪽', () => {
    // 1 = 가구 왼쪽에 서서 오른쪽을 본다
    expect(sideOf(0.5, 0.08, 1, false)).toBe(1);
    expect(sideOf(0.5, 0.08, 1, true)).toBe(-1);
    // 왼쪽 끝 가구: 왼쪽에 설 자리가 없으면 오른쪽
    expect(sideOf(0.0625, 0.08, 1, false)).toBe(-1);
    // 오른쪽 끝 가구를 뒤집으면 오른쪽에 설 자리가 없어 왼쪽
    expect(sideOf(0.9375, 0.12, 1, true)).toBe(1);
  });
});

describe('고양이 닿기 검사', () => {
  const foot = (id: string, x: number, y: number) => footRect(fOf(id), cellAt(fOf(id), x, y), wOf(id))!;
  const items = (list: [string, number, number][]) => list.map(([id, x, y]) => ({ id, foot: foot(id, x, y) }));
  const care = { bowls: [{ x0: 0.02, x1: 0.35, y0: 0.52, y1: 0.59 }, { x0: 0.02, x1: 0.35, y0: 0.73, y1: 0.8 }] as Rect[], litter: { x0: 0.54, x1: 0.71, y0: 0.05, y1: 0.18 } as Rect };

  it('가구가 몇 개뿐이면 모두 닿는다', () => {
    const f = items([['desk', 0, 0], ['cushion', 3, 4], ['box', 6, 3]]);
    const r = checkReach({ blocked: f.map((e) => e.foot), furn: f, care, anchors: [{ x: 0.86, y: 0.06 }] });
    expect(r).toMatchObject({ bowls: false, litter: false, anchor: false, furn: [], pockets: [] });
  });
  it('가구 줄이 방을 가로막으면 뒤쪽 화장실 · 문 · 뒤 가구에 못 간다 (화장실은 저장을 막는 쪽)', () => {
    // 3줄(앞에서 둘째 줄)을 벽에서 벽까지 막는다
    const wall: Rect = { x0: -0.1, x1: 1.1, y0: 0.6, y1: 0.66 };
    const f = items([['desk', 6, 0]]);
    const r = checkReach({ blocked: [wall, ...f.map((e) => e.foot)], furn: f, care: { ...care, bowls: [{ x0: 0.02, x1: 0.35, y0: 0.8, y1: 0.88 }] }, anchors: [{ x: 0.86, y: 0.06 }] });
    expect(r.litter).toBe(true);
    expect(r.anchor).toBe(true);
    expect(r.furn).toEqual(['desk']);
    expect(r.pockets.length).toBe(1);
  });
  it('밥 자리가 가구에 둘러싸이면 bowls', () => {
    const box: Rect[] = [
      { x0: 0, x1: 0.45, y0: 0.4, y1: 0.48 },
      { x0: 0.38, x1: 0.45, y0: 0.4, y1: 1.1 },
      { x0: 0, x1: 0.45, y0: 0.9, y1: 1.1 },
    ];
    const r = checkReach({ blocked: box, furn: [], care: { ...care, bowls: [{ x0: 0.05, x1: 0.3, y0: 0.6, y1: 0.66 }] } });
    // 밥 자리 둘레 묶음(갇힌 작은 곳)이 '다니는 바닥' 이 되어 화장실 · 넓은 바닥이 따로 떨어진다
    expect(r.litter).toBe(true);
    expect(r.pockets.length).toBeGreaterThan(0);
    const all = checkReach({ blocked: [{ x0: -1, x1: 2, y0: -1, y1: 2 }], furn: [], care });
    expect(all.bowls).toBe(true);
  });
  it('작은 틈(MIN_POCKET 칸 미만)은 못 가는 곳으로 세지 않는다 · 다락방(밥 자리 없음)은 가장 넓은 바닥 기준', () => {
    // 가운데 한 칸만 빈 작은 구멍
    const ring: Rect[] = [
      { x0: 0.4, x1: 0.6, y0: 0.4, y1: 0.43 },
      { x0: 0.4, x1: 0.6, y0: 0.5, y1: 0.53 },
      { x0: 0.4, x1: 0.44, y0: 0.4, y1: 0.53 },
      { x0: 0.56, x1: 0.6, y0: 0.4, y1: 0.53 },
    ];
    const r = checkReach({ blocked: ring, furn: [], anchors: [{ x: 0.5, y: 0.86 }] });
    expect(r.pockets).toEqual([]);
    expect(r.anchor).toBe(false);
  });
});
