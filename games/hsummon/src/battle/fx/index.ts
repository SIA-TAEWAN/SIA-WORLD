/**
 * 전투 이펙트 (scene.ts 가 부른다). 규칙이 낸 사건 (Ev) 과 화면의 유닛만 보고 그린다 — 결과 · 기록 · 난수에는 닿지 않는다.
 *   on(evs, k)   사건 하나를 그리기 직전에: 그 사건에 얹을 이펙트 (타격 · 원소 · 상태 · 쓰러짐 · 웨이브 · 끝). 타격이면 그 세기의 눈금을 feel 에 남긴다 (장면이 소리 · 진동에 쓴다)
 *   ult(s, …)    필살기 컷인이 끝난 바로 뒤의 큰 한 방
 *   step(ms)     프레임마다 (알갱이 · 차례 빛 · 대상 화살표 · 상태 표시). 돌려주는 값은 유닛 몸짓의 시간 배율 (멈칫 · 느리게)
 *   sync(b)      사건을 다 그린 뒤: 상태 표시를 지금 전투 상태에 맞춘다
 *   reset / clear  새 전투 · 나가기
 * 상태 이름 (st 의 k) 은 문자열 그대로 받는다: 모르는 이름도 좋은 효과 / 나쁜 효과의 기본 그림으로 보인다.
 * 움직임 줄이기 (calm) 면 흔들림 · 번쩍임 · 알갱이 없이 옅은 빛 하나만, ×3 이면 무거운 것 (멈칫 · 당기기 · 어둡게) 을 뺀다.
 */
import type Phaser from 'phaser';
import type { BU, Battle, Ev } from '../../../../../supabase/functions/_shared/hsummon/battle.ts';
import { ADD, ALIGN, FxCore, HOLD, INOUT, SPIN, TEX, UNDER } from './core';
import { bitOf, cast, impact, implode, palOf, shoot, skill, strike, support, sweep } from './elements';
import { feelOf, type Feel } from '../feel';

/** scene.ts 의 UnitView 에서 이펙트가 보는 것 */
export interface FxUnit {
  readonly u: BU; readonly h: number; readonly facing: number; readonly headY: number;
  root: { x: number; y: number }; tx: number; ty: number;
  dead: boolean; sh: number; marked: boolean; focused: boolean;
  /** 맞을 때 밀리는 정도 (1 = 보통) */
  kb: number;
}
type Views = ReadonlyMap<number, FxUnit>;
const PI = Math.PI, TAU = PI * 2;
const rnd = (a: number, b: number): number => a + Math.random() * (b - a);

/** 상태의 색. 모르는 이름은 좋은 것 금빛 · 나쁜 것 보라 */
const ST_C: Record<string, number> = { burn: 0xff8a3d, poison: 0xb76cff, stun: 0xffe14d, bind: 0x7fd65a, slow: 0x7cc8ff, atkdn: 0xa9a6c8, taunt: 0xffb24a, defup: 0x8fdcff, dmgdn: 0x8fdcff, haste: 0x9dff8f, atkup: 0xff9a4a, shield: 0x9fe6ff, wet: 0x5cc8ff, shock: 0xffe95a, bleed: 0xff5a6e, thorns: 0x9bd66a, enrage: 0xff4a3d };
const ST_GOOD = new Set(['taunt', 'defup', 'dmgdn', 'haste', 'atkup', 'shield', 'regen', 'critup', 'spdup', 'immune', 'barrier', 'reflect', 'guard']);
const ST_BAD = new Set(['burn', 'poison', 'stun', 'bind', 'slow', 'atkdn', 'wet', 'shock', 'defdn', 'spddn', 'freeze', 'sleep', 'curse', 'bleed', 'silence', 'blind', 'weak', 'mark']);
/** 전투 상태 (BU) 에서 남은 턴을 읽을 수 있는 것 */
const ST_FIELD = ['burn', 'poison', 'stun', 'bind', 'slow', 'atkdn', 'wet', 'shock', 'bleed', 'taunt', 'defup', 'dmgdn', 'haste', 'atkup'];
const AREA = new Set(['all', 'row', 'front']);
const CONF = [0xffd766, 0xff7a8a, 0x7cc8ff, 0x9dff8f, 0xffffff, 0xc9a2ff];

export class BattleFx {
  readonly core: FxCore;
  private actor: FxUnit | null = null;
  private area = false;
  /** 이번 행동에서 이미 큰 그림을 그린 대상 */
  private struck = new Set<number>();
  private shield = new Map<number, number>();
  /** 유닛마다 걸린 상태 → 사라지는 때 (이펙트 시계 ms, Infinity = 전투 상태가 알려 줄 때까지) */
  private stat = new Map<number, Map<string, number>>();
  private clock = 0; private tickA = 0; private tickB = 0; private tickN = 0;
  private finale = false; private ulting = false; private ultId = 0;
  /** num() 이 읽는 지금 사건의 성질 */
  private big = false;
  /** 지금 사건이 치명타인지 (숫자 뒤의 섬광) */
  private crit = false;
  /** 방금 그린 타격의 눈금 (feel.ts): 장면이 소리 · 진동을 고를 때 읽는다. 타격이 아니면 null */
  feel: Feel | null = null;
  /** 이번 행동의 타격 수 · 피해 합 · 맞은 대상 (연타의 합계 숫자) */
  private hits = 0; private sum = 0; private sumTg = new Set<number>();
  private focusIm: Phaser.GameObjects.Image;
  private markIm: Phaser.GameObjects.Image[] = [];

  constructor(scene: Phaser.Scene, private views: Views, font: string, dpr: number) {
    this.core = new FxCore(scene, font, dpr);
    this.focusIm = scene.add.image(0, 0, TEX, 'wave').setBlendMode(1).setDepth(8).setVisible(false);
    for (let i = 0; i < 4; i++) this.markIm.push(scene.add.image(0, 0, TEX, 'arrow').setRotation(PI).setTint(0xff6b6b).setDepth(390).setVisible(false));
  }

  /** 새 전투 */
  reset(bright: boolean): void {
    this.clear();
    this.core.bright = bright;
  }
  /** 모두 치운다 (나가기 · 전투 끝 · 새 전투) */
  clear(): void {
    this.core.clear();
    this.actor = null; this.struck.clear(); this.shield.clear(); this.stat.clear();
    this.finale = false; this.ulting = false; this.big = false; this.crit = false;
    this.feel = null; this.hits = 0; this.sum = 0; this.sumTg.clear();
    this.focusIm.setVisible(false);
    for (const m of this.markIm) m.setVisible(false);
  }

  // ----- scene.ts 의 옛 함수들이 넘겨 주는 것 -----
  num(x: number, y: number, text: string, color: string, size: number): void { this.core.num(x, y, text, color, this.big ? size * 1.18 : size, this.big, this.crit ? 0xff8a1f : 0); }
  shake(power: number): void { this.core.shake(this.big ? power * 1.5 : power * 1.15, this.big ? 190 : 140); }
  bits(x: number, y: number, color: number, n: number): void { this.core.burst('conf', x, y, n, 90 * this.core.dpr, 260 * this.core.dpr, 0.5, 7 * this.core.dpr, 3 * this.core.dpr, color, 0xffffff, SPIN, 500 * this.core.dpr, 1.2); }

