import type { Backend } from './backend';
import { createLocalBackend } from './local';
import { worldSupabase } from './world';
import { parseCancel, parseDraw, parseFinish, parseForfeit, parseStart, type AiRpc } from './aiRecord';
import type { TurnLog } from '../game/replay';

let backend: Backend | null | undefined;

const params = new URLSearchParams(location.search);

/** 주소의 ?local=1 이면 탭끼리 통신하는 테스트 모드 (로그인 없이). 개발 서버나 내 컴퓨터(localhost)에서만 켜진다 */
export const LOCAL_MODE =
  params.get('local') === '1' && (import.meta.env.DEV || ['localhost', '127.0.0.1'].includes(location.hostname));

export async function getBackend(): Promise<Backend | null> {
  if (backend !== undefined) return backend;
  if (LOCAL_MODE) backend = createLocalBackend(() => ({ id: clientId(), name: playerName }));
  else {
    try {
      // HAPPY WORLD 공통 클라이언트(로그인 세션 포함)를 쓴다
      const { createSupabaseBackend } = await import('./supabase');
      backend = createSupabaseBackend(await worldSupabase());
    } catch {
      return null; // 다음에 다시 시도
    }
  }
  return backend;
}

/**
 * AI 1:1 판의 전적 기록용 서버 함수 (056_ai_matches.sql · 187_tank_ai_verify.sql). 테스트 모드는 null (서버를 부르지 않는다).
 * 시작은 tank_ai_start (서버가 씨앗을 정하고 판 설정을 남긴다), 결과는 턴 기록을 tank-finish 로 (서버가 다시 돌려 정한다),
 * 기록 없는 패배(나가기)는 tank_ai_forfeit. 연결하지 못하면 예외 → 그 판은 기록하지 못한 것으로 끝난다.
 */
export async function getAiRpc(difficulty: 'normal' | 'hard', setup: AiSetup): Promise<AiRpc | null> {
  if (LOCAL_MODE) return null;
  const sb = await worldSupabase();
  const rpc = async (fn: string, args: Record<string, unknown>) => {
    const { data, error } = await sb.rpc(fn, args);
    if (error) throw new Error(error.message);
    return data as unknown;
  };
  const verified = async (id: string, log: unknown) => {
    const b = await getBackend();
    if (!b) throw new Error('no backend');
    return b.finishAi(id, log as TurnLog[]);
  };
  return {
    start: async () =>
      parseStart(
        await rpc('tank_ai_start', {
          p_difficulty: difficulty,
          p_tank: setup.tank,
          p_items: setup.items,
          p_opp_tank: setup.oppTank,
          p_map: setup.map,
          p_wind: setup.wind,
          p_sudden: setup.sudden,
        }),
      ),
    finish: async (id, won, log) => {
      // 기록 없이는 패배(나가기)만: 서버가 최소 시간을 보고 패배로 마감하거나 지운다
      if (log === undefined) {
        if (won) throw new Error('bad result');
        return parseForfeit(await rpc('tank_ai_forfeit', { p_id: id }));
      }
      return parseFinish(await verified(id, log));
    },
    cancel: async (id) => parseCancel(await rpc('ai_match_cancel', { p_id: id })),
    // 무승부도 턴 기록으로 (서버가 다시 돌려 무승부인지 본다)
    draw: async (id, log) => {
      if (log === undefined) throw new Error('no draw');
      parseDraw(await verified(id, log));
    },
  };
}

/** AI 판 설정 (tank_ai_start 에 그대로 보내고, 서버가 다시 돌릴 때 쓴다 — replay.ts AiGame) */
export interface AiSetup {
  tank: string;
  items: string[];
  oppTank: string;
  map: string;
  wind: string;
  sudden: boolean;
}

/** 대기실 코드: ?l=코드, 없으면 기본 대기실 */
export function lobbyCode(): string {
  const raw = params.get('l') ?? 'main';
  return raw.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 32) || 'main';
}

export function lobbyLink(code: string): string {
  const u = new URL(location.href);
  u.search = '';
  if (code !== 'main') u.searchParams.set('l', code);
  if (LOCAL_MODE) u.searchParams.set('local', '1');
  u.hash = '';
  return u.toString();
}

let playerId = '';
let playerName = '';

/** 로그인한 사용자 ID로 플레이어를 식별한다 (main에서 정한다) */
export function setPlayer(id: string, name: string) {
  playerId = id;
  playerName = name;
}

/** 플레이어 고유 ID = HAPPY WORLD 사용자 ID. 테스트 모드에서는 탭마다 다르게 */
export function clientId(): string {
  if (playerId) return playerId;
  try {
    let id = sessionStorage.getItem('siatank:cid');
    if (!id) {
      id = crypto.randomUUID();
      sessionStorage.setItem('siatank:cid', id);
    }
    return (playerId = id);
  } catch {
    return (playerId = crypto.randomUUID());
  }
}
