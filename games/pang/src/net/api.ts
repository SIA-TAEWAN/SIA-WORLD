import type { SupabaseClient } from '@supabase/supabase-js';
import { LEVELS } from '../../../../supabase/functions/_shared/pang/levels.ts';
import { PANG_RULES, VerifyError, verifyRun } from '../../../../supabase/functions/_shared/pang/verify.ts';
import { THEME_IDS, THEME_PRICE } from '../ui/theme-data.js';
import { pendingBox, type PendingRun } from './pending';
import { worldSupabase } from './world';
import { addRun, kstDay, localDay, missionView, normalizeMissions, type LocalMissions, type MissionView } from '../../../../supabase/functions/_shared/missions.ts';
import { MISSIONS, runStats, type PlayStats } from '../../../../supabase/functions/_shared/pang/missions.ts';

export type { MissionView };

/**
 * 서버 약속 (PRD 'SIA-WORLD 연동', 111_pang.sql · 179_pang_verify.sql) — 이것만 부른다:
 *   pang_state() → { stars: {스테이지: 별}, best: {스테이지: 최고 점수}, siaCoins, lives, nextLife, admin }
 *   pang_start(p_stage, p_try) → { run, seed, lives, nextLife }           ('locked stage' · 'bad stage' · 'no lives') — 판 시드는 서버가 고른다
 *   Edge Function pang-finish { rules, runId, log, won, score } → { stars, best, gotCoin, siaCoins, lives, nextLife, lifeBack, won, score, match }
 *     서버가 같은 엔진(supabase/functions/_shared/pang)으로 시드부터 바꾸기 기록(log)을 끝까지 다시 돌린 결과만 기록한다.
 *     퍼즐 주간리그 판(puzzle_league_start 가 만든 판)도 같은 함수 → 결과에 league: {...} 가 더 붙는다 (net/league.ts)
 *     거절 ('bad run' · 'too fast' · 'bad score' · 'bad log' · 'bad move' · 'not over' · 'after end' · 'old rules' …)은 다시 보내지 않는다.
 *   pang_themes() · pang_buy_theme(p_theme) · pang_set_theme(p_theme) (130_pang_themes.sql) → 테마 (꾸미기)
 *   mission_today('pang') → 오늘의 미션 + 내 진행 (20261207085547_puzzle_missions_cleanup.sql). 진행은 pang-finish 답의 missions
 *     (판 수 · 깬 판 · 별 · 처음 깬 스테이지는 서버 기록, 강화 정령 · 구슬 · 장애물 · 콤보는 서버가 다시 돌리며 센 값)
 * 시즌2(144_pang_season2.sql): 101~200판, 100판을 깨야 101판이 열린다 (판은 차례대로).
 * 목숨(113_pang_lives.sql): 최대 5개, 판 시작마다 1개, 처음 깬 스테이지면 1개 돌려받음, 20분마다 1개 참. 관리자는 줄지 않고 모든 판이 열린다.
 * 별은 서버가 점수와 스테이지 별 기준(_pang_stages = supabase/functions/_shared/pang/levels.json 의 stars)으로 다시 계산한다.
 * 테스트 모드(?local=1)는 같은 규칙으로 이 기기에만 (createLocalApi).
 */
export class ApiError extends Error {}

