/**
 * 시아던전 그림 — 모든 그림은 이 파일에서 이름(텍스처 키)으로 부른다 (ASSETS.md 대응표).
 *
 *  - 주인공: public/art/hero/<직업>.png + .json (같은 크기 칸 격자, 오른쪽을 봄, 발 기준선 foot). 1배로 그린다.
 *    동작 이름이 없으면 ANIM_FALLBACK 순서로 대신하고, 파일이 아예 없으면 코드로 그린 사람 (makeFallbacks).
 *  - 요괴 · 보스 · 소품 · 아이템: 다른 게임 public/art 그림을 빌드할 때 가져온다 (import.meta.glob → 이 패키지의 해시 붙은 파일, 복사 안 함).
 *  - 지역 배경: 공용 shared/images/regions/<id>.webp (1920×960) 를 실행 중 주소로 (loadRegionBg — 지금 것만 남기고 지운다).
 *  그림을 못 불러오면 코드 대체 그림. 수레 · 나무통 · 울타리 · 문 · 종 · 불 뿜는 석상 · 바위 · 기름병 · 독침 · 반지 아이콘은 처음부터 코드 그림.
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
 * 요괴 그림: 키 · 맞는 그림 · 공격 시트(448 칸 2개) · 화면 키(px, 몸) · 그림이 바라보는 쪽(1 = 오른쪽) · 대체 색 ·
 * 물들임(그림자 무사 · 석상) · 배율(대장)
 */
