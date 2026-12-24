import Phaser from 'phaser';
import { artUrl, zodiacFullUrl } from '../assets';
import { BOSS_ART, CRATE_HP, DRAW_MAX, ENEMIES, MOVE_SPEED, OBSTACLES, ROAD_W, bossArt, crowdRadius } from '../data/balance';
import { groundOf } from '../data/growth';
import { autopilot } from '../game/autopilot';
import { LogWriter, REPLAY, aimOf, tick } from '../game/replay';
import { DAILY_ID, ENDLESS_ID } from '../data/stages';
import { CRATE_HALF, STEP, isGood, obstacleX, setTarget, type Gate, type Horde, type RunState, type SimEvent } from '../game/sim';
import { DEV_AUTO, DEV_SPEED } from '../net/local';
import { CHARGE, COLOR, FONT, css } from '../theme';

/** Phaser 글자 색 ('#rrggbb') — 공통 테마 값 */
const TXT = {
  white: css(COLOR.white),
  outline: css(COLOR.outline),
  cardRed: css(COLOR.cardRed),
  skyMid: css(COLOR.skyMid),
  pink: css(COLOR.pink),
  primaryLight: css(COLOR.primaryLight),
  primaryDeep: css(COLOR.primaryDeep),
} as const;
import { ART_SIZE, GATE_SLICE, RUN_FRAME, RUN_SIZE, RUN_STEP, artFor, hasArt, runArt, type GroundName, type OptionalArt } from './art';

/** 기준 화면 크기 (세로 9:16) */
export const W = 720;
export const H = 1280;
/** 무리 앞쪽이 서는 화면 높이 */
const CROWD_Y = 980;
/** 문을 화면에서만 아래로 내려 그리는 양 (무리 발밑 ≈ CROWD_Y + 34) */
const GATE_DY = 36;
const CX = W / 2;
/** 한 요괴 무리에 그리는 최대 마리 수 */
const HORDE_DRAW = 70;
/** 지역 바닥 그림과 길 색 (DESIGN.md 의 기존 값) */
const GROUND: Record<GroundName, { name: GroundName; tile: string; road: number }> = {
  field: { name: 'field', tile: 'tile-field', road: COLOR.track },
  bamboo: { name: 'bamboo', tile: 'tile-bamboo', road: COLOR.track },
  palace: { name: 'palace', tile: 'tile-palace', road: COLOR.panel },
  underworld: { name: 'underworld', tile: 'tile-underworld', road: COLOR.lineSoft },
};
/** 길가 장식을 놓는 간격 (길 위치 기준) */
const DECOR_GAP = 190;

/** 움직임 줄이기를 켠 기기: 흔들림 · 번쩍임 · 조각 연출을 뺀다 */
const CALM = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
/** 한 번에 떠 있는 조각(색종이 · 파편) 수 제한 */
const BITS_MAX = 90;
const PARTY = [COLOR.primary, COLOR.teamA, COLOR.teamB, COLOR.win, COLOR.white];

/** 자리 번호 → 0~1 (판마다 같은 자리에 같은 장식이 놓인다) */
function hash01(i: number, salt: number) {
  const n = Math.sin(i * 127.1 + salt * 311.7) * 43758.5453;
  return n - Math.floor(n);
}

export interface SceneHooks {
  /** 판이 끝났다 (클리어·실패 연출 뒤) */
  onEnd(s: RunState): void;
  /** 매 화면마다 (HUD 갱신) */
  onFrame(s: RunState): void;
  /** 판 이벤트 하나마다 (도감 기록) */
  onEvent?(e: SimEvent, s: RunState): void;
  /** 효과음 */
  sound(name: string, opts?: { volume?: number; rate?: number }): void;
}

interface GateView {
  box: Phaser.GameObjects.Graphics;
  /** 문 틀 그림 (gate.png 가 있을 때) */
  frame: Phaser.GameObjects.NineSlice | null;
  label: Phaser.GameObjects.Text;
  text: string;
  good: boolean;
}

interface HordeView {
  imgs: Phaser.GameObjects.Image[];
  label: Phaser.GameObjects.Text;
  hide: Phaser.GameObjects.Graphics;
  /** 그림 기본 배율 · 맞은 때(초) · 지난 화면의 마릿수와 쌓인 피해 (그림만: 맞으면 움찔한다) */
  sc: number;
  hitAt: number;
  last: number;
  dmg: number;
}

const opText = (g: Gate) => `${g.op === 'x' ? '×' : g.op === '/' ? '÷' : g.op === '-' ? '−' : '+'}${g.v}`;

/** 해바라기 씨 배치: i번째 대원의 상대 위치 */
function seed(i: number): [number, number] {
  const r = Math.sqrt(i + 0.5);
  const a = i * 2.399963;
  return [r * Math.cos(a), r * Math.sin(a)];
}

export class GameScene extends Phaser.Scene {
  private run!: RunState;
  private hooks!: SceneHooks;
  /** 입력 기록 (틱마다 손가락 위치, 판이 끝나면 서버가 이것으로 다시 돌린다) */
  private log!: LogWriter;
  private acc = 0;
  paused = false;
  private ended = false;

  private grass!: Phaser.GameObjects.TileSprite;
  private road!: Phaser.GameObjects.Graphics;
  /** 길 바닥 그림 (road-<지역>.png 가 있을 때. 없으면 단색 길) */
  private roadTile: Phaser.GameObjects.TileSprite | null = null;
  /** 길 테두리 그림 (왼쪽 · 오른쪽). 없으면 굵은 갈색 선 */
  private edgeTiles: Phaser.GameObjects.TileSprite[] = [];
  private things!: Phaser.GameObjects.Graphics;
  private crowd: Phaser.GameObjects.Image[] = [];
  private leaderImg!: Phaser.GameObjects.Image;
  private count!: Phaser.GameObjects.Text;
  private gateViews = new Map<number, GateView>();
  private hordeViews = new Map<number, HordeView>();
  private crateLabels = new Map<number, Phaser.GameObjects.Text>();
  private bossImg!: Phaser.GameObjects.Image;
  private bossKey = '';
  private bossBar!: Phaser.GameObjects.Graphics;
  private bossName!: Phaser.GameObjects.Text;
  private band!: Phaser.GameObjects.Graphics;
  private bullets: Phaser.GameObjects.Image[] = [];
  private bulletAcc = 0;
  private troopScale = 1;
  /** 뛰는 뒷모습 시트(run-<id>)를 쓰는가 (못 읽으면 전신 그림 한 장) */
  private runSheet = false;
  /** 터지는 연출 횟수 제한 */
  private popBudget = 0;
  /** 전용 그림 (art.ts): 이번 화면에 쓴 것만 남기고 나머지는 지운다 */
  private sprites = new Map<string, Phaser.GameObjects.Image>();
  private seen = new Set<string>();
  private burnLost = 0;
  private burnShown = -1;
  private ground = GROUND.field;
  /** 아래는 모두 화면 연출용 (규칙과 기록에는 닿지 않는다) */
  private bits = 0;
  private hitN = 0;
  private gateAt = -9;
  private gateGood = true;
  private cheerAt = -9;
  private bossScale = 1;
  private bossHp = -1;
  private bossHitAt = -9;
  private bossLag = 0;
  private drawnAt = 0;

