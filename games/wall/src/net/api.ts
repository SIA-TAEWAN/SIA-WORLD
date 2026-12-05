/**
 * 서버 연결. 시아벽바둑은 서버가 심판이다: 모든 동작은 Edge Function wall-action 이 _shared/wall/server.ts 로 처리한다.
 * 테스트 모드(?local=1, 개발 서버 · localhost 전용)는 같은 server.ts 를 이 기기 메모리에서 돌린다 (AI 대전만 실제로 할 수 있다).
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import { act, memoryStore, ActError, type Reply, type Row, type Store } from '../../../../supabase/functions/_shared/wall/server.ts';
import { TURN_MS } from '../../../../supabase/functions/_shared/wall/rules.ts';
import { aiRng, decide } from '../../../../supabase/functions/_shared/wall/ai.ts';
import { worldSupabase } from './world';

const loc = typeof location === 'undefined' ? null : location;
const params = new URLSearchParams(loc?.search ?? '');
export const LOCAL_MODE =
  !!loc && params.get('local') === '1' && (import.meta.env.DEV || ['localhost', '127.0.0.1'].includes(loc.hostname));

/** 서버가 거절한 까닭 (영어 글자 — 화면은 reasonText 로 한국어로) */
export class ApiError extends Error {}

export interface Api {
  local: boolean;
  me: string;
  /** 서버 시각 (ms) */
  now(): number;
  act(action: string, args?: Record<string, unknown>): Promise<Reply>;
}

const FN_TIMEOUT_MS = 15_000;

export function createSupabaseApi(sb: SupabaseClient, me: string): Api {
  let offset = 0;
  return {
    local: false,
    me,
    now: () => Math.floor(Date.now() + offset),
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
 * 테스트 모드의 봇 상대 (?bot=1): 내가 만든 방에 1초 뒤 들어오고, 자기 차례면 0.7초 뒤 쉬움 AI 로 두고, 재대결을 받아 준다.
 * 1:1 화면(대기실 · 상대 차례 · 재대결)을 서버 없이 시험하는 용도. 내가 서버를 부를 때마다 한 걸음씩 움직인다.
 */
async function botStep(store: Store & { rows: Map<string, Row> }) {
  const t = Date.now();
  for (const r of [...store.rows.values()]) {
    try {
      if (r.kind !== 'pvp') continue;
      if (r.status === 'waiting' && r.host === 'local' && !r.guest && t - r.touched_at > 1000) await act(store, 'bot', 'join', { id: r.id });
      else if (r.status === 'playing' && r.guest === 'bot' && r.state && r.state.turn === 1 && r.deadline !== null && t > r.deadline - TURN_MS + 700) {
        const m = decide(r.state, 1, 'easy', aiRng(r.state));
        if (m) await act(store, 'bot', 'move', { id: r.id, ply: r.state.ply, move: m });
      } else if (r.status === 'done' && r.guest === 'bot' && r.rematch.includes('local') && !r.rematch.includes('bot') && !r.next_id) {
        await act(store, 'bot', 'rematch', { id: r.id });
      }
    } catch { /* 봇은 실패해도 다음에 */ }
  }
}

/** 테스트 모드: 같은 server.ts 를 메모리 저장소로 */
export function createLocalApi(name: string): Api {
  const store = memoryStore(() => Date.now(), { local: name, bot: '봇 친구' });
  const bot = params.get('bot') === '1';
  return {
    local: true,
    me: 'local',
    now: () => Date.now(),
    async act(action, args = {}) {
      await new Promise((r) => setTimeout(r, 60));
      try {
        if (bot) await botStep(store);
        return JSON.parse(JSON.stringify(await act(store, 'local', action, args))) as Reply;
      } catch (e) {
        if (e instanceof ActError) throw new ApiError(e.message);
        throw e;
      }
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
};
export function reasonText(e: unknown): string {
  if (e instanceof ApiError) return REASONS[e.message] ?? `할 수 없어요 (${e.message})`;
  return '인터넷 연결을 확인해 주세요';
}