export interface EnemyLook {
  key: string; hit: string | null; atk: string | null; height: number; faces: 1 | -1; color: number; tint?: number; scale?: number;
  /** 공격 시트 두 칸이 바라보는 쪽 (없으면 faces) · 둘레 기운 색 (그림자 보스) */
  atkFaces?: readonly [1 | -1, 1 | -1]; aura?: number;
}
export const ENEMY_LOOK: Record<EnemyKind, EnemyLook> = {
  goblin: { key: 'en-goblin', hit: 'en-goblin-hit', atk: null, height: 112, faces: 1, color: 0xff4d4d },
  thrower: { key: 'en-thrower', hit: null, atk: null, height: 124, faces: -1, color: 0x7a4a2a },
  shield: { key: 'en-guard', hit: null, atk: null, height: 128, faces: 1, color: 0x8a9aa8 },
  captain: { key: 'en-guard', hit: null, atk: null, height: 128, faces: 1, color: 0x8a9aa8, scale: 1.25 },
  club: { key: 'en-club', hit: 'en-club-hit', atk: null, height: 150, faces: 1, color: 0xb0703a },
  winged: { key: 'en-shade', hit: null, atk: null, height: 100, faces: -1, color: 0x2a3a6a },
  undead: { key: 'en-skel', hit: 'en-skel-hit', atk: null, height: 118, faces: 1, color: 0xeeeedd },
  caster: { key: 'en-ferry', hit: null, atk: null, height: 130, faces: 1, color: 0x6a8aa8 },
  slime: { key: 'en-mud', hit: null, atk: null, height: 84, faces: 1, color: 0x7a5030 },
  shadow: { key: 'en-soldier', hit: null, atk: null, height: 140, faces: 1, color: 0x3a2a5a, tint: 0x5a3a8a },
  statueFoe: { key: 'en-giant', hit: null, atk: null, height: 132, faces: 1, color: 0x8a8a8a, tint: 0xa0a0a0 },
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
  shadowDragon: { key: 'en-imugi', hit: 'en-imugi-hit', atk: 'en-imugi-atk', height: 350, faces: 1, color: 0x3a2a5a, tint: 0x8a6ad0, atkFaces: [1, -1], aura: 0xb388ff },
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

/** 소품: 키 · 파일 (null = 코드 그림) · 그림 전체 높이 (px) · 발 자리 */
export const PROP_LOOK: Record<PropKind, { key: string; file: string | null; height: number; foot: number }> = {
  sack: { key: 'prop-sack', file: 'village/public/art/b-straw-1', height: 104 * 272 / 163, foot: 0.96 },
  jar: { key: 'prop-jar', file: 'village/public/art/b-jar-1', height: 96 * 272 / 117, foot: 0.97 },
  chest: { key: 'prop-chest', file: 'twelve/public/art/chest', height: 70 * 128 / 98, foot: 0.88 },
  cart: { key: 'prop-cart', file: null, height: 84, foot: 0.97 },
  hay: { key: 'prop-hay', file: 'village/public/art/b-haystack-1', height: 104 * 272 / 193, foot: 0.965 },
  barrel: { key: 'prop-barrel', file: null, height: 84, foot: 0.97 },
  well: { key: 'prop-well', file: 'village/public/art/b-well-1', height: 124 * 272 / 188, foot: 0.965 },
  fence: { key: 'prop-fence', file: null, height: 78, foot: 0.95 },
  gate: { key: 'prop-gate', file: null, height: 190, foot: 0.98 },
  bell: { key: 'prop-bell', file: null, height: 120, foot: 0.97 },
  fireStatue: { key: 'prop-firestatue', file: null, height: 136, foot: 0.97 },
};
/** 미는 석상 (장승) */
export const STATUE_LOOK = { key: 'statue', file: 'village/public/art/b-jangseung-1', height: 126 * 272 / 158, foot: 0.965 };

export const DROP_LOOK: Record<'gold' | 'bigGold' | 'gem' | 'food' | 'bigFood', { key: string; file: string; size: number }> = {
  gold: { key: 'drop-gold', file: 'twelve/public/art/ic-coin', size: 30 },
  bigGold: { key: 'drop-pouch', file: 'bubble/public/art/food-pouch', size: 40 },
  gem: { key: 'drop-gem', file: 'twelve/public/art/ic-stone', size: 32 },
  food: { key: 'drop-food', file: 'bubble/public/art/food-apple', size: 36 },
  bigFood: { key: 'drop-bigfood', file: 'bubble/public/art/food-peach', size: 44 },
};
/** 아이템 · 장비 아이콘 그림 (없으면 코드 이모지 그림 'ico-<id>') */
const ICON_FILES: Record<string, string> = {
  'ico-potion': 'twelve/public/art/ic-hp', 'ico-dagger': 'defense/public/art/p-shuriken', 'ico-sarrow': 'twelve/public/art/p-arrow',
  'ico-weapon': 'twelve/public/art/ic-sword', 'ico-armor': 'twelve/public/art/ic-armor', 'ico-feather': 'defense/public/art/p-feather',
  'ico-acc-boots': 'twelve/public/art/ic-acc-speed', 'ico-acc-amulet': 'twelve/public/art/ic-acc-mp', 'ico-acc-charm': 'twelve/public/art/ic-acc-coin',
  'ico-acc-hpRing': 'twelve/public/art/ic-acc-potion', 'ico-key': 'twelve/public/art/ic-key',
};
/** 코드로 그리는 아이콘 (이모지 한 글자) */
const ICON_EMOJI: Record<string, string> = {
  'ico-bigPotion': '⚗️', 'ico-hammer': '🔨', 'ico-oil': '🛢️', 'ico-dart': '📍', 'ico-cloak': '🧥', 'ico-ring': '💍', 'ico-item': '🎁',
};
/** 떨어진 물건 글자 → 아이콘 텍스처 키 */
export function itemTexKey(code: string): string {
  if (code.startsWith('acc:')) return `ico-acc-${code.slice(4)}`;
  if (code.startsWith('weapon')) return 'ico-weapon';
  if (code.startsWith('armor')) return 'ico-armor';
  if (code === 'feather') return 'ico-feather';
  if (code.startsWith('r') && /^r[A-Z]/.test(code)) return 'ico-ring';
  const m = /^([a-zA-Z]+?)\d*$/.exec(code);
  const k = m ? m[1] : code;
  const key = `ico-${k}`;
  return ICON_FILES[key] || ICON_EMOJI[key] ? key : 'ico-item';
}
export const SHOT_KEYS = { rock: 'shot-rock', dagger: 'drop-dagger', fire: 'shot-fire', ice: 'shot-orb', arrow: 'shot-arrow' } as const;
export const BULL_KEY = 'bull';
/** 말 탄 요괴 (초원): 시아대전 말 그림 + 도깨비 졸개를 태운다 */
export const HORSE_KEY = 'horse';

/** 떨어진 것 그림 (kind 별) */
export function dropTexKey(kind: DropKind, value: number, item: string): { key: string; size: number } {
  switch (kind) {
    case 'gold': return value >= 50 ? { key: DROP_LOOK.bigGold.key, size: DROP_LOOK.bigGold.size } : { key: DROP_LOOK.gold.key, size: DROP_LOOK.gold.size };
    case 'gem': return { key: DROP_LOOK.gem.key, size: value >= 100 ? 40 : DROP_LOOK.gem.size };
    case 'food': return value >= 50 ? { key: DROP_LOOK.bigFood.key, size: DROP_LOOK.bigFood.size } : { key: DROP_LOOK.food.key, size: DROP_LOOK.food.size };
    case 'cursed': case 'holy': return { key: 'ico-weapon', size: 54 };
    default: return { key: itemTexKey(item), size: 36 };
  }
}

// ---------------- 배경 ----------------

/** 지역 배경 모양: 바닥 시작 (그림 높이 비율 — 0.5배로 그릴 때) · 이어 그릴 바닥 색 */
export interface RegionLook { groundAt: number; floor: number; floor2: number }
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
};
export const regionLook = (id: string): RegionLook => REGION_LOOK[id] ?? REGION_LOOK.r01;
export const bgKey = (id: string) => `bg-${id}`;
const worldRoot = () => new URL('../../', document.baseURI);
export const bgUrl = (id: string) => new URL(`shared/images/regions/${id}.webp`, worldRoot()).href;

