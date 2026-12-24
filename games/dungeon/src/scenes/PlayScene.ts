/**
 * 판 그리기: 엔진 상태(run.s)만 읽어서 그린다 (규칙은 엔진에). 고정 60틱 돌리기는 Run 이, 입력은 main 이 준다.
 *
 *  - 배경: 지역 그림(1920×960)을 0.5배로 위로 올려 그리고, 걷는 폭 156px (PRD 「걷는 폭」) 은 그 지역 바닥 띠 (floor-<지역>, 좌우로 이어짐) 로 덮는다.
 *    TileSprite 는 쓰지 않는다 (아이폰 메모리) — 길 그림 세 장(가운데는 좌우 뒤집어 이음매가 안 보이게) · 바닥 띠 두 장 · 승강 배경 두 장을 손으로 옮긴다.
 *    보스방은 한 화면 그림 (공용 b01… 또는 이 게임 boss-<지역>). 그 장의 보스 시트 · 바닥 띠 · 승강 배경은 장을 시작할 때 불러온다 (loadArt).
 *    좁은 구간(depth)은 뒤쪽에 벽, 어두운 구간(dark)은 배경 · 바닥만 어둡게, 승강 구간은 흐르는 벽 + 발판, 숨은 방은 따로 그린 동굴 방.
 *  - 요괴 · 보스: 동작 시트 (assets.ts FOE_SHEETS, 왼쪽을 봄) 의 칸을 엔진 상태로 고른다 (foeFrame). 시트가 없으면 옛 그림 한 장 + 코드 연출.
 *  - 사람 · 요괴 · 소품 · 떨어진 것 · 석상: 발 y 로 앞뒤 순서. 높이 z 는 위로 올려 그리고 그림자는 땅에.
 *  - 장치: 황소 줄 경고 · 황소, 기름 불길 · 타는 건초, 불 뿜기, 발판(석상이 올라가면 빛남), 절벽 턱 힌트.
 *  - 효과: 베기 궤적 · 불꽃 · 숫자 · 주문 연출 (fx.ts · spellFx.ts).
 */
import Phaser from 'phaser';
import {
  BOSSES, BOULDER, CLASSES, COMBAT, DEPTH_PX, ENEMIES, FLOOR_TOP, GIMMICK, P, PERKS, PROP_BODY, RING_KINDS, RING_NAMES, SPELL, VIEW_W,
  bossPhase, bossStart, boltSpots, rainSpots, wallGap, wallLanes, chapterOf, platesOf, sectionStart, statuePos, type BossDef, type Enemy, type GameEvent, type GameState, type Hero,
} from '../rules.ts';
import {
  ART_FIT, BULL_KEY, CODE_DRAWN, ENEMY_LOOK, FLOOR_MEAN, FOE_SHEETS, HORSE_KEY, PROP_EXTRA, PROP_LOOK, RIDER_KIND, SHEETS, SHOT_KEYS, STATUE_LOOK, animOf, bgKey,
  artOf, sheetOf, RAIN_KEY, RAIN_LOOKS, RAIN_CELL, bossBgOf, dropTexKey, floorsOf, sectionLookOf, themeOfBg, fallbackKey, floorKey, foeKey, heroKey, liftBgKey, loadChapterArt, loadFoeSheet, loadRegionBg, regionLook, ROOM_BG, wallKey,
  REGION_LOOK, type FoeSheet, type HeroSheet,
} from '../assets.ts';
import { Fx, dot } from './fx.ts';
import { PIXELFX, fxDuration, phaserFx, phaserLoadFx } from '../../../../shared/pixelfx.js';
import { SPELL_LOOK, playBlast, playSpell, type SpellPfx } from './spellFx.ts';
import { itemInfo, spellOf } from '../ui/icons.ts';
import { hiDpi, RES } from '../ui/dpr.ts';
import type { Run, Inputs } from '../game/run.ts';

/** pixelfx 효과 (shared/images/pixelfx, 실행 중 주소): 휘두르기 · 맞음 · 처치 · 번개 · 회복 · 줍기 · 폭발 · 빛 (주인 2026-12-08: "전부 다 넣어줘") */
/** 두 물들임 색을 곱한다 (그림 기본 물들임 × 구간 물들임) */
const mulTint = (a: number, b: number) =>
  ((((a >> 16) & 255) * ((b >> 16) & 255) / 255) << 16) | ((((a >> 8) & 255) * ((b >> 8) & 255) / 255) << 8) | (((a & 255) * (b & 255)) / 255 | 0);
/** 보스가 떨어뜨리는 것 색 (규칙 19 rain.look) */
const RAIN_COL: Record<'rock' | 'fire' | 'ice' | 'dark', number> = { rock: 0xc9a070, fire: 0xff7a2a, ice: 0x9fe8ff, dark: 0xb388ff };
const PFX = ['hit', 'crit', 'poof', 'bolt', 'heal', 'collect', 'boom', 'smite',
  // 마법 (spellFx.ts)
  'frost', 'mana', 'bigboom', 'nova', 'wind', 'healaoe', 'grasp', 'blessing', 'pillar'];
const pfxUrl = (n: string) => new URL(`shared/images/pixelfx/${n}.webp`, new URL('../../', document.baseURI)).href;

const W = 960, H = 540;
const BG_SCALE = 0.5;
/** 바닥 띠 (1920×320): 걷는 띠 위 끝 조금 위에서 화면 아래까지 */
const STRIP_TOP = FLOOR_TOP - 8, STRIP_SCALE = (H - STRIP_TOP + 2) / 320;
/** 그림 층 */
/** 사라졌다 나타난 보스가 베기 전에 서는 칸 (ready 칸이 없는 보스) · 내려찍기에서 공중 내내 덮치는 칸을 쓰는 보스 */
/** 바닥 띠 위 끝을 길 그림 쪽으로 흐리는 높이 (px) — 그림의 땅과 띠가 많이 다른 지역만 */
const EDGE_SOFT: Record<string, number> = { tiger: 40, rabbit: 40 };
const BLINK_WARN: Record<string, string> = { gumiho: 'walk', shadowBoss: 'cast', monkeyKing: 'ready' };
const AIR_SLAM = new Set<string>(['cloudYokai']);
/** 승강 발판의 밧줄 · 난간 그림 배율 */
const LIFT_RIG = 1.25;
/** 말 탄 요괴의 화면 키 (말 + 탄 요괴) */
const RIDER_H = 190;
const D_BG = 0, D_FLOOR = 1, D_STRIP = 1.1, D_FLOORFX = 1.2, D_STAGE = 2, D_WORLD = 100, D_FX = 2000, D_DIM = 3000, D_TOP = 3100;

export interface PlayOpts {
  input: () => Inputs;
  sfx: (name: string, o?: { rate?: number; volume?: number }) => void;
  event: (e: GameEvent, s: GameState) => void;
  frame: () => void;
  /** 이 기기 사람 (둘이 하기 손님 = 1): 숨은 방 화면은 이 사람 기준 */
  me?: number;
  /** 타격 멈춤 (맞는 순간 판을 몇 프레임 세운다) — 혼자 하는 판만. 둘이 하기는 두 기기의 틱이 어긋나므로 끈다 */
  hitstop?: boolean;
}

/** 던지는 것이 떠나는 손 높이 (px, 영웅 그림 기준 — 활 쥔 손 · 던지는 손). 없으면 판정 높이 70 그대로 */
const SHOT_HAND: Partial<Record<string, Partial<Record<string, number>>>> = {
  arrow: { elf: 120 }, sarrow: { elf: 120 },
  knife: { thief: 106 }, dagger: { thief: 106 }, dart: { thief: 106 },
};
/** 손 높이에서 판정 높이까지 내려오는 틱 수 */
const SHOT_DROP = 14;
/** 그리기용 화면(viewCam)이 규칙의 camX 를 따라가는 최대 속도 (px / 60fps 프레임) · 이보다 크게 뛰면 바로 맞춤 (px — 무리를 다 잡을 때 뛰는 폭은 최대 ≈ 390) */
const CAM_FOLLOW = 14, CAM_SNAP = 600;

/** 그림이 보는 방향: 돌아서는 중이면 이미 새 방향 */
const faceOf = (e: Enemy): number => (e.st === 'turn' ? -e.dir : e.dir);
/** 입체감: 화면 안쪽(위) 줄은 작고 어둡게, 앞쪽은 크고 밝게 — 0 (안쪽) ~ 1 (앞) */
const depthK = (ground: number) => Math.min(1, Math.max(0, (ground - FLOOR_TOP) / DEPTH_PX));
const depthScale = (ground: number) => 0.93 + 0.1 * depthK(ground);
/** 색에 안쪽 그늘을 곱한다 (안쪽은 조금 어둡고 푸르게) */
function depthShade(tint: number, ground: number): number {
  const k = depthK(ground);
  const r = 0.84 + 0.16 * k, g = 0.86 + 0.14 * k, b = 0.92 + 0.08 * k;
  return (Math.round(((tint >> 16) & 255) * r) << 16) | (Math.round(((tint >> 8) & 255) * g) << 8) | Math.round((tint & 255) * b);
}

type Spr = Phaser.GameObjects.Image | Phaser.GameObjects.Sprite;

/** 움직임 줄이기를 켠 기기: 클리어 연출을 뺀다 */
const CALM = typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

export class PlayScene extends Phaser.Scene {
  run: Run | null = null;
  private opts: PlayOpts | null = null;
  private fx!: Fx;
  private bgImgs: Phaser.GameObjects.Image[] = [];
  private bgId = '';
  /** 구간이 바뀌며 서서히 사라지는 앞 배경 (교차 페이드) 과 그 그림 id — 사라질 때까지 지우지 않는다 */
  private bgOld: Phaser.GameObjects.Image[] = [];
  private fadeId = '';
  /** 지금 배경의 물들임 (구간 SECTION_LOOK.tint) */
  private bgTint = 0xffffff;
  private floor!: Phaser.GameObjects.Graphics;
  /** 바닥 띠 (두 장을 옮김) · 그 위에 덧칠 (길 그림 땅 색으로 물들임 · 위쪽 이음매 가리기) */
  private floorImgs: Phaser.GameObjects.Image[] = [];
  private floorFx!: Phaser.GameObjects.Graphics;
  /** 이 장 그림 (보스 시트 · 바닥 띠 · 승강 배경) 을 불러온 장 id · 따로 불러 달라고 한 요괴 */
  private artFor = '';
  private asked = new Set<string>();
  /** 요괴: 마지막 자리와 움직인 틱 (걷기 칸) · 깨어난 틱 (석상 요괴) · 기술 뒤 빈틈에 보일 칸 (보스) */
  private foeAt = new Map<number, { x: number; y: number; tick: number; moved: number }>();
  private wakeAt = new Map<number, number>();
  private afterCell = new Map<number, string>();
  /** 승강 배경이 흐른 거리 (도착하면 그 자리에 멈춤) */
  private liftOff = 0;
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
  /** 던전 분위기 (화면만): 뒤쪽 불빛 · 도깨비불 (배경 위) · 떠다니는 먼지 (맨 위 가까이) · 가장자리 그늘 */
  private amb!: Phaser.GameObjects.Graphics;
  private dust!: Phaser.GameObjects.Graphics;
  private vign!: Phaser.GameObjects.Image;
  private motes: { x: number; y: number; vx: number; vy: number; r: number; ph: number }[] = [];
  /** 숨은 방 그림을 불러 달라고 했나 (방에 있는 동안 한 번) */
  private roomAsked = false;
  /** 지금 구간 어둡기 (사람 둘레 불빛) · '약함' 글자를 마지막으로 띄운 틱 (요괴마다) · 화면 가운데 큰 글자 */
  private curDark = 0;
  private weakAt = new Map<number, number>();
  /** 타격 멈춤 남은 시간 (ms) · 맞은 요괴가 밀리는 연출 (id → 맞은 틱 · 방향 · 세기) */
  private stopMs = 0;
  private thudAt = -1;
  /** 내려찍기 착지 연출을 낸 틱 (사람마다 한 번만) */
  private landAt = new Map<number, number>();
  private punch = new Map<number, { t: number; dir: number; big: boolean }>();
  private bannerText = '';
  private bannerSub = '';
  private bannerColor = '#ffffff';
  private bannerFrom = 0;
  private bannerUntil = 0;
  /**
   * 그리기용 화면 위치 (규칙의 camX 와 같은 단위, 화면만): 무리를 다 잡는 순간 규칙의 camX 가 한 틱에 수백 px 뛰는 것을
   * 프레임마다 정해진 최대 속도로 따라가 부드럽게 보인다. 장 · 층 · 보스방 · 숨은 방이 바뀌거나 뒤로 가거나 아주 크게 뛰면 바로 맞춘다.
   * 배경 · 사람 · 요괴 · 사건 효과 · 주문 조준 모두 이 값을 쓴다 (규칙은 camX 그대로 — 판정은 바뀌지 않는다)
   */
  private viewCam = 0;
  private camKey = '';
  /** 화면에 떠 있는 pixelfx 그림 (화면이 따라 움직일 때 같이 민다) */
  private pfxObjs: Phaser.GameObjects.Sprite[] = [];

  constructor() { super('play'); }

  create() {
    hiDpi(this);
    this.cameras.main.setBackgroundColor('#2b2350');
    this.floor = this.add.graphics().setDepth(D_FLOOR);
    this.floorFx = this.add.graphics().setDepth(D_FLOORFX);
    this.stage = this.add.graphics().setDepth(D_STAGE);
    this.overlay = this.add.graphics().setDepth(D_FX - 1);
    // 어둡게 · 장면 바뀜 가림막은 화면보다 조금 크게 (카메라가 흔들릴 때 가장자리에 띠가 보이지 않게)
    this.dim = this.add.rectangle(W / 2, H / 2, W + 80, H + 80, 0x0a0618, 0.62).setDepth(D_DIM).setVisible(false);
    this.trans = this.add.rectangle(W / 2, H / 2, W + 80, H + 80, 0x000000, 1).setDepth(D_TOP + 20).setAlpha(0);
    this.transText = this.add.text(W / 2, H / 2, '', { fontFamily: 'Jua, sans-serif', fontSize: '40px', color: '#ffffff', stroke: '#2a1a10', strokeThickness: 8 }).setOrigin(0.5).setDepth(D_TOP + 21).setAlpha(0);
    this.spellText = this.add.text(W / 2, 215, '', { fontFamily: 'Jua, sans-serif', fontSize: '44px', color: '#ffe066', stroke: '#2a1a10', strokeThickness: 8 }).setOrigin(0.5).setDepth(D_TOP + 10).setVisible(false);
    this.fx = new Fx(this, D_FX);
    phaserLoadFx(this, PFX, pfxUrl);
    this.load.start();
    this.amb = this.add.graphics().setDepth(D_BG + 0.5).setBlendMode(Phaser.BlendModes.ADD);
    this.dust = this.add.graphics().setDepth(D_FX - 3).setBlendMode(Phaser.BlendModes.ADD);
    if (!this.textures.exists('vignette')) {
      const c = this.textures.createCanvas('vignette', W, H);
      const ctx = c?.getContext();
      if (c && ctx) {
        const gr = ctx.createRadialGradient(W / 2, H * 0.55, H * 0.3, W / 2, H * 0.55, W * 0.62);
        gr.addColorStop(0, 'rgba(10,6,24,0)'); gr.addColorStop(0.6, 'rgba(10,6,24,0.18)'); gr.addColorStop(1, 'rgba(10,6,24,0.62)');
        ctx.fillStyle = gr; ctx.fillRect(0, 0, W, H); c.refresh();
      }
    }
    // 화면보다 조금 크게: 카메라가 흔들릴 때 가장자리에 그늘 없는 띠가 보이지 않게
    this.vign = this.add.image(W / 2, H / 2, 'vignette').setScale(1.16).setDepth(D_FX - 4);
    this.motes = Array.from({ length: 36 }, () => ({ x: Math.random() * W, y: Math.random() * H, vx: (Math.random() - 0.5) * 0.25, vy: -0.1 - Math.random() * 0.25, r: 1 + Math.random() * 2.2, ph: Math.random() * 6.28 }));
    this.sprites.clear(); this.shadows.clear(); this.labels.clear(); this.statueAt.clear(); this.bgImgs = []; this.bgId = ''; this.bgOld = []; this.fadeId = '';
    this.floorImgs = []; this.artFor = ''; this.asked.clear(); this.foeAt.clear(); this.wakeAt.clear(); this.afterCell.clear();
    // 승강 발판 그림에서 밧줄 · 난간 기둥 부분만 (발판 널은 걷는 폭에 맞춰 코드로 그린다)
    const lift = this.textures.exists('prop-lift') && !CODE_DRAWN.has('prop-lift') ? this.textures.get('prop-lift') : null;
    if (lift && !lift.has('rig')) lift.add('rig', 0, 0, 0, 276, 236);
  }

  begin(run: Run, opts: PlayOpts) {
    this.run = run;
    this.opts = opts;
    this.fx.clear();
    for (const o of this.sprites.values()) o.destroy();
    for (const o of this.shadows.values()) o.destroy();
    for (const o of this.labels.values()) o.destroy();
    this.sprites.clear(); this.shadows.clear(); this.labels.clear(); this.statueAt.clear(); this.weakAt.clear(); this.punch.clear(); this.landAt.clear(); this.stopMs = 0; this.bannerUntil = 0;
    this.foeAt.clear(); this.wakeAt.clear(); this.afterCell.clear(); this.artFor = '';
    // 지난 판에 미리 불러 둔 보스방 그림은 장이 바뀌며 지워졌을 수 있다 — 다시 미리 부르게
    this.preBg = ''; this.bgFailed.clear();
    this.camKey = ''; this.pfxObjs = [];
    // 사건 좌표도 그리기와 같은 화면 위치로: 장 · 보스방이 바뀐 틱이면 먼저 바로 맞춘다
    run.onTick = (events) => { if (events.length) this.followCam(this.camTarget(), 0); for (const e of events) this.onEvent(e); };
    this.loadArt();
    this.setBg(this.roadOf(run.s));
  }

  /** 이 장에서 쓰는 그림 (보스 시트 + 이어 나오는 보스 · 바닥 띠 · 승강 배경) 을 불러오고 다른 장 것은 지운다 */
  private loadArt(s0?: GameState) {
    const s = s0 ?? this.run?.s;
    if (!s) return;
    const ch = chapterOf(s);
    if (this.artFor === ch.id) return;
    this.artFor = ch.id;
    // 지울 그림을 쓰고 있는 것부터 없앤다 (요괴 · 바닥 띠 · 승강 배경)
    for (const [k, o] of this.sprites) if (/^e\d/.test(k) || k.startsWith('liftbg')) { o.destroy(); this.sprites.delete(k); }
    for (const o of this.floorImgs) o.destroy();
    this.floorImgs = [];
    this.asked.clear();
    const bosses: string[] = [];
    for (let k: string | undefined = ch.boss.e; k && !bosses.includes(k); k = BOSSES[k as Enemy['kind']]?.next) bosses.push(k);
    for (const e of s.enemies) if (BOSSES[e.kind] && !bosses.includes(e.kind)) bosses.push(e.kind);
    const lifts = [...new Set(ch.sections.filter((sec) => sec.kind === 'lift').map((sec) => (sec.dir ?? 'up') as 'up' | 'down'))];
    loadChapterArt(this, { bosses, floors: floorsOf(ch), lifts });
  }

  update(_t: number, delta: number) {
    // 카메라 확대가 캔버스 배율(RES)과 어긋나면 판이 화면 가운데 반 크기로 그려진다 — 혹시 그렇게 되면 바로 되돌린다
    if (RES !== 1 && this.cameras.main.zoom !== RES) hiDpi(this);
    const run = this.run;
    if (!run || !this.opts) return;
    // 타격 멈춤: 맞는 순간 판만 잠깐 세운다 (효과 · 흔들림은 계속 움직인다)
    if (this.stopMs > 0 && !run.paused) this.stopMs -= Math.min(delta, 50);
    else run.update(delta, this.opts.input);
    this.followCam(this.camTarget(true), delta);
    this.draw();
    this.fx.update(delta);
    this.opts.frame();
  }

