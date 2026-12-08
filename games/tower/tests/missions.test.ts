// 하루 미션 (20261207085547_puzzle_missions_cleanup.sql · supabase/functions/_shared/missions.ts + _shared/tower/missions.ts)
import { readFileSync, readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  addRun, createMissionWatch, fnv, kstDay, localDay, MISSION_BONUS, MISSION_REWARD, missionConst, missionsOf, missionView, normalizeMissions,
  rowText, STAT_CAP,
} from '../../../supabase/functions/_shared/missions.ts';
import { MISSIONS, floorStats, liveStats } from '../../../supabase/functions/_shared/tower/missions.ts';
import { createLocalApi, type Store } from '../src/net/api';
import { newData, type TowerData } from '../src/game/progress';
import { Recorder, countEvents, startRun, verifyRun } from '../src/game/replay';
import { Bot } from './bot';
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

describe('시아의탑 미션 표 · 고르기', () => {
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
    expect(fnv('tower-mission:2026-12-07:0')).not.toBe(fnv('block-mission:2026-12-07:0'));
  });
  it('SQL _mission_const(\'tower\') = TS 표 (보상 · 통계 · 최댓값 통계 · 미션)', { timeout: 30_000 }, () => {
    // _mission_const 의 'tower' 줄은 공용 마이그레이션이 넣는다 — 줄이 생기면 TS 표와 같아야 한다 (없으면 서버는 미션을 세지 않는다)
    const body = lastDef('_mission_const');
    const m = body.match(/when 'tower' then '([^']+)'::jsonb/);
    if (m) expect(JSON.parse(m[1])).toEqual(missionConst(MISSIONS));
    else console.warn('_mission_const 에 tower 줄이 아직 없다 (공용 마이그레이션 대기)');
    expect(MISSION_REWARD).toBe(10);
    expect(MISSION_BONUS).toBe(20);
  });
});

describe('시아의탑 미션 셈 (테스트 모드 = 서버 _mission_add)', () => {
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


const memStore = (): Store => {
  const m = new Map<string, string>();
  return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => void m.set(k, v), removeItem: (k) => void m.delete(k) };
};
/** 봇이 한 층을 기록 (기기에서 하는 것과 같다) — 기기가 센 사건도 같이 */
function play(data: TowerData, seed: number) {
  const s = startRun(data, seed);
  const rec = new Recorder(s);
  const bot = new Bot({});
  bot.act = (_s, k, id) => rec.cmd(k, id);
  const seen = { hurt: 0, chest: 0, boss: 0 };
  while (!s.over && s.tick < 900 * 60) {
    rec.step(bot.decide(s));
    countEvents(seen, s.events);
    s.events.length = 0;
  }
  return { log: rec.log(), s, seen };
}

describe('시아의탑 층 통계 (다시 돌린 결과에서)', () => {
  it('floorStats: 깬 층 · 요괴 · 스킬 = 기기에서 센 것과 같다, save 는 세지 않는다', () => {
    const data = newData(1000);
    const p = play(data, 777);
    expect(p.s.over).toBe('clear');
    const v = verifyRun(JSON.parse(JSON.stringify(data)), 777, p.log, 'clear');
    expect(v.seen).toEqual(p.seen);
    const st = floorStats(v, 'clear')!;
    expect(st.floors).toBe(1);
    expect(st.kills).toBe(p.s.stats.kills);
    expect(st.kills).toBeGreaterThan(0);
    expect(st.flawless).toBe(p.seen.hurt === 0 ? 1 : 0);
    expect(floorStats(v, 'save')).toBeNull();
    expect(floorStats({ ...v, seen: { hurt: 0, chest: 1, boss: 1 } }, 'dead')).toMatchObject({ floors: 0, flawless: 0, chests: 1, bosses: 1 });
    // 판 중 알림 값은 끝 값을 넘지 않는다
    const live = liveStats(p.s, p.seen);
    for (const k of Object.keys(live) as (keyof typeof live)[]) expect(live[k]).toBeLessThanOrEqual(st[k]);
  });
  it('테스트 모드: 층이 끝난 기록만 미션에 더하고, 받은 보상은 해피코인에', async () => {
    const t = Date.parse('2026-12-07T03:00:00Z');
    const api = createLocalApi(memStore(), 'k', { now: () => t });
    await api.setLook({ sex: 'm', hair: 0, face: 0, outfit: 0 });
    const b = await api.begin();
    const { log } = play(b.data, b.run.seed);
    const r = (await api.finish(b.run, 'clear', log))!;
    expect(r.missions).not.toBeNull();
    expect(r.missions!.day).toBe('2026-12-07');
    const fl = r.missions!.list.find((m) => m.stat === 'floors');
    if (fl) expect(fl.have).toBe(1);
    expect(r.siaCoins).toBe(101 + r.missions!.gained);
    const today = await api.missions();
    expect(today.coins).toBe(r.missions!.coins);
    expect(today.list.map((m) => m.have)).toEqual(r.missions!.list.map((m) => m.have));
  }, 60_000);
});
