import type { SupabaseClient } from '@supabase/supabase-js';
import { SHIPS, type ShipId } from '../data/ships';
import { DIFFICULTY, type Difficulty } from '../game/sim';
import { ACE_RULES, LAST_STAGE, ReplayError, RunReplay, SERVER, type RunInfo, type RunJson, type RunResult } from '../../../../supabase/functions/_shared/ace/replay.ts';
import { worldSupabase } from './world';
import { addRun, kstDay, localDay, missionView, normalizeMissions, type LocalMissions, type MissionView } from '../../../../supabase/functions/_shared/missions.ts';
import { DAILY_DIFFICULTY, DAILY_MODE, MISSIONS, dailyShip, missionStats } from '../../../../supabase/functions/_shared/ace/missions.ts';

export type { MissionView };

/**
 * 서버 약속 (121_ace.sql · 180_ace_verify.sql · ace-finish):
 *   ace_state() → { cleared, allClear, best: {easy, normal, hard}, rushBest, endlessBest, siaCoins, admin }
 *   ace_start(p_mode, p_difficulty, p_ship, p_stage) → { run, seed, rules }      씨앗은 서버가 고른다
 *   ace-finish { rules, runId, seq, log, final } → { seq, final, cleared, unlocked, gotCoin, siaCoins, best, daily, missions, result }
 *   오늘의 도전 · 하루 미션 (20261208033418_ace_daily_missions.sql):
 *     ace_daily_today() → { day, ship, best, place, total }   ace_daily_start() → { run, seed, rules, day, ship, best }
 *     (끝없는 모드 · 보통 · 그날의 기체 · 그날 모두 같은 씨앗. 해금 없이. 판 끝 답의 daily = 오늘의 도전 순위)
 *     mission_today('ace') → MissionView (판 끝 답의 missions = 이 판으로 더한 진행 · 받은 코인)
 *     기기는 스텝마다 넣은 입력 기록만 보낸다 (스테이지를 깰 때 · 4분마다 · 판 끝). 서버가 같은 시뮬레이션으로 다시 돌려
 *     점수 · 시간 · 깬 스테이지(기체 해금) · 보스 러시 완주를 센다 (_shared/ace/replay.ts). 조각 순서 · 다시 보내기는 ./chunks.ts.
 *   다시 보기 (20261225061211_ace_replay.sql — 읽기만 한다, 아무것도 남기거나 주지 않는다):
 *     ace_replay_list() → 끝까지 한 내 판 가운데 입력 기록이 남아 있는 최근 3판 [{ id, mode, difficulty, ship, firstStage, daily, rules, result, finishedAt }]
 *     ace_replay_get(p_run) → 그 한 판 + { seed, chunks: 입력 기록 조각 (순서대로) }. 남의 판 · 끝나지 않은 판은 'no run', 기록이 지워진 판은 'no log'
 * 스테이지 연습은 서버를 부르지 않는다 (해피코인 · 랭킹 없음, 개인 최고 기록은 이 기기에).
 * 테스트 모드(?local=1)는 같은 다시 돌려 보기로 이 기기에만 (createLocalApi).
 */
export class ApiError extends Error {
  constructor(message: string, readonly serverSeq?: number) {
    super(message);
  }
}

