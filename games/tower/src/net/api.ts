import type { SupabaseClient } from '@supabase/supabase-js';
import { TOTAL_FLOORS, ZONE_SIZE, isCheckpoint } from '../data';
import { LOOK_PRICE, isLook, normalize, sameLook, type Look, type TowerData } from '../game/progress';
import { ReplayError, TOWER_RULES, verifyRun, type RunEnd, type TowerLog } from '../game/replay';
import { DEV_GOD, LOCAL_MODE } from './local';
import { addRun, kstDay, localDay, missionView, normalizeMissions, type LocalMissions, type MissionView } from '../../../../supabase/functions/_shared/missions.ts';
import { MISSIONS, floorStats } from '../../../../supabase/functions/_shared/tower/missions.ts';
import { worldSupabase } from './world';

/**
 * 서버 약속 (181_tower_verify.sql — 층마다 서버가 다시 돌려 본다):
 *   tower_state() → { look, data, bestFloor, siaCoins, lookPrice, savedAt }
 *   tower_set_look(p_look) → { look, siaCoins, paid }          ('bad look' · 'not enough sia coins')
 *   tower_begin(p_floor) → { runNo, seed, rules, data, bestFloor, siaCoins }   층 하나 시작 ('bad floor' · 'no look')
 *   Edge Function tower-finish { rules, runNo, end, log } → { bestFloor, gotCoin, siaCoins, data, run }   ('stale run' · 'bad log' · 'too fast' …)
 * 진행(data)은 기기가 보내지 않는다 — 서버가 기록을 다시 돌려 만든 것을 받는다.
 * 테스트 모드(?local=1)는 같은 규칙(verifyRun)으로 이 기기에만 (createLocalApi).
 * 기록을 통신 문제로 못 보내면 기기에 보관했다가 다시 보낸다 (다음 층은 보낸 뒤에 연다).
 */
export class ApiError extends Error {}

export interface TowerState {
  look: Look | null;
  data: TowerData;
  bestFloor: number;
  siaCoins: number;
  lookPrice: number;
}
export interface LookResult {
  look: Look;
  siaCoins: number;
  paid: boolean;
}
/** 서버가 연 한 층 판 */
export interface RunTicket {
  runNo: number;
  seed: number;
}
export interface BeginResult {
  run: RunTicket;
  data: TowerData;
  bestFloor: number;
  siaCoins: number;
}
export interface FinishResult {
  data: TowerData;
  bestFloor: number;
  gotCoin: boolean;
  siaCoins: number;
  /** 층이 끝났으면 서버가 연 다음 판 (다음 층 · 쓰러진 층 처음부터). save 면 null */
  run: RunTicket | null;
  /** 하루 미션 (층이 끝난 기록만 — save · 미션 표가 아직 없는 서버는 null) */
  missions: MissionView | null;
}
export interface TowerApi {
  state(): Promise<TowerState>;
  /** 외형 정하기 (처음은 무료, 바꾸면 해피코인 24). 거절이면 ApiError */
  setLook(look: Look): Promise<LookResult>;
  /** 층 하나 시작 (floor = 지금 층 말고 고를 때: 1층 · 체크포인트 · 다 오른 뒤 체크포인트/100층). 못 보낸 기록부터 보낸다. 거절은 ApiError, 통신 실패는 Error */
  begin(floor?: number | null): Promise<BeginResult>;
  /** 한 층 기록 보내기 → 서버가 다시 돌린 결과. 통신 실패면 null (보관해 두었다가 다시 보낸다). 거절은 ApiError */
  finish(run: RunTicket, end: RunEnd, log: TowerLog): Promise<FinishResult | null>;
  /** 못 보낸 기록 수 */
  pending(): number;
  /** 못 보낸 기록 다시 보내기 → 남은 수 */
  resend(): Promise<number>;
  /** 마지막 보내기가 'stale run' 으로 끝났는가 (다른 기기 · 탭이 새 층을 열었다) — 읽으면 지운다 */
  takeStale(): boolean;
  /** 테스트 모드: 개발용 주소 값으로 바꾼 진행을 기기 기록에 넣는다 */
  devSet?(data: TowerData): void;
  /** 오늘의 미션 + 내 진행 (mission_today('tower'), 20261207085547_puzzle_missions_cleanup.sql) */
  missions(): Promise<MissionView>;
}

