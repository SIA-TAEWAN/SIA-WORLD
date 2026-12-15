// 큰 파일을 내용에 따라 조각으로 자른다 (content-defined chunking). 자르는 자리를 바이트 값으로 정하므로,
// 가운데에 몇 바이트가 끼거나 빠져도 그 둘레의 조각만 달라지고 나머지는 그대로다 → 받아 둔 조각을 다시 쓴다.
// MIN · BITS · MAX · 표를 바꾸면 모든 조각이 달라져 모두가 처음부터 다시 받는다.
import crypto from 'node:crypto';

const MIN = 128 * 1024;
const BITS = 17; // MIN 뒤로 평균 128KB 더 가서 자른다
const MAX = 1024 * 1024;
const MASK = ((1 << BITS) - 1) << (32 - BITS);
const GEAR = Int32Array.from({ length: 256 }, (_, i) => crypto.createHash('sha256').update(`knights-${i}`).digest().readInt32LE(0));

/** @param {Buffer} data @returns {Buffer[]} 이어 붙이면 data 와 같다 */
export function split(data) {
  const parts = [];
  let from = 0;
  while (from < data.length) {
    let at = Math.min(from + MIN, data.length);
    const end = Math.min(from + MAX, data.length);
    let h = 0;
    while (at < end) {
      h = ((h << 1) + GEAR[data[at]]) | 0;
      at += 1;
      if ((h & MASK) === 0) break;
    }
    parts.push(data.subarray(from, at));
    from = at;
  }
  return parts;
}
