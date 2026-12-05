/** 씨앗 난수 (mulberry32). 같은 씨앗이면 브라우저 · Deno 어디서나 같은 수 */
export class Rng {
  private a: number;
  constructor(seed: number) {
    this.a = seed >>> 0;
  }
  next(): number {
    this.a = (this.a + 0x6d2b79f5) >>> 0;
    let t = this.a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
  /** 0 이상 n 미만 정수 */
  int(n: number): number {
    return Math.floor(this.next() * n);
  }
  get state(): number {
    return this.a;
  }
}