export interface PangState {
  stars: Record<string, number>;
  best: Record<string, number>;
  siaCoins: number;
  /** 지금 목숨 (관리자는 줄지 않는다) */
  lives: number;
  /** 다음 목숨이 찰 때까지 초 (다 찼으면 0) */
  nextLife: number;
  admin: boolean;
}
export interface StartResult {
  run: string;
  /** 서버가 고른 판 시드 (E.createGame(L, seed)) */
  seed: number;
  lives: number;
  nextLife: number;
}
export interface FinishResult {
  stars: number;
  best: number;
  gotCoin: boolean;
  siaCoins: number;
  lives: number;
  nextLife: number;
  /** 처음 깬 스테이지라 목숨 1개를 돌려받았는지 */
  lifeBack: boolean;
  /** 서버가 다시 돌린 결과가 기기 결과와 같은지 (다르면 서버 결과로 기록됐다) */
  match: boolean;
  /** 퍼즐 주간리그 판이면 리그 기록 { recorded, score, place, total, late, … } (별 · 최고 · 목숨 · 해피코인은 그대로) */
  league?: Record<string, unknown> | null;
  /** 도전장 판이면 도전장 결과 (shared/duel.js · 20261210091849_duel.sql) */
  duel?: Record<string, unknown> | null;
  /** 하루 미션 진행 (이 판을 센 뒤) */
  missions?: MissionView | null;
}
/** 판 끝에 보내는 것: 성공한 바꾸기 순서 [줄, 칸, 줄, 칸] + 기기가 본 결과 (서버는 기록을 다시 돌려 정한다) */
export interface RunReport {
  log: number[][];
  won: boolean;
  score: number;
}
/** 테마: 산 것 · 지금 쓰는 것 ('basic' 은 누구나) */
export interface ThemeInfo { owned: string[]; current: string; price: number; siaCoins: number }
export interface BuyThemeResult extends ThemeInfo { ok: boolean; reason?: 'owned' | 'coin' }
export interface PangApi {
  state(): Promise<PangState>;
  /** 판 시작 → 판 번호 (결과를 보낼 때 쓴다) · 목숨 1개를 쓴다 */
  start(stage: number): Promise<StartResult>;
  /** 판 끝. 멈춤에서 나간 판은 보내지 않는다 (해피코인도 없다) */
  finish(run: string, stage: number, report: RunReport): Promise<FinishResult>;
  /** 지난번에 못 보내고 기기에 남은 결과를 다시 보낸다 → 서버가 받은 수 (시작할 때 상태를 읽기 전에) */
  flush?(): Promise<number>;
  themes(): Promise<ThemeInfo>;
  buyTheme(id: string): Promise<BuyThemeResult>;
  /** 산 테마로 바꾸기 → 지금 테마 */
  setTheme(id: string): Promise<string>;
  /** 오늘의 미션 + 내 진행 */
  missions(): Promise<MissionView>;
}

/** 서버와 같은 별 계산 (이기면 1개, 점수가 기준을 넘으면 2·3개) */
export function starsFor(stage: number, won: boolean, score: number): number {
  if (!won) return 0;
  const s = LEVELS[stage - 1]?.stars ?? [Infinity, Infinity];
  return score >= s[1] ? 3 : score >= s[0] ? 2 : 1;
}
/** 서버가 확인하는 것과 같은 한계 (111_pang.sql 의 _pang_const 와 같이 고친다 — tests/sql.test.ts) */
export const LIMITS = { maxScore: 3_000_000, secPerSwap: 0.35, extraSwaps: 40 };
/** 목숨 (113_pang_lives.sql 의 _pang_lives_const 와 같이 고친다 — tests/sql.test.ts) */
export const LIVES = { max: 5, regenSec: 1200 };
/** 마지막 판 (144_pang_season2.sql 의 _pang_last — tests/sql.test.ts). 1~100 시즌1 · 101~200 시즌2 */
export const LAST_STAGE = 200;

/** 시간이 지나 찬 목숨 (서버 _pang_refill 과 같다). at = 다음 목숨이 차기 시작한 때(ms, 다 찼으면 null) */
export function refill(lives: number, at: number | null, now: number): { lives: number; at: number | null; next: number } {
  if (lives >= LIVES.max) return { lives: LIVES.max, at: null, next: 0 };
  if (at == null) at = now;
  const gained = Math.floor((now - at) / 1000 / LIVES.regenSec);
  if (gained > 0) {
    lives = Math.min(LIVES.max, lives + gained);
    at = lives >= LIVES.max ? null : at + gained * LIVES.regenSec * 1000;
  }
  return { lives, at, next: at == null ? 0 : Math.max(1, Math.ceil(LIVES.regenSec - (now - at) / 1000)) };
}

/** 테스트 모드의 판 끝 확인: 서버(pang-finish + pang_finish_verified)와 같게 기록을 다시 돌리고 시간을 본다 */
export function checkFinish(stage: number, seed: number, log: unknown, elapsedSec: number): { why: string } | { won: boolean; score: number; swaps: number; stats: PlayStats } {
  let v;
  try { v = verifyRun(stage, seed, log); } catch (e) { if (e instanceof VerifyError) return { why: e.message }; throw e; }
  if (v.score > LIMITS.maxScore) return { why: 'bad score' };
  if (elapsedSec < v.swaps * LIMITS.secPerSwap) return { why: 'too fast' };
  return { won: v.won, score: v.score, swaps: v.swaps, stats: v.stats };
}

export interface Store {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}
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

