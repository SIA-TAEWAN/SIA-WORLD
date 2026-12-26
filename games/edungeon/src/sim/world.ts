/**
 * 전투 한 판 (그리기 · 소리와 떨어진 순수 계산). 화면(gfx/)은 여기 값을 그리고 events 를 연출로 바꾼다.
 * scripts/bot.ts 와 tests/ 는 화면 없이 이것만 돌린다. 1/60초씩 step() 한다.
 */
import { BASE, DIFFS, ELITE, K, KNIGHTS, MOB, REGIONS, curve, elemMul, mobAtkRamp, mobHpRamp, type BossMove, type Elem, type Role, type Sex } from '../../../../supabase/functions/_shared/edungeon/data.ts';
import { KINDS, type Arm } from '../../../../supabase/functions/_shared/edungeon/gear.ts';
import { floorOf, sexOf, skillNow, statsOf, type EdState, type Run, type SkillNow, type Stats } from '../../../../supabase/functions/_shared/edungeon/rules.ts';
import { goalOf, type Floor } from '../../../../supabase/functions/_shared/edungeon/floor.ts';

export const DT = 1 / 60;
export interface Input {
  mx: number; mz: number; attack: boolean;
  /** 이번에 누른 것 (step 이 읽고 지운다) */
  skill: number; potion: boolean;
  /** PC 마우스가 가리키는 바닥 (없으면 자동 조준) */
  aim: { x: number; z: number } | null;
}
export type Ev =
  | { t: 'swing'; n: number; x: number; z: number; dir: number; r: number; full: boolean; /** 멀리 쏘는 공격 */ far?: boolean }
  | { t: 'hit'; x: number; z: number; dmg: number; crit: boolean; kind: 'good' | 'bad' | 'plain' | 'dot' }
  | { t: 'kill'; x: number; z: number; mob: Mob }
  | { t: 'hurt'; dmg: number } | { t: 'heal'; v: number } | { t: 'shake'; v: number }
  | { t: 'skill'; i: number; x: number; z: number; dir: number; r: number }
  | { t: 'zap'; x: number; z: number; tx: number; tz: number }
  | { t: 'boom'; x: number; z: number; r: number; elem: Elem }
  | { t: 'drop'; loot: Loot } | { t: 'pick'; loot: Loot } | { t: 'potion' } | { t: 'step' }
  | { t: 'boss' } | { t: 'phase' } | { t: 'aggro' } | { t: 'shoot'; x: number; z: number } | { t: 'nomana' } | { t: 'locked' } | { t: 'revive' } | { t: 'end'; won: boolean };

export interface Mob {
  id: number; role: Role; trait: number; x: number; z: number; r: number; dir: number; hp: number; max: number; atk: number; speed: number; scale: number;
  st: 'idle' | 'move' | 'wind' | 'rest' | 'fuse' | 'stun'; t: number; kx: number; kz: number; flash: number; walk: number;
  /** 원소 상태가 남은 시간 · 다음 지속 피해까지 */ stat: number; tick: number; dead: boolean; pulse: number; room: number; summoned: boolean; cd: number;
  /** 보스: 지금 하는 큰 공격과 그 준비 시간 (몸짓을 고르는 데 쓴다) */ mv?: BossMove | null; mvLen?: number;
}
export interface Shot { x: number; z: number; vx: number; vz: number; r: number; life: number; dmg: number; mine: boolean; hit: Set<number> | null;
  /** 기본 공격(마력을 채운다) · 남은 꿰뚫기 · 터지는 넓이 · 적을 쫓아간다 · 화살 모양 */ basic?: boolean; pierce?: number; boom?: number; home?: boolean; arrow?: boolean }
export interface Zone { x: number; z: number; r: number; t: number; every: number; next: number; dmg: number; pull: boolean; follow: boolean; kind: 'skill' | 'trail' | 'meteor'; /** 운석의 메아리 */ small?: boolean }
/** 바닥의 빨간 예고 */
export interface Tell { shape: 'circle' | 'beam' | 'ring' | 'cone'; x: number; z: number; r: number; dir: number; w: number; t: number; max: number; dmg: number; hurtMobs: boolean; from: number }
export interface Loot { x: number; z: number; kind: 'gold' | 'item' | 'orb' | 'gem'; mob: number; g: number; v: number; t: number; gone: boolean; want: boolean; /** 세트 조각 */ set?: boolean; /** 손가락으로 골랐다: 멀리서도 끌려온다 */ tap?: boolean }
export interface Hero {
  x: number; z: number; dir: number; hp: number; mp: number; vx: number; vz: number; walk: number; moving: boolean;
  /** 0 쉼 · 1~3 몇 타째 */ combo: number; atkT: number; atkLen: number; struck: boolean; chain: number; queued: boolean;
  cds: number[]; cast: number; castI: number; dash: { t: number; vx: number; vz: number; hit: Set<number>; sk: SkillNow; n: number; /** 구르기: 부딪쳐도 때리지 않는다 */ soft?: boolean } | null;
  shield: number; shieldT: number; hurtT: number; rage: number; haste: number; dead: boolean;
  /** 남은 시간: 질풍(공격 속도) · 사냥꾼 세트(공격력) · 가시가 다시 솟을 때까지 */ gust: number; hunt: number; thornCd: number; /** 정전기가 다시 터질 때까지 */ volt: number; /** 불사조로 일어날 수 있다 */ egg: boolean;
}

/** 공격 판정이 나는 때 (누른 뒤 0.1초 안) · 한 번 휘두르는 시간 */
export const STRIKE = 0.07;
const SWING = [0.3, 0.3, 0.44];
const COMBO_M = [1, 1.1, 1.6];
const hyp = Math.hypot;

/** 화면 없이도 쓰는 던전 (마을은 몬스터 없는 층) */
export interface Setup { st: EdState; run: Run | null; town?: Floor; rnd?: () => number; /** 이 등급부터 저절로 줍는다 */ autoPick?: number }

export class World {
  readonly floor: Floor; readonly run: Run | null; readonly stats: Stats; readonly skills: SkillNow[]; readonly elem: Elem; readonly sex: Sex; readonly arm: Arm; /** 멀리서 쏘는 직업 */ readonly far: boolean; readonly foe: Elem;
  readonly hero: Hero; mobs: Mob[] = []; shots: Shot[] = []; zones: Zone[] = []; tells: Tell[] = []; loot: Loot[] = [];
  events: Ev[] = [];
  /** 싸운 시간(초). 멈춤은 세지 않는다 */ time = 0; stop = 0; pots: number; potCd = 0; done: 'won' | 'lost' | null = null; endT = 0;
  kills: number[] = []; picks: number[] = []; gold = 0; boss: Mob | null = null; bossSeen = false; phase = 0; moveI = 0; weak = 0; callN = 0;
  private flow: Int16Array; private way: Int16Array | null = null; private flowT = 0; private rnd: () => number; private lv: number; private byCell = new Map<number, Mob[]>(); private autoPick: number; private stepAcc = 0; private drink = 0;

