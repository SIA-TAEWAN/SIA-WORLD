/**
 * 싸움에서 일어난 일(ev) → 화면 연출. 규칙은 건드리지 않고 보여 주기만 한다.
 * 기사 여섯의 기본 공격 · 스킬 · 교대 기술 · 숨은 기술이 저마다 다른 색과 모양으로 보이게 하고,
 * 적의 공격 · 방패 깨기 · 피격 · 처치를 읽기 쉽게 한다. 재료는 juice.ts (모양) 와 던전의 Fx (불티 · 굵은 궤적 · 빛기둥).
 */
import { Fx, TONE } from '../../../edungeon/src/gfx/fx';
import { KNIGHT, type Hit } from '../data/knights.ts';
import type { Elem, KnightId } from '../data/types.ts';
import type { Ev, World } from '../sim/world.ts';
import type { Juice } from './juice.ts';

type EvOf<K extends Ev['t']> = Extract<Ev, { t: K }>;
/** 화면 쪽 손맛: 흔들림 · 살짝 당겨 보기 · 화면 번쩍임 · 떠오르는 글자 (움직임 줄이기는 View 가 반영한다) */
export interface Feel {
  shake(v: number): void; punch(v: number): void; glint(rgb: string, v: number): void; say(x: number, y: number, z: number, s: string, c: string, big: boolean, hot?: boolean): void;
  /** 맞는 순간의 멈춤 (초. 규칙에 있는 멈춤 위에 더한다) · 느린 화면 한 박자 (빠르기 · 초). 화면 쪽 시간만 건드린다 (pace.ts) */
  stop(sec: number): void; slow(k: number, sec: number): void;
  /** 때린 쪽으로 화면이 한 번 밀린다 (방향 · 세기) · 화면 가장자리의 번쩍임 */
  kick(dir: number, v: number): void; edge(rgb: string, v: number): void;
  /** 그 자리의 적이 움찔하는 세기 (1 보통 · 2 큰 타격) */
  jolt(x: number, z: number, v: number): void;
  /** 소리 · 진동이 따라붙을 순간 (app 이 낸다) */
  cue(name: Cue): void;
}
/** dodge 구르기로 큰 공격을 흘렸다 · final 무리의 마지막 적을 쓰러뜨렸다 · crit 약점을 찌른 큰 타격 · skill 스킬이 적에게 닿았다 (세게) */
export type Cue = 'dodge' | 'final' | 'crit' | 'skill';
/** 스킬의 세기(흔들림 값) → 더하는 멈춤 (초): 약한 연타는 거의 없고, 큰 한 방일수록 길다 */
const stopOf = (v: number): number => (v < 0.1 ? 0.02 : v < 0.2 ? 0.045 : v < 0.4 ? 0.07 : 0.1);
const turn = (a: number): number => { a %= Math.PI * 2; return a > Math.PI ? a - Math.PI * 2 : a < -Math.PI ? a + Math.PI * 2 : a; };
/** 지나간 예고 범위 (맞는 순간에 방향 · 길이를 알려고 적어 둔다) */
export interface Told { k: string; x: number; z: number; r: number; dir: number; len: number }
interface Cast { id: string; elem: Elem; hits: Hit[]; used: boolean[]; left: number; age: number }
const DUST = '#e8dcc0', TAU = Math.PI * 2;

export class Show {
  private casts: Cast[] = []; told: Told[] = [];
  /** 이번 걸음에 들어간 타격 수 · 보스가 맞았는가 · 우리 기사가 맞았는가 (스킬이 닿았는지, 흘렸는지를 가린다) */
  private hitN = 0; private hitBoss = false; private hurtNow = false; private clock = 0; private dodgeAt = -9;
  constructor(private fx: Fx, private j: Juice, private feel: Feel) {}
  reset(): void { this.casts = []; this.told = []; this.dodgeAt = -9; }

