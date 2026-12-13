/**
 * 시아레이스 규칙 값 (PRD). 길이는 m, 시간은 초, 속도는 m/s.
 * 기기(games/running)와 서버(race-finish 가 다시 달려 보는 곳)가 함께 쓴다 — 값을 바꾸면 같은 누름에서 다른 기록이 나오므로
 * verify.ts 의 RACE_RULES 와 SQL _race_rules() (최신 정의 20261213004849_race_skill.sql) 를 같이 올린다.
 */

/** 계산 한 걸음 (고정 시간 간격) */
export const DT = 1 / 120;

/** 트랙 길이: 그냥 달리면 약 29초 (146m ÷ 5 m/s) */
export const TRACK_LEN = 146;
export const LANES = 4;

/** 최고 속도와 가속 (정지 → 최고 속도 0.4초). TOP_SPEED 는 속도 단계 0 의 최고 속도 (단계마다 COMBO_STEP 씩 더 빨라진다) */
export const TOP_SPEED = 5;
export const ACCEL_TIME = 0.4;
export const ACCEL = TOP_SPEED / ACCEL_TIME;

/** 점프: 체공 0.5초, 뛰는 순간의 속도 유지 (5 m/s면 2.5m). 처음(0.6초·3m)보다 짧게 해서 타이밍을 더 맞춰야 한다 */
export const JUMP_TIME = 0.5;
/** 화면에 그릴 점프 높이 (m) */
export const JUMP_HEIGHT = 0.7;

/** 슬라이딩: 0.45초 동안 몸을 낮추고 누르는 순간의 속도로 미끄러진다 (가속은 멈춘다). 슬라이딩 중 재슬라이딩·점프 불가 */
export const SLIDE_TIME = 0.45;

/** 진흙: 밟는 동안 20% 감속 */
export const MUD_FACTOR = 0.8;
export const MUD_SHORT_LEN = 2;
export const MUD_LONG_LEN = 5;

/**
 * 실력 규칙 (RACE_RULES 2, 2026-12-13): 속도 단계(콤보).
 * - 퍼펙트: 방해물(허들 · 바나나 · 통나무는 점프, 낮은 막대는 슬라이딩)에 닿기 PERFECT_TIME 초 안에서 뛰어(몸을 낮춰) 넘으면
 *   착지(슬라이딩이 끝날) 때 속도 단계 +1 (최대 COMBO_MAX). 단계마다 최고 속도 +COMBO_STEP m/s (5 → 6.2 m/s).
 *   닿기까지 남은 시간 = 남은 거리 ÷ 다가가는 속도 (통나무는 구르는 속도를 더한다). 나눗셈 대신 '거리 ≤ 시간 × 속도'로 비교한다.
 * - 넘어지면 단계 0. 진흙을 땅에서 밟으면 단계 −1. 아무것도 넘지 않은 헛점프 · 헛슬라이딩은 착지할 때 단계 −1.
 * - 퍼펙트가 아닌 넘기는 단계를 그대로 둔다.
 */
export const PERFECT_TIME = 0.15;
export const COMBO_STEP = 0.15;
export const COMBO_MAX = 8;

/** 넘어짐·미끄러짐으로 멈추는 시간 */
export const HURDLE_STUN = 0.8;
export const BANANA_STUN = 0.6;
export const LOG_STUN = 1.0;
/** 낮은 막대(머리 높이): 슬라이딩으로만 지나간다. 서서 달리거나 점프하면 부딪혀 넘어진다 */
export const BAR_STUN = 0.8;
/** 일어난 뒤 같은 방해물에 다시 걸리지 않는 시간 */
export const IMMUNE_TIME = 0.5;

/** 통나무: 달리는 쪽으로 초속 2m로 굴러온다. 주자가 이 거리 안에 오면 구르기 시작 */
export const LOG_SPEED = 2;
export const LOG_TRIGGER = 9;
/** 주자를 지나 이만큼 뒤로 가면 사라진다 */
export const LOG_GONE = 4;

/** 부스트 발판: 1.5초간 30% 빨라짐 */
export const BOOST_FACTOR = 1.3;
export const BOOST_TIME = 1.5;
export const BOOST_LEN = 1;

/** 방해물 크기 (닿는 범위, m) */
export const HURDLE_LEN = 0.3;
export const BANANA_LEN = 0.4;
export const LOG_LEN = 0.6;
export const BAR_LEN = 0.3;

/** 배치 규칙: 출발 10m·도착 전 5m에는 없음, 방해물 사이 최소 5m */
export const SAFE_START = 10;
export const SAFE_END = 5;
export const MIN_GAP = 5;

/** 판마다 놓는 개수 (합 21: 146m 트랙). 통나무는 화면이 하나만 다루므로 1개 */
export const OBSTACLE_COUNTS = { mudShort: 2, mudLong: 1, hurdle: 6, banana: 4, log: 1, boost: 3, bar: 4 } as const;

/** 경기 끝: 1등 도착 뒤 15초 또는 출발(GO) 뒤 90초 */
export const END_AFTER_FIRST = 15;
export const END_AFTER_GO = 90;

/**
 * 서버가 받아 주는 가장 빠른 기록 (SQL _race_const('min_ms'), 최신 정의는 RACE_RULES 2 의 마이그레이션 20261213*_race_skill.sql).
 * 규칙 1 때는 27초. 규칙 2 는 속도 단계로 최고 6.2 m/s 까지 빨라져 사람이 낼 수 있는 가장 빠른 기록이 24초대 → 22초
 */
export const MIN_VALID_MS = 22000;
