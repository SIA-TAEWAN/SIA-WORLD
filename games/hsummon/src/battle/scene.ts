/**
 * 전투 화면 (Phaser): 규칙(Battle)이 낸 사건을 차례로 그린다. 화면 그리기만 한다 — 결과는 사건에 이미 들어 있다.
 * 왼쪽이 내 팀, 오른쪽이 적. 앞줄이 가운데 쪽.
 */
import Phaser from 'phaser';
import { CHAR, type Elem } from '../../../../supabase/functions/_shared/hsummon/data.ts';
import type { BU, Battle, Ev } from '../../../../supabase/functions/_shared/hsummon/battle.ts';
import { fixStaleTouches } from '../../../../shared/phaser-touch.js';
import { guardGl } from '../../../../shared/gl-guard.js';
import { KnightRig, cutRigTexture, rigTexture, type AttackKind } from '../../../idle/src/battle/rig';
import { ELEM_COLOR, FXA, FX_ELEM, RIG_URL, lookOf, poseOf, type Bg } from './looks';
import { BattleFx } from './fx';

import { calm } from '../settings';
import { buzz } from '../haptic';
import { dieVib } from './feel';
const FONT = "Jua, 'Jua Rest', 'HS Sym', Pretendard, sans-serif";
/** 캔버스 글자는 글꼴이 늦게 와도 다시 그려지지 않는다 → 첫 전투 글자를 그리기 전에 주아 · 기호 글꼴을 기다린다 (보통은 메뉴가 이미 받아 두었다; 못 받아도 1.5초 뒤에는 시작한다) */
/** 캔버스는 화면보다 DPR 배 크다 (createBattleView) → 글자의 가장 작은 크기도 그만큼 곱해야 화면에서 11px 아래로 내려가지 않는다 */
const DPR = Math.min(window.devicePixelRatio || 1, 2);
let fontWait: Promise<unknown> | null = null;
const fontReady = (): Promise<unknown> => (fontWait ??= Promise.race([
  Promise.all([document.fonts.load("16px 'Jua'"), document.fonts.load("16px 'HS Sym'", '·×')]),
  new Promise((ok) => setTimeout(ok, 1500)),
]).catch(() => undefined));
const ST_NAME: Record<string, string> = { burn: '화상', poison: '독', stun: '기절', bind: '속박', slow: '둔화', atkdn: '공격↓', taunt: '도발', defup: '방어↑', dmgdn: '피해↓', haste: '가속', atkup: '공격↑' };
/** 좋은 효과 (소리가 다르다) */
const ST_GOOD = new Set(['taunt', 'defup', 'dmgdn', 'haste', 'atkup']);
const ST_COLOR: Record<string, string> = { burn: '#ff9d5c', poison: '#c88bff', stun: '#fff3b0', bind: '#9fe08a', slow: '#9fd8ff', atkdn: '#c9c6e0', taunt: '#ffd766', defup: '#9fe6ff', dmgdn: '#9fe6ff', haste: '#b6ffb0', atkup: '#ffb86b' };

export interface ViewHooks { /** rate = 음높이 배율, gain = 크기 배율 */ sfx(name: string, rate?: number, gain?: number): void; tap(i: number): void; /** 고를 대상이 아닌 유닛을 눌렀다 (정보 창) */ info?(i: number): void; cutin(u: BU, name: string): Promise<void> }
/** 새 상태 · 고유 능력이 낸 말풍선 (이름 · 색 · 좋은 효과인가). 예전 상태는 위의 ST_NAME · ST_COLOR */
const SAY2: Record<string, [string, string, boolean]> = { ward: ['원소 방패', '#8fd0ff', true], wardoff: ['방패 풀림', '#d8e6f0', false], wardbreak: ['방패 파괴!', '#ffe86b', false], reflect: ['반사 태세', '#ff9d7a', true], reflectoff: ['태세 풀림', '#d8e6f0', false], break: ['차단!', '#ffe86b', false], summon: ['졸개 소환!', '#ff8a8a', true], wet: ['젖음', '#8fd0ff', false], shock: ['감전', '#ffe86b', false], bleed: ['출혈', '#ff8a8a', false], immune: ['면역', '#e8f6ff', true], counter: ['반격!', '#ffd766', true], cleanse: ['정화', '#aef0ff', true], enrage: ['격노!', '#ff5c5c', false] };
const DOT_COLOR: Record<string, string> = { burn: '#ff9d5c', poison: '#c88bff', bleed: '#ff7a7a', thorns: '#e8d9a8' };
export interface BattleView {
  /** units = 이 전투에 나오는 캐릭터 전부 (내 팀 + 모든 웨이브): 그 그림만 받는다 */
  begin(b: Battle, bg: Bg, units: { c: string; st: number }[]): Promise<void>;
  play(evs: Ev[]): Promise<void>;
  setSpeed(n: number): void;
  /** 고를 수 있는 대상을 표시한다 (null = 끔) */
  mark(ids: number[] | null): void;
  /** 지금 차례인 유닛 표시 */
  focus(i: number | null): void;
  /** 그 유닛이 화면에 그려진 자리 (캔버스 왼쪽 위에서 센 CSS 픽셀: 가운데 x · y, 키 h). 없으면 null — 튜토리얼이 누를 적을 짚을 때 쓴다 */
  spot(i: number): { x: number; y: number; h: number } | null;
  stop(): void;
  /** 전투 화면이 닫혔다: 그리기를 멈춘다 (메뉴에 있는 동안 배터리 · 발열을 아낀다). begin 이 다시 깨운다 */
  rest(): void;
}
/** 고유 필살기 그림이 있는 기사 */
const ULT_FX: Record<string, string> = { k_fire: 'ult_phoenix', k_water: 'ult_deluge', k_earth: 'ult_gaia', k_wind: 'ult_tempest' };
/** 어느 전투에나 쓰는 이펙트 */
/** 전투 그림 한 장을 기다리는 가장 긴 시간 (느린 연결에서도 넉넉하게: 그림은 장당 수십 KB) */
const LOAD_TIMEOUT_MS = 15_000;
const FX_COMMON = ['rune_circle', 'ring', 'crit', 'smoke', 'star', 'water_heal', 'earth_shield'];
const FX_PER_ELEM = ['burst', 'bolt', 'slash', 'pillar', 'ring'];