  private drag: { id: number; x0: number; t0: number } | null = null;
  private keys!: { left: Phaser.Input.Keyboard.Key[]; right: Phaser.Input.Keyboard.Key[] };

  constructor() {
    super('game');
  }

  init(data: { run: RunState; hooks: SceneHooks; log: LogWriter }) {
    this.run = data.run;
    this.hooks = data.hooks;
    this.log = data.log;
    this.acc = 0;
    this.ended = false;
    // paused 는 여기서 되돌리지 않는다: 판마다 새 장면이라 기본값이 false 이고, 장면이 뜨기 전에 숨기기로 멈춘 것을 지우면 안 된다
    this.gateViews.clear();
    this.hordeViews.clear();
    this.crateLabels.clear();
    this.sprites.clear();
    this.crowd = [];
    this.bullets = [];
    this.bossKey = '';
    this.burnLost = 0;
    this.burnShown = -1;
    this.bits = 0;
    this.gateAt = this.cheerAt = this.bossHitAt = -9;
    this.bossHp = -1;
    this.ground = GROUND[groundOf(Math.max(1, this.run.stage.region))];
  }

  preload() {
    this.load.image('troop', zodiacFullUrl(this.run.leader.id));
    this.load.spritesheet(runArt(this.run.leader.id), artUrl(runArt(this.run.leader.id)), { frameWidth: RUN_FRAME, frameHeight: RUN_FRAME });
    for (const e of Object.values(ENEMIES)) this.load.image(e.art, artUrl(e.art));
    // 끝없는 모드는 구간마다 보스가 바뀌므로 다 받는다
    const bosses = this.run.endless ? Object.values(BOSS_ART) : [bossArt(this.run.boss.kind, this.run.stage.region)];
    for (const b of bosses) this.load.image(b.art, artUrl(b.art));
    for (const n of [this.ground.tile, 'p-shuriken', 'fx-pop', 'fx-coin']) this.load.image(n, artUrl(n));
    for (const n of artFor(this.ground.name)) this.load.image(n, artUrl(n));
  }

  create() {
    this.grass = this.add.tileSprite(CX, H / 2, W, H, this.ground.tile).setDepth(-20);
    this.grass.tileScaleX = this.grass.tileScaleY = 0.5;
    const roadArt: OptionalArt = `road-${this.ground.name}`;
    this.roadTile = hasArt(roadArt) && this.textures.exists(roadArt) ? this.add.tileSprite(CX, H / 2, ROAD_W, H, roadArt).setDepth(-15) : null;
    if (this.roadTile) this.roadTile.tileScaleX = this.roadTile.tileScaleY = 0.5;
    this.road = this.add.graphics().setDepth(-10);
    // 길 테두리 그림: 길 바깥쪽(풀밭 쪽)으로만 놓는다 — 길 폭 · 판정은 그대로
    this.edgeTiles = [];
    const edgeArt: OptionalArt = `edge-${this.ground.name}`;
    if (hasArt(edgeArt) && this.textures.exists(edgeArt)) {
      const ew = ART_SIZE[edgeArt][0];
      for (const side of [-1, 1]) {
        const t = this.add.tileSprite(CX + side * (ROAD_W / 2 + ew / 2), H / 2, ew, H, edgeArt).setDepth(-11);
        t.tileScaleX = ew / (this.textures.get(edgeArt).getSourceImage().width || ew * 2);
        t.tileScaleY = 0.5;
        t.setFlipX(side === 1);
        this.edgeTiles.push(t);
      }
    }
    this.things = this.add.graphics().setDepth(900);
    // 조각 연출에 쓰는 흰 네모 (그림 파일 없이 만든다)
    if (!this.textures.exists('px')) {
      const pg = this.make.graphics({ x: 0, y: 0 }, false);
      pg.fillStyle(COLOR.white, 1).fillRect(0, 0, 8, 8);
      pg.generateTexture('px', 8, 8);
      pg.destroy();
    }

    // 대원 무리 (최대 DRAW_MAX 명만 그리고 나머지는 숫자로)
    // 뛰는 뒷모습 시트가 있으면 그것으로 (4칸), 못 읽었으면 예전처럼 전신 그림 한 장
    const runKey = runArt(this.run.leader.id);
    this.runSheet = this.textures.exists(runKey) && this.textures.get(runKey).frameTotal > 4;
    const key = this.runSheet ? runKey : 'troop';
    const src = this.textures.get('troop').getSourceImage() as HTMLImageElement;
    this.troopScale = this.runSheet ? RUN_SIZE.troop / RUN_FRAME : 34 / src.height;
    for (let i = 0; i < DRAW_MAX; i++) this.crowd.push(this.add.image(CX, CROWD_Y, key).setScale(this.troopScale).setVisible(false));
    this.leaderImg = this.add.image(CX, CROWD_Y, key).setScale(this.runSheet ? RUN_SIZE.leader / RUN_FRAME : 58 / src.height);
    this.count = this.add
      .text(CX, CROWD_Y - 60, '', { fontFamily: FONT, fontSize: '40px', color: TXT.white, stroke: TXT.outline, strokeThickness: 8 })
      .setOrigin(0.5)
      .setDepth(5000);

    this.bossImg = this.add.image(CX, -999, 'fx-pop').setDepth(1500);
    this.setBossArt();
    this.bossBar = this.add.graphics().setDepth(4000);
    this.bossName = this.add
      .text(CX, -999, '', { fontFamily: FONT, fontSize: '26px', color: TXT.white, stroke: TXT.outline, strokeThickness: 6 })
      .setOrigin(0.5)
      .setDepth(4001);
    this.band = this.add.graphics().setDepth(3000);

    const shSrc = this.textures.get('p-shuriken').getSourceImage() as HTMLImageElement;
    const shScale = 28 / (shSrc.height || 28);
    for (let i = 0; i < 48; i++) this.bullets.push(this.add.image(-99, -99, 'p-shuriken').setScale(shScale).setVisible(false).setDepth(3500));

    // 조작: 화면 아무 곳이나 누른 채 좌우로 끈다 (끈 거리만큼 움직인다)
    this.input.on('pointerdown', (p: Phaser.Input.Pointer) => {
      if (this.paused) return;
      this.drag = { id: p.id, x0: p.x, t0: this.run.targetX };
    });
    this.input.on('pointermove', (p: Phaser.Input.Pointer) => {
      if (!this.drag || p.id !== this.drag.id || !p.isDown || this.paused) return;
      setTarget(this.run, this.drag.t0 + (p.x - this.drag.x0) * 1.3);
    });
    const up = (p: Phaser.Input.Pointer) => {
      if (this.drag && p.id === this.drag.id) this.drag = null;
    };
    this.input.on('pointerup', up);
    this.input.on('pointerupoutside', up);
    const kb = this.input.keyboard!;
    const K = Phaser.Input.Keyboard.KeyCodes;
    this.keys = { left: [kb.addKey(K.LEFT), kb.addKey(K.A)], right: [kb.addKey(K.RIGHT), kb.addKey(K.D)] };
  }

