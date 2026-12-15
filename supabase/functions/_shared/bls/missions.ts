/**
 * 시아블럭스와이프 하루 미션 표 (틀은 ../missions.ts, SQL 은 _mission_const('bls')).
 * 판 통계는 bls-finish 가 다시 돌린 결과(verify.ts VerifiedRun)와 그 판 데이터(기준 움직임)로 만든다 (runStats).
 * 시험 판(관리자 판 고르기 · 퍼즐 주간리그)은 세지 않는다. 되돌린 움직임은 기록에 없으므로 미션에 쓰지 않는다.
 * Deno 규칙: 상대 경로 + .ts 확장자.
 */
import { makeTable } from '../missions.ts';
import type { LevelDef } from './levels.ts';
import type { VerifiedRun } from './verify.ts';

/** clears 깬 판 · fluffs 담은 솜뭉치 · pits 채운 구덩이 · lean 기준 움직임의 1.5배 안으로 깬 판 · best 기준 안으로 깬 판 · combo 한 번에 담은 가장 많은 수 */
export const STAT_KEYS = ['clears', 'fluffs', 'pits', 'lean', 'best', 'combo'] as const;
export type StatKey = (typeof STAT_KEYS)[number];
export type MissionStats = Record<StatKey, number>;

const fmt = (n: number) => n.toLocaleString('ko-KR');

export const MISSIONS = makeTable<StatKey>('bls', STAT_KEYS, ['combo'], [
  ['clears2', 0, 'clears', 2],
  ['fluffs40', 0, 'fluffs', 40],
  ['pits6', 0, 'pits', 6],
  ['combo5', 0, 'combo', 5],
  ['clears5', 1, 'clears', 5],
  ['fluffs120', 1, 'fluffs', 120],
  ['pits20', 1, 'pits', 20],
  ['lean3', 1, 'lean', 3],
  ['combo8', 1, 'combo', 8],
  ['clears12', 2, 'clears', 12],
  ['fluffs350', 2, 'fluffs', 350],
  ['pits60', 2, 'pits', 60],
  ['lean8', 2, 'lean', 8],
  ['best3', 2, 'best', 3],
], m => {
  const n = m.need;
  switch (m.stat) {
    case 'clears': return `판 ${fmt(n)}개 깨기`;
    case 'fluffs': return `솜뭉치 ${fmt(n)}개 담기`;
    case 'pits': return `구덩이 ${fmt(n)}개 채우기`;
    case 'lean': return `알뜰하게 ${fmt(n)}판 깨기 (기준 움직임의 1.5배 안)`;
    case 'best': return `기준 움직임 안으로 ${fmt(n)}판 깨기`;
    case 'combo': return `한 번 끌어서 솜뭉치 ${fmt(n)}개 담기`;
  }
});

/** 깬 판 하나의 미션 통계 (bls-finish · 테스트 모드 · 판 중 알림 모두 이 셈) */
export function runStats(level: Pick<LevelDef, 'par'>, r: Pick<VerifiedRun, 'moves' | 'fluffs' | 'pits' | 'combo'>): MissionStats {
  return {
    clears: 1, fluffs: r.fluffs, pits: r.pits,
    lean: r.moves * 2 <= level.par * 3 ? 1 : 0,
    best: r.moves <= level.par ? 1 : 0,
    combo: r.combo,
  };
}
