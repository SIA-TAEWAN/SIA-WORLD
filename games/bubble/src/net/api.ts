/**
 * 시아보글 서버 통신 (153_bubble.sql · bubble-finish). 화면은 이 파일의 BubbleApi 만 쓴다.
 *
 *   api.state()                        → BubbleInfo (bubble_state)
 *   api.start(character, region, mode) → StartInfo { run, seed, startRegion } (bubble_start, mode 'solo' | 'duo')
 *   api.join(run, character)           → StartInfo (bubble_join: 둘이 하기 손님)
 *   api.partnerJoined(run, character)  → 테스트 모드만: 손님이 들어왔다고 이 기기의 가짜 서버에 알린다 (Supabase 는 아무 일 없음)
 *   api.chunk(run, seq, log, final)    → ChunkResult (bubble-finish). 거절(4xx)은 ApiError(reason, serverSeq), 일시 오류(5xx · 통신)는 Error
 *                                        missions = 이 조각까지 더한 내(방장) 오늘 미션 진행 (20261208070354_bubble_missions.sql, 안 센 조각은 null)
 *   api.missions()                     → MissionView 오늘의 미션 3개 + 내 진행 (mission_today('bubble')) — 둘이 하기 손님은 결과 뒤 이것으로 다시 읽는다
 *
 * 조각을 순서대로 보내고 다시 보내는 일은 ../game/chunks.ts (ChunkSender) 가 한다.
 * 테스트 모드(createLocalApi)는 서버처럼 같은 엔진으로 조각을 이어서 다시 돌려 결과를 만든다 (이 기기에만 저장).
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import { BUBBLE_RULES, CAT_NEED, REGION_CHAR, createGame, isOver, replayChunk, resultOf, type GameState, type RunResult } from '../rules.ts';
import { addRun, kstDay, localDay, missionView, normalizeMissions, type LocalMissions, type MissionView } from '../../../../supabase/functions/_shared/missions.ts';
import { MISSIONS, MissionTally } from '../../../../supabase/functions/_shared/bubble/missions.ts';

export type { MissionView };

export class ApiError extends Error {
  constructor(message: string, readonly serverSeq?: number) {
    super(message);
  }
}

export interface BubbleInfo {
  unlockedRegion: number;
  chars: string[];
  cleared: number[];
  titles: string[];
  bestSolo: number;
  bestSoloRound: number;
  bestDuo: number;
  normalEnding: boolean;
  trueEnding: boolean;
  soloRank: number | null;
  siaCoins: number;
  isAdmin: boolean;
}
export interface StartInfo { run: string; seed: number; startRegion: number }
export interface ChunkPlayer { user: string | null; score: number; gotCoin: boolean; best: number; rank: number | null; siaCoins: number | null }
export interface ChunkResult {
  seq: number;
  final: boolean;
  round: number;
  unlockedRegion: number;
  players: ChunkPlayer[];
  /** 둘이 하기 팀 순위 (마지막 조각) */
  duoRank: number | null;
  /** 하루 미션: 이 조각까지 더한 내 오늘 진행 (players 에는 넣지 않는다 — 손님에게 가는 rec 메시지는 그대로) */
  missions: MissionView | null;
  result: RunResult | null;
}

export interface BubbleApi {
  local: boolean;
  state(): Promise<BubbleInfo>;
  start(character: string, region: number, mode?: 'solo' | 'duo'): Promise<StartInfo>;
  join(run: string, character: string): Promise<StartInfo>;
  partnerJoined(run: string, character: string): void;
  chunk(run: string, seq: number, log: string, final: boolean): Promise<ChunkResult>;
  missions(): Promise<MissionView>;
}

