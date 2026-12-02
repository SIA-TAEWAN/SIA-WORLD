import { describe, expect, it } from 'vitest';
import { noStats } from '../src/data/monuments';
import { cleanStats } from '../src/net/api';
import { ApiError, createLocalApi, createSupabaseApi, type RpcClient, type Store } from '../src/net/api';
import { newVillage } from '../src/game/rules';

const memory = (): Store => {
  const m = new Map<string, string>();
  return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => void m.set(k, v), removeItem: (k) => void m.delete(k) };
};

describe('테스트 모드 (LocalApi)', () => {
  it('짓기 → 기다리기 → 수확 → 목표, 새로 열어도 그대로', async () => {
    const store = memory();
    let t = 1_700_000_000_000;
    const api = createLocalApi(store, () => t);
    let s = await api.load();
    expect(s.buildings).toHaveLength(1);
    const r = await api.build('paddy', 6, 6);
    expect(r.state.profile.resources.wood).toBe(40);
    await expect(api.build('paddy', 6, 6)).rejects.toThrow(new ApiError('occupied'));
    await expect(api.claimGoal()).rejects.toThrow('not done');
    t += 3600_000;
    s = await api.load();
    expect(s.buildings.find((b) => b.id === r.id)!.state).toBe('done');
    const h = await api.harvest([r.id]);
    expect(h.harvest.per[r.id]).toBe(59);
    s = await api.claimGoal();
    expect(s.profile.goal).toBe(1);
    s = await api.move(r.id, 7, 7);
    // 거절된 요청은 저장하지 않는다
    await expect(api.move(r.id, 9, 9)).rejects.toThrow('occupied');
    const again = createLocalApi(store, () => t);
    expect(await again.load()).toEqual(s);
    expect(again.now()).toBe(t);
  });

  it('?fast: 시간을 빨리 돌리고, 새로 열어도 뒤로 가지 않는다', async () => {
    const store = memory();
    let t = 1000_000;
    const api = createLocalApi(store, () => t, 60);
    await api.build('paddy', 6, 6);
    t += 1000;
    expect(api.now()).toBe(1000_000 + 60_000);
    expect((await api.load()).buildings[1].state).toBe('done');
    const again = createLocalApi(store, () => t, 60);
    expect(again.now()).toBe(1000_000 + 60_000);
    t += 500;
    expect(again.now()).toBe(1000_000 + 60_000 + 30_000);
  });
});

describe('테스트 모드: 랭킹 · 구경 · 칭찬 · 이름', () => {
  it('이웃 마을 셋과 내 마을', async () => {
    const t = Date.UTC(2026, 10, 20, 3, 0, 0);
    const api = createLocalApi(memory(), () => t, 1, { id: 'me', name: '나' });
    const s0 = await api.load();
    expect(s0.profile.prosperity).toBe(1);
    const rk = await api.ranking();
    expect(rk.total).toBe(4);
    expect(rk.rows.map((r) => r.place)).toEqual([1, 2, 3, 4]);
    for (let i = 1; i < rk.rows.length; i++) expect(rk.rows[i - 1].prosperity).toBeGreaterThanOrEqual(rk.rows[i].prosperity);
    expect(rk.mine).toMatchObject({ userId: 'me', nickname: '나' });
    const top = rk.rows[0];
    const v = await api.visit(top.userId);
    expect(v).toMatchObject({ userId: top.userId, mine: false, praised: false, praiseLeft: 5, prosperity: top.prosperity });
    expect(v.buildings.length).toBeGreaterThan(5);
    expect(v).not.toHaveProperty('resources');
    const r = await api.praise(top.userId);
    expect(r.state.profile.resources.coin).toBe(10);
    expect(r.visit).toMatchObject({ praised: true, praiseLeft: 4, prosperity: top.prosperity + 2 });
    await expect(api.praise(top.userId)).rejects.toThrow('already praised');
    await expect(api.praise('me')).rejects.toThrow('self');
    await expect(api.visit('nobody')).rejects.toThrow('no village');
    expect((await api.rename('달빛 마을')).profile.name).toBe('달빛 마을');
    await expect(api.rename('<b>')).rejects.toThrow('bad name');
    expect((await api.visit('me')).mine).toBe(true);
  });
});

