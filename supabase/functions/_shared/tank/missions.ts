/**
 * 시아탱크 하루 미션 표 (틀은 ../missions.ts, SQL 은 _mission_const('tank') · _mission_add).
 * 판 통계는 tank-finish 가 다시 돌린 판(Match)에서 그 사람 자리로 만든다 (missionStats). 서버가 확인한 판만 센다:
 *   AI 1:1 (보통 · 어려움, ai_match_finish_verified — 이기거나 진 판, 무승부 · 관리자 판 빼고)
 *   온라인 방 (tank_match_report_verified → 기록된 판에서 같은 결과를 보낸 사람에게 _tank_match_pay 가 더한다)
 * 점수 · 규칙에는 영향 없음 → TANK_RULES 와 상관없다.
 * Deno 규칙: 상대 경로 + .ts 확장자.
 */
import { makeTable } from '../missions.ts';
import type { Match } from './match.ts';

/**
 * 판 통계 키: runs 끝낸 판 · wins 이긴 판 · damage 적에게 준 피해 합 · best 한 판 피해(하루 중 가장 큰 값) ·
 * healthy 내 체력 절반 넘게 남기고 이긴 판
 */
export const STAT_KEYS = ['runs', 'wins', 'damage', 'best', 'healthy'] as const;
export type StatKey = (typeof STAT_KEYS)[number];
export type MissionStats = Record<StatKey, number>;

const fmt = (n: number) => n.toLocaleString('ko-KR');

// 목표 (탱크 체력 ≈ 800~1,100: 1:1 한 판을 이기면 피해 ≈ 상대 체력)
//   쉬움 ≈ 한두 판, 보통 ≈ 몇 판, 어려움 ≈ 많이 한 하루
export const MISSIONS = makeTable<StatKey>('tank', STAT_KEYS, ['best'], [
  ['runs2', 0, 'runs', 2],
  ['wins1', 0, 'wins', 1],
  ['damage1000', 0, 'damage', 1000],
  ['best400', 0, 'best', 400],
  ['runs4', 1, 'runs', 4],
  ['wins3', 1, 'wins', 3],
  ['damage3000', 1, 'damage', 3000],
  ['best600', 1, 'best', 600],
  ['healthy1', 1, 'healthy', 1],
  ['runs8', 2, 'runs', 8],
  ['wins6', 2, 'wins', 6],
  ['damage8000', 2, 'damage', 8000],
  ['best800', 2, 'best', 800],
  ['healthy3', 2, 'healthy', 3],
], m => {
  const n = m.need;
  switch (m.stat) {
    case 'runs': return `대전 ${fmt(n)}판 끝내기`;
    case 'wins': return `대전 ${fmt(n)}번 이기기`;
    case 'damage': return `적에게 피해 ${fmt(n)} 주기`;
    case 'best': return `한 판에 피해 ${fmt(n)} 주기`;
    case 'healthy': return `체력 절반 넘게 남기고 ${fmt(n)}번 이기기`;
  }
});

/** 판 통계: 다시 돌린 판(m) · 내 자리(me) · 이긴 팀(-1 무승부) */
export function missionStats(m: Pick<Match, 'tanks'>, me: number, winner: number): MissionStats {
  const t = m.tanks[me];
  const n = (v: unknown) => Math.max(0, Math.floor(Number(v) || 0));
  if (!t) return { runs: 0, wins: 0, damage: 0, best: 0, healthy: 0 };
  const won = winner === t.team;
  const dmg = n(t.damageDealt);
  return { runs: 1, wins: won ? 1 : 0, damage: dmg, best: dmg, healthy: won && t.alive && t.hp * 2 > t.maxHp ? 1 : 0 };
}
