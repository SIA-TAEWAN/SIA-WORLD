/**
 * 판 그리기: 엔진 상태(run.s)만 읽어서 그린다 (규칙은 엔진에). 고정 60틱 돌리기는 Run 이, 입력은 main 이 준다.
 *
 *  - 배경: 지역 그림(1920×960)을 0.5배로 위로 올려 그리고, 아래를 바닥색으로 이어 그려 걷는 폭 156px (PRD 「걷는 폭」).
 *    TileSprite 는 쓰지 않는다 (아이폰 메모리) — 같은 그림 세 장(가운데는 좌우 뒤집어 이음매가 안 보이게)을 옮긴다.
 *  - 사람 · 요괴 · 소품 · 떨어진 것: 발 y 로 앞뒤 순서. 높이 z 는 위로 올려 그리고 그림자는 땅에.
 *  - 효과: 베기 궤적 · 불꽃 · 숫자 · 주문 연출 (fx.ts).
 */
import Phaser from 'phaser';
import {
  BOSS1, CLASSES, COMBAT, DEPTH_PX, ENEMIES, FLOOR_TOP, P, PROP_BODY, RING_KINDS, SPELL, chapterOf, type Enemy, type GameEvent, type GameState, type Hero,
} from '../rules.ts';
import {
  ART_FILL, DROP_LOOK, ENEMY_LOOK, PROP_LOOK, REGION_LOOK, SHEETS, SHOT_KEYS, animOf, bgKey, heroKey, loadRegionBg, type HeroSheet,
} from '../assets.ts';
import { Fx } from './fx.ts';
import { hiDpi } from '../ui/dpr.ts';
import type { Run, Inputs } from '../game/run.ts';

const W = 960, H = 540;
const BG_SCALE = 0.5;
/** 그림 층 */
const D_BG = 0, D_FLOOR = 1, D_WORLD = 100, D_FX = 2000, D_DIM = 3000, D_TOP = 3100;

export interface PlayOpts {
  input: () => Inputs;
  sfx: (name: string, o?: { rate?: number; volume?: number }) => void;
  event: (e: GameEvent, s: GameState) => void;
  frame: () => void;
}

export class PlayScene extends Phaser.Scene {
  run: Run | null = null;
  private opts: PlayOpts | null = null;
  private fx!: Fx;
  private bgImgs: Phaser.GameObjects.Image[] = [];
  private bgId = '';
  private floor!: Phaser.GameObjects.Graphics;
  private overlay!: Phaser.GameObjects.Graphics;
  private dim!: Phaser.GameObjects.Rectangle;
  private spellText!: Phaser.GameObjects.Text;
  private sprites = new Map<string, Phaser.GameObjects.Image | Phaser.GameObjects.Sprite>();
  private shadows = new Map<string, Phaser.GameObjects.Image>();
  private seen = new Set<string>();
  private lastX = new Map<number, number>();
  private moving = new Map<number, number>();

  constructor() { super('play'); }

  create() {
    hiDpi(this);
    this.cameras.main.setBackgroundColor('#2b2350');
    this.floor = this.add.graphics().setDepth(D_FLOOR);
    this.overlay = this.add.graphics().setDepth(D_FX - 1);
    this.dim = this.add.rectangle(W / 2, H / 2, W, H, 0x0a0618, 0.62).setDepth(D_DIM).setVisible(false);
    this.spellText = this.add.text(W / 2, 150, '', { fontFamily: 'Jua, sans-serif', fontSize: '44px', color: '#ffe066', stroke: '#2a1a10', strokeThickness: 8 }).setOrigin(0.5).setDepth(D_TOP + 10).setVisible(false);
    this.fx = new Fx(this, D_FX);
    this.sprites.clear(); this.shadows.clear(); this.bgImgs = []; this.bgId = '';
  }

