import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { ApiError, createLocalApi, createSupabaseApi, fmtCountdown, livesNow, makeReport, refill, unlockedZodiac, type ServerClient, type Store } from '../src/net/api.ts';
import { LIVES, WALK_RULES } from '../src/rules.ts';

const BOT = JSON.parse(readFileSync(new URL('./fixtures/bot.json', import.meta.url), 'utf8')) as { n: number; ticks: number; score: number; log: string }[];
const mem = (): Store => { const m = new Map<string, string>(); return { getItem: k => m.get(k) ?? null, setItem: (k, v) => void m.set(k, v), removeItem: k => void m.delete(k) }; };
const clock = () => { let t = 1_800_000_000_000; return { now: () => t, add: (ms: number) => (t += ms) }; };

describe('목숨', () => {
  it('20분마다 1개, 5개까지', () => {
    expect(refill(5, null, 0)).toEqual({ lives: 5, at: null, next: 0 });
    expect(refill(2, 0, 1000 * LIVES.regenSec * 2 + 5000)).toMatchObject({ lives: 4, next: LIVES.regenSec - 5 });
    expect(refill(2, 0, 1000 * LIVES.regenSec * 9)).toEqual({ lives: 5, at: null, next: 0 });
    expect(livesNow({ lives: 3, nextLife: 10 }, 0, 11_000)).toEqual({ lives: 4, next: LIVES.regenSec - 1 });
    expect(livesNow({ lives: 5, nextLife: 0 }, 0, 1e9)).toEqual({ lives: 5, next: 0 });
    expect(fmtCountdown(605)).toBe('10:05');
  });
  it('띠: 쥐 + 깬 지역의 띠', () => {
    expect(unlockedZodiac(0)).toEqual(['rat']);
    expect(unlockedZodiac(5)).toEqual(['rat']);
    expect(unlockedZodiac(6)).toEqual(['rat', 'ox']);
    expect(unlockedZodiac(36)).toHaveLength(12);
    expect(unlockedZodiac(0, true)).toHaveLength(12);
  });
});

describe('테스트 모드 API (createLocalApi)', () => {
  it('시작 = 목숨 -1, 깨면 +1 · 최고 점수 · 별 · 해피코인, 다음 판이 열린다', async () => {
    const c = clock();
    const api = createLocalApi(mem(), 'k', { now: c.now });
    let s = await api.state();
    expect([s.lives, s.cleared, s.unlocked, s.endlessOpen]).toEqual([5, 0, ['rat'], false]);
    await expect(api.start(2, 'rat')).rejects.toThrow('locked stage');
    await expect(api.start(null, 'rat')).rejects.toThrow('locked endless');
    await expect(api.start(1, 'ox')).rejects.toThrow('locked character');
    await expect(api.start(1, 'cat')).rejects.toThrow('locked character');
    await expect(api.start(1, 'unicorn')).rejects.toThrow('bad character');
    const st = await api.start(1, 'rat');
    expect([st.lives, st.nextLife, st.stage]).toEqual([4, LIVES.regenSec, 1]);
    // 너무 빨리 끝냄
    const fast = await api.finish(makeReport(st, BOT[0].log));
    expect(fast).toMatchObject({ verified: false, reason: 'too fast' });
    c.add(BOT[0].ticks * 17);
    const f = await api.finish(makeReport(st, BOT[0].log));
    expect(f).toMatchObject({ verified: true, result: 'clear', score: BOT[0].score, stars: 3, best: BOT[0].score, newRecord: true, cleared: 1, lives: 5, lifeBack: true, gotCoin: true });
    // 해피코인 = 판 1개 + 이 판으로 깬 하루 미션 보상
    expect(f!.siaCoins).toBe(1 + f!.missions!.gained);
    expect(await api.finish(makeReport(st, BOT[0].log))).toMatchObject({ verified: false, reason: 'no run' });
    s = await api.state();
    expect([s.cleared, s.best['1'], s.stars['1'], s.total]).toEqual([1, BOT[0].score, 3, BOT[0].score]);
  });
  it('포기 = 실패 (점수 없음, 목숨은 안 돌려받음, 해피코인 1개), 목숨이 없으면 시작 못 함', async () => {
    const c = clock();
    const api = createLocalApi(mem(), 'k', { now: c.now });
    for (let i = 0; i < 5; i++) {
      const st = await api.start(1, 'rat');
      c.add(10_000);
      const g = await api.giveUp(makeReport(st, '2a'));
      expect(g).toMatchObject({ verified: true, result: 'fail', why: 'quit', score: 0, lifeBack: false, gotCoin: true });
    }
    expect((await api.state()).lives).toBe(0);
    await expect(api.start(1, 'rat')).rejects.toBeInstanceOf(ApiError);
    c.add(LIVES.regenSec * 1000);
    expect((await api.state()).lives).toBe(1);
    expect((await api.state()).siaCoins).toBe(5);
  });
  it('&all=1: 모든 판 · 끝없는 모드 · 띠가 열리고 목숨이 줄지 않는다', async () => {
    const api = createLocalApi(mem(), 'k', { all: true });
    const st = await api.start(null, 'pig');
    expect(st.lives).toBe(5);
    expect(st.stage).toBeNull();
    expect((await api.state()).endlessOpen).toBe(true);
  });
  it('고양이: 3지역을 깨야 살 수 있고 80 해피코인', async () => {
    const api = createLocalApi(mem(), 'k', { coins: 150 });
    expect(await api.buyCat()).toMatchObject({ ok: false, reason: 'condition' });
    const all = createLocalApi(mem(), 'k2', { all: true, coins: 150 });
    expect(await all.buyCat()).toMatchObject({ ok: true, siaCoins: 70 });
    expect(await all.ownedCat()).toBe(true);
  });
});