  /** 지금 보스 그림으로 (끝없는 모드는 구간마다 바뀐다) */
  private setBossArt() {
    const art = bossArt(this.run.boss.kind, this.run.stage.region);
    if (this.bossKey === `${art.art}:${art.size}`) return;
    this.bossKey = `${art.art}:${art.size}`;
    const src = this.textures.get(art.art).getSourceImage() as HTMLImageElement;
    this.bossScale = art.size / (src.height || art.size);
    this.bossImg.setTexture(art.art).setScale(this.bossScale);
  }

  /** 길 위치 z → 화면 y */
  private sy(z: number) {
    return CROWD_Y - (z - this.run.z);
  }

  update(_t: number, deltaMs: number) {
    const s = this.run;
    if (!this.paused && !this.ended) {
      const dir = (this.keys.right.some((k) => k.isDown) ? 1 : 0) - (this.keys.left.some((k) => k.isDown) ? 1 : 0);
      if (dir) setTarget(s, s.x + dir * MOVE_SPEED * 0.12);
      this.acc = Math.min(this.acc + (deltaMs / 1000) * DEV_SPEED, 0.25 * DEV_SPEED);
      while (this.acc >= STEP) {
        if (DEV_AUTO) setTarget(s, autopilot(s));
        // 손가락 위치를 정수 px 로 맞춰 한 틱 (서버가 기록대로 똑같이 다시 돌린다)
        const aim = aimOf(s.targetX);
        tick(s, aim);
        this.log.push(aim);
        this.acc -= STEP;
        for (const e of s.events) {
          this.onEvent(e);
          this.hooks.onEvent?.(e, s);
        }
        s.events.length = 0;
        if (s.phase === 'clear' || s.phase === 'fail') break;
        // 서버가 다시 돌리는 최대 틱(스테이지 30분 · 끝없는 길 · 오늘의 길 60분)에 닿으면 여기서 끝낸다.
        // 더 이어 가면 기록이 'too long' 으로 통째로 거절된다 → 그만하기와 같이 실패로 끝내고 여기까지 기록
        const max = s.stage.id === ENDLESS_ID || s.stage.id === DAILY_ID ? REPLAY.endlessMaxTicks : REPLAY.stageMaxTicks;
        if (this.log.ticks >= max) {
          s.phase = 'fail';
          break;
        }
      }
      this.popBudget = Math.min(3, this.popBudget + (deltaMs / 1000) * 10);
      this.bullet(deltaMs / 1000);
      if (s.phase === 'clear' || s.phase === 'fail') {
        this.ended = true;
        this.time.delayedCall(s.phase === 'clear' ? 1400 : 1000, () => this.hooks.onEnd(s));
      }
    }
    this.draw();
    this.hooks.onFrame(s);
  }

  private draw() {
    const s = this.run;
    const now = this.time.now / 1000;
    this.grass.tilePositionY = -s.z * 2;

    // 길: 흙길 + 테두리 + 움직이는 가운데 점선
    const g = this.road;
    g.clear();
    const x0 = CX - ROAD_W / 2;
    if (this.roadTile) this.roadTile.tilePositionY = -s.z * 2;
    else g.fillStyle(this.ground.road, 1).fillRect(x0, 0, ROAD_W, H);
    if (this.edgeTiles.length) {
      // 테두리 그림 양옆에 가는 갈색 선 (길 끝이 또렷하게 · 잘라 쓴 그림의 옆면을 덮는다)
      const ew = this.edgeTiles[0].width;
      g.fillStyle(COLOR.outline, 1).fillRect(x0 - 3, 0, 3, H).fillRect(x0 + ROAD_W, 0, 3, H);
      g.fillRect(x0 - ew - 3, 0, 3, H).fillRect(x0 + ROAD_W + ew, 0, 3, H);
      for (const t of this.edgeTiles) t.tilePositionY = -s.z * 2;
    } else g.fillStyle(COLOR.outline, 1).fillRect(x0 - 8, 0, 8, H).fillRect(x0 + ROAD_W, 0, 8, H);
    if (!this.roadTile) {
      // 단색 길일 때만 가운데 점선으로 달리는 느낌을 낸다 (그림 길은 바닥 무늬가 흐른다)
      g.fillStyle(COLOR.emptyLine, 0.6);
      const off = s.z % 120;
      for (let y = -120 + off; y < H; y += 120) g.fillRect(CX - 4, y, 8, 60);
    }
    // 화력 강화 중: 무리 아래가 노랗게 빛난다
    if (s.t < s.powerUntil) g.fillStyle(COLOR.primary, 0.35 + 0.15 * Math.sin(now * 12)).fillEllipse(this.crowdDrawX(), CROWD_Y + 40, crowdRadius(s.troops) * 2 + 60, 130);

    this.things.clear();
    this.seen.clear();
    this.drawDecor();
    this.drawObstacles(now);
    this.drawCrates();
    this.drawGates();
    this.drawHordes(now);
    this.drawCrowd(now);
    this.drawBoss(now);
    for (const [k, img] of this.sprites) {
      if (this.seen.has(k)) continue;
      img.destroy();
      this.sprites.delete(k);
    }
  }

  /** 전용 그림이 있으면 그 그림을 놓고 true (없으면 false → 코드 그림) */
  private art(name: OptionalArt, id: string, x: number, y: number, depth: number, w = ART_SIZE[name][0], h = ART_SIZE[name][1]) {
    if (!hasArt(name) || !this.textures.exists(name)) return null;
    const key = `${name}:${id}`;
    let img = this.sprites.get(key);
    if (!img) {
      img = this.add.image(x, y, name);
      this.sprites.set(key, img);
    }
    this.seen.add(key);
    return img.setPosition(x, y).setDisplaySize(w, h).setDepth(depth);
  }

  /** 길가 장식: 길 양옆 풀밭에 지역마다 다른 그림 2종을 띄엄띄엄 (그림이 없으면 아무것도 그리지 않는다) */
  private drawDecor() {
    const first = Math.floor((this.run.z - (H - CROWD_Y) - 60) / DECOR_GAP);
    const last = Math.ceil((this.run.z + CROWD_Y + 60) / DECOR_GAP);
    const edge = (W - ROAD_W) / 2 - 8;
    for (let i = first; i <= last; i++) {
      for (const side of [0, 1]) {
        if (hash01(i, side) < 0.35) continue;
        const name: OptionalArt = `d-${this.ground.name}-${hash01(i, side + 2) < 0.5 ? 1 : 2}`;
        const size = 68 + hash01(i, side + 4) * 14;
        const dx = edge / 2 + (hash01(i, side + 6) - 0.5) * 10;
        const y = this.sy(i * DECOR_GAP + hash01(i, side + 8) * 90);
        this.art(name, `${side}:${i}`, side ? W - dx : dx, y, -5, size, size)?.setFlipX(side === 1);
      }
    }
  }

