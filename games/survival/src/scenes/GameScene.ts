import Phaser from 'phaser';
import { ARENA, PLAYER } from '../data/balance';
import { ENEMIES } from '../data/enemies';
import { WEAPONS } from '../data/weapons';
import { bossWinding } from '../game/bosses';
import { isMaxLevel } from '../game/weapons';
import { FX, MODE, PROJ, ZONE, type State } from '../game/state';
import { eachObstacle } from '../game/terrain';
import type { Run } from '../run/run';
import { COLOR, css } from '../theme';
import { fxDuration, phaserFx, phaserLoadFx } from '../../../../shared/pixelfx.js';

import { ATLAS, BOSS_DRAW, ENEMY_DRAW, ITEM_KEYS, MAP_BG, NUM_FONT, PROJ_KEYS, SIDE_CELL, SIDE_FEET, SIDE_FRAMES, bossKey, enemyKey, ensureArt, obstacleKey, inAtlas, preloadArt, sideKey, sideStand, tileKey, zKey } from './art';

/** pixelfx 효과 (shared/images/pixelfx, 실행 중 주소; 주인 2026-12-08 "전부 다 넣어줘"): 판의 효과가 새로 생길 때 한 번씩 겹쳐 띄운다 */
const pfxUrl = (n: string) => new URL(`shared/images/pixelfx/${n}.webp`, new URL('../../', document.baseURI)).href;
/** 판 효과 종류 → pixelfx (이름, 반지름 → 배율). 요괴가 많은 게임이라 한꺼번에 24개까지 */
const PFX_OF: Record<number, [string, (r: number) => number]> = {
  [FX.slash]: ['claw', (r) => Math.min(1.8, Math.max(0.5, r / 38))],
  [FX.puff]: ['poof', (r) => Math.min(1.8, Math.max(0.45, r / 28))],
  [FX.burst]: ['boom', (r) => Math.min(2.2, Math.max(0.4, r / 80))],
  [FX.shock]: ['blunt', (r) => Math.min(1.8, Math.max(0.5, r / 38))],
};

export interface SceneData {
  run: Run;
  /** 기준 1px(가로 720 기준)이 캔버스 몇 픽셀인가 (화면 배율 × 기기 픽셀 배율) */
  zoom: number;
  /** 피해 숫자를 보여 줄까 (설정) */
  showNumbers: () => boolean;
  /** 매 프레임, 계산이 끝난 뒤 (HUD 갱신용) */
  onFrame: () => void;
}

type Img = Phaser.GameObjects.Image;

/** 캐릭터 그림 높이 (판정 원 지름 32보다 넉넉하게) */
/** 코드로 그린 아이템 그림의 칸 크기 (ITEM_KEYS 순서). 아이템의 화면 크기 기준 */
const ITEM_BOX = [48, 48, 48, 48, 64, 64, 64, 96];
const CHAR_H = 92;
const CHAR_MAX_W = 96;
/** 옆모습 시트로 그릴 때 서 있는 키 (옆모습은 전신 그림보다 폭이 좁아서, 전신 그림 92 보다 조금 크게 해야 비슷해 보인다) */
const SIDE_CHAR_H = 94;
/** 달리기 칸 하나를 넘기는 이동 거리 (px) — 기본 속도 190 이면 초당 약 11칸 */
const SIDE_STEP = 17;
/** 맞았을 때 맞기 칸을 보여 주는 시간 (초, 무적 0.6초 가운데 앞부분) */
const HURT_SEC = 0.3;
/** 그림 깊이 */
const D = { ground: 0, water: 0.5, zone: 1, aura: 2, item: 3, wall: 3.5, edge: 3.8, enemy: 4, boss: 5, ring: 6, fog: 7, player: 8, proj: 9, fx: 10, bar: 11, num: 12 };
/** 황천길 안개: 흘러가는 두 겹(속도 · 방향 · 짙기)과 화면 가장자리의 짙은 안개 */
const FOG = { layers: [{ alpha: 0.6, speed: [22, 3], par: 0.85, sx: 2.4, sy: 1.6 }, { alpha: 0.45, speed: [-14, 2], par: 0.7, sx: 1.5, sy: 1.1 }], edge: 0.9, breathe: 0.15 };
/**
 * 맵 끝의 담 (ARENA): 담 너머를 덮는 어두운 판(DESIGN.md 의 --dim: --outline 55%) + 맵마다 다른 색의 담장 띠와 기둥.
 * 들판 나무 울타리 · 대나무 숲 대울타리 · 달빛 궁궐 붉은 담 · 황천길 돌담. 한 번만 그리는 Graphics 하나 (큰 그림·캔버스를 새로 만들지 않는다)
 */
const EDGE = { dim: 0.55, band: 18, post: 26, gap: 84, line: 4, beyond: 2400 };
const EDGE_TINT: Record<string, number> = { field: COLOR.inkSoft, bamboo: COLOR.win, palace: COLOR.lose, underworld: COLOR.draw };
/** 지대 색 (state.ts 의 ZONE 순서): 독안개 · 예고 · 독 · 불길 · 물기둥 · 양털 구름 · 말발굽 */
const ZONE_TINT = [COLOR.win, COLOR.pink, COLOR.draw, COLOR.lose, COLOR.teamA, COLOR.white, COLOR.inkSoft, COLOR.primary];
/** 두 색을 섞는다 (t: b 쪽으로 얼마나) */
const mix = (a: number, b: number, t: number) => {
  const ch = (sh: number) => Math.round(((a >> sh) & 255) * (1 - t) + ((b >> sh) & 255) * t);
  return (ch(16) << 16) | (ch(8) << 8) | ch(0);
};
/**
 * 헬 모드의 색 (DESIGN.md 의 --pink 와 어두운 갈색 --outline 만 섞어 쓴다. 그림에 곱해진다):
 *   바닥·장애물만 검붉게 어둡게, 요괴·보스는 약한 붉은 기운만. 내 캐릭터·투사체·아이템·숫자는 그대로라 대비로 더 잘 보인다
 */
