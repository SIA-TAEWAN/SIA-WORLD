/**
 * 입력 기록 · 다시 돌리기 (화면이 기록하고, M4의 dungeon-finish 가 같은 엔진으로 다시 돌린다). 시아보글 replay.ts 와 같은 형식.
 *
 * 틱 입력 = 1P 입력 | (2P 입력 << 11) 를 바뀔 때만 적은 것: "<v 36진수>:<틱 수 36진수>" 를 ',' 로 이은 글자.
 * 명령 = { tick, p, kind, value } 를 "<tick 36진수>.<p>.<kind>.<value>" 로 ';' 이은 글자 (틱 입력과 따로 적고, 그 틱의 step 앞에서 적용).
 */
import { INPUT_BITS, INPUT_MASK, LIMITS } from './config.ts';
import { createGame, step, type GameOptions } from './engine.ts';
import type { Command, CommandKind, GameState } from './types.ts';

export class ReplayError extends Error {}

export const combine = (inputs: readonly number[]) => ((inputs[0] ?? 0) & INPUT_MASK) | (((inputs[1] ?? 0) & INPUT_MASK) << INPUT_BITS);
export const split = (v: number): [number, number] => [v & INPUT_MASK, (v >>> INPUT_BITS) & INPUT_MASK];

/** 기록 쓰기: 틱마다 push(입력들, 이 틱 명령) → toString() / commandsText() */
export class LogWriter {
  private runs: string[] = [];
  private v = -1;
  private n = 0;
  ticks = 0;
  commands: Command[] = [];
  push(inputs: readonly number[], cmds: readonly Command[] = []) {
    for (const c of cmds) this.commands.push({ ...c });
    const v = combine(inputs);
    this.ticks++;
    if (v === this.v) { this.n++; return; }
    if (this.n > 0) this.runs.push(`${this.v.toString(36)}:${this.n.toString(36)}`);
    this.v = v;
    this.n = 1;
  }
  toString(): string {
    const tail = this.n > 0 ? `${this.v.toString(36)}:${this.n.toString(36)}` : '';
    return [...this.runs, ...(tail ? [tail] : [])].join(',');
  }
  commandsText(): string {
    return encodeCommands(this.commands);
  }
}

const KINDS: readonly CommandKind[] = ['ring', 'continue', 'skip', 'buy', 'shopDone', 'route', 'curse', 'leave'];
export function encodeCommands(cmds: readonly Command[]): string {
  return cmds.map((c) => `${c.tick.toString(36)}.${c.p}.${c.kind}.${c.value}`).join(';');
}
export function decodeCommands(text: unknown): Command[] {
  if (typeof text !== 'string' || text.length > LIMITS.logChars) throw new ReplayError('bad commands');
  if (text === '') return [];
  const out: Command[] = [];
  let last = -1;
  for (const part of text.split(';')) {
    const m = /^([0-9a-z]{1,6})\.([01])\.([a-zA-Z]+)\.(-?\d{1,3})$/.exec(part);
    if (!m || !KINDS.includes(m[3] as CommandKind)) throw new ReplayError('bad commands');
    const tick = parseInt(m[1], 36);
    if (tick < last) throw new ReplayError('bad commands');
    last = tick;
    out.push({ tick, p: Number(m[2]), kind: m[3] as CommandKind, value: Number(m[4]) });
  }
  return out;
}

/** 기록 → [입력, 틱 수] 목록 */
export function decodeLog(log: unknown, players: number): { runs: [number, number][]; ticks: number } {
  if (typeof log !== 'string' || log.length > LIMITS.logChars) throw new ReplayError('bad log');
  if (log === '') return { runs: [], ticks: 0 };
  if (!/^[0-9a-z]{1,5}:[0-9a-z]{1,6}(,[0-9a-z]{1,5}:[0-9a-z]{1,6})*$/.test(log)) throw new ReplayError('bad log');
  const maxV = players === 2 ? (1 << (INPUT_BITS * 2)) - 1 : INPUT_MASK;
  const runs: [number, number][] = [];
  let ticks = 0;
  for (const part of log.split(',')) {
    const i = part.indexOf(':');
    const v = parseInt(part.slice(0, i), 36);
    const n = parseInt(part.slice(i + 1), 36);
    if (!(v >= 0 && v <= maxV && n >= 1)) throw new ReplayError('bad log');
    ticks += n;
    if (ticks > LIMITS.runTicks) throw new ReplayError('bad log');
    runs.push([v, n]);
  }
  return { runs, ticks };
}

export const isOver = (s: GameState) => s.phase === 'over' || s.phase === 'end';
/** 깬 장 수 (결과 · 상점 · 갈림길 · 끝이면 지금 장까지) */
export const chaptersCleared = (s: GameState) => (s.phase === 'clear' || s.phase === 'shop' || s.phase === 'route' || s.phase === 'end' ? s.chapter : s.chapter - 1);

/** 상태 s 에서 기록을 이어서 돌린다 (s 를 바꾼다). 돈 틱 수. onStep = 틱마다 step 뒤에 (그 틱의 s.events — 하루 미션 통계, missions.ts). 결과에는 영향 없음 */
export function replayInto(s: GameState, log: unknown, commands: unknown = '', onStep?: (s: GameState) => void): number {
  const { runs } = decodeLog(log, s.players.length);
  const cmds = typeof commands === 'string' ? decodeCommands(commands) : (commands as Command[]);
  let ci = 0;
  let n = 0;
  const inp = [0, 0];
  const now: Command[] = [];
  for (const [v, k] of runs) {
    [inp[0], inp[1]] = split(v);
    for (let j = 0; j < k; j++) {
      now.length = 0;
      while (ci < cmds.length && cmds[ci].tick <= s.tick) { if (cmds[ci].tick === s.tick) now.push(cmds[ci]); ci++; }
      step(s, s.players.length === 2 ? inp : [inp[0]], now);
      onStep?.(s);
      n++;
    }
  }
  return n;
}

export interface RunResult {
  phase: GameState['phase'];
  scores: number[];
  best: number;
  levels: number[];
  ticks: number;
  continuesUsed: number;
  /** 깬 장 수 · 지나온 지역 · 8장까지 다 깸 */
  chapters: number;
  path: string[];
  won: boolean;
  /** 엔딩 id (chapters/endings.ts) · 둘이 함께 깬 진짜 엔딩 */
  ending: string;
  trueEnd: boolean;
}
export function resultOf(s: GameState): RunResult {
  return {
    phase: s.phase, scores: s.players.map((p) => p.score), best: s.best, levels: s.players.map((p) => p.lv), ticks: s.tick,
    continuesUsed: s.continuesUsed, chapters: chaptersCleared(s), path: s.path.slice(), won: s.won === 1, ending: s.ending, trueEnd: s.trueEnd === 1,
  };
}

/** 처음부터 한 번에 (테스트 · 봇 · 서버) */
export function replay(o: GameOptions, log: unknown, commands: unknown = ''): { state: GameState; result: RunResult } {
  const s = createGame(o);
  replayInto(s, log, commands);
  return { state: s, result: resultOf(s) };
}

/** 상태 지문 (FNV-1a 32비트, JSON 기준, events 는 빼고) — 같은 입력이면 같은 값 */
export function hashState(s: GameState): string {
  const t = JSON.stringify({ ...s, events: 0 });
  let h = 0x811c9dc5;
  for (let i = 0; i < t.length; i++) { h ^= t.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  return (h >>> 0).toString(16).padStart(8, '0');
}
