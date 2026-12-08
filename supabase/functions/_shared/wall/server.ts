/**
 * 시아벽바둑 서버 동작 (Edge Function wall-action 과 화면 테스트 모드가 같이 쓴다).
 * 저장은 Store 로 (서버 = wall_games 표, 테스트 모드 = 이 기기 메모리). 규칙은 rules.ts · ai.ts.
 *
 * 동작: lobby · create · join · opts · start · ai · state · move · timeout · leave · rematch
 * 판은 서버가 심판이다: 수마다 규칙으로 확인하고, AI 판이면 AI 수까지 둔 뒤 저장한다.
 * 시간 초과는 누가 판을 읽든(state · timeout) 마감이 지났으면 그때 대신 둔다.
 */
import { decideMove, aiRng, LEVELS, type Level } from './ai.ts';
import {
  RuleError, TURN_MS, cleanMove, newGame, play, resign, type FirstOpt, type Options, type Seat, type State,
} from './rules.ts';
import { recordStats, type MissionStats } from './missions.ts';

export interface Row {
  id: string;
  kind: 'pvp' | 'ai';
  level: Level | null;
  host: string;
  guest: string | null;
  opts: Options;
  status: 'waiting' | 'playing' | 'done' | 'cancelled';
  state: State | null;
  version: number;
  /** ms */
  deadline: number | null;
  started_at: number | null;
  done_at: number | null;
  touched_at: number;
  /** 다시 하기를 누른 사람 id, 나간 사람은 'x:<id>' */
  rematch: string[];
  next_id: string | null;
  /** wall_record 를 마쳤나 (표의 recorded, 읽기만 — 저장은 wall_record 만 한다). 모르면 undefined */
  recorded?: boolean;
}
export type NewRow = Omit<Row, 'id' | 'version' | 'recorded'>;

export interface Stats {
  wins: number;
  losses: number;
  /** 오늘 기록된 AI 판 */
  aiToday: number;
}

export interface Store {
  now(): number;
  seed(): number;
  get(id: string): Promise<Row | null>;
  insert(r: NewRow): Promise<Row>;
  /** version 이 그대로일 때만 저장 (version + 1). 그사이 바뀌었으면 false */
  save(r: Row, version: number): Promise<boolean>;
  /** 최근 손님을 기다리는 1:1 방 */
  waiting(since: number): Promise<Row[]>;
  /** 내가 들어가 있는 기다림 · 진행 중 판 */
  mine(user: string): Promise<Row[]>;
  /**
   * 끝난 판을 전적 · 해피코인 · 하루 미션에 (한 번만). → { status, coins, missions? }
   * stats = 끝까지 남은 사람마다 그 판의 미션 통계 (missions.ts recordStats — 서버가 둔 판에서 센다)
   */
  record(id: string, stats?: Record<string, MissionStats>): Promise<Record<string, unknown> | null>;
  /** 내가 둔 판 중 끝났는데 아직 기록 안 된 판 id (done_at 이 before 보다 앞, 최근 것 몇 개). 기록 다시 시도용 */
  unrecorded?(user: string, before: number): Promise<string[]>;
  names(ids: string[]): Promise<Record<string, string>>;
  stats(user: string): Promise<Stats>;
}

/** 방장이 이만큼 안 보이면 방 목록에서 뺀다 */
export const ROOM_STALE_MS = 40_000;
/**
 * 초대 링크로 들어오기는 이만큼까지 받는다. 방장이 링크를 보내느라 다른 앱에 가 있으면 (탭이 숨으면 폴링이 멈춘다)
 * 40초는 금방 지나간다 — 방 목록에서만 빼고, 링크로는 들어올 수 있게
 */
export const INVITE_STALE_MS = 10 * 60_000;
/** 재대결 표는 판이 끝나고 이만큼 동안만 받는다. 오래전에 누른 사람은 이미 떠났을 수 있다 (탭을 닫으면 나가기가 안 간다) */
export const REMATCH_MS = 60_000;
/** 마감 뒤 이만큼 더 기다렸다가 대신 둔다 (기기와 서버 시계 차이 · 보내는 시간) */
export const GRACE_MS = 1_500;
export const AI_LEVELS = LEVELS;
export const PER_DAY = 30;
/**
 * 끝난 판의 기록(wall_record)이 실패했으면 (Edge Function 이 오류를 삼킨다) 나중에 판을 읽을 때 다시 한다.
 * 판을 끝낸 요청이 바로 이어서 기록하므로, 그 사이에 다른 기기가 먼저 기록해 가지 않게 끝난 뒤 이만큼 지난 판만
 */
