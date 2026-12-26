/**
 * 시아벽바둑 서버 동작 (Edge Function wall-action 과 화면 테스트 모드가 같이 쓴다).
 * 저장은 Store 로 (서버 = wall_games 표, 테스트 모드 = 이 기기 메모리). 규칙은 rules.ts · ai.ts.
 *
 * 동작: lobby · create · join · opts · start · ai · quick · state · move · timeout · leave · rematch
 * 판은 서버가 심판이다: 수마다 규칙으로 확인하고, AI 판이면 AI 수까지 둔 뒤 저장한다.
 * 시간 초과는 누가 판을 읽든(state · timeout) 마감이 지났으면 그때 대신 둔다.
 *
 * 빠른 대전 (quick): 찾는 사람마다 'waiting' 줄 하나 (quick_at = 찾기 시작한 때). 화면이 찾는 동안 quick 을 계속 부르고,
 * 부를 때마다 서버가 짝을 고른다 — 아래 quick 의 (가)~(마). quick { stop: true } 는 그만 찾기 (찾는 줄만 닫는다),
 * quick { rest: true } 는 쉬기 (탭이 가려졌다 — 내 줄을 죽은 줄로 돌린다).
 * 화면은 찾기를 시작할 때만 { start: true }, 이어서 부를 때는 { start: false } 를 보낸다: 하던 방 · 판은 시작할 때만 정리하고,
 * 이어서 부르는 중에 보이는 방 · 판은 그 사이 다른 창 · 다른 기기에서 연 것이라 그대로 두고 찾기를 끝낸다 (답 elsewhere).
 * 점수는 판이 끝난 뒤 wall_record 가 정한다 (여기는 고르기만).
 */
import { decideMove, aiRng, LEVELS, type Level } from './ai.ts';
import {
  RuleError, TURN_MS, cleanMove, newGame, play, resign, type FirstOpt, type Options, type Seat, type State,
} from './rules.ts';
import { recordStats, type MissionStats } from './missions.ts';
import { RATED_PAIR_DAY, RATING_START, pairFits, ratedAfter } from '../rating.ts';

/**
 * 끝난 빠른 대전 판의 점수 결과: by = 자리마다 [전, 후] ([방장, 상대] 순서 — 사람 id 는 적지 않는다: 캐릭터를 지운 사람의 id 가 상대의 판에 남지 않게)
 * · skip = 점수가 없는 까닭 ('short' 20초 안 · 'draw' 무승부 · 'pair' 같은 상대 하루 한도 · 'gone')
 */
export interface Rated {
  by?: [[number, number], [number, number]];
  skip?: string;
}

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
  /** 빠른 대전 판 = 방장이 상대를 찾기 시작한 때 (ms). 방에서 한 판 · AI 판 · 재대결은 null */
  quick_at: number | null;
  /** 끝난 빠른 대전 판의 점수 결과 (표의 rated, 읽기만 — wall_record 만 쓴다) */
  rated?: Rated | null;
}
export type NewRow = Omit<Row, 'id' | 'version' | 'recorded' | 'rated'>;

