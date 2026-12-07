/**
 * 시아스와이프 하루 미션 표 (틀은 ../missions.ts, SQL 은 _mission_const('swipe')).
 * 판 통계는 swipe-finish 가 다시 돌리며 센다 (verify.ts → VerifiedRun.stats). 점수 · 규칙에는 영향 없음 → SWIPE_RULES 와 상관없다.
 * Deno 규칙: 상대 경로 + .ts 확장자.
 */
import { makeTable } from '../missions.ts';
import type { MoveEvent, SwipeState } from './engine.ts';

/** 판 통계 키: runs 끝낸 판 · total 하루 점수 합 · merges 합치기 · storms 한 번에 3번 이상 합친 밀기 · score 한 판 점수 · tile 만든 가장 큰 숫자 */
export const STAT_KEYS = ['runs', 'total', 'merges', 'storms', 'score', 'tile'] as const;
export type StatKey = (typeof STAT_KEYS)[number];
export type MissionStats = Record<StatKey, number>;

const fmt = (n: number) => n.toLocaleString('ko-KR');

export const MISSIONS = makeTable<StatKey>('swipe', STAT_KEYS, ['score', 'tile'], [
  ['runs2', 0, 'runs', 2],
  ['total1200', 0, 'total', 1200],
  ['merges100', 0, 'merges', 100],
  ['score500', 0, 'score', 500],
  ['runs3', 1, 'runs', 3],
  ['total2000', 1, 'total', 2000],
  ['merges180', 1, 'merges', 180],
  ['tile96', 1, 'tile', 96],
  ['score800', 1, 'score', 800],
  ['storm3', 1, 'storms', 3],
  ['total6000', 2, 'total', 6000],
  ['merges450', 2, 'merges', 450],
  ['tile192', 2, 'tile', 192],
  ['score2500', 2, 'score', 2500],
  ['storm10', 2, 'storms', 10],
], m => {
  const n = m.need;
  switch (m.stat) {
    case 'runs': return `판 ${fmt(n)}번 끝내기`;
    case 'total': return `하루 합계 ${fmt(n)}점`;
    case 'merges': return `정령 ${fmt(n)}번 합치기`;
    case 'storms': return `정령 폭풍 ${fmt(n)}번 (한 번에 3번 합치기)`;
    case 'score': return `한 판 ${fmt(n)}점`;
    case 'tile': return `${fmt(n)} 만들기`;
  }
});

/** 판 통계 (판 중 화면 · 서버 다시 돌리기 모두). over = 끝난 판이면 runs 1 */
export function emptyRunStats(): MissionStats { return { runs: 0, total: 0, merges: 0, storms: 0, score: 0, tile: 0 }; }
/** 밀기 한 번을 판 통계에 더한다 */
export function addMove(s: MissionStats, ev: Pick<MoveEvent, 'merges'>): void {
  s.merges += ev.merges.length;
  if (ev.merges.length >= 3) s.storms++;
}
/** 판 상태에서 오는 값 (점수 · 가장 큰 숫자) */
export function withState(s: MissionStats, st: Pick<SwipeState, 'score' | 'maxTile' | 'over'>): MissionStats {
  return { ...s, score: st.score, total: st.score, tile: st.maxTile, runs: st.over ? 1 : 0 };
}