  private drawObstacles(now: number) {
    const g = this.things;
    for (const o of this.run.obstacles) {
      const y = this.sy(o.z);
      if (y < -80 || y > H + 80) continue;
      const x = CX + obstacleX(this.run, o);
      const half = OBSTACLES[o.kind].half;
      const img = this.art(`o-${o.kind}` as OptionalArt, String(o.id), x, y, 950, half * 2, ART_SIZE[`o-${o.kind}` as OptionalArt][1]);
      if (img) {
        if (o.kind === 'blade') img.setDisplaySize(half * 2, half * 2).setAngle((now * 520) % 360);
        continue;
      }
      if (o.kind === 'log') {
        g.fillStyle(CHARGE.log, 1).fillRoundedRect(x - half, y - 26, half * 2, 52, 24);
        g.lineStyle(5, COLOR.outline, 1).strokeRoundedRect(x - half, y - 26, half * 2, 52, 24);
        g.fillStyle(CHARGE.logEnd, 1).fillCircle(x + half - 22, y, 16);
        g.lineStyle(3, COLOR.outline, 1).strokeCircle(x + half - 22, y, 16);
      } else if (o.kind === 'blade') {
        g.fillStyle(CHARGE.blade, 1);
        const a = now * 9;
        for (let i = 0; i < 4; i++) {
          const t = a + (i * Math.PI) / 2;
          g.fillTriangle(x, y, x + Math.cos(t) * half, y + Math.sin(t) * half * 0.6, x + Math.cos(t + 0.6) * half * 0.7, y + Math.sin(t + 0.6) * half * 0.42);
        }
        g.lineStyle(4, COLOR.outline, 1).strokeEllipse(x, y, half * 2, half * 1.2);
        g.fillStyle(COLOR.outline, 1).fillCircle(x, y, 10);
      } else {
        g.fillStyle(CHARGE.pit, 1).fillEllipse(x, y, half * 2, 70);
        g.lineStyle(5, COLOR.outline, 1).strokeEllipse(x, y, half * 2, 70);
        g.fillStyle(CHARGE.pitInner, 1).fillEllipse(x, y - 8, half * 1.5, 34);
      }
    }
  }

  private drawCrates() {
    const g = this.things;
    for (const c of this.run.crates) {
      const y = this.sy(c.z);
      let label = this.crateLabels.get(c.id);
      if (c.broken || y < -80 || y > H + 80) {
        label?.destroy();
        this.crateLabels.delete(c.id);
        continue;
      }
      const x = CX + c.x;
      const h = CRATE_HALF;
      if (!this.art('crate', String(c.id), x, y - h * 0.8, 950, h * 2, h * 1.6)) {
      g.fillStyle(CHARGE.crate, 1).fillRect(x - h, y - h * 1.6, h * 2, h * 1.6);
      g.lineStyle(5, COLOR.outline, 1).strokeRect(x - h, y - h * 1.6, h * 2, h * 1.6);
      g.lineStyle(4, COLOR.outline, 0.7).lineBetween(x - h, y - h * 0.8, x + h, y - h * 0.8);
      }
      g.fillStyle(COLOR.outline, 1).fillRect(x - h, y + 6, h * 2, 10);
      g.fillStyle(COLOR.primary, 1).fillRect(x - h + 2, y + 8, Math.max(0, (h * 2 - 4) * (c.hp / CRATE_HP)), 6);
      const icon = c.reward.kind === 'troops' ? `+${c.reward.v}` : c.reward.kind === 'coins' ? '엽전' : '⚡';
      if (!label) {
        label = this.add.text(0, 0, icon, { fontFamily: FONT, fontSize: '28px', color: TXT.white, stroke: TXT.outline, strokeThickness: 6 }).setOrigin(0.5).setDepth(1001);
        this.crateLabels.set(c.id, label);
      }
      label.setPosition(x, y - h * 0.8);
    }
  }

  private drawGates() {
    for (const gate of this.run.gates) {
      const y = this.sy(gate.z);
      let v = this.gateViews.get(gate.id);
      if (gate.used || y < -80 || y > H + 80) {
        if (v) {
          v.box.destroy();
          v.frame?.destroy();
          v.label.destroy();
          this.gateViews.delete(gate.id);
        }
        continue;
      }
      const text = opText(gate);
      const good = isGood(gate.op);
      if (!v) {
        v = {
          box: this.add.graphics().setDepth(1000),
          frame: hasArt('gate') && this.textures.exists('gate') ? this.add.nineslice(0, 0, 'gate', undefined, 256, 140, GATE_SLICE, GATE_SLICE, GATE_SLICE, GATE_SLICE).setScale(0.5).setDepth(1000) : null,
          label: this.add
            .text(0, 0, text, { fontFamily: FONT, fontSize: gate.rail ? '30px' : '44px', color: TXT.white, stroke: TXT.outline, strokeThickness: 7 })
            .setOrigin(0.5)
            .setDepth(1001),
          text,
          good,
        };
        this.gateViews.set(gate.id, v);
      }
      if (v.text !== text || v.good !== good) {
        this.tweens.add({ targets: v.label, scale: { from: 1.35, to: 1 }, duration: 160 });
        v.text = text;
        v.good = good;
        v.label.setText(text);
      }
      const h = gate.rail ? 46 : 70;
      const w = gate.x1 - gate.x0;
      // 화면에서만 문을 무리 발밑(CROWD_Y + 34) 쪽으로 내려 그린다: 지나는 순간 문이 머리 위에서 사라지지 않게 (규칙의 z 는 그대로)
      const gy = y + GATE_DY;
      v.box.clear();
      if (v.frame) {
        // 흰 문 틀 그림을 좋은 문은 파랑, 나쁜 문은 빨강으로 물들여 폭에 맞게 늘인다
        v.frame
          .setSize((w - 6) * 2, h * 2)
          .setPosition(CX + (gate.x0 + gate.x1) / 2, gy - h / 2)
          .setTint(good ? COLOR.teamA : COLOR.teamB)
          .setAlpha(gate.rail ? 0.85 : 1);
        v.label.setPosition(CX + (gate.x0 + gate.x1) / 2, gy - h / 2);
        continue;
      }
      v.box.fillStyle(good ? COLOR.teamA : COLOR.teamB, gate.rail ? 0.75 : 0.85);
      v.box.fillRoundedRect(CX + gate.x0 + 3, gy - h, w - 6, h, 12);
      v.box.lineStyle(5, COLOR.outline, 1).strokeRoundedRect(CX + gate.x0 + 3, gy - h, w - 6, h, 12);
      v.label.setPosition(CX + (gate.x0 + gate.x1) / 2, gy - h / 2);
    }
  }

