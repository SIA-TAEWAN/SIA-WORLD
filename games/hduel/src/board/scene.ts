/**
 * 전장 (Phaser): 준비 화면은 내 9칸만 크게, 전투 화면은 양쪽 18칸을 줄여서 보여 준다 (PRD '화면').
 * 규칙은 여기 없다: 준비 때는 판(Board)을 그대로 그리고, 전투 때는 Battle 을 한 틱씩 돌려 그 사건을 그린다.
 */
import Phaser from 'phaser';
import { K, ROLE, UNIT, type Elem } from '../../../../supabase/functions/_shared/hduel/data.ts';
import { Battle, rowMate, type BU, type Board, type Ev } from '../../../../supabase/functions/_shared/hduel/battle.ts';
import { canMerge, type RoundPreview } from '../../../../supabase/functions/_shared/hduel/match.ts';
import { fixStaleTouches } from '../../../../shared/phaser-touch.js';
import { guardGl } from '../../../../shared/gl-guard.js';
import { KnightRig, cutRigTexture, rigTexture, type AttackKind } from '../../../idle/src/battle/rig';
import { BRIGHT_BG, ELEM_COLOR, FIELD, FIELD_BG, FX, FX2, FX_ELEM, RIG_URL, lookOf } from './looks';
import { Fx, FX_PLUS, TONE } from './fx';

export interface BoardHooks {
  move(from: number, to: number): void;
  info(cell: number): void;
  /** 전투가 끝났다. cmd = 내가 지휘를 쓴 틱 (안 썼으면 −1) */
  battleEnd(cmd: number): void;
  /** 전투 중: 지난 틱 · 내 유닛(칸)마다 준 피해 */
  progress(tick: number, dealt: number[]): void;
  sfx(name: string): void;
}
export interface BoardApi {
  showPrep(board: Board, fresh?: number[]): void;
  playBattle(play: RoundPreview): void;
  /** 전투 중: 지휘(응원)를 쓴다. 썼으면 true */
  command(): boolean;
  setSpeed(n: number): void;
  skip(): void;
  /** 도전의 탑 배경으로 바꾼다 */
  setTower(on: boolean): void;
  /** 한 장짜리 배경으로 바꾼다 (looks.ts 의 fieldOf 가 준 이름 · '' = 들판). 그 그림을 못 받았으면 들판 그대로 */
  setField(name: string): void;
  /** 이 판에 나오는 유닛(두 덱)의 그림을 받아 둔다. 못 받아도 풀린다. field = 이 판의 배경 이름 (없으면 tower 로 정한다) */
  prepare(units: string[], tower: boolean, field?: string): Promise<void>;
  /** 덱 화면에 있는 동안 그리기를 쉰다 · 판에 들어오면 깨운다 */
  rest(): void;
  wake(): void;
  /** 다시 보기: 손을 대지 못하게 한다 (끌기 · 눌러 보기 · 응원) */
  setLocked(on: boolean): void;
  /** 다시 보기: 전투와 움직임을 멈춘다 · 다시 돌린다 */
  setPaused(on: boolean): void;
  /** 준비 화면의 칸 하나가 화면의 어디인가 (브라우저 좌표 · 아직 전장이 없으면 null). 연습 판의 손가락이 짚을 자리 — 그리기만 */
  cellBox(cell: number): { x: number; y: number; w: number; h: number } | null;
}

/** 기본 공격 발사체가 날아가는 시간 (그리기만) */
const SHOT_MS = 130;
/** 가까이서 친 기본 공격: 움츠렸다 찌르는 동안 맞은 모습을 이만큼 늦춘다 (그리기만 — 전투는 그대로 흐른다) */
const MELEE_MS = 60;
/** 화면 멈춤(히트스톱)이 전투 시간에서 차지할 수 있는 몫: 지난 시간의 4% + 0.1초. 넘으면 멈추지 않는다 (라운드가 길어지지 않게) */
const STOP_SHARE = 0.04; const STOP_FREE = 0.1;
/** 결정타: 느린 화면 한 박자의 길이(초 — 전투가 끝난 뒤의 기다림 1.3초 안에서 쓴다) · 그동안의 빠르기 */
const SLOW_SEC = 0.42; const SLOW_RATE = 0.28;
/** 피해 숫자가 겹치지 않게 번갈아 서는 자리 (키의 비율: 옆 · 위) */
const NUM_SLOT: [number, number][] = [[0, 0], [-0.34, 0.12], [0.34, 0.06], [-0.18, 0.26], [0.2, 0.3]];
/** 큰 순간에만 짧게 떤다 (기기가 못 하거나 막으면 조용히 넘어간다) */
const buzz = (p: number | number[]): void => { try { if (!CALM) navigator.vibrate?.(p); } catch { /* 떨림은 없어도 된다 */ } };
const ATTACK: Record<string, AttackKind> = { tank: 'slam', melee: 'slash', fast: 'combo', ranged: 'thrust', support: 'cast' };
/** 움직임 줄이기를 켠 기기: 흔들림 · 조각 · 숨쉬기를 뺀다 */
const CALM = typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
/** 전장 글자: 화면과 같은 주아 (src/skin/skin.css). ★ 만 Pretendard */
const F_UI = 'Jua, "Jua Rest", "HS Sym", Pretendard, sans-serif';
const STAR_STYLE = { fontFamily: 'Pretendard, sans-serif', color: '#ffd766', stroke: '#3a2400', strokeThickness: 4 } as const;

class UnitView {
  root: Phaser.GameObjects.Container;
  private body: Phaser.GameObjects.Container;
  private rig: KnightRig | null = null;
  private img: Phaser.GameObjects.Image | null = null;
  private stars: Phaser.GameObjects.Text;
  private bar: Phaser.GameObjects.Graphics;
  frame: Phaser.GameObjects.Graphics;
  tx = 0; ty = 0; h: number;
  private lunge = 0; private flash = 0; private gone = 0; private push = 0; private pushDir = 0; private rigTint: number | undefined; private rigFlash = 0;
  /** 맞아서 눌린 정도 (1 → 0, 출렁이며 돌아온다) · 다음 피해 숫자의 자리 */
  private squash = 0; private slot = 0;
  /** 한 장 그림 유닛의 숨쉬기 (그리기만): 기준 크기와 박자 */
  private base = 1; private breath = Math.random() * 6.28;
  dead = false;

