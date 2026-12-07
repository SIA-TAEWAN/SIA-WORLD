/**
 * 시아스와이프 서버 검증 (swipe-finish Edge Function 이 쓴다).
 * 기록 = 미는 방향만 ('0' 위 · '1' 오른쪽 · '2' 아래 · '3' 왼쪽을 이은 글자). 서버가 고른 시드부터 같은 규칙으로 다시 돌려 점수를 확정한다.
 */
import { MAX_MOVES, SWIPE_RULES, type Dir } from './config.ts';
import { move, MoveError, newGame } from './engine.ts';
import { addMove, emptyRunStats, withState, type MissionStats } from './missions.ts';

export { SWIPE_RULES };

export class VerifyError extends Error {}

export interface VerifiedRun {
  score: number;
  moves: number;
  maxTile: number;
  over: boolean;
  /** 하루 미션 통계 (missions.ts, SQL _mission_add('swipe') 가 그날 줄에 더한다) */
  stats: MissionStats;
}

/** 기록 모양 검사 ('0'~'3' 글자만) */
export function parseLog(log: unknown): Dir[] {
  if (typeof log !== 'string' || log.length > MAX_MOVES || !/^[0-3]*$/.test(log)) throw new VerifyError('bad log');
  return Array.from(log, ch => Number(ch) as Dir);
}

/** 시드부터 다시 돌린다. 밀 수 없는 방향 · 끝난 뒤에 또 밀기 · 안 끝난 판이면 VerifyError. start = 개발용 시작 판 (서버는 안 씀) */
export function verifyRun(seed: number, log: unknown, start?: readonly number[]): VerifiedRun {
  const dirs = parseLog(log);
  let st = newGame(seed, start);
  const stats = emptyRunStats();
  try {
    for (const d of dirs) { const r = move(st, d); addMove(stats, r.ev); st = r.state; }
  } catch (e) {
    if (e instanceof MoveError) throw new VerifyError('bad move');
    throw e;
  }
  if (!st.over) throw new VerifyError('not over');
  return { score: st.score, moves: st.moves, maxTile: st.maxTile, over: st.over, stats: withState(stats, st) };
}