export type ServerMode = 'arcade' | 'rush' | 'endless';
export interface AceState {
  cleared: number;
  allClear: boolean;
  best: Record<Difficulty, number>;
  rushBest: number;
  endlessBest: number;
  siaCoins: number;
  admin: boolean;
}
export interface StartInfo { run: string; seed: number }
/** 오늘의 도전 시작 (기체 · 난이도는 서버가 정한 것) */
export interface DailyStart extends StartInfo { day: string; ship: ShipId; best: number | null }
/** 오늘의 도전 메뉴 카드 */
export interface DailyToday { day: string; ship: ShipId; best: number | null; place: number | null; total: number }
/** 판 끝 답의 오늘의 도전 순위 */
export interface DailyResult { day: string; best: number | null; place: number | null; total: number; improved: boolean; late: boolean }
export interface ChunkAnswer {
  seq: number;
  final: boolean;
  /** 서버에 남은 깬 스테이지 (전체) */
  cleared: number;
  /** 이 조각으로 새로 열린 기체 */
  /** 이 조각으로 새로 열린 기체 (조각 여럿이 묶여 오면 둘 이상) */
  unlocked: ShipId[];
  gotCoin: boolean;
  siaCoins: number;
  best: number;
  /** 오늘의 도전 판의 끝 조각이면 그날 순위 */
  daily: DailyResult | null;
  /** 판 끝 조각이면 이 판을 더한 오늘의 미션 (싸우는 중에 그만둔 판은 null) */
  missions: MissionView | null;
  result: RunResult | null;
}
/** 다시 볼 수 있는 지난 판 한 줄 (끝까지 한 내 판 · 입력 기록이 남아 있는 것) */
export interface ReplayRow {
  id: string;
  mode: ServerMode;
  difficulty: Difficulty;
  ship: ShipId;
  firstStage: number;
  /** 오늘의 도전 판이면 그날 'YYYY-MM-DD' */
  daily: string | null;
  /** 그 판을 한 규칙 판본 (지금 ACE_RULES 와 다르면 다시 볼 수 없다) */
  rules: number;
  /** 서버가 다시 돌려 남긴 결과 */
  result: RunResult;
  /** 끝난 때 (ISO) */
  finishedAt: string;
}
/** 지난 판 하나를 다시 돌리는 데 드는 것: 씨앗 + 입력 기록 조각 (순서대로) */
export interface ReplayRun extends ReplayRow { seed: number; chunks: string[] }
/** 다시 보기 목록에 남기는 판 수 (SQL ace_replay_list 의 limit 과 같다 — tests/replay-view.test.ts) */
export const REPLAY_KEEP = 3;
export interface AceApi {
  state(): Promise<AceState>;
  start(mode: ServerMode, difficulty: Difficulty, ship: ShipId, stage: number): Promise<StartInfo>;
  chunk(run: string, seq: number, log: string, final: boolean): Promise<ChunkAnswer>;
  dailyToday(): Promise<DailyToday>;
  dailyStart(): Promise<DailyStart>;
  missions(): Promise<MissionView>;
  /** 다시 볼 수 있는 내 지난 판 (최근 것부터, 많아야 REPLAY_KEEP). 읽기만 한다 */
  replayList(): Promise<ReplayRow[]>;
  /** 내 지난 판 하나의 설정 + 입력 기록. 남의 판 · 없는 판 · 기록이 지워진 판은 ApiError. 읽기만 한다 */
  replayGet(run: string): Promise<ReplayRun>;
}

/** 서버 _ace_const (121 · 133) 와 같다 — tests/sql.test.ts. 지금 쓰는 것은 catNeed (고양이호 조건) 뿐 */
export const LIMITS = {
  minSecPerStage: 100, scorePerStage: 900000, bossPerStage: 50000, killsPerSec: 9, killsExtra: 60,
  rushMinSec: 90, rushMaxScore: 8000000, endlessScorePerSec: 20000, endlessScoreExtra: 100000, timeSlack: 15, catNeed: 5,
};
/** 서버 _ace_verify_const (180) 와 같다 — tests/sql.test.ts */
export const VERIFY = { chunkTicks: SERVER.chunkTicks, timeSlack: SERVER.timeSlack, maxHours: 6, coinMinSec: SERVER.coinMinSec };
/** 스테이지 n 을 처음 깨면 열리는 기체 (SQL ace_finish_verified 의 목록과 같다) */
export const SHIP_BY_STAGE: ShipId[] = ['tiger', 'rabbit', 'snake', 'horse', 'sheep', 'monkey', 'rooster', 'dog', 'pig'];

// ---------- 테스트 모드 ----------
export interface Store { getItem(key: string): string | null; setItem(key: string, value: string): void }
const memory = new Map<string, string>();
export const safeStore = (): Store => {
  try {
    localStorage.setItem('__p', '1');
    localStorage.removeItem('__p');
    return localStorage;
  } catch {
    return { getItem: (k) => memory.get(k) ?? null, setItem: (k, v) => void memory.set(k, v) };
  }
};
interface LocalRun { info: RunInfo; at: number; seq: number; state: RunJson | null; day?: string }
interface LocalRow { state: AceState; runs: Record<string, LocalRun>; daily?: Record<string, number>; mis?: LocalMissions }

