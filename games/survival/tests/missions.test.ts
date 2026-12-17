// 하루 미션 (20261208070813_survival_missions.sql · supabase/functions/_shared/missions.ts + _shared/survival/missions.ts)
import { readFileSync, readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  addRun, createMissionWatch, fnv, kstDay, localDay, missionConst, missionsOf, missionView, rowText,
} from '../../../supabase/functions/_shared/missions.ts';
import { MISSIONS, runStats } from '../../../supabase/functions/_shared/survival/missions.ts';
import { createLocalApi } from '../src/net/api';
import { LIMITS } from '../src/game/progress';
import type { RunSummary } from '../src/game/sim';
import type { Store } from '../src/net/pending';

const MIG = new URL('../../../supabase/migrations/', import.meta.url);
const files = readdirSync(MIG).filter((f) => /^\d+_.*\.sql$/.test(f)).sort();
/** 마이그레이션에서 함수의 마지막 정의 (파일 이름 순서 = 적용 순서) */
function lastDef(fn: string): string {
  let body = '';
  for (const f of files) {
    const t = readFileSync(new URL(f, MIG), 'utf8').replace(/\r\n/g, '\n');
    if (!t.includes(fn)) continue;
    const m = [...t.matchAll(new RegExp(`create (or replace )?function public\\.${fn}\\(`, 'g'))].pop();
    if (m) body = t.slice(m.index, t.indexOf('$$;', m.index));
  }
  return body;
}
const DAY0 = Date.parse('2026-12-01T00:00:00Z');

describe('시아서바이벌 미션 표 · 고르기', () => {
  it('12~15개, 단계마다 3개 이상, id 가 겹치지 않고 글이 있다, 같은 통계는 단계가 오를수록 목표가 크다', () => {
    const pool = MISSIONS.pool;
    expect(pool.length).toBeGreaterThanOrEqual(12);
    expect(pool.length).toBeLessThanOrEqual(15);
    for (const t of [0, 1, 2]) expect(pool.filter((m) => m.tier === t).length).toBeGreaterThanOrEqual(3);
    expect(new Set(pool.map((m) => m.id)).size).toBe(pool.length);
    for (const m of pool) {
      expect(MISSIONS.stats).toContain(m.stat);
      expect(rowText(MISSIONS, m)).toMatch(/\d/);
    }
    for (const s of MISSIONS.stats) {
      const by = [0, 1, 2].map((t) => pool.filter((m) => m.stat === s && m.tier === t).map((m) => m.need));
      for (let lo = 0; lo < 3; lo++) for (let hi = lo + 1; hi < 3; hi++) for (const a of by[hi]) for (const b of by[lo]) expect(a, s).toBeGreaterThan(b);
    }
    expect(rowText(MISSIONS, { stat: 'long', need: 120 })).toBe('한 판에서 2분 버티기');
    expect(rowText(MISSIONS, { stat: 'time', need: 300 })).toBe('모두 합쳐 5분 버티기');
  });
  it('같은 날은 같은 3개, 90일이면 모든 미션이 나온다, 게임마다 다르다', () => {
    const seen = new Set<string>();
    for (let i = 0; i < 90; i++) {
      const day = kstDay(DAY0 + i * 86_400_000);
      const a = missionsOf(MISSIONS, day);
      expect(a.map((m) => m.tier)).toEqual([0, 1, 2]);
      for (const m of a) seen.add(m.id);
    }
    expect(seen.size).toBe(MISSIONS.pool.length);
    expect(fnv('survival-mission:2026-12-07:0')).not.toBe(fnv('hive-mission:2026-12-07:0'));
  });
  it("SQL _mission_const('survival') 줄이 있으면 TS 표와 같다 (공용 마이그레이션이 더한다)", () => {
    const m = lastDef('_mission_const').match(/when 'survival' then '([^']+)'::jsonb/);
    if (m) expect(JSON.parse(m[1])).toEqual(missionConst(MISSIONS));
    // 공용 마이그레이션에 넣을 줄 (키 순서 reward · bonus · stats · max · pool)
    expect(Object.keys(missionConst(MISSIONS))).toEqual(['reward', 'bonus', 'stats', 'max', 'pool']);
  });
});

