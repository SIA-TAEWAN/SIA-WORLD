/**
 * 시아던전 서버 통신 (176_dungeon.sql · dungeon-finish). 화면은 이 파일의 DungeonApi 만 쓴다. 테스트 모드(?local=1)는 서버를 쓰지 않는다.
 *
 *   api.state()                          → DungeonInfo (dungeon_state: 최고 기록 · 이어할 판 · 해피코인)
 *   api.start(cls, mode)                 → StartInfo { run, seed, seq: 0, state: null } (dungeon_start)
 *   api.load(run)                        → StartInfo { run, seed, seq, state: 저장 지점 | null } (dungeon_load: 이어하기)
 *   api.join(run, cls)                   → StartInfo (dungeon_join: 둘이 하기 손님 — M2)
 *   api.chunk(run, seq, log, cmds, final) → ChunkAnswer (dungeon-finish). 거절(4xx)은 ApiError(reason, serverSeq), 일시 오류(5xx · 통신)는 Error
 *                                          하루 미션(20261208070359_dungeon_missions.sql)의 내 진행은 answerMissions(답) — ChunkAnswer 칸이 아니다
 *                                          (방장이 손님에게 답을 그대로 전하는 'rec' 메시지에 내 미션이 실려 가지 않게)
 *   api.missions()                       → MissionView 오늘의 미션 3개 + 내 진행 (mission_today('dungeon'))
 *   localMissions() · localMissionsAdd(통계) — 테스트 모드: 기기에만 (서버 _mission_add 와 같은 셈)
 *
 * 조각을 순서대로 보내고 다시 보내는 일은 ./chunks.ts (ChunkSender) 가 한다.
 */
import { DUNGEON_RULES } from '../../../../supabase/functions/_shared/dungeon/server.ts';
import type { ClassId, GameState } from '../rules.ts';
import type { ServerClient } from './world.ts';
import { addRun, kstDay, localDay, missionView, normalizeMissions, type LocalMissions, type MissionView } from '../../../../supabase/functions/_shared/missions.ts';
import { MISSIONS, type MissionStats } from '../../../../supabase/functions/_shared/dungeon/missions.ts';

export type { MissionView };

export class ApiError extends Error {
  constructor(message: string, readonly serverSeq?: number) {
    super(message);
  }
}

/** at = 저장 지점: 'intro' 장 처음 · 'shop' 장을 깬 뒤 상점 · 'route' 장을 깬 뒤 갈림길 (190) */
export type SaveAt = 'intro' | 'shop' | 'route';
export interface SavedRun { run: string; cls: ClassId; chapter: number; region: string; at: SaveAt; best: number; savedAt: string }
export interface SavedDuo extends SavedRun { host: boolean; partner: string; partnerNick: string; partnerClass: ClassId }
export interface DungeonInfo {
  bestSolo: number;
  bestSoloChapter: number;
  bestDuo: number;
  maxChapter: number;
  regions: string[];
  normalEnding: boolean;
  trueEnding: boolean;
  plays: number;
  soloRank: number | null;
  siaCoins: number;
  isAdmin: boolean;
  saved: SavedRun | null;
  savedDuo: SavedDuo[];
  /** 규칙이 바뀌어 저장한 판을 지웠다 (한 번만) */
  staleSave: boolean;
  /** 서버(SQL)의 규칙 버전 — 이 화면의 DUNGEON_RULES 와 다르면 새로 고침 안내 */
  rules: number;
}
export interface StartInfo { run: string; seed: number; seq: number; classes: ClassId[]; state: GameState | null; /** 관리자 모드 판 (최고 레벨 · 금화 무한) */ admin?: boolean }
export interface ChunkPlayer { user: string | null; score: number; coins: number; best: number; rank: number | null; siaCoins: number | null }
export interface ChunkAnswer {
  seq: number;
  final: boolean;
  /** 이 조각 끝이 저장 지점 (장 시작 · 상점 · 갈림길 입구 — 나갔다 오면 여기부터) */
  saved: boolean;
  chapter: number;
  cleared: number;
  players: ChunkPlayer[];
  duoRank: number | null;
}

export interface DungeonApi {
  state(): Promise<DungeonInfo>;
  start(cls: ClassId, mode?: 'solo' | 'duo', admin?: boolean): Promise<StartInfo>;
  load(run: string): Promise<StartInfo>;
  join(run: string, cls: ClassId): Promise<StartInfo>;
  chunk(run: string, seq: number, log: string, cmds: string, final: boolean): Promise<ChunkAnswer>;
  missions(): Promise<MissionView>;
}

