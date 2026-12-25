import type { SupabaseClient } from '@supabase/supabase-js';
import type { ZodiacId } from '../game/constants';
import { worldSupabase } from './world';
import { isLockedError } from '../game/unlock';
import { isCharId } from '../game/constants';
import { GHOST_MAX_PRESSES, parseGhost, type Ghost, type GhostKind } from '../game/ghost';
import { RACE_RULES, VerifyError, verifyRun } from '../../../../supabase/functions/_shared/race/verify.ts';
import { addRun, kstDay, localDay, missionView, normalizeMissions, type LocalMissions, type MissionView } from '../../../../supabase/functions/_shared/missions.ts';
import { MISSIONS } from '../../../../supabase/functions/_shared/race/missions.ts';

export type { MissionView };

/** 한 판의 시각 (모두 서버 시각 ms): '준비' 표시와 GO */
export interface GoInfo {
  round: number;
  readyAt: number;
  goAt: number;
}

export interface SubmitResult {
  /** 서버(랭킹)에 올라갔는가 */
  saved: boolean;
  /** 내 최고 기록 (ms) — 서버가 받지 않았고 기기에도 기록이 없으면 null */
  bestMs: number | null;
  /** 이번 기록이 개인 최고 기록인가 */
  improved: boolean;
  /** 서버가 잠긴 캐릭터라서 거절했다 ('locked character') */
  locked?: boolean;
  /** 서버가 시간 검사로 거절했다 ('bad time': 도착한 지 한참 뒤에 올라왔다 — 대개 화면을 가렸을 때) */
  late?: boolean;
  /** 서버의 규칙 판(RACE_RULES)이 이 탭과 다르다 ('old rules' 409 — 탭을 연 뒤 새 규칙이 배포됐다): 새로고침 안내 */
  outdated?: boolean;
}

/** 완주 한 판을 서버(race-finish)로 보낼 것: 이 누름 기록을 서버가 그날 트랙에서 다시 달려 ms 와 같은지 본다 */
export interface FinishInput {
  /** 오늘의 도전 방 키 · race_go 가 매긴 판 번호 */
  room: string;
  round: number;
  /** 그날 트랙 'YYYY-MM-DD' */
  day: string;
  char: ZodiacId;
  /** 기기가 본 도착 기록 (ms) */
  ms: number;
  /** 실제로 들어간 누름 [걸음 번호, 0 출발 · 1 점프 · 2 슬라이딩] */
  presses: [number, GhostKind][];
}

/** race-finish 의 결과: 역대 기록 · 오늘의 도전(들어간 날짜, 못 넣었으면 null) · 그날 고스트로 바뀌었는가 */
export interface FinishResult {
  record: SubmitResult;
  day: string | null;
  ghostSaved: boolean;
  /** 하루 미션 (서버 _mission_add('race') 결과: 이번 판으로 받은 코인 · 깬 미션). 없거나 못 받았으면 null */
  missions?: MissionView | null;
}

export interface RankRow {
  place: number;
  userId: string;
  nickname: string;
  bestMs: number;
  character: string;
}

/** 그날 1위 고스트 (095_race_ghost.sql 의 race_ghost_top). ghost 는 아직 확인 전 (받는 기기가 다시 달려 본다) */
export interface GhostTop {
  ghost: unknown;
  nickname: string;
  char: ZodiacId;
  ms: number;
  /** 그 사람의 역대 최고 기록 순위 (없으면 null) */
  place: number | null;
  /** 그날 순위 (1위의 고스트가 없으면 고스트가 있는 사람 중 가장 높은 순위) */
  dayPlace: number;
  /** 내 고스트인가 */
  me: boolean;
}

