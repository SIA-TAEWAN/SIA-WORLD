import type { SupabaseClient } from '@supabase/supabase-js';
import type { ZodiacId } from '../game/constants';
import { LocalChannel, SupaChannel, type Channel } from './channel';
import { worldSupabase } from './world';
import { parseCancel, parseFinish, parseStart, type AiRpc } from './aiRecord';
import { parseH2h, parseH2hParam, type H2h } from './h2h';
import { VOLLEY_RULES, type Part } from '../../../../supabase/functions/_shared/volleyball/verify.ts';

/** Edge Function 을 기다리는 한도 (ms) */
const FN_TIMEOUT_MS = 20000;
/** 짧은 RPC(시각 · 경기 열기 · 들어가기)를 기다리는 시간 (ms). 넘으면 통신 실패로 본다 (답이 없는 연결에 끝없이 매달리지 않게) */
const RPC_TIMEOUT_MS = 10000;
/** 서버 시각을 맞춘 지 이만큼 지나면 뒤에서 다시 맞춘다 (ms) */
const CLOCK_FRESH_MS = 5 * 60_000;
/** 시간 안에 답이 없으면 null */
const inTime = <T>(call: PromiseLike<T>, ms = RPC_TIMEOUT_MS): Promise<T | null> =>
  Promise.race([call, new Promise<null>((r) => setTimeout(() => r(null), ms))]);

/**
 * 서버 연결 (시아레이스 games/running/src/net/api.ts 와 같은 모양).
 * - 실시간 채널: 대기실(volley-lobby)과 방(volley:<코드>)
 * - 서버 시각: 두 기기가 같은 순간에 카운트다운을 끝내려고 기기 시계를 서버 시각에 맞춘다 (volleyball_now)
 * - 결과 저장 (supabase/migrations/186_volleyball_verify.sql): 방장이 open 으로 서버에 판을 열고(서버가 씨앗을 정한다),
 *   상대는 join 으로 들어간다. 끝나면 각자 자기 몫(part)을 volleyball-finish 에 올리고, 서버가 방장 계산을 다시 돌려 기록한다.
 */
export interface VolleyApi {
  kind: 'supabase' | 'local';
  channel<M>(name: string, key: string): Channel<M>;
  /** 기기 시계를 서버 시각에 맞춘다 (서버 함수가 없거나 실패하면 기기 시각 그대로) */
  syncClock(): Promise<void>;
  /**
   * 방장: 경기를 서버에 연다 (서버가 경기 번호 · 씨앗을 정한다). 실패하면 null, 서버가 거절했으면 { error: 까닭 }
   * ('opponent hosts': 상대가 먼저 이 방에서 나를 상대로 판을 열었다 → 그 사람이 방장이다)
   */
  open(room: string, opponent: string, character: ZodiacId): Promise<{ match: string; no: number; seed: number } | { error: string } | null>;
  /** 상대: 방장이 연 경기에 들어간다 (내가 그 경기의 상대일 때만). 실패하면 null */
  join(match: string, character: ZodiacId): Promise<{ seed: number; no: number } | { error: string } | null>;
  /** 내 몫을 올린다 (volleyball-finish): 두 몫이 모이면(또는 나간 사람이 알리면) 서버가 확인해 기록한다 */
  submit(match: string, part: Part): Promise<SaveResult>;
  /** 경기가 기록됐는지 물어본다 (기록 중이면 waiting) */
  settle(match: string): Promise<SaveResult>;
  /** 내 전적 (없으면 0승 0패, 못 읽으면 null) */
  myRecord(): Promise<{ wins: number; losses: number } | null>;
  /** 맞대결 전적: 나와 그 사람 사이의 확정 경기만 (090_volley_h2h.sql). 못 읽으면 null → 화면에서 그 줄을 숨긴다 */
  h2h(opponent: string): Promise<H2h | null>;
}

/** 결과 저장 답: error 는 통신·검증 실패 (code: 서버가 알려 준 까닭) */
export interface SaveResult {
  status: 'waiting' | 'done' | 'void' | 'error';
  wins?: number;
  losses?: number;
  code?: string;
}

let offset = 0;
/** 서버 시각 (ms). syncClock 전에는 기기 시각 */
export const serverNow = () => Date.now() + offset;

const params = new URLSearchParams(location.search);
/** 주소의 ?local=1 이면 탭끼리 통신하는 테스트 모드 (로그인 없이). 개발 서버나 내 컴퓨터(localhost)에서만 켜진다 */
export const LOCAL_MODE =
  params.get('local') === '1' && (import.meta.env.DEV || ['localhost', '127.0.0.1'].includes(location.hostname));
/** 테스트 모드에서 통신 지연 흉내 (?lag=150 → 받는 쪽에서 150ms 늦게) */
export const LAG_MS = LOCAL_MODE ? Math.max(0, Math.min(1000, Number(params.get('lag')) || 0)) : 0;