/** 테스트 모드의 오늘의 판 씨앗 (서버는 _daily_seed 의 md5 — 값은 달라도 그날 같은 판이면 된다) */
export function localDailySeed(day: string): number {
  let h = 0x811c9dc5;
  for (const ch of 'ace:' + day) { h ^= ch.charCodeAt(0); h = Math.imul(h, 0x01000193) >>> 0; }
  return h & 0x7fffffff;
}

/**
 * 서버(ace_finish_verified)와 같은 기록 규칙을 이 기기에서. 조각은 서버처럼 _shared/ace/replay.ts 로 다시 돌려 본다.
 * all = 관리자처럼 모두 열림 + 실제 시간 검사를 건너뜀 (테스트 모드 &all=1 · 시험 페이지)
 */
export function createLocalApi(store: Store, key = 'ace:local', now: () => number = Date.now, all = false): AceApi {
  const empty = (): LocalRow => ({ state: { cleared: 0, allClear: false, best: { easy: 0, normal: 0, hard: 0 }, rushBest: 0, endlessBest: 0, siaCoins: 100, admin: all }, runs: {} });
  const read = (): LocalRow => {
    try {
      const v = JSON.parse(store.getItem(key) ?? 'null');
      if (v?.state) return { runs: v.runs ?? {}, daily: v.daily, mis: v.mis, state: { ...empty().state, ...v.state, admin: all } };
    } catch { /* 처음부터 */ }
    return empty();
  };
  const write = (r: LocalRow) => { try { store.setItem(key, JSON.stringify(r)); } catch { /* 저장 못 해도 게임은 계속 */ } };
  let seq = 0;
  const today = () => kstDay(now());
  // 다시 보기 (테스트 모드): 받은 조각과 끝난 판을 메모리에만 둔다 — 저장소에는 쓰지 않는다 (새로 고치면 사라진다)
  const tapes = new Map<string, string[]>();
  const replays: ReplayRun[] = [];
  return {
    async replayList() { return replays.map(({ seed: _seed, chunks: _chunks, ...row }) => row); },
    async replayGet(run) {
      const r = replays.find(x => x.id === run);
      if (!r) throw new ApiError('no run');
      return { ...r, chunks: [...r.chunks] };
    },
    async state() { return read().state; },
    async dailyToday() {
      const r = read(), day = today(), best = r.daily?.[day] ?? null;
      return { day, ship: dailyShip(day), best, place: best == null ? null : 1, total: best == null ? 0 : 1 };
    },
    async dailyStart() {
      const r = read(), day = today(), ship = dailyShip(day);
      const id = `local-d-${now()}-${seq++}`, seed = localDailySeed(day);
      r.runs = { [id]: { info: { mode: DAILY_MODE, seed, ship, difficulty: DAILY_DIFFICULTY, firstStage: 1 }, at: now(), seq: 0, state: null, day } };
      write(r);
      return { run: id, seed, day, ship, best: r.daily?.[day] ?? null };
    },
    async missions() {
      const m = localDay(read().mis, today());
      return missionView(MISSIONS, m.day, m.stats, m.done, m.bonus, m.coins, 0, []);
    },
    async start(mode, difficulty, ship, stage) {
      const r = read(), s = r.state;
      if (!all && ((mode === 'rush' && !s.allClear) || (mode === 'endless' && s.cleared < 6))) throw new ApiError('locked mode');
      const u = SHIPS[ship]?.unlock;
      if (u === undefined) throw new ApiError('bad ship');
      if (!all && typeof u === 'number' && s.cleared < u) throw new ApiError('locked ship');
      if (mode === 'arcade' && (stage < 1 || stage > LAST_STAGE || (stage !== 1 && !all))) throw new ApiError('bad stage');
      const id = `local-${now()}-${seq++}`;
      const seed = Math.floor(Math.random() * 2147483647);
      r.runs = { [id]: { info: { mode, seed, ship, difficulty, firstStage: stage }, at: now(), seq: 0, state: null } };
      write(r);
      return { run: id, seed };
    },
    async chunk(run, sq, log, final) {
      const r = read(), ru = r.runs[run];
      if (!ru) throw new ApiError('no run');
      if (sq !== ru.seq) throw new ApiError('stale seq', ru.seq);
      let rp: RunReplay;
      try {
        rp = RunReplay.fromJSON(ru.info, ru.state);
        rp.feed(log);
      } catch (e) {
        if (e instanceof ReplayError) throw new ApiError('bad log');
        throw e;
      }
      if (!all && rp.ticks / 60 > (now() - ru.at) / 1000 + SERVER.timeSlack) throw new ApiError('too fast');
      const res = rp.result(), s = r.state;
      const tape = tapes.get(run) ?? [];
      tape.push(log);
      tapes.clear();
      if (!final) tapes.set(run, tape);
      else if (!res.playing && tape.length === sq + 1) {
        replays.unshift({ id: run, mode: ru.info.mode, difficulty: ru.info.difficulty, ship: ru.info.ship, firstStage: ru.info.firstStage, daily: ru.day ?? null,
          rules: ACE_RULES, result: res, finishedAt: new Date(now()).toISOString(), seed: ru.info.seed, chunks: tape });
        replays.length = Math.min(replays.length, REPLAY_KEEP);
      }
      let unlocked: ShipId[] = [];
      if (ru.info.mode === 'arcade' && res.cleared > s.cleared) { unlocked = SHIP_BY_STAGE.slice(s.cleared, res.cleared); s.cleared = res.cleared; }
      if (res.cleared >= LAST_STAGE) s.allClear = true;
      let best = 0, gotCoin = false;
      let daily: DailyResult | null = null, missions: MissionView | null = null;
      if (final) {
        delete r.runs[run];
        if (!res.playing && ru.day) {
          // 오늘의 도전: 모드 기록은 그대로, 그날 기록만 (테스트 모드는 나 혼자라 1위)
          const old = r.daily?.[ru.day];
          const improved = old == null || res.score > old;
          if (improved) r.daily = { [ru.day]: res.score };
          const b = r.daily?.[ru.day] ?? null;
          daily = { day: ru.day, best: b, place: b == null ? null : 1, total: b == null ? 0 : 1, improved, late: false };
        } else if (!res.playing) {
          if (ru.info.mode === 'arcade') best = s.best[ru.info.difficulty] = Math.max(s.best[ru.info.difficulty], res.rankScore);
          else if (ru.info.mode === 'rush' && res.done) best = s.rushBest = s.rushBest ? Math.min(s.rushBest, res.seconds) : res.seconds;
          else if (ru.info.mode === 'endless') best = s.endlessBest = Math.max(s.endlessBest, res.seconds);
        }
        if (!res.playing) {
          if (rp.ticks >= VERIFY.coinMinSec * 60) { s.siaCoins++; gotCoin = true; }
          // 하루 미션 (서버 _mission_add('ace') 와 같은 셈)
          const m = localDay(r.mis, today());
          const { gain, view } = addRun(MISSIONS, m, missionStats(res));
          r.mis = m; s.siaCoins += gain; missions = view;
        }
      } else {
        ru.seq++;
        ru.state = rp.toJSON();
      }
      write(r);
      return { seq: sq + 1, final, cleared: s.cleared, unlocked, gotCoin, siaCoins: s.siaCoins, best, daily, missions, result: res };
    },
  };
}

