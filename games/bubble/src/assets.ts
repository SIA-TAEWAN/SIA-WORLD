/**
 * 시아보글 그림 — 모든 그림은 이 파일에서 이름(텍스처 키)으로 부른다.
 *
 *  - 캐릭터: 공용 옆모습 동작 시트 shared/images/side/<id>.png (13종, 고양이 포함, 오른쪽을 봄) — 실행 중 ../../shared/ 에서 부른다.
 *    칸 192, 가로 5 × 세로 2: 서기 · 달리기 1~4 / 뛰어오르기 · 떨어지기 · 맞음 · 공격(빈손) · 매달리기. 땅 칸은 발끝 y=186.
 *  - 지역 배경 12장: 공용 shared/images/regions/<bg>.webp (1920×960) — 지역마다 그때 불러온다 (loadRegionBg).
 *  - 간식 8 · 아이템 6: 이 게임 전용 public/art/*.png (SpriteCook, 96px) → ITEM_ART.
 *  - 요괴 8종 + 저승사자 · 대장 12종: 시아열두길(= 시아카드배틀과 같은 그림) public/art 의 e-* · b-* 그림.
 *    복사하지 않고 빌드할 때 가져온다 (import.meta.glob → 이 패키지의 해시 붙은 파일). 실행 중 ../twelve/art/ 주소는 PR 검사에서 404.
 *  - 발판(지역 12 × 4칸) · 거품 · 적 탄 · 하트 · 십자가 · 다이아몬드 · 불꽃: 이 게임 전용 public/art/*.webp (SpriteCook, 2026-12-17) → PLAY_ART.
 *  그림을 못 불러오면 코드로 그린 대체 그림 (makeFallbacks · makeCodeTextures · drawBoard 의 코드 발판).
 *  - 흰 조각(dot · star · ring · flare)과 글자 거품의 글자, 캐릭터 색 입히기는 코드로 (makeCodeTextures).
 */
import Phaser from 'phaser';
import { COLS, LETTERS, ROWS, type EnemyType, type ItemKind, type RoundDef } from './rules.ts';
import { RES } from './ui/dpr.ts';

/** 한 칸 = 20px (판 32 × 26칸 = 640 × 520) */
/** 글자 거품 H · A · P · P · Y 색 (칸마다 하나: 판 위 거품 · 정보판 글자 칸 · 완성 연출이 함께 쓴다). 두 P 는 초록 · 하늘색으로 다르게 */
export const LETTER_COLORS: readonly number[] = [0xff4d6d, 0xff9a3c, 0x3fbf5f, 0x3dbdf5, 0xa66bff];

export const TILE_PX = 20;
export const BOARD_W = COLS * TILE_PX;
export const BOARD_H = ROWS * TILE_PX;
export const HERO_FRAME = 192;
/** 옆모습 시트 칸 번호 (shared/images/side, 5 × 2) */
export const SIDE = { idle: 0, run1: 1, run2: 2, run3: 3, run4: 4, jumpUp: 5, jumpDown: 6, hurt: 7, attack: 8, hang: 9 } as const;
/** 달리기 한 바퀴: 내딛기 → 웅크리기 → 뜨기 → 반대 발 내딛기 → 웅크리기 → 뜨기 (run4 웅크리기를 발 디딘 뒤에 넣어 통통 튄다) */
export const RUN_CYCLE: readonly number[] = [SIDE.run1, SIDE.run4, SIDE.run2, SIDE.run3, SIDE.run4, SIDE.run2];
/** 그릴 때 기준점 y (칸 안 비율): 발끝 186 보다 조금 위 → 발이 발판 윗면에 살짝 묻힌다 */
export const HERO_ORIGIN_Y = 178 / HERO_FRAME;

/** HAPPY WORLD 최상위 (games/bubble/ 에서 두 단계 위) — 공용 그림은 복사하지 않고 실행 중에 부른다 */
const worldRoot = () => new URL('../../', document.baseURI);
const sharedImg = (path: string) => new URL(`shared/images/${path}`, worldRoot()).href;
export const heroUrl = (id: string) => sharedImg(`side/${id}.png`);
/**
 * 시아보글 전용 동작 (public/art/hero/<id>.webp, 768 × 192 = 칸 192 × 4, 굽기 art/spritecook/bubble/build_hero.py):
 * 거품 불기 · 만세 · 어질어질 · 웅크려 앉기. 공용 시트와 같은 칸 크기 · 발끝 y · 배율이라 그릴 때 텍스처만 바꾼다.
 * 못 불러온 캐릭터는 공용 시트의 공격 · 맞음 · 떨어지기 칸 그대로 (heroAct 가 null).
 */
export const ACT = { blow: 0, cheer: 1, dizzy: 2, sit: 3 } as const;
export const actKey = (id: string) => `act-${id}`;
/** 전용 동작 칸이 있으면 [텍스처 키, 칸], 없으면 null */
export const heroAct = (scene: Phaser.Scene, id: string, act: keyof typeof ACT): [string, number] | null =>
  scene.textures.exists(actKey(id)) ? [actKey(id), ACT[act]] : null;
const MONSTERS = import.meta.glob(
  [
    '../../twelve/public/art/e-wisp.png', '../../twelve/public/art/e-acorn.png', '../../twelve/public/art/e-spirit.png', '../../twelve/public/art/e-toad.png',
    '../../twelve/public/art/e-shade.png', '../../twelve/public/art/e-fox.png', '../../twelve/public/art/e-bomber.png', '../../twelve/public/art/e-guard.png',
    '../../twelve/public/art/b-*.png', '!**/b-*-atk.png',
  ],
  { query: '?url', import: 'default', eager: true },
) as Record<string, string>;
const art = (name: string) => MONSTERS[`../../twelve/public/art/${name}.png`] ?? null;

export const CHAR_IDS = ['rat', 'ox', 'tiger', 'rabbit', 'dragon', 'snake', 'horse', 'sheep', 'monkey', 'rooster', 'dog', 'pig', 'cat'] as const;

