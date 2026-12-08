/**
 * 시아의탑 하루 미션 표 (틀은 ../missions.ts, SQL 은 _mission_const('tower')).
 * 판 통계는 tower-finish 가 한 층 기록을 다시 돌린 결과(replay.ts verifyRun → Verified)로 만든다 (floorStats).
 * 층이 끝난 기록(clear · dead)만 센다 — save(층 안 저장)는 같은 층을 처음부터 다시 돌린 것이라 세면 두 번 센다.
 * Deno 규칙: 상대 경로 + .ts 확장자.
 */
import { makeTable } from '../missions.ts';
import type { RunEnd, Verified } from './replay.ts';

/**
 * floors 깬 층 · kills 쓰러뜨린 요괴 · bosses 쓰러뜨린 보스 · chests 연 상자 · skills 쓴 구슬 스킬(기본 · 각성) ·
 * flawless 한 대도 안 맞고 깬 층
 */
export const STAT_KEYS = ['floors', 'kills', 'bosses', 'chests', 'skills', 'flawless'] as const;
export type StatKey = (typeof STAT_KEYS)[number];
export type MissionStats = Record<StatKey, number>;

const fmt = (n: number) => n.toLocaleString('ko-KR');

// 쉬움 ≈ 층 두셋 · 보통 ≈ 대여섯 층 · 어려움 ≈ 보스 층을 넘는 하루 (보스는 10층마다)
export const MISSIONS = makeTable<StatKey>('tower', STAT_KEYS, [], [
  ['floors2', 0, 'floors', 2],
  ['kills30', 0, 'kills', 30],
  ['chests2', 0, 'chests', 2],
  ['skills10', 0, 'skills', 10],
  ['floors5', 1, 'floors', 5],
  ['kills100', 1, 'kills', 100],
  ['chests5', 1, 'chests', 5],
  ['skills40', 1, 'skills', 40],
  ['flawless1', 1, 'flawless', 1],
  ['floors12', 2, 'floors', 12],
  ['kills250', 2, 'kills', 250],
  ['chests12', 2, 'chests', 12],
  ['flawless3', 2, 'flawless', 3],
  ['bosses1', 2, 'bosses', 1],
], m => {
  const n = m.need;
  switch (m.stat) {
    case 'floors': return `${fmt(n)}개 층 깨기`;
    case 'kills': return `요괴 ${fmt(n)}마리 쓰러뜨리기`;
    case 'bosses': return `보스 ${fmt(n)}번 쓰러뜨리기`;
    case 'chests': return `상자 ${fmt(n)}개 열기`;
    case 'skills': return `구슬 스킬 ${fmt(n)}번 쓰기`;
    case 'flawless': return `한 대도 안 맞고 ${fmt(n)}개 층 깨기`;
  }
});

/** 다시 돌린 한 층의 미션 통계 (tower-finish · 테스트 모드 같은 셈). save 는 null (세지 않는다) */
export function floorStats(v: Pick<Verified, 's' | 'seen'>, end: RunEnd): MissionStats | null {
  if (end === 'save') return null;
  const clear = end === 'clear';
  return {
    floors: clear ? 1 : 0,
    kills: v.s.stats.kills,
    bosses: v.seen.boss,
    chests: v.seen.chest,
    skills: Object.values(v.s.stats.skills).reduce((a, b) => a + b, 0),
    flawless: clear && v.seen.hurt === 0 ? 1 : 0,
  };
}

/** 판 중 알림용: 지금까지의 통계 (기기 — 판이 끝나야 늘어나는 floors · flawless 는 0) */
export function liveStats(s: Verified['s'], seen: Verified['seen']): Partial<MissionStats> {
  return { kills: s.stats.kills, bosses: seen.boss, chests: seen.chest, skills: Object.values(s.stats.skills).reduce((a, b) => a + b, 0) };
}
