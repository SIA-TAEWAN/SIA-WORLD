import type { SupabaseClient } from '@supabase/supabase-js';
import {
  LIMITS, MELON_COIN, MELON_MAX, MISSION_BONUS, MISSION_POOL, MISSION_REWARD, STAT_KEYS, VerifyError, melonPay, mergeStats, missionsOf, runStats, verifyRun,
  type Drop, type MissionStats, type StatKey, type Tier,
} from '../rules.ts';
import { THEME_IDS, THEME_PRICE } from '../ui/theme-data.ts';
import { worldSupabase } from './world.ts';

/**
 * 서버 약속 (PRD "기록과 검증", 201_fruit.sql · fruit-finish):
 *   fruit_state() → { best, bestAt, weekBest, topFruit, siaCoins, weekTop: { name, score } | null }
 *   fruit_start() → { run, seed }
 *   fruit_daily_start() → { run, seed, day, best } (20261207020549_daily_more_games.sql) — 오늘의 도전: 그날 모두 같은 시드, best = 오늘 내 최고
 *   fruit_missions() → MissionView (20261207055342_fruit_melon_missions.sql) — 오늘의 미션 3개 + 내 진행 + 오늘 받은 수박 팡 보너스 수
 *   fruit_themes() · fruit_buy_theme(theme) · fruit_set_theme(theme) → 테마 (꾸미기)
 *   puzzle_league_status() · puzzle_league_start('fruit') (20261207094056_puzzle_league.sql) → 퍼즐 주간리그: 이번 주 시아과일이면
 *     모두 같은 시드로 한 사람 한 번. 판 끝은 fruit-finish 그대로, 결과에 league 가 붙는다 (검사를 통과한 판만 기록 · 최고 · 미션 · 해피코인 없음)
 *   fruit-finish (Edge Function) { rules, runId, log, score, merges, maxChain, topFruit, pops } → FinishResult
 *     pops = 수박 팡 시각 ms 목록 (검사를 통과하면 서버가 수박 보너스 · 미션에 센다 — 보상은 서버가 판을 받을 때)
 *     물리는 서버가 다시 돌리지 않는다. 과일 순서(시드) · 시간 · 낼 수 있는 최대 점수만 검사하고, 걸리면 랭킹에 넣지 않는다 (verified false).
 * 제출에 실패하면(통신 · 서버 문제) 기기에 보관했다가 다음에 다시 보낸다. 서버가 거절한 판(4xx)은 버린다.
 * 테스트 모드(?local=1)는 같은 검사로 이 기기에만 (createLocalApi).
 */
export class ApiError extends Error {}