  constructor(private scene: Phaser.Scene, readonly unit: string, readonly star: number, h: number, private facing: number) {
    this.h = h;
    this.root = scene.add.container(0, 0);
    this.frame = scene.add.graphics();
    this.body = scene.add.container(0, 0);
    this.bar = scene.add.graphics();
    this.stars = scene.add.text(0, 0, '★'.repeat(star), { ...STAR_STYLE, fontSize: '12px' }).setOrigin(0.5, 1);
    this.root.add([this.frame, this.body, this.bar, this.stars]);
    this.build();
  }
  private build(): void {
    const look = lookOf(this.unit, this.star);
    const size = this.h * look.scale;
    this.body.removeAll(true);
    this.rig = null; this.img = null;
    if (this.star >= K.maxStar) {
      const aura = this.scene.add.image(0, -size * 0.08, 'fx2:rune_circle').setBlendMode(Phaser.BlendModes.ADD).setTint(ELEM_COLOR[UNIT[this.unit].elem]);
      aura.setDisplaySize(size * 1.25, size * 0.5).setAlpha(0.85);
      this.body.add(aura);
      this.scene.tweens.add({ targets: aura, alpha: 0.45, duration: 700, yoyo: true, repeat: -1 });
    }
    if (look.rig && this.scene.textures.exists(rigTexture(look.rig))) {
      cutRigTexture(this.scene, look.rig);
      const rig = new KnightRig(this.scene, look.rig, look.look ?? 1).setHeight(size);
      this.rigTint = look.tint;
      this.rig = rig;
      this.body.add(rig);
    } else {
      const key = `u:${this.unit}:${this.star}`;
      const shadow = this.scene.add.ellipse(0, 0, size * 0.7, size * 0.14, 0x000000, 0.25);
      const img = this.scene.add.image(0, 0, this.scene.textures.exists(key) ? key : '__MISSING').setOrigin(0.5, 0.96);
      this.base = size / Math.max(1, img.height);
      img.setScale(this.base);
      if (look.tint !== undefined) img.setTint(look.tint);
      this.img = img;
      this.body.add([shadow, img]);
    }
    this.body.setScale(this.facing, 1);
    this.stars.setFontSize(Math.max(11, Math.round(this.h * 0.2))).setY(-this.h * 1.02);
  }
  resize(h: number): void { if (Math.abs(h - this.h) > 1) { this.h = h; this.build(); } }
  place(x: number, y: number, now = false): void { this.tx = x; this.ty = y; if (now) this.root.setPosition(x, y); }
  /** 공격: 살짝 움츠렸다가 빠르게 찌르고 돌아온다 (뼈대 기사는 제 동작에 작은 찌르기만 얹는다) */
  attack(kind: AttackKind): void { if (this.rig) this.rig.attack(kind); this.lunge = 1; }
  /** 맞았다: 하얗게 번쩍이고, dir 쪽으로 power(키의 비율)만큼 밀렸다가 돌아온다. squash = 눌렸다 출렁이는 세기 (0~1) */
  hurt(dir = 0, power = 0, squash = 0): void {
    if (this.rig) { this.rig.hurt(); this.rigFlash = 0.09; }
    this.flash = 1;
    if (CALM) return;
    if (dir && power > this.push) { this.push = power; this.pushDir = dir; }
    if (squash > this.squash) this.squash = squash;
  }
  /** 다음 피해 숫자가 설 자리 (같은 유닛이 잇달아 맞아도 숫자가 겹치지 않게 돌아가며) */
  numAt(): [number, number] { const p = NUM_SLOT[this.slot]; this.slot = (this.slot + 1) % NUM_SLOT.length; return p; }
  setMoving(m: boolean): void { if (this.rig) this.rig.moving = m; }
  /** 라운드를 이긴 쪽: 기쁜 얼굴로 폴짝 (뼈대 기사만) */
  cheer(sec: number): void { if (this.rig) { this.rig.moving = false; this.rig.cheer(sec); } }
  /** 쓰러진다. dir 을 주면 그쪽으로 튕겨 나가며 쓰러진다 (건너뛰기는 dir 없이 — 그 자리에서) */
  die(dir = 0): void {
    this.dead = true; if (this.rig) this.rig.dead = true;
    if (dir && !CALM) { this.push = 0.5; this.pushDir = dir; this.flash = 1; this.rigFlash = 0.09; this.fling = true; }
  }
  rise(): void { this.dead = false; this.gone = 0; this.push = 0; this.squash = 0; this.fling = false; this.body.setPosition(0, 0).setScale(this.facing, 1); if (this.rig) this.rig.dead = false; this.root.setAlpha(1); }
  private fling = false;
  setBar(u: BU | null, w: number): void {
    const g = this.bar;
    g.clear();
    if (!u || u.dead) return;
    const y = -this.h * 1.0 + 2;
    g.fillStyle(0x3a2208, 0.9).fillRoundedRect(-w / 2 - 1, y - 1, w + 2, 7, 3);
    g.fillStyle(u.side === 0 ? 0x6fe08a : 0xff6b6b).fillRoundedRect(-w / 2, y, Math.max(0, (w * Math.max(0, u.hp)) / u.maxHp), 5, 2);
    if (u.shield > 0) g.fillStyle(0x9fe6ff).fillRect(-w / 2, y - 1, Math.min(w, (w * u.shield) / u.maxHp), 2);
    if (u.gauge > 0) g.fillStyle(0xffd766).fillRect(-w / 2, y + 5, (w * Math.min(100, u.gauge)) / 100, 2);
    if (u.stun > 0) g.fillStyle(0xfff3b0).fillCircle(0, y - 8, 3);
  }
  step(dt: number): void {
    const k = Math.min(1, dt * 14);
    this.root.x += (this.tx - this.root.x) * k;
    this.root.y += (this.ty - this.root.y) * k;
    if (this.rig) {
      this.rig.step(dt);
      // 뼈대는 틱마다 색을 지운다: 아직 제 그림이 없는 기사의 색을 다시 입힌다 (맞아서 하얗게 번쩍이는 동안은 빼고)
      if (this.rigFlash > 0) this.rigFlash -= dt;
      else if (this.rigTint !== undefined) for (const o of this.rig.list) if ('setTint' in o) (o as Phaser.GameObjects.Image).setTint(this.rigTint);
    }
    if (this.lunge > 0 || this.push > 0) {
      this.lunge = Math.max(0, this.lunge - dt * 4);
      // 쓰러지며 튕겨 나간 것은 돌아오지 않고 그 자리에 멈춘다
      if (!(this.dead && this.fling)) this.push = this.push < 0.005 ? 0 : this.push * Math.max(0, 1 - dt * 12);
      // 움츠림(뒤로 조금) → 빠른 찌르기 → 천천히 돌아옴. p = 0 → 1
      const p = 1 - this.lunge;
      const reach = CALM || this.lunge <= 0 ? 0 : p < 0.2 ? -0.3 * Math.sin((p / 0.2) * 1.5708) : p < 0.42 ? -0.3 + 1.3 * Math.sin(((p - 0.2) / 0.22) * 1.5708) : 1 - ((p - 0.42) / 0.58) ** 2;
      const flung = this.dead && this.fling ? 1 - (1 - Math.min(1, this.gone * 2.2)) ** 2 : 1;
      this.body.x = reach * this.h * (this.rig ? 0.08 : 0.24) * this.facing + this.push * flung * this.h * this.pushDir;
    }
    if (this.flash > 0) {
      this.flash = Math.max(0, this.flash - dt * 11);
      if (this.img) this.img.setTintFill(0xffffff).setAlpha(1), this.flash === 0 && this.restoreTint();
      this.body.y = -Math.sin(this.flash * Math.PI) * 3;
    }
    if (this.squash > 0) {
      // 눌렸다가 출렁이며 제 모양으로 (발은 그대로 — 원점이 발)
      this.squash = Math.max(0, this.squash - dt * 5.5);
      const w = this.squash * Math.cos((1 - this.squash) * 9);
      this.body.setScale(this.facing * (1 + 0.14 * w), 1 - 0.18 * w);
    }
    if (this.dead) {
      this.gone = Math.min(1, this.gone + dt * 2); this.root.setAlpha(1 - this.gone * 0.85);
      // 튕겨 나갈 때: 살짝 떴다가 떨어진다
      if (this.fling) this.body.y = -Math.sin(Math.min(1, this.gone * 2.2) * Math.PI) * this.h * 0.2;
      if (this.img) { this.img.setAngle(this.gone * (this.fling ? 96 : 70) * this.facing); this.img.setScale(this.base * (1 - this.gone * 0.18)); }
    } else if (this.img) {
      if (this.img.angle !== 0) this.img.setAngle(0);
      // 숨쉬기: 발은 그대로 두고 (원점이 발) 키만 살짝
      if (!CALM) { this.breath += dt * 2.6; const k = Math.sin(this.breath) * 0.022; this.img.setScale(this.base * (1 - k * 0.5), this.base * (1 + k)); }
      else if (this.img.scaleX !== this.base) this.img.setScale(this.base);
    }
  }
  private restoreTint(): void {
    const t = lookOf(this.unit, this.star).tint;
    if (!this.img) return;
    if (t !== undefined) this.img.setTint(t); else this.img.clearTint();
  }
  get top(): number { return this.root.y - this.h; }
  destroy(): void { this.root.destroy(true); }
}

