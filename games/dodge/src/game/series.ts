// 세트제 (3판 2선승) 셈 — 화면(ui/app.ts)과 테스트가 같이 쓴다. 한 세트 = sim.ts 의 한 판.

/** 세트 k (0부터) 의 씨앗 — 첫 씨앗에서 셈해 대전의 두 기기가 같은 값을 얻는다 */
export const setSeed = (seed: number, k: number): number => (seed + Math.imul(k, 0x9e3779b1)) >>> 0;

/**
 * 세트를 played 개 치른 뒤 경기가 끝났나: 끝났으면 이긴 팀(0 · 1) 또는 -1(무승부), 아직이면 null.
 * need 세트를 먼저 따면 이긴다. 세트 무승부(연장에서도 못 가름)는 아무도 못 딴 세트라
 * 2·need − 1 세트를 다 치르고도 need 에 못 미칠 수 있다 — 그때는 더 많이 딴 쪽, 같으면 무승부.
 */
export function seriesWinner(score: readonly [number, number], played: number, need: number): 0 | 1 | -1 | null {
  if (score[0] >= need) return 0;
  if (score[1] >= need) return 1;
  if (played < need * 2 - 1) return null;
  return score[0] > score[1] ? 0 : score[1] > score[0] ? 1 : -1;
}