  constructor(o: Setup) {
    this.run = o.run; this.floor = o.town ?? floorOf(o.run!); this.rnd = o.rnd ?? Math.random; this.autoPick = o.autoPick ?? 0;
    this.stats = statsOf(o.st); this.skills = [0, 1, 2, 3].map((i) => skillNow(o.st, i, this.stats.area)); this.elem = o.st.knight; this.sex = sexOf(o.st); this.arm = KINDS.weapon[this.stats.arm].arm!; this.far = !!this.arm.n;
    this.foe = o.run ? REGIONS[o.run.region].elem : 'fire'; this.lv = o.run?.lv ?? 1; this.pots = K.potions + (this.stats.uniq.belt2 ? 1 : 0);
    const f = this.floor;
    this.hero = { x: f.start.x, z: f.start.z, dir: Math.PI, hp: this.stats.hp, mp: K.maxMp * 0.6, vx: 0, vz: 0, walk: 0, moving: false, combo: 0, atkT: 0, atkLen: 0, struck: true, chain: 0, queued: false, cds: [0, 0, 0, 0], cast: 0, castI: 0, dash: null, shield: 0, shieldT: 0, hurtT: 0, rage: 0, haste: 0, dead: false, gust: 0, hunt: 0, thornCd: 0, volt: 0, egg: this.stats.key === 'phoenix' };
    this.flow = new Int16Array(f.w * f.h);
    f.mobs.forEach((m, i) => this.mobs.push(this.mob(i, m.role, m.trait, m.x, m.z, m.room, false)));
    this.boss = this.mobs.find((m) => m.role === 'boss') ?? null;
  }
  private mob(id: number, role: Role, trait: number, x: number, z: number, room: number, summoned: boolean): Mob {
    const b = MOB[role], d = this.run?.mode === 'abyss' ? { hp: 1 + (this.run.floor - 1) * 0.012, atk: 1 + (this.run.floor - 1) * 0.008 } : DIFFS[this.run?.diff ?? 0];
    const c = curve(this.lv), scale = trait ? ELITE.scale : 1;
    const hp = BASE.mobHp * mobHpRamp(this.lv) * c * b.hp * d.hp * (trait ? ELITE.hp * (trait === 2 ? 1.6 : 1) : 1);
    return { id, role, trait, x, z, r: b.r * scale, dir: this.rnd() * 6.28, hp, max: hp, atk: BASE.mobAtk * mobAtkRamp(this.lv) * c * b.atk * d.atk * (trait ? ELITE.atk : 1), speed: b.speed * (trait === 1 ? 1.45 : 1) * (0.92 + this.rnd() * 0.16), scale, st: 'idle', t: 0, kx: 0, kz: 0, flash: 0, walk: this.rnd() * 6, stat: 0, tick: 0, dead: false, pulse: 3, room, summoned, cd: this.rnd() * 1.5 };
  }

  // ── 지형 ──
  open(x: number, z: number): boolean { const f = this.floor; return this.floor.cells[(z | 0) * f.w + (x | 0)] === 1; }
  private free(x: number, z: number, r: number): boolean { return this.open(x - r, z - r) && this.open(x + r, z - r) && this.open(x - r, z + r) && this.open(x + r, z + r); }
  /** 벽에 미끄러지며 움직인다 */
  private slide(o: { x: number; z: number }, dx: number, dz: number, r: number): void {
    r = Math.min(r, 0.6);
    if (this.free(o.x + dx, o.z, r)) o.x += dx;
    if (this.free(o.x, o.z + dz, r)) o.z += dz;
  }
  /** 기사까지의 걸음 수 지도 (모퉁이를 돌아 쫓아오게) */
  private buildFlow(): void {
    const { w, h, cells } = this.floor, q: number[] = [], f = this.flow;
    f.fill(-1);
    const s = (this.hero.z | 0) * w + (this.hero.x | 0);
    f[s] = 0; q.push(s);
    for (let i = 0; i < q.length; i++) {
      const c = q[i], d = f[c] + 1;
      if (d > 34) break;
      for (const n of [c - 1, c + 1, c - w, c + w]) if (n >= 0 && n < w * h && cells[n] && f[n] < 0) { f[n] = d; q.push(n); }
    }
  }
  sees(m: { x: number; z: number }): boolean {
    const h = this.hero, d = hyp(h.x - m.x, h.z - m.z), n = Math.ceil(d * 2);
    for (let i = 1; i < n; i++) if (!this.open(m.x + ((h.x - m.x) * i) / n, m.z + ((h.z - m.z) * i) / n)) return false;
    return true;
  }
  /** 기사 쪽으로 갈 방향 */
  private toward(m: Mob): [number, number] {
    const h = this.hero, d = hyp(h.x - m.x, h.z - m.z) || 1;
    if (d < 4 || this.sees(m)) return [(h.x - m.x) / d, (h.z - m.z) / d];
    const { w } = this.floor, c = (m.z | 0) * w + (m.x | 0);
    let best = c, bd = this.flow[c] < 0 ? 999 : this.flow[c];
    for (const n of [c - 1, c + 1, c - w, c + w, c - w - 1, c - w + 1, c + w - 1, c + w + 1]) if (this.flow[n] >= 0 && this.flow[n] < bd) { bd = this.flow[n]; best = n; }
    const tx = (best % w) + 0.5 - m.x, tz = ((best / w) | 0) + 0.5 - m.z, l = hyp(tx, tz) || 1;
    return [tx / l, tz / l];
  }

  /** 길 안내: 목표(정예 · 보스)까지 가는 길에서 지금 갈 방향. 가까우면 null */
  guide(): number | null {
    const g = this.mobs.find((m) => m.id === goalOf(this.floor) && !m.summoned), { w, h, cells } = this.floor, me = this.hero; if (!g || !this.run) return null;
    if (!this.way) {
      const f = (this.way = new Int16Array(w * h).fill(-1)), s = (g.z | 0) * w + (g.x | 0), q = [s]; f[s] = 0;
      for (let i = 0; i < q.length; i++) for (const n of [q[i] - 1, q[i] + 1, q[i] - w, q[i] + w]) if (n >= 0 && n < w * h && cells[n] === 1 && f[n] < 0) { f[n] = f[q[i]] + 1; q.push(n); }
    }
    let c = (me.z | 0) * w + (me.x | 0); if (this.way[c] < 9) return null;
    for (let i = 0; i < 6; i++) { let b = c; for (const n of [c - 1, c + 1, c - w, c + w]) if (this.way[n] >= 0 && this.way[n] < this.way[b]) b = n; c = b; }
    return Math.atan2((c % w) + 0.5 - me.x, ((c / w) | 0) + 0.5 - me.z);
  }

  // ── 한 걸음 ──
  step(inp: Input): void {
    if (this.stop > 0) { this.stop -= DT; if (inp.attack) this.hero.queued = true; return; } // 맞는 순간의 멈춤
    if (this.done) this.endT += DT; else this.time += DT;
    if ((this.flowT -= DT) <= 0) { this.flowT = 0.25; this.buildFlow(); }
    this.byCell.clear();
    for (const m of this.mobs) if (!m.dead) { const k = ((m.z / 2) | 0) * 1000 + ((m.x / 2) | 0), l = this.byCell.get(k); if (l) l.push(m); else this.byCell.set(k, [m]); }
    this.stepHero(inp);
    this.stepMobs();
    this.stepShots();
    this.stepZones();
    this.stepTells();
    this.stepLoot();
    this.mobs = this.mobs.filter((m) => !m.dead);
    inp.skill = 0; inp.potion = false;
    if (!this.done && this.run?.mode === 'abyss' && this.time >= K.abyssSec) this.finish('lost');
  }
  private finish(how: 'won' | 'lost'): void { if (!this.done) { this.done = how; this.events.push({ t: 'end', won: how === 'won' }); } }

