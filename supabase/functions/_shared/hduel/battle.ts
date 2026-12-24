/**
 * 엘리멘탈 듀얼 전투: 정수 · 고정 틱(1초 20틱) 자동 전투. 같은 판 · 같은 씨앗이면 어느 기기에서나 같은 결과다.
 * 화면은 step() 을 한 틱씩 불러 그리고(events), 서버는 끝까지 돌려 승패만 쓴다. Math.pow · sin · 실수 난수는 쓰지 않는다.
 * 한 편은 3줄 × 3칸. 칸 번호 = 줄 × 3 + 열, 열 0 = 뒷줄 … 2 = 앞줄(상대와 가까운 쪽). 가로 자리 x: 한 칸 100, 내 편 50 … 250, 상대 550 … 350.
 */
import { K, PAIR, ROLE, UNIT, edge, starMul, type Elem, type UnitDef } from './data.ts';
import { Rng } from './rng.ts';

export interface Cell { u: string; s: number }
export type Board = (Cell | null)[];
export interface SideSetup { board: Board; boost: string | null; boostElem: Elem | null; hearts: number }
export interface Dot { dps: number; t: number; poison: boolean; by: number }
export interface BU {
  id: number; side: number; cell: number; def: UnitDef; star: number; ranged: boolean;
  maxHp: number; hp: number; atk: number; x: number; row: number; cd: number; interval: number; gauge: number;
  stun: number; slowT: number; slowPct: number; shield: number; dots: Dot[]; dead: boolean;
  hop: number; hopTo: number; revived: boolean; dealt: number; atkUp: number; moving: boolean;
}
/** 화면용 사건. k: hit 맞음 · heal 회복 · shield 보호막 · skill 기술 · atk 기본 공격 · die 쓰러짐 · rise 다시 일어남 · hop 줄 바꿈 · stun 기절 */
export interface Ev { k: string; a: number; b?: number; n?: number; x?: string }
export interface BattleResult { winner: number; ticks: number; dealt: number[][]; left: number[]; kills: number[] }

const fl = Math.floor;
/** 같은 줄(가로)에 같은 원소 유닛이 또 있나 */
export const rowMate = (b: Board, c: number): boolean => {
  const me = b[c];
  if (!me) return false;
  const r = fl(c / 3) * 3;
  for (let i = r; i < r + 3; i++) if (i !== c && b[i] && UNIT[b[i]!.u].elem === UNIT[me.u].elem) return true;
  return false;
};
const pct = (v: number, p: number) => fl((v * p) / 100);

export class Battle {
  units: BU[] = [];
  tick = 0;
  done = false;
  winner = -1;
  events: Ev[] = [];
  kills = [0, 0];
  private rng: Rng;
  private pair: Record<string, boolean>[] = [{}, {}];
  private boost: (string | null)[];

  /** 지휘(응원)를 쓰는 틱, 편마다. −1 = 안 씀. 화면은 command() 로 정하고, 다시 돌릴 때는 처음부터 넣는다 */
  cmd: [number, number];