export interface Stats {
  wins: number;
  losses: number;
  /** 오늘 기록된 AI 판 */
  aiToday: number;
  /** 실력 점수 (빠른 대전, 1000 에서 시작) · 점수에 들어간 판 수 */
  rating: number;
  rated: number;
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
  /**
   * 빠른 대전: 내가 고를 수 있는 줄 — 상대를 찾는 살아 있는 남의 줄 (live 뒤로 방장이 다녀갔고 상대가 아직 없다),
   * before 가 있으면 그때까지(같은 때 포함) 찾기 시작한 줄만. 먼저 찾기 시작한 순으로 QUICK_CANDS 개까지
   */
  quickWaiting(live: number, user: string, before: number | null): Promise<Row[]>;
  /** 실력 점수 (없는 사람은 빠진다 → 처음 점수로 본다) */
  ratings(ids: string[]): Promise<Record<string, number>>;
  /** 내가 차단했거나 나를 차단한 사람들 (빠른 대전에서 서로 만나지 않는다) */
  blockedWith(user: string): Promise<string[]>;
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
 * 시작하고 이만큼이 안 돼 끝난 판은 기록하지 않는다 (전적 · 해피코인 · 실력 점수 — wall_record 의 '20 seconds').
 * 규칙은 SQL 에 있다: 화면은 나가기 안내를 고를 때만 쓴다 (games/wall/scripts/pg-check.ts 가 두 쪽을 견준다)
 */
export const SHORT_MS = 20_000;
/** 빠른 대전: 화면이 찾는 동안 quick 을 부르는 간격 */
export const QUICK_POLL_MS = 2_000;
/** 빠른 대전: 찾는 사람의 줄은 방장이 이만큼 안 다녀가면 죽은 줄이다 (화면은 찾는 동안 QUICK_POLL_MS 마다 부른다) */
export const QUICK_STALE_MS = 8_000;
/**
 * 빠른 대전: 죽은 내 줄 (탭을 가렸다 · 닫았다 · 확인을 놓쳤다) 로 마지막으로 다녀간 뒤 이 안에 돌아오면 기다린 시간을 잇는다.
 * 넘으면 찾기를 지금부터 다시 센다 — 어제 닫은 줄의 '기다린 시간'이 하루가 되지 않게
 */
export const QUICK_KEEP_MS = 60_000;
/** 빠른 대전: 찾는 줄에 '다녀갔어요'를 적는 간격 (부를 때마다 저장하지 않게) */
export const QUICK_TOUCH_MS = 3_000;
/**
 * 빠른 대전: 상대가 내 줄에 들어온 뒤 내가 이만큼 안에 확인(다음 quick)해야 판이 시작된다.
 * 탭을 닫고 떠난 사람의 줄에 들어가도 판이 시작되지 않게 — 시작하는 순간 두 기기가 모두 방금까지 살아 있었다
 */
export const QUICK_CONFIRM_MS = 6_000;
/** 빠른 대전: 한 번에 살펴보는 상대 후보 (먼저 찾기 시작한 순) */
export const QUICK_CANDS = 100;
/** 빠른 대전의 옵션은 늘 같다 (점수가 걸린 판) */
export const QUICK_OPTS: Options = { breaker: false, first: 'random' };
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
  /** 빠른 대전 판인가 · 그 판의 점수 결과 (기록 전 · 빠른 대전이 아니면 null) */
  quick: boolean;
  rated: Rated | null;
  /** 판이 시작한 때 (서버 시각, 시작 전이면 null) — 화면이 나가기 안내를 고를 때 쓴다 (SHORT_MS) */
  started: number | null;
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
  /** 빠른 대전을 찾는 중: matched = 상대의 줄에 들어가 확인을 기다린다 · id = 내가 있는 줄 (알림 채널 이름) */
  quick?: { matched: boolean; id: string };
  /** 빠른 대전을 그만 찾았다: 찾는 사이에 다른 창 · 다른 기기에서 방을 열었거나 판을 시작했다 (그쪽은 그대로 있다) */
  elsewhere?: boolean;
}

const FIRSTS: FirstOpt[] = ['random', 'host', 'guest'];
export function cleanOpts(v: unknown): Options {
  const o = (v ?? {}) as Record<string, unknown>;
  return { breaker: o.breaker === true, first: FIRSTS.includes(o.first as FirstOpt) ? (o.first as FirstOpt) : 'random' };
}

const seatOf = (r: Row, user: string): Seat | null => (r.host === user ? 0 : r.guest === user ? 1 : null);
/** 점수 결과의 모양을 확인한다 (표 · 기록 답에서 읽은 것) */
export function cleanRated(v: unknown): Rated | null {
  if (!v || typeof v !== 'object') return null;
  const o = v as Record<string, unknown>;
  if (typeof o.skip === 'string') return { skip: o.skip };
  if (!Array.isArray(o.by) || o.by.length !== 2) return null;
  const pair = (p: unknown): [number, number] | null =>
    Array.isArray(p) && p.length === 2 && p.every((n) => typeof n === 'number' && Number.isFinite(n)) ? [Math.trunc(p[0] as number), Math.trunc(p[1] as number)] : null;
  const host = pair(o.by[0]);
  const guest = pair(o.by[1]);
  return host && guest ? { by: [host, guest] } : null;
}

