// 하루 미션 (20261208080105_finger_missions.sql · supabase/functions/_shared/missions.ts + _shared/finger/missions.ts)
import { readFileSync, readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  createMissionWatch, kstDay, MISSION_BONUS, MISSION_REWARD, missionConst, missionsOf, missionView, rowText,
} from '../../../supabase/functions/_shared/missions.ts';
import { MISSIONS, RUN_MIN_TURNS, countEvents, missionStats, newCounts } from '../../../supabase/functions/_shared/finger/missions.ts';
import { choose } from '../src/game/autopilot';
import { emptyProfile, snapshotOf } from '../src/game/progress';
import { createLocalApi, type Store } from '../src/net/api';
import { FINGER_RULES, beginShot, buildConfig, createRun, endTurn, resultOf, stepShot, verifyRun, verifyRunStats, type HeroId, type RunState } from '../src/sim';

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
const mem = (): Store => {
  const m = new Map<string, string>();
  return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => void m.set(k, v), removeItem: (k) => void m.delete(k) };
};
const DAY0 = Date.parse('2026-12-01T00:00:00Z');
const quick = { coarse: 150, powers: [50, 100] };
const PARTY: HeroId[] = ['rat', 'ox', 'tiger'];

/** 화면(GameScene)처럼 발사 · 스텝 · 요괴 차례마다 이벤트를 세며 둔다 */
function browserPlay(stage = '1-1', maxTurns = Infinity) {
  const s: RunState = createRun(buildConfig({ stage, party: PARTY, levels: {}, upgrades: {} }));
  const c = newCounts();
  while (s.phase === 'aim' && s.turn < maxTurns) {
    countEvents(c, beginShot(s, choose(s, quick)));
    while ((s.phase as string) === 'shot') countEvents(c, stepShot(s));
    countEvents(c, endTurn(s));
  }
  return { s, c };
}

describe('시아핑거 미션 표 · 고르기', () => {
  it('15개 (단계마다 5개), id 가 겹치지 않고 글이 있다, 같은 통계는 단계가 오를수록 목표가 크다', () => {
    const pool = MISSIONS.pool;
    expect(MISSIONS.game).toBe('finger');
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
      const a = missionsOf(MISSIONS, kstDay(DAY0 + i * 86_400_000));
      expect(a.map((m) => m.tier)).toEqual([0, 1, 2]);
      for (const m of a) seen.add(m.id);
    }
    expect(seen.size).toBe(MISSIONS.pool.length);
  });
  // 'finger' 줄은 공용 _mission_const 마이그레이션이 더한다 (그 전에는 finger_finish_verified 가 미션을 건너뛴다)
  it("SQL _mission_const('finger') 줄이 있으면 TS 표와 같다", () => {
    const m = lastDef('_mission_const').match(/when 'finger' then '([^']+)'::jsonb/);
    if (m) expect(JSON.parse(m[1])).toEqual(missionConst(MISSIONS));
    expect(MISSION_REWARD).toBe(10);
    expect(MISSION_BONUS).toBe(20);
  });
  it("finger_finish_verified 의 마지막 정의가 p_stats 를 받아 (오늘의 도전 · 보통 판 둘 다) _mission_add('finger') 를 부르고 result 에 missions", () => {
    const body = lastDef('finger_finish_verified');
    expect(body).toMatch(/p_stats jsonb default null/);
    expect(body.match(/_mission_const\('finger'\) is not null/g)?.length).toBe(2);
    expect(body.match(/_mission_add\('finger', p_user/g)?.length).toBe(2);
    expect(body.match(/'missions', v_mis/g)?.length).toBe(2);
    expect(body).toContain(`v_turns >= ${RUN_MIN_TURNS}`);
  });
});

describe('판 통계 (서버 다시 돌리기 = 화면 셈)', () => {
  it('깬 판: 서버 verifyRunStats 의 통계 = 화면에서 센 통계, 결과는 verifyRun 과 같다', () => {
    const { s, c } = browserPlay();
    expect(s.phase).toBe('clear');
    const snap = JSON.parse(JSON.stringify(snapshotOf(emptyProfile(), '1-1', PARTY)));
    const v = verifyRunStats(snap, s.log);
    expect(v.result).toEqual(verifyRun(snap, s.log));
    expect(v.stats).toEqual(missionStats(resultOf(s), c, true, false));
    expect(v.stats).toMatchObject({ runs: 1, clears: 1, stars: v.result.stars, star3: v.result.stars === 3 ? 1 : 0, kills: v.result.kills, floors: 0 });
    expect(v.stats.combos + v.stats.specials).toBeGreaterThan(0);
  }, 120_000);
  it('짧게 그만둔 판은 판 수에 넣지 않는다 (3턴), 끝나지 않은 판(화면)도 0', () => {
    const { s } = browserPlay('1-1', RUN_MIN_TURNS - 1);
    const snap = snapshotOf(emptyProfile(), '1-1', PARTY);
    expect(verifyRunStats(snap, s.log).stats).toMatchObject({ runs: 0, clears: 0, stars: 0 });
    const long = browserPlay('1-1', RUN_MIN_TURNS);
    expect(verifyRunStats(snap, long.s.log).stats.runs).toBe(1);
    expect(missionStats(resultOf(long.s), long.c, false, false).runs).toBe(0);
  }, 120_000);
  it('끝없는 탑: floors = 오른 층, 깸 · 별 0', () => {
    const r = { cleared: true, stars: 3, turns: 40, kills: 30, floors: 12 };
    expect(missionStats(r, newCounts(), true, true)).toEqual({ runs: 1, clears: 0, stars: 0, star3: 0, kills: 30, combos: 0, specials: 0, floors: 12 });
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
});

describe('테스트 모드: 미션', () => {
  it('다시 돌린 판마다 미션에 더하고 missions() 가 같은 진행', async () => {
    const t = Date.parse('2026-12-08T03:00:00Z');
    const api = createLocalApi(mem(), 'k', undefined, undefined, () => t);
    const run = await api.start('1-1', PARTY);
    const { s } = browserPlay();
    const out = await api.finish({ run, stage: '1-1', inputs: s.log, rules: FINGER_RULES });
    const v = out!.result.missions!;
    expect(v.day).toBe('2026-12-08');
    expect(v.list.map((m) => m.id)).toEqual(missionsOf(MISSIONS, '2026-12-08').map((m) => m.id));
    const m = await api.missions();
    expect(m.coins).toBe(v.coins);
    expect(m.list.map((x) => x.have)).toEqual(v.list.map((x) => x.have));
  }, 120_000);
});
