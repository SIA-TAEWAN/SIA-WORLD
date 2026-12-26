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
import { ELEM_COLOR, FIELD, FX, FX2, FX_ELEM, RIG_URL, TOWER_BG, lookOf } from './looks';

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
  /** 이 판에 나오는 유닛(두 덱)의 그림을 받아 둔다. 못 받아도 풀린다 */
  prepare(units: string[], tower: boolean): Promise<void>;
  /** 덱 화면에 있는 동안 그리기를 쉰다 · 판에 들어오면 깨운다 */
  rest(): void;
  wake(): void;
  /** 다시 보기: 손을 대지 못하게 한다 (끌기 · 눌러 보기 · 응원) */
  setLocked(on: boolean): void;
  /** 다시 보기: 전투와 움직임을 멈춘다 · 다시 돌린다 */
  setPaused(on: boolean): void;
}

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
  private lunge = 0; private flash = 0; private gone = 0; private rigTint: number | undefined; private rigFlash = 0;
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
  attack(kind: AttackKind): void { if (this.rig) this.rig.attack(kind); else this.lunge = 1; }
  hurt(): void { if (this.rig) { this.rig.hurt(); this.rigFlash = 0.09; } this.flash = 1; }
  setMoving(m: boolean): void { if (this.rig) this.rig.moving = m; }
  /** 라운드를 이긴 쪽: 기쁜 얼굴로 폴짝 (뼈대 기사만) */
  cheer(sec: number): void { if (this.rig) { this.rig.moving = false; this.rig.cheer(sec); } }
  die(): void { this.dead = true; if (this.rig) this.rig.dead = true; }
  rise(): void { this.dead = false; this.gone = 0; if (this.rig) this.rig.dead = false; this.root.setAlpha(1); }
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
    if (this.lunge > 0) { this.lunge = Math.max(0, this.lunge - dt * 4); this.body.x = Math.sin(this.lunge * Math.PI) * this.h * 0.22 * this.facing; }
    if (this.flash > 0) {
      this.flash = Math.max(0, this.flash - dt * 11);
      if (this.img) this.img.setTintFill(0xffffff).setAlpha(1), this.flash === 0 && this.restoreTint();
      this.body.y = -Math.sin(this.flash * Math.PI) * 3;
    }
    if (this.dead) {
      this.gone = Math.min(1, this.gone + dt * 2); this.root.setAlpha(1 - this.gone * 0.85);
      if (this.img) { this.img.setAngle(this.gone * 70 * this.facing); this.img.setScale(this.base * (1 - this.gone * 0.18)); }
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
  private tower = false;
  private acc = 0; private speed = 1; private endIn = -1;
  private drag: { cell: number; view: UnitView; x0: number; y0: number; moved: boolean } | null = null;
  private pending: (() => void)[] = [];
  private live = false;
  /** 그림을 기다리는 그리기 가운데 마지막 것만 한다 */
  private seq = 0;
  /** 지금 떠 있는 조각 수 (×2 배속에서도 넘치지 않게) · 마지막 흔들림 시각 */
  private bits = 0; private shookAt = 0;
  /** 다시 보기: 손을 댈 수 없다 · 멈춰 있다 (그리기만의 상태 — 전투 결과는 바뀌지 않는다) */
  private locked = false; private paused = false;
  constructor(private hooks: BoardHooks) { super('board'); }

  /** 어느 판에나 쓰는 것만 먼저 받는다: 들판 · 공통 효과 · 응원의 빛. 유닛 그림은 판마다 ensure 가 받는다 */
  preload(): void {
    for (const [k, u] of Object.entries(FX2)) this.load.image(`fx2:${k}`, u);
    for (const [k, u] of Object.entries(FIELD)) this.load.image(`field:${k}`, u);
    const cheer = `${FX_ELEM.light}_burst`;
    if (FX[cheer]) this.load.image(`fx:${cheer}`, FX[cheer]);
  }
  /**
   * 이 유닛들의 그림만 받는다 (전에는 첫 화면에서 20종 · 모든 ★ · 모든 효과 약 4.4MB 를 다 받았다).
   * s 를 주지 않으면 그 유닛의 모든 ★ (판 도중에 합쳐서 오르므로 판을 시작할 때는 다 받아 둔다).
   * 이미 받은 것은 건너뛴다: 받을 것이 없으면 null. 못 받은 그림이 있어도 풀린다 (그 자리는 빈 그림).
   */
  private ensure(units: { u: string; s?: number }[], tower = false): Promise<void> | null {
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
    }
    if (tower && TOWER_BG) want.set('field:tower', TOWER_BG);
    const todo = [...want].filter(([k]) => !this.textures.exists(k));
    if (!todo.length) return null;
    return new Promise((ok) => {
      for (const [k, u] of todo) this.load.image(k, u);
      this.load.once(Phaser.Loader.Events.COMPLETE, () => ok());
      if (!this.load.isLoading()) this.load.start();
    });
  }
  /** 판을 시작할 때: 두 덱의 그림 (모든 ★) · 그 원소의 효과 · 탑 배경 */
  prepare(units: string[], tower: boolean): Promise<void> {
    return new Promise((ok) => this.when(() => { const p = this.ensure(units.map((u) => ({ u })), tower); if (p) void p.then(ok); else ok(); }));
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
  private cellAt(px: number, py: number): number {
    const g = this.prepGeo();
    const col = Math.floor(px / g.cw); const row = Math.floor((py - g.top) / g.ch);
    return col < 0 || col > 2 || row < 0 || row > 2 ? -1 : row * 3 + col;
  }
  private layout(now: boolean): void {
    if (!this.live) return;
    const W = this.W; const H = this.H;
    const tw = this.tower && this.textures.exists('field:tower');
    this.far.setTexture(tw ? 'field:tower' : 'field:2_far');
    this.ground.setVisible(!tw);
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
      if (was !== 'prep') this.clearViews();
      for (let c = 0; c < K.cells; c++) {
        const cell = board[c]; const v = this.views.get(c);
        if (v && (!cell || v.unit !== cell.u || v.star !== cell.s)) { v.destroy(); this.views.delete(c); }
        if (cell && !this.views.has(c)) {
          const p = this.prepPos(c);
          const nv = new UnitView(this, cell.u, cell.s, p.h, 1);
          nv.place(p.x, p.y, true);
          this.views.set(c, nv);
          if (fresh.includes(c)) { nv.root.setScale(0.2); this.tweens.add({ targets: nv.root, scale: 1, duration: 260, ease: 'Back.easeOut' }); this.burst(p.x, p.y - p.h / 2, UNIT[cell.u].elem, p.h * 1.3); }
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
  setTower(on: boolean): void { this.tower = on; this.when(() => this.layout(true)); }
  command(): boolean { return !this.locked && this.mode === 'battle' && !!this.battle && this.endIn < 0 && this.battle.command(0); }
  setLocked(on: boolean): void { this.locked = on; }
  setPaused(on: boolean): void { this.paused = on; this.when(() => { this.tweens.paused = on; }); }
  playBattle(play: RoundPreview): void {
    this.when(() => this.after(play.setup.flatMap((x) => x.board.filter((c) => c).map((c) => ({ u: c!.u, s: c!.s }))), () => {
      this.clearViews();
      this.mode = 'battle';
      this.battle = new Battle(play.setup, play.seed, play.cmd);
      this.acc = 0; this.endIn = -1;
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
  private text(x: number, y: number, s: string, color: string, size: number, pop = 0): void {
    const t = this.add.text(x, y, s, { fontFamily: F_UI, fontSize: `${Math.round(size)}px`, color, stroke: '#3a2208', strokeThickness: 4 }).setOrigin(0.5, 1).setDepth(100);
    this.tweens.add({ targets: t, y: y - size * 1.6, alpha: 0, duration: 800, ease: 'Cubic.easeOut', onComplete: () => t.destroy() });
    // 피해 숫자: 크게 튀어나왔다가 제 크기로
    if (pop > 0 && !CALM) { t.setScale(pop); this.tweens.add({ targets: t, scale: 1, duration: 200, ease: 'Back.easeOut' }); }
  }
  /** 작은 흔들림 (그리기만). 겹쳐 울리지 않게 간격을 둔다 */
  private shake(ms: number, amt: number): void {
    if (CALM || this.time.now - this.shookAt < 110) return;
    this.shookAt = this.time.now;
    this.cameras.main.shake(ms, amt);
  }
  /** 튀는 조각 n 개 */
  private sparks(x: number, y: number, color: number, n: number, reach: number): void {
    if (CALM) return;
    for (let i = 0; i < n && this.bits < 70; i++) {
      const a = Math.random() * Math.PI * 2; const d = reach * (0.45 + Math.random() * 0.55);
      const r = Math.max(2, reach * (0.05 + Math.random() * 0.05));
      const c = this.add.circle(x, y, r, i % 3 === 0 ? 0xffffff : color).setDepth(95).setBlendMode(Phaser.BlendModes.ADD);
      this.bits++;
      this.tweens.add({ targets: c, x: x + Math.cos(a) * d, y: y + Math.sin(a) * d * 0.8, scale: 0.2, alpha: 0, duration: 240 + Math.random() * 160, ease: 'Cubic.easeOut', onComplete: () => { c.destroy(); this.bits--; } });
    }
  }
  /** 퍼지는 고리 */
  private ring(x: number, y: number, color: number, size: number, ms = 300): void {
    if (CALM || !this.textures.exists('fx2:ring')) return;
    const im = this.add.image(x, y, 'fx2:ring').setTint(color).setDepth(88).setBlendMode(Phaser.BlendModes.ADD);
    im.setScale((size * 0.25) / im.height);
    this.tweens.add({ targets: im, scale: size / im.height, alpha: 0, duration: ms, ease: 'Cubic.easeOut', onComplete: () => im.destroy() });
  }
  private burst(x: number, y: number, elem: Elem, size: number, kind = 'burst'): void {
    const key = `fx:${FX_ELEM[elem]}_${kind}`;
    if (!this.textures.exists(key)) return;
    const im = this.add.image(x, y, key).setDepth(90).setBlendMode(Phaser.BlendModes.ADD);
    if (FX_ELEM[elem] !== elem) im.setTint(ELEM_COLOR[elem]);
    im.setScale((size * 0.5) / im.height);
    this.tweens.add({ targets: im, scale: size / im.height, alpha: 0, duration: 380, onComplete: () => im.destroy() });
  }
  private event(e: Ev): void {
    const b = this.battle!;
    if (e.k === 'cmd') { // 지휘(응원): 그 편 모두에게 빛
      for (const u of b.units) if (u.side === e.a && !u.dead) {
        const v = this.views.get(u.id);
        if (!v) continue;
        this.text(v.root.x, v.top, '응원!', e.a === 0 ? '#ffe36b' : '#ff9a9a', Math.max(12, v.h * 0.24));
        this.burst(v.root.x, v.root.y - v.h * 0.4, 'light', v.h * 1.6);
        v.cheer(0.6);
      }
      this.hooks.sfx('levelup');
      // 화면이 번쩍이고 큰 글자가 지나간다
      const mine = e.a === 0;
      this.cameras.main.flash(260, 255, mine ? 236 : 150, mine ? 150 : 150);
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
        const t = e.b !== undefined ? this.views.get(e.b) : null;
        if (t && ROLE[u.def.role].ranged) {
          const col = ELEM_COLOR[u.def.elem];
          const x0 = v.root.x; const y0 = v.root.y - v.h * 0.5; const x1 = t.root.x; const y1 = t.root.y - t.h * 0.5;
          const r = Math.max(3, v.h * 0.08);
          const dot = this.add.circle(x0, y0, r, 0xffffff).setStrokeStyle(Math.max(2, r * 0.7), col).setDepth(80);
          // 꼬리: 날아가는 쪽으로 길게 늘어난 빛
          const tail = this.add.rectangle(x0, y0, r * 7, r * 1.3, col, 0.75).setOrigin(1, 0.5).setDepth(79).setBlendMode(Phaser.BlendModes.ADD).setRotation(Math.atan2(y1 - y0, x1 - x0)).setScale(0.2, 1);
          this.tweens.add({ targets: tail, scaleX: 1, duration: 70 });
          this.tweens.add({ targets: [dot, tail], x: x1, y: y1, duration: 140, onComplete: () => { dot.destroy(); tail.destroy(); this.sparks(x1, y1, col, 4, t.h * 0.4); this.ring(x1, y1, col, t.h * 0.7, 200); } });
        }
        this.hooks.sfx(ROLE[u.def.role].ranged ? 'swing' : 'hit');
        break;
      }
      case 'skill': {
        v.attack(u.def.role === 'support' || u.def.role === 'ranged' ? 'cast' : 'spin');
        this.text(v.root.x, v.top - 4, e.x ?? '', '#ffe9a3', font * 0.9);
        const t = e.b !== undefined ? this.views.get(e.b) : null;
        if (t) this.burst(t.root.x, t.root.y - t.h * 0.5, u.def.elem, t.h * 2.2);
        this.burst(v.root.x, v.root.y - v.h * 0.4, u.def.elem, v.h * 1.4, 'slash');
        this.hooks.sfx(`skill_${FX_ELEM[u.def.elem]}`);
        if (u.star >= K.maxStar) this.cameras.main.shake(160, 0.006);
        break;
      }
      case 'hit': {
        v.hurt();
        // 큰 한 방 (체력의 1/5 이상): 숫자가 더 크게 튀고 화면이 살짝 흔들린다
        const heavy = (e.n ?? 0) >= u.maxHp * 0.2;
        const size = (e.x === 'up' ? font * 1.15 : font) * (heavy ? 1.3 : 1);
        this.text(v.root.x + (Math.random() - 0.5) * v.h * 0.5, v.top + v.h * 0.3, String(e.n), e.x === 'up' ? '#ffb23d' : e.x === 'down' ? '#b9b6d6' : '#ffffff', size, heavy ? 1.9 : 1.45);
        const hx = v.root.x; const hy = v.root.y - v.h * 0.5;
        this.sparks(hx, hy, e.x === 'up' ? 0xffb23d : 0xfff3c4, heavy ? 6 : 3, v.h * (heavy ? 0.6 : 0.4));
        if (heavy) { this.ring(hx, hy, 0xffffff, v.h * 1.1, 220); this.shake(90, 0.004); }
        break;
      }
      case 'heal': this.text(v.root.x, v.top + v.h * 0.3, `+${e.n}`, '#7de08a', font); break;
      case 'shield': {
        const ring = this.add.image(v.root.x, v.root.y - v.h * 0.5, 'fx2:ring').setTint(0x9fe6ff).setDepth(85).setBlendMode(Phaser.BlendModes.ADD);
        ring.setScale((v.h * 0.6) / ring.height);
        this.tweens.add({ targets: ring, scale: (v.h * 1.5) / ring.height, alpha: 0, duration: 420, onComplete: () => ring.destroy() });
        break;
      }
      case 'stun': this.text(v.root.x, v.top, '기절', '#fff3b0', font * 0.8); break;
      case 'die': {
        v.die(); v.setBar(null, 0); this.hooks.sfx('monster_die');
        // 쓰러질 때: 원소 빛이 터지고 조각이 흩어진다
        const col = ELEM_COLOR[u.def.elem]; const dx = v.root.x; const dy = v.root.y - v.h * 0.45;
        if (!CALM) this.burst(dx, dy, u.def.elem, v.h * 1.7);
        this.ring(dx, dy, col, v.h * 1.6, 360);
        this.sparks(dx, dy, col, 9, v.h * 0.8);
        this.shake(130, 0.006);
        break;
      }
      case 'rise': v.rise(); this.text(v.root.x, v.top, '부활!', '#7fd4ff', font); break;
    }
  }
  update(_t: number, ms: number): void {
    if (this.paused) return;
    const dt = Math.min(0.05, ms / 1000);
    for (const v of this.views.values()) v.step(dt);
    const b = this.battle;
    if (this.mode !== 'battle' || !b) return;
    if (this.endIn >= 0) { this.endIn -= dt; if (this.endIn < 0) { this.endIn = -1; const cmd = b.cmd[0]; this.battle = null; this.hooks.battleEnd(cmd); } return; }
    this.acc += dt * this.speed * K.tps;
    let stepped = false;
    while (this.acc >= 1 && !b.done) {
      this.acc -= 1;
      b.step();
      for (const e of b.events) this.event(e);
      b.events.length = 0;
      stepped = true;
    }
    if (stepped) this.sync();
    if (b.done) { this.cheerWinners(b, 1.3); this.endIn = 1.3; }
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
    // 장면이 끝내 뜨지 않아도 (그래픽 오류) 판은 시작한다: 그림은 그릴 때 다시 받는다
    prepare: (units, tower) => Promise.race([scene.prepare(units, tower), new Promise<void>((ok) => window.setTimeout(ok, 10_000))]),
    rest: () => { game.loop.sleep(); },
    wake: () => { game.loop.wake(); fit(); },
    setLocked: (on) => scene.setLocked(on),
    setPaused: (on) => scene.setPaused(on),
  };
}