  private at(v: FxUnit): { x: number; y: number } { return { x: v.root.x, y: v.root.y - v.h * 0.5 }; }
  /** k 번째 (행동) 뒤로 이어지는 타격의 대상들, 같은 편에게 가는 효과가 있는지 */
  private ahead(evs: Ev[], k: number, u: number): { tg: number[]; ally: boolean } {
    const tg: number[] = [];
    let ally = false;
    const side = this.views.get(u)?.u.side;
    for (let i = k + 1; i < evs.length; i++) {
      const e = evs[i];
      if (e.t === 'act' || e.t === 'turn' || e.t === 'wave' || e.t === 'end') break;
      if (e.t === 'hit' && e.u === u) tg.push(e.tg);
      else if ((e.t === 'heal' || e.t === 'shield' || e.t === 'st' || e.t === 'revive') && this.views.get(e.tg)?.u.side === side) ally = true;
    }
    return { tg, ally };
  }
  /** 적 한쪽 (side) 의 살아 있는 유닛이 선 네모: 쓸고 지나가는 이펙트의 범위 */
  private box(side: number, only?: number[]): { x0: number; x1: number; yT: number; yB: number; h: number } | null {
    let x0 = 1e9, x1 = -1e9, yT = 1e9, yB = -1e9, h = 0, n = 0;
    for (const [i, v] of this.views) {
      if (v.u.side !== side || v.dead || (only && !only.includes(i))) continue;
      x0 = Math.min(x0, v.tx); x1 = Math.max(x1, v.tx); yT = Math.min(yT, v.ty); yB = Math.max(yB, v.ty); h += v.h; n++;
    }
    if (!n) return null;
    h /= n;
    return { x0: x0 - h * 0.5, x1: x1 + h * 0.5, yT, yB, h };
  }
  private style(v: FxUnit): 'melee' | 'ranged' | 'magic' | 'slam' | 'fast' {
    const r = v.u.def.role as string;
    return r === 'ranged' ? 'ranged' : r === 'support' || r === 'control' ? 'magic' : r === 'tank' ? 'slam' : r === 'fast' ? 'fast' : 'melee';
  }
  private good(k: string, tg: FxUnit): boolean {
    if (ST_GOOD.has(k)) return true;
    if (ST_BAD.has(k)) return false;
    if (/up$/.test(k)) return true;
    if (/dn$|down$/.test(k)) return false;
    // 모르는 상태: 방금 행동한 쪽이 제 편에게 건 것이면 좋은 효과
    return !!this.actor && this.actor.u.side === tg.u.side;
  }
  private mark(i: number, k: string, forever: boolean): void {
    let m = this.stat.get(i);
    if (!m) this.stat.set(i, (m = new Map()));
    m.set(k, forever ? Infinity : this.clock + 6000);
  }

  /** 사건 하나를 그리기 직전. 돌려주는 약속이 있으면 장면이 그만큼 기다린다 (마지막 일격의 느린 한순간뿐) */
  on(evs: Ev[], k: number, speed: number): Promise<void> | undefined {
    const c = this.core, e = evs[k];
    c.speed = speed;
    this.big = false; this.crit = false; this.feel = null;
    switch (e.t) {
      case 'wave': this.wave(e.n); return;
      case 'turn': if (this.ulting) { this.ulting = false; c.shade(0); } return;
      case 'skip': {
        const v = this.views.get(e.u);
        if (v && e.why === 'stun') c.burst('star', v.root.x, v.root.y - v.headY, 5, v.h * 0.5, v.h * 1.2, 0.5, v.h * 0.18, v.h * 0.06, 0xffe14d, 0xffffff, ADD | SPIN, 0, 2);
        return;
      }
      case 'act': this.act(evs, k, e.u, e.a); return;
      case 'hit': return this.hit(evs, k, e);
      case 'dot': {
        const v = this.views.get(e.tg);
        if (!v) return;
        const p = this.at(v), col = ST_C[e.k] ?? 0xc88bff;
        if (c.soft) { c.pulse('dot', p.x, p.y, 240, v.h, v.h, col, ADD); return; }
        if (e.k === 'burn') c.burst('dot', p.x, p.y, 7, v.h * 0.4, v.h * 1.3, 0.55, v.h * 0.14, v.h * 0.03, col, 0xffd27a, ADD, -v.h * 1.8, 1.5);
        else if (e.k === 'bleed') c.burst('drop', p.x, p.y - v.h * 0.1, 6, v.h * 0.2, v.h * 0.9, 0.5, v.h * 0.11, v.h * 0.05, col, 0xffa3ad, 0, v.h * 4.5, 0, 0, PI, 1.3);
        else if (e.k === 'thorns') c.burst('shard', p.x, p.y, 6, v.h * 0.8, v.h * 1.8, 0.42, v.h * 0.12, v.h * 0.04, col, 0xeaffd2, ADD | SPIN, v.h * 2, 1.5);
        else { c.rise('orb', p.x, p.y + v.h * 0.3, v.h * 0.7, v.h * 0.5, 6, v.h * 0.5, v.h * 1.2, 0.6, v.h * 0.06, v.h * 0.13, col, 0xe6c8ff, ADD | INOUT); c.pulse('smoke', p.x, p.y, 320, v.h * 0.6, v.h * 1.1, col, 0, { a: 0.4 }); }
        return;
      }
      case 'heal': {
        const v = this.views.get(e.tg);
        if (!v) return;
        const p = this.at(v), feet = v.root.y - v.h * 0.02;
        if (c.soft) { c.pulse('dot', p.x, p.y, 280, v.h, v.h, 0x8dffa8, ADD); return; }
        c.pulse('ring', p.x, feet, 420, v.h * 0.3, v.h * 1.6, 0x8dffa8, ADD | UNDER, { ry: 0.32 });
        c.pulse('dot', p.x, p.y, 360, v.h * 0.8, v.h * 1.5, 0x4fd67a, ADD, { a: 0.45 });
        c.rise('plus', p.x, feet, v.h * 0.8, v.h * 0.5, 5, v.h * 0.6, v.h * 1.3, 0.85, v.h * 0.13, v.h * 0.1, 0x8dffa8, 0xd8ffe0, INOUT);
        c.rise('dot', p.x, feet, v.h * 0.9, v.h * 0.3, 8, v.h * 0.5, v.h * 1.6, 0.9, v.h * 0.09, v.h * 0.03, 0x8dffa8, 0xffffff, ADD | INOUT, 0, v.h * 0.3);
        return;
      }
      case 'shield': {
        const v = this.views.get(e.tg);
        if (!v) return;
        const p = this.at(v);
        this.shield.set(e.tg, e.sh);
        this.mark(e.tg, 'shield', true);
        if (c.soft) { c.pulse('hex', p.x, p.y, 300, v.h * 1.2, v.h * 1.2, 0x9fe6ff, ADD); return; }
        // 육각 방패가 넘치게 커졌다가 자리 잡는다
        c.pulse('hex', p.x, p.y, 200, v.h * 0.5, v.h * 1.55, 0xffffff, ADD, { a: 0.9 });
        c.pulse('hex', p.x, p.y, 420, v.h * 1.5, v.h * 1.2, 0x9fe6ff, ADD, { delay: 150, a: 0.8 });
        c.burst('spark', p.x, p.y, 8, v.h * 1.2, v.h * 2.4, 0.3, v.h * 0.35, v.h * 0.1, 0x9fe6ff, 0xffffff, ADD | ALIGN, 0, 2.5);
        return;
      }
      case 'st': {
        const v = this.views.get(e.tg);
        if (v) this.status(v, e.tg, e.k);
        return;
      }
      case 'die': {
        const v = this.views.get(e.tg);
        if (v) this.die(v, e.tg);
        return;
      }
      case 'revive': {
        const v = this.views.get(e.tg);
        if (!v) return;
        const p = this.at(v), feet = v.root.y;
        if (c.soft) { c.pulse('dot', p.x, p.y, 320, v.h * 1.2, v.h * 1.2, 0xfff3b0, ADD); return; }
        c.pulse('spark', p.x, feet, 620, v.h * 4.4, v.h * 4.8, 0xfff3b0, ADD, { rot: PI / 2, ry: 2.2, ox: 0.92, a: 0.85 });
        c.pulse('ring', p.x, feet, 520, v.h * 0.3, v.h * 2.1, 0xfff3b0, ADD | UNDER, { ry: 0.32 });
        c.rise('star', p.x, feet, v.h, v.h * 0.4, 10, v.h * 0.7, v.h * 1.8, 1, v.h * 0.18, v.h * 0.05, 0xfff3b0, 0xffffff, ADD | INOUT | SPIN);
        c.flash(0xfff3b0, 0.14);
        return;
      }
      case 'pull': {
        const v = this.views.get(e.tg);
        if (!v || c.soft) return;
        const p = this.at(v);
        c.pulse('ring', p.x, p.y, 260, v.h * 1.8, v.h * 0.3, 0x8a7dff, ADD);
        implode(c, 'orb', p.x, p.y, v.h * 0.9, 8, 0.24, v.h * 0.09, 0x8a7dff, 0xc9ceff);
        c.burst('spark', p.x, p.y, 6, v.h * 3, v.h * 5, 0.2, v.h * 0.7, v.h * 0.2, 0xc9ceff, 0x8a7dff, ADD | ALIGN, 0, 2, v.facing > 0 ? PI - 0.3 : -0.3, v.facing > 0 ? PI + 0.3 : 0.3);
        return;
      }
      case 'end': this.end(e.win); return;
    }
    return;
  }