export const RECORD_RETRY_MS = 5_000;

export class ActError extends Error {}

export interface View {
  id: string;
  kind: Row['kind'];
  level: Row['level'];
  host: string;
  guest: string | null;
  opts: Options;
  status: Row['status'];
  state: State | null;
  version: number;
  deadline: number | null;
  rematch: string[];
  next_id: string | null;
  /** 내 자리 */
  seat: Seat;
  names: Record<string, string>;
}

export interface Reply {
  now: number;
  game?: View;
  rooms?: { id: string; host: string; name: string; opts: Options }[];
  stats?: Stats;
  /** 내가 들어가 있는 판 (로비에서 이어 하기) */
  active?: string | null;
  /** 이 동작으로 끝난 판의 기록 결과 */
  record?: Record<string, unknown> | null;
}

const FIRSTS: FirstOpt[] = ['random', 'host', 'guest'];
export function cleanOpts(v: unknown): Options {
  const o = (v ?? {}) as Record<string, unknown>;
  return { breaker: o.breaker === true, first: FIRSTS.includes(o.first as FirstOpt) ? (o.first as FirstOpt) : 'random' };
}

const seatOf = (r: Row, user: string): Seat | null => (r.host === user ? 0 : r.guest === user ? 1 : null);
/** 끝난 판 기록 (미션 통계와 같이) */
const recordRow = (store: Store, r: Row) => store.record(r.id, recordStats(r));

/** AI 자리 (AI 판에서 나는 늘 0) */
const AI_SEAT: Seat = 1;

/**
 * AI 차례면 AI 가 둔다 (여러 번 이어질 수 있다: 내가 못 두는 차례).
 * 돌려주는 값 = AI 가 생각한 시간의 합 (ms): 화면이 그만큼 기다렸다 AI 수를 보이므로 사람의 마감을 그만큼 늦춘다.
 */
function runAi(r: Row): number {
  let thought = 0;
  if (r.kind !== 'ai' || !r.state) return thought;
  for (let i = 0; i < 60 && r.state.phase !== 'end' && r.state.turn === AI_SEAT; i++) {
    const d = decideMove(r.state, AI_SEAT, r.level ?? 'normal', aiRng(r.state));
    const next = play(r.state, AI_SEAT, d?.move ?? { k: 'timeout' });
    // 생각한 시간 (화면이 기다렸다 보인다) · 실수 표시 (AI 가 같은 판에서 되풀이하지 않게 다시 읽는다)
    if (d) {
      const last = next.log.length - 1;
      next.log[last] = { ...next.log[last], t: d.think, ...(d.slip ? { x: d.slip } : {}) };
      thought += d.think;
    }
    r.state = next;
  }
  return thought;
}

/** 판이 끝났으면 마감, 아니면 다음 마감 시각 */
function afterMove(r: Row, t: number, base = t) {
  if (!r.state) return;
  if (r.state.phase === 'end') {
    r.status = 'done';
    r.done_at = t;
    r.deadline = null;
  } else {
    r.deadline = base + TURN_MS;
  }
}

/** 마감이 지난 차례를 대신 둔다. 바뀌었으면 true */
function settleOverdue(r: Row, t: number): boolean {
  let changed = false;
  for (let i = 0; i < 12 && r.status === 'playing' && r.state && r.deadline !== null && t > r.deadline + GRACE_MS; i++) {
    const base = r.deadline;
    r.state = play(r.state, r.state.turn, { k: 'timeout' });
    const thought = runAi(r);
    afterMove(r, t, base + thought);
    changed = true;
  }
  return changed;
}

