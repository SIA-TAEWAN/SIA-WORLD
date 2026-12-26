import { LOBBY_MAX } from './lobby';
import { RejectError, allReady, hostOf, type Backend, type Channel, type Member, type NetMsg, type Room, type RoomPlayer } from './backend';
import { replayTarget } from '../game/replay';
import { randomSeed } from '../game/rng';
import { createLocalQuick, isQuickRoom, type QuickX } from './localQuick';
import { idbQuickTx, storeQuickTx, type QuickTx } from './quickSearch';

/**
 * 서버 없이 같은 브라우저의 탭끼리 통신하는 테스트용 백엔드.
 * Supabase와 같은 규칙(supabase/migrations/001_rooms.sql)을 흉내 낸다.
 * 주소에 ?local=1 을 붙이면 쓴다.
 *
 * 빠른 대전(줄 · 그 방 · 판 · 실력 점수)은 localQuick.ts 가 맡는다. 빠른 대전 방은 아래의 방 목록(localStorage)에 없다:
 * 방 id 로 가려(isQuickRoom) 그쪽으로 넘긴다.
 */
const DB_KEY = 'siatank:localdb';
/** 테스트 모드 백발백중 판 (탭 안에서만) */
const localTargets = new Map<string, { seed: number; players: 1 | 2 }>();
const HEARTBEAT = 1000;
const TIMEOUT = 3500;

class LocalChannel<M> implements Channel<M> {
  private bc: BroadcastChannel;
  private members = new Map<string, { meta: M; seen: number }>();
  private presenceCbs: ((m: Member<M>[]) => void)[] = [];
  private msgCbs: ((m: NetMsg) => void)[] = [];
  private meta: M | null = null;
  private timer: ReturnType<typeof setInterval> | null = null;

  constructor(
    name: string,
    private key: string,
  ) {
    this.bc = new BroadcastChannel(`siatank:${name}`);
    this.bc.onmessage = (e) => this.handle(e.data);
  }

  private handle(d: { k: string; type: string; meta?: M; msg?: NetMsg }) {
    if (d.type === 'hb' || d.type === 'hello') {
      const isNew = !this.members.has(d.k);
      this.members.set(d.k, { meta: d.meta!, seen: Date.now() });
      if (d.type === 'hello' && this.meta) this.bc.postMessage({ k: this.key, type: 'hb', meta: this.meta });
      if (isNew || d.type === 'hello') this.emitPresence();
      else this.emitPresenceIfChanged(d.k, d.meta!);
    } else if (d.type === 'bye') {
      if (this.members.delete(d.k)) this.emitPresence();
    } else if (d.type === 'msg') {
      this.msgCbs.forEach((cb) => cb(d.msg!));
    }
  }

  private lastJson = new Map<string, string>();
  private emitPresenceIfChanged(k: string, meta: M) {
    const j = JSON.stringify(meta);
    if (this.lastJson.get(k) !== j) {
      this.lastJson.set(k, j);
      this.emitPresence();
    }
  }

  private emitPresence() {
    const list: Member<M>[] = [...this.members].map(([key, v]) => ({ key, meta: v.meta }));
    if (this.meta) list.push({ key: this.key, meta: this.meta });
    list.forEach((m) => this.lastJson.set(m.key, JSON.stringify(m.meta)));
    this.presenceCbs.forEach((cb) => cb(list));
  }

  onPresence(cb: (m: Member<M>[]) => void) {
    this.presenceCbs.push(cb);
  }
  onMessage(cb: (m: NetMsg) => void) {
    this.msgCbs.push(cb);
  }

  async join(meta: M) {
    this.meta = meta;
    this.bc.postMessage({ k: this.key, type: 'hello', meta });
    this.timer = setInterval(() => {
      this.bc.postMessage({ k: this.key, type: 'hb', meta: this.meta });
      const now = Date.now();
      let changed = false;
      for (const [k, v] of this.members) {
        if (now - v.seen > TIMEOUT) {
          this.members.delete(k);
          changed = true;
        }
      }
      if (changed) this.emitPresence();
    }, HEARTBEAT);
    await new Promise((r) => setTimeout(r, 250));
    this.emitPresence();
  }

  async track(meta: M) {
    this.meta = meta;
    this.bc.postMessage({ k: this.key, type: 'hb', meta });
    this.emitPresence();
  }

  send(msg: NetMsg) {
    this.bc.postMessage({ k: this.key, type: 'msg', msg });
  }

  async leave() {
    if (this.timer) clearInterval(this.timer);
    this.bc.postMessage({ k: this.key, type: 'bye' });
    this.bc.close();
    this.presenceCbs = [];
    this.msgCbs = [];
  }
}

