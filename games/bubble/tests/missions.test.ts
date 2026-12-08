// 하루 미션 (20261208070354_bubble_missions.sql · supabase/functions/_shared/missions.ts + _shared/bubble/missions.ts)
import { readFileSync, readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { kstDay, MISSION_BONUS, MISSION_REWARD, missionConst, missionsOf, normalizeMissions, rowText } from '../../../supabase/functions/_shared/missions.ts';
import { MISSIONS, MissionTally } from '../../../supabase/functions/_shared/bubble/missions.ts';
import { LogWriter, createGame, replayChunk, step, type GameEvent, type GameState } from '../src/rules.ts';
import { botInput, newBotMemo } from '../src/bot.ts';
import { normalizeChunk } from '../src/net/api.ts';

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
const constRow = lastDef('_mission_const').match(/when 'bubble' then '([^']+)'::jsonb/);

describe('시아보글 미션 표 · 고르기', () => {
  it('단계마다 5개 이상, id 가 겹치지 않고 글이 있다, 같은 통계는 단계가 오를수록 목표가 크다', () => {
    const pool = MISSIONS.pool;
    for (const t of [0, 1, 2]) expect(pool.filter(m => m.tier === t).length).toBeGreaterThanOrEqual(5);
    expect(new Set(pool.map(m => m.id)).size).toBe(pool.length);
    for (const m of pool) {
      expect(MISSIONS.stats).toContain(m.stat);
      expect(rowText(MISSIONS, m)).toMatch(/\d/);
    }
    for (const s of MISSIONS.stats) {
      const by = [0, 1, 2].map(t => pool.filter(m => m.stat === s && m.tier === t).map(m => m.need));
      for (let t = 1; t < 3; t++) for (const a of by[t]) for (let u = 0; u < t; u++) for (const b of by[u]) expect(a).toBeGreaterThan(b);
    }
  });
  it('90일이면 모든 미션이 한 번은 나온다', () => {
    const seen = new Set<string>();
    for (let i = 0; i < 90; i++) for (const m of missionsOf(MISSIONS, kstDay(DAY0 + i * 86_400_000))) seen.add(m.id);
    expect(seen.size).toBe(MISSIONS.pool.length);
  });
  it.skipIf(!constRow)("SQL _mission_const('bubble') = TS 표", () => {
    expect(JSON.parse(constRow![1])).toEqual(missionConst(MISSIONS));
    expect(MISSION_REWARD).toBe(10);
    expect(MISSION_BONUS).toBe(20);
  });
  it('bubble_finish_verified 의 마지막 정의가 p_stats 를 사람마다 _mission_add(\'bubble\') 로 더한다', () => {
    const body = lastDef('bubble_finish_verified');
    expect(body).toMatch(/p_stats jsonb default null/);
    expect(body).toMatch(/_mission_add\('bubble', users\[i\]/);
    expect(body).toMatch(/_mission_const\('bubble'\) is not null/);
    expect(body).toMatch(/'missions', mis->0/);
    const fn = readFileSync(new URL('../../../supabase/functions/bubble-finish/index.ts', import.meta.url), 'utf8');
    expect(fn).toMatch(/p_stats: tally\.stats/);
  });
});

/** 봇 둘이서 조금 돌린 기록 */
function botRun(players: number, ticks: number) {
  const chars = players === 2 ? ['rat', 'ox'] : ['rat'];
  const s = createGame({ seed: 77, startRegion: 1, players: chars.map(character => ({ character })) });
  const memos = chars.map(() => newBotMemo());
  const w = new LogWriter();
  const live = new MissionTally(players);
  while (s.phase !== 'over' && s.phase !== 'ending' && s.tick < ticks) {
    const inp = chars.map((_, p) => botInput(s, p, memos[p]));
    w.push(inp);
    step(s, inp);
    live.add(s);
  }
  return { chars, log: w.toString(), live, s };
}

describe('판 통계 (사건 세기)', () => {
  it('조각으로 나눠 다시 돌려 센 합 = 한 번에 센 것 (서버 조각마다 더하기)', () => {
    const { chars, log, live } = botRun(2, 4000);
    const s2 = createGame({ seed: 77, startRegion: 1, players: chars.map(character => ({ character })) });
    // 기록을 둘로 나눠 (틱 단위로) 다시 돌린다
    const runs = log.split(',');
    const half = Math.floor(runs.length / 2);
    const sum = new MissionTally(2);
    for (const part of [runs.slice(0, half).join(','), runs.slice(half).join(',')]) {
      const t = new MissionTally(2);
      replayChunk(s2, part, undefined, st => t.add(st));
      t.stats.forEach((o, i) => { for (const k of MISSIONS.stats) sum.stats[i][k] = k === 'chain' ? Math.max(sum.stats[i][k], o[k]) : sum.stats[i][k] + o[k]; });
    }
    expect(sum.stats).toEqual(live.stats);
  });
  it('사람이 한 일은 그 사람만, 라운드 · 대장은 목숨이 남은 사람만', () => {
    const s = createGame({ seed: 1, startRegion: 1, players: [{ character: 'rat' }, { character: 'ox' }] });
    const t = new MissionTally(2);
    const ev = (e: GameEvent) => t.addEvent(e, s);
    ev({ t: 'pop', p: 1, bubbles: 4, enemies: 3, score: 4000 });
    ev({ t: 'crossKill', p: 0, x: 0, y: 0 });
    ev({ t: 'letter', p: 0, letter: 2 });
    ev({ t: 'eat', p: 1, kind: 'food', value: 500 });
    s.players[1].mode = 'out';
    ev({ t: 'clear', round: 1 });
    ev({ t: 'bossDown', p: 0 });
    expect(t.stats[0]).toMatchObject({ kills: 1, pops: 0, letters: 1, eats: 0, rounds: 1, bosses: 1 });
    expect(t.stats[1]).toMatchObject({ kills: 3, pops: 4, chain: 3, eats: 1, rounds: 0, bosses: 0 });
    t.finish(s as GameState);
    expect(t.stats.map(o => o.runs)).toEqual([1, 1]);
  });
  it('normalizeChunk 가 missions 를 읽고 players 에는 넣지 않는다 (손님에게 가는 rec 는 그대로)', () => {
    const v = { day: '2026-12-08', list: [{ id: 'kills20', tier: 0, stat: 'kills', need: 20, have: 3, done: false }], bonus: false, coins: 0, gained: 0, newly: [] };
    const c = normalizeChunk({ seq: 1, players: [{ user: 'a', score: 1, missions: v }], missions: v });
    expect(c.missions).toEqual(normalizeMissions(MISSIONS, v));
    expect(Object.keys(c.players[0])).not.toContain('missions');
    expect(normalizeChunk({ seq: 1 }).missions).toBeNull();
  });
});
