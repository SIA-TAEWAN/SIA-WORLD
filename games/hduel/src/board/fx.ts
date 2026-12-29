/**
 * 전투 효과 (그리기만 — 규칙 · 전투 길이와 무관하다): 원소마다 색과 모양이 다른 타격 · 발사체 · 기술 · 처치.
 * 그림은 키우기의 효과 그림(games/idle/public/art/fx)을 빌드 때 가져오고, 알갱이 · 빛기둥 · 번개는 코드로 그린다.
 * 폰에서 버벅이지 않게: 알갱이와 번쩍임 수에 상한이 있고, 그림 객체는 만들어 둔 것을 돌려쓴다 (take / give).
 * scene.ts 만 이 파일을 가져온다 (Phaser 가 든 조각 — CLAUDE.md '불러오기').
 */
import Phaser from 'phaser';
import type { Elem } from '../../../../supabase/functions/_shared/hduel/data.ts';
import { ELEM_COLOR, FX_ELEM } from './looks';

const url = (g: Record<string, string>): Record<string, string> =>
  Object.fromEntries(Object.entries(g).map(([k, v]) => [k.slice(k.lastIndexOf('/') + 1).replace(/\.(webp|png)$/, ''), v]));
/** 원소 효과 그림 (원작 4원소): 발사체 · 솟는 기둥 · 고리. 그 원소 유닛이 나오는 판에서만 받는다 (열쇠 fx:<이름>) */
export const FX_MORE = url(import.meta.glob('../../../idle/public/art/fx/{fire,water,wind,earth}_{bolt,pillar,ring}.webp', { eager: true, query: '?url', import: 'default' }) as Record<string, string>);
/**
 * 새 원소 여섯의 제 그림 (public/art/fx/<원소>_<bolt · pillar · ring · burst>.webp, 열쇠 fxo:<이름>). 그 원소 유닛이 나오는 판에서만 받는다.
 * 못 받았으면 전처럼 원작 그림에 색을 입히거나 코드로 그린다 (아래 has 로 갈린다)
 */
export const FX_OWN = url(import.meta.glob('../../public/art/fx/*.webp', { eager: true, query: '?url', import: 'default' }) as Record<string, string>);
/** 유닛마다 다른 기술 연출 그림 (열쇠 sk:<유닛>): 새로 그린 16장 + 원작 네 기사는 키우기의 궁극기 그림 */
const ULT = url(import.meta.glob('../../../idle/public/art/fx/ult_{phoenix,deluge,tempest,gaia}.webp', { eager: true, query: '?url', import: 'default' }) as Record<string, string>);
export const SKILL_ART: Record<string, string> = {
  // 원작 기사 넷: 원작의 궁극기 그림이 각성 기술의 그림이다 (피닉스 강림 · 대해일 · 천공의 회오리 · 대지의 분노). 기본 기술 그림이 빠지면 그것을 같이 쓴다
  ...Object.fromEntries((['k_fire:ult_phoenix', 'k_water:ult_deluge', 'k_wind:ult_tempest', 'k_earth:ult_gaia'] as const).map((x) => x.split(':')).filter(([, a]) => ULT[a]).flatMap(([u, a]) => [[u, ULT[a]], [u + '_4', ULT[a]]])),
  ...url(import.meta.glob('../../public/art/skill/*.webp', { eager: true, query: '?url', import: 'default' }) as Record<string, string>),
};
/** 그 유닛의 기술 그림 이름: 각성(★4) 은 <유닛>_4, 그것이 없으면 기본 기술의 그림 */
const skillName = (unit: string, big: boolean): string => (big && SKILL_ART[`${unit}_4`] ? `${unit}_4` : unit);
/** 어둡거나 짙은 그림: 빛 더하기로 그리면 하얗게 날아가 그대로 그린다 */
const SOLID: Partial<Record<Elem, boolean>> = { nature: true, poison: true, gravity: true, dark: true };
const SOLID_SKILL = new Set(['k_nature', 'k_poison', 'k_gravity', 'k_dark', 'b_treant', 'b_serpent', 'b_fallen', 'b_tower', 'b_sky', 'b_slime', 'b_dragon', 'k_earth', 'k_lightning_4']);
/** 어느 판에나 쓰는 그림: 큰 한 방 · 베기 궤적 (열쇠 fx2:<이름>) */
export const FX_PLUS = url(import.meta.glob('../../../idle/public/art/fx/{crit,slash}.webp', { eager: true, query: '?url', import: 'default' }) as Record<string, string>);

/** 원소의 세 색: 짙은 색 · 가운데 색 · 밝은 색 */
export const TONE: Record<Elem, [number, number, number]> = {
  fire: [0xff5a1f, 0xffb03a, 0xfff0b0], water: [0x2f8fe8, 0x6fd6ff, 0xeafaff], wind: [0x2fae78, 0x7de8a8, 0xd2ffe4], earth: [0xb8782e, 0xffc95e, 0xfff2c4],
  lightning: [0xffc21f, 0xffe95a, 0xfffbd0], nature: [0x4fae2f, 0xa4e85a, 0xeaffc4], poison: [0x8a2fd0, 0xc77dff, 0xf0d2ff], gravity: [0x4a4fd8, 0x8f9bff, 0xdfe3ff],
  light: [0xffd766, 0xfff3b0, 0xffffff], dark: [0x5a1fb0, 0xb06cff, 0xf0c8ff],
};
/** 원작 그림이 제 색인 원소 (나머지는 빌린 그림에 색을 입히거나 코드로 그린다) */
const OWN = (e: Elem): boolean => FX_ELEM[e] === e;

const MAX_BITS = 120; // 한 번에 떠 있는 알갱이
const MAX_FLASH = 56; // 한 번에 떠 있는 번쩍임 그림
const ADD = Phaser.BlendModes.ADD; const NORMAL = Phaser.BlendModes.NORMAL;
const rnd = (a: number, b: number): number => a + Math.random() * (b - a);

