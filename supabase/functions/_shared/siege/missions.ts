/**
 * 시아공성전 하루 미션 표 (틀은 ../missions.ts, SQL 은 _mission_const('siege')).
 * 판 통계는 siege-finish 가 다시 돌린 결과(ReplayOutput)에서 만든다 (missionStats) — 기기가 보낸 값은 쓰지 않는다.
 *   혼자하기: 그 판의 나(0편). 1:1: 처음 기록되는 보고에서 양쪽(0편 = 방장, 1편 = 손님) 통계를 같이 넘긴다.
 *   AI 연습은 서버에 보내지 않으므로 세지 않는다. 시작하자마자(30초 안) 누가 그만둔 · 끊긴 판은 양쪽 모두 0 (혼자하기는 SQL 의 quick 과 같은 기준).
 * 점수 · 규칙에는 영향 없음 → SIEGE_RULES 와 상관없다.
 * Deno 규칙: 상대 경로 + .ts 확장자.
 */
import { makeTable } from '../missions.ts';
import type { SiegeResult } from './sim.ts';

/**
 * 판 통계 키: runs 끝낸 판 · wins 이긴 판 · stars 혼자하기 별 · kills 쓰러뜨린 적 · summons 소환 · castle 적 성에 준 피해 ·
 * bosses 혼자하기 보스 처치
 */
export const STAT_KEYS = ['runs', 'wins', 'stars', 'kills', 'summons', 'castle', 'bosses'] as const;
export type StatKey = (typeof STAT_KEYS)[number];
export type MissionStats = Record<StatKey, number>;

const fmt = (n: number) => n.toLocaleString('ko-KR');

// 목표 (봇 기준 한 판 ≈ 2~4분 · 처치 20~45 · 소환 15~40 · 이긴 판의 성 피해 ≈ 1,900~2,500)
//   쉬움 ≈ 한두 판, 보통 ≈ 몇 판, 어려움 ≈ 잘한 하루
export const MISSIONS = makeTable<StatKey>('siege', STAT_KEYS, [], [
  ['runs2', 0, 'runs', 2],
  ['wins1', 0, 'wins', 1],
  ['kills40', 0, 'kills', 40],
  ['summons30', 0, 'summons', 30],
  ['castle1500', 0, 'castle', 1500],
  ['runs5', 1, 'runs', 5],
  ['wins3', 1, 'wins', 3],
  ['stars6', 1, 'stars', 6],
  ['kills150', 1, 'kills', 150],
  ['bosses1', 1, 'bosses', 1],
  ['wins6', 2, 'wins', 6],
  ['stars15', 2, 'stars', 15],
  ['kills400', 2, 'kills', 400],
  ['castle12000', 2, 'castle', 12_000],
  ['bosses3', 2, 'bosses', 3],
], m => {
  const n = fmt(m.need);
  switch (m.stat) {
    case 'runs': return `판 ${n}번 끝내기`;
    case 'wins': return `${n}번 이기기`;
    case 'stars': return `혼자하기 별 ${n}개 얻기`;
    case 'kills': return `적 ${n}마리 쓰러뜨리기`;
    case 'summons': return `영웅 ${n}번 소환하기`;
    case 'castle': return `적 성에 피해 ${n} 주기`;
    case 'bosses': return `보스 ${n}마리 물리치기`;
  }
});

/** 판 통계 (서버는 siege-finish 가 다시 돌린 결과로). side = 그 사람의 편, 30초 안에 누가 그만둔 판은 모두 0 */
export function missionStats(r: Pick<SiegeResult, 'winner' | 'ticks' | 'stars' | 'heroes' | 'bossKilled' | 'quitBy'>, side: 0 | 1, mode: 'solo' | 'pvp'): MissionStats {
  const zero: MissionStats = { runs: 0, wins: 0, stars: 0, kills: 0, summons: 0, castle: 0, bosses: 0 };
  const n = (v: unknown) => Math.max(0, Math.floor(Number(v) || 0));
  if (r.quitBy != null && n(r.ticks) < 600) return zero;
  const mine = (r.heroes?.[side] ?? {}) as SiegeResult['heroes'][0];
  let kills = 0, summons = 0, castle = 0;
  for (const s of Object.values(mine)) { kills += n(s?.kills); summons += n(s?.summons); castle += n(s?.dmgCastle); }
  const won = r.winner === side;
  return {
    runs: 1,
    wins: won ? 1 : 0,
    stars: mode === 'solo' && won ? n(r.stars) : 0,
    kills, summons, castle,
    bosses: mode === 'solo' && r.bossKilled ? 1 : 0,
  };
}
