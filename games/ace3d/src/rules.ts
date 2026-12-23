/**
 * 기록에 쓰는 규칙: 임무마다 제한 시간 · 격추 점수 범위, 점수 셈.
 * 서버(*_ace3d.sql 의 _ace3d_missions · _ace3d_score)가 같은 셈으로 점수를 매긴다 — tests/rules.test.ts 가 두 쪽이 같은지 본다.
 */
export interface Mission {
  n: string;
  /** 제한 시간 (초) */
  limit: number;
  /** 가장 많이 격추할 수 있는 수 */
  kills: number;
  /** 격추 점수의 합: 이긴 판의 최소 · 최대 */
  baseMin: number;
  baseMax: number;
  /** 이기려면 격추해야 하는 수 */
  winKills: number;
  /** 한 대의 가장 높은 점수 */
  top: number;
}
export const MISSION: Mission[] = [
  { n: '첫 출격', limit: 300, kills: 9, baseMin: 4500, baseMax: 4500, winKills: 9, top: 500 },
  { n: '도시 상공', limit: 240, kills: 7, baseMin: 4800, baseMax: 6300, winKills: 4, top: 1200 },
  { n: '함대 사냥', limit: 300, kills: 7, baseMin: 4000, baseMax: 5500, winKills: 4, top: 1000 },
  { n: '이중 요격', limit: 330, kills: 9, baseMin: 5600, baseMax: 6600, winKills: 7, top: 1200 },
  { n: '폭풍의 함대', limit: 420, kills: 10, baseMin: 8000, baseMax: 8000, winKills: 10, top: 1000 },
  { n: '검은 바람', limit: 360, kills: 7, baseMin: 5000, baseMax: 6000, winKills: 5, top: 3000 },
];
/** 난이도(쉬움 · 보통 · 어려움)별 점수 배수 */
export const MUL = [0.7, 1, 1.4];

export interface Result {
  won: boolean;
  /** 판에 쓴 시간 (초, 멈춘 시간 빼고) */
  time: number;
  kills: number;
  base: number;
  hp: number;
}
/** 점수: (격추 점수 + 남은 시간 × 15 + 기체 × 20) × 난이도. 진 판은 0 */
export function scoreOf(mission: number, diff: number, r: Result): number {
  if (!r.won) return 0;
  const tenths = [7, 10, 14][diff];
  return Math.floor(((r.base + (MISSION[mission].limit - r.time) * 15 + r.hp * 20) * tenths) / 10);
}
/** 등급: 그 난이도에서 잘한 판에 가까울수록 S */
export function rankOf(mission: number, diff: number, score: number): 'S' | 'A' | 'B' | 'C' {
  const m = MISSION[mission];
  const k = score / ((m.baseMax + (m.limit - 80) * 15 + 2000) * MUL[diff]);
  return k > 0.93 ? 'S' : k > 0.82 ? 'A' : k > 0.65 ? 'B' : 'C';
}
