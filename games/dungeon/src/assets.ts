/**
 * 시아던전 그림 — 모든 그림은 이 파일에서 이름(텍스처 키)으로 부른다 (ASSETS.md 대응표).
 *
 *  - 주인공: public/art/hero/<직업>.webp (무손실) + .json (같은 크기 칸 격자, 오른쪽을 봄, 발 기준선 foot). 1배로 그린다.
 *    동작 이름이 없으면 ANIM_FALLBACK 순서로 대신하고, 파일이 아예 없으면 코드로 그린 사람 (makeFallbacks).
 *  - 요괴 12종: public/art/foe/<종류>.png + .json 동작 시트 (왼쪽을 봄, 처음에 불러옴). 말 탄 요괴는 public/art/boss/rider (처음에 불러옴).
 *    보스 13: public/art/boss/<종류>.png + .json — 그 장을 시작할 때만 불러오고 (loadChapterArt) 다른 장 것은 지운다.
 *    시트를 못 불러오면 옛 그림 (열두길 · 카드배틀 한 장짜리, 그때 가서 불러옴) → 그것도 없으면 코드 그림 (fb-<종류>).
 *  - 소품 · 아이콘: public/art/prop · icon (없으면 코드 그림 / 이모지). 자루 · 항아리 · 보통 상자 · 건초 · 우물 · 떨어진 것은 다른 게임 그림을
 *    빌드할 때 가져온다 (import.meta.glob → 이 패키지의 해시 붙은 파일, 복사 안 함).
 *  - 배경: 길 = 공용 shared/images/regions/<id>.webp (1920×960), 보스방 7곳 · 엔딩 4장 · 바닥 띠 12 · 승강 배경 2 = public/art/bg.
 *    실행 중 주소로 부르고 지금 장 것만 남긴다 (loadRegionBg · loadChapterArt).
 */
import Phaser from 'phaser';
import type { DropKind, EnemyKind, PropKind } from './rules.ts';

// ---------------- 주인공 ----------------

export const HERO_IDS = ['knight', 'mage', 'elf', 'cleric', 'thief'] as const;
export type HeroId = (typeof HERO_IDS)[number];
export const HERO_INFO: Record<HeroId, { name: string; color: number; special: string; specialName: string; specialNote: string }> = {
  knight: { name: '기사', color: 0x4aa8ff, special: '🛡️', specialName: '막기', specialNote: '누르고 있는 동안 앞에서 오는 공격을 막아요 (천천히 걸을 수 있음)' },
  mage: { name: '마법사', color: 0xb388ff, special: '🔮', specialName: '구슬', specialNote: '마법 구슬이 화면 끝까지. 누르고 있으면 계속, 횟수 없음' },
  elf: { name: '엘프', color: 0x3fbf5f, special: '🏹', specialName: '화살', specialNote: '화살이 화면 끝까지. 누르고 있으면 계속, 횟수 없음' },
  cleric: { name: '성직자', color: 0xff9ad5, special: '☀️', specialName: '언데드', specialNote: '빛을 퍼뜨려 망령을 없애고 다른 요괴는 큰 피해를 주며 밀어내요 (8초 기다림)' },
  thief: { name: '도적', color: 0xff4d6d, special: '🗡️', specialName: '단검', specialNote: '단검을 횟수 없이 던져요. 상자 앞에서는 따기 (덫도 풀어요)' },
};

export interface HeroAnim { start: number; count: number }
export interface HeroSheet { fw: number; fh: number; foot: number; cx: number; cols: number; anims: Record<string, HeroAnim>; fallback?: boolean }
/** 불러온 시트 정보 (Boot 에서 채움) */
export const SHEETS: Partial<Record<string, HeroSheet>> = {};
export const heroKey = (cls: string) => `hero-${cls}`;
export const heroJsonKey = (cls: string) => `hero-json-${cls}`;
export const faceUrl = (cls: string) => new URL(`art/hero/face-${cls}.png`, document.baseURI).href;

/** 없는 동작은 이 순서로 대신한다 */
export const ANIM_FALLBACK: Record<string, string[]> = {
  idle: [],
  walk: ['idle'],
  dash: ['walk', 'idle'],
  atk1: ['atk2', 'atk3', 'idle'],
  atk2: ['atk1', 'atk3', 'idle'],
  atk3: ['atk2', 'atk1', 'idle'],
  jump: ['idle'],
  jumpAtk: ['atk1', 'jump'],
  downAtk: ['atk3', 'jump'],
  dashAtk: ['atk3', 'atk1'],
  slide: ['dash', 'walk'],
  upper: ['atk3', 'atk1'],
  guard: ['special', 'idle'],
  special: ['cast', 'throw', 'item', 'atk1'],
  cast: ['bigCast', 'item', 'throw', 'special', 'idle'],
  bigCast: ['cast', 'item', 'throw', 'idle'],
  pray: ['cast', 'item', 'idle'],
  heal: ['cast', 'item', 'idle'],
  blink: ['dash', 'idle'],
  throw: ['item', 'atk1'],
  potion: ['item', 'idle'],
  item: ['throw', 'idle'],
  lockpick: ['pickup', 'item', 'idle'],
  pickup: ['item', 'idle'],
  mega: ['atk3'],
  hurt: ['idle'],
  down: ['hurt', 'idle'],
  getup: ['idle'],
  dead: ['down', 'hurt'],
  win: ['idle'],
};
/** 이름 → 실제 있는 동작 */
export function animOf(sheet: HeroSheet, name: string): HeroAnim {
  const a = sheet.anims[name];
  if (a) return a;
  for (const n of ANIM_FALLBACK[name] ?? []) if (sheet.anims[n]) return sheet.anims[n];
  return sheet.anims.idle ?? { start: 0, count: 1 };
}

// ---------------- 요괴 · 보스 · 소품 · 아이템 (다른 게임 그림, 빌드 때 가져옴) ----------------

const ART = import.meta.glob(
  [
    '../../twelve/public/art/e-imp.png', '../../twelve/public/art/e-acorn.png', '../../twelve/public/art/e-wisp.png',
    '../../twelve/public/art/e-guard-elite.png', '../../twelve/public/art/e-guard.png', '../../twelve/public/art/e-club.png',
    '../../twelve/public/art/e-shade.png', '../../twelve/public/art/e-skeleton.png', '../../twelve/public/art/e-ferryman.png', '../../twelve/public/art/e-mud.png',
    '../../twelve/public/art/b-bigDokkaebi.png', '../../twelve/public/art/b-bigDokkaebi-atk.png',
    '../../twelve/public/art/b-bulgasal.png', '../../twelve/public/art/b-bulgasal-atk.png',
    '../../twelve/public/art/b-gumiho.png', '../../twelve/public/art/b-gumiho-atk.png', '../../card/public/art/b-gumiho-hit.png',
    '../../twelve/public/art/b-dueoksini.png', '../../twelve/public/art/b-dueoksini-atk.png', '../../card/public/art/b-dueoksini-hit.png',
    '../../twelve/public/art/b-gangcheori.png', '../../twelve/public/art/b-gangcheori-atk.png', '../../card/public/art/b-gangcheori-hit.png',
    '../../twelve/public/art/b-imugi.png', '../../twelve/public/art/b-imugi-atk.png', '../../card/public/art/b-imugi-hit.png',
    '../../twelve/public/art/b-centipede.png', '../../twelve/public/art/b-centipede-atk.png', '../../card/public/art/b-centipede-hit.png',
    '../../twelve/public/art/b-jangsanbeom.png', '../../twelve/public/art/b-jangsanbeom-atk.png', '../../card/public/art/b-jangsanbeom-hit.png',
    '../../twelve/public/art/b-guardCaptain.png', '../../twelve/public/art/b-guardCaptain-atk.png', '../../card/public/art/b-guardCaptain-hit.png',
    '../../twelve/public/art/b-yagwanggwi.png', '../../twelve/public/art/b-yagwanggwi-atk.png', '../../card/public/art/b-yagwanggwi-hit.png',
    '../../twelve/public/art/b-final.png', '../../twelve/public/art/b-final-atk.png',
    '../../twelve/public/art/b-yeomra.png', '../../twelve/public/art/b-yeomra-atk.png', '../../card/public/art/b-yeomra-hit.png',
    '../../war/public/art/horse.png',
    '../../twelve/public/art/p-burr.png', '../../twelve/public/art/p-fire.png', '../../twelve/public/art/p-orb.png', '../../twelve/public/art/p-arrow.png',
    '../../twelve/public/art/chest.png', '../../twelve/public/art/ic-coin.png', '../../twelve/public/art/ic-hp.png', '../../twelve/public/art/ic-stone.png',
    '../../twelve/public/art/ic-sword.png', '../../twelve/public/art/ic-armor.png', '../../twelve/public/art/ic-key.png', '../../twelve/public/art/ic-u-ox.png',
    '../../twelve/public/art/ic-acc-speed.png', '../../twelve/public/art/ic-acc-mp.png', '../../twelve/public/art/ic-acc-coin.png', '../../twelve/public/art/ic-acc-potion.png',
    '../../finger/public/art/e-imp-hit.png', '../../finger/public/art/e-skeleton-hit.png',
    '../../card/public/art/b-bigDokkaebi-hit.png', '../../card/public/art/e-wisp-hit.png', '../../card/public/art/e-club-hit.png', '../../card/public/art/b-bulgasal-hit.png',
    '../../village/public/art/b-straw-1.png', '../../village/public/art/b-jar-1.png', '../../village/public/art/b-haystack-1.png', '../../village/public/art/b-well-1.png',
    '../../village/public/art/b-jangseung-1.png',
    '../../bubble/public/art/food-apple.png', '../../bubble/public/art/food-peach.png', '../../bubble/public/art/food-pouch.png',
    '../../defense/public/art/p-shuriken.png', '../../defense/public/art/p-feather.png', '../../defense/public/art/fx-bell.png',
  ],
  { query: '?url', import: 'default', eager: true },
) as Record<string, string>;
const artUrl = (path: string) => ART[`../../${path}.png`] ?? null;

/**
 * 요괴 모양: 화면 키(px, 서 있는 몸) · 대체 색. 그림은 동작 시트 (FOE_SHEETS[종류]) 가 먼저이고,
 * key · hit · atk(448 칸 2개) · faces(1 = 오른쪽) · atkFaces 는 시트를 못 불러왔을 때 쓰는 옛 그림 (한 장짜리) 것
 */
