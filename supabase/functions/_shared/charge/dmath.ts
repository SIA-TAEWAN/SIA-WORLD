/**
 * 어느 JS 엔진에서도 비트 단위로 같은 결과를 내는 거듭제곱.
 * Math.pow · Math.exp · Math.log 는 엔진마다 마지막 자리가 다를 수 있어(아이폰 JavaScriptCore ↔ 서버 V8),
 * 판 시뮬레이션과 판 데이터는 + − × ÷ 와 Math.floor/round 만으로 계산하는 이 함수를 쓴다 (IEEE 754 기본 연산은 어디서나 같다).
 * 정확도는 Math.pow 와 상대 오차 1e-15 안팎 (화면·손맛 차이 없음).
 */

const LN2 = 0.6931471805599453;
const SQRT2 = 1.4142135623730951;

/** 자연로그 (x > 0) */
function dlog(x: number): number {
  let e = 0;
  let m = x;
  while (m >= SQRT2) {
    m /= 2;
    e++;
  }
  while (m < SQRT2 / 2) {
    m *= 2;
    e--;
  }
  // ln m = 2 · atanh(s), s = (m − 1) / (m + 1), |s| ≤ 0.172
  const s = (m - 1) / (m + 1);
  const s2 = s * s;
  let term = s;
  let sum = 0;
  for (let k = 1; k <= 41; k += 2) {
    sum += term / k;
    term *= s2;
  }
  return e * LN2 + 2 * sum;
}

/** e^z */
function dexp(z: number): number {
  const k = Math.round(z / LN2);
  const r = z - k * LN2;
  // |r| ≤ 0.35: 테일러 급수
  let term = 1;
  let sum = 1;
  for (let i = 1; i <= 24; i++) {
    term = (term * r) / i;
    sum += term;
  }
  let out = sum;
  if (k > 0) for (let i = 0; i < k; i++) out *= 2;
  else for (let i = 0; i < -k; i++) out /= 2;
  return out;
}

/** x^y (x ≥ 0). 엔진과 무관하게 같은 값 */
export function dpow(x: number, y: number): number {
  if (y === 0 || x === 1) return 1;
  if (x <= 0) return 0;
  return dexp(y * dlog(x));
}
