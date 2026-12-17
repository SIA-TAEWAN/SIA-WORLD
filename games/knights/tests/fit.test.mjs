import { test } from 'node:test';
import assert from 'node:assert/strict';
import { boxFor, isApple, SIDE, BOTTOM } from '../src/fit.js';

test('안전 영역이 없으면 창 전체', () => {
  assert.deepEqual(boxFor(852, 393, { top: 0, right: 0, bottom: 0, left: 0 }), { left: 0, top: 0, width: 852, height: 393 });
  assert.deepEqual(boxFor(852, 393, { top: NaN, right: undefined, bottom: -3, left: NaN }), { left: 0, top: 0, width: 852, height: 393 });
});

test('아이폰 가로: 옆은 일부, 아래는 절반만 안쪽으로', () => {
  const b = boxFor(852, 393, { top: 0, right: 59, bottom: 21, left: 59 });
  assert.equal(b.left, Math.round(59 * SIDE));
  assert.equal(b.width, 852 - 2 * Math.round(59 * SIDE));
  assert.equal(b.top, 0);
  assert.equal(b.height, 393 - Math.round(21 * BOTTOM));
  assert.ok(b.left >= 36, '모서리 곡선(반지름 약 55)을 피할 만큼');
  assert.ok(b.width / b.height > 16 / 9, '여전히 16:9 보다 넓다');
});

test('크기는 1 아래로 내려가지 않는다', () => {
  const b = boxFor(10, 10, { top: 50, right: 50, bottom: 50, left: 50 });
  assert.ok(b.width >= 1 && b.height >= 1);
});

test('아이폰 · 아이패드만 고른다', () => {
  assert.ok(isApple({ userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)', maxTouchPoints: 5 }));
  assert.ok(isApple({ userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', maxTouchPoints: 5 }));
  assert.ok(!isApple({ userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', maxTouchPoints: 0 }));
  assert.ok(!isApple({ userAgent: 'Mozilla/5.0 (Linux; Android 14)', maxTouchPoints: 5 }));
  assert.ok(!isApple({ userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)', maxTouchPoints: 0 }));
});
