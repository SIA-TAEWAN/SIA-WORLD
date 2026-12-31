import type { SupabaseClient } from '@supabase/supabase-js';
import { EXTRA_HERO_IDS, isExtraHero, verifyRunStats, VerifyError, type HeroId, type RunResult, type RunSnapshot, type ShotInput, type UpgradeKey } from '../sim';
import {
  applyResult,
  buyUpgrade,
  checkStart,
  emptyProfile,
  levelUp,
  normalize,
  snapshotOf,
  CAT_PRICE,
  catProgress,
  type UnlockAnswer,
  type FingerProfile,
  type FinishResult,
} from '../game/progress';
import { checkDaily, dailySnapshot, type DailyChallenge } from '../game/daily';
import { DEV_CAT_COND, DEV_CAT_LOCKED, LOCAL_MODE } from './local';
import { worldSupabase } from './world';
import { addRun, kstDay, localDay, missionView, normalizeMissions, type LocalMissions, type MissionView } from '../../../../supabase/functions/_shared/missions.ts';
import { MISSIONS, type MissionStats } from '../../../../supabase/functions/_shared/finger/missions.ts';

/**
 * 기록 저장 (PRD "서버와 검증"): 판을 시작할 때 finger_start, 끝나면 조작 목록만 Edge Function finger-finish 로 보낸다.
 * 서버가 같은 시뮬레이션으로 다시 돌려 결과를 계산하고 finger_finish_verified 로 저장한다.
 * 못 보낸 결과는 기기에 5판까지 보관했다가 다음에 다시 보낸다 (돌격대 net/api.ts 와 같은 방식).
 * 테스트 모드(?local=1)는 같은 규칙(src/game/progress.ts + verifyRun)으로 이 기기에만 저장한다.
 */

export class ApiError extends Error {}

/** 판 하나의 보고: 판 번호와 조작 목록뿐 (결과 값은 서버가 계산한다) */
export interface RunReport {
  /** finger_start 가 준 판 번호 (기록되지 않는 판은 '') */
  run: string;
  stage: string;
  inputs: ShotInput[];
  /** 판을 둔 화면의 규칙 판 번호 (FINGER_RULES). 예전에 보관한 판은 없음 → 서버가 'old rules' 로 거절 */
  rules?: number;
}

export interface FinishAnswer {
  profile: FingerProfile;
  result: FinishResult;
  /** 서버가 다시 돌린 결과 (테스트 모드는 기기에서 다시 돌린 결과) */
  replay: RunResult | null;
}

/** 스테이지 하나의 최소 턴 기록: 내 기록(없으면 null)과 모두 가운데 1등 (080 finger_stage_bests) */
export interface StageBest {
  mine: number | null;
  top: number;
  /** 1등의 닉네임 */
  name: string;
  /** 1등이 나인지 */
  me: boolean;
}
export type StageBests = Record<string, StageBest>;

/** finger_stage_bests 의 줄 → 스테이지 id 로 찾는 표 (모양이 다른 줄은 버린다) */
export function bestsOf(rows: unknown): StageBests {
  const out: StageBests = {};
  if (!Array.isArray(rows)) return out;
  for (const r of rows as Record<string, unknown>[]) {
    const top = Number(r?.top_turns);
    if (!r || typeof r.stage_id !== 'string' || !Number.isFinite(top) || top <= 0) continue;
    const mine = r.my_turns == null ? null : Number(r.my_turns);
    out[r.stage_id] = { mine: mine != null && Number.isFinite(mine) && mine > 0 ? mine : null, top, name: String(r.top_nickname ?? ''), me: r.top_is_me === true };
  }
  return out;
}

export interface FingerApi {
  /** 스테이지별 내 최소 턴 · 1등 (서버만. 테스트 모드는 빈 표, 실패하면 던진다 — 화면은 조용히 숨긴다) */
  stageBests(): Promise<StageBests>;
  loadProfile(): Promise<FingerProfile>;
  /** 판 시작 → 판 번호 (서버가 거절하면 ApiError, 통신 실패면 '' = 기록되지 않는 판) */
  start(stage: string, party: HeroId[], mode?: 'normal' | 'tower'): Promise<string>;
  /** 오늘의 도전 판 시작 (086 finger_daily_start) → 판 번호. 날짜가 바뀌었으면 ApiError('bad day'), 통신 실패면 '' */
  startDaily(c: DailyChallenge): Promise<string>;
  /** 판 결과 → 새 프로필과 결과 (통신 실패면 null: 보관했다가 다시 보낸다) */
  finish(report: RunReport): Promise<FinishAnswer | null>;
  /** 보관해 둔 결과 다시 보내기 → 올라간 판 수 */
  resend(): Promise<number>;
  buyUpgrade(key: UpgradeKey): Promise<FingerProfile>;
  levelUp(hero: HeroId): Promise<FingerProfile>;
  /** 추가 대원(고양이)을 해피코인으로 열기 — 시아핑거에서만 열린다 (071 buy_character(game, id)). 성공·이미 연 경우면 새 프로필도 */
  unlock(hero: HeroId): Promise<{ answer: UnlockAnswer; profile: FingerProfile | null }>;
  /** 🎯 오늘의 미션 3개 + 내 진행 (mission_today('finger'), 테스트 모드는 기기 저장). 못 읽으면 던진다 */
  missions(): Promise<MissionView>;
}