class BoardScene extends Phaser.Scene {
  private mode: 'prep' | 'battle' = 'prep';
  private board: Board = new Array(K.cells).fill(null);
  private views = new Map<number, UnitView>();
  private grid!: Phaser.GameObjects.Graphics;
  /** 준비 판의 칸 효과 글자: [가운데 칸, 줄 0, 줄 1, 줄 2] */
  private tags: Phaser.GameObjects.Text[] = [];
  private far!: Phaser.GameObjects.Image;
  private ground!: Phaser.GameObjects.Image;
  private battle: Battle | null = null;
  private field = '';
  private acc = 0; private speed = 1; private endIn = -1;
  private drag: { cell: number; view: UnitView; x0: number; y0: number; moved: boolean } | null = null;
  private pending: (() => void)[] = [];
  private live = false;
  /** 그림을 기다리는 그리기 가운데 마지막 것만 한다 */
  private seq = 0;
  /** 마지막 흔들림 시각 */
  private shookAt = 0;
  /** 다시 보기: 손을 댈 수 없다 · 멈춰 있다 (그리기만의 상태 — 전투 결과는 바뀌지 않는다) */
  private locked = false; private paused = false;
  /** 원소 효과 (fx.ts) · 이번 틱에 공격 · 기술을 쓴 유닛 · 날아가는 기본 공격 (쏜 유닛 → 맞을 유닛) */
  private fx = new Fx(this, CALM);
  private acted = new Set<number>(); private flying = new Map<number, number>();
  /** 이번 틱에 가까이서 기본 공격을 한 유닛 (맞은 모습을 찌르는 순간에 맞춘다) */
  private melee = new Set<number>();
  /** 화면 멈춤(히트스톱)의 남은 시간(초) · 이 전투가 흐른 시간 · 그 가운데 멈춘 시간 */
  private stop = 0; private ran = 0; private stopped = 0;
  /** 결정타의 느린 화면: 남은 시간(초) · 이번 프레임에 쓰러진 마지막 유닛 */
  private slow = 0; private fell: { v: UnitView; elem: Elem } | null = null;
  constructor(private hooks: BoardHooks) { super('board'); }

  /** 어느 판에나 쓰는 것만 먼저 받는다: 들판 · 공통 효과 · 응원의 빛. 유닛 그림은 판마다 ensure 가 받는다 */
  preload(): void {
    for (const [k, u] of Object.entries({ ...FX2, ...FX_PLUS })) this.load.image(`fx2:${k}`, u);
    for (const [k, u] of Object.entries(FIELD)) this.load.image(`field:${k}`, u);
    const cheer = `${FX_ELEM.light}_burst`;
    if (FX[cheer]) this.load.image(`fx:${cheer}`, FX[cheer]);
  }
  /**
   * 이 유닛들의 그림만 받는다 (전에는 첫 화면에서 20종 · 모든 ★ · 모든 효과 약 4.4MB 를 다 받았다).
   * s 를 주지 않으면 그 유닛의 모든 ★ (판 도중에 합쳐서 오르므로 판을 시작할 때는 다 받아 둔다).
   * 이미 받은 것은 건너뛴다: 받을 것이 없으면 null. 못 받은 그림이 있어도 풀린다 (그 자리는 빈 그림).
   */
  private ensure(units: { u: string; s?: number }[], field = ''): Promise<void> | null {
    const want = new Map<string, string>();
    const rigs = RIG_URL as Record<string, string>;
    for (const { u, s } of units) {
      const d = UNIT[u];
      if (!d) continue;
      for (let star = s ?? 1; star <= (s ?? K.maxStar); star++) {
        const l = lookOf(u, star);
        if (l.rig && rigs[l.rig]) want.set(rigTexture(l.rig), rigs[l.rig]);
        else if (l.img) want.set(`u:${u}:${star}`, l.img);
      }
      for (const kind of ['burst', 'slash']) { const k = `${FX_ELEM[d.elem]}_${kind}`; if (FX[k]) want.set(`fx:${k}`, FX[k]); }
      for (const [k, v] of Fx.wants(d.elem)) want.set(k, v);
      // 기술 그림: ★ 을 주지 않으면 (판을 시작할 때) 기본 · 각성 둘 다, 주면 그 ★ 이 쓰는 것
      for (const big of s === undefined ? [false, true] : [s >= K.maxStar]) { const sk = Fx.skillArt(u, big); if (sk) want.set(sk[0], sk[1]); }
    }
    if (field && FIELD_BG[field]) want.set(`field:${field}`, FIELD_BG[field]);
    const todo = [...want].filter(([k]) => !this.textures.exists(k));
    if (!todo.length) return null;
    return new Promise((ok) => {
      for (const [k, u] of todo) this.load.image(k, u);
      this.load.once(Phaser.Loader.Events.COMPLETE, () => ok());
      if (!this.load.isLoading()) this.load.start();
    });
  }
  /** 판을 시작할 때: 두 덱의 그림 (모든 ★) · 그 원소의 효과 · 기술 연출 그림 · 이 판의 배경 한 장 */
  prepare(units: string[], tower: boolean, field?: string): Promise<void> {
    const bg = field ?? (tower ? 'tower' : '');
    return new Promise((ok) => this.when(() => { const p = this.ensure(units.map((u) => ({ u })), bg); if (p) void p.then(ok); else ok(); }));
  }
  /** 그릴 유닛의 그림이 다 있으면 바로, 아니면 받은 뒤에 그린다 (그 사이에 다른 그리기가 오면 그것만) */
  private after(units: { u: string; s: number }[], f: () => void): void {
    const n = ++this.seq;
    const p = this.ensure(units);
    if (p) void p.then(() => { if (n === this.seq) f(); }); else f();
  }
  create(): void {
    this.far = this.add.image(0, 0, 'field:2_far').setOrigin(0.5, 0);
    this.ground = this.add.image(0, 0, 'field:2_ground').setOrigin(0.5, 1);
    this.grid = this.add.graphics();
    this.fx.init();
    for (let i = 0; i < 4; i++) this.tags.push(this.add.text(0, 0, i === 0 ? `♥ +${K.centerHp}%` : `⚔ +${K.rowAtk}%`, { fontFamily: F_UI, fontSize: '12px', color: i === 0 ? '#9dffb4' : '#ffc46b', stroke: '#3a2208', strokeThickness: 3 }).setOrigin(i === 0 ? 0 : 1, 0).setDepth(60).setVisible(false));
    this.input.on('pointerdown', (p: Phaser.Input.Pointer) => this.down(p));
    this.input.on('pointermove', (p: Phaser.Input.Pointer) => this.moveDrag(p));
    this.input.on('pointerup', (p: Phaser.Input.Pointer) => this.up(p));
    this.input.on('pointerupoutside', (p: Phaser.Input.Pointer) => this.up(p));
    this.scale.on('resize', () => this.layout(true));
    this.live = true;
    this.layout(true);
    for (const f of this.pending.splice(0)) f();
  }
  private when(f: () => void): void { if (this.live) f(); else this.pending.push(f); }

