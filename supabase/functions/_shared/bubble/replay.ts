/**
 * 입력 기록 · 다시 돌리기 (화면이 기록하고, bubble-finish 가 같은 엔진으로 다시 돌린다).
 *
 * 기록 = 틱마다 합친 입력 v = 1P 입력 | (2P 입력 << 4) 를 바뀔 때만 적은 것:
 *   "<v 36진수>:<틱 수 36진수>" 를 ',' 로 이은 글자. 예) "0:2i,2:a,a:1,2:14"  (빈 글자 = 0틱)
 * 판 하나를 여러 번에 나눠 보낸다 (지역을 깰 때마다 + 끝날 때): 서버는 앞 조각까지 돌린 상태(JSON)를 저장했다가 이어서 돌린다.
 */
import { INPUT_BITS, INPUT_MASK, LIMITS } from './config.ts';
import { createGame, step } from './engine.ts';
import type { GameState } from './types.ts';

export class ReplayError extends Error {}

/** 기록 쓰기: 틱마다 push(입력들) → toString() */
export class LogWriter {
  private runs: string[] = [];
  private v = -1;
  private n = 0;
  ticks = 0;
  push(inputs: readonly number[]) {
    const v = combine(inputs);
    this.ticks++;
    if (v === this.v) { this.n++; return; }
    this.flush();
    this.v = v;
    this.n = 1;
  }
  private flush() {
    if (this.n > 0) this.runs.push(`${this.v.toString(36)}:${this.n.toString(36)}`);
    this.n = 0;
  }
  /** 지금까지 쓴 기록 (쓰기는 이어서 할 수 있다) */
  toString(): string {
    const tail = this.n > 0 ? `${this.v.toString(36)}:${this.n.toString(36)}` : '';
    return [...this.runs, ...(tail ? [tail] : [])].join(',');
  }
  /** 지금까지를 돌려주고 비운다 (조각 보내기) */
  take(): { log: string; ticks: number } {
    const out = { log: this.toString(), ticks: this.ticks };
    this.runs = []; this.v = -1; this.n = 0; this.ticks = 0;
    return out;
  }
}

export const combine = (inputs: readonly number[]) => ((inputs[0] ?? 0) & INPUT_MASK) | (((inputs[1] ?? 0) & INPUT_MASK) << INPUT_BITS);
export const split = (v: number): [number, number] => [v & INPUT_MASK, (v >> INPUT_BITS) & INPUT_MASK];

/** 틱마다 합친 입력 배열 → 기록 */
export function encodeLog(frames: readonly number[]): string {
  const w = new LogWriter();
  for (const v of frames) w.push(split(v));
  return w.toString();
}

/** 기록 → [입력, 틱 수] 목록. 모양 · 한계를 넘으면 ReplayError('bad log') */
export function decodeLog(log: unknown, players: number, caps: { ticks: number; chars: number } = { ticks: LIMITS.chunkTicks, chars: LIMITS.chunkChars }): { runs: [number, number][]; ticks: number } {
  if (typeof log !== 'string' || log.length > caps.chars) throw new ReplayError('bad log');
  if (log === '') return { runs: [], ticks: 0 };
  if (!/^[0-9a-z]{1,3}:[0-9a-z]{1,6}(,[0-9a-z]{1,3}:[0-9a-z]{1,6})*$/.test(log)) throw new ReplayError('bad log');
  const maxV = players === 2 ? (1 << (INPUT_BITS * 2)) - 1 : INPUT_MASK;
  const runs: [number, number][] = [];
  let ticks = 0;
  for (const part of log.split(',')) {
    const i = part.indexOf(':');
    const v = parseInt(part.slice(0, i), 36);
    const n = parseInt(part.slice(i + 1), 36);
    if (!(v >= 0 && v <= maxV && n >= 1)) throw new ReplayError('bad log');
    ticks += n;
    if (ticks > caps.ticks) throw new ReplayError('bad log');
    runs.push([v, n]);
  }
  return { runs, ticks };
}

export const isOver = (s: GameState) => s.phase === 'over' || s.phase === 'ending';

/**
 * 상태 s 에서 기록 조각을 이어서 돌린다 (s 를 바꾼다). 끝난 뒤의 틱은 그냥 넘긴다. 돌린 기록 틱 수를 돌려준다.
 * onStep = 틱마다 step 뒤에 (그 틱의 s.events 를 읽는다 — 하루 미션 통계, missions.ts MissionTally). 결과에는 영향 없음
 */
export function replayChunk(s: GameState, log: unknown, caps?: { ticks: number; chars: number }, onStep?: (s: GameState) => void): number {
  const { runs, ticks } = decodeLog(log, s.players.length, caps);
  const inp = [0, 0];
  for (const [v, n] of runs) {
    [inp[0], inp[1]] = split(v);
    for (let k = 0; k < n; k++) {
      if (isOver(s)) return ticks;
      step(s, inp);
      onStep?.(s);
    }
  }
  return ticks;
}

export interface RunResult {
  /** 사람마다 점수 */
  scores: number[];
  total: number;
  /** 지금(마지막) 라운드 */
  round: number;
  /** 이 판에서 깬 지역 */
  regionsCleared: number[];
  /** 깬 지역 중 가장 큰 번호 (0 = 없음) */
  maxRegion: number;
  ending: 'none' | 'normal' | 'true';
  over: boolean;
  /** 게임오버 또는 엔딩 */
  done: boolean;
  /** 엔진이 돈 틱 */
  ticks: number;
}

export function resultOf(s: GameState): RunResult {
  const scores = s.players.map((p) => p.score);
  return {
    scores, total: scores.reduce((a, b) => a + b, 0), round: s.round, regionsCleared: [...s.regionsCleared],
    maxRegion: s.regionsCleared.reduce((a, b) => Math.max(a, b), 0), ending: s.ending, over: s.phase === 'over', done: isOver(s), ticks: s.tick,
  };
}

/** 처음부터 끝까지 한 번에 (테스트 · 기기 확인용) */
export function replay(seed: number, startRegion: number, characters: string[], log: unknown, caps?: { ticks: number; chars: number }): RunResult {
  const s = createGame({ seed, startRegion, players: characters.map((character) => ({ character })) });
  replayChunk(s, log, caps ?? { ticks: LIMITS.runTicks, chars: LIMITS.chunkChars * 20 });
  return resultOf(s);
}

/** 상태 지문 (FNV-1a 32비트, JSON 기준) — 같은 입력이면 같은 값 */
export function hashState(s: GameState): string {
  const t = JSON.stringify(s);
  let h = 0x811c9dc5;
  for (let i = 0; i < t.length; i++) { h ^= t.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  return (h >>> 0).toString(16).padStart(8, '0');
}