export interface EnemyLook {
  key: string; hit: string | null; atk: string | null; height: number; faces: 1 | -1; color: number;
  /** 옛 그림으로 그릴 때만 쓰는 물들임 (그림자 무사 · 석상 요괴 · 그림자 용 — 시트에는 제 그림이 있다) */
  oldTint?: number;
  /** 공격 시트 두 칸이 바라보는 쪽 (없으면 faces) · 둘레 기운 색 (그림자 보스) */
  atkFaces?: readonly [1 | -1, 1 | -1]; aura?: number;
  /** 변종 (규칙 19): 제 시트 (VARIANT_KINDS) 를 못 불러왔을 때 이 종류의 동작 시트 · 옛 그림을 빌려 쓰고 (art), 그때만 물들임 (tint). 칸 고르는 법 (던지기 · 잡기 …) 은 늘 art 종류를 따른다 */
  art?: EnemyKind; tint?: number;
}
/** 동작 시트 (요괴 · 보스 · 말 탄 요괴): 같은 크기 칸, 모두 왼쪽을 봄. h = 서 있는 키 (칸 px) — 화면 배율 = ENEMY_LOOK.height / h */
export interface FoeSheet { fw: number; fh: number; foot: number; cx: number; cols: number; h: number; cells: Record<string, number[]>; moves: Record<string, string> }
export const FOE_SHEETS: Partial<Record<string, FoeSheet>> = {};
export const foeKey = (kind: string) => `foe-${kind}`;
const foeJsonKey = (kind: string) => `foe-json-${kind}`;
export const fallbackKey = (kind: string) => `fb-${kind}`;
/** 처음에 불러오는 시트 (요괴 12 + 말 탄 요괴). 보스는 장마다 */
export const FOE_KINDS = ['goblin', 'thrower', 'shield', 'captain', 'club', 'winged', 'undead', 'caster', 'slime', 'shadow', 'statueFoe', 'wisp'] as const;
/** 변종 4종의 제 시트 (2026-12-17, public/art/foe/<kind>.png · json — 처음에 같이 불러온다). 못 불러오면 ENEMY_LOOK.art 시트에 색 */
export const VARIANT_KINDS = ['rusher', 'bomber', 'wraith', 'brute'] as const;
export const RIDER_KIND = 'rider';
const BOSS_KINDS = ['bigWisp', 'rockGiant', 'gumiho', 'mortar', 'fireSnake', 'imugi', 'windYokai', 'cloudYokai', 'monkeyKing', 'thunderRooster', 'shadowBoss', 'yokaiKing', 'shadowDragon'] as const;
/** 그 종류의 바탕 종류 (변종은 빌린 종류 — 칸 고르는 법 · 대체 시트) */
export const artOf = (kind: string): string => ENEMY_LOOK[kind as EnemyKind]?.art ?? kind;
/** 그 종류를 그릴 시트 이름: 제 시트가 불러와졌으면 그것, 아니면 바탕 종류 (변종의 대체) */
export const sheetOf = (kind: string): string => (FOE_SHEETS[kind] ? kind : artOf(kind));
const sheetDir = (kind: string) => ((FOE_KINDS as readonly string[]).includes(kind) || (VARIANT_KINDS as readonly string[]).includes(kind) ? 'foe' : 'boss');

export const ENEMY_LOOK: Record<EnemyKind, EnemyLook> = {
  goblin: { key: 'en-goblin', hit: 'en-goblin-hit', atk: null, height: 112, faces: 1, color: 0xff4d4d },
  thrower: { key: 'en-thrower', hit: null, atk: null, height: 124, faces: -1, color: 0x7a4a2a },
  shield: { key: 'en-guard', hit: null, atk: null, height: 128, faces: 1, color: 0x8a9aa8 },
  captain: { key: 'en-guard', hit: null, atk: null, height: 160, faces: 1, color: 0x8a9aa8 },
  club: { key: 'en-club', hit: 'en-club-hit', atk: null, height: 150, faces: 1, color: 0xb0703a },
  winged: { key: 'en-shade', hit: null, atk: null, height: 100, faces: -1, color: 0x2a3a6a },
  undead: { key: 'en-skel', hit: 'en-skel-hit', atk: null, height: 118, faces: 1, color: 0xeeeedd },
  caster: { key: 'en-ferry', hit: null, atk: null, height: 130, faces: 1, color: 0x6a8aa8 },
  slime: { key: 'en-mud', hit: null, atk: null, height: 84, faces: 1, color: 0x7a5030 },
  shadow: { key: 'en-soldier', hit: null, atk: null, height: 140, faces: 1, color: 0x3a2a5a, oldTint: 0x5a3a8a },
  statueFoe: { key: 'en-giant', hit: null, atk: null, height: 132, faces: 1, color: 0x8a8a8a, oldTint: 0xa0a0a0 },
  // 변종 (규칙 19, 2026-12-13): 제 시트 (VARIANT_KINDS, 2026-12-17) 가 먼저, 못 불러오면 art 시트를 tint 로 물들여 쓴다
  rusher: { key: 'en-goblin', hit: 'en-goblin-hit', atk: null, height: 112, faces: 1, color: 0xff7a3a, art: 'goblin', tint: 0xffa070 },
  bomber: { key: 'en-thrower', hit: null, atk: null, height: 124, faces: -1, color: 0xff9a3c, art: 'thrower', tint: 0xffc070 },
  wraith: { key: 'en-skel', hit: 'en-skel-hit', atk: null, height: 120, faces: 1, color: 0x8ad0ff, art: 'undead', tint: 0x9fd8ff },
  brute: { key: 'en-club', hit: 'en-club-hit', atk: null, height: 178, faces: 1, color: 0x8a2a2a, art: 'club', tint: 0xd08080 },
  wisp: { key: 'en-wisp', hit: 'en-wisp-hit', atk: null, height: 62, faces: 1, color: 0x6fb8ff },
  bigWisp: { key: 'en-boss', hit: 'en-boss-hit', atk: 'en-boss-atk', height: 300, faces: -1, color: 0xff9ad5 },
  rockGiant: { key: 'en-giant', hit: 'en-giant-hit', atk: 'en-giant-atk', height: 330, faces: 1, color: 0x8a96a8 },
  // 3장부터의 보스 (열두길 보스 그림). 방아 요괴는 공격 시트가 다른 요괴 그림이라 쓰지 않는다 (코드 연출)
  gumiho: { key: 'en-gumiho', hit: 'en-gumiho-hit', atk: 'en-gumiho-atk', height: 270, faces: 1, color: 0xff9a3c, atkFaces: [1, 1] },
  mortar: { key: 'en-mortar', hit: 'en-mortar-hit', atk: null, height: 300, faces: 1, color: 0xa86a3a },
  fireSnake: { key: 'en-firesnake', hit: 'en-firesnake-hit', atk: 'en-firesnake-atk', height: 250, faces: 1, color: 0xff4d1a, atkFaces: [1, -1] },
  imugi: { key: 'en-imugi', hit: 'en-imugi-hit', atk: 'en-imugi-atk', height: 310, faces: 1, color: 0x4aa8ff, atkFaces: [1, -1] },
  windYokai: { key: 'en-wind', hit: 'en-wind-hit', atk: 'en-wind-atk', height: 280, faces: 1, color: 0x6fd65a, atkFaces: [1, 1] },
  cloudYokai: { key: 'en-cloud', hit: 'en-cloud-hit', atk: 'en-cloud-atk', height: 300, faces: 1, color: 0xf2f6ff, atkFaces: [1, -1] },
  monkeyKing: { key: 'en-monkey', hit: 'en-monkey-hit', atk: 'en-monkey-atk', height: 280, faces: 1, color: 0x4a78d6, atkFaces: [1, -1] },
  thunderRooster: { key: 'en-rooster', hit: 'en-rooster-hit', atk: 'en-rooster-atk', height: 290, faces: 1, color: 0x2a3a6a, atkFaces: [1, 1] },
  shadowBoss: { key: 'en-shadowboss', hit: null, atk: 'en-shadowboss-atk', height: 310, faces: 1, color: 0x3a2a5a, atkFaces: [1, -1], aura: 0x8a5ad6 },
  yokaiKing: { key: 'en-king', hit: 'en-king-hit', atk: 'en-king-atk', height: 320, faces: 1, color: 0xd63a3a, atkFaces: [1, -1] },
  shadowDragon: { key: 'en-imugi', hit: 'en-imugi-hit', atk: 'en-imugi-atk', height: 350, faces: 1, color: 0x3a2a5a, oldTint: 0x8a6ad0, atkFaces: [1, -1], aura: 0xb388ff },
};
const ENEMY_FILES: Record<string, string> = {
  'en-goblin': 'twelve/public/art/e-imp', 'en-goblin-hit': 'finger/public/art/e-imp-hit',
  'en-thrower': 'twelve/public/art/e-acorn',
  'en-guard': 'twelve/public/art/e-guard-elite', 'en-soldier': 'twelve/public/art/e-guard',
  'en-club': 'twelve/public/art/e-club', 'en-club-hit': 'card/public/art/e-club-hit',
  'en-shade': 'twelve/public/art/e-shade',
  'en-skel': 'twelve/public/art/e-skeleton', 'en-skel-hit': 'finger/public/art/e-skeleton-hit',
  'en-ferry': 'twelve/public/art/e-ferryman',
  'en-mud': 'twelve/public/art/e-mud',
  'en-boss': 'twelve/public/art/b-bigDokkaebi', 'en-boss-hit': 'card/public/art/b-bigDokkaebi-hit',
  'en-giant': 'twelve/public/art/b-bulgasal', 'en-giant-hit': 'card/public/art/b-bulgasal-hit',
  'en-wisp': 'twelve/public/art/e-wisp', 'en-wisp-hit': 'card/public/art/e-wisp-hit',
  'en-gumiho': 'twelve/public/art/b-gumiho', 'en-gumiho-hit': 'card/public/art/b-gumiho-hit',
  'en-mortar': 'twelve/public/art/b-dueoksini', 'en-mortar-hit': 'card/public/art/b-dueoksini-hit',
  'en-firesnake': 'twelve/public/art/b-gangcheori', 'en-firesnake-hit': 'card/public/art/b-gangcheori-hit',
  'en-imugi': 'twelve/public/art/b-imugi', 'en-imugi-hit': 'card/public/art/b-imugi-hit',
  'en-wind': 'twelve/public/art/b-centipede', 'en-wind-hit': 'card/public/art/b-centipede-hit',
  'en-cloud': 'twelve/public/art/b-jangsanbeom', 'en-cloud-hit': 'card/public/art/b-jangsanbeom-hit',
  'en-monkey': 'twelve/public/art/b-guardCaptain', 'en-monkey-hit': 'card/public/art/b-guardCaptain-hit',
  'en-rooster': 'twelve/public/art/b-yagwanggwi', 'en-rooster-hit': 'card/public/art/b-yagwanggwi-hit',
  'en-shadowboss': 'twelve/public/art/b-final',
  'en-king': 'twelve/public/art/b-yeomra', 'en-king-hit': 'card/public/art/b-yeomra-hit',
};
/** 공격 시트 (448 칸 2개: 준비 · 공격) */
const ATK_FILES: Record<string, string> = {
  'en-boss-atk': 'twelve/public/art/b-bigDokkaebi-atk', 'en-giant-atk': 'twelve/public/art/b-bulgasal-atk',
  'en-gumiho-atk': 'twelve/public/art/b-gumiho-atk',
  'en-firesnake-atk': 'twelve/public/art/b-gangcheori-atk',
  'en-imugi-atk': 'twelve/public/art/b-imugi-atk',
  'en-wind-atk': 'twelve/public/art/b-centipede-atk',
  'en-cloud-atk': 'twelve/public/art/b-jangsanbeom-atk',
  'en-monkey-atk': 'twelve/public/art/b-guardCaptain-atk',
  'en-rooster-atk': 'twelve/public/art/b-yagwanggwi-atk',
  'en-shadowboss-atk': 'twelve/public/art/b-final-atk',
  'en-king-atk': 'twelve/public/art/b-yeomra-atk',
};
/** 그림의 실제 몸 높이 비율 (투명 여백 빼고) · 발 자리 (그림 높이 비율) */
export const ART_FIT: Record<string, { fill: number; foot: number }> = {
  'en-goblin': { fill: 0.9, foot: 0.95 }, 'en-goblin-hit': { fill: 0.9, foot: 0.95 }, 'en-thrower': { fill: 0.97, foot: 0.97 },
  'en-guard': { fill: 0.97, foot: 0.97 }, 'en-soldier': { fill: 0.9, foot: 0.95 },
  'en-club': { fill: 0.9, foot: 0.95 }, 'en-club-hit': { fill: 0.9, foot: 0.95 },
  'en-shade': { fill: 0.97, foot: 0.98 }, 'en-skel': { fill: 0.9, foot: 0.95 }, 'en-skel-hit': { fill: 0.9, foot: 0.95 },
  'en-ferry': { fill: 0.97, foot: 0.98 }, 'en-mud': { fill: 0.77, foot: 0.885 },
  'en-boss': { fill: 0.9, foot: 0.95 }, 'en-boss-hit': { fill: 0.9, foot: 0.95 }, 'en-boss-atk': { fill: 0.95, foot: 0.97 },
  'en-giant': { fill: 0.74, foot: 0.87 }, 'en-giant-hit': { fill: 0.74, foot: 0.87 }, 'en-giant-atk': { fill: 0.94, foot: 0.985 },
  'en-wisp': { fill: 0.9, foot: 0.95 }, 'en-wisp-hit': { fill: 0.9, foot: 0.95 },
  'en-gumiho': { fill: 0.78, foot: 0.887 }, 'en-gumiho-hit': { fill: 0.78, foot: 0.887 }, 'en-gumiho-atk': { fill: 0.91, foot: 0.987 },
  'en-mortar': { fill: 0.9, foot: 0.949 }, 'en-mortar-hit': { fill: 0.9, foot: 0.949 },
  'en-firesnake': { fill: 0.69, foot: 0.842 }, 'en-firesnake-hit': { fill: 0.69, foot: 0.842 }, 'en-firesnake-atk': { fill: 0.82, foot: 0.987 },
  'en-imugi': { fill: 0.9, foot: 0.95 }, 'en-imugi-hit': { fill: 0.9, foot: 0.95 }, 'en-imugi-atk': { fill: 0.97, foot: 0.987 },
  'en-wind': { fill: 0.86, foot: 0.93 }, 'en-wind-hit': { fill: 0.86, foot: 0.93 }, 'en-wind-atk': { fill: 0.97, foot: 0.987 },
  'en-cloud': { fill: 0.82, foot: 0.912 }, 'en-cloud-hit': { fill: 0.82, foot: 0.912 }, 'en-cloud-atk': { fill: 0.87, foot: 0.987 },
  'en-monkey': { fill: 0.9, foot: 0.949 }, 'en-monkey-hit': { fill: 0.9, foot: 0.949 }, 'en-monkey-atk': { fill: 0.96, foot: 0.987 },
  'en-rooster': { fill: 0.9, foot: 0.949 }, 'en-rooster-hit': { fill: 0.9, foot: 0.949 }, 'en-rooster-atk': { fill: 0.97, foot: 0.987 },
  'en-shadowboss': { fill: 0.97, foot: 0.984 }, 'en-shadowboss-hit': { fill: 0.97, foot: 0.984 }, 'en-shadowboss-atk': { fill: 0.97, foot: 0.987 },
  'en-king': { fill: 0.9, foot: 0.95 }, 'en-king-hit': { fill: 0.9, foot: 0.95 }, 'en-king-atk': { fill: 0.97, foot: 0.987 },
};

