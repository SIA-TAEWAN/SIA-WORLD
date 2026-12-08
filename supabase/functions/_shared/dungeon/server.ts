/**
 * 시아던전 서버 기록 조각 (dungeon-finish Edge Function · 화면 · 테스트가 같이 쓴다). 엔진의 공개 API(./index.ts)만 쓴다.
 *
 * 한 판(8장, 약 60분 ≈ 200,000틱)을 한 번에 다시 돌리면 Edge Function CPU 한도를 넘을 수 있어, 기기가 조각으로 나눠 보낸다:
 *   - 장을 깼을 때 ('clear' 사건 — 해피코인을 바로 주려고)
 *   - 상점에 들어갈 때 ('shop') · 갈림길에 들어갈 때 ('route') · 다음 장을 시작할 때 ('chapter') — 이때 상태가 저장 지점 (isSavePoint)
 *   - 판이 끝날 때 ('end' · 'over') · 그만둘 때
 *   - 한 조각이 SERVER.cutTicks 를 넘을 때 (한 장에서 오래 머묾)
 * 서버는 앞 조각까지 돌린 상태(dungeon_runs.state, JSON)에서 이어서 돌린다. 명령은 절대 틱이라 조각마다 그 조각 것만 보낸다.
 * 나갔다 오면 저장 지점부터 — 그 사이 쓴 이어하기는 돌려주지 않는다 (resumeState: 조각마다 미리 만들어 dungeon_runs.resume_state 에 둔다).
 * SQL 의 _dungeon_const (가장 늦은 정의 — 190_dungeon_fixes.sql) 와 숫자가 같아야 한다 (games/dungeon/tests/server.test.ts).
 */
import { DUNGEON_RULES, ReplayError, createGame, decodeCommands, decodeLog, isOver, replayInto, resultOf, type ClassId, type GameState } from './index.ts';

export const SERVER = {
  /**
   * 한 번에 받는 조각의 최대 틱 (36,000틱 = 10분). 잰 값: 틱당 6~22µs (둘이 하기 · 요괴 많은 곳이 무거움) → 0.2~0.8초,
   * Edge Function CPU 한도(약 2초) 안에 넉넉히
   */
  chunkTicks: 36_000,
  /** 기기가 조각을 자르는 길이 (24,000틱 = 400초). 앞 조각이 못 갔으면 이어 붙여도 chunkTicks 안 */
  cutTicks: 24_000,
  /** 조각 하나의 명령 수 한도: 사람마다 (cmdsBase + 틱 / cmdsPerTicks) — 화면 단추를 아무리 빨리 눌러도 1초에 15번 */
  cmdsBase: 30,
  cmdsPerTicks: 4,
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
  /** 둘이 시작했는데 한 사람이 나가 혼자 계속 (랭킹에 안 올림 · 해피코인만) */
  alone: boolean;
  over: boolean;
  ticks: number;
}

/**
 * 저장 지점 (나갔다 오면 여기서 이어한다): 장을 막 시작함 (intro) · 상점에 막 들어감 · 갈림길에 막 들어감.
 * 상점은 결과 화면에서 [건너뛰기] 명령으로 들어가면 그 틱에 phaseT 가 1 이 된다 (명령이 step 앞에 적용됨).
 */
export const isSavePoint = (s: GameState) =>
  (s.phase === 'intro' && s.phaseT === 0) || (s.phase === 'route' && s.phaseT === 0) || (s.phase === 'shop' && s.phaseT <= 1);

/**
 * 이어하기 상태: 저장 지점 save 에서, 서버가 확인한 지금 상태 current 보다 나아지지 않게.
 *  - 남은 이어하기는 적은 쪽, 쓴 이어하기는 많은 쪽 (그만뒀다 이어하기로 이어하기를 돌려받거나 '이어하기 없이 깸' 보너스를 다시 노릴 수 없게)
 *  - 저장 뒤 이어하기를 쓴 사람(conts 가 늘어남)은 점수 0 (이어하기로 0 이 된 점수를 저장 지점 점수로 되돌리지 않게)
 *  - best 는 큰 쪽 (이미 확인된 최고)
 * save · current 는 바꾸지 않는다. 같은 save 로 다시 불러도 같다 (resumeState(save, resumeState(save, c)) = resumeState(save, c)).
 */
export function resumeState(save: GameState, current: GameState): GameState {
  const out = JSON.parse(JSON.stringify(save)) as GameState;
  out.events = [];
  out.continues = Math.min(save.continues, current.continues);
  out.continuesUsed = Math.max(save.continuesUsed, current.continuesUsed);
  out.best = Math.max(save.best, current.best);
  out.players.forEach((p, i) => {
    const c = current.players[i];
    if (!c) return;
    const was = p.conts ?? 0;
    const now = c.conts ?? 0;
    if (now > was) { p.conts = now; p.score = 0; }
  });
  return out;
}

/** 관리자 모드로 시작하는 판의 금화 (상점에서 다 써도 남는 만큼 — 화면에는 ∞) */
export const ADMIN_GOLD = 9_999_999;

/**
 * 서버가 판을 처음 만들 때 (기기도 똑같이 만든다).
 * admin = 관리자 모드 (dungeon_runs.admin — 관리자가 혼자 하기에서 고른 판): 최고 레벨 + 금화 ADMIN_GOLD. 기록 (최고 점수 · 랭킹) 은 남기지 않는다.
 */
export function newRunState(seed: number, classes: readonly ClassId[], admin = false): GameState {
  // lv 는 createGame 이 MAX_LV 로 자른다
  return createGame({ seed, players: classes.map((cls) => ({ cls })), ...(admin ? { lv: 999, gold: ADMIN_GOLD } : {}) });
}

/**
 * 조각 하나를 state 에서 이어서 돌린다 (state 를 바꾼다). 돈 틱 수.
 * 기록이 이상하거나 한 조각이 너무 길거나 명령이 너무 많으면 ReplayError ('bad log' · 'bad commands').
 * onStep = 틱마다 step 뒤에 (하루 미션 통계 MissionTally.add — 결과에는 영향 없음).
 */
export function replayChunk(state: GameState, log: unknown, cmds: unknown = '', onStep?: (s: GameState) => void): number {
  if (cmds !== undefined && cmds !== null && typeof cmds !== 'string') throw new ReplayError('bad commands');
  const n = state.players.length;
  const { ticks } = decodeLog(log, n);
  if (ticks > SERVER.chunkTicks) throw new ReplayError('bad log');
  const list = decodeCommands(cmds ?? '');
  if (list.length > n * (SERVER.cmdsBase + Math.floor(ticks / SERVER.cmdsPerTicks))) throw new ReplayError('bad commands');
  return replayInto(state, log, list, onStep);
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
