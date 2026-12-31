import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError, createLocalApi, createSupabaseApi, LIVES, refill, starsFor, type PangApi } from '../src/net/api';
import { autoplay } from './autoplay';
import { LEVELS } from '../../../supabase/functions/_shared/pang/levels.ts';

/** 테스트 모드 판을 자동으로 끝까지 둔 기록 (won 이 원하는 대로 나올 때까지 수 고르기를 바꾼다) */
function playRun(stage: number, seed: number, wantWin: boolean) {
  for (let k = 0; k < 60; k++) {
    const p = autoplay(LEVELS[stage - 1], seed, wantWin ? 0.1 * (k % 3) : 1, k + 1);
    if (p.won === wantWin) return p;
  }
  throw new Error('no run');
}
async function finishPlayed(api: PangApi, run: { run: string; seed: number }, stage: number, wantWin: boolean) {
  const p = playRun(stage, run.seed, wantWin);
  return { p, r: await api.finish(run.run, stage, { log: p.log, won: p.won, score: p.score }) };
}
const mem = () => { const m = new Map<string, string>(); return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) }; };

describe('테스트 모드 기록', () => {
  it('별은 서버와 같은 기준으로 계산한다', () => {
    const [s2, s3] = LEVELS[0].stars;
    expect(starsFor(1, false, 1e9)).toBe(0);
    expect(starsFor(1, true, s2 - 1)).toBe(1);
    expect(starsFor(1, true, s2)).toBe(2);
    expect(starsFor(1, true, s3)).toBe(3);
  });
  it('열린 스테이지만 시작하고, 너무 빨리 끝낸 판은 거절한다', async () => {
    let t = 0;
    const api = createLocalApi(mem(), 'k', () => t);
    await expect(api.start(2)).rejects.toThrow(ApiError);
    const a = await api.start(1);
    // 0.1초: 한 번만 바꿔도 너무 빠르다 (1초였을 때는 시드에 따라 두 번 바꿔 깨는 판이면 통과해 가끔 실패했다)
    t = 100;
    await expect(finishPlayed(api, a, 1, true)).rejects.toThrow('too fast');
    const b = await api.start(1);
    t = 60_000;
    // 지어낸 기록 · 점수는 받지 않는다 (서버와 같은 다시 돌리기)
    await expect(api.finish(b.run, 1, { log: [[0, 0, 0, 1]], won: true, score: 3_000_000 })).rejects.toThrow(ApiError);
    await expect(api.finish(b.run, 1, { log: [], won: true, score: 3_000_000 })).rejects.toThrow('bad log');
    const { p, r } = await finishPlayed(api, b, 1, true);
    expect(r.stars).toBe(p.stars);
    expect(r.best).toBe(p.score);
    expect(r.match).toBe(true);
    expect(r.gotCoin).toBe(true);
    await expect(api.finish(b.run, 1, { log: p.log, won: true, score: p.score })).rejects.toThrow('bad run');
    expect((await api.start(2)).run).toBeTruthy();
  });
  it('기기 점수가 달라도 서버(다시 돌린) 결과로 기록한다', async () => {
    let t = 0;
    const api = createLocalApi(mem(), 'k', () => t);
    const a = await api.start(1);
    t = 60_000;
    const p = playRun(1, a.seed, true);
    const r = await api.finish(a.run, 1, { log: p.log, won: true, score: 3_000_000 });
    expect(r.match).toBe(false);
    expect(r.best).toBe(p.score);
  });
});

describe('목숨', () => {
  // 판 시드는 Math.random — 시드에 따라 2판을 일부러 질 수 없는 판이 드물게 나와 (≈0.3%) 고정한다
  beforeEach(() => { vi.spyOn(Math, 'random').mockReturnValue(0.123); });
  afterEach(() => { vi.restoreAllMocks(); });
  it('시작마다 1개 쓰고, 처음 깬 판만 1개 돌려받는다', async () => {
    let t = 0;
    const api = createLocalApi(mem(), 'k', () => t);
    expect((await api.state()).lives).toBe(5);
    const a = await api.start(1);
    expect(a.lives).toBe(4);
    expect(a.nextLife).toBe(LIVES.regenSec);
    t = 60_000;
    const { r } = await finishPlayed(api, a, 1, true);
    expect(r.lifeBack).toBe(true);
    expect(r.lives).toBe(5);
    // 이미 깬 판 · 진 판은 돌려받지 않는다
    const b = await api.start(1);
    t = 120_000;
    expect((await finishPlayed(api, b, 1, true)).r.lifeBack).toBe(false);
    const c = await api.start(2);
    t = 180_000;
    const lost = (await finishPlayed(api, c, 2, false)).r;
    expect(lost.lifeBack).toBe(false);
    expect(lost.lives).toBe(3);
  });
  it('다 쓰면 시작할 수 없고 20분마다 1개 찬다', async () => {
    let t = 0;
    const api = createLocalApi(mem(), 'k', () => t);
    for (let i = 0; i < 5; i++) await api.start(1);
    await expect(api.start(1)).rejects.toThrow('no lives');
    t = LIVES.regenSec * 1000 - 1;
    expect((await api.state()).lives).toBe(0);
    t = LIVES.regenSec * 1000;
    const s = await api.state();
    expect(s.lives).toBe(1);
    expect(s.nextLife).toBe(LIVES.regenSec);
    t = LIVES.regenSec * 1000 * 10;
    expect((await api.state()).lives).toBe(5);
    expect((await api.state()).nextLife).toBe(0);
  });
  it('refill 은 최대를 넘지 않는다', () => {
    expect(refill(5, 123, 1e9)).toEqual({ lives: 5, at: null, next: 0 });
    expect(refill(3, 0, LIVES.regenSec * 1500).lives).toBe(4);
  });
  it('관리자는 목숨이 줄지 않고 모든 판을 시작한다', async () => {
    const api = createLocalApi(mem(), 'k', () => 0, true);
    expect((await api.state()).admin).toBe(true);
    for (let i = 0; i < 8; i++) expect((await api.start(100)).lives).toBe(5);
  });
});