/** 거절 까닭 → 화면 글 */
export const REASON: Record<string, string> = {
  'need login': '로그인이 필요해요',
  'game closed': '지금은 닫혀 있는 게임이에요',
  'locked region': '아직 열리지 않은 지역이에요',
  'bad region': '고를 수 없는 지역이에요',
  'locked character': '아직 열리지 않은 캐릭터예요',
  'bad character': '고를 수 없는 캐릭터예요',
  'old rules': '게임이 새로 바뀌었어요. 새로 고침해 주세요',
  'bad log': '기록이 이상해서 서버가 받지 않았어요',
  'too fast': '기록이 너무 빨라서 서버가 받지 않았어요',
  'too late': '판이 너무 오래돼서 서버가 받지 않았어요',
  'already finished': '이미 끝난 판이에요',
  'no run': '판을 찾지 못했어요',
  'not host': '이 판을 보낼 수 없어요',
  'bad result': '기록이 이상해서 서버가 받지 않았어요',
  'no partner': '친구가 판에 들어오지 않았어요',
  'not duo': '둘이 하는 판이 아니에요',
  'own run': '내가 만든 판이에요',
  full: '판에 이미 두 사람이 있어요',
  'same character': '친구와 다른 캐릭터를 골라 주세요',
  started: '이미 시작한 판이에요',
};
export const reasonText = (e: unknown) => (e instanceof ApiError ? REASON[e.message] ?? e.message : '서버에 연결하지 못했어요');

const KNOWN = ['need login', 'game closed', 'bad mode', 'bad region', 'locked region', 'bad character', 'locked character', 'old rules', 'bad log', 'too fast', 'too late',
  'already finished', 'stale seq', 'no run', 'not host', 'no partner', 'bad result', 'bad run', 'bad seq', 'not duo', 'own run', 'same character', 'started', 'full'];
const rejectOf = (msg: string) => KNOWN.find((k) => msg.includes(k)) ?? null;

const num = (v: unknown, d = 0) => (typeof v === 'number' && Number.isFinite(v) ? v : typeof v === 'string' && v !== '' && Number.isFinite(Number(v)) ? Number(v) : d);
const RPC_TIMEOUT_MS = 12_000;
const FN_TIMEOUT_MS = 25_000;
const withTimeout = <T>(p: PromiseLike<T>, ms: number) =>
  Promise.race([Promise.resolve(p), new Promise<never>((_, rej) => setTimeout(() => rej(new Error('timeout')), ms))]);

export function normalizeInfo(d: unknown): BubbleInfo {
  const o = (d ?? {}) as Record<string, unknown>;
  const arr = (v: unknown) => (Array.isArray(v) ? v : []);
  return {
    unlockedRegion: Math.min(12, Math.max(1, num(o.unlockedRegion, 1))),
    chars: arr(o.chars).filter((v): v is string => typeof v === 'string'),
    cleared: arr(o.cleared).map((v) => num(v)).filter((v) => v >= 1 && v <= 12),
    titles: arr(o.titles).filter((v): v is string => typeof v === 'string'),
    bestSolo: num(o.bestSolo), bestSoloRound: num(o.bestSoloRound), bestDuo: num(o.bestDuo),
    normalEnding: o.normalEnding === true, trueEnding: o.trueEnding === true,
    soloRank: o.soloRank == null ? null : num(o.soloRank), siaCoins: num(o.siaCoins), isAdmin: o.isAdmin === true,
  };
}

export function normalizeChunk(d: unknown): ChunkResult {
  const o = (d ?? {}) as Record<string, unknown>;
  const players = (Array.isArray(o.players) ? o.players : []).map((p) => {
    const q = (p ?? {}) as Record<string, unknown>;
    return { user: typeof q.user === 'string' ? q.user : null, score: num(q.score), gotCoin: q.gotCoin === true, best: num(q.best), rank: q.rank == null ? null : num(q.rank), siaCoins: q.siaCoins == null ? null : num(q.siaCoins) };
  });
  return { seq: num(o.seq), final: o.final === true, round: num(o.round), unlockedRegion: num(o.unlockedRegion, 1), players, duoRank: o.duoRank == null ? null : num(o.duoRank),
    missions: normalizeMissions(MISSIONS, o.missions), result: (o.result as RunResult) ?? null };
}

