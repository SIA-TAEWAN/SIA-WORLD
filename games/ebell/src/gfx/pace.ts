/**
 * 손맛의 시간: 맞는 순간의 짧은 멈춤과 느린 화면 한 박자. 화면 쪽에서만 건다.
 * 싸움 규칙(sim)에는 손대지 않는다 — 화면이 규칙에 넘기는 '실제 시간'만 잠깐 줄인다.
 * 규칙은 늘 같은 걸음(1/60초)으로 같은 차례를 밟으므로 판정 · 피해 · 기록 시간(걸음 수로 잰다)은 그대로다.
 * 규칙에 이미 있는 멈춤(기본 공격 0.04초, 셋째 타 · 처치 0.08초) 위에 얹는 것이라, 여기 값은 '더하는 만큼'이다.
 */
/** 한 번에 멈추는 길이의 상한 · 짧은 사이에 멈출 수 있는 합 · 그 합이 다시 차는 빠르기(초당) */
export const STOP_MAX = 0.14, STOP_BANK = 0.2, STOP_BACK = 0.22;
/** 느린 화면 한 번의 상한(초) · 가장 느린 빠르기 · 끝난 뒤 다시 걸기까지 쉬는 시간 */
export const SLOW_MAX = 0.9, SLOW_MIN = 0.25, SLOW_REST = 0.8;
/** 멈춘 동안 화면 효과(불티 · 번쩍임)가 흐르는 빠르기: 몸은 서고 효과만 천천히 움직인다 */
const STOP_VIEW = 0.3;

export class Pace {
  private stopT = 0; private bank = 0; private slowT = 0; private slowLen = 0; private slowK = 1; private rest = 0;
  /** step 이 채운다: 이번 화면에서 규칙에 넘길 시간 · 화면 효과에 넘길 시간 */
  sim = 0; view = 0;
  /** 지금 멈춰 있는가 · 느린가 (화면 시험이 본다) */
  get stopped(): boolean { return this.stopT > 0; } get slowed(): boolean { return this.slowT > 0; }

  /** sec 만큼 멈춘다. 이미 멈춰 있으면 긴 쪽만 남고, 잇따라 불러도 합이 상한을 넘지 않는다 (연타에 게임이 굳지 않게) */
  stop(sec: number): void {
    let add = Math.min(sec, STOP_MAX) - this.stopT; if (!(add > 0)) return;
    add = Math.min(add, STOP_BANK - this.bank); if (add <= 0) return;
    this.stopT += add; this.bank += add;
  }
  /** sec 동안 k 배로 느리게 (끝 3할은 제 빠르기로 풀린다). 방금 끝났으면 잠깐 쉰다 */
  slow(k: number, sec: number): void {
    if (this.rest > 0 && this.slowT <= 0) return; k = Math.min(1, Math.max(SLOW_MIN, k)); sec = Math.min(SLOW_MAX, sec); if (!(sec > 0) || k >= 1) return;
    if (this.slowT > 0) { this.slowK = Math.min(this.slowK, k); if (sec > this.slowT) { this.slowT = sec; this.slowLen = Math.max(this.slowLen, sec); } return; }
    this.slowK = k; this.slowT = this.slowLen = sec;
  }
  /** 실제로 흐른 시간 dt → sim · view */
  step(dt: number): void {
    this.bank = Math.max(0, this.bank - dt * STOP_BACK); this.rest = Math.max(0, this.rest - dt);
    const held = Math.min(this.stopT, dt); this.stopT -= held; const left = dt - held;
    let k = 1;
    if (this.slowT > 0 && left > 0) { const p = this.slowT / this.slowLen; k = p > 0.3 ? this.slowK : this.slowK + (1 - this.slowK) * (1 - p / 0.3); this.slowT -= left; if (this.slowT <= 0) { this.slowT = 0; this.rest = SLOW_REST; } }
    this.sim = left * k; this.view = held * STOP_VIEW + left * k;
  }
  reset(): void { this.stopT = 0; this.bank = 0; this.slowT = 0; this.slowLen = 0; this.slowK = 1; this.rest = 0; this.sim = 0; this.view = 0; }
}
