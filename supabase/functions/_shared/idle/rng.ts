/**
 * 엘리멘탈 나이츠 키우기 씨앗 난수 (mulberry32, 시아요괴행 yokai/rng.ts 와 같은 식). 장비 드롭에만 쓴다.
 * 정수 연산(Math.imul · >>>)만 쓰므로 Deno(V8)와 Safari(JavaScriptCore)에서 비트 단위로 같다.
 */
export function rngStep(s: number): [number, number] {
  const n = (s + 0x6d2b79f5) >>> 0;
  let t = n;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return [n, (t ^ (t >>> 14)) >>> 0];
}
