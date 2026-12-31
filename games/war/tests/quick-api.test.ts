import { describe, expect, it } from 'vitest';
import { createLocalApi, createSupabaseApi, normalizeInfo, normalizePvp, normalizeQuick, normalizeRated, rejectOf, type QuickPair, type Store } from '../src/net/api.ts';
import { quickServer } from '../src/net/quick.ts';
import { ROOM_VERSION, WarRoom } from '../src/net/rooms.ts';
import { loadMatch, saveMatch, type KV } from '../src/net/rejoin.ts';
import type { Channel, Member, NetMsg } from '../src/net/channel.ts';
import { RATING_START, ratedAfter } from '../../../supabase/functions/_shared/rating.ts';
import { DUEL_TIME, PVP_VOID_MS } from '../src/rules.ts';

const A = 'aaaaaaaa-0000-4000-8000-000000000001';
const B = 'bbbbbbbb-0000-4000-8000-000000000002';
const C = 'cccccccc-0000-4000-8000-000000000003';
const mem = (): Store & KV => {
  const m = new Map<string, string>();
  return { getItem: k => m.get(k) ?? null, setItem: (k, v) => void m.set(k, v), removeItem: k => void m.delete(k) };
};
const tick = () => new Promise<void>(r => setTimeout(r, 0));

/** 한 방 채널을 흉내 낸다 (tests/rooms.test.ts 와 같은 것) */
function bus() {
  type Sub = { key: string; meta: unknown; pres: (l: Member<unknown>[]) => void; msg: (m: NetMsg) => void };
  const subs: Sub[] = [];
  const list = () => subs.filter(s => s.meta).map(s => ({ key: s.key, meta: s.meta }));
  function make<M>(_name: string, key: string): Channel<M> {
    const me: Sub = { key, meta: null, pres: () => undefined, msg: () => undefined };
    subs.push(me);
    const flush = () => subs.forEach(s => s.pres(list()));
    return {
      onPresence: cb => { me.pres = cb as unknown as Sub['pres']; },
      onMessage: cb => { me.msg = cb; },
      join: async meta => { me.meta = meta; flush(); },
      track: async meta => { me.meta = meta; flush(); },
      send: msg => { subs.filter(s => s !== me).forEach(s => s.msg(JSON.parse(JSON.stringify(msg)))); },
      leave: async () => { me.meta = null; flush(); },
      connected: () => true,
    };
  }
  return { make };
}
/** 같은 '서버'(저장소)를 쓰는 사람들의 api — 시계는 같이 흐른다 */
function world() {
  const store = mem();
  const clock = { t: 1_000_000 };
  const api = (me: string, name: string) => createLocalApi(store, 'k', { me, name, now: () => clock.t, wait: async () => undefined });
  return { clock, api, store };
}
/** 두 사람이 찾아 짝이 된다 → 각자 받은 짝 */
async function paired(w: ReturnType<typeof world>) {
  const apiA = w.api(A, '가람');
  const apiB = w.api(B, '나래');
  await apiA.quick(ROOM_VERSION);
  w.clock.t += 2000;
  const pb = (await apiB.quick(ROOM_VERSION))!.pair!;
  const pa = (await apiA.quick(ROOM_VERSION))!.pair!;
  return { apiA, apiB, pa, pb };
}

