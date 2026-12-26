/**
 * 서버 연결. 시아벽바둑은 서버가 심판이다: 모든 동작은 Edge Function wall-action 이 _shared/wall/server.ts 로 처리한다.
 * 테스트 모드(?local=1, 개발 서버 · localhost 전용)는 같은 server.ts 를 이 기기 메모리에서 돌린다 (AI 대전만 실제로 할 수 있다).
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import { act, memoryStore, ActError, type Reply, type Row, type Store } from '../../../../supabase/functions/_shared/wall/server.ts';
import { TURN_MS } from '../../../../supabase/functions/_shared/wall/rules.ts';
import { aiRng, decide } from '../../../../supabase/functions/_shared/wall/ai.ts';
import { addRun, kstDay, localDay, missionView, normalizeMissions, type LocalMissions, type MissionView } from '../../../../supabase/functions/_shared/missions.ts';
import { MISSIONS, type MissionStats } from '../../../../supabase/functions/_shared/wall/missions.ts';
import { REPLAY_LIST_MAX, REPLAY_TOP_MIN_PLIES, cleanGame, cleanLists, type ReplayGame, type ReplayLists } from '../replay';
import { worldSupabase } from './world';

const loc = typeof location === 'undefined' ? null : location;
const params = new URLSearchParams(loc?.search ?? '');
export const LOCAL_MODE =
  !!loc && params.get('local') === '1' && (import.meta.env.DEV || ['localhost', '127.0.0.1'].includes(loc.hostname));
/** 테스트 모드의 ?short=1: 메모리 저장소도 서버처럼 시작 20초(SHORT_MS) 안에 끝난 판을 기록하지 않는다 */
const LOCAL_SHORT = params.get('short') === '1';
/**
 * 시작하고 20초가 안 돼 끝난 판을 기록하지 않는가 (화면의 나가기 안내가 쓴다). 서버는 늘 그렇다 (wall_record).
 * 테스트 모드는 ?short=1 을 붙였을 때만 — 기본은 바로 끝난 판도 기록한다 (판마다 20초를 기다리지 않고 결과 화면을 시험하게)
 */
export const SHORT_RULE = !LOCAL_MODE || LOCAL_SHORT;

/** 서버가 거절한 까닭 (영어 글자 — 화면은 reasonText 로 한국어로) */
export class ApiError extends Error {}

export interface Api {
  local: boolean;
  me: string;
  /** 서버 시각 (ms) */
  now(): number;
  act(action: string, args?: Record<string, unknown>): Promise<Reply>;
  /**
   * 판 · 방 알림 듣기 (Realtime broadcast `wall-game:<id>`): 상대가 수를 두거나 방에 들어오면 ping 이 와서 바로 다시 읽는다.
   * 폴링은 그대로 두고 (놓친 알림 대비) 이것은 빠르게 하는 용도만. 돌려준 함수로 끊는다. 테스트 모드는 아무 일도 안 한다.
   */
  /** onReady = 채널이 이어졌다 (다시 이어질 때마다) · onDown = 끊겼다 (그동안은 폴링을 예전 간격으로 돌린다) */
  listen(id: string, onPing: () => void, onReady?: () => void, onDown?: () => void): () => void;
  /** 듣고 있는 판에 '바뀌었어요' 알리기 (보내기가 끝나면 풀린다 — 채널을 끊기 전에 기다릴 때) */
  ping(id: string): Promise<void>;
  /** 오늘의 미션 + 내 진행 (mission_today('wall'), 20261207085547_puzzle_missions_cleanup.sql) */
  missions(): Promise<MissionView>;
  /**
   * 다시 볼 판 목록 — 요약만: 내 끝난 판 최근 10개 + 고수 대국 최근 10개 (wall_replay_list, 20261225053102_wall_replay.sql).
   * 읽기만 한다 (판 · 전적 · 해피코인 · 미션을 건드리지 않는다). 테스트 모드는 이 기기 메모리에 남은 내 끝난 판 (고수 대국 = 그 가운데 1:1 판)
   */
  replays(): Promise<ReplayLists>;
  /** 다시 볼 판 하나 (wall_replay_get): 내 끝난 판이거나 지금 고수 대국 목록에 있는 판만. 아니면 ApiError('no game'). 읽기만 한다 */
  replay(id: string): Promise<ReplayGame>;
}

