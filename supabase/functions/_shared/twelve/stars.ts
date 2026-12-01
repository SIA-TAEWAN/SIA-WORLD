/**
 * 별 · 숨은 상자 (전투 시뮬레이션 games/twelve/src/game/sim.ts 와 판 밖 규칙 progress.ts 가 같이 쓴다).
 * sim.ts 는 기기에서만 돌고 서버(twelve-action)는 이 파일만 가져온다.
 */

/** 숨은 상자의 엽전 */
export const chestCoins = (reward: number) => Math.round(30 * reward);

/** 별 (PRD '맵 별 3개'): 1 = 시간 안에 · 2 = 한 번도 쓰러지지 않고 · 4 = 숨은 상자. deaths = 이 맵에서 이번 도전 동안 쓰러진 횟수 */
export const STAR_TIME = 1;
export const STAR_NO_DEATH = 2;
export const STAR_CHEST = 4;
export function starBits(cleared: boolean, time: number, par: number, deaths: number, chest: boolean): number {
  if (!cleared) return 0;
  return (time <= par ? STAR_TIME : 0) | (deaths === 0 ? STAR_NO_DEATH : 0) | (chest ? STAR_CHEST : 0);
}
export const starCount = (bits: number) => (bits & 1) + ((bits >> 1) & 1) + ((bits >> 2) & 1);