describe('테스트 모드: 기념물', () => {
  it('들어올 때와 [기념물] 화면에서 열린다', async () => {
    const t = Date.UTC(2026, 10, 20, 3, 0, 0);
    const stats = { ...noStats(), tank_wins: 3, surv_field: 1 };
    const api = createLocalApi(memory(), () => t, 1, { id: 'me', name: '나' }, stats);
    const s = await api.load();
    expect(s.monuments).toEqual(['mon_tank1', 'mon_surv_field']);
    expect(s.buildings.filter((b) => b.state === 'stored').map((b) => b.type)).toEqual(['mon_tank1', 'mon_surv_field']);
    stats.tank_wins = 10;
    const r = await api.monuments();
    expect(r.state.monuments).toEqual(['mon_tank1', 'mon_tank10', 'mon_surv_field']);
    expect(r.stats.tank_wins).toBe(10);
    expect((await api.load()).buildings.filter((b) => b.state === 'stored')).toHaveLength(3);
    expect(cleanStats({ tank_wins: '4', def_3: 1, x: 9 })).toMatchObject({ tank_wins: 4, def_3: 1, volley_wins: 0 });
  });
});

describe('서버 (SupabaseApi)', () => {
  const answer = (now: number) => ({ now, ...newVillage(now, 'h') });
  type Reply = { data: unknown; error: unknown };
  /** 가짜 서버: RPC 는 'village_…' 이름 그대로, Edge Function village-action 은 'act:<동작>' 으로 한 곳에서 답한다 */
  const fake = (answerOf: (fn: string, args: unknown) => Reply | Promise<Reply>): RpcClient => ({
    rpc: (fn, args) => Promise.resolve(answerOf(fn, args)) as Promise<{ data: unknown; error: { code?: string; message?: string } | null }>,
    functions: {
      invoke: (name, opts) => {
        const body = opts.body as { action: string; args: unknown[] };
        return Promise.resolve(answerOf(name === 'village-action' ? `act:${body.action}` : name, body.args));
      },
    },
  });
  /** Edge Function 의 400 { error } (supabase-js FunctionsHttpError 의 context = 응답) */
  const rejected = (status: number, error: string): Reply => ({ data: null, error: { context: { status, json: () => Promise.resolve({ error }) } } });

  it('서버 시각으로 기기 시계와의 차이를 맞춘다 · 상태를 바꾸는 동작은 village-action (예전 RPC 인자 순서)', async () => {
    let device = 5000;
    const calls: [string, unknown][] = [];
    const sb = fake((fn, args) => {
      calls.push([fn, args]);
      device += 200; // 오가는 데 200ms
      return { data: { ...answer(100_000), id: 'new', harvest: { per: { a: 3 }, gained: { rice: 3 }, exp: 0, lost: 2 } }, error: null };
    });
    const api = createSupabaseApi(sb, 1000, () => device);
    expect(api.now()).toBe(5000);
    const s = await api.load();
    expect(s.buildings[0]).toMatchObject({ id: 'h', type: 'hall' });
    // 서버 시각 100000 은 보낸 때(5000)와 받은 때(5200)의 가운데(5100)로 본다
    expect(api.now()).toBe(100_000 + 100);
    device += 1000;
    expect(api.now()).toBe(101_100);
    expect((await api.build('paddy', 6, 7)).id).toBe('new');
    expect((await api.harvest(['a'])).harvest).toEqual({ per: { a: 3 }, gained: { rice: 3 }, exp: 0, lost: 2, rooster: 0, master: null });
    await api.move('a', 1, 2);
    await api.upgrade('a');
    await api.claimGoal();
    await api.assign('ox', null);
    await api.visit('u2');
    const pr = await api.praise('u2');
    expect(pr.visit.userId).toBe('');
    expect(calls).toEqual([
      ['act:state', [false]],
      ['act:build', ['paddy', 6, 7]],
      ['act:harvest', [['a']]],
      ['act:move', ['a', 1, 2]],
      ['act:upgrade', ['a']],
      ['act:claim_goal', []],
      ['act:assign', ['ox', null]],
      // 구경은 SQL 그대로, 칭찬은 village-action (148)
      ['village_visit', { p_user: 'u2' }],
      ['act:praise', ['u2']],
    ]);
  });

  it('규칙이 거절하면 ApiError(까닭), 통신 문제 · 5xx · 시간 초과면 network', async () => {
    await expect(createSupabaseApi(fake(() => rejected(400, 'not enough'))).upgrade('a')).rejects.toThrow(new ApiError('not enough'));
    await expect(createSupabaseApi(fake(() => rejected(401, 'need login'))).load()).rejects.toThrow(new ApiError('need login'));
    for (const bad of [rejected(500, 'server error'), rejected(503, 'busy'), { data: null, error: { message: 'Failed to send a request' } }]) {
      const e = await createSupabaseApi(fake(() => bad)).load().catch((x: unknown) => x);
      expect(e).not.toBeInstanceOf(ApiError);
      expect((e as Error).message).toBe('network');
    }
    const slow = fake(() => new Promise<Reply>(() => undefined));
    await expect(createSupabaseApi(slow, 30, undefined, '', 30).load()).rejects.toThrow('network');
    const thrown = fake(() => Promise.reject(new Error('boom')));
    await expect(createSupabaseApi(thrown).load()).rejects.toThrow('network');
    // RPC(구경)의 거절은 예전처럼 P0001
    const rpcReject = fake(() => ({ data: null, error: { code: 'P0001', message: 'no village' } }));
    await expect(createSupabaseApi(rpcReject).visit('u2')).rejects.toThrow(new ApiError('no village'));
    // 칭찬(148: village-action)의 거절은 400 { error } — 글자는 예전 village_praise 와 같다
    for (const why of ['self', 'no village', 'already praised', 'praise limit']) {
      await expect(createSupabaseApi(fake(() => rejected(400, why))).praise('u2')).rejects.toThrow(new ApiError(why));
    }
  });

  it('게임에 들어올 때만 entry = true (관리자 10,000 은 그때만, 059)', async () => {
    const args: unknown[] = [];
    const api = createSupabaseApi(fake((_fn, a) => (args.push(a), { data: answer(1000), error: null })));
    await api.load(true);
    await api.load();
    await api.load(false);
    expect(args).toEqual([[true], [false], [false]]);
  });

  it('고양이 사기 (077): buy_character(village, cat) → 샀으면 마을을 다시 읽는다 · 조건 미달은 그대로', async () => {
    const calls: [string, unknown][] = [];
    let reply: Record<string, unknown> = { ok: false, reason: 'condition', have: 1, need: 3, siaCoins: 50, price: 100 };
    const sb = fake((fn, a) => (calls.push([fn, a]), { data: fn === 'buy_character' ? reply : { ...answer(1000), catOwned: true, sia: 0 }, error: null }));
    const api = createSupabaseApi(sb);
    let r = await api.buyCat();
    expect(r).toEqual({ result: { ok: false, reason: 'condition', have: 1, need: 3, siaCoins: 50, price: 100 }, state: null });
    expect(calls).toEqual([['buy_character', { p_game: 'village', p_id: 'cat' }]]);
    reply = { ok: true, siaCoins: 0, price: 100 };
    r = await api.buyCat();
    expect(r.result.ok).toBe(true);
    expect(r.state?.catOwned).toBe(true);
    expect(calls.map((c) => c[0])).toEqual(['buy_character', 'buy_character', 'act:state']);
    const bad = fake(() => ({ data: null, error: { code: 'P0001', message: 'need login' } }));
    expect((await createSupabaseApi(bad).buyCat()).result.reason).toBe('login');
  });

  it('고양이 사기: 답을 못 받으면(통신 끊김) 마을을 다시 읽어 산 것이 보이면 산 것으로 · 아니면 network', async () => {
    let owned = true;
    const sb = fake((fn) =>
      fn === 'buy_character'
        ? { data: null, error: { message: 'Failed to fetch' } }
        : { data: { ...answer(1000), catOwned: owned, sia: owned ? 20 : 120 }, error: null });
    const api = createSupabaseApi(sb);
    let r = await api.buyCat();
    expect(r.result).toEqual({ ok: true, siaCoins: 20, price: 100 });
    expect(r.state?.catOwned).toBe(true);
    owned = false;
    r = await api.buyCat();
    expect(r.result).toEqual({ ok: false, reason: 'network' });
    expect(r.state).toMatchObject({ catOwned: false, sia: 120 });
    // 다시 읽기도 실패하면 상태 없이 network
    const down = fake(() => ({ data: null, error: { message: 'Failed to fetch' } }));
    expect(await createSupabaseApi(down).buyCat()).toEqual({ result: { ok: false, reason: 'network' }, state: null });
  });

  it('고양이 사기 (테스트 모드): 땅 3단계 · 시아코인 100', async () => {
    const t = 1_700_000_000_000;
    const api = createLocalApi(memory(), () => t);
    await api.load();
    expect((await api.buyCat()).result).toMatchObject({ ok: false, reason: 'condition', have: 0, need: 3 });
    const st = createLocalApi(memory(), () => t);
    const store = memory();
    const s0 = newVillage(t);
    s0.profile.landStage = 3;
    s0.sia = 150;
    store.setItem('siavillage:local', JSON.stringify({ state: s0, seq: 0, skew: 0 }));
    const a2 = createLocalApi(store, () => t);
    const r = await a2.buyCat();
    expect(r.result).toEqual({ ok: true, siaCoins: 50, price: 100 });
    expect(r.state).toMatchObject({ catOwned: true, sia: 50 });
    expect((await a2.buyCat()).result.reason).toBe('owned');
    expect((await st.load()).catOwned).toBe(false);
  });

  it('시아코인 잔액은 상태에 실려 온다 (서버가 공통 지갑에서 읽는다)', async () => {
    const ok = fake(() => ({ data: { ...answer(1000), sia: 12 }, error: null }));
    expect((await createSupabaseApi(ok).load()).sia).toBe(12);
    expect((await createSupabaseApi(ok).expand()).sia).toBe(12);
  });
});
