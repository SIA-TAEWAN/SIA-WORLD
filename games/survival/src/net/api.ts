import type { SupabaseClient } from '@supabase/supabase-js';
import { ENDLESS, RUN_SEC, CHAR_IDS, type RunMode, type CharId } from '../data/balance';
import { CHARACTERS, CHARACTER_BY_ID, CHARACTER_PRICE, SURVIVAL_CAT_MAPS } from '../data/characters';
import { MAPS, MAP_INDEX } from '../data/maps';
import { UPGRADE_TOTAL } from '../data/upgrades';
import {
  LIMITS, applyRun, buyUpgrade, characterOpen, cleanProfile, defaultProfile, endlessOpen, hellOpen, minRealTime, rejectReason, resetUpgrades, unlockCharacter, withRecords,
  type EndlessRecord, type FinishResult, type HellRecord, type RunReport, type SurvivalProfile, type SurvivalRecord,
} from '../game/progress';
import { LocalChannel, SupaChannel, type Channel } from './channel';
import { dropPending, flushPending, keepPending, mayBeLive, type SendOutcome, type Store } from './pending';
import { worldSupabase } from './world';
import { addRun, localDay, missionView, normalizeMissions, kstDay, type LocalMissions, type MissionView } from '../../../../supabase/functions/_shared/missions.ts';
import { MISSIONS, runStats } from '../../../../supabase/functions/_shared/survival/missions.ts';

/**
 * 서버 연결. 시아서바이벌은 1인 전용이라 게임 중에는 서버와 통신하지 않는다 (PRD 1장).
 *   · 메인에 들어올 때 프로필(엽전·강화·해금·도감)을 읽고
 *   · 출전할 때 start, 판이 끝나면 finish 한 번
 *   · finish 는 보내기 전에 결과를 기기에 보관하고, 서버가 받았거나 거절하면 지운다. 통신 문제(12초 안에 답 없음 포함)면
 *     남겨 두었다가 다음 판을 시작할 때·다음 저장이 성공했을 때·다음 접속 때 다시 보낸다 (net/pending.ts)
 *   · 판 도중에 창이 닫히거나 숨으면(새로고침·탭 닫기·로그아웃·다른 앱) 그때까지의 결과를 중간 결과로 보관해 둔다 (stash).
 *     판을 하는 동안은 판 잠금(hold, navigator.locks)을 잡아 두어, 다른 탭의 다시 보내기가 아직 이어지는 판의 중간 결과를 올리지 않게 한다
 * 엽전·강화·해금·기록은 모두 서버 함수가 정한다 (supabase/migrations/038_survival.sql, 039_survival_hardening.sql, 040_survival_5min.sql, 041_survival_3min.sql, 042_survival_speed.sql, 043_survival_4min.sql, 044_survival_endless.sql, 045_survival_review.sql, 055_survival_hell.sql, 073_cat_survival.sql, 084_survival_daily.sql, 20261208070813_survival_missions.sql).
 */

/** 주소 (화면 없이 시험할 때는 없다) */
const loc = typeof location === 'undefined' ? null : location;
const params = new URLSearchParams(loc?.search ?? '');
/** 주소의 ?local=1 이면 로그인 없이 해 보는 테스트 모드 (프로필은 이 기기에만 저장). 개발 서버나 내 컴퓨터(localhost)에서만 켜진다 */
export const LOCAL_MODE =
  !!loc && params.get('local') === '1' && (import.meta.env.DEV || ['localhost', '127.0.0.1'].includes(loc.hostname));

export type { FinishResult, RunReport, SurvivalProfile } from '../game/progress';

/** 서버가 거절했을 때의 까닭 (SQL의 raise exception 글자) */
export class ApiError extends Error {}

