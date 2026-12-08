// 하루 미션 (20261208033041_card_missions.sql · supabase/functions/_shared/missions.ts + _shared/card/missions.ts)
import { readFileSync, readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { kstDay, MISSION_BONUS, MISSION_REWARD, missionConst, missionsOf, rowText, createMissionWatch } from '../../../supabase/functions/_shared/missions.ts';
import { createCounter, emptyRunStats, MISSIONS, since, STAT_KEYS, type MissionStats } from '../../../supabase/functions/_shared/card/missions.ts';
import { countRun } from '../../../supabase/functions/_shared/card/verify.ts';
import { apply, newRun, replay, verifyRun, type Input, type RunState } from '../src/game/rules';
import { createLocalMissions } from '../src/net/missions';
import { runInput } from './bot';

const MIG = new URL('../../../supabase/migrations/', import.meta.url);
const files = readdirSync(MIG).filter((f) => /^\d+_.*\.sql$/.test(f)).sort();
const read = (f: string) => readFileSync(new URL(f, MIG), 'utf8').replace(/\r\n/g, '\n');
/** 함수의 마지막 정의 → 본문 · 파일 */
function lastDef(fn: string, before?: string): { body: string; from: string } {
  let body = '';
  let from = '';
  for (const f of files) {
    if (before && f >= before) break;
    const t = read(f);
    const m = [...t.matchAll(new RegExp(`create (or replace )?function public\\.${fn}\\(`, 'g'))].pop();
    if (m) [body, from] = [t.slice(m.index, t.indexOf('$$;', m.index)), f];
  }
  return { body, from };
}
const MY = files.find((f) => f.endsWith('_card_missions.sql'))!;
const DAY0 = Date.parse('2026-12-01T00:00:00Z');
const memStore = () => {
  const m = new Map<string, string>();
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) };
};

describe('시아카드배틀 미션 표 · 고르기', () => {
  it('15개 (단계마다 5개), id 가 겹치지 않고 글이 있다, 같은 통계는 단계가 오를수록 목표가 크다', () => {
    const pool = MISSIONS.pool;
    expect(pool.length).toBe(15);
    for (const t of [0, 1, 2]) expect(pool.filter((m) => m.tier === t).length).toBe(5);
    expect(new Set(pool.map((m) => m.id)).size).toBe(pool.length);
    for (const m of pool) {
      expect(MISSIONS.stats).toContain(m.stat);
      expect(m.need).toBeGreaterThan(0);
      expect(rowText(MISSIONS, m)).toMatch(/\d/);
    }
    for (const s of MISSIONS.stats) {
      const by = [0, 1, 2].map((t) => pool.filter((m) => m.stat === s && m.tier === t).map((m) => m.need));
      for (let t = 1; t < 3; t++) for (const a of by[t]) for (const b of by[t - 1]) expect(a).toBeGreaterThan(b);
    }
    expect([...MISSIONS.stats]).toEqual([...STAT_KEYS]);
    expect([...MISSIONS.max]).toEqual(['turn']);
  });
  it('같은 날은 같은 3개, 90일 안에 모든 미션이 나온다', () => {
    const seen = new Set<string>();
    for (let i = 0; i < 90; i++) {
      const a = missionsOf(MISSIONS, kstDay(DAY0 + i * 86_400_000));
      expect(a.map((m) => m.tier)).toEqual([0, 1, 2]);
      for (const m of a) seen.add(m.id);
    }
    expect(seen.size).toBe(MISSIONS.pool.length);
  });
  // card 줄은 공용 마이그레이션(20261208034706_daily_missions_shared.sql)에 있다
  it("SQL _mission_const('card') = TS 표", () => {
    const m = lastDef('_mission_const').body.match(/when 'card' then '([^']+)'::jsonb/);
    expect(m, "_mission_const 에 'card' 줄").toBeTruthy();
    expect(JSON.parse(m![1])).toEqual(missionConst(MISSIONS));
    expect(MISSION_REWARD).toBe(10);
    expect(MISSION_BONUS).toBe(20);
  });
});

/** 봇으로 판을 진행하며 사건으로 센 통계 (화면 send() 와 같은 셈) */
function liveRun(seed: number, hero: string, limit = 40000): { run: RunState; live: MissionStats; plays: number } {
  const run = newRun({ seed, hero });
  const c = createCounter();
  let plays = 0;
  for (let n = 0; run.phase !== 'dead' && run.phase !== 'won' && n < limit; n++) {
    const i = runInput(run);
    const r = apply(run, i);
    if (!r.ok) throw new Error('bot refused');
    if (i.t === 'play') plays++;
    c.add(i, r.ev);
  }
  return { run, live: c.of(run), plays };
}

