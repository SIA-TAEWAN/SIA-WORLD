/**
 * 테스트 모드(?local=1)의 빠른 대전 — 서버(supabase/migrations/…_tank_quick.sql) 흉내.
 *
 * 서버의 quick_seeks(줄) · rooms.quick_code(빠른 대전 방) · tank_matches(판) · player_points.rating(점수)을
 * 한 칸(LocalQuick.x)에 같이 두고 쓰기 트랜잭션 하나로 읽고 쓴다 — 서버의 잠금 quick:tank 이 하는 일이다
 * (브라우저: IndexedDB. 탭이 달라도 차례로만 돈다).
 * 빠른 대전 방을 local.ts 의 방 목록(localStorage)에 두지 않는 까닭: 탭 사이에 늦게 보여서
 * 둘째 사람의 자리가 첫 사람의 자리를 덮어쓰고, 그만 찾기와 시작이 서로를 못 본다.
 *
 * 서버와 같은 것: 짝짓기(_shared/quick.ts) · 옛 판본 거절 · 앉기(고른 탱크는 시작할 때까지 방에 적지 않는다) ·
 * 시작(짝이 살아 있을 때 한 번만, 설정은 서버 값) · '판이 이미 시작됐다'(play) ·
 * 결과는 기록을 다시 돌려 정한다(replayRoom) · 이긴 사람만 보내면 기다린다 · 점수(ratedAfter) · 같은 상대 하루 판 수 · 판이 어떻게 됐나(matchStatus).
 * 서버에만 있는 것: 20초 안에 끝난 판 거절 · 차단 · 해피코인 · 미션 · 기다리던 판의 늦은 정산 (테스트 모드에서는 계속 기다리는 중이다).
 */
import { RATED_PAIR_DAY, RATING_START, ratedAfter } from '../game/rating';
import { cleanTank, replayRoom } from '../game/replay';
import type { TankChoice } from '../game/data';
import { RejectError, type MatchFinish, type MatchStatus, type QuickStep, type Room, type RoomPlayer } from './backend';
import { CLIENT_VERSION } from './room';
import { quickOpenOn, quickStepOn, type LocalQuick, type QuickTx } from './quickSearch';
import { QUICK_HOLD_MS, QUICK_STALE_MS } from '../../../../supabase/functions/_shared/quick.ts';

/** 빠른 대전 방의 id 앞머리 (서버는 uuid 다. 테스트 모드는 짝의 code 로 정해서 두 탭이 같은 방을 가리킨다) */
const QUICK_ROOM = 'quick-';
/** 신호가 이만큼 없는 방은 치운다 · 하고 있는 판으로 치지 않는다 (서버 sweep_rooms · _tank_quick_live 와 같다) */
export const ROOM_STALE_MS = 120_000;
/** 판은 사흘 뒤 치운다 (서버 start_game 과 같다) */
const MATCH_KEEP_MS = 3 * 86_400_000;

type Rated = { by: [number, number][] } | { skip: string };
interface LocalMatch {
  seed: number;
  map: string;
  mode: string;
  wind: string;
  players: RoomPlayer[];
  /** 판이 열린 때 */
  at: number;
  /** 사람 → 다시 돌려 본 결과 (이긴 팀 0 · 1, 무승부 -1) */
  claims: Record<string, number>;
  state: 'open' | 'recorded' | 'disputed' | 'draw';
  winner: number | null;
  rated: Rated | null;
  ratedAt: number | null;
}
interface LocalRating {
  v: number;
  w: number;
  l: number;
}
/** 줄과 같은 잠금 아래에 두는 것 */
export interface QuickX {
  rooms: Record<string, Room>;
  matches: Record<string, LocalMatch>;
  ratings: Record<string, LocalRating>;
  /** 방 → 사람 → 고른 탱크: 시작할 때 방에 옮겨 적는다 (서버의 quick_seeks.pick) */
  picks: Record<string, Record<string, RoomPlayer['tank']>>;
}

export const isQuickRoom = (id: string) => id.startsWith(QUICK_ROOM);