interface Bit { im: Phaser.GameObjects.Image; vx: number; vy: number; g: number; drag: number; t: number; max: number; s: number; spin: number; stretch: boolean; grow: number; a: number }
interface BitOpt {
  tex?: string; tint: number[]; n: number;
  /** 빠르기(px/초) · 위로 솟는 힘(+ 가 위) · 중력(+ 가 아래) */
  v: number; up?: number; g?: number;
  life?: number; size: number; spread?: number; drag?: number; spin?: number;
  /** 날아가는 쪽으로 길어진다 */
  stretch?: boolean; add?: boolean;
  /** 퍼지는 방향(라디안)과 폭. 없으면 사방 */
  ang?: number; cone?: number;
  /** 커지며 사라진다 (연기) */
  grow?: number; alpha?: number;
  /** 바깥에서 가운데로 모여든다 (v = 처음 거리) */
  inward?: boolean;
}
interface FlashOpt {
  /** 다 커졌을 때의 크기(px, 긴 쪽) · 처음 크기의 비율 */
  size: number; from?: number; ms?: number; tint?: number; alpha?: number; add?: boolean; depth?: number; delay?: number;
  rot?: number; spin?: number; flipX?: boolean;
  /** 세로를 눌러 바닥에 눕힌다 (0.38 쯤) */
  flat?: number;
  /** 수가 넘쳐도 그린다 (기술 · 처치) */
  must?: boolean; ease?: string;
  /** 빨리 다 커진 뒤 머물다 사라진다 (기술 연출 그림) */
  pop?: boolean;
}

export class Fx {
  private spare = new Map<string, Phaser.GameObjects.Image[]>();
  private bitsLive: Bit[] = [];
  private flashes = 0;
  private zaps: Phaser.GameObjects.Graphics[] = [];
  private veil: Phaser.GameObjects.Rectangle | null = null;
  /** 아주 밝은 전장: 빛을 더하는 그림이 하얗게 날아가므로 기술 그림을 그대로 얹는다 (scene.ts 의 layout 이 켠다) */
  bright = false;

  /** calm = 움직임 줄이기: 알갱이 · 번개 · 화면 번쩍임을 빼고 조용한 빛만 남긴다 */
  constructor(private scene: Phaser.Scene, private calm: boolean) {}

  /** 코드로 그리는 조각들 (작은 캔버스 그림 — 색은 쓸 때 입힌다) */
  init(): void {
    const tx = this.scene.textures;
    const make = (key: string, w: number, h: number, draw: (c: CanvasRenderingContext2D) => void): void => {
      if (tx.exists(key)) return;
      const cv = tx.createCanvas(key, w, h);
      if (!cv) return;
      draw(cv.context); cv.refresh();
    };
    make('hd:dot', 32, 32, (c) => { const g = c.createRadialGradient(16, 16, 0, 16, 16, 16); g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(0.35, 'rgba(255,255,255,0.75)'); g.addColorStop(1, 'rgba(255,255,255,0)'); c.fillStyle = g; c.fillRect(0, 0, 32, 32); });
    make('hd:shard', 16, 16, (c) => { c.fillStyle = '#fff'; c.beginPath(); c.moveTo(8, 0); c.lineTo(15, 6); c.lineTo(10, 16); c.lineTo(1, 9); c.closePath(); c.fill(); });
    make('hd:streak', 48, 12, (c) => { const g = c.createLinearGradient(0, 0, 48, 0); g.addColorStop(0, 'rgba(255,255,255,0)'); g.addColorStop(0.8, 'rgba(255,255,255,0.9)'); g.addColorStop(1, 'rgba(255,255,255,1)'); c.fillStyle = g; c.beginPath(); c.moveTo(0, 6); c.quadraticCurveTo(34, -1, 48, 6); c.quadraticCurveTo(34, 13, 0, 6); c.fill(); });
    make('hd:leaf', 20, 12, (c) => { c.fillStyle = '#fff'; c.beginPath(); c.moveTo(0, 6); c.quadraticCurveTo(10, -4, 20, 6); c.quadraticCurveTo(10, 16, 0, 6); c.fill(); });
    make('hd:bubble', 24, 24, (c) => { c.strokeStyle = '#fff'; c.lineWidth = 2.5; c.beginPath(); c.arc(12, 12, 9, 0, 6.2832); c.stroke(); c.fillStyle = 'rgba(255,255,255,0.28)'; c.fill(); c.fillStyle = '#fff'; c.beginPath(); c.arc(8.5, 8.5, 2.2, 0, 6.2832); c.fill(); });
    // 상성 유리: 위로 겹친 두 화살촉
    make('hd:edge', 40, 40, (c) => { c.strokeStyle = '#fff'; c.lineWidth = 7; c.lineJoin = 'round'; c.lineCap = 'round'; for (const y of [18, 33]) { c.beginPath(); c.moveTo(6, y); c.lineTo(20, y - 12); c.lineTo(34, y); c.stroke(); } });
    // 빛기둥: 가운데가 밝고 위로 갈수록 옅다
    make('hd:beam', 64, 256, (c) => {
      const g = c.createLinearGradient(0, 0, 64, 0); g.addColorStop(0, 'rgba(255,255,255,0)'); g.addColorStop(0.28, 'rgba(255,255,255,0.14)'); g.addColorStop(0.5, 'rgba(255,255,255,0.95)'); g.addColorStop(0.72, 'rgba(255,255,255,0.14)'); g.addColorStop(1, 'rgba(255,255,255,0)');
      c.fillStyle = g; c.fillRect(0, 0, 64, 256);
      c.globalCompositeOperation = 'destination-in';
      const v = c.createLinearGradient(0, 0, 0, 256); v.addColorStop(0, 'rgba(0,0,0,0)'); v.addColorStop(0.45, 'rgba(0,0,0,0.7)'); v.addColorStop(1, 'rgba(0,0,0,1)');
      c.fillStyle = v; c.fillRect(0, 0, 64, 256);
    });
  }
  /** 이 원소의 효과에 쓰는 그림: [열쇠, 주소] */
  static wants(e: Elem): [string, string][] {
    const out: [string, string][] = [];
    for (const kind of ['bolt', 'pillar', 'ring']) { const k = `${FX_ELEM[e]}_${kind}`; if (FX_MORE[k]) out.push([`fx:${k}`, FX_MORE[k]]); }
    for (const kind of ['bolt', 'pillar', 'ring', 'burst']) { const k = `${e}_${kind}`; if (FX_OWN[k]) out.push([`fxo:${k}`, FX_OWN[k]]); }
    return out;
  }
  /** 이 유닛의 기술 연출 그림: [열쇠, 주소] (없으면 null) */
  static skillArt(unit: string, big: boolean): [string, string] | null { const n = skillName(unit, big); return SKILL_ART[n] ? [`sk:${n}`, SKILL_ART[n]] : null; }
  /** 새 원소의 제 그림 열쇠 (받아 둔 것만 — 없으면 null 이라 예전 방식으로 그린다) */
  private has(e: Elem, kind: string): string | null { const k = `fxo:${e}_${kind}`; return this.scene.textures.exists(k) ? k : null; }
  /** 새 원소의 제 그림을 번쩍. 그렸으면 true */
  private own(e: Elem, kind: string, x: number, y: number, o: FlashOpt): boolean {
    const k = this.has(e, kind);
    if (!k) return false;
    this.flash(k, x, y, { add: !SOLID[e], ...o });
    return true;
  }
  /** 장면이 쓰는 원소 빛 한 장 (기술 · 등장): 제 그림이 있으면 그것. 그렸으면 true */
  glow(e: Elem, x: number, y: number, o: FlashOpt): boolean { return this.own(e, 'burst', x, y, o); }
  /**
   * 유닛의 기술 연출 그림: 맞는 자리(없으면 쓰는 쪽) 위에 크게 떴다 사라진다. big = 각성(★4). dir = 쓰는 쪽이 보는 방향.
   * 그림이 없으면 아무것도 하지 않는다 (원소 효과는 그대로 나온다)
   */
  skill(unit: string, x: number, y: number, h: number, big: boolean, dir: number): void {
    const has = (k: string): boolean => this.scene.textures.exists(`sk:${k}`);
    const name = has(skillName(unit, big)) ? skillName(unit, big) : unit;
    const key = `sk:${name}`;
    if (!has(name)) return;
    this.flash(key, x, y, { size: h * (big ? 3.3 : 2.5), from: 0.55, ms: this.calm ? 420 : big ? 620 : 520, add: !this.bright && !SOLID_SKILL.has(unit) && !SOLID_SKILL.has(name), alpha: 0.96, depth: 94, flipX: dir < 0, must: true, ease: 'Quart.easeIn', pop: true });
  }

