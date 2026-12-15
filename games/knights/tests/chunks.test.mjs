import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { split } from '../scripts/chunks.mjs';

const id = (b) => crypto.createHash('sha256').update(b).digest('hex');
/** 늘 같은 가짜 파일 */
const bytes = (n, seed) => Buffer.concat(Array.from({ length: Math.ceil(n / 32) }, (_, i) => crypto.createHash('sha256').update(`${seed}${i}`).digest())).subarray(0, n);

test('조각을 이으면 원래 파일이고, 몇 바이트가 끼어도 그 둘레만 달라진다', () => {
  const old = bytes(8e6, 'a');
  const a = split(old);
  assert.ok(Buffer.concat(a).equals(old));
  assert.ok(a.length > 10 && a.every((p) => p.length <= 1024 * 1024));
  const b = split(Buffer.concat([old.subarray(0, 3e6), Buffer.from('새로 넣은 코드'), old.subarray(3e6)]));
  const had = new Set(a.map(id));
  assert.ok(b.filter((p) => !had.has(id(p))).length <= 3);
});

test('빈 파일과 작은 파일', () => {
  assert.equal(split(Buffer.alloc(0)).length, 0);
  assert.equal(split(Buffer.alloc(10)).length, 1);
});
