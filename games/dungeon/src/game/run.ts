/**
 * 한 판 돌리기: 엔진을 고정 60틱으로 돌리고, 틱마다 입력 · 명령을 기록하고, 부드럽게 그리려고 한 틱 전 위치(prev)를 남긴다.
 *
 *   const run = new Run(createGame(...));
 *   run.update(deltaMs, input)  // 프레임마다. 돈 틱의 사건은 onTick 으로
 *   run.alpha                   // 0~1: prev → 지금 사이 그리기 비율
 *   run.queue(cmd)              // 다음 틱에 적용할 명령 (링 바로 고르기 · 이어하기 · 건너뛰기)
 *   run.cut()                   // 지금까지의 기록 조각을 떼어 낸다 (서버로 보내는 조각 — 새 기록은 다음 틱부터)
 *
 * M2(둘이 하기)는 시아보글처럼 input 이 [1P, 2P] 를 돌려주고, 손님은 방장이 보낸 줄을 같은 엔진으로 돌린다.
 */
import { LogWriter, TPS, isOver, step, type Command, type CommandKind, type GameEvent, type GameState } from '../rules.ts';

export const DT = 1000 / TPS;
const MAX_FRAME = 250;

export interface Pos { x: number; y: number; z: number }
export type Inputs = number | readonly number[];

export class Run {
  log = new LogWriter();
  acc = 0;
  paused = false;
  /** 한 틱 전 위치: 'p<idx>' · 'e<id>' · 's<id>' · 'd<id>' · 'cam' */
  prev = new Map<string, Pos>();
  onTick: ((events: GameEvent[]) => void) | null = null;
  private pending: Command[] = [];
  /** 테스트 · 확인용: 지난 틱 계산 시간 (µs, 이동 평균) */
  usPerTick = 0;

  constructor(public s: GameState) { this.snapshot(); }

  get alpha() { return Math.min(1, this.acc / DT); }
  get over() { return isOver(this.s); }

  queue(p: number, kind: CommandKind, value: number) { this.pending.push({ tick: -1, p, kind, value }); }

  update(deltaMs: number, input: () => Inputs): number {
    if (this.paused || this.over) { this.acc = 0; return 0; }
    this.acc += Math.min(Math.max(deltaMs, 0), MAX_FRAME);
    let n = 0;
    while (this.acc >= DT && !this.over && !this.paused) {
      this.acc -= DT;
      this.tick(input());
      n++;
    }
    return n;
  }

  tick(inp: Inputs) {
    const arr = typeof inp === 'number' ? [inp] : inp;
    const cmds = this.pending.map((c) => ({ ...c, tick: this.s.tick }));
    this.pending = [];
    this.snapshot();
    this.log.push(arr, cmds);
    const t0 = performance.now();
    step(this.s, arr, cmds);
    this.usPerTick = this.usPerTick * 0.95 + (performance.now() - t0) * 1000 * 0.05;
    this.onTick?.(this.s.events);
  }

  /** 기록 조각 떼어 내기 (서버 dungeon-finish 로 보낼 것): 입력 · 명령(절대 틱) · 틱 수. 아직 안 돈 명령(queue)은 다음 조각에 들어간다 */
  cut(): { log: string; cmds: string; ticks: number } {
    const w = this.log;
    this.log = new LogWriter();
    return { log: w.toString(), cmds: w.commandsText(), ticks: w.ticks };
  }

  /** 그릴 위치: prev → 지금 사이 (크게 뛴 것은 건너뜀 — 순간 이동 · 보스방) */
  lerp(key: string, x: number, y: number, z: number): Pos {
    const p = this.prev.get(key);
    if (!p || Math.abs(p.x - x) > 1600 || Math.abs(p.y - y) > 1600) return { x, y, z };
    const a = this.alpha;
    return { x: p.x + (x - p.x) * a, y: p.y + (y - p.y) * a, z: p.z + (z - p.z) * a };
  }

  private snapshot() {
    const m = this.prev;
    m.clear();
    const s = this.s;
    m.set('cam', { x: s.camX, y: 0, z: 0 });
    for (const p of s.players) m.set(`p${p.idx}`, { x: p.x, y: p.y, z: p.z });
    for (const e of s.enemies) m.set(`e${e.id}`, { x: e.x, y: e.y, z: e.z });
    for (const o of s.shots) m.set(`s${o.id}`, { x: o.x, y: o.y, z: o.z });
    for (const d of s.drops) m.set(`d${d.id}`, { x: d.x, y: d.y, z: d.z });
  }
}
