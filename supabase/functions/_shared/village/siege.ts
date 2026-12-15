import type { BuildingType } from './buildings.ts';
import type { ResidentId } from './residents.ts';

/**
 * 요괴 습격 싸움 (2026-12-15): 서버가 결과를 정하고(fun.ts siegeFight), 화면은 같은 씨앗 · 같은 자리로 다시 돌려 보여 준다.
 * 정수만 쓰는 고정 틱(초당 10). 좌표는 1칸 = 1000. Math.sqrt 는 어느 엔진이든 같은 값을 내므로(IEEE) 거리에만 쓴다.
 *   요괴는 마을 밖에서 마을 회관으로 걸어온다. 빈 칸 · 길은 빨리, 건물 사이는 느리게 지나고, 돌담은 부숴야 지나간다 → 배치에 따라 길이 달라진다.
 *   망루가 쏘고, 장승 둘레에서는 느려지고, 덫을 밟으면 잠시 묶인다. 주민은 세워 둔 자리 둘레를 지킨다.
 * 회관의 힘이 다하면 진다. 져도 잃는 것은 없다.
 */

export const TILE = 1000;
export const TICK_MS = 100;
/** 이만큼 버티면 날이 밝아 이긴다 (150초) */
export const MAX_TICKS = 1500;

/** mulberry32 (정수 연산만): 0 ~ n−1 */
export function rng(seed: number): (n: number) => number {
  let s = seed >>> 0;
  return (n) => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) % n;
  };
}

export type Role = 'guard' | 'fight' | 'shoot' | 'heal';
export interface HeroDef {
  role: Role;
  /** 화면 설명 */
  say: string;
  hp: number;
  dmg: number;
  /** 공격 간격 (틱) · 닿는 거리 · 걷는 빠르기 (틱마다) · 붙잡아 둘 수 있는 요괴 수 */
  cool: number;
  range: number;
  speed: number;
  hold: number;
  /** 치명타 % (두 배) · 둘레까지 때리기 (거리) · 맞으면 느려지는 틱 · 둘레 동료 공격력 % */
  crit?: number;
  splash?: number;
  slow?: number;
  aura?: number;
}
export const HEROES: Record<ResidentId, HeroDef> = {
  rat: { role: 'fight', say: '재빠르게 파고들어 치명타', hp: 95, dmg: 9, cool: 6, range: 900, speed: 160, hold: 1, crit: 30 },
  ox: { role: 'guard', say: '요괴 셋을 붙잡고 버텨요', hp: 280, dmg: 10, cool: 12, range: 900, speed: 80, hold: 3 },
  tiger: { role: 'fight', say: '앞장서서 세게 때려요', hp: 180, dmg: 22, cool: 10, range: 900, speed: 120, hold: 2 },
  rabbit: { role: 'heal', say: '다친 친구를 치료해요', hp: 95, dmg: 14, cool: 13, range: 2800, speed: 100, hold: 1 },
  dragon: { role: 'shoot', say: '여의주로 여럿을 한꺼번에', hp: 110, dmg: 15, cool: 15, range: 3200, speed: 80, hold: 1, splash: 1000 },
  snake: { role: 'shoot', say: '독으로 요괴를 느리게', hp: 110, dmg: 9, cool: 10, range: 2700, speed: 90, hold: 1, slow: 20 },
  horse: { role: 'fight', say: '멀리까지 달려가 막아요', hp: 150, dmg: 15, cool: 9, range: 900, speed: 220, hold: 2 },
  sheep: { role: 'heal', say: '포근한 털로 천천히 치료', hp: 150, dmg: 9, cool: 8, range: 2300, speed: 80, hold: 2 },
  monkey: { role: 'shoot', say: '멀리서 돌을 던져요', hp: 105, dmg: 13, cool: 9, range: 3100, speed: 120, hold: 1 },
  rooster: { role: 'fight', say: '우렁찬 소리로 힘을 북돋워요', hp: 130, dmg: 10, cool: 9, range: 900, speed: 120, hold: 1, aura: 20 },
  dog: { role: 'guard', say: '끝까지 자리를 지켜요', hp: 190, dmg: 13, cool: 8, range: 900, speed: 150, hold: 2 },
  pig: { role: 'guard', say: '든든한 배로 막아요', hp: 320, dmg: 8, cool: 12, range: 900, speed: 70, hold: 3 },
  cat: { role: 'fight', say: '날카로운 발톱, 큰 치명타', hp: 120, dmg: 18, cool: 8, range: 900, speed: 180, hold: 1, crit: 25 },
};
export const ROLE_NAME: Record<Role, string> = { guard: '막기', fight: '공격', shoot: '멀리 쏘기', heal: '치료' };