export interface RaceApi {
  kind: 'supabase' | 'local';
  /** 기기 시계를 서버 시각에 맞춘다 */
  syncClock(): Promise<void>;
  /** 이번 판의 준비·GO 시각을 서버에서 받는다 (room: 오늘의 도전 방 키) */
  go(room: string): Promise<GoInfo>;
  /**
   * 완주 기록 올리기 (182_race_verify.sql · race-finish): 서버가 누름 기록으로 다시 달려 본 뒤 역대 기록 · 해피코인 ·
   * 오늘의 도전 · 주간 · 그날 고스트를 한 번에 남긴다. 통신 실패면 잠깐 쉬고 다시 (모두 3번). 예외를 던지지 않는다
   */
  finish(input: FinishInput): Promise<FinishResult>;
  /** 내 최고 기록 (없으면 null) */
  myBest(): Promise<number | null>;
  /**
   * 역대 최고 기록 순위 (서버 race_ranking 뷰의 place, 읽기만): 사용자 id → 순위.
   * 기록이 없는 사람은 빠진다. 못 읽으면(통신 오류·테스트 모드) 빈 표 — 화면은 구름으로 그린다
   */
  places(ids: readonly string[]): Promise<Record<string, number>>;
  /** 그날 1위 고스트 (없거나 못 읽으면 null) */
  ghostTop(day: string): Promise<GhostTop | null>;
  /**
   * 내 이번 주 순위 (096_race_weekly.sql 의 race_weekly_ranking 뷰 place, 읽기만).
   * 이번 주 기록이 없으면 null, 못 읽으면(통신 오류·테스트 모드) undefined
   */
  weeklyPlace(): Promise<number | null | undefined>;
  /** 🎯 오늘의 미션 3개 + 내 진행 (mission_today('race'), 테스트 모드는 기기 저장). 못 읽으면 던진다 */
  missions(): Promise<MissionView>;
}

/** race_ghost_top 의 답 → GhostTop (모양이 이상하면 null) */
export function ghostTopOf(d: unknown): GhostTop | null {
  if (!d || typeof d !== 'object') return null;
  const o = d as Record<string, unknown>;
  const ch = o.character;
  const dayPlace = Number(o.day_place);
  const ms = Number(o.ms);
  if (!isCharId(ch) || !(dayPlace >= 1) || !(ms > 0) || !o.ghost) return null;
  const place = Number(o.place);
  return { ghost: o.ghost, nickname: String(o.nickname ?? ''), char: ch, ms, place: place >= 1 ? place : null, dayPlace, me: o.me === true };
}

/** GO 요청부터 '준비' 표시까지 (서버 race_go 의 lead_ms 와 같은 값 — 최신 정의 095_race_ghost.sql) */
const LEAD_MS = 1200;
/** '준비'(카운트 3 · 2 · 1 시작)부터 GO 까지 (서버 race_go 의 count_ms 와 같은 값 — 최신 정의 20261213004849_race_skill.sql) */
export const COUNT_MS = 3000;
/** 같은 사람이 race_go 를 다시 부를 수 있는 최소 간격 (서버 031_race_150m.sql 의 gap_ms 와 같은 값) */
export const GO_GAP_MS = 4000;

/**
 * 서버가 'too soon'(같은 사람이 4초 안에 다시 GO 요청)으로 거절했다.
 * 이때 기기 시계로 판을 열면 서버에 그 판이 없어 기록·코인이 하나도 남지 않으므로, 조금 뒤 다시 물어야 한다
 */
export class GoTooSoonError extends Error {
  constructor() {
    super('too soon');
    this.name = 'GoTooSoonError';
  }
}

/** race-finish 를 기다리는 최대 시간 (넘으면 통신 실패로 보고 다시) */
const FN_TIMEOUT_MS = 15_000;
/** RPC (서버 시각 · GO · 고스트 · 미션) 를 기다리는 최대 시간 — 멈춘 요청에 화면이 끝없이 기다리지 않게 */
const RPC_TIMEOUT_MS = 8_000;
const withTimeout = <T>(p: PromiseLike<T>, ms: number) =>
  Promise.race([Promise.resolve(p), new Promise<T>((_, rej) => setTimeout(() => rej(new Error('timeout')), ms))]);

let offset = 0;
/** 서버 시각 (ms). syncClock 전에는 기기 시각 */
export const serverNow = () => Date.now() + offset;

/** 서버 없이 정한 시각 (테스트 모드, 또는 서버 함수가 실패했을 때) */
function localGo(): GoInfo {
  const now = serverNow();
  const readyAt = now + LEAD_MS;
  // 판 번호는 시각으로: 다시 도전해도 겹치지 않고 늘어난다
  return { round: Math.floor(now / 1000) % 100000000, readyAt, goAt: readyAt + COUNT_MS };
}