const xOf = (q: LocalQuick<QuickX>): QuickX => {
  const x = (q.x ?? {}) as Partial<QuickX>;
  const obj = <T>(v: unknown): Record<string, T> => (v && typeof v === 'object' ? { ...(v as Record<string, T>) } : {});
  return { rooms: obj<Room>(x.rooms), matches: obj<LocalMatch>(x.matches), ratings: obj<LocalRating>(x.ratings), picks: obj<QuickX['picks'][string]>(x.picks) };
};
const ratingOf = (x: QuickX, id: string) => x.ratings[id]?.v ?? RATING_START;
const matchKey = (r: Room) => `${r.id}:${r.game_no}`;
/** 신호가 끊긴 지 오래된 방인가 */
const stale = (r: Room, now: number) => now - Number(r.updated_at ?? 0) > ROOM_STALE_MS;
/** 내가 낀, 지금 하고 있는 판의 방 (SQL _tank_quick_live) */
const liveOf = (x: QuickX, me: string, now: number): Room | null =>
  Object.values(x.rooms).find((r) =>
    r.status === 'playing' && !stale(r, now) && r.players.some((p) => p.id === me) && !(r.gone ?? []).includes(me) && !(me in (x.matches[matchKey(r)]?.claims ?? {}))) ?? null;
/** 한국 날짜 (같은 상대 하루 판 수를 세는 날) */
const kstDay = (t: number) => Math.floor((t + 9 * 3_600_000) / 86_400_000);

/** 전적에 들어간 판의 점수를 한 번 매긴다 (SQL _tank_rate) */
function rate(x: QuickX, m: LocalMatch, now: number): void {
  if (m.rated || m.state !== 'recorded' || (m.winner !== 0 && m.winner !== 1) || m.players.length !== 2) return;
  const w = m.players.find((p) => p.team === m.winner);
  const l = m.players.find((p) => p.team !== m.winner);
  m.ratedAt = now;
  if (!w || !l || w.id === l.id) {
    m.rated = { skip: 'gone' };
    return;
  }
  const both = (o: LocalMatch) => o.players.some((p) => p.id === w.id) && o.players.some((p) => p.id === l.id);
  const today = Object.values(x.matches).filter((o) => o !== m && o.rated && 'by' in o.rated && o.ratedAt !== null && kstDay(o.ratedAt) === kstDay(now) && both(o)).length;
  if (today >= RATED_PAIR_DAY) {
    m.rated = { skip: 'pair' };
    return;
  }
  const rw = ratingOf(x, w.id);
  const rl = ratingOf(x, l.id);
  const [aw, al] = ratedAfter(rw, rl);
  x.ratings[w.id] = { v: aw, w: (x.ratings[w.id]?.w ?? 0) + 1, l: x.ratings[w.id]?.l ?? 0 };
  x.ratings[l.id] = { v: al, w: x.ratings[l.id]?.w ?? 0, l: (x.ratings[l.id]?.l ?? 0) + 1 };
  m.rated = { by: m.winner === 0 ? [[rw, aw], [rl, al]] : [[rl, al], [rw, aw]] };
}

export interface LocalQuickOpts {
  /** 줄 · 방 · 판을 읽고 고치는 방법 (브라우저는 IndexedDB, 그 밖에는 호출한 쪽이 준다) */
  tx: QuickTx<QuickX>;
  now?: () => number;
  /** 빠른 대전 방이 바뀌었다 (방 목록을 보는 화면에 알린다 — watchRooms) */
  changed: () => void;
}