function readDb(): Room[] {
  try {
    return JSON.parse(localStorage.getItem(DB_KEY) ?? '[]') as Room[];
  } catch {
    return [];
  }
}

const dbBus = typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel('siatank:db') : null;
// 브라우저 밖(vitest)에서는 이 채널이 프로세스를 붙들지 않게 한다
(dbBus as { unref?: () => void } | null)?.unref?.();
const dbListeners = new Set<() => void>();
dbBus?.addEventListener('message', () => dbListeners.forEach((l) => l()));

/** 방이 바뀌었다고 알린다 (다른 탭 + 이 탭) */
function announce() {
  dbBus?.postMessage('changed');
  // 같은 탭에도 알림
  setTimeout(() => dbListeners.forEach((l) => l()), 0);
}

function writeDb(rooms: Room[]) {
  localStorage.setItem(DB_KEY, JSON.stringify(rooms));
  announce();
}

/** 브라우저 밖(vitest)에서 빠른 대전 줄을 두는 곳 (한 프로세스 안의 백엔드들이 같이 쓴다) */
const memQuick = new Map<string, string>();

type LocalRoom = Room;

function mutate<T>(fn: (rooms: LocalRoom[]) => T): T {
  const rooms = readDb();
  const out = fn(rooms);
  writeDb(rooms);
  return out;
}

const fail = (m: string): never => {
  throw new Error(m);
};

const clean = (p: RoomPlayer): RoomPlayer => ({ id: p.id, name: p.name, tank: p.tank, team: p.team === 1 ? 1 : 0, items: [...p.items].slice(0, 3), ready: !!p.ready });

/** 테스트 모드 기록: 플레이어 id → { 이름, 점수 } (이 브라우저 안에서만) */
type LocalScores = Record<string, { name: string; v: number }>;
function readScores(k: string): LocalScores {
  try {
    return JSON.parse(localStorage.getItem(k) ?? '{}');
  } catch {
    return {};
  }
}

export interface LocalBackendOpts {
  /** 빠른 대전의 줄 · 방 · 판을 읽고 고치는 방법 (기본: 브라우저는 IndexedDB — 두 탭이 한 번에 하나씩) */
  quickTx?: QuickTx<QuickX>;
  now?: () => number;
}

