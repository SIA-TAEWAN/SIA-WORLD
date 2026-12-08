/**
 * 시아배구 하루 미션 표 (틀은 ../missions.ts, SQL 은 _mission_const('volleyball')).
 * 판 통계는 서버가 정한 경기 결과로만 만든다 (matchStats):
 *   - AI 대전: volleyball-finish 가 내 조작 기록을 다시 돌린 점수 (decideAi) → ai_match_finish_verified(p_stats). 도중에 나간 판 · 하루 한도를 넘은 판은 세지 않는다
 *   - 온라인 대전: _volleyball_finish 가 기록하는 점수 (두 몫을 다시 돌린 경기 · 상대가 나가 AI 와 마무리한 경기의 남은 사람). 나간 사람은 세지 않는다
 * 점수 · 규칙에는 영향 없음 → VOLLEY_RULES 와 상관없다.
 * Deno 규칙: 상대 경로 + .ts 확장자.
 */
import { makeTable, type MissionView } from '../missions.ts';

/** matches 끝까지 한 경기 · wins 이긴 경기 · points 내가 낸 점수 · sweeps 한 점도 안 주고(3:0) 이긴 경기 */
export const STAT_KEYS = ['matches', 'wins', 'points', 'sweeps'] as const;
export type StatKey = (typeof STAT_KEYS)[number];
export type MissionStats = Record<StatKey, number>;

const fmt = (n: number) => n.toLocaleString('ko-KR');

// 목표: 한 경기 ≈ 2~3분, 3점 선승 (AI 대전 하루 30판까지 기록)
//   쉬움 ≈ 한두 경기, 보통 ≈ 서너 경기, 어려움 ≈ 잘한 하루
export const MISSIONS = makeTable<StatKey>('volleyball', STAT_KEYS, [], [
  ['matches2', 0, 'matches', 2],
  ['wins1', 0, 'wins', 1],
  ['points4', 0, 'points', 4],
  ['matches4', 1, 'matches', 4],
  ['wins2', 1, 'wins', 2],
  ['points10', 1, 'points', 10],
  ['sweeps1', 1, 'sweeps', 1],
  ['matches8', 2, 'matches', 8],
  ['wins5', 2, 'wins', 5],
  ['points24', 2, 'points', 24],
  ['sweeps3', 2, 'sweeps', 3],
], m => {
  const n = m.need;
  switch (m.stat) {
    case 'matches': return `경기 ${fmt(n)}판 끝까지 하기`;
    case 'wins': return `${fmt(n)}번 이기기`;
    case 'points': return `점수 ${fmt(n)}점 내기`;
    case 'sweeps': return `3:0 완승 ${fmt(n)}번`;
  }
});

/** 끝까지 한 경기 하나의 통계 (서버 · 테스트 모드 · 판 중 알림 모두 이 셈). my · opp = 내 점수 · 상대 점수 */
export function matchStats(my: number, opp: number, won: boolean): MissionStats {
  const n = (v: unknown) => Math.max(0, Math.min(3, Math.floor(Number(v) || 0)));
  return { matches: 1, wins: won ? 1 : 0, points: n(my), sweeps: won && n(opp) === 0 ? 1 : 0 };
}

/** 화면: 경기 전 값(base)과 기록 뒤 다시 읽은 값(now)으로 이번 경기로 깬 미션 · 받은 코인을 채운다 (같은 날일 때만. 온라인 결과 함수는 미션을 돌려주지 않는다) */
export function diffMissions(base: MissionView | null, now: MissionView): MissionView {
  if (!base || base.day !== now.day) return { ...now, gained: 0, newly: [] };
  const was = new Set(base.list.filter((m) => m.done).map((m) => m.id));
  return { ...now, gained: Math.max(0, now.coins - base.coins), newly: now.list.filter((m) => m.done && !was.has(m.id)).map((m) => m.id) };
}