/** 지역 배경을 불러온다 (이미 있으면 바로). keep 말고는 지운다 (1920×960 한 장 ≈ 7MB) */
export function loadRegionBg(scene: Phaser.Scene, id: string, done: (ok: boolean) => void, keep: string[] = []) {
  // r01 은 타이틀 배경 (TitleScene 이 쓰고 있을 수 있음) — 지우지 않는다
  const want = new Set([id, 'r01', ...keep]);
  for (const k of Object.keys(REGION_LOOK)) if (!want.has(k) && scene.textures.exists(bgKey(k))) scene.textures.remove(bgKey(k));
  const key = bgKey(id);
  if (scene.textures.exists(key)) { done(true); return; }
  if (!REGION_LOOK[id]) { done(false); return; }
  const load = scene.load;
  const off = () => { load.off(`filecomplete-image-${key}`, ok); load.off('loaderror', bad); };
  const ok = () => { off(); done(scene.textures.exists(key)); };
  const bad = (f: Phaser.Loader.File) => { if (f.key === key) { off(); done(false); } };
  load.once(`filecomplete-image-${key}`, ok);
  load.on('loaderror', bad);
  load.image(key, bgUrl(id));
  if (!load.isLoading()) load.start();
}

// ---------------- 불러오기 ----------------

export function queueArt(load: Phaser.Loader.LoaderPlugin) {
  for (const id of HERO_IDS) load.json(heroJsonKey(id), `art/hero/${id}.json`);
  for (const [key, f] of Object.entries(ENEMY_FILES)) { const u = artUrl(f); if (u) load.image(key, u); }
  for (const [key, f] of Object.entries(ATK_FILES)) { const u = artUrl(f); if (u) load.spritesheet(key, u, { frameWidth: 448, frameHeight: 448 }); }
  const shots: [string, string][] = [
    [SHOT_KEYS.rock, 'twelve/public/art/p-burr'], [SHOT_KEYS.fire, 'twelve/public/art/p-fire'], [SHOT_KEYS.ice, 'twelve/public/art/p-orb'],
    [SHOT_KEYS.arrow, 'twelve/public/art/p-arrow'], [SHOT_KEYS.dagger, 'defense/public/art/p-shuriken'], [BULL_KEY, 'twelve/public/art/ic-u-ox'],
  ];
  for (const [k, f] of shots) { const u = artUrl(f); if (u) load.image(k, u); }
  for (const p of Object.values(PROP_LOOK)) if (p.file) { const u = artUrl(p.file); if (u) load.image(p.key, u); }
  { const u = artUrl('war/public/art/horse'); if (u) load.spritesheet(HORSE_KEY, u, { frameWidth: 288, frameHeight: 256 }); }
  { const u = artUrl(STATUE_LOOK.file); if (u) load.image(STATUE_LOOK.key, u); }
  { const u = artUrl('defense/public/art/fx-bell'); if (u) load.image('bell-top', u); }
  for (const d of Object.values(DROP_LOOK)) { const u = artUrl(d.file); if (u) load.image(d.key, u); }
  for (const [k, f] of Object.entries(ICON_FILES)) { const u = artUrl(f); if (u) load.image(k, u); }
  load.image(bgKey('r01'), bgUrl('r01'));
}