export interface WeekTop { name: string; score: number }
export interface FruitInfo {
  best: number;
  bestAt: string | null;
  weekBest: number;
  /** 지금까지 만든 가장 높은 과일 단계 (도감, 0 = 아직 없음) */
  topFruit: number;
  siaCoins: number;
  /** 이번 주 1등 (아직 없으면 null) */
  weekTop: WeekTop | null;
}
export interface StartResult {
  run: string;
  seed: number;
  /** 오늘의 도전 판이면 그 날짜 'YYYY-MM-DD' */
  day?: string;
  /** 오늘의 도전: 오늘 내 최고 점수 (아직 없으면 null) */
  dailyBest?: number | null;
  /** 퍼즐 주간리그 판이면 그 주 첫날 'YYYY-MM-DD' */
  league?: string;
}
/** 퍼즐 주간리그: 내 이번 주 도전 */
export interface LeagueMe {
  started: boolean;
  finished: boolean;
  recorded: boolean;
  score: number | null;
  place: number | null;
  total: number;
  resumable: boolean;
}
/** 퍼즐 주간리그 상태 (puzzle_league_status 그대로 + 읽은 값). 이번 주 리그 게임이 시아과일일 때만 */
export interface LeagueStatus {
  active: true;
  game: string;
  settled: boolean;
  open: boolean;
  me: LeagueMe | null;
  [k: string]: unknown;
}
/** 퍼즐 주간리그 판의 결과 (보통 판은 null) */
export interface LeagueResult {
  /** 리그 기록에 들어갔나 */
  recorded: boolean;
  score: number | null;
  place: number | null;
  total: number;
  /** 정산이 끝나 적지 않음 */
  late: boolean;
  finished: boolean;
  [k: string]: unknown;
}
/** 오늘의 도전 판의 결과 (보통 판은 null) */
export interface DailyResult {
  day: string;
  /** 오늘 내 최고 점수 (기록이 없으면 null) */
  best: number | null;
  /** 오늘 내 순위 · 도전한 사람 수 */
  place: number | null;
  total: number;
  /** 이 판으로 오늘 기록이 올랐나 */
  improved: boolean;
  /** 그날 1위 정산이 끝나 기록하지 않음 (자정을 한참 넘겨 끝낸 판) */
  late: boolean;
}
export interface FinishResult {
  score: number;
  /** 상식 검사를 통과했나 (못 하면 랭킹 · 최고 점수에 안 들어감) */
  verified: boolean;
  best: number;
  weekBest: number;
  topFruit: number;
  newBest: boolean;
  /** 전체 · 이번 주 순위 (기록이 없으면 null) */
  rank: number | null;
  weekRank: number | null;
  gotCoin: boolean;
  siaCoins: number;
  /** 오늘의 도전 판이면 그날 기록 · 순위 */
  daily: DailyResult | null;
  /** 하루 미션 · 수박 팡 보너스 (서버가 확인한 판만 셈 — 아니면 null) */
  missions: MissionView | null;
  /** 퍼즐 주간리그 판이면 리그 기록 · 순위 */
  league: LeagueResult | null;
  /** 도전장 판이면 도전장 결과 (shared/duel.js duelResultEl 로 그린다) */
  duel?: Record<string, unknown> | null;
}
/** 하루 미션 하나 + 진행 */
export interface MissionRow { id: string; tier: Tier; stat: StatKey; need: number; have: number; done: boolean }
export interface MissionView {
  day: string;
  list: MissionRow[];
  /** 3개 다 깬 보너스를 받았나 */
  bonus: boolean;
  /** 오늘 미션으로 받은 해피코인 */
  coins: number;
  /** 이 판으로 받은 미션 해피코인 · 새로 깬 미션 id (홈에서 불러온 값은 0 · []) */
  gained: number;
  newly: string[];
  /** 오늘 보너스를 받은 수박 팡 수 · 하루 한도 · 한 번에 해피코인 */
  melons: number;
  melonMax: number;
  melonCoin: number;
  /** 이 판으로 보너스를 받은 수박 팡 수 */
  melonGained: number;
  /** 오늘 미션 코인 상한(모든 게임 합쳐 150)에 걸려 이번 보상을 다 받지 못했다 */
  capped?: boolean;
  /** 새 계정 보상 잠금 동안이라 미션 · 수박 팡 코인이 0 이다 (SQL _fruit_mission_add 가 판 끝에 준다) */
  locked?: boolean;
}
/** 테마: 산 것 · 지금 쓰는 것 ('basic' 은 누구나) */
export interface ThemeInfo { owned: string[]; current: string; price: number; siaCoins: number }
export interface BuyThemeResult extends ThemeInfo { ok: boolean; reason?: 'owned' | 'coin' }
export interface RunReport {
  run: string; seed: number; log: Drop[]; score: number; merges: number; maxChain: number; topFruit: number; rules: number;
  /** 수박 팡 시각 ms (없으면 — 옛 보관 판 — 수박 보너스 없음) */
  pops?: number[];
}
export interface FruitApi {
  state(): Promise<FruitInfo>;
  start(): Promise<StartResult>;
  /** 오늘의 도전 판 시작 (그날 모두 같은 시드) */
  dailyStart(): Promise<StartResult>;
  /** 퍼즐 주간리그: 이번 주 게임이 시아과일이면 상태, 아니면 · 못 읽으면 · 테스트 모드면 null */
  leagueStatus(): Promise<LeagueStatus | null>;
  /** 퍼즐 주간리그 판 시작 (이번 주 시드, 한 번뿐 — 두 번째는 'league played') */
  leagueStart(): Promise<StartResult>;
  /** 끝난 판 보내기. 보내지 못하면 보관하고 null */
  finish(report: RunReport): Promise<FinishResult | null>;
  /** 보관한 판 다시 보내기 → 보낸 수 */
  flush(): Promise<number>;
  /** 보내기 전에 끝난 판을 먼저 기기에 보관 (끝나는 연출 중에 앱을 닫아도 남게) */
  keep(report: RunReport): void;
  /** 오늘의 미션 + 내 진행 + 오늘 받은 수박 팡 보너스 */
  missions(): Promise<MissionView>;
  themes(): Promise<ThemeInfo>;
  buyTheme(id: string): Promise<BuyThemeResult>;
  /** 산 테마로 바꾸기 → 지금 테마 */
  setTheme(id: string): Promise<string>;
}

