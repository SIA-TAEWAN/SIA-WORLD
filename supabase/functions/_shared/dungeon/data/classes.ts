/**
 * 직업 표 (다섯 직업). 시간은 틱, 거리 · 속도는 px (엔진이 P 배로 바꾼다), 피해는 체력 점수.
 * PRD 「공격 빠르기」: 평타 1·2타 27틱(준비 6틱), 3타 36틱 — 도적은 약 20% 빠르게, 마법사는 약 10% 느리게, 엘프 · 성직자는 기사와 같게.
 * PRD 「직업 보완」의 숫자(빈틈 ×2, 명상 절반, 성스러운 메이스 ×1.5 …)도 여기.
 */
import type { SpellId } from './spells.ts';

export type ClassId = 'knight' | 'mage' | 'elf' | 'cleric' | 'thief';
export const CLASS_IDS: readonly ClassId[] = ['knight', 'mage', 'elf', 'cleric', 'thief'];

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

/** 특수 버튼 (PRD 「특수 버튼」) */
export type SpecialDef =
  | { kind: 'guard'; up: number; down: number; walkPct: number }
  /** 마법 구슬 · 화살 · 단검: 한 발 len 틱, at 틱에 나감, 피해 · 굳힘은 던지는 아이템과 같다 (SPECIAL_SHOT_DMG: 단검 8 · 화살 11 · 구슬 17 — 규칙 6) */
  | { kind: 'shot'; shot: 'orb' | 'arrow' | 'knife'; len: number; at: number; speed: number }
  /** 언데드 없애기: 동작 len, at 틱에 빛, 반지름 px, 기다리는 시간 cd, 다른 요괴는 피해 dmg (레벨 · 무기 배율, 규칙 6) + 밀기 · 굳히기 */
  | { kind: 'turn'; len: number; at: number; radius: number; cd: number; push: number; stun: number; shadowPct: number; dmg: number };

export interface ClassDef {
  id: ClassId;
  name: string;
  hp: number;
  hpPerLv: number;
  /** 받는 피해 % (PRD 표의 '방어' 별 — 기사 · 엘프 · 성직자 100, 가벼운 옷의 도적 · 마법사는 더 아프다) */
  hurtPct: number;
  /** 레벨마다 공격 +% */
  atkPerLv: number;
  /** 걷기 (px/틱 × 10 — 정수로 쓰려고 10배) */
  walk10: number;
  /** 앞뒤 걷기 (px/틱 × 10) */
  walkY10: number;
  /** 점프 처음 속도 (px/틱 × 10) — 도적은 높게 */
  jump10: number;
  combo: readonly [ComboHit, ComboHit, ComboHit];
  /** 3타 뒤 누르고 있으면 쉬는 틱 (PRD: 약 0.2초) */
  comboRest: number;
  /** 대시 · 순간 이동 */
  dash: { len: number; speed10: number; teleport: boolean; dist: number };
  dashAtk: { len: number; at: number; until: number; dmg: number; reach: number };
  /** 슬라이딩 (도적은 roll = 구르기: 안 맞고 요괴를 통과, 피해 없음) */
  slide: { len: number; until: number; dmg: number; reach: number; speed10: number; roll: boolean };
  upper: { len: number; at: number; dmg: number; reach: number };
  jumpAtk: { from: number; dmg: number; reach: number };
  downAtk: { dmg: number; radius: number; recover: number };
  mega: { len: number; at: number; dmg: number; radius: number; costPct: number; minPct: number };
  special: SpecialDef;
  /** 링에 들어가는 주문 (배우는 레벨은 data/spells.ts) */
  spells: readonly SpellId[];
  /** 주문 횟수 절반(올림) — 엘프 */
  halfSpells: boolean;
  /** 망령류 · 그림자 요괴에게 평타 피해 ×% (성직자 성스러운 메이스) */
  holyMacePct: number;
  /** 처음 들고 시작하는 것 (링 칸 id → 개수) */
  start: Partial<Record<string, number>>;
}