  // ----- 자리 -----
  private get W(): number { return this.scale.width; }
  private get H(): number { return this.scale.height; }
  private prepGeo() { const cw = this.W / 3; const ch = Math.min(this.H / 3, cw * 1.12); return { cw, ch, top: (this.H - ch * 3) / 2 }; }
  private battleGeo() { const cw = this.W / 6; const ch = Math.min(this.H / 3, cw * 1.7); return { cw, ch, top: (this.H - ch * 3) / 2 }; }
  private prepPos(cell: number) { const g = this.prepGeo(); return { x: (cell % 3 + 0.5) * g.cw, y: g.top + (Math.floor(cell / 3) + 0.9) * g.ch, h: Math.min(g.ch * 0.66, g.cw * 0.8) }; }
  private battlePos(x: number, row: number) { const g = this.battleGeo(); return { x: (x / 600) * this.W, y: g.top + (row + 0.9) * g.ch, h: Math.min(g.ch * 0.62, g.cw * 1.25) }; }
  /** 준비 화면의 칸 하나 (전장 그림의 좌표 · 전장이 아직 안 떴으면 null) */
  prepBox(cell: number): { x: number; y: number; w: number; h: number; W: number } | null {
    if (!this.live) return null;
    const g = this.prepGeo();
    return { x: (cell % 3) * g.cw, y: g.top + Math.floor(cell / 3) * g.ch, w: g.cw, h: g.ch, W: this.W };
  }
  private cellAt(px: number, py: number): number {
    const g = this.prepGeo();
    const col = Math.floor(px / g.cw); const row = Math.floor((py - g.top) / g.ch);
    return col < 0 || col > 2 || row < 0 || row > 2 ? -1 : row * 3 + col;
  }
  private layout(now: boolean): void {
    if (!this.live) return;
    const W = this.W; const H = this.H;
    const tw = !!this.field && this.textures.exists(`field:${this.field}`);
    this.far.setTexture(tw ? `field:${this.field}` : 'field:2_far');
    this.ground.setVisible(!tw);
    this.fx.bright = tw && BRIGHT_BG.has(this.field);
    if (this.fx.bright) this.far.setTint(0x9a93ac); else this.far.clearTint();
    this.far.setPosition(W / 2, 0).setScale(Math.max(W / this.far.width, (H * (tw ? 1 : 0.8)) / this.far.height));
    this.ground.setPosition(W / 2, H).setScale(Math.max(W / this.ground.width, (H * 0.5) / this.ground.height));
    const g = this.grid.clear();
    if (this.mode === 'prep') {
      const geo = this.prepGeo();
      for (let c = 0; c < K.cells; c++) {
        const x = (c % 3) * geo.cw; const y = geo.top + Math.floor(c / 3) * geo.ch;
        g.fillStyle(0xfffaf0, c % 3 === 2 ? 0.5 : 0.34).fillRoundedRect(x + 4, y + 4, geo.cw - 8, geo.ch - 8, 12);
        g.lineStyle(2, c === K.centerCell ? 0x2fa85a : c % 3 === 2 ? 0xe7a51c : 0x9c7638, c === K.centerCell ? 0.9 : 0.7).strokeRoundedRect(x + 4, y + 4, geo.cw - 8, geo.ch - 8, 12);
      }
      this.cellTags(g);
      for (const [c, v] of this.views) { const p = this.prepPos(c); v.resize(p.h); v.place(p.x, p.y, now); }
    } else {
      const geo = this.battleGeo();
      for (let r = 0; r < 3; r++) for (let c = 0; c < 6; c++) {
        g.fillStyle(c < 3 ? 0xdff0fb : 0xfbddd8, 0.3).fillRoundedRect(c * geo.cw + 2, geo.top + r * geo.ch + 2, geo.cw - 4, geo.ch - 4, 8);
      }
      for (const t of this.tags) t.setVisible(false);
      g.lineStyle(2, 0xffffff, 0.25).lineBetween(W / 2, geo.top, W / 2, geo.top + geo.ch * 3);
      if (this.battle) for (const u of this.battle.units) { const v = this.views.get(u.id); if (v) { const p = this.battlePos(u.x, u.row); v.resize(p.h); v.place(p.x, p.y, now); } }
    }
  }
  /** 칸 효과 글자: 가운데 칸, 그리고 같은 원소가 둘 이상 선 줄 */
  private cellTags(g: Phaser.GameObjects.Graphics): void {
    const geo = this.prepGeo();
    // 유닛 머리 위의 ★ (둘 · 셋이면 칸 위쪽을 넓게 쓴다) 과 겹치지 않게: 두 글자 모두 칸의 왼쪽 아래
    const px = Math.round(Math.max(10, geo.cw * 0.085)); const size = `${px}px`;
    const c = K.centerCell;
    this.tags[0].setFontSize(size).setOrigin(0, 1).setPosition((c % 3) * geo.cw + 9, geo.top + (Math.floor(c / 3) + 1) * geo.ch - 7).setVisible(true);
    // 가운데 칸: 바닥에 초록 빛 무늬
    const cx = (c % 3 + 0.5) * geo.cw; const cy = geo.top + (Math.floor(c / 3) + 0.86) * geo.ch;
    for (let i = 3; i > 0; i--) g.fillStyle(0x7dffa0, 0.1).fillEllipse(cx, cy, geo.cw * 0.28 * i, geo.ch * 0.09 * i);
    g.lineStyle(2, 0x7dffa0, 0.7).strokeEllipse(cx, cy, geo.cw * 0.62, geo.ch * 0.2);
    for (let r = 0; r < 3; r++) {
      const first = [0, 1, 2].map((i) => r * 3 + i).find((i) => rowMate(this.board, i));
      const t = this.tags[r + 1].setFontSize(size);
      if (first === undefined) { t.setVisible(false); continue; }
      // 같은 원소끼리 잇는 빛 띠
      const cells = [0, 1, 2].map((i) => r * 3 + i).filter((i) => rowMate(this.board, i));
      const col = ELEM_COLOR[UNIT[this.board[first]!.u].elem];
      const y = geo.top + (r + 0.93) * geo.ch; const x0 = (cells[0] % 3 + 0.5) * geo.cw; const x1 = (cells[cells.length - 1] % 3 + 0.5) * geo.cw;
      g.lineStyle(10, col, 0.22).lineBetween(x0, y, x1, y);
      g.lineStyle(4, col, 0.85).lineBetween(x0, y, x1, y);
      for (const i of cells) g.fillStyle(col, 0.95).fillCircle((i % 3 + 0.5) * geo.cw, y, 6);
      // 가운데 칸에서 시작하는 줄이면 가운데 칸 글자 바로 위
      t.setOrigin(0, 1).setPosition((first % 3) * geo.cw + 9, geo.top + (r + 1) * geo.ch - 7 - (first === c ? px * 1.5 : 0)).setVisible(true);
    }
  }
  private clearViews(): void { for (const v of this.views.values()) v.destroy(); this.views.clear(); }

