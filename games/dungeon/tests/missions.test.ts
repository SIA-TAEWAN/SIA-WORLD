// 하루 미션 (20261208070359_dungeon_missions.sql · supabase/functions/_shared/missions.ts + _shared/dungeon/missions.ts)
import { readFileSync, readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { kstDay, MISSION_BONUS, MISSION_REWARD, missionConst, missionsOf, normalizeMissions, rowText } from '../../../supabase/functions/_shared/missions.ts';
import { MISSIONS, MissionTally } from '../../../supabase/functions/_shared/dungeon/missions.ts';
import { newRunState, replayChunk } from '../../../supabase/functions/_shared/dungeon/server.ts';
import { createGame, replayInto, type ClassId, type GameEvent } from '../src/rules.ts';
import { answerMissions, normalizeChunk } from '../src/net/api.ts';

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
const constRow = lastDef('_mission_const').match(/when 'dungeon' then '([^']+)'::jsonb/);
const GOLDEN = JSON.parse(readFileSync(new URL('./fixtures/golden.json', import.meta.url), 'utf8')) as { runs: { seed: number; classes: ClassId[]; log: string; cmds: string }[] };

describe('시아던전 미션 표 · 고르기', () => {
  it('15개 (단계마다 5개), id 가 겹치지 않고 글이 있다, 같은 통계는 단계가 오를수록 목표가 크다', () => {
    const pool = MISSIONS.pool;
    expect(pool.length).toBe(15);
    for (const t of [0, 1, 2]) expect(pool.filter(m => m.tier === t).length).toBe(5);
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
  it.skipIf(!constRow)("SQL _mission_const('dungeon') = TS 표", () => {
    expect(JSON.parse(constRow![1])).toEqual(missionConst(MISSIONS));
    expect(MISSION_REWARD).toBe(10);
    expect(MISSION_BONUS).toBe(20);
  });
  it('dungeon_finish_verified 의 마지막 정의가 p_stats 를 사람마다 더하고 관리자 모드 판은 빼고 missions 를 돌려준다', () => {
    const body = lastDef('dungeon_finish_verified');
    expect(body).toMatch(/p_stats jsonb default null/);
    expect(body).toMatch(/_mission_add\('dungeon', u, st\)/);
    expect(body).toMatch(/mis_on and not coalesce\(r\.admin, false\)/);
    expect(body).toMatch(/'missions', host_mis/);
    const fn = readFileSync(new URL('../../../supabase/functions/dungeon-finish/index.ts', import.meta.url), 'utf8');
    expect(fn).toMatch(/p_stats: tally\.stats/);
  });
});

describe('판 통계 (사건 세기)', () => {
  it('봇 기록 (둘이): 조각 둘로 다시 돌려 센 합 = 한 번에 센 것, 장 깸 · 대장은 두 사람 모두', () => {
    const r = GOLDEN.runs.find(x => x.classes.length === 2)!;
    const once = new MissionTally(2);
    const s1 = createGame({ seed: r.seed, players: r.classes.map(cls => ({ cls })) });
    replayInto(s1, r.log, r.cmds, st => once.add(st));
    expect(once.stats[0].chapters).toBeGreaterThan(0);
    expect(once.stats[0].chapters).toBe(once.stats[1].chapters);
    expect(once.stats[0].bosses).toBe(once.stats[1].bosses);
    expect(once.stats[0].kills + once.stats[1].kills).toBeGreaterThan(20);
    // 기록 · 명령을 틱으로 나눠 (명령은 절대 틱) 서버 조각처럼
    const segs = r.log.split(',');
    const half = Math.floor(segs.length / 2);
    const firstTicks = segs.slice(0, half).reduce((a, p) => a + parseInt(p.slice(p.indexOf(':') + 1), 36), 0);
    const cmds = r.cmds ? r.cmds.split(';') : [];
    const cut = (c: string) => parseInt(c.slice(0, c.indexOf('.')), 36) < firstTicks;
    const s2 = newRunState(r.seed, r.classes);
    const sum = new MissionTally(2);
    for (const [log, cm] of [[segs.slice(0, half).join(','), cmds.filter(cut).join(';')], [segs.slice(half).join(','), cmds.filter(c => !cut(c)).join(';')]]) {
      const t = new MissionTally(2);
      replayChunk(s2, log, cm, st => t.add(st));
      t.stats.forEach((o, i) => { for (const k of MISSIONS.stats) sum.stats[i][k] += o[k]; });
    }
    expect(sum.stats).toEqual(once.stats);
  });
  it('나간 사람(gone)은 세지 않는다 · 끝나면 판 수 1', () => {
    const s = createGame({ seed: 1, players: [{ cls: 'knight' }, { cls: 'mage' }] });
    const t = new MissionTally(2);
    const ev = (e: GameEvent) => t.addEvent(e, s);
    ev({ t: 'kill', p: 1, e: 1, kind: 'goblin' } as GameEvent);
    ev({ t: 'hit', p: 0, e: 1, dmg: 12, x: 0, y: 0, z: 0, down: false, kind: 'swing' });
    ev({ t: 'levelUp', p: 0, lv: 2 });
    s.players[1].mode = 'gone';
    ev({ t: 'clear' });
    ev({ t: 'kill', p: 1, e: 2, kind: 'goblin' } as GameEvent);
    t.finish(s);
    expect(t.stats[0]).toMatchObject({ runs: 1, kills: 0, damage: 12, levels: 1, chapters: 1 });
    expect(t.stats[1]).toMatchObject({ runs: 0, kills: 1, chapters: 0 });
  });
  it('조각 답의 미션은 answerMissions 로만 (방장이 손님에게 전하는 답 모양은 그대로)', () => {
    const v = { day: '2026-12-08', list: [{ id: 'kills30', tier: 0, stat: 'kills', need: 30, have: 3, done: false }], bonus: false, coins: 0, gained: 0, newly: [] };
    const a = normalizeChunk({ seq: 1, players: [{ user: 'a', missions: v }], missions: v });
    expect(answerMissions(a)).toEqual(normalizeMissions(MISSIONS, v));
    expect(JSON.stringify(a)).not.toContain('kills30');
    expect(answerMissions(normalizeChunk({ seq: 1 }))).toBeNull();
  });
});
