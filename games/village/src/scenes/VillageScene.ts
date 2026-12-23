import Phaser from 'phaser';
import { CAPPED, GRID_MAX, LAND_SIZES, lookOf } from '../data/balance';
import { BUILDING, upgradable, type BuildingType } from '../data/buildings';
import type { ResidentId } from '../data/residents';
import { canHarvest, feasting, isFull, isRipe, ripenSec, landRect, pavilionRange, placeError, ratePct, recipeAt, storageCap, stored, workplace, type Building, type VillageState } from '../game/rules';
import { COLOR, FONT, MATGO, css } from '../theme';
import { faceLeft, gridRoute, stepWalk } from './walk';
import { ART_FILES, ART_SET, BUBBLE, CELL, GLOWS, RISE, artFileUrl, bubbleKey, flipOf, makeFallback, makeTextures, pickNature, ripeKey, texSize, viewKey } from './art';
import { skyAt } from './sky';
import { Raid, type RaidHooks } from './raid';
import { QUARRELS, type Post } from '../game/fun';

/**
 * 마을 화면: 격자 땅 + 건물. 서버가 준 상태를 그리기만 한다 (계산은 서버, 미리 보기는 game/rules.ts).
 *   끌기 = 이동 · 두 손가락/휠 = 확대축소 · 건물 누르기 = 관리 · 수확 방울 누르기/끌고 지나가기 = 수확 · 주민 누르기 = 한마디/부탁
 *   주민(십이지 · 고양이)은 공용 옆모습 동작 시트(shared/images/side)로 그린다: 마을을 걸어 다니고, 일터가 있으면 그 둘레를 맴돌며 일한다
 *   (시트를 못 읽으면 공용 전신 그림 한 장을 통통 걷기 · 기울이기로 움직인다)
 *   놓을 자리 고르기(짓기 · 옮기기): 칸을 누르거나 건물 그림을 끌어서 옮긴다. 확인/취소는 화면 아래 버튼(DOM)
 */
export interface SceneHooks {
  state(): VillageState;
  /** 서버 시각 (ms) */
  now(): number;
  tapBuilding(id: string): void;
  tapGround(): void;
  /** 걸어 다니는 주민을 눌렀다 */
  tapResident(id: ResidentId): void;
  /** 수확할 건물 하나 (끌면 지나가는 건물마다 불린다) */
  harvest(id: string): void;
  /** 손을 뗐다: 모은 수확을 보낸다 */
  harvestEnd(): void;
  /** 와 있는 떠돌이 손님을 눌렀다 */
  tapGuest(): void;
  /** 습격 자리 잡기: 누른 칸 */
  tapPost(x: number, y: number): void;
  placeChanged(p: { x: number; y: number; ok: boolean }): void;
  /** 짓기 · 업그레이드가 끝날 시각이 지났다 → 서버에 다시 묻는다 */
  due(): void;
  /** 지금 한국 시각 (0 ~ 24, 서버 시각 기준. 하늘 색) */
  hour(): number;
  /** 땅을 가리는 위 HUD · 아래 메뉴의 높이 (화면 높이에 대한 비율, 0 ~ 1). 못 재면 null (처음 맞춤만 씀) */
  insets?(): { top: number; bottom: number } | null;
}

export interface SceneData {
  hooks: SceneHooks;
  /** 캔버스 픽셀 ÷ 기준 화면(가로 720) */
  unit: number;
  /** 십이지 전신 그림의 주소 (shared/images/zodiac/full) — 옆모습 시트를 못 읽을 때만 */
  zodiacUrl(id: string): string;
  /** 공용 옆모습 동작 시트의 주소 (shared/images/side) */
  sideUrl(id: string): string;
  /** 그림 파일 이름 → 불러올 주소 (미리 받은 blob 주소. 없는 이름은 public/art/<이름>.png) */
  artUrls?: ReadonlyMap<string, string>;
  /** 장면을 띄우기 전에 읽을 그림 (artKeysFor: 땅 · 자연물 · 지금 마을의 건물). 없으면 전부. 나머지는 장면이 뜬 뒤 뒤에서 받는다 */
  artKeys?: readonly string[];
  /** 그림 불러오기 진행 (0 ~ 1) */
  onProgress?(p: number): void;
  /** 장면이 그림을 다 읽고 만들어졌다 (미리 받은 blob 주소를 풀고 불러오는 중 표시를 걷는다) */
  onReady?(): void;
}

/** 걸어 다니는 주민 한 명 */
interface Walker {
  box: Phaser.GameObjects.Container;
  img: Phaser.GameObjects.Image | null;
  /** img 가 옆모습 동작 시트다 (false = 전신 그림 한 장, 코드로 흔든다) */
  sheet: boolean;
  /** 일터 앞에 멈춰 섰을 때 바라볼 건물 가운데 x (일터 둘레가 아니면 null) */
  workX: number | null;
  /** 기쁜 폴짝이 남은 시간 (ms) */
  joy: number;
  /** 일하기의 흐른 시간 (ms) */
  anim: number;
  mark: Phaser.GameObjects.Text;
  bubble: Phaser.GameObjects.Text;
  x: number;
  y: number;
  tx: number;
  ty: number;
  /** 향한 쪽 (라디안) · 지금 빠르기 · 왼쪽을 보는지 (walk.ts: 둥글게 돌고, 천천히 출발 · 멈추고, 옆으로 충분히 갈 때만 뒤집는다) */
  head: number;
  spd: number;
  faceL: boolean;
  /** 목적지까지 남은 지나갈 점들 (건물 칸을 돌아가는 길, 지금 tx·ty 다음부터) */
  via: { x: number; y: number }[];
  /** 서 있는 시간 (ms) · 걸음 흔들림 */
  rest: number;
  step: number;
  sayLeft: number;
}

/** 주민의 키 (장면 좌표) · 걷는 빠르기 (초당) */
const WALK_H = 84;
const WALK_SPEED = 44;

/**
 * 공용 옆모습 동작 시트 (art/spritecook/side/notes.json): 192px 칸 5열×2줄, 오른쪽을 본다. 칸 번호 = 줄 × 5 + 칸
 *   0 idle · 1~4 run1~4 (run2 는 공중 자세) · 5 jumpUp · 6 jumpDown · 7 hurt · 8 attack · 9 hang
 */
const SIDE_CELL = 192;
const SIDE = { idle: 0, run: [1, 4, 2, 3, 4, 2], jumpUp: 5, jumpDown: 6, attack: 8 } as const;
/** 땅을 딛는 칸의 발끝 y (칸 안) */
const SIDE_FEET = 186;
/** 시트의 서 있는 키 168 → WALK_H. 닭(152)은 원래 작게 두고, 뱀(151)은 달리기 칸 폭 때문에 줄인 것이라 168 키로 키운다 (열두길 sideScale 과 같음) */
const sideScale = (id: string) => WALK_H / (id === 'snake' ? 151 : 168);
/** 걷기 한 칸의 시간 (ms): 초당 약 7칸. 마을은 천천히 걸으니 달리기 칸을 느리게 넘긴다 */
const WALK_FRAME_MS = 145;
/** 일터 앞에서 일하기 한 번 (ms) · 그중 팔을 뻗는 시간 (망치질처럼 attack ↔ idle) */
const WORK_MS = 900;
const WORK_HIT_MS = 280;
/** 기쁜 폴짝 (칭찬 · 고마워요 · 이사 환영 · 친해짐) 의 길이 (ms) · 높이 (장면 좌표) */
const JOY_MS = 700;
const JOY_H = 16;

interface View {
  box: Phaser.GameObjects.Container;
  img: Phaser.GameObjects.Image;
  bar: Phaser.GameObjects.Graphics;
  label: Phaser.GameObjects.Text;
  badge: Phaser.GameObjects.Text;
  tag: Phaser.GameObjects.Graphics;
  /** 생산 보너스를 받고 있다는 표시 (정자 · 잔치) */
  boost: Phaser.GameObjects.Text;
  bubble: Phaser.GameObjects.Image;
  /** 밤에 켜지는 등불 빛 (없으면 null) */
  glow: Phaser.GameObjects.Image | null;
  /** 짓는 중 · 강화 중 그림 (fx-upgrade 비계 · fx-planks · fx-hammer. 그림 파일이 없으면 null — 진행 막대만) */
  fx: Phaser.GameObjects.Image[] | null;
  /** 앞서 그린 상태 (짓기 · 강화가 끝나는 순간 반짝임을 띄운다) */
  state: string;
  sig: string;
}

const ZOOM_MIN = 0.34;
/** 땅 밖의 나무: 이 칸 범위(20×20 좌표 기준, 끝은 빼고)는 한 그루씩, 그 밖은 숲 무늬를 깔아 끝까지 줄여도 빈 바탕이 보이지 않게 */
/** 땅 둘레: 돌담이 서는 흙 자리의 너비 · 아래 흙 두께 · 돌담 토막의 너비와 높이 · 마을 어귀의 너비 (장면 좌표) */
const EDGE = 22;
const BANK = 14;
const WALL_W = 76;
const WALL_H = 40;
const GATE = 84;
/** 어귀 밖으로 나가는 흙길의 길이 */
const LANE = 78;
const NEAR0 = -6;
const NEAR1 = GRID_MAX + 6;
const FOREST_PAD = 40; // 숲 무늬 한 장(art.ts 의 FOREST_CELLS = 8칸)의 배수: NEAR1 - NEAR0 도 8의 배수
const ZOOM_MAX = 1.8;
const DRAG_PX = 10;
/**
 * 무늬(TileSprite) 하나의 실제 크기 상한. Phaser 의 TileSprite 는 보이는 크기만큼 캔버스를 따로 만든다 (WebGL 에선 쓰지도 않는다).
 * 숲·들판처럼 1만 px 이 넘는 무늬를 그대로 만들면 캔버스만 900MB 가 넘어 아이폰 Safari 가 페이지를 죽이고 다시 연다 (들어가다 다시 들어가기를 되풀이)
 * → 작게 만들고 setScale 로 키워 깐다. 무늬 반복 수·위치는 같다
 */
const TILE_MAX = 512;
function fitTile(t: Phaser.GameObjects.TileSprite, w: number, h: number, tileScale = 1) {
  const s = Math.max(1, Math.ceil(Math.max(w, h) / TILE_MAX));
  // 크기는 정수로 (Phaser 는 캔버스 크기와 this.width 가 다르면 매 프레임 캔버스를 다시 만든다). 남는 몫은 가로·세로 배율로 따로 맞춘다
  const sw = Math.max(1, Math.ceil(w / s));
  const sh = Math.max(1, Math.ceil(h / s));
  return t.setSize(sw, sh).setScale(w / sw, h / sh).setTileScale((tileScale * sw) / w, (tileScale * sh) / h);
}