class UnitView {
  root: Phaser.GameObjects.Container;
  private body: Phaser.GameObjects.Container;
  private rig: KnightRig | null = null;
  private img: Phaser.GameObjects.Image | null = null;
  private bar: Phaser.GameObjects.Graphics;
  private ring: Phaser.GameObjects.Ellipse;
  private tag: Phaser.GameObjects.Text;
  tx = 0; ty = 0;
  hp: number; max: number; sh: number;
  dead = false;
  marked = false; focused = false;
  /** 치는 몸짓 (1 → 0). 맞는 순간이 가운데 (0.5) 에 오도록 rate 를 맞춘다 */
  private lunge = 0; private lungeRate = 2.5;
  /** 달려들기: 제자리에서 대상 앞까지의 거리, 튀어 나가기 전의 움츠림 (초), 돌아오기까지 (초, 음수 = 아직 정해지지 않음) */
  private dx = 0; private dy = 0; private dashWait = 0; private homeWait = -1;
  /** 쓰러지는 순간 하얗게 굳어 있는 시간 (초) */
  private hold = 0; private white = false;
  private flash = 0; private gone = 0; private pulse = Math.random() * 6; private base = 1; private pose = 0; private key = '';
  /** 실제 그림의 키 (체력 막대 · 상태 글자가 머리 바로 위에 오게) */
  private top: number;
  /** 발밑의 오라 (끝없이 반짝인다 — destroy 에서 멈춘다) */
  private aura?: Phaser.GameObjects.Image;
  readonly facing: number;
  constructor(private scene: Phaser.Scene, readonly u: BU, readonly h: number) {
    this.facing = u.side === 0 ? 1 : -1;
    this.hp = u.hp; this.max = u.max; this.sh = u.shield;
    this.root = scene.add.container(0, 0);
    this.ring = scene.add.ellipse(0, 0, h * 0.95, h * 0.26, 0xffd766, 0.5).setVisible(false);
    this.body = scene.add.container(0, 0);
    this.bar = scene.add.graphics();
    this.tag = scene.add.text(0, -h * 1.12, '', { fontFamily: FONT, fontStyle: 'bold', fontSize: Math.max(Math.round(11 * DPR), Math.round(h * 0.13)) + 'px', color: '#ffe9a8', stroke: '#2a1a0a', strokeThickness: 3, align: 'center', wordWrap: { width: h * 1.25 } }).setOrigin(0.5, 1);
    this.root.add([this.ring, this.body, this.bar, this.tag]);
    const look = lookOf(u.c, Math.min(u.st, u.def.kind === 'mob' ? 3 : 4));
    const size = h * look.scale;
    this.top = size;
    const color = ELEM_COLOR[u.elem];
    if ((u.st >= 4 || u.tr > 0 || u.boss) && scene.textures.exists('fx:rune_circle')) {
      const aura = scene.add.image(0, -size * 0.06, 'fx:rune_circle').setBlendMode(Phaser.BlendModes.ADD).setTint(u.tr > 0 ? 0xff5d6c : color);
      aura.setDisplaySize(size * 1.25, size * 0.5).setAlpha(0.8);
      this.body.add(aura);
      // 끝없이 도는 반짝임: 캐릭터를 지울 때 같이 멈춘다 (destroy) — 그러지 않으면 전투마다 몇 개씩 남아 계속 돈다
      if (!calm()) { this.aura = aura; scene.tweens.add({ targets: aura, alpha: 0.4, duration: 700, yoyo: true, repeat: -1 }); }
    }
    if (look.rig && scene.textures.exists(rigTexture(look.rig))) {
      cutRigTexture(scene, look.rig);
      this.rig = new KnightRig(scene, look.rig, look.look ?? 1).setHeight(size);
      this.body.add(this.rig);
    } else {
      this.key = look.img && scene.textures.exists(look.img) ? look.img : '__MISSING';
      const shadow = scene.add.ellipse(0, 0, size * 0.7, size * 0.14, 0x000000, 0.28);
      const img = scene.add.image(0, 0, this.key).setOrigin(0.5, 0.96);
      // 옆으로 넓은 그림(날개 · 오라)은 옆 자리를 덮지 않게 너비를 맞춘다 (보스는 몸집이 커서 조금 더 넓게 둔다)
      this.base = Math.min(size / Math.max(1, img.height), (h * (u.def.kind === 'boss' && !u.boss ? 1.3 : 1.12)) / Math.max(1, img.width));
      this.top = img.height * this.base * 0.96;
      img.setScale(this.base);
      if (look.tint !== undefined) img.setTint(look.tint);
      this.img = img;
      this.tint = look.tint;
      this.body.add([shadow, img]);
    }
    // 그림은 모두 오른쪽을 본다: 적은 뒤집는다
    this.body.setScale(this.facing, 1);
    this.tag.setY(-this.top - 14);
    this.draw();
  }
  private tint: number | undefined;
  /** 이펙트 (fx/) 가 쓰는 것: 맞을 때 밀리는 정도 (타격의 무게), 머리 높이 */
  kb = 1;
  get headY(): number { return this.top; }
  place(x: number, y: number, now = false): void { this.tx = x; this.ty = y; if (now) this.root.setPosition(x, y); }
  /** lead = 맞는 순간까지 (×1 기준 ms): 그동안 움츠렸다가 달려들고, 맞힌 뒤 같은 시간에 걸쳐 돌아온다 */
  attack(kind: AttackKind, lead = 200): void {
    if (this.rig) this.rig.attack(kind); else this.swap('hit');
    this.lunge = 1; this.lungeRate = 500 / Math.max(80, lead);
  }
  /** 연타의 둘째 타격부터: 맞히는 자세로 바로 돌아가 한 번 더 찌른다 */
  jab(): void { if (!this.dead) this.lunge = Math.max(this.lunge, 0.56); }
  /** 대상 앞 (x, y) 까지 달려든다. home() 을 부를 때까지 거기 머문다 */
  dash(x: number, y: number, lead = 200): void { this.dx = x - this.tx; this.dy = y - this.ty; this.dashWait = (lead / 1000) * 0.3; this.homeWait = -1; }
  /** 타격 사건이 왔다: 아직 가는 중이면 (느린 기기 · 긴 프레임) 바로 대상 앞에, 다 뻗은 자세로 맞춘다 — 맞는 순간과 몸짓이 어긋나지 않게 */
  arrive(): void {
    if (this.dx !== 0 || this.dy !== 0) { this.dashWait = 0; this.root.x += (this.tx + this.dx - this.root.x) * 0.85; this.root.y += (this.ty + this.dy - this.root.y) * 0.85; }
    if (this.lunge > 0.5) this.lunge = 0.5;
  }
  /** 제자리로 (after ms 뒤에) */
  home(after = 0): void { if (this.dx !== 0 || this.dy !== 0) this.homeWait = Math.max(0, after / 1000); }
  hurt(): void { if (this.rig) this.rig.hurt(); else this.swap('hurt'); this.flash = 1; }
  private swap(pose: 'hit' | 'hurt'): void {
    const p = poseOf(this.u.c, pose, Math.min(this.u.st, 3));
    if (this.img && p && this.scene.textures.exists(p)) { this.img.setTexture(p); this.pose = 0.32; }
  }
  die(): void { this.dead = true; this.dx = this.dy = 0; this.hold = calm() ? 0 : 0.11; if (this.rig) this.rig.dead = true; this.draw(); }
  rise(): void { this.dead = false; this.gone = 0; this.hold = 0; this.unwhite(); if (this.rig) this.rig.dead = false; this.root.setAlpha(1); if (this.img) this.img.setAngle(0); this.draw(); }
  say(text: string, color: string): void {
    const t = this.scene.add.text(this.root.x, this.root.y - this.top - 22, text, { fontFamily: FONT, fontStyle: 'bold', fontSize: Math.max(Math.round(12 * DPR), Math.round(this.h * 0.17)) + 'px', color, stroke: '#2a1a0a', strokeThickness: (this.scene as BattleScene).bright ? 4 : 3 }).setOrigin(0.5, 1).setDepth(90);
    this.scene.tweens.add({ targets: t, y: t.y - this.h * 0.25, alpha: 0, duration: 800, ease: 'Quad.easeOut', onComplete: () => t.destroy() });
  }
  private unwhite(): void { if (this.white && this.img) { if (this.tint !== undefined) this.img.setTint(this.tint); else this.img.clearTint(); } this.white = false; }
  setTag(text: string): void { this.tag.setText(text); }
  draw(): void {
    const g = this.bar;
    g.clear();
    if (this.dead) { this.tag.setText(''); return; }
    const w = this.h * 0.72, y = -this.top - 11;
    g.fillStyle(0x2a1a0a, 0.9).fillRoundedRect(-w / 2 - 1, y - 1, w + 2, 8, 3);
    g.fillStyle(this.u.side === 0 ? 0x6fe08a : 0xff6b6b).fillRoundedRect(-w / 2, y, Math.max(0, (w * Math.max(0, this.hp)) / this.max), 6, 2);
    if (this.sh > 0) g.fillStyle(0x9fe6ff).fillRect(-w / 2, y - 2, Math.min(w, (w * this.sh) / this.max), 3);
    g.fillStyle(ELEM_COLOR[this.u.elem]).fillCircle(-w / 2 - 6, y + 3, 4);
    g.lineStyle(1, 0x2a1a0a).strokeCircle(-w / 2 - 6, y + 3, 4);
  }
  /** dt = 몸짓의 시간 (배속은 2배까지만 따라간다), adt = 행동의 시간 (배속 그대로 — 사건의 박자와 맞아야 하는 것: 치는 몸짓 · 달려들기) */
  step(dt: number, adt: number): void {
    let gx = this.tx, gy = this.ty, k = Math.min(1, dt * 12);
    if (this.dx !== 0 || this.dy !== 0) {
      if (this.dashWait > 0) this.dashWait -= adt; else { gx += this.dx; gy += this.dy; k = Math.min(1, adt * 30); }
      if (this.homeWait >= 0 && (this.homeWait -= adt) < 0) { this.dx = this.dy = 0; this.homeWait = -1; }
    }
    this.root.x += (gx - this.root.x) * k;
    this.root.y += (gy - this.root.y) * k;
    this.root.setDepth(10 + this.root.y / 10);
    if (this.rig) this.rig.step(dt);
    if (this.pose > 0) { this.pose -= dt; if (this.pose <= 0 && this.img) this.img.setTexture(this.key); }
    // 몸짓은 매 프레임 처음부터 다시 셈한다 (밀린 자리가 쌓이지 않게): ox · oy 는 키(h)의 배수, 앞쪽이 +
    let ox = 0, oy = 0, sx = 1, sy = 1, ang = 0;
    const soft = calm();
    const ease = (k: number): number => k * k * (3 - 2 * k);
    if (this.lunge > 0) {
      // 치는 몸짓 (치는 그림이 따로 없는 캐릭터도 살아 보이게): 움츠렸다가 → 길게 늘어나며 달려들고 → 눌리며 돌아온다
      // 맞는 순간 (p = 0.5) 이 타격 사건과 겹친다: 그때 멈칫이 걸리면 다 뻗은 자세로 굳는다
      this.lunge = Math.max(0, this.lunge - adt * this.lungeRate);
      const p = 1 - this.lunge;
      if (p < 0.24) { const k = ease(p / 0.24); ox = -0.13 * k; sx = 1 - 0.1 * k; sy = 1 + 0.08 * k; ang = -8 * k; }
      else if (p < 0.5) { const k = ((p - 0.24) / 0.26) ** 2; ox = -0.13 + 0.57 * k; sx = 0.9 + 0.28 * k; sy = 1.08 - 0.2 * k; ang = -8 + 18 * k; }
      else { const k = ease((p - 0.5) / 0.5); ox = 0.44 * (1 - k); sx = 1.18 - 0.18 * k; sy = 0.88 + 0.12 * k; ang = 10 * (1 - k); }
      if (soft) { sx = 1; sy = 1; ang = 0; ox *= 0.6; }
      // 뼈대 기사는 제 치는 동작이 따로 있다: 몸 전체의 움츠림 · 내딛기만 조금 얹는다
      if (this.rig) { ox *= 0.45; sx = 1; sy = 1; ang = 0; }
    }
    if (this.flash > 0) {
      // 맞는 몸짓: 하얗게 번쩍 → 붉게 물들었다 돌아오고, 뒤로 밀리며 젖혀진다
      this.flash = Math.max(0, this.flash - dt * 3.4);
      const q = 1 - this.flash;
      if (this.img) {
        if (this.flash <= 0) { if (this.tint !== undefined) this.img.setTint(this.tint); else this.img.clearTint(); }
        else if (q < 0.22) this.img.setTintFill(0xffffff);
        else { const g = Math.round(0x66 + (0xff - 0x66) * ((q - 0.22) / 0.78)); this.img.setTint(0xff0000 | (g << 8) | g); }
      }
      const k2 = q < 0.18 ? ease(q / 0.18) : 1 - ease((q - 0.18) / 0.82);
      ox -= (soft ? 0.06 : 0.17 * this.kb) * k2;
      // 세게 맞을수록 (kb) 더 젖혀지고 더 찌그러진다
      if (!soft) { const m = Math.min(1.5, 0.55 + this.kb * 0.45); oy = -0.05 * m * Math.sin(Math.min(1, q * 2.2) * Math.PI); ang -= 13 * m * k2; sx *= 1 - 0.11 * m * k2; sy *= 1 + 0.07 * m * k2; }
    }
    // 쓰러진 뒤에는 맞은 쪽으로 밀려나며 사라진다
    if (this.dead && this.hold <= 0 && !soft) ox -= 0.32 * (1 - (1 - this.gone) ** 2);
    this.body.x = ox * this.h * this.facing;
    this.body.y = oy * this.h;
    // 뼈대 기사는 그림 한 장이 아니라 몸 전체를 찌그러뜨린다 (그림 한 장 캐릭터는 아래에서 그림에)
    if (this.rig) this.body.setScale(this.facing * sx, sy);
    this.pulse += dt * 5;
    this.ring.setVisible((this.marked || this.focused) && !this.dead);
    if (this.ring.visible) { this.ring.setFillStyle(this.marked ? 0xff6b6b : 0xffd766, 0.35 + Math.sin(this.pulse) * 0.2); }
    if (this.dead && this.hold > 0) {
      // 쓰러지는 순간: 하얗게 굳어 잠깐 멈춘다 → 그 뒤에 흩어진다
      this.hold -= adt;
      if (this.img) { this.img.setTintFill(0xffffff); this.white = true; this.img.setScale(this.base * 1.07, this.base * 0.95); }
      if (this.hold <= 0) this.unwhite();
    } else if (this.dead) {
      this.gone = Math.min(1, this.gone + dt * 2.2);
      this.root.setAlpha(1 - this.gone * 0.9);
      if (this.img) { this.img.setAngle(this.gone * 60 * this.facing); this.img.setScale(this.base * (1 - this.gone * 0.2)); }
    } else if (this.img) {
      const s = soft ? 0 : Math.sin(this.pulse * 0.5) * 0.022;
      this.img.setScale(this.base * (1 - s * 0.5) * sx, this.base * (1 + s) * sy);
      this.img.setAngle(ang);
    }
  }
  destroy(): void { if (this.aura) this.scene.tweens.killTweensOf(this.aura); this.root.destroy(true); }
}

