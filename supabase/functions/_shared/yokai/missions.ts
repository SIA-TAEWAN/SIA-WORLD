/**
 * 시아요괴행 하루 미션 표 (틀은 ../missions.ts, SQL 은 _mission_const('yokai')).
 * 판 통계는 yokai-finish 가 입력 기록을 처음부터 다시 돌린 결과(verify.ts VerifiedRun)로 만든다 (missionStats → yokai_finish_verified 의 p_stats).
 * 점수 · 규칙에는 영향 없음 → YOKAI_RULES 와 상관없다. 화면은 판 중 알림에 liveStats 를 쓴다.
 * Deno 규칙: 상대 경로 + .ts 확장자.
 */
import { makeTable } from '../missions.ts';
import type { VerifiedRun } from './verify.ts';

/**
 * 판 통계 키:
 *   runs 10초 넘게 한 판(또는 깬 판) · clears 깬 맵 · kills 물리친 요괴 · treasure 주운 보물 · bosses 쓰러뜨린 보스 ·
 *   nodeath 한 번도 안 쓰러지고 깬 판 · time 논 시간(초) · score 깬 판 점수(하루 중 가장 큰 값)
 */
export const STAT_KEYS = ['runs', 'clears', 'kills', 'treasure', 'bosses', 'nodeath', 'time', 'score'] as const;
export type StatKey = (typeof STAT_KEYS)[number];
export type MissionStats = Record<StatKey, number>;

/** 판 수에 넣는 가장 짧은 판 (틱, 10초) — 시작하자마자 그만둔 판으로 '판 n번'을 채우지 못하게 */
export const RUN_MIN_TICKS = 600;

const fmt = (n: number) => n.toLocaleString('ko-KR');

// 봇 기준: 맵 1 을 깨는 데 70초 남짓 · 요괴 13~20마리 · 점수 약 15,000 (뒤 맵일수록 길고 요괴가 많다)
export const MISSIONS = makeTable<StatKey>('yokai', STAT_KEYS, ['score'], [
  ['runs2', 0, 'runs', 2],
  ['clears1', 0, 'clears', 1],
  ['kills15', 0, 'kills', 15],
  ['treasure3', 0, 'treasure', 3],
  ['time180', 0, 'time', 180],
  ['runs5', 1, 'runs', 5],
  ['clears2', 1, 'clears', 2],
  ['kills50', 1, 'kills', 50],
  ['bosses2', 1, 'bosses', 2],
  ['score15k', 1, 'score', 15_000],
  ['clears4', 2, 'clears', 4],
  ['kills150', 2, 'kills', 150],
  ['bosses4', 2, 'bosses', 4],
  ['nodeath1', 2, 'nodeath', 1],
  ['score25k', 2, 'score', 25_000],
], m => {
  const n = m.need;
  switch (m.stat) {
    case 'runs': return `${fmt(n)}판 하기 (10초 넘게)`;
    case 'clears': return `맵 ${fmt(n)}번 깨기`;
    case 'kills': return `요괴 ${fmt(n)}마리 물리치기`;
    case 'treasure': return `보물 ${fmt(n)}개 줍기`;
    case 'bosses': return `보스 ${fmt(n)}마리 쓰러뜨리기`;
    case 'nodeath': return `안 쓰러지고 ${fmt(n)}번 깨기`;
    case 'time': return `${fmt(Math.floor(n / 60))}분 모험하기`;
    case 'score': return `한 판 ${fmt(n)}점으로 깨기`;
  }
});

/** 판 하나의 통계 (서버는 다시 돌린 VerifiedRun 으로) */
export function missionStats(v: Pick<VerifiedRun, 'result' | 'ticks' | 'deaths' | 'kills' | 'treasure' | 'score' | 'codex'>): MissionStats {
  const n = (x: unknown) => Math.max(0, Math.floor(Number(x) || 0));
  const clear = v.result === 'clear';
  return {
    runs: clear || n(v.ticks) >= RUN_MIN_TICKS ? 1 : 0,
    clears: clear ? 1 : 0,
    kills: n(v.kills),
    treasure: n(v.treasure),
    bosses: Array.isArray(v.codex?.boss) ? v.codex.boss.length : 0,
    nodeath: clear && n(v.deaths) === 0 ? 1 : 0,
    time: Math.floor(n(v.ticks) / 60),
    score: clear ? n(v.score) : 0,
  };
}

/** 판 중 알림용 (판이 끝나야 정해지는 runs · clears · nodeath · score 는 0) */
export function liveStats(s: { kills: number; treasure: number; beat: number }, ticks: number): Partial<MissionStats> {
  let b = s.beat >>> 0, bosses = 0;
  while (b) { bosses += b & 1; b >>>= 1; }
  return { kills: s.kills, treasure: s.treasure, bosses, time: Math.floor(ticks / 60) };
}