export interface Store { getItem(k: string): string | null; setItem(k: string, v: string): void; removeItem(k: string): void }

export { LIMITS };

/** 한국 날짜 'YYYY-MM-DD' (테스트 모드의 오늘의 도전) */
export function kstDay(ms: number): string {
  return new Date(ms + 9 * 3600_000).toISOString().slice(0, 10);
}
/** 테스트 모드의 오늘의 판 시드 (서버는 _daily_seed 의 md5 — 값은 달라도 그날 같은 판이면 된다) */
export function localDailySeed(day: string): number {
  let h = 0x811c9dc5;
  for (const ch of 'fruit:' + day) { h ^= ch.charCodeAt(0); h = Math.imul(h, 0x01000193) >>> 0; }
  return h & 0x7fffffff;
}

/** 이번 주 (월요일 시작, 한국 시간) 첫날 'YYYY-MM-DD' */
export function weekOf(ms: number): string {
  const k = new Date(ms + 9 * 3600_000);
  const dow = (k.getUTCDay() + 6) % 7;
  const mon = new Date(Date.UTC(k.getUTCFullYear(), k.getUTCMonth(), k.getUTCDate() - dow));
  return mon.toISOString().slice(0, 10);
}

// ---------- 테스트 모드 (이 기기에만) ----------