const bestKey = (uid: string) => `siarace:best150:${uid}`;
function readLocalBest(uid: string): number | null {
  try {
    const n = Number(localStorage.getItem(bestKey(uid)));
    return n > 0 ? n : null;
  } catch {
    return null;
  }
}
function saveLocalBest(uid: string, ms: number): SubmitResult {
  const old = readLocalBest(uid);
  const improved = old === null || ms < old;
  if (improved) {
    try {
      localStorage.setItem(bestKey(uid), String(ms));
    } catch {
      /* 저장 못 해도 계속 */
    }
  }
  return { saved: false, bestMs: improved ? ms : old!, improved };
}

/** 테스트 모드: 기기에 그날 내 최고 고스트 (다음 판에 같이 달린다) */
const ghostKey = (uid: string, day: string) => `siarace:ghost:${uid}:${day}`;
function readLocalGhost(uid: string, day: string): Ghost | null {
  try {
    return parseGhost(JSON.parse(localStorage.getItem(ghostKey(uid, day)) ?? 'null'));
  } catch {
    return null;
  }
}

/** 테스트 모드: 기기에 오늘 미션 (서버 _mission_add 와 같은 셈) */
const misKey = (uid: string) => `siarace:missions:${uid}`;
function readLocalMissions(uid: string, day: string): LocalMissions {
  try {
    return localDay(JSON.parse(localStorage.getItem(misKey(uid)) ?? 'null') as LocalMissions | null, day);
  } catch {
    return localDay(null, day);
  }
}
function saveLocalMissions(uid: string, m: LocalMissions) {
  try {
    localStorage.setItem(misKey(uid), JSON.stringify(m));
  } catch {
    /* 저장 못 해도 계속 */
  }
}

export function createLocalApi(uid: string): RaceApi {
  return {
    kind: 'local',
    async syncClock() {},
    async go() {
      return localGo();
    },
    async finish(input) {
      // 서버와 같은 검증을 기기에서 (테스트 모드에서도 다시 달려 맞는 기록만 남긴다)
      let stats;
      try {
        stats = verifyRun({ rules: RACE_RULES, day: input.day, presses: input.presses, ms: input.ms }).stats;
      } catch (e) {
        if (!(e instanceof VerifyError)) throw e;
        console.warn('[시아레이스] 기록 검증 실패', e.message);
        return { record: { saved: false, bestMs: readLocalBest(uid), improved: false }, day: null, ghostSaved: false };
      }
      const record = saveLocalBest(uid, input.ms);
      // 기기에 그날 내 최고 고스트 (다음 판에 같이 달린다)
      let ghostSaved = false;
      if (input.presses.length <= GHOST_MAX_PRESSES) {
        const old = readLocalGhost(uid, input.day);
        // 더 빨라서 실제로 바꿔 넣었을 때만 true
        if (!old || input.ms < old.ms) {
          const ghost: Ghost = { v: 1, day: input.day, char: input.char, ms: input.ms, presses: input.presses };
          try {
            localStorage.setItem(ghostKey(uid, input.day), JSON.stringify(ghost));
            ghostSaved = true;
          } catch {
            ghostSaved = false;
          }
        }
      }
      // 하루 미션: 다시 달려 센 통계로 (서버와 같은 셈)
      const mis = readLocalMissions(uid, kstDay(Date.now()));
      const missions = addRun(MISSIONS, mis, stats).view;
      saveLocalMissions(uid, mis);
      return { record, day: null, ghostSaved, missions }; // 테스트 모드: 서버 오늘의 도전 기록 없음
    },
    async myBest() {
      return readLocalBest(uid);
    },
    async places() {
      return {}; // 테스트 모드: 서버 순위 없음
    },
    async ghostTop(day) {
      const g = readLocalGhost(uid, day);
      return g ? { ghost: g, nickname: '나', char: g.char, ms: g.ms, place: null, dayPlace: 1, me: true } : null;
    },
    async weeklyPlace() {
      return undefined; // 테스트 모드: 서버 순위 없음
    },
    async missions() {
      const m = readLocalMissions(uid, kstDay(Date.now()));
      return missionView(MISSIONS, m.day, m.stats, m.done, m.bonus, m.coins, 0, []);
    },
  };
}

