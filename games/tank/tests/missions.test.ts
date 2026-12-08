// 하루 미션 (20261208070324_tank_missions.sql · supabase/functions/_shared/missions.ts + _shared/tank/missions.ts)
import { readFileSync, readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  addRun, fnv, kstDay, localDay, MISSION_BONUS, MISSION_REWARD, missionConst, missionsOf, missionView, normalizeMissions, rowText, STAT_CAP,
} from '../../../supabase/functions/_shared/missions.ts';
import { MISSIONS, missionStats } from '../../../supabase/functions/_shared/tank/missions.ts';
import { botPlay } from './bot';
import { replayRoom, roomMap, roomOptions, roomSetups, type SeatIn } from '../src/game/replay';
import { parseFinish } from '../src/net/aiRecord';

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
const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v));

describe('시아탱크 미션 표 · 고르기', () => {
  it('12~15개, 단계마다 3개 이상, id 가 겹치지 않고 글이 있다', () => {
    const pool = MISSIONS.pool;
    expect(pool.length).toBeGreaterThanOrEqual(12);
    expect(pool.length).toBeLessThanOrEqual(15);
    for (const t of [0, 1, 2]) expect(pool.filter((m) => m.tier === t).length).toBeGreaterThanOrEqual(3);
    expect(new Set(pool.map((m) => m.id)).size).toBe(pool.length);
    for (const m of pool) {
      expect(MISSIONS.stats).toContain(m.stat);
      expect(m.need).toBeGreaterThan(0);
      expect(rowText(MISSIONS, m)).toMatch(/\d/);
    }
    // 같은 통계 미션은 단계가 오를수록 목표가 크다
    for (const s of MISSIONS.stats) {
      const by = [0, 1, 2].map((t) => pool.filter((m) => m.stat === s && m.tier === t).map((m) => m.need));
      for (let t = 1; t < 3; t++) for (const a of by[t]) for (const b of by[t - 1]) expect(a).toBeGreaterThan(b);
    }
  });
  it('같은 날은 같은 3개 (쉬움 · 보통 · 어려움), 날마다 바뀌고 게임마다 다르다', () => {
    const seen = new Set<string>();
    for (let i = 0; i < 120; i++) {
      const day = kstDay(DAY0 + i * 86_400_000);
      const a = missionsOf(MISSIONS, day);
      expect(a.map((m) => m.tier)).toEqual([0, 1, 2]);
      expect(missionsOf(MISSIONS, day)).toEqual(a);
      for (const m of a) seen.add(m.id);
    }
    expect(seen.size).toBe(MISSIONS.pool.length);
    expect(fnv('tank-mission:2026-12-07:0')).not.toBe(fnv('hive-mission:2026-12-07:0'));
  });
  // 'tank' 줄은 여러 게임을 모은 _mission_const 마이그레이션이 넣는다 (그 전에는 건너뛴다)
  it.skipIf(!lastDef('_mission_const').includes("when 'tank'"))('SQL _mission_const(\'tank\') = TS 표', () => {
    const m = lastDef('_mission_const').match(/when 'tank' then '([^']+)'::jsonb/);
    expect(m, '_mission_const 에 tank 줄이 없다').toBeTruthy();
    expect(JSON.parse(m![1])).toEqual(missionConst(MISSIONS));
    expect(MISSION_REWARD).toBe(10);
    expect(MISSION_BONUS).toBe(20);
  });
});

describe('SQL: 서버가 확인한 판만 _mission_add(\'tank\')', () => {
  it('_tank_match_pay 가 그 사람이 보낸 판 통계로 (백발백중 빼고, 표가 있을 때만)', () => {
    const b = lastDef('_tank_match_pay');
    expect(b).toContain("_mission_add('tank', p_user, m.mission_stats->p_user::text)");
    expect(b).toContain('not m.practice');
    expect(b).toContain("_mission_const('tank') is not null");
  });
  it('tank_match_report_verified 는 p_stats 를 처음 보낸 결과와 함께 남기고 missions 를 돌려준다', () => {
    const b = lastDef('tank_match_report_verified');
    expect(b).toContain('p_stats jsonb default null');
    expect(b).toContain('mission_stats = case when jsonb_typeof(p_stats)');
    expect(b).toContain("'missions', v_mis");
  });
  it('ai_match_finish_verified 는 탱크 판만 (관리자 · 무승부 · 배구 빼고)', () => {
    const b = lastDef('ai_match_finish_verified');
    expect(b).toContain('p_stats jsonb default null');
    expect(b).toContain("_mission_add('tank', p_user, p_stats)");
    expect(b).toMatch(/m\.game = 'tank' and jsonb_typeof\(p_stats\) = 'object' and not coalesce\(\(m\.setup->>'admin'\)::boolean, false\)/);
    // 무승부는 미션보다 먼저 돌아간다
    expect(b.indexOf("'status', 'draw'")).toBeLessThan(b.indexOf('_mission_add'));
  });
});

