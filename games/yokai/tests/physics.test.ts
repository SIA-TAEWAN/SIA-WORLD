import { describe, expect, it } from 'vitest';
import { MODE, PHYS, SUB, TILE } from '../src/rules.ts';
import { A, D, J, L, R, U, hold, px, run, testMap } from './helpers.ts';

const flat = testMap();

/** 점프 버튼을 n 틱 누르고 뗀 뒤 착지까지: 가장 높이 오른 px · 공중 틱 */
function jump(n: number, dir = 0) {
  const r = run(flat);
  hold(r, 0, 2);
  const y0 = r.s.y;
  let top = y0;
  let t = 0;
  for (let i = 0; i < 200; i++) {
    hold(r, (i < n ? J : 0) | dir, 1);
    top = Math.min(top, r.s.y);
    t++;
    if (i > 0 && r.s.mode === MODE.ground) break;
  }
  return { h: px(y0 - top), t, x: px(r.s.x) };
}

describe('움직임', () => {
  it('달리기 = 2.5 px/틱, 가속 없음', () => {
    const r = run(flat);
    const x0 = r.s.x;
    hold(r, R, 1);
    expect(r.s.x - x0).toBe(PHYS.run);
    hold(r, R, 59);
    expect(px(r.s.x - x0)).toBe(150);
    hold(r, 0, 1);
    expect(r.s.vx).toBe(0);
  });

  it('점프 높이 2단계: 짧게 누르면 ≈ 43 px, 길게 누르면 ≈ 103 px (중간 길이도 둘 중 하나)', () => {
    const low = jump(1);
    const high = jump(30);
    expect(low.h).toBeGreaterThanOrEqual(40);
    expect(low.h).toBeLessThanOrEqual(46);
    expect(high.h).toBeGreaterThanOrEqual(100);
    expect(high.h).toBeLessThanOrEqual(106);
    expect(jump(3).h).toBe(low.h);
    expect(jump(4).h).toBe(high.h);
    expect(jump(12).h).toBe(high.h);
    // 2칸(64 px) 계단은 높은 점프로만, 1칸은 낮은 점프로도
    expect(high.h).toBeGreaterThan(3 * TILE - 0);
    expect(low.h).toBeGreaterThan(TILE);
  });

  it('공중 방향 조절은 땅 속도의 30% 까지', () => {
    const r = run(flat);
    hold(r, J, 1);
    hold(r, J | R, 1);
    expect(r.s.vx).toBe(Math.floor((PHYS.run * PHYS.airPct) / 100));
    const r2 = run(flat);
    hold(r2, R, 3);
    hold(r2, R | J, 1);
    hold(r2, L | J, 2);
    expect(r2.s.vx).toBe(PHYS.run - Math.floor((PHYS.run * PHYS.airPct) / 100));
    hold(r2, J, 2);
    expect(r2.s.vx).toBe(PHYS.run);
  });

  it('달리며 높은 점프 ≈ 118 px 거리, 3칸 구덩이를 건넌다', () => {
    const j = jump(30, R);
    expect(j.x - 2 * 32 - 16).toBeGreaterThanOrEqual(110);
    const pit = testMap(g => { for (let r = 18; r < 22; r++) for (let c = 8; c < 11; c++) g[r][c] = '.'; });
    const r = run(pit);
    while (px(r.s.x) < 8 * 32 - 8) hold(r, R, 1);
    hold(r, R | J, 20);
    hold(r, R, 40);
    expect(r.s.deaths).toBe(0);
    expect(px(r.s.x)).toBeGreaterThan(11 * 32);
  });

  it('사다리: ↑ 로 올라 꼭대기에 선다, ↓ 로 내려온다, 사다리에서는 공격 불가', () => {
    const def = testMap(g => {
      for (let c = 0; c < 30; c++) g[10][c] = '#';
      for (let r = 10; r <= 17; r++) g[r][4] = 'H';
    });
    const r = run(def);
    hold(r, R, Math.round((4 * 32 + 16 - (2 * 32 + 16)) / 2.5));
    hold(r, U, 1);
    expect(r.s.mode).toBe(MODE.ladder);
    expect(px(r.s.x)).toBe(4 * 32 + 16);
    const ev = hold(r, U | A, 10);
    expect(ev.some(e => e.type === 'attack')).toBe(false);
    hold(r, U, 120);
    expect(r.s.mode).toBe(MODE.ground);
    expect(r.s.y).toBe(10 * 32 * SUB);
    hold(r, R, 10);
    expect(r.s.y).toBe(10 * 32 * SUB);
    hold(r, L, 10);
    hold(r, D, 130);
    expect(r.s.y).toBe(18 * 32 * SUB);
    expect(r.s.mode).toBe(MODE.ground);
  });

  it('얇은 발판: 아래에서 뛰어 통과해 올라서고, ↓+점프로 내려간다', () => {
    const def = testMap(g => { for (let c = 4; c < 12; c++) g[16][c] = '='; });
    const r = run(def);
    hold(r, R, 20);
    hold(r, J | R, 30);
    hold(r, 0, 30);
    expect(r.s.y).toBe(16 * 32 * SUB);
    const ev = hold(r, D | J, 1);
    expect(ev.some(e => e.type === 'drop')).toBe(true);
    hold(r, 0, 40);
    expect(r.s.y).toBe(18 * 32 * SUB);
  });

  it('발판 끝에서 조금 늦게 눌러도 점프 (coyote), 착지 직전에 누른 점프도 기억', () => {
    const def = testMap(g => { for (let r = 18; r < 22; r++) for (let c = 6; c < 9; c++) g[r][c] = '.'; });
    const r = run(def);
    while (r.s.mode === MODE.ground) hold(r, R, 1);
    hold(r, R, 2);
    const ev = hold(r, R | J, 1);
    expect(ev.some(e => e.type === 'jump')).toBe(true);
    const r2 = run(flat);
    hold(r2, J, 30);
    hold(r2, 0, 1);
    while (r2.s.vy < 0 || r2.s.mode !== MODE.air) hold(r2, 0, 1);
    while (r2.s.y < 18 * 32 * SUB - 3 * 7 * SUB && r2.s.mode === MODE.air) hold(r2, 0, 1);
    const ev2: string[] = [];
    for (let i = 0; i < 10; i++) ev2.push(...hold(r2, i === 0 ? J : J, 1).map(e => e.type));
    expect(ev2.filter(t => t === 'jump').length).toBe(1);
  });

  it('얼음 위에서는 미끄러진다', () => {
    const def = testMap(g => { for (let c = 0; c < 30; c++) g[18][c] = 'I'; });
    const r = run(def);
    hold(r, R, 10);
    expect(r.s.vx).toBeLessThan(PHYS.run);
    hold(r, R, 60);
    expect(r.s.vx).toBe(PHYS.run);
    hold(r, 0, 5);
    expect(r.s.vx).toBeGreaterThan(0);
  });

  it('무너지는 바닥: 밟으면 흔들리다 꺼진다', () => {
    const def = testMap(g => { for (let c = 6; c < 9; c++) { g[18][c] = '%'; for (let r = 19; r < 22; r++) g[r][c] = '.'; } });
    const r = run(def);
    const ev = hold(r, R, Math.round((7 * 32 + 16 - 80) / 2.5));
    expect(r.s.mode).toBe(MODE.ground);
    ev.push(...hold(r, 0, 60));
    expect(ev.some(e => e.type === 'crumble')).toBe(true);
    expect(r.s.mode).not.toBe(MODE.ground);
  });
});