export interface Store {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}
const memory = new Map<string, string>();
const memStore: Store = { getItem: (k) => memory.get(k) ?? null, setItem: (k, v) => void memory.set(k, v), removeItem: (k) => void memory.delete(k) };
export const safeStore = (): Store => {
  try {
    localStorage.setItem('__t', '1');
    localStorage.removeItem('__t');
    return localStorage;
  } catch {
    return memStore;
  }
};

/** tower_finish_verified 가 확인하는 것과 같은 규칙 (값 범위 · 층 건너뛰기). 어기면 'bad result' — 서버가 만든 진행도 이것을 지켜야 한다 */
export function checkSave(data: TowerData, cleared: number | null, best: number): string | null {
  if (JSON.stringify(data).length > 32 * 1024) return 'bad result';
  if (!(data.level >= 1 && data.level <= 99) || data.exp < 0 || data.coins < 0) return 'bad result';
  if (!(data.floor >= 1 && data.floor <= TOTAL_FLOORS)) return 'bad result';
  if (!(data.checkpoint >= 1 && data.checkpoint <= TOTAL_FLOORS - ZONE_SIZE + 1) || !(data.best >= 0 && data.best <= TOTAL_FLOORS)) return 'bad result';
  if (cleared != null && !(Number.isInteger(cleared) && cleared >= 1 && cleared <= TOTAL_FLOORS && cleared <= best + 1)) return 'bad result';
  return null;
}

/** tower_begin 이 받는 층 (서버와 같은 규칙) → 시작 진행. 못 고르는 층이면 null */
export function beginData(raw: unknown, best: number, floor: number | null): TowerData | null {
  const d = normalize(raw);
  const f = floor ?? d.floor;
  if (f === d.floor) return d;
  if (best >= TOTAL_FLOORS && isCheckpoint(f) && f <= TOTAL_FLOORS - ZONE_SIZE + 1) {
    d.floor = f;
    d.checkpoint = f;
  } else if (best >= TOTAL_FLOORS && f === TOTAL_FLOORS) {
    d.floor = TOTAL_FLOORS;
    d.checkpoint = TOTAL_FLOORS - ZONE_SIZE + 1;
  } else if (f === 1 || f === d.checkpoint) d.floor = f;
  else return null;
  return d;
}

