// 하루 미션 (20261207085547_puzzle_missions_cleanup.sql · supabase/functions/_shared/missions.ts + _shared/twelve/missions.ts)
import { readFileSync, readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  addRun, createMissionWatch, fnv, kstDay, localDay, MISSION_BONUS, MISSION_REWARD, missionConst, missionsOf, missionView, normalizeMissions,
  rowText, STAT_CAP,
} from '../../../supabase/functions/_shared/missions.ts';
import { MISSIONS, mapRunStats, towerFloorStats } from '../../../supabase/functions/_shared/twelve/missions.ts';
import { buildReply, runAction } from '../../../supabase/functions/_shared/twelve/action.ts';
import type { MapRun, TwelveServerState } from '../../../supabase/functions/_shared/twelve/state-json.ts';
import { starCount } from '../../../supabase/functions/_shared/twelve/stars.ts';
import { mapOf } from '../src/data/maps';
import { emptyProfile, type TwelveProfile } from '../src/game/progress';
import { InputLog, TWELVE_REPLAY, newMapRun, reportOf } from '../src/game/replay';
import { createLocalApi, type Store } from '../src/net/api';
import { autoplay } from './bot';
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

describe('시아열두길 미션 표 · 고르기', () => {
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
  });
  it('같은 날은 같은 3개 (쉬움 · 보통 · 어려움), 날마다 바뀌고 게임마다 다르다', () => {
    const seen = new Set<string>();
    for (let i = 0; i < 90; i++) {
      const day = kstDay(DAY0 + i * 86_400_000);
      const a = missionsOf(MISSIONS, day);
      expect(a.map(m => m.tier)).toEqual([0, 1, 2]);
      expect(missionsOf(MISSIONS, day)).toEqual(a);
      for (const m of a) seen.add(m.id);
    }
    expect(seen.size).toBe(MISSIONS.pool.length);
    expect(fnv('twelve-mission:2026-12-07:0')).not.toBe(fnv('block-mission:2026-12-07:0'));
  });
  it('SQL _mission_const(\'twelve\') = TS 표 (보상 · 통계 · 최댓값 통계 · 미션)', { timeout: 30_000 }, () => {
    // _mission_const 의 'twelve' 줄은 공용 마이그레이션이 넣는다 — 줄이 생기면 TS 표와 같아야 한다 (없으면 서버는 미션을 세지 않는다)
    const body = lastDef('_mission_const');
    const m = body.match(/when 'twelve' then '([^']+)'::jsonb/);
    if (m) expect(JSON.parse(m[1])).toEqual(missionConst(MISSIONS));
    else console.warn('_mission_const 에 twelve 줄이 아직 없다 (공용 마이그레이션 대기)');
    expect(MISSION_REWARD).toBe(10);
    expect(MISSION_BONUS).toBe(20);
  });
});

describe('시아열두길 미션 셈 (테스트 모드 = 서버 _mission_add)', () => {
  it('하루 최대 50 (10 × 3 + 보너스 20), 두 번 주지 않는다', () => {
    const day = '2026-12-07';
    const m = localDay(null, day);
    const big = Object.fromEntries(MISSIONS.stats.map(k => [k, 1e6]));
    const a = addRun(MISSIONS, m, big);
    expect(a.gain).toBe(50);
    expect(a.view.newly.length).toBe(3);
    expect(a.view.bonus).toBe(true);
    const b = addRun(MISSIONS, m, big);
    expect(b.gain).toBe(0);
    expect(m.coins).toBe(50);
    // 날이 바뀌면 새 줄
    expect(localDay(m, '2026-12-08')).toEqual({ day: '2026-12-08', stats: {}, done: [], bonus: false, coins: 0 });
  });
  it('통계는 0 ~ 1e9 정수, 모르는 통계 · 음수 · 글자는 버린다', () => {
    const m = localDay(null, '2026-12-07');
    addRun(MISSIONS, m, { [MISSIONS.stats[0]]: -5, nope: 99, [MISSIONS.stats[1]]: 'x' } as never);
    for (const v of Object.values(m.stats)) expect(v).toBe(0);
    expect(m.stats).not.toHaveProperty('nope');
    addRun(MISSIONS, m, { [MISSIONS.stats[0]]: 1e15 } as never);
    expect(m.stats[MISSIONS.stats[0]]).toBe(STAT_CAP);
  });
  it('서버 답 모양 고르기 (normalizeMissions)', () => {
    const v = missionView(MISSIONS, '2026-12-07', {}, [], false, 0, 0, []);
    expect(normalizeMissions(MISSIONS, JSON.parse(JSON.stringify(v)))).toEqual(v);
    expect(normalizeMissions(MISSIONS, null)).toBeNull();
    expect(normalizeMissions(MISSIONS, { day: 1 })).toBeNull();
  });
  it('판 중 알림은 미션마다 한 번, 이미 깬 미션은 알리지 않는다', () => {
    const day = '2026-12-07';
    const list = missionsOf(MISSIONS, day);
    const base = missionView(MISSIONS, day, {}, [list[0].id], false, 10, 0, []);
    const told: string[] = [];
    const w = createMissionWatch(MISSIONS, base, m => told.push(m.id));
    const big = Object.fromEntries(MISSIONS.stats.map(k => [k, 1e6]));
    w.update(big); w.update(big);
    expect(told).toEqual([list[1].id, list[2].id]);
    const none: string[] = [];
    createMissionWatch(MISSIONS, null, m => none.push(m.id)).update(big);
    expect(none).toEqual([]);
  });
});


