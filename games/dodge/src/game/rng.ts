/** 씨앗 난수 (mulberry32). 상태가 숫자 하나라 경기 상태(JSON)에 그대로 넣는다 */
export function nextRand(state: { r: number }): number {
  let t = (state.r = (state.r + 0x6d2b79f5) | 0);
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