// ---------- 테스트 모드 ----------
interface LocalRow {
  look: Look | null;
  data: unknown;
  best: number;
  siaCoins: number;
  coinFloors: number[];
  run?: { runNo: number; seed: number; data: unknown; open: boolean };
  /** 하루 미션 (서버 _mission_add 와 같은 셈 — addRun) */
  mis?: LocalMissions;
}
/** opts.god = 개발용 무적(?god=1) — 다시 돌릴 때도 무적으로. opts.now = 시험용 시계 (미션 날짜) */
export function createLocalApi(store: Store, key = 'siatower:local', opts: { god?: boolean; now?: () => number } = {}): TowerApi {
  const now = opts.now ?? Date.now;
  const read = (): LocalRow => {
    try {
      const v = JSON.parse(store.getItem(key) ?? 'null');
      if (v && typeof v === 'object')
        return { look: isLook(v.look) ? v.look : null, data: v.data ?? {}, best: Number(v.best) || 0, siaCoins: Number(v.siaCoins) || 0, coinFloors: Array.isArray(v.coinFloors) ? v.coinFloors : [], run: v.run, mis: v.mis };
    } catch {
      /* 깨진 기록은 처음부터 */
    }
    return { look: null, data: {}, best: 0, siaCoins: 100, coinFloors: [] };
  };
  const write = (r: LocalRow) => {
    try {
      store.setItem(key, JSON.stringify(r));
    } catch {
      /* 저장하지 못해도 게임은 계속 */
    }
  };
  const open = (r: LocalRow, data: TowerData): RunTicket => {
    const run = { runNo: (r.run?.runNo ?? 0) + 1, seed: Math.floor(Math.random() * 0x7fffffff) };
    r.run = { ...run, data: JSON.parse(JSON.stringify(data)), open: true };
    return run;
  };
  return {
    async state() {
      const r = read();
      write(r);
      return { look: r.look, data: normalize(r.data), bestFloor: r.best, siaCoins: r.siaCoins, lookPrice: LOOK_PRICE };
    },
    async setLook(look) {
      if (!isLook(look)) throw new ApiError('bad look');
      const r = read();
      if (!r.look || sameLook(r.look, look)) {
        r.look = look;
        write(r);
        return { look, siaCoins: r.siaCoins, paid: false };
      }
      if (r.siaCoins < LOOK_PRICE) throw new ApiError('not enough sia coins');
      r.siaCoins -= LOOK_PRICE;
      r.look = look;
      write(r);
      return { look, siaCoins: r.siaCoins, paid: true };
    },
    async begin(floor = null) {
      const r = read();
      if (!r.look) throw new ApiError('no look');
      const d = beginData(r.data, r.best, floor);
      if (!d) throw new ApiError('bad floor');
      r.data = d;
      const run = open(r, d);
      write(r);
      return { run, data: d, bestFloor: r.best, siaCoins: r.siaCoins };
    },
    async finish(run, end, log) {
      const r = read();
      if (!r.run?.open || r.run.runNo !== run.runNo) throw new ApiError('stale run');
      let v;
      try {
        v = verifyRun(r.run.data, r.run.seed, log, end, { god: opts.god });
      } catch (e) {
        if (e instanceof ReplayError) throw new ApiError('bad log');
        throw e;
      }
      let gotCoin = false;
      if (v.cleared != null) {
        r.best = Math.max(r.best, v.cleared);
        if (!r.coinFloors.includes(v.cleared)) {
          r.coinFloors.push(v.cleared);
          r.siaCoins++;
          gotCoin = true;
        }
      }
      r.data = v.data;
      const next = end === 'save' ? null : open(r, v.data);
      let missions: MissionView | null = null;
      const st = floorStats(v, end);
      if (st) {
        const m = localDay(r.mis, kstDay(now()));
        const { gain, view } = addRun(MISSIONS, m, st);
        r.mis = m;
        r.siaCoins += gain;
        missions = view;
      }
      write(r);
      return { data: v.data, bestFloor: r.best, gotCoin, siaCoins: r.siaCoins, run: next, missions };
    },
    async missions() {
      const m = localDay(read().mis, kstDay(now()));
      return missionView(MISSIONS, m.day, m.stats, m.done, m.bonus, m.coins, 0, []);
    },
    pending: () => 0,
    resend: async () => 0,
    takeStale: () => false,
    devSet(data) {
      const r = read();
      r.data = JSON.parse(JSON.stringify(data));
      r.best = Math.max(r.best, data.best);
      write(r);
    },
  };
}

