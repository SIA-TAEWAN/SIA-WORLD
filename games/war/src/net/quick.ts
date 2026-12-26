/**
 * 빠른 대전 — 대전 쪽 조각. 찾기 제어기 (createQuickSearch) · 결과 다시 묻기 (settledResult) 는 게임들이 같이 쓰는
 * supabase/functions/_shared/quick-search.ts 에 있다 (맨 위에 흐름 설명). 여기는 그것을 다시 내보내고,
 * 짝이 된 방에서 판을 여는 길(quickServer)만 더한다. 화면은 ui/pvp.ts.
 */
import type { PvpMatch } from './api.ts';
import type { PvpServer } from './rooms.ts';
import type { QuickPair } from '../../../../supabase/functions/_shared/quick-search.ts';

export {
  QUICK_GIVE_UP_MS, QUICK_LOST_MS, QUICK_MEET_MS, QUICK_POLL_MS, RATE_RECHECK_MS, createQuickSearch, settledResult,
  type QuickEnd, type QuickSearch,
} from '../../../../supabase/functions/_shared/quick-search.ts';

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
