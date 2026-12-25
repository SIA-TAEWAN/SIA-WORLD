import type { SupabaseClient } from '@supabase/supabase-js';
import { LOG_CAP, PVP_VOID_MS, SIDE_ZODIAC, VerifyError, WAR_RULES, checkPvpReport, verifySolo, type DuelAct, type Difficulty, type Side, type SoloAct, type EndWhy } from '../rules.ts';
import { loadCharacters, worldSupabase, type BuyCharacterResult } from './world.ts';
import { addRun, kstDay, localDay, missionView, normalizeMissions, type LocalMissions, type MissionView } from '../../../../supabase/functions/_shared/missions.ts';
import { MISSIONS, missionStats, type MissionStats } from '../../../../supabase/functions/_shared/war/missions.ts';
import { RATING_START, ratedAfter } from '../../../../supabase/functions/_shared/rating.ts';
import { quickOpen as openSeek, quickSeek, type SeekRow } from '../../../../supabase/functions/_shared/quick.ts';

/**
 * 시아대전 서버 통신 (156_war.sql · war-finish). 화면은 이 파일의 WarApi 만 쓴다.
 *
 *   getApi(local, uid)                → WarApi (local 이거나 uid 가 없으면 이 기기에만: createLocalApi)
 *   api.state()                       → WarInfo  별(난이도 목록) · 승수 · 어려움 최단 턴 · 저장한 판(saved) · 해피코인 · 순위.
 *                                        보관한 끝 기록이 있으면 먼저 보내 본다.
 *   api.start(difficulty, side, general) → StartResult { run, seed }   (저장해 둔 안 끝난 판은 서버가 버린다)
 *                                        거절은 ApiError: 'bad character' · 'locked character' · 'wrong side' · 'bad difficulty' · 'bad side'
 *   api.save(run, acts)               → 이어하기용 중간 저장 (실패해도 throw 하지 않고 false)
 *   api.load()                        → 저장해 둔 안 끝난 판 SavedRun | null (war_load, 이어하기)
 *   api.finish(run, acts)             → FinishResult | null   판이 끝났을 때 (항복 포함). null = 보내지 못함 (기기에 보관, 다음 state() 때 다시)
 *                                        서버가 거절하면 { verified: false, reason }.
 *   api.pvpOpen(code, opp, side)     → { no, seed } | null   방장: 1:1 판을 서버에 연다 (war_pvp_open, 서버가 판 번호 · 씨앗을 정한다)
 *                                        거절은 ApiError ('daily limit' = 같은 상대와 오늘 판이 너무 많다), null = 통신 실패
 *   api.pvpJoin(room)                → { seed, players } | null   손님: 방장이 연 판에 들어간다 (war_pvp_join = 이 판에 동의)
 *   api.pvpVoid(room)                → boolean   막 열린 판을 없던 일로 한다 (war_pvp_void). true = 서버에 그 판이 (이제) 없다: 누구의 기록도 되지 않는다.
 *                                        상대가 '못 들어왔다 · 그만뒀다'고 알려 온 판을 접기 전에 묻고, true 일 때만 접는다 (rooms.ts dropGame).
 *                                        false = 서버가 받아 주지 않았다 (늦었다 · 내 보고가 이미 있다 · 끝난 판). 통신 실패는 던진다
 *   api.pvpFinish(report, me)        → PvpResult | null   1:1 대전 끝 (war-finish mode 'pvp'). 두 기기 모두 보낸다.
 *                                        진 사람 결과 · 두 사람이 같은 결과 = 기록, 어긋남 = disputed, 이긴 사람만 = pending (잠시 뒤 기록). null = 보내지 못함
 *   api.quick(ver, { how?, drop? })  → QuickAnswer | null   빠른 대전 찾기 한 걸음 (war_quick, 화면이 2초마다) · 그만 찾기 'stop' · 쉬기 'rest'.
 *                                        서버가 비슷한 실력의 두 사람을 짝짓고 만날 방(code) · 자리(seat)를 정한다. 거절은 ApiError ('game closed'), null = 통신 실패
 *   api.quickOpen(code)              → { no, seed } | null   짝이 된 두 사람이 방에서 만났다: 방장이 판을 연다 (war_quick_open — 이 판만 실력 점수가 걸린다).
 *                                        거절은 ApiError ('no pair' = 짝이 풀렸다), null = 통신 실패. 손님은 pvpJoin 그대로
 *   api.ownedCat() · api.catProgress() · api.buyCat()   고양이 장군 (shared/characters.js, 'war')
 *   api.missions()                    → MissionView  오늘의 미션 + 내 진행 (mission_today('war')). finish · pvpFinish 결과의 missions = 이 판으로 바뀐 진행
 *
 * 테스트 모드(?local=1 &seed=씨앗 &coins=500 &reset=1 &cat=1): LOCAL_MODE · LOCAL_SEED · LOCAL_COINS · LOCAL_RESET · LOCAL_CAT
 */
export class ApiError extends Error {}

export interface SavedRun {
  run: string;
  difficulty: Difficulty;
  side: Side;
  general: string;
  seed: number;
  acts: SoloAct[];
  savedAt: string | null;
  /** 저장할 때의 규칙 판본 (WAR_RULES). 판본 표시가 없는 옛 저장은 0 — 다르면 다시 돌리지 않는다 */
  rules: number;
}
export interface WarInfo {
  /** 이긴 난이도 (별) */
  stars: Difficulty[];
  soloWins: number;
  pvpWins: number;
  pvpGames: number;
  /** 어려움 가장 적은 승리 턴 */
  hardBest: number | null;
  plays: number;
  general: string;
  saved: SavedRun | null;
  siaCoins: number;
  pvpRank: number | null;
  hardRank: number | null;
  /** 아직 못 보낸 끝 기록 수 */
  pending: number;
  /** 빠른 대전 실력 점수 (처음 1000) · 점수에 들어간 승 · 패 */
  rating: number;
  ratedWins: number;
  ratedLosses: number;
}
export interface StartResult {
  run: string;
  seed: number;
}
export interface FinishResult {
  verified: boolean;
  reason?: string;
  result: 'win' | 'lose' | 'draw';
  why: EndWhy | '';
  turns: number;
  difficulty: Difficulty;
  stars: Difficulty[];
  newStar: boolean;
  soloWins: number;
  hardBest: number | null;
  newRecord: boolean;
  gotCoin: boolean;
  siaCoins: number;
  pvpRank: number | null;
  hardRank: number | null;
  /** 하루 미션 (이 판으로 바뀐 진행, 안 센 판 · 옛 서버는 null) */
  missions: MissionView | null;
}
interface Report {
  run: string;
  log: SoloAct[];
  rules: number;
}