const HELL_TINT = {
  // 바닥·장애물: 검붉은 갈색으로 크게 어둡게 (밝은 캐릭터·요괴가 대비로 살아난다)
  ground: mix(COLOR.pink, COLOR.outline, 0.52),
  // 요괴·보스: 아주 약한 붉은 기운만 (윤곽·눈은 또렷하게)
  enemy: mix(COLOR.pink, COLOR.white, 0.78),
  boss: mix(COLOR.pink, COLOR.white, 0.7),
};

/** 같은 종류의 그림을 미리 만들어 두고 돌려 쓰는 묶음 (프레임마다 새로 만들지 않는다) */
class SpritePool {
  readonly list: Img[] = [];
  private shown = 0;
  /** key: 텍스처 이름. 그 이름이 그림 묶음(ATLAS) 안에 있으면 묶음의 그 칸으로 만든다 */
  constructor(private scene: Phaser.Scene, private key: string, private depth: number) {}
  /** i번째 그림 (없으면 만든다) */
  get(i: number): Img {
    const atlas = this.list.length <= i && inAtlas(this.scene, this.key);
    while (this.list.length <= i) this.list.push((atlas ? this.scene.add.image(0, 0, ATLAS, this.key) : this.scene.add.image(0, 0, this.key)).setDepth(this.depth).setVisible(false));
    return this.list[i];
  }
  /** 이번 프레임에 n개를 썼다: 나머지는 숨긴다 */
  end(n: number) {
    for (let i = n; i < this.shown; i++) this.list[i].setVisible(false);
    this.shown = n;
  }
}

/**
 * 게임 화면. 계산(game/sim.ts)의 상태를 그리기만 한다. 좌표는 계산과 같고, 카메라가 내 캐릭터를 따라다닌다.
 * 그림: 요괴 · 보스 · 바닥 타일은 한 장씩, 투사체 · 아이템 · 장애물은 그림 묶음(ATLAS) 한 장 (art.ts, ASSETS.md). 범위 이펙트와 못 불러온 그림은 코드로 그린다.
 */
export class GameScene extends Phaser.Scene {
  private run!: Run;
  private zoom = 1;
  private showNumbers!: () => boolean;
  private onFrame!: () => void;
  private ground!: Phaser.GameObjects.TileSprite;
  /** 황천길 안개 (다른 맵에서는 비어 있다) */
  private fog: Phaser.GameObjects.TileSprite[] = [];
  private fogEdge: Phaser.GameObjects.Image | null = null;
  private player!: Img;
  private outline: Img[] = [];
  private ring!: Img;
  private shadow!: Img;
  private hpBack!: Phaser.GameObjects.Rectangle;
  private hpFill!: Phaser.GameObjects.Rectangle;
  private charBase = 1;
  private stride = 0;
  /** 옆모습 동작 시트로 그리나 (못 읽었으면 false: 전신 그림 한 장을 통통·기울여 움직인다) */
  private sideSheet = false;
  /** 맞기 칸을 보여 줄 남은 시간(초) · 바로 앞 그림의 체력 (줄었으면 맞은 것) */
  private hurtT = 0;
  private lastHp = 0;
  private enemies!: SpritePool;
  private projs!: SpritePool;
  private zones!: SpritePool;
  private zoneCores!: SpritePool;
  private auras!: SpritePool;
  private items!: SpritePool;
  private fxs!: SpritePool;
  private obstacles!: SpritePool;
  private obN = 0;
  private obW = 128;
  /** 레벨업·진화 때 내 둘레로 퍼지는 고리 (남은 시간) */
  private glow!: Img;
  private glowT = 0;
  private glowTint: number = COLOR.primary;
  private nums: Phaser.GameObjects.BitmapText[] = [];
  private numShown = 0;
  /** 그림 크기 (판정 반지름에 맞춰 줄이려고) */
  private texW = new Map<string, number>();
  /** 그림 묶음(ATLAS)에 들어 있는 이름 (create 에서 채운다. 못 불러왔으면 비어 있다) */
  private atlasKeys = new Set<string>();

  constructor() {
    super('game');
  }

  init(d: SceneData) {
    this.run = d.run;
    this.zoom = d.zoom;
    this.showNumbers = d.showNumbers;
    this.onFrame = d.onFrame;
    this.outline = [];
    this.nums = [];
    this.numShown = 0;
    this.texW.clear();
  }

  preload() {
    preloadArt(this, this.run.state.char.id, this.run.state.map.id);
    // 그림을 못 불러와도 게임은 진행한다 (create에서 코드 그림으로 채운다)
    this.load.on('loaderror', () => undefined);
  }

  /**
   * 큰 일이 생겼을 때의 연출: level 레벨업(노란 고리) · evolve 진화·부활(분홍 고리 + 번쩍) · boss 보스 처치(흔들림 + 번쩍)
   */
  burst(kind: 'level' | 'evolve' | 'boss') {
    const cam = this.cameras.main;
    if (!cam) return;
    if (kind === 'boss') {
      cam.shake(320, 0.012);
      cam.flash(220, 255, 255, 255);
      return;
    }
    this.glowT = 0.55;
    this.glowTint = kind === 'level' ? COLOR.primary : COLOR.pink;
    if (kind === 'evolve') cam.flash(260, 255, 224, 102);
  }

  /** 화면 크기가 바뀌었을 때 (판은 그대로, 배율만) */
  setZoom(zoom: number) {
    this.zoom = zoom;
    this.cameras.main?.setZoom(zoom);
    this.fitGround();
  }

  private viewW() {
    return this.scale.width / this.zoom;
  }
  private viewH() {
    return this.scale.height / this.zoom;
  }

