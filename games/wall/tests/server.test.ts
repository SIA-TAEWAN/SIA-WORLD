import { describe, expect, it } from 'vitest';
import {
  act, memoryStore, GRACE_MS, INVITE_STALE_MS, QUICK_CONFIRM_MS, QUICK_KEEP_MS, QUICK_OPTS, QUICK_POLL_MS, QUICK_STALE_MS, RECORD_RETRY_MS, REMATCH_MS, ROOM_STALE_MS,
  SHORT_MS,
} from '../../../supabase/functions/_shared/wall/server.ts';
import {
  RATED_PAIR_DAY, RATING_START, RATING_TIERS, pairFits, pairWindow, ratedAfter, ratingGain, tierOf, tierText,
} from '../../../supabase/functions/_shared/rating.ts';
import { TURN_MS, plainMoves, type Seat } from '../../../supabase/functions/_shared/wall/rules.ts';
import { aiRng, decide } from '../../../supabase/functions/_shared/wall/ai.ts';

function world() {
  let t = 1_000_000;
  const store = memoryStore(() => t, { a: '토끼', b: '호랑이' });
  return { store, tick: (ms: number) => (t += ms), at: () => t };
}

describe('1:1 방', () => {
  it('만들기 → 목록 → 들어가기 → 시작 → 끝까지 → 기록 · 다시 하기', async () => {
    const { store, tick } = world();
    const made = await act(store, 'a', 'create', { opts: { breaker: true, first: 'host' } });
    const id = made.game!.id;
    expect(made.game!.status).toBe('waiting');
    const lobby = await act(store, 'b', 'lobby');
    expect(lobby.rooms).toEqual([{ id, host: 'a', name: '토끼', opts: { breaker: true, first: 'host' } }]);
    await act(store, 'b', 'join', { id });
    await expect(act(store, 'b', 'start', { id })).rejects.toThrow('not host');
    let g = (await act(store, 'a', 'start', { id })).game!;
    expect(g.state!.first).toBe(0);
    expect(g.state!.opts.breaker).toBe(true);
    // 두 사람이 AI 처럼 번갈아 둔다
    for (let i = 0; i < 200 && g.status === 'playing'; i++) {
      const s = g.state!;
      const who = s.turn === 0 ? 'a' : 'b';
      const m = decide(s, s.turn, 'normal', aiRng(s))!;
      tick(500);
      g = (await act(store, who, 'move', { id: g.id, ply: s.ply, move: m })).game!;
    }
    expect(g.status).toBe('done');
    const rec = [...store.recs.values()];
    if (g.state!.result!.winner !== null) expect(rec.reduce((n, r) => n + r.wins + r.losses, 0)).toBe(2);
    // 다시 하기: 한 사람만 누르면 기다림, 둘 다 누르면 새 판
    const one = await act(store, 'a', 'rematch', { id });
    expect(one.game!.id).toBe(id);
    expect(one.game!.rematch).toEqual(['a']);
    const two = await act(store, 'b', 'rematch', { id });
    expect(two.game!.id).not.toBe(id);
    expect(two.game!.status).toBe('playing');
    expect((await act(store, 'a', 'state', { id })).game!.next_id).toBe(two.game!.id);
  });
  it('틀린 수 · 남의 차례 · 지난 수는 거절', async () => {
    const { store } = world();
    const id = (await act(store, 'a', 'create', { opts: { first: 'host' } })).game!.id;
    await act(store, 'b', 'join', { id });
    await act(store, 'a', 'start', { id });
    await expect(act(store, 'b', 'move', { id, ply: 0, move: { k: 'place', c: 3 } })).rejects.toThrow('not your turn');
    await act(store, 'a', 'move', { id, ply: 0, move: { k: 'place', c: 3 } });
    await expect(act(store, 'b', 'move', { id, ply: 0, move: { k: 'place', c: 4 } })).rejects.toThrow('stale');
    await expect(act(store, 'b', 'move', { id, ply: 1, move: { k: 'place', c: 3 } })).rejects.toThrow('cell taken');
    await expect(act(store, 'c', 'state', { id })).rejects.toThrow('no game');
  });
  it('마감이 지나면 읽는 사람이 대신 두게 되고, 자리를 비운 사람은 3번째에 진다', async () => {
    const { store, tick } = world();
    const id = (await act(store, 'a', 'create', { opts: { first: 'host' } })).game!.id;
    await act(store, 'b', 'join', { id });
    await act(store, 'a', 'start', { id });
    tick(TURN_MS + GRACE_MS + 10);
    let g = (await act(store, 'b', 'timeout', { id })).game!;
    expect(g.state!.placed).toBe(1);
    expect(g.state!.turn).toBe(1);
    // b 가 두고, a 는 계속 비운다
    for (let i = 0; i < 10 && g.status === 'playing'; i++) {
      const s = g.state!;
      if (s.turn === 1) g = (await act(store, 'b', 'move', { id, ply: s.ply, move: decide(s, 1, 'easy', aiRng(s))! })).game!;
      else {
        tick(TURN_MS + GRACE_MS + 10);
        g = (await act(store, 'b', 'state', { id })).game!;
      }
    }
    expect(g.status).toBe('done');
    expect(g.state!.result).toMatchObject({ winner: 1, reason: 'timeout' });
  });
  it('나가기: 기다리는 방장은 방을 닫고, 두던 사람은 진다', async () => {
    const { store } = world();
    const id = (await act(store, 'a', 'create', {})).game!.id;
    await act(store, 'a', 'leave', { id });
    expect((await act(store, 'b', 'lobby')).rooms).toEqual([]);
    const id2 = (await act(store, 'a', 'create', {})).game!.id;
    await act(store, 'b', 'join', { id: id2 });
    await act(store, 'a', 'start', { id: id2 });
    await act(store, 'b', 'leave', { id: id2 });
    const g = (await act(store, 'a', 'state', { id: id2 })).game!;
    expect(g.state!.result).toMatchObject({ winner: 0, reason: 'leave' });
    await expect(act(store, 'a', 'rematch', { id: id2 })).rejects.toThrow('opponent left');
  });
  it('방장이 오래 안 보이면 목록에서 빠진다', async () => {
    const { store, tick } = world();
    await act(store, 'a', 'create', {});
    tick(ROOM_STALE_MS + 1);
    expect((await act(store, 'b', 'lobby')).rooms).toEqual([]);
  });
  it('초대 링크로는 방장이 링크를 보내느라 잠시 안 보여도 들어갈 수 있다 (10분까지)', async () => {
    const { store, tick } = world();
    const id = (await act(store, 'a', 'create', {})).game!.id;
    tick(ROOM_STALE_MS + 5_000);
    expect((await act(store, 'b', 'join', { id })).game!.guest).toBe('b');
    const id2 = (await act(store, 'a', 'create', {})).game!.id;
    tick(INVITE_STALE_MS + 1);
    await expect(act(store, 'c', 'join', { id: id2 })).rejects.toThrow('room closed');
  });
  it('다른 판을 열어 두던 판이 기권되면 상대의 재대결은 막힌다', async () => {
    const { store } = world();
    const id = (await act(store, 'a', 'create', {})).game!.id;
    await act(store, 'b', 'join', { id });
    await act(store, 'a', 'start', { id });
    await act(store, 'a', 'ai', { level: 'easy' });
    const g = (await act(store, 'b', 'state', { id })).game!;
    expect(g.state!.result).toMatchObject({ winner: 1, reason: 'leave' });
    expect(g.rematch).toEqual(['x:a']);
    await expect(act(store, 'b', 'rematch', { id })).rejects.toThrow('opponent left');
  });
  it('끝난 지 오래된 판의 재대결 표로는 새 판을 열지 않는다', async () => {
    const { store, tick } = world();
    const id = (await act(store, 'a', 'create', {})).game!.id;
    await act(store, 'b', 'join', { id });
    await act(store, 'a', 'start', { id });
    const s = store.rows.get(id)!;
    store.rows.set(id, { ...s, status: 'done', done_at: s.started_at, deadline: null, state: { ...s.state!, phase: 'end', result: { score: [1, 0], winner: 0, reason: 'normal' } } });
    await act(store, 'a', 'rematch', { id });
    tick(REMATCH_MS + 1);
    await expect(act(store, 'b', 'rematch', { id })).rejects.toThrow('rematch expired');
    expect([...store.rows.values()].filter((r) => r.status === 'playing')).toEqual([]);
  });
});

