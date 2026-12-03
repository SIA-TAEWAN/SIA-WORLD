/**
 * 어느 JS 엔진에서나 같은 값이 나오는 수학 함수 (시아의탑 규칙 — 기기와 서버 tower-finish 가 같은 결과를 내도록).
 *
 * 더하기·빼기·곱하기·나누기·Math.sqrt·floor·round 는 IEEE 754 로 정해져 있어 엔진마다 같다.
 * Math.sin·cos·atan2·hypot·pow 는 '구현이 어림하는 값' 이라 V8(크롬·안드로이드·Deno) 과 JavaScriptCore(아이폰 사파리)의
 * 마지막 자리가 다를 수 있다 → 같은 입력을 다시 돌려도 결과가 어긋난다. 그래서 규칙 코드는 이 파일의 것만 쓴다.
 * 값은 Math 의 것과 1e-15 안쪽으로 같다 (느낌은 그대로 — tests/dmath.test.ts).
 */

const PI = 3.141592653589793;
const HALF_PI = PI / 2;
const TWO_PI = PI * 2;
// 2π 를 두 조각으로 (큰 각도도 정확히 줄이게)
const TWO_PI_HI = 6.28318530717958623200;
const TWO_PI_LO = 2.44929359829470635445e-16;

/** |x| ≤ π/4 의 sin (테일러 급수, 오차 < 1e-17) */
function sinK(x: number): number {
  const x2 = x * x;
  return x * (1 + x2 * (-1 / 6 + x2 * (1 / 120 + x2 * (-1 / 5040 + x2 * (1 / 362880 + x2 * (-1 / 39916800 + x2 * (1 / 6227020800 + x2 * (-1 / 1307674368000))))))));
}
/** |x| ≤ π/4 의 cos */
function cosK(x: number): number {
  const x2 = x * x;
  return 1 + x2 * (-1 / 2 + x2 * (1 / 24 + x2 * (-1 / 720 + x2 * (1 / 40320 + x2 * (-1 / 3628800 + x2 * (1 / 479001600 + x2 * (-1 / 87178291200 + x2 * (1 / 20922789888000))))))));
}

/** x 를 [-π, π] 로 줄이고 π/2 단위 칸(q)과 나머지(r, |r| ≤ π/4) */
function reduce(x: number): [number, number] {
  const k = Math.round(x / TWO_PI);
  let r = x - k * TWO_PI_HI - k * TWO_PI_LO;
  const q = Math.round(r / HALF_PI);
  r = r - q * HALF_PI - q * 6.123233995736766e-17;
  return [((q % 4) + 4) % 4, r];
}

export function sin(x: number): number {
  if (!Number.isFinite(x)) return NaN;
  const [q, r] = reduce(x);
  return q === 0 ? sinK(r) : q === 1 ? cosK(r) : q === 2 ? -sinK(r) : -cosK(r);
}
export function cos(x: number): number {
  if (!Number.isFinite(x)) return NaN;
  const [q, r] = reduce(x);
  return q === 0 ? cosK(r) : q === 1 ? -sinK(r) : q === 2 ? -cosK(r) : sinK(r);
}

/** |t| ≤ 1 의 atan: 반각 공식으로 두 번 줄인 뒤 급수 */
function atanK(t: number): number {
  let u = t / (1 + Math.sqrt(1 + t * t));
  u = u / (1 + Math.sqrt(1 + u * u));
  // |u| ≤ tan(π/16) ≈ 0.199
  const u2 = u * u;
  let sum = 0;
  for (let n = 23; n >= 1; n -= 2) sum = 1 / n - u2 * sum;
  return 4 * u * sum;
}
export function atan(t: number): number {
  if (Number.isNaN(t)) return NaN;
  if (t > 1) return HALF_PI - atanK(1 / t);
  if (t < -1) return -HALF_PI - atanK(1 / t);
  return atanK(t);
}
export function atan2(y: number, x: number): number {
  if (Number.isNaN(x) || Number.isNaN(y)) return NaN;
  // 0 · -0 은 Math.atan2 와 똑같이 (부호 있는 0)
  if (y === 0) {
    const neg = x < 0 || Object.is(x, -0);
    return Object.is(y, -0) ? (neg ? -PI : -0) : neg ? PI : 0;
  }
  if (x === 0) return y > 0 ? HALF_PI : -HALF_PI;
  const a = atan(y / x);
  if (x > 0) return a;
  return y > 0 ? a + PI : a - PI;
}

/** √(x² + y²) — Math.sqrt 는 정확히 반올림하도록 정해져 있다 */
export const hypot = (x: number, y: number): number => Math.sqrt(x * x + y * y);

/** 정수 지수 거듭제곱 (곱하기만) */
export function ipow(b: number, n: number): number {
  let r = 1;
  for (let i = 0; i < n; i++) r *= b;
  return r;
}

/** 자연로그 (x > 0): x = m·2^e, ln m 은 atanh 급수 */
function ln(x: number): number {
  let e = 0;
  while (x >= 2) {
    x /= 2;
    e++;
  }
  while (x < 1) {
    x *= 2;
    e--;
  }
  // x ∈ [1, 2): √2 보다 크면 반으로 (m ∈ [0.707, 1.414])
  if (x > 1.4142135623730951) {
    x /= 2;
    e++;
  }
  const s = (x - 1) / (x + 1);
  const s2 = s * s;
  let sum = 0;
  for (let n = 41; n >= 1; n -= 2) sum = 1 / n + s2 * sum;
  return 2 * s * sum + e * 0.6931471805599453;
}
/** e^x: 2^k·e^r (|r| ≤ ln2/2), e^r 는 테일러 급수 */
function expd(x: number): number {
  const k = Math.round(x / 0.6931471805599453);
  const r = x - k * 0.6931471805599453;
  let term = 1;
  let sum = 1;
  for (let n = 1; n < 25; n++) {
    term = (term * r) / n;
    sum += term;
  }
  return k >= 0 ? sum * ipow(2, k) : sum / ipow(2, -k);
}
/** b^p (b > 0, 실수 지수) */
export function dpow(b: number, p: number): number {
  if (Number.isInteger(p) && p >= 0 && p <= 64) return ipow(b, p);
  if (b <= 0) return b === 0 ? 0 : NaN;
  return expd(p * ln(b));
}
