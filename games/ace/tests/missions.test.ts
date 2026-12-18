// 시아에이스 하루 미션 · 오늘의 도전 (20261208033418_ace_daily_missions.sql · supabase/functions/_shared/missions.ts + _shared/ace/missions.ts)
import { readFileSync, readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  addRun, createMissionWatch, fnv, kstDay, localDay, MISSION_BONUS, MISSION_REWARD, missionConst, missionsOf, missionView, normalizeMissions,
  rowText, STAT_CAP,
} from '../../../supabase/functions/_shared/missions.ts';
import { DAILY_SHIPS, MISSIONS, MISSION_MIN_TICKS, dailyShip, missionStats } from '../../../supabase/functions/_shared/ace/missions.ts';
import { NO_INPUT } from '../src/game/sim';
import { SHIPS } from '../src/data/ships';
import { LogWriter, RunReplay, type RunInfo } from '../../../supabase/functions/_shared/ace/replay.ts';
import { VERIFY, createLocalApi, normalizeChunk, type Store } from '../src/net/api';
import { botPlay } from './bot';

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
const memStore = (): Store => { const m = new Map<string, string>(); return { getItem: k => m.get(k) ?? null, setItem: (k, v) => void m.set(k, v) }; };

describe('시아에이스 미션 표 · 고르기', () => {
  it('15개 (단계마다 5개), id 가 겹치지 않고 글이 있다', () => {
    const pool = MISSIONS.pool;
    expect(pool.length).toBe(15);
    for (const t of [0, 1, 2]) expect(pool.filter(m => m.tier === t).length).toBe(5);
    expect(new Set(pool.map(m => m.id)).size).toBe(pool.length);
    for (const m of pool) {
      expect(MISSIONS.stats).toContain(m.stat);
      expect(m.need).toBeGreaterThan(0);
      expect(rowText(MISSIONS, m)).toMatch(/\d/);
    }
    // 같은 통계 미션은 단계가 오를수록 목표가 크다
    for (const s of MISSIONS.stats) {
      const by = [0, 1, 2].map(t => pool.filter(m => m.stat === s && m.tier === t).map(m => m.need));
      for (let t = 1; t < 3; t++) for (let u = 0; u < t; u++) for (const a of by[t]) for (const b of by[u]) expect(a).toBeGreaterThan(b);
    }
  });
  it('같은 날은 같은 3개 (쉬움 · 보통 · 어려움), 날마다 바뀌고 게임마다 다르다', () => {
    const seen = new Set<string>();
    for (let i = 0; i < 120; i++) {
      const day = kstDay(DAY0 + i * 86_400_000);
      const a = missionsOf(MISSIONS, day);
      expect(a.map(m => m.tier)).toEqual([0, 1, 2]);
      expect(missionsOf(MISSIONS, day)).toEqual(a);
      for (const m of a) seen.add(m.id);
    }
    expect(seen.size).toBe(MISSIONS.pool.length);
    expect(fnv('ace-mission:2026-12-07:0')).not.toBe(fnv('swipe-mission:2026-12-07:0'));
  });
  // _mission_const 는 공용 마이그레이션(20261208034706_daily_missions_shared.sql)이 정의한다: 'ace' 줄은 TS 표와 같아야 한다
  it("SQL _mission_const('ace') = TS 표 (보상 · 통계 · 최댓값 통계 · 미션)", { timeout: 30_000 }, () => {
    const m = lastDef('_mission_const').match(/when 'ace' then '([^']+)'::jsonb/);
    expect(m, "_mission_const 에 'ace' 줄").toBeTruthy();
    expect(JSON.parse(m![1])).toEqual(missionConst(MISSIONS));
    expect(MISSION_REWARD).toBe(10);
    expect(MISSION_BONUS).toBe(20);
  });
});

