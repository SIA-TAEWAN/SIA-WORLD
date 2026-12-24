import Phaser from 'phaser';
import { BOARD_H, BOARD_W, CELL, ROAD_W, SLOT_SIZE, type CharId } from '../data/balance';
import { BOSSES } from '../data/bosses';
import { TOWERS } from '../data/characters';
import { ENEMIES } from '../data/enemies';
import { stageBg, stageEnemies } from '../data/stages';
import { DASH } from '../game/bosses';
import { makePoint, routePos, type Route } from '../game/path';
import { AIR_LIFT, FX, PROJ, type State } from '../game/state';
import type { Run } from '../run/run';
import { COLOR, FONT, css } from '../theme';
import { phaserFx, phaserLoadFx } from '../../../../shared/pixelfx.js';

import { BG, COMMON_ART, DECO_N, PROJ_KEYS, TILE_SPAN, bossKey, enemyKey, decoKey, ensureArt, pipKey, preloadArt, tileKey, zKey } from './art';

/** pixelfx 효과 (shared/images/pixelfx, 실행 중 주소; 주인 2026-12-08 "전부 다 넣어줘"): 판의 효과가 새로 생길 때 한 번씩 겹쳐 띄운다 */
const pfxUrl = (n: string) => new URL(`shared/images/pixelfx/${n}.webp`, new URL('../../', document.baseURI)).href;
/** 오른쪽을 보는 그림을 방향 a 로: 왼쪽이면 좌우를 뒤집어 거꾸로 서지 않게 (맞은 자리 한가운데 둘레로 돈다 — center) */
const pfxAim = (a: number) => {
  const n = Math.atan2(Math.sin(a), Math.cos(a));
  return Math.abs(n) > Math.PI / 2 ? { angle: n - Math.PI * Math.sign(n), flip: true } : { angle: n, flip: false };
};
/** 판 효과 종류 → pixelfx (이름, 반지름 → 배율, 번개만: 땅에 닿는 기준점을 반지름의 몇 배 아래로 — 나머지는 그림 한가운데를 판 효과 자리에). 요괴가 많은 게임이라 한꺼번에 24개까지 */
const PFX_OF: Record<number, [string, (r: number) => number, number]> = {
  [FX.pop]: ['poof', (r) => Math.min(1.8, Math.max(0.45, r / 26)), 0],
  [FX.slash]: ['hit', (r) => Math.min(1.6, Math.max(0.4, r / 40)), 0],
  [FX.burst]: ['boom', (r) => Math.min(2.2, Math.max(0.4, r / 70)), 0],
  [FX.zap]: ['bolt', (r) => Math.max(0.35, Math.min(0.8, r / 90)), 0.2],
  [FX.puff]: ['poof', (r) => Math.min(1.8, Math.max(0.45, r / 26)), 0],
};

export interface SceneData {
  run: Run;
  /** 기준 1px(가로 720 기준)이 캔버스 몇 픽셀인가 (화면 배율 × 기기 픽셀 배율) */
  zoom: number;
  /** 화면 맨 위가 판 좌표로 몇 y 인가 (판은 위 HUD 와 아래 카드 사이 가운데에 온다) */
  offY: number;
  /** 매 프레임, 계산이 끝난 뒤 (HUD 갱신용) */
  onFrame: () => void;
}

type Img = Phaser.GameObjects.Image;

/** 움직임을 줄여 달라는 기기 설정: 흔들림 · 반동 · 여러 번 터지는 연출을 뺀다 */
const CALM = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
/** 피해 숫자: 한꺼번에 떠 있는 수 · 한 장에 새로 띄우는 수 · 떠 있는 시간(초) · 같은 요괴에 다시 띄우기까지(초) */
const NUM_MAX = 16;
const NUM_PER_FRAME = 4;
const NUM_LIFE = 0.62;
const NUM_GAP = 0.24;
/** 맞은 요괴가 뒤로 밀려 보이는 시간(초. 그리기만) */
const RECOIL = 0.13;

/** 캐릭터 그림 높이 (배치 칸보다 조금 크게) */
const CHAR_H = 86;
const CHAR_MAX_W = 84;
/** 그림 깊이 */
const D = { ground: 0, deco: 0.5, road: 1, sign: 1.5, slot: 2, range: 3, sel: 4, shadow: 5, enemy: 6, tower: 7, boss: 8, bar: 9, proj: 10, fx: 11 };

/** 같은 종류의 그림을 미리 만들어 두고 돌려 쓰는 묶음 (프레임마다 새로 만들지 않는다) */
class SpritePool {
  readonly list: Img[] = [];
  private shown = 0;
  constructor(private scene: Phaser.Scene, private key: string, private depth: number) {}
  /** i번째 그림 (없으면 만든다) */
  get(i: number): Img {
    while (this.list.length <= i) this.list.push(this.scene.add.image(0, 0, this.key).setDepth(this.depth).setVisible(false));
    return this.list[i];
  }
  /** 이번 프레임에 n개를 썼다: 나머지는 숨긴다 */
  end(n: number) {
    for (let i = n; i < this.shown; i++) this.list[i].setVisible(false);
    this.shown = n;
  }
}

/**
 * 게임 화면. 계산(game/sim.ts)의 상태를 그리기만 한다. 좌표는 계산과 같다 (판 720 × 880, 왼쪽 위가 0,0).
 * 길·배치 칸·입구/출구 표시는 처음에 한 번 그리고, 요괴·투사체·이펙트는 미리 만든 그림을 돌려 쓴다.
 */
