/**
 * 꾸미기 표 (규칙과 상관없음): 맵 테마 12개의 색 · 배경, 요괴 · 보스 → 그림 시트, 캐릭터 이름.
 * 색은 DESIGN.md 의 값과 테마마다의 넓은 면 색 (밤 · 늪 · 눈 …) — 판 그림에만 쓴다.
 */

export interface ThemeLook {
  /** 배경: 이 게임 그림 public/art/bg/<테마>.webp 가 먼저 (색 덮기는 OWN_TINT 배만). 아래는 그것을 못 읽을 때 —
   *  공용 그림 번호 (shared/images/regions/rNN) · 그림의 땅 띠가 시작하는 높이 (그 아래는 잘라 낸다) */
  bg: number;
  horizon: number;
  /** 배경 위에 덮는 색 · 세기 (밤 · 안개) */
  tint: string;
  tintA: number;
  /** 하늘 (배경 그림을 못 읽었을 때 · 맵 위쪽) */
  sky: [string, string];
  /** 땅: 겉면 · 속 · 속 무늬 · 외곽선 */
  top: string;
  fill: string;
  fillDark: string;
  edge: string;
  /** 얇은 발판 · 사다리 */
  plank: string;
  plankDark: string;
  /** 날씨: 눈 · 비 · 불티 · 반딧불 · 안개 · 없음 */
  weather: 'snow' | 'rain' | 'ember' | 'firefly' | 'mist' | 'spray' | 'none';
  /** 지도 카드 띠 색 */
  band: string;
}

export const THEMES: Record<string, ThemeLook> = {
  graveyard: { bg: 11, horizon: 0.845, tint: '#2B2350', tintA: 0.45, sky: ['#1E1A3A', '#4A3F6E'], top: '#5F7A52', fill: '#5A4636', fillDark: '#46362A', edge: '#2A1A10', plank: '#8A6A4A', plankDark: '#6A5038', weather: 'firefly', band: '#7A6AA8' },
  swamp: { bg: 2, horizon: 0.786, tint: '#2F4A36', tintA: 0.5, sky: ['#2E3F35', '#6E8A6A'], top: '#6E8A3E', fill: '#4E4A30', fillDark: '#3C3A24', edge: '#2A1A10', plank: '#9A6A3A', plankDark: '#7A522C', weather: 'mist', band: '#7CC08A' },
  snow: { bg: 6, horizon: 0.812, tint: '#9FB8E0', tintA: 0.25, sky: ['#6F86B8', '#C9D1DD'], top: '#F4F8FF', fill: '#8A8F9C', fillDark: '#6C7180', edge: '#2A1A10', plank: '#9A7A5A', plankDark: '#7A5E44', weather: 'snow', band: '#C9D1DD' },
  bamboo: { bg: 3, horizon: 0.797, tint: '#1F3A5A', tintA: 0.5, sky: ['#1A2A4A', '#3D5A9A'], top: '#6CC6B5', fill: '#4A5A44', fillDark: '#3A4836', edge: '#2A1A10', plank: '#A8C060', plankDark: '#7E9840', weather: 'firefly', band: '#6CC6B5' },
  waterfall: { bg: 5, horizon: 0.798, tint: '#2A5A7A', tintA: 0.3, sky: ['#3A6A8A', '#9FD6FF'], top: '#7CC08A', fill: '#6A7A80', fillDark: '#525F66', edge: '#2A1A10', plank: '#9A7A5A', plankDark: '#7A5E44', weather: 'spray', band: '#9FD6FF' },
  cave: { bg: 6, horizon: 0.812, tint: '#120C08', tintA: 0.7, sky: ['#100A06', '#2A1C12'], top: '#6A5A4A', fill: '#4A3A2E', fillDark: '#3A2C22', edge: '#1A100A', plank: '#8A6A4A', plankDark: '#6A5038', weather: 'none', band: '#8A6A4A' },
  village: { bg: 12, horizon: 0.803, tint: '#7A2A10', tintA: 0.45, sky: ['#3A1408', '#C8501A'], top: '#9A6A3A', fill: '#5A3A26', fillDark: '#46301E', edge: '#2A1A10', plank: '#B07A4A', plankDark: '#8A5A34', weather: 'ember', band: '#F9A873' },
  sky: { bg: 8, horizon: 0.832, tint: '#4AA8FF', tintA: 0.1, sky: ['#4AA8FF', '#FFE9B8'], top: '#FFFFFF', fill: '#EAF4FF', fillDark: '#C9DDF2', edge: '#5A7AA8', plank: '#FFFFFF', plankDark: '#C9DDF2', weather: 'none', band: '#9FD6FF' },
  castle: { bg: 9, horizon: 0.828, tint: '#5A2A4A', tintA: 0.35, sky: ['#3A2040', '#F7C1A8'], top: '#B04A3A', fill: '#8A8478', fillDark: '#6E6A60', edge: '#2A1A10', plank: '#B07A4A', plankDark: '#8A5A34', weather: 'none', band: '#F7C1A8' },
  ship: { bg: 10, horizon: 0.85, tint: '#2A3A4A', tintA: 0.5, sky: ['#2A3A4A', '#7A8A9A'], top: '#B08050', fill: '#7A5634', fillDark: '#5E4228', edge: '#2A1A10', plank: '#C09060', plankDark: '#946A40', weather: 'rain', band: '#3D8BFF' },
  underworld: { bg: 11, horizon: 0.845, tint: '#2A1040', tintA: 0.6, sky: ['#14081E', '#4A2A6A'], top: '#6A5A8A', fill: '#3A2E4A', fillDark: '#2C2238', edge: '#120A1A', plank: '#6A5A7A', plankDark: '#4E4260', weather: 'firefly', band: '#6A4AA8' },
  palace: { bg: 12, horizon: 0.803, tint: '#5A0A14', tintA: 0.45, sky: ['#2A0810', '#8A2A2A'], top: '#D9A03A', fill: '#8A2A2A', fillDark: '#6A1E1E', edge: '#2A1A10', plank: '#D9A03A', plankDark: '#A8781E', weather: 'ember', band: '#FF4D6D' },
};
/** 이 게임 배경 그림 위에 덮는 색의 세기 (tintA 의 몇 배) — 그림에 이미 밤 · 안개가 들어 있다 */
export const OWN_TINT = 0.3;
export const themeOf = (id: string): ThemeLook => THEMES[id] ?? THEMES.graveyard;

