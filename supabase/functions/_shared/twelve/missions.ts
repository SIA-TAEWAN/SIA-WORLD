/**
 * 시아열두길 하루 미션 표 (틀은 ../missions.ts, SQL 은 _mission_const('twelve')).
 * 판 통계는 twelve-action 이 판 결과를 정할 때 센다 (action.ts): 맵 판 끝(finish) = 입력을 다시 돌린 전투(reportOf) + 별,
 * 탑 층(tower_floor) = 그 층을 다시 돌린 전투, 탑 끝(tower_end) = 마지막 층을 다시 돌린 전투(요괴만). 184 전에 시작한
 * 판(기기가 보고한 숫자를 받는 판)은 세지 않는다. 같은 저장(twelve_commit)에서 _mission_add('twelve') 한다.
 * Deno 규칙: 상대 경로 + .ts 확장자.
 */
import { makeTable } from '../missions.ts';
import { starCount } from './stars.ts';

/**
 * runs 끝낸 맵 판 · clears 깬 맵 · kills 쓰러뜨린 요괴 · elites 정예 · bosses 보스 · stars 깬 맵에서 딴 별 · floors 끝없는 탑에서 깬 층
 */
export const STAT_KEYS = ['runs', 'clears', 'kills', 'elites', 'bosses', 'stars', 'floors'] as const;
export type StatKey = (typeof STAT_KEYS)[number];
export type MissionStats = Record<StatKey, number>;

const fmt = (n: number) => n.toLocaleString('ko-KR');

// 쉬움 ≈ 맵 한두 판 · 보통 ≈ 맵 너덧 판 또는 탑 몇 층 · 어려움 ≈ 오래 논 하루
export const MISSIONS = makeTable<StatKey>('twelve', STAT_KEYS, [], [
  ['runs2', 0, 'runs', 2],
  ['clears1', 0, 'clears', 1],
  ['kills50', 0, 'kills', 50],
  ['elites2', 0, 'elites', 2],
  ['floors2', 0, 'floors', 2],
  ['clears4', 1, 'clears', 4],
  ['kills150', 1, 'kills', 150],
  ['elites6', 1, 'elites', 6],
  ['stars6', 1, 'stars', 6],
  ['floors5', 1, 'floors', 5],
  ['clears10', 2, 'clears', 10],
  ['kills400', 2, 'kills', 400],
  ['bosses2', 2, 'bosses', 2],
  ['stars15', 2, 'stars', 15],
  ['floors12', 2, 'floors', 12],
], m => {
  const n = m.need;
  switch (m.stat) {
    case 'runs': return `맵 ${fmt(n)}판 끝내기`;
    case 'clears': return `맵 ${fmt(n)}개 깨기`;
    case 'kills': return `요괴 ${fmt(n)}마리 쓰러뜨리기`;
    case 'elites': return `정예 요괴 ${fmt(n)}마리 쓰러뜨리기`;
    case 'bosses': return `보스 ${fmt(n)}번 쓰러뜨리기`;
    case 'stars': return `맵을 깨며 별 ${fmt(n)}개 따기`;
    case 'floors': return `끝없는 탑 ${fmt(n)}층 깨기`;
  }
});

const sum = (o: Partial<Record<string, number>>) => Object.values(o).reduce<number>((a, b) => a + Math.max(0, Math.floor(Number(b) || 0)), 0);

/** 맵 판 하나 (끝난 판 — 쓰러졌거나 그만둔 판도 판 · 요괴는 센다). stars = 이번 판의 별 비트 (applyReport 결과) */
export function mapRunStats(r: { cleared: boolean; kills: Partial<Record<string, number>>; elites: number; boss: boolean }, stars: number): MissionStats {
  return {
    runs: 1, clears: r.cleared ? 1 : 0, kills: sum(r.kills), elites: Math.max(0, r.elites), bosses: r.boss ? 1 : 0,
    stars: r.cleared ? starCount(stars) : 0, floors: 0,
  };
}

/** 탑 한 층 (다시 돌린 전투). cleared = 그 층을 깼다 (tower_floor) · 아니면 마지막 층 (tower_end) */
export function towerFloorStats(s: { kills: Partial<Record<string, number>>; eliteKills: number; bossDead: boolean }, cleared: boolean): MissionStats {
  return { runs: 0, clears: 0, kills: sum(s.kills), elites: Math.max(0, s.eliteKills), bosses: s.bossDead ? 1 : 0, stars: 0, floors: cleared ? 1 : 0 };
}