  private fitGround() {
    if (this.ground) this.ground.setSize(this.viewW() + 8, this.viewH() + 8);
    for (const f of this.fog) f.setSize((this.viewW() + 8) / f.scaleX, (this.viewH() + 8) / f.scaleY);
    this.fogEdge?.setDisplaySize(this.viewW() + 8, this.viewH() + 8);
  }

  /** 안개 무늬 (256 이어 붙는 무늬: 부드러운 덩어리를 가장자리 너머까지 겹쳐 그린다) · 가장자리 안개 (가운데가 맑은 둥근 무늬) */
  private makeFog() {
    const fogRgb = (n: number) => `${(n >> 16) & 255},${(n >> 8) & 255},${n & 255}`;
    if (!this.textures.exists('fog-tile')) {
      // 이어 붙는 구름 결: 주기가 맞는 값 노이즈를 여러 겹(fBm) 더해 몽글몽글한 안개 덩어리와 잔결을 만든다
      const N = 256;
      let seed = 7;
      const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
      const grid = (n: number) => Array.from({ length: n * n }, rnd);
      const octaves = [4, 8, 16, 32, 64].map((n) => ({ n, g: grid(n) }));
      const smooth = (t: number) => t * t * (3 - 2 * t);
      const sample = (o: { n: number; g: number[] }, x: number, y: number) => {
        const fx = (x / N) * o.n;
        const fy = (y / N) * o.n;
        const x0 = Math.floor(fx);
        const y0 = Math.floor(fy);
        const tx = smooth(fx - x0);
        const ty = smooth(fy - y0);
        const at = (a: number, b: number) => o.g[((b % o.n) * o.n + (a % o.n))];
        const a = at(x0, y0) + (at(x0 + 1, y0) - at(x0, y0)) * tx;
        const b = at(x0, y0 + 1) + (at(x0 + 1, y0 + 1) - at(x0, y0 + 1)) * tx;
        return a + (b - a) * ty;
      };
      const weights = [0.5, 0.25, 0.13, 0.07, 0.05];
      const cv = document.createElement('canvas');
      cv.width = cv.height = N;
      const g = cv.getContext('2d')!;
      const img = g.createImageData(N, N);
      const w = COLOR.white;
      for (let y = 0; y < N; y++) {
        for (let x = 0; x < N; x++) {
          let v = 0;
          octaves.forEach((o, k) => (v += sample(o, x, y) * weights[k]));
          // 옅은 곳은 비우고(맑은 틈) 짙은 곳은 부드럽게 차오르게
          const t = Math.min(1, Math.max(0, (v - 0.42) / 0.3));
          const i4 = (y * N + x) * 4;
          img.data[i4] = (w >> 16) & 255;
          img.data[i4 + 1] = (w >> 8) & 255;
          img.data[i4 + 2] = w & 255;
          img.data[i4 + 3] = Math.round(smooth(t) * 235);
        }
      }
      g.putImageData(img, 0, 0);
      this.textures.addCanvas('fog-tile', cv);
    }
    if (!this.textures.exists('fog-edge')) {
      const cv = document.createElement('canvas');
      cv.width = cv.height = 256;
      const g = cv.getContext('2d')!;
      // 가운데(내 둘레)는 맑고, 멀수록 짙어져 화면 끝은 거의 하얗게 묻힌다
      const gr = g.createRadialGradient(128, 128, 50, 128, 128, 182);
      gr.addColorStop(0, `rgba(${fogRgb(COLOR.white)},0)`);
      gr.addColorStop(0.45, `rgba(${fogRgb(COLOR.white)},0.18)`);
      gr.addColorStop(0.8, `rgba(${fogRgb(COLOR.white)},0.7)`);
      gr.addColorStop(1, `rgba(${fogRgb(COLOR.white)},0.97)`);
      g.fillStyle = gr;
      g.fillRect(0, 0, 256, 256);
      this.textures.addCanvas('fog-edge', cv);
    }
    this.fog = FOG.layers.map((l) => this.add.tileSprite(0, 0, 16, 16, 'fog-tile').setScale(l.sx, l.sy).setAlpha(l.alpha).setDepth(D.fog));
    this.fogEdge = this.add.image(0, 0, 'fog-edge').setAlpha(FOG.edge).setDepth(D.fog);
    this.fitGround();
  }

  /** 안개를 화면에 맞추고 흘려보낸다 (바닥보다 느리게 따라와 떠 있는 것처럼) */
  private moveFog(x: number, y: number, sec: number) {
    this.fog.forEach((f, i) => {
      const l = FOG.layers[i];
      f.setPosition(x, y);
      f.tilePositionX = (x * l.par + sec * l.speed[0]) / l.sx;
      f.tilePositionY = (y * l.par + sec * l.speed[1]) / l.sy;
      f.setAlpha(l.alpha * (1 + FOG.breathe * Math.sin(sec * 0.6 + i * 2)));
    });
    this.fogEdge?.setPosition(x, y);
  }

  /** 그림의 폭 (묶음 안의 그림은 그 칸의 폭) */
  private w(key: string) {
    let v = this.texW.get(key);
    if (v === undefined) {
      v = (inAtlas(this, key) ? this.textures.getFrame(ATLAS, key).width : this.textures.get(key).getSourceImage().width) || 64;
      this.texW.set(key, v);
    }
    return v;
  }

  /** 그림을 바꾼다: 묶음(ATLAS) 안에 있으면 그 칸으로, 없으면 그 이름의 텍스처(코드 그림)로 */
  private setTex(spr: Img, key: string) {
    if (this.atlasKeys.has(key)) {
      if (spr.frame.name !== key || spr.texture.key !== ATLAS) spr.setTexture(ATLAS, key);
    } else if (spr.texture.key !== key) spr.setTexture(key);
  }