  /** 규칙의 화면 위치 (숨은 방이면 0). lerp = 틱 사이 보간 값 (그리기용) */
  private camTarget(lerp = false): number {
    const run = this.run!;
    const s = run.s;
    const me = s.players[this.opts?.me ?? 0] ?? s.players[0];
    if (me.where === 'room') return 0;
    return lerp ? run.lerp('cam', s.camX, 0, 0).x : s.camX;
  }
  /**
   * viewCam 을 target 쪽으로: 프레임마다 최대 CAM_FOLLOW px (60fps 기준, delta 에 비례). dt = 0 이면 바로 맞출 때만 움직인다.
   * 바로 맞춤: 새 판 · 장 · 층 · 보스방 · 숨은 방이 바뀜 · 뒤로 감 · CAM_SNAP px 넘게 뜀 (계단 · 문)
   */
  private followCam(target: number, dt: number) {
    const s = this.run!.s;
    const me = s.players[this.opts?.me ?? 0] ?? s.players[0];
    const key = `${s.chapter}|${s.region}|${s.floor}|${s.bossRoom}|${me.where === 'room' ? 1 : 0}`;
    const prev = this.viewCam;
    const same = key === this.camKey;
    if (!same || target < this.viewCam || target - this.viewCam > CAM_SNAP * P) {
      this.camKey = key;
      this.viewCam = target;
    } else if (dt > 0) {
      this.viewCam = Math.min(target, this.viewCam + CAM_FOLLOW * P * Math.min(dt, 50) / (1000 / 60));
    }
    // 화면에 떠 있는 효과 (숫자 · 불꽃 · pixelfx) 도 화면이 움직인 만큼 같이 밀어 그 자리에 붙어 있게 (바로 맞출 때는 그대로 — 장면이 바뀐다)
    const d = (this.viewCam - prev) / P;
    if (d !== 0 && same && Math.abs(d) <= CAM_SNAP) {
      this.fx.scroll(d);
      this.pfxObjs = this.pfxObjs.filter((o) => o.active);
      for (const o of this.pfxObjs) o.x -= d;
    }
  }

  // ---------------- 배경 ----------------

  private preBg = '';
  /** 불러오지 못한 보스방 그림 (이 판에서는 길 배경을 어둡게 대신 쓴다) */
  private bgFailed = new Set<string>();
  private setBg(id: string) {
    if (this.bgId === id) return;
    const prev = this.bgId;
    this.bgId = id;
    // 앞 배경은 바로 지우지 않고 서서히 (구간이 바뀔 때 — 장 · 보스방 · 새 판은 make 가 그 위에 그려 가린다)
    for (const o of this.bgOld) o.destroy();
    this.bgOld = this.bgImgs;
    this.bgImgs = [];
    this.fadeId = this.bgOld.length ? prev : '';
    const old = this.bgOld;
    if (old.length) {
      for (const o of old) o.setDepth(D_BG + 0.01);
      this.tweens.add({ targets: old, alpha: 0, duration: 700, onComplete: () => { for (const o of old) o.destroy(); if (this.bgOld === old) { this.bgOld = []; this.fadeId = ''; } } });
    }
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
    const ch = this.run ? chapterOf(this.run.s) : null;
    loadRegionBg(this, id, (ok) => {
      // 그림을 못 불러옴: 다음 그리기부터 그 장의 공용 지역 그림 (보스방은 길 배경을 어둡게) 으로
      if (!ok && ch && id !== ch.bg) this.bgFailed.add(id);
      make();
    }, this.bgKeep(id));
  }

  /** 지금 남겨 둘 배경: 지금 · 사라지는 중 · 다음 구간 · 보스방 (1920×960 한 장 ≈ 7MB 라 장 전체를 들고 있지 않는다) */
  private bgKeep(id: string): string[] {
    const s = this.run?.s;
    if (!s) return [id];
    const ch = chapterOf(s);
    const i = this.bgSection(s);
    const want = [id, this.bgId, this.fadeId, bossBgOf(ch)];
    if (i + 1 < ch.sections.length) want.push(sectionLookOf(ch, i + 1).bg);
    return [...new Set(want.filter((k) => k && REGION_LOOK[k]))];
  }

  /** 배경을 고르는 구간: 화면 가운데가 있는 구간 (구간 경계를 걸어 넘을 때 화면이 반 넘어가면 바뀐다) */
  private bgSection(s: GameState): number {
    const ch = chapterOf(s);
    const mid = s.camX + VIEW_W / 2;
    let i = 0;
    for (let k = 1; k < ch.sections.length; k++) if (mid >= sectionStart(ch, k)) i = k;
    return i;
  }

  /** 지금 구간의 길 배경 id (못 불러온 그림이면 그 장의 공용 지역 그림) */
  private roadOf(s: GameState): string {
    const ch = chapterOf(s);
    const look = sectionLookOf(ch, this.bgSection(s));
    return this.bgFailed.has(look.bg) || !REGION_LOOK[look.bg] ? ch.bg : look.bg;
  }

  private drawBg(s: GameState, camPx: number) {
    const ch = chapterOf(s);
    // 장이 바뀌었으면 그 장 그림을 (손님 화면은 'chapter' 이벤트 없이 상태만 바뀔 수 있다)
    if (this.artFor !== ch.id) this.loadArt(s);
    const bossBg = bossBgOf(ch);
    const road = this.roadOf(s);
    const secNo = this.bgSection(s);
    const sec = sectionLookOf(ch, secNo);
    const bossMissing = bossBg === ch.bg || this.bgFailed.has(bossBg);
    const id = s.bossRoom && !bossMissing ? bossBg : road;
    this.setBg(REGION_LOOK[id] ? id : road);
    this.bgTint = s.bossRoom ? 0xffffff : sec.tint ?? 0xffffff;
    // 다음 구간 그림 · 보스방 그림은 걷는 동안 미리 불러 둔다 (구간 · 문을 지나자마자 빈 배경이 보이던 것)
    if (!s.bossRoom && this.textures.exists(bgKey(road))) {
      const next = secNo + 1 < ch.sections.length ? sectionLookOf(ch, secNo + 1).bg : bossMissing ? '' : bossBg;
      if (next && next !== road && REGION_LOOK[next] && this.preBg !== next && !this.bgFailed.has(next)) {
        this.preBg = next;
        loadRegionBg(this, next, (ok) => { if (!ok) this.bgFailed.add(next); }, this.bgKeep(next));
      }
    }
    const look = regionLook(this.bgId);
    const iw = 1920 * BG_SCALE;
    // 보스방 그림이 따로 없는 지역: 길 배경을 어둡게 (보랏빛). 지금은 12지역 모두 보스방 그림이 있어 대체일 뿐
    const dimBoss = !!s.bossRoom && bossMissing;
    const tint = dimBoss ? 0x8272a8 : mulTint(look.tint ?? 0xffffff, this.bgTint);
    for (const o of this.bgImgs) o.setVisible(true).setTint(tint);
    for (const imgs of [this.bgImgs, this.bgOld]) {
      if (imgs.length === 3) {
        const off = ((camPx % (iw * 2)) + iw * 2) % (iw * 2);
        imgs[0].x = -off;
        imgs[1].x = iw - off;
        imgs[2].x = iw * 2 - off;
      } else if (imgs.length === 1) imgs[0].x = 0;
    }
    // 이어 그리는 바닥 (그림 아래)
    const g = this.floor;
    g.clear();
    const imgBottom = this.bgImgs[0] ? this.bgImgs[0].y + this.bgImgs[0].height * BG_SCALE : FLOOR_TOP;
    if (!this.bgImgs.length) { g.fillStyle(0x4a6aa8, 1); g.fillRect(0, 0, W, FLOOR_TOP - 80); g.fillStyle(look.floor2, 1); g.fillRect(0, FLOOR_TOP - 80, W, 80); }
    const floorCol = mulTint(look.floor, this.bgTint);
    g.fillStyle(floorCol, 1);
    g.fillRect(0, imgBottom - 1, W, H - imgBottom + 1);
    const fx = this.floorFx;
    fx.clear();
    // 바닥 띠는 길에서만: 보스방 그림은 제 바닥 (곳간 마루 · 얼음 · 기와) 이 그려져 있어 그대로 두고, 그림 아래 끝만 땅 색으로 잇는다
    const strip = !s.bossRoom && this.floorStrip(sec.floor, camPx);
    if (s.bossRoom) {
      for (const o of this.floorImgs) o.setVisible(false);
      fx.fillGradientStyle(look.floor, look.floor, look.floor, look.floor, 0, 0, 1, 1); fx.fillRect(0, imgBottom - 34, W, 34);
    }
    if (strip) {
      // 바닥 띠를 길 그림의 땅 색 쪽으로 물들이고 (띠가 조금 더 진하다), 위쪽 이음매는 땅 색이 서서히 걷히는 띠로 가린다
      // (띠와 땅 색이 많이 다른 지역 — 대나무숲 · 밤 골목 — 은 더 짙게 물들이고 더 길게 걷힌다)
      const mean = mulTint(FLOOR_MEAN[sec.floor] ?? look.floor, this.bgTint);
      const lf = floorCol;
      const far = Math.min(1, (Math.abs((mean >> 16) - (lf >> 16)) + Math.abs(((mean >> 8) & 255) - ((lf >> 8) & 255)) + Math.abs((mean & 255) - (lf & 255))) / 150);
      fx.fillStyle(lf, 0.18 + 0.22 * far); fx.fillRect(0, STRIP_TOP, W, H - STRIP_TOP);
      fx.fillGradientStyle(lf, lf, lf, lf, 1, 1, 0, 0); fx.fillRect(0, STRIP_TOP - 1, W, 26 + 30 * far);
      // 길 그림의 땅이 땅 색보다 훨씬 밝은 지역 (대나무숲 · 달나라): 띠 위 끝이 곧은 줄로 보여 그림 쪽으로도 땅 색을 서서히 올린다
      const soft = EDGE_SOFT[sec.floor] ?? 0;
      if (soft) { fx.fillGradientStyle(lf, lf, lf, lf, 0, 0, 1, 1); fx.fillRect(0, STRIP_TOP - soft, W, soft); }
      fx.fillGradientStyle(0x000000, 0x000000, 0x000000, 0x000000, 0, 0, 0.1, 0.1); fx.fillRect(0, FLOOR_TOP - 12, W, 12);
      fx.fillGradientStyle(0x000000, 0x000000, 0x000000, 0x000000, 0.1, 0.1, 0, 0); fx.fillRect(0, FLOOR_TOP, W, 22);
    } else {
      // 띠가 없을 때 (불러오는 중 · 못 불러옴): 옅은 가로 무늬 (줄 느낌)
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
    }
    // 걷는 띠 아래 가장자리
    fx.fillStyle(0x000000, 0.12);
    fx.fillRect(0, FLOOR_TOP + DEPTH_PX + 6, W, H - FLOOR_TOP - DEPTH_PX - 6);
    if (dimBoss) {
      fx.fillStyle(0x140a28, 0.42); fx.fillRect(0, imgBottom - 1, W, H - imgBottom + 1);
      fx.fillStyle(0x140a28, 0.35); fx.fillRect(0, 0, W, 46);
      fx.fillStyle(0x140a28, 0.2); fx.fillRect(0, 46, W, 40);
    }
  }

  /**
   * 던전 분위기 (2026-12-04 사용자: 마을 같다 → 던전 느낌, 화면만): 화면 가장자리 그늘 · 떠다니는 먼지, 숲 길에는 떠다니는 도깨비불.
   * 횃불 · 촛불은 길 그림 (road-<테마>) 에 그려져 있어 코드 불빛은 넣지 않는다 (그림의 불과 자리가 어긋남).
   */
  private drawAmbience(s: GameState, camPx: number, tick: number) {
    const a = this.amb, d = this.dust;
    a.clear(); d.clear();
    this.vign.setVisible(true).setAlpha(s.bossRoom ? 0.75 : 1);
    const theme = themeOfBg(this.bgId);
    if (!s.bossRoom && theme) {
      if (theme === 'forest') {
        for (let i = 0; i < 7; i++) {
          const span = W + 200;
          const x = ((((i * 173 - camPx * 0.6 + Math.sin(tick / 90 + i) * 40) % span) + span) % span) - 100;
          const y = FLOOR_TOP - 60 - (i % 3) * 70 + Math.sin(tick / 47 + i * 2) * 18;
          const f = 0.75 + 0.25 * Math.sin(tick / 11 + i * 3);
          a.fillStyle(0x6ff0c8, 0.07 * f); dot(a, x, y, 34);
          a.fillStyle(0x9ff8dc, 0.16 * f); dot(a, x, y, 14);
          a.fillStyle(0xe8fff6, 0.7 * f); dot(a, x, y, 4);
        }
      }
    }
    // 떠다니는 먼지 (길 · 보스방 모두)
    const mc = theme === 'forest' ? 0xc8ffe8 : 0xffe8c0;
    for (const m of this.motes) {
      m.x += m.vx; m.y += m.vy;
      if (m.y < -4) { m.y = H + 4; m.x = Math.random() * W; }
      if (m.x < -4) m.x = W + 4; else if (m.x > W + 4) m.x = -4;
      d.fillStyle(mc, 0.25 + 0.2 * Math.sin(tick / 20 + m.ph)); dot(d, m.x, m.y, m.r);
    }
  }

  /** 바닥 띠 두 장을 카메라에 맞춰 옮긴다 (그림이 아직 없으면 false). 숨은 방에서는 hideFloor 가 감춘다 */
  private floorStrip(region: string, camPx: number): boolean {
    const key = floorKey(region);
    if (FLOOR_MEAN[region] === undefined || !this.textures.exists(key)) {
      for (const o of this.floorImgs) o.destroy();
      this.floorImgs = [];
      return false;
    }
    if (this.floorImgs.length !== 2 || this.floorImgs[0].texture.key !== key) {
      for (const o of this.floorImgs) o.destroy();
      this.floorImgs = [0, 1].map(() => this.add.image(0, STRIP_TOP, key).setOrigin(0, 0).setScale(STRIP_SCALE).setDepth(D_STRIP));
    }
    const w = this.floorImgs[0].width * STRIP_SCALE;
    const off = ((camPx % w) + w) % w;
    // 이음매에 틈이 안 보이게 1px 겹친다
    this.floorImgs[0].setPosition(-off, STRIP_TOP).setVisible(true).setTint(this.bgTint);
    this.floorImgs[1].setPosition(w - off - 1, STRIP_TOP).setVisible(true).setTint(this.bgTint);
    return true;
  }

  /** 구간 모양: 좁은 구간 뒤쪽 벽 · 어두움 · 승강 구간 · 낮은 중력 · 지붕 위 추격 · 계단 / 보스방 문 · 절벽 턱 */
  private drawSections(s: GameState, camPx: number, tick: number) {
    const ch = chapterOf(s);
    const g = this.stage;
    const last = ch.sections.length - 1;
    const look = regionLook(this.bgId);
    this.curDark = s.bossRoom ? (bossBgOf(ch) === ch.bg || this.bgFailed.has(bossBgOf(ch)) ? 30 : 0) : ch.sections[s.section]?.dark ?? 0;
    interface Span { x0: number; x1: number; depth: number; dark: number; lift: boolean; dir: 'up' | 'down'; grav: number; scroll: number; exit: string; i: number }
    const spans: Span[] = [];
    ch.sections.forEach((sec, i) => {
      const x0 = sectionStart(ch, i) / P - camPx, x1 = x0 + sec.length;
      if (x1 < -10 || x0 > W + 10) return;
      spans.push({
        x0, x1, depth: sec.depth ?? DEPTH_PX, dark: sec.dark ?? 0, lift: sec.kind === 'lift', dir: sec.dir ?? 'up', grav: sec.gravityPct ?? 100, scroll: sec.scroll ?? 0,
        exit: sec.exit ?? (i === last ? 'door' : ''), i,
      });
    });
    { const x0 = bossStart(ch) / P - camPx; if (x0 < W) spans.push({ x0, x1: x0 + 4000, depth: ch.bossDepth ?? DEPTH_PX, dark: 0, lift: false, dir: 'up', grav: ch.bossGravityPct ?? 100, scroll: 0, exit: '', i: last + 1 }); }
    for (const sp of spans) {
      const a = Math.max(0, sp.x0), b = Math.min(W, sp.x1);
      if (b <= a) continue;
      // 지붕 구간은 늘 코드 기와 (바닥 띠가 길 테마 — 성터 돌바닥 — 라 그 위를 덮는다)
      if (sp.scroll) this.drawRoof(s, a, b, camPx, tick, sp.i, false);
      if (sp.dark > 0) {
        const da = Math.min(0.8, sp.dark / 100 * 0.85);
        g.fillStyle(0x0a0618, da); g.fillRect(a, 0, b - a, H);
        // 구간 끝은 서서히 밝아진다 (세로로 딱 잘린 선이 보이던 것)
        const litL = spans.some((o) => o.i === sp.i - 1 && o.dark > 0), litR = spans.some((o) => o.i === sp.i + 1 && o.dark > 0);
        for (let q = 0; q < 8; q++) { g.fillStyle(0x0a0618, da * (1 - (q + 1) / 9)); if (sp.x0 > 0 && !litL) g.fillRect(sp.x0 - (q + 1) * 14, 0, 14, H); if (sp.x1 < W && !litR) g.fillRect(sp.x1 + q * 14, 0, 14, H); }
      }
      if (sp.lift) this.drawLift(s, a, b, sp.x0, sp.dir, tick);
      if (sp.depth < DEPTH_PX) {
        // 뒤쪽 막힌 곳: 그 지역의 벽 그림 (판자 · 대나무 울 · 바위 · 돌담) 을 구간 처음부터 이어 붙인다. 없으면 코드 판자벽
        const wh = DEPTH_PX - sp.depth;
        const wk = wallKey(ch.id);
        if (this.textures.exists(wk)) {
          const src = this.textures.get(wk).getSourceImage();
          const k = (wh + 40) / src.height, tw = src.width * k;
          const n0 = Math.floor((a - sp.x0) / tw);
          for (let n = n0, x = sp.x0 + n * tw; x < b; n++, x += tw) {
            const o = this.sprite(`wall${sp.i}:${n - n0}`, wk);
            const c0 = Math.max(0, (a - x) / k), c1 = Math.min(src.width, (b - x) / k);
            o.setOrigin(0, 0).setScale(k).setPosition(x, FLOOR_TOP - 40).setDepth(D_STAGE - 0.05).setCrop(c0, 0, c1 - c0, src.height);
          }
        } else {
          g.fillStyle(0x6b4a2e, 1); g.fillRect(a, FLOOR_TOP - 40, b - a, wh + 40);
          g.fillStyle(0x553a22, 1);
          const o = ((camPx % 46) + 46) % 46;
          for (let x = a - o; x < b; x += 46) g.fillRect(Math.max(a, x), FLOOR_TOP - 40, 4, wh + 40);
        }
        g.fillStyle(0x2a1a10, 0.5); g.fillRect(a, FLOOR_TOP + wh - 6, b - a, 6);
        g.fillStyle(0x000000, 0.18); g.fillRect(a, FLOOR_TOP + wh, b - a, 10);
      }
      if (sp.grav < 100) this.drawLowGravity(a, b, camPx, tick);
      // 구간 끝: 계단 (위 / 아래) · 보스방 문
      if (sp.exit && sp.x1 > -20 && sp.x1 < W + 260) this.drawExit(sp.x1, sp.exit, sp.i === last, sp.depth, look.floor2, tick, sp.i);
    }
    // 절벽 턱 (승강 구간 도중): 오른쪽 끝에 바위 턱 + 보랏빛 굴 입구
    const L = s.lift;
    if (L && L.ledge > 0) {
      const k = 1 - L.ledge / GIMMICK.ledgeLen;
      const sec = ch.sections[s.section];
      const down = sec?.dir !== 'up';
      const y = down ? H + 40 - k * (H + 120) : -80 + k * (H + 120);
      if (this.art('prop-ledge') && this.art('prop-cave')) {
        // 절벽 턱 (그림은 왼쪽이 낭떠러지 — 화면 오른쪽 끝에서 안쪽으로 튀어나옴) + 그 위 보랏빛 굴 입구
        this.extra('ledgeCave', 'prop-cave', W - 62, y - 38, D_STAGE + 0.4, 0.78);
        this.extra('ledge', 'prop-ledge', W - 60, y - 40, D_STAGE + 0.5, 0.9);
        const gl = this.sprite('ledgeGlow', 'glow');
        gl.setPosition(W - 62, y - 110).setScale(3 + 0.3 * Math.sin(tick / 5)).setTint(0xb388ff).setBlendMode(Phaser.BlendModes.ADD).setAlpha(0.45).setDepth(D_STAGE + 0.45);
      } else {
        g.fillStyle(0x4a3a5a, 1); g.fillRoundedRect(W - 70, y - 40, 120, 80, 14);
        g.fillStyle(0x6a5a80, 1); g.fillRoundedRect(W - 70, y - 40, 120, 14, 6);
        g.fillStyle(0xb388ff, 0.35 + 0.2 * Math.sin(tick / 4)); g.fillEllipse(W - 20, y - 70, 70, 90);
        g.fillStyle(0x2a1040, 0.9); g.fillEllipse(W - 16, y - 66, 44, 64);
      }
      // 턱이 발판 높이 가까이 지날 때 뛰는 자리가 빛난다
      const near = Math.abs(y - (FLOOR_TOP + 60)) < 170;
      g.fillStyle(0xb388ff, (near ? 0.35 : 0.15) + 0.12 * Math.sin(tick / 3)); g.fillRect(W - GIMMICK.ledgeEdge - 30, FLOOR_TOP - 4, GIMMICK.ledgeEdge + 30, DEPTH_PX + 10);
      if (s.players.some((p) => p.cls === 'thief' && p.mode === 'play')) { this.sparkle(W - 30, y - 80, tick, 0xffe066, 11); this.sparkle(W - 52, y - 50, tick + 9, 0xffffff, 7); }
      const blink = Math.floor(tick / 12) % 2 === 0;
      this.label('ledge', W - 84, FLOOR_TOP - 60, '→ 점프!', '#e8d8ff', 30, blink ? 1 : 0.5);
    }
  }