interface ServerClient {
  rpc(fn: string, args?: Record<string, unknown>): PromiseLike<{ data: unknown; error: { message: string } | null }>;
  functions: { invoke(fn: string, o: { body: unknown }): Promise<{ data: unknown; error: { message: string; context?: { status?: number; json?: () => Promise<unknown> } } | null }> };
}

export function createSupabaseApi(sb: SupabaseClient): BubbleApi {
  const c = sb as unknown as ServerClient;
  const call = async (fn: string, args?: Record<string, unknown>) => {
    const res = await withTimeout(c.rpc(fn, args), RPC_TIMEOUT_MS);
    if (res.error) {
      const why = rejectOf(res.error.message);
      throw why ? new ApiError(why) : new Error(res.error.message);
    }
    return res.data;
  };
  return {
    local: false,
    async state() { return normalizeInfo(await call('bubble_state')); },
    async start(character, region, mode = 'solo') {
      const d = (await call('bubble_start', { p_character: character, p_start_region: region, p_mode: mode })) as Record<string, unknown>;
      const run = String(d?.run ?? '');
      if (!run) throw new Error('no run');
      return { run, seed: num(d.seed), startRegion: num(d.startRegion, region) };
    },
    async join(run, character) {
      const d = (await call('bubble_join', { p_run: run, p_character: character })) as Record<string, unknown>;
      if (!d?.run) throw new Error('no run');
      return { run: String(d.run), seed: num(d.seed), startRegion: num(d.startRegion, 1) };
    },
    partnerJoined() { /* 서버는 bubble_join 으로 이미 안다 */ },
    async chunk(run, seq, log, final) {
      const res = await withTimeout(c.functions.invoke('bubble-finish', { body: { rules: BUBBLE_RULES, runId: run, seq, log, final } }), FN_TIMEOUT_MS);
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
      const m = normalizeMissions(MISSIONS, await call('mission_today', { p_game: 'bubble' }));
      if (!m) throw new Error('bad missions');
      return m;
    },
  };
}

// ---------------- 테스트 모드 ----------------

const LOCAL_KEY = 'sia:bubble:local';
const LOCAL_MIS_KEY = 'sia:bubble:local:mis';
interface LocalSave { unlockedRegion: number; chars: string[]; cleared: number[]; titles: string[]; bestSolo: number; bestSoloRound: number; normalEnding: boolean; siaCoins: number }

