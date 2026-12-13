import { DT, END_AFTER_GO, MIN_VALID_MS } from './constants.ts';
import { dailyTrack, isDailyDay } from './daily.ts';
import { countEvent, hazardsOf, missionStats, newCounts, type MissionStats, type RunCounts } from './missions.ts';
import { newRunner, stepRunner, type Press, type Runner, type SimEvent } from './sim.ts';
import type { Obstacle } from './track.ts';

/**
 * 시아레이스 기록 검증 (기기와 서버 race-finish 가 같이 쓴다).
 * 기기는 한 판 동안 실제로 들어간 누름만 [걸음 번호(GO 뒤 첫 걸음 = 1), 0 출발 · 1 점프 · 2 슬라이딩] 으로 적는다.
 * 서버는 그날 트랙(daily.ts)에서 그 누름으로 처음부터 다시 달려(sim.ts, 고정 걸음 1/120초) 도착 기록(ms)을 정한다.
 *
 * 계산이 기기와 서버에서 똑같은 까닭: 달리기 계산은 고정 걸음이고 + − × ÷ · Math.min/max/round 만 쓴다
 * (JS 수는 IEEE-754 배정밀도이고 이 연산들은 어느 엔진에서나 같은 값으로 반올림된다. sin·pow 같은 근사 함수는 쓰지 않는다).
 *
 * 같은 누름이 다른 기록을 내게 규칙을 바꾸면 RACE_RULES 와 SQL _race_rules() 를 같이 올린다 (1 → 2: 속도 단계 · 퍼펙트, 2026-12-13).
 */
export const RACE_RULES = 2;

/** 한 판의 누름 기록 길이 상한 (실제로 들어간 누름만: 90초에 점프 0.5초 · 슬라이딩 0.45초 → 넉넉히 400) */
export const RACE_MAX_PRESSES = 400;
/** 걸음 번호의 끝: GO 뒤 90초 (10800) */
export const RACE_MAX_STEP = Math.ceil(END_AFTER_GO / DT);

/** 버튼 종류: 0 출발 · 1 점프 · 2 슬라이딩 */
export type PressKind = 0 | 1 | 2;
export type PressLog = [number, PressKind][];

/** 한 걸음에서 생긴 일로 본 '실제로 들어간 누름' (아무것도 안 바뀐 누름은 null) */
export function pressKindOf(events: readonly SimEvent[]): PressKind | null {
  if (events.includes('start')) return 0;
  if (events.includes('jump')) return 1;
  if (events.includes('slide')) return 2;
  return null;
}

/** 다시 달릴 때 그 걸음에 누를 버튼 */
export function pressOf(kind: PressKind): Press {
  return kind === 2 ? 'slide' : kind === 1 ? 'jump' : true;
}

/** 형식 검사: 1~max 개, 걸음 번호는 1~10800 정수 오름차순, 종류는 0·1·2. 이상하면 null */
export function parsePresses(raw: unknown, max = RACE_MAX_PRESSES): PressLog | null {
  if (!Array.isArray(raw) || raw.length === 0 || raw.length > max) return null;
  const out: PressLog = [];
  let prev = 0;
  for (const p of raw) {
    if (!Array.isArray(p) || p.length !== 2) return null;
    const [step, kind] = p as unknown[];
    if (typeof step !== 'number' || !Number.isInteger(step) || step <= prev || step > RACE_MAX_STEP) return null;
    if (kind !== 0 && kind !== 1 && kind !== 2) return null;
    out.push([step, kind]);
    prev = step;
  }
  return out;
}

/** 다시 달린 결과: 다 달린 주자 + 누름마다 실제로 들어갔는가 (그 걸음에 출발·점프·슬라이딩이 그 종류로 생겼는가) */
export interface Replay {
  runner: Runner;
  /** 모든 누름이 적힌 종류 그대로 들어갔고, 도착 뒤의 누름이 없다 */
  clean: boolean;
  /** 하루 미션용으로 센 것 (점프 · 슬라이딩 · 부스트 · 넘어짐) */
  counts: RunCounts;
}

/** 누름 기록으로 처음부터 도착(또는 90초)까지 다시 달린다 */
export function replayPresses(presses: PressLog, obs: readonly Obstacle[]): Replay {
  const r = newRunner();
  let i = 0;
  let clean = true;
  const counts = newCounts();
  for (let step = 1; step <= RACE_MAX_STEP && r.finishMs === null; step++) {
    const p = i < presses.length && presses[i][0] === step ? presses[i++] : null;
    stepRunner(r, obs, p ? pressOf(p[1]) : false);
    if (p && pressKindOf(r.events) !== p[1]) clean = false;
    for (const ev of r.events) countEvent(counts, ev);
    r.events.length = 0;
  }
  if (i < presses.length) clean = false;
  return { runner: r, clean, counts };
}

export class VerifyError extends Error {}

export interface VerifyInput {
  rules: unknown;
  /** 그날 트랙 'YYYY-MM-DD' */
  day: unknown;
  presses: unknown;
  /** 기기가 본 도착 기록 (ms). 다시 달린 기록과 같아야 한다 */
  ms: unknown;
}

/**
 * 다시 달려 도착 기록을 정한다. 거절은 VerifyError(까닭):
 * 'old rules' · 'bad day' · 'bad log'(형식 · 들어가지 않은 누름 · 도착 뒤 누름) · 'no finish' · 'bad result'(기기 기록과 다름) · 'too fast'
 */
export function verifyRun(input: VerifyInput): { ms: number; presses: PressLog; stats: MissionStats } {
  if (input.rules !== RACE_RULES) throw new VerifyError('old rules');
  if (!isDailyDay(input.day)) throw new VerifyError('bad day');
  const presses = parsePresses(input.presses);
  if (!presses) throw new VerifyError('bad log');
  const obs = dailyTrack(input.day);
  const { runner, clean, counts } = replayPresses(presses, obs);
  if (!clean) throw new VerifyError('bad log');
  const ms = runner.finishMs;
  if (ms === null) throw new VerifyError('no finish');
  if (ms !== input.ms) throw new VerifyError('bad result');
  if (ms < MIN_VALID_MS) throw new VerifyError('too fast');
  // 하루 미션 통계: 다시 달리며 센 것 (기기가 보낸 값은 받지 않는다)
  return { ms, presses, stats: missionStats(counts, hazardsOf(obs), ms) };
}