export class GameScene extends Phaser.Scene {
  private run!: Run;
  private zoom = 1;
  /** 칸마다 마지막으로 통 튄 때 (초) */
  private bounceAt: number[] = [];
  /** 바닥 무늬의 배율 (받은 그림은 크게 만들어 줄여 쓴다) */
  private tileK = 1;
  private offY = 0;
  private onFrame!: () => void;
  private ground!: Phaser.GameObjects.TileSprite;
  private slots: Img[] = [];
  private towers: Img[] = [];
  private pips: Img[] = [];
  private charBase: number[] = [];
  private rangeG!: Phaser.GameObjects.Graphics;
  private selRing!: Img;
  private shadows!: SpritePool;
  private enemies!: SpritePool;
  private barBacks!: SpritePool;
  private barFills!: SpritePool;
  private dizzy!: SpritePool;
  private bells!: SpritePool;
  private slashKey = 'slash';
  private bellOn = false;
  private projs!: SpritePool;
  private fxs!: SpritePool;
  /** 그림 크기 (그리는 크기에 맞춰 줄이려고) */
  private texW = new Map<string, number>();
  /** 고른 칸과 사거리 (view 가 정한다). hint: 빈 칸들이 '여기에 놓을 수 있어요' 하고 통통거린다 */
  private selSlot = -1;
  private selRange = 0;
  private drawnSlot = -2;
  private drawnRange = -1;
  private hint = false;
  /** 요괴 칸마다 지난 장에 본 값 (그리기만: 피해 숫자 · 맞은 반동). uid 가 바뀌면 새 요괴 */
  private seenUid: number[] = [];
  private seenHp: number[] = [];
  private seenFlash: number[] = [];
  private seenX: number[] = [];
  private seenY: number[] = [];
  private seenMax: number[] = [];
  private dmgAcc: number[] = [];
  private numAt: number[] = [];
  private hitAt: number[] = [];
  /** 피해 숫자 (돌려 쓴다) */
  private nums: { t: Phaser.GameObjects.Text; at: number; x: number; y: number; big: boolean }[] = [];
  private numNew = 0;
  private flashes!: SpritePool;

  constructor() {
    super('game');
  }

  init(d: SceneData) {
    this.run = d.run;
    this.zoom = d.zoom;
    this.offY = d.offY;
    this.onFrame = d.onFrame;
    this.slots = [];
    this.towers = [];
    this.pips = [];
    this.charBase = [];
    this.texW.clear();
    this.selSlot = -1;
    this.drawnSlot = -2;
    this.seenUid = [];
    this.nums = [];
  }

  preload() {
    const s = this.run.state;
    // 끝없는 모드에는 모든 요괴와 보스가 차례로 나온다
    const keys = s.endless ? [...ENEMIES.map((_, i) => enemyKey(i)), ...BOSSES.map((_, i) => bossKey(i))] : stageEnemies(s.stage).map((id) => `e-${id}`);
    if (s.bossId >= 0) {
      keys.push(bossKey(s.bossId));
      // 보스가 부르는 졸개의 그림
      const kind = BOSSES[s.bossId].p.kind;
      if (kind !== undefined && !keys.includes(enemyKey(kind))) keys.push(enemyKey(kind));
    }
    keys.push(tileKey(stageBg(s.stage)), ...COMMON_ART);
    for (let n = 1; n <= DECO_N; n++) keys.push(decoKey(stageBg(s.stage), n));
    preloadArt(this, keys, s.squad.map((c) => TOWERS[c].id as CharId));
    // 그림을 못 불러와도 게임은 진행한다 (create 에서 코드 그림으로 채운다)
    this.load.on('loaderror', () => undefined);
  }

  /** 화면 크기가 바뀌었을 때 (판은 그대로, 배율과 위치만) */
  setView(zoom: number, offY: number) {
    this.zoom = zoom;
    this.offY = offY;
    this.fitCamera();
  }

  /** 고른 칸(없으면 -1)과 보여 줄 사거리(0이면 원을 그리지 않는다) */
  setSelection(slot: number, range: number) {
    this.selSlot = slot;
    this.selRange = range;
  }

  /** 빈 칸들을 통통거리게 할까 (놓을 캐릭터를 고른 상태) */
  setHint(on: boolean) {
    this.hint = on;
  }