export interface SurvivalApi {
  kind: 'supabase' | 'local';
  /** 실시간 채널 (접속 인원) */
  channel<M>(name: string, key: string): Channel<M>;
  /** 서버 시각 (ms) */
  now(): Promise<number>;
  loadProfile(): Promise<SurvivalProfile>;
  /**
   * 판 시작: 판 id. 못 받으면 null (그 판은 기록되지 않는다). skipSec: 테스트 모드에서 시작 시각을 건너뛴 판(?t=120)의 시작을 그만큼 앞당긴다.
   * mode: 무한 모드면 'endless' (그 맵을 4분 모드로 클리어하지 않았으면 — 클리어 기록도 없고 다음 맵도 안 열렸으면 — ApiError 'endless locked'),
   *       헬 모드면 'hell' (같은 조건. 안 열렸으면 ApiError 'hell locked')
   * daily: 오늘의 도전 판 (084: 서버에는 모드 'daily' 로 알린다. 4분 판이고 맵 잠금을 보지 않는다. 판 자체는 mode 'normal' 로 돈다)
   */
  start(map: string, character: CharId, skipSec?: number, mode?: RunMode, daily?: boolean): Promise<string | null>;
  /** 판 끝: 새 프로필과 결과. 통신 실패면 임시 보관하고 null, 서버가 거절했으면 ApiError */
  finish(report: RunReport): Promise<{ profile: SurvivalProfile; result: FinishResult } | null>;
  /** 임시 보관해 둔 결과를 다시 보낸다 → 올라간 판 수 (이미 보내는 중이면 그 일이 끝나기를 기다린다) */
  resend(): Promise<number>;
  /** 판 도중에 창이 닫힐 때: 그때까지의 결과를 보내지 않고 보관만 한다 (다음 접속 때 올라간다. 판이 이어져 끝나면 finish 가 덮어쓴다) */
  stash(report: RunReport): void;
  /** 판을 하는 동안 잡아 두는 잠금 (다른 탭이 이 판의 중간 결과를 올리지 않게). 돌려준 함수를 부르면 푼다 (여러 번 불러도 된다) */
  hold(run: string): () => void;
  /** 다시 보내기(resend)로 새 프로필을 받았을 때 부른다 (화면의 엽전·해금 갱신용) */
  onProfile: ((p: SurvivalProfile) => void) | null;
  /** 아래 셋은 새 프로필을 돌려준다. 안 되면 ApiError(까닭) */
  buyUpgrade(key: string): Promise<SurvivalProfile>;
  resetUpgrades(): Promise<SurvivalProfile>;
  unlockCharacter(id: CharId): Promise<SurvivalProfile>;
  /** 오늘의 미션 + 내 진행 (mission_today('survival'), 테스트 모드는 이 기기). 못 읽으면 예외 */
  missions(): Promise<MissionView>;
}

function browserStore(): Store {
  try {
    localStorage.getItem('siasurvival:probe');
    return localStorage;
  } catch {
    // 저장소를 쓸 수 없는 브라우저: 이번 접속 동안만 기억한다
    const m = new Map<string, string>();
    return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => void m.set(k, v), removeItem: (k) => void m.delete(k) };
  }
}

// ───────────────────────── 테스트 모드: 이 기기에만 저장하는 프로필 (서버와 같은 규칙, game/progress.ts) ─────────────────────────

const LOCAL_KEY = 'siasurvival:local';
/** 테스트 모드의 하루 미션 (서버 game_missions 의 오늘 줄과 같은 모양) */
const LOCAL_MISSIONS_KEY = 'siasurvival:missions';