/** 1:1 대전 끝 기록 (war-finish mode 'pvp') */
export interface PvpReport {
  /** 방 코드:판 번호 */
  room: string;
  seed: number;
  /** [청군 사용자, 홍군 사용자] */
  players: [string, string];
  log: DuelAct[];
}
/** 서버가 연 1:1 판 (war_pvp_join) */
export interface PvpMatch {
  seed: number;
  /** [청군 사용자, 홍군 사용자] */
  players: [string, string];
}
export interface PvpResult {
  recorded: boolean;
  /** 이긴 사람 결과만 왔다: 상대 결과를 잠깐 기다렸다 서버가 기록한다 */
  pending?: boolean;
  /** 두 기기 결과가 달라 기록하지 않았다 */
  disputed?: boolean;
  winnerWins: number | null;
  /** 이 사람이 이 판으로 해피코인을 받았다 (먼저 기록한 기기든 나중 기기든 같다) */
  gotCoin: boolean;
  /** 청 0 · 홍 1 · 무승부 -1 */
  winner: -1 | 0 | 1;
  /** 하루 미션 (판이 기록돼 이 사람 진행이 바뀌었을 때) */
  missions?: MissionView | null;
  /** 빠른 대전 판이다 (서버가 짝지어 war_quick_open 으로 연 판 — 실력 점수가 걸린다) */
  quick?: boolean;
  /** 내 실력 점수: 바뀐 값 · 점수가 없는 까닭 ('pair' = 같은 상대와 오늘 판이 많다) · 아직 기록 전이면 null */
  rated?: Rated | null;
  error?: string;
}
export type Rated = { before: number; after: number } | { skip: string };
export function normalizeRated(v: unknown): Rated | null {
  const o = (v ?? null) as Record<string, unknown> | null;
  if (!o || typeof o !== 'object') return null;
  if (typeof o.skip === 'string') return { skip: o.skip };
  return Number.isFinite(o.before) && Number.isFinite(o.after) ? { before: o.before as number, after: o.after as number } : null;
}
export function normalizePvp(d: unknown): PvpResult {
  const o = (d ?? {}) as Record<string, unknown>;
  const w = num(o.winner, -1);
  return {
    recorded: o.recorded === true, pending: o.pending === true, disputed: o.disputed === true, winnerWins: numOrNull(o.winnerWins), gotCoin: o.gotCoin === true, winner: w === 0 || w === 1 ? w : -1, missions: normalizeMissions(MISSIONS, o.missions),
    quick: o.quick === true, rated: normalizeRated(o.rated),
  };
}

/** 빠른 대전에서 서버가 정해 준 짝 */
export interface QuickPair {
  /** 만날 방 */
  code: string;
  /** 상대 (사용자 id · 닉네임 · 실력 점수) */
  peer: string;
  name: string;
  rating: number;
  /** 내 진영 (0 청 · 1 홍) */
  seat: Side;
  /** 판이 이미 열렸다 (방장이 war_quick_open 을 불렀다) */
  opened: boolean;
}
/** 빠른 대전 찾기 한 걸음의 답 (war_quick) */
export interface QuickAnswer {
  /** none = 찾지 않는다 · wait = 찾는 중 · pair = 상대를 찾았다 */
  state: 'none' | 'wait' | 'pair';
  /** 'meet' = 여러 번 만나지 못해 서버가 찾기를 끝냈다 */
  why?: string;
  /** 서버가 센 기다린 시간 (ms) */
  waited: number;
  /** 내 실력 점수 */
  mine: number;
  pair?: QuickPair;
}
export function normalizeQuick(d: unknown): QuickAnswer | null {
  const o = (d ?? null) as Record<string, unknown> | null;
  if (!o || typeof o !== 'object' || (o.state !== 'none' && o.state !== 'wait' && o.state !== 'pair')) return null;
  const out: QuickAnswer = { state: o.state, waited: Math.max(0, num(o.waited)), mine: num(o.mine, RATING_START), ...(typeof o.why === 'string' ? { why: o.why } : {}) };
  if (o.state !== 'pair') return out;
  // 짝인데 방 · 상대 · 자리가 온전하지 않으면 답으로 치지 않는다 (통신 실패처럼 다음에 다시 묻는다)
  if (typeof o.code !== 'string' || !/^[a-z0-9]{4,24}$/.test(o.code) || typeof o.peer !== 'string' || !o.peer || (o.seat !== 0 && o.seat !== 1)) return null;
  out.pair = { code: o.code, peer: o.peer, name: String(o.name ?? '').slice(0, 12), rating: num(o.rating, RATING_START), seat: o.seat, opened: o.opened === true };
  return out;
}

