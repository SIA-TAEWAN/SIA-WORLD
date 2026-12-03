/**
 * 직업 표 (M1: 기사 · 마법사). 시간은 틱, 거리 · 속도는 px (엔진이 P 배로 바꾼다), 피해는 체력 점수.
 * PRD 「공격 빠르기」: 평타 1·2타 27틱(준비 6틱), 3타 36틱, 마법사는 약 10% 느리게.
 */
export type ClassId = 'knight' | 'mage';
export const CLASS_IDS: readonly ClassId[] = ['knight', 'mage'];
/** 나중 마일스톤에 들어올 직업 (고르기 화면에 '준비 중'으로만) */
export const LATER_CLASSES = ['elf', 'cleric', 'thief'] as const;

export interface ComboHit {
  /** 동작 전체 틱 */
  len: number;
  /** 맞는 틱 (준비 동작 뒤) */
  at: number;
  /** 피해 (레벨 1) */
  dmg: number;
  /** 앞으로 닿는 거리 (px, 몸 가운데부터) */
  reach: number;
  /** 넘어뜨림 */
  down: boolean;
  /** 맞힌 쪽이 앞으로 밀리는 거리 (px) */
  step: number;
}

export interface ClassDef {
  id: ClassId;
  name: string;
  hp: number;
  hpPerLv: number;
  /** 레벨마다 공격 +% */
  atkPerLv: number;
  /** 걷기 (px/틱 × 10 — 정수로 쓰려고 10배) */
  walk10: number;
  /** 앞뒤 걷기 (px/틱 × 10) */
  walkY10: number;
  combo: readonly [ComboHit, ComboHit, ComboHit];
  /** 3타 뒤 누르고 있으면 쉬는 틱 (PRD: 약 0.2초) */
  comboRest: number;
  /** 대시 · 순간 이동 */
  dash: { len: number; speed10: number; teleport: boolean; dist: number };
  dashAtk: { len: number; at: number; until: number; dmg: number; reach: number };
  slide: { len: number; until: number; dmg: number; reach: number; speed10: number };
  upper: { len: number; at: number; dmg: number; reach: number };
  jumpAtk: { from: number; dmg: number; reach: number };
  downAtk: { dmg: number; radius: number; recover: number };
  mega: { len: number; at: number; dmg: number; radius: number; costPct: number; minPct: number };
  /** 특수 버튼: 기사 = 막기, 마법사 = 마법 구슬 */
  special: { kind: 'guard'; up: number; down: number; walkPct: number } | { kind: 'orb'; len: number; at: number; dmgHalf: true; speed: number };
  /** 링에 들어가는 주문 (배우는 레벨) */
  spells: readonly { id: 'arrow' | 'fireball'; learn: number }[];
}

const KNIGHT: ClassDef = {
  id: 'knight',
  name: '기사',
  hp: 140,
  hpPerLv: 10,
  atkPerLv: 5,
  walk10: 26,
  walkY10: 18,
  combo: [
    { len: 27, at: 8, dmg: 10, reach: 92, down: false, step: 6 },
    { len: 27, at: 8, dmg: 10, reach: 92, down: false, step: 6 },
    { len: 36, at: 12, dmg: 14, reach: 104, down: true, step: 10 },
  ],
  comboRest: 12,
  dash: { len: 20, speed10: 62, teleport: false, dist: 0 },
  dashAtk: { len: 30, at: 4, until: 14, dmg: 14, reach: 96 },
  slide: { len: 26, until: 18, dmg: 10, reach: 70, speed10: 60 },
  upper: { len: 32, at: 9, dmg: 14, reach: 92 },
  jumpAtk: { from: 4, dmg: 12, reach: 86 },
  downAtk: { dmg: 14, radius: 80, recover: 22 },
  mega: { len: 38, at: 10, dmg: 16, radius: 130, costPct: 5, minPct: 10 },
  special: { kind: 'guard', up: 9, down: 9, walkPct: 40 },
  spells: [],
};

const MAGE: ClassDef = {
  id: 'mage',
  name: '마법사',
  hp: 80,
  hpPerLv: 6,
  atkPerLv: 4,
  walk10: 30,
  walkY10: 20,
  combo: [
    { len: 30, at: 9, dmg: 7, reach: 84, down: false, step: 4 },
    { len: 30, at: 9, dmg: 7, reach: 84, down: false, step: 4 },
    { len: 40, at: 13, dmg: 10, reach: 92, down: true, step: 8 },
  ],
  comboRest: 12,
  dash: { len: 16, speed10: 0, teleport: true, dist: 140 },
  dashAtk: { len: 32, at: 4, until: 14, dmg: 10, reach: 90 },
  slide: { len: 26, until: 18, dmg: 7, reach: 66, speed10: 56 },
  upper: { len: 34, at: 10, dmg: 10, reach: 86 },
  jumpAtk: { from: 4, dmg: 9, reach: 80 },
  downAtk: { dmg: 10, radius: 76, recover: 24 },
  mega: { len: 38, at: 10, dmg: 12, radius: 130, costPct: 5, minPct: 10 },
  special: { kind: 'orb', len: 45, at: 12, dmgHalf: true, speed: 9 },
  spells: [{ id: 'arrow', learn: 1 }, { id: 'fireball', learn: 4 }],
};

export const CLASSES: Record<ClassId, ClassDef> = { knight: KNIGHT, mage: MAGE };

/** 주문 (링에서 쓰는 것). 모두 준비 16틱 → 화면 멈춤 60틱 → 풀릴 때 효과 → 두 사람 모두 90틱 주문 금지 */
export const SPELL = {
  windup: 16,
  freeze: 60,
  lockout: 90,
  /** 횟수: 배운 레벨에 1번, 그 뒤 3레벨마다 +1, 최대 4번 */
  everyLv: 3,
  maxCount: 4,
  arrow: { name: '마법 화살', bolts: 3, boltsPer3Lv: 1, dmg: 16 },
  fireball: { name: '화염구', ahead: 230, radius: 150, depth: 70, dmg: 60 },
} as const;

/** 링 칸 종류 (순서 = 링 순서) */
export const RING_KINDS = ['dagger', 'potion', 'arrow', 'fireball'] as const;
export type RingKind = (typeof RING_KINDS)[number];
export const RING_NAMES: Record<RingKind, string> = { dagger: '단검', potion: '포션', arrow: '마법 화살', fireball: '화염구' };
export const isSpell = (k: RingKind) => k === 'arrow' || k === 'fireball';

/** 아이템 */
export const ITEMS = {
  dagger: { dmg: 16, speed: 12, throwLen: 20, at: 6 },
  potion: { healPct: 40, len: 30 },
} as const;
