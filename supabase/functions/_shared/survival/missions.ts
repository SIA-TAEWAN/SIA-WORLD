/**
 * 시아서바이벌 하루 미션 표 (틀은 ../missions.ts, SQL 은 _mission_const('survival')).
 * 서바이벌은 다시 돌리는 Edge Function 이 없다: survival_finish(SQL) 가 이미 검사하는 값으로만 센다
 * (20261208070813_survival_missions.sql — 상한 안 · 처치 수 하한 이상 · 20초 넘게 버틴 판, 모든 모드).
 * 이 파일은 그 셈의 표 · 글 · 판 통계(runStats)를 화면 · 테스트 모드 · 테스트가 같이 쓰게 둔다.
 * Deno 규칙: 상대 경로 + .ts 확장자.
 */
import { makeTable } from '../missions.ts';

/**
 * runs 센 판 · clears 클리어(최종 보스 처치) · kills 처치 · bosses 보스 처치 · cakes 떡 · time 생존 시간 합(초) ·
 * long 한 판 생존 시간(초, 하루 중 가장 긴 판)
 */
export const STAT_KEYS = ['runs', 'clears', 'kills', 'bosses', 'cakes', 'time', 'long'] as const;
export type StatKey = (typeof STAT_KEYS)[number];
export type MissionStats = Record<StatKey, number>;

const fmt = (n: number) => n.toLocaleString('ko-KR');
const mmss = (sec: number) => (sec % 60 ? `${Math.floor(sec / 60)}분 ${sec % 60}초` : `${sec / 60}분`);

// 목표 (4분 판 하나 ≈ 처치 700~1,500 · 보스 1~3 · 떡 2~5): 쉬움 ≈ 한두 판, 보통 ≈ 서너 판, 어려움 ≈ 잘한 하루
export const MISSIONS = makeTable<StatKey>('survival', STAT_KEYS, ['long'], [
  ['runs2', 0, 'runs', 2],
  ['kills300', 0, 'kills', 300],
  ['time300', 0, 'time', 300],
  ['cakes3', 0, 'cakes', 3],
  ['long120', 0, 'long', 120],
  ['runs4', 1, 'runs', 4],
  ['kills1000', 1, 'kills', 1000],
  ['bosses2', 1, 'bosses', 2],
  ['clears1', 1, 'clears', 1],
  ['long240', 1, 'long', 240],
  ['kills3000', 2, 'kills', 3000],
  ['bosses5', 2, 'bosses', 5],
  ['clears3', 2, 'clears', 3],
  ['time1200', 2, 'time', 1200],
  ['cakes12', 2, 'cakes', 12],
], m => {
  const n = m.need;
  switch (m.stat) {
    case 'runs': return `${fmt(n)}판 하기`;
    case 'clears': return `최종 보스 잡고 ${fmt(n)}번 클리어`;
    case 'kills': return `요괴 ${fmt(n)}마리 처치`;
    case 'bosses': return `보스 ${fmt(n)}마리 처치`;
    case 'cakes': return `떡 ${fmt(n)}개 먹기`;
    case 'time': return `모두 합쳐 ${mmss(n)} 버티기`;
    case 'long': return `한 판에서 ${mmss(n)} 버티기`;
  }
}, { reward: 5, bonus: 10 });   // 서버가 판을 다시 돌리지 않는 게임: 보상 절반 (SQL _mission_pay)

/** 판 하나의 통계 (survival_finish 의 셈과 같다. 화면은 판 중 알림 · 테스트 모드에 쓴다) */
export function runStats(r: { time: number; kills: number; bossKills: number; cakes: number; cleared: boolean }): MissionStats {
  const n = (v: unknown) => Math.max(0, Math.floor(Number(v) || 0));
  const t = n(r.time);
  return { runs: 1, clears: r.cleared ? 1 : 0, kills: n(r.kills), bosses: n(r.bossKills), cakes: n(r.cakes), time: t, long: t };
}