  // ── 기사 ──
  nearest(range: number, x = this.hero.x, z = this.hero.z): Mob | null {
    let best: Mob | null = null, bd = range;
    for (const m of this.mobs) { if (m.dead) continue; const d = hyp(m.x - x, m.z - z) - m.r; if (d < bd) { bd = d; best = m; } }
    return best;
  }
  /** 적이 가장 많이 모인 자리 */
  private crowd(range: number, r: number): { x: number; z: number } {
    const h = this.hero; let best = { x: h.x + Math.sin(h.dir) * 3, z: h.z + Math.cos(h.dir) * 3 }, bn = 0;
    for (const m of this.mobs) {
      if (m.dead || hyp(m.x - h.x, m.z - h.z) > range) continue;
      let n = m.role === 'boss' ? 5 : m.trait ? 3 : 0;
      for (const o of this.mobs) if (!o.dead && hyp(o.x - m.x, o.z - m.z) < r) n++;
      if (n > bn) { bn = n; best = { x: m.x, z: m.z }; }
    }
    return best;
  }
  private face(inp: Input, range: number): void {
    const h = this.hero;
    if (inp.aim) { h.dir = Math.atan2(inp.aim.x - h.x, inp.aim.z - h.z); return; }
    let m = this.nearest(range);
    if (m && this.far && !this.sees(m)) { // 멀리 쏠 때는 벽 뒤가 아니라 보이는 적부터
      let bd = range; for (const o of this.mobs) { const d = hyp(o.x - h.x, o.z - h.z) - o.r; if (!o.dead && d < bd && this.sees(o)) { bd = d; m = o; } }
    }
    if (m) h.dir = Math.atan2(m.x - h.x, m.z - h.z);
    else if (inp.mx || inp.mz) h.dir = Math.atan2(inp.mx, inp.mz);
  }
  private stepHero(inp: Input): void {
    const h = this.hero, s = this.stats;
    if (h.dead) return;
    for (let i = 1; i < 4; i++) h.cds[i] = Math.max(0, h.cds[i] - DT);
    this.potCd = Math.max(0, this.potCd - DT); h.hurtT = Math.max(0, h.hurtT - DT); h.rage = Math.max(0, h.rage - DT); h.haste = Math.max(0, h.haste - DT); h.gust = Math.max(0, h.gust - DT); h.hunt = Math.max(0, h.hunt - DT); h.thornCd = Math.max(0, h.thornCd - DT); h.volt = Math.max(0, h.volt - DT);
    if (s.key === 'static' && h.volt <= 0 && !this.done && this.nearest(2)) { h.volt = 3; this.burst(h.x, h.z, 2.8, 0.6 * s.atk, { stun: 0.8, push: 5 }); }
    if (h.shieldT > 0 && (h.shieldT -= DT) <= 0) h.shield = 0;
    h.mp = Math.min(K.maxMp, h.mp + 1.5 * DT);
    if (inp.potion && this.pots > 0 && this.potCd <= 0 && h.hp < s.hp && !this.done) {
      this.pots--; this.drink++; this.potCd = 1; this.heal(K.potionHeal * s.hp); if (s.uniq.belt) h.rage = 6;
      this.events.push({ t: 'potion' });
    }
    if (inp.skill && !this.done) this.castSkill(inp.skill, inp);

    let mx = inp.mx, mz = inp.mz; const l = hyp(mx, mz);
    if (l > 1) { mx /= l; mz /= l; }
    if (h.dash) {
      const d = h.dash, ox = h.x, oz = h.z;
      this.slide(h, d.vx * DT, d.vz * DT, 0.35);
      if (!d.soft) for (const m of this.mobs) if (!m.dead && !d.hit.has(m.id) && hyp(m.x - h.x, m.z - h.z) < d.sk.r + m.r) {
        d.hit.add(m.id);
        for (let k = 0; k < d.sk.hits && !m.dead; k++) this.strike(m, d.sk.m * s.atk, { skill: true, push: k ? 0 : 3 });
        if (d.hit.size === 1) this.freeze(0.04);
      }
      if (s.uniq.weapon && (d.n = (d.n + 1) % 5) === 0) this.zones.push({ x: ox, z: oz, r: 1.1, t: 3, every: 0.5, next: 0.2, dmg: 0.35 * s.atk, pull: false, follow: false, kind: 'trail' });
      if ((d.t -= DT) <= 0) h.dash = null;
      h.moving = false; h.vx = h.vz = 0;
      return;
    }
    // 공격: 누르고 있으면 이어진다. 때리는 중에 누르면 다음 타로 예약
    if (h.atkT > 0) {
      const was = h.atkLen - h.atkT;
      h.atkT -= DT;
      if (inp.attack) h.queued = true;
      if (!h.struck && was + DT >= STRIKE) { h.struck = true; this.swing(); }
      if (h.atkT <= 0) { h.chain = 0.35; if (h.queued && !this.done) this.beginAttack(inp); else h.combo = h.combo === 3 ? 0 : h.combo; }
    } else {
      h.chain -= DT;
      if (h.chain <= 0) h.combo = 0;
      if ((inp.attack || h.queued) && h.cast <= 0 && !this.done) this.beginAttack(inp);
    }
    if (h.cast > 0) h.cast -= DT;
    // 걷기: 휘두르는 동안에도 느리게 움직이고, 방향은 바로 바뀐다
    const slow = h.atkT > 0 ? (this.far ? 0.6 : 0.42) : h.cast > 0 ? 0.3 : 1, sp = s.speed * (h.haste > 0 ? 1.25 : 1) * slow;
    h.moving = l > 0.12 && !this.done;
    // 0 → 최고 속도까지 0.06초: 입력이 늦다는 느낌이 없게
    const k = 1 - Math.exp(-DT / 0.03);
    h.vx += ((h.moving ? mx * sp : 0) - h.vx) * k; h.vz += ((h.moving ? mz * sp : 0) - h.vz) * k;
    const ox = h.x, oz = h.z;
    this.slide(h, h.vx * DT, h.vz * DT, 0.35);
    const went = hyp(h.x - ox, h.z - oz);
    h.walk += went; // 걸음은 시간이 아니라 움직인 거리로 (발이 미끄러지지 않게)
    if ((this.stepAcc += went) > 1.15) { this.stepAcc = 0; this.events.push({ t: 'step' }); }
    if (h.moving && h.atkT <= 0 && h.cast <= 0) {
      const want = Math.atan2(mx, mz); let d = want - h.dir; d = Math.atan2(Math.sin(d), Math.cos(d));
      h.dir += d * (1 - Math.exp(-DT / 0.045));
    } else if (h.moving && h.atkT > 0 && !h.struck && !inp.aim && !this.nearest(3.4)) h.dir = Math.atan2(mx, mz);
  }
  private beginAttack(inp: Input): void {
    const h = this.hero;
    h.queued = false; h.combo = (h.combo % 3) + 1; h.atkLen = h.atkT = SWING[h.combo - 1] / (this.stats.aspd * (h.gust > 0 ? 1.3 : 1)); h.struck = false;
    this.face(inp, this.far ? this.skills[0].r * this.arm.r : 3.6);
  }
  private swing(): void {
    const h = this.hero, s = this.stats, sk = this.skills[0], A = this.arm, last = h.combo === 3, full = last && !!s.uniq.off, r = sk.r * A.r * (last ? 1.15 : 1);
    if (this.far) this.loose(last, full); else {
    const arc = Math.cos((A.arc * Math.PI) / 180);
    this.events.push({ t: 'swing', n: h.combo, x: h.x, z: h.z, dir: h.dir, r, full });
    let n = 0;
    for (const m of this.mobs) {
      const dx = m.x - h.x, dz = m.z - h.z, d = hyp(dx, dz);
      if (m.dead || d > r + m.r) continue;
      if (!full && d > 0.7 + m.r && (dx * Math.sin(h.dir) + dz * Math.cos(h.dir)) / d < arc) continue;
      n++; this.strike(m, sk.m * A.m * COMBO_M[h.combo - 1] * s.atk, { push: (last ? 7 : 1.6) * (A.push ?? 1) });
    }
    if (n) { h.mp = Math.min(K.maxMp, h.mp + (K.manaPerHit + (s.uniq.ring2 ? 3 : 0)) * (1 + s.mana / 100)); this.freeze(last ? 0.08 : 0.04); if (last) this.events.push({ t: 'shake', v: 0.18 }); }
    }
    if (last && s.sets[3] >= 4) { const big = s.sets[3] >= 6 ? 2 : 1; this.burst(h.x + Math.sin(h.dir) * 2, h.z + Math.cos(h.dir) * 2, 2.6 * Math.sqrt(big), 0.9 * big * s.atk); }
    if (last && (s.key === 'blades' || s.uniq.weapon2)) for (const a of [-0.28, 0, 0.28]) this.shots.push({ x: h.x, z: h.z, vx: Math.sin(h.dir + a) * 15, vz: Math.cos(h.dir + a) * 15, r: 0.5, life: 0.55, dmg: (s.key === 'blades' && s.uniq.weapon2 ? 1.2 : 0.7) * s.atk, mine: true, hit: new Set() });
  }
  /** 멀리 쏘는 기본 공격. 한 번 쏘는 피해를 화살 · 구슬 수로 나눈다 */
  private loose(last: boolean, full: boolean): void {
    const h = this.hero, s = this.stats, sk = this.skills[0], A = this.arm, n = (last ? A.n3 : A.n)!, bow = sk.shape === 'bow', v = bow ? 21 : A.home ? 11 : 13;
    const dmg = (sk.m * A.m * COMBO_M[h.combo - 1] * s.atk * (n > 1 ? 1.15 : 1)) / n;
    for (let q = 0; q < n; q++) {
      const a = h.dir + (q - (n - 1) / 2) * (A.home ? 0.42 : 0.15);
      this.shots.push({ x: h.x, z: h.z, vx: Math.sin(a) * v, vz: Math.cos(a) * v, r: (bow ? 0.3 : A.home ? 0.26 : 0.4) * (last && n === 1 ? 1.4 : 1), life: (sk.r * A.r) / v, dmg, mine: true, hit: new Set(), basic: true, pierce: A.pierce! + (last && bow && n === 1 ? 3 : 0), boom: A.boom ? A.boom * (last ? 1.5 : 1) : 0, home: A.home, arrow: bow });
    }
    this.events.push({ t: 'swing', n: h.combo, x: h.x, z: h.z, dir: h.dir, r: 1, full, far: true });
    if (full) this.burst(h.x, h.z, 2.8, sk.m * s.atk);
  }
  private freeze(t: number): void { this.stop = Math.max(this.stop, t); }
  private burst(x: number, z: number, r: number, dmg: number, o: { skill?: boolean; stun?: number; push?: number } = {}): number {
    this.events.push({ t: 'boom', x, z, r, elem: this.elem });
    let n = 0;
    for (const m of this.mobs) if (!m.dead && hyp(m.x - x, m.z - z) < r + m.r) { n++; this.strike(m, dmg, { skill: true, push: 4, ...o, fx: x, fz: z }); }
    return n;
  }
  canCast(i: number): 'ok' | 'cd' | 'mp' | 'lock' { return !this.skills[i].open ? 'lock' : this.hero.cds[i] > 0 ? 'cd' : this.hero.mp < this.skills[i].mp ? 'mp' : 'ok'; }
  /** 재사용 시간 (초) */
  cdOf(i: number): number { return this.skills[i].cd * (1 - this.stats.cdr / 100) * (i === 3 && this.stats.uniq.helm2 ? 0.75 : 1); }
  private castSkill(i: number, inp: Input): void {
    const h = this.hero, s = this.stats, k = i === 3 && s.sets[0] >= 6 ? { ...this.skills[i], m: this.skills[i].m * 1.6 } : this.skills[i], can = this.canCast(i);
    if (h.dash || h.cast > 0.12) return;
    if (can !== 'ok') { if (can === 'mp') this.events.push({ t: 'nomana' }); else if (can === 'lock') this.events.push({ t: 'locked' }); return; }
    h.mp -= k.mp; h.cds[i] = s.sets[5] >= 4 && this.rnd() < 0.2 ? 0.3 : this.cdOf(i);
    if (s.key === 'gust') h.gust = 4;
    if (s.uniq.off2) { h.shield = Math.max(h.shield, s.hp * 0.08); h.shieldT = Math.max(h.shieldT, 5); } h.atkT = 0; h.struck = true; h.queued = false; h.castI = i; h.cast = 0.28;
    const r = k.r * (i === 2 && s.uniq.neck ? 1.4 : 1);
    this.face(inp, 9);
    const aimed = h.dir;
    // 돌진은 이동 방향이 먼저 (빠져나갈 때도 쓴다)
    if (k.shape === 'dash' && !inp.aim && (inp.mx || inp.mz)) h.dir = Math.atan2(inp.mx, inp.mz);
    const fx = Math.sin(h.dir), fz = Math.cos(h.dir);
    let px = h.x, pz = h.z;
    if (k.heal && k.shape !== 'guard') this.heal(k.heal * s.hp);
    switch (k.shape) {
      case 'dash': { const t = 0.2; h.dash = { t, vx: (fx * k.dur) / t, vz: (fz * k.dur) / t, hit: new Set(), sk: k, n: 0 }; break; }
      case 'roll': { // 적을 보며 쏘고, 미는 쪽(없으면 뒤)으로 구른다
        for (let q = 0; q < k.hits; q++) { const a = aimed + (q - (k.hits - 1) / 2) * 0.16; this.shots.push({ x: h.x, z: h.z, vx: Math.sin(a) * 21, vz: Math.cos(a) * 21, r: k.r * 0.6, life: 9 / 21, dmg: k.m * s.atk, mine: true, hit: new Set(), arrow: true }); }
        const go = inp.mx || inp.mz ? Math.atan2(inp.mx, inp.mz) : aimed + Math.PI, t = 0.28;
        h.dash = { t, vx: (Math.sin(go) * k.dur) / t, vz: (Math.cos(go) * k.dur) / t, hit: new Set(), sk: k, n: 0, soft: true };
        break;
      }
      case 'blink': { // 미는 쪽으로. 가만히 있으면 가까운 적 반대쪽, 적이 멀면 앞으로
        const m = this.nearest(4), go = inp.mx || inp.mz ? Math.atan2(inp.mx, inp.mz) : m ? aimed + Math.PI : aimed, ox = h.x, oz = h.z;
        for (let q = 0; q < k.dur; q += 0.2) this.slide(h, Math.sin(go) * 0.2, Math.cos(go) * 0.2, 0.35);
        h.dash = { t: 0.1, vx: 0, vz: 0, hit: new Set(), sk: k, n: 1, soft: true };
        for (const [x, z] of [[ox, oz], [h.x, h.z]]) this.burst(x, z, r, k.m * s.atk);
        if (s.uniq.weapon) this.zones.push({ x: ox, z: oz, r, t: 3, every: 0.5, next: 0.2, dmg: 0.35 * s.atk, pull: false, follow: false, kind: 'trail' });
        px = h.x; pz = h.z;
        break;
      }
      case 'meteor': {
        const p = inp.aim && hyp(inp.aim.x - h.x, inp.aim.z - h.z) < 9 ? inp.aim : this.crowd(9, r); px = p.x; pz = p.z;
        const fall = (x: number, z: number, rr: number, t: number, m: number, small: boolean) => this.zones.push({ x, z, r: rr, t: t + 0.03, every: 9, next: t, dmg: m * s.atk, pull: false, follow: false, kind: 'meteor', small });
        fall(px, pz, r, 0.6, k.m, false);
        if (s.key === 'echo') for (const a of [0.8, 0.8 + Math.PI]) fall(px + Math.sin(a) * r * 0.8, pz + Math.cos(a) * r * 0.8, r * 0.6, 0.95, k.m * 0.35, true);
        break;
      }
      case 'zone': {
        const p = inp.aim && hyp(inp.aim.x - h.x, inp.aim.z - h.z) < 9 ? inp.aim : this.crowd(9, r);
        px = p.x; pz = p.z;
        this.zones.push({ x: px, z: pz, r, t: k.dur, every: (k.dur || 1) / k.hits / ((k.dur || 1) / (KNIGHTS[this.elem].skills[i].dur || 1)), next: 0.05, dmg: k.m * s.atk, pull: !!k.pull, follow: false, kind: 'skill' });
        break;
      }
      case 'storm': this.zones.push({ x: h.x, z: h.z, r, t: k.dur, every: (KNIGHTS[this.elem].skills[i].dur || 1) / k.hits, next: 0.02, dmg: k.m * s.atk, pull: true, follow: true, kind: 'skill' }); break;
      case 'nova': case 'guard': {
        if (k.shape === 'guard') { h.shield = k.heal * s.hp; h.shieldT = k.dur; }
        const big = i === 3;
        for (const m of this.mobs) if (!m.dead && hyp(m.x - h.x, m.z - h.z) < r + m.r) this.strike(m, k.m * s.atk * (big && this.elem === 'fire' && m.stat > 0 ? 2 : 1), { skill: true, push: 5, stun: k.stun });
        this.freeze(big ? 0.08 : 0.04); if (big) this.events.push({ t: 'shake', v: 0.45 });
        break;
      }
      case 'shots': for (let q = 0; q < k.hits; q++) { const a = h.dir + (q - (k.hits - 1) / 2) * 0.2; this.shots.push({ x: h.x, z: h.z, vx: Math.sin(a) * 15, vz: Math.cos(a) * 15, r: k.r * 0.7, life: k.dur / 15, dmg: k.m * s.atk, mine: true, hit: new Set() }); } break;
      case 'jet':
        for (const m of this.mobs) {
          const dx = m.x - h.x, dz = m.z - h.z, along = dx * fx + dz * fz, off = Math.abs(dx * fz - dz * fx);
          if (!m.dead && along > -0.5 && along < k.dur && off < r + m.r && (!this.far || this.sees(m))) this.strike(m, k.m * s.atk, { skill: true, push: 5, stun: k.stun });
        }
        if (s.uniq.weapon) for (let q = 1; q < 5; q++) this.zones.push({ x: h.x + fx * q * 1.5, z: h.z + fz * q * 1.5, r: 1.1, t: 3, every: 0.5, next: 0.2, dmg: 0.35 * s.atk, pull: false, follow: false, kind: 'trail' });
        this.freeze(0.04);
        break;
      case 'combo': case 'bow': case 'orb': break;
    }
    if (i === 1 && s.uniq.weapon && k.shape === 'nova') this.zones.push({ x: h.x, z: h.z, r, t: 3, every: 0.5, next: 0.2, dmg: 0.35 * s.atk, pull: false, follow: false, kind: 'trail' });
    this.events.push({ t: 'skill', i, x: px, z: pz, dir: h.dir, r: k.shape === 'dash' || k.shape === 'jet' ? k.dur : r });
  }
  heal(v: number): void {
    const h = this.hero, was = h.hp; if (h.dead) return;
    if (this.stats.key === 'spring') { v *= 1.4; const over = h.hp + v - this.stats.hp; if (over > 0) { h.shield = Math.max(h.shield, Math.min(this.stats.hp * 0.25, h.shield + over)); h.shieldT = Math.max(h.shieldT, 6); } }
    h.hp = Math.min(this.stats.hp, h.hp + v); if (h.hp - was > this.stats.hp * 0.01) this.events.push({ t: 'heal', v: h.hp - was });
  }

