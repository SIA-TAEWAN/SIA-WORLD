/**
 * 테스트 모드(?local=1) 빠른 대전 백엔드 — 서버(…_tank_quick.sql)와 같은 약속을 지키는가.
 * 같은 약속의 진짜(SQL)는 scripts/pg-check.ts 의 '빠른 대전' 블록이 본다.
 */
import { describe, expect, it } from 'vitest';
import { RejectError, quickStepOf, ratedOf, roomOf, type Backend, type Room, type RoomPlayer } from '../src/net/backend';
import { createLocalBackend } from '../src/net/local';
import { ROOM_STALE_MS, type QuickX } from '../src/net/localQuick';
import { QUICK_MEET_MS, QUICK_POLL_MS, storeQuickTx, type QuickPair, type QuickTx } from '../src/net/quickSearch';
import { CLIENT_VERSION } from '../src/net/room';
import { RATED_PAIR_DAY, RATING_START, ratedAfter } from '../src/game/rating';
import { roomMap, roomOptions, roomSetups, type TurnLog } from '../src/game/replay';
import { rateHtml, rateLine } from '../src/ui/rate';
import { QUICK_HOLD_MS, QUICK_STALE_MS } from '../../../supabase/functions/_shared/quick.ts';
import { botPlay } from './bot';

const VER = CLIENT_VERSION;
const A = '11111111-1111-4111-8111-111111111111';
const B = '22222222-2222-4222-8222-222222222222';
const C = '33333333-3333-4333-8333-333333333333';

function world() {
  let t = 1_700_000_000_000;
  const mem = new Map<string, string>();
  const tx: QuickTx<QuickX> = storeQuickTx<QuickX>({ getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => void mem.set(k, v) }, 'q');
  const user = (id: string, name: string): Backend => createLocalBackend(() => ({ id, name }), { quickTx: tx, now: () => t });
  return { user, pass: (ms: number) => { t += ms; } };
}
type World = ReturnType<typeof world>;

/**
 * 두 사람을 짝짓는다 → 저마다 받은 짝. 화면(createQuickSearch)처럼 한다: 예전 줄을 닫고('stop') 시작해 2초마다 부른다
 * (방금 끝난 판의 줄이 남아 있으면 서버는 그 끝난 짝을 다시 말한다 · 점수 차가 크면 범위가 넓어질 때까지 기다려야 한다)
 */
async function pairUp(w: World, a: Backend, b: Backend): Promise<[QuickPair, QuickPair]> {
  await a.quick(VER, { how: 'stop' });
  await b.quick(VER, { how: 'stop' });
  let last: unknown = null;
  for (let i = 0; i < 45; i++) {
    const sa = await a.quick(VER);
    const sb = await b.quick(VER);
    if (sa?.state === 'pair' && sb?.state === 'pair') return [sa.pair!, sb.pair!];
    last = [sa, sb];
    w.pass(QUICK_POLL_MS);
  }
  throw new Error(`짝이 안 됐다: ${JSON.stringify(last)}`);
}

/** 기록 한 벌을 승패가 나는 판으로: 그 자리들로 봇이 두어 이긴 팀이 나오는 씨앗을 찾는다 */
const decided = new Map<string, { seed: number; log: TurnLog[]; winner: 0 | 1 }>();
function decidedGame(players: RoomPlayer[]) {
  const key = JSON.stringify(players.map((p) => [p.id, p.tank, p.team]));
  const hit = decided.get(key);
  if (hit) return hit;
  for (let seed = 1; seed < 60; seed++) {
    const mapId = roomMap('random', seed);
    const g = botPlay(roomSetups(players, seed, 'random'), mapId, seed, roomOptions('normal', 'normal', mapId), 100 + seed);
    if (g.match.over && (g.match.winner === 0 || g.match.winner === 1)) {
      const out = { seed, log: g.log, winner: g.match.winner };
      decided.set(key, out);
      return out;
    }
  }
  throw new Error('승패가 나는 판을 찾지 못했다');
}