export function createLocalApi(store: Store, key = 'siafruit:local', now: () => number = Date.now, seedOf?: () => number, coins?: number | null): FruitApi {
  type Mis = { day: string; stats: Partial<MissionStats>; done: string[]; bonus: boolean; coins: number; melons?: number; melonCoins?: number };
  type Save = { best: number; bestAt: string | null; topFruit?: number; week: string; weekBest: number; coins: number; runs: Record<string, { seed: number; at: number; day?: string }>; owned?: string[]; theme?: string; daily?: Record<string, number>; mis?: Mis };
  const load = (): Save => {
    try {
      const v = JSON.parse(store.getItem(key) ?? 'null');
      if (v && typeof v === 'object') return { best: 0, bestAt: null, week: '', weekBest: 0, coins: 0, runs: {}, ...v };
    } catch { /* 새로 */ }
    return { best: 0, bestAt: null, week: '', weekBest: 0, coins: 0, runs: {} };
  };
  const save = (s: Save) => { try { store.setItem(key, JSON.stringify(s)); } catch { /* 저장 못 해도 계속 */ } };
  if (coins != null) { const s = load(); s.coins = coins; save(s); }
  const themeInfo = (s: Save): ThemeInfo => ({ owned: [...(s.owned ?? [])], current: s.theme ?? 'basic', price: THEME_PRICE, siaCoins: s.coins });
  const misOf = (s: Save, day: string): Mis => (s.mis?.day === day ? s.mis : { day, stats: {}, done: [], bonus: false, coins: 0, melons: 0, melonCoins: 0 });
  /** 확인된 판 하나를 오늘 미션 · 수박 보너스에 더한다 (서버 _fruit_mission_add 와 같은 셈) */
  const addMissions = (s: Save, run: MissionStats): MissionView => {
    const m = misOf(s, kstDay(now()));
    const stats = mergeStats(m.stats, run);
    const newly: string[] = [];
    let gain = 0;
    for (const x of missionsOf(m.day)) if (!m.done.includes(x.id) && stats[x.stat] >= x.need) { m.done.push(x.id); newly.push(x.id); gain += MISSION_REWARD; }
    if (m.done.length >= 3 && !m.bonus) { m.bonus = true; gain += MISSION_BONUS; }
    const pay = melonPay(m.melons ?? 0, run.melons);
    m.melons = (m.melons ?? 0) + pay; m.melonCoins = (m.melonCoins ?? 0) + pay * MELON_COIN;
    m.stats = stats; m.coins += gain; s.coins += gain + pay * MELON_COIN; s.mis = m;
    return missionView(m.day, stats, m.done, m.bonus, m.coins, gain, newly, m.melons, pay);
  };
  const thisWeek = (s: Save) => { const w = weekOf(now()); if (s.week !== w) { s.week = w; s.weekBest = 0; } return s; };
  return {
    async state() {
      const s = thisWeek(load());
      return { best: s.best, bestAt: s.bestAt, weekBest: s.weekBest, topFruit: s.topFruit ?? 0, siaCoins: s.coins, weekTop: s.weekBest ? { name: '나', score: s.weekBest } : null };
    },
    async start() {
      const s = load();
      const run = 'local-' + now().toString(36) + '-' + Math.floor(Math.random() * 1e6).toString(36);
      const seed = seedOf ? seedOf() : Math.floor(Math.random() * 2 ** 31);
      s.runs = { [run]: { seed, at: now() } };
      save(s);
      return { run, seed };
    },
    async dailyStart() {
      const s = load();
      const day = kstDay(now());
      const run = 'local-d-' + now().toString(36) + '-' + Math.floor(Math.random() * 1e6).toString(36);
      const seed = localDailySeed(day);
      s.runs = { [run]: { seed, at: now(), day } };
      save(s);
      return { run, seed, day, dailyBest: s.daily?.[day] ?? null };
    },
    async finish(r) {
      const s = thisWeek(load());
      const meta = s.runs[r.run];
      if (!meta) throw new ApiError('no run');
      delete s.runs[r.run];
      let v;
      try { v = verifyRun(meta.seed, r.log, r); } catch (e) { save(s); throw e instanceof VerifyError ? new ApiError(e.message) : e; }
      const sec = (now() - meta.at) / 1000;
      const verified = v.ok && sec >= v.drops * LIMITS.secPerDrop;
      if (meta.day) {
        // 오늘의 도전: 최고 · 주간 기록 · 도감은 그대로, 그날 기록만 (테스트 모드는 나 혼자라 1위)
        const old = s.daily?.[meta.day];
        const improved = verified && (old == null || v.score > old);
        if (improved) s.daily = { [meta.day]: v.score };
        if (verified) s.coins += 1;
        const missions = verified ? addMissions(s, runStats(v, true)) : null;
        save(s);
        const best = s.daily?.[meta.day] ?? null;
        return {
          score: v.score, verified, best: s.best, weekBest: s.weekBest, topFruit: s.topFruit ?? 0, newBest: false, rank: s.best ? 1 : null, weekRank: s.weekBest ? 1 : null, gotCoin: verified, siaCoins: s.coins,
          daily: { day: meta.day, best, place: best == null ? null : 1, total: best == null ? 0 : 1, improved, late: false }, missions, league: null,
        };
      }
      const newBest = verified && v.score > s.best;
      if (newBest) { s.best = v.score; s.bestAt = new Date(now()).toISOString(); }
      if (verified && v.score > s.weekBest) s.weekBest = v.score;
      if (verified) { s.topFruit = Math.max(s.topFruit ?? 0, v.topFruit); s.coins += 1; }
      const missions = verified ? addMissions(s, runStats(v, true)) : null;
      save(s);
      return { score: v.score, verified, best: s.best, weekBest: s.weekBest, topFruit: s.topFruit ?? 0, newBest, rank: s.best ? 1 : null, weekRank: s.weekBest ? 1 : null, gotCoin: verified, siaCoins: s.coins, daily: null, missions, league: null };
    },
    // 퍼즐 주간리그는 서버에만 (테스트 모드에는 카드가 없다)
    async leagueStatus() { return null; },
    async leagueStart() { throw new ApiError('league closed'); },
    async flush() { return 0; },
    keep() { /* 테스트 모드는 이 기기에서 바로 정한다 */ },
    async missions() {
      const m = misOf(load(), kstDay(now()));
      return missionView(m.day, mergeStats(m.stats, {}), m.done, m.bonus, m.coins, 0, [], m.melons ?? 0, 0);
    },
    async themes() { return themeInfo(load()); },
    async buyTheme(id) {
      if (!(THEME_IDS as readonly string[]).includes(id)) throw new ApiError('bad theme');
      const s = load();
      if (s.owned?.includes(id)) return { ...themeInfo(s), ok: false, reason: 'owned' };
      if (s.coins < THEME_PRICE) return { ...themeInfo(s), ok: false, reason: 'coin' };
      s.coins -= THEME_PRICE; s.owned = [...(s.owned ?? []), id]; s.theme = id;
      save(s);
      return { ...themeInfo(s), ok: true };
    },
    async setTheme(id) {
      if (id !== 'basic' && !(THEME_IDS as readonly string[]).includes(id)) throw new ApiError('bad theme');
      const s = load();
      if (id !== 'basic' && !s.owned?.includes(id)) throw new ApiError('not owned');
      s.theme = id; save(s);
      return id;
    },
  };
}

