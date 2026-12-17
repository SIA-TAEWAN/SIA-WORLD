// 하루 미션 (20261208070832_defense_missions.sql · supabase/functions/_shared/missions.ts + _shared/defense/missions.ts)
import { readFileSync, readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  addRun, createMissionWatch, fnv, kstDay, localDay, missionConst, missionsOf, missionView, rowText,
} from '../../../supabase/functions/_shared/missions.ts';
import { MISSIONS, runStats, serverStars } from '../../../supabase/functions/_shared/defense/missions.ts';
import { createLocalApi, type Store } from '../src/net/api';
import { LIMITS, type RunReport } from '../src/game/progress';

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

describe('시아디펜스 미션 표 · 고르기', () => {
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
  });
  it('같은 날은 같은 3개, 90일이면 모든 미션이 나온다, 게임마다 다르다', () => {
    const seen = new Set<string>();
    for (let i = 0; i < 90; i++) {
      const a = missionsOf(MISSIONS, kstDay(DAY0 + i * 86_400_000));
      expect(a.map((m) => m.tier)).toEqual([0, 1, 2]);
      for (const m of a) seen.add(m.id);
    }
    expect(seen.size).toBe(MISSIONS.pool.length);
    expect(fnv('defense-mission:2026-12-07:0')).not.toBe(fnv('survival-mission:2026-12-07:0'));
  });
  it("SQL _mission_const('defense') 줄이 있으면 TS 표와 같다 (공용 마이그레이션이 더한다)", () => {
    const m = lastDef('_mission_const').match(/when 'defense' then '([^']+)'::jsonb/);
    if (m) expect(JSON.parse(m[1])).toEqual(missionConst(MISSIONS));
    expect(Object.keys(missionConst(MISSIONS))).toEqual(['reward', 'bonus', 'stats', 'max', 'pool']);
  });
});

describe('defense_finish 의 미션 셈 = runStats', () => {
  const body = lastDef('defense_finish');
  it('받아들인 판(counted)만, 표가 없으면 넘어가고, 검사 · 계산한 값(서버 별 n_stars)으로만 통계를 만든다', () => {
    expect(body).toContain("if counted and public._mission_const('defense') is not null and elapsed >= p_time / public._defense_const('max_speed') - 3 then");
    expect(body).toContain("v_mis := public._mission_add('defense', me, jsonb_build_object(");
    const keys = [...body.slice(body.indexOf("_mission_add('defense'")).matchAll(/'(\w+)', /g)].map((x) => x[1]).filter((k) => k !== 'defense');
    expect(keys.slice(0, MISSIONS.stats.length).sort()).toEqual([...MISSIONS.stats].sort());
    expect(body).toContain("'stars', n_stars");
    expect(body).toContain("'missions', v_mis");
    // 087 그대로 + 미션만 (미션 부분을 빼면 087 의 정의와 같다)
    const own = readFileSync(new URL('087_defense_daily.sql', MIG), 'utf8').replace(/\s+/g, ' ');
    const base = body.replace(/\s+/g, ' ')
      .replace(' v_mis jsonb := null;', '')
      .replace(/ -- 하루 미션: .*?end if;(?= return jsonb_build_object)/, '')
      .replace(" 'missions', v_mis,", '');
    expect(base).not.toContain('mission');
    expect(own).toContain(base);
  });
  it('serverStars · runStats: 클리어 못 한 판은 별 0, 생명을 하나도 안 잃으면 3', () => {
    expect(serverStars(false, 20, 20)).toBe(0);
    expect(serverStars(true, 20, 20)).toBe(3);
    expect(serverStars(true, 12, 20)).toBe(2);
    expect(serverStars(true, 3, 20)).toBe(1);
    expect(runStats({ time: 185.5, kills: 110, cleared: true, stars: 3 })).toEqual({ runs: 1, clears: 1, stars: 3, star3: 1, kills: 110, time: 185 });
    expect(runStats({ time: 90, kills: 40, cleared: false, stars: 2 })).toMatchObject({ clears: 0, stars: 0, star3: 0 });
  });
});

describe('테스트 모드 (?local=1) = 서버와 같은 셈', () => {
  const store = (): Store => {
    const data = new Map<string, string>();
    return { getItem: (k) => data.get(k) ?? null, setItem: (k, v) => void data.set(k, v), removeItem: (k) => void data.delete(k) };
  };
  const report = (run: string, lives: number, over: Partial<RunReport> = {}): RunReport => ({
    run, stage: '1-1', cleared: lives > 0, lives, startLives: 20, time: 185, kills: 100, placed: 6, cmds: 12, bonus: 0, codex: { enemies: [], bosses: [] }, ...over,
  });
  it('센 판은 오늘 진행에 더하고, 20초 안 된 판은 세지 않는다. 하루 최대 25', async () => {
    let now = DAY0 + 3_600_000;
    const api = createLocalApi(store(), 'k', () => now);
    const id = (await api.start('1-1', ['rat', 'tiger']))!.run;
    now += 200_000;
    const out = (await api.finish(report(id, 20)))!;
    const v = out.result.missions!;
    expect(v.day).toBe(kstDay(now));
    expect((await api.missions()).list.map((m) => m.have)).toEqual(v.list.map((m) => m.have));
    for (const m of v.list) expect(m.have).toBe(runStats({ time: 185, kills: 100, cleared: true, stars: 3 })[m.stat as 'runs']);
    const id2 = (await api.start('1-1', ['rat']))!.run;
    now += 200_000;
    const short = (await api.finish(report(id2, 0, { time: LIMITS.count_min_time - 1, kills: 0, cleared: false })))!;
    expect(short.result.missions).toBeNull();
    const m = localDay(null, '2026-12-07');
    expect(addRun(MISSIONS, m, Object.fromEntries(MISSIONS.stats.map((k) => [k, 1e6]))).gain).toBe(25);
    expect(addRun(MISSIONS, m, Object.fromEntries(MISSIONS.stats.map((k) => [k, 1e6]))).gain).toBe(0);
  });
  it('판 중 알림: 목표에 닿으면 한 번만', () => {
    const base = missionView(MISSIONS, '2026-12-07', {}, [], false, 0, 0, []);
    const told: string[] = [];
    const w = createMissionWatch(MISSIONS, base, (m) => told.push(m.id));
    w.update({ kills: 1e6, time: 1e6 });
    w.update({ kills: 1e6, time: 1e6 });
    expect(new Set(told).size).toBe(told.length);
    const k = base.list.find((m) => m.stat === 'kills' || m.stat === 'time');
    if (k) expect(told).toContain(k.id);
  });
});
