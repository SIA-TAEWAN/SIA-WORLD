/**
 * 어느 기기·서버(Deno)에서나 똑같은 값을 내는 수학 함수.
 *
 * Math.sin · cos · atan2 · exp · pow · hypot 은 엔진마다 마지막 자리가 다를 수 있다 (ECMAScript 가 '근삿값'으로만 정한다).
 * 시아탱크는 모든 기기와 tank-finish 가 같은 판을 처음부터 다시 돌리므로, 판 규칙(지형 만들기 · 포탄 비행 · 피해)은
 * 이 파일의 함수만 쓴다. 여기서는 + − × ÷ 와 Math.round · floor · sqrt(IEEE 754 가 정확히 정한 연산)만 쓴다.
 * 값은 Math.* 와 1e-15 쯤까지 같다 (게임 느낌은 그대로).
 */

const PI = Math.PI;
// 2π · π/2 · ln2 를 큰 부분 + 작은 부분으로 나눠 범위를 줄일 때 오차를 줄인다 (Cody–Waite)
const TWO_PI_HI = 6.283185307179586;
const TWO_PI_LO = 2.4492935982947064e-16;
const PIO2_HI = 1.5707963267948966;
const PIO2_LO = 6.123233995736766e-17;
const LN2_HI = 0.6931471803691238;
const LN2_LO = 1.9082149292705877e-10;
const LN2 = 0.6931471805599453;

/** |r| ≤ π/4 의 sin (테일러 급수, 17차까지) */
function sinK(r: number): number {
  const z = r * r;
  return r * (1 + z * (-1 / 6 + z * (1 / 120 + z * (-1 / 5040 + z * (1 / 362880 + z * (-1 / 39916800 + z * (1 / 6227020800 + z * (-1 / 1307674368000 + z * (1 / 355687428096000)))))))));
}
/** |r| ≤ π/4 의 cos (테일러 급수, 18차까지) */
function cosK(r: number): number {
  const z = r * r;
  return 1 + z * (-1 / 2 + z * (1 / 24 + z * (-1 / 720 + z * (1 / 40320 + z * (-1 / 3628800 + z * (1 / 479001600 + z * (-1 / 87178291200 + z * (1 / 20922789888000 + z * (-1 / 6402373705728000)))))))));
}

/** x 를 [-π/4, π/4] 의 r 과 사분면 q (0~3) 로 */
function reduce(x: number): [number, number] {
  const k = Math.round(x / TWO_PI_HI);
  let r = x - k * TWO_PI_HI - k * TWO_PI_LO;
  const j = Math.round(r / PIO2_HI);
  r = r - j * PIO2_HI - j * PIO2_LO;
  return [r, ((j % 4) + 4) % 4];
}

export function dsin(x: number): number {
  if (!Number.isFinite(x)) return NaN;
  const [r, q] = reduce(x);
  return q === 0 ? sinK(r) : q === 1 ? cosK(r) : q === 2 ? -sinK(r) : -cosK(r);
}

export function dcos(x: number): number {
  if (!Number.isFinite(x)) return NaN;
  const [r, q] = reduce(x);
  return q === 0 ? cosK(r) : q === 1 ? -sinK(r) : q === 2 ? -cosK(r) : sinK(r);
}

const SQRT3 = 1.7320508075688772;
const TAN_PI_12 = 0.2679491924311227;

/** 0 ≤ x ≤ tan(π/12) 의 atan (급수) */
function atanK(x: number): number {
  const z = x * x;
  let term = x;
  let sum = x;
  for (let k = 1; k < 16; k++) {
    term *= -z;
    sum += term / (2 * k + 1);
  }
  return sum;
}

export function datan(x: number): number {
  if (Number.isNaN(x)) return NaN;
  if (x < 0) return -datan(-x);
  if (x === Infinity) return PIO2_HI;
  let inv = false;
  if (x > 1) {
    x = 1 / x;
    inv = true;
  }
  let r: number;
  if (x > TAN_PI_12) r = PI / 6 + atanK((x * SQRT3 - 1) / (x + SQRT3));
  else r = atanK(x);
  return inv ? PIO2_HI - r + PIO2_LO : r;
}

export function datan2(y: number, x: number): number {
  if (Number.isNaN(x) || Number.isNaN(y)) return NaN;
  if (x === 0 && y === 0) return x < 0 || Object.is(x, -0) ? (Object.is(y, -0) ? -PI : PI) : y;
  if (x === 0) return y > 0 ? PIO2_HI : -PIO2_HI;
  const a = datan(y / x);
  if (x > 0) return a;
  return y >= 0 ? a + PI : a - PI;
}

/** 2^k (정확한 거듭제곱: 2 를 곱하거나 나누기만 한다) */
function pow2(k: number): number {
  let v = 1;
  if (k > 0) for (let i = 0; i < k; i++) v *= 2;
  else for (let i = 0; i < -k; i++) v /= 2;
  return v;
}

export function dexp(x: number): number {
  if (Number.isNaN(x)) return NaN;
  if (x > 709) return Infinity;
  if (x < -745) return 0;
  const k = Math.round(x / LN2);
  const r = x - k * LN2_HI - k * LN2_LO;
  let term = 1;
  let sum = 1;
  for (let i = 1; i < 18; i++) {
    term = (term * r) / i;
    sum += term;
  }
  // 아주 작은 값은 두 번에 나눠 곱한다 (2^k 하나로는 0 이 되는 경우)
  if (k < -1000) return sum * pow2(-1000) * pow2(k + 1000);
  return sum * pow2(k);
}

export function dlog(x: number): number {
  if (Number.isNaN(x) || x < 0) return NaN;
  if (x === 0) return -Infinity;
  if (x === Infinity) return Infinity;
  let m = x;
  let k = 0;
  while (m >= 2) {
    m /= 2;
    k++;
  }
  while (m < 1) {
    m *= 2;
    k--;
  }
  if (m > 1.4142135623730951) {
    m /= 2;
    k++;
  }
  // log(m) = 2·atanh(s), s = (m−1)/(m+1), |s| ≤ 0.172
  const s = (m - 1) / (m + 1);
  const z = s * s;
  let term = s;
  let sum = s;
  for (let i = 1; i < 14; i++) {
    term *= z;
    sum += term / (2 * i + 1);
  }
  return k * LN2_HI + (2 * sum + k * LN2_LO);
}

/** b^e (b ≥ 0). 지형 모양에만 쓴다 */
export function dpow(b: number, e: number): number {
  if (e === 0) return 1;
  if (b === 0) return e > 0 ? 0 : Infinity;
  if (b < 0) return NaN;
  return dexp(e * dlog(b));
}

/** √(x²+y²) (Math.hypot 과 달리 어느 엔진에서나 같다) */
export function dhypot(x: number, y: number): number {
  return Math.sqrt(x * x + y * y);
}

/** x² (`x ** 2` 은 엔진에 따라 Math.pow 로 계산될 수 있어 곱셈으로) */
export const sq = (x: number): number => x * x;

export { LN2 };
