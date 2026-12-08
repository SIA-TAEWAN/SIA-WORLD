/**
 * 시아요괴행 서버 검증 (yokai-finish Edge Function 이 쓴다, 화면의 ?local=1 도 같은 함수).
 * 서버가 정한 판(맵 · 캐릭터 · 씨앗)을 처음부터 같은 규칙으로 입력 기록대로 다시 돌려 결과를 정한다 (god · lv · cp 같은 개발용 설정은 없음).
 * 거절 (VerifyError 글자): 'old rules' 규칙 판본이 다름 · 'no level' 그런 맵 · 캐릭터 없음 · 'bad log' 모양 · 'too long' 상한 넘음 ·
 *   'after end' 판이 끝난 뒤에도 입력이 있음.
 * 기록이 판이 끝나기 전에 멈추면 포기(실패, why 'quit')로 본다.
 */
import { LOG_CAP, TICKS_PER_SEC, YOKAI_RULES } from './config.ts';
import { LogError, decodeLog } from './log.ts';
import { CHARS, type CharId } from './chars.ts';
import { MAPS } from './maps/index.ts';
import { codexOf, createRun, quit, step, type EndWhy } from './sim.ts';

export { YOKAI_RULES };

export class VerifyError extends Error {}

export interface RunTargetRow {
  /** 1~12 */
  map: number;
  char: string;
  seed: number;
}

export interface VerifiedRun {
  map: number;
  char: CharId;
  result: 'clear' | 'fail';
  why: EndWhy;
  /** 깼을 때만 의미 (실패면 0) */
  score: number;
  /** 판 전체 틱 (죽은 시간 포함) = 클리어 시간 */
  ticks: number;
  ms: number;
  deaths: number;
  kills: number;
  treasure: number;
  timeBonus: number;
  noDeathBonus: number;
  /** 도감: 만난 요괴 · 쓰러뜨린 보스 id (깸 · 실패 모두) */
  codex: { foe: string[]; boss: string[] };
}

export function verifyRun(target: RunTargetRow, report: { log: unknown; rules: unknown }): VerifiedRun {
  if (report.rules !== YOKAI_RULES) throw new VerifyError('old rules');
  if (!Number.isInteger(target.map) || !MAPS[target.map - 1] || MAPS[target.map - 1].id !== target.map) throw new VerifyError('no level');
  if (typeof target.char !== 'string' || !Object.prototype.hasOwnProperty.call(CHARS, target.char)) throw new VerifyError('no level');
  if (!Number.isInteger(target.seed)) throw new VerifyError('no level');
  let segs: [number, number][];
  try {
    segs = decodeLog(report.log, LOG_CAP.ticks);
  } catch (e) {
    if (e instanceof LogError) throw new VerifyError(e.message);
    throw e;
  }
  const char = target.char as CharId;
  const run = createRun(target.map, char, target.seed);
  let ticks = 0;
  for (const [bits, n] of segs) {
    for (let i = 0; i < n; i++) {
      if (run.s.result) throw new VerifyError('after end');
      step(run, bits, null);
      ticks++;
    }
  }
  if (!run.s.result) quit(run);
  const s = run.s;
  const clear = s.result === 'clear';
  return {
    map: target.map, char, result: clear ? 'clear' : 'fail', why: s.why, score: clear ? s.score : 0, ticks,
    ms: Math.floor((ticks * 1000) / TICKS_PER_SEC), deaths: s.deaths, kills: s.kills, treasure: s.treasure,
    timeBonus: s.timeBonus, noDeathBonus: s.noDeathBonus, codex: codexOf(s),
  };
}
