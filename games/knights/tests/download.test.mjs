import test from 'node:test';
import assert from 'node:assert/strict';
import { createStore } from '../src/download.js';

/** 시험용 Cache Storage (주소 → 바이트) */
function fakeCaches(quota = Infinity) {
  const box = new Map();
  return {
    box,
    open: async () => ({
      match: async (u) => (box.has(u) ? new Response(box.get(u)) : undefined),
      put: async (u, res) => {
        const b = await res.arrayBuffer();
        if (b.byteLength > quota) throw new DOMException('가득', 'QuotaExceededError');
        box.set(u, b);
      },
      delete: async (u) => box.delete(u.url ?? u),
      keys: async () => [...box.keys()].map((url) => ({ url })),
    }),
  };
}
const A = { url: 'https://x.test/a-1.wasm', size: 4, wire: 1, type: 'application/wasm' };
const B = { url: 'https://x.test/a-1.pck', size: 6, wire: 6, type: 'application/octet-stream' };
const server = (log, broken = new Set()) => async (u) => {
  log.push(u);
  return new Response(new Uint8Array(broken.has(u) ? 2 : u === A.url ? 4 : 6));
};

test('처음에는 없고, 받으면 다음부터 받지 않는다 · 예전 버전은 지운다', async () => {
  const log = [];
  const caches = fakeCaches();
  caches.box.set('https://x.test/a-0.pck', new ArrayBuffer(3));
  const env = { caches, fetch: server(log) };
  const s = createStore([A, B], env);
  assert.equal(await s.has(), false);
  assert.equal(log.length, 0, '창을 띄우기만 해서는 받지 않는다');
  const seen = [];
  await s.download((n) => seen.push(n));
  assert.equal(seen.at(-1), s.total);
  assert.ok(seen.every((n, i) => i === 0 || n >= seen[i - 1]), '진행은 줄지 않는다');
  assert.deepEqual([...caches.box.keys()], [A.url, B.url]);
  assert.equal(await createStore([A, B], env).has(), true);
  s.serve();
  assert.equal((await (await env.fetch(B.url)).arrayBuffer()).byteLength, 6);
  assert.equal(log.length, 2, '받아 둔 파일로 답한다');
  await env.fetch('https://x.test/other');
  assert.equal(log.length, 3, '다른 주소는 그대로 내보낸다');
});

test('덜 받은 파일은 남기지 않고, 다시 누르면 남은 것만 받는다', async () => {
  const log = [];
  const broken = new Set([B.url]);
  const caches = fakeCaches();
  const s = createStore([A, B], { caches, fetch: server(log, broken) });
  await assert.rejects(s.download(() => {}));
  assert.deepEqual([...caches.box.keys()], [A.url]);
  assert.equal(await s.has(), false);
  broken.clear();
  await s.download(() => {});
  assert.deepEqual(log, [A.url, B.url, B.url]);
  assert.equal(await s.has(), true);
});

test('저장 공간을 못 쓰면 이번 한 번은 메모리로', async () => {
  for (const caches of [undefined, fakeCaches(1)]) {
    const env = { caches, fetch: server([]) };
    const s = createStore([A, B], env);
    await s.download(() => {});
    assert.equal(await s.has(), true);
    s.serve();
    const r = await env.fetch(A.url);
    assert.equal(r.headers.get('content-type'), 'application/wasm');
    assert.equal((await r.arrayBuffer()).byteLength, 4);
  }
});

test('오다가 멈추면 끊긴 것으로 보고 다시 받을 수 있다', async () => {
  const caches = fakeCaches();
  const env = { caches, stallMs: 50, fetch: async () => new Response(new ReadableStream({ start: (c) => c.enqueue(new Uint8Array(2)) })) };
  const s = createStore([A], env);
  await assert.rejects(s.download(() => {}));
  assert.equal(await s.has(), false);
});
