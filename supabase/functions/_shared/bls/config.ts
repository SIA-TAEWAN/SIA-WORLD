/**
 * 시아블럭스와이프 수치 · 판 글자 형식. 화면(games/bls)과 서버(bls-finish)가 같이 쓴다.
 * - BLS_RULES: 같은 판 + 같은 움직임 기록의 결과가 달라지는 규칙 변경이면 올린다 (예전 기록은 서버가 거절).
 * - BLS_LEVELS: 판 목록 판본. 판을 뒤에 덧붙일 때마다 올린다 (npm run levels 가 같이 올린다).
 *   이미 내보낸 판은 고치거나 순서를 바꾸지 않으므로, 기기 판본이 서버보다 낮아도 그 판은 같다.
 *
 * 판 글자 (levels.ts 의 rows, 줄마다 한 글자 = 칸 하나):
 *   '#' 판 아님(벽) · '.' 빈 칸 · 'a'~'h' 솜뭉치 (색 COLORS 순서) · '1' 나무 상자 · '2' 두 번 쳐야 열리는 상자
 *   '^' 가시 바닥 (처음에 솟아 있음) · 'v' 가시 바닥 (처음에 내려가 있음)
 * 칸 번호 = 줄 × 판 너비 + 칸.
 */
export const BLS_RULES = 1;
export const BLS_LEVELS = 1;

/** 판 크기 상한 (휴대폰 세로 화면) */
export const MAX_W = 8;
export const MAX_H = 10;

/** 솜뭉치 색 글자 (구덩이 color 도 같은 글자). 색 · 이름은 화면(src/ui/art.ts)이 정한다 */
export const COLORS = 'abcdefgh';
/** 구덩이가 아닌 회색 막대 (아무것도 삼키지 않고 밀리기만) */
export const BAR = 'z';

/** 방향 한 글자 → [줄 변화, 칸 변화] */
export const DIRS = { u: [-1, 0], d: [1, 0], l: [0, -1], r: [0, 1] } as const;
export type Dir = keyof typeof DIRS;
export const DIR_KEYS: readonly Dir[] = ['u', 'd', 'l', 'r'];

/** 기록 길이(글자 수) 상한. 기기도 같은 상한을 본다 (90% 에서 처음부터 안내, 상한에서는 더 못 움직이게) */
export const LOG_CAP = 12000;
/** 움직임(끌기) 수 상한 */
export const MOVE_CAP = 1500;

/** 상식 검사: 움직임 수 × 0.15초보다 빨리 깰 수 없다 (SQL _bls_const 와 같이 고친다 — tests/sql.test.ts) */
export const SEC_PER_MOVE = 0.15;