/** 기록 결과(record.missions[나])의 오늘 미션 — 이 판이 미션에 들어가지 않았으면 null */
export function recordMissions(record: Record<string, unknown> | null | undefined, me: string): MissionView | null {
  const m = record?.missions;
  return m && typeof m === 'object' ? normalizeMissions(MISSIONS, (m as Record<string, unknown>)[me]) : null;
}

/** 서버 부름 하나를 이만큼까지 기다린다 */
export const FN_TIMEOUT_MS = 15_000;

/** 이름별로 아직 끝나지 않은 채널 나가기 */
const leaving = new Map<string, Promise<void>>();

export function createSupabaseApi(sb: SupabaseClient, me: string): Api {
  let offset = 0;
  const channels = new Map<string, ReturnType<SupabaseClient['channel']>>();
  /** 읽기 전용 SQL 함수 하나 (다시 보기). 함수가 거절한 까닭('no game' · 'need login')은 ApiError, 그 밖은 연결 문제 */
  const read = async (fn: string, args?: Record<string, unknown>): Promise<unknown> => {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), FN_TIMEOUT_MS);
    let res: { data: unknown; error: { code?: string; message?: string } | null };
    try {
      res = await sb.rpc(fn, args).abortSignal(ctrl.signal);
    } catch {
      throw new Error('network');
    } finally {
      clearTimeout(timer);
    }
    if (!res.error) return res.data;
    // P0001 = 함수가 raise 한 것
    const m = res.error.code === 'P0001' ? /^[a-z][a-z ]+$/.exec(res.error.message ?? '') : null;
    throw m ? new ApiError(m[0]) : new Error('network');
  };
  return {
    local: false,
    me,
    listen(id, onPing, onReady, onDown) {
      // supabase-js 는 같은 이름의 채널이 남아 있으면 그것을 돌려준다. 대기실 → 판처럼 같은 id 로 바로 다시 들으면
      // 나가는 중인 채널에 subscribe 해서 아무것도 안 온다 (시아대전 channel.ts 와 같은 문제) — 앞의 나가기를 기다리고 남은 것을 치운 뒤 만든다
      const name = `wall-game:${id}`;
      let ch: ReturnType<SupabaseClient['channel']> | null = null;
      let closed = false;
      void (async () => {
        await leaving.get(name)?.catch(() => undefined);
        for (const old of sb.getChannels().filter((c) => c.topic === `realtime:${name}`)) await sb.removeChannel(old).catch(() => undefined);
        if (closed) return;
        ch = sb.channel(name, { config: { broadcast: { self: false, ack: false } } });
        ch.on('broadcast', { event: 'ping' }, () => onPing()).subscribe((status) => {
          if (status === 'SUBSCRIBED') onReady?.();
          else onDown?.();
        });
        channels.set(id, ch);
      })();
      return () => {
        closed = true;
        if (!ch) return;
        if (channels.get(id) === ch) channels.delete(id);
        const done = sb.removeChannel(ch).then(() => undefined, () => undefined);
        leaving.set(name, done);
        void done.then(() => leaving.get(name) === done && leaving.delete(name));
      };
    },
    async ping(id) {
      await channels.get(id)?.send({ type: 'broadcast', event: 'ping', payload: {} }).catch(() => undefined);
    },
    now: () => Math.floor(Date.now() + offset),
    async missions() {
      const { data, error } = await sb.rpc('mission_today', { p_game: 'wall' });
      const m = error ? null : normalizeMissions(MISSIONS, data);
      if (!m) throw new Error('bad missions');
      return m;
    },
    async replays() {
      const lists = cleanLists(await read('wall_replay_list'));
      if (!lists) throw new Error('network');
      return lists;
    },
    async replay(id) {
      const g = cleanGame(await read('wall_replay_get', { p_id: id }));
      if (!g) throw new Error('network');
      return g;
    },
    async act(action, args = {}) {
      const ctrl = new AbortController();
      let timer: ReturnType<typeof setTimeout> | undefined;
      const late = new Promise<'late'>((resolve) => {
        timer = setTimeout(() => {
          ctrl.abort();
          resolve('late');
        }, FN_TIMEOUT_MS);
      });
      const sent = Date.now();
      let res: { data: unknown; error: unknown } | 'late';
      try {
        res = await Promise.race([sb.functions.invoke('wall-action', { body: { action, args }, signal: ctrl.signal }), late]);
      } catch {
        res = { data: null, error: new Error('network') };
      } finally {
        clearTimeout(timer);
      }
      if (res === 'late') throw new Error('network');
      if (res.error) {
        const ctx = (res.error as { context?: { status?: number; json?: () => Promise<unknown> } }).context;
        const status = ctx?.status ?? 0;
        if (status === 400 || status === 401 || status === 503) {
          const j = (await Promise.resolve(ctx?.json?.()).catch(() => null)) as { error?: unknown } | null;
          const m = /^[a-z][a-z ]+$/.exec(typeof j?.error === 'string' ? j.error : '');
          if (m) throw new ApiError(m[0]);
          if (status === 401) throw new ApiError('need login');
        }
        throw new Error('network');
      }
      const d = res.data as Reply | null;
      if (!d || typeof d !== 'object') throw new Error('network');
      const got = Date.now();
      if (typeof d.now === 'number') offset = d.now - (sent + got) / 2;
      return d;
    },
  };
}