  /**
   * 승강 구간: 아래로 (동굴 — 흐르는 굴 벽 그림 + 나무 발판 + 밧줄 난간) · 위로 (구름 목장 — 흐르는 하늘 그림 + 구름 발판).
   * 배경 그림 (960×1472, 위아래로 이어짐) 은 두 장을 손으로 옮긴다. 그림이 없으면 코드 줄무늬 · 구름.
   */
  private drawLift(s: GameState, a: number, b: number, x0: number, dir: 'up' | 'down', tick: number) {
    const g = this.stage;
    const moving = !!s.lift && !s.lift.arrived;
    const t = s.lift ? s.lift.t : 0;
    const v = moving ? (dir === 'up' ? 1 : -1) : 0;
    // 흐르는 배경: 움직이는 동안만 자리를 새로 잡는다 (도착하면 그 자리에 멈춤)
    const bgKeyName = liftBgKey(dir);
    const bg = this.textures.exists(bgKeyName);
    if (bg) {
      const ih = 1472;
      if (moving || !s.lift) this.liftOff = (((t * (dir === 'up' ? 5 : -4)) % ih) + ih) % ih;
      for (let i = 0; i < 2; i++) {
        const o = this.sprite(`liftbg${i}`, bgKeyName);
        o.setOrigin(0, 0).setScale(1).setPosition(x0, this.liftOff - ih + i * ih - (i ? 1 : 0)).setDepth(D_FLOORFX + 0.2 + i * 0.01).setAlpha(1);
      }
    }
    if (dir === 'up') {
      if (!bg) {
        // 하늘이 아래로 흐른다: 옅은 하늘빛 + 지나가는 구름 조각
        g.fillStyle(0x9fd0ff, 0.5); g.fillRect(a, 0, b - a, FLOOR_TOP + DEPTH_PX + 40);
        const gap = 150;
        const off = (((t * 5 * v) % gap) + gap) % gap;
        for (let y = -gap + off, r = 0; y < H; y += gap, r++) {
          for (let x = a + ((r * 211 + 60) % 300); x < b; x += 330) {
            g.fillStyle(0xffffff, 0.75); g.fillEllipse(x, y, 150, 38); g.fillEllipse(x + 50, y - 16, 90, 34); g.fillEllipse(x - 46, y - 10, 80, 28);
          }
        }
      }
      // 바람 줄
      if (moving) { g.fillStyle(0xffffff, 0.5); for (let i = 0; i < 9; i++) { const x = a + ((i * 173) % Math.max(1, b - a)); const y = (((t * 14 + i * 97) % H) + H) % H; g.fillRect(x, y, 3, 46); } }
      // 구름 발판: 흰 바닥 + 몽실몽실한 가장자리 (구름 그림을 뒤쪽 끝에 줄지어 놓는다 — 없으면 코드 타원)
      const top = FLOOR_TOP - 14, bot = FLOOR_TOP + DEPTH_PX + 16;
      g.fillStyle(0xc9def5, 1);
      for (let x = a + 30; x < b + 40; x += 84) g.fillEllipse(x, bot + 8, 110, 46);
      g.fillStyle(0xf4f8ff, 1); g.fillRect(a, top + 8, b - a, bot - top - 8);
      if (this.art('prop-cloud')) {
        for (let i = 0; i * 150 < 960 + 150; i++) {
          const x = x0 + i * 150 + 10;
          if (x < -130 || x > W + 130) continue;
          this.extra(`cloud${i}`, 'prop-cloud', x, top + 16 + (i % 2) * 5, D_STAGE + 0.4, i % 3 === 1 ? 0.84 : 1, i % 2 === 1);
        }
      } else for (let x = a + 10; x < b + 40; x += 76) g.fillEllipse(x, top + 10, 100, 40);
      g.fillStyle(0xe4effb, 1);
      for (let y = FLOOR_TOP + 46; y < bot - 10; y += 44) for (let x = a + ((y * 5) % 120); x < b; x += 240) g.fillEllipse(x, y, 120, 14);
      if (moving && Math.floor(tick) % 5 === 0) this.fx.burst(a + Math.random() * (b - a), bot + 14, [0xffffff, 0xdfeeff], 1, 1, 10, -2);
      return;
    }
    if (!bg) {
      g.fillStyle(0x2a2238, 0.7); g.fillRect(a, 0, b - a, FLOOR_TOP);
      const gap = 70;
      const off = (((t * 4 * v) % gap) + gap) % gap;
      g.fillStyle(0x4a3e5e, 0.9);
      for (let y = -gap + off; y < FLOOR_TOP; y += gap) g.fillRect(a, y, b - a, 10);
      g.fillStyle(0x6a5a80, 0.5);
      for (let y = -gap + off + 30; y < FLOOR_TOP; y += gap) for (let x = a + ((y * 7) % 90); x < b; x += 180) g.fillEllipse(x, y, 40, 14);
    }
    // 발판을 매단 밧줄 + 난간 기둥 (승강 발판 그림의 윗부분 — 없으면 코드 밧줄)
    const rig = this.art('prop-lift') && this.textures.get('prop-lift').has('rig');
    if (rig) {
      for (let i = 0; i < 2; i++) {
        const o = this.sprite(`liftrig${i}`, 'prop-lift', true) as Phaser.GameObjects.Sprite;
        o.setFrame('rig').setOrigin(0.5, 1).setScale(LIFT_RIG).setPosition(x0 + 250 + i * 460, FLOOR_TOP + 12).setDepth(D_STAGE + 0.4);
        // 밧줄은 화면 위 끝까지 (그림 위로 이어 그린다)
        const topY = FLOOR_TOP + 12 - 236 * LIFT_RIG;
        g.fillStyle(0x8a6a4a, 1);
        for (const rx of [52.5, 221]) g.fillRect(o.x + (rx - 138) * LIFT_RIG - 5, 0, 10, Math.max(0, topY + 2));
      }
    } else { g.fillStyle(0x8a6a4a, 1); for (const x of [a + 90, b - 90]) g.fillRect(x, 0, 6, FLOOR_TOP - 8); }
    // 발판 (걷는 폭 전체: 널 줄)
    g.fillStyle(0x9a6a40, 1); g.fillRect(a, FLOOR_TOP - 8, b - a, DEPTH_PX + 20);
    g.fillStyle(0x7a5030, 1);
    for (let y = FLOOR_TOP; y < FLOOR_TOP + DEPTH_PX + 10; y += 26) g.fillRect(a, y, b - a, 3);
    g.fillStyle(0x000000, 0.08);
    for (let r = 0, y = FLOOR_TOP - 8; y < FLOOR_TOP + DEPTH_PX + 10; y += 26, r++) for (let x = x0 + ((r * 97) % 200); x < b; x += 200) if (x >= a) g.fillRect(x, y + 3, 3, 23);
    g.fillStyle(0x2a1a10, 1); g.fillRect(a, FLOOR_TOP - 10, b - a, 5); g.fillRect(a, FLOOR_TOP + DEPTH_PX + 10, b - a, 6);
    // 앞 난간 기둥
    for (let x = a + 20; x < b; x += 120) { g.fillStyle(0x5a3a22, 1); g.fillRect(x, FLOOR_TOP + DEPTH_PX - 6, 8, 22); }
    if (moving && Math.floor(tick) % 6 === 0) this.fx.dust(a + Math.random() * (b - a), FLOOR_TOP - 6, 1);
  }

  /** 낮은 중력 (달나라): 천천히 떠오르는 별가루 · 달빛 (자리는 틱으로 정해 입자를 쌓지 않는다) */
  private drawLowGravity(a: number, b: number, camPx: number, tick: number) {
    const g = this.overlay;
    for (let i = 0; i < 26; i++) {
      const wx = i * 149 + 40;
      const x = (((wx - camPx * 0.6) % W) + W) % W;
      if (x < a || x > b) continue;
      const span = 330 + (i % 5) * 26;
      const k = (((tick * (0.35 + (i % 4) * 0.12) + i * 67) % span) + span) % span;
      const y = FLOOR_TOP + DEPTH_PX - k + Math.sin(tick / 30 + i) * 6;
      const al = Math.min(1, k / 40) * Math.min(1, (span - k) / 60) * (0.45 + 0.3 * Math.sin(tick / 9 + i * 2));
      if (i % 3 === 0) this.sparkle(x, y, tick + i * 5, 0xfff6c0, 5);
      else { g.fillStyle(i % 2 ? 0xd8e8ff : 0xfff6c0, al); g.fillCircle(x + Math.sin(tick / 22 + i) * 10, y, 2 + (i % 3)); }
    }
  }

  /** 지붕 위 추격 (장터 지붕): 기와 바닥 + 용마루, 화면이 저절로 갈 때는 왼쪽 끝이 밀려온다는 표시 */
  private drawRoof(s: GameState, a: number, b: number, camPx: number, tick: number, i: number, strip: boolean) {
    const g = this.stage;
    const top = FLOOR_TOP - 8;
    // 기와 바닥: 바닥 띠 그림 (floor-rooster 가 기와) 이 있으면 그것, 없으면 코드로 기와 줄 (가로 골 + 엇갈린 세로 금)
    if (!strip) { g.fillStyle(0x3d4a66, 1); g.fillRect(a, top, b - a, H - top); }
    for (let r = 0, y = top + 8; y < H && !strip; y += 22, r++) {
      g.fillStyle(0x2c3650, 1); g.fillRect(a, y, b - a, 4);
      g.fillStyle(0x566688, 1); g.fillRect(a, y + 4, b - a, 3);
      g.fillStyle(0x2c3650, 0.8);
      const o = (((camPx + (r % 2) * 24) % 48) + 48) % 48;
      for (let x = a - o; x < b; x += 48) if (x >= a) g.fillRect(x, y + 7, 3, 15);
    }
    // 용마루 (뒤쪽 끝)
    g.fillStyle(0x222a40, 1); g.fillRect(a, top - 10, b - a, 12);
    g.fillStyle(0x6a7aa0, 1); g.fillRect(a, top - 10, b - a, 3);
    const o2 = ((camPx % 120) + 120) % 120;
    g.fillStyle(0x222a40, 1);
    for (let x = a - o2; x < b; x += 120) if (x >= a - 20) g.fillEllipse(x + 20, top - 12, 26, 14);
    const moving = s.section === i && !s.lock && !s.bossRoom && s.phase === 'play';
    if (!moving) return;
    // 밀려오는 왼쪽 끝 + 바람 줄
    const ov = this.overlay;
    const pulse = 0.25 + 0.15 * Math.sin(tick / 4);
    for (let k = 0; k < 4; k++) { ov.fillStyle(0xff4d4d, pulse * (1 - k / 4)); ov.fillRect(k * 12, FLOOR_TOP - 10, 12, DEPTH_PX + 24); }
    ov.fillStyle(0xffffff, 0.9);
    for (let k = 0; k < 3; k++) { const y = FLOOR_TOP + 24 + k * 54; const x = 30 + ((tick * 2 + k * 9) % 16); ov.fillTriangle(x + 14, y, x, y - 10, x, y + 10); }
    ov.fillStyle(0xffffff, 0.35);
    for (let k = 0; k < 7; k++) { const y = 110 + k * 58; const x = W - (((tick * 9 + k * 211) % (W + 200))); ov.fillRect(x, y, 90 + (k % 3) * 40, 2); }
  }

  /** 구간 끝: 계단 (위층 · 아래층) · 보스방으로 가는 큰 계단 · 보스방 문 */
  private drawExit(x1: number, exit: string, last: boolean, depth: number, color: number, tick: number, sec: number) {
    const g = this.stage;
    const back = FLOOR_TOP + (DEPTH_PX - depth);
    if (exit === 'door') {
      // 보스방 문: 어두운 아치 + 새어 나오는 붉은 빛
      const x = x1 - 64, w = 104, h = 190, y = back + 6;
      if (this.art('prop-door')) {
        // 돌 아치 그림 + 어둠 속에서 새어 나오는 붉은 빛 (그림 위에 더하기로)
        // (아치 그림이 코드 문보다 넓어 구간 끝에서 조금 더 안쪽에 세운다)
        const dx = x - 26;
        this.extra(`door${sec}`, 'prop-door', dx, y + 2, D_STAGE + 0.4);
        const gl = this.sprite(`doorGlow${sec}`, 'glow');
        gl.setPosition(dx, y - h * 0.4).setScale(1.5 + 0.12 * Math.sin(tick / 9), 2.3).setTint(0xff3050).setBlendMode(Phaser.BlendModes.ADD).setAlpha(0.3 + 0.12 * Math.sin(tick / 9)).setDepth(D_STAGE + 0.45);
        g.fillStyle(0xff3050, 0.1 + 0.06 * Math.sin(tick / 7)); g.fillEllipse(dx - 10, y + 40, 200, 90);
        return;
      }
      g.fillStyle(0x3a2a22, 1); g.fillRoundedRect(x - w / 2 - 12, y - h - 12, w + 24, h + 12, { tl: 60, tr: 60, bl: 0, br: 0 });
      g.fillStyle(0x0a0614, 1); g.fillRoundedRect(x - w / 2, y - h, w, h, { tl: 50, tr: 50, bl: 0, br: 0 });
      g.fillStyle(0xff3050, 0.16 + 0.1 * Math.sin(tick / 9)); g.fillEllipse(x, y - h * 0.45, w * 0.8, h * 0.8);
      g.fillStyle(0xff8a4a, 0.14 + 0.08 * Math.sin(tick / 6 + 1)); g.fillEllipse(x, y - 30, w * 0.7, 70);
      g.fillStyle(0xffd34d, 1); g.fillCircle(x - w / 2 - 6, y - h * 0.5, 5); g.fillCircle(x + w / 2 + 6, y - h * 0.5, 5);
      g.fillStyle(0xff3050, 0.1 + 0.06 * Math.sin(tick / 7)); g.fillEllipse(x - 10, y + 40, 200, 90);
      return;
    }
    const up = exit !== 'stairsDown';
    const n = last ? 9 : 6, sw = last ? 30 : 26, sh = last ? 22 : 20;
    const xs = x1 - n * sw - 6;
    if (up) {
      // 오른쪽으로 올라가는 계단 (뒤 벽에 붙어 있음): 끝에 밝은 문. 돌계단 그림이 있으면 그것 (큰 계단은 더 크게)
      const stairs = this.art('prop-stairs');
      if (stairs) this.extra(`stairs${sec}`, 'prop-stairs', x1 - (n * sw) / 2 - 6, back + 12, D_STAGE + 0.4, (n * sw + 20) / 247);
      for (let i = 0; i < n && !stairs; i++) {
        const x = xs + i * sw, y = back + 10 - (i + 1) * sh;
        g.fillStyle(color, 1); g.fillRect(x, y, sw * (n - i) + 6, sh + 1);
        g.fillStyle(0xffffff, 0.25); g.fillRect(x, y, sw * (n - i) + 6, 4);
        g.fillStyle(0x000000, 0.22); g.fillRect(x, y + sh - 4, sw, 4);
        if (last) { g.fillStyle(0xc0203a, 1); g.fillRect(x + 4, y, sw * (n - i), 5); }
      }
      const topY = back + 10 - n * sh;
      g.fillStyle(0xfff3c0, 0.35 + 0.15 * Math.sin(tick / 8)); g.fillEllipse(x1 - 20, topY - 50, 90, 150);
      g.fillStyle(0xffffff, 0.5); g.fillEllipse(x1 - 16, topY - 50, 44, 110);
      this.label(`ex${sec}`, xs + 40, topY + 6, last ? '⬆ 왕좌로' : '⬆ 위층', '#fff3c0', 20, 0.6 + 0.4 * Math.sin(tick / 10), D_WORLD - 2);
    } else {
      // 내려가는 계단: 바닥에 뚫린 어두운 구멍 + 계단 단 (돌 구멍 그림이 있으면 그것)
      if (this.art('prop-stairs-down')) {
        this.extra(`stairsDown${sec}`, 'prop-stairs-down', xs + (n * sw) / 2, back + 70, D_STAGE + 0.4, (n * sw + 24) / 180);
        this.label(`ex${sec}`, xs + 60, back - 10, '⬇ 아래층', '#fff3c0', 20, 0.6 + 0.4 * Math.sin(tick / 10), D_WORLD - 2);
        return;
      }
      g.fillStyle(0x0a0614, 0.9); g.fillRoundedRect(xs, back + 20, n * sw, 100, 10);
      for (let i = 0; i < n; i++) { g.fillStyle(color, 1 - i * 0.12); g.fillRect(xs + i * sw, back + 24 + i * 12, sw - 2, 96 - i * 12); }
      this.label(`ex${sec}`, xs + 60, back - 10, '⬇ 아래층', '#fff3c0', 20, 0.6 + 0.4 * Math.sin(tick / 10), D_WORLD - 2);
    }
  }