  private drawHordes(now: number) {
    for (const h of this.run.hordes) {
      const y = this.sy(h.z);
      let v = this.hordeViews.get(h.id);
      if (h.count <= 0 || y < -400 || y > H + 120) {
        if (v) {
          for (const i of v.imgs) i.destroy();
          v.label.destroy();
          v.hide.destroy();
          this.hordeViews.delete(h.id);
        }
        continue;
      }
      const def = ENEMIES[h.kind];
      if (!v) {
        const src = this.textures.get(def.art).getSourceImage() as HTMLImageElement;
        const sc = def.size / (src.height || def.size);
        v = {
          imgs: Array.from({ length: Math.min(HORDE_DRAW, Math.max(h.start, h.count)) }, () => this.add.image(0, 0, def.art).setScale(sc)),
          label: this.add
            .text(0, 0, '', { fontFamily: FONT, fontSize: '32px', color: TXT.white, stroke: TXT.cardRed, strokeThickness: 7 })
            .setOrigin(0.5)
            .setDepth(4500),
          hide: this.add.graphics().setDepth(1800),
          sc,
          hitAt: -9,
          last: h.count,
          dmg: h.dmg,
        };
        this.hordeViews.set(h.id, v);
      }
      // 맞았다 (마릿수가 줄었거나 피해가 쌓였다): 앞줄이 움찔하며 하얗게 번쩍인다
      if ((h.count < v.last || h.dmg !== v.dmg) && now - v.hitAt > 0.26) v.hitAt = now;
      v.last = h.count;
      v.dmg = h.dmg;
      v.hide.clear();
      if (!h.shown) {
        // 숨은 요괴: 물귀신은 물웅덩이, 죽순 요괴는 흙더미만 보인다
        for (const i of v.imgs) i.setVisible(false);
        const cx = CX + (h.x0 + h.x1) / 2;
        const w = h.x1 - h.x0 - 20;
        if (this.art(h.kind === 'water' ? 'h-water' : 'h-bamboo', String(h.id), cx, y - 20, 1800, w, ART_SIZE[h.kind === 'water' ? 'h-water' : 'h-bamboo'][1])) {
          // 전용 그림
        } else if (h.kind === 'water') {
          v.hide.fillStyle(COLOR.skyMid, 0.9).fillEllipse(cx, y - 20, w, 70);
          v.hide.lineStyle(4, COLOR.outline, 1).strokeEllipse(cx, y - 20, w, 70);
        } else {
          for (let i = 0; i < 6; i++) {
            const bx = CX + h.x0 + 30 + ((w - 40) * i) / 5;
            v.hide.fillStyle(COLOR.inkSoft, 1).fillEllipse(bx, y - 10, 46, 22);
            v.hide.fillStyle(COLOR.win, 1).fillTriangle(bx - 6, y - 16, bx + 6, y - 16, bx, y - 34);
          }
        }
        v.label.setText('?').setPosition(cx, y - 70);
        continue;
      }
      layoutHorde(h, v, y, now);
      v.label.setText(String(h.count)).setPosition(CX + (h.x0 + h.x1) / 2, y - rowsOf(h, v.imgs.length) * 30 - 40);
    }
  }

  /**
   * 무리를 그리는 가운데 x (화면 좌표). 규칙(sim)은 무리 반지름(crowdRadius)만큼만 길 끝에서 띄우는데,
   * 그림은 대장 몸 반 폭 · 가장자리 대원 몸 반 폭만큼 더 넓어서 길 끝에 붙으면 검은 테두리에 걸친다.
   * 그만큼만 그림을 안쪽으로 당긴다 (규칙 위치는 그대로 — 그림만, 길 끝에서 최대 몇십 px)
   */
  private crowdDrawX(): number {
    const s = this.run;
    const R = crowdRadius(s.troops);
    // 시트의 칸은 몸보다 넓다 (몸 폭 ≈ 칸의 3/4)
    const body = this.runSheet ? 0.75 : 1;
    const leaderHalf = this.leaderImg ? (this.leaderImg.displayWidth * body) / 2 : 0;
    const troopHalf = s.troops > 1 && this.crowd[0] ? (this.crowd[0].displayWidth * body) / 2 : 0;
    const over = Math.max(0, leaderHalf - R, troopHalf) + 2;
    const lim = ROAD_W / 2 - R - over;
    return CX + (lim > 0 ? Phaser.Math.Clamp(s.x, -lim, lim) : s.x);
  }

  private drawCrowd(now: number) {
    const s = this.run;
    const shown = Math.min(DRAW_MAX, Math.max(0, s.troops - 1));
    const R = crowdRadius(s.troops);
    // 문을 지난 직후: 무리가 한 번 부풀었다(좋은 문) · 움츠렸다(나쁜 문) 돌아온다
    const gk = CALM ? 0 : Math.max(0, 1 - (now - this.gateAt) / 0.32);
    const puff = 1 + (this.gateGood ? 0.3 : -0.14) * gk * gk;
    const k = (shown > 0 ? R / Math.sqrt(shown + 1.5) : 0) * puff;
    const cx = this.crowdDrawX();
    const stunned = s.t < s.stunUntil;
    // 보스를 쓰러뜨렸다: 대원들이 제각기 폴짝폴짝 뛴다
    const cheer = !CALM && !stunned && (s.phase === 'clear' || now - this.cheerAt < 1.3);
    const lift = this.gateGood ? gk * 12 : 0;
    for (let i = 0; i < DRAW_MAX; i++) {
      const img = this.crowd[i];
      if (i >= shown) {
        img.setVisible(false);
        continue;
      }
      const [dx, dy] = seed(i + 1);
      // 시트: 대원마다 엇갈린 칸 (폴짝 칸에서만 살짝 뜬다) · 기절하면 웅크린 칸에 멈춘다. 전신 그림 한 장이면 위아래로 흔든다
      const f = this.runSheet ? (stunned ? 1 : Math.floor(now / RUN_STEP + i * 1.3) & 3) : 0;
      const bob = stunned ? 0 : this.runSheet ? (f === 3 ? -2 : 0) : Math.sin(now * 14 + i * 1.7) * 3;
      const y = CROWD_Y + 34 + dy * k * 0.62;
      if (this.runSheet) img.setFrame(f);
      const jump = cheer ? Math.abs(Math.sin(now * 8 + i * 1.9)) * 16 : 0;
      img.setVisible(true).setPosition(cx + dx * k, y + bob - jump - lift).setDepth(2000 + y).setTint(stunned ? CHARGE.stunTint : COLOR.white);
    }
    const lf = this.runSheet ? (stunned ? 1 : Math.floor(now / RUN_STEP) & 3) : 0;
    if (this.runSheet) this.leaderImg.setFrame(lf);
    this.leaderImg
      .setVisible(s.troops > 0)
      .setPosition(cx, CROWD_Y + 20 + (stunned ? 0 : this.runSheet ? (lf === 3 ? -3 : 0) : Math.sin(now * 12) * 3) - (cheer ? Math.abs(Math.sin(now * 8)) * 24 : 0) - lift)
      .setDepth(2000 + CROWD_Y + 400)
      .setTint(stunned ? CHARGE.stunTint : COLOR.white);
    this.count.setText(s.troops > 0 ? String(s.troops) : '').setPosition(cx, CROWD_Y - 40);
  }