function createLocalApi(): VolleyApi {
  return {
    kind: 'local',
    channel: <M>(name: string, key: string) => new LocalChannel<M>(name, key, LAG_MS),
    async syncClock() {},
    // 테스트 모드는 DB를 부르지 않는다
    async open() {
      return null;
    },
    async join() {
      return null;
    },
    async submit() {
      return { status: 'error', code: 'local' };
    },
    async settle() {
      return { status: 'error', code: 'local' };
    },
    async myRecord() {
      return null;
    },
    // 화면 확인용: ?h2h=7,4,2 (승,패,이어진 판 수 — 음수면 연패). 없으면 숨김
    async h2h() {
      return parseH2hParam(params.get('h2h'));
    },
  };
}

function createSupabaseApi(sb: SupabaseClient, uid: string): VolleyApi {
  const save = (data: unknown, error: { message?: string; code?: string } | null): SaveResult => {
    const d = data as { status?: string; wins?: number; losses?: number } | null;
    if (error || !d || (d.status !== 'waiting' && d.status !== 'done' && d.status !== 'void')) {
      if (error) console.warn('[시아배구] 결과를 서버에 올리지 못했어요', error.message);
      // 서버(Postgres)가 거절한 오류만 code 가 있다. 통신 실패(TypeError: Failed to fetch 등)는 code 가 비어 있으니
      // code 를 비워 두어 확정 대기 목록에 남긴다 (다음에 다시 확정)
      return { status: 'error', code: error?.code ? error.message : undefined };
    }
    return { status: d.status, wins: d.wins, losses: d.losses };
  };
  /** 서버 시각 맞추기: 진행 중인 것 · 마지막으로 맞춘 때 (기기 시각 ms. 0 = 아직) */
  let syncing: Promise<void> | null = null;
  let syncedAt = 0;
  const sync = async () => {
    // 세 번 물어 가장 빨리 돌아온 답으로 맞춘다
    let best = Infinity;
    try {
      for (let i = 0; i < 3; i++) {
        const t0 = Date.now();
        const res = await inTime(sb.rpc('volleyball_now'));
        const t1 = Date.now();
        if (!res || res.error || typeof res.data !== 'number') return;
        if (t1 - t0 < best) {
          best = t1 - t0;
          offset = res.data - (t0 + t1) / 2;
        }
      }
    } finally {
      // 한 번이라도 답을 받았으면 맞춘 것으로 친다 (하나도 못 받았으면 다음에 부를 때 다시 묻는다)
      if (best < Infinity) syncedAt = Date.now();
    }
  };
  return {
    kind: 'supabase',
    channel: <M>(name: string, key: string) => new SupaChannel<M>(sb, name, key),
    syncClock() {
      // 맞추는 중이면 그것을 같이 기다린다 (시작할 때 · 대기실 · 방에 들어갈 때마다 세 번씩 다시 묻지 않는다)
      // 한 번 맞춘 뒤 오래돼서 뒤에서 다시 맞추는 중이면 기다리지 않는다
      if (syncing) return syncedAt > 0 ? Promise.resolve() : syncing;
      const fresh = syncedAt > 0 && Date.now() - syncedAt < CLOCK_FRESH_MS;
      if (fresh) return Promise.resolve();
      const job = sync().catch(() => undefined).finally(() => {
        if (syncing === job) syncing = null;
      });
      syncing = job;
      // 한 번 맞춘 뒤 오래됐을 뿐이면 기다리지 않는다: 지금 값으로 가고 뒤에서 다시 맞춘다
      return syncedAt > 0 ? Promise.resolve() : job;
    },
    async open(room, opponent, character) {
      const res = await inTime(sb.rpc('volleyball_open', { p_room_key: room, p_opponent: opponent, p_character: character }));
      if (!res) return null;
      const { data, error } = res;
      const d = data as { match?: string; no?: number; seed?: number } | null;
      if (error || !d?.match || !Number.isFinite(d.no) || !Number.isFinite(d.seed)) {
        if (error) console.warn('[시아배구] 경기를 서버에 열지 못했어요', error.message);
        return error?.code ? { error: error.message } : null;
      }
      return { match: d.match, no: Number(d.no), seed: Number(d.seed) };
    },
    async join(match, character) {
      const res = await inTime(sb.rpc('volleyball_join', { p_match: match, p_character: character }));
      if (!res) return null;
      const { data, error } = res;
      const d = data as { seed?: number; no?: number } | null;
      if (error || !d || !Number.isFinite(d.seed)) {
        if (error) console.warn('[시아배구] 경기에 들어가지 못했어요 (이 경기는 기록되지 않아요)', error.message);
        return error?.code ? { error: error.message } : null;
      }
      return { seed: Number(d.seed), no: Number(d.no) };
    },
    async submit(match, part) {
      try {
        const call = sb.functions.invoke('volleyball-finish', { body: { match, part } });
        const res = await Promise.race([call, new Promise<null>((r) => setTimeout(() => r(null), FN_TIMEOUT_MS))]);
        if (!res) return { status: 'error' };
        if (res.error) {
          const ctx = (res.error as { context?: { status?: number; json?: () => Promise<unknown> } }).context;
          const status = ctx?.status;
          let msg = res.error.message;
          try {
            const j = (await ctx?.json?.()) as { error?: string } | undefined;
            if (j?.error) msg = j.error;
          } catch {
            /* 그대로 */
          }
          console.warn('[시아배구] 기록을 올리지 못했어요', msg);
          // 우리 함수가 거절한 것(4xx, 로그인 만료 401 제외)만 code 를 단다: 다시 보내지 않는다. 나머지는 다시 보낸다
          return { status: 'error', code: status && status < 500 && status !== 401 ? msg : undefined };
        }
        return save(res.data, null);
      } catch {
        return { status: 'error' };
      }
    },
    async settle(match) {
      const { data, error } = await sb.rpc('volleyball_settle', { p_match: match });
      return save(data, error);
    },
    async myRecord() {
      const { data, error } = await sb.from('volleyball_rankings').select('wins,losses').eq('user_id', uid).maybeSingle();
      if (error) return null;
      const d = data as { wins: number; losses: number } | null;
      return { wins: Number(d?.wins ?? 0), losses: Number(d?.losses ?? 0) };
    },
    async h2h(opponent) {
      const { data, error } = await sb.rpc('volleyball_h2h', { p_opponent: opponent });
      return error ? null : parseH2h(data);
    },
  };
}

