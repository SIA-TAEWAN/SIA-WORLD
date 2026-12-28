/**
 * 엘리멘탈 소환사 전투: 4명 팀 턴제 (PRD '전투'). 정수 계산만 쓰고 난수는 씨앗 Rng 하나 — 같은 씨앗 · 같은 입력이면 기기와 서버가 같은 결과를 낸다.
 *
 *   const b = new Battle(my, fight.waves, seed, { rule });
 *   for (;;) { const u = b.turn(); if (!u) break; const [a, t] = u.side === 0 ? 입력 : b.ai(u); b.act(a, t); }
 *
 * 행동 a: 0 기본 공격 · 1 스킬 · 2 필살기 · 3 필살기 예고(적 보스만). 대상 t 는 유닛 번호(BU.i), 고르지 않는 기술은 −1.
 * 화면은 b.ev 에 쌓이는 사건을 차례로 그린다.
 */
import { CHAR, K, basicOf, edge, hasUlt, statsOf, synOf, GM, type CharDef, type Elem, type Fx, type Gm, type Pas, type PasK, type Rule, type Skill, type Spec, type St, type SynK, type Tg } from './data.ts';
import { Rng } from './rng.ts';

export interface BU {
  i: number; side: 0 | 1; slot: number; c: string; def: CharDef; elem: Elem; st: number; lv: number; tr: number; boss: boolean; big: boolean;
  hp: number; max: number; atk: number; dfn: number; spd: number; crit: number; gfx: string[];
  av: number; gauge: number; cd: number; shield: number;
  burn: number; burnDmg: number; poison: number; poisonT: number; poisonPm: number; stun: number; bind: number; slow: number; atkdn: number; taunt: number;
  defup: number; defupT: number; dmgdn: number; dmgdnT: number; haste: number; hasteT: number; atkup: number; atkupT: number;
  /** 젖음 · 감전 · 출혈 (남은 턴) · 아군이 쓰러져 오른 공격(%) · 켜진 고유 능력 (자기 것 + 덧붙은 것) */
  wet: number; shock: number; bleed: number; avg: number; pas: Pas[];
  /** 격노하는 보스 (지옥) · 격노했나 */
  enr: boolean; mad: boolean;
  rest: boolean; revived: boolean; charging: boolean; dead: boolean;
  /** 보스 기믹 (data.ts GIMMICK): 가진 기믹 · 자기 차례 수 · 원소 방패 (남은 차례) · 반사 태세 (되돌리는 %) · 힘을 모으는 동안 받은 피해 · 졸개를 불렀나 */
  gm: Gm[]; turns: number; ward: number; reflect: number; brk: number; called: boolean;
  /** 체력을 곱해 둔 적 (주간 보스) 의 배수. 보통은 1 */
  raid: number;
}
export type Ev =
  | { t: 'wave'; n: number; of: number }
  | { t: 'turn'; u: number }
  | { t: 'skip'; u: number; why: 'stun' | 'rest' }
  | { t: 'act'; u: number; a: number; name: string }
  | { t: 'hit'; u: number; tg: number; dmg: number; crit: boolean; edge: number; a: number; splash: boolean; hp: number; sh: number }
  | { t: 'dot'; tg: number; dmg: number; k: 'burn' | 'poison' | 'bleed' | 'thorns'; hp: number }
  | { t: 'heal'; tg: number; v: number; hp: number }
  | { t: 'shield'; tg: number; v: number; sh: number }
  | { t: 'st'; tg: number; k: string }
  | { t: 'die'; tg: number }
  | { t: 'revive'; tg: number; hp: number }
  | { t: 'pull'; tg: number; slot: number }
  | { t: 'join'; tg: number }
  | { t: 'end'; win: boolean; why: 'clear' | 'dead' | 'time' };
/** duel = 아레나 (사람의 방어 팀과 싸운다): 팀 조합 효과를 끈다. 같은 속성 배치 보너스는 예전대로다 */
export interface Opts { rule?: Rule; limit?: number; duel?: boolean }
/** dmg = 적에게 준 피해의 합 (주간 보스의 점수) */
export interface Result { win: boolean; rounds: number; deaths: number; ults: number; acts: number; dmg: number }

const ALLY_TG: Tg[] = ['ally', 'allies', 'self', 'frontAllies'];
export const isAllyTg = (tg: Tg): boolean => ALLY_TG.includes(tg);
/** 대상을 직접 골라야 하는 기술인가 */
export const needsTarget = (sk: Skill): boolean => sk.tg === 'one' || sk.tg === 'back1' || sk.tg === 'row' || sk.tg === 'chain';
const pct = (v: number, p: number): number => Math.floor((v * p) / 100);
/** 지금 걸려 있는 상태 (전투 화면의 배지 · 설명). n = 겹 · 남은 턴 */
export function statusOf(u: BU): { k: string; n: number }[] {
  const out: { k: string; n: number }[] = [];
  const put = (k: string, n: number): void => { if (n > 0) out.push({ k, n }); };
  put('charging', u.charging ? 1 : 0); put('ward', u.ward); put('reflect', u.reflect > 0 ? 1 : 0); put('enrage', u.mad ? 1 : 0); put('taunt', u.taunt); put('stun', u.stun); put('burn', u.burn); put('poison', u.poison); put('bind', u.bind); put('slow', u.slow); put('atkdn', u.atkdn);
  put('wet', u.wet); put('shock', u.shock); put('bleed', u.bleed); put('shield', u.shield > 0 ? 1 : 0); put('defup', u.defupT); put('dmgdn', u.dmgdnT); put('haste', u.hasteT); put('atkup', u.atkupT);
  return out;
}

