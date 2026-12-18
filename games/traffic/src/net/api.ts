import type { SupabaseClient } from '@supabase/supabase-js';
import { TRAFFIC_LEVELS, TRAFFIC_RULES, LEVELS, VerifyError, verifyRun } from '../rules.ts';
import { THEME_IDS, THEME_PRICE } from '../ui/theme-data.ts';
import { worldSupabase } from './world.ts';
import { addRun, kstDay, localDay, missionView, normalizeMissions, type LocalMissions, type MissionView } from '../../../../supabase/functions/_shared/missions.ts';
import { MISSIONS, runStats } from '../../../../supabase/functions/_shared/traffic/missions.ts';

export type { MissionView };

/**
 * 시아트래픽 서버 통신 (PRD 9, 146_traffic.sql · traffic-finish). 화면은 이 파일의 TrafficApi 만 쓴다.
 *
 *   getApi(local, uid, opts?)            → TrafficApi (local 이거나 uid 가 없으면 이 기기에만: createLocalApi)
 *   api.state()                          → TrafficInfo   { stage, cleared, lastStage, siaCoins, weekCleared, weekTop, isAdmin, pending, lost }
 *                                           보관한 기록을 먼저 보내 보고, 그래도 남으면 그만큼 앞선 판을 stage 로 알려 준다.
 *                                           lost = 지난번 알린 뒤로 서버가 받지 않아 버린 보관 기록 수 ('기록 N개를 서버가 받지 않아 M판부터 다시 해요').
 *                                           보관 기록 하나가 거절되면 그 뒤에 기기에서 이어서 깬 판(run 없음)은 서버가 받을 수 없어 같이 버린다.
 *                                           stage > lastStage 이면 모든 판을 깬 것 ('모든 판을 깼어요!' 화면).
 *                                           lastStage > LEVELS.length 이면 기기 판 목록이 옛것 → 새로 고침 안내.
 *   api.start(stage?)                    → StartResult { run, stage, test, offline }
 *                                           판 번호는 서버가 정한다. stage 를 주면 관리자 시험 판 (isAdmin 만, 진행 · 랭킹 · 해피코인에 안 들어감).
 *                                           보관한 기록이 남아 있으면(통신이 안 됨) 서버에 묻지 않고 그다음 판을 기기에서 바로 연다 (offline).
 *                                           모든 판을 깼으면 ApiError('all cleared').
 *                                           같은 판의 안 끝난 판이 서버에 있으면(12시간 안) 같은 run 을 돌려준다 ([이어서] 로 깬 판이 '너무 빠름'에 걸리지 않게).
 *                                           화면은 run 이 저장한 누르기 기록의 run 과 같을 때만 기록을 되살린다 (resume.ts resumeFits).
 *   api.keep(report)                     → 깨는 연출 전에 기록을 먼저 기기에 보관 (연출 중에 앱을 닫아도 남게). 시험 판은 보관하지 않는다.
 *   api.finish(report)                   → FinishResult | null
 *                                           null = 보내지 못함 (보관해 두고 다음에 들어올 때 · 다음 판을 깰 때 순서대로 다시 보낸다 → '나중에 다시 보낼게요').
 *                                           서버가 거절하면 throw 하지 않고 { verified: false, reason, lost } (서버 진행으로 stage 를 맞춰 준다).
 *                                           답만 못 받았던 판을 다시 보내 'already finished' · 'wrong stage' 가 와도 서버 진행이 이미 그 판을 넘었으면 받은 것으로 친다.
 *   api.flush()                          → 보관한 기록을 순서대로 다시 보내고 보낸 수
 *   api.pendingCount()                   → 아직 못 보낸 기록 수
 *   api.claimOwed()                      → OwedResult { paid, owed, siaCoins } (151_traffic_pay_owed.sql traffic_claim_owed: 다 깬 뒤 밀린 판 코인 하나씩.
 *                                           15초 · 하루 100개 한도로 못 받으면 paid = false, owed = 남은 밀린 판 수)
 *   api.themes() / buyTheme(id) / setTheme(id) → 시아블록과 같은 모양 (ThemeInfo · BuyThemeResult · 지금 테마 id)
 *   api.leagueStatus()                   → LeagueStatus | null (퍼즐 주간리그 puzzle_league_status: 이번 주 리그 게임이 시아트래픽일 때만, 테스트 모드 · 못 읽음은 null).
 *                                           보내지 못하고 보관한 리그 판 기록이 있으면 먼저 보내 본다.
 *   api.leagueStart()                    → LeagueStart (puzzle_league_start('traffic'): 그 주 스테이지의 시험 판(test + league). 끝내지 않은 판은 같은 run · resume
 *                                           · 처음 시작 시각 그대로. 이미 한 도전이면 Error('league played') — 글자는 shared/puzzle-league.js puzzleLeagueErrorText)
 *                                           리그 판은 시험 판과 같은 길로 끝낸다: makeReport(leagueStart 결과, log) → finish → 결과의 league { recorded, timeMs, moves, place, total, late }.
 *                                           결과의 stage · cleared 는 보통 진행(그대로)이다 — 리그 판은 진행 · 랭킹 · 해피코인에 들어가지 않는다.
 *                                           보내지 못하면(null) 리그 기록만 따로 보관해 두고 다음 leagueStatus() 때 다시 보낸다 (보통 판 보관 목록과 섞지 않는다).
 *
 *   RunReport = { run, stage, log, rules: TRAFFIC_RULES, levels: TRAFFIC_LEVELS, test? }   log = '0r,3u' 꼴 누르기 기록 (logOf(state), 형식은 _shared/traffic/config.ts)
 *   makeReport(start, log) 로 만들면 된다.
 *
 * 하던 판 이어하기(기기에만)는 ./resume.ts (saveResume · loadResume · clearResume).
 * 테스트 모드 주소 값(?local=1 &stage= &coins= &reset=1 &solve=1)은 ./local.ts:
 *   getApi(LOCAL_MODE, user?.userId ?? null, { stage: LOCAL_STAGE, coins: LOCAL_COINS, reset: LOCAL_RESET })
 * 공통 모듈(로그인 · 랭킹 창 · 소리 · 접속 인원)은 ./world.ts (시아상자와 같은 이름, 랭킹 탭 'traffic', 채널 'traffic-lobby').
 */