/** 끝난 판 기록 (미션 통계와 같이). 빠른 대전 판이면 점수 결과를 줄에도 옮긴다 — 이 답에 바로 보이게 (표에는 wall_record 가 적었다) */
async function recordRow(store: Store, r: Row) {
  const rec = await store.record(r.id, recordStats(r));
  const rated = cleanRated(rec?.rated);
  if (rated) r.rated = rated;
  return rec;
}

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
    quick: r.quick_at !== null, rated: r.rated ?? null, started: r.started_at,
  };
}

/**
 * 내가 들어가 있던 다른 판 정리: 기다리던 방은 닫거나 나오고, 두던 판은 기권.
 * → 모두 정리했나 (false = 바로 그때 상대가 두는 등 판이 바뀌어 남은 것이 있다)
 */
async function closeOld(store: Store, user: string, keep: string | null): Promise<boolean> {
  const t = store.now();
  let all = true;
  for (const r0 of await store.mine(user)) {
    if (r0.id === keep) continue;
    const r = { ...r0 };
    const seat = seatOf(r, user);
    if (seat === null) continue;
    if (r.status === 'waiting') {
      if (seat === 0) r.status = 'cancelled';
      else {
        r.guest = null;
        r.deadline = null;
      }
    } else if (r.status === 'playing' && r.state) {
      r.state = resign(r.state, seat);
      afterMove(r, t);
      r.rematch = [`x:${user}`];
    } else continue;
    if (await store.save(r, r0.version)) {
      if ((r.status as Row['status']) === 'done') await recordRow(store, r);
    } else all = false;
  }
  return all;
}

/**
 * 들어가 있던 남의 줄(r)에서 나올 때 내 새 줄이 이을 찾기 시작 시각. 그 줄의 것을 잇되 (짝이 될 때 쓴 '기다린 시간'),
 * 확인 마감이 QUICK_KEEP_MS 넘게 지났으면 지금부터 다시 센다 — 마감 뒤로는 나도 부르지 않았다는 뜻이다 (불렀으면 그때 나왔다).
 * 내 줄의 규칙과 같다: 그대로 이으면 어제 들어가 둔 줄(방장도 나도 앱을 닫았다)의 기다린 시간이 하루가 되어,
 * 점수 차가 아무리 커도 바로 짝이 되고 나보다 먼저 온 사람이 없어 나는 아무도 고르지 못한다.
 */
function keptSince(r: Row, t: number): number {
  return r.quick_at !== null && r.deadline !== null && t - r.deadline <= QUICK_KEEP_MS ? r.quick_at : t;
}

/** 빠른 대전을 찾는 사람의 줄 (since = 찾기 시작한 때) */
function quickRow(user: string, t: number, since = t): NewRow {
  return {
    kind: 'pvp', level: null, host: user, guest: null, opts: { ...QUICK_OPTS }, status: 'waiting', state: null,
    deadline: null, started_at: null, done_at: null, touched_at: t, rematch: [], next_id: null, quick_at: since,
  };
}

