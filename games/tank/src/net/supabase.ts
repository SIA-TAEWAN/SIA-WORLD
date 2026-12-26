import type { RealtimeChannel, SupabaseClient } from '@supabase/supabase-js';
import { MATCH_STATUS, RejectError, quickStepOf, ratedOf, roomOf, type Backend, type Channel, type Member, type NetMsg, type RankEntry, type Room, type RoomPlayer, type TargetEntry } from './backend';
import { TANK_RULES } from '../game/replay';
import { LOBBY_MAX } from './lobby';

/** tank-finish 한 번 기다리는 시간 */
const FN_TIMEOUT_MS = 20_000;
/** RPC · 표 읽기를 기다리는 최대 시간 */
const RPC_TIMEOUT_MS = 10_000;
/**
 * 빠른 대전 찾기 한 걸음(tank_quick)을 기다리는 최대 시간. 걸음은 한 번에 하나씩 보내므로, 답이 멈춘 한 번이
 * 서버가 내 줄을 살아 있다고 보는 8초(QUICK_STALE_MS)를 넘기지 않게 짧게 둔다.
 * 하던 판이 있는지(tank_quick_room)도 같다: 답이 멈추면 곧 다시 묻는다 (net/comeback.ts)
 */
const QUICK_TIMEOUT_MS = 6_000;
/** 판이 어떻게 됐는지(tank_match_status) 기다리는 최대 시간: 돌아온 기기가 멈춰 있는 동안 묻는다 — 답이 없으면 곧 다시 묻는다 */
const STATUS_TIMEOUT_MS = 5_000;
/** 빠른 대전 함수가 일부러 거절한 까닭 — 다시 보내도 같다 (그 밖의 오류는 통신 실패로 보고 다음 걸음에 다시 묻는다). 'old rules' = 이 탭이 옛 판본이다 */
const QUICK_REJECTS = ['game closed', 'old rules', 'need login', 'bad game', 'permission denied'];
const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : Number(v) || 0);

class SupaChannel<M> implements Channel<M> {
  private ch: RealtimeChannel;
  private presenceCbs: ((m: Member<M>[]) => void)[] = [];
  private msgCbs: ((m: NetMsg) => void)[] = [];
  private reconnectCbs: (() => void)[] = [];

  constructor(sb: SupabaseClient, name: string, key: string) {
    this.ch = sb.channel(name, { config: { presence: { key }, broadcast: { self: false, ack: false } } });
    this.ch.on('presence', { event: 'sync' }, () => {
      const state = this.ch.presenceState<{ meta: M }>();
      const list: Member<M>[] = [];
      for (const [k, metas] of Object.entries(state)) {
        const last = metas[metas.length - 1];
        if (last) list.push({ key: k, meta: last.meta });
      }
      this.presenceCbs.forEach((cb) => cb(list));
    });
    this.ch.on('broadcast', { event: 'm' }, ({ payload }) => this.msgCbs.forEach((cb) => cb(payload as NetMsg)));
  }

  onPresence(cb: (m: Member<M>[]) => void) {
    this.presenceCbs.push(cb);
  }
  onMessage(cb: (m: NetMsg) => void) {
    this.msgCbs.push(cb);
  }
  onReconnect(cb: () => void) {
    this.reconnectCbs.push(cb);
  }

  /** 채널이 이어져 있다 (SUBSCRIBED). 소켓이 끊기면 CHANNEL_ERROR 등이 오고, 저절로 다시 이어지면 SUBSCRIBED 가 또 온다 */
  private up = false;
  connected() {
    return this.up;
  }

  /** 마지막으로 올린 내 정보 (다시 연결되면 처음 정보가 아니라 이걸 올린다) */
  private meta: M | null = null;