export function createLocalApi(store: Store, now: () => number = () => Date.now()): SurvivalApi {
  interface Saved {
    profile: SurvivalProfile;
    records: Record<string, SurvivalRecord>;
    /** 무한 모드의 맵별 최고 기록 (4분 모드 기록과 따로) */
    endless: Record<string, EndlessRecord>;
    /** 진행 중인 판: id → 시작 시각 */
    runs: Record<string, number>;
    /** 진행 중인 판 가운데 무한 모드인 것 (id → true). 끝낼 때 모드는 여기서 읽는다 (서버가 판의 mode 칸을 보는 것과 같다) */
    endlessRuns: Record<string, true>;
    /** 헬 모드의 맵별 최고 기록 (4분 모드·무한 모드 기록과 따로) 과, 진행 중인 판 가운데 헬 모드인 것 */
    hell: Record<string, HellRecord>;
    hellRuns: Record<string, true>;
    /** 진행 중인 판 가운데 오늘의 도전인 것 (서버의 모드 'daily') */
    dailyRuns: Record<string, true>;
    /** 끝난 판: id → 시작 시각과 생존 시간 (겹치는 판 확인용. 서버처럼 30일 뒤에 지운다) */
    done: Record<string, { started: number; time: number }>;
    seq: number;
  }
  const read = (): Saved => {
    try {
      const d = JSON.parse(store.getItem(LOCAL_KEY) ?? 'null') as Saved | null;
      if (d) {
        const records = d.records ?? {};
        const endless = d.endless ?? {};
        const hell = d.hell ?? {};
        // 클리어한 맵·무한 모드·헬 모드 최고 기록은 기록에서 나온다
        return {
          profile: withRecords(cleanProfile(d.profile), records, endless, hell), records, endless, hell,
          runs: d.runs ?? {}, endlessRuns: d.endlessRuns ?? {}, hellRuns: d.hellRuns ?? {}, dailyRuns: d.dailyRuns ?? {}, done: d.done ?? {}, seq: Number(d.seq) || 0,
        };
      }
    } catch {
      /* 처음 상태 */
    }
    return { profile: defaultProfile(), records: {}, endless: {}, hell: {}, runs: {}, endlessRuns: {}, hellRuns: {}, dailyRuns: {}, done: {}, seq: 0 };
  };
  const write = (d: Saved) => {
    try {
      store.setItem(LOCAL_KEY, JSON.stringify(d));
    } catch {
      /* 무시 */
    }
  };
  const readMissions = (): LocalMissions => {
    let saved: LocalMissions | null = null;
    try {
      saved = JSON.parse(store.getItem(LOCAL_MISSIONS_KEY) ?? 'null') as LocalMissions | null;
    } catch {
      /* 빈 줄 */
    }
    return localDay(saved, kstDay(now()));
  };
  const writeMissions = (m: LocalMissions) => {
    try {
      store.setItem(LOCAL_MISSIONS_KEY, JSON.stringify(m));
    } catch {
      /* 무시 */
    }
  };
  const change = (fn: (p: SurvivalProfile) => SurvivalProfile): SurvivalProfile => {
    const d = read();
    try {
      d.profile = fn(d.profile);
    } catch (e) {
      throw new ApiError((e as Error).message);
    }
    write(d);
    return d.profile;
  };
  return {
    kind: 'local',
    channel: <M>(name: string, key: string) => new LocalChannel<M>(name, key),
    async now() {
      return now();
    },
    async loadProfile() {
      return read().profile;
    },
    async start(map, character, skipSec = 0, mode = 'normal', daily = false) {
      const d = read();
      // 오늘의 도전은 4분 판이고 맵 잠금을 보지 않는다. 해피코인으로 여는 캐릭터는 쓰지 않는다 (084)
      if (daily) mode = 'normal';
      if (daily && CHARACTER_BY_ID[character].unlock.kind === 'sia') throw new ApiError('bad character');
      if (!daily && !d.profile.unlockedMaps.includes(map)) throw new ApiError('map locked');
      // 서버와 같은 까닭: 해피코인으로 여는 캐릭터는 071 의 'locked character', 십이지는 'character locked'
      if (CHARACTER_BY_ID[character].unlock.kind === 'sia') {
        if (!localOpen.has(character)) throw new ApiError('locked character');
      } else if (!characterOpen(d.profile, character, [])) throw new ApiError('character locked');
      if (mode === 'endless' && !endlessOpen(d.profile, map)) throw new ApiError('endless locked');
      if (mode === 'hell' && !hellOpen(d.profile, map)) throw new ApiError('hell locked');
      // 서버(039)와 같다: 끝나지 않은 이전 판을 지우지 않는다 (겹치는 판은 finish 가 막는다).
      // 너무 오래됐거나(7일) 많이 쌓인 것(새 판까지 5개)만 치우고, 끝난 판은 30일 뒤에 지운다
      const t = now();
      const seqOf = (k: string) => Number(k.slice(6)) || 0;
      const open = Object.entries(d.runs)
        .filter(([, at]) => at >= t - LIMITS.max_age * 1000)
        .sort((a, b) => b[1] - a[1] || seqOf(b[0]) - seqOf(a[0]))
        .slice(0, LIMITS.open_runs - 1);
      const id = `local-${++d.seq}`;
      d.runs = { ...Object.fromEntries(open), [id]: t - skipSec * 1000 };
      d.endlessRuns = Object.fromEntries(open.filter(([k]) => d.endlessRuns[k]).map(([k]) => [k, true as const]));
      if (mode === 'endless') d.endlessRuns[id] = true;
      d.hellRuns = Object.fromEntries(open.filter(([k]) => d.hellRuns[k]).map(([k]) => [k, true as const]));
      if (mode === 'hell') d.hellRuns[id] = true;
      d.dailyRuns = Object.fromEntries(open.filter(([k]) => d.dailyRuns[k]).map(([k]) => [k, true as const]));
      if (daily) d.dailyRuns[id] = true;
      for (const k of Object.keys(d.done)) if (d.done[k].started < t - 30 * 86400_000) delete d.done[k];
      write(d);
      return id;
    },
    async finish(report) {
      const d = read();
      if (d.done[report.run]) throw new ApiError('already finished');
      const started = d.runs[report.run];
      if (started === undefined) throw new ApiError('no run');
      // 모드는 시작할 때 정해진 것을 쓴다 (보고에 적힌 값은 믿지 않는다)
      const daily = d.dailyRuns[report.run] === true;
      report = { ...report, mode: d.endlessRuns[report.run] ? 'endless' : d.hellRuns[report.run] ? 'hell' : 'normal' };
      const why = rejectReason(report, (now() - started) / 1000);
      if (why) throw new ApiError(why);
      // 한 번에 한 판: 이미 끝낸 다른 판과 플레이 시간이 겹치면 받지 않는다 (판 하나가 쓴 시간은 가장 빠른 배속 기준)
      const span = (time: number) => minRealTime(time) * 1000;
      for (const o of Object.values(d.done)) {
        if (o.started < started + span(report.time) && o.started + span(o.time) > started) throw new ApiError('overlap');
      }
      delete d.runs[report.run];
      delete d.endlessRuns[report.run];
      delete d.hellRuns[report.run];
      delete d.dailyRuns[report.run];
      d.done[report.run] = { started, time: report.time };
      const out = applyRun(d.profile, d.records, report, now(), d.endless, d.hell, daily);
      d.profile = out.profile;
      d.records = out.records;
      d.endless = out.endless;
      d.hell = out.hell;
      write(d);
      // 하루 미션: 서버(survival_finish)와 같이 정상 판 · 처치 수 하한 이상 · count_min_time 이상만
      let missions: MissionView | null = null;
      if (out.result.valid && !out.result.lowKills && report.time >= LIMITS.count_min_time) {
        const m = readMissions();
        missions = addRun(MISSIONS, m, runStats(report)).view;
        writeMissions(m);
      }
      return { profile: out.profile, result: { ...out.result, missions } };
    },
    async resend() {
      return 0;
    },
    // 테스트 모드는 결과를 기기에 바로 적으므로 보관할 것이 없다
    stash() {},
    hold: () => () => {},
    onProfile: null,
    async buyUpgrade(key) {
      return change((p) => buyUpgrade(p, key));
    },
    async resetUpgrades() {
      return change(resetUpgrades);
    },
    async unlockCharacter(id) {
      return change((p) => unlockCharacter(p, id));
    },
    async missions() {
      const m = readMissions();
      return missionView(MISSIONS, m.day, m.stats, m.done, m.bonus, m.coins, 0, []);
    },
  };
}

