/**
 * 시아디펜스 하루 미션 표 (틀은 ../missions.ts, SQL 은 _mission_const('defense')).
 * 디펜스는 다시 돌리는 Edge Function 이 없다: defense_finish(SQL) 가 이미 검사 · 계산하는 값으로만 센다
 * (20261208070832_defense_missions.sql — counted 판 = 상한 안 · 20초 넘게, 스테이지 · 오늘의 고개 · 끝없는 모드 모두).
 * 별은 서버가 남은 생명으로 정한 값이다 (★ 클리어 · ★★ 생명 10 이상 · ★★★ 생명을 하나도 잃지 않음).
 * 이 파일은 그 셈의 표 · 글 · 판 통계(runStats)를 화면 · 테스트 모드 · 테스트가 같이 쓰게 둔다.
 * Deno 규칙: 상대 경로 + .ts 확장자.
 */
import { makeTable } from '../missions.ts';

/** runs 센 판 · clears 클리어 · stars 얻은 별 · star3 별 3개 판 · kills 처치 · time 판 시간 합(초) */
export const STAT_KEYS = ['runs', 'clears', 'stars', 'star3', 'kills', 'time'] as const;
export type StatKey = (typeof STAT_KEYS)[number];
export type MissionStats = Record<StatKey, number>;

const fmt = (n: number) => n.toLocaleString('ko-KR');

// 목표 (스테이지 하나 ≈ 3분 · 요괴 100~130): 쉬움 ≈ 한두 판, 보통 ≈ 서너 판, 어려움 ≈ 잘한 하루
export const MISSIONS = makeTable<StatKey>('defense', STAT_KEYS, [], [
  ['runs2', 0, 'runs', 2],
  ['clears1', 0, 'clears', 1],
  ['stars3', 0, 'stars', 3],
  ['kills120', 0, 'kills', 120],
  ['time360', 0, 'time', 360],
  ['runs4', 1, 'runs', 4],
  ['clears3', 1, 'clears', 3],
  ['stars7', 1, 'stars', 7],
  ['star3x1', 1, 'star3', 1],
  ['kills350', 1, 'kills', 350],
  ['clears6', 2, 'clears', 6],
  ['stars15', 2, 'stars', 15],
  ['star3x4', 2, 'star3', 4],
  ['kills900', 2, 'kills', 900],
  ['time1500', 2, 'time', 1500],
], m => {
  const n = m.need;
  switch (m.stat) {
    case 'runs': return `${fmt(n)}판 하기`;
    case 'clears': return `스테이지 ${fmt(n)}번 클리어`;
    case 'stars': return `별 ${fmt(n)}개 얻기`;
    case 'star3': return `생명을 하나도 잃지 않고 ${fmt(n)}번 클리어`;
    case 'kills': return `요괴 ${fmt(n)}마리 처치`;
    case 'time': return `모두 합쳐 ${fmt(Math.floor(n / 60))}분 지키기`;
  }
}, { reward: 5, bonus: 10 });   // 서버가 판을 다시 돌리지 않는 게임: 보상 절반 (SQL _mission_pay)

/** 서버 별 (defense_finish 와 같다): 클리어 못 하면 0, 생명을 하나도 안 잃으면 3, 10 이상이면 2, 아니면 1 */
export function serverStars(cleared: boolean, lives: number, startLives: number, star2Lives = 10): number {
  if (!cleared) return 0;
  if (lives >= startLives) return 3;
  return lives >= star2Lives ? 2 : 1;
}

/** 판 하나의 통계 (defense_finish 의 셈과 같다. 화면은 판 중 알림 · 테스트 모드에 쓴다). stars = serverStars(...) */
export function runStats(r: { time: number; kills: number; cleared: boolean; stars: number }): MissionStats {
  const n = (v: unknown) => Math.max(0, Math.floor(Number(v) || 0));
  const st = r.cleared ? Math.min(3, n(r.stars)) : 0;
  return { runs: 1, clears: r.cleared ? 1 : 0, stars: st, star3: st === 3 ? 1 : 0, kills: n(r.kills), time: n(r.time) };
}
