/**
 * 빠른 대전 찾기 — 화면 없는 제어기 (ui/pvp.ts 가 쓴다).
 *
 * 짝짓기는 서버가 한다 (SQL war_quick → _quick_seek, 규칙은 supabase/functions/_shared/quick.ts 맨 위).
 * 이 파일은 QUICK_POLL_MS 마다 '찾기 한 걸음'을 부르고 답을 화면에 알릴 뿐이다:
 *
 *   start()            찾기 시작. 먼저 예전 줄을 닫고('stop') 새로 센다
 *   답 wait            hooks.onWait(기다린 ms, 내 점수)
 *   답 pair            hooks.onPair(짝) — 화면이 그 방에 들어가 판을 연다. 만나는 동안에도 계속 부른다 (상대가 떠났는지 서버가 안다)
 *                      같은 짝은 한 번만 알린다. 짝이 풀리면 hooks.onUnpair() (화면이 방에서 나온다) 뒤 다시 찾는다
 *   fail(code)         화면이 '이 짝과는 못 만났다'고 알린다 (판을 열지 못했다 · 상대가 들어오지 못했다)
 *                      QUICK_MEET_MS 안에 판이 시작되지 않아도 같다 → 다음 걸음에 drop 을 실어 서버가 두 줄을 풀게 한다
 *   started()          판이 시작됐다: 그만 부른다
 *   rest() / resume()  화면을 가렸다 / 돌아왔다 — 가린 동안에는 짝이 되지 않게 서버에 쉰다고 알린다
 *   stop()             그만 찾기
 *   hooks.onEnd(why)   찾기가 저절로 끝났다 (판이 시작된 것이 아니다): QuickEnd
 *
 * 서버에 보내는 것은 한 번에 하나씩, 보낸 차례대로다 (앞 것의 답을 받은 뒤 다음 것) —
 * 쉬기와 다시 찾기, 못 만남 알림과 다음 찾기가 서버에 뒤바뀌어 닿지 않는다.
 */
import type { PvpMatch, QuickAnswer, QuickPair } from './api.ts';
import type { PvpServer } from './rooms.ts';

/** 찾는 동안 서버를 부르는 간격 (서버는 8초 안에 부른 줄만 살아 있다고 본다) */
export const QUICK_POLL_MS = 2000;
/** 짝이 된 뒤 판이 시작되기를 기다려 주는 시간. 넘으면 못 만난 것으로 알린다 (서버가 짝을 붙들어 두는 20초보다 짧아야 한다) */
export const QUICK_MEET_MS = 12_000;
/** 이만큼 찾아도 없으면 그만둔다 */
export const QUICK_GIVE_UP_MS = 180_000;
/** 서버 답을 이만큼 못 받으면 그만둔다 */
export const QUICK_LOST_MS = 20_000;
/** 결과가 '기다리는 중'으로 돌아온 판을 다시 물어 보는 때 (앞 물음 뒤로 ms) — settledResult */
export const RATE_RECHECK_MS: readonly number[] = [3000, 8000];

/**
 * 찾기가 끝난 까닭: meet = 여러 번 만나지 못했다 (서버가 끝냈다) · giveup = 오래 찾아도 없다 ·
 * closed = 게임이 닫혔다 · lost = 서버 답이 없다 · refused = 서버가 거절했다 (로그인이 풀렸다 등)
 */
export type QuickEnd = 'meet' | 'giveup' | 'closed' | 'lost' | 'refused';

export interface QuickHooks {
  onWait(waitedMs: number, mine: number): void;
  onPair(p: QuickPair): void;
  onUnpair(): void;
  onEnd(why: QuickEnd): void;
}
export interface QuickSearch {
  start(): void;
  stop(): Promise<void>;
  rest(): void;
  resume(): void;
  started(): void;
  fail(code: string): void;
  /** idle = 찾지 않는다 · seek = 찾는 중 (만나는 중 포함) · rest = 쉬는 중 · play = 판이 시작됐다 */
  phase(): 'idle' | 'seek' | 'rest' | 'play';
  /** 지금 만나는 짝 */
  pair(): QuickPair | null;
}
type Ask = (ver: number, o?: { how?: 'stop' | 'rest'; drop?: string | null }) => Promise<QuickAnswer | null>;