// ───────────────────────── 서버 ─────────────────────────

/** 판 잠금에 쓰는 만큼의 navigator.locks (시험에서는 가짜를 넣는다) */
export interface RunLocks {
  request(name: string, cb: () => Promise<void>): Promise<unknown>;
  query(): Promise<{ held?: { name?: string }[] }>;
}
const LOCK_PREFIX = 'siasurv-run:';

/** 이 탭의 id (sessionStorage: 새로고침해도 같고, 다른 탭과는 다르다). 못 쓰면 이번 접속 동안만 */
let tabFallback = '';
export function tabId(): string {
  const make = () => (tabFallback ||= typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID() : String(Math.random()).slice(2));
  try {
    let id = sessionStorage.getItem('siasurvival:tab');
    if (!id) sessionStorage.setItem('siasurvival:tab', (id = make()));
    return id;
  } catch {
    return make();
  }
}

export interface SupabaseApiOptions {
  /** 이 탭의 id (기본: tabId()) */
  tab?: string;
  /** 판 잠금 (기본: navigator.locks. 없는 브라우저면 null → 다른 탭의 젊은 중간 결과는 시간으로 건너뛴다) */
  locks?: RunLocks | null;
  /** 지금 시각 (ms) */
  now?: () => number;
}

function browserLocks(): RunLocks | null {
  try {
    const l = typeof navigator === 'undefined' ? null : (navigator as Navigator & { locks?: RunLocks }).locks;
    return l && typeof l.request === 'function' && typeof l.query === 'function' ? l : null;
  } catch {
    return null;
  }
}

