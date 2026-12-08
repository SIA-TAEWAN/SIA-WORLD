/**
 * 시아공성전 씨앗 난수 (mulberry32, 시아대전 war/rng.ts 와 같은 식).
 * 정수 연산(Math.imul · >>>)만 쓰므로 Deno(V8)와 Safari(JavaScriptCore)에서 비트 단위로 같다.
 * 상태가 숫자 하나(s)라 해시 · 저장에 그대로 넣을 수 있다.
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
  /** pct % 확률로 true (0~100 정수) */
  chance(pct: number): boolean {
    return this.u32() % 100 < pct;
  }
  pick<T>(list: readonly T[]): T {
    return list[this.u32() % list.length];
  }
  /** 무게 목록 [값, 무게][] 에서 하나 (무게는 양의 정수) */
  weighted<T>(list: readonly (readonly [T, number])[]): T {
    let sum = 0;
    for (const [, w] of list) sum += w;
    let r = this.u32() % sum;
    for (const [v, w] of list) {
      if (r < w) return v;
      r -= w;
    }
    return list[list.length - 1][0];
  }
}

/** 씨앗 + 번호 → 그 쓰임새만의 씨앗 (판 시뮬 · 요괴 지휘 · AI 가 서로의 난수를 건드리지 않게) */
export const mixSeed = (seed: number, i: number): number =>
  (Math.imul((seed >>> 0) ^ 0x9e3779b9, 0x85ebca6b) + Math.imul(i + 1, 0xc2b2ae35)) >>> 0;
