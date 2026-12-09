/**
 * 한 판 돌리기 (혼자 하기): 엔진을 고정 60틱으로 돌리고, 틱마다 입력을 기록하고, 그린 화면을 부드럽게 하려고
 * 한 틱 전 위치(prev)를 남긴다. 사라진 거품 · 요괴 · 간식은 터짐 연출을 위해 틱마다 알려 준다.
 *
 *   const run = new Run(createGame(...));
 *   run.update(deltaMs, input)    // 프레임마다. 돈 틱의 일을 onTick 으로
 *   run.alpha                     // 0~1: prev → 지금 사이 그리기 비율
 *   run.takeChunk()               // 지금까지 기록 (조각 보내기)
 *
 * 둘이 하기: input 이 [1P, 2P] 를 돌려준다 (방장). 손님 기기는 방장이 보낸 입력 줄을 같은 엔진으로 돌린다 —
 * 줄이 비면 input 이 null 을 돌려주고 기다린다 (../duo/guest.ts). afterTick = 이번 틱에 쓴 입력 (방장이 손님에게 보낸다).
 *
 * 입력은 프레임 사이에 눌렀다 뗀 것도 놓치지 않게 Input 쪽에서 한 틱 동안 붙잡아 준다 (input.ts latch).
 */
import { H, LogWriter, TPS, isOver, step, type Bubble, type Enemy, type GameEvent, type GameState, type Item, type Player } from '../rules.ts';

export const DT = 1000 / TPS;
/** 한 프레임에 따라잡는 최대 시간 (탭을 오래 비웠다 돌아와도 한꺼번에 몰아 돌리지 않는다) */
const MAX_FRAME = 250;

export interface Pos { x: number; y: number }
/** 한 틱 입력: 혼자면 숫자 하나, 둘이면 [1P, 2P] */
export type Inputs = number | readonly number[];
export interface TickInfo {
  events: GameEvent[];
  /** 이번 틱에 없어진 거품 (터짐 · 저절로 사라짐) */
  gone: Bubble[];
  /** 없어진 요괴 (물 · 번개 · 불 · 라운드 넘어감) */
  goneEnemies: Enemy[];
  /** 없어진 간식 · 아이템 (먹음 · 시간 다 됨) */
  goneItems: Item[];
  /** 라운드가 바뀌었다 (사라진 것들은 연출하지 않는다) */
  roundChanged: boolean;
}

export class Run {
  readonly log = new LogWriter();
  acc = 0;
  paused = false;
  /** 한 틱 전 위치: 'p<idx>' · 'b<id>' · 'e<id>' · 'i<id>' · 's<id>' · 'boss' */
  prev = new Map<string, Pos>();
  private bubbles = new Map<number, Bubble>();
  private enemies = new Map<number, Enemy>();
  private items = new Map<number, Item>();
  onTick: ((t: TickInfo) => void) | null = null;
  /** 이번 틱에 쓴 입력 (둘이 하기 방장: 손님에게 보낼 줄) */
  afterTick: ((inputs: readonly number[], run: Run) => void) | null = null;
  /** 그릴 때 이 사람은 엔진 상태 대신 이것으로 (둘이 하기 손님: 예측이 고쳐진 상대를 부드럽게). null = 그대로 */
  override: ((idx: number) => Player | null) | null = null;
  /** 지금까지 돈 틱 수 (이 Run 이 만든 상태부터 · reset 으로 맞춘다) */
  n = 0;
  /** 기록을 남긴다 (손님 기기는 남기지 않는다 — 기록은 방장이 보낸다) */
  record = true;

  constructor(public s: GameState) {
    this.snapshot();
  }

  get alpha() { return Math.min(1, this.acc / DT); }
  get over() { return isOver(this.s); }
  /** 그림용 틱 (흔들림 · 깜빡임) */
  get renderTick() { return this.s.tick + this.alpha; }