  /** 배치·강화·되팔기 연출: 그 칸에서 고리가 퍼지고(되팔기는 흰 연기) 캐릭터가 통 튄다 */
  spark(kind: 'place' | 'upgrade' | 'sell', slot: number) {
    const s = this.run.state;
    if (slot < 0 || slot >= s.slotX.length || !this.sys.isActive()) return;
    const img = this.add.image(s.slotX[slot], s.slotY[slot], kind === 'sell' ? 'fx-wool' : 'ring').setDepth(D.fx);
    if (kind === 'sell') img.setScale(0.25).setAlpha(0.9);
    else img.setScale(0.18).setTint(kind === 'upgrade' ? COLOR.primary : COLOR.white);
    this.tweens.add({ targets: img, scale: kind === 'sell' ? 0.6 : kind === 'upgrade' ? 0.62 : 0.48, alpha: 0, duration: kind === 'upgrade' ? 460 : 360, ease: 'Cubic.easeOut', onComplete: () => img.destroy() });
    this.bounceAt[slot] = this.time.now / 1000;
    if (kind !== 'upgrade') return;
    // 강화: 고리가 한 번 더 크게 퍼지고, 별이 사방으로 튄다
    const x = s.slotX[slot];
    const y = s.slotY[slot];
    const ring = this.add.image(x, y, 'ring').setDepth(D.fx).setScale(0.12).setTint(COLOR.white).setAlpha(0.9);
    this.tweens.add({ targets: ring, scale: 0.9, alpha: 0, delay: 90, duration: 520, ease: 'Cubic.easeOut', onComplete: () => ring.destroy() });
    phaserFx(this, 'poof', x, y, { scale: 1.1, center: true, depth: D.fx + 0.5, max: 24 });
    if (CALM) return;
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2 + 0.3;
      const st = this.add.image(x, y - 20, 'fx-pop').setDepth(D.fx + 0.6).setScale(0.07).setRotation(a);
      this.tweens.add({ targets: st, x: x + Math.cos(a) * 62, y: y - 20 + Math.sin(a) * 50, scale: 0.2, rotation: a + 1.6, duration: 300, ease: 'Cubic.easeOut' });
      this.tweens.add({ targets: st, alpha: 0, scale: 0.05, delay: 300, duration: 200, onComplete: () => st.destroy() });
    }
  }

  /** 돼지가 기운을 벌었다: 그 칸에서 엽전이 떠오른다 */
  coin(slot: number) {
    const s = this.run.state;
    if (slot < 0 || slot >= s.slotX.length || !this.sys.isActive()) return;
    const img = this.add.image(s.slotX[slot], s.slotY[slot] - 30, 'fx-coin').setDepth(D.fx).setScale(0.3);
    this.tweens.add({ targets: img, y: img.y - 54, scale: 0.6, duration: 320, ease: 'Back.easeOut' });
    this.tweens.add({ targets: img, alpha: 0, delay: 520, duration: 260, onComplete: () => img.destroy() });
    this.bounceAt[slot] = this.time.now / 1000;
  }

  /** 큰 일이 생겼을 때의 연출: boss 보스 처치(흔들림 + 번쩍) · leak 요괴가 지나감(짧은 흔들림) */
  burst(kind: 'boss' | 'leak', x = BOARD_W / 2, y = BOARD_H / 2) {
    const cam = this.cameras.main;
    if (!cam || !this.sys.isActive()) return;
    if (kind === 'leak') {
      if (!CALM) cam.shake(140, 0.006);
      return;
    }
    cam.flash(220, 255, 255, 255);
    if (CALM) return;
    cam.shake(260, 0.01);
    // 보스 처치: 쓰러진 자리 둘레에서 잇달아 터지고, 마지막에 크게 한 번 (그리기만)
    const boom = (bx: number, by: number, scale: number) => {
      phaserFx(this, 'boom', bx, by, { scale, center: true, depth: D.fx + 0.6, max: 30 });
      const ring = this.add.image(bx, by, 'ring').setDepth(D.fx + 0.4).setScale(0.1 * scale).setTint(COLOR.primaryLight);
      this.tweens.add({ targets: ring, scale: 0.55 * scale, alpha: 0, duration: 380, ease: 'Cubic.easeOut', onComplete: () => ring.destroy() });
    };
    boom(x, y, 1.2);
    for (let i = 1; i <= 5; i++) {
      this.time.delayedCall(i * 110, () => {
        const a = Math.random() * Math.PI * 2;
        const d = 30 + Math.random() * 46;
        boom(x + Math.cos(a) * d, y - 20 + Math.sin(a) * d * 0.8, 0.8 + Math.random() * 0.5);
      });
    }
    this.time.delayedCall(700, () => {
      boom(x, y - 10, 2.2);
      this.cameras.main?.shake(420, 0.018);
      this.cameras.main?.flash(260, 255, 244, 194);
      for (let i = 0; i < 12; i++) {
        const a = (i / 12) * Math.PI * 2;
        const st = this.add.image(x, y - 10, 'fx-pop').setDepth(D.fx + 0.7).setScale(0.1).setRotation(a);
        this.tweens.add({ targets: st, x: x + Math.cos(a) * 150, y: y - 10 + Math.sin(a) * 120, scale: 0.3, rotation: a + 2.4, duration: 460, ease: 'Cubic.easeOut' });
        this.tweens.add({ targets: st, alpha: 0, delay: 380, duration: 240, onComplete: () => st.destroy() });
      }
    });
  }

  private fitCamera() {
    const cam = this.cameras.main;
    if (!cam) return;
    const viewH = this.scale.height / this.zoom;
    cam.setZoom(this.zoom);
    cam.centerOn(BOARD_W / 2, this.offY + viewH / 2);
    if (this.ground) this.ground.setPosition(BOARD_W / 2, this.offY + viewH / 2).setSize(BOARD_W + 16, viewH + 16);
    // 바닥 무늬를 판의 칸에 맞춘다 (코드 그림은 타일 160 = 두 칸, 받은 그림은 한 장이 네 칸)
    if (this.ground) this.ground.setTilePosition(-8 / this.tileK, (this.offY - 8) / this.tileK);
  }

  private w(key: string) {
    let v = this.texW.get(key);
    if (v === undefined) {
      v = this.textures.get(key).getSourceImage().width || 64;
      this.texW.set(key, v);
    }
    return v;
  }

  create() {
    phaserLoadFx(this, ['poof', 'hit', 'boom', 'bolt'], pfxUrl);
    this.load.start();
    const s = this.run.state;
    const bg = stageBg(s.stage);
    const squadIds = s.squad.map((c) => TOWERS[c].id as CharId);
    ensureArt(this, bg, squadIds);
    this.cameras.main.setBackgroundColor(css(BG[bg].ground));
    this.cameras.main.setRoundPixels(false);
    this.ground = this.add.tileSprite(0, 0, 16, 16, tileKey(bg)).setDepth(D.ground);
    const tileW = this.textures.get(tileKey(bg)).getSourceImage().width;
    this.tileK = tileW > 160 ? TILE_SPAN / tileW : 1;
    this.ground.setTileScale(this.tileK);
    this.fitCamera();
    this.drawDecor(s);
    this.drawBoard(s);

    // 배치 칸과 그 위의 캐릭터·강화 별 (칸마다 하나씩 미리 만든다)
    for (let i = 0; i < s.towers.length; i++) {
      const x = s.slotX[i];
      const y = s.slotY[i];
      this.slots.push(this.add.image(x, y, 'slot').setDepth(D.slot).setScale(0.5));
      this.towers.push(this.add.image(x, y, 'px').setDepth(D.tower + y / 10000).setOrigin(0.5, 0.93).setVisible(false));
      this.pips.push(this.add.image(x, y + SLOT_SIZE / 2 + 4, pipKey(1)).setDepth(D.tower + 0.5).setScale(0.72).setVisible(false));
    }
    for (const c of s.squad) {
      const src = this.textures.get(zKey(TOWERS[c].id as CharId)).getSourceImage();
      this.charBase[c] = Math.min(CHAR_H / src.height, CHAR_MAX_W / src.width);
    }
    this.rangeG = this.add.graphics().setDepth(D.range);
    this.selRing = this.add.image(0, 0, 'sel').setDepth(D.sel).setScale(0.5).setVisible(false);
    this.shadows = new SpritePool(this, 'shadow', D.shadow);
    this.enemies = new SpritePool(this, enemyKey(0), D.enemy);
    this.barBacks = new SpritePool(this, 'px', D.bar);
    this.barFills = new SpritePool(this, 'px', D.bar + 0.1);
    this.dizzy = new SpritePool(this, 'dizzy', D.bar + 0.2);
    this.projs = new SpritePool(this, PROJ_KEYS[0], D.proj);
    this.fxs = new SpritePool(this, 'ring', D.fx);
    this.flashes = new SpritePool(this, 'fx-pop', D.tower + 0.4);
    // 받은 그림(발톱 자국·방울)이 있을 때만 쓴다
    this.slashKey = this.textures.exists('fx-slash') ? 'fx-slash' : 'slash';
    this.bellOn = this.textures.exists('fx-bell');
    this.bells = new SpritePool(this, this.bellOn ? 'fx-bell' : 'ring', D.fx + 0.1);
  }

  /**
   * 길가 꾸밈 (deco-<배경>-1~4): 길 · 배치 칸에서 떨어진 빈 칸에 띄엄띄엄 놓는다. 처음에 한 번만, 길보다 아래에 그린다.
   * 그리기만 한다 (판정 없음). 자리는 스테이지의 길 모양으로 정해져서 같은 판은 늘 같은 모습이다. 그림을 못 받았으면 놓지 않는다.
   */
  private drawDecor(s: State) {
    const bg = stageBg(s.stage);
    const keys: string[] = [];
    for (let n = 1; n <= DECO_N; n++) if (this.textures.exists(decoKey(bg, n))) keys.push(decoKey(bg, n));
    if (!keys.length) return;
    /** 점 (x, y) 에서 모든 길(공중 경로 포함 — 날아가는 요괴를 가리지 않게)까지의 가장 가까운 거리 */
    const roadDist = (x: number, y: number) => {
      let best = Infinity;
      for (const r of s.routes) {
        for (let i = 0; i + 1 < r.xs.length; i++) {
          const ax = r.xs[i];
          const ay = r.ys[i];
          const dx = r.xs[i + 1] - ax;
          const dy = r.ys[i + 1] - ay;
          const len2 = dx * dx + dy * dy;
          const t = len2 > 0 ? Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / len2)) : 0;
          best = Math.min(best, Math.hypot(x - ax - dx * t, y - ay - dy * t));
        }
      }
      return best;
    };
    /** 칸 번호로 만든 0~1 (정해진 값: 같은 판은 늘 같은 자리) */
    const h01 = (a: number, b: number) => {
      let v = (Math.imul(a + 1, 374761393) ^ Math.imul(b + 1, 668265263)) >>> 0;
      v = Math.imul(v ^ (v >>> 13), 1274126177) >>> 0;
      return ((v ^ (v >>> 16)) >>> 0) / 4294967296;
    };
    const seed = Math.round(s.routes.reduce((a, r) => a + r.len, 0));
    for (let cy = 0; cy * CELL < BOARD_H; cy++) {
      for (let cx = 0; cx * CELL < BOARD_W; cx++) {
        const k = seed + cy * 31 + cx;
        if (h01(k, 1) > 0.34) continue;
        const x = (cx + 0.5) * CELL + (h01(k, 2) - 0.5) * 16;
        const y = (cy + 0.5) * CELL + (h01(k, 3) - 0.5) * 16;
        if (roadDist(x, y) < ROAD_W / 2 + 46) continue;
        let near = false;
        for (let i = 0; i < s.slotX.length && !near; i++) near = Math.abs(s.slotX[i] - x) < SLOT_SIZE / 2 + 44 && Math.abs(s.slotY[i] - y) < SLOT_SIZE / 2 + 52;
        if (near) continue;
        const key = keys[Math.floor(h01(k, 4) * keys.length)];
        const size = 58 + h01(k, 5) * 12;
        this.add
          .image(x, y, key)
          .setDepth(D.deco + y / 100000)
          .setScale(size / this.w(key))
          .setFlipX(h01(k, 6) < 0.5)
          .setAlpha(0.92);
      }
    }
  }

  /** 길 · 입구 · 출구(마을 입구): 처음에 한 번만 그린다 */
  private drawBoard(s: State) {
    const c = BG[stageBg(s.stage)];
    const g = this.add.graphics().setDepth(D.road);
    const roads = s.routes.filter((r) => !r.air);
    // 테두리를 모든 길에 먼저, 그 위에 길 바닥 (갈라지고 합쳐지는 곳이 한 덩어리로 보인다)
    const pass = (w: number, color: number) => {
      g.lineStyle(w, color, 1).fillStyle(color, 1);
      for (const r of roads) {
        for (let i = 0; i + 1 < r.xs.length; i++) g.lineBetween(r.xs[i], r.ys[i], r.xs[i + 1], r.ys[i + 1]);
        for (let i = 0; i < r.xs.length; i++) g.fillCircle(r.xs[i], r.ys[i], w / 2);
        // 판 밖에서 시작하거나 끝나는 길은 같은 방향으로 길게 늘려 그린다 (긴 화면에서 길 끝이 보이지 않게. 그리기만)
        const m = r.xs.length - 1;
        if (m >= 1) {
          ext(r.xs[0], r.ys[0], r.xs[1], r.ys[1]);
          ext(r.xs[m], r.ys[m], r.xs[m - 1], r.ys[m - 1]);
        }
      }
    };
    /** (x, y) 가 판 밖이면 (px, py) → (x, y) 방향으로 1000px 더 그린다 */
    const ext = (x: number, y: number, px: number, py: number) => {
      if (x >= 0 && x <= BOARD_W && y >= 0 && y <= BOARD_H) return;
      const len = Math.hypot(x - px, y - py);
      if (len < 1) return;
      g.lineBetween(x, y, x + ((x - px) / len) * 1000, y + ((y - py) / len) * 1000);
    };
    pass(ROAD_W + 10, COLOR.outline);
    pass(ROAD_W, c.road);
    // 길 가운데의 발자국 점
    const p = makePoint();
    g.fillStyle(c.dot, 1);
    for (const r of roads) for (let d = 20; d < r.len; d += 40) g.fillCircle(routePos(r, d, p.seg, p).x, p.y, 4);

    // 입구(요괴가 나오는 곳)와 출구(마을 입구) 표지판: 길이 판 가장자리를 지나는 자리에 세운다
    // (길 여러 개가 같은 입구·출구를 쓰면 한 번만 세운다. 공중 경로에는 세우지 않는다)
    const done = new Set<string>();
    const once = (x: number, y: number, label: string, fill: number, ink: number) => {
      const k = `${label}:${Math.round(x / 40)}:${Math.round(y / 40)}`;
      if (done.has(k)) return;
      done.add(k);
      this.sign(x, y, label, fill, ink);
    };
    for (const r of roads) {
      const a = this.edge(r, false);
      const b = this.edge(r, true);
      once(a.x, a.y, '요괴', COLOR.pink, COLOR.white);
      once(b.x, b.y, '마을', COLOR.primary, COLOR.ink);
    }
  }

  /** 길이 판 안으로 들어오는(또는 나가는) 자리에서 반 칸 안쪽 */
  private edge(r: Route, fromEnd: boolean) {
    const p = makePoint();
    const inside = (d: number) => {
      routePos(r, d, 0, p);
      return p.x >= 0 && p.x <= BOARD_W && p.y >= 0 && p.y <= BOARD_H;
    };
    let d = fromEnd ? r.len : 0;
    const stepLen = fromEnd ? -8 : 8;
    while (d >= 0 && d <= r.len && !inside(d)) d += stepLen;
    routePos(r, Math.max(0, Math.min(r.len, d + stepLen * (CELL / 16))), 0, p);
    return { x: p.x, y: p.y };
  }

  private sign(x: number, y: number, label: string, fill: number, ink: number) {
    const g = this.add.graphics().setDepth(D.sign);
    g.fillStyle(COLOR.outline, 1).fillRoundedRect(x - 34, y - 16, 68, 38, 14);
    g.fillStyle(fill, 1).fillRoundedRect(x - 34, y - 20, 68, 36, 14);
    g.lineStyle(3, COLOR.outline, 1).strokeRoundedRect(x - 34, y - 20, 68, 36, 14);
    this.add.text(x, y - 2, label, { fontFamily: FONT, fontSize: '22px', color: css(ink) }).setOrigin(0.5).setDepth(D.sign + 0.1).setResolution(Math.min(3, Math.max(1, this.zoom)));
  }

  update(time: number) {
    const run = this.run;
    run.update(time);
    const t0 = performance.now();
    const s = run.state;
    const sec = time / 1000;
    this.drawTowers(s, sec);
    this.drawSelection(s, sec);
    this.drawEnemies(s, sec);
    this.drawProjectiles(s, sec);
    this.drawFx(s);
    this.drawNums(sec);
    run.perf.drawMs = performance.now() - t0;
    this.onFrame();
  }

  private drawTowers(s: State, sec: number) {
    let shots = 0;
    for (let i = 0; i < s.towers.length; i++) {
      const tw = s.towers[i];
      const slot = this.slots[i];
      const img = this.towers[i];
      const pip = this.pips[i];
      // 보스가 멈추거나 태운 칸은 붉게 보인다
      if (tw.off > 0) slot.setTint(COLOR.pink);
      else if (slot.isTinted) slot.clearTint();
      if (tw.char < 0) {
        if (img.visible) {
          img.setVisible(false);
          pip.setVisible(false);
          slot.setTexture('slot');
        }
        // 놓을 캐릭터를 골랐으면 빈 칸이 통통거린다
        slot.setScale(this.hint ? 0.5 * (1 + Math.sin(sec * 6 + i) * 0.05) : 0.5);
        continue;
      }
      const key = zKey(TOWERS[tw.char].id as CharId);
      if (!img.visible || img.texture.key !== key) {
        img.setTexture(key).setVisible(true);
        slot.setTexture('slotOn').setScale(0.5);
      }
      const pk = pipKey(tw.lv);
      if (!pip.visible || pip.texture.key !== pk) pip.setTexture(pk).setVisible(true);
      // 공격하는 순간 겨눈 쪽으로 살짝 내밀며 늘어난다. 평소에는 숨 쉬듯 조금 움직인다
      const k = tw.since < 0.18 ? 1 - tw.since / 0.18 : 0;
      const breathe = Math.sin(sec * 3 + i * 1.7) * 0.025;
      // 놓거나 강화한 직후에는 통 튄다
      const since = sec - (this.bounceAt[i] ?? -9);
      const hop = since >= 0 && since < 0.3 ? Math.sin((since / 0.3) * Math.PI) * 0.22 : 0;
      const base = (this.charBase[tw.char] ?? 0.4) * (1 + hop);
      // 십이지 그림은 모두 오른쪽을 본다: 왼쪽을 겨눌 때는 뒤집는다
      // 처음에는 뒤로 움츠렸다가(반동) 앞으로 쭉 내민다
      const kick = CALM ? k * 0.6 : k * k * (k > 0.75 ? -1.6 : 1.5);
      img
        .setPosition(s.slotX[i] + tw.face * 11 * kick, s.slotY[i] + SLOT_SIZE / 2 - 8)
        .setScale(base * (1 - breathe + k * 0.12), base * (1 + breathe + k * 0.2 - (k > 0.75 ? 0.12 : 0)))
        .setFlipX(tw.face < 0)
        .setAlpha(tw.off > 0 ? 0.55 : 1);
      // 공격하는 순간 겨눈 쪽에서 별이 번쩍
      if (tw.since < 0.09 && tw.off <= 0) {
        const fk = tw.since / 0.09;
        this.flashes
          .get(shots++)
          .setPosition(s.slotX[i] + tw.face * 34, s.slotY[i] - 18)
          .setScale(0.16 + fk * 0.2)
          .setRotation(i * 1.3 + fk)
          .setAlpha(0.95 * (1 - fk * fk))
          .setVisible(true);
      }
      // 멈춘 캐릭터는 잿빛, 표식이 찍힌 캐릭터는 분홍, 닭의 지원을 받는 캐릭터는 그대로
      if (tw.off > 0) img.setTint(COLOR.draw);
      else if (tw.mark > 0) img.setTint(COLOR.pink);
      else if (img.isTinted) img.clearTint();
    }
    this.flashes.end(shots);
  }

  /** 피해 숫자 하나를 띄운다 (가득 찼으면 가장 오래된 것을 다시 쓴다. 큰 피해가 아니면 한 장에 NUM_PER_FRAME 개까지) */
  private number(x: number, y: number, dmg: number, big: boolean, sec: number) {
    const v = Math.round(dmg);
    if (v < 1 || (!big && this.numNew >= NUM_PER_FRAME)) return;
    this.numNew++;
    let slot = this.nums.find((n) => sec - n.at >= NUM_LIFE);
    if (!slot && this.nums.length < NUM_MAX) {
      const t = this.add.text(0, 0, '', { fontFamily: FONT, fontSize: '26px', color: css(COLOR.white), stroke: css(COLOR.outline), strokeThickness: 5 }).setOrigin(0.5).setDepth(D.fx + 1).setResolution(Math.min(3, Math.max(1, this.zoom)));
      slot = { t, at: -9, x: 0, y: 0, big: false };
      this.nums.push(slot);
    }
    if (!slot) {
      if (!big) return;
      slot = this.nums.reduce((a, b) => (b.at < a.at ? b : a));
    }
    slot.at = sec;
    slot.x = x + (Math.random() - 0.5) * 16;
    slot.y = y;
    slot.big = big;
    slot.t.setText(v.toLocaleString()).setColor(css(big ? COLOR.primary : COLOR.white));
  }

  private drawNums(sec: number) {
    this.numNew = 0;
    for (const n of this.nums) {
      const k = (sec - n.at) / NUM_LIFE;
      if (k < 0 || k >= 1) {
        if (n.t.visible) n.t.setVisible(false);
        continue;
      }
      // 통 하고 커졌다가 제 크기로, 떠오르며 사라진다
      const pop = k < 0.12 ? 0.4 + (k / 0.12) * 0.95 : k < 0.28 ? 1.35 - ((k - 0.12) / 0.16) * 0.35 : 1;
      n.t
        .setPosition(n.x, n.y - (1 - (1 - k) * (1 - k)) * (n.big ? 40 : 28))
        .setScale((n.big ? 1.35 : 0.9) * pop)
        .setAlpha(k > 0.6 ? 1 - (k - 0.6) / 0.4 : 1)
        .setVisible(true);
    }
  }

  private drawSelection(s: State, sec: number) {
    const slot = this.selSlot;
    if (slot !== this.drawnSlot || this.selRange !== this.drawnRange) {
      this.drawnSlot = slot;
      this.drawnRange = this.selRange;
      this.rangeG.clear();
      if (slot >= 0 && this.selRange > 0) {
        this.rangeG.fillStyle(COLOR.primary, 0.2).fillCircle(s.slotX[slot], s.slotY[slot], this.selRange);
        this.rangeG.lineStyle(4, COLOR.outline, 0.85).strokeCircle(s.slotX[slot], s.slotY[slot], this.selRange);
      }
      this.selRing.setVisible(slot >= 0);
      if (slot >= 0) this.selRing.setPosition(s.slotX[slot], s.slotY[slot]);
    }
    if (slot >= 0) this.selRing.setScale(0.5 * (1 + Math.sin(sec * 7) * 0.035));
  }

  private drawEnemies(s: State, sec: number) {
    let n = 0;
    let bars = 0;
    let stars = 0;
    for (let i = 0; i < s.enemyHi; i++) {
      const e = s.enemies[i];
      // 피해 숫자 · 맞은 반동 (그리기만): 지난 장보다 줄어든 체력을 모아 요괴마다 NUM_GAP 초에 한 번 띄운다
      if (!e.alive) {
        if (this.seenUid[i] >= 0) {
          // 쓰러진 요괴: 남아 있던 체력까지 마지막 숫자로
          if (e.hp <= 0) this.number(this.seenX[i], this.seenY[i], this.dmgAcc[i] + this.seenHp[i], this.dmgAcc[i] + this.seenHp[i] >= this.seenMax[i] * 0.34, sec);
          this.seenUid[i] = -1;
        }
        continue;
      }
      if (this.seenUid[i] !== e.uid) {
        this.seenUid[i] = e.uid;
        this.seenHp[i] = e.hp;
        this.seenFlash[i] = 0;
        this.dmgAcc[i] = 0;
        this.numAt[i] = -9;
        this.hitAt[i] = -9;
      }
      if (e.hp < this.seenHp[i]) this.dmgAcc[i] += this.seenHp[i] - e.hp;
      this.seenHp[i] = e.hp;
      this.seenMax[i] = e.maxHp;
      if (e.flash > 0 && this.seenFlash[i] <= 0) this.hitAt[i] = sec;
      this.seenFlash[i] = e.flash;
      // 사라진 보스는 그리지 않는다
      if (e.gone > 0) continue;
      const boss = e.boss >= 0;
      // 분신·마디는 보스 그림을 작게 그린다
      const key = boss ? bossKey(e.boss) : e.look >= 0 ? bossKey(e.look) : enemyKey(e.kind);
      const hidden = e.stealth && e.on && e.seen <= 0;
      const size = (boss ? BOSSES[e.boss].size : e.look >= 0 ? e.r * 3 : ENEMIES[e.kind].size) * (hidden ? 0.6 : 1);
      const spr = this.enemies.get(n);
      const shadow = this.shadows.get(n);
      n++;
      if (spr.texture.key !== key) spr.setTexture(key).setDepth(boss ? D.boss : D.enemy);
      // 무리가 한 줄로 겹치지 않게 요괴마다 길 가운데에서 조금씩 비켜 걷는다 (그리기만. 판정은 길 가운데)
      const off = boss ? 0 : ((e.uid * 7919) % 17) - 8;
      let x = e.x - e.dy * off;
      const y = e.y + e.dx * off;
      const sc = size / this.w(key);
      // 걷는 몸짓 (그리기만): 걸음마다 통 뛰고, 디딜 때 납작해지고, 좌우로 뒤뚱거리며 가는 쪽으로 기운다.
      // 보스는 느리고 묵직하게, 나는 요괴는 둥실둥실, 멈추거나 쓰러진 요괴는 가만히
      const still = e.stun > 0 || e.down > 0;
      const ph = e.t * (boss ? 5 : 8.5) + e.uid * 1.7;
      const stepUp = still || e.air ? 0 : Math.abs(Math.sin(ph));
      const land = still || e.air ? 0 : (1 - stepUp) * (1 - stepUp) * (1 - stepUp);
      const wob = still ? 0 : e.air ? Math.sin(ph) * 0.05 : stepUp * 0.05 - land * (boss ? 0.09 : 0.12);
      const hopY = still ? 0 : e.air ? Math.sin(ph * 0.5) * 4 : stepUp * size * (boss ? 0.05 : 0.09);
      const face = e.dx < -0.1 ? -1 : 1;
      const tilt = still || CALM ? 0 : Math.sin(ph) * (boss ? 0.05 : 0.09) + face * (boss ? 0.03 : 0.06);
      // 맞은 순간: 온 쪽으로 살짝 밀리며 움찔한다 (계산의 자리는 그대로)
      const rk = CALM ? 0 : Math.max(0, 1 - (sec - this.hitAt[i]) / RECOIL);
      const push = rk * (boss ? 3 : 6);
      x -= e.dx * push;
      const ry = -e.dy * push;
      this.seenX[i] = x;
      this.seenY[i] = y - size * 0.7 - (e.air ? AIR_LIFT : 0);
      if (this.dmgAcc[i] >= 1 && sec - this.numAt[i] >= NUM_GAP) {
        const d = this.dmgAcc[i];
        this.number(x, this.seenY[i], d, boss ? d >= e.maxHp * 0.03 : d >= e.maxHp * 0.34, sec);
        this.dmgAcc[i] = 0;
        this.numAt[i] = sec;
      }
      if (boss && BOSSES[e.boss].act === 'dash' && e.b === DASH.windup) x += Math.sin(sec * 70) * 3;
      const lift = e.air ? AIR_LIFT : 0;
      // 숨은 요괴는 작고 흐리게, 무적인 요괴는 흐리게, 쓰러진 요괴는 눕혀서
      // 길 입구(판 밖)에서 막 나온 요괴는 서서히 나타난다
      const fadeIn = e.d < 40 ? Math.max(0, e.d / 40) : 1;
      const alpha = (e.down > 0 ? 0.5 : hidden ? 0.4 : e.ghost && e.on ? 0.4 : e.look >= 0 && !boss ? 0.9 : 1) * fadeIn;
      spr
        .setPosition(x, y + ry - size * 0.12 - lift - hopY - size * wob * 0.5)
        .setScale(sc * (1 - wob) * (1 - rk * 0.14), sc * (1 + wob) * (1 + rk * 0.1))
        .setFlipX(e.dx < -0.1)
        .setRotation(e.down > 0 ? Math.PI / 2 : tilt - face * rk * 0.18)
        .setAlpha(alpha)
        .setVisible(true);
      // 맞은 순간만 아주 짧게 하얗게 (game/core.ts 의 FLASH_ON · FLASH_GAP: 집중 공격을 받아도 그림이 대부분 보인다)
      if (e.flash > 0) spr.setTintFill(COLOR.white);
      else if (e.stun > 0) spr.setTint(COLOR.skyMid);
      else if (e.dotT > 0) spr.setTint(COLOR.win);
      else if (e.slowT > 0) spr.setTint(COLOR.skyMid);
      else if (e.armor >= 1) spr.setTint(COLOR.draw);
      else if (e.armor > 0.3) spr.setTint(COLOR.emptyLine);
      else if (boss && BOSSES[e.boss].act === 'dash' && e.b === DASH.dash) spr.setTint(COLOR.primaryLight);
      else if (e.rush > 0) spr.setTint(COLOR.primaryLight);
      else if (spr.isTinted) spr.clearTint();
      const shK = e.air || still ? 1 : 1 - stepUp * 0.18;
      shadow.setPosition(x, y + size * 0.28).setScale((size / 96) * shK, (size / 110) * shK).setAlpha(0.22 * fadeIn).setVisible(true);
      // 체력 바: 다친 요괴와 보스만
      if (boss || e.hp < e.maxHp) {
        const w = boss ? 96 : 40;
        const k = Math.max(0, e.hp / e.maxHp);
        const by = y - size * 0.62 - lift;
        this.barBacks.get(bars).setPosition(x, by).setDisplaySize(w + 6, boss ? 14 : 10).setTint(COLOR.outline).setAlpha(fadeIn).setVisible(true);
        this.barFills.get(bars).setOrigin(0, 0.5).setPosition(x - w / 2, by).setDisplaySize(w * k, boss ? 8 : 5).setTint(k < 0.35 ? COLOR.lose : boss ? COLOR.pink : COLOR.win).setAlpha(fadeIn).setVisible(true);
        bars++;
      }
      if (e.stun > 0) this.dizzy.get(stars++).setPosition(x, y - size * 0.8 - lift).setScale(0.55).setRotation(sec * 5).setVisible(true);
    }
    this.enemies.end(n);
    this.shadows.end(n);
    this.barBacks.end(bars);
    this.barFills.end(bars);
    this.dizzy.end(stars);
  }

  private drawProjectiles(s: State, sec: number) {
    const list = s.projectiles.items;
    const n = s.projectiles.n;
    for (let i = 0; i < n; i++) {
      const pr = list[i];
      const spr = this.projs.get(i);
      const key = PROJ_KEYS[pr.kind] ?? PROJ_KEYS[0];
      if (spr.texture.key !== key) spr.setTexture(key);
      // 공중 요괴를 겨눈 투사체는 날아가는 동안 띄운 그림 높이로 조금씩 올라간다 (그리기만. 판정은 길 위 자리)
      let ly = 0;
      if (pr.kind !== PROJ.cake && pr.target >= 0) {
        const e = s.enemies[pr.target];
        if (e && e.air && e.uid === pr.uid) {
          const all = Math.hypot(pr.tx - pr.sx, pr.ty - pr.sy);
          const left = Math.hypot(pr.tx - pr.x, pr.ty - pr.y);
          ly = AIR_LIFT * (all > 1 ? Math.max(0, Math.min(1, 1 - left / all)) : 1);
        }
      }
      if (pr.kind === PROJ.cake) {
        // 포물선: 가운데에서 가장 높이 뜨고 조금 커 보인다
        const h = Math.sin(Math.PI * Math.min(1, pr.t / pr.dur));
        spr.setPosition(pr.x, pr.y - h * 70).setScale(0.5 * (1 + h * 0.4)).setRotation(sec * 6).setFlipX(false).setVisible(true);
      } else if (pr.kind === PROJ.arrow || pr.kind === PROJ.feather) {
        // 화살·깃털은 나는 쪽(공중 요괴면 띄운 그림 쪽)을 본다
        const aimY = ly > 0 ? pr.ty - AIR_LIFT : pr.ty;
        spr.setPosition(pr.x, pr.y - ly).setScale(0.5).setRotation(Math.atan2(aimY - (pr.y - ly), pr.tx - pr.x)).setFlipX(false).setVisible(true);
      } else if (pr.kind === PROJ.puppy) {
        // 강아지 그림은 오른쪽으로 달린다: 왼쪽으로 갈 때는 뒤집는다
        spr.setPosition(pr.x, pr.y - ly - Math.abs(Math.sin(sec * 14)) * 6).setScale(0.55).setRotation(0).setFlipX(pr.tx < pr.x).setVisible(true);
      } else spr.setPosition(pr.x, pr.y - ly).setScale(0.5).setRotation(pr.kind === PROJ.venom ? 0 : sec * 18).setFlipX(false).setVisible(true);
    }
    this.projs.end(n);
  }

  /** 판 효과마다 지난 장에 본 [지난 시간, 길이] (효과는 풀에서 다시 쓴다) */
  private pfxSeen = new WeakMap<object, [number, number]>();

  private drawFx(s: State) {
    const list = s.fx.items;
    const n = s.fx.n;
    for (let i = 0; i < n; i++) {
      const f = list[i];
      // 풀에서 다시 쓰는 효과: 지난 시간(maxLife - life)이 줄었거나 길이가 바뀌었으면 새 효과
      const age = f.maxLife - f.life;
      const last = this.pfxSeen.get(f);
      this.pfxSeen.set(f, [age, f.maxLife]);
      if (last && age >= last[0] && f.maxLife === last[1]) continue;
      const m = PFX_OF[f.kind];
      // 보스 둘레로 퍼지는 큰 번개 고리(간헐천 등)는 번개 그림이 발밑 아래로 내려가 버리므로 고리만 그린다
      if (m && !(f.kind === FX.zap && f.r > 80)) phaserFx(this, m[0], f.x, f.y + f.r * m[2], { scale: m[1](f.r), center: f.kind !== FX.zap, ...(f.kind === FX.slash ? pfxAim(f.a) : {}), depth: D.fx + 0.5, max: 24 });
    }
    let bells = 0;
    for (let i = 0; i < n; i++) {
      const f = list[i];
      const spr = this.fxs.get(i);
      const k = 1 - f.life / f.maxLife; // 0 → 1
      let key = 'ring';
      let sc = (f.r * 2) / 242;
      let tint: number = COLOR.white;
      let alpha = 1 - k;
      let rot = 0;
      switch (f.kind) {
        case FX.pulse:
          // 소의 방울: 노란 고리가 사거리까지 퍼진다
          tint = COLOR.primary;
          sc *= 0.25 + k * 0.75;
          alpha = 0.9 * (1 - k * k);
          break;
        case FX.slash:
          // 호랑이·고양이의 발톱 자국 (받은 그림이 있으면 그것, 없으면 코드 그림)
          key = this.slashKey;
          sc = (f.r * 2.2) / 256;
          rot = f.a;
          alpha = 1 - k * k;
          break;
        case FX.burst:
          // 달떡이 터진 자리
          key = 'disc';
          sc = ((f.r * 2) / 252) * (0.5 + k * 0.5);
          tint = COLOR.primaryLight;
          alpha = 0.75 * (1 - k);
          break;
        case FX.pop:
          // 요괴가 쓰러진 자리: 별 모양으로 번쩍
          key = 'fx-pop';
          sc = ((f.r * 3.2) / 192) * (0.55 + k * 0.6);
          alpha = 1 - k * k;
          rot = f.x * 0.7;
          break;
        case FX.leak:
        case FX.zap:
          tint = COLOR.pink;
          sc *= 0.3 + k * 0.9;
          break;
        case FX.cloud:
          // 양털 구름: 사거리만 한 흰 원이 옅게 깔린다
          key = 'disc';
          sc = (f.r * 2) / 252;
          alpha = 0.3 * (1 - k * k);
          break;
        case FX.puff:
          key = 'fx-wool';
          sc = ((f.r * 2.2) / 192) * (0.5 + k * 0.6);
          alpha = 0.85 * (1 - k);
          break;
        case FX.beam:
          key = 'beam';
          rot = f.a;
          alpha = 1 - k * k;
          break;
      }
      if (spr.texture.key !== key) spr.setTexture(key);
      if (f.kind === FX.beam) {
        // 광선: 손에서 사거리 끝까지 (그림의 왼쪽 끝이 손)
        spr.setOrigin(0, 0.5).setPosition(f.x, f.y).setScale((f.r * Math.min(1, k * 5 + 0.4)) / 256, 0.6).setRotation(rot).clearTint().setAlpha(alpha).setVisible(true);
        continue;
      }
      spr.setOrigin(0.5, 0.5).setPosition(f.x, f.y).setScale(sc).setRotation(rot).setTint(f.kind === FX.slash && key === 'fx-slash' ? COLOR.white : tint).setAlpha(alpha).setVisible(true);
      // 소의 방울: 고리가 퍼지는 동안 방울 그림이 흔들리며 떠오른다
      if (f.kind === FX.pulse && this.bellOn) {
        this.bells
          .get(bells++)
          .setPosition(f.x, f.y - 46 - k * 16)
          .setScale(0.55 * (k < 0.15 ? k / 0.15 : 1))
          .setRotation(Math.sin(k * 18) * 0.35)
          .setAlpha(1 - k * k)
          .setVisible(true);
      }
    }
    this.fxs.end(n);
    this.bells.end(bells);
  }
}
