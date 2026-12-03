/**
 * 판 그리기: 엔진 상태(run.s)만 읽어서 그린다 (규칙은 엔진에). 고정 60틱 돌리기는 Run 이, 입력은 main 이 준다.
 *
 *  - 배경: 지역 그림(1920×960)을 0.5배로 위로 올려 그리고, 아래를 바닥색으로 이어 그려 걷는 폭 156px (PRD 「걷는 폭」).
 *    TileSprite 는 쓰지 않는다 (아이폰 메모리) — 같은 그림 세 장(가운데는 좌우 뒤집어 이음매가 안 보이게)을 옮긴다.
 *    좁은 구간(depth)은 뒤쪽에 벽, 어두운 구간(dark)은 배경 · 바닥만 어둡게, 승강 구간은 흐르는 벽 + 발판, 숨은 방은 따로 그린 동굴 방.
 *  - 사람 · 요괴 · 소품 · 떨어진 것 · 석상: 발 y 로 앞뒤 순서. 높이 z 는 위로 올려 그리고 그림자는 땅에.
 *  - 장치: 황소 줄 경고 · 황소, 기름 불길 · 타는 건초, 불 뿜기, 발판(석상이 올라가면 빛남), 절벽 턱 힌트.
 *  - 효과: 베기 궤적 · 불꽃 · 숫자 · 주문 연출 (fx.ts · spellFx.ts).
 */
import Phaser from 'phaser';
import {
  BOSSES, BOULDER, CLASSES, COMBAT, DEPTH_PX, ENEMIES, FLOOR_TOP, GIMMICK, P, PERKS, PROP_BODY, RING_KINDS, RING_NAMES, SPELL, VIEW_W,
  bossStart, chapterOf, platesOf, sectionStart, statuePos, type Enemy, type GameEvent, type GameState, type Hero,
} from '../rules.ts';
import {
  ART_FIT, BULL_KEY, ENEMY_LOOK, PROP_LOOK, SHEETS, SHOT_KEYS, STATUE_LOOK, animOf, bgKey, dropTexKey, heroKey, loadRegionBg, regionLook,
  REGION_LOOK, type HeroSheet,
} from '../assets.ts';
import { Fx } from './fx.ts';
import { SPELL_LOOK, playSpell } from './spellFx.ts';
import { itemInfo, spellOf } from '../ui/icons.ts';
import { hiDpi } from '../ui/dpr.ts';
import type { Run, Inputs } from '../game/run.ts';

const W = 960, H = 540;
const BG_SCALE = 0.5;
/** 그림 층 */
const D_BG = 0, D_FLOOR = 1, D_STAGE = 2, D_WORLD = 100, D_FX = 2000, D_DIM = 3000, D_TOP = 3100;

export interface PlayOpts {
  input: () => Inputs;
  sfx: (name: string, o?: { rate?: number; volume?: number }) => void;
  event: (e: GameEvent, s: GameState) => void;
  frame: () => void;
  /** 이 기기 사람 (둘이 하기 손님 = 1): 숨은 방 화면은 이 사람 기준 */
  me?: number;
}

type Spr = Phaser.GameObjects.Image | Phaser.GameObjects.Sprite;

export class PlayScene extends Phaser.Scene {
  run: Run | null = null;
  private opts: PlayOpts | null = null;
  private fx!: Fx;
  private bgImgs: Phaser.GameObjects.Image[] = [];
  private bgId = '';
  private floor!: Phaser.GameObjects.Graphics;
  private stage!: Phaser.GameObjects.Graphics;
  private overlay!: Phaser.GameObjects.Graphics;
  private dim!: Phaser.GameObjects.Rectangle;
  private trans!: Phaser.GameObjects.Rectangle;
  private transText!: Phaser.GameObjects.Text;
  private transA = 0;
  private spellText!: Phaser.GameObjects.Text;
  private sprites = new Map<string, Spr>();
  private shadows = new Map<string, Phaser.GameObjects.Image>();
  private labels = new Map<string, Phaser.GameObjects.Text>();
  private seen = new Set<string>();
  private lastX = new Map<number, number>();
  private moving = new Map<number, number>();
  private statueAt = new Map<number, { x: number; y: number }>();
  private roomView = false;

  constructor() { super('play'); }

  create() {
    hiDpi(this);
    this.cameras.main.setBackgroundColor('#2b2350');
    this.floor = this.add.graphics().setDepth(D_FLOOR);
    this.stage = this.add.graphics().setDepth(D_STAGE);
    this.overlay = this.add.graphics().setDepth(D_FX - 1);
    this.dim = this.add.rectangle(W / 2, H / 2, W, H, 0x0a0618, 0.62).setDepth(D_DIM).setVisible(false);
    this.trans = this.add.rectangle(W / 2, H / 2, W, H, 0x000000, 1).setDepth(D_TOP + 20).setAlpha(0);
    this.transText = this.add.text(W / 2, H / 2, '', { fontFamily: 'Jua, sans-serif', fontSize: '40px', color: '#ffffff', stroke: '#2a1a10', strokeThickness: 8 }).setOrigin(0.5).setDepth(D_TOP + 21).setAlpha(0);
    this.spellText = this.add.text(W / 2, 215, '', { fontFamily: 'Jua, sans-serif', fontSize: '44px', color: '#ffe066', stroke: '#2a1a10', strokeThickness: 8 }).setOrigin(0.5).setDepth(D_TOP + 10).setVisible(false);
    this.fx = new Fx(this, D_FX);
    this.sprites.clear(); this.shadows.clear(); this.labels.clear(); this.statueAt.clear(); this.bgImgs = []; this.bgId = '';
  }

  begin(run: Run, opts: PlayOpts) {
    this.run = run;
    this.opts = opts;
    this.fx.clear();
    for (const o of this.sprites.values()) o.destroy();
    for (const o of this.shadows.values()) o.destroy();
    for (const o of this.labels.values()) o.destroy();
    this.sprites.clear(); this.shadows.clear(); this.labels.clear(); this.statueAt.clear();
    run.onTick = (events) => { for (const e of events) this.onEvent(e); };
    this.setBg(chapterOf(run.s).bg);
  }

  update(_t: number, delta: number) {
    const run = this.run;
    if (!run || !this.opts) return;
    run.update(delta, this.opts.input);
    this.draw();
    this.fx.update();
    this.opts.frame();
  }

  // ---------------- 배경 ----------------

  private setBg(id: string) {
    if (this.bgId === id) return;
    this.bgId = id;
    for (const o of this.bgImgs) o.destroy();
    this.bgImgs = [];
    const make = () => {
      if (this.bgId !== id || !this.scene.isActive()) return;
      for (const o of this.bgImgs) o.destroy();
      this.bgImgs = [];
      if (!this.textures.exists(bgKey(id))) return;
      const look = regionLook(id);
      const n = this.run?.s.bossRoom ? 1 : 3;
      for (let i = 0; i < n; i++) {
        const img = this.add.image(0, 0, bgKey(id)).setOrigin(0, 0).setScale(BG_SCALE).setDepth(D_BG);
        if (i === 1) img.setFlipX(true);
        img.y = FLOOR_TOP - look.groundAt * img.height * BG_SCALE;
        this.bgImgs.push(img);
      }
    };
    // 지금 장의 길 · 보스방 배경만 남긴다
    const ch = this.run ? chapterOf(this.run.s) : null;
    const keep = ch ? [ch.bg, ch.bossBg].filter((k) => k !== id && REGION_LOOK[k]) : [];
    loadRegionBg(this, id, () => make(), keep);
  }

  private drawBg(s: GameState, camPx: number) {
    const ch = chapterOf(s);
    const id = s.bossRoom ? ch.bossBg : ch.bg;
    this.setBg(REGION_LOOK[id] ? id : ch.bg);
    const look = regionLook(this.bgId);
    const iw = 1920 * BG_SCALE;
    for (const o of this.bgImgs) o.setVisible(true);
    if (this.bgImgs.length === 3) {
      const off = ((camPx % (iw * 2)) + iw * 2) % (iw * 2);
      this.bgImgs[0].x = -off;
      this.bgImgs[1].x = iw - off;
      this.bgImgs[2].x = iw * 2 - off;
    } else if (this.bgImgs.length === 1) this.bgImgs[0].x = 0;
    // 이어 그리는 바닥 (그림 아래) + 옅은 가로 무늬 (줄 느낌)
    const g = this.floor;
    g.clear();
    const imgBottom = this.bgImgs[0] ? this.bgImgs[0].y + this.bgImgs[0].height * BG_SCALE : FLOOR_TOP;
    if (!this.bgImgs.length) { g.fillStyle(0x4a6aa8, 1); g.fillRect(0, 0, W, FLOOR_TOP - 80); g.fillStyle(look.floor2, 1); g.fillRect(0, FLOOR_TOP - 80, W, 80); }
    g.fillStyle(look.floor, 1);
    g.fillRect(0, imgBottom - 1, W, H - imgBottom + 1);
    g.fillStyle(look.floor2, 0.5);
    for (let k = 0; k < 4; k++) g.fillRect(0, imgBottom + 10 + k * 16, W, 3);
    g.fillStyle(0x000000, 0.06);
    const step = 140;
    const o = ((camPx % step) + step) % step;
    for (let x = -o; x < W + step; x += step) {
      g.fillEllipse(x + 30, FLOOR_TOP + 40, 40, 6);
      g.fillEllipse(x + 100, FLOOR_TOP + 100, 52, 7);
      g.fillEllipse(x + 60, FLOOR_TOP + 140, 46, 6);
    }
    // 걷는 띠 아래 가장자리
    g.fillStyle(0x000000, 0.12);
    g.fillRect(0, FLOOR_TOP + DEPTH_PX + 6, W, H - FLOOR_TOP - DEPTH_PX - 6);
  }