/** 서버 함수가 낸 오류인가 (raise exception → 코드 P0001). 그 밖(연결 끊김·시간 초과)은 통신 실패로 본다 */
const rejected = (error: { code?: string; message?: string } | null) => !!error && error.code === 'P0001';

/** 서버 함수 하나를 기다리는 시간. 넘으면 통신 실패로 본다 (끝 저장은 보관해 두고 나중에 다시 보낸다) */
export const RPC_TIMEOUT_MS = 12000;

type RpcError = { code?: string; message?: string };
type RpcAnswer = { data: unknown; error: RpcError | null };
/** createSupabaseApi 가 쓰는 만큼의 서버 연결 (시험에서는 가짜를 넣는다) */
export interface RpcClient {
  rpc(fn: string, args?: Record<string, unknown>): PromiseLike<RpcAnswer> & { abortSignal?(signal: AbortSignal): PromiseLike<RpcAnswer> };
}

export function createSupabaseApi(
  sb: SupabaseClient | RpcClient, uid: string, store: Store, timeoutMs = RPC_TIMEOUT_MS, opts: SupabaseApiOptions = {},
): SurvivalApi {
  const tab = opts.tab ?? tabId();
  const locks = opts.locks === undefined ? browserLocks() : opts.locks;
  const clock = opts.now ?? (() => Date.now());
  /** 이 탭에서 지금 하고 있는 판 (잠금을 못 써도 자기 탭의 판은 건너뛴다) */
  const live = new Set<string>();
  /** 지금 어느 탭에서든 잠겨 있는 판 id. 잠금을 못 쓰거나 못 읽으면 null */
  const heldRuns = async (): Promise<Set<string> | null> => {
    if (!locks) return null;
    try {
      const q = await locks.query();
      return new Set((q.held ?? []).map((h) => h.name ?? '').filter((n) => n.startsWith(LOCK_PREFIX)).map((n) => n.slice(LOCK_PREFIX.length)));
    } catch {
      return null;
    }
  };
  /** 서버 함수를 부른다. ms 안에 답이 없으면 요청을 끊고 통신 실패(error.code 없음)로 돌려준다. 던지지 않는다 */
  const call = async (fn: string, args?: Record<string, unknown>, ms = timeoutMs): Promise<RpcAnswer> => {
    const ctrl = typeof AbortController === 'undefined' ? null : new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const late = new Promise<RpcAnswer>((resolve) => {
      timer = setTimeout(() => {
        ctrl?.abort();
        resolve({ data: null, error: { message: 'timeout' } });
      }, ms);
    });
    try {
      const q = (sb as RpcClient).rpc(fn, args);
      const asked = ctrl && q.abortSignal ? q.abortSignal(ctrl.signal) : q;
      return await Promise.race([Promise.resolve(asked), late]);
    } catch (e) {
      return { data: null, error: { message: (e as Error)?.message ?? 'network' } };
    } finally {
      clearTimeout(timer);
    }
  };
  const profileRpc = async (fn: string, args?: Record<string, unknown>): Promise<SurvivalProfile> => {
    const { data, error } = await call(fn, args);
    if (error) throw rejected(error) ? new ApiError(error.message ?? 'error') : new Error('network');
    return cleanProfile(data);
  };
  /** 지금 보내는 중인 판 (다시 보내기가 같은 판을 또 보내지 않게) */
  const sending = new Set<string>();
  let flushing: Promise<number> | null = null;
  const send = async (r: RunReport): Promise<{ outcome: SendOutcome; data?: { profile: SurvivalProfile; result: FinishResult }; why?: string }> => {
    try {
      const { data, error } = await call('survival_finish', {
        p_run: r.run, p_time: r.time, p_kills: r.kills, p_level: r.level, p_coins: r.coins, p_cleared: r.cleared,
        p_boss_kills: r.bossKills, p_cakes: r.cakes, p_codex: r.codex,
      });
      // 'too early': 판 시작 알림이 늦게 닿았을 때. 조금 뒤에 다시 보내면 통과하므로 버리지 않는다
      // 'too early' · 'need login'(로그인이 풀림)은 보관해 두고 나중에 다시 보낸다
      if (error) return rejected(error) && !/too early|need login/.test(error.message ?? '') ? { outcome: 'rejected', why: error.message } : { outcome: 'failed' };
      const d = data as { profile?: unknown; result?: Partial<FinishResult>; daily?: { day?: unknown; improved?: unknown; first?: unknown; late?: unknown } | null; missions?: unknown } | null;
      if (!d?.result) return { outcome: 'failed' };
      const res = d.result;
      const dl = d.daily;
      return {
        outcome: 'ok',
        data: {
          profile: cleanProfile(d.profile),
          result: {
            coins: Number(res.coins) || 0,
            valid: res.valid !== false,
            lowKills: res.lowKills === true,
            newRecord: res.newRecord === true,
            unlockedCharacters: (Array.isArray(res.unlockedCharacters) ? res.unlockedCharacters : []).filter((c) => CHAR_IDS.includes(c)),
            unlockedMaps: (Array.isArray(res.unlockedMaps) ? res.unlockedMaps : []).filter((m) => MAP_INDEX[m] !== undefined),
            // 084: 오늘의 도전 판이 그날 순위에 들어갔으면 (답의 맨 위 'daily' 칸. 옛 서버 답에는 없다)
            // late: 그날 1위 정산이 끝나 기록되지 않은 판 (improved · first 는 보지 않는다)
            daily: dl && typeof dl.day === 'string'
              ? dl.late === true
                ? { day: dl.day, improved: false, first: false, late: true }
                : { day: dl.day, improved: dl.improved === true, first: dl.first === true }
              : null,
            // 하루 미션 (답의 맨 위 'missions' 칸. 안 센 판 · 옛 서버 답에는 없다)
            missions: normalizeMissions(MISSIONS, d.missions),
          },
        },
      };
    } catch {
      return { outcome: 'failed' };
    }
  };
  const self: SurvivalApi = {
    kind: 'supabase',
    channel: <M>(name: string, key: string) => new SupaChannel<M>(sb as SupabaseClient, name, key),
    async now() {
      const t0 = Date.now();
      const { data, error } = await call('survival_now');
      const t1 = Date.now();
      return error || typeof data !== 'number' ? t1 : data + (t1 - t0) / 2;
    },
    loadProfile: () => profileRpc('survival_profile'),
    async start(map, character, _skipSec = 0, mode = 'normal', daily = false) {
      // 통신 문제면 한 번 더 해 본다. 두 번을 합쳐 timeoutMs(12초) 안에 답이 없으면 이 판은 기록되지 않는다
      // 4분 모드는 예전과 같은 인자로 부른다 (모드 인자는 무한 모드·헬 모드일 때만 붙인다)
      const args: Record<string, unknown> = { p_map: map, p_character: character };
      if (mode === 'endless' || mode === 'hell') args.p_mode = mode;
      // 오늘의 도전: 서버의 모드는 'daily' (084)
      if (daily) args.p_mode = 'daily';
      let why: string | undefined;
      for (let i = 0; i < 2; i++) {
        const { data, error } = await call('survival_start', args, timeoutMs / 2);
        if (error && rejected(error)) throw new ApiError(error.message ?? 'error');
        if (!error && typeof data === 'string') return data;
        why = error?.message;
      }
      console.warn('[시아서바이벌] 판 시작을 서버에 알리지 못했어요 (이 판은 기록되지 않아요)', why);
      return null;
    },
    async finish(report) {
      // 먼저 보관하고 보낸다: 보내는 도중에 창이 닫히거나 답이 오지 않아도 결과가 남는다
      keepPending(store, uid, report);
      sending.add(report.run);
      let out: Awaited<ReturnType<typeof send>>;
      try {
        out = await send(report);
      } finally {
        sending.delete(report.run);
      }
      if (out.outcome === 'ok') {
        dropPending(store, uid, report.run);
        // 통신이 되는 김에 앞서 못 올린 판도 올린다 (기다리지 않는다)
        void self.resend().catch(() => 0);
        return out.data!;
      }
      if (out.outcome === 'rejected') {
        dropPending(store, uid, report.run);
        throw new ApiError(out.why ?? 'error');
      }
      // 통신 실패: 보관해 둔 것을 다음에 다시 보낸다
      return null;
    },
    resend() {
      flushing ??= (async () => {
        const held = await heldRuns();
        return flushPending(
          store,
          uid,
          async (r) => {
            const out = await send(r);
            if (out.outcome === 'ok') self.onProfile?.(out.data!.profile);
            return out.outcome;
          },
          // 보내는 중인 판 · 이 탭에서 하고 있는 판 · 다른 탭에서 아직 이어지고 있을 수 있는 판은 건너뛴다
          (r) => sending.has(r.run) || live.has(r.run) || mayBeLive(r, tab, clock(), held),
        );
      })().finally(() => (flushing = null));
      return flushing;
    },
    stash(report) {
      if (!sending.has(report.run)) keepPending(store, uid, report, { tab, at: clock() });
    },
    hold(run) {
      live.add(run);
      let release: () => void = () => {};
      let done = false;
      if (locks) {
        try {
          void Promise.resolve(
            locks.request(LOCK_PREFIX + run, () => (done ? Promise.resolve() : new Promise<void>((r) => (release = r)))),
          ).catch(() => {});
        } catch {
          /* 잠금 없이 계속 (시간으로 건너뛴다) */
        }
      }
      return () => {
        done = true;
        live.delete(run);
        release();
      };
    },
    onProfile: null,
    buyUpgrade: (key) => profileRpc('survival_buy_upgrade', { p_key: key }),
    resetUpgrades: () => profileRpc('survival_reset_upgrades'),
    unlockCharacter: (id) => profileRpc('survival_unlock_character', { p_character: id }),
    async missions() {
      const { data, error } = await call('mission_today', { p_game: 'survival' });
      const m = error ? null : normalizeMissions(MISSIONS, data);
      if (!m) throw new Error(error?.message ?? 'bad missions');
      return m;
    },
  };
  return self;
}

