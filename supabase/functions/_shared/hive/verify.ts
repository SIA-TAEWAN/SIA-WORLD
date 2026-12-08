/**
 * 시아벌집 서버 검증 (hive-finish Edge Function 이 쓴다).
 * 기록 = 내 수만 ('12a,5c,…' — 출발 칸 번호 + 방향 글자). 요괴 수는 AI 가 정해져 있어 다시 만들어 낸다.
 * 서버가 정한 판을 처음부터 같은 규칙으로 다시 돌려 요괴가 모두 쓰러졌고 · 내 편이 남았고 · 최대 턴 안인지 확인하고 판 통계를 정한다.
 */
import { HIVE_LEVELS, HIVE_RULES } from './config.ts';
import { allyCount, parseLevel, parseMoves, step, type Move } from './engine.ts';
import { LEVELS, type LevelDef } from './levels.ts';

export { HIVE_LEVELS, HIVE_RULES };

export class VerifyError extends Error {}

export interface VerifiedRun {
  stage: number;
  /** 둔 턴 수 */
  turns: number;
  /** 처음 · 끝 내 편 수 */
  alliesStart: number;
  alliesEnd: number;
  /** 뺏은 요괴 수 합 · 한 번에 가장 많이 뺏은 수 · 3마리 이상 뺏은 수의 횟수 */
  taken: number;
  maxTake: number;
  bigTakes: number;
  /** 요괴에게 뺏긴 내 편 수 합 */
  lost: number;
}

/** 기록 모양 검사 (모양 · 길이: 그 판 최대 턴을 넘으면 'bad log') */
export function parseLog(log: unknown, cap: number): Move[] {
  if (typeof log !== 'string' || log.length === 0 || log.length > cap * 4) throw new VerifyError('bad log');
  const moves = parseMoves(log);
  if (!moves || moves.length === 0 || moves.length > cap) throw new VerifyError('bad log');
  return moves;
}

export interface RunReport {
  /** 기기가 깬 판 번호 */
  stage: unknown;
  log: unknown;
  /** 기기의 HIVE_RULES · HIVE_LEVELS */
  rules: unknown;
  levels: unknown;
}

/** 판 하나를 수 목록으로 처음부터 (화면의 결과 통계 · 검증 공용). 못 두는 수면 VerifyError */
export function replay(level: LevelDef, moves: readonly Move[]): VerifiedRun & { won: boolean } {
  let st = parseLevel(level.rows, level.maxTurns);
  const alliesStart = allyCount(st);
  let taken = 0, maxTake = 0, bigTakes = 0, lost = 0;
  for (const m of moves) {
    if (st.status === 'won') throw new VerifyError('after solved');
    if (st.status === 'lost') throw new VerifyError('after lost');
    const r = step(st, m);
    if (!r) throw new VerifyError('bad move');
    const n = r.events.took.length;
    taken += n;
    if (n > maxTake) maxTake = n;
    if (n >= 3) bigTakes++;
    lost += r.events.foe?.took.length ?? 0;
    st = r.state;
  }
  return { stage: level.n, turns: st.turn, alliesStart, alliesEnd: allyCount(st), taken, maxTake, bigTakes, lost, won: st.status === 'won' };
}

/**
 * serverStage = 서버가 기억하는 그 사람의 지금 판 (hive_start 가 정한 판, 시험 판이면 그 판).
 * 거절 (VerifyError 글자): 'old rules' 규칙 판본이 다름 · 'bad levels' · 'new levels' 기기 판 목록이 서버보다 새것 ·
 * 'wrong stage' 내 지금 판이 아님 · 'no level' 그런 판 없음 · 'bad log' 모양 · 길이(최대 턴 초과) ·
 * 'bad move' 없는 칸 · 빈 칸 · 요괴를 움직임 · 이웃 아닌 칸 · 찬 칸으로 · 'after solved' 깬 뒤에 또 둠 · 'after lost' 실패 뒤에 또 둠 ·
 * 'not solved' 안 깬 판 (요괴가 남음 · 전멸 · 최대 턴).
 * 기기 판 목록 판본이 서버보다 낮은 것은 받는다: 판은 뒤에만 덧붙으므로 같은 번호의 판은 같다.
 */
export function verifyRun(serverStage: number, report: RunReport, levels: readonly LevelDef[] = LEVELS): VerifiedRun {
  if (report.rules !== HIVE_RULES) throw new VerifyError('old rules');
  if (!Number.isInteger(report.levels) || (report.levels as number) < 1) throw new VerifyError('bad levels');
  if ((report.levels as number) > HIVE_LEVELS) throw new VerifyError('new levels');
  if (report.stage !== serverStage) throw new VerifyError('wrong stage');
  const level = levels[serverStage - 1];
  if (!Number.isInteger(serverStage) || !level || level.n !== serverStage) throw new VerifyError('no level');
  const moves = parseLog(report.log, level.maxTurns);
  const r = replay(level, moves);
  if (!r.won) throw new VerifyError('not solved');
  const { won: _won, ...out } = r;
  return out;
}