/** 짝 → 두 자리 → 시작 (starter 가 연다). 승패가 나는 씨앗으로 연다 */
async function openGame(w: World, a: Backend, b: Backend, ida: string, idb: string, starter: 'a' | 'b' = 'a') {
  const [pa] = await pairUp(w, a, b);
  await a.quickSeat(pa.code, 'tiger');
  const seated = await b.quickSeat(pa.code, 'rabbit');
  // 고른 탱크는 시작해야 방에 적힌다 (그 전에는 '랜덤') — 여기서는 고른 대로 둔 판의 씨앗을 찾는다
  const g = decidedGame(seated.players.map((p) => ({ ...p, tank: p.id === ida ? 'tiger' : 'rabbit' })));
  const room = await (starter === 'a' ? a : b).startGame(seated.id, starter === 'a' ? ida : idb, g.seed);
  const win = room.players.find((p) => p.team === g.winner)!.id;
  return { room, log: g.log, winner: g.winner, win: win === ida ? a : b, lose: win === ida ? b : a, winId: win, loseId: win === ida ? idb : ida };
}
/** 판을 끝낸다: 진 사람이 먼저 보낸다 (그때 기록된다) → 이긴 기기가 끝을 알린다 → 두 사람이 자리를 뺀다 */
async function finishGame(g: Awaited<ReturnType<typeof openGame>>) {
  const lose = await g.lose.finishMatch(g.room.id, g.room.game_no, g.log);
  const win = await g.win.finishMatch(g.room.id, g.room.game_no, g.log);
  await g.win.endGame(g.room.id, g.room.game_no, [g.winId, g.loseId], g.winner);
  await g.win.quitGame(g.room.id, g.winId, false);
  await g.lose.quitGame(g.room.id, g.loseId, false);
  return { lose, win };
}