export async function act(store: Store, user: string, action: string, args: Record<string, unknown> = {}): Promise<Reply> {
  for (let attempt = 0; attempt < 5; attempt++) {
    const out = await once(store, user, action, args);
    if (out !== 'conflict') return out;
  }
  throw new ActError('busy');
}

/** 끝났는데 기록이 안 된 판이면 다시 기록한다 (wall_record 는 recorded + for update 로 한 번만). 처음 기록했으면 그 결과 */
async function retryRecord(store: Store, r: Row, t: number): Promise<Record<string, unknown> | undefined> {
  if (r.status !== 'done' || r.recorded !== false || (r.done_at !== null && t - r.done_at < RECORD_RETRY_MS)) return undefined;
  const rec = await recordRow(store, r);
  return rec && rec.status !== 'none' ? rec : undefined;
}

async function view(store: Store, r: Row, user: string): Promise<View> {
  const seat = seatOf(r, user) ?? 0;
  const names = await store.names([r.host, ...(r.guest ? [r.guest] : [])]);
  return {
    id: r.id, kind: r.kind, level: r.level, host: r.host, guest: r.guest, opts: r.opts, status: r.status, state: r.state,
    version: r.version, deadline: r.deadline, rematch: r.rematch, next_id: r.next_id, seat, names,
  };
}

/** 내가 들어가 있던 다른 판 정리: 기다리던 방은 닫거나 나오고, 두던 판은 기권 */
async function closeOld(store: Store, user: string, keep: string | null): Promise<void> {
  const t = store.now();
  for (const r0 of await store.mine(user)) {
    if (r0.id === keep) continue;
    const r = { ...r0 };
    const seat = seatOf(r, user);
    if (seat === null) continue;
    if (r.status === 'waiting') {
      if (seat === 0) r.status = 'cancelled';
      else r.guest = null;
    } else if (r.status === 'playing' && r.state) {
      r.state = resign(r.state, seat);
      afterMove(r, t);
      r.rematch = [`x:${user}`];
    } else continue;
    if (await store.save(r, r0.version)) {
      if ((r.status as Row['status']) === 'done') await recordRow(store, r);
    }
  }
}

function freshAi(store: Store, user: string, level: Level, opts: Options): NewRow {
  const t = store.now();
  const r: NewRow = {
    kind: 'ai', level, host: user, guest: null, opts, status: 'playing', state: newGame(opts, store.seed()),
    deadline: t + TURN_MS, started_at: t, done_at: null, touched_at: t, rematch: [], next_id: null,
  };
  // AI 가 먼저면 생각한 시간만큼 내 마감을 늦춘다
  r.deadline = t + TURN_MS + runAi(r as Row);
  return r;
}