describe('survival_finish 의 미션 셈 = runStats', () => {
  const body = lastDef('survival_finish');
  it('받아들인 판(ok and counted)만, 표가 없으면 넘어가고, 검사한 값으로만 통계를 만든다', () => {
    expect(body).toContain("if ok and counted and public._mission_const('survival') is not null and elapsed >= p_time / public._survival_const('max_speed') - 3 then");
    expect(body).toContain("v_mis := public._mission_add('survival', me, jsonb_build_object(");
    const keys = [...body.slice(body.indexOf("_mission_add('survival'")).matchAll(/'(\w+)', /g)].map((x) => x[1]).filter((k) => k !== 'survival');
    expect(keys.slice(0, MISSIONS.stats.length).sort()).toEqual([...MISSIONS.stats].sort());
    expect(body).toContain("'missions', v_mis");
  });
  it('runStats: 판 1 · 클리어 · 처치 · 보스 · 떡 · 생존 초 (합과 최댓값)', () => {
    expect(runStats({ time: 240.7, kills: 1200, bossKills: 3, cakes: 4, cleared: true })).toEqual({
      runs: 1, clears: 1, kills: 1200, bosses: 3, cakes: 4, time: 240, long: 240,
    });
    expect(runStats({ time: -5, kills: Number.NaN, bossKills: 0, cakes: 0, cleared: false })).toMatchObject({ time: 0, kills: 0, clears: 0 });
  });
});

describe('테스트 모드 (?local=1) = 서버와 같은 셈', () => {
  const memStore = (): Store => {
    const data = new Map<string, string>();
    return { getItem: (k) => data.get(k) ?? null, setItem: (k, v) => void data.set(k, v), removeItem: (k) => void data.delete(k) };
  };
  const run = (o: Partial<RunSummary> = {}): RunSummary => ({
    map: 'field', character: 'rat', time: 120, kills: 300, level: 10, coins: 40, cleared: false, bossKills: 0, cakes: 1,
    codex: { enemies: [], bosses: [], weapons: [], passives: [] }, ...o,
  });
  it('센 판은 오늘 진행에 더하고, 20초 안 된 판은 세지 않는다. 하루 최대 25', async () => {
    let t = DAY0 + 3_600_000;
    const api = createLocalApi(memStore(), () => t);
    const a = (await api.start('field', 'rat'))!;
    t += 200_000;
    const out = (await api.finish({ ...run({ time: 130, kills: 400 }), run: a }))!;
    const v = out.result.missions!;
    expect(v.day).toBe(kstDay(t));
    expect(v.list.find((m) => m.stat === 'kills')?.have ?? 400).toBe(400);
    expect((await api.missions()).list.map((m) => m.have)).toEqual(v.list.map((m) => m.have));
    const b = (await api.start('field', 'rat'))!;
    t += 200_000;
    const short = (await api.finish({ ...run({ time: LIMITS.count_min_time - 1, kills: 5, coins: 0 }), run: b }))!;
    expect(short.result.missions).toBeNull();
    // 같은 셈: 큰 판이면 3개 다 + 보너스 = 25 (서버가 다시 돌리지 않는 게임: 5 × 3 + 10), 두 번 주지 않는다
    const m = localDay(null, '2026-12-07');
    expect(addRun(MISSIONS, m, Object.fromEntries(MISSIONS.stats.map((k) => [k, 1e6]))).gain).toBe(25);
    expect(addRun(MISSIONS, m, Object.fromEntries(MISSIONS.stats.map((k) => [k, 1e6]))).gain).toBe(0);
  });
  it('판 중 알림: 목표에 닿으면 한 번만', () => {
    const day = '2026-12-07';
    const base = missionView(MISSIONS, day, {}, [], false, 0, 0, []);
    const told: string[] = [];
    const w = createMissionWatch(MISSIONS, base, (m) => told.push(m.id));
    const kills = base.list.find((m) => m.stat === 'kills');
    w.update({ kills: 1e6, bosses: 1e6, cakes: 1e6, time: 1e6, long: 1e6 });
    w.update({ kills: 1e6, bosses: 1e6, cakes: 1e6, time: 1e6, long: 1e6 });
    expect(new Set(told).size).toBe(told.length);
    if (kills) expect(told).toContain(kills.id);
  });
});
