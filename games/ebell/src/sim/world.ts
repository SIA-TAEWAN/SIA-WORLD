/**
 * 한 구역의 싸움: 기사 둘(무와 싸울 때는 여섯)의 이동 · 점프 · 내려베기 · 슬라이딩 · 교대와 적 네 역할 · 보스.
 * 화면과 떨어진 순수 계산이다 (three 를 쓰지 않는다 — tests/sim.test.ts). 60Hz 로 step 을 부르고, 일어난 일은 ev 에 쌓인다.
 * 자리: x 가로(0 … w), z 세로(−DEPTH … DEPTH), y 높이. 엘리멘탈 나이츠: 원소의 심연은 평면으로 계산하므로 높이 · 공중 판정은 여기서 새로 만든다.
 */
import { BOSS, FOE, type Boss, type Move } from '../data/foes.ts';
import { KNIGHT, type Hit, type Knight, type Skill } from '../data/knights.ts';
import { DEPTH, type BossId, type Elem, type FoeId, type KnightId, type Role, type Wave } from '../data/types.ts';
import { DIFF, GAUGE, acc, affinity, bossStat, foeExp, foeStat, type Diff } from './rules.ts';

/** 버튼을 누르고 공격 판정이 나올 때까지 (0.1초 안) */
export const STRIKE = 0.08;
/** 먼저 눌러도 기억하는 시간 · 교대 대기 · 엇갈림이 되는 시간 */
export const BUFFER = 0.15, SWAP_CD = 2, CROSS = 0.2;
const SLIDE_T = 0.34, SLIDE_D = 4.8, DIVE_R = 2.3, WHIFF = 0.3, AIR_H = 1.3;
/** 연타: 이 시간 안에 다시 때리면 이어진다 (맞으면 끊긴다) · 조준 고정 키로 잡는 거리 */
export const STREAK_T = 2.5, LOCK_R = 14;

export interface Input { mx: number; mz: number; /** 누르고 있다 */ atk: boolean; /** 이번에 눌렀다 */ atkTap: boolean; jump: boolean; swap: boolean; s1: boolean; s2: boolean; pot: boolean; /** 조준 고정 · 풀기 */ lock: boolean }
export const noInput = (): Input => ({ mx: 0, mz: 0, atk: false, atkTap: false, jump: false, swap: false, s1: false, s2: false, pot: false, lock: false });

export interface Member { id: KnightId; k: Knight; hp: number; max: number; atk: number; skills: [Skill, Skill]; cd: [number, number]; down: boolean; /** 쉬는 동안 여기까지 회복한다 */ restTo: number; accs: string[] }
export interface Hero {
  x: number; y: number; z: number; vx: number; vy: number; vz: number; dir: number; ground: boolean; moving: boolean; walk: number;
  atkT: number; atkLen: number; combo: number; struck: boolean; comboT: number;
  /** 공중 동작: dive 내려베기 · slide 슬라이딩으로 내려가는 중 */
  air: '' | 'dive' | 'slide'; airN: number; airJump: boolean;
  slideT: number; slideDir: number; slideHit: boolean; chainT: number;
  iframe: number; hurtT: number; whiff: number; lockT: number;
  /** 스킬로 몸이 움직이는 중 */
  dash: { vx: number; vz: number; t: number; free: boolean; shape: Skill['shape'] } | null;
  /** 스킬을 쓴 시각 표시 (화면이 동작을 고른다) */
  cast: number; castShape: Skill['shape'];
  dead: boolean;
}
export interface Mob {
  n: number; id: FoeId | null; boss: Boss | null; bossId: BossId | null; role: Role | 'boss'; elem: Elem; name: string;
  x: number; y: number; z: number; dir: number; r: number; speed: number; hp: number; max: number; atk: number; walk: number;
  st: 'idle' | 'wind' | 'act' | 'rest' | 'down'; t: number; cool: number; tx: number; tz: number; hitHero: boolean;
  stun: number; burn: number; burnAt: number; hurt: number; shieldOff: number; dead: boolean; deadT: number; bornT: number;
  /** 보스 */
  phase2: boolean; poise: number; cyc: number; cycT: number; fly: boolean; last: number; plan: { at: number; f: () => void }[]; mt: number; move: Move | null; closeHits: number; add: boolean;
}
export interface Shot { x: number; y: number; z: number; vx: number; vz: number; r: number; dmg: number; elem: Elem; mine: boolean; life: number; mul: number; n: number }
/** 바닥에 먼저 보이는 범위. t 가 0 이 되면 맞는다. ring 은 그 뒤 rr 이 r 까지 퍼진다 */
export interface Tell { k: 'circle' | 'cone' | 'line' | 'ring'; x: number; z: number; r: number; dir: number; len: number; t: number; max: number; dmg: number; elem: Elem; big: boolean; rr: number; done: boolean; hit: boolean; fire?: () => void }
export type Ev =
  | { t: 'swing'; n: number; x: number; z: number; dir: number; r: number; elem: Elem; who: KnightId; far: boolean }
  | { t: 'hit'; x: number; y: number; z: number; dmg: number; elem: Elem; kill: boolean; big: boolean; boss: boolean; weak: number }
  | { t: 'block'; x: number; z: number } | { t: 'break'; x: number; z: number }
  | { t: 'hurt'; dmg: number; x: number; z: number } | { t: 'jump'; x: number; z: number } | { t: 'land'; x: number; z: number }
  | { t: 'dive'; x: number; z: number; r: number; elem: Elem; hit: boolean } | { t: 'slide'; x: number; z: number; dir: number } | { t: 'whiff' } | { t: 'airslash'; x: number; z: number }
  | { t: 'swap'; from: KnightId; to: KnightId; full: boolean; forced: boolean } | { t: 'cross' } | { t: 'cut'; who: KnightId }
  | { t: 'skill'; who: KnightId; id: string; shape: Skill['shape']; x: number; z: number; dir: number; elem: Elem }
  | { t: 'boom'; x: number; z: number; r: number; len: number; dir: number; elem: Elem }
  | { t: 'shot'; x: number; z: number; mine: boolean; elem: Elem } | { t: 'die'; mob: Mob } | { t: 'spawn'; mob: Mob }
  | { t: 'tell'; big: boolean } | { t: 'strike'; x: number; z: number; r: number; elem: Elem; k: Tell['k'] }
  | { t: 'wave'; i: number } | { t: 'clear' } | { t: 'extra' } | { t: 'phase' } | { t: 'elem'; elem: Elem } | { t: 'bossdown' } | { t: 'bossmove'; name: string }
  | { t: 'down'; who: KnightId } | { t: 'over' } | { t: 'potion' } | { t: 'heal'; n: number };

export interface Setup { w: number; lv: number; diff: Diff; party: Member[]; potions: number; gauge?: number; waves?: Wave[]; boss?: BossId; seed?: number }
const TAU = Math.PI * 2;
const turn = (a: number): number => { a %= TAU; return a > Math.PI ? a - TAU : a < -Math.PI ? a + TAU : a; };

