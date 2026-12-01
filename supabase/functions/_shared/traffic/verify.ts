/**
 * 시아트래픽 서버 검증 (traffic-finish Edge Function 이 쓴다).
 * 기록 = 누르기를 쉼표로 묶은 문자열 ('0r,3u,1d', 형식은 config.ts 주석). 서버가 정한 판을 처음부터 같은 규칙으로 다시 돌려
 * 하트가 남은 채로 모든 캐릭터가 나갔는지 확인하고 누른 수 · 부딪힌 수를 정한다.
 */
import { LOG_CAP, TRAFFIC_LEVELS, TRAFFIC_RULES, type Dir } from './config.ts';
import { parseLevel, splitLog, tap } from './engine.ts';
import { LEVELS, type LevelDef } from './levels.ts';

export { TRAFFIC_LEVELS, TRAFFIC_RULES };

export class VerifyError extends Error {}

export interface VerifiedRun {
  stage: number;
  taps: number;
  bumps: number;
}

/** 이 판 기록 길이 상한 (누르기 수): 조각 수 + 하트 − 1 */
export function logCap(level: Pick<LevelDef, 'pieces'>): number {
  return level.pieces + LOG_CAP.extraTaps;
}

/** 기록 모양 검사 ('<조각 번호><방향>' 을 쉼표로, 상한 이하) → 누르기 목록 */
export function parseLog(log: unknown, cap: number): { piece: number; dir: Dir }[] {
  if (typeof log !== 'string' || log.length === 0 || log.length > cap * LOG_CAP.charsPerTap) throw new VerifyError('bad log');
  const taps = splitLog(log);
  if (!taps || taps.length === 0 || taps.length > cap) throw new VerifyError('bad log');
  return taps;
}

export interface RunReport {
  /** 기기가 깬 판 번호 */
  stage: unknown;
  log: unknown;
  /** 기기의 TRAFFIC_RULES · TRAFFIC_LEVELS */
  rules: unknown;
  levels: unknown;
}

/**
 * serverStage = 서버가 기억하는 그 사람의 지금 판 (traffic_start 가 정한 판).
 * 거절 (VerifyError 글자): 'old rules' 규칙 판본이 다름 · 'bad levels' · 'new levels' 기기 판 목록이 서버보다 새것 ·
 * 'wrong stage' 내 지금 판이 아님 · 'no level' 그런 판 없음 · 'bad log' 모양 · 길이 ·
 * 'bad piece' 없는 조각 · 이미 나간 조각 · 'bad move' 그 조각이 갈 수 없는 방향 ·
 * 'after failed' 하트가 0 이 된 뒤에 또 누름 · 'after solved' 다 깬 뒤에 또 누름 · 'not solved' 안 깬 판.
 * 기기 판 목록 판본이 서버보다 낮은 것은 받는다: 판은 뒤에만 덧붙으므로 같은 번호의 판은 같다.
 */
export function verifyRun(serverStage: number, report: RunReport, levels: readonly LevelDef[] = LEVELS): VerifiedRun {
  if (report.rules !== TRAFFIC_RULES) throw new VerifyError('old rules');
  if (!Number.isInteger(report.levels) || (report.levels as number) < 1) throw new VerifyError('bad levels');
  if ((report.levels as number) > TRAFFIC_LEVELS) throw new VerifyError('new levels');
  if (report.stage !== serverStage) throw new VerifyError('wrong stage');
  const level = levels[serverStage - 1];
  if (!Number.isInteger(serverStage) || !level || level.n !== serverStage) throw new VerifyError('no level');
  const taps = parseLog(report.log, logCap(level));
  let st = parseLevel(level.map, level.w, level.h);
  for (const t of taps) {
    if (st.solved) throw new VerifyError('after solved');
    if (st.failed) throw new VerifyError('after failed');
    const r = tap(st, t.piece, t.dir);
    if (r.result === 'invalid') throw new VerifyError(r.why === 'bad dir' ? 'bad move' : 'bad piece');
    st = r.state;
  }
  if (!st.solved) throw new VerifyError('not solved');
  return { stage: serverStage, taps: st.taps, bumps: st.bumps };
}
