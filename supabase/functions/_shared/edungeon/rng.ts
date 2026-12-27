/**
 * 엘리멘탈 나이츠: 원소의 심연 씨앗 난수 (mulberry32). 정수 연산(Math.imul · >>>)만 써서 Deno(V8) · Safari · Chrome 에서 비트 단위로 같다.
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
  chance(p: number): boolean { return p >= 100 ? true : p <= 0 ? false : this.next() % 100 < p; }
}