  /** 구간 모양: 좁은 구간 뒤쪽 벽 · 어두움 · 승강 구간 · 절벽 턱 */
  private drawSections(s: GameState, camPx: number, tick: number) {
    const ch = chapterOf(s);
    const g = this.stage;
    const spans: { x0: number; x1: number; depth: number; dark: number; lift: boolean; dir: 'up' | 'down' }[] = [];
    ch.sections.forEach((sec, i) => {
      const x0 = sectionStart(ch, i) / P - camPx, x1 = x0 + sec.length;
      if (x1 < -10 || x0 > W + 10) return;
      spans.push({ x0, x1, depth: sec.depth ?? DEPTH_PX, dark: sec.dark ?? 0, lift: sec.kind === 'lift', dir: sec.dir ?? 'up' });
    });
    { const x0 = bossStart(ch) / P - camPx; if (x0 < W) spans.push({ x0, x1: x0 + 4000, depth: ch.bossDepth ?? DEPTH_PX, dark: 0, lift: false, dir: 'up' }); }
    for (const sp of spans) {
      const a = Math.max(0, sp.x0), b = Math.min(W, sp.x1);
      if (b <= a) continue;
      if (sp.dark > 0) { g.fillStyle(0x0a0618, Math.min(0.8, sp.dark / 100 * 0.85)); g.fillRect(a, 0, b - a, H); }
      if (sp.lift) this.drawLift(s, a, b, sp.dir, tick);
      if (sp.depth < DEPTH_PX) {
        // 뒤쪽 막힌 곳: 판자벽
        const wh = DEPTH_PX - sp.depth;
        g.fillStyle(0x6b4a2e, 1); g.fillRect(a, FLOOR_TOP - 40, b - a, wh + 40);
        g.fillStyle(0x553a22, 1);
        const o = ((camPx % 46) + 46) % 46;
        for (let x = a - o; x < b; x += 46) g.fillRect(Math.max(a, x), FLOOR_TOP - 40, 4, wh + 40);
        g.fillStyle(0x2a1a10, 0.5); g.fillRect(a, FLOOR_TOP + wh - 6, b - a, 6);
        g.fillStyle(0x000000, 0.18); g.fillRect(a, FLOOR_TOP + wh, b - a, 10);
      }
    }
    // 절벽 턱 (승강 구간 도중): 오른쪽 끝에 바위 턱 + 보랏빛 굴 입구
    const L = s.lift;
    if (L && L.ledge > 0) {
      const k = 1 - L.ledge / GIMMICK.ledgeLen;
      const sec = ch.sections[s.section];
      const down = sec?.dir !== 'up';
      const y = down ? H + 40 - k * (H + 120) : -80 + k * (H + 120);
      g.fillStyle(0x4a3a5a, 1); g.fillRoundedRect(W - 70, y - 40, 120, 80, 14);
      g.fillStyle(0xb388ff, 0.35 + 0.2 * Math.sin(tick / 4)); g.fillEllipse(W - 20, y - 70, 70, 90);
      g.fillStyle(0x2a1040, 0.9); g.fillEllipse(W - 16, y - 66, 44, 64);
      const blink = Math.floor(tick / 12) % 2 === 0;
      this.label('ledge', W - 70, FLOOR_TOP - 60, '→ 점프!', '#e8d8ff', 30, blink ? 1 : 0.5);
    }
  }

  /** 승강 구간: 흐르는 벽 줄무늬 + 나무 발판 + 난간 */
  private drawLift(s: GameState, a: number, b: number, dir: 'up' | 'down', tick: number) {
    const g = this.stage;
    const moving = !!s.lift && !s.lift.arrived;
    const t = s.lift ? s.lift.t : 0;
    const v = moving ? (dir === 'up' ? 1 : -1) : 0;
    g.fillStyle(0x2a2238, 0.7); g.fillRect(a, 0, b - a, FLOOR_TOP);
    const gap = 70;
    const off = (((t * 4 * v) % gap) + gap) % gap;
    g.fillStyle(0x4a3e5e, 0.9);
    for (let y = -gap + off; y < FLOOR_TOP; y += gap) g.fillRect(a, y, b - a, 10);
    g.fillStyle(0x6a5a80, 0.5);
    for (let y = -gap + off + 30; y < FLOOR_TOP; y += gap) for (let x = a + ((y * 7) % 90); x < b; x += 180) g.fillEllipse(x, y, 40, 14);
    // 발판
    g.fillStyle(0x8a5a3a, 1); g.fillRect(a, FLOOR_TOP - 8, b - a, DEPTH_PX + 20);
    g.fillStyle(0x6b4a2e, 1);
    for (let y = FLOOR_TOP; y < FLOOR_TOP + DEPTH_PX + 10; y += 26) g.fillRect(a, y, b - a, 3);
    g.fillStyle(0x2a1a10, 1); g.fillRect(a, FLOOR_TOP - 10, b - a, 5); g.fillRect(a, FLOOR_TOP + DEPTH_PX + 10, b - a, 6);
    // 앞 난간 기둥
    for (let x = a + 20; x < b; x += 120) { g.fillStyle(0x5a3a22, 1); g.fillRect(x, FLOOR_TOP + DEPTH_PX - 6, 8, 22); }
    if (moving && Math.floor(tick) % 6 === 0) this.fx.dust(a + Math.random() * (b - a), dir === 'up' ? FLOOR_TOP + DEPTH_PX + 14 : FLOOR_TOP - 6, 1);
  }

  /** 숨은 방 (작은 고정 화면): 동굴 벽 + 보랏빛, 오른쪽 끝이 나가는 곳 */
  private drawRoomBack(tick: number) {
    for (const o of this.bgImgs) o.setVisible(false);
    const g = this.floor;
    g.clear();
    g.fillStyle(0x1a1028, 1); g.fillRect(0, 0, W, H);
    g.fillStyle(0x2e1f44, 1);
    for (let i = 0; i < 7; i++) g.fillEllipse(70 + i * 140, FLOOR_TOP - 120 + (i % 2) * 30, 220, 300);
    g.fillStyle(0xb388ff, 0.12 + 0.05 * Math.sin(tick / 10)); g.fillEllipse(W / 2, FLOOR_TOP - 60, 700, 260);
    g.fillStyle(0x3a2a4a, 1); g.fillRect(0, FLOOR_TOP - 6, W, H - FLOOR_TOP + 6);
    g.fillStyle(0x2a1d38, 1); for (let k = 0; k < 4; k++) g.fillRect(0, FLOOR_TOP + 14 + k * 34, W, 3);
    // 나가는 곳
    g.fillStyle(0x0a0614, 1); g.fillEllipse(W - 30, FLOOR_TOP + 40, 70, 180);
    this.label('roomExit', W - 70, FLOOR_TOP - 40, '나가기 →', '#e8d8ff', 22, 0.6 + 0.4 * Math.sin(tick / 8));
    this.label('roomName', W / 2, 90, '🕳️ 숨은 방', '#e8d8ff', 30, 1);
  }

  // ---------------- 그리기 도우미 ----------------

  private sprite(key: string, tex: string, sheet = false): Spr {
    let o = this.sprites.get(key);
    if (!o) {
      o = sheet ? this.add.sprite(0, 0, tex) : this.add.image(0, 0, tex);
      this.sprites.set(key, o);
    }
    if (!sheet && o.texture.key !== tex) o.setTexture(tex);
    this.seen.add(key);
    return o;
  }
  private shadow(key: string, x: number, y: number, w: number, alpha = 1) {
    let o = this.shadows.get(key);
    if (!o) { o = this.add.image(0, 0, 'shadow').setDepth(D_WORLD - 1); this.shadows.set(key, o); }
    o.setPosition(x, y).setScale(w / 64, Math.max(0.4, w / 64 * 0.9)).setAlpha(alpha).setVisible(true);
    this.seen.add(`sh:${key}`);
  }
  private label(key: string, x: number, y: number, text: string, color = '#ffffff', size = 22, alpha = 1, depth = D_TOP) {
    let t = this.labels.get(key);
    if (!t) {
      t = this.add.text(0, 0, '', { fontFamily: 'Jua, sans-serif', fontSize: `${size}px`, color, stroke: '#2a1a10', strokeThickness: 5 }).setOrigin(0.5).setDepth(depth);
      this.labels.set(key, t);
    }
    if (t.text !== text) t.setText(text);
    t.setPosition(x, y).setAlpha(alpha).setColor(color);
    this.seen.add(`lb:${key}`);
  }
  private sparkle(x: number, y: number, tick: number, color = 0xffffff, r = 10) {
    const k = 0.6 + 0.4 * Math.sin(tick / 5 + x);
    const g = this.overlay;
    g.fillStyle(color, k);
    const R = r * k;
    g.fillTriangle(x, y - R * 1.6, x + R * 0.35, y, x - R * 0.35, y);
    g.fillTriangle(x, y + R * 1.6, x + R * 0.35, y, x - R * 0.35, y);
    g.fillTriangle(x - R * 1.6, y, x, y - R * 0.35, x, y + R * 0.35);
    g.fillTriangle(x + R * 1.6, y, x, y - R * 0.35, x, y + R * 0.35);
  }

  // ---------------- 그리기 ----------------

  private draw() {
    const run = this.run!;
    const s = run.s;
    this.seen.clear();
    this.overlay.clear();
    this.overlay.setDepth(D_FX - 1);
    this.stage.clear();
    const tick = s.tick + run.alpha;
    const me = s.players[this.opts?.me ?? 0] ?? s.players[0];
    this.roomView = me.where === 'room';
    const cam = this.roomView ? 0 : run.lerp('cam', s.camX, 0, 0).x;
    const camPx = cam / P;
    const sx = (x: number) => x / P - camPx;
    const sy = (y: number) => FLOOR_TOP + y / P;
    const thief = s.players.some((p) => p.cls === 'thief' && p.mode !== 'gone');

    if (this.roomView) {
      this.drawRoomBack(tick);
      for (const d of s.drops) if (d.room === 1) this.drawDrop(d, run, sx, sy, tick);
      for (const h of s.players) if (h.where === 'room' && h.mode !== 'gone') this.drawHero(h, s, run, sx, sy, tick);
    } else {
      this.drawBg(s, camPx);
      this.drawSections(s, camPx, tick);
      this.drawPlates(s, sx, sy, tick);
      this.drawGroundHazards(s, sx, sy, tick);
      for (const pr of s.props) this.drawProp(pr, s, sx, sy, tick, thief);
      for (const st of s.statues) this.drawStatue(st, s, sx, sy);
      for (const d of s.drops) if (d.room !== 1) this.drawDrop(d, run, sx, sy, tick);
      for (const e of s.enemies) this.drawEnemy(e, s, run, sx, sy, tick);
      for (const h of s.players) if (h.where === 'main' && h.mode !== 'gone') this.drawHero(h, s, run, sx, sy, tick);
      for (const o of s.shots) this.drawShot(o, run, sx, sy, tick);
      this.drawHazards(s, sx, sy, tick);
      this.drawBossWarn(s, sx, sy, tick);
      if (me.where === 'wait' && me.mode === 'play') this.label('wait', W / 2, 200, '승강대가 도착하기를 기다려요…', '#e8d8ff', 26, 0.7 + 0.3 * Math.sin(tick / 10));
    }
    this.drawFreeze(s, sx, sy, tick);
    this.drawTransition(s);
    // 안 쓰인 것 치우기
    for (const [k, o] of this.sprites) if (!this.seen.has(k)) { o.destroy(); this.sprites.delete(k); }
    for (const [k, o] of this.shadows) if (!this.seen.has(`sh:${k}`)) { o.destroy(); this.shadows.delete(k); }
    for (const [k, o] of this.labels) if (!this.seen.has(`lb:${k}`)) { o.destroy(); this.labels.delete(k); }
  }