class BattleScene extends Phaser.Scene {
  private views = new Map<number, UnitView>();
  private b: Battle | null = null;
  private far: Phaser.GameObjects.Image | null = null;
  private ground: Phaser.GameObjects.Image | null = null;
  /** 밝은 배경 (탑 · 천공의 성) 에서만: 캐릭터가 서는 아래쪽을 살짝 어둡게 누르는 막 */
  private shade: Phaser.GameObjects.Graphics | null = null;
  bright = false;
  private dots: { o: Phaser.GameObjects.Arc; vx: number; vy: number }[] = [];
  private live = false;
  private pending: (() => void) | null = null;
  private bits = 0;
  speed = 1;
  /** 지금 행동하는 유닛과 그 행동의 타격 수 (연타의 둘째 타격부터 다시 찌르는 몸짓) */
  private actU = -1; private hitN = 0;
  /** 이펙트 (fx/index.ts): 그리기만 한다 */
  fxm!: BattleFx;
  constructor(private hooks: ViewHooks) { super('battle'); }

  /**
   * 이 전투에 쓰는 그림만 받는다 (전에는 첫 전투 앞에 41종 · 모든 배경 · 모든 이펙트 약 7MB 를 다 받았다).
   * 이미 받은 것은 건너뛰므로 같은 지역을 이어서 돌면 받을 것이 없다. 못 받은 그림이 있어도 전투는 시작한다 (그 자리는 빈 그림).
   */
  ensure(units: { c: string; st: number }[], bg: Bg): Promise<void> {
    const want = new Map<string, string>();
    const fx = (k: string): void => { const u = FXA[k]; if (u) want.set('fx:' + k, u); };
    for (const k of FX_COMMON) fx(k);
    const rigs = RIG_URL as Record<string, string>;
    for (const s of units) {
      const d = CHAR[s.c];
      if (!d) continue;
      const look = lookOf(s.c, Math.min(s.st, d.kind === 'mob' ? 3 : 4));
      if (look.rig && rigs[look.rig]) want.set(rigTexture(look.rig), rigs[look.rig]);
      else if (look.img) want.set(look.img, look.img);
      for (const p of ['hit', 'hurt'] as const) { const u = poseOf(s.c, p, Math.min(s.st, 3)); if (u) want.set(u, u); }
      for (const k of FX_PER_ELEM) fx(FX_ELEM[d.elem] + '_' + k);
      if (ULT_FX[s.c]) fx(ULT_FX[s.c]);
    }
    for (const u of [bg.far, bg.ground]) if (u) want.set(u, u);
    const todo = [...want].filter(([k]) => !this.textures.exists(k));
    if (!todo.length) return Promise.resolve();
    return new Promise((ok) => {
      // 응답이 멎은 그림 하나 때문에 전투가 '불러오는 중' 에 갇히지 않게: 요청마다 시간 제한을 두고 (Phaser 가 두 번 더 받아 본 뒤 그 그림은 빼고 끝난다),
      // 그 전에라도 LOAD_TIMEOUT_MS + 5초가 지나면 받은 것만으로 시작한다. 시간 제한은 파일마다 줘야 한다 — this.load.xhr.timeout 은 파일의 기본값 0 에 덮인다 (MergeXHRSettings)
      const late = window.setTimeout(() => ok(), LOAD_TIMEOUT_MS + 5000);
      for (const [k, u] of todo) this.load.image(k, u, { responseType: 'blob', timeout: LOAD_TIMEOUT_MS });
      this.load.once(Phaser.Loader.Events.COMPLETE, () => { window.clearTimeout(late); ok(); });
      this.load.start();
    });
  }
  create(): void {
    this.input.on('pointerdown', (p: Phaser.Input.Pointer) => this.down(p));
    this.scale.on('resize', () => this.layout(true));
    this.fxm = new BattleFx(this, this.views, FONT, DPR);
    this.live = true;
    this.pending?.();
    this.pending = null;
  }
  when(f: () => void): void { if (this.live) f(); else this.pending = f; }
  private get W(): number { return this.scale.width; }
  private get H(): number { return this.scale.height; }
  /** 그림의 키. 뒷줄은 조금 작게 (멀리 있어 보이고, 좁은 화면에서 앞줄 · 화면 끝과 덜 겹친다) */
  private unitH(u: BU): number { return Math.min(this.H * 0.2, this.W * 0.23) * (u.boss ? 1.45 : u.big ? 1.3 : 1) * (u.slot < 2 ? 1 : 0.9); }
  private pos(u: BU): { x: number; y: number } {
    const front = u.slot < 2;
    const row = u.slot % 2;
    // 화면 끝에서 잰 자리. 뒷줄의 큰 캐릭터 (보스 · 날개) 도 좁은 화면에서 끝에 붙지 않게, 그림 반 너비 + 여백만큼은 안쪽에 둔다
    const edge = Math.max(this.W * (front ? 0.37 : 0.15), this.W * 0.03 + this.unitH(u) * 0.58);
    // 뒷줄은 살짝 위로 어긋나게 (겹쳐 보이지 않게)
    return { x: u.side === 0 ? edge : this.W - edge, y: this.H * (row === 0 ? 0.66 : 0.9) - (front ? 0 : this.H * 0.06) };
  }
  private wait(ms: number): Promise<void> {
    const t = ms / this.speed;
    return t < 8 ? Promise.resolve() : new Promise((ok) => window.setTimeout(ok, t));
  }