  private wave(n: number): void {
    const c = this.core;
    if (c.soft) return;
    if (n > 0) {
      // 웨이브를 넘겼다: 바람 줄기가 지나가고 살아 있는 아군이 폴짝
      for (let i = 0; i < 6; i++) c.p('spark', -c.W * 0.2, c.H * rnd(0.25, 0.9), c.W * rnd(2.2, 3.4), 0, 0.5, c.W * 0.5, c.W * 0.3, i % 2 ? 0xffffff : 0xffe27a, ADD | ALIGN, 0, 0, 0.5, 0.7);
      this.hop(0);
    }
    // 새 적이 들어온 뒤 (scene 이 이 사건에서 만든다): 보스는 위에서 떨어져 쿵 — 발밑 충격파 · 먼지 · 금
    c.after(30, () => {
      for (const v of this.views.values()) {
        if (v.u.side !== 1 || v.dead) continue;
        const boss = v.u.boss;
        if (boss) v.root.y = v.ty - c.H * 0.55;
        c.after(boss ? 330 : 300, () => {
          const x = v.tx, y = v.ty, h = v.h;
          if (!boss) { c.burst('smoke', x, y, 3, h * 0.4, h * 1, 0.5, h * 0.3, h * 0.6, 0xf5e6c8, 0xd9c8a0, UNDER, -h * 0.2, 2, -PI, 0); return; }
          const p = palOf(v.u.elem);
          c.pulse('wave', x, y, 520, h * 0.5, h * 3.6, 0xffffff, ADD | UNDER, { ry: 0.3 });
          c.pulse('wave', x, y, 620, h * 0.4, h * 2.8, p.a, ADD | UNDER, { ry: 0.3, delay: 90 });
          c.crack(x, y, h * 1.5, p.a, 1100, 6);
          c.burst('smoke', x, y, 10, h * 0.8, h * 2.4, 0.8, h * 0.5, h * 1.1, 0xf5e6c8, 0xd9c8a0, UNDER, -h * 0.3, 1.8, -PI, 0);
          c.burst('shard', x, y, 12, h * 1.5, h * 3.6, 0.8, h * 0.13, h * 0.07, p.a, 0x8a6a4a, SPIN, h * 8, 0.3, -PI * 0.92, -PI * 0.08);
          c.shake(0.011, 260); c.flash(p.a, 0.2); c.freeze(50); c.punch(0.04);
        });
      }
    });
  }
  /** 한쪽의 살아 있는 유닛이 차례로 폴짝 뛴다 (자리는 장면이 제자리로 되돌린다) */
  private hop(side: number): void {
    let i = 0;
    for (const v of this.views.values()) if (v.u.side === side && !v.dead) this.core.after(i++ * 70, () => { if (!v.dead) v.root.y = v.ty - v.h * 0.16; });
  }

