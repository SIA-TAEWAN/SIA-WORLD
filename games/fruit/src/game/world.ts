// 시아과일 판: Matter.js 물리 상자 + 합치기 · 점수 · 끝 판정. 화면(DOM · 캔버스)과 떼어 둔 순수 모듈 (vitest 로 시험).
// 한 틱 = 1/60초 고정 스텝. 과일 순서는 시드로만 정해진다 (서버가 기록의 과일 단계 순서를 다시 확인한다).
import Matter from 'matter-js';
import {
  BOX_H, BOX_W, DROP_GAP, FRUITS, HANG_Y, LINE_Y, MAX_DROPS, OVER_TICKS, PHYS, TICKS, TOP,
  mergeScore, nextFruit, seedState, type Drop,
} from '../rules.ts';

const { Engine, Bodies, Body, Composite, Events } = Matter;

export interface Fruit {
  id: number;
  /** 단계 1~11 */
  level: number;
  r: number;
  body: Matter.Body;
  /** 생긴 틱 (합쳐져 생긴 과일의 커지는 연출) */
  born: number;
  /** 합쳐져 생겼나 */
  merged: boolean;
  /** 바닥이나 다른 과일에 닿은 적이 있나 (떨어지는 중인 과일은 끝 판정에서 뺀다) */
  landed: boolean;
  /** 선 위에 계속 걸쳐 있은 틱 */
  above: number;
}
export interface MergeEvent {
  /** 합쳐진 두 과일의 단계 */
  level: number;
  /** 새로 생긴 과일 (수박끼리면 null) */
  made: Fruit | null;
  x: number; y: number;
  points: number;
  /** 이번에 떨어뜨린 뒤 몇 번째 합치기 */
  chain: number;
  /** 이 단계를 이번 판에 처음 만들었나 */
  first: boolean;
}

/** 마지막 과일(MAX_DROPS 번째)을 떨어뜨린 뒤 판을 끝내기까지 (틱) = 5초 */
const END_TICKS = 300;

export const radiusOf = (level: number) => FRUITS[level - 1].r;
/** 과일을 떨어뜨릴 수 있는 x 범위 */
export const clampX = (x: number, level: number) => { const r = radiusOf(level) + 1; return Math.max(r, Math.min(BOX_W - r, Math.round(x))); };

export class World {
  readonly engine: Matter.Engine;
  readonly fruits = new Map<number, Fruit>();
  tick = 0;
  score = 0;
  merges = 0;
  maxChain = 0;
  /** 이번 판에 상자에 들어간(떨어뜨렸거나 합쳐 만든) 가장 높은 단계. 매달려만 있던 과일은 세지 않는다 */
  topFruit = 0;
  /** 이번 판에 합쳐서 만든 단계 (made[level]) */
  readonly made: boolean[] = new Array(TOP + 1).fill(false);
  over = false;
  /** 지금 매달린 과일 · 그다음 과일 */
  cur: number;
  next: number;
  readonly log: Drop[] = [];
  /** 수박 팡(수박 + 수박) 시각 ms (판 안의 시계) — 수박 보너스 · 하루 미션 (서버가 상식 검사) */
  readonly pops: number[] = [];
  private rng: number;
  private chain = 0;
  private lastDrop = -DROP_GAP;
  private pairs: Matter.Pair[] = [];
  private floorId: number;

  constructor(seed: number) {
    this.engine = Engine.create({ gravity: { x: 0, y: PHYS.gravity }, positionIterations: 10, velocityIterations: 8 });
    const wall = { isStatic: true, friction: PHYS.friction, restitution: PHYS.restitution };
    const floor = Bodies.rectangle(BOX_W / 2, BOX_H + 50, BOX_W + 400, 100, wall);
    this.floorId = floor.id;
    Composite.add(this.engine.world, [
      floor,
      Bodies.rectangle(-50, BOX_H / 2 - 1000, 100, BOX_H + 3000, wall),
      Bodies.rectangle(BOX_W + 50, BOX_H / 2 - 1000, 100, BOX_H + 3000, wall),
    ]);
    const keep = (e: Matter.IEventCollision<Matter.Engine>) => { for (const p of e.pairs) this.pairs.push(p); };
    Events.on(this.engine, 'collisionStart', keep);
    Events.on(this.engine, 'collisionActive', keep);
    this.rng = seedState(seed);
    [this.cur, this.rng] = nextFruit(this.rng);
    [this.next, this.rng] = nextFruit(this.rng);
  }

  /** 판 안의 시계 (ms) */
  get ms() { return Math.round((this.tick * 1000) / TICKS); }
  canDrop() { return !this.over && this.tick - this.lastDrop >= DROP_GAP && this.log.length < MAX_DROPS; }
  /** 다음 과일을 놓을 수 있을 때까지 남은 정도 (0 = 지금 가능, 1 = 방금 떨어뜨림) */
  get wait() { return Math.max(0, 1 - (this.tick - this.lastDrop) / DROP_GAP); }
  /** 끝이 가까운 정도 (0~1): 선 위에 가장 오래 걸친 과일 */
  get danger() { let m = 0; for (const f of this.fruits.values()) if (f.above > m) m = f.above; return Math.min(1, m / OVER_TICKS); }