export class Battle {
  units: BU[] = [];
  ev: Ev[] = [];
  wave = 0;
  tick = 0;
  over: 0 | 1 | 2 = 0;
  deaths = 0;
  ults = 0;
  acts = 0;
  cur: BU | null = null;
  /** 켜진 배치 보너스 (원소 → 값) */
  readonly set: Partial<Record<Elem, number>> = {};
  /** 켜진 팀 조합 효과 (data.ts SYN → 값). 배치 보너스와 같이 내 팀에만 */
  readonly syn: Partial<Record<SynK, number>> = {};
  /** 화면의 패배 안내가 읽는 집계 (결과 · 재생 검증에는 쓰지 않는다): 맞은 보스 필살기 · 끊은 횟수 · 반사로 잃은 체력 · 방패에 막힌 공격 */
  /** 적이 잃은 체력의 합 (보호막에 막힌 것은 빼고) */
  private dmgOut = 0;
  readonly tally = { bossUlts: 0, breaks: 0, reflected: 0, warded: 0 };
  private rng: Rng;
  private nid = 0;
  private dark = 0;
  private limit: number;
  private dry: boolean;
  private readonly waves: Spec[][];

  constructor(my: (Spec | null)[], waves: Spec[][], seed: number, opts: Opts = {}) {
    this.rng = new Rng(seed);
    this.waves = waves;
    this.limit = opts.limit && opts.limit > 0 ? opts.limit : opts.rule === 'time' ? 20 : K.limit;
    this.dry = opts.rule === 'dry';
    // 배치 보너스 · 팀 조합 효과: 편성 화면과 같은 계산 (data.ts synOf)
    const combo = synOf(my.slice(0, K.team).filter((s): s is Spec => !!s && !!CHAR[s.c]).map((s) => s.c));
    Object.assign(this.set, combo.set);
    // 아레나 (duel) 에서는 조합 효과를 켜지 않는다: 방어 팀에는 없는 것이라 공격 쪽만 세져서 점수의 균형이 깨진다 (scripts/arena-sim.ts)
    if (!opts.duel) Object.assign(this.syn, combo.on);
    my.slice(0, K.team).forEach((s, slot) => { if (s) this.add(s, 0, slot); });
    for (const u of this.units) {
      if (this.set.nature) { u.max = pct(u.max, 100 + this.set.nature); u.hp = u.max; }
      // 조합 효과: 몬스터 무리 (몬스터의 체력 · 공격) · 집중 사격 (원거리의 공격) · 기습 (치명타) · 기사단 (기사의 시작 게이지)
      if (this.syn.pack && u.def.kind === 'mob') { u.max = pct(u.max, 100 + this.syn.pack); u.hp = u.max; u.atk = pct(u.atk, 100 + this.syn.pack); }
      if (this.syn.snipe && u.def.role === 'ranged') u.atk = pct(u.atk, 100 + this.syn.snipe);
      if (this.syn.blitz) u.crit += this.syn.blitz;
      if (this.syn.order && u.def.kind === 'knight') u.gauge += this.syn.order;
      if (this.set.light) u.shield += pct(u.max, this.set.light);
      this.gearStart(u);
    }
    for (const u of this.units.slice()) this.enter(u);
    this.spawn(0);
  }
  /**
   * 장비 · 초월이 전투 시작 때 주는 것 (보호막 15% · 게이지 30%). 그 유닛의 것이라 양쪽 모두 받는다 — 아레나의 방어 팀 · 연습 상대도
   * (스테이지 · 탑 · 던전의 적은 장비도 초월도 없어 달라지지 않는다). 세트 효과는 내 팀의 것이라 여기 없다.
   */
  private gearStart(u: BU): void {
    if (u.gfx.includes('shield')) u.shield += pct(u.max, 15);
    if (u.gfx.includes('gauge')) u.gauge += 30;
    if (u.tr >= 5) u.gauge += 30;
    u.gauge = Math.min(100, u.gauge);
  }

  private add(s: Spec, side: 0 | 1, slot: number): void {
    const def = CHAR[s.c];
    const t = statsOf(s);
    this.units.push({
      i: this.nid++, side, slot, c: s.c, def, elem: def.elem, st: s.st, lv: s.lv, tr: s.tr ?? 0, boss: !!s.boss, big: !!s.big,
      hp: t.hp, max: t.hp, atk: t.atk, dfn: t.def, spd: t.spd, crit: t.crit, gfx: t.fx,
      av: 0, gauge: 0, cd: 0, shield: 0,
      burn: 0, burnDmg: 0, poison: 0, poisonT: 0, poisonPm: 10, stun: 0, bind: 0, slow: 0, atkdn: 0, taunt: 0,
      defup: 0, defupT: 0, dmgdn: 0, dmgdnT: 0, haste: 0, hasteT: 0, atkup: 0, atkupT: 0,
      wet: 0, shock: 0, bleed: 0, avg: 0, pas: side === 0 || s.pas ? [def.pas, ...(s.ex ?? [])] : [...(s.ex ?? [])],
      enr: side === 1 && !!s.enr, mad: false,
      rest: false, revived: false, charging: false, dead: false,
      raid: side === 1 && s.raid && s.raid > 1 ? Math.floor(s.raid) : 1,
      gm: side === 1 && Array.isArray(s.gm) ? s.gm : [], turns: 0, ward: 0, reflect: 0, brk: 0, called: false,
    });
  }
  private spawn(n: number): void {
    this.units = this.units.filter((u) => u.side === 0);
    this.wave = n;
    this.waves[n].slice(0, K.team).forEach((s, slot) => this.add(s, 1, slot));
    this.ev.push({ t: 'wave', n, of: this.waves.length });
    const foes = this.alive(1);
    for (const u of foes) this.gearStart(u);
    for (const u of foes) this.enter(u);
  }
  /** 전투(적은 웨이브)에 들어설 때 켜지는 고유 능력: 보호막 · 먼저 움직이기 */
  private enter(u: BU): void {
    for (const p of u.pas) {
      if (p.k === 'shield') for (const x of p.team ? this.alive(u.side) : [u]) x.shield += pct(x.max, p.v ?? 0);
      if (p.k === 'first') u.av += Math.floor((K.ready * (p.v ?? 0)) / 100);
    }
  }
  private pas(u: BU, k: PasK): Pas[] { return u.pas.filter((p) => p.k === k); }
  /** 그 상태가 걸려 있나 */
  hasSt(u: BU, k: St): boolean { return u[k] > 0; }
  private immune(u: BU, k: string): boolean { return u.pas.some((p) => p.k === 'immune' && (p.st as string[] | undefined)?.includes(k)); }
  get waveCount(): number { return this.waves.length; }
  get round(): number { return Math.floor(this.tick / K.roundTicks) + 1; }
  get roundLimit(): number { return this.limit; }
  unit(i: number): BU | undefined { return this.units.find((u) => u.i === i); }
  alive(side: number): BU[] { return this.units.filter((u) => u.side === side && !u.dead); }

