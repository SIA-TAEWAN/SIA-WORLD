/**
 * 한 판 돌리기 (혼자 하기): 엔진을 고정 60틱으로 돌리고, 틱마다 입력을 기록하고, 그린 화면을 부드럽게 하려고
 * 한 틱 전 위치(prev)를 남긴다. 사라진 거품 · 요괴 · 간식은 터짐 연출을 위해 틱마다 알려 준다.
 *
 *   const run = new Run(createGame(...));
 *   run.update(deltaMs, input)    // 프레임마다. 돈 틱의 일을 onTick 으로
 *   run.alpha                     // 0~1: prev → 지금 사이 그리기 비율
 *   run.takeChunk()               // 지금까지 기록 (조각 보내기)
 *
 * 입력은 프레임 사이에 눌렀다 뗀 것도 놓치지 않게 Input 쪽에서 한 틱 동안 붙잡아 준다 (input.ts latch).
 */
import { H, LogWriter, TPS, isOver, step, type Bubble, type Enemy, type GameEvent, type GameState, type Item } from '../rules.ts';

export const DT = 1000 / TPS;
/** 한 프레임에 따라잡는 최대 시간 (탭을 오래 비웠다 돌아와도 한꺼번에 몰아 돌리지 않는다) */
const MAX_FRAME = 250;

export interface Pos { x: number; y: number }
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

  constructor(readonly s: GameState) {
    this.snapshot();
  }

  get alpha() { return Math.min(1, this.acc / DT); }
  get over() { return isOver(this.s); }

  /** deltaMs 만큼 시간을 보내며 돈 틱 수. input = 이번 틱 입력 (틱마다 부른다: 붙잡은 누름을 한 틱 뒤에 놓게) */
  update(deltaMs: number, input: () => number): number {
    if (this.paused || this.over) { this.acc = 0; return 0; }
    this.acc += Math.min(Math.max(deltaMs, 0), MAX_FRAME);
    let n = 0;
    while (this.acc >= DT && !this.over) {
      this.acc -= DT;
      this.tick(input());
      n++;
    }
    return n;
  }

  /** 한 틱 (기록 + 엔진 + 사라진 것 찾기) */
  tick(inp: number) {
    const round = this.s.round;
    this.snapshot();
    this.remember();
    this.log.push([inp]);
    step(this.s, [inp]);
    const roundChanged = this.s.round !== round;
    const gone: Bubble[] = [];
    const goneEnemies: Enemy[] = [];
    const goneItems: Item[] = [];
    const seenB = new Set(this.s.bubbles.map((b) => b.id));
    for (const [id, b] of this.bubbles) if (!seenB.has(id)) gone.push(b);
    const seenE = new Set(this.s.enemies.map((e) => e.id));
    for (const [id, e] of this.enemies) if (!seenE.has(id)) goneEnemies.push(e);
    const seenI = new Set(this.s.items.map((i) => i.id));
    for (const [id, i] of this.items) if (!seenI.has(id)) goneItems.push(i);
    this.onTick?.({ events: this.s.events, gone, goneEnemies, goneItems, roundChanged });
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
    if (s.boss) m.set('boss', { x: s.boss.x, y: s.boss.y });
  }

  /** 틱 전 거품 · 요괴 · 간식 (사라진 것 찾기) */
  private remember() {
    this.bubbles = new Map(this.s.bubbles.map((b) => [b.id, { ...b }]));
    this.enemies = new Map(this.s.enemies.map((e) => [e.id, { ...e }]));
    this.items = new Map(this.s.items.map((i) => [i.id, { ...i }]));
  }
}