// ---------- 서버 ----------
const RPC_TIMEOUT_MS = 10_000;
const FN_TIMEOUT_MS = 20_000;
interface Answer {
  data: unknown;
  error: { message: string; context?: { status?: number; json?: () => Promise<unknown> } } | null;
}
/** 시험에서 흉내 낼 수 있는 만큼만 (SupabaseClient 도 맞는다) */
export interface RpcClient {
  rpc(fn: string, args?: Record<string, unknown>): PromiseLike<Answer>;
  functions: { invoke(name: string, opts: { body: unknown }): Promise<Answer> };
}
/** 서버가 일부러 거절한 까닭 (raise exception 글자 · tower-finish 의 error) — 다시 보내도 소용없다 */
const REJECTS = ['not enough sia coins', 'bad look', 'bad floor', 'no look', 'need login', 'not allowed', 'game closed', 'stale run', 'no run', 'bad log', 'bad result', 'bad run', 'bad end', 'too fast', 'old rules'];
const rejectOf = (msg: string) => REJECTS.find((x) => msg.includes(x)) ?? null;
const withTimeout = <T>(p: PromiseLike<T>, ms: number) => {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const t = new Promise<T>((_, rej) => (timer = setTimeout(() => rej(new Error('timeout')), ms)));
  return Promise.race([Promise.resolve(p), t]).finally(() => clearTimeout(timer));
};

interface Pending {
  /** 이 기록을 가리키는 이름 (보내는 사이 같은 판의 새 기록으로 바뀌었는지 가린다) */
  id: string;
  runNo: number;
  seed: number;
  end: RunEnd;
  log: TowerLog;
}
const toRun = (v: unknown): RunTicket | null => {
  const o = v as Partial<RunTicket> | null;
  return o && Number.isSafeInteger(Number(o.runNo)) && Number(o.runNo) > 0 ? { runNo: Number(o.runNo), seed: Number(o.seed) >>> 0 } : null;
};
const toFinish = (d: unknown): FinishResult => {
  const o = (d ?? {}) as Record<string, unknown>;
  return { data: normalize(o.data), bestFloor: Number(o.bestFloor) || 0, gotCoin: !!o.gotCoin, siaCoins: Number(o.siaCoins) || 0, run: toRun(o.run), missions: normalizeMissions(MISSIONS, o.missions) };
};

