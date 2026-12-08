import type { SupabaseClient } from '@supabase/supabase-js';
import type { UpgradeKey, Upgrades } from '../data/growth';
import { CHARGE_RULES, ReplayError, courseOf, verifyWhole } from '../game/replay';
import {
  applyReport,
  buyUpgrade,
  checkStart,
  emptyProfile,
  type ChargeProfile,
  type FinishResult,
  type RunMode,
  type RunReport,
} from '../game/progress';
import { LOCAL_MODE } from './local';
import { addRun, kstDay, localDay, missionView, normalizeMissions, type LocalMissions, type MissionView } from '../../../../supabase/functions/_shared/missions.ts';
import { MISSIONS, type MissionStats } from '../../../../supabase/functions/_shared/charge/missions.ts';
import { worldSupabase } from './world';

/**
 * 기록 저장 (PRD 12장): 판을 시작할 때 charge_start, 끝날 때 Edge Function charge-finish 로 입력 기록을 보낸다
 * (서버가 같은 규칙으로 다시 돌려 결과를 정한다, 183_charge_verify.sql).
 * 못 올린 결과는 기기에 보관했다가 다음에 다시 보낸다 (시아디펜스 net/pending.ts 와 같은 방식).
 * 테스트 모드(?local=1)는 같은 규칙(입력 기록을 다시 돌림 + src/game/progress.ts)으로 이 기기에만 저장한다.
 */

export class ApiError extends Error {}

/** 판 시작 답: 판 번호('' = 서버에 못 알린 판, 기록되지 않는다) · 이 판을 돌리는 강화 (서버가 판에 적은 값, 모르면 null) */
export interface RunTicket {
  run: string;
  upgrades: Upgrades | null;
}

export interface ChargeApi {
  loadProfile(): Promise<ChargeProfile>;
  /**
   * 판 시작 → 판 번호 · 강화 (서버가 거절하면 ApiError, 통신 실패면 run '' = 기록되지 않는 판).
   * day = 오늘의 길에서 코스를 만든 날짜: 서버가 그 날짜로 기록한다 (서버의 오늘과 다르면 'bad day', 088)
   * 서버 규칙 판본이 이 화면과 다르면 ApiError('old rules') (183)
   */
  start(stage: string, leader: string, mode: RunMode, day?: string): Promise<RunTicket>;
  /** 판 결과 → 새 프로필과 결과 (통신 실패면 null: 보관했다가 다시 보낸다) */
  finish(report: RunReport): Promise<{ profile: ChargeProfile; result: FinishResult } | null>;
  /** 보관해 둔 결과 다시 보내기 → 올라간 판 수 */
  resend(): Promise<number>;
  buyUpgrade(key: UpgradeKey): Promise<ChargeProfile>;
  /** 한 지역의 스테이지별 친구 기록 (079 charge_stage_tops). 테스트 모드는 빈 값. 실패하면 던진다 → 화면은 조용히 숨긴다 */
  stageTops(region: number): Promise<StageTops>;
  /** 🎯 오늘의 미션 3개 + 내 진행 (mission_today('charge'), 테스트 모드는 기기 저장). 못 읽으면 던진다 */
  missions(): Promise<MissionView>;
}

/** 한 스테이지의 최다 생존 대원: 1~3위 · 기록한 사람 수 · 내 기록 (없으면 null) */
export interface StageTop {
  top: { place: number; nickname: string; troops: number; me: boolean }[];
  total: number;
  mine: { place: number; troops: number } | null;
}
/** 스테이지 id → 기록 (기록이 없는 스테이지는 빠진다) */
export type StageTops = Record<string, StageTop>;