export class ApiError extends Error {}

export interface WeekTop { name: string; cleared: number }
export interface TrafficInfo {
  /** 지금 할 판 (stage > lastStage 이면 다 깸) */
  stage: number;
  /** 지금까지 깬 판 수 */
  cleared: number;
  /** 서버에 있는 마지막 판 번호 (= 판 개수) */
  lastStage: number;
  siaCoins: number;
  /** 이번 주에 깬 판 수 */
  weekCleared: number;
  /** 이번 주 1등 (아직 없으면 null) */
  weekTop: WeekTop | null;
  /** 관리자 (아무 판이나 시험) */
  isAdmin: boolean;
  /** 아직 서버에 못 보낸 깬 판 수 (stage · cleared 에는 이미 더해 둠) */
  pending: number;
  /** 지난번 알린 뒤로 서버가 받지 않아 버린 보관 기록 수 (한 번만 알려 준다) */
  lost: number;
}
export interface StartResult {
  run: string;
  stage: number;
  /** 관리자 시험 판 (진행 · 랭킹 · 해피코인에 안 들어감) */
  test: boolean;
  /** 서버에 묻지 못하고 기기에서 연 판 (앞 판 기록을 보낸 뒤에 서버가 확인) */
  offline: boolean;
  /** 퍼즐 주간리그 판 (test 이기도 하다) */
  league?: boolean;
}
/** 퍼즐 주간리그 내 도전 (puzzle_league_status 의 me) */
export interface LeagueMe {
  started: boolean; finished: boolean; recorded: boolean;
  timeMs: number | null; moves: number | null; place: number | null; total: number;
  resumable: boolean; startedAt: string | null;
}
/** 이번 주 퍼즐 주간리그 (이 게임이 리그 게임일 때만). 나머지 값(endsAt · prizes · participants …)은 서버 그대로 — shared/puzzle-league.js 가 읽는다 */
export interface LeagueStatus {
  active: true; game: string; stage: number; settled: boolean; open: boolean; me: LeagueMe | null;
  [k: string]: unknown;
}
/** 리그 판 시작: 보통 StartResult (test · league) + 시작 시각 (서버, ms) · 이어하기인지 */
export interface LeagueStart extends StartResult {
  league: true;
  startedAt: number;
  resume: boolean;
}
/** 리그 판 결과 (traffic_finish_verified 의 league) */
export interface LeagueResult {
  recorded: boolean; finished: boolean; late: boolean;
  timeMs: number | null; moves: number | null; place: number | null; total: number;
  [k: string]: unknown;
}
export interface RunReport {
  run: string;
  stage: number;
  /** 누르기 기록 '0r,3u,1d' */
  log: string;
  rules: number;
  levels: number;
  test?: boolean;
  /** 퍼즐 주간리그 판 */
  league?: boolean;
}
export type RejectReason = string;
export interface FinishResult {
  /** 서버가 다시 돌려 깬 것을 확인했나 (false 면 reason) */
  verified: boolean;
  /** 이제 할 판 (서버 진행) */
  stage: number;
  cleared: number;
  /** 전체 · 이번 주 순위 (없으면 null) */
  rank: number | null;
  weekRank: number | null;
  /** 이번 판으로 해피코인을 받았나 (15초 · 하루 100개 제한으로 못 받을 수 있음) */
  gotCoin: boolean;
  siaCoins: number;
  /** 서버가 다시 돌려 센 누른 수 · 부딪힌 수 */
  taps: number;
  bumps: number;
  /** 관리자 시험 판 */
  test: boolean;
  /** 하루 미션 진행 (깬 판만 센다, 시험 판 · 거절 · 다시 보낸 판의 '이미 받음' 은 없음) */
  missions?: MissionView | null;
  /** 거절 까닭 ('wrong stage' · 'bad move' · 'not solved' · 'old rules' …) */
  reason?: RejectReason;
  /** 거절일 때: 이번 판을 포함해 서버가 받지 않아 버린 보관 기록 수 (앞 판이 거절되면 그 뒤에 이어서 깬 판도 버린다) */
  lost?: number;
  /** 퍼즐 주간리그 판 결과 (리그 판일 때만) */
  league?: LeagueResult;
}
/** 테마: 산 것 · 지금 쓰는 것 ('basic' 은 누구나) */
export interface ThemeInfo { owned: string[]; current: string; price: number; siaCoins: number }
export interface BuyThemeResult extends ThemeInfo { ok: boolean; reason?: 'owned' | 'coin' }
import type { OwedResult } from './owed.ts';
export type { OwedResult } from './owed.ts';