  speed(u: BU): number {
    let p = 100 + u.haste - (u.slow > 0 ? K.slowPct : 0) + (u.mad ? K.xEnrSpd : 0);
    if (u.side === 0 && this.set.wind) p += this.set.wind;
    if (u.side === 1 && this.set.gravity) p -= this.set.gravity;
    return Math.max(10, pct(u.spd, p));
  }
  attack(u: BU): number {
    let p = 100 + u.atkup + u.avg - (u.atkdn > 0 ? K.atkdnPct : 0) + (u.mad ? K.xEnrAtk : 0);
    if (u.side === 0 && this.set.dark) p += this.set.dark * this.dark;
    if (this.pas(u, 'rage').length) p += Math.floor((100 - Math.floor((Math.max(0, u.hp) * 100) / u.max)) / 2);
    return Math.max(1, pct(u.atk, p));
  }
  private defense(u: BU): number { return pct(u.dfn, 100 + u.defup); }
  private afflicted(u: BU): boolean { return u.burn > 0 || u.poison > 0 || u.stun > 0 || u.bind > 0 || u.slow > 0 || u.atkdn > 0 || u.shock > 0 || u.bleed > 0; }

  /** 다음에 행동할 유닛 (기절 · 쉬는 턴은 안에서 넘긴다). 전투가 끝났으면 null */
  turn(): BU | null {
    for (let guard = 0; guard < 200000; guard++) {
      if (this.over) return null;
      let best: BU | null = null;
      for (const u of this.units) if (!u.dead && u.av >= K.ready && (!best || u.av > best.av)) best = u;
      if (!best) { this.step(); continue; }
      best.av -= K.ready;
      if (this.begin(best)) { this.cur = best; this.ev.push({ t: 'turn', u: best.i }); return best; }
    }
    this.end(false, 'time');
    return null;
  }
  private step(): void {
    this.tick++;
    if (this.tick % K.roundTicks === 0) {
      if (this.tick / K.roundTicks >= this.limit) { this.end(false, 'time'); return; }
      // 물 배치 보너스: 턴마다 가장 약한 아군 회복
      if (this.set.water) {
        const low = this.lowest(this.alive(0).filter((u) => u.hp < u.max));
        if (low) this.heal(low, pct(low.max, this.set.water));
      }
    }
    for (const u of this.units) if (!u.dead) u.av += this.speed(u);
  }
  private lowest(list: BU[]): BU | null {
    let best: BU | null = null;
    for (const u of list) if (!best || u.hp * best.max < best.hp * u.max) best = u;
    return best;
  }
  /** 턴 시작: 지속 피해 · 회복. 행동할 수 있으면 true */
  private begin(u: BU): boolean {
    if (u.burn > 0) { this.loss(u, u.burnDmg, 'burn'); u.burn--; }
    if (!u.dead && u.poison > 0) {
      let d = Math.floor((Math.floor(u.max / u.raid) * u.poison * u.poisonPm) / 1000);
      if (u.boss) d = Math.floor(d / 2);
      this.loss(u, Math.max(1, d), 'poison');
      if (--u.poisonT <= 0) u.poison = 0;
    }
    if (u.dead) { this.check(); return false; }
    if (u.gm.length) this.stance(u);
    if (u.elem === 'nature' && u.hp < u.max) this.heal(u, pct(u.max, 2));
    if (u.gfx.includes('regen') && u.hp < u.max) this.heal(u, pct(u.max, 3));
    // 고유 능력: 자기 턴마다 가장 약한 아군을 회복시킨다
    for (const p of this.pas(u, 'mend')) { const low = this.lowest(this.alive(u.side).filter((x) => x.hp < x.max)); if (low) this.heal(low, pct(low.max, p.v ?? 0)); }
    if (u.rest) { u.rest = false; this.ev.push({ t: 'skip', u: u.i, why: 'rest' }); this.finish(u); return false; }
    if (u.stun > 0) { u.stun--; this.ev.push({ t: 'skip', u: u.i, why: 'stun' }); this.finish(u); return false; }
    return true;
  }
  /** 보스 기믹: 자기 차례가 올 때마다 태세를 바꾼다 (방패 · 반사는 정해진 차례에 켜지고, 반사는 다음 차례에 풀린다) */
  private stance(u: BU): void {
    u.turns++;
    if (u.reflect > 0) { u.reflect = 0; this.ev.push({ t: 'st', tg: u.i, k: 'reflectoff' }); }
    if (u.ward > 0 && --u.ward === 0) this.ev.push({ t: 'st', tg: u.i, k: 'wardoff' });
    for (const g of u.gm) {
      if (g.at === undefined || !g.every || u.turns < g.at || (u.turns - g.at) % g.every !== 0) continue;
      if (g.k === 'ward') { u.ward = GM.ward.turns; this.ev.push({ t: 'st', tg: u.i, k: 'ward' }); }
      if (g.k === 'reflect') { u.reflect = g.v; this.ev.push({ t: 'st', tg: u.i, k: 'reflect' }); }
    }
  }
  /** 보스 기믹: 빈 자리에 졸개를 부른다 (한 번) */
  private callIn(d: BU, g: Gm): void {
    d.called = true;
    const used = this.alive(d.side).map((x) => x.slot);
    let said = false;
    for (const s of g.add ?? []) {
      const slot = [0, 1, 2, 3].find((k) => !used.includes(k));
      if (slot === undefined) break;
      if (!said) { said = true; this.ev.push({ t: 'st', tg: d.i, k: 'summon' }); }
      used.push(slot);
      this.add(s, d.side, slot);
      const nu = this.units[this.units.length - 1];
      this.gearStart(nu); this.enter(nu);
      this.ev.push({ t: 'join', tg: nu.i });
    }
  }
  private gmOf(u: BU, k: Gm['k']): Gm | undefined { return u.gm.length ? u.gm.find((g) => g.k === k) : undefined; }
  private loss(u: BU, dmg: number, k: 'burn' | 'poison' | 'bleed' | 'thorns', by: BU | null = null): void {
    if (u.side === 1) this.dmgOut += Math.max(0, Math.min(dmg, u.hp));
    u.hp -= dmg;
    this.ev.push({ t: 'dot', tg: u.i, dmg, k, hp: Math.max(0, u.hp) });
    if (u.hp <= 0) this.kill(u, by);
  }
  private heal(u: BU, v: number): void {
    if (u.dead || v <= 0) return;
    if (u.elem === 'water') v = pct(v, 115);
    if (this.dry) v = Math.floor(v / 2);
    if (u.poison > 0) v = Math.floor(v / 2);
    v = Math.min(v, u.max - u.hp);
    if (v <= 0) return;
    u.hp += v;
    this.ev.push({ t: 'heal', tg: u.i, v, hp: u.hp });
  }
  private kill(d: BU, by: BU | null): boolean {
    const rv = this.pas(d, 'revive')[0];
    if (rv && !d.revived) {
      d.revived = true;
      d.hp = Math.max(1, pct(d.max, rv.v ?? 30));
      this.ev.push({ t: 'revive', tg: d.i, hp: d.hp });
      return false;
    }
    d.hp = 0; d.dead = true; d.shield = 0;
    d.burn = d.poison = d.stun = d.bind = d.slow = d.atkdn = d.taunt = d.wet = d.shock = d.bleed = 0;
    d.defup = d.dmgdn = d.haste = d.atkup = 0; d.charging = false; d.rest = false; d.ward = d.reflect = d.brk = 0;
    this.ev.push({ t: 'die', tg: d.i });
    if (d.side === 0) this.deaths++;
    if (by && !by.dead && by.side !== d.side) {
      if (by.side === 0 && this.set.dark && this.dark < 5) this.dark++;
      if (by.gfx.includes('killgauge')) by.gauge = Math.min(100, by.gauge + 20);
      for (const p of this.pas(by, 'kill')) {
        if (p.gauge) by.gauge = Math.min(100, by.gauge + p.gauge);
        if (p.heal) this.heal(by, pct(by.max, p.heal));
      }
    }
    // 남은 아군의 고유 능력: 공격이 오르거나 (3번까지) 모두에게 보호막
    for (const x of this.alive(d.side)) for (const p of this.pas(x, 'avenge')) {
      if (p.atk && x.avg < p.atk * K.avengeMax) { x.avg += p.atk; this.ev.push({ t: 'st', tg: x.i, k: 'atkup' }); }
      if (p.shield) for (const y of this.alive(d.side)) {
        const add = pct(y.max, p.shield);
        y.shield = Math.min(Math.floor(y.max / 2), y.shield + add);
        this.ev.push({ t: 'shield', tg: y.i, v: add, sh: y.shield });
      }
    }
    return true;
  }
  /** 턴 끝: 대기 · 지속 턴을 줄이고 승패를 본다 */
  private finish(u: BU): void {
    if (u.cd > 0) u.cd--;
    if (u.bind > 0) u.bind--;
    if (u.slow > 0) u.slow--;
    if (u.atkdn > 0) u.atkdn--;
    if (u.taunt > 0) u.taunt--;
    if (u.wet > 0) u.wet--;
    if (u.shock > 0) u.shock--;
    if (u.bleed > 0) u.bleed--;
    if (u.defupT > 0 && --u.defupT === 0) u.defup = 0;
    if (u.dmgdnT > 0 && --u.dmgdnT === 0) u.dmgdn = 0;
    if (u.hasteT > 0 && --u.hasteT === 0) u.haste = 0;
    if (u.atkupT > 0 && --u.atkupT === 0) u.atkup = 0;
    this.check();
  }
  private check(): void {
    if (this.over) return;
    if (this.alive(0).length === 0) return this.end(false, 'dead');
    if (this.alive(1).length === 0) {
      if (this.wave + 1 < this.waves.length) this.spawn(this.wave + 1);
      else this.end(true, 'clear');
    }
  }
  private end(win: boolean, why: 'clear' | 'dead' | 'time'): void {
    if (this.over) return;
    this.over = win ? 1 : 2;
    this.cur = null;
    this.ev.push({ t: 'end', win, why });
  }
  result(): Result { return { win: this.over === 1, rounds: this.round, deaths: this.deaths, ults: this.ults, acts: this.acts, dmg: this.dmgOut }; }

