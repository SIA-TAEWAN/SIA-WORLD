/**
 * 시아벌집 하루 미션 표 (틀은 ../missions.ts, SQL 은 _mission_const('hive')).
 * 판 통계는 hive-finish 가 다시 돌린 결과(verify.ts VerifiedRun)와 그 판 데이터(최소 턴)로 만든다 (runStats).
 * 시험 판(관리자 판 고르기 · 퍼즐 주간리그)은 세지 않는다. 기록에는 마지막 수만 남아 되돌리기 횟수는 알 수 없다 → 미션에 쓰지 않는다.
 * Deno 규칙: 상대 경로 + .ts 확장자.
 */
import { makeTable } from '../missions.ts';
import type { LevelDef } from './levels.ts';
import type { VerifiedRun } from './verify.ts';

/** clears 깬 판 · taken 뺏은 요괴 · big 한 번에 3마리 이상 뺏기 · flawless 하나도 안 뺏기고 깬 판 · best 가장 적은 턴으로 깬 판 */
export const STAT_KEYS = ['clears', 'taken', 'big', 'flawless', 'best'] as const;
export type StatKey = (typeof STAT_KEYS)[number];
export type MissionStats = Record<StatKey, number>;

const fmt = (n: number) => n.toLocaleString('ko-KR');

export const MISSIONS = makeTable<StatKey>('hive', STAT_KEYS, [], [
  ['clears2', 0, 'clears', 2],
  ['taken15', 0, 'taken', 15],
  ['big1', 0, 'big', 1],
  ['flawless1', 0, 'flawless', 1],
  ['clears5', 1, 'clears', 5],
  ['taken40', 1, 'taken', 40],
  ['big4', 1, 'big', 4],
  ['flawless3', 1, 'flawless', 3],
  ['best2', 1, 'best', 2],
  ['clears12', 2, 'clears', 12],
  ['taken120', 2, 'taken', 120],
  ['big12', 2, 'big', 12],
  ['flawless8', 2, 'flawless', 8],
  ['best6', 2, 'best', 6],
], m => {
  const n = m.need;
  switch (m.stat) {
    case 'clears': return `판 ${fmt(n)}개 깨기`;
    case 'taken': return `요괴 ${fmt(n)}마리 뺏기`;
    case 'big': return `한 번에 3마리 이상 뺏기 ${fmt(n)}번`;
    case 'flawless': return `한 명도 안 쓰러지고 ${fmt(n)}판 깨기`;
    case 'best': return `가장 적은 턴으로 ${fmt(n)}판 깨기`;
  }
});

/** 깬 판 하나의 미션 통계 (hive-finish · 테스트 모드 · 판 중 알림 모두 이 셈) */
export function runStats(level: Pick<LevelDef, 'minTurns'>, r: Pick<VerifiedRun, 'turns' | 'taken' | 'bigTakes' | 'lost'>): MissionStats {
  return {
    clears: 1, taken: r.taken, big: r.bigTakes,
    flawless: r.lost === 0 ? 1 : 0,
    best: r.turns <= level.minTurns ? 1 : 0,
  };
}