export class World {
  readonly w: number; readonly lv: number; readonly diff: Diff; party: Member[]; cur = 0;
  hero: Hero = { x: 2, y: 0, z: 0, vx: 0, vy: 0, vz: 0, dir: Math.PI / 2, ground: true, moving: false, walk: 0, atkT: 0, atkLen: 0.3, combo: 0, struck: true, comboT: 0, air: '', airN: 0, airJump: false, slideT: 0, slideDir: 0, slideHit: false, chainT: 0, iframe: 0, hurtT: 0, whiff: 0, lockT: 0, dash: null, cast: 0, castShape: 'nova', dead: false };
  mobs: Mob[] = []; shots: Shot[] = []; tells: Tell[] = []; ev: Ev[] = [];
  boss: Mob | null = null; time = 0; over = false; done = false;
  gauge = 0; swapCd = 0; potions: number; exp = 0; kills = 0; hurts = 0;
  /** 멈춤: 맞는 순간 · 교대 스킬의 등장(0.4초). slowT: 엇갈림으로 적이 느려진 시간 */
  hitstop = 0; cutT = 0; slowT = 0;
  /** 무리: 0 아직 · 1 싸우는 중 · 2 끝 */
  waves: { at: number; foes: Wave['foes']; s: 0 | 1 | 2 }[]; lock: [number, number] | null = null; extra = false;
  /** 보스와 싸운 시간 (랭킹) */
  bossTime = 0;
  /** 조준을 고정한 적 (쓰러지면 풀린다). 닿는 거리 안에 있으면 가까운 적 대신 이 적을 노린다 */
  target: Mob | null = null;
  /** 연타: 끊기지 않고 때린 수 · 남은 시간 · 이 싸움의 가장 긴 연타 (화면 표시용 — 피해에는 쓰지 않는다) */
  streak = 0; streakT = 0; streakMax = 0;
  /** 싸움을 세울 때 난 일 (보스 등장). 첫 걸음에 ev 로 내보낸다 — 화면은 걸음마다 ev 를 비우므로 여기 두지 않으면 닿기 전에 지워진다 */
  private early: Ev[] | null = null;
  private bufA = 0; private bufJ = 0; private latch = 0; private pend: { at: number; hit: Hit; x: number; z: number; who: Member; swap: boolean }[] = []; private pendSwap: Member | null = null; private seed: number; private n = 0;

  constructor(s: Setup) {
    this.w = s.w; this.lv = s.lv; this.diff = s.diff; this.party = s.party; this.potions = s.potions; this.gauge = s.gauge ?? 0; this.seed = (s.seed ?? 1) >>> 0 || 1;
    this.cur = Math.max(0, this.party.findIndex((m) => !m.down));
    this.waves = (s.waves ?? []).map((v) => ({ at: v.at, foes: v.foes, s: 0 }));
    if (s.boss) { this.spawnBoss(s.boss); this.lock = [0.8, this.w - 0.8]; } else if (!this.waves.length) this.done = true;
    if (this.ev.length) { this.early = this.ev; this.ev = []; }
  }
  /** 조준 고정: 그 적에게 고정한다. 이미 고정한 적이거나 null 이면 푼다. 돌려주는 값은 지금 고정된 적 */
  setTarget(m: Mob | null): Mob | null { this.target = m && !m.dead && m !== this.target ? m : null; return this.target; }
  get me(): Member { return this.party[this.cur]; }
  /** 0 … 1 (화면 효과용이라 다시 돌려 볼 필요가 없는 난수) */
  rnd(): number { let x = this.seed; x ^= x << 13; x ^= x >>> 17; x ^= x << 5; this.seed = x >>> 0; return this.seed / 4294967296; }

  // ── 적을 놓는다 ──
  private blank(x: number, z: number): Mob {
    return { n: ++this.n, id: null, boss: null, bossId: null, role: 'rush', elem: 'earth', name: '', x, y: 0, z, dir: -Math.PI / 2, r: 0.5, speed: 3, hp: 1, max: 1, atk: 1, walk: 0, st: 'rest', t: 0.6, cool: 0, tx: 0, tz: 0, hitHero: false,
      stun: 0, burn: 0, burnAt: 0, hurt: 0, shieldOff: 0, dead: false, deadT: 0, bornT: 0.5, phase2: false, poise: 0, cyc: 0, cycT: 9, fly: false, last: -1, plan: [], mt: 0, move: null, closeHits: 0, add: false };
  }
  spawn(id: FoeId, x: number, z: number, add = false): Mob {
    const f = FOE[id], st = foeStat(f, this.lv), m = this.blank(Math.min(this.w - 1, Math.max(1, x)), Math.min(4, Math.max(-4, z)));
    Object.assign(m, { id, role: f.role, elem: f.elem, name: f.name, r: st.r, speed: st.speed, hp: st.hp, max: st.hp, atk: st.atk, cool: 0.6 + this.rnd() * 1.4, add });
    if (f.role === 'fly') m.y = 2.3;
    this.mobs.push(m); this.ev.push({ t: 'spawn', mob: m }); return m;
  }
  spawnBoss(id: BossId): Mob {
    const b = BOSS[id], st = bossStat(b, this.lv), m = this.blank(this.w * 0.62, 0);
    Object.assign(m, { boss: b, bossId: id, role: 'boss', elem: b.cycle?.[0] ?? b.elem, name: b.name, r: b.r, speed: b.speed, hp: st.hp, max: st.hp, atk: st.atk, t: 1.2, poise: st.hp * 0.07, fly: b.rule === 'air' });
    if (m.fly) m.y = 2.6;
    this.mobs.push(m); this.boss = m; this.ev.push({ t: 'spawn', mob: m }); return m;
  }
  /** 서브 이야기의 싸움: 지금 자리 둘레에 가두고 무리를 낸다. 다 잡으면 ev 'extra' */
  startExtra(foes: Wave['foes']): void { this.extra = true; this.done = false; for (const [id, x, z] of foes) this.spawn(id, x, z); const xs = foes.map((f) => f[1]); this.lock = [Math.max(0.8, Math.min(this.hero.x, ...xs) - 6), Math.min(this.w - 0.8, Math.max(this.hero.x, ...xs) + 6)]; }

  // ── 한 걸음 ──
  step(dt: number, inp: Input): void {
    if (this.over) return;
    if (this.early) { this.ev.unshift(...this.early); this.early = null; }
    if (this.target?.dead) this.target = null;
    if (inp.atkTap) this.bufA = BUFFER; if (inp.jump) this.bufJ = BUFFER;
    if (inp.lock) this.setTarget(this.target ? null : this.aim(LOCK_R));
    // 맞는 순간의 멈춤 · 컷인 동안 누른 교대 · 스킬 · 물약도 버리지 않는다
    this.latch |= (inp.swap ? 1 : 0) | (inp.s1 ? 2 : 0) | (inp.s2 ? 4 : 0) | (inp.pot ? 8 : 0);
    if (this.cutT > 0) { this.cutT -= dt; if (this.cutT <= 0 && this.pendSwap) { this.castHits(this.pendSwap, this.pendSwap.k.swap.hits, true); this.pendSwap = null; } return; }
    if (this.hitstop > 0) { this.hitstop -= dt; return; }
    if (this.latch) { const l = this.latch; this.latch = 0; inp = { ...inp, swap: (l & 1) > 0, s1: (l & 2) > 0, s2: (l & 4) > 0, pot: (l & 8) > 0 }; }
    this.time += dt; if (this.boss && !this.boss.dead) this.bossTime += dt;
    if (this.streakT > 0 && (this.streakT -= dt) <= 0) this.streak = 0;
    this.stepHero(dt, inp);
    const fdt = this.slowT > 0 ? dt * 0.25 : dt; this.slowT = Math.max(0, this.slowT - dt);
    for (const m of this.mobs) this.stepMob(m, fdt);
    this.apart(); this.stepShots(dt, fdt); this.stepTells(fdt); this.stepPend(dt);
    for (let i = this.mobs.length - 1; i >= 0; i--) if (this.mobs[i].dead && (this.mobs[i].deadT += dt) > (this.mobs[i].boss ? 3 : 1.2)) this.mobs.splice(i, 1);
    this.stepWaves();
  }

