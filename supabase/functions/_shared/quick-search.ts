/**
 * 빠른 대전 — 기기 쪽 공용 조각 (화면은 없다). 시아대전이 처음 쓰고 시아탱크가 이어 쓴다.
 *
 * 짝짓기는 서버가 한다: SQL <게임>_quick → _quick_seek (규칙은 quick.ts 맨 위). 이 파일이 맡는 것:
 *   ① createQuickSearch  QUICK_POLL_MS 마다 '찾기 한 걸음'을 부르고 답을 화면에 알리는 제어기
 *   ② normalizeQuick     서버 답 다듬기
 *   ③ settledResult      '기다리는 중'으로 돌아온 결과를 다시 묻기
 *   ④ 테스트 모드(?local=1)의 줄 — 서버 quick_seeks 대신 이 브라우저에 두고 quick.ts 의 같은 규칙으로 돌린다
 *      (LocalQuick · idbQuickTx · storeQuickTx · quickStepOn · quickOpenOn)
 * 게임마다 다른 것 (짝이 된 뒤 방에 들어가 판을 여는 길 · 화면) 은 각 게임에 있다: games/war/src/net/quick.ts · src/ui/pvp.ts.
 *
 * 제어기:
 *   start()            찾기 시작. 먼저 예전 줄을 닫고('stop') 새로 센다
 *   답 wait            hooks.onWait(기다린 ms, 내 점수)
 *   답 pair            hooks.onPair(짝) — 화면이 그 방에 들어가 판을 연다. 만나는 동안에도 계속 부른다 (상대가 떠났는지 서버가 안다)
 *                      같은 짝은 한 번만 알린다. 짝이 풀리면 hooks.onUnpair() (화면이 방에서 나온다) 뒤 다시 찾는다
 *   fail(code)         화면이 '이 짝과는 못 만났다'고 알린다 (판을 열지 못했다 · 상대가 들어오지 못했다)
 *                      QUICK_MEET_MS 안에 판이 시작되지 않아도 같다 → 다음 걸음에 drop 을 실어 서버가 두 줄을 풀게 한다
 *   started()          판이 시작됐다: 그만 부른다
 *   rest() / resume()  화면을 가렸다 / 돌아왔다 — 가린 동안에는 짝이 되지 않게 서버에 쉰다고 알린다.
 *                      만나던 중이었으면 그 짝은 버린 것이다: 돌아온 첫 걸음에 drop 으로 알리고, 다시 말해도 들어가지 않는다
 *   stop()             그만 찾기
 *   hooks.onEnd(why)   찾기가 저절로 끝났다 (판이 시작된 것이 아니다): QuickEnd
 *
 * 서버에 보내는 것은 한 번에 하나씩, 보낸 차례대로다 (앞 것의 답을 받은 뒤 다음 것) —
 * 쉬기와 다시 찾기, 못 만남 알림과 다음 찾기가 서버에 뒤바뀌어 닿지 않는다.
 *
 * 숫자를 node 의 검사 스크립트(pg-check)가 읽으므로 지워지는 TS 문법만 쓴다 (import type · .ts 확장자 · 브라우저 것은 함수 안에서만).
 */
import { quickOpen as openSeek, quickSeek, type SeekRow } from './quick.ts';
import { RATING_START } from './rating.ts';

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

// ---------- 서버 답 ----------

/** 빠른 대전에서 서버가 정해 준 짝 */
export interface QuickPair {
  /** 만날 방 */
  code: string;
  /** 상대 (사용자 id · 닉네임 · 실력 점수) */
  peer: string;
  name: string;
  rating: number;
  /** 내 자리 (대전: 0 청 · 1 홍, 탱크: 팀) */
  seat: 0 | 1;
  /** 판이 이미 열렸다 */
  opened: boolean;
}
/** 빠른 대전 찾기 한 걸음의 답 */
export interface QuickAnswer {
  /** none = 찾지 않는다 · wait = 찾는 중 · pair = 상대를 찾았다 */
  state: 'none' | 'wait' | 'pair';
  /** 'meet' = 여러 번 만나지 못해 서버가 찾기를 끝냈다 */
  why?: string;
  /** 서버가 센 기다린 시간 (ms) */
  waited: number;
  /** 내 실력 점수 */
  mine: number;
  pair?: QuickPair;
}

const num = (v: unknown, d = 0) => (typeof v === 'number' && Number.isFinite(v) ? v : typeof v === 'string' && v !== '' && Number.isFinite(Number(v)) ? Number(v) : d);