  private drawBoss(now: number) {
    const s = this.run;
    const b = s.boss;
    this.setBossArt();
    const art = bossArt(b.kind, s.stage.region);
    const y = this.sy(b.z);
    const alive = b.hp > 0;
    const dt = Math.min(0.1, Math.max(0, now - this.drawnAt));
    this.drawnAt = now;
    // 맞았다: 뒤로 움찔 + 하얗게 번쩍 (그림만 · 보스 위치와 체력은 규칙 그대로)
    if (this.bossHp >= 0 && b.hp < this.bossHp && now - this.bossHitAt > 0.24) this.bossHitAt = now;
    if (b.hp > this.bossHp) this.bossLag = b.hp;
    this.bossHp = b.hp;
    this.bossLag = Math.max(b.hp, this.bossLag - b.max * dt * 0.45);
    const hit = CALM ? 0 : Math.max(0, 1 - (now - this.bossHitAt) / 0.13);
    if (CALM) this.bossImg.setPosition(CX, y - art.size / 2 + Math.sin(now * 3) * 6);
    else {
      // 쿵쿵 걷는 몸짓: 한 걸음마다 떠올랐다 내려앉으며 눌리고, 좌우로 기우뚱한다
      const p = now * 1.5;
      const t = p - Math.floor(p);
      const land = t < 0.2 ? 1 - t / 0.2 : 0;
      const sx = 1 + 0.07 * land - 0.05 * hit;
      const sy = 1 - 0.09 * land + 0.04 * Math.sin(Math.PI * t) + 0.06 * hit;
      this.bossImg
        .setScale(this.bossScale * sx, this.bossScale * sy)
        .setAngle(Math.sin(p * Math.PI) * 3)
        .setPosition(CX + Math.sin(p * Math.PI) * 5, y - (art.size * sy) / 2 - Math.sin(Math.PI * t) * 12 - hit * 10);
      if (hit > 0.7) this.bossImg.setTintFill(COLOR.white);
      else this.bossImg.clearTint();
    }
    this.bossImg.setVisible(alive && y > -art.size && y < H + art.size);
    this.bossBar.clear();
    this.bossName.setVisible(false);
    if (alive && y > 0 && y < H) {
      const bw = 320;
      const by = Math.max(150, y - art.size - 30);
      // 맞으면 체력 줄이 떨리고, 방금 깎인 만큼이 하얗게 남았다가 줄어든다
      const bx = CX - bw / 2 + (hit > 0 ? Math.sin(now * 95) * 4 * hit : 0);
      this.bossBar.fillStyle(COLOR.outline, 1).fillRoundedRect(bx - 4, by - 4, bw + 8, 26, 10);
      this.bossBar.fillStyle(COLOR.track, 1).fillRoundedRect(bx, by, bw, 18, 8);
      const lagW = (bw * this.bossLag) / b.max;
      if (lagW >= 16) this.bossBar.fillStyle(COLOR.white, 1).fillRoundedRect(bx, by, lagW, 18, 8);
      const hpW = Math.max(0, (bw * b.hp) / b.max);
      this.bossBar.fillStyle(COLOR.teamB, 1).fillRoundedRect(bx, by, hpW, 18, Math.min(8, hpW / 2));
      this.bossName.setText(art.name).setVisible(true).setPosition(bx + bw / 2, by - 22);
    }
    // 공격 예고: 떨어질 자리가 빨갛게 깜빡인다 · 남은 불길은 주황
    this.band.clear();
    s.burns.forEach((f, fi) => {
      const fx = CX + f.band[0];
      const fw = f.band[1] - f.band[0];
      const fire = hasArt('fx-fire') && this.textures.exists('fx-fire');
      this.band.fillStyle(COLOR.accent, fire ? 0.22 : 0.35 + 0.15 * Math.sin(now * 20)).fillRect(fx, CROWD_Y - 120, fw, 300);
      if (!fire) return;
      // 불길 그림을 엇갈린 줄로 깔고 제각기 일렁이게 한다
      const cols = Math.max(1, Math.floor(fw / 60));
      for (let r = 0; r < 4; r++) {
        for (let c = 0; c < cols; c++) {
          const k = r * 7 + c * 3 + fi;
          const wob = 1 + 0.12 * Math.sin(now * 11 + k * 1.9);
          const x = fx + ((c + 0.5 + (r % 2 ? 0.25 : -0.25)) * fw) / cols;
          const y = CROWD_Y - 70 + r * 72;
          this.art('fx-fire', `${fi}:${r}:${c}`, x, y, 1900 + r, ART_SIZE['fx-fire'][0] * wob, ART_SIZE['fx-fire'][1] * (2 - wob));
        }
      }
    });
    if (s.phase === 'boss') {
      const blink = 0.25 + 0.2 * Math.sin(now * 18);
      for (const bd of b.bands) {
        this.band.fillStyle(COLOR.teamB, blink).fillRect(CX + bd[0], CROWD_Y - 120, bd[1] - bd[0], 300);
        this.band.lineStyle(5, COLOR.teamB, 0.9).strokeRect(CX + bd[0], CROWD_Y - 120, bd[1] - bd[0], 300);
      }
      // 예고 표시 그림: 떨어질 자리 한가운데에서 두근두근 (그림을 못 받았으면 깜빡이는 띠만)
      b.bands.forEach((bd, i) => {
        const size = Math.min(ART_SIZE['fx-warn'][0], bd[1] - bd[0] - 12) * (1 + 0.1 * Math.sin(now * 18));
        this.art('fx-warn', String(i), CX + (bd[0] + bd[1]) / 2, CROWD_Y + 30, 1890, size, size)?.setAlpha(0.9);
      });
    }
  }

  /** 표창 연출 (판정은 시뮬레이션에서 끝났다. 쏘는 쪽으로 날아가는 모습만) */
  private bullet(dt: number) {
    const s = this.run;
    if (!s.shot || s.troops <= 0) return;
    const rate = Math.min(16, 4 + s.troops / 12) * (s.t < s.powerUntil ? 1.5 : 1);
    this.bulletAcc += dt * rate;
    while (this.bulletAcc >= 1) {
      this.bulletAcc -= 1;
      const b = this.bullets.find((o) => !o.visible);
      if (!b) return;
      const r = crowdRadius(s.troops) * 0.7;
      const fromX = this.crowdDrawX() + (Math.random() * 2 - 1) * r;
      const toY = s.shot.kind === 'boss' ? this.sy(s.shot.z) - bossArt(s.boss.kind, s.stage.region).size / 2 : this.sy(s.shot.z) - 30;
      const toX = CX + s.shot.x + (Math.random() * 2 - 1) * 30;
      b.setPosition(fromX, CROWD_Y).setVisible(true).setAlpha(1);
      this.tweens.add({ targets: b, x: toX, y: toY, angle: 720, duration: 220, onComplete: () => {
          b.setVisible(false);
          // 맞은 자리에 작은 불꽃 (두 발에 한 번)
          if (!CALM && (this.hitN++ & 1) === 0) this.pop(b.x, b.y, 44, 150);
        },
      });
    }
    if (Math.random() < dt * 6) this.hooks.sound('survShot', { volume: 0.3 });
  }

  private float(text: string, x: number, y: number, color: string, size = 46) {
    const t = this.add
      .text(x, y, text, { fontFamily: FONT, fontSize: `${size}px`, color, stroke: TXT.outline, strokeThickness: 8 })
      .setOrigin(0.5)
      .setDepth(6000);
    // 툭 튀어나온 뒤 떠오르며 사라진다
    if (!CALM) this.tweens.add({ targets: t, scale: { from: 0.4, to: 1 }, duration: 170, ease: 'Back.easeOut' });
    this.tweens.add({ targets: t, y: y - 90, alpha: 0, duration: 900, ease: 'Cubic.easeIn', onComplete: () => t.destroy() });
  }

