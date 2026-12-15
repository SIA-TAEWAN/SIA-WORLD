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
const at = (n) => `https://x.test/${n}`;
const part = (text, wire = text.length) => ({ url: at(`part-${text}.bin`), size: text.length, wire });
const WASM = { url: at('v1.wasm'), type: 'application/wasm', parts: [part('wasm', 1)] };
const pck = (...texts) => ({ url: at('v1.pck'), type: 'application/octet-stream', parts: texts.map((t) => part(t)) });
/** 조각 이름이 곧 내용이다 */
const server = (log, broken = new Set()) => async (u) => {
  const text = /part-(.*)\.bin$/.exec(u)?.[1] ?? 'other';
  log.push(text);
  return new Response(broken.has(text) ? text.slice(1) : text);
};
const names = (caches) => [...caches.box.keys()].map((u) => /part-(.*)\.bin$/.exec(u)?.[1] ?? u).sort();

test('처음에는 전부 받고, 다음부터는 받지 않고 이어 붙여 답한다', async () => {
  const log = [];
  const caches = fakeCaches();
  const env = { caches, fetch: server(log) };
  const files = [WASM, pck('aaa', 'bb', 'aaa', 'c')];
  const s = createStore(files, env);
  const { need, kind } = await s.check();
  assert.deepEqual([need, kind], [7, 'first'], '같은 조각은 한 번만 센다');
  assert.equal(log.length, 0, '창을 띄우기만 해서는 받지 않는다');
  const seen = [];
  await s.download((n, all) => seen.push([n, all]));
  assert.deepEqual(seen.at(-1), [7, 7]);
  assert.ok(seen.every(([n], i) => i === 0 || n >= seen[i - 1][0]), '진행은 줄지 않는다');
  assert.equal((await createStore(files, env).check()).need, 0);
  s.serve();
  assert.equal(await (await env.fetch(at('v1.pck'))).text(), 'aaabbaaac');
  const w = await env.fetch(at('v1.wasm'));
  assert.equal(w.headers.get('content-type'), 'application/wasm');
  assert.equal(await w.text(), 'wasm');
  assert.equal(log.length, 4, '받아 둔 조각으로 답한다');
  await env.fetch(at('other'));
  assert.equal(log.length, 5, '다른 주소는 그대로 내보낸다');
});

test('새 버전은 바뀐 조각만 받고 안 쓰는 조각은 지운다', async () => {
  const caches = fakeCaches();
  await createStore([WASM, pck('aaa', 'bb', 'c')], { caches, fetch: server([]) }).download(() => {});
  caches.box.set(at('knights-old.pck'), new ArrayBuffer(3)); // 조각으로 나누기 전에 받은 파일
  const log = [];
  const s = createStore([WASM, pck('aaa', 'BBBB', 'c')], { caches, fetch: server(log) });
  const { need, kind } = await s.check();
  assert.deepEqual([need, kind], [4, 'update']);
  await s.download(() => {});
  assert.deepEqual(log, ['BBBB']);
  assert.deepEqual(names(caches), ['BBBB', 'aaa', 'c', 'wasm']);
});

test('덜 받은 조각은 남기지 않고, 다시 누르면 남은 것만 받는다', async () => {
  const log = [];
  const broken = new Set(['bb']);
  const caches = fakeCaches();
  const s = createStore([WASM, pck('aaa', 'bb')], { caches, fetch: server(log, broken) });
  await assert.rejects(s.download(() => {}));
  assert.deepEqual(names(caches), ['aaa', 'wasm']);
  assert.equal((await s.check()).kind, 'rest');
  broken.clear();
  log.length = 0;
  await s.download(() => {});
  assert.deepEqual(log, ['bb']);
  assert.equal((await s.check()).need, 0);
});

test('저장 공간을 못 쓰면 이번 한 번은 메모리로', async () => {
  for (const caches of [undefined, fakeCaches(0)]) {
    const env = { caches, fetch: server([]) };
    const s = createStore([WASM, pck('aaa', 'bb')], env);
    await s.download(() => {});
    assert.equal((await s.check()).need, 0);
    s.serve();
    assert.equal(await (await env.fetch(at('v1.pck'))).text(), 'aaabb');
  }
});

test('오다가 멈추면 끊긴 것으로 보고 다시 받을 수 있다', async () => {
  const env = { caches: fakeCaches(), stallMs: 50, fetch: async () => new Response(new ReadableStream({ start: (c) => c.enqueue(new Uint8Array(2)) })) };
  const s = createStore([WASM], env);
  await assert.rejects(s.download(() => {}));
  assert.equal((await s.check()).need, 1);
});

test('받아 둔 조각이 사라졌으면 잘린 파일을 주지 않고 오류를 낸다', async () => {
  const caches = fakeCaches();
  const env = { caches, fetch: server([]) };
  const s = createStore([WASM, pck('aaa', 'bb')], env);
  await s.download(() => {});
  caches.box.delete(part('bb').url);
  s.serve();
  await assert.rejects(env.fetch(at('v1.pck')).then((r) => r.text()));
});
