/**
 * 시아요괴행 요괴 · 함정 · 보스 데이터. 움직임은 정해진 틀(kind)에 수치만 다르다 — 외우면 피할 수 있게 (PRD 어려움 원칙).
 * 모든 공격은 예고(warn 틱: 웅크림 · 흙먼지 · 흔들림 · 빛)를 먼저 보인다. 화면 밖에서는 깨어나지 않는다 (sim.ts).
 *
 * 단위: 속도 SUB/틱, 크기 px (hw = 가로 반, h = 발에서 위로 높이), 시간 틱. ch = 맵 글자.
 */

/** 요괴 투사체 */
export interface FoeShot {
  /** bolt 직선 · spell 술사 마법 (맞으면 아기 동물) · drop 떨어짐 · roll 땅에서 굴러옴 · wave 땅을 따라오는 충격파 */
  kind: 'bolt' | 'spell' | 'drop' | 'roll' | 'wave';
  speed: number;
  hw: number;
  hh: number;
  /** true = 플레이어 쪽으로 (32방향), false = 보는 쪽 가로로 */
  aim: boolean;
  grav?: number;
  /** 여러 발: 개수 · 사이 각도 (32방향 칸) */
  n?: number;
  spread?: number;
}

export type FoeKind = 'walker' | 'hopper' | 'flyer' | 'shooter' | 'riser' | 'dropper' | 'mage';

export interface FoeDef {
  id: string;
  ch: string;
  name: string;
  kind: FoeKind;
  hp: number;
  score: number;
  hw: number;
  h: number;
  /** 걷는 · 나는 속도 */
  speed?: number;
  /** 낭떠러지에서 돌아선다 */
  edge?: boolean;
  /** 뛰기 [가로, 위] · 땅에서 쉬는 틱 (마지막 warn 틱은 웅크림 = 예고) */
  hop?: readonly [number, number];
  rest?: number;
  /** 깨어나는 거리 (px, 0 = 화면에 들어오면 바로) · 예고 틱 */
  wake?: number;
  warn?: number;
  /** 날기: 위아래 흔들림 (px) · 주기 */
  amp?: number;
  period?: number;
  /** 쏘기: 간격 · 투사체 */
  every?: number;
  shot?: FoeShot;
  /** 솟기: 솟아오르는 틱 (앞 절반은 닿아도 안전) · 솟은 뒤 움직임 */
  rise?: number;
  after?: 'walker' | 'hopper';
  /** 중력 없이 제자리에 떠 있음 (쏘는 구름 등) */
  air?: boolean;
  /** 몸에 닿아도 죽지 않음 (술사) */
  harmless?: boolean;
}