  /** 조각이 사방으로 튄다 (문 파편 · 불꽃). 그림만 */
  private shards(x: number, y: number, n: number, tints: number[], spread = 120, size = 12, ms = 520) {
    if (CALM) return;
    for (let i = 0; i < n && this.bits < BITS_MAX; i++) {
      this.bits += 1;
      const a = Math.random() * Math.PI * 2;
      const d = spread * (0.35 + Math.random() * 0.65);
      const img = this.add
        .image(x, y, 'px')
        .setTint(tints[i % tints.length])
        .setScale((size * (0.6 + Math.random() * 0.8)) / 8)
        .setAngle(Math.random() * 360)
        .setDepth(5600);
      this.tweens.add({
        targets: img,
        x: x + Math.cos(a) * d,
        y: y + Math.sin(a) * d * 0.8 - spread * 0.25,
        angle: img.angle + (Math.random() * 2 - 1) * 540,
        alpha: 0,
        duration: ms * (0.7 + Math.random() * 0.6),
        ease: 'Quad.easeOut',
        onComplete: () => {
          img.destroy();
          this.bits -= 1;
        },
      });
    }
  }

  /** 색종이가 위에서 흩날려 내린다 */
  private confetti(n: number) {
    if (CALM) return;
    for (let i = 0; i < n && this.bits < BITS_MAX; i++) {
      this.bits += 1;
      const x = Math.random() * W;
      const img = this.add
        .image(x, -20, 'px')
        .setTint(PARTY[i % PARTY.length])
        .setScale(1.2 + Math.random(), 2 + Math.random() * 1.4)
        .setAngle(Math.random() * 360)
        .setDepth(5700);
      this.tweens.add({
        targets: img,
        x: x + (Math.random() * 2 - 1) * 160,
        y: H * (0.55 + Math.random() * 0.45),
        angle: img.angle + (Math.random() * 2 - 1) * 900,
        delay: Math.random() * 500,
        duration: 1100 + Math.random() * 700,
        ease: 'Sine.easeIn',
        onComplete: () => {
          img.destroy();
          this.bits -= 1;
        },
      });
    }
  }

  /** 보스가 쓰러진다: 떨다가 여기저기 터지고, 마지막에 크게 터지며 사라진다 */
  private bossFall(x: number, y: number, key: string, size: number, last: boolean) {
    if (CALM) return this.pop(x, y, 320);
    const ghost = this.add.image(x, y, key).setScale(this.bossScale).setDepth(1500);
    this.tweens.add({ targets: ghost, x: x + 7, duration: 45, yoyo: true, repeat: 7 });
    this.tweens.add({ targets: ghost, scaleX: this.bossScale * 1.12, scaleY: this.bossScale * 0.9, duration: 700, ease: 'Sine.easeIn' });
    for (let i = 0; i < 6; i++) {
      this.time.delayedCall(i * 110, () => {
        ghost.setTintFill(i % 2 ? COLOR.white : COLOR.primary);
        this.pop(x + (Math.random() * 2 - 1) * size * 0.4, y + (Math.random() * 2 - 1) * size * 0.4, 150 + Math.random() * 90);
        this.cameras.main.shake(90, 0.006);
        if (i % 2) this.hooks.sound('survPop', { volume: 0.4 });
      });
    }
    this.time.delayedCall(700, () => {
      this.pop(x, y, 440, 480);
      this.shards(x, y, 26, [COLOR.primary, COLOR.white, COLOR.accent], 300, 16, 800);
      this.cameras.main.shake(last ? 420 : 260, last ? 0.02 : 0.012);
      if (last) this.cameras.main.flash(240, 255, 255, 255);
      this.tweens.add({ targets: ghost, scale: this.bossScale * 1.6, alpha: 0, duration: 220, onComplete: () => ghost.destroy() });
    });
  }

  private pop(x: number, y: number, size = 90, ms = 320) {
    const p = this.add.image(x, y, 'fx-pop').setDepth(5500);
    const src = this.textures.get('fx-pop').getSourceImage() as HTMLImageElement;
    const base = size / (src.height || size);
    p.setScale(base);
    this.tweens.add({ targets: p, scale: base * 1.6, alpha: 0, duration: ms, onComplete: () => p.destroy() });
  }