/**
 * AI 대전 전적 기록용 서버 함수 (056_ai_matches.sql 의 판 표, 188_volleyball_ai_verify.sql · volleyball-finish). 테스트 모드는 null (서버를 부르지 않는다).
 * 연결하지 못하면 예외 → 그 경기는 기록하지 못한 것으로 끝난다. character: 내 캐릭터 (랭킹에 보인다)
 */
export async function getAiRpc(character: ZodiacId): Promise<AiRpc | null> {
  if (LOCAL_MODE) return null;
  const sb = await worldSupabase();
  const rpc = async (fn: string, args: Record<string, unknown>) => {
    const { data, error } = await sb.rpc(fn, args);
    if (error) throw new Error(error.message);
    return data as unknown;
  };
  return {
    // 188: 서버가 씨앗을 정해 판을 연다 (ai_match_start + 씨앗)
    start: async () => {
      const data = await rpc('volleyball_ai_start', { p_character: character });
      const r = parseStart(data);
      // 배포 전부터 열려 있던 탭(옛 규칙 판본): 이대로 하면 끝난 뒤 'old rules' 로 거절되고, 열린 채 남은 판은
      // 다음 시작 때 서버가 패배로 마감한다 → 방금 연 판을 지우고 새 버전을 받는다.
      // 배포 도중(DB 는 새 판본, 사이트는 아직 옛 판)이면 새로 읽어도 그대로다: 되풀이하지 않게 1분에 한 번만 — 그사이 경기는 기록 없는 경기
      const rules = Number((data as { rules?: unknown } | null)?.rules);
      if (Number.isFinite(rules) && rules !== VOLLEY_RULES) {
        await rpc('ai_match_cancel', { p_id: r.id }).catch(() => undefined);
        const key = 'siavolley:reload-rules';
        let again = false;
        try {
          again = Date.now() - Number(sessionStorage.getItem(key) || 0) < 60_000;
          if (!again) sessionStorage.setItem(key, String(Date.now()));
        } catch {
          again = true; // 저장을 못 쓰면 되풀이될 수 있으니 새로 읽지 않는다
        }
        if (!again) location.reload();
        throw new Error('old rules');
      }
      return r;
    },
    // 승패는 보내지 않는다: 서버(volleyball-finish)가 내 조작 기록을 다시 돌려 정한다. 거절이면 그 까닭을 message 로 (aiRecord.ts rejected · too early)
    finish: async (id, _won, part) => {
      // 기록 없는 결과(188 전에 맡겨 둔 것)는 서버가 받지 않는다: 거절로 보고 버린다
      if (!part) throw new Error('bad result');
      const call = sb.functions.invoke('volleyball-finish', { body: { ai: id, part } });
      const res = await Promise.race([call, new Promise<null>((r) => setTimeout(() => r(null), FN_TIMEOUT_MS))]);
      if (!res) throw new Error('timeout');
      if (res.error) {
        const ctx = (res.error as { context?: { json?: () => Promise<unknown> } }).context;
        let msg = res.error.message;
        try {
          const j = (await ctx?.json?.()) as { error?: string } | undefined;
          if (j?.error) msg = j.error;
        } catch {
          /* 그대로 */
        }
        throw new Error(msg);
      }
      return parseFinish(res.data);
    },
    cancel: async (id) => parseCancel(await rpc('ai_match_cancel', { p_id: id })),
  };
}

let api: VolleyApi | null = null;
export async function getApi(uid: string): Promise<VolleyApi> {
  if (api) return api;
  if (LOCAL_MODE) return (api = createLocalApi());
  try {
    api = createSupabaseApi(await worldSupabase(), uid);
    void api.syncClock();
  } catch {
    return createLocalApi(); // 다음에 다시 시도
  }
  return api;
}
