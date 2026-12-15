import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const read = (f) => fs.readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');

test('release.json: 이 저장소의 릴리스 파일과 SHA-256', () => {
  const r = JSON.parse(read('release.json'));
  assert.match(r.url, /^https:\/\/github\.com\/SIA-TAEWAN\/SIA-WORLD\/releases\/download\/knights-web-\d+\/knights-web\.tar\.gz$/);
  assert.match(r.sha256, /^[0-9a-f]{64}$/);
});

test('접속 인원 채널이 shared/games.js 와 같다', () => {
  const games = read('../../shared/games.js');
  const channel = /enterGame\('([^']+)'/.exec(read('src/main.js'))[1];
  assert.ok(games.includes(`path: 'games/knights/'`) && games.includes(`channels: ['${channel}']`));
});
