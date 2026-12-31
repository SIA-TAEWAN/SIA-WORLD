import type { SupabaseClient } from '@supabase/supabase-js';
import { LIVES, MAX_STAGE_SCORE, SEC_PER_TICK_MIN, STAGE_COUNT, WALK_RULES, ZODIAC, VerifyError, verifyRun, type EndWhy } from '../rules.ts';
import { loadCharacters, worldSupabase, type BuyCharacterResult } from './world.ts';
import { addRun, fnv, kstDay, localDay, missionView, normalizeMissions, type LocalMissions, type MissionView } from '../../../../supabase/functions/_shared/missions.ts';
import { MISSIONS } from '../../../../supabase/functions/_shared/walk/missions.ts';

export type { MissionView };

/**
 * 시아산책 서버 통신 (152_walk.sql · walk-finish). 화면은 이 파일의 WalkApi 만 쓴다.
 *
 *   getApi(local, uid)                 → WalkApi (local 이거나 uid 가 없으면 이 기기에만: createLocalApi)
 *   api.state()                        → WalkInfo  목숨 · 진행(cleared = 깬 판 수, 판 n 은 n ≤ cleared + 1 이면 열림) · 판별 최고 점수/별 ·
 *                                         끝없는 모드(endlessOpen · endlessBest m) · 쓸 수 있는 캐릭터(unlocked, 고양이는 ownedCat) · 순위.
 *                                         보관한 끝 기록이 있으면 먼저 보내 본다.
 *   api.start(stage | null, character) → StartResult { run, stage, seed, lives, nextLife }   stage null = 끝없는 모드.
 *                                         목숨 1개를 쓴다 (관리자는 안 줄어듦). 거절은 ApiError:
 *                                         'no lives' · 'locked stage' · 'locked endless' · 'locked character' · 'bad character' · 'bad stage'
 *   api.dailyStart(character)          → StartResult (+ day · dailyBest)   오늘의 도전 (walk_daily_start, 20261208032947_walk_daily_missions.sql):
 *                                         끝없는 산책을 그날 모두 같은 씨앗으로. 누구나, 목숨을 쓰지 않는다. 기록은 오늘의 도전 순위에만 (점수 = 거리 m).
 *   api.dailyStatus()                  → { day, best, place, total } | null   오늘 내 기록 (daily_ranking('walk'))
 *   api.missions()                     → MissionView   오늘의 미션 3개 + 내 진행 (mission_today('walk')). 보상은 walk-finish 가 판을 받을 때 서버가 준다
 *   api.finish(report)                 → FinishResult | null   판이 끝났을 때 (깸 · 시간 끝 · 끝없는 모드에서 걸림). daily · missions 포함
 *   api.giveUp(report)                 → FinishResult | null   그만둘 때: 그때까지의 기록을 보낸다 (서버는 포기 = 실패로 본다, 해피코인 1개)
 *                                         null = 보내지 못함 (기기에 보관했다가 다음 state() · finish() 때 다시 보낸다 → '나중에 다시 보낼게요').
 *                                         서버가 거절하면 throw 하지 않고 { verified: false, reason } (보관하지 않는다).
 *   api.flush()                        → 보관한 기록을 다시 보내고 보낸 수
 *   api.pendingCount()                 → 아직 못 보낸 기록 수
 *   api.rankings(mode, week?, limit?)  → RankRow[]  mode 'adventure'(판 최고 점수 합) | 'endless'(최고 거리 m), week = 이번 주(한국 시간 월요일부터)
 *   api.ownedCat()                     → 이 게임에서 고양이를 샀나 (못 읽으면 null)
 *   api.catProgress()                  → { have, need } 고양이 살 조건 (깬 지역 수 / 3)
 *   api.buyCat()                       → BuyCharacterResult (shared/characters.js buyCharacter('walk', 'cat'), 해피코인 80개)
 *
 *   RunReport = { run, log, rules: WALK_RULES }   log = LogWriter(rules.ts) 로 틱마다 입력을 적은 것 (판이 끝난 뒤 틱은 넣지 않는다)
 *   makeReport(start, log) 로 만들면 된다.
 *
 * 목숨 세기: livesNow(info 또는 start 결과, 받은 때 ms, 지금 ms) → { lives, next(초) } · fmtCountdown(초) → 'm:ss'
 * 테스트 모드(?local=1 &all=1 &coins=500 &reset=1): LOCAL_MODE · LOCAL_ALL · LOCAL_COINS · LOCAL_RESET
 */