  join(meta: M): Promise<void> {
    this.meta = meta;
    return new Promise((resolve, reject) => {
      let done = false;
      this.ch.subscribe(async (status) => {
        this.up = status === 'SUBSCRIBED';
        if (status === 'SUBSCRIBED') {
          await this.ch.track({ meta: this.meta ?? meta });
          if (!done) {
            done = true;
            resolve();
          } else {
            // 소켓이 끊겼다 다시 이어짐 (와이파이→LTE 등): 그동안 남들은 내가 나갔다 들어온 것으로 봤다
            this.reconnectCbs.forEach((cb) => cb());
          }
        } else if ((status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') && !done) {
          done = true;
          reject(new Error(status));
        }
      });
    });
  }

  async track(meta: M) {
    this.meta = meta;
    await this.ch.track({ meta });
  }

  send(msg: NetMsg) {
    void this.ch.send({ type: 'broadcast', event: 'm', payload: msg });
  }

  async leave() {
    this.up = false;
    this.presenceCbs = [];
    this.msgCbs = [];
    this.reconnectCbs = [];
    await this.ch.unsubscribe();
  }
}

/** 랭킹 줄의 이름: 가입자는 닉네임, 아직 이어받지 않은 예전 기록은 예전 ID */
type RankRowDb = { user_id: string | null; legacy_id: string | null; nickname: string | null };
const keyOf = (r: RankRowDb) => (r.user_id ? r.user_id : `legacy:${r.legacy_id ?? ''}`);
const nameOf = (r: RankRowDb) => r.nickname ?? r.legacy_id ?? '?';

/** sb: HAPPY WORLD 공통 클라이언트 (로그인 세션을 그대로 쓴다. 서버는 auth.uid()로 본인을 확인) */
export function createSupabaseBackend(sb: SupabaseClient): Backend {

  /** RPC · 표 읽기가 답하지 않을 때 화면이 끝없이 기다리지 않게 — 넘으면 통신 실패처럼 던진다 (다른 게임과 같은 10초) */
  const timed = <T>(p: PromiseLike<T>, ms = RPC_TIMEOUT_MS): Promise<T> =>
    Promise.race([Promise.resolve(p), new Promise<never>((_, rej) => setTimeout(() => rej(new Error('timeout')), ms))]);

  const rpc = async <T>(fn: string, args: Record<string, unknown>, ms = RPC_TIMEOUT_MS): Promise<T> => {
    const { data, error } = await timed(sb.rpc(fn, args), ms);
    if (error) throw new Error(error.message);
    return data as T;
  };

  /**
   * tank-finish 를 부른다. 서버 문제(5xx · 통신 실패 · 시간 초과)는 세 번까지 다시 보내고,
   * 우리 함수가 거절한 것(4xx { error })은 RejectError 로 바로 알린다 (다시 보내도 같다).
   */
  const finish = async (body: Record<string, unknown>): Promise<Record<string, unknown>> => {
    let last: unknown = null;
    for (let i = 0; i < 3; i++) {
      if (i) await new Promise((r) => setTimeout(r, 1500 * i));
      try {
        const res = await Promise.race([
          sb.functions.invoke('tank-finish', { body }),
          new Promise<never>((_, rej) => setTimeout(() => rej(new Error('timeout')), FN_TIMEOUT_MS)),
        ]);
        if (!res.error) return (res.data ?? {}) as Record<string, unknown>;
        const ctx = (res.error as { context?: { status?: number; json?: () => Promise<unknown> } }).context;
        let msg = res.error.message;
        try {
          const j = (await ctx?.json?.()) as { error?: string } | undefined;
          if (j?.error) msg = j.error;
        } catch {
          /* 그대로 */
        }
        const status = ctx?.status ?? 0;
        if (status >= 400 && status < 500 && status !== 401 && status !== 429) throw new RejectError(msg);
        last = new Error(msg);
      } catch (e) {
        if (e instanceof RejectError) throw e;
        last = e;
      }
    }
    throw last instanceof Error ? last : new Error('finish failed');
  };

  return {
    kind: 'supabase',
    channel: <M>(name: string, key: string) => new SupaChannel<M>(sb, name, key),
    async listRooms(lobby) {
      const { data, error } = await timed(sb.from('rooms').select('*').eq('lobby', lobby).order('created_at'));
      if (error) throw new Error(error.message);
      return (data ?? []) as Room[];
    },
    watchRooms(lobby, cb) {
      const ch = sb
        .channel(`rooms-db:${lobby}:${Math.random().toString(36).slice(2)}`)
        .on('postgres_changes', { event: '*', schema: 'public', table: 'rooms' }, () => cb())
        .subscribe();
      return () => void sb.removeChannel(ch);
    },
    createRoom: (lobby, name, player: RoomPlayer) => rpc<Room>('create_room', { p_lobby: lobby, p_name: name, p_player: player }),
    joinRoom: (id, player) => rpc<Room>('join_room', { p_id: id, p_player: player }),
    kickPlayer: (id, host, target) => rpc<void>('kick_player', { p_id: id, p_host: host, p_target: target }),
    leaveRoom: (id, playerId) => rpc<void>('leave_room', { p_id: id, p_player_id: playerId }),
    updatePlayer: (id, player) => rpc<void>('update_player', { p_id: id, p_player: player }),
    setOptions: (id, playerId, speed, wind) => rpc<void>('set_room_options', { p_id: id, p_player: playerId, p_speed: speed, p_wind: wind }),
    setMode: (id, playerId, mode) => rpc<void>('set_room_mode', { p_id: id, p_player: playerId, p_mode: mode }),
    setMap: (id, playerId, map) => rpc<void>('set_room_map', { p_id: id, p_player: playerId, p_map: map }),
    startGame: (id, host, seed) => rpc<Room>('start_game', { p_id: id, p_host: host, p_seed: seed }),
    endGame: (id, gameNo, present, winner) => rpc<void>('end_game', { p_id: id, p_game_no: gameNo, p_present: present, p_winner: winner ?? null }),
    async getRanking(): Promise<RankEntry[]> {
      const { data, error } = await timed(
        sb
          .from('tank_points_ranking') // 관리자 뺀 뷰 (20261210133708_ranking_no_admin.sql)
          .select('user_id,legacy_id,points,wins,losses,nickname')
          .order('wins', { ascending: false })
          .order('losses', { ascending: true })
          .limit(1000),
      );
      if (error) throw new Error(error.message);
      return ((data ?? []) as unknown as (RankRowDb & { points: number; wins: number; losses: number })[]).map((r) => ({
        key: keyOf(r),
        name: nameOf(r),
        points: r.points,
        wins: r.wins,
        losses: r.losses,
      }));
    },
    async getLobbyMax() {
      const { data } = await timed(sb.from('app_settings').select('value').eq('key', 'tank_lobby_max').maybeSingle());
      const n = Number((data as { value: unknown } | null)?.value);
      return Number.isFinite(n) && n >= 2 ? n : LOBBY_MAX;
    },
    setLobbyMax: (n) => rpc<number>('set_app_setting', { p_key: 'tank_lobby_max', p_value: Math.round(n) }),
    async getPoints(userId) {
      const { data, error } = await timed(sb.from('player_points').select('points').eq('user_id', userId).maybeSingle());
      if (error) throw new Error(error.message);
      return (data as { points: number } | null)?.points ?? 1000;
    },
    async targetStart(players) {
      const d = await rpc<{ id?: unknown; seed?: unknown }>('tank_target_start', { p_players: players });
      const id = typeof d?.id === 'string' ? d.id : '';
      const seed = Number(d?.seed);
      if (!id || !Number.isFinite(seed)) throw new Error('no run');
      return { id, seed };
    },
    async finishTarget(runId, log) {
      const d = await finish({ mode: 'target', rules: TANK_RULES, runId, log });
      return { score: num(d.score), best: num(d.best) };
    },
    async finishAi(id, log) {
      // 남은 AI 턴이 많으면 서버가 확인한 곳을 남기고 { more } — 같은 기록으로 이어서 부른다
      for (let i = 0; i < 60; i++) {
        const d = await finish({ mode: 'ai', rules: TANK_RULES, id, log });
        if (d.more !== true) return d;
      }
      throw new Error('finish failed');
    },
    async finishMatch(roomId, gameNo, log) {
      const d = await finish({ mode: 'match', rules: TANK_RULES, room: roomId, gameNo, log });
      return {
        recorded: d.recorded === true,
        pending: d.pending === true,
        disputed: d.disputed === true,
        winner: typeof d.winner === 'number' ? d.winner : null,
        score: typeof d.score === 'number' ? d.score : undefined,
        best: typeof d.best === 'number' ? d.best : undefined,
        missions: d.missions && typeof d.missions === 'object' ? d.missions : undefined,
        // 빠른 대전 판: 서버가 판을 기록하며 정한 내 실력 점수 (…_tank_quick.sql — rated 는 팀 순서, team 은 내 팀)
        quick: d.quick === true,
        rated: ratedOf(d.rated, d.team),
      };
    },
    async getTargetRanking(): Promise<TargetEntry[]> {
      const { data, error } = await timed(
        sb
          .from('tank_target_ranking') // 관리자 뺀 뷰
          .select('user_id,legacy_id,best,nickname')
          .order('best', { ascending: false })
          .limit(1000),
      );
      if (error) throw new Error(error.message);
      return ((data ?? []) as unknown as (RankRowDb & { best: number })[]).map((r) => ({ key: keyOf(r), name: nameOf(r), best: r.best }));
    },
    // 스스로 나간 것만 tank_quit (20261224234418_tank_claim_settle.sql). 그 함수가 아직 없으면(배포 사이) 예전 quit_game 으로
    quitGame: (id, playerId, chose) =>
      chose
        ? rpc<void>('tank_quit', { p_id: id, p_player: playerId }).catch(() => rpc<void>('quit_game', { p_id: id, p_player: playerId }))
        : rpc<void>('quit_game', { p_id: id, p_player: playerId }),
    touchRoom: (id, playerId) => rpc<void>('touch_room', { p_id: id, p_player: playerId }),
    sweepRooms: (lobby) => rpc<void>('sweep_rooms', { p_lobby: lobby }),
    async quick(ver, o = {}) {
      let d: unknown;
      try {
        d = await rpc<unknown>('tank_quick', { p_ver: ver, p_how: o.how ?? null, p_drop: o.drop ?? null }, QUICK_TIMEOUT_MS);
      } catch (e) {
        const m = String((e as Error)?.message ?? e);
        if (QUICK_REJECTS.some((w) => m.includes(w))) throw new RejectError(m);
        return null;
      }
      return quickStepOf(d);
    },
    async quickSeat(code, tank) {
      const r = roomOf(await rpc<unknown>('tank_quick_seat', { p_code: code, p_tank: tank }));
      if (!r) throw new Error('no room');
      return r;
    },
    quickRoom: async () => roomOf(await rpc<unknown>('tank_quick_room', {}, QUICK_TIMEOUT_MS)),
    async getRoom(id) {
      const { data, error } = await timed(sb.from('rooms').select('*').eq('id', id).maybeSingle());
      if (error) throw new Error(error.message);
      return roomOf(data);
    },
    async matchStatus(roomId, gameNo) {
      const d = await rpc<unknown>('tank_match_status', { p_room: roomId, p_game_no: gameNo }, STATUS_TIMEOUT_MS).catch(() => null);
      return MATCH_STATUS.find((s) => s === d) ?? null;
    },
  };
}