describe('기록 실패 뒤 다시 기록', () => {
  /** record 가 처음 n 번은 실패하는 Store (Edge Function 은 wall_record 오류를 삼키고 null) */
  function flaky(n: number) {
    const w = world();
    const real = w.store.record.bind(w.store);
    let fails = n;
    w.store.record = async (id) => (fails-- > 0 ? null : real(id));
    return w;
  }
  async function endByLeave(store: ReturnType<typeof world>['store']) {
    const id = (await act(store, 'a', 'create', {})).game!.id;
    await act(store, 'b', 'join', { id });
    await act(store, 'a', 'start', { id });
    return id;
  }
  it('판을 읽을 때 (끝나고 조금 지나서) 기록이 안 된 판이면 다시 기록한다 · 한 번만', async () => {
    const { store, tick } = flaky(1);
    const id = await endByLeave(store);
    tick(25_000);
    await act(store, 'b', 'leave', { id }); // 기록 실패
    expect(store.rows.get(id)!.recorded).toBe(false);
    expect(store.recs.size).toBe(0);
    // 끝난 바로 뒤에는 판을 끝낸 요청의 기록과 겹치지 않게 기다린다
    expect((await act(store, 'a', 'state', { id })).record).toBeUndefined();
    tick(RECORD_RETRY_MS + 1);
    const r = await act(store, 'a', 'state', { id });
    expect(r.record).toMatchObject({ status: 'done' });
    expect(store.rows.get(id)!.recorded).toBe(true);
    expect(store.recs.get('a')).toMatchObject({ wins: 1, losses: 0 });
    expect(store.recs.get('b')).toMatchObject({ wins: 0, losses: 1 });
    // 다시 읽어도 두 번 세지 않는다
    expect((await act(store, 'a', 'state', { id })).record).toBeUndefined();
    await act(store, 'b', 'lobby');
    expect(store.recs.get('a')).toMatchObject({ wins: 1, losses: 0 });
  });
  it('결과 화면을 닫고 나왔으면 로비에서 다시 기록한다', async () => {
    const { store, tick } = flaky(1);
    const id = await endByLeave(store);
    tick(25_000);
    await act(store, 'b', 'leave', { id });
    tick(RECORD_RETRY_MS + 1);
    const lobby = await act(store, 'b', 'lobby');
    expect(lobby.stats).toMatchObject({ wins: 0, losses: 1 });
    expect(store.rows.get(id)!.recorded).toBe(true);
  });
  it('판 안의 저장은 기록 표시를 덮어쓰지 않는다', async () => {
    const { store, tick } = world();
    const id = await endByLeave(store);
    tick(25_000);
    await act(store, 'b', 'leave', { id });
    expect(store.rows.get(id)!.recorded).toBe(true);
    await act(store, 'a', 'leave', { id }); // 끝난 판을 다시 저장 (나간 표시)
    expect(store.rows.get(id)!.rematch).toContain('x:a');
    expect(store.rows.get(id)!.recorded).toBe(true);
  });
});

describe('재대결이 엇갈릴 때', () => {
  it('새 판을 만든 뒤 예전 판 저장이 어긋나면 새 판은 버려지고 남지 않는다', async () => {
    const { store } = world();
    const g = (await act(store, 'a', 'ai', { level: 'easy' })).game!;
    const s = store.rows.get(g.id)!;
    store.rows.set(g.id, { ...s, status: 'done', state: { ...s.state!, phase: 'end', result: { score: [1, 0], winner: 0, reason: 'normal' } } });
    // 예전 판 저장을 한 번 실패시킨다 (그사이 누가 바꾼 것처럼)
    const save = store.save.bind(store);
    let fail = true;
    store.save = async (r, v) => {
      if (fail && r.id === g.id) {
        fail = false;
        return false;
      }
      return save(r, v);
    };
    const nx = (await act(store, 'a', 'rematch', { id: g.id })).game!;
    const playing = [...store.rows.values()].filter((r) => r.status === 'playing');
    expect(playing.map((r) => r.id)).toEqual([nx.id]);
    expect(store.rows.get(g.id)!.next_id).toBe(nx.id);
  });
});

describe('AI 대전', () => {
  it('내가 두면 AI 가 바로 대답하고, 끝까지 · 다시 하기', async () => {
    const { store, tick } = world();
    let g = (await act(store, 'a', 'ai', { level: 'hard', opts: { breaker: true, first: 'guest' } })).game!;
    // AI 가 먼저: 이미 하나 놓았다
    expect(g.state!.placed).toBe(1);
    expect(g.state!.turn).toBe(0);
    for (let i = 0; i < 200 && g.status === 'playing'; i++) {
      const s = g.state!;
      tick(400);
      g = (await act(store, 'a', 'move', { id: g.id, ply: s.ply, move: s.phase === 'place' ? decide(s, 0, 'easy', aiRng(s)) : plainMoves(s, 0 as Seat)[0] })).game!;
    }
    expect(g.status).toBe('done');
    // AI 수마다 생각 시간(t, 0.5~2초)이 기록에 남는다 (화면이 그만큼 기다렸다 보인다), 내 수에는 없다
    for (const L of g.state!.log) {
      if (L.s === 1) {
        expect(L.t).toBeGreaterThanOrEqual(500);
        expect(L.t).toBeLessThanOrEqual(2000);
      } else expect(L.t).toBeUndefined();
    }
    const nx = await act(store, 'a', 'rematch', { id: g.id });
    expect(nx.game!.id).not.toBe(g.id);
    expect(nx.game!.level).toBe('hard');
    await expect(act(store, 'a', 'ai', { level: 'super' })).rejects.toThrow('bad level');
  });
});

// ---------------- 빠른 대전 (quick) ----------------

/** 세 사람 · 시계. names 는 화면 이름 */
function quickWorld() {
  let t = 5_000_000;
  const store = memoryStore(() => t, { a: '토끼', b: '호랑이', c: '용' });
  const tick = (ms: number) => (t += ms);
  const quick = (u: string) => act(store, u, 'quick');
  /** x 가 찾고 → y 가 들어가고 → x 가 확인: 시작된 판. 점수 차가 벌어져 있으면 창이 넓어질 때까지 둘 다 계속 부른다 */
  const match = async (x = 'a', y = 'b') => {
    await quick(x);
    for (let i = 0; i < 40; i++) {
      tick(i ? 2000 : 500);
      if ((await quick(y)).quick?.matched) break;
      await quick(x);
    }
    tick(500);
    return (await quick(x)).game!;
  };
  return { store, tick, quick, match, at: () => t };
}
/** 그 판에서 그 사람의 점수 [전, 후] (판에는 자리 순서 [방장, 상대] 로 적힌다) */
const ratedOf = (store: ReturnType<typeof memoryStore>, id: string, user: string) => {
  const r = store.rows.get(id)!;
  return r.rated?.by?.[r.host === user ? 0 : 1];
};
const stat = (store: ReturnType<typeof memoryStore>, u: string, patch: Partial<{ rating: number }>) =>
  store.recs.set(u, { wins: 0, losses: 0, aiToday: 0, rating: RATING_START, rated: 0, ...store.recs.get(u), ...patch });