describe('시아에이스 미션 셈 (테스트 모드 = 서버 _mission_add)', () => {
  it('하루 최대 50 (10 × 3 + 보너스 20), 두 번 주지 않는다', () => {
    const m = localDay(null, '2026-12-07');
    const big = Object.fromEntries(MISSIONS.stats.map(k => [k, 1e7]));
    const a = addRun(MISSIONS, m, big);
    expect(a.gain).toBe(50);
    expect(a.view.newly.length).toBe(3);
    expect(addRun(MISSIONS, m, big).gain).toBe(0);
    expect(m.coins).toBe(50);
  });
  it('통계는 0 ~ 1e9 정수, score 는 하루 중 가장 큰 값', () => {
    const m = localDay(null, '2026-12-07');
    addRun(MISSIONS, m, { kills: -5, total: 'x' } as never);
    for (const v of Object.values(m.stats)) expect(v).toBe(0);
    addRun(MISSIONS, m, { kills: 1e15, score: 500, total: 500 });
    addRun(MISSIONS, m, { score: 300, total: 300 });
    expect(m.stats.kills).toBe(STAT_CAP);
    expect(m.stats.score).toBe(500);
    expect(m.stats.total).toBe(800);
  });
  it('서버 답 모양 고르기 (normalizeMissions · normalizeChunk)', () => {
    const v = missionView(MISSIONS, '2026-12-07', {}, [], false, 0, 0, []);
    expect(normalizeMissions(MISSIONS, JSON.parse(JSON.stringify(v)))).toEqual(v);
    const c = normalizeChunk({ seq: 2, final: true, missions: v, daily: { day: '2026-12-07', best: 10, place: 1, total: 3, improved: true, late: false } });
    expect(c.missions).toEqual(v);
    expect(c.daily).toEqual({ day: '2026-12-07', best: 10, place: 1, total: 3, improved: true, late: false });
    expect(normalizeChunk({}).daily).toBeNull();
    expect(normalizeChunk({}).missions).toBeNull();
  });
  it('판 중 알림은 미션마다 한 번', () => {
    const day = '2026-12-07';
    const list = missionsOf(MISSIONS, day);
    const told: string[] = [];
    const w = createMissionWatch(MISSIONS, missionView(MISSIONS, day, {}, [list[0].id], false, 10, 0, []), m => told.push(m.id));
    const big = Object.fromEntries(MISSIONS.stats.map(k => [k, 1e7]));
    w.update(big); w.update(big);
    expect(told).toEqual([list[1].id, list[2].id]);
  });
});

describe('판 통계 (다시 돌린 결과)', () => {
  it('아케이드: 스테이지를 이어도 보스 · 깬 수가 쌓이고, 조각을 JSON 으로 넘겨도 같다', { timeout: 120_000 }, () => {
    const info: RunInfo = { mode: 'arcade', seed: 7, ship: 'rat', difficulty: 'normal', firstStage: 1 };
    const bot = botPlay(info, { maxTicks: 60 * 60 * 12, untilStage: 2, every: 8, useContinue: true });
    const live = bot.live.result();
    expect(live.cleared).toBe(2);
    expect(live.clears).toBe(2);
    expect(live.bosses).toBe(2);
    let state = null;
    for (const c of bot.chunks) {
      const r = RunReplay.fromJSON(info, state);
      r.feed(c);
      state = JSON.parse(JSON.stringify(r.toJSON()));
    }
    const res = RunReplay.fromJSON(info, state).result();
    expect(res).toEqual(live);
    const st = missionStats(res);
    expect(st).toEqual({ runs: 1, kills: res.kills, bosses: 2, clears: 2, total: res.score, score: res.score, time: res.seconds });
  });
  it('싸우는 중이면 runs 0, 끝없는 모드는 끝나면 runs 1', () => {
    // 가만히 있으면 9초쯤에 떨어져 미션 최소 시간(MISSION_MIN_TICKS)이 안 되므로 그때까지는 봇이 피한다
    const r = botPlay({ mode: 'endless', seed: 3, ship: 'dragon', difficulty: 'normal', firstStage: 1 }, { maxTicks: MISSION_MIN_TICKS + 60 }).live;
    expect(r.canStep).toBe(true);
    expect(missionStats(r.result()).runs).toBe(0);
    while (r.canStep) r.step(NO_INPUT);
    expect(r.ticks).toBeGreaterThanOrEqual(MISSION_MIN_TICKS);
    const st = missionStats(r.result());
    expect(st.runs).toBe(1);
    expect(st.clears).toBe(0);
    expect(st.time).toBe(r.result().seconds);
  });
  it('입력 없이 끝낸 0틱 판 · 해피코인 최소 시간보다 짧은 판은 미션에 세지 않는다 (판 수도 0)', () => {
    expect(MISSION_MIN_TICKS).toBe(VERIFY.coinMinSec * 60);
    const info: RunInfo = { mode: 'endless', seed: 3, ship: 'dragon', difficulty: 'normal', firstStage: 1 };
    // 0틱: 기록 '' · final (sim 이 없어 playing = false)
    const zero = new RunReplay(info);
    zero.feed('');
    const z = zero.result();
    expect(z.playing).toBe(false);
    expect(z.ticks).toBe(0);
    const none = { runs: 0, kills: 0, bosses: 0, clears: 0, total: 0, score: 0, time: 0 };
    expect(missionStats(z)).toEqual(none);
    // 한계 바로 아래 / 바로 위 (판이 끝났다고 치고)
    const base = { playing: false, kills: 12, bosses: 0, clears: 0, score: 3000, seconds: 20 };
    expect(missionStats({ ...base, ticks: MISSION_MIN_TICKS - 1 })).toEqual(none);
    expect(missionStats({ ...base, ticks: MISSION_MIN_TICKS })).toEqual({ runs: 1, kills: 12, bosses: 0, clears: 0, total: 3000, score: 3000, time: 20 });
  });
  it('이 필드가 없던 옛 상태(ace_runs.state)도 이어 돌린다 (0 부터)', () => {
    const info: RunInfo = { mode: 'endless', seed: 3, ship: 'dragon', difficulty: 'normal', firstStage: 1 };
    const r = new RunReplay(info);
    for (let i = 0; i < 60; i++) r.step(NO_INPUT);
    const j = r.toJSON() as unknown as Record<string, unknown>;
    delete j.bosses; delete j.clears;
    const back = RunReplay.fromJSON(info, j as never);
    expect(back.result().bosses).toBe(0);
    expect(back.result().clears).toBe(0);
  });
});