export function createLocalApi(opts: { coins: number; locked: boolean; seed: number | null }): BubbleApi {
  const all: LocalSave = { unlockedRegion: 12, chars: [...REGION_CHAR], cleared: [], titles: [], bestSolo: 0, bestSoloRound: 0, normalEnding: false, siaCoins: opts.coins };
  const fresh: LocalSave = { ...all, unlockedRegion: 1, chars: ['rat'] };
  let save: LocalSave = opts.locked ? fresh : all;
  try {
    const v = JSON.parse(localStorage.getItem(LOCAL_KEY) ?? 'null') as Partial<LocalSave> | null;
    if (v && !opts.locked) save = { ...save, bestSolo: num(v.bestSolo), bestSoloRound: num(v.bestSoloRound), cleared: Array.isArray(v.cleared) ? v.cleared : [], normalEnding: v.normalEnding === true };
  } catch { /* 처음부터 */ }
  const persist = () => { try { localStorage.setItem(LOCAL_KEY, JSON.stringify(save)); } catch { /* 이번만 */ } };
  // 하루 미션 (서버 _mission_add 와 같은 셈, 1P 것만)
  const readMis = (): LocalMissions | null => { try { return JSON.parse(localStorage.getItem(LOCAL_MIS_KEY) ?? 'null') as LocalMissions | null; } catch { return null; } };
  const writeMis = (m: LocalMissions) => { try { localStorage.setItem(LOCAL_MIS_KEY, JSON.stringify(m)); } catch { /* 이번만 */ } };
  const runs = new Map<string, { state: GameState | null; seq: number; done: boolean; seed: number; region: number; chars: string[] }>();
  return {
    local: true,
    async state() {
      return { ...save, bestDuo: 0, trueEnding: false, soloRank: save.bestSolo > 0 ? 1 : null, isAdmin: false, cleared: [...save.cleared], chars: [...save.chars] };
    },
    async start(character, region, mode = 'solo') {
      if (region > save.unlockedRegion) throw new ApiError('locked region');
      const run = `local-${Date.now().toString(36)}${Math.floor(Math.random() * 1e6).toString(36)}`;
      const seed = opts.seed ?? Math.floor(Math.random() * 2_000_000_000);
      // 둘이 하기: 손님이 들어오면(partnerJoined) 판을 만든다
      runs.set(run, { state: mode === 'solo' ? createGame({ seed, startRegion: region, players: [{ character }] }) : null, seq: 0, done: false, seed, region, chars: [character] });
      return { run, seed, startRegion: region };
    },
    async join(run, character) {
      // 테스트 모드 손님: 방장 기기의 가짜 서버는 다른 탭에 있다 → 지역 · 캐릭터만 이 기기 기준으로 본다
      const r = runs.get(run);
      if (r && r.chars[0] === character) throw new ApiError('same character');
      return { run, seed: r?.seed ?? 0, startRegion: r?.region ?? 1 };
    },
    partnerJoined(run, character) {
      const r = runs.get(run);
      if (!r || r.state) return;
      r.chars = [r.chars[0], character];
      r.state = createGame({ seed: r.seed, startRegion: r.region, players: r.chars.map((c) => ({ character: c })) });
    },
    async chunk(run, seq, log, final) {
      const r = runs.get(run);
      if (!r) throw new ApiError('no run');
      if (!r.state) throw new ApiError('no partner');
      if (r.done) throw new ApiError('already finished');
      if (seq !== r.seq) throw new ApiError('stale seq', r.seq);
      const tally = new MissionTally(r.state.players.length);
      replayChunk(r.state, log, undefined, (st) => tally.add(st));
      r.seq++;
      const result = resultOf(r.state);
      for (const n of result.regionsCleared) {
        if (!save.cleared.includes(n)) save.cleared.push(n);
        save.unlockedRegion = Math.max(save.unlockedRegion, Math.min(12, n + 1));
        if (n > 1 && !save.chars.includes(REGION_CHAR[n - 1])) save.chars.push(REGION_CHAR[n - 1]);
        if (n === 1 && !save.titles.includes('rat_master')) save.titles.push('rat_master');
      }
      const done = final || isOver(r.state);
      let gotCoin = false;
      if (done) {
        r.done = true;
        if (result.total > save.bestSolo) { save.bestSolo = result.total; save.bestSoloRound = result.round; }
        if (result.ending !== 'none') save.normalEnding = true;
        save.siaCoins++;
        gotCoin = true;
      }
      if (done) tally.finish(r.state);
      const m = localDay(readMis(), kstDay(Date.now()));
      const added = addRun(MISSIONS, m, tally.stats[0]);
      writeMis(m);
      save.siaCoins += added.gain;
      persist();
      return {
        seq: r.seq, final: done, round: result.round, unlockedRegion: save.unlockedRegion, result, missions: added.view,
        duoRank: done && r.chars.length > 1 ? 1 : null,
        players: result.scores.map((score, i) => ({ user: i === 0 ? 'local-me' : 'local-partner', score: r.chars.length > 1 ? score : result.total, gotCoin, best: r.chars.length > 1 ? Math.max(score, result.total) : save.bestSolo, rank: done ? 1 : null, siaCoins: save.siaCoins })),
      };
    },
    async missions() {
      const m = localDay(readMis(), kstDay(Date.now()));
      return missionView(MISSIONS, m.day, m.stats, m.done, m.bonus, m.coins, 0, []);
    },
  };
}

/** 고양이: 테스트 모드에서 사기 (지역 CAT_NEED 개를 깼거나 모두 열림) */
export function localCanBuyCat(info: BubbleInfo) {
  return info.cleared.length >= CAT_NEED || info.unlockedRegion >= 12;
}