  /** 층 넘어가기 · 보스방 문: 화면이 어두워졌다 밝아짐 */
  private drawTransition(s: GameState) {
    let want = 0, text = '';
    if (s.phase === 'stairs') { want = Math.sin(Math.PI * Math.min(1, s.phaseT / GIMMICK.stairsLen)); text = chapterOf(s).sections[s.section]?.exit === 'stairsDown' ? '⬇ 아래층으로' : '⬆ 위층으로'; }
    else if (s.phase === 'door') { want = Math.min(1, s.phaseT / 40); text = '보스의 방'; }
    this.transA = want > this.transA ? want : Math.max(want, this.transA - 0.05);
    this.trans.setAlpha(this.transA);
    if (text) this.transText.setText(text);
    this.transText.setAlpha(this.transA > 0.5 ? (this.transA - 0.5) * 2 : 0);
  }

  // ---------------- 사람 ----------------

  private heroFrame(h: Hero, sheet: HeroSheet, tick: number): number {
    const c = CLASSES[h.cls];
    let name = 'idle';
    let prog = 0;
    let loop = false;
    const t = h.actT;
    const air = h.z > 0;
    switch (h.act) {
      case 'atk': name = `atk${h.combo + 1}`; prog = t / c.combo[Math.max(0, h.combo)].len; break;
      case 'upper': name = 'upper'; prog = t / c.upper.len; break;
      case 'jatk': name = 'jumpAtk'; prog = Math.min(1, t / 20); break;
      case 'downAtk': name = 'downAtk'; prog = 0; break;
      case 'land': name = 'downAtk'; prog = 0.99; break;
      case 'dash': name = 'dash'; loop = true; break;
      case 'tele': name = 'blink'; prog = 0; break;
      case 'dashAtk': name = 'dashAtk'; prog = t / c.dashAtk.len; break;
      case 'slide': name = 'slide'; prog = t / c.slide.len; break;
      case 'mega': name = 'mega'; prog = t / c.mega.len; break;
      case 'guard': case 'guardEnd': name = 'guard'; break;
      case 'shoot': { const sp = c.special; name = 'special'; prog = sp.kind === 'shot' ? Math.min(0.99, t / sp.len) : 0; break; }
      case 'turn': { const sp = c.special; name = h.cls === 'cleric' ? 'special' : 'pray'; prog = sp.kind === 'turn' ? Math.min(0.99, t / sp.len) : 0; break; }
      case 'pick': name = 'lockpick'; loop = true; break;
      case 'throw': name = 'throw'; prog = t / 20; break;
      case 'drink': name = 'potion'; prog = t / 30; break;
      case 'cast': name = 'cast'; prog = Math.min(0.99, t / SPELL.windup); break;
      case 'castEnd': name = h.cls === 'mage' ? 'bigCast' : h.cls === 'cleric' ? 'pray' : h.cls === 'elf' ? 'heal' : 'cast'; prog = 0.99; break;
      case 'hurt': case 'grabbed': case 'frozen': name = 'hurt'; prog = h.act === 'hurt' ? t / COMBAT.heroStun : 0.5; break;
      case 'down': name = 'down'; prog = t < 16 ? 0 : 0.99; break;
      case 'getup': name = 'getup'; prog = t / COMBAT.getupLen; break;
      case 'dead': name = 'dead'; prog = 0; break;
      case 'win': name = 'win'; prog = Math.min(0.99, t / 60); break;
      default:
        if (air) { name = 'jump'; prog = h.vz > 40 ? 0.3 : h.vz > -40 ? 0.55 : 0.8; }
        else if ((this.moving.get(h.idx) ?? 0) > 0) { name = 'walk'; loop = true; }
        else { name = 'idle'; loop = true; }
    }
    const a = animOf(sheet, name);
    let i: number;
    if (loop) i = Math.floor(tick / (name === 'idle' ? 15 : name === 'dash' ? 5 : 8)) % a.count;
    else i = Math.min(a.count - 1, Math.max(0, Math.floor(prog * a.count)));
    return a.start + i;
  }

  private drawHero(h: Hero, s: GameState, run: Run, sx: (x: number) => number, sy: (y: number) => number, tick: number) {
    const key = `p${h.idx}`;
    const p = run.lerp(key, h.x, h.y, h.z);
    const last = this.lastX.get(h.idx);
    if (last !== undefined && last !== h.x) this.moving.set(h.idx, 4);
    else this.moving.set(h.idx, Math.max(0, (this.moving.get(h.idx) ?? 0) - 1));
    this.lastX.set(h.idx, h.x);
    const prevY = run.prev.get(key);
    if (prevY && prevY.y !== h.y) this.moving.set(h.idx, 4);
    const sheet = SHEETS[h.cls] as HeroSheet;
    const o = this.sprite(key, heroKey(h.cls), true) as Phaser.GameObjects.Sprite;
    const frame = sheet.fallback ? 0 : this.heroFrame(h, sheet, tick);
    o.setFrame(frame);
    const flip = h.dir < 0;
    o.setFlipX(flip).setOrigin(flip ? 1 - sheet.cx / sheet.fw : sheet.cx / sheet.fw, sheet.foot / sheet.fh);
    const x = sx(p.x), ground = sy(p.y);
    let y = ground - p.z / P;
    let rot = 0, dx = 0;
    if (h.act === 'grabbed') { y -= 36; dx = Math.sin(tick * 1.7) * 4; rot = (flip ? 1 : -1) * 0.25; }
    if (sheet.fallback) {
      if (h.act === 'down' || h.act === 'dead') rot = flip ? 1.4 : -1.4;
      if (h.act === 'atk' || h.act === 'dashAtk') rot = (flip ? -1 : 1) * 0.15;
      if (h.act === 'none' && (this.moving.get(h.idx) ?? 0) > 0) y += Math.abs(Math.sin(tick / 4)) * -4;
    }
    o.setPosition(x + dx, y).setRotation(rot).setDepth(D_WORLD + ground + 0.5);
    // 무적 깜빡임 · 순간 이동 · 투명 망토
    let alpha = 1;
    if (h.inv > 0 && h.act !== 'tele' && h.act !== 'mega' && Math.floor(tick / 3) % 2 === 0) alpha = h.inv > 150 ? 0.3 : 0.45;
    if (h.act === 'tele') alpha = h.actT < 6 ? 1 - h.actT / 6 : Math.min(1, (h.actT - 6) / 6);
    if (h.mode === 'dead') alpha = 0.85;
    o.setAlpha(alpha);
    let tint = 0xffffff;
    if (h.act === 'hurt' && h.actT < 6) tint = 0xff8080;
    if (h.act === 'guard' && h.guard >= 9) tint = 0xc8e4ff;
    if (h.act === 'frozen') tint = 0x9fe8ff;
    o.setTint(tint);
    this.shadow(key, x, ground, 56, h.mode === 'play' ? 1 : 0.5);
    if (h.act === 'tele' && h.actT === 1) this.fx.burst(x, y - 70, [0xb388ff, 0xffffff], 14, 4, 6);
    if (h.act === 'tele' && h.actT === 7) this.fx.burst(x, y - 70, [0xb388ff, 0xffffff], 14, 4, 6);
    if ((h.act === 'dash' || h.act === 'slide') && Math.floor(tick) % 4 === 0) this.fx.dust(x - h.dir * 20, ground);
    this.drawSwing(h, x, y, tick);
    const g = this.overlay;
    if (h.act === 'guard' && h.guard >= 9) {
      g.lineStyle(5, 0x9fd6ff, 0.8);
      g.beginPath();
      g.arc(x + h.dir * 34, y - 70, 54, h.dir > 0 ? -1.1 : Math.PI - 1.1, h.dir > 0 ? 1.1 : Math.PI + 1.1);
      g.strokePath();
    }
    if (h.act === 'frozen') {
      g.fillStyle(0xbff2ff, 0.35); g.fillRoundedRect(x - 34, y - 150, 68, 150, 10);
      g.lineStyle(3, 0xffffff, 0.7); g.strokeRoundedRect(x - 34, y - 150, 68, 150, 10);
    }
    if (h.act === 'pick') {
      // 상자 따기 진행
      const k = Math.min(1, h.actT / PERKS.pickLen);
      g.lineStyle(6, 0x2a1a10, 0.6); g.strokeCircle(x + h.dir * 50, y - 120, 16);
      g.lineStyle(4, 0xffe066, 1); g.beginPath(); g.arc(x + h.dir * 50, y - 120, 16, -Math.PI / 2, -Math.PI / 2 + k * Math.PI * 2); g.strokePath();
    }
    // 걸린 것: 가속 (바람 줄) · 축복 (금빛 고리) · 성스러운 일격 / 성스러운 무기 (금빛 반짝) · 저주 (붉은 기운)
    if (h.mode !== 'play') return;
    if (h.haste > 0 && (this.moving.get(h.idx) ?? 0) > 0) {
      g.lineStyle(3, 0x9be27a, 0.7);
      for (let i = 0; i < 3; i++) { const yy = y - 40 - i * 34; g.lineBetween(x - h.dir * (30 + i * 6), yy, x - h.dir * (80 + i * 10), yy); }
    }
    if (h.bless > 0) { g.lineStyle(3, 0xffd34d, 0.55 + 0.25 * Math.sin(tick / 6)); g.strokeEllipse(x, ground, 90, 26); }
    if ((h.holy > 0 || h.named === 2) && Math.floor(tick) % 5 === 0) this.fx.burst(x + (Math.random() - 0.5) * 50, y - 40 - Math.random() * 90, [0xfff0a0, 0xffffff], 1, 1, 5, 1);
    if (h.named === 1 && Math.floor(tick) % 7 === 0) this.fx.burst(x + (Math.random() - 0.5) * 40, y - 40 - Math.random() * 80, [0xc04dff, 0xff4d6d], 1, 1, 5, 1);
    void s;
  }