export class ApiError extends Error {}

export interface WalkInfo {
  lives: number;
  /** 다음 목숨까지 초 (다 찼으면 0) */
  nextLife: number;
  maxLives: number;
  /** 깬 판 수 (= 깬 가장 뒤 판). 판 n 은 n ≤ cleared + 1 이면 열림 (관리자는 모두) */
  cleared: number;
  lastStage: number;
  /** 판 번호(글자) → 최고 점수 · 별 */
  best: Record<string, number>;
  stars: Record<string, number>;
  /** 최고 점수 합 (모험 랭킹 값) */
  total: number;
  /** 끝없는 모드 최고 거리 (m) */
  endlessBest: number;
  endlessOpen: boolean;
  /** 깬 지역 수 (cleared / 3) */
  regions: number;
  /** 쓸 수 있는 십이지 id (고양이는 ownedCat) */
  unlocked: string[];
  /** 칭호 ('첫걸음' = 1지역 깸) */
  title: string | null;
  /** 마지막에 고른 캐릭터 */
  character: string;
  siaCoins: number;
  isAdmin: boolean;
  rank: number | null;
  endlessRank: number | null;
  weekRank: number | null;
  weekEndlessRank: number | null;
  weekTotal: number;
  weekEndless: number;
  /** 아직 못 보낸 기록 수 */
  pending: number;
}
export interface StartResult {
  run: string;
  /** null = 끝없는 모드 */
  stage: number | null;
  /** 끝없는 모드 씨앗 (createRun({ endless: true, seed })) */
  seed: number;
  lives: number;
  nextLife: number;
  /** 오늘의 도전 판이면 그날 'YYYY-MM-DD' */
  day?: string;
  /** 오늘의 도전: 시작할 때 오늘 내 최고 (m, 없으면 null) */
  dailyBest?: number | null;
}
/** 오늘의 도전 결과 (walk_finish_verified 의 daily) */
export interface DailyResult { day: string; best: number | null; place: number | null; total: number; improved: boolean; late: boolean }
/** 오늘 내 오늘의 도전 기록 */
export interface DailyStatus { day: string; best: number | null; place: number | null; total: number }
export interface RunReport {
  run: string;
  log: string;
  rules: number;
}
export interface FinishResult {
  /** 서버가 다시 돌려 확인했나 (false 면 reason) */
  verified: boolean;
  reason?: string;
  result: 'clear' | 'fail';
  /** 'clear' · 'time' · 'fall' · 'hit' · 'fence' (끝없는 모드 울타리, 규칙 3) · 'quit' */
  why: EndWhy;
  stage: number | null;
  /** 판: 이번 점수 (실패는 0). 끝없는 모드: 거리 m */
  score: number;
  stars: number;
  /** 이 판의 최고 점수 · 별 (끝없는 모드는 최고 거리) */
  best: number;
  bestStars: number;
  newRecord: boolean;
  cleared: number;
  regions: number;
  unlocked: string[];
  /** 이번에 새로 연 띠 (없으면 null) */
  newUnlock: string | null;
  title: string | null;
  total: number;
  endlessBest: number;
  lives: number;
  nextLife: number;
  /** 깨서 목숨을 돌려받았나 */
  lifeBack: boolean;
  gotCoin: boolean;
  siaCoins: number;
  rank: number | null;
  endlessRank: number | null;
  weekRank: number | null;
  weekEndlessRank: number | null;
  ticks: number;
  misses: number;
  gold: number;
  timeLeft: number;
  /** 오늘의 도전 판이면 (아니면 null) */
  daily: DailyResult | null;
  /** 하루 미션 (서버가 이 판을 센 결과, 안 센 판이면 null) */
  missions: MissionView | null;
}
export interface RankRow { place: number; userId: string; nickname: string; value: number; achievedAt: string | null }
export type RankMode = 'adventure' | 'endless';