  setup(b: Battle, bg: Bg): void {
    this.b = b;
    for (const v of this.views.values()) v.destroy();
    this.views.clear();
    this.far?.destroy(); this.ground?.destroy(); this.shade?.destroy();
    this.bright = !!bg.bright;
    this.fxm.reset(this.bright);
    this.shade = this.bright ? this.add.graphics().setDepth(2) : null;
    this.far = bg.far && this.textures.exists(bg.far) ? this.add.image(0, 0, bg.far).setOrigin(0.5, 0.5).setDepth(0) : null;
    this.ground = bg.ground && this.textures.exists(bg.ground) ? this.add.image(0, 0, bg.ground).setOrigin(0.5, 1).setDepth(1) : null;
    for (const d of this.dots) d.o.destroy();
    this.dots = [];
    if (!calm()) for (let i = 0; i < 12; i++) {
      const o = this.add.circle(Math.random() * this.W, Math.random() * this.H, 1.5 + Math.random() * 2.5, 0xffffff, 0.35).setDepth(5);
      this.dots.push({ o, vx: -8 - Math.random() * 14, vy: 6 + Math.random() * 10 });
    }
    for (const u of b.units) if (u.side === 0) this.addView(u, true);
    this.layout(true);
  }
  private addView(u: BU, now: boolean): UnitView {
    const v = new UnitView(this, u, this.unitH(u));
    const p = this.pos(u);
    if (!now) v.root.setPosition(p.x + this.W * 0.5 * (u.side === 0 ? -1 : 1), p.y);
    v.place(p.x, p.y, now);
    this.views.set(u.i, v);
    return v;
  }
  private layout(now: boolean): void {
    if (this.far) { const s = Math.max(this.W / this.far.width, this.H / this.far.height); this.far.setScale(s).setPosition(this.W / 2, this.H / 2); }
    if (this.ground) { const s = Math.max(this.W / this.ground.width, (this.H * 0.52) / this.ground.height); this.ground.setScale(s).setPosition(this.W / 2, this.H); }
    if (this.far && this.ground) { const s = Math.max(this.W / this.far.width, (this.H * 0.6) / this.far.height); this.far.setScale(s).setPosition(this.W / 2, this.H * 0.3); }
    if (this.shade) {
      // 위는 그대로 두고 난간 아래부터 차츰 짙어진다
      const y = this.H * 0.4, c = 0x3a2410;
      this.shade.clear().fillGradientStyle(c, c, c, c, 0, 0, 0.34, 0.34).fillRect(0, y, this.W, this.H - y);
    }
    for (const v of this.views.values()) { const p = this.pos(v.u); v.place(p.x, p.y, now); }
  }
  private down(p: Phaser.Input.Pointer): void {
    let best = -1, bd = 1e9;
    for (const [i, v] of this.views) {
      if (v.dead || !v.marked) continue;
      const dx = p.x - v.root.x, dy = p.y - (v.root.y - v.h * 0.5);
      const d = dx * dx + dy * dy;
      if (d < bd && d < (v.h * 0.9) * (v.h * 0.9)) { bd = d; best = i; }
    }
    if (best >= 0) { this.hooks.tap(best); return; }
    // 고를 대상이 아닌 유닛을 눌렀으면 그 유닛의 정보 창
    for (const [i, v] of this.views) {
      if (v.dead) continue;
      const dx = p.x - v.root.x, dy = p.y - (v.root.y - v.h * 0.5);
      const d = dx * dx + dy * dy;
      if (d < bd && d < (v.h * 0.7) * (v.h * 0.7)) { bd = d; best = i; }
    }
    if (best >= 0) this.hooks.info?.(best);
  }
  markIds(ids: number[] | null): void { for (const [i, v] of this.views) v.marked = !!ids && ids.includes(i); }
  focusId(i: number | null): void { for (const [k, v] of this.views) v.focused = k === i; }
  spotOf(i: number): { x: number; y: number; h: number } | null { const v = this.views.get(i); return v && !v.dead ? { x: v.root.x, y: v.root.y - v.h * 0.5, h: v.h } : null; }

