/**
 * 레벨 · 경험치 (한 판 안에서만). 목표 곡선(PRD): 1장 끝 3 · 2장 5 · 3장 7 · 4장 10 · 5장 12 · 6장 15 · 7장 17 · 8장 도중 18~19.
 * XP_AT[lv - 1] = 그 레벨이 되는 누적 경험치. 1장 경험치 합 ≈ 300 (졸개 21 × 9 + 돌던지기 3 × 13 + 보스 70 + 클리어 보너스).
 * 둘이 하기에서는 경험치를 둘이 똑같이 받는다.
 */
export const MAX_LV = 20;
export const XP_AT: readonly number[] = [0, 100, 260, 480, 760, 1100, 1500, 1960, 2480, 3060, 3700, 4400, 5160, 5980, 6860, 7800, 8800, 9860, 10980, 12160];

/** 장을 시작할 때의 목표 레벨 (?ch= 로 뒤 장부터 시험할 때 채우는 값) — 앞 장이 끝난 레벨 */
export const LV_AT_CHAPTER: readonly number[] = [1, 3, 5, 7, 10, 12, 15, 17];
/** 장을 시작할 때 채우는 금화 · 장비 (?ch= 시험용, 곡선대로 장을 깨 왔다고 보고) */
export const KIT_AT_CHAPTER: readonly { gold: number; wpn: number; arm: number }[] = [
  { gold: 0, wpn: 0, arm: 0 }, { gold: 150, wpn: 0, arm: 0 }, { gold: 300, wpn: 1, arm: 0 }, { gold: 400, wpn: 1, arm: 1 },
  { gold: 500, wpn: 1, arm: 1 }, { gold: 600, wpn: 2, arm: 1 }, { gold: 700, wpn: 2, arm: 2 }, { gold: 800, wpn: 2, arm: 2 },
];

/** 누적 경험치 → 레벨 */
export function levelOf(xp: number): number {
  let lv = 1;
  for (let i = 1; i < XP_AT.length; i++) if (xp >= XP_AT[i]) lv = i + 1;
  return lv;
}

/** 점수 */
export const SCORE = {
  /** 콤보 3타를 다 맞히면 */
  comboBonus: 30,
  gold: 1,
  gem: 50,
  /** 장을 목표 시간 안에 깨면 남은 초 × 이 값 */
  timePerSec: 10,
  noContinue: 2000,
  chapterClear: 1000,
} as const;
