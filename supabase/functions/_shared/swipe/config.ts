/**
 * 시아스와이프 수치 (판 크기 · 카드 묶음 · 보너스 타일 · 점수 · 기록 길이). 화면(games/swipe)과 서버(swipe-finish)가 같이 쓴다.
 * 같은 시드 + 같은 밀기 기록의 결과가 달라지는 변경이면 SWIPE_RULES 를 올린다 (예전 판 기록은 서버가 거절).
 * 규칙은 Threes! 와 같다 (한 칸 밀기 · 1+2=3 · 3 이상은 같은 수끼리 두 배).
 */
export const SWIPE_RULES = 1;

/** 판 한 변 칸 수 (4×4) */
export const SIZE = 4;
/** 시작할 때 묶음에서 뽑아 판에 놓는 타일 수 */
export const START_TILES = 9;
/** 카드 묶음: 1 · 2 · 3 을 이만큼씩 (모두 12장). 다 쓰면 새로 섞는다 */
export const DECK = [1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3] as const;

export const BONUS = {
  /** 판의 가장 큰 숫자가 이 이상이면 보너스 타일이 나올 수 있다 */
  minMax: 48,
  /** 새 타일을 뽑을 때 보너스가 나올 확률 (1/21) */
  chance: 1 / 21,
  /** 보너스 숫자: from 부터 (가장 큰 숫자 ÷ divisor) 까지의 3×2ⁿ 가운데 고르게 */
  from: 6,
  divisor: 8,
} as const;

/** 점수: 3 이상 타일 v 하나 = base^(log₂(v ÷ 3) + 1). 1 · 2 는 0점 */
export const SCORE_BASE = 3;

/** 방향: 0 위 · 1 오른쪽 · 2 아래 · 3 왼쪽 */
export const DIRS = ['up', 'right', 'down', 'left'] as const;
export type Dir = 0 | 1 | 2 | 3;

/** 기록 한 판의 밀기 수 상한 (서버 검증용 — 한 판이 수천 번일 수도 있어 넉넉하게) */
export const MAX_MOVES = 50000;