  private add(level: number, x: number, y: number, merged: boolean): Fruit {
    const r = radiusOf(level);
    const body = Bodies.circle(x, y, r, { restitution: PHYS.restitution, friction: PHYS.friction, frictionAir: PHYS.frictionAir, density: PHYS.density });
    const f: Fruit = { id: body.id, level, r, body, born: this.tick, merged, landed: merged, above: 0 };
    this.fruits.set(body.id, f);
    Composite.add(this.engine.world, body);
    if (level > this.topFruit) this.topFruit = level;
    return f;
  }
  private remove(f: Fruit) { this.fruits.delete(f.id); Composite.remove(this.engine.world, f.body); }

  /** 매달린 과일을 x 에 떨어뜨린다. 아직 못 놓으면 null */
  drop(x: number): Fruit | null {
    if (!this.canDrop()) return null;
    const level = this.cur, px = clampX(x, level);
    this.log.push([px, level, this.ms]);
    this.lastDrop = this.tick;
    this.chain = 0;
    const f = this.add(level, px, HANG_Y, false);
    this.cur = this.next;
    [this.next, this.rng] = nextFruit(this.rng);
    return f;
  }

  /** 한 틱 진행 → 이 틱에 일어난 합치기 */
  step(): MergeEvent[] {
    const out: MergeEvent[] = [];
    if (this.over) return out;
    this.pairs = [];
    Engine.update(this.engine, 1000 / TICKS);
    this.tick++;
    for (const p of this.pairs) {
      const a = this.fruits.get(p.bodyA.id), b = this.fruits.get(p.bodyB.id);
      // 바닥이나 다른 과일에 닿으면 내려앉은 것 (벽에만 스친 것은 아직 떨어지는 중)
      if (a && (p.bodyB.id === this.floorId || b)) a.landed = true;
      if (b && (p.bodyA.id === this.floorId || a)) b.landed = true;
      // 같은 단계 둘 (이 틱에 이미 합쳐진 과일은 fruits 에 없다)
      if (!a || !b || a.level !== b.level) continue;
      const level = a.level;
      const x = (a.body.position.x + b.body.position.x) / 2, y = (a.body.position.y + b.body.position.y) / 2;
      const vx = (a.body.velocity.x + b.body.velocity.x) / 2, vy = (a.body.velocity.y + b.body.velocity.y) / 2;
      this.remove(a); this.remove(b);
      this.chain++; this.merges++;
      if (this.chain > this.maxChain) this.maxChain = this.chain;
      const points = mergeScore(level, this.chain);
      this.score += points;
      let made: Fruit | null = null, first = false;
      if (level < TOP) {
        const r = radiusOf(level + 1);
        made = this.add(level + 1, Math.max(r, Math.min(BOX_W - r, x)), Math.min(BOX_H - r, y), true);
        // 톡 튀어 오르고 (위로 가던 힘은 살리고, 아래로 가던 힘은 버린다), 닿아 있던 과일들을 바깥으로 살짝 민다
        Body.setVelocity(made.body, { x: vx, y: Math.min(vy, 0) - PHYS.pop });
        for (const f of this.fruits.values()) {
          if (f === made) continue;
          const dx = f.body.position.x - made.body.position.x, dy = f.body.position.y - made.body.position.y;
          const d = Math.hypot(dx, dy);
          if (d <= 0.001 || d > made.r + f.r + 8) continue;
          // 큰 과일일수록 덜 밀린다
          const k = PHYS.push * Math.min(1, made.r / f.r);
          Body.setVelocity(f.body, { x: f.body.velocity.x + (dx / d) * k, y: f.body.velocity.y + Math.min(0, dy / d) * k });
        }
        first = !this.made[level + 1];
        this.made[level + 1] = true;
      } else this.pops.push(this.ms);
      out.push({ level, made, x, y, points, chain: this.chain, first });
    }
    // 끝 판정: 내려앉은 과일이 선 위에 OVER_TICKS 동안 계속 걸쳐 있으면 끝
    for (const f of this.fruits.values()) {
      if (f.landed && f.body.position.y - f.r < LINE_Y) { if (++f.above >= OVER_TICKS) this.over = true; }
      else f.above = 0;
    }
    // 떨어뜨릴 수 있는 수를 다 썼으면 (MAX_DROPS) 마지막 과일이 자리 잡은 뒤 판을 끝낸다 — 더 놓지 못한 채 멈춰 있지 않게
    if (this.log.length >= MAX_DROPS && this.tick - this.lastDrop >= END_TICKS) this.over = true;
    return out;
  }

  /** 판 치우기 (이벤트 · 몸체) */
  destroy() { Events.off(this.engine, 'collisionStart', undefined as never); Events.off(this.engine, 'collisionActive', undefined as never); Engine.clear(this.engine); }
}