  /** 숨은 방 (작은 고정 화면): 동굴 벽 + 보랏빛, 오른쪽 끝이 나가는 곳 */
  private drawRoomBack(tick: number) {
    for (const o of [...this.bgImgs, ...this.bgOld]) o.setVisible(false);
    for (const o of this.floorImgs) o.setVisible(false);
    this.floorFx.clear();
    const g = this.floor;
    g.clear();
    const key = bgKey(ROOM_BG);
    if (this.textures.exists(key)) {
      // 숨은 방 그림 (한 화면): 바닥이 FLOOR_TOP 에 오게 올려 그리고 아래는 바닥 색으로 잇는다
      const look = regionLook(ROOM_BG);
      const o = this.sprite('roomBg', key);
      o.setOrigin(0, 0).setScale(BG_SCALE).setPosition(0, FLOOR_TOP - look.groundAt * o.height * BG_SCALE).setDepth(D_BG);
      g.fillStyle(look.floor, 1); g.fillRect(0, o.y + o.height * BG_SCALE - 1, W, H);
    } else {
      // 그림을 불러오는 동안 · 못 불러왔을 때: 코드로 그린 굴
      // (안에 있는 동안 다른 배경을 부르며 그림이 지워졌으면 그 스프라이트도 치운다)
      const old = this.sprites.get('roomBg'); if (old) { old.destroy(); this.sprites.delete('roomBg'); }
      if (!this.roomAsked) {
        this.roomAsked = true;
        const ch = this.run ? chapterOf(this.run.s) : null;
        loadRegionBg(this, ROOM_BG, () => {}, [...this.bgKeep(this.bgId), ...(ch ? [bossBgOf(ch)] : [])]);
      }
      g.fillStyle(0x1a1028, 1); g.fillRect(0, 0, W, H);
      g.fillStyle(0x2e1f44, 1);
      for (let i = 0; i < 7; i++) g.fillEllipse(70 + i * 140, FLOOR_TOP - 120 + (i % 2) * 30, 220, 300);
      g.fillStyle(0xb388ff, 0.12 + 0.05 * Math.sin(tick / 10)); g.fillEllipse(W / 2, FLOOR_TOP - 60, 700, 260);
      g.fillStyle(0x3a2a4a, 1); g.fillRect(0, FLOOR_TOP - 6, W, H - FLOOR_TOP + 6);
      g.fillStyle(0x2a1d38, 1); for (let k = 0; k < 4; k++) g.fillRect(0, FLOOR_TOP + 14 + k * 34, W, 3);
    }
    // 나가는 곳
    if (this.art('prop-cave')) this.extra('roomExitCave', 'prop-cave', W - 96, FLOOR_TOP + 26, D_STAGE + 0.4, 0.95);
    else { g.fillStyle(0x0a0614, 1); g.fillEllipse(W - 30, FLOOR_TOP + 40, 70, 180); }
    this.label('roomExit', W - 96, FLOOR_TOP - 236, '나가기 →', '#e8d8ff', 22, 0.6 + 0.4 * Math.sin(tick / 8));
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
  /** 그림 (public/art) 이 불러와졌나 — 코드로 대신 그린 것은 아님 */
  private art(key: string): boolean { return this.textures.exists(key) && !CODE_DRAWN.has(key); }
  /** 소품 그림 한 장 (PROP_EXTRA): 발 자리를 (x, y) 에 */
  private extra(id: string, tex: string, x: number, y: number, depth: number, scale = 1, flip = false): Spr {
    const look = PROP_EXTRA[tex];
    const o = this.sprite(id, tex);
    o.setOrigin(0.5, look.foot).setScale((look.height / o.height) * scale).setFlipX(flip).setPosition(x, y).setDepth(depth).setAlpha(1).setRotation(0).setTint(0xffffff);
    return o;
  }
  private shadow(key: string, x: number, y: number, w: number, alpha = 1) {
    let o = this.shadows.get(key);
    if (!o) { o = this.add.image(0, 0, 'shadow').setDepth(D_WORLD - 1); this.shadows.set(key, o); }
    o.setPosition(x, y).setScale(w / 64, Math.max(0.4, w / 64 * 0.9)).setAlpha(alpha).setVisible(true);
    this.seen.add(`sh:${key}`);
  }
  /** 사람 · 요괴 그림자 (입체감): 깊이만큼 크기, 떠 있으면 작고 옅게, 땅에 있으면 발밑에 진한 접지 그림자 하나 더 */
  private bodyShadow(key: string, x: number, ground: number, w: number, lift: number, alpha = 1) {
    const ds = depthScale(ground);
    const up = Math.min(1, Math.max(0, lift / 220));
    this.shadow(key, x, ground, w * ds * (1 - 0.45 * up), alpha * (1 - 0.6 * up));
    const ck = `${key}~c`;
    if (lift < 6) this.shadow(ck, x, ground - 1, w * ds * 0.55, alpha * 0.85);
    else { const c = this.shadows.get(ck); if (c) c.setVisible(false); }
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
    // 화면 위치는 viewCam (update 에서 따라감, 숨은 방이면 0)
    const camPx = this.viewCam / P;
    const sx = (x: number) => x / P - camPx;
    const sy = (y: number) => FLOOR_TOP + y / P;
    const thief = s.players.some((p) => p.cls === 'thief' && p.mode !== 'gone');

    // 숨은 방 그림은 방 밖에서는 쓰지 않는다 (다른 배경을 부를 때 텍스처가 지워지므로 그림 객체도 없앤다)
    if (!this.roomView) { this.roomAsked = false; const rb = this.sprites.get('roomBg'); if (rb) { rb.destroy(); this.sprites.delete('roomBg'); } }
    if (this.roomView) {
      this.drawRoomBack(tick);
      this.amb.clear(); this.dust.clear();
      for (const d of s.drops) if (d.room === 1) this.drawDrop(d, run, sx, sy, tick);
      for (const h of s.players) if (h.where === 'room' && h.mode !== 'gone') this.drawHero(h, s, run, sx, sy, tick);
    } else {
      this.drawBg(s, camPx);
      this.drawAmbience(s, camPx, tick);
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
    this.drawBanner();
    // 안 쓰인 것 치우기
    for (const [k, o] of this.sprites) if (!this.seen.has(k)) { o.destroy(); this.sprites.delete(k); }
    for (const [k, o] of this.shadows) if (!this.seen.has(`sh:${k}`)) { o.destroy(); this.shadows.delete(k); }
    for (const [k, o] of this.labels) if (!this.seen.has(`lb:${k}`)) { o.destroy(); this.labels.delete(k); }
  }

  /** 화면 가운데 큰 글자 (보스 등장 · 다음 보스 · 보스가 화남 · 엔딩) */
  private banner(text: string, color = '#ffffff', sub = '', ms = 2000) {
    this.bannerText = text; this.bannerSub = sub; this.bannerColor = color;
    this.bannerFrom = this.time.now; this.bannerUntil = this.time.now + ms;
  }
  private drawBanner() {
    const now = this.time.now;
    if (now >= this.bannerUntil || !this.bannerText) return;
    const k = (now - this.bannerFrom) / Math.max(1, this.bannerUntil - this.bannerFrom);
    const a = k < 0.12 ? k / 0.12 : k > 0.8 ? (1 - k) / 0.2 : 1;
    const g = this.overlay;
    // 글자 뒤 띠 (양쪽으로 펼쳐짐)
    const w = W * Math.min(1, k * 6);
    g.fillStyle(0x140a28, 0.55 * a); g.fillRect(W / 2 - w / 2, 176, w, this.bannerSub ? 86 : 62);
    g.fillStyle(0xffffff, 0.5 * a); g.fillRect(W / 2 - w / 2, 174, w, 3); g.fillRect(W / 2 - w / 2, this.bannerSub ? 261 : 237, w, 3);
    this.label('banner', W / 2 + (1 - Math.min(1, k * 8)) * 120, 206, this.bannerText, this.bannerColor, 40, a, D_FX + 5);
    if (this.bannerSub) this.label('bannerSub', W / 2 - (1 - Math.min(1, k * 8)) * 120, 244, this.bannerSub, '#ffffff', 20, a, D_FX + 5);
  }

  /** 층 넘어가기 · 보스방 문: 화면이 어두워졌다 밝아짐 */
  private drawTransition(s: GameState) {
    let want = 0, text = '';
    if (s.phase === 'stairs') { want = Math.sin(Math.PI * Math.min(1, s.phaseT / GIMMICK.stairsLen)); text = chapterOf(s).sections[s.section]?.exit === 'stairsDown' ? '⬇ 아래층으로' : '⬆ 위층으로'; }
    else if (s.phase === 'door') { want = Math.min(1, s.phaseT / 40); text = chapterOf(s).sections[chapterOf(s).sections.length - 1]?.exit ? '⬆ 큰 계단 위로…' : '보스의 방'; }
    this.transA = want > this.transA ? want : Math.max(want, this.transA - 0.05);
    this.trans.setAlpha(this.transA);
    if (text) this.transText.setText(text);
    // 밝아지는 동안에는 글자를 거둔다 (보스 이름 띠와 겹치던 것)
    this.transText.setAlpha(want > 0 && this.transA > 0.5 ? (this.transA - 0.5) * 2 : 0);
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
      case 'shoot': {
        // 쏘는 틱(at)에 맞춰 칸을 넘긴다: 엘프 = 꺼냄 → 당김 → (at) 놓음, 도적 = 치켜듦 → (at) 던짐 → 거둠
        const sp = c.special; name = 'special';
        if (sp.kind !== 'shot') prog = 0;
        else if (h.cls === 'elf') prog = t < sp.at - 8 ? 0 : t < sp.at ? 0.34 : 0.67;
        else if (h.cls === 'thief') prog = t < sp.at ? 0 : t < sp.at + 14 ? 0.34 : 0.67;
        else prog = Math.min(0.99, t / sp.len);
        break;
      }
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
    o.setScale(depthScale(ground));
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
    o.setTint(depthShade(tint, ground));
    this.bodyShadow(key, x, ground, 56, p.z / P, h.mode === 'play' ? 1 : 0.5);
    if (this.curDark >= 30 && h.mode === 'play' && !this.roomView) {
      // 어두운 곳: 사람 둘레가 은은하게 밝다
      const lg = this.sprite(`lg${h.idx}`, 'glow');
      lg.setPosition(x, y - 56).setScale(5.2 + 0.2 * Math.sin(tick / 14), 3.6).setTint(0xffe2a0).setAlpha(0.1 + this.curDark / 600).setBlendMode(Phaser.BlendModes.ADD).setDepth(D_STAGE + 1);
    }
    if (h.act === 'tele' && h.actT === 1) this.fx.burst(x, y - 70, [0xb388ff, 0xffffff], 14, 4, 6);
    if (h.act === 'tele' && h.actT === 7) this.fx.burst(x, y - 70, [0xb388ff, 0xffffff], 14, 4, 6);
    if ((h.act === 'dash' || h.act === 'slide') && Math.floor(tick) % 4 === 0) this.fx.dust(x - h.dir * 20, ground);
    // 내려찍기: 떨어지는 동안 머리 위로 빛 꼬리, 땅에 닿는 순간 충격파 (반지름 = 판정 범위) · 흙먼지 · 돌 조각 · 화면 흔들림
    const dn = CLASSES[h.cls].downAtk;
    const dcol = h.named === 2 || h.holy > 0 ? 0xffe066 : h.named === 1 ? 0xc04dff : h.cls === 'mage' ? 0xd6aaff : 0xfff3c0;
    if (h.act === 'downAtk') {
      const ov = this.overlay;
      for (let i = 0; i < 3; i++) { const w = 26 - i * 8; ov.fillStyle(i === 2 ? 0xffffff : dcol, 0.22 + i * 0.2); ov.fillTriangle(x - w, y - 60, x + w, y - 60, x, y - 190 - i * 14); }
      ov.lineStyle(5, 0xffffff, 0.85); ov.beginPath(); ov.arc(x, y - 6, 34, 0.25, Math.PI - 0.25); ov.strokePath();
    }
    if (h.act === 'land' && this.landAt.get(h.idx) !== s.tick - h.actT) {
      this.landAt.set(h.idx, s.tick - h.actT);
      const R = dn.radius;
      this.fx.ring(x, ground, 16, R, 0xffffff, 16, 12, 0.34);
      this.fx.ring(x, ground, 8, R * 1.25, dcol, 24, 7, 0.34);
      this.fx.impact(x, ground - 14, h.dir, dcol, true);
      this.fx.burst(x, ground - 10, [dcol, 0xffffff], 16, 7, 7, 3);
      this.fx.shards(x, ground - 6, [0x8a7458, 0xb89c74, 0x5c4a36], 14, 6, 9, 0.3, R);
      for (let i = -2; i <= 2; i++) this.fx.dust(x + i * R * 0.4, ground + (Math.abs(i) % 2) * 6, 3);
      this.fx.flash(0.14);
      this.cameras.main.shake(170, 0.009);
      this.opts?.sfx('tankBoom', { volume: 0.45, rate: 1.25 });
      if (this.opts?.hitstop) this.stopMs = Math.max(this.stopMs, 60);
    }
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
    // 두꺼운 궤적: 넓은 기운 → 색 띠 → 흰 날 (안쪽으로 갈수록 좁고 밝게)
    const lo = Math.min(a0, a1), hi = Math.max(a0, a1);
    g.lineStyle(big ? 40 : 30, color, 0.2 * (1 - k));
    g.beginPath(); g.arc(cx, cy, r * 0.93, lo, hi); g.strokePath();
    g.lineStyle(big ? 24 : 18, color, 0.5 * (1 - k));
    g.beginPath(); g.arc(cx, cy, r * 0.97, lo, hi); g.strokePath();
    g.lineStyle(big ? 11 : 8, 0xffffff, 0.95 * (1 - k));
    g.beginPath(); g.arc(cx, cy, r, lo, hi); g.strokePath();
    // 성스러운 무기: 콤보 마지막 타에 빛 칼날이 앞으로
    if (h.named === 2 && big && dt >= 0 && dt < 6) { g.fillStyle(0xfff0a0, 0.7 * (1 - dt / 6)); g.fillEllipse(cx + h.dir * (r + 20 + dt * 8), cy + 10, 60, 14); }
  }

  // ---------------- 요괴 ----------------

  /**
   * 동작 시트의 칸 고르기 (요괴 · 보스): 엔진 상태 → 칸 번호 + 남겨 둔 코드 연출 (떨림 · 사라짐 · 날아가는 기울기).
   * 보스 기술 칸은 시트 JSON 의 moves (엔진 기술 이름 → 칸 이름) 를 따르고, 예고 동안은 ready (없으면 그 기술 칸), 빈틈 처음 0.35초는 방금 쓴 칸.
   */
  private foeFrame(e: Enemy, s: GameState, sh: FoeSheet, boss: BossDef | undefined, tick: number, t: number, pc: (v: number) => number) {
    const d = ENEMIES[e.kind];
    // 변종은 빌린 시트의 칸 이름을 쓴다 (돌진 도깨비 = 졸개 …)
    const ak = artOf(e.kind);
    const has = (n: string | undefined): n is string => !!n && !!sh.cells[n]?.length;
    const first = (...names: (string | undefined)[]) => names.find(has) ?? 'idle';
    const m = sh.moves;
    // 움직였나 (걷기 칸): 틱마다 자리를 견준다
    let at = this.foeAt.get(e.id);
    if (!at) { at = { x: e.x, y: e.y, tick: s.tick, moved: -99 }; this.foeAt.set(e.id, at); }
    if (at.tick !== s.tick) { if (at.x !== e.x || at.y !== e.y) at.moved = s.tick; at.x = e.x; at.y = e.y; at.tick = s.tick; }
    const moving = s.tick - at.moved < 6;
    let cell = 'idle', idx = -1, period = 8;
    let dx = 0, dy = 0, rot = 0, sxk = 1, alpha = 1;
    const hold = (name: string, i = 0) => { cell = name; idx = i; };
    const loop = (name: string, per: number) => { cell = name; idx = -1; period = per; };
    const stand = () => {
      if (ak === 'winged') loop(first('fly', 'walk'), 6);
      else if (ak === 'wisp') { if (moving && has('move')) hold('move'); else loop(first('walk', 'idle'), 9); }
      else if (moving) loop(first('walk', 'idle'), boss ? 10 : 7);
      else loop('idle', 32);
      if (!boss && has('guard') && e.blockT > 0 && s.tick - e.blockT < 14) hold('guard');
    };
    const atkName = ak === 'caster' ? first('cast', 'attack') : ak === 'thrower' ? first('throw', 'attack') : first('attack', 'ready');
    const atkLen = sh.cells[atkName]?.length ?? 1;
    // 보스: 기술 → 칸 이름
    const warnOf = (move: string) => first(m[`${move}Warn`], 'ready', m[move], move);
    const cellOf = (move: string) => first(m[move], move, 'attack', 'ready');
    const cast = first(m.summon, 'cast', 'roar', 'ready');
    const after = (name: string) => { this.afterCell.set(e.id, name); };
    switch (e.st) {
      case 'sleep': hold(first('sleep', 'idle')); break;
      case 'enter': case 'idle': case 'chase': case 'flee':
        stand();
        if (ak === 'statueFoe' && has('wake') && s.tick - (this.wakeAt.get(e.id) ?? -999) < 26) { hold('wake'); dx = Math.sin(tick * 2.2) * 2; }
        break;
      case 'turn': stand(); break;
      case 'held': hold('idle'); break;
      case 'wind': {
        const q = Math.min(1, t / Math.max(1, d.atk.wind));
        if (q < 0.8) { hold(first('ready', atkName)); dx = -e.dir * 4 * q; } else { hold(atkName, 0); dx = e.dir * 8; }
        break;
      }
      case 'recover': if (t < 14) { hold(atkName, atkLen - 1); dx = e.dir * 6 * Math.max(0, 1 - t / 14); } else stand(); break;
      case 'gwind': hold(first('grab', 'ready')); dx = -e.dir * 3; break;
      case 'rush': loop(first('rush', 'walk', 'attack'), 5); dx = Math.sin(tick * 2.4) * 2; rot = e.dir * 0.12; break;
      case 'grab': hold(first('grab', 'attack')); dx = Math.sin(tick) * 2; break;
      case 'swoop': hold(first('dive', 'attack')); break;
      case 'rise': loop(first('fly', 'walk'), 5); break;
      case 'tele': hold(!boss && has('vanish') ? 'vanish' : first('ready', 'idle')); alpha = t < 10 ? 1 - t / 10 : Math.min(1, (t - 10) / 10); sxk = 0.6 + 0.4 * alpha; break;
      case 'hurt': hold(first('hit', 'idle')); dx = Math.sin(tick * 2) * 3; break;
      case 'air': hold(first('hit', 'idle')); rot = -e.dir * Math.min(0.7, t / 16); break;
      case 'down': hold(first('down', 'hit')); if (boss) dx = Math.sin(tick * 2) * 2; break;
      case 'getup':
        if (t < COMBAT.enemyGetup * 0.55) hold(first('down', 'hit'));
        else if (e.hp <= 0 && has('rise')) hold('rise');
        else hold(first('ready', 'idle'));
        break;
      case 'dying':
        hold(ak === 'slime' && has('split') && e.maxHp * 2 >= d.hp && t < 14 ? 'split' : first('down', 'hit'));
        alpha = Math.max(0, 1 - t / (boss ? 120 : 40));
        if (Math.floor(tick / 3) % 2) alpha *= 0.5;
        if (boss) dx = Math.sin(tick * 1.3) * 6;
        break;
      // ---- 보스 ----
      case 'bStag': case 'bDizzy': hold(first('hit', 'idle')); dx = Math.sin(tick * 2) * 5; break;
      case 'bWarn': hold(warnOf('charge')); dx = Math.sin(tick * 1.5) * 3; after(cellOf('charge')); break;
      case 'bCharge': loop(cellOf('charge'), 6); after(cellOf('charge')); break;
      case 'bUp': hold(first(m.slamWarn, 'jump', 'ready', m.slam)); after(cellOf('slam')); break;
      case 'bAir': {
        const warn = boss ? pc(boss.slam.warn) : 60;
        hold(e.t >= warn - 8 || AIR_SLAM.has(e.kind) ? cellOf('slam') : first(m.slamWarn, 'jump', 'ready', m.slam));
        after(cellOf('slam'));
        break;
      }
      case 'bThrow': hold(boss && e.t < pc(boss.throw.wind) - 4 ? first('ready', m.throw) : cellOf('throw')); after(cellOf('throw')); break;
      case 'bStomp': {
        const hit = first(m.slam, 'attack', m.stomp, 'stomp');
        if (boss && e.t < pc(boss.stomp.warn) - 4) { hold(first(m.stomp === 'attack' ? 'ready' : m.stomp, 'stomp', 'ready')); if (e.t < 46) dy = -Math.max(0, Math.sin((e.t / 46) * Math.PI)) * 30; } else hold(hit);
        after(hit);
        break;
      }
      case 'bSummon': hold(cast); dx = Math.sin(tick * 1.5) * 2; break;
      case 'bGap': if (t < 22 && has(this.afterCell.get(e.id))) hold(this.afterCell.get(e.id)!, -2); else stand(); break;
      case 'bVolley': {
        const c = first(m.volley, 'cast', 'throw', 'attack');
        const wind = boss ? pc(boss.volley?.wind ?? 30) : 30;
        if (e.t < wind) hold(c === 'cast' || c === 'roar' ? c : first('ready', c)); else { hold(c, -2); dx = e.dir * 6; }
        after(c);
        break;
      }
      case 'bBolt': { const c = first(m.bolt, 'cast', 'ready'); hold(c); if (boss && e.t < pc(boss.bolt?.warn ?? 60)) dx = Math.sin(tick * 1.5) * 2; after(c); break; }
      case 'bRain': { const c = first(m.bolt, 'cast', 'roar', 'ready'); hold(c); if (boss && e.t < pc(boss.rain?.warn ?? 60)) dy = -Math.abs(Math.sin(tick / 4)) * 8; after(c); break; }
      case 'bWall': {
        const c = first(m.volley, 'cast', 'throw', 'attack');
        if (boss && e.t < pc(boss.wall?.wind ?? 40)) { hold(first('ready', c)); dx = -e.dir * 6 * Math.min(1, t / 30); } else { hold(c, -2); dx = e.dir * 10; }
        after(c);
        break;
      }
      case 'bBreath': {
        const c = first(m.breath, 'breath', 'attack');
        if (boss && e.t < pc(boss.breath?.warn ?? 55)) { hold(first('ready', c)); dx = -e.dir * 8 * Math.min(1, t / 30); } else { hold(c); dx = e.dir * 8 + Math.sin(tick * 2) * 2; }
        after(c);
        break;
      }
      case 'bGust': {
        const c = first(m.gust, 'gust', 'cast');
        if (boss && e.t < pc(boss.gust?.warn ?? 45)) hold(first(m.gustWarn, 'ready', c)); else { hold(c); dx = Math.sin(tick) * 3; }
        after(c);
        break;
      }
      case 'bSweep': {
        const c = first(m.sweep, 'sweep', 'attack');
        if (boss && e.t < pc(boss.sweep?.warn ?? 45)) { hold(first('ready', c)); dx = -e.dir * 6 * Math.min(1, t / 30); } else hold(c);
        after(c);
        break;
      }
      case 'bBlink': {
        const out = boss?.blink?.out ?? 30;
        const hit = first(m.blinkHit, 'slash', 'attack');
        if (e.aimX === 1) { hold(first(m.blink, 'vanish', 'hit')); alpha = Math.max(0, 1 - t / 10); }
        else if (e.t < out + pc(boss?.blink?.wind ?? 26)) { hold(first(BLINK_WARN[e.kind], 'ready', 'idle')); alpha = Math.min(1, (t - out) / 6); }
        else { hold(hit); dx = e.dir * 18; }
        after(hit);
        break;
      }
      default: stand();
    }
    const list = sh.cells[cell] ?? sh.cells.idle ?? [0];
    const i = idx === -1 ? Math.floor(tick / period + e.id) % list.length : idx === -2 ? list.length - 1 : Math.min(list.length - 1, idx);
    return { frame: list[i] ?? 0, dx, dy, rot, sxk, alpha };
  }

  private drawEnemy(e: Enemy, s: GameState, run: Run, sx: (x: number) => number, sy: (y: number) => number, tick: number) {
    const key = `e${e.id}`;
    const look = ENEMY_LOOK[e.kind];
    const d = ENEMIES[e.kind];
    const boss = BOSSES[e.kind];
    const p = run.lerp(key, e.x, e.y, e.z);
    const x = sx(p.x), ground = sy(p.y);
    const pc = (v: number) => { const pace = boss ? bossPhase(e, boss).ph.pacePct : 0; return pace ? Math.floor((v * pace) / 100) : v; };
    const piece = e.kind === 'slime' && e.maxHp * 2 < d.hp;
    const t = e.t + run.alpha;
    let y = ground - p.z / P;
    let alpha = 1;
    let o: Phaser.GameObjects.Sprite;
    // 변종: 제 시트가 있으면 그것 (물들이지 않음), 없으면 빌린 시트 + 색
    const ak = sheetOf(e.kind);
    const sheet = this.textures.exists(foeKey(ak)) ? FOE_SHEETS[ak] : undefined;
    let tint = ak === e.kind ? 0xffffff : look.tint ?? 0xffffff;
    if (sheet) {
      // 동작 시트 (왼쪽을 봄): 발 기준선 = foot, 몸 가운데 = cx
      const f = this.foeFrame(e, s, sheet, boss, tick, t, pc);
      o = this.sprite(key, foeKey(ak), true) as Phaser.GameObjects.Sprite;
      if (o.texture.key !== foeKey(ak)) o.setTexture(foeKey(ak), f.frame); else o.setFrame(f.frame);
      const k = (look.height * (piece ? 0.6 : 1)) / sheet.h;
      alpha = f.alpha;
      if (ak === 'wisp') y += Math.sin(tick / 6 + e.id) * 5;
      if (ak === 'winged' && (e.st === 'chase' || e.st === 'idle' || e.st === 'enter')) y += Math.sin(tick / 7 + e.id) * 6;
      y += f.dy;
      // 돌아서는 중에는 처음부터 새 방향을 본다 (영웅처럼 바로 뒤집기 — 엔진은 끝에서 방향을 바꾼다)
      const flip = faceOf(e) > 0;
      o.setFlipX(flip).setOrigin(flip ? 1 - sheet.cx / sheet.fw : sheet.cx / sheet.fw, sheet.foot / sheet.fh)
        .setScale(k * f.sxk, k).setRotation(f.rot).setPosition(x + f.dx, y).setAlpha(alpha).setDepth(D_WORLD + ground).setBlendMode(Phaser.BlendModes.NORMAL);
    } else {
      // 시트가 없다 (불러오는 중 · 못 불러옴): 옛 그림 한 장 + 코드 연출. 보스 시트는 장마다 불러오므로 여기서 한 번 더 청한다
      if (!this.asked.has(ak)) { this.asked.add(ak); loadFoeSheet(this, ak, () => {}); }
      const r = this.poseOld(e, s, key, look, boss, piece, x, y, ground, tick, t, pc);
      o = r.o; alpha = r.alpha; y = r.y;
      tint = look.oldTint ?? look.tint ?? 0xffffff;
      if (e.kind === 'statueFoe' && e.st === 'sleep') tint = 0x8c8c8c;
    }
    if (e.st === 'held') tint = 0xb8e4ff;
    else if (e.weak > 0) tint = 0xc8ffb0;
    if (boss && boss.phases.some((ph) => ph.armorFront) && e.hp * 100 <= e.maxHp * (boss.phases.find((ph) => ph.armorFront)?.fromPct ?? 0)) tint = 0xb8b0a8;
    // 입체감: 깊이만큼 크기 · 서 있을 때 숨쉬기 (발 기준이라 발은 그대로)
    {
      const ds = depthScale(ground);
      const calm = e.st === 'idle' || e.st === 'chase' || e.st === 'turn' || e.st === 'enter';
      const br = calm && !boss ? Math.sin(tick / 16 + e.id * 1.7) * 0.022 : 0;
      o.setScale(o.scaleX * ds * (1 - br * 0.5), o.scaleY * ds * (1 + br));
    }
    const sinceHit = e.hitT >= 0 ? s.tick - e.hitT : 99;
    if (sinceHit < 6) tint = 0xff9090;
    tint = depthShade(tint, ground);
    // 맞은 순간: 하얗게 번쩍 → 붉게, 몸이 맞은 쪽으로 밀렸다 돌아오고 살짝 찌그러진다 (시트 · 옛 그림 모두 자리 · 크기를 정한 뒤에 얹는다)
    if (sinceHit < 2) o.setTintFill(0xffffff); else o.setTint(tint);
    const pu = this.punch.get(e.id);
    if (pu && e.st === 'dying') this.punch.delete(e.id);
    else if (pu) {
      const q = (s.tick - pu.t + run.alpha) / (pu.big ? 12 : 9);
      if (q >= 1 || q < 0) this.punch.delete(e.id);
      else {
        const w = (1 - q) * (1 - q), amp = (boss ? 0.5 : 1) * (pu.big ? 16 : 10);
        o.setPosition(o.x + pu.dir * amp * w + Math.sin(q * 28) * 3 * w, o.y);
        o.setScale(o.scaleX * (1 - 0.14 * w), o.scaleY * (1 + 0.1 * w));
      }
    }
    const shadowAlpha = e.st === 'bAir' ? Math.min(1, 0.4 + t / 60) : e.st === 'bBlink' ? 0.25 + 0.75 * alpha : d.ghost ? 0.6 : 1;
    this.bodyShadow(key, x, ground, d.bw * 2.6 * (piece ? 0.6 : 1), e.st === 'bAir' ? 0 : p.z / P, shadowAlpha);
    const top = y - look.height * (piece ? 0.6 : 1);
    const g = this.overlay;
    if (boss) this.drawBossBody(e, boss, look, x, y, ground, top, tick, pc);
    if (!sheet) {
      // 옛 그림에는 깃발 · 보랏빛 기운이 없어 코드로 얹는다 (시트에는 대장 · 그림자 무사 제 그림이 있다)
      if (e.kind === 'captain' && e.st !== 'dying') {
        const fx0 = x - e.dir * 30;
        g.lineStyle(4, 0x5a3a22, 1); g.lineBetween(fx0, y - 40, fx0, top - 34);
        g.fillStyle(0xff4d4d, 1); g.fillTriangle(fx0, top - 34, fx0, top - 6, fx0 - e.dir * 38 + Math.sin(tick / 4) * 4, top - 20);
      }
      if (e.kind === 'shadow' && e.st !== 'dying') {
        g.lineStyle(3, 0xb388ff, 0.5 + 0.3 * Math.sin(tick / 5)); g.strokeEllipse(x, ground, d.bw * 3.2, 22);
        if (Math.floor(tick) % 6 === 0) this.fx.burst(x + (Math.random() - 0.5) * 40, y - Math.random() * 120, [0x8a5ad6, 0x2a1a40], 1, 1, 7, 1);
      }
    }
    // 멈춤 (붙잡기 · 얼음 · 언데드 없애기)
    if (e.st === 'held') {
      // 요괴보다 크게 감싸는 고리 세 줄 (그림 키 기준 — 2026-12-04 사용자: 원이 몹보다 작음) + 발밑 고리, 살짝 숨쉬듯
      const rh = look.height * (piece ? 0.6 : 1) * depthScale(ground);
      const w = Math.max(d.bw * 3.2, rh * 0.95) * (1 + 0.04 * Math.sin(tick / 6));
      const pulse = 0.65 + 0.25 * Math.sin(tick / 5);
      g.lineStyle(6, 0x7fe0ff, 0.35 * pulse);
      for (const k of [0.2, 0.5, 0.8]) g.strokeEllipse(x, y - rh * k, w * (k === 0.5 ? 1.08 : 1), 26);
      g.lineStyle(3, 0xe8f8ff, 0.9 * pulse);
      for (const k of [0.2, 0.5, 0.8]) g.strokeEllipse(x, y - rh * k, w * (k === 0.5 ? 1.08 : 1), 26);
      g.lineStyle(3, 0xbff2ff, 0.7); g.strokeEllipse(x, ground, w * 1.1, 30);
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

  /** 옛 그림 (한 장 + 맞는 그림 + 448 공격 두 칸) 으로 그리기 — 시트를 못 불러왔을 때만. 걷기 · 공격은 코드 연출 (흔들기 · 늘이기 · 기울이기) */
  private poseOld(e: Enemy, _s: GameState, key: string, look: (typeof ENEMY_LOOK)[keyof typeof ENEMY_LOOK], boss: BossDef | undefined, piece: boolean, x: number, y0: number, ground: number, tick: number, t: number, pc: (v: number) => number) {
    const d = ENEMIES[e.kind];
    let y = y0;
    let tex = this.textures.exists(look.key) ? look.key : fallbackKey(e.kind);
    const real = tex === look.key;
    let frame: number | undefined;
    const hurtLook = e.st === 'hurt' || e.st === 'air' || e.st === 'down' || e.st === 'dying' || e.st === 'bStag';
    if (real && hurtLook && look.hit && this.textures.exists(look.hit)) tex = look.hit;
    // 보스 기술: 예고 (준비 칸) → 터지는 순간부터 (공격 칸)
    let act = 0; // 1 = 준비, 2 = 공격
    if (boss) {
      if (e.st === 'bWarn' || e.st === 'bUp' || e.st === 'bSummon' || (e.st === 'bThrow' && e.t < pc(boss.throw.wind) - 4) || (e.st === 'bStomp' && e.t < pc(boss.stomp.warn) - 4)) act = 1;
      else if (e.st === 'bCharge' || (e.st === 'bGap' && e.t < 20) || e.st === 'bThrow' || e.st === 'bStomp') act = 2;
      else if (e.st === 'bVolley') act = e.t < pc(boss.volley?.wind ?? 30) ? 1 : 2;
      else if (e.st === 'bBolt') act = e.t < pc(boss.bolt?.warn ?? 60) ? 1 : 2;
      else if (e.st === 'bBreath') act = e.t < pc(boss.breath?.warn ?? 55) ? 1 : 2;
      else if (e.st === 'bGust') act = e.t < pc(boss.gust?.warn ?? 45) ? 1 : 2;
      else if (e.st === 'bSweep') act = e.t < pc(boss.sweep?.warn ?? 45) ? 1 : 2;
      else if (e.st === 'bBlink') act = e.aimX === 1 ? 0 : e.t < (boss.blink?.out ?? 30) + pc(boss.blink?.wind ?? 26) ? 1 : 2;
    }
    if (real && act && look.atk && this.textures.exists(look.atk)) { tex = look.atk; frame = act - 1; }
    const o = this.sprite(key, tex, true) as Phaser.GameObjects.Sprite;
    if (o.texture.key !== tex) o.setTexture(tex, frame);
    else if (frame !== undefined) o.setFrame(frame);
    const fit = ART_FIT[tex] ?? { fill: 0.9, foot: 0.95 };
    const fh = frame !== undefined ? 448 : o.height || 128;
    const k = (look.height * (piece ? 0.6 : 1)) / (fh * fit.fill);
    let rot = 0, sxk = 1, syk = 1, alpha = 1, dx = 0;
    switch (e.st) {
      case 'enter': case 'idle': case 'chase':
        if (!d.ghost) y += -Math.abs(Math.sin(tick / 5 + e.id)) * 4;
        syk = 1 + Math.sin(tick / 5 + e.id) * 0.03;
        break;
      case 'turn': break;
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
      case 'bVolley': if (act === 1) { rot = -e.dir * 0.12 * Math.min(1, t / 20); syk = 1 + 0.05 * Math.sin(tick / 2); } else { dx = e.dir * 12; rot = e.dir * 0.08; } break;
      case 'bBolt': if (act === 1) { y -= 10 + Math.sin(tick / 3) * 6; syk = 1.06; } else { syk = 0.94; sxk = 1.06; } break;
      case 'bBreath': if (act === 1) { rot = -e.dir * 0.16 * Math.min(1, t / 30); sxk = 1.05; dx = -e.dir * 10; } else { rot = e.dir * 0.1; dx = e.dir * 14 + Math.sin(tick * 2) * 2; } break;
      case 'bGust': if (act === 1) { sxk = 1 + 0.06 * Math.sin(tick / 2); syk = 1.05; } else { rot = e.dir * 0.06 + Math.sin(tick / 2) * 0.05; dx = Math.sin(tick) * 3; } break;
      case 'bSweep': if (act === 1) { rot = -e.dir * 0.3 * Math.min(1, t / 30); syk = 0.94; } else { sxk = Math.cos(Math.min(1, (t - pc(boss?.sweep?.warn ?? 45)) / 12) * Math.PI * 2); rot = e.dir * 0.2; } break;
      case 'bBlink': {
        const out = boss?.blink?.out ?? 30;
        if (e.aimX === 1) { alpha = Math.max(0, 1 - t / 8); sxk = 0.4 + 0.6 * alpha; syk = 1 + (1 - alpha) * 0.3; }
        else { const q = Math.min(1, (t - out) / 6); alpha = q; sxk = 0.5 + 0.5 * q; if (act === 1) rot = -e.dir * 0.2; else { rot = e.dir * 0.25; dx = e.dir * 24; } }
        break;
      }
      default: break;
    }
    // 공격 그림이 없는 보스: 준비는 움츠리고 공격은 앞으로 쏠림
    if (boss && act && frame === undefined && e.st !== 'bBlink') { if (act === 1) { syk *= 0.94; sxk *= 1.05; rot += -e.dir * 0.08; } else { rot += e.dir * 0.12; dx += e.dir * 10; } }
    if (e.kind === 'wisp') { y += Math.sin(tick / 6 + e.id) * 6; alpha *= 0.9; }
    if (e.kind === 'winged' && (e.st === 'chase' || e.st === 'idle' || e.st === 'enter')) y += Math.sin(tick / 7 + e.id) * 8;
    const flip = e.dir !== (frame !== undefined && look.atkFaces ? look.atkFaces[frame] : look.faces);
    o.setFlipX(real ? flip : faceOf(e) < 0).setOrigin(0.5, fit.foot).setScale(k * sxk, k * syk).setRotation(rot).setPosition(x + dx, y).setAlpha(alpha).setDepth(D_WORLD + ground);
    o.setBlendMode(real && e.kind === 'wisp' ? Phaser.BlendModes.ADD : Phaser.BlendModes.NORMAL);
    return { o, alpha, y };
  }

  /** 보스 몸 둘레: 그림자 기운 · 사라질 때 연기 · 등 뒤 베기 · 쓰러질 때 연쇄 폭발 · 기 모으기 */
  private drawBossBody(e: Enemy, b: BossDef, look: (typeof ENEMY_LOOK)[keyof typeof ENEMY_LOOK], x: number, y: number, ground: number, top: number, tick: number, pc: (v: number) => number) {
    const g = this.overlay;
    const ft = Math.floor(tick);
    const hh = y - top;
    if (look.aura && e.st !== 'dying' && !(e.st === 'bBlink' && e.aimX === 1)) {
      // 그림자 보스: 발밑 보랏빛 고리 + 피어오르는 어둠
      g.lineStyle(4, look.aura, 0.45 + 0.25 * Math.sin(tick / 6)); g.strokeEllipse(x, ground, 220, 46);
      g.lineStyle(2, 0xffffff, 0.25); g.strokeEllipse(x, ground, 170 + 20 * Math.sin(tick / 9), 34);
      if (ft % 3 === 0) this.fx.burst(x + (Math.random() - 0.5) * 180, y - Math.random() * hh, [look.aura, 0x2a1a40, 0x5a3a8a], 1, 1.4, 11, 1.6);
    }
    if (e.st === 'dying') {
      // 쓰러짐: 몸 여기저기서 터지다가 마지막에 크게
      if (ft % 7 === 0 && e.t < 104) {
        const px = x + (Math.random() - 0.5) * 170, py = y - Math.random() * hh;
        this.fx.burst(px, py, [0xffffff, 0xffe066, look.color], 16, 6, 9);
        this.fx.ring(px, py, 6, 60, 0xffe066, 16, 6, 1);
      }
      if (e.t === 105) { this.fx.flash(0.9); this.fx.ring(x, y - hh / 2, 30, 420, 0xffffff, 36, 16, 1); this.fx.burst(x, y - hh / 2, [0xffffff, 0xffe066, look.color], 70, 12, 12, 1); this.fx.shards(x, y - hh / 2, [look.color, 0xffffff], 30, 9, 12, 0.14); this.cameras.main.shake(380, 0.014); }
      return;
    }
    if (e.st === 'bBlink' && b.blink) {
      const at = b.blink.out + pc(b.blink.wind);
      if (e.aimX === 1) {
        if (e.t === 1) { this.fx.burst(x, y - hh / 2, [0x2a1a40, 0xb388ff, 0xffffff], 34, 6, 12, 1); this.fx.ring(x, ground, 10, 130, 0xb388ff, 20, 6); }
        if (ft % 4 === 0) this.fx.dust(x + (Math.random() - 0.5) * 80, ground - 10, 1);
      } else if (e.t < at) {
        // 나타나서 베기 준비: 앞쪽 붉은 부채꼴 + '!'
        const k = (e.t - b.blink.out) / Math.max(1, at - b.blink.out);
        const r = b.blink.reach + 60;
        g.fillStyle(0xff3030, 0.14 + 0.2 * k); g.fillEllipse(x + e.dir * r * 0.5, ground, r, 70);
        g.lineStyle(3, 0xff4d4d, 0.9); g.strokeEllipse(x + e.dir * r * 0.5, ground, r, 70);
        this.label(`bl${e.id}`, x, top - 14, '!', '#ff4d4d', 44, Math.floor(tick / 3) % 2 ? 1 : 0.6, D_FX);
      } else if (e.t <= at + 9) {
        const k = (e.t - at) / 9;
        const r = b.blink.reach * 0.75;
        const cx = x + e.dir * 40, cy = y - hh * 0.4;
        const a0 = e.dir > 0 ? -1.3 : Math.PI + 1.3, a1 = a0 + e.dir * 2.4 * Math.min(1, k * 1.8);
        g.lineStyle(22 * (1 - k), look.aura ?? 0xff8a4a, 0.5 * (1 - k)); g.beginPath(); g.arc(cx, cy, r, Math.min(a0, a1), Math.max(a0, a1)); g.strokePath();
        g.lineStyle(8 * (1 - k), 0xffffff, 1 - k); g.beginPath(); g.arc(cx, cy, r * 0.97, Math.min(a0, a1), Math.max(a0, a1)); g.strokePath();
      }
    }
    // 기 모으기: 탄 · 불길 · 번개 · 바람 예고 동안 입가 / 머리 위로 빛이 모인다
    const charge = (e.st === 'bVolley' && e.t < pc(b.volley?.wind ?? 30)) || (e.st === 'bBreath' && e.t < pc(b.breath?.warn ?? 55)) || (e.st === 'bBolt' && e.t < pc(b.bolt?.warn ?? 60)) || (e.st === 'bGust' && e.t < pc(b.gust?.warn ?? 45));
    if (charge) {
      const col = e.st === 'bBolt' ? 0xffe066 : e.st === 'bGust' ? 0xbfffe0 : e.st === 'bVolley' && b.volley?.kind === 'eice' ? 0xbff2ff : e.st === 'bVolley' && b.volley?.kind === 'rock' ? 0xc9b08a : 0xff8a3a;
      const cx = e.st === 'bBolt' ? x : x + e.dir * 70, cy = e.st === 'bBolt' ? top - 20 : y - hh * 0.55;
      const r = 14 + 14 * Math.min(1, e.t / 40) + 4 * Math.sin(tick / 2);
      g.fillStyle(col, 0.35); g.fillCircle(cx, cy, r * 1.7);
      g.fillStyle(0xffffff, 0.85); g.fillCircle(cx, cy, r * 0.6);
      if (ft % 2 === 0) { const a = Math.random() * Math.PI * 2; this.fx.streak(cx + Math.cos(a) * 90, cy + Math.sin(a) * 70, cx, cy, col, 0, 8, 3); }
    }
  }

  /** 보스 예고: 돌진 줄 · 내려찍기 그림자 · 바위 굴리기 줄 · 땅 울리기 (점프!) · 탄 줄 · 번개 자리 · 불길 줄 · 바람 · 휩쓸기 */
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
      const pace = bossPhase(e, b).ph.pacePct;
      const pc = (v: number) => (pace ? Math.floor((v * pace) / 100) : v);
      const x0 = sx(e.x), y0 = sy(e.y);
      const blinkOn = Math.floor(tick / 5) % 2 === 0;
      if (e.st === 'bVolley' && b.volley && e.t < pc(b.volley.wind)) {
        // 탄이 날아올 줄 (한꺼번에: 모든 줄 · 차례로: 가운데 줄부터 옅게)
        const v = b.volley;
        const col = v.kind === 'eice' ? 0x7fe0ff : v.kind === 'rock' ? 0xc9a070 : 0xff7a2a;
        const lanes = v.every === 0 ? Array.from({ length: v.n }, (_, i) => i - Math.floor((v.n - 1) / 2)) : [0, 1, -1, 2, -2].slice(0, Math.min(5, v.n));
        lanes.forEach((ln, i) => {
          const ly = Math.max(FLOOR_TOP + 6, Math.min(FLOOR_TOP + DEPTH_PX - 6, sy(e.aimY) + ln * v.spread));
          const a = (v.every === 0 ? 0.3 : 0.3 - i * 0.05) + 0.12 * Math.sin(tick / 3);
          g.fillStyle(col, Math.max(0.08, a)); g.fillRect(e.dir > 0 ? x0 : 0, ly - 13, e.dir > 0 ? W - x0 : x0, 26);
          g.fillStyle(0xffffff, 0.8);
          for (let q = 0; q < 4; q++) { const ax = x0 + e.dir * (80 + ((q * 190 + tick * 7) % 720)); if (ax > 0 && ax < W) g.fillTriangle(ax + e.dir * 12, ly, ax - e.dir * 6, ly - 8, ax - e.dir * 6, ly + 8); }
        });
        this.label('volleyWarn', W / 2, FLOOR_TOP - 50, v.every === 0 ? '⤴️ 점프로 넘어요!' : '줄을 바꿔 피해요!', '#ffe066', 28, blinkOn ? 1 : 0.6);
      }
      if (e.st === 'bBolt' && b.bolt && e.t < pc(b.bolt.warn)) {
        // 번개 자리: 그림자 원이 차오르고 가는 번개가 미리 튄다
        const k = e.t / Math.max(1, pc(b.bolt.warn));
        const r = b.bolt.radius;
        for (const q of boltSpots(s, e)) {
          const bx = sx(q.x), by = sy(q.y);
          g.fillStyle(0x1a1030, 0.3 + 0.3 * k); g.fillEllipse(bx, by, r * 2, r * 1.2);
          g.fillStyle(0xffe066, 0.25 + 0.3 * k); g.fillEllipse(bx, by, r * 2 * k, r * 1.2 * k);
          g.lineStyle(4, 0xffe066, 0.6 + 0.4 * Math.sin(tick / 2)); g.strokeEllipse(bx, by, r * 2, r * 1.2);
          g.lineStyle(2, 0xffffff, 0.5 * k); g.lineBetween(bx, 0, bx, by);
          if (Math.random() < 0.06 + 0.1 * k) this.fx.lightning(bx + (Math.random() - 0.5) * 30, by - 120 - Math.random() * 80, bx + (Math.random() - 0.5) * r, by, 0xffe066, 5, 2);
        }
        this.label('boltWarn', W / 2, FLOOR_TOP - 50, '⚡ 그림자에서 벗어나요!', '#ffe066', 28, blinkOn ? 1 : 0.6);
      }
      if (e.st === 'bRain' && b.rain && e.t < pc(b.rain.warn)) {
        // 떨어지는 자리 (규칙 19): 그림자 원이 차오르고, 끝 무렵 위에서 돌 · 불덩이 · 얼음 · 어둠 덩이가 내려온다
        const k = e.t / Math.max(1, pc(b.rain.warn));
        const r = b.rain.radius;
        const col = RAIN_COL[b.rain.look];
        let ri = 0;
        for (const q of rainSpots(s, e)) {
          const bx = sx(q.x), by = sy(q.y);
          g.fillStyle(0x10081c, 0.25 + 0.35 * k); g.fillEllipse(bx, by, r * 2, r * 1.1);
          g.lineStyle(4, col, 0.55 + 0.4 * Math.sin(tick / 2)); g.strokeEllipse(bx, by, r * 2, r * 1.1);
          g.fillStyle(col, 0.2 + 0.25 * k); g.fillEllipse(bx, by, r * 2 * k, r * 1.1 * k);
          if (k > 0.55) {
            const fy = by - (1 - (k - 0.55) / 0.45) * 460;
            if (this.textures.exists(RAIN_KEY)) {
              // 조각 그림 (바위 · 불덩이 · 고드름 · 그림자 조각): 아래 끝이 떨어지는 자리
              const o = this.sprite(`rain:${e.id}:${ri}`, RAIN_KEY, true) as Phaser.GameObjects.Sprite;
              o.setFrame(Math.max(0, RAIN_LOOKS.indexOf(b.rain.look))).setOrigin(0.5, RAIN_CELL.foot).setScale(Math.max(0.55, r / 80)).setPosition(bx, fy).setDepth(D_FX).setAlpha(1).setRotation(0).setTint(0xffffff).setFlipX(false);
              ri++;
              continue;
            }
            g.fillStyle(col, 0.95); dot(g, bx, fy - 18, 20); g.fillStyle(0xffffff, 0.7); dot(g, bx - 6, fy - 24, 7);
            g.lineStyle(6, col, 0.35); g.lineBetween(bx, fy - 60, bx, fy - 30);
          }
        }
        this.label('rainWarn', W / 2, FLOOR_TOP - 50, '그림자에서 벗어나요!', '#ffe066', 28, blinkOn ? 1 : 0.6);
      }
      if (e.st === 'bWall' && b.wall && e.t < pc(b.wall.wind)) {
        // 탄 벽 (규칙 19): 다섯 줄 가운데 빈 줄만 초록으로 — 그 줄로 가거나 점프
        const col = b.wall.kind === 'eice' ? 0x7fe0ff : b.wall.kind === 'rock' ? 0xc9a070 : 0xff7a2a;
        const x0 = sx(e.x);
        const bx = e.dir > 0 ? x0 : 0, bw = e.dir > 0 ? W - x0 : x0;
        const a = 0.24 + 0.12 * Math.sin(tick / 3);
        for (const ly of wallLanes(s, e)) { g.fillStyle(col, a); g.fillRect(bx, sy(ly) - 12, bw, 24); }
        const gy = sy(wallGap(s, e));
        g.fillStyle(0x6fe08a, 0.22 + 0.12 * Math.sin(tick / 2)); g.fillRect(bx, gy - 12, bw, 24);
        g.lineStyle(3, 0xbfffcf, 0.9); g.strokeRect(bx + 2, gy - 12, bw - 4, 24);
        this.label('wallWarn', W / 2, FLOOR_TOP - 50, '빈 줄로 가거나 ⤴️ 점프!', '#bfffcf', 28, blinkOn ? 1 : 0.6);
      }
      if (e.st === 'bBreath' && b.breath && e.t < pc(b.breath.warn)) {
        // 불길이 지나갈 줄 (보스 앞에서 화면 끝까지)
        const half = d.bd + 26;
        const a = 0.22 + 0.2 * Math.sin(tick / 3);
        const bx = e.dir > 0 ? x0 : 0, bw = e.dir > 0 ? W - x0 : x0;
        g.fillStyle(0xff3030, a); g.fillRect(bx, y0 - half, bw, half * 2);
        g.lineStyle(3, 0xff8a3a, 0.9); g.strokeRect(bx + 2, y0 - half, bw - 4, half * 2);
        g.fillStyle(0xffe066, 0.9);
        for (let q = 0; q < 5; q++) { const ax = x0 + e.dir * (60 + ((q * 170 + tick * 8) % 800)); if (ax > 0 && ax < W) g.fillTriangle(ax + e.dir * 18, y0, ax - e.dir * 8, y0 - 12, ax - e.dir * 8, y0 + 12); }
        this.label('breathWarn', W / 2, FLOOR_TOP - 50, '🔥 불길! 다른 줄로', '#ffb347', 28, blinkOn ? 1 : 0.6);
      }
      if (e.st === 'bGust' && b.gust) {
        const warn = pc(b.gust.warn);
        const gx = e.dir > 0 ? x0 : x0 - 400;
        if (e.t < warn) {
          g.fillStyle(0xbfffe0, 0.14 + 0.12 * Math.sin(tick / 3)); g.fillRect(gx, y0 - 46, 400, 92);
          g.lineStyle(3, 0xbfffe0, 0.8); g.strokeRect(gx, y0 - 46, 400, 92);
          this.label('gustWarn', W / 2, FLOOR_TOP - 50, '🌪️ 바람! 다른 줄로', '#d8ffe8', 28, blinkOn ? 1 : 0.6);
        } else if (e.t <= warn + b.gust.len) {
          // 회오리: 보스 앞에 도는 타원들 + 줄을 따라 흐르는 바람 줄
          const cx = x0 + e.dir * 150;
          for (let q = 0; q < 6; q++) {
            const kk = q / 6;
            const w = 60 + kk * 150 + 14 * Math.sin(tick / 3 + q);
            g.lineStyle(5 - kk * 2, q % 2 ? 0xffffff : 0xbfffe0, 0.75 - kk * 0.4);
            g.strokeEllipse(cx + Math.sin(tick / 4 + q * 1.3) * 22 * (1 + kk), y0 - kk * 230, w, 18 + kk * 16);
          }
          g.fillStyle(0xffffff, 0.55);
          for (let q = 0; q < 10; q++) { const ax = x0 + e.dir * ((q * 53 + tick * 16) % 400); const ay = y0 - 40 + ((q * 37) % 80); g.fillRect(Math.min(ax, ax + e.dir * 70), ay, 70, 3); }
          if (Math.floor(tick) % 2 === 0) this.fx.dust(cx + (Math.random() - 0.5) * 200, y0 + (Math.random() - 0.5) * 60, 1);
        }
      }
      if (e.st === 'bSweep' && b.sweep && e.t < pc(b.sweep.warn)) {
        // 휩쓸기: 둘레 둥근 예고 (점프로 피함)
        const k = e.t / Math.max(1, pc(b.sweep.warn));
        const r = b.sweep.radius;
        g.fillStyle(0xff3030, 0.12 + 0.14 * k); g.fillEllipse(x0, y0, r * 2, 150);
        g.lineStyle(4, 0xff4d4d, 0.7 + 0.3 * Math.sin(tick / 2)); g.strokeEllipse(x0, y0, r * 2, 150);
        g.lineStyle(3, 0xffe066, 0.9); g.beginPath(); g.arc(x0, y0, r * 0.9, tick / 3, tick / 3 + 1.6); g.strokePath();
        this.label('sweepWarn', W / 2, FLOOR_TOP - 50, '⤴️ 점프!', '#ffe066', 36, blinkOn ? 1 : 0.6);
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
    // 그림 고르기: 열린 문 · 봉인된 상자 (사슬 + 부적) · 봉인이 풀린 상자 (열려서 금빛) · 덫 상자 (붉은 자물쇠)
    const base = PROP_LOOK[pr.kind];
    let tex = base.key;
    if (pr.kind === 'gate' && pr.broken) tex = 'prop-gate-open';
    else if (pr.kind === 'chest' && pr.sealed && this.art('prop-chest-sealed')) tex = 'prop-chest-sealed';
    else if (pr.kind === 'chest' && pr.sealed === 0 && this.art('prop-chest-open')) tex = 'prop-chest-open';
    else if (pr.kind === 'chest' && pr.trap && this.art('prop-chest-trap')) tex = 'prop-chest-trap';
    const real = this.art(tex);
    // 코드 그림 (그림을 못 불러옴) 은 그 캔버스에 맞춘 옛 높이 · 발 자리로 (drawStatue 와 같이)
    const look = PROP_EXTRA[tex] && real ? PROP_EXTRA[tex] : !real && base.code ? base.code : base;
    const o = this.sprite(key, tex);
    const k = look.height / o.height;
    const shake = s.tick - pr.hitT < 8 ? Math.sin(tick * 2.5) * 3 : 0;
    const y = ground - pr.alt;
    o.setOrigin(0.5, look.foot).setScale(k).setPosition(x + shake, y).setDepth(D_WORLD + ground).setAlpha(pr.kind === 'gate' && pr.broken && !real ? 0.75 : 1);
    // 불 뿜는 석상: 그림은 왼쪽을 보고, 코드 그림은 오른쪽을 본다
    o.setFlipX(pr.kind === 'fireStatue' && (real ? pr.dir > 0 : pr.dir < 0));
    const g = this.overlay;
    if (pr.alt) {
      // 다락 선반
      const st = this.stage;
      st.fillStyle(0x6b4a2e, 1); st.fillRect(x - 56, y - 2, 112, 12);
      st.fillStyle(0x553a22, 1); st.fillRect(x - 50, y + 10, 8, pr.alt - 10); st.fillRect(x + 42, y + 10, 8, pr.alt - 10);
    } else this.shadow(key, x, ground, PROP_BODY[pr.kind].bw * 2.4);
    if (pr.trap && pr.kind === 'chest') {
      // 덫 상자: 붉은 자물쇠 (그림에 있다 — 없으면 코드로). 도적에게는 ☠️ 까지
      if (tex !== 'prop-chest-trap') {
        g.fillStyle(0xff3030, 1); g.fillRoundedRect(x - 9, y - 40, 18, 16, 3);
        g.lineStyle(3, 0xff3030, 1); g.beginPath(); g.arc(x, y - 40, 6, Math.PI, 0); g.strokePath();
      }
      if (thief) this.label(`trap${pr.id}`, x, y - 96, '☠️', '#ffffff', 24, 0.8 + 0.2 * Math.sin(tick / 5), D_FX);
    }
    if (pr.glint && thief && !pr.broken) this.sparkle(x + 14, y - look.height * 0.6, tick, 0xffe066, 9);
    if (pr.sealed) {
      // 봉인된 상자: 보랏빛 빛 + 쇠사슬 + 부적 (석상 기믹을 풀면 열림) — 사슬 · 부적은 그림에 있다 (없으면 코드로)
      const gl = this.sprite(`sg${pr.id}`, 'glow');
      gl.setPosition(x, y - 30).setScale(2.4 + 0.2 * Math.sin(tick / 7)).setTint(0xb388ff).setBlendMode(Phaser.BlendModes.ADD).setAlpha(0.7).setDepth(D_WORLD + ground - 0.5);
      if (tex !== 'prop-chest-sealed') {
        g.lineStyle(5, 0x4a4458, 1); g.lineBetween(x - 40, y - 62, x + 40, y - 6); g.lineBetween(x + 40, y - 62, x - 40, y - 6);
        g.lineStyle(2, 0xb0a8c8, 1); g.lineBetween(x - 40, y - 64, x + 40, y - 8); g.lineBetween(x + 40, y - 64, x - 40, y - 8);
        g.fillStyle(0xfff3c0, 1); g.fillRect(x - 9, y - 50, 18, 30);
        g.fillStyle(0xc0203a, 1); g.fillRect(x - 5, y - 46, 10, 3); g.fillRect(x - 2, y - 46, 4, 20); g.fillRect(x - 5, y - 30, 10, 3);
      }
      this.label(`seal${pr.id}`, x, y - 102, '봉인', '#e8d8ff', 18, 0.7 + 0.3 * Math.sin(tick / 8), D_FX);
      if (Math.floor(tick) % 8 === 0) this.fx.burst(x + (Math.random() - 0.5) * 60, y - 20 - Math.random() * 50, [0xb388ff, 0xffffff], 1, 1, 5, 1.5);
    } else if (tex === 'prop-chest-open' && Math.floor(tick) % 10 === 0) this.fx.burst(x + (Math.random() - 0.5) * 40, y - 50 - Math.random() * 20, [0xffe066, 0xffffff], 1, 1, 5, 1.5);
    if (pr.kind === 'bell' && s.tick - pr.hitT < 30) {
      // 종이 울림: 퍼지는 소리 고리
      const k = (s.tick - pr.hitT) / 30;
      g.lineStyle(4 * (1 - k), 0xffe066, 1 - k); g.strokeCircle(x, y - 70, 20 + k * 80); g.strokeCircle(x, y - 70, 10 + k * 50);
    }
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
    o.setOrigin(0.5, CODE_DRAWN.has(STATUE_LOOK.key) ? 0.95 : STATUE_LOOK.foot).setScale(STATUE_LOOK.height / o.height).setPosition(x, ground).setDepth(D_WORLD + ground);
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
        const lit = on || solved;
        if (this.art('prop-plate') && this.art('prop-plate-lit')) {
          // 돌 발판 그림 (꺼짐 / 켜짐) — 켜지면 둘레가 은은히 빛난다
          if (lit) { g.fillStyle(0x9fe8ff, 0.18 + 0.1 * Math.sin(tick / 6)); g.fillEllipse(x, y - 2, 104, 40); }
          const o = this.sprite(`pl${i}_${c}_${r}`, lit ? 'prop-plate-lit' : 'prop-plate');
          const look = PROP_EXTRA[lit ? 'prop-plate-lit' : 'prop-plate'];
          o.setOrigin(0.5, look.foot).setScale(look.height / o.height).setPosition(x, y).setDepth(D_STAGE + 0.6);
          continue;
        }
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
    if (d.kind === 'cursed') {
      // 이름 있는 무기: 붉은 · 금빛 빛 + 칼
      const gl = this.sprite(`dg${d.id}`, 'glow');
      gl.setPosition(x, y - 26).setScale(1.6 + 0.2 * Math.sin(tick / 6)).setTint(d.kind === 'cursed' ? 0xff2040 : 0xffe066).setBlendMode(Phaser.BlendModes.ADD).setAlpha(0.8).setDepth(D_WORLD + sy(p.y) - 0.5);
      if (Math.floor(tick) % 6 === 0) this.fx.burst(x + (Math.random() - 0.5) * 30, y - 20, d.kind === 'cursed' ? [0xc04dff, 0xff2040] : [0xfff0a0, 0xffffff], 1, 1, 5, 1.5);
    }
    const o = this.sprite(key, look.key);
    o.setOrigin(0.5, 1).setScale(look.size / Math.max(1, o.width)).setPosition(x, y).setDepth(D_WORLD + sy(p.y)).setAlpha(blink ? 0.3 : 1);
    o.setTint(CODE_DRAWN.has(look.key) ? (d.kind === 'cursed' ? 0x7a3a5a : 0xffffff) : 0xffffff);
    o.setRotation(d.kind === 'cursed' && CODE_DRAWN.has(look.key) ? -0.6 : 0);
    this.shadow(key, x, sy(p.y), look.size * 0.8, 0.7);
  }

  private drawShot(o: GameState['shots'][number], run: Run, sx: (x: number) => number, sy: (y: number) => number, tick: number) {
    const key = `s${o.id}`;
    const p = run.lerp(key, o.x, o.y, o.z);
    const dir = o.vx >= 0 ? 1 : -1;
    // 손 높이에서 나가게: 판정 높이(z)는 그대로 두고 그림만 — 활 · 던지는 손 높이에서 떠나 조금 날아가며 판정 높이로 내려온다
    const hand = SHOT_HAND[o.kind]?.[run.s.players[o.owner]?.cls ?? ''] ?? 0;
    let lift = 0, tilt = 0;
    if (hand) {
      const age = 400 - o.life + run.alpha, q = Math.min(1, Math.max(0, age / SHOT_DROP));
      lift = (hand - 70) * (1 - q * q);
      if (q < 1) tilt = dir * Math.atan2(((hand - 70) * 2 * q) / SHOT_DROP, Math.abs(o.vx) / P);
    }
    const x = sx(p.x), y = sy(p.y) - p.z / P - lift;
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
        img.setPosition(x, y).setScale((big ? 62 : 48) / img.width).setFlipX(dir < 0).setRotation(tilt).setDepth(depth).setTint(big ? 0xffe066 : 0xffffff);
        if (big && Math.floor(tick) % 2 === 0) this.fx.burst(x - dir * 24, y, [0xffe066], 1, 1, 3);
        break;
      }
      case 'knife': {
        const img = this.sprite(key, 'knife');
        img.setPosition(x, y).setScale(0.9).setFlipX(dir < 0).setRotation(tilt).setDepth(depth);
        break;
      }
      case 'dart': {
        const img = this.sprite(key, 'dart');
        img.setPosition(x, y).setScale(1).setFlipX(dir < 0).setRotation(tilt).setDepth(depth);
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
      if (h.kind === 'bull' || h.kind === 'rider') {
        const y = sy(h.y);
        if (h.t < 0) {
          if (h.t >= -GIMMICK.bullWarn) {
            this.laneWarn(y, 26, h.dir, tick, 0xff3030);
            this.label(`bullw${h.id}`, h.dir > 0 ? 56 : W - 56, y - 44, h.kind === 'rider' ? '🐎!' : '🐂!', '#ffffff', 30, Math.floor(tick / 5) % 2 ? 1 : 0.5, D_FX);
          }
          continue;
        }
        if (h.kind === 'rider') {
          const x = sx(h.x);
          const rs = this.textures.exists(foeKey(RIDER_KIND)) ? FOE_SHEETS[RIDER_KIND] : undefined;
          if (rs) {
            // 말 탄 요괴: 달리기 4칸 시트 (왼쪽을 봄)
            const list = rs.cells.gallop ?? [0];
            const o = this.sprite(`rd${h.id}`, foeKey(RIDER_KIND), true) as Phaser.GameObjects.Sprite;
            const flip = h.dir > 0;
            o.setFrame(list[Math.floor(tick / 4) % list.length]).setFlipX(flip).setOrigin(flip ? 1 - rs.cx / rs.fw : rs.cx / rs.fw, rs.foot / rs.fh)
              .setScale(RIDER_H / rs.h).setPosition(x, y).setRotation(0).setDepth(D_WORLD + y);
          } else {
            // 시트가 없을 때: 달리는 말 (시아대전 그림) + 올라탄 도깨비 졸개
            const horse = this.sprite(`rd${h.id}`, this.textures.exists(HORSE_KEY) ? HORSE_KEY : fallbackKey('goblin'), true) as Phaser.GameObjects.Sprite;
            if (horse.texture.frameTotal > 2) horse.setFrame(1 + (Math.floor(tick / 4) % 4));
            const bob = Math.abs(Math.sin(tick / 2.5)) * -8;
            const hk = 150 / horse.height;
            horse.setOrigin(0.5, 0.92).setScale(hk).setFlipX(h.dir < 0).setPosition(x, y + bob).setRotation(h.dir * 0.04).setDepth(D_WORLD + y);
            const gl = ENEMY_LOOK.goblin;
            if (this.textures.exists(gl.key)) {
              const rider = this.sprite(`rr${h.id}`, gl.key);
              rider.setOrigin(0.5, 0.95).setScale(84 / (rider.height * 0.9)).setFlipX(h.dir !== gl.faces).setPosition(x - h.dir * 14, y + bob - 74).setRotation(h.dir * 0.18).setDepth(D_WORLD + y + 0.2).setTint(0xffd0d0);
            }
          }
          this.shadow(`rd${h.id}`, x, y, 130);
          if (Math.floor(tick) % 2 === 0) this.fx.dust(x - h.dir * 60, y, 2);
          g.fillStyle(0xffffff, 0.5); for (let i = 0; i < 3; i++) g.fillRect(x - h.dir * (100 + i * 30) - 30, y - 40 - i * 30, 60, 3);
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
      if (h.kind === 'breath' && h.dmg !== undefined) {
        // 보스 불길: 그 줄 화면 끝까지 낮게 깔리는 굵은 불 (점프로 넘는다)
        const x = sx(h.x), y = sy(h.y) - 22;
        const grow = Math.min(1, h.t / 6), fade = Math.min(1, h.life / 10);
        const end = h.dir > 0 ? W + 40 : -40;
        const len = Math.abs(end - x) * grow;
        const cols = [0xff3010, 0xff6a1a, 0xff9a3c, 0xffd04d, 0xfff6c0];
        for (let i = 0; i < 5; i++) {
          const th = (64 - i * 12) * fade * (1 + 0.08 * Math.sin(tick / 2 + i));
          g.fillStyle(cols[i], 0.5 + i * 0.08);
          g.fillRoundedRect(Math.min(x, x + h.dir * len), y - th / 2, len, th, Math.max(1, Math.min(th / 2, len / 2)));
        }
        for (let q = 0; q < 7; q++) { const fx0 = x + h.dir * (((q * 157 + tick * 22) % Math.max(60, len))); g.fillStyle(0xffe066, 0.5 * fade); g.fillEllipse(fx0, y - 26 - ((q * 13) % 22), 46, 26); }
        if (Math.floor(tick) % 2 === 0) for (let i = 0; i < 3; i++) this.fx.burst(x + h.dir * len * Math.random(), y - 10, [0xff4d1a, 0xff9a3c, 0xffe066], 1, 2.5, 10, 2.2);
        continue;
      }
      if (h.kind === 'breath') {
        const x = sx(h.x) + h.dir * 30, y = sy(h.y) - 80;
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

  /** pixelfx 효과 하나 (D_FX 층, 그림을 못 읽었으면 없음 — 원래 코드 효과는 그대로). center = (x, y) 가 그림 한가운데 (아니면 발밑 기준점) */
  private pfx(name: string, x: number, y: number, scale: number, flip = false, center = false) {
    const f = phaserFx(this, name, x, y, { scale, flip, center, depth: D_FX - 0.5 });
    if (f) this.pfxObjs.push(f.solid, f.glow);
  }

  /**
   * 마법용 pixelfx (spellFx.ts 의 SpellPfx): 주문 연출이 천천히 보이게 조금 느리게, 도는 효과(바람 · 축복)는 한 번만 돌고 흐려진다.
   * 그림을 못 읽었으면 false → spellFx 가 예전 코드 그림을 그린다.
   */
  private spellPfx: SpellPfx = (name, x, y, scale, o = {}) => {
    if (!this.textures.exists('pfx-' + name)) return false;
    const go = () => {
      const f = phaserFx(this, name, x, y, { scale, flip: o.flip, center: o.center, loop: false, speed: 0.8, depth: D_FX - 0.5, max: 60 });
      if (f) this.pfxObjs.push(f.solid, f.glow);
      const dur = (fxDuration(name) * 1000) / 0.8;
      if (f && PIXELFX[name].loop) this.tweens.add({ targets: [f.solid, f.glow], alpha: 0, delay: dur * 0.7, duration: dur * 0.3 });
    };
    if (o.delay) this.time.delayedCall((o.delay * 1000) / 60, go); else go();
    return true;
  };

  private onEvent(e: GameEvent) {
    const run = this.run!;
    const s = run.s;
    const o = this.opts!;
    const me = s.players[o.me ?? 0] ?? s.players[0];
    const inRoom = me.where === 'room';
    // 그리기와 같은 화면 위치 (onTick 이 먼저 맞춰 둔 viewCam)
    const camPx = inRoom ? 0 : this.viewCam / P;
    const X = (x: number) => x / P - camPx;
    const Y = (y: number) => FLOOR_TOP + y / P;
    const hero = (i: number) => s.players[i];
    /** 내 화면(길 / 숨은 방)에 보이는 영웅인가 — 둘이 할 때 다른 곳에 있는 짝의 pixelfx 는 띄우지 않는다 */
    const shown = (h: { where: string } | undefined) => !!h && h.where === (inRoom ? 'room' : 'main');
    const foe = (id: number) => s.enemies.find((q) => q.id === id);
    switch (e.t) {
      case 'swing': {
        o.sfx('twelveSlash', { rate: [1, 1.12, 0.86, 1.05, 0.9, 0.95][e.n] ?? 1, volume: 0.7 });
        // 휘두르기는 코드 칼 호(drawSwing)만 — pixelfx 베기는 뺐다 (주인 2026-12-09: 기본 · 콤보 공격에는 쓰지 않기)
        break;
      }
      case 'hit': {
        const x = X(e.x), y = Y(e.y) - e.z / P;
        if (e.kind === 'prop') { this.fx.spark(x, y, 0xffe2a0, 6, 3); o.sfx('step', { rate: 0.8 }); break; }
        const col = e.kind === 'fire' || e.kind === 'fireball' ? 0xff9a3c : e.kind === 'bolt' ? 0xffe066 : e.kind === 'ice' ? 0xbff2ff : e.down ? 0xffb347 : 0xffe066;
        const q = foe(e.e), by = hero(e.p);
        const hdir = by && q ? (q.x >= by.x ? 1 : -1) : 1;
        const shot = e.kind === 'orb' || e.kind === 'arrow' || e.kind === 'knife';
        this.fx.spark(x, y, col, e.down ? 22 : 14, e.down ? 9 : 6.5);
        this.fx.impact(x, y, hdir, col, e.down || !!e.gap);
        this.pfx(e.down || e.gap ? 'crit' : 'hit', x, y, e.down || e.gap ? 1.2 : 1.1, hdir < 0, true); // (x, y) = 요괴 몸 한가운데
        if (e.down) this.fx.ring(x, y, 10, 70, 0xffffff, 14, 6, 1);
        this.punch.set(e.e, { t: s.tick, dir: hdir, big: e.down });
        if (o.hitstop) this.stopMs = Math.max(this.stopMs, e.down || e.gap ? 75 : shot ? 20 : 40);
        this.fx.number(x, y - 30, String(e.dmg), e.gap ? '#ffe066' : e.down ? '#ffb347' : '#ffffff', e.down || e.gap ? 30 : 24);
        if (e.gap) this.fx.number(x, y - 64, '빈틈!', '#ffe066', 22);
        else if (e.weak && s.tick - (this.weakAt.get(e.e) ?? -9999) > 360) { this.weakAt.set(e.e, s.tick); this.fx.number(x, y - 60, '약함', '#9be27a', 16); }
        o.sfx(e.down ? 'survPop' : 'twelveHurt', { volume: 0.6, rate: e.down ? 1 : 1.2 });
        if (this.thudAt !== s.tick) { this.thudAt = s.tick; o.sfx('logHit', { volume: e.down ? 0.6 : 0.35, rate: e.down ? 0.8 : 1.3 }); }
        this.cameras.main.shake(e.down ? 130 : 60, e.down ? 0.007 : shot ? 0.0015 : 0.003);
        break;
      }
      case 'eblock': {
        const x = X(e.x), y = Y(e.y) - e.z / P;
        this.fx.spark(x, y, 0x9fd6ff, 12, 5);
        this.fx.number(x, y - 40, '막음!', '#9fd6ff', 20);
        o.sfx('chip', { rate: 0.6 });
        break;
      }
      case 'kill': {
        const q = foe(e.e);
        if (q) {
          const x = X(q.x), y = Y(q.y) - q.z / P - 50;
          this.fx.burst(x, y, [0xffffff, 0xffe066, 0xffb347], 18, 7, 7, 1);
          this.fx.ring(x, y, 12, 90, 0xffe066, 16, 7, 1);
          this.pfx('poof', X(q.x), Y(q.y) - q.z / P, 1.9);
        }
        if (o.hitstop) this.stopMs = Math.max(this.stopMs, 90);
        this.cameras.main.shake(140, 0.006);
        o.sfx('survPop', { rate: 0.9 });
        break;
      }
      case 'rise': { const q = foe(e.e); if (q) { this.fx.burst(X(q.x), Y(q.y) - 40, [0x8a5ad6, 0xd6aaff, 0x2a1a40], 24, 4, 9, 2); this.fx.number(X(q.x), Y(q.y) - 150, '다시 일어남!', '#d6aaff', 20); } o.sfx('twelveMagic', { rate: 0.5 }); break; }
      case 'split': { const q = foe(e.e); if (q) this.fx.burst(X(q.x), Y(q.y) - 30, [0x7a5030, 0xa87a4a], 18, 5, 8); o.sfx('survPop', { rate: 0.6 }); break; }
      case 'eTele': { const q = foe(e.e); if (q) { this.fx.burst(X(q.x), Y(q.y) - 70, [0xb388ff, 0x6a8aa8, 0xffffff], 20, 4, 7); this.fx.ring(X(q.x), Y(q.y), 10, 70, 0xb388ff, 20, 5); } o.sfx('twelveMagic', { rate: 1.6, volume: 0.5 }); break; }
      case 'wake': { this.wakeAt.set(e.e, s.tick); const q = foe(e.e); if (q) { this.fx.dust(X(q.x), Y(q.y), 12); this.fx.number(X(q.x), Y(q.y) - 160, '!', '#ff4d4d', 40); } o.sfx('logHit', { rate: 0.6 }); break; }
      case 'flee': o.sfx('survPop', { rate: 1.4 }); break;
      case 'hurt': {
        const h = hero(e.p);
        this.fx.spark(X(h.x), Y(h.y) - 80, 0xff4d4d, 10, 5);
        this.fx.number(X(h.x), Y(h.y) - 150, `-${e.dmg}`, '#ff6b6b', 24);
        o.sfx('survHurt');
        if (e.p === (o.me ?? 0)) { this.cameras.main.shake(e.down ? 200 : 110, e.down ? 0.011 : 0.006); this.fx.flash(e.down ? 0.28 : 0.16, 0xff3030); if (o.hitstop) this.stopMs = Math.max(this.stopMs, e.down ? 80 : 45); }
        break;
      }
      case 'block': { const h = hero(e.p); this.fx.spark(X(h.x) + h.dir * 40, Y(h.y) - 70, 0x9fd6ff, 12, 5); o.sfx('chip', { rate: 0.7 }); break; }
      case 'jump': o.sfx('jump', { volume: 0.5 }); break;
      case 'dash': o.sfx(e.tele ? 'twelveMagic' : 'slide', { volume: 0.6 }); break;
      case 'mega': { const h = hero(e.p); this.fx.burst(X(h.x), Y(h.y) - 60, [0xffe066, 0xffffff, 0xff9a3c], 30, 8, 8); this.fx.flash(0.35); o.sfx('tankBoom', { volume: 0.6 }); this.cameras.main.shake(140, 0.007); break; }
      case 'shoot': {
        const h = hero(e.p);
        if (e.kind === 'orb') { o.sfx('twelveMagic', { rate: 1.3, volume: 0.6 }); this.fx.burst(X(h.x) + h.dir * 46, Y(h.y) - 72, [0xd6aaff, 0xffffff], 8, 3, 5); }
        else {
          o.sfx('twelveBow', { volume: 0.55, rate: e.kind === 'knife' ? 1.3 : 1 });
          const hy = SHOT_HAND[e.kind]?.[h.cls] ?? 70;
          this.fx.spark(X(h.x) + h.dir * 56, Y(h.y) - h.z / P - hy, 0xffffff, 4, 3);
        }
        break;
      }
      case 'turn': {
        // 언데드 없애기: 둥글게 퍼지는 빛
        const x = X(e.x), y = Y(e.y);
        const sp = CLASSES.cleric.special;
        const R = sp.kind === 'turn' ? sp.radius : 230;
        this.fx.flash(0.5, 0xfffbe0);
        this.fx.beam(x, y - 300, y, 80, 0xfff0a0, 34);
        this.pfx('smite', x, y, 1.8);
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
      case 'heal': { const h = hero(e.p); if (shown(h)) this.pfx('heal', X(h.x), Y(h.y), 2); this.fx.burst(X(h.x), Y(h.y) - 60, [0x9be27a, 0xffffff], 20, 3, 6, 2); this.fx.number(X(h.x), Y(h.y) - 160, `+${e.hp}`, '#9be27a'); o.sfx('tankHeal'); break; }
      case 'cast': o.sfx('twelveMagic', { rate: 0.8 }); break;
      case 'castCancel': { const h = hero(e.p); this.fx.number(X(h.x), Y(h.y) - 170, '주문 취소', '#cfd8e3', 20); break; }
      case 'freeze': o.sfx('cutin'); this.fx.flash(0.25); break;
      case 'spell': {
        const h = hero(e.p);
        const sp = spellOf(RING_KINDS[e.k]);
        if (!sp) break;
        const targets = e.targets.map((id) => foe(id)).filter((q): q is Enemy => !!q).map((q) => ({ x: X(q.x), y: Y(q.y) - q.z / P, h: ENEMY_LOOK[q.kind].height }));
        const party = s.players.filter((q) => q.mode === 'play' && q.where === h.where).map((q) => ({ x: X(q.x), y: Y(q.y) }));
        // 날아가는 동안 판이 돈다 (규칙 14): 마법 화살은 요괴가 지금 있는 곳으로 (화면 이동도 따라)
        const ids = e.targets.filter((id) => !!foe(id));
        const where = (i: number) => {
          const cur = this.run?.s;
          const q = cur?.enemies.find((z) => z.id === ids[i]);
          if (!cur || !q) return null;
          const cam = (cur.players[o.me ?? 0] ?? cur.players[0]).where === 'room' ? 0 : this.viewCam / P;
          return { x: q.x / P - cam, y: FLOOR_TOP + q.y / P - q.z / P - ENEMY_LOOK[q.kind].height * 0.5 };
        };
        playSpell(sp, { fx: this.fx, pfx: this.spellPfx, cam: this.cameras.main, sfx: o.sfx, cx: X(h.x), cy: Y(h.y), dir: h.dir, ex: X(e.x), ey: Y(e.y), targets, party, where });
        break;
      }
      case 'blast': {
        // 주문이 닿은 순간 (규칙 14): 화살은 맞은 요괴 몸, 화염구 · 유성은 바닥
        const q = e.spell === 'arrow' ? foe(e.targets[0]) : undefined;
        const y = q ? Y(q.y) - q.z / P - ENEMY_LOOK[q.kind].height * 0.5 : Y(e.y);
        playBlast(e.spell, { fx: this.fx, pfx: this.spellPfx, cam: this.cameras.main, sfx: o.sfx, x: X(e.x), y, i: e.i });
        break;
      }
      case 'buff': if (e.kind === 'cloak') { const h = hero(e.p); this.fx.burst(X(h.x), Y(h.y) - 70, [0xffffff, 0xcfd8e3], 24, 4, 7, 1); this.fx.number(X(h.x), Y(h.y) - 170, '투명!', '#ffffff', 22); o.sfx('slide', { rate: 0.7 }); } break;
      case 'pick': {
        const h = hero(e.p);
        const big = e.kind === 'gem' || e.kind === 'item';
        this.fx.burst(X(h.x), Y(h.y) - 40, [0xffe066, 0xffffff], big ? 12 : 6, 3, 5, 2);
        if (shown(h)) this.pfx('collect', X(h.x), Y(h.y), big ? 1.8 : 1.3);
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
      case 'trap': { this.pfx('boom', X(e.x), Y(e.y) + 10, 1.3); this.fx.burst(X(e.x), Y(e.y) - 40, [0x7be38a, 0x4a8a3a, 0xff9a3c], 40, 6, 12, 1); this.cameras.main.shake(150, 0.008); o.sfx('tankBoom', { volume: 0.5 }); break; }
      case 'burn': { const pr = s.props.find((q) => q.id === e.prop); if (pr) this.pfx('boom', X(pr.x), Y(pr.y) + 10, 1.1); if (pr) this.fx.burst(X(pr.x), Y(pr.y) - 50, [0xff4d1a, 0xff9a3c, 0xffe066], 40, 6, 12, 2); o.sfx('tankBoom', { volume: 0.4, rate: 1.3 }); break; }
      case 'levelUp': { const h = hero(e.p); if (shown(h)) this.pfx('smite', X(h.x), Y(h.y), 1.5); this.fx.ring(X(h.x), Y(h.y), 20, 120, 0xffe066, 40, 8); this.fx.burst(X(h.x), Y(h.y) - 60, [0xffe066, 0xffffff], 30, 4, 7, 3); this.fx.number(X(h.x), Y(h.y) - 190, `레벨 업! Lv ${e.lv}`, '#ffe066', 30); o.sfx('survLevel'); break; }
      case 'rock': o.sfx('twelveBow', { rate: 0.7, volume: 0.5 }); break;
      case 'grab': o.sfx('survHurt', { rate: 0.7 }); break;
      case 'escape': { const h = hero(e.p); this.fx.burst(X(h.x), Y(h.y) - 70, [0xffffff, 0xffe066], 16, 5, 6); this.fx.number(X(h.x), Y(h.y) - 170, '탈출!', '#ffe066', 22); o.sfx('jump'); break; }
      case 'thrown': this.cameras.main.shake(160, 0.008); o.sfx('tankBoom', { volume: 0.4 }); break;
      case 'bossWarn': o.sfx('survBossWarn', { volume: 0.7, rate: e.kind === 'blink' ? 1.5 : e.kind === 'bolt' ? 1.25 : e.kind === 'gust' ? 0.8 : 1 }); break;
      case 'bolt': {
        // 번개: 하늘에서 자리로 굵은 줄기 + 땅 고리 + 번쩍
        const x = X(e.x), y = Y(e.y);
        this.fx.lightning(x + (Math.random() - 0.5) * 120, -10, x, y, 0xffe066, 20, 9);
        this.fx.lightning(x + (Math.random() - 0.5) * 60, -10, x, y, 0xffffff, 12, 4, 2);
        this.fx.beam(x, 0, y, 46, 0xfff6c0, 14);
        this.pfx('bolt', x, y + 8, 2.1);
        this.fx.ring(x, y, 10, 110, 0xffe066, 22, 9, 0.55);
        this.fx.burst(x, y - 10, [0xffffff, 0xffe066, 0x9fd6ff], 22, 8, 8, 1);
        this.fx.flash(0.45, 0xfffbe0);
        this.cameras.main.shake(180, 0.01);
        o.sfx('bubbleThunder', { volume: 0.7, rate: 0.9 + Math.random() * 0.3 });
        break;
      }
      case 'bossBreath': {
        const x = X(e.x), y = Y(e.y);
        this.fx.flash(0.3, 0xff9a3c);
        this.fx.burst(x, y - 40, [0xff4d1a, 0xff9a3c, 0xffe066], 36, 9, 12, 1);
        this.fx.ring(x, y, 10, 150, 0xff9a3c, 20, 8);
        for (let i = 0; i < 6; i++) this.fx.streak(x, y - 30, e.dir > 0 ? W + 40 : -40, y - 50 + i * 10, i % 2 ? 0xff9a3c : 0xffe066, i * 2, 14, 8);
        this.cameras.main.shake(240, 0.008);
        o.sfx('bubbleFire', { volume: 0.9, rate: 0.8 });
        break;
      }
      case 'gust': {
        for (let i = 0; i < 14; i++) { const y = FLOOR_TOP - 120 + Math.random() * (DEPTH_PX + 150); const x0 = e.dir > 0 ? -60 - Math.random() * 300 : W + 60 + Math.random() * 300; this.fx.streak(x0, y, x0 + e.dir * (W + 500), y + (Math.random() - 0.5) * 30, i % 3 ? 0xffffff : 0xbfffe0, Math.floor(Math.random() * 40), 26, 3); }
        this.fx.flash(0.2, 0xd8ffe8);
        o.sfx('slide', { rate: 0.45, volume: 0.9 });
        o.sfx('boost', { rate: 0.6, volume: 0.5 });
        break;
      }
      case 'sweep': {
        const x = X(e.x), y = Y(e.y);
        const b = s.enemies.find((q) => BOSSES[q.kind] && BOSSES[q.kind]!.sweep);
        const r = (b && BOSSES[b.kind]!.sweep?.radius) || 220;
        this.fx.ring(x, y, 40, r * 1.1, 0xffffff, 20, 16, 0.34);
        this.fx.ring(x, y, 20, r * 0.9, 0xffb347, 26, 9, 0.34);
        for (let i = 0; i < 10; i++) { const a = (i / 10) * Math.PI * 2; this.fx.dust(x + Math.cos(a) * r * 0.9, y + Math.sin(a) * 50, 2); }
        this.cameras.main.shake(200, 0.01);
        o.sfx('survSlash', { rate: 0.45, volume: 0.9 });
        o.sfx('land', { rate: 0.7 });
        break;
      }
      case 'bossNext': {
        // 다음 보스 (그림자 용): 어둠이 번지고 기둥과 함께 나타난다
        this.fx.clear();
        const q = s.enemies.find((b) => b.kind === e.kind);
        const x = q ? X(q.x) : W * 0.75, y = q ? Y(q.y) : FLOOR_TOP + 80;
        this.fx.flash(0.85, 0x5a2a9a);
        this.fx.beam(x, -20, y, 220, 0xb388ff, 70);
        this.fx.beam(x, -20, y, 90, 0xffffff, 40, 6);
        this.fx.ring(x, y, 30, 520, 0xb388ff, 50, 18, 0.4);
        this.fx.ring(x, y, 10, 320, 0xffffff, 36, 8, 0.4);
        this.fx.burst(x, y - 140, [0x2a1040, 0x8a5ad6, 0xffffff], 80, 12, 14, 1);
        for (let i = 0; i < 5; i++) this.fx.lightning(Math.random() * W, -10, x + (Math.random() - 0.5) * 200, y - 200 * Math.random(), 0xd6aaff, 26, 5, i * 6);
        this.cameras.main.shake(700, 0.016);
        this.banner(`${ENEMIES[e.kind].name}`, '#d6aaff', '끝이 아니었어요… 진짜 싸움!', 2600);
        o.sfx('tankBigBoom', { rate: 0.6 });
        o.sfx('survBossWarn', { rate: 0.6 });
        break;
      }
      case 'unseal': {
        // 봉인이 풀림: 빛 기둥 + 부적 조각 + 고리
        const pr = s.props.find((q) => q.id === e.prop);
        if (pr) {
          const x = X(pr.x), y = Y(pr.y);
          this.fx.beam(x, -20, y, 110, 0xfff0a0, 60);
          this.fx.beam(x, -20, y, 40, 0xffffff, 40, 4);
          this.fx.ring(x, y, 10, 220, 0xfff0a0, 40, 12);
          this.fx.ring(x, y - 30, 6, 120, 0xb388ff, 26, 6, 1);
          this.fx.shards(x, y - 40, [0xfff3c0, 0xc0203a, 0xb388ff], 26, 7, 9, 0.1);
          this.fx.burst(x, y - 40, [0xffffff, 0xfff0a0], 50, 8, 9, 2);
          this.fx.number(x, y - 130, '봉인이 풀렸어요!', '#fff0a0', 26);
        }
        this.fx.flash(0.55, 0xfffbe0);
        o.sfx('survChest');
        o.sfx('twelveRare', { volume: 0.7 });
        break;
      }
      case 'bossSlam': { const b = s.enemies.find((q) => BOSSES[q.kind]); const r = b ? BOSSES[b.kind]!.slam.radius : 120; this.fx.dust(X(e.x), Y(e.y), 24); this.fx.ring(X(e.x), Y(e.y), 30, r * 1.2, 0xffffff, 26, 10, 0.45); this.cameras.main.shake(300, 0.015); o.sfx('tankBigBoom'); break; }
      case 'stomp': { this.fx.ring(X(e.x), Y(e.y), 40, 700, 0xffe2a0, 40, 14, 0.3); for (let i = 0; i < 8; i++) this.fx.dust(Math.random() * W, FLOOR_TOP + Math.random() * DEPTH_PX, 3); this.cameras.main.shake(420, 0.02); o.sfx('tankBigBoom', { rate: 0.7 }); break; }
      case 'rain': {
        // 떨어진 것이 땅에 닿음 (규칙 19)
        const b = s.enemies.find((q) => BOSSES[q.kind]?.rain);
        const rn = b ? BOSSES[b.kind]!.rain! : null;
        const col = RAIN_COL[rn?.look ?? 'rock'];
        const x = X(e.x), y = Y(e.y);
        this.fx.ring(x, y, 10, (rn?.radius ?? 60) * 1.3, col, 22, 9, 0.55);
        if (this.textures.exists(RAIN_KEY)) {
          // 깨지는 조각 그림 (잠깐 보이고 사라짐 — 화면만)
          const k = Math.max(0.55, (rn?.radius ?? 60) / 80);
          const img = this.add.image(x, y + 6, RAIN_KEY, 4 + Math.max(0, RAIN_LOOKS.indexOf(rn?.look ?? 'rock'))).setOrigin(0.5, RAIN_CELL.foot).setScale(k * 0.8).setDepth(D_FX);
          this.tweens.add({ targets: img, scaleX: k * 1.15, scaleY: k * 1.15, alpha: 0, duration: 380, ease: 'Quad.easeOut', onComplete: () => img.destroy() });
        }
        this.fx.burst(x, y - 10, [col, 0xffffff], 18, 7, 8, 1);
        this.fx.dust(x, y, 10);
        this.cameras.main.shake(140, 0.008);
        o.sfx('tankBigBoom', { volume: 0.5, rate: 1.3 });
        break;
      }
      case 'quake': {
        // 큰 방망이 도깨비 땅 내려치기 (규칙 19)
        const x = X(e.x), y = Y(e.y);
        this.fx.dust(x, y, 16); this.fx.ring(x, y, 20, e.r * 1.2, 0xffe2a0, 24, 9, 0.45);
        this.cameras.main.shake(200, 0.01);
        o.sfx('tankBigBoom', { volume: 0.6, rate: 0.9 });
        break;
      }
      case 'dizzy': o.sfx('survPop', { rate: 0.5 }); break;
      case 'phase': if (e.n > 0) {
        // 단계가 바뀜: 붉은 번쩍 + 보스 몸에서 퍼지는 고리 + 화면 글자
        const b = s.enemies.find((q) => BOSSES[q.kind] && q.st !== 'dying');
        const armor = b ? !!bossPhase(b, BOSSES[b.kind]!).ph.armorFront : false;
        this.fx.flash(0.55, 0xff6060);
        if (b) { const x = X(b.x), y = Y(b.y); this.fx.ring(x, y, 30, 460, 0xff4d4d, 40, 16, 0.4); this.fx.ring(x, y - 120, 20, 240, 0xffe066, 30, 8, 1); this.fx.burst(x, y - 120, [0xff4d4d, 0xffe066, 0xffffff], 50, 10, 11, 1); }
        this.cameras.main.shake(360, 0.012);
        this.banner(armor ? '보스가 단단해졌어요!' : '보스가 화났어요!', '#ff8a8a', armor ? '앞에서는 절반만 — 등 뒤 · 주문으로' : '', 1500);
        o.sfx('survBossWarn', { rate: 0.8 });
        o.sfx('tankBoom', { volume: 0.5, rate: 0.7 });
      } break;
      case 'stagger': o.sfx('survPop', { rate: 0.6 }); break;
      case 'bull': o.sfx(e.rider ? 'walkWarn' : 'survBossWarn', { volume: 0.5, rate: e.rider ? 0.9 : 1.3 }); break;
      case 'breath': o.sfx('tankBoom', { volume: 0.3, rate: 1.5 }); break;
      case 'push': o.sfx('logHit', { rate: 0.5 }); break;
      case 'plates': if (e.on > 0) o.sfx('chip', { rate: 1.2 }); break;
      case 'solved': this.fx.flash(0.5, 0xfff3c0); o.sfx('survLevel'); this.fx.number(W / 2, 200, '문이 열렸어요!', '#ffe066', 30); break;
      case 'bell': {
        const pr = s.props.find((q) => q.kind === 'bell' && q.sec === e.sec);
        const x = pr ? X(pr.x) : W / 2, y = pr ? Y(pr.y) - 70 : FLOOR_TOP;
        this.fx.ring(x, y, 20, 420, 0xffe066, 34, 7, 1); this.fx.ring(x, y, 10, 240, 0xffffff, 26, 4, 1);
        for (const st of s.statues) if (st.sec === e.sec) { const q = statuePos(s, st); this.fx.burst(X(q.x), Y(q.y) - 50, [0xffe066, 0xffffff], 12, 3, 6, 2); }
        o.sfx('walkBell', { rate: 0.5 }); o.sfx('walkBell', { rate: 0.75, volume: 0.5 });
        this.fx.number(x, Math.max(150, y - 90), '🔔 석상이 제자리로', '#ffe066', 24);
        break;
      }
      case 'cursed': { const h = hero(e.p); this.fx.burst(X(h.x), Y(h.y) - 70, [0xc04dff, 0xff2040, 0x2a1040], 40, 6, 9, 1); this.fx.flash(0.4, 0xff6080); o.sfx('survBossWarn', { rate: 0.7 }); break; }
      case 'holyWeapon': { const h = hero(e.p); this.fx.beam(X(h.x), -20, Y(h.y), 120, 0xfff0a0, 60); this.fx.burst(X(h.x), Y(h.y) - 80, [0xffffff, 0xfff0a0], 50, 7, 9, 2); this.fx.flash(0.6, 0xfffbe0); o.sfx('survLevel'); break; }
      case 'feather': { const h = hero(e.p); this.fx.shards(X(h.x), Y(h.y) - 90, [0xffffff, 0xfff0e0], 30, 6, 10, 0.06); this.fx.ring(X(h.x), Y(h.y), 20, 160, 0xffffff, 40, 10); this.fx.number(X(h.x), Y(h.y) - 190, '🪶 부활!', '#ffffff', 28); o.sfx('survLevel'); break; }
      case 'manaShield': { const h = hero(e.p); this.fx.ring(X(h.x), Y(h.y) - 70, 30, 90, 0xb388ff, 40, 10, 1); this.fx.ring(X(h.x), Y(h.y), 20, PERKS.shieldPush, 0xd6aaff, 30, 8, 0.45); this.fx.number(X(h.x), Y(h.y) - 190, '🔮 마력 방패!', '#d6aaff', 26); o.sfx('twelveMagic', { rate: 0.7 }); break; }
      case 'meditate': { const h = hero(e.p); this.fx.shards(X(h.x), Y(h.y), [0x9fd6ff, 0xd6aaff], 24, 2, 7, -0.06, 60); this.fx.number(X(h.x), Y(h.y) - 190, '명상 — 주문이 다시 찼어요', '#9fd6ff', 22); o.sfx('twelveMagic', { rate: 0.5 }); break; }
      case 'pull': { const h = hero(e.p); this.fx.ring(X(h.x), Y(h.y), 10, 80, 0xffffff, 20, 6); break; }
      case 'stairs': o.sfx('step', { rate: 0.9 }); o.sfx('step', { rate: 1.1, volume: 0.8 }); o.sfx('jump', { rate: 0.6 }); break;
      case 'go': o.sfx('boost', { volume: 0.4 }); break;
      case 'fall': { const q = foe(e.e); if (q) this.fx.dust(X(q.x), Y(q.y), 8); o.sfx('slip', { volume: 0.6 }); break; }
      case 'shop': o.sfx('survChest', { volume: 0.6 }); break;
      case 'routed': o.sfx('rankShow'); break;
      case 'summon': {
        const b = s.enemies.find((q) => BOSSES[q.kind] && q.st === 'bSummon');
        if (b) { const x = X(b.x), y = Y(b.y); this.fx.ring(x, y, 20, 260, 0xb388ff, 30, 8); this.fx.burst(x, y - 100, [0xb388ff, 0x6fb8ff, 0xffffff], 30, 6, 9, 2); }
        o.sfx('twelveMagic', { rate: 0.6 });
        break;
      }
      case 'end': if (e.won) {
        // 엔딩: 번쩍 + 불꽃놀이
        this.fx.flash(0.9, 0xfffbe0);
        this.banner(e.trueEnd ? '🎉 진짜 엔딩!' : '🎉 십이지 땅을 되찾았어요!', '#ffe066', '', 2400);
        const cols = [[0xffe066, 0xffffff], [0xff9ad5, 0xffffff], [0x9fd6ff, 0xffffff], [0x9be27a, 0xffe066]];
        for (let i = 0; i < 8; i++) this.time.delayedCall(i * 190, () => { if (!this.run) return; const x = 120 + Math.random() * 720, y = 90 + Math.random() * 200; this.fx.burst(x, y, cols[i % 4], 44, 8, 8); this.fx.ring(x, y, 8, 110, cols[i % 4][0], 26, 5, 1); if (i % 2 === 0) o.sfx('pangBlast', { volume: 0.4, rate: 1 + Math.random() * 0.5 }); });
        o.sfx('twelveRare');
      } break;
      case 'ledge': o.sfx('survBossWarn', { rate: 1.6, volume: 0.4 }); break;
      case 'room': o.sfx(e.enter ? 'twelveMagic' : 'jump', { rate: 0.7 }); this.fx.clear(); break;
      case 'arrive': o.sfx('survLevel', { rate: 1.3 }); break;
      case 'boss': {
        // 보스 등장: 이름 띠 + 보스 자리에서 퍼지는 고리
        this.fx.clear();
        const b = s.enemies.find((q) => BOSSES[q.kind]);
        if (b) {
          const x = X(b.x), y = Y(b.y);
          this.fx.ring(x, y, 30, 380, 0xff4d4d, 40, 12, 0.4);
          this.fx.burst(x, y - 120, [ENEMY_LOOK[b.kind].color, 0xffffff], 40, 8, 10, 1);
          this.banner(`⚠ ${ENEMIES[b.kind].name}`, '#ff8a8a', chapterOf(s).name, 2000);
        }
        this.fx.flash(0.35, 0xff6060);
        this.cameras.main.shake(260, 0.008);
        o.sfx('survBossWarn');
        o.sfx('tankBoom', { volume: 0.4, rate: 0.6 });
        break;
      }
      case 'die': o.sfx('lose'); break;
      case 'continue': { const h = hero(e.p); this.fx.ring(X(h.x), Y(h.y), 20, 140, 0xffffff, 40, 10); o.sfx('survLevel'); break; }
      case 'clear': {
        o.sfx('survBossDown');
        // 장 클리어: 번쩍 + 색종이 + 사람마다 빛 고리 (그리기만)
        if (!CALM) {
          this.fx.flash(0.6, 0xfff3c4);
          this.fx.snow(70, [0xffd34d, 0xff8fa3, 0x7fd4ff, 0x8fe08a, 0xffffff], 50);
          for (const p of s.players) if (p.mode !== 'gone') { this.fx.ring(X(p.x), Y(p.y) - 50, 20, 220, 0xffe066, 36, 10); this.fx.burst(X(p.x), Y(p.y) - 60, [0xffe066, 0xffffff, 0xff8fa3], 26, 8, 9, 2); }
        }
        break;
      }
      case 'chapter': this.fx.clear(); this.statueAt.clear(); this.weakAt.clear(); this.foeAt.clear(); this.wakeAt.clear(); this.afterCell.clear(); this.loadArt(); this.bgFailed.clear(); this.preBg = ''; this.setBg(this.roadOf(s)); break;
      default: break;
    }
    void VIEW_W;
    this.opts!.event(e, s);
  }
}
