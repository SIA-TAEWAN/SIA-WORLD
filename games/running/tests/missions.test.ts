// 하루 미션 (20261208071445_race_missions.sql · supabase/functions/_shared/missions.ts + _shared/race/missions.ts)
import { readFileSync, readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  addRun, createMissionWatch, kstDay, localDay, MISSION_BONUS, MISSION_REWARD, missionConst, missionsOf, missionView, rowText,
} from '../../../supabase/functions/_shared/missions.ts';
import { FAST_MS, MISSIONS, ROCKET_MS, countEvent, hazardsOf, missionStats, newCounts } from '../../../supabase/functions/_shared/race/missions.ts';
import { RACE_MAX_STEP, RACE_RULES, pressKindOf, verifyRun, type PressLog } from '../../../supabase/functions/_shared/race/verify.ts';
import { aiPress, type AiPlan } from '../src/game/ai';
import { newTally, tallyEvent } from '../src/game/badges';
import { dailyTrack } from '../src/game/daily';
import { newRunner, stepRunner } from '../src/game/sim';
import type { Obstacle } from '../src/game/track';

const MIG = new URL('../../../supabase/migrations/', import.meta.url);
const files = readdirSync(MIG).filter((f) => /^\d+_.*\.sql$/.test(f)).sort();
/** 마이그레이션에서 함수의 마지막 정의 (파일 이름 순서 = 적용 순서) */
function lastDef(fn: string): string {
  let body = '';
  for (const f of files) {
    const t = readFileSync(new URL(f, MIG), 'utf8');
    if (!t.includes(fn)) continue;
    const m = [...t.matchAll(new RegExp(`create (or replace )?function public\\.${fn}\\(`, 'g'))].pop();
    if (m) body = t.slice(m.index, t.indexOf('$$;', m.index));
  }
  return body;
}
const DAY0 = Date.parse('2026-12-01T00:00:00Z');

/** AI 처럼 달려 실제로 들어간 누름 + 배지 집계 (화면 RaceGame 과 같은 셈) */
function botRun(obs: readonly Obstacle[], missEvery = 0) {
  const plan: AiPlan = {
    react: 0.15,
    jump: Object.fromEntries(obs.map((o, i) => [o.id, missEvery && i % missEvery === 1 ? o.kind === 'boost' : o.kind !== 'boost'])),
  };
  const r = newRunner();
  const presses: PressLog = [];
  const tally = newTally();
  for (let step = 1; step <= RACE_MAX_STEP && r.finishMs === null; step++) {
    const p = aiPress(r, obs, plan);
    stepRunner(r, obs, p);
    for (const ev of r.events) tallyEvent(tally, ev, r.t);
    if (p) {
      const k = pressKindOf(r.events);
      if (k !== null) presses.push([step, k]);
    }
    r.events.length = 0;
  }
  return { ms: r.finishMs!, presses, tally };
}

describe('시아레이스 미션 표 · 고르기', () => {
  it('15개 (단계마다 5개), id 가 겹치지 않고 글이 있다, 같은 통계는 단계가 오를수록 목표가 크다', () => {
    const pool = MISSIONS.pool;
    expect(MISSIONS.game).toBe('race');
    expect(pool.length).toBe(15);
    for (const t of [0, 1, 2]) expect(pool.filter((m) => m.tier === t).length).toBe(5);
    expect(new Set(pool.map((m) => m.id)).size).toBe(pool.length);
    for (const m of pool) {
      expect(MISSIONS.stats).toContain(m.stat);
      expect(m.need).toBeGreaterThan(0);
      expect(rowText(MISSIONS, m)).toMatch(/\d/);
    }
    for (const s of MISSIONS.stats) {
      const by = [0, 1, 2].map((t) => pool.filter((m) => m.stat === s && m.tier === t).map((m) => m.need));
      for (let t = 1; t < 3; t++) for (const a of by[t]) for (let u = 0; u < t; u++) for (const b of by[u]) expect(a).toBeGreaterThan(b);
    }
  });
  it('같은 날은 같은 3개, 90일이면 모든 미션이 한 번은 나온다', () => {
    const seen = new Set<string>();
    for (let i = 0; i < 90; i++) {
      const day = kstDay(DAY0 + i * 86_400_000);
      const a = missionsOf(MISSIONS, day);
      expect(a.map((m) => m.tier)).toEqual([0, 1, 2]);
      expect(missionsOf(MISSIONS, day)).toEqual(a);
      for (const m of a) seen.add(m.id);
    }
    expect(seen.size).toBe(MISSIONS.pool.length);
  });
  // 'race' 줄은 공용 _mission_const 마이그레이션이 더한다 (그 전에는 race_finish_verified 가 미션을 건너뛴다)
  it("SQL _mission_const('race') 줄이 있으면 TS 표와 같다", () => {
    const m = lastDef('_mission_const').match(/when 'race' then '([^']+)'::jsonb/);
    if (m) expect(JSON.parse(m[1])).toEqual(missionConst(MISSIONS));
    expect(MISSION_REWARD).toBe(10);
    expect(MISSION_BONUS).toBe(20);
  });
  it("race_finish_verified 의 마지막 정의가 p_stats 를 받아 _mission_add('race') 를 부르고 결과에 missions", () => {
    const body = lastDef('race_finish_verified');
    expect(body).toMatch(/p_stats jsonb default null/);
    expect(body).toMatch(/_mission_const\('race'\) is not null/);
    expect(body).toMatch(/_mission_add\('race', p_user/);
    expect(body).toMatch(/'missions', v_mis/);
    // 빠른 완주 기준이 TS 와 같다 (p_stats 가 없을 때의 셈)
    expect(body).toContain(`p_time_ms <= ${FAST_MS}`);
    expect(body).toContain(`p_time_ms <= ${ROCKET_MS}`);
  });
});