/** 캐릭터 이름 (shared/zodiac.js nick · 띠) */
export const CHAR_INFO: Record<string, { nick: string; name: string; emoji: string; color: number }> = {
  rat: { nick: '찍찍이', name: '쥐', emoji: '🐭', color: 0x7fd3ff },
  ox: { nick: '우직이', name: '소', emoji: '🐮', color: 0x9be27a },
  tiger: { nick: '어흥이', name: '호랑이', emoji: '🐯', color: 0xffb347 },
  rabbit: { nick: '깡총이', name: '토끼', emoji: '🐰', color: 0xff9ad5 },
  dragon: { nick: '여의룡', name: '용', emoji: '🐲', color: 0x6fe0c8 },
  snake: { nick: '스르르', name: '뱀', emoji: '🐍', color: 0xc6ec6a },
  horse: { nick: '따각이', name: '말', emoji: '🐴', color: 0xffd34d },
  sheep: { nick: '몽실이', name: '양', emoji: '🐑', color: 0xd9c7ff },
  monkey: { nick: '재롱이', name: '원숭이', emoji: '🐵', color: 0xffa07a },
  rooster: { nick: '꼬꼬댁', name: '닭', emoji: '🐔', color: 0xff7a7a },
  dog: { nick: '멍뭉이', name: '개', emoji: '🐶', color: 0xe0b98a },
  pig: { nick: '꿀꿀이', name: '돼지', emoji: '🐷', color: 0xffb6c1 },
  cat: { nick: '야옹이', name: '고양이', emoji: '🐱', color: 0xb388ff },
};
/** 거품 쏘는 소리 높낮이 (캐릭터마다 조금씩) */
export const charRate = (id: string) => 0.85 + (Math.max(0, CHAR_IDS.indexOf(id as (typeof CHAR_IDS)[number])) % 7) * 0.05;

/** 요괴 → 그림 · 이름 · 대체 그림 색 */
export const ENEMY_ART: Record<EnemyType, { art: string; name: string; color: number }> = {
  wisp: { art: 'e-wisp', name: '도깨비불', color: 0x6fb8ff },
  rock: { art: 'e-acorn', name: '돌던지기 요괴', color: 0x9a6a3a },
  ghost: { art: 'e-spirit', name: '떠도는 귀신', color: 0xcfe8ff },
  spring: { art: 'e-toad', name: '용수철 요괴', color: 0x9ab04a },
  wing: { art: 'e-shade', name: '날개 요괴', color: 0x4a4a8a },
  fire: { art: 'e-fox', name: '불뿜기 요괴', color: 0xff8a3a },
  bottle: { art: 'e-bomber', name: '술병 요괴', color: 0xff5a4a },
  laser: { art: 'e-guard', name: '레이저 요괴', color: 0x9aa4b0 },
  reaper: { art: 'b-reaper', name: '저승사자', color: 0x2a1a10 },
};
export const enemyKey = (t: EnemyType) => `mon-${t}`;

/** 지역 1~12: 이름 · 대장 · 발판 색 (DESIGN.md 의 색 값 안에서) */
export interface RegionLook { name: string; boss: string; bossArt: string; bg: string; tile: number; top: number; edge: number; glow: number }
export const REGIONS: RegionLook[] = [
  { name: '곳간', boss: '큰 도깨비불', bossArt: 'b-bigDokkaebi', bg: 'b01', tile: 0xc98f58, top: 0xe2b07a, edge: 0x8a5a3a, glow: 0xffd34d },
  { name: '외양간', boss: '바위 거인', bossArt: 'b-bulgasal', bg: 'b02', tile: 0xd9a05b, top: 0xf1dfb6, edge: 0x9a6a3a, glow: 0xffe066 },
  { name: '대나무숲', boss: '구미호', bossArt: 'b-gumiho', bg: 'r03', tile: 0x4cb86a, top: 0x8fcc9b, edge: 0x2f7a44, glow: 0x7cc08a },
  { name: '달나라', boss: '방아 요괴', bossArt: 'b-dueoksini', bg: 'r04', tile: 0xc9d1dd, top: 0xffffff, edge: 0x8a96a8, glow: 0xfff4c2 },
  { name: '용궁', boss: '이무기', bossArt: 'b-imugi', bg: 'b05', tile: 0x6cc6b5, top: 0xa9ddc6, edge: 0x3a8a7a, glow: 0x8fd3f5 },
  { name: '동굴', boss: '불뱀', bossArt: 'b-gangcheori', bg: 'b06', tile: 0x8a6a4a, top: 0xb59a7a, edge: 0x5a4030, glow: 0xf9a873 },
  { name: '초원', boss: '바람 요괴', bossArt: 'b-centipede', bg: 'r07', tile: 0x7cc08a, top: 0xc4e8a0, edge: 0x4a8a5a, glow: 0xa9ddc6 },
  { name: '구름 목장', boss: '구름 요괴', bossArt: 'b-jangsanbeom', bg: 'r08', tile: 0x9fd6ff, top: 0xffffff, edge: 0x4aa8ff, glow: 0xffffff },
  { name: '산속 사원', boss: '손오공 요괴', bossArt: 'b-guardCaptain', bg: 'r09', tile: 0xe86a5a, top: 0xf7c1a8, edge: 0x9a3a2a, glow: 0xffd34d },
  { name: '장터 지붕', boss: '번개 닭 요괴', bossArt: 'b-yagwanggwi', bg: 'r10', tile: 0x4b7fb4, top: 0x7fb8e8, edge: 0x2a4f7a, glow: 0xffe066 },
  { name: '밤 골목', boss: '그림자 요괴', bossArt: 'b-final', bg: 'r11', tile: 0x6b5fa5, top: 0x9a8fd0, edge: 0x3a3068, glow: 0xb388ff },
  { name: '요괴 궁궐', boss: '요괴 왕', bossArt: 'b-yeomra', bg: 'b12', tile: 0xff4d6d, top: 0xffd34d, edge: 0x9a2040, glow: 0xff9ad5 },
];
export const bossKey = (region: number) => `boss-${region}`;
/** 지역 배경 텍스처 키 · 주소 (shared/images/regions/<bg>.webp, 1920 × 960, 아래 1/5 쯤은 민무늬 땅) */
export const bgKey = (region: number) => `bg-${region}`;
const bgUrl = (region: number) => sharedImg(`regions/${REGIONS[region - 1].bg}.webp`);