const mmss = (ms: number) => {
  const s = Math.max(0, Math.ceil(ms / 1000));
  if (s >= 3600) return `${Math.floor(s / 3600)}시간 ${Math.floor((s % 3600) / 60)}분`;
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

/** 움직임 줄이기 설정 (수확 통통 · 나비 · 구름 그림자를 뺀다) */
const CALM = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

export class VillageScene extends Phaser.Scene {
  private hooks!: SceneHooks;
  private unit = 1;
  private zoom = 0.82;
  private ground!: Phaser.GameObjects.Graphics;
  /** 땅 위: 바닥 무늬(그림 파일) · 체크 무늬와 외곽선 */
  /** 마당 흙 무늬 (tile-yard) */
  private yard: Phaser.GameObjects.TileSprite | null = null;
  /** 마을 어귀에서 밖으로 나가는 흙길 (같은 무늬) */
  private lane: Phaser.GameObjects.TileSprite | null = null;
  /** 땅 둘레의 돌담 · 발치의 풀 */
  private fence!: Phaser.GameObjects.Container;
  /** 다음 확장으로 열릴 땅 (지금 땅을 한 칸 두른 띠): 우거진 풀밭 무늬 tile-locked · 자물쇠 팻말 g-lock */
  private locked!: Phaser.GameObjects.Container;
  private lockSigns!: Phaser.GameObjects.Container;
  /** 놓을 자리를 고르는 동안에만 보이는 칸 금 */
  private gridHint!: Phaser.GameObjects.Graphics;
  private groundTop!: Phaser.GameObjects.Graphics;
  /** 그림 파일로 불러온 텍스처 이름 */
  private files = new Set<string>();
  private artUrls?: ReadonlyMap<string, string>;
  private artKeys?: readonly string[];
  /** 뒤에서 받는 그림: 급한 것(지금 화면에 쓰는 것 — 코드 그림으로 대신 보이는 중) · 차례로 받을 나머지 · 받는 중 · 못 받은 것 */
  private artHot: string[] = [];
  private artCold: string[] = [];
  private artBusy = new Set<string>();
  private artFailed = new Set<string>();
  /** 그림 하나가 들어오거나 실패할 때마다 (ensureArt 의 기다림) */
  private artWaiters = new Set<() => void>();
  private artGone = false;
  private onProgress?: (p: number) => void;
  private onReady?: () => void;
  /** 하늘 색 (마을 전체에 곱하기로 덮는다) · 등불의 세기 */
  private tint!: Phaser.GameObjects.Rectangle;
  private glowLevel = 0;
  private ambient: Phaser.GameObjects.Container | null = null;
  private trees!: Phaser.GameObjects.Container;
  private landStage = -1;
  private views = new Map<string, View>();
  /** 수확을 보내고 답을 기다리는 건물 (방울을 숨긴다) */
  private pending = new Set<string>();
  /** 구경 중 서리할 수 있는 건물 → 노린 자원 (null 이면 서리 방울 없음. 163) */
  private seoriMap: Map<string, string> | null = null;
  private zodiacUrl: (id: string) => string = () => '';
  private sideUrl: (id: string) => string = () => '';
  private walkers = new Map<ResidentId, Walker>();
  private loading = new Set<string>();
  /** 못 읽은 옆모습 시트 (다시 묻지 않고 전신 그림으로) */
  private failed = new Set<string>();
  /** 아직 마을에 나타나지 않은 주민에게 줄 폴짝 (이사 환영은 상태가 바뀐 뒤에 주민이 생긴다) */
  private cheerSoon = new Set<ResidentId>();
  /** 요괴 습격 (자리 잡기 · 싸움 다시 보기) */
  raid: Raid | null = null;
  /** 어귀에 온 손님 */
  private guest: { id: string; box: Phaser.GameObjects.Container; img: Phaser.GameObjects.Image | null } | null = null;
  /** 다투는 두 주민이 다음에 말할 때까지 (ms) · 말할 차례 */
  private quarrelIn = 3000;
  private quarrelB = false;
  private tick = 0;
  private dueAsked = 0;

  // 놓을 자리 고르기
  private place: { type: BuildingType; movingId: string | null; x: number; y: number; ok: boolean } | null = null;
  private ghost!: Phaser.GameObjects.Container;
  private ghostTile!: Phaser.GameObjects.Graphics;
  private ghostImg!: Phaser.GameObjects.Image;

  // 손가락
  private down: { x: number; y: number; scrollX: number; scrollY: number; mode: 'none' | 'pan' | 'harvest' | 'ghost'; moved: boolean; gx: number; gy: number } | null = null;
  private pinch: { dist: number; zoom: number } | null = null;

  constructor() {
    super('village');
  }

  init(data: SceneData) {
    this.hooks = data.hooks;
    this.unit = data.unit;
    this.zodiacUrl = data.zodiacUrl;
    this.sideUrl = data.sideUrl;
    this.artUrls = data.artUrls;
    this.artKeys = data.artKeys;
    this.onProgress = data.onProgress;
    this.onReady = data.onReady;
  }

  preload() {
    const base = `${import.meta.env.BASE_URL}art/`;
    this.load.on('filecomplete', (key: string) => this.files.add(key));
    // 못 불러온 그림은 코드 그림으로 채운다 (makeTextures)
    // 처음에 못 받은 건물 그림은 다시 묻지 않는다 (예전처럼 코드 그림. 뒤에서 받기 · artKey 가 거른다)
    this.load.on('loaderror', (file: Phaser.Loader.File) => void (ART_SET.has(file.key) && this.artFailed.add(file.key)));
    if (this.onProgress) this.load.on('progress', this.onProgress);
    for (const k of this.artKeys ?? ART_FILES) this.load.image(k, this.artUrls?.get(k) ?? `${base}${k}.png`);
  }

  create() {
    if (this.onProgress) this.load.off('progress', this.onProgress);
    makeTextures(this, this.files);
    const big = (GRID_MAX + 120) * CELL;
    this.tint = this.add.rectangle(-60 * CELL, -60 * CELL, big, big, 0xffffff, 0).setOrigin(0, 0).setDepth(70000).setBlendMode(Phaser.BlendModes.MULTIPLY);
    // 숲 무늬: 무늬 한 장의 경계가 NEAR0 에 맞게 깐다 (무늬 속 나무는 가장자리에 걸치지 않는다)
    const f0 = (NEAR0 - FOREST_PAD) * CELL;
    const fw = (NEAR1 - NEAR0 + FOREST_PAD * 2) * CELL;
    // 땅 밖 들판 무늬 (SpriteCook tile-meadow, 384px = 4칸 한 장): 숲 무늬와 땅 둘레 아래에 깐다
    if (this.files.has('tile-meadow')) {
      fitTile(this.add.tileSprite(f0, f0, 1, 1, 'tile-meadow').setOrigin(0, 0).setDepth(-12), fw, fw);
      // 숲 무늬는 땅 둘레(한 그루씩 찍는 곳)를 비운 네 띠로 깐다. 띠의 시작이 무늬 한 장(8칸)의 배수라 무늬가 이어진다
      const p = FOREST_PAD * CELL;
      const n0 = NEAR0 * CELL;
      const nw = (NEAR1 - NEAR0) * CELL;
      for (const [x, y, w, h] of [[f0, f0, fw, p], [f0, n0 + nw, fw, p], [f0, n0, p, nw], [n0 + nw, n0, p, nw]]) {
        fitTile(this.add.tileSprite(x, y, 1, 1, 'forest').setOrigin(0, 0).setDepth(-11), w, h);
      }
    } else fitTile(this.add.tileSprite(f0, f0, 1, 1, 'forest').setOrigin(0, 0).setDepth(-11), fw, fw);
    this.ground = this.add.graphics().setDepth(-10);
    this.groundTop = this.add.graphics().setDepth(-9);
    this.gridHint = this.add.graphics().setDepth(-8.5).setVisible(false);
    this.fence = this.add.container(0, 0).setDepth(-8);
    // 잠긴 땅의 풀밭은 들판 · 숲 위, 마을 땅 아래. 팻말은 돌담 앞
    this.locked = this.add.container(0, 0).setDepth(-10.5);
    this.lockSigns = this.add.container(0, 0).setDepth(-7);
    this.trees = this.add.container(0, 0).setDepth(-5);
    this.ghostTile = this.add.graphics();
    // 그림은 놓기 시작할 때 고른다 (startPlacing). 처음엔 늘 있는 공사 자리 그림 (아직 안 받은 건물 그림을 부르지 않게)
    this.ghostImg = this.add.image(0, 0, 'site-1').setOrigin(0, 1).setAlpha(0.8);
    this.ghost = this.add.container(0, 0, [this.ghostImg, this.ghostTile]).setDepth(50000).setVisible(false);
    this.input.addPointer(2);
    this.input.on('pointerdown', this.onDown, this);
    this.input.on('pointermove', this.onMove, this);
    this.input.on('pointerup', this.onUp, this);
    this.input.on('pointerupoutside', this.onUp, this);
    this.input.on('wheel', (p: Phaser.Input.Pointer, _o: unknown, _dx: number, dy: number) => this.zoomAt(this.zoom * (dy > 0 ? 0.9 : 1.1), p.x, p.y));
    this.addAmbient();
    this.fit();
    this.refresh();
    this.onReady?.();
    this.events.once(Phaser.Scenes.Events.DESTROY, () => {
      this.artGone = true;
      this.artWaiters.clear();
    });
    // 마을에 없는 건물 그림(짓기 목록 · 기념물 · 다른 마을)은 첫 화면이 그려진 뒤 차례로 받는다
    this.time.delayedCall(1500, () => {
      for (const k of ART_FILES) if (!this.hasArt(k) && !this.artFailed.has(k) && !this.artBusy.has(k) && !this.artHot.includes(k)) this.artCold.push(k);
      this.pumpArt();
    });
  }

  // ───────────────────────── 나눠 받는 그림 ─────────────────────────

  /** 그림 파일을 받아 텍스처가 됐다 */
  hasArt(key: string): boolean {
    return this.files.has(key) && this.textures.exists(key);
  }

  /**
   * 텍스처 이름 key 대신 지금 쓸 이름. 그림 파일이 있는데 아직 받지 않았으면 코드 그림을 fb:<key> 에 만들어 그것을 주고, 그 그림을 먼저 받게 한다
   * (받으면 swapArt 가 fb:<key> 를 쓰는 그림을 key 로 바꾼다). 못 불러온 그림은 계속 코드 그림 (예전과 같다)
   */
  artKey(key: string): string {
    if (!ART_SET.has(key) || this.textures.exists(key)) return key;
    const fb = `fb:${key}`;
    if (!this.textures.exists(fb) && !makeFallback(this, key, fb)) return key;
    this.wantArt([key]);
    return fb;
  }

  /** 이 그림들을 먼저 받는다 (지금 받는 중 · 이미 받은 것 · 못 받은 것은 그대로) */
  wantArt(keys: readonly string[]) {
    const add = keys.filter((k) => ART_SET.has(k) && !this.textures.exists(k) && !this.artFailed.has(k) && !this.artBusy.has(k));
    if (!add.length) return;
    const set = new Set(add);
    this.artHot = [...add, ...this.artHot.filter((k) => !set.has(k))];
    this.artCold = this.artCold.filter((k) => !set.has(k));
    this.pumpArt();
  }

  /** 이 그림들이 들어올 때까지 (늦어도 ms) 기다린다. 다른 마을을 보여 주기 전에 */
  ensureArt(keys: readonly string[], ms: number): Promise<void> {
    const want = keys.filter((k) => ART_SET.has(k));
    this.wantArt(want);
    const done = () => this.artGone || want.every((k) => this.textures.exists(k) || this.artFailed.has(k));
    if (done()) return Promise.resolve();
    return new Promise((ok) => {
      const finish = () => {
        clearTimeout(timer);
        this.artWaiters.delete(check);
        ok();
      };
      const check = () => void (done() && finish());
      const timer = setTimeout(finish, ms);
      this.artWaiters.add(check);
    });
  }

  /** 급한 것부터 받는다. 한꺼번에 급한 것은 6장까지, 차례로 받을 나머지는 2장까지 (첫 화면 · 손으로 하는 일의 회선을 덜 차지하게) */
  private pumpArt() {
    while (!this.artGone) {
      const hot = this.artHot.length > 0;
      if (this.artBusy.size >= (hot ? 6 : 2)) return;
      const key = hot ? this.artHot.shift() : this.artCold.shift();
      if (key === undefined) return;
      if (this.textures.exists(key) || this.artFailed.has(key) || this.artBusy.has(key)) continue;
      this.loadArt(key);
    }
  }

  private loadArt(key: string) {
    this.artBusy.add(key);
    const img = new Image();
    img.decoding = 'async';
    const loaded = new Promise<void>((ok, no) => {
      img.onload = () => ok();
      img.onerror = () => no(new Error(key));
    });
    img.src = artFileUrl(key);
    // decode: 텍스처로 올리기 전에 풀어 둔다 (그리는 프레임이 덜 걸린다)
    void loaded
      .then(() => (typeof img.decode === 'function' ? img.decode().catch(() => undefined) : undefined))
      .then(
        () => {
          if (this.artGone) return;
          if (!this.textures.exists(key)) {
            this.textures.addImage(key, img);
            this.files.add(key);
          }
          this.swapArt(key);
        },
        () => void this.artFailed.add(key),
      )
      .finally(() => {
        this.artBusy.delete(key);
        if (this.artGone) return;
        for (const w of [...this.artWaiters]) w();
        this.pumpArt();
      });
  }

  /** 코드 그림(fb:<key>)으로 대신 보이던 그림을 받은 그림으로 바꾼다. 보이는 크기 · 원점 · 뒤집기는 그대로 (둘 다 같은 칸에 setDisplaySize 로 맞춘 그림) */
  private swapArt(key: string) {
    const fb = `fb:${key}`;
    if (!this.textures.exists(fb)) return;
    const swap = (img: Phaser.GameObjects.Image) => {
      if (img.texture.key !== fb) return;
      const w = img.displayWidth;
      const h = img.displayHeight;
      img.setTexture(key).setDisplaySize(w, h);
    };
    for (const v of this.views.values()) swap(v.img);
    if (this.ghostImg) swap(this.ghostImg);
    this.textures.remove(fb);
  }

  // ───────────────────────── 밖에서 부르는 것 ─────────────────────────

  /** 땅 전체가 화면 너비에 들어오게 맞춘다 (처음 들어올 때 · 땅을 넓혔을 때) */
  fit() {
    const { x0, size } = landRect(this.hooks.state().profile.landStage);
    const c = (x0 + size / 2) * CELL;
    const cam = this.cameras.main;
    // 위 HUD · 아래 메뉴가 가리는 몫 (못 재거나 이상하면 0 = 화면 전체 기준, 예전 그대로)
    const ins = this.hooks.insets?.() ?? null;
    const ok = !!ins && ins.top >= 0 && ins.bottom >= 0 && ins.top + ins.bottom < 0.8;
    const top = ok ? ins.top : 0;
    const bottom = ok ? ins.bottom : 0;
    // 너비에 맞추되, 보이는 높이(HUD · 메뉴 사이)에도 땅이 들어오게
    const span = (size + 1.5) * CELL; // 땅 + 울타리 + 가운데를 0.4칸 위로 잡는 몫
    const byH = ((1 - top - bottom) * cam.height) / (this.unit * span);
    this.zoom = Math.max(ZOOM_MIN, Math.min(0.82, 720 / span, byH));
    cam.setZoom(this.unit * this.zoom);
    // 보이는 영역의 가운데에 땅 가운데가 오게: 화면 가운데에서 (위 - 아래)/2 만큼 내린 자리
    const shift = (((top - bottom) / 2) * cam.height) / cam.zoom;
    cam.centerOn(c, c - CELL * 0.4 - shift);
  }

  /** 화면 크기가 바뀌었다 */
  setUnit(unit: number) {
    this.unit = unit;
    this.cameras.main.setZoom(this.unit * this.zoom);
    this.clampCamera();
  }

  /** 서버가 준 새 상태로 다시 그린다 */
  refresh() {
    // create 전(그림을 읽는 중)에 불리면 아무것도 하지 않는다: create 끝의 refresh 가 그린다 (땅 단계만 먼저 적혀 땅이 안 그려지던 문제)
    if (!this.ground) return;
    const s = this.hooks.state();
    if (s.profile.landStage !== this.landStage) {
      const first = this.landStage < 0;
      this.drawGround(s.profile.landStage);
      if (!first) this.fit();
    }
    const seen = new Set<string>();
    for (const b of s.buildings) {
      // 보관함에 든 것은 마을에 없다
      if (b.state === 'stored') continue;
      seen.add(b.id);
      this.syncView(b);
    }
    for (const [id, v] of this.views) {
      if (seen.has(id)) continue;
      // 방울의 흔들림 트윈도 함께 지운다 (구경을 오갈 때마다 쌓이지 않게)
      this.tweens.killTweensOf(v.bubble);
      if (v.fx) this.tweens.killTweensOf(v.fx);
      v.box.destroy();
      v.bubble.destroy();
      v.glow?.destroy();
      this.views.delete(id);
    }
    this.syncWalkers();
    this.syncGuest();
    this.tickViews();
    if (this.place) this.updateGhost();
  }

  /** 구경 중인 마을의 [서리] 방울 (건물 id → 자원). null 이면 없음 */
  setSeori(items: { id: string; res: string }[] | null) {
    this.seoriMap = items ? new Map(items.map((x) => [x.id, x.res])) : null;
    for (const v of this.views.values()) v.label.setVisible(false);
    this.tickViews();
  }

  /** 다른 마을로 바뀌었다 (구경하러 가거나 돌아옴): 주민은 새 마을의 마을 회관 앞에서 다시 나타난다 */
  switchVillage() {
    for (const w of this.walkers.values()) w.box.destroy();
    this.walkers.clear();
    this.cheerSoon.clear();
    this.pending.clear();
  }

  /** 수확 답이 왔다: 방울을 다시 계산하고, 거둔 양을 띄운다 */
  harvested(ids: string[], per: Record<string, number>) {
    for (const id of ids) this.pending.delete(id);
    for (const [id, n] of Object.entries(per)) {
      const b = this.hooks.state().buildings.find((v) => v.id === id);
      if (b && n > 0) {
        this.floatText(b, `+${n}`);
        this.bounce(id);
      }
    }
    this.tickViews();
  }

  /** 거둔 건물이 눌렸다가 통통 (그림만 — 아래를 붙인 채) */
  private bounce(id: string) {
    const img = this.views.get(id)?.img;
    if (!img || CALM || this.tweens.isTweening(img)) return;
    const base = img.scaleY;
    this.tweens.add({ targets: img, scaleY: { from: base * 0.84, to: base }, duration: 380, ease: 'Back.easeOut', onComplete: () => img.setScale(img.scaleX, base) });
  }

  /**
   * 마을의 작은 생기 (화면만): 나비 몇 마리와 천천히 지나가는 구름 그림자. 밤 · 습격 중에는 숨는다.
   * 움직임 줄이기 설정이면 만들지 않는다
   */
  private addAmbient() {
    if (CALM) return;
    const land = () => landRect(this.hooks.state().profile.landStage);
    this.ambient = this.add.container(0, 0).setDepth(65000);
    // 구름 그림자 둘
    for (let i = 0; i < 2; i++) {
      const { x0, size } = land();
      const sh = this.add.ellipse((x0 - 4) * CELL, (x0 + size * (0.25 + i * 0.45)) * CELL, CELL * 5, CELL * 2.2, 0x1a2a4a, 0.07);
      this.ambient.add(sh);
      const drift = () => {
        const l = land();
        sh.setPosition((l.x0 - 5) * CELL, (l.x0 + l.size * (0.1 + Math.random() * 0.8)) * CELL);
        this.tweens.add({ targets: sh, x: (l.x0 + l.size + 5) * CELL, duration: 50000 + Math.random() * 20000, delay: i * 9000, onComplete: drift });
      };
      drift();
    }
    // 나비 셋: 날개 두 장이 팔랑, 몇 초마다 가까운 곳으로 옮겨 간다
    const tints = [COLOR.white, COLOR.primary, COLOR.pink];
    for (let i = 0; i < 3; i++) {
      const wingL = this.add.ellipse(-6, 0, 12, 15, tints[i]).setStrokeStyle(2, COLOR.outline);
      const wingR = this.add.ellipse(6, 0, 12, 15, tints[i]).setStrokeStyle(2, COLOR.outline);
      const { x0, size } = land();
      const fly = this.add.container((x0 + Math.random() * size) * CELL, (x0 + Math.random() * size) * CELL, [wingL, wingR]);
      this.ambient.add(fly);
      this.tweens.add({ targets: [wingL, wingR], scaleX: 0.25, duration: 150, yoyo: true, repeat: -1, ease: 'Sine.easeInOut' });
      const hop = () => {
        const l = land();
        const lo = l.x0 * CELL, hi = (l.x0 + l.size) * CELL;
        const x = Phaser.Math.Clamp(fly.x + (Math.random() - 0.5) * CELL * 5, lo, hi);
        const y = Phaser.Math.Clamp(fly.y + (Math.random() - 0.5) * CELL * 4, lo, hi);
        this.tweens.add({ targets: fly, x, y, duration: 2200 + Math.random() * 1800, delay: Math.random() * 1200, ease: 'Sine.easeInOut', onComplete: hop });
      };
      hop();
    }
  }

  floatText(b: Building, text: string) {
    const d = BUILDING[b.type];
    const t = this.add
      .text((b.x + d.w / 2) * CELL, b.y * CELL - 6, text, { fontFamily: FONT, fontSize: '34px', color: css(COLOR.white), stroke: css(COLOR.outline), strokeThickness: 7 })
      .setOrigin(0.5, 1)
      .setDepth(60000)
      .setResolution(2);
    // 오르기와 사라지기를 나눈다: 한 트윈(easeOut)이면 0.3초 만에 거의 투명해져 숫자를 읽을 수 없었다
    this.tweens.add({ targets: t, y: t.y - 70, duration: 1100, ease: 'Cubic.easeOut' });
    this.tweens.add({ targets: t, alpha: { from: 1, to: 0 }, delay: 650, duration: 450, ease: 'Quad.easeIn', onComplete: () => t.destroy() });
  }

  // ───────────────────────── 주민 ─────────────────────────

  /** 이사 온 주민마다 걸어 다니는 그림 하나 */
  private syncWalkers() {
    const s = this.hooks.state();
    // 탐험 간 주민은 마을에 없다
    const away = s.profile.fun.trip?.crew ?? [];
    const here = s.residents.filter((r) => !away.includes(r.id));
    const { x0, size } = landRect(s.profile.landStage);
    // 떠난 주민 (다른 마을을 구경하러 갔다 올 때)
    for (const [id, w] of this.walkers) {
      if (here.some((r) => r.id === id)) continue;
      w.box.destroy();
      this.walkers.delete(id);
    }
    for (const r of here) {
      let w = this.walkers.get(r.id);
      if (!w) {
        // 땅 안의 아무 빈 곳에서 나타난다 (빈 곳을 못 찾으면 마을 회관 앞)
        const hall = s.buildings.find((b) => b.type === 'hall');
        const { x, y } = this.randomSpot() ?? {
          x: ((hall?.x ?? x0 + size / 2) + 1) * CELL + (this.walkers.size % 5) * 26 - 52,
          y: ((hall?.y ?? x0 + size / 2) + 2.4) * CELL,
        };
        const mark = this.add.text(0, -WALK_H - 4, '!', { fontFamily: FONT, fontSize: '30px', color: css(COLOR.white), backgroundColor: css(COLOR.pink), padding: { x: 10, y: 0 } }).setOrigin(0.5, 1).setResolution(2).setVisible(false);
        const bubble = this.add
          .text(0, -WALK_H - 8, '', { fontFamily: FONT, fontSize: '24px', color: css(COLOR.ink), backgroundColor: css(COLOR.white), padding: { x: 10, y: 6 }, align: 'center', wordWrap: { width: 300 } })
          .setOrigin(0.5, 1)
          .setResolution(2)
          .setVisible(false);
        const box = this.add.container(x, y, [mark, bubble]);
        w = { box, img: null, sheet: false, workX: null, joy: 0, anim: 0, mark, bubble, x, y, tx: x, ty: y, head: Math.random() * Math.PI * 2, spd: 0, faceL: Math.random() < 0.5, via: [], rest: 400 + this.walkers.size * 300, step: 0, sayLeft: 0 };
        if (this.cheerSoon.delete(r.id)) w.joy = JOY_MS;
        this.walkers.set(r.id, w);
        box.setVisible(!this.raid);
        this.loadWalker(r.id);
      }
      w.mark.setVisible(s.requests.some((q) => q.state === 'open' && q.resident === r.id) && w.sayLeft <= 0);
    }
  }

  /** 옆모습 시트를 제대로 읽었나 (5×2 = 10칸. frameTotal 에는 통째 칸 __BASE 가 하나 더 있다) */
  private sideOk(key: string) {
    return this.textures.exists(key) && this.textures.get(key).frameTotal - 1 >= 10;
  }

  /**
   * 주민 그림을 받아 붙인다: 공용 옆모습 동작 시트(side-<id>). 못 받으면 전신 그림 한 장(z-<id>)으로 돌아간다
   * (그것도 못 받으면 그림 없이 표시만 남는다)
   */
  private loadWalker(id: ResidentId) {
    const side = `side-${id}`;
    const full = `z-${id}`;
    // 그림이 오기 전에 주민이 떠났다 다시 와도(구경 오가기) 그때의 주민에게 붙인다
    const attach = () => {
      const w = this.walkers.get(id);
      if (!w || w.img) return;
      let img: Phaser.GameObjects.Image;
      if (this.sideOk(side)) {
        img = this.add.image(0, 0, side, SIDE.idle).setOrigin(0.5, SIDE_FEET / SIDE_CELL).setScale(sideScale(id));
        w.sheet = true;
      } else if (this.textures.exists(full)) {
        img = this.add.image(0, 0, full).setOrigin(0.5, 0.96);
        img.setDisplaySize((WALK_H * img.width) / img.height, WALK_H);
      } else return;
      w.img = img;
      w.box.addAt(img, 0);
      this.raid?.heroReady(id);
    };
    const loadFull = () => {
      if (this.textures.exists(full)) return attach();
      if (this.loading.has(full)) return;
      this.loading.add(full);
      this.load.once(`filecomplete-image-${full}`, () => {
        this.loading.delete(full);
        attach();
      });
      this.load.image(full, this.zodiacUrl(id));
      this.load.start();
    };
    if (this.sideOk(side)) return attach();
    if (this.failed.has(side)) return loadFull();
    if (this.loading.has(side)) return;
    this.loading.add(side);
    const doneEvent = `filecomplete-spritesheet-${side}`;
    const onError = (file: Phaser.Loader.File) => {
      if (file.key !== side) return;
      this.load.off('loaderror', onError);
      this.load.off(doneEvent);
      this.loading.delete(side);
      this.failed.add(side);
      loadFull();
    };
    this.load.on('loaderror', onError);
    this.load.once(doneEvent, () => {
      this.load.off('loaderror', onError);
      this.loading.delete(side);
      if (this.sideOk(side)) return attach();
      this.failed.add(side);
      loadFull();
    });
    this.load.spritesheet(side, this.sideUrl(id), { frameWidth: SIDE_CELL, frameHeight: SIDE_CELL });
    this.load.start();
  }

  /** 기쁜 일: 주민이 폴짝 뛴다 (id 가 없으면 모두). 아직 마을에 나타나지 않은 주민은 나타날 때 뛴다 */
  cheer(id?: ResidentId) {
    if (!id) {
      for (const w of this.walkers.values()) w.joy = JOY_MS;
      return;
    }
    const w = this.walkers.get(id);
    if (w) w.joy = JOY_MS;
    else this.cheerSoon.add(id);
  }

  /** 떠돌이 손님: 마을 어귀(땅 아래 가운데)에 서 있다 */
  private syncGuest() {
    const s = this.hooks.state();
    const g = s.profile.fun.guest;
    const id = g && g.until > this.hooks.now() && !this.raid ? g.id : null;
    if (this.guest && this.guest.id !== id) {
      this.tweens.killTweensOf(this.guest.box.list);
      this.guest.box.destroy();
      this.guest = null;
    }
    const { x0, size } = landRect(s.profile.landStage);
    const x = (x0 + size / 2) * CELL;
    const y = (x0 + size) * CELL + 34;
    if (this.guest) return void this.guest.box.setPosition(x, y).setDepth(y);
    if (!id) return;
    const mark = this.add.text(0, -118, '손님', { fontFamily: FONT, fontSize: '26px', color: css(COLOR.white), backgroundColor: css(COLOR.pink), padding: { x: 10, y: 2 } }).setOrigin(0.5, 1).setResolution(2);
    const box = this.add.container(x, y, [mark]).setDepth(y);
    const me = (this.guest = { id, box, img: null as Phaser.GameObjects.Image | null });
    this.tweens.add({ targets: mark, y: -126, duration: 700, yoyo: true, repeat: -1, ease: 'Sine.easeInOut' });
    const key = `guest-${id}`;
    const attach = () => {
      if (this.guest !== me || me.img || !this.textures.exists(key)) return;
      me.img = this.add.image(0, 0, key).setOrigin(0.5, 0.96).setDisplaySize(112, 112);
      box.addAt(me.img, 0);
    };
    if (this.textures.exists(key)) return attach();
    this.load.once(`filecomplete-image-${key}`, attach);
    if (this.loading.has(key)) return;
    this.loading.add(key);
    this.load.image(key, artFileUrl(key));
    this.load.start();
  }
  private guestAt(px: number, py: number): boolean {
    if (!this.guest) return false;
    const p = this.worldAt(px, py);
    const { x, y } = this.guest.box;
    // 땅 안쪽으로 올라온 윗몸은 거기 건물이 없을 때만 (땅 끝 = 발 − 34)
    return Math.abs(p.x - x) < 56 && p.y > y - 156 && p.y < y + 14 && (p.y > y - 34 || !this.buildingAt(px, py));
  }

  /** 다투는 두 주민이 번갈아 한마디씩 */
  private tickQuarrel(dt: number) {
    const q = this.hooks.state().profile.fun.quarrel;
    if (!q || this.raid || this.place || q.until <= this.hooks.now()) return;
    this.quarrelIn -= dt;
    if (this.quarrelIn > 0) return;
    const k = QUARRELS[q.k];
    this.say(this.quarrelB ? q.b : q.a, `💢 ${this.quarrelB ? k.b : k.a}`);
    this.quarrelIn = this.quarrelB ? 9000 : 3000;
    this.quarrelB = !this.quarrelB;
  }

  // ───────────────────────── 요괴 습격 ─────────────────────────

  startRaid(stage: number, posts: Post[], hooks: Omit<RaidHooks, 'heroArt'>) {
    this.raid?.destroy();
    this.raid = new Raid(this, {
      ...hooks,
      heroArt: (id) => {
        if (this.sideOk(`side-${id}`)) return this.add.image(0, 0, `side-${id}`, SIDE.idle).setOrigin(0.5, SIDE_FEET / SIDE_CELL).setScale(sideScale(id));
        if (!this.textures.exists(`z-${id}`)) return null;
        const img = this.add.image(0, 0, `z-${id}`).setOrigin(0.5, 0.96);
        return img.setDisplaySize((WALK_H * img.width) / img.height, WALK_H);
      },
    }, stage, landRect(this.hooks.state().profile.landStage), posts);
    for (const w of this.walkers.values()) w.box.setVisible(false);
    this.refresh();
    this.fit();
  }
  endRaid() {
    if (!this.raid) return;
    this.raid.destroy();
    this.raid = null;
    for (const w of this.walkers.values()) w.box.setVisible(true);
    this.refresh();
  }

  /** 주민이 한마디 한다 (2.8초) */
  say(id: ResidentId, text: string) {
    const w = this.walkers.get(id);
    if (!w) return;
    w.bubble.setText(text).setVisible(true);
    w.mark.setVisible(false);
    w.sayLeft = 2800;
    w.rest = Math.max(w.rest, 2800);
    w.spd = 0;
  }

  /** 그 칸에 서 있는 건물 (길은 밟고 다닌다 · 보관함은 없다) */
  private occupied(cx: number, cy: number): Building | null {
    for (const b of this.hooks.state().buildings) {
      const d = BUILDING[b.type];
      if (b.state === 'stored' || d.kind === 'road') continue;
      if (cx >= b.x && cx < b.x + d.w && cy >= b.y && cy < b.y + d.h) return b;
    }
    return null;
  }

  /** 땅 안에서 건물이 없는 아무 자리 (못 찾으면 null) */
  private randomSpot(): { x: number; y: number } | null {
    const { x0, size } = landRect(this.hooks.state().profile.landStage);
    const lo = x0 * CELL + 30;
    const hi = (x0 + size) * CELL - 30;
    for (let i = 0; i < 40; i++) {
      const x = lo + Math.random() * (hi - lo);
      const y = lo + 40 + Math.random() * (hi - lo - 40);
      if (!this.occupied(Math.floor(x / CELL), Math.floor(y / CELL))) return { x, y };
    }
    return null;
  }

  /** 다음에 갈 곳: 일터가 있으면 그 둘레, 없으면 땅 안의 아무 곳. 건물 칸 위에는 서지 않는다 (누르면 건물이 눌리게) */
  private nextSpot(id: ResidentId, w: Walker) {
    const s = this.hooks.state();
    const { x0, size } = landRect(s.profile.landStage);
    const lo = x0 * CELL + 30;
    const hi = (x0 + size) * CELL - 30;
    const at = workplace(s, id);
    const near = !!at && Math.random() < 0.75;
    for (let i = 0; i < 24; i++) {
      if (near && at && i < 12) {
        const d = BUILDING[at.type];
        w.tx = (at.x + d.w / 2) * CELL + (Math.random() - 0.5) * (d.w + 1.4) * CELL;
        w.ty = (at.y + d.h) * CELL + 14 + Math.random() * 50;
        w.workX = (at.x + d.w / 2) * CELL;
      } else {
        w.workX = null;
        w.tx = lo + Math.random() * (hi - lo);
        w.ty = lo + Math.random() * (hi - lo);
      }
      w.tx = Math.max(lo, Math.min(hi, w.tx));
      w.ty = Math.max(lo + 40, Math.min(hi, w.ty));
      if (this.occupied(Math.floor(w.tx / CELL), Math.floor(w.ty / CELL))) continue;
      // 건물 칸을 돌아가는 길 (곧게 가면 건물 뒤에 숨거나 지붕 위로 지나갔다). 막혀 못 가면 다른 곳을 고른다
      const route = gridRoute({ x: w.x, y: w.y }, { x: w.tx, y: w.ty }, CELL, (cx, cy) => !!this.occupied(cx, cy), { x0, y0: x0, x1: x0 + size, y1: x0 + size });
      if (!route) {
        // 막 지은 건물 칸 한가운데에 갇혀 사방이 막혔으면 예전처럼 곧게 걸어 나온다 (그 자리에 계속 서 있지 않게)
        if (this.occupied(Math.floor(w.x / CELL), Math.floor(w.y / CELL))) {
          w.via = [];
          return;
        }
        continue;
      }
      const first = route.shift()!;
      w.tx = first.x;
      w.ty = first.y;
      w.via = route;
      return;
    }
    // 빈 칸이 없으면 그 자리에 선다
    w.tx = w.x;
    w.ty = w.y;
    w.via = [];
    w.workX = null;
  }

  private moveWalkers(dt: number) {
    for (const [id, w] of this.walkers) {
      if (w.sayLeft > 0) {
        w.sayLeft -= dt;
        if (w.sayLeft <= 0) {
          w.bubble.setVisible(false);
          w.mark.setVisible(this.hooks.state().requests.some((q) => q.state === 'open' && q.resident === id));
        }
      }
      if (w.rest > 0) {
        w.rest -= dt;
        if (w.rest <= 0) this.nextSpot(id, w);
      } else {
        // 지나갈 점 가까이 오면 다음 점으로 (멈추지 않고 이어 걷는다)
        if (w.via.length && Math.hypot(w.tx - w.x, w.ty - w.y) < 18) {
          const n = w.via.shift()!;
          w.tx = n.x;
          w.ty = n.y;
        }
        const arrived = stepWalk(w, dt, WALK_SPEED);
        if (arrived && w.via.length) {
          const n = w.via.shift()!;
          w.tx = n.x;
          w.ty = n.y;
        } else if (arrived) {
          // 일터 앞이면 건물 쪽을 보고 조금 더 오래 일한다
          const work = w.workX !== null && w.sheet;
          w.rest = work ? 2600 + Math.random() * 3400 : 1200 + Math.random() * 3200;
          w.anim = 0;
          if (work && Math.abs(w.workX! - w.x) > 6) w.faceL = w.workX! < w.x;
        } else {
          // 발걸음은 빠르기만큼 (천천히 출발할 때는 걸음도 느리게)
          w.step += (dt * w.spd) / WALK_SPEED;
          w.faceL = faceLeft(w, w.faceL);
        }
      }
      if (w.img && w.img.flipX !== w.faceL) w.img.setFlipX(w.faceL);
      if (w.img && w.sheet) {
        this.poseWalker(w, dt);
        continue;
      }
      // 전신 그림 한 장 (시트를 못 읽었을 때): 통통 걷기 · 기울이기
      const hop = w.rest > 0 ? 0 : Math.abs(Math.sin(w.step / 130)) * 7;
      const jump = w.joy > 0 ? Math.sin(Math.PI * (1 - w.joy / JOY_MS)) * JOY_H : 0;
      w.joy = Math.max(0, w.joy - dt);
      w.box.setPosition(w.x, w.y - hop - jump).setDepth(w.y);
      if (w.img) w.img.setAngle(w.rest > 0 ? 0 : Math.sin(w.step / 130) * 5);
    }
  }

  /** 옆모습 시트의 칸 고르기: 걷기 = run1~4 · 쉬기 = idle · 일터 앞 = attack ↔ idle (망치질) · 기쁨 = jumpUp → jumpDown */
  private poseWalker(w: Walker, dt: number) {
    const img = w.img!;
    let frame: number = SIDE.idle;
    let lift = 0;
    if (w.joy > 0) {
      const t = 1 - w.joy / JOY_MS;
      w.joy = Math.max(0, w.joy - dt);
      lift = Math.sin(Math.PI * t) * JOY_H;
      frame = t < 0.5 ? SIDE.jumpUp : SIDE.jumpDown;
    } else if (w.rest <= 0) {
      frame = SIDE.run[Math.floor(w.step / WALK_FRAME_MS) % SIDE.run.length];
    } else if (w.workX !== null && w.sayLeft <= 0) {
      w.anim += dt;
      frame = w.anim % WORK_MS < WORK_HIT_MS ? SIDE.attack : SIDE.idle;
    }
    if (String(img.frame.name) !== String(frame)) img.setFrame(frame);
    w.box.setPosition(w.x, w.y - lift).setDepth(w.y);
  }

  /** 그 점 가까이에 있는 주민. 건물 칸 위를 지나가는 주민은 뺀다 (그때는 건물이 눌린다) */
  private walkerAt(px: number, py: number): ResidentId | null {
    const p = this.worldAt(px, py);
    let best: ResidentId | null = null;
    let bestD = 36;
    for (const [id, w] of this.walkers) {
      if (this.occupied(Math.floor(w.x / CELL), Math.floor(w.y / CELL))) continue;
      const d = Math.hypot(p.x - w.x, p.y - (w.y - WALK_H / 2));
      if (d < bestD) {
        bestD = d;
        best = id;
      }
    }
    return best;
  }

  /** 주민이 화면(CSS 픽셀)의 어디에 있나 (점검용) */
  walkerScreen(id: ResidentId): { x: number; y: number } | null {
    const w = this.walkers.get(id);
    if (!w) return null;
    const cam = this.cameras.main;
    const k = this.scale.displayScale.x || 1;
    return { x: ((w.x - cam.scrollX - cam.width / 2) * cam.zoom + cam.width / 2) / k, y: ((w.y - WALK_H / 2 - cam.scrollY - cam.height / 2) * cam.zoom + cam.height / 2) / k };
  }

  /** 놓을 자리 고르기 시작 (movingId: 옮기는 건물) */
  startPlacing(type: BuildingType, movingId: string | null = null) {
    const s = this.hooks.state();
    let x: number;
    let y: number;
    const moving = movingId ? s.buildings.find((b) => b.id === movingId) : null;
    if (moving && moving.state !== 'stored') {
      x = moving.x;
      y = moving.y;
    } else {
      // 화면 가운데에서 가장 가까운 빈 자리
      const cam = this.cameras.main;
      const c = this.worldAt(cam.width / 2, cam.height / 2);
      const cx = c.x / CELL - 0.5;
      const cy = c.y / CELL - 0.5;
      let best = { x: Math.round(cx), y: Math.round(cy), d: Infinity };
      for (let yy = 0; yy < GRID_MAX; yy++) {
        for (let xx = 0; xx < GRID_MAX; xx++) {
          if (placeError(s, type, xx, yy)) continue;
          const dd = (xx - cx) ** 2 + (yy - cy) ** 2;
          if (dd < best.d) best = { x: xx, y: yy, d: dd };
        }
      }
      x = best.x;
      y = best.y;
    }
    this.place = { type, movingId, x, y, ok: false };
    const d = BUILDING[type];
    const sz = texSize(d.w, d.h);
    this.ghostImg.setTexture(this.artKey(viewKey(type, lookOf(moving?.level ?? 1), moving?.dir))).setDisplaySize(sz.w, sz.h).setFlipX(flipOf(type, moving?.dir)).setPosition(0, d.h * CELL);
    this.ghost.setVisible(true);
    this.gridHint.setVisible(true);
    if (movingId) this.views.get(movingId)?.box.setAlpha(0.25);
    this.updateGhost();
    this.tickViews();
  }

  stopPlacing() {
    if (this.place?.movingId) this.views.get(this.place.movingId)?.box.setAlpha(1);
    this.place = null;
    this.ghost.setVisible(false);
    this.gridHint.setVisible(false);
    this.tickViews();
  }

  get placing() {
    return this.place;
  }

  /** 칸의 한가운데가 화면(CSS 픽셀)의 어디인가 (점검용) */
  cellToScreen(x: number, y: number): { x: number; y: number } {
    const cam = this.cameras.main;
    const px = ((x + 0.5) * CELL - cam.scrollX - cam.width / 2) * cam.zoom + cam.width / 2;
    const py = ((y + 0.5) * CELL - cam.scrollY - cam.height / 2) * cam.zoom + cam.height / 2;
    const k = this.scale.displayScale.x || 1;
    return { x: px / k, y: py / k };
  }

  // ───────────────────────── 그리기 ─────────────────────────

  private drawGround(stage: number) {
    this.landStage = stage;
    const { x0, size } = landRect(stage);
    const g = this.ground.clear();
    // 들판 무늬가 없을 때만 땅 둘레를 단색으로 덮는다 (숲 무늬 속 나무가 둘레에 비치지 않게)
    if (!this.files.has('tile-meadow')) g.fillStyle(MATGO.matDark, 1).fillRect(NEAR0 * CELL, NEAR0 * CELL, (NEAR1 - NEAR0) * CELL, (NEAR1 - NEAR0) * CELL);
    const l = x0 * CELL;
    const w = size * CELL;
    // 땅: 다져진 마당 흙. 둘레로 EDGE 만큼 더 넓혀 돌담이 설 자리를 둔다. 아래쪽은 흙 두께(둑)
    const e0 = l - EDGE;
    const ew = w + EDGE * 2;
    g.fillStyle(COLOR.outline, 1).fillRoundedRect(e0 - 3, e0 - 3, ew + 6, ew + 6 + BANK, 16);
    g.fillStyle(COLOR.inkSoft, 1).fillRoundedRect(e0, e0, ew, ew + BANK - 3, 14);
    // 마을 어귀: 아래 가운데에서 밖으로 나가는 짧은 흙길
    const lx = l + w / 2 - GATE / 2 + 6;
    const lw = GATE - 12;
    const ly = e0 + ew - 20;
    const lh = 20 + BANK + LANE;
    g.fillStyle(COLOR.outline, 1).fillRoundedRect(lx - 3, ly, lw + 6, lh + 3, 16);
    g.fillStyle(COLOR.emptyLine, 1).fillRoundedRect(lx, ly, lw, lh, 14);
    g.fillStyle(COLOR.emptyLine, 1).fillRoundedRect(e0, e0, ew, ew, 14);
    const hasYard = this.files.has('tile-yard');
    if (hasYard) {
      // 무늬 한 장(640px)이 5칸 (무늬 속 조약돌이 칸마다 같은 자리에 오지 않게). 땅이 넓어져도 무늬가 제자리에 있게 시작을 장면 좌표에 맞춘다
      const k = (CELL * 5) / 640;
      const tile = (t: Phaser.GameObjects.TileSprite | null, x: number, y: number, tw: number, th: number) =>
        fitTile(t ?? this.add.tileSprite(0, 0, 1, 1, 'tile-yard').setOrigin(0, 0).setDepth(-9.5), tw, th, k).setPosition(x, y).setTilePosition(x / k, y / k);
      this.yard = tile(this.yard, e0 + 5, e0 + 5, ew - 10, ew - 10);
      this.lane = tile(this.lane, lx + 5, ly, lw - 10, lh - 5);
    }
    // 칸 표시: 밟아 다진 자리처럼 한 칸 건너 옅게 (그림이 없을 때는 또렷한 체크 무늬)
    const top = this.groundTop.clear();
    top.fillStyle(hasYard ? COLOR.panel : COLOR.lineSoft, hasYard ? 0.14 : 1);
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) if ((x + y) % 2 === 0) top.fillRoundedRect(l + x * CELL + 4, l + y * CELL + 4, CELL - 8, CELL - 8, 14);
    // 놓을 자리를 고를 때: 모든 칸의 금
    const hint = this.gridHint.clear().lineStyle(3, COLOR.panel, 0.7);
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) hint.strokeRoundedRect(l + x * CELL + 4, l + y * CELL + 4, CELL - 8, CELL - 8, 14);
    this.drawFence(l, w);
    this.drawLocked(stage, l, w);
    // 땅 밖: 나무 (자리는 좌표로 정해 늘 같다)
    this.trees.removeAll(true);
    for (let y = NEAR0; y < NEAR1; y++) {
      for (let x = NEAR0; x < NEAR1; x++) {
        if (x >= x0 - 1 && x <= x0 + size && y >= x0 - 1 && y <= x0 + size) continue;
        const h = ((x * 73856093) ^ (y * 19349663)) >>> 0;
        if (h % 3 !== 0) continue;
        const n = pickNature(h, this.files);
        if (n) {
          // 그림 파일의 자연물 (나무 · 소나무 · 대나무 · 덤불 · 바위 · 들꽃, 조금 어둡게)
          const img = this.add.image(x * CELL + (h % 17) - 8 + CELL / 2, (y + 1) * CELL + ((h >> 5) % 17) - 8, n.key).setOrigin(0.5, 1).setTint(0xd6e8d6);
          this.trees.add(img.setDisplaySize(CELL * n.size, (CELL * n.size * img.height) / img.width));
        } else this.trees.add(this.add.image(x * CELL + (h % 17) - 8, y * CELL + ((h >> 5) % 17) - 8, 'tree').setOrigin(0, 0).setDisplaySize(CELL, CELL));
      }
    }
  }

  /**
   * 다음 확장으로 열릴 땅: 지금 땅을 한 칸 두른 띠(다음 단계의 땅)에 우거진 풀밭을 깔고 자물쇠 팻말을 세운다.
   * 그림 파일이 없으면 옅은 띠와 테두리만. 끝까지 넓힌 마을에는 없다
   */
  private drawLocked(stage: number, l: number, w: number) {
    this.locked.removeAll(true);
    this.lockSigns.removeAll(true);
    if (stage >= LAND_SIZES.length - 1) return;
    const n0 = l - CELL;
    const nw = w + CELL * 2;
    const g = this.add.graphics();
    this.locked.add(g);
    g.fillStyle(COLOR.outline, 1).fillRoundedRect(n0 - 3, n0 - 3, nw + 6, nw + 6, 18);
    if (this.files.has('tile-locked')) {
      // 무늬 한 장(384px)이 4칸. 지금 땅에 가려지는 가운데는 비우고 네 띠로 깐다 (시작을 장면 좌표에 맞춰 넓혀도 무늬가 제자리)
      const k = (CELL * 4) / 384;
      for (const [x, y, tw, th] of [[n0, n0, nw, CELL], [n0, l + w, nw, CELL], [n0, l, CELL, w], [l + w, l, CELL, w]]) {
        this.locked.add(fitTile(this.add.tileSprite(0, 0, 1, 1, 'tile-locked').setOrigin(0, 0), tw, th, k).setPosition(x, y).setTilePosition(x / k, y / k));
      }
      // 네 귀퉁이를 둥글게 (테두리 색으로 덮는다)
      const c = this.add.graphics().lineStyle(6, COLOR.outline, 1).strokeRoundedRect(n0 - 3, n0 - 3, nw + 6, nw + 6, 18);
      this.locked.add(c);
    } else g.fillStyle(MATGO.matDark, 1).fillRoundedRect(n0, n0, nw, nw, 16).fillStyle(COLOR.outline, 0.25).fillRoundedRect(n0, n0, nw, nw, 16);
    if (!this.files.has('g-lock')) return;
    // 팻말: 위 · 양옆 가운데, 아래는 어귀 흙길을 피해 양쪽에 (돌담에 가리지 않는 띠의 바깥쪽)
    const mid = l + w / 2;
    const side = Math.min(w / 4, CELL * 2.5);
    for (const [x, y] of [[mid, l - 44], [l - 70, mid + 30], [l + w + 70, mid + 30], [mid - side, l + w + CELL + 8], [mid + side, l + w + CELL + 8]]) {
      this.lockSigns.add(this.add.image(x, y, 'g-lock').setOrigin(0.5, 1).setDisplaySize(88, 88));
    }
  }

  /** 땅 둘레의 돌담: 위 · 아래는 앞에서 본 토막, 양옆은 돌무더기를 위에서 아래로 겹쳐 쌓는다. 아래 가운데는 마을 어귀로 비운다 */
  private drawFence(l: number, w: number) {
    const f = this.fence;
    f.removeAll(true);
    const has = (k: string) => this.files.has(k);
    const hash = (a: number, b: number) => (((a * 73856093) ^ (b * 19349663)) >>> 0) % 1000;
    const put = (key: string, x: number, y: number, dw: number) => {
      const img = this.add.image(x, y, key).setOrigin(0.5, 1);
      f.add(img.setDisplaySize(dw, (dw * img.height) / img.width));
    };
    const top = l - 6; // 위 돌담의 발
    const bot = l + w + EDGE + WALL_H - 10; // 아래 돌담의 발 (맨 아래 칸을 가리지 않게 땅 밖으로 내린다)
    // 돌담의 왼쪽 · 오른쪽 끝 (양옆 돌담이 첫 칸 · 끝 칸을 가리지 않게 땅 밖에 선다)
    const x0 = l - EDGE - 18;
    const x1 = l + w + EDGE + 18;
    const gate = l + w / 2;
    if (has('w-wall-1') && has('w-wall-2') && has('w-post')) {
      const n = Math.max(2, Math.round((x1 - x0) / WALL_W));
      const sw = (x1 - x0) / n;
      const row = (y: number, door: boolean) => {
        for (let i = 0; i < n; i++) {
          const cx = x0 + sw * (i + 0.5);
          if (door && Math.abs(cx - gate) < GATE / 2 + sw / 2 - 6) continue;
          put(hash(i, y) % 3 === 0 ? 'w-wall-2' : 'w-wall-1', cx, y, sw + 4);
        }
      };
      row(top, false);
      // 양옆: 위에서 아래로 (아래 것이 위 것을 덮는다)
      const m = Math.max(2, Math.round((bot - top) / 26));
      for (let i = 1; i < m; i++) {
        const y = top + ((bot - top) * i) / m;
        put('w-post', x0 + 19 + (hash(i, 1) % 5) - 2, y, 38);
        put('w-post', x1 - 19 + (hash(i, 2) % 5) - 2, y, 38);
      }
      row(bot, true);
      // 모퉁이 · 어귀 양쪽의 돌무더기
      for (const [x, y] of [[x0 + 20, top + 2], [x1 - 20, top + 2], [x0 + 20, bot + 3], [x1 - 20, bot + 3], [gate - GATE / 2 - 8, bot + 3], [gate + GATE / 2 + 8, bot + 3]]) put('w-post', x, y, 46);
    } else {
      // 그림이 없을 때: 굵은 갈색 외곽선만 (흙 둑은 drawGround 가 그렸다)
      const g = this.add.graphics();
      g.lineStyle(5, COLOR.outline, 1).strokeRoundedRect(l - EDGE, l - EDGE, w + EDGE * 2, w + EDGE * 2, 14);
      f.add(g);
    }
    // 돌담 발치의 풀포기 · 들꽃 · 조약돌 (자리는 좌표로 정해 늘 같다)
    const bits = ['g-tuft', 'g-tuft', 'g-flowers', 'g-pebbles'].filter(has);
    if (!bits.length) return;
    // 마당 안: 칸 모서리에 드문드문 (건물 아래에 깔린다)
    for (let cy = 1; cy * CELL < w; cy++) {
      for (let cx = 1; cx * CELL < w; cx++) {
        const h = hash(Math.round(l / CELL) + cx, Math.round(l / CELL) + cy + 31);
        if (h % 6 !== 0) continue;
        const key = bits[(h >> 2) % bits.length];
        put(key, l + cx * CELL + (h % 13) - 6, l + cy * CELL + ((h >> 4) % 9) + 2, key === 'g-tuft' ? 20 + (h % 7) : 30 + (h % 7));
      }
    }
    const step = CELL / 2;
    for (let i = 0; i * step < w; i++) {
      const at = l + i * step;
      for (const [side, bx, by] of [[0, at, top + 10], [1, at, bot + 10], [2, x0 + 40, at + 30], [3, x1 - 40, at + 30]] as const) {
        const h = hash(Math.round(at), side + 7);
        if (h % 5 > 1) continue;
        const horizontal = side < 2;
        const x = bx + (horizontal ? (h % 37) + 4 : (h % 9) - 4);
        const y = by + (horizontal ? (h % 7) - 3 : (h % 31));
        if (side === 1 && Math.abs(x - gate) < GATE / 2 + 20) continue;
        const key = bits[(h >> 3) % bits.length];
        put(key, x, y, key === 'g-tuft' ? 24 + (h % 8) : 34 + (h % 8));
      }
    }
  }

  private syncView(b: Building) {
    const d = BUILDING[b.type];
    const sig = `${b.type}|${b.level}|${b.x}|${b.y}|${b.state}|${b.dir ?? 0}`;
    let v = this.views.get(b.id);
    if (!v) {
      // 그림은 아래에서 바로 정한다 (늘 있는 공사 자리 그림으로 만들어 둔다 — 안 쓸 모습의 그림을 부르지 않게)
      const img = this.add.image(0, d.h * CELL, `site-${d.w}`).setOrigin(0, 1);
      const bar = this.add.graphics();
      const label = this.add.text((d.w * CELL) / 2, d.h * CELL - 30, '', { fontFamily: FONT, fontSize: '22px', color: css(COLOR.white), stroke: css(COLOR.outline), strokeThickness: 5 }).setOrigin(0.5, 1).setResolution(2);
      // 레벨: 오른쪽 아래 귀퉁이의 작은 동그라미 (그림을 덜 가리게)
      const tag = this.add.graphics();
      tag.fillStyle(COLOR.outline, 1).fillCircle(d.w * CELL - 13, d.h * CELL - 13, 12);
      const badge = this.add.text(d.w * CELL - 13, d.h * CELL - 13, '', { fontFamily: FONT, fontSize: '17px', color: css(COLOR.white) }).setOrigin(0.5, 0.5).setResolution(2);
      const boost = this.add.text(4, d.h * CELL - 4, '▲', { fontFamily: FONT, fontSize: '22px', color: css(COLOR.pink), stroke: css(COLOR.outline), strokeThickness: 5 }).setOrigin(0, 1).setResolution(2).setVisible(false);
      const box = this.add.container(0, 0, [img, bar, label, tag, badge, boost]);
      const bubble = this.add.image(0, 0, bubbleKey(b.type, recipeAt(b)?.out ?? null) ?? 'bubble-rice').setOrigin(0.5, 1).setDisplaySize(BUBBLE, BUBBLE + 10).setVisible(false);
      this.tweens.add({ targets: bubble, angle: { from: -7, to: 7 }, duration: 620, yoyo: true, repeat: -1, ease: 'Sine.easeInOut' });
      v = { box, img, bar, label, badge, tag, boost, bubble, glow: null, fx: null, state: '', sig: '' };
      this.views.set(b.id, v);
    }
    if (v.sig === sig) return;
    v.sig = sig;
    const sz = texSize(d.w, d.h);
    v.img.setTexture(b.state === 'building' ? `site-${d.w}` : this.artKey(viewKey(b.type, lookOf(b.level), b.dir))).setDisplaySize(sz.w, sz.h).setFlipX(b.state !== 'building' && flipOf(b.type, b.dir));
    // 길은 바닥에 깔린다 (다른 것보다 늘 아래)
    v.box.setPosition(b.x * CELL, b.y * CELL).setDepth(d.kind === 'road' ? 1 + b.y : (b.y + d.h) * CELL);
    v.bubble.setPosition((b.x + d.w / 2) * CELL, b.y * CELL + 18).setDepth(40000 + b.y);
    // 밤의 등불 빛
    const from = GLOWS[b.type];
    const lit = from !== undefined && b.state !== 'building' && lookOf(b.level) >= from;
    if (lit && !v.glow) v.glow = this.add.image(0, 0, 'glow').setBlendMode(Phaser.BlendModes.ADD).setDepth(70001);
    if (!lit && v.glow) {
      v.glow.destroy();
      v.glow = null;
    }
    if (v.glow) {
      const r = (b.type === 'lantern' ? 1.5 : d.w > 1 ? 1.3 : 1.6) * d.w * CELL;
      // 등불은 등이 달린 높이, 건물은 앞쪽 가운데
      v.glow.setPosition((b.x + d.w / 2) * CELL, b.type === 'lantern' ? b.y * CELL - 4 : (b.y + d.h * 0.62) * CELL).setDisplaySize(r, r).setAlpha(this.glowLevel).setVisible(this.glowLevel > 0.02);
    }
    this.syncFx(b, v);
    const lv = upgradable(b.type) && b.state !== 'building';
    v.badge.setText(String(b.level)).setVisible(lv);
    v.tag.setVisible(lv);
  }

  /**
   * 짓는 중 · 강화 중인 건물의 그림 (진행 막대는 그대로): 강화 중에는 건물 앞에 비계와 널빤지 더미, 둘 다 오른쪽 위에서 망치가 뚝딱거린다.
   * 끝나는 순간에는 반짝임이 터진다. 그림 파일을 못 불러왔으면 아무것도 더하지 않는다
   */
  private syncFx(b: Building, v: View) {
    const d = BUILDING[b.type];
    const was = v.state;
    v.state = b.state;
    if (v.fx) {
      this.tweens.killTweensOf(v.fx);
      for (const o of v.fx) o.destroy();
      v.fx = null;
    }
    const W = d.w * CELL;
    const H = d.h * CELL;
    const busy = b.state === 'building' || b.state === 'upgrading';
    if (busy && this.files.has('fx-hammer')) {
      const fx: Phaser.GameObjects.Image[] = [];
      if (b.state === 'upgrading' && this.files.has('fx-upgrade')) {
        // 비계: 건물 그림과 같은 크기로 덮는다 (대나무 틀 사이로 건물이 보인다)
        const sz = texSize(d.w, d.h);
        fx.push(this.add.image(0, H, 'fx-upgrade').setOrigin(0, 1).setDisplaySize(sz.w, sz.h));
        if (this.files.has('fx-planks')) fx.push(this.add.image(W * 0.2, H - 34, 'fx-planks').setOrigin(0.5, 1).setDisplaySize(W * 0.36, W * 0.36));
      }
      const hs = Math.min(64, W * 0.5);
      // 짓는 중: 공사 자리 그림은 칸 아래쪽에 낮게 깔려 있어 건물 높이에 맞춘 자리면 허공에 뜬다 → 공사 자리 높이로
      const hy = b.state === 'building' ? H * 0.7 : H * 0.34 - RISE * d.w * 0.5;
      const hammer = this.add.image(W - hs * 0.42, hy, 'fx-hammer').setOrigin(0.3, 0.85).setDisplaySize(hs, hs).setAngle(18);
      this.tweens.add({ targets: hammer, angle: { from: 18, to: -34 }, duration: 260, yoyo: true, repeat: -1, repeatDelay: 240, ease: 'Quad.easeIn' });
      fx.push(hammer);
      // 그림 바로 위, 진행 막대 · 남은 시간 아래
      fx.forEach((o, i) => v.box.addAt(o, 1 + i));
      v.fx = fx;
    }
    if (b.state === 'done' && (was === 'building' || was === 'upgrading') && this.files.has('fx-spark')) this.sparkle((b.x + d.w / 2) * CELL, (b.y + d.h * 0.45) * CELL, W);
  }

  /** 완성 반짝임: 가운데 큰 것 하나와 둘레의 작은 것들이 커졌다 사라진다 */
  private sparkle(cx: number, cy: number, w: number) {
    const spots: [number, number, number, number][] = [[0, 0, 1, 0], [-0.38, -0.3, 0.5, 120], [0.4, -0.12, 0.55, 220], [-0.28, 0.34, 0.45, 320], [0.3, 0.4, 0.5, 420]];
    for (const [dx, dy, k, delay] of spots) {
      const size = w * 0.9 * k;
      const img = this.add.image(cx + dx * w, cy + dy * w, 'fx-spark').setDepth(60000).setDisplaySize(size, size).setAlpha(0);
      const s0 = img.scaleX;
      img.setScale(s0 * 0.3);
      this.tweens.add({ targets: img, scale: s0, angle: 20, duration: 320, delay, ease: 'Back.easeOut', onStart: () => img.setAlpha(1) });
      this.tweens.add({ targets: img, alpha: 0, y: img.y - 26, duration: 420, delay: delay + 520, onComplete: () => img.destroy() });
    }
  }

  /** 시간에 따라 바뀌는 것: 진행 막대 · 남은 시간 · 수확 방울 */
  private tickViews() {
    const s = this.hooks.state();
    const now = this.hooks.now();
    const cap = storageCap(s);
    let due = false;
    for (const b of s.buildings) {
      const v = this.views.get(b.id);
      if (!v) continue;
      const d = BUILDING[b.type];
      v.bar.clear();
      // 가공이 다 끝난 건물은 막대 대신 방울이 뜬다
      const timed = b.finishAt !== null && (b.state === 'building' || b.state === 'upgrading' || (b.state === 'working' && b.finishAt > now));
      if (timed && b.finishAt !== null) {
        const total = Math.max(1, b.finishAt - (b.startAt ?? b.finishAt));
        const left = b.finishAt - now;
        const rate = Math.max(0, Math.min(1, 1 - left / total));
        const w = d.w * CELL - 20;
        const y = d.h * CELL - 26;
        v.bar.fillStyle(COLOR.outline, 1).fillRoundedRect(10 - 3, y - 3, w + 6, 20, 10);
        v.bar.fillStyle(COLOR.track, 1).fillRoundedRect(10, y, w, 14, 7);
        if (rate > 0.04) v.bar.fillStyle(COLOR.primary, 1).fillRoundedRect(10, y, w * rate, 14, 7);
        v.label.setText(left > 0 ? mmss(left) : '완성!').setVisible(true);
        if (left <= 0) due = true;
      } else v.label.setVisible(false);
      v.boost.setVisible(b.state === 'done' && !!d.product && (ratePct(s, b) > 0 || feasting(s, now)));
      // 익는 건물(수박밭): 익으면 큰 수박 그림으로
      if (ripenSec(b.type) > 0 && b.state === 'done') {
        const raw = isRipe(b, now) ? ripeKey(b.type, lookOf(b.level)) : viewKey(b.type, lookOf(b.level));
        const key = this.artKey(raw);
        if (v.img.texture.key !== key && this.textures.exists(key)) {
          const sz = texSize(d.w, d.h);
          v.img.setTexture(key).setDisplaySize(sz.w, sz.h);
        }
      }
      // 구경 중: 서리할 수 있는 건물에만 [서리] 방울 (그 자원 그림 + 글자)
      if (this.seoriMap) {
        const res = this.seoriMap.get(b.id);
        const on = !!res && !this.pending.has(b.id);
        v.bubble.setVisible(on);
        v.label.setText('서리').setVisible(on);
        if (on && this.textures.exists(`bubble-${res}`)) v.bubble.setTexture(`bubble-${res}`).setDisplaySize(BUBBLE, BUBBLE + 10).setAlpha(1).setTint(0xffffff);
        continue;
      }
      // 익지 않은 수박밭은 방울이 없다 (거둘 수 없다)
      const n = this.place || this.raid || this.pending.has(b.id) || !canHarvest(s, b, now) ? 0 : stored(s, b, now);
      v.bubble.setVisible(n >= 1);
      // 가득 차면 방울이 커진다. 그 자원의 창고가 가득 찼으면 흐리게 (거두면 넘친 만큼은 버려진다)
      if (n >= 1) {
        // 그림은 그때그때 (장독대의 된장 ↔ 과일청 레시피가 바뀌거나, 서리 방울에서 돌아왔을 때)
        const want = bubbleKey(b.type, recipeAt(b)?.out ?? null) ?? 'bubble-rice';
        if (v.bubble.texture.key !== want && this.textures.exists(want)) v.bubble.setTexture(want);
        const k = isFull(s, b, now) ? 1.25 : 1;
        v.bubble.setDisplaySize(BUBBLE * k, (BUBBLE + 10) * k);
        const res = b.state === 'working' ? recipeAt(b)?.out : d.product;
        const shut = !!res && CAPPED.includes(res) && s.profile.resources[res] >= cap;
        v.bubble.setAlpha(shut ? 0.45 : 1).setTint(shut ? 0x9a9a9a : 0xffffff);
      }
    }
    this.updateSky();
    // 끝날 시각이 지난 건물이 있으면 서버에 묻는다 (2초에 한 번까지)
    if (due && now - this.dueAsked > 2000) {
      this.dueAsked = now;
      this.hooks.due();
    }
  }

  /** 하늘 색 · 등불 (200ms 마다). 등불은 하나씩 조금씩 다르게 깜박인다 */
  private updateSky() {
    // 습격은 언제 해도 밤
    const sky = skyAt(this.raid ? 22 : this.hooks.hour());
    // 낮(진하기 0 = 흰색 곱하기)에는 아무것도 바뀌지 않으니 그리지 않는다 (화면 가득한 곱하기 사각형 · 섞기 모드 바꿈이 매 프레임 빠진다)
    this.tint.setFillStyle(sky.color, sky.alpha).setVisible(sky.alpha > 0);
    this.glowLevel = sky.glow;
    // 나비 · 구름 그림자는 낮 · 저녁에만, 습격 중에는 숨는다
    this.ambient?.setVisible(!this.raid && sky.glow < 0.5);
    const on = sky.glow > 0.02;
    const t = this.time.now / 600;
    for (const v of this.views.values()) {
      if (!v.glow) continue;
      v.glow.setVisible(on);
      if (on) v.glow.setAlpha(sky.glow * (0.85 + Math.sin(t + v.glow.x * 0.013 + v.glow.y * 0.029) * 0.15));
    }
  }

  update(_t: number, dt: number) {
    if (this.raid) this.raid.update(Math.min(dt, 250));
    else this.moveWalkers(Math.min(dt, 100));
    this.tickQuarrel(dt);
    this.tick += dt;
    if (this.tick < 200) return;
    this.tick = 0;
    this.tickViews();
  }

  private updateGhost() {
    const p = this.place;
    if (!p) return;
    const d = BUILDING[p.type];
    p.ok = placeError(this.hooks.state(), p.type, p.x, p.y, p.movingId ?? undefined) === null;
    this.ghost.setPosition(p.x * CELL, p.y * CELL);
    // 놓을 수 있으면 초록, 없으면 빨강 (그림 위에 덮어 한눈에 보이게)
    const tone = p.ok ? COLOR.win : COLOR.lose;
    this.ghostTile.clear().fillStyle(tone, p.ok ? 0.3 : 0.55).fillRoundedRect(2, 2, d.w * CELL - 4, d.h * CELL - 4, 12);
    this.ghostTile.lineStyle(10, COLOR.outline, 1).strokeRoundedRect(2, 2, d.w * CELL - 4, d.h * CELL - 4, 12);
    this.ghostTile.lineStyle(5, tone, 1).strokeRoundedRect(2, 2, d.w * CELL - 4, d.h * CELL - 4, 12);
    this.ghostImg.setTint(p.ok ? 0xffffff : COLOR.lose);
    // 정자: 영향이 닿는 둘레를 보여 준다
    if (p.type === 'pavilion') {
      const r = pavilionRange(this.hooks.state()) * CELL;
      this.ghostTile.lineStyle(8, COLOR.outline, 1).strokeRoundedRect(-r, -r, d.w * CELL + r * 2, d.h * CELL + r * 2, 16);
      this.ghostTile.lineStyle(4, COLOR.primary, 1).strokeRoundedRect(-r, -r, d.w * CELL + r * 2, d.h * CELL + r * 2, 16);
    }
    this.hooks.placeChanged({ x: p.x, y: p.y, ok: p.ok });
  }

  // ───────────────────────── 조작 ─────────────────────────

  /** 캔버스의 점 → 장면 좌표 (카메라는 화면 가운데를 중심으로 확대한다) */
  private worldAt(px: number, py: number) {
    const cam = this.cameras.main;
    return { x: (px - cam.width / 2) / cam.zoom + cam.scrollX + cam.width / 2, y: (py - cam.height / 2) / cam.zoom + cam.scrollY + cam.height / 2 };
  }

  private cellAt(px: number, py: number) {
    const w = this.worldAt(px, py);
    return { x: Math.floor(w.x / CELL), y: Math.floor(w.y / CELL), wx: w.x, wy: w.y };
  }

  /** 그 점의 건물. 수확 방울(건물 위쪽)이 먼저다. onBubble: 방울 그림을 짚었나 · bubble: 수확할 것이 있나 */
  private buildingAt(px: number, py: number): { b: Building; bubble: boolean; onBubble: boolean } | null {
    const c = this.cellAt(px, py);
    const s = this.hooks.state();
    for (const b of s.buildings) {
      const v = this.views.get(b.id);
      if (!v?.bubble.visible) continue;
      const bx = v.bubble.x;
      const by = v.bubble.y - BUBBLE / 2;
      if ((c.wx - bx) ** 2 + (c.wy - by) ** 2 <= (BUBBLE * 0.62) ** 2) return { b, bubble: true, onBubble: true };
    }
    for (const b of s.buildings) {
      if (b.state === 'stored') continue;
      const d = BUILDING[b.type];
      if (c.x >= b.x && c.x < b.x + d.w && c.y >= b.y && c.y < b.y + d.h) return { b, bubble: this.views.get(b.id)?.bubble.visible === true, onBubble: false };
    }
    return null;
  }

  private touches() {
    return [this.input.pointer1, this.input.pointer2].filter((p) => p.isDown);
  }

  private onDown(p: Phaser.Input.Pointer) {
    const t = this.touches();
    if (t.length >= 2) {
      // 두 손가락: 확대축소
      this.pinch = { dist: Phaser.Math.Distance.Between(t[0].x, t[0].y, t[1].x, t[1].y), zoom: this.zoom };
      // 쓸어 담던 중이면 끝을 알린다 (안 그러면 수확 묻기가 열린 채로 남아 뒤의 수확이 보내지지 않는다)
      if (this.down?.mode === 'harvest') this.hooks.harvestEnd();
      this.down = null;
      return;
    }
    // 한 손가락: 남아 있던 확대 상태는 버린다 (놓친 손가락 때문에 확대가 끝나지 않은 채 남지 않게)
    this.pinch = null;
    const cam = this.cameras.main;
    const c = this.cellAt(p.x, p.y);
    let mode: 'none' | 'ghost' | 'harvest' = 'none';
    if (this.raid) mode = 'none';
    else if (this.place) {
      const d = BUILDING[this.place.type];
      if (c.x >= this.place.x && c.x < this.place.x + d.w && c.y >= this.place.y && c.y < this.place.y + d.h) mode = 'ghost';
    } else if (this.buildingAt(p.x, p.y)?.onBubble) mode = 'harvest';
    this.down = { x: p.x, y: p.y, scrollX: cam.scrollX, scrollY: cam.scrollY, mode, moved: false, gx: c.x - (this.place?.x ?? 0), gy: c.y - (this.place?.y ?? 0) };
    if (mode === 'harvest') this.sweep(p.x, p.y);
  }

  private onMove(p: Phaser.Input.Pointer) {
    const t = this.touches();
    if (this.pinch && t.length >= 2) {
      const dist = Phaser.Math.Distance.Between(t[0].x, t[0].y, t[1].x, t[1].y);
      if (this.pinch.dist > 0) this.zoomAt(this.pinch.zoom * (dist / this.pinch.dist), (t[0].x + t[1].x) / 2, (t[0].y + t[1].y) / 2);
      return;
    }
    const d = this.down;
    if (!d || !p.isDown) return;
    if (!d.moved && Math.hypot(p.x - d.x, p.y - d.y) < DRAG_PX * this.unit) return;
    d.moved = true;
    // 구경 중의 [서리] 방울은 처음 누른 하나만 (끌면서 지나간 방울마다 서리를 보내면 둘째부터 'already raided')
    if (d.mode === 'harvest') {
      if (!this.seoriMap) this.sweep(p.x, p.y);
    } else if (d.mode === 'ghost' && this.place) {
      const c = this.cellAt(p.x, p.y);
      this.moveGhost(c.x - d.gx, c.y - d.gy);
    } else {
      d.mode = 'pan';
      const cam = this.cameras.main;
      cam.setScroll(d.scrollX - (p.x - d.x) / cam.zoom, d.scrollY - (p.y - d.y) / cam.zoom);
      this.clampCamera();
    }
  }

  private onUp(p: Phaser.Input.Pointer) {
    if (this.pinch) {
      if (this.touches().length < 2) this.pinch = null;
      this.down = null;
      return;
    }
    const d = this.down;
    this.down = null;
    if (!d) return;
    if (d.mode === 'harvest') {
      this.hooks.harvestEnd();
      return;
    }
    if (d.moved) return;
    // 누르기
    const c = this.cellAt(p.x, p.y);
    if (this.raid) return this.hooks.tapPost(c.x, c.y);
    if (this.place) {
      const def = BUILDING[this.place.type];
      // 누른 칸이 건물 가운데에 오게
      this.moveGhost(c.x - Math.floor((def.w - 1) / 2), c.y - Math.floor((def.h - 1) / 2));
      return;
    }
    // 빈 칸에 선 주민이 먼저 (건물 앞에 서 있으면 그림이 건물을 가린다). 건물 칸 위를 지나가는 주민은 건물이 먼저. 수확 방울은 위에서 이미 걸렀다
    if (this.guestAt(p.x, p.y)) return this.hooks.tapGuest();
    const who = this.walkerAt(p.x, p.y);
    if (who) return this.hooks.tapResident(who);
    const hit = this.buildingAt(p.x, p.y);
    if (hit) this.hooks.tapBuilding(hit.b.id);
    else this.hooks.tapGround();
  }

  private sweep(px: number, py: number) {
    const hit = this.buildingAt(px, py);
    if (!hit || !hit.bubble || this.pending.has(hit.b.id)) return;
    this.pending.add(hit.b.id);
    this.views.get(hit.b.id)?.bubble.setVisible(false);
    this.hooks.harvest(hit.b.id);
  }

  private moveGhost(x: number, y: number) {
    const p = this.place;
    if (!p) return;
    const d = BUILDING[p.type];
    const nx = Math.max(0, Math.min(GRID_MAX - d.w, x));
    const ny = Math.max(0, Math.min(GRID_MAX - d.h, y));
    if (nx === p.x && ny === p.y) return;
    p.x = nx;
    p.y = ny;
    this.updateGhost();
  }

  private zoomAt(z: number, px: number, py: number) {
    const cam = this.cameras.main;
    const before = this.worldAt(px, py);
    this.zoom = Math.max(ZOOM_MIN, Math.min(ZOOM_MAX, z));
    cam.setZoom(this.unit * this.zoom);
    // 손가락 아래의 점이 그대로 있게
    const after = this.worldAt(px, py);
    cam.setScroll(cam.scrollX + before.x - after.x, cam.scrollY + before.y - after.y);
    this.clampCamera();
  }

  /** 화면 가운데가 땅(둘레 한 칸 포함)을 벗어나지 않게 */
  private clampCamera() {
    const cam = this.cameras.main;
    const { x0, size } = landRect(this.hooks.state().profile.landStage);
    const lo = (x0 - 1) * CELL;
    const hi = (x0 + size + 1) * CELL;
    const cx = Math.max(lo, Math.min(hi, cam.scrollX + cam.width / 2));
    const cy = Math.max(lo, Math.min(hi, cam.scrollY + cam.height / 2));
    cam.setScroll(cx - cam.width / 2, cy - cam.height / 2);
  }
}
