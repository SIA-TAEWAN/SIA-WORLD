/**
 * 어느 브라우저 · 서버에서도 비트 단위로 같은 삼각함수.
 * Math.sin · cos · atan2 · hypot · pow(**) 는 엔진마다 마지막 자리가 다를 수 있다 (V8 = fdlibm, Safari = 시스템 libm).
 * 판을 서버(ace-finish, Deno)가 다시 돌려 같은 점수가 나와야 하므로 규칙 코드는 이 함수만 쓴다.
 * + − × ÷ · Math.sqrt · Math.round · Math.floor 만 쓴다 (IEEE 754 가 결과를 정한 연산 — JS 는 FMA 로 합치지 않는다).
 * 정확도는 1e-14 정도라 화면에서 Math.sin 과 구별되지 않는다.
 */
export const PI = Math.PI;
const PIO2 = PI / 2;
/** π/2 를 두 조각으로 (Cody–Waite): 큰 각도에서도 나머지가 정확하게 */
const PIO2_HI = 1.5707963267341256;
const PIO2_LO = 6.077100506506192e-11;

function sinPoly(r: number) {
  const z = r * r;
  return r * (1 + z * (-1 / 6 + z * (1 / 120 + z * (-1 / 5040 + z * (1 / 362880 + z * (-1 / 39916800 + z * (1 / 6227020800 + z * (-1 / 1307674368000))))))));
}
function cosPoly(r: number) {
  const z = r * r;
  return 1 + z * (-1 / 2 + z * (1 / 24 + z * (-1 / 720 + z * (1 / 40320 + z * (-1 / 3628800 + z * (1 / 479001600 + z * (-1 / 87178291200 + z * (1 / 20922789888000))))))));
}

/** x 를 k·π/2 + r (|r| ≤ π/4) 로 나눠 [k mod 4, r] */
function reduce(x: number): [number, number] {
  const k = Math.round(x / PIO2);
  const r = (x - k * PIO2_HI) - k * PIO2_LO;
  return [((k % 4) + 4) % 4, r];
}

export function sin(x: number): number {
  const [q, r] = reduce(x);
  return q === 0 ? sinPoly(r) : q === 1 ? cosPoly(r) : q === 2 ? -sinPoly(r) : -cosPoly(r);
}

export function cos(x: number): number {
  const [q, r] = reduce(x);
  return q === 0 ? cosPoly(r) : q === 1 ? -sinPoly(r) : q === 2 ? -cosPoly(r) : sinPoly(r);
}

/** atan (|t| ≤ 1): 반각 공식 두 번으로 |u| ≤ 0.2 까지 줄이고 급수 */
function atanSmall(t: number) {
  // atan(t) = 2·atan(t / (1 + √(1 + t²)))
  let u = t / (1 + Math.sqrt(1 + t * t));
  u = u / (1 + Math.sqrt(1 + u * u));
  const z = u * u;
  let s = 0;
  for (let n = 12; n >= 0; n--) s = (n % 2 ? -1 : 1) / (2 * n + 1) + z * s;
  return 4 * u * s;
}

/** Math.atan2 와 같은 범위 (−π, π]. 0 의 부호는 보지 않는다 (−0 과 0 이 같은 답 — JSON 에 넣었다 빼도 같게) */
export function atan2(y: number, x: number): number {
  if (y === 0 && x === 0) return 0;
  const ay = y < 0 ? -y : y, ax = x < 0 ? -x : x;
  let a = ay <= ax ? atanSmall(ay / ax) : PIO2 - atanSmall(ax / ay);
  if (x < 0) a = PI - a;
  return y < 0 ? -a : a;
}

export function hypot(x: number, y: number): number {
  return Math.sqrt(x * x + y * y);
}
