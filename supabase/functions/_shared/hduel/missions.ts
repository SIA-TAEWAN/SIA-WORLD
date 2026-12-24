/**
 * 엘리멘탈 듀얼 하루 미션 표 (틀은 ../missions.ts, SQL 은 _mission_const('hduel') — 표를 바꾸면 둘 다).
 * 값은 hduel-finish 가 다시 돌린 판의 통계(match.ts Stats)에서만 온다. AI 쉬움(연습) 판은 세지 않는다.
 * Deno 규칙: 상대 경로 + .ts 확장자.
 */
import { makeTable } from '../missions.ts';

/** runs 끝낸 판 · wins 이긴 판 · summons 소환 · merges 합치기 · star3 ★3 만들기 · star4 ★4 만들기 · kills 쓰러뜨린 상대 유닛 · damage 준 피해 · rounds 라운드 */
export const STAT_KEYS = ['runs', 'wins', 'summons', 'merges', 'star3', 'star4', 'kills', 'damage', 'rounds'] as const;
export type StatKey = (typeof STAT_KEYS)[number];

const TEXT: Record<StatKey, (n: number) => string> = {
  runs: (n) => `대결 ${n}판 하기`,
  wins: (n) => `대결 ${n}번 이기기`,
  summons: (n) => `유닛 ${n}번 소환하기`,
  merges: (n) => `유닛 ${n}번 합치기`,
  star3: (n) => `★3 유닛 ${n}번 만들기`,
  star4: (n) => `★4 유닛 ${n}번 만들기`,
  kills: (n) => `상대 유닛 ${n}번 쓰러뜨리기`,
  damage: (n) => `피해 ${n.toLocaleString('ko-KR')} 주기`,
  rounds: (n) => `라운드 ${n}번 치르기`,
};

export const MISSIONS = makeTable<StatKey>('hduel', STAT_KEYS, [], [
  ['runs2', 0, 'runs', 2],
  ['summons30', 0, 'summons', 30],
  ['merges15', 0, 'merges', 15],
  ['kills15', 0, 'kills', 15],
  ['rounds6', 0, 'rounds', 6],
  ['runs4', 1, 'runs', 4],
  ['wins1', 1, 'wins', 1],
  ['star3x3', 1, 'star3', 3],
  ['merges40', 1, 'merges', 40],
  ['kills40', 1, 'kills', 40],
  ['wins3', 2, 'wins', 3],
  ['star4x1', 2, 'star4', 1],
  ['kills80', 2, 'kills', 80],
  ['star3x8', 2, 'star3', 8],
], (m) => TEXT[m.stat](m.need));