describe('빠른 대전: 짝짓기', () => {
  it('찾는 두 사람이 짝이 되고, 먼저 찾던 사람이 확인하면 판이 시작된다', async () => {
    const { store, tick, quick } = quickWorld();
    const a1 = await quick('a');
    expect(a1.game).toBeUndefined();
    expect(a1.quick).toEqual({ matched: false, id: a1.quick!.id });
    const row = a1.quick!.id;
    // 찾는 줄은 방이 아니다: 방 목록에도, '하던 판'에도 없고, 초대 링크로도 못 들어간다
    const lobby = await act(store, 'c', 'lobby');
    expect(lobby.rooms).toEqual([]);
    expect((await act(store, 'a', 'lobby')).active).toBeNull();
    await expect(act(store, 'c', 'join', { id: row })).rejects.toThrow('room closed');
    await expect(act(store, 'a', 'opts', { id: row, opts: { breaker: true } })).rejects.toThrow('not host');
    tick(1000);
    const b1 = await quick('b');
    expect(b1.quick).toEqual({ matched: true, id: row });
    expect(b1.game).toBeUndefined();
    // 아직 방장이 확인하지 않았다: 들어간 쪽은 기다린다. 방장이 start 로 건너뛸 수도 없다
    expect((await quick('b')).quick).toEqual({ matched: true, id: row });
    await expect(act(store, 'a', 'start', { id: row })).rejects.toThrow('not host');
    tick(1000);
    const g = (await quick('a')).game!;
    expect(g.id).toBe(row);
    expect(g.status).toBe('playing');
    expect([g.host, g.guest]).toEqual(['a', 'b']);
    expect(g.quick).toBe(true);
    expect(g.opts).toEqual(QUICK_OPTS);
    expect(g.deadline).toBe(g.state ? store.rows.get(row)!.started_at! + TURN_MS : -1);
    // 시작한 때가 실려 온다 (화면의 나가기 안내가 쓴다)
    expect(g.started).toBe(store.now());
    expect(g.started).toBe(store.rows.get(row)!.started_at);
    // 들어간 쪽도 같은 판을 받는다. 다시 불러도 그 판이다 (새 줄을 만들지 않는다)
    expect((await quick('b')).game!.id).toBe(row);
    expect((await quick('a')).game!.id).toBe(row);
    expect([...store.rows.values()].filter((r) => r.status === 'waiting')).toEqual([]);
  });
  it('늦게 온 쪽만 고른다: 둘 다 줄이 있어도 서로의 줄에 엇갈려 들어가지 않는다', async () => {
    const { store, tick, quick } = quickWorld();
    // 점수 차가 커서 처음에는 짝이 안 된다 → 둘 다 자기 줄을 갖는다
    stat(store, 'a', { rating: 1400 });
    const rowA = (await quick('a')).quick!.id;
    tick(1000);
    const rowB = (await quick('b')).quick!.id;
    expect(rowB).not.toBe(rowA);
    // 30초 전: 점수 차 400 은 받아들이지 않는다 (150 까지)
    for (let i = 0; i < 14; i++) {
      tick(2000);
      expect((await quick('a')).quick).toEqual({ matched: false, id: rowA });
      expect((await quick('b')).quick).toEqual({ matched: false, id: rowB });
    }
    // 먼저 온 a 가 30초를 넘겼다: 창이 400 으로 넓어졌지만 먼저 온 쪽은 고르지 않는다
    tick(2000);
    expect((await quick('a')).quick).toEqual({ matched: false, id: rowA });
    // 늦게 온 b 가 a 의 줄로 간다 (자기 줄은 닫는다)
    expect((await quick('b')).quick).toEqual({ matched: true, id: rowA });
    expect(store.rows.get(rowB)!.status).toBe('cancelled');
    tick(500);
    const g = (await quick('a')).game!;
    expect([g.id, g.host, g.guest]).toEqual([rowA, 'a', 'b']);
  });
  it('같은 순간에 찾기 시작한 두 사람도 한쪽만 고른다 (줄 id 가 큰 쪽이 고른다)', async () => {
    const { store, tick, quick } = quickWorld();
    // 같은 시각에 시작, 점수 차 400 이라 처음에는 짝이 안 된다 → 찾기 시작 시각이 같은 줄 둘
    stat(store, 'a', { rating: 1400 });
    const rowA = (await quick('a')).quick!.id;
    const rowB = (await quick('b')).quick!.id;
    expect(rowB).not.toBe(rowA);
    expect(store.rows.get(rowA)!.quick_at).toBe(store.rows.get(rowB)!.quick_at);
    const [low, high, lowRow] = rowA < rowB ? ['a', 'b', rowA] : ['b', 'a', rowB];
    for (let i = 0; i < 14; i++) {
      tick(2000);
      expect((await quick('a')).quick!.matched).toBe(false);
      expect((await quick('b')).quick!.matched).toBe(false);
    }
    // 30초: 창이 400 으로 넓어졌다. id 가 작은 줄의 사람은 고르지 않고 (먼저 온 쪽으로 친다), 큰 쪽이 그 줄로 간다
    tick(2000);
    expect((await quick(low)).quick).toEqual({ matched: false, id: lowRow });
    expect((await quick(high)).quick).toEqual({ matched: true, id: lowRow });
  });
  it('받아들일 수 있는 사람 가운데 점수가 가장 가까운 사람을 고른다 (먼저 온 순서보다 먼저)', async () => {
    const { store, tick, quick } = quickWorld();
    // a(1140) 와 c(900) 는 서로 240 차이라 짝이 안 된다. 새로 온 b(1000)에게는 둘 다 150 안이다
    stat(store, 'a', { rating: 1140 });
    stat(store, 'c', { rating: 900 });
    const rowA = (await quick('a')).quick!.id;
    tick(1000);
    const rowC = (await quick('c')).quick!.id;
    expect(rowC).not.toBe(rowA);
    tick(1000);
    expect((await quick('b')).quick).toEqual({ matched: true, id: rowC });
    tick(500);
    expect((await quick('c')).game!.guest).toBe('b');
    // 남은 a 는 계속 찾는다
    expect((await quick('a')).quick).toEqual({ matched: false, id: rowA });
  });
  it('점수 차가 아주 커도 50초를 기다린 사람과는 누구나 짝이 된다', async () => {
    const { store, tick, quick } = quickWorld();
    stat(store, 'a', { rating: 2200 });
    const rowA = (await quick('a')).quick!.id;
    for (let i = 0; i < 24; i++) {
      tick(2000);
      await quick('a');
    }
    // a 는 48초째: 1200 점 차이는 아직 안 된다 (400 까지)
    const rowB = (await quick('b')).quick!;
    expect(rowB.matched).toBe(false);
    tick(2000);
    await quick('a');
    expect((await quick('b')).quick).toEqual({ matched: true, id: rowA });
  });
  it('방장이 제때 확인하지 않으면 (떠났다) 들어간 쪽은 나와서 다시 찾는다', async () => {
    const { store, tick, quick } = quickWorld();
    const rowA = (await quick('a')).quick!.id;
    tick(1000);
    expect((await quick('b')).quick!.matched).toBe(true);
    // a 가 부르지 않는다. 마감 전까지 b 는 기다린다
    tick(QUICK_CONFIRM_MS - 100);
    expect((await quick('b')).quick).toEqual({ matched: true, id: rowA });
    tick(200);
    const beganA = store.rows.get(rowA)!.quick_at!;
    const b2 = await quick('b');
    expect(b2.quick!.matched).toBe(false);
    expect(b2.quick!.id).not.toBe(rowA);
    expect(store.rows.get(rowA)!.guest).toBeNull();
    // b 의 새 줄은 짝이 됐던 줄의 찾기 시작 시각을 잇는다 (지금부터 다시 세지 않는다 — 떠난 방장 때문에 차례 · 점수 폭을 잃지 않게)
    expect(store.rows.get(b2.quick!.id)!.quick_at).toBe(beganA);
    expect(store.rows.get(b2.quick!.id)!.touched_at).toBe(store.now());
    // 확인하지 않은 a 의 줄은 바로 죽은 줄이 된다: 방금 다녀간 줄(QUICK_STALE_MS 안)이어도 아무도 다시 들어가지 않는다
    tick(500);
    expect((await quick('c')).quick).toEqual({ matched: true, id: b2.quick!.id });
    // a 가 곧 돌아와 부르면 그 줄은 다시 살아난다 — 기다린 시간을 잇는다 (QUICK_KEEP_MS 안)
    tick(500);
    expect((await quick('a')).quick).toEqual({ matched: false, id: rowA });
    expect(store.rows.get(rowA)!.touched_at).toBe(store.now());
    expect(store.rows.get(rowA)!.quick_at).toBe(beganA);
  });
  it('죽은 내 줄로 QUICK_KEEP_MS 안에 돌아오면 기다린 시간을 잇고, 넘으면 지금부터 다시 센다 (경계)', async () => {
    for (const [away, kept] of [[QUICK_KEEP_MS, true], [QUICK_KEEP_MS + 1, false]] as const) {
      const { store, tick, quick } = quickWorld();
      const rowA = (await quick('a')).quick!.id;
      const began = store.rows.get(rowA)!.quick_at!;
      tick(away);
      expect((await quick('a')).quick).toEqual({ matched: false, id: rowA });
      expect(store.rows.get(rowA)!.quick_at).toBe(kept ? began : store.now());
      expect(store.rows.get(rowA)!.touched_at).toBe(store.now());
    }
  });
  it('quick { rest }: 내 줄이 죽은 줄이 되어 아무도 못 들어오고, 돌아와 부르면 기다린 시간을 이어 다시 살아난다', async () => {
    const { store, tick, quick } = quickWorld();
    const rest = (u: string) => act(store, u, 'quick', { rest: true });
    // 찾는 줄이 없어도 된다 (줄을 만들지 않는다)
    expect(await rest('a')).toEqual({ now: store.now() });
    expect(store.rows.size).toBe(0);
    const rowA = (await quick('a')).quick!.id;
    const began = store.rows.get(rowA)!.quick_at!;
    tick(5000);
    await quick('a');
    tick(1000);
    expect(await rest('a')).toEqual({ now: store.now() });
    // 닫지는 않는다: 그대로 내 줄이고 찾기 시작 시각도 그대로다. 다만 지금부터 죽은 줄이다
    expect(store.rows.get(rowA)).toMatchObject({ status: 'waiting', host: 'a', guest: null, quick_at: began });
    expect(store.now() - store.rows.get(rowA)!.touched_at).toBeGreaterThan(QUICK_STALE_MS);
    const dead = store.rows.get(rowA)!.touched_at;
    // 방금 쉬기 시작한 줄에도 아무도 못 들어온다
    const b1 = await quick('b');
    expect(b1.quick!.matched).toBe(false);
    expect(b1.quick!.id).not.toBe(rowA);
    // 쉬기를 또 불러도 '마지막으로 다녀간 때'가 늦춰지지 않는다 (오래 쉬면 결국 다시 센다)
    tick(20_000);
    await rest('a');
    expect(store.rows.get(rowA)!.touched_at).toBe(dead);
    // 돌아왔다 (QUICK_KEEP_MS 안): 같은 줄 · 같은 찾기 시작 시각으로 다시 살아나고, 늦게 온 b 가 그 줄로 들어온다
    tick(5000);
    await quick('b');
    expect((await quick('a')).quick).toEqual({ matched: false, id: rowA });
    expect(store.rows.get(rowA)).toMatchObject({ quick_at: began, touched_at: store.now() });
    expect((await quick('b')).quick).toEqual({ matched: true, id: rowA });
    tick(500);
    expect((await quick('a')).game!.guest).toBe('b');
  });
  it('quick { rest }: 남의 줄에 들어가 있다가 쉬면 내 죽은 줄이 남아, 돌아왔을 때 기다린 시간을 잇는다', async () => {
    const { store, tick, quick } = quickWorld();
    const rest = (u: string) => act(store, u, 'quick', { rest: true });
    const stop = (u: string) => act(store, u, 'quick', { stop: true });
    const hosted = (u: string) => [...store.rows.values()].filter((r) => r.host === u && r.status === 'waiting');
    const rowA = (await quick('a')).quick!.id;
    const beganA = store.rows.get(rowA)!.quick_at!;
    tick(1000);
    // b 는 자기 줄 없이 바로 a 의 줄에 들어갔다 → 쉰다: a 의 줄에서 나오고, b 의 죽은 줄이 생긴다 (찾기 시작 시각은 그 줄의 것)
    expect((await quick('b')).quick).toEqual({ matched: true, id: rowA });
    expect(hosted('b')).toEqual([]);
    await rest('b');
    expect(store.rows.get(rowA)).toMatchObject({ status: 'waiting', guest: null, deadline: null });
    expect(hosted('b')).toHaveLength(1);
    const rowB = hosted('b')[0].id;
    expect(store.rows.get(rowB)).toMatchObject({ kind: 'pvp', guest: null, quick_at: beganA, opts: QUICK_OPTS });
    expect(store.now() - store.rows.get(rowB)!.touched_at).toBeGreaterThan(QUICK_STALE_MS);
    // 쉬기를 또 불러도 줄이 더 생기지 않는다
    await rest('b');
    expect(hosted('b').map((r) => r.id)).toEqual([rowB]);
    // 그 줄은 죽은 줄이다: a 가 그만 찾은 뒤에 온 c 는 아무와도 짝이 되지 않는다
    await stop('a');
    tick(500);
    const c1 = await quick('c');
    expect(c1.quick!.matched).toBe(false);
    // b 가 돌아왔다: 같은 줄이 그 시각 그대로 다시 살아나고, 늦게 온 c 가 그 줄로 들어온다
    tick(3000);
    await quick('c');
    expect((await quick('b')).quick).toEqual({ matched: false, id: rowB });
    expect(store.rows.get(rowB)).toMatchObject({ quick_at: beganA, touched_at: store.now() });
    expect((await quick('c')).quick).toEqual({ matched: true, id: rowB });
    // (있을 수 없는 일이지만) 내 줄이 이미 있는데 남의 줄에도 들어가 있었다면, 나오기만 하고 줄을 또 만들지 않는다
    const w = quickWorld();
    const rowD = (await w.quick('d')).quick!.id;
    w.tick(10_000);
    const rowE = (await w.quick('e')).quick!.id;
    expect(rowE).not.toBe(rowD);
    w.store.rows.set(rowD, { ...w.store.rows.get(rowD)!, guest: 'e', deadline: w.store.now() + QUICK_CONFIRM_MS, touched_at: w.store.now() });
    await act(w.store, 'e', 'quick', { rest: true });
    expect(w.store.rows.get(rowD)!.guest).toBeNull();
    expect([...w.store.rows.values()].filter((r) => r.host === 'e').map((r) => r.id)).toEqual([rowE]);
  });
  it('quick { rest }: 들어가 있던 줄에서는 나오고 (방장은 계속 찾는다), 상대가 들어와 있는 내 줄 · 시작된 판 · 방은 그대로 둔다', async () => {
    const { store, tick, quick } = quickWorld();
    const rest = (u: string) => act(store, u, 'quick', { rest: true });
    const rowA = (await quick('a')).quick!.id;
    tick(1000);
    expect((await quick('b')).quick).toEqual({ matched: true, id: rowA });
    // 들어간 b 가 쉰다: 그 줄에서 나온다 → 방장이 확인하러 와도 판은 시작되지 않는다. 방장의 줄은 살아 있다
    await rest('b');
    expect(store.rows.get(rowA)).toMatchObject({ status: 'waiting', guest: null, deadline: null });
    tick(500);
    expect((await quick('a')).quick).toEqual({ matched: false, id: rowA });
    // 이번에는 방장 a 가 쉰다 — c 가 들어와 확인을 기다리는 줄은 그대로 둔다 (확인하지 않으면 시작되지 않는다)
    tick(500);
    expect((await quick('c')).quick).toEqual({ matched: true, id: rowA });
    const before = { ...store.rows.get(rowA)! };
    await rest('a');
    expect(store.rows.get(rowA)).toEqual(before);
    // a 가 곧 돌아와 부르면 판이 시작된다. 시작된 판은 쉬기로 건드리지 않고 그 판을 돌려준다
    tick(500);
    const g = (await quick('a')).game!;
    expect((await rest('c')).game!.id).toBe(g.id);
    expect(store.rows.get(g.id)!.status).toBe('playing');
    // 방은 건드리지 않는다. rest 가 아닌 값은 쉬기가 아니다. stop 과 같이 오면 닫는다
    const room = (await act(store, 'b', 'create', {})).game!;
    await rest('b');
    expect(store.rows.get(room.id)!.status).toBe('waiting');
    await act(store, 'b', 'leave', { id: room.id });
    const rowB = (await act(store, 'b', 'quick', { rest: 1 })).quick!.id;
    await act(store, 'b', 'quick', { rest: true, stop: true });
    expect(store.rows.get(rowB)!.status).toBe('cancelled');
  });
  it('한참 부르지 않은 내 줄로 돌아오면 찾기를 지금부터 다시 센다 (어제 닫은 줄의 기다린 시간으로 아무하고나 짝이 되지 않는다)', async () => {
    const { store, tick, quick } = quickWorld();
    stat(store, 'b', { rating: 1500 });
    const rowA = (await quick('a')).quick!.id;
    const began = store.rows.get(rowA)!.quick_at!;
    // a 가 탭을 닫았다 (그만 찾기가 가지 않았다). 하루 뒤 b(1500)가 찾는다
    tick(86_400_000);
    const rowB = (await quick('b')).quick!.id;
    expect(rowB).not.toBe(rowA);
    tick(1000);
    // a 가 돌아왔다: 점수 차 500 은 받아들이지 않는다 (예전 줄 그대로면 하루를 기다린 셈이라 누구와도 짝이 된다)
    expect((await quick('a')).quick).toEqual({ matched: false, id: rowA });
    expect(store.rows.get(rowA)!.quick_at).toBe(store.now());
    expect(store.rows.get(rowA)!.quick_at).toBeGreaterThan(began);
    // b 쪽에서도 마찬가지다 (a 의 줄은 이제 b 보다 늦게 시작한 줄이고, 점수 차도 크다)
    tick(1000);
    expect((await quick('b')).quick).toEqual({ matched: false, id: rowB });
    // 그 뒤로 a 가 계속 부르면 찾기 시작 시각은 그대로다 (부를 때마다 다시 세지 않는다)
    const again = store.rows.get(rowA)!.quick_at;
    for (let i = 0; i < 5; i++) {
      tick(QUICK_POLL_MS);
      await quick('a');
    }
    expect(store.rows.get(rowA)!.quick_at).toBe(again);
  });
  it('들어가 있던 남의 줄에서 나올 때: 확인 마감 뒤 QUICK_KEEP_MS 안이면 그 줄의 기다린 시간을 잇고, 넘으면 지금부터 다시 센다 (경계)', async () => {
    for (const [late, kept] of [[QUICK_KEEP_MS, true], [QUICK_KEEP_MS + 1, false]] as const) {
      const { store, tick, quick } = quickWorld();
      const rowA = (await quick('a')).quick!.id;
      const beganA = store.rows.get(rowA)!.quick_at!;
      tick(1000);
      // b 가 a 의 줄에 들어갔다. 그 뒤로 a 도 b 도 부르지 않는다 (둘 다 앱을 닫았다) — 줄은 b 가 들어간 채로 남는다
      expect((await quick('b')).quick).toEqual({ matched: true, id: rowA });
      tick(QUICK_CONFIRM_MS + late);
      const b2 = await quick('b');
      expect(b2.quick!.matched).toBe(false);
      expect(store.rows.get(rowA)!.guest).toBeNull();
      expect(store.rows.get(b2.quick!.id)!.quick_at).toBe(kept ? beganA : store.now());
      // 쉬기로 나올 때도 같다 (죽은 내 줄이 잇는 시각)
      const w = quickWorld();
      const rowC = (await w.quick('c')).quick!.id;
      const beganC = w.store.rows.get(rowC)!.quick_at!;
      w.tick(1000);
      expect((await w.quick('d')).quick).toEqual({ matched: true, id: rowC });
      w.tick(QUICK_CONFIRM_MS + late);
      await act(w.store, 'd', 'quick', { rest: true });
      const rowD = [...w.store.rows.values()].find((r) => r.host === 'd' && r.status === 'waiting')!;
      expect(rowD.quick_at).toBe(kept ? beganC : w.store.now());
      expect(w.store.now() - rowD.touched_at).toBeGreaterThan(QUICK_STALE_MS);
    }
  });
  it('어제 들어가 둔 줄로 돌아온 사람은 그 줄의 하루 묵은 시각으로 아무하고나 짝이 되지 않는다', async () => {
    const { store, tick, quick } = quickWorld();
    stat(store, 'c', { rating: 1500 });
    const rowA = (await quick('a')).quick!.id;
    tick(1000);
    // b 가 a 의 줄에 들어간 채로 둘 다 앱을 닫았다. 하루 뒤 c(1500)가 찾는다
    expect((await quick('b')).quick).toEqual({ matched: true, id: rowA });
    tick(86_400_000);
    const rowC = (await quick('c')).quick!.id;
    expect(rowC).not.toBe(rowA);
    tick(1000);
    // b 가 돌아왔다: 새 줄은 지금부터 센다 → 점수 차 500 인 c 를 고르지 않고, c 도 (늦게 온) b 의 줄에 들어가지 않는다
    const b2 = await quick('b');
    expect(b2.quick!.matched).toBe(false);
    expect(store.rows.get(b2.quick!.id)!.quick_at).toBe(store.now());
    tick(1000);
    expect((await quick('c')).quick).toEqual({ matched: false, id: rowC });
    tick(1000);
    expect((await quick('b')).quick).toEqual({ matched: false, id: b2.quick!.id });
    // 계속 부르는 동안 찾기 시작 시각은 그대로다
    expect(store.rows.get(b2.quick!.id)!.quick_at).toBe(store.now() - 2000);
  });
  it('돌아온 사람은 그사이 먼저 와 있던 사람을 고른다 (예전 시각 그대로면 나보다 먼저 온 사람이 없어 아무도 못 고른다)', async () => {
    const { store, tick, quick } = quickWorld();
    const rowA = (await quick('a')).quick!.id;
    tick(3_600_000);
    // c 가 찾는다: 죽은 a 의 줄에는 들어가지 않고 자기 줄을 만든다
    const rowC = (await quick('c')).quick!.id;
    expect(rowC).not.toBe(rowA);
    tick(1000);
    // a 가 돌아왔다: 이제 a 가 늦게 온 쪽이라 c 의 줄로 간다 (예전 줄은 닫는다)
    expect((await quick('a')).quick).toEqual({ matched: true, id: rowC });
    expect(store.rows.get(rowA)!.status).toBe('cancelled');
    tick(500);
    expect((await quick('c')).game!.guest).toBe('a');
  });
  it('이어서 찾는 부름(start: false)은 그 사이 다른 창에서 연 판 · 방을 건드리지 않고, 내 찾는 줄만 닫고 알린다', async () => {
    const more = { start: false };
    // AI 판 · 방 만들기 · 남의 방에 들어가기 — 창 하나에서 찾는 동안 같은 사람이 다른 창에서 한 일
    for (const how of ['ai', 'create', 'join'] as const) {
      const { store, tick } = quickWorld();
      const rowA = (await act(store, 'a', 'quick', { start: true })).quick!.id;
      tick(QUICK_POLL_MS);
      expect((await act(store, 'a', 'quick', more)).quick).toEqual({ matched: false, id: rowA });
      const room = how === 'join' ? (await act(store, 'c', 'create', {})).game!.id : '';
      const g = (await act(store, 'a', how, how === 'ai' ? { level: 'easy' } : { id: room })).game!;
      const kept = { ...store.rows.get(g.id)! };
      // 찾던 줄은 그 창이 이미 닫았다. 그래도 이 창의 다음 부름이 새 줄을 만들거나 그쪽 판을 닫지 않는다 (몇 번을 불러도)
      for (let i = 0; i < 3; i++) {
        tick(QUICK_POLL_MS);
        expect(await act(store, 'a', 'quick', more)).toEqual({ now: store.now(), elsewhere: true });
      }
      expect(store.rows.get(g.id)).toEqual(kept);
      expect([...store.rows.values()].filter((r) => r.quick_at !== null && r.status === 'waiting')).toEqual([]);
      // 그 판이 끝나거나 방을 닫으면 다시 이어서 찾을 수 있다
      await act(store, 'a', 'leave', { id: g.id });
      expect((await act(store, 'a', 'quick', more)).quick!.matched).toBe(false);
      // 찾기를 새로 시작하면 (⚡ 를 누르면) 예전처럼 하던 것을 정리한다
      const g2 = (await act(store, 'a', 'ai', { level: 'easy' })).game!;
      expect((await act(store, 'a', 'quick', { start: true })).quick!.matched).toBe(false);
      expect(store.rows.get(g2.id)!.status).toBe('done');
    }
  });
  it('이어서 찾는 부름이 방을 여는 틈에 만든 줄 · 들어가 있던 남의 줄도 남기지 않는다', async () => {
    const { store, tick, quick } = quickWorld();
    const waiting = () => [...store.rows.values()].filter((r) => r.quick_at !== null && r.status === 'waiting');
    // 다른 창이 내 찾는 줄을 닫고 방을 넣기 직전에 이 창의 부름이 새 줄을 만들었다: 방과 찾는 줄이 함께 있다
    const room = (await act(store, 'a', 'create', {})).game!.id;
    const mine = store.mine.bind(store);
    store.mine = async (u) => (await mine(u)).filter((r) => r.quick_at !== null);
    const row = (await act(store, 'a', 'quick', { start: false })).quick!.id;
    store.mine = mine;
    tick(QUICK_POLL_MS);
    expect((await act(store, 'a', 'quick', { start: false })).elsewhere).toBe(true);
    expect(store.rows.get(row)!.status).toBe('cancelled');
    expect(store.rows.get(room)!.status).toBe('waiting');
    // 남의 줄에 들어가 확인을 기다리던 중이면 그 줄에서 나온다 — 줄 주인은 계속 찾는다 (내가 안 보는 판이 시작되지 않는다). 내 죽은 줄도 남기지 않는다
    const rowB = (await quick('b')).quick!.id;
    store.rows.set(rowB, { ...store.rows.get(rowB)!, guest: 'a', deadline: store.now() + QUICK_CONFIRM_MS });
    expect((await act(store, 'a', 'quick', { start: false })).elsewhere).toBe(true);
    expect(waiting().map((r) => [r.id, r.host, r.guest, r.deadline])).toEqual([[rowB, 'b', null, null]]);
    expect(store.rows.get(room)!.status).toBe('waiting');
  });
  it('이어서 부르는 중에 시작된 빠른 대전 판은 그대로 받는다 · 쉬기와 그만 찾기는 start 와 상관없다', async () => {
    const { store, tick, quick } = quickWorld();
    const rowA = (await act(store, 'a', 'quick', { start: true })).quick!.id;
    tick(1000);
    await quick('b');
    tick(1000);
    const g = (await act(store, 'a', 'quick', { start: false })).game!;
    expect([g.id, g.status]).toEqual([rowA, 'playing']);
    expect((await act(store, 'b', 'quick', { start: false })).game!.id).toBe(rowA);
    // 방이 있어도 쉬기 · 그만 찾기의 답에는 알림이 없다 (화면이 이미 떠났거나 가려져 있다)
    const w = quickWorld();
    await act(w.store, 'c', 'create', {});
    expect(await act(w.store, 'c', 'quick', { rest: true, start: false })).toEqual({ now: w.store.now() });
    expect(await act(w.store, 'c', 'quick', { stop: true, start: false })).toEqual({ now: w.store.now() });
  });
  it('찾기를 시작하는 순간 상대가 두어 하던 판을 못 닫았으면 다시 닫는다 (남겨 두면 다음 부름이 다른 창의 판으로 본다)', async () => {
    const { store, tick } = quickWorld();
    const id = (await act(store, 'a', 'create', {})).game!.id;
    await act(store, 'b', 'join', { id });
    await act(store, 'a', 'start', { id });
    const save = store.save.bind(store);
    let hit = 0;
    store.save = async (r, v) => {
      if (!hit && r.id === id) {
        // a 의 기권을 적으려는 바로 그 사이에 판이 바뀌었다 (상대가 두었다)
        hit++;
        const cur = store.rows.get(id)!;
        store.rows.set(id, { ...cur, version: cur.version + 1 });
      }
      return save(r, v);
    };
    expect((await act(store, 'a', 'quick', { start: true })).quick!.matched).toBe(false);
    expect(hit).toBe(1);
    const old = store.rows.get(id)!;
    expect([old.status, old.state!.result!.winner, old.rematch]).toEqual(['done', old.host === 'a' ? 1 : 0, ['x:a']]);
    tick(QUICK_POLL_MS);
    expect((await act(store, 'a', 'quick', { start: false })).elsewhere).toBeUndefined();
  });
  it('start 를 보내지 않는 예전 화면은 예전 그대로다: 부를 때마다 하던 판을 정리한다', async () => {
    const { store, tick, quick } = quickWorld();
    await quick('a');
    const g = (await act(store, 'a', 'ai', { level: 'easy' })).game!;
    tick(QUICK_POLL_MS);
    const r = await quick('a');
    expect(r.elsewhere).toBeUndefined();
    expect(r.quick!.matched).toBe(false);
    expect(store.rows.get(g.id)!.status).toBe('done');
  });
  it('고른 줄을 놓치면 닫았던 내 줄을 되살린다 (기다린 시간 · 차례를 잃지 않는다)', async () => {
    const { store, tick, quick } = quickWorld();
    // 점수 차 400: 30초 전에는 짝이 안 된다 → 둘 다 자기 줄을 갖는다
    stat(store, 'a', { rating: 1400 });
    const rowA = (await quick('a')).quick!.id;
    tick(1000);
    const rowB = (await quick('b')).quick!.id;
    const beganB = store.rows.get(rowB)!.quick_at!;
    for (let i = 0; i < 15; i++) {
      tick(2000);
      await quick('a');
      if (i < 14) expect((await quick('b')).quick).toEqual({ matched: false, id: rowB });
    }
    // 이제 b 가 a 의 줄을 고른다. 그런데 b 가 들어가려는 바로 그 사이에 c 가 먼저 들어갔다
    const save = store.save.bind(store);
    let hit = 0;
    store.save = async (r, v) => {
      if (!hit && r.id === rowA && r.guest === 'b') {
        hit++;
        const cur = store.rows.get(rowA)!;
        store.rows.set(rowA, { ...cur, guest: 'c', deadline: store.now() + QUICK_CONFIRM_MS, version: cur.version + 1 });
      }
      return save(r, v);
    };
    const b2 = await quick('b');
    expect(hit).toBe(1);
    // b 는 자기 줄에 그대로 있다: 같은 줄 · 같은 찾기 시작 시각 · 살아 있는 줄 (새 줄을 만들지 않았다)
    expect(b2.quick).toEqual({ matched: false, id: rowB });
    expect(store.rows.get(rowB)).toMatchObject({ status: 'waiting', guest: null, quick_at: beganB, touched_at: store.now() });
    expect([...store.rows.values()].filter((r) => r.host === 'b').length).toBe(1);
    expect(store.rows.get(rowA)!.guest).toBe('c');
  });
  it('quick { stop }: 찾는 줄만 닫는다 — 내 줄은 닫고, 들어가 있던 줄에서는 나오고, 시작된 판은 그대로 돌려준다', async () => {
    const { store, tick, quick } = quickWorld();
    const stop = (u: string) => act(store, u, 'quick', { stop: true });
    // 찾는 줄이 없어도 된다 (줄을 만들지 않는다)
    expect(await stop('a')).toEqual({ now: store.now() });
    expect(store.rows.size).toBe(0);
    const rowA = (await quick('a')).quick!.id;
    expect(await stop('a')).toEqual({ now: store.now() });
    expect(store.rows.get(rowA)!.status).toBe('cancelled');
    // 들어가 있던 줄에서 나온다: 방장의 줄은 그대로 살아 있고, 방장이 확인하러 와도 판은 시작되지 않는다
    tick(500);
    const rowB = (await quick('b')).quick!.id;
    tick(500);
    expect((await quick('c')).quick).toEqual({ matched: true, id: rowB });
    expect(await stop('c')).toEqual({ now: store.now() });
    expect(store.rows.get(rowB)).toMatchObject({ status: 'waiting', host: 'b', guest: null, deadline: null });
    // 그만 찾기는 내 줄을 남기지 않는다 (찾기가 끝났다 — 쉬기와 다르다)
    expect([...store.rows.values()].filter((r) => r.host === 'c')).toEqual([]);
    tick(500);
    expect((await quick('b')).quick).toEqual({ matched: false, id: rowB });
    // 이미 시작된 판은 건드리지 않고 그 판을 돌려준다 (나갈지는 화면이 정한다)
    tick(500);
    expect((await quick('c')).quick).toEqual({ matched: true, id: rowB });
    tick(500);
    const g = (await quick('b')).game!;
    const r = await stop('c');
    expect(r.game!.id).toBe(g.id);
    expect(store.rows.get(g.id)!.status).toBe('playing');
    expect(store.rows.get(g.id)!.state!.result ?? null).toBeNull();
  });
  it('quick { stop } 은 방 · AI 판을 건드리지 않는다 (찾기를 시작할 때와 다르다)', async () => {
    const { store, quick } = quickWorld();
    const room = (await act(store, 'a', 'create', {})).game!;
    const ai = (await act(store, 'b', 'ai', { level: 'normal' })).game!;
    await act(store, 'a', 'quick', { stop: true });
    await act(store, 'b', 'quick', { stop: true });
    expect(store.rows.get(room.id)!.status).toBe('waiting');
    expect(store.rows.get(ai.id)!.status).toBe('playing');
    // stop 이 아닌 값은 그만 찾기가 아니다 (찾기를 시작한다)
    expect((await act(store, 'c', 'quick', { stop: 'true' })).quick!.matched).toBe(false);
    void quick;
  });
  it('방장이 늦게 돌아오면 기다리다 지친 손님을 내보내고 계속 찾는다 (늦은 확인으로 판이 시작되지 않는다)', async () => {
    const { store, tick, quick } = quickWorld();
    const rowA = (await quick('a')).quick!.id;
    tick(1000);
    await quick('b');
    tick(QUICK_CONFIRM_MS + 500);
    const a2 = await quick('a');
    expect(a2.game).toBeUndefined();
    expect(a2.quick).toEqual({ matched: false, id: rowA });
    expect(store.rows.get(rowA)!.guest).toBeNull();
    expect(store.rows.get(rowA)!.status).toBe('waiting');
    // b 가 다시 부르면 살아난 a 의 줄로 다시 들어가고, 이번에는 제때 확인된다
    expect((await quick('b')).quick).toEqual({ matched: true, id: rowA });
    tick(1000);
    expect((await quick('a')).game!.guest).toBe('b');
  });
  it('부르지 않는 사람의 줄은 죽은 줄이다: 탭을 닫고 떠난 사람과는 짝이 되지 않는다', async () => {
    const { tick, quick } = quickWorld();
    const rowA = (await quick('a')).quick!.id;
    tick(QUICK_STALE_MS + 1);
    const b1 = await quick('b');
    expect(b1.quick!.matched).toBe(false);
    expect(b1.quick!.id).not.toBe(rowA);
    // 계속 부르는 사람의 줄은 살아 있다 (QUICK_TOUCH_MS 마다 다녀갔다고 적는다)
    for (let i = 0; i < 10; i++) {
      tick(QUICK_POLL_MS);
      await quick('b');
    }
    expect((await quick('c')).quick).toEqual({ matched: true, id: b1.quick!.id });
  });
  it('그만 찾기: 내 줄을 닫으면 아무도 못 들어오고, 들어간 쪽이 나가면 방장은 계속 찾는다', async () => {
    const { store, tick, quick } = quickWorld();
    const rowA = (await quick('a')).quick!.id;
    await act(store, 'a', 'leave', { id: rowA });
    expect(store.rows.get(rowA)!.status).toBe('cancelled');
    tick(500);
    const rowB = (await quick('b')).quick!.id;
    expect(rowB).not.toBe(rowA);
    tick(500);
    expect((await quick('c')).quick).toEqual({ matched: true, id: rowB });
    await act(store, 'c', 'leave', { id: rowB });
    expect(store.rows.get(rowB)!.guest).toBeNull();
    expect(store.rows.get(rowB)!.deadline).toBeNull();
    tick(500);
    expect((await quick('b')).quick).toEqual({ matched: false, id: rowB });
  });
  it('차단한 사람 · 나를 차단한 사람과는 만나지 않는다', async () => {
    for (const block of ['a>b', 'b>a']) {
      const { store, tick, quick } = quickWorld();
      store.blocks.add(block);
      const rowA = (await quick('a')).quick!.id;
      tick(1000);
      const b1 = await quick('b');
      expect(b1.quick!.matched).toBe(false);
      expect(b1.quick!.id).not.toBe(rowA);
      // 오래 기다려도 (점수 차 제한이 없어져도) 만나지 않는다
      for (let i = 0; i < 30; i++) {
        tick(2000);
        expect((await quick('a')).game).toBeUndefined();
        expect((await quick('b')).quick!.matched).toBe(false);
      }
      // 다른 사람과는 만난다
      expect((await quick('c')).quick).toEqual({ matched: true, id: rowA });
    }
  });
  it('찾기 시작하면 하던 다른 판은 정리된다 (방 만들기 · AI 대전과 같다), 하던 빠른 대전 판은 그대로 돌아간다', async () => {
    const { store, tick, quick, match } = quickWorld();
    const ai = (await act(store, 'a', 'ai', { level: 'normal' })).game!;
    const room = (await act(store, 'b', 'create', {})).game!;
    tick(1000);
    await quick('a');
    await quick('b');
    expect(store.rows.get(ai.id)!.status).toBe('done');
    expect(store.rows.get(ai.id)!.state!.result!.reason).toBe('leave');
    expect(store.rows.get(room.id)!.status).toBe('cancelled');
    tick(500);
    const g = (await quick('a')).game!;
    expect(g.status).toBe('playing');
    // 판 중에 다시 불러도 (새로 고침 뒤 다시 누름) 그 판으로 돌아간다 — 기권 처리하지 않는다
    tick(5000);
    expect((await quick('b')).game!.id).toBe(g.id);
    expect(store.rows.get(g.id)!.status).toBe('playing');
    void match;
  });
  it('둘이 같은 줄에 동시에 들어가려 하면 한 사람만 들어간다', async () => {
    const { store, tick, quick } = quickWorld();
    const rowA = (await quick('a')).quick!.id;
    tick(1000);
    const [b1, c1] = await Promise.all([quick('b'), quick('c')]);
    const inA = [b1, c1].filter((r) => r.quick!.matched && r.quick!.id === rowA);
    expect(inA.length).toBe(1);
    const guest = store.rows.get(rowA)!.guest;
    expect(['b', 'c']).toContain(guest);
    // 못 들어간 사람은 자기 줄에서 찾는다
    const other = guest === 'b' ? c1 : b1;
    expect(other.quick!.id).not.toBe(rowA);
    expect(store.rows.get(other.quick!.id)!.host).toBe(guest === 'b' ? 'c' : 'b');
  });
});