  // ----- 준비 -----
  showPrep(board: Board, fresh: number[] = []): void {
    this.when(() => this.after(board.filter((c) => c).map((c) => ({ u: c!.u, s: c!.s })), () => {
      const was = this.mode;
      this.mode = 'prep'; this.battle = null; this.endIn = -1; this.drag = null;
      this.calmCam();
      if (was !== 'prep') this.clearViews();
      for (let c = 0; c < K.cells; c++) {
        const cell = board[c]; const v = this.views.get(c);
        if (v && (!cell || v.unit !== cell.u || v.star !== cell.s)) { v.destroy(); this.views.delete(c); }
        if (cell && !this.views.has(c)) {
          const p = this.prepPos(c);
          const nv = new UnitView(this, cell.u, cell.s, p.h, 1);
          nv.place(p.x, p.y, true);
          this.views.set(c, nv);
          if (fresh.includes(c)) { nv.root.setScale(0.2); this.tweens.add({ targets: nv.root, scale: 1, duration: 260, ease: 'Back.easeOut' }); this.burst(p.x, p.y - p.h / 2, UNIT[cell.u].elem, p.h * 1.3); this.fx.ring(p.x, p.y - p.h / 2, TONE[UNIT[cell.u].elem][1], p.h * 1.5, 320); this.fx.bits(p.x, p.y - p.h / 2, { tex: 'fx2:star', tint: TONE[UNIT[cell.u].elem].slice(1), n: 6, v: p.h * 1.6, up: p.h * 0.8, life: 0.5, size: p.h * 0.2, spin: 6 }); }
        }
      }
      this.board = board.map((c) => (c ? { ...c } : null));
      this.layout(was !== 'prep');
      this.marks();
    }));
  }
  /** 합칠 수 있는 유닛은 금색 테두리 */
  private marks(over = -1): void {
    const geo = this.prepGeo();
    for (const [c, v] of this.views) {
      const can = this.board.some((_, o) => canMerge(this.board, c, o));
      v.frame.clear();
      if (this.mode !== 'prep') continue;
      const hot = over === c && this.drag && this.drag.cell !== c;
      if (can || hot) v.frame.lineStyle(hot ? 5 : 3, 0xffd766, hot ? 1 : 0.85).strokeRoundedRect(-geo.cw / 2 + 7, -geo.ch * 0.9 + 7, geo.cw - 14, geo.ch - 14, 10);
    }
  }
  private down(p: Phaser.Input.Pointer): void {
    if (this.locked || this.mode !== 'prep' || this.drag) return;
    const cell = this.cellAt(p.x, p.y);
    const view = this.views.get(cell);
    if (!view) return;
    this.drag = { cell, view, x0: p.x, y0: p.y, moved: false };
    view.root.setDepth(10);
  }
  private moveDrag(p: Phaser.Input.Pointer): void {
    const d = this.drag;
    if (!d) return;
    if (!d.moved && Math.hypot(p.x - d.x0, p.y - d.y0) > 12 * (window.devicePixelRatio || 1)) d.moved = true;
    if (!d.moved) return;
    d.view.place(p.x, p.y + d.view.h * 0.45, true);
    this.marks(this.cellAt(p.x, p.y));
  }
  private up(p: Phaser.Input.Pointer): void {
    const d = this.drag;
    if (!d) return;
    this.drag = null;
    d.view.root.setDepth(0);
    const to = this.cellAt(p.x, p.y);
    const back = this.prepPos(d.cell);
    d.view.place(back.x, back.y);
    this.marks();
    if (!d.moved) this.hooks.info(d.cell);
    else if (to >= 0 && to !== d.cell) this.hooks.move(d.cell, to);
  }

