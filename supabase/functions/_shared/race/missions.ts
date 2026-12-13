/**
 * 시아레이스 하루 미션 표 (틀은 ../missions.ts, SQL 은 _mission_const('race')).
 * 판 통계는 race-finish 가 누름 기록으로 그날 트랙을 다시 달리며 센다 (verify.ts replayPresses → counts → missionStats → race_finish_verified 의 p_stats).
 * 서버에 오는 판은 완주한 판뿐이라 runs = 완주. 기록 · 규칙에는 영향 없음 → RACE_RULES 와 상관없다.
 * 화면은 판 중 알림에 같은 countEvent · missionStats 를 쓴다 (src/race/game.ts 의 내 주자 이벤트).
 * Deno 규칙: 상대 경로 + .ts 확장자.
 */
import { makeTable } from '../missions.ts';
import type { SimEvent } from './sim.ts';
import type { Obstacle } from './track.ts';

/**
 * 판 통계 키: runs 완주 · jumps 점프 · slides 슬라이딩 · boosts 밟은 부스트 발판 ·
 * dodged 넘어지지 않고 지나간 방해물(허들 · 바나나 · 통나무 · 낮은 막대 수 − 넘어진 횟수) · clean 한 번도 안 넘어진 완주 ·
 * fast 30초 안에 완주 · rocket 27초 안에 완주 (규칙 1 때는 33 · 30초)
 */
export const STAT_KEYS = ['runs', 'jumps', 'slides', 'boosts', 'dodged', 'clean', 'fast', 'rocket'] as const;
export type StatKey = (typeof STAT_KEYS)[number];
export type MissionStats = Record<StatKey, number>;

/** 빠른 완주 기준 (ms, 이하). 규칙 2 (속도 단계, 2026-12-13)에 맞춰 33 · 30초 → 30 · 27초 (봇 실력표: 보통 28.1 · 잘함 25.3초) */
export const FAST_MS = 30_000;
export const ROCKET_MS = 27_000;

const fmt = (n: number) => n.toLocaleString('ko-KR');

// 한 판 ≈ 25~31초 (규칙 2), 트랙마다 허들 6 · 바나나 4 · 통나무 1 · 낮은 막대 4 · 부스트 3 (점프 ≈ 10번 · 슬라이딩 ≈ 4번).
// 쉬움 ≈ 한두 판, 보통 ≈ 몇 판, 어려움 ≈ 잘 달린 하루
export const MISSIONS = makeTable<StatKey>('race', STAT_KEYS, [], [
  ['runs2', 0, 'runs', 2],
  ['jumps20', 0, 'jumps', 20],
  ['slides8', 0, 'slides', 8],
  ['boosts5', 0, 'boosts', 5],
  ['dodged20', 0, 'dodged', 20],
  ['runs5', 1, 'runs', 5],
  ['jumps60', 1, 'jumps', 60],
  ['boosts15', 1, 'boosts', 15],
  ['clean1', 1, 'clean', 1],
  ['fast2', 1, 'fast', 2],
  ['runs10', 2, 'runs', 10],
  ['slides40', 2, 'slides', 40],
  ['dodged120', 2, 'dodged', 120],
  ['clean3', 2, 'clean', 3],
  ['rocket1', 2, 'rocket', 1],
], m => {
  const n = m.need;
  switch (m.stat) {
    case 'runs': return `${fmt(n)}번 완주하기`;
    case 'jumps': return `점프 ${fmt(n)}번`;
    case 'slides': return `슬라이딩 ${fmt(n)}번`;
    case 'boosts': return `부스트 발판 ${fmt(n)}번 밟기`;
    case 'dodged': return `넘어지지 않고 방해물 ${fmt(n)}개 지나가기`;
    case 'clean': return `한 번도 안 넘어지고 ${fmt(n)}번 완주`;
    case 'fast': return `${FAST_MS / 1000}초 안에 ${fmt(n)}번 완주`;
    case 'rocket': return `${ROCKET_MS / 1000}초 안에 ${fmt(n)}번 완주`;
  }
});

/** 한 판 동안 센 것 (내 주자의 SimEvent) */
export interface RunCounts { jumps: number; slides: number; boosts: number; falls: number }
export const newCounts = (): RunCounts => ({ jumps: 0, slides: 0, boosts: 0, falls: 0 });

/** 생긴 일 하나를 센다 (badges.ts 의 tallyEvent 와 같은 갈래) */
export function countEvent(c: RunCounts, ev: SimEvent): void {
  if (ev === 'jump') c.jumps++;
  else if (ev === 'slide') c.slides++;
  else if (ev === 'boost') c.boosts++;
  else if (ev === 'hurdle' || ev === 'banana' || ev === 'log' || ev === 'bar') c.falls++;
}

/** 넘어질 수 있는 방해물 수 (허들 · 바나나 · 통나무 · 낮은 막대) */
export const hazardsOf = (obs: readonly Obstacle[]): number => obs.filter(o => o.kind === 'hurdle' || o.kind === 'banana' || o.kind === 'log' || o.kind === 'bar').length;

/**
 * 판 하나의 통계 (서버 다시 달리기 · 판 중 화면이 같은 셈).
 * finishMs = 도착 기록 (아직 · 못 했으면 null: runs · clean · fast · rocket 은 0, dodged 는 지나간 만큼 모른다 → 0)
 */
export function missionStats(c: RunCounts, hazards: number, finishMs: number | null): MissionStats {
  const done = finishMs !== null;
  return {
    runs: done ? 1 : 0,
    jumps: c.jumps,
    slides: c.slides,
    boosts: c.boosts,
    dodged: done ? Math.max(0, hazards - c.falls) : 0,
    clean: done && c.falls === 0 ? 1 : 0,
    fast: done && finishMs <= FAST_MS ? 1 : 0,
    rocket: done && finishMs <= ROCKET_MS ? 1 : 0,
  };
}