export function createSupabaseApi(sb: SupabaseClient | RpcClient, uid: string, store: Store): TowerApi {
  const c = sb as unknown as RpcClient;
  const pKey = `siatower:pending2:${uid}`;
  // 예전(180 까지) 진행 저장 보관함: 이제 서버가 받지 않는다 (진행은 서버가 다시 돌려 만든다)
  try {
    store.removeItem(`siatower:pending:${uid}`);
    store.removeItem(`siatower:savedAt:${uid}`);
  } catch {
    /* 그만 */
  }
  /** 못 보낸 기록은 하나만: 한 판의 마지막 기록이 앞 기록(save)을 담고, 다음 판은 이것을 보낸 뒤에 열린다 */
  const readPending = (): Pending | null => {
    try {
      const v = JSON.parse(store.getItem(pKey) ?? 'null');
      return v && typeof v === 'object' && v.log && typeof v.runNo === 'number' ? (v as Pending) : null;
    } catch {
      return null;
    }
  };
  const writePending = (p: Pending | null) => {
    try {
      if (!p) store.removeItem(pKey);
      else store.setItem(pKey, JSON.stringify(p));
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
  const send = async (p: Pending): Promise<FinishResult> => {
    const res = await withTimeout(c.functions.invoke('tower-finish', { body: { rules: TOWER_RULES, runNo: p.runNo, end: p.end, log: p.log } }), FN_TIMEOUT_MS);
    if (res.error) {
      const status = res.error.context?.status;
      let msg = res.error.message;
      try {
        const j = (await res.error.context?.json?.()) as { error?: string } | undefined;
        if (j?.error) msg = j.error;
      } catch {
        /* 그대로 */
      }
      // 401(로그인 만료) · 5xx 는 보관했다가 다시. 우리 함수가 알려 준 까닭일 때만 거절로 본다
      const why = status && status < 500 && status !== 401 ? rejectOf(msg) : null;
      throw why ? new ApiError(why) : new Error(msg);
    }
    return toFinish(res.data);
  };
  let stale = false;
  let seq = 0;
  let flushing: Promise<FinishResult | ApiError | null> | null = null;
  /** 보관한 기록을 보낸다 → 답 (거절이면 ApiError, 통신 실패면 null — 남겨 둔다) */
  const flush = () => {
    flushing ??= (async (): Promise<FinishResult | ApiError | null> => {
      const p = readPending();
      if (!p) return null;
      try {
        const r = await send(p);
        if (readPending()?.id === p.id) writePending(null);
        return r;
      } catch (err) {
        if (!(err instanceof ApiError)) return null;
        if (err.message === 'need login') return null;
        if (err.message === 'stale run') stale = true;
        if (readPending()?.id === p.id) writePending(null);
        return err;
      }
    })().finally(() => (flushing = null));
    return flushing;
  };

  return {
    async state() {
      if (readPending()) await flush().catch(() => null);
      type St = Partial<{ look: unknown; data: unknown; bestFloor: number; siaCoins: number; lookPrice: number }>;
      const d = (await call('tower_state')) as St;
      const serverBest = Math.max(0, Number(d?.bestFloor) || 0);
      const data = normalize(d?.data ?? {});
      if (data.best < serverBest) data.best = serverBest;
      return { look: isLook(d?.look) ? d.look : null, data, bestFloor: serverBest, siaCoins: Number(d?.siaCoins) || 0, lookPrice: Number(d?.lookPrice) || LOOK_PRICE };
    },
    async setLook(look) {
      const d = (await call('tower_set_look', { p_look: look })) as Partial<LookResult>;
      return { look: isLook(d?.look) ? d.look : look, siaCoins: Number(d?.siaCoins) || 0, paid: !!d?.paid };
    },
    async begin(floor = null) {
      // 못 보낸 기록이 있으면 먼저 (새 판을 열면 그 판의 기록은 받지 않는다)
      if (readPending()) {
        if (flushing) await flushing.catch(() => null);
        await flush().catch(() => null);
        if (readPending()) throw new Error('pending');
      }
      const d = (await call('tower_begin', { p_floor: floor })) as Record<string, unknown>;
      // 배포 전부터 열려 있던 탭: 옛 규칙으로 한 층을 다 하고 나서야 거절되지 않게, 여는 자리에서 알린다
      if (d.rules != null && Number(d.rules) !== TOWER_RULES) throw new ApiError('old rules');
      const run = toRun(d);
      if (!run) throw new Error('bad begin');
      return { run, data: normalize(d.data), bestFloor: Number(d.bestFloor) || 0, siaCoins: Number(d.siaCoins) || 0 };
    },
    async finish(run, end, log) {
      if (flushing) await flushing.catch(() => null);
      const prev = readPending();
      // 같은 판의 앞 기록(save)은 이 기록이 담는다. 다른 판의 못 보낸 기록이 남았으면 그것부터
      if (prev && prev.runNo !== run.runNo) {
        const r = await flush().catch(() => null);
        if (readPending()) return null;
        if (r instanceof ApiError && r.message !== 'stale run') throw r;
      }
      writePending({ id: `${Date.now().toString(36)}-${seq++}`, runNo: run.runNo, seed: run.seed, end, log });
      const r = await flush();
      if (r instanceof ApiError) throw r;
      return r;
    },
    async missions() {
      const m = normalizeMissions(MISSIONS, await call('mission_today', { p_game: 'tower' }));
      if (!m) throw new Error('bad missions');
      return m;
    },
    pending: () => (readPending() ? 1 : 0),
    async resend() {
      await flush().catch(() => null);
      return readPending() ? 1 : 0;
    },
    takeStale() {
      const s = stale;
      stale = false;
      return s;
    },
  };
}

let api: TowerApi | null = null;
/** uid = 로그인한 사람 (테스트 모드는 'local') */
export async function getApi(uid: string): Promise<TowerApi> {
  if (api) return api;
  if (LOCAL_MODE) return (api = createLocalApi(safeStore(), undefined, { god: DEV_GOD }));
  return (api = createSupabaseApi(await worldSupabase(), uid, safeStore()));
}