// ---------- 서버 ----------
const RPC_TIMEOUT_MS = 10_000;
const FN_TIMEOUT_MS = 20_000;
interface RpcAnswer { data: unknown; error: { message: string } | null }
interface FnAnswer { data: unknown; error: { message: string; context?: { status?: number; json?: () => Promise<unknown> } } | null }
export interface RpcClient {
  rpc(fn: string, args?: Record<string, unknown>): PromiseLike<RpcAnswer>;
  functions?: { invoke(fn: string, o: { body: unknown }): Promise<FnAnswer> };
}
/** 서버가 일부러 거절한 까닭 — 다시 보내도 소용없다 */
const REJECTS = ['game closed', 'locked mode', 'bad mode', 'locked ship', 'bad ship', 'locked character', 'bad character', 'bad stage', 'bad run', 'no run', 'no log',
  'too fast', 'too late', 'bad result', 'bad log', 'too long', 'bad seq', 'stale seq', 'already finished', 'old rules', 'need login'];
const rejectOf = (msg: string) => REJECTS.find((x) => msg.includes(x)) ?? null;
const n0 = (v: unknown) => (Number.isFinite(Number(v)) ? Number(v) : 0);
const withTimeout = <T,>(p: PromiseLike<T>, ms: number) => {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const t = new Promise<never>((_, rej) => (timer = setTimeout(() => rej(new Error('timeout')), ms)));
  return Promise.race([Promise.resolve(p), t]).finally(() => clearTimeout(timer));
};