export interface WarApi {
  pvpOpen(code: string, opp: string, side: Side): Promise<{ no: number; seed: number } | null>;
  pvpJoin(room: string): Promise<PvpMatch | null>;
  /** 막 열린 판을 없던 일로 한다 → 서버에 그 판이 (이제) 없으면 true. 통신 실패는 던진다 */
  pvpVoid(room: string): Promise<boolean>;
  pvpFinish(report: PvpReport, me: string): Promise<PvpResult | null>;
  /** 빠른 대전 찾기 한 걸음 (ver = 방 판본 ROOM_VERSION). how 'stop' 그만 찾기 · 'rest' 쉬기, drop = 만나지 못한 짝의 방 */
  quick(ver: number, o?: { how?: 'stop' | 'rest'; drop?: string | null }): Promise<QuickAnswer | null>;
  /** 짝이 된 판을 연다 (방장). 손님은 pvpJoin */
  quickOpen(code: string): Promise<{ no: number; seed: number } | null>;
  state(): Promise<WarInfo>;
  start(difficulty: Difficulty, side: Side, general: string): Promise<StartResult>;
  /** rules = 이 판을 시작한 규칙 판본 (기본 WAR_RULES — 규칙 6 으로 저장해 둔 판은 6 으로 이어 간다) */
  save(run: string, acts: SoloAct[], rules?: number): Promise<boolean>;
  /** 저장해 둔 안 끝난 판 (war_load, 없으면 null) */
  load(): Promise<SavedRun | null>;
  finish(run: string, acts: SoloAct[], rules?: number): Promise<FinishResult | null>;
  pendingCount(): number;
  ownedCat(): Promise<boolean | null>;
  catProgress(): Promise<{ have: number; need: number } | null>;
  buyCat(): Promise<BuyCharacterResult>;
  /** 오늘의 미션 + 내 진행 (mission_today('war'), 20261207085547_puzzle_missions_cleanup.sql) */
  missions(): Promise<MissionView>;
}

export interface Store { getItem(k: string): string | null; setItem(k: string, v: string): void; removeItem(k: string): void }

const loc = typeof location !== 'undefined' ? location : null;
const params = new URLSearchParams(loc?.search ?? '');
/** 테스트 모드(?local=1): 개발 서버·내 컴퓨터에서만 로그인 없이, 진행은 이 기기에만 */
export const LOCAL_MODE = !!loc && params.get('local') === '1' && (import.meta.env.DEV || ['localhost', '127.0.0.1'].includes(loc.hostname));
export const LOCAL_SEED = LOCAL_MODE && params.get('seed') ? Math.abs(Math.trunc(Number(params.get('seed')) || 0)) % 2147483647 : null;
export const LOCAL_COINS = LOCAL_MODE && params.get('coins') ? Math.max(0, Number(params.get('coins')) || 0) : null;
export const LOCAL_RESET = LOCAL_MODE && params.get('reset') === '1';
/** 테스트 모드: 고양이를 산 것으로 (&cat=1) */
export const LOCAL_CAT = LOCAL_MODE && params.get('cat') === '1';
/** 테스트 모드: 바로 연습 화면 (&try=battle | fort | train) — 기록은 남지 않는다 */
export const LOCAL_TRY = LOCAL_MODE ? params.get('try') : null;

const DIFFS: Difficulty[] = ['easy', 'normal', 'hard'];
const num = (v: unknown, d = 0) => (typeof v === 'number' && Number.isFinite(v) ? v : typeof v === 'string' && v !== '' && Number.isFinite(Number(v)) ? Number(v) : d);
const numOrNull = (v: unknown) => (v == null ? null : num(v));
const diffs = (v: unknown): Difficulty[] => (Array.isArray(v) ? DIFFS.filter(d => v.includes(d)) : []);
const diffOf = (v: unknown): Difficulty => (DIFFS.includes(v as Difficulty) ? (v as Difficulty) : 'normal');

/**
 * 이어하기 저장(war_save)의 맨 앞에 규칙 판본 표시 ['v', WAR_RULES] 를 붙인다 (SQL 은 배열만 확인하니 열을 더하지 않는다).
 * 규칙이 바뀐 뒤 옛 기록을 다시 돌리면 오류 없이 다른 판(이긴 전투가 진 전투로)이 될 수 있어서, 판본이 다르면 이어 하지 않는다.
 */
export const RULES_MARK = 'v';
export function packSaved(acts: readonly SoloAct[], rules = WAR_RULES): unknown[] {
  return [[RULES_MARK, rules], ...acts];
}
export function unpackSaved(raw: unknown): { acts: SoloAct[]; rules: number } {
  if (!Array.isArray(raw)) return { acts: [], rules: 0 };
  const h = raw[0];
  if (Array.isArray(h) && h[0] === RULES_MARK) return { acts: raw.slice(1) as SoloAct[], rules: Number.isInteger(h[1]) ? (h[1] as number) : 0 };
  return { acts: raw as SoloAct[], rules: 0 };
}

export function normalizeSaved(d: unknown): SavedRun | null {
  if (!d || typeof d !== 'object') return null;
  const o = d as Record<string, unknown>;
  if (typeof o.run !== 'string' || !o.run) return null;
  return {
    run: o.run, difficulty: diffOf(o.difficulty), side: num(o.side) === 1 ? 1 : 0, general: typeof o.general === 'string' ? o.general : 'rat',
    seed: num(o.seed), ...unpackSaved(o.acts), savedAt: typeof o.savedAt === 'string' ? o.savedAt : null,
  };
}
export function normalizeInfo(d: unknown, pending = 0): WarInfo {
  const o = (d ?? {}) as Record<string, unknown>;
  return {
    stars: diffs(o.stars), soloWins: num(o.soloWins), pvpWins: num(o.pvpWins), pvpGames: num(o.pvpGames), hardBest: numOrNull(o.hardBest),
    plays: num(o.plays), general: typeof o.general === 'string' ? o.general : 'rat', saved: normalizeSaved(o.saved), siaCoins: num(o.siaCoins),
    pvpRank: numOrNull(o.pvpRank), hardRank: numOrNull(o.hardRank), pending,
    rating: num(o.rating, RATING_START), ratedWins: num(o.ratedWins), ratedLosses: num(o.ratedLosses),
  };
}
export function normalizeFinish(d: unknown): FinishResult {
  const o = (d ?? {}) as Record<string, unknown>;
  return {
    verified: o.verified !== false, result: o.result === 'win' ? 'win' : o.result === 'draw' ? 'draw' : 'lose',
    why: (typeof o.why === 'string' ? o.why : '') as EndWhy, turns: num(o.turns), difficulty: diffOf(o.difficulty), stars: diffs(o.stars),
    newStar: o.newStar === true, soloWins: num(o.soloWins), hardBest: numOrNull(o.hardBest), newRecord: o.newRecord === true,
    gotCoin: o.gotCoin === true, siaCoins: num(o.siaCoins), pvpRank: numOrNull(o.pvpRank), hardRank: numOrNull(o.hardRank),
    missions: normalizeMissions(MISSIONS, o.missions),
    ...(typeof o.reason === 'string' ? { reason: o.reason } : {}),
  };
}
const rejected = (reason: string): FinishResult => ({ ...normalizeFinish({}), verified: false, reason });