  private act(evs: Ev[], k: number, ui: number, a: number): void {
    const c = this.core, s = this.views.get(ui);
    this.struck.clear();
    this.hits = 0; this.sum = 0; this.sumTg.clear();
    this.actor = s ?? null;
    if (!s) return;
    this.area = false;
    if (c.soft) return;
    const p = this.at(s), el = s.u.elem as string, pal = palOf(el);
    if (a === 3) {
      // 보스가 힘을 모은다: 붉은 기운이 빨려 들고 발밑 고리가 조인다
      implode(c, 'dot', p.x, p.y, s.h * 1.6, 20, 0.5, s.h * 0.12, 0xff5d6c, 0xffb0a0);
      c.pulse('ring', p.x, s.root.y, 560, s.h * 3, s.h * 0.6, 0xff5d6c, ADD | UNDER, { ry: 0.32 });
      c.pulse('dot', p.x, p.y, 520, s.h * 0.6, s.h * 2.2, 0xff3040, ADD, { a: 0.5 });
      c.shake(0.004, 300);
      return;
    }
    const sk = a === 1 ? s.u.def.sk : a === 2 ? s.u.def.ult : null;
    const look = this.ahead(evs, k, ui);
    const tgt = look.tg.filter((x, i, l) => l.indexOf(x) === i);
    this.area = a > 0 && tgt.length > 0 && (AREA.has((sk?.tg ?? '') as string) || tgt.length >= 3);
    if (a === 2) {
      // 필살기: 장면이 어두워지고 원소 색으로 물든다. 큰 한 방은 컷인 뒤 (ult)
      this.ulting = true; this.ultId++;
      if (!c.lite) c.shade(0.5, pal.a, 0.14);
      cast(c, el, p.x, p.y, s.h, true);
      return;
    }
    const style = this.style(s);
    if (a === 1) {
      cast(c, el, p.x, p.y, s.h, false);
      if (!tgt.length) { if (look.ally) support(c, el, p.x, p.y, s.h, false); return; }
      if (this.area) { this.sweepAt(s, tgt, 230, false); return; }
    }
    if (!tgt.length) return;
    // 한 대상 (또는 튀는 공격): 원거리 · 마법은 날아가는 것, 근접은 앞으로 긋는 줄기
    if (style === 'ranged' || style === 'magic') {
      let d = 0;
      for (const i of tgt.slice(0, 4)) {
        const v = this.views.get(i);
        if (!v) continue;
        const q = this.at(v), from = { x: p.x + s.facing * s.h * 0.3, y: p.y - s.h * 0.05 };
        if (d === 0) shoot(c, el, from.x, from.y, q.x, q.y, s.h, 190, style === 'magic'); else { const wait = d; c.after(wait, () => shoot(c, el, from.x, from.y, q.x, q.y, s.h, 150, style === 'magic')); }
        d += 45;
      }
    } else {
      const v = this.views.get(tgt[0]);
      if (v) {
        const q = this.at(v), fx = s.root.x + s.facing * s.h * 0.45, ang = Math.atan2(q.y - p.y, q.x - fx), len = Math.hypot(q.x - fx, q.y - p.y);
        c.after(90, () => {
          // 내딛는 자리에서 대상까지 뻗는 원소 색 줄기
          c.pulse('spark', (fx + q.x) / 2, (p.y + q.y) / 2, 170, len * 0.4, len * 1.15, pal.a, ADD, { rot: ang, ry: 1.3, a: 0.7 });
          if (style === 'slam') {
            // 탱커: 땅을 타고 달려가는 충격파와 먼지
            c.pulse('wave', fx, s.root.y, 130, s.h * 0.8, s.h * 1.6, pal.a, ADD | UNDER, { x1: q.x, y1: v.root.y, ry: 0.3, a: 0.9 });
            c.pulse('wave', fx, s.root.y, 150, s.h * 0.6, s.h * 1.2, 0xffffff, ADD | UNDER, { x1: q.x, y1: v.root.y, ry: 0.3, a: 0.7, delay: 30 });
            c.burst('smoke', fx, s.root.y, 3, s.h * 0.5, s.h * 1.2, 0.5, s.h * 0.3, s.h * 0.7, 0xf5e6c8, 0xd9c8a0, UNDER, -s.h * 0.2, 2, -PI, 0);
          } else {
            // 베는 캐릭터: 날아가는 검기 (원소 색 초승달 + 흰 심)
            c.pulse('cres', fx, p.y, 130, s.h * 0.7, s.h * 1.35, pal.a, ADD, { x1: q.x, y1: q.y, rot: ang, ry: 0.8, a: 0.9 });
            c.pulse('cres', fx, p.y, 120, s.h * 0.5, s.h * 1.0, 0xffffff, ADD, { x1: q.x, y1: q.y, rot: ang, ry: 0.45, a: 0.9 });
          }
        });
        c.after(110, () => c.burst('spark', s.root.x + s.facing * s.h * 0.4, p.y, 5, s.h * 4, s.h * 7, 0.16, s.h * 0.8, s.h * 0.3, pal.b, pal.a, ADD | ALIGN, 0, 2, s.facing > 0 ? -0.2 : PI - 0.2, s.facing > 0 ? 0.2 : PI + 0.2));
      }
    }
  }
  private sweepAt(s: FxUnit, tgt: number[], ms: number, big: boolean): void {
    const c = this.core, b = this.box(1 - s.u.side, tgt);
    if (!b) return;
    const near = s.u.side === 0 ? b.x0 : b.x1, far = s.u.side === 0 ? b.x1 : b.x0;
    sweep(c, s.u.elem, near, far, b.yT, b.yB, b.h, ms, big);
  }
  /** 필살기 컷인이 끝난 바로 뒤 (컷인을 꺼 두었으면 행동 바로 뒤): 큰 한 방 */
  ult(s: FxUnit, evs: Ev[], k: number): void {
    const c = this.core;
    if (c.soft) return;
    const el = s.u.elem as string, pal = palOf(el), look = this.ahead(evs, k, s.u.i);
    const tgt = look.tg.filter((x, i, l) => l.indexOf(x) === i);
    const p = this.at(s);
    c.pulse('wave', p.x, s.root.y, 420, s.h * 0.5, s.h * 3.2, pal.b, ADD | UNDER, { ry: 0.32 });
    this.ulting = true;
    const id = ++this.ultId;
    if (!c.lite) { c.shade(0.5, pal.a, 0.14); c.punch(0.035); }
    // 집중선: 화면 가장자리에서 맞을 자리 (여럿이면 그 한가운데) 로 모인다
    {
      const b = tgt.length ? this.box(1 - s.u.side, tgt) : null;
      if (b) c.lines((b.x0 + b.x1) / 2, (b.yT + b.yB) / 2 - b.h * 0.5, c.bright ? pal.a : 0xffffff, 520);
    }
    if (!tgt.length) {
      // 아군에게 쓰는 필살기: 우리 쪽 전체에 빛이 번진다
      support(c, el, p.x, p.y, s.h, true);
      const b = this.box(s.u.side);
      if (b) c.rise(bitOf(el) === 'shard' ? 'star' : bitOf(el), (b.x0 + b.x1) / 2, b.yB, b.x1 - b.x0, b.yB - b.yT + b.h, 18, b.h * 0.4, b.h * 1.2, 1.4, b.h * 0.1, b.h * 0.04, pal.a, pal.b, ADD | INOUT);
    } else if (this.area || tgt.length >= 2) this.sweepAt(s, tgt, 260, true);
    else {
      const v = this.views.get(tgt[0]);
      if (v) { const q = this.at(v); c.after(170, () => { skill(c, el, q.x, q.y, v.h, s.facing, 1.4); c.pulse('wave', q.x, q.y, 480, v.h * 0.5, v.h * 3.4, pal.b, ADD); }); this.struck.add(tgt[0]); }
    }
    // 어두운 막은 타격이 지나간 뒤에 걷힌다 (다음 차례가 먼저 오면 그때)
    c.after(1150, () => { if (this.ulting && this.ultId === id) { this.ulting = false; c.shade(0); } });
  }

