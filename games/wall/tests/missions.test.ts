// 하루 미션 (20261207085547_puzzle_missions_cleanup.sql · supabase/functions/_shared/missions.ts + _shared/wall/missions.ts)
import { readFileSync, readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  addRun, createMissionWatch, fnv, kstDay, localDay, MISSION_BONUS, MISSION_REWARD, missionConst, missionsOf, missionView, normalizeMissions,
  rowText, STAT_CAP,
} from '../../../supabase/functions/_shared/missions.ts';
import { MISSIONS, gameStats, recordStats, type MissionStats } from '../../../supabase/functions/_shared/wall/missions.ts';
import { act, memoryStore, type Reply } from '../../../supabase/functions/_shared/wall/server.ts';
import { newGame, resign } from '../../../supabase/functions/_shared/wall/rules.ts';
import { aiRng, decide } from '../../../supabase/functions/_shared/wall/ai.ts';
import { createLocalApi, recordMissions } from '../src/net/api.ts';
import type { LocalMissions } from '../../../supabase/functions/_shared/missions.ts';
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

describe('시아벽바둑 미션 표 · 고르기', () => {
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
    expect(fnv('wall-mission:2026-12-07:0')).not.toBe(fnv('block-mission:2026-12-07:0'));
  });
  it('SQL _mission_const(\'wall\') = TS 표 (보상 · 통계 · 최댓값 통계 · 미션)', { timeout: 30_000 }, () => {
    // _mission_const 의 'wall' 줄은 공용 마이그레이션이 넣는다 — 줄이 생기면 TS 표와 같아야 한다 (없으면 서버는 미션을 세지 않는다)
    const body = lastDef('_mission_const');
    const m = body.match(/when 'wall' then '([^']+)'::jsonb/);
    if (m) expect(JSON.parse(m[1])).toEqual(missionConst(MISSIONS));
    else console.warn('_mission_const 에 wall 줄이 아직 없다 (공용 마이그레이션 대기)');
    expect(MISSION_REWARD).toBe(10);
    expect(MISSION_BONUS).toBe(20);
  });
});

describe('시아벽바둑 미션 셈 (테스트 모드 = 서버 _mission_add)', () => {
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


/** 둘이(또는 나와 AI) 끝까지 두는 판 */
async function playOut(store: ReturnType<typeof memoryStore>, id: string, users: [string, string | null], tick: (ms: number) => void) {
  let g = (await act(store, users[0], 'state', { id })).game!;
  let last: Reply | null = null;
  for (let i = 0; i < 300 && g.status === 'playing'; i++) {
    const s = g.state!;
    const who = users[s.turn];
    if (!who) break;
    const m = decide(s, s.turn, 'normal', aiRng(s))!;
    tick(1500);
    last = await act(store, who, 'move', { id, ply: s.ply, move: m });
    g = last.game!;
  }
  return { g, last };
}

describe('시아벽바둑 판 통계 (서버가 둔 판에서)', () => {
  it('gameStats: 판 · 승 · 칸 · 벽 · 부수기 · 어려움 승 · 한 판 칸', () => {
    let s = newGame({ breaker: true, first: 'host' }, 7);
    s = resign(s, 1);
    expect(s.phase).toBe('end');
    const st = gameStats({ kind: 'ai', level: 'hard', state: s }, 0)!;
    expect(st).toMatchObject({ games: 1, wins: 1, walls: 0, breaks: 0, hard: 1 });
    expect(st.best).toBe(st.cells);
    expect(gameStats({ kind: 'ai', level: 'normal', state: s }, 0)!.hard).toBe(0);
    expect(gameStats({ kind: 'pvp', level: null, state: s }, 1)!).toMatchObject({ games: 1, wins: 0, hard: 0 });
    expect(gameStats({ kind: 'pvp', level: null, state: newGame({ breaker: false, first: 'host' }, 1) }, 0)).toBeNull();
  });
  it('recordStats: 나가거나 시간을 3번 넘겨 진 사람 · AI 자리는 빼고', () => {
    const s = resign(newGame({ breaker: false, first: 'host' }, 3), 1);
    expect(Object.keys(recordStats({ kind: 'pvp', level: null, host: 'a', guest: 'b', state: s }))).toEqual(['a']);
    expect(Object.keys(recordStats({ kind: 'ai', level: 'normal', host: 'a', guest: null, state: s }))).toEqual(['a']);
    const lost = resign(newGame({ breaker: false, first: 'host' }, 3), 0);
    expect(recordStats({ kind: 'ai', level: 'normal', host: 'a', guest: null, state: lost })).toEqual({});
  });
  it('1:1 끝까지: 세운 벽 = 그 사람의 수, 칸 = 점수, 두 사람 모두 기록에 통계가 간다', async () => {
    let t = 1_000_000;
    const tick = (ms: number) => void (t += ms);
    const seen: Record<string, MissionStats> = {};
    const store = memoryStore(() => t, {}, (u, st) => { seen[u] = st; return u; });
    const id = (await act(store, 'a', 'create', { opts: { breaker: true, first: 'host' } })).game!.id;
    await act(store, 'b', 'join', { id });
    await act(store, 'a', 'start', { id });
    const { g, last } = await playOut(store, id, ['a', 'b'], tick);
    expect(g.status).toBe('done');
    const res = g.state!.result!;
    if (res.winner === null) return; // 무승부는 기록하지 않는다
    expect(last!.record).toMatchObject({ status: 'done', missions: { a: 'a', b: 'b' } });
    for (const [u, seat] of [['a', 0], ['b', 1]] as const) {
      expect(seen[u].cells).toBe(res.score[seat]);
      expect(seen[u].wins).toBe(res.winner === seat ? 1 : 0);
      expect(seen[u].walls).toBe(g.state!.log.filter((p) => p.s === seat && p.m.k === 'move').length);
    }
  });
  it('테스트 모드: AI 보통 판이 미션에 들어가고, 쉬움은 세지 않는다', async () => {
    let saved: LocalMissions | null = null;
    const api = createLocalApi('나', { load: () => saved, save: (m) => void (saved = JSON.parse(JSON.stringify(m))) });
    const easy = (await api.act('ai', { level: 'easy', opts: { first: 'host' } })).game!;
    await api.act('leave', { id: easy.id });
    expect((await api.missions()).list.every((m) => m.have === 0)).toBe(true);
    const g = (await api.act('ai', { level: 'normal', opts: { first: 'host' } })).game!;
    const r = await api.act('leave', { id: g.id });
    // 나가서 진 판: 기록(패)은 되지만 미션 · 해피코인은 없다
    expect(recordMissions(r.record, 'local')).toBeNull();
    expect((await api.missions()).list.every((m) => m.have === 0)).toBe(true);
    // 끝까지 둔 AI 보통 판은 센다
    let cur = (await api.act('ai', { level: 'normal', opts: { first: 'host' } })).game!;
    let rec: Reply['record'] = undefined;
    for (let i = 0; i < 200 && cur.status === 'playing'; i++) {
      const s = cur.state!;
      const m = decide(s, 0, 'normal', aiRng(s))!;
      const r = await api.act('move', { id: cur.id, ply: s.ply, move: m });
      cur = r.game!;
      rec = r.record ?? rec;
    }
    expect(cur.status).toBe('done');
    if (cur.state!.result!.winner === null) return;
    const v = recordMissions(rec, 'local')!;
    expect(v).not.toBeNull();
    expect(saved!.stats.games).toBe(1);
    expect(saved!.stats.wins).toBe(cur.state!.result!.winner === 0 ? 1 : 0);
    expect((await api.missions()).coins).toBe(v.coins);
  }, 30_000);
});