// ---------- 서버 ----------

const RPC_TIMEOUT_MS = 10_000;
const FN_TIMEOUT_MS = 30_000;
/** 빠른 대전 찾기 한 걸음은 2초마다 다시 부른다: 답이 늦으면 일찍 버린다 (서버의 살아 있는 줄 8초보다 짧게) */
const QUICK_TIMEOUT_MS = 6_000;
const PENDING_MAX = 5;

interface Answer {
  data: unknown;
  error: { message: string; context?: { status?: number; json?: () => Promise<unknown> } } | null;
}
interface ServerClient {
  rpc(fn: string, args?: Record<string, unknown>): PromiseLike<Answer>;
  functions: { invoke(name: string, opts: { body: unknown }): Promise<Answer> };
}

/** 서버가 일부러 거절한 까닭 — 다시 보내도 소용없다 */
const REJECTS = ['game closed', 'daily limit', 'no game', 'no pair', 'not joined', 'already finished', 'too fast', 'too late', 'no run', 'old rules', 'after end', 'too long', 'locked character', 'wrong side', 'need login', 'busy', 'bad '];
export const rejectOf = (msg: string): string | null => {
  const w = REJECTS.find(x => msg.includes(x));
  return w ? (w === 'bad ' ? (msg.match(/bad \w+/)?.[0] ?? 'bad log') : w) : null;
};
/** 'busy' (war_pvp_open): 상대가 아직 안 들어온 판을 너무 많이 열어 두었다 */
export const BUSY_TEXT = '상대가 아직 들어오지 않은 판이 많아요 — 잠시 뒤 다시 준비해 주세요';
/** 거절 까닭 → 화면 글 ('old rules' = 이 탭이 예전 판본: 새로고침하면 새 규칙) */
export const rejectText = (why: string): string =>
  why.includes('old rules') ? '게임이 새 판본으로 바뀌어 이 판은 기록되지 않았어요 — 새로고침한 뒤 새로 시작해 주세요'
    : why.includes('daily limit') ? '오늘은 이 상대와 대전을 많이 했어요 — 내일 다시 겨뤄요'
      : why.includes('busy') ? BUSY_TEXT
      : why.includes('not joined') || why.includes('no game') ? '서버에 열린 판이 아니어서 기록되지 않았어요 — 두 사람 모두 새로고침해 주세요'
        : `기록이 확인되지 않았어요 (${why})`;
/** 서버가 준 1:1 판 */
export function normalizeMatch(d: unknown): PvpMatch | null {
  const o = (d ?? {}) as Record<string, unknown>;
  const p = Array.isArray(o.players) ? o.players.map(String) : [];
  return Number.isInteger(o.seed) && p.length === 2 && p[0] && p[1] ? { seed: o.seed as number, players: [p[0], p[1]] } : null;
}
const withTimeout = <T>(p: PromiseLike<T>, ms: number) =>
  Promise.race([Promise.resolve(p), new Promise<T>((_, rej) => setTimeout(() => rej(new Error('timeout')), ms))]);