  skillOf(u: BU, a: number): Skill { return a === 1 ? u.def.sk : a === 2 || a === 3 ? u.def.ult : basicOf(u.def); }
  canSkill(u: BU): boolean { return u.cd === 0 && u.bind === 0; }
  canUlt(u: BU): boolean { return hasUlt(u.def, u.st) && u.gauge >= 100 && u.bind === 0; }
  /** 고를 수 있는 대상 (대상을 고르는 기술만) */
  choices(u: BU, sk: Skill): BU[] {
    const foes = this.alive(1 - u.side);
    if (sk.tg === 'row' || sk.tg === 'chain') return foes;
    const taunt = foes.filter((f) => f.taunt > 0);
    if (taunt.length) return taunt;
    if (sk.tg === 'back1') { const back = foes.filter((f) => f.slot >= 2); return back.length ? back : foes; }
    if (u.def.role === 'ranged' || u.def.role === 'support' || u.def.role === 'control' || sk.any) return foes;
    const front = foes.filter((f) => f.slot < 2);
    return front.length ? front : foes;
  }
  legal(u: BU, a: number, t: number): boolean {
    if (this.cur !== u || !Number.isInteger(a) || !Number.isInteger(t)) return false;
    if (a === 3) return u.side === 1 && u.boss && this.canUlt(u) && !u.charging;
    if (a < 0 || a > 2) return false;
    if (a === 1 && !this.canSkill(u)) return false;
    if (a === 2 && !this.canUlt(u)) return false;
    const sk = this.skillOf(u, a);
    return !needsTarget(sk) || this.choices(u, sk).some((x) => x.i === t);
  }