export interface YokaiDef {
  name: string;
  hp: number;
  dmg: number;
  cool: number;
  speed: number;
  fly: boolean;
  boss: boolean;
}
export type YokaiId = 'imp' | 'wisp' | 'skeleton' | 'fox' | 'water' | 'club' | 'bigDokkaebi' | 'gumiho' | 'bulgasal' | 'imugi' | 'gangcheori';
export const YOKAI: Record<YokaiId, YokaiDef> = {
  imp: { name: '꼬마 도깨비', hp: 42, dmg: 5, cool: 10, speed: 42, fly: false, boss: false },
  wisp: { name: '도깨비불', hp: 26, dmg: 4, cool: 10, speed: 52, fly: true, boss: false },
  skeleton: { name: '해골 병사', hp: 62, dmg: 7, cool: 10, speed: 36, fly: false, boss: false },
  fox: { name: '새끼 구미호', hp: 50, dmg: 8, cool: 8, speed: 62, fly: false, boss: false },
  water: { name: '물귀신', hp: 88, dmg: 7, cool: 12, speed: 32, fly: false, boss: false },
  club: { name: '방망이 도깨비', hp: 130, dmg: 13, cool: 14, speed: 28, fly: false, boss: false },
  bigDokkaebi: { name: '왕도깨비', hp: 520, dmg: 24, cool: 14, speed: 22, fly: false, boss: true },
  gumiho: { name: '구미호', hp: 420, dmg: 17, cool: 11, speed: 28, fly: false, boss: true },
  bulgasal: { name: '불가살', hp: 900, dmg: 30, cool: 16, speed: 18, fly: false, boss: true },
  imugi: { name: '이무기', hp: 720, dmg: 24, cool: 11, speed: 26, fly: false, boss: true },
  gangcheori: { name: '강철이', hp: 520, dmg: 24, cool: 11, speed: 30, fly: true, boss: true },
};
const POOL: YokaiId[] = ['imp', 'skeleton', 'wisp', 'fox', 'water', 'club'];
const BOSSES: YokaiId[] = ['bigDokkaebi', 'gumiho', 'bulgasal', 'imugi', 'gangcheori', 'bulgasal'];

export interface Wave {
  /** 나타나는 틱 · 오는 쪽 (0 위 · 1 오른쪽 · 2 아래 · 3 왼쪽) */
  at: number;
  side: number;
  id: YokaiId;
}
/** 그 단계에 요괴가 오는 쪽 (씨앗과 상관없이 정해져 있다 → 미리 보고 자리를 잡는다) */
export function siegeSides(stage: number): number[] {
  const n = stage < 4 ? 1 : stage < 12 ? 2 : stage < 22 ? 3 : 4;
  const first = (stage * 7 + 2) % 4;
  return [0, 2, 1, 3].slice(0, n).map((k) => (first + k) % 4);
}
/** 그 단계의 요괴들 (5단계마다 대장) */
export function siegeWaves(stage: number): Wave[] {
  const sides = siegeSides(stage);
  const pool = POOL.slice(0, Math.min(POOL.length, 1 + Math.floor((stage + 1) / 2)));
  const out: Wave[] = [];
  const n = 5 + stage;
  for (let i = 0; i < n; i++) {
    // 세 무리로 나눠 온다
    const group = Math.floor((i * 3) / n);
    out.push({ at: group * 110 + (i % Math.ceil(n / 3)) * 9, side: sides[(i + group) % sides.length], id: pool[(i * 5 + stage) % pool.length] });
  }
  if (stage % 5 === 0) out.push({ at: 250, side: sides[0], id: BOSSES[Math.floor(stage / 5) - 1] });
  return out.sort((a, b) => a.at - b.at);
}

