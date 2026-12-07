/**
 * 시아트래픽 하루 미션 표 (틀은 ../missions.ts, SQL 은 _mission_const('traffic')).
 * 판 통계는 traffic-finish 가 다시 돌린 결과(누르기 · 부딪힘)와 그 판 데이터(친구 줄 수 · 3칸 줄 수)로 만든다 (runStats).
 * 시험 판(관리자 판 고르기)은 세지 않는다.
 * Deno 규칙: 상대 경로 + .ts 확장자.
 */
import { makeTable } from '../missions.ts';
import { parseLevel } from './engine.ts';
import type { LevelDef } from './levels.ts';

/** clears 깬 판 · exits 빼낸 친구 줄 · big 빼낸 3칸 줄 · perfect 한 번도 안 부딪히고 깬 판 */
export const STAT_KEYS = ['clears', 'exits', 'big', 'perfect'] as const;
export type StatKey = (typeof STAT_KEYS)[number];
export type MissionStats = Record<StatKey, number>;

const fmt = (n: number) => n.toLocaleString('ko-KR');

export const MISSIONS = makeTable<StatKey>('traffic', STAT_KEYS, [], [
  ['clears3', 0, 'clears', 3],
  ['exits30', 0, 'exits', 30],
  ['big10', 0, 'big', 10],
  ['perfect2', 0, 'perfect', 2],
  ['clears10', 1, 'clears', 10],
  ['exits120', 1, 'exits', 120],
  ['big40', 1, 'big', 40],
  ['perfect7', 1, 'perfect', 7],
  ['clears30', 2, 'clears', 30],
  ['exits400', 2, 'exits', 400],
  ['big120', 2, 'big', 120],
  ['perfect25', 2, 'perfect', 25],
], m => {
  const n = m.need;
  switch (m.stat) {
    case 'clears': return `판 ${fmt(n)}개 깨기`;
    case 'exits': return `친구 ${fmt(n)}줄 빼내기`;
    case 'big': return `긴 줄(3칸) ${fmt(n)}개 빼내기`;
    case 'perfect': return `한 번도 안 부딪히고 ${fmt(n)}판 깨기`;
  }
});

/** 판의 3칸 줄 수 */
export function bigPieces(level: Pick<LevelDef, 'map' | 'w' | 'h'>): number {
  return parseLevel(level.map, level.w, level.h).board.pieces.filter(p => p.len === 3).length;
}

/** 깬 판 하나의 미션 통계 (traffic-finish · 테스트 모드 모두 이 셈) */
export function runStats(level: Pick<LevelDef, 'map' | 'w' | 'h' | 'pieces'>, r: { taps: number; bumps: number }): MissionStats {
  return { clears: 1, exits: level.pieces, big: bigPieces(level), perfect: r.bumps === 0 ? 1 : 0 };
}
