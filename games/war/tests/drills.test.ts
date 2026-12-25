import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { actionLimit, createAction, createBattle } from '../src/rules.ts';
import { DRILLS, DRILL_LABEL, drillOf, drillScene, drillSeed } from '../src/ui/drills.ts';

describe('연습 목록 (처음 화면 [🥋 연습])', () => {
  it('전투와 액션 네 가지만 있다 — 지도 판(Solo, 저장 · 끝 기록으로 이어지는 판)은 없다', () => {
    expect(DRILLS.map(d => d.id)).toEqual(['battle', 'fort', 'train', 'fortdef', 'traindef']);
    expect(drillOf('map')).toBeNull();
    expect(drillOf('')).toBeNull();
    expect(drillOf('fort')?.name).toBe('요새 공격');
  });
  it('모두 이름과 무엇을 익히는지 한 줄이 있고, 표시는 기록되지 않는다고 말한다', () => {
    for (const d of DRILLS) {
      expect(d.name.length).toBeGreaterThan(0);
      expect(d.teach.length).toBeGreaterThan(8);
      expect(d.teach).not.toContain('\n');
    }
    expect(DRILL_LABEL).toBe('연습 — 기록되지 않아요');
  });
  it('장면 설정이 규칙에 그대로 들어간다 (전투 = 들판 같은 병력, 액션 = 보통 · 수도 아님)', () => {
    for (const d of DRILLS) {
      const sc = drillScene(d.id, 1234);
      if (sc.k === 'battle') {
        expect(d.id).toBe('battle');
        expect(sc.cfg.forces[0]).toEqual(sc.cfg.forces[1]);
        expect(sc.cfg.forces[0]).not.toBe(sc.cfg.forces[1]);
        expect(sc.cfg.terrain).toBe('field');
        expect(sc.cfg.fort).toBeUndefined();
        expect(createBattle(sc.cfg).result).toBeFalsy();
      } else {
        expect(sc.cfg).toEqual({ kind: d.id, seed: 1234, difficulty: 'normal' });
        expect(createAction(sc.cfg).result).toBeFalsy();
        expect(actionLimit(sc.cfg)).toBeGreaterThan(0);
      }
    }
  });
  it('씨앗은 할 때마다 다르고 규칙이 받는 범위 안이다', () => {
    const seen = new Set<number>();
    for (let n = 0; n < 50; n++) {
      const s = drillSeed(1798150000000, n);
      expect(Number.isInteger(s)).toBe(true);
      expect(s).toBeGreaterThanOrEqual(0);
      expect(s).toBeLessThan(2147483647);
      seen.add(s);
    }
    expect(seen.size).toBe(50);
    expect(drillSeed(-5.5, 0)).toBeGreaterThanOrEqual(0);
  });
});

describe('연습은 기록 · 보상 길에 닿지 않는다 (app.ts 연습 구역)', () => {
  const src = readFileSync(new URL('../src/ui/app.ts', import.meta.url), 'utf8');
  const from = src.indexOf('// ---------- 연습 (처음 화면');
  const to = src.indexOf('// ----------', from + 10);
  const part = src.slice(from, to);
  it('구역이 있고, 서버 통신 · 판 진행 · 끝 기록 · 저장 · 미션을 하나도 쓰지 않는다', () => {
    expect(from).toBeGreaterThan(0);
    expect(to).toBeGreaterThan(from);
    expect(part).toContain('function startDrill');
    expect(part).toContain('function endDrill');
    for (const bad of ['api.', 'doAct(', 'finishGame(', 'saveAndExit(', 'newGame(', 'resume(', 'watch', 'mis.', 'missionCard', 'info.', 'game =']) {
      expect(part.includes(bad), bad).toBe(false);
    }
  });
  it('판 진행 · 끝 기록은 연습 중이면 첫 줄에서 돌아간다', () => {
    expect(/function doAct\(a: SoloAct\): boolean \{\r?\n\s+if \(!game \|\| drill\) return false;/.test(src)).toBe(true);
    expect(/async function finishGame\(\) \{\r?\n\s+if \(!game \|\| drill\) return;/.test(src)).toBe(true);
  });
});