/**
 * 테스트 모드의 봇 상대 (?bot=1): 내가 만든 방에 1초 뒤 들어오고 (빠른 대전을 찾으면 1초 뒤 짝이 되고),
 * 자기 차례면 0.7초 뒤 쉬움 AI 로 두고, 재대결을 받아 준다. ?botquit=<ms> 를 붙이면 판이 시작되고 그만큼 뒤에 나간다.
 * 빠른 대전에서는 봇이 방장 자리일 수도 있다 (내가 오래 쉬다 돌아와 봇보다 늦게 찾기 시작한 셈이 되면 내가 봇의 줄에 들어간다) — 어느 자리든 둔다.
 * 1:1 화면(대기실 · 빠른 대전 · 상대 차례 · 결과 · 재대결)을 서버 없이 시험하는 용도. 내가 서버를 부를 때마다 한 걸음씩 움직인다.
 */
async function botStep(store: Store & { rows: Map<string, Row> }, quitMs = 0) {
  const t = Date.now();
  for (const r of [...store.rows.values()]) {
    try {
      if (r.kind !== 'pvp') continue;
      /** 이 판에서 봇의 자리 (방장 0 · 손님 1 · 없으면 -1) */
      const seat = r.host === 'bot' ? 0 : r.guest === 'bot' ? 1 : -1;
      // ?botquit=<ms>: 판이 시작되고 이만큼 지나면 봇이 나간다 ('상대가 나갔어요' 결과 화면을 시험)
      if (quitMs > 0 && r.status === 'playing' && seat >= 0 && r.started_at !== null && t - r.started_at > quitMs) {
        await act(store, 'bot', 'leave', { id: r.id });
        continue;
      }
      // 빠른 대전을 찾는 줄에는 봇도 quick 으로 들어온다 (서버가 짝을 고른다 → 내가 다음에 부를 때 확인되어 판이 시작된다)
      if (r.status === 'waiting' && r.host === 'local' && !r.guest && r.quick_at !== null) {
        if (t - r.quick_at > 1000) await act(store, 'bot', 'quick');
      // 내가 봇의 찾는 줄에 들어갔다: 봇(방장)이 확인해야 판이 시작된다
      } else if (r.status === 'waiting' && r.host === 'bot' && r.guest === 'local' && r.quick_at !== null) await act(store, 'bot', 'quick');
      else if (r.status === 'waiting' && r.host === 'local' && !r.guest && t - r.touched_at > 1000) await act(store, 'bot', 'join', { id: r.id });
      else if (r.status === 'playing' && seat >= 0 && r.state && r.state.turn === seat && r.deadline !== null && t > r.deadline - TURN_MS + 700) {
        const m = decide(r.state, seat as 0 | 1, 'easy', aiRng(r.state));
        if (m) await act(store, 'bot', 'move', { id: r.id, ply: r.state.ply, move: m });
      } else if (r.status === 'done' && seat >= 0 && r.rematch.includes('local') && !r.rematch.includes('bot') && !r.next_id) {
        await act(store, 'bot', 'rematch', { id: r.id });
      }
    } catch { /* 봇은 실패해도 다음에 */ }
  }
}