  private hit(evs: Ev[], k: number, e: Extract<Ev, { t: 'hit' }>): Promise<void> | undefined {
    const c = this.core, v = this.views.get(e.tg), src = this.views.get(e.u);
    if (!v) return;
    const share = e.dmg / Math.max(1, v.u.max);
    this.big = e.crit || share >= 0.25;
    this.crit = e.crit;
    const { x, y } = this.at(v), h = v.h;
    const el = (src ? src.u.elem : 'fire') as string, pal = palOf(el);
    const shieldBefore = this.shield.get(e.tg) ?? v.sh;
    const broke = shieldBefore > 0 && e.sh <= 0;
    this.shield.set(e.tg, e.sh);
    if (e.sh <= 0) this.stat.get(e.tg)?.delete('shield');
    const next = evs[k + 1];
    const multi = !!next && next.t === 'hit' && next.u === e.u;
    // 이 행동의 타격인가 (반격 · 가시는 세지 않는다), 이 뒤로 같은 행동의 타격이 더 있는가
    const own = !!this.actor && this.actor.u.i === e.u;
    let last = true;
    for (let i = k + 1; i < evs.length; i++) { const n = evs[i]; if (n.t === 'act' || n.t === 'turn' || n.t === 'wave' || n.t === 'end') break; if (n.t === 'hit' && n.u === e.u) { last = false; break; } }
    const f = feelOf({ a: e.a, crit: e.crit, edge: e.edge, share, kill: e.hp <= 0, more: multi, guard: shieldBefore > 0 && e.sh > 0, n: own ? this.hits : 0 });
    this.feel = f;
    if (own) {
      this.hits++; this.sum += e.dmg; this.sumTg.add(e.tg);
      // 여러 번 친 기술: 마지막 한 대 뒤에 합계가 크게 뜬다 (한 대상이면 그 머리 위, 여럿이면 그 무리 위)
      if (last && this.hits >= 2) {
        const sum = this.sum, one = this.sumTg.size === 1, b = one ? null : this.box(v.u.side, [...this.sumTg]);
        const tx = b ? (b.x0 + b.x1) / 2 : v.root.x, ty = b ? b.yT - b.h * 1.5 : v.root.y - v.headY - h * 0.5;
        c.after(150, () => c.num(tx, ty, '합계 ' + sum, '#fff1a8', Math.max(15 * c.dpr, h * 0.3), true, c.soft ? 0 : 0xffb84a, 1000));
      }
    }
    if (c.soft) { c.pulse('dot', x, y, 240, h * 1.1, h * 1.1, pal.a, ADD); return; }
    const dull = f.tier === 0, weak = e.edge > 0 && !dull;
    const w = (Math.min(1, share * 3) + (e.a === 2 ? 0.3 : 0) + (e.crit ? 0.3 : 0) + (weak ? 0.15 : 0)) * (dull ? 0.5 : 1);
    v.kb = Math.min(1.9, 0.75 + w * 0.75);
    const dir = src ? src.facing : -v.facing;
    // 1) 멈칫 · 흔들림 · 화면 밀림: 세기의 눈금대로 (feel.ts — 기본 공격 < 스킬 · 치명타 < 필살기, 연타는 마지막 한 대에 제대로)
    c.freeze(f.stop);
    if (f.shake > 0) c.shake(f.shake, f.shakeMs);
    c.kick(dir * h * f.kick);
    // 2) 맞은 자리의 흰 번쩍임
    c.pulse('dot', x, y, 110, h * 1.0, h * 0.7, dull ? 0xc9c6e0 : pal.b, ADD, { a: dull ? 0.35 : 0.55 });
    if (dull) {
      // 막힘 · 저항: 둔탁하게 — 잿빛 먼지 한 번, 보호막이 받아 냈으면 육각 방패가 번쩍
      c.pulse('smoke', x, y, 280, h * 0.5, h * 1.05, 0xb9b6d6, 0, { a: 0.5 });
      if (shieldBefore > 0 && e.sh > 0) c.pulse('hex', x, y, 220, h * 1.2, h * 1.32, 0x9fe6ff, ADD, { a: 0.85 });
    }
    if (weak && !e.splash) {
      // 약점: 금빛 X 자 섬광 + 겹고리 + 튀는 별
      c.pulse('spark', x, y, 250, h * 1.2, h * 3.2, 0xffe27a, ADD, { rot: PI / 4, a: 0.95 });
      c.pulse('spark', x, y, 250, h * 1.2, h * 3.2, 0xffe27a, ADD, { rot: -PI / 4, a: 0.95 });
      c.pulse('ring', x, y, 300, h * 0.3, h * 2.1, 0xffd766, ADD, { a: 0.85 });
      c.pulse('ring', x, y, 300, h * 0.2, h * 1.4, 0xffffff, ADD, { a: 0.7, delay: 60 });
      c.burst('star', x, y, 5, h * 1.5, h * 3.2, 0.42, h * 0.2, h * 0.05, 0xffe27a, 0xffffff, ADD | SPIN, h * 2, 2);
    }
    // 가장자리 번쩍임: 치명타는 금빛, 필살기의 마지막 한 대는 원소 색, 우리 편이 크게 맞으면 붉게
    if (v.u.side === 0 && (e.crit || share >= 0.2)) c.edge(0xff3040, Math.min(0.75, 0.4 + share));
    else if (e.crit) c.edge(0xffd27a, 0.5);
    else if (f.tier === 3 && !multi) c.edge(pal.a, 0.55);
    // 3) 공격 종류에 따른 모양
    const st = src ? this.style(src) : 'melee';
    const r0 = rnd(-0.6, 0.6);
    if (e.splash) c.bolt(src ? src.root.x : x, y - h, x, y, pal.a, Math.max(2, h * 0.025), 160);
    else if (st === 'ranged') {
      c.burst('spark', x, y, 5, h * 3, h * 6, 0.18, h * 0.8, h * 0.2, 0xffffff, pal.b, ADD | ALIGN, 0, 2, dir > 0 ? -0.25 : PI - 0.25, dir > 0 ? 0.25 : PI + 0.25);
      c.pulse('ring', x, y, 220, h * 0.3, h * 1.2, pal.b, ADD);
    } else if (st === 'magic') {
      c.pulse('ring', x, y, 260, h * 0.3, h * 1.5, pal.a, ADD);
      c.pulse('star', x, y, 240, h * 0.4, h * 1.3, pal.b, ADD, { rot: r0, rot1: r0 + 0.9 });
    } else if (st === 'slam') {
      c.pulse('wave', x, v.root.y, 320, h * 0.4, h * 2, pal.b, ADD | UNDER, { ry: 0.3 });
      c.pulse('cres', x, y - h * 0.1, 200, h * 1.0, h * 1.5, 0xffffff, ADD, { rot: PI / 2 + r0 * 0.3, ry: 0.9 });
      c.burst('smoke', x, v.root.y, 3, h * 0.5, h * 1.3, 0.5, h * 0.3, h * 0.7, 0xf5e6c8, 0xd9c8a0, UNDER, -h * 0.2, 2, -PI, 0);
    } else {
      // 베기: 색 초승달 + 흰 심. 빠른 캐릭터는 엇갈린 두 번
      const rot = (dir > 0 ? 0 : PI) + r0;
      c.pulse('cres', x - dir * h * 0.12, y, 210, h * 1.0, h * 1.6, pal.a, ADD, { rot: rot - 0.5 * dir, rot1: rot + 0.4 * dir, ry: 0.85 });
      c.pulse('cres', x - dir * h * 0.12, y, 170, h * 0.9, h * 1.4, 0xffffff, ADD, { rot: rot - 0.5 * dir, rot1: rot + 0.4 * dir, ry: 0.5 });
      if (st === 'fast') c.pulse('cres', x - dir * h * 0.12, y, 200, h * 0.9, h * 1.5, pal.b, ADD, { rot: rot + 1.3, rot1: rot + 0.5, ry: 0.7, delay: 50 });
    }
    // 4) 튀는 불똥 (때린 쪽 반대로) + 원소 조각. 스킬 · 필살기의 첫 타격에는 그 원소의 큰 그림
    c.burst('spark', x, y, 3 + 5 * w, h * 1.6, h * 4.2, 0.22, h * 0.45, h * 0.12, dull ? 0xc9c6e0 : 0xffffff, dull ? 0x8f8ca8 : pal.b, ADD | ALIGN, h * 2, 2.5, dir > 0 ? -1.0 : PI - 1.0, dir > 0 ? 1.0 : PI + 1.0);
    if (e.a >= 1 && !this.area && !this.struck.has(e.tg) && !e.splash) { this.struck.add(e.tg); skill(c, el, x, y, h, dir, e.a === 2 ? 1.3 : 1); }
    else {
      // 기본 공격의 첫 타격에는 그 원소의 짧은 그림 (연타 · 튀는 공격의 나머지는 조각만)
      if (e.a === 0 && !e.splash && !this.struck.has(e.tg)) { this.struck.add(e.tg); strike(c, el, x, y, h, dir, w); }
      impact(c, el, x, y, h, this.area ? w * 0.6 : Math.max(0.35, w), dir);
    }
    // 5) 치명타: 사방으로 뻗는 빛줄기 + 붉고 푸른 겹 고리 (색 번짐) + 화면 당김 · 번쩍
    if (e.crit) {
      const n = c.n(10);
      for (let i = 0; i < n; i++) { const a = (i / n) * TAU + r0; c.p('spark', x, y, Math.cos(a) * h * 5, Math.sin(a) * h * 5, 0.24, h * 1.1, h * 0.4, i % 2 ? 0xffe27a : 0xffffff, ADD | ALIGN, 0, 3, 0.6); }
      const o = Math.max(3, h * 0.035);
      c.pulse('ring', x - o, y, 260, h * 0.5, h * 2.4, 0xff3355, ADD, { a: 0.75 });
      c.pulse('ring', x + o, y, 260, h * 0.5, h * 2.4, 0x33ddff, ADD, { a: 0.75 });
      c.pulse('star', x, y, 280, h * 0.7, h * 2.1, 0xfff0b0, ADD, { rot: r0, rot1: r0 + 0.5, a: 0.8 });
      c.punch(0.045); c.flash(0xffffff, 0.2);
    } else if (share >= 0.25 || e.a === 2) c.pulse('ring', x, y, 280, h * 0.4, h * 1.9, pal.a, ADD, { a: 0.7 });
    // 6) 보호막이 깨졌다: 육각 조각이 흩어진다
    if (broke) {
      c.pulse('hex', x, y, 260, h * 1.3, h * 1.9, 0xffffff, ADD);
      c.burst('shard', x, y, 10, h * 1.5, h * 3.6, 0.55, h * 0.16, h * 0.06, 0x9fe6ff, 0xffffff, ADD | SPIN, h * 4, 1);
      c.burst('spark', x, y, 6, h * 2, h * 4, 0.25, h * 0.4, h * 0.1, 0x9fe6ff, 0xffffff, ADD | ALIGN, 0, 2);
    }
    // 7) 마지막 일격 (이 타격으로 전투를 이긴다): 느려지고 화면이 당겨진다
    if (e.hp <= 0 && !this.finale && !c.lite && v.u.side === 1) {
      let win = false, back = false;
      for (let i = k + 1; i < evs.length; i++) { const n = evs[i]; if (n.t === 'end') { win = n.win; break; } if (n.t === 'revive' && n.tg === e.tg) back = true; if (n.t === 'wave') break; }
      if (win && !back) {
        this.finale = true;
        c.slow(560, 0.22); c.punch(0.08); c.flash(pal.b, 0.32); c.shake(0.008, 240);
        c.pulse('wave', x, y, 620, h * 0.5, h * 4.4, 0xffffff, ADD);
        c.pulse('star', x, y, 520, h * 1, h * 3.6, pal.b, ADD, { rot: 0, rot1: 0.7 });
        return new Promise((ok) => window.setTimeout(ok, 300 / c.speed));
      }
    }
    return;
  }

