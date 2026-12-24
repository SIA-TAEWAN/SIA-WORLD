import Phaser from 'phaser';
import { projImage } from '../art/load';
import { CHAR_SCALE, FRAME_H, FRAME_W, TS, WORN_FLOORS, attackCol, enemySize, frameIndex, tileArtIndex, walkCol, type TileArt } from '../art/sheets';
import { ROOM_H, ROOM_W, T, TILE } from '../game/floorgen';
import { BODY_UP, STEP, beamAng, prm, running, tileOf, type Enemy, type Fx, type Input, type RunState, type SimEvent } from '../game/sim';
import { COLOR } from '../theme';
import { phaserFx, phaserLoadFx } from '../../../../shared/pixelfx.js';

/** pixelfx 효과 (shared/images/pixelfx, 실행 중 주소). 효과 그림은 캐릭터처럼 0.5배 안팎으로 — 탑의 촘촘한 캐릭터 그림과 점 크기가 맞는다 */
const PFX = ['slash', 'cleave', 'hit', 'crit', 'poof', 'boom', 'bolt', 'frost', 'shatter', 'heal', 'confetti'];
const pfxUrl = (name: string) => new URL(`shared/images/pixelfx/${name}.webp`, new URL('../../', document.baseURI)).href;
const PFX_DEPTH = 5100;
/** 구슬 스킬·장치 효과(sim Fx) → pixelfx (이름, 반지름 r 에 곱할 배율 또는 고정 배율) */
const FX_PFX: Partial<Record<string, [string, (r: number) => number]>> = {
  explode: ['boom', (r) => Math.min(1, Math.max(0.3, r / 75))],
  bolt: ['bolt', () => 0.3],
  zap: ['bolt', () => 0.22],
  freeze: ['frost', (r) => Math.min(1, Math.max(0.3, r / 55))],
  icicle: ['shatter', () => 0.35],
  heal: ['heal', (r) => Math.min(0.9, Math.max(0.35, r / 45))],
  spark: ['hit', () => 0.25],
};

/** 길 안내 화살표를 보여 주는 층 (처음 몇 층만 — 화면만, 규칙과 상관없다) */
const GUIDE_FLOORS = 3;
/**
 * 다음에 갈 곳 (싸움이 끝난 방에서만): 아직 들어가지 않은 큰 길 방(방 번호 = 큰 길 순서), 다 들어갔으면 계단. 없으면 null
 */
function guideTarget(s: RunState): { x: number; y: number } | null {
  if (s.over || s.locked.size || s.p.hp <= 0 || s.map.floor > GUIDE_FLOORS) return null;
  if (s.room >= 0 && s.enemies.some((e) => e.alive && e.room === s.room)) return null;
  const next = s.map.rooms.find((r) => !r.side && !s.visited.has(r.id));
  if (next) return { x: (next.x0 + ROOM_W / 2) * TILE, y: (next.y0 + ROOM_H / 2) * TILE };
  const st = s.stairsShown ? s.map.objs.find((o) => o.kind === 'stairs') : undefined;
  return st ? { x: st.x * TILE + TILE / 2, y: st.y * TILE + TILE / 2 } : null;
}

/** 캐릭터 머리 위 (p.y 기준): 그림 아래 끝이 p.y + 3 이고 화면 높이는 FRAME_H × CHAR_SCALE (64×80 칸 → 40) */
const HEAD_TOP = 3 - FRAME_H * CHAR_SCALE;

/**
 * 탑 한 층 그리기 (Phaser). 시뮬레이션은 sim.ts 의 step() 이 하고, 여기는 그림만.
 * 픽셀 선명: pixelArt + 정수 배율 카메라 (화면 크기에 맞는 가장 큰 정수 배율) + roundPixels.
 */
export interface SceneHooks {
  input(): Input;
  consume(): void;
  /** 한 간격 돌리기 (입력을 기록하며 — replay.ts Recorder. 서버 tower-finish 가 같은 기록으로 다시 돌린다) */
  step(input: Input): void;
  /** 한 간격의 사건들 (HUD·소리·안내·상점·층 끝) */
  onEvents(evs: SimEvent[], s: RunState): void;
  onFrame(s: RunState): void;
  /** 장면이 (다시) 시작될 때 멈춘 상태인지 — 준비 중에 메뉴가 열렸으면 멈춘 채로 시작한다 */
  paused?(): boolean;
}
export interface SceneArt {
  /** 캐릭터 레이어 4장 (몸 → 얼굴 → 옷 → 머리) */
  layers: HTMLCanvasElement[];
  tiles: HTMLCanvasElement;
  enemies: Record<string, HTMLCanvasElement>;
}

/** 화면에 늘 보이는 넓이 (월드 픽셀, 가로 180 · 세로 190 이상) 를 지키는 가장 큰 정수 배율. 폰 세로·가로 2배, PC 3~4배 */
// (+0.05: 가로 667×375 처럼 190 에 조금 모자란 화면도 2배 — 몇 픽셀 덜 보이는 편이 1배보다 낫다)
export const zoomFor = (w: number, h: number) => Math.max(1, Math.floor(Math.min(w / 180, h / 190) + 0.05));
/** 카메라 따라가기 세로 오프셋. Phaser 는 주인공 위치에서 이 값을 뺀 곳을 가운데로 둔다 → -12 = 주인공이 화면 가운데보다 12 위 (아래쪽 버튼·HUD 를 피해서) */
const FOLLOW_Y = -12;

/** 층이 바뀔 때 어두워지는 색 (COLOR.inkSoft) */
const INK = [(COLOR.inkSoft >> 16) & 255, (COLOR.inkSoft >> 8) & 255, COLOR.inkSoft & 255] as const;

const DIGITS = '0123456789';
const DW = 5;
const DH = 7;
/** 3×5 숫자 (가로 3칸 비트, 위에서 아래로) */
const FONT3 = ['111101101101111', '010110010010111', '111001111100111', '111001111001111', '101101111001001', '111100111001111', '111100111101111', '111001001010010', '111101111101111', '111101111001111'];

interface Num {
  o: Phaser.GameObjects.BitmapText;
  t: number;
  vy: number;
  /** 다 커진 뒤의 배율 (치명타는 2배) · 뜬 뒤 지난 시간 (튀어나오는 연출) */
  base: number;
  age: number;
}
/** 퍼지는 고리 (레벨 업 · 상자 · 보스 처치 — 화면만) */
interface Ring {
  x: number;
  y: number;
  t: number;
  dur: number;
  r0: number;
  r1: number;
  color: number;
  /** 주인공을 따라다닌다 (x · y 는 주인공에서 떨어진 거리) */
  follow: boolean;
}
/** 움직임 줄이기 설정 (기기) — 흔들림 · 번쩍임을 뺀다 */
const calm = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
/** 숫자가 튀어나오는 시간 · 맞은 적이 밀리는 시간 (초) */
const NUM_POP = 0.12;
const RECOIL = 0.14;

/** 나는 쪽으로 돌려 그리는 투사체 (프레임마다 배열을 새로 만들지 않게 모듈에 한 번) */
const AIMED = new Set(['crescent', 'thorn', 'ice', 'feather', 'fireFeather', 'sonic', 'wind', 'shard', 'dart', 'straw', 'quill', 'arrow', 'spike', 'crowfeather']);
/** 되받아치면 흰빛이 되는 투사체 */
const REFLECT_TINT = new Set(['spore', 'rock', 'thorn', 'venom', 'shard', 'dart', 'straw', 'quill', 'leaf', 'whirl', 'arrow', 'spike', 'web', 'crowfeather', 'pollen', 'petal', 'storm', 'shade']);

export class GameScene extends Phaser.Scene {
  private run!: RunState;
  private hooks!: SceneHooks;
  private art!: SceneArt;
  private acc = 0;
  paused = false;
  private map!: Phaser.Tilemaps.Tilemap;
  private layer!: Phaser.Tilemaps.TilemapLayer;
  private shown: number[] = [];
  private hero!: Phaser.GameObjects.Container;
  private heroParts: Phaser.GameObjects.Sprite[] = [];
  /** 조금 늦게 띄울 이펙트 (남은 게임 시간 초) */
  private later: { t: number; go: () => void }[] = [];
  private shadow!: Phaser.GameObjects.Ellipse;
  private foes = new Map<number, Phaser.GameObjects.Sprite>();
  private projs = new Map<number, Phaser.GameObjects.Image>();
  private under!: Phaser.GameObjects.Graphics;
  private over!: Phaser.GameObjects.Graphics;
  private nums: Num[] = [];
  private numNext = 0;
  private slash: { t: number; face: number; big: boolean } | null = null;
  /** pixelfx 로 이미 띄운 sim 효과 */
  private fxSeen = new WeakSet<Fx>();
  /** 싸움 밖 빨리 걷기의 발밑 먼지 */
  private puffs: { x: number; y: number; t: number }[] = [];
  private puffNext = 0;
  /** 지금 걸린 흔들림의 세기 (월드 px) 와 끝나는 때 — 약한 흔들림이 센 흔들림을 덮지 않게 */
  private joltAmp = 0;
  private joltEnd = 0;
  /** 맞은 적의 그림만 밀리는 반동 (적 id → 방향 · 남은 시간). 시뮬레이션의 자리는 그대로다 */
  private recoil = new Map<number, { dx: number; dy: number; t: number }>();
  private rings: Ring[] = [];
  /** 레벨 업: 주인공이 흰빛으로 깜박이는 남은 시간 */
  private heroFlash = 0;
  private calm = false;
  private zoom = 1;
  /** 어둑시니 3단계: 캐릭터 둘레만 밝은 어둠 */
  private dark!: Phaser.GameObjects.Graphics;

