import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { BOSSES, MAPS, SUB, buildWorld, createRun } from '../src/rules.ts';
import { mapOpen } from '../src/net/api.ts';
import { DRILL_LABEL, canDrill, drillMaps, drillSpots } from '../src/ui/drill.ts';

describe('연습할 수 있는 맵 (서버가 깼다고 알려 준 맵뿐)', () => {
  it('깬 맵만, 번호 순서로, 겹치거나 없는 번호는 빼고', () => {
    expect(drillMaps({ cleared: [] })).toEqual([]);
    expect(drillMaps({ cleared: [3, 1, 2, 2] })).toEqual([1, 2, 3]);
    expect(drillMaps({ cleared: [0, 13, -1, 1.5, 12, Number.NaN] })).toEqual([12]);
  });
  it('열려 있기만 한 맵은 연습할 수 없다 — 다음 맵도, 관리자에게 열린 맵도', () => {
    const me = { cleared: [1, 2], isAdmin: false };
    expect(mapOpen(me, 3)).toBe(true);
    expect(canDrill(me, 3)).toBe(false);
    expect(canDrill(me, 2)).toBe(true);
    const admin = { cleared: [1], isAdmin: true };
    for (const m of MAPS) {
      expect(mapOpen(admin, m.id)).toBe(true);
      expect(canDrill(admin, m.id)).toBe(m.id === 1);
    }
    expect(canDrill({ cleared: [] }, 1)).toBe(false);
  });
});

describe('연습 시작 자리 (중간 지점 · 보스 방 앞)', () => {
  it('맵마다 가운데 중간 지점과 보스 방 앞, 그 자리에서 판이 시작된다', () => {
    for (const m of MAPS) {
      const w = buildWorld(m);
      const spots = drillSpots(m.id);
      expect(spots.map(s => s.cp)).toEqual([1, 2]);
      expect(spots.map(s => s.boss)).toEqual([false, true]);
      for (const s of spots) {
        expect(s.name.length).toBeGreaterThan(0);
        expect(s.note.length).toBeGreaterThan(0);
        const run = createRun(m.id, 'rat', 1, { cp: s.cp });
        expect(run.s.cpi).toBe(s.cp - 1);
        expect(run.s.x).toBe(w.cps[s.cp - 1].x * SUB);
        expect(run.s.y).toBe(w.cps[s.cp - 1].y * SUB);
        expect(run.s.result).toBeNull();
      }
      // 마지막 자리는 보스 방 바로 앞 (한 화면 안쪽), 설명은 그 맵 보스 이름
      const last = w.cps[spots[1].cp - 1];
      expect(w.room).not.toBeNull();
      expect(last.x).toBeLessThan(w.room!.x0);
      expect(w.room!.x0 - last.x).toBeLessThanOrEqual(320);
      for (const b of m.bosses) expect(spots[1].note).toContain(BOSSES[b].name);
    }
  });
  it('없는 맵 번호는 고를 자리가 없다', () => {
    expect(drillSpots(0)).toEqual([]);
    expect(drillSpots(13)).toEqual([]);
    expect(drillSpots(1.5)).toEqual([]);
  });
  it('표시 문구', () => {
    expect(DRILL_LABEL).toBe('연습 — 기록되지 않아요');
  });
});

describe('연습 판은 기록 · 보상 길에 닿지 않는다 (app.ts 연습 구역)', () => {
  const src = readFileSync(new URL('../src/ui/app.ts', import.meta.url), 'utf8');
  const from = src.indexOf('// ---------- 연습');
  const to = src.indexOf('// ----------', from + 10);
  const part = src.slice(from, to);
  it('구역이 있고, 서버 통신 · 끝 보고 · 미션 · 진행 반영을 하나도 쓰지 않는다', () => {
    expect(from).toBeGreaterThan(0);
    expect(to).toBeGreaterThan(from);
    expect(part).toContain('function beginDrill');
    expect(part).toContain('function endDrill');
    for (const bad of ['api.', 'makeReport', 'reportOf', 'applyResult', 'refresh(', 'mis.', 'watch', 'ended(', 'giveUp(', 'begin(', 'info.cleared =', 'info.codex', 'info.best', 'info.siaCoins']) {
      expect(part.includes(bad), bad).toBe(false);
    }
  });
  it('연습 판은 playing(끝 보고를 보내는 판)에 들어가지 않는다', () => {
    expect(part.includes('playing =')).toBe(false);
  });
});