  private status(v: FxUnit, i: number, k: string): void {
    const c = this.core, good = this.good(k, v), col = ST_C[k] ?? (good ? 0xffd766 : 0xb38cff);
    const { x, y } = this.at(v), h = v.h, feet = v.root.y;
    this.mark(i, k, ST_FIELD.includes(k) || k === 'enrage');
    if (c.soft) { c.pulse('dot', x, y, 260, h, h, col, ADD); return; }
    if (k === 'enrage') {
      // 격노 (지옥의 보스): 붉은 불기둥이 솟고 바닥이 갈라진다 — 좋은 · 나쁜 효과의 화살표는 쓰지 않는다
      c.flash(col, 0.22);
      c.pulse('wave', x, feet, 560, h * 0.5, h * 3.6, col, ADD | UNDER, { ry: 0.3 });
      c.pulse('ring', x, y, 380, h * 0.6, h * 2.4, 0xffb04a, ADD);
      c.rise('dot', x, feet, h * 0.9, h * 0.4, 18, h * 0.9, h * 2.4, 0.8, h * 0.16, h * 0.04, col, 0xffd27a, ADD);
      c.burst('spark', x, y, 10, h * 1.4, h * 3, 0.32, h * 0.36, h * 0.1, col, 0xffe0a0, ADD | ALIGN, 0, 2.2);
      c.crack(x, feet, h * 1.3, col, 1000, 6);
      c.punch(0.05); c.shake(0.009, 260);
      return;
    }
    if (good) {
      // 좋은 효과: 발밑 빛 고리 + 솟는 화살표 셋
      c.pulse('ring', x, feet, 420, h * 0.4, h * 1.7, col, ADD | UNDER, { ry: 0.32 });
      for (let j = 0; j < 3; j++) c.pulse('arrow', x + (j - 1) * h * 0.3, y + h * 0.25, 460, h * 0.26, h * 0.3, col, HOLD, { y1: y - h * 0.5, delay: j * 70 });
      c.rise('dot', x, feet, h * 0.8, h * 0.3, 6, h * 0.6, h * 1.5, 0.7, h * 0.09, h * 0.03, col, 0xffffff, ADD | INOUT);
      return;
    }
    // 나쁜 효과: 가라앉는 화살표 둘 + 몸에 내려앉는 어두운 색
    c.pulse('orb', x, y - h * 0.4, 420, h * 1.1, h * 1.2, c.mix(col, 0x1a1020, 0.45), 0, { y1: y + h * 0.15, a: 0.42 });
    for (let j = 0; j < 2; j++) c.pulse('arrow', x + (j - 0.5) * h * 0.4, y - h * 0.45, 440, h * 0.26, h * 0.3, col, HOLD, { y1: y + h * 0.2, rot: PI, delay: j * 80 });
    if (k === 'stun') c.burst('star', x, v.root.y - v.headY, 6, h * 0.6, h * 1.4, 0.5, h * 0.2, h * 0.06, col, 0xffffff, ADD | SPIN, 0, 2);
    else if (k === 'bind') { c.pulse('ring', x, y + h * 0.1, 320, h * 2, h * 0.8, col, ADD, { ry: 0.34 }); c.burst('leaf', x, y, 5, h * 0.6, h * 1.5, 0.6, h * 0.14, h * 0.08, col, 0x3e9c3a, SPIN, h, 1.5); }
    else if (k === 'burn') c.burst('dot', x, y, 8, h * 0.5, h * 1.4, 0.55, h * 0.14, h * 0.03, col, 0xffd27a, ADD, -h * 1.8, 1.5);
    else if (k === 'poison') c.rise('orb', x, y + h * 0.3, h * 0.7, h * 0.5, 7, h * 0.5, h * 1.2, 0.7, h * 0.06, h * 0.13, col, 0xe6c8ff, ADD | INOUT);
    else if (k === 'slow') c.burst('drop', x, y - h * 0.5, 5, h * 0.1, h * 0.5, 0.6, h * 0.1, h * 0.06, col, 0xffffff, ADD, h * 4, 0, 0, PI, 1.3);
    else if (k === 'wet') { c.pulse('ring', x, v.root.y, 360, h * 0.4, h * 1.5, col, ADD | UNDER, { ry: 0.32 }); c.burst('drop', x, y - h * 0.45, 7, h * 0.2, h * 0.9, 0.55, h * 0.12, h * 0.06, col, 0xffffff, ADD, h * 5, 0, 0, PI, 1.3); }
    else if (k === 'shock') { c.bolt(x - h * 0.35, y - h * 0.7, x + h * 0.25, y + h * 0.35, col, Math.max(2, h * 0.022), 170); c.burst('spark', x, y, 6, h * 1.2, h * 2.6, 0.24, h * 0.34, h * 0.1, col, 0xffffff, ADD | ALIGN, 0, 2.5); }
    else if (k === 'bleed') c.burst('drop', x, y - h * 0.1, 7, h * 0.3, h * 1.1, 0.5, h * 0.12, h * 0.05, col, 0xffa3ad, 0, h * 4.5, 0, 0, PI, 1.3);
    else c.burst('dot', x, y, 5, h * 0.4, h * 1.1, 0.5, h * 0.1, h * 0.03, col, 0xffffff, ADD, h * 1.5, 1.5);
  }