export interface SiegeSetup {
  stage: number;
  seed: number;
  land: { x0: number; size: number };
  hallLevel: number;
  level: number;
  /** 서 있는 건물 */
  buildings: { type: BuildingType; level: number; x: number; y: number; w: number; h: number }[];
  heroes: { id: ResidentId; aff: number; x: number; y: number }[];
}
interface Unit {
  x: number;
  y: number;
  hp: number;
  max: number;
  cool: number;
  dmg: number;
}
export interface Hero extends Unit {
  id: ResidentId;
  /** 세워 둔 자리 */
  hx: number;
  hy: number;
  holding: number;
}
export interface Foe extends Unit {
  id: YokaiId;
  n: number;
  /** 가는 칸 · 느려진 틱 · 묶인 틱 · 붙잡은 주민 번호 (−1 없음) */
  cx: number;
  cy: number;
  slow: number;
  stun: number;
  by: number;
}
/** 화면에 보일 일 (규칙에는 쓰지 않는다) */
export type SiegeEvent =
  | { k: 'shot'; kind: 'arrow' | 'orb' | 'stone' | 'venom'; x0: number; y0: number; x1: number; y1: number }
  | { k: 'hit'; x: number; y: number; n: number; foe: boolean }
  | { k: 'die'; x: number; y: number; foe: boolean }
  | { k: 'heal' | 'snare' | 'wall'; x: number; y: number }
  | { k: 'hall'; n: number };

export const towerOf = (level: number) => ({ dmg: 9 + 3 * level, range: 3300 + 120 * level, cool: 11 });
const DIRS = [[0, -1], [1, 0], [0, 1], [-1, 0]] as const;

export class Siege {
  t = 0;
  heroes: Hero[];
  foes: Foe[] = [];
  hall: { x: number; y: number; hp: number; max: number };
  done = false;
  win = false;
  events: SiegeEvent[] = [];
  /** 남은 돌담의 힘 · 남은 덫 (칸 번호 → cellOf) */
  readonly walls = new Map<number, number>();
  readonly snares = new Set<number>();
  private readonly o: SiegeSetup;
  private towers: { x: number; y: number; cool: number; level: number }[] = [];
  private slows: { x: number; y: number }[] = [];
  private waves: Wave[];
  private cost: Int32Array;
  private dist: Int32Array;
  private hallCell: Uint8Array;
  private readonly lo: number;
  private readonly w: number;
  private roll: (n: number) => number;
  private born = 0;
  private aura: Hero | null;

  constructor(o: SiegeSetup) {
    this.o = o;
    this.roll = rng(o.seed);
    // 땅 둘레 한 칸까지 걸어 다닌다
    this.lo = o.land.x0 - 1;
    this.w = o.land.size + 2;
    this.cost = new Int32Array(this.w * this.w).fill(10);
    this.dist = new Int32Array(this.w * this.w);
    this.hallCell = new Uint8Array(this.w * this.w);
    let hx = 0;
    let hy = 0;
    for (const b of o.buildings) {
      for (let y = b.y; y < b.y + b.h; y++) {
        for (let x = b.x; x < b.x + b.w; x++) {
          const i = this.idx(x, y);
          if (i < 0) continue;
          if (b.type === 'hall') this.hallCell[i] = 1;
          else if (b.type === 'stonewall') {
            this.walls.set(i, 70 + o.level * 8);
            this.cost[i] = 60;
          } else if (b.type === 'snare') this.snares.add(i);
          else if (b.type !== 'road') this.cost[i] = 30;
        }
      }
      const cx = b.x * TILE + (b.w * TILE) / 2;
      const cy = b.y * TILE + (b.h * TILE) / 2;
      if (b.type === 'hall') [hx, hy] = [cx, cy];
      else if (b.type === 'watchtower') this.towers.push({ x: cx, y: cy, cool: 0, level: b.level });
      else if (b.type === 'jangseung') this.slows.push({ x: cx, y: cy });
    }
    const hp = 320 + o.hallLevel * 50;
    this.hall = { x: hx, y: hy, hp, max: hp };
    this.heroes = o.heroes.map((h) => {
      const d = HEROES[h.id];
      const pct = 100 + (h.aff - 1) * 10 + o.level * 4;
      const max = Math.floor((d.hp * pct) / 100);
      const x = h.x * TILE + TILE / 2;
      const y = h.y * TILE + TILE / 2;
      return { id: h.id, x, y, hx: x, hy: y, hp: max, max, cool: 0, dmg: Math.floor((d.dmg * pct) / 100), holding: 0 };
    });
    this.aura = this.heroes.find((h) => HEROES[h.id].aura) ?? null;
    this.waves = siegeWaves(o.stage);
    this.flow();
  }

