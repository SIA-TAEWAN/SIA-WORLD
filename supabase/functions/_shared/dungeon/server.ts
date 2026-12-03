/**
 * 시아던전 서버 기록 조각 (dungeon-finish Edge Function · 화면 · 테스트가 같이 쓴다). 엔진의 공개 API(./index.ts)만 쓴다.
 *
 * 한 판(8장, 약 60분 ≈ 200,000틱)을 한 번에 다시 돌리면 Edge Function CPU 한도를 넘을 수 있어, 기기가 조각으로 나눠 보낸다:
 *   - 장을 깼을 때 ('clear' 사건 — 시아코인을 바로 주려고)
 *   - 다음 장을 시작할 때 ('chapter' 사건 — 이때 상태가 저장 지점: phase 'intro', phaseT 0)
 *   - 판이 끝날 때 ('end' · 'over') · 그만둘 때
 *   - 한 조각이 SERVER.cutTicks 를 넘을 때 (한 장에서 오래 머묾)
 * 서버는 앞 조각까지 돌린 상태(dungeon_runs.state, JSON)에서 이어서 돌린다. 명령은 절대 틱이라 조각마다 그 조각 것만 보낸다.
 * SQL 의 _dungeon_const (176_dungeon.sql) 와 숫자가 같아야 한다 (games/dungeon/tests/server.test.ts).
 */
import { DUNGEON_RULES, ReplayError, createGame, decodeLog, isOver, replayInto, resultOf, type ClassId, type GameState } from './index.ts';

export const SERVER = {
  /** 한 번에 받는 조각의 최대 틱 (54,000틱 = 15분 — 봇 기준 틱당 2~8µs 라 0.1~0.5초) */
  chunkTicks: 54_000,
  /** 기기가 조각을 자르는 길이 (10분). 앞 조각이 못 갔으면 이어 붙여도 chunkTicks 안 */
  cutTicks: 36_000,
  /** 한 판(저장)을 이어할 수 있는 날 수 */
  maxDays: 14,
  /** 한 판 장 수 */
  chapters: 8,
} as const;

export { DUNGEON_RULES };

/** 조각 하나를 서버에 기록하는 데 쓰는 결과 (dungeon_finish_verified 의 p_result) */
export interface ChunkResult {
  scores: number[];
  /** 이 판에서 가장 높았던 점수 (둘이 하기는 합) — 랭킹 */
  best: number;
  /** 지금 장 번호 · 지역 · 깬 장 수 · 지나온 지역 */
  chapter: number;
  region: string;
  cleared: number;
  path: string[];
  won: boolean;
  ending: string;
  trueEnd: boolean;
  continuesUsed: number;
  levels: number[];
  /** 판에 남아 있는 사람 (둘이 하기에서 나간 사람 = false) */
  present: boolean[];
  /** 둘이 시작했는데 한 사람이 나가 혼자 계속 (랭킹에 안 올림 · 시아코인만) */
  alone: boolean;
  over: boolean;
  ticks: number;
}

/** 저장 지점: 장을 막 시작한 상태 (나갔다 오면 여기서 이어한다) */
export const isSavePoint = (s: GameState) => s.phase === 'intro' && s.phaseT === 0;

/** 서버가 판을 처음 만들 때 (기기도 똑같이 만든다) */
export function newRunState(seed: number, classes: readonly ClassId[]): GameState {
  return createGame({ seed, players: classes.map((cls) => ({ cls })) });
}

/**
 * 조각 하나를 state 에서 이어서 돌린다 (state 를 바꾼다). 돈 틱 수.
 * 기록이 이상하거나 한 조각이 너무 길면 ReplayError ('bad log' · 'bad commands').
 */
export function replayChunk(state: GameState, log: unknown, cmds: unknown = ''): number {
  if (cmds !== undefined && cmds !== null && typeof cmds !== 'string') throw new ReplayError('bad commands');
  const { ticks } = decodeLog(log, state.players.length);
  if (ticks > SERVER.chunkTicks) throw new ReplayError('bad log');
  return replayInto(state, log, cmds ?? '');
}

export function chunkResult(s: GameState): ChunkResult {
  const r = resultOf(s) as ReturnType<typeof resultOf> & { ending?: unknown; trueEnd?: unknown };
  const present = s.players.map((p) => p.mode !== 'gone');
  return {
    scores: r.scores.map((v) => Math.max(0, Math.floor(v))),
    best: Math.max(0, Math.floor(r.best)),
    chapter: s.chapter,
    region: s.region,
    cleared: r.chapters,
    path: r.path,
    won: r.won,
    ending: typeof r.ending === 'string' ? r.ending : '',
    trueEnd: r.trueEnd === true,
    continuesUsed: r.continuesUsed,
    levels: r.levels,
    present,
    alone: s.players.length === 2 && present.some((v) => !v),
    over: isOver(s),
    ticks: r.ticks,
  };
}

/** DB(jsonb)에 넣었다 뺀 것과 같은 상태 (키 순서가 바뀌고 undefined 가 빠진다) — 테스트 · 테스트 모드 서버용 */
export function viaJson(s: GameState): GameState {
  const sortKeys = (v: unknown): unknown => {
    if (Array.isArray(v)) return v.map(sortKeys);
    if (v && typeof v === 'object') {
      const o = v as Record<string, unknown>;
      // jsonb 는 키를 길이 → 바이트 순으로 둔다
      return Object.fromEntries(Object.keys(o).sort((a, b) => a.length - b.length || (a < b ? -1 : a > b ? 1 : 0)).map((k) => [k, sortKeys(o[k])]));
    }
    return v;
  };
  return sortKeys(JSON.parse(JSON.stringify(s))) as GameState;
}
