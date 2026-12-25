// 하루 미션 (20261207085547_puzzle_missions_cleanup.sql 틀 · supabase/functions/_shared/missions.ts + _shared/siege/missions.ts)
import { readFileSync, readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  addRun, fnv, kstDay, localDay, MISSION_BONUS, MISSION_REWARD, missionConst, missionsOf, missionView, normalizeMissions, rowText,
} from '../../../supabase/functions/_shared/missions.ts';
import { MISSIONS, missionStats } from '../../../supabase/functions/_shared/siege/missions.ts';
import { createLocalApi } from '../src/net/api.ts';
import { replay, resultOf } from '../src/rules.ts';
import { aiMatch, D0, D1 } from './helpers.ts';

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

describe('시아공성전 미션 표 · 고르기', () => {
  it('12~15개, 단계마다 3개 이상, id 가 겹치지 않고 글이 있다, 같은 통계는 단계가 오를수록 목표가 크다', () => {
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
    for (const s of MISSIONS.stats) {
      const by = [0, 1, 2].map((t) => pool.filter((m) => m.stat === s && m.tier === t).map((m) => m.need));
      for (let t = 1; t < 3; t++) for (const a of by[t]) for (let u = 0; u < t; u++) for (const b of by[u]) expect(a).toBeGreaterThan(b);
    }
  });
  it('같은 날은 같은 3개, 90일이면 모든 미션이 나오고 게임마다 다르다', () => {
    const seen = new Set<string>();
    for (let i = 0; i < 90; i++) {
      const day = kstDay(DAY0 + i * 86_400_000);
      const a = missionsOf(MISSIONS, day);
      expect(a.map((m) => m.tier)).toEqual([0, 1, 2]);
      for (const m of a) seen.add(m.id);
    }
    expect(seen.size).toBe(MISSIONS.pool.length);
    expect(fnv('siege-mission:2026-12-07:0')).not.toBe(fnv('war-mission:2026-12-07:0'));
  });
  // _mission_const('siege') 줄은 여러 게임을 묶은 다른 마이그레이션에서 온다 — 들어온 뒤부터 확인
  it.skipIf(!lastDef('_mission_const').includes("when 'siege'"))("SQL _mission_const('siege') = TS 표", () => {
    const m = lastDef('_mission_const').match(/when 'siege' then '([^']+)'::jsonb/);
    expect(JSON.parse(m![1])).toEqual(missionConst(MISSIONS));
    expect(MISSION_REWARD).toBe(10);
    expect(MISSION_BONUS).toBe(20);
  });
  it('최신 siege_finish_verified · _siege_pvp_record 가 미션을 더하고(표가 있을 때만) missions 를 돌려준다', () => {
    const solo = lastDef('siege_finish_verified');
    expect(solo).toContain("_mission_add('siege'");
    expect(solo).toContain("_mission_const('siege') is not null");
    expect(solo).toContain("'missions', v_mis");
    expect(solo).toContain('p_stats jsonb default null');
    expect(solo).toMatch(/if not quick and[^\n]*_mission_const/);
    // 1:1 은 판이 기록될 때(_siege_pvp_record) 두 사람에게 한 번, 보고한 사람 몫을 siege_pvp_report_verified 가 돌려준다
    const rec = lastDef('_siege_pvp_record');
    expect(rec).toContain("_mission_add('siege', m.host");
    expect(rec).toContain("_mission_add('siege', m.guest");
    expect(rec).toContain("_mission_const('siege') is not null");
    const rep = lastDef('siege_pvp_report_verified');
    expect(rep).toContain('p_stats jsonb default null');
    expect(rep).toContain("'missions', v_mis");
  });
});