  create() {
    phaserLoadFx(this, ['claw', 'poof', 'boom', 'blunt'], pfxUrl);
    this.load.start();
    const s = this.run.state;
    ensureArt(this, s.char.id, s.map.id);
    this.atlasKeys.clear();
    for (const k of [...PROJ_KEYS, ...ITEM_KEYS, 'ob-scatter', 'ob-walls', 'ob-pools']) if (inAtlas(this, k)) this.atlasKeys.add(k);
    const cam = this.cameras.main;
    cam.setZoom(this.zoom);
    cam.setBackgroundColor(css(MAP_BG[s.map.id] ?? COLOR.skyMid));
    cam.setRoundPixels(false);

    // 바닥: 타일 무늬가 캐릭터를 따라 흘러서 움직임이 보인다
    this.ground = this.add.tileSprite(0, 0, 16, 16, tileKey(s.map.id)).setDepth(D.ground);
    if (s.hell) this.ground.setTint(HELL_TINT.ground);
    this.fitGround();
    if (s.map.id === 'underworld') this.makeFog();
    this.drawEdge(s);

    this.zones = new SpritePool(this, 'disc', D.zone);
    this.zoneCores = new SpritePool(this, 'disc', D.zone);
    this.auras = new SpritePool(this, 'disc', D.aura);
    this.items = new SpritePool(this, ITEM_KEYS[0], D.item);
    this.enemies = new SpritePool(this, enemyKey(0), D.enemy);
    this.projs = new SpritePool(this, PROJ_KEYS[0], D.proj);
    this.fxs = new SpritePool(this, 'ring', D.fx);
    // 장애물: 물길은 바닥에 깔리고, 대나무·담은 아이템 위·요괴 아래에 선다
    this.obstacles = new SpritePool(this, obstacleKey(s.map.terrain.kind === 'none' ? 'scatter' : s.map.terrain.kind), s.map.terrain.kind === 'pools' ? D.water : D.wall);

    // 내 캐릭터: 발밑 원 + 흰 테두리(같은 그림을 흰색으로 네 방향에 겹침) + 그림. 적이 많아도 잘 보이게 가장 위에 그린다
    this.shadow = this.add.image(0, 0, 'shadow').setAlpha(0.25).setDepth(D.ring);
    this.ring = this.add.image(0, 0, 'pring').setDepth(D.ring).setScale((PLAYER.r * 2 + 20) / 128);
    // 옆모습 동작 시트가 있으면 그것으로 (칸 0 서기 · 1~4 달리기 · 7 맞기), 없으면 전신 그림 한 장
    const side = sideKey(s.char.id);
    this.sideSheet = this.textures.exists(side) && this.textures.get(side).has(String(SIDE_FRAMES.hurt));
    const key = this.sideSheet ? side : zKey(s.char.id);
    const frame = this.sideSheet ? SIDE_FRAMES.idle : undefined;
    const oy = this.sideSheet ? SIDE_FEET / SIDE_CELL : 0.9;
    if (this.sideSheet) this.charBase = SIDE_CHAR_H / sideStand(s.char.id);
    else {
      const src = this.textures.get(key).getSourceImage();
      this.charBase = Math.min(CHAR_H / src.height, CHAR_MAX_W / src.width);
    }
    for (let i = 0; i < 4; i++) this.outline.push(this.add.image(0, 0, key, frame).setOrigin(0.5, oy).setDepth(D.player).setTintFill(COLOR.white));
    this.player = this.add.image(0, 0, key, frame).setOrigin(0.5, oy).setDepth(D.player + 1);
    this.hurtT = 0;
    this.lastHp = s.player.hp;
    this.glow = this.add.image(0, 0, 'ring').setDepth(D.fx).setVisible(false);
    // 캐릭터 아래 작은 체력 바
    this.hpBack = this.add.rectangle(0, 0, 60, 11, COLOR.outline).setDepth(D.bar);
    this.hpFill = this.add.rectangle(0, 0, 54, 5, COLOR.win).setOrigin(0, 0.5).setDepth(D.bar);
  }

  /**
   * 맵 끝의 담을 한 번 그린다 (좌표는 계산과 같아서 카메라를 따라 움직일 필요가 없다).
   * 카메라는 계속 내 캐릭터를 가운데 둔다: 담 가까이 가면 담 너머의 어두운 땅이 보이고, 요괴가 나오는 화면 밖 둘레가 언제나 같은 거리다
   */
  private drawEdge(s: State) {
    const W = ARENA.halfW;
    const H = ARENA.halfH;
    const B = EDGE.beyond;
    const T = EDGE.band;
    const g = this.add.graphics().setDepth(D.edge);
    // 담 너머: 어둡게 덮는다 (위 · 아래 · 왼쪽 · 오른쪽)
    g.fillStyle(COLOR.outline, EDGE.dim);
    g.fillRect(-W - B, -H - B, 2 * (W + B), B);
    g.fillRect(-W - B, H, 2 * (W + B), B);
    g.fillRect(-W - B, -H, B, 2 * H);
    g.fillRect(W, -H, B, 2 * H);
    // 담장 띠: 맵 바깥쪽에 붙어 두른다 (안쪽 가장자리가 곧 지나갈 수 없는 선)
    let tint = EDGE_TINT[s.map.id] ?? COLOR.inkSoft;
    if (s.hell) tint = mix(tint, COLOR.outline, 0.35);
    g.fillStyle(tint, 1);
    g.fillRect(-W - T, -H - T, 2 * (W + T), T);
    g.fillRect(-W - T, H, 2 * (W + T), T);
    g.fillRect(-W - T, -H, T, 2 * H);
    g.fillRect(W, -H, T, 2 * H);
    g.lineStyle(EDGE.line, COLOR.outline, 1);
    g.strokeRect(-W, -H, 2 * W, 2 * H);
    g.strokeRect(-W - T, -H - T, 2 * (W + T), 2 * (H + T));
    // 기둥: 띠 위에 일정한 간격으로 (모서리에는 언제나 하나)
    const P = EDGE.post;
    const post = (x: number, y: number) => {
      g.fillStyle(tint, 1).fillRect(x - P / 2, y - P / 2, P, P);
      g.lineStyle(3, COLOR.outline, 1).strokeRect(x - P / 2, y - P / 2, P, P);
      // 윗면의 밝은 줄 (DESIGN.md: 그림자 대신 외곽선과 두께로 입체감)
      g.fillStyle(COLOR.white, 0.35).fillRect(x - P / 2 + 3, y - P / 2 + 3, P - 6, 4);
    };
    const c = T / 2;
    const nx = Math.round((2 * W) / EDGE.gap);
    const ny = Math.round((2 * H) / EDGE.gap);
    for (let i = 0; i <= nx; i++) {
      const x = -W - c + ((2 * (W + c)) * i) / nx;
      post(x, -H - c);
      post(x, H + c);
    }
    for (let i = 1; i < ny; i++) {
      const y = -H - c + ((2 * (H + c)) * i) / ny;
      post(-W - c, y);
      post(W + c, y);
    }
  }