/**
 * 지역 배경을 불러온다 (이미 있으면 바로). 다 되면 done(true), 못 불러오면 done(false) — 그때는 코드 바탕 그대로.
 * GPU 메모리를 아끼려고 1지역(타이틀) · region · keep 말고는 지운다 (1920 × 960 한 장 ≈ 7MB).
 */
export function loadRegionBg(scene: Phaser.Scene, region: number, done: (ok: boolean) => void, keep: number[] = []) {
  const want = new Set([1, region, ...keep]);
  for (let r = 1; r <= REGIONS.length; r++) if (!want.has(r) && scene.textures.exists(bgKey(r))) scene.textures.remove(bgKey(r));
  const key = bgKey(region);
  if (scene.textures.exists(key)) { done(true); return; }
  const load = scene.load;
  const off = () => { load.off(`filecomplete-image-${key}`, ok); load.off('loaderror', bad); };
  const ok = () => { off(); done(scene.textures.exists(key)); };
  const bad = (f: Phaser.Loader.File) => { if (f.key === key) { off(); done(false); } };
  load.once(`filecomplete-image-${key}`, ok);
  load.on('loaderror', bad);
  load.image(key, bgUrl(region));
  if (!load.isLoading()) load.start();
}

/** 배경을 화면(w × h)에 꽉 차게 (남는 쪽은 가운데 기준으로 잘림) */
export function coverBg(img: Phaser.GameObjects.Image, w: number, h: number) {
  const k = Math.max(w / img.width, h / img.height);
  return img.setOrigin(0.5).setPosition(w / 2, h / 2).setScale(k);
}
/** 판 바탕 (시아팡팡 판 색 = theme.js PANG.board) */
export const BOARD_BG = 0x2b2350;
/** 지역 배경 위에 판 바탕을 덮는 진하기 */
const BOARD_DIM = 0.62;

/** 간식 8단계 (값이 클수록 큰 간식): 이름 · 색 */
export const FOODS = [
  { at: 0, color: 0xff6b6b, leaf: true }, // 사과
  { at: 1000, color: 0xffb347, leaf: true }, // 귤
  { at: 2000, color: 0xffe066, leaf: false }, // 바나나떡
  { at: 3000, color: 0xff9ad5, leaf: true }, // 복숭아
  { at: 5000, color: 0x9be27a, leaf: true }, // 수박
  { at: 7000, color: 0xb388ff, leaf: true }, // 포도
  { at: 10000, color: 0xffd34d, leaf: false }, // 복주머니
  { at: 50000, color: 0xff4d6d, leaf: false }, // 대장 보물
];
export const foodKey = (value: number) => {
  let i = 0;
  for (let k = 0; k < FOODS.length; k++) if (value >= FOODS[k].at) i = k;
  return `food-${i}`;
};
export const itemKey = (k: ItemKind, value: number) => (k === 'food' ? foodKey(value) : `item-${k}`);
/** 간식 · 아이템 그림 (public/art, SpriteCook 96px): 텍스처 키 → 파일. 못 불러오면 makeCodeTextures 가 코드 그림으로 채운다 */
export const ITEM_ART: Record<string, string> = {
  'food-0': 'food-apple',
  'food-1': 'food-persimmon',
  'food-2': 'food-chamoe',
  'food-3': 'food-peach',
  'food-4': 'food-watermelon',
  'food-5': 'food-grape',
  'food-6': 'food-pouch',
  'food-7': 'food-treasure',
  'item-shoes': 'item-shoes',
  // 먼거리 분홍 · 빠른 파랑 · 연사 노랑 (2026-12-04 주인 요청)
  'item-candyRange': 'item-candy-pink',
  'item-candySpeed': 'item-candy-blue',
  'item-candyRate': 'item-candy-yellow',
  'item-umbrella': 'item-umbrella',
  'item-clock': 'item-clock',
};

/**
 * 판 그림 (public/art/*.webp, SpriteCook 2026-12-17, 굽기 art/spritecook/bubble/build.py): 텍스처 키 → 파일.
 * 못 불러온 것은 makeCodeTextures · drawBoard 가 예전 코드 그림으로 채운다.
 *  - tiles: 발판 모음 256 × 768 (칸 64) — 세로 = 지역 1~12, 가로 = 윗면 A · 윗면 B · 속 A · 속 B
 *  - art-bub: 빈 거품 바탕 (속이 비친다) → 캐릭터 색 · 가둔 거품 · 경고 · 글자 거품을 코드에서 색 입혀 만든다
 *  - ui-frame: 판 테두리 한 장 (나무 액자 + 모서리 방울, 판보다 사방 FRAME_EDGE 만큼 크다) · ui-panel: 정보판 9조각 원본.
 *    못 불러오면 예전 코드 테두리 · 크림 판 (PlayScene)
 */