  on(ev: Ev[], w: World): void {
    const fx = this.fx, j = this.j, f = this.feel, h = w.hero;
    this.hitN = 0; this.hitBoss = false; this.hurtNow = false;
    for (const e of ev) { if (e.t === 'hit' && e.weak !== -2) { this.hitN++; if (e.boss) this.hitBoss = true; } else if (e.t === 'hurt') this.hurtNow = true; }
    for (const e of ev) {
      if (e.t === 'swing') this.swing(e);
      else if (e.t === 'hit') this.hit(e, w);
      else if (e.t === 'block') { fx.spark(e.x, 0.9, e.z, 6, '#ffe9a0', { v: 4, up: 2 }); j.put('shard', '#fff2c4', e.x, 1, e.z, { t: 0.16, s0: 0.5, s1: 1, sx: 0.16, sy: 1.8, roll: 1.2 }); j.put('shard', '#ffd77a', e.x, 1, e.z, { t: 0.16, s0: 0.5, s1: 1, sx: 0.16, sy: 1.8, roll: -1.2 }); f.say(e.x, 1.6, e.z, '막힘', '#ffd77a', false); f.kick(Math.atan2(h.x - e.x, h.z - e.z), 0.05); }
      else if (e.t === 'break') {
        fx.ringAt(e.x, e.z, 2.2, '#ffd77a'); j.wave('#ffffff', e.x, e.z, 3.2, 0.4); j.star('#ffe9a0', e.x, 1.1, e.z, 6, 3.4, 0.3, 0.1);
        fx.spark(e.x, 0.9, e.z, 14, '#fff2c4', { v: 6, up: 5 }); fx.spark(e.x, 1, e.z, 8, '#ffc23a', { v: 4, up: 6, g: 22, s: 0.34, life: 0.6 });
        f.say(e.x, 1.9, e.z, '방패 깨짐!', '#ffd77a', true, true); f.shake(0.26); f.punch(0.6); f.glint('255,233,160', 0.14);
        f.stop(0.09); f.kick(Math.atan2(e.x - h.x, e.z - h.z), 0.16); f.edge('255,233,160', 0.3); f.jolt(e.x, e.z, 2);
      }
      else if (e.t === 'hurt') { f.glint('255,60,60', 0.08); f.edge('255,40,40', 0.62); f.stop(0.05); f.kick(Math.PI + h.dir, 0.14); f.shake(0.2); j.wave('#ff6a6a', h.x, h.z, 1.7, 0.25); j.star('#ffb0a0', h.x, 0.9 + h.y, h.z, 3, 2, 0.18); fx.spark(h.x, 0.9 + h.y, h.z, 6, '#ff9a8a', { v: 4, up: 3, s: 0.18, life: 0.35 }); f.say(h.x, 1.6 + h.y, h.z, '-' + e.dmg, '#ff6a6a', true); }
      else if (e.t === 'jump') { fx.ringAt(e.x, e.z, 0.9, '#ffffff', 0.2); fx.spark(e.x, 0.1, e.z, 3, DUST, { v: 2, up: 1.2, s: 0.18, life: 0.3 }); }
      else if (e.t === 'land') fx.spark(e.x, 0.1, e.z, 4, DUST, { v: 2, up: 1.4, s: 0.2 });
      else if (e.t === 'dive') this.dive(e);
      else if (e.t === 'slide') { fx.spark(e.x, 0.15, e.z, 8, DUST, { v: 3, up: 1, s: 0.22 }); j.put('streak', '#ffffff', e.x - Math.sin(e.dir) * 0.6, 0.12, e.z - Math.cos(e.dir) * 0.6, { t: 0.24, dir: e.dir, s0: 0.4, s1: 1, sx: 1.1, sz: 3.4, op: 0.7 }); }
      else if (e.t === 'airslash') fx.ringAt(e.x, e.z, 1.2, '#ffffff', 0.18);
      else if (e.t === 'swap') { const c = TONE[KNIGHT[e.to].elem]; fx.column(h.x, h.z, 0.9, 5, c[1], 0.35); fx.ringAt(h.x, h.z, 1.8, c[2]); j.wave(c[1], h.x, h.z, 2.6, 0.3); fx.spark(h.x, 0.6, h.z, 12, c[2], { v: 3.4, up: 5, g: 4, s: 0.2, life: 0.5 }); }
      else if (e.t === 'cross') { fx.ringAt(h.x, h.z, 5, '#ffffff', 0.5); j.wave('#bfeaff', h.x, h.z, 7.5, 0.6); j.star('#e4f8ff', h.x, 1, h.z, 6, 4.2, 0.3, 0.07); f.say(h.x, 2.4, h.z, '엇갈림!', '#bfeaff', true, true); f.punch(0.7); f.stop(0.06); f.edge('191,234,255', 0.4); }
      else if (e.t === 'cut') this.begin('swap:' + e.who, KNIGHT[e.who].elem, KNIGHT[e.who].swap.hits);
      else if (e.t === 'skill') this.cast(e);
      else if (e.t === 'boom') this.boom(e, w);
      else if (e.t === 'shot') { if (!e.mine) { const c = TONE[e.elem]; j.wave(c[1], e.x, e.z, 1.1, 0.2); fx.spark(e.x, 0.8, e.z, 4, c[2], { v: 2.6, up: 1.6, s: 0.16, life: 0.25 }); } }
      else if (e.t === 'strike') this.strike(e, w);
      else if (e.t === 'die') this.die(e, w);
      else if (e.t === 'spawn') { const c = TONE[e.mob.elem], big = e.mob.role === 'boss'; fx.column(e.mob.x, e.mob.z, big ? 1.6 : 0.7, big ? 7 : 3, c[0], 0.4); j.wave(c[1], e.mob.x, e.mob.z, big ? 4 : 1.4, 0.35); fx.spark(e.mob.x, 0.3, e.mob.z, big ? 14 : 4, c[1], { v: 2, up: 4, g: 2, s: 0.18, life: 0.5 }); }
      else if (e.t === 'phase') { const b = w.boss; if (b) { const c = TONE[b.elem]; fx.boom(b.elem, b.x, b.z, 5); j.wave(c[2], b.x, b.z, 7, 0.5); j.wave(c[1], b.x, b.z, 9, 0.6, 0.12); for (let i = 0; i < 6; i++) { const q = (i / 6) * TAU; j.later(i * 0.04, () => fx.gush(b.elem, b.x + Math.sin(q) * 3.2, b.z + Math.cos(q) * 3.2, 1.2)); } j.star(c[2], b.x, 2, b.z, 6, 6, 0.4, 0.07); } f.shake(0.45); f.punch(1); f.glint('255,255,255', 0.16); f.stop(0.1); f.edge('255,255,255', 0.3); }
      else if (e.t === 'elem') { const b = w.boss; if (b) { const c = TONE[e.elem]; fx.ringAt(b.x, b.z, 4, c[1], 0.5); fx.column(b.x, b.z, 1.6, 6, c[1], 0.5); j.wave(c[2], b.x, b.z, 5.5, 0.45); fx.spark(b.x, 1, b.z, 16, c[1], { v: 4, up: 6, s: 0.22, life: 0.6 }); } }
      else if (e.t === 'bossdown') { const b = w.boss; if (b) { for (let i = 0; i < 4; i++) fx.gush(b.elem, b.x + (Math.random() - 0.5) * 2, b.z + (Math.random() - 0.5) * 2, 2); j.put('crack', TONE.earth[1], b.x, 0.07, b.z, { t: 1, hold: 0.6, s0: 2, s1: 4.6 }); j.wave('#ffffff', b.x, b.z, 6, 0.45); fx.spark(b.x, 0.4, b.z, 16, DUST, { v: 5, up: 5, g: 20, s: 0.32, life: 0.7 }); } f.shake(0.5); f.punch(0.8); f.stop(0.1); f.slow(0.5, 0.3); }
      else if (e.t === 'heal') { fx.column(h.x, h.z, 0.7, 3, '#8affb0', 0.5); fx.spark(h.x, 0.4, h.z, 8, '#b8ffd0', { v: 1, up: 3, g: -1.5, s: 0.18, life: 0.7, spread: 0.5 }); j.wave('#8affb0', h.x, h.z, 1.5, 0.35); f.say(h.x, 1.9, h.z, '+' + e.n, '#8affb0', false); }
    }
  }

  /** 싸우는 동안 이어지는 것: 돌진 꼬리 · 먼지 · 불붙은 적 · 기절한 적 · 퍼지는 고리 (dt 가 0 이면 멈춘 것) */
  frame(w: World, dt: number): void {
    if (dt <= 0) return; this.clock += dt; const fx = this.fx, h = w.hero, c = TONE[w.me.k.elem], on = (rate: number): boolean => Math.random() < dt * rate;
    for (const q of this.casts) q.age += dt; if (this.casts.length && this.casts[0].age > 6) this.casts.shift();
    if (h.dash && on(60)) fx.spark(h.x, 0.7, h.z, 2, c[1], { v: 1, up: 1.5, s: 0.24, life: 0.35, spread: 0.4 });
    if (h.slideT > 0 && on(50)) fx.spark(h.x, 0.1, h.z, 1, DUST, { v: 1.2, up: 1, s: 0.2, life: 0.3 });
    if (h.air === 'dive' && on(60)) fx.spark(h.x, h.y + 0.9, h.z, 1, c[2], { v: 0.5, up: 0, g: -6, s: 0.24, life: 0.25 });
    let n = 0;
    for (const m of w.mobs) {
      if (m.dead || n > 5) continue;
      if (m.role === 'rush' && m.st === 'act' && on(45)) { n++; fx.spark(m.x, 0.15, m.z, 1, DUST, { v: 1.4, up: 1.2, s: 0.24, life: 0.35 }); }
      if (m.burn > 0 && on(9)) { n++; fx.spark(m.x, m.y + 0.9, m.z, 1, TONE.fire[1], { v: 0.6, up: 2.6, g: -1, s: 0.2, life: 0.5, spread: 0.3 }); }
      if (m.stun > 0 && on(6)) { n++; fx.spark(m.x, m.y + (m.boss ? 2.8 : 1.7), m.z, 1, '#fff6a0', { v: 1.6, up: 0.4, g: 0, s: 0.16, life: 0.4 }); }
    }
    for (const t of w.tells) if (t.k === 'ring' && t.done && on(40)) { const q = Math.random() * TAU; fx.spark(t.x + Math.sin(q) * t.rr, 0.15, t.z + Math.cos(q) * t.rr, 1, TONE[t.elem][2], { v: 0.6, up: 2.4, g: 6, s: 0.2, life: 0.3 }); }
  }