export function createSupabaseApi(sb: SupabaseClient | ServerClient, uid: string, store: Store): WarApi {
  const c = sb as unknown as ServerClient;
  const pKey = `siawar:pending:${uid}`;
  const readPending = (): Report[] => {
    try {
      const v = JSON.parse(store.getItem(pKey) ?? '[]');
      return Array.isArray(v) ? v.filter(r => r && typeof r.run === 'string' && Array.isArray(r.log)) : [];
    } catch { return []; }
  };
  const writePending = (list: Report[]) => {
    try {
      if (!list.length) store.removeItem(pKey);
      else store.setItem(pKey, JSON.stringify(list.slice(-PENDING_MAX)));
    } catch { /* 보관하지 못해도 게임은 계속 */ }
  };
  const call = async (fn: string, args?: Record<string, unknown>, ms = RPC_TIMEOUT_MS) => {
    const res = await withTimeout(c.rpc(fn, args), ms);
    if (res.error) {
      const why = rejectOf(res.error.message);
      throw why ? new ApiError(why) : new Error(res.error.message);
    }
    return res.data;
  };
  const send = async (r: Report): Promise<FinishResult> => {
    const res = await withTimeout(c.functions.invoke('war-finish', { body: { runId: r.run, log: r.log, rules: r.rules } }), FN_TIMEOUT_MS);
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
          results.set(r.run, rejected(e.message));
        }
        writePending(readPending().filter(x => x.run !== r.run));
      }
      return n;
    });
    chain = p.catch(() => 0);
    return p;
  };
  return {
    async state() {
      if (readPending().length) await flush().catch(() => 0);
      return normalizeInfo(await call('war_state'), readPending().length);
    },
    async start(difficulty, side, general) {
      // 못 보낸 판 기록을 먼저 보낸다: war_start 는 끝나지 않은 판을 지우므로, 먼저 시작하면 보관해 둔 기록이 버려진다
      if (readPending().length) await flush().catch(() => 0);
      const d = (await call('war_start', { p_difficulty: difficulty, p_side: side, p_general: general })) as Record<string, unknown>;
      const run = String(d?.run ?? '');
      if (!run) throw new Error('no run');
      return { run, seed: num(d.seed) };
    },
    async save(run, acts, rules = WAR_RULES) {
      try {
        await call('war_save', { p_run: run, p_log: packSaved(acts, rules) });
        return true;
      } catch { return false; }
    },
    async load() {
      return normalizeSaved(await call('war_load'));
    },
    async finish(run, acts, rules = WAR_RULES) {
      writePending([...readPending().filter(x => x.run !== run), { run, log: acts, rules }]);
      await flush().catch(() => 0);
      const out = results.get(run);
      results.delete(run);
      return out ?? null;
    },
    async pvpOpen(code, opp, side) {
      try {
        const d = (await call('war_pvp_open', { p_code: code, p_opp: opp, p_side: side })) as Record<string, unknown> | null;
        const no = Number(d?.no);
        return Number.isSafeInteger(no) && no > 0 && Number.isInteger(d?.seed) ? { no, seed: d!.seed as number } : null;
      } catch (e) {
        if (e instanceof ApiError) throw e;
        return null;
      }
    },
    async pvpJoin(room) {
      try { return normalizeMatch(await call('war_pvp_join', { p_room: room })); } catch { return null; }
    },
    async pvpVoid(room) {
      try {
        return (await call('war_pvp_void', { p_room: room })) === true;
      } catch (e) {
        // 서버가 일부러 거절했다 (로그인이 풀렸다 등): 접지 않는다. 통신 실패는 던진다 — 부른 쪽이 다시 묻는다
        if (e instanceof ApiError) return false;
        throw e;
      }
    },
    async quick(ver, o = {}) {
      try {
        return normalizeQuick(await call('war_quick', { p_ver: ver, p_how: o.how ?? null, p_drop: o.drop ?? null }, QUICK_TIMEOUT_MS));
      } catch (e) {
        if (e instanceof ApiError) throw e;
        return null;
      }
    },
    async quickOpen(code) {
      try {
        const d = (await call('war_quick_open', { p_code: code })) as Record<string, unknown> | null;
        const no = Number(d?.no);
        return Number.isSafeInteger(no) && no > 0 && Number.isInteger(d?.seed) ? { no, seed: d!.seed as number } : null;
      } catch (e) {
        if (e instanceof ApiError) throw e;
        return null;
      }
    },
    async pvpFinish(report) {
      for (let i = 0; i < 3; i++) {
        try {
          const res = await withTimeout(c.functions.invoke('war-finish', { body: { mode: 'pvp', rules: WAR_RULES, room: report.room, log: report.log } }), FN_TIMEOUT_MS);
          if (!res.error) return normalizePvp(res.data);
          const status = res.error.context?.status;
          let msg = res.error.message;
          try {
            const j = (await res.error.context?.json?.()) as { error?: string } | undefined;
            if (j?.error) msg = j.error;
          } catch { /* 그대로 */ }
          // 'not joined': 판이 막 끝났는데 손님의 war_pvp_join 이 아직 안 닿았을 수 있다 — 조금 뒤 다시
          if (status && status < 500 && status !== 401 && !(msg.includes('not joined') && i < 2)) return { recorded: false, winnerWins: null, gotCoin: false, winner: -1, error: msg };
        } catch { /* 다시 */ }
        await new Promise(r => setTimeout(r, 1500 * (i + 1)));
      }
      return null;
    },
    pendingCount: () => readPending().length,
    async missions() {
      const m = normalizeMissions(MISSIONS, await call('mission_today', { p_game: 'war' }));
      if (!m) throw new Error('bad missions');
      return m;
    },
    async ownedCat() {
      const m = await loadCharacters();
      const list = await m.loadOwnedCharacters('war', true);
      return list == null ? null : list.includes('cat');
    },
    async catProgress() {
      const m = await loadCharacters();
      const p = await m.loadCharacterProgress('war');
      return p ? { have: p.have, need: p.need } : null;
    },
    async buyCat() {
      const m = await loadCharacters();
      return m.buyCharacter('war', 'cat');
    },
  };
}

// ---------- 테스트 모드 (이 기기에만) ----------

export interface LocalOptions {
  seed?: number | null; coins?: number | null; reset?: boolean; cat?: boolean; now?: () => number;
  /** 1:1 대전 테스트의 나 (같은 브라우저 두 탭이 저장소를 같이 쓰므로 승수는 사람마다 따로) */
  me?: string;
  /** pvpJoin 이 아직 안 보이는 판을 다시 읽기 전에 기다리는 방법 (테스트가 바꾼다, 기본 setTimeout) */
  wait?: (ms: number) => Promise<void>;
  /** 빠른 대전에서 상대에게 보일 내 이름 */
  name?: string;
  /** 빠른 대전 줄을 읽고 고치는 방법 (기본: 브라우저는 IndexedDB — 두 탭이 한 번에 하나씩, 그 밖에는 store) */
  quickTx?: QuickTx;
}
/** 테스트 모드의 빠른 대전 줄 (서버 quick_seeks 대신) + 그 사람들의 이름 */
export interface LocalQuick {
  rows: SeekRow[];
  names: Record<string, string>;
}
/** 줄을 읽어 fn 에 주고, fn 이 돌려준 줄을 적는다 — 그 사이에 다른 탭이 끼어들지 않아야 한다 */
export type QuickTx = <T>(fn: (q: LocalQuick) => { q: LocalQuick; out: T }) => Promise<T>;
const cleanQuick = (v: unknown): LocalQuick => {
  const o = (v ?? {}) as Partial<LocalQuick>;
  return { rows: Array.isArray(o.rows) ? o.rows : [], names: o.names && typeof o.names === 'object' ? o.names : {} };
};
/**
 * 브라우저: IndexedDB 의 쓰기 트랜잭션 하나로 읽고 쓴다. 쓰기 트랜잭션은 탭이 달라도 차례로만 돌아,
 * 두 탭이 같은 때에 찾아도 한쪽의 짝짓기가 다른 쪽에 덮이지 않는다 (localStorage 는 탭 사이에 늦게 보여 덮어쓴다).
 */
