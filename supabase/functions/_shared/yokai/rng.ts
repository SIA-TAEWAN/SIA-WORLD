/**
 * 시아요괴행 씨앗 난수 (mulberry32, 시아산책 walk/rng.ts 와 같은 식). 보스가 쉬는 틱 · 떨어지는 자리의 작은 흔들림에만 쓴다.
 * 정수 연산(Math.imul · >>>)만 쓰므로 Deno(V8)와 Safari(JavaScriptCore)에서 비트 단위로 같다.
 */
export function rngStep(s: number): [number, number] {
  const n = (s + 0x6d2b79f5) >>> 0;
  let t = n;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return [n, (t ^ (t >>> 14)) >>> 0];
}

export class Rng {
  s: number;
  constructor(s: number) {
    this.s = s >>> 0;
  }
  /** 0 이상 2^32 미만 정수 */
  u32(): number {
    const [s, v] = rngStep(this.s);
    this.s = s;
    return v;
  }
  /** lo 이상 hi 이하 정수 */
  int(lo: number, hi: number): number {
    return lo + (this.u32() % (hi - lo + 1));
  }
  pick<T>(list: readonly T[]): T {
    return list[this.u32() % list.length];
  }
}

/** 씨앗 + 번호 → 그 조각만의 씨앗 */
export const mixSeed = (seed: number, i: number): number => (Math.imul((seed >>> 0) ^ 0x9e3779b9, 0x85ebca6b) + Math.imul(i + 1, 0xc2b2ae35)) >>> 0;