export const PLAY_ART: Record<string, string> = {
  tiles: 'tiles',
  'art-bub': 'bub-empty',
  'bub-water': 'bub-water',
  'bub-thunder': 'bub-thunder',
  'bub-fire': 'bub-fire',
  'shot-rock': 'shot-rock',
  'shot-bottle': 'shot-bottle',
  'shot-orb': 'shot-orb',
  'shot-fire': 'shot-fire',
  fireball: 'fireball',
  heart: 'heart',
  'item-fireCross': 'item-cross-fire',
  'item-waterCross': 'item-cross-water',
  'item-thunderCross': 'item-cross-thunder',
  'item-diamond': 'item-diamond',
  // 판 테두리 · 정보판 (2026-12-18, 굽기 art/spritecook/bubble/build_ui.py, 화면 크기의 2배)
  'ui-frame': 'frame',
  'ui-panel': 'panel',
};
/** 판 테두리 그림(ui-frame)이 판 밖으로 나가는 두께 = 판 안쪽을 덮는 두께 (화면 px) */
export const FRAME_EDGE = 10;
/** 정보판 그림(ui-panel, 146 × 146)의 9조각 모서리 크기 (그림 px) — build_ui.py 의 PANEL_SLICE 와 같은 값 */
export const PANEL_SLICE = 53;
const TILE_SRC = 64;
/** 하트 화면 크기 (그림은 72 × 66, 코드 그림은 24 × 22) */
export const HEART_W = 24, HEART_H = 22;

/** 불러올 그림 (Boot 에서) */
export function queueArt(load: Phaser.Loader.LoaderPlugin) {
  for (const id of CHAR_IDS) load.spritesheet(`hero-${id}`, heroUrl(id), { frameWidth: HERO_FRAME, frameHeight: HERO_FRAME });
  for (const id of CHAR_IDS) load.spritesheet(actKey(id), `art/hero/${id}.webp`, { frameWidth: HERO_FRAME, frameHeight: HERO_FRAME });
  for (const [key, file] of Object.entries(ITEM_ART)) load.image(key, `art/${file}.png`);
  for (const [key, file] of Object.entries(PLAY_ART)) load.image(key, `art/${file}.webp`);
  load.image(bgKey(1), bgUrl(1)); // 타이틀 배경 · 1지역
  for (const [t, v] of Object.entries(ENEMY_ART)) {
    const u = art(v.art);
    if (u) load.image(enemyKey(t as EnemyType), u);
  }
  REGIONS.forEach((r, i) => {
    const u = art(r.bossArt);
    if (u) load.image(bossKey(i + 1), u);
  });
}

type Ctx = CanvasRenderingContext2D;
const hex = (c: number, a = 1) => `rgba(${(c >> 16) & 255},${(c >> 8) & 255},${c & 255},${a})`;
const INK = '#2a1a10';

function canvasTex(scene: Phaser.Scene, key: string, w: number, h: number, draw: (x: Ctx) => void) {
  if (scene.textures.exists(key)) scene.textures.remove(key);
  const t = scene.textures.createCanvas(key, w, h);
  if (!t) return;
  draw(t.getContext());
  t.refresh();
}

/** 그림을 못 불러온 것만 코드 그림으로 (동그라미 + 얼굴) */
export function makeFallbacks(scene: Phaser.Scene) {
  for (const id of CHAR_IDS) {
    const key = `hero-${id}`;
    if (scene.textures.exists(key)) continue;
    const info = CHAR_INFO[id];
    const t = scene.textures.createCanvas(key, HERO_FRAME * 5, HERO_FRAME * 2);
    if (!t) continue;
    const x = t.getContext();
    for (let r = 0; r < 2; r++) for (let c = 0; c < 5; c++) {
      const cx = c * HERO_FRAME + 96, cy = r * HERO_FRAME + 116;
      x.fillStyle = hex(info.color); x.strokeStyle = INK; x.lineWidth = 8;
      x.beginPath(); x.arc(cx, cy, 64, 0, Math.PI * 2); x.fill(); x.stroke();
      x.font = '72px sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle';
      x.fillText(info.emoji, cx, cy + 4);
      t.add(r * 5 + c, 0, c * HERO_FRAME, r * HERO_FRAME, HERO_FRAME, HERO_FRAME);
    }
    t.refresh();
  }
  const blob = (key: string, size: number, color: number) => {
    if (scene.textures.exists(key)) return;
    canvasTex(scene, key, size, size, (x) => {
      const r = size * 0.4;
      x.fillStyle = hex(color); x.strokeStyle = INK; x.lineWidth = size / 24;
      x.beginPath(); x.arc(size / 2, size / 2 + size * 0.05, r, 0, Math.PI * 2); x.fill(); x.stroke();
      x.fillStyle = '#fff';
      for (const s of [-1, 1]) { x.beginPath(); x.arc(size / 2 + s * r * 0.35, size / 2 - r * 0.1, r * 0.2, 0, Math.PI * 2); x.fill(); }
      x.fillStyle = INK;
      for (const s of [-1, 1]) { x.beginPath(); x.arc(size / 2 + s * r * 0.35, size / 2 - r * 0.05, r * 0.1, 0, Math.PI * 2); x.fill(); }
    });
  };
  for (const [t, v] of Object.entries(ENEMY_ART)) blob(enemyKey(t as EnemyType), 128, v.color);
  REGIONS.forEach((r, i) => blob(bossKey(i + 1), 256, r.tile));
}