describe('테스트 모드 빠른 대전 (서버 war_quick · war_quick_open 흉내)', () => {
  it('혼자면 기다리고, 둘이면 같은 방 · 다른 자리로 짝이 된다', async () => {
    const w = world();
    const apiA = w.api(A, '가람');
    const apiB = w.api(B, '나래');
    expect(await apiA.quick(ROOM_VERSION)).toEqual({ state: 'wait', waited: 0, mine: RATING_START });
    w.clock.t += 4000;
    expect(await apiA.quick(ROOM_VERSION)).toMatchObject({ state: 'wait', waited: 4000 });
    const b = await apiB.quick(ROOM_VERSION);
    expect(b).toMatchObject({ state: 'pair', mine: RATING_START, pair: { peer: A, name: '가람', rating: RATING_START, opened: false } });
    expect(b!.pair!.code).toMatch(/^q[0-9a-f]{20}$/);
    const a = await apiA.quick(ROOM_VERSION);
    expect(a!.pair).toMatchObject({ peer: B, name: '나래', code: b!.pair!.code, seat: 1 - b!.pair!.seat, opened: false });
  });

  it('판본이 다르면 짝이 되지 않는다 · 그만 찾으면 줄이 없어진다', async () => {
    const w = world();
    const apiA = w.api(A, '가람');
    const apiB = w.api(B, '나래');
    await apiA.quick(ROOM_VERSION);
    expect(await apiB.quick(ROOM_VERSION + 100)).toMatchObject({ state: 'wait' });
    expect(await apiB.quick(ROOM_VERSION + 100, { how: 'stop' })).toMatchObject({ state: 'none' });
    expect(await apiA.quick(ROOM_VERSION, { how: 'stop' })).toMatchObject({ state: 'none' });
    // 아무도 없으니 다시 기다린다
    expect(await apiB.quick(ROOM_VERSION)).toMatchObject({ state: 'wait', waited: 0 });
  });

  it('짝이 된 방만, 한 번만 열 수 있다 → 그 판에 손님이 들어간다', async () => {
    const w = world();
    const { apiA, apiB, pa, pb } = await paired(w);
    const apiC = w.api(C, '다온');
    await expect(apiC.quickOpen(pa.code)).rejects.toThrow('no pair');
    await expect(apiA.quickOpen('zzzz99')).rejects.toThrow('no pair');
    const o = await apiA.quickOpen(pa.code);
    expect(o).toMatchObject({ no: expect.any(Number), seed: expect.any(Number) });
    await expect(apiA.quickOpen(pa.code)).rejects.toThrow('no pair');
    await expect(apiB.quickOpen(pb.code)).rejects.toThrow('no pair');
    expect((await apiB.quick(ROOM_VERSION))!.pair).toMatchObject({ code: pa.code, opened: true });
    // 진영은 서버가 정한 자리 그대로
    const m = await apiB.pvpJoin(`${pa.code}:${o!.no}`);
    expect(m!.seed).toBe(o!.seed);
    expect(m!.players[pa.seat]).toBe(A);
    expect(m!.players[pb.seat]).toBe(B);
    expect(rejectOf('no pair')).toBe('no pair');
  });

  it('못 만났다고 알리면 풀리고 서로 다시 만나지 않는다', async () => {
    const w = world();
    const { apiA, apiB, pa } = await paired(w);
    expect(await apiA.quick(ROOM_VERSION, { drop: pa.code })).toMatchObject({ state: 'wait' });
    expect(await apiB.quick(ROOM_VERSION)).toMatchObject({ state: 'wait' });
    await expect(apiB.quickOpen(pa.code)).rejects.toThrow('no pair');
    // 다른 사람과는 만난다
    expect((await w.api(C, '다온').quick(ROOM_VERSION))!.state).toBe('pair');
  });

  it('두 방(WarRoom)이 빠른 대전 판을 연다: 서버가 정한 진영으로, 방장 자리가 한 번', async () => {
    const w = world();
    const { apiA, apiB, pa, pb } = await paired(w);
    const { make } = bus();
    let t = 100;
    const now = () => t++;
    const a = new WarRoom(make, pa.code, { id: A, name: '가람' }, 'rat', '', now);
    const b = new WarRoom(make, pb.code, { id: B, name: '나래' }, 'horse', '', now);
    a.server = quickServer(apiA, A, pa);
    b.server = quickServer(apiB, B, pb);
    const failed: string[] = [];
    a.onOpenFailed = why => failed.push(`a ${why}`);
    b.onOpenFailed = why => failed.push(`b ${why}`);
    a.onRefused = mine => failed.push(`a refused ${mine}`);
    b.onRefused = mine => failed.push(`b refused ${mine}`);
    await a.join();
    await b.join();
    a.setSide(pa.seat, 'rat');
    a.setReady(true);
    b.setSide(pb.seat, 'horse');
    b.setReady(true);
    await tick();
    await tick();
    expect(failed).toEqual([]);
    expect(a.current).not.toBeNull();
    expect(b.current).toEqual(a.current);
    expect(a.current!.players.find(p => p.id === A)!.side).toBe(pa.seat);
    expect(a.current!.players.find(p => p.id === B)!.side).toBe(pb.seat);

    // 끝: 청(0)이 이긴 판 (홍이 항복) → 실력 점수가 두 사람에게, 나중에 보낸 쪽도 같은 값을 읽는다
    const room = `${pa.code}:${a.current!.no}`;
    const log = [['q', 1]] as never;
    const [winApi, loseApi, win, lose] = pa.seat === 0 ? [apiA, apiB, A, B] : [apiB, apiA, B, A];
    const [wa, la] = ratedAfter(RATING_START, RATING_START);
    const r1 = await loseApi.pvpFinish({ room, seed: 0, players: ['x', 'y'], log }, lose);
    expect(r1).toMatchObject({ recorded: true, winner: 0, quick: true, rated: { before: RATING_START, after: la } });
    const r2 = await winApi.pvpFinish({ room, seed: 0, players: ['x', 'y'], log }, win);
    expect(r2).toMatchObject({ recorded: false, winner: 0, quick: true, rated: { before: RATING_START, after: wa } });
    expect(await winApi.state()).toMatchObject({ rating: wa, ratedWins: 1, ratedLosses: 0, pvpWins: 1, pvpGames: 1 });
    expect(await loseApi.state()).toMatchObject({ rating: la, ratedWins: 0, ratedLosses: 1, pvpWins: 0, pvpGames: 1 });
    // 다음 찾기에는 바뀐 점수가 실린다
    expect((await winApi.quick(ROOM_VERSION, { how: 'stop' }))!.mine).toBe(wa);
  });

  it('짝이 아닌 사람 · 다른 진영으로는 판이 열리지 않는다', async () => {
    const w = world();
    const { apiA, pa } = await paired(w);
    let opens = 0;
    const voided: string[] = [];
    const api = { quickOpen: (c: string) => { opens++; return apiA.quickOpen(c); }, pvpJoin: (k: string) => apiA.pvpJoin(k), pvpVoid: async (k: string) => { voided.push(k); return true; } };
    const s = quickServer(api, A, pa);
    expect(await s.open(pa.code, C, pa.seat)).toBeNull();
    expect(await s.open(pa.code, B, (1 - pa.seat) as 0 | 1)).toBeNull();
    expect(await s.open('other1', B, pa.seat)).toBeNull();
    expect(opens).toBe(0);
    expect(await s.open(pa.code, B, pa.seat)).not.toBeNull();
    expect(opens).toBe(1);
    // 들어갈 때도: 서버의 두 사람 · 자리가 짝과 같아야 한다
    const other: QuickPair = { ...pa, peer: C };
    // 판 접기도 짝이 된 그 방의 판만 묻는다
    expect(await s.void('other1:5')).toBe(false);
    expect(voided).toEqual([]);
    expect(await s.void(`${pa.code}:5`)).toBe(true);
    expect(voided).toEqual([`${pa.code}:5`]);
    const join = { quickOpen: api.quickOpen, pvpJoin: async () => ({ seed: 1, players: (pa.seat === 0 ? [A, B] : [B, A]) as [string, string] }), pvpVoid: api.pvpVoid };
    expect(await quickServer(join, A, pa).join(`${pa.code}:1`)).not.toBeNull();
    expect(await quickServer(join, A, other).join(`${pa.code}:1`)).toBeNull();
    expect(await quickServer(join, A, pa).join('other1:1')).toBeNull();
    expect(await quickServer(join, B, pa).join(`${pa.code}:1`)).toBeNull();
  });

  it('pvpVoid (서버 war_pvp_void 흉내): 막 열린 판만 없던 일로 한다 — 지운 판은 누구의 기록도 되지 않는다', async () => {
    const w = world();
    const apiA = w.api(A, '가람');
    const apiB = w.api(B, '나래');
    const apiC = w.api(C, '다온');
    const log = [['q', 1]] as never;
    // 무를 수 있는 시간은 한 판이 끝날 수 없는 시간이다: 끊긴 상대를 기다리는 시간(그 뒤에야 '끊겨서 졌다'가 나온다)보다 짧다
    expect(PVP_VOID_MS).toBeLessThan(DUEL_TIME.away);
    // 없는 판 · 내 판이 아닌 판: 접을 판이 서버에 없다 → true (남의 판은 그대로 남는다)
    expect(await apiA.pvpVoid('abcd23:1')).toBe(true);
    const o1 = await apiA.pvpOpen('abcd23', B, 0);
    const k1 = `abcd23:${o1!.no}`;
    expect(await apiC.pvpVoid(k1)).toBe(true);
    expect(await apiB.pvpJoin(k1)).not.toBeNull();
    // 손님이 들어온 지 30초 안: 어느 쪽이든 없던 일로 할 수 있다 → 그 판의 보고는 'no game'
    w.clock.t += 29_000;
    expect(await apiB.pvpVoid(k1)).toBe(true);
    expect(await apiA.pvpFinish({ room: k1, seed: 0, players: [A, B], log }, A)).toMatchObject({ recorded: false, error: 'no game' });
    expect((await apiA.state()).pvpGames).toBe(0);
    // 30초가 지난 판은 무를 수 없다 (판은 그대로 기록된다)
    const o2 = await apiA.pvpOpen('abcd23', B, 0);
    const k2 = `abcd23:${o2!.no}`;
    await apiB.pvpJoin(k2);
    w.clock.t += 30_001;
    expect(await apiA.pvpVoid(k2)).toBe(false);
    expect(await apiB.pvpVoid(k2)).toBe(false);
    expect(await apiB.pvpFinish({ room: k2, seed: 0, players: [A, B], log }, B)).toMatchObject({ recorded: true, winner: 0 });
    expect((await apiA.state()).pvpWins).toBe(1);
    // 기록된 판은 무를 수 없다 — 들어온 지 30초 안이어도 (시간 규칙이 아니라 '기록됨'이 막는다)
    const o4 = await apiA.pvpOpen('abcd23', B, 0);
    const k4 = `abcd23:${o4!.no}`;
    await apiB.pvpJoin(k4);
    w.clock.t += 1000;
    expect(await apiB.pvpFinish({ room: k4, seed: 0, players: [A, B], log }, B)).toMatchObject({ recorded: true, winner: 0 });
    expect(await apiA.pvpVoid(k4)).toBe(false);
    expect(await apiB.pvpVoid(k4)).toBe(false);
    expect((await apiA.state()).pvpWins).toBe(2);
    // 손님이 아직 안 들어온 판은 언제든 지운다 → 뒤늦게 들어가지 못한다
    const o3 = await apiA.pvpOpen('abcd23', B, 0);
    const k3 = `abcd23:${o3!.no}`;
    w.clock.t += 120_000;
    expect(await apiA.pvpVoid(k3)).toBe(true);
    expect(await apiB.pvpJoin(k3)).toBeNull();
  });

  it("pvpStatus (서버 war_pvp_status 흉내): 두고 있는 판 'open' · 기록된 판 'win' / 'lose' · 없는 판 · 남의 판 · 무승부 'none'", async () => {
    const w = world();
    const apiA = w.api(A, '가람');
    const apiB = w.api(B, '나래');
    const open = async () => {
      const o = await apiA.pvpOpen('abcd23', B, 0);
      const room = `abcd23:${o!.no}`;
      await apiB.pvpJoin(room);
      return room;
    };
    const seen = (room: string) => Promise.all([apiA, apiB, w.api(C, '다솜')].map(x => x.pvpStatus(room)));
    expect(await seen('abcd23:1')).toEqual(['none', 'none', 'none']);
    const r1 = await open();
    expect(await seen(r1)).toEqual(['open', 'open', 'none']);
    await apiB.pvpFinish({ room: r1, seed: 0, players: [A, B], log: [['q', 1]] as never }, B);
    expect(await seen(r1)).toEqual(['win', 'lose', 'none']);
    w.clock.t += 1000;
    const r2 = await open();
    await apiA.pvpVoid(r2);
    expect(await seen(r2)).toEqual(['none', 'none', 'none']);
    // 무승부: 전적에 남지 않는다 (저장소의 판에 결과만 적힌다)
    w.clock.t += 1000;
    const r3 = await open();
    const raw = JSON.parse(w.store.getItem('k')!);
    raw.pvpMatches[r3].winner = -1;
    w.store.setItem('k', JSON.stringify(raw));
    expect(await seen(r3)).toEqual(['none', 'none', 'none']);
  });

  it('pvpStatus: 서버의 답이 아는 것이 아니거나 답을 못 받았으면 null (화면이 다시 묻는다)', async () => {
    const asked: unknown[] = [];
    let next: () => Promise<{ data: unknown; error: { message: string } | null }> = async () => ({ data: 'open', error: null });
    const api = createSupabaseApi({ rpc: async (fn: string, args: unknown) => { asked.push([fn, args]); return next(); } } as never, A, mem());
    expect(await api.pvpStatus('q1:7')).toBe('open');
    expect(asked).toEqual([['war_pvp_status', { p_room: 'q1:7' }]]);
    for (const s of ['win', 'lose', 'claimed', 'none']) {
      next = async () => ({ data: s, error: null });
      expect(await api.pvpStatus('q1:7')).toBe(s);
    }
    for (const bad of [true, null, 'later', { state: 'open' }]) {
      next = async () => ({ data: bad, error: null });
      expect(await api.pvpStatus('q1:7')).toBeNull();
    }
    next = async () => { throw new Error('timeout'); };
    expect(await api.pvpStatus('q1:7')).toBeNull();
    next = async () => ({ data: null, error: { message: 'need login' } });
    expect(await api.pvpStatus('q1:7')).toBeNull();
  });

  it('방에서 연 판은 점수가 없다', async () => {
    const w = world();
    const apiA = w.api(A, '가람');
    const apiB = w.api(B, '나래');
    const o = await apiA.pvpOpen('abcd23', B, 0);
    const room = `abcd23:${o!.no}`;
    await apiB.pvpJoin(room);
    const r = await apiB.pvpFinish({ room, seed: 0, players: [A, B], log: [['q', 1]] as never }, B);
    expect(r).toMatchObject({ recorded: true, quick: false, rated: null });
    expect(await apiA.state()).toMatchObject({ rating: RATING_START, ratedWins: 0, pvpWins: 1 });
  });
});