  /** 지금 차례인 유닛의 행동 */
  act(a: number, t: number): void {
    const u = this.cur;
    if (!u || !this.legal(u, a, t)) throw new Error('illegal action');
    this.cur = null;
    this.acts++;
    const sk = this.skillOf(u, a);
    this.ev.push({ t: 'act', u: u.i, a, name: a === 0 ? '' : sk.n });
    if (a === 3) { u.charging = true; u.brk = 0; this.finish(u); return; }
    let pw = 100;
    if (a === 1) { u.cd = K.skillCd + 1; if (u.st >= 2) pw = 120; }
    if (a === 2) {
      u.gauge = 0; u.charging = false;
      if (u.side === 0) this.ults++;
      if (u.st >= 3) pw = pct(pw, 120);
      if (u.st >= 4) pw = pct(pw, 120);
      if (u.tr >= 3) pw = pct(pw, 120);
      // 조합 효과 '군주의 위엄': 내 보스의 필살기
      if (u.side === 0 && this.syn.lords && u.def.kind === 'boss') pw = pct(pw, 100 + this.syn.lords);
      // 보스 기믹 '힘 모으기': 끊지 못한 필살기는 더 세다
      const cg = this.gmOf(u, 'charge');
      if (cg?.pw) pw = pct(pw, 100 + cg.pw);
      if (u.side === 1 && u.boss) this.tally.bossUlts++;
    }
    const kills = this.perform(u, sk, t, a, pw);
    if (a !== 2) u.gauge = Math.min(100, u.gauge + K.gaugeHit);
    if (a === 2 && u.st >= 4 && u.def.kind !== 'mob') for (const x of this.alive(u.side)) this.boon(u, x, { k: 'atkup', v: 10, t: 2 }, 100); // 각성
    if (sk.rest) u.rest = true;
    if (kills > 0 && sk.again && !u.dead) u.av += K.ready;
    if (kills > 0 && sk.refund) u.gauge = Math.min(100, u.gauge + 50);
    this.finish(u);
  }