export interface Store {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

const memory = new Map<string, string>();
const memStore: Store = { getItem: (k) => memory.get(k) ?? null, setItem: (k, v) => void memory.set(k, v), removeItem: (k) => void memory.delete(k) };
const safeStore = (): Store => {
  try {
    localStorage.setItem('__t', '1');
    localStorage.removeItem('__t');
    return localStorage;
  } catch {
    return memStore;
  }
};

// ---------- 테스트 모드: 이 기기에만 ----------

/** owned = 테스트 모드에서 연 것으로 볼 추가 대원 (기본: 모두. ?local=1&cat=0 이면 없음) */
export function createLocalApi(
  store: Store,
  key = 'siafinger:profile:local',
  ownedAtStart: readonly HeroId[] = EXTRA_HERO_IDS,
  catReadyAs?: boolean,
  now: () => number = Date.now,
): FingerApi {
  const misKey = `${key}:missions`;
  /** 하루 미션 (서버 _mission_add 와 같은 셈) */
  const loadMis = (): LocalMissions => {
    try {
      return localDay(JSON.parse(store.getItem(misKey) ?? 'null') as LocalMissions | null, kstDay(now()));
    } catch {
      return localDay(null, kstDay(now()));
    }
  };
  const addMis = (stats: MissionStats) => {
    const m = loadMis();
    const v = addRun(MISSIONS, m, stats).view;
    store.setItem(misKey, JSON.stringify(m));
    return v;
  };
  // 테스트 모드의 '연 대원' (서버 없이 흉내: 열기 버튼을 누르면 바로 열린다. 새로고침하면 ?cat= 대로 처음부터)
  const owned: HeroId[] = [...ownedAtStart];
  const load = () => {
    let p: FingerProfile;
    try {
      p = normalize(JSON.parse(store.getItem(key) ?? 'null'));
    } catch {
      p = emptyProfile();
    }
    p.owned = [...owned];
    // 구매 조건: 지정하지 않으면 실제 기록(3-5 클리어)으로 본다
    if (catReadyAs !== undefined) p.catReady = catReadyAs;
    return p;
  };
  const save = (p: FingerProfile) => store.setItem(key, JSON.stringify(p));
  /** 판 번호 → 시작 때 스냅숏 (서버의 finger_runs 대신) */
  const runs = new Map<string, RunSnapshot>();
  /** 오늘의 도전 판 번호 → 날짜 (엽전·별을 주지 않는다) */
  const dailyRuns = new Map<string, string>();
  let n = 0;
  return {
    async stageBests() {
      return {};
    },
    async loadProfile() {
      return load();
    },
    async start(stage, party, mode = 'normal') {
      const p = load();
      const why = checkStart(p, stage, party, mode);
      if (why) throw new ApiError(why);
      const id = `local-${Date.now()}-${n++}`;
      runs.set(id, snapshotOf(p, stage, party, mode));
      return id;
    },
    async startDaily(c) {
      const why = checkDaily(c);
      if (why) throw new ApiError(why);
      const id = `local-${Date.now()}-${n++}`;
      runs.set(id, dailySnapshot(c));
      dailyRuns.set(id, c.day);
      return id;
    },
    async finish(report) {
      const snap = runs.get(report.run);
      if (!snap) throw new ApiError('no run');
      runs.delete(report.run);
      let replay: RunResult;
      let stats: MissionStats;
      try {
        ({ result: replay, stats } = verifyRunStats(snap, report.inputs));
      } catch (e) {
        if (e instanceof VerifyError) throw new ApiError(e.message);
        throw e;
      }
      const p = load();
      const day = dailyRuns.get(report.run);
      if (day !== undefined) {
        // 오늘의 도전: 서버(086)처럼 엽전·별·기록은 그대로. 테스트 모드에는 순위가 없다
        dailyRuns.delete(report.run);
        const missions = addMis(stats);
        return { profile: p, result: { coins: 0, stars: replay.stars, floors: 0, first: false, best: false, siaCoin: false, newHeroes: [], daily: { day, recorded: false }, missions }, replay };
      }
      const result = applyResult(p, snap.stage, replay, snap.upgrades);
      save(p);
      // 하루 미션: 다시 돌린 판의 통계로 (서버와 같은 셈)
      result.missions = addMis(stats);
      return { profile: p, result, replay };
    },
    async resend() {
      return 0;
    },
    async buyUpgrade(k) {
      const p = load();
      const why = buyUpgrade(p, k);
      if (why) throw new ApiError(why);
      save(p);
      return p;
    },
    async levelUp(id) {
      const p = load();
      const why = levelUp(p, id);
      if (why) throw new ApiError(why);
      save(p);
      return p;
    },
    async unlock(id) {
      if (!isExtraHero(id)) return { answer: { ok: false, reason: 'error' }, profile: null };
      if (owned.includes(id)) return { answer: { ok: false, reason: 'owned', price: CAT_PRICE }, profile: load() };
      const prog = catProgress(load());
      if (prog.have < prog.need) return { answer: { ok: false, reason: 'condition', price: CAT_PRICE, ...prog }, profile: load() };
      owned.push(id);
      return { answer: { ok: true, price: CAT_PRICE }, profile: load() };
    },
    async missions() {
      const m = loadMis();
      return missionView(MISSIONS, m.day, m.stats, m.done, m.bonus, m.coins, 0, []);
    },
  };
}

// ---------- 서버 ----------

const PENDING_MAX = 5;
const RPC_TIMEOUT_MS = 10_000;
const FN_TIMEOUT_MS = 15_000;

interface Answer {
  data: unknown;
  error: { message: string; context?: { status?: number; json?: () => Promise<unknown> } } | null;
}

/** 테스트에서 흉내 낼 수 있는 만큼만 (SupabaseClient 도 맞는다) */
export interface ServerClient {
  rpc(fn: string, args?: Record<string, unknown>): PromiseLike<Answer>;
  functions: { invoke(name: string, opts: { body: unknown }): Promise<Answer> };
}

/** 서버가 일부러 거절한 까닭 (raise exception · Edge Function error 글자) — 다시 보내도 소용없다 */
const REJECTS = [
  'game closed', 'stage locked', 'tower locked', 'hero locked', 'locked character', 'not enough coins', 'max level', 'already finished', 'too early', 'too late', 'overlap', 'no run', 'need login', 'old rules',
  'extra inputs', 'too many turns', 'bad ',
];
/** 거절이면 까닭, 아니면(통신 문제) null */
export const rejectOf = (msg: string) => {
  const w = REJECTS.find((x) => msg.includes(x));
  return w ? (w === 'bad ' ? (msg.match(/bad \w+/)?.[0] ?? 'bad result') : w) : null;
};

const withTimeout = <T>(p: PromiseLike<T>, ms: number) =>
  Promise.race([Promise.resolve(p), new Promise<T>((_, rej) => setTimeout(() => rej(new Error('timeout')), ms))]);

export function createSupabaseApi(sb: SupabaseClient | ServerClient, uid: string, store: Store): FingerApi {
  const c = sb as unknown as ServerClient;
  const pKey = `siafinger:pending:${uid}`;
  const readPending = (): RunReport[] => {
    try {
      const v = JSON.parse(store.getItem(pKey) ?? '[]');
      return Array.isArray(v) ? v.filter((r) => r && typeof r.run === 'string' && r.run && Array.isArray(r.inputs)) : [];
    } catch {
      return [];
    }
  };
  const writePending = (list: RunReport[]) => {
    try {
      if (!list.length) store.removeItem(pKey);
      else store.setItem(pKey, JSON.stringify(list.slice(-PENDING_MAX)));
    } catch {
      /* 보관하지 못해도 게임은 계속 */
    }
  };
  const call = async (fn: string, args?: Record<string, unknown>) => {
    const res = await withTimeout(c.rpc(fn, args), RPC_TIMEOUT_MS);
    if (res.error) {
      const why = rejectOf(res.error.message);
      throw why ? new ApiError(why) : new Error(res.error.message);
    }
    return res.data;
  };
  /** finger-finish 호출. 서버가 답한 거절(4xx)은 ApiError, 통신 실패·서버 오류는 Error */
  const send = async (r: RunReport): Promise<FinishAnswer> => {
    const res = await withTimeout(c.functions.invoke('finger-finish', { body: { runId: r.run, inputs: r.inputs, rules: r.rules ?? 0 } }), FN_TIMEOUT_MS);
    if (res.error) {
      const status = res.error.context?.status;
      let msg = res.error.message;
      try {
        const j = (await res.error.context?.json?.()) as { error?: string } | undefined;
        if (j?.error) msg = j.error;
      } catch {
        /* 그대로 */
      }
      // 401(로그인 만료)은 보관해 두고 다시 보낸다
      const why = status && status < 500 && status !== 401 ? rejectOf(msg) : null;
      throw why ? new ApiError(why) : new Error(msg);
    }
    const data = res.data as { profile: unknown; result: FinishResult; replay?: RunResult };
    return {
      profile: normalize(data.profile),
      result: { ...data.result, newHeroes: data.result.newHeroes ?? [], missions: normalizeMissions(MISSIONS, data.result.missions) },
      replay: data.replay ?? null,
    };
  };
  const drop = (run: string) => writePending(readPending().filter((x) => x.run !== run));
  let sending: Promise<number> | null = null;
  return {
    async unlock(id) {
      let answer: UnlockAnswer;
      try {
        const res = await withTimeout(c.rpc('buy_character', { p_game: 'finger', p_id: id }), RPC_TIMEOUT_MS);
        if (res.error) answer = { ok: false, reason: /need login|permission denied|JWT/i.test(res.error.message) ? 'login' : 'error' };
        else answer = (res.data as UnlockAnswer) ?? { ok: false, reason: 'error' };
      } catch {
        answer = { ok: false, reason: 'error' };
      }
      // 시간 초과 · 통신 끊김('error'): 서버에서는 샀을 수 있으니 프로필을 다시 읽어 본다 (buy_character 는 이미 샀으면 owned 라 두 번 빠지지 않는다)
      const unsure = !answer.ok && answer.reason === 'error';
      // 조건 미달이면 진행(스테이지 기록)을 다시 받아 안내를 고친다
      if (!answer.ok && answer.reason !== 'owned' && answer.reason !== 'condition' && !unsure) return { answer, profile: null };
      const profile = await call('finger_profile').then(normalize).catch(() => null);
      if (unsure && profile && (profile.owned ?? []).includes(id)) answer = { ok: false, reason: 'owned', price: CAT_PRICE };
      return { answer, profile };
    },
    async stageBests() {
      return bestsOf(await call('finger_stage_bests'));
    },
    async loadProfile() {
      return normalize(await call('finger_profile'));
    },
    async start(stage, party, mode = 'normal') {
      try {
        return String(await call('finger_start', { p_stage: mode === 'tower' ? 'tower' : stage, p_party: party, p_mode: mode }));
      } catch (e) {
        if (e instanceof ApiError) throw e;
        return '';
      }
    },
    async startDaily(c) {
      try {
        return String(await call('finger_daily_start', { p_stage: c.stage, p_party: c.party, p_day: c.day }));
      } catch (e) {
        if (e instanceof ApiError) throw e;
        return '';
      }
    },
    async finish(report) {
      if (!report.run) return null;
      // 보내기 전에 먼저 보관 (보내는 도중 창이 닫혀도 남게)
      writePending([...readPending().filter((r) => r.run !== report.run), report]);
      try {
        const out = await send(report);
        drop(report.run);
        return out;
      } catch (e) {
        if (e instanceof ApiError) {
          // 로그인이 풀렸으면 보관한 채로 둔다 (다시 로그인한 뒤 보낸다)
          if (e.message !== 'need login') drop(report.run);
          throw e;
        }
        return null;
      }
    },
    resend() {
      sending ??= (async () => {
        let n = 0;
        for (const r of readPending()) {
          try {
            await send(r);
            n++;
            drop(r.run);
          } catch (e) {
            if (e instanceof ApiError && e.message === 'need login') break;
            if (e instanceof ApiError) drop(r.run);
          }
        }
        return n;
      })().finally(() => (sending = null));
      return sending;
    },
    async buyUpgrade(k) {
      return normalize(await call('finger_buy_upgrade', { p_key: k }));
    },
    async levelUp(id) {
      return normalize(await call('finger_level_up', { p_hero: id }));
    },
    async missions() {
      const m = normalizeMissions(MISSIONS, await call('mission_today', { p_game: 'finger' }));
      if (!m) throw new Error('bad missions');
      return m;
    },
  };
}

let api: FingerApi | null = null;
export async function getApi(uid: string): Promise<FingerApi> {
  if (api) return api;
  if (LOCAL_MODE) return (api = createLocalApi(safeStore(), undefined, DEV_CAT_LOCKED ? [] : EXTRA_HERO_IDS, DEV_CAT_LOCKED ? !DEV_CAT_COND : undefined));
  return (api = createSupabaseApi(await worldSupabase(), uid, safeStore()));
}
