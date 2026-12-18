/**
 * 시아에이스 하루 미션 표 + 오늘의 도전 기체 (틀은 ../missions.ts, SQL 은 _mission_const('ace') · _ace_daily_ship).
 * 판 통계는 ace-finish 가 판 끝(final) 조각까지 다시 돌린 RunResult 에서 만든다 (missionStats). 점수 · 규칙에는 영향 없음 → ACE_RULES 와 상관없다.
 * Deno 규칙: 상대 경로 + .ts 확장자.
 */
import { fnv, makeTable } from '../missions.ts';
import { SERVER, type RunResult } from './replay.ts';
import type { ShipId } from './ships.ts';

/**
 * 판 통계 키: runs 끝낸 판 · kills 격추 · bosses 보스 격파(중간 보스 빼고) · clears 깬 아케이드 스테이지 ·
 * total 하루 점수 합 · score 한 판 점수(하루 중 가장 큰 값) · time 비행 시간(초)
 */
export const STAT_KEYS = ['runs', 'kills', 'bosses', 'clears', 'total', 'score', 'time'] as const;
export type StatKey = (typeof STAT_KEYS)[number];
export type MissionStats = Record<StatKey, number>;

const fmt = (n: number) => n.toLocaleString('ko-KR');

// 목표 (봇 기준: 아케이드 스테이지 하나 ≈ 2분 반 · 격추 150 · 20만 점, 끝없는 모드 4분 ≈ 격추 540 · 12만 점)
//   쉬움 ≈ 보통 판 한두 번, 보통 ≈ 몇 판, 어려움 ≈ 잘한 하루
export const MISSIONS = makeTable<StatKey>('ace', STAT_KEYS, ['score'], [
  ['runs2', 0, 'runs', 2],
  ['kills150', 0, 'kills', 150],
  ['total200k', 0, 'total', 200_000],
  ['score100k', 0, 'score', 100_000],
  ['time180', 0, 'time', 180],
  ['runs4', 1, 'runs', 4],
  ['kills500', 1, 'kills', 500],
  ['bosses2', 1, 'bosses', 2],
  ['clears3', 1, 'clears', 3],
  ['total800k', 1, 'total', 800_000],
  ['kills1500', 2, 'kills', 1500],
  ['bosses6', 2, 'bosses', 6],
  ['clears8', 2, 'clears', 8],
  ['total3m', 2, 'total', 3_000_000],
  ['score1m', 2, 'score', 1_000_000],
], m => {
  const n = m.need;
  switch (m.stat) {
    case 'runs': return `판 ${fmt(n)}번 끝내기`;
    case 'kills': return `요괴 ${fmt(n)}마리 격추`;
    case 'bosses': return `보스 ${fmt(n)}마리 격파`;
    case 'clears': return `아케이드 스테이지 ${fmt(n)}개 깨기`;
    case 'total': return `하루 합계 ${fmt(n)}점`;
    case 'score': return `한 판 ${fmt(n)}점`;
    case 'time': return `${fmt(Math.floor(n / 60))}분 비행하기`;
  }
});

/** 판 길이가 이것(스텝) 미만이면 미션에 세지 않는다 = 해피코인과 같은 최소 시간 (SERVER.coinMinSec, SQL _ace_verify_const 의 coinMinSec) */
export const MISSION_MIN_TICKS = SERVER.coinMinSec * 60;

/**
 * 판 통계 (서버는 판 끝 조각의 RunResult 로). 싸우는 중에 그만둔 판은 서버가 세지 않는다.
 * 너무 짧은 판(MISSION_MIN_TICKS 미만 — 입력 없이 바로 끝낸 0틱 판 등)은 모두 0 (판 수로도 세지 않는다)
 */
export function missionStats(r: Pick<RunResult, 'playing' | 'kills' | 'bosses' | 'clears' | 'score' | 'seconds' | 'ticks'>): MissionStats {
  const n = (v: unknown) => Math.max(0, Math.floor(Number(v) || 0));
  if (n(r.ticks) < MISSION_MIN_TICKS) return { runs: 0, kills: 0, bosses: 0, clears: 0, total: 0, score: 0, time: 0 };
  const sc = n(r.score);
  return { runs: r.playing ? 0 : 1, kills: n(r.kills), bosses: n(r.bosses), clears: n(r.clears), total: sc, score: sc, time: n(r.seconds) };
}

// ---------------- 오늘의 도전 ----------------

/** 오늘의 도전: 끝없는 모드 · 보통 · 그날의 기체 (고양이호는 사야 하는 기체라 뺀다). SQL _ace_daily_ship 과 같은 목록 · 순서 */
export const DAILY_SHIPS: readonly ShipId[] = ['rat', 'ox', 'dragon', 'tiger', 'rabbit', 'snake', 'horse', 'sheep', 'monkey', 'rooster', 'dog', 'pig'];
export const DAILY_MODE = 'endless' as const;
export const DAILY_DIFFICULTY = 'normal' as const;

/** 그날('YYYY-MM-DD')의 기체 — shared/daily.js dailyPick(DAILY_SHIPS, 'ace', day) 와 같고, SQL 은 _block_fnv('ace:<날짜>:pick') */
export function dailyShip(day: string): ShipId {
  return DAILY_SHIPS[fnv(`ace:${day}:pick`) % DAILY_SHIPS.length];
}