  /** 적에게 피해. o.fx · fz = 밀어내는 가운데 (없으면 기사) */
  private strike(m: Mob, dmg: number, o: { skill?: boolean; push?: number; stun?: number; dot?: boolean; /** 옆 적에게 튄 번개 (다시 튀지 않는다) */ zap?: boolean; fx?: number; fz?: number } = {}): void {
    if (m.dead) return;
    const s = this.stats, h = this.hero, em = elemMul(this.elem, this.foe);
    dmg *= em * (0.92 + this.rnd() * 0.16);
    if (o.skill) dmg *= 1 + s.skill / 100;
    if (h.rage > 0) dmg *= 1.3;
    if (h.hunt > 0) dmg *= 1.4;
    if (m.trait || m.role === 'boss') dmg *= (s.uniq.gloves2 ? 1.2 : 1) * (s.sets[4] >= 2 ? 1.15 : 1);
    if (s.sets[1] >= 6 && h.hp > s.hp * 0.7) dmg *= 1.3;
    if (s.key === 'shatter' && (m.st === 'stun' || (m.role === 'boss' && this.weak > 0))) dmg *= 1.4;
    if (m.stat > 0) { if (s.uniq.helm) dmg *= 1.25; if (s.key === 'freeze') dmg *= 1.25; if (this.elem === 'wind') dmg *= 1.15; if (this.elem === 'dark') dmg *= 1.1; }
    if (m.role === 'boss' && this.weak > 0) dmg *= 1.3;
    const crit = !o.dot && this.rnd() * 100 < s.crit;
    if (crit) { dmg *= 1 + s.cdmg / 100; if (s.uniq.ring) for (let i = 1; i < 4; i++) h.cds[i] = Math.max(0, h.cds[i] - 0.2); }
    // 방패형: 정면(앞 120도)에서 맞으면 절반
    if (m.role === 'shield' && !o.dot && m.st !== 'stun') { const d = Math.atan2(h.x - m.x, h.z - m.z) - m.dir; if (Math.cos(d) > 0.5) dmg *= 0.5; }
    m.hp -= dmg; m.flash = 0.1;
    if (m.st === 'idle') this.wake(m);
    this.events.push({ t: 'hit', x: m.x, z: m.z, dmg, crit, kind: o.dot ? 'dot' : em > 1 ? 'good' : em < 1 ? 'bad' : 'plain' });
    if (!o.dot) {
      if (o.skill) m.stat = Math.max(m.stat, KNIGHTS[this.elem].status.sec * (1 + s.status / 100));
      if (s.sets[1] >= 4) this.heal(s.hp * 0.004); if (s.uniq.neck2) this.heal(s.hp * 0.003);
      const heavy = m.role === 'boss' ? 0 : m.trait ? 0.35 : m.role === 'shield' ? 0.5 : 1;
      if (o.push) { const dx = m.x - (o.fx ?? h.x), dz = m.z - (o.fz ?? h.z), l = hyp(dx, dz) || 1; m.kx += (dx / l) * o.push * heavy; m.kz += (dz / l) * o.push * heavy; if (o.push >= 5 && heavy === 1 && m.st === 'wind') { m.st = 'rest'; m.t = 0.3; } }
      if (o.stun && m.role !== 'boss') { m.st = 'stun'; m.t = o.stun * (m.trait ? 0.5 : 1); }
    }
    if (this.elem === 'lightning' && m.stat > 0 && !o.dot && !o.zap) { // 감전: 옆 적에게 번개가 튄다
      let n = s.key === 'overload' ? 2 : 1;
      for (const x of this.mobs) if (n > 0 && x !== m && !x.dead && hyp(x.x - m.x, x.z - m.z) < 3.2) { n--; this.events.push({ t: 'zap', x: m.x, z: m.z, tx: x.x, tz: x.z }); this.strike(x, dmg * (s.key === 'overload' ? 0.5 : 0.25), { dot: true, zap: true }); }
    }
    if (m.hp <= 0) this.die(m, true);
  }
  private die(m: Mob, mine: boolean): void {
    if (m.dead) return;
    m.dead = true;
    this.events.push({ t: 'kill', x: m.x, z: m.z, mob: m });
    if (mine && (m.trait || m.role === 'boss')) { this.freeze(0.08); }
    const h = this.hero;
    if (mine && this.elem === 'dark' && m.stat > 0) { h.mp = Math.min(K.maxMp, h.mp + 4); if (this.stats.key === 'drain') this.heal(this.stats.hp * 0.02); }
    if (this.stats.uniq.boots) h.haste = 2;
    if (m.trait && this.stats.sets[4] >= 4) h.hunt = 10;
    if (!m.summoned) {
      this.kills.push(m.id);
      const drop = (kind: Loot['kind'], g: number, v: number) => {
        const a = this.rnd() * 6.28, d = 0.4 + this.rnd() * 0.9; let x = m.x + Math.sin(a) * d, z = m.z + Math.cos(a) * d;
        if (!this.free(x, z, 0.3)) { x = m.x; z = m.z; }
        const l: Loot = { x, z, kind, mob: m.id, g, v, t: 0, gone: false, want: kind !== 'item' || g >= this.autoPick, set: kind === 'item' && v === 1 };
        this.loot.push(l); if (kind !== 'gold') this.events.push({ t: 'drop', loot: l });
      };
      if (this.rnd() < 0.35 || m.trait || m.role === 'boss') drop('gold', 0, MOB[m.role].xp * (m.trait ? ELITE.xp : 1));
      if (m.trait || m.role === 'boss' || this.rnd() < 0.015) drop('orb', 0, 0);
      const it = this.run?.drops[m.id]; if (it) drop('item', it.g, it.k >= 0 ? 1 : 0);
      if (this.run?.gems[m.id]) drop('gem', 0, 0);
    }
    if (mine && this.stats.uniq.gloves && this.rnd() < 0.2) this.burst(m.x, m.z, 2.2, 0.8 * this.stats.atk);
    if (mine && this.stats.key === 'ash' && m.stat > 0) this.burst(m.x, m.z, 2.2, 0.5 * this.stats.atk);
    if (m.trait === 3) this.tells.push({ shape: 'circle', x: m.x, z: m.z, r: 2.6, dir: 0, w: 0, t: 0.8, max: 0.8, dmg: m.atk * 1.6, hurtMobs: false, from: -1 });
    if (m.id === goalOf(this.floor) && !m.summoned) {
      // 목표를 잡으면 남은 적은 물러난다. 떨어진 것은 모두 끌려온다
      for (const o of this.mobs) if (!o.dead && o.summoned) { o.dead = true; this.events.push({ t: 'kill', x: o.x, z: o.z, mob: o }); }
      this.tells = []; this.shots = this.shots.filter((x) => x.mine);
      this.finish('won');
    }
  }
  private hurt(dmg: number): void {
    const h = this.hero, s = this.stats;
    if (h.dead || this.done || h.dash) return; // 돌진하는 동안은 맞지 않는다
    dmg *= elemMul(this.foe, this.elem) * (1 - s.dr / 100) * (0.92 + this.rnd() * 0.16);
    if (s.uniq.armor && h.hp < s.hp * 0.3) dmg *= 0.6;
    if (s.uniq.boots2 && h.moving) dmg *= 0.85;
    const thorn = (s.key === 'thorns' ? 0.9 : 0) + (s.uniq.armor2 ? 0.7 : 0);
    if (thorn && h.thornCd <= 0) { h.thornCd = 0.8; this.burst(h.x, h.z, 2.4, thorn * s.atk, { push: 2 }); }
    if (h.shield > 0) { const a = Math.min(h.shield, dmg); h.shield -= a; dmg -= a; }
    if (dmg <= 0) return;
    h.hp -= dmg; h.hurtT = 0.2; this.events.push({ t: 'hurt', dmg });
    if (h.hp <= 0 && h.egg) { h.egg = false; h.hp = s.hp * 0.5; h.shield = s.hp * 0.3; h.shieldT = 4; this.events.push({ t: 'revive' }); this.burst(h.x, h.z, 4.5, 2.5 * s.atk); return; }
    if (h.hp <= 0) { h.hp = 0; h.dead = true; this.finish('lost'); }
  }