  /** 베기 궤적 (맞는 틱 앞뒤로) — 성스러운 무기 · 성스러운 일격은 금빛, 저주받은 무기는 보랏빛 */
  private drawSwing(h: Hero, x: number, y: number, _tick: number) {
    const c = CLASSES[h.cls];
    let at = -1, reach = 0, big = false;
    let color = h.cls === 'mage' ? 0xd6aaff : 0xffffff;
    if (h.named === 2 || h.holy > 0) color = 0xffe066;
    else if (h.named === 1) color = 0xc04dff;
    if (h.act === 'atk' && h.combo >= 0) { at = c.combo[h.combo].at; reach = c.combo[h.combo].reach; big = h.combo === 2; }
    else if (h.act === 'upper') { at = c.upper.at; reach = c.upper.reach; big = true; }
    else if (h.act === 'dashAtk') { at = c.dashAtk.at + 2; reach = c.dashAtk.reach; big = true; }
    else if (h.act === 'jatk') { at = c.jumpAtk.from + 2; reach = c.jumpAtk.reach; }
    else if (h.act === 'mega') {
      if (h.actT >= c.mega.at - 2 && h.actT <= c.mega.at + 10) {
        const k = (h.actT - c.mega.at + 2) / 12;
        this.overlay.lineStyle(10 * (1 - k), 0xffe066, 1 - k);
        this.overlay.strokeEllipse(x, y - 10, c.mega.radius * 2 * (0.5 + k), c.mega.radius * 0.9 * (0.5 + k));
        this.overlay.lineStyle(4, 0xffffff, 1 - k);
        this.overlay.strokeEllipse(x, y - 10, c.mega.radius * 1.6 * (0.5 + k), c.mega.radius * 0.7 * (0.5 + k));
      }
      return;
    }
    if (at < 0) return;
    const dt = h.actT - at;
    if (dt < -2 || dt > 7) return;
    const k = Math.max(0, (dt + 2) / 9);
    const g = this.overlay;
    const cx = x + h.dir * 18, cy = y - 78;
    const r = reach * 0.85 + (h.named === 2 && big ? 20 : 0);
    const a0 = h.act === 'upper' ? (h.dir > 0 ? 1.3 : Math.PI - 1.3) : (h.dir > 0 ? -1.2 : Math.PI + 1.2);
    const sweep = (h.act === 'upper' ? -2.2 : 2.0) * h.dir;
    const a1 = a0 + sweep * Math.min(1, k * 1.6);
    if (h.combo === 2 && h.act === 'atk' && color === 0xffffff) color = 0xffe066;
    g.lineStyle(big ? 16 : 11, color, 0.35 * (1 - k));
    g.beginPath(); g.arc(cx, cy, r, Math.min(a0, a1), Math.max(a0, a1)); g.strokePath();
    g.lineStyle(big ? 6 : 4, 0xffffff, 0.95 * (1 - k));
    g.beginPath(); g.arc(cx, cy, r * 0.96, Math.min(a0, a1), Math.max(a0, a1)); g.strokePath();
    // 성스러운 무기: 콤보 마지막 타에 빛 칼날이 앞으로
    if (h.named === 2 && big && dt >= 0 && dt < 6) { g.fillStyle(0xfff0a0, 0.7 * (1 - dt / 6)); g.fillEllipse(cx + h.dir * (r + 20 + dt * 8), cy + 10, 60, 14); }
  }

  // ---------------- 요괴 ----------------

  private drawEnemy(e: Enemy, s: GameState, run: Run, sx: (x: number) => number, sy: (y: number) => number, tick: number) {
    const key = `e${e.id}`;
    const look = ENEMY_LOOK[e.kind];
    const d = ENEMIES[e.kind];
    const boss = BOSSES[e.kind];
    const p = run.lerp(key, e.x, e.y, e.z);
    const x = sx(p.x), ground = sy(p.y);
    let tex = look.key;
    let frame: number | undefined;
    const hurtLook = e.st === 'hurt' || e.st === 'air' || e.st === 'down' || e.st === 'dying' || e.st === 'bStag';
    if (hurtLook && look.hit && this.textures.exists(look.hit)) tex = look.hit;
    if (look.atk && this.textures.exists(look.atk)) {
      if (e.st === 'bWarn' || e.st === 'bUp' || e.st === 'bSummon' || (e.st === 'bThrow' && e.t < 36) || (e.st === 'bStomp' && e.t < 46)) { tex = look.atk; frame = 0; }
      else if (e.st === 'bCharge' || (e.st === 'bGap' && e.t < 20) || e.st === 'bThrow' || e.st === 'bStomp') { tex = look.atk; frame = 1; }
    }
    const o = this.sprite(key, tex, frame !== undefined) as Phaser.GameObjects.Sprite;
    if (o.texture.key !== tex) o.setTexture(tex, frame);
    else if (frame !== undefined) o.setFrame(frame);
    const fit = ART_FIT[tex] ?? { fill: 0.9, foot: 0.95 };
    const fh = frame !== undefined ? 448 : o.height || 128;
    const piece = e.kind === 'slime' && e.maxHp * 2 < d.hp;
    const k = (look.height * (look.scale ?? 1) * (piece ? 0.6 : 1)) / (fh * fit.fill);
    let y = ground - p.z / P;
    let rot = 0, sxk = 1, syk = 1, alpha = 1, dx = 0;
    const t = e.t + run.alpha;
    switch (e.st) {
      case 'enter': case 'idle': case 'chase':
        if (!d.ghost) y += -Math.abs(Math.sin(tick / 5 + e.id)) * 4;
        syk = 1 + Math.sin(tick / 5 + e.id) * 0.03;
        break;
      case 'turn': sxk = Math.max(0.15, Math.abs(Math.cos((t / COMBAT.turn) * Math.PI))); break;
      case 'wind': case 'gwind': {
        const w = e.st === 'gwind' ? 26 : d.atk.wind;
        const q = Math.min(1, t / Math.max(1, w));
        rot = -e.dir * 0.22 * q; sxk = 1 - 0.08 * q; syk = 1 + 0.06 * q;
        if (q > 0.85) { rot = e.dir * 0.3; dx = e.dir * 14; }
        break;
      }
      case 'grab': rot = -e.dir * 0.15; syk = 1.05; dx = Math.sin(tick) * 2; break;
      case 'swoop': rot = e.dir * 0.5; break;
      case 'rise': rot = -e.dir * 0.2; break;
      case 'tele': alpha = t < 10 ? 1 - t / 10 : Math.min(1, (t - 10) / 10); sxk = 0.6 + 0.4 * alpha; break;
      case 'recover': rot = e.dir * 0.18 * Math.max(0, 1 - t / 10); break;
      case 'hurt': dx = Math.sin(tick * 2) * 3; break;
      case 'air': rot = -e.dir * Math.min(1.4, t / 12); break;
      case 'down': rot = -e.dir * 1.45; y += 6; break;
      case 'getup': rot = -e.dir * 1.45 * Math.max(0, 1 - t / COMBAT.enemyGetup); break;
      case 'dying': rot = boss ? 0 : -e.dir * 1.45; alpha = Math.max(0, 1 - t / (boss ? 120 : 40)); if (Math.floor(tick / 3) % 2) alpha *= 0.5; if (boss) dx = Math.sin(tick * 1.3) * 6; break;
      case 'flee': y += -Math.abs(Math.sin(tick / 2.5 + e.id)) * 8; alpha = 0.9; break;
      case 'bWarn': dx = Math.sin(tick * 1.5) * 4; y += Math.abs(Math.sin(tick / 3)) * 6; break;
      case 'bCharge': rot = e.dir * 0.12; break;
      case 'bStag': case 'bDizzy': dx = Math.sin(tick * 2) * 5; break;
      case 'bStomp': if (e.t < 46) { syk = 1 + 0.08 * Math.sin(tick / 2); y -= Math.max(0, Math.sin((e.t / 46) * Math.PI)) * 30; } break;
      default: break;
    }
    if (e.kind === 'wisp') { y += Math.sin(tick / 6 + e.id) * 6; alpha *= 0.9; }
    if (e.kind === 'winged' && (e.st === 'chase' || e.st === 'idle' || e.st === 'enter')) y += Math.sin(tick / 7 + e.id) * 8;
    const flip = e.dir !== look.faces;
    o.setFlipX(flip).setOrigin(0.5, fit.foot).setScale(k * sxk, k * syk).setRotation(rot).setPosition(x + dx, y).setAlpha(alpha).setDepth(D_WORLD + ground);
    let tint = look.tint ?? 0xffffff;
    if (e.kind === 'statueFoe' && e.st === 'sleep') tint = 0x8c8c8c;
    if (e.st === 'held') tint = 0xb8e4ff;
    else if (e.weak > 0) tint = 0xc8ffb0;
    if (boss && boss.phases.some((ph) => ph.armorFront) && e.hp * 100 <= e.maxHp * (boss.phases.find((ph) => ph.armorFront)?.fromPct ?? 0)) tint = 0xb8b0a8;
    if (s.tick - e.hitT < 4 && e.hitT >= 0) tint = 0xffb0b0;
    o.setTint(tint);
    o.setBlendMode(e.kind === 'wisp' ? Phaser.BlendModes.ADD : Phaser.BlendModes.NORMAL);
    const shadowAlpha = e.st === 'bAir' ? Math.min(1, 0.4 + t / 60) : d.ghost ? 0.6 : 1;
    this.shadow(key, x, ground, d.bw * 2.6 * (piece ? 0.6 : 1), shadowAlpha);
    const top = y - look.height * (look.scale ?? 1) * (piece ? 0.6 : 1);
    const g = this.overlay;
    // 대장 깃발
    if (e.kind === 'captain' && e.st !== 'dying') {
      const fx0 = x - e.dir * 30;
      g.lineStyle(4, 0x5a3a22, 1); g.lineBetween(fx0, y - 40, fx0, top - 34);
      g.fillStyle(0xff4d4d, 1); g.fillTriangle(fx0, top - 34, fx0, top - 6, fx0 - e.dir * 38 + Math.sin(tick / 4) * 4, top - 20);
    }
    // 그림자 무사: 보랏빛 기운
    if (e.kind === 'shadow' && e.st !== 'dying') {
      g.lineStyle(3, 0xb388ff, 0.5 + 0.3 * Math.sin(tick / 5)); g.strokeEllipse(x, ground, d.bw * 3.2, 22);
      if (Math.floor(tick) % 6 === 0) this.fx.burst(x + (Math.random() - 0.5) * 40, y - Math.random() * 120, [0x8a5ad6, 0x2a1a40], 1, 1, 7, 1);
    }
    // 멈춤 (붙잡기 · 얼음 · 언데드 없애기)
    if (e.st === 'held') {
      g.lineStyle(3, 0xbff2ff, 0.8);
      g.strokeEllipse(x, y - look.height * 0.25, d.bw * 2.8, 18);
      g.strokeEllipse(x, y - look.height * 0.6, d.bw * 2.4, 16);
    }
    // 어지러움 · 굳음: 머리 위 별
    if (e.st === 'bDizzy' || e.st === 'bStag' || (e.st === 'down' && boss)) {
      for (let i = 0; i < 3; i++) { const a = tick / 8 + (i * Math.PI * 2) / 3; this.sparkle(x + Math.cos(a) * 50, top + 30 + Math.sin(a) * 12, tick, 0xffe066, 9); }
    }
    // 잡기 준비 · 깨어남 표시
    if (e.st === 'gwind') this.label(`eg${e.id}`, x, top - 10, '!', '#ff4d4d', 34, 1, D_FX);
    if (e.kind === 'statueFoe' && e.st === 'sleep' && s.players.some((q) => q.cls === 'thief' && q.mode === 'play')) this.sparkle(x + 20, top + 20, tick, 0xffe066, 8);
    // 막음 (방패)
    if (e.blockT > 0 && s.tick - e.blockT < 10) { g.lineStyle(5, 0x9fd6ff, 1 - (s.tick - e.blockT) / 10); g.beginPath(); g.arc(x + e.dir * 20, y - look.height * 0.5, 44, e.dir > 0 ? -1 : Math.PI - 1, e.dir > 0 ? 1 : Math.PI + 1); g.strokePath(); }
    // 체력 막대 (맞은 뒤 3초, 보스는 정보판)
    if (!boss && e.hitT >= 0 && s.tick - e.hitT < COMBAT.hpBarShow && e.st !== 'dying') {
      const bw = 46, by = top - 10;
      g.fillStyle(0x2a1a10, 0.85); g.fillRoundedRect(x - bw / 2 - 2, by - 2, bw + 4, 9, 3);
      g.fillStyle(0xff4d6d, 1); g.fillRect(x - bw / 2, by, Math.max(0, bw * e.hp / e.maxHp), 5);
    }
  }