/** 코드로 그리는 그림 (거품 색 입히기 · 작은 조각) + 그림(PLAY_ART · ITEM_ART)을 못 불러온 것의 대체 그림 */
export function makeCodeTextures(scene: Phaser.Scene) {
  const loaded = (key: string) => scene.textures.exists(key);
  // 빈 거품 바탕 그림이 있으면 그 위에 색을 입힌다 (없으면 예전처럼 전부 코드로). 좌표는 늘 64 기준
  const base = loaded('art-bub') ? (scene.textures.get('art-bub').getSourceImage() as CanvasImageSource) : null;
  const S = base ? 128 : 64; // 거품 그림 크기 (화면에서는 44px 쯤으로 줄여 그린다)
  const bubble = (key: string, ring: number, fill: number, fillA: number, deco?: (x: Ctx) => void) =>
    canvasTex(scene, key, S, S, (x) => {
      x.scale(S / 64, S / 64);
      if (base) {
        // 글자 거품처럼 속이 찬 거품(fillA 큼)은 속을 먼저 칠하고, 바탕 그림 → 테두리 색 입히기
        if (fillA > 0.5) { x.fillStyle = hex(fill, fillA); x.beginPath(); x.arc(32, 32, 27, 0, Math.PI * 2); x.fill(); }
        x.drawImage(base, 0, 0, 64, 64);
        if (ring !== 0xffffff) {
          x.globalCompositeOperation = 'source-atop';
          x.fillStyle = hex(ring, fillA > 0.5 ? 0.4 : 0.55);
          x.fillRect(0, 0, 64, 64);
          x.globalCompositeOperation = 'source-over';
        }
        deco?.(x);
        x.fillStyle = 'rgba(255,255,255,.9)';
        x.beginPath(); x.ellipse(21, 19, 7, 4, -0.7, 0, Math.PI * 2); x.fill();
        x.beginPath(); x.arc(44, 43, 2.5, 0, Math.PI * 2); x.fill();
        return;
      }
      const c = 32, r = 28;
      const g = x.createRadialGradient(c - 8, c - 10, 4, c, c, r);
      g.addColorStop(0, hex(0xffffff, Math.min(1, fillA + 0.25)));
      g.addColorStop(0.6, hex(fill, fillA));
      g.addColorStop(1, hex(fill, Math.min(1, fillA + 0.25)));
      x.fillStyle = g;
      x.beginPath(); x.arc(c, c, r, 0, Math.PI * 2); x.fill();
      x.strokeStyle = hex(ring); x.lineWidth = 4;
      x.beginPath(); x.arc(c, c, r, 0, Math.PI * 2); x.stroke();
      deco?.(x);
      // 반짝임
      x.fillStyle = 'rgba(255,255,255,.9)';
      x.beginPath(); x.ellipse(c - 11, c - 13, 7, 4, -0.7, 0, Math.PI * 2); x.fill();
      x.beginPath(); x.arc(c + 12, c + 11, 2.5, 0, Math.PI * 2); x.fill();
    });
  for (const id of CHAR_IDS) bubble(`bub-${id}`, CHAR_INFO[id].color, CHAR_INFO[id].color, 0.22);
  bubble('bub-trap', 0xffffff, 0xbff0ff, 0.18);
  bubble('bub-warn', 0xff4d6d, 0xff9ad5, 0.25);
  if (!loaded('bub-water')) bubble('bub-water', 0x3d8bff, 0x8fd3f5, 0.55, (x) => {
    x.fillStyle = '#3d8bff';
    x.beginPath(); x.moveTo(32, 16); x.bezierCurveTo(44, 32, 42, 44, 32, 46); x.bezierCurveTo(22, 44, 20, 32, 32, 16); x.fill();
  });
  if (!loaded('bub-thunder')) bubble('bub-thunder', 0xf0a500, 0xffe066, 0.55, (x) => {
    x.fillStyle = '#fff4c2'; x.strokeStyle = INK; x.lineWidth = 2.5;
    x.beginPath(); x.moveTo(36, 12); x.lineTo(22, 34); x.lineTo(31, 34); x.lineTo(26, 52); x.lineTo(43, 28); x.lineTo(33, 28); x.lineTo(38, 12); x.closePath(); x.fill(); x.stroke();
  });
  if (!loaded('bub-fire')) bubble('bub-fire', 0xe86a5a, 0xf9a873, 0.55, (x) => {
    x.fillStyle = '#ff4d6d';
    x.beginPath(); x.moveTo(32, 12); x.bezierCurveTo(46, 28, 46, 48, 32, 50); x.bezierCurveTo(18, 48, 18, 30, 26, 22); x.bezierCurveTo(26, 32, 32, 30, 32, 12); x.fill();
    x.fillStyle = '#ffe066';
    x.beginPath(); x.arc(32, 41, 6, 0, Math.PI * 2); x.fill();
  });
  LETTERS.forEach((ch, i) =>
    bubble(`bub-letter-${i}`, LETTER_COLORS[i], 0xffffff, 0.85, (x) => {
      x.font = '32px Jua, "Malgun Gothic", sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle';
      x.lineWidth = 5; x.strokeStyle = '#fff'; x.strokeText(ch, 32, 34);
      x.fillStyle = hex(LETTER_COLORS[i]); x.fillText(ch, 32, 34);
    }),
  );

  // 간식 · 아이템: 그림(ITEM_ART)을 못 불러온 것만 코드로 — 동그란 과일 + 잎 / 떡 / 복주머니
  FOODS.forEach((f, i) => !loaded(`food-${i}`) &&
    canvasTex(scene, `food-${i}`, 48, 48, (x) => {
      x.strokeStyle = INK; x.lineWidth = 3;
      if (i === 6 || i === 7) {
        // 복주머니
        x.fillStyle = hex(f.color);
        x.beginPath(); x.moveTo(14, 18); x.quadraticCurveTo(4, 42, 24, 44); x.quadraticCurveTo(44, 42, 34, 18); x.closePath(); x.fill(); x.stroke();
        x.fillStyle = i === 7 ? '#ffd34d' : '#ff4d6d';
        x.beginPath(); x.ellipse(24, 16, 12, 5, 0, 0, Math.PI * 2); x.fill(); x.stroke();
        x.fillStyle = '#fff'; x.font = '14px sans-serif'; x.textAlign = 'center'; x.fillText('福', 24, 36);
        return;
      }
      if (i === 2) {
        // 떡
        x.fillStyle = '#fff8e8';
        x.beginPath(); x.ellipse(24, 30, 17, 11, 0, 0, Math.PI * 2); x.fill(); x.stroke();
        x.fillStyle = hex(f.color);
        x.beginPath(); x.ellipse(24, 24, 15, 9, 0, 0, Math.PI * 2); x.fill(); x.stroke();
        return;
      }
      x.fillStyle = hex(f.color);
      x.beginPath(); x.arc(24, 27, 15, 0, Math.PI * 2); x.fill(); x.stroke();
      if (i === 4) { x.strokeStyle = '#2f7a44'; x.lineWidth = 2; for (const dx of [-7, 0, 7]) { x.beginPath(); x.moveTo(24 + dx, 13); x.quadraticCurveTo(24 + dx * 1.6, 27, 24 + dx, 41); x.stroke(); } x.strokeStyle = INK; }
      x.fillStyle = 'rgba(255,255,255,.7)'; x.beginPath(); x.arc(18, 21, 4, 0, Math.PI * 2); x.fill();
      if (f.leaf) {
        x.fillStyle = '#4cb86a';
        x.beginPath(); x.ellipse(29, 10, 7, 3.5, -0.5, 0, Math.PI * 2); x.fill(); x.lineWidth = 2; x.stroke();
      }
    }),
  );

  if (!loaded('item-shoes')) canvasTex(scene, 'item-shoes', 48, 48, (x) => {
    x.fillStyle = '#ff4d6d'; x.strokeStyle = INK; x.lineWidth = 3;
    x.beginPath(); x.moveTo(14, 10); x.lineTo(26, 10); x.lineTo(26, 28); x.lineTo(40, 32); x.quadraticCurveTo(44, 40, 38, 40); x.lineTo(10, 40); x.closePath(); x.fill(); x.stroke();
    x.fillStyle = '#fff'; x.fillRect(10, 36, 30, 4);
  });
  const candy = (key: string, color: number) => !loaded(key) &&
    canvasTex(scene, key, 48, 48, (x) => {
      x.fillStyle = hex(color); x.strokeStyle = INK; x.lineWidth = 3;
      for (const s of [-1, 1]) { x.beginPath(); x.moveTo(24 + s * 10, 24); x.lineTo(24 + s * 22, 14); x.lineTo(24 + s * 22, 34); x.closePath(); x.fill(); x.stroke(); }
      x.beginPath(); x.arc(24, 24, 11, 0, Math.PI * 2); x.fill(); x.stroke();
      x.strokeStyle = '#fff'; x.lineWidth = 3; x.beginPath(); x.arc(24, 24, 5, 0.5, 4); x.stroke();
    });
  candy('item-candyRange', 0xff8ec7);
  candy('item-candySpeed', 0x3d8bff);
  candy('item-candyRate', 0xffd34d);
  if (!loaded('item-umbrella')) canvasTex(scene, 'item-umbrella', 48, 48, (x) => {
    x.fillStyle = '#b388ff'; x.strokeStyle = INK; x.lineWidth = 3;
    x.beginPath(); x.arc(24, 24, 18, Math.PI, 0); x.closePath(); x.fill(); x.stroke();
    x.beginPath(); x.moveTo(24, 24); x.lineTo(24, 40); x.quadraticCurveTo(24, 44, 18, 42); x.stroke();
  });
  if (!loaded('item-clock')) canvasTex(scene, 'item-clock', 48, 48, (x) => {
    x.fillStyle = '#fff8e8'; x.strokeStyle = INK; x.lineWidth = 3;
    x.beginPath(); x.arc(24, 26, 16, 0, Math.PI * 2); x.fill(); x.stroke();
    x.fillStyle = '#ffd34d'; x.beginPath(); x.arc(13, 11, 5, 0, Math.PI * 2); x.arc(35, 11, 5, 0, Math.PI * 2); x.fill(); x.stroke();
    x.beginPath(); x.moveTo(24, 26); x.lineTo(24, 15); x.moveTo(24, 26); x.lineTo(32, 28); x.stroke();
  });

  // 십자가 세 가지 (규칙 3): 빛 무리 + 둥근 십자가 + 가운데 무늬. 색이 확 다르게 (불 빨강 · 물 파랑 · 천둥 노랑)
  const cross = (key: string, glow: number, fill: number, deco: (x: Ctx) => void) => !loaded(key) &&
    canvasTex(scene, key, 48, 48, (x) => {
      const g = x.createRadialGradient(24, 24, 4, 24, 24, 24);
      g.addColorStop(0, hex(glow, 0.9)); g.addColorStop(0.55, hex(glow, 0.35)); g.addColorStop(1, hex(glow, 0));
      x.fillStyle = g; x.fillRect(0, 0, 48, 48);
      x.fillStyle = hex(fill); x.strokeStyle = INK; x.lineWidth = 3; x.lineJoin = 'round';
      x.beginPath();
      x.moveTo(18, 5); x.lineTo(30, 5); x.lineTo(30, 16); x.lineTo(42, 16); x.lineTo(42, 28); x.lineTo(30, 28);
      x.lineTo(30, 43); x.lineTo(18, 43); x.lineTo(18, 28); x.lineTo(6, 28); x.lineTo(6, 16); x.lineTo(18, 16); x.closePath();
      x.fill(); x.stroke();
      x.fillStyle = 'rgba(255,255,255,.55)'; x.fillRect(20, 7, 3, 8); x.fillRect(8, 18, 8, 3);
      deco(x);
    });
  cross('item-fireCross', 0xff8a3a, 0xff4d3d, (x) => {
    x.fillStyle = '#ffe066';
    x.beginPath(); x.moveTo(24, 13); x.bezierCurveTo(31, 20, 30, 29, 24, 30); x.bezierCurveTo(18, 29, 17, 22, 21, 18); x.bezierCurveTo(21, 23, 24, 22, 24, 13); x.fill();
  });
  cross('item-waterCross', 0x5ec8ff, 0x2f7fff, (x) => {
    x.fillStyle = '#d8f4ff';
    x.beginPath(); x.moveTo(24, 13); x.bezierCurveTo(30, 21, 30, 28, 24, 29); x.bezierCurveTo(18, 28, 18, 21, 24, 13); x.fill();
  });
  cross('item-thunderCross', 0xfff07a, 0xf0b400, (x) => {
    x.fillStyle = '#fffbe0'; x.strokeStyle = INK; x.lineWidth = 1.5;
    x.beginPath(); x.moveTo(26, 11); x.lineTo(19, 23); x.lineTo(24, 23); x.lineTo(21, 33); x.lineTo(30, 19); x.lineTo(25, 19); x.lineTo(28, 11); x.closePath(); x.fill(); x.stroke();
  });
  // 다이아몬드 간식 (십자가로 없앤 요괴, 10,000점): 반짝이는 보석
  if (!loaded('item-diamond')) canvasTex(scene, 'item-diamond', 48, 48, (x) => {
    const g = x.createRadialGradient(24, 24, 2, 24, 24, 24);
    g.addColorStop(0, 'rgba(200,250,255,.9)'); g.addColorStop(1, 'rgba(120,220,255,0)');
    x.fillStyle = g; x.fillRect(0, 0, 48, 48);
    x.strokeStyle = INK; x.lineWidth = 2.5; x.lineJoin = 'round';
    const top = 16, mid = 22, bot = 42;
    x.fillStyle = '#7fe3ff';
    x.beginPath(); x.moveTo(12, top); x.lineTo(36, top); x.lineTo(44, mid); x.lineTo(24, bot); x.lineTo(4, mid); x.closePath(); x.fill();
    x.fillStyle = '#c9f6ff';
    x.beginPath(); x.moveTo(12, top); x.lineTo(24, top); x.lineTo(18, mid); x.lineTo(4, mid); x.closePath(); x.fill();
    x.beginPath(); x.moveTo(24, top); x.lineTo(36, top); x.lineTo(30, mid); x.closePath(); x.fill();
    x.fillStyle = '#3db6e6';
    x.beginPath(); x.moveTo(30, mid); x.lineTo(44, mid); x.lineTo(24, bot); x.closePath(); x.fill();
    x.beginPath(); x.moveTo(12, top); x.lineTo(36, top); x.lineTo(44, mid); x.lineTo(24, bot); x.lineTo(4, mid); x.closePath(); x.stroke();
    x.lineWidth = 1.5;
    x.beginPath(); x.moveTo(4, mid); x.lineTo(44, mid); x.moveTo(18, mid); x.lineTo(24, bot); x.lineTo(30, mid); x.moveTo(24, top); x.lineTo(18, mid); x.moveTo(24, top); x.lineTo(30, mid); x.stroke();
    // 반짝 별
    x.fillStyle = '#fff';
    const star = (cx: number, cy: number, r: number) => { x.beginPath(); x.moveTo(cx, cy - r); x.lineTo(cx + r * 0.25, cy - r * 0.25); x.lineTo(cx + r, cy); x.lineTo(cx + r * 0.25, cy + r * 0.25); x.lineTo(cx, cy + r); x.lineTo(cx - r * 0.25, cy + r * 0.25); x.lineTo(cx - r, cy); x.lineTo(cx - r * 0.25, cy - r * 0.25); x.closePath(); x.fill(); };
    star(38, 9, 6); star(10, 36, 4);
  });
  // 불십자가 불꽃 (오른쪽으로 날아가는 모양, 왼쪽이면 뒤집어 그린다)
  if (!loaded('fireball')) canvasTex(scene, 'fireball', 72, 40, (x) => {
    const g = x.createLinearGradient(0, 0, 72, 0);
    g.addColorStop(0, 'rgba(255,77,61,0)'); g.addColorStop(0.45, 'rgba(255,110,50,.85)'); g.addColorStop(1, 'rgba(255,200,80,1)');
    x.fillStyle = g;
    x.beginPath(); x.moveTo(0, 20); x.quadraticCurveTo(24, 2, 52, 6); x.quadraticCurveTo(72, 10, 70, 20); x.quadraticCurveTo(72, 30, 52, 34); x.quadraticCurveTo(24, 38, 0, 20); x.fill();
    const c = x.createRadialGradient(52, 20, 2, 52, 20, 14);
    c.addColorStop(0, '#fffbe0'); c.addColorStop(0.6, '#ffe066'); c.addColorStop(1, 'rgba(255,224,102,0)');
    x.fillStyle = c; x.beginPath(); x.arc(52, 20, 14, 0, Math.PI * 2); x.fill();
  });

  // 적 탄
  if (!loaded('shot-rock')) canvasTex(scene, 'shot-rock', 32, 32, (x) => {
    x.fillStyle = '#9a8c7e'; x.strokeStyle = INK; x.lineWidth = 3;
    x.beginPath(); x.moveTo(6, 18); x.lineTo(12, 6); x.lineTo(24, 7); x.lineTo(28, 20); x.lineTo(18, 28); x.closePath(); x.fill(); x.stroke();
  });
  if (!loaded('shot-bottle')) canvasTex(scene, 'shot-bottle', 32, 32, (x) => {
    x.fillStyle = '#7cc08a'; x.strokeStyle = INK; x.lineWidth = 3;
    x.beginPath(); x.roundRect(9, 12, 14, 17, 4); x.fill(); x.stroke();
    x.fillStyle = '#c98f58'; x.fillRect(13, 4, 6, 9); x.strokeRect(13, 4, 6, 9);
  });
  if (!loaded('shot-fire')) canvasTex(scene, 'shot-fire', 96, 32, (x) => {
    const g = x.createLinearGradient(0, 0, 96, 0);
    g.addColorStop(0, 'rgba(255,224,102,.95)'); g.addColorStop(0.6, 'rgba(255,138,58,.95)'); g.addColorStop(1, 'rgba(255,77,109,.2)');
    x.fillStyle = g;
    x.beginPath(); x.moveTo(0, 16); x.quadraticCurveTo(30, 0, 96, 6); x.quadraticCurveTo(60, 16, 96, 26); x.quadraticCurveTo(30, 32, 0, 16); x.fill();
  });
  if (!loaded('shot-orb')) canvasTex(scene, 'shot-orb', 32, 32, (x) => {
    const g = x.createRadialGradient(16, 16, 2, 16, 16, 14);
    g.addColorStop(0, '#fff'); g.addColorStop(0.5, '#b388ff'); g.addColorStop(1, 'rgba(107,95,165,.2)');
    x.fillStyle = g; x.beginPath(); x.arc(16, 16, 14, 0, Math.PI * 2); x.fill();
  });
  canvasTex(scene, 'dot', 16, 16, (x) => { x.fillStyle = '#fff'; x.beginPath(); x.arc(8, 8, 7, 0, Math.PI * 2); x.fill(); });
  canvasTex(scene, 'star', 24, 24, (x) => {
    x.fillStyle = '#fff';
    x.beginPath();
    for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + (i * Math.PI) / 5, r = i % 2 ? 5 : 11; x.lineTo(12 + Math.cos(a) * r, 12 + Math.sin(a) * r); }
    x.closePath(); x.fill();
  });
  // 터짐 고리 · 빛 (연쇄 · 클리어 연출)
  canvasTex(scene, 'ring', 64, 64, (x) => { x.strokeStyle = '#fff'; x.lineWidth = 5; x.beginPath(); x.arc(32, 32, 28, 0, Math.PI * 2); x.stroke(); });
  canvasTex(scene, 'flare', 64, 64, (x) => {
    const g = x.createRadialGradient(32, 32, 0, 32, 32, 32);
    g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(0.35, 'rgba(255,255,255,.55)'); g.addColorStop(1, 'rgba(255,255,255,0)');
    x.fillStyle = g; x.fillRect(0, 0, 64, 64);
  });
  if (!loaded('heart')) canvasTex(scene, 'heart', 24, 22, (x) => {
    x.fillStyle = '#ff4d6d'; x.strokeStyle = INK; x.lineWidth = 2.5;
    x.beginPath(); x.moveTo(12, 20); x.bezierCurveTo(-4, 9, 4, -2, 12, 6); x.bezierCurveTo(20, -2, 28, 9, 12, 20); x.fill(); x.stroke();
  });
}