  constructor() {
    super('tower');
  }

  init(data: { run: RunState; hooks: SceneHooks; art: SceneArt }) {
    this.run = data.run;
    this.hooks = data.hooks;
    this.art = data.art;
    this.paused = data.hooks.paused?.() ?? false;
    this.acc = 0;
    this.foes.clear();
    this.projs.clear();
    this.nums = [];
    this.heroParts = [];
    this.slash = null;
    this.puffs = [];
    this.later = [];
    this.recoil.clear();
    this.rings = [];
    this.heroFlash = 0;
    this.joltAmp = 0;
    this.joltEnd = 0;
    this.calm = calm();
  }

  /** 캐릭터 외형이 바뀌었다 (메뉴의 외형 바꾸기) */
  setLayers(layers: HTMLCanvasElement[]) {
    this.art.layers = layers;
    layers.forEach((cv, i) => this.sheetTexture(`L${i}`, cv, FRAME_W, FRAME_H, true));
    this.heroParts.forEach((p, i) => p.setTexture(`L${i}`, 0));
    this.heroFilter();
  }

  /**
   * 캐릭터 그림은 타일보다 두 배 촘촘해 0.5배로 그린다. 카메라 배율이 짝수면 화면 픽셀과 딱 맞아 또렷하게(NEAREST),
   * 홀수면 그림 한 점이 화면 1.5 · 2.5 픽셀이 되어 들쭉날쭉하므로 부드럽게(LINEAR) 그린다.
   */
  private heroFilter() {
    const even = Math.round(this.zoom * CHAR_SCALE * 2) % 2 === 0;
    const mode = even ? Phaser.Textures.FilterMode.NEAREST : Phaser.Textures.FilterMode.LINEAR;
    for (let i = 0; i < this.art.layers.length; i++) if (this.textures.exists(`L${i}`)) this.textures.get(`L${i}`).setFilter(mode);
  }