export function normalizeTops(v: unknown): StageTops {
  const out: StageTops = {};
  if (!v || typeof v !== 'object') return out;
  for (const [id, raw] of Object.entries(v as Record<string, unknown>)) {
    const o = (raw ?? {}) as { top?: unknown; total?: unknown; mine?: { place?: unknown; troops?: unknown } | null };
    const top = (Array.isArray(o.top) ? o.top : [])
      .map((t: { place?: unknown; nickname?: unknown; troops?: unknown; me?: unknown }) => ({
        place: Number(t?.place) || 0,
        nickname: String(t?.nickname ?? ''),
        troops: Math.max(0, Number(t?.troops) || 0),
        me: t?.me === true,
      }))
      .filter((t) => t.place >= 1 && t.place <= 3)
      .sort((a, b) => a.place - b.place);
    if (!top.length) continue;
    const m = o.mine;
    const mine = m && Number(m.place) >= 1 ? { place: Number(m.place), troops: Math.max(0, Number(m.troops) || 0) } : null;
    out[id] = { top, total: Math.max(top.length, Number(o.total) || 0), mine };
  }
  return out;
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

export function normalize(p: unknown): ChargeProfile {
  const o = (p ?? {}) as Partial<ChargeProfile>;
  const e = o.endless as ChargeProfile['endless'];
  return {
    coins: Math.max(0, Number(o.coins) || 0),
    stages: typeof o.stages === 'object' && o.stages ? { ...(o.stages as Record<string, number>) } : {},
    upgrades: typeof o.upgrades === 'object' && o.upgrades ? { ...o.upgrades } : {},
    endless: e && Number.isFinite(Number(e.meters)) ? { meters: Number(e.meters), leader: String(e.leader ?? 'rat') } : null,
  };
}

// ---------- 테스트 모드: 이 기기에만 ----------

export function createLocalApi(store: Store, key = 'sia-charge-local-v1', now: () => number = Date.now): ChargeApi {
  const misKey = `${key}:missions`;
  /** 하루 미션 (서버 _mission_add 와 같은 셈) */
  const loadMis = (): LocalMissions => {
    try {
      return localDay(JSON.parse(store.getItem(misKey) ?? 'null') as LocalMissions | null, kstDay(now()));
    } catch {
      return localDay(null, kstDay(now()));
    }
  };
  const load = () => {
    try {
      return normalize(JSON.parse(store.getItem(key) ?? 'null'));
    } catch {
      return emptyProfile();
    }
  };
  const save = (p: ChargeProfile) => store.setItem(key, JSON.stringify(p));
  let n = 0;
  /** 시작한 판 (서버의 charge_runs 처럼: 입력 기록을 같은 규칙으로 다시 돌려 결과를 정한다) */
  const runs = new Map<string, { stage: string; leader: string; mode: RunMode; day?: string; upgrades: Upgrades }>();
  return {
    async loadProfile() {
      return load();
    },
    async start(stage, leader, mode, day) {
      const p = load();
      const why = checkStart(p, stage, leader, mode);
      if (why) throw new ApiError(why);
      const run = `local-${Date.now()}-${n++}`;
      runs.set(run, { stage, leader, mode, day, upgrades: { ...p.upgrades } });
      return { run, upgrades: { ...p.upgrades } };
    },
    async finish(report) {
      const p = load();
      const t = runs.get(report.run);
      let r = report;
      let stats: MissionStats | null = null;
      if (t && typeof report.log === 'string') {
        // 서버(charge-finish)와 같이: 기록을 다시 돌린 값으로 적는다
        const course = courseOf(t.stage, t.mode, t.day ?? null);
        if (!course) throw new ApiError('bad stage');
        try {
          const v = verifyWhole(course, t.leader, t.upgrades, report.log);
          r = { ...report, time: v.time, cleared: v.cleared, troops: v.troops, kills: v.kills, progress: v.progress, meters: v.meters, bosses: v.bosses, crate: v.crate };
          stats = v.stats;
        } catch (e) {
          if (e instanceof ReplayError) throw new ApiError(e.message);
          throw e;
        }
      }
      runs.delete(report.run);
      const result = applyReport(p, r);
      save(p);
      // 하루 미션: 다시 돌린 판의 통계로만 (서버도 다시 돌려 확인한 판만 센다)
      if (stats) {
        const m = loadMis();
        result.missions = addRun(MISSIONS, m, stats).view;
        store.setItem(misKey, JSON.stringify(m));
      }
      return { profile: p, result };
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
    async stageTops() {
      return {};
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

const FN_TIMEOUT_MS = 20_000;

interface RpcAnswer {
  data: unknown;
  error: { message: string; context?: { status?: number; json?: () => Promise<unknown> } } | null;
}

export interface RpcClient {
  rpc(fn: string, args?: Record<string, unknown>): PromiseLike<RpcAnswer>;
  functions?: { invoke(name: string, opts: { body: unknown }): Promise<RpcAnswer> };
}

/** 서버가 일부러 거절한 까닭 (raise exception 글자 · charge-finish 의 4xx) — 다시 보내도 소용없다 */
const REJECTS = [
  'game closed', 'stage locked', 'leader locked', 'locked character', 'endless locked', 'not enough coins', 'max level', 'already finished', 'too early', 'too late',
  'overlap', 'no run', 'need login', 'old rules', 'after end', 'too long', 'bad ',
];
/** 거절이면 까닭, 아니면(통신 문제) null */
const rejectOf = (msg: string) => {
  const w = REJECTS.find((x) => msg.includes(x));
  return w ? (w === 'bad ' ? (msg.match(/bad \w+/)?.[0] ?? 'bad result') : w) : null;
};

export function createSupabaseApi(sb: SupabaseClient | RpcClient, uid: string, store: Store): ChargeApi {
  const pKey = `siacharge:pending:${uid}`;
  const readPending = (): RunReport[] => {
    try {
      const v = JSON.parse(store.getItem(pKey) ?? '[]');
      // 183 전에 보관한 판(입력 기록 없음)은 서버가 확인할 수 없어 버린다
      return Array.isArray(v) ? v.filter((r) => r && typeof r.run === 'string' && r.run && typeof r.log === 'string') : [];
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
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise<RpcAnswer>((_, rej) => (timer = setTimeout(() => rej(new Error('timeout')), RPC_TIMEOUT_MS)));
    let res: RpcAnswer;
    try {
      res = await Promise.race([Promise.resolve((sb as RpcClient).rpc(fn, args)), timeout]);
    } finally {
      clearTimeout(timer);
    }
    if (res.error) {
      const why = rejectOf(res.error.message);
      throw why ? new ApiError(why) : new Error(res.error.message);
    }
    return res.data;
  };
  /** 입력 기록을 charge-finish 로: 서버가 다시 돌려 결과를 정하고 기록한다 */
  const send = async (r: RunReport) => {
    const fns = (sb as RpcClient).functions;
    if (!fns) throw new Error('no functions');
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise<RpcAnswer>((_, rej) => (timer = setTimeout(() => rej(new Error('timeout')), FN_TIMEOUT_MS)));
    let res: RpcAnswer;
    try {
      res = await Promise.race([fns.invoke('charge-finish', { body: { runId: r.run, log: r.log, rules: r.rules } }), timeout]);
    } finally {
      clearTimeout(timer);
    }
    if (res.error) {
      const status = res.error.context?.status;
      let msg = res.error.message;
      try {
        const j = (await res.error.context?.json?.()) as { error?: string } | undefined;
        if (j?.error) msg = j.error;
      } catch {
        /* 그대로 */
      }
      // 401(로그인 만료)·5xx·통신 실패는 보관했다 다시 보낸다. 우리 함수가 알려 준 거절일 때만 버린다
      const why = status && status < 500 && status !== 401 ? rejectOf(msg) : null;
      throw why ? new ApiError(why) : new Error(msg);
    }
    const data = (res.data ?? {}) as { profile: unknown; result: FinishResult };
    if (!data.result) throw new Error('bad answer');
    return {
      profile: normalize(data.profile),
      result: { ...data.result, newLeaders: data.result.newLeaders ?? [], missions: normalizeMissions(MISSIONS, data.result.missions) } as FinishResult,
    };
  };
  let sending: Promise<number> | null = null;
  return {
    async loadProfile() {
      return normalize(await call('charge_profile'));
    },
    async start(stage, leader, mode, day) {
      let d: unknown;
      try {
        d = await call('charge_start', { p_stage: stage, p_leader: leader, p_mode: mode, ...(mode === 'daily' && day ? { p_day: day } : {}) });
      } catch (e) {
        if (e instanceof ApiError) throw e;
        return { run: '', upgrades: null };
      }
      return ticketOf(d);
    },
    async finish(report) {
      if (!report.run) return null;
      // 보내기 전에 먼저 보관 (보내는 도중 창이 닫혀도 남게)
      writePending([...readPending().filter((r) => r.run !== report.run), report]);
      try {
        const out = await send(report);
        writePending(readPending().filter((r) => r.run !== report.run));
        return out;
      } catch (e) {
        if (e instanceof ApiError) {
          writePending(readPending().filter((r) => r.run !== report.run));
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
            writePending(readPending().filter((x) => x.run !== r.run));
          } catch (e) {
            if (e instanceof ApiError) {
              writePending(readPending().filter((x) => x.run !== r.run));
              // 앞서 보낸 답만 못 받았던 판: 서버에는 이미 올라가 있으니 올린 것으로 센다 (프로필을 다시 읽게)
              if (e.message === 'already finished') n++;
            }
          }
        }
        return n;
      })().finally(() => (sending = null));
      return sending;
    },
    async buyUpgrade(k) {
      return normalize(await call('charge_buy_upgrade', { p_key: k }));
    },
    async stageTops(region) {
      return normalizeTops(await call('charge_stage_tops', { p_region: region }));
    },
    async missions() {
      const m = normalizeMissions(MISSIONS, await call('mission_today', { p_game: 'charge' }));
      if (!m) throw new Error('bad missions');
      return m;
    },
  };
}

/** charge_start 답 { run, upgrades, rules } → 판 시작 답 (규칙 판본이 다르면 'old rules': 새로고침해야 한다) */
export function ticketOf(d: unknown): RunTicket {
  if (typeof d === 'string') return { run: d, upgrades: null };
  const o = (d ?? {}) as { run?: unknown; upgrades?: unknown; rules?: unknown };
  if (o.rules !== undefined && Number(o.rules) !== CHARGE_RULES) throw new ApiError('old rules');
  const up = o.upgrades && typeof o.upgrades === 'object' ? (o.upgrades as Upgrades) : null;
  return { run: typeof o.run === 'string' ? o.run : '', upgrades: up };
}

let api: ChargeApi | null = null;
export async function getApi(uid: string): Promise<ChargeApi> {
  if (api) return api;
  if (LOCAL_MODE) return (api = createLocalApi(safeStore()));
  return (api = createSupabaseApi(await worldSupabase(), uid, safeStore()));
}