export const FOES: readonly FoeDef[] = [
  { id: 'imp', ch: 'g', name: '꼬마 도깨비', kind: 'walker', hp: 1, score: 100, hw: 12, h: 34, speed: 288, edge: true },
  { id: 'jiangshi', ch: 'z', name: '강시', kind: 'riser', hp: 2, score: 200, hw: 12, h: 42, wake: 220, warn: 40, rise: 30, after: 'hopper', hop: [512, -1408], rest: 54 },
  { id: 'crow', ch: 'r', name: '까마귀', kind: 'flyer', hp: 1, score: 150, hw: 12, h: 20, wake: 380, warn: 30, speed: 704, amp: 22, period: 90 },
  { id: 'toad', ch: 'f', name: '두꺼비', kind: 'hopper', hp: 2, score: 150, hw: 14, h: 26, hop: [640, -1792], rest: 72, warn: 16 },
  { id: 'drowned', ch: 'm', name: '물귀신', kind: 'riser', hp: 2, score: 200, hw: 12, h: 40, wake: 170, warn: 40, rise: 30, after: 'walker', speed: 320, edge: true },
  { id: 'snowghost', ch: 'i', name: '눈귀신', kind: 'flyer', hp: 1, score: 150, hw: 13, h: 26, speed: 416, amp: 40, period: 120 },
  { id: 'foxfire', ch: 'y', name: '여우불', kind: 'flyer', hp: 1, score: 150, hw: 10, h: 20, speed: 544, amp: 48, period: 72 },
  { id: 'raccoon', ch: 'n', name: '너구리', kind: 'shooter', hp: 2, score: 250, hw: 13, h: 32, every: 130, warn: 36, shot: { kind: 'bolt', speed: 832, hw: 8, hh: 6, aim: false } },
  { id: 'serpent', ch: 'e', name: '새끼 이무기', kind: 'walker', hp: 3, score: 200, hw: 18, h: 22, speed: 384, edge: true },
  { id: 'bat', ch: 'd', name: '박쥐', kind: 'flyer', hp: 1, score: 150, hw: 12, h: 18, wake: 300, warn: 24, speed: 768, amp: 30, period: 64 },
  { id: 'icicle', ch: 'v', name: '종유석', kind: 'dropper', hp: 1, score: 50, hw: 9, h: 30, wake: 56, warn: 40 },
  { id: 'fireimp', ch: 'b', name: '불도깨비', kind: 'hopper', hp: 2, score: 200, hw: 13, h: 34, hop: [768, -2048], rest: 64, warn: 18 },
  { id: 'cloud', ch: 'u', name: '구름 요괴', kind: 'shooter', hp: 2, score: 250, hw: 18, h: 26, air: true, every: 150, warn: 44, shot: { kind: 'bolt', speed: 704, hw: 7, hh: 7, aim: true } },
  { id: 'crab', ch: 't', name: '게 요괴', kind: 'walker', hp: 3, score: 200, hw: 16, h: 24, speed: 320, edge: true },
  { id: 'wraith', ch: 'p', name: '원혼', kind: 'flyer', hp: 2, score: 200, hw: 13, h: 30, speed: 448, amp: 56, period: 100 },
  { id: 'archer', ch: 'a', name: '해골 궁수', kind: 'shooter', hp: 2, score: 250, hw: 12, h: 38, every: 116, warn: 40, shot: { kind: 'bolt', speed: 1024, hw: 12, hh: 4, aim: false } },
  { id: 'guard', ch: 'x', name: '수문장 병사', kind: 'walker', hp: 4, score: 300, hw: 14, h: 44, speed: 384, edge: true },
  { id: 'mage', ch: 'k', name: '도깨비 술사', kind: 'mage', hp: 1, score: 300, hw: 12, h: 36, harmless: true, rise: 30, warn: 54, shot: { kind: 'spell', speed: 512, hw: 9, hh: 9, aim: true } },
];

export const FOE_BY_CH: Record<string, number> = Object.fromEntries(FOES.map((f, i) => [f.ch, i]));
export const FOE_BY_ID: Record<string, number> = Object.fromEntries(FOES.map((f, i) => [f.id, i]));
export const MAGE = FOE_BY_ID.mage;

/**
 * 함정 (부서지지 않음). 화면에 들어오면 켜지고, 켜진 때부터 period 틱마다: 처음 warn 틱은 예고 → 그 순간 발사 (pulse 는 on 틱 동안 켜짐).
 *   roller 굴러오는 바위 · arrow 화살 · drip 떨어지는 물 · pulse 불기둥 · 파도 (발 위로 w×h 상자)
 */
export interface HazardDef {
  id: string;
  ch: string;
  name: string;
  kind: 'roller' | 'arrow' | 'drip' | 'pulse';
  period: number;
  warn: number;
  /** 처음 켜질 때 주기 안의 자리 (0 = 예고부터) */
  phase?: number;
  /** roller · arrow: 가는 쪽 (−1 왼쪽) · 속도 · 크기 */
  dir?: number;
  speed?: number;
  r?: number;
  /** pulse: 켜진 틱 · 상자 (가운데 x 기준 가로 w, 발에서 위로 h, px) */
  on?: number;
  w?: number;
  h?: number;
}

export const HAZARDS: readonly HazardDef[] = [
  { id: 'boulder', ch: 'O', name: '굴러오는 바위', kind: 'roller', period: 200, warn: 54, dir: -1, speed: 832, r: 15 },
  { id: 'arrowtrap', ch: 'A', name: '화살 함정', kind: 'arrow', period: 150, warn: 42, dir: -1, speed: 1280, r: 6 },
  { id: 'waterfall', ch: 'W', name: '떨어지는 물줄기', kind: 'drip', period: 130, warn: 44, r: 12 },
  { id: 'flame', ch: 'F', name: '불기둥', kind: 'pulse', period: 210, warn: 54, on: 64, w: 40, h: 120 },
  { id: 'wave', ch: 'G', name: '파도', kind: 'pulse', period: 260, warn: 66, on: 50, w: 128, h: 44 },
];
export const HAZARD_BY_CH: Record<string, number> = Object.fromEntries(HAZARDS.map((h, i) => [h.ch, i]));