/** 이 패키지 public/art 의 파일 주소 (HTML <img> · CSS 변수에는 전체 주소로 — 배포 base './' 함정) */
export const localArt = (rel: string) => new URL(`art/${rel}`, document.baseURI).href;

/**
 * 소품: 키 · 이 게임 그림 (public/art/prop/<local>.png) · 다른 게임 그림 (file) · 화면에서 그림 전체 높이 (px) · 발 자리 (높이 비율).
 * local 을 못 불러오면 코드 그림 (makeFallbacks) — 그때는 code 의 높이 · 발 자리 (코드 그림 캔버스에 맞춘 옛 값).
 * 몸 칸 (엔진 PROP_BODY) 에 맞춘 크기: 수레 88 · 나무통 44 · 울타리 120 · 종 32 · 석상 48 폭
 */
export const PROP_LOOK: Record<PropKind, { key: string; file: string | null; local?: string; height: number; foot: number; code?: { height: number; foot: number } }> = {
  sack: { key: 'prop-sack', file: 'village/public/art/b-straw-1', height: 104 * 272 / 163, foot: 0.96 },
  jar: { key: 'prop-jar', file: 'village/public/art/b-jar-1', height: 96 * 272 / 117, foot: 0.97 },
  chest: { key: 'prop-chest', file: 'twelve/public/art/chest', height: 70 * 128 / 98, foot: 0.88 },
  cart: { key: 'prop-cart', file: null, local: 'cart', height: 104, foot: 140 / 150, code: { height: 84, foot: 0.97 } },
  hay: { key: 'prop-hay', file: 'village/public/art/b-haystack-1', height: 104 * 272 / 193, foot: 0.965 },
  barrel: { key: 'prop-barrel', file: null, local: 'barrel', height: 84, foot: 133 / 140, code: { height: 84, foot: 0.97 } },
  well: { key: 'prop-well', file: 'village/public/art/b-well-1', height: 124 * 272 / 188, foot: 0.965 },
  fence: { key: 'prop-fence', file: null, local: 'fence', height: 100, foot: 121 / 130, code: { height: 78, foot: 0.95 } },
  gate: { key: 'prop-gate', file: null, local: 'gate', height: 210, foot: 296 / 300, code: { height: 190, foot: 0.98 } },
  bell: { key: 'prop-bell', file: null, local: 'bell', height: 146, foot: 273 / 280, code: { height: 120, foot: 0.97 } },
  fireStatue: { key: 'prop-firestatue', file: null, local: 'fireStatue', height: 140, foot: 205 / 220, code: { height: 136, foot: 0.97 } },
};
/** 그 밖의 소품 그림 (public/art/prop): 열린 문 · 봉인 상자 (닫힘 / 풀림) · 덫 상자 · 발판 (꺼짐 / 켜짐) · 계단 · 승강 발판 · 구름 · 절벽 턱 · 굴 입구 */
export const PROP_EXTRA: Record<string, { local: string; height: number; foot: number }> = {
  'prop-gate-open': { local: 'gate-open', height: 210, foot: 296 / 300 },
  'prop-chest-sealed': { local: 'chest-sealed', height: 96, foot: 117 / 130 },
  'prop-chest-open': { local: 'chest-sealed-open', height: 108, foot: 134 / 149 },
  'prop-chest-trap': { local: 'chest-trap', height: 94, foot: 117 / 130 },
  'prop-plate': { local: 'plate', height: 48, foot: 44 / 80 },
  'prop-plate-lit': { local: 'plate-lit', height: 48, foot: 42 / 77 },
  'prop-stairs': { local: 'stairs', height: 170, foot: 165 / 170 },
  'prop-lift': { local: 'lift', height: 300, foot: 296 / 300 },
  'prop-cloud': { local: 'cloud', height: 130, foot: 39 / 130 },
  'prop-ledge': { local: 'ledge', height: 250, foot: 40 / 250 },
  'prop-cave': { local: 'cave', height: 260, foot: 242 / 260 },
  // 보스방 문 (돌 아치, 정면) · 내려가는 계단 (바닥의 돌 구멍 — foot = 구멍 가운데)
  'prop-door': { local: 'door', height: 214, foot: 296 / 300 },
  'prop-stairs-down': { local: 'stairs-down', height: 110, foot: 0.5 },
};
/** 미는 석상 (돌하르방 — 석상 요괴의 잠든 칸과 같은 모습). 못 불러오면 코드 그림 */
export const STATUE_LOOK = { key: 'statue', local: 'statue', height: 138, foot: 202 / 220 };