async function once(store: Store, user: string, action: string, a: Record<string, unknown>): Promise<Reply | 'conflict'> {
  const t = store.now();
  const id = typeof a.id === 'string' ? a.id : '';
  const load = async () => {
    const r = id ? await store.get(id) : null;
    if (!r || seatOf(r, user) === null) {
      // 기다리는 방에 들어가기 / 방 보기는 아직 내 자리가 없다
      if (r && (action === 'join') && r.status === 'waiting') return r;
      throw new ActError('no game');
    }
    return r;
  };
  const reply = async (r: Row, extra: Partial<Reply> = {}): Promise<Reply> => ({ now: t, game: await view(store, r, user), ...extra });

  switch (action) {
    case 'lobby': {
      // 기록이 실패한 채 끝난 내 판 (결과 화면을 닫고 나왔어도): 전적 · 해피코인을 먼저 마저 넣는다
      //   (다시 하기가 또 실패해도 로비는 그대로 보인다)
      if (store.unrecorded) {
        try {
          for (const gid of await store.unrecorded(user, t - RECORD_RETRY_MS)) {
            const g = await store.get(gid);
            await store.record(gid, g ? recordStats(g) : undefined);
          }
        } catch (e) {
          console.error('wall unrecorded', e);
        }
      }
      const [rooms, mine, stats] = await Promise.all([store.waiting(t - ROOM_STALE_MS), store.mine(user), store.stats(user)]);
      const open = rooms.filter((r) => r.kind === 'pvp' && !r.guest && r.host !== user);
      const names = await store.names(open.map((r) => r.host));
      const active = mine.find((r) => r.status === 'playing') ?? mine.find((r) => r.status === 'waiting') ?? null;
      return {
        now: t, stats, active: active?.id ?? null,
        rooms: open.map((r) => ({ id: r.id, host: r.host, name: names[r.host] ?? '?', opts: r.opts })),
      };
    }
    case 'create': {
      await closeOld(store, user, null);
      const r = await store.insert({
        kind: 'pvp', level: null, host: user, guest: null, opts: cleanOpts(a.opts), status: 'waiting', state: null,
        deadline: null, started_at: null, done_at: null, touched_at: t, rematch: [], next_id: null,
      });
      return reply(r);
    }
    case 'ai': {
      const level = AI_LEVELS.includes(a.level as Level) ? (a.level as Level) : null;
      if (!level) throw new ActError('bad level');
      await closeOld(store, user, null);
      const r = await store.insert(freshAi(store, user, level, cleanOpts(a.opts)));
      return reply(r);
    }
    case 'join': {
      const r0 = await load();
      if (r0.guest === user) return reply(r0);
      if (r0.status !== 'waiting' || r0.kind !== 'pvp') throw new ActError('room closed');
      if (r0.host === user) return reply(r0);
      if (r0.guest) throw new ActError('room full');
      if (r0.touched_at < t - INVITE_STALE_MS) throw new ActError('room closed');
      await closeOld(store, user, r0.id);
      const r = { ...r0, guest: user };
      if (!(await store.save(r, r0.version))) return 'conflict';
      return reply({ ...r, version: r0.version + 1 });
    }
    case 'opts': {
      const r0 = await load();
      if (r0.host !== user || r0.status !== 'waiting') throw new ActError('not host');
      const r = { ...r0, opts: cleanOpts(a.opts), touched_at: t };
      if (!(await store.save(r, r0.version))) return 'conflict';
      return reply({ ...r, version: r0.version + 1 });
    }
    case 'start': {
      const r0 = await load();
      if (r0.host !== user || r0.status !== 'waiting') throw new ActError('not host');
      if (!r0.guest) throw new ActError('no guest');
      const r: Row = { ...r0, status: 'playing', state: newGame(r0.opts, store.seed()), started_at: t, deadline: t + TURN_MS, touched_at: t };
      if (!(await store.save(r, r0.version))) return 'conflict';
      return reply({ ...r, version: r0.version + 1 });
    }
    case 'state':
    case 'timeout': {
      const r0 = await load();
      const r = { ...r0 };
      let changed = settleOverdue(r, t);
      // 기다리는 방장: 방 목록에 남아 있게 (10초에 한 번만 저장)
      if (r.status === 'waiting' && r.host === user && t - r.touched_at > 10_000) {
        r.touched_at = t;
        changed = true;
      }
      if (!changed) {
        const record = await retryRecord(store, r0, t);
        return reply(r0, record !== undefined ? { record } : {});
      }
      if (!(await store.save(r, r0.version))) return 'conflict';
      const record = r.status === 'done' && r0.status !== 'done' ? await recordRow(store, r) : undefined;
      return reply({ ...r, version: r0.version + 1 }, record !== undefined ? { record } : {});
    }
    case 'move': {
      const r0 = await load();
      const seat = seatOf(r0, user)!;
      if (r0.status !== 'playing' || !r0.state) throw new ActError('not playing');
      const r = { ...r0 };
      settleOverdue(r, t);
      const m = cleanMove(a.move);
      if (!m || m.k === 'timeout') throw new ActError('bad move');
      if (r.status !== 'playing' || !r.state || r.state.ply !== a.ply) throw new ActError('stale');
      if (r.kind === 'ai' && seat !== 0) throw new ActError('not your turn');
      try {
        r.state = play(r.state, seat, m);
      } catch (e) {
        if (e instanceof RuleError) throw new ActError(e.message);
        throw e;
      }
      // AI 대답은 화면에서 생각한 시간만큼 늦게 보이니 내 마감도 그만큼 늦춘다
      const thought = runAi(r);
      afterMove(r, t, t + thought);
      if (!(await store.save(r, r0.version))) return 'conflict';
      const record = (r.status as Row['status']) === 'done' ? await recordRow(store, r) : undefined;
      return reply({ ...r, version: r0.version + 1 }, record !== undefined ? { record } : {});
    }
    case 'leave': {
      const r0 = await load();
      const seat = seatOf(r0, user)!;
      const r = { ...r0 };
      if (r.status === 'waiting') {
        if (seat === 0) r.status = 'cancelled';
        else r.guest = null;
      } else if (r.status === 'playing' && r.state) {
        r.state = resign(r.state, seat);
        afterMove(r, t);
        r.rematch = [`x:${user}`];
      } else if (r.status === 'done') {
        if (r.rematch.includes(`x:${user}`)) return { now: t };
        r.rematch = [...r.rematch.filter((x) => x !== user), `x:${user}`];
      } else return { now: t };
      if (!(await store.save(r, r0.version))) return 'conflict';
      const record = r.status === 'done' && r0.status === 'playing' ? await recordRow(store, r) : undefined;
      return { now: t, ...(record !== undefined ? { record } : {}) };
    }
    case 'rematch': {
      const r0 = await load();
      if (r0.status !== 'done') throw new ActError('not done');
      await retryRecord(store, r0, t);
      if (r0.next_id) {
        const nx = await store.get(r0.next_id);
        if (nx) return reply(nx);
      }
      if (r0.kind === 'ai') {
        await closeOld(store, user, r0.id);
        const nx = await store.insert(freshAi(store, user, r0.level ?? 'normal', r0.opts));
        const r = { ...r0, next_id: nx.id, rematch: [...r0.rematch, user] };
        if (!(await store.save(r, r0.version))) return dropped(store, nx);
        return reply(nx);
      }
      const other = r0.host === user ? r0.guest : r0.host;
      if (!other || r0.rematch.includes(`x:${other}`)) throw new ActError('opponent left');
      // 끝난 지 오래된 판: 상대가 눌러 둔 표가 있어도 이미 떠났을 수 있어 새 판을 열지 않는다
      if (r0.done_at !== null && t - r0.done_at > REMATCH_MS) throw new ActError('rematch expired');
      const votes = r0.rematch.includes(user) ? r0.rematch : [...r0.rematch, user];
      if (!votes.includes(other)) {
        const r = { ...r0, rematch: votes };
        if (votes === r0.rematch) return reply(r0);
        if (!(await store.save(r, r0.version))) return 'conflict';
        return reply({ ...r, version: r0.version + 1 });
      }
      // 둘 다 눌렀다: 같은 방 · 같은 옵션으로 새 판 (선 정하기가 무작위면 새 씨앗으로 다시 뽑힌다)
      const nx = await store.insert({
        kind: 'pvp', level: null, host: r0.host, guest: r0.guest, opts: r0.opts, status: 'playing', state: newGame(r0.opts, store.seed()),
        deadline: t + TURN_MS, started_at: t, done_at: null, touched_at: t, rematch: [], next_id: null,
      });
      const r = { ...r0, rematch: votes, next_id: nx.id };
      if (!(await store.save(r, r0.version))) return dropped(store, nx);
      return reply(nx);
    }
    default:
      throw new ActError('bad action');
  }
}

