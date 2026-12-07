import type { RealtimeChannel, SupabaseClient } from '@supabase/supabase-js';

/**
 * 시아마을 접속 인원과 정원 (시아서바이벌 net/capacity.ts · lobby.ts 와 같은 방식).
 * 실시간 채널 하나(village-lobby, Presence key = 사용자 ID)에 들어와 있는 사람이 접속 인원이고, 같은 계정은 한 번만 센다.
 * HAPPY WORLD 로비도 이 채널을 구독해 게임 카드에 접속 인원을 보여 주므로(shared/presence.js 의 GAME_CHANNELS) 이름을 바꾸지 않는다.
 * 마을에 있는 동안 채널에 남아 있는다. 채널에 연결하지 못하면 인원 확인 없이 들어간다 (마을은 서버 RPC 로 돌아간다).
 */

/** 한 번에 들어와 있을 수 있는 사람 수 */
export const LOBBY_MAX = 30;
export const LOBBY_CHANNEL = 'village-lobby';

export interface Member {
  key: string;
  meta?: { seen?: unknown };
}

/** 먼저 온 순서: 들어온 시각(seen) 순, 같으면 사용자 ID 순. 같은 계정(여러 탭)은 가장 이른 것 하나만 */
export function lobbyOrder(members: readonly Member[]): string[] {
  const first = new Map<string, number>();
  for (const m of members) {
    if (!m || typeof m.key !== 'string' || !m.key) continue;
    const raw = Number(m.meta?.seen);
    const seen = Number.isFinite(raw) && raw > 0 ? raw : Number.MAX_SAFE_INTEGER;
    const old = first.get(m.key);
    if (old === undefined || seen < old) first.set(m.key, seen);
  }
  return [...first].sort((a, b) => a[1] - b[1] || (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0)).map(([k]) => k);
}

/** 내 순번 (0부터). 정원 이상이면 들어갈 수 없다. 목록에 없으면 맨 뒤 */
export function lobbyPlace(members: readonly Member[], myKey: string): number {
  const order = lobbyOrder(members);
  const i = order.indexOf(myKey);
  return i < 0 ? order.length : i;
}

export class LobbyFullError extends Error {
  constructor(readonly max: number) {
    super('lobby full');
  }
}

/** 다른 사람 정보가 도착하기를 기다리는 가장 긴 시간 (ms). 내 자리가 든 인원 목록이 오면 그때 바로 센다 */
export const SETTLE_MS = 900;
/** 내 자리가 든 인원 목록을 받은 뒤 더 기다리는 시간 (ms): 거의 같은 때 들어온 사람의 소식 */
export const GRACE_MS = 300;
/** 채널 연결을 기다리는 최대 시간 (ms): 넘으면 인원 확인 없이 들어간다 */
const JOIN_MS = 6000;

/**
 * 채널에 들어가 정원을 확인한다. 정원 밖이면 채널에서 나오고 LobbyFullError.
 * seen: 들어온 시각 (서버 시각 ms)
 */
export async function enterLobby(sb: SupabaseClient, me: { id: string; name: string }, seen: number, max = LOBBY_MAX): Promise<RealtimeChannel | null> {
  const ch = sb.channel(LOBBY_CHANNEL, { config: { presence: { key: me.id } } });
  let members: Member[] = [];
  /** 내 자리가 들어간 인원 목록을 받으면 부른다 (그 전에 들어와 있던 사람은 채널에 들어갈 때 함께 온다) */
  let seenMe: (() => void) | null = null;
  ch.on('presence', { event: 'sync' }, () => {
    // 같은 계정의 탭마다 하나씩 넘긴다: lobbyOrder 가 그중 가장 이른 것을 고른다
    members = Object.entries(ch.presenceState<{ meta: { seen: number } }>()).flatMap(([key, metas]) => metas.map((m) => ({ key, meta: m?.meta })));
    if (members.some((m) => m.key === me.id)) seenMe?.();
  });
  const ok = await new Promise<boolean>((resolve) => {
    const timer = setTimeout(() => resolve(false), JOIN_MS);
    ch.subscribe((status) => {
      if (status === 'SUBSCRIBED') {
        clearTimeout(timer);
        void ch.track({ meta: { name: me.name, seen } }).then(() => resolve(true), () => resolve(false));
      } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
        clearTimeout(timer);
        resolve(false);
      }
    });
  });
  if (!ok) {
    void sb.removeChannel(ch).catch(() => undefined);
    return null;
  }
  // 인원 목록에 내가 보이면 GRACE_MS 만 더 기다렸다 센다 (먼저 있던 사람들은 들어갈 때 이미 받았다. 조금 더 기다리는 것은
  // 거의 같은 때 들어온 사람의 소식을 받으려고). 목록이 늦어도 SETTLE_MS 뒤에는 센다
  await new Promise<void>((r) => {
    const timer = setTimeout(r, SETTLE_MS);
    seenMe = () => {
      seenMe = null;
      clearTimeout(timer);
      setTimeout(r, GRACE_MS);
    };
    if (members.some((m) => m.key === me.id)) seenMe();
  });
  seenMe = null;
  if (lobbyPlace(members, me.id) >= max) {
    await sb.removeChannel(ch).catch(() => undefined);
    throw new LobbyFullError(max);
  }
  return ch;
}