  /** 남은 요괴 (아직 안 온 것까지) */
  get left(): number {
    return this.waves.length - this.born + this.foes.length;
  }
  cellOf(i: number): { x: number; y: number } {
    const a = i % this.w;
    return { x: a + this.lo, y: (i - a) / this.w + this.lo };
  }
  private idx(x: number, y: number): number {
    const a = x - this.lo;
    const b = y - this.lo;
    return a < 0 || b < 0 || a >= this.w || b >= this.w ? -1 : b * this.w + a;
  }

  /** 마을 회관까지의 거리 (칸마다 드는 값이 다른 최단 길, 네 방향. 그 칸에 드는 값까지 들어 있다) */
  private flow() {
    const { dist, cost, w } = this;
    dist.fill(1e9);
    let q: number[] = [];
    for (let i = 0; i < w * w; i++) {
      if (!this.hallCell[i]) continue;
      dist[i] = 0;
      q.push(i);
    }
    while (q.length > 0) {
      const next: number[] = [];
      for (const i of q) {
        const x = i % w;
        const y = (i - x) / w;
        for (const [dx, dy] of DIRS) {
          const a = x + dx;
          const b = y + dy;
          if (a < 0 || b < 0 || a >= w || b >= w) continue;
          const j = b * w + a;
          const d = dist[i] + cost[j];
          if (d >= dist[j]) continue;
          dist[j] = d;
          next.push(j);
        }
      }
      q = next;
    }
  }

  private spawn(v: Wave) {
    const d = YOKAI[v.id];
    const { x0, size } = this.o.land;
    const s = this.o.stage;
    // 쪽마다 가운데 둘레의 세 칸
    const mid = x0 + Math.floor(size / 2) - 1 + (this.born % 3);
    const [cx, cy] = v.side === 0 ? [mid, x0 - 1] : v.side === 1 ? [x0 + size, mid] : v.side === 2 ? [mid, x0 + size] : [x0 - 1, mid];
    // 대장은 천천히 세진다 (대장만 벽이 되지 않게)
    const max = Math.floor((d.hp * (d.boss ? 80 + s * 5 : 95 + s * 11)) / 100);
    this.foes.push({
      id: v.id, n: this.born, x: cx * TILE + TILE / 2, y: cy * TILE + TILE / 2, cx, cy, hp: max, max, cool: 0, dmg: Math.floor((d.dmg * (95 + s * 5)) / 100), slow: 0, stun: 0, by: -1,
    });
    this.born++;
  }

  private hurt(f: Foe, n: number) {
    if (f.hp <= 0) return;
    f.hp -= n;
    this.events.push({ k: 'hit', x: f.x, y: f.y, n, foe: true });
    if (f.hp <= 0) this.events.push({ k: 'die', x: f.x, y: f.y, foe: true });
  }