/**
 * 보스 공격 틀. 모두 warn 틱 예고 → dur 틱 동작. 체력 50% 아래에서는 warn · 쉬는 틱이 3/4 로 빨라진다.
 *   shoot  n 발을 플레이어 쪽으로 (spread = 사이 각도)          leap  플레이어 쪽으로 뛰어 착지 → 양옆 충격파 (점프로 넘음)
 *   charge 방 끝까지 돌진 (발판 위로 피함)                         rain  방 위에서 n 개가 떨어짐 (떨어질 자리 표시, 사이가 비어 있음)
 *   pillar n 개 기둥 (첫 기둥 = 예고 시작 때 플레이어 자리, 나머지는 gap 간격)  wave  양옆으로 충격파
 *   summon 요괴 foe 를 방 양 끝에 (살아 있는 것 3마리까지)          sweep  (나는 보스) 한쪽 끝에서 낮게 가로질러 날기 — 발판 위가 위험, 땅은 안전
 */
export interface BossPattern {
  kind: 'shoot' | 'leap' | 'charge' | 'rain' | 'pillar' | 'wave' | 'summon' | 'sweep';
  warn: number;
  dur?: number;
  n?: number;
  speed?: number;
  spread?: number;
  gap?: number;
  foe?: string;
  /** shoot 투사체 크기 */
  r?: number;
}

/** 보스 체력: 규칙 3 에서 연사가 약 1/3 로 느려져 체력도 약 1/2.8 로 줄였다 (싸움 길이는 그대로),
 *  규칙 4 에서 연사가 약 1.4배 빨라지고 근접이 넓어져 약 1.3배로 올렸다 */
export interface BossDef {
  id: string;
  name: string;
  hp: number;
  hw: number;
  h: number;
  /** 날아다님: 땅에서 발까지 높이 (px) */
  fly?: number;
  /** 쉬는 동안 다가오는 속도 */
  speed: number;
  /** 공격 사이 쉬는 틱 */
  rest: number;
  score: number;
  patterns: readonly BossPattern[];
}

