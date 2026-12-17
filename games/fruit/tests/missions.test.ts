// 하루 미션 · 수박 팡 보너스 (20261207055342_fruit_melon_missions.sql · supabase/functions/_shared/fruit/missions.ts)
import { readFileSync, readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { createLocalApi, kstDay, missionView, normalizeFinish, normalizeMissions, type Store } from '../src/net/api.ts';
import { World } from '../src/game/world.ts';
import {
  checkPops, DROP_GAP, emptyStats, fnv, FRUIT_RULES, fruitSequence, maxOutcome, MELON_BONUS, MELON_COIN, MELON_MAX, melonFloor, melonPay,
  mergeStats, MISSION_BONUS, MISSION_POOL, MISSION_REWARD, missionConst, missionsOf, missionText, progressText, runStats, STAT_KEYS, TICKS, TOP,
  MAX_POPS, verifyRun, type Drop,
} from '../src/rules.ts';
import { createMissionWatch, melonGainHtml, missionsHtml } from '../src/ui/missions.ts';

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
const GAP = (DROP_GAP * 1000) / TICKS;
/** 시드 순서 그대로 n 개를 0.5초 간격으로 떨어뜨린 기록 (물리 없이 — 상식 검사만 보는 시험) */
const dropsOf = (seed: number, n: number): Drop[] => fruitSequence(seed, n).map((lv, i) => [200, lv, i * GAP]);
/** 수박 팡 k 번이 처음 가능해지는 떨어뜨리기 시각 */
function popReadyMs(drops: Drop[], k: number): number {
  for (let i = 1; i <= drops.length; i++) if (maxOutcome(drops.slice(0, i).map(d => d[1])).pops >= k) return drops[i - 1][2];
  return Infinity;
}
/** 수박 팡이 들어간 그럴듯한 결과 */
const bigClaim = (pops: number[]) => ({ score: 7000, merges: 600, maxChain: 6, topFruit: TOP, pops });

describe('미션 표 · 고르기', () => {
  it('12~15개, 단계마다 3개 이상, id 가 겹치지 않고 글이 있다', () => {
    expect(MISSION_POOL.length).toBeGreaterThanOrEqual(12);
    expect(MISSION_POOL.length).toBeLessThanOrEqual(15);
    for (const t of [0, 1, 2]) expect(MISSION_POOL.filter(m => m.tier === t).length).toBeGreaterThanOrEqual(3);
    expect(new Set(MISSION_POOL.map(m => m.id)).size).toBe(MISSION_POOL.length);
    for (const m of MISSION_POOL) {
      expect(STAT_KEYS).toContain(m.stat);
      expect(m.need).toBeGreaterThan(0);
      if (m.stat === 'top') expect(m.need).toBeLessThanOrEqual(TOP);
      expect(missionText(m)).toMatch(m.stat === 'top' ? /만들기/ : /\d/);
    }
    expect(missionText({ stat: 'top', need: 9 })).toBe('멜론 만들기');
    expect(progressText({ stat: 'top', need: 11 }, 10)).toBe('파인애플 / 수박');
    expect(progressText({ stat: 'score', need: 2000 }, 2500)).toBe('2,000 / 2,000');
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
    expect(seen.size).toBeGreaterThanOrEqual(MISSION_POOL.length - 2);
  });
});

describe('판 통계', () => {
  it('runStats: 끝난 판은 runs 1, 합계 · 한 판 값', () => {
    const r = runStats({ score: 3000, merges: 200, maxChain: 7, topFruit: 10, melons: 1 }, true);
    expect(r).toEqual({ runs: 1, total: 3000, merges: 200, melons: 1, score: 3000, runMerges: 200, maxChain: 7, top: 10 });
    expect(runStats({ score: 1, merges: 1, maxChain: 1, topFruit: 2, melons: 0 }, false).runs).toBe(0);
  });
  it('하루 합계: 더하는 값은 더하고, 한 판 값은 큰 쪽', () => {
    const a = runStats({ score: 3000, merges: 200, maxChain: 7, topFruit: 10, melons: 0 }, true);
    const b = runStats({ score: 4000, merges: 150, maxChain: 5, topFruit: 11, melons: 1 }, true);
    expect(mergeStats(a, b)).toEqual({ runs: 2, total: 7000, merges: 350, melons: 1, score: 4000, runMerges: 200, maxChain: 7, top: 11 });
    expect(mergeStats({}, { merges: -3, total: 2.7 })).toMatchObject({ merges: 0, total: 2 });
  });
});

describe('수박 팡 상식 검사', () => {
  it('아래 한계: 배부터 수박 둘 + 팡 = 2724점 · 합치기 127번', () => {
    expect(melonFloor()).toEqual({ score: 2724, merges: 127 });
    expect(MELON_BONUS).toBe(66);
    // 배 128개면 수박 2개 → 팡 1번
    expect(maxOutcome(new Array(128).fill(5)).pops).toBe(1);
    expect(maxOutcome(new Array(127).fill(5)).pops).toBe(0);
  });
  it('그럴듯한 팡은 받아들인다', () => {
    const drops = dropsOf(7, 1500);
    const t1 = popReadyMs(drops, 1), t2 = popReadyMs(drops, 2);
    expect(t1).toBeLessThan(t2);
    expect(checkPops(drops, bigClaim([]), [t1 + 3000])).toBe(1);
    expect(checkPops(drops, bigClaim([]), [t1 + 3000, t2 + 100])).toBe(2);
    // 한 틱에 두 번 (같은 시각)도 된다
    expect(checkPops(drops, bigClaim([]), [t2 + 100, t2 + 100])).toBe(2);
  });
  it('걸리면 0 (판은 그대로)', () => {
    const drops = dropsOf(7, 1500);
    const t1 = popReadyMs(drops, 1), t2 = popReadyMs(drops, 2);
    expect(checkPops(drops, bigClaim([]), undefined)).toBe(0);
    expect(checkPops(drops, bigClaim([]), [])).toBe(0);
    expect(checkPops(drops, bigClaim([]), [t1 - 1000])).toBe(0);           // 그때까지 떨어뜨린 과일로는 수박 둘을 못 만든다
    expect(checkPops(drops, bigClaim([]), [t1 + 100, t1 + 200])).toBe(0);  // 두 번째는 아직 안 된다
    expect(t2).toBeGreaterThan(t1 + 200);
    expect(checkPops(drops, bigClaim([]), [t2, t1])).toBe(0);              // 시각이 거꾸로
    expect(checkPops(drops, bigClaim([]), [1.5])).toBe(0);
    expect(checkPops(drops, bigClaim([]), 'x')).toBe(0);
    expect(checkPops(drops, bigClaim([]), new Array(101).fill(t2))).toBe(0);
    expect(checkPops(drops, { ...bigClaim([]), topFruit: 10 }, [t1 + 100])).toBe(0);
    expect(checkPops(drops, { ...bigClaim([]), score: 2723 }, [t1 + 100])).toBe(0);
    expect(checkPops(drops, { ...bigClaim([]), merges: 126 }, [t1 + 100])).toBe(0);
  });
  it('verifyRun: 판이 검사에 걸리면 팡도 0, 통과하면 melons · lastPopMs', () => {
    const drops = dropsOf(7, 1500);
    const t1 = popReadyMs(drops, 1);
    const v = verifyRun(7, drops, bigClaim([t1 + 500]));
    expect(v.ok).toBe(true);
    expect(v).toMatchObject({ melons: 1, lastPopMs: t1 + 500 });
    expect(v).not.toHaveProperty('pops');
    const bad = verifyRun(7, drops, { ...bigClaim([t1 + 500]), score: 10_000_000 });
    expect(bad.ok).toBe(false);
    expect(bad.melons).toBe(0);
  });
  it('실제 판: World 가 수박 팡 시각을 남긴다 (팡이 없으면 빈 목록)', () => {
    const w = new World(3);
    for (let i = 0; i < 20 && !w.over; i++) { w.drop(40 + ((i * 53) % 320)); for (let t = 0; t < 45; t++) w.step(); }
    expect(w.pops).toEqual([]);
    expect(verifyRun(3, w.log, { score: w.score, merges: w.merges, maxChain: w.maxChain, topFruit: w.topFruit, pops: w.pops }).melons).toBe(0);
  });
  it('하루 한도', () => {
    expect(melonPay(0, 1)).toBe(1);
    expect(melonPay(2, 3)).toBe(1);
    expect(melonPay(3, 1)).toBe(0);
    expect(melonPay(0, 5)).toBe(MELON_MAX);
    expect(MELON_MAX * MELON_COIN).toBe(15);
  });
});

describe('서버 SQL (마지막 정의)', () => {
  it('_fruit_mission_const 가 missions.ts 와 같다', () => {
    const m = lastDef('_fruit_mission_const').body.match(/select '(\{.*?\})'::jsonb/);
    expect(m).toBeTruthy();
    expect(JSON.parse(m![1])).toEqual(missionConst());
  });
  it('고르기는 같은 글자 · 블록의 FNV 를 같이 쓴다', () => {
    expect(lastDef('_fruit_missions_of').body).toContain("public._block_fnv('fruit-mission:' || to_char(p_day, 'YYYY-MM-DD') || ':' || t)");
  });
  it('확인된 판(ok)만, 지갑 값을 읽기 전에 · 판 통계는 runStats 와 같은 키', () => {
    const b = lastDef('fruit_finish_verified').body;
    const i = b.search(/if ok then\s+-- 받아들인 수박 팡/);
    expect(i).toBeGreaterThan(0);
    const j = b.indexOf('v_mis := public._fruit_mission_add(p_user');
    expect(j).toBeGreaterThan(i);
    // 리그 갈래(20261207094056_puzzle_league.sql)는 미션 전에 따로 돌려준다 — 보통 판이 돌려주는 마지막 지갑 값이 미션 뒤
    expect(b.lastIndexOf('select sia_coins from public.wallets')).toBeGreaterThan(j);
    expect(b).toContain("'missions', v_mis");
    const keys = [...b.slice(j).matchAll(/'(\w+)', /g)].map(x => x[1]).slice(0, STAT_KEYS.length);
    expect([...keys].sort()).toEqual([...STAT_KEYS].sort());
    expect(b).toContain(`tf < ${TOP}`);
    expect(b).toContain(`floor((p_result->>'melons')::numeric), 0), ${MAX_POPS})`);
    const fn = readFileSync(new URL('../../../supabase/functions/fruit-finish/index.ts', import.meta.url), 'utf8');
    expect(fn).toContain('body.pops.slice(0, MAX_POPS)');
  });
  it('보상은 지갑에 바로 (sia_coin_logs 에 쓰지 않음), 권한', () => {
    const add = lastDef('_fruit_mission_add');
    expect(add.body).toContain('update public.wallets set sia_coins = sia_coins + gain + mgain');
    expect(add.body).not.toContain('sia_coin_logs');
    expect(readFileSync(new URL(add.from, MIG), 'utf8')).toContain('revoke all on function public._fruit_mission_add(uuid, jsonb, int) from public, anon, authenticated');
    // 표 · 읽기 함수 · 끝 함수의 권한은 처음 만든 파일에 있다
    const t = readFileSync(new URL('20261207055342_fruit_melon_missions.sql', MIG), 'utf8');
    expect(t).toContain('grant execute on function public.fruit_missions() to authenticated');
    expect(t).toContain('revoke all on public.fruit_missions from anon, authenticated');
    expect(t).toContain('grant execute on function public.fruit_finish_verified(uuid, uuid, jsonb, boolean, jsonb) to service_role');
  });
  it("업적 '받은 해피코인' 에 과일 미션 · 수박 팡 보상이 들어간다 (블록 미션도 그대로)", () => {
    const b = lastDef('_ach_stats').body;
    expect(b).toContain('select sum(coins + melon_coins) from public.fruit_missions where user_id = $1');
    expect(b).toContain('select sum(coins) from public.block_missions where user_id = $1');
    expect(b).toContain('select sum(coins) from public.league_prizes where user_id = $1');
  });
});

describe('테스트 모드', () => {
  /** 물리 없이 상식 검사를 통과하는 판 하나 (pops = 수박 팡 수) */
  async function fakeRun(api: ReturnType<typeof createLocalApi>, advance: () => void, pops: number, score = 3000) {
    const s = await api.start();
    const drops = dropsOf(s.seed, 1500);
    const at = [...Array(pops)].map((_, k) => popReadyMs(drops, k + 1) + 100);
    advance();
    return (await api.finish({ run: s.run, seed: s.seed, log: drops, score: Math.max(score, pops * 2724), merges: 400, maxChain: 6, topFruit: pops ? TOP : 9, pops: at, rules: FRUIT_RULES }))!;
  }
  it('판을 끝내면 진행이 쌓이고, 깬 미션은 한 번만 · 수박 팡은 하루 3번까지', async () => {
    let t = Date.parse('2026-12-07T03:00:00Z');
    const api = createLocalApi(mem(), 'k', () => t, () => 5);
    const day = kstDay(t);
    const m0 = await api.missions();
    expect(m0.day).toBe(day);
    expect(m0.list.map(m => m.id)).toEqual(missionsOf(day).map(m => m.id));
    expect(m0).toMatchObject({ melons: 0, melonMax: 3, melonCoin: 5, coins: 0 });
    const adv = () => { t += 1_000_000; };
    const r1 = await fakeRun(api, adv, 2);
    expect(r1.missions).toMatchObject({ melons: 2, melonGained: 2 });
    const r2 = await fakeRun(api, adv, 2);
    expect(r2.missions).toMatchObject({ melons: 3, melonGained: 1 });
    const r3 = await fakeRun(api, adv, 1);
    expect(r3.missions).toMatchObject({ melons: 3, melonGained: 0 });
    const m1 = await api.missions();
    const mis = m1.list.filter(m => m.done).length * MISSION_REWARD + (m1.bonus ? MISSION_BONUS : 0);
    expect(m1.coins).toBe(mis);
    expect((await api.state()).siaCoins).toBe(3 + mis + 3 * MELON_COIN);
    expect(melonGainHtml(r1.missions)).toContain('×2');
    expect(melonGainHtml(r3.missions)).toBe('');
    // 다음 날은 새로
    t = Date.parse('2026-12-08T03:00:00Z');
    const m2 = await api.missions();
    expect(m2.day).toBe('2026-12-08');
    expect(m2.melons).toBe(0);
    expect(m2.list.every(m => m.have === 0 && !m.done)).toBe(true);
  });
  it('검사에 걸린 판은 세지 않는다', async () => {
    let t = 0;
    const api = createLocalApi(mem(), 'k', () => t, () => 3);
    const r = await fakeRun(api, () => { t = 3_600_000; }, 1, 99_999_999);
    expect(r.verified).toBe(false);
    expect(r.missions).toBeNull();
    expect((await api.missions()).list.every(m => m.have === 0)).toBe(true);
  });
  it('3개 다 깨면 보너스 한 번 (하루 미션 최대 50)', async () => {
    let t = Date.parse('2026-12-07T03:00:00Z');
    const day = kstDay(t);
    const store = mem();
    const near = emptyStats();
    for (const m of missionsOf(day)) near[m.stat] = m.need;
    store.setItem('k', JSON.stringify({ mis: { day, stats: near, done: [], bonus: false, coins: 0 } }));
    const api = createLocalApi(store, 'k', () => t, () => 5);
    const gains: number[] = [];
    for (let i = 0; i < 2; i++) gains.push((await fakeRun(api, () => { t += 1_000_000; }, 0)).missions!.gained);
    expect(gains).toEqual([3 * MISSION_REWARD + MISSION_BONUS, 0]);
    const v = await api.missions();
    expect(v.bonus).toBe(true);
    expect(v.coins).toBe(3 * MISSION_REWARD + MISSION_BONUS);
    expect(missionsHtml(v)).toContain('오늘 미션 완료');
    expect(missionsHtml(v)).toContain('수박 팡 보너스');
  });
});

describe('판 중 알림 · 수박 보너스 미리 보기', () => {
  it('오늘 진행 + 이 판 결과로 목표에 닿으면 한 번만', () => {
    const day = '2026-12-07';
    const base = missionView(day, {}, [], false, 0, 0, []);
    const hit: string[] = [];
    const w = createMissionWatch(base, m => hit.push(m.id));
    const run = { score: 0, merges: 0, maxChain: 0, topFruit: 0, pops: [] as number[] };
    for (let i = 0; i < 50; i++) {
      Object.assign(run, { score: i * 120, merges: i * 7, maxChain: Math.min(12, i), topFruit: Math.min(TOP, 1 + (i >> 2)) });
      if (i === 45) run.pops = [1];
      w.update(run);
    }
    const final = runStats({ ...run, melons: 1 }, false);
    const expected = base.list.filter(m => m.stat !== 'runs' && final[m.stat] >= m.need).map(m => m.id);
    expect(hit.sort()).toEqual(expected.sort());
    expect(new Set(hit).size).toBe(hit.length);
  });
  it('이미 깬 미션은 알리지 않는다 · 기준이 없으면 아무것도', () => {
    const day = '2026-12-07';
    const all = missionsOf(day).map(m => m.id);
    const hit: string[] = [];
    const w = createMissionWatch(missionView(day, {}, all, true, 50, 0, []), m => hit.push(m.id));
    const w0 = createMissionWatch(null, m => hit.push(m.id));
    const r = { score: 99999, merges: 9999, maxChain: 30, topFruit: TOP, pops: [1, 2] };
    w.update(r); w0.update(r);
    expect(hit).toEqual([]);
    expect(w0.melonPaid(1)).toBe(false);
  });
  it('수박 팡 +10: 오늘 받은 수에 따라 · 늦게 온 결과로 기준을 바꾼다', () => {
    const day = '2026-12-07';
    const w = createMissionWatch(missionView(day, {}, [], false, 0, 0, [], 1), () => {});
    expect([1, 2, 3].map(n => w.melonPaid(n))).toEqual([true, true, false]);
    w.rebase(missionView(day, {}, [], false, 0, 0, [], 3));
    expect(w.melonPaid(1)).toBe(false);
  });
});

describe('서버 응답 읽기', () => {
  it('missions 를 읽고, 모양이 이상하면 null', () => {
    const r = normalizeFinish({ score: 1, missions: { day: '2026-12-07', list: [{ id: 'runs2', tier: 0, stat: 'runs', need: 2, have: '1', done: false }, { id: 'x', stat: 'nope' }], bonus: false, coins: 10, gained: 10, newly: ['runs2', 5], melons: 2, melonMax: 3, melonCoin: 10, melonGained: '1' } });
    expect(r.missions).toEqual({ day: '2026-12-07', list: [{ id: 'runs2', tier: 0, stat: 'runs', need: 2, have: 1, done: false }], bonus: false, coins: 10, gained: 10, newly: ['runs2'], melons: 2, melonMax: 3, melonCoin: 10, melonGained: 1 });
    expect(normalizeFinish({ score: 1 }).missions).toBeNull();
    expect(normalizeMissions({ day: 1 })).toBeNull();
    // 옛 서버 (수박 값 없음) → 기본 한도
    expect(normalizeMissions({ day: '2026-12-07', list: [] })).toMatchObject({ melons: 0, melonMax: MELON_MAX, melonCoin: MELON_COIN, melonGained: 0 });
  });
});