// ---------- 테스트 모드 ----------
interface LocalRow {
  stars: Record<string, number>;
  best: Record<string, number>;
  siaCoins: number;
  runs: Record<string, { stage: number; at: number; seed?: number }>;
  lives: number;
  livesAt: number | null;
  owned?: string[];
  theme?: string;
  mis?: LocalMissions;
}
/** admin = 관리자처럼 (목숨이 줄지 않고 모든 판이 열린다 — 테스트 모드 &admin=1) · coins = 시험용 해피코인 (&coins=) */
export function createLocalApi(store: Store, key = 'siapang:local', now: () => number = Date.now, admin = false, coins: number | null = null): PangApi {
  const read = (): LocalRow => {
    try {
      const v = JSON.parse(store.getItem(key) ?? 'null');
      if (v && typeof v === 'object') return { stars: v.stars ?? {}, best: v.best ?? {}, siaCoins: Number(v.siaCoins) || 0, runs: v.runs ?? {}, lives: Number.isFinite(v.lives) ? v.lives : LIVES.max, livesAt: Number.isFinite(v.livesAt) ? v.livesAt : null, owned: Array.isArray(v.owned) ? v.owned : [], theme: typeof v.theme === 'string' ? v.theme : 'basic', mis: v.mis };
    } catch {
      /* 깨진 기록은 처음부터 */
    }
    return { stars: {}, best: {}, siaCoins: 100, runs: {}, lives: LIVES.max, livesAt: null };
  };
  const write = (r: LocalRow) => {
    try {
      store.setItem(key, JSON.stringify(r));
    } catch {
      /* 저장하지 못해도 게임은 계속 */
    }
  };
  const open = (r: LocalRow) => { let n = 1; while (n <= LAST_STAGE && r.stars[n]) n++; return n; };
  const fill = (r: LocalRow) => { const f = refill(r.lives, r.livesAt, now()); r.lives = f.lives; r.livesAt = f.at; return f.next; };
  if (coins != null) { const r = read(); r.siaCoins = coins; write(r); }
  const themeInfo = (r: LocalRow): ThemeInfo => ({ owned: [...(r.owned ?? [])], current: r.theme ?? 'basic', price: THEME_PRICE, siaCoins: r.siaCoins });
  const isTheme = (id: string) => (THEME_IDS as readonly string[]).includes(id);
  let seq = 0;
  return {
    async missions() {
      const m = localDay(read().mis, kstDay(now()));
      return missionView(MISSIONS, m.day, m.stats, m.done, m.bonus, m.coins, 0, []);
    },
    async themes() { return themeInfo(read()); },
    async buyTheme(id) {
      if (!isTheme(id)) throw new ApiError('bad theme');
      const r = read();
      if (r.owned?.includes(id)) return { ...themeInfo(r), ok: false, reason: 'owned' };
      if (r.siaCoins < THEME_PRICE) return { ...themeInfo(r), ok: false, reason: 'coin' };
      r.siaCoins -= THEME_PRICE; r.owned = [...(r.owned ?? []), id]; r.theme = id;
      write(r);
      return { ...themeInfo(r), ok: true };
    },
    async setTheme(id) {
      if (id !== 'basic' && !isTheme(id)) throw new ApiError('bad theme');
      const r = read();
      if (id !== 'basic' && !r.owned?.includes(id)) throw new ApiError('not owned');
      r.theme = id; write(r);
      return id;
    },
    async state() {
      const r = read();
      const next = fill(r);
      write(r);
      return { stars: r.stars, best: r.best, siaCoins: r.siaCoins, lives: r.lives, nextLife: next, admin };
    },
    async start(stage) {
      const r = read();
      if (!(Number.isInteger(stage) && stage >= 1 && stage <= LAST_STAGE)) throw new ApiError('bad stage');
      const all = admin || (typeof location !== 'undefined' && /[?&]all=1\b/.test(location.search));
      if (!all && stage > open(r)) throw new ApiError('locked stage');
      let next = fill(r);
      if (!admin) {
        if (r.lives < 1) throw new ApiError('no lives');
        r.lives--;
        if (r.livesAt == null) { r.livesAt = now(); next = LIVES.regenSec; }
      }
      const id = `local-${now()}-${seq++}`;
      const seed = Math.floor(Math.random() * 4294967296);
      r.runs = { [id]: { stage, at: now(), seed } };
      write(r);
      return { run: id, seed, lives: r.lives, nextLife: next };
    },
    async finish(run, stage, report) {
      const r = read();
      const ru = r.runs[run];
      if (!ru || ru.stage !== stage || ru.seed == null) throw new ApiError('bad run');
      const v = checkFinish(stage, ru.seed, report.log, (now() - ru.at) / 1000);
      if ('why' in v) throw new ApiError(v.why);
      const { won, score } = v;
      const match = won === report.won && score === report.score;
      if (!match) console.warn('[pang] 다시 돌린 결과가 화면과 달라요', { stage, seed: ru.seed, device: report, replay: v });
      delete r.runs[run];
      const st = starsFor(stage, won, score);
      const lifeBack = st > 0 && !r.stars[stage];
      if (lifeBack) { r.lives = Math.min(LIVES.max, r.lives + 1); if (r.lives >= LIVES.max) r.livesAt = null; }
      const next = fill(r);
      if (st) {
        r.stars[stage] = Math.max(r.stars[stage] ?? 0, st);
        r.best[stage] = Math.max(r.best[stage] ?? 0, score);
      }
      r.siaCoins++;
      // 하루 미션 (서버 pang_finish_verified → _mission_add('pang') 와 같은 셈)
      const m = localDay(r.mis, kstDay(now()));
      const { gain, view } = addRun(MISSIONS, m, runStats(v.stats, { stars: st, fresh: lifeBack }));
      r.mis = m; r.siaCoins += gain;
      write(r);
      return { stars: r.stars[stage] ?? 0, best: r.best[stage] ?? 0, gotCoin: true, siaCoins: r.siaCoins, lives: r.lives, nextLife: next, lifeBack, match, missions: view };
    },
  };
}