/**
 * 물 · 용암 · 파도의 모습 (테마마다): water = 물 속 무늬 그림 (public/art/tile/<이름>.webp), shade = 밤 · 동굴 맵에서 덧씌우는 어둠,
 * foam = 수면 물마루 색, fireWave = 파도 함정을 불 파도로 (불 테마)
 */
export interface LiquidLook { water: string; shade: number; foam: string; fireWave?: boolean }
const LIQUID: Record<string, LiquidLook> = {
  graveyard: { water: 'water', shade: 0.3, foam: '#BFD8F2' },
  swamp: { water: 'water-swamp', shade: 0.12, foam: '#CFE8B0' },
  bamboo: { water: 'water', shade: 0.3, foam: '#BFD8F2' },
  cave: { water: 'water', shade: 0.38, foam: '#A9C6E2' },
  village: { water: 'water', shade: 0.28, foam: '#F2D8C2', fireWave: true },
  castle: { water: 'water', shade: 0.15, foam: '#E8F4FF' },
  ship: { water: 'water', shade: 0.6, foam: '#DCE8F2' },
  waterfall: { water: 'water', shade: 0.24, foam: '#EAF6FF' },
  snow: { water: 'water', shade: 0.1, foam: '#FFFFFF' },
  underworld: { water: 'water-under', shade: 0.1, foam: '#D9C2FF', fireWave: true },
  palace: { water: 'water-under', shade: 0.05, foam: '#F2C2D9', fireWave: true },
};
export const liquidOf = (theme: string): LiquidLook => LIQUID[theme] ?? { water: 'water', shade: 0, foam: '#EAF6FF' };

/** 캐릭터 이름 (DESIGN.md 6장) */
export const NICK: Record<string, string> = {
  rat: '찍찍이', ox: '우직이', tiger: '어흥이', rabbit: '깡총이', dragon: '여의룡', snake: '스르르', horse: '따각이', sheep: '몽실이',
  monkey: '재롱이', rooster: '꼬꼬댁', dog: '멍뭉이', pig: '꿀꿀이', cat: '야옹이',
};
export const ANIMAL: Record<string, string> = {
  rat: '쥐', ox: '소', tiger: '호랑이', rabbit: '토끼', dragon: '용', snake: '뱀', horse: '말', sheep: '양', monkey: '원숭이', rooster: '닭', dog: '개', pig: '돼지', cat: '고양이',
};
/** 맵 n 의 띠 (지도 카드 얼굴) */
export const MAP_ZODIAC = ['rat', 'ox', 'tiger', 'rabbit', 'dragon', 'snake', 'horse', 'sheep', 'monkey', 'rooster', 'dog', 'pig'];

/**
 * 요괴 → 그림: own = 이 게임 시트 (public/art/foe/<id>.webp, 서 있는 키 = 판정 키 × ownScale),
 * 못 읽으면 sheet = 시아던전 foe 시트 이름 (판정 키 × scale) → 그것도 없으면 코드 도형 code.
 * lift = 빌려 쓰는 어두운 시트를 밝게 겹쳐 그리는 세기 (이 게임 시트에는 쓰지 않는다 — 원혼은 밝은 테두리로 그렸다).
 */