  update(time: number) {
    const run = this.run;
    run.update(time);
    const t0 = performance.now();
    const s = run.state;
    const p = s.player;
    const cam = this.cameras.main;
    cam.centerOn(p.x, p.y);
    this.ground.setPosition(p.x, p.y);
    this.ground.tilePositionX = p.x;
    this.ground.tilePositionY = p.y;
    if (this.fog.length) this.moveFog(p.x, p.y, time / 1000);
    const halfW = this.viewW() / 2 + 70;
    const halfH = this.viewH() / 2 + 70;
    const sec = time / 1000;

    this.drawObstacles(s, halfW, halfH);
    this.markMax(s);
    this.drawZones(s, sec);
    this.drawItems(s, halfW, halfH, sec);
    this.drawEnemies(s, halfW, halfH);
    this.drawPlayer(s, run.paused ? 0 : (this.game.loop.delta / 1000) * run.speed);
    this.drawProjectiles(s, sec);
    // pixelfx 재생(애니메이션·사라지는 트윈)도 판 시간을 따른다: 멈추면 멈추고 2배속이면 2배로 (이 장면의 애니메이션·트윈은 pixelfx 뿐)
    const ts = run.paused ? 0 : run.speed;
    this.anims.globalTimeScale = ts;
    this.tweens.timeScale = ts;
    this.drawFx(s);
    this.maxRings!.end(this.maxShown);
    // 레벨업·진화: 내 둘레로 고리가 퍼진다
    if (this.glowT > 0) {
      this.glowT -= this.game.loop.delta / 1000;
      const k = 1 - Math.max(0, this.glowT) / 0.55;
      this.glow.setPosition(p.x, p.y).setScale(0.3 + k * 1.5).setTint(this.glowTint).setAlpha(1 - k).setVisible(this.glowT > 0);
    }
    this.drawNums(s);
    run.perf.drawMs = performance.now() - t0;
    this.onFrame();
  }

  /** 화면에 보이는 칸의 장애물 (칸 좌표와 시드로 그때그때 계산한다) */
  private putObstacle = (x: number, y: number, r: number) => {
    const spr = this.obstacles.get(this.obN++);
    // 물길은 판정 원 그대로, 대나무·담은 조금 크게 (위로 솟은 그림)
    const k = this.run.state.map.terrain.kind === 'pools' ? 2.06 : 2.5;
    spr.setPosition(x, y - (k > 2.1 ? r * 0.2 : 0)).setScale((r * k) / this.obW).setVisible(true);
    if (this.run.state.hell && !spr.isTinted) spr.setTint(HELL_TINT.ground);
  };
  private drawObstacles(s: State, halfW: number, halfH: number) {
    this.obN = 0;
    // 그림 칸의 폭 (코드 그림 128, 정식 그림 192): 화면 크기는 판정 반지름으로만 정한다
    this.obW = this.w(obstacleKey(s.map.terrain.kind === 'none' ? 'scatter' : s.map.terrain.kind));
    eachObstacle(s.map.terrain, s.terrainSeed, s.player.x, s.player.y, halfW + 80, halfH + 80, this.putObstacle);
    this.obstacles.end(this.obN);
  }

  private drawEnemies(s: State, halfW: number, halfH: number) {
    const p = s.player;
    const list = s.enemies.items;
    const n = s.enemies.n;
    for (let i = 0; i < n; i++) {
      const e = list[i];
      const spr = this.enemies.get(i);
      const dx = e.x - p.x;
      const dy = e.y - p.y;
      // 화면 밖의 적은 그리지 않는다
      if (dx > halfW + e.r || dx < -halfW - e.r || dy > halfH + e.r || dy < -halfH - e.r) {
        spr.setVisible(false);
        continue;
      }
      const boss = e.boss >= 0;
      // 분신·부하는 보스 그림을 작게 그린다
      const big = boss || e.look >= 0;
      const key = boss ? bossKey(e.boss) : e.look >= 0 ? bossKey(e.look) : enemyKey(e.kind);
      if (spr.texture.key !== key) spr.setTexture(key).setDepth(boss ? D.boss : D.enemy);
      let sc = (e.r * 2 * (big ? BOSS_DRAW : ENEMY_DRAW)) / this.w(key);
      // 걸으며 통통: 요괴마다 박자가 다르게
      const wob = Math.sin(e.t * 9 + e.uid) * 0.06;
      let x = e.x;
      let alpha = e.look >= 0 ? 0.82 : 1;
      let rot = 0;
      if (boss && bossWinding(s, e)) x += Math.sin(e.patT * 60) * 4;
      if (e.hidden) {
        if (boss) alpha = 0.08; // 숨은 보스(장산범): 거의 보이지 않는다
        else if (e.sub === 0) sc *= 0.45; // 땅속의 죽순: 작은 싹만 보인다
        else if (ENEMIES[e.kind].move === 'ambush') sc *= 0.45 + 0.55 * (1 - Math.max(0, e.patT) / 0.4); // 튀어나오는 중
        else {
          // 쓰러진 해골 병사: 옆으로 누워 있다
          rot = Math.PI / 2;
          alpha = 0.55;
        }
      }
      spr.setPosition(x, e.y).setScale(sc * (1 - wob), sc * (1 + wob)).setFlipX(dx > 0).setRotation(rot).setAlpha(alpha).setVisible(true);
      if (e.flash > 0) spr.setTintFill(COLOR.white);
      else if (e.slow > 0) spr.setTint(COLOR.skyMid); // 느려진 요괴
      else if (e.guard < 1) spr.setTint(COLOR.primaryLight); // 방패를 든 보스
      else if (s.hell) spr.setTint(boss ? HELL_TINT.boss : HELL_TINT.enemy); // 헬 모드: 요괴에 붉은 기운
      else if (spr.isTinted) spr.clearTint();
    }
    this.enemies.end(n);
  }