  private perform(u: BU, sk: Skill, t: number, a: number, pw: number): number {
    let kills = 0;
    if (isAllyTg(sk.tg)) {
      const team = this.alive(u.side);
      const front = team.filter((x) => x.slot < 2);
      for (const f of sk.fx ?? []) {
        if (f.k === 'revive') { this.revive(u, f.v ?? 30); continue; }
        const now = this.alive(u.side);
        const list = sk.tg === 'self' ? [u] : sk.tg === 'ally' ? [this.lowest(now) ?? u] : sk.tg === 'frontAllies' ? (front.length ? front.filter((x) => !x.dead) : now) : now;
        for (const x of list) this.boon(u, x, f, pw);
      }
    } else {
      const hits = Math.max(1, sk.hits ?? 1);
      const mul = pct(sk.mul ?? 0, pw);
      const done = new Map<BU, number>();
      let pulled = false, spread = false;
      const strike = (d: BU): void => {
        if (d.dead || u.dead) return;
        const dmg = mul > 0 ? this.hit(u, d, mul, a, sk, false) : 0;
        done.set(d, (done.get(d) ?? 0) + dmg);
        if (d.dead) kills++;
      };
      const foes = this.alive(1 - u.side);
      const target = this.unit(t);
      if (sk.tg === 'one' || sk.tg === 'back1' || sk.tg === 'low' || sk.tg === 'last') {
        let d: BU | null | undefined = target;
        if (sk.tg === 'low') d = this.lowest(foes);
        if (sk.tg === 'last') d = foes.slice().sort((x, y) => y.slot - x.slot || x.i - y.i)[0];
        if (d) for (let k = 0; k < hits; k++) strike(d);
      } else if (sk.tg === 'rand') {
        for (let k = 0; k < hits; k++) { const live = this.alive(1 - u.side); if (!live.length) break; strike(live[this.rng.int(live.length)]); }
      } else if (sk.tg === 'chain') {
        const list = target ? [target, ...foes.filter((f) => f !== target)] : foes;
        for (const d of list.slice(0, hits)) strike(d);
      } else {
        let list = foes;
        if (sk.tg === 'row' && target) list = foes.filter((f) => (f.slot < 2) === (target.slot < 2));
        if (sk.tg === 'front') { const fr = foes.filter((f) => f.slot < 2); list = fr.length ? fr : foes; }
        for (const d of list) strike(d);
      }
      // 보스 기믹 '힘 모으기': 모으는 동안 스킬 · 필살기로 맞히면 (행동마다 한 번) 끊긴다 — 필살기를 잃고 한 턴 기절
      if (a >= 1) for (const [d, dmg] of done) {
        const cg = !d.dead && d.charging && dmg > 0 ? this.gmOf(d, 'charge') : undefined;
        if (cg && ++d.brk >= cg.v) { d.charging = false; d.gauge = 0; d.brk = 0; d.stun = Math.max(d.stun, 1); this.tally.breaks++; this.ev.push({ t: 'st', tg: d.i, k: 'break' }); }
      }
      // 맞은 적에게 효과 (한 번씩)
      for (const [d, dmg] of done) {
        if (d.dead) continue;
        for (const f of sk.fx ?? []) {
          if (f.k === 'pull') { if (!pulled && this.pull(d)) pulled = true; continue; }
          this.debuff(u, d, f, dmg);
        }
        // 고유 능력: 기본 공격에 상태를 싣는다
        if (a === 0 && dmg > 0) for (const p of this.pas(u, 'onHit')) this.debuff(u, d, { k: p.st![0], p: p.p, t: 2, n: 1 }, dmg);
        // 연계: 화상 걸린 적을 바람 속성이 치면 불이 옆 적 하나에게 번진다 (한 번의 행동에 한 번)
        if (u.elem === 'wind' && dmg > 0 && d.burn > 0 && !spread) {
          const o = this.alive(d.side).filter((x) => x !== d && x.burn === 0 && !this.immune(x, 'burn')).sort((x, y) => x.slot - y.slot || x.i - y.i)[0];
          if (o) { o.burn = d.burn; o.burnDmg = d.burnDmg; spread = true; this.ev.push({ t: 'st', tg: o.i, k: 'burn' }); }
        }
        if (u.side === 0 && dmg > 0) {
          if (this.set.fire) this.debuff(u, d, { k: 'burn', t: 2, v: this.set.fire }, dmg);
          if (this.set.poison) { this.debuff(u, d, { k: 'poison', n: 1 }, dmg); d.poisonPm = Math.max(d.poisonPm, this.set.poison); }
        }
        if (sk.detonate && d.poison > 0 && !d.dead) {
          let x = Math.floor((Math.floor(d.max / d.raid) * d.poison * d.poisonPm) / 1000);
          if (d.boss) x = Math.floor(x / 2);
          this.loss(d, Math.max(1, x), 'poison');
          if (d.dead) kills++;
        }
      }
      // 번개 배치 보너스: 하나를 친 공격이 옆 적에게 튄다 (절반)
      if (u.side === 0 && this.set.lightning && a < 2 && (sk.tg === 'one' || sk.tg === 'back1') && mul > 0 && this.rng.chance(this.set.lightning)) {
        const other = this.alive(1).filter((f) => !done.has(f));
        if (other.length) { const d = other[this.rng.int(other.length)]; this.hit(u, d, Math.floor(mul / 2), a, sk, true); if (d.dead) kills++; }
      }
      if (sk.leech) { let sum = 0; for (const v of done.values()) sum += v; this.heal(u, pct(sum, sk.leech)); }
      // 맞은 쪽의 고유 능력: 가시 (받은 피해의 일부를 되돌린다 — 이것으로 쓰러지지는 않는다) · 반격 (기절해 있으면 못 한다)
      for (const [d, dmg] of done) {
        if (d.dead || dmg <= 0) continue;
        // 보스 기믹 '반사 태세': 준 피해의 일부를 돌려받는다 (가시와 같이 이것으로 쓰러지지는 않는다)
        if (d.reflect > 0 && !u.dead) { const x = Math.min(u.hp - 1, pct(dmg, d.reflect)); if (x > 0) { this.tally.reflected += x; this.loss(u, x, 'thorns'); } }
        for (const p of d.pas) {
          if (u.dead) break;
          if (p.k === 'thorns') { const x = Math.min(u.hp - 1, pct(dmg, p.v ?? 0)); if (x > 0) this.loss(u, x, 'thorns'); }
          if (p.k === 'counter' && d.stun === 0 && this.rng.chance(p.p ?? 0)) {
            this.ev.push({ t: 'st', tg: d.i, k: 'counter' });
            this.hit(d, u, K.counterMul, 0, basicOf(d.def), true);
          }
        }
      }
    }
    for (const f of sk.self ?? []) if (!u.dead) this.boon(u, u, f, pw);
    for (const f of sk.team ?? []) for (const x of this.alive(u.side)) this.boon(u, x, f, pw);
    return kills;
  }
  private hit(u: BU, d: BU, mul: number, a: number, sk: Skill, splash: boolean): number {
    let dmg = pct(this.attack(u), mul);
    const e = sk.weak ? 1 : edge(u.elem, d.elem);
    // 조합 효과 '무지개': 유리한 상성일 때 더 아프다
    dmg = pct(dmg, 100 + (K.edge + (e > 0 && u.side === 0 ? this.syn.prism ?? 0 : 0)) * e);
    dmg = Math.floor((dmg * 100) / (100 + this.defense(d)));
    let bonus = 100;
    if (u.elem === 'poison' && this.afflicted(d)) bonus += 10;
    if (u.elem === 'dark' && d.hp * 2 < d.max) bonus += 15;
    if (sk.exec && d.hp * 2 < d.max) bonus += sk.exec;
    for (const p of this.pas(u, 'vs')) if (p.st!.some((x) => this.hasSt(d, x))) bonus += p.v ?? 0;
    if (d.shock > 0) bonus += K.shockPct;
    // 조합 효과 '봉쇄': 발이 묶인 적 (기절 · 속박 · 둔화)
    if (u.side === 0 && this.syn.lock && (d.stun > 0 || d.bind > 0 || d.slow > 0)) bonus += this.syn.lock;
    // 연계: 젖은 적을 번개 속성이 치면 더 아프고 감전된다
    const bolt = u.elem === 'lightning' && d.wet > 0;
    if (bolt) bonus += K.wetBolt;
    dmg = pct(dmg, bonus);
    const crit = this.rng.chance(u.crit + (sk.crit ?? 0));
    if (crit) dmg = pct(dmg, K.critMul + (u.gfx.includes('critdmg') ? 30 : 0));
    let red = d.dmgdn;
    if (d.side === 0 && this.set.earth) red += this.set.earth;
    if (d.gfx.includes('guard')) red += 10;
    // 조합 효과 '철벽': 내 탱커
    if (d.side === 0 && this.syn.wall && d.def.role === 'tank') red += this.syn.wall;
    dmg = Math.max(1, pct(dmg, 100 - Math.min(red, 70)));
    // 보스 기믹 '원소 방패': 유리한 속성이면 깨지고, 아니면 피해가 크게 준다
    let broke = false;
    if (d.ward > 0) { if (e > 0) { d.ward = 0; broke = true; } else if (++this.tally.warded) dmg = Math.max(1, pct(dmg, 100 - (this.gmOf(d, 'ward')?.v ?? 0))); }
    // 고유 능력: 보호막을 무시한다
    const soak = this.pas(u, 'pierce').length ? 0 : Math.min(d.shield, dmg);
    d.shield -= soak;
    if (d.side === 1) this.dmgOut += Math.max(0, Math.min(dmg - soak, d.hp));
    d.hp -= dmg - soak;
    d.gauge = Math.min(100, d.gauge + K.gaugeHurt);
    this.ev.push({ t: 'hit', u: u.i, tg: d.i, dmg, crit, edge: e, a, splash, hp: Math.max(0, d.hp), sh: d.shield });
    if (d.hp <= 0) this.kill(d, u);
    // 지옥의 보스: 체력이 절반 아래로 내려가면 한 번 격노한다
    if (!d.dead && d.enr && !d.mad && d.hp * 2 < d.max) { d.mad = true; this.ev.push({ t: 'st', tg: d.i, k: 'enrage' }); }
    if (!d.dead && d.gm.length) {
      // 방패가 깨지면 감전 · 체력이 내려가면 졸개를 부른다
      if (broke) { d.shock = Math.max(d.shock, K.shockTurns); this.ev.push({ t: 'st', tg: d.i, k: 'wardbreak' }); }
      const sg = d.called ? undefined : this.gmOf(d, 'summon');
      if (sg && d.hp * 100 < d.max * sg.v) this.callIn(d, sg);
    }
    if (!d.dead) {
      if (bolt) { d.wet = 0; d.shock = Math.max(d.shock, K.shockTurns); this.ev.push({ t: 'st', tg: d.i, k: 'shock' }); }
      else if (u.elem === 'water') { if (d.wet === 0) this.ev.push({ t: 'st', tg: d.i, k: 'wet' }); d.wet = Math.max(d.wet, K.wetTurns); }
      // 출혈: 맞을 때마다 최대 체력에 비례한 피해
      if (d.bleed > 0) this.loss(d, Math.max(1, Math.floor((Math.floor(d.max / d.raid) * (d.boss ? K.bleedBossPm : K.bleedPm)) / 1000)), 'bleed', u);
    }
    if (crit && !u.dead) for (const p of this.pas(u, 'critHeal')) this.heal(u, pct(u.max, p.v ?? 0));
    return dmg;
  }
  private debuff(u: BU, d: BU, f: Fx, dmg: number): void {
    if (d.dead) return;
    let p = f.p ?? 100;
    if (f.k === 'stun' && d.boss) p = Math.floor(p / 2);
    if (!this.rng.chance(p)) return;
    if (this.immune(d, f.k)) { this.ev.push({ t: 'st', tg: d.i, k: 'immune' }); return; }
    const t = f.t ?? 2;
    // 고유 능력: 자기가 건 화상 · 독이 더 아프다
    const up = this.pas(u, 'dot').reduce((x, q) => x + (q.v ?? 0), 0);
    if (f.k === 'burn') {
      const tickDmg = pct(Math.max(1, dmg > 0 ? pct(dmg, f.v ?? K.burnPct) : pct(this.attack(u), K.burnPct)), 100 + up);
      d.burnDmg = d.burn > 0 ? Math.max(d.burnDmg, tickDmg) : tickDmg;
      d.burn = Math.max(d.burn, t);
    } else if (f.k === 'poison') { d.poison = Math.min(K.poisonCap, d.poison + (f.n ?? 1)); d.poisonT = K.poisonTurns; if (up) d.poisonPm = Math.max(d.poisonPm, pct(10, 100 + up)); }
    else if (f.k === 'wet') d.wet = Math.max(d.wet, t);
    else if (f.k === 'shock') d.shock = Math.max(d.shock, t);
    else if (f.k === 'bleed') d.bleed = Math.max(d.bleed, t);
    else if (f.k === 'stun') d.stun = Math.max(d.stun, f.t ?? 1);
    else if (f.k === 'bind') d.bind = Math.max(d.bind, t);
    else if (f.k === 'slow') d.slow = Math.max(d.slow, t);
    else if (f.k === 'atkdn') d.atkdn = Math.max(d.atkdn, t);
    else return;
    this.ev.push({ t: 'st', tg: d.i, k: f.k });
  }
  private pull(d: BU): boolean {
    if (d.dead || d.slot < 2) return false;
    const used = this.alive(d.side).map((x) => x.slot);
    const free = [0, 1].find((s) => !used.includes(s));
    if (free === undefined) return false;
    d.slot = free;
    this.ev.push({ t: 'pull', tg: d.i, slot: free });
    return true;
  }
  private boon(u: BU, d: BU, f: Fx, pw: number): void {
    if (d.dead) return;
    const v = pct(f.v ?? 0, pw);
    // 자기에게 건 것은 이번 턴 끝에 바로 한 번 줄어들므로 한 턴 더 준다
    const t = (f.t ?? 2) + (d === u ? 1 : 0);
    if (f.k === 'heal') {
      // 고유 능력: 회복시킬 때 화상 · 독 · 출혈을 지운다 (독이 회복을 절반으로 깎기 전에)
      if (this.pas(u, 'cleanse').length && (d.burn > 0 || d.poison > 0 || d.bleed > 0)) { d.burn = d.poison = d.bleed = 0; this.ev.push({ t: 'st', tg: d.i, k: 'cleanse' }); }
      this.heal(d, pct(pct(d.max, v), u.elem === 'light' ? 115 : 100));
      return;
    }
    if (f.k === 'shield') {
      const add = pct(pct(u.max, v), u.elem === 'light' ? 115 : 100);
      d.shield = Math.min(Math.floor(d.max / 2), d.shield + add);
      this.ev.push({ t: 'shield', tg: d.i, v: add, sh: d.shield });
      return;
    }
    if (f.k === 'taunt') d.taunt = Math.max(d.taunt, t);
    else if (f.k === 'defup') { d.defup = Math.max(d.defup, v); d.defupT = Math.max(d.defupT, t); }
    else if (f.k === 'dmgdn') { d.dmgdn = Math.max(d.dmgdn, v); d.dmgdnT = Math.max(d.dmgdnT, t); }
    else if (f.k === 'haste') { d.haste = Math.max(d.haste, v); d.hasteT = Math.max(d.hasteT, t); }
    else if (f.k === 'atkup') { d.atkup = Math.max(d.atkup, v); d.atkupT = Math.max(d.atkupT, t); }
    else return;
    this.ev.push({ t: 'st', tg: d.i, k: f.k });
  }
  private revive(u: BU, v: number): void {
    const d = this.units.filter((x) => x.side === u.side && x.dead).sort((x, y) => x.slot - y.slot)[0];
    if (!d) return;
    d.dead = false;
    d.hp = Math.max(1, pct(d.max, v));
    d.av = 0;
    this.ev.push({ t: 'revive', tg: d.i, hp: d.hp });
  }