export interface TrafficApi {
  state(): Promise<TrafficInfo>;
  start(stage?: number): Promise<StartResult>;
  finish(report: RunReport): Promise<FinishResult | null>;
  flush(): Promise<number>;
  keep(report: RunReport): void;
  pendingCount(): number;
  claimOwed(): Promise<OwedResult>;
  themes(): Promise<ThemeInfo>;
  buyTheme(id: string): Promise<BuyThemeResult>;
  setTheme(id: string): Promise<string>;
  leagueStatus(): Promise<LeagueStatus | null>;
  leagueStart(): Promise<LeagueStart>;
  /** 리그 판에서 하트를 다 잃음: 기록 없이 이번 주 도전 끝 (서버에는 보내지 않는다 — 시작만 한 도전으로 남는다).
   *  이 기기에 적어 두고 leagueStatus() 가 그 도전을 이어하기 없는 끝난 도전으로 보여 준다 */
  leagueFail(start: Pick<LeagueStart, 'startedAt'>): void;
  /** 오늘의 미션 + 내 진행 (mission_today('traffic'), 20261207085547_puzzle_missions_cleanup.sql) */
  missions(): Promise<MissionView>;
}

export interface Store { getItem(k: string): string | null; setItem(k: string, v: string): void; removeItem(k: string): void }

/** 상식 검사: 누른 수 × 0.15초보다 빨리 깰 수 없다 (서버 146_traffic.sql 의 _traffic_const 와 같이 고친다 — tests/sql.test.ts) */
export const LIMITS = { secPerTap: 0.15, maxHours: 24 } as const;
/** 안 끝난 같은 판을 다시 주는 때 (서버 traffic_start 의 12시간과 같다. 다시 준 판도 maxHours 까지 넉넉히 남게) */
export const REUSE_HOURS = 12;

/** 깬 판 기록 만들기 */
export const makeReport = (start: Pick<StartResult, 'run' | 'stage' | 'test' | 'league'>, log: string): RunReport =>
  ({ run: start.run, stage: start.stage, log, rules: TRAFFIC_RULES, levels: TRAFFIC_LEVELS, ...(start.test ? { test: true } : {}), ...(start.league ? { league: true, test: true } : {}) });

/** 퍼즐 주간리그 게임 id (SQL _pleague_games) */
export const LEAGUE_GAME = 'traffic';

/** 이번 주 (월요일 시작, 한국 시간) 첫날 'YYYY-MM-DD' */
export function weekOf(ms: number): string {
  const k = new Date(ms + 9 * 3600_000);
  const dow = (k.getUTCDay() + 6) % 7;
  const mon = new Date(Date.UTC(k.getUTCFullYear(), k.getUTCMonth(), k.getUTCDate() - dow));
  return mon.toISOString().slice(0, 10);
}

const memStore = (): Store => { const m = new Map<string, string>(); return { getItem: k => m.get(k) ?? null, setItem: (k, v) => void m.set(k, v), removeItem: k => void m.delete(k) }; };

// ---------- 테스트 모드 (이 기기에만) ----------