  /** 보스 예고: 돌진 줄 · 내려찍기 그림자 · 바위 굴리기 줄 · 땅 울리기 (점프!) */
  private drawBossWarn(s: GameState, sx: (x: number) => number, sy: (y: number) => number, tick: number) {
    const g = this.overlay;
    for (const e of s.enemies) {
      const b = BOSSES[e.kind];
      if (!b) continue;
      const d = ENEMIES[e.kind];
      if (e.st === 'bWarn') this.laneWarn(sy(e.y), d.bd + 10, e.dir, tick, 0xff3030);
      if (e.st === 'bThrow' && e.t < b.throw.wind) {
        const y0 = sy(e.y);
        const a = 0.2 + 0.2 * Math.sin(tick / 3);
        const x0 = sx(e.x);
        g.fillStyle(0xff8a30, a); g.fillRect(e.dir > 0 ? x0 : 0, y0 - 24, e.dir > 0 ? W - x0 : x0, 48);
      }
      if (e.st === 'bAir' || e.st === 'bUp') {
        const r = b.slam.radius;
        const k = e.st === 'bAir' ? Math.min(1, e.t / b.slam.warn) : 0.2;
        const x = sx(e.st === 'bAir' ? e.x : e.aimX), y = sy(e.st === 'bAir' ? e.y : e.aimY);
        g.fillStyle(0x200000, 0.25 + 0.35 * k); g.fillEllipse(x, y, r * 2 * (0.5 + 0.5 * k), r * 0.9 * (0.5 + 0.5 * k));
        g.lineStyle(4, 0xff4d4d, 0.6 + 0.4 * Math.sin(tick / 2)); g.strokeEllipse(x, y, r * 2, r * 0.9);
      }
      if (e.st === 'bStomp' && e.t < b.stomp.warn) {
        const a = 0.12 + 0.12 * Math.sin(tick / 2.5);
        g.fillStyle(0xff3030, a); g.fillRect(0, FLOOR_TOP - 10, W, DEPTH_PX + 24);
        const k = (e.t % 20) / 20;
        g.lineStyle(4, 0xff4d4d, 1 - k); g.strokeEllipse(sx(e.x), sy(e.y), 200 + k * 500, (200 + k * 500) * 0.3);
        this.label('stompWarn', W / 2, FLOOR_TOP - 50, '⤴️ 점프!', '#ffe066', 36, Math.floor(tick / 6) % 2 ? 1 : 0.6);
      }
    }
  }

  private laneWarn(cy: number, half: number, dir: number, tick: number, color: number) {
    const g = this.overlay;
    const a = 0.25 + 0.2 * Math.sin(tick / 3);
    const y0 = cy - half, hgt = half * 2;
    g.fillStyle(color, a); g.fillRect(0, y0, W, hgt);
    g.lineStyle(3, 0xff4d4d, 0.9); g.strokeRect(2, y0, W - 4, hgt);
    g.fillStyle(0xffffff, 0.9);
    for (let i = 0; i < 5; i++) {
      const ax = ((i * 200 + tick * 6 * dir) % W + W) % W;
      const ay = y0 + hgt / 2;
      g.fillTriangle(ax + dir * 16, ay, ax - dir * 8, ay - 12, ax - dir * 8, ay + 12);
    }
  }

  // ---------------- 소품 · 석상 · 발판 · 떨어진 것 · 투사체 ----------------

  private drawProp(pr: GameState['props'][number], s: GameState, sx: (x: number) => number, sy: (y: number) => number, tick: number, thief: boolean) {
    const x = sx(pr.x), ground = sy(pr.y);
    if (x < -200 || x > W + 200) return;
    const key = `pr${pr.id}`;
    if (pr.hidden && !pr.broken) {
      // 숨은 보물: 도적에게만 반짝임
      if (thief) { this.sparkle(x, ground - 50, tick, 0xffe066, 12); this.sparkle(x + 18, ground - 80, tick + 7, 0xffffff, 7); }
      return;
    }
    if (pr.broken && pr.kind !== 'gate') return;
    const look = PROP_LOOK[pr.kind];
    const tex = pr.kind === 'gate' && pr.broken ? 'prop-gate-open' : look.key;
    const o = this.sprite(key, tex);
    const k = look.height / o.height;
    const shake = s.tick - pr.hitT < 8 ? Math.sin(tick * 2.5) * 3 : 0;
    const y = ground - pr.alt;
    o.setOrigin(0.5, look.foot).setScale(k).setPosition(x + shake, y).setDepth(D_WORLD + ground).setAlpha(pr.kind === 'gate' && pr.broken ? 0.75 : 1);
    o.setFlipX(pr.kind === 'fireStatue' && pr.dir < 0);
    const g = this.overlay;
    if (pr.alt) {
      // 다락 선반
      const st = this.stage;
      st.fillStyle(0x6b4a2e, 1); st.fillRect(x - 56, y - 2, 112, 12);
      st.fillStyle(0x553a22, 1); st.fillRect(x - 50, y + 10, 8, pr.alt - 10); st.fillRect(x + 42, y + 10, 8, pr.alt - 10);
    } else this.shadow(key, x, ground, PROP_BODY[pr.kind].bw * 2.4);
    if (pr.trap && pr.kind === 'chest') {
      // 붉은 자물쇠 (도적에게는 ☠️)
      g.fillStyle(0xff3030, 1); g.fillRoundedRect(x - 9, y - 40, 18, 16, 3);
      g.lineStyle(3, 0xff3030, 1); g.beginPath(); g.arc(x, y - 40, 6, Math.PI, 0); g.strokePath();
      if (thief) this.label(`trap${pr.id}`, x, y - 80, '☠️', '#ffffff', 24, 0.8 + 0.2 * Math.sin(tick / 5), D_FX);
    }
    if (pr.glint && thief && !pr.broken) this.sparkle(x + 14, y - look.height * 0.6, tick, 0xffe066, 9);
  }

  private drawStatue(st: GameState['statues'][number], s: GameState, sx: (x: number) => number, sy: (y: number) => number) {
    const want = statuePos(s, st);
    const cur = this.statueAt.get(st.id);
    const pos = cur ? { x: cur.x + (want.x - cur.x) * 0.3, y: cur.y + (want.y - cur.y) * 0.3 } : want;
    this.statueAt.set(st.id, pos);
    const x = sx(pos.x), ground = sy(pos.y);
    if (x < -100 || x > W + 100) return;
    const key = `st${st.id}`;
    const o = this.sprite(key, STATUE_LOOK.key);
    o.setOrigin(0.5, STATUE_LOOK.foot).setScale(STATUE_LOOK.height / o.height).setPosition(x, ground).setDepth(D_WORLD + ground);
    o.setTint(s.solved & (1 << st.sec) ? 0xfff0c0 : 0xffffff);
    this.shadow(key, x, ground, 60);
  }

  /** 석상 발판: 돌 원판, 석상이 올라가면 빛남 */
  private drawPlates(s: GameState, sx: (x: number) => number, sy: (y: number) => number, tick: number) {
    const ch = chapterOf(s);
    const g = this.stage;
    ch.sections.forEach((sec, i) => {
      const pz = sec.puzzle;
      if (!pz) return;
      const solved = !!(s.solved & (1 << i));
      for (const [c, r] of platesOf(s, pz)) {
        const p = statuePos(s, { sec: i, c, r });
        const x = sx(p.x), y = sy(p.y);
        if (x < -60 || x > W + 60) continue;
        const on = s.statues.some((q) => q.sec === i && q.c === c && q.r === r);
        g.fillStyle(0x6a6458, 1); g.fillEllipse(x, y, 64, 22);
        g.fillStyle(on || solved ? 0xffe066 : 0x9a9488, on || solved ? 0.7 + 0.3 * Math.sin(tick / 6) : 1); g.fillEllipse(x, y - 2, 52, 16);
        if (on || solved) { g.fillStyle(0xfff6c0, 0.25); g.fillEllipse(x, y - 4, 90, 34); }
      }
    });
  }

