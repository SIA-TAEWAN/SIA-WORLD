// 하루 미션 (20261208070357_yokai_missions.sql · supabase/functions/_shared/missions.ts + _shared/yokai/missions.ts)
import { readFileSync, readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { kstDay, MISSION_BONUS, MISSION_REWARD, missionConst, missionsOf, normalizeMissions, rowText } from '../../../supabase/functions/_shared/missions.ts';
import { MISSIONS, RUN_MIN_TICKS, liveStats, missionStats } from '../../../supabase/functions/_shared/yokai/missions.ts';
import { createLocalApi, makeReport, normalizeFinish, type Store } from '../src/net/api.ts';
import { verifyRun } from '../src/rules.ts';
import { FIX } from './fixtures.ts';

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
const mem = (): Store => { const m = new Map<string, string>(); return { getItem: k => m.get(k) ?? null, setItem: (k, v) => void m.set(k, v), removeItem: k => void m.delete(k) }; };
const DAY0 = Date.parse('2026-12-01T00:00:00Z');
const constRow = lastDef('_mission_const').match(/when 'yokai' then '([^']+)'::jsonb/);

describe('시아요괴행 미션 표 · 고르기', () => {
  it('15개 (단계마다 5개), id 가 겹치지 않고 글이 있다, 같은 통계는 단계가 오를수록 목표가 크다', () => {
    const pool = MISSIONS.pool;
    expect(pool.length).toBe(15);
    for (const t of [0, 1, 2]) expect(pool.filter(m => m.tier === t).length).toBe(5);
    expect(new Set(pool.map(m => m.id)).size).toBe(pool.length);
    for (const m of pool) {
      expect(MISSIONS.stats).toContain(m.stat);
      expect(rowText(MISSIONS, m)).toMatch(/\d/);
    }
    for (const s of MISSIONS.stats) {
      const by = [0, 1, 2].map(t => pool.filter(m => m.stat === s && m.tier === t).map(m => m.need));
      for (let t = 1; t < 3; t++) for (const a of by[t]) for (let u = 0; u < t; u++) for (const b of by[u]) expect(a).toBeGreaterThan(b);
    }
  });
  it('같은 날은 같은 3개, 90일이면 모든 미션이 한 번은 나온다', () => {
    const seen = new Set<string>();
    for (let i = 0; i < 90; i++) {
      const a = missionsOf(MISSIONS, kstDay(DAY0 + i * 86_400_000));
      expect(a.map(m => m.tier)).toEqual([0, 1, 2]);
      for (const m of a) seen.add(m.id);
    }
    expect(seen.size).toBe(MISSIONS.pool.length);
  });
  // 'yokai' 줄은 공용 마이그레이션이 _mission_const 를 다시 정의하며 더한다 (그 전에는 건너뜀)
  it.skipIf(!constRow)("SQL _mission_const('yokai') = TS 표", () => {
    expect(JSON.parse(constRow![1])).toEqual(missionConst(MISSIONS));
    expect(MISSION_REWARD).toBe(10);
    expect(MISSION_BONUS).toBe(20);
  });
  it('yokai_finish_verified 의 마지막 정의가 p_stats 를 받아 _mission_add(\'yokai\') 를 부르고 missions 를 돌려준다', () => {
    const body = lastDef('yokai_finish_verified');
    expect(body).toMatch(/p_stats jsonb default null/);
    expect(body).toMatch(/_mission_add\('yokai'/);
    expect(body).toMatch(/_mission_const\('yokai'\) is not null/);
    expect(body).toMatch(/'missions', v_mis/);
    const fn = readFileSync(new URL('../../../supabase/functions/yokai-finish/index.ts', import.meta.url), 'utf8');
    expect(fn).toMatch(/p_stats: missionStats\(v\)/);
  });
});

describe('판 통계', () => {
  it('봇 기록(맵 1 깸): 다시 돌린 결과로 센다', () => {
    const f = FIX.find(x => !x.god)!;
    const v = verifyRun({ map: f.map, char: f.char, seed: f.seed }, { log: f.log, rules: f.rules });
    const st = missionStats(v);
    expect(v.result).toBe('clear');
    expect(st).toEqual({
      runs: 1, clears: 1, kills: v.kills, treasure: v.treasure, bosses: v.codex.boss.length, nodeath: v.deaths === 0 ? 1 : 0,
      time: Math.floor(v.ticks / 60), score: v.score,
    });
    expect(st.bosses).toBeGreaterThan(0);
  });
  it('짧은 실패 판은 판 수 0, 실패 판 점수는 세지 않는다', () => {
    const base = { deaths: 1, kills: 3, treasure: 1, score: 999, codex: { foe: [], boss: [] } };
    expect(missionStats({ ...base, result: 'fail', ticks: RUN_MIN_TICKS - 1 })).toMatchObject({ runs: 0, clears: 0, score: 0, kills: 3 });
    expect(missionStats({ ...base, result: 'fail', ticks: RUN_MIN_TICKS })).toMatchObject({ runs: 1, nodeath: 0 });
  });
  it('판 중 통계: 보스 비트 수 · 초', () => {
    expect(liveStats({ kills: 4, treasure: 2, beat: 0b101 }, 125)).toEqual({ kills: 4, treasure: 2, bosses: 2, time: 2 });
  });
});

describe('화면 · 테스트 모드', () => {
  it('normalizeFinish 가 missions 를 읽는다 (없으면 null)', () => {
    expect(normalizeFinish({ verified: true }).missions).toBeNull();
    const v = { day: '2026-12-08', list: [{ id: 'kills15', tier: 0, stat: 'kills', need: 15, have: 3, done: false }], bonus: false, coins: 0, gained: 0, newly: [] };
    expect(normalizeFinish({ verified: true, missions: v }).missions).toEqual(normalizeMissions(MISSIONS, v));
  });
  it('테스트 모드: 판을 끝내면 기기 진행에 더하고 missions() 가 같은 값을 준다', async () => {
    const f = FIX.find(x => !x.god)!;
    // 같은 씨앗으로 다시 돌리려고 봇 기록의 씨앗을 넣는다
    const store = mem();
    const api2 = createLocalApi(store, 'k');
    const st = await api2.start(f.map, f.char);
    const row = JSON.parse(store.getItem('k')!);
    row.runs[st.run].seed = f.seed;
    store.setItem('k', JSON.stringify(row));
    const res = await api2.finish(makeReport(st, f.log));
    expect(res?.verified).toBe(true);
    expect(res?.missions).toBeTruthy();
    const today = await api2.missions();
    expect(today.list.map(m => m.have)).toEqual(res!.missions!.list.map(m => m.have));
  });
});
