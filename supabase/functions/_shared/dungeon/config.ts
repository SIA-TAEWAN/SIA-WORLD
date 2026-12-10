/**
 * 시아던전 규칙 상수 (화면 · 서버 공용). 숫자 표(직업 · 요괴 · 레벨 · 싸움)는 ./data/ 에 있다.
 *
 * 단위: 좌표 · 속도는 모두 정수. 화면 1px = P(16) 단위. 시간은 틱 (60틱 = 1초).
 *   x = 길을 따라 (오른쪽 +), y = 깊이 (0 = 맨 뒤, DEPTH = 맨 앞), z = 높이 (0 = 땅, 위 +).
 * 같은 입력이면 같은 결과가 나와야 하므로 실수 계산을 쓰지 않는다 (나눗셈은 idiv).
 */
export * from './data/classes.ts';
export * from './data/spells.ts';
export * from './data/enemies.ts';
export * from './data/levels.ts';
export * from './data/combat.ts';

/** 규칙 버전 — 같은 입력이 다른 결과를 내는 변경이면 올린다 (서버 SQL 과 같이, M4부터) */
export const DUNGEON_RULES = 18;

/** 1초 = 60틱 */
export const TPS = 60;
/** 화면 1px = 16 단위 */
export const P = 16;

/** 기준 화면 (px) */
export const SCREEN_W = 960;
export const SCREEN_H = 540;
/** 걷는 바닥 띠: 화면 y FLOOR_TOP(px) 부터 DEPTH(px) 만큼 (PRD 「걷는 폭」 150~160px) */
export const FLOOR_TOP = 372;
export const DEPTH_PX = 156;
export const DEPTH = DEPTH_PX * P;
/** 장 데이터의 줄 번호 0~4 → 깊이 좌표 (줄 가운데) */
export const LANES = 5;
export const laneY = (lane: number) => idiv((Math.max(0, Math.min(LANES - 1, lane)) * 2 + 1) * DEPTH, LANES * 2);
/** 좁은 구간 (걷는 폭 depthPx): 뒤쪽을 막고 앞쪽 depthPx 안에서 줄 번호 → 깊이 */
export const laneIn = (lane: number, depthPx: number) => {
  const y0 = (DEPTH_PX - Math.min(DEPTH_PX, depthPx)) * P;
  return y0 + idiv((Math.max(0, Math.min(LANES - 1, lane)) * 2 + 1) * (DEPTH - y0), LANES * 2);
};
/** 화면 가장자리 안쪽 여백 (사람이 못 넘는 곳) */
export const EDGE = 24 * P;

/** 입력 비트 (한 사람 11비트, 2P 는 << 11) */
export const INPUT = {
  LEFT: 1,
  RIGHT: 2,
  UP: 4,
  DOWN: 8,
  ATTACK: 16,
  JUMP: 32,
  SPECIAL: 64,
  ITEM: 128,
  DASH: 256,
  RING_NEXT: 512,
  RING_PREV: 1024,
} as const;
export const INPUT_BITS = 11;
export const INPUT_MASK = (1 << INPUT_BITS) - 1;

/** 한 화면 한도 (둘이 하기 롤백이 가볍게) */
export const LIMITS = {
  enemies: 10,
  shots: 40,
  drops: 40,
  /** 상자 물건 · 저주 무기 · 성검은 drops 를 넘어도 떨어뜨린다 — 이 수까지 */
  dropsHard: 80,
  /** 한 번에 받는 기록 (장 하나 ≈ 25,000틱, 한 판 8장 ≈ 60분 — 넉넉히 90분) */
  runTicks: 60 * 60 * 90,
  logChars: 2_000_000,
} as const;

/** 정수 나눗셈 (0 쪽으로 버림) */
export function idiv(a: number, b: number): number {
  return Math.trunc(a / b);
}
export const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v);
export const sign = (v: number) => (v > 0 ? 1 : v < 0 ? -1 : 0);
/** a 의 pct % (정수) */
export const pct = (a: number, percent: number) => idiv(a * percent, 100);