let api: SurvivalApi | null = null;
export async function getApi(uid: string): Promise<SurvivalApi> {
  if (api) return api;
  const store = browserStore();
  if (LOCAL_MODE) {
    api = createLocalApi(store);
    seedLocal(store);
    return api;
  }
  return (api = createSupabaseApi(await worldSupabase(), uid, store));
}

/**
 * 테스트 모드의 프로필을 주소로 정한다 (헤드리스 확인용):
 *   ?fresh=1 처음 상태로 · ?coins=5000 엽전 · ?unlock=1 캐릭터·맵 모두 해금 · ?cleared=field,bamboo 그 맵을 4분 모드로 클리어한 것으로 (무한 모드·헬 모드가 열린다)
 */
function seedLocal(store: Store) {
  if (params.get('fresh') === '1') store.removeItem(LOCAL_KEY);
  const coins = params.get('coins');
  const all = params.get('unlock') === '1';
  const cleared = (params.get('cleared') ?? '').split(',').filter((m) => MAP_INDEX[m] !== undefined);
  if (coins === null && !all && cleared.length === 0) return;
  let d: { profile?: unknown; records?: Record<string, SurvivalRecord> } = {};
  try {
    d = JSON.parse(store.getItem(LOCAL_KEY) ?? '{}') ?? {};
  } catch {
    /* 처음 상태 */
  }
  const p = cleanProfile(d.profile);
  if (coins !== null) p.coins = Math.max(0, Math.floor(Number(coins)) || 0);
  if (all) {
    p.unlockedCharacters = CHARACTERS.map((c) => c.id);
    p.unlockedMaps = MAPS.map((m) => m.id);
  }
  const records = { ...(d.records ?? {}) };
  for (const m of cleared) records[m] = { time: RUN_SEC, kills: records[m]?.kills ?? 0, cleared: true, character: records[m]?.character ?? 'tiger', at: Date.now() };
  store.setItem(LOCAL_KEY, JSON.stringify({ ...d, profile: p, records }));
}