export function normalizeQuick(d: unknown): QuickAnswer | null {
  const o = (d ?? null) as Record<string, unknown> | null;
  if (!o || typeof o !== 'object' || (o.state !== 'none' && o.state !== 'wait' && o.state !== 'pair')) return null;
  const out: QuickAnswer = { state: o.state, waited: Math.max(0, num(o.waited)), mine: num(o.mine, RATING_START), ...(typeof o.why === 'string' ? { why: o.why } : {}) };
  if (o.state !== 'pair') return out;
  // 짝인데 방 · 상대 · 자리가 온전하지 않으면 답으로 치지 않는다 (통신 실패처럼 다음에 다시 묻는다)
  if (typeof o.code !== 'string' || !/^[a-z0-9]{4,24}$/.test(o.code) || typeof o.peer !== 'string' || !o.peer || (o.seat !== 0 && o.seat !== 1)) return null;
  out.pair = { code: o.code, peer: o.peer, name: String(o.name ?? '').slice(0, 12), rating: num(o.rating, RATING_START), seat: o.seat, opened: o.opened === true };
  return out;
}

// ---------- 찾기 제어기 ----------

/**
 * 찾기가 끝난 까닭: meet = 여러 번 만나지 못했다 (서버가 끝냈다) · giveup = 오래 찾아도 없다 ·
 * closed = 게임이 닫혔다 · old = 이 탭이 옛 판본이다 (새로고침해야 한다) · lost = 서버 답이 없다 ·
 * refused = 그 밖에 서버가 거절했다 (로그인이 풀렸다 등)
 */
export type QuickEnd = 'meet' | 'giveup' | 'closed' | 'old' | 'lost' | 'refused';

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
/** 찾기 한 걸음을 서버에 보낸다. 통신 실패는 null, 서버가 일부러 거절한 것은 던진다 (message 의 'game closed' = 닫힌 게임 · 'old rules' = 옛 판본) */
export type QuickAsk = (ver: number, o?: { how?: 'stop' | 'rest'; drop?: string | null }) => Promise<QuickAnswer | null>;

/**
 * 빠른 대전 결과 다시 묻기. 이긴 쪽 보고가 먼저 닿으면 서버는 '기다리는 중'(pending)이라고 답한다 —
 * 진 쪽 보고가 곧 닿으면 그때 판이 기록되고 점수가 정해지므로, 결과 창이 떠 있는 동안 같은 보고를 몇 번 더 보내 본다
 * (서버는 처음 보고만 남기고, 같은 보고를 다시 받으면 지금 상태를 답한다).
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

export function createQuickSearch(ask: QuickAsk, ver: number, hooks: QuickHooks, now: () => number = () => Date.now()): QuickSearch {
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
      // 서버가 일부러 거절했다
      const why = e instanceof Error ? e.message : '';
      if (g === gen) end(why.includes('game closed') ? 'closed' : why.includes('old rules') ? 'old' : 'refused');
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
      // 만나던 짝은 버린다 (상대는 그대로 찾는다). 서버가 쉬기에서 짝을 풀어 주지만 판이 막 열린 짝은 풀지 않는다 —
      // 돌아왔을 때 떠난 그 짝을 다시 말하지 않게, 들어가지 않을 방으로 적어 두고 첫 걸음에 알린다
      if (pair) {
        dropCode = pair.code;
        dropped.add(pair.code);
      }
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

// ---------- 테스트 모드 (?local=1): 서버 대신 이 브라우저의 줄 ----------

/**
 * 테스트 모드의 빠른 대전 줄 (서버 quick_seeks 대신) + 그 사람들의 이름.
 * x = 게임이 같은 잠금 아래에 같이 두는 것 (탱크: 자리 · 판 · 점수). 줄을 고치는 함수들은 x 를 건드리지 않는다
 */
export interface LocalQuick<X = unknown> {
  rows: SeekRow[];
  names: Record<string, string>;
  x?: X;
}
/** 줄을 읽어 fn 에 주고, fn 이 돌려준 줄을 적는다 — 그 사이에 다른 탭이 끼어들지 않아야 한다 */
export type QuickTx<X = unknown> = <T>(fn: (q: LocalQuick<X>) => { q: LocalQuick<X>; out: T }) => Promise<T>;
/** storeQuickTx 가 쓰는 저장소 (localStorage 모양) */
export interface QuickStore { getItem(k: string): string | null; setItem(k: string, v: string): void }