const NOW = 1_800_000_000_000;
const server = (p: TwelveProfile, over: Partial<TwelveServerState> = {}): TwelveServerState => ({
  profile: p, now: NOW, cat: false, rand: 4242, run: null, near: [], tower: null, newRun: null, newTower: null, ...over,
});
const memStore = (): Store => {
  const m = new Map<string, string>();
  return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => void m.set(k, v), removeItem: (k) => void m.delete(k) };
};

describe('시아열두길 판 통계', () => {
  it('mapRunStats: 판 · 깬 맵 · 요괴 합 · 정예 · 보스 · 별 (깬 판만)', () => {
    expect(mapRunStats({ cleared: true, kills: { a: 3, b: 4 }, elites: 2, boss: true }, 7)).toEqual({ runs: 1, clears: 1, kills: 7, elites: 2, bosses: 1, stars: 3, floors: 0 });
    expect(mapRunStats({ cleared: false, kills: { a: 5 }, elites: 0, boss: false }, 7)).toEqual({ runs: 1, clears: 0, kills: 5, elites: 0, bosses: 0, stars: 0, floors: 0 });
    expect(towerFloorStats({ kills: { a: 2 }, eliteKills: 1, bossDead: false }, true)).toEqual({ runs: 0, clears: 0, kills: 2, elites: 1, bosses: 0, stars: 0, floors: 1 });
    expect(towerFloorStats({ kills: {}, eliteKills: 0, bossDead: true }, false).floors).toBe(0);
  });
  it('서버: 다시 돌린 맵 판은 통계를 넘기고 (twelve_commit 의 p_missions), 184 전 판(보고한 숫자)은 넘기지 않는다', { timeout: 60_000 }, () => {
    const p = emptyProfile();
    const start = runAction(server(p), 'start', ['1-1', 'normal', 'rat']);
    const s = newMapRun(mapOf('1-1')!, 'normal', start.seed!, start.init!);
    const rec = new InputLog();
    autoplay(s, 900, { rec });
    expect(s.phase).toBe('clear');
    const nr = start.state.newRun!;
    const run: MapRun = { id: 'r1', map: '1-1', mode: 'normal', hero: 'rat', seed: nr.seed, level: nr.level, coinPct: nr.coinPct, startedAt: NOW - (Math.ceil(s.t) + 5) * 1000, done: false, sim: nr.sim };
    const a = runAction(server(start.state.profile, { run }), 'finish', ['r1', { v: TWELVE_REPLAY, from: 0, log: rec.encode(), deaths: 0 }]);
    expect(a.missions).toMatchObject({ runs: 1, clears: 1, elites: s.eliteKills, bosses: s.bossDead ? 1 : 0, floors: 0 });
    expect(a.missions!.kills).toBe(Object.values(s.kills).reduce((x, y) => x + (y ?? 0), 0));
    expect(a.missions!.stars).toBe(starCount(a.result!.stars as number));
    // 답: result.missions 는 저장(twelve_commit)이 준 값 그대로
    const view = missionView(MISSIONS, '2026-12-07', a.missions!, [], false, 0, 0, []);
    const reply = buildReply(a, { state: {}, version: 1, missions: view }) as { result: { missions: unknown } };
    expect(reply.result.missions).toEqual(view);
    expect((buildReply(a, { state: {}, version: 1 }) as { result: Record<string, unknown> }).result).not.toHaveProperty('missions');
    // 184 전에 시작한 판: 기기가 보고한 숫자는 세지 않는다
    const old = runAction(server(start.state.profile, { run: { ...run, sim: null } }), 'finish',
      ['r1', { time: Math.floor(s.t), cleared: true, kills: s.kills, elites: s.eliteKills, boss: s.bossDead, chest: s.chest, deaths: 0 }]);
    expect(old.missions).toBeUndefined();
    // 미션과 상관없는 동작
    expect(runAction(server(p), 'state', []).missions).toBeUndefined();
  });
  it('twelve-action 이 통계를 twelve_commit 에 넘긴다', () => {
    const src = readFileSync(new URL('../../../supabase/functions/twelve-action/index.ts', import.meta.url), 'utf8');
    expect(src).toContain('p_missions: r.missions ?? null');
  });
  it('테스트 모드: 맵 판 · 탑 층이 이 기기의 미션에 들어간다', async () => {
    const t = Date.parse('2026-12-07T03:00:00Z');
    const api = createLocalApi(memStore(), 'k', () => t);
    const st = await api.start('1-1', 'normal', 'rat');
    const s = newMapRun(mapOf('1-1')!, 'normal', st.seed, st.init!);
    autoplay(s, 900, { rec: new InputLog() });
    const report = reportOf(s, { id: st.run, map: '1-1', mode: 'normal', hero: 'rat' }, 0);
    const r = (await api.finish({ run: st.run, v: TWELVE_REPLAY, from: 0, log: '', deaths: 0, report }))!;
    expect(r.missions!.day).toBe('2026-12-07');
    const c = r.missions!.list.find((m) => m.stat === 'clears');
    if (c) expect(c.have).toBe(1);
    const today = await api.missions();
    expect(today.list.map((m) => m.have)).toEqual(r.missions!.list.map((m) => m.have));
  }, 60_000);
});