  // ── 기본 공격 ──
  private swing(e: EvOf<'swing'>): void {
    const fx = this.fx, j = this.j, [a, b, c] = TONE[e.elem], sx = Math.sin(e.dir), cz = Math.cos(e.dir), last = e.n === 3, side = e.n === 2 ? 1 : -1, r = e.r, fxn = e.x + sx * r * 0.8, fzn = e.z + cz * r * 0.8;
    if (e.far) {
      // 멀리 쏘는 기사: 무기 끝이 번쩍인다 (탄환의 꼬리는 View 가 그린다)
      const x = e.x + sx * 0.9, z = e.z + cz * 0.9;
      if (e.who === 'belion') { j.put('rune', b, x, 0.12, z, { t: last ? 0.34 : 0.24, s0: 0.3, s1: last ? 1.5 : 1, spin: 7 }); fx.spark(x, 0.9, z, last ? 8 : 4, b, { v: 1.4, up: 2, g: -3, s: 0.2, life: 0.4 }); if (last) j.wave(a, x, z, 1.6, 0.22); }
      else { j.put('streak', c, e.x + sx * 0.3, 0.95, e.z + cz * 0.3, { t: 0.12, dir: e.dir, s0: 0.3, s1: 1, sx: last ? 0.9 : 0.55, sz: last ? 3.6 : 2.4 }); j.put('shard', b, x, 1, z, { t: 0.12, s0: 0.5, s1: 1, sx: 0.14, sy: last ? 2.6 : 1.7, roll: 0 }); fx.spark(x, 0.95, z, last ? 8 : 4, c, { v: 3.4, up: 1.6, s: 0.15, life: 0.22 }); if (last) fx.zap(x, z, x + sx * 2.2, z + cz * 2.2, b, c, 0.12); }
      return;
    }
    if (e.who === 'rina') {
      // 창: 곧게 찌른다. 셋째는 크게 휩쓴다
      const d = e.dir + (last ? 0 : side * 0.1), tx = e.x + Math.sin(d) * r * 1.2, tz = e.z + Math.cos(d) * r * 1.2;
      j.line(a, c, e.x + Math.sin(d) * 0.3, e.z + Math.cos(d) * 0.3, d, r * (last ? 1.6 : 1.25), last ? 0.8 : 0.55, last ? 0.22 : 0.16, 0.85); j.wave(b, tx, tz, last ? 1.7 : 0.9, 0.2); fx.spark(tx, 0.8, tz, last ? 10 : 4, c, { v: 3, up: 3.5, g: 18, s: 0.17, life: 0.45 });
      if (last) fx.slash(e.elem, e.x, e.z, e.dir, r, 3, false);
    } else if (e.who === 'silphy') {
      // 쌍검: 가는 궤적 둘이 엇갈린다. 셋째는 한 바퀴 돈다
      j.put('crescent', b, e.x, 0.7, e.z, { t: 0.13, dir: e.dir - 0.5, s0: r * 0.8, s1: r * 1.12, spin: 7 }); j.put('crescent', c, e.x, 0.95, e.z, { t: 0.13, dir: e.dir + 0.5, s0: r * 0.75, s1: r * 1.05, spin: -7 });
      fx.spark(fxn, 0.85, fzn, last ? 8 : 3, c, { v: 4.5, up: 1.5, g: 2, s: 0.15, life: 0.28 });
      if (last) { fx.slash(e.elem, e.x, e.z, e.dir, r, 3, true); j.wave('#ffffff', e.x, e.z, r * 1.25, 0.22); j.put('crescent', a, e.x, 0.5, e.z, { t: 0.2, dir: e.dir + Math.PI, s0: r * 0.9, s1: r * 1.3, spin: 9 }); }
    } else if (e.who === 'gron') {
      // 망치: 굵고 무겁다. 셋째는 바닥을 내려쳐 금이 간다
      fx.slash(e.elem, e.x, e.z, e.dir, r, e.n, last); j.put('crescent', a, e.x, 0.6, e.z, { t: 0.2, dir: e.dir - side * 0.3, s0: r * 0.85, s1: r * 1.12, spin: side * 4, sy: 1 }); fx.spark(fxn, 0.2, fzn, last ? 6 : 4, DUST, { v: 2.4, up: 2, g: 14, s: 0.26, life: 0.4 });
      if (last) { j.put('crack', b, fxn, 0.07, fzn, { t: 0.55, hold: 0.45, s0: r * 0.5, s1: r * 0.95, dir: Math.random() * TAU }); fx.discAt(fxn, fzn, r * 0.7, a, 0.25, 0.55); fx.spark(fxn, 0.3, fzn, 10, b, { v: 3.6, up: 6, g: 26, s: 0.34, life: 0.6 }); this.feel.shake(0.12); }
    } else if (e.who === 'kai') {
      // 장검: 굵은 불 궤적에 하얗게 달군 날과 불티. 셋째는 불길이 앞으로 뻗는다
      fx.slash(e.elem, e.x, e.z, e.dir, r, e.n, last); j.put('crescent', c, e.x, 0.9, e.z, { t: 0.14, dir: e.dir - side * 0.35, s0: r * 0.78, s1: r * 1.06, spin: side * 6 }); fx.spark(fxn, 0.8, fzn, last ? 10 : 4, b, { v: 2.5, up: 3.5, g: 3, s: 0.2, life: 0.45, spread: 0.5 });
      if (last) { j.line(a, c, e.x + sx * 0.6, e.z + cz * 0.6, e.dir, r * 1.7, 0.9, 0.22, 0.4); fx.column(e.x + sx * r, e.z + cz * r, 0.5, 2.8, b, 0.35); }
    } else { fx.slash(e.elem, e.x, e.z, e.dir, r, e.n, last); j.put('crescent', c, e.x, 0.9, e.z, { t: 0.14, dir: e.dir - side * 0.35, s0: r * 0.78, s1: r * 1.06, spin: side * 6 }); }
  }