/**
 * 빠른 대전 방의 서버 판 (WarRoom.server): 짝이 된 그 사람과, 서버가 정한 진영으로만 열고 · 들어간다.
 * 다른 사람이 방에 끼어 있거나 진영이 어긋나면 열지 않는다 (null = 못 열었다 → 화면이 못 만난 것으로 친다).
 */
export function quickServer(
  api: { quickOpen(code: string): Promise<{ no: number; seed: number } | null>; pvpJoin(room: string): Promise<PvpMatch | null>; pvpVoid(room: string): Promise<boolean> },
  me: string, p: QuickPair,
): PvpServer {
  return {
    open: (code, opp, side) => (code === p.code && opp === p.peer && side === p.seat ? api.quickOpen(code) : Promise.resolve(null)),
    join: async (room) => {
      const m = await api.pvpJoin(room);
      return m && room.startsWith(`${p.code}:`) && m.players[p.seat] === me && m.players[1 - p.seat] === p.peer ? m : null;
    },
    void: (room) => (room.startsWith(`${p.code}:`) ? api.pvpVoid(room) : Promise.resolve(false)),
  };
}

/**
 * 빠른 대전 결과 다시 묻기. 이긴 쪽 보고가 먼저 닿으면 서버는 '기다리는 중'(pending)이라고 답한다 —
 * 진 쪽 보고가 곧 닿으면 그때 판이 기록되고 점수가 정해지므로, 결과 창이 떠 있는 동안 같은 보고를 몇 번 더 보내 본다
 * (서버는 처음 보고만 남기고, 같은 보고를 다시 받으면 지금 상태를 답한다 — war_pvp_report_verified).
 * → 기록된(기다리지 않는) 답. 끝내 기다리는 중이거나 · 못 보냈거나 · 창을 닫았으면(alive 가 false) null
 */
export async function settledResult<T extends { pending?: boolean; error?: string }>(
  send: () => Promise<T | null>, alive: () => boolean, waits: readonly number[] = RATE_RECHECK_MS,
  sleep: (ms: number) => Promise<void> = (ms) => new Promise((r) => setTimeout(r, ms)),
): Promise<T | null> {
  for (const ms of waits) {
    await sleep(ms);
    if (!alive()) return null;
    let res: T | null = null;
    try { res = await send(); } catch { res = null; }
    if (!alive()) return null;
    if (res && !res.error && !res.pending) return res;
  }
  return null;
}