export interface WalkApi {
  state(): Promise<WalkInfo>;
  start(stage: number | null, character: string): Promise<StartResult>;
  dailyStart(character: string): Promise<StartResult>;
  dailyStatus(): Promise<DailyStatus | null>;
  missions(): Promise<MissionView>;
  finish(report: RunReport): Promise<FinishResult | null>;
  giveUp(report: RunReport): Promise<FinishResult | null>;
  flush(): Promise<number>;
  pendingCount(): number;
  rankings(mode: RankMode, week?: boolean, limit?: number): Promise<RankRow[]>;
  ownedCat(): Promise<boolean | null>;
  catProgress(): Promise<{ have: number; need: number } | null>;
  buyCat(): Promise<BuyCharacterResult>;
}

export interface Store { getItem(k: string): string | null; setItem(k: string, v: string): void; removeItem(k: string): void }

/** 서버 상식 검사 (152_walk.sql 의 _walk_const 와 같이 고친다 — tests/sql.test.ts) */
export const LIMITS = { rules: WALK_RULES, stages: STAGE_COUNT, maxScore: MAX_STAGE_SCORE, secPerTick: SEC_PER_TICK_MIN, maxHours: 6, catNeed: 3, livesMax: LIVES.max, regenSec: LIVES.regenSec } as const;

export const makeReport = (start: Pick<StartResult, 'run'>, log: string): RunReport => ({ run: start.run, log, rules: WALK_RULES });

/** 시간이 지나 찬 목숨 (서버 _walk_refill 과 같다). at = 다음 목숨이 차기 시작한 때(ms, 다 찼으면 null) */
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

/** 받은 { lives, nextLife } 에서 지금 목숨 · 다음까지 초 (화면 카운트다운용) */
export function livesNow(v: { lives: number; nextLife: number }, gotAt: number, now: number): { lives: number; next: number } {
  if (v.lives >= LIVES.max || v.nextLife <= 0) return { lives: Math.min(v.lives, LIVES.max), next: 0 };
  const at = gotAt - (LIVES.regenSec - v.nextLife) * 1000;
  const r = refill(v.lives, at, now);
  return { lives: r.lives, next: r.next };
}
/** 초 → 'm:ss' */
export const fmtCountdown = (sec: number): string => `${Math.floor(sec / 60)}:${String(Math.max(0, Math.floor(sec % 60))).padStart(2, '0')}`;

/** 쓸 수 있는 십이지 (서버 _walk_unlocked 와 같다): 쥐 + 깬 지역의 띠 */
export const unlockedZodiac = (cleared: number, admin = false): string[] => ZODIAC.filter((_, i) => admin || i === 0 || cleared >= 3 * (i + 1));
/** 판 n 이 열렸나 */
export const stageOpen = (info: Pick<WalkInfo, 'cleared' | 'isAdmin'>, n: number): boolean => info.isAdmin || n <= info.cleared + 1;

const loc = typeof location !== 'undefined' ? location : null;
const params = new URLSearchParams(loc?.search ?? '');
/** 테스트 모드(?local=1): 개발 서버·내 컴퓨터에서만 로그인 없이, 진행은 이 기기에만 */
export const LOCAL_MODE = !!loc && params.get('local') === '1' && (import.meta.env.DEV || ['localhost', '127.0.0.1'].includes(loc.hostname));
/** 테스트 모드에서 모든 판 · 캐릭터 열기 · 목숨 무제한 (&all=1, 관리자처럼) */
export const LOCAL_ALL = LOCAL_MODE && params.get('all') === '1';
export const LOCAL_COINS = LOCAL_MODE && params.get('coins') ? Math.max(0, Number(params.get('coins')) || 0) : null;
export const LOCAL_RESET = LOCAL_MODE && params.get('reset') === '1';

// ---------- 서버 ----------

const RPC_TIMEOUT_MS = 10_000;
const FN_TIMEOUT_MS = 20_000;
const PENDING_MAX = 20;

interface Answer {
  data: unknown;
  error: { message: string; context?: { status?: number; json?: () => Promise<unknown> } } | null;
}
/** 시험에서 흉내 낼 수 있는 만큼만 (SupabaseClient 도 맞는다) */
export interface ServerClient {
  rpc(fn: string, args?: Record<string, unknown>): PromiseLike<Answer>;
  functions: { invoke(name: string, opts: { body: unknown }): Promise<Answer> };
  from(table: string): { select(cols: string): { eq(c: string, v: unknown): { order(c: string, o: { ascending: boolean }): { limit(n: number): PromiseLike<Answer> } } } };
}

