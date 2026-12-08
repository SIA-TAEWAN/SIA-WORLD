/**
 * 시아대전 하루 미션 표 (틀은 ../missions.ts, SQL 은 _mission_const('war')).
 * 판 통계는 war-finish 가 판 전체를 다시 돌린 결과(혼자 하기 SoloResult · 1:1 DuelResult)로 만든다 (missionStats).
 * 혼자 하기는 war_finish_verified 가 바로, 1:1 은 판이 기록될 때(_war_pvp_record — 진 사람의 결과 · 두 사람이 같은 결과 · 기다린 판) 두 사람 모두에게 더한다.
 * 점수 · 규칙에는 영향 없음 → WAR_RULES 와 상관없다. Deno 규칙: 상대 경로 + .ts 확장자.
 */
import { makeTable } from '../missions.ts';
import type { Difficulty, Side } from './config.ts';
import type { MapState } from './map.ts';

/**
 * 판 통계 키: runs 끝낸 판(항복한 판 빼고) · wins 이긴 판 · strong 보통 · 어려움 AI 나 1:1 에서 이긴 판 ·
 * battles 전투 수 · regions 판이 끝났을 때 내 지역 수(하루 중 가장 큰 값) · turns 지휘한 턴 (항복한 판 빼고)
 */
export const STAT_KEYS = ['runs', 'wins', 'strong', 'battles', 'regions', 'turns'] as const;
export type StatKey = (typeof STAT_KEYS)[number];
export type MissionStats = Record<StatKey, number>;

const fmt = (n: number) => n.toLocaleString('ko-KR');

// 목표 (봇 기준 한 판: 전투 6~8번 · 쉬움 4턴 / 보통 7~8턴 / 어려움 9~10턴, 끝날 때 지역 약 11개 — 처음 7개, 모두 17개)
//   쉬움 ≈ 한 판, 보통 ≈ 두세 판, 어려움 ≈ 잘한 하루
export const MISSIONS = makeTable<StatKey>('war', STAT_KEYS, ['regions'], [
  ['runs1', 0, 'runs', 1],
  ['battles5', 0, 'battles', 5],
  ['regions9', 0, 'regions', 9],
  ['turns6', 0, 'turns', 6],
  ['runs2', 1, 'runs', 2],
  ['wins1', 1, 'wins', 1],
  ['battles12', 1, 'battles', 12],
  ['regions11', 1, 'regions', 11],
  ['turns15', 1, 'turns', 15],
  ['wins3', 2, 'wins', 3],
  ['strong2', 2, 'strong', 2],
  ['battles25', 2, 'battles', 25],
  ['regions13', 2, 'regions', 13],
  ['turns30', 2, 'turns', 30],
], m => {
  const n = m.need;
  switch (m.stat) {
    case 'runs': return `판 ${fmt(n)}번 끝까지 하기`;
    case 'wins': return `${fmt(n)}번 이기기`;
    case 'strong': return `보통 · 어려움 AI 나 1:1 에서 ${fmt(n)}번 이기기`;
    case 'battles': return `전투 ${fmt(n)}번 치르기`;
    case 'regions': return `한 판에서 지역 ${fmt(n)}곳 차지하기`;
    case 'turns': return `${fmt(n)}턴 지휘하기`;
  }
});

/** 다시 돌린 결과의 공통 부분 (SoloResult · DuelResult) */
export interface WarOutcome {
  winner: -1 | Side;
  why: NonNullable<MapState['why']>;
  turns: number;
  regions: [number, number];
  played: number;
  auto: number;
}

/**
 * 한 사람(side)의 판 통계. difficulty = 혼자 하기 난이도, 1:1 은 null (1:1 승리는 strong 으로 센다).
 * 항복해서 진 판은 끝낸 판 · 턴을 세지 않는다 (시작하자마자 항복해서 채우지 못하게). 전투 · 지역은 센다.
 */
export function missionStats(r: WarOutcome, side: Side, difficulty: Difficulty | null): MissionStats {
  const n = (v: unknown) => Math.max(0, Math.floor(Number(v) || 0));
  const won = r.winner === side;
  const quit = r.why === 'resign' && !won;
  return {
    runs: quit ? 0 : 1,
    wins: won ? 1 : 0,
    strong: won && difficulty !== 'easy' ? 1 : 0,
    battles: n(r.played) + n(r.auto),
    regions: n(r.regions?.[side]),
    turns: quit ? 0 : n(r.turns),
  };
}
