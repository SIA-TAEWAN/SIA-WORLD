// 하루 미션 (20261207072210_puzzle_missions_cleanup.sql · supabase/functions/_shared/missions.ts + _shared/pang/missions.ts)
import { readFileSync, readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  addRun, createMissionWatch, fnv, kstDay, localDay, MISSION_BONUS, MISSION_REWARD, missionConst, missionsOf, missionView, normalizeMissions,
  rowText, STAT_CAP,
} from '../../../supabase/functions/_shared/missions.ts';
import { addClear, emptyPlay, MISSIONS, runStats } from '../../../supabase/functions/_shared/pang/missions.ts';
import * as E from '../../../supabase/functions/_shared/pang/engine.ts';
import { verifyRun } from '../../../supabase/functions/_shared/pang/verify.ts';
import { LEVELS } from '../../../supabase/functions/_shared/pang/levels.ts';
import { createLocalApi } from '../src/net/api';
import { autoplay } from './autoplay';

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

describe('시아팡팡 미션 표 · 고르기', () => {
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
    expect(fnv('pang-mission:2026-12-07:0')).not.toBe(fnv('block-mission:2026-12-07:0'));
  });
  it('SQL _mission_const(\'pang\') = TS 표 (보상 · 통계 · 최댓값 통계 · 미션)', { timeout: 30_000 }, () => {
    const body = lastDef('_mission_const');
    const m = body.match(/when 'pang' then '([^']+)'::jsonb/);
    expect(m, '_mission_const 에 pang 줄이 없다').toBeTruthy();
    expect(JSON.parse(m![1])).toEqual(missionConst(MISSIONS));
    expect(MISSION_REWARD).toBe(10);
    expect(MISSION_BONUS).toBe(20);
  });
});

describe('시아팡팡 미션 셈 (테스트 모드 = 서버 _mission_add)', () => {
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

describe('시아팡팡 판 통계', () => {
  it('다시 돌린 통계 (verifyRun.stats) — 강화 정령 · 장애물 · 콤보가 쌓이고, 목표를 이룬 뒤(보너스)는 세지 않는다', () => {
    let any = 0;
    for (const stage of [1, 5, 12, 25, 40]) {
      const p = autoplay(LEVELS[stage - 1], 7, 0, 1);
      const v = verifyRun(stage, 7, p.log);
      expect(v.stats).toEqual({ specials: expect.any(Number), orbs: expect.any(Number), breaks: expect.any(Number), combo: expect.any(Number) });
      expect(v.stats.combo).toBeGreaterThanOrEqual(1);
      expect(v.stats.orbs).toBeLessThanOrEqual(v.stats.specials);
      any += v.stats.specials + v.stats.breaks;
      // 같은 기록은 같은 통계
      expect(verifyRun(stage, 7, p.log).stats).toEqual(v.stats);
    }
    expect(any).toBeGreaterThan(0);
  });
  it('addClear 는 play 중인 이벤트만 센다', () => {
    const G = E.createGame(LEVELS[0], 1);
    const s = emptyPlay();
    const ev = { created: [{ sp: 'orb' }, { sp: 'row' }], combo: 4, boxHits: [[0, 0]], iceHits: [[1, 1], [2, 2]], vines: [], locks: [], fogs: [], nuts: [], bombs: [] } as never;
    addClear(s, ev, G);
    expect(s).toEqual({ specials: 2, orbs: 1, breaks: 3, combo: 4 });
    addClear(s, ev, { ...G, state: 'bonus' } as never);
    expect(s).toEqual({ specials: 2, orbs: 1, breaks: 3, combo: 4 });
  });
  it('runStats = SQL pang_finish_verified 의 셈 (판 · 깬 판 · 별 · 별 3개 · 처음 깬 스테이지)', () => {
    const p = { specials: 3, orbs: 1, breaks: 9, combo: 5 };
    expect(runStats(p, { stars: 3, fresh: true })).toEqual({ runs: 1, clears: 1, stars: 3, star3: 1, fresh: 1, ...p });
    expect(runStats(p, { stars: 0, fresh: true })).toEqual({ runs: 1, clears: 0, stars: 0, star3: 0, fresh: 0, ...p });
    expect(runStats(p, { stars: 2, fresh: false }, false)).toMatchObject({ runs: 0, clears: 1, star3: 0, fresh: 0 });
  });
  it('테스트 모드: 판마다 미션 진행이 쌓이고 받은 코인이 시아코인에 들어간다', async () => {
    const m = new Map<string, string>();
    let t = Date.parse('2026-12-07T03:00:00Z');
    const api = createLocalApi({ getItem: k => m.get(k) ?? null, setItem: (k, v) => void m.set(k, v) }, 'k', () => t, true);
    const before = (await api.state()).siaCoins;
    const day = kstDay(t);
    expect((await api.missions()).day).toBe(day);
    let coins = 0, runs = 0;
    for (const stage of [1, 2, 3]) {
      const s = await api.start(stage);
      const p = autoplay(LEVELS[stage - 1], s.seed, 0, 1);
      t += 600_000;
      const r = await api.finish(s.run, stage, { log: p.log, won: p.won, score: p.score });
      runs++;
      expect(r.missions?.day).toBe(day);
      coins += r.missions!.gained;
      const rr = r.missions!.list.find(x => x.stat === 'runs');
      if (rr) expect(rr.have).toBe(runs);
    }
    const st = await api.state();
    expect(st.siaCoins).toBe(before + 3 + coins);
    expect((await api.missions()).coins).toBe(coins);
  });
});