export interface LocalOptions {
  now?: () => number;
  /** 이 판부터 (&stage=) */
  stage?: number | null;
  /** 해피코인 (&coins=) */
  coins?: number | null;
  /** 진행 지우기 (&reset=1) */
  reset?: boolean;
  /** 관리자처럼 아무 판이나 시험 (기본 true: 테스트 모드는 시험하는 곳) */
  admin?: boolean;
  /** 판 목록 (시험용) */
  levels?: typeof LEVELS;
}

export function createLocalApi(store: Store, key = 'siatraffic:local', opts: LocalOptions = {}): TrafficApi {
  const now = opts.now ?? Date.now;
  const levels = opts.levels ?? LEVELS;
  const admin = opts.admin ?? true;
  type Save = {
    stage: number; clearedAt: string | null; week: string; weekCleared: number; coins: number;
    coinStages: number[]; runs: Record<string, { stage: number; at: number; test: boolean }>; owned?: string[]; theme?: string;
    mis?: LocalMissions;
  };
  const fresh = (): Save => ({ stage: 1, clearedAt: null, week: '', weekCleared: 0, coins: 0, coinStages: [], runs: {} });
  const load = (): Save => {
    try {
      const v = JSON.parse(store.getItem(key) ?? 'null');
      if (v && typeof v === 'object') return { ...fresh(), ...v };
    } catch { /* 새로 */ }
    return fresh();
  };
  const save = (s: Save) => { try { store.setItem(key, JSON.stringify(s)); } catch { /* 저장 못 해도 계속 */ } };
  if (opts.reset) { try { store.removeItem(key); } catch { /* 그대로 */ } }
  if (opts.stage != null || opts.coins != null) {
    const s = load();
    if (opts.stage != null) s.stage = Math.max(1, Math.min(levels.length + 1, Math.floor(opts.stage)));
    if (opts.coins != null) s.coins = opts.coins;
    save(s);
  }
  const themeInfo = (s: Save): ThemeInfo => ({ owned: [...(s.owned ?? [])], current: s.theme ?? 'basic', price: THEME_PRICE, siaCoins: s.coins });
  const thisWeek = (s: Save) => { const w = weekOf(now()); if (s.week !== w) { s.week = w; s.weekCleared = 0; } return s; };
  return {
    async missions() {
      const m = localDay(load().mis, kstDay(now()));
      return missionView(MISSIONS, m.day, m.stats, m.done, m.bonus, m.coins, 0, []);
    },
    async state() {
      const s = thisWeek(load());
      return {
        stage: s.stage, cleared: s.stage - 1, lastStage: levels.length, siaCoins: s.coins, weekCleared: s.weekCleared,
        weekTop: s.weekCleared ? { name: '나', cleared: s.weekCleared } : null, isAdmin: admin, pending: 0, lost: 0,
      };
    },
    async start(stage) {
      const s = load();
      const test = stage != null;
      if (test && !admin) throw new ApiError('not admin');
      const st = test ? stage : s.stage;
      if (!Number.isInteger(st) || st < 1 || st > levels.length) throw new ApiError(test ? 'no level' : 'all cleared');
      // 하던 판 이어하기: 같은 판의 안 끝난 판(12시간 안)은 그대로 (서버 traffic_start 와 같다)
      if (!test) {
        const old = Object.entries(s.runs).find(([, m]) => !m.test && m.stage === st && now() - m.at < REUSE_HOURS * 3600_000);
        if (old) return { run: old[0], stage: st, test: false, offline: false };
      }
      const run = 'local-' + now().toString(36) + '-' + Math.floor(Math.random() * 1e6).toString(36);
      s.runs = { [run]: { stage: st, at: now(), test } };
      save(s);
      return { run, stage: st, test, offline: false };
    },
    async finish(r) {
      const s = thisWeek(load());
      const meta = s.runs[r.run];
      const fail = (reason: string): FinishResult => ({
        verified: false, reason, stage: s.stage, cleared: s.stage - 1, rank: null, weekRank: null, gotCoin: false, siaCoins: s.coins, taps: 0, bumps: 0, test: !!meta?.test,
      });
      if (!meta) return fail('no run');
      delete s.runs[r.run];
      save(s);
      if (!meta.test && meta.stage !== s.stage) return fail('wrong stage');
      let v;
      try { v = verifyRun(meta.stage, r, levels); } catch (e) { if (e instanceof VerifyError) return fail(e.message); throw e; }
      if ((now() - meta.at) / 1000 < v.taps * LIMITS.secPerTap) return fail('too fast');
      let gotCoin = false;
      let missions: MissionView | null = null;
      if (!meta.test) {
        s.stage = meta.stage + 1;
        s.clearedAt = new Date(now()).toISOString();
        s.weekCleared += 1;
        if (!s.coinStages.includes(meta.stage)) { s.coinStages.push(meta.stage); s.coins += 1; gotCoin = true; }
        // 하루 미션 (서버 _mission_add('traffic') 와 같은 셈)
        const m = localDay(s.mis, kstDay(now()));
        const { gain, view } = addRun(MISSIONS, m, runStats(levels[meta.stage - 1], v));
        s.mis = m; s.coins += gain; missions = view;
        save(s);
      }
      return {
        verified: true, stage: s.stage, cleared: s.stage - 1, rank: s.stage > 1 ? 1 : null, weekRank: s.weekCleared ? 1 : null,
        gotCoin, siaCoins: s.coins, taps: v.taps, bumps: v.bumps, test: meta.test, missions,
      };
    },
    async flush() { return 0; },
    keep() { /* 테스트 모드는 이 기기에서 바로 정한다 */ },
    pendingCount() { return 0; },
    async claimOwed() { return { paid: false, owed: 0, siaCoins: load().coins }; },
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
    // 퍼즐 주간리그는 서버에만 (테스트 모드에는 카드도 없다)
    async leagueStatus() { return null; },
    async leagueStart() { throw new ApiError('league closed'); },
    leagueFail() { /* 리그 없음 */ },
  };
}