describe('빠른 대전: 서버 답 정리 · 다시 들어오기 기록', () => {
  it('찾기 답', () => {
    expect(normalizeQuick({ state: 'wait', waited: 3100, mine: 1042 })).toEqual({ state: 'wait', waited: 3100, mine: 1042 });
    expect(normalizeQuick({ state: 'none', why: 'meet' })).toEqual({ state: 'none', why: 'meet', waited: 0, mine: RATING_START });
    expect(normalizeQuick({ state: 'pair', waited: 10, mine: 990, code: 'q0123456789abcdef0123', peer: B, seat: 1, opened: true, fresh: true, name: '아주아주아주아주긴이름이에요', rating: 1010 }))
      .toEqual({ state: 'pair', waited: 10, mine: 990, pair: { code: 'q0123456789abcdef0123', peer: B, seat: 1, opened: true, name: '아주아주아주아주긴이름이', rating: 1010 } });
    // 짝인데 방 · 상대 · 자리가 온전하지 않으면 답으로 치지 않는다
    expect(normalizeQuick({ state: 'pair', code: 'BAD CODE', peer: B, seat: 0 })).toBeNull();
    expect(normalizeQuick({ state: 'pair', code: 'abcd12', peer: '', seat: 0 })).toBeNull();
    expect(normalizeQuick({ state: 'pair', code: 'abcd12', peer: B, seat: 2 })).toBeNull();
    expect(normalizeQuick({ state: 'other' })).toBeNull();
    expect(normalizeQuick(null)).toBeNull();
  });
  it('점수 변화 · 내 점수', () => {
    expect(normalizeRated({ before: 1000, after: 1016 })).toEqual({ before: 1000, after: 1016 });
    expect(normalizeRated({ skip: 'pair' })).toEqual({ skip: 'pair' });
    expect(normalizeRated(null)).toBeNull();
    expect(normalizeRated({ before: 'x' })).toBeNull();
    expect(normalizePvp({ recorded: true, winner: 0, quick: true, rated: { before: 1000, after: 984 } })).toMatchObject({ quick: true, rated: { before: 1000, after: 984 } });
    expect(normalizePvp({ recorded: true, winner: 0 })).toMatchObject({ quick: false, rated: null });
    expect(normalizeInfo({})).toMatchObject({ rating: RATING_START, ratedWins: 0, ratedLosses: 0 });
    expect(normalizeInfo({ rating: 1130, ratedWins: 9, ratedLosses: 2 })).toMatchObject({ rating: 1130, ratedWins: 9, ratedLosses: 2 });
  });
  it('다시 들어오기 기록에 빠른 대전 판 표시가 남는다', () => {
    const st = mem();
    const start = { t: 'start' as const, no: 5, seed: 7, players: [{ id: A, name: '가', side: 0 as const, general: 'rat' }, { id: B, name: '나', side: 1 as const, general: 'horse' }], rules: ROOM_VERSION };
    saveMatch(A, { code: 'q0123456789abcdef0123', start, at: 1000, quick: true }, st);
    expect(loadMatch(A, 2000, st)).toMatchObject({ code: 'q0123456789abcdef0123', quick: true });
    saveMatch(A, { code: 'abcd23', start, at: 1000 }, st);
    expect(loadMatch(A, 2000, st)!.quick).toBeUndefined();
    // 글자 'true' 같은 것은 표시로 치지 않는다
    st.setItem(`siawar:match:${A}`, JSON.stringify({ code: 'abcd23', start, at: 1000, quick: 'yes' }));
    expect(loadMatch(A, 2000, st)!.quick).toBeUndefined();
  });
});

describe('판 결과 보내기', () => {
  it('기기 저장이 막혀 보관하지 못해도 결과는 한 번 바로 보낸다', async () => {
    const sent: unknown[] = [];
    const blocked: Store = { getItem: () => null, setItem: () => { throw new Error('quota'); }, removeItem: () => {} };
    const api = createSupabaseApi({ functions: { invoke: async (_n: string, o: { body: unknown }) => { sent.push(o.body); return { data: { verified: true, won: true }, error: null }; } } } as never, 'u', blocked);
    expect(await api.finish('r1', [], 7)).not.toBeNull();
    expect(sent).toEqual([{ runId: 'r1', log: [], rules: 7 }]);
  });
});