/** 서버가 일부러 거절한 까닭 — 다시 보내도 소용없다 */
const REJECTS = [
  'game closed', 'already finished', 'too fast', 'too late', 'no run', 'old rules', 'no level', 'after end', 'too long', 'no lives',
  'locked stage', 'locked endless', 'locked character', 'need login', 'bad ',
];
export const rejectOf = (msg: string): string | null => {
  const w = REJECTS.find(x => msg.includes(x));
  return w ? (w === 'bad ' ? (msg.match(/bad \w+/)?.[0] ?? 'bad log') : w) : null;
};

const withTimeout = <T>(p: PromiseLike<T>, ms: number) =>
  Promise.race([Promise.resolve(p), new Promise<T>((_, rej) => setTimeout(() => rej(new Error('timeout')), ms))]);

const num = (v: unknown, d = 0) => (typeof v === 'number' && Number.isFinite(v) ? v : typeof v === 'string' && v !== '' && Number.isFinite(Number(v)) ? Number(v) : d);
const numOrNull = (v: unknown) => (v == null ? null : num(v));
const rec = (v: unknown): Record<string, number> => {
  const out: Record<string, number> = {};
  if (v && typeof v === 'object') for (const [k, x] of Object.entries(v as Record<string, unknown>)) out[k] = num(x);
  return out;
};
const strs = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []);

export function normalizeInfo(d: unknown, pending = 0): WalkInfo {
  const o = (d ?? {}) as Record<string, unknown>;
  return {
    lives: num(o.lives), nextLife: num(o.nextLife), maxLives: num(o.maxLives, LIVES.max), cleared: num(o.cleared), lastStage: num(o.lastStage, STAGE_COUNT),
    best: rec(o.best), stars: rec(o.stars), total: num(o.total), endlessBest: num(o.endlessBest), endlessOpen: o.endlessOpen === true,
    regions: num(o.regions), unlocked: strs(o.unlocked).length ? strs(o.unlocked) : ['rat'], title: typeof o.title === 'string' ? o.title : null,
    character: typeof o.character === 'string' ? o.character : 'rat', siaCoins: num(o.siaCoins), isAdmin: o.isAdmin === true,
    rank: numOrNull(o.rank), endlessRank: numOrNull(o.endlessRank), weekRank: numOrNull(o.weekRank), weekEndlessRank: numOrNull(o.weekEndlessRank),
    weekTotal: num(o.weekTotal), weekEndless: num(o.weekEndless), pending,
  };
}
export function normalizeFinish(d: unknown): FinishResult {
  const o = (d ?? {}) as Record<string, unknown>;
  return {
    verified: o.verified !== false, result: o.result === 'clear' ? 'clear' : 'fail', why: (typeof o.why === 'string' ? o.why : '') as EndWhy,
    stage: numOrNull(o.stage), score: num(o.score), stars: num(o.stars), best: num(o.best), bestStars: num(o.bestStars), newRecord: o.newRecord === true,
    cleared: num(o.cleared), regions: num(o.regions), unlocked: strs(o.unlocked), newUnlock: typeof o.newUnlock === 'string' ? o.newUnlock : null,
    title: typeof o.title === 'string' ? o.title : null, total: num(o.total), endlessBest: num(o.endlessBest), lives: num(o.lives), nextLife: num(o.nextLife),
    lifeBack: o.lifeBack === true, gotCoin: o.gotCoin === true, siaCoins: num(o.siaCoins),
    rank: numOrNull(o.rank), endlessRank: numOrNull(o.endlessRank), weekRank: numOrNull(o.weekRank), weekEndlessRank: numOrNull(o.weekEndlessRank),
    ticks: num(o.ticks), misses: num(o.misses), gold: num(o.gold), timeLeft: num(o.timeLeft),
    daily: normalizeDaily(o.daily), missions: normalizeMissions(MISSIONS, o.missions),
    ...(typeof o.reason === 'string' ? { reason: o.reason } : {}),
  };
}
export function normalizeDaily(d: unknown): DailyResult | null {
  if (!d || typeof d !== 'object') return null;
  const o = d as Record<string, unknown>;
  if (typeof o.day !== 'string') return null;
  return { day: o.day, best: numOrNull(o.best), place: numOrNull(o.place), total: num(o.total), improved: o.improved === true, late: o.late === true };
}
/** daily_ranking 답 → 오늘 내 기록 */
export function normalizeDailyStatus(d: unknown): DailyStatus | null {
  if (!d || typeof d !== 'object') return null;
  const o = d as Record<string, unknown>;
  const day = typeof o.day === 'string' ? o.day : null;
  if (!day) return null;
  const mine = o.mine && typeof o.mine === 'object' ? (o.mine as Record<string, unknown>) : null;
  return { day, best: mine ? numOrNull(mine.score) : null, place: mine ? numOrNull(mine.place) : null, total: num(o.total) };
}
const rejected = (reason: string): FinishResult => ({ ...normalizeFinish({}), verified: false, reason });