/** 라운드 판 그림 (바탕 + 발판). 같은 캔버스 텍스처 'board' 에 다시 그린다 */
export function drawBoard(scene: Phaser.Scene, def: RoundDef, overBg = false) {
  const look = REGIONS[def.region - 1];
  const key = 'board';
  let t = scene.textures.exists(key) ? (scene.textures.get(key) as Phaser.Textures.CanvasTexture) : null;
  if (!t) t = scene.textures.createCanvas(key, BOARD_W * RES, BOARD_H * RES);
  if (!t) return;
  const x = t.getContext();
  x.setTransform(RES, 0, 0, RES, 0, 0);
  const P = TILE_PX;
  x.clearRect(0, 0, BOARD_W, BOARD_H);
  // 바탕: 밤하늘 + 지역 빛이 아래에서 은은하게. 지역 배경 위(overBg)면 반투명으로 덮어 배경이 비치되 거품 · 요괴가 잘 보이게
  x.fillStyle = hex(BOARD_BG, overBg ? BOARD_DIM : 1);
  x.fillRect(0, 0, BOARD_W, BOARD_H);
  const g = x.createLinearGradient(0, 0, 0, BOARD_H);
  g.addColorStop(0, hex(look.glow, 0));
  g.addColorStop(1, hex(look.glow, 0.22));
  x.fillStyle = g;
  x.fillRect(0, 0, BOARD_W, BOARD_H);
  // 작은 별 (라운드마다 같은 자리)
  let seed = def.n * 9301 + 49297;
  const rnd = () => ((seed = (seed * 9301 + 49297) % 233280) / 233280);
  x.fillStyle = 'rgba(255,255,255,.35)';
  for (let i = 0; i < (overBg ? 0 : 40); i++) { x.beginPath(); x.arc(rnd() * BOARD_W, rnd() * BOARD_H * 0.8, 0.6 + rnd() * 1.4, 0, Math.PI * 2); x.fill(); }
  // 발판: 칸마다 둥근 블록 + 윗면 밝게 + 아래 그림자
  // 발판 그림(tiles)이 있으면 지역 줄에서 골라 그린다: 위가 빈 칸 = 윗면 있는 블록, 아니면 속 블록 (2종을 칸 자리로 섞는다)
  const tiles = scene.textures.exists('tiles') ? (scene.textures.get('tiles').getSourceImage() as CanvasImageSource) : null;
  const solid = (r: number, c: number) => r >= 0 && r < ROWS && c >= 0 && c < COLS && def.rows[r][c] === '#';
  for (let r = 0; r < ROWS; r++) {
    for (let c = 0; c < COLS; c++) {
      if (!solid(r, c)) continue;
      const px = c * P, py = r * P;
      if (tiles) {
        const col = (solid(r - 1, c) ? 2 : 0) + ((((c * 73856093) ^ (r * 19349663) ^ (def.n * 83492791)) >>> 5) & 1);
        x.drawImage(tiles, col * TILE_SRC + 0.5, (def.region - 1) * TILE_SRC + 0.5, TILE_SRC - 1, TILE_SRC - 1, px, py, P, P);
        if (!solid(r + 1, c)) { x.fillStyle = 'rgba(0,0,0,.25)'; x.fillRect(px + 1, py + P, P - 2, 3); }
        continue;
      }
      x.fillStyle = hex(look.edge);
      x.fillRect(px, py, P, P);
      x.fillStyle = hex(look.tile);
      x.beginPath(); x.roundRect(px + 1, py + 1, P - 2, P - 3, 4); x.fill();
      if (!solid(r - 1, c)) { x.fillStyle = hex(look.top); x.fillRect(px + 1, py + 1, P - 2, 5); }
      x.fillStyle = 'rgba(255,255,255,.25)';
      x.fillRect(px + 4, py + 8, 3, 3);
      if (!solid(r + 1, c)) { x.fillStyle = 'rgba(0,0,0,.25)'; x.fillRect(px, py + P, P, 3); }
    }
  }
  t.refresh();
}