const cleanQuick = <X>(v: unknown): LocalQuick<X> => {
  const o = (v ?? {}) as Partial<LocalQuick<X>>;
  return { rows: Array.isArray(o.rows) ? o.rows : [], names: o.names && typeof o.names === 'object' ? o.names : {}, ...(o.x !== undefined ? { x: o.x } : {}) };
};
/**
 * 브라우저: IndexedDB 의 쓰기 트랜잭션 하나로 읽고 쓴다. 쓰기 트랜잭션은 탭이 달라도 차례로만 돌아,
 * 두 탭이 같은 때에 찾아도 한쪽의 짝짓기가 다른 쪽에 덮이지 않는다 (localStorage 는 탭 사이에 늦게 보여 덮어쓴다).
 * name = 게임마다 다른 DB 이름 (대전 'siawar-quick' · 탱크 'siatank-quick')
 */
export function idbQuickTx<X = unknown>(name: string): QuickTx<X> {
  return (fn) => new Promise((resolve, reject) => {
    const open = indexedDB.open(name, 1);
    open.onupgradeneeded = () => { open.result.createObjectStore('kv'); };
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const db = open.result;
      let out: unknown;
      try {
        const tx = db.transaction('kv', 'readwrite');
        const st = tx.objectStore('kv');
        const get = st.get('quick');
        get.onsuccess = () => {
          const r = fn(cleanQuick<X>(get.result));
          out = r.out;
          st.put(r.q, 'quick');
        };
        tx.oncomplete = () => { db.close(); resolve(out as never); };
        tx.onerror = tx.onabort = () => { db.close(); reject(tx.error); };
      } catch (e) {
        db.close();
        reject(e);
      }
    };
  });
}
/** 그 밖 (vitest 등 한 프로세스): store 의 한 칸에 적는다 */
export function storeQuickTx<X = unknown>(store: QuickStore, key: string): QuickTx<X> {
  return async (fn) => {
    let cur: unknown = null;
    try { cur = JSON.parse(store.getItem(key) ?? 'null'); } catch { cur = null; }
    const r = fn(cleanQuick<X>(cur));
    try { store.setItem(key, JSON.stringify(r.q)); } catch { /* 그대로 */ }
    return r.out;
  };
}

/**
 * 테스트 모드의 찾기 한 걸음 — 서버 <게임>_quick 과 같은 답 (규칙은 quick.ts 의 quickSeek). 트랜잭션(QuickTx) 안에서 부른다:
 *   tx((q) => quickStepOn(q, me, ver, o, ratingOf, now))
 * 차단 · 하루 판 수 한도는 테스트 모드에 없다. ratingOf = 그 사람의 실력 점수 (없으면 처음 점수를 돌려준다). q.x 는 그대로 둔다
 */
export function quickStepOn<X>(
  q: LocalQuick<X>, me: { id: string; name: string }, ver: number, o: { how?: 'stop' | 'rest'; drop?: string | null },
  ratingOf: (id: string) => number, now: number,
): { q: LocalQuick<X>; out: QuickAnswer } {
  const mine = ratingOf(me.id);
  const r = quickSeek(q.rows, me.id, { ver, rating: mine, how: o.how ?? null, drop: o.drop ?? null }, {
    now, code: () => `q${Array.from({ length: 20 }, () => Math.floor(Math.random() * 16).toString(16)).join('')}`, seat: () => (Math.random() < 0.5 ? 0 : 1),
  });
  const all = { ...q.names, [me.id]: me.name };
  // 이름은 줄이 있는 사람 것만 남긴다
  const next: LocalQuick<X> = { ...q, rows: r.rows, names: Object.fromEntries(r.rows.map((x) => [x.user, all[x.user] ?? ''])) };
  const a = r.reply;
  if (a.state !== 'pair') return { q: next, out: { state: a.state, waited: a.state === 'wait' ? a.waited : 0, mine, ...(a.state === 'none' && a.why ? { why: a.why } : {}) } };
  return {
    q: next,
    out: { state: 'pair', waited: a.waited, mine, pair: { code: a.code, peer: a.peer, name: (all[a.peer] ?? '').slice(0, 12), rating: ratingOf(a.peer), seat: a.seat, opened: a.opened } },
  };
}

/**
 * 테스트 모드: 짝이 된 두 사람의 판을 연 것으로 적는다 (서버 _quick_open — 한 번만). 트랜잭션 안에서 부른다.
 * 짝이 풀렸거나 이미 열렸으면 null (q 는 그대로 두면 된다)
 */
export function quickOpenOn<X>(q: LocalQuick<X>, me: string, code: string, now: number): { q: LocalQuick<X>; out: { peer: string; seat: 0 | 1; pairedAt: number } } | null {
  const r = openSeek(q.rows, me, code, now);
  return r ? { q: { ...q, rows: r.rows }, out: { peer: r.peer, seat: r.seat, pairedAt: r.pairedAt } } : null;
}