  // ----- 이펙트 -----
  private fx(key: string, x: number, y: number, size: number, color: number | null, ms = 380, add = true): void {
    if (!this.textures.exists('fx:' + key) || this.bits > 40) return;
    this.bits++;
    const im = this.add.image(x, y, 'fx:' + key).setDepth(290);
    if (add) im.setBlendMode(Phaser.BlendModes.ADD);
    if (color !== null) im.setTint(color);
    const s = size / Math.max(im.width, im.height);
    im.setScale(s * 0.5).setAlpha(1);
    this.tweens.add({ targets: im, scale: s * 1.15, alpha: 0, duration: ms / Math.sqrt(this.speed), ease: 'Quad.easeOut', onComplete: () => { im.destroy(); this.bits--; } });
  }
  private num(x: number, y: number, text: string, color: string, size: number): void { this.fxm.num(x, y, text, color, size); }
  private shake(power: number): void { this.fxm.shake(power); }
  /** 달려든 유닛을 모두 제자리로 (차례가 넘어갈 때 · 웨이브 · 끝) */
  private homeAll(): void { for (const v of this.views.values()) v.home(); }
  /** k 번째 사건 뒤로, 같은 행동 안에서 u 가 또 때리는가 */
  private hitsAgain(evs: Ev[], k: number, u: number): boolean {
    for (let i = k + 1; i < evs.length; i++) { const n = evs[i]; if (n.t === 'act' || n.t === 'turn' || n.t === 'wave' || n.t === 'end') return false; if (n.t === 'hit' && n.u === u) return true; }
    return false;
  }
  private bitsAt(x: number, y: number, color: number, n: number): void { this.fxm.bits(x, y, color, n); }
  private banner(text: string, color = '#ffe27a'): void {
    const t = this.add.text(this.W / 2, this.H * 0.3, text, { fontFamily: FONT, fontStyle: 'bold', fontSize: Math.round(this.W * 0.075) + 'px', color, stroke: '#2a1a0a', strokeThickness: 6 }).setOrigin(0.5).setDepth(99).setAlpha(0);
    this.tweens.add({ targets: t, alpha: 1, scale: { from: 1.4, to: 1 }, duration: 180, yoyo: true, hold: 520, onComplete: () => t.destroy() });
  }