  // ----- 돌려쓰는 그림 -----
  private take(key: string): Phaser.GameObjects.Image | null {
    if (!this.scene.textures.exists(key)) return null;
    const im = this.spare.get(key)?.pop() ?? this.scene.add.image(0, 0, key);
    im.setVisible(true).setActive(true).setAlpha(1).setRotation(0).setFlip(false, false).setOrigin(0.5).setScale(1).clearTint().setBlendMode(ADD);
    return im;
  }
  private give(im: Phaser.GameObjects.Image): void {
    im.setVisible(false).setActive(false);
    const k = im.texture.key; const l = this.spare.get(k);
    if (l) l.push(im); else this.spare.set(k, [im]);
  }

  // ----- 알갱이 -----
  bits(x: number, y: number, o: BitOpt): void {
    if (this.calm) return;
    const tex = o.tex ?? 'hd:dot';
    for (let i = 0; i < o.n && this.bitsLive.length < MAX_BITS; i++) {
      const im = this.take(tex);
      if (!im) return;
      const a = o.ang !== undefined ? o.ang + rnd(-0.5, 0.5) * (o.cone ?? 0.8) : Math.random() * 6.2832;
      const v = o.v * rnd(0.4, 1); const life = (o.life ?? 0.4) * rnd(0.65, 1.15);
      const sp = o.spread ?? 0;
      let px = x + rnd(-sp, sp); let py = y + rnd(-sp, sp) * 0.7;
      let vx = Math.cos(a) * v; let vy = Math.sin(a) * v * 0.85 - (o.up ?? 0) * rnd(0.5, 1.1);
      if (o.inward) { px = x + Math.cos(a) * v; py = y + Math.sin(a) * v * 0.8; vx = (x - px) / life; vy = (y - py) / life; }
      im.setPosition(px, py).setDepth(96).setTint(o.tint[i % o.tint.length]).setBlendMode(o.add === false ? NORMAL : ADD);
      const s = (o.size * rnd(0.6, 1.2)) / im.width;
      im.setScale(s);
      this.bitsLive.push({ im, vx, vy, g: o.g ?? 0, drag: o.drag ?? 0, t: life, max: life, s, spin: (o.spin ?? 0) * rnd(-1, 1), stretch: !!o.stretch, grow: o.grow ?? 0, a: o.alpha ?? 1 });
    }
  }
  /** 매 프레임 (장면의 update 에서 — 멈춘 동안은 부르지 않는다) */
  update(dt: number): void {
    const l = this.bitsLive;
    for (let i = l.length - 1; i >= 0; i--) {
      const b = l[i];
      if ((b.t -= dt) <= 0) { this.give(b.im); l[i] = l[l.length - 1]; l.pop(); continue; }
      b.vy += b.g * dt;
      if (b.drag) { const k = Math.max(0, 1 - b.drag * dt); b.vx *= k; b.vy *= k; }
      const im = b.im;
      im.x += b.vx * dt; im.y += b.vy * dt;
      const life = b.t / b.max;
      const s = b.s * (b.grow ? 1 + (1 - life) * b.grow : Math.min(1, life * 1.8));
      if (b.stretch) { const k = 1 + Math.min(2.4, Math.hypot(b.vx, b.vy) / (im.width * b.s * 9 + 1)); im.rotation = Math.atan2(b.vy, b.vx); im.setScale(s * k, s / Math.sqrt(k)); }
      else { im.rotation += b.spin * dt; im.setScale(s); }
      im.alpha = Math.min(1, life * 2.2) * b.a;
    }
  }

