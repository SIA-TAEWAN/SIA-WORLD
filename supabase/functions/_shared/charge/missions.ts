/**
 * 시아돌격대 하루 미션 표 (틀은 ../missions.ts, SQL 은 _mission_const('charge')).
 * 판 통계는 charge-finish 가 입력 기록을 다시 돌린 판 상태에서 만든다 (verifyWhole → stats → charge_finish_verified 의 p_stats).
 * 결과 · 규칙에는 영향 없음 → CHARGE_RULES 와 상관없다. 화면은 판 중 알림에 같은 missionStats 를 쓴다.
 * Deno 규칙: 상대 경로 + .ts 확장자.
 */
import { makeTable } from '../missions.ts';
import { metersOf, starsFor, type RunState } from './sim.ts';

/**
 * 판 통계 키:
 *   runs 20초 넘게 한 판(또는 깬 판) · clears 깬 스테이지 · stars 깬 스테이지의 별 합 · star3 별 3개로 깬 스테이지 · kills 쓰러뜨린 요괴 ·
 *   peak 한 판에서 가장 많았던 대원 (하루 중 가장 큰 값) · far 끝없는 길 · 오늘의 길 한 판 거리(m, 하루 중 가장 큰 값)
 */
export const STAT_KEYS = ['runs', 'clears', 'stars', 'star3', 'kills', 'peak', 'far'] as const;
export type StatKey = (typeof STAT_KEYS)[number];
export type MissionStats = Record<StatKey, number>;

/** 판 수에 넣는 가장 짧은 판 (틱, 20초 = 해피코인 기준 coin_min_time) — 시작하자마자 그만둔 판으로 '판 n번'을 채우지 못하게 */
export const RUN_MIN_TICKS = 1200;

const fmt = (n: number) => n.toLocaleString('ko-KR');

// 스테이지 한 판 ≈ 1분 · 요괴 70~250 · 대원 최대 150~800, 끝없는 길 봇 ≈ 9분 2,200m.
// 쉬움 ≈ 한두 판, 보통 ≈ 몇 판, 어려움 ≈ 잘한 하루
export const MISSIONS = makeTable<StatKey>('charge', STAT_KEYS, ['peak', 'far'], [
  ['runs2', 0, 'runs', 2],
  ['clears1', 0, 'clears', 1],
  ['stars3', 0, 'stars', 3],
  ['kills150', 0, 'kills', 150],
  ['peak300', 0, 'peak', 300],
  ['runs5', 1, 'runs', 5],
  ['clears4', 1, 'clears', 4],
  ['stars9', 1, 'stars', 9],
  ['kills600', 1, 'kills', 600],
  ['far500', 1, 'far', 500],
  ['clears8', 2, 'clears', 8],
  ['star3x5', 2, 'star3', 5],
  ['kills2000', 2, 'kills', 2000],
  ['peak1000', 2, 'peak', 1000],
  ['far1500', 2, 'far', 1500],
], m => {
  const n = m.need;
  switch (m.stat) {
    case 'runs': return `${fmt(n)}판 달리기 (20초 넘게)`;
    case 'clears': return `스테이지 ${fmt(n)}번 깨기`;
    case 'stars': return `별 ${fmt(n)}개 모으기`;
    case 'star3': return `★★★로 ${fmt(n)}번 깨기`;
    case 'kills': return `요괴 ${fmt(n)}마리 쓰러뜨리기`;
    case 'peak': return `한 판에 대원 ${fmt(n)}명 모으기`;
    case 'far': return `한 판 ${fmt(n)}m 달리기 (끝없는 길 · 오늘의 길)`;
  }
});

/**
 * 판 하나의 통계 (서버 다시 돌리기 · 판 중 화면이 같은 셈).
 * ticks = 지금까지 돈 틱, ended = 판이 끝났나 (runs 는 끝난 판만. 그만두기도 끝난 판)
 */
export function missionStats(s: RunState, ticks: number, ended: boolean): MissionStats {
  const clear = s.phase === 'clear' && !s.endless;
  const n = (v: number) => Math.max(0, Math.floor(v));
  return {
    runs: ended && (clear || ticks >= RUN_MIN_TICKS) ? 1 : 0,
    clears: clear ? 1 : 0,
    stars: clear ? starsFor(s) : 0,
    star3: clear && starsFor(s) >= 3 ? 1 : 0,
    kills: n(s.kills),
    peak: n(s.peak),
    far: s.endless ? n(metersOf(s)) : 0,
  };
}