// ---------- 서버 ----------

const PENDING_MAX = 5;
const RPC_TIMEOUT_MS = 10_000;
const FN_TIMEOUT_MS = 20_000;

interface Answer {
  data: unknown;
  error: { message: string; context?: { status?: number; json?: () => Promise<unknown> } } | null;
}
/** 시험에서 흉내 낼 수 있는 만큼만 (SupabaseClient 도 맞는다) */
export interface ServerClient {
  rpc(fn: string, args?: Record<string, unknown>): PromiseLike<Answer>;
  functions: { invoke(name: string, opts: { body: unknown }): Promise<Answer> };
}

/** 서버가 일부러 거절한 까닭 — 다시 보내도 소용없다 */
const REJECTS = ['game closed', 'not owned', 'already finished', 'too late', 'no run', 'old rules', 'bad '];
export const rejectOf = (msg: string): string | null => {
  const w = REJECTS.find(x => msg.includes(x));
  return w ? (w === 'bad ' ? (msg.match(/bad \w+/)?.[0] ?? 'bad log') : w) : null;
};

const withTimeout = <T>(p: PromiseLike<T>, ms: number) =>
  Promise.race([Promise.resolve(p), new Promise<T>((_, rej) => setTimeout(() => rej(new Error('timeout')), ms))]);

const num = (v: unknown, d = 0) => (typeof v === 'number' && Number.isFinite(v) ? v : typeof v === 'string' && v !== '' && Number.isFinite(Number(v)) ? Number(v) : d);
const numOrNull = (v: unknown) => (v == null ? null : num(v));