export interface FoeArt { own?: string; ownScale?: number; sheet?: string; code?: 'toad' | 'serpent' | 'icicle' | 'cloud' | 'crab'; scale: number; glow?: string; lift?: number }
export const FOE_ART: Record<string, FoeArt> = {
  imp: { own: 'imp', ownScale: 1.35, sheet: 'goblin', scale: 1.25 },
  jiangshi: { own: 'jiangshi', ownScale: 1.3, sheet: 'undead', scale: 1.25 },
  crow: { own: 'crow', ownScale: 1.7, sheet: 'winged', scale: 1.9 },
  toad: { own: 'toad', ownScale: 1.3, code: 'toad', scale: 1 },
  drowned: { own: 'drowned', ownScale: 1.35, sheet: 'slime', scale: 1.15 },
  snowghost: { own: 'snowghost', ownScale: 1.4, sheet: 'wisp', scale: 1.5, glow: 'rgba(200,230,255,.5)' },
  foxfire: { own: 'foxfire', ownScale: 1.7, sheet: 'wisp', scale: 1.6, glow: 'rgba(120,200,255,.55)' },
  raccoon: { own: 'raccoon', ownScale: 1.5, sheet: 'thrower', scale: 1.3 },
  serpent: { own: 'serpent', ownScale: 1.55, code: 'serpent', scale: 1 },
  bat: { own: 'bat', ownScale: 1.8, sheet: 'winged', scale: 1.7 },
  icicle: { own: 'icicle', ownScale: 1.15, code: 'icicle', scale: 1 },
  fireimp: { own: 'fireimp', ownScale: 1.5, sheet: 'club', scale: 1.35, glow: 'rgba(255,120,40,.45)' },
  cloud: { own: 'cloud', ownScale: 1.15, code: 'cloud', scale: 1 },
  crab: { own: 'crab', ownScale: 1.25, code: 'crab', scale: 1 },
  wraith: { own: 'wraith', ownScale: 1.6, sheet: 'shadow', scale: 1.3, glow: 'rgba(200,170,255,.7)', lift: 0.55 },
  archer: { own: 'archer', ownScale: 1.35, sheet: 'captain', scale: 1.2 },
  guard: { own: 'guard', ownScale: 1.35, sheet: 'shield', scale: 1.2 },
  mage: { own: 'mage', ownScale: 1.45, sheet: 'caster', scale: 1.25, glow: 'rgba(200,120,255,.5)' },
};

/** 보스 → 이 게임 시트 (public/art/boss/<id>.webp, 서 있는 키 = 판정 키 × ownScale) · 못 읽으면 시아던전 보스 시트 sheet (× scale) */
export const BOSS_ART: Record<string, { ownScale: number; sheet: string; scale: number; aura?: string }> = {
  dokkaebi: { ownScale: 1.25, sheet: 'bigWisp', scale: 1.35 },
  dueoksini: { ownScale: 1.25, sheet: 'mortar', scale: 1.3 },
  jangsanbeom: { ownScale: 1.35, sheet: 'cloudYokai', scale: 1.7 },
  gumiho: { ownScale: 1.5, sheet: 'gumiho', scale: 1.5 },
  imugi: { ownScale: 1.7, sheet: 'imugi', scale: 1.8 },
  jine: { ownScale: 1.15, sheet: 'windYokai', scale: 1.9 },
  gangcheori: { ownScale: 1.1, sheet: 'fireSnake', scale: 1.5 },
  noegong: { ownScale: 1.35, sheet: 'thunderRooster', scale: 1.4 },
  sumunjang: { ownScale: 1.2, sheet: 'monkeyKing', scale: 1.25 },
  yagwanggwi: { ownScale: 1.4, sheet: 'shadowBoss', scale: 1.5, aura: 'rgba(140,90,214,.45)' },
  saja: { ownScale: 1.3, sheet: 'shadowDragon', scale: 1.35, aura: 'rgba(179,136,255,.4)' },
  yeomra: { ownScale: 1.2, sheet: 'yokaiKing', scale: 1.25, aura: 'rgba(214,58,58,.35)' },
};

/** 요괴 종류 설명 (도감) */
export const KIND_TEXT: Record<string, string> = {
  walker: '걸어 다녀요 · 낭떠러지에서 돌아서요',
  hopper: '웅크렸다가 폴짝 뛰어와요',
  flyer: '물결치듯 날아와요',
  shooter: '반짝인 뒤 쏘아요',
  riser: '땅이 흔들리면 솟아올라요',
  dropper: '흔들린 뒤 떨어져요',
  mage: '상자에서 튀어나와 마법을 걸어요 (맞으면 아기 동물)',
};