  constructor(sides: [SideSetup, SideSetup], seed: number, cmd: [number, number] = [-1, -1]) {
    this.rng = new Rng(seed);
    this.cmd = [cmd[0], cmd[1]];
    this.boost = [sides[0].boost, sides[1].boost];
    for (let s = 0; s < 2; s++) {
      const b = sides[s].board;
      const have = new Set(b.filter((c) => c).map((c) => c!.u));
      for (const e of Object.keys(PAIR) as Elem[]) this.pair[s][e] = have.has(PAIR[e][0]) && have.has(PAIR[e][1]);
    }
    for (let s = 0; s < 2; s++) {
      const set = sides[s];
      for (let c = 0; c < K.cells; c++) {
        const cell = set.board[c];
        if (!cell) continue;
        const def = UNIT[cell.u];
        const role = ROLE[def.role];
        const col = c % 3;
        let hp = role.hp * starMul(cell.s);
        let atk = role.atk * starMul(cell.s);
        if (this.pair[s].nature) hp = pct(hp, 120);
        if (set.boost === 'front' && col === 2) hp = pct(hp, 130);
        if (set.boost === 'back' && col === 0) atk = pct(atk, 125);
        if (set.boost === 'elem' && set.boostElem === def.elem) atk = pct(atk, 125);
        if (set.boost === 'last' && set.hearts === 1) { hp = pct(hp, 120); atk = pct(atk, 120); }
        // 칸 효과: 가운데 칸은 체력, 같은 줄에 같은 원소가 또 있으면 공격
        if (c === K.centerCell) hp = pct(hp, 100 + K.centerHp);
        if (rowMate(set.board, c)) atk = pct(atk, 100 + K.rowAtk);
        const u: BU = {
          id: this.units.length, side: s, cell: c, def, star: cell.s, ranged: role.ranged, maxHp: hp, hp, atk,
          x: s === 0 ? 50 + col * 100 : 550 - col * 100, row: fl(c / 3), cd: 6 + (c % 3) * 2, interval: role.cd,
          gauge: set.boost === 'first' ? 50 : 0, stun: 0, slowT: 0, slowPct: 0, shield: this.pair[s].light ? pct(hp, 15) : 0,
          dots: [], dead: false, hop: 0, hopTo: 0, revived: false, dealt: 0, atkUp: 0, moving: false,
        };
        this.units.push(u);
      }
    }
    this.check();
  }

  private foes(u: BU): BU[] { return this.units.filter((o) => o.side !== u.side && !o.dead); }
  private mates(u: BU): BU[] { return this.units.filter((o) => o.side === u.side && !o.dead); }
  private atkOf(u: BU): number {
    let up = u.atkUp;
    if (u.def.id === 'b_fallen') up += 100 - fl((Math.max(u.hp, 0) * 100) / u.maxHp);
    return pct(u.atk, 100 + up);
  }

  /** 피해. p = 공격력의 % */
  private hit(src: BU, tgt: BU, p: number, proc = true): void {
    if (tgt.dead) return;
    let dmg = pct(this.atkOf(src), p);
    const e = edge(src.def.elem, tgt.def.elem);
    let mod = e > 0 ? (this.boost[src.side] === 'affinity' ? K.affinityUp : K.edgeUp) : e < 0 ? -K.edgeDown : 0;
    if (this.pair[tgt.side].earth) mod -= 15;
    dmg = Math.max(1, pct(dmg, 100 + mod));
    this.hurt(tgt, dmg, src, e);
    tgt.gauge += this.boost[tgt.side] === 'haste' ? 13 : K.gaugeHurt;
    if (this.boost[src.side] === 'leech') this.heal(src, Math.max(1, pct(dmg, 10)), false);
    if (!proc) return;
    if (this.pair[src.side].fire) this.dot(tgt, Math.max(1, fl(pct(dmg, 30) / 3)), 60, false, src.id);
    if (this.pair[src.side].poison) this.dot(tgt, Math.max(1, pct(src.atk, 15)), 80, true, src.id);
    if (this.pair[src.side].lightning && this.rng.chance(20)) {
      const o = this.foes(src).filter((x) => x.id !== tgt.id).sort((a, b) => Math.abs(a.row - tgt.row) - Math.abs(b.row - tgt.row) || Math.abs(a.x - tgt.x) - Math.abs(b.x - tgt.x) || a.id - b.id)[0];
      if (o) this.hit(src, o, fl(p / 2), false);
    }
  }
  private hurt(tgt: BU, dmg: number, src: BU | null, e = 0): void {
    if (src) src.dealt += dmg;
    let d = dmg;
    if (tgt.shield > 0) { const s = Math.min(tgt.shield, d); tgt.shield -= s; d -= s; }
    tgt.hp -= d;
    this.events.push({ k: 'hit', a: tgt.id, b: src ? src.id : -1, n: dmg, x: e > 0 ? 'up' : e < 0 ? 'down' : '' });
    if (tgt.hp <= 0 && src && (tgt as BU & { by?: number }).by === undefined) (tgt as BU & { by?: number }).by = src.side;
  }
  private heal(tgt: BU, n: number, show = true): void {
    if (tgt.dead || tgt.hp <= 0) return;
    const v = tgt.dots.some((d) => d.poison) ? fl(n / 2) : n;
    const got = Math.min(tgt.maxHp - tgt.hp, v);
    if (got <= 0) return;
    tgt.hp += got;
    if (show) this.events.push({ k: 'heal', a: tgt.id, n: got });
  }
  private shield(tgt: BU, n: number): void {
    tgt.shield = Math.max(tgt.shield, n);
    this.events.push({ k: 'shield', a: tgt.id, n });
  }
  private dot(tgt: BU, dps: number, t: number, poison: boolean, by: number): void {
    if (tgt.dots.length >= 6) tgt.dots.shift();
    tgt.dots.push({ dps, t, poison, by });
  }
  private stunU(tgt: BU, t: number): void {
    if (tgt.dead) return;
    tgt.stun = Math.max(tgt.stun, t);
    this.events.push({ k: 'stun', a: tgt.id, n: t });
  }
  private slow(tgt: BU, p: number, t: number): void { tgt.slowPct = Math.max(tgt.slowPct, p); tgt.slowT = Math.max(tgt.slowT, t); }

