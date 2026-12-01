import { describe, expect, it } from 'vitest';
import { ApiError, createLocalApi, createSupabaseApi, weekOf, type ServerClient, type Store } from '../src/net/api.ts';
import { botGame } from '../src/bot.ts';
import { encodeLog, SWIPE_RULES } from '../src/rules.ts';
import { BIG_START } from '../src/net/local.ts';

const mem = (): Store & { m: Map<string, string> } => {
  const m = new Map<string, string>();
  return { m, getItem: k => m.get(k) ?? null, setItem: (k, v) => void m.set(k, v), removeItem: k => void m.delete(k) };
};

describe('주 (월요일 시작, 한국 시간)', () => {
  it('일요일 밤과 월요일 새벽', () => {
    expect(weekOf(Date.parse('2026-11-29T14:00:00Z'))).toBe('2026-11-23');   // 한국 일요일 23시
    expect(weekOf(Date.parse('2026-11-29T15:00:00Z'))).toBe('2026-11-30');   // 한국 월요일 0시
  });
});

describe('테스트 모드 기록', () => {
  it('끝난 판을 다시 돌려 최고 점수 · 시아코인을 정한다', async () => {
    let t = 0;
    const api = createLocalApi(mem(), 'k', () => t, () => 42);
    const { run, seed } = await api.start();
    const { state, moves } = botGame(seed, 1);
    const log = encodeLog(moves);
    t = 600_000;
    const r = await api.finish({ run, seed, log, score: state.score, rules: SWIPE_RULES });
    expect(r!.verified).toBe(true);
    expect(r!.bestTile).toBe(state.maxTile);
    expect(r!.best).toBe(state.score);
    expect(r!.newBest).toBe(true);
    expect((await api.state()).best).toBe(state.score);
    await expect(api.finish({ run, seed, log, score: state.score, rules: SWIPE_RULES })).rejects.toThrow('no run');
  });
  it('너무 빨리 끝낸 판 · 점수가 다른 판', async () => {
    let t = 0;
    const api = createLocalApi(mem(), 'k', () => t, () => 7);
    const a = await api.start();
    const g = botGame(a.seed, 1);
    const log = encodeLog(g.moves);
    t = 1000;
    await expect(api.finish({ ...a, log, score: g.state.score, rules: SWIPE_RULES })).rejects.toThrow(ApiError);
    const b = await api.start();
    t = 2_000_000;
    const r = await api.finish({ ...b, log, score: g.state.score + 1, rules: SWIPE_RULES });
    expect(r!.verified).toBe(false);
    expect(r!.best).toBe(0);
  });
});

describe('서버 제출', () => {
  const report = { run: '00000000-0000-0000-0000-000000000001', seed: 1, log: '0123', score: 1, rules: SWIPE_RULES };
  const client = (fn: () => Promise<{ data: unknown; error: { message: string; context?: { status?: number } } | null }>): ServerClient => ({
    rpc: async () => ({ data: null, error: null }),
    functions: { invoke: fn },
  });
  it('통신 실패면 보관했다가 다시 보낸다', async () => {
    const store = mem();
    let fail = true;
    const api = createSupabaseApi(client(async () => (fail ? { data: null, error: { message: 'fetch failed' } } : { data: { score: 1, verified: true, best: 1 }, error: null })), 'u', store);
    expect(await api.finish(report)).toBeNull();
    expect(store.m.get('siaswipe:pending:u')).toContain(report.run);
    fail = false;
    expect(await api.flush()).toBe(1);
    expect(store.m.has('siaswipe:pending:u')).toBe(false);
  });
  it('로그인이 만료(401)되면 버리지 않고 보관한다', async () => {
    const store = mem();
    const api = createSupabaseApi(client(async () => ({ data: null, error: { message: 'Invalid JWT', context: { status: 401 } } })), 'u', store);
    expect(await api.finish(report)).toBeNull();
    expect(store.m.get('siaswipe:pending:u')).toContain(report.run);
  });
  it('게이트웨이의 일시 4xx(429 등, 까닭 모름)는 버리지 않고 보관한다', async () => {
    const store = mem();
    const api = createSupabaseApi(client(async () => ({ data: null, error: { message: 'Too Many Requests', context: { status: 429 } } })), 'u', store);
    expect(await api.finish(report)).toBeNull();
    expect(store.m.get('siaswipe:pending:u')).toContain(report.run);
  });
  it('keep 은 보내기 전에 먼저 보관한다', () => {
    const store = mem();
    const api = createSupabaseApi(client(async () => ({ data: null, error: null })), 'u', store);
    api.keep(report);
    expect(store.m.get('siaswipe:pending:u')).toContain(report.run);
  });
  it('서버가 거절하면 버린다', async () => {
    const store = mem();
    const api = createSupabaseApi(client(async () => ({ data: null, error: { message: 'x', context: { status: 400, json: async () => ({ error: 'bad move' }) } } })), 'u', store);
    await expect(api.finish(report)).rejects.toThrow('bad move');
    expect(store.m.has('siaswipe:pending:u')).toBe(false);
  });
});

