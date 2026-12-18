// 하루 미션 (20261208070754_volleyball_missions.sql · supabase/functions/_shared/missions.ts + _shared/volleyball/missions.ts)
import { readFileSync, readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  addRun, createMissionWatch, fnv, kstDay, localDay, missionConst, missionsOf, missionView, rowText,
} from '../../../supabase/functions/_shared/missions.ts';
import { MISSIONS, diffMissions, matchStats } from '../../../supabase/functions/_shared/volleyball/missions.ts';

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

describe('시아배구 미션 표 · 고르기', () => {
  it('11~15개, 단계마다 3개 이상, id 가 겹치지 않고 글이 있다, 같은 통계는 단계가 오를수록 목표가 크다', () => {
    const pool = MISSIONS.pool;
    expect(pool.length).toBeGreaterThanOrEqual(11);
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
    expect(fnv('volleyball-mission:2026-12-07:0')).not.toBe(fnv('defense-mission:2026-12-07:0'));
  });
  it("SQL _mission_const('volleyball') 줄이 있으면 TS 표와 같다 (공용 마이그레이션이 더한다)", () => {
    const m = lastDef('_mission_const').match(/when 'volleyball' then '([^']+)'::jsonb/);
    if (m) expect(JSON.parse(m[1])).toEqual(missionConst(MISSIONS));
    expect(Object.keys(missionConst(MISSIONS))).toEqual(['reward', 'bonus', 'stats', 'max', 'pool']);
  });
});

describe('서버 셈 (SQL _volleyball_mission · ai_match_finish_verified) = matchStats', () => {
  it('matchStats: 경기 1 · 이기면 1 · 내 점수(0~3) · 3:0 승', () => {
    expect(matchStats(3, 0, true)).toEqual({ matches: 1, wins: 1, points: 3, sweeps: 1 });
    expect(matchStats(3, 2, true)).toEqual({ matches: 1, wins: 1, points: 3, sweeps: 0 });
    expect(matchStats(1, 3, false)).toEqual({ matches: 1, wins: 0, points: 1, sweeps: 0 });
    expect(matchStats(9, -1, false)).toMatchObject({ points: 3 });
  });
  it('SQL 도 같은 셈, 표가 없으면 넘어간다', () => {
    const f = lastDef('_volleyball_mission');
    expect(f).toContain("if p_user is null or public._mission_const('volleyball') is null then return null; end if;");
    expect(f).toContain("'matches', 1, 'wins', case when p_won then 1 else 0 end, 'points', my, 'sweeps', case when p_won and opp = 0 then 1 else 0 end");
  });
  it('온라인: 끝까지 한 사람만 (정상 경기는 두 사람, 이탈은 남은 사람), 072 그대로 + 미션', () => {
    const f = lastDef('_volleyball_finish');
    expect(f.match(/_volleyball_mission\(/g)).toHaveLength(3);
    expect(f).toContain('perform public._volleyball_mission(m.left_user_id, p_left, p_right, p_winner_side = 0);');
    expect(f).toContain('perform public._volleyball_mission(m.right_user_id, p_right, p_left, p_winner_side = 1);');
    expect(f).toContain('perform public._volleyball_mission(stayer,');
    const own = readFileSync(new URL('072_cat_versus.sql', MIG), 'utf8').replace(/\s+/g, ' ');
    const base = f.replace(/\s+/g, ' ')
      // 12-18: 'leave' 갈래의 30초 확인 (바로 나간 판은 코인 · 판 수 · 미션 없음) — 그 if 만 걷어 내면 072 와 같다
      .replace(/ -- \(review 12-18\).*?if t - coalesce\(m\.live_at, t\) >= interval '30 seconds' then/, '')
      .replace(' end if; end if; -- 나간 사람', ' end if; -- 나간 사람')
      .replace(/ -- 하루 미션: 끝까지 한 사람\(남은 사람\)만.*?stay_won\);/, '')
      .replace(/ -- 하루 미션: 끝까지 한 두 사람 모두.*?p_winner_side = 1\);/, '');
    expect(f).toContain("if t - coalesce(m.live_at, t) >= interval '30 seconds' then");
    expect(base).not.toContain('mission');
    expect(own).toContain(base);
  });
  it('AI 대전: p_stats 를 더한 4인자, 전적에 반영된 배구 판만, 3인자는 지웠다', () => {
    const f = lastDef('ai_match_finish_verified');
    expect(f).toContain('p_won boolean, p_stats jsonb default null) returns jsonb');
    expect(f).toContain("if m.game = 'volleyball' and jsonb_typeof(p_stats) = 'object' and public._mission_const('volleyball') is not null then");
    expect(f).toContain("'missions', v_mis");
    const mig = readFileSync(new URL('20261208070754_volleyball_missions.sql', MIG), 'utf8');
    expect(mig).toContain('drop function if exists public.ai_match_finish_verified(uuid, uuid, boolean);');
    expect(mig).toContain('grant execute on function public.ai_match_finish_verified(uuid, uuid, boolean, jsonb) to service_role;');
  });
});

describe('결과 화면 · 테스트 모드', () => {
  it('diffMissions: 같은 날이면 새로 깬 미션 · 받은 코인, 날이 바뀌면 없음', () => {
    const day = '2026-12-07';
    const m = localDay(null, day);
    const base = missionView(MISSIONS, day, {}, [], false, 0, 0, []);
    const { view } = addRun(MISSIONS, m, Object.fromEntries(MISSIONS.stats.map((k) => [k, 99])));
    const now = { ...view, gained: 0, newly: [] };
    const d = diffMissions(base, now);
    expect(d.gained).toBe(50);
    expect(d.newly.sort()).toEqual(view.list.map((x) => x.id).sort());
    expect(diffMissions({ ...base, day: '2026-12-06' }, now)).toMatchObject({ gained: 0, newly: [] });
    expect(diffMissions(now, now)).toMatchObject({ gained: 0, newly: [] });
  });
  it('경기 중 알림: 점수 미션만, 한 번만', () => {
    const base = missionView(MISSIONS, '2026-12-07', {}, [], false, 0, 0, []);
    const told: string[] = [];
    const w = createMissionWatch(MISSIONS, base, (m) => told.push(m.id));
    w.update({ points: 99 });
    w.update({ points: 99 });
    expect(told).toEqual(base.list.filter((m) => m.stat === 'points').map((m) => m.id));
  });
});