// ---------- 서버 ----------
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
/** 서버가 일부러 거절한 까닭 (raise exception · pang-finish 글자) — 다시 보내도 소용없다 */
const REJECTS = ['game closed', 'bad theme', 'not owned', 'no lives', 'locked stage', 'bad stage', 'bad run', 'too fast', 'bad score', 'need login',
  'bad log', 'bad move', 'bad seed', 'not over', 'after end', 'no level', 'old rules', 'stuck'];
const rejectOf = (msg: string) => REJECTS.find((x) => msg.includes(x)) ?? null;
/** 서버가 일부러 거절한 오류인지 (통신 오류가 아니라) */
export const isRejected = (err: unknown): boolean => err instanceof ApiError;
const withTimeout = <T>(p: PromiseLike<T>, ms: number) => {
  let timer: ReturnType<typeof setTimeout> | undefined;
  return Promise.race([Promise.resolve(p), new Promise<T>((_, rej) => (timer = setTimeout(() => rej(new Error('timeout')), ms)))]).finally(() => clearTimeout(timer));
};
const numMap = (v: unknown): Record<string, number> => {
  const out: Record<string, number> = {};
  if (v && typeof v === 'object') for (const [k, n] of Object.entries(v as Record<string, unknown>)) if (Number.isFinite(Number(n))) out[k] = Number(n);
  return out;
};

const num = (v: unknown, d: number) => (v !== null && v !== '' && Number.isFinite(Number(v)) ? Number(v) : d);

export function normalizeThemes(d: unknown): ThemeInfo {
  const o = (d ?? {}) as Record<string, unknown>;
  return {
    owned: Array.isArray(o.owned) ? o.owned.filter((v): v is string => typeof v === 'string') : [],
    current: typeof o.current === 'string' ? o.current : 'basic',
    price: num(o.price, THEME_PRICE), siaCoins: num(o.siaCoins, 0),
  };
}