  begin(run: Run, opts: PlayOpts) {
    this.run = run;
    this.opts = opts;
    this.fx.clear();
    for (const o of this.sprites.values()) o.destroy();
    for (const o of this.shadows.values()) o.destroy();
    this.sprites.clear(); this.shadows.clear();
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
      const look = REGION_LOOK[id];
      const n = this.run?.s.bossRoom ? 1 : 3;
      for (let i = 0; i < n; i++) {
        const img = this.add.image(0, 0, bgKey(id)).setOrigin(0, 0).setScale(BG_SCALE).setDepth(D_BG);
        if (i === 1) img.setFlipX(true);
        img.y = FLOOR_TOP - look.groundAt * img.height * BG_SCALE;
        this.bgImgs.push(img);
      }
    };
    const keep = Object.keys(REGION_LOOK).filter((k) => k !== id && k === chapterOf(this.run!.s).bg);
    loadRegionBg(this, id, () => make(), keep);
  }

  private drawBg(s: GameState, camPx: number) {
    const ch = chapterOf(s);
    const id = s.bossRoom ? ch.bossBg : ch.bg;
    this.setBg(id);
    const look = REGION_LOOK[id] ?? REGION_LOOK.r01;
    const iw = 1920 * BG_SCALE;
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
    if (!this.bgImgs.length) { g.fillStyle(look.floor2, 1); g.fillRect(0, FLOOR_TOP - 80, W, 80); }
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

  // ---------------- 그리기 ----------------

  private sprite(key: string, tex: string, sheet = false): Phaser.GameObjects.Image | Phaser.GameObjects.Sprite {
    let o = this.sprites.get(key);
    if (!o) {
      o = sheet ? this.add.sprite(0, 0, tex) : this.add.image(0, 0, tex);
      this.sprites.set(key, o);
    }
    this.seen.add(key);
    return o;
  }
  private shadow(key: string, x: number, y: number, w: number, alpha = 1) {
    let o = this.shadows.get(key);
    if (!o) { o = this.add.image(0, 0, 'shadow').setDepth(D_WORLD - 1); this.shadows.set(key, o); }
    o.setPosition(x, y).setScale(w / 64, Math.max(0.4, w / 64 * 0.9)).setAlpha(alpha).setVisible(true);
    this.seen.add(`sh:${key}`);
  }

  private draw() {
    const run = this.run!;
    const s = run.s;
    this.seen.clear();
    const cam = run.lerp('cam', s.camX, 0, 0).x;
    const camPx = cam / P;
    this.drawBg(s, camPx);
    const sx = (x: number) => x / P - camPx;
    const sy = (y: number) => FLOOR_TOP + y / P;
    const tick = s.tick + run.alpha;
    this.overlay.clear();
    this.overlay.setDepth(D_FX - 1);

    // 소품
    for (const pr of s.props) {
      const key = `pr${pr.id}`;
      if (pr.broken) continue;
      const look = PROP_LOOK[pr.kind];
      const o = this.sprite(key, look.key);
      const k = look.height / o.height;
      const shake = s.tick - pr.hitT < 8 ? Math.sin(tick * 2.5) * 3 : 0;
      o.setOrigin(0.5, 0.97).setScale(k).setPosition(sx(pr.x) + shake, sy(pr.y)).setDepth(D_WORLD + sy(pr.y));
      this.shadow(key, sx(pr.x), sy(pr.y), PROP_BODY[pr.kind].bw * 2.4);
    }
    // 떨어진 것
    for (const d of s.drops) {
      const key = `d${d.id}`;
      const p = run.lerp(key, d.x, d.y, d.z);
      const look = d.kind === 'food' && d.value >= 50 ? DROP_LOOK.bigFood : DROP_LOOK[d.kind];
      const o = this.sprite(key, look.key);
      const bob = d.z === 0 ? Math.sin(tick / 8 + d.id) * 2 : 0;
      const blink = d.life > 0 && d.life < 120 && Math.floor(tick / 5) % 2 === 0;
      o.setOrigin(0.5, 1).setScale(look.size / o.width).setPosition(sx(p.x), sy(p.y) - p.z / P - 2 + bob).setDepth(D_WORLD + sy(p.y)).setAlpha(blink ? 0.3 : 1);
      this.shadow(key, sx(p.x), sy(p.y), look.size * 0.8, 0.7);
    }
    // 요괴
    for (const e of s.enemies) this.drawEnemy(e, s, run, sx, sy, tick);
    // 사람
    for (const h of s.players) this.drawHero(h, s, run, sx, sy, tick);
    // 투사체
    for (const o of s.shots) {
      const key = `s${o.id}`;
      const p = run.lerp(key, o.x, o.y, o.z);
      const x = sx(p.x), y = sy(p.y) - p.z / P;
      if (o.kind === 'orb') {
        const img = this.sprite(key, 'orb');
        img.setPosition(x, y).setScale(1 + Math.sin(tick / 3) * 0.15).setDepth(D_WORLD + sy(p.y) + 1).setBlendMode(Phaser.BlendModes.ADD);
        if (Math.floor(tick) % 2 === 0) this.fx.burst(x - Math.sign(o.vx) * 8, y, [0xd6aaff, 0xffffff], 1, 1, 4);
      } else {
        const img = this.sprite(key, o.kind === 'rock' ? SHOT_KEYS.rock : SHOT_KEYS.dagger);
        img.setPosition(x, y).setScale((o.kind === 'rock' ? 30 : 28) / img.width).setRotation(tick * (o.kind === 'rock' ? 0.25 : 0.5) * Math.sign(o.vx)).setDepth(D_WORLD + sy(p.y) + 1);
      }
      this.shadow(key, x, sy(p.y), 22, 0.6);
    }
    this.drawBossWarn(s, sx, sy, tick);
    this.drawFreeze(s, sx, sy, tick);
    // 안 쓰인 것 치우기
    for (const [k, o] of this.sprites) if (!this.seen.has(k)) { o.destroy(); this.sprites.delete(k); }
    for (const [k, o] of this.shadows) if (!this.seen.has(`sh:${k}`)) { o.destroy(); this.shadows.delete(k); }
  }

  private heroFrame(h: Hero, sheet: HeroSheet, tick: number): number {
    const c = CLASSES[h.cls];
    let name = 'idle';
    let prog = 0;
    let loop = false;
    const t = h.actT;
    const air = h.z > 0;
    switch (h.act) {
      case 'atk': name = `atk${h.combo + 1}`; prog = t / c.combo[h.combo].len; break;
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
      case 'orb': name = 'special'; prog = Math.min(0.99, t / 20); break;
      case 'throw': name = 'throw'; prog = t / 20; break;
      case 'drink': name = 'potion'; prog = t / 30; break;
      case 'cast': name = h.cls === 'mage' ? 'cast' : 'item'; prog = Math.min(0.99, t / SPELL.windup); break;
      case 'castEnd': name = h.cls === 'mage' ? 'bigCast' : 'item'; prog = 0.99; break;
      case 'hurt': name = 'hurt'; prog = t / COMBAT.heroStun; break;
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

  private drawHero(h: Hero, _s: GameState, run: Run, sx: (x: number) => number, sy: (y: number) => number, tick: number) {
    const key = `p${h.idx}`;
    const p = run.lerp(key, h.x, h.y, h.z);
    const last = this.lastX.get(h.idx);
    if (last !== undefined && (last !== h.x || false)) this.moving.set(h.idx, 4);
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
    let rot = 0;
    if (sheet.fallback) {
      if (h.act === 'down' || h.act === 'dead') rot = flip ? 1.4 : -1.4;
      if (h.act === 'atk' || h.act === 'dashAtk') rot = (flip ? -1 : 1) * 0.15;
      if (h.act === 'none' && (this.moving.get(h.idx) ?? 0) > 0) y += Math.abs(Math.sin(tick / 4)) * -4;
    }
    o.setPosition(x, y).setRotation(rot).setDepth(D_WORLD + ground + 0.5);
    // 무적 깜빡임 · 순간 이동
    let alpha = 1;
    if (h.inv > 0 && h.act !== 'tele' && h.act !== 'mega' && Math.floor(tick / 3) % 2 === 0) alpha = 0.45;
    if (h.act === 'tele') alpha = h.actT < 6 ? 1 - h.actT / 6 : Math.min(1, (h.actT - 6) / 6);
    o.setAlpha(alpha);
    o.setTint(h.act === 'hurt' && h.actT < 6 ? 0xff8080 : 0xffffff);
    if (h.act === 'guard' && h.guard >= 9) o.setTint(0xc8e4ff);
    this.shadow(key, x, ground, 56, h.mode === 'play' ? 1 : 0.5);
    if (h.act === 'tele' && h.actT === 1) this.fx.burst(x, y - 70, [0xb388ff, 0xffffff], 14, 4, 6);
    if (h.act === 'tele' && h.actT === 7) this.fx.burst(x, y - 70, [0xb388ff, 0xffffff], 14, 4, 6);
    if ((h.act === 'dash' || h.act === 'slide') && Math.floor(tick) % 4 === 0) this.fx.dust(x - h.dir * 20, ground);
    this.drawSwing(h, x, y, tick);
    if (h.act === 'guard' && h.guard >= 9) {
      this.overlay.lineStyle(5, 0x9fd6ff, 0.8);
      this.overlay.beginPath();
      this.overlay.arc(x + h.dir * 34, y - 70, 54, h.dir > 0 ? -1.1 : Math.PI - 1.1, h.dir > 0 ? 1.1 : Math.PI + 1.1);
      this.overlay.strokePath();
    }
  }

  /** 베기 궤적 (맞는 틱 앞뒤로) */
  private drawSwing(h: Hero, x: number, y: number, _tick: number) {
    const c = CLASSES[h.cls];
    let at = -1, reach = 0, big = false, color = h.cls === 'mage' ? 0xd6aaff : 0xffffff;
    if (h.act === 'atk') { at = c.combo[h.combo].at; reach = c.combo[h.combo].reach; big = h.combo === 2; }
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
    const r = reach * 0.85;
    const a0 = h.act === 'upper' ? (h.dir > 0 ? 1.3 : Math.PI - 1.3) : (h.dir > 0 ? -1.2 : Math.PI + 1.2);
    const sweep = (h.act === 'upper' ? -2.2 : 2.0) * h.dir;
    const a1 = a0 + sweep * Math.min(1, k * 1.6);
    if (h.combo === 2 && h.act === 'atk') color = 0xffe066;
    g.lineStyle(big ? 16 : 11, color, 0.35 * (1 - k));
    g.beginPath(); g.arc(cx, cy, r, Math.min(a0, a1), Math.max(a0, a1)); g.strokePath();
    g.lineStyle(big ? 6 : 4, 0xffffff, 0.95 * (1 - k));
    g.beginPath(); g.arc(cx, cy, r * 0.96, Math.min(a0, a1), Math.max(a0, a1)); g.strokePath();
  }

  private drawEnemy(e: Enemy, s: GameState, run: Run, sx: (x: number) => number, sy: (y: number) => number, tick: number) {
    const key = `e${e.id}`;
    const look = ENEMY_LOOK[e.kind];
    const p = run.lerp(key, e.x, e.y, e.z);
    const x = sx(p.x), ground = sy(p.y);
    let tex = look.key;
    let frame: number | undefined;
    const hurtLook = e.st === 'hurt' || e.st === 'air' || e.st === 'down' || e.st === 'dying' || e.st === 'bStag';
    if (hurtLook && look.hit && this.textures.exists(look.hit)) tex = look.hit;
    if (look.atk && this.textures.exists(look.atk)) {
      if (e.st === 'bWarn' || e.st === 'bUp' || e.st === 'bSummon') { tex = look.atk; frame = 0; }
      else if (e.st === 'bCharge' || (e.st === 'bGap' && e.t < 20)) { tex = look.atk; frame = 1; }
    }
    const o = this.sprite(key, tex, frame !== undefined) as Phaser.GameObjects.Sprite;
    if (o.texture.key !== tex) o.setTexture(tex, frame);
    else if (frame !== undefined) o.setFrame(frame);
    const fh = frame !== undefined ? 448 : o.height || 128;
    const fill = ART_FILL[tex] ?? 0.9;
    const k = look.height / (fh * fill);
    let y = ground - p.z / P;
    let rot = 0, sxk = 1, syk = 1, alpha = 1, dx = 0;
    const t = e.t + run.alpha;
    switch (e.st) {
      case 'enter': case 'idle': case 'chase':
        y += -Math.abs(Math.sin(tick / 5 + e.id)) * 4;
        syk = 1 + Math.sin(tick / 5 + e.id) * 0.03;
        break;
      case 'turn': sxk = Math.max(0.15, Math.abs(Math.cos((t / COMBAT.turn) * Math.PI))); break;
      case 'wind': {
        const w = ENEMIES[e.kind].atk.wind;
        const q = Math.min(1, t / w);
        rot = -e.dir * 0.22 * q; sxk = 1 - 0.08 * q; syk = 1 + 0.06 * q;
        if (q > 0.85) { rot = e.dir * 0.3; dx = e.dir * 14; }
        break;
      }
      case 'recover': rot = e.dir * 0.18 * Math.max(0, 1 - t / 10); break;
      case 'hurt': dx = Math.sin(tick * 2) * 3; break;
      case 'air': rot = -e.dir * Math.min(1.4, t / 12); break;
      case 'down': rot = -e.dir * 1.45; y += 6; break;
      case 'getup': rot = -e.dir * 1.45 * Math.max(0, 1 - t / COMBAT.enemyGetup); break;
      case 'dying': rot = -e.dir * 1.45; alpha = Math.max(0, 1 - t / (e.kind === 'bigWisp' ? 120 : 40)); if (Math.floor(tick / 3) % 2) alpha *= 0.5; break;
      case 'bWarn': dx = Math.sin(tick * 1.5) * 4; y += Math.abs(Math.sin(tick / 3)) * 6; break;
      case 'bCharge': rot = e.dir * 0.12; break;
      case 'bStag': dx = Math.sin(tick * 2) * 5; break;
      default: break;
    }
    if (e.kind === 'wisp') { y += Math.sin(tick / 6 + e.id) * 6; alpha *= 0.9; }
    const flip = e.dir !== look.faces;
    o.setFlipX(flip).setOrigin(0.5, 0.95).setScale(k * sxk, k * syk).setRotation(rot).setPosition(x + dx, y).setAlpha(alpha).setDepth(D_WORLD + ground);
    o.setTint(s.tick - e.hitT < 4 && e.hitT >= 0 ? 0xffb0b0 : 0xffffff);
    if (e.kind === 'wisp') o.setBlendMode(Phaser.BlendModes.ADD);
    const d = ENEMIES[e.kind];
    const shadowAlpha = e.st === 'bAir' ? Math.min(1, 0.4 + t / BOSS1.slamWarn) : 1;
    this.shadow(key, x, ground, d.bw * 2.6, shadowAlpha);
    // 체력 막대 (맞은 뒤 3초, 보스는 정보판)
    if (e.kind !== 'bigWisp' && e.hitT >= 0 && s.tick - e.hitT < COMBAT.hpBarShow && e.st !== 'dying') {
      const bw = 46, by = y - look.height - 10;
      const g = this.overlay;
      g.fillStyle(0x2a1a10, 0.85); g.fillRoundedRect(x - bw / 2 - 2, by - 2, bw + 4, 9, 3);
      g.fillStyle(0xff4d6d, 1); g.fillRect(x - bw / 2, by, Math.max(0, bw * e.hp / e.maxHp), 5);
    }
  }

  /** 보스 예고: 돌진 줄 · 내려찍기 그림자 */
  private drawBossWarn(s: GameState, sx: (x: number) => number, sy: (y: number) => number, tick: number) {
    const g = this.overlay;
    for (const e of s.enemies) {
      if (e.kind !== 'bigWisp') continue;
      const d = ENEMIES[e.kind];
      if (e.st === 'bWarn') {
        const a = 0.25 + 0.2 * Math.sin(tick / 3);
        const y0 = sy(e.y) - d.bd - 10, hgt = (d.bd + 10) * 2;
        g.fillStyle(0xff3030, a); g.fillRect(0, y0, W, hgt);
        g.lineStyle(3, 0xff4d4d, 0.9); g.strokeRect(2, y0, W - 4, hgt);
        g.fillStyle(0xffffff, 0.9);
        const dir = e.dir;
        for (let i = 0; i < 5; i++) {
          const ax = ((i * 200 + tick * 6 * dir) % W + W) % W;
          const ay = y0 + hgt / 2;
          g.fillTriangle(ax + dir * 16, ay, ax - dir * 8, ay - 12, ax - dir * 8, ay + 12);
        }
      }
      if (e.st === 'bAir' || e.st === 'bUp') {
        const r = BOSS1.slamRadius;
        const k = e.st === 'bAir' ? Math.min(1, e.t / BOSS1.slamWarn) : 0.2;
        const x = sx(e.st === 'bAir' ? e.x : e.aimX), y = sy(e.st === 'bAir' ? e.y : e.aimY);
        g.fillStyle(0x200000, 0.25 + 0.35 * k); g.fillEllipse(x, y, r * 2 * (0.5 + 0.5 * k), r * 0.9 * (0.5 + 0.5 * k));
        g.lineStyle(4, 0xff4d4d, 0.6 + 0.4 * Math.sin(tick / 2)); g.strokeEllipse(x, y, r * 2, r * 0.9);
      }
    }
  }

  /** 주문 화면 멈춤: 어둡게 + 쓰는 사람만 밝게 + 발밑 마법진 + 주문 이름 */
  private drawFreeze(s: GameState, sx: (x: number) => number, sy: (y: number) => number, tick: number) {
    const f = s.freeze;
    const casting = s.players.find((h) => h.act === 'cast' && h.actT < SPELL.windup && h.casting >= 0);
    if (!f && !casting) { this.dim.setVisible(false); this.spellText.setVisible(false); return; }
    const h = f ? s.players[f.p] : casting!;
    const x = sx(h.x), y = sy(h.y);
    const kind = RING_KINDS[f ? f.k : h.casting];
    const color = kind === 'fireball' ? 0xff7a2a : 0x9fd6ff;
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
      // 빛 기둥 · 오르는 입자
      gr.fillStyle(color, 0.18 + 0.1 * Math.sin(tick / 2)); gr.fillRect(x - R * 0.5, 0, R, y);
      if (Math.floor(tick) % 2 === 0) this.fx.burst(x + (Math.random() - 0.5) * R * 1.6, y, [color, 0xffffff], 2, 2, 7, 3);
      this.spellText.setText(`✨ ${kind === 'fireball' ? '화염구' : '마법 화살'}!`).setVisible(true).setScale(1 + 0.15 * Math.max(0, 1 - k * 4)).setColor(kind === 'fireball' ? '#ff9a3c' : '#9fd6ff');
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
    const camPx = s.camX / P;
    const X = (x: number) => x / P - camPx;
    const Y = (y: number) => FLOOR_TOP + y / P;
    switch (e.t) {
      case 'swing': o.sfx('twelveSlash', { rate: [1, 1.12, 0.86, 1.05, 0.9, 0.95][e.n] ?? 1, volume: 0.7 }); break;
      case 'hit': {
        const x = X(e.x), y = Y(e.y) - e.z / P;
        if (e.kind === 'prop') { this.fx.spark(x, y, 0xffe2a0, 6, 3); o.sfx('step', { rate: 0.8 }); break; }
        this.fx.spark(x, y, e.down ? 0xffb347 : 0xffe066, e.down ? 16 : 10, e.down ? 7 : 5);
        this.fx.number(x, y - 30, String(e.dmg), e.down ? '#ffb347' : '#ffffff', e.down ? 30 : 24);
        o.sfx(e.down ? 'survPop' : 'twelveHurt', { volume: 0.55, rate: 1.2 });
        if (e.down) this.cameras.main.shake(80, 0.004);
        break;
      }
      case 'kill': o.sfx('survPop', { rate: 0.9 }); break;
      case 'hurt': {
        const h = s.players[e.p];
        this.fx.spark(X(h.x), Y(h.y) - 80, 0xff4d4d, 10, 5);
        this.fx.number(X(h.x), Y(h.y) - 150, `-${e.dmg}`, '#ff6b6b', 24);
        o.sfx('survHurt');
        this.cameras.main.shake(e.down ? 160 : 90, e.down ? 0.008 : 0.004);
        break;
      }
      case 'block': { const h = s.players[e.p]; this.fx.spark(X(h.x) + h.dir * 40, Y(h.y) - 70, 0x9fd6ff, 12, 5); o.sfx('chip', { rate: 0.7 }); break; }
      case 'jump': o.sfx('jump', { volume: 0.5 }); break;
      case 'dash': o.sfx(e.tele ? 'twelveMagic' : 'slide', { volume: 0.6 }); break;
      case 'mega': { const h = s.players[e.p]; this.fx.burst(X(h.x), Y(h.y) - 60, [0xffe066, 0xffffff, 0xff9a3c], 30, 8, 8); this.fx.flash(0.35); o.sfx('tankBoom', { volume: 0.6 }); this.cameras.main.shake(140, 0.007); break; }
      case 'orb': o.sfx('twelveMagic', { rate: 1.3, volume: 0.6 }); break;
      case 'throw': o.sfx('twelveBow', { volume: 0.6 }); break;
      case 'heal': { const h = s.players[e.p]; this.fx.burst(X(h.x), Y(h.y) - 60, [0x9be27a, 0xffffff], 20, 3, 6, 2); this.fx.number(X(h.x), Y(h.y) - 160, `+${e.hp}`, '#9be27a'); o.sfx('tankHeal'); break; }
      case 'cast': o.sfx('twelveMagic', { rate: 0.8 }); break;
      case 'castCancel': { const h = s.players[e.p]; this.fx.number(X(h.x), Y(h.y) - 170, '주문 취소', '#cfd8e3', 20); break; }
      case 'freeze': o.sfx('cutin'); this.fx.flash(0.25); break;
      case 'spell': {
        const h = s.players[e.p];
        const cx = X(h.x), cy = Y(h.y) - 90;
        this.fx.flash(0.85);
        this.cameras.main.shake(260, 0.012);
        if (RING_KINDS[e.k] === 'arrow') {
          o.sfx('twelveMagic', { rate: 1.5 });
          e.targets.forEach((id, i) => {
            const t = s.enemies.find((q) => q.id === id);
            if (!t) return;
            this.fx.bolt(cx, cy, X(t.x), Y(t.y) - 50 - t.z / P, 0x9fd6ff, i * 5, 26);
          });
          this.fx.burst(cx, cy, [0x9fd6ff, 0xffffff, 0xd6aaff], 40, 9, 9);
          this.fx.ring(cx, Y(h.y), 20, 160, 0x9fd6ff, 30, 8);
        } else {
          o.sfx('tankBigBoom');
          const fx = X(e.x), fy = Y(e.y);
          this.fx.burst(fx, fy - 40, [0xff4d1a, 0xff9a3c, 0xffe066, 0xffffff], 90, 12, 14, 2);
          this.fx.ring(fx, fy, 30, SPELL.fireball.radius * 1.3, 0xff9a3c, 34, 14, 0.45);
          this.fx.ring(fx, fy, 10, SPELL.fireball.radius, 0xffe066, 26, 8, 0.45);
          this.fx.bolt(cx, cy, fx, fy - 40, 0xff7a2a, 0, 14);
        }
        break;
      }
      case 'pick': {
        const h = s.players[e.p];
        const big = e.kind === 'gem' || e.kind === 'potion' || e.kind === 'dagger';
        this.fx.burst(X(h.x), Y(h.y) - 40, [0xffe066, 0xffffff], big ? 12 : 6, 3, 5, 2);
        if (e.kind === 'gold' || e.kind === 'gem') this.fx.number(X(h.x), Y(h.y) - 160, `+${e.value}`, '#ffe066', 20);
        if (e.kind === 'potion') this.fx.number(X(h.x), Y(h.y) - 160, '포션 +1', '#ff9ad5', 22);
        if (e.kind === 'dagger') this.fx.number(X(h.x), Y(h.y) - 160, `단검 +${e.value}`, '#d9e2ec', 22);
        o.sfx(e.kind === 'food' ? 'tankHeal' : 'coin', { volume: 0.6 });
        break;
      }
      case 'break': {
        const pr = s.props.find((q) => q.id === e.prop);
        if (pr) { this.fx.burst(X(pr.x), Y(pr.y) - 40, [0xc98f58, 0xe2b07a, 0x8a5a3a], 22, 6, 7, 2); this.fx.dust(X(pr.x), Y(pr.y), 10); }
        o.sfx('logHit');
        break;
      }
      case 'levelUp': { const h = s.players[e.p]; this.fx.ring(X(h.x), Y(h.y), 20, 120, 0xffe066, 40, 8); this.fx.burst(X(h.x), Y(h.y) - 60, [0xffe066, 0xffffff], 30, 4, 7, 3); this.fx.number(X(h.x), Y(h.y) - 190, `레벨 업! Lv ${e.lv}`, '#ffe066', 30); o.sfx('survLevel'); break; }
      case 'rock': o.sfx('twelveBow', { rate: 0.7, volume: 0.5 }); break;
      case 'bossWarn': o.sfx('survBossWarn', { volume: 0.7 }); break;
      case 'bossSlam': this.fx.dust(X(e.x), Y(e.y), 24); this.fx.ring(X(e.x), Y(e.y), 30, BOSS1.slamRadius * 1.2, 0xffffff, 26, 10, 0.45); this.cameras.main.shake(300, 0.015); o.sfx('tankBigBoom'); break;
      case 'summon': o.sfx('twelveMagic', { rate: 0.6 }); break;
      case 'stagger': o.sfx('survPop', { rate: 0.6 }); break;
      case 'boss': this.fx.clear(); o.sfx('survBossWarn'); break;
      case 'die': o.sfx('lose'); break;
      case 'continue': { const h = s.players[e.p]; this.fx.ring(X(h.x), Y(h.y), 20, 140, 0xffffff, 40, 10); o.sfx('survLevel'); break; }
      case 'clear': o.sfx('survBossDown'); break;
      default: break;
    }
    this.opts!.event(e, s);
  }
}