/**
 * 재대결 새 판을 만든 뒤 예전 판에 이어 적지 못했으면 (그사이 누가 먼저 이었다) 새 판을 버린다.
 * 버리지 않으면 아무도 두지 않는 '두는 중' 판이 남아, 나중에 새 판을 열 때 closeOld 가 기권 패로 기록한다.
 */
async function dropped(store: Store, nx: Row): Promise<'conflict'> {
  await store.save({ ...nx, status: 'cancelled', deadline: null }, nx.version);
  return 'conflict';
}

/** 표에서 읽은 줄을 Row 로 (Edge Function · 테스트) */
export function rowFrom(d: Record<string, unknown>): Row {
  const ms = (v: unknown) => (v === null || v === undefined ? null : typeof v === 'number' ? v : Date.parse(String(v)));
  return {
    id: String(d.id),
    kind: d.kind === 'ai' ? 'ai' : 'pvp',
    level: AI_LEVELS.includes(d.level as Level) ? (d.level as Level) : null,
    host: String(d.host),
    guest: d.guest ? String(d.guest) : null,
    opts: cleanOpts(d.opts),
    status: (['waiting', 'playing', 'done', 'cancelled'] as const).find((s) => s === d.status) ?? 'cancelled',
    state: (d.state as State | null) ?? null,
    version: Number(d.version) || 0,
    deadline: ms(d.deadline),
    started_at: ms(d.started_at),
    done_at: ms(d.done_at),
    touched_at: ms(d.touched_at) ?? 0,
    rematch: Array.isArray(d.rematch) ? d.rematch.filter((x): x is string => typeof x === 'string') : [],
    next_id: d.next_id ? String(d.next_id) : null,
    ...(typeof d.recorded === 'boolean' ? { recorded: d.recorded } : {}),
  };
}