describe('시아탱크 미션 셈 (테스트 모드 = 서버 _mission_add)', () => {
  it('하루 최대 50 (10 × 3 + 보너스 20), 두 번 주지 않는다', () => {
    const m = localDay(null, '2026-12-07');
    const big = Object.fromEntries(MISSIONS.stats.map((k) => [k, 1e6]));
    const a = addRun(MISSIONS, m, big);
    expect(a.gain).toBe(50);
    expect(a.view.newly.length).toBe(3);
    expect(addRun(MISSIONS, m, big).gain).toBe(0);
    expect(m.coins).toBe(50);
  });
  it('best 는 하루 중 가장 큰 값, 나머지는 더한다 · 상한', () => {
    const m = localDay(null, '2026-12-07');
    addRun(MISSIONS, m, { runs: 1, wins: 1, damage: 700, best: 700, healthy: 0 });
    addRun(MISSIONS, m, { runs: 1, wins: 0, damage: 300, best: 300, healthy: 0 });
    expect(m.stats).toEqual({ runs: 2, wins: 1, damage: 1000, best: 700, healthy: 0 });
    addRun(MISSIONS, m, { damage: 1e15 } as never);
    // 판 하나 값은 STAT_CAP 에서 자른다
    expect(m.stats.damage).toBe(1000 + STAT_CAP);
  });
  it('서버 답 모양 고르기 (normalizeMissions) · AI 판 답에서 missions 를 읽는다', () => {
    const v = missionView(MISSIONS, '2026-12-07', {}, [], false, 0, 0, []);
    expect(normalizeMissions(MISSIONS, clone(v))).toEqual(v);
    expect(normalizeMissions(MISSIONS, null)).toBeNull();
    expect(parseFinish({ status: 'done', counted: true, coin: true, wins: 1, losses: 0, per_day: 30, missions: v }).missions).toEqual(v);
    expect(parseFinish({ status: 'done', counted: true, coin: true, wins: 1, losses: 0, per_day: 30, missions: null })).not.toHaveProperty('missions');
  });
});

describe('판 통계 (서버가 다시 돌린 판에서)', () => {
  it('이긴 팀 · 피해 = 다시 돌린 판의 내 자리 값', () => {
    const players: SeatIn[] = [{ id: 'a', tank: 'tiger', team: 0 }, { id: 'b', tank: 'dog', team: 1 }];
    const seed = 202;
    const mapId = roomMap('random', seed);
    const g = botPlay(roomSetups(players, seed, 'random'), mapId, seed, roomOptions('normal', 'normal', mapId), 7);
    const v = replayRoom({ seed, map: 'random', mode: 'normal', wind: 'normal', players }, clone(g.log));
    expect(v.winner === 0 || v.winner === 1).toBe(true);
    for (const me of [0, 1]) {
      const t = v.match.tanks[me];
      const st = missionStats(v.match, me, v.winner!);
      expect(st.runs).toBe(1);
      expect(st.wins).toBe(t.team === v.winner ? 1 : 0);
      expect(st.damage).toBe(t.damageDealt);
      expect(st.best).toBe(st.damage);
      expect(st.healthy).toBe(st.wins && t.alive && t.hp * 2 > t.maxHp ? 1 : 0);
    }
    // 진 사람은 healthy 0, 무승부는 아무도 이기지 않는다
    expect(missionStats(v.match, 0, -1).wins).toBe(0);
    expect(missionStats(v.match, 9, 0)).toEqual({ runs: 0, wins: 0, damage: 0, best: 0, healthy: 0 });
  });
});