export const DROP_LOOK: Record<'gold' | 'bigGold' | 'gem' | 'food' | 'bigFood', { key: string; file: string; size: number }> = {
  gold: { key: 'drop-gold', file: 'twelve/public/art/ic-coin', size: 30 },
  bigGold: { key: 'drop-pouch', file: 'bubble/public/art/food-pouch', size: 40 },
  gem: { key: 'drop-gem', file: 'twelve/public/art/ic-stone', size: 32 },
  food: { key: 'drop-food', file: 'bubble/public/art/food-apple', size: 36 },
  bigFood: { key: 'drop-bigfood', file: 'bubble/public/art/food-peach', size: 44 },
};
/** 아이템 · 장비 아이콘: 다른 게임 그림 (포션 · 화살 · 무기 · 갑옷 · 장신구 · 열쇠) */
const ICON_FILES: Record<string, string> = {
  'ico-potion': 'twelve/public/art/ic-hp', 'ico-sarrow': 'twelve/public/art/p-arrow',
  'ico-weapon': 'twelve/public/art/ic-sword', 'ico-armor': 'twelve/public/art/ic-armor',
  'ico-acc-boots': 'twelve/public/art/ic-acc-speed', 'ico-acc-amulet': 'twelve/public/art/ic-acc-mp', 'ico-acc-charm': 'twelve/public/art/ic-acc-coin',
  'ico-acc-hpRing': 'twelve/public/art/ic-acc-potion', 'ico-key': 'twelve/public/art/ic-key',
};
/** 이 게임 아이콘 (public/art/icon/<파일>.png, 96×96): 던지는 것 · 쓰는 것 · 마법 반지 7 · 부활 깃털 · 이름 있는 무기 */
const ICON_LOCAL: Record<string, string> = {
  'ico-dagger': 'dagger', 'ico-hammer': 'hammer', 'ico-oil': 'oil', 'ico-dart': 'dart', 'ico-cloak': 'cloak', 'ico-bigPotion': 'bigPotion', 'ico-feather': 'feather',
  'ico-rArrow': 'rArrow', 'ico-rFireball': 'rFireball', 'ico-rBolt': 'rBolt', 'ico-rIce': 'rIce', 'ico-rHeal': 'rHeal', 'ico-rHaste': 'rHaste', 'ico-rBless': 'rBless',
  'ico-cursed': 'cursed', 'ico-holy': 'holy',
};
/** 그림을 못 불러왔을 때의 이모지 한 글자 */
const ICON_EMOJI: Record<string, string> = {
  'ico-bigPotion': '⚗️', 'ico-hammer': '🔨', 'ico-oil': '🛢️', 'ico-dart': '📍', 'ico-cloak': '🧥', 'ico-ring': '💍', 'ico-item': '🎁',
  'ico-dagger': '🗡️', 'ico-feather': '🪶', 'ico-cursed': '🗡️', 'ico-holy': '⚔️',
  'ico-rArrow': '💍', 'ico-rFireball': '💍', 'ico-rBolt': '💍', 'ico-rIce': '💍', 'ico-rHeal': '💍', 'ico-rHaste': '💍', 'ico-rBless': '💍',
};
/** 떨어진 물건 글자 → 아이콘 텍스처 키 */
export function itemTexKey(code: string): string {
  if (code.startsWith('acc:')) return `ico-acc-${code.slice(4)}`;
  if (code.startsWith('weapon')) return 'ico-weapon';
  if (code.startsWith('armor')) return 'ico-armor';
  if (code === 'feather') return 'ico-feather';
  if (/^r[A-Z]/.test(code)) return ICON_LOCAL[`ico-${code}`] ? `ico-${code}` : 'ico-ring';
  const m = /^([a-zA-Z]+?)\d*$/.exec(code);
  const k = m ? m[1] : code;
  const key = `ico-${k}`;
  return ICON_FILES[key] || ICON_LOCAL[key] || ICON_EMOJI[key] ? key : 'ico-item';
}

/**
 * HTML 에 쓰는 아이콘 주소 (정보판 링 칸 · 링 고르기 · 상점 · 터치 버튼) → 전체 주소 (없으면 null → 이모지).
 * 주문은 spellIconUrl (주문 id), 물건은 iconUrl (물건 글자 · 링 칸의 던지는 것 · 반지) — 'holy' 처럼 주문과 물건 (성스러운 무기) 이 같은 이름이 있어 따로 부른다.
 * ICON_READY 에 들어 있는 주소는 이미 불러온 것 — 바로 그림으로 그린다 (아니면 이모지를 먼저 보이고 불러와지면 바꾼다).
 */
const SPELL_IDS = ['arrow', 'fireball', 'bolt', 'ice', 'haste', 'meteor', 'heal', 'hold', 'bless', 'holy'];
export const spellIconUrl = (id: string): string | null => (SPELL_IDS.includes(id) ? localArt(`icon/sp-${id}.png`) : null);
export function iconUrl(code: string): string | null {
  const key = itemTexKey(code);
  if (ICON_LOCAL[key]) return localArt(`icon/${ICON_LOCAL[key]}.png`);
  const u = ICON_FILES[key] ? artUrl(ICON_FILES[key]) : null;
  return u ? new URL(u, document.baseURI).href : null;
}
export const ICON_READY = new Set<string>();
/** 아이콘을 미리 불러 둔다 (화면이 처음 뜰 때 이모지 → 그림으로 깜빡이지 않게) */
export function preloadIcons() {
  const codes = ['dagger', 'potion', 'sarrow', 'hammer', 'oil', 'dart', 'cloak', 'bigPotion', 'feather', 'cursed', 'holy',
    'rArrow', 'rFireball', 'rBolt', 'rIce', 'rHeal', 'rHaste', 'rBless', 'weapon1', 'armor1', 'acc:boots', 'acc:amulet', 'acc:charm', 'acc:hpRing'];
  for (const u of [...SPELL_IDS.map(spellIconUrl), ...codes.map(iconUrl)]) {
    if (!u || ICON_READY.has(u)) continue;
    const img = new Image();
    img.onload = () => ICON_READY.add(u);
    img.src = u;
  }
}

/** 보스 '떨어지는 것' 조각 (public/art/prop/rain.png, 128 칸 4×2: 칸 = look 순서, 윗줄 떨어짐 · 아랫줄 깨짐, 기준점 = 칸 아래 가운데). 없으면 코드 그림 */
export const RAIN_KEY = 'fx-rain';
export const RAIN_LOOKS = ['rock', 'fire', 'ice', 'dark'] as const;
export const RAIN_CELL = { size: 128, foot: 124 / 128 };
export const SHOT_KEYS = { rock: 'shot-rock', dagger: 'drop-dagger', fire: 'shot-fire', ice: 'shot-orb', arrow: 'shot-arrow' } as const;
export const BULL_KEY = 'bull';
/** 말 탄 요괴의 옛 그림 (시트를 못 불러왔을 때만): 시아대전 말 + 도깨비 졸개 */
export const HORSE_KEY = 'horse';

/** 떨어진 것 그림 (kind 별) */
export function dropTexKey(kind: DropKind, value: number, item: string): { key: string; size: number } {
  switch (kind) {
    case 'gold': return value >= 50 ? { key: DROP_LOOK.bigGold.key, size: DROP_LOOK.bigGold.size } : { key: DROP_LOOK.gold.key, size: DROP_LOOK.gold.size };
    case 'gem': return { key: DROP_LOOK.gem.key, size: value >= 100 ? 40 : DROP_LOOK.gem.size };
    case 'food': return value >= 50 ? { key: DROP_LOOK.bigFood.key, size: DROP_LOOK.bigFood.size } : { key: DROP_LOOK.food.key, size: DROP_LOOK.food.size };
    case 'cursed': return { key: 'ico-cursed', size: 58 };
    default: return { key: itemTexKey(item), size: /^r[A-Z]/.test(item) ? 40 : 36 };
  }
}

// ---------------- 배경 ----------------