export function createLocalQuick(me: () => { id: string; name: string }, opts: LocalQuickOpts) {
  const now = opts.now ?? (() => Date.now());
  /** 한 트랜잭션. fn 은 던지지 않는다 (IndexedDB 콜백 안에서 던지면 화면 오류가 된다): 거절은 { err } 로 돌려주고 밖에서 던진다 */
  const run = async <T>(fn: (q: LocalQuick<QuickX>, x: QuickX) => { q?: LocalQuick<QuickX>; x?: QuickX; out: T } | { err: string }, touch = true): Promise<T> => {
    const r = await opts.tx<{ ok: T } | { err: string }>((q) => {
      const res = fn(q, xOf(q));
      if ('err' in res) return { q, out: { err: res.err } };
      const base = res.q ?? q;
      return { q: res.x ? { ...base, x: res.x } : base, out: { ok: res.out } };
    });
    if ('err' in r) throw new Error(r.err);
    if (touch) opts.changed();
    return r.ok;
  };
  /** 오래 신호가 없는 방 · 오래된 판을 치운다 */
  const sweep = (x: QuickX, t: number) => {
    for (const [id, r] of Object.entries(x.rooms)) if (stale(r, t)) delete x.rooms[id];
    for (const id of Object.keys(x.picks)) if (!x.rooms[id]) delete x.picks[id];
    for (const [k, m] of Object.entries(x.matches)) if (t - m.at > MATCH_KEEP_MS) delete x.matches[k];
  };

  return {
    /** 찾기 한 걸음 (SQL tank_quick) */
    quick(ver: number, o: { how?: 'stop' | 'rest'; drop?: string | null } = {}): Promise<QuickStep | null> {
      // 옛 판본 탭은 찾지 못한다 (그만 찾기 · 쉬기는 된다)
      if (!o.how && ver !== CLIENT_VERSION) return Promise.reject(new RejectError('old rules'));
      return run<QuickStep>((q, x) => {
        const t = now();
        sweep(x, t);
        const mine = ratingOf(x, me().id);
        const live = liveOf(x, me().id, t);
        // 판 중에 찾는 걸음: 줄을 건드리지 않는다 (다른 상대와 짝이 되면 안 된다)
        if (live && !o.how) return { x, out: { state: 'play', room: live, mine } };
        const r = quickStepOn(q, me(), ver, o, (id) => ratingOf(x, id), t);
        // 그만 찾기 · 쉬기가 판이 열린 뒤에 닿았다: 줄은 닫되 판이 있다고 알린다
        return { q: r.q, x, out: live ? { state: 'play', room: live, mine } : r.out };
      }, false);
    },

    /** 짝이 된 방에 앉는다 (SQL tank_quick_seat) */
    quickSeat(code: string, tank: TankChoice): Promise<Room> {
      return run<Room>((q, x) => {
        const my = me();
        const s = q.rows.find((r) => r.user === my.id);
        if (!s || s.peer === null || s.code !== code || s.openedAt !== null || s.seat === null) return { err: 'no pair' };
        const o = q.rows.find((r) => r.user === s.peer);
        if (!o || o.peer !== my.id || o.code !== code || o.openedAt !== null) return { err: 'no pair' };
        const id = `${QUICK_ROOM}${code}`;
        const cur = x.rooms[id];
        if (cur?.players.some((p) => p.id === my.id)) return { out: cur };
        const t = now();
        // 고른 탱크는 시작할 때까지 방에 적지 않는다: 방은 누구나 읽는다 → 먼저 앉은 사람의 탱크를 보고 고르지 못하게
        const seat: RoomPlayer = { id: my.id, name: my.name, tank: 'random', team: s.seat, items: [], ready: true };
        let room: Room;
        if (!cur) {
          room = {
            id, lobby: '~quick', name: '빠른 대전', map: 'random', mode: 'normal', wind: 'normal', speed: 1.5, status: 'waiting',
            players: [seat], seed: null, host_id: my.id, game_no: 0, created_at: new Date(t).toISOString(), updated_at: t, gone: [], quick_code: code,
          };
        } else if (cur.status !== 'waiting' || cur.game_no !== 0 || cur.players.length !== 1 || cur.players[0].id !== s.peer) {
          // 이미 시작했거나 끝난 방 · 짝이 아닌 사람이 앉아 있는 방
          return { err: 'no pair' };
        } else {
          room = { ...cur, players: [...cur.players, seat], updated_at: t };
        }
        x.rooms[id] = room;
        x.picks[id] = { ...x.picks[id], [my.id]: cleanTank(String(tank ?? 'random')) };
        return { x, out: room };
      });
    },

    /** 내가 낀, 지금 하고 있는 빠른 대전 판의 방 (SQL tank_quick_room) */
    quickRoom(): Promise<Room | null> {
      return run<Room | null>((_q, x) => ({ out: liveOf(x, me().id, now()) }), false);
    },

    getRoom(id: string): Promise<Room | null> {
      return run<Room | null>((_q, x) => ({ out: x.rooms[id] ?? null }), false);
    },

    /** 내가 낀 판이 지금 어떻게 됐나 (SQL tank_match_status) */
    matchStatus(id: string, gameNo: number): Promise<MatchStatus> {
      return run<MatchStatus>((_q, x) => {
        const my = me().id;
        const m = x.matches[`${id}:${gameNo}`];
        const team = m?.players.find((p) => p.id === my)?.team;
        if (!m || team === undefined) return { out: 'none' };
        if (m.state === 'recorded') return { out: m.winner === team ? 'win' : 'lose' };
        if (m.state !== 'open') return { out: m.state };
        if (my in m.claims) return { out: 'sent' };
        return { out: Object.keys(m.claims).length ? 'claimed' : 'open' };
      }, false);
    },

    /** 시작 (SQL start_game 의 빠른 대전 가지): 그 방의 첫 판만 · 두 사람이 다 앉아 있을 때만 · 짝이 살아 있을 때 한 번만 */
    startGame(id: string, host: string, seed: number): Promise<Room> {
      return run<Room>((q, x) => {
        const r = x.rooms[id];
        if (!r || r.status !== 'waiting' || r.game_no !== 0 || r.players.length !== 2 || !r.players.some((p) => p.id === host)) return { err: 'no pair' };
        const t = now();
        // 상대의 기기가 아직 찾고 있을 때만 (짝이 된 뒤 꺼지거나 끊긴 사람을 본 적 없는 점수 판에 앉히지 않는다)
        const peer = q.rows.find((s) => s.peer === host && s.code === r.quick_code);
        if (!peer || peer.touched < t - QUICK_STALE_MS || (peer.pairedAt ?? 0) < t - QUICK_HOLD_MS) return { err: 'no pair' };
        const open = quickOpenOn(q, host, r.quick_code ?? '', t);
        if (!open || !r.players.some((p) => p.id === open.out.peer)) return { err: 'no pair' };
        // 설정은 서버가 정한다. 부른 사람이 방장이 된다 (둘 중 먼저 부른 쪽이 연다). 고른 탱크는 여기서 처음 방에 적힌다
        const players = r.players.map((p): RoomPlayer => ({
          ...p, tank: x.picks[id]?.[p.id] ?? 'random', items: [], ready: true, team: p.id === host ? open.out.seat : ((1 - open.out.seat) as 0 | 1),
        }));
        delete x.picks[id];
        const room: Room = { ...r, map: 'random', mode: 'normal', wind: 'normal', speed: 1.5, host_id: host, players, status: 'playing', gone: [], seed, game_no: 1, updated_at: t };
        x.rooms[id] = room;
        x.matches[matchKey(room)] = { seed, map: 'random', mode: 'normal', wind: 'normal', players, at: t, claims: {}, state: 'open', winner: null, rated: null, ratedAt: null };
        return { q: open.q, x, out: room };
      });
    },

    /** 판이 끝났다: 방을 대기 중으로 (SQL end_game). 이 방은 다시 시작되지 않는다 */
    endGame(id: string, gameNo: number, present: string[]): Promise<void> {
      return run<void>((_q, x) => {
        const r = x.rooms[id];
        if (!r || r.status !== 'playing' || r.game_no !== gameNo) return { out: undefined };
        // 판이 정해질 때까지 방은 그대로다: 방이 게임 중이어야 서버가 상대에게 판이 있다고 알려 준다 (방은 두 사람이 나가면 지워진다)
        if (x.matches[matchKey(r)]?.state === 'open') return { out: undefined };
        const players = r.players.filter((p) => present.includes(p.id) && !(r.gone ?? []).includes(p.id)).map((p) => ({ ...p, items: [], ready: false }));
        if (!players.length) delete x.rooms[id];
        else x.rooms[id] = { ...r, players, gone: [], status: 'waiting', host_id: players.some((p) => p.id === r.host_id) ? r.host_id : players[0].id };
        return { x, out: undefined };
      });
    },

    /** 대기 중인 방에서 자리를 뺀다 (SQL leave_room): 게임 중이면 아무것도 하지 않는다 */
    leaveRoom(id: string, playerId: string): Promise<void> {
      return run<void>((_q, x) => {
        const r = x.rooms[id];
        if (!r || r.status === 'playing' || !r.players.some((p) => p.id === playerId)) return { out: undefined };
        const players = r.players.filter((p) => p.id !== playerId);
        if (!players.length) delete x.rooms[id];
        else x.rooms[id] = { ...r, players, host_id: r.host_id === playerId ? players[0].id : r.host_id };
        return { x, out: undefined };
      });
    },

    /** 판에서 나간다 (SQL quit_game): 게임 중이면 나간 사람으로 적고, 아니면 자리를 뺀다 */
    quitGame(id: string, playerId: string): Promise<void> {
      return run<void>((_q, x) => {
        const r = x.rooms[id];
        if (!r || !r.players.some((p) => p.id === playerId)) return { out: undefined };
        if (r.status !== 'playing') {
          const players = r.players.filter((p) => p.id !== playerId);
          if (!players.length) delete x.rooms[id];
          else x.rooms[id] = { ...r, players, host_id: r.host_id === playerId ? players[0].id : r.host_id };
          return { x, out: undefined };
        }
        const gone = [...new Set([...(r.gone ?? []), playerId])];
        if (r.players.every((p) => gone.includes(p.id))) delete x.rooms[id];
        else x.rooms[id] = { ...r, gone, updated_at: now() };
        return { x, out: undefined };
      });
    },

    touchRoom(id: string, playerId: string): Promise<void> {
      return run<void>((_q, x) => {
        const r = x.rooms[id];
        if (!r || !r.players.some((p) => p.id === playerId)) return { out: undefined };
        x.rooms[id] = { ...r, updated_at: now() };
        return { x, out: undefined };
      }, false);
    },

    /**
     * 판 결과 (서버 tank-finish + SQL tank_match_report_verified): 기록을 다시 돌려 이긴 팀을 정한다 (기기가 이겼다고 말하는 것이 아니다).
     * 진 사람이 보냈거나 두 사람이 같은 결과를 보냈으면 그때 기록되고 점수가 정해진다. 이긴 사람만 보냈으면 기다린다
     */
    async finishMatch(id: string, gameNo: number, log: unknown): Promise<MatchFinish> {
      const my = me().id;
      const key = `${id}:${gameNo}`;
      const m0 = await run<LocalMatch | null>((_q, x) => ({ out: x.matches[key] ?? null }), false);
      const team = m0?.players.find((p) => p.id === my)?.team;
      if (!m0 || team === undefined) throw new RejectError('no game');
      // 다시 돌리기는 잠금 밖에서 한다 (오래 걸린다)
      let claim: number;
      try {
        const r = replayRoom({ seed: m0.seed, map: m0.map, mode: m0.mode, wind: m0.wind, players: m0.players }, log);
        if (r.winner === null) throw new Error('not finished');
        claim = r.winner;
      } catch (e) {
        throw new RejectError(String((e as Error)?.message ?? 'bad log'));
      }
      return run<MatchFinish>((_q, x) => {
        const m = x.matches[key];
        if (!m) return { err: 'no game' };
        const mine = m.claims[my];
        if (mine === undefined) m.claims[my] = claim;
        if (m.state === 'open') {
          const others = Object.entries(m.claims).some(([k, v]) => k !== my && v !== claim);
          const all = m.players.every((p) => p.id in m.claims);
          if ((mine !== undefined && mine !== claim) || others) {
            // 같은 사람이 다른 결과를 또 보냈거나, 사람마다 결과가 다르다: 이 판은 남기지 않는다
            m.state = 'disputed';
          } else if (claim === -1) {
            if (all) m.state = 'draw';
          } else if (claim !== team || all) {
            // 진 팀 사람이 보냈거나, 모두 같은 결과를 보냈다
            m.state = 'recorded';
            m.winner = claim;
            rate(x, m, now());
          }
        }
        const by = m.rated && 'by' in m.rated ? m.rated.by[team] : null;
        return {
          x,
          out: {
            recorded: m.state === 'recorded', pending: m.state === 'open' && claim !== -1, disputed: m.state === 'disputed', winner: claim,
            quick: true, rated: by ? { before: by[0], after: by[1] } : m.rated && 'skip' in m.rated ? { skip: m.rated.skip } : null,
          },
        };
      }, false);
    },
  };
}
