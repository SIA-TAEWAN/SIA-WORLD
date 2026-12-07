/**
 * 시아트래픽 판 목록 (화면 · 서버 공용). games/traffic 의 `npm run levels -- <개수>` 가 맨 뒤에만 덧붙인다.
 * **이미 내보낸 판은 절대 고치거나 순서를 바꾸지 않는다** (진행 중인 사람의 판이 바뀌면 안 된다).
 * 판을 덧붙이면 config.ts 의 TRAFFIC_LEVELS 를 올리고, SQL 의 판 개수도 맞춘다 (npm run sqlrows).
 *
 * n: 판 번호 (1부터) · w, h: 가로 · 세로 칸 수 · map: 판 글자 (형식은 config.ts 주석) ·
 * pieces: 조각 수 · rocks: 바위 수 · depth: 막힘 사슬 깊이 · score: 난이도 점수.
 * depth · score 는 풀이기(games/traffic/src/bot.ts levelStats)로 구한 값이다 (npm run solve · tests 가 다시 구해 비교).
 * 10판이 한 장이다.
 */
export interface LevelDef {
  n: number;
  w: number;
  h: number;
  map: string;
  pieces: number;
  rocks: number;
  depth: number;
  score: number;
}

export const LEVELS: readonly LevelDef[] = [
  {
    n: 1, w: 5, h: 5, pieces: 7, rocks: 0, depth: 2, score: 52,
    map: '00u2 10u2 40d2 21l2 02u2 13r2 33r2',
  },
  {
    n: 2, w: 5, h: 5, pieces: 7, rocks: 0, depth: 3, score: 62,
    map: '00d2 30l2 11d2 21r2 22l2 03l2 23l2',
  },
  {
    n: 3, w: 5, h: 5, pieces: 7, rocks: 0, depth: 4, score: 66,
    map: '00u2 10u2 20d2 30d2 12u2 22l2 42u2',
  },
  {
    n: 4, w: 5, h: 5, pieces: 7, rocks: 0, depth: 4, score: 70,
    map: '10r2 40d2 11r2 12u2 22u2 32d2 34l2',
  },
  {
    n: 5, w: 5, h: 5, pieces: 6, rocks: 0, depth: 4, score: 73,
    map: '00d2 20r2 12d2 22l2 33d2 04r2',
  },
  {
    n: 6, w: 5, h: 5, pieces: 7, rocks: 0, depth: 4, score: 75,
    map: '30l2 11d2 21d2 31d2 23r2 43u2 24r2',
  },
  {
    n: 7, w: 5, h: 5, pieces: 7, rocks: 0, depth: 5, score: 80,
    map: '10r2 30d2 41d2 02r2 32d2 43d2 24r2',
  },
  {
    n: 8, w: 5, h: 5, pieces: 7, rocks: 0, depth: 5, score: 83,
    map: '10d2 20l2 31d2 02r2 42d2 04r2 24r2',
  },
  {
    n: 9, w: 5, h: 5, pieces: 7, rocks: 0, depth: 5, score: 86,
    map: '30d2 01r2 21u2 12u2 03u2 14l2 34r2',
  },
  {
    n: 10, w: 5, h: 5, pieces: 7, rocks: 0, depth: 6, score: 91,
    map: '20d2 30l2 01d2 22l2 42u2 03d2 33u2',
  },
  {
    n: 11, w: 6, h: 6, pieces: 10, rocks: 0, depth: 3, score: 72,
    map: '30r3 01r2 02u2 12u2 32d2 23u3 43l2 04u2 14u2 34r3',
  },
  {
    n: 12, w: 6, h: 6, pieces: 9, rocks: 0, depth: 4, score: 78,
    map: '10d2 20u2 40l2 02d3 22r3 23r3 53u3 24r3 25r3',
  },
  {
    n: 13, w: 6, h: 6, pieces: 10, rocks: 0, depth: 5, score: 82,
    map: '10d3 30l2 21r3 32l2 13r2 33r2 53u2 04l2 24r3 35l2',
  },
  {
    n: 14, w: 6, h: 6, pieces: 9, rocks: 0, depth: 5, score: 84,
    map: '20d2 30d3 40d3 01d3 51u3 12l2 14u2 24l2 54u2',
  },
  {
    n: 15, w: 6, h: 6, pieces: 10, rocks: 0, depth: 4, score: 88,
    map: '00r3 30d3 01r2 21d3 41r2 02u2 42u2 52u2 14u2 24r3',
  },
  {
    n: 16, w: 6, h: 6, pieces: 10, rocks: 0, depth: 4, score: 90,
    map: '10d2 40d2 50d3 01d3 31d2 22u3 42d2 44l2 05l2 25l2',
  },
  {
    n: 17, w: 6, h: 6, pieces: 10, rocks: 0, depth: 5, score: 93,
    map: '10r2 30d3 41l2 12u2 22d2 42l2 03d3 33r3 14r2 34r2',
  },
  {
    n: 18, w: 6, h: 6, pieces: 9, rocks: 0, depth: 6, score: 98,
    map: '11d3 21d3 31l2 02d2 32d3 42l2 43d3 04r3 15r3',
  },
  {
    n: 19, w: 6, h: 6, pieces: 10, rocks: 0, depth: 6, score: 103,
    map: '30r3 11r3 41d3 12u3 32u2 52d2 03d2 24u2 44r2 05r2',
  },
  {
    n: 20, w: 6, h: 6, pieces: 10, rocks: 0, depth: 7, score: 114,
    map: '00d2 20l3 21l3 12d2 22u3 42u2 33u2 04l2 44u2 15r3',
  },
  {
    n: 21, w: 6, h: 7, pieces: 11, rocks: 1, depth: 4, score: 87,
    map: '00r3 50d3 02d3 12l2 32r2 23u2 43u3 34u2 05d2 15r2 16l3 14#',
  },
  {
    n: 22, w: 6, h: 7, pieces: 11, rocks: 1, depth: 5, score: 93,
    map: '00l3 21u3 31l3 02r2 03u3 43u2 53u2 14u2 24u2 34u3 46l2 45#',
  },
  {
    n: 23, w: 6, h: 7, pieces: 12, rocks: 2, depth: 5, score: 96,
    map: '10d3 20r2 50u2 01d3 31r2 22r3 13l2 33l2 53u2 05r2 25r3 26l2 24# 44#',
  },
  {
    n: 24, w: 6, h: 7, pieces: 11, rocks: 1, depth: 6, score: 97,
    map: '30d3 40l2 01d2 11r2 41u2 03r2 33d2 14r2 05r3 35r3 06l3 12#',
  },
  {
    n: 25, w: 6, h: 7, pieces: 11, rocks: 1, depth: 5, score: 98,
    map: '01r3 51d2 02d2 12r2 32r2 13l3 04d3 34l3 25l2 16l2 36l2 45#',
  },
  {
    n: 26, w: 6, h: 7, pieces: 11, rocks: 1, depth: 6, score: 103,
    map: '30u3 40d3 50d2 01l3 22u2 52d2 14u2 24u2 34l3 05u2 16r3 33#',
  },
  {
    n: 27, w: 6, h: 7, pieces: 12, rocks: 1, depth: 6, score: 107,
    map: '20l3 50d2 11l2 41d3 02r2 03u2 13l2 24r3 05u2 15l2 35d2 16l2 31#',
  },
  {
    n: 28, w: 6, h: 7, pieces: 12, rocks: 2, depth: 6, score: 109,
    map: '00d2 10r2 41u2 02r3 03d3 23u2 33u2 53d3 44u3 15l2 06r2 26r2 14# 35#',
  },
  {
    n: 29, w: 6, h: 7, pieces: 11, rocks: 1, depth: 7, score: 116,
    map: '10d2 40l2 01d2 51d3 12r2 32u3 03d2 13d3 43u2 35l3 26l3 21#',
  },
  {
    n: 30, w: 6, h: 7, pieces: 12, rocks: 2, depth: 8, score: 126,
    map: '10d2 20r2 40d2 51d2 02l2 22r3 03u3 13l3 43l2 14l2 44l2 16r2 21# 35#',
  },
  {
    n: 31, w: 6, h: 8, pieces: 15, rocks: 2, depth: 5, score: 99,
    map: '00l2 20l2 40l2 01u2 11u2 21u2 31u2 41u3 51u3 13r2 33u2 14r2 55u3 16l2 36d2 15# 35#',
  },
  {
    n: 32, w: 6, h: 8, pieces: 12, rocks: 3, depth: 5, score: 105,
    map: '00d2 10d2 20r3 21u3 42l2 33l3 24u2 34l3 05r2 06l2 07r3 37r3 41# 26# 46#',
  },
  {
    n: 33, w: 6, h: 8, pieces: 13, rocks: 2, depth: 6, score: 109,
    map: '00r3 30d2 01r3 12r3 33d3 43l2 04u2 24u2 44u2 54d2 16l2 36l2 07l3 14# 15#',
  },
  {
    n: 34, w: 6, h: 8, pieces: 12, rocks: 3, depth: 6, score: 112,
    map: '10r3 21d2 41d3 51d2 12u3 23r2 44d3 05u2 25d3 35d2 55d2 37l3 31# 34# 15#',
  },
  {
    n: 35, w: 6, h: 8, pieces: 14, rocks: 1, depth: 6, score: 118,
    map: '00d2 10u2 30d2 40u2 51d2 02r2 22r3 03r2 23u2 34l2 05r3 55d3 26r2 17r2 16#',
  },
  {
    n: 36, w: 6, h: 8, pieces: 14, rocks: 1, depth: 7, score: 121,
    map: '00l2 20l3 11d3 41l2 02u2 22u2 32u2 42r2 43l2 24u2 44l2 05r2 35u2 27l3 46#',
  },
  {
    n: 37, w: 6, h: 8, pieces: 13, rocks: 3, depth: 7, score: 126,
    map: '00r2 20u2 01d3 31r2 51u3 12u2 32u3 04d2 24u3 54d2 35u3 46l2 07r3 43# 14# 45#',
  },
  {
    n: 38, w: 6, h: 8, pieces: 14, rocks: 1, depth: 7, score: 130,
    map: '10u3 20l2 50d3 21u3 31u2 41d2 02u2 33u2 14r2 15l3 45l2 16r2 36u2 47l2 13#',
  },
  {
    n: 39, w: 6, h: 8, pieces: 13, rocks: 1, depth: 8, score: 136,
    map: '00d2 10d3 20d2 30d2 40r2 22d3 32d3 52u2 03r2 14d3 25d2 56u2 27r3 41#',
  },
  {
    n: 40, w: 6, h: 8, pieces: 15, rocks: 3, depth: 9, score: 148,
    map: '20d2 30u3 40u2 50d2 02r2 22d2 42u2 03u2 53d3 24d2 05u2 26r2 46u2 07r2 27r2 11# 34# 16#',
  },
  {
    n: 41, w: 6, h: 8, pieces: 12, rocks: 1, depth: 7, score: 113,
    map: '00r2 20d3 30r3 41u2 02r2 03u2 53u3 14u3 24r3 05u3 45u3 56u2 35#',
  },
  {
    n: 42, w: 6, h: 8, pieces: 13, rocks: 2, depth: 6, score: 115,
    map: '10l3 40l2 01d3 31r2 51d2 32l2 13l2 33l3 34l2 15u3 25d2 35u2 27l3 21# 46#',
  },
  {
    n: 43, w: 6, h: 8, pieces: 14, rocks: 2, depth: 6, score: 116,
    map: '00l3 01d2 32u2 03d2 13l2 43l2 14r2 34u3 54u3 15r2 45u2 06d2 17l2 37l3 22# 16#',
  },
  {
    n: 44, w: 6, h: 8, pieces: 14, rocks: 2, depth: 6, score: 119,
    map: '10u2 30d2 40d2 02l3 32l3 03r2 23u2 34d2 44d3 54u2 05u2 26r2 07l3 47l2 15# 25#',
  },
  {
    n: 45, w: 6, h: 8, pieces: 13, rocks: 1, depth: 7, score: 125,
    map: '20r2 40d3 50u3 11r2 12d3 22d2 04u2 24l3 15r3 55u3 06u2 16r2 27r2 32#',
  },
  {
    n: 46, w: 6, h: 8, pieces: 14, rocks: 1, depth: 7, score: 127,
    map: '30d2 40l2 41r2 02r3 32d2 13r2 14d2 24r2 44d2 05u3 25u3 16d2 46d2 56u2 11#',
  },
  {
    n: 47, w: 6, h: 8, pieces: 15, rocks: 1, depth: 7, score: 130,
    map: '30l3 01d2 11l2 31u2 41u2 51u3 22d2 13d2 04d2 24r3 55u2 26d2 36u2 46u2 07r2 12#',
  },
  {
    n: 48, w: 6, h: 8, pieces: 13, rocks: 2, depth: 8, score: 133,
    map: '00d2 10d3 30l2 50u3 21l3 02d2 32u2 13l2 43d3 04r2 25l2 26l3 56u2 22# 42#',
  },
  {
    n: 49, w: 6, h: 8, pieces: 15, rocks: 3, depth: 7, score: 137,
    map: '00u3 10r3 40d2 11u2 21d3 51u2 03u2 13u2 43d2 24d2 05l2 16d2 26l2 56u2 37l2 31# 33# 35#',
  },
  {
    n: 50, w: 6, h: 8, pieces: 14, rocks: 3, depth: 8, score: 141,
    map: '20d2 30d2 40l2 41u3 51d3 02u2 13d3 23d2 04u3 35d2 55d2 16r2 27l2 47l2 11# 12# 45#',
  },
  {
    n: 51, w: 7, h: 8, pieces: 14, rocks: 2, depth: 7, score: 119,
    map: '20d2 40l3 01u3 31l2 61d2 42r2 13l3 53r2 14u3 34h3 64d2 46l3 07h2 37h3 32# 45#',
  },
  {
    n: 52, w: 7, h: 8, pieces: 15, rocks: 1, depth: 7, score: 122,
    map: '50u2 01r3 31u2 41d2 12v3 22u3 52u2 62d3 03u2 34u3 45l3 06u2 16u2 26u2 56d2 54#',
  },
  {
    n: 53, w: 7, h: 8, pieces: 16, rocks: 3, depth: 6, score: 124,
    map: '00d3 10h2 30l2 50l2 11h3 51v2 61d2 22l2 03d3 13l2 63d3 34l2 54d2 35h2 36d2 56l2 42# 33# 53#',
  },
  {
    n: 54, w: 7, h: 8, pieces: 16, rocks: 2, depth: 6, score: 126,
    map: '40l2 01d2 11l3 41u2 51h2 12h3 04d2 14r3 44u2 15v2 25d2 35u2 65u2 06d2 46u2 17r2 55# 56#',
  },
  {
    n: 55, w: 7, h: 8, pieces: 15, rocks: 1, depth: 7, score: 129,
    map: '00r2 20r3 50d3 01v2 11l3 22d3 32h2 13u2 33u2 43h2 63u3 05h2 35r3 16u2 56r2 36#',
  },
  {
    n: 56, w: 7, h: 8, pieces: 15, rocks: 2, depth: 7, score: 130,
    map: '00r3 40d2 21d2 51l2 02v2 12d2 42v2 52l2 53r2 14l3 54l2 05u3 45d2 16r3 37r3 33# 55#',
  },
  {
    n: 57, w: 7, h: 8, pieces: 15, rocks: 1, depth: 7, score: 134,
    map: '10d3 20d3 40l3 31l3 02v2 32u2 42u2 52u2 62d2 44u2 54l2 15l3 65d2 46u2 17l3 56#',
  },
  {
    n: 58, w: 7, h: 8, pieces: 15, rocks: 2, depth: 8, score: 138,
    map: '00r3 30h3 51r2 02l2 22r3 52d2 03u2 13u2 23u2 33r2 15h3 65d3 16u2 46l2 27l3 41# 44#',
  },
  {
    n: 59, w: 7, h: 8, pieces: 16, rocks: 2, depth: 7, score: 144,
    map: '00d2 30l2 21r3 02v3 32l2 52r2 13l3 14r2 34r2 15u2 25u2 35r2 55u3 66v2 07r3 37h2 36# 46#',
  },
  {
    n: 60, w: 7, h: 8, pieces: 16, rocks: 1, depth: 9, score: 154,
    map: '10r3 40v3 01r3 12d2 22l2 52l2 23l2 43d2 53d3 04u3 14r2 15r2 45d2 66u2 17l2 37h3 36#',
  },
  {
    n: 61, w: 7, h: 9, pieces: 16, rocks: 3, depth: 6, score: 127,
    map: '20d3 30l3 01r2 31u2 41r2 61d3 02d3 23h2 14d2 34l2 35r2 55u3 06h3 36h2 17d2 38l3 13# 37# 47#',
  },
  {
    n: 62, w: 7, h: 9, pieces: 17, rocks: 1, depth: 7, score: 130,
    map: '50u2 60d2 01u3 11l3 22l3 52l2 13v2 33u2 43u2 63v3 24u2 05r2 26u2 36u2 46l2 47l3 38l3 54#',
  },
  {
    n: 63, w: 7, h: 9, pieces: 17, rocks: 4, depth: 7, score: 134,
    map: '00l3 30l2 11l2 31l3 02u3 32h2 52v2 33d3 63d3 24d2 54u2 06r2 26h3 56u3 07r2 27d2 08r2 22# 43# 14# 15#',
  },
  {
    n: 64, w: 7, h: 9, pieces: 19, rocks: 2, depth: 7, score: 139,
    map: '10l2 40l3 01u3 11u3 41u2 51u3 22u2 62u2 33r2 24u2 44l2 64u3 45u3 26h2 56d2 27u2 67u2 08r2 38r3 32# 55#',
  },
  {
    n: 65, w: 7, h: 9, pieces: 17, rocks: 3, depth: 7, score: 141,
    map: '00l2 20r3 50d2 11h2 31h2 02v3 12r2 52d2 33u3 63u3 14l2 05l3 06h3 46r2 17r2 37u2 18r2 23# 43# 44#',
  },
  {
    n: 66, w: 7, h: 9, pieces: 19, rocks: 4, depth: 7, score: 144,
    map: '10d2 30l2 50l2 01d2 21u3 51r2 42r2 62u3 33l3 04d2 14d3 34r2 54d3 25v2 45d3 66u2 17d2 27l2 38l2 41# 32# 24# 35#',
  },
  {
    n: 67, w: 7, h: 9, pieces: 17, rocks: 1, depth: 8, score: 146,
    map: '00v3 10d2 30r3 60u2 31r3 42u2 13d2 33d2 53u3 63u2 15d3 25u3 35l2 65v3 56u3 07u2 18r2 46#',
  },
  {
    n: 68, w: 7, h: 9, pieces: 18, rocks: 3, depth: 8, score: 149,
    map: '01r2 51r2 02u2 12u3 22l2 23l3 04u3 24l3 54r2 15u2 35r3 65u3 26d2 36l2 07u2 37h3 18l2 38l2 42# 25# 17#',
  },
  {
    n: 69, w: 7, h: 9, pieces: 19, rocks: 4, depth: 8, score: 156,
    map: '01r2 21r2 41r2 61u3 02d3 12u2 22r3 43r2 14h2 54d3 05r2 25r2 06r2 26d2 36d2 67u2 08r2 28r2 48r2 23# 33# 44# 47#',
  },
  {
    n: 70, w: 7, h: 9, pieces: 18, rocks: 1, depth: 9, score: 159,
    map: '10r2 30r2 60u2 01r3 51d2 02v2 22u2 13d2 33r3 24l3 54d3 05u2 25u2 45d2 36u2 47l2 67u2 38r2 12#',
  },
  {
    n: 71, w: 7, h: 9, pieces: 18, rocks: 2, depth: 7, score: 140,
    map: '00v3 30u3 40d3 50d3 60d2 03l2 23l2 43l3 04d3 44d3 54l2 15d2 55d2 65d2 27u2 37l2 57l2 08h2 11# 36#',
  },
  {
    n: 72, w: 7, h: 9, pieces: 17, rocks: 3, depth: 8, score: 141,
    map: '30l2 01r2 31u2 41u2 02v3 52l2 23u2 33r2 53d2 64u2 15h3 55d3 06v2 16u3 36r2 37r2 38l3 34# 44# 27#',
  },
  {
    n: 73, w: 7, h: 9, pieces: 16, rocks: 4, depth: 8, score: 143,
    map: '20u2 30r2 02u2 22l3 52l2 04d3 14h3 54r2 15u3 25l2 45d3 65u2 26l2 56u3 08r3 38h2 41# 23# 33# 37#',
  },
  {
    n: 74, w: 7, h: 9, pieces: 16, rocks: 4, depth: 8, score: 146,
    map: '00r2 20u3 30d2 40r2 61v2 02d3 12d3 32d3 52u2 63d2 15d3 35r3 65v3 26u3 37r3 48l3 11# 42# 54# 46#',
  },
  {
    n: 75, w: 7, h: 9, pieces: 17, rocks: 4, depth: 7, score: 150,
    map: '10r3 01h3 51l2 02u3 12l2 42r3 13l3 34l3 05h2 25r2 65v2 06u3 16l3 56d2 37h2 28l3 58l2 32# 43# 46# 27#',
  },
  {
    n: 76, w: 7, h: 9, pieces: 18, rocks: 4, depth: 8, score: 152,
    map: '00r3 60u2 11r2 41r2 02l2 32h2 52u2 23r2 43d3 04v3 24u2 34d2 55d2 36r2 66u2 07u2 37r3 18l2 14# 15# 26# 17#',
  },
  {
    n: 77, w: 7, h: 9, pieces: 17, rocks: 2, depth: 8, score: 156,
    map: '00d2 10d2 30d2 40d2 50l2 61v2 22u2 42l2 43l3 34h3 64d2 05r2 35r3 26u3 36l2 47l3 38l3 51# 56#',
  },
  {
    n: 78, w: 7, h: 9, pieces: 17, rocks: 3, depth: 9, score: 159,
    map: '10v2 20d3 30l3 60v2 32h2 52l2 23d2 43u2 53d2 04d2 15r3 06d2 16d2 36u3 66u3 47u2 08r2 51# 13# 14#',
  },
  {
    n: 79, w: 7, h: 9, pieces: 18, rocks: 2, depth: 10, score: 164,
    map: '10l3 40r2 60d3 41u2 51u2 12l2 23u2 33l2 53l2 04u2 34u3 25u3 06r2 56u3 07r2 37h2 08r2 28r2 44# 15#',
  },
  {
    n: 80, w: 7, h: 9, pieces: 18, rocks: 3, depth: 10, score: 172,
    map: '00d2 10l2 50l2 11u2 21d2 31v2 61d2 02d2 13r2 33r2 63d2 04d2 54d2 06l3 46h3 17r3 47u2 08r2 52# 14# 35#',
  },
  {
    n: 81, w: 7, h: 9, pieces: 19, rocks: 2, depth: 8, score: 146,
    map: '10d2 20r3 21l2 51d2 02l2 32l2 23r3 04l3 34l2 54l2 05u2 25h2 45d2 55d2 66u2 07v2 17r2 37r2 28l2 41# 26#',
  },
  {
    n: 82, w: 7, h: 9, pieces: 17, rocks: 3, depth: 8, score: 148,
    map: '00d3 20d3 40r3 11u2 31l2 03r2 33d2 04r3 54u2 64u2 25d3 06r2 36h2 66u2 37r3 28l2 48l2 32# 42# 45#',
  },
  {
    n: 83, w: 7, h: 9, pieces: 18, rocks: 2, depth: 7, score: 149,
    map: '00h2 20r2 60v2 01r2 12l2 52u3 62u2 03h2 23h2 04r3 34d2 05r3 16r3 46r2 66u2 07r2 08r2 48r3 32# 42#',
  },
  {
    n: 84, w: 7, h: 9, pieces: 18, rocks: 3, depth: 8, score: 152,
    map: '60d3 01r3 41r2 22u3 32r2 13d2 33u2 53u2 05u2 35l2 55d2 16l2 36r2 07u2 17l2 37l2 18h3 48r3 12# 43# 44#',
  },
  {
    n: 85, w: 7, h: 9, pieces: 17, rocks: 2, depth: 8, score: 154,
    map: '10v2 40l3 31l2 61u2 02r3 03u2 43r3 44l3 15u2 45l3 06v3 36l2 56l2 17u2 37h3 28l2 58l2 51# 23#',
  },
  {
    n: 86, w: 7, h: 9, pieces: 17, rocks: 2, depth: 9, score: 156,
    map: '00d2 40l2 11r2 31r2 51d2 12r3 03r3 53d2 04h2 24r3 15u3 45v2 55v3 65v3 26l2 27d2 38l3 25# 35#',
  },
  {
    n: 87, w: 7, h: 9, pieces: 19, rocks: 4, depth: 9, score: 160,
    map: '00d2 10l2 30v2 50u3 41u2 61u2 12d2 22u2 04r2 24r2 54d2 25u2 35l2 65v2 36h2 17l2 37h2 57d2 28r3 11# 32# 33# 53#',
  },
  {
    n: 88, w: 7, h: 9, pieces: 18, rocks: 3, depth: 9, score: 163,
    map: '00d2 10l3 40l3 11u2 21u2 41d2 51u2 61v2 03d2 13l2 63u3 24l2 15r3 06l3 36r2 27r2 67u2 28r2 32# 53# 17#',
  },
  {
    n: 89, w: 7, h: 9, pieces: 19, rocks: 4, depth: 10, score: 170,
    map: '10r3 01l3 02d3 12h3 42r2 13l3 43d2 53r2 64u2 05d3 15r2 35r3 16l2 56u3 66u2 17l2 37l2 08r2 38r2 31# 14# 24# 36#',
  },
  {
    n: 90, w: 7, h: 9, pieces: 18, rocks: 2, depth: 11, score: 178,
    map: '10r2 40d2 11u3 21u3 31d2 51l2 02d3 42d3 52d3 33v2 63u2 05r3 35d3 06d3 66u2 27d2 47l2 38l3 14# 26#',
  },
  {
    n: 91, w: 7, h: 9, pieces: 20, rocks: 2, depth: 7, score: 152,
    map: '10r2 60u2 41l2 02d2 12h2 32l2 13d2 23d3 43d2 53u2 63u3 04d2 35d2 45d2 55u2 06d3 26d2 67u2 18r2 38h2 33# 57#',
  },
  {
    n: 92, w: 7, h: 9, pieces: 20, rocks: 4, depth: 8, score: 154,
    map: '10l2 40r3 01l3 31l2 02u2 22u2 42r2 13u2 33u2 53r2 04u2 44r2 64d2 45l2 06u2 16u3 36l2 56l2 28l2 48h3 51# 43# 24# 37#',
  },
  {
    n: 93, w: 7, h: 9, pieces: 19, rocks: 1, depth: 8, score: 155,
    map: '00d3 10l3 60d3 31l3 12l2 32d3 42l2 13v2 43v3 53d2 63d3 04d2 25l2 06d2 26d3 46l2 66d3 47u2 08l2 24#',
  },
  {
    n: 94, w: 7, h: 9, pieces: 19, rocks: 2, depth: 9, score: 157,
    map: '00r2 20d2 01d2 51r2 22l3 52l2 03d2 23r2 53u2 63u3 14d2 24l2 25h3 55v3 16d2 26l2 46u3 66u3 08l3 13# 37#',
  },
  {
    n: 95, w: 7, h: 9, pieces: 17, rocks: 2, depth: 9, score: 158,
    map: '10l3 50l2 21d3 41l3 32v2 52r2 43u3 63v3 04r2 24d3 34d3 15d3 06u3 46l2 66v3 27r2 48l2 12# 53#',
  },
  {
    n: 96, w: 7, h: 9, pieces: 18, rocks: 1, depth: 9, score: 159,
    map: '20d3 11u2 31l2 51l2 02d3 32u3 42u2 62u2 13u3 53u2 64u2 35d2 45d2 55v3 66u3 07l3 37r2 38r2 44#',
  },
  {
    n: 97, w: 7, h: 9, pieces: 19, rocks: 4, depth: 9, score: 162,
    map: '00d2 10l3 40l3 11l2 31l2 51l2 02r3 52d2 13u2 33v2 54d3 64u2 05d3 35l2 26r3 27r2 47r2 18l2 38l2 23# 44# 16# 17#',
  },
  {
    n: 98, w: 7, h: 9, pieces: 19, rocks: 3, depth: 9, score: 163,
    map: '00r2 20r2 40r2 60d2 01v2 11r3 32r3 62d2 43l2 04u2 14u2 24r2 44u2 35d3 16u2 46u2 56d2 28l2 58l2 22# 55# 27#',
  },
  {
    n: 99, w: 7, h: 9, pieces: 16, rocks: 1, depth: 10, score: 165,
    map: '10r3 40r3 01d3 31l2 22u3 32d3 42r3 43h2 25u3 45l3 16u2 36l2 66u3 47r2 08r3 48r2 44#',
  },
  {
    n: 100, w: 7, h: 9, pieces: 19, rocks: 3, depth: 10, score: 178,
    map: '00u2 30l2 50l2 21d3 31l3 12u2 42u2 52r2 03d2 63u2 24h2 44r2 35d3 55v3 46d2 07r2 67u2 28r2 48r2 32# 33# 16#',
  },
  {
    n: 101, w: 7, h: 9, pieces: 17, rocks: 1, depth: 9, score: 157,
    map: '00h3 60d3 31l3 02r3 03r2 23d2 33u2 53d3 63d3 04u3 44u2 15r2 35u3 16r2 57l2 08l2 48r3 14#',
  },
  {
    n: 102, w: 7, h: 9, pieces: 19, rocks: 4, depth: 9, score: 159,
    map: '00l2 30l3 01u3 31r2 12l2 42l2 23h3 53u2 04u2 34r2 25l3 55l2 06l3 66d2 07u2 17l2 47u2 18l3 58l2 14# 24# 56# 37#',
  },
  {
    n: 103, w: 7, h: 9, pieces: 18, rocks: 3, depth: 9, score: 160,
    map: '00d2 50u2 11d2 22l3 52h2 13d2 23u3 63u2 04d3 34d3 44u3 54d3 15d2 66d2 07l2 27r2 47u2 58h2 31# 53# 26#',
  },
  {
    n: 104, w: 7, h: 9, pieces: 19, rocks: 1, depth: 9, score: 162,
    map: '10d3 20l3 60v2 21u2 31l2 32r2 52r2 03d3 23l3 53u2 63d2 14l2 34l2 45l3 36l3 27l2 08r2 28r2 48r3 47#',
  },
  {
    n: 105, w: 7, h: 9, pieces: 19, rocks: 1, depth: 9, score: 163,
    map: '40h3 01r2 31r3 61u2 02r2 22h2 03l2 23r3 53u3 04d2 14d2 25r3 26d2 36l2 56u3 66u2 07r2 37r2 28r2 34#',
  },
  {
    n: 106, w: 7, h: 9, pieces: 20, rocks: 2, depth: 10, score: 165,
    map: '00r2 20d2 30r2 01u2 31l3 12r2 32d2 42r3 23v3 43l2 63v3 04h2 44u2 05r2 55v2 06l2 26l3 66u3 07v2 47u2 17# 57#',
  },
  {
    n: 107, w: 7, h: 9, pieces: 19, rocks: 1, depth: 10, score: 166,
    map: '00r3 30u2 21u2 41l3 02r2 32r3 62u3 23u2 33h3 34h3 25r3 06d2 26h2 17h2 37r3 67u2 08r2 28r2 48r2 15#',
  },
  {
    n: 108, w: 7, h: 9, pieces: 20, rocks: 1, depth: 10, score: 168,
    map: '00l2 20l2 40h3 01d2 21h2 12u2 22r3 52d2 62u2 23l2 04d2 34r2 15d2 25r2 45r2 65u2 26l2 46u2 07r2 28l3 14#',
  },
  {
    n: 109, w: 7, h: 9, pieces: 19, rocks: 4, depth: 9, score: 171,
    map: '20u2 30l2 01d2 11u2 61u2 22r2 03d3 33r2 63u2 14d2 24h2 44l2 25l3 16d2 36u2 46d2 66u3 08r2 28r2 51# 13# 26# 57#',
  },
  {
    n: 110, w: 7, h: 9, pieces: 18, rocks: 3, depth: 11, score: 177,
    map: '00r3 30r2 60u2 01u2 11v3 21d2 32u3 52l2 03u2 23d2 63u3 44u3 05u3 26r2 47r2 67u2 08r2 38h2 53# 54# 15#',
  },
  {
    n: 111, w: 7, h: 9, pieces: 18, rocks: 2, depth: 9, score: 162,
    map: '20d2 50l2 01d3 11v3 31u2 41u2 61d2 22v3 34l3 05d3 25r3 65d2 16u3 36d2 46d2 56d2 28l3 58l2 52# 33#',
  },
  {
    n: 112, w: 7, h: 9, pieces: 18, rocks: 2, depth: 10, score: 162,
    map: '10u2 20r3 50d2 31d2 41u3 02r3 03r2 53d3 04r3 34h2 15r2 45u3 06r2 26r2 07u2 37d2 67d2 18l2 21# 17#',
  },
  {
    n: 113, w: 7, h: 9, pieces: 19, rocks: 1, depth: 9, score: 163,
    map: '10u2 30u3 40d2 50h2 21d2 51l2 42d2 52l2 13r3 04r2 54r2 35d3 65d3 06u3 46d2 56d2 17l2 28l3 58l2 15#',
  },
  {
    n: 114, w: 7, h: 9, pieces: 17, rocks: 3, depth: 10, score: 164,
    map: '00r2 20r3 50d2 01u3 11l3 12u3 22d2 32r2 62v3 43d2 53d3 04u2 15d2 35r2 46l3 07l2 37l3 41# 33# 34#',
  },
  {
    n: 115, w: 7, h: 9, pieces: 17, rocks: 3, depth: 11, score: 165,
    map: '00d3 10l3 60d2 21r2 22l2 52l2 03l2 23l3 53l2 04d3 14l3 44u2 25h2 16l3 46u2 07r3 28h3 11# 15# 56#',
  },
  {
    n: 116, w: 7, h: 9, pieces: 19, rocks: 2, depth: 10, score: 167,
    map: '10d2 40l2 21l2 51l2 12d2 22u2 42l3 33l3 04r2 24r3 54r2 05d2 15d2 25l2 55d2 65u2 36r2 07h3 47r3 45# 26#',
  },
  {
    n: 117, w: 7, h: 9, pieces: 18, rocks: 3, depth: 10, score: 169,
    map: '00u2 10l3 60u3 21u3 41l2 32l2 52u2 33l2 04r2 24h2 05d2 15l2 45d3 65u2 56u3 27r2 08r2 28r3 16# 26# 36#',
  },
  {
    n: 118, w: 7, h: 9, pieces: 18, rocks: 3, depth: 10, score: 172,
    map: '10d2 20l2 40l3 21l2 12d2 52l2 33h3 04u2 24l2 44l3 45l3 06u2 16l2 56d2 66u3 17l2 37l2 48r2 51# 23# 36#',
  },
  {
    n: 119, w: 7, h: 9, pieces: 18, rocks: 2, depth: 11, score: 176,
    map: '10r3 60d3 01r3 31r3 02r2 22r2 42u3 03u2 23v2 33d2 14d2 25l2 55l2 06h2 46u2 56u3 07u2 28r3 13# 27#',
  },
  {
    n: 120, w: 7, h: 9, pieces: 19, rocks: 4, depth: 11, score: 188,
    map: '00d2 10l3 11l2 41r3 02d2 12u2 32d2 62u2 23d2 34l2 54l2 25v2 35d2 55d2 46u2 07r2 67u2 08r2 38r3 31# 22# 53# 16#',
  },
  {
    n: 121, w: 8, h: 10, pieces: 21, rocks: 5, depth: 8, score: 164,
    map: '00l3 30l2 60h2 11u3 21l3 22r3 62d2 23r2 53u2 04l2 34h2 64d2 35h2 55u2 26r3 17u2 27h2 57l2 77u3 19r3 49r2 61# 24# 38# 48# 58#',
  },
  {
    n: 122, w: 8, h: 10, pieces: 22, rocks: 2, depth: 8, score: 166,
    map: '00d3 40u2 11l2 61v2 12r2 03l2 23l2 63l2 04d3 24u2 34u2 15u3 45d3 55r2 75v2 36u2 56u3 07d2 28r3 78u2 19r3 59r2 44# 26#',
  },
  {
    n: 123, w: 8, h: 10, pieces: 23, rocks: 5, depth: 8, score: 169,
    map: '10d2 20l2 40l2 60l2 01d2 61u2 12d2 32h2 72d2 23l3 14d3 24u2 34r2 54u2 64d3 74d2 26l3 27l2 18d2 28h3 58l2 29l3 59l3 41# 63# 35# 56# 47#',
  },
  {
    n: 124, w: 8, h: 10, pieces: 22, rocks: 4, depth: 8, score: 172,
    map: '10r3 01d2 21d2 51l2 71u2 03h3 33r3 73u2 04d2 24l2 44l2 35h2 55l2 06r3 76u2 17u3 27r3 28l2 58r2 78u2 29h3 59l2 32# 52# 64# 48#',
  },
  {
    n: 125, w: 8, h: 10, pieces: 21, rocks: 5, depth: 8, score: 175,
    map: '20l3 50l3 01r2 31u2 02u2 12d2 22v3 52h3 43u3 53d3 04u3 64l2 65u2 75v2 26l3 07d3 37l2 67l2 18l3 78u2 49l2 33# 25# 35# 48# 68#',
  },
  {
    n: 126, w: 8, h: 10, pieces: 23, rocks: 4, depth: 8, score: 176,
    map: '10u3 20l2 60l2 31u2 41r2 42l2 03u2 43r2 63u2 73u3 14u2 34h2 54d2 25h2 65u2 06v2 26r3 27r2 47r2 77u3 18u2 58l2 29l2 21# 33# 24# 45#',
  },
  {
    n: 127, w: 8, h: 10, pieces: 24, rocks: 5, depth: 8, score: 181,
    map: '00u3 20l2 60l2 11l2 31u2 41r2 61u2 12v3 42u2 23u3 53u2 34h2 55l2 75u2 06u2 16u2 56l2 27l2 47h2 77u2 18u2 28u2 39h2 59l3 33# 64# 38# 48# 58#',
  },
  {
    n: 128, w: 8, h: 10, pieces: 23, rocks: 3, depth: 11, score: 185,
    map: '00u3 10l2 40h3 70d2 12u3 22l3 62l2 03u2 33u2 63h2 24u2 54l2 74d2 15u2 45h3 36h2 76d2 17v2 27u2 37r2 38l3 68l2 39l3 51# 35# 66#',
  },
  {
    n: 129, w: 8, h: 10, pieces: 22, rocks: 2, depth: 10, score: 189,
    map: '00r2 20r2 70u2 01d2 11l2 31d2 22d3 42r2 72d3 13d2 53u3 63d2 44u3 05h2 25d3 06r2 36d2 57u3 08r2 38r2 78d2 29r3 61# 12#',
  },
  {
    n: 130, w: 8, h: 10, pieces: 22, rocks: 2, depth: 11, score: 200,
    map: '00d2 40l2 11u3 21r3 71u3 02d2 42v3 52u2 33u2 04v2 54l2 74u2 45d3 65d3 06r2 17d2 27u2 37u3 57u2 77u2 09r2 49r3 62# 63#',
  },
  {
    n: 131, w: 8, h: 10, pieces: 24, rocks: 3, depth: 8, score: 175,
    map: '20h3 70d2 21l3 02d3 12h3 52r2 72v2 13v2 23r3 53r2 34r2 64d2 05l2 25h3 16l2 66r2 07l3 37l2 57u2 77d2 08d2 18r3 29l2 59l3 61# 24# 36#',
  },
  {
    n: 132, w: 8, h: 10, pieces: 24, rocks: 4, depth: 8, score: 177,
    map: '00r2 60d3 70d2 01r2 31r2 02r2 32h3 72d2 03d2 23u2 43r2 44v3 05d2 15d2 25u3 65d3 56d2 76d3 07r2 37r2 28v2 38l2 39l2 69l2 13# 33# 55# 36#',
  },
  {
    n: 133, w: 8, h: 10, pieces: 24, rocks: 2, depth: 9, score: 178,
    map: '10l3 50l2 31v3 51l3 02h3 72u2 03l2 43r3 04d2 14r2 34d2 44v2 54d2 64d2 15l2 75u3 16l2 36l3 07r2 47r2 18r2 48r2 78u2 19r2 52# 23#',
  },
  {
    n: 134, w: 8, h: 10, pieces: 22, rocks: 4, depth: 10, score: 181,
    map: '10r2 30r3 01r3 51r3 02u2 12d3 22l3 62l2 23d2 33h3 34l3 35r3 65u3 06u2 26l2 76u2 17l2 08u2 38d2 48d2 68v2 78u2 56# 37# 47# 58#',
  },
  {
    n: 135, w: 8, h: 10, pieces: 21, rocks: 5, depth: 10, score: 183,
    map: '20r2 40r2 70d3 01d3 21u2 51u2 23r3 63v2 24l3 74v2 15u3 25l3 55d2 65d3 26l2 27u2 37d2 47d2 18u2 39l3 69l2 41# 32# 62# 54# 46#',
  },
  {
    n: 136, w: 8, h: 10, pieces: 22, rocks: 2, depth: 11, score: 187,
    map: '10d3 40l2 60l2 21l3 71u2 52h2 13d3 63l2 04d3 34u3 44r3 25d2 45r2 75d2 56d2 17r3 77d3 08h2 38l2 58l2 09h3 39r2 61# 42#',
  },
  {
    n: 137, w: 8, h: 10, pieces: 22, rocks: 2, depth: 10, score: 190,
    map: '20d2 40d2 50l2 31u3 71u2 02h3 42h3 43l3 14r2 34r3 64v2 05u3 15l2 45r2 26l3 76d3 17h3 47l2 08u2 18r3 19l2 69l2 61# 56#',
  },
  {
    n: 138, w: 8, h: 10, pieces: 22, rocks: 4, depth: 11, score: 195,
    map: '00d2 10v2 20d2 70v2 31h3 02v2 12l2 52u3 62u3 72v3 13u2 23l2 04d3 34u3 25d2 56r2 76u3 07d2 17d2 57l2 48u2 09r3 55# 65# 16# 68#',
  },
  {
    n: 139, w: 8, h: 10, pieces: 21, rocks: 3, depth: 13, score: 198,
    map: '00d3 10l3 70u3 11l3 41r3 22l2 52u2 03d2 23r2 24r2 54r3 05d2 15l3 55u2 65l2 76v3 07r2 27r2 57u3 28h3 69l2 13# 26# 68#',
  },
  {
    n: 140, w: 8, h: 10, pieces: 22, rocks: 5, depth: 12, score: 205,
    map: '00r3 30d3 50r3 61u3 71u2 22u2 42v3 52u2 73u3 54h2 05u2 15u2 25h3 55r2 46d3 66d3 76u2 07u2 17u3 57d2 49l2 69h2 41# 26# 56# 27# 28#',
  },
  {
    n: 141, w: 8, h: 10, pieces: 23, rocks: 3, depth: 9, score: 182,
    map: '00d2 30v2 40l2 11l2 51r3 02d3 42u3 52d3 13d3 33u2 63d3 24d3 35u3 45r2 06d3 46v2 56d3 66d3 18h2 38l2 78u2 09r3 59r2 12# 62# 23#',
  },
  {
    n: 142, w: 8, h: 10, pieces: 23, rocks: 3, depth: 10, score: 183,
    map: '00d2 10h2 30r2 21u2 31u3 71v3 52h2 03d3 43d3 14d2 24u3 34u3 75d3 46l3 17d2 27u2 37d2 47v2 57u3 67v2 78d2 09r2 29r3 13# 64# 65#',
  },
  {
    n: 143, w: 8, h: 10, pieces: 23, rocks: 3, depth: 10, score: 185,
    map: '00r2 30r2 70d2 01u2 11r2 12l2 32u3 42u3 52d3 72d2 03d2 13u2 05h2 35l2 65l2 06r3 36r2 07l3 37v3 47u3 57l2 08r3 09r3 23# 63# 24#',
  },
  {
    n: 144, w: 8, h: 10, pieces: 21, rocks: 5, depth: 11, score: 188,
    map: '30d3 40l2 60l2 41l3 71u3 12d2 42d2 33v2 63d3 04r3 05u3 15d2 25u2 45d3 75u3 36d2 17d2 57d2 28r3 09l3 59l2 52# 53# 55# 56# 27#',
  },
  {
    n: 145, w: 8, h: 10, pieces: 23, rocks: 5, depth: 10, score: 191,
    map: '20d3 30l2 50h2 31d2 51u2 02u3 23l2 43l2 63l2 14d2 24d3 34d2 44v2 54l2 05u2 55l2 16d3 46d3 56l2 08u2 78u2 19r3 49r3 61# 12# 42# 57# 68#',
  },
  {
    n: 146, w: 8, h: 10, pieces: 22, rocks: 5, depth: 12, score: 192,
    map: '30l2 50l3 11r2 31r2 61v3 32u3 42l2 03r3 43r2 24u3 54u3 74d2 05u2 35u2 46d2 66l2 07l2 27u3 57r3 38l2 39l3 69l2 44# 15# 65# 37# 68#',
  },
  {
    n: 147, w: 8, h: 10, pieces: 23, rocks: 5, depth: 10, score: 194,
    map: '00d2 10l2 30l2 50u3 11v2 41u3 61u3 71u2 02v3 32d2 13d2 24h3 15l3 45u2 16d3 26l2 76u2 27d2 37l3 38l2 68u2 09r2 29h2 31# 22# 23# 53# 56#',
  },
  {
    n: 148, w: 8, h: 10, pieces: 22, rocks: 4, depth: 11, score: 199,
    map: '20d2 40l3 70u3 01d3 31l2 61u3 12u2 53u2 73u3 04l3 34l2 35r2 06d3 16r2 56r2 17v2 37l2 67d3 38r2 58u2 09r2 39r2 42# 33# 64# 15#',
  },
  {
    n: 149, w: 8, h: 10, pieces: 22, rocks: 3, depth: 12, score: 202,
    map: '00r2 50d3 01u3 41d3 61h2 12l3 62l2 13l2 53r2 73d2 14h3 15l3 16d2 66l2 07u2 27l3 57d2 77d2 28r3 09l2 29r2 59r3 21# 33# 67#',
  },
  {
    n: 150, w: 8, h: 10, pieces: 23, rocks: 3, depth: 13, score: 209,
    map: '10r2 30d2 50h3 01d3 41r3 12r3 72u2 13r2 43r3 34d2 54r2 74u2 15d3 25u2 45l2 46l2 27u2 37r3 77u2 08r2 48h3 49l2 69l2 11# 44# 65#',
  },
  {
    n: 151, w: 8, h: 10, pieces: 23, rocks: 3, depth: 11, score: 188,
    map: '00d2 20h3 50r2 70d2 21l3 61u2 02d2 22l3 72d2 13v2 53d2 64l2 15r3 45d3 65r2 16u2 26r2 56d2 66u2 27l2 08l2 38l3 19h3 51# 33# 68#',
  },
  {
    n: 152, w: 8, h: 10, pieces: 23, rocks: 4, depth: 10, score: 190,
    map: '40h2 60v3 70u3 01d2 21l2 51u3 32u2 03d2 13u2 23d2 43v2 63d3 54v2 15u3 35d3 75u3 06d2 56v3 08r2 28d2 38r2 68d2 49l2 22# 34# 45# 47#',
  },
  {
    n: 153, w: 8, h: 10, pieces: 23, rocks: 5, depth: 10, score: 190,
    map: '10d2 20l3 50l3 21u2 61v2 03d2 13l2 33h2 63l2 24u2 54u2 64u2 35d3 45v3 75u2 56r2 07d2 57d2 77u2 18l2 38l2 68d2 09r3 41# 32# 44# 26# 67#',
  },
  {
    n: 154, w: 8, h: 10, pieces: 22, rocks: 4, depth: 10, score: 192,
    map: '00r2 20r3 50d3 01d3 21u3 31u3 41v2 61u2 13d3 63l2 04d3 74u3 46l3 17d2 37d2 47d2 67r2 28u2 68l2 09l2 39l2 69l2 12# 44# 64# 35#',
  },
  {
    n: 155, w: 8, h: 10, pieces: 23, rocks: 4, depth: 10, score: 194,
    map: '00v2 20r3 50r2 70d2 11r3 12l3 52r2 23r2 73d3 04r2 24r3 54r2 05u3 15r3 26d2 36u2 46d2 76d2 17v2 08u2 28r2 68r2 49l3 42# 16# 66# 57#',
  },
  {
    n: 156, w: 8, h: 10, pieces: 24, rocks: 3, depth: 11, score: 196,
    map: '00h3 30r2 50r2 70d2 01d3 51l2 12d2 22l2 52l3 43u2 53d2 63v2 04d3 14d3 74d3 25r3 55r2 46u2 56r2 27r2 57d2 08h2 29r3 59h2 33# 24# 26#',
  },
  {
    n: 157, w: 8, h: 10, pieces: 21, rocks: 5, depth: 12, score: 197,
    map: '00d3 30d3 50l3 11l2 51r2 71d2 03d2 63l2 14l3 44l3 74v3 35d3 55d3 06d2 16v3 46u2 67l2 38d2 78d2 09r3 49r3 52# 15# 26# 66# 48#',
  },
  {
    n: 158, w: 8, h: 10, pieces: 22, rocks: 5, depth: 12, score: 198,
    map: '10h2 40v2 70d2 11r2 02r2 22r3 52d2 62v3 03u3 23r3 24r3 15l2 55d2 75d3 26r3 07u3 17l2 37l2 57d2 48d2 19l2 69l2 13# 35# 65# 67# 28#',
  },
  {
    n: 159, w: 8, h: 10, pieces: 25, rocks: 5, depth: 11, score: 203,
    map: '00u2 10u2 20u2 30u3 40r3 70d3 41v3 51r2 02u2 12u3 23u2 53u2 63d2 73d2 05u3 35r3 75d2 16h2 36d2 17r2 08u2 28l2 48l2 29l3 59l3 62# 33# 44# 15# 56#',
  },
  {
    n: 160, w: 8, h: 10, pieces: 23, rocks: 4, depth: 12, score: 210,
    map: '30d2 40l3 61l2 12u2 32d2 42l3 03d2 53r2 73u3 14l2 54r2 05d2 25d2 35d2 45h3 16d2 46v2 56d3 67d2 28l3 78u2 09r2 49r3 23# 44# 15# 66#',
  },
  {
    n: 161, w: 8, h: 10, pieces: 24, rocks: 3, depth: 10, score: 192,
    map: '10l2 50l2 01u3 11d3 21d2 31r3 61d3 71u3 32d2 42u2 34d2 44l3 05v2 15d2 45r2 65d3 75u2 36d2 47l2 77u2 08u2 18r2 38r2 49l2 52# 53# 46#',
  },
  {
    n: 162, w: 8, h: 10, pieces: 23, rocks: 5, depth: 11, score: 193,
    map: '00l2 20r3 50u3 21u2 31l2 61l2 02u2 12u2 62u2 24v2 34l3 64v2 05r2 06u3 16l3 56h2 37r2 57r2 77u3 18l2 48l2 09r2 29r3 32# 43# 17# 27# 68#',
  },
  {
    n: 163, w: 8, h: 10, pieces: 24, rocks: 3, depth: 10, score: 194,
    map: '00u3 20v2 30v2 40r3 70d2 41v3 12l2 32v2 52l3 53l2 04u2 24v2 34d3 64d3 15d2 55d2 75d3 06u2 46d2 17l2 57h2 08u2 39l3 69l2 11# 51# 54#',
  },
  {
    n: 164, w: 8, h: 10, pieces: 21, rocks: 5, depth: 12, score: 196,
    map: '00d3 20d3 30l2 50d2 12u3 42r2 23l3 53d2 63l2 04d3 24d3 64u2 45d2 55v2 75u3 66u3 07r2 27d3 57d2 78u2 39l3 31# 32# 44# 15# 38#',
  },
  {
    n: 165, w: 8, h: 10, pieces: 22, rocks: 5, depth: 12, score: 198,
    map: '20h3 21d2 41l3 12u3 32l2 52u3 62l2 03d3 33l2 73u2 64d2 35r2 06d3 16r2 36r2 56r3 17v3 47d2 67r2 58u2 68l2 39r2 63# 34# 44# 15# 37#',
  },
  {
    n: 166, w: 8, h: 10, pieces: 25, rocks: 5, depth: 11, score: 200,
    map: '00l3 30l2 50h2 01v2 61r2 12u3 22l2 42l3 72d2 03u3 24l2 54u2 64d3 74d2 25v2 35r2 36r3 07u2 37l2 57l3 18l3 58u2 68d2 09r3 39h2 41# 33# 63# 15# 48#',
  },
  {
    n: 167, w: 8, h: 10, pieces: 22, rocks: 4, depth: 12, score: 202,
    map: '40u2 70d2 51l2 02r3 32r2 62u3 13u3 43v2 24d3 34v2 54u2 74d2 05v3 36u2 66d2 76d2 57v3 08u2 18l3 68h2 29l3 69l2 23# 65# 46# 17#',
  },
  {
    n: 168, w: 8, h: 10, pieces: 22, rocks: 2, depth: 13, score: 207,
    map: '00l3 11d3 31l3 61l2 02d3 22v2 32u3 52u3 62v3 72u3 14l2 15l3 45r2 65d2 06r2 46r2 17d2 37l3 77u3 48l3 09l2 39h3 43# 44#',
  },
  {
    n: 169, w: 8, h: 10, pieces: 23, rocks: 5, depth: 12, score: 209,
    map: '00r3 70u3 01d2 41l2 12l2 32u2 42u2 52r2 13u2 53v2 63u3 24l2 74u3 05r2 25d3 35h3 36d2 46l2 77u3 18r3 19r2 39r2 59r2 23# 44# 66# 17# 57#',
  },
  {
    n: 170, w: 8, h: 10, pieces: 24, rocks: 5, depth: 11, score: 213,
    map: '20u2 40l2 60l2 01d2 11d2 51h2 71u2 22r2 52r2 03v2 13l2 53l2 14d3 44u2 74u2 35v3 55d3 06d3 66v2 17d2 28r3 58r2 78u2 09r3 24# 54# 25# 65# 47#',
  },
  {
    n: 171, w: 8, h: 10, pieces: 22, rocks: 2, depth: 12, score: 196,
    map: '00d2 10l2 50l2 70u3 21r2 41r3 22d3 52h2 03r2 33u3 43u3 63d3 14d3 74u2 36u3 46u2 56d3 66d3 76d3 17d2 48u2 59l3 12# 54#',
  },
  {
    n: 172, w: 8, h: 10, pieces: 24, rocks: 2, depth: 11, score: 196,
    map: '10d2 30l2 50l2 70u3 21l2 41u2 51u2 61u3 12d2 22l2 23r3 53d2 04r3 34r2 05u3 35d3 45u2 65u2 75d2 47r2 08u2 28l2 29h3 69l2 25# 26#',
  },
  {
    n: 173, w: 8, h: 10, pieces: 22, rocks: 4, depth: 10, score: 197,
    map: '00r2 60d2 21u3 31l3 71d3 02d3 12u2 52u2 62d2 34u3 44u2 74d2 05d3 55d2 65d2 16d2 26v2 37u3 77d3 08l2 28u2 49l3 54# 15# 46# 47#',
  },
  {
    n: 174, w: 8, h: 10, pieces: 24, rocks: 2, depth: 12, score: 200,
    map: '00d2 10l3 50l3 11l2 31r2 61r2 02d3 12d3 22l2 42v2 72d2 23r2 53r2 24l2 54d3 64d3 15d3 45u3 75d2 26l2 57l3 08r3 48u2 29r2 52# 25#',
  },
  {
    n: 175, w: 8, h: 10, pieces: 23, rocks: 2, depth: 11, score: 201,
    map: '30r3 70d3 01r3 51r2 12l3 42r2 03v3 13v3 33u2 53d2 63u2 44d3 55r3 06d3 16u3 26l2 56d2 66u2 27u2 38r2 68u2 09r2 49h2 43# 35#',
  },
  {
    n: 176, w: 8, h: 10, pieces: 23, rocks: 3, depth: 12, score: 203,
    map: '00l3 30r3 60d2 01d3 11h2 41d2 12r3 62v3 43v2 04d3 14r3 15d2 25u2 45h2 65r2 46d2 76u2 17d2 37u3 57d2 78d2 09r3 49h2 51# 13# 27#',
  },
  {
    n: 177, w: 8, h: 10, pieces: 26, rocks: 5, depth: 12, score: 207,
    map: '00l2 20d3 30l2 50l3 01u2 11u3 31u2 41u3 61u3 71u3 03u2 23d2 53d2 14u2 74d2 25l2 16u2 36d2 46l2 66l2 27d2 67d3 77d2 18u2 38h3 29l3 51# 33# 44# 64# 47#',
  },
  {
    n: 178, w: 8, h: 10, pieces: 22, rocks: 4, depth: 12, score: 210,
    map: '20r2 40r3 70d3 01r2 51r2 02r3 52v3 62d3 13r3 43u3 74d3 05u2 15r2 16l3 17l2 37l2 57l3 08u2 18l3 48l2 19l2 39l3 24# 34# 46# 56#',
  },
  {
    n: 179, w: 8, h: 10, pieces: 25, rocks: 2, depth: 12, score: 213,
    map: '00l3 30d2 40l2 60l2 41l2 12r3 42r2 62d3 23u2 33r2 04v2 34l2 74u2 15l3 45r2 06h2 26r2 66d2 07v2 47r2 77d3 48l2 68d2 09l3 39l3 54# 17#',
  },
  {
    n: 180, w: 8, h: 10, pieces: 25, rocks: 3, depth: 14, score: 222,
    map: '00d3 10l2 60l2 11u2 21l2 51l2 52h2 72v2 03d3 13l2 14h3 44r2 64d2 15l2 55u2 75u2 26r2 46u2 66d2 07r2 18d2 28v2 38r3 39r3 69r2 33# 35# 16#',
  },
  {
    n: 181, w: 8, h: 10, pieces: 21, rocks: 5, depth: 12, score: 200,
    map: '20d2 30r2 50u3 41u3 61l2 12l2 32u3 62u2 72u2 04d3 24d3 44u3 54u3 74u3 16u3 66d3 27l2 77u3 28h2 09r2 39r3 64# 65# 36# 57# 48#',
  },
  {
    n: 182, w: 8, h: 10, pieces: 23, rocks: 2, depth: 12, score: 201,
    map: '00r2 50r2 70d2 11d3 21d3 32l2 52l3 33l3 73v3 14d3 34v3 44u2 54d2 64v3 25d2 46d3 76d2 17d2 27r2 57r2 08u2 38u2 69r2 51# 61#',
  },
  {
    n: 183, w: 8, h: 10, pieces: 23, rocks: 3, depth: 12, score: 203,
    map: '00r2 20r3 50d3 11u2 21l3 61l2 22l3 43u3 04u3 14u2 24r2 54r3 65h2 16u3 26d2 66l2 07v2 37l2 57d2 67d2 77u3 28h2 49l2 62# 23# 48#',
  },
  {
    n: 184, w: 8, h: 10, pieces: 23, rocks: 2, depth: 12, score: 203,
    map: '00d3 10d2 30d2 40d2 50l2 70d2 51r2 22l2 52l2 03l2 23l3 53r2 73d3 05r3 06d2 16v3 46d3 56l3 57d2 67u2 77v3 09r3 39r2 54# 28#',
  },
  {
    n: 185, w: 8, h: 10, pieces: 23, rocks: 2, depth: 11, score: 204,
    map: '00r3 60r2 11u3 31d2 71d3 42l3 03d3 43h3 14u3 44u2 54d2 64u2 25l2 75v2 26h2 46h3 17u2 27l2 47l3 77d3 08d2 68u2 19r2 28# 48#',
  },
  {
    n: 186, w: 8, h: 10, pieces: 24, rocks: 4, depth: 11, score: 205,
    map: '00d2 10h2 40l3 11l2 31l2 02d2 32l2 52l3 23u2 43v3 53r2 73u3 04d2 54r2 15d3 25u2 55r2 56r2 57r2 77u2 18r2 68d2 09r3 49r2 51# 13# 34# 37#',
  },
  {
    n: 187, w: 8, h: 10, pieces: 25, rocks: 3, depth: 11, score: 207,
    map: '00l3 30h3 11u2 21l2 61l2 02u3 22l2 33l3 34d2 44r3 74u3 05u2 15u3 45d2 55r2 26r2 56r2 57l2 77u2 08u2 18r2 38r2 58r2 19r3 59r3 42# 62# 25#',
  },
  {
    n: 188, w: 8, h: 10, pieces: 24, rocks: 2, depth: 13, score: 207,
    map: '00d3 20d3 40l2 60l2 31l2 51d2 61d2 72v2 23d3 33l2 53d2 63d3 04r2 34r2 15u3 45d2 75u2 26d3 66v3 07d2 37r3 09h2 29l2 49l3 42# 35#',
  },
  {
    n: 189, w: 8, h: 10, pieces: 23, rocks: 2, depth: 12, score: 209,
    map: '00u3 20r3 70d3 21r2 41r3 12l2 32r2 52u2 62u3 03u3 23u2 33u2 43d3 73v2 15r3 16u2 27l2 67l2 08u2 18v2 38r3 29l2 59l2 36# 56#',
  },
  {
    n: 190, w: 8, h: 10, pieces: 21, rocks: 4, depth: 15, score: 223,
    map: '00d2 30l3 60l2 11r2 41r3 71d2 02l3 32d3 42r3 03r2 14d3 05d3 35l3 65l2 26u2 36h3 17d2 37l2 48r3 09h3 49l3 54# 66# 67# 28#',
  },
  {
    n: 191, w: 8, h: 10, pieces: 24, rocks: 3, depth: 12, score: 204,
    map: '20r3 50r3 01d2 41r3 71d3 12r2 32r3 13u3 23h2 53r2 24d2 34d2 44r3 74d3 65v2 16u2 46l2 37d2 47l2 48l2 68l2 09l2 29l2 49l2 31# 43# 55#',
  },
  {
    n: 192, w: 8, h: 10, pieces: 23, rocks: 5, depth: 12, score: 205,
    map: '00l3 30r2 50r2 70d3 31h3 22u2 32l2 62d2 73v2 04u3 14l2 15u2 25l2 45l3 75d2 36d2 46r2 07l3 47d2 18u2 28l2 29l3 59l3 52# 43# 34# 26# 58#',
  },
  {
    n: 193, w: 8, h: 10, pieces: 25, rocks: 2, depth: 12, score: 205,
    map: '20d2 30l3 60l2 31u2 51l3 02d3 22d3 42u2 52d2 72u2 63d2 15r2 35r2 65r2 16u2 36r2 76u2 07d3 37h2 57d3 67d2 18u2 38r2 78u2 39r2 34# 44#',
  },
  {
    n: 194, w: 8, h: 10, pieces: 22, rocks: 4, depth: 13, score: 205,
    map: '10u3 30l3 60d2 70d2 01d3 21v2 31u2 42l2 62d2 72d3 53u2 14d2 34h2 25r3 55v3 16d3 36d3 76d3 27u3 48r2 49l2 69l2 41# 13# 33# 46#',
  },
  {
    n: 195, w: 8, h: 10, pieces: 25, rocks: 5, depth: 12, score: 208,
    map: '20r3 50u2 60d2 11u2 21d2 31u2 71d2 62d3 03l3 43r2 04u3 24d2 34d3 44r2 15d2 45d2 65d2 75d3 07u3 17l3 47d2 57l2 58l2 19h2 49l3 41# 42# 33# 14# 56#',
  },
  {
    n: 196, w: 8, h: 10, pieces: 24, rocks: 4, depth: 13, score: 209,
    map: '00l2 30h2 50l3 01u3 41d3 51l3 12l2 32u2 62u2 72v2 13r2 04r3 34u3 45d3 55d3 65l2 06u3 16u2 26d2 76d2 38h3 68l2 09r2 29r2 52# 66# 37# 67#',
  },
  {
    n: 197, w: 8, h: 10, pieces: 23, rocks: 2, depth: 12, score: 210,
    map: '10d2 50l3 21r2 51d3 61u3 71d3 32h2 03d3 33v3 43u3 14v2 54r2 74d2 55d2 16v3 26h3 66l2 27l2 47l3 77v2 09r2 29h2 59r3 24# 65#',
  },
  {
    n: 198, w: 8, h: 10, pieces: 24, rocks: 5, depth: 12, score: 214,
    map: '00u3 40l2 60l2 11l2 31u2 41u2 61v2 71d2 22d2 03d2 33h2 73d3 24d2 44d3 54u2 35d2 16d2 56u2 66l2 27l3 67h2 58u2 68l2 19r3 12# 13# 34# 15# 65#',
  },
  {
    n: 199, w: 8, h: 10, pieces: 24, rocks: 5, depth: 13, score: 216,
    map: '00l3 40h2 21d3 31h3 61l2 02d2 62u2 73u2 14l2 54l2 05d2 65u3 75u2 26v2 36u3 46d3 56d2 07r2 77u2 08r2 28d2 58d2 68u2 39r2 42# 13# 53# 45# 16#',
  },
  {
    n: 200, w: 8, h: 10, pieces: 24, rocks: 5, depth: 13, score: 220,
    map: '10r2 30u2 50u3 11u2 32l2 62l2 03u3 53r2 73u2 24u2 44h3 35u2 45r2 65d3 06r2 26d2 56d2 17d2 37r2 28l2 58r2 78u2 19r2 49r3 41# 61# 14# 15# 48#',
  },
  {
    n: 201, w: 8, h: 10, pieces: 24, rocks: 3, depth: 11, score: 205,
    map: '30d2 50h3 01r3 41d3 51r2 71u3 02u2 12d2 22u3 52u3 04u2 14d3 74u3 25u3 55l2 06u2 46d2 56l2 57l2 77u2 28u2 09r2 39r2 59r2 62# 63# 68#',
  },
  {
    n: 202, w: 8, h: 10, pieces: 25, rocks: 4, depth: 11, score: 206,
    map: '00d2 10r3 40d2 70v2 11l2 02d2 22l3 62d2 72d3 13l2 33l2 14r2 34r2 54r2 05r2 25r2 65r2 06d3 16l2 56l3 57d3 18l2 38l2 68l2 09r2 61# 52# 53# 17#',
  },
  {
    n: 203, w: 8, h: 10, pieces: 25, rocks: 5, depth: 12, score: 208,
    map: '00r2 20r3 50v3 60d2 70d2 01u2 11l3 12u2 22r2 62v2 73d2 04u3 14r2 34h3 15r2 35r2 55h2 75d2 26u2 07u3 37h2 38r3 19l2 39l2 59r3 41# 53# 16# 46# 18#',
  },
  {
    n: 204, w: 8, h: 10, pieces: 26, rocks: 5, depth: 12, score: 209,
    map: '00d2 10l2 30v2 40u2 50u2 60u2 02d2 22r2 42d2 62u2 13l2 53u3 04d3 14l2 34r2 15l3 16l2 46d3 56u2 66u2 07d2 27h2 68u2 09r2 29h2 49h2 21# 12# 36# 17# 28#',
  },
  {
    n: 205, w: 8, h: 10, pieces: 24, rocks: 2, depth: 13, score: 210,
    map: '00d2 40h3 51l3 22l3 52h2 72u2 03l2 23u3 33l3 04v2 14u2 34u3 44r2 64v2 45l2 75d3 26u2 56l2 07r2 37r3 28u2 58r3 39h2 59l3 63# 38#',
  },
  {
    n: 206, w: 8, h: 10, pieces: 26, rocks: 3, depth: 13, score: 213,
    map: '10h3 01d2 11l2 31l2 51l3 42r3 03d2 23l2 43l2 63v3 73u3 14l3 44h2 15l2 55u3 06l2 26r2 46d3 66u2 76u2 07d2 27d3 37d2 68u2 09l2 39r2 22# 35# 18#',
  },
  {
    n: 207, w: 8, h: 10, pieces: 25, rocks: 3, depth: 13, score: 216,
    map: '10r3 40d2 01r3 02h2 32d2 42d2 62d2 72d3 03u3 13l2 14l3 44d2 54l2 15v2 25d3 35d3 55u3 65d2 46d2 07u3 67d2 18l2 48d2 19l3 59l3 22# 17# 58#',
  },
  {
    n: 208, w: 8, h: 10, pieces: 26, rocks: 4, depth: 13, score: 218,
    map: '00l3 01u3 21l2 41l2 61h2 12u2 22u3 42l2 72u3 33l2 53l2 64u2 05l3 45l2 16d2 26u3 46r2 66u2 07d2 37d2 47v2 77u2 68u2 09r2 29r2 49r2 34# 44# 36# 57#',
  },
  {
    n: 209, w: 8, h: 10, pieces: 25, rocks: 3, depth: 14, score: 223,
    map: '00d3 10l2 30l2 50u2 11l3 41u3 61l2 12l3 62u3 72u3 03d3 13l2 34l2 15d2 25l3 55u3 65h2 06d3 26d2 76u3 37l2 18h2 58u2 09r2 29r3 46# 67# 48#',
  },
  {
    n: 210, w: 8, h: 10, pieces: 26, rocks: 4, depth: 14, score: 233,
    map: '00u2 20l3 50l3 11r3 61u3 71u2 02d2 52v2 23d2 33r2 73u2 04l2 34l2 54r2 05d2 15d3 25d2 35u2 55u3 66d3 76u2 07v2 27d2 47u2 58u2 09r3 12# 65# 37# 38#',
  },
  {
    n: 211, w: 8, h: 10, pieces: 25, rocks: 3, depth: 12, score: 209,
    map: '20d3 40l3 70d2 11d2 41u3 51u2 32d2 62l2 03r2 53u2 34d3 44u3 55l2 75d3 06v2 16d2 26d2 37v2 47u2 57d2 08r2 28d2 68r2 39l3 69l2 61# 56# 67#',
  },
  {
    n: 212, w: 8, h: 10, pieces: 26, rocks: 3, depth: 13, score: 211,
    map: '00l2 01d2 21r2 41u3 51d3 61r2 12l3 62d2 03d2 13h3 73u3 14l3 44l2 64d2 15l3 55d2 06r3 36r2 37r2 57d2 67d2 77u3 18r2 38r2 19r3 49r3 11# 45# 27#',
  },
  {
    n: 213, w: 8, h: 10, pieces: 25, rocks: 4, depth: 12, score: 211,
    map: '00v2 20l3 50h3 11u2 21r2 41r3 71d3 02u2 22u2 52r2 33d3 43r3 04u2 14l2 44l3 74d2 45l2 06u3 16l2 46l3 37h2 57l2 18u2 58h2 69l2 32# 65# 28# 48#',
  },
  {
    n: 214, w: 8, h: 10, pieces: 26, rocks: 3, depth: 13, score: 213,
    map: '10v2 30d3 40h2 60l2 41l3 71u2 02d3 12h2 13l2 33l2 53l2 73u2 44l3 05v2 15l2 35l3 65l2 16l3 56v2 76u2 07d2 17d2 27u2 48l3 78u2 09l2 42# 66# 47#',
  },
  {
    n: 215, w: 8, h: 10, pieces: 26, rocks: 4, depth: 12, score: 216,
    map: '00r3 30r2 50r2 70d3 01u2 11u2 21r2 22h3 52d2 03l2 23r3 63u3 73d2 34r2 54d2 15h2 35u2 75d3 06u3 16l2 66v2 17r3 47d2 18d2 29h3 59l3 24# 45# 46# 38#',
  },
  {
    n: 216, w: 8, h: 10, pieces: 24, rocks: 3, depth: 13, score: 217,
    map: '00r2 20u2 50r2 70d3 11d2 31r3 02d3 22r3 52r2 13l3 43r2 63u2 73d2 14l2 44u3 15r3 75d2 16r3 07d3 17h2 67l2 18l3 48u2 19r3 34# 54# 68#',
  },
  {
    n: 217, w: 8, h: 10, pieces: 26, rocks: 4, depth: 13, score: 219,
    map: '10d2 30l3 60l2 51d3 61u2 71u2 12d2 22v3 32d3 42u2 03d2 73u3 14d3 44v3 54d3 05d3 35d3 65d2 17r2 57d2 67d3 08d2 18l3 78u2 19l3 49l2 31# 64# 26# 48#',
  },
  {
    n: 218, w: 8, h: 10, pieces: 25, rocks: 5, depth: 14, score: 223,
    map: '00r2 20r2 40r2 60u2 01u2 11u2 21l2 22l2 72d3 03u2 23r2 53r2 14l2 44l3 05u2 15l3 55l3 26r3 56r3 07u3 37v2 47u2 19l2 39l3 69l2 52# 13# 17# 18# 58#',
  },
  {
    n: 219, w: 8, h: 10, pieces: 27, rocks: 2, depth: 14, score: 225,
    map: '10r2 30d3 40d2 50d2 11r2 02r3 03r3 33h2 53r3 04u2 14l2 34d2 44l2 64u3 15r2 45d2 06u2 16u2 56d3 76u3 27d2 37v2 47d2 67u3 08u2 19r2 39r3 26# 18#',
  },
  {
    n: 220, w: 8, h: 10, pieces: 26, rocks: 5, depth: 14, score: 233,
    map: '00l2 20r2 50v3 60u3 70d2 11u2 21l3 02v2 22l2 42u3 72d3 13u2 53u3 63u3 04d3 24l2 15v2 35v2 45u2 75d2 56r2 07r2 47u3 18u2 29l2 59l3 23# 33# 25# 28# 58#',
  },
  {
    n: 221, w: 8, h: 10, pieces: 26, rocks: 4, depth: 12, score: 213,
    map: '00r3 30r2 50r2 70u2 11u2 21u3 51r2 42u2 52v3 62u3 04u2 14l2 25l2 45u2 55d2 65d3 06u2 26r2 76u3 37d2 47d2 57d2 08u2 18h2 29l2 49l3 31# 34# 16# 27#',
  },
  {
    n: 222, w: 8, h: 10, pieces: 23, rocks: 4, depth: 14, score: 214,
    map: '10r2 40d2 11u3 21l2 61r2 02d3 32u3 42d2 52h3 53l2 73d3 14u3 44d3 54d3 64v3 05v2 25d2 35u2 07r2 27d3 37u2 47d3 57r3 51# 22# 24# 18#',
  },
  {
    n: 223, w: 8, h: 10, pieces: 23, rocks: 2, depth: 13, score: 215,
    map: '40d3 50h2 01r2 21r2 51r3 02u3 12v2 22u3 52v3 33d3 43d3 14u2 74v2 05u2 55v2 65d3 26r2 76v3 07l3 37h3 18u2 58l2 59l3 63# 25#',
  },
  {
    n: 224, w: 8, h: 10, pieces: 25, rocks: 3, depth: 13, score: 216,
    map: '00r2 20r2 40r2 60u2 01v2 11d3 21u2 31u2 41d3 51u3 62u2 72d3 03u2 23u3 14d2 44d2 26u2 46l2 66l2 07u3 67u2 18r2 38r3 29l2 59l2 34# 54# 35#',
  },
  {
    n: 225, w: 8, h: 10, pieces: 24, rocks: 5, depth: 13, score: 218,
    map: '20d3 30l3 60u3 70u2 11d2 41d3 51u2 02d3 23d2 63u3 73u2 14d3 05v2 25d3 75u3 46d3 66u2 07d2 37v2 57d2 18l2 68u2 09r2 49r2 31# 53# 34# 35# 56#',
  },
  {
    n: 226, w: 8, h: 10, pieces: 25, rocks: 5, depth: 13, score: 219,
    map: '00r3 40d2 60r2 01u3 11h2 61u2 71u2 32d2 42r2 43d3 63v2 73u2 04v2 14d3 24d3 34d2 65u2 75u3 06u3 36d2 46d3 57d2 68u2 09r2 29h3 31# 12# 22# 23# 54#',
  },
  {
    n: 227, w: 8, h: 10, pieces: 22, rocks: 5, depth: 14, score: 220,
    map: '00d3 10l3 40u2 50d3 60l2 61v2 71u3 12l2 32d2 03d3 53d2 34r2 15h3 45l3 75u2 26r3 07r3 37r3 67r2 18l3 78u2 19r3 21# 31# 42# 23# 14#',
  },
  {
    n: 228, w: 8, h: 10, pieces: 24, rocks: 5, depth: 14, score: 222,
    map: '10r3 40r3 70u3 21u2 31l3 02h2 42r2 23u2 53l2 73u3 04v3 54u2 64v2 25u2 35d2 56u2 76u3 07d2 17h3 18l2 38l2 58u2 68d2 09r2 34# 44# 15# 46# 66#',
  },
  {
    n: 229, w: 8, h: 10, pieces: 24, rocks: 4, depth: 14, score: 227,
    map: '20d3 30l2 50l3 01v2 31r3 61d3 32r3 03d2 33l3 24d2 34r3 64d3 74u2 05r2 35r3 06r2 26r2 46h2 17d2 27l3 77u2 09r2 39r2 59r2 12# 14# 38# 58#',
  },
  {
    n: 230, w: 8, h: 10, pieces: 24, rocks: 5, depth: 15, score: 238,
    map: '00r2 30d3 40d2 60r2 11d2 21u2 71u2 42d2 13d3 33d2 63d2 24v3 44l2 05u3 45d3 65d3 75u3 16v2 27d2 08r2 38h3 78u2 19r2 49r3 51# 62# 23# 55# 56#',
  },
  {
    n: 231, w: 8, h: 10, pieces: 24, rocks: 3, depth: 13, score: 216,
    map: '00l2 20h3 50d3 70d3 01u3 11u2 21r2 41u2 13u3 23r2 43r3 73d2 24l2 64u2 25r2 45r2 16u2 36l3 47l2 67l2 18u2 28l3 39l2 59l3 32# 44# 66#',
  },
  {
    n: 232, w: 8, h: 10, pieces: 24, rocks: 4, depth: 13, score: 217,
    map: '20d3 30l2 50l2 11u2 31u2 51h3 03r2 53r2 73u2 34l2 15u2 25l3 55l3 06u3 46r3 76u2 27r2 47r3 18r3 48r3 78v2 09r2 29h2 49r2 42# 54# 36# 17#',
  },
  {
    n: 233, w: 8, h: 10, pieces: 26, rocks: 2, depth: 14, score: 219,
    map: '00d2 70d2 21r3 51r2 02d2 22l3 52u2 72d2 13r2 33r2 04d2 14u2 24l2 54h2 25l2 45r3 75v2 06r3 46r3 07l3 37l3 67l2 38u2 48r3 09l2 49l3 44# 18#',
  },
  {
    n: 234, w: 8, h: 10, pieces: 24, rocks: 2, depth: 14, score: 220,
    map: '10r3 40d2 01l3 51d2 61l2 02u3 22r3 13l2 43v3 53d2 63l2 14h3 05u3 15l2 75u2 36l3 17h2 37r2 57v2 08u2 18h3 78u2 19l3 49l3 35# 66#',
  },
  {
    n: 235, w: 8, h: 10, pieces: 27, rocks: 5, depth: 13, score: 222,
    map: '00u2 10l3 40v2 50d2 60l2 11l2 61r2 12r2 32d2 53d3 04r2 34r2 05u3 15l3 65l2 26l2 56d2 66l2 37r2 67d2 77d2 08u2 18h2 38h2 19l2 39l2 69l2 31# 13# 43# 63# 27#',
  },
  {
    n: 236, w: 8, h: 10, pieces: 24, rocks: 4, depth: 15, score: 223,
    map: '10d2 20u2 30l3 41r3 71d2 02r2 32r2 52r2 13d2 23l2 73d2 04u3 24u2 54d2 64u3 15d3 75d3 36l2 56d2 27u3 37l2 18d2 58l3 39h2 31# 53# 44# 35#',
  },
  {
    n: 237, w: 8, h: 10, pieces: 26, rocks: 4, depth: 14, score: 225,
    map: '00v2 10d2 20h3 21d2 51r2 71d2 32h2 52u2 03u3 23r2 63r2 14d2 24r2 44r3 74d3 55r2 06v2 16l2 56r2 17l2 37l3 08u2 18l2 38l2 58l3 49l2 31# 62# 45# 36#',
  },
  {
    n: 238, w: 8, h: 10, pieces: 25, rocks: 2, depth: 15, score: 228,
    map: '10v2 30l3 21l3 51l3 02d2 12l2 32l2 62h2 23d2 33h2 73u3 44r3 05d3 15r2 35h2 16u2 36r3 66d3 76u2 37l2 08r2 38r2 78u2 39r2 59r2 53# 57#',
  },
  {
    n: 239, w: 8, h: 10, pieces: 24, rocks: 5, depth: 14, score: 229,
    map: '00l2 20l2 70v3 11v2 31r2 22u3 32h2 52l2 03d2 13u2 33l3 73v3 54u3 64v2 05v2 15d2 25l3 26l2 46d3 07d2 17h3 68u2 09r2 49r2 34# 44# 28# 38# 58#',
  },
  {
    n: 240, w: 8, h: 10, pieces: 23, rocks: 5, depth: 16, score: 236,
    map: '00v3 10r3 40r2 70u3 11u3 31u2 42r2 23d2 33l2 53l3 34u2 54l3 25d2 75u2 36r2 56h2 17u2 27l3 57v2 77u3 68u2 09r2 39r3 41# 51# 22# 55# 48#',
  },
  {
    n: 241, w: 8, h: 10, pieces: 25, rocks: 3, depth: 14, score: 220,
    map: '00d2 10h3 50r2 70u2 11u3 21u2 31l2 51u2 02d3 32l2 72v3 23u3 33l2 53l2 34d2 54u2 64v2 06l3 36d3 56d2 66d3 27u3 08r2 39l2 59l2 14# 44# 46#',
  },
  {
    n: 242, w: 8, h: 10, pieces: 24, rocks: 2, depth: 15, score: 222,
    map: '20d2 30l2 50l3 01d3 51v2 61u3 22d2 32v2 43h2 04r2 24d2 34r2 54u3 64u3 74u3 05v2 15u3 35d2 26d2 47l3 08r2 28r3 58r3 59r3 41# 46#',
  },
  {
    n: 243, w: 8, h: 10, pieces: 26, rocks: 3, depth: 14, score: 224,
    map: '00d3 20l2 40r3 70d2 21u3 31r3 12d2 42u2 62r2 03d3 53u3 63u2 14v2 24r2 44u2 65u3 06d3 16r3 46v2 17d2 27r2 57u2 68u2 09r2 29r2 49r2 33# 25# 38#',
  },
  {
    n: 244, w: 8, h: 10, pieces: 28, rocks: 2, depth: 13, score: 225,
    map: '10r2 50h2 01d2 11l3 41l2 61l2 12l2 42v2 72u3 03d3 23r2 53r2 14l3 44h3 15l2 55l3 16r2 36u2 46u2 56r2 76u2 17h2 57r2 08r2 28r2 48r3 19h3 49l3 62# 13#',
  },
  {
    n: 245, w: 8, h: 10, pieces: 26, rocks: 3, depth: 15, score: 226,
    map: '20d3 40l2 60l2 51v3 61u3 71u2 32l2 03r2 23d3 33r2 73u3 04v3 34d2 44h3 45r3 26d3 36l2 66u3 17v2 37v2 47d2 57d2 77d3 08u2 19r2 39r3 31# 15# 56#',
  },
  {
    n: 246, w: 8, h: 10, pieces: 27, rocks: 3, depth: 13, score: 227,
    map: '10l3 40l2 60l2 01r3 31r3 61d2 12h3 03r2 23r2 63d3 04u2 14d2 24l2 54v3 74u2 35u2 06u2 16l2 46d2 76d3 17d2 27d2 57v2 08u2 38d2 19l2 49r3 44# 45# 37#',
  },
  {
    n: 247, w: 8, h: 10, pieces: 26, rocks: 2, depth: 14, score: 228,
    map: '10d2 20l2 40l2 60l2 01v3 31d3 51u2 71u3 12d2 22u2 43u3 53u3 24u2 64l2 15d2 66l2 17d3 27u2 37d2 47u2 57u2 67d2 77u3 08d2 39r2 59r2 61# 62#',
  },
  {
    n: 248, w: 8, h: 10, pieces: 27, rocks: 4, depth: 14, score: 230,
    map: '00d2 10l3 50l2 31l2 51l3 12h3 42u3 03d2 13l3 63l2 14r3 74u2 05d2 55r2 16l2 56r2 07d2 17r2 37d2 47r2 67d2 77u3 18r2 48r2 09h2 39r2 59r2 15# 25# 45# 36#',
  },
  {
    n: 249, w: 8, h: 10, pieces: 28, rocks: 2, depth: 15, score: 236,
    map: '00d3 10l3 40l3 21h3 51u2 61r2 22l3 03d2 13h3 43h3 73u2 14l3 64v3 05r2 25r2 45r2 75v2 06r3 36r3 17r2 37r2 57h2 77u3 18u2 28l2 48l2 29l2 49l2 62# 54#',
  },
  {
    n: 250, w: 8, h: 10, pieces: 26, rocks: 4, depth: 15, score: 240,
    map: '00d3 10l3 60l2 21r3 61d2 22r2 03r2 23r2 43r2 63d3 14d2 34r2 54v3 74u2 05d2 16r3 66d3 07d3 27d2 37u2 47d2 57v2 77u2 19l2 39l3 69l2 11# 24# 25# 45#',
  },
  {
    n: 251, w: 8, h: 10, pieces: 27, rocks: 3, depth: 14, score: 225,
    map: '30d2 40l2 60l2 01l2 41l2 71u3 02u2 12l3 42v2 13u2 53d3 24u2 34l2 64l2 05u3 15u3 35d2 75u3 26u2 56d3 66d3 37d2 47d2 08r2 28u2 39l2 59l2 52# 62# 45#',
  },
  {
    n: 252, w: 8, h: 10, pieces: 25, rocks: 5, depth: 14, score: 226,
    map: '00u3 10l3 40l2 60l2 41r2 61u2 71u2 52d3 23d2 33l2 63v3 34u3 74u2 05v3 15d3 25d3 55d3 46d2 66u2 76u2 08r3 38r3 68u2 09r3 39r3 11# 22# 14# 45# 37#',
  },
  {
    n: 253, w: 8, h: 10, pieces: 26, rocks: 5, depth: 14, score: 226,
    map: '00l3 30l3 70d3 01l2 31r2 51r2 02r2 22h3 52h2 13l2 33l3 63l2 04d2 15d2 25d2 45v3 55d2 65u2 06d2 27d2 37d2 57l2 08r2 48u2 09r2 29r2 21# 14# 24# 54# 35#',
  },
  {
    n: 254, w: 8, h: 10, pieces: 28, rocks: 5, depth: 14, score: 228,
    map: '00r2 20r2 40r3 70d2 01r2 21r2 41r2 61u2 02d3 12r2 32r2 52u2 72d3 23r2 14h2 34r2 54r2 55r2 75d2 06r3 36h3 17d2 27u2 47d2 77d2 09l3 39h3 69l2 15# 45# 37# 57# 68#',
  },
  {
    n: 255, w: 8, h: 10, pieces: 27, rocks: 4, depth: 14, score: 230,
    map: '00r2 20h3 50h2 70v3 11u2 21v3 31d2 42r3 13u2 33l3 63l2 44u2 74u2 05v2 15r3 55r2 16u2 26l2 56r2 76u2 27l3 57r2 38r3 78u2 09r2 29h3 59r2 61# 54# 46# 18#',
  },
  {
    n: 256, w: 8, h: 10, pieces: 25, rocks: 4, depth: 15, score: 232,
    map: '00d2 50l2 70u2 11r2 31r2 51r2 02d3 12u2 22u3 32u2 62u2 73v2 34r3 25v2 45l2 65l2 16d2 36v2 46u3 76u3 57r2 08r3 58h2 29r3 59r3 53# 14# 66# 27#',
  },
  {
    n: 257, w: 8, h: 10, pieces: 24, rocks: 6, depth: 15, score: 236,
    map: '10d2 20l2 40d3 50v2 60l2 01d2 21u3 71u3 13d3 43l2 24u2 34l3 64l2 45l3 06v2 16v3 26l3 56l3 27u2 77u2 38l2 09r3 39r2 59r3 61# 32# 62# 37# 67# 58#',
  },
  {
    n: 258, w: 8, h: 10, pieces: 27, rocks: 4, depth: 15, score: 240,
    map: '20d2 50l3 01v3 11u2 41h2 61v2 71v3 22d3 43h2 63u2 04d3 14d3 34r3 74u3 25d2 45v2 55d2 65u2 07d2 17r2 37r3 67h2 48r2 68u2 78u2 09r2 39r2 31# 42# 13# 35#',
  },
  {
    n: 259, w: 8, h: 10, pieces: 25, rocks: 6, depth: 16, score: 245,
    map: '00r2 20d2 40r3 70u2 01u2 12r2 52r2 72u3 13d2 33h3 04u2 24r2 44d2 54r2 25v2 75v2 06u2 16d3 37r2 57r2 77u3 28l2 48l3 19r2 49r3 11# 41# 61# 65# 36# 56#',
  },
  {
    n: 260, w: 8, h: 10, pieces: 27, rocks: 5, depth: 17, score: 253,
    map: '00u3 10v3 20r2 40r2 60d3 21u2 31u3 51u3 71d3 03u2 13v2 23u2 43d2 63d3 54u3 74d2 05u2 15u2 25u2 45d2 76d2 17u3 37l2 57l2 28u2 58u2 39l2 41# 42# 34# 35# 36#',
  },
  {
    n: 261, w: 8, h: 10, pieces: 28, rocks: 3, depth: 13, score: 228,
    map: '00r3 30u2 40v2 50v2 01d2 11l2 71d3 12l2 32u2 42d2 52d2 62d2 03d2 14h2 34u3 44d3 54d3 05d2 16r2 66d2 76d2 07r3 37u3 47d2 57d2 28d2 68l2 49l3 61# 13# 25#',
  },
  {
    n: 262, w: 8, h: 10, pieces: 26, rocks: 4, depth: 14, score: 229,
    map: '00d3 10l2 30l3 11v2 21d2 31l2 51r3 32l3 13v2 23d3 73u2 04d2 44l3 15u3 45r3 75v2 06v2 26d2 36d2 46d2 56l2 77u3 18r3 58r2 09r2 49r3 43# 63# 35# 57#',
  },
  {
    n: 263, w: 8, h: 10, pieces: 27, rocks: 3, depth: 14, score: 230,
    map: '10d2 30l2 50l2 70d3 01d2 21r2 41u3 51u3 61u2 12d2 03d3 33d2 63u3 73d2 14d2 54u3 25r2 45u3 16d2 26r2 66u2 07d3 27v2 57u3 18d2 48u2 69l2 32# 23# 68#',
  },
  {
    n: 264, w: 8, h: 10, pieces: 27, rocks: 6, depth: 14, score: 231,
    map: '00d2 10l3 40l3 11u2 31u2 41d2 51u2 71u3 02d2 13l3 53u2 04d2 24r2 44v2 15h2 65r2 06r3 46d2 17v3 27d2 37d2 57u3 67l2 08d2 48d2 68l2 29r2 21# 61# 22# 63# 14# 35#',
  },
  {
    n: 265, w: 8, h: 10, pieces: 27, rocks: 5, depth: 14, score: 232,
    map: '00l2 20l3 50d2 60l2 01d2 11u2 21r2 41u2 61u2 22r2 52d2 03d3 13l2 43u3 73u2 14v2 25l2 55l3 06v2 36d3 46u2 76u2 27d3 08d2 18v2 68u2 39r2 33# 24# 26# 17# 48#',
  },
  {
    n: 266, w: 8, h: 10, pieces: 27, rocks: 3, depth: 15, score: 233,
    map: '00u2 20l3 50l2 31u2 41u3 51u2 61u2 02u2 22d3 33u3 63l2 04d3 44v2 54v3 74u3 25d2 65u2 36l2 07v2 17d2 27l2 47d2 67u2 77u2 58u2 09r3 39r2 21# 14# 38#',
  },
  {
    n: 267, w: 8, h: 10, pieces: 25, rocks: 6, depth: 15, score: 234,
    map: '20r2 50r2 70u2 31u3 41r2 61v2 02r2 22v2 42u2 03u2 13u3 53u3 24d2 34v3 64u2 05u2 46d3 66u2 76u2 07u3 27d2 37v3 68u2 19r2 49r2 21# 45# 16# 56# 57# 18#',
  },
  {
    n: 268, w: 8, h: 10, pieces: 25, rocks: 3, depth: 16, score: 236,
    map: '30h2 50r3 01d3 11r3 51r2 71d3 12v2 22r3 52r2 04r2 44r3 74d2 15u2 25v2 45h2 36l2 66d2 76d3 17u2 27r2 47r2 28l3 58l2 39r2 59r3 23# 63# 56#',
  },
  {
    n: 269, w: 8, h: 10, pieces: 25, rocks: 6, depth: 16, score: 242,
    map: '00r2 20r3 70d2 01u2 11l2 31l2 51l2 13d2 43l2 63l2 24l3 05l3 35l3 65l2 06u2 16d3 26d2 56u2 66v3 37r2 77d3 08v2 28h2 19r3 59r2 12# 22# 32# 36# 46# 58#',
  },
  {
    n: 270, w: 8, h: 10, pieces: 25, rocks: 5, depth: 17, score: 247,
    map: '00d2 10h2 30l2 60h2 21u2 41l2 61u3 71d2 02d3 32u2 13d2 23u3 43u2 73d3 34v2 64v2 05h2 06r2 26h2 46r2 66u3 37u3 47l2 48h2 59l3 12# 53# 54# 45# 28#',
  },
  {
    n: 271, w: 8, h: 10, pieces: 26, rocks: 4, depth: 15, score: 231,
    map: '10r2 70d2 01d2 11l3 41h2 12l2 32u2 42u2 62l2 03d2 53u2 63v3 73d3 14l3 44v2 15h2 06r2 46r3 76d2 07d3 17r3 57r2 18l3 48l2 68l2 39h3 61# 23# 35# 55#',
  },
  {
    n: 272, w: 8, h: 10, pieces: 24, rocks: 6, depth: 15, score: 231,
    map: '00v2 10h2 50r2 70d3 11u3 21l2 41l3 42v3 52r2 23r2 53r3 04u3 24u2 54d2 74d2 35u3 45u2 26v3 56d3 76d2 67d2 38u2 49l2 69l2 65# 16# 66# 17# 47# 18#',
  },
  {
    n: 273, w: 8, h: 10, pieces: 26, rocks: 5, depth: 15, score: 232,
    map: '30d2 40l3 01r3 41u2 61u2 02u3 12u2 22u3 32d2 72d2 43l2 63v2 44r2 05u3 15d2 35d2 45u2 66l2 17r2 37r3 67r2 08u2 18l2 19l2 49l2 69h2 52# 14# 25# 65# 58#',
  },
  {
    n: 274, w: 8, h: 10, pieces: 25, rocks: 5, depth: 15, score: 234,
    map: '00l3 30l2 50l3 01d3 21d3 31d2 51l2 42u2 52u2 72v3 33d2 04d2 44h3 15l2 35d3 75v2 06v3 46d2 56l2 17l2 77u3 18l3 48h2 09r2 59r2 12# 63# 45# 57# 68#',
  },
  {
    n: 275, w: 8, h: 10, pieces: 25, rocks: 4, depth: 15, score: 235,
    map: '20h3 50l2 01d2 11r2 31h3 61r2 12r3 52r3 13v2 43d3 53h3 04d2 54r2 74u2 15u2 25h2 26d2 36l3 66l2 17u2 77u3 28l3 58l2 09r2 59r2 24# 55# 65# 57#',
  },
  {
    n: 276, w: 8, h: 10, pieces: 26, rocks: 5, depth: 15, score: 237,
    map: '00d2 10u2 40h3 21h2 51r3 22v2 32l2 33u3 43l2 63l2 04d3 14r2 44d2 64d3 55d2 75u3 16r3 46d2 07d2 17r3 57h2 48h3 78u2 09r2 29r3 59r2 52# 15# 25# 18# 38#',
  },
  {
    n: 277, w: 8, h: 10, pieces: 27, rocks: 3, depth: 15, score: 239,
    map: '00r3 40d3 50d2 01u2 11l3 71d3 12u2 22u2 32d3 52v3 03v2 14u2 24d2 44d2 64l2 05v2 35d3 55d2 46v2 07d3 17d3 57l2 77d3 28h2 48l2 29l3 59l2 61# 65# 16#',
  },
  {
    n: 278, w: 8, h: 10, pieces: 26, rocks: 4, depth: 16, score: 242,
    map: '00d2 10r3 50u3 60d3 11r2 71d2 02d3 12l2 32l2 13l2 43u2 63l2 24l2 54u2 64l2 35v2 45u3 75d2 06d3 16l2 56u2 17h3 67l2 58u2 09r2 29h2 25# 18# 28# 38#',
  },
  {
    n: 279, w: 8, h: 10, pieces: 27, rocks: 3, depth: 15, score: 244,
    map: '10l2 30h2 50l2 11d2 21d2 31l3 61l2 32l3 03r2 23r2 43v2 04u3 14d2 24d2 54r2 74u2 55r2 16l2 56r2 76u2 07u3 17l3 18r2 48r2 68r2 19h2 59l3 34# 35# 67#',
  },
  {
    n: 280, w: 8, h: 10, pieces: 27, rocks: 5, depth: 17, score: 257,
    map: '10r2 30d2 40h3 70v3 01r2 21u2 41u2 32d3 52u2 62u3 13d2 23u3 43u2 73d2 04u2 15d3 35d3 45u2 65r2 06v2 56l2 47u3 77d3 08u2 18r3 58h2 59l2 12# 54# 55# 27# 67#',
  },
  {
    n: 281, w: 8, h: 10, pieces: 26, rocks: 6, depth: 14, score: 234,
    map: '00d2 10l2 30d3 50r2 70d2 11r2 41r3 02v2 22u2 42r3 72d2 04r3 44r3 74d2 15d2 35v2 55r2 66l2 07d3 17d2 27l2 47l2 67l2 19r2 39r2 69r2 12# 13# 63# 45# 28# 68#',
  },
  {
    n: 282, w: 8, h: 10, pieces: 24, rocks: 3, depth: 16, score: 235,
    map: '20r3 60u2 01r2 21r2 41h2 02r3 42d2 52u3 03u3 13u3 33v3 73d2 44d3 55u2 75d3 06u2 16l2 36d3 27d2 47d2 57u3 08u2 68l2 29h3 24# 64# 66#',
  },
  {
    n: 283, w: 8, h: 10, pieces: 23, rocks: 5, depth: 16, score: 236,
    map: '00d2 10u3 30u3 40d3 52l3 13u3 23l2 43l2 63h2 34u3 44d3 54r2 74v3 05d3 25d2 55d2 17l2 37u3 47v2 57v2 08r3 78u2 49l3 21# 51# 65# 16# 67#',
  },
  {
    n: 284, w: 8, h: 10, pieces: 25, rocks: 6, depth: 15, score: 238,
    map: '30d2 40l3 70d2 51u3 61u2 02r2 32d3 03u3 13l2 14l2 44l2 64d2 74d3 15r2 35d2 45r2 06u3 16h2 66d3 27r3 57d2 77v3 28u2 09r2 59h2 41# 43# 63# 56# 17# 18#',
  },
  {
    n: 285, w: 8, h: 10, pieces: 26, rocks: 5, depth: 16, score: 241,
    map: '10d3 20l2 40l2 60u2 70d3 01v3 21v2 31u2 41u3 51u2 13d2 23r2 53u2 04u3 24u2 34v2 74d2 15d2 45u3 36v2 76v3 17d3 57d2 38u2 48u2 59l3 62# 55# 56# 27# 68#',
  },
  {
    n: 286, w: 8, h: 10, pieces: 24, rocks: 3, depth: 16, score: 242,
    map: '00r2 40r3 01u2 11h3 51l3 42r2 62d2 03r2 23u3 33r3 04v3 34r3 64v3 15d2 45d2 75v2 26u2 57l3 08u2 18l3 48l2 19l3 49l2 69h2 14# 55# 36#',
  },
  {
    n: 287, w: 8, h: 10, pieces: 28, rocks: 3, depth: 15, score: 245,
    map: '00d2 10l2 30d2 40h2 11l2 71u3 32d2 52h2 43l3 04v3 14u2 24d2 34d3 64u2 74u3 45l2 16l2 46d3 66v2 07d2 17d2 27d2 37d3 57d2 77u2 68u2 09r3 49r2 51# 44# 56#',
  },
  {
    n: 288, w: 8, h: 10, pieces: 28, rocks: 3, depth: 16, score: 247,
    map: '00r3 30d2 01u2 11u3 21u2 41h3 71d3 32d2 42u2 52l2 04l2 24l2 44l3 74d2 05v3 25u2 35d2 45u2 55h2 66d2 76d2 17d3 27u2 37d2 47u2 58d2 68l2 29h3 63# 16# 57#',
  },
  {
    n: 289, w: 8, h: 10, pieces: 25, rocks: 5, depth: 17, score: 249,
    map: '10d2 20l3 50l2 70d2 02r2 22r2 42r2 62d2 53u2 73d2 04u2 24l2 64d3 15l3 45l2 75d3 06u2 16l3 46d3 57v2 67d2 08u2 18r3 19h2 39l3 31# 61# 43# 56# 37#',
  },
  {
    n: 290, w: 8, h: 10, pieces: 26, rocks: 5, depth: 17, score: 256,
    map: '00d2 30l3 60l2 41r2 61v3 02r2 22h2 42r2 23u3 33u2 43u3 73u3 04d3 64d2 15d3 26l2 46u2 66d2 76u2 07d3 37d2 18l2 58h2 78u2 29l2 49r2 13# 54# 35# 56# 27#',
  },
  {
    n: 291, w: 8, h: 10, pieces: 26, rocks: 5, depth: 16, score: 238,
    map: '20d2 30h2 60l2 51v2 61u2 71u2 02r2 22d2 32r2 43d2 53u3 73v3 04u3 24d2 15d3 45d3 65d3 26d2 36d2 56v2 76u2 07u2 28r3 58u2 68d2 19h3 41# 63# 14# 34# 35#',
  },
  {
    n: 292, w: 8, h: 10, pieces: 26, rocks: 6, depth: 15, score: 239,
    map: '00u3 10l2 50l2 11u2 21l2 41l2 61l2 32u2 03u3 13v2 53r2 73u3 44u2 54h2 15r3 55h2 76u3 07r2 27r2 47r3 08u2 18l3 58r2 19l2 39h2 59l2 52# 23# 34# 16# 56# 48#',
  },
  {
    n: 293, w: 8, h: 10, pieces: 28, rocks: 4, depth: 15, score: 240,
    map: '10r2 60d2 70v2 01d3 21l2 41l2 12l2 32l2 52l2 72u2 13l2 33h3 04r2 24r3 54r2 74u3 05d3 15h2 35u3 45v2 56u3 66d3 27d2 77u2 08d2 38u2 19l2 49l3 26# 17# 47# 48#',
  },
  {
    n: 294, w: 8, h: 10, pieces: 25, rocks: 6, depth: 16, score: 240,
    map: '00r2 20r3 50d2 01u2 31u2 41v3 12l2 52d2 62l2 03r3 33u2 73u2 14l2 54d2 35u2 65h2 06r3 46d3 56d3 76u3 07u2 17l2 68v2 19l3 49l2 11# 21# 44# 67# 28# 38#',
  },
  {
    n: 295, w: 8, h: 10, pieces: 26, rocks: 3, depth: 16, score: 241,
    map: '10d3 20r2 40r3 70d3 21u2 51r2 32r2 52r2 13r2 33r3 63v2 14l3 44r2 05r2 25r2 45r2 65r2 06u2 16h2 36h3 66l2 57u2 08r2 28r3 29r3 59r2 41# 27# 67#',
  },
  {
    n: 296, w: 8, h: 10, pieces: 25, rocks: 6, depth: 16, score: 243,
    map: '30r2 50r2 70d2 11r2 31h3 61u2 02v3 12u2 72d2 23l2 43l2 24r3 54r2 74d2 05u3 15l3 45l3 16l3 46u2 17l3 08u2 18l2 58l3 19l3 49l3 22# 52# 63# 56# 57# 67#',
  },
  {
    n: 297, w: 8, h: 10, pieces: 26, rocks: 5, depth: 16, score: 244,
    map: '00d2 20l2 40v3 50h3 11d2 31u3 51v2 02d2 13l2 53u2 63l2 04r2 24r2 05d2 15r2 45d2 55r2 75u2 17r2 47r3 77u3 18r2 38u2 58h2 19r2 49r3 21# 61# 22# 26# 56#',
  },
  {
    n: 298, w: 8, h: 10, pieces: 27, rocks: 6, depth: 16, score: 248,
    map: '00d2 10l2 30r3 70u2 11u3 21u2 51v2 02d2 32l2 62l2 33r2 53u3 73u2 04d2 14l3 64u3 15u3 35v2 45v2 75v2 56u3 37l2 08r3 38r2 68h2 19r2 59r3 41# 23# 44# 25# 26# 67#',
  },
  {
    n: 299, w: 8, h: 10, pieces: 25, rocks: 5, depth: 17, score: 253,
    map: '10r2 40r2 70d2 21d2 41l3 02r2 32h3 62u3 03u2 23d3 33u3 43r2 14d2 74v2 05u3 65v2 16d3 26d2 36r3 47d2 57h3 08u2 28d2 39l2 59l3 13# 54# 45# 37# 68#',
  },
  {
    n: 300, w: 8, h: 10, pieces: 27, rocks: 6, depth: 17, score: 258,
    map: '10u2 30l2 50l3 01d3 21h3 61u2 71u3 12r2 32r3 13v2 24l2 44l2 64l2 15u3 35d3 45r3 75u2 06d3 26d2 46r2 47h2 77u3 28h2 48h3 09r2 29r3 59r2 33# 43# 63# 25# 67# 18#',
  },
  // ↑ 새 판은 이 줄 위에 덧붙는다 (npm run levels)
];
