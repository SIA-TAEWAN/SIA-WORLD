/**
 * 시아트래픽 수치. 화면(games/traffic)과 서버(traffic-finish)가 같이 쓴다.
 * - TRAFFIC_RULES: 같은 판 + 같은 누르기 기록의 결과가 달라지는 규칙 변경이면 올린다 (예전 기록은 서버가 거절).
 * - TRAFFIC_LEVELS: 판 목록 판본. 판을 뒤에 덧붙일 때마다 올린다 (npm run levels 가 같이 올린다).
 *   이미 내보낸 판은 고치거나 순서를 바꾸지 않으므로, 기기 판본이 서버보다 낮아도 그 판은 같다.
 *
 * ── 판 글자 (levels.ts 의 `map`) ──
 * 빈칸으로 나눈 조각 목록. 조각 하나 = `<칸><줄><방향><길이>`, 바위 하나 = `<칸><줄>#`.
 *   칸 = 왼쪽부터 0~7 (가로 최대 8), 줄 = 위부터 0~9 (세로 최대 10). 조각은 **왼쪽 위 칸** 자리.
 *   방향 = 'u' 'd' 'l' 'r' (한쪽 캐릭터: 그쪽으로만 감. u·d 는 세로로 놓임, l·r 은 가로로 놓임)
 *          'h' (가로로 놓인 양쪽 캐릭터: 왼쪽·오른쪽 둘 다) · 'v' (세로로 놓인 양쪽 캐릭터: 위·아래 둘 다)
 *   길이 = 2 또는 3.
 * 예) '02r2 30d3 11h3 44#' = (0,2)부터 가로 2칸 오른쪽 · (3,0)부터 세로 3칸 아래 · (1,1)부터 가로 3칸 양쪽 · (4,4) 바위.
 * 조각 번호(기록 · 그림이 쓰는 번호) = 글자에서 조각이 나오는 차례 (0부터, 바위는 세지 않음).
 *
 * ── 누르기 기록 (서버로 보내는 log) ──
 * 누르기 하나 = `<조각 번호><방향 글자 u|d|l|r>` (예: '3r'), 쉼표로 묶은 문자열 (예: '0r,3u,1d').
 * 부딪힌 누르기도 기록에 남는다 (하트를 잃은 기록). 빈칸 · 바위를 누른 것은 남지 않는다.
 */
export const TRAFFIC_RULES = 1;
export const TRAFFIC_LEVELS = 2;

/** 판 크기 상한 (휴대폰 세로 화면) */
export const MAX_W = 8;
export const MAX_H = 10;

/** 판마다 하트 */
export const HEARTS = 3;

/** 방향 한 글자 → [칸 변화, 줄 변화] */
export const DIRS = { u: [0, -1], d: [0, 1], l: [-1, 0], r: [1, 0] } as const;
export type Dir = keyof typeof DIRS;
export const DIR_KEYS: readonly Dir[] = ['u', 'd', 'l', 'r'];

/**
 * 기록 길이 상한 (누르기 수): 조각 수 + 하트 − 1 = 깬 기록이 가장 길 때 (모든 조각이 한 번씩 나가고 부딪힘은 하트 − 1 번까지).
 * LOG_CAP.chars = 기록 글자 수 상한 (조각 번호 두 자리 + 방향 + 쉼표 = 누르기 하나에 4글자 넘지 않음).
 */
export const LOG_CAP = { extraTaps: HEARTS - 1, charsPerTap: 4 } as const;

/**
 * 판 위 캐릭터 그림 (규칙에는 영향 없음). 3칸 = 큰 친구, 2칸 = 작은 친구.
 * id 는 shared/zodiac.js 의 십이지 id (그림: games/twelve/public/art/hero-<id>.png, 얼굴: shared/images/zodiac/face/<id>.png).
 */
export const BIG_FRIENDS = ['ox', 'tiger', 'dragon', 'horse', 'snake', 'pig'] as const;
export const SMALL_FRIENDS = ['rat', 'rabbit', 'sheep', 'monkey', 'rooster', 'dog'] as const;