  // ── 맞음 · 처치 ──
  private hit(e: EvOf<'hit'>, w: World): void {
    const f = this.feel, blocked = e.weak === -2, h = w.hero, away = Math.atan2(e.x - h.x, e.z - h.z);
    if (blocked) { f.say(e.x, 1.3 + e.y, e.z, String(e.dmg), '#9aa6b8', false); return; }
    const crit = e.weak > 0 && e.big;
    this.j.impact(e.elem, e.x, e.y, e.z, e.big || e.boss && e.weak > 0, e.weak > 0);
    if (e.kill) this.fx.gush(e.elem, e.x, e.z, e.boss ? 2 : 1);
    f.say(e.x, 1.3 + e.y, e.z, String(e.dmg), e.weak > 0 ? '#ffe36a' : e.weak < 0 ? '#9aa6b8' : '#ffffff', e.big || e.weak > 0, crit);
    // 손맛: 약한 타격은 화면이 살짝 밀리기만 하고, 큰 타격 · 약점 · 보스로 갈수록 멈춤 · 흔들림 · 번쩍임이 붙는다
    f.jolt(e.x, e.z, e.big ? 2 : 1); f.kick(away, e.big ? (e.boss ? 0.15 : 0.11) + (crit ? 0.04 : 0) : 0.035);
    if (e.big) { f.shake(0.16); f.punch(0.5); this.j.put('ring', '#ffffff', e.x, 0.09, e.z, { t: 0.2, s0: 0.5, s1: e.boss ? 3 : 2.1, op: 0.7 }); }
    if (crit) { f.stop(0.03); f.edge('255,236,170', 0.26); f.cue('crit'); } else if (e.big && e.boss) f.stop(0.025);
    // 쓰러뜨린 타격: 부스러기가 때린 쪽 너머로 튄다
    if (e.kill && !e.boss) this.fx.spark(e.x, e.y, e.z, this.j.lite ? 4 : 7, TONE[e.elem][0], { dir: away, arc: 1.3, v: 6.5, up: 5.5, g: 26, s: 0.3, life: 0.6 });
  }
  private die(e: EvOf<'die'>, w: World): void {
    const m = e.mob, fx = this.fx, j = this.j, f = this.feel;
    if (m.role !== 'boss') {
      j.burst(m.elem, m.x, 0.7 + m.y, m.z); f.punch(0.25);
      // 무리의 마지막 적: 한 박자 느려지며 크게 터진다 (보스가 쓰러지며 함께 사라지는 졸개는 빼고)
      if (!w.boss && w.mobs.every((q) => q.dead)) { const c = TONE[m.elem]; f.stop(0.06); f.slow(0.35, 0.34); f.punch(0.85); f.shake(0.24); f.edge('255,255,255', 0.22); j.wave('#ffffff', m.x, m.z, 4.2, 0.4); j.wave(c[2], m.x, m.z, 5.6, 0.5, 0.06); j.star(c[2], m.x, 1 + m.y, m.z, 6, 4.4, 0.3, 0.08); f.cue('final'); }
      return;
    }
    // 보스: 숨이 멎는 한 박자, 그 뒤로 잇따라 터지다가 크게 한 번
    const [a, b, c] = TONE[m.elem], x = m.x, z = m.z;
    f.stop(0.14); f.slow(0.3, 0.85); f.edge('255,255,255', 0.45); f.jolt(x, z, 2);
    f.shake(0.5); f.punch(1); f.glint('255,255,255', 0.2); j.wave(c, x, z, 6, 0.5); j.star(c, x, 1.8, z, 6, 6, 0.35, 0.08);
    for (let i = 0; i < 7; i++) j.later(0.12 + i * 0.17, () => { const px = x + (Math.random() - 0.5) * 3.4, pz = z + (Math.random() - 0.5) * 3.4; fx.gush(m.elem, px, pz, 1.5); j.wave(b, px, pz, 2.4, 0.3); j.star(c, px, 1.4, pz, 4, 3, 0.2); fx.spark(px, 0.8, pz, 12, i % 2 ? a : b, { v: 5, up: 6, s: 0.24, life: 0.6 }); f.shake(0.22); });
    j.later(1.4, () => { fx.column(x, z, 2.4, 12, b, 0.9); fx.column(x, z, 1.2, 9, c, 0.7); fx.discAt(x, z, 6, a, 0.5, 0.7); j.wave(c, x, z, 9, 0.6); j.wave(b, x, z, 12, 0.8, 0.1); j.wave(a, x, z, 15, 1, 0.2); j.star(c, x, 2, z, 8, 7.5, 0.5, 0.05); fx.spark(x, 1.2, z, 50, b, { v: 9, up: 9, s: 0.3, life: 0.9 }); fx.spark(x, 1.2, z, 20, c, { v: 3, up: 5, g: -2, s: 0.24, life: 1 }); f.shake(0.6); f.punch(1); f.glint('255,255,255', 0.28); });
  }
  private dive(e: EvOf<'dive'>): void {
    const fx = this.fx, j = this.j, [a, b, c] = TONE[e.elem];
    fx.boom(e.elem, e.x, e.z, e.r); j.put('crack', b, e.x, 0.07, e.z, { t: 0.6, hold: 0.45, s0: e.r * 0.5, s1: e.r * 1.05, dir: Math.random() * TAU }); j.wave(c, e.x, e.z, e.r * 1.25, 0.3); j.put('shard', c, e.x, 1.6, e.z, { t: 0.14, s1: 1, sx: 0.5, sy: 3.6, op: 0.9 });
    if (e.hit) { j.star(c, e.x, 0.8, e.z, 5, 3.4, 0.24); fx.spark(e.x, 0.3, e.z, 10, a, { v: 4, up: 6, g: 24, s: 0.3, life: 0.6 }); this.feel.punch(0.6); this.feel.stop(0.03); this.feel.kick(0, 0.18); }
    this.feel.shake(e.hit ? 0.3 : 0.12);
  }

  // ── 스킬: 쓰는 순간 ──
  private begin(id: string, elem: Elem, hits: Hit[]): void { if (this.casts.length >= 8) this.casts.shift(); this.casts.push({ id, elem, hits, used: hits.map(() => false), left: hits.length, age: 0 }); }
  private cast(e: EvOf<'skill'>): void {
    const fx = this.fx, j = this.j, [a, b, c] = TONE[e.elem], k = KNIGHT[e.who as KnightId], s = [...k.skills, k.hidden].find((q) => q.id === e.id), x = e.x, z = e.z;
    if (s) this.begin(s.id, e.elem, s.hits);
    fx.ringAt(x, z, 1.6, b, 0.3);
    if (e.shape === 'dash') { j.put('streak', c, x, 0.8, z, { t: 0.2, dir: e.dir, s0: 0.3, s1: 1, sx: 0.7, sz: 4 }); fx.spark(x, 0.6, z, 6, b, { v: 3, up: 2, s: 0.2, life: 0.3 }); }
    else if (e.shape === 'blink') { fx.column(x, z, 0.8, 4.5, a, 0.4); j.put('rune', b, x, 0.1, z, { t: 0.35, s0: 1.4, s1: 0.4, spin: 6 }); j.put('streak', a, x, 0.8, z, { t: 0.22, dir: e.dir, s0: 0.3, s1: 1, sx: 1, sz: 6, op: 0.8 }); }
    else if (e.shape === 'nova') { j.put('ring', c, x, 0.09, z, { t: 0.28, s0: 3, s1: 0.4 }); fx.spark(x, 0.3, z, 8, b, { v: 1, up: 5, g: 1, s: 0.2, life: 0.5, spread: 1 }); }
    else if (e.shape === 'jet') { j.star(c, x + Math.sin(e.dir) * 0.8, 1, z + Math.cos(e.dir) * 0.8, 3, 2.2, 0.2); j.wave(b, x, z, 2.2, 0.25); }
    else if (e.shape === 'spin') { fx.column(x, z, 0.6, 5, b, 0.35); j.wave(c, x, z, 2.6, 0.3); }
    else if (e.shape === 'roll') fx.spark(x, 0.2, z, 8, DUST, { v: 3, up: 1.4, s: 0.22, life: 0.3 });
    else if (e.shape === 'meteor') { j.put('rune', b, x, 0.1, z, { t: 0.5, hold: 0.5, s0: 0.5, s1: 1.5, spin: 4 }); fx.column(x, z, 0.5, 6, a, 0.45); }
    else if (e.shape === 'leap') { j.wave(DUST, x, z, 2.2, 0.3); fx.spark(x, 0.2, z, 10, b, { v: 3.4, up: 5, g: 24, s: 0.3, life: 0.5 }); }
  }