describe('판 통계 (card-finish 다시 돌리기 = 화면 셈)', () => {
  it('끝난 판: 칸 · 전투 · 정예 · 보스는 run.stats, 카드 = 쓴 카드 입력 수, runs 1, 화면 셈 = 서버 셈', () => {
    for (const [seed, hero] of [[8, 'rat'], [3, 'dog'], [21, 'tiger']] as const) {
      const { run, live, plays } = liveRun(seed, hero);
      const v = verifyRun({ mode: 'normal', hero, mastery: 0, seed, day: null }, JSON.parse(JSON.stringify(run.log)));
      expect(v.result.over).toBe(true);
      expect(v.stats).toEqual(live);
      expect(v.stats).toMatchObject({ runs: 1, floors: run.stats.floors, wins: run.stats.battles + run.stats.bosses, elites: run.stats.elites, bosses: run.stats.bosses, cards: plays });
      expect(v.stats.damage).toBeGreaterThan(0);
      expect(v.stats.kills).toBeGreaterThan(0);
      expect(v.stats.turn).toBeGreaterThan(0);
      expect(v.stats.turn).toBeLessThanOrEqual(v.stats.damage);
      // 규칙 결과는 그대로 (replay 와 같은 판)
      expect(v.run).toEqual(replay(seed, hero, run.log).run);
    }
  });

  it('진행 중인 판: 기록한 곳(마지막 막의 처음)까지의 누계, 판 끝 전에는 runs 0 · 앞부분 누계 ≤ 전체', () => {
    let got: { run: RunState; log: Input[]; seed: number } | null = null;
    for (let seed = 0; seed < 40 && !got; seed++) {
      const run = newRun({ seed, hero: 'dog' });
      let n = 0;
      while (run.phase !== 'dead' && run.phase !== 'won' && run.act < 2 && n++ < 40000) apply(run, runInput(run));
      if (run.act >= 2) {
        for (let k = 0; k < 40 && run.phase !== 'dead'; k++) apply(run, runInput(run));
        if (run.phase !== 'dead' && run.phase !== 'won') got = { run, log: run.log, seed };
      }
    }
    expect(got).not.toBeNull();
    const { run, log, seed } = got!;
    const v = verifyRun({ mode: 'normal', hero: 'dog', mastery: 0, seed, day: null }, log);
    expect(v.result.over).toBe(false);
    expect(v.stats).toEqual(countRun(seed, 'dog', log.slice(0, run.actStart[1])).stats);
    expect(v.stats.runs).toBe(0);
    expect(v.stats.bosses).toBe(1);
    const full = countRun(seed, 'dog', log).stats;
    for (const k of STAT_KEYS) expect(v.stats[k]).toBeLessThanOrEqual(full[k]);
  });

  it('since: 합 통계는 늘어난 만큼, 한 턴 피해(max)는 그대로 — 막마다 나눠 더해도 한 번에 더한 것과 같다', () => {
    const { run } = liveRun(3, 'dog');
    const total = countRun(3, 'dog', run.log).stats;
    const cuts = run.actStart.filter((c) => c > 0);
    let sent = emptyRunStats();
    const sum = emptyRunStats();
    for (const cut of [...cuts, run.log.length]) {
      const now = countRun(3, 'dog', run.log.slice(0, cut)).stats;
      const d = since(now, sent);
      for (const k of STAT_KEYS) sum[k] = k === 'turn' ? Math.max(sum[k], d[k]) : sum[k] + d[k];
      sent = now;
    }
    expect(sum).toEqual(total);
    expect(since(total, null)).toEqual(total);
  });

  it('createCounter(시작 값): 이어 하기 — 앞부분 누계에서 이어 세면 처음부터 센 것과 같다 (한 턴 피해 제외)', () => {
    const { run } = liveRun(8, 'rat');
    const half = Math.floor(run.log.length / 2);
    const head = countRun(8, 'rat', run.log.slice(0, half));
    const c = createCounter(head.stats);
    const r = head.run;
    for (const i of run.log.slice(half)) c.add(i, apply(r, i).ev);
    const a = c.of(r);
    const b = countRun(8, 'rat', run.log).stats;
    expect({ ...a, turn: 0 }).toEqual({ ...b, turn: 0 });
  });
});