export function createLocalBackend(me: () => { id: string; name: string }, opts: LocalBackendOpts = {}): Backend {
  const quick = createLocalQuick(me, {
    tx: opts.quickTx ?? (typeof indexedDB !== 'undefined'
      ? idbQuickTx<QuickX>('siatank-quick')
      : storeQuickTx<QuickX>({ getItem: (k) => memQuick.get(k) ?? null, setItem: (k, v) => void memQuick.set(k, v) }, 'quick')),
    now: opts.now,
    changed: announce,
  });
  return {
    kind: 'local',
    channel: <M>(name: string, key: string) => new LocalChannel<M>(name, key),
    quick: (ver, o) => quick.quick(ver, o),
    quickSeat: (code, tank) => quick.quickSeat(code, tank),
    quickRoom: () => quick.quickRoom(),
    async getRoom(id) {
      return isQuickRoom(id) ? quick.getRoom(id) : (readDb().find((r) => r.id === id) ?? null);
    },
    async matchStatus(roomId, gameNo) {
      if (isQuickRoom(roomId)) return quick.matchStatus(roomId, gameNo).catch(() => null);
      // 보통 방: 테스트 모드에는 판 줄(tank_matches)이 없다 — 방이 아직 그 판을 하고 있으면 열려 있는 것으로 본다
      const r = readDb().find((x) => x.id === roomId);
      return r?.status === 'playing' && r.game_no === gameNo && r.players.some((p) => p.id === me().id) ? 'open' : 'none';
    },
    async listRooms(lobby) {
      return readDb().filter((r) => r.lobby === lobby);
    },
    watchRooms(_lobby, cb) {
      dbListeners.add(cb);
      return () => dbListeners.delete(cb);
    },
    async createRoom(lobby, name, player) {
      return mutate((rooms) => {
        const r: LocalRoom = {
          id: crypto.randomUUID(),
          lobby,
          name: name.slice(0, 24),
          map: 'random',
          status: 'waiting',
          players: [{ ...clean(player), team: 0, ready: false }],
          seed: null,
          host_id: player.id,
          game_no: 0,
          created_at: new Date().toISOString(),
          updated_at: Date.now(),
        };
        rooms.push(r);
        return r;
      });
    },
    async joinRoom(id, player) {
      if (isQuickRoom(id)) {
        // 빠른 대전 방에 앉는 길은 quickSeat 하나다 (자리에 없는 사람에게는 '없는 방')
        const r = await quick.getRoom(id);
        return r?.players.some((p) => p.id === player.id) ? r : fail('room not found');
      }
      return mutate((rooms) => {
        const r = rooms.find((x) => x.id === id) ?? fail('room not found');
        if (r.players.some((p) => p.id === player.id)) return r;
        if (r.status !== 'waiting') fail('room is playing');
        if (r.players.length >= 4) fail('room is full');
        const a = r.players.filter((p) => p.team === 0).length;
        const b = r.players.length - a;
        r.host_id = hostOf(r) ?? null;
        r.players.push({ ...clean(player), team: a <= b ? 0 : 1, ready: false });
        return r;
      });
    },
    async kickPlayer(id, host, target) {
      // 빠른 대전 방: 맵 · 모드 · 속도 · 자리는 시작할 때 서버 값으로 덮어쓴다 — 테스트 모드는 아예 받지 않는다 (아래 setMap · setMode · setOptions 도)
      if (isQuickRoom(id)) return;
      mutate((rooms) => {
        const r = rooms.find((x) => x.id === id);
        if (!r || r.status !== 'waiting') return;
        if (hostOf(r) !== host) fail('not host');
        if (target !== host) r.players = r.players.filter((p) => p.id !== target);
      });
    },
    async leaveRoom(id, playerId) {
      if (isQuickRoom(id)) return quick.leaveRoom(id, playerId);
      mutate((rooms) => {
        const i = rooms.findIndex((x) => x.id === id);
        if (i < 0 || rooms[i].status === 'playing') return;
        const h = hostOf(rooms[i]);
        rooms[i].players = rooms[i].players.filter((p) => p.id !== playerId);
        rooms[i].host_id = h === playerId ? (rooms[i].players[0]?.id ?? null) : (h ?? null);
        if (!rooms[i].players.length) rooms.splice(i, 1);
      });
    },
    async updatePlayer(id, player) {
      // 빠른 대전 방에 앉은 뒤에는 탱크 · 팀을 바꾸지 못한다
      if (isQuickRoom(id)) return;
      mutate((rooms) => {
        const r = rooms.find((x) => x.id === id);
        if (!r || r.status !== 'waiting') return;
        const p2 = clean(player);
        if (p2.id === hostOf(r)) p2.ready = false;
        r.players = r.players.map((p) => (p.id === player.id ? p2 : p));
      });
    },
    async setMap(id, playerId, map) {
      if (isQuickRoom(id)) return;
      mutate((rooms) => {
        const r = rooms.find((x) => x.id === id);
        if (!r || r.status !== 'waiting') return;
        if (hostOf(r) !== playerId) fail('not host');
        r.map = map;
      });
    },
    async setMode(id, playerId, mode) {
      if (isQuickRoom(id)) return;
      mutate((rooms) => {
        const r = rooms.find((x) => x.id === id);
        if (!r || r.status !== 'waiting') return;
        if (hostOf(r) !== playerId) fail('not host');
        r.mode = mode;
      });
    },
    async setOptions(id, playerId, speed, wind) {
      if (isQuickRoom(id)) return;
      mutate((rooms) => {
        const r = rooms.find((x) => x.id === id);
        if (!r || r.status !== 'waiting') return;
        if (hostOf(r) !== playerId) fail('not host');
        r.speed = speed === 1.5 ? 1.5 : 1;
        r.wind = wind;
      });
    },
    async startGame(id, host, seed) {
      if (isQuickRoom(id)) return quick.startGame(id, host, seed);
      return mutate((rooms) => {
        const r = rooms.find((x) => x.id === id) ?? fail('room not found');
        if (r.status !== 'waiting') fail('already playing');
        const a = r.players.filter((p) => p.team === 0).length;
        if (r.players.length < 2) fail('need 2 players');
        if (hostOf(r) !== host) fail('not host');
        if (r.map !== 'target' && (a === 0 || a === r.players.length)) fail('teams');
        if (!allReady(r)) fail('not ready');
        r.status = 'playing';
        r.gone = [];
        r.updated_at = Date.now();
        r.seed = seed;
        r.host_id = host;
        r.game_no++;
        return r;
      });
    },
    async getRanking() {
      return Object.entries(readScores('siatank:localpoints2')).map(([key, { name, v }]) => ({ key, name, points: v, wins: Math.max(0, (v - 1000) / 100), losses: 0 }));
    },
    // 백발백중: 서버 대신 이 기기에서 씨앗을 정하고, 끝나면 같은 규칙(replayTarget)으로 다시 돌려 점수를 정한다
    async targetStart(players) {
      const id = `local-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
      const seed = randomSeed();
      localTargets.set(id, { seed, players });
      return { id, seed };
    },
    async finishTarget(runId, log) {
      const run = localTargets.get(runId);
      if (!run) throw new RejectError('no run');
      localTargets.delete(runId);
      const r = replayTarget(run.seed, run.players, log);
      if (!r.done) throw new RejectError('not finished');
      const { id, name } = me();
      const all = readScores('siatank:localtarget2');
      all[id] = { name, v: Math.max(all[id]?.v ?? 0, r.score) };
      localStorage.setItem('siatank:localtarget2', JSON.stringify(all));
      return { score: r.score, best: all[id].v };
    },
    // 온라인 판: 테스트 모드는 승패를 endGame 이 기록한다 (서버 검증 없음). 빠른 대전 판만 기록을 다시 돌려 결과 · 점수를 정한다
    async finishMatch(roomId, gameNo, log) {
      if (isQuickRoom(roomId)) return quick.finishMatch(roomId, gameNo, log);
      return { recorded: true, pending: false, disputed: false, winner: null };
    },
    // AI 판: 테스트 모드는 서버에 알리지 않는다 (getAiRpc 가 null)
    async finishAi() {
      throw new RejectError('no match');
    },
    async getTargetRanking() {
      return Object.entries(readScores('siatank:localtarget2')).map(([key, { name, v }]) => ({ key, name, best: v }));
    },
    async getLobbyMax() {
      return Number(localStorage.getItem('siatank:lobbymax')) || LOBBY_MAX;
    },
    async setLobbyMax(n) {
      const v = Math.max(2, Math.min(200, Math.round(n)));
      localStorage.setItem('siatank:lobbymax', String(v));
      return v;
    },
    async getPoints(userId) {
      return readScores('siatank:localpoints2')[userId]?.v ?? 1000;
    },
    async endGame(id, gameNo, present, winner) {
      if (isQuickRoom(id)) return quick.endGame(id, gameNo, present);
      mutate((rooms) => {
        const i = rooms.findIndex((x) => x.id === id);
        if (i < 0) return;
        const r = rooms[i];
        if (r.status !== 'playing' || r.game_no !== gameNo) return;
        if ((winner === 0 || winner === 1) && r.map !== 'target') {
          const pts = readScores('siatank:localpoints2');
          for (const p of r.players) pts[p.id] = { name: p.name, v: Math.max(1000, (pts[p.id]?.v ?? 1000) + (p.team === winner ? 100 : -100)) };
          localStorage.setItem('siatank:localpoints2', JSON.stringify(pts));
        }
        r.players = r.players.filter((p) => present.includes(p.id) && !(r.gone ?? []).includes(p.id)).map((p) => ({ ...p, items: [], ready: false }));
        r.gone = [];
        if (!r.players.some((p) => p.id === r.host_id)) r.host_id = r.players[0]?.id ?? null;
        r.status = 'waiting';
        if (!r.players.length) rooms.splice(i, 1);
      });
    },
    async quitGame(id, playerId, _chose) {
      if (isQuickRoom(id)) return quick.quitGame(id, playerId);
      const r0 = readDb().find((x) => x.id === id);
      if (r0 && r0.status !== 'playing') return this.leaveRoom(id, playerId);
      mutate((rooms) => {
        const i = rooms.findIndex((x) => x.id === id);
        if (i < 0 || !rooms[i].players.some((p) => p.id === playerId)) return;
        const r = rooms[i];
        r.gone = [...new Set([...(r.gone ?? []), playerId])];
        if (r.players.every((p) => r.gone!.includes(p.id))) rooms.splice(i, 1);
        else r.updated_at = Date.now();
      });
    },
    async touchRoom(id, playerId) {
      if (isQuickRoom(id)) return quick.touchRoom(id, playerId);
      mutate((rooms) => {
        const r = rooms.find((x) => x.id === id);
        if (r && r.players.some((p) => p.id === playerId)) r.updated_at = Date.now();
      });
    },
    async sweepRooms() {
      const now = Date.now();
      mutate((rooms) => {
        for (let i = rooms.length - 1; i >= 0; i--) {
          const r = rooms[i];
          r.updated_at ??= now;
          if (now - Number(r.updated_at) > 120_000) rooms.splice(i, 1);
        }
      });
    },
  };
}
