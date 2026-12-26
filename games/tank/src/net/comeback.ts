import type { Backend, MatchStatus, Room } from './backend';
import type { LobbySession } from './lobby';
import type { SnapReply } from './online';

/**
 * 하던 판으로 돌아가기: 대기실에 막 들어온 기기(새로고침 · 앱을 닫았다 다시 연 것)가 낀, 아직 하고 있는 판을 찾는다.
 * 화면은 없다 — ui/online.ts 가 쓴다 (tests/comeback.test.ts).
 *
 * - 기기의 시계로 판의 나이를 재지 않는다. 방의 신호 시각(updated_at)은 서버 시계로 적혀 있어서, 시계가 몇 분 빠른 기기는
 *   멀쩡히 하던 판을 오래된 판으로 보고 스스로 나가 버린다 (내 탱크는 AI 가 이어받는다). 오래됐는지는 서버가 정한다:
 *   빠른 대전 방은 tank_quick_room 이 '하고 있는 판'만 알려 주고, 보통 방은 sweep_rooms 가 신호가 2분 없는 방을 지운다.
 * - '답을 받지 못했다'는 '판이 없다'가 아니다. 없는 것으로 넘기면 AI 가 내 탱크로 둔 점수 판이 나 모르게 끝난다 → 답을 받을 때까지 다시 묻는다.
 *   판을 찾은 뒤 다시 들어가는 중에 통신이 끊긴 것도 같다 (reenter 의 'cut'): 그 판에서 나간 것으로 하지 않고, 대기실에서 다시 묻는다.
 * - 끝난 판으로는 돌아가지 않게, 판이 끝난 기기가 방을 닫는다 (closeEnded).
 * - 한계: 턴 기록은 이 기기의 기억에만 있어 새로고침하면 사라진다. 그때 방에 답할 기기가 하나도 없으면 (reenter 의 'alone') 이어 갈 수 없어
 *   판에서 나간 것이 되고, 상대가 나중에 혼자 결과를 보내면 그대로 기록된다. 기록을 기기에 남겨 두어야 풀린다 (아직 하지 않았다)
 */

/** 하던 빠른 대전 판의 방: null = 없다 · undefined = 답을 받지 못했다 */
export type QuickBack = Room | null | undefined;

/** 하던 빠른 대전 판이 있나 (읽기만 한다 — 대기실에 들어가는 동안 미리 묻는다) */
export const readQuickGame = (be: Backend): Promise<QuickBack> => be.quickRoom().catch(() => undefined);

/** 하던 보통 방이 아직 살아 있는지 확인하는 데 기다리는 최대 시간: 끊긴 지 30초가 지나면 AI 가 이어받으므로, 서버가 늦으면 확인하지 않고 들어간다 */
const TIDY_MS = 3000;

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/**
 * 돌아갈 방을 찾는다 (sess = 막 들어온 대기실 · quick = 미리 물은 readQuickGame 의 답).
 * room = 돌아갈 방 (없으면 null) · unsure = 하던 빠른 대전 판이 있는지 아직 모른다 → 대기실을 열고 다시 묻는다 (askAgain)
 */
export async function findGame(sess: LobbySession, quick: Promise<QuickBack>): Promise<{ room: Room | null; unsure: boolean }> {
  const live = await quick;
  if (live) {
    // 빠른 대전 방은 대기실 목록에 없다
    sess.follow(live.id, live);
    return { room: live, unsure: false };
  }
  const unsure = live === undefined;
  const me = sess.me.id;
  const seated = () => sess.rooms.find((r) => r.players.some((p) => p.id === me) && !(r.gone ?? []).includes(me));
  if (seated()?.status === 'playing') await Promise.race([sess.tidy(), sleep(TIDY_MS)]);
  const mine = seated();
  if (mine?.status === 'playing') return { room: mine, unsure };
  if (mine) {
    // 끝난 판의 방에 남아 있던 내 자리는 정리한다
    await sess.backend.leaveRoom(mine.id, me).catch(() => undefined);
    await sess.refetch();
  }
  return { room: null, unsure };
}

/** 다시 들어가며 판 상태를 기다리는 시간: 처음 · 서버에 물어 본 뒤 */
export const RESUME_MS: readonly [number, number] = [5000, 10_000];

/**
 * 다시 들어가 본 끝: 판 상태를 받았다 · AI 가 이어받아 들어갈 수 없다 · 이미 끝난 판이다 · 'alone' 판은 열려 있는데 답하는 기기가 없다 ·
 * 'cut' 서버도 답하지 않았다 (내 통신이 끊긴 것이다 — 판이 어떻게 됐는지 모른다)
 */