  private drawPlayer(s: State, dt: number) {
    const p = s.player;
    // 무적 중에는 깜빡인다
    const alpha = p.inv > 0 && Math.floor(p.inv / 4) % 2 === 0 ? 0.45 : 1;
    // 그림은 모두 오른쪽을 본다: 왼쪽으로 갈 때는 뒤집는다 (위아래로만 갈 때는 마지막 가로 방향 그대로)
    const flip = p.fx < -0.05 ? true : p.fx > 0.05 ? false : this.player.flipX;
    let bob = 0;
    let tilt = 0;
    let sx: number;
    let sy: number;
    let y: number;
    let frame = -1;
    if (this.sideSheet) {
      // 체력이 줄었으면 맞은 것 (고양이의 몸놀림 피하기는 체력이 그대로라 맞기 칸을 보이지 않는다)
      if (p.hp < this.lastHp) this.hurtT = HURT_SEC;
      this.lastHp = p.hp;
      this.hurtT = Math.max(0, this.hurtT - dt);
      const down = s.phase === 'over' || p.hp <= 0;
      if (p.moving && !down) this.stride += (dt * s.stats.speed * (p.slow > 0 ? 0.5 : 1)) / SIDE_STEP;
      // 서 있을 때만 숨 쉬듯 조금 (달리기는 칸 그림이 움직인다)
      const breathe = p.moving || down ? 0 : Math.sin(this.time.now / 320) * 0.02;
      sx = this.charBase * (1 - breathe);
      sy = this.charBase * (1 + breathe);
      // 쓰러지면 맞기 칸을 뒤로 살짝 기울인다 (보는 방향의 반대쪽)
      if (down) tilt = flip ? 0.35 : -0.35;
      frame = down || this.hurtT > 0 ? SIDE_FRAMES.hurt : p.moving ? SIDE_FRAMES.run[Math.floor(this.stride) % SIDE_FRAMES.run.length] : SIDE_FRAMES.idle;
      y = p.y + 30;
    } else {
      if (p.moving) this.stride += dt * 13;
      bob = p.moving ? Math.abs(Math.sin(this.stride)) * 6 : 0;
      tilt = p.moving ? Math.sin(this.stride) * 0.09 : 0;
      const breathe = p.moving ? 0 : Math.sin(this.time.now / 320) * 0.025;
      sx = this.charBase * (1 - breathe);
      sy = this.charBase * (1 + breathe);
      y = p.y + 26 - bob;
    }
    this.player.setPosition(p.x, y).setScale(sx, sy).setRotation(tilt).setFlipX(flip).setAlpha(alpha);
    if (frame >= 0) this.player.setFrame(frame);
    // 느려졌을 때는 푸르스름하게
    if (p.slow > 0) this.player.setTint(COLOR.skyMid);
    else if (this.player.isTinted) this.player.clearTint();
    const o = 2.6;
    for (let i = 0; i < 4; i++) {
      this.outline[i]
        .setPosition(p.x + (i === 0 ? -o : i === 1 ? o : 0), y + (i === 2 ? -o : i === 3 ? o : 0))
        .setScale(sx, sy)
        .setRotation(tilt)
        .setFlipX(flip)
        .setAlpha(alpha);
      if (frame >= 0) this.outline[i].setFrame(frame);
    }
    // 발밑 원은 숨 쉬듯 조금 커졌다 작아진다 (적 사이에서도 내 자리가 눈에 띄게)
    this.ring.setPosition(p.x, p.y + 14).setScale(((PLAYER.r * 2 + 26) / 128) * (1 + Math.sin(this.time.now / 260) * 0.06));
    this.shadow.setPosition(p.x, p.y + 26).setScale(1 - bob / 30);
    const k = Math.max(0, Math.min(1, p.hp / s.stats.maxHp));
    this.hpBack.setPosition(p.x, p.y + 42);
    this.hpFill.setPosition(p.x - 27, p.y + 42).setSize(54 * k, 5).setFillStyle(k < 0.3 ? COLOR.lose : COLOR.win);
  }

