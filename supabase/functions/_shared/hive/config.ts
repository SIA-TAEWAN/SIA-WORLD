/**
 * 시아벌집 수치 · 판 글자 형식. 화면(games/hive)과 서버(hive-finish)가 같이 쓴다.
 * - HIVE_RULES: 같은 판 + 같은 내 수 기록의 결과가 달라지는 규칙 변경이면 올린다 (요괴 AI 순서 포함, 예전 기록은 서버가 거절).
 * - HIVE_LEVELS: 판 목록 판본. 판을 뒤에 덧붙일 때마다 올린다 (npm run levels 가 같이 올린다).
 *   이미 내보낸 판은 고치거나 순서를 바꾸지 않으므로, 기기 판본이 서버보다 낮아도 그 판은 같다.
 *
 * 판 글자 (levels.ts 의 rows, 줄마다 한 글자 = 칸 하나):
 *   ' ' 판 아님 · '.' 빈 칸 · 'A' 내 편 · 'y' 요괴 · 's' 돌장승(움직이지 않는 요괴) · 'w' 도깨비불(늘 다가오는 요괴) · '#' 바위
 *   벌집은 뾰족한 꼭짓점이 위: 홀수 줄(1, 3, 5 … 0부터 셈)은 반 칸 오른쪽으로 밀려 있다 (odd-r).
 *   칸 번호 = 줄 × 판 너비 + 칸 (판 너비 = 가장 긴 줄, 짧은 줄은 오른쪽을 ' ' 로 채운 것과 같다).
 */
export const HIVE_RULES = 1;
export const HIVE_LEVELS = 1;

/** 판 크기 상한 (휴대폰 세로 화면) */
export const MAX_W = 7;
export const MAX_H = 11;

/**
 * 방향 6개, 오른쪽부터 시계 방향 (화면 아래가 +줄): a 오른쪽 · b 오른쪽 아래 · c 왼쪽 아래 · d 왼쪽 · e 왼쪽 위 · f 오른쪽 위.
 * 요괴 AI 의 동점 처리도 이 순서.
 */
export const DIR_KEYS = ['a', 'b', 'c', 'd', 'e', 'f'] as const;
export type Dir = (typeof DIR_KEYS)[number];

/** 짝수 줄 · 홀수 줄의 [줄 변화, 칸 변화] (DIR_KEYS 순서) */
export const EVEN_STEPS: readonly (readonly [number, number])[] = [[0, 1], [1, 0], [1, -1], [0, -1], [-1, -1], [-1, 0]];
export const ODD_STEPS: readonly (readonly [number, number])[] = [[0, 1], [1, 1], [1, 0], [0, -1], [-1, 0], [-1, 1]];

/** 상식 검사: 턴 수 × 0.3초보다 빨리 깰 수 없다 (SQL _hive_const 와 같이 고친다 — tests/sql.test.ts) */
export const SEC_PER_TURN = 0.3;