  // ----- 사건 -----
  async run(evs: Ev[]): Promise<void> {
    const b = this.b;
    if (!b) return;
    for (let k = 0; k < evs.length; k++) {
      const e = evs[k];
      const next = evs[k + 1];
      const v = 'tg' in e ? this.views.get(e.tg) : undefined;
      const hold = this.fxm.on(evs, k, this.speed);
      if (hold) await hold;
      switch (e.t) {
        case 'wave': {
          this.homeAll();
          for (const [i, old] of [...this.views]) if (old.u.side === 1) { old.destroy(); this.views.delete(i); }
          let boss = false;
          for (const u of b.units) if (u.side === 1 && !this.views.has(u.i)) { this.addView(u, false); boss ||= u.boss; }
          this.banner(e.of > 1 ? (boss ? 'BOSS' : 'WAVE ' + (e.n + 1) + '/' + e.of) : '전투 시작', boss ? '#ff8a8a' : '#ffe27a');
          if (boss) { this.hooks.sfx('boss_appear'); this.shake(0.006); this.fxm.core.flash(0xffffff, 0.3); }
          await this.wait(650);
          break;
        }
        case 'turn': this.homeAll(); this.focusId(e.u); break;
        case 'skip': { const s = this.views.get(e.u); s?.say(e.why === 'stun' ? '기절!' : '숨 고르기', '#fff3b0'); await this.wait(280); break; }
        case 'act': {
          const s = this.views.get(e.u);
          this.homeAll();
          this.actU = e.u; this.hitN = 0;
          if (!s) break;
          this.focusId(e.u);
          if (e.a === 3) {
            s.say(e.name + ' 준비!', '#ff8a8a');
            this.fx('rune_circle', s.root.x, s.root.y - s.h * 0.4, s.h * 2, 0xff5d6c, 700);
            this.hooks.sfx('boss_charge');
            await this.wait(600);
            break;
          }
          const role = s.u.def.role;
          const kind: AttackKind = e.a === 2 ? 'spin' : e.a === 1 ? (role === 'ranged' || role === 'support' || role === 'control' ? 'cast' : 'combo') : role === 'tank' ? 'slam' : role === 'ranged' ? 'thrust' : 'slash';
          if (e.a === 2) {
            await this.hooks.cutin(s.u, e.name);
            this.fxm.ult(s, evs, k);
            const el = FX_ELEM[s.u.elem];
            const ult = ULT_FX;
            const side = s.u.side === 0 ? 0.75 : 0.25;
            this.fx(ult[s.u.c] ?? el + '_pillar', this.W * side, this.H * 0.55, this.H * 0.9, ult[s.u.c] ? null : ELEM_COLOR[s.u.elem], 700);
            this.fx(el + '_ring', this.W * side, this.H * 0.7, this.W * 0.8, ELEM_COLOR[s.u.elem], 600);
            this.fxm.core.flash(0xffffff, 0.26);
            // 그 캐릭터의 소리, 없으면 속성의 소리. 필살기는 같은 소리를 한 음 낮고 크게
            this.hooks.sfx(`sk_${s.u.c}|skill_${s.u.elem}`, 0.89, 1.15);
          } else if (e.a === 1) {
            s.say(e.name, '#9fe8ff');
            this.hooks.sfx(`sk_${s.u.c}|skill_${s.u.elem}`);
          } else this.hooks.sfx('swing');
          const lead = e.a === 2 ? 260 : 200;
          s.attack(kind, lead);
          // 근접 캐릭터가 한 대상을 칠 때: 그 앞까지 달려들어 치고 돌아온다 (움직임 줄이기면 제자리에서)
          if (!calm() && role !== 'ranged' && role !== 'support' && role !== 'control') {
            let one = -1, many = false;
            for (let i = k + 1; i < evs.length; i++) { const n = evs[i]; if (n.t === 'act' || n.t === 'turn' || n.t === 'wave' || n.t === 'end') break; if (n.t === 'hit' && n.u === e.u && !n.splash) { if (one < 0) one = n.tg; else if (one !== n.tg) many = true; } }
            const tv = one >= 0 && !many ? this.views.get(one) : undefined;
            if (tv && !tv.dead && tv.u.side !== s.u.side) s.dash(tv.tx - s.facing * (tv.h * 0.45 + s.h * 0.32), tv.ty + 2, lead);
          }
          await this.wait(lead);
          break;
        }
        case 'hit': {
          if (v) {
            const src = this.views.get(e.u);
            const elem: Elem = src ? src.u.elem : 'fire';
            const el = FX_ELEM[elem];
            const a = e.a;
            const cx = v.root.x, cy = v.root.y - v.h * 0.5;
            const ranged = src && (src.u.def.role === 'ranged' || src.u.def.role === 'support' || src.u.def.role === 'control');
            this.fx(a === 2 ? el + '_burst' : ranged ? el + '_bolt' : el + '_slash', cx, cy, v.h * (a === 2 ? 1.6 : 1.2), ELEM_COLOR[elem], 340);
            // 소리 · 진동은 타격의 눈금 (feel.ts) 대로: 날카로운 타격음 + 낮은 쿵, 약점 · 막힘은 전용 소리, 연타는 음이 올라간다
            const feel = this.fxm.feel;
            if (e.crit) this.fx('crit', cx, cy, v.h * 1.5, null, 420, false);
            if (feel) {
              for (const [name, rate, gain] of feel.snd) this.hooks.sfx(name, rate, gain);
              if (feel.vib && (this.speed < 3 || feel.tier >= 2)) buzz(feel.vib);
            } else this.hooks.sfx(e.crit ? 'crit' : a === 2 ? 'hit_heavy' : 'hit');
            if (src && e.u === this.actU) {
              if (this.hitN++ > 0) src.jab(); else src.arrive();
              // 이 행동의 마지막 타격: 잠깐 머물렀다가 제자리로
              if (!this.hitsAgain(evs, k, e.u)) src.home(150);
            }
            v.hurt();
            v.hp = e.hp; v.sh = e.sh; v.draw();
            this.bitsAt(cx, cy, ELEM_COLOR[elem], e.crit ? 8 : 4);
            const base = Math.max(14, v.h * 0.2) * (a === 2 ? 1.5 : a === 1 ? 1.2 : 1);
            if (e.crit) this.num(cx, cy - v.h * 0.3, e.dmg + '!', '#ffa033', base * (e.edge > 0 ? 1.5 : 1.35));
            else if (e.edge > 0) this.num(cx, cy - v.h * 0.3, String(e.dmg), '#ffe27a', base * 1.28);
            else if (e.edge < 0) this.num(cx, cy - v.h * 0.3, String(e.dmg), '#b9b6d6', base * 0.85);
            else this.num(cx, cy - v.h * 0.3, String(e.dmg), '#ffffff', base);
            if (e.edge > 0 && !e.splash) v.say('효과적!', '#ffe27a');
            // 흔들림은 이펙트가 타격의 눈금대로 건다 (fx/index.ts 의 hit) — 여기서는 큰 한 방의 고리만
            if (a === 2 || e.crit || e.dmg * 4 > v.max) this.fx('ring', cx, cy, v.h * 1.8, 0xffffff, 380);
          }
          const same = next && next.t === 'hit' && next.u === e.u;
          await this.wait(same ? (next.tg === e.tg ? 130 : 40) : 360);
          break;
        }
        case 'dot': if (v) { this.hooks.sfx('dot'); v.hp = e.hp; v.draw(); this.num(v.root.x, v.root.y - v.h * 0.7, String(e.dmg), DOT_COLOR[e.k] ?? '#c88bff', Math.max(12, v.h * 0.16)); } await this.wait(160); break;
        case 'heal': if (v) { this.hooks.sfx('heal'); v.hp = e.hp; v.draw(); this.fx('water_heal', v.root.x, v.root.y - v.h * 0.5, v.h * 1.3, null, 500, false); this.num(v.root.x, v.root.y - v.h * 0.7, '+' + e.v, '#8dffa8', Math.max(13, v.h * 0.18)); } await this.wait(next && next.t === 'heal' ? 30 : 200); break;
        case 'shield': if (v) { this.hooks.sfx('shield'); v.sh = e.sh; v.draw(); this.fx('earth_shield', v.root.x, v.root.y - v.h * 0.5, v.h * 1.3, 0x9fe6ff, 500); } await this.wait(next && next.t === 'shield' ? 30 : 200); break;
        case 'st': if (v) { const x = SAY2[e.k]; v.say(x ? x[0] : ST_NAME[e.k] ?? e.k, x ? x[1] : ST_COLOR[e.k] ?? '#ffffff'); this.hooks.sfx(e.k === 'enrage' ? 'boss_charge' : (x ? x[2] : ST_GOOD.has(e.k)) ? 'buff' : 'debuff'); } await this.wait(next && next.t === 'st' ? 20 : 120); break;
        case 'die': {
          if (v) {
            v.hp = 0; v.die();
            this.hooks.sfx(v.u.side === 1 ? 'monster_die' : 'hurt');
            // 처치: 낮은 쿵 + 깨지는 소리를 얹는다 (보스는 더 낮게), 휴대폰이 떨린다
            if (v.u.side === 1) this.hooks.sfx('ko', v.u.boss ? 0.8 : 1);
            buzz(dieVib(v.u.boss, v.u.side === 0));
            this.fx('smoke', v.root.x, v.root.y - v.h * 0.3, v.h * 1.4, null, 520, false);
            this.bitsAt(v.root.x, v.root.y - v.h * 0.5, ELEM_COLOR[v.u.elem], 10);
            if (v.u.boss) { this.shake(0.012); this.fx(FX_ELEM[v.u.elem] + '_pillar', v.root.x, v.root.y - v.h * 0.6, v.h * 2.4, ELEM_COLOR[v.u.elem], 800); this.fxm.core.flash(0xffffff, 0.34); await this.wait(500); }
          }
          await this.wait(220);
          break;
        }
        case 'revive': if (v) { this.hooks.sfx('revive'); v.hp = e.hp; v.rise(); v.say('다시 일어남!', '#8dffa8'); this.fx('star', v.root.x, v.root.y - v.h * 0.5, v.h * 1.6, 0xfff3b0, 600); } await this.wait(350); break;
        // 보스가 부른 졸개 (보스 기믹 '졸개 소환'): 전투 도중에 적이 늘어난다
        case 'join': { const nu = b.units.find((x) => x.i === e.tg); if (nu && !this.views.has(nu.i)) { this.addView(nu, false); this.hooks.sfx('boss_appear'); } await this.wait(260); break; }
        case 'pull': if (v) { this.hooks.sfx('debuff'); const p = this.pos(v.u); v.place(p.x, p.y); v.say('끌려옴', '#b9a2ff'); } await this.wait(220); break;
        case 'end': this.homeAll(); this.focusId(null); this.markIds(null); await this.wait(350); break;
      }
    }
    this.fxm.sync(b);
    // 상태 표시는 지금 상태에서 읽는다
    for (const [i, v] of this.views) {
      const u = b.unit(i);
      if (!u || u.dead) { v.setTag(''); continue; }
      const p = this.pos(u);
      if (Math.abs(p.x - v.tx) > 1 || Math.abs(p.y - v.ty) > 1) v.place(p.x, p.y);
      v.hp = u.hp; v.sh = u.shield; v.draw();
      v.setTag([u.charging ? '준비!' : '', u.mad ? '격노' : '', u.taunt > 0 ? '도발' : '', u.stun > 0 ? '기절' : '', u.burn > 0 ? '화상' : '', u.poison > 0 ? '독' + u.poison : '', u.bind > 0 ? '속박' : '', u.slow > 0 ? '둔화' : '', u.wet > 0 ? '젖음' : '', u.shock > 0 ? '감전' : '', u.bleed > 0 ? '출혈' : ''].filter(Boolean).slice(0, 3).join(' '));
    }
  }
  update(_t: number, ms: number): void {
    // 행동의 시간 (adt) 은 사건의 박자 (실제 시간) 를 따라가야 한다: 프레임이 길어도 0.1초까지는 그대로 흐른다
    const ts = this.fxm.step(ms, this.speed);
    const dt = Math.min(0.05, ms / 1000) * ts * Math.min(2, this.speed), adt = Math.min(0.1, ms / 1000) * ts * this.speed;
    for (const v of this.views.values()) v.step(dt, adt);
    for (const d of this.dots) {
      d.o.x += d.vx * dt; d.o.y += d.vy * dt;
      if (d.o.x < -5) d.o.x = this.W + 5;
      if (d.o.y > this.H + 5) d.o.y = -5;
    }
  }
}