  /** 최종 레벨(MAX) 무기의 공격에 두르는 금빛 고리 (그 무기 칸 번호별로 MAX 인가) */
  private maxRings?: SpritePool;
  private maxShown = 0;
  private maxSlot = [false, false, false, false, false, false];
  private markMax(s: State) {
    for (let k = 0; k < this.maxSlot.length; k++) this.maxSlot[k] = k < s.weapons.length && isMaxLevel(s.weapons[k]);
    this.maxRings ??= new SpritePool(this, 'ring', D.proj);
    this.maxShown = 0;
  }
  /** 큰 것(장판·지대)은 금빛 테두리, 작은 것(투사체)은 뒤에 금빛 후광 (가는 테두리는 작으면 안 보인다) */
  private maxRing(x: number, y: number, r: number, depth: number, alpha: number, halo = false) {
    const spr = this.maxRings!.get(this.maxShown++);
    const key = halo ? 'disc' : 'ring';
    if (spr.texture.key !== key) spr.setTexture(key);
    spr.setPosition(x, y).setScale((r * 2) / (halo ? 252 : 242)).setDepth(depth).setTint(halo ? COLOR.primaryLight : COLOR.primary).setAlpha(alpha).setVisible(true);
  }
  /** 이 칸의 무기가 MAX 인가 (적의 것은 칸이 7이라 false) */
  private isMax(slot: number) {
    return slot >= 0 && slot < this.maxSlot.length && this.maxSlot[slot];
  }
  /** 이 동작의 무기를 MAX 로 가졌나 (칸을 모르는 베기·여의봉 이펙트용) */
  private maxKind(s: State, kind: string) {
    for (let k = 0; k < s.weapons.length; k++) if (this.maxSlot[k] && WEAPONS[s.weapons[k].def].kind === kind) return true;
    return false;
  }

  private drawProjectiles(s: State, sec: number) {
    const list = s.projectiles.items;
    const n = s.projectiles.n;
    for (let i = 0; i < n; i++) {
      const pr = list[i];
      const spr = this.projs.get(i);
      const key = PROJ_KEYS[pr.kind] ?? PROJ_KEYS[0];
      this.setTex(spr, key);
      let y = pr.y;
      // 강아지는 판정 원보다 넉넉하게 그린다 (작아서 안 보이지 않게)
      let sc = (pr.r * (pr.kind === PROJ.puppy ? 3.6 : 2.4)) / this.w(key);
      if (pr.mode === MODE.lob) {
        // 포물선: 가운데에서 가장 높이 뜨고 조금 커 보인다
        const h = Math.sin(Math.PI * pr.t);
        y -= h * 110;
        sc *= 1 + h * 0.5;
      }
      spr.setPosition(pr.x, y).setScale(sc).setVisible(true).setFlipX(false);
      if (pr.kind === PROJ.shuriken || pr.kind === PROJ.shurikenEvo) spr.setRotation(sec * 16);
      else if (pr.kind === PROJ.feather) spr.setRotation(pr.a);
      else if (pr.kind === PROJ.pig || pr.kind === PROJ.pigEvo) {
        // 복돼지: 달리는 쪽을 본다 (왼쪽으로 갈 때는 뒤집는다), 통통 튄다
        spr.setRotation(0).setFlipX(pr.vx < 0).setY(y - Math.abs(Math.sin(sec * 18)) * 8);
      } else if (pr.kind === PROJ.puppy) spr.setRotation(0).setFlipX(pr.vx < 0).setY(y - Math.abs(Math.sin(sec * 12 + i)) * 5);
      else spr.setRotation(0);
      if (pr.mode !== MODE.enemy && this.isMax(pr.slot)) this.maxRing(pr.x, spr.y, pr.r * (pr.kind === PROJ.puppy ? 2.2 : 1.8), D.proj - 0.1, 0.5 + Math.sin(sec * 10 + i) * 0.15, true);
    }
    this.projs.end(n);
  }

  private drawZones(s: State, sec: number) {
    const list = s.zones.items;
    const n = s.zones.n;
    let cores = 0;
    for (let i = 0; i < n; i++) {
      const z = list[i];
      const spr = this.zones.get(i);
      const sc = (z.r * 2) / 252;
      const tint = ZONE_TINT[z.kind] ?? COLOR.pink;
      if (z.owner === 0) {
        // 내 지대: 독안개(초록)·양털 구름(흰색)은 숨 쉬듯 일렁이고 끝날 때 옅어진다, 말발굽은 한 번 번쩍
        const fade = Math.min(1, z.life / 0.4) * Math.min(1, (z.maxLife - z.life) / 0.2);
        const a = z.kind === ZONE.hoof || z.kind === ZONE.hoofEvo ? 0.55 * (z.life / z.maxLife) : z.kind === ZONE.cloud ? 0.5 * fade : 0.38 * fade;
        spr.setPosition(z.x, z.y).setScale(sc * (1 + Math.sin(sec * 5 + i) * 0.04)).setTint(tint).setAlpha(a).setVisible(true);
        if (this.isMax(z.slot)) this.maxRing(z.x, z.y, z.r, D.zone + 0.1, Math.min(0.9, a * 1.8));
      } else if (z.delay > 0) {
        // 보스의 범위 공격: 분홍 원이 미리 보이고, 안쪽 원이 다 차면 터진다
        spr.setPosition(z.x, z.y).setScale(sc).setTint(COLOR.pink).setAlpha(0.26).setVisible(true);
        const k = 1 - z.delay / z.windup;
        this.zoneCores.get(cores++).setPosition(z.x, z.y).setScale(sc * k).setTint(tint).setAlpha(0.42).setVisible(true);
      } else {
        // 터진 뒤: 불길·독은 바닥에 남아 일렁인다 (그 안에 있으면 계속 아프다)
        const stay = z.tick > 0 ? 0.5 * Math.min(1, z.life / 0.5) * (0.85 + Math.sin(sec * 9 + i) * 0.15) : 0.5 * (z.life / z.maxLife);
        spr.setPosition(z.x, z.y).setScale(sc).setTint(tint).setAlpha(stay).setVisible(true);
      }
    }
    this.zones.end(n);
    this.zoneCores.end(cores);
    // 방울 장판: 내 둘레의 노란 원 (수호의 범종은 더 짙고 진하게)
    let a = 0;
    for (const w of s.weapons) {
      if (w.view <= 0) continue;
      const evo = WEAPONS[w.def].evolved === true;
      this.auras.get(a++).setPosition(s.player.x, s.player.y).setScale((w.view * 2) / 252).setTint(evo ? COLOR.primaryDeep : COLOR.primary).setAlpha((evo ? 0.26 : 0.2) + Math.sin(sec * 6) * 0.04).setVisible(true);
      if (isMaxLevel(w)) this.maxRing(s.player.x, s.player.y, w.view, D.aura + 0.1, 0.7 + Math.sin(sec * 6) * 0.15);
    }
    this.auras.end(a);
  }

