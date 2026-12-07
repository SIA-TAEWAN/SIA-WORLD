/**
 * 시아팡팡 판 다시 돌리기 (pang-finish Edge Function 과 화면 · 테스트 모드가 같이 쓴다).
 * 기록 = 성공한 바꾸기 순서 [[줄, 칸, 줄, 칸], ...]. 서버가 고른 시드로 판을 만들고, 화면과 같은 차례
 * (연쇄 → 정리 → 섞기 → 보너스 타임)로 끝까지 돌려 이겼는지 · 점수 · 별을 정한다.
 * 화면(games/pang/src/ui/app.js 의 step · afterSettle · bonusTick)은 같은 엔진 함수를 같은 차례로 부른다 —
 * 그 차례를 바꾸면 여기 runUntilInput 도 같이 바꾸고 PANG_RULES 를 올린다.
 */
import { bonusCount, bonusStep, createGame, gravity, settle, stars, stepClear, swap, type Game, type Level, type Pos } from './engine.ts';
import { LEVELS } from './levels.ts';
import { addClear, emptyPlay, type PlayStats } from './missions.ts';

/** 규칙 판본 (SQL 179 _pang_rules() 와 같다). 같은 기록이 다른 결과를 내게 바꾸면 둘 다 올린다 */
export const PANG_RULES = 1;
/** 기록 길이 상한 = 그 판 이동 수 + 이만큼 (마음 강화가 이동을 늘린다) */
export const LOG_EXTRA = 100;
export const SEED_MAX = 4294967295;

export class VerifyError extends Error {}

/** 입력을 기다리는 곳 (idle) 또는 판 끝 (done = 이김, lose = 짐) */
export type Stop = 'idle' | 'done' | 'lose';

/**
 * 화면이 입력 없이 저절로 진행하는 만큼 진행한다.
 *   from 'resolve': 바꾸기 직후 · 판 시작 (화면 phase 'falling' / 'swapping' → 'resolve')
 * 화면과 같은 차례: stepClear 가 null 이 될 때까지 (stepClear → gravity) → settle →
 *   idle: 입력 기다림 · shuffle: 다시 resolve · win / bonus: 보너스 한 번 (bonusStep(bonusCount)) → 있으면 resolve, 없으면 settle · done / lose: 끝
 */
export function runUntilInput(G: Game, from: 'resolve' | 'bonus' = 'resolve', play?: PlayStats): Stop {
  let mode = from;
  for (let guard = 0; guard < 5000; guard++) {
    let r;
    if (mode === 'resolve') {
      let n = 0;
      for (let ev; (ev = stepClear(G));) { if (play) addClear(play, ev, G); gravity(G); if (++n > 2000) throw new VerifyError('stuck'); }
      r = settle(G);
    } else {
      if (bonusStep(G, bonusCount(G.moves))) { mode = 'resolve'; continue; }
      r = settle(G);
    }
    if (r === 'idle') return 'idle';
    if (r === 'shuffle') mode = 'resolve';
    else if (r === 'win' || r === 'bonus') mode = 'bonus';
    else if (r === 'done') return 'done';
    else if (r === 'lose') return 'lose';
    else throw new VerifyError('stuck');
  }
  throw new VerifyError('stuck');
}

/** 기록 모양 검사: [[r, c, r, c], ...] 0~15 정수, 1개 이상 cap 개 이하 */
export function parseLog(log: unknown, cap: number): [Pos, Pos][] {
  if (!Array.isArray(log) || log.length < 1 || log.length > cap) throw new VerifyError('bad log');
  return log.map((m) => {
    if (!Array.isArray(m) || m.length !== 4 || !m.every((v) => Number.isInteger(v) && v >= 0 && v < 16)) throw new VerifyError('bad log');
    return [[m[0], m[1]], [m[2], m[3]]] as [Pos, Pos];
  });
}

export interface VerifiedRun {
  stage: number;
  won: boolean;
  score: number;
  /** 성공한 바꾸기 수 */
  swaps: number;
  /** 이기면 1~3 (서버 SQL 도 점수로 다시 계산한다), 지면 0 */
  stars: number;
  /** 하루 미션용으로 센 값 (missions.ts addClear — 보너스 타임 전까지) */
  stats: PlayStats;
}

/** 판 하나를 시드 · 기록으로 끝까지 돌린다. 기록이 맞지 않으면 VerifyError */
export function replay(L: Level, seed: number, log: [Pos, Pos][], play?: PlayStats): { G: Game; stop: Stop } {
  const G = createGame(L, seed);
  let stop = runUntilInput(G, 'resolve', play);
  for (const [a, b] of log) {
    if (stop !== 'idle') throw new VerifyError('after end');
    if (!swap(G, a, b).ok) throw new VerifyError('bad move');
    stop = runUntilInput(G, 'resolve', play);
  }
  return { G, stop };
}

/**
 * 서버가 기억하는 판(stage) · 시드로 기록을 다시 돌린다.
 * 거절 (VerifyError 글자): 'no level' · 'bad seed' · 'bad log' 모양 · 길이 · 'bad move' 바꿀 수 없는 바꾸기 ·
 * 'after end' 끝난 뒤 또 바꿈 · 'not over' 끝나지 않은 판 (멈춤에서 나간 판은 보내지 않는다) · 'stuck'.
 */
export function verifyRun(stage: number, seed: number, log: unknown, levels: readonly Level[] = LEVELS): VerifiedRun {
  const L = levels[stage - 1];
  if (!Number.isInteger(stage) || !L) throw new VerifyError('no level');
  if (!Number.isInteger(seed) || seed < 0 || seed > SEED_MAX) throw new VerifyError('bad seed');
  const moves = parseLog(log, L.moves + LOG_EXTRA);
  const play = emptyPlay();
  const { G, stop } = replay(L, seed, moves, play);
  if (stop === 'idle') throw new VerifyError('not over');
  const won = stop === 'done';
  return { stage, won, score: G.score, swaps: moves.length, stars: won ? stars(G) || 1 : 0, stats: play };
}
