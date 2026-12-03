/**
 * 어느 엔진에서나 같은 값을 내는 삼각함수 (sim.ts 가 쓴다 — 서버 twelve-action 이 기기의 판을 다시 돌려 볼 수 있게).
 *
 * Math.sin · cos · atan2 · hypot 은 엔진마다 구현이 달라(크롬 V8 · 아이폰 사파리 JavaScriptCore · Deno) 마지막 자리가 다를 수 있다.
 * 전투는 그 값을 수만 번 이어 쓰므로 한 자리 차이가 판 끝에서 다른 결과가 된다. 여기서는 IEEE 754 가 정확히 정한 연산
 * (+ − × ÷ · Math.sqrt · Math.round · Math.abs)만 써서 fdlibm 과 같은 다항식으로 계산한다 — 정확도는 Math 와 몇 ulp 안이라
 * 눈으로는 같다 (tests/dmath.test.ts).
 */

const PIO2_1 = 1.57079632673412561417e0; // π/2 의 앞 33비트
const PIO2_1T = 6.07710050650619224932e-11; // π/2 − PIO2_1
const INV_PIO2 = 6.36619772367581382433e-1;

const S1 = -1.66666666666666324348e-1;
const S2 = 8.33333333332248946124e-3;
const S3 = -1.98412698298579493134e-4;
const S4 = 2.75573137070700676789e-6;
const S5 = -2.50507602534068634195e-8;
const S6 = 1.58969099521155010221e-10;

const C1 = 4.16666666666666019037e-2;
const C2 = -1.38888888888741095749e-3;
const C3 = 2.48015872894767294178e-5;
const C4 = -2.75573143513906633035e-7;
const C5 = 2.08757232129817482790e-9;
const C6 = -1.13596475577881948265e-11;

/** |x| ≤ π/4 */
function kSin(x: number): number {
  const z = x * x;
  const v = z * x;
  const r = S2 + z * (S3 + z * (S4 + z * (S5 + z * S6)));
  return x + v * (S1 + z * r);
}
/** |x| ≤ π/4 */
function kCos(x: number): number {
  const z = x * x;
  const r = z * (C1 + z * (C2 + z * (C3 + z * (C4 + z * (C5 + z * C6)))));
  return 1 - (0.5 * z - z * r);
}

/** x = n·(π/2) + y, |y| ≤ π/4 쯤 (전투의 각도는 수만 라디안을 넘지 않는다) */
function reduce(x: number): [number, number] {
  const n = Math.round(x * INV_PIO2);
  return [n, x - n * PIO2_1 - n * PIO2_1T];
}

export function dsin(x: number): number {
  if (!Number.isFinite(x)) return NaN;
  if (Math.abs(x) <= 0.7853981633974483) return x === 0 ? x : kSin(x);
  const [n, y] = reduce(x);
  switch (((n % 4) + 4) % 4) {
    case 0: return kSin(y);
    case 1: return kCos(y);
    case 2: return -kSin(y);
    default: return -kCos(y);
  }
}

export function dcos(x: number): number {
  if (!Number.isFinite(x)) return NaN;
  if (Math.abs(x) <= 0.7853981633974483) return kCos(x);
  const [n, y] = reduce(x);
  switch (((n % 4) + 4) % 4) {
    case 0: return kCos(y);
    case 1: return -kSin(y);
    case 2: return -kCos(y);
    default: return kSin(y);
  }
}

const ATAN_HI = [4.63647609000806093515e-1, 7.85398163397448278999e-1, 9.82793723247329054082e-1, 1.5707963267948965580e0];
const ATAN_LO = [2.26987774529616870924e-17, 3.06161699786838301793e-17, 1.39033110312309984516e-17, 6.12323399573676603587e-17];
const AT = [
  3.33333333333329318027e-1, -1.99999999998764832476e-1, 1.42857142725034663711e-1, -1.1111110405462355788e-1, 9.09088713343650656196e-2,
  -7.69187620504482999495e-2, 6.66107313738753120669e-2, -5.83357013379057348645e-2, 4.97687799461593236017e-2, -3.6531572744216915527e-2,
  1.62858201153657823623e-2,
];

export function datan(v: number): number {
  if (Number.isNaN(v)) return NaN;
  const neg = v < 0;
  let x = Math.abs(v);
  if (x >= 7.37869762948382064640e19) return neg ? -ATAN_HI[3] - ATAN_LO[3] : ATAN_HI[3] + ATAN_LO[3];
  let id = -1;
  if (x >= 0.4375) {
    if (x < 1.1875) {
      if (x < 0.6875) {
        id = 0;
        x = (2 * x - 1) / (2 + x);
      } else {
        id = 1;
        x = (x - 1) / (x + 1);
      }
    } else if (x < 2.4375) {
      id = 2;
      x = (x - 1.5) / (1 + 1.5 * x);
    } else {
      id = 3;
      x = -1 / x;
    }
  } else if (x < 7.450580596923828e-9) return v;
  const z = x * x;
  const w = z * z;
  const s1 = z * (AT[0] + w * (AT[2] + w * (AT[4] + w * (AT[6] + w * (AT[8] + w * AT[10])))));
  const s2 = w * (AT[1] + w * (AT[3] + w * (AT[5] + w * (AT[7] + w * AT[9]))));
  if (id < 0) {
    const r = x - x * (s1 + s2);
    return neg ? -r : r;
  }
  const r = ATAN_HI[id] - (x * (s1 + s2) - ATAN_LO[id] - x);
  return neg ? -r : r;
}

const PI = 3.1415926535897931160e0;
const PI_LO = 1.2246467991473531772e-16;
const isNeg0 = (v: number) => v === 0 && 1 / v < 0;

/** Math.atan2 와 같은 뜻 (0 · −0 도) */
export function datan2(y: number, x: number): number {
  if (Number.isNaN(x) || Number.isNaN(y)) return NaN;
  if (y === 0) {
    if (x > 0 || (x === 0 && !isNeg0(x))) return y;
    return isNeg0(y) ? -PI : PI;
  }
  if (x === 0) return y > 0 ? PI / 2 : -PI / 2;
  const z = datan(Math.abs(y / x));
  if (x > 0) return y > 0 ? z : -z;
  return y > 0 ? PI - (z - PI_LO) : -(PI - (z - PI_LO));
}

/** √(x² + y²) — 전투의 거리는 넘칠 만큼 크지 않다 */
export const dhypot = (x: number, y: number): number => Math.sqrt(x * x + y * y);