  /** 스스로 고르는 행동 (적 · 자동 전투). PRD '자동 전투' */
  ai(u: BU): [number, number] {
    const d = u.def;
    const ult = this.canUlt(u);
    if (u.side === 1 && u.boss && ult && !u.charging) return [3, -1];
    const foes = this.alive(1 - u.side);
    const team = this.alive(u.side);
    const hurt = team.some((x) => x.hp * 2 < x.max);
    const fallen = this.units.some((x) => x.side === u.side && x.dead);
    const useful = (sk: Skill): boolean => {
      if (!isAllyTg(sk.tg)) return true;
      const fx = sk.fx ?? [];
      // 회복만 하는 기술: 다친 아군이 있을 때 (정화하는 캐릭터는 화상 · 독 · 출혈에 걸린 아군이 있을 때도)
      const dirty = this.pas(u, 'cleanse').length > 0 && fx.some((f) => f.k === 'heal') && team.some((x) => x.burn > 0 || x.poison > 0 || x.bleed > 0);
      if (fx.every((f) => f.k === 'heal' || f.k === 'revive')) return hurt || dirty || (fallen && fx.some((f) => f.k === 'revive'));
      return true;
    };
    if (ult && useful(d.ult) && (u.side === 1 || foes.length >= 2 || foes.some((f) => f.boss || f.big) || isAllyTg(d.ult.tg))) return [2, this.pick(u, d.ult)];
    if (this.canSkill(u) && useful(d.sk)) return [1, this.pick(u, d.sk)];
    return [0, this.pick(u, basicOf(d))];
  }
  /** 대상 고르기: 유리한 상성 → 체력이 낮은 적. 고유 능력 · 연계가 통하는 적은 조금 더 쳐 준다 (크게 주면 다 죽어 가는 적을 두고 딴 데를 친다 — 시뮬레이션에서 승률이 떨어졌다) */
  pick(u: BU, sk: Skill): number {
    if (!needsTarget(sk)) return -1;
    let best: BU | null = null;
    let score = -1e9;
    for (const f of this.choices(u, sk)) {
      let s = edge(u.elem, f.elem) * 100 + (100 - Math.floor((f.hp * 100) / f.max));
      for (const p of this.pas(u, 'vs')) if (p.st!.some((x) => this.hasSt(f, x))) s += 12;
      if (u.elem === 'lightning' && f.wet > 0) s += 12;
      if (f.shock > 0) s += 6;
      if (f.bleed > 0 && (sk.hits ?? 1) > 1) s += 10;
      // 보스 기믹의 기본 대응: 반사 중인 적은 피하고, 못 깨는 방패는 뒤로 미루고, 힘을 모으는 보스를 먼저 친다 (필살기를 아끼지는 않는다 — 그건 손의 몫)
      if (f.reflect > 0) s -= 150;
      if (f.ward > 0 && !sk.weak && edge(u.elem, f.elem) <= 0) s -= 60;
      if (f.charging && f.gm.some((g) => g.k === 'charge')) s += 60;
      if (s > score) { score = s; best = f; }
    }
    return best ? best.i : -1;
  }
}

