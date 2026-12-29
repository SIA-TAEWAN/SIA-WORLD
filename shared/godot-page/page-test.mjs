// 혼자 하는 Godot 게임 페이지(shared/godot-page 를 쓰는 games/<폴더>)의 공용 점검. 게임의 tests/page.test.mjs 에서:
//   testPage(import.meta.url, 'castle', 'escape')   (폴더, 로비 묶음 id)
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createStore } from '../../games/knights/src/download.js';

export function testPage(here, dir, group) {
  const read = (f) => fs.readFileSync(new URL(`../${f}`, here), 'utf8');
  const game = JSON.parse(read('game.json'));

  test('release.json: 이 저장소의 릴리스 파일과 SHA-256', () => {
    const r = JSON.parse(read('release.json'));
    assert.match(r.url, new RegExp(`^https://github\\.com/SIA-TAEWAN/SIA-WORLD/releases/download/${game.file}-web-\\d+/${game.file}-web\\.tar\\.gz$`));
    assert.match(r.sha256, /^[0-9a-f]{64}$/);
  });

  test('접속 인원 채널이 shared/games.js 와 같고, 랭킹 · 해피코인이 없다', () => {
    const games = read('../../shared/games.js');
    const row = games.slice(games.indexOf(`path: 'games/${dir}/'`)).split('\n')[0];
    assert.ok(row.includes(`channels: ['${game.channel}']`));
    assert.ok(row.includes('tabs: [], plays: []'));
  });

  test('나가기 · 나중에는 로비의 그 묶음으로 간다', () => {
    assert.equal(read('index.html').split(`href="../../index.html#g=${group}"`).length - 1, 2);
    assert.match(read('../../shared/games.js'), new RegExp(`id: '${group}'.*games: \\[[^\\]]*'${dir}'`));
  });

  test('조각은 이 게임의 칸에만 넣고, 다른 게임의 칸은 건드리지 않는다', async () => {
    const root = new URL('../../games/', import.meta.url);
    const others = fs.readdirSync(root).filter((d) => d !== dir && fs.existsSync(new URL(`${d}/game.json`, root)))
      .map((d) => JSON.parse(fs.readFileSync(new URL(`${d}/game.json`, root), 'utf8')).box);
    assert.ok(!['knights-files', ...others].includes(game.box), '칸 이름이 다른 게임과 같다');
    const boxes = new Map([['knights-files', new Map([['https://x.test/old', 'k']])]]);
    const caches = { open: async (name) => {
      if (!boxes.has(name)) boxes.set(name, new Map());
      const m = boxes.get(name);
      return { match: async (u) => (m.has(u) ? new Response(m.get(u)) : undefined), put: async (u, r) => { m.set(u, await r.text()); }, delete: async (u) => m.delete(u.url ?? u), keys: async () => [...m.keys()].map((url) => ({ url })) };
    } };
    const files = [{ url: 'https://x.test/a.pck', type: 'x/y', parts: [{ url: 'https://x.test/p1', size: 3, wire: 3 }] }];
    const store = createStore(files, { caches, fetch: async () => new Response('abc') }, game.box);
    await store.download(() => {});
    assert.deepEqual([...boxes.get(game.box).keys()], ['https://x.test/p1']);
    assert.equal(boxes.get('knights-files').size, 1);
    assert.equal((await store.check()).need, 0);
  });

  test('여는 페이지 코드가 문법에 맞다 (번들러가 없어 빌드가 잡아 주지 않는다)', () => {
    execFileSync(process.execPath, ['--check', fileURLToPath(new URL('main.js', import.meta.url))]);
  });
}