  private die(v: FxUnit, i: number): void {
    const c = this.core, { x, y } = this.at(v), h = v.h, pal = palOf(v.u.elem), boss = v.u.boss;
    this.stat.delete(i); this.shield.delete(i);
    if (c.soft) { c.pulse('dot', x, y, 320, h * 1.2, h * 1.2, 0xffffff, ADD); return; }
    // 쓰러지는 순간: 하얗게 굳었다가 (scene 의 UnitView.die) 흩어진다 — 보스는 더 길게 멈추고 가장자리가 번쩍인다
    c.freeze(boss ? 150 : 70);
    if (boss) c.edge(pal.b, 0.7);
    // 몸이 빛 알갱이로 흩어져 올라간다 + 터지는 고리 + 올라가는 넋
    c.pulse('dot', x, y, 180, h * 1.3, h * 0.9, pal.b, ADD, { a: 0.6 });
    c.pulse('wave', x, y, 380, h * 0.4, h * (boss ? 3.6 : 2.3), pal.b, ADD);
    c.rise('dot', x, v.root.y, h * 0.7, h * 0.9, boss ? 30 : 16, h * 0.5, h * 1.8, 0.9, h * 0.13, h * 0.03, pal.a, 0xffffff, ADD, 0, h * 0.6);
    c.burst(bitOf(v.u.elem), x, y, boss ? 16 : 8, h * 1.2, h * 3, 0.6, h * 0.14, h * 0.05, pal.a, pal.b, bitOf(v.u.elem) === 'shard' || bitOf(v.u.elem) === 'leaf' ? SPIN : ADD, h * 3, 1.2);
    c.pulse('dot', x, y, 620, h * 0.5, h * 0.2, 0xffffff, ADD, { y1: y - h * 1.5, a: 0.9, delay: 80 });
    // 터짐: 별 모양 섬광 + 여덟 방향으로 뻗는 원소 색 빛줄기
    c.pulse('star', x, y, 300, h * 0.6, h * (boss ? 3.4 : 2.3), pal.b, ADD, { rot: 0, rot1: 0.6, a: 0.9 });
    { const n = c.n(8), r0 = rnd(0, TAU); for (let j = 0; j < n; j++) { const a = (j / n) * TAU + r0; c.p('spark', x, y, Math.cos(a) * h * 4.2, Math.sin(a) * h * 4.2, 0.26, h * 0.9, h * 0.3, j % 2 ? pal.a : 0xffffff, ADD | ALIGN, 0, 3, 0.6); } }
    if (boss) { c.pulse('wave', x, v.root.y, 700, h * 0.6, h * 4.6, 0xffffff, ADD | UNDER, { ry: 0.3, delay: 100 }); c.crack(x, v.root.y, h * 1.4, pal.a, 1000, 6); c.punch(0.05); }
    // 적이 쓰러진 자리: 작은 전리품 반짝임
    if (v.u.side === 1) {
      const n = c.n(boss ? 6 : 3), feet = v.root.y;
      for (let j = 0; j < n; j++) {
        const dx = rnd(-0.5, 0.5) * h;
        c.p('star', x, y, dx * 2.2, -h * rnd(2, 3.2), 0.55, h * 0.16, h * 0.2, j % 2 ? 0xffd766 : 0xfff3b0, ADD | SPIN, h * 9, 0.2);
        c.pulse('star', x + dx * 1.2, feet - h * 0.06, 380, h * 0.15, h * 0.42, 0xffe27a, ADD, { delay: 460 + j * 50, rot: 0, rot1: 1.2 });
      }
    }
  }

  private end(win: boolean): void {
    const c = this.core;
    if (this.ulting) { this.ulting = false; c.shade(0); }
    if (c.soft) return;
    if (!win) { c.shade(0.42, 0x301030, 0.1); return; }
    // 이겼다: 아군이 폴짝, 위에서 색종이
    this.hop(0);
    const n = c.n(c.lite ? 22 : 44);
    for (let i = 0; i < n; i++) c.p('conf', c.W * rnd(0.05, 0.95), -c.H * rnd(0.02, 0.25), c.W * rnd(-0.12, 0.12), c.H * rnd(0.35, 0.7), 1.6, c.W * 0.03, c.W * 0.024, CONF[i % CONF.length], SPIN, c.H * 0.3, 0.3, 0.6);
    c.burst('star', c.W / 2, c.H * 0.4, 12, c.W * 0.3, c.W * 0.9, 0.7, c.W * 0.06, c.W * 0.02, 0xffe27a, 0xffffff, ADD | SPIN, 0, 1.5);
  }

  /** 사건을 다 그린 뒤: 상태 표시를 전투의 지금 상태에 맞춘다 (끝난 효과는 지우고, 이어 하기로 들어온 전투의 효과는 살린다) */
  sync(b: Battle): void {
    for (const [i, v] of this.views) {
      const u = b.unit(i) as unknown as Record<string, unknown> | null | undefined;
      if (!u || u.dead) { this.stat.delete(i); continue; }
      let m = this.stat.get(i);
      const live = (k: string): boolean | null => { const t = u[k + 'T'], n = u[k]; return typeof n !== 'number' ? null : n > 0 && (typeof t !== 'number' || t > 0); };
      if (m) for (const k of [...m.keys()]) { const on = k === 'shield' ? (u.shield as number) > 0 : live(k); if (on === false) m.delete(k); else if (on) m.set(k, Infinity); }
      for (const k of ST_FIELD) if (live(k) && !m?.has(k)) { if (!m) this.stat.set(i, (m = new Map())); m.set(k, Infinity); }
      if ((u.shield as number) > 0 && !m?.has('shield')) { if (!m) this.stat.set(i, (m = new Map())); m.set('shield', Infinity); }
      // 격노는 턴 수가 아니라 켜짐 · 꺼짐이다 (BU.mad) — 이어 하기로 들어온 전투에서도 붉은 기운이 남게
      if (u.mad === true && !m?.has('enrage')) { if (!m) this.stat.set(i, (m = new Map())); m.set('enrage', Infinity); }
      this.shield.set(i, (u.shield as number) || 0);
      void v;
    }
  }