  // ── 스킬 · 교대 기술: 맞는 순간 ──
  private boom(e: EvOf<'boom'>, w: World): void {
    // 어느 스킬의 몇 번째 타격인지: 쓴 스킬들 가운데 반지름 · 길이가 같은 아직 안 나온 타격
    let id = '', i = 0, n = 1;
    for (const q of this.casts) { if (q.elem !== e.elem) continue; const k = q.hits.findIndex((hh, kk) => !q.used[kk] && hh.r === e.r && (hh.len ?? 0) === e.len); if (k < 0) continue; q.used[k] = true; q.left--; id = q.id; i = k; n = q.hits.length; break; }
    this.casts = this.casts.filter((q) => q.left > 0);
    // 닿은 스킬만 멈춘다: 스킬마다 정해 둔 흔들림 값이 곧 세기다 (약한 연타는 짧게, 큰 한 방은 길게, 보스에게 큰 기술은 느린 화면 한 박자까지)
    const base = this.feel, landed = this.hitN > 0, onBoss = this.hitBoss; let told = false;
    const f: Feel = !landed ? base : { ...base, shake: (v) => { base.shake(v); base.stop(stopOf(v)); if (v >= 0.1) base.kick(e.len > 0 ? e.dir : 0, v * 0.45); if (v >= 0.3) { base.edge('255,255,255', v * 0.5); if (!told) { told = true; base.cue('skill'); } } if (v >= 0.4 && onBoss) base.slow(0.45, 0.22); } };
    if (landed) base.stop(0.02);
    const fx = this.fx, j = this.j, [a, b, c] = TONE[e.elem], x = e.x, z = e.z, r = e.r, dir = e.dir, sx = Math.sin(dir), cz = Math.cos(dir), rnd = Math.random;
    const around = (cnt: number, rr: number, g: (px: number, pz: number, k: number) => void): void => { if (j.lite) cnt = Math.ceil(cnt * 0.6); for (let k = 0; k < cnt; k++) { const q = (k / cnt) * TAU + 0.4; g(x + Math.sin(q) * rr, z + Math.cos(q) * rr, k); } };
    const along = (cnt: number, g: (px: number, pz: number, k: number) => void): void => { for (let k = 0; k < cnt; k++) { const d = ((k + 0.6) / cnt) * e.len; g(x + sx * d, z + cz * d, k); } };
    switch (id) {
      // ── 카이 (불) ──
      case 'flame_slash':
        j.line(a, c, x, z, dir, e.len, r * 1.2, 0.3, 0.5); along(5, (px, pz, k) => j.later(k * 0.03, () => { fx.column(px, pz, 0.45, 2.4 + (k % 2), k % 2 ? a : b, 0.4); fx.spark(px, 0.5, pz, 3, b, { v: 2, up: 4, g: 3, s: 0.22, life: 0.5 }); }));
        j.put('crescent', c, x + sx * e.len * 0.8, 0.9, z + cz * e.len * 0.8, { t: 0.2, dir, s0: 1.4, s1: 2.6, spin: 5 }); f.shake(0.16); break;
      case 'phoenix_descent':
        fx.discAt(x, z, r, a, 0.4, 0.7); fx.ringAt(x, z, r, b, 0.4); j.wave(c, x, z, r * 1.2, 0.5); j.wave(b, x, z, r * 1.5, 0.6, 0.1); fx.column(x, z, 1.8, 9, b, 0.6); fx.column(x, z, 0.9, 7, c, 0.45);
        around(8, r * 0.62, (px, pz, k) => j.later(k * 0.02, () => fx.column(px, pz, 0.7, 4.5, k % 2 ? a : b, 0.5)));
        for (const s of [-1, 1]) { j.put('crescent', a, x, 1.2, z, { t: 0.5, dir: dir + s * 1.5, s0: r * 0.45, s1: r * 1.15, spin: s * 1.6, op: 0.9 }); j.put('crescent', c, x, 1.4, z, { t: 0.36, dir: dir + s * 1.5, s0: r * 0.35, s1: r * 0.95, spin: s * 1.6 }); }
        fx.spark(x, 0.6, z, 36, b, { v: r * 1.8, up: 8, s: 0.3, life: 0.8 }); fx.spark(x, 1, z, 14, c, { v: 2, up: 10, g: 4, s: 0.24, life: 0.9 }); j.star(c, x, 1.4, z, 6, 5, 0.3, 0.08); f.shake(0.42); f.punch(1); f.glint('255,217,160', 0.18); break;
      case 'fire_rain':
        j.fall(a, c, x, z, 1); j.later(0.07, () => { fx.boom(e.elem, x, z, r); fx.column(x, z, 0.9, 4.5, a, 0.4); j.wave(c, x, z, r * 1.2, 0.3); fx.spark(x, 0.4, z, 8, b, { v: 3, up: 6, g: 4, s: 0.26, life: 0.6 }); f.shake(0.18); }); break;
      case 'swap:kai':
        fx.boom(e.elem, x, z, r); fx.column(x, z, 1.4, 7, b, 0.5); j.line(a, c, x - sx, z - cz, dir, r * 1.7, 1.4, 0.3, 0.6);
        for (const s of [-1, 1]) { j.put('crescent', a, x - sx, 1.3, z - cz, { t: 0.5, dir: dir + s * 1.1, s0: r * 0.5, s1: r * 1.35, spin: s * 2.2 }); j.put('crescent', b, x - sx, 1.1, z - cz, { t: 0.42, dir: dir + s * 1.5, s0: r * 0.4, s1: r * 1.1, spin: s * 2.6 }); j.put('crescent', c, x - sx, 1.5, z - cz, { t: 0.34, dir: dir + s * 1.1, s0: r * 0.4, s1: r * 1.05, spin: s * 2.2 }); }
        fx.spark(x, 0.8, z, 30, b, { v: r * 1.6, up: 7, g: 3, s: 0.28, life: 0.8 }); f.shake(0.36); f.punch(0.9); f.glint('255,200,140', 0.16); break;
      // ── 리나 (물 · 얼음) ──
      case 'ice_spear':
        j.line(b, c, x, z, dir, e.len, r * 1.1, 0.32, 0.6); along(7, (px, pz, k) => { const o = (k % 2 ? 0.55 : -0.55); j.put('spike', k % 2 ? a : b, px + cz * o, 0, pz - sx * o, { t: 0.65, wait: k * 0.022, hold: 0.55, s0: 0.3, s1: 1, sx: 0.42, sz: 0.42, sy: 1.5 + (k % 3) * 0.5, roll: o * 0.4 }); });
        along(4, (px, pz) => fx.spark(px, 0.6, pz, 3, c, { v: 2.4, up: 3, g: 6, s: 0.17, life: 0.5 })); j.wave(c, x + sx * e.len, z + cz * e.len, 1.6, 0.3); j.star(c, x + sx * e.len, 0.9, z + cz * e.len, 4, 2.6, 0.22); f.shake(0.16); break;
      case 'great_deluge':
        fx.discAt(x, z, r, a, 0.45, 0.6); j.wave(b, x, z, r * 1.1, 0.5); j.wave(c, x, z, r * 1.1, 0.5, 0.1); j.wave(b, x, z, r * 1.1, 0.5, 0.2); fx.column(x, z, 1.2, 6, c, 0.5);
        around(10, r * 0.72, (px, pz, k) => j.later(k * 0.028, () => { fx.column(px, pz, 0.8, 3.6, k % 2 ? b : c, 0.5); fx.spark(px, 0.3, pz, 2, c, { v: 2, up: 8, g: 20, s: 0.2, life: 0.7 }); }));
        fx.spark(x, 0.4, z, 24, c, { v: r * 1.4, up: 9, g: 20, s: 0.24, life: 0.8 }); f.shake(0.32); f.punch(0.7); f.glint('191,232,255', 0.12); break;
      case 'ice_prison':
        fx.discAt(x, z, r, a, 0.45, 0.35); j.wave(b, x, z, r, 0.45); j.wave(c, x, z, r * 1.15, 0.5, 0.08); j.spikes(a, b, x, z, r, 16, 2.6, 1.1, true); j.put('spike', b, x, 0, z, { t: 1.1, hold: 0.7, s0: 0.3, s1: 1, sx: 1, sz: 1, sy: 4 });
        fx.spark(x, 0.8, z, 24, c, { v: r, up: 4, g: 3, s: 0.2, life: 0.9, spread: r * 0.5 }); f.shake(0.32); f.punch(0.7); f.glint('220,245,255', 0.14); break;
      case 'swap:rina':
        fx.discAt(x, z, r, a, 0.4, 0.6); j.wave(c, x, z, r * 1.15, 0.45); j.wave(b, x, z, r * 1.4, 0.55, 0.1); fx.column(x, z, 1.3, 6.5, c, 0.5);
        around(8, r * 0.6, (px, pz, k) => j.later(k * 0.02, () => fx.column(px, pz, 0.75, 4, k % 2 ? b : c, 0.5))); fx.spark(x, 0.4, z, 28, c, { v: r * 1.5, up: 9, g: 20, s: 0.24, life: 0.8 }); f.shake(0.32); f.punch(0.8); f.glint('191,232,255', 0.14); break;
      // ── 실피 (바람) ──
      case 'gale_combo': {
        const q = dir + (rnd() - 0.5) * 1.6; j.put('crescent', b, x, 0.8, z, { t: 0.13, dir: q, s0: r * 0.9, s1: r * 1.5, spin: 9 }); j.put('crescent', c, x, 1, z, { t: 0.13, dir: q + 2.2, s0: r * 0.8, s1: r * 1.4, spin: -9 });
        j.put('streak', c, x - sx, 0.8, z - cz, { t: 0.16, dir, s0: 0.4, s1: 1, sx: 0.6, sz: e.len + 1.5 }); fx.spark(x + sx, 0.8, z + cz, 4, c, { v: 5, up: 1.6, g: 2, s: 0.15, life: 0.26 }); f.shake(0.06); break; }
      case 'sky_tempest':
        fx.slash(e.elem, x, z, rnd() * TAU, r, 2, true); for (const s of [-1, 1]) j.put('crescent', s > 0 ? b : c, x, 0.5 + rnd() * 1.2, z, { t: 0.26, dir: rnd() * TAU, s0: r * 0.7, s1: r * 1.08, spin: s * 8 });
        fx.column(x, z, 0.5, 5, '#e4f8ff', 0.3); fx.spark(x, 0.5, z, 5, c, { v: r * 1.2, up: 5, g: 2, s: 0.17, life: 0.4 }); break;
      case 'thousand_cuts':
        for (let k = 0; k < 3; k++) { const q = rnd() * TAU, d = rnd() * r * 0.8; j.put('shard', k ? c : '#ffffff', x + Math.sin(q) * d, 1, z + Math.cos(q) * d, { t: 0.16, s0: 0.3, s1: 1, sx: 0.13, sy: 3.4, roll: rnd() * 3.14 }); }
        j.put('crescent', b, x, 0.9, z, { t: 0.14, dir: rnd() * TAU, s0: r * 0.5, s1: r * 0.9, spin: 10 }); fx.spark(x, 0.9, z, 4, c, { v: 5, up: 2, g: 2, s: 0.15, life: 0.26 }); if (i % 4 === 3 || i === n - 1) { j.wave(c, x, z, r, 0.25); f.shake(0.1); } break;
      case 'swap:silphy':
        fx.column(x, z, 0.7, 6.5, '#bfeaff', 0.4); fx.column(x + 0.4, z + 0.2, 0.4, 4.5, '#ffffff', 0.35); j.put('ring', b, x, 0.09, z, { t: 0.26, s0: r, s1: 0.4 });
        for (const s of [-1, 1]) j.put('crescent', s > 0 ? b : c, x, 0.6 + i * 0.3, z, { t: 0.26, dir: rnd() * TAU, s0: r * 0.5, s1: r * 0.9, spin: s * 10 }); fx.spark(x, 0.4, z, 8, c, { v: 2.6, up: 7, g: 2, s: 0.18, life: 0.5 }); f.shake(0.12); if (i === 0) f.punch(0.6); break;
      // ── 그론 (땅) ──
      case 'quake': {
        const q = rnd() * TAU; j.put('crack', a, x, 0.07, z, { t: 0.75, hold: 0.5, s0: r * 0.5, s1: r * 1.05, dir: q }); j.put('crack', c, x, 0.09, z, { t: 0.25, s0: r * 0.5, s1: r * 1.05, dir: q });
        fx.discAt(x, z, r, a, 0.3, 0.5); fx.ringAt(x, z, r, b, 0.35); j.wave(c, x, z, r * 1.25, 0.35); j.spikes(b, a, x, z, r * 0.62, 6, 1.3, 0.55); fx.spark(x, 0.3, z, 14, b, { v: 4, up: 7, g: 26, s: 0.34, life: 0.6 }); fx.spark(x, 0.2, z, 8, DUST, { v: r, up: 2, s: 0.28, life: 0.5 }); f.shake(0.32); f.punch(0.5); break; }
      case 'mountain_drop': {
        const q = rnd() * TAU; j.put('crack', a, x, 0.07, z, { t: 0.95, hold: 0.55, s0: r * 0.5, s1: r * 1.1, dir: q }); j.put('crack', b, x, 0.08, z, { t: 0.7, hold: 0.4, s0: r * 0.4, s1: r * 0.8, dir: q + 0.45 });
        fx.discAt(x, z, r, a, 0.4, 0.7); fx.ringAt(x, z, r, b, 0.4); j.wave(c, x, z, r * 1.2, 0.45); j.wave(b, x, z, r * 1.5, 0.55, 0.08); j.spikes(b, a, x, z, r * 0.66, 10, 2, 0.7); fx.column(x, z, 1.6, 5, a, 0.45);
        fx.spark(x, 0.4, z, 30, b, { v: r * 1.5, up: 9, g: 26, s: 0.36, life: 0.8 }); fx.spark(x, 0.2, z, 10, DUST, { v: r * 1.2, up: 2, s: 0.3, life: 0.6 }); j.star(c, x, 1, z, 5, 4.6, 0.26, 0.08); f.shake(0.5); f.punch(1); f.glint('255,224,160', 0.14); break; }
      case 'stone_golem':
        j.fall(a, b, x, z, 2.2); j.later(0.07, () => { j.put('crack', b, x, 0.07, z, { t: 0.7, hold: 0.5, s0: r * 0.5, s1: r * 1.05, dir: rnd() * TAU }); fx.column(x, z, 1.5, 4, a, 0.4); fx.discAt(x, z, r, a, 0.3, 0.6); j.wave(c, x, z, r * 1.2, 0.35); j.spikes(b, a, x, z, r * 0.6, 5, 1.4, 0.5); fx.spark(x, 0.3, z, 14, b, { v: 4, up: 7, g: 26, s: 0.34, life: 0.6 }); f.shake(0.3); f.punch(0.5); }); break;
      case 'swap:gron': {
        const q = rnd() * TAU; j.put('crack', b, x, 0.07, z, { t: 1.3, hold: 0.65, s0: r * 0.6, s1: r * 1.5, dir: q }); j.put('crack', c, x, 0.09, z, { t: 0.4, s0: r * 0.6, s1: r * 1.5, dir: q }); j.put('crack', a, x, 0.08, z, { t: 1.1, hold: 0.6, s0: r * 0.4, s1: r * 1, dir: q + 0.45 });
        fx.discAt(x, z, r, a, 0.4, 0.7); j.wave(c, x, z, r * 1.25, 0.45); j.spikes(b, a, x, z, r * 0.62, 8, 1.8, 0.7); fx.spark(x, 0.4, z, 26, b, { v: r * 1.4, up: 8, g: 26, s: 0.36, life: 0.8 }); f.shake(0.46); f.punch(0.9); f.glint('255,224,160', 0.14); break; }
      // ── 벨리온 (어둠) ──
      case 'shadow_blink':
        j.put('rune', b, x, 0.1, z, { t: 0.42, hold: 0.3, s0: r * 0.5, s1: r, spin: 4 }); j.put('ring', a, x, 0.09, z, { t: 0.26, s0: r * 1.3, s1: 0.3 }); fx.column(x, z, 0.8, 4.5, a, 0.4); fx.spark(x, 0.6, z, 10, b, { v: 1.6, up: 3, g: -2, s: 0.22, life: 0.6, spread: r * 0.4 });
        if (i === 1) { fx.boom(e.elem, x, z, r); j.star(c, x, 1, z, 4, 3, 0.22); f.shake(0.14); } break;
      case 'dark_meteor':
        if (i === 0) { j.put('rune', b, x, 0.1, z, { t: 0.62, hold: 0.7, s0: r * 0.6, s1: r, spin: 2.6 }); j.put('rune', c, x, 0.12, z, { t: 0.62, hold: 0.7, s0: r * 0.3, s1: r * 0.5, spin: -4 }); j.put('ring', a, x, 0.09, z, { t: 0.3, s0: r * 1.4, s1: 0.4 }); j.put('ring', b, x, 0.09, z, { t: 0.3, wait: 0.2, s0: r * 1.4, s1: 0.4 }); fx.spark(x, 0.3, z, 8, b, { v: 0.8, up: 3, g: -3, s: 0.22, life: 0.6, spread: r * 0.6 }); }
        else { j.fall(a, c, x, z, 2.4); j.later(0.08, () => { fx.discAt(x, z, r, a, 0.45, 0.55); fx.ringAt(x, z, r * 1.1, b, 0.45); j.wave(c, x, z, r * 1.3, 0.5); j.wave(b, x, z, r * 1.7, 0.6, 0.1); fx.column(x, z, 1.8, 10, a, 0.7); around(6, r * 0.6, (px, pz, k) => j.later(k * 0.02, () => fx.column(px, pz, 0.6, 4.5, k % 2 ? a : b, 0.5))); j.star(b, x, 1.4, z, 6, r * 1.3, 0.32, 0.07); fx.spark(x, 0.8, z, 40, b, { v: r * 2, up: 8, s: 0.3, life: 0.8 }); f.shake(0.5); f.punch(1); f.glint('217,160,255', 0.2); }); }
        break;
      case 'soul_storm':
        j.put('rune', a, x, 0.1, z, { t: 0.34, s0: r * 0.9, s1: r, spin: i % 2 ? 4 : -4, op: 0.55 }); for (let k = 0; k < 3; k++) { const q = rnd() * TAU; fx.spark(x + Math.sin(q) * r * 0.7, 0.4, z + Math.cos(q) * r * 0.7, 2, k ? b : c, { v: 0.8, up: 2.4, g: -3, s: 0.24, life: 0.7 }); }
        if (i % 3 === 0) j.put('ring', b, x, 0.09, z, { t: 0.28, s0: r, s1: 0.5 }); break;
      case 'swap:belion':
        if (i === 0) { j.put('rune', b, x, 0.1, z, { t: 0.5, hold: 0.6, s0: r * 0.5, s1: r, spin: 3 }); j.put('rune', c, x, 0.12, z, { t: 0.5, hold: 0.6, s0: r * 0.25, s1: r * 0.45, spin: -5 }); j.put('ring', a, x, 0.09, z, { t: 0.3, s0: r * 1.3, s1: 0.4 }); fx.discAt(x, z, r * 0.4, a, 0.4, 0.7); fx.spark(x, 0.4, z, 10, b, { v: 0.8, up: 3, g: -3, s: 0.22, life: 0.6, spread: r * 0.5 }); }
        else { fx.discAt(x, z, r, a, 0.35, 0.5); fx.ringAt(x, z, r, b, 0.4); fx.column(x, z, 1.4, 8, a, 0.6); j.wave(c, x, z, r * 1.3, 0.45); j.star(b, x, 1.4, z, 6, r * 1.2, 0.3, 0.07); around(4, r * 0.6, (px, pz) => fx.column(px, pz, 0.6, 4, a, 0.45)); fx.spark(x, 0.8, z, 30, b, { v: r * 1.6, up: 7, s: 0.28, life: 0.8 }); f.shake(0.38); f.punch(0.9); f.glint('217,160,255', 0.16); }
        break;
      // ── 세라엘 (번개) ──
      case 'volt_roll':
        j.strike(e.elem, x, z, 6.5); fx.zap(w.hero.x, w.hero.z, x, z, b, c, 0.16); f.shake(0.1); break;
      case 'thunder_lance':
        j.line(b, c, x, z, dir, e.len, r * 1.3, 0.34, 0.8); j.put('streak', '#ffffff', x, 0.95, z, { t: 0.18, dir, s0: 0.5, s1: 1, sx: r * 0.5, sz: e.len * 1.05 });
        along(4, (px, pz, k) => { fx.zap(px - sx * 1.6, pz - cz * 1.6, px + sx * 1.6, pz + cz * 1.6, b, c, 0.2); j.put('bolt', c, px, 0, pz, { t: 0.18, wait: k * 0.03, s1: 1, sx: (k % 2 ? -1 : 1) * 2.6, sy: 4.2 }); fx.spark(px, 0.8, pz, 4, c, { v: 5, up: 3, s: 0.15, life: 0.26 }); });
        j.wave(c, x, z, 2.4, 0.3); f.shake(0.34); f.punch(0.8); f.glint('255,246,192', 0.16); break;
      case 'arrow_storm':
        for (let k = 0; k < (j.lite ? 5 : 8); k++) { const q = i * 0.4 + (k / 8) * TAU; j.put('streak', k % 2 ? c : b, x + Math.sin(q) * 0.8, 0.9, z + Math.cos(q) * 0.8, { t: 0.2, dir: q, s0: 0.3, s1: 1, sx: 0.32, sz: r * 0.8 }); }
        j.put('ring', b, x, 0.09, z, { t: 0.24, s0: r * 0.25, s1: r * 0.9, op: 0.5 }); for (let k = 0; k < 2; k++) { const q = rnd() * TAU, d = (0.3 + rnd() * 0.6) * r; j.strike(e.elem, x + Math.sin(q) * d, z + Math.cos(q) * d, 4.5, k * 0.06); } break;
      case 'swap:serael': {
        // 화면을 가르는 번개: 가로 줄기 하나와, 화면의 적마다 내리꽂히는 번개
        j.put('streak', b, x - 22, 1, z, { t: 0.34, dir: Math.PI / 2, s0: 0.6, s1: 1, sx: 2.6, sz: 44, op: 0.9 }); j.put('streak', '#ffffff', x - 22, 1.1, z, { t: 0.22, dir: Math.PI / 2, s0: 0.6, s1: 1, sx: 0.9, sz: 44 });
        let k = 0; for (const m of w.mobs) { if (m.dead || k >= 10) continue; j.strike(e.elem, m.x, m.z, 8, k * 0.02); k++; } if (!k) j.strike(e.elem, x + sx * 3, z + cz * 3, 8);
        j.wave(c, x, z, 6, 0.4); fx.spark(x, 1, z, 16, c, { v: 8, up: 3, s: 0.16, life: 0.3 }); f.shake(0.4); f.punch(0.9); f.glint('255,246,192', 0.24); break; }
      default:
        if (e.len > 0) { j.line(a, c, x, z, dir, e.len, r, 0.28, 0.5); along(4, (px, pz, k) => fx.discAt(px, pz, r, k % 2 ? a : b, 0.3, 0.5)); } else { fx.boom(e.elem, x, z, Math.min(r, 8)); j.wave(c, x, z, Math.min(r, 8) * 1.2, 0.35); }
        f.shake(0.14);
    }
  }

