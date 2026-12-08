/**
 * 시아핑거 하루 미션 표 (틀은 ../missions.ts, SQL 은 _mission_const('finger')).
 * 판 통계는 finger-finish 가 조작 목록을 다시 돌리며 센다 (verify.ts verifyRun 의 이벤트 → countEvents, 결과 RunResult → missionStats → finger_finish_verified 의 p_stats).
 * 결과 · 규칙에는 영향 없음 → FINGER_RULES 와 상관없다. 화면은 판 중 알림에 같은 countEvents · missionStats 를 쓴다.
 * Deno 규칙: 상대 경로 + .ts 확장자.
 */
import { makeTable } from '../missions.ts';
import type { RunResult, SimEvent } from './sim.ts';

/**
 * 판 통계 키:
 *   runs 3턴 넘게 한 판(또는 깬 판) · clears 깬 스테이지 · stars 깬 스테이지의 별 합 · star3 별 3개로 깬 스테이지 · kills 쓰러뜨린 요괴 ·
 *   combos 우정 콤보 · specials 필살기 · floors 끝없는 탑 한 판에 오른 층 (하루 중 가장 큰 값)
 */
export const STAT_KEYS = ['runs', 'clears', 'stars', 'star3', 'kills', 'combos', 'specials', 'floors'] as const;
export type StatKey = (typeof STAT_KEYS)[number];
export type MissionStats = Record<StatKey, number>;

/** 판 수에 넣는 가장 적은 턴 — 시작하자마자 그만둔 판으로 '판 n번'을 채우지 못하게 */
export const RUN_MIN_TURNS = 3;

const fmt = (n: number) => n.toLocaleString('ko-KR');

// 스테이지 한 판 ≈ 11~15턴 · 요괴 8~9마리 · 우정 콤보 5~20번 · 필살기 3~6번 (자동 조종 기준). 끝없는 탑은 1-5 를 깨면 열린다.
// 쉬움 ≈ 한두 판, 보통 ≈ 몇 판, 어려움 ≈ 잘한 하루
export const MISSIONS = makeTable<StatKey>('finger', STAT_KEYS, ['floors'], [
  ['runs2', 0, 'runs', 2],
  ['clears1', 0, 'clears', 1],
  ['kills10', 0, 'kills', 10],
  ['combos8', 0, 'combos', 8],
  ['specials3', 0, 'specials', 3],
  ['runs4', 1, 'runs', 4],
  ['clears3', 1, 'clears', 3],
  ['stars8', 1, 'stars', 8],
  ['kills30', 1, 'kills', 30],
  ['floors5', 1, 'floors', 5],
  ['clears6', 2, 'clears', 6],
  ['star3x4', 2, 'star3', 4],
  ['kills60', 2, 'kills', 60],
  ['combos60', 2, 'combos', 60],
  ['floors15', 2, 'floors', 15],
], m => {
  const n = m.need;
  switch (m.stat) {
    case 'runs': return `${fmt(n)}판 하기 (3턴 넘게)`;
    case 'clears': return `스테이지 ${fmt(n)}번 깨기`;
    case 'stars': return `별 ${fmt(n)}개 모으기`;
    case 'star3': return `★★★로 ${fmt(n)}번 깨기`;
    case 'kills': return `요괴 ${fmt(n)}마리 쓰러뜨리기`;
    case 'combos': return `우정 콤보 ${fmt(n)}번`;
    case 'specials': return `필살기 ${fmt(n)}번 쓰기`;
    case 'floors': return `끝없는 탑 한 판에 ${fmt(n)}층 오르기`;
  }
});

/** 이벤트로 세는 것 (결과 RunResult 에 없는 것) */
export interface RunCounts { combos: number; specials: number }
export const newCounts = (): RunCounts => ({ combos: 0, specials: 0 });

/** 이벤트를 센다 (서버 다시 돌리기 · 화면이 같은 이벤트를 받는다) */
export function countEvents(c: RunCounts, evs: readonly SimEvent[]): void {
  for (const e of evs) {
    if (e.t === 'combo') c.combos++;
    else if (e.t === 'special') c.specials++;
  }
}

/**
 * 판 하나의 통계 (서버 다시 돌리기 · 판 중 화면이 같은 셈).
 * ended = 판이 끝났나 (runs 는 끝난 판만. 서버에 온 판은 그만두기도 끝난 판), tower = 끝없는 탑 판
 */
export function missionStats(r: Pick<RunResult, 'cleared' | 'stars' | 'turns' | 'kills' | 'floors'>, c: RunCounts, ended: boolean, tower: boolean): MissionStats {
  const clear = r.cleared && !tower;
  const n = (v: unknown) => Math.max(0, Math.floor(Number(v) || 0));
  return {
    runs: ended && (clear || r.turns >= RUN_MIN_TURNS) ? 1 : 0,
    clears: clear ? 1 : 0,
    stars: clear ? n(r.stars) : 0,
    star3: clear && r.stars >= 3 ? 1 : 0,
    kills: n(r.kills),
    combos: n(c.combos),
    specials: n(c.specials),
    floors: tower ? n(r.floors) : 0,
  };
}
