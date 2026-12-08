/**
 * 시아벌집 판 목록 (화면 · 서버 공용). games/hive 의 `npm run levels -- <개수>` 가 맨 뒤에만 덧붙인다.
 * **이미 내보낸 판은 절대 고치거나 순서를 바꾸지 않는다** (진행 중인 사람의 판이 바뀌면 안 된다).
 * 판을 덧붙이면 config.ts 의 HIVE_LEVELS 를 올리고, SQL 의 판 개수도 맞춘다 (npm run sqlrows).
 *
 * n: 판 번호 (1부터) · rows: 판 글자 줄 (config.ts 주석) · maxTurns: 최대 턴 · minTurns: 최소 풀이 턴 (풀이기 games/hive/src/bot.ts) ·
 * score: 난이도 점수. 10판이 한 장이다.
 */
export interface LevelDef {
  n: number;
  rows: readonly string[];
  maxTurns: number;
  minTurns: number;
  score: number;
}

export const LEVELS: readonly LevelDef[] = [
  // ↑ 새 판은 이 줄 위에 덧붙는다 (npm run levels)
];
