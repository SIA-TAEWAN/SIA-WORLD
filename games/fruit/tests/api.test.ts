import { describe, expect, it } from 'vitest';
import { ApiError, createLocalApi, createSupabaseApi, weekOf, type ServerClient, type Store } from '../src/net/api.ts';
import { World } from '../src/game/world.ts';
import { FRUIT_RULES } from '../src/rules.ts';

/** 시드로 한 판을 조금 해 본 기록 */
function played(seed: number) {
  const w = new World(seed);
  for (let i = 0; i < 30 && !w.over; i++) { w.drop(40 + ((i * 53) % 320)); for (let t = 0; t < 45; t++) w.step(); }
  return { log: w.log.slice(), score: w.score, merges: w.merges, maxChain: w.maxChain, topFruit: w.topFruit };
}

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
  it('끝난 판을 검사해 최고 점수 · 도감 · 해피코인을 정한다', async () => {
    let t = 0;
    const api = createLocalApi(mem(), 'k', () => t, () => 42);
    const { run, seed } = await api.start();
    const g = played(seed);
    t = 600_000;
    const r = await api.finish({ run, seed, ...g, rules: FRUIT_RULES });
    expect(r!.verified).toBe(true);
    expect(r!.best).toBe(g.score);
    expect(r!.newBest).toBe(g.score > 0);
    expect(r!.topFruit).toBe(g.topFruit);
    expect(r!.gotCoin).toBe(true);
    const st = await api.state();
    expect(st.best).toBe(g.score);
    expect(st.topFruit).toBe(g.topFruit);
    await expect(api.finish({ run, seed, ...g, rules: FRUIT_RULES })).rejects.toThrow('no run');
  });
  it('너무 빨리 끝낸 판 · 낼 수 없는 점수 · 다른 과일 순서는 기록에 넣지 않는다', async () => {
    let t = 0;
    const api = createLocalApi(mem(), 'k', () => t, () => 7);
    const g = played(7);
    const a = await api.start();
    t = 1000;
    expect((await api.finish({ ...a, ...g, rules: FRUIT_RULES }))!.verified).toBe(false);
    const b = await api.start();
    t = 2_000_000;
    const r = await api.finish({ ...b, ...g, score: 999_999, rules: FRUIT_RULES });
    expect(r!.verified).toBe(false);
    expect(r!.best).toBe(0);
    expect(r!.gotCoin).toBe(false);
    const c = await api.start();
    t = 4_000_000;
    expect((await api.finish({ ...c, ...played(8), rules: FRUIT_RULES }))!.verified).toBe(false);
    const d = await api.start();
    await expect(api.finish({ ...d, ...g, log: [[1, 9, 0]], rules: FRUIT_RULES })).rejects.toThrow(ApiError);
  });
});

describe('서버 제출', () => {
  const report = { run: '00000000-0000-0000-0000-000000000001', seed: 1, log: [[200, 1, 0]] as [number, number, number][], score: 1, merges: 1, maxChain: 1, topFruit: 2, rules: FRUIT_RULES };
  const client = (fn: () => Promise<{ data: unknown; error: { message: string; context?: { status?: number } } | null }>): ServerClient => ({
    rpc: async () => ({ data: null, error: null }),
    functions: { invoke: fn },
  });
  it('통신 실패면 보관했다가 다시 보낸다', async () => {
    const store = mem();
    let fail = true;
    const api = createSupabaseApi(client(async () => (fail ? { data: null, error: { message: 'fetch failed' } } : { data: { score: 1, verified: true, best: 1 }, error: null })), 'u', store);
    expect(await api.finish(report)).toBeNull();
    expect(store.m.get('siafruit:pending:u')).toContain(report.run);
    fail = false;
    expect(await api.flush()).toBe(1);
    expect(store.m.has('siafruit:pending:u')).toBe(false);
  });
  it('로그인이 만료(401)되면 버리지 않고 보관한다', async () => {
    const store = mem();
    const api = createSupabaseApi(client(async () => ({ data: null, error: { message: 'Invalid JWT', context: { status: 401 } } })), 'u', store);
    expect(await api.finish(report)).toBeNull();
    expect(store.m.get('siafruit:pending:u')).toContain(report.run);
  });
  it('게이트웨이의 일시 4xx(429 등, 까닭 모름)는 버리지 않고 보관한다', async () => {
    const store = mem();
    const api = createSupabaseApi(client(async () => ({ data: null, error: { message: 'Too Many Requests', context: { status: 429 } } })), 'u', store);
    expect(await api.finish(report)).toBeNull();
    expect(store.m.get('siafruit:pending:u')).toContain(report.run);
  });
  it('keep 은 보내기 전에 먼저 보관한다', () => {
    const store = mem();
    const api = createSupabaseApi(client(async () => ({ data: null, error: null })), 'u', store);
    api.keep(report);
    expect(store.m.get('siafruit:pending:u')).toContain(report.run);
  });
  it('서버가 거절하면 버린다', async () => {
    const store = mem();
    const api = createSupabaseApi(client(async () => ({ data: null, error: { message: 'x', context: { status: 400, json: async () => ({ error: 'bad move' }) } } })), 'u', store);
    await expect(api.finish(report)).rejects.toThrow('bad move');
    expect(store.m.has('siafruit:pending:u')).toBe(false);
  });
});

describe('테마 (테스트 모드)', () => {
  it('해피코인 40개로 사고, 산 것만 쓸 수 있다', async () => {
    const st = mem();
    const api = createLocalApi(st, 'k', () => 0, undefined, 110);
    expect(await api.themes()).toEqual({ owned: [], current: 'basic', price: 40, siaCoins: 110 });
    await expect(api.setTheme('gem')).rejects.toThrow('not owned');
    const a = await api.buyTheme('gem');
    expect(a).toMatchObject({ ok: true, owned: ['gem'], current: 'gem', siaCoins: 70 });
    expect(await api.buyTheme('gem')).toMatchObject({ ok: false, reason: 'owned', siaCoins: 70 });
    expect(await api.buyTheme('xmas')).toMatchObject({ ok: true, siaCoins: 30, current: 'xmas' });
    expect(await api.buyTheme('neon')).toMatchObject({ ok: false, reason: 'coin', siaCoins: 30 });
    expect(await api.setTheme('basic')).toBe('basic');
    expect(await api.setTheme('gem')).toBe('gem');
    await expect(api.buyTheme('nope')).rejects.toThrow('bad theme');
    expect((await api.state()).siaCoins).toBe(30);
  });
  it('서버 답 정리', async () => {
    const calls: [string, unknown][] = [];
    const c: ServerClient = {
      rpc: (fn, args) => { calls.push([fn, args]); return Promise.resolve({ data: fn === 'fruit_buy_theme' ? { ok: false, reason: 'coin', owned: ['wood'], current: 'wood', price: 50, siaCoins: '12' } : { current: 'wood' }, error: null }); },
      functions: { invoke: () => Promise.resolve({ data: null, error: null }) },
    };
    const api = createSupabaseApi(c, 'u', mem());
    expect(await api.buyTheme('neon')).toEqual({ ok: false, reason: 'coin', owned: ['wood'], current: 'wood', price: 50, siaCoins: 12 });
    expect(await api.setTheme('wood')).toBe('wood');
    expect(calls).toEqual([['fruit_buy_theme', { p_theme: 'neon' }], ['fruit_set_theme', { p_theme: 'wood' }]]);
  });
});