describe('서버 API (createSupabaseApi)', () => {
  const fake = (onFinish: () => { data: unknown; error: null | { message: string; context?: { status: number; json: () => Promise<unknown> } } }) => {
    const calls: { fn: string; args?: unknown }[] = [];
    const c: ServerClient = {
      rpc: async (fn, args) => { calls.push({ fn, args }); return { data: fn === 'walk_start' ? { run: 'r1', stage: 1, seed: 9, lives: 4, nextLife: 1200 } : { lives: 4, cleared: 0 }, error: null }; },
      functions: { invoke: async (name, opts) => { calls.push({ fn: name, args: opts.body }); return onFinish(); } },
      from: () => ({ select: () => ({ eq: () => ({ order: () => ({ limit: async () => ({ data: [{ place: 1, user_id: 'u', nickname: '가', value: 10, achieved_at: null }], error: null }) }) }) }) }),
    };
    return { c, calls };
  };
  it('start · finish 가 walk_start · walk-finish 를 부르고, 통신 실패면 보관했다 다시 보낸다', async () => {
    let fail = true;
    const { c, calls } = fake(() => (fail ? Promise.reject(new Error('net')) as never : { data: { verified: true, result: 'clear', stage: 1, score: 100 }, error: null }));
    const store = mem();
    const api = createSupabaseApi(c, 'u', store);
    const st = await api.start(1, 'rat');
    expect(calls[0]).toEqual({ fn: 'walk_start', args: { p_stage: 1, p_character: 'rat', p_rules: WALK_RULES } });
    expect(st).toEqual({ run: 'r1', stage: 1, seed: 9, lives: 4, nextLife: 1200 });
    expect(await api.finish(makeReport(st, '2a'))).toBeNull();
    expect(api.pendingCount()).toBe(1);
    fail = false;
    const s = await api.state();
    expect(s.pending).toBe(0);
    expect(calls.filter(x => x.fn === 'walk-finish')).toHaveLength(2);
    expect(calls.find(x => x.fn === 'walk-finish')?.args).toEqual({ runId: 'r1', log: '2a', rules: WALK_RULES });
    expect((await api.rankings('endless', true))[0]).toEqual({ place: 1, userId: 'u', nickname: '가', value: 10, achievedAt: null });
  });
  it('기기 저장이 막혀 보관하지 못해도 결과는 한 번 바로 보낸다', async () => {
    const { c, calls } = fake(() => ({ data: { verified: true, result: 'clear', stage: 1, score: 100 }, error: null }));
    const blocked: Store = { getItem: () => null, setItem: () => { throw new Error('quota'); }, removeItem: () => {} };
    expect(await createSupabaseApi(c, 'u', blocked).finish({ run: 'r1', log: '2a', rules: WALK_RULES })).toMatchObject({ verified: true, score: 100 });
    expect(calls.filter(x => x.fn === 'walk-finish')).toHaveLength(1);
  });
  it('서버가 거절하면 보관하지 않고 { verified: false, reason }', async () => {
    const { c } = fake(() => ({ data: null, error: { message: 'x', context: { status: 400, json: async () => ({ error: 'too fast' }) } } }));
    const api = createSupabaseApi(c, 'u', mem());
    const r = await api.finish({ run: 'r1', log: '2a', rules: WALK_RULES });
    expect(r).toMatchObject({ verified: false, reason: 'too fast' });
    expect(api.pendingCount()).toBe(0);
  });
});