describe('판 통계 (서버 다시 달리기 = 화면 셈)', () => {
  it('서버 verifyRun 의 통계 = 화면 배지 집계로 만든 통계', () => {
    for (const day of ['2026-12-01', '2026-12-08', '2027-01-15']) {
      const obs = dailyTrack(day);
      for (const miss of [0, 3]) {
        const run = botRun(obs, miss);
        const v = verifyRun({ rules: RACE_RULES, day, presses: run.presses, ms: run.ms });
        const t = run.tally;
        expect(v.stats).toEqual(missionStats({ jumps: t.jumps, slides: t.slides, boosts: t.boosts, falls: t.falls }, hazardsOf(obs), run.ms));
        expect(v.stats.runs).toBe(1);
        expect(v.stats.jumps).toBeGreaterThan(3);
        expect(v.stats.clean).toBe(t.falls === 0 ? 1 : 0);
        expect(v.stats.dodged).toBe(Math.max(0, 15 - t.falls));
      }
    }
  });
  it('트랙마다 넘어질 수 있는 방해물 15개, 도착 전에는 완주 · 빠른 완주 0', () => {
    expect(hazardsOf(dailyTrack('2026-12-08'))).toBe(15);
    const c = newCounts();
    for (const ev of ['jump', 'jump', 'slide', 'boost', 'hurdle', 'land'] as const) countEvent(c, ev);
    expect(c).toEqual({ jumps: 2, slides: 1, boosts: 1, falls: 1 });
    expect(missionStats(c, 15, null)).toEqual({ runs: 0, jumps: 2, slides: 1, boosts: 1, dodged: 0, clean: 0, fast: 0, rocket: 0 });
    expect(missionStats(c, 15, FAST_MS)).toMatchObject({ runs: 1, dodged: 14, clean: 0, fast: 1, rocket: 0 });
    expect(missionStats(newCounts(), 15, ROCKET_MS)).toMatchObject({ clean: 1, fast: 1, rocket: 1, dodged: 15 });
  });
  it('판 중 알림은 미션마다 한 번, 이미 깬 미션은 알리지 않는다', () => {
    const day = '2026-12-08';
    const list = missionsOf(MISSIONS, day);
    const base = missionView(MISSIONS, day, {}, [list[0].id], false, 10, 0, []);
    const told: string[] = [];
    const w = createMissionWatch(MISSIONS, base, (m) => told.push(m.id));
    const big = Object.fromEntries(MISSIONS.stats.map((k) => [k, 1e6]));
    w.update(big);
    w.update(big);
    expect(told).toEqual([list[1].id, list[2].id]);
  });
  it('테스트 모드 셈(addRun): 하루 최대 50', () => {
    const loc = localDay(null, '2026-12-08');
    let gained = 0;
    for (let i = 0; i < 12; i++) gained += addRun(MISSIONS, loc, { runs: 1, jumps: 20, slides: 8, boosts: 5, dodged: 15, clean: 1, fast: 1, rocket: 1 }).gain;
    expect(gained).toBe(50);
    expect(loc.done.length).toBe(3);
  });
});