/** 지역 배경 모양: 바닥 시작 (그림 높이 비율 — 0.5배로 그릴 때) · 이어 그릴 바닥 색 · 그림을 조금 어둡게 (보스방 가운데 밝은 것) */
export interface RegionLook { groundAt: number; floor: number; floor2: number; tint?: number }
export const REGION_LOOK: Record<string, RegionLook> = {
  r01: { groundAt: 0.79, floor: 0x8fca62, floor2: 0x7cb956 },
  r02: { groundAt: 0.79, floor: 0xaaca69, floor2: 0x95b85a },
  r03: { groundAt: 0.79, floor: 0x638049, floor2: 0x55703e },
  r04: { groundAt: 0.76, floor: 0x20435a, floor2: 0x1a3849 },
  r05: { groundAt: 0.81, floor: 0xaecb6d, floor2: 0x99b85e },
  r06: { groundAt: 0.81, floor: 0xc0b6a1, floor2: 0xa99f8b },
  r07: { groundAt: 0.785, floor: 0xaccb6c, floor2: 0x97b85d },
  r08: { groundAt: 0.85, floor: 0xfbf8f0, floor2: 0xe4e0d4 },
  r09: { groundAt: 0.83, floor: 0xc4beb5, floor2: 0xaea89f },
  r10: { groundAt: 0.87, floor: 0x536075, floor2: 0x465265 },
  r11: { groundAt: 0.84, floor: 0x3e4b6b, floor2: 0x333f5c },
  r12: { groundAt: 0.785, floor: 0xebc990, floor2: 0xd6b47c },
  b01: { groundAt: 0.76, floor: 0x5a4030, floor2: 0x4c3628 },
  b02: { groundAt: 0.72, floor: 0x4e2f19, floor2: 0x412713 },
  b05: { groundAt: 0.7, floor: 0x18515d, floor2: 0x12434d },
  b06: { groundAt: 0.75, floor: 0x3e394d, floor2: 0x332f40 },
  b12: { groundAt: 0.75, floor: 0x1e1524, floor2: 0x171019 },
  // 이 게임 그림 (public/art/bg — bg.json 의 groundY / 960): 보스방 7 · 엔딩 4 · 타이틀
  'boss-tiger': { groundAt: 714 / 960, floor: 0x2d3a2f, floor2: 0x25302a },
  'boss-rabbit': { groundAt: 729 / 960, floor: 0x193950, floor2: 0x143044 },
  'boss-horse': { groundAt: 729 / 960, floor: 0x666c4c, floor2: 0x585d41 },
  'boss-sheep': { groundAt: 758 / 960, floor: 0x9a96ae, floor2: 0x86829a, tint: 0xe2e0ee },
  'boss-monkey': { groundAt: 756 / 960, floor: 0x66535e, floor2: 0x574650 },
  'boss-rooster': { groundAt: 786 / 960, floor: 0x35435a, floor2: 0x2c384c },
  'boss-dog': { groundAt: 759 / 960, floor: 0x272e57, floor2: 0x20264a },
  'ending-moon-shrine': { groundAt: 746 / 960, floor: 0xf3d7af, floor2: 0xe0c49c },
  'ending-moon-roof': { groundAt: 787 / 960, floor: 0x505c70, floor2: 0x444f61 },
  'ending-cave-shrine': { groundAt: 744 / 960, floor: 0xbfae95, floor2: 0xab9a82 },
  'ending-cave-roof': { groundAt: 712 / 960, floor: 0xebc78c, floor2: 0xd6b47c },
  // 던전풍 길 (2026-12-04, ROAD_THEME): 동굴 · 무너진 성터 · 지하 사당 · 어두운 숲 — floor = 그림 맨 바닥 색 (bg.json groundColor)
  'road-cave': { groundAt: 730 / 960, floor: 0x2c2c4c, floor2: 0x24243f },
  'road-ruin': { groundAt: 744 / 960, floor: 0x222b50, floor2: 0x1c2443 },
  'road-shrine': { groundAt: 698 / 960, floor: 0x2a2034, floor2: 0x221a2b },
  'road-forest': { groundAt: 706 / 960, floor: 0x1a3044, floor2: 0x152839 },
  // 구간 전용 길 (2026-12-17, SECTION_LOOK): 달토끼 사당 · 산호 동굴 · 버려진 잔치 마당
  'road-moon': { groundAt: 700 / 960, floor: 0x2c2a4d, floor2: 0x242240 },
  'road-coral': { groundAt: 730 / 960, floor: 0x15425a, floor2: 0x11374b },
  'road-feast': { groundAt: 711 / 960, floor: 0x3b2534, floor2: 0x311e2b },
  title: { groundAt: 0.8, floor: 0x8a7a70, floor2: 0x7a6a60 },
  // 숨은 방 (보랏빛 굴, 한 화면) — 방에 들어갈 때 불러온다
  room: { groundAt: 734 / 960, floor: 0x403454, floor2: 0x352b46 },
};
export const regionLook = (id: string): RegionLook => REGION_LOOK[id] ?? REGION_LOOK.r01;
export const bgKey = (id: string) => `bg-${id}`;
const worldRoot = () => new URL('../../', document.baseURI);
const isLocalBg = (id: string) => id.startsWith('road-') || id.startsWith('boss-') || id.startsWith('ending-') || id === 'title' || id === ROOM_BG;
export const bgUrl = (id: string) => (isLocalBg(id) ? localArt(`bg/${id}.webp`) : new URL(`shared/images/regions/${id}.webp`, worldRoot()).href);
/** 숨은 방 그림 */
export const ROOM_BG = 'room';
/** 좁은 구간 뒤쪽 벽 (public/art/bg/wall-<종류>.webp, 192 높이, 좌우로 이어짐): 지역 → 종류 (없으면 판자벽) */
const WALL_KINDS = ['plank', 'bamboo', 'rock', 'stone'] as const;
const WALL_OF: Record<string, (typeof WALL_KINDS)[number]> = { tiger: 'bamboo', snake: 'rock', dog: 'stone' };
export const wallKey = (region: string) => `wall-${WALL_OF[region] ?? 'plank'}`;
/** 메뉴 뒤 그림 (타이틀) — 늘 남겨 둔다 */
export const TITLE_BG = 'title';
/** 보스방 그림: 이 게임에 그 지역 그림이 있으면 그것 (대나무숲 · 달나라 · 초원 · 구름 목장 · 산속 사원 · 장터 지붕 · 밤 골목), 없으면 엔진이 적은 공용 그림 */
const BOSS_ROOMS = ['tiger', 'rabbit', 'horse', 'sheep', 'monkey', 'rooster', 'dog'];
export const bossBgOf = (ch: { id: string; bg: string; bossBg: string }) => (BOSS_ROOMS.includes(ch.id) ? `boss-${ch.id}` : REGION_LOOK[ch.bossBg] ? ch.bossBg : ch.bg);
/** 엔딩 id → 엔딩 그림 (엔진 endings.ts 의 bg 는 지역 배경 id — 그림이 없을 때의 대체) */
export const endingBgOf = (endingId: string, fallback: string) => (REGION_LOOK[`ending-${endingId}`] ? `ending-${endingId}` : fallback);

/** 바닥 띠 (public/art/bg/floor-<지역>.webp, 1920×320, 좌우로 이어짐) · 그 띠의 평균 색 (bg.json meanColor) */
export const FLOOR_MEAN: Record<string, number> = {
  rat: 0x94c154, ox: 0xb2b54f, dragon: 0x94b856, horse: 0x94be54, tiger: 0x3f4d29, rabbit: 0x1e4953, snake: 0x81766f, sheep: 0xece4e5,
  monkey: 0xa4a09c, rooster: 0x4a5566, dog: 0x4e4e65, pig: 0xd0ad8c,
  // 던전풍 길 테마 띠 (floorOf)
  cave: 0x352f3f, ruin: 0x2d363f, shrine: 0x3c2d35, forest: 0x202a2d,
  // 구간 전용 띠 (2026-12-17)
  moon: 0x2d314b, coral: 0x233f52, feast: 0x3a2f39,
};
export const floorKey = (region: string) => `floor-${region}`;
/**
 * 길 배경 테마 (2026-12-04 사용자: 마을 같다 → 던전 느낌으로): 지역 → 테마. 이 게임 그림 `bg/road-<테마>` · `bg/floor-<테마>` 가
 * REGION_LOOK · FLOOR_MEAN 에 있으면 공용 지역 그림 (shared/images/regions) · 지역 바닥 띠 대신 쓴다. 보스방 · 엔딩 · 좁은 구간 벽은 그대로.
 */
export const ROAD_THEME: Readonly<Record<string, string>> = {
  rat: 'cave', snake: 'cave', dragon: 'cave', pig: 'cave',
  ox: 'ruin', horse: 'ruin', rooster: 'ruin',
  rabbit: 'shrine', sheep: 'shrine', monkey: 'shrine',
  tiger: 'forest', dog: 'forest',
};
/** 그 장의 길 배경 id (테마 그림이 있으면 그것, 없으면 엔진이 적은 공용 지역 그림) */
export const roadBgOf = (ch: { id: string; bg: string }) => { const t = ROAD_THEME[ch.id]; return t && REGION_LOOK[`road-${t}`] ? `road-${t}` : ch.bg; };
/** 그 장의 바닥 띠 이름 (테마 띠가 있으면 그것) */
export const floorOf = (region: string) => { const t = ROAD_THEME[region]; return t && FLOOR_MEAN[t] !== undefined ? t : region; };
/**
 * 구간마다 배경 (2026-12-13 사용자: 배경이 단조롭다 → 구간마다 다르게, 맵 이름도 배경에 맞춰 바꿈). 지역 → 구간 번호 순서로
 * { bg: 길 그림 (REGION_LOOK 의 id — 공용 지역 rNN · 공용 보스방 bNN · 개울 w-river · 이 게임 road-<테마> · boss-<지역>),
 *   floor: 바닥 띠 (FLOOR_MEAN 의 이름), tint: 그림 · 띠 물들임 (해 질 녘 · 밤 · 붉은 굴 …) }.
 * 표에 없는 구간은 마지막 칸, 지역이 없으면 예전 길 테마 (roadBgOf · floorOf). 보스방 · 엔딩은 그대로.
 * 구간이 바뀌면 PlayScene 이 앞 그림을 서서히 지우며 (교차 페이드) 바꾼다. 새 그림이 필요하면 art/spritecook/REDRAW-QUEUE.md.
 */
export interface SectionLook { bg: string; floor: string; tint?: number }
const DUSK = 0xf2c8b4, MOON = 0xb8c8ff;
export const SECTION_LOOK: Readonly<Record<string, readonly SectionLook[]>> = {
  rat: [{ bg: 'r01', floor: 'rat', tint: DUSK }, { bg: 'road-cave', floor: 'cave' }],
  ox: [{ bg: 'r02', floor: 'ox', tint: DUSK }, { bg: 'w-river', floor: 'horse', tint: 0xe8b8a8 }, { bg: 'road-ruin', floor: 'ruin', tint: 0xffe0c0 }],
  tiger: [{ bg: 'r03', floor: 'tiger', tint: 0xd8e8c8 }, { bg: 'road-forest', floor: 'forest' }, { bg: 'road-cave', floor: 'cave', tint: 0xb8e8b0 }],
  rabbit: [{ bg: 'r04', floor: 'rabbit' }, { bg: 'r04', floor: 'rabbit', tint: MOON }, { bg: 'road-moon', floor: 'moon' }],
  snake: [{ bg: 'road-cave', floor: 'cave' }, { bg: 'b06', floor: 'snake', tint: 0xffc0a0 }, { bg: 'road-cave', floor: 'cave', tint: 0xffa088 }],
  dragon: [{ bg: 'r05', floor: 'dragon', tint: 0xc8d0f0 }, { bg: 'road-coral', floor: 'coral' }, { bg: 'road-ruin', floor: 'ruin', tint: 0x98e0f0 }],
  horse: [{ bg: 'r07', floor: 'horse', tint: 0xffd4b0 }, { bg: 'w-river', floor: 'horse', tint: 0xffc8a0 }, { bg: 'road-ruin', floor: 'ruin', tint: 0xffc890 }],
  sheep: [{ bg: 'r08', floor: 'sheep' }, { bg: 'r08', floor: 'sheep', tint: 0xf0e0ff }, { bg: 'r08', floor: 'sheep', tint: 0xe8b8d8 }],
  monkey: [{ bg: 'r09', floor: 'monkey', tint: 0xffd8c0 }, { bg: 'road-shrine', floor: 'shrine' }, { bg: 'road-shrine', floor: 'shrine', tint: 0xff9a90 }],
  rooster: [{ bg: 'r10', floor: 'rooster' }, { bg: 'r10', floor: 'rooster', tint: 0xffb890 }, { bg: 'road-ruin', floor: 'ruin', tint: 0xd8d0ff }],
  dog: [{ bg: 'r11', floor: 'dog' }, { bg: 'road-ruin', floor: 'ruin', tint: 0xc8a8ff }, { bg: 'road-cave', floor: 'cave', tint: 0xc0a0ff }],
  pig: [{ bg: 'road-feast', floor: 'feast' }, { bg: 'road-shrine', floor: 'shrine' }, { bg: 'road-ruin', floor: 'ruin', tint: 0xff9090 }],
};
/** 그 장 i 번째 구간의 배경 */
export function sectionLookOf(ch: { id: string; bg: string }, i: number): SectionLook {
  const list = SECTION_LOOK[ch.id];
  if (list?.length) return list[Math.max(0, Math.min(list.length - 1, i))];
  return { bg: roadBgOf(ch), floor: floorOf(ch.id) };
}
/** 그 장에서 쓰는 바닥 띠 이름 전부 (loadChapterArt) */
export const floorsOf = (ch: { id: string; bg: string; sections: readonly unknown[] }) => [...new Set(ch.sections.map((_, i) => sectionLookOf(ch, i).floor))];
/** 배경 id → 그 그림이 그리는 길 테마 (숲 도깨비불 등 분위기) */
export const themeOfBg = (bg: string) => (bg.startsWith('road-') ? bg.slice(5) : '');