  /**
   * deltaMs 만큼 시간을 보내며 돈 틱 수. input = 이번 틱 입력 (틱마다 부른다: 붙잡은 누름을 한 틱 뒤에 놓게).
   * input 이 null 이면 (손님: 받은 줄이 비었다) 거기서 기다린다. maxFrame = 한 프레임에 따라잡는 최대 시간.
   */
  update(deltaMs: number, input: () => Inputs | null, maxFrame = MAX_FRAME): number {
    if (this.paused || this.over) { this.acc = 0; return 0; }
    this.acc += Math.min(Math.max(deltaMs, 0), maxFrame);
    let n = 0;
    while (this.acc >= DT && !this.over) {
      const v = input();
      if (v === null) { this.acc = Math.min(this.acc, DT); break; }
      this.acc -= DT;
      this.tick(v);
      n++;
    }
    return n;
  }

  /** 다른 상태로 갈아 끼운다 (손님: 방장이 보낸 전체 상태). n = 그 상태까지 돈 틱 수 */
  reset(s: GameState, n: number) {
    this.s = s;
    this.n = n;
    this.acc = 0;
    this.snapshot();
    this.remember();
  }

  /** 한 틱 (기록 + 엔진 + 사라진 것 찾기) */
  tick(inp: Inputs) {
    const arr = typeof inp === 'number' ? [inp] : inp;
    const round = this.s.round;
    this.snapshot();
    this.remember();
    if (this.record) this.log.push(arr);
    step(this.s, arr);
    this.n++;
    this.afterTick?.(arr, this);
    this.emit(this.s.events, this.s.round !== round);
  }

  /**
   * 한 틱 넘어간 것처럼 다른 상태로 (둘이 하기 손님 화면: 예측한 판). 위치 보간 · 사라진 것 · 사건은 tick 과 같다.
   * quiet = 사라진 것을 연출하지 않는다 (전체 상태로 갈아 끼운 뒤).
   */
  adopt(next: GameState, events: GameEvent[], quiet = false) {
    const round = this.s.round;
    this.snapshot();
    this.remember();
    this.s = next;
    this.n++;
    this.emit(events, quiet || next.round !== round);
  }

  private emit(events: GameEvent[], roundChanged: boolean) {
    const gone: Bubble[] = [];
    const goneEnemies: Enemy[] = [];
    const goneItems: Item[] = [];
    const seenB = new Set(this.s.bubbles.map((b) => b.id));
    for (const [id, b] of this.bubbles) if (!seenB.has(id)) gone.push(b);
    const seenE = new Set(this.s.enemies.map((e) => e.id));
    for (const [id, e] of this.enemies) if (!seenE.has(id)) goneEnemies.push(e);
    const seenI = new Set(this.s.items.map((i) => i.id));
    for (const [id, i] of this.items) if (!seenI.has(id)) goneItems.push(i);
    this.onTick?.({ events, gone, goneEnemies, goneItems, roundChanged });
  }

  /** 지금까지의 기록을 꺼낸다 (조각) */
  takeChunk() { return this.log.take(); }

  /** 그릴 위치: prev → 지금 사이 (아래 구멍으로 떨어져 위에서 나온 것은 건너뛴다) */
  lerp(key: string, x: number, y: number): Pos {
    const p = this.prev.get(key);
    if (!p) return { x, y };
    if (Math.abs(p.y - y) > H / 2 || Math.abs(p.x - x) > H / 2) return { x, y };
    const a = this.alpha;
    return { x: p.x + (x - p.x) * a, y: p.y + (y - p.y) * a };
  }

  private snapshot() {
    const m = this.prev;
    m.clear();
    const s = this.s;
    for (const p of s.players) m.set(`p${p.idx}`, { x: p.x, y: p.y });
    for (const b of s.bubbles) m.set(`b${b.id}`, { x: b.x, y: b.y });
    for (const e of s.enemies) m.set(`e${e.id}`, { x: e.x, y: e.y });
    for (const i of s.items) m.set(`i${i.id}`, { x: i.x, y: i.y });
    for (const o of s.shots) m.set(`s${o.id}`, { x: o.x, y: o.y });
    for (const f of s.fireballs) m.set(`f${f.id}`, { x: f.x, y: f.y });
    if (s.boss) m.set('boss', { x: s.boss.x, y: s.boss.y });
  }

  /** 틱 전 거품 · 요괴 · 간식 (사라진 것 찾기) */
  private remember() {
    this.bubbles = new Map(this.s.bubbles.map((b) => [b.id, { ...b }]));
    this.enemies = new Map(this.s.enemies.map((e) => [e.id, { ...e }]));
    this.items = new Map(this.s.items.map((i) => [i.id, { ...i }]));
  }
}