  private near(x: number, y: number, range: number): Foe | null {
    let best: Foe | null = null;
    let bd = range * range + 1;
    for (const f of this.foes) {
      if (f.hp <= 0) continue;
      const d = (f.x - x) * (f.x - x) + (f.y - y) * (f.y - y);
      if (d >= bd) continue;
      bd = d;
      best = f;
    }
    return best;
  }

  step(): void {
    if (this.done) return;
    this.events = [];
    while (this.born < this.waves.length && this.waves[this.born].at <= this.t) this.spawn(this.waves[this.born]);
    for (const h of this.heroes) h.holding = 0;
    for (const f of this.foes) {
      // 붙잡은 주민이 쓰러졌거나 멀어졌으면 다시 간다
      const h = f.by >= 0 ? this.heroes[f.by] : null;
      if (h && h.hp > 0 && gap(h, f) <= 1300) h.holding++;
      else f.by = -1;
    }
    for (const w of this.towers) {
      if (w.cool > 0) {
        w.cool--;
        continue;
      }
      const s = towerOf(w.level);
      const f = this.near(w.x, w.y, s.range);
      if (!f) continue;
      w.cool = s.cool;
      this.events.push({ k: 'shot', kind: 'arrow', x0: w.x, y0: w.y - 900, x1: f.x, y1: f.y });
      this.hurt(f, s.dmg);
    }
    this.heroes.forEach((h, i) => h.hp > 0 && this.heroTurn(h, i));
    for (const f of this.foes) if (f.hp > 0) this.foeTurn(f);
    this.foes = this.foes.filter((f) => f.hp > 0);
    this.t++;
    if (this.hall.hp <= 0) this.done = true;
    else if ((this.born >= this.waves.length && this.foes.length === 0) || this.t >= MAX_TICKS) this.done = this.win = true;
  }

  private heroTurn(h: Hero, i: number): void {
    const d = HEROES[h.id];
    if (h.cool > 0) h.cool--;
    if (d.role === 'heal' && h.cool === 0) {
      // 가장 많이 다친 친구 (남은 힘의 비율)
      let who: Hero | null = null;
      for (const o of this.heroes) if (o.hp > 0 && o.hp < o.max && gap(o, h) <= d.range && (!who || o.hp * who.max < who.hp * o.max)) who = o;
      if (who) {
        who.hp = Math.min(who.max, who.hp + h.dmg);
        h.cool = d.cool;
        this.events.push({ k: 'heal', x: who.x, y: who.y });
        return;
      }
    }
    const far = d.range > TILE;
    // 세워 둔 자리 둘레로 온 요괴에게 다가간다 (빠른 말은 더 멀리). 멀리 쏘는 주민은 자리에서
    const f = far ? this.near(h.x, h.y, d.range) : this.near(h.hx, h.hy, d.speed >= 200 ? 4200 : 2600);
    if (!f) return walk(h, h.hx, h.hy, d.speed);
    if (gap(h, f) > d.range) return walk(h, f.x, f.y, d.speed);
    if (!far && f.by < 0 && h.holding < d.hold && !YOKAI[f.id].fly) {
      f.by = i;
      h.holding++;
    }
    if (h.cool > 0) return;
    h.cool = d.cool;
    const a = this.aura;
    const boost = a && a !== h && a.hp > 0 && gap(a, h) <= 3000 ? (HEROES[a.id].aura ?? 0) : 0;
    let n = Math.floor((h.dmg * (100 + boost)) / 100);
    if (d.role === 'heal') n = Math.ceil(n / 2);
    if (d.crit && this.roll(100) < d.crit) n *= 2;
    if (far) this.events.push({ k: 'shot', kind: d.splash ? 'orb' : d.slow ? 'venom' : 'stone', x0: h.x, y0: h.y - 400, x1: f.x, y1: f.y });
    if (d.slow) f.slow = Math.max(f.slow, d.slow);
    if (d.splash) for (const o of this.foes) if (o !== f && gap(o, f) <= d.splash) this.hurt(o, Math.floor(n / 2));
    this.hurt(f, n);
  }