  private drawDrop(d: GameState['drops'][number], run: Run, sx: (x: number) => number, sy: (y: number) => number, tick: number) {
    const key = `d${d.id}`;
    const p = run.lerp(key, d.x, d.y, d.z);
    const look = dropTexKey(d.kind, d.value, d.item);
    const x = sx(p.x);
    if (x < -60 || x > W + 60) return;
    const bob = d.z === 0 ? Math.sin(tick / 8 + d.id) * 2 : 0;
    const blink = d.life > 0 && d.life < 120 && Math.floor(tick / 5) % 2 === 0;
    const y = sy(p.y) - p.z / P - 2 + bob;
    if (d.kind === 'cursed' || d.kind === 'holy') {
      // 이름 있는 무기: 붉은 · 금빛 빛 + 칼
      const gl = this.sprite(`dg${d.id}`, 'glow');
      gl.setPosition(x, y - 26).setScale(1.6 + 0.2 * Math.sin(tick / 6)).setTint(d.kind === 'cursed' ? 0xff2040 : 0xffe066).setBlendMode(Phaser.BlendModes.ADD).setAlpha(0.8).setDepth(D_WORLD + sy(p.y) - 0.5);
      if (Math.floor(tick) % 6 === 0) this.fx.burst(x + (Math.random() - 0.5) * 30, y - 20, d.kind === 'cursed' ? [0xc04dff, 0xff2040] : [0xfff0a0, 0xffffff], 1, 1, 5, 1.5);
    }
    const o = this.sprite(key, look.key);
    o.setOrigin(0.5, 1).setScale(look.size / Math.max(1, o.width)).setPosition(x, y).setDepth(D_WORLD + sy(p.y)).setAlpha(blink ? 0.3 : 1);
    o.setTint(d.kind === 'cursed' ? 0x7a3a5a : d.kind === 'holy' ? 0xfff0a0 : 0xffffff);
    o.setRotation(d.kind === 'cursed' || d.kind === 'holy' ? -0.6 : 0);
    this.shadow(key, x, sy(p.y), look.size * 0.8, 0.7);
  }

  private drawShot(o: GameState['shots'][number], run: Run, sx: (x: number) => number, sy: (y: number) => number, tick: number) {
    const key = `s${o.id}`;
    const p = run.lerp(key, o.x, o.y, o.z);
    const x = sx(p.x), y = sy(p.y) - p.z / P;
    const dir = o.vx >= 0 ? 1 : -1;
    const depth = D_WORLD + sy(p.y) + 1;
    let shadowW = 22;
    switch (o.kind) {
      case 'orb': {
        const img = this.sprite(key, 'orb');
        img.setPosition(x, y).setScale(1 + Math.sin(tick / 3) * 0.15).setRotation(0).setDepth(depth).setBlendMode(Phaser.BlendModes.ADD);
        if (Math.floor(tick) % 2 === 0) this.fx.burst(x - dir * 8, y, [0xd6aaff, 0xffffff], 1, 1, 4);
        break;
      }
      case 'arrow': case 'sarrow': {
        const img = this.sprite(key, SHOT_KEYS.arrow);
        const big = o.kind === 'sarrow';
        img.setPosition(x, y).setScale((big ? 62 : 48) / img.width).setFlipX(dir < 0).setRotation(0).setDepth(depth).setTint(big ? 0xffe066 : 0xffffff);
        if (big && Math.floor(tick) % 2 === 0) this.fx.burst(x - dir * 24, y, [0xffe066], 1, 1, 3);
        break;
      }
      case 'knife': {
        const img = this.sprite(key, 'knife');
        img.setPosition(x, y).setScale(0.9).setFlipX(dir < 0).setRotation(0).setDepth(depth);
        break;
      }
      case 'dart': {
        const img = this.sprite(key, 'dart');
        img.setPosition(x, y).setScale(1).setFlipX(dir < 0).setRotation(0).setDepth(depth);
        break;
      }
      case 'hammer': {
        const img = this.sprite(key, 'ico-hammer');
        img.setPosition(x, y).setScale(40 / img.width).setRotation(tick * 0.45 * dir).setDepth(depth);
        break;
      }
      case 'oil': {
        const img = this.sprite(key, 'oilpot');
        img.setPosition(x, y).setScale(0.9).setRotation(tick * 0.2 * dir).setDepth(depth);
        break;
      }
      case 'efire': {
        const img = this.sprite(key, SHOT_KEYS.fire);
        img.setPosition(x, y).setScale(64 / img.width).setFlipX(dir < 0).setRotation(0).setDepth(depth).setBlendMode(Phaser.BlendModes.ADD);
        if (Math.floor(tick) % 2 === 0) this.fx.burst(x - dir * 20, y, [0xff9a3c, 0xffe066], 1, 1, 5);
        break;
      }
      case 'eice': {
        const img = this.sprite(key, SHOT_KEYS.ice);
        img.setPosition(x, y).setScale(36 / img.width).setRotation(tick * 0.2).setDepth(depth).setTint(0xbff2ff);
        if (Math.floor(tick) % 3 === 0) this.fx.shards(x - dir * 14, y, [0xbff2ff, 0xffffff], 1, 1, 5, 0.05);
        break;
      }
      case 'boulder': {
        const img = this.sprite(key, 'boulder');
        const size = BOULDER.h * 2;
        img.setOrigin(0.5, 1).setPosition(x, sy(p.y) - p.z / P).setScale(size / img.width).setRotation((p.x / P / (size / 2)) * 1).setDepth(depth);
        if (Math.floor(tick) % 3 === 0) this.fx.dust(x - dir * size * 0.4, sy(p.y), 1);
        shadowW = size * 1.1;
        break;
      }
      default: {
        const img = this.sprite(key, o.kind === 'rock' ? SHOT_KEYS.rock : SHOT_KEYS.dagger);
        img.setPosition(x, y).setScale((o.kind === 'rock' ? 30 : 28) / img.width).setRotation(tick * (o.kind === 'rock' ? 0.25 : 0.5) * dir).setDepth(depth);
      }
    }
    const spr = this.sprites.get(key);
    if (spr && o.kind !== 'orb' && o.kind !== 'efire') spr.setBlendMode(Phaser.BlendModes.NORMAL);
    if (spr && o.kind !== 'boulder') spr.setOrigin(0.5, 0.5);
    this.shadow(key, x, sy(p.y), shadowW, 0.6);
  }

  // ---------------- 장치 ----------------

  /** 땅에 깔리는 것 (기름 불길 · 타는 건초 · 덫 가스) — 사람 · 요괴 아래 */
  private drawGroundHazards(s: GameState, sx: (x: number) => number, sy: (y: number) => number, tick: number) {
    const g = this.stage;
    for (const h of s.hazards) {
      if (h.kind !== 'fire' && h.kind !== 'burn' && h.kind !== 'trap') continue;
      const x = sx(h.x), y = sy(h.y);
      if (x < -150 || x > W + 150) continue;
      const fade = Math.min(1, h.life / 30);
      if (h.kind === 'trap') { g.fillStyle(0x7be38a, 0.3 * fade); g.fillEllipse(x, y - 20, h.r * 2, h.r); continue; }
      const r = h.r;
      g.fillStyle(0x2a1a10, 0.35 * fade); g.fillEllipse(x, y, r * 2, r * 0.7);
      g.fillStyle(0xff7a2a, (0.35 + 0.15 * Math.sin(tick / 3)) * fade); g.fillEllipse(x, y, r * 1.8, r * 0.55);
      g.fillStyle(0xffe066, 0.3 * fade); g.fillEllipse(x, y, r * 1.0, r * 0.3);
      const n = h.kind === 'burn' ? 3 : 2;
      if (Math.floor(tick) % 2 === 0) for (let i = 0; i < n; i++) this.fx.burst(x + (Math.random() - 0.5) * r * 1.6, y - Math.random() * 10, [0xff4d1a, 0xff9a3c, 0xffe066], 1, 1.2, h.kind === 'burn' ? 11 : 8, 2.4);
      if (h.kind === 'burn' && Math.floor(tick) % 6 === 0) this.fx.dust(x + (Math.random() - 0.5) * r, y - 90, 1);
    }
  }

  /** 황소 돌진 (경고 줄 → 황소) · 불 뿜기 */
  private drawHazards(s: GameState, sx: (x: number) => number, sy: (y: number) => number, tick: number) {
    const g = this.overlay;
    for (const h of s.hazards) {
      if (h.kind === 'bull') {
        const y = sy(h.y);
        if (h.t < 0) {
          if (h.t >= -GIMMICK.bullWarn) {
            this.laneWarn(y, 26, h.dir, tick, 0xff3030);
            this.label(`bullw${h.id}`, h.dir > 0 ? 50 : W - 50, y - 44, '🐂!', '#ffffff', 30, Math.floor(tick / 5) % 2 ? 1 : 0.5, D_FX);
          }
          continue;
        }
        const key = `bull${h.id}`;
        const o = this.sprite(key, BULL_KEY);
        const x = sx(h.x);
        o.setOrigin(0.5, 0.92).setScale(130 / o.width).setFlipX(h.dir > 0).setPosition(x, y + Math.abs(Math.sin(tick / 2)) * -6).setRotation(h.dir * 0.06).setDepth(D_WORLD + y);
        this.shadow(key, x, y, 110);
        if (Math.floor(tick) % 2 === 0) this.fx.dust(x - h.dir * 50, y, 2);
        continue;
      }
      if (h.kind === 'breath') {
        const x = sx(h.x) + h.dir * 30, y = sy(h.y) - 70;
        const grow = Math.min(1, h.t / 8) * Math.min(1, h.life / 10);
        const len = h.r * grow;
        for (let i = 0; i < 5; i++) {
          const k = i / 5;
          g.fillStyle([0xff4d1a, 0xff7a2a, 0xff9a3c, 0xffc04d, 0xffe066][i], 0.55);
          g.fillEllipse(x + h.dir * len * (0.5 - k * 0.1), y + Math.sin(tick / 2 + i) * 4, len * (1 - k * 0.7), 40 * (1 - k * 0.6));
        }
        if (Math.floor(tick) % 2 === 0) this.fx.burst(x + h.dir * len * Math.random(), y, [0xff9a3c, 0xffe066], 1, 2, 8, 1);
      }
    }
  }

