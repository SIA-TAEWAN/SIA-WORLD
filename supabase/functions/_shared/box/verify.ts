/**
 * 시아상자 서버 검증 (box-finish Edge Function 이 쓴다).
 * 기록 = 방향 글자 문자열 ('u' 'd' 'l' 'r'). 서버가 정한 판을 처음부터 같은 규칙으로 다시 돌려 깼는지 확인하고
 * 걸음 수 · 밀기 수를 정한다.
 */
import { BOX_LEVELS, BOX_RULES, LOG_CAP, type Dir } from './config.ts';
import { parseLevel, step } from './engine.ts';
import { LEVELS, type LevelDef } from './levels.ts';

export { BOX_LEVELS, BOX_RULES };

export class VerifyError extends Error {}

export interface VerifiedRun {
  stage: number;
  steps: number;
  pushes: number;
}

/** 이 판 기록 길이 상한 */
export function logCap(level: Pick<LevelDef, 'minSteps'>): number {
  return Math.min(LOG_CAP.abs, Math.max(level.minSteps * LOG_CAP.mult, level.minSteps + LOG_CAP.extra));
}

/** 기록 모양 검사 ('udlr' 글자만, 상한 이하) */
export function parseLog(log: unknown, cap: number = LOG_CAP.abs): string {
  if (typeof log !== 'string' || log.length === 0 || log.length > cap || !/^[udlr]+$/.test(log)) throw new VerifyError('bad log');
  return log;
}

export interface RunReport {
  /** 기기가 깬 판 번호 */
  stage: unknown;
  log: unknown;
  /** 기기의 BOX_RULES · BOX_LEVELS */
  rules: unknown;
  levels: unknown;
}

/**
 * serverStage = 서버가 기억하는 그 사람의 지금 판 (box_start 가 정한 판).
 * 거절 (VerifyError 글자): 'old rules' 규칙 판본이 다름 · 'new levels' 기기 판 목록이 서버보다 새것 ·
 * 'wrong stage' 내 지금 판이 아님 · 'no level' 그런 판 없음 · 'bad log' 모양 · 길이 · 'bad move' 벽이나 밀 수 없는 상자로 가는 걸음 ·
 * 'after solved' 깬 뒤에 또 움직임 · 'not solved' 안 깬 판.
 * 기기 판 목록 판본이 서버보다 낮은 것은 받는다: 판은 뒤에만 덧붙으므로 같은 번호의 판은 같다.
 */
export function verifyRun(serverStage: number, report: RunReport, levels: readonly LevelDef[] = LEVELS): VerifiedRun {
  if (report.rules !== BOX_RULES) throw new VerifyError('old rules');
  if (!Number.isInteger(report.levels) || (report.levels as number) < 1) throw new VerifyError('bad levels');
  if ((report.levels as number) > BOX_LEVELS) throw new VerifyError('new levels');
  if (report.stage !== serverStage) throw new VerifyError('wrong stage');
  const level = levels[serverStage - 1];
  if (!Number.isInteger(serverStage) || !level || level.n !== serverStage) throw new VerifyError('no level');
  const log = parseLog(report.log, logCap(level));
  let st = parseLevel(level.rows);
  for (let i = 0; i < log.length; i++) {
    if (st.solved) throw new VerifyError('after solved');
    const r = step(st, log[i] as Dir);
    if (!r.moved) throw new VerifyError('bad move');
    st = r.state;
  }
  if (!st.solved) throw new VerifyError('not solved');
  return { stage: serverStage, steps: st.steps, pushes: st.pushes };
}