/** 승강 구간 배경 (960×1472, 위아래로 이어짐): 동굴 (아래로) · 구름 (위로) */
export const liftBgKey = (dir: 'up' | 'down') => (dir === 'up' ? 'lift-cloud' : 'lift-cave');

/** 파일 하나를 불러온다 (이미 있으면 바로). done(ok) 은 한 번만 */
function loadOne(scene: Phaser.Scene, type: 'image' | 'spritesheet' | 'json', key: string, queue: (load: Phaser.Loader.LoaderPlugin) => void, done: (ok: boolean) => void) {
  const has = () => (type === 'json' ? scene.cache.json.exists(key) : scene.textures.exists(key));
  if (has()) { done(true); return; }
  const load = scene.load;
  const off = () => { load.off(`filecomplete-${type}-${key}`, ok); load.off('loaderror', bad); };
  const ok = () => { off(); done(has()); };
  const bad = (f: Phaser.Loader.File) => { if (f.key === key) { off(); done(false); } };
  load.once(`filecomplete-${type}-${key}`, ok);
  load.on('loaderror', bad);
  queue(load);
  if (!load.isLoading()) load.start();
}

/** 지역 배경을 불러온다 (이미 있으면 바로). keep 말고는 지운다 (1920×960 한 장 ≈ 7MB) */
export function loadRegionBg(scene: Phaser.Scene, id: string, done: (ok: boolean) => void, keep: string[] = []) {
  // 타이틀 그림은 TitleScene 이 쓰고 있을 수 있음 — 지우지 않는다
  const want = new Set([id, TITLE_BG, ...keep]);
  for (const k of Object.keys(REGION_LOOK)) if (!want.has(k) && scene.textures.exists(bgKey(k))) scene.textures.remove(bgKey(k));
  if (!REGION_LOOK[id]) { done(false); return; }
  loadOne(scene, 'image', bgKey(id), (load) => load.image(bgKey(id), bgUrl(id)), done);
}

/** 옛 그림 (한 장짜리) 을 불러온다 — 시트를 못 불러온 요괴 · 보스만 */
function loadOldArt(scene: Phaser.Scene, kind: string, done: () => void) {
  const look = ENEMY_LOOK[kind as EnemyKind];
  const jobs: [('image' | 'spritesheet'), string, string][] = [];
  if (kind === RIDER_KIND) {
    const h = artUrl('war/public/art/horse'); if (h) jobs.push(['spritesheet', HORSE_KEY, h]);
    const g = artUrl(ENEMY_FILES['en-goblin']); if (g) jobs.push(['image', 'en-goblin', g]);
  } else if (look) {
    for (const k of [look.key, look.hit]) { const u = k && ENEMY_FILES[k] ? artUrl(ENEMY_FILES[k]) : null; if (k && u) jobs.push(['image', k, u]); }
    const a = look.atk && ATK_FILES[look.atk] ? artUrl(ATK_FILES[look.atk]) : null;
    if (look.atk && a) jobs.push(['spritesheet', look.atk, a]);
  }
  let left = jobs.length;
  if (!left) { done(); return; }
  for (const [type, key, url] of jobs) {
    loadOne(scene, type, key, (load) => {
      if (type === 'image') load.image(key, url);
      else load.spritesheet(key, url, key === HORSE_KEY ? { frameWidth: 288, frameHeight: 256 } : { frameWidth: 448, frameHeight: 448 });
    }, () => { if (--left === 0) done(); });
  }
}

/** 시트 JSON 을 읽어 표에 올린다 (모자란 값이 있으면 false) */
function readFoeJson(scene: Phaser.Scene, kind: string): FoeSheet | null {
  const j = scene.cache.json.get(foeJsonKey(kind)) as (Partial<FoeSheet> & { stand?: number; idleH?: number }) | undefined;
  if (!j || !(Number(j.fw) > 0) || !(Number(j.fh) > 0) || !j.cells) return null;
  const h = Number(j.stand ?? j.idleH ?? j.foot ?? j.fh);
  return { fw: j.fw!, fh: j.fh!, foot: j.foot ?? j.fh!, cx: j.cx ?? j.fw! / 2, cols: j.cols ?? 1, h: h > 0 ? h : j.fh!, cells: j.cells, moves: j.moves ?? {} };
}
/** 동작 시트 하나 (JSON → PNG). 못 불러오면 옛 그림을 대신 불러온다. done(시트로 그릴 수 있나) */
export function loadFoeSheet(scene: Phaser.Scene, kind: string, done: (ok: boolean) => void) {
  if (FOE_SHEETS[kind] && scene.textures.exists(foeKey(kind))) { done(true); return; }
  const dir = sheetDir(kind);
  const fail = () => { delete FOE_SHEETS[kind]; loadOldArt(scene, kind, () => done(false)); };
  loadOne(scene, 'json', foeJsonKey(kind), (load) => load.json(foeJsonKey(kind), `art/${dir}/${kind}.json`), (ok) => {
    const sh = ok ? readFoeJson(scene, kind) : null;
    if (!sh) { fail(); return; }
    loadOne(scene, 'spritesheet', foeKey(kind), (load) => load.spritesheet(foeKey(kind), `art/${dir}/${kind}.png`, { frameWidth: sh.fw, frameHeight: sh.fh }), (ok2) => {
      if (!ok2) { fail(); return; }
      FOE_SHEETS[kind] = sh;
      done(true);
    });
  });
}

/**
 * 장을 시작할 때: 그 장의 보스 시트 · 바닥 띠 · 승강 배경만 불러오고 다른 장 것은 지운다 (보스 시트 한 장 ≈ 2500×700 = 7MB).
 * 쓰고 있는 그림은 부르는 쪽이 먼저 치운다 (PlayScene 이 요괴 · 바닥 그림을 없앤 뒤 부른다). 다 오면 done.
 */
let chapterWant: { bosses: string[]; floors: string[]; lifts: ('up' | 'down')[] } | null = null;
export function loadChapterArt(scene: Phaser.Scene, want: { bosses: string[]; floors: string[]; lifts: ('up' | 'down')[] }, done: () => void = () => {}) {
  chapterWant = want;
  for (const k of BOSS_KINDS) {
    if (want.bosses.includes(k)) continue;
    if (scene.textures.exists(foeKey(k))) scene.textures.remove(foeKey(k));
    delete FOE_SHEETS[k];
    const look = ENEMY_LOOK[k];
    // 옛 보스 그림 (대체로 불러왔던 것). en-giant 는 석상 요괴의 옛 그림이기도 해서 남긴다
    for (const key of [look.key, look.hit, look.atk]) if (key && key !== 'en-giant' && !want.bosses.some((w) => { const l = ENEMY_LOOK[w as EnemyKind]; return l && (l.key === key || l.hit === key || l.atk === key); }) && scene.textures.exists(key)) scene.textures.remove(key);
  }
  for (const r of Object.keys(FLOOR_MEAN)) if (!want.floors.includes(r) && scene.textures.exists(floorKey(r))) scene.textures.remove(floorKey(r));
  for (const d of ['up', 'down'] as const) if (!want.lifts.includes(d) && scene.textures.exists(liftBgKey(d))) scene.textures.remove(liftBgKey(d));
  let left = 1;
  const one = () => { if (--left === 0) done(); };
  // 다 오기 전에 장이 바뀌었으면 (다음 loadChapterArt 가 이미 지우고 지나감) 늦게 온 그림을 여기서 지운다 (보스 시트 한 장 ≈ 7MB)
  const stale = () => chapterWant !== want;
  const drop = (key: string) => { if (scene.textures.exists(key)) scene.textures.remove(key); };
  for (const k of want.bosses) {
    left++;
    loadFoeSheet(scene, k, () => { if (stale() && !chapterWant?.bosses.includes(k)) { drop(foeKey(k)); delete FOE_SHEETS[k]; } one(); });
  }
  for (const f of want.floors) {
    if (FLOOR_MEAN[f] === undefined) continue;
    left++; const key = floorKey(f);
    loadOne(scene, 'image', key, (load) => load.image(key, `art/bg/${key}.webp`), () => { if (stale() && !chapterWant?.floors.includes(f)) drop(key); one(); });
  }
  for (const d of want.lifts) {
    left++; const key = liftBgKey(d);
    loadOne(scene, 'image', key, (load) => load.image(key, `art/bg/${key}.webp`), () => { if (stale() && !chapterWant?.lifts.includes(d)) drop(key); one(); });
  }
  one();
}

// ---------------- 불러오기 ----------------

export function queueArt(load: Phaser.Loader.LoaderPlugin) {
  for (const id of HERO_IDS) load.json(heroJsonKey(id), `art/hero/${id}.json`);
  for (const k of [...FOE_KINDS, ...VARIANT_KINDS, RIDER_KIND]) load.json(foeJsonKey(k), `art/${sheetDir(k)}/${k}.json`);
  load.spritesheet(RAIN_KEY, 'art/prop/rain.png', { frameWidth: RAIN_CELL.size, frameHeight: RAIN_CELL.size });
  const shots: [string, string][] = [
    [SHOT_KEYS.fire, 'twelve/public/art/p-fire'], [SHOT_KEYS.ice, 'twelve/public/art/p-orb'],
    [SHOT_KEYS.arrow, 'twelve/public/art/p-arrow'], [SHOT_KEYS.dagger, 'defense/public/art/p-shuriken'], [BULL_KEY, 'twelve/public/art/ic-u-ox'],
  ];
  for (const [k, f] of shots) { const u = artUrl(f); if (u) load.image(k, u); }
  load.image(SHOT_KEYS.rock, 'art/foe/rock.png');
  for (const p of Object.values(PROP_LOOK)) {
    if (p.local) load.image(p.key, `art/prop/${p.local}.png`);
    else if (p.file) { const u = artUrl(p.file); if (u) load.image(p.key, u); }
  }
  for (const [key, p] of Object.entries(PROP_EXTRA)) load.image(key, `art/prop/${p.local}.png`);
  load.image(STATUE_LOOK.key, `art/prop/${STATUE_LOOK.local}.png`);
  for (const k of WALL_KINDS) load.image(`wall-${k}`, `art/bg/wall-${k}.webp`);
  for (const d of Object.values(DROP_LOOK)) { const u = artUrl(d.file); if (u) load.image(d.key, u); }
  for (const [k, f] of Object.entries(ICON_FILES)) { const u = artUrl(f); if (u) load.image(k, u); }
  for (const [k, f] of Object.entries(ICON_LOCAL)) load.image(k, `art/icon/${f}.png`);
  load.image(bgKey(TITLE_BG), bgUrl(TITLE_BG));
}

