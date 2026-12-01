/**
 * 시아상자 판 목록 (화면 · 서버 공용). games/box 의 `npm run levels -- <개수>` 가 맨 뒤에만 덧붙인다.
 * **이미 내보낸 판은 절대 고치거나 순서를 바꾸지 않는다** (진행 중인 사람의 판이 바뀌면 안 된다).
 * 판을 덧붙이면 config.ts 의 BOX_LEVELS 를 올리고, SQL 의 판 개수도 맞춘다 (npm run sqlrows, 4단계).
 *
 * n: 판 번호 (1부터) · rows: 판 글자 줄 · minSteps: 최소 걸음 · minPushes: 최소 밀기 · boxes: 상자 수 · score: 난이도 점수.
 * 최소 걸음 · 최소 밀기는 풀이기(games/box/src/bot.ts)로 따로 구한 값이다 (서로 다른 해답일 수 있다).
 * 10판이 한 장이다.
 */
export interface LevelDef {
  n: number;
  rows: readonly string[];
  minSteps: number;
  minPushes: number;
  boxes: number;
  score: number;
}

export const LEVELS: readonly LevelDef[] = [
  {
    n: 1, boxes: 1, minPushes: 2, minSteps: 3, score: 19,
    rows: [
      '#######',
      '#@ $ .#',
      '#######',
    ],
  },
  {
    n: 2, boxes: 1, minPushes: 2, minSteps: 6, score: 20,
    rows: [
      '#######',
      '#     #',
      '#.@$  #',
      '#     #',
      '#######',
    ],
  },
  {
    n: 3, boxes: 1, minPushes: 3, minSteps: 3, score: 24,
    rows: [
      '#####',
      '#.  #',
      '# # #',
      '#   #',
      '#$  #',
      '#@ ##',
      '####',
    ],
  },
  {
    n: 4, boxes: 1, minPushes: 3, minSteps: 9, score: 25,
    rows: [
      '####',
      '#  #',
      '# $##',
      '# @ #',
      '#  .#',
      '#####',
    ],
  },
  {
    n: 5, boxes: 1, minPushes: 3, minSteps: 10, score: 26,
    rows: [
      ' ######',
      '##   @#',
      '#     #',
      '#  $  #',
      '###  .#',
      '  #####',
    ],
  },
  {
    n: 6, boxes: 1, minPushes: 4, minSteps: 9, score: 30,
    rows: [
      '######',
      '#   .##',
      '#     #',
      '# $#@ #',
      '#     #',
      '#######',
    ],
  },
  {
    n: 7, boxes: 2, minPushes: 3, minSteps: 9, score: 31,
    rows: [
      '####',
      '# .##',
      '# * #',
      '## @#',
      ' #$ #',
      ' #  #',
      ' ####',
    ],
  },
  {
    n: 8, boxes: 2, minPushes: 4, minSteps: 8, score: 35,
    rows: [
      '  ####',
      ' ##  ##',
      '## $. #',
      '#  $  #',
      '#.@  ##',
      '######',
    ],
  },
  {
    n: 9, boxes: 2, minPushes: 5, minSteps: 13, score: 41,
    rows: [
      '######',
      '#    ##',
      '#  $  #',
      '#. @  #',
      '# $ . #',
      '#     #',
      '#######',
    ],
  },
  {
    n: 10, boxes: 2, minPushes: 8, minSteps: 23, score: 54,
    rows: [
      '#####',
      '# . ###',
      '#     #',
      '#     #',
      '# @$$ #',
      '#  # .#',
      '#######',
    ],
  },
  {
    n: 11, boxes: 2, minPushes: 7, minSteps: 18, score: 51,
    rows: [
      '####',
      '#  #',
      '# $###',
      '#.   ##',
      '#.  $@#',
      '#######',
    ],
  },
  {
    n: 12, boxes: 2, minPushes: 8, minSteps: 14, score: 52,
    rows: [
      '#######',
      '#     #',
      '#  #$ #',
      '#.  $@#',
      '#.    #',
      '##  ###',
      ' ####',
    ],
  },
  {
    n: 13, boxes: 2, minPushes: 7, minSteps: 27, score: 52,
    rows: [
      ' #####',
      '## .@#',
      '# $. #',
      '#  $ #',
      '#  ###',
      '####',
    ],
  },
  {
    n: 14, boxes: 2, minPushes: 7, minSteps: 29, score: 53,
    rows: [
      '######',
      '#    #',
      '#  . #',
      '#   .#',
      '# $@ #',
      '# $# #',
      '##   #',
      ' #####',
    ],
  },
  {
    n: 15, boxes: 2, minPushes: 8, minSteps: 23, score: 54,
    rows: [
      '########',
      '#      #',
      '#    # #',
      '#.+  $ #',
      '#    $ #',
      '##   ###',
      ' #####',
    ],
  },
  {
    n: 16, boxes: 2, minPushes: 7, minSteps: 28, score: 55,
    rows: [
      '######',
      '#    #',
      '#  $###',
      '#   $ #',
      '#@.  .#',
      '#######',
    ],
  },
  {
    n: 17, boxes: 2, minPushes: 9, minSteps: 22, score: 58,
    rows: [
      '######',
      '#    ##',
      '#  @  ##',
      '#. # $ #',
      '#      #',
      '# $  . #',
      '########',
    ],
  },
  {
    n: 18, boxes: 2, minPushes: 8, minSteps: 29, score: 58,
    rows: [
      '#######',
      '#   @ #',
      '#  .$##',
      '#     #',
      '#   $.#',
      '#######',
    ],
  },
  {
    n: 19, boxes: 2, minPushes: 10, minSteps: 31, score: 65,
    rows: [
      '####',
      '#  #',
      '#$ ###',
      '#+$  #',
      '#    #',
      '#  .##',
      '#####',
    ],
  },
  {
    n: 20, boxes: 2, minPushes: 13, minSteps: 24, score: 72,
    rows: [
      '  ######',
      ' ##  . #',
      ' #     #',
      '##$    #',
      '# $    #',
      '# @    #',
      '####  .#',
      '   #####',
    ],
  },
  {
    n: 21, boxes: 3, minPushes: 10, minSteps: 23, score: 69,
    rows: [
      '#####',
      '#   ##',
      '#.  .#',
      '# $ .#',
      '#$$###',
      '# @#',
      '#  #',
      '####',
    ],
  },
  {
    n: 22, boxes: 2, minPushes: 12, minSteps: 30, score: 70,
    rows: [
      '   ####',
      '#### @#',
      '#  #..#',
      '#     #',
      '# #   #',
      '# $   #',
      '# $   #',
      '#    ##',
      '######',
    ],
  },
  {
    n: 23, boxes: 3, minPushes: 10, minSteps: 36, score: 71,
    rows: [
      ' #####',
      '##   ##',
      '#   $ #',
      '# .  .#',
      '#.   ##',
      '#@$ $#',
      '###  #',
      '  ####',
    ],
  },
  {
    n: 24, boxes: 2, minPushes: 12, minSteps: 35, score: 72,
    rows: [
      ' ######',
      ' #    #',
      '####  #',
      '#   $$#',
      '#  # .#',
      '#.    ##',
      '#  @   #',
      '#      #',
      '########',
    ],
  },
  {
    n: 25, boxes: 3, minPushes: 11, minSteps: 24, score: 76,
    rows: [
      '#######',
      '#@    #',
      '###.  #',
      '### $ #',
      '#.  $##',
      '#     #',
      '## $ .#',
      ' ###  #',
      '   ####',
    ],
  },
  {
    n: 26, boxes: 3, minPushes: 12, minSteps: 32, score: 77,
    rows: [
      ' ######',
      '##.   #',
      '#     ##',
      '# $    #',
      '##$$ # #',
      '#  #   #',
      '#   .+##',
      '#######',
    ],
  },
  {
    n: 27, boxes: 3, minPushes: 11, minSteps: 34, score: 82,
    rows: [
      '######',
      '#.$ .#',
      '#@# .#',
      '# $$ #',
      '#    #',
      '######',
    ],
  },
  {
    n: 28, boxes: 3, minPushes: 14, minSteps: 32, score: 85,
    rows: [
      '######',
      '#    #',
      '#@$$$##',
      '###   #',
      '  # . #',
      '  #   #',
      '  #.  #',
      '  #  .#',
      '  #####',
    ],
  },
  {
    n: 29, boxes: 3, minPushes: 16, minSteps: 46, score: 96,
    rows: [
      '######',
      '#    #',
      '#    #',
      '#$$$##',
      '#    #',
      '#.#  #',
      '#  ..#',
      '#@   #',
      '######',
    ],
  },
  {
    n: 30, boxes: 3, minPushes: 19, minSteps: 48, score: 107,
    rows: [
      '########',
      '#  ##  #',
      '#   #  #',
      '#   $ .#',
      '# $$   #',
      '#  ##  #',
      '###  . #',
      '  # .@ #',
      '  ######',
    ],
  },
  // ↑ 새 판은 이 줄 위에 덧붙는다 (npm run levels)
];