const numOrNull = (v: unknown) => (v == null || !Number.isFinite(Number(v)) ? null : Number(v));
export function normalizeDaily(d: unknown): DailyResult | null {
  if (!d || typeof d !== 'object') return null;
  const o = d as Record<string, unknown>;
  if (typeof o.day !== 'string') return null;
  return { day: o.day, best: numOrNull(o.best), place: numOrNull(o.place), total: n0(o.total), improved: o.improved === true, late: o.late === true };
}
const shipOr = (v: unknown, day: string): ShipId => (typeof v === 'string' && v in SHIPS ? (v as ShipId) : dailyShip(day));

export function normalizeChunk(d: unknown): ChunkAnswer {
  const o = (d ?? {}) as Record<string, unknown>;
  return {
    daily: normalizeDaily(o.daily), missions: normalizeMissions(MISSIONS, o.missions),
    seq: n0(o.seq), final: o.final === true, cleared: n0(o.cleared), unlocked: Array.isArray(o.unlocked) ? (o.unlocked.filter((x) => typeof x === 'string') as ShipId[]) : [],
    gotCoin: o.gotCoin === true, siaCoins: n0(o.siaCoins), best: n0(o.best),
    result: o.result && typeof o.result === 'object' ? (o.result as RunResult) : null,
  };
}

const MODES_OK: readonly string[] = ['arcade', 'rush', 'endless'];
/** ace_replay_list 의 한 줄. 모양이 이상하면 null (그 줄은 목록에서 뺀다) */
export function normalizeReplayRow(d: unknown): ReplayRow | null {
  if (!d || typeof d !== 'object') return null;
  const o = d as Record<string, unknown>, res = o.result as Record<string, unknown> | null;
  if (typeof o.id !== 'string' || !o.id || typeof o.mode !== 'string' || !MODES_OK.includes(o.mode)) return null;
  if (typeof o.difficulty !== 'string' || !(o.difficulty in DIFFICULTY) || typeof o.ship !== 'string' || !(o.ship in SHIPS)) return null;
  if (!res || typeof res !== 'object' || res.mode !== o.mode || !Number.isFinite(Number(res.ticks)) || !Number.isFinite(Number(res.score))) return null;
  const first = Number(o.firstStage);
  return {
    id: o.id, mode: o.mode as ServerMode, difficulty: o.difficulty as Difficulty, ship: o.ship as ShipId,
    firstStage: Number.isInteger(first) && first >= 1 && first <= LAST_STAGE ? first : 1,
    daily: typeof o.daily === 'string' && o.daily ? o.daily : null,
    rules: n0(o.rules), result: res as unknown as RunResult, finishedAt: typeof o.finishedAt === 'string' ? o.finishedAt : '',
  };
}
/** ace_replay_get 의 답. 씨앗 · 조각이 이상하면 null */
export function normalizeReplayRun(d: unknown): ReplayRun | null {
  const row = normalizeReplayRow(d);
  if (!row) return null;
  const o = d as Record<string, unknown>, seed = Number(o.seed);
  if (o.seed == null || !Number.isInteger(seed) || seed < 0 || !Array.isArray(o.chunks) || !o.chunks.length || !o.chunks.every(c => typeof c === 'string')) return null;
  return { ...row, seed, chunks: o.chunks as string[] };
}