function createSupabaseApi(sb: SupabaseClient, uid: string): RaceApi {
  /** 세 번 물어 가장 빨리 돌아온 답으로 맞춘다 → 다 맞췄으면 true */
  const syncOnce = async (): Promise<boolean> => {
    let best = Infinity;
    for (let i = 0; i < 3; i++) {
      const t0 = Date.now();
      let res;
      try {
        res = await withTimeout(sb.rpc('race_now'), RPC_TIMEOUT_MS);
      } catch {
        return false;
      }
      const t1 = Date.now();
      if (res.error || typeof res.data !== 'number') return false;
      if (t1 - t0 < best) {
        best = t1 - t0;
        offset = res.data - (t0 + t1) / 2;
      }
    }
    return true;
  };
  /** 진행 중이거나 이미 끝난 시계 맞추기 (못 맞췄으면 비워서 다음에 다시) */
  let clock: Promise<void> | null = null;
  return {
    kind: 'supabase',
    // 들어올 때(getApi) 한 번 시작해 두고, 첫 경기(solo.ts go)는 그 약속을 기다린다 —
    // 예전엔 시작을 누른 뒤 race_now 3번을 차례로 다시 오갔다 (그 뒤의 시계는 race_go 답이 빨리 올 때마다 다시 맞춘다)
    syncClock() {
      if (clock) return clock;
      const p: Promise<void> = syncOnce().then(
        (ok) => { if (!ok && clock === p) clock = null; },
        () => { if (clock === p) clock = null; },
      );
      clock = p;
      return p;
    },
    async go(room) {
      const t0 = Date.now();
      const { data, error } = await withTimeout(sb.rpc('race_go', { p_room_key: room }), RPC_TIMEOUT_MS);
      const t1 = Date.now();
      const d = data as { round: number; ready_at: number; go_at: number; now: number } | null;
      // 너무 빨리 다시 불렀다: 기기 시계로 대신 열지 않는다 (solo.ts 가 남은 시간 뒤에 다시 묻는다)
      if (error && /too soon/.test(error.message ?? '')) throw new GoTooSoonError();
      if (error || !d) {
        // 통신 오류 등: 기기 시계로 대신 열면 30초 달린 뒤 기록이 거절되므로 던진다
        // (solo.ts SoloSession.go 가 다시 묻고, 끝내 안 되면 '준비하지 못했어요')
        console.warn('[시아레이스] 서버에서 GO 시각을 받지 못했어요', error?.message);
        throw new Error(error?.message || 'go failed');
      }
      // 답이 빨리 왔으면 시계도 다시 맞춘다
      if (t1 - t0 < 400) offset = d.now - (t0 + t1) / 2;
      return { round: d.round, readyAt: d.ready_at, goAt: d.go_at };
    },
    async finish(input) {
      // 통신 실패 · 서버 문제(5xx)면 잠깐 쉬고 다시 (모두 3번). 4xx 는 서버가 검사해서 거절한 것 — 다시 해도 같다
      let why = '';
      for (let i = 0; i < 3; i++) {
        if (i > 0) await new Promise((r) => setTimeout(r, 1200 * i));
        let status = 0;
        try {
          const res = await withTimeout(
            sb.functions.invoke('race-finish', {
              body: { rules: RACE_RULES, room: input.room, round: input.round, day: input.day, char: input.char, ms: input.ms, presses: input.presses },
            }),
            FN_TIMEOUT_MS,
          );
          if (!res.error) {
            const d = (res.data ?? {}) as { best_ms?: unknown; improved?: unknown; day?: unknown; ghost_saved?: unknown; missions?: unknown };
            const best = Number(d.best_ms);
            if (best > 0) saveLocalBest(uid, best);
            return {
              record: { saved: true, bestMs: best > 0 ? best : input.ms, improved: d.improved === true },
              day: typeof d.day === 'string' ? d.day : null,
              ghostSaved: d.ghost_saved === true,
              missions: normalizeMissions(MISSIONS, d.missions),
            };
          }
          const ctx = (res.error as { context?: { status?: number; json?: () => Promise<unknown> } }).context;
          status = ctx?.status ?? 0;
          why = res.error.message ?? '';
          try {
            const j = (await ctx?.json?.()) as { error?: string } | undefined;
            if (j?.error) why = j.error;
          } catch {
            /* 그대로 */
          }
        } catch (e) {
          why = e instanceof Error ? e.message : String(e);
        }
        // 앞선 요청이 서버에는 닿았다 (응답만 못 받음): 한 번에 기록 · 오늘의 도전을 남기므로 둘 다 들어간 것으로 본다
        // (축하는 하지 않는다 — 새 기기면 기기 값이 비어 있어 서버의 더 빠른 기록을 모른다)
        if (i > 0 && /already submitted/.test(why)) {
          const local = saveLocalBest(uid, input.ms);
          return { record: { saved: true, bestMs: local.bestMs, improved: false }, day: input.day, ghostSaved: false };
        }
        // 4xx(로그인 만료 401 빼고)는 서버가 검사해서 거절한 것
        if (status >= 400 && status < 500 && status !== 401) break;
      }
      console.warn('[시아레이스] 기록을 서버에 올리지 못했어요', why);
      // 서버가 받지 않은 기록은 기기 최고 기록에도 넣지 않는다 (축하도 띄우지 않는다)
      return {
        record: { saved: false, bestMs: readLocalBest(uid), improved: false, locked: isLockedError(why), late: /bad time/.test(why), outdated: /old rules/.test(why) },
        day: null,
        ghostSaved: false,
      };
    },
    async myBest() {
      const { data, error } = await sb.from('race_records').select('best_ms').eq('user_id', uid).maybeSingle();
      if (error) return readLocalBest(uid);
      return (data as { best_ms: number } | null)?.best_ms ?? null;
    },
    async places(ids) {
      const list = [...new Set(ids.filter((id) => typeof id === 'string' && id))];
      if (!list.length) return {};
      try {
        const { data, error } = await sb.from('race_ranking').select('user_id,place').in('user_id', list);
        if (error || !Array.isArray(data)) return {};
        const out: Record<string, number> = {};
        for (const r of data as { user_id: string; place: number }[]) if (Number(r.place) > 0) out[r.user_id] = Number(r.place);
        return out;
      } catch {
        return {};
      }
    },
    async ghostTop(day) {
      try {
        const { data, error } = await withTimeout(sb.rpc('race_ghost_top', { p_day: day }), RPC_TIMEOUT_MS);
        return error ? null : ghostTopOf(data);
      } catch {
        return null;
      }
    },
    async weeklyPlace() {
      try {
        const { data, error } = await sb.from('race_weekly_ranking').select('place').eq('user_id', uid).maybeSingle();
        if (error) return undefined;
        const p = Number((data as { place?: unknown } | null)?.place);
        return data ? (p >= 1 ? p : undefined) : null;
      } catch {
        return undefined;
      }
    },
    async missions() {
      const { data, error } = await withTimeout(sb.rpc('mission_today', { p_game: 'race' }), RPC_TIMEOUT_MS);
      if (error) throw new Error(error.message);
      const m = normalizeMissions(MISSIONS, data);
      if (!m) throw new Error('bad missions');
      return m;
    },
  };
}

const params = new URLSearchParams(location.search);
/** 주소의 ?local=1 이면 서버 없이 도는 테스트 모드 (로그인 없이). 개발 서버나 내 컴퓨터(localhost)에서만 켜진다 */
export const LOCAL_MODE =
  params.get('local') === '1' && (import.meta.env.DEV || ['localhost', '127.0.0.1'].includes(location.hostname));

let api: RaceApi | null = null;
export async function getApi(uid: string): Promise<RaceApi> {
  if (api) return api;
  if (LOCAL_MODE) return (api = createLocalApi(uid));
  try {
    api = createSupabaseApi(await worldSupabase(), uid);
    void api.syncClock();
  } catch {
    return createLocalApi(uid); // 다음에 다시 시도
  }
  return api;
}