describe('빠른 대전: 실력 점수', () => {
  /** 끝까지 둔다 (AI 처럼 번갈아) */
  async function playOut(store: ReturnType<typeof memoryStore>, tick: (ms: number) => number, id: string) {
    let g = (await act(store, 'a', 'state', { id })).game!;
    for (let i = 0; i < 200 && g.status === 'playing'; i++) {
      const s = g.state!;
      const who = s.turn === 0 ? g.host : g.guest!;
      tick(500);
      g = (await act(store, who, 'move', { id, ply: s.ply, move: decide(s, s.turn, 'normal', aiRng(s))! })).game!;
    }
    return g;
  }
  it('끝난 빠른 대전 판: 이긴 사람이 오르고 진 사람이 내려간다 · 두 기기 모두 판에서 읽는다 · 재대결은 친선', async () => {
    const { store, tick, match } = quickWorld();
    let g = await match();
    for (let n = 0; n < 6 && (g = await playOut(store, tick, g.id)).state!.result!.winner === null; n++) {
      // 무승부면 점수가 없다 (까닭 draw) → 다시 찾아서 둔다
      expect(g.rated).toEqual({ skip: 'draw' });
      g = await match();
    }
    const win = g.state!.result!.winner!;
    const [w, l] = win === 0 ? ['a', 'b'] : ['b', 'a'];
    const after = ratedAfter(RATING_START, RATING_START);
    expect(after).toEqual([1016, 984]);
    // 판을 끝낸 요청의 답에 바로 실려 온다
    // 자리 순서 [방장, 상대] — 사람 id 는 들어 있지 않다
    expect(store.rows.get(g.id)!.host).toBe('a');
    expect(g.rated).toEqual({ by: win === 0 ? [[RATING_START, 1016], [RATING_START, 984]] : [[RATING_START, 984], [RATING_START, 1016]] });
    // 다른 기기는 판을 읽어서 안다
    expect((await act(store, l, 'state', { id: g.id })).game!.rated).toEqual(g.rated);
    expect((await act(store, w, 'lobby')).stats).toMatchObject({ rating: 1016, rated: 1 });
    expect((await act(store, l, 'lobby')).stats).toMatchObject({ rating: 984, rated: 1 });
    // 재대결: 빠른 대전이 아닌 친선 판 → 끝나도 점수는 그대로
    await act(store, 'a', 'rematch', { id: g.id });
    const again = (await act(store, 'b', 'rematch', { id: g.id })).game!;
    expect(again.quick).toBe(false);
    await act(store, 'b', 'leave', { id: again.id });
    expect((await act(store, 'a', 'state', { id: again.id })).game!.rated).toBeNull();
    expect(store.recs.get(w)!.rating).toBe(1016);
    expect(store.recs.get(l)!.rating).toBe(984);
  });
  it('방에서 한 판은 점수가 없다', async () => {
    const { store, tick } = quickWorld();
    const id = (await act(store, 'a', 'create', {})).game!.id;
    await act(store, 'b', 'join', { id });
    await act(store, 'a', 'start', { id });
    tick(30_000);
    await act(store, 'b', 'leave', { id });
    const g = (await act(store, 'a', 'state', { id })).game!;
    expect(g.quick).toBe(false);
    expect(g.rated).toBeNull();
    expect((await act(store, 'a', 'lobby')).stats).toMatchObject({ wins: 1, rating: RATING_START, rated: 0 });
  });
  it(`같은 두 사람은 ${RATED_PAIR_DAY}판까지만 점수에 들어간다 (그 뒤는 전적만)`, async () => {
    const { store, tick, match } = quickWorld();
    for (let i = 0; i < RATED_PAIR_DAY; i++) {
      const g = await match();
      tick(1000);
      await act(store, 'b', 'leave', { id: g.id });
      expect(ratedOf(store, g.id, 'a')?.[1]).toBe(store.recs.get('a')!.rating);
      tick(1000);
    }
    const before = { a: store.recs.get('a')!.rating, b: store.recs.get('b')!.rating, wins: store.recs.get('a')!.wins };
    expect(before.a).toBeGreaterThan(RATING_START);
    const g = await match();
    await act(store, 'b', 'leave', { id: g.id });
    expect(store.rows.get(g.id)!.rated).toEqual({ skip: 'pair' });
    expect(store.recs.get('a')).toMatchObject({ rating: before.a, wins: before.wins + 1, rated: RATED_PAIR_DAY });
    expect(store.recs.get('b')!.rating).toBe(before.b);
    // 다른 상대와는 들어간다
    const g2 = await match('a', 'c');
    await act(store, 'c', 'leave', { id: g2.id });
    expect(ratedOf(store, g2.id, 'c')).toEqual([RATING_START, store.recs.get('c')!.rating]);
  });
  it('판 안의 저장은 점수 결과를 덮어쓰지 않는다 (재대결 표)', async () => {
    const { store, match } = quickWorld();
    const g = await match();
    await act(store, 'b', 'leave', { id: g.id });
    const rated = store.rows.get(g.id)!.rated;
    expect(rated?.by).toBeTruthy();
    // 끝난 판에 재대결 표를 적는 저장 (a 가 누름) 뒤에도 그대로
    await expect(act(store, 'a', 'rematch', { id: g.id })).rejects.toThrow('opponent left');
    await act(store, 'a', 'leave', { id: g.id });
    expect(store.rows.get(g.id)!.rated).toEqual(rated);
  });
  it('20초 규칙을 켠 저장소 (서버의 wall_record 와 같게): 시작 SHORT_MS 안에 끝난 판은 기록 · 점수가 없고, 지나면 진 것으로 친다', async () => {
    let t = 5_000_000;
    const store = memoryStore(() => t, { a: '토끼', b: '호랑이' }, undefined, true);
    const quick = (u: string) => act(store, u, 'quick');
    const start = async () => {
      await quick('a');
      t += 500;
      await quick('b');
      t += 500;
      return (await quick('a')).game!;
    };
    // 시작 20초 직전에 나간다: 기록하지 않는다 (전적 · 점수 그대로), 까닭은 판에 적힌다
    const g1 = await start();
    t += SHORT_MS - 1;
    const left = await act(store, 'b', 'leave', { id: g1.id });
    expect(left.record).toEqual({ status: 'short', rated: { skip: 'short' } });
    expect((await act(store, 'a', 'state', { id: g1.id })).game!.rated).toEqual({ skip: 'short' });
    expect((await act(store, 'a', 'lobby')).stats).toMatchObject({ wins: 0, losses: 0, rating: RATING_START, rated: 0 });
    expect((await act(store, 'b', 'lobby')).stats).toMatchObject({ wins: 0, losses: 0, rating: RATING_START, rated: 0 });
    // 20초가 되면 나간 사람이 진 것으로 치고 점수도 바뀐다
    await act(store, 'a', 'leave', { id: g1.id });
    t += 1000;
    const g2 = await start();
    t += SHORT_MS;
    const left2 = await act(store, 'b', 'leave', { id: g2.id });
    expect(left2.record).toMatchObject({ status: 'done', rated: { by: [[RATING_START, 1016], [RATING_START, 984]] } });
    expect((await act(store, 'b', 'lobby')).stats).toMatchObject({ wins: 0, losses: 1, rating: 984, rated: 1 });
    // 방 · AI 판도 같은 규칙이다 (빠른 대전이 아니면 까닭을 판에 적지 않는다)
    t += 1000;
    const ai = (await act(store, 'a', 'ai', { level: 'normal' })).game!;
    t += 5000;
    expect((await act(store, 'a', 'leave', { id: ai.id })).record).toEqual({ status: 'short' });
    expect(store.rows.get(ai.id)!.rated ?? null).toBeNull();
  });
});