/**
 * 개발용 테스트 설정 (PRD 7장). 개발 서버·localhost 의 ?local=1 에서만 읽는다.
 *   ?local=1&map=field&char=tiger&upg=10&t=120   → 강화 10레벨 상태로 2분 시점부터 바로 시작
 *   seed=숫자: 같은 판 다시 보기 · mode=endless: 무한 모드 (t 는 4분을 넘겨도 된다) · mode=hell: 헬 모드
 */
export interface DevSetup {
  map: string | null;
  char: CharId | null;
  /** 강화를 몇 레벨 찍은 상태인가 (0~49). 적지 않았으면 null (저장된 강화를 쓴다) */
  upg: number | null;
  /** 시작 시각 (초) */
  t: number;
  seed: number | null;
  /** 무한 모드·헬 모드로 시작할까 */
  mode: RunMode;
  /** map 과 char 를 모두 적었으면 메뉴를 건너뛰고 바로 판을 시작한다 */
  auto: boolean;
}

/**
 * 테스트 모드(?local=1)에서 연 추가 캐릭터: 로그인이 없으니 처음부터 모두 열린 것으로 본다. &cat=0 이면 고양이가 잠긴 상태로 시작하고,
 * 고양이 열기 버튼은 서버 없이 바로 연다 (localBuy, 화면 확인용. 새로고침하면 처음 상태).
 * &cat=cond 이면 잠긴 데다 구매 조건(맵 2개 클리어)도 못 넘은 상태 (지금 1개)
 */
