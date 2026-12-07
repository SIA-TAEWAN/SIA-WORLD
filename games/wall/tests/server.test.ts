import { describe, expect, it } from 'vitest';
import { act, memoryStore, GRACE_MS, INVITE_STALE_MS, RECORD_RETRY_MS, REMATCH_MS, ROOM_STALE_MS } from '../../../supabase/functions/_shared/wall/server.ts';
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