describe('테마 (테스트 모드)', () => {
  it('해피코인 40개로 사고, 산 것만 쓸 수 있다', async () => {
    const api = createLocalApi(mem(), 'k', () => 0, false, 110);
    expect(await api.themes()).toEqual({ owned: [], current: 'basic', price: 40, siaCoins: 110 });
    await expect(api.setTheme('gem')).rejects.toThrow('not owned');
    expect(await api.buyTheme('xmas')).toMatchObject({ ok: true, owned: ['xmas'], current: 'xmas', siaCoins: 70 });
    expect(await api.buyTheme('xmas')).toMatchObject({ ok: false, reason: 'owned', siaCoins: 70 });
    expect(await api.buyTheme('gem')).toMatchObject({ ok: true, siaCoins: 30, current: 'gem' });
    expect(await api.buyTheme('neon')).toMatchObject({ ok: false, reason: 'coin', siaCoins: 30 });
    expect(await api.setTheme('basic')).toBe('basic');
    expect(await api.setTheme('xmas')).toBe('xmas');
    await expect(api.buyTheme('nope')).rejects.toThrow('bad theme');
    expect((await api.state()).siaCoins).toBe(30);
  });
  it('서버 답 정리', async () => {
    const calls: [string, unknown][] = [];
    const api = createSupabaseApi({ rpc: (fn: string, args?: Record<string, unknown>) => { calls.push([fn, args]); return Promise.resolve({ data: fn === 'pang_buy_theme' ? { ok: false, reason: 'coin', owned: ['wood'], current: 'wood', price: 50, siaCoins: '12' } : { current: 'wood' }, error: null }); } });
    expect(await api.buyTheme('neon')).toEqual({ ok: false, reason: 'coin', owned: ['wood'], current: 'wood', price: 50, siaCoins: 12 });
    expect(await api.setTheme('wood')).toBe('wood');
    expect(calls).toEqual([['pang_buy_theme', { p_theme: 'neon' }], ['pang_set_theme', { p_theme: 'wood' }]]);
  });
});

describe('못 보낸 결과 보관', () => {
  const store = () => { const m = new Map<string, string>(); return { m, getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) }; };
  type Reply = { status: number; error: string } | 'throw' | null;
  const client = (replies: Reply[]) => {
    const sent: Record<string, unknown>[] = [];
    return {
      sent,
      rpc: () => Promise.resolve({ data: {}, error: null }),
      functions: { invoke: async (_n: string, o: { body: unknown }) => {
        sent.push(o.body as Record<string, unknown>);
        const r = replies.shift() ?? null;
        if (r === 'throw') throw new Error('network');
        return r ? { data: null, error: { message: 'x', context: { status: r.status, json: async () => ({ error: r.error }) } } } : { data: { stars: 2, best: 10 }, error: null };
      } },
    };
  };
  const rep = { log: [[0, 0, 0, 1]], won: true, score: 10 };
  const kept = (s: ReturnType<typeof store>) => JSON.parse(s.m.get('siapang:pending:u1') ?? '[]').length;

  it('통신 실패면 남아 있다가 페이지를 새로 열 때 같은 내용으로 다시 간다', async () => {
    const s = store(), c = client(['throw', { status: 503, error: 'auth unavailable' }]);
    await expect(createSupabaseApi(c, 'u1', s).finish('r1', 3, rep)).rejects.toThrow('network');
    expect(kept(s)).toBe(1);
    const again = createSupabaseApi(c, 'u1', s);
    expect(await again.flush!()).toBe(0);
    expect(kept(s)).toBe(1);
    expect(await again.flush!()).toBe(1);
    expect(kept(s)).toBe(0);
    expect(c.sent[2]).toEqual(c.sent[0]);
  });
  it('받았거나 까닭 있는 거절이면 지우고, 다른 사람의 것은 보내지 않는다', async () => {
    const s = store(), c = client([null, { status: 409, error: 'bad run' }, 'throw']);
    const api = createSupabaseApi(c, 'u1', s);
    await api.finish('r1', 3, rep);
    expect(kept(s)).toBe(0);
    await expect(api.finish('r2', 3, rep)).rejects.toThrow('bad run');
    expect(kept(s)).toBe(0);
    await expect(api.finish('r3', 3, rep)).rejects.toThrow('network');
    expect(await createSupabaseApi(c, 'u2', s).flush!()).toBe(0);
    expect(c.sent.length).toBe(3);
  });
});
