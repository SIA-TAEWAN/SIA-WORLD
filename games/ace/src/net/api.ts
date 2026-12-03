import type { SupabaseClient } from '@supabase/supabase-js';
import { SHIPS, type ShipId } from '../data/ships';
import type { Difficulty } from '../game/sim';
import { ACE_RULES, LAST_STAGE, ReplayError, RunReplay, SERVER, type RunInfo, type RunJson, type RunResult } from '../../../../supabase/functions/_shared/ace/replay.ts';
import { worldSupabase } from './world';

/**
 * 서버 약속 (121_ace.sql · 180_ace_verify.sql · ace-finish):
 *   ace_state() → { cleared, allClear, best: {easy, normal, hard}, rushBest, endlessBest, siaCoins, admin }
 *   ace_start(p_mode, p_difficulty, p_ship, p_stage) → { run, seed, rules }      씨앗은 서버가 고른다
 *   ace-finish { rules, runId, seq, log, final } → { seq, final, cleared, unlocked, gotCoin, siaCoins, best, result }
 *     기기는 스텝마다 넣은 입력 기록만 보낸다 (스테이지를 깰 때 · 4분마다 · 판 끝). 서버가 같은 시뮬레이션으로 다시 돌려
 *     점수 · 시간 · 깬 스테이지(기체 해금) · 보스 러시 완주를 센다 (_shared/ace/replay.ts). 조각 순서 · 다시 보내기는 ./chunks.ts.
 * 스테이지 연습은 서버를 부르지 않는다 (시아코인 · 랭킹 없음, 개인 최고 기록은 이 기기에).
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
  result: RunResult | null;
}
export interface AceApi {
  state(): Promise<AceState>;
  start(mode: ServerMode, difficulty: Difficulty, ship: ShipId, stage: number): Promise<StartInfo>;
  chunk(run: string, seq: number, log: string, final: boolean): Promise<ChunkAnswer>;
}

/** 서버 _ace_const (121 · 133) 와 같다 — tests/sql.test.ts. 지금 쓰는 것은 catNeed (고양이호 조건) 뿐 */
export const LIMITS = {
  minSecPerStage: 100, scorePerStage: 900000, bossPerStage: 50000, killsPerSec: 9, killsExtra: 60,
  rushMinSec: 90, rushMaxScore: 8000000, endlessScorePerSec: 20000, endlessScoreExtra: 100000, timeSlack: 15, catNeed: 5,
};
/** 서버 _ace_verify_const (180) 와 같다 — tests/sql.test.ts */
export const VERIFY = { chunkTicks: SERVER.chunkTicks, timeSlack: SERVER.timeSlack, maxHours: 6, coinMinSec: 15 };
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
interface LocalRun { info: RunInfo; at: number; seq: number; state: RunJson | null }
interface LocalRow { state: AceState; runs: Record<string, LocalRun> }

/**
 * 서버(ace_finish_verified)와 같은 기록 규칙을 이 기기에서. 조각은 서버처럼 _shared/ace/replay.ts 로 다시 돌려 본다.
 * all = 관리자처럼 모두 열림 + 실제 시간 검사를 건너뜀 (테스트 모드 &all=1 · 시험 페이지)
 */
export function createLocalApi(store: Store, key = 'ace:local', now: () => number = Date.now, all = false): AceApi {
  const empty = (): LocalRow => ({ state: { cleared: 0, allClear: false, best: { easy: 0, normal: 0, hard: 0 }, rushBest: 0, endlessBest: 0, siaCoins: 100, admin: all }, runs: {} });
  const read = (): LocalRow => {
    try {
      const v = JSON.parse(store.getItem(key) ?? 'null');
      if (v?.state) return { runs: v.runs ?? {}, state: { ...empty().state, ...v.state, admin: all } };
    } catch { /* 처음부터 */ }
    return empty();
  };
  const write = (r: LocalRow) => { try { store.setItem(key, JSON.stringify(r)); } catch { /* 저장 못 해도 게임은 계속 */ } };
  let seq = 0;
  return {
    async state() { return read().state; },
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
      let unlocked: ShipId[] = [];
      if (ru.info.mode === 'arcade' && res.cleared > s.cleared) { unlocked = SHIP_BY_STAGE.slice(s.cleared, res.cleared); s.cleared = res.cleared; }
      if (res.cleared >= LAST_STAGE) s.allClear = true;
      let best = 0, gotCoin = false;
      if (final) {
        delete r.runs[run];
        if (!res.playing) {
          if (ru.info.mode === 'arcade') best = s.best[ru.info.difficulty] = Math.max(s.best[ru.info.difficulty], res.rankScore);
          else if (ru.info.mode === 'rush' && res.done) best = s.rushBest = s.rushBest ? Math.min(s.rushBest, res.seconds) : res.seconds;
          else if (ru.info.mode === 'endless') best = s.endlessBest = Math.max(s.endlessBest, res.seconds);
          if (rp.ticks >= VERIFY.coinMinSec * 60) { s.siaCoins++; gotCoin = true; }
        }
      } else {
        ru.seq++;
        ru.state = rp.toJSON();
      }
      write(r);
      return { seq: sq + 1, final, cleared: s.cleared, unlocked, gotCoin, siaCoins: s.siaCoins, best, result: res };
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
const REJECTS = ['game closed', 'locked mode', 'bad mode', 'locked ship', 'bad ship', 'locked character', 'bad character', 'bad stage', 'bad run', 'no run',
  'too fast', 'too late', 'bad result', 'bad log', 'too long', 'bad seq', 'stale seq', 'already finished', 'old rules', 'need login'];
const rejectOf = (msg: string) => REJECTS.find((x) => msg.includes(x)) ?? null;
const n0 = (v: unknown) => (Number.isFinite(Number(v)) ? Number(v) : 0);
const withTimeout = <T,>(p: PromiseLike<T>, ms: number) => {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const t = new Promise<never>((_, rej) => (timer = setTimeout(() => rej(new Error('timeout')), ms)));
  return Promise.race([Promise.resolve(p), t]).finally(() => clearTimeout(timer));
};

export function normalizeChunk(d: unknown): ChunkAnswer {
  const o = (d ?? {}) as Record<string, unknown>;
  return {
    seq: n0(o.seq), final: o.final === true, cleared: n0(o.cleared), unlocked: Array.isArray(o.unlocked) ? (o.unlocked.filter((x) => typeof x === 'string') as ShipId[]) : [],
    gotCoin: o.gotCoin === true, siaCoins: n0(o.siaCoins), best: n0(o.best),
    result: o.result && typeof o.result === 'object' ? (o.result as RunResult) : null,
  };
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