/** 거절 까닭 → 화면 글 */
export const REASON: Record<string, string> = {
  'need login': '로그인이 필요해요',
  'game closed': '지금은 닫혀 있는 게임이에요',
  'bad class': '고를 수 없는 직업이에요',
  'bad mode': '고를 수 없는 방식이에요',
  'old rules': '게임이 새로 바뀌었어요. 새로 고침해 주세요',
  'bad log': '기록이 이상해서 서버가 받지 않았어요',
  'too fast': '기록이 너무 빨라서 서버가 받지 않았어요',
  'too late': '판이 너무 오래돼서 이어할 수 없어요',
  'already finished': '이미 끝난 판이에요',
  'no run': '판을 찾지 못했어요',
  'not host': '이 판을 보낼 수 없어요',
  'bad result': '기록이 이상해서 서버가 받지 않았어요',
  'bad run': '판 정보가 이상해서 서버가 받지 않았어요',
  'bad seq': '기록 순서가 맞지 않아 서버가 받지 않았어요',
  'not admin': '관리자만 할 수 있어요',
  'no partner': '친구가 판에 들어오지 않았어요',
  'not duo': '둘이 하는 판이 아니에요',
  'own run': '내가 만든 판이에요',
  full: '판에 이미 두 사람이 있어요',
  'same class': '친구와 다른 직업을 골라 주세요',
  started: '이미 시작한 판이에요',
};
export const reasonText = (e: unknown) => (e instanceof ApiError ? REASON[e.message] ?? e.message : '서버에 연결하지 못했어요');

const KNOWN = ['need login', 'game closed', 'bad mode', 'bad class', 'old rules', 'bad log', 'too fast', 'too late', 'already finished', 'stale seq', 'no run', 'not host',
  'no partner', 'bad result', 'bad run', 'bad seq', 'not duo', 'own run', 'same class', 'started', 'full', 'not admin'];
const rejectOf = (msg: string) => KNOWN.find((k) => msg.includes(k)) ?? null;

const num = (v: unknown, d = 0) => (typeof v === 'number' && Number.isFinite(v) ? v : typeof v === 'string' && v !== '' && Number.isFinite(Number(v)) ? Number(v) : d);
const str = (v: unknown, d = '') => (typeof v === 'string' ? v : d);
const RPC_TIMEOUT_MS = 12_000;
const FN_TIMEOUT_MS = 25_000;
const withTimeout = <T>(p: PromiseLike<T>, ms: number) =>
  Promise.race([Promise.resolve(p), new Promise<never>((_, rej) => setTimeout(() => rej(new Error('timeout')), ms))]);

const CLASSES: readonly string[] = ['knight', 'mage', 'elf', 'cleric', 'thief'];
const cls = (v: unknown): ClassId => (typeof v === 'string' && CLASSES.includes(v) ? (v as ClassId) : 'knight');

function savedOf(v: unknown): SavedRun | null {
  const o = v as Record<string, unknown> | null;
  if (!o || typeof o !== 'object' || typeof o.run !== 'string') return null;
  return { run: o.run, cls: cls(o.cls ?? o.myClass), chapter: Math.max(1, num(o.chapter, 1)), region: str(o.region, 'rat'), at: o.at === 'shop' || o.at === 'route' ? o.at : 'intro', best: num(o.best), savedAt: str(o.savedAt) };
}

export function normalizeInfo(d: unknown): DungeonInfo {
  const o = (d ?? {}) as Record<string, unknown>;
  const arr = (v: unknown) => (Array.isArray(v) ? v : []);
  return {
    bestSolo: num(o.bestSolo), bestSoloChapter: num(o.bestSoloChapter), bestDuo: num(o.bestDuo), maxChapter: num(o.maxChapter),
    regions: arr(o.regions).filter((v): v is string => typeof v === 'string'),
    normalEnding: o.normalEnding === true, trueEnding: o.trueEnding === true, plays: num(o.plays),
    soloRank: o.soloRank == null ? null : num(o.soloRank), siaCoins: num(o.siaCoins), isAdmin: o.isAdmin === true,
    saved: savedOf(o.saved),
    savedDuo: arr(o.savedDuo).map((v) => {
      const s = savedOf(v);
      const q = v as Record<string, unknown>;
      return s ? { ...s, host: q.host === true, partner: str(q.partner), partnerNick: str(q.partnerNick, '?'), partnerClass: cls(q.partnerClass) } : null;
    }).filter((v): v is SavedDuo => !!v),
    staleSave: o.staleSave === true,
    rules: num(o.rules),
  };
}