  private skill(u: BU, tgt: BU): void {
    const aw = u.star >= K.maxStar;
    const foes = this.foes(u);
    const mates = this.mates(u);
    const row = foes.filter((f) => f.row === tgt.row);
    const near = (r: number) => foes.filter((f) => Math.abs(f.row - u.row) <= 1 && Math.abs(f.x - u.x) <= r);
    const weakest = mates.slice().sort((a, b) => a.hp * b.maxHp - b.hp * a.maxHp || a.id - b.id)[0];
    const m = (p: number) => (aw && u.def.kind === 'boss' ? pct(p, 150) : p);
    this.events.push({ k: 'skill', a: u.id, b: tgt.id, x: aw ? u.def.awaken : u.def.skill });
    switch (u.def.id) {
      case 'k_fire':
        if (aw) for (const f of row) { this.hit(u, f, 280); this.dot(f, pct(this.atkOf(u), 30), 60, false, u.id); }
        else this.hit(u, tgt, 260);
        break;
      case 'k_water':
        if (aw) { for (const a of mates) this.heal(a, pct(a.maxHp, 15)); for (const f of foes) this.hit(u, f, 150); }
        else if (weakest) this.heal(weakest, pct(weakest.maxHp, 12) + pct(this.atkOf(u), 300));
        break;
      case 'k_wind':
        if (aw) for (const f of foes) this.hit(u, f, 200);
        else for (let i = 0; i < 4; i++) this.hit(u, tgt, 65);
        break;
      case 'k_earth':
        for (const f of aw ? foes : near(130)) { this.hit(u, f, aw ? 160 : 110); this.stunU(f, 30); }
        break;
      case 'k_lightning':
        if (aw) for (const f of foes) this.hit(u, f, 230);
        else for (const f of foes.slice().sort((a, b) => Math.abs(a.row - tgt.row) - Math.abs(b.row - tgt.row) || Math.abs(a.x - tgt.x) - Math.abs(b.x - tgt.x) || a.id - b.id).slice(0, 3)) this.hit(u, f, 150);
        break;
      case 'k_nature':
        for (const f of aw ? foes : [tgt]) { this.hit(u, f, aw ? 160 : 210); this.stunU(f, 40); }
        break;
      case 'k_poison':
        for (const f of aw ? foes : row) for (let i = 0; i < (aw ? 4 : 3); i++) this.dot(f, Math.max(1, pct(this.atkOf(u), 22)), 80, true, u.id);
        this.hit(u, tgt, 80);
        break;
      case 'k_gravity':
        for (const f of aw ? foes : row) { this.hit(u, f, aw ? 200 : 100); this.slow(f, aw ? 50 : 40, 80); if (aw) this.stunU(f, 20); }
        break;
      case 'k_light': {
        const fallen = this.units.filter((o) => o.side === u.side && o.dead && !o.revived).sort((a, b) => b.maxHp - a.maxHp || a.id - b.id)[0];
        if (aw && fallen) { fallen.dead = false; fallen.revived = true; fallen.hp = fl(fallen.maxHp / 2); fallen.stun = 0; fallen.dots = []; fallen.gauge = 0; this.events.push({ k: 'rise', a: fallen.id }); }
        else if (aw) for (const a of mates) this.shield(a, pct(a.maxHp, 20));
        else if (weakest) this.shield(weakest, pct(weakest.maxHp, 35) + pct(this.atkOf(u), 300));
        break;
      }
      case 'k_dark':
        for (const f of aw ? foes : [tgt]) this.hit(u, f, f.hp * 100 < f.maxHp * 40 ? 420 : 210);
        break;
      case 'b_slime': this.hit(u, tgt, m(180)); break;
      case 'b_treant':
        this.heal(u, pct(u.maxHp, aw ? 30 : 20));
        for (const f of near(130)) this.stunU(f, 30);
        break;
      case 'b_serpent':
        for (const f of row) { this.hit(u, f, m(80)); for (let i = 0; i < 2; i++) this.dot(f, Math.max(1, pct(this.atkOf(u), m(20))), 80, true, u.id); }
        break;
      case 'b_sphinx': for (const f of row) this.hit(u, f, m(190)); break;
      case 'b_dragon':
        for (const f of row.slice().sort((a, b) => Math.abs(a.x - u.x) - Math.abs(b.x - u.x) || a.id - b.id).slice(0, 2)) { this.hit(u, f, m(130)); this.stunU(f, 30); }
        break;
      case 'b_fallen': this.hit(u, tgt, m(250)); break;
      case 'b_tower': for (const f of near(140)) { this.hit(u, f, m(120)); this.stunU(f, 30); } break;
      case 'b_giant': for (const f of foes) this.hit(u, f, m(110)); break;
      case 'b_guardian': for (const a of mates) this.shield(a, pct(a.maxHp, aw ? 18 : 12)); break;
      case 'b_sky': {
        const back = foes.slice().sort((a, b) => (u.side === 0 ? b.x - a.x : a.x - b.x) || a.id - b.id)[0];
        if (back) { back.x = back.side === 0 ? 250 : 350; this.hit(u, back, m(150)); this.stunU(back, 40); this.events.push({ k: 'pull', a: back.id }); }
        break;
      }
    }
  }