  private drawItems(s: State, halfW: number, halfH: number, sec: number) {
    const p = s.player;
    const list = s.pickups.items;
    const n = s.pickups.n;
    for (let i = 0; i < n; i++) {
      const it = list[i];
      const spr = this.items.get(i);
      const dx = it.x - p.x;
      const dy = it.y - p.y;
      if (dx > halfW || dx < -halfW || dy > halfH || dy < -halfH) {
        spr.setVisible(false);
        continue;
      }
      const key = ITEM_KEYS[it.kind] ?? ITEM_KEYS[0];
      this.setTex(spr, key);
      // 구슬·엽전은 작게, 떡·복주머니·부적·보물상자는 눈에 띄게 통통 뛴다
      const big = it.kind >= 4;
      // 화면 크기는 코드 그림의 칸(ITEM_BOX) 기준: 정식 그림은 칸이 더 커도 같은 크기로 보인다
      const sc = (it.kind === 7 ? 0.85 : big ? 0.7 : 0.72) * (big ? 1 + Math.sin(sec * 6 + i) * 0.08 : 1) * ((ITEM_BOX[it.kind] ?? 48) / this.w(key));
      spr.setPosition(it.x, it.y).setScale(sc).setVisible(true);
    }
    this.items.end(n);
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
      if (!m) continue;
      const slash = f.kind === FX.slash;
      if (slash && f.b >= Math.PI) continue;
      // 판 효과는 (f.x, f.y) 가 한가운데 → 그림 한가운데를 거기에 (발톱만 그 자리에서 겨눈 쪽으로 뻗는다)
      // 발톱 그림(약 0.9초)은 베기(0.2초 남짓)보다 길어 제자리에 남았다 → 베기 시간 안에 끝나게 빨리 돌린다
      const speed = slash && f.maxLife > 0 ? Math.max(1, fxDuration(m[0]) / f.maxLife) : 1;
      phaserFx(this, m[0], f.x, f.y, { scale: m[1](f.r), ...(slash ? { aim: f.a } : { center: true }), depth: D.fx + 0.5, max: 24, speed });
    }
    // MAX 발톱의 베기 · MAX 여의봉은 금빛
    const maxCone = this.maxKind(s, 'cone');
    const maxLance = this.maxKind(s, 'lance');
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
        case FX.slash:
          // 발톱: 부채꼴이 휙 그어진다 (사방 베기는 둥근 원)
          key = f.b >= Math.PI ? 'disc' : 'slash';
          if (maxCone) tint = COLOR.primary;
          sc = (f.r * 2) / 248;
          rot = f.b >= Math.PI ? 0 : f.a;
          alpha = 0.6 * (1 - k);
          sc *= 0.75 + k * 0.25;
          break;
        case FX.burst:
          key = 'disc';
          sc = ((f.r * 2) / 252) * (0.5 + k * 0.5);
          tint = COLOR.primaryLight;
          alpha = 0.7 * (1 - k);
          break;
        case FX.pulse:
          tint = COLOR.primary;
          sc *= 0.85 + k * 0.15;
          alpha = 0.5 * (1 - k);
          break;
        case FX.puff:
          key = 'disc';
          sc = ((f.r * 2.4) / 252) * (0.6 + k * 0.7);
          alpha = 0.6 * (1 - k);
          break;
        case FX.shock:
          tint = COLOR.pink;
          sc *= 0.4 + k * 0.6;
          alpha = 0.9 * (1 - k);
          break;
        case FX.beam:
          // 여의봉: 손에서 길게 뻗었다가 사라진다 (그림의 왼쪽 끝이 손)
          key = 'beam';
          rot = f.a;
          alpha = 1 - k * k;
          break;
      }
      if (spr.texture.key !== key) spr.setTexture(key);
      if (f.kind === FX.beam) {
        const grow = Math.min(1, k * 4 + 0.35);
        spr.setOrigin(0, 0.5).setPosition(f.x, f.y).setScale((f.r * grow) / 256, f.b / 36).setRotation(rot).setAlpha(alpha).setVisible(true);
        if (maxLance) spr.setTint(COLOR.primaryLight);
        else spr.clearTint();
        continue;
      }
      spr.setOrigin(0.5, 0.5).setPosition(f.x, f.y).setScale(sc).setRotation(rot).setTint(tint).setAlpha(alpha).setVisible(true);
    }
    this.fxs.end(n);
  }

  private drawNums(s: State) {
    const n = this.showNumbers() ? s.nums.n : 0;
    const list = s.nums.items;
    for (let i = 0; i < n; i++) {
      const m = list[i];
      let t = this.nums[i];
      if (!t) {
        t = this.add.bitmapText(0, 0, NUM_FONT, '0').setOrigin(0.5).setDepth(D.num);
        t.setData('v', -1);
        this.nums[i] = t;
      }
      const v = Math.max(1, Math.round(m.v));
      if (t.getData('v') !== v) {
        t.setText(String(v));
        t.setData('v', v);
      }
      const k = 1 - m.life / 0.6;
      // 내가 받은 피해는 분홍으로 크게, 회복은 초록
      t.setPosition(m.x, m.y - k * 34)
        .setScale(m.kind === 1 ? 0.8 : 0.5)
        .setTint(m.kind === 1 ? COLOR.pink : m.kind === 2 ? COLOR.win : COLOR.white)
        .setAlpha(Math.min(1, m.life / 0.2))
        .setVisible(true);
    }
    for (let i = n; i < this.numShown; i++) this.nums[i]?.setVisible(false);
    this.numShown = n;
  }
}
