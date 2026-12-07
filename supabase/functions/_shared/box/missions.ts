/**
 * 시아상자 하루 미션 표 (틀은 ../missions.ts, SQL 은 _mission_const('box')).
 * 판 통계는 box-finish 가 다시 돌린 결과(걸음 · 밀기)와 그 판 데이터(상자 수 · 최소 걸음 · 최소 밀기)로 만든다 (runStats).
 * 시험 판(관리자 판 고르기)은 세지 않는다. 기록에는 마지막 길만 남아 되돌리기 횟수는 알 수 없다 → 미션에 쓰지 않는다.
 * Deno 규칙: 상대 경로 + .ts 확장자.
 */
import { makeTable } from '../missions.ts';
import type { LevelDef } from './levels.ts';

/** clears 깬 판 · steps 걸음 · pushes 밀기 · boxes 넣은 상자 · bestPush 최소 밀기로 깬 판 · bestStep 최소 걸음으로 깬 판 ·
 *  lean 최소 걸음의 1.2배 안으로 깬 판 */
export const STAT_KEYS = ['clears', 'steps', 'pushes', 'boxes', 'bestPush', 'bestStep', 'lean'] as const;
export type StatKey = (typeof STAT_KEYS)[number];
export type MissionStats = Record<StatKey, number>;

const fmt = (n: number) => n.toLocaleString('ko-KR');

export const MISSIONS = makeTable<StatKey>('box', STAT_KEYS, [], [
  ['clears2', 0, 'clears', 2],
  ['steps120', 0, 'steps', 120],
  ['pushes30', 0, 'pushes', 30],
  ['boxes6', 0, 'boxes', 6],
  ['bestPush1', 0, 'bestPush', 1],
  ['clears5', 1, 'clears', 5],
  ['steps300', 1, 'steps', 300],
  ['boxes15', 1, 'boxes', 15],
  ['bestPush4', 1, 'bestPush', 4],
  ['lean2', 1, 'lean', 2],
  ['clears15', 2, 'clears', 15],
  ['steps800', 2, 'steps', 800],
  ['boxes40', 2, 'boxes', 40],
  ['bestStep3', 2, 'bestStep', 3],
  ['lean6', 2, 'lean', 6],
], m => {
  const n = m.need;
  switch (m.stat) {
    case 'clears': return `판 ${fmt(n)}개 깨기`;
    case 'steps': return `하루 ${fmt(n)}걸음 걷기`;
    case 'pushes': return `상자 ${fmt(n)}번 밀기`;
    case 'boxes': return `상자 ${fmt(n)}개 제자리에 넣기`;
    case 'bestPush': return `가장 적은 밀기로 ${fmt(n)}판 깨기`;
    case 'bestStep': return `가장 적은 걸음으로 ${fmt(n)}판 깨기`;
    case 'lean': return `알뜰하게 ${fmt(n)}판 깨기 (가장 적은 걸음 +20% 안)`;
  }
});

/** 깬 판 하나의 미션 통계 (box-finish · 테스트 모드 · 판 중 알림 모두 이 셈) */
export function runStats(level: Pick<LevelDef, 'boxes' | 'minSteps' | 'minPushes'>, r: { steps: number; pushes: number }): MissionStats {
  return {
    clears: 1, steps: r.steps, pushes: r.pushes, boxes: level.boxes,
    bestPush: r.pushes <= level.minPushes ? 1 : 0,
    bestStep: r.steps <= level.minSteps ? 1 : 0,
    lean: r.steps * 5 <= level.minSteps * 6 ? 1 : 0,
  };
}
