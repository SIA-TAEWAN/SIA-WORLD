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
 * 되돌린 걸음은 기록에서 빠지므로 사람이 헤매도 이 안에 든다 (눌러서 가기로 돌아다닌 걸음은 남는다 → 넉넉히).
 */
export const LOG_CAP = { mult: 12, extra: 300, abs: 20000 } as const;