export function createQuickSearch(ask: Ask, ver: number, hooks: QuickHooks, now: () => number = () => Date.now()): QuickSearch {
  let phase: 'idle' | 'seek' | 'rest' | 'play' = 'idle';
  /** 찾기 · 쉬기 · 그만 찾기가 바뀔 때마다 올린다: 그 전에 보낸 것의 답은 버린다 */
  let gen = 0;
  let pair: QuickPair | null = null;
  let pairAt = 0;
  /** 서버에 '못 만났다'고 알릴 방 (답을 받을 때까지 다시 싣는다) */
  let dropCode: string | null = null;
  /** 내가 포기한 방: 늦게 온 답이 그 짝을 다시 말해도 들어가지 않는다 */
  const dropped = new Set<string>();
  let since = 0;
  let okAt = 0;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let chain: Promise<void> = Promise.resolve();

  const send = (fn: () => Promise<void>): Promise<void> => {
    chain = chain.then(fn, fn);
    return chain;
  };
  const quiet = (how: 'stop' | 'rest') => send(async () => { try { await ask(ver, { how }); } catch { /* 줄은 8초 뒤 저절로 죽는다 */ } });
  const clear = () => {
    if (timer) clearTimeout(timer);
    timer = null;
  };
  const unpair = () => {
    if (!pair) return;
    pair = null;
    hooks.onUnpair();
  };
  /** 찾기를 끝낸다 (서버 줄도 닫는다 — 서버가 이미 지운 'meet' 은 빼고) */
  const end = (why: QuickEnd) => {
    phase = 'idle';
    gen++;
    clear();
    unpair();
    if (why !== 'meet') void quiet('stop');
    hooks.onEnd(why);
  };
  const again = () => {
    clear();
    if (phase === 'seek') timer = setTimeout(() => { timer = null; void step().then(again); }, QUICK_POLL_MS);
  };
  const step = (): Promise<void> => send(async () => {
    if (phase !== 'seek') return;
    const g = gen;
    const drop = dropCode;
    let a: QuickAnswer | null;
    try {
      a = await ask(ver, drop ? { drop } : {});
    } catch (e) {
      // 서버가 일부러 거절했다 (api 의 ApiError — 이 파일은 api 를 들이지 않는다: 숫자를 node 검사 스크립트가 읽는다)
      if (g === gen) end(e instanceof Error && e.message.includes('game closed') ? 'closed' : 'refused');
      return;
    }
    if (g !== gen) return;
    const t = now();
    if (!a) {
      if (t - okAt >= QUICK_LOST_MS) end('lost');
      return;
    }
    okAt = t;
    if (drop && dropCode === drop) dropCode = null;
    if (a.state === 'none') {
      // 줄이 없다: 'meet' 이면 서버가 끝낸 것, 아니면 다음 걸음에 새 줄이 생긴다
      if (a.why === 'meet') end('meet');
      else unpair();
      return;
    }
    const p = a.state === 'pair' && a.pair && !dropped.has(a.pair.code) ? a.pair : null;
    if (p) {
      if (!pair || pair.code !== p.code) {
        unpair();
        pair = p;
        pairAt = t;
        hooks.onPair(p);
      } else if (t - pairAt >= QUICK_MEET_MS) {
        fail(p.code);
      } else {
        pair = p;
      }
      return;
    }
    unpair();
    if (t - since >= QUICK_GIVE_UP_MS) {
      end('giveup');
      return;
    }
    hooks.onWait(a.waited, a.mine);
  });
  /** 지금 한 걸음, 그 뒤로는 간격대로 */
  const kick = () => {
    clear();
    void step().then(again);
  };
  function fail(code: string): void {
    if (phase !== 'seek' || !pair || pair.code !== code) return;
    dropped.add(code);
    dropCode = code;
    unpair();
    kick();
  }

  return {
    start() {
      // 찾는 중 · 쉬는 중에는 그대로 둔다 (끝난 판 뒤의 '다른 상대 찾기'는 play 에서 온다)
      if (phase === 'seek' || phase === 'rest') return;
      phase = 'seek';
      gen++;
      pair = null;
      dropCode = null;
      dropped.clear();
      since = okAt = now();
      // 예전 찾기의 줄(방금 끝난 판의 줄 포함)을 닫고 시작한다 — 남은 줄이 있으면 서버가 끝난 짝을 다시 말한다
      void quiet('stop');
      kick();
    },
    stop() {
      if (phase === 'idle' || phase === 'play') return chain;
      phase = 'idle';
      gen++;
      clear();
      unpair();
      return quiet('stop');
    },
    rest() {
      if (phase !== 'seek') return;
      phase = 'rest';
      gen++;
      clear();
      // 서버가 쉬기에서 짝을 풀어 준다 (상대는 그대로 찾는다)
      dropCode = null;
      unpair();
      void quiet('rest');
    },
    resume() {
      if (phase !== 'rest') return;
      phase = 'seek';
      gen++;
      since = okAt = now();
      kick();
    },
    started() {
      if (phase !== 'seek') return;
      phase = 'play';
      gen++;
      clear();
      pair = null;
    },
    fail,
    phase: () => phase,
    pair: () => pair,
  };
}