const KNIGHT: ClassDef = {
  id: 'knight',
  name: '기사',
  hp: 140,
  hpPerLv: 10,
  hurtPct: 100,
  atkPerLv: 5,
  walk10: 26,
  walkY10: 18,
  jump10: 106,
  combo: [
    { len: 27, at: 8, dmg: 11, reach: 92, down: false, step: 6 },
    { len: 27, at: 8, dmg: 11, reach: 92, down: false, step: 6 },
    { len: 36, at: 12, dmg: 15, reach: 104, down: true, step: 10 },
  ],
  comboRest: 12,
  dash: { len: 20, speed10: 62, teleport: false, dist: 0 },
  dashAtk: { len: 30, at: 4, until: 14, dmg: 15, reach: 96 },
  slide: { len: 26, until: 18, dmg: 11, reach: 70, speed10: 60, roll: false },
  upper: { len: 32, at: 9, dmg: 15, reach: 92 },
  jumpAtk: { from: 4, dmg: 13, reach: 86 },
  downAtk: { dmg: 15, radius: 80, recover: 22 },
  mega: { len: 38, at: 10, dmg: 17, radius: 130, costPct: 5, minPct: 10 },
  special: { kind: 'guard', up: 9, down: 9, walkPct: 40 },
  spells: [],
  halfSpells: false,
  holyMacePct: 100,
  start: {},
};

/** 마법사: 근접 약함 (평타 약 10% 느리게), 공격 주문 종류 · 횟수 최다 */
const MAGE: ClassDef = {
  id: 'mage',
  name: '마법사',
  hp: 110,
  hpPerLv: 8,
  hurtPct: 110,
  atkPerLv: 4,
  walk10: 30,
  walkY10: 20,
  jump10: 106,
  combo: [
    { len: 30, at: 9, dmg: 8, reach: 86, down: false, step: 4 },
    { len: 30, at: 9, dmg: 8, reach: 86, down: false, step: 4 },
    { len: 40, at: 13, dmg: 11, reach: 94, down: true, step: 8 },
  ],
  comboRest: 12,
  dash: { len: 16, speed10: 0, teleport: true, dist: 140 },
  dashAtk: { len: 32, at: 4, until: 14, dmg: 10, reach: 90 },
  slide: { len: 26, until: 18, dmg: 10, reach: 66, speed10: 56, roll: false },
  upper: { len: 34, at: 10, dmg: 10, reach: 86 },
  jumpAtk: { from: 4, dmg: 10, reach: 80 },
  downAtk: { dmg: 10, radius: 76, recover: 24 },
  mega: { len: 38, at: 10, dmg: 12, radius: 130, costPct: 5, minPct: 10 },
  special: { kind: 'shot', shot: 'orb', len: 45, at: 12, speed: 9 },
  spells: ['arrow', 'fireball', 'bolt', 'haste', 'ice', 'meteor'],
  halfSpells: false,
  holyMacePct: 100,
  start: {},
};

/** 엘프: 곡도 콤보 (기사와 같은 빠르기, 조금 약함), 특수 = 화살 (횟수 없음), 주문 4가지를 절반 횟수 */
const ELF: ClassDef = {
  id: 'elf',
  name: '엘프',
  hp: 115,
  hpPerLv: 8,
  hurtPct: 100,
  atkPerLv: 5,
  walk10: 31,
  walkY10: 21,
  jump10: 114,
  combo: [
    { len: 27, at: 8, dmg: 9, reach: 90, down: false, step: 6 },
    { len: 27, at: 8, dmg: 9, reach: 90, down: false, step: 6 },
    { len: 36, at: 12, dmg: 13, reach: 100, down: true, step: 10 },
  ],
  comboRest: 12,
  dash: { len: 18, speed10: 68, teleport: false, dist: 0 },
  dashAtk: { len: 30, at: 4, until: 14, dmg: 13, reach: 94 },
  slide: { len: 26, until: 18, dmg: 9, reach: 70, speed10: 62, roll: false },
  upper: { len: 32, at: 9, dmg: 13, reach: 90 },
  jumpAtk: { from: 4, dmg: 12, reach: 86 },
  downAtk: { dmg: 13, radius: 80, recover: 22 },
  mega: { len: 38, at: 10, dmg: 15, radius: 130, costPct: 5, minPct: 10 },
  special: { kind: 'shot', shot: 'arrow', len: 45, at: 14, speed: 12 },
  spells: ['arrow', 'heal', 'fireball', 'haste'],
  halfSpells: true,
  holyMacePct: 100,
  start: {},
};