describe('테스트 모드 빠른 대전: 짝 → 자리 → 시작', () => {
  it('짝이 된 두 사람만 그 방에 앉고, 서버가 정한 설정으로 한 번만 열린다', async () => {
    const w = world();
    const [a, b, c] = [w.user(A, '가람'), w.user(B, '나래'), w.user(C, '다온')];
    expect(await a.quick(VER)).toEqual({ state: 'wait', waited: 0, mine: RATING_START });
    const [pa, pb] = await pairUp(w, a, b);
    expect(pa.code).toBe(pb.code);
    expect([pa.peer, pb.peer]).toEqual([B, A]);
    expect(pa.seat + pb.seat).toBe(1);
    expect([pa.name, pb.name, pa.rating]).toEqual(['나래', '가람', RATING_START]);

    // 짝이 아닌 사람 · 틀린 방은 앉지 못한다
    await expect(c.quickSeat(pa.code, 'tiger')).rejects.toThrow('no pair');
    await expect(a.quickSeat('zzzz99', 'tiger')).rejects.toThrow('no pair');
    const r1 = await a.quickSeat(pa.code, 'tiger');
    expect(r1).toMatchObject({ lobby: '~quick', quick_code: pa.code, status: 'waiting', game_no: 0, map: 'random', mode: 'normal', wind: 'normal', speed: 1.5 });
    // 고른 탱크(호랑이)는 방에 적히지 않는다: 방은 누구나 읽는다 → 먼저 앉은 사람의 탱크를 보고 고르지 못하게
    expect(r1.players).toEqual([{ id: A, name: '가람', tank: 'random', team: pa.seat, items: [], ready: true }]);
    // 다시 앉아도 그대로다 (앉은 뒤에는 탱크를 바꾸지 못한다 — 아래에서 시작한 판이 호랑이다)
    expect(await a.quickSeat(pa.code, 'rabbit')).toEqual(r1);
    // 혼자 앉은 방은 열리지 않는다 · 남은 들어오지 못한다
    await expect(a.startGame(r1.id, A, 5)).rejects.toThrow('no pair');
    await expect(c.joinRoom(r1.id, { id: C, name: '다온', tank: 'tiger', team: 0, items: [] })).rejects.toThrow('room not found');
    const r2 = await b.quickSeat(pb.code, 'zodiac');
    expect(r2.players.map((p) => [p.id, p.tank, p.team])).toEqual([[A, 'random', pa.seat], [B, 'random', pb.seat]]);
    // 자리 · 방 설정은 바꿀 수 없다
    await a.updatePlayer(r1.id, { id: A, name: '가람', tank: 'rabbit', team: pb.seat, items: ['repair'], ready: false });
    await a.setMap(r1.id, A, 'valley');
    await a.setMode(r1.id, A, 'easy');
    await a.setOptions(r1.id, A, 1, 'fast');
    await a.kickPlayer(r1.id, A, B);
    expect(await a.getRoom(r1.id)).toEqual(r2);

    // 방장이 아닌 쪽이 열어도 된다: 먼저 부른 쪽이 열고 방장이 된다. 두 번은 안 열린다
    const open = await b.startGame(r1.id, B, 777);
    expect(open).toMatchObject({ status: 'playing', game_no: 1, seed: 777, host_id: B, map: 'random', mode: 'normal', wind: 'normal', speed: 1.5, gone: [] });
    // 시작하면 고른 탱크가 방에 적힌다. 고를 수 없는 탱크(열두빛)는 막지 않고 고친다
    expect(open.players.map((p) => [p.id, p.tank, p.team, p.items, p.ready])).toEqual([[A, 'tiger', pa.seat, [], true], [B, 'tiger', pb.seat, [], true]]);
    expect((await a.getRoom(r1.id))?.players).toEqual(open.players);
    await expect(a.startGame(r1.id, A, 5)).rejects.toThrow('no pair');
    await expect(c.startGame(r1.id, C, 5)).rejects.toThrow('no pair');
    // 열린 판의 짝에는 다시 앉지 못한다 (이미 앉은 사람도 — 서버는 짝이 살아 있는지부터 본다)
    await expect(a.quickSeat(pa.code, 'tiger')).rejects.toThrow('no pair');
  });

  it('판이 열린 뒤에는 무엇을 물어도 그 판을 알려 준다 (그만 찾기 · 쉬기가 늦게 닿아도 판을 모르고 떠나지 않는다)', async () => {
    const w = world();
    const [a, b, c] = [w.user(A, '가람'), w.user(B, '나래'), w.user(C, '다온')];
    const g = await openGame(w, a, b, A, B);
    for (const how of [undefined, 'rest', 'stop'] as const) {
      const s = await a.quick(VER, how ? { how } : {});
      expect(s).toMatchObject({ state: 'play', mine: RATING_START });
      expect(s?.state === 'play' && s.room.id).toBe(g.room.id);
    }
    expect((await b.quickRoom())?.id).toBe(g.room.id);
    expect(await c.quickRoom()).toBeNull();
    // 판 중에 찾아도 줄이 생기지 않는다: 다른 사람이 나와 짝이 되지 않는다
    expect(await c.quick(VER)).toMatchObject({ state: 'wait' });
    expect(await a.quick(VER)).toMatchObject({ state: 'play' });
    expect(await c.quick(VER)).toMatchObject({ state: 'wait' });
    // 나간 사람에게는 더 알리지 않는다 (보통 찾기로 돌아간다)
    await a.quitGame(g.room.id, A, true);
    expect(await a.quickRoom()).toBeNull();
    expect((await a.getRoom(g.room.id))?.gone).toEqual([A]);
    expect(await a.quick(VER, { how: 'stop' })).toMatchObject({ state: 'none' });
    // 둘 다 나가면 방이 지워진다
    await b.quitGame(g.room.id, B, true);
    expect(await b.getRoom(g.room.id)).toBeNull();
  });

  it('신호가 오래 끊긴 방은 아직 지워지지 않았어도 하고 있는 판이 아니다', async () => {
    const w = world();
    const [a, b] = [w.user(A, '가람'), w.user(B, '나래')];
    const g = await openGame(w, a, b, A, B);
    w.pass(ROOM_STALE_MS - 1000);
    expect((await a.quickRoom())?.id).toBe(g.room.id);
    w.pass(2000);
    expect(await a.quickRoom()).toBeNull();
    // 상대가 다시 신호를 보내면 (판은 이어지고 있었다) 하고 있는 판이다
    await b.touchRoom(g.room.id, B);
    expect((await a.quickRoom())?.id).toBe(g.room.id);
  });

  it('만나기를 그만둔 것이 먼저 닿으면 판은 열리지 않는다', async () => {
    const w = world();
    const [a, b] = [w.user(A, '가람'), w.user(B, '나래')];
    for (const how of ['stop', 'rest'] as const) {
      const [pa] = await pairUp(w, a, b);
      await a.quickSeat(pa.code, 'tiger');
      const r = await b.quickSeat(pa.code, 'tiger');
      expect(await a.quick(VER, { how })).toMatchObject({ state: 'none' });
      await expect(b.startGame(r.id, B, 9)).rejects.toThrow('no pair');
      await expect(a.startGame(r.id, A, 9)).rejects.toThrow('no pair');
      expect((await b.getRoom(r.id))?.status).toBe('waiting');
      // 떠나는 기기가 자리를 뺀다. 마지막 사람이 나가면 방이 지워진다
      await a.leaveRoom(r.id, A);
      expect((await b.getRoom(r.id))?.players.map((p) => p.id)).toEqual([B]);
      await b.leaveRoom(r.id, B);
      expect(await b.getRoom(r.id)).toBeNull();
      await b.quick(VER, { how: 'stop' });
    }
    // 못 만남 알림(drop)도 같다
    const [pa] = await pairUp(w, a, b);
    const r = await a.quickSeat(pa.code, 'tiger');
    await b.quickSeat(pa.code, 'tiger');
    expect(await a.quick(VER, { drop: pa.code })).toMatchObject({ state: 'wait' });
    await expect(b.startGame(r.id, B, 9)).rejects.toThrow('no pair');
  });

  it('짝이 된 뒤 사라진 사람과는 판이 열리지 않는다 (끊긴 기기를 본 적 없는 점수 판에 앉히지 않는다) · 돌아와 다시 부르면 열린다', async () => {
    const w = world();
    const [a, b] = [w.user(A, '가람'), w.user(B, '나래')];
    const [pa] = await pairUp(w, a, b);
    await a.quickSeat(pa.code, 'tiger');
    const r = await b.quickSeat(pa.code, 'rabbit');
    // 나래의 기기가 끊겼다: '그만 찾기'는 닿지 않고, 짝과 자리는 그대로 남아 있다
    w.pass(QUICK_STALE_MS + 1);
    expect(await a.quick(VER)).toMatchObject({ state: 'pair' });
    await expect(a.startGame(r.id, A, 9)).rejects.toThrow('no pair');
    expect(await a.getRoom(r.id)).toMatchObject({ status: 'waiting', game_no: 0 });
    expect(await b.quickRoom()).toBeNull();
    expect(await b.quick(VER)).toMatchObject({ state: 'pair' });
    expect(await a.startGame(r.id, A, 9)).toMatchObject({ status: 'playing', game_no: 1 });
  });

  it('짝이 된 지 20초가 지났으면 방금 부른 상대와도 열리지 않는다 (서버가 짝을 붙들어 두는 시간)', async () => {
    const w = world();
    const [a, b] = [w.user(A, '가람'), w.user(B, '나래')];
    const [pa] = await pairUp(w, a, b);
    await a.quickSeat(pa.code, 'tiger');
    const r = await b.quickSeat(pa.code, 'rabbit');
    // (pairUp 은 짝이 된 다음 걸음에 돌아온다 — 이미 QUICK_POLL_MS 가 지났다)
    w.pass(QUICK_HOLD_MS - QUICK_POLL_MS);
    expect(await b.quick(VER)).toMatchObject({ state: 'pair' });
    w.pass(1);
    await expect(a.startGame(r.id, A, 9)).rejects.toThrow('no pair');
    expect(await a.getRoom(r.id)).toMatchObject({ status: 'waiting', game_no: 0 });
  });

  it('판을 끝낸 사람만 나간 것으로 적힌다: 연 사람이 바로 닫아도 상대는 판이 있다는 답을 받는다', async () => {
    const w = world();
    const [a, b, c] = [w.user(A, '가람'), w.user(B, '나래'), w.user(C, '다온')];
    const g = await openGame(w, a, b, A, B);
    for (const present of [[], [A]]) {
      await a.endGame(g.room.id, 1, present, null);
      expect(await b.quick(VER)).toMatchObject({ state: 'play', room: { id: g.room.id } });
      expect((await b.quickRoom())?.players.map((p) => p.id).sort()).toEqual([A, B]);
      // 닫은 사람에게는 그 판을 더 알리지 않는다
      expect(await a.quickRoom()).toBeNull();
    }
    // 판에 없는 사람 · 다른 판 번호는 아무것도 바꾸지 않는다
    await c.endGame(g.room.id, 1, [], null);
    await b.endGame(g.room.id, 2, [], null);
    expect(await b.quickRoom()).toMatchObject({ id: g.room.id, gone: [A] });
    // 둘 다 끝냈으면 방이 지워진다: 서버가 결과를 받지 않은 판(너무 짧은 판)도 새로고침이 끝난 판으로 되돌리지 않는다
    await b.endGame(g.room.id, 1, [A, B], null);
    expect([await a.getRoom(g.room.id), await a.quickRoom(), await b.quickRoom()]).toEqual([null, null, null]);
    // 방이 없어도 결과는 받는다
    expect(await g.lose.finishMatch(g.room.id, 1, g.log)).toMatchObject({ recorded: true });
  });

  it('옛 판본 탭은 찾지 못한다 (그만 찾기 · 쉬기는 된다)', async () => {
    const w = world();
    const [a, b] = [w.user(A, '가람'), w.user(B, '나래')];
    for (const v of [VER - 1, VER + 1]) {
      const e: unknown = await a.quick(v).catch((x) => x);
      expect(e).toBeInstanceOf(RejectError);
      expect((e as Error).message).toBe('old rules');
      for (const how of ['stop', 'rest'] as const) expect(await a.quick(v, { how })).toMatchObject({ state: 'none' });
    }
    // 줄이 생기지 않았다: 다른 사람과 짝이 되지 않는다
    expect(await b.quick(VER)).toMatchObject({ state: 'wait' });
  });

  it('신호가 끊긴 방은 2분 뒤 치워진다', async () => {
    const w = world();
    const [a, b, c] = [w.user(A, '가람'), w.user(B, '나래'), w.user(C, '다온')];
    const [pa] = await pairUp(w, a, b);
    const r = await a.quickSeat(pa.code, 'tiger');
    w.pass(60_000);
    await a.touchRoom(r.id, A);
    w.pass(100_000);
    await c.quick(VER, { how: 'stop' });
    expect(await a.getRoom(r.id)).not.toBeNull();
    w.pass(30_000);
    await c.quick(VER, { how: 'stop' });
    expect(await a.getRoom(r.id)).toBeNull();
  });
});