/** 테스트 모드: 같은 server.ts 를 메모리 저장소로 */
export function createLocalApi(name: string, keep: MissionKeep = browserKeep()): Api {
  // 하루 미션: 이 기기에 저장 (서버 _mission_add 와 같은 셈 — addRun). 봇 자리는 세지 않는다
  const loadMis = () => localDay(keep.load(), kstDay(Date.now()));
  const store = memoryStore(() => Date.now(), { local: name, bot: '봇 친구' }, (u: string, st: MissionStats) => {
    if (u !== 'local') return null;
    const m = loadMis();
    const { view } = addRun(MISSIONS, m, st);
    keep.save(m);
    return view;
  }, LOCAL_SHORT);
  // 개발 스크립트 · E2E 용: 메모리 저장소의 줄을 들여다본다 (화면에서 한 일이 '서버'에 어떻게 남았는지 — 찾는 줄이 닫혔는지 같은 것)
  // __wallAct = 다른 창 · 다른 기기에서 내가 한 일 (화면을 거치지 않고 같은 '서버'에)
  // __wallLose = 끊긴 연결 흉내: 'request' 요청이 서버에 닿지 않는다 · 'answer' 서버는 했는데 답이 오지 않는다
  if (LOCAL_MODE) {
    const w = window as unknown as { __wallRows?: unknown; __wallAct?: unknown };
    w.__wallRows = () =>
      [...store.rows.values()].map((r) => ({ id: r.id, host: r.host, guest: r.guest, status: r.status, quick: r.quick_at !== null, touched: r.touched_at, started: r.started_at }));
    w.__wallAct = (action: string, args: Record<string, unknown> = {}) => act(store, 'local', action, args);
  }
  const bot = params.get('bot') === '1';
  const botQuit = Math.max(0, Number(params.get('botquit') ?? 0) || 0);
  /** 내가 둔 끝난 판 (다시 보기 목록 · 판 하나 읽기) */
  const doneMine = (r: Row) => r.status === 'done' && !!r.state && (r.host === 'local' || r.guest === 'local');
  const nick = (u: string | null) => (u === 'local' ? name : u === 'bot' ? '봇 친구' : null);
  /** ?lag=<ms>: 서버 왕복 시간 흉내 (기본 60ms) — 느린 연결에서 화면 반응을 시험 */
  const lag = Math.min(5000, Math.max(0, Number(params.get('lag') ?? 60) || 0));
  return {
    local: true,
    me: 'local',
    listen: () => () => undefined,
    ping: async () => undefined,
    now: () => Date.now(),
    async missions() {
      const m = loadMis();
      return missionView(MISSIONS, m.day, m.stats, m.done, m.bonus, m.coins, 0, []);
    },
    // 다시 보기: 이 기기 메모리에 남아 있는 내 끝난 판 (새로 고치면 사라진다). 서버의 wall_replay_list · wall_replay_get 과 같은 모양이고 읽기만 한다.
    // 고수 대국: 여기서는 랭킹에 나 혼자뿐이라 내 1:1 판(?bot=1 의 봇 상대)이 그대로 고수 대국이다 (서버와 같이 6수 미만은 뺀다)
    async replays() {
      await new Promise((r) => setTimeout(r, lag));
      const done = [...store.rows.values()].filter(doneMine).sort((a, b) => (b.done_at ?? 0) - (a.done_at ?? 0));
      const base = (r: Row) => ({ id: r.id, at: r.done_at, winner: r.state?.result?.winner ?? null, plies: r.state?.log.length ?? 0, rules: r.state?.rules ?? 0 });
      const mine = done.slice(0, REPLAY_LIST_MAX).map((r) => ({
        ...base(r), kind: r.kind, level: r.level, opp: nick(r.host === 'local' ? r.guest : r.host), seat: r.host === 'local' ? 0 : 1,
      }));
      const top = done.filter((r) => r.kind === 'pvp' && !!r.guest && (r.state?.log.length ?? 0) >= REPLAY_TOP_MIN_PLIES).slice(0, REPLAY_LIST_MAX)
        .map((r) => ({ ...base(r), names: [nick(r.host), nick(r.guest)] }));
      const lists = cleanLists(JSON.parse(JSON.stringify({ mine, top })));
      if (!lists) throw new Error('network');
      return lists;
    },
    async replay(id) {
      await new Promise((r) => setTimeout(r, lag));
      const r = store.rows.get(id);
      const g = r && doneMine(r) ? cleanGame(JSON.parse(JSON.stringify({
        id: r.id, kind: r.kind, level: r.level, me: r.host === 'local' ? 0 : 1, names: [nick(r.host), nick(r.guest)], state: r.state,
      }))) : null;
      if (!g) throw new ApiError('no game');
      return g;
    },
    async act(action, args = {}) {
      await new Promise((r) => setTimeout(r, lag));
      const lose = LOCAL_MODE ? (window as unknown as { __wallLose?: 'request' | 'answer' }).__wallLose : undefined;
      if (lose === 'request') throw new Error('network');
      try {
        if (bot) await botStep(store, botQuit);
        const out = JSON.parse(JSON.stringify(await act(store, 'local', action, args))) as Reply;
        if (lose === 'answer') throw new Error('network');
        return out;
      } catch (e) {
        if (e instanceof ActError) throw new ApiError(e.message);
        throw e;
      }
    },
  };
}

