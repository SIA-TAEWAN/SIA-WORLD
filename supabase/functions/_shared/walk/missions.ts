/**
 * 시아산책 하루 미션 표 (틀은 ../missions.ts, SQL 은 _mission_const('walk')).
 * 판 통계는 walk-finish 가 입력 기록을 다시 돌리며 센다 (verify.ts → VerifiedRun.stats → walk_finish_verified 의 p_stats).
 * 점수 · 규칙에는 영향 없음 → WALK_RULES 와 상관없다. 화면은 판 중 알림에 같은 runStats 를 쓴다.
 * Deno 규칙: 상대 경로 + .ts 확장자.
 */
import { makeTable } from '../missions.ts';
import { RESULT, endlessDistance, type WalkState } from './sim.ts';
import type { World } from './world.ts';

/**
 * 판 통계 키:
 *   runs 10초 넘게 한 판(또는 깬 판) · clears 깬 판 · stars 깬 판의 별 합 · star3 별 3개로 깬 판 · pouches 주운 복주머니(금 포함) ·
 *   jumps 점프 · walked 간 거리 합(m, 모든 판) · far 끝없는 산책 · 오늘의 도전 한 판 거리(m, 하루 중 가장 큰 값)
 */
export const STAT_KEYS = ['runs', 'clears', 'stars', 'star3', 'pouches', 'jumps', 'walked', 'far'] as const;
export type StatKey = (typeof STAT_KEYS)[number];
export type MissionStats = Record<StatKey, number>;

/** 판 수에 넣는 가장 짧은 판 (틱, 10초) — 시작하자마자 그만둔 판으로 '판 n번'을 채우지 못하게 */
export const RUN_MIN_TICKS = 600;

const fmt = (n: number) => n.toLocaleString('ko-KR');

// 한 판(스테이지) ≈ 140~160m · 복주머니 약 12개 · 40초 남짓. 끝없는 산책은 10m 남짓마다 시간 문, 갈수록 어려워진다 (25조각 ≈ 250m).
export const MISSIONS = makeTable<StatKey>('walk', STAT_KEYS, ['far'], [
  ['runs2', 0, 'runs', 2],
  ['clears1', 0, 'clears', 1],
  ['jumps60', 0, 'jumps', 60],
  ['pouches6', 0, 'pouches', 6],
  ['walked300', 0, 'walked', 300],
  ['runs5', 1, 'runs', 5],
  ['stars6', 1, 'stars', 6],
  ['jumps200', 1, 'jumps', 200],
  ['pouches20', 1, 'pouches', 20],
  ['far120', 1, 'far', 120],
  ['clears6', 2, 'clears', 6],
  ['star3x3', 2, 'star3', 3],
  ['jumps500', 2, 'jumps', 500],
  ['walked1500', 2, 'walked', 1500],
  ['far250', 2, 'far', 250],
], m => {
  const n = m.need;
  switch (m.stat) {
    case 'runs': return `산책 ${fmt(n)}번 하기 (10초 넘게)`;
    case 'clears': return `스테이지 ${fmt(n)}번 깨기`;
    case 'stars': return `별 ${fmt(n)}개 모으기`;
    case 'star3': return `★★★로 ${fmt(n)}번 깨기`;
    case 'pouches': return `복주머니 ${fmt(n)}개 줍기`;
    case 'jumps': return `점프 ${fmt(n)}번`;
    case 'walked': return `하루 ${fmt(n)}m 걷기`;
    case 'far': return `한 판 ${fmt(n)}m 걷기 (끝없는 · 오늘의 도전)`;
  }
});

/**
 * 판 하나의 통계 (서버 다시 돌리기 · 판 중 화면이 같은 셈).
 * ended = 판이 끝났나 (runs 는 끝난 판만), jumps = 지금까지 'jump' 이벤트 수, ticks = 지금까지 돈 틱.
 */
export function runStats(w: World, s: WalkState, jumps: number, ticks: number, ended: boolean): MissionStats {
  const clear = s.result === RESULT.clear;
  const m = endlessDistance(w, s);
  return {
    runs: ended && (clear || ticks >= RUN_MIN_TICKS) ? 1 : 0,
    clears: clear ? 1 : 0,
    stars: clear ? s.stars : 0,
    star3: clear && s.stars >= 3 ? 1 : 0,
    pouches: s.pouches + s.gold,
    jumps,
    walked: m,
    far: w.endless ? m : 0,
  };
}