export function createSupabaseApi(sb: SupabaseClient | RpcClient, uid = '', store: Store = safeStore()): PangApi {
  const box = pendingBox(store, uid);
  const call = async (fn: string, args?: Record<string, unknown>) => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise<RpcAnswer>((_, rej) => (timer = setTimeout(() => rej(new Error('timeout')), RPC_TIMEOUT_MS)));
    try {
      const res = await Promise.race([Promise.resolve((sb as RpcClient).rpc(fn, args)), timeout]);
      if (res.error) {
        const why = rejectOf(res.error.message);
        throw why ? new ApiError(why) : new Error(res.error.message);
      }
      return (res.data ?? {}) as Record<string, unknown>;
    } finally {
      clearTimeout(timer);
    }
  };
  /** pang-finish 호출 (거절은 ApiError, 통신 실패 · 서버 오류는 Error) */
  const send = async (p: PendingRun): Promise<FinishResult> => {
    const fns = (sb as RpcClient).functions;
    if (!fns) throw new Error('no functions');
    const res = await withTimeout(fns.invoke('pang-finish', { body: { rules: p.rules, runId: p.run, log: p.log, won: p.won, score: p.score } }), FN_TIMEOUT_MS);
    if (res.error) {
      const status = res.error.context?.status;
      let msg = res.error.message;
      try {
        const j = (await res.error.context?.json?.()) as { error?: string } | undefined;
        if (j?.error) msg = j.error;
      } catch { /* 그대로 */ }
      // 우리 함수가 알려 준 까닭(4xx)일 때만 거절. 401 · 게이트웨이 오류 · 5xx 는 '다시 보내기'
      const why = status && status < 500 && status !== 401 ? rejectOf(msg) : null;
      throw why ? new ApiError(why) : new Error(msg);
    }
    const d = (res.data ?? {}) as Record<string, unknown>;
    return { stars: Number(d.stars) || 0, best: Number(d.best) || 0, gotCoin: !!d.gotCoin, siaCoins: Number(d.siaCoins) || 0, lives: num(d.lives, 0), nextLife: num(d.nextLife, 0), lifeBack: d.lifeBack === true, match: d.match !== false, missions: normalizeMissions(MISSIONS, d.missions),
      league: d.league && typeof d.league === 'object' ? (d.league as Record<string, unknown>) : null,
      duel: d.duel && typeof d.duel === 'object' ? (d.duel as Record<string, unknown>) : null };
  };
  /** 보내고, 서버가 답했으면(받음 · 거절) 보관함에서 뺀다 */
  const sendKept = async (p: PendingRun): Promise<FinishResult> => {
    try {
      const r = await send(p);
      box.drop(p.run);
      return r;
    } catch (e) {
      if (isRejected(e)) box.drop(p.run);
      throw e;
    }
  };
  const startTries = new Map<number, string>();
  return {
    async themes() { return normalizeThemes(await call('pang_themes')); },
    async missions() {
      const m = normalizeMissions(MISSIONS, await call('mission_today', { p_game: 'pang' }));
      if (!m) throw new Error('bad missions');
      return m;
    },
    async buyTheme(id) {
      const d = await call('pang_buy_theme', { p_theme: id });
      const r = d.reason;
      return { ...normalizeThemes(d), ok: d.ok === true, reason: r === 'owned' || r === 'coin' ? r : undefined };
    },
    async setTheme(id) {
      const d = await call('pang_set_theme', { p_theme: id });
      return typeof d.current === 'string' ? d.current : id;
    },
    async state() {
      const d = await call('pang_state');
      return { stars: numMap(d.stars), best: numMap(d.best), siaCoins: Number(d.siaCoins) || 0, lives: num(d.lives, LIVES.max), nextLife: num(d.nextLife, 0), admin: d.admin === true };
    },
    async start(stage) {
      // 같은 스테이지의 시작 요청이 답을 못 받았으면 같은 p_try 로 다시 보낸다 → 서버가 같은 판을 돌려준다 (목숨 그대로).
      // 답을 받으면 지운다: 다시 하기 · 다시 시작은 새 요청 = 새 판 (목숨 하나)
      const tryId = startTries.get(stage) ?? newTryId();
      startTries.set(stage, tryId);
      const d = await call('pang_start', { p_stage: stage, p_try: tryId });
      startTries.delete(stage);
      if (typeof d.run !== 'string' || !Number.isInteger(Number(d.seed))) throw new Error('no run');
      return { run: d.run, seed: Number(d.seed), lives: num(d.lives, 0), nextLife: num(d.nextLife, 0) };
    },
    async finish(run, stage, report) {
      const p: PendingRun = { run, stage, rules: PANG_RULES, log: report.log, won: report.won, score: report.score };
      box.keep(p);
      return sendKept(p);
    },
    async flush() {
      let n = 0;
      for (const p of box.read()) {
        try {
          await sendKept(p);
          n++;
        } catch (e) {
          if (!isRejected(e)) break; // 아직 연결이 안 된다: 다음에 다시
        }
      }
      return n;
    },
  };
}

export async function getApi(local: boolean, uid = ''): Promise<PangApi> {
  if (!local) return createSupabaseApi(await worldSupabase(), uid);
  const coins = new URLSearchParams(location.search).get('coins');
  return createLocalApi(safeStore(), undefined, undefined, /[?&]admin=1\b/.test(location.search), coins ? Math.max(0, Number(coins) || 0) : null);
}

/** 시작 요청 표시 (uuid). randomUUID 가 없는 옛 Safari 는 직접 만든다 */
function newTryId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  const b = new Uint8Array(16);
  crypto.getRandomValues(b);
  b[6] = (b[6] & 0x0f) | 0x40;
  b[8] = (b[8] & 0x3f) | 0x80;
  const h = Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}
