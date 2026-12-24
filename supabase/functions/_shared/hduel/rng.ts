/**
 * 엘리멘탈 듀얼 씨앗 난수 (mulberry32). 정수 연산(Math.imul · >>>)만 써서 Deno(V8) · Safari · Chrome 에서 비트 단위로 같다.
 */
export class Rng {
  private s: number;
  constructor(seed: number) { this.s = seed >>> 0; }
  /** 0 … 2^32 − 1 */
  next(): number {
    this.s = (this.s + 0x6d2b79f5) >>> 0;
    let t = this.s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return (t ^ (t >>> 14)) >>> 0;
  }
  /** 0 … n − 1 */
  int(n: number): number { return n <= 1 ? 0 : this.next() % n; }
  /** p % 확률 */
  chance(p: number): boolean { return this.next() % 100 < p; }
  shuffle<T>(list: T[]): T[] {
    const a = list.slice();
    for (let i = a.length - 1; i > 0; i--) { const j = this.int(i + 1); const x = a[i]; a[i] = a[j]; a[j] = x; }
    return a;
  }
}
/** 씨앗에서 갈래마다 다른 씨앗 (내 소환 · 상대 AI · 전투가 서로의 순서에 영향을 주지 않게) */
export const subSeed = (seed: number, tag: number): number => (Math.imul((seed ^ Math.imul(tag + 1, 0x9e3779b1)) >>> 0, 0x85ebca6b) ^ (seed >>> 13)) >>> 0;