function freshAi(store: Store, user: string, level: Level, opts: Options): NewRow {
  const t = store.now();
  const r: NewRow = {
    kind: 'ai', level, host: user, guest: null, opts, status: 'playing', state: newGame(opts, store.seed()),
    deadline: t + TURN_MS, started_at: t, done_at: null, touched_at: t, rematch: [], next_id: null, quick_at: null,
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
      // 빠른 대전을 찾는 줄은 방이 아니다: 방 목록에도, '하던 판으로 돌아가기'에도 나오지 않는다
      const open = rooms.filter((r) => r.kind === 'pvp' && !r.guest && r.host !== user && r.quick_at === null);
      const names = await store.names(open.map((r) => r.host));
      const active = mine.find((r) => r.status === 'playing') ?? mine.find((r) => r.status === 'waiting' && r.quick_at === null) ?? null;
      return {
        now: t, stats, active: active?.id ?? null,
        rooms: open.map((r) => ({ id: r.id, host: r.host, name: names[r.host] ?? '?', opts: r.opts })),
      };
    }
    case 'create': {
      await closeOld(store, user, null);
      const r = await store.insert({
        kind: 'pvp', level: null, host: user, guest: null, opts: cleanOpts(a.opts), status: 'waiting', state: null,
        deadline: null, started_at: null, done_at: null, touched_at: t, rematch: [], next_id: null, quick_at: null,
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
    case 'quick': {
      const mine = await store.mine(user);
      // (가) 내 빠른 대전 판이 이미 시작됐다 (들어간 줄의 방장이 확인했다 · 하던 판으로 돌아왔다) → 그 판으로
      const going = mine.find((r) => r.quick_at !== null && r.status === 'playing');
      if (going) return reply(going);
      // 그만 찾기 (stop — 화면의 [그만 찾기]) · 쉬기 (rest — 탭이 가려졌다). 어느 쪽이든 이미 시작된 판은 건드리지 않는다
      //   (바로 위에서 그 판을 돌려준다 — 나갈지는 화면이 정한다). 방 · AI 판도 그대로 둔다.
      //   stop: 내 찾는 줄을 닫고, 들어가 있던 줄에서 나온다.
      //   rest: 내 줄을 죽은 줄로 돌린다 — 안 보는 사이에 아무도 못 들어온다. QUICK_KEEP_MS 안에 돌아와 부르면 기다린 시간을 이어 다시 살아난다.
      //         들어가 있던 줄에서는 나온다 (방장이 확인해 판이 시작되지 않게). 그때는 내 죽은 줄을 새로 남긴다 — 내 줄은 그 줄에 들어가며
      //         닫았으니, 남기지 않으면 돌아왔을 때 기다린 시간이 0 이 된다. 찾기 시작 시각은 (나) 와 같이 그 줄의 것을 잇는다 (keptSince).
      //         상대가 들어와 있는 내 줄은 그대로 둔다
      //         (내가 확인하지 않으면 판은 시작되지 않는다: 곧 돌아와 부르면 시작하고, 아니면 상대가 마감 뒤 나가며 죽은 줄로 돌린다)
      //   이어서 부르는 중(start: false)에 방 · AI 판이 보인다: 찾는 사이에 다른 창에서 연 것이다 → 그만 찾기와 같이 내 찾는 줄만 닫고 알린다.
      //         2초마다 부르므로 여기서 정리하면(closeOld) 지금 두고 있는 판이 기권으로 끝난다
      const elsewhere = a.stop !== true && a.rest !== true && a.start === false && mine.some((r) => r.quick_at === null);
      const quit = a.stop === true || elsewhere;
      if (quit || a.rest === true) {
        const dead = t - QUICK_STALE_MS - 1;
        const hasOwn = mine.some((r) => r.quick_at !== null && r.status === 'waiting' && r.host === user);
        for (const r of mine) {
          if (r.quick_at === null || r.status !== 'waiting') continue;
          let next: Row;
          if (r.host !== user) next = { ...r, guest: null, deadline: null };
          else if (quit) next = { ...r, status: 'cancelled' };
          // 이미 죽은 줄은 다시 적지 않는다 (쉬기를 여러 번 불러도 '마지막으로 다녀간 때'가 늦춰지지 않는다)
          else if (r.guest || t - r.touched_at > QUICK_STALE_MS) continue;
          else next = { ...r, touched_at: dead };
          if (!(await store.save(next, r.version))) return 'conflict';
          if (r.host !== user && !quit && !hasOwn) await store.insert({ ...quickRow(user, t, keptSince(r, t)), touched_at: dead });
        }
        return elsewhere ? { now: t, elsewhere } : { now: t };
      }
      const own = mine.find((r) => r.quick_at !== null && r.status === 'waiting' && r.host === user) ?? null;
      const joined = mine.find((r) => r.quick_at !== null && r.status === 'waiting' && r.guest === user) ?? null;
      const cur = joined ?? own;
      // 찾기를 시작한다: 하던 다른 판 · 기다리던 방은 정리한다 (방 만들기 · AI 대전과 같다: 두던 판은 기권). start 를 보내지 않는 예전 화면은 부를 때마다.
      //   정리는 이때 한 번뿐이라, 바로 그때 상대가 두어 못 닫은 판이 있으면 처음부터 다시 한다 (남겨 두면 다음 부름이 '다른 창의 판'으로 보고 찾기를 끝낸다)
      if (mine.some((r) => r.id !== cur?.id) && !(await closeOld(store, user, cur?.id ?? null))) return 'conflict';
      const seeking = (id: string, matched: boolean): Reply => ({ now: t, quick: { matched, id } });

      // (나) 남의 줄에 들어가 방장의 확인을 기다리는 중. 마감이 지났으면 (방장이 떠났다) 그 줄에서 나와 다시 찾는다.
      //      그 줄은 죽은 줄로 돌려놓는다 (touched_at 을 QUICK_STALE_MS 보다 조금 더 전으로) — 아니면 나나 다른 사람이 같은 줄에 또 들어가 또 기다린다.
      //      방장이 돌아와 부르면 다시 살아난다.
      //      내 새 줄은 그 줄의 찾기 시작 시각을 잇는다: 짝이 될 때 쓴 '기다린 시간'(둘 중 오래 기다린 쪽 = 방장)을 그대로 —
      //      지금부터 다시 세면 떠난 방장 때문에 내 차례와 넓어진 점수 폭을 잃는다.
      //      다만 마감이 QUICK_KEEP_MS 넘게 지났으면 (나도 한참 부르지 않았다) 지금부터 다시 센다 (keptSince)
      if (joined) {
        if (joined.deadline !== null && t <= joined.deadline) return seeking(joined.id, true);
        if (await store.save({ ...joined, guest: null, deadline: null, touched_at: t - QUICK_STALE_MS - 1 }, joined.version)) {
          await store.insert(quickRow(user, t, keptSince(joined, t)));
        }
        return 'conflict';
      }

      // 오래 부르지 않은 내 줄 (탭을 닫았다 · 오래 가려 두었다) 로 돌아왔으면 찾기를 지금부터 다시 센다 (QUICK_KEEP_MS 안이면 잇는다).
      //   그대로 두면 어제 닫은 줄의 '기다린 시간'이 하루가 되어 점수 차가 아무리 커도 짝이 되고,
      //   나보다 먼저 온 사람이 없으니 나는 아무도 고르지 못한다 (남이 골라 주기만 기다린다)
      const since = own && t - own.touched_at <= QUICK_KEEP_MS ? own.quick_at! : t;

      // (다) 내 줄에 상대가 들어왔다: 제때면 판을 시작한다 (시작하는 순간 두 기기가 모두 방금까지 살아 있었다),
      //      늦었으면 (내가 한동안 부르지 않았다 — 상대는 기다리다 떠났다) 내보내고 계속 찾는다
      if (own && own.guest) {
        if (own.deadline !== null && t <= own.deadline) {
          const r: Row = {
            ...own, opts: { ...QUICK_OPTS }, status: 'playing', state: newGame({ ...QUICK_OPTS }, store.seed()),
            started_at: t, deadline: t + TURN_MS, touched_at: t,
          };
          if (!(await store.save(r, own.version))) return 'conflict';
          return reply({ ...r, version: own.version + 1 });
        }
        if (!(await store.save({ ...own, guest: null, deadline: null, touched_at: t, quick_at: since }, own.version))) return 'conflict';
        return seeking(own.id, false);
      }

      // (라) 고를 상대: 나보다 먼저 찾기 시작한 사람의 살아 있는 줄. 늦게 온 쪽만 고른다 — 둘이 서로의 줄에 동시에 들어가 엇갈리지 않게
      const older = (r: Row) => !own || r.quick_at! < since || (r.quick_at === since && r.id < own.id);
      const cands = (await store.quickWaiting(t - QUICK_STALE_MS, user, own ? since : null))
        .filter((r) => r.quick_at !== null && r.status === 'waiting' && r.host !== user && !r.guest && older(r));
      let pick: Row | null = null;
      if (cands.length) {
        const [ratings, blocked] = await Promise.all([store.ratings([user, ...cands.map((r) => r.host)]), store.blockedWith(user)]);
        const myRating = ratings[user] ?? RATING_START;
        const waited = t - since;
        let gap = Infinity;
        for (const r of cands) {
          // 차단한 · 나를 차단한 사람과는 만나지 않는다
          if (blocked.includes(r.host)) continue;
          const theirs = ratings[r.host] ?? RATING_START;
          // 받아들이는 점수 차는 기다린 시간에 따라 넓어진다 (둘 중 오래 기다린 쪽 기준). 가장 가까운 사람, 같으면 먼저 온 사람
          if (!pairFits(myRating, waited, theirs, t - r.quick_at!)) continue;
          const d = Math.abs(myRating - theirs);
          if (d < gap) {
            gap = d;
            pick = r;
          }
        }
      }
      if (pick) {
        // 내 줄을 먼저 닫는다 (그사이 누가 내 줄에 들어왔으면 그쪽이 먼저다 → 다시 돈다). 닫아 둔 동안에는 아무도 내 줄에 못 들어온다 — 두 줄에 한꺼번에 짝이 되지 않는다
        if (own && !(await store.save({ ...own, status: 'cancelled' }, own.version))) return 'conflict';
        if (!(await store.save({ ...pick, guest: user, deadline: t + QUICK_CONFIRM_MS }, pick.version))) {
          // 고른 줄을 놓쳤다 (다른 사람이 먼저 들어갔다 · 방장이 방금 '다녀갔어요'를 적었다): 닫았던 내 줄을 되살린다 —
          //   새 줄로 시작하면 기다린 시간이 0 이 되어 차례와 넓어진 점수 폭을 잃는다 (되살리지 못하면 새 줄로 시작한다)
          if (own) await store.save({ ...own, touched_at: t, quick_at: since }, own.version + 1);
          return 'conflict';
        }
        return seeking(pick.id, true);
      }

      // (마) 아직 없다: 내 줄을 만들거나, 다녀갔다고 적는다 (화면이 찾는 동안 계속 부른다 — 안 부르면 QUICK_STALE_MS 뒤에 죽은 줄이 된다)
      if (!own) {
        const r = await store.insert(quickRow(user, t));
        return seeking(r.id, false);
      }
      if (t - own.touched_at >= QUICK_TOUCH_MS && !(await store.save({ ...own, touched_at: t, quick_at: since }, own.version))) return 'conflict';
      return seeking(own.id, false);
    }
    case 'join': {
      const r0 = await load();
      // 빠른 대전을 찾는 줄에는 방 목록 · 초대 링크로 들어갈 수 없다 (서버가 고른 짝만)
      if (r0.quick_at !== null) throw new ActError('room closed');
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
      if (r0.host !== user || r0.status !== 'waiting' || r0.quick_at !== null) throw new ActError('not host');
      const r = { ...r0, opts: cleanOpts(a.opts), touched_at: t };
      if (!(await store.save(r, r0.version))) return 'conflict';
      return reply({ ...r, version: r0.version + 1 });
    }
    case 'start': {
      const r0 = await load();
      // 빠른 대전 줄은 quick 이 확인 마감 안에서만 시작한다
      if (r0.host !== user || r0.status !== 'waiting' || r0.quick_at !== null) throw new ActError('not host');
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
      if (r.status === 'waiting' && r.host === user && r.quick_at === null && t - r.touched_at > 10_000) {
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
        else {
          r.guest = null;
          r.deadline = null;
        }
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
      // 둘 다 눌렀다: 같은 방 · 같은 옵션으로 새 판 (선 정하기가 무작위면 새 씨앗으로 다시 뽑힌다).
      // 빠른 대전 판의 재대결은 친선 판이다 (quick_at 없음 → 실력 점수에 들어가지 않는다: 아는 사이가 된 두 사람이 점수를 주고받지 못하게)
      const nx = await store.insert({
        kind: 'pvp', level: null, host: r0.host, guest: r0.guest, opts: r0.opts, status: 'playing', state: newGame(r0.opts, store.seed()),
        deadline: t + TURN_MS, started_at: t, done_at: null, touched_at: t, rematch: [], next_id: null, quick_at: null,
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
    quick_at: ms(d.quick_at),
    rated: cleanRated(d.rated),
  };
}

/**
 * 메모리 Store (테스트 모드 · vitest). record 는 전적 · 실력 점수만 센다 (해피코인 없음).
 * shortRule = 서버처럼 시작 SHORT_MS 안에 끝난 판을 기록하지 않는다 (기본은 끔 — 테스트 모드의 ?short=1 이 켠다).
 * mission = 하루 미션 (테스트 모드가 기기에 저장 — 기록한 판에서 끝까지 남은 사람마다 부르고, 돌려준 값을 record.missions[사람] 에)
 */
export function memoryStore(clock: () => number = () => Date.now(), names: Record<string, string> = {},
  mission?: (user: string, stats: MissionStats) => unknown, shortRule = false): Store & { rows: Map<string, Row>; recs: Map<string, Stats>; blocks: Set<string> } {
  const rows = new Map<string, Row>();
  const recs = new Map<string, Stats>();
  /** 차단: '<누가>><누구를>' (테스트가 넣는다) */
  const blocks = new Set<string>();
  let n = 0;
  const copy = (r: Row): Row => JSON.parse(JSON.stringify(r));
  const statOf = (u: string) => recs.get(u) ?? { wins: 0, losses: 0, aiToday: 0, rating: RATING_START, rated: 0 };
  return {
    rows,
    recs,
    blocks,
    now: clock,
    seed: () => (Math.random() * 2 ** 31) >>> 0,
    async get(id) {
      const r = rows.get(id);
      return r ? copy(r) : null;
    },
    async insert(r) {
      const row: Row = { ...copy(r as Row), id: `g${++n}`, version: 0, recorded: false, rated: null };
      rows.set(row.id, row);
      return copy(row);
    },
    async save(r, version) {
      const cur = rows.get(r.id);
      if (!cur || cur.version !== version) return false;
      // recorded · rated 는 기록(record)만 바꾼다 (표의 저장도 그 칸들을 쓰지 않는다)
      rows.set(r.id, { ...copy(r), version: version + 1, recorded: cur.recorded, rated: cur.rated });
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
      const quick = r.kind === 'pvp' && r.quick_at !== null;
      // 시작하고 SHORT_MS 가 안 돼 끝난 판은 기록하지 않는다 — 서버(wall_record)는 늘 이렇고, 여기서는 shortRule 을 켰을 때만
      //   (끄면 바로 끝난 판도 기록한다: 테스트가 판마다 20초를 기다리지 않게)
      if (shortRule && res && r.started_at !== null && (r.done_at ?? clock()) - r.started_at < SHORT_MS) {
        if (quick) r.rated = { skip: 'short' };
        return { status: 'short', ...(quick ? { rated: r.rated } : {}) };
      }
      if (!r || !res || res.winner === null) {
        // 빠른 대전 판이 무승부면 까닭을 판에 적는다 (서버의 wall_record 와 같다)
        if (!quick || !res) return { status: 'none' };
        r.rated = { skip: 'draw' };
        return { status: 'none', rated: r.rated };
      }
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
      // 실력 점수: 서버의 _wall_rate 와 같은 규칙 (같은 상대 한도는 날짜를 가리지 않고 이 메모리에 있는 판으로 센다)
      let rated: Rated | undefined;
      if (quick && r.guest) {
        const w = res.winner === 0 ? r.host : r.guest;
        const l = res.winner === 0 ? r.guest : r.host;
        const both = (x: Row) => x.id !== r.id && !!x.rated?.by && [x.host, x.guest].includes(w) && [x.host, x.guest].includes(l);
        if ([...rows.values()].filter(both).length >= RATED_PAIR_DAY) rated = { skip: 'pair' };
        else {
          const sw = statOf(w), sl = statOf(l);
          const [aw, al] = ratedAfter(sw.rating, sl.rating);
          rated = { by: res.winner === 0 ? [[sw.rating, aw], [sl.rating, al]] : [[sl.rating, al], [sw.rating, aw]] };
          recs.set(w, { ...sw, rating: aw, rated: sw.rated + 1 });
          recs.set(l, { ...sl, rating: al, rated: sl.rated + 1 });
        }
        r.rated = rated;
      }
      return { status: 'done', coins: {}, ...(Object.keys(missions).length ? { missions } : {}), ...(rated ? { rated } : {}) };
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
    async quickWaiting(live, user, before) {
      return [...rows.values()]
        .filter((r) => r.quick_at !== null && r.status === 'waiting' && !r.guest && r.host !== user && r.touched_at >= live
          && (before === null || r.quick_at <= before))
        .sort((a, b) => a.quick_at! - b.quick_at! || (a.id < b.id ? -1 : 1))
        .slice(0, QUICK_CANDS)
        .map(copy);
    },
    async ratings(ids) {
      return Object.fromEntries(ids.filter((u) => recs.has(u)).map((u) => [u, recs.get(u)!.rating]));
    },
    async blockedWith(user) {
      const out: string[] = [];
      for (const b of blocks) {
        const [who, whom] = b.split('>');
        if (who === user) out.push(whom);
        else if (whom === user) out.push(who);
      }
      return out;
    },
  };
}