describe('시아공성전 판 통계 (missionStats)', () => {
  it('혼자하기: 다시 돌린 결과의 0편 처치 · 소환 · 성 피해, 이기면 별, 보스', () => {
    const { sim, log } = aiMatch({ mode: 'solo', seed: 7, stage: '1-3', decks: [D0, []] }, ['easy', null]);
    const r = resultOf(sim);
    const out = replay({ mode: 'solo', seed: 7, stage: '1-3', decks: [D0, []] }, log);
    const st = missionStats(out, 0, 'solo');
    const sum = (k: 'kills' | 'summons' | 'dmgCastle') => Object.values(r.heroes[0]).reduce((a, h) => a + h[k], 0);
    expect(st).toEqual({
      runs: 1, wins: r.winner === 0 ? 1 : 0, stars: r.winner === 0 ? r.stars : 0,
      kills: sum('kills'), summons: sum('summons'), castle: sum('dmgCastle'), bosses: r.bossKilled ? 1 : 0,
    });
    expect(st.summons).toBeGreaterThan(0);
  });
  it('1:1: 편마다 따로, 별 · 보스는 0, 이긴 편만 wins', () => {
    const { sim } = aiMatch({ mode: 'pvp', seed: 3, decks: [D0, D1] }, ['normal', 'normal']);
    const r = resultOf(sim);
    const a = missionStats(r, 0, 'pvp'), b = missionStats(r, 1, 'pvp');
    expect(a.runs + b.runs).toBe(2);
    expect(a.wins + b.wins).toBe(r.winner === -1 ? 0 : 1);
    expect(a.stars + b.stars + a.bosses + b.bosses).toBe(0);
  });
  it('30초 안에 누가 그만둔 판은 모두 0 (그 뒤에 그만두면 센다)', () => {
    const base = { winner: 1 as const, stars: 0, heroes: [{ rat: { dmgUnits: 9, dmgCastle: 5, kills: 2, summons: 1 } }, {}] as never, bossKilled: false };
    const z = missionStats({ ...base, ticks: 300, quitBy: 0 }, 0, 'solo');
    expect(Object.values(z).every((v) => v === 0)).toBe(true);
    expect(Object.values(missionStats({ ...base, ticks: 300, quitBy: 0 }, 1, 'pvp')).every((v) => v === 0)).toBe(true);
    expect(missionStats({ ...base, ticks: 700, quitBy: 0 }, 0, 'solo')).toMatchObject({ runs: 1, kills: 2, summons: 1, castle: 5 });
  });
});

describe('테스트 모드 (서버 _mission_add 와 같은 셈)', () => {
  it('하루 최대 50, 두 번 주지 않는다', () => {
    const m = localDay(null, '2026-12-08');
    const big = Object.fromEntries(MISSIONS.stats.map((k) => [k, 1e6]));
    expect(addRun(MISSIONS, m, big).gain).toBe(50);
    expect(addRun(MISSIONS, m, big).gain).toBe(0);
  });
  it('서버 답 모양 고르기 (normalizeMissions)', () => {
    const v = missionView(MISSIONS, '2026-12-08', {}, [], false, 0, 0, []);
    expect(normalizeMissions(MISSIONS, JSON.parse(JSON.stringify(v)))).toEqual(v);
    expect(normalizeMissions(MISSIONS, null)).toBeNull();
  });
  it('?local=1 혼자하기 끝 → 판 수가 오늘 진행에 더해진다', async () => {
    const mem = new Map<string, string>();
    const store = {
      getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => void mem.set(k, v), removeItem: (k: string) => void mem.delete(k),
    } as unknown as Storage;
    const api = createLocalApi(store, { reset: true });
    const s = await api.start('1-1', D0);
    const { log } = aiMatch({ mode: 'solo', seed: s.seed, stage: '1-1', decks: [D0, []], levels: s.levels, upgrades: s.upgrades }, ['easy', null]);
    const fin = await api.finishSolo(s.run, log);
    expect(fin?.missions).toBeTruthy();
    const today = await api.missions();
    const runs = today.list.find((m) => m.stat === 'runs');
    if (runs) expect(runs.have).toBe(1);
    expect(today.coins).toBe(fin!.missions!.coins);
  });
});