  /** 프레임마다 */
  step(ms: number, speed: number): number {
    const c = this.core;
    c.speed = speed;
    const ts = c.step(ms);
    this.clock += ms * speed;
    // 차례인 유닛 발밑의 빛, 고를 수 있는 대상 위의 화살표 (움직임 줄이기면 가만히)
    let foc: FxUnit | null = null, mi = 0;
    const bob = c.soft ? 0 : Math.sin(this.clock / 130);
    for (const v of this.views.values()) {
      if (v.dead) continue;
      if (v.focused) foc = v;
      if (v.marked && mi < this.markIm.length) {
        const m = this.markIm[mi++];
        m.setVisible(true).setPosition(v.root.x, v.root.y - v.headY - v.h * 0.34 + bob * v.h * 0.045).setScale((v.h * 0.26) / 40);
      }
    }
    for (; mi < this.markIm.length; mi++) this.markIm[mi].setVisible(false);
    if (foc) {
      const col = foc.u.side === 0 ? 0xffd766 : 0xff7a6b;
      this.focusIm.setVisible(true).setPosition(foc.root.x, foc.root.y).setTint(col).setAlpha(0.62 + bob * 0.2).setScale((foc.h * (1.5 + bob * 0.06)) / 192, (foc.h * 0.46) / 192);
    } else this.focusIm.setVisible(false);
    if (c.soft) return ts;
    // 0.16초마다: 차례인 유닛에서 빛 알갱이 하나
    if (this.clock - this.tickA > 160) {
      this.tickA = this.clock;
      if (foc) c.p('dot', foc.root.x + rnd(-0.4, 0.4) * foc.h, foc.root.y, 0, -foc.h * rnd(0.5, 1), 0.8, foc.h * 0.08, foc.h * 0.02, foc.u.side === 0 ? 0xffd766 : 0xff7a6b, ADD | INOUT | UNDER);
    }
    // 0.26초마다: 걸린 상태의 표시 (한 번에 여섯 개까지, 유닛마다 하나씩 돌아가며)
    if (this.clock - this.tickB > 260) {
      this.tickB = this.clock; this.tickN++;
      let left = c.lite ? 3 : 6;
      for (const [i, v] of this.views) {
        if (left <= 0) break;
        if (v.dead) continue;
        if (v.u.charging && !v.u.dead) { implode(c, 'dot', v.root.x, v.root.y - v.h * 0.5, v.h * 1.1, 2, 0.4, v.h * 0.09, 0xff5d6c, 0xffb0a0); left--; }
        const m = this.stat.get(i);
        if (!m || !m.size) continue;
        let j = 0;
        const pick = this.tickN % m.size;
        for (const [k, until] of m) {
          if (until < this.clock) { m.delete(k); continue; }
          if (j++ === pick) { this.loop(v, k); left--; }
        }
      }
    }
    return ts;
  }
  /** 걸려 있는 상태 하나의 가벼운 표시 (알갱이 한두 개) */
  private loop(v: FxUnit, k: string): void {
    const c = this.core, h = v.h, x = v.root.x, y = v.root.y - h * 0.5, head = v.root.y - v.headY, col = ST_C[k] ?? (this.good(k, v) ? 0xffd766 : 0xb38cff);
    switch (k) {
      case 'burn': c.p('dot', x + rnd(-0.3, 0.3) * h, y + rnd(-0.2, 0.3) * h, rnd(-0.1, 0.1) * h, -h * rnd(0.8, 1.4), 0.6, h * 0.14, h * 0.03, Math.random() < 0.5 ? col : 0xffd27a, ADD); break;
      case 'poison': c.p('orb', x + rnd(-0.3, 0.3) * h, y + rnd(0, 0.3) * h, rnd(-0.1, 0.1) * h, -h * rnd(0.4, 0.8), 0.8, h * 0.05, h * 0.12, col, ADD | INOUT); break;
      case 'stun': { const d = this.tickN % 2 ? 1 : -1; c.p('star', x - d * h * 0.3, head - h * 0.04, d * h * 0.9, 0, 0.62, h * 0.16, h * 0.16, col, ADD | INOUT | SPIN); break; }
      case 'bind': c.pulse('ring', x, y + h * 0.15, 520, h * 1.25, h * 1.0, col, ADD | INOUT, { ry: 0.34, a: 0.8 }); break;
      case 'slow': c.p('drop', x + rnd(-0.35, 0.35) * h, head, 0, h * 0.5, 0.8, h * 0.09, h * 0.06, col, ADD | INOUT, 0, 0, 1.3); break;
      case 'wet': c.p('drop', x + rnd(-0.35, 0.35) * h, head + h * 0.1, 0, h * 0.9, 0.7, h * 0.1, h * 0.07, col, ADD | INOUT, h * 2, 0, 1.3); break;
      case 'shock': c.p('spark', x + rnd(-0.35, 0.35) * h, y + rnd(-0.35, 0.3) * h, rnd(-0.5, 0.5) * h, rnd(-0.5, 0.5) * h, 0.22, h * 0.26, h * 0.08, Math.random() < 0.5 ? col : 0xffffff, ADD | ALIGN); break;
      case 'bleed': c.p('drop', x + rnd(-0.25, 0.25) * h, y + rnd(-0.1, 0.2) * h, 0, h * 0.6, 0.7, h * 0.09, h * 0.05, col, INOUT, h * 3, 0, 1.3); break;
      case 'enrage': c.p('dot', x + rnd(-0.4, 0.4) * h, v.root.y - rnd(0, 0.3) * h, rnd(-0.1, 0.1) * h, -h * rnd(1.2, 2), 0.7, h * 0.16, h * 0.03, Math.random() < 0.6 ? col : 0xffb04a, ADD); break;
      case 'shield': c.pulse('hex', x, y, 520, h * 1.16, h * 1.2, col, ADD | INOUT, { a: 0.3 }); break;
      case 'taunt': c.pulse('ring', x, v.root.y, 520, h * 0.8, h * 1.5, col, ADD | INOUT | UNDER, { ry: 0.32, a: 0.7 }); break;
      default:
        if (this.good(k, v)) c.p('arrow', x + rnd(-0.35, 0.35) * h, y + h * 0.2, 0, -h * 0.7, 0.75, h * 0.13, h * 0.13, col, INOUT);
        else c.p('arrow', x + rnd(-0.35, 0.35) * h, y - h * 0.3, 0, h * 0.5, 0.75, h * 0.13, h * 0.13, col, INOUT, 0, 0, -1);
    }
  }
}
