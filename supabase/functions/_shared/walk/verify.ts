/**
 * 시아산책 서버 검증 (walk-finish Edge Function 이 쓴다, 화면의 ?local=1 도 같은 함수).
 * 서버가 정한 판(stage 1~36, 또는 null = 끝없는 모드 + 씨앗)을 처음부터 같은 규칙으로 입력 기록대로 다시 돌려 결과를 정한다.
 * 거절 (VerifyError 글자): 'old rules' 규칙 판본이 다름 · 'no level' 그런 판 없음 · 'bad log' 모양 · 'too long' 상한 넘음 ·
 *   'after end' 판이 끝난 뒤에도 입력이 있음.
 * 기록이 판이 끝나기 전에 멈추면 포기(실패, why 'quit')로 본다.
 */
import { LOG_CAP, WALK_RULES } from './config.ts';
import { LogError, decodeLog } from './log.ts';
import { RESULT, createRun, endlessDistance, quit, step, type EndWhy, type WalkEvent } from './sim.ts';
import { runStats, type MissionStats } from './missions.ts';
import { STAGES } from './levels/stages.ts';
import type { StageDef } from './world.ts';

export { WALK_RULES };

export class VerifyError extends Error {}

export interface VerifiedRun {
  /** 판 번호 (끝없는 모드 null) */
  stage: number | null;
  result: 'clear' | 'fail';
  why: EndWhy;
  /** 판: 점수 (깼을 때만 의미). 끝없는 모드: 간 거리(m) */
  score: number;
  /** 0~3 (깼을 때만) */
  stars: number;
  ticks: number;
  misses: number;
  gold: number;
  pouches: number;
  /** 끝없는 모드 거리 (m), 판은 0 */
  distance: number;
  /** 남은 시간 (틱) */
  timeLeft: number;
  /** 하루 미션 판 통계 (missions.ts runStats — walk_finish_verified 의 p_stats) */
  stats: MissionStats;
}

export interface RunTargetRow {
  /** 1~36, null = 끝없는 모드 */
  stage: number | null;
  /** 끝없는 모드 씨앗 */
  seed: number;
}

export function verifyRun(target: RunTargetRow, report: { log: unknown; rules: unknown }, stages: readonly StageDef[] = STAGES): VerifiedRun {
  if (report.rules !== WALK_RULES) throw new VerifyError('old rules');
  const endless = target.stage == null;
  let def: StageDef | undefined;
  if (!endless) {
    def = stages[(target.stage as number) - 1];
    if (!Number.isInteger(target.stage) || !def || def.n !== target.stage) throw new VerifyError('no level');
  } else if (!Number.isInteger(target.seed)) throw new VerifyError('no level');
  let segs: [number, number][];
  try {
    segs = decodeLog(report.log, endless ? LOG_CAP.endlessTicks : LOG_CAP.stageTicks);
  } catch (e) {
    if (e instanceof LogError) throw new VerifyError(e.message);
    throw e;
  }
  const run = createRun(endless ? { endless: true, seed: target.seed } : def!);
  let ticks = 0;
  let jumps = 0;
  const ev: WalkEvent[] = [];
  for (let k = 0; k < segs.length; k++) {
    const [bits, n] = segs[k];
    for (let i = 0; i < n; i++) {
      if (run.s.result) throw new VerifyError('after end');
      ev.length = 0;
      step(run, bits, ev);
      for (const e of ev) if (e.type === 'jump') jumps++;
      ticks++;
    }
  }
  if (!run.s.result) quit(run);
  const s = run.s;
  const distance = endless ? endlessDistance(run.world, s) : 0;
  return {
    stage: endless ? null : (target.stage as number),
    result: s.result === RESULT.clear ? 'clear' : 'fail',
    why: s.why,
    score: endless ? distance : s.result === RESULT.clear ? s.score : 0,
    stars: s.result === RESULT.clear ? s.stars : 0,
    ticks, misses: s.misses, gold: s.gold, pouches: s.pouches, distance, timeLeft: s.timer,
    stats: runStats(run.world, s, jumps, ticks, true),
  };
}