describe('개발용 시작 판 (&big=1)', () => {
  it('같은 시작 판으로 다시 돌려 확인한다', async () => {
    let t = 0;
    const api = createLocalApi(mem(), 'k', () => t, () => 3, null, BIG_START);
    const { run, seed } = await api.start();
    const { replay, canMove, move, newGame } = await import('../src/rules.ts');
    let st = newGame(seed, BIG_START);
    const dirs: (0 | 1 | 2 | 3)[] = [];
    while (!st.over) { const d = ([0, 1, 2, 3] as const).find(x => canMove(st.board, x))!; dirs.push(d); st = move(st, d).state; }
    expect(replay(seed, dirs, BIG_START)).toEqual(st);
    t = 3_600_000;
    const r = await api.finish({ run, seed, log: encodeLog(dirs), score: st.score, rules: SWIPE_RULES });
    expect(r!.verified).toBe(true);
    expect(r!.bestTile).toBeGreaterThanOrEqual(384);
  });
});

describe('서버 답 정리', () => {
  it('숫자 글자 · 빠진 칸', async () => {
    const { normalizeInfo, normalizeFinish } = await import('../src/net/api.ts');
    expect(normalizeInfo({ best: '12', bestTile: 96, weekTop: { name: 'a', score: 0 } })).toEqual({ best: 12, bestAt: null, bestTile: 96, weekBest: 0, siaCoins: 0, weekTop: null });
    expect(normalizeFinish({ score: 9, verified: false, bestTile: '48', rank: null })).toMatchObject({ score: 9, verified: false, bestTile: 48, rank: null, weekRank: null });
  });
});

describe('테마 (테스트 모드)', () => {
  it('시아코인 50개로 사고, 산 것만 쓸 수 있다', async () => {
    const st = mem();
    const api = createLocalApi(st, 'k', () => 0, undefined, 120);
    expect(await api.themes()).toEqual({ owned: [], current: 'basic', price: 50, siaCoins: 120 });
    await expect(api.setTheme('gem')).rejects.toThrow('not owned');
    const a = await api.buyTheme('gem');
    expect(a).toMatchObject({ ok: true, owned: ['gem'], current: 'gem', siaCoins: 70 });
    expect(await api.buyTheme('gem')).toMatchObject({ ok: false, reason: 'owned', siaCoins: 70 });
    expect(await api.buyTheme('xmas')).toMatchObject({ ok: true, siaCoins: 20, current: 'xmas' });
    expect(await api.buyTheme('neon')).toMatchObject({ ok: false, reason: 'coin', siaCoins: 20 });
    expect(await api.setTheme('basic')).toBe('basic');
    expect(await api.setTheme('gem')).toBe('gem');
    await expect(api.buyTheme('nope')).rejects.toThrow('bad theme');
    expect((await api.state()).siaCoins).toBe(20);
  });
  it('서버 답 정리', async () => {
    const calls: [string, unknown][] = [];
    const c: ServerClient = {
      rpc: (fn, args) => { calls.push([fn, args]); return Promise.resolve({ data: fn === 'swipe_buy_theme' ? { ok: false, reason: 'coin', owned: ['wood'], current: 'wood', price: 50, siaCoins: '12' } : { current: 'wood' }, error: null }); },
      functions: { invoke: () => Promise.resolve({ data: null, error: null }) },
    };
    const api = createSupabaseApi(c, 'u', mem());
    expect(await api.buyTheme('neon')).toEqual({ ok: false, reason: 'coin', owned: ['wood'], current: 'wood', price: 50, siaCoins: 12 });
    expect(await api.setTheme('wood')).toBe('wood');
    expect(calls).toEqual([['swipe_buy_theme', { p_theme: 'neon' }], ['swipe_set_theme', { p_theme: 'wood' }]]);
  });
});
