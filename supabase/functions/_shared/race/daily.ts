import { hashSeed } from './rng.ts';
import { makeTrack, type Obstacle } from './track.ts';

/**
 * 오늘의 도전 트랙: 날짜 문자열에서 만든 시드로 방해물을 놓는다. 모든 기기 · 서버(race-finish)가 같은 날 같은 트랙을 만든다.
 * (공통 틀: shared/daily.js · supabase/migrations/082_daily.sql)
 */

/** shared/daily.js 의 DAILY_GAMES 에 적힌 이 게임의 이름 */
export const DAILY_GAME = 'running';

/** 'YYYY-MM-DD' 모양인가 */
export function isDailyDay(day: unknown): day is string {
  if (typeof day !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(day)) return false;
  const [y, m, d] = day.split('-').map(Number);
  const t = new Date(Date.UTC(y, m - 1, d));
  return t.getUTCFullYear() === y && t.getUTCMonth() === m - 1 && t.getUTCDate() === d;
}

/**
 * 그날의 트랙 시드. shared/daily.js 의 dailySeed('running', day, 'track') 와 같은 값
 * (둘 다 `게임:날짜:소금` 문자열의 FNV-1a 32비트. games/running/tests/daily.test.ts 가 같은지 확인한다)
 */
export function dailyTrackSeed(day: string): number {
  return hashSeed(`${DAILY_GAME}:${day}:track`);
}

/** 그날의 방해물 배치 */
export function dailyTrack(day: string): Obstacle[] {
  return makeTrack(dailyTrackSeed(day));
}