describe('테스트 모드 빠른 대전: 결과 · 실력 점수', () => {
  it('진 사람이 보내면 그때 기록되고 점수가 한 번 움직인다', async () => {
    const w = world();
    const [a, b, c] = [w.user(A, '가람'), w.user(B, '나래'), w.user(C, '다온')];
    const g = await openGame(w, a, b, A, B, 'b');
    const [wa, la] = ratedAfter(RATING_START, RATING_START);
    // 판에 없는 사람 · 끝나지 않은 기록 · 없는 판
    await expect(c.finishMatch(g.room.id, 1, g.log)).rejects.toBeInstanceOf(RejectError);
    await expect(g.lose.finishMatch(g.room.id, 1, g.log.slice(0, 1))).rejects.toThrow('not finished');
    await expect(g.lose.finishMatch(g.room.id, 2, g.log)).rejects.toThrow('no game');
    const r1 = await g.lose.finishMatch(g.room.id, 1, g.log);
    expect(r1).toEqual({ recorded: true, pending: false, disputed: false, winner: g.winner, quick: true, rated: { before: RATING_START, after: la } });
    const r2 = await g.win.finishMatch(g.room.id, 1, g.log);
    expect(r2).toEqual({ recorded: true, pending: false, disputed: false, winner: g.winner, quick: true, rated: { before: RATING_START, after: wa } });
    // 다시 보내도 점수는 그대로다
    expect((await g.lose.finishMatch(g.room.id, 1, g.log)).rated).toEqual({ before: RATING_START, after: la });
    expect((await g.win.quick(VER, { how: 'stop' }))?.mine).toBe(wa);
    expect((await g.lose.quick(VER, { how: 'stop' }))?.mine).toBe(la);
    // 결과를 보낸 사람에게는 그 판을 더 알리지 않는다 (방이 아직 게임 중이어도)
    expect(await g.win.quickRoom()).toBeNull();
    // 끝난 방은 다시 열리지 않는다
    await g.win.endGame(g.room.id, 1, [A, B], g.winner);
    expect(await a.getRoom(g.room.id)).toMatchObject({ status: 'playing', game_no: 1, gone: [g.winId] });
    await expect(a.startGame(g.room.id, A, 3)).rejects.toThrow('no pair');
    // 결과 화면을 떠날 때 자리를 뺀다 → 방이 지워진다
    await a.quitGame(g.room.id, A, false);
    await b.quitGame(g.room.id, B, false);
    expect(await a.getRoom(g.room.id)).toBeNull();
  });

  it('이긴 사람만 보냈으면 기다리고, 진 사람의 결과가 닿으면 다시 물었을 때 점수가 온다', async () => {
    const w = world();
    const [a, b] = [w.user(A, '가람'), w.user(B, '나래')];
    const g = await openGame(w, a, b, A, B);
    const first = await g.win.finishMatch(g.room.id, 1, g.log);
    expect(first).toEqual({ recorded: false, pending: true, disputed: false, winner: g.winner, quick: true, rated: null });
    expect((await g.win.quick(VER, { how: 'stop' }))?.mine).toBe(RATING_START);
    await g.lose.finishMatch(g.room.id, 1, g.log);
    const again = await g.win.finishMatch(g.room.id, 1, g.log);
    expect(again).toMatchObject({ recorded: true, pending: false, rated: { before: RATING_START, after: ratedAfter(RATING_START, RATING_START)[0] } });
  });

  it(`같은 두 사람의 판은 하루 ${RATED_PAIR_DAY}판까지만 점수에 들어간다`, async () => {
    const w = world();
    const [a, b, c] = [w.user(A, '가람'), w.user(B, '나래'), w.user(C, '다온')];
    let last: Awaited<ReturnType<typeof finishGame>> | null = null;
    for (let i = 0; i < RATED_PAIR_DAY; i++) {
      last = await finishGame(await openGame(w, a, b, A, B));
      expect(last.win.rated, `${i + 1}번째 판`).toHaveProperty('after');
    }
    const mineA = (await a.quick(VER, { how: 'stop' }))!.mine;
    const mineB = (await b.quick(VER, { how: 'stop' }))!.mine;
    expect(mineA + mineB).toBeLessThanOrEqual(2 * RATING_START);
    const over = await finishGame(await openGame(w, a, b, A, B));
    expect(over.win).toMatchObject({ recorded: true, quick: true, rated: { skip: 'pair' } });
    expect(over.lose.rated).toEqual({ skip: 'pair' });
    expect((await a.quick(VER, { how: 'stop' }))!.mine).toBe(mineA);
    // 다른 상대와의 판은 점수에 들어간다
    const other = await finishGame(await openGame(w, a, c, A, C));
    expect(other.win.rated).toHaveProperty('after');
  });
});

