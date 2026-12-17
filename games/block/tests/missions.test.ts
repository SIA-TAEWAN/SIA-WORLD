// 하루 미션 (20261207045257_block_daily_missions.sql · supabase/functions/_shared/block/missions.ts)
import { readFileSync, readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { createLocalApi, kstDay, missionView, normalizeFinish, normalizeMissions, type Store } from '../src/net/api.ts';
import { botGame } from '../src/bot.ts';
import {
  BLOCK_RULES, emptyStats, fnv, mergeStats, MISSION_BONUS, MISSION_POOL, MISSION_REWARD, missionConst, missionsOf, missionText,
  newGame, place, SHAPES, STAT_KEYS, verifyRun,
} from '../src/rules.ts';
import { createMissionWatch, missionsHtml } from '../src/ui/missions.ts';

const MIG = new URL('../../../supabase/migrations/', import.meta.url);
const files = readdirSync(MIG).filter(f => /^\d+_.*\.sql$/.test(f)).sort();
function lastDef(fn: string): { body: string; from: string } {
  let body = '', from = '';
  for (const f of files) {
    const t = readFileSync(new URL(f, MIG), 'utf8');
    const m = [...t.matchAll(new RegExp(`create (or replace )?function public\\.${fn}\\(`, 'g'))].pop();
    if (m) [body, from] = [t.slice(m.index, t.indexOf('$$;', m.index)), f];
  }
  return { body, from };
}
const mem = (): Store => {
  const m = new Map<string, string>();
  return { getItem: k => m.get(k) ?? null, setItem: (k, v) => void m.set(k, v), removeItem: k => void m.delete(k) };
};

describe('미션 표 · 고르기', () => {
  it('10~15개, 단계마다 5개, id 가 겹치지 않고 글이 있다', () => {
    expect(MISSION_POOL.length).toBeGreaterThanOrEqual(10);
    expect(MISSION_POOL.length).toBeLessThanOrEqual(15);
    for (const t of [0, 1, 2]) expect(MISSION_POOL.filter(m => m.tier === t).length).toBeGreaterThanOrEqual(3);
    expect(new Set(MISSION_POOL.map(m => m.id)).size).toBe(MISSION_POOL.length);
    for (const m of MISSION_POOL) {
      expect(STAT_KEYS).toContain(m.stat);
      expect(m.need).toBeGreaterThan(0);
      expect(missionText(m)).toMatch(/\d/);
    }
  });
  it('FNV-1a 값 (SQL _block_fnv 와 같은 셈)', () => {
    expect(fnv('')).toBe(2166136261);
    expect(fnv('a')).toBe(0xe40c292c);
    expect(fnv('foobar')).toBe(0xbf9cf968);
  });
  it('같은 날은 같은 3개 (쉬움 · 보통 · 어려움), 날마다 바뀐다', () => {
    const seen = new Set<string>();
    for (let i = 0; i < 60; i++) {
      const day = kstDay(Date.parse('2026-12-01T00:00:00Z') + i * 86_400_000);
      const a = missionsOf(day);
      expect(a.map(m => m.tier)).toEqual([0, 1, 2]);
      expect(missionsOf(day)).toEqual(a);
      for (const m of a) seen.add(m.id);
    }
    // 두 달이면 표의 거의 모든 미션이 한 번은 나온다
    expect(seen.size).toBeGreaterThanOrEqual(MISSION_POOL.length - 2);
  });
});

describe('판 통계', () => {
  it('다시 돌린 통계가 판 상태 · 놓기와 맞다', () => {
    for (const seed of [1, 42, 777]) {
      const { state, moves } = botGame(seed, newGame, 1);
      const v = verifyRun(seed, moves);
      expect(v.stats).toMatchObject({ runs: 1, score: state.score, lines: state.lines, runLines: state.lines, maxCombo: state.maxCombo, perfects: state.perfects });
      let st = newGame(seed), cells = 0, m2 = 0, m3 = 0, sq3 = 0;
      for (const [s, r, c] of moves) {
        const p = st.tray[s]!;
        const out = place(st, s, r, c);
        expect(out.ev.shape).toBe(p.shape);
        cells += SHAPES[p.shape].cells.length;
        const n = out.ev.rows.length + out.ev.cols.length;
        if (n >= 2) m2++;
        if (n >= 3) m3++;
        if (SHAPES[p.shape].id === 'sq3') sq3++;
        st = out.state;
      }
      expect(v.stats).toMatchObject({ cells, multi2: m2, multi3: m3, sq3 });
    }
  });
  it('하루 합계: 더하는 값은 더하고, 한 판 값은 큰 쪽', () => {
    const a = { ...emptyStats(), runs: 1, lines: 10, score: 3000, maxCombo: 4, runLines: 10 };
    const b = { ...emptyStats(), runs: 1, lines: 5, score: 1000, maxCombo: 7, runLines: 5 };
    expect(mergeStats(a, b)).toMatchObject({ runs: 2, lines: 15, score: 3000, maxCombo: 7, runLines: 10 });
    expect(mergeStats({}, { lines: -3, cells: 2.7 })).toMatchObject({ lines: 0, cells: 2 });
  });
});

describe('서버 SQL (마지막 정의)', () => {
  it('_block_mission_const 가 missions.ts 와 같다', () => {
    const m = lastDef('_block_mission_const').body.match(/select '(\{.*?\})'::jsonb/);
    expect(m).toBeTruthy();
    expect(JSON.parse(m![1])).toEqual(missionConst());
  });
  it('확인된 판(ok)만 미션에 더하고, 지갑 값을 읽기 전에', () => {
    const b = lastDef('block_finish_verified').body;
    const i = b.search(/if ok then\s+v_mis := public\._block_mission_add\(p_user/);
    expect(i).toBeGreaterThan(0);
    // 리그 갈래(20261207094056_puzzle_league.sql)는 미션 전에 따로 돌려준다 — 보통 판이 돌려주는 마지막 지갑 값이 미션 뒤
    expect(b.lastIndexOf('select sia_coins from public.wallets')).toBeGreaterThan(i);
    expect(b).toContain("'missions', v_mis");
  });
  it('보상은 지갑에 바로 (sia_coin_logs 에 쓰지 않음), 권한', () => {
    const add = lastDef('_block_mission_add');
    expect(add.body).toContain('update public.wallets set sia_coins = sia_coins + gain');
    expect(add.body).not.toContain('sia_coin_logs');
    expect(readFileSync(new URL(add.from, MIG), 'utf8')).toContain('revoke all on function public._block_mission_add(uuid, jsonb) from public, anon, authenticated');
    // 표 · 읽기 함수의 권한은 처음 만든 파일에 있다
    const t = readFileSync(new URL('20261207045257_block_daily_missions.sql', MIG), 'utf8');
    expect(t).toContain('grant execute on function public.block_missions() to authenticated');
    expect(t).toContain('revoke all on public.block_missions from anon, authenticated');
  });
  it("업적 '받은 해피코인' 에 미션 보상이 들어간다", () => {
    expect(lastDef('_ach_stats').body).toContain('select sum(coins) from public.block_missions where user_id = $1');
  });
});

describe('테스트 모드 미션', () => {
  it('판을 끝내면 진행이 쌓이고, 깬 미션은 한 번만 보상', async () => {
    let t = Date.parse('2026-12-07T03:00:00Z');
    const api = createLocalApi(mem(), 'k', () => t, () => 5);
    const day = kstDay(t);
    const m0 = await api.missions();
    expect(m0.day).toBe(day);
    expect(m0.list.map(m => m.id)).toEqual(missionsOf(day).map(m => m.id));
    expect(m0.list.every(m => m.have === 0 && !m.done)).toBe(true);
    let coinsFromMissions = 0, hadBonus = false;
    for (let i = 0; i < 4; i++) {
      const s = await api.start();
      const g = botGame(s.seed, newGame, 1);
      t += 3_600_000 / 24;
      const r = (await api.finish({ run: s.run, seed: s.seed, log: g.moves, score: g.state.score, rules: BLOCK_RULES }))!;
      expect(r.missions).not.toBeNull();
      coinsFromMissions += r.missions!.gained;
      const bonusNow = r.missions!.bonus && !hadBonus;
      hadBonus = r.missions!.bonus;
      expect(r.missions!.gained).toBe(r.missions!.newly.length * MISSION_REWARD + (bonusNow ? MISSION_BONUS : 0));
    }
    const m1 = await api.missions();
    expect(m1.list.find(m => m.stat === 'runs')?.have ?? 4).toBe(4);
    expect(m1.coins).toBe(coinsFromMissions);
    expect(coinsFromMissions).toBe(m1.list.filter(m => m.done).length * MISSION_REWARD + (m1.bonus ? MISSION_BONUS : 0));
    expect((await api.state()).siaCoins).toBe(4 + coinsFromMissions);
    // 다음 날은 새로
    t = Date.parse('2026-12-08T03:00:00Z');
    const m2 = await api.missions();
    expect(m2.day).toBe('2026-12-08');
    expect(m2.list.every(m => m.have === 0 && !m.done)).toBe(true);
  });
  it('점수가 다른(확인 못 한) 판은 세지 않는다', async () => {
    let t = 0;
    const api = createLocalApi(mem(), 'k', () => t, () => 3);
    const s = await api.start();
    const g = botGame(s.seed, newGame, 1);
    t = 3_600_000;
    const r = (await api.finish({ run: s.run, seed: s.seed, log: g.moves, score: g.state.score + 1, rules: BLOCK_RULES }))!;
    expect(r.verified).toBe(false);
    expect(r.missions).toBeNull();
    expect((await api.missions()).list.every(m => m.have === 0)).toBe(true);
  });
  it('3개 다 깨면 보너스 한 번 (하루 최대 50)', async () => {
    let t = Date.parse('2026-12-07T03:00:00Z');
    const day = kstDay(t);
    const store = mem();
    // 목표에 거의 닿은 진행을 넣어 두고 판 하나로 3개를 한꺼번에 깬다
    const near = emptyStats();
    for (const m of missionsOf(day)) near[m.stat] = m.need;
    store.setItem('k', JSON.stringify({ mis: { day, stats: near, done: [], bonus: false, coins: 0 } }));
    const api = createLocalApi(store, 'k', () => t, () => 5);
    const gains: number[] = [];
    for (let i = 0; i < 2; i++) {
      const s = await api.start();
      const g = botGame(s.seed, newGame, 1);
      t += 3_600_000;
      gains.push((await api.finish({ run: s.run, seed: s.seed, log: g.moves, score: g.state.score, rules: BLOCK_RULES }))!.missions!.gained);
    }
    expect(gains).toEqual([3 * MISSION_REWARD + MISSION_BONUS, 0]);
    expect(3 * MISSION_REWARD + MISSION_BONUS).toBe(50);
    const v = await api.missions();
    expect(v.bonus).toBe(true);
    expect(v.coins).toBe(50);
    expect(missionsHtml(v)).toContain('오늘 미션 완료');
  });
});

describe('판 중 알림', () => {
  it('오늘 진행 + 이 판 통계로 목표에 닿으면 한 번만', () => {
    const day = '2026-12-07';
    const base = missionView(day, {}, [], false, 0, 0, []);
    const hit: string[] = [];
    const w = createMissionWatch(base, m => hit.push(m.id));
    const { moves } = botGame(9, newGame, 1);
    let st = newGame(9);
    for (const [s, r, c] of moves) { const o = place(st, s, r, c); st = o.state; w.place(o.ev, st); }
    const v = verifyRun(9, moves);
    const expected = base.list.filter(m => m.stat !== 'runs' && v.stats[m.stat] >= m.need).map(m => m.id);
    expect(hit.sort()).toEqual(expected.sort());
    expect(new Set(hit).size).toBe(hit.length);
  });
  it('이미 깬 미션은 알리지 않는다 · 기준이 없으면 아무것도', () => {
    const day = '2026-12-07';
    const all = missionsOf(day).map(m => m.id);
    const hit: string[] = [];
    const w = createMissionWatch(missionView(day, {}, all, true, 50, 0, []), m => hit.push(m.id));
    const w0 = createMissionWatch(null, m => hit.push(m.id));
    const { moves } = botGame(9, newGame, 1);
    let st = newGame(9);
    for (const [s, r, c] of moves) { const o = place(st, s, r, c); st = o.state; w.place(o.ev, st); w0.place(o.ev, st); }
    expect(hit).toEqual([]);
  });
});

describe('서버 응답 읽기', () => {
  it('missions 를 읽고, 모양이 이상하면 null', () => {
    const r = normalizeFinish({ score: 1, missions: { day: '2026-12-07', list: [{ id: 'runs3', tier: 0, stat: 'runs', need: 3, have: '2', done: false }, { id: 'x', stat: 'nope' }], bonus: false, coins: 10, gained: 10, newly: ['runs3', 5] } });
    expect(r.missions).toEqual({ day: '2026-12-07', list: [{ id: 'runs3', tier: 0, stat: 'runs', need: 3, have: 2, done: false }], bonus: false, coins: 10, gained: 10, newly: ['runs3'] });
    expect(normalizeFinish({ score: 1 }).missions).toBeNull();
    expect(normalizeMissions({ day: 1 })).toBeNull();
  });
});