export function createSupabaseApi(sb: SupabaseClient | ServerClient, uid: string, store: Store): WalkApi {
  const c = sb as unknown as ServerClient;
  const pKey = `siawalk:pending:${uid}`;
  const readPending = (): RunReport[] => {
    try {
      const v = JSON.parse(store.getItem(pKey) ?? '[]');
      return Array.isArray(v) ? v.filter(r => r && typeof r.run === 'string' && typeof r.log === 'string') : [];
    } catch { return []; }
  };
  const writePending = (list: RunReport[]) => {
    try {
      if (!list.length) store.removeItem(pKey);
      else store.setItem(pKey, JSON.stringify(list.slice(-PENDING_MAX)));
    } catch { /* 보관하지 못해도 게임은 계속 */ }
  };
  const call = async (fn: string, args?: Record<string, unknown>) => {
    const res = await withTimeout(c.rpc(fn, args), RPC_TIMEOUT_MS);
    if (res.error) {
      const why = rejectOf(res.error.message);
      throw why ? new ApiError(why) : new Error(res.error.message);
    }
    return res.data;
  };
  const send = async (r: RunReport): Promise<FinishResult> => {
    const res = await withTimeout(c.functions.invoke('walk-finish', { body: { runId: r.run, log: r.log, rules: r.rules } }), FN_TIMEOUT_MS);
    if (res.error) {
      const status = res.error.context?.status;
      let msg = res.error.message;
      try {
        const j = (await res.error.context?.json?.()) as { error?: string } | undefined;
        if (j?.error) msg = j.error;
      } catch { /* 그대로 */ }
      // 401(로그인 만료)은 다시 로그인한 뒤 보낼 수 있게 보관한다. 우리 함수가 알려 준 까닭일 때만 버린다
      const why = status && status < 500 && status !== 401 ? rejectOf(msg) : null;
      throw why ? new ApiError(why) : new Error(msg);
    }
    return normalizeFinish(res.data);
  };
  let chain: Promise<unknown> = Promise.resolve();
  const results = new Map<string, FinishResult>();
  const flush = (): Promise<number> => {
    const p = chain.then(async () => {
      let n = 0;
      for (const r of readPending()) {
        try {
          results.set(r.run, await send(r));
          n++;
        } catch (e) {
          if (!(e instanceof ApiError)) break;
          // 'already finished' = 답만 못 받았던 판 (서버에는 이미 있음)
          results.set(r.run, rejected(e.message));
        }
        writePending(readPending().filter(x => x.run !== r.run));
      }
      return n;
    });
    chain = p.catch(() => 0);
    return p;
  };
  const end = async (report: RunReport): Promise<FinishResult | null> => {
    writePending([...readPending().filter(x => x.run !== report.run), report]);
    // 기기 저장이 꽉 차(막혀) 보관 목록에 못 적었으면 flush 가 이 판을 모른다 → 직접 한 번 보낸다 (실패하면 다시 보낼 수 없음)
    if (!readPending().some(x => x.run === report.run)) {
      const p = chain.then(async () => {
        try { results.set(report.run, await send(report)); } catch (e) { if (e instanceof ApiError) results.set(report.run, rejected(e.message)); }
      });
      chain = p.catch(() => 0);
      await p.catch(() => 0);
    }
    await flush().catch(() => 0);
    const out = results.get(report.run);
    results.delete(report.run);
    return out ?? null;
  };
  return {
    async state() {
      if (readPending().length) await flush().catch(() => 0);
      return normalizeInfo(await call('walk_state'), readPending().length);
    },
    async start(stage, character) {
      // p_rules: 서버의 규칙 판과 다르면(탭을 연 뒤 새 규칙이 배포됐다) 목숨을 쓰기 전에 'old rules' 로 거절된다
      const d = (await call('walk_start', { p_stage: stage, p_character: character, p_rules: WALK_RULES })) as Record<string, unknown>;
      const run = String(d?.run ?? '');
      if (!run) throw new Error('no run');
      return { run, stage: numOrNull(d.stage), seed: num(d.seed), lives: num(d.lives), nextLife: num(d.nextLife) };
    },
    async dailyStart(character) {
      const d = (await call('walk_daily_start', { p_character: character, p_rules: WALK_RULES })) as Record<string, unknown>;
      const run = String(d?.run ?? '');
      if (!run) throw new Error('no run');
      return {
        run, stage: null, seed: num(d.seed), lives: num(d.lives), nextLife: num(d.nextLife),
        day: typeof d.day === 'string' ? d.day : kstDay(Date.now()), dailyBest: numOrNull(d.best),
      };
    },
    async dailyStatus() {
      return normalizeDailyStatus(await call('daily_ranking', { p_game: 'walk', p_day: null }));
    },
    async missions() {
      const m = normalizeMissions(MISSIONS, await call('mission_today', { p_game: 'walk' }));
      if (!m) throw new Error('bad missions');
      return m;
    },
    finish: end,
    giveUp: end,
    flush,
    pendingCount: () => readPending().length,
    async rankings(mode, week = false, limit = 50) {
      const res = await withTimeout(c.from(week ? 'walk_weekly_ranking' : 'walk_ranking').select('user_id, nickname, value, achieved_at, place').eq('mode', mode).order('place', { ascending: true }).limit(limit), RPC_TIMEOUT_MS);
      if (res.error) throw new Error(res.error.message);
      return (Array.isArray(res.data) ? res.data : []).map((r: Record<string, unknown>) => ({
        place: num(r.place), userId: String(r.user_id ?? ''), nickname: String(r.nickname ?? ''), value: num(r.value), achievedAt: typeof r.achieved_at === 'string' ? r.achieved_at : null,
      }));
    },
    async ownedCat() {
      const m = await loadCharacters();
      const list = await m.loadOwnedCharacters('walk', true);
      return list == null ? null : list.includes('cat');
    },
    async catProgress() {
      const m = await loadCharacters();
      const p = await m.loadCharacterProgress('walk');
      return p ? { have: p.have, need: p.need } : null;
    },
    async buyCat() {
      const m = await loadCharacters();
      return m.buyCharacter('walk', 'cat');
    },
  };
}