// ---------- 서버 ----------

/** 보관 기록은 순서대로 이어지는 판이라 버리지 않고 넉넉히 */
const PENDING_MAX = 200;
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
const REJECTS = [
  'game closed', 'already finished', 'too fast', 'too late', 'no run', 'old rules', 'new levels', 'wrong stage', 'no level',
  'after solved', 'after failed', 'not solved', 'not admin', 'all cleared', 'not owned', 'bad ',
];
export const rejectOf = (msg: string): string | null => {
  const w = REJECTS.find(x => msg.includes(x));
  return w ? (w === 'bad ' ? (msg.match(/bad \w+/)?.[0] ?? 'bad log') : w) : null;
};

const withTimeout = <T>(p: PromiseLike<T>, ms: number) =>
  Promise.race([Promise.resolve(p), new Promise<T>((_, rej) => setTimeout(() => rej(new Error('timeout')), ms))]);

const num = (v: unknown, d = 0) => (typeof v === 'number' && Number.isFinite(v) ? v : typeof v === 'string' && v !== '' && Number.isFinite(Number(v)) ? Number(v) : d);
const numOrNull = (v: unknown) => (v == null ? null : num(v));

export function normalizeInfo(d: unknown): TrafficInfo {
  const o = (d ?? {}) as Record<string, unknown>;
  const t = o.weekTop as Record<string, unknown> | null | undefined;
  return {
    stage: Math.max(1, num(o.stage, 1)), cleared: num(o.cleared), lastStage: num(o.lastStage, LEVELS.length), siaCoins: num(o.siaCoins),
    weekCleared: num(o.weekCleared),
    weekTop: t && num(t.cleared) > 0 ? { name: String(t.name ?? ''), cleared: num(t.cleared) } : null,
    isAdmin: o.isAdmin === true, pending: 0, lost: 0,
  };
}
export function normalizeFinish(d: unknown): FinishResult {
  const o = (d ?? {}) as Record<string, unknown>;
  return {
    verified: o.verified !== false, stage: Math.max(1, num(o.stage, 1)), cleared: num(o.cleared),
    rank: numOrNull(o.rank), weekRank: numOrNull(o.weekRank), gotCoin: !!o.gotCoin, siaCoins: num(o.siaCoins),
    taps: num(o.taps), bumps: num(o.bumps), test: o.test === true, missions: normalizeMissions(MISSIONS, o.missions),
    ...(typeof o.reason === 'string' ? { reason: o.reason } : {}),
    ...(leagueResult(o.league) ? { league: leagueResult(o.league)! } : {}),
  };
}
const leagueMe = (d: unknown): LeagueMe | null => {
  if (!d || typeof d !== 'object') return null;
  const o = d as Record<string, unknown>;
  return {
    started: o.started === true, finished: o.finished === true, recorded: o.recorded === true,
    timeMs: numOrNull(o.timeMs), moves: numOrNull(o.moves), place: numOrNull(o.place), total: num(o.total),
    resumable: o.resumable === true, startedAt: typeof o.startedAt === 'string' ? o.startedAt : null,
  };
};
/** puzzle_league_status → 이 게임이 이번 주 리그 게임이고 판이 이 기기에 있으면 LeagueStatus, 아니면 null */
export function normalizeLeagueStatus(d: unknown, levelCount = LEVELS.length): LeagueStatus | null {
  if (!d || typeof d !== 'object') return null;
  const o = d as Record<string, unknown>;
  const stage = num(o.stage);
  if (o.active !== true || o.game !== LEAGUE_GAME || !Number.isInteger(stage) || stage < 1 || stage > levelCount) return null;
  return { ...o, active: true, game: LEAGUE_GAME, stage, settled: o.settled === true, open: o.open !== false, me: leagueMe(o.me) };
}
/** 하트를 다 잃은 리그 도전 (그 도전의 시작 시각 ms 로 알아본다): 이어하기 없이 끝난 도전으로 */
export function markLeagueFailed(st: LeagueStatus | null, failedAt: number | null): LeagueStatus | null {
  if (!st || failedAt == null || !st.me?.resumable || !st.me.startedAt || Date.parse(st.me.startedAt) !== failedAt) return st;
  return { ...st, me: { ...st.me, resumable: false } };
}
/** puzzle_league_start → LeagueStart (시작 시각을 못 읽으면 지금) */
export function normalizeLeagueStart(d: unknown, now = Date.now()): LeagueStart {
  const o = (d ?? {}) as Record<string, unknown>;
  const run = typeof o.run === 'string' ? o.run : '';
  if (!run) throw new Error('no run');
  const at = typeof o.startedAt === 'string' ? Date.parse(o.startedAt) : NaN;
  return { run, stage: num(o.stage, 1), test: true, offline: false, league: true, startedAt: Number.isFinite(at) ? at : now, resume: o.resume === true };
}
const leagueResult = (d: unknown): LeagueResult | null => {
  if (!d || typeof d !== 'object') return null;
  const o = d as Record<string, unknown>;
  return {
    ...o, recorded: o.recorded === true, finished: o.finished !== false, late: o.late === true,
    timeMs: numOrNull(o.timeMs), moves: numOrNull(o.moves), place: numOrNull(o.place), total: num(o.total),
  };
};