  // ── 기사 ──
  private stepHero(dt: number, inp: Input): void {
    const h = this.hero, me = this.me, k = me.k;
    this.bufA = Math.max(0, this.bufA - dt); this.bufJ = Math.max(0, this.bufJ - dt); this.swapCd = Math.max(0, this.swapCd - dt);
    h.iframe = Math.max(0, h.iframe - dt); h.hurtT = Math.max(0, h.hurtT - dt); h.whiff = Math.max(0, h.whiff - dt); h.lockT = Math.max(0, h.lockT - dt); h.comboT = Math.max(0, h.comboT - dt); h.chainT = Math.max(0, h.chainT - dt); h.cast = Math.max(0, h.cast - dt);
    for (const m of this.party) { m.cd[0] = Math.max(0, m.cd[0] - dt); m.cd[1] = Math.max(0, m.cd[1] - dt); if (m !== me && !m.down && m.hp < m.restTo) m.hp = Math.min(m.restTo, m.hp + m.max * 0.035 * (1 + acc(m.accs, 'rest')) * dt); }
    if (h.dead) return;
    if (inp.swap) this.swap();
    if (inp.pot) this.potion();
    const mag = Math.min(1, Math.hypot(inp.mx, inp.mz)), stick = mag > 0.2, sdir = Math.atan2(inp.mx, inp.mz), free = h.whiff <= 0 && h.lockT <= 0 && !h.dash && h.slideT <= 0;
    if (free && inp.s1) this.skill(0); else if (free && inp.s2) this.skill(1);
    let vx = 0, vz = 0; h.moving = false;
    if (h.dash) {
      vx = h.dash.vx; vz = h.dash.vz; h.dash.t -= dt; if (h.dash.t <= 0) h.dash = null;
    } else if (h.slideT > 0) {
      const v = (SLIDE_D * (1 + acc(me.accs, 'slide'))) / SLIDE_T; vx = Math.sin(h.slideDir) * v; vz = Math.cos(h.slideDir) * v; h.slideT -= dt;
      for (const m of this.mobs) if (!m.dead && m.bornT <= 0 && m.hurt <= 0.01 && Math.hypot(m.x - h.x, m.z - h.z) < m.r + 1.2 && m.y < 1.6) { if (this.damage(m, me, 1.5, 'slide') > 0) { h.slideHit = true; this.gauge = Math.min(GAUGE, this.gauge + 6); } }
      if (h.slideT <= 0) { if (h.slideHit) h.chainT = 0.6; else { h.whiff = WHIFF; this.ev.push({ t: 'whiff' }); } }
    } else if (h.ground) {
      const can = h.whiff <= 0 && h.lockT <= 0;
      if (can && stick) { const sp = k.speed * mag * (h.atkT > 0 ? 0.25 : 1); vx = Math.sin(sdir) * sp; vz = Math.cos(sdir) * sp; if (h.atkT <= 0) { h.dir = sdir; h.moving = true; } }
      if (can && this.bufJ > 0) { this.bufJ = 0; h.vy = k.jump; h.ground = false; h.atkT = 0; h.air = ''; h.airN = 0; h.airJump = false; this.ev.push({ t: 'jump', x: h.x, z: h.z }); }
      else if (can && h.atkT <= 0 && (this.bufA > 0 || inp.atk)) { this.bufA = 0; this.attack(h.chainT > 0 ? 2 : h.comboT > 0 && h.combo < 3 ? h.combo + 1 : 1); h.chainT = 0; }
    } else {
      // 공중
      if (h.air === 'dive') { h.vy = Math.min(h.vy, -26); }
      else if (h.air === 'slide') { const v = 9; vx = Math.sin(h.slideDir) * v; vz = Math.cos(h.slideDir) * v; h.vy = Math.min(h.vy, -15); }
      else {
        if (stick) { const sp = k.speed * 0.85 * mag; vx = Math.sin(sdir) * sp; vz = Math.cos(sdir) * sp; h.dir = sdir; }
        // 실피: 공중에서 한 번 더 (공중 대시)
        if (this.bufJ > 0 && k.id === 'silphy' && !h.airJump) { this.bufJ = 0; h.airJump = true; h.vy = k.jump * 0.8; this.ev.push({ t: 'jump', x: h.x, z: h.z }); }
        if (this.bufA > 0 && h.lockT <= 0) {
          this.bufA = 0;
          const near = this.mobs.filter((m) => !m.dead && m.y > 1 && Math.hypot(m.x - h.x, m.z - h.z) < 3.4 + m.r && Math.abs(m.y - h.y) < 2.6).sort((a, b) => Math.hypot(a.x - h.x, a.z - h.z) - Math.hypot(b.x - h.x, b.z - h.z))[0];
          if (stick && mag > 0.35) { h.air = 'slide'; h.slideDir = sdir; h.dir = sdir; h.slideHit = false; }
          else if (near && h.airN < 3) {
            // 공중 베기: 가까운 적 쪽으로 살짝 끌려가 빗나감을 줄인다
            h.airN++; h.dir = Math.atan2(near.x - h.x, near.z - h.z); const d = Math.hypot(near.x - h.x, near.z - h.z), pull = Math.max(0, d - near.r - 1) * 0.6; h.x += Math.sin(h.dir) * pull; h.z += Math.cos(h.dir) * pull; h.vy = Math.max(h.vy, 4.5);
            h.combo = ((h.airN - 1) % 3) + 1; h.atkLen = k.swing[0]; h.atkT = h.atkLen; h.struck = true; this.ev.push({ t: 'airslash', x: h.x, z: h.z }); this.ev.push({ t: 'swing', n: h.combo, x: h.x, z: h.z, dir: h.dir, r: k.far ? 2.6 : k.reach, elem: k.elem, who: k.id, far: false });
            let any = false; for (const m of this.mobs) if (!m.dead && m.y > 0.8 && Math.hypot(m.x - h.x, m.z - h.z) < 2.8 + m.r) any = this.damage(m, me, 1.25, 'air') > 0 || any;
            if (any) this.hitstop = 0.04;
          } else { h.air = 'dive'; h.vx = h.vz = 0; }
        }
      }
      h.vy -= k.gravity * dt; h.y += h.vy * dt;
      if (h.y <= 0) this.land();
    }
    // 기본 공격: 맞는 순간
    if (h.atkT > 0) { h.atkT -= dt; if (!h.struck && h.atkLen - h.atkT >= STRIKE) { h.struck = true; this.strike(); } if (h.atkT <= 0) h.comboT = 0.5; }
    const before = h.x; h.x += vx * dt; h.z += vz * dt; h.vx = vx; h.vz = vz; h.walk += Math.hypot(vx, vz) * dt;
    const lo = this.lock ? this.lock[0] : 0.8, hi = this.lock ? this.lock[1] : this.w - 0.8; h.x = Math.min(hi, Math.max(lo, h.x)); h.z = Math.min(DEPTH, Math.max(-DEPTH, h.z));
    // 몸으로 막는 적: 슬라이딩 · 스킬 이동은 지나간다
    if (!(h.slideT > 0 || h.dash?.free || h.y > 1)) for (const m of this.mobs) if (!m.dead && m.y < 1 && m.bornT <= 0) { const d = Math.hypot(h.x - m.x, h.z - m.z), need = m.r + 0.35; if (d < need && d > 0.001) { h.x += ((h.x - m.x) / d) * (need - d); h.z += ((h.z - m.z) / d) * (need - d); } }
    void before;
  }
  private land(): void {
    const h = this.hero, me = this.me; h.y = 0; h.vy = 0; h.ground = true; h.atkT = 0;
    if (h.air === 'dive') {
      const r = DIVE_R * (1 + acc(me.accs, 'dive')); let any = false;
      for (const m of this.mobs) if (!m.dead && Math.hypot(m.x - h.x, m.z - h.z) < r + m.r && m.y < 2.2) any = this.damage(m, me, 1.8, 'dive') > 0 || any;
      this.ev.push({ t: 'dive', x: h.x, z: h.z, r, elem: me.k.elem, hit: any }); if (any) this.hitstop = 0.08; else { h.whiff = WHIFF; this.ev.push({ t: 'whiff' }); }
    } else if (h.air === 'slide') { h.slideT = SLIDE_T; h.iframe = Math.max(h.iframe, 0.25); h.slideHit = false; this.ev.push({ t: 'slide', x: h.x, z: h.z, dir: h.slideDir }); }
    else this.ev.push({ t: 'land', x: h.x, z: h.z });
    h.air = ''; h.airN = 0;
  }
  /** 조준: 고정한 적이 닿는 거리 안에 있으면 그 적, 아니면 가까운 적 (앞쪽을 조금 더 친다) */
  aim(range: number): Mob | null {
    const h = this.hero, t = this.target; let best: Mob | null = null, bd = 1e9;
    if (t && !t.dead && t.bornT <= 0 && Math.hypot(t.x - h.x, t.z - h.z) - t.r <= range) return t;
    for (const m of this.mobs) { if (m.dead || m.bornT > 0) continue; const d = Math.hypot(m.x - h.x, m.z - h.z) - m.r; if (d > range) continue; const s = d + Math.abs(turn(Math.atan2(m.x - h.x, m.z - h.z) - h.dir)) * 0.8; if (s < bd) { bd = s; best = m; } }
    return best;
  }
  private attack(n: number): void {
    const h = this.hero, k = this.me.k, t = this.aim(k.far ? k.reach + 2 : k.reach + 2.2);
    if (t) { h.dir = Math.atan2(t.x - h.x, t.z - h.z); if (!k.far) { const d = Math.hypot(t.x - h.x, t.z - h.z) - t.r - k.reach * 0.75; if (d > 0) { h.x += Math.sin(h.dir) * Math.min(d, 1.2); h.z += Math.cos(h.dir) * Math.min(d, 1.2); } } }
    h.combo = n; h.atkLen = k.swing[n - 1]; h.atkT = h.atkLen; h.struck = false;
    this.ev.push({ t: 'swing', n, x: h.x, z: h.z, dir: h.dir, r: k.far ? 1.2 : k.reach, elem: k.elem, who: k.id, far: !!k.far });
  }
  private strike(): void {
    const h = this.hero, me = this.me, k = me.k, mul = k.mul[h.combo - 1] * (h.combo === 3 ? 1 + acc(me.accs, 'chain') : 1);
    if (k.far) {
      const t = this.aim(k.reach + 2), dir = t ? Math.atan2(t.x - h.x, t.z - h.z) : h.dir, v = 17;
      this.shots.push({ x: h.x + Math.sin(dir) * 0.6, y: t && t.y > 1 ? t.y : 0.9, z: h.z + Math.cos(dir) * 0.6, vx: Math.sin(dir) * v, vz: Math.cos(dir) * v, r: h.combo === 3 ? 0.7 : 0.45, dmg: 0, elem: k.elem, mine: true, life: (k.reach + 3) / v, mul, n: h.combo });
      this.ev.push({ t: 'shot', x: h.x, z: h.z, mine: true, elem: k.elem }); return;
    }
    let any = false;
    for (const m of this.mobs) {
      if (m.dead || m.bornT > 0 || m.y - h.y > AIR_H) continue;
      const d = Math.hypot(m.x - h.x, m.z - h.z); if (d > k.reach + m.r) continue;
      if (d > m.r + 0.6 && Math.abs(turn(Math.atan2(m.x - h.x, m.z - h.z) - h.dir)) > k.arc) continue;
      any = this.damage(m, me, mul, 'atk', h.combo) > 0 || any;
    }
    if (any) this.hitstop = h.combo === 3 ? 0.08 : 0.04;
  }
  /** 피해를 준다. 돌려주는 값은 들어간 피해 (막혔으면 0) */
  damage(m: Mob, by: Member, mul: number, src: 'atk' | 'air' | 'dive' | 'slide' | 'skill' | 'swap' | 'burn', n = 1, o: { stun?: number; burn?: number; breaks?: boolean } = {}): number {
    if (m.dead || m.bornT > 0) return 0;
    const h = this.hero, b = m.boss, breaks = !!o.breaks || src === 'dive', front = Math.abs(turn(Math.atan2(h.x - m.x, h.z - m.z) - m.dir)) < 1.75;
    let k = mul, weak = 0, blocked = false;
    if (src !== 'burn') {
      // 방패형 · 종지기 골렘: 정면은 막힌다. 내려베기로 깬다
      if ((m.role === 'shield' || b?.rule === 'shield') && m.shieldOff <= 0) {
        if (breaks) { m.shieldOff = b ? 7 : 4.5; m.stun = Math.max(m.stun, b ? 2.4 : 1.4); m.st = 'idle'; m.plan = []; this.ev.push({ t: 'break', x: m.x, z: m.z }); }
        else if (front && m.stun <= 0) { k *= src === 'skill' || src === 'swap' ? 0.45 : 0.1; blocked = true; }
      }
      if (b?.rule === 'back' && m.stun <= 0 && m.st !== 'rest') { if (front) { k *= 0.12; blocked = true; } else { k *= 1.3; weak = 1; } }
      if (b?.rule === 'legs') { if (m.st === 'down') { k *= 1.5; weak = 1; } else { m.poise -= by.atk * mul; k *= 0.35; if (m.poise <= 0) { m.st = 'down'; m.t = 5; m.plan = []; m.poise = m.max * 0.07; this.ev.push({ t: 'bossdown' }); } } }
      if (b?.cycle && (b.rule === 'heads' || b.rule === 'six')) { const a = affinity(by.k.elem, m.elem); if (a > 1) { k *= 1.7; weak = 1; } else if (a < 1) { k *= 0.35; weak = -1; } else k *= 0.6; }
      else { const a = affinity(by.k.elem, m.elem); k *= a; if (!weak) weak = a > 1 ? 1 : a < 1 ? -1 : 0; }
      if (src === 'air' || src === 'dive' || src === 'slide') k *= 1 + acc(by.accs, 'air');
      if (by.hp >= by.max) k *= 1 + acc(by.accs, 'full'); if (by.hp < by.max * 0.3) k *= 1 + acc(by.accs, 'brink');
      k *= 0.93 + this.rnd() * 0.14;
    }
    const dmg = Math.max(1, Math.round(by.atk * k * DIFF[this.diff].deal));
    m.hp -= dmg; m.hurt = 0.14;
    if (blocked) this.ev.push({ t: 'block', x: m.x, z: m.z });
    if (src !== 'burn') {
      if (o.stun && !blocked) m.stun = Math.max(m.stun, b ? o.stun * 0.4 : o.stun);
      if (o.burn) m.burn = Math.max(m.burn, o.burn);
      if (!b && !blocked && m.st !== 'act') { const d = Math.hypot(m.x - h.x, m.z - h.z) || 1, push = n === 3 || src === 'dive' ? 1.3 : 0.35; m.x += ((m.x - h.x) / d) * push; m.z += ((m.z - h.z) / d) * push; if (n === 3 && m.st === 'wind' && m.role !== 'rush') { m.st = 'idle'; m.cool = 0.6; } }
      if (!blocked) this.gauge = Math.min(GAUGE, this.gauge + (src === 'skill' || src === 'swap' ? 1.5 : 4) * (1 + acc(by.accs, 'gauge')));
      if (b?.rule === 'far' && Math.hypot(m.x - h.x, m.z - h.z) < 4) m.closeHits++;
      if (!blocked) { this.streak++; this.streakT = STREAK_T; if (this.streak > this.streakMax) this.streakMax = this.streak; }
    }
    const kill = m.hp <= 0;
    this.ev.push({ t: 'hit', x: m.x, y: m.y + (b ? 1.6 : 0.8), z: m.z, dmg, elem: by.k.elem, kill, big: n === 3 || src === 'dive' || src === 'swap', boss: !!b, weak: blocked ? -2 : weak });
    if (kill) this.kill(m, by);
    return blocked ? 0 : dmg;
  }
  private kill(m: Mob, by: Member): void {
    m.hp = 0; m.dead = true; m.deadT = 0; m.plan = []; if (this.target === m) this.target = null; this.kills++; this.exp += foeExp(this.lv, !!m.boss); this.gauge = Math.min(GAUGE, this.gauge + 8 * (1 + acc(by.accs, 'gauge')));
    this.ev.push({ t: 'die', mob: m }); this.hitstop = Math.max(this.hitstop, 0.08);
    if (m.boss) { this.tells = []; this.shots = this.shots.filter((s) => s.mine); for (const o of this.mobs) if (!o.dead && o !== m) { o.dead = true; o.hp = 0; this.ev.push({ t: 'die', mob: o }); } }
  }