export type Reentry = { snap: SnapReply } | 'denied' | { over: Exclude<MatchStatus, 'open'> } | 'alone' | 'cut';

/** 새로고침한 기기가 방의 다른 기기에게서 판 상태를 받는다 (resume = OnlineGame.resume · status = 이 판이 서버에서 지금 어떻게 됐나) */
export async function reenter(resume: (ms: number) => Promise<SnapReply | 'denied' | 'timeout'>, status: () => Promise<MatchStatus | null>): Promise<Reentry> {
  let st: MatchStatus | null = 'open';
  let r = await resume(RESUME_MS[0]);
  if (r === 'timeout') {
    // 아무 기기도 답하지 않는다: 그 사이 끝난 판인지 서버에 묻고, 아니면 조금 더 기다린다
    st = await status();
    if (st !== null && st !== 'open') return { over: st };
    r = await resume(RESUME_MS[1]);
  }
  if (r === 'denied') {
    // AI 가 이어받은 판이 이미 끝났을 수 있다 (상대가 결과 화면에 있으면 방이 남아 있다): 그러면 서버가 아는 결과를 알린다
    const now = await status();
    return now !== null && now !== 'open' ? { over: now } : r;
  }
  if (r !== 'timeout') return { snap: r };
  return st === null ? 'cut' : 'alone';
}

/** 보통 방: 기준 기기가 아니면 이만큼 기다렸다가, 방이 아직 게임 중일 때만 대신 닫는다 */
export const SETTLE_WAIT_MS = 5000;

/**
 * 판이 끝난 방을 닫는다 (end = SQL end_game, 실패하면 몇 번 더 · playing = 방이 아직 이 판을 하는 중인지 다시 읽는다).
 * - 보통 방: 기준 기기가 닫는다. 다른 기기는 기다렸다가 아직 열려 있을 때만 (화면이 어긋난 기기가 먼저 닫지 않게).
 * - 빠른 대전 방 (upload = 결과 보내기가 끝나는 때 → 더 보낼 것이 없나): 서버가 부른 사람만 끝낸 것으로 적으므로 (20261226093819_tank_quick_guard.sql)
 *   두 기기가 다 부른다. 보내기가 끝난 뒤에 부른다: 그 전에 새로고침한 사람은 판으로 돌아가 결과를 보내야 한다.
 *   결과가 서버에 닿지 않았으면(false) 부르지 않는다 — 새로고침하면 판으로 돌아가 다시 보낸다 (나가기를 누르면 그때 나간 것으로 적힌다)
 */
export async function closeEnded(o: { upload: Promise<boolean> | null; host: boolean; end: () => Promise<void>; playing: () => Promise<boolean> }): Promise<void> {
  if (o.upload) {
    if (!(await o.upload)) return;
  } else if (!o.host) {
    await sleep(SETTLE_WAIT_MS);
    if (!(await o.playing())) return;
  }
  for (let i = 0; i < 4; i++) {
    try {
      return await o.end();
    } catch {
      await sleep(1500 * (i + 1));
    }
  }
}

/** 답을 받지 못한 것을 다시 묻기까지 기다리는 시간 (마지막 값을 되풀이한다) */
export const AGAIN_MS: readonly number[] = [3000, 5000, 10_000, 20_000, 30_000];

/**
 * 답을 받을 때까지 다시 묻는다 (실패하면 던지는 ask 를 waits 간격으로).
 * now: 'ask' 물어도 된다 · 'wait' 지금은 답을 쓸 수 없다 (방 · 판에 들어가 있다 — 되면 그때 묻는다) · 'stop' 그만둔다
 * → 답. 그만뒀으면 undefined
 */
export async function askAgain<T>(ask: () => Promise<T>, now: () => 'ask' | 'wait' | 'stop', waits: readonly number[] = AGAIN_MS): Promise<T | undefined> {
  for (let n = 0; ; ) {
    await sleep(waits[Math.min(n, waits.length - 1)]);
    const s = now();
    if (s === 'stop') return undefined;
    if (s === 'wait') {
      n = 0;
      continue;
    }
    n++;
    let got: T;
    try {
      got = await ask();
    } catch {
      continue;
    }
    // 묻는 사이 다른 방 · 판에 들어갔으면 이 답은 버린다 (다시 물을 때는 이미 끝난 판일 수 있다)
    if (now() === 'ask') return got;
  }
}