  /** 한 틱. 이번 틱의 사건은 events 에 (부르는 쪽이 비운다) */
  step(): void {
    if (this.done) return;
    this.tick++;
    const t = this.tick;
    for (let s = 0; s < 2; s++) if (this.cmd[s] === t) {
      for (const u of this.units) if (u.side === s && !u.dead && u.hp > 0) { this.heal(u, pct(u.maxHp, K.cmdHeal), false); u.gauge += K.cmdGauge; }
      this.events.push({ k: 'cmd', a: s });
    }
    const order = this.units.filter((u) => !u.dead);
    if (t % 2 === 0) order.reverse(); // 먼저 움직이는 편을 틱마다 바꾼다
    // 5초마다: 물의 짝
    if (t % 100 === 0) for (let s = 0; s < 2; s++) if (this.pair[s].water) {
      const w = this.units.filter((o) => o.side === s && !o.dead && o.hp > 0).sort((a, b) => a.hp * b.maxHp - b.hp * a.maxHp || a.id - b.id)[0];
      if (w) this.heal(w, pct(w.maxHp, 8));
    }
    for (const u of order) {
      if (u.dead) continue;
      u.moving = false;
      if (t % K.tps === 0 && u.dots.length) {
        let sum = 0;
        for (const d of u.dots) sum += d.dps;
        const by = this.units[u.dots[u.dots.length - 1].by];
        this.hurt(u, sum, by ?? null);
      }
      for (const d of u.dots) d.t--;
      if (u.dots.length && u.dots[0].t <= 0) u.dots = u.dots.filter((d) => d.t > 0);
      if (u.slowT > 0 && --u.slowT === 0) u.slowPct = 0;
      if (u.cd > 0) u.cd--;
      if (u.hp <= 0) continue; // 이번 틱에 쓰러진다
      if (u.stun > 0) { u.stun--; continue; }
      if (u.hop > 0) { if (--u.hop === 0) u.row = u.hopTo; continue; }
      const foes = this.foes(u);
      if (!foes.length) continue;
      let tgt = foes.filter((f) => f.row === u.row).sort((a, b) => Math.abs(a.x - u.x) - Math.abs(b.x - u.x) || a.id - b.id)[0];
      if (!tgt) {
        const far = foes.slice().sort((a, b) => Math.abs(a.row - u.row) - Math.abs(b.row - u.row) || a.row - b.row || Math.abs(a.x - u.x) - Math.abs(b.x - u.x) || a.id - b.id)[0];
        if (u.ranged) tgt = far;
        else { u.hop = K.hopTicks; u.hopTo = far.row; this.events.push({ k: 'hop', a: u.id, n: far.row }); continue; }
      }
      const slow = u.slowPct + (this.pair[1 - u.side].gravity ? 15 : 0);
      if (!u.ranged) {
        const dist = Math.abs(tgt.x - u.x);
        if (dist > K.meleeRange) {
          const sp = Math.max(1, pct(K.speed, 100 - slow));
          const stepX = Math.min(sp, dist - K.meleeRange);
          u.x += tgt.x > u.x ? stepX : -stepX;
          u.moving = true;
          continue;
        }
      }
      if (u.cd > 0) continue;
      const speed = Math.max(30, 100 + (this.pair[u.side].wind ? 20 : 0) - slow);
      u.cd = Math.max(4, fl((u.interval * 100) / speed));
      if (u.gauge >= 100) { u.gauge = 0; this.skill(u, tgt); }
      else {
        this.events.push({ k: 'atk', a: u.id, b: tgt.id });
        this.hit(u, tgt, 100);
        u.gauge += this.boost[u.side] === 'haste' ? 26 : K.gaugeHit;
      }
    }
    // 쓰러짐은 틱 끝에 한꺼번에 (같은 틱에 서로 쓰러뜨릴 수 있다)
    for (const u of this.units) {
      if (u.dead || u.hp > 0) continue;
      const by = (u as BU & { by?: number }).by;
      (u as BU & { by?: number }).by = undefined;
      if (u.def.id === 'b_slime' && !u.revived) {
        u.revived = true; u.hp = pct(u.maxHp, u.star >= K.maxStar ? 50 : 30); u.dots = []; u.stun = 0;
        this.events.push({ k: 'rise', a: u.id });
        continue;
      }
      u.dead = true; u.hp = 0; u.dots = []; u.shield = 0;
      this.events.push({ k: 'die', a: u.id });
      const killer = by === undefined ? 1 - u.side : by;
      if (killer !== u.side) {
        this.kills[killer]++;
        if (this.pair[killer].dark) for (const o of this.units) if (o.side === killer && !o.dead) o.atkUp += 10;
      }
    }
    this.check();
  }

