/**
 * 걸음: 발 하나의 자리를 '움직인 거리'로 정한다. 디딘 발은 몸이 나아간 만큼 정확히 뒤로 가므로 땅에서 미끄러지지 않는다.
 * walk = 지금까지 움직인 거리, side = 0 왼발 · 1 오른발. 돌려주는 along = 몸에서 앞뒤로 얼마나 떨어졌나, lift = 땅에서 얼마나 떴나.
 */
export const STRIDE = 2.1;
export function footAt(walk: number, side: 0 | 1, stride = STRIDE): { along: number; lift: number; down: boolean } {
  const p = (((walk / stride + side * 0.5) % 1) + 1) % 1, a = stride / 4;
  if (p < 0.5) return { along: a - p * stride, lift: 0, down: true };
  const q = (p - 0.5) * 2, e = q * q * (3 - 2 * q);
  return { along: -a + 2 * a * e, lift: Math.sin(q * Math.PI) * 0.26, down: false };
}
