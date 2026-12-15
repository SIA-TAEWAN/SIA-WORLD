/**
 * 시아블럭스와이프 서버 검증 (bls-finish Edge Function 이 쓴다).
 * 기록 = '<구덩이><방향들>' 을 이은 문자열 (engine.ts logOf). 서버가 정한 판을 처음부터 같은 규칙으로 다시 돌려 깼는지 확인한다.
 */
import { BLS_LEVELS, BLS_RULES, LOG_CAP, MOVE_CAP, type Dir } from './config.ts';
import { clone, endMove, parseLevel, parseMoves, stepIn } from './engine.ts';
import { LEVELS, type LevelDef } from './levels.ts';

export { BLS_LEVELS, BLS_RULES };

export class VerifyError extends Error {}

export interface VerifiedRun {
  stage: number;
  /** 움직임(끌기) 수 */
  moves: number;
  /** 삼킨 솜뭉치 */
  fluffs: number;
  /** 닫은 구덩이 */
  pits: number;
  /** 한 번 끌어서 삼킨 가장 많은 수 */
  combo: number;
}

export interface RunReport {
  stage: unknown;
  log: unknown;
  /** 기기의 BLS_RULES · BLS_LEVELS */
  rules: unknown;
  levels: unknown;
}

/**
 * serverStage = 서버가 기억하는 그 사람의 지금 판.
 * 거절 (VerifyError 글자): 'old rules' · 'new levels' · 'wrong stage' · 'no level' · 'bad log' 모양 · 길이 ·
 * 'bad move' 못 가는 길 · 'after solved' 깬 뒤에 또 움직임 · 'not solved' 안 깬 판.
 */
export function verifyRun(serverStage: number, report: RunReport, levels: readonly LevelDef[] = LEVELS): VerifiedRun {
  if (report.rules !== BLS_RULES) throw new VerifyError('old rules');
  if (!Number.isInteger(report.levels) || (report.levels as number) < 1) throw new VerifyError('bad levels');
  if ((report.levels as number) > BLS_LEVELS) throw new VerifyError('new levels');
  if (report.stage !== serverStage) throw new VerifyError('wrong stage');
  const level = levels[serverStage - 1];
  if (!Number.isInteger(serverStage) || !level || level.n !== serverStage) throw new VerifyError('no level');
  const moves = typeof report.log === 'string' && report.log.length <= LOG_CAP ? parseMoves(report.log) : null;
  if (!moves || moves.length > MOVE_CAP) throw new VerifyError('bad log');
  const st = clone(parseLevel(level));
  let fluffs = 0, pits = 0, combo = 0;
  for (const m of moves) {
    let got = 0;
    if (m.pit >= st.board.pits.length) throw new VerifyError('bad move');
    for (const d of m.path) {
      if (st.solved) throw new VerifyError('after solved');
      const ev = stepIn(st, m.pit, d as Dir);
      if (!ev) throw new VerifyError('bad move');
      got += ev.ate.length; pits += ev.closed.length;
    }
    endMove(st);
    fluffs += got; combo = Math.max(combo, got);
  }
  if (!st.solved) throw new VerifyError('not solved');
  return { stage: serverStage, moves: st.moves, fluffs, pits, combo };
}