describe('테스트 모드: 비웠다 돌아온 기기가 묻는 판 상태 (matchStatus)', () => {
  it('열린 판 → 상대의 결과만 왔다 · 내 결과를 보냈다 → 승패. 남의 판 · 없는 판은 none', async () => {
    const w = world();
    const [a, b, c] = [w.user(A, '가람'), w.user(B, '나래'), w.user(C, '다온')];
    const g = await openGame(w, a, b, A, B);
    const ask = (u: Backend, no = 1) => u.matchStatus(g.room.id, no);
    expect([await ask(a), await ask(b), await ask(c), await ask(a, 2)]).toEqual(['open', 'open', 'none', 'none']);
    await g.win.finishMatch(g.room.id, 1, g.log);
    expect([await ask(g.win), await ask(g.lose), await ask(c)]).toEqual(['sent', 'claimed', 'none']);
    await g.lose.finishMatch(g.room.id, 1, g.log);
    expect([await ask(g.win), await ask(g.lose), await ask(c)]).toEqual(['win', 'lose', 'none']);
    // 방이 없어져도 판은 남아 있다
    await a.quitGame(g.room.id, A, false);
    await b.quitGame(g.room.id, B, false);
    expect(await a.getRoom(g.room.id)).toBeNull();
    expect([await ask(g.win), await ask(g.lose)]).toEqual(['win', 'lose']);
  });
});