describe('오늘의 도전', () => {
  it('그날의 기체 = shared/daily.js dailyPick(목록, "ace", 날짜) · 고양이호 없음 · SQL 과 같은 목록', () => {
    expect(DAILY_SHIPS.length).toBe(12);
    expect(DAILY_SHIPS).not.toContain('cat');
    for (const id of DAILY_SHIPS) expect(SHIPS[id]).toBeTruthy();
    // shared/daily.js dailySeed('ace', day, 'pick') 와 같은 셈
    const pick = (day: string) => { let h = 0x811c9dc5; for (const ch of `ace:${day}:pick`) { h ^= ch.charCodeAt(0); h = Math.imul(h, 0x01000193) >>> 0; } return DAILY_SHIPS[h % DAILY_SHIPS.length]; };
    const seen = new Set<string>();
    for (let i = 0; i < 60; i++) { const day = kstDay(DAY0 + i * 86_400_000); expect(dailyShip(day)).toBe(pick(day)); seen.add(dailyShip(day)); }
    expect(seen.size).toBeGreaterThan(6);
    const sql = lastDef('_ace_daily_ship');
    expect(sql.match(/array\[([^\]]+)\]/)![1].split(',').map(s => s.trim().replace(/'/g, ''))).toEqual([...DAILY_SHIPS]);
    expect(sql).toContain("_block_fnv('ace:' || to_char(p_day, 'YYYY-MM-DD') || ':pick') % 12");
  });
  it('SQL: 오늘의 판은 끝없는 모드 · 보통 · 그날 씨앗, 판 끝에 _daily_record · _mission_add', () => {
    const start = lastDef('ace_daily_start');
    expect(start).toMatch(/_require_open\('ace'\)/);
    expect(start).toMatch(/values \(me, 'endless', 'normal', sh, 1, 1, sd, public\._ace_rules\(\), d\)/);
    expect(start).toMatch(/_daily_seed\('ace'/);
    const fin = lastDef('ace_finish_verified');
    expect(fin).toMatch(/p_stats jsonb default null/);
    expect(fin).toMatch(/_daily_record\(p_user, 'ace'/);
    expect(fin).toMatch(/_mission_add\('ace'/);
  });
  it('테스트 모드: 하루에 몇 번이든, 그날 최고 점수 · 모드 기록은 그대로 · 미션 · 해피코인', async () => {
    let t = Date.parse('2026-12-07T03:00:00Z');
    const api = createLocalApi(memStore(), 'k', () => t);
    const today = await api.dailyToday();
    expect(today).toEqual({ day: '2026-12-07', ship: dailyShip('2026-12-07'), best: null, place: null, total: 0 });
    const before = (await api.state()).siaCoins;
    const scores: number[] = [];
    for (let i = 0; i < 2; i++) {
      // 오늘의 도전은 끝없는 모드가 잠겨 있어도 (스테이지 6 전) 할 수 있다
      const d = await api.dailyStart();
      expect(d.ship).toBe(today.ship);
      const info: RunInfo = { mode: 'endless', seed: d.seed, ship: d.ship, difficulty: 'normal', firstStage: 1 };
      // 판마다 다른 길이 (오래 버틴 판이 점수가 높다). 미션 · 해피코인 최소 시간(MISSION_MIN_TICKS)을 넘기도록 봇이 버티다가 손을 놓는다
      const bot = botPlay(info, { maxTicks: MISSION_MIN_TICKS + 60 + i * 300 });
      expect(bot.chunks).toHaveLength(1);
      const r = bot.live, w = new LogWriter();
      while (r.canStep && r.ticks < 60 * 60 * 3) { r.step(NO_INPUT); w.push(NO_INPUT); }
      t += r.ticks / 60 * 1000 + 1000;
      await api.chunk(d.run, 0, bot.chunks[0], false);
      const a = await api.chunk(d.run, 1, w.take().log, true);
      scores.push(r.result().score);
      expect(a.daily?.day).toBe('2026-12-07');
      expect(a.daily?.best).toBe(Math.max(...scores));
      expect(a.missions?.list.find(m => m.stat === 'runs')?.have ?? i + 1).toBe(i + 1);
      expect(a.best).toBe(0);
    }
    const s = await api.state();
    expect(s.endlessBest).toBe(0);
    expect(s.siaCoins - before).toBeGreaterThanOrEqual(2);
    expect((await api.dailyToday()).best).toBe(Math.max(...scores));
    // 날이 바뀌면 새 기체 · 기록 없음
    t += 86_400_000;
    expect((await api.dailyToday()).best).toBeNull();
    expect((await api.missions()).day).toBe('2026-12-08');
  });
});