export function idbQuickTx(name = 'siawar-quick'): QuickTx {
  return (fn) => new Promise((resolve, reject) => {
    const open = indexedDB.open(name, 1);
    open.onupgradeneeded = () => { open.result.createObjectStore('kv'); };
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const db = open.result;
      let out: unknown;
      try {
        const tx = db.transaction('kv', 'readwrite');
        const st = tx.objectStore('kv');
        const get = st.get('quick');
        get.onsuccess = () => {
          const r = fn(cleanQuick(get.result));
          out = r.out;
          st.put(r.q, 'quick');
        };
        tx.oncomplete = () => { db.close(); resolve(out as never); };
        tx.onerror = tx.onabort = () => { db.close(); reject(tx.error); };
      } catch (e) {
        db.close();
        reject(e);
      }
    };
  });
}
/** 그 밖 (vitest 등 한 프로세스): store 의 한 칸에 적는다 */
export function storeQuickTx(store: Store, key: string): QuickTx {
  return async (fn) => {
    let cur: unknown = null;
    try { cur = JSON.parse(store.getItem(key) ?? 'null'); } catch { cur = null; }
    const r = fn(cleanQuick(cur));
    try { store.setItem(key, JSON.stringify(r.q)); } catch { /* 그대로 */ }
    return r.out;
  };
}
/**
 * 테스트 모드 pvpJoin 이 판을 다시 읽어 보는 횟수 · 간격.
 * 두 탭은 localStorage 를 같이 쓰지만, 방장 탭이 쓴 값이 손님 탭에 보이기까지 잠깐 걸릴 수 있다
 * (탭마다 프로세스가 다르면 'start' 방송이 먼저 닿는다) → 바로 '판 없음'으로 거절하지 않고 조금 기다려 본다.
 */
const LOCAL_JOIN_TRIES = 10;
const LOCAL_JOIN_WAIT_MS = 100;
interface LocalRow {
  stars: Difficulty[]; soloWins: number;
  /** 사람마다: 1:1 승 · 판 수, 빠른 대전 실력 점수 (없으면 처음 점수) · 점수에 들어간 승 · 패 */
  pvpBy?: Record<string, { wins: number; games: number; rating?: number; ratedWins?: number; ratedLosses?: number }>; pvpRooms?: string[];
  /**
   * 이 기기에서 연 1:1 판 (서버 war_pvp_matches 대신, 같은 브라우저 두 탭이 같이 쓴다).
   * quick = 빠른 대전으로 연 판, rated = 그 판의 점수 [[청 전, 후], [홍 전, 후]] (기록한 탭이 적는다)
   */
  pvpMatches?: Record<string, { seed: number; players: [string, string]; host: string; joined: boolean; at: number; joinedAt?: number; quick?: boolean; rated?: [[number, number], [number, number]] }>;
  hardBest: number | null; plays: number; general: string; siaCoins: number; cat: boolean;
  /** acts = 저장한 그대로 (packSaved, 옛 기록은 표시 없음) */
  runs: Record<string, { difficulty: Difficulty; side: Side; general: string; seed: number; at: number; acts: unknown[]; savedAt: string | null }>;
  /** 오늘의 미션 (테스트 모드, 이 기기) */
  mis?: LocalMissions;
}