const localCond = params.get('cat') === 'cond';
const localOpen = new Set<string>(params.get('cat') === '0' || localCond ? [] : CHARACTERS.filter((c) => c.unlock.kind === 'sia').map((c) => c.id));
export const localOwned = (): string[] => [...localOpen];
/** 테스트 모드의 구매 조건 진행 (서버 _cat_progress_survival 흉내) */
export const localProgress = () => ({ have: localCond ? 1 : SURVIVAL_CAT_MAPS, need: SURVIVAL_CAT_MAPS });
export function localBuy(id: string): { ok: boolean; reason?: 'owned' | 'condition'; siaCoins: number; price: number; have?: number; need?: number } {
  const price = CHARACTER_PRICE[id] ?? 0;
  if (localOpen.has(id)) return { ok: false, reason: 'owned', siaCoins: 0, price };
  const p = localProgress();
  if (p.have < p.need) return { ok: false, reason: 'condition', siaCoins: 0, price, ...p };
  localOpen.add(id);
  return { ok: true, siaCoins: 0, price };
}

export function devSetup(): DevSetup | null {
  if (!LOCAL_MODE) return null;
  const map = params.get('map');
  const char = params.get('char') as CharId | null;
  const okMap = map !== null && MAP_INDEX[map] !== undefined ? map : null;
  const okChar = char !== null && CHAR_IDS.includes(char) ? char : null;
  const num = (k: string, max: number) => Math.max(0, Math.min(max, Math.floor(Number(params.get(k)) || 0)));
  const seed = params.get('seed');
  const mode: RunMode = params.get('mode') === 'endless' ? 'endless' : params.get('mode') === 'hell' ? 'hell' : 'normal';
  return {
    map: okMap,
    char: okChar,
    upg: params.get('upg') === null ? null : num('upg', UPGRADE_TOTAL),
    t: num('t', mode === 'endless' ? ENDLESS.maxSec - 60 : 660),
    mode,
    seed: seed !== null && Number.isFinite(Number(seed)) ? Number(seed) >>> 0 : null,
    auto: okMap !== null && okChar !== null,
  };
}