  private check(): void {
    const n = [0, 0];
    const hp = [0, 0];
    for (const u of this.units) if (!u.dead) { n[u.side]++; hp[u.side] += u.hp; }
    if (n[0] === 0 || n[1] === 0) { this.done = true; this.winner = n[0] > 0 ? 0 : n[1] > 0 ? 1 : -1; return; }
    if (this.tick >= K.battleTicks) {
      this.done = true;
      this.winner = n[0] !== n[1] ? (n[0] > n[1] ? 0 : 1) : hp[0] !== hp[1] ? (hp[0] > hp[1] ? 0 : 1) : -1;
    }
  }

  result(): BattleResult {
    const dealt: number[][] = [new Array(K.cells).fill(0), new Array(K.cells).fill(0)];
    const left = [0, 0];
    for (const u of this.units) { dealt[u.side][u.cell] += u.dealt; if (!u.dead) left[u.side]++; }
    return { winner: this.winner, ticks: this.tick, dealt, left, kills: this.kills.slice() };
  }
  /** 화면: 지금 지휘를 쓴다 (다음 틱에 든다). 이미 썼거나 끝났으면 false */
  command(side: number): boolean {
    if (this.done || this.cmd[side] >= 0) return false;
    this.cmd[side] = this.tick + 1;
    return true;
  }
  run(): BattleResult {
    while (!this.done) { this.step(); this.events.length = 0; }
    return this.result();
  }
}
