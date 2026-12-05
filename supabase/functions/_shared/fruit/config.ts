// 시아과일 수치 (games/fruit/PRD.md). 화면(games/fruit)과 fruit-finish Edge Function 이 같이 쓴다.
// 여기 수치를 바꿔 같은 판의 점수 · 과일 순서가 달라지면 FRUIT_RULES 를 올린다 (옛 판본 기록은 '새 버전이 있어요'로 거절).
export const FRUIT_RULES = 1;

/**
 * 과일 11단계: 반지름은 상자 너비 400 기준(px), score = 합쳐서 이 과일이 생길 때 점수.
 * 순서는 이웃한 단계끼리 색이 겹치지 않게 정했다 (빨강 → 보라 → 주황 → 빨강 → 노랑 → 주황 → 분홍 → 빨강 → 연두 → 노랑 → 초록).
 * 크기 · 점수는 단계에 붙어 있고 과일 이름만 자리를 바꾼 것이라, 순서를 바꿔도 점수는 같다 (shared/ranking-dialog.js 의 FRUIT_NAMES 와 같이 고친다)
 */
export const FRUITS = [
  { id: 'cherry', name: '체리', r: 12, score: 0 },
  { id: 'grape', name: '포도', r: 16, score: 1 },
  { id: 'tangerine', name: '귤', r: 22, score: 3 },
  { id: 'strawberry', name: '딸기', r: 27, score: 6 },
  { id: 'pear', name: '배', r: 33, score: 10 },
  { id: 'persimmon', name: '감', r: 41, score: 15 },
  { id: 'peach', name: '복숭아', r: 48, score: 21 },
  { id: 'apple', name: '사과', r: 56, score: 28 },
  { id: 'melon', name: '멜론', r: 66, score: 36 },
  { id: 'pineapple', name: '파인애플', r: 78, score: 45 },
  { id: 'watermelon', name: '수박', r: 92, score: 55 },
] as const;
/** 마지막 단계 (수박). 단계는 1부터 센다 */
export const TOP = FRUITS.length;
/** 떨어뜨리는 과일은 1~DROP_TOP 단계 (체리~배) */
export const DROP_TOP = 5;
/** 수박 2개가 합쳐지면 둘 다 사라지고 받는 점수 */
export const MELON_BONUS = 66;
/** 한 번 떨어뜨려 이어진 합치기의 2번째부터 점수 배수 */
export const CHAIN_MULT = 1.5;

/** 상자 (논리 크기). 위쪽 LINE_Y 까지는 과일이 매달리는 자리 */
export const BOX_W = 400;
export const BOX_H = 560;
/** 게임오버 선 */
export const LINE_Y = 110;
/** 매달린 과일의 가운데 높이 */
export const HANG_Y = 56;

/** 1초 = 60틱 (고정 스텝) */
export const TICKS = 60;
/** 한 번 떨어뜨린 뒤 다음 과일까지 (틱) = 0.5초 */
export const DROP_GAP = 30;
/** 쌓인 과일이 선 위에 이만큼 계속 걸치면 끝 (틱) = 2초 */
export const OVER_TICKS = 120;
/** 한 판에 떨어뜨릴 수 있는 수 (기록 크기 한계) */
export const MAX_DROPS = 6000;

/** 물리 값 (Matter.js) */
// 12-05: 더 통통 튀고 활발하게 — 튕김 0.2→0.45, 미끄럼 0.1→0.05, 공기저항 0.012→0.007,
// 합쳐질 때 새 과일이 위로 톡(pop) 튀고 둘레 과일을 살짝 밀어낸다(push, 닿을 만큼 가까운 것만)
export const PHYS = { restitution: 0.45, friction: 0.05, frictionAir: 0.007, density: 0.001, gravity: 1, pop: 2.6, push: 1.6 } as const;

/** 서버 상식 검사: 떨어뜨린 횟수 × 0.5초보다 빨리 끝낼 수 없다 (SQL _fruit_const 와 같이 고친다 — tests/sql.test.ts) */
export const LIMITS = { secPerDrop: 0.5, maxHours: 24 } as const;