  /** 구르는 중에 적의 공격이 몸 위로 떨어졌는데 맞지 않았다: '해냈다' 가 느껴지게 한 박자 느려진다 (규칙은 그대로 — 보여 주기만 한다) */
  private dodge(e: EvOf<'strike'>, t: Told | undefined, w: World): void {
    const h = w.hero; if (this.hurtNow || h.slideT <= 0 || h.dead || e.k === 'ring' || this.clock - this.dodgeAt < 0.7) return;
    const dx = h.x - e.x, dz = h.z - e.z, d = Math.hypot(dx, dz);
    let inside = false;
    if (e.k === 'circle') inside = d < e.r + 0.25;
    else if (e.k === 'cone') inside = t ? d < e.r + 0.25 && Math.abs(turn(Math.atan2(dx, dz) - t.dir)) < 1.1 : d < e.r + 0.4;
    else if (t) { const al = dx * Math.sin(t.dir) + dz * Math.cos(t.dir), side = Math.abs(dx * Math.cos(t.dir) - dz * Math.sin(t.dir)); inside = al > -0.5 && al < t.len && side < e.r + 0.25; }
    if (!inside) return; this.dodgeAt = this.clock;
    const f = this.feel, j = this.j; f.say(h.x, 2.1, h.z, '회피!', '#bfeaff', true, true); f.slow(0.4, 0.26); f.edge('191,234,255', 0.34); f.punch(0.5);
    j.wave('#e4f8ff', h.x, h.z, 2.6, 0.3); j.star('#e4f8ff', h.x, 1, h.z, 4, 2.6, 0.22, 0.07); j.put('streak', '#ffffff', h.x - Math.sin(h.slideDir) * 1.6, 0.5, h.z - Math.cos(h.slideDir) * 1.6, { t: 0.26, dir: h.slideDir, s0: 0.5, s1: 1, sx: 1.4, sz: 3.6, op: 0.6 }); f.cue('dodge');
  }