export function createSupabaseApi(sb: SupabaseClient | RpcClient): AceApi {
  const c = sb as RpcClient;
  const call = async (fn: string, args?: Record<string, unknown>) => {
    const res = await withTimeout(c.rpc(fn, args), RPC_TIMEOUT_MS);
    if (res.error) {
      const why = rejectOf(res.error.message);
      throw why ? new ApiError(why) : new Error(res.error.message);
    }
    return (res.data ?? {}) as Record<string, unknown>;
  };
  return {
    async state() {
      const d = await call('ace_state');
      const b = (d.best ?? {}) as Record<string, unknown>;
      return {
        cleared: n0(d.cleared), allClear: d.allClear === true, best: { easy: n0(b.easy), normal: n0(b.normal), hard: n0(b.hard) },
        rushBest: n0(d.rushBest), endlessBest: n0(d.endlessBest), siaCoins: n0(d.siaCoins), admin: d.admin === true,
      };
    },
    async start(mode, difficulty, ship, stage) {
      const d = await call('ace_start', { p_mode: mode, p_difficulty: difficulty, p_ship: ship, p_stage: stage });
      if (typeof d.run !== 'string' || !Number.isInteger(Number(d.seed))) throw new Error('no run');
      if (d.rules !== undefined && Number(d.rules) !== ACE_RULES) throw new ApiError('old rules');
      return { run: d.run, seed: Number(d.seed) };
    },
    async dailyToday() {
      const d = await call('ace_daily_today');
      const day = typeof d.day === 'string' ? d.day : kstDay(Date.now());
      return { day, ship: shipOr(d.ship, day), best: numOrNull(d.best), place: numOrNull(d.place), total: n0(d.total) };
    },
    async dailyStart() {
      const d = await call('ace_daily_start');
      if (typeof d.run !== 'string' || !Number.isInteger(Number(d.seed))) throw new Error('no run');
      if (d.rules !== undefined && Number(d.rules) !== ACE_RULES) throw new ApiError('old rules');
      const day = typeof d.day === 'string' ? d.day : kstDay(Date.now());
      return { run: d.run, seed: Number(d.seed), day, ship: shipOr(d.ship, day), best: numOrNull(d.best) };
    },
    async missions() {
      const m = normalizeMissions(MISSIONS, await call('mission_today', { p_game: 'ace' }));
      if (!m) throw new Error('bad missions');
      return m;
    },
    async replayList() {
      const d: unknown = await call('ace_replay_list');
      if (!Array.isArray(d)) throw new Error('bad list');
      return d.map(normalizeReplayRow).filter((x): x is ReplayRow => !!x).slice(0, REPLAY_KEEP);
    },
    async replayGet(run) {
      const r = normalizeReplayRun(await call('ace_replay_get', { p_run: run }));
      // 조각이 비었거나 모양이 이상한 판: 다시 볼 수 없는 판으로 (다시 물어도 같다)
      if (!r || r.id !== run) throw new ApiError('no log');
      return r;
    },
    async chunk(run, seq, log, final) {
      if (!c.functions) throw new Error('no functions');
      const res = await withTimeout(c.functions.invoke('ace-finish', { body: { rules: ACE_RULES, runId: run, seq, log, final } }), FN_TIMEOUT_MS);
      if (res.error) {
        const status = res.error.context?.status;
        let msg = res.error.message;
        let serverSeq: number | undefined;
        try {
          const j = (await res.error.context?.json?.()) as { error?: string; seq?: number } | undefined;
          if (j?.error) msg = j.error;
          if (typeof j?.seq === 'number') serverSeq = j.seq;
        } catch { /* 그대로 */ }
        // 우리 함수가 알려 준 까닭(4xx)만 거절로 본다. 401 · 게이트웨이 429 · 5xx 는 같은 조각을 다시 보낸다
        const why = status && status < 500 && status !== 401 && status !== 429 ? rejectOf(msg) : null;
        throw why ? new ApiError(why, serverSeq) : new Error(msg);
      }
      return normalizeChunk(res.data);
    },
  };
}

export async function getApi(local: boolean, all = false): Promise<AceApi> {
  return local ? createLocalApi(safeStore(), undefined, undefined, all) : createSupabaseApi(await worldSupabase());
}