describe('실력 점수 계산 (_shared/rating.ts)', () => {
  it('등급: 경계 점수 · 숫자가 아니면 처음 점수로', () => {
    expect([0, 899, 900, 999, 1000, 1099, 1100, 1200, 1300, 1449, 1450, 9999].map((r) => tierOf(r).id))
      .toEqual(['wood', 'wood', 'stone', 'stone', 'bronze', 'bronze', 'silver', 'gold', 'jade', 'jade', 'dragon', 'dragon']);
    expect(tierOf(undefined).id).toBe('bronze');
    expect(tierOf('x').id).toBe('bronze');
    expect(tierText(1016)).toBe('🥉 청동 1016');
    expect(RATING_TIERS[0].min).toBeNull();
  });
  it('얻는 점수: 실력이 같으면 16, 약한 쪽이 이기면 더 많이, 강한 쪽이 이겨도 1 은', () => {
    expect(ratingGain(1000, 1000)).toBe(16);
    expect(ratingGain(1000, 1400)).toBeGreaterThan(ratingGain(1400, 1000));
    expect(ratingGain(1000, 1400) + ratingGain(1400, 1000)).toBe(32);
    expect(ratingGain(3000, 0)).toBe(1);
    expect(ratedAfter(5, 5)).toEqual([21, 0]);
  });
  it('짝 창: 150 → 30초 뒤 400 → 50초 뒤 누구나 (둘 중 오래 기다린 쪽 기준)', () => {
    expect([0, 29_999, 30_000, 49_999, 50_000].map(pairWindow)).toEqual([150, 150, 400, 400, Infinity]);
    expect(pairFits(1000, 0, 1150, 0)).toBe(true);
    expect(pairFits(1000, 0, 1151, 0)).toBe(false);
    expect(pairFits(1000, 0, 1400, 30_000)).toBe(true);
    expect(pairFits(1000, 30_000, 1401, 0)).toBe(false);
    expect(pairFits(1000, 0, 2600, 50_000)).toBe(true);
  });
});