  // ----- 번쩍임 (커지며 사라지는 그림 한 장) -----
  flash(key: string, x: number, y: number, o: FlashOpt): void {
    if (!o.must && this.flashes >= MAX_FLASH) return;
    const im = this.take(key);
    if (!im) return;
    this.flashes++;
    const k = o.size / Math.max(im.width, im.height); const f = this.calm ? 0.85 : o.from ?? 0.45; const fy = o.flat ?? 1;
    im.setPosition(x, y).setDepth(o.depth ?? 90).setBlendMode(o.add === false ? NORMAL : ADD).setScale(k * f, k * f * fy).setRotation(o.rot ?? 0).setFlipX(!!o.flipX).setAlpha((o.alpha ?? 1) * (this.calm ? 0.6 : 1));
    if (o.tint !== undefined) im.setTint(o.tint);
    if (o.delay) im.setVisible(false);
    if (o.pop) {
      // 크기는 앞 1/3 에 다 차고, 흐려지는 것은 끝에 몰린다 (ease) — 그림이 무엇인지 보이게
      this.scene.tweens.add({ targets: im, scaleX: k, scaleY: k * fy, delay: o.delay ?? 0, duration: (o.ms ?? 300) * 0.34, ease: 'Back.easeOut', onStart: () => im.setVisible(true) });
      this.scene.tweens.add({ targets: im, alpha: 0, delay: o.delay ?? 0, duration: o.ms ?? 300, ease: o.ease ?? 'Quart.easeIn', onComplete: () => { this.flashes--; this.give(im); } });
      return;
    }
    this.scene.tweens.add({
      targets: im, scaleX: k, scaleY: k * fy, alpha: 0, rotation: (o.rot ?? 0) + (this.calm ? 0 : o.spin ?? 0), delay: o.delay ?? 0, duration: o.ms ?? 300, ease: o.ease ?? 'Cubic.easeOut',
      onStart: () => im.setVisible(true), onComplete: () => { this.flashes--; this.give(im); },
    });
  }
  /** 퍼지는 고리. flat 을 주면 바닥에 눕힌다 */
  ring(x: number, y: number, tint: number, size: number, ms = 320, o: Partial<FlashOpt> = {}): void {
    if (this.calm) return;
    this.flash('fx2:ring', x, y, { size, from: 0.25, ms, tint, depth: 88, ...o });
  }
  /** 오므라드는 고리 (중력 · 어둠) */
  implode(x: number, y: number, tint: number, size: number, ms = 260): void {
    if (this.calm) return;
    const im = this.take('fx2:ring');
    if (!im) return;
    this.flashes++;
    const k = size / im.height;
    im.setPosition(x, y).setDepth(88).setTint(tint).setScale(k).setAlpha(0);
    this.scene.tweens.add({ targets: im, scale: k * 0.15, alpha: 1, duration: ms, ease: 'Cubic.easeIn', onComplete: () => { this.flashes--; this.give(im); } });
  }
  /** 바닥에서 솟는 기둥: 쑥 올라왔다가 가늘어지며 사라진다 */
  pillar(key: string, x: number, feetY: number, h: number, tint?: number, o: { w?: number; delay?: number; alpha?: number; depth?: number; add?: boolean } = {}): void {
    if (this.calm) return;
    const im = this.take(key);
    if (!im) return;
    if (o.add === false) im.setBlendMode(NORMAL);
    this.flashes++;
    const ky = h / im.height; const kx = o.w !== undefined ? o.w / im.width : ky;
    im.setOrigin(0.5, 1).setPosition(x, feetY).setDepth(o.depth ?? 89).setAlpha(o.alpha ?? 1).setScale(kx * 0.7, ky * 0.15);
    if (tint !== undefined) im.setTint(tint);
    if (o.delay) im.setVisible(false);
    const d = o.delay ?? 0;
    this.scene.tweens.add({ targets: im, scaleX: kx, scaleY: ky, delay: d, duration: 130, ease: 'Cubic.easeOut', onStart: () => im.setVisible(true) });
    this.scene.tweens.add({ targets: im, alpha: 0, scaleX: kx * 0.55, delay: d + 250, duration: 240, onComplete: () => { this.flashes--; this.give(im); } });
  }
  /** 두 자리를 잇는 번개 (꺾인 줄 — 한 번 다시 꺾이며 사라진다) */
  zap(x0: number, y0: number, x1: number, y1: number, col: number, w: number): void {
    if (this.calm) return;
    const g = this.zaps.pop() ?? this.scene.add.graphics();
    g.setVisible(true).setAlpha(1).setDepth(93).setBlendMode(ADD);
    const draw = (): void => {
      const len = Math.hypot(x1 - x0, y1 - y0) || 1; const nx = -(y1 - y0) / len; const ny = (x1 - x0) / len;
      const n = Math.max(4, Math.min(9, Math.round(len / (w * 7))));
      const pts: number[] = [x0, y0];
      for (let i = 1; i < n; i++) { const t = i / n; const j = rnd(-1, 1) * len * 0.09; pts.push(x0 + (x1 - x0) * t + nx * j, y0 + (y1 - y0) * t + ny * j); }
      pts.push(x1, y1);
      g.clear();
      for (const [lw, c, a] of [[w * 3.2, col, 0.35], [w * 1.6, col, 0.9], [w * 0.7, 0xffffff, 1]] as const) {
        g.lineStyle(lw, c, a).beginPath().moveTo(pts[0], pts[1]);
        for (let i = 2; i < pts.length; i += 2) g.lineTo(pts[i], pts[i + 1]);
        g.strokePath();
      }
    };
    draw();
    let again = false;
    this.scene.tweens.add({ targets: g, alpha: 0, duration: 190, ease: 'Quad.easeIn', onUpdate: (tw) => { if (!again && tw.progress > 0.4) { again = true; draw(); } }, onComplete: () => { g.setVisible(false); this.zaps.push(g); } });
  }
  /** 화면에 원소 빛이 스친다 (각성 기술) */
  tint(col: number, alpha = 0.26, ms = 300): void {
    if (this.calm) return;
    const W = this.scene.scale.width; const H = this.scene.scale.height;
    const r = this.veil ?? (this.veil = this.scene.add.rectangle(0, 0, 4, 4, 0xffffff).setOrigin(0).setDepth(70).setBlendMode(ADD));
    this.scene.tweens.killTweensOf(r);
    r.setSize(W, H).setFillStyle(col).setAlpha(alpha).setVisible(true);
    this.scene.tweens.add({ targets: r, alpha: 0, duration: ms, onComplete: () => r.setVisible(false) });
  }