/**
 * 메모리 Store (테스트 모드 · vitest). record 는 전적만 센다.
 * mission = 하루 미션 (테스트 모드가 기기에 저장 — 기록한 판에서 끝까지 남은 사람마다 부르고, 돌려준 값을 record.missions[사람] 에)
 */
export function memoryStore(clock: () => number = () => Date.now(), names: Record<string, string> = {},
  mission?: (user: string, stats: MissionStats) => unknown): Store & { rows: Map<string, Row>; recs: Map<string, Stats> } {
  const rows = new Map<string, Row>();
  const recs = new Map<string, Stats>();
  let n = 0;
  const copy = (r: Row): Row => JSON.parse(JSON.stringify(r));
  const statOf = (u: string) => recs.get(u) ?? { wins: 0, losses: 0, aiToday: 0 };
  return {
    rows,
    recs,
    now: clock,
    seed: () => (Math.random() * 2 ** 31) >>> 0,
    async get(id) {
      const r = rows.get(id);
      return r ? copy(r) : null;
    },
    async insert(r) {
      const row: Row = { ...copy(r as Row), id: `g${++n}`, version: 0, recorded: false };
      rows.set(row.id, row);
      return copy(row);
    },
    async save(r, version) {
      const cur = rows.get(r.id);
      if (!cur || cur.version !== version) return false;
      // recorded 는 기록(record)만 바꾼다 (표의 저장도 그 칸을 쓰지 않는다)
      rows.set(r.id, { ...copy(r), version: version + 1, recorded: cur.recorded });
      return true;
    },
    async waiting(since) {
      return [...rows.values()].filter((r) => r.status === 'waiting' && r.touched_at >= since).map(copy);
    },
    async mine(user) {
      return [...rows.values()].filter((r) => (r.host === user || r.guest === user) && (r.status === 'waiting' || r.status === 'playing')).map(copy);
    },
    async record(id, stats) {
      const r = rows.get(id);
      if (!r || r.status !== 'done' || r.recorded) return { status: 'none' };
      r.recorded = true;
      const res = r?.state?.result;
      if (!r || !res || res.winner === null) return { status: 'none' };
      if (r.kind === 'ai' && r.level === 'easy') return { status: 'easy' };
      const ps = [r.host, r.guest];
      ps.forEach((u, seat) => {
        if (!u) return;
        const s = statOf(u);
        if (res.winner === seat) s.wins++;
        else s.losses++;
        if (r.kind === 'ai') s.aiToday++;
        recs.set(u, s);
      });
      const missions: Record<string, unknown> = {};
      if (mission) for (const [u, st] of Object.entries(stats ?? {})) if (u === r.host || u === r.guest) missions[u] = mission(u, st);
      return { status: 'done', coins: {}, ...(Object.keys(missions).length ? { missions } : {}) };
    },
    async unrecorded(user, before) {
      return [...rows.values()]
        .filter((r) => (r.host === user || r.guest === user) && r.status === 'done' && r.recorded === false && (r.done_at ?? 0) <= before)
        .map((r) => r.id);
    },
    async names(ids) {
      return Object.fromEntries(ids.map((i) => [i, names[i] ?? i]));
    },
    async stats(user) {
      return { ...statOf(user) };
    },
  };
}