  private foeTurn(f: Foe): void {
    const d = YOKAI[f.id];
    if (f.cool > 0) f.cool--;
    if (f.slow > 0) f.slow--;
    if (f.stun > 0) {
      f.stun--;
      return;
    }
    const h = f.by >= 0 ? this.heroes[f.by] : null;
    if (h && h.hp > 0) {
      if (f.cool > 0) return;
      f.cool = d.cool;
      h.hp = Math.max(0, h.hp - f.dmg);
      this.events.push({ k: 'hit', x: h.x, y: h.y, n: f.dmg, foe: false });
      if (h.hp === 0) this.events.push({ k: 'die', x: h.x, y: h.y, foe: false });
      return;
    }
    let speed = d.speed;
    if (f.slow > 0 || this.slows.some((s) => gap(s, f) <= 2200)) speed = Math.floor((speed * 60) / 100);
    if (d.fly) {
      if (gap(f, this.hall) <= 1500) this.hitHall(f, d);
      else walk(f, this.hall.x, this.hall.y, speed);
      return;
    }
    const tx = f.cx * TILE + TILE / 2;
    const ty = f.cy * TILE + TILE / 2;
    const here = this.idx(f.cx, f.cy);
    if (f.x !== tx || f.y !== ty) {
      if (this.cost[here] === 30) speed = Math.floor((speed * 55) / 100);
      return walk(f, tx, ty, speed);
    }
    if (this.snares.delete(here)) {
      f.stun = d.boss ? 20 : 45;
      this.events.push({ k: 'snare', x: f.x, y: f.y });
      this.hurt(f, 15 + this.o.level * 2);
      return;
    }
    let best = -1;
    let bd = 1e9;
    for (let k = 0; k < 4; k++) {
      // 요괴마다 살피는 차례가 달라 한 줄로만 오지 않는다
      const [dx, dy] = DIRS[(k + f.n) % 4];
      const j = this.idx(f.cx + dx, f.cy + dy);
      if (j < 0 || this.dist[j] >= bd) continue;
      bd = this.dist[j];
      best = j;
    }
    if (best < 0) return;
    if (this.hallCell[best]) return this.hitHall(f, d);
    const c = this.cellOf(best);
    const hp = this.walls.get(best);
    if (hp !== undefined) {
      if (f.cool > 0) return;
      f.cool = d.cool;
      this.events.push({ k: 'wall', x: c.x * TILE + TILE / 2, y: c.y * TILE + TILE / 2 });
      if (hp > f.dmg) this.walls.set(best, hp - f.dmg);
      else {
        this.walls.delete(best);
        this.cost[best] = 10;
        this.flow();
      }
      return;
    }
    f.cx = c.x;
    f.cy = c.y;
    walk(f, c.x * TILE + TILE / 2, c.y * TILE + TILE / 2, speed);
  }

  private hitHall(f: Foe, d: YokaiDef): void {
    if (f.cool > 0) return;
    f.cool = d.cool;
    this.hall.hp = Math.max(0, this.hall.hp - f.dmg);
    this.events.push({ k: 'hall', n: f.dmg });
  }
}

type P = { x: number; y: number };
const gap = (a: P, b: P) => Math.floor(Math.sqrt((a.x - b.x) * (a.x - b.x) + (a.y - b.y) * (a.y - b.y)));
function walk(u: P, x: number, y: number, speed: number): void {
  const d = gap(u, { x, y });
  if (d <= speed) {
    u.x = x;
    u.y = y;
    return;
  }
  u.x += Math.trunc(((x - u.x) * speed) / d);
  u.y += Math.trunc(((y - u.y) * speed) / d);
}

/** 끝까지 돌린 결과 (hall · hallMax = 남은 회관의 힘) */
export function runSiege(o: SiegeSetup): { win: boolean; hall: number; hallMax: number; ticks: number; down: number } {
  const s = new Siege(o);
  while (!s.done) s.step();
  return { win: s.win, hall: s.hall.hp, hallMax: s.hall.max, ticks: s.t, down: s.heroes.filter((h) => h.hp <= 0).length };
}