describe('테스트 모드 미션 (기기 저장 = 서버 _mission_add 셈)', () => {
  it('하루 최대 50, 막마다 나눠 더해도 같은 결과, 날이 바뀌면 새 줄', () => {
    let t = Date.parse('2026-12-07T03:00:00Z');
    const lm = createLocalMissions(memStore(), 'k', () => t);
    const big = Object.fromEntries(STAT_KEYS.map((k) => [k, 1e6]));
    const a = lm.add(big);
    expect(a.gained).toBe(50);
    expect(a.bonus).toBe(true);
    expect(lm.add(big).gained).toBe(0);
    expect(lm.today().coins).toBe(50);
    t += 86_400_000;
    expect(lm.today().coins).toBe(0);
    expect(lm.today().day).toBe('2026-12-08');

    // 한 판을 두 번에 나눠 더한 것 = 한 번에
    const { run } = liveRun(3, 'dog');
    const cut = run.actStart.filter((c) => c > 0)[0] ?? Math.floor(run.log.length / 2);
    const first = countRun(3, 'dog', run.log.slice(0, cut)).stats;
    const all = countRun(3, 'dog', run.log).stats;
    const x = createLocalMissions(memStore(), 'k', () => t);
    x.add(since(first, null));
    const split = x.add(since(all, first));
    const y = createLocalMissions(memStore(), 'k', () => t);
    const once = y.add(all);
    expect(split.list.map((m) => [m.have, m.done])).toEqual(once.list.map((m) => [m.have, m.done]));
    expect(split.coins).toBe(once.coins);
  });

  it('판 중 알림: 오늘 진행 + 아직 세지 않은 이 판 통계로 한 번씩', () => {
    const t = Date.parse('2026-12-07T03:00:00Z');
    const lm = createLocalMissions(memStore(), 'k', () => t);
    const base = lm.today();
    const told: string[] = [];
    const w = createMissionWatch(MISSIONS, base, (m) => told.push(m.id));
    w.update(Object.fromEntries(STAT_KEYS.map((k) => [k, 1e6])));
    w.update(Object.fromEntries(STAT_KEYS.map((k) => [k, 1e6])));
    expect(told.length).toBe(3);
  });
});

describe(`${MY} (card_finish_verified + 하루 미션)`, () => {
  const now = lastDef('card_finish_verified');
  const prev = lastDef('card_finish_verified', MY);
  const sql = read(MY);
  it('마지막 정의는 이 파일, 앞 정의는 20261207073854_card_mastery_best_at.sql', () => {
    expect(now.from).toBe(MY);
    expect(prev.from).toBe('20261207073854_card_mastery_best_at.sql');
  });
  it('인자 p_stats jsonb default null 이 늘고 옛 4인자 함수는 지운다 · service_role 만', () => {
    expect(sql).toContain('drop function if exists public.card_finish_verified(uuid, uuid, jsonb, jsonb);');
    expect(now.body).toContain('card_finish_verified(p_user uuid, p_run uuid, p_result jsonb, p_log jsonb, p_stats jsonb default null) returns jsonb');
    expect(sql).toContain('revoke all on function public.card_finish_verified(uuid, uuid, jsonb, jsonb, jsonb) from public, anon, authenticated;');
    expect(sql).toContain('grant execute on function public.card_finish_verified(uuid, uuid, jsonb, jsonb, jsonb) to service_role;');
    expect(sql).toContain('alter table public.card_runs add column if not exists mission_stats jsonb;');
  });
  it('앞 정의의 줄은 모두 그대로 (+ 미션 · 결과에 missions)', () => {
    const lines = (b: string) => b.split('\n').map((l) => l.trim()).filter(Boolean);
    const mine = new Set(lines(now.body));
    const skip = (l: string) => l.startsWith('create or replace function') || l.startsWith("'mastery', coalesce(hero_lv, 0)");
    for (const l of lines(prev.body)) if (!skip(l)) expect(mine.has(l), l).toBe(true);
    expect(now.body).toContain("'mastery', coalesce(hero_lv, 0), 'daily', v_daily, 'endless', v_endless, 'missions', v_mis));");
  });
  it("미션: 표가 있고 p_stats 가 객체일 때만, 지난 누계를 뺀 만큼 _mission_add('card') · 판이 끝나기 전에", () => {
    const b = now.body.replace(/\s+/g, ' ');
    expect(b).toContain("k := public._mission_const('card');");
    expect(b).toContain("if k is not null and jsonb_typeof(p_stats) = 'object' then");
    expect(b).toContain("v_delta := v_delta || jsonb_build_object(key, case when k->'max' ? key then mb else greatest(0, mb - ma) end);");
    expect(b).toContain("v_mis := public._mission_add('card', p_user, v_delta);");
    expect(b).toContain('update public.card_runs set mission_stats = v_seen where id = rn.id;');
    expect(b.indexOf("_mission_add('card'")).toBeLessThan(b.indexOf("set status = 'over'"));
  });
});