/** 입력 기록 [행동, 대상][] 을 처음부터 다시 돌린다. 기록이 규칙에 맞지 않으면 null */
export function replay(my: (Spec | null)[], waves: Spec[][], seed: number, opts: Opts, inputs: unknown): Result | null {
  if (!Array.isArray(inputs) || inputs.length > 4000) return null;
  const b = new Battle(my, waves, seed, opts);
  let k = 0;
  for (;;) {
    const u = b.turn();
    if (!u) break;
    if (u.side === 0) {
      const inp = inputs[k++];
      if (!Array.isArray(inp)) return null;
      const a = Number(inp[0]), t = Number(inp[1]);
      if (!b.legal(u, a, t) || a === 3) return null;
      b.act(a, t);
    } else {
      const [a, t] = b.ai(u);
      b.act(a, t);
    }
  }
  if (k !== inputs.length) return null;
  return b.result();
}
/** 자동으로 끝까지 (밸런스 확인 · 테스트용). 입력 기록도 돌려준다 */
export function autoPlay(my: (Spec | null)[], waves: Spec[][], seed: number, opts: Opts = {}): { result: Result; inputs: [number, number][] } {
  const b = new Battle(my, waves, seed, opts);
  const inputs: [number, number][] = [];
  for (;;) {
    const u = b.turn();
    if (!u) break;
    const [a, t] = b.ai(u);
    if (u.side === 0) inputs.push([a, t]);
    b.act(a, t);
  }
  return { result: b.result(), inputs };
}
