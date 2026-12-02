/**
 * 시드 Rng (mulberry32, 정수만). 상태는 정수 하나라 판 상태(JSON)에 그대로 들어간다.
 * 실수로 나누지 않고 정수 범위로만 뽑는다.
 */
export function seedState(seed: number): number {
  return (Math.floor(Math.abs(seed)) % 4294967296) | 0;
}

/** 다음 [32비트 부호 없는 정수, 새 상태] */
export function nextU32(state: number): [number, number] {
  const a = (state + 0x6d2b79f5) | 0;
  let t = Math.imul(a ^ (a >>> 15), 1 | a);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return [(t ^ (t >>> 14)) >>> 0, a];
}

/** 상태를 가진 쪽 (게임 상태의 rng 칸)에서 0 ≤ r < n 하나 */
export function randInt(holder: { rng: number }, n: number): number {
  const [v, s] = nextU32(holder.rng);
  holder.rng = s;
  return n <= 1 ? 0 : v % n;
}