describe('서버 답 다듬기', () => {
  const room: Room = { id: 'r1', lobby: '~quick', name: '빠른 대전', map: 'random', status: 'playing', players: [], seed: 1, host_id: null, game_no: 1, created_at: '', quick_code: 'q1234' };
  it('찾기 한 걸음: play 는 방 줄이 온전할 때만', () => {
    expect(quickStepOf({ state: 'play', room, mine: 1016 })).toEqual({ state: 'play', room, mine: 1016 });
    expect(quickStepOf({ state: 'play', room })).toEqual({ state: 'play', room, mine: RATING_START });
    expect(quickStepOf({ state: 'play', room: null, mine: 1 })).toBeNull();
    expect(quickStepOf({ state: 'play', room: { id: 'r1' } })).toBeNull();
    expect(quickStepOf({ state: 'wait', waited: 4000, mine: 990 })).toEqual({ state: 'wait', waited: 4000, mine: 990 });
    expect(quickStepOf({ state: 'pair', waited: 1, code: 'q0a1b2c3', peer: B, seat: 1, name: '나래', rating: 1200, opened: false, mine: 1000 }))
      .toEqual({ state: 'pair', waited: 1, mine: 1000, pair: { code: 'q0a1b2c3', peer: B, name: '나래', rating: 1200, seat: 1, opened: false } });
    // 짝인데 방 · 상대 · 자리가 온전하지 않으면 답으로 치지 않는다
    expect(quickStepOf({ state: 'pair', waited: 1, code: 'Q!', peer: B, seat: 1 })).toBeNull();
    expect(quickStepOf({ state: 'pair', waited: 1, code: 'q0a1b2c3', peer: B, seat: 2 })).toBeNull();
    expect(quickStepOf(null)).toBeNull();
    expect(quickStepOf({ state: 'gone' })).toBeNull();
    expect(roomOf({ id: '', players: [] })).toBeNull();
  });
  it('점수 결과: 팀 순서로 온 것에서 내 팀 줄만', () => {
    const by = { by: [[1000, 1016], [1000, 984]] };
    expect(ratedOf(by, 0)).toEqual({ before: 1000, after: 1016 });
    expect(ratedOf(by, 1)).toEqual({ before: 1000, after: 984 });
    expect(ratedOf(by, 2)).toBeNull();
    expect(ratedOf(by, null)).toBeNull();
    expect(ratedOf({ skip: 'pair' }, 0)).toEqual({ skip: 'pair' });
    expect(ratedOf(null, 0)).toBeNull();
    expect(ratedOf({ by: [['x', 1], [1, 2]] }, 0)).toBeNull();
  });
});

