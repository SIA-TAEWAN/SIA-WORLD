// 하루 미션 (20261207085547_puzzle_missions_cleanup.sql · supabase/functions/_shared/missions.ts + _shared/bls/missions.ts)
import { readFileSync, readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  addRun, createMissionWatch, fnv, kstDay, localDay, MISSION_BONUS, MISSION_REWARD, missionConst, missionsOf, missionView, normalizeMissions,
  rowText, STAT_CAP,
} from '../../../supabase/functions/_shared/missions.ts';
import { MISSIONS, runStats } from '../../../supabase/functions/_shared/bls/missions.ts';
import { createLocalApi, makeReport, type Store } from '../src/net/api.ts';
import { solve } from '../src/bot.ts';
import { LEVELS, parseLevel, parseMoves, verifyRun } from '../src/rules.ts';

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

describe('시아블럭스와이프 미션 표 · 고르기', () => {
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
    expect(fnv('bls-mission:2026-12-07:0')).not.toBe(fnv('block-mission:2026-12-07:0'));
  });
  it('SQL _mission_const(\'bls\') = TS 표 (보상 · 통계 · 최댓값 통계 · 미션)', { timeout: 30_000 }, () => {
    const body = lastDef('_mission_const');
    const m = body.match(/when 'bls' then '([^']+)'::jsonb/);
    expect(m, '_mission_const 에 bls 줄이 없다').toBeTruthy();
    expect(JSON.parse(m![1])).toEqual(missionConst(MISSIONS));
    expect(MISSION_REWARD).toBe(10);
    expect(MISSION_BONUS).toBe(20);
  });
});

describe('시아블럭스와이프 미션 셈 (테스트 모드 = 서버 _mission_add)', () => {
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

const solPath = (n: number) => solve(parseLevel(LEVELS[n - 1]))!.log;
describe('시아블럭스와이프 판 통계', () => {
  it('runStats: 깬 판 · 담은 솜뭉치 · 채운 구덩이 · 알뜰 · 기준 안 · 한 번에 가장 많이', () => {
    const lv = { par: 4 };
    expect(runStats(lv, { moves: 4, fluffs: 20, pits: 3, combo: 7 })).toEqual({ clears: 1, fluffs: 20, pits: 3, lean: 1, best: 1, combo: 7 });
    expect(runStats(lv, { moves: 6, fluffs: 20, pits: 3, combo: 5 })).toEqual({ clears: 1, fluffs: 20, pits: 3, lean: 1, best: 0, combo: 5 });
    expect(runStats(lv, { moves: 7, fluffs: 20, pits: 3, combo: 5 }).lean).toBe(0);
  });
  it('풀이기 답은 서버 검증을 통과하고 담은 솜뭉치 = 구덩이 숫자 합', () => {
    for (const n of [1, 2, 3, 10]) {
      const lv = LEVELS[n - 1];
      const path = solPath(n);
      const v = verifyRun(n, makeReport({ run: 'x', stage: n, test: false }, path), LEVELS);
      const st = runStats(lv, v);
      expect(st.clears).toBe(1);
      expect(v.moves).toBe(parseMoves(path)!.length);
      expect(st.best).toBe(v.moves <= lv.par ? 1 : 0);
      expect(v.fluffs).toBe(lv.pits.reduce((a, p) => a + p.n, 0));
      expect(v.pits).toBe(lv.pits.filter(p => p.n).length);
    }
  });
  it('테스트 모드: 깬 판만 세고 시험 판은 세지 않는다', async () => {
    const m = new Map<string, string>();
    const store: Store = { getItem: k => m.get(k) ?? null, setItem: (k, v) => void m.set(k, v), removeItem: k => void m.delete(k) };
    let t = Date.parse('2026-12-07T03:00:00Z');
    const api = createLocalApi(store, 'k', { now: () => t, admin: true });
    let coins = 0;
    for (const n of [1, 2]) {
      const s = await api.start();
      t += 600_000;
      const r = await api.finish(makeReport(s, solPath(n)));
      coins += r!.missions!.gained;
      const c = r!.missions!.list.find(x => x.stat === 'clears');
      if (c) expect(c.have).toBe(n);
    }
    const s = await api.start(5);
    t += 600_000;
    const r = await api.finish(makeReport(s, solPath(5)));
    expect(r!.test).toBe(true);
    expect(r!.missions ?? null).toBeNull();
    expect((await api.missions()).coins).toBe(coins);
  });
});