export const BOSSES: Record<string, BossDef> = {
  // 1맵(연습 맵) 보스: 규칙 5 에서 체력 20 → 12 · 쉬는 틱 70 → 90 · 꼬마 도깨비 부르기 뺌 (서툰 사람 봇이 1맵 보스에서 많이 쓰러짐, 다른 맵에는 안 나옴)
  dokkaebi: {
    id: 'dokkaebi', name: '큰 도깨비', hp: 12, hw: 34, h: 96, speed: 256, rest: 90, score: 5000,
    patterns: [
      { kind: 'leap', warn: 46 },
      { kind: 'shoot', warn: 40, n: 3, spread: 2, speed: 768, r: 10 },
    ],
  },
  dueoksini: {
    id: 'dueoksini', name: '두억시니', hp: 22, hw: 36, h: 100, speed: 288, rest: 66, score: 6000,
    patterns: [
      { kind: 'charge', warn: 52, speed: 1280 },
      { kind: 'rain', warn: 56, n: 6, r: 14 },
      { kind: 'leap', warn: 44 },
    ],
  },
  jangsanbeom: {
    id: 'jangsanbeom', name: '장산범', hp: 23, hw: 40, h: 70, speed: 384, rest: 60, score: 7000,
    patterns: [
      { kind: 'charge', warn: 48, speed: 1536 },
      { kind: 'leap', warn: 40 },
      { kind: 'shoot', warn: 44, n: 5, spread: 2, speed: 832, r: 9 },
    ],
  },
  gumiho: {
    id: 'gumiho', name: '구미호', hp: 26, hw: 32, h: 72, fly: 150, speed: 320, rest: 64, score: 8000,
    patterns: [
      { kind: 'shoot', warn: 44, n: 5, spread: 3, speed: 704, r: 10 },
      { kind: 'sweep', warn: 54, speed: 1280 },
      { kind: 'summon', warn: 40, foe: 'foxfire' },
      { kind: 'pillar', warn: 56, dur: 40, n: 2, gap: 384 },
    ],
  },
  imugi: {
    id: 'imugi', name: '이무기', hp: 29, hw: 48, h: 64, fly: 170, speed: 320, rest: 62, score: 9000,
    patterns: [
      { kind: 'sweep', warn: 54, speed: 1408 },
      { kind: 'rain', warn: 54, n: 7, r: 12 },
      { kind: 'shoot', warn: 42, n: 3, spread: 2, speed: 896, r: 12 },
    ],
  },
  jine: {
    id: 'jine', name: '왕지네', hp: 30, hw: 56, h: 48, speed: 384, rest: 60, score: 10000,
    patterns: [
      { kind: 'charge', warn: 50, speed: 1536 },
      { kind: 'rain', warn: 56, n: 7, r: 12 },
      { kind: 'wave', warn: 40, speed: 1024 },
    ],
  },
  gangcheori: {
    id: 'gangcheori', name: '강철이', hp: 33, hw: 40, h: 80, fly: 160, speed: 352, rest: 58, score: 11000,
    patterns: [
      { kind: 'pillar', warn: 54, dur: 44, n: 3, gap: 320 },
      { kind: 'shoot', warn: 40, n: 5, spread: 2, speed: 896, r: 10 },
      { kind: 'sweep', warn: 52, speed: 1408 },
      { kind: 'rain', warn: 52, n: 7, r: 12 },
    ],
  },
  noegong: {
    id: 'noegong', name: '뇌공', hp: 35, hw: 38, h: 84, fly: 180, speed: 352, rest: 56, score: 12000,
    patterns: [
      { kind: 'pillar', warn: 52, dur: 40, n: 3, gap: 288 },
      { kind: 'shoot', warn: 40, n: 3, spread: 3, speed: 1024, r: 10 },
      { kind: 'summon', warn: 40, foe: 'cloud' },
      { kind: 'sweep', warn: 50, speed: 1536 },
    ],
  },
  sumunjang: {
    id: 'sumunjang', name: '수문장 대장', hp: 38, hw: 36, h: 104, speed: 352, rest: 54, score: 13000,
    patterns: [
      { kind: 'charge', warn: 48, speed: 1536 },
      { kind: 'shoot', warn: 40, n: 3, spread: 1, speed: 1152, r: 8 },
      { kind: 'leap', warn: 40 },
      { kind: 'summon', warn: 40, foe: 'guard' },
    ],
  },
  yagwanggwi: {
    id: 'yagwanggwi', name: '야광귀', hp: 39, hw: 34, h: 80, fly: 160, speed: 384, rest: 54, score: 14000,
    patterns: [
      { kind: 'shoot', warn: 40, n: 5, spread: 2, speed: 960, r: 10 },
      { kind: 'sweep', warn: 50, speed: 1536 },
      { kind: 'rain', warn: 50, n: 8, r: 12 },
      { kind: 'pillar', warn: 50, dur: 40, n: 3, gap: 320 },
    ],
  },
  saja: {
    id: 'saja', name: '저승사자', hp: 42, hw: 30, h: 100, fly: 140, speed: 384, rest: 52, score: 15000,
    patterns: [
      { kind: 'pillar', warn: 50, dur: 42, n: 4, gap: 256 },
      { kind: 'shoot', warn: 40, n: 5, spread: 3, speed: 960, r: 10 },
      { kind: 'summon', warn: 40, foe: 'wraith' },
      { kind: 'sweep', warn: 48, speed: 1600 },
    ],
  },
  yeomra: {
    id: 'yeomra', name: '염라대왕', hp: 47, hw: 44, h: 120, speed: 320, rest: 50, score: 20000,
    patterns: [
      { kind: 'rain', warn: 50, n: 8, r: 13 },
      { kind: 'pillar', warn: 50, dur: 42, n: 3, gap: 320 },
      { kind: 'shoot', warn: 40, n: 5, spread: 2, speed: 1024, r: 11 },
      { kind: 'wave', warn: 40, speed: 1152 },
      { kind: 'leap', warn: 40 },
    ],
  },
};

/** 보스 번호 (도감 비트) */
export const BOSS_IDS: readonly string[] = Object.keys(BOSSES);

/** 보스 연속 전투 (12맵): 앞 보스들은 체력을 이만큼(%)만 */
export const RUSH_HP_PCT = 50;
