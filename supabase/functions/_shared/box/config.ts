/**
 * 시아상자 수치. 화면(games/box)과 서버(box-finish)가 같이 쓴다.
 * - BOX_RULES: 같은 판 + 같은 방향 기록의 결과가 달라지는 규칙 변경이면 올린다 (예전 기록은 서버가 거절).
 * - BOX_LEVELS: 판 목록 판본. 판을 뒤에 덧붙일 때마다 올린다 (npm run levels 가 같이 올린다).
 *   이미 내보낸 판은 고치거나 순서를 바꾸지 않으므로, 기기 판본이 서버보다 낮아도 그 판은 같다.
 */
export const BOX_RULES = 1;
export const BOX_LEVELS = 1;

/** 판 크기 상한 (휴대폰 세로 화면) */
export const MAX_W = 10;
export const MAX_H = 12;

/** 방향 한 글자 → [줄 변화, 칸 변화] */
export const DIRS = { u: [-1, 0], d: [1, 0], l: [0, -1], r: [0, 1] } as const;
export type Dir = keyof typeof DIRS;
export const DIR_KEYS: readonly Dir[] = ['u', 'd', 'l', 'r'];

/**
 * 기록 길이 상한: max(최소 걸음 × mult, 최소 걸음 + extra), 그리고 abs 를 넘지 않음.
 * 되돌린 걸음은 기록에서 빠지지만 눌러서 가기 · 헤맨 걸음은 남는다 → 아주 넉넉히.
 * 기기도 같은 상한을 본다 (90% 에서 🔄 처음부터 안내, 상한에서는 더 못 걷게): 깬 판이 'bad log' 로 거절되는 일이 없게.
 */
export const LOG_CAP = { mult: 40, extra: 3000, abs: 20000 } as const;