export function normalizeThemes(d: unknown): ThemeInfo {
  const o = (d ?? {}) as Record<string, unknown>;
  return {
    owned: Array.isArray(o.owned) ? o.owned.filter((v): v is string => typeof v === 'string') : [],
    current: typeof o.current === 'string' ? o.current : 'basic',
    price: num(o.price, THEME_PRICE), siaCoins: num(o.siaCoins),
  };
}

export function createSupabaseApi(sb: SupabaseClient | ServerClient, uid: string, store: Store): TrafficApi {
  const c = sb as unknown as ServerClient;
  const pKey = `siatraffic:pending:${uid}`;
  /** 보내지 못한 리그 판 기록 (하나뿐 — 한 주에 도전 한 번). 보통 판 보관 목록(pKey)과 따로 */
  const lKey = `siatraffic:league-pending:${uid}`;
  /** 하트를 다 잃은 리그 도전의 시작 시각 (ms) */
  const fKey = `siatraffic:league-failed:${uid}`;
  const readLeague = (): RunReport | null => {
    try {
      const v = JSON.parse(store.getItem(lKey) ?? 'null');
      return v && typeof v.run === 'string' && Number.isInteger(v.stage) && typeof v.log === 'string' ? { ...v, test: true, league: true } : null;
    } catch { return null; }
  };
  const writeLeague = (r: RunReport | null) => {
    try { if (r) store.setItem(lKey, JSON.stringify(r)); else store.removeItem(lKey); } catch { /* 그대로 */ }
  };
  const readPending = (): RunReport[] => {
    try {
      const v = JSON.parse(store.getItem(pKey) ?? '[]');
      return Array.isArray(v) ? v.filter(r => r && typeof r.run === 'string' && Number.isInteger(r.stage) && typeof r.log === 'string') : [];
    } catch { return []; }
  };
  const writePending = (list: RunReport[]) => {
    try {
      if (!list.length) store.removeItem(pKey);
      else store.setItem(pKey, JSON.stringify(list.slice(-PENDING_MAX)));
    } catch { /* 보관하지 못해도 게임은 계속 */ }
  };
  /** 판 번호 순서로 (같은 판은 하나만) */
  const addPending = (r: RunReport) => writePending([...readPending().filter(x => x.run !== r.run && x.stage !== r.stage), r].sort((a, b) => a.stage - b.stage));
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
    const runId = /^[0-9a-f-]{36}$/i.test(r.run) ? r.run : null;
    const res = await withTimeout(c.functions.invoke('traffic-finish', { body: { runId, stage: r.stage, log: r.log, rules: r.rules, levels: r.levels } }), FN_TIMEOUT_MS);
    if (res.error) {
      const status = res.error.context?.status;
      let msg = res.error.message;
      try {
        const j = (await res.error.context?.json?.()) as { error?: string } | undefined;
        if (j?.error) msg = j.error;
      } catch { /* 그대로 */ }
      // 401(로그인 만료)은 다시 로그인한 뒤 보낼 수 있게 보관한다.
      // 우리 함수가 알려 준 까닭일 때만 버린다. 게이트웨이의 429 · 404(배포 중) 같은 일시 오류는 보관했다 다시 보낸다
      const why = status && status < 500 && status !== 401 ? rejectOf(msg) : null;
      throw why ? new ApiError(why) : new Error(msg);
    }
    return normalizeFinish(res.data);
  };
  /** 보낸 결과 (판 id → 결과 또는 거절 까닭). finish 가 자기 판 결과를 찾는다 */
  const done = new Map<string, FinishResult | { reject: string }>();
  /** 서버가 받지 않아 버린 보관 기록 수 (state · finish 가 한 번 알려 주고 0 으로) */
  let lost = 0;
  const takeLost = () => { const n = lost; lost = 0; return n; };
  /** 서버 진행이 이미 그 판을 넘었을 때 (답만 못 받았던 판) 받은 것으로 */
  const passed = (info: TrafficInfo): FinishResult => ({
    verified: true, stage: info.stage, cleared: info.cleared, rank: null, weekRank: null, gotCoin: false,
    siaCoins: info.siaCoins, taps: 0, bumps: 0, test: false,
  });
  /** 보내기는 한 줄로 (같은 판을 두 번 보내지 않게, 판 번호 순서대로) */
  let chain: Promise<unknown> = Promise.resolve();
  const flush = (): Promise<number> => {
    const p = chain.then(async () => {
      let n = 0;
      const list = readPending();
      for (let i = 0; i < list.length; i++) {
        const r = list[i];
        try { done.set(r.run, await send(r)); drop(r.run); n++; continue; } catch (e) {
          if (!(e instanceof ApiError)) break;
          if (e.message === 'already finished' || e.message === 'wrong stage') {
            // 보냈는데 답만 못 받았던 판일 수 있다: 서버 진행이 이 판을 넘었으면 받은 것
            let info: TrafficInfo;
            try { info = normalizeInfo(await call('traffic_state')); } catch { break; }
            if (info.stage > r.stage) { done.set(r.run, passed(info)); drop(r.run); n++; continue; }
          }
          // 정말 거절: 그 뒤에 기기에서 이어서 깬 판(run 없음)은 이 판이 있어야 받을 수 있으므로 보내지 않고 같이 버린다
          const rest = list.slice(i);
          for (const x of rest) { done.set(x.run, { reject: e.message }); drop(x.run); }
          lost += rest.length;
          break;
        }
      }
      return n;
    });
    chain = p.catch(() => 0);
    return p;
  };
  const api: TrafficApi = {
    async state() {
      if (readPending().length) await flush().catch(() => 0);
      const info = normalizeInfo(await call('traffic_state'));
      info.lost = takeLost();
      const left = readPending().filter(r => r.stage >= info.stage);
      if (left.length) {
        const top = left[left.length - 1].stage + 1;
        info.pending = left.length;
        info.cleared += top - info.stage;
        info.stage = top;
      }
      return info;
    },
    async start(stage) {
      if (stage == null) {
        if (readPending().length) await flush().catch(() => 0);
        const left = readPending();
        if (left.length) {
          // 앞 판 기록을 아직 못 보냄: 기기에서 그다음 판을 바로 연다 (서버는 앞 판을 받은 뒤 이 판을 확인)
          const next = left[left.length - 1].stage + 1;
          if (next > LEVELS.length) throw new ApiError('all cleared');
          return { run: 'offline-' + Date.now().toString(36) + '-' + Math.floor(Math.random() * 1e6).toString(36), stage: next, test: false, offline: true };
        }
      }
      const d = (await call('traffic_start', stage == null ? {} : { p_stage: stage })) as Record<string, unknown>;
      const run = String(d?.run ?? '');
      if (!run) throw new Error('no run');
      return { run, stage: num(d.stage, 1), test: d.test === true, offline: false };
    },
    pendingCount() { return readPending().length; },
    async claimOwed() {
      const d = (await call('traffic_claim_owed')) as Record<string, unknown>;
      return { paid: d?.paid === true, owed: num(d?.owed), siaCoins: num(d?.siaCoins) };
    },
    async themes() { return normalizeThemes(await call('traffic_themes')); },
    async missions() {
      const m = normalizeMissions(MISSIONS, await call('mission_today', { p_game: 'traffic' }));
      if (!m) throw new Error('bad missions');
      return m;
    },
    async buyTheme(id) {
      const d = (await call('traffic_buy_theme', { p_theme: id })) as Record<string, unknown>;
      const r = d?.reason;
      return { ...normalizeThemes(d), ok: d?.ok === true, reason: r === 'owned' || r === 'coin' ? r : undefined };
    },
    async setTheme(id) {
      const d = (await call('traffic_set_theme', { p_theme: id })) as Record<string, unknown>;
      return typeof d?.current === 'string' ? d.current : id;
    },
    keep(report) {
      if (report.league) writeLeague(report);
      else if (!report.test) addPending(report);
    },
    async leagueStatus() {
      // 보내지 못한 리그 판이 있으면 먼저 (받았든 거절됐든 치운다. 통신이 안 되면 그대로 두고 다음에)
      const kept = readLeague();
      if (kept) {
        try { await send(kept); writeLeague(null); } catch (e) { if (e instanceof ApiError) writeLeague(null); }
      }
      let st: LeagueStatus | null;
      try { st = normalizeLeagueStatus(await call('puzzle_league_status')); } catch { return null; }
      let failed: number | null = null;
      try { const v = Number(store.getItem(fKey)); failed = store.getItem(fKey) && Number.isFinite(v) ? v : null; } catch { /* 없음 */ }
      const dropFailed = () => { try { store.removeItem(fKey); } catch { /* 그대로 */ } };
      if (st && failed != null) {
        const me = st.me;
        const same = !!me?.startedAt && Date.parse(me.startedAt) === failed;
        if (same && me!.resumable) {
          // 하트를 다 잃은 도전인데 서버는 아직 이어하기로 안다 = leagueFail 의 포기가 서버에 안 갔다 → 다시 알린다
          // (안 그러면 다른 기기에서 새 하트로 이어 할 수 있다)
          try {
            const got = leagueMe(await call('puzzle_league_forfeit', { p_game: LEAGUE_GAME }));
            if (got) {
              st = { ...st, me: got };
              if (!got.resumable) dropFailed();
            }
          } catch { /* 통신이 안 되면 표시를 남겨 두고 다음에 또 */ }
        } else {
          // 서버가 이미 닫았거나(받음) 다른 도전(다음 주 등): 표시는 더 필요 없다
          dropFailed();
        }
      }
      return markLeagueFailed(st, failed);
    },
    leagueFail(start) {
      // 서버에도 '기록 없이 끝' 을 알린다 (puzzle_league_forfeit: 판 줄을 닫아 다른 기기에서도 이어하기가 없게).
      // 통신이 안 되면 이 기기의 표시(fKey)만 남고, 다음 leagueStatus() 가 서버가 아직 이어하기로 알면 다시 부른다
      try { store.setItem(fKey, String(start.startedAt)); } catch { /* 그대로 */ }
      writeLeague(null);
      void call('puzzle_league_forfeit', { p_game: LEAGUE_GAME }).catch(() => undefined);
    },
    async leagueStart() {
      return normalizeLeagueStart(await call('puzzle_league_start', { p_game: LEAGUE_GAME }));
    },
    async finish(report) {
      let out: FinishResult | { reject: string } | undefined;
      let lostNow = 0;
      if (report.league) {
        writeLeague(report);
        try { out = await send(report); writeLeague(null); } catch (e) { if (!(e instanceof ApiError)) return null; writeLeague(null); out = { reject: e.message }; }
      } else if (report.test) {
        try { out = await send(report); } catch (e) { if (!(e instanceof ApiError)) return null; out = { reject: e.message }; }
      } else {
        addPending(report);
        await flush().catch(() => 0);
        out = done.get(report.run);
        done.delete(report.run);
        // 이번 판이 거절됐으면 버린 수는 여기서 알린다 (아래 state() 가 가져가지 않게 먼저)
        if (out && 'reject' in out) lostNow = takeLost();
        if (!out) return null;
      }
      if (!('reject' in out)) return out;
      // 거절: 서버 진행으로 맞춰 알려 준다
      let info: TrafficInfo | null = null;
      try { info = await api.state(); } catch { /* 모름 */ }
      return {
        verified: false, reason: out.reject, stage: info?.stage ?? report.stage, cleared: info?.cleared ?? report.stage - 1,
        rank: null, weekRank: null, gotCoin: false, siaCoins: info?.siaCoins ?? 0, taps: 0, bumps: 0, test: !!report.test,
        ...(lostNow ? { lost: lostNow } : {}),
      };
    },
    flush,
  };
  return api;
}

export async function getApi(local: boolean, uid: string | null, opts: LocalOptions = {}): Promise<TrafficApi> {
  let store: Store;
  try { store = typeof localStorage !== 'undefined' ? localStorage : memStore(); } catch { store = memStore(); }
  if (local || !uid) return createLocalApi(store, 'siatraffic:local', opts);
  return createSupabaseApi(await worldSupabase(), uid, store);
}
