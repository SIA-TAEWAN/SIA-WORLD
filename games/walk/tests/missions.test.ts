// 하루 미션 · 오늘의 도전 (20261208032947_walk_daily_missions.sql · supabase/functions/_shared/missions.ts + _shared/walk/missions.ts)
import { readFileSync, readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  addRun, createMissionWatch, kstDay, localDay, MISSION_BONUS, MISSION_REWARD, missionConst, missionsOf, missionView, normalizeMissions, rowText,
} from '../../../supabase/functions/_shared/missions.ts';
import { MISSIONS, RUN_MIN_TICKS, runStats } from '../../../supabase/functions/_shared/walk/missions.ts';
import { createLocalApi, localDailySeed, makeReport, normalizeDailyStatus, normalizeFinish, type Store } from '../src/net/api.ts';
import { STAGES, WALK_RULES, createRun, decodeLog, encodeLog, endlessDistance, step, verifyRun, type WalkEvent } from '../src/rules.ts';

const BOT = JSON.parse(readFileSync(new URL('./fixtures/bot.json', import.meta.url), 'utf8')) as { n: number; ticks: number; score: number; log: string }[];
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

/** 화면처럼 한 틱씩 돌려 점프 수 · 통계를 센다 */
function playLog(target: Parameters<typeof createRun>[0], log: string) {
  const run = createRun(target);
  let jumps = 0, ticks = 0;
  const ev: WalkEvent[] = [];
  for (const [b, n] of decodeLog(log, 1e7)) for (let i = 0; i < n; i++) { ev.length = 0; step(run, b, ev); ticks++; jumps += ev.filter(e => e.type === 'jump').length; }
  return { run, jumps, ticks };
}