  // ── 교대 · 스킬 · 물약 ──
  /** 큰 공격이 곧 온다 (엇갈림이 되는 순간) */
  private incoming(): boolean {
    const h = this.hero;
    for (const t of this.tells) if (!t.done && t.big && t.t <= CROSS && t.t > 0) return true;
    for (const m of this.mobs) if (!m.dead && m.st === 'wind' && m.t <= CROSS && (m.role === 'rush' || m.role === 'fly' || m.role === 'shield') && Math.hypot(m.x - h.x, m.z - h.z) < 9) return true;
    for (const s of this.shots) if (!s.mine && Math.hypot(s.x - h.x, s.z - h.z) < Math.hypot(s.vx, s.vz) * CROSS + 0.6) return true;
    return false;
  }
  swap(forced = false): boolean {
    const h = this.hero, from = this.me; if (this.party.length < 2 || (!forced && (this.swapCd > 0 || h.dead))) return false;
    let next = -1; for (let i = 1; i < this.party.length; i++) { const j = (this.cur + i) % this.party.length; if (!this.party[j].down) { next = j; break; } }
    if (next < 0) return false;
    const cross = !forced && this.incoming(), full = !forced && this.gauge >= GAUGE;
    from.restTo = from.hp + (from.max - from.hp) * 0.5; this.cur = next; const to = this.me; to.restTo = to.hp;
    this.swapCd = SWAP_CD; h.iframe = Math.max(h.iframe, (forced ? 1.2 : 0.3) + acc(to.accs, 'veil')); h.atkT = 0; h.combo = 0; h.comboT = 0; h.whiff = 0; h.hurtT = 0; h.dead = false;
    this.ev.push({ t: 'swap', from: from.id, to: to.id, full, forced });
    if (cross) { this.slowT = 1 + acc(to.accs, 'cross'); this.gauge = Math.min(GAUGE, this.gauge + 20); this.ev.push({ t: 'cross' }); }
    if (full) { this.gauge = 0; this.cutT = 0.4; this.pendSwap = to; h.iframe = Math.max(h.iframe, 1); this.ev.push({ t: 'cut', who: to.id }); }
    return true;
  }
  private skill(i: 0 | 1): void {
    const h = this.hero, me = this.me, s = me.skills[i]; if (me.cd[i] > 0) return;
    me.cd[i] = s.cd * (1 - acc(me.accs, 'cool')); h.lockT = s.lock; h.atkT = 0; h.cast = 0.5; h.castShape = s.shape;
    const t = this.aim(10); if (t) h.dir = Math.atan2(t.x - h.x, t.z - h.z);
    if (s.move) { let d = s.move.dist; if (s.move.toTarget && t) d = Math.min(d + 3, Math.max(0.5, Math.hypot(t.x - h.x, t.z - h.z))); h.dash = { vx: (Math.sin(h.dir) * d) / s.move.sec, vz: (Math.cos(h.dir) * d) / s.move.sec, t: s.move.sec, free: !!s.move.free, shape: s.shape }; if (s.move.free) h.iframe = Math.max(h.iframe, s.move.sec + 0.1); }
    if (s.heal) this.heal(me, me.max * s.heal);
    this.ev.push({ t: 'skill', who: me.id, id: s.id, shape: s.shape, x: h.x, z: h.z, dir: h.dir, elem: me.k.elem });
    this.castHits(me, s.hits, false, t);
  }
  private castHits(who: Member, hits: Hit[], swap: boolean, t: Mob | null = this.aim(10)): void {
    const h = this.hero; if (swap && t) h.dir = Math.atan2(t.x - h.x, t.z - h.z);
    for (const hit of hits) this.pend.push({ at: hit.t, hit, x: t ? t.x : h.x + Math.sin(h.dir) * (hit.dist ?? 3), z: t ? t.z : h.z + Math.cos(h.dir) * (hit.dist ?? 3), who, swap });
  }
  private stepPend(dt: number): void {
    const h = this.hero;
    for (let i = this.pend.length - 1; i >= 0; i--) {
      const p = this.pend[i]; if ((p.at -= dt) > 0) continue; this.pend.splice(i, 1);
      const q = p.hit, cx = q.at === 'self' ? h.x : q.at === 'front' ? h.x + Math.sin(h.dir) * (q.dist ?? 2) : p.x, cz = q.at === 'self' ? h.z : q.at === 'front' ? h.z + Math.cos(h.dir) * (q.dist ?? 2) : p.z;
      this.ev.push({ t: 'boom', x: cx, z: cz, r: q.r, len: q.len ?? 0, dir: h.dir, elem: p.who.k.elem });
      for (const m of this.mobs) {
        if (m.dead || m.bornT > 0) continue;
        if (q.len) { const dx = m.x - h.x, dz = m.z - h.z, along = dx * Math.sin(h.dir) + dz * Math.cos(h.dir), side = Math.abs(dx * Math.cos(h.dir) - dz * Math.sin(h.dir)); if (along < -0.5 || along > q.len + m.r || side > q.r + m.r) continue; }
        else if (Math.hypot(m.x - cx, m.z - cz) > q.r + m.r) continue;
        this.damage(m, p.who, q.mul, p.swap ? 'swap' : 'skill', 1, { stun: q.stun, burn: q.burn, breaks: q.breaks });
        if (q.pull && !m.boss && !m.dead) { m.x += (cx - m.x) * 0.55; m.z += (cz - m.z) * 0.55; }
      }
    }
  }
  heal(m: Member, n: number): void { const was = m.hp; m.hp = Math.min(m.max, m.hp + n); if (m.hp > was) this.ev.push({ t: 'heal', n: Math.round(m.hp - was) }); }
  private potion(): void { const me = this.me; if (this.potions <= 0 || me.hp >= me.max || this.hero.dead) return; this.potions--; this.heal(me, me.max * 0.45 * (1 + acc(me.accs, 'potion'))); this.ev.push({ t: 'potion' }); }
  /** 기사가 맞는다 */
  hurt(dmg: number, elem: Elem, x: number, z: number): boolean {
    const h = this.hero, me = this.me; if (h.iframe > 0 || h.dead || this.over || this.cutT > 0) return false;
    const n = Math.max(1, Math.round(dmg * DIFF[this.diff].take * affinity(elem, me.k.elem) * (1 - acc(me.accs, 'guard'))));
    me.hp -= n; this.hurts++; this.streak = 0; this.streakT = 0; h.hurtT = 0.3; h.iframe = 0.7; h.atkT = 0; h.combo = 0; this.ev.push({ t: 'hurt', dmg: n, x: h.x, z: h.z });
    const d = Math.hypot(h.x - x, h.z - z) || 1; h.x += ((h.x - x) / d) * 0.6; h.z += ((h.z - z) / d) * 0.6;
    if (me.hp <= 0) { me.hp = 0; me.down = true; this.ev.push({ t: 'down', who: me.id }); if (!this.swap(true)) { h.dead = true; this.over = true; this.ev.push({ t: 'over' }); } }
    return true;
  }

