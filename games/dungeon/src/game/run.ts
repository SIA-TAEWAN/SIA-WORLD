/**
 * 한 판 돌리기: 엔진을 고정 60틱으로 돌리고, 틱마다 입력 · 명령을 기록하고, 부드럽게 그리려고 한 틱 전 위치(prev)를 남긴다.
 *
 *   const run = new Run(createGame(...));
 *   run.update(deltaMs, input)  // 프레임마다. 돈 틱의 사건은 onTick 으로
 *   run.alpha                   // 0~1: prev → 지금 사이 그리기 비율
 *   run.queue(cmd)              // 다음 틱에 적용할 명령 (링 바로 고르기 · 이어하기 · 건너뛰기)
 *   run.cut()                   // 지금까지의 기록 조각을 떼어 낸다 (서버로 보내는 조각 — 새 기록은 다음 틱부터)
 *   run.onPiece = (kind) => …   // 조각을 자를 때 (장 깸 · 장 시작 · 끝 · cutTicks — 틱 안에서 정함)
 *
 * 둘이 하기 (시아보글 game/run.ts 와 같은 고리): 방장은 input 이 [1P, 2P] 를 돌려주고 afterTick 으로 쓴 입력 · 명령을 손님에게 보낸다
 * (beforeTick = 손님 명령을 이번 틱에 넣을 때). 손님 기기의 확정 판은 tick(입력, 명령) 으로 방장 줄을 그대로 돌리고(record=false),
 * 손님 화면의 판은 adopt(예측한 상태) 로 한 틱씩 넘어간다 (../duo/session.ts).
 */
import { LogWriter, TPS, isOver, step, type Command, type CommandKind, type GameEvent, type GameState } from '../rules.ts';
import { SERVER } from '../../../../supabase/functions/_shared/dungeon/server.ts';

/** 서버 기록 조각의 종류: mid = 장 깸 · cutTicks · 그만두기, save = 상점 · 갈림길 입구 · 다음 장 시작 (저장 지점 — server.ts isSavePoint), final = 판 끝 */
export type PieceKind = 'mid' | 'save' | 'final';

/**
 * 이 틱 뒤에 기록 조각을 자를지 (화면 프레임 · 숨긴 탭 watchDuo · 테스트가 모두 Run.tick 안에서 이것 하나로 정한다).
 * 판 끝 > 저장 지점 (상점 · 갈림길 · 장 시작) > 장 깸 > 기록이 cutTicks 에 닿음 (한 장에서 오래 머묾 — 서버 한계 SERVER.chunkTicks 를 넘지 않게).
 */
export function pieceAfterTick(events: readonly GameEvent[], logTicks: number, cutTicks: number = SERVER.cutTicks): PieceKind | null {
  let kind: PieceKind | null = null;
  for (const e of events) {
    if (e.t === 'end' || e.t === 'over') return 'final';
    if (e.t === 'chapter' || e.t === 'shop' || e.t === 'route') kind = 'save';
    // continue: 이어하기를 쓴 것을 서버가 바로 알게 (그만두지 않고 탭을 닫아도 resume_state 가 그 이어하기를 반영)
    else if ((e.t === 'clear' || e.t === 'continue') && kind !== 'save') kind = 'mid';
  }
  if (kind) return kind;
  return logTicks >= cutTicks ? 'mid' : null;
}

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
  /** 둘이 하기 방장: 이번 틱 명령을 꺼내기 직전 (손님 명령을 queue 에 넣는다) */
  beforeTick: (() => void) | null = null;
  /** 둘이 하기 방장: 이번 틱에 쓴 입력 · 명령 (손님에게 보낼 줄) */
  afterTick: ((inputs: readonly number[], cmds: readonly Command[], run: Run) => void) | null = null;
  /** 기록을 남긴다 (손님 기기는 남기지 않는다 — 기록은 방장이 보낸다) */
  record = true;
  /**
   * 서버 기록 조각을 자를 때 (기록하는 판만, 틱마다 pieceAfterTick 으로). 받는 쪽이 cut() 해서 보낸다.
   * 틱 안에서 정하므로 그리는 프레임(Phaser)이든 숨긴 탭에서 판을 돌리는 watchDuo 든 같은 길로 잘린다.
   */
  onPiece: ((kind: PieceKind) => void) | null = null;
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

  /** 한 틱. cmds 를 주면 (손님 확정 판: 방장이 매긴 명령) queue 대신 그것을 쓴다 */
  tick(inp: Inputs, given?: readonly Command[]) {
    const arr = typeof inp === 'number' ? [inp] : inp;
    let cmds: Command[];
    if (given) cmds = given.map((c) => ({ ...c, tick: this.s.tick }));
    else {
      this.beforeTick?.();
      cmds = this.pending.map((c) => ({ ...c, tick: this.s.tick }));
      this.pending = [];
    }
    this.snapshot();
    if (this.record) this.log.push(arr, cmds);
    const t0 = performance.now();
    step(this.s, arr, cmds);
    this.usPerTick = this.usPerTick * 0.95 + (performance.now() - t0) * 1000 * 0.05;
    this.afterTick?.(arr, cmds, this);
    this.onTick?.(this.s.events);
    if (this.record && this.onPiece) {
      const k = pieceAfterTick(this.s.events, this.log.ticks);
      if (k) this.onPiece(k);
    }
  }

  /** 다른 상태로 갈아 끼운다 (손님: 방장이 보낸 전체 상태) */
  reset(s: GameState) {
    this.s = s;
    this.acc = 0;
    this.snapshot();
  }

  /** 한 틱 넘어간 것처럼 다른 상태로 (둘이 하기 손님 화면: 예측한 판). 위치 보간 · 사건은 tick 과 같다 */
  adopt(next: GameState, events: GameEvent[]) {
    this.snapshot();
    this.s = next;
    this.onTick?.(events);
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
