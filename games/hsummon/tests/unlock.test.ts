import { describe, expect, it } from 'vitest';
import { K } from '../../../supabase/functions/_shared/hsummon/data.ts';
import { newState } from '../../../supabase/functions/_shared/hsummon/rules.ts';
import { FEAT, OPEN_AT, autoOpen, featOpen, newFeats, newlyOpen, speedOpen, toolOpen, type Feat } from '../src/unlock';
import { arOpen } from '../../../supabase/functions/_shared/hsummon/arena.ts';
import { dgOpen, gearOpen, hardRegionOpen, hellRegionOpen, lvCost, towerOpen } from '../../../supabase/functions/_shared/hsummon/rules.ts';
import { GROW_UNTIL, canLevel, growNudge } from '../src/grow';

const T0 = Date.UTC(2026, 11, 24, 3, 0, 0);
/** 보통 난이도를 1-n 까지 깬 계정 */
const cleared = (n: number) => { const s = newState(T0); for (let i = 0; i < n; i++) s.stars[i] = 1; return s; };

describe('배속 · 자동이 열리는 때 (src/unlock.ts)', () => {
  it('새 계정은 둘 다 잠겨 있다', () => {
    const s = newState(T0);
    expect(speedOpen(s)).toBe(false);
    expect(autoOpen(s)).toBe(false);
  });
  it('그 스테이지를 깨야 열린다 (바로 앞까지 깬 것으로는 안 된다)', () => {
    expect(speedOpen(cleared(OPEN_AT.speed - 1))).toBe(false);
    expect(speedOpen(cleared(OPEN_AT.speed))).toBe(true);
    expect(autoOpen(cleared(OPEN_AT.auto - 1))).toBe(false);
    expect(autoOpen(cleared(OPEN_AT.auto))).toBe(true);
  });
  it('별 1개로 깨도 열리고, 한 번 열리면 뒤로도 열려 있다', () => {
    const s = cleared(40);
    expect(toolOpen(s, 'speed')).toBe(true);
    expect(toolOpen(s, 'auto')).toBe(true);
  });
  it('배속이 먼저, 자동이 나중. 둘 다 던전이 열리기(1-10) 전에 열린다', () => {
    expect(OPEN_AT.speed).toBeLessThan(OPEN_AT.auto);
    expect(OPEN_AT.auto).toBeLessThanOrEqual(K.dgOpen);
    expect(OPEN_AT.speed).toBeGreaterThanOrEqual(2); // 첫 판은 손으로 · 1배로
  });
  it('newlyOpen: 그 한 판으로 새로 열린 것만 알려 준다', () => {
    expect(newlyOpen(cleared(0), cleared(1))).toEqual([]);
    expect(newlyOpen(cleared(OPEN_AT.speed - 1), cleared(OPEN_AT.speed))).toEqual(['speed']);
    expect(newlyOpen(cleared(OPEN_AT.auto - 1), cleared(OPEN_AT.auto))).toEqual(['auto']);
    expect(newlyOpen(cleared(OPEN_AT.auto), cleared(OPEN_AT.auto + 1))).toEqual([]);
    // 이미 깬 스테이지를 다시 깨면 아무것도 새로 열리지 않는다
    expect(newlyOpen(cleared(30), cleared(30))).toEqual([]);
  });
  it('짧거나 빈 기록에도 죽지 않는다', () => {
    expect(speedOpen({ stars: [] })).toBe(false);
    expect(autoOpen({ stars: [3, 3] })).toBe(false);
  });
});

