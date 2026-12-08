// 하루 미션 (20261208072852_charge_missions.sql · supabase/functions/_shared/missions.ts + _shared/charge/missions.ts)
import { readFileSync, readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  createMissionWatch, kstDay, MISSION_BONUS, MISSION_REWARD, missionConst, missionsOf, missionView, rowText,
} from '../../../supabase/functions/_shared/missions.ts';
import { MISSIONS, RUN_MIN_TICKS, missionStats } from '../../../supabase/functions/_shared/charge/missions.ts';
import { LogWriter, aimOf, encodeLog, isOver, newRun, tick, verifyWhole } from '../../../supabase/functions/_shared/charge/replay.ts';
import { autopilot } from '../src/game/autopilot';
import { endlessStage, stageOf, type StageDef } from '../src/data/stages';
import { createLocalApi, type Store } from '../src/net/api';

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

/** 자동 조종으로 maxTicks 틱까지 (판이 끝나면 멈춤) */
function play(stage: StageDef, maxTicks = 60 * 600) {
  const s = newRun(stage, 'rat', {});
  const log = new LogWriter();
  while (!isOver(s) && log.ticks < maxTicks) {
    const aim = aimOf(autopilot(s));
    tick(s, aim);
    s.events.length = 0;
    log.push(aim);
  }
  return { s, log };
}

describe('시아돌격대 미션 표 · 고르기', () => {
  it('15개 (단계마다 5개), id 가 겹치지 않고 글이 있다, 같은 통계는 단계가 오를수록 목표가 크다', () => {
    const pool = MISSIONS.pool;
    expect(MISSIONS.game).toBe('charge');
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
      for (const m of a) seen.add(m.id);
    }
    expect(seen.size).toBe(MISSIONS.pool.length);
  });
  // 'charge' 줄은 공용 _mission_const 마이그레이션이 더한다 (그 전에는 charge_finish_verified 가 미션을 건너뛴다)
  it("SQL _mission_const('charge') 줄이 있으면 TS 표와 같다", () => {
    const m = lastDef('_mission_const').match(/when 'charge' then '([^']+)'::jsonb/);
    if (m) expect(JSON.parse(m[1])).toEqual(missionConst(MISSIONS));
    expect(MISSION_REWARD).toBe(10);
    expect(MISSION_BONUS).toBe(20);
  });
  it("charge_finish_verified 의 마지막 정의가 p_stats 를 받아 _mission_add('charge') 를 부르고 result 에 missions", () => {
    const body = lastDef('charge_finish_verified');
    expect(body).toMatch(/p_stats jsonb default null/);
    expect(body).toMatch(/_mission_const\('charge'\) is not null/);
    expect(body).toMatch(/_mission_add\('charge', me/);
    expect(body).toMatch(/'missions', v_mis/);
    expect(body).toContain(`p_ticks >= ${RUN_MIN_TICKS}`);
  });
});

describe('판 통계 (서버 다시 돌리기 = 화면 셈)', () => {
  it('깬 스테이지: 판 · 깸 · 별 · 요괴 · 대원, 끝없는 거리 0', () => {
    for (const id of ['1-1', '1-4']) {
      const st = stageOf(id)!;
      const { s, log } = play(st);
      const v = verifyWhole(st, 'rat', {}, encodeLog(log.segs));
      expect(v.stats).toEqual(missionStats(s, log.ticks, true));
      expect(v.stats).toMatchObject({ runs: 1, clears: 1, stars: v.stars, star3: v.stars === 3 ? 1 : 0, kills: v.kills, far: 0 });
      expect(v.stats.peak).toBeGreaterThanOrEqual(v.troops);
    }
  });
  it('짧게 그만둔 판은 판 수에 넣지 않는다 (20초), 끝나지 않은 판(화면)도 0', () => {
    const st = stageOf('1-1')!;
    const short = play(st, RUN_MIN_TICKS - 1);
    expect(verifyWhole(st, 'rat', {}, encodeLog(short.log.segs)).stats).toMatchObject({ runs: 0, clears: 0, stars: 0 });
    const long = play(st, RUN_MIN_TICKS);
    expect(verifyWhole(st, 'rat', {}, encodeLog(long.log.segs)).stats.runs).toBe(1);
    expect(missionStats(long.s, long.log.ticks, false).runs).toBe(0);
  });
  it('끝없는 길: far = 거리, 깸 0', () => {
    const st = endlessStage();
    const { s, log } = play(st, 60 * 60);
    const v = verifyWhole(st, 'rat', {}, encodeLog(log.segs));
    expect(v.stats.far).toBe(v.meters);
    expect(v.stats.far).toBeGreaterThan(50);
    expect(v.stats.clears).toBe(0);
    expect(v.stats).toEqual(missionStats(s, log.ticks, true));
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
  it('다시 돌린 판마다 미션에 더한다 (하루 최대 50), missions() 가 같은 진행', async () => {
    const t = Date.parse('2026-12-08T03:00:00Z');
    const api = createLocalApi(mem(), 'k', () => t);
    const st = stageOf('1-1')!;
    let gained = 0;
    for (let i = 0; i < 4; i++) {
      const { run } = await api.start('1-1', 'rat', 'normal');
      const { s, log } = play(st);
      const out = await api.finish({
        run, stage: '1-1', leader: 'rat', mode: 'normal', time: 0, cleared: false, troops: 0, kills: 0, progress: 0, meters: 0, bosses: 0, crate: 0,
        log: encodeLog(log.segs), rules: 1,
      });
      expect(out!.result.missions?.day).toBe('2026-12-08');
      expect(out!.result.missions!.list.map((m) => m.id)).toEqual(missionsOf(MISSIONS, '2026-12-08').map((m) => m.id));
      expect(s.phase).toBe('clear');
      gained += out!.result.missions!.gained;
    }
    expect(gained).toBeLessThanOrEqual(50);
    const m = await api.missions();
    expect(m.coins).toBe(gained);
  }, 60_000);
});