  // ── 몬스터 ──
  private wake(m: Mob): void {
    if (m.st !== 'idle') return;
    // 한 마리가 알아채면 같은 방 무리가 같이 덤빈다
    for (const o of this.mobs) if (o.room === m.room && o.st === 'idle' && hyp(o.x - m.x, o.z - m.z) < 12) { o.st = 'move'; o.t = 0; }
    this.events.push({ t: 'aggro' });
    if (m.role === 'boss' && !this.bossSeen) { this.bossSeen = true; m.t = 1.5; this.events.push({ t: 'boss' }); }
  }
  private stepMobs(): void {
    const h = this.hero;
    let melee = 0;
    for (const m of this.mobs) if (!m.dead && m.st === 'wind' && m.role !== 'shoot') melee++;
    for (const m of this.mobs) {
      if (m.dead) continue;
      m.flash = Math.max(0, m.flash - DT); m.cd -= DT;
      if (m.stat > 0) {
        m.stat -= DT;
        // 불의 화상만 지속 피해가 크고, 다른 원소는 작게 스민다
        if ((m.tick -= DT) <= 0) { m.tick = 0.5; this.strike(m, this.stats.atk * (this.elem === 'fire' ? 0.18 : 0.06) * (this.stats.sets[0] >= 4 ? 2 : 1), { dot: true }); if (m.dead) continue; }
      }
      if (m.kx || m.kz) { this.slide(m, m.kx * DT, m.kz * DT, m.r); const f = Math.exp(-DT * 9); m.kx *= f; m.kz *= f; if (Math.abs(m.kx) + Math.abs(m.kz) < 0.05) m.kx = m.kz = 0; }
      const dx = h.x - m.x, dz = h.z - m.z, d = hyp(dx, dz);
      if (m.st === 'idle') { if (!h.dead && d < (m.role === 'boss' ? 9 : 8.5) && this.sees(m)) this.wake(m); continue; }
      if (h.dead || (this.done && m.role !== 'boss')) { m.st = 'move'; continue; }
      if (m.st === 'stun') { if ((m.t -= DT) <= 0) m.st = 'move'; continue; }
      if (m.role === 'boss') { this.stepBoss(m, d); continue; }
      if (m.trait === 3 && (m.pulse -= DT) <= 0 && d < 6) { m.pulse = 4.5; this.tells.push({ shape: 'circle', x: h.x, z: h.z, r: 1.8, dir: 0, w: 0, t: 1, max: 1, dmg: m.atk * 1.2, hurtMobs: false, from: m.id }); }
      const slow = m.stat > 0 && this.elem === 'water' ? 0.6 : 1, reach = m.r + 0.35 + (m.trait ? 0.5 : 0.35);
      const hitMul = m.stat > 0 && this.elem === 'earth' ? 0.8 : 1;
      if (m.st === 'wind') {
        if ((m.t -= DT) <= 0) {
          m.st = 'rest'; m.t = m.role === 'shoot' ? 0.5 : 0.55; m.cd = m.role === 'shoot' ? 2.1 + this.rnd() : 0.9 + this.rnd() * 0.8;
          if (m.role === 'shoot') { const a = Math.atan2(dx, dz), n = m.trait ? 3 : 1; for (let q = 0; q < n; q++) { const b = a + (q - (n - 1) / 2) * 0.3; this.shots.push({ x: m.x, z: m.z, vx: Math.sin(b) * 5.2, vz: Math.cos(b) * 5.2, r: 0.3, life: 2.4, dmg: m.atk * hitMul, mine: false, hit: null }); } this.events.push({ t: 'shoot', x: m.x, z: m.z }); }
          else if (d < reach + 0.35) this.hurt(m.atk * hitMul);
        }
        continue;
      }
      if (m.st === 'rest') { if ((m.t -= DT) <= 0) m.st = 'move'; continue; }
      if (m.st === 'fuse') {
        // 자폭형: 1초 뒤 터진다. 둘레의 몬스터도 다친다
        m.flash = Math.sin(m.t * 30) > 0 ? 0.05 : 0;
        if ((m.t -= DT) <= 0) {
          this.events.push({ t: 'boom', x: m.x, z: m.z, r: 2.1, elem: this.foe });
          if (d < 2.1 + 0.3) this.hurt(m.atk * hitMul);
          const bx = m.x, bz = m.z; this.die(m, false);
          for (const o of this.mobs) if (!o.dead && hyp(o.x - bx, o.z - bz) < 2.1 + o.r) this.strike(o, BASE.mobHp * mobHpRamp(this.lv) * curve(this.lv) * 0.9 * (o.role === 'boss' ? 0.5 : 1), { fx: bx, fz: bz, push: 4 });
        }
        continue;
      }
      let [ax, az] = this.toward(m);
      m.dir = m.role === 'shield' ? m.dir + Math.atan2(Math.sin(Math.atan2(ax, az) - m.dir), Math.cos(Math.atan2(ax, az) - m.dir)) * Math.min(1, DT * 2.2) : Math.atan2(ax, az);
      if (m.role === 'bomb' && d < 1.3) { m.st = 'fuse'; m.t = 1; this.tells.push({ shape: 'circle', x: m.x, z: m.z, r: 2.1, dir: 0, w: 0, t: 1, max: 1, dmg: 0, hurtMobs: false, from: m.id }); continue; }
      if (m.role === 'shoot') {
        if (d < 6.5 && m.cd <= 0 && this.sees(m)) { m.st = 'wind'; m.t = 0.45; continue; }
        if (d < 3.6) { ax = -ax; az = -az; } else if (d < 6) { ax = az = 0; }
      } else if (m.role !== 'bomb' && d < reach) {
        // 한꺼번에 때리는 수를 여섯으로 묶는다 (서른 마리에 둘러싸여도 한순간에 쓰러지지 않게)
        if (m.cd <= 0 && melee < 6) { m.st = 'wind'; m.t = m.role === 'shield' ? 0.6 : 0.4; melee++; }
        continue;
      }
      // 서로 밀어내기
      let sx = 0, sz = 0; const cx = (m.x / 2) | 0, cz = (m.z / 2) | 0;
      for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) for (const o of this.byCell.get((cz + j) * 1000 + cx + i) ?? []) {
        if (o === m || o.dead) continue;
        const ex = m.x - o.x, ez = m.z - o.z, e = hyp(ex, ez), min = (m.r + o.r) * 1.05;
        if (e < min) { const p = (min - e) / min; sx += (ex / (e || 1)) * p; sz += (ez / (e || 1)) * p; }
      }
      const v = m.speed * slow, vx = ax * v + sx * 6, vz = az * v + sz * 6, ox = m.x, oz = m.z;
      this.slide(m, vx * DT, vz * DT, m.r);
      m.walk += hyp(m.x - ox, m.z - oz);
      if (d < m.r + 0.3 && d > 0) this.slide(m, (-dx / d) * DT * 3, (-dz / d) * DT * 3, m.r);
    }
  }
  private stepBoss(b: Mob, d: number): void {
    const h = this.hero, R = REGIONS[this.run!.region];
    if (!this.phase && b.hp < b.max / 2) { this.phase = 1; this.moveI = 0; b.mv = null; b.st = 'rest'; b.t = 1.1; this.weak = 0; this.tells = []; this.events.push({ t: 'phase' }, { t: 'shake', v: 0.4 }); return; }
    this.weak = Math.max(0, this.weak - DT);
    if (b.t > 0) { b.t -= DT; if (b.t <= 0 && b.st === 'wind') { b.st = 'rest'; b.t = 2; this.weak = 2; } else if (b.t <= 0) { b.st = 'move'; b.cd = this.phase ? 1.1 : 1.8; } return; }
    const [ax, az] = this.toward(b); b.dir = Math.atan2(ax, az);
    if (b.cd <= 0) { const l = R.moves[this.phase]; this.bossMove(b, l[this.moveI++ % l.length]); return; }
    if (d > b.r + 0.9) { const ox = b.x, oz = b.z; this.slide(b, ax * b.speed * DT, az * b.speed * DT, 0.6); b.walk += hyp(b.x - ox, b.z - oz); }
    else if (b.pulse < this.time) { b.pulse = this.time + 1.1; this.hurt(b.atk * 0.6); b.flash = 0; this.events.push({ t: 'shake', v: 0.05 }); }
    void h;
  }
  /** 큰 공격: 바닥에 빨간 범위를 1초 먼저 보여 주고, 끝나면 2초 빈틈 */
  private bossMove(b: Mob, mv: BossMove): void {
    const h = this.hero, dmg = b.atk * 2.1, dir = Math.atan2(h.x - b.x, h.z - b.z);
    const tell = (o: Partial<Tell>) => this.tells.push({ shape: 'circle', x: b.x, z: b.z, r: 3, dir, w: 0, t: 1, max: 1, dmg, hurtMobs: false, from: b.id, ...o });
    b.st = 'wind'; b.t = 1; b.dir = dir;
    switch (mv) {
      case 'slam': tell({ x: h.x, z: h.z, r: 3.2 }); if (this.phase) tell({ r: 3.4, t: 1.5, max: 1.5 }); break;
      case 'beam': tell({ shape: 'beam', r: 15, w: 1.5 }); if (this.phase) { tell({ shape: 'beam', r: 15, w: 1.2, dir: dir + 0.6 }); tell({ shape: 'beam', r: 15, w: 1.2, dir: dir - 0.6 }); } break;
      case 'ring': tell({ shape: 'ring', r: 8.5, w: 3.2 }); break;
      case 'cone': tell({ shape: 'cone', r: 7.5, w: 0.65 }); break;
      case 'rain': for (let i = 0; i < 7; i++) { const a = this.rnd() * 6.28, q = i ? 1.5 + this.rnd() * 5 : 0; tell({ x: h.x + Math.sin(a) * q, z: h.z + Math.cos(a) * q, r: 1.9, t: 1 + i * 0.14, max: 1 + i * 0.14, dmg: dmg * 0.75 }); } b.t = 1.9; break;
      case 'call': for (let i = 0; i < 5; i++) { if (this.mobs.length > 14) break; const a = (i / 5) * 6.28, x = b.x + Math.sin(a) * 3, z = b.z + Math.cos(a) * 3; if (!this.free(x, z, 0.5)) continue; const m = this.mob(100_000 + this.callN++, 'rush', 0, x, z, -1, true); m.st = 'move'; this.mobs.push(m); this.events.push({ t: 'boom', x, z, r: 0.8, elem: this.foe }); } b.t = 0.8; break;
    }
    b.mv = mv; b.mvLen = b.t;
  }
  private inTell(t: Tell, x: number, z: number, r: number): boolean {
    const dx = x - t.x, dz = z - t.z, d = hyp(dx, dz), a = Math.atan2(dx, dz) - t.dir;
    if (t.shape === 'circle') return d < t.r + r * 0.5;
    if (t.shape === 'ring') return d > t.w && d < t.r;
    if (t.shape === 'cone') return d < t.r && Math.abs(Math.atan2(Math.sin(a), Math.cos(a))) < t.w;
    const along = d * Math.cos(a); return along > 0 && along < t.r && Math.abs(d * Math.sin(a)) < t.w;
  }
  private stepTells(): void {
    for (const t of this.tells) {
      if ((t.t -= DT) > 0 || !t.dmg) continue;
      this.events.push({ t: 'boom', x: t.shape === 'beam' ? t.x + Math.sin(t.dir) * 4 : t.x, z: t.shape === 'beam' ? t.z + Math.cos(t.dir) * 4 : t.z, r: Math.min(t.r, 4), elem: this.foe });
      if (this.boss && t.from === this.boss.id) this.events.push({ t: 'shake', v: 0.3 });
      if (this.inTell(t, this.hero.x, this.hero.z, 0.35)) this.hurt(t.dmg);
    }
    this.tells = this.tells.filter((t) => t.t > 0);
  }
  private stepShots(): void {
    for (const s of this.shots) {
      s.x += s.vx * DT; s.z += s.vz * DT; s.life -= DT;
      if (!this.open(s.x, s.z)) { s.life = 0; continue; }
      if (s.mine) {
        if (s.home) { // 가장 가까운 적 쪽으로 휜다
          const m = this.nearest(5, s.x, s.z); if (m) { const v = hyp(s.vx, s.vz), want = Math.atan2(m.x - s.x, m.z - s.z), now = Math.atan2(s.vx, s.vz), d = Math.atan2(Math.sin(want - now), Math.cos(want - now)), a = now + Math.max(-0.16, Math.min(0.16, d)); s.vx = Math.sin(a) * v; s.vz = Math.cos(a) * v; }
        }
        for (const m of this.mobs) {
          if (m.dead || s.life <= 0 || s.hit!.has(m.id) || hyp(m.x - s.x, m.z - s.z) >= s.r + m.r) continue;
          if (s.basic && !s.hit!.size) { const h = this.hero; h.mp = Math.min(K.maxMp, h.mp + ((K.manaPerHit + (this.stats.uniq.ring2 ? 3 : 0)) * (1 + this.stats.mana / 100)) / (this.arm.home ? 2.4 : this.arm.n3! > 1 ? 1.2 : 1)); }
          s.hit!.add(m.id);
          if (s.boom) { this.events.push({ t: 'boom', x: s.x, z: s.z, r: s.boom, elem: this.elem }); for (const o of this.mobs) if (!o.dead && hyp(o.x - s.x, o.z - s.z) < s.boom + o.r) this.strike(o, s.dmg, { push: 2.5, fx: s.x, fz: s.z }); }
          else this.strike(m, s.dmg, { skill: !s.basic, push: 2 });
          if (s.pierce && !--s.pierce) s.life = 0;
        }
      }
      else if (hyp(this.hero.x - s.x, this.hero.z - s.z) < s.r + 0.35) { this.hurt(s.dmg); s.life = 0; }
    }
    this.shots = this.shots.filter((s) => s.life > 0);
  }
  private stepZones(): void {
    for (const o of this.zones) {
      o.t -= DT;
      if (o.follow) { o.x = this.hero.x; o.z = this.hero.z; }
      if (o.pull) for (const m of this.mobs) { const dx = o.x - m.x, dz = o.z - m.z, d = hyp(dx, dz); if (!m.dead && m.role !== 'boss' && d < o.r + 1 && d > (o.follow ? 1.3 : 0.5)) this.slide(m, (dx / d) * 3.2 * DT, (dz / d) * 3.2 * DT, m.r); }
      if ((o.next -= DT) <= 0 && o.kind === 'meteor') { o.next = 99; o.t = 0; this.burst(o.x, o.z, o.r, o.dmg, { push: 7 }); this.freeze(0.06); this.events.push({ t: 'shake', v: o.small ? 0.2 : 0.45 }); }
      else if (o.next <= 0) { o.next += o.every; for (const m of this.mobs) if (!m.dead && hyp(m.x - o.x, m.z - o.z) < o.r + m.r) this.strike(m, o.dmg, { skill: true }); }
    }
    this.zones = this.zones.filter((o) => o.t > 0);
  }
  private stepLoot(): void {
    const h = this.hero;
    for (const l of this.loot) {
      l.t += DT;
      const d = hyp(h.x - l.x, h.z - l.z);
      if (l.t < 0.35 || h.dead || !l.want) continue;
      if (l.kind === 'orb' && h.hp >= this.stats.hp && !this.done) continue; // 다 찼으면 남겨 둔다
      // 다가가면 끌려온다. 층을 깨면 멀리 있는 것도 모두 온다
      const pull = l.kind === 'orb' ? 1.1 : l.tap ? 9 : 2.6;
      if (this.done === 'won' || d < pull) { const v = (this.done ? 22 : 9) * DT; if (d > v) { l.x += ((h.x - l.x) / d) * v; l.z += ((h.z - l.z) / d) * v; } }
      if (d < 0.6) {
        l.gone = true;
        if (l.kind === 'gold') this.gold += l.v; else if (l.kind === 'item') this.picks.push(l.mob); else if (l.kind === 'orb') this.heal(K.orbHeal * this.stats.hp);
        this.events.push({ t: 'pick', loot: l });
      }
    }
    this.loot = this.loot.filter((l) => !l.gone);
  }
  /** 서버에 보낼 결과 */
  result(): { won: boolean; ms: number; kills: number[]; picks: number[]; pots: number } {
    return { won: this.done === 'won', ms: Math.round(this.time * 1000), kills: this.kills, picks: this.picks, pots: this.drink };
  }
}