describe('결과 화면의 실력 점수 줄', () => {
  it('오른 점수 · 내린 점수 · 그대로', () => {
    expect(rateHtml({ before: 1000, after: 1016 }, false, false)).toContain('class="rate up"');
    expect(rateHtml({ before: 1000, after: 1016 }, false, false)).toMatch(/1000 → <b>1016<\/b> <em>\+16<\/em>/);
    expect(rateHtml({ before: 1000, after: 984 }, false, false)).toMatch(/class="rate down".*<em>-16<\/em>/);
    expect(rateHtml({ before: 0, after: 0 }, false, false)).toMatch(/class="rate same".*<em>±0<\/em>/);
  });
  it('점수가 없는 까닭을 말한다', () => {
    expect(rateHtml(null, true, false)).toContain('무승부');
    expect(rateHtml({ skip: 'pair' }, false, false)).toContain(`하루 ${RATED_PAIR_DAY}판`);
    expect(rateHtml({ skip: 'gone' }, false, false)).toContain('들어가지 않았어요');
    expect(rateHtml(null, false, true)).toContain('기록될 때');
    expect(rateHtml(null, false, false)).toBe('');
    const base = { recorded: false, pending: false, winner: 0 };
    expect(rateLine({ ...base, disputed: true, rated: null }, false)).toContain('기기마다 결과가 달라');
    expect(rateLine({ ...base, disputed: false, pending: true }, false)).toContain('기록될 때');
    expect(rateLine('nolog', false)).toContain('이 기기는 결과를 올리지 못해요');
    expect(rateLine('failed', false)).toContain('결과를 올리지 못했어요');
    expect(rateLine('rejected', false)).toContain('그대로예요');
  });
});

describe('화면의 숫자는 서버의 숫자 안에 있다', () => {
  it('찾는 간격 · 만남을 기다리는 시간', () => {
    // 세 번 못 불러도 줄이 살아 있다 · 서버가 짝을 붙들어 두는 동안 포기를 알린다
    expect(QUICK_POLL_MS * 3).toBeLessThan(QUICK_STALE_MS);
    expect(QUICK_MEET_MS + 2 * QUICK_POLL_MS).toBeLessThan(QUICK_HOLD_MS);
  });
});