  // ── 적 ──
  private busy(): number { let n = 0; for (const m of this.mobs) if (!m.dead && !m.boss && (m.st === 'wind' || m.st === 'act')) n++; return n; }
  private stepMob(m: Mob, dt: number): void {
    if (m.dead) return;
    const h = this.hero; m.hurt = Math.max(0, m.hurt - dt); m.shieldOff = Math.max(0, m.shieldOff - dt);
    if (m.bornT > 0) { m.bornT -= dt; return; }
    if (m.burn > 0) { m.burn -= dt; if ((m.burnAt -= dt) <= 0) { m.burnAt = 0.5; this.damage(m, this.me, 0.22, 'burn'); if (m.dead) return; } }
    if (m.stun > 0) { m.stun -= dt; if (m.role === 'fly' || m.fly) m.y = Math.max(0.3, m.y - 6 * dt); return; }
    const dx = h.x - m.x, dz = h.z - m.z, d = Math.hypot(dx, dz) || 0.001, to = Math.atan2(dx, dz);
    if (m.boss) { this.stepBoss(m, dt, d, to); return; }
    const go = (dir: number, sp: number): void => { m.x += Math.sin(dir) * sp * dt; m.z += Math.cos(dir) * sp * dt; m.walk += sp * dt; };
    const token = this.busy() < DIFF[this.diff].token;
    m.cool = Math.max(0, m.cool - dt); m.t -= dt;
    if (m.role === 'rush') {
      if (m.st === 'idle') { m.dir = to; if (d > 6) go(to, m.speed); else if (d < 3) go(to + Math.PI, m.speed * 0.6); if (d < 7.5 && m.cool <= 0 && token) { m.st = 'wind'; m.t = 0.6; m.tx = Math.sin(to); m.tz = Math.cos(to); } }
      else if (m.st === 'wind') { if (m.t > 0.25) { m.dir = to; m.tx = Math.sin(to); m.tz = Math.cos(to); } if (m.t <= 0) { m.st = 'act'; m.t = 0.55; m.hitHero = false; } }
      else if (m.st === 'act') { m.x += m.tx * 13 * dt; m.z += m.tz * 13 * dt; m.walk += 13 * dt; if (!m.hitHero && d < m.r + 0.7 && h.y < 1) m.hitHero = this.hurt(m.atk, m.elem, m.x, m.z) || m.hitHero; if (m.t <= 0) { m.st = 'rest'; m.t = 1; } }
      else if (m.t <= 0) { m.st = 'idle'; m.cool = 0.8 + this.rnd(); }
    } else if (m.role === 'shield') {
      if (m.st === 'idle') { m.dir += turn(to - m.dir) * Math.min(1, dt * 3.2); if (d > 1.9) go(to, m.speed); else if (m.cool <= 0 && token) { m.st = 'wind'; m.t = 0.55; } }
      else if (m.st === 'wind') { if (m.t <= 0) { m.st = 'rest'; m.t = 1.1; this.ev.push({ t: 'strike', x: m.x + Math.sin(m.dir) * 1.2, z: m.z + Math.cos(m.dir) * 1.2, r: 1.5, elem: m.elem, k: 'cone' }); if (d < 2.5 + m.r && Math.abs(turn(to - m.dir)) < 1.2 && h.y < 1) this.hurt(m.atk, m.elem, m.x, m.z); } }
      else if (m.t <= 0) { m.st = 'idle'; m.cool = 0.9 + this.rnd(); }
    } else if (m.role === 'shoot') {
      if (m.st === 'idle') { m.dir = to; if (d < 5) go(to + Math.PI, m.speed); else if (d > 9.5) go(to, m.speed); else go(to + Math.PI / 2 * (m.n % 2 ? 1 : -1), m.speed * 0.4); if (m.cool <= 0 && d < 12 && token) { m.st = 'wind'; m.t = 0.5; } }
      else if (m.st === 'wind') { m.dir = to; if (m.t <= 0) { m.st = 'rest'; m.t = 0.5; m.cool = 1.9 + this.rnd(); this.shots.push({ x: m.x + Math.sin(to) * 0.6, y: 0.8, z: m.z + Math.cos(to) * 0.6, vx: Math.sin(to) * 8.5, vz: Math.cos(to) * 8.5, r: 0.4, dmg: m.atk, elem: m.elem, mine: false, life: 2.2, mul: 1, n: 1 }); this.ev.push({ t: 'shot', x: m.x, z: m.z, mine: false, elem: m.elem }); } }
      else if (m.t <= 0) m.st = 'idle';
    } else {
      // 비행형: 떠서 맴돌다가 내려찍고, 잠깐 땅에 머문다
      if (m.st === 'idle') { m.y += (2.3 - m.y) * Math.min(1, dt * 3); m.dir = to; const want = to + (m.n % 2 ? 1.2 : -1.2); if (d > 4.5) go(to, m.speed); else go(want, m.speed * 0.6); if (m.cool <= 0 && d < 6.5 && token) { m.st = 'wind'; m.t = 0.7; m.tx = h.x; m.tz = h.z; this.tells.push({ k: 'circle', x: h.x, z: h.z, r: 1.3, dir: 0, len: 0, t: 0.95, max: 0.95, dmg: m.atk, elem: m.elem, big: false, rr: 0, done: false, hit: false }); } }
      else if (m.st === 'wind') { if (m.t <= 0) { m.st = 'act'; m.t = 0.25; } }
      else if (m.st === 'act') { const k = Math.min(1, dt / Math.max(0.02, m.t)); m.x += (m.tx - m.x) * k; m.z += (m.tz - m.z) * k; m.y += (0.3 - m.y) * k; if (m.t <= 0) { m.st = 'rest'; m.t = 1.4; m.y = 0.3; } }
      else if (m.t <= 0) { m.st = 'idle'; m.cool = 1.4 + this.rnd() * 1.2; }
    }
    const lo = this.lock ? this.lock[0] : 0.8, hi = this.lock ? this.lock[1] : this.w - 0.8; m.x = Math.min(hi, Math.max(lo, m.x)); m.z = Math.min(DEPTH - 0.3, Math.max(-DEPTH + 0.3, m.z));
  }
  private apart(): void {
    for (let i = 0; i < this.mobs.length; i++) for (let j = i + 1; j < this.mobs.length; j++) {
      const a = this.mobs[i], b = this.mobs[j]; if (a.dead || b.dead || a.st === 'act' || b.st === 'act' || Math.abs(a.y - b.y) > 1.2) continue;
      const dx = b.x - a.x, dz = b.z - a.z, d = Math.hypot(dx, dz), need = a.r + b.r; if (d >= need || d < 0.001) continue;
      const k = (need - d) / d / 2, ka = a.boss ? 0 : b.boss ? 2 : 1, kb = b.boss ? 0 : a.boss ? 2 : 1; a.x -= dx * k * ka; a.z -= dz * k * ka; b.x += dx * k * kb; b.z += dz * k * kb;
    }
  }
  // ── 보스 ──
  private tell(k: Tell['k'], x: number, z: number, r: number, t: number, dmg: number, elem: Elem, o: { dir?: number; len?: number; fire?: () => void } = {}): void {
    this.tells.push({ k, x, z, r, dir: o.dir ?? 0, len: o.len ?? 0, t, max: t, dmg, elem, big: true, rr: 0, done: false, hit: false, fire: o.fire }); this.ev.push({ t: 'tell', big: true });
  }
  private stepBoss(m: Mob, dt: number, d: number, to: number): void {
    const h = this.hero, b = m.boss!, hard = this.diff === 2 ? 0.8 : 1;
    if (b.cycle && (m.cycT -= dt) <= 0) { m.cycT = 9; m.cyc = (m.cyc + 1) % b.cycle.length; m.elem = b.cycle[m.cyc]; this.ev.push({ t: 'elem', elem: m.elem }); }
    if (!m.phase2 && m.hp <= m.max * 0.5) { m.phase2 = true; m.plan = []; m.move = null; m.st = 'rest'; m.t = 1.4; m.last = -1; this.tells = []; this.ev.push({ t: 'phase' }); }
    if (b.rule === 'air') { const up = m.st !== 'rest' && m.st !== 'down'; m.fly = up; m.y += ((up ? 2.6 : 0) - m.y) * Math.min(1, dt * 4); }
    if (m.st === 'down') { if ((m.t -= dt) <= 0) { m.st = 'idle'; m.t = 0.6; } return; }
    if (m.st === 'act') {
      m.mt += dt; while (m.plan.length && m.plan[0].at <= m.mt) m.plan.shift()!.f();
      if (!m.plan.length) { m.st = 'rest'; m.t = (m.move?.rest ?? 1.5) * hard; }
      return;
    }
    m.t -= dt;
    if (m.st === 'rest') { if (m.t <= 0) { m.st = 'idle'; m.t = 0.35 + this.rnd() * 0.4; } return; }
    // idle: 기사 쪽으로 걷다가 다음 공격을 고른다
    m.dir += turn(to - m.dir) * Math.min(1, dt * 4);
    const keep = b.rule === 'far' ? 8 : m.r + 2.2;
    if (d > keep + 0.5) { m.x += Math.sin(to) * b.speed * dt; m.z += Math.cos(to) * b.speed * dt; m.walk += b.speed * dt; }
    if (m.t > 0) return;
    const list = m.phase2 ? [...b.moves2, ...b.moves.slice(0, 2)] : b.moves; let i = Math.floor(this.rnd() * list.length); if (i === m.last) i = (i + 1) % list.length;
    if (b.rule === 'far') { const f = list.findIndex((x) => x.k === 'flee'); if (f >= 0 && (d < 4.5 || m.closeHits >= 4) && m.last !== f) i = f; else if (list[i].k === 'flee') i = (i + 1) % list.length; }
    if (list[i].k === 'summon' && this.mobs.filter((x) => !x.dead && !x.boss).length >= 3) i = (i + 1) % list.length;
    m.last = i; this.begin(m, list[i]); void h;
  }
  /** 공격을 시작한다: 예고와 맞는 순간을 차례로 적어 둔다 */
  private begin(m: Mob, mv: Move): void {
    const h = this.hero, tt = (mv.tell ?? 0.8) * (this.diff === 0 ? 1.15 : 1), dmg = m.atk * (mv.mul ?? 1), n = mv.n ?? 1, r = mv.r ?? 2.5, plan: Mob['plan'] = [];
    const at = (t: number, f: () => void): void => { plan.push({ at: t, f }); }, face = (): number => (m.dir = Math.atan2(h.x - m.x, h.z - m.z));
    const clampX = (x: number): number => Math.min(this.w - 1.5, Math.max(1.5, x)), clampZ = (z: number): number => Math.min(DEPTH - 0.5, Math.max(-DEPTH + 0.5, z));
    m.st = 'act'; m.mt = 0; m.move = mv; m.closeHits = 0; this.ev.push({ t: 'bossmove', name: mv.name });
    if (mv.k === 'slam') for (let i = 0; i < n; i++) at(i * 0.55, () => { face(); this.tell('circle', h.x, h.z, r, tt, dmg, m.elem); }), at(i * 0.55 + tt, () => undefined);
    else if (mv.k === 'sweep') at(0, () => { const dir = face(); this.tell('cone', m.x, m.z, r + m.r, tt, dmg, m.elem, { dir }); }), at(tt + 0.1, () => undefined);
    else if (mv.k === 'combo') for (let i = 0; i < 3 * n; i++) at(i * (tt + 0.12), () => { const dir = face(), dd = Math.hypot(h.x - m.x, h.z - m.z), step = Math.min(3.5, Math.max(0, dd - 1.6)); m.x = clampX(m.x + Math.sin(dir) * step); m.z = clampZ(m.z + Math.cos(dir) * step); this.tell('cone', m.x, m.z, r, tt, dmg * (i % 3 === 2 ? 1.3 : 0.8), m.elem, { dir }); }), at(i * (tt + 0.12) + tt, () => undefined);
    else if (mv.k === 'charge' || mv.k === 'slide') for (let i = 0; i < n; i++) at(i * (tt + 0.6), () => { const dir = face(), len = mv.k === 'slide' ? 8 : 12; this.tell('line', m.x, m.z, r, tt, dmg, m.elem, { dir, len, fire: () => { m.x = clampX(m.x + Math.sin(dir) * (len - 1)); m.z = clampZ(m.z + Math.cos(dir) * (len - 1)); } }); }), at(i * (tt + 0.6) + tt + 0.2, () => undefined);
    else if (mv.k === 'ring') for (let i = 0; i < n; i++) at(i * 0.7, () => this.tell('ring', m.x, m.z, r, tt, dmg, m.elem)), at(i * 0.7 + tt + 0.6, () => undefined);
    else if (mv.k === 'rain') for (let i = 0; i < n; i++) at(i * 0.2, () => { const a = this.rnd() * TAU, dd = i === 0 ? 0 : 1.2 + this.rnd() * 3.4; this.tell('circle', clampX(h.x + Math.sin(a) * dd), clampZ(h.z + Math.cos(a) * dd), r, tt, dmg * 0.9, m.elem); }), at(i * 0.2 + tt, () => undefined);
    else if (mv.k === 'leap') for (let i = 0; i < n; i++) at(i * (tt + 0.5), () => { const x = h.x, z = h.z; this.tell('circle', x, z, r, tt, dmg, m.elem, { fire: () => { m.x = clampX(x); m.z = clampZ(z); } }); }), at(i * (tt + 0.5) + tt, () => undefined);
    else if (mv.k === 'shots') at(tt, () => { const dir = face(), spread = n > 8 ? TAU : Math.min(2.4, 0.28 * (n - 1)); for (let i = 0; i < n; i++) { const a = n > 8 ? dir + (TAU * i) / n : dir + (n > 1 ? -spread / 2 + (spread * i) / (n - 1) : 0); this.shots.push({ x: m.x + Math.sin(a) * m.r, y: 0.8, z: m.z + Math.cos(a) * m.r, vx: Math.sin(a) * 10, vz: Math.cos(a) * 10, r: 0.45, dmg: dmg * 0.8, elem: m.elem, mine: false, life: 2.4, mul: 1, n: 1 }); } this.ev.push({ t: 'shot', x: m.x, z: m.z, mine: false, elem: m.elem }); });
    else if (mv.k === 'summon') at(0.5, () => { for (const [i, id] of (mv.foes ?? []).entries()) this.spawn(id, m.x + (i % 2 ? 3 : -3), m.z + (i < 2 ? -2 : 2), true); });
    else if (mv.k === 'flee') at(tt, () => { const away = Math.atan2(m.x - h.x, m.z - h.z), side = m.x < this.w / 2 ? 1 : -1, nx = clampX(m.x + Math.sin(away) * 7), tx = Math.abs(nx - m.x) < 3 ? clampX(m.x + side * 9) : nx; m.x = tx; m.z = clampZ(m.z + Math.cos(away) * 3); m.closeHits = 0; });
    plan.sort((a, b) => a.at - b.at); m.plan = plan;
  }
  private stepTells(dt: number): void {
    const h = this.hero;
    for (let i = this.tells.length - 1; i >= 0; i--) {
      const t = this.tells[i];
      if (!t.done) {
        if ((t.t -= dt) > 0) continue;
        t.done = true; t.fire?.(); this.ev.push({ t: 'strike', x: t.x, z: t.z, r: t.r, elem: t.elem, k: t.k });
        const dx = h.x - t.x, dz = h.z - t.z, d = Math.hypot(dx, dz);
        if (t.k === 'circle') { if (d < t.r + 0.25 && h.y < 1.4) this.hurt(t.dmg, t.elem, t.x, t.z); }
        else if (t.k === 'cone') { if (d < t.r + 0.25 && Math.abs(turn(Math.atan2(dx, dz) - t.dir)) < 1.1 && h.y < 1.4) this.hurt(t.dmg, t.elem, t.x, t.z); }
        else if (t.k === 'line') { const along = dx * Math.sin(t.dir) + dz * Math.cos(t.dir), side = Math.abs(dx * Math.cos(t.dir) - dz * Math.sin(t.dir)); if (along > -0.5 && along < t.len && side < t.r + 0.25 && h.y < 1.2) this.hurt(t.dmg, t.elem, t.x, t.z); }
        if (t.k !== 'ring') this.tells.splice(i, 1);
      } else {
        // 퍼지는 고리: 점프로 넘는다
        t.rr += 9 * dt; const d = Math.hypot(h.x - t.x, h.z - t.z);
        if (!t.hit && Math.abs(d - t.rr) < 0.55 && h.y < 0.7) t.hit = this.hurt(t.dmg, t.elem, t.x, t.z) || t.hit;
        if (t.rr >= t.r) this.tells.splice(i, 1);
      }
    }
  }
  private stepShots(dt: number, fdt: number): void {
    const h = this.hero;
    for (let i = this.shots.length - 1; i >= 0; i--) {
      const s = this.shots[i], k = s.mine ? dt : fdt; s.x += s.vx * k; s.z += s.vz * k; s.life -= k; let gone = s.life <= 0 || s.x < 0 || s.x > this.w || Math.abs(s.z) > DEPTH + 1;
      if (s.mine) { for (const m of this.mobs) { if (m.dead || m.bornT > 0) continue; if (Math.hypot(m.x - s.x, m.z - s.z) < m.r + s.r && Math.abs(m.y + 0.8 - s.y) < 2) { this.damage(m, this.me, s.mul, 'atk', s.n); this.hitstop = Math.max(this.hitstop, s.n === 3 ? 0.06 : 0.03); gone = true; break; } } }
      else if (Math.hypot(h.x - s.x, h.z - s.z) < s.r + 0.4 && h.y < 1.1) { if (this.hurt(s.dmg, s.elem, s.x, s.z) || h.iframe <= 0) gone = true; }
      if (gone) this.shots.splice(i, 1);
    }
  }
  private stepWaves(): void {
    const h = this.hero, alive = this.mobs.some((m) => !m.dead);
    if (this.boss) { if (this.boss.dead && !this.done && this.boss.deadT > 1.6) { this.done = true; this.lock = null; this.ev.push({ t: 'clear' }); } return; }
    if (this.extra) { if (!alive) { this.extra = false; this.lock = null; this.done = this.waves.every((v) => v.s === 2); this.ev.push({ t: 'extra' }); } return; }
    const on = this.waves.find((v) => v.s === 1);
    if (on) { if (!alive) { on.s = 2; this.lock = null; if (this.waves.every((v) => v.s === 2)) { this.done = true; this.ev.push({ t: 'clear' }); } } return; }
    const i = this.waves.findIndex((v) => v.s === 0); if (i < 0) return; const v = this.waves[i];
    if (h.x >= v.at) { v.s = 1; for (const [id, x, z] of v.foes) this.spawn(id, x, z); const xs = v.foes.map((f) => f[1]); this.lock = [Math.max(0.8, Math.min(v.at, ...xs) - 7), Math.min(this.w - 0.8, Math.max(v.at, ...xs) + 5)]; this.ev.push({ t: 'wave', i }); }
  }
}

/** 편성으로 싸울 기사를 만든다 */
export function member(id: KnightId, hp: number, atk: number, o: { hidden?: 0 | 1 | null; accs?: string[]; cur?: number } = {}): Member {
  const k = KNIGHT[id], skills: [Skill, Skill] = [k.skills[0], k.skills[1]]; if (o.hidden === 0 || o.hidden === 1) skills[o.hidden] = k.hidden;
  const now = Math.min(hp, o.cur ?? hp); return { id, k, hp: now, max: hp, atk, skills, cd: [0, 0], down: now <= 0, restTo: now, accs: o.accs ?? [] };
}