describe('시아산책 미션 표 · 고르기', () => {
  it('15개 (단계마다 5개), id 가 겹치지 않고 글이 있다, 같은 통계는 단계가 오를수록 목표가 크다', () => {
    const pool = MISSIONS.pool;
    expect(pool.length).toBe(15);
    for (const t of [0, 1, 2]) expect(pool.filter(m => m.tier === t).length).toBe(5);
    expect(new Set(pool.map(m => m.id)).size).toBe(pool.length);
    for (const m of pool) {
      expect(MISSIONS.stats).toContain(m.stat);
      expect(m.need).toBeGreaterThan(0);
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
      const day = kstDay(DAY0 + i * 86_400_000);
      const a = missionsOf(MISSIONS, day);
      expect(a.map(m => m.tier)).toEqual([0, 1, 2]);
      expect(missionsOf(MISSIONS, day)).toEqual(a);
      for (const m of a) seen.add(m.id);
    }
    expect(seen.size).toBe(MISSIONS.pool.length);
  });
  // 'walk' 줄은 공용 마이그레이션(20261208034706_daily_missions_shared.sql, _mission_const 를 다시 정의)에 있다
  it('SQL _mission_const(\'walk\') = TS 표', () => {
    const m = lastDef('_mission_const').match(/when 'walk' then '([^']+)'::jsonb/);
    expect(m, "_mission_const 에 'walk' 줄").toBeTruthy();
    expect(JSON.parse(m![1])).toEqual(missionConst(MISSIONS));
    expect(MISSION_REWARD).toBe(10);
    expect(MISSION_BONUS).toBe(20);
  });
  it('walk_finish_verified 의 마지막 정의가 p_stats 를 받아 _mission_add(\'walk\') 를 부르고, 오늘의 도전은 _daily_record 로만', () => {
    const body = lastDef('walk_finish_verified');
    expect(body).toMatch(/p_stats jsonb default null/);
    expect(body).toMatch(/_mission_add\('walk'/);
    expect(body).toMatch(/_daily_record\(p_user, 'walk'/);
    const start = lastDef('walk_daily_start');
    expect(start).toMatch(/_require_open\('walk'\)/);
    expect(start).toMatch(/_daily_seed\('walk'/);
    expect(start).toMatch(/'old rules'/);
    expect(start).toMatch(/_check_character/);
  });
});

describe('판 통계 (서버 다시 돌리기 = 화면 셈)', () => {
  it('깬 판: 판 · 깸 · 별 · ★★★ · 복주머니 · 점프 · 거리', () => {
    for (const b of BOT.slice(0, 3)) {
      const v = verifyRun({ stage: b.n, seed: 0 }, { log: b.log, rules: WALK_RULES });
      const { run, jumps, ticks } = playLog(STAGES[b.n - 1], b.log);
      expect(jumps).toBeGreaterThan(10);
      expect(v.stats).toEqual(runStats(run.world, run.s, jumps, ticks, true));
      expect(v.stats).toMatchObject({ runs: 1, clears: 1, stars: v.stars, star3: v.stars === 3 ? 1 : 0, pouches: v.pouches + v.gold, far: 0 });
      expect(v.stats.walked).toBeGreaterThan(100);
    }
  });
  it('짧게 그만둔 판은 판 수에 넣지 않는다 (10초), 끝나지 않은 판도 0', () => {
    const segs = BOT[0].log;
    const short = verifyRun({ stage: 1, seed: 0 }, { log: `2${(RUN_MIN_TICKS - 1).toString(36)}`, rules: WALK_RULES });
    expect(short.stats).toMatchObject({ runs: 0, clears: 0, stars: 0 });
    const long = verifyRun({ stage: 1, seed: 0 }, { log: `0${RUN_MIN_TICKS.toString(36)}`, rules: WALK_RULES });
    expect(long.stats.runs).toBe(1);
    const { run, jumps, ticks } = playLog(STAGES[0], segs);
    expect(runStats(run.world, run.s, jumps, ticks, false).runs).toBe(0);
  });
  it('끝없는 산책(오늘의 도전 씨앗 포함): far = walked = 거리', () => {
    const seed = localDailySeed('2026-12-08');
    const run = createRun({ endless: true, seed });
    const bits: number[] = [];
    while (!run.s.result) { step(run, 2, null); bits.push(2); }
    const v = verifyRun({ stage: null, seed }, { log: encodeLog(bits), rules: WALK_RULES });
    expect(v.stats.far).toBe(v.distance);
    expect(v.stats.walked).toBe(v.distance);
    expect(v.distance).toBe(endlessDistance(run.world, run.s));
    expect(v.stats.clears).toBe(0);
  });
  it('판 중 알림은 미션마다 한 번, 이미 깬 미션은 알리지 않는다', () => {
    const day = '2026-12-08';
    const list = missionsOf(MISSIONS, day);
    const base = missionView(MISSIONS, day, {}, [list[0].id], false, 10, 0, []);
    const told: string[] = [];
    const w = createMissionWatch(MISSIONS, base, m => told.push(m.id));
    const big = Object.fromEntries(MISSIONS.stats.map(k => [k, 1e6]));
    w.update(big); w.update(big);
    expect(told).toEqual([list[1].id, list[2].id]);
  });
  it('서버 답 모양 고르기 (finish 의 daily · missions, daily_ranking)', () => {
    const v = missionView(MISSIONS, '2026-12-08', { jumps: 3 }, [], false, 0, 0, []);
    const f = normalizeFinish({ verified: true, daily: { day: '2026-12-08', best: 120, place: 2, total: 5, improved: true, late: false }, missions: v });
    expect(f.daily).toEqual({ day: '2026-12-08', best: 120, place: 2, total: 5, improved: true, late: false });
    expect(f.missions).toEqual(v);
    expect(normalizeFinish({}).daily).toBeNull();
    expect(normalizeMissions(MISSIONS, null)).toBeNull();
    expect(normalizeDailyStatus({ day: '2026-12-08', mine: { place: 3, score: 99 }, total: 7 })).toEqual({ day: '2026-12-08', best: 99, place: 3, total: 7 });
    expect(normalizeDailyStatus({ day: '2026-12-08', mine: null, total: 0 })).toEqual({ day: '2026-12-08', best: null, place: null, total: 0 });
  });
});

describe('테스트 모드: 오늘의 도전 · 미션', () => {
  it('오늘의 도전은 누구나 · 목숨을 쓰지 않고, 그날 같은 씨앗, 최고는 오늘 기록에만', async () => {
    let t = Date.parse('2026-12-08T03:00:00Z');
    const api = createLocalApi(mem(), 'k', { now: () => t });
    await expect(api.dailyStart('ox')).rejects.toThrow('locked character');
    const a = await api.dailyStart('rat');
    const b = await api.dailyStart('rat');
    expect(a.seed).toBe(b.seed);
    expect([a.stage, a.day, a.dailyBest, a.lives]).toEqual([null, '2026-12-08', null, 5]);
    // 오른쪽으로만 걸어 처음 연못에 빠진다
    const run = createRun({ endless: true, seed: a.seed });
    const bits: number[] = [];
    while (!run.s.result) { step(run, 2, null); bits.push(2); }
    t += bits.length * 17;
    const f = await api.finish(makeReport(a, encodeLog(bits)));
    expect(f).toMatchObject({ verified: true, stage: null, result: 'fail', endlessBest: 0, lives: 5, gotCoin: true });
    expect(f!.daily).toMatchObject({ day: '2026-12-08', best: f!.score, improved: true, place: 1, total: 1, late: false });
    expect(f!.missions?.day).toBe('2026-12-08');
    const s = await api.state();
    expect([s.endlessBest, s.lives]).toEqual([0, 5]);
    expect(await api.dailyStatus()).toEqual({ day: '2026-12-08', best: f!.score, place: 1, total: 1 });
    // 더 짧게 그만두면 오늘 최고는 그대로
    t += 1000;
    const g = await api.giveUp(makeReport(b, '2a'));
    expect(g!.daily).toMatchObject({ best: f!.score, improved: false });
  });
  it('확인된 판마다 미션에 더하고, 받은 코인이 해피코인에 들어간다 (하루 최대 50)', async () => {
    let t = Date.parse('2026-12-08T03:00:00Z');
    const api = createLocalApi(mem(), 'k', { now: () => t, all: true });
    let gained = 0, plays = 0;
    for (const b of BOT.slice(0, 8)) {
      const st = await api.start(b.n, 'rat');
      t += b.ticks * 17;
      const f = await api.finish(makeReport(st, b.log));
      expect(f!.verified).toBe(true);
      gained += f!.missions!.gained;
      plays++;
      expect(f!.siaCoins).toBe(plays + gained);
    }
    const m = await api.missions();
    expect(m.coins).toBe(gained);
    expect(gained).toBeLessThanOrEqual(50);
    // 하루 미션 셈은 서버 _mission_add 와 같은 addRun
    const loc = localDay(null, '2026-12-08');
    for (const b of BOT.slice(0, 8)) addRun(MISSIONS, loc, verifyRun({ stage: b.n, seed: 0 }, { log: b.log, rules: WALK_RULES }).stats);
    expect(loc.coins).toBe(gained);
  });
});
