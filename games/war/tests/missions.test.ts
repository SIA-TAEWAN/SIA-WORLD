// 하루 미션 (20261207085547_puzzle_missions_cleanup.sql 틀 · supabase/functions/_shared/missions.ts + _shared/war/missions.ts)
import { readFileSync, readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  addRun, createMissionWatch, fnv, kstDay, localDay, missionConst, missionsOf, missionView, normalizeMissions, rowText,
} from '../../../supabase/functions/_shared/missions.ts';
import { MISSIONS, missionStats } from '../../../supabase/functions/_shared/war/missions.ts';
import { createLocalApi, normalizeFinish, normalizePvp, type Store } from '../src/net/api.ts';
import { autoplay } from './helpers.ts';

const MIG = new URL('../../../supabase/migrations/', import.meta.url);
const files = readdirSync(MIG).filter(f => /^\d+_.*\.sql$/.test(f)).sort();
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
const memStore = (): Store => {
  const m = new Map<string, string>();
  return { getItem: k => m.get(k) ?? null, setItem: (k, v) => void m.set(k, v), removeItem: k => void m.delete(k) };
};

describe('시아대전 미션 표 · 고르기', () => {
  it('12~15개, 단계마다 3개 이상, id 가 겹치지 않고 글이 있다', () => {
    const pool = MISSIONS.pool;
    expect(pool.length).toBeGreaterThanOrEqual(12);
    expect(pool.length).toBeLessThanOrEqual(15);
    for (const t of [0, 1, 2]) expect(pool.filter(m => m.tier === t).length).toBeGreaterThanOrEqual(3);
    expect(new Set(pool.map(m => m.id)).size).toBe(pool.length);
    for (const m of pool) {
      expect(MISSIONS.stats).toContain(m.stat);
      expect(m.need).toBeGreaterThan(0);
      expect(rowText(MISSIONS, m)).toMatch(/\d/);
    }
    // 같은 통계 미션은 단계가 오를수록 목표가 크다
    for (const s of MISSIONS.stats) {
      const by = [0, 1, 2].map(t => pool.filter(m => m.stat === s && m.tier === t).map(m => m.need));
      for (let t = 1; t < 3; t++) for (const a of by[t]) for (const b of by[t - 1]) expect(a).toBeGreaterThan(b);
    }
    // 지역은 17곳뿐
    for (const m of pool.filter(x => x.stat === 'regions')) expect(m.need).toBeLessThanOrEqual(17);
  });
  it('같은 날은 같은 3개, 날마다 바뀌고 90일이면 모두 나온다', () => {
    const seen = new Set<string>();
    for (let i = 0; i < 90; i++) {
      const day = kstDay(DAY0 + i * 86_400_000);
      const a = missionsOf(MISSIONS, day);
      expect(a.map(m => m.tier)).toEqual([0, 1, 2]);
      for (const m of a) seen.add(m.id);
    }
    expect(seen.size).toBe(MISSIONS.pool.length);
    expect(fnv('war-mission:2026-12-07:0')).not.toBe(fnv('hive-mission:2026-12-07:0'));
  });
  // _mission_const 줄은 하루 미션 표 모음 마이그레이션이 넣는다 — 들어온 뒤에는 TS 표와 같아야 한다
  it.skipIf(!lastDef('_mission_const').includes("when 'war'"))('SQL _mission_const(\'war\') = TS 표', () => {
    const m = lastDef('_mission_const').match(/when 'war' then '([^']+)'::jsonb/);
    expect(JSON.parse(m![1])).toEqual(missionConst(MISSIONS));
  });
  it('SQL: 확인된 판만 _mission_add(\'war\') (혼자 하기 끝 · 1:1 은 기록할 때), _mission_const 가 있을 때만', () => {
    const fin = lastDef('war_finish_verified');
    expect(fin).toContain('p_stats jsonb default null');
    expect(fin).toMatch(/_mission_const\('war'\) is not null[\s\S]*_mission_add\('war', p_user, p_stats\)/);
    expect(lastDef('war_pvp_report_verified')).toContain('mission_stats = p_stats');
    expect(lastDef('_war_pvp_record')).toContain('_war_pvp_missions(m)');
    const pm = lastDef('_war_pvp_missions');
    expect(pm).toContain("_mission_const('war') is null");
    expect(pm).toContain("_mission_add('war', m.blue, m.mission_stats->0)");
    expect(pm).toContain("_mission_add('war', m.red, m.mission_stats->1)");
  });
});