// ---------- 테스트 모드 (이 기기에만) ----------

export interface LocalOptions { all?: boolean; coins?: number | null; reset?: boolean; now?: () => number }
interface LocalRow {
  lives: number; livesAt: number | null; cleared: number; best: Record<string, number>; stars: Record<string, number>;
  endlessBest: number; character: string; siaCoins: number; cat: boolean;
  runs: Record<string, { stage: number | null; seed: number; at: number; day?: string }>;
  /** 오늘의 도전: 날 → 그날 최고 m (오늘 것만 남긴다) */
  daily?: Record<string, number>;
  /** 하루 미션 (서버 _mission_add 와 같은 셈) */
  mis?: LocalMissions;
}
/** 테스트 모드의 오늘의 길 씨앗 (서버는 _daily_seed 의 md5 — 값은 달라도 그날 모두 같은 길이면 된다) */
export const localDailySeed = (day: string) => fnv(`walk:${day}`) & 0x7fffffff;

export function createLocalApi(store: Store, key = 'siawalk:local', opts: LocalOptions = {}): WalkApi {
  const now = opts.now ?? (() => Date.now());
  const admin = !!opts.all;
  const fresh = (): LocalRow => ({ lives: LIVES.max, livesAt: null, cleared: 0, best: {}, stars: {}, endlessBest: 0, character: 'rat', siaCoins: 0, cat: false, runs: {} });
  const read = (): LocalRow => {
    try {
      const v = JSON.parse(store.getItem(key) ?? 'null');
      if (v && typeof v === 'object') return { ...fresh(), ...v };
    } catch { /* 새로 */ }
    return fresh();
  };
  const write = (r: LocalRow) => { try { store.setItem(key, JSON.stringify(r)); } catch { /* 그대로 */ } };
  if (opts.reset) store.removeItem(key);
  if (opts.coins != null) { const r = read(); r.siaCoins = opts.coins; write(r); }
  const fill = (r: LocalRow) => { const f = refill(r.lives, r.livesAt, now()); r.lives = f.lives; r.livesAt = f.at; return f.next; };
  const total = (r: LocalRow) => Object.values(r.best).reduce((a, b) => a + b, 0);
  const info = (r: LocalRow, next: number): WalkInfo => ({
    lives: r.lives, nextLife: next, maxLives: LIVES.max, cleared: r.cleared, lastStage: STAGE_COUNT, best: { ...r.best }, stars: { ...r.stars },
    total: total(r), endlessBest: r.endlessBest, endlessOpen: admin || r.cleared >= STAGE_COUNT, regions: Math.floor(r.cleared / 3),
    unlocked: unlockedZodiac(r.cleared, admin), title: r.cleared >= 3 ? '첫걸음' : null, character: r.character, siaCoins: r.siaCoins, isAdmin: admin,
    rank: null, endlessRank: null, weekRank: null, weekEndlessRank: null, weekTotal: total(r), weekEndless: r.endlessBest, pending: 0,
  });
  const end = async (report: RunReport): Promise<FinishResult | null> => {
    const r = read();
    const run = r.runs[report.run];
    if (!run) return rejected('no run');
    let v;
    try {
      v = verifyRun({ stage: run.stage, seed: run.seed }, { log: report.log, rules: report.rules });
    } catch (e) {
      if (e instanceof VerifyError) { delete r.runs[report.run]; write(r); return rejected(e.message); }
      throw e;
    }
    if ((now() - run.at) / 1000 < v.ticks * SEC_PER_TICK_MIN) return rejected('too fast');
    delete r.runs[report.run];
    fill(r);
    const regs0 = Math.floor(r.cleared / 3);
    let newRecord = false;
    let lifeBack = false;
    let daily: DailyResult | null = null;
    if (run.day) {
      // 오늘의 도전: 끝없는 산책 최고 거리는 그대로, 그날 최고만
      const old = r.daily?.[run.day];
      const improved = old == null || v.distance > old;
      if (improved) r.daily = { [run.day]: v.distance };
      newRecord = improved;
      const best = r.daily?.[run.day] ?? null;
      daily = { day: run.day, best, place: best == null ? null : 1, total: best == null ? 0 : 1, improved, late: false };
    } else if (run.stage != null && v.result === 'clear') {
      const k = String(run.stage);
      if (v.score > (r.best[k] ?? -1)) { r.best[k] = v.score; newRecord = true; }
      r.stars[k] = Math.max(r.stars[k] ?? 0, v.stars);
      r.cleared = Math.max(r.cleared, run.stage);
      r.lives = Math.min(LIVES.max, r.lives + 1);
      if (r.lives >= LIVES.max) r.livesAt = null;
      lifeBack = true;
    } else if (run.stage == null) {
      newRecord = v.distance > 0 && v.distance > r.endlessBest;
      r.endlessBest = Math.max(r.endlessBest, v.distance);
    }
    r.siaCoins++;
    // 하루 미션 (확인된 판 모두)
    const m = localDay(r.mis, kstDay(now()));
    const added = addRun(MISSIONS, m, v.stats);
    r.mis = m;
    r.siaCoins += added.gain;
    const next = fill(r);
    write(r);
    const regs1 = Math.floor(r.cleared / 3);
    return {
      verified: true, result: v.result, why: v.why, stage: run.stage, score: v.score, stars: v.stars,
      best: run.stage == null ? r.endlessBest : r.best[String(run.stage)] ?? 0, bestStars: run.stage == null ? 0 : r.stars[String(run.stage)] ?? 0,
      newRecord, cleared: r.cleared, regions: regs1, unlocked: unlockedZodiac(r.cleared, admin),
      newUnlock: regs1 > regs0 && regs1 >= 2 ? ZODIAC[regs1 - 1] : null, title: r.cleared >= 3 ? '첫걸음' : null, total: total(r), endlessBest: r.endlessBest,
      lives: r.lives, nextLife: next, lifeBack, gotCoin: true, siaCoins: r.siaCoins, rank: null, endlessRank: null, weekRank: null, weekEndlessRank: null,
      ticks: v.ticks, misses: v.misses, gold: v.gold, timeLeft: v.timeLeft, daily, missions: added.view,
    };
  };
  return {
    async state() { const r = read(); const next = fill(r); write(r); return info(r, next); },
    async start(stage, character) {
      const r = read();
      if (stage != null && !(Number.isInteger(stage) && stage >= 1 && stage <= STAGE_COUNT)) throw new ApiError('bad stage');
      if (character === 'cat') { if (!r.cat) throw new ApiError('locked character'); }
      else if (!(ZODIAC as readonly string[]).includes(character)) throw new ApiError('bad character');
      else if (!unlockedZodiac(r.cleared, admin).includes(character)) throw new ApiError('locked character');
      if (!admin) {
        if (stage == null && r.cleared < STAGE_COUNT) throw new ApiError('locked endless');
        if (stage != null && stage > r.cleared + 1) throw new ApiError('locked stage');
      }
      let next = fill(r);
      if (!admin) {
        if (r.lives < 1) throw new ApiError('no lives');
        r.lives--;
        if (r.livesAt == null) { r.livesAt = now(); next = LIVES.regenSec; }
      }
      const run = 'local-' + now().toString(36) + '-' + Math.floor(Math.random() * 1e9).toString(36);
      const seed = Math.floor(Math.random() * 2147483647);
      r.runs = Object.fromEntries(Object.entries(r.runs).slice(-10));
      r.runs[run] = { stage, seed, at: now() };
      r.character = character;
      write(r);
      return { run, stage, seed, lives: r.lives, nextLife: next };
    },
    async dailyStart(character) {
      const r = read();
      if (character === 'cat') { if (!r.cat) throw new ApiError('locked character'); }
      else if (!(ZODIAC as readonly string[]).includes(character)) throw new ApiError('bad character');
      else if (!unlockedZodiac(r.cleared, admin).includes(character)) throw new ApiError('locked character');
      const next = fill(r);
      const day = kstDay(now());
      const run = 'local-' + now().toString(36) + '-' + Math.floor(Math.random() * 1e9).toString(36);
      r.runs = Object.fromEntries(Object.entries(r.runs).slice(-10));
      r.runs[run] = { stage: null, seed: localDailySeed(day), at: now(), day };
      r.character = character;
      write(r);
      return { run, stage: null, seed: localDailySeed(day), lives: r.lives, nextLife: next, day, dailyBest: r.daily?.[day] ?? null };
    },
    async dailyStatus() {
      const day = kstDay(now());
      const best = read().daily?.[day] ?? null;
      return { day, best, place: best == null ? null : 1, total: best == null ? 0 : 1 };
    },
    async missions() {
      const m = localDay(read().mis, kstDay(now()));
      return missionView(MISSIONS, m.day, m.stats, m.done, m.bonus, m.coins, 0, []);
    },
    finish: end,
    giveUp: end,
    async flush() { return 0; },
    pendingCount: () => 0,
    async rankings(mode) {
      const r = read();
      const value = mode === 'adventure' ? total(r) : r.endlessBest;
      return value > 0 ? [{ place: 1, userId: 'local', nickname: '나', value, achievedAt: null }] : [];
    },
    async ownedCat() { return read().cat; },
    async catProgress() { return { have: Math.min(3, Math.floor(read().cleared / 3)), need: 3 }; },
    async buyCat() {
      const r = read();
      if (r.cat) return { ok: false, reason: 'owned', siaCoins: r.siaCoins, price: 80 };
      if (Math.floor(r.cleared / 3) < 3 && !admin) return { ok: false, reason: 'condition', have: Math.floor(r.cleared / 3), need: 3, siaCoins: r.siaCoins, price: 80 };
      if (r.siaCoins < 80) return { ok: false, reason: 'coin', siaCoins: r.siaCoins, price: 80 };
      r.siaCoins -= 80;
      r.cat = true;
      write(r);
      return { ok: true, siaCoins: r.siaCoins, price: 80 };
    },
  };
}

const memStore = (): Store => {
  const m = new Map<string, string>();
  return { getItem: k => m.get(k) ?? null, setItem: (k, v) => void m.set(k, v), removeItem: k => void m.delete(k) };
};

export async function getApi(local: boolean, uid: string | null, opts: LocalOptions = {}): Promise<WalkApi> {
  let store: Store;
  try { store = typeof localStorage !== 'undefined' ? localStorage : memStore(); } catch { store = memStore(); }
  if (local || !uid) return createLocalApi(store, 'siawalk:local', opts);
  return createSupabaseApi(await worldSupabase(), uid, store);
}