  private sheetTexture(key: string, cv: HTMLCanvasElement, fw: number, fh: number, replace = false) {
    if (this.textures.exists(key)) {
      if (!replace) return;
      this.textures.remove(key);
    }
    const tex = this.textures.addCanvas(key, cv)!;
    const cols = Math.floor(cv.width / fw);
    const rows = Math.floor(cv.height / fh);
    for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) tex.add(y * cols + x, 0, x * fw, y * fh, fw, fh);
  }

  create() {
    const s = this.run;
    const art = this.art;
    art.layers.forEach((cv, i) => this.sheetTexture(`L${i}`, cv, FRAME_W, FRAME_H, true));
    this.sheetTexture('tiles', art.tiles, TS, TS, true);
    for (const [id, cv] of Object.entries(art.enemies)) this.sheetTexture(`E:${id}`, cv, enemySize(id), enemySize(id), true);
    this.dark = this.add.graphics().setDepth(5500);
    this.makeFx();
    phaserLoadFx(this, PFX, pfxUrl);
    this.load.start();

    // 바닥 (타일맵)
    this.map = this.make.tilemap({ tileWidth: TILE, tileHeight: TILE, width: s.map.w, height: s.map.h });
    const set = this.map.addTilesetImage('tiles', 'tiles', TS, TS, 0, 0)!;
    this.layer = this.map.createBlankLayer('floor', set, 0, 0)!;
    this.shown = new Array(s.map.w * s.map.h).fill(-2);
    this.refreshTiles();

    this.under = this.add.graphics().setDepth(1);
    this.over = this.add.graphics().setDepth(5000);
    this.shadow = this.add.ellipse(0, 0, 12, 5, COLOR.outline, 0.25).setDepth(2);
    this.hero = this.add.container(s.p.x, s.p.y);
    for (let i = 0; i < art.layers.length; i++) {
      const sp = this.add.sprite(0, 0, `L${i}`, 0).setOrigin(0.5, 1).setScale(CHAR_SCALE);
      this.heroParts.push(sp);
      this.hero.add(sp);
    }
    for (const e of s.enemies) this.foeSprite(e);
    for (let i = 0; i < 24; i++) {
      const o = this.add.bitmapText(0, 0, 'pdigits', '0').setOrigin(0.5).setDepth(6000).setVisible(false);
      this.nums.push({ o, t: 0, vy: 0, base: 1, age: 0 });
    }

    const cam = this.cameras.main;
    cam.setBackgroundColor(COLOR.inkSoft);
    cam.setRoundPixels(true);
    cam.setBounds(0, 0, s.map.w * TILE, s.map.h * TILE);
    cam.startFollow(this.hero, true, 0.18, 0.18, 0, FOLLOW_Y);
    this.fitZoom();
    this.scale.on('resize', this.fitZoom, this);
    this.events.once('shutdown', () => this.scale.off('resize', this.fitZoom, this));
    this.draw(0);
    // 층이 열릴 때 어둠에서 밝아진다
    cam.fadeIn(this.calm ? 120 : 320, ...INK);
  }

  /** 다음 층으로 넘어가기 직전: 화면이 어두워진다 (다음 장면의 create 가 다시 밝힌다) */
  fadeOut() {
    this.cameras.main.fadeOut(this.calm ? 120 : 300, ...INK);
  }

  /** 다음 층을 열지 못했다: 어두워진 화면을 다시 밝힌다 (어두워진 적이 없으면 그대로) */
  fadeBack() {
    const cam = this.cameras.main;
    const fx = cam.fadeEffect;
    if (fx.direction && (fx.isRunning || fx.isComplete)) cam.fadeIn(this.calm ? 120 : 300, ...INK);
  }

  /** 화면 번쩍임 — 처음 진하기(0~1)를 정한다 (화면 한 장이 통째로 색으로 덮이지 않게). 움직임 줄이기면 하지 않는다 */
  private glow(ms: number, r: number, g: number, b: number, alpha: number) {
    if (this.calm) return;
    const cam = this.cameras.main;
    if (cam.flashEffect.isRunning) return;
    cam.flashEffect.alpha = alpha;
    cam.flash(ms, r, g, b);
  }

  /** 화면 흔들기 (월드 px · 밀리초). 더 센 흔들림이 걸려 있으면 그대로 둔다 */
  private jolt(px: number, ms: number) {
    if (this.calm) return;
    const now = this.time.now;
    if (now < this.joltEnd && px < this.joltAmp) return;
    this.joltAmp = px;
    this.joltEnd = now + ms;
    const cam = this.cameras.main;
    cam.shake(ms, px / Math.max(1, cam.width), true);
  }

  private ring(x: number, y: number, r0: number, r1: number, color: number, dur = 0.45, follow = false) {
    if (this.rings.length < 12) this.rings.push({ x, y, t: 0, dur, r0, r1, color, follow });
  }

  /** 맞은 자리에서 가장 가까운 적의 그림을 주인공 반대쪽으로 잠깐 민다 (그림만) */
  private pushBack(x: number, y: number, big: boolean) {
    let best: Enemy | null = null;
    let bd = 1e9;
    for (const e of this.run.enemies) {
      if (!e.alive || e.pending || e.hidden) continue;
      const d = (e.x - x) * (e.x - x) + (e.y - y) * (e.y - y);
      const lim = e.def.r + 14;
      if (d < bd && d < lim * lim) {
        bd = d;
        best = e;
      }
    }
    if (!best) return;
    const p = this.run.p;
    const dx = best.x - p.x;
    const dy = best.y - p.y;
    const d = Math.hypot(dx, dy) || 1;
    // 보스 · 큰 적은 덜 밀린다
    const amp = (big ? 4 : 2.5) * (best.def.boss ? 0.5 : 1);
    this.recoil.set(best.id, { dx: (dx / d) * amp, dy: (dy / d) * amp, t: RECOIL });
  }

  private fitZoom() {
    const cam = this.cameras.main;
    // 화면을 돌리거나 창 크기가 바뀌면 카메라 크기도 새 그림판에 맞춘다
    cam.setSize(this.scale.width, this.scale.height);
    this.zoom = zoomFor(this.scale.width, this.scale.height);
    cam.setZoom(this.zoom);
    this.heroFilter();
    // 층이 화면보다 작으면 가운데 (경계를 화면 크기만큼 넓힌다)
    const vw = this.scale.width / this.zoom;
    const vh = this.scale.height / this.zoom;
    const mw = this.run.map.w * TILE;
    // 세로 화면: 아래쪽은 물약 버튼·HUD 가 덮는다 → 경계를 그만큼 아래로 늘려 맵 아래쪽 방에서도 주인공이 그 위에 오게
    const padB = this.scale.height > this.scale.width ? Math.ceil(170 / this.zoom) : 0;
    const mh = this.run.map.h * TILE + padB;
    cam.setBounds(Math.min(0, (mw - vw) / 2), Math.min(0, (mh - vh) / 2), Math.max(mw, vw), Math.max(mh, vh));
  }

  /** 투사체·숫자 글자판 (코드 그림) */
  private makeFx() {
    const mk = (key: string, w: number, h: number, paint: (g: CanvasRenderingContext2D) => void) => {
      if (this.textures.exists(key)) return;
      const t = this.textures.createCanvas(key, w, h)!;
      paint(t.getContext());
      t.refresh();
    };
    const px = (g: CanvasRenderingContext2D, c: number, x: number, y: number, w = 1, h = 1) => {
      g.fillStyle = `#${c.toString(16).padStart(6, '0')}`;
      g.fillRect(x, y, w, h);
    };
    mk('crescent', 12, 12, (g) => {
      // 오른쪽으로 날아가는 초승달 (돌려서 쓴다)
      for (let y = 0; y < 12; y++) {
        const off = Math.round(Math.abs(y - 5.5) * 0.6);
        px(g, COLOR.outline, 5 - off, y, 1, 1);
        px(g, COLOR.white, 6 - off, y, 3, 1);
        px(g, COLOR.skyMid, 9 - off, y, 1, 1);
      }
    });
    mk('spore', 6, 6, (g) => {
      px(g, COLOR.outline, 1, 0, 4, 6);
      px(g, COLOR.outline, 0, 1, 6, 4);
      px(g, COLOR.win, 1, 1, 4, 4);
      px(g, COLOR.pink, 2, 2, 1, 1);
    });
    mk('rock', 8, 8, (g) => {
      px(g, COLOR.outline, 1, 0, 6, 8);
      px(g, COLOR.outline, 0, 1, 8, 6);
      px(g, COLOR.draw, 1, 1, 6, 6);
      px(g, COLOR.lineSoft, 2, 2, 2, 2);
    });
    // 2구역 적 투사체
    mk('thorn', 8, 6, (g) => {
      // 오른쪽으로 나는 가시 (돌려서 쓴다)
      px(g, COLOR.outline, 0, 2, 7, 2);
      px(g, COLOR.win, 1, 2, 5, 1);
      px(g, COLOR.outline, 6, 1, 2, 4);
      px(g, COLOR.white, 7, 2, 1, 1);
    });
    mk('venom', 8, 8, (g) => {
      px(g, COLOR.outline, 1, 0, 6, 8);
      px(g, COLOR.outline, 0, 1, 8, 6);
      px(g, COLOR.win, 1, 1, 6, 6);
      px(g, COLOR.pink, 2, 2, 2, 2);
    });
    // 3~5구역 적 투사체 (오른쪽으로 나는 모양 — 돌려서 쓴다)
    mk('shard', 9, 5, (g) => {
      px(g, COLOR.outline, 0, 1, 8, 3);
      px(g, COLOR.skyMid, 1, 2, 6, 1);
      px(g, COLOR.outline, 7, 0, 2, 5);
      px(g, COLOR.white, 8, 2, 1, 1);
    });
    mk('dart', 8, 6, (g) => {
      px(g, COLOR.outline, 0, 1, 8, 4);
      px(g, COLOR.lose, 1, 2, 6, 2);
      px(g, COLOR.panel, 5, 2, 2, 1);
    });
    mk('straw', 8, 4, (g) => {
      px(g, COLOR.outline, 0, 0, 8, 4);
      px(g, COLOR.primary, 1, 1, 6, 2);
    });
    mk('quill', 10, 6, (g) => {
      px(g, COLOR.outline, 0, 1, 10, 4);
      px(g, COLOR.primary, 1, 2, 8, 2);
      px(g, COLOR.lose, 7, 2, 2, 1);
    });
    mk('leaf', 8, 8, (g) => {
      px(g, COLOR.outline, 1, 0, 6, 8);
      px(g, COLOR.outline, 0, 1, 8, 6);
      px(g, COLOR.pink, 1, 1, 6, 6);
      px(g, COLOR.white, 2, 2, 2, 2);
    });
    mk('whirl', 14, 14, (g) => {
      px(g, COLOR.outline, 2, 1, 10, 3);
      px(g, COLOR.white, 3, 2, 8, 1);
      px(g, COLOR.outline, 3, 5, 8, 3);
      px(g, COLOR.skyMid, 4, 6, 6, 1);
      px(g, COLOR.outline, 5, 9, 5, 3);
      px(g, COLOR.white, 6, 10, 3, 1);
    });
    mk('arrow', 12, 5, (g) => {
      px(g, COLOR.outline, 0, 1, 10, 3);
      px(g, COLOR.inkSoft, 1, 2, 8, 1);
      px(g, COLOR.outline, 9, 0, 3, 5);
      px(g, COLOR.primary, 10, 1, 2, 3);
    });
    // 6~10구역 적 투사체
    mk('web', 8, 8, (g) => {
      px(g, COLOR.outline, 1, 1, 6, 6);
      px(g, COLOR.white, 2, 2, 4, 4);
      px(g, COLOR.lineSoft, 3, 3, 2, 2);
      px(g, COLOR.white, 0, 3, 8, 1);
      px(g, COLOR.white, 3, 0, 1, 8);
    });
    mk('crowfeather', 10, 6, (g) => {
      px(g, COLOR.outline, 0, 1, 10, 4);
      px(g, COLOR.skyDeep, 1, 2, 8, 2);
      px(g, COLOR.primaryLight, 8, 2, 1, 1);
    });
    mk('pollen', 6, 6, (g) => {
      px(g, COLOR.outline, 1, 0, 4, 6);
      px(g, COLOR.outline, 0, 1, 6, 4);
      px(g, COLOR.primaryLight, 1, 1, 4, 4);
      px(g, COLOR.win, 2, 2, 2, 2);
    });
    mk('petal', 8, 6, (g) => {
      px(g, COLOR.outline, 1, 0, 6, 6);
      px(g, COLOR.outline, 0, 1, 8, 4);
      px(g, COLOR.pink, 1, 1, 6, 4);
      px(g, COLOR.white, 2, 2, 2, 1);
    });
    mk('storm', 12, 12, (g) => {
      px(g, COLOR.outline, 2, 1, 8, 10);
      px(g, COLOR.outline, 1, 2, 10, 8);
      px(g, COLOR.skyDeep, 2, 2, 8, 8);
      px(g, COLOR.primaryLight, 5, 3, 2, 3);
      px(g, COLOR.primaryLight, 4, 6, 2, 3);
    });
    mk('shade', 10, 10, (g) => {
      px(g, COLOR.inkSoft, 1, 1, 8, 8);
      px(g, COLOR.outline, 2, 2, 6, 6);
      px(g, COLOR.white, 3, 4, 1, 1);
      px(g, COLOR.white, 6, 4, 1, 1);
    });
    mk('spike', 10, 6, (g) => {
      px(g, COLOR.outline, 0, 1, 8, 4);
      px(g, COLOR.draw, 1, 2, 6, 2);
      px(g, COLOR.outline, 7, 0, 3, 6);
      px(g, COLOR.lineSoft, 8, 2, 2, 2);
    });
    // 구슬 스킬 투사체 (코드 그림)
    mk('ice', 10, 8, (g) => {
      px(g, COLOR.outline, 0, 2, 10, 4);
      px(g, COLOR.skyMid, 1, 3, 8, 2);
      px(g, COLOR.white, 6, 3, 3, 1);
    });
    mk('feather', 10, 6, (g) => {
      px(g, COLOR.outline, 0, 1, 10, 4);
      px(g, COLOR.white, 1, 2, 8, 2);
      px(g, COLOR.lineSoft, 1, 3, 4, 1);
    });
    mk('fireFeather', 10, 6, (g) => {
      px(g, COLOR.outline, 0, 1, 10, 4);
      px(g, COLOR.pink, 1, 2, 8, 2);
      px(g, COLOR.primary, 5, 2, 4, 1);
    });
    mk('sonic', 8, 14, (g) => {
      px(g, COLOR.outline, 2, 0, 3, 14);
      px(g, COLOR.primaryLight, 3, 1, 1, 12);
      px(g, COLOR.outline, 5, 3, 2, 8);
      px(g, COLOR.white, 6, 4, 1, 6);
    });
    mk('wind', 12, 12, (g) => {
      for (let y = 0; y < 12; y++) {
        const off = Math.round(Math.abs(y - 5.5) * 0.5);
        px(g, COLOR.skyMid, 6 - off, y, 2, 1);
        px(g, COLOR.white, 8 - off, y, 1, 1);
      }
    });
    mk('tornado', 18, 18, (g) => {
      px(g, COLOR.outline, 3, 2, 12, 3);
      px(g, COLOR.skyMid, 4, 3, 10, 1);
      px(g, COLOR.outline, 5, 6, 9, 3);
      px(g, COLOR.teamA, 6, 7, 7, 1);
      px(g, COLOR.outline, 7, 10, 6, 3);
      px(g, COLOR.skyMid, 8, 11, 4, 1);
      px(g, COLOR.outline, 8, 14, 3, 3);
      px(g, COLOR.primaryLight, 9, 15, 1, 1);
    });
    // 손그림 투사체가 있으면 코드 그림 위에 덮는다 (늦게 읽혀도 같은 텍스처라 바로 바뀐다)
    for (const [key, w, h] of [['web', 8, 8], ['crowfeather', 10, 6], ['pollen', 6, 6], ['petal', 8, 6], ['storm', 12, 12], ['shade', 10, 10]] as const) {
      void projImage(key, w, h).then((cv) => {
        if (!cv || !this.textures.exists(key)) return;
        const t = this.textures.get(key) as Phaser.Textures.CanvasTexture;
        const g = t.getContext();
        g.clearRect(0, 0, w, h);
        g.drawImage(cv, 0, 0);
        t.refresh();
      });
    }
    if (!this.cache.bitmapFont.exists('pdigits')) {
      mk('pdigits-img', DW * DIGITS.length, DH, (g) => {
        // 3×5 흰 숫자 + 둘레 1칸 테두리 (칸 5×7)
        for (let i = 0; i < DIGITS.length; i++) {
          const on = (x: number, y: number) => x >= 0 && x < 3 && y >= 0 && y < 5 && FONT3[i][y * 3 + x] === '1';
          for (let y = -1; y <= 5; y++) for (let x = -1; x <= 3; x++) {
            if (on(x, y)) px(g, COLOR.white, i * DW + 1 + x, 1 + y);
            else if (on(x - 1, y) || on(x + 1, y) || on(x, y - 1) || on(x, y + 1)) px(g, COLOR.outline, i * DW + 1 + x, 1 + y);
          }
        }
      });
      const cfg = { image: 'pdigits-img', width: DW, height: DH, chars: DIGITS, charsPerRow: DIGITS.length, 'offset.x': 0, 'offset.y': 0, 'spacing.x': 0, 'spacing.y': 0, lineSpacing: 0 };
      this.cache.bitmapFont.add('pdigits', Phaser.GameObjects.RetroFont.Parse(this, cfg));
    }
  }

  // ---------- 타일 ----------
  private visual(x: number, y: number): number {
    const s = this.run;
    const t = tileOf(s, x, y);
    const k = (a: TileArt) => tileArtIndex(a);
    switch (t) {
      case T.VOID: return -1;
      // 무늬 바닥은 드물게 (2026-12-18: 9칸에 하나는 1 · 3구역에서 너무 자주 보였다). 무늬는 네 가지를 자리로 골라 섞는다 — 같은 금이 도장처럼 보이지 않게 (그림만, 규칙 · seed 와 무관)
      case T.FLOOR: return ((x * 7 + y * 13) % 23 === 0 ? k(WORN_FLOORS[(x * 5 + y * 3) % WORN_FLOORS.length]) : k('floor'));
      case T.WALL: {
        const below = tileOf(s, x, y + 1);
        return below !== T.WALL && below !== T.VOID ? k('wallFace') : k('wallTop');
      }
      case T.DOOR: {
        const owner = s.doorOwner.get(y * s.map.w + x);
        return owner !== undefined && s.locked.has(owner) ? k('doorLocked') : k('doorOpen');
      }
      case T.WATER: return k('water');
      case T.PILLAR: return k('pillar');
      case T.GATE: return k('gate');
      case T.ROCK: return k('rock');
      case T.SWITCH: return k('switch');
      case T.SWITCH_ON: return k('switchOn');
      case T.VINE: return k('vine');
      case T.STAIRS: return k('stairs');
      case T.CHEST: return k('chest');
      case T.CHEST_OPEN: return k('chestOpen');
      case T.PEDESTAL: return k('pedestal');
      case T.PEDESTAL_EMPTY: return k('pedestalEmpty');
      case T.SHOP: return k('shop');
      case T.FOUNTAIN: return k('fountain');
      case T.FOUNTAIN_DRY: return k('fountainDry');
      case T.RUBBLE: return k('rubble');
      case T.PLATE: return k('plate');
      case T.PLATE_ON: return k('plateOn');
      case T.BRAZIER: return k('brazier');
      case T.BRAZIER_LIT: return k('brazierLit');
      case T.POST: return k('post');
      case T.COLD_WATER: return k('coldWater');
      case T.ICE: return k('ice');
      case T.BELL: return k('bell');
      case T.BELL_ON: return k('bellOn');
      case T.GONG: return k('gong');
      case T.GONG_ON: return k('gongOn');
      case T.BOULDER: return k('boulder');
      case T.PIT: return k('pit');
      case T.ROD: return k('rod');
      case T.ROD_ON: return k('rodOn');
      case T.PUFF: return k('puff');
      case T.BARS: return k('bars');
      case T.MIRROR_A: return k('mirrorA');
      case T.MIRROR_B: return k('mirrorB');
      case T.FOG: return k('fog');
      case T.WISH: return k('wish');
    }
    return k('floor');
  }
  /** fx = 바뀐 칸의 연출도 (상자가 열릴 때 터지는 빛 — 처음 그릴 때는 뺀다) */
  private refreshTiles(fx = false) {
    const s = this.run;
    const chest = tileArtIndex('chest');
    const open = tileArtIndex('chestOpen');
    for (let y = 0; y < s.map.h; y++) {
      for (let x = 0; x < s.map.w; x++) {
        const v = this.visual(x, y);
        const i = y * s.map.w + x;
        if (this.shown[i] === v) continue;
        if (fx && this.shown[i] === chest && v === open) this.chestFx((x + 0.5) * TILE, (y + 0.5) * TILE);
        this.shown[i] = v;
        if (v < 0) this.layer.removeTileAt(x, y);
        else this.layer.putTileAt(v, x, y);
      }
    }
  }

  /** 상자가 열렸다: 빛 고리 + 반짝임 + 색종이 */
  private chestFx(x: number, y: number) {
    this.ring(x, y, 4, 26, COLOR.primaryLight, 0.45);
    this.later.push({ t: 0.1, go: () => this.ring(x, y, 4, 18, COLOR.white, 0.4) });
    phaserFx(this, 'crit', x, y - 2, { scale: 0.45, center: true, depth: PFX_DEPTH });
    phaserFx(this, 'confetti', x, y - 14, { scale: 0.45, depth: PFX_DEPTH });
    this.jolt(1.5, 100);
  }

  // ---------- 돌리기 ----------
  update(_time: number, delta: number) {
    const s = this.run;
    const dt = Math.min(delta, 100) / 1000;
    if (!this.paused && !s.over) {
      this.acc += dt;
      let n = 0;
      while (this.acc >= STEP && n++ < 6 && !s.over && !this.paused) {
        this.acc -= STEP;
        this.hooks.step(this.hooks.input());
        this.hooks.consume();
        if (s.events.length) {
          const evs = s.events.splice(0);
          this.takeEvents(evs);
          this.hooks.onEvents(evs, s);
        }
      }
      if (this.acc > STEP * 6) this.acc = 0;
    }
    this.draw(this.paused ? 0 : dt, dt);
    this.hooks.onFrame(s);
  }

  private takeEvents(evs: SimEvent[]) {
    let tiles = false;
    for (const ev of evs) {
      switch (ev.t) {
        case 'swing':
          if (ev.kind !== 'snake') {
            const big = ev.combo === 3 || ev.kind !== 'basic';
            // pixelfx 베기 (주인 2026-12-08). 그림을 못 읽었으면 예전 코드 칼 자국
            if (!this.swingFx(this.run.p.face, big)) this.slash = { t: 0.14, face: this.run.p.face, big };
          }
          break;
        case 'hit':
          this.number(ev.x, ev.y, ev.dmg, ev.big);
          phaserFx(this, ev.big ? 'crit' : 'hit', ev.x, ev.y, { scale: ev.big ? 0.5 : 0.36, flip: ev.x < this.run.p.x, center: true, depth: PFX_DEPTH });
          this.pushBack(ev.x, ev.y, ev.big);
          if (ev.big) this.jolt(2, 90);
          break;
        case 'hurt':
          if (ev.dmg > 0) {
            this.number(this.run.p.x, this.run.p.y + HEAD_TOP - 2, ev.dmg, false, true);
            // 크게 맞을수록 세게 (남은 체력에 견준 크기)
            this.jolt(2.5 + Math.min(3, (ev.dmg / Math.max(1, this.run.p.hp + ev.dmg)) * 8), 160);
          } else this.jolt(1.5, 90);
          break;
        case 'kill': {
          const sp = this.foes.get(ev.id);
          this.recoil.delete(ev.id);
          if (sp) {
            const big = sp.displayWidth > 20;
            // 납작해졌다가 부풀며 사라진다
            sp.setTintFill(COLOR.white);
            this.tweens.add({ targets: sp, scaleX: sp.scaleX * 1.35, scaleY: sp.scaleY * 0.7, duration: 70, yoyo: true, onComplete: () => sp.clearTint() });
            this.tweens.add({ targets: sp, alpha: 0, scale: sp.scaleX * 1.4, delay: 140, duration: 220, onComplete: () => sp.setVisible(false) });
            phaserFx(this, 'poof', sp.x, sp.y + sp.displayHeight / 2, { scale: Math.max(0.35, sp.displayWidth / 60), depth: PFX_DEPTH });
            this.ring(sp.x, sp.y, 3, big ? 22 : 13, COLOR.white, 0.3);
            this.jolt(big ? 3.5 : 1.5, big ? 160 : 80);
          }
          break;
        }
        case 'bossDown': {
          const b = this.run.boss;
          if (b) {
            // 여러 번 터지고 마지막에 크게 한 번
            const n = this.calm ? 2 : 6;
            for (let i = 0; i < n; i++) {
              this.time.delayedCall(i * 130, () => {
                const a = i * 2.4;
                phaserFx(this, 'boom', b.x + Math.cos(a) * 16, b.y + 8 + Math.sin(a) * 10, { scale: 0.5 + (i % 2) * 0.15, depth: PFX_DEPTH });
                this.ring(b.x, b.y, 6, 30 + i * 5, i % 2 ? COLOR.primaryLight : COLOR.white, 0.4);
                this.jolt(3.5, 120);
              });
            }
            this.time.delayedCall(n * 130 + 60, () => {
              phaserFx(this, 'boom', b.x, b.y + 12, { scale: 1, depth: PFX_DEPTH });
              phaserFx(this, 'confetti', b.x, b.y - 20, { scale: 0.8, depth: PFX_DEPTH });
              this.ring(b.x, b.y, 8, 70, COLOR.white, 0.6);
              this.ring(b.x, b.y, 4, 48, COLOR.primary, 0.75);
              this.jolt(7, 420);
              this.glow(260, 255, 255, 255, 0.8);
            });
          }
          phaserFx(this, 'confetti', this.run.p.x, this.run.p.y - 30, { scale: 0.7, depth: PFX_DEPTH });
          this.jolt(5, 300);
          this.glow(180, 255, 255, 255, 0.6);
          break;
        }
        case 'level': {
          // 주인공 둘레: 퍼지는 고리 두 겹 + 빛 + 색종이 (알림 · 소리는 app.ts)
          const p = this.run.p;
          this.heroFlash = 0.4;
          this.ring(0, -BODY_UP, 6, 34, COLOR.primaryLight, 0.55, true);
          this.time.delayedCall(120, () => this.ring(0, -BODY_UP, 6, 46, COLOR.white, 0.6, true));
          phaserFx(this, 'heal', p.x, p.y + 6, { scale: 0.6, depth: PFX_DEPTH });
          phaserFx(this, 'confetti', p.x, p.y - 26, { scale: 0.5, depth: PFX_DEPTH });
          this.glow(160, 255, 236, 160, 0.45);
          break;
        }
        case 'gate':
        case 'plate':
        case 'plateReset':
        case 'fire':
        case 'rock':
        case 'chest':
        case 'lock':
        case 'unlock':
        case 'orb':
        case 'fountain':
        case 'stairsShown':
        case 'legend':
        case 'ice':
        case 'ring':
        case 'ringReset':
        case 'boulder':
        case 'bars':
        case 'fog':
        case 'wishRise':
        case 'wish':
          tiles = true;
          break;
      }
    }
    if (tiles) this.refreshTiles(true);
  }

  private number(x: number, y: number, n: number, big: boolean, hurt = false) {
    const it = this.nums[this.numNext++ % this.nums.length];
    it.o.setText(String(n)).setPosition(Math.round(x), Math.round(y)).setVisible(true).setAlpha(1).setTint(hurt ? COLOR.pink : big ? COLOR.primary : COLOR.white);
    // 치명타는 두 배 크기로, 조금 더 오래 · 더 높이
    it.base = big ? 2 : 1;
    it.age = 0;
    it.o.setScale(this.calm ? it.base : it.base * 0.4).setDepth(big ? 6001 : 6000);
    it.t = big ? 0.9 : 0.7;
    it.vy = big ? -26 : -18;
  }

  /** dt = 게임 시간 (멈추면 0), real = 실제 시간 (층을 깬 뒤 멈춘 화면에서도 끝까지 가는 연출용) */
  private draw(dt: number, real = dt) {
    const s = this.run;
    const p = s.p;
    if (this.later.length) this.later = this.later.filter(l => (l.t -= dt) > 0 || (l.go(), false));
    // 캐릭터
    this.hero.setPosition(Math.round(p.x), Math.round(p.y + 3));
    this.hero.setDepth(p.y);
    this.shadow.setPosition(Math.round(p.x), Math.round(p.y + 2));
    let col = 0;
    if (p.swing) col = attackCol(p.swing.t / p.swing.dur);
    else if (p.moving) col = walkCol(p.walkT);
    const f = frameIndex(p.face, col);
    const blink = (p.inv > 0 && Math.floor(s.t * 20) % 2 === 0) || p.hurtT > 0.2;
    for (const part of this.heroParts) {
      part.setFrame(f);
      if (p.hurtT > 0.15) part.setTintFill(COLOR.pink);
      else if (this.heroFlash > 0 && Math.floor(this.heroFlash * 16) % 2 === 1) part.setTintFill(COLOR.white);
      else if (p.gale > 0 && Math.floor(s.t * 6) % 2 === 0) part.setTint(COLOR.primaryLight);
      else part.clearTint();
    }
    this.hero.setAlpha(blink ? 0.55 : 1);
    if (this.heroFlash > 0) this.heroFlash -= real;

    // 적 (보스가 부른 졸개처럼 나중에 생긴 적도)
    for (const e of s.enemies) {
      const sp = this.foes.get(e.id) ?? this.foeSprite(e);
      if (!e.alive) continue;
      // 아직 나오지 않은 무리 · 땅속의 이무기는 보이지 않는다
      sp.setVisible(!e.pending && !e.hidden);
      if (e.pending || e.hidden) continue;
      const S = enemySize(e.def.art ?? e.def.id);
      const frozen = e.freeze > 0 || e.stun > 0;
      const bob = e.active && e.def.ai !== 'ranged' && !frozen ? Math.floor(s.t * 6 + e.id) % 2 : 0;
      const wind = e.state === 'windup' || e.state.endsWith('Wind');
      sp.setFrame(e.hitFlash > 0 ? 3 : wind ? 2 : bob);
      const lift = this.foeLift(e);
      // 맞은 반동 (그림만): 주인공 반대쪽으로 밀렸다 돌아오고, 잠깐 납작해진다
      const rc = this.recoil.get(e.id);
      let rk = 0;
      if (rc) {
        rc.t -= dt;
        if (rc.t <= 0) this.recoil.delete(e.id);
        else rk = Math.sin((rc.t / RECOIL) * Math.PI * 0.5);
      }
      sp.setPosition(Math.round(e.x + (rc ? rc.dx * rk : 0)), Math.round(e.y + (rc ? rc.dy * rk : 0) - (e.def.fly ? 4 : 0) - (S > 16 ? S / 2 - e.def.r : 0) - lift));
      sp.setFlipX(e.faceX < 0);
      sp.setDepth(e.y + e.def.r + (lift ? 200 : 0));
      // 까마귀 그림자는 살짝 흐리다 (진짜 대왕은 또렷하다)
      sp.setAlpha(e.wake > 0 ? 0.5 + 0.5 * (Math.floor(s.t * 12) % 2) : e.def.ai === 'decoy' ? 0.82 : 1);
      // 커진 어둑시니
      const sc = e.guard === 'dark' ? 1.5 : 1;
      sp.setScale(sc * (1 - 0.12 * rk), sc * (1 + 0.14 * rk));
      if (e.guard === 'ice') sp.setTint(Math.floor(s.t * 3) % 2 === 0 ? COLOR.white : COLOR.skyMid);
      else if (e.guard === 'cloud') sp.setTint(Math.floor(s.t * 3) % 2 === 0 ? COLOR.lineSoft : COLOR.draw);
      else if (e.def.ai === 'drum') {
        if (e.lit > 0) sp.setTint(Math.floor(s.t * 8) % 2 === 0 ? COLOR.primaryLight : COLOR.white);
        else sp.clearTint();
      }
      else if (e.state === 'stun' || e.stun > 0) sp.setTint(COLOR.skyMid);
      else if (e.freeze > 0) sp.setTintFill(COLOR.skyMid);
      else if (e.burn > 0 && Math.floor(s.t * 8) % 2 === 0) sp.setTint(COLOR.primaryDeep);
      else if (e.slowT > 0) sp.setTint(COLOR.skyTop);
      else if (e.rage && Math.floor(s.t * 4) % 2 === 0) sp.setTint(COLOR.pink);
      else sp.clearTint();
    }

    // 투사체
    const live = new Set<number>();
    for (const pr of s.projs) {
      live.add(pr.id);
      let o = this.projs.get(pr.id);
      if (!o) {
        const key = this.textures.exists(pr.kind) ? pr.kind : 'spore';
        o = this.add.image(pr.x, pr.y, key).setDepth(4000);
        this.projs.set(pr.id, o);
      }
      o.setPosition(Math.round(pr.x), Math.round(pr.y));
      if (AIMED.has(pr.kind)) o.setRotation(Math.atan2(pr.vy, pr.vx));
      else if (pr.kind === 'tornado' || pr.kind === 'whirl' || pr.kind === 'storm') o.setFlipX(Math.floor(s.t * 10) % 2 === 0);
      else if (pr.kind === 'leaf' || pr.kind === 'petal' || pr.kind === 'web') o.setRotation(s.t * 6);
      // 되받아친 투사체는 흰빛
      if (pr.from === 'p' && REFLECT_TINT.has(pr.kind)) o.setTint(COLOR.white);
    }
    for (const [id, o] of this.projs) {
      if (!live.has(id)) {
        o.destroy();
        this.projs.delete(id);
      }
    }

    // 바닥 위: 남는 바닥(서리 · 불) · 공격 예고 · 떨어지는 공격 · 수호 거인
    const g = this.under;
    g.clear();
    // 빨리 걸을 때 발밑 먼지 (뒤에 남는 작은 흙먼지)
    if (p.moving && running(s)) {
      this.puffNext -= dt;
      if (this.puffNext <= 0) {
        this.puffNext = 0.09;
        this.puffs.push({ x: p.x + (this.puffs.length % 2 ? 2 : -2), y: p.y + 2, t: 0.32 });
      }
    }
    for (const f of this.puffs) {
      f.t -= dt;
      if (f.t <= 0) continue;
      const k = f.t / 0.32;
      g.fillStyle(COLOR.lineSoft, 0.55 * k);
      g.fillCircle(f.x, f.y - (1 - k) * 2, 1.5 + (1 - k) * 2.5);
    }
    this.puffs = this.puffs.filter((f) => f.t > 0);
    for (const h of s.hazards) {
      const fade = Math.min(1, h.t / 0.5);
      const c = h.status.kind === 'slow' ? COLOR.skyMid : h.status.kind === 'burn' ? COLOR.primaryDeep : COLOR.win;
      g.fillStyle(c, 0.32 * fade);
      g.fillCircle(h.x, h.y, h.r);
      g.lineStyle(1, h.status.kind === 'slow' ? COLOR.white : COLOR.pink, 0.6 * fade);
      g.strokeCircle(h.x, h.y, h.r);
    }
    // 네모로 떨어지는 공격 (꽃밭 한 켠 · 무너지는 다리)
    for (const r of s.rects) {
      const t = Math.min(1, r.t / r.total);
      g.fillStyle(COLOR.pink, 0.12 + t * 0.22);
      g.fillRect(r.x0, r.y0, r.x1 - r.x0, r.y1 - r.y0);
      g.lineStyle(1, COLOR.pink, 0.9);
      g.strokeRect(r.x0, r.y0, r.x1 - r.x0, r.y1 - r.y0);
    }
    for (const k of s.strikes) {
      const t = Math.min(1, k.t / k.total);
      g.fillStyle(COLOR.pink, 0.15 + t * 0.25);
      g.fillCircle(k.x, k.y, k.r * (0.3 + 0.7 * t));
      g.lineStyle(1, COLOR.pink, 0.9);
      g.strokeCircle(k.x, k.y, k.r);
    }
    for (const e of s.enemies) {
      const t = e.tele;
      if (!e.alive || !t) continue;
      const k = Math.min(1, t.t / t.total);
      g.fillStyle(COLOR.pink, 0.18 + k * 0.22);
      g.lineStyle(1, COLOR.pink, 0.9);
      if (t.kind === 'circle') {
        g.fillCircle(t.x, t.y, t.r * (0.35 + 0.65 * k));
        g.strokeCircle(t.x, t.y, t.r);
      } else if (t.kind === 'fan') {
        // 번개 줄기: 부채꼴 n 갈래 (굵기 = 맞는 폭)
        g.lineStyle(t.r * 2 * (0.3 + 0.7 * k), COLOR.pink, 0.2 + k * 0.25);
        for (let i = 0; i < (t.n ?? 1); i++) {
          const a = beamAng(t, i);
          g.lineBetween(t.x, t.y, t.x + Math.cos(a) * t.len, t.y + Math.sin(a) * t.len);
        }
      } else if (t.kind === 'cross') {
        // 여러 갈래 선 (불가사리 쇠가시)
        g.lineStyle(t.r * 2 * (0.4 + 0.6 * k), COLOR.pink, 0.22 + k * 0.2);
        const n = t.n ?? 8;
        for (let i = 0; i < n; i++) {
          const a = (t.ang ?? 0) + (i / n) * Math.PI * 2;
          g.lineBetween(t.x, t.y, t.x + Math.cos(a) * t.len, t.y + Math.sin(a) * t.len);
        }
      } else {
        const ex = t.x + t.dx * t.len;
        const ey = t.y + t.dy * t.len;
        g.lineStyle(t.r * 2 * (0.4 + 0.6 * k), COLOR.pink, 0.22 + k * 0.2);
        g.lineBetween(t.x, t.y, ex, ey);
      }
    }
    for (const f of s.fx) this.drawFx(g, f, false);
    if (p.giant) {
      // 거대 무사 (반투명, 캐릭터 뒤)
      const gx = Math.round(p.x);
      const gy = Math.round(p.y);
      g.fillStyle(COLOR.teamA, 0.35);
      g.fillRoundedRect(gx - 11, gy - 40, 22, 30, 4);
      g.fillCircle(gx, gy - 44, 7);
      g.lineStyle(1, COLOR.outline, 0.6);
      g.strokeRoundedRect(gx - 11, gy - 40, 22, 30, 4);
      g.fillStyle(COLOR.primary, 0.8);
      g.fillRect(gx - 9, gy - 8, Math.round(18 * (p.giant.hp / p.giant.max)), 2);
    }

    // 위: 칼 자국 · 영체 팔 · 적 체력
    const o = this.over;
    o.clear();
    if (this.slash) {
      this.slash.t -= dt;
      if (this.slash.t <= 0) this.slash = null;
      else this.drawSlash(o, this.slash.face, this.slash.big, this.slash.t / 0.14);
    }
    if (p.armFx > 0) {
      const [fx, fy] = [[0, 1], [-1, 0], [1, 0], [0, -1]][p.face];
      const cx = p.x + fx * 17;
      const cy = p.y - BODY_UP + fy * 17;
      o.fillStyle(COLOR.skyMid, 0.55 * (p.armFx / 0.25));
      o.fillCircle(cx, cy, 10);
      o.lineStyle(1, COLOR.white, 0.9);
      o.strokeCircle(cx, cy, 10);
    }
    for (const e of s.enemies) if (e.alive && e.active && !e.pending && e.hp < e.max && !e.def.boss) this.hpBar(o, e);
    const guide = guideTarget(s);
    if (guide) this.drawGuide(o, p.x, p.y - BODY_UP, guide.x, guide.y, s.t);
    for (const f of s.fx) this.drawFx(o, f, true);
    // 퍼지는 고리 (실제 시간으로 — 층을 깬 뒤에도 끝까지)
    if (this.rings.length) {
      for (const r of this.rings) {
        r.t += real;
        const k = Math.min(1, r.t / r.dur);
        const e = 1 - (1 - k) * (1 - k);
        const x = r.follow ? p.x + r.x : r.x;
        const y = r.follow ? p.y + r.y : r.y;
        o.lineStyle(Math.max(1, 3 * (1 - k)), r.color, 0.9 * (1 - k));
        o.strokeCircle(x, y, r.r0 + (r.r1 - r.r0) * e);
      }
      this.rings = this.rings.filter((r) => r.t < r.dur);
    }
    for (const f of s.fx) {
      if (this.fxSeen.has(f)) continue;
      this.fxSeen.add(f);
      const m = FX_PFX[f.kind];
      if (m) phaserFx(this, m[0], f.x, f.y + (m[0] === 'bolt' ? 2 : m[0] === 'boom' || m[0] === 'heal' || m[0] === 'frost' ? f.r * 0.25 : 0), { scale: m[1](f.r), center: m[0] === 'hit' || m[0] === 'shatter', depth: PFX_DEPTH });
    }
    this.drawAura(o);
    if (s.wind) this.drawWind(o, s.wind.dx, s.wind.dy);
    if (s.vortex) this.drawVortex(o, s.vortex.x, s.vortex.y);
    // 어둑시니 3단계: 방이 어두워진다 (캐릭터 둘레만 밝다)
    this.dark.clear();
    const dk = s.boss && s.boss.alive && s.boss.def.ai === 'eodugsini' && s.boss.phase >= 3;
    if (dk) {
      this.dark.lineStyle(520, COLOR.outline, s.boss!.guard === 'dark' ? 0.55 : 0.3);
      this.dark.strokeCircle(p.x, p.y - BODY_UP, 76 + 260);
    }

    // 숫자
    for (const n of this.nums) {
      if (n.t <= 0) continue;
      n.t -= dt;
      n.o.y += n.vy * dt;
      n.vy += 30 * dt;
      // 튀어나오기: 작게 시작해 조금 넘치게 커졌다가 제 크기로, 끝에는 흐려진다
      if (n.age < NUM_POP) {
        n.age += dt;
        const k = Math.min(1, n.age / NUM_POP);
        n.o.setScale(this.calm ? n.base : n.base * (k < 0.6 ? 0.4 + (k / 0.6) * 0.95 : 1.35 - ((k - 0.6) / 0.4) * 0.35));
      }
      if (n.t < 0.2) n.o.setAlpha(Math.max(0, n.t / 0.2));
      if (n.t <= 0) n.o.setVisible(false);
    }
  }

  /** 길 안내 화살표: 캐릭터 둘레에서 다음 방 · 계단 쪽을 가리킨다 (가까이 오면 사라진다) */
  private drawGuide(o: Phaser.GameObjects.Graphics, px: number, py: number, tx: number, ty: number, t: number) {
    const dx = tx - px;
    const dy = ty - py;
    const d = Math.hypot(dx, dy);
    if (d < 40) return;
    const ux = dx / d;
    const uy = dy / d;
    // 위쪽을 가리킬 때는 더 멀리: 머리(2등신이라 몸 가운데에서 30px 위까지)와 머리 장식을 가리지 않게 머리 위로 올린다
    const r = 22 + Math.max(0, -uy) * 16 + Math.sin(t * 6) * 2;
    const cx = px + ux * r;
    const cy = py + uy * r;
    const tip = { x: cx + ux * 7, y: cy + uy * 7 };
    const l = { x: cx - uy * 5 - ux * 2, y: cy + ux * 5 - uy * 2 };
    const rr = { x: cx + uy * 5 - ux * 2, y: cy - ux * 5 - uy * 2 };
    o.fillStyle(COLOR.primary, 0.95);
    o.lineStyle(1.5, COLOR.outline, 1);
    o.fillTriangle(tip.x, tip.y, l.x, l.y, rr.x, rr.y);
    o.strokeTriangle(tip.x, tip.y, l.x, l.y, rr.x, rr.y);
  }

  private foeSprite(e: Enemy) {
    const sp = this.add.sprite(e.x, e.y, `E:${e.def.art ?? e.def.id}`, 0).setOrigin(0.5, 0.5);
    if (e.pending) sp.setVisible(false);
    this.foes.set(e.id, sp);
    return sp;
  }

  /** 구슬 스킬·장치 효과 (코드 그림). top = 캐릭터 위에 그리는 것 */
  private drawFx(g: Phaser.GameObjects.Graphics, f: Fx, top: boolean) {
    const k = Math.max(0, f.t / f.dur);
    const grow = 1 - k;
    const ring = (color: number, fill: number) => {
      g.fillStyle(color, fill * k);
      g.fillCircle(f.x, f.y, f.r * (0.4 + 0.6 * grow));
      g.lineStyle(2, color, 0.9 * k);
      g.strokeCircle(f.x, f.y, f.r * (0.4 + 0.6 * grow));
    };
    const line = (color: number, w: number) => {
      g.lineStyle(w, color, 0.9 * k);
      g.lineBetween(f.x, f.y, f.x2 ?? f.x, f.y2 ?? f.y);
    };
    switch (f.kind) {
      case 'fireWave': if (!top) ring(COLOR.primaryDeep, 0.35); break;
      case 'fireHit': if (top) ring(COLOR.pink, 0.5); break;
      case 'freeze': if (!top) ring(COLOR.skyMid, 0.4); break;
      case 'wool': if (!top) ring(COLOR.white, 0.45); break;
      case 'chord': if (!top) { ring(COLOR.primaryLight, 0.2); g.strokeCircle(f.x, f.y, f.r * 0.6 * (0.4 + 0.6 * grow)); } break;
      case 'explode': if (!top) ring(COLOR.pink, 0.4); break;
      case 'burst': if (!top) ring(COLOR.skyTop, 0.35); break;
      case 'storm': if (!top) ring(COLOR.teamA, 0.25); break;
      case 'dust': if (!top) ring(COLOR.draw, 0.4); break;
      case 'spawn': if (!top) ring(COLOR.pink, 0.25); break;
      case 'wispBurst': if (!top) ring(COLOR.skyTop, 0.45); break;
      case 'icicle': if (!top) ring(COLOR.white, 0.5); break;
      case 'ember': if (!top) ring(COLOR.primaryDeep, 0.45); break;
      case 'zap':
        // 낙뢰: 하늘에서 내리꽂는 번개 + 땅의 원
        if (top) {
          g.lineStyle(2, COLOR.primaryLight, k);
          g.lineBetween(f.x - 2, f.y - 50, f.x + 3, f.y - 24);
          g.lineBetween(f.x + 3, f.y - 24, f.x, f.y);
        } else ring(COLOR.primaryLight, 0.45);
        break;
      case 'hail': if (!top) ring(COLOR.white, 0.5); break;
      case 'thornCage': if (!top) ring(COLOR.win, 0.5); break;
      case 'heal': if (!top) ring(COLOR.win, 0.25); break;
      case 'drumHit': if (top) ring(COLOR.primaryLight, 0.5); break;
      case 'beam': if (top) { g.lineStyle(Math.max(2, f.r * 1.4) * k, COLOR.primaryLight, 0.9 * k); g.lineBetween(f.x, f.y, f.x2 ?? f.x, f.y2 ?? f.y); g.lineStyle(1, COLOR.white, k); g.lineBetween(f.x, f.y, f.x2 ?? f.x, f.y2 ?? f.y); } break;
      case 'rectHit':
        if (!top) {
          g.fillStyle(COLOR.pink, 0.35 * k);
          g.fillRect(f.x, f.y, (f.x2 ?? f.x) - f.x, (f.y2 ?? f.y) - f.y);
        }
        break;
      case 'gust': if (top) { g.lineStyle(f.r * 2 * k, COLOR.white, 0.35 * k); g.lineBetween(f.x, f.y, f.x2 ?? f.x, f.y2 ?? f.y); } break;
      case 'orbRise':
        // 전설 구슬이 솟아오른다: 빛기둥 + 퍼지는 원
        if (top) {
          g.fillStyle(COLOR.primaryLight, 0.35 * k);
          g.fillRect(f.x - 6, f.y - 80 * grow, 12, 80 * grow);
        } else ring(COLOR.primary, 0.3);
        break;
      case 'spark': if (top) ring(COLOR.white, 0.8); break;
      case 'parry': if (top) { g.lineStyle(2, COLOR.primary, 0.9 * k); g.strokeCircle(f.x, f.y, f.r); } break;
      case 'bolt':
        if (top) {
          // 하늘에서 떨어지는 번개 + 땅의 원
          g.lineStyle(3, COLOR.primaryLight, k);
          g.lineBetween(f.x - 3, f.y - 60, f.x + 4, f.y - 30);
          g.lineBetween(f.x + 4, f.y - 30, f.x - 2, f.y - 14);
          g.lineBetween(f.x - 2, f.y - 14, f.x, f.y);
        } else ring(COLOR.primaryLight, 0.3);
        break;
      case 'chain': if (top) { line(COLOR.primaryLight, 3); line(COLOR.white, 1); } break;
      case 'whip': if (top) { line(COLOR.win, 3); line(COLOR.outline, 1); } break;
      case 'slash': if (top) { line(COLOR.white, 3); line(COLOR.lineSoft, 1); } break;
      case 'sweep':
        if (top) {
          g.lineStyle(4, COLOR.win, 0.8 * k);
          g.beginPath();
          g.arc(f.x, f.y, f.r * (0.6 + 0.4 * grow), (f.ang ?? 0) - (f.arc ?? 2) / 2, (f.ang ?? 0) + (f.arc ?? 2) / 2);
          g.strokePath();
        }
        break;
    }
  }

  /** 영등할미 샛바람: 화면을 가로지르는 흰 바람 줄 (부는 쪽으로 흐른다) */
  private drawWind(g: Phaser.GameObjects.Graphics, dx: number, dy: number) {
    const cam = this.cameras.main;
    const v = cam.worldView;
    const t = this.run.t;
    g.lineStyle(1, COLOR.white, 0.55);
    for (let i = 0; i < 14; i++) {
      const a = (i * 0.618) % 1;
      const b = (i * 0.377 + 0.13) % 1;
      const span = dx ? v.width : v.height;
      const off = ((a * span + t * 90) % span + span) % span;
      if (dx) {
        const x = dx > 0 ? v.x + off : v.right - off;
        const y = v.y + b * v.height;
        g.lineBetween(x, y, x - dx * 14, y);
      } else {
        const y = dy > 0 ? v.y + off : v.bottom - off;
        const x = v.x + b * v.width;
        g.lineBetween(x, y, x, y - dy * 14);
      }
    }
  }

  /** 흑룡·어둑시니 소용돌이: 한 점으로 빨려드는 줄 */
  private drawVortex(g: Phaser.GameObjects.Graphics, x: number, y: number) {
    const t = this.run.t;
    g.lineStyle(1, COLOR.skyMid, 0.5);
    for (let i = 0; i < 10; i++) {
      const a = i * 0.628 + t * 1.5;
      const r = 40 + ((i * 37 + t * 50) % 90);
      g.lineBetween(x + Math.cos(a) * r, y + Math.sin(a) * r, x + Math.cos(a + 0.35) * (r - 14), y + Math.sin(a + 0.35) * (r - 14));
    }
  }

  /** 캐릭터 둘레: 물 보호막 · 결계 · 막기 · 깃털 방벽 · 혈기 · 시전 · 쌓은 연타 */
  private drawAura(g: Phaser.GameObjects.Graphics) {
    const s = this.run;
    const p = s.p;
    const x = p.x;
    const y = p.y - BODY_UP;
    if (p.shield) {
      g.fillStyle(COLOR.teamA, 0.18);
      g.fillCircle(x, y, 14);
      g.lineStyle(1, COLOR.skyMid, 0.9);
      g.strokeCircle(x, y, 14);
    }
    if (p.barrier > 0) {
      g.fillStyle(COLOR.win, 0.22);
      g.fillCircle(x, y, 17);
      g.lineStyle(2, COLOR.win, 0.9);
      g.strokeCircle(x, y, 17);
    }
    if (p.parry > 0) {
      g.lineStyle(2, COLOR.primary, 0.9);
      g.strokeCircle(x, y, 13);
    }
    if (p.gap > 0) {
      g.lineStyle(1, COLOR.pink, 0.7);
      g.strokeCircle(x, y, 12);
    }
    if (p.reflect > 0 && Math.floor(s.t * 8) % 2 === 0) {
      g.lineStyle(1, COLOR.pink, 0.9);
      g.strokeCircle(x, y, 15);
    }
    if (p.blades > 0) {
      const R = prm('rooster', 'bladeR', 20);
      for (let i = 0; i < 4; i++) {
        const a = s.t * 6 + (i * Math.PI) / 2;
        g.fillStyle(COLOR.white, 1);
        g.fillRect(Math.round(x + Math.cos(a) * R) - 2, Math.round(y + Math.sin(a) * R) - 1, 4, 3);
        g.lineStyle(1, COLOR.outline, 1);
        g.strokeRect(Math.round(x + Math.cos(a) * R) - 2, Math.round(y + Math.sin(a) * R) - 1, 4, 3);
      }
    }
    if (p.blood > 0) {
      g.lineStyle(1, COLOR.pink, 0.5 + 0.4 * (Math.floor(s.t * 6) % 2));
      g.strokeCircle(x, y, 11);
    }
    if (p.cast) {
      const k = p.cast.t / p.cast.total;
      g.fillStyle(COLOR.primaryDeep, 0.25 + 0.3 * k);
      g.fillCircle(x, y + 6, 8 + 10 * k);
    }
    if (p.storm > 0 && p.stacks > 0) {
      g.fillStyle(COLOR.skyTop, 0.9);
      for (let i = 0; i < Math.min(20, p.stacks); i++) g.fillRect(Math.round(x - 10 + (i % 10) * 2), Math.round(p.y + HEAD_TOP - 3 - Math.floor(i / 10) * 2), 1, 1);
    }
  }

  /**
   * pixelfx 칼 휘두르기 — 이펙트의 호가 캐릭터 그림의 칼끝이 지나가는 길 위에 오게 놓는다 (주인 2026-12-09 "칼 끝쪽에").
   * 칼 레이어(public/art/char/sword_*.png · swordBack_*.png) 공격 칸 5 → 6 → 7 의 칼끝이 발에서 (월드 px):
   *   아래 (9.5,-34.5) → (9,0.5) → (-1.5,-4.5) · 왼쪽 (-9.5,-35) → (-22.5,-14) → (-16.5,-1.5)
   *   오른쪽 (9,-35) → (22,-14) → (16,-1.5) · 위 (-9.5,-35.5) → (12.5,-34) → (17,-15.5)
   * 베기(slash) 호의 세 점 (10,-53) · (38,-32) · 끝 반짝임 (32,-16) 을 이 세 칼끝에 맞춘 배율 · 각도 · 자리 (최소제곱).
   * 큰 베기(cleave)는 땅을 내리찍는 그림이라 기울이지 않고, 땅 불꽃이 칼이 내려오는 앞쪽 땅에 오게 놓는다 (아래를 볼 때는 얼굴을 가려 베기를 쓴다).
   * 칼이 내려오기 시작하는 칸 6 에 맞춰 늦게 띄운다. 그림이 아직 없으면 false
   */
  private swingFx(face: number, big: boolean): boolean {
    if (!this.textures.exists('pfx-slash') || !this.textures.exists('pfx-cleave')) return false;
    const p = this.run.p;
    const dur = p.swing?.dur ?? 0.26;
    type Pose = [name: 'slash' | 'cleave', x: number, y: number, scale: number, angle: number, flip: boolean];
    // 얼굴 방향 0 아래 · 1 왼쪽 · 2 오른쪽 · 3 위
    const SLASH: Pose[] = [['slash', -29.3, -15, 0.82, 0.96, false], ['slash', 11.7, 1, 0.76, -0.32, true], ['slash', -11.7, 1, 0.76, 0.32, false], ['slash', 0.4, 3.1, 0.75, -0.47, false]];
    const CLEAVE: Pose[] = [SLASH[0], ['cleave', -8.2, -2, 0.51, 0, true], ['cleave', 8.2, -2, 0.51, 0, false], ['cleave', -0.7, -13.8, 0.5, 0, false]];
    const [name, x, y, scale, angle, flip] = (big ? CLEAVE : SLASH)[face];
    // 베기는 15fps 1칸째에 호가 반쯤, 2칸째에 끝까지 그려진다 → 칸 6 이 보일 때 시작. 큰 베기는 4칸째(0.27초)에 땅을 친다 → 칸 7 에 맞춘다
    const delay = name === 'slash' ? dur * 0.25 : Math.max(0, dur * 0.67 - 0.27);
    const go = () => { phaserFx(this, name, p.x + x, p.y + y, { scale, angle, flip, depth: PFX_DEPTH }); };
    // 게임 시간으로 센다 (일시정지 · 느려짐과 같이 멈춘다)
    if (delay > 0.01) this.later.push({ t: delay, go }); else go();
    return true;
  }

  private drawSlash(o: Phaser.GameObjects.Graphics, face: number, big: boolean, k: number) {
    const p = this.run.p;
    const base = [Math.PI / 2, Math.PI, 0, -Math.PI / 2][face];
    const cx = p.x;
    const cy = p.y - BODY_UP;
    const r = big ? 19 : 16;
    o.lineStyle(big ? 3 : 2, COLOR.white, 0.4 + 0.6 * k);
    o.beginPath();
    o.arc(cx, cy, r, base - 1.1 + (1 - k) * 0.6, base + 1.1 - (1 - k) * 0.2);
    o.strokePath();
  }

  /** 적 그림을 들어 올리는 높이 (화면만) */
  private foeLift(e: Enemy) {
    // 하늘에 오른 영등할미·뛰어오른 정예: 높이 띄우고 그림자 쪽으로 옮긴다
    const air = e.guard === 'air' ? 26 : e.guard === 'cloud' ? 14 : 0;
    // 두꺼비가 뛰어오르는 중: 포물선으로 들어 올린다
    const hopLift = e.state === 'hop' && e.def.hop ? Math.sin(Math.PI * (1 - Math.max(0, e.t) / e.def.hop.time)) * 14 : 0;
    const leapLift = e.state === 'leap' && e.def.leap ? Math.sin(Math.PI * (1 - Math.max(0, e.t) / e.def.leap.time)) * 18 : 0;
    return hopLift + leapLift + air;
  }

  private hpBar(o: Phaser.GameObjects.Graphics, e: Enemy) {
    const w = Math.max(10, e.def.r * 2);
    const x = Math.round(e.x - w / 2);
    // 뛰어오르거나 떠 있는 적은 체력 막대도 그림을 따라 올린다
    const y = Math.round(e.y - e.def.r - (e.def.size > 16 ? e.def.size / 2 : 6) - 3 - (e.def.fly ? 4 : 0) - this.foeLift(e));
    o.fillStyle(COLOR.outline, 1);
    o.fillRect(x - 1, y - 1, w + 2, 4);
    o.fillStyle(COLOR.pink, 1);
    o.fillRect(x, y, Math.max(1, Math.round((w * e.hp) / e.max)), 2);
  }
}