  private onEvent(e: SimEvent) {
    const s = this.run;
    const hx = (h: Horde) => CX + Math.max(h.x0, Math.min(h.x1, s.x));
    switch (e.type) {
      case 'gate': {
        const d = e.after - e.before;
        const good = d >= 0;
        const cx = this.crowdDrawX();
        this.float(`${good ? '+' : ''}${d}`, cx, CROWD_Y - 110, good ? TXT.skyMid : TXT.pink, 46 + Math.min(24, Math.round(Math.sqrt(Math.abs(d)) * 2)));
        this.hooks.sound(good ? 'boost' : 'logHit');
        // 문이 깨지며 조각이 튀고, 문 숫자가 커지며 사라진다
        const gx = CX + (e.gate.x0 + e.gate.x1) / 2;
        const gy = this.sy(e.gate.z) + GATE_DY - (e.gate.rail ? 23 : 35);
        const tint = good ? COLOR.teamA : COLOR.teamB;
        this.shards(gx, gy, 14, [tint, COLOR.white, tint], Math.max(90, (e.gate.x1 - e.gate.x0) * 0.6), 14);
        if (!CALM) {
          const ghost = this.add
            .text(gx, gy, opText(e.gate), { fontFamily: FONT, fontSize: e.gate.rail ? '30px' : '44px', color: TXT.white, stroke: TXT.outline, strokeThickness: 7 })
            .setOrigin(0.5)
            .setDepth(1002);
          this.tweens.add({ targets: ghost, scale: 2.2, alpha: 0, duration: 260, ease: 'Quad.easeOut', onComplete: () => ghost.destroy() });
        }
        // 무리가 부풀고 (drawCrowd) 머릿수 숫자가 튄다
        this.gateAt = this.time.now / 1000;
        this.gateGood = good;
        if (good) {
          this.pop(cx, CROWD_Y + 10, 200, 260);
          this.shards(cx, CROWD_Y, 10, [COLOR.teamA, COLOR.white, COLOR.primary], 150, 10);
        } else if (!CALM) this.cameras.main.shake(110, 0.005);
        if (!CALM) {
          this.tweens.killTweensOf(this.count);
          this.count.setColor(good ? TXT.skyMid : TXT.pink);
          this.tweens.add({ targets: this.count, scale: { from: 1.7, to: 1 }, duration: 260, ease: 'Back.easeOut', onComplete: () => this.count.setColor(TXT.white) });
        }
        break;
      }
      case 'gateUp':
        if (Math.random() < 0.4) this.hooks.sound('tick', { volume: 0.4 });
        break;
      case 'gateDown':
        this.float('−1', CX + (e.gate.x0 + e.gate.x1) / 2, this.sy(e.gate.z) + GATE_DY - 90, TXT.pink, 34);
        break;
      case 'kill':
        if (this.popBudget >= 1) {
          this.popBudget -= 1;
          this.pop(hx(e.horde) + (Math.random() * 2 - 1) * 60, this.sy(e.horde.z) - 20, 70);
          this.hooks.sound('survPop', { volume: 0.5 });
        }
        break;
      case 'emerge':
        this.pop(CX + (e.horde.x0 + e.horde.x1) / 2, this.sy(e.horde.z) - 20, 160);
        this.hooks.sound('slide', { volume: 0.6 });
        break;
      case 'revive':
        this.float('되살아났다!', CX + (e.horde.x0 + e.horde.x1) / 2, this.sy(e.horde.z) - 80, TXT.primaryLight, 34);
        break;
      case 'fire':
        if (e.lost > 0) {
          this.float(`-${e.lost}`, this.crowdDrawX() + 40, CROWD_Y - 90, TXT.pink, 34);
          this.hooks.sound('survHurt', { volume: 0.5 });
        }
        break;
      case 'clash':
        for (let i = 0; i < 5; i++) this.pop(this.crowdDrawX() + (Math.random() * 2 - 1) * 80, CROWD_Y - 20 + Math.random() * 40, 110);
        if (e.lost > 0) this.float(`-${e.lost}`, this.crowdDrawX(), CROWD_Y - 110, TXT.pink);
        this.cameras.main.shake(160, 0.006);
        this.hooks.sound('survHurt');
        break;
      case 'obstacle':
        if (e.lost > 0) {
          this.float(`-${e.lost}`, this.crowdDrawX(), CROWD_Y - 110, TXT.pink);
          this.cameras.main.shake(140, 0.008);
          this.hooks.sound('logHit');
        }
        break;
      case 'crate': {
        const rw = e.crate.reward;
        this.pop(CX + e.crate.x, this.sy(e.crate.z) - 40, 150);
        this.float(rw.kind === 'troops' ? `+${rw.v}` : rw.kind === 'coins' ? `엽전 +${rw.v}` : '화력 강화!', CX + e.crate.x, this.sy(e.crate.z) - 100, TXT.primaryLight);
        this.hooks.sound(rw.kind === 'coins' ? 'coin' : 'survChest');
        break;
      }
      case 'bossWarn':
        this.hooks.sound('survBossWarn', { volume: 0.6 });
        break;
      case 'bossHit':
        this.cameras.main.shake(220, 0.012);
        for (const bd of e.bands) this.pop(CX + (bd[0] + bd[1]) / 2, CROWD_Y + 20, 220);
        if (e.lost > 0) {
          this.float(`-${e.lost}`, this.crowdDrawX(), CROWD_Y - 110, TXT.pink);
          this.hooks.sound('survHurt');
        } else this.hooks.sound('slap', { volume: 0.5 });
        break;
      case 'burn':
        // 불길 피해는 조금씩 자주 나므로 모아서 0.5초마다 보여 준다
        this.burnLost += e.lost;
        if (this.burnLost > 0 && s.t - this.burnShown >= 0.5) {
          this.float(`-${this.burnLost}`, this.crowdDrawX() + 40, CROWD_Y - 90, TXT.primaryDeep, 30);
          this.burnLost = 0;
          this.burnShown = s.t;
        }
        break;
      case 'lives':
        // 고양이 "아홉 목숨": 쓰러진 자리에서 다시 일어난다
        for (let i = 0; i < 4; i++) this.pop(this.crowdDrawX() + (Math.random() * 2 - 1) * 60, CROWD_Y + Math.random() * 30, 140);
        this.float(`아홉 목숨! +${e.troops}`, this.crowdDrawX(), CROWD_Y - 130, TXT.primaryLight);
        this.hooks.sound('boost');
        break;
      case 'summon':
        this.float('부하를 불렀다!', CX, this.sy(e.horde.z) - 60, TXT.pink, 34);
        break;
      case 'bossDown': {
        const art = bossArt(e.boss.kind, s.stage.region);
        this.bossFall(CX, this.sy(e.boss.z) - art.size / 2, art.art, art.size, !s.endless);
        this.hooks.sound('survBossDown');
        if (s.endless) this.float('보스 처치!', CX, CROWD_Y - 200, TXT.primaryLight);
        // 대원들이 환호하고 (drawCrowd) 색종이가 날린다
        this.cheerAt = this.time.now / 1000;
        this.confetti(s.endless ? 18 : 44);
        break;
      }
      case 'fail': {
        this.hooks.sound('lose');
        // 전멸: 무리 자리에서 터지고 화면이 흔들리며 어두워진다
        const cx = this.crowdDrawX();
        const dim = this.add.rectangle(CX, H / 2, W, H, COLOR.outline, 0).setDepth(5400);
        this.tweens.add({ targets: dim, fillAlpha: 0.45, duration: 600 });
        if (CALM) break;
        for (let i = 0; i < 5; i++) this.pop(cx + (Math.random() * 2 - 1) * 90, CROWD_Y - 10 + Math.random() * 50, 130, 420);
        this.shards(cx, CROWD_Y, 16, [COLOR.teamB, COLOR.white, COLOR.inkSoft], 200, 12, 700);
        this.cameras.main.shake(320, 0.014);
        break;
      }
      default:
        break;
    }
  }
}

function rowsOf(h: Horde, drawn: number) {
  const cols = Math.max(1, Math.floor((h.x1 - h.x0) / 38));
  return Math.ceil(Math.min(drawn, h.count) / cols);
}

/** 요괴 무리: 차지한 폭 안에 줄지어 선다 (앞줄이 h.z). 걸음마다 폴짝 뛰고 내려앉으며 눌리고, 좌우로 뒤뚱거린다 (그림만) */
function layoutHorde(h: Horde, v: HordeView, y: number, now: number) {
  const imgs = v.imgs;
  const shown = Math.min(imgs.length, h.count);
  const cols = Math.max(1, Math.floor((h.x1 - h.x0) / 38));
  const used = Math.min(cols, shown);
  const left = CX + (h.x0 + h.x1) / 2 - ((used - 1) * 38) / 2;
  // 달려드는 무리는 더 빠르고 크게 걷는다
  const rate = h.awake ? 3.4 : 2.2;
  const amp = h.awake ? 8 : 5;
  const hit = CALM ? 0 : Math.max(0, 1 - (now - v.hitAt) / 0.14);
  imgs.forEach((img, i) => {
    if (i >= shown) {
      img.setVisible(false);
      return;
    }
    const c = i % cols;
    const r = Math.floor(i / cols);
    // 마지막 줄이 덜 찼으면 왼쪽에 붙이지 않고 가운데로 모은다
    const inRow = Math.min(cols, shown - r * cols);
    const pad = ((used - inRow) * 38) / 2;
    const x = left + pad + c * 38 + (r % 2) * 10;
    if (CALM) {
      const iy = y - r * 30 + Math.sin(now * 9 + i) * 2;
      img.setVisible(true).setPosition(x, iy).setDepth(2000 + iy);
      return;
    }
    const p = now * rate + i * 0.37 + r * 0.5;
    const t = p - Math.floor(p);
    const land = t < 0.22 ? 1 - t / 0.22 : 0;
    const air = Math.sin(Math.PI * t);
    const sway = Math.sin(p * Math.PI);
    // 맞으면 앞줄일수록 크게 뒤로(위로) 밀렸다 돌아온다
    const back = (hit * 9) / (r + 1);
    const sy = 1 - 0.16 * land + 0.06 * air;
    const iy = y - r * 30;
    img
      .setVisible(true)
      .setScale(v.sc * (1 + 0.12 * land - 0.04 * air), v.sc * sy)
      .setAngle(sway * 8)
      .setPosition(x + sway * 2.5, iy - air * amp - back + (img.height * v.sc * (1 - sy)) / 2)
      .setDepth(2000 + iy);
    if (r === 0 && hit > 0.7) img.setTintFill(COLOR.white);
    else img.clearTint();
  });
}