  // ----- 묶음: 발사체 -----
  /** 날아가는 발사체. 닿으면 done. 번개는 날지 않고 바로 꽂힌다 */
  shot(e: Elem, x0: number, y0: number, x1: number, y1: number, h: number, ms: number, done: () => void): void {
    const [deep, mid, hi] = TONE[e];
    if (e === 'lightning') {
      this.zap(x0, y0, x1, y1, mid, Math.max(2, h * 0.045));
      // 제 그림: 두 자리를 잇는 번개 한 줄기 (머리가 오른쪽 끝)
      if (!this.calm) this.own(e, 'bolt', (x0 + x1) / 2, (y0 + y1) / 2, { size: Math.max(h, Math.hypot(x1 - x0, y1 - y0)), from: 0.9, ms: 200, rot: Math.atan2(y1 - y0, x1 - x0), depth: 92 });
      this.scene.tweens.addCounter({ from: 0, to: 1, duration: ms * 0.5, onComplete: done });
      return;
    }
    const ang = Math.atan2(y1 - y0, x1 - x0);
    const art = this.take(OWN(e) ? `fx:${e}_bolt` : `fxo:${e}_bolt`);
    const parts: Phaser.GameObjects.Image[] = [];
    if (art) {
      if (SOLID[e]) art.setBlendMode(NORMAL);
      // 원작 그림: 머리가 오른쪽 끝
      art.setOrigin(0.85, 0.5).setScale((h * 0.42) / art.height).setRotation(ang).setPosition(x0, y0).setDepth(81);
      parts.push(art);
    } else {
      const tail = this.take('hd:streak'); const orb = this.take('hd:dot'); const core = this.take('hd:dot');
      if (tail) { tail.setOrigin(1, 0.5).setTint(mid).setRotation(ang).setScale((h * 1.1) / tail.width, (h * 0.3) / tail.height).setPosition(x0, y0).setDepth(80); parts.push(tail); }
      if (orb) { orb.setTint(deep).setScale((h * 0.62) / orb.width).setPosition(x0, y0).setDepth(81); parts.push(orb); }
      if (core) { core.setTint(hi).setScale((h * 0.3) / core.width).setPosition(x0, y0).setDepth(82); parts.push(core); }
    }
    if (!parts.length) { done(); return; }
    let n = 0;
    this.scene.tweens.add({
      targets: parts, x: x1, y: y1, duration: ms,
      // 꼬리: 지나간 자리에 남는 불씨
      onUpdate: () => { if (++n % 2 === 0) this.bits(parts[0].x, parts[0].y, { tint: [mid, hi], n: 1, v: h * 0.5, life: 0.26, size: h * 0.2, ang: ang + Math.PI, cone: 1.2, up: e === 'fire' ? h * 0.6 : 0, g: e === 'water' || e === 'earth' ? h * 4 : 0, tex: e === 'nature' ? 'hd:leaf' : e === 'earth' ? 'hd:shard' : 'hd:dot', spin: 6 }); },
      onComplete: () => { for (const p of parts) this.give(p); done(); },
    });
  }
  /** 가까이서 휘두른 무기의 궤적 (dir: 치는 쪽 1 · −1) */
  slash(e: Elem, x: number, y: number, h: number, dir: number): void {
    const key = OWN(e) && this.scene.textures.exists(`fx:${e}_slash`) ? `fx:${e}_slash` : 'fx2:slash';
    const tint = key === 'fx2:slash' ? TONE[e][1] : undefined;
    const tilt = rnd(-0.5, 0.5);
    this.flash(key, x - dir * h * 0.12, y, { size: h * 1.25, from: 0.6, ms: 190, tint, flipX: dir < 0, rot: tilt - dir * 0.5, spin: dir * 0.9, depth: 91 });
    if (key === 'fx2:slash') this.flash(key, x - dir * h * 0.12, y, { size: h * 0.95, from: 0.6, ms: 140, tint: 0xffffff, flipX: dir < 0, rot: tilt - dir * 0.5, spin: dir * 0.9, depth: 92, alpha: 0.8 });
  }

  // ----- 묶음: 맞는 자리 -----
  /** 원소마다 다른 타격. e = 때린 쪽의 원소 (지속 피해는 null), heavy = 큰 한 방, dir = 밀리는 쪽 */
  impact(e: Elem | null, x: number, y: number, h: number, heavy: boolean, dir: number): void {
    if (!e) { this.bits(x, y, { tint: [0xffffff, 0xffd0d0], n: 2, v: h * 1.2, life: 0.28, size: h * 0.16 }); return; }
    const [deep, mid, hi] = TONE[e]; const big = heavy ? 1.45 : 1; const n = heavy ? 2 : 1;
    const out = dir > 0 ? 0 : Math.PI; // 맞은 쪽 뒤로 튄다
    const burst = `fx:${FX_ELEM[e]}_burst`;
    // 새 원소: 제 그림이 있으면 그것이 가운데 그림을 대신한다 (알갱이 · 번개 · 오므라듦은 그대로)
    const drew = !OWN(e) && this.own(e, 'burst', x, y, { size: h * 1.15 * big, ms: 280, rot: rnd(0, 6), delay: e === 'gravity' ? 170 : 0 });
    // 맞는 순간의 하얀 심: 어느 원소든 '딱' 하고 맞은 자리가 보인다
    if (!this.calm) this.flash('hd:dot', x, y, { size: h * 0.75 * big, from: 0.35, ms: 110, tint: 0xffffff, depth: 91 });
    switch (e) {
      case 'fire':
        this.flash(burst, x, y, { size: h * 1.05 * big, ms: 260, rot: rnd(0, 6) });
        this.bits(x, y, { tint: [mid, hi, deep], n: 4 * n, v: h * 2.2, up: h * 1.8, g: -h * 2, life: 0.5, size: h * 0.2, drag: 2, ang: out, cone: 2.6 });
        break;
      case 'water':
        this.flash(burst, x, y, { size: h * 1.05 * big, ms: 260, rot: rnd(0, 6) });
        this.bits(x, y, { tint: [mid, hi], n: 5 * n, v: h * 2.6, up: h * 2.4, g: h * 12, life: 0.5, size: h * 0.17, stretch: true, ang: out, cone: 2.8 });
        this.ring(x, y + h * 0.42, hi, h * 1.1 * big, 300, { flat: 0.36 });
        break;
      case 'wind':
        this.flash('fx2:slash', x, y, { size: h * 1.15 * big, from: 0.5, ms: 200, tint: mid, rot: rnd(-0.6, 0.6), spin: 1.6 });
        this.flash('fx2:slash', x, y, { size: h * 1.0 * big, from: 0.5, ms: 220, tint: hi, rot: 3.14 + rnd(-0.6, 0.6), spin: 1.6, delay: 40 });
        this.bits(x, y, { tex: 'hd:streak', tint: [hi, mid], n: 4 * n, v: h * 4.5, life: 0.26, size: h * 0.45, stretch: true, drag: 3, ang: out, cone: 1.6 });
        break;
      case 'earth':
        this.flash(burst, x, y, { size: h * 0.95 * big, ms: 240, rot: rnd(0, 6) });
        this.bits(x, y, { tex: 'hd:shard', tint: [0x8a5a2a, 0xc79a5a, mid], n: 4 * n, v: h * 2.6, up: h * 2.6, g: h * 13, life: 0.55, size: h * 0.17, spin: 14, add: false, ang: out, cone: 2.6 });
        this.bits(x, y + h * 0.35, { tex: 'fx2:smoke', tint: [0xd9b98a], n: 1, v: h * 0.4, life: 0.4, size: h * 0.36, grow: 0.7, alpha: 0.4, add: false });
        break;
      case 'lightning':
        this.zap(x + rnd(-0.4, 0.4) * h, y - h * 1.5, x, y, mid, Math.max(2, h * 0.04));
        if (!drew) this.flash('fx2:spark', x, y, { size: h * 1.0 * big, ms: 200, tint: hi, rot: rnd(0, 6) });
        this.bits(x, y, { tex: 'hd:streak', tint: [hi, mid], n: 4 * n, v: h * 5.5, life: 0.2, size: h * 0.32, stretch: true, drag: 5 });
        break;
      case 'nature':
        if (!drew) this.flash(burst, x, y, { size: h * 0.9 * big, ms: 240, tint: mid, rot: rnd(0, 6) });
        this.bits(x, y, { tex: 'hd:leaf', tint: [mid, deep, hi], n: 5 * n, v: h * 2.2, up: h * 1.2, g: h * 3.5, life: 0.65, size: h * 0.22, spin: 9, drag: 1.5, add: false });
        break;
      case 'poison':
        if (!drew) this.flash('fx2:smoke', x, y, { size: h * 1.0 * big, from: 0.5, ms: 380, tint: deep, add: false, alpha: 0.7, rot: rnd(0, 6) });
        this.bits(x, y, { tex: 'hd:bubble', tint: [mid, hi], n: 4 * n, v: h * 1.0, up: h * 1.5, g: -h * 2.5, life: 0.6, size: h * 0.2, spread: h * 0.2 });
        break;
      case 'gravity':
        this.implode(x, y, mid, h * 1.5 * big, 220);
        this.bits(x, y, { tint: [mid, hi], n: 5 * n, v: h * 0.9, life: 0.22, size: h * 0.18, inward: true, stretch: true });
        if (!drew) this.flash('hd:dot', x, y, { size: h * 0.9 * big, from: 0.2, ms: 220, tint: deep, delay: 170 });
        break;
      case 'light':
        if (!drew) { this.flash('fx2:star', x, y, { size: h * 1.5 * big, from: 0.3, ms: 260, tint: hi, spin: 0.8 }); this.flash('hd:dot', x, y, { size: h * 1.0 * big, ms: 220, tint: deep }); }
        this.bits(x, y, { tex: 'hd:streak', tint: [hi, deep], n: 5 * n, v: h * 3.6, life: 0.26, size: h * 0.36, stretch: true, drag: 4 });
        break;
      case 'dark':
        if (!drew) this.flash('fx2:smoke', x, y, { size: h * 1.05 * big, from: 0.5, ms: 340, tint: 0x3a1466, add: false, alpha: 0.75, rot: rnd(0, 6) });
        this.flash('fx2:slash', x, y, { size: h * 1.1 * big, from: 0.6, ms: 200, tint: mid, flipX: dir < 0, rot: rnd(-0.5, 0.5), spin: dir });
        this.bits(x, y, { tint: [mid, hi], n: 4 * n, v: h * 1.8, up: h * 0.8, g: -h * 1.5, life: 0.5, size: h * 0.18, drag: 2 });
        break;
    }
    if (heavy && !this.calm) {
      this.flash('fx2:crit', x, y, { size: h * 1.35, from: 0.35, ms: 240, rot: rnd(-0.4, 0.4), alpha: 0.95, depth: 92 });
      this.ring(x, y, hi, h * 1.7, 260);
    }
  }