export function createBattleView(parent: HTMLElement, hooks: ViewHooks): BattleView {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const size = () => ({ w: Math.max(2, Math.round(parent.clientWidth * dpr)), h: Math.max(2, Math.round(parent.clientHeight * dpr)) });
  const first = size();
  const scene = new BattleScene(hooks);
  const game = new Phaser.Game({
    type: Phaser.AUTO, parent, width: first.w, height: first.h, transparent: true, banner: false, audio: { noAudio: true },
    scale: { mode: Phaser.Scale.NONE }, render: { antialias: true, roundPixels: false }, scene,
  });
  fixStaleTouches(game); // 아이폰: 놓친 손가락이 눌린 채 남던 것 (shared/phaser-touch.js)
  guardGl(game); // 백그라운드에서 지워진 그림을 돌아올 때 되살린다 (shared/gl-guard.js)
  const fit = () => {
    const s = size();
    if (s.w !== game.scale.width || s.h !== game.scale.height) game.scale.resize(s.w, s.h);
    game.canvas.style.width = '100%';
    game.canvas.style.height = '100%';
  };
  new ResizeObserver(fit).observe(parent);
  window.addEventListener('resize', fit);
  let stopped = false;
  return {
    begin: (b, bg, units) => new Promise((ok) => {
      stopped = false;
      game.loop.wake();
      fit();
      scene.when(() => void Promise.all([scene.ensure(units, bg), fontReady()]).then(() => { scene.setup(b, bg); ok(); }));
    }),
    play: (evs) => (stopped ? Promise.resolve() : scene.run(evs)),
    setSpeed: (n) => { scene.speed = n; },
    mark: (ids) => scene.markIds(ids),
    focus: (i) => scene.focusId(i),
    spot: (i) => { const p = scene.spotOf(i); const k = game.canvas.clientWidth / Math.max(1, game.scale.width); return p && k > 0 ? { x: p.x * k, y: p.y * k, h: p.h * k } : null; },
    stop: () => { stopped = true; },
    rest: () => { scene.fxm?.clear(); game.loop.sleep(); },
  };
}