  /** 주문 화면 멈춤: 어둡게 + 쓰는 사람만 밝게 + 발밑 마법진 + 주문 이름 (주문마다 색) */
  private drawFreeze(s: GameState, sx: (x: number) => number, sy: (y: number) => number, tick: number) {
    const f = s.freeze;
    const casting = s.players.find((h) => h.act === 'cast' && h.actT < SPELL.windup && h.casting >= 0 && h.where === 'main');
    if ((!f && !casting) || this.roomView) { this.dim.setVisible(false); this.spellText.setVisible(false); return; }
    const h = f ? s.players[f.p] : casting!;
    const x = sx(h.x), y = sy(h.y);
    const kind = RING_KINDS[f ? f.k : h.casting];
    const sp = spellOf(kind) ?? 'arrow';
    const look = SPELL_LOOK[sp];
    const color = look.color;
    const k = f ? 1 - f.t / SPELL.freeze : h.actT / SPELL.windup;
    // 마법진 (발밑, 돌면서 커짐)
    const gr = this.overlay;
    const R = f ? 90 + 30 * Math.min(1, k * 3) : 40 + 50 * k;
    const rot = tick / 12;
    gr.setDepth(f ? D_DIM + 2 : D_FX - 1);
    gr.lineStyle(4, color, 0.95); gr.strokeEllipse(x, y, R * 2, R * 0.8);
    gr.lineStyle(2, 0xffffff, 0.9); gr.strokeEllipse(x, y, R * 1.6, R * 0.64);
    for (let i = 0; i < 6; i++) {
      const a = rot + (i * Math.PI) / 3, b = rot + ((i + 2) * Math.PI) / 3;
      gr.lineBetween(x + Math.cos(a) * R * 0.8, y + Math.sin(a) * R * 0.32, x + Math.cos(b) * R * 0.8, y + Math.sin(b) * R * 0.32);
    }
    if (f) {
      this.dim.setVisible(true);
      const o = this.sprites.get(`p${h.idx}`);
      o?.setDepth(D_DIM + 3);
      // 빛 기둥 · 오르는 입자 · 주문마다 다른 맛보기
      gr.fillStyle(color, 0.18 + 0.1 * Math.sin(tick / 2)); gr.fillRect(x - R * 0.5, 0, R, y);
      if (Math.floor(tick) % 2 === 0) this.fx.burst(x + (Math.random() - 0.5) * R * 1.6, y, [color, 0xffffff], 2, 2, 7, 3);
      if (sp === 'bolt' && Math.random() < 0.15) this.fx.lightning(x + (Math.random() - 0.5) * 200, 0, x + (Math.random() - 0.5) * 60, y - 120, 0xffe066, 6, 3);
      if (sp === 'ice' && Math.floor(tick) % 3 === 0) this.fx.shards(Math.random() * W, 0, [0xbff2ff, 0xffffff], 1, 1, 8, 0.15);
      if ((sp === 'fireball' || sp === 'meteor') && Math.floor(tick) % 2 === 0) this.fx.burst(x + h.dir * 40, y - 140, [0xff4d1a, 0xffe066], 2, 3, 9);
      const name = RING_NAMES[kind];
      this.spellText.setText(`✨ ${name}!`).setVisible(true).setScale(1 + 0.15 * Math.max(0, 1 - k * 4)).setColor(look.css);
    } else {
      this.dim.setVisible(false);
      this.spellText.setVisible(false);
      if (Math.floor(tick) % 3 === 0) this.fx.burst(x, y - 60, [color], 1, 2, 5, 1);
    }
  }

  // ---------------- 사건 → 연출 · 소리 ----------------