export function createLocalApi(store: Store, key = 'siawar:local', opts: LocalOptions = {}): WarApi {
  const now = opts.now ?? (() => Date.now());
  const wait = opts.wait ?? ((ms: number) => new Promise<void>((done) => setTimeout(done, ms)));
  const fresh = (): LocalRow => ({ stars: [], soloWins: 0, hardBest: null, plays: 0, general: 'rat', siaCoins: 0, cat: false, runs: {} });
  const read = (): LocalRow => {
    try {
      const v = JSON.parse(store.getItem(key) ?? 'null');
      if (v && typeof v === 'object') return { ...fresh(), ...v };
    } catch { /* 새로 */ }
    return fresh();
  };
  const write = (r: LocalRow) => { try { store.setItem(key, JSON.stringify(r)); } catch { /* 그대로 */ } };
  if (opts.reset) store.removeItem(key);
  if (opts.coins != null || opts.cat) {
    const r = read();
    if (opts.coins != null) r.siaCoins = opts.coins;
    if (opts.cat) r.cat = true;
    write(r);
  }
  const savedOf = (r: LocalRow): SavedRun | null => {
    const e = Object.entries(r.runs).sort((a, b) => b[1].at - a[1].at)[0];
    return e ? { run: e[0], difficulty: e[1].difficulty, side: e[1].side, general: e[1].general, seed: e[1].seed, ...unpackSaved(e[1].acts), savedAt: e[1].savedAt } : null;
  };
  const quickTx: QuickTx = opts.quickTx ?? (typeof indexedDB !== 'undefined' ? idbQuickTx() : storeQuickTx(store, `${key}:quick`));
  /** 1:1 판을 연다 (서버 _war_pvp_open). quick = 빠른 대전으로 짝이 된 판 */
  const openMatch = (code: string, opp: string, side: Side, quick: boolean): { no: number; seed: number } => {
    const r = read();
    const no = Math.max(now(), ...Object.keys(r.pvpMatches ?? {}).filter(k => k.startsWith(`${code}:`)).map(k => Number(k.split(':')[1]) + 1));
    const seed = Math.floor(Math.random() * 0x7fffffff);
    const players: [string, string] = side === 0 ? [opts.me ?? '', opp] : [opp, opts.me ?? ''];
    const all = Object.entries(r.pvpMatches ?? {}).filter(([, m]) => now() - m.at < 3600_000);
    r.pvpMatches = Object.fromEntries([...all, [`${code}:${no}`, { seed, players, host: opts.me ?? '', joined: false, at: now(), ...(quick ? { quick: true } : {}) }]]);
    write(r);
    return { no, seed };
  };
  /** 확인된 판 하나를 오늘 미션에 더한다 (서버 _mission_add 와 같은 셈, 받은 코인은 해피코인에) */
  const addMissions = (r: LocalRow, stats: MissionStats): MissionView => {
    const m = localDay(r.mis, kstDay(now()));
    const { gain, view } = addRun(MISSIONS, m, stats);
    r.mis = m;
    r.siaCoins += gain;
    return view;
  };
  return {
    async state() {
      const r = read();
      const pv = r.pvpBy?.[opts.me ?? ''];
      return {
        stars: r.stars, soloWins: r.soloWins, pvpWins: pv?.wins ?? 0, pvpGames: pv?.games ?? 0, hardBest: r.hardBest, plays: r.plays, general: r.general, saved: savedOf(r), siaCoins: r.siaCoins, pvpRank: null, hardRank: null, pending: 0,
        rating: pv?.rating ?? RATING_START, ratedWins: pv?.ratedWins ?? 0, ratedLosses: pv?.ratedLosses ?? 0,
      };
    },
    async start(difficulty, side, general) {
      const r = read();
      if (!DIFFS.includes(difficulty)) throw new ApiError('bad difficulty');
      if (side !== 0 && side !== 1) throw new ApiError('bad side');
      if (general === 'cat') { if (!r.cat) throw new ApiError('locked character'); }
      else if (!(SIDE_ZODIAC.flat() as string[]).includes(general)) throw new ApiError('bad character');
      else if (!(SIDE_ZODIAC[side] as readonly string[]).includes(general)) throw new ApiError('wrong side');
      const run = 'local-' + now().toString(36) + '-' + Math.floor(Math.random() * 1e9).toString(36);
      const seed = opts.seed ?? Math.floor(Math.random() * 2147483647);
      r.runs = { [run]: { difficulty, side, general, seed, at: now(), acts: [], savedAt: null } };
      r.general = general;
      write(r);
      return { run, seed };
    },
    async save(run, acts, rules = WAR_RULES) {
      const r = read();
      const x = r.runs[run];
      const packed = packSaved(acts, rules);
      if (!x || JSON.stringify(packed).length > LOG_CAP.json) return false;
      x.acts = packed;
      x.savedAt = new Date(now()).toISOString();
      write(r);
      return true;
    },
    async load() {
      return savedOf(read());
    },
    async finish(run, acts, rules = WAR_RULES) {
      const r = read();
      const x = r.runs[run];
      if (!x) return rejected('no run');
      let v;
      try {
        v = verifySolo({ seed: x.seed, difficulty: x.difficulty, side: x.side }, { rules, log: acts });
      } catch (e) {
        if (e instanceof VerifyError) { delete r.runs[run]; write(r); return rejected(e.message); }
        throw e;
      }
      delete r.runs[run];
      const result = v.winner === -1 ? 'draw' : v.playerWon ? 'win' : 'lose';
      let newStar = false;
      let newRecord = false;
      if (result === 'win') {
        r.soloWins++;
        if (!r.stars.includes(x.difficulty)) { r.stars.push(x.difficulty); newStar = true; }
        if (x.difficulty === 'hard' && (r.hardBest == null || v.turns < r.hardBest)) { r.hardBest = v.turns; newRecord = true; }
      }
      r.plays++;
      r.siaCoins++;
      const missions = addMissions(r, missionStats(v, x.side, x.difficulty));
      write(r);
      return {
        verified: true, result, why: v.why, turns: v.turns, difficulty: x.difficulty, stars: [...r.stars], newStar, soloWins: r.soloWins,
        hardBest: r.hardBest, newRecord, gotCoin: true, siaCoins: r.siaCoins, pvpRank: null, hardRank: null, missions,
      };
    },
    async pvpOpen(code, opp, side) {
      return openMatch(code, opp, side, false);
    },
    async quick(ver, o = {}) {
      const me = opts.me ?? '';
      const by = read().pvpBy ?? {};
      const mine = by[me]?.rating ?? RATING_START;
      // 서버 war_quick → _quick_seek 과 같은 규칙 (_shared/quick.ts). 차단 · 하루 판 수 한도는 테스트 모드에 없다
      const { reply, names } = await quickTx((q) => {
        const r = quickSeek(q.rows, me, { ver, rating: mine, how: o.how ?? null, drop: o.drop ?? null }, {
          now: now(), code: () => `q${Array.from({ length: 20 }, () => Math.floor(Math.random() * 16).toString(16)).join('')}`, seat: () => (Math.random() < 0.5 ? 0 : 1),
        });
        const all = { ...q.names, [me]: opts.name ?? '' };
        // 이름은 줄이 있는 사람 것만 남긴다
        const names = Object.fromEntries(r.rows.map((x) => [x.user, all[x.user] ?? '']));
        return { q: { rows: r.rows, names }, out: { reply: r.reply, names: all } };
      });
      if (reply.state !== 'pair') return { state: reply.state, waited: reply.state === 'wait' ? reply.waited : 0, mine, ...(reply.state === 'none' && reply.why ? { why: reply.why } : {}) };
      return {
        state: 'pair', waited: reply.waited, mine,
        pair: { code: reply.code, peer: reply.peer, name: (names[reply.peer] ?? '').slice(0, 12), rating: by[reply.peer]?.rating ?? RATING_START, seat: reply.seat, opened: reply.opened },
      };
    },
    async quickOpen(code) {
      const me = opts.me ?? '';
      const o = await quickTx((q) => {
        const r = openSeek(q.rows, me, code, now());
        return { q: r ? { ...q, rows: r.rows } : q, out: r ? { peer: r.peer, seat: r.seat } : null };
      });
      if (!o) throw new ApiError('no pair');
      return openMatch(code, o.peer, o.seat, true);
    },
    async pvpJoin(room) {
      let r = read();
      for (let i = 1; !r.pvpMatches?.[room] && i < LOCAL_JOIN_TRIES; i++) {
        await wait(LOCAL_JOIN_WAIT_MS);
        r = read();
      }
      const m = r.pvpMatches?.[room];
      if (!m || m.host === opts.me || !m.players.includes(opts.me ?? '')) return null;
      if (!m.joined) m.joinedAt = now();
      m.joined = true;
      write(r);
      return { seed: m.seed, players: m.players };
    },
    async pvpVoid(room) {
      // 서버 war_pvp_void 와 같은 규칙 (테스트 모드에는 '내 보고' 가 따로 없다: 보고하면 바로 기록된다)
      const r = read();
      const m = r.pvpMatches?.[room];
      if (!m || !m.players.includes(opts.me ?? '')) return true;
      if ((r.pvpRooms ?? []).includes(room)) return false;
      if (m.joined && now() - (m.joinedAt ?? m.at) > PVP_VOID_MS) return false;
      delete r.pvpMatches![room];
      write(r);
      return true;
    },
    async pvpFinish(report, me) {
      const m = read().pvpMatches?.[report.room];
      if (!m) return { recorded: false, winnerWins: null, gotCoin: false, winner: -1, error: 'no game' };
      if (!m.joined) return { recorded: false, winnerWins: null, gotCoin: false, winner: -1, error: 'not joined' };
      const c = checkPvpReport({ mode: 'pvp', rules: WAR_RULES, room: report.room, log: report.log, seed: m.seed, players: m.players }, me);
      if (!c.ok) return { recorded: false, winnerWins: null, gotCoin: false, winner: -1, error: c.error };
      const r = read();
      // 같은 브라우저의 두 탭이 같은 저장소를 쓴다: 방 판마다 한 번만 (서버와 같은 방식)
      const rooms = r.pvpRooms ?? [];
      const winner = c.result.winner;
      const by = (r.pvpBy ??= {});
      const seat = m.players[0] === me ? 0 : 1;
      const quick = m.quick === true;
      /** 내 점수 변화 (빠른 대전 판이 기록됐을 때) */
      const ratedOf = (by2: [[number, number], [number, number]] | undefined) => (quick && by2 ? { before: by2[seat][0], after: by2[seat][1] } : null);
      // 이 기기 저장소는 두 탭이 같이 쓴다: 해피코인은 한 번 더하지만 두 사람 모두 받은 것으로
      if ('draw' in c || rooms.includes(c.room)) {
        return { recorded: false, winnerWins: 'draw' in c ? null : by[c.winner]?.wins ?? 0, gotCoin: !('draw' in c), winner, quick, rated: 'draw' in c ? null : ratedOf(r.pvpMatches?.[report.room]?.rated) };
      }
      r.pvpRooms = [...rooms, c.room].slice(-50);
      for (const u of [c.winner, c.loser]) by[u] = { ...by[u], wins: (by[u]?.wins ?? 0) + (u === c.winner ? 1 : 0), games: (by[u]?.games ?? 0) + 1 };
      // 빠른 대전 판: 실력 점수 (서버 _war_rate 와 같은 식 — 하루 판 수 한도는 테스트 모드에 없다). 판에 [청, 홍] 순서로 적어 나중에 보낸 탭도 같은 값을 읽는다
      let rated: [[number, number], [number, number]] | undefined;
      if (quick) {
        const wr = by[c.winner].rating ?? RATING_START;
        const lr = by[c.loser].rating ?? RATING_START;
        const [wa, la] = ratedAfter(wr, lr);
        by[c.winner] = { ...by[c.winner], rating: wa, ratedWins: (by[c.winner].ratedWins ?? 0) + 1 };
        by[c.loser] = { ...by[c.loser], rating: la, ratedLosses: (by[c.loser].ratedLosses ?? 0) + 1 };
        rated = m.players[0] === c.winner ? [[wr, wa], [lr, la]] : [[lr, la], [wr, wa]];
        const row = r.pvpMatches?.[report.room];
        if (row) row.rated = rated;
      }
      r.siaCoins++;
      // 하루 미션: 이 기기 저장소는 두 탭이 같이 쓴다 — 기록한 탭의 사람 몫만
      const missions = addMissions(r, missionStats(c.result, seat as Side, null));
      write(r);
      return { recorded: true, winnerWins: by[c.winner].wins, gotCoin: true, winner, missions, quick, rated: ratedOf(rated) };
    },
    pendingCount: () => 0,
    async missions() {
      const day = kstDay(now());
      const m = localDay(read().mis, day);
      return missionView(MISSIONS, day, m.stats, m.done, m.bonus, m.coins, 0, []);
    },
    async ownedCat() { return read().cat; },
    async catProgress() { return { have: Math.min(3, read().soloWins), need: 3 }; },
    async buyCat() {
      const r = read();
      if (r.cat) return { ok: false, reason: 'owned', siaCoins: r.siaCoins, price: 80 };
      if (r.soloWins < 3) return { ok: false, reason: 'condition', have: r.soloWins, need: 3, siaCoins: r.siaCoins, price: 80 };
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

export async function getApi(local: boolean, uid: string | null, opts: LocalOptions = {}): Promise<WarApi> {
  let store: Store;
  try { store = typeof localStorage !== 'undefined' ? localStorage : memStore(); } catch { store = memStore(); }
  if (local || !uid) return createLocalApi(store, 'siawar:local', opts);
  return createSupabaseApi(await worldSupabase(), uid, store);
}