  // ----- 전투 -----
  setTower(on: boolean): void { this.setField(on ? 'tower' : ''); }
  setField(name: string): void { this.field = name; this.when(() => this.layout(true)); }
  command(): boolean { return !this.locked && this.mode === 'battle' && !!this.battle && this.endIn < 0 && this.battle.command(0); }
  setLocked(on: boolean): void { this.locked = on; }
  setPaused(on: boolean): void { this.paused = on; this.when(() => { this.tweens.paused = on; }); }
  /**
   * 화면 멈춤(히트스톱 · 그리기만): 기술 · 처치 · 큰 상성 타격 같은 큰 순간에 전장이 아주 잠깐 멎는다.
   * 전투 틱은 그만큼 뒤로 밀릴 뿐 결과는 같다. 멈춘 시간의 합에 상한이 있어 라운드가 길어지지 않는다
   */
  private hitstop(ms: number): void {
    if (CALM || this.endIn >= 0) return;
    const sec = (ms / 1000) * (this.speed >= 2 ? 0.7 : 1);
    const more = sec - this.stop;
    if (more <= 0 || this.stopped + more > this.ran * STOP_SHARE + STOP_FREE) return;
    this.stopped += more; this.stop = sec;
    this.tweens.timeScale = 0.05;
  }
  /** 카메라 · 느린 화면을 제자리로 (판이 바뀔 때) */
  private calmCam(): void {
    this.stop = 0; this.slow = 0; this.fell = null;
    this.tweens.timeScale = 1;
    const cam = this.cameras.main;
    cam.zoomEffect.reset(); cam.panEffect.reset();
    cam.setZoom(1).setScroll(0, 0);
  }
  /** 결정타: 마지막 유닛이 쓰러지는 순간 — 느린 화면 한 박자 + 그 자리로 줌 + 큰 빛 (전투가 끝난 뒤의 기다림 안에서, 길이는 그대로) */
  private finisher(v: UnitView, elem: Elem): void {
    const x = v.root.x; const y = v.root.y - v.h * 0.45;
    this.hooks.sfx('x_final');
    if (CALM) return;
    this.fx.finish(elem, x, y, v.h);
    this.stop = 0; this.slow = SLOW_SEC; this.tweens.timeScale = SLOW_RATE;
    const cam = this.cameras.main; const W = this.W; const H = this.H;
    // 그 자리 쪽으로 다가가되, 전장 밖이 보이지 않을 만큼만 (줌으로 생긴 여유의 80%)
    const Z = 1.16; const mx = (W * (1 - 1 / Z)) / 2 * 0.8; const my = (H * (1 - 1 / Z)) / 2 * 0.8;
    cam.zoomTo(Z, 150, 'Cubic.easeOut', true);
    cam.pan(W / 2 + Math.max(-mx, Math.min(mx, (x - W / 2) * 0.5)), H / 2 + Math.max(-my, Math.min(my, (y - H / 2) * 0.5)), 150, 'Cubic.easeOut', true);
    buzz([30, 40, 60]);
  }
  playBattle(play: RoundPreview): void {
    this.when(() => this.after(play.setup.flatMap((x) => x.board.filter((c) => c).map((c) => ({ u: c!.u, s: c!.s }))), () => {
      this.clearViews();
      this.mode = 'battle';
      this.battle = new Battle(play.setup, play.seed, play.cmd);
      this.acc = 0; this.endIn = -1;
      this.calmCam(); this.ran = 0; this.stopped = 0;
      for (const u of this.battle.units) {
        const p = this.battlePos(u.x, u.row);
        const v = new UnitView(this, u.def.id, u.star, p.h, u.side === 0 ? 1 : -1);
        v.place(p.x, p.y, true);
        this.views.set(u.id, v);
      }
      this.layout(true);
      if (this.battle.done) this.endIn = 0.6;
    }));
  }
  setSpeed(n: number): void { this.speed = n; }
  private cheerWinners(b: Battle, sec: number): void { for (const u of b.units) if (!u.dead && u.side === b.winner) this.views.get(u.id)?.cheer(sec); }
  skip(): void {
    const b = this.battle;
    if (!b || b.done) return;
    while (!b.done) { b.step(); for (const e of b.events) if (e.k === 'die') this.views.get(e.a)?.die(); else if (e.k === 'rise') this.views.get(e.a)?.rise(); b.events.length = 0; }
    this.calmCam();
    this.sync(true);
    this.cheerWinners(b, 0.9);
    this.endIn = 0.9;
  }
  private sync(now = false): void {
    const b = this.battle!;
    const geo = this.battleGeo();
    for (const u of b.units) {
      const v = this.views.get(u.id);
      if (!v) continue;
      const p = this.battlePos(u.x, u.hop > 0 ? u.hopTo : u.row);
      v.place(p.x, p.y, now);
      v.setMoving(u.moving || u.hop > 0);
      v.setBar(u, geo.cw * 0.7);
      v.root.setDepth(u.row * 10 + (u.dead ? 0 : 1));
    }
    const dealt = new Array(K.cells).fill(0);
    for (const u of b.units) if (u.side === 0) dealt[u.cell] += u.dealt;
    this.hooks.progress(b.tick, dealt);
  }
  /** 떠오르는 글자. pop > 0 이면 크게 튀어나왔다가 제 크기로, strong 이면 굵은 금빛 테두리로 더 오래 남는다 */
  private text(x: number, y: number, s: string, color: string, size: number, pop = 0, strong = false): void {
    const t = this.add.text(x, y, s, { fontFamily: F_UI, fontSize: `${Math.round(size)}px`, color, stroke: strong ? '#5a1a00' : '#3a2208', strokeThickness: strong ? Math.max(5, Math.round(size * 0.22)) : 4 }).setOrigin(0.5, 1).setDepth(strong ? 101 : 100);
    if (strong) t.setShadow(0, Math.max(1, size * 0.05), '#ffcf5a', Math.max(2, size * 0.1), true, false);
    const drift = CALM ? 0 : (Math.random() - 0.5) * size * (strong ? 1.6 : 0.9);
    // 가장자리 칸의 긴 글자 (기술 이름) 가 화면 밖으로 잘리지 않게 안쪽으로 당긴다 (크게 튀어나올 때는 그 크기만큼 더)
    const fit = (v: number, scale = 1): number => { const half = (t.width * scale) / 2 + 4; return half * 2 >= this.W ? this.W / 2 : Math.min(this.W - half, Math.max(half, v)); };
    t.x = fit(x, CALM ? 1 : Math.max(1, pop));
    this.tweens.add({ targets: t, y: y - size * (strong ? 2 : 1.6), x: fit(x + drift), duration: strong ? 950 : 800, ease: 'Cubic.easeOut', onComplete: () => t.destroy() });
    this.tweens.add({ targets: t, alpha: 0, delay: strong ? 560 : 420, duration: 340 });
    // 피해 숫자: 크게 튀어나왔다가 제 크기로
    if (pop > 0 && !CALM) { t.setScale(pop).setAngle(strong ? (Math.random() - 0.5) * 14 : 0); this.tweens.add({ targets: t, scale: 1, angle: 0, duration: strong ? 280 : 200, ease: 'Back.easeOut' }); }
  }
  /** 화면 흔들림 (그리기만). 겹쳐 울리지 않게 간격을 둔다 — 센 것은 약한 것을 덮는다 */
  private shake(ms: number, amt: number): void {
    if (CALM) return;
    const now = this.time.now;
    if (now - this.shookAt < 110 && amt <= this.shookAmt) return;
    this.shookAt = now; this.shookAmt = amt;
    this.cameras.main.shake(ms, amt);
  }
  private shookAmt = 0;
  private burst(x: number, y: number, elem: Elem, size: number, kind = 'burst'): void {
    // 새 원소: 제 그림이 있으면 그것 (없으면 아래 — 원작 그림에 색)
    if (kind === 'burst' && FX_ELEM[elem] !== elem && this.fx.glow(elem, x, y, { size, from: 0.5, ms: 380, alpha: 0.9, ease: 'Linear', must: true })) return;
    this.fx.flash(`fx:${FX_ELEM[elem]}_${kind}`, x, y, { size, from: 0.5, ms: 380, alpha: 0.85, tint: FX_ELEM[elem] !== elem ? ELEM_COLOR[elem] : undefined, ease: 'Linear', must: true });
  }
  /** ms 뒤에 (트윈 시계로 — 다시 보기를 멈추면 같이 멈춘다). 그 사이 판이 바뀌었으면 하지 않는다 */
  private later(ms: number, f: () => void): void {
    const b = this.battle;
    this.tweens.addCounter({ from: 0, to: 1, duration: ms, onComplete: () => { if (this.battle === b && this.mode === 'battle') f(); } });
  }
  /** 맞은 모습: 번쩍 · 밀림 · 원소 타격 · 피해 숫자 */
  private struck(e: Ev, v: UnitView, u: BU, font: number): void {
    const b = this.battle!;
    const src = e.b !== undefined && e.b >= 0 ? b.units[e.b] : null;
    // 공격 · 기술로 맞은 것만 원소 타격 (불 · 독의 지속 피해는 작은 조각만)
    const direct = !!src && this.acted.has(src.id);
    // 큰 한 방 (체력의 1/5 이상): 숫자가 더 크게 튀고 화면이 흔들린다
    const heavy = (e.n ?? 0) >= u.maxHp * 0.2;
    const dir = u.side === 0 ? -1 : 1; // 제 편 쪽(뒤)으로 밀린다
    const up = e.x === 'up'; const down = e.x === 'down';
    // ★ 이 높은 유닛이 때릴수록 세게 (1 · 1.2 · 1.4 · 1.6)
    const might = 1 + ((src?.star ?? 1) - 1) * 0.2;
    v.hurt(dir, direct ? (heavy ? 0.22 : up ? 0.13 : 0.09) : 0, direct ? (heavy ? 1 : up ? 0.7 : down ? 0.3 : 0.5) : 0.22);
    const size = (up ? font * 1.25 : down ? font * 0.85 : font) * (heavy ? 1.4 : 1);
    // 숫자: 유닛마다 자리를 돌아가며 서서 겹치지 않는다
    const [nx, ny] = v.numAt();
    this.text(v.root.x + (nx + (Math.random() - 0.5) * 0.12) * v.h, v.top + v.h * (0.3 - ny), up ? `${e.n}!` : String(e.n), up ? '#ffb23d' : down ? '#b9b6d6' : heavy ? '#fff1a8' : '#ffffff', size, heavy ? 2.3 : up ? 1.9 : down ? 1.2 : 1.5, heavy || up);
    this.fx.impact(direct ? src!.def.elem : null, v.root.x, v.root.y - v.h * 0.5, v.h, heavy && direct, dir);
    // 상성이 유리한 타격: 주황 화살촉 · 고리 · 전용 소리
    if (up && direct) { this.fx.edge(v.root.x, v.root.y - v.h * 0.5, v.h, heavy); this.hooks.sfx('x_edge'); }
    if (heavy) {
      this.shake(110 + (up ? 30 : 0), 0.005 * might * (up ? 1.25 : 1)); this.hooks.sfx('hit_heavy'); this.hooks.sfx('x_heavy');
      // 큰 상성 타격 · ★3 이상의 큰 한 방: 아주 짧게 멎는다
      if (direct && (up || (src?.star ?? 1) >= 3)) this.hitstop(up ? 50 : 40);
    } else if (direct) this.hooks.sfx('x_hit');
  }
  private event(e: Ev): void {
    const b = this.battle!;
    if (e.k === 'cmd') { // 지휘(응원): 그 편 모두에게 빛
      for (const u of b.units) if (u.side === e.a && !u.dead) {
        const v = this.views.get(u.id);
        if (!v) continue;
        this.text(v.root.x, v.top, '응원!', e.a === 0 ? '#ffe36b' : '#ff9a9a', Math.max(12, v.h * 0.24));
        this.burst(v.root.x, v.root.y - v.h * 0.4, 'light', v.h * 1.6);
        this.fx.uplift(v.root.x, v.root.y, v.h, e.a === 0 ? 0xffd766 : 0xff8a8a, 0xffffff);
        v.cheer(0.6);
      }
      this.hooks.sfx('levelup');
      // 화면이 번쩍이고 큰 글자가 지나간다
      const mine = e.a === 0;
      if (!CALM) this.cameras.main.flash(260, 255, mine ? 236 : 150, mine ? 150 : 150);
      const big = this.add.text(mine ? -this.W * 0.3 : this.W * 1.3, this.H * 0.42, mine ? '응원!' : '상대 응원!', { fontFamily: F_UI, fontSize: `${Math.round(this.W * 0.13)}px`, color: mine ? '#ffe36b' : '#ff9a9a', stroke: '#3a2208', strokeThickness: 8 }).setOrigin(0.5).setDepth(120).setAngle(-6);
      this.tweens.add({ targets: big, x: this.W / 2, duration: 220, ease: 'Back.easeOut', onComplete: () => this.tweens.add({ targets: big, x: mine ? this.W * 1.3 : -this.W * 0.3, alpha: 0, delay: 380, duration: 240, onComplete: () => big.destroy() }) });
      return;
    }
    const v = this.views.get(e.a);
    if (!v) return;
    const u = b.units[e.a];
    const font = Math.max(12, v.h * 0.26);
    switch (e.k) {
      case 'atk': {
        v.attack(ATTACK[u.def.role]);
        this.acted.add(u.id);
        const t = e.b !== undefined ? this.views.get(e.b) : null;
        const dir = u.side === 0 ? 1 : -1;
        if (t && ROLE[u.def.role].ranged) {
          // 발사체: 원소 그림 · 빛 꼬리. 닿을 때 맞은 모습이 나온다 (아래 hit 를 그때까지 미룬다)
          if (!CALM) this.flying.set(u.id, e.b!);
          const x0 = v.root.x + dir * v.h * 0.3; const y0 = v.root.y - v.h * 0.5; const x1 = t.root.x; const y1 = t.root.y - t.h * 0.5;
          this.fx.flash('hd:dot', x0, y0, { size: v.h * 0.8, from: 0.3, ms: 160, tint: TONE[u.def.elem][1] });
          this.fx.shot(u.def.elem, x0, y0, x1, y1, v.h, SHOT_MS, () => {});
        } else if (t) {
          // 가까이서: 움츠렸다 찌르는 순간(MELEE_MS 뒤)에 궤적과 맞은 모습이 함께 나온다
          if (!CALM) { this.melee.add(u.id); this.later(MELEE_MS, () => this.fx.slash(u.def.elem, t.root.x, t.root.y - t.h * 0.5, t.h, dir)); }
          else this.fx.slash(u.def.elem, t.root.x, t.root.y - t.h * 0.5, t.h, dir);
        }
        this.hooks.sfx(ROLE[u.def.role].ranged ? 'swing' : 'hit');
        break;
      }
      case 'skill': {
        v.attack(u.def.role === 'support' || u.def.role === 'ranged' ? 'cast' : 'spin');
        this.acted.add(u.id);
        const aw = u.star >= K.maxStar;
        const tone = TONE[u.def.elem];
        // 기술 이름: 원소 색으로 크게 튀어나온다
        this.text(v.root.x, v.top - 4, e.x ?? '', `#${tone[2].toString(16).padStart(6, '0')}`, font * (aw ? 1.25 : 1.05), 1.8, true);
        this.fx.cast(u.def.elem, v.root.x, v.root.y, v.h, aw);
        this.burst(v.root.x, v.root.y - v.h * 0.4, u.def.elem, v.h * 1.4, 'slash');
        const t = e.b !== undefined ? this.views.get(e.b) : null;
        if (t) {
          this.burst(t.root.x, t.root.y - t.h * 0.5, u.def.elem, t.h * (aw ? 2.8 : 2.2));
          this.fx.strike(u.def.elem, t.root.x, t.root.y - t.h * 0.5, t.root.y, t.h, aw);
        }
        // 유닛마다 다른 기술 그림: 맞는 자리(없으면 쓰는 쪽) 위에 크게
        const at = t ?? v;
        this.fx.skill(u.def.id, at.root.x, at.root.y - at.h * 0.75, at.h, aw, u.side === 0 ? 1 : -1);
        // 그 유닛의 소리 → 그 원소의 소리 → 원작 4원소 소리 (main.ts 의 makeSfx 가 없거나 못 받은 것은 '|' 뒤의 것으로 넘어간다)
        this.hooks.sfx(`sk_${u.def.id}|skill_${u.def.elem}|skill_${FX_ELEM[u.def.elem]}`);
        this.hooks.sfx('x_skill');
        // ★ 이 높을수록 크게 흔들리고, 화면이 아주 짧게 멎는다 (각성은 더 길게 + 떨림)
        this.shake(aw ? 220 : 140, (aw ? 0.011 : 0.006) * (1 + (u.star - 1) * 0.12));
        this.hitstop(aw ? 85 : 60);
        if (aw) buzz(25);
        break;
      }
      case 'hit': {
        // 날아가는 기본 공격에 맞은 것은 발사체가 닿을 때 보여 준다
        const wait = e.b === undefined ? 0 : this.flying.get(e.b) === e.a ? SHOT_MS : this.melee.has(e.b) ? MELEE_MS : 0;
        if (wait) { this.later(wait, () => { const had = this.acted.has(e.b!); this.acted.add(e.b!); this.struck(e, v, u, font); if (!had) this.acted.delete(e.b!); }); }
        else this.struck(e, v, u, font);
        break;
      }
      case 'heal': this.text(v.root.x, v.top + v.h * 0.3, `+${e.n}`, '#7de08a', font, 1.4); this.fx.heal(v.root.x, v.root.y - v.h * 0.5, v.root.y, v.h); break;
      case 'shield': this.fx.shield(v.root.x, v.root.y - v.h * 0.5, v.h); break;
      case 'stun': this.text(v.root.x, v.top, '기절', '#fff3b0', font * 0.8, 1.4); this.fx.stun(v.root.x, v.top, v.h); break;
      case 'die': {
        // 쓰러질 때: 제 편 쪽으로 튕겨 나가고, 원소 빛이 터지며 파편 · 연기가 흩어진다
        const back = u.side === 0 ? -1 : 1;
        v.die(back); v.setBar(null, 0); this.hooks.sfx('monster_die'); this.hooks.sfx('x_kill');
        this.fx.death(u.def.elem, v.root.x, v.root.y - v.h * 0.45, v.h, back);
        this.shake(150 + (u.star - 1) * 20, 0.008 * (1 + (u.star - 1) * 0.2));
        this.hitstop(55);
        this.fell = { v, elem: u.def.elem };
        break;
      }
      case 'rise': v.rise(); this.text(v.root.x, v.top, '부활!', '#7fd4ff', font, 1.6, true); this.fx.uplift(v.root.x, v.root.y, v.h, 0x7fd4ff, 0xffffff); break;
    }
  }
  update(_t: number, ms: number): void {
    if (this.paused) return;
    const dt = Math.min(0.05, ms / 1000);
    // 화면 멈춤 · 결정타의 느린 화면: 유닛과 효과가 그만큼 천천히 움직인다 (전투가 끝난 뒤의 기다림은 제 속도로 센다)
    if (this.slow > 0 && (this.slow -= dt) <= 0) { this.slow = 0; this.tweens.timeScale = 1; this.cameras.main.zoomTo(1, 260, 'Cubic.easeInOut', true); this.cameras.main.pan(this.W / 2, this.H / 2, 260, 'Cubic.easeInOut', true); this.shake(240, 0.012); }
    const halt = this.stop > 0;
    if (halt && (this.stop -= dt) <= 0) { this.stop = 0; this.tweens.timeScale = this.slow > 0 ? SLOW_RATE : 1; }
    const vdt = dt * (halt ? 0.05 : this.slow > 0 ? SLOW_RATE : 1);
    for (const v of this.views.values()) v.step(vdt);
    this.fx.update(vdt);
    const b = this.battle;
    if (this.mode !== 'battle' || !b) return;
    if (halt) return;
    this.ran += dt;
    if (this.endIn >= 0) { this.endIn -= dt; if (this.endIn < 0) { this.endIn = -1; const cmd = b.cmd[0]; this.battle = null; this.hooks.battleEnd(cmd); } return; }
    this.acc += dt * this.speed * K.tps;
    let stepped = false;
    while (this.acc >= 1 && !b.done) {
      this.acc -= 1;
      b.step();
      this.acted.clear(); this.flying.clear(); this.melee.clear();
      for (const e of b.events) this.event(e);
      b.events.length = 0;
      stepped = true;
    }
    if (stepped) this.sync();
    if (b.done) {
      this.cheerWinners(b, 1.3); this.endIn = 1.3;
      // 마지막 유닛이 쓰러져 갈린 라운드: 결정타 (시간이 다 돼 끝난 라운드는 없다)
      const f = this.fell;
      if (f && b.units.some((u) => u.dead && this.views.get(u.id) === f.v)) this.finisher(f.v, f.elem);
    }
    this.fell = null;
  }
}