  private onEvent(e: GameEvent) {
    const run = this.run!;
    const s = run.s;
    const o = this.opts!;
    const me = s.players[o.me ?? 0] ?? s.players[0];
    const inRoom = me.where === 'room';
    const camPx = inRoom ? 0 : s.camX / P;
    const X = (x: number) => x / P - camPx;
    const Y = (y: number) => FLOOR_TOP + y / P;
    const hero = (i: number) => s.players[i];
    const foe = (id: number) => s.enemies.find((q) => q.id === id);
    switch (e.t) {
      case 'swing': o.sfx('twelveSlash', { rate: [1, 1.12, 0.86, 1.05, 0.9, 0.95][e.n] ?? 1, volume: 0.7 }); break;
      case 'hit': {
        const x = X(e.x), y = Y(e.y) - e.z / P;
        if (e.kind === 'prop') { this.fx.spark(x, y, 0xffe2a0, 6, 3); o.sfx('step', { rate: 0.8 }); break; }
        const col = e.kind === 'fire' || e.kind === 'fireball' ? 0xff9a3c : e.kind === 'bolt' ? 0xffe066 : e.kind === 'ice' ? 0xbff2ff : e.down ? 0xffb347 : 0xffe066;
        this.fx.spark(x, y, col, e.down ? 16 : 10, e.down ? 7 : 5);
        this.fx.number(x, y - 30, String(e.dmg), e.gap ? '#ffe066' : e.down ? '#ffb347' : '#ffffff', e.down || e.gap ? 30 : 24);
        if (e.gap) this.fx.number(x, y - 64, '빈틈!', '#ffe066', 22);
        else if (e.weak) this.fx.number(x, y - 64, '약함', '#9be27a', 18);
        o.sfx(e.down ? 'survPop' : 'twelveHurt', { volume: 0.55, rate: 1.2 });
        if (e.down) this.cameras.main.shake(80, 0.004);
        break;
      }
      case 'eblock': {
        const x = X(e.x), y = Y(e.y) - e.z / P;
        this.fx.spark(x, y, 0x9fd6ff, 12, 5);
        this.fx.number(x, y - 40, '막음!', '#9fd6ff', 20);
        o.sfx('chip', { rate: 0.6 });
        break;
      }
      case 'kill': o.sfx('survPop', { rate: 0.9 }); break;
      case 'rise': { const q = foe(e.e); if (q) { this.fx.burst(X(q.x), Y(q.y) - 40, [0x8a5ad6, 0xd6aaff, 0x2a1a40], 24, 4, 9, 2); this.fx.number(X(q.x), Y(q.y) - 150, '다시 일어남!', '#d6aaff', 20); } o.sfx('twelveMagic', { rate: 0.5 }); break; }
      case 'split': { const q = foe(e.e); if (q) this.fx.burst(X(q.x), Y(q.y) - 30, [0x7a5030, 0xa87a4a], 18, 5, 8); o.sfx('survPop', { rate: 0.6 }); break; }
      case 'eTele': { const q = foe(e.e); if (q) { this.fx.burst(X(q.x), Y(q.y) - 70, [0xb388ff, 0x6a8aa8, 0xffffff], 20, 4, 7); this.fx.ring(X(q.x), Y(q.y), 10, 70, 0xb388ff, 20, 5); } o.sfx('twelveMagic', { rate: 1.6, volume: 0.5 }); break; }
      case 'wake': { const q = foe(e.e); if (q) { this.fx.dust(X(q.x), Y(q.y), 12); this.fx.number(X(q.x), Y(q.y) - 160, '!', '#ff4d4d', 40); } o.sfx('logHit', { rate: 0.6 }); break; }
      case 'flee': o.sfx('survPop', { rate: 1.4 }); break;
      case 'hurt': {
        const h = hero(e.p);
        this.fx.spark(X(h.x), Y(h.y) - 80, 0xff4d4d, 10, 5);
        this.fx.number(X(h.x), Y(h.y) - 150, `-${e.dmg}`, '#ff6b6b', 24);
        o.sfx('survHurt');
        if (e.p === 0) this.cameras.main.shake(e.down ? 160 : 90, e.down ? 0.008 : 0.004);
        break;
      }
      case 'block': { const h = hero(e.p); this.fx.spark(X(h.x) + h.dir * 40, Y(h.y) - 70, 0x9fd6ff, 12, 5); o.sfx('chip', { rate: 0.7 }); break; }
      case 'jump': o.sfx('jump', { volume: 0.5 }); break;
      case 'dash': o.sfx(e.tele ? 'twelveMagic' : 'slide', { volume: 0.6 }); break;
      case 'mega': { const h = hero(e.p); this.fx.burst(X(h.x), Y(h.y) - 60, [0xffe066, 0xffffff, 0xff9a3c], 30, 8, 8); this.fx.flash(0.35); o.sfx('tankBoom', { volume: 0.6 }); this.cameras.main.shake(140, 0.007); break; }
      case 'shoot': {
        const h = hero(e.p);
        if (e.kind === 'orb') { o.sfx('twelveMagic', { rate: 1.3, volume: 0.6 }); this.fx.burst(X(h.x) + h.dir * 46, Y(h.y) - 72, [0xd6aaff, 0xffffff], 8, 3, 5); }
        else o.sfx('twelveBow', { volume: 0.55, rate: e.kind === 'knife' ? 1.3 : 1 });
        break;
      }
      case 'turn': {
        // 언데드 없애기: 둥글게 퍼지는 빛
        const x = X(e.x), y = Y(e.y);
        const sp = CLASSES.cleric.special;
        const R = sp.kind === 'turn' ? sp.radius : 230;
        this.fx.flash(0.5, 0xfffbe0);
        this.fx.beam(x, y - 300, y, 80, 0xfff0a0, 34);
        this.fx.ring(x, y, 20, R * 1.1, 0xfff0a0, 34, 14, 0.45);
        this.fx.ring(x, y, 10, R * 0.8, 0xffffff, 26, 8, 0.45);
        this.fx.streak(x - 80, y - 110, x + 80, y - 110, 0xfff0a0, 0, 12, 8);
        this.fx.streak(x, y - 190, x, y - 30, 0xfff0a0, 0, 12, 8);
        this.fx.burst(x, y - 100, [0xffffff, 0xfff0a0], 40, 7, 8, 1);
        for (const id of e.targets) { const q = foe(id); if (q) this.fx.burst(X(q.x), Y(q.y) - 60, [0xffffff, 0xfff0a0], 14, 4, 7, 2); }
        o.sfx('survLevel', { rate: 1.5 });
        break;
      }
      case 'throw': o.sfx('twelveBow', { volume: 0.6 }); break;
      case 'heal': { const h = hero(e.p); this.fx.burst(X(h.x), Y(h.y) - 60, [0x9be27a, 0xffffff], 20, 3, 6, 2); this.fx.number(X(h.x), Y(h.y) - 160, `+${e.hp}`, '#9be27a'); o.sfx('tankHeal'); break; }
      case 'cast': o.sfx('twelveMagic', { rate: 0.8 }); break;
      case 'castCancel': { const h = hero(e.p); this.fx.number(X(h.x), Y(h.y) - 170, '주문 취소', '#cfd8e3', 20); break; }
      case 'freeze': o.sfx('cutin'); this.fx.flash(0.25); break;
      case 'spell': {
        const h = hero(e.p);
        const sp = spellOf(RING_KINDS[e.k]);
        if (!sp) break;
        const targets = e.targets.map((id) => foe(id)).filter((q): q is Enemy => !!q).map((q) => ({ x: X(q.x), y: Y(q.y) - q.z / P, h: ENEMY_LOOK[q.kind].height }));
        const party = s.players.filter((q) => q.mode === 'play' && q.where === h.where).map((q) => ({ x: X(q.x), y: Y(q.y) }));
        playSpell(sp, { fx: this.fx, cam: this.cameras.main, sfx: o.sfx, cx: X(h.x), cy: Y(h.y), dir: h.dir, ex: X(e.x), ey: Y(e.y), targets, party });
        break;
      }
      case 'buff': if (e.kind === 'cloak') { const h = hero(e.p); this.fx.burst(X(h.x), Y(h.y) - 70, [0xffffff, 0xcfd8e3], 24, 4, 7, 1); this.fx.number(X(h.x), Y(h.y) - 170, '투명!', '#ffffff', 22); o.sfx('slide', { rate: 0.7 }); } break;
      case 'pick': {
        const h = hero(e.p);
        const big = e.kind === 'gem' || e.kind === 'item' || e.kind === 'holy';
        this.fx.burst(X(h.x), Y(h.y) - 40, [0xffe066, 0xffffff], big ? 12 : 6, 3, 5, 2);
        if (e.kind === 'gold' || e.kind === 'gem') this.fx.number(X(h.x), Y(h.y) - 160, `+${e.value}`, '#ffe066', 20);
        if (e.kind === 'food') this.fx.number(X(h.x), Y(h.y) - 160, `+${e.value}`, '#9be27a', 20);
        if (e.kind === 'item' && e.item) { const it = itemInfo(e.item); this.fx.number(X(h.x), Y(h.y) - 160, `${it.icon} ${it.name}`, '#ffffff', 22); }
        o.sfx(e.kind === 'food' ? 'tankHeal' : 'coin', { volume: 0.6 });
        break;
      }
      case 'break': {
        const pr = s.props.find((q) => q.id === e.prop);
        if (pr) { this.fx.burst(X(pr.x), Y(pr.y) - 40 - pr.alt, [0xc98f58, 0xe2b07a, 0x8a5a3a], 22, 6, 7, 2); this.fx.dust(X(pr.x), Y(pr.y), 10); }
        o.sfx('logHit');
        break;
      }
      case 'open': { const pr = s.props.find((q) => q.id === e.prop); if (pr) { this.fx.burst(X(pr.x), Y(pr.y) - 40 - pr.alt, [0xffe066, 0xffffff], 26, 5, 6, 2); this.fx.number(X(pr.x), Y(pr.y) - 110 - pr.alt, '🔓 열었다!', '#ffe066', 22); } o.sfx('coin'); break; }
      case 'trap': { this.fx.burst(X(e.x), Y(e.y) - 40, [0x7be38a, 0x4a8a3a, 0xff9a3c], 40, 6, 12, 1); this.cameras.main.shake(150, 0.008); o.sfx('tankBoom', { volume: 0.5 }); break; }
      case 'burn': { const pr = s.props.find((q) => q.id === e.prop); if (pr) this.fx.burst(X(pr.x), Y(pr.y) - 50, [0xff4d1a, 0xff9a3c, 0xffe066], 40, 6, 12, 2); o.sfx('tankBoom', { volume: 0.4, rate: 1.3 }); break; }
      case 'levelUp': { const h = hero(e.p); this.fx.ring(X(h.x), Y(h.y), 20, 120, 0xffe066, 40, 8); this.fx.burst(X(h.x), Y(h.y) - 60, [0xffe066, 0xffffff], 30, 4, 7, 3); this.fx.number(X(h.x), Y(h.y) - 190, `레벨 업! Lv ${e.lv}`, '#ffe066', 30); o.sfx('survLevel'); break; }
      case 'rock': o.sfx('twelveBow', { rate: 0.7, volume: 0.5 }); break;
      case 'grab': o.sfx('survHurt', { rate: 0.7 }); break;
      case 'escape': { const h = hero(e.p); this.fx.burst(X(h.x), Y(h.y) - 70, [0xffffff, 0xffe066], 16, 5, 6); this.fx.number(X(h.x), Y(h.y) - 170, '탈출!', '#ffe066', 22); o.sfx('jump'); break; }
      case 'thrown': this.cameras.main.shake(160, 0.008); o.sfx('tankBoom', { volume: 0.4 }); break;
      case 'bossWarn': o.sfx('survBossWarn', { volume: 0.7 }); break;
      case 'bossSlam': { const b = s.enemies.find((q) => BOSSES[q.kind]); const r = b ? BOSSES[b.kind]!.slam.radius : 120; this.fx.dust(X(e.x), Y(e.y), 24); this.fx.ring(X(e.x), Y(e.y), 30, r * 1.2, 0xffffff, 26, 10, 0.45); this.cameras.main.shake(300, 0.015); o.sfx('tankBigBoom'); break; }
      case 'stomp': { this.fx.ring(X(e.x), Y(e.y), 40, 700, 0xffe2a0, 40, 14, 0.3); for (let i = 0; i < 8; i++) this.fx.dust(Math.random() * W, FLOOR_TOP + Math.random() * DEPTH_PX, 3); this.cameras.main.shake(420, 0.02); o.sfx('tankBigBoom', { rate: 0.7 }); break; }
      case 'dizzy': o.sfx('survPop', { rate: 0.5 }); break;
      case 'phase': if (e.n > 0) { this.fx.flash(0.4, 0xff8080); this.cameras.main.shake(300, 0.01); this.label('phaseTxt', W / 2, 200, '보스가 화났어요!', '#ff6b6b', 34); this.time.delayedCall(1400, () => { this.labels.get('phaseTxt')?.destroy(); this.labels.delete('phaseTxt'); }); o.sfx('survBossWarn'); } break;
      case 'summon': o.sfx('twelveMagic', { rate: 0.6 }); break;
      case 'stagger': o.sfx('survPop', { rate: 0.6 }); break;
      case 'bull': o.sfx('survBossWarn', { volume: 0.5, rate: 1.3 }); break;
      case 'breath': o.sfx('tankBoom', { volume: 0.3, rate: 1.5 }); break;
      case 'push': o.sfx('logHit', { rate: 0.5 }); break;
      case 'plates': if (e.on > 0) o.sfx('chip', { rate: 1.2 }); break;
      case 'solved': this.fx.flash(0.5, 0xfff3c0); o.sfx('survLevel'); this.fx.number(W / 2, 200, '문이 열렸어요!', '#ffe066', 30); break;
      case 'bell': this.fx.ring(W / 2, FLOOR_TOP + 60, 20, 400, 0xffe066, 30, 6, 0.3); o.sfx('coin', { rate: 0.5 }); this.fx.number(W / 2, 200, '🔔 석상이 제자리로', '#ffe066', 24); break;
      case 'cursed': { const h = hero(e.p); this.fx.burst(X(h.x), Y(h.y) - 70, [0xc04dff, 0xff2040, 0x2a1040], 40, 6, 9, 1); this.fx.flash(0.4, 0xff6080); o.sfx('survBossWarn', { rate: 0.7 }); break; }
      case 'holyWeapon': { const h = hero(e.p); this.fx.beam(X(h.x), -20, Y(h.y), 120, 0xfff0a0, 60); this.fx.burst(X(h.x), Y(h.y) - 80, [0xffffff, 0xfff0a0], 50, 7, 9, 2); this.fx.flash(0.6, 0xfffbe0); o.sfx('survLevel'); break; }
      case 'feather': { const h = hero(e.p); this.fx.shards(X(h.x), Y(h.y) - 90, [0xffffff, 0xfff0e0], 30, 6, 10, 0.06); this.fx.ring(X(h.x), Y(h.y), 20, 160, 0xffffff, 40, 10); this.fx.number(X(h.x), Y(h.y) - 190, '🪶 부활!', '#ffffff', 28); o.sfx('survLevel'); break; }
      case 'manaShield': { const h = hero(e.p); this.fx.ring(X(h.x), Y(h.y) - 70, 30, 90, 0xb388ff, 40, 10, 1); this.fx.ring(X(h.x), Y(h.y), 20, PERKS.shieldPush, 0xd6aaff, 30, 8, 0.45); this.fx.number(X(h.x), Y(h.y) - 190, '🔮 마력 방패!', '#d6aaff', 26); o.sfx('twelveMagic', { rate: 0.7 }); break; }
      case 'meditate': { const h = hero(e.p); this.fx.shards(X(h.x), Y(h.y), [0x9fd6ff, 0xd6aaff], 24, 2, 7, -0.06, 60); this.fx.number(X(h.x), Y(h.y) - 190, '명상 — 주문이 다시 찼어요', '#9fd6ff', 22); o.sfx('twelveMagic', { rate: 0.5 }); break; }
      case 'pull': { const h = hero(e.p); this.fx.ring(X(h.x), Y(h.y), 10, 80, 0xffffff, 20, 6); break; }
      case 'stairs': o.sfx('jump', { rate: 0.6 }); break;
      case 'ledge': o.sfx('survBossWarn', { rate: 1.6, volume: 0.4 }); break;
      case 'room': o.sfx(e.enter ? 'twelveMagic' : 'jump', { rate: 0.7 }); this.fx.clear(); break;
      case 'arrive': o.sfx('survLevel', { rate: 1.3 }); break;
      case 'boss': this.fx.clear(); o.sfx('survBossWarn'); break;
      case 'die': o.sfx('lose'); break;
      case 'continue': { const h = hero(e.p); this.fx.ring(X(h.x), Y(h.y), 20, 140, 0xffffff, 40, 10); o.sfx('survLevel'); break; }
      case 'clear': o.sfx('survBossDown'); break;
      case 'chapter': this.fx.clear(); this.statueAt.clear(); this.setBg(chapterOf(s).bg); break;
      default: break;
    }
    void VIEW_W;
    this.opts!.event(e, s);
  }
}