describe('새로 열린 놀 거리 알림 (src/unlock.ts FEAT)', () => {
  it('열리는 때가 규칙과 같다 (스테이지를 하나씩 깨 가며 견준다)', () => {
    for (let n = 0; n <= 30; n++) {
      const s = cleared(n);
      expect(featOpen(s, 'gear')).toBe(gearOpen(s));
      expect(featOpen(s, 'dg')).toBe(dgOpen(s));
      expect(featOpen(s, 'tower')).toBe(towerOpen(s));
      expect(featOpen(s, 'arena')).toBe(arOpen(s));
      expect(featOpen(s, 'hard')).toBe(hardRegionOpen(s, 0));
      expect(featOpen(s, 'hell')).toBe(hellRegionOpen(s, 0));
    }
    const h = cleared(30); h.hstars[9] = 1;
    expect(featOpen(h, 'hell')).toBe(true);
    expect(hellRegionOpen(h, 0)).toBe(true);
  });
  it('그 스테이지를 깬 판에만 알린다 · 한 번만', () => {
    expect(newFeats(cleared(K.gearOpen - 1), cleared(K.gearOpen))).toEqual(['gear']);
    expect(newFeats(cleared(K.gearOpen), cleared(K.gearOpen + 1))).toEqual([]);
    expect(newFeats(cleared(9), cleared(10)).sort()).toEqual((['dg', 'hard'] as Feat[]).filter((k) => !featOpen(cleared(9), k)).sort());
    const got = newFeats(cleared(19), cleared(20));
    expect(got).toContain('tower');
    expect(got).toContain('arena');
    // 같은 스테이지를 다시 깨면 (별만 늘면) 알리지 않는다
    const a = cleared(20), z = cleared(20); z.stars[19] = 3;
    expect(newFeats(a, z)).toEqual([]);
  });
  it('모든 알림에 문구 · 가는 길 · 그림 이름이 있다', () => {
    for (const k of Object.keys(FEAT) as Feat[]) { expect(FEAT[k].line).toMatch(/열렸어요/); expect(FEAT[k].where.length).toBeGreaterThan(3); expect(FEAT[k].icon).toBeTruthy(); }
  });
});

describe("처음 온 사람의 '레벨을 올릴 때' 표시 (src/grow.ts)", () => {
  /** 팀 한 명 (1레벨 · 1단계) 을 가진 계정 */
  const acct = (n: number) => { const s = cleared(n); s.chars = [{ u: 1, c: 'k_fire', lv: 1, st: 1, tr: 0, lk: false, g: [0, 0, 0] }] as never; s.team = [1, 0, 0, 0]; return s; };
  it('첫 판을 이기기 전에는 없다', () => {
    expect(growNudge(acct(0)).size).toBe(0);
  });
  it('다음 스테이지 권장 레벨보다 낮고 재료가 있으면 그 캐릭터를 알린다', () => {
    const s = acct(1); // 다음은 1-2 (권장 Lv.2)
    expect(canLevel(s, s.chars[0])).toBe(true);
    expect([...growNudge(s)]).toEqual([1]);
  });
  it('재료가 모자라거나, 이미 권장 레벨이면 없다', () => {
    const poor = acct(1); poor.gold = lvCost(2).gold - 1;
    expect(growNudge(poor).size).toBe(0);
    const dry = acct(1); dry.exp = lvCost(2).exp - 1;
    expect(growNudge(dry).size).toBe(0);
    const ok = acct(1); ok.chars[0].lv = 2;
    expect(growNudge(ok).size).toBe(0);
  });
  it('레벨 상한이면 올릴 수 없다', () => {
    const s = acct(5); s.chars[0].lv = K.lvCap[0]; s.gold = 9_999_999; s.exp = 9_999_999;
    expect(canLevel(s, s.chars[0])).toBe(false);
  });
  it('1지역을 다 깨면 더는 알리지 않는다 (재화가 늘 남아 점이 꺼지지 않으므로)', () => {
    const s = acct(GROW_UNTIL); s.gold = 9_999_999; s.exp = 9_999_999;
    expect(growNudge(s).size).toBe(0);
    const before = acct(GROW_UNTIL - 1); before.gold = 9_999_999; before.exp = 9_999_999;
    expect(growNudge(before).size).toBe(1);
  });
});