  /** 상성이 유리한 타격: 맞은 자리에 주황 화살촉이 튀어 오르고 고리 · 빛줄기가 더 크게 퍼진다 (heavy = 큰 한 방) */
  edge(x: number, y: number, h: number, heavy: boolean): void {
    if (this.calm) return;
    const k = heavy ? 1.3 : 1;
    this.flash('hd:edge', x + h * 0.34, y - h * 0.5, { size: h * 0.5 * k, from: 0.4, ms: 420, tint: 0xffb23d, depth: 99, pop: true, add: false });
    this.ring(x, y, 0xffb23d, h * 1.5 * k, 240);
    this.bits(x, y, { tex: 'hd:streak', tint: [0xffe08a, 0xffb23d], n: heavy ? 6 : 3, v: h * 4.6, life: 0.22, size: h * 0.36, stretch: true, drag: 4 });
  }
  /** 마지막 유닛이 쓰러지는 결정타: 사방으로 뻗는 빛줄기 · 겹친 고리 · 큰 별빛 (느린 화면 한 박자 동안 보인다) */
  finish(e: Elem, x: number, y: number, h: number): void {
    if (this.calm) return;
    const [, mid, hi] = TONE[e];
    this.tint(0xffffff, 0.2, 240);
    this.flash('fx2:crit', x, y, { size: h * 2.6, from: 0.3, ms: 300, rot: rnd(-0.4, 0.4), depth: 95, must: true });
    this.flash('fx2:star', x, y, { size: h * 3.4, from: 0.25, ms: 380, tint: hi, spin: 1.4, depth: 94, must: true });
    this.ring(x, y, 0xffffff, h * 3.6, 360, { must: true });
    this.ring(x, y, mid, h * 5, 520, { delay: 60, must: true });
    this.bits(x, y, { tex: 'hd:streak', tint: [0xffffff, hi, mid], n: 16, v: h * 8, life: 0.36, size: h * 0.6, stretch: true, drag: 3.5 });
    this.bits(x, y, { tex: 'fx2:star', tint: [hi, 0xffffff], n: 8, v: h * 3, up: h * 2.4, g: h * 6, life: 0.8, size: h * 0.3, spin: 7 });
  }