export function normalizeStart(d: unknown): StartInfo {
  const o = (d ?? {}) as Record<string, unknown>;
  const run = str(o.run);
  if (!run) throw new Error('no run');
  const players = (Array.isArray(o.players) ? o.players : []) as Record<string, unknown>[];
  const state = o.state && typeof o.state === 'object' ? (o.state as GameState) : null;
  return { run, seed: num(o.seed), seq: num(o.seq), classes: players.map((p) => cls(p?.cls)), state, admin: o.admin === true };
}

/** 조각 답 → 그 답의 내 하루 미션 진행 (안 센 조각 · 손님에게 전해진 답은 null) */
const ANSWER_MISSIONS = new WeakMap<ChunkAnswer, MissionView>();
export const answerMissions = (a: ChunkAnswer | null | undefined): MissionView | null => (a ? ANSWER_MISSIONS.get(a) ?? null : null);

export function normalizeChunk(d: unknown): ChunkAnswer {
  const o = (d ?? {}) as Record<string, unknown>;
  const players = (Array.isArray(o.players) ? o.players : []).map((p) => {
    const q = (p ?? {}) as Record<string, unknown>;
    return { user: typeof q.user === 'string' ? q.user : null, score: num(q.score), coins: num(q.coins), best: num(q.best), rank: q.rank == null ? null : num(q.rank), siaCoins: q.siaCoins == null ? null : num(q.siaCoins) };
  });
  const a: ChunkAnswer = { seq: num(o.seq), final: o.final === true, saved: o.saved === true, chapter: num(o.chapter, 1), cleared: num(o.cleared), players, duoRank: o.duoRank == null ? null : num(o.duoRank) };
  const m = normalizeMissions(MISSIONS, o.missions);
  if (m) ANSWER_MISSIONS.set(a, m);
  return a;
}

export function createServerApi(c: ServerClient): DungeonApi {
  const call = async (fn: string, args?: Record<string, unknown>) => {
    const res = await withTimeout(c.rpc(fn, args), RPC_TIMEOUT_MS);
    if (res.error) {
      const why = rejectOf(res.error.message);
      throw why ? new ApiError(why) : new Error(res.error.message);
    }
    return res.data;
  };
  return {
    async state() { return normalizeInfo(await call('dungeon_state')); },
    async start(c1, mode = 'solo', admin = false) { return normalizeStart(await call('dungeon_start', admin ? { p_class: c1, p_mode: mode, p_admin: true } : { p_class: c1, p_mode: mode })); },
    async load(run) { return normalizeStart(await call('dungeon_load', { p_run: run })); },
    async join(run, c1) { return normalizeStart(await call('dungeon_join', { p_run: run, p_class: c1 })); },
    async chunk(run, seq, log, cmds, final) {
      const res = await withTimeout(c.functions.invoke('dungeon-finish', { body: { rules: DUNGEON_RULES, runId: run, seq, log, cmds, final } }), FN_TIMEOUT_MS);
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
    async missions() {
      const m = normalizeMissions(MISSIONS, await call('mission_today', { p_game: 'dungeon' }));
      if (!m) throw new Error('bad missions');
      return m;
    },
  };
}

// ---------------- 테스트 모드 하루 미션 (기기에만) ----------------
const LOCAL_MIS_KEY = 'sia:dungeon:local:mis';
const readLocalMis = (): LocalMissions | null => { try { return JSON.parse(localStorage.getItem(LOCAL_MIS_KEY) ?? 'null') as LocalMissions | null; } catch { return null; } };
/** 테스트 모드: 오늘 미션 */
export function localMissions(now = Date.now()): MissionView {
  const m = localDay(readLocalMis(), kstDay(now));
  return missionView(MISSIONS, m.day, m.stats, m.done, m.bonus, m.coins, 0, []);
}
/** 테스트 모드: 끝난 판 하나를 더한다 */
export function localMissionsAdd(stats: Partial<MissionStats>, now = Date.now()): MissionView {
  const m = localDay(readLocalMis(), kstDay(now));
  const { view } = addRun(MISSIONS, m, stats);
  try { localStorage.setItem(LOCAL_MIS_KEY, JSON.stringify(m)); } catch { /* 이번만 */ }
  return view;
}