export function normalizeInfo(d: unknown): FruitInfo {
  const o = (d ?? {}) as Record<string, unknown>;
  const t = o.weekTop as Record<string, unknown> | null | undefined;
  return {
    best: num(o.best), bestAt: typeof o.bestAt === 'string' ? o.bestAt : null, weekBest: num(o.weekBest), topFruit: num(o.topFruit), siaCoins: num(o.siaCoins),
    weekTop: t && num(t.score) > 0 ? { name: String(t.name ?? ''), score: num(t.score) } : null,
  };
}
export function normalizeDaily(d: unknown): DailyResult | null {
  if (!d || typeof d !== 'object') return null;
  const o = d as Record<string, unknown>;
  if (typeof o.day !== 'string') return null;
  return { day: o.day, best: numOrNull(o.best), place: numOrNull(o.place), total: num(o.total), improved: o.improved === true, late: o.late === true };
}
/** 그날 미션 3개 + 진행 (테스트 모드 · 시험) */
export function missionView(day: string, stats: Partial<MissionStats>, done: readonly string[], bonus: boolean, coins: number, gained: number, newly: string[], melons = 0, melonGained = 0): MissionView {
  return {
    day, bonus, coins, gained, newly, melons, melonMax: MELON_MAX, melonCoin: MELON_COIN, melonGained,
    list: missionsOf(day).map(m => ({ ...m, have: Math.max(0, Math.floor(Number(stats[m.stat]) || 0)), done: done.includes(m.id) })),
  };
}
export function normalizeMissions(d: unknown): MissionView | null {
  if (!d || typeof d !== 'object') return null;
  const o = d as Record<string, unknown>;
  if (typeof o.day !== 'string' || !Array.isArray(o.list)) return null;
  const list: MissionRow[] = [];
  for (const x of o.list as Record<string, unknown>[]) {
    // 표는 화면과 서버가 같다. 모르는 미션(새 버전 서버)은 서버가 준 통계 · 목표로 그대로 보인다
    const known = MISSION_POOL.find(m => m.id === x?.id);
    const stat = (STAT_KEYS as readonly string[]).includes(String(x?.stat)) ? (x.stat as StatKey) : known?.stat;
    if (!x || typeof x.id !== 'string' || !stat) continue;
    const tier = num(x.tier, known?.tier ?? 0);
    list.push({ id: x.id, tier: (tier === 1 || tier === 2 ? tier : 0) as Tier, stat, need: Math.max(1, num(x.need, known?.need ?? 1)), have: Math.max(0, num(x.have)), done: x.done === true });
  }
  return {
    day: o.day, list, bonus: o.bonus === true, coins: num(o.coins), gained: num(o.gained),
    newly: Array.isArray(o.newly) ? o.newly.filter((v): v is string => typeof v === 'string') : [],
    melons: Math.max(0, num(o.melons)), melonMax: num(o.melonMax, MELON_MAX), melonCoin: num(o.melonCoin, MELON_COIN), melonGained: Math.max(0, num(o.melonGained)),
    ...(o.capped === true ? { capped: true } : {}),
    ...(o.locked === true ? { locked: true } : {}),
  };
}
/** 퍼즐 주간리그 상태: 이번 주 게임이 game 이고 켜져 있을 때만 */
export function normalizeLeagueStatus(d: unknown, game: string): LeagueStatus | null {
  if (!d || typeof d !== 'object') return null;
  const o = d as Record<string, unknown>;
  if (o.active !== true || o.game !== game) return null;
  const m = o.me && typeof o.me === 'object' ? (o.me as Record<string, unknown>) : null;
  const me: LeagueMe | null = m ? {
    ...m, started: m.started === true, finished: m.finished === true, recorded: m.recorded === true,
    score: numOrNull(m.score), place: numOrNull(m.place), total: num(m.total), resumable: m.resumable === true,
  } : null;
  return { ...o, active: true, game, settled: o.settled === true, open: o.open !== false, me };
}
export function normalizeLeague(d: unknown): LeagueResult | null {
  if (!d || typeof d !== 'object') return null;
  const o = d as Record<string, unknown>;
  return {
    ...o, recorded: o.recorded === true, score: numOrNull(o.score), place: numOrNull(o.place), total: num(o.total),
    late: o.late === true, finished: o.finished !== false,
  };
}
export function normalizeFinish(d: unknown): FinishResult {
  const o = (d ?? {}) as Record<string, unknown>;
  return {
    score: num(o.score), verified: o.verified === true, best: num(o.best), weekBest: num(o.weekBest), topFruit: num(o.topFruit), newBest: !!o.newBest,
    rank: numOrNull(o.rank), weekRank: numOrNull(o.weekRank), gotCoin: !!o.gotCoin, siaCoins: num(o.siaCoins),
    daily: normalizeDaily(o.daily), missions: normalizeMissions(o.missions), league: normalizeLeague(o.league),
    duel: o.duel && typeof o.duel === 'object' ? (o.duel as Record<string, unknown>) : null,
  };
}

export function normalizeThemes(d: unknown): ThemeInfo {
  const o = (d ?? {}) as Record<string, unknown>;
  return {
    owned: Array.isArray(o.owned) ? o.owned.filter((v): v is string => typeof v === 'string') : [],
    current: typeof o.current === 'string' ? o.current : 'basic',
    price: num(o.price, THEME_PRICE), siaCoins: num(o.siaCoins),
  };
}