export function createBoard(parent: HTMLElement, hooks: BoardHooks): BoardApi {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const size = () => ({ w: Math.max(2, Math.round(parent.clientWidth * dpr)), h: Math.max(2, Math.round(parent.clientHeight * dpr)) });
  const first = size();
  const scene = new BoardScene(hooks);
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
  game.events.once('ready', fit);
  return {
    showPrep: (b, fresh) => scene.showPrep(b, fresh),
    playBattle: (p) => scene.playBattle(p),
    setSpeed: (n) => scene.setSpeed(n),
    skip: () => scene.skip(),
    command: () => scene.command(),
    setTower: (on) => scene.setTower(on),
    setField: (name) => scene.setField(name),
    // 장면이 끝내 뜨지 않아도 (그래픽 오류) 판은 시작한다: 그림은 그릴 때 다시 받는다
    prepare: (units, tower, field) => Promise.race([scene.prepare(units, tower, field), new Promise<void>((ok) => window.setTimeout(ok, 10_000))]),
    rest: () => { game.loop.sleep(); },
    wake: () => { game.loop.wake(); fit(); },
    setLocked: (on) => scene.setLocked(on),
    setPaused: (on) => scene.setPaused(on),
    cellBox: (cell) => {
      const b = scene.prepBox(cell);
      const r = game.canvas?.getBoundingClientRect();
      if (!b || !r || !r.width) return null;
      const k = r.width / b.W;
      return { x: r.left + b.x * k, y: r.top + b.y * k, w: b.w * k, h: b.h * k };
    },
  };
}