/** 시트 JSON 이 오면 그 PNG 를 칸 크기대로 (주인공 5 · 요괴 12 · 말 탄 요괴). 못 온 요괴 시트는 옛 그림으로 */
export function queueSheets(scene: Phaser.Scene, done: () => void) {
  let n = 0;
  for (const id of HERO_IDS) {
    const j = scene.cache.json.get(heroJsonKey(id)) as HeroSheet | undefined;
    if (!j || !(j.fw > 0) || !(j.fh > 0) || !j.anims) continue;
    SHEETS[id] = { fw: j.fw, fh: j.fh, foot: j.foot, cx: j.cx, cols: j.cols, anims: j.anims };
    scene.load.spritesheet(heroKey(id), `art/hero/${id}.webp`, { frameWidth: j.fw, frameHeight: j.fh });
    n++;
  }
  const kinds: string[] = [...FOE_KINDS, ...VARIANT_KINDS, RIDER_KIND];
  const read: Record<string, FoeSheet> = {};
  for (const k of kinds) {
    const sh = readFoeJson(scene, k);
    if (!sh) continue;
    read[k] = sh;
    scene.load.spritesheet(foeKey(k), `art/${sheetDir(k)}/${k}.png`, { frameWidth: sh.fw, frameHeight: sh.fh });
    n++;
  }
  const after = () => {
    const missing: string[] = [];
    // 변종의 제 시트가 없으면 빌린 시트로 그리니 (sheetOf) 옛 그림을 부를 일이 없다
    for (const k of kinds) { if (read[k] && scene.textures.exists(foeKey(k))) FOE_SHEETS[k] = read[k]; else if (!(VARIANT_KINDS as readonly string[]).includes(k)) missing.push(k); }
    let left = missing.length;
    if (!left) { done(); return; }
    for (const k of missing) loadOldArt(scene, k, () => { if (--left === 0) done(); });
  };
  if (!n) { after(); return; }
  scene.load.once('complete', after);
  scene.load.start();
}

type Ctx = CanvasRenderingContext2D;
const hex = (c: number, a = 1) => `rgba(${(c >> 16) & 255},${(c >> 8) & 255},${c & 255},${a})`;
const INK = '#2a1a10';
/** 코드로 그린 텍스처 키 (그림을 못 불러와 대신 그린 것 — 그림과 보는 쪽 · 크기가 다를 수 있어 화면이 묻는다) */
export const CODE_DRAWN = new Set<string>();
function canvasTex(scene: Phaser.Scene, key: string, w: number, h: number, draw: (x: Ctx) => void) {
  if (scene.textures.exists(key)) return;
  const t = scene.textures.createCanvas(key, w, h);
  if (!t) return;
  CODE_DRAWN.add(key);
  draw(t.getContext());
  t.refresh();
}
const emojiTex = (scene: Phaser.Scene, key: string, ch: string, size = 64) =>
  canvasTex(scene, key, size, size, (x) => { x.font = `${Math.round(size * 0.78)}px "Segoe UI Emoji","Apple Color Emoji","Noto Color Emoji",sans-serif`; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText(ch, size / 2, size / 2 + size * 0.04); });

/** 못 불러온 그림은 코드 그림으로 */
export function makeFallbacks(scene: Phaser.Scene) {
  // 주인공: 칸 하나짜리 사람 (모든 동작이 이 칸)
  for (const id of HERO_IDS) {
    if (scene.textures.exists(heroKey(id)) && SHEETS[id]) continue;
    const c = HERO_INFO[id].color;
    canvasTex(scene, heroKey(id), 120, 160, (x) => {
      x.lineWidth = 4; x.strokeStyle = INK;
      x.fillStyle = hex(c); x.beginPath(); x.roundRect(34, 60, 52, 70, 14); x.fill(); x.stroke();
      x.fillStyle = '#ffe0c2'; x.beginPath(); x.arc(60, 40, 24, 0, Math.PI * 2); x.fill(); x.stroke();
      x.fillStyle = INK; x.beginPath(); x.arc(68, 38, 3, 0, Math.PI * 2); x.fill();
      x.fillStyle = hex(c); x.fillRect(40, 128, 14, 28); x.fillRect(66, 128, 14, 28); x.strokeRect(40, 128, 14, 28); x.strokeRect(66, 128, 14, 28);
      x.strokeStyle = '#d9e2ec'; x.lineWidth = 6; x.beginPath(); x.moveTo(84, 96); x.lineTo(114, 60); x.stroke();
    });
    SHEETS[id] = { fw: 120, fh: 160, foot: 156, cx: 60, cols: 1, anims: { idle: { start: 0, count: 1 } }, fallback: true };
  }
  // 요괴 · 보스: 시트도 옛 그림도 없을 때의 코드 그림 (종류마다 색만 다름)
  for (const [kind, look] of Object.entries(ENEMY_LOOK)) {
    canvasTex(scene, fallbackKey(kind), 128, 128, (x) => {
      x.fillStyle = hex(look.color); x.strokeStyle = INK; x.lineWidth = 5;
      x.beginPath(); x.ellipse(64, 72, 44, 50, 0, 0, Math.PI * 2); x.fill(); x.stroke();
      x.fillStyle = '#fff'; x.beginPath(); x.arc(50, 62, 9, 0, Math.PI * 2); x.arc(78, 62, 9, 0, Math.PI * 2); x.fill();
      x.fillStyle = INK; x.beginPath(); x.arc(52, 63, 4, 0, Math.PI * 2); x.arc(80, 63, 4, 0, Math.PI * 2); x.fill();
      x.fillStyle = '#ffd34d'; x.beginPath(); x.moveTo(56, 26); x.lineTo(64, 4); x.lineTo(72, 26); x.fill(); x.stroke();
    });
  }
  if (!scene.textures.exists(SHOT_KEYS.rock)) canvasTex(scene, SHOT_KEYS.rock, 48, 48, (x) => { x.fillStyle = '#7a8a3a'; x.strokeStyle = INK; x.lineWidth = 3; x.beginPath(); x.arc(24, 24, 16, 0, Math.PI * 2); x.fill(); x.stroke(); });
  if (!scene.textures.exists(SHOT_KEYS.fire)) canvasTex(scene, SHOT_KEYS.fire, 64, 40, (x) => { const g = x.createRadialGradient(40, 20, 2, 36, 20, 30); g.addColorStop(0, '#fff6c0'); g.addColorStop(0.4, '#ff9a3c'); g.addColorStop(1, 'rgba(255,60,20,0)'); x.fillStyle = g; x.fillRect(0, 0, 64, 40); });
  if (!scene.textures.exists(SHOT_KEYS.ice)) canvasTex(scene, SHOT_KEYS.ice, 48, 48, (x) => { x.fillStyle = '#9fe8ff'; x.strokeStyle = INK; x.lineWidth = 3; x.beginPath(); x.arc(24, 24, 16, 0, Math.PI * 2); x.fill(); x.stroke(); });
  if (!scene.textures.exists(SHOT_KEYS.arrow)) canvasTex(scene, SHOT_KEYS.arrow, 128, 40, (x) => { x.strokeStyle = '#8a5a3a'; x.lineWidth = 5; x.beginPath(); x.moveTo(10, 20); x.lineTo(110, 20); x.stroke(); x.fillStyle = '#d9e2ec'; x.beginPath(); x.moveTo(126, 20); x.lineTo(106, 10); x.lineTo(106, 30); x.fill(); });
  if (!scene.textures.exists(SHOT_KEYS.dagger)) canvasTex(scene, SHOT_KEYS.dagger, 48, 48, (x) => { x.fillStyle = '#d9e2ec'; x.strokeStyle = INK; x.lineWidth = 3; x.beginPath(); x.moveTo(24, 2); x.lineTo(30, 24); x.lineTo(24, 46); x.lineTo(18, 24); x.closePath(); x.fill(); x.stroke(); });
  if (!scene.textures.exists(BULL_KEY)) emojiTex(scene, BULL_KEY, '🐂', 96);
  if (!scene.textures.exists(STATUE_LOOK.key)) canvasTex(scene, STATUE_LOOK.key, 120, 200, (x) => { x.fillStyle = '#9a8a72'; x.strokeStyle = INK; x.lineWidth = 5; x.beginPath(); x.roundRect(30, 30, 60, 160, 20); x.fill(); x.stroke(); x.fillStyle = INK; x.fillRect(44, 70, 10, 6); x.fillRect(66, 70, 10, 6); x.fillRect(48, 100, 24, 6); });

  // 수레 · 나무통 · 울타리 · 문 · 종 · 불 뿜는 석상: 그림 (public/art/prop) 을 못 불러왔을 때의 코드 그림. canvasTex 는 이미 있는 키를 건너뛴다
  canvasTex(scene, PROP_LOOK.cart.key, 180, 120, (x) => {
    x.strokeStyle = INK; x.lineWidth = 5;
    x.fillStyle = '#b07a46'; x.beginPath(); x.roundRect(14, 30, 152, 52, 8); x.fill(); x.stroke();
    x.strokeStyle = 'rgba(42,26,16,.45)'; x.lineWidth = 3;
    for (let i = 1; i < 5; i++) { x.beginPath(); x.moveTo(14 + i * 30, 34); x.lineTo(14 + i * 30, 78); x.stroke(); }
    x.strokeStyle = INK; x.lineWidth = 5;
    for (const cx of [52, 128]) { x.fillStyle = '#8a5a3a'; x.beginPath(); x.arc(cx, 92, 24, 0, Math.PI * 2); x.fill(); x.stroke(); x.fillStyle = INK; x.beginPath(); x.arc(cx, 92, 6, 0, Math.PI * 2); x.fill(); }
    x.fillStyle = '#e2b07a'; x.beginPath(); x.ellipse(70, 30, 26, 14, 0, Math.PI, 0); x.fill(); x.stroke();
    x.beginPath(); x.ellipse(112, 30, 24, 13, 0, Math.PI, 0); x.fill(); x.stroke();
  });
  canvasTex(scene, PROP_LOOK.barrel.key, 90, 110, (x) => {
    x.strokeStyle = INK; x.lineWidth = 5; x.fillStyle = '#a8703e';
    x.beginPath(); x.moveTo(18, 8); x.quadraticCurveTo(4, 55, 18, 104); x.lineTo(72, 104); x.quadraticCurveTo(86, 55, 72, 8); x.closePath(); x.fill(); x.stroke();
    x.fillStyle = '#5a5a66'; for (const y of [24, 82]) { x.fillRect(10, y, 70, 8); x.strokeRect(10, y, 70, 8); }
    x.strokeStyle = 'rgba(42,26,16,.4)'; x.lineWidth = 3; for (const cx of [32, 45, 58]) { x.beginPath(); x.moveTo(cx, 12); x.lineTo(cx, 100); x.stroke(); }
  });
  canvasTex(scene, PROP_LOOK.fence.key, 200, 90, (x) => {
    x.strokeStyle = INK; x.lineWidth = 4; x.fillStyle = '#c9925a';
    x.beginPath(); x.roundRect(6, 30, 188, 14, 4); x.fill(); x.stroke();
    x.beginPath(); x.roundRect(6, 58, 188, 14, 4); x.fill(); x.stroke();
    for (const cx of [14, 70, 130, 186]) { x.fillStyle = '#a8703e'; x.beginPath(); x.roundRect(cx - 7, 8, 14, 80, 4); x.fill(); x.stroke(); }
  });
  canvasTex(scene, PROP_LOOK.gate.key, 140, 200, (x) => {
    x.strokeStyle = INK; x.lineWidth = 5;
    x.fillStyle = '#7a5a3a'; x.fillRect(8, 6, 22, 190); x.strokeRect(8, 6, 22, 190); x.fillRect(110, 6, 22, 190); x.strokeRect(110, 6, 22, 190);
    x.fillStyle = '#8a8a96'; for (let i = 0; i < 5; i++) { x.fillRect(36 + i * 15, 20, 8, 172); x.strokeRect(36 + i * 15, 20, 8, 172); }
    x.fillStyle = '#5a5a66'; x.fillRect(30, 60, 80, 10); x.fillRect(30, 130, 80, 10);
  });
  canvasTex(scene, 'prop-gate-open', 140, 200, (x) => {
    x.strokeStyle = INK; x.lineWidth = 5; x.fillStyle = '#7a5a3a';
    x.fillRect(8, 6, 22, 190); x.strokeRect(8, 6, 22, 190); x.fillRect(110, 6, 22, 190); x.strokeRect(110, 6, 22, 190);
    x.fillStyle = '#8a8a96'; for (let i = 0; i < 5; i++) { x.fillRect(36 + i * 15, 6, 8, 26); x.strokeRect(36 + i * 15, 6, 8, 26); }
  });
  canvasTex(scene, PROP_LOOK.bell.key, 90, 130, (x) => {
    x.strokeStyle = INK; x.lineWidth = 5; x.fillStyle = '#7a5a3a';
    x.fillRect(12, 10, 10, 116); x.strokeRect(12, 10, 10, 116); x.fillRect(68, 10, 10, 116); x.strokeRect(68, 10, 10, 116);
    x.fillRect(6, 6, 78, 12); x.strokeRect(6, 6, 78, 12);
    x.fillStyle = '#d4a23a'; x.beginPath(); x.moveTo(45, 22); x.quadraticCurveTo(24, 26, 26, 70); x.lineTo(64, 70); x.quadraticCurveTo(66, 26, 45, 22); x.fill(); x.stroke();
    x.fillStyle = INK; x.beginPath(); x.arc(45, 76, 6, 0, Math.PI * 2); x.fill();
  });
  canvasTex(scene, PROP_LOOK.fireStatue.key, 110, 140, (x) => {
    x.strokeStyle = INK; x.lineWidth = 5; x.fillStyle = '#8a8478';
    x.beginPath(); x.roundRect(20, 96, 70, 40, 6); x.fill(); x.stroke();
    x.fillStyle = '#a39c8e'; x.beginPath(); x.roundRect(26, 20, 58, 80, 16); x.fill(); x.stroke();
    // 얼굴 (오른쪽을 봄): 눈 · 벌린 입
    x.fillStyle = '#ff6a2a'; x.beginPath(); x.arc(64, 46, 6, 0, Math.PI * 2); x.fill();
    x.fillStyle = INK; x.beginPath(); x.roundRect(56, 64, 34, 18, 6); x.fill();
    x.fillStyle = '#ffb347'; x.beginPath(); x.roundRect(62, 68, 26, 10, 4); x.fill();
    x.strokeStyle = INK; x.beginPath(); x.moveTo(30, 20); x.lineTo(40, 4); x.lineTo(50, 20); x.stroke();
  });
  for (const p of Object.values(PROP_LOOK)) {
    if (scene.textures.exists(p.key)) continue;
    canvasTex(scene, p.key, 120, 120, (x) => { x.fillStyle = '#c98f58'; x.strokeStyle = INK; x.lineWidth = 5; x.beginPath(); x.roundRect(14, 20, 92, 92, 12); x.fill(); x.stroke(); });
  }
  const dropColor: Record<string, string> = { 'drop-gold': '#ffd34d', 'drop-pouch': '#c98f58', 'drop-gem': '#4aa8ff', 'drop-food': '#ff6b6b', 'drop-bigfood': '#ff9ad5' };
  for (const d of Object.values(DROP_LOOK)) {
    if (scene.textures.exists(d.key)) continue;
    canvasTex(scene, d.key, 48, 48, (x) => { x.fillStyle = dropColor[d.key] ?? '#fff'; x.strokeStyle = INK; x.lineWidth = 4; x.beginPath(); x.arc(24, 24, 18, 0, Math.PI * 2); x.fill(); x.stroke(); });
  }
  const iconFallback: Record<string, string> = {
    'ico-potion': '🧪', 'ico-sarrow': '🏹', 'ico-weapon': '⚔️', 'ico-armor': '🛡️',
    'ico-acc-boots': '🥾', 'ico-acc-amulet': '📿', 'ico-acc-charm': '🧧', 'ico-acc-hpRing': '💍', 'ico-key': '🔑',
  };
  for (const [k, ch] of Object.entries(iconFallback)) emojiTex(scene, k, ch);
  for (const [k, ch] of Object.entries(ICON_EMOJI)) emojiTex(scene, k, ch);
}