export function createSupabaseApi(sb: SupabaseClient | ServerClient, uid: string, store: Store): FruitApi {
  const c = sb as unknown as ServerClient;
  const pKey = `siafruit:pending:${uid}`;
  const readPending = (): RunReport[] => {
    try {
      const v = JSON.parse(store.getItem(pKey) ?? '[]');
      return Array.isArray(v) ? v.filter(r => r && typeof r.run === 'string' && r.run && Array.isArray(r.log)) : [];
    } catch { return []; }
  };
  const writePending = (list: RunReport[]) => {
    try {
      if (!list.length) store.removeItem(pKey);
      else store.setItem(pKey, JSON.stringify(list.slice(-PENDING_MAX)));
    } catch { /* 보관하지 못해도 게임은 계속 */ }
  };
  const drop = (run: string) => writePending(readPending().filter(x => x.run !== run));
  const call = async (fn: string, args?: Record<string, unknown>) => {
    const res = await withTimeout(c.rpc(fn, args), RPC_TIMEOUT_MS);
    if (res.error) {
      const why = rejectOf(res.error.message);
      throw why ? new ApiError(why) : new Error(res.error.message);
    }
    return res.data;
  };
  const send = async (r: RunReport): Promise<FinishResult> => {
    const res = await withTimeout(c.functions.invoke('fruit-finish', { body: { runId: r.run, log: r.log, score: r.score, merges: r.merges, maxChain: r.maxChain, topFruit: r.topFruit, pops: r.pops ?? [], rules: r.rules } }), FN_TIMEOUT_MS);
    if (res.error) {
      const status = res.error.context?.status;
      let msg = res.error.message;
      try {
        const j = (await res.error.context?.json?.()) as { error?: string } | undefined;
        if (j?.error) msg = j.error;
      } catch { /* 그대로 */ }
      // 401(로그인 만료 · 'need login')은 다시 로그인한 뒤 보낼 수 있게 보관한다
      // 우리 함수가 알려 준 까닭일 때만 버린다. 게이트웨이의 429 · 404(배포 중) 같은 일시 오류는 보관했다 다시 보낸다
      const why = status && status < 500 && status !== 401 ? rejectOf(msg) : null;
      throw why ? new ApiError(why) : new Error(msg);
    }
    return normalizeFinish(res.data);
  };
  let sending: Promise<number> | null = null;
  /** 지금 finish 가 보내는 중인 판 (flush 가 같은 판을 또 보내지 않게) */
  const inflight = new Set<string>();
  const api: FruitApi = {
    async state() { return normalizeInfo(await call('fruit_state')); },
    async start() {
      const d = (await call('fruit_start')) as Record<string, unknown>;
      const run = String(d?.run ?? '');
      if (!run) throw new Error('no run');
      return { run, seed: num(d.seed) };
    },
    async dailyStart() {
      const d = (await call('fruit_daily_start')) as Record<string, unknown>;
      const run = String(d?.run ?? '');
      if (!run) throw new Error('no run');
      return { run, seed: num(d.seed), day: typeof d.day === 'string' ? d.day : undefined, dailyBest: numOrNull(d.best) };
    },
    async leagueStatus() {
      try { return normalizeLeagueStatus(await call('puzzle_league_status'), 'fruit'); } catch { return null; }
    },
    async leagueStart() {
      const d = (await call('puzzle_league_start', { p_game: 'fruit' })) as Record<string, unknown>;
      const run = String(d?.run ?? '');
      if (!run) throw new Error('no run');
      return { run, seed: num(d.seed), league: typeof d.week === 'string' ? d.week : 'league' };
    },
    async themes() { return normalizeThemes(await call('fruit_themes')); },
    async missions() {
      const m = normalizeMissions(await call('fruit_missions'));
      if (!m) throw new Error('bad missions');
      return m;
    },
    async buyTheme(id) {
      const d = (await call('fruit_buy_theme', { p_theme: id })) as Record<string, unknown>;
      const r = d?.reason;
      return { ...normalizeThemes(d), ok: d?.ok === true, reason: r === 'owned' || r === 'coin' ? r : undefined };
    },
    async setTheme(id) {
      const d = (await call('fruit_set_theme', { p_theme: id })) as Record<string, unknown>;
      return typeof d?.current === 'string' ? d.current : id;
    },
    keep(report) { writePending([...readPending().filter(r => r.run !== report.run), report]); },
    async finish(report) {
      writePending([...readPending().filter(r => r.run !== report.run), report]);
      inflight.add(report.run);
      try {
        const out = await send(report);
        drop(report.run);
        return out;
      } catch (e) {
        if (e instanceof ApiError) { drop(report.run); throw e; }
        return null;
      } finally {
        inflight.delete(report.run);
      }
    },
    flush() {
      sending ??= (async () => {
        let n = 0;
        for (const r of readPending()) {
          if (inflight.has(r.run)) continue;
          try { await send(r); drop(r.run); n++; } catch (e) { if (e instanceof ApiError) drop(r.run); else break; }
        }
        return n;
      })().finally(() => { sending = null; });
      return sending;
    },
  };
  return api;
}

export async function getApi(local: boolean, uid: string | null, seed: number | null, coins: number | null = null): Promise<FruitApi> {
  const store: Store = typeof localStorage !== 'undefined' ? localStorage : { getItem: () => null, setItem() {}, removeItem() {} };
  if (local || !uid) return createLocalApi(store, 'siafruit:local', Date.now, seed != null ? () => seed : undefined, coins);
  return createSupabaseApi(await worldSupabase(), uid, store);
}
