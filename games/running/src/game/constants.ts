/** 시아레이스 값: 규칙 값은 서버와 같이 쓰는 supabase/functions/_shared/race/constants.ts 에, 여기는 기기만 쓰는 값 (AI · 반응 · 캐릭터) */
export * from '../../../../supabase/functions/_shared/race/constants.ts';

/**
 * AI: 방해물마다 점프(낮은 막대는 슬라이딩) 성공 확률, 잘 넘는 것 중 퍼펙트 비율, 출발 반응, 도착 시간 범위 (난이도 없음: 늘 이 값).
 * 규칙 2 (속도 단계)에 맞춰 도착 33~37.5초 → 24.5~31초: 사람 봇 실력표(scripts/skill-sweep.ts) 초보 30.3 · 보통 28.1 · 잘함 25.3 · 고수 24.7초 사이에
 * 퍼지고, 가장 빠른 AI 는 고수가 퍼펙트를 꽤 이어야 이긴다. 자리마다 이 범위에서 목표 시간을 골라 맞춘다 (makeAiPlan). 기기만 쓰는 값 — 서버 · 규칙과 무관
 */
export const AI_SUCCESS = 0.75;
export const AI_PERFECT = 0.5;
export const AI_REACT_MIN = 0.2;
export const AI_REACT_MAX = 0.5;
export const AI_FINISH_MIN = 24.5;
export const AI_FINISH_MAX = 31;

/**
 * 출발 반응 시간 판정 (GO 부터 내가 출발한 걸음까지, 초. src/game/reaction.ts).
 * PERFECT 0.25초 이하 · GOOD 0.40초 이하 · LATE 그보다 늦음. 0.10초 미만은 운으로 보고 표시는 하되 최고 반응 기록에는 넣지 않는다
 */
export const REACT_PERFECT = 0.25;
export const REACT_GOOD = 0.4;
export const REACT_LUCKY = 0.1;

/**
 * 출발 카운트 3 · 2 · 1 (서버 _race_const('count_ms') 와 같은 값 — src/net/api.ts 의 COUNT_MS 가 판 시각을 이것으로 정한다).
 * 카운트 중에 누르면 부정 출발: 실격 대신 '출발!' 뒤 FALSE_START_PENALTY 초에 저절로 출발한다 (그 전 누름은 무시).
 * 이 벌칙은 기기가 지킨다 — 규칙(sim)은 GO 뒤 첫 출발 누름부터 달리므로, 서버 다시 달리기와는 늦어진 출발 걸음 그대로 맞는다.
 */
export const COUNTDOWN = 3;
export const FALSE_START_PENALTY = 0.5;

/** 십이지 12 (띠 순서). AI·겹칠 때 다시 고르기·로비 그림은 이 12개에서만 (추가 캐릭터는 계정마다 열어야 쓴다) */
export const ZODIAC_IDS = ['rat', 'ox', 'tiger', 'rabbit', 'dragon', 'snake', 'horse', 'sheep', 'monkey', 'rooster', 'dog', 'pig'] as const;
/** 십이지 밖의 추가 캐릭터 (shared/characters.js 의 EXTRA_IDS 와 같게) */
export const EXTRA_IDS = ['cat'] as const;
/** 고를 수 있는 전체 캐릭터 = 십이지 12 + 추가 캐릭터 (shared/characters.js 의 ALL_CHARACTER_IDS, 서버 _character_ids() 와 같게) */
export const CHAR_IDS = [...ZODIAC_IDS, ...EXTRA_IDS] as const;
/** 캐릭터 id (십이지 + 추가 캐릭터) */
export type ZodiacId = (typeof CHAR_IDS)[number];
export const isCharId = (v: unknown): v is ZodiacId => typeof v === 'string' && (CHAR_IDS as readonly string[]).includes(v);
export const ZODIAC_NICK: Record<ZodiacId, string> = {
  rat: '찍찍이', ox: '우직이', tiger: '어흥이', rabbit: '깡총이', dragon: '여의룡', snake: '스르르',
  horse: '따각이', sheep: '몽실이', monkey: '재롱이', rooster: '꼬꼬댁', dog: '멍뭉이', pig: '꿀꿀이',
  cat: '야옹이',
};