  // ── 적의 공격이 맞는 순간 ──
  private strike(e: EvOf<'strike'>, w: World): void {
    const fx = this.fx, j = this.j, f = this.feel, [a, b, c] = TONE[e.elem], x = e.x, z = e.z, r = e.r;
    const t = this.told.find((q) => q.k === e.k && Math.abs(q.x - x) < 0.01 && Math.abs(q.z - z) < 0.01 && q.r === r);
    this.dodge(e, t, w);
    if (e.k === 'ring') { fx.ringAt(x, z, 2.4, b, 0.35); j.wave(c, x, z, 3.2, 0.4); fx.spark(x, 0.3, z, 12, b, { v: 5, up: 3, s: 0.22, life: 0.4 }); f.shake(0.14); return; }
    if (e.k === 'cone') {
      // 방패형의 휘두르기는 예고가 없다: 가까운 방패형이 보는 쪽
      let dir = t?.dir; if (dir === undefined) { const m = w.mobs.find((q) => !q.dead && q.role === 'shield' && Math.hypot(q.x + Math.sin(q.dir) * 1.2 - x, q.z + Math.cos(q.dir) * 1.2 - z) < 0.3); dir = m ? m.dir : 0; if (m) { fx.slash(e.elem, m.x, m.z, dir, 2.6, 1, false); j.put('crescent', c, m.x, 0.9, m.z, { t: 0.16, dir, s0: 2, s1: 2.8, spin: 5 }); fx.spark(x, 0.6, z, 6, b, { v: 3, up: 3, s: 0.2, life: 0.35 }); f.shake(0.08); return; } }
      fx.slash(e.elem, x, z, dir, r, 3, false); j.put('crescent', c, x, 1, z, { t: 0.22, dir, s0: r * 0.7, s1: r * 1.05, spin: 3 }); j.put('crescent', a, x, 0.5, z, { t: 0.3, dir, s0: r * 0.5, s1: r * 0.9, spin: -2, op: 0.8 });
      for (let k = -1; k <= 1; k++) { const q = dir + k * 0.7; fx.spark(x + Math.sin(q) * r * 0.75, 0.4, z + Math.cos(q) * r * 0.75, 4, b, { v: 3, up: 4, s: 0.22, life: 0.4 }); }
      f.shake(0.16); return;
    }
    if (e.k === 'line') {
      const dir = t?.dir ?? 0, len = t?.len ?? 8, sx = Math.sin(dir), cz = Math.cos(dir);
      j.line(a, c, x, z, dir, len, r * 1.1, 0.34, 0.5); for (let k = 0; k < 4; k++) { const d = ((k + 0.6) / 4) * len, px = x + sx * d, pz = z + cz * d; j.later(k * 0.03, () => { fx.gush(e.elem, px, pz, 0.8); fx.spark(px, 0.2, pz, 3, DUST, { v: 2.4, up: 2, s: 0.26, life: 0.4 }); }); }
      j.wave(b, x + sx * len, z + cz * len, r * 1.6, 0.3); f.shake(0.2); return;
    }
    // 원: 바닥이 터지고 그 원소가 솟는다
    const big = r >= 2;
    fx.discAt(x, z, r, a, 0.34, 0.65); j.wave(b, x, z, r * 1.15, 0.32); fx.gush(e.elem, x, z, 0.7 + r * 0.3); fx.spark(x, 0.3, z, 6 + r * 2, b, { v: r * 1.6, up: 4.5, s: 0.22 });
    if (big) { j.wave(c, x, z, r * 1.5, 0.42, 0.06); if (!j.lite) for (let k = 0; k < 4; k++) { const q = k * 1.571 + x; fx.gush(e.elem, x + Math.sin(q) * r * 0.62, z + Math.cos(q) * r * 0.62, 0.6); } if (e.elem === 'earth' || e.elem === 'dark') j.put('crack', b, x, 0.07, z, { t: 0.6, hold: 0.45, s0: r * 0.5, s1: r, dir: Math.random() * TAU }); }
    f.shake(big ? 0.2 : 0.1);
  }
}