  // ----- 묶음: 기술 -----
  /** 기술을 쓰는 쪽: 발밑 마법진과 솟는 기운. big = 각성(★4) */
  cast(e: Elem, x: number, feetY: number, h: number, big: boolean): void {
    const [deep, mid, hi] = TONE[e]; const k = big ? 1.4 : 1;
    this.flash('fx2:rune_circle', x, feetY - h * 0.04, { size: h * 1.7 * k, from: 0.4, ms: 560, tint: mid, flat: 0.38, spin: 1.6, depth: 0.5, must: true, ease: 'Quad.easeOut' });
    this.pillar('hd:beam', x, feetY, h * 1.9 * k, mid, { w: h * 0.9 * k, alpha: 0.6, depth: 0.6 });
    this.bits(x, feetY - h * 0.1, { tint: [mid, hi, deep], n: big ? 12 : 7, v: h * 0.6, up: h * 2.6, g: -h * 1.5, life: 0.6, size: h * 0.18, spread: h * 0.4, ang: -1.5708, cone: 0.9, stretch: true });
    if (big) { this.ring(x, feetY - h * 0.04, hi, h * 2.8, 420, { flat: 0.38, depth: 0.5 }); this.tint(deep, 0.24, 320); }
  }
  /** 기술이 꽂히는 자리: 원소마다 다른 큰 연출 */
  strike(e: Elem, x: number, y: number, feetY: number, h: number, big: boolean): void {
    if (this.calm) return; // 움직임 줄이기: 장면이 그리는 원소 빛 한 장만
    const [deep, mid, hi] = TONE[e]; const k = big ? 1.35 : 1; const n = big ? 2 : 1;
    const base = FX_ELEM[e]; const ringKey = `fx:${base}_ring`; const pil = `fx:${base}_pillar`; const own = OWN(e);
    const groundRing = (): void => {
      if (own && this.scene.textures.exists(ringKey)) this.flash(ringKey, x, feetY - h * 0.03, { size: h * 2.3 * k, from: 0.2, ms: 420, flat: 0.38, depth: 0.5, must: true });
      else if (!this.own(e, 'ring', x, feetY - h * 0.03, { size: h * 2.5 * k, from: 0.2, ms: 460, flat: 0.38, depth: 0.5, must: true })) this.ring(x, feetY - h * 0.03, mid, h * 2.3 * k, 420, { flat: 0.38, depth: 0.5, must: true });
    };
    // 새 원소의 제 기둥 그림 (없으면 null — 아래에서 예전 방식으로)
    const op = this.has(e, 'pillar'); const solid = { add: !SOLID[e] };
    switch (e) {
      case 'fire':
        groundRing(); this.pillar(pil, x, feetY, h * 2.3 * k);
        if (big) { this.pillar(pil, x - h * 0.5, feetY, h * 1.7, undefined, { delay: 70 }); this.pillar(pil, x + h * 0.5, feetY, h * 1.7, undefined, { delay: 130 }); }
        this.bits(x, feetY - h * 0.2, { tint: [mid, hi, deep], n: 9 * n, v: h * 1.6, up: h * 4, g: -h * 1.2, life: 0.75, size: h * 0.24, spread: h * 0.35, drag: 1.5 });
        break;
      case 'water':
        groundRing(); this.pillar(pil, x, feetY, h * 2.1 * k);
        this.bits(x, feetY - h * 0.3, { tint: [mid, hi], n: 10 * n, v: h * 2.6, up: h * 5, g: h * 12, life: 0.75, size: h * 0.2, stretch: true, spread: h * 0.2 });
        this.ring(x, y, hi, h * 1.8 * k, 380);
        break;
      case 'wind':
        groundRing(); this.pillar(pil, x, feetY, h * 2.2 * k);
        if (big) this.pillar(pil, x + h * 0.55, feetY, h * 1.5, undefined, { delay: 90 });
        this.bits(x, y, { tex: 'hd:streak', tint: [hi, mid], n: 9 * n, v: h * 5, up: h * 1.5, life: 0.4, size: h * 0.5, stretch: true, drag: 2.5 });
        this.flash('fx2:slash', x, y, { size: h * 1.6 * k, from: 0.5, ms: 260, tint: hi, spin: 3.2 });
        break;
      case 'earth':
        groundRing(); this.pillar(pil, x, feetY, h * 1.9 * k);
        this.bits(x, feetY - h * 0.15, { tex: 'hd:shard', tint: [0x8a5a2a, 0xc79a5a, mid], n: 9 * n, v: h * 3, up: h * 4.5, g: h * 14, life: 0.8, size: h * 0.22, spin: 14, add: false });
        this.bits(x, feetY - h * 0.1, { tex: 'fx2:smoke', tint: [0xd9b98a], n: 3, v: h * 1.3, life: 0.55, size: h * 0.5, grow: 0.8, alpha: 0.5, add: false, spread: h * 0.3 });
        break;
      case 'lightning': {
        const top = y - h * 4.2;
        for (let i = 0; i < (big ? 4 : 2); i++) this.scene.tweens.addCounter({ from: 0, to: 1, duration: 1 + i * 70, onComplete: () => this.zap(x + rnd(-1, 1) * h * 0.9, top, x + rnd(-0.15, 0.15) * h, y + h * 0.3, mid, Math.max(3, h * 0.07)) });
        groundRing(); this.flash('fx2:spark', x, y, { size: h * 2.2 * k, ms: 300, tint: hi, rot: rnd(0, 6), must: true });
        if (op) this.pillar(op, x, feetY, h * 3.2 * k, undefined, { depth: 92 });
        this.bits(x, y, { tex: 'hd:streak', tint: [hi, mid], n: 10 * n, v: h * 6, life: 0.28, size: h * 0.4, stretch: true, drag: 4 });
        break;
      }
      case 'nature':
        groundRing(); if (op) this.pillar(op, x, feetY, h * 2 * k, undefined, solid); else this.pillar(pil, x, feetY, h * 1.9 * k, mid);
        this.bits(x, y, { tex: 'hd:leaf', tint: [mid, deep, hi], n: 12 * n, v: h * 3, up: h * 2.6, g: h * 3.5, life: 0.9, size: h * 0.26, spin: 9, drag: 1.4, add: false });
        this.ring(x, y, hi, h * 1.7 * k, 380);
        break;
      case 'poison':
        groundRing();
        this.flash('fx2:smoke', x, y, { size: h * 2.1 * k, from: 0.4, ms: 560, tint: deep, add: false, alpha: 0.75, must: true });
        if (op) this.pillar(op, x, feetY, h * 2.1 * k, undefined, solid); else this.pillar('hd:beam', x, feetY, h * 2 * k, mid, { w: h * 1.1, alpha: 0.7 });
        this.bits(x, feetY - h * 0.2, { tex: 'hd:bubble', tint: [mid, hi], n: 10 * n, v: h * 1.4, up: h * 2.6, g: -h * 2.5, life: 0.85, size: h * 0.24, spread: h * 0.45 });
        break;
      case 'gravity':
        this.implode(x, y, mid, h * 3 * k, 260); this.implode(x, y, hi, h * 2 * k, 320);
        if (this.has(e, 'ring')) groundRing();
        if (op) this.pillar(op, x, feetY, h * 2.2 * k, undefined, { ...solid, delay: 200 });
        this.bits(x, y, { tint: [mid, hi], n: 12 * n, v: h * 1.6, life: 0.28, size: h * 0.22, inward: true, stretch: true });
        this.flash('hd:dot', x, y, { size: h * 2.4 * k, from: 0.15, ms: 320, tint: deep, delay: 240, must: true });
        this.ring(x, y, hi, h * 2.6 * k, 340, { delay: 240, must: true });
        break;
      case 'light':
        groundRing();
        if (op) this.pillar(op, x, feetY, h * 3.2 * k); else this.pillar('hd:beam', x, feetY, h * 3.4 * k, hi, { w: h * 0.8 * k, alpha: 0.9 });
        this.pillar('hd:beam', x, feetY, h * 3.4 * k, deep, { w: h * 1.6 * k, alpha: 0.45 });
        this.flash('fx2:star', x, y, { size: h * 2.6 * k, from: 0.3, ms: 360, tint: hi, spin: 1.2, must: true });
        this.bits(x, y, { tex: 'fx2:star', tint: [hi, deep], n: 7 * n, v: h * 2.4, up: h * 2, life: 0.7, size: h * 0.3, spin: 5, drag: 2 });
        break;
      case 'dark':
        this.implode(x, y, mid, h * 2.4 * k, 220);
        if (this.has(e, 'ring')) groundRing();
        if (op) this.pillar(op, x, feetY, h * 2.3 * k, undefined, { ...solid, delay: 120 }); else this.pillar(pil, x, feetY, h * 2.2 * k, mid, { delay: 120 });
        this.flash('fx2:smoke', x, y, { size: h * 2 * k, from: 0.4, ms: 520, tint: 0x3a1466, add: false, alpha: 0.8, must: true });
        this.bits(x, y, { tint: [mid, hi, deep], n: 10 * n, v: h * 2.4, up: h * 1.6, g: -h * 1.5, life: 0.7, size: h * 0.22, drag: 2 });
        break;
    }
    if (big) this.ring(x, y, 0xffffff, h * 3.4, 460, { must: true });
  }