describe('시아대전 판 통계', () => {
  const base = { winner: 0 as const, why: 'capital' as const, turns: 8, regions: [11, 5] as [number, number], played: 5, auto: 1 };
  it('이긴 판 · 진 판 · 난이도', () => {
    expect(missionStats(base, 0, 'normal')).toEqual({ runs: 1, wins: 1, strong: 1, battles: 6, regions: 11, turns: 8 });
    expect(missionStats(base, 0, 'easy').strong).toBe(0);
    expect(missionStats(base, 0, null).strong).toBe(1);
    expect(missionStats(base, 1, null)).toEqual({ runs: 1, wins: 0, strong: 0, battles: 6, regions: 5, turns: 8 });
  });
  it('항복해서 진 사람은 끝낸 판 · 턴을 세지 않는다 (이긴 상대는 센다)', () => {
    const r = { ...base, winner: 1 as const, why: 'resign' as const, turns: 2 };
    expect(missionStats(r, 0, 'hard')).toEqual({ runs: 0, wins: 0, strong: 0, battles: 6, regions: 11, turns: 0 });
    expect(missionStats(r, 1, null)).toMatchObject({ runs: 1, wins: 1, turns: 2 });
  });
  it('무승부는 승리가 아니다', () => {
    expect(missionStats({ ...base, winner: -1, why: 'regions' }, 0, 'hard')).toMatchObject({ runs: 1, wins: 0, strong: 0 });
  });
});

describe('시아대전 미션 (테스트 모드 = 서버 _mission_add)', () => {
  it('하루 최대 50, 두 번 주지 않는다', () => {
    const m = localDay(null, '2026-12-08');
    const big = Object.fromEntries(MISSIONS.stats.map(k => [k, 1e6]));
    expect(addRun(MISSIONS, m, big).gain).toBe(50);
    expect(addRun(MISSIONS, m, big).gain).toBe(0);
  });
  it('판 중 알림은 미션마다 한 번', () => {
    const day = '2026-12-08';
    const list = missionsOf(MISSIONS, day);
    const told: string[] = [];
    const w = createMissionWatch(MISSIONS, missionView(MISSIONS, day, {}, [list[0].id], false, 10, 0, []), m => told.push(m.id));
    const big = Object.fromEntries(MISSIONS.stats.map(k => [k, 1e6]));
    w.update(big); w.update(big);
    expect(told).toEqual([list[1].id, list[2].id]);
  });
  it('서버 답 모양: finish · pvp 결과의 missions', () => {
    const v = missionView(MISSIONS, '2026-12-08', { runs: 1 }, [], false, 0, 0, []);
    expect(normalizeFinish({ verified: true, missions: JSON.parse(JSON.stringify(v)) }).missions).toEqual(v);
    expect(normalizeFinish({ verified: true }).missions).toBeNull();
    expect(normalizePvp({ recorded: true, missions: v }).missions).toEqual(v);
    expect(normalizeMissions(MISSIONS, { day: 1 })).toBeNull();
  });
  it('테스트 모드: 끝낸 판이 오늘 미션에 더해지고 받은 코인이 해피코인에 들어간다', async () => {
    const t = Date.parse('2026-12-08T03:00:00Z');
    const api = createLocalApi(memStore(), 'k', { now: () => t });
    const st = await api.start('easy', 0, 'tiger');
    const play = autoplay({ seed: st.seed, difficulty: 'easy', side: 0 }, { battles: 'auto', actions: true });
    const before = (await api.state()).siaCoins;
    const r = await api.finish(st.run, play.acts);
    expect(r!.verified).toBe(true);
    const want = missionStats(play.result, 0, 'easy');
    const mv = r!.missions!;
    for (const m of mv.list) if (m.stat !== 'regions') expect(m.have).toBe(want[m.stat as keyof typeof want]);
    expect(r!.siaCoins).toBe(before + 1 + mv.gained);
    expect((await api.missions()).coins).toBe(mv.coins);
  });
});