/** 성직자: 기사와 같은 빠르기, 특수 = 언데드 없애기 (기다리는 시간), 회복 · 보조 주문, 망령류 ×1.5 */
const CLERIC: ClassDef = {
  id: 'cleric',
  name: '성직자',
  hp: 125,
  hpPerLv: 9,
  hurtPct: 100,
  atkPerLv: 5,
  walk10: 26,
  walkY10: 18,
  jump10: 106,
  combo: [
    { len: 27, at: 8, dmg: 10, reach: 88, down: false, step: 6 },
    { len: 27, at: 8, dmg: 10, reach: 88, down: false, step: 6 },
    { len: 36, at: 12, dmg: 14, reach: 98, down: true, step: 10 },
  ],
  comboRest: 12,
  dash: { len: 20, speed10: 60, teleport: false, dist: 0 },
  dashAtk: { len: 30, at: 4, until: 14, dmg: 13, reach: 94 },
  slide: { len: 26, until: 18, dmg: 9, reach: 68, speed10: 58, roll: false },
  upper: { len: 32, at: 9, dmg: 13, reach: 90 },
  jumpAtk: { from: 4, dmg: 12, reach: 84 },
  downAtk: { dmg: 14, radius: 80, recover: 22 },
  mega: { len: 38, at: 10, dmg: 16, radius: 130, costPct: 5, minPct: 10 },
  special: { kind: 'turn', len: 48, at: 18, radius: 230, cd: 480, push: 70, stun: 42, shadowPct: 40, dmg: 80 },
  spells: ['heal', 'hold', 'bless', 'holy'],
  halfSpells: false,
  holyMacePct: 150,
  start: {},
};

/** 도적: 가장 빠름 (평타 약 20% 빠르게), 높은 점프, 특수 = 무한 단검 / 상자 따기, 구르기, 빈틈 공격, 독침 3개로 시작 */
const THIEF: ClassDef = {
  id: 'thief',
  name: '도적',
  hp: 115,
  hpPerLv: 8,
  hurtPct: 140,
  atkPerLv: 5,
  walk10: 34,
  walkY10: 23,
  jump10: 130,
  combo: [
    { len: 22, at: 6, dmg: 7, reach: 84, down: false, step: 6 },
    { len: 22, at: 6, dmg: 7, reach: 84, down: false, step: 6 },
    { len: 29, at: 9, dmg: 11, reach: 94, down: true, step: 10 },
  ],
  comboRest: 10,
  dash: { len: 18, speed10: 72, teleport: false, dist: 0 },
  dashAtk: { len: 26, at: 4, until: 12, dmg: 12, reach: 90 },
  slide: { len: 28, until: 22, dmg: 0, reach: 0, speed10: 70, roll: true },
  upper: { len: 28, at: 8, dmg: 12, reach: 86 },
  jumpAtk: { from: 3, dmg: 11, reach: 84 },
  downAtk: { dmg: 12, radius: 76, recover: 18 },
  mega: { len: 36, at: 10, dmg: 14, radius: 125, costPct: 5, minPct: 10 },
  special: { kind: 'shot', shot: 'knife', len: 36, at: 8, speed: 13 },
  spells: [],
  halfSpells: false,
  holyMacePct: 100,
  start: { dart: 3 },
};

export const CLASSES: Record<ClassId, ClassDef> = { knight: KNIGHT, mage: MAGE, elf: ELF, cleric: CLERIC, thief: THIEF };

/** 직업 보완 숫자 (PRD 「직업 보완」 — 봇으로 맞춘다) */
export const PERKS = {
  /** 도적 빈틈 공격: 피해 ×% (보스 ×%) */
  gapPct: 150,
  gapBossPct: 125,
  /** 도적이 빈틈 공격으로 쓰러뜨리면 금화 하나 더 */
  gapGold: 10,
  /** 도적 상자 따기 틱 · 닿는 거리 (px) */
  pickLen: 48,
  pickReach: 80,
  /** 마법사 보스 앞 명상: 주문 횟수를 최대의 절반(올림)만큼 다시 채움 */
  meditatePct: 50,
  /** 마법사 마력 방패 (장마다 한 번): 밀어내는 반지름 px · 버틴 뒤 체력 % (봇: 1 이면 장마다 거의 그대로 쓰러짐) */
  shieldPush: 160,
  shieldHpPct: 30,
  /** 성직자 혼자 하기 치유 +1 */
  soloHealBonus: 1,
} as const;