/** 시트 JSON 이 오면 그 PNG 를 칸 크기대로 */
export function queueHeroSheets(scene: Phaser.Scene, done: () => void) {
  let n = 0;
  for (const id of HERO_IDS) {
    const j = scene.cache.json.get(heroJsonKey(id)) as HeroSheet | undefined;
    if (!j || !(j.fw > 0) || !(j.fh > 0) || !j.anims) continue;
    SHEETS[id] = { fw: j.fw, fh: j.fh, foot: j.foot, cx: j.cx, cols: j.cols, anims: j.anims };
    scene.load.spritesheet(heroKey(id), `art/hero/${id}.png`, { frameWidth: j.fw, frameHeight: j.fh });
    n++;
  }
  if (!n) { done(); return; }
  scene.load.once('complete', done);
  scene.load.start();
}

type Ctx = CanvasRenderingContext2D;
const hex = (c: number, a = 1) => `rgba(${(c >> 16) & 255},${(c >> 8) & 255},${c & 255},${a})`;
const INK = '#2a1a10';
function canvasTex(scene: Phaser.Scene, key: string, w: number, h: number, draw: (x: Ctx) => void) {
  if (scene.textures.exists(key)) return;
  const t = scene.textures.createCanvas(key, w, h);
  if (!t) return;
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
  const enemyKeys = new Set<string>();
  for (const look of Object.values(ENEMY_LOOK)) enemyKeys.add(look.key);
  for (const key of enemyKeys) {
    if (scene.textures.exists(key)) continue;
    const look = Object.values(ENEMY_LOOK).find((l) => l.key === key)!;
    canvasTex(scene, key, 128, 128, (x) => {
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
  if (!scene.textures.exists(HORSE_KEY)) emojiTex(scene, HORSE_KEY, '🐎', 96);
  if (!scene.textures.exists(STATUE_LOOK.key)) canvasTex(scene, STATUE_LOOK.key, 120, 200, (x) => { x.fillStyle = '#9a8a72'; x.strokeStyle = INK; x.lineWidth = 5; x.beginPath(); x.roundRect(30, 30, 60, 160, 20); x.fill(); x.stroke(); x.fillStyle = INK; x.fillRect(44, 70, 10, 6); x.fillRect(66, 70, 10, 6); x.fillRect(48, 100, 24, 6); });

  // 수레 · 나무통 · 울타리 · 문 · 종 · 불 뿜는 석상 (코드 그림 — ASSETS.md 「SpriteCook으로 그릴 것」 7)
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
  if (!scene.textures.exists('bell-top')) emojiTex(scene, 'bell-top', '🔔');
  const dropColor: Record<string, string> = { 'drop-gold': '#ffd34d', 'drop-pouch': '#c98f58', 'drop-gem': '#4aa8ff', 'drop-food': '#ff6b6b', 'drop-bigfood': '#ff9ad5' };
  for (const d of Object.values(DROP_LOOK)) {
    if (scene.textures.exists(d.key)) continue;
    canvasTex(scene, d.key, 48, 48, (x) => { x.fillStyle = dropColor[d.key] ?? '#fff'; x.strokeStyle = INK; x.lineWidth = 4; x.beginPath(); x.arc(24, 24, 18, 0, Math.PI * 2); x.fill(); x.stroke(); });
  }
  const iconFallback: Record<string, string> = {
    'ico-potion': '🧪', 'ico-dagger': '🗡️', 'ico-sarrow': '🏹', 'ico-weapon': '⚔️', 'ico-armor': '🛡️', 'ico-feather': '🪶',
    'ico-acc-boots': '🥾', 'ico-acc-amulet': '📿', 'ico-acc-charm': '🧧', 'ico-acc-hpRing': '💍', 'ico-key': '🔑',
  };
  for (const [k, ch] of Object.entries(iconFallback)) if (!scene.textures.exists(k)) emojiTex(scene, k, ch);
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