  // ----- 묶음: 그 밖 -----
  /** 쓰러질 때: 원소 빛이 터지고 파편 · 연기 · 넋이 흩어진다 */
  death(e: Elem, x: number, y: number, h: number, dir = 0): void {
    const [deep, mid, hi] = TONE[e];
    const burst = `fx:${FX_ELEM[e]}_burst`;
    if (!this.own(e, 'burst', x, y, { size: h * 2, ms: 420, rot: rnd(0, 6), must: true })) this.flash(burst, x, y, { size: h * 1.9, ms: 400, tint: OWN(e) ? undefined : ELEM_COLOR[e], rot: rnd(0, 6), must: true });
    if (this.calm) return;
    this.flash('hd:dot', x, y, { size: h * 2.2, from: 0.3, ms: 220, tint: 0xffffff, must: true });
    this.ring(x, y, mid, h * 1.9, 380, { must: true });
    this.ring(x, y, 0xffffff, h * 2.6, 460, { delay: 80 });
    this.bits(x, y, { tex: 'hd:shard', tint: [mid, deep, mid, hi], n: 10, v: h * 3.4, up: h * 2, g: h * 9, life: 0.7, size: h * 0.2, spin: 16 });
    // 튕겨 나가는 쪽(dir)으로 더 세게 날아가는 조각
    if (dir) this.bits(x, y, { tex: 'hd:shard', tint: [hi, mid], n: 6, v: h * 5.5, up: h * 1.6, g: h * 10, life: 0.6, size: h * 0.24, spin: 18, ang: dir > 0 ? 0 : Math.PI, cone: 1.1 });
    this.bits(x, y, { tex: 'hd:streak', tint: [0xffffff, hi], n: 6, v: h * 5, life: 0.3, size: h * 0.4, stretch: true, drag: 4 });
    this.bits(x, y + h * 0.3, { tex: 'fx2:smoke', tint: [0xe6dcc6], n: 2, v: h * 0.9, life: 0.5, size: h * 0.4, grow: 0.8, alpha: 0.35, add: false, spread: h * 0.25 });
    this.bits(x, y, { tint: [hi], n: 4, v: h * 0.4, up: h * 1.6, g: -h * 1, life: 0.9, size: h * 0.22, spread: h * 0.3, ang: -1.5708, cone: 0.6 });
  }
  heal(x: number, y: number, feetY: number, h: number): void {
    this.flash('fx2:water_heal', x, feetY - h * 0.35, { size: h * 1.2, from: 0.6, ms: 420, tint: 0xa8ffc0, alpha: 0.9 });
    this.bits(x, y, { tex: 'fx2:star', tint: [0x9dffb4, 0xe6fff0], n: 5, v: h * 0.4, up: h * 1.8, g: -h * 0.8, life: 0.7, size: h * 0.22, spread: h * 0.35, ang: -1.5708, cone: 0.6 });
  }
  shield(x: number, y: number, h: number): void {
    this.flash('fx2:earth_shield', x, y, { size: h * 1.0, from: 0.55, ms: 480, add: false, alpha: 0.95, ease: 'Back.easeOut' });
    this.flash('fx2:ring', x, y, { size: h * 1.6, from: 0.4, ms: 420, tint: 0x9fe6ff, depth: 85 });
    this.bits(x, y, { tint: [0x9fe6ff, 0xffffff], n: 4, v: h * 1.6, life: 0.4, size: h * 0.16 });
  }
  stun(x: number, top: number, h: number): void {
    this.bits(x, top + h * 0.1, { tex: 'fx2:star', tint: [0xfff3b0, 0xffd766], n: 5, v: h * 1.3, up: h * 1.6, g: h * 6, life: 0.6, size: h * 0.26, spin: 8 });
    this.ring(x, top + h * 0.15, 0xfff3b0, h * 0.9, 260, { flat: 0.4 });
  }
  /** 다시 일어남 · 응원: 발밑에서 빛이 솟는다 */
  uplift(x: number, feetY: number, h: number, col: number, bright: number): void {
    this.pillar('hd:beam', x, feetY, h * 2.8, bright, { w: h * 0.7, alpha: 0.8 });
    this.pillar('hd:beam', x, feetY, h * 2.8, col, { w: h * 1.4, alpha: 0.45 });
    this.ring(x, feetY - h * 0.04, col, h * 2, 420, { flat: 0.38, depth: 0.5 });
    this.bits(x, feetY - h * 0.3, { tex: 'fx2:star', tint: [bright, col], n: 6, v: h * 0.5, up: h * 2.6, g: -h * 1, life: 0.7, size: h * 0.26, spread: h * 0.4, ang: -1.5708, cone: 0.7, spin: 4 });
  }
}