/** 코드로 그리는 작은 그림 (그림자 · 구슬 · 반짝이 · 바위 · 칼 · 독침 · 기름병) */
export function makeCodeTextures(scene: Phaser.Scene) {
  canvasTex(scene, 'shadow', 64, 24, (x) => { x.fillStyle = 'rgba(30,20,10,.32)'; x.beginPath(); x.ellipse(32, 12, 30, 10, 0, 0, Math.PI * 2); x.fill(); });
  canvasTex(scene, 'orb', 48, 48, (x) => {
    const g = x.createRadialGradient(24, 24, 2, 24, 24, 22);
    g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(0.35, 'rgba(214,170,255,1)'); g.addColorStop(1, 'rgba(140,80,255,0)');
    x.fillStyle = g; x.fillRect(0, 0, 48, 48);
  });
  canvasTex(scene, 'glow', 64, 64, (x) => {
    const g = x.createRadialGradient(32, 32, 1, 32, 32, 31);
    g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(0.4, 'rgba(255,255,255,.55)'); g.addColorStop(1, 'rgba(255,255,255,0)');
    x.fillStyle = g; x.fillRect(0, 0, 64, 64);
  });
  // 보스가 굴리는 큰 바위
  canvasTex(scene, 'boulder', 96, 96, (x) => {
    x.strokeStyle = INK; x.lineWidth = 5; x.fillStyle = '#8a8478';
    x.beginPath(); x.arc(48, 48, 42, 0, Math.PI * 2); x.fill(); x.stroke();
    x.fillStyle = '#a39c8e'; x.beginPath(); x.arc(38, 36, 18, 0, Math.PI * 2); x.fill();
    x.strokeStyle = 'rgba(42,26,16,.6)'; x.lineWidth = 4;
    x.beginPath(); x.moveTo(30, 70); x.lineTo(48, 52); x.lineTo(70, 60); x.moveTo(48, 52); x.lineTo(56, 26); x.stroke();
  });
  // 도적 단검 (특수 버튼)
  canvasTex(scene, 'knife', 56, 20, (x) => {
    x.strokeStyle = INK; x.lineWidth = 3;
    x.fillStyle = '#e8eef5'; x.beginPath(); x.moveTo(54, 10); x.lineTo(24, 3); x.lineTo(24, 17); x.closePath(); x.fill(); x.stroke();
    x.fillStyle = '#8a5a3a'; x.fillRect(4, 6, 18, 8); x.strokeRect(4, 6, 18, 8);
  });
  canvasTex(scene, 'dart', 44, 12, (x) => {
    x.strokeStyle = '#5a8a3a'; x.lineWidth = 3; x.beginPath(); x.moveTo(4, 6); x.lineTo(40, 6); x.stroke();
    x.fillStyle = '#9be27a'; x.beginPath(); x.moveTo(44, 6); x.lineTo(34, 1); x.lineTo(34, 11); x.fill();
  });
  canvasTex(scene, 'oilpot', 40, 48, (x) => {
    x.strokeStyle = INK; x.lineWidth = 3; x.fillStyle = '#6a4a2a';
    x.beginPath(); x.arc(20, 30, 15, 0, Math.PI * 2); x.fill(); x.stroke();
    x.fillStyle = '#d9c9a8'; x.fillRect(14, 6, 12, 12); x.strokeRect(14, 6, 12, 12);
    x.fillStyle = '#ff9a3c'; x.beginPath(); x.arc(20, 5, 4, 0, Math.PI * 2); x.fill();
  });
  canvasTex(scene, 'spark', 32, 32, (x) => {
    x.fillStyle = '#fff'; x.beginPath(); x.moveTo(16, 0); x.lineTo(19, 13); x.lineTo(32, 16); x.lineTo(19, 19); x.lineTo(16, 32); x.lineTo(13, 19); x.lineTo(0, 16); x.lineTo(13, 13); x.closePath(); x.fill();
  });
}