/** 테스트 모드 미션 저장 */
export interface MissionKeep {
  load(): LocalMissions | null;
  save(m: LocalMissions): void;
}
const MIS_KEY = 'siawall:local-missions';
function browserKeep(): MissionKeep {
  return {
    load() {
      try {
        return JSON.parse(localStorage.getItem(MIS_KEY) ?? 'null') as LocalMissions | null;
      } catch {
        return null;
      }
    },
    save(m) {
      try {
        localStorage.setItem(MIS_KEY, JSON.stringify(m));
      } catch { /* 저장 못 해도 판은 그대로 */ }
    },
  };
}

export async function getApi(me: string, name: string): Promise<Api> {
  return LOCAL_MODE ? createLocalApi(name) : createSupabaseApi(await worldSupabase(), me);
}

const REASONS: Record<string, string> = {
  'need login': '로그인이 필요해요',
  'game closed': '지금은 닫혀 있는 게임이에요',
  'room full': '이미 다른 사람이 들어간 방이에요',
  'room closed': '없어진 방이에요',
  'no game': '판을 찾지 못했어요',
  'opponent left': '상대가 나갔어요',
  'no guest': '상대가 아직 들어오지 않았어요',
  'not host': '방장만 할 수 있어요',
  busy: '사람이 많아요. 잠시 후 다시 해 주세요',
  stale: '판이 바뀌었어요. 다시 해 주세요',
  'not your turn': '내 차례가 아니에요',
  'not playing': '이미 끝난 판이에요',
  'not done': '아직 끝나지 않은 판이에요',
  'rematch expired': '시간이 지나 재대결할 수 없어요. 새 방을 만들어 주세요',
};
export function reasonText(e: unknown): string {
  if (e instanceof ApiError) return REASONS[e.message] ?? `할 수 없어요 (${e.message})`;
  return '인터넷 연결을 확인해 주세요';
}
