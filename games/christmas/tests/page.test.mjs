import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { makePage } from '../page.mjs';

const read = (f) => fs.readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');
const GAME = `<!doctype html><html><head><link rel="manifest" href="./manifest.webmanifest" />
<style>#game { inset: 0; }</style>
<script type="module" crossorigin src="./assets/index-Ab_1.js"></script>
<link rel="stylesheet" crossorigin href="./assets/index-Cd-2.css"></head>
<body><div id="game"></div><div id="rotate">$& 돌려</div></body></html>`;

test('release.json: 이 저장소의 릴리스 파일과 SHA-256', () => {
  const r = JSON.parse(read('release.json'));
  assert.match(r.url, /^https:\/\/github\.com\/SIA-TAEWAN\/SIA-WORLD\/releases\/download\/christmas-web-\d+\/christmas-web\.tar\.gz$/);
  assert.match(r.sha256, /^[0-9a-f]{64}$/);
});

test('접속 인원 채널이 shared/games.js 와 같고, 랭킹 · 해피코인이 없고, 나가기는 그 묶음으로 간다', () => {
  const games = read('../../shared/games.js');
  const row = games.slice(games.indexOf("path: 'games/christmas/'")).split('\n')[0];
  assert.ok(row.includes("channels: ['christmas-lobby']") && read('src/main.js').includes("'christmas-lobby'"));
  assert.ok(row.includes('tabs: [], plays: []'));
  assert.match(games, /id: 'love'.*games: \[[^\]]*'christmas'/);
  assert.ok(read('index.html').includes('href="../../index.html#g=love"'));
});

test('게임 페이지에서 스타일 · 본문만 가져오고, 코드는 로그인 뒤에 불러오게 주소만 넘긴다', () => {
  const html = makePage(read('index.html'), GAME, './assets/main-x.js');
  assert.ok(html.includes('#game { inset: 0; }') && html.includes('<div id="rotate">$& 돌려</div>'));
  assert.ok(html.includes('href="./assets/index-Cd-2.css"') && html.includes('data-game="assets/index-Ab_1.js"'));
  assert.ok(!html.includes('src="./assets/index-Ab_1.js"'));
  assert.deepEqual([...html.matchAll(/<link rel="manifest" href="([^"]+)"/g)].map((m) => m[1]), ['../../manifest.webmanifest']);
  assert.ok(!/__GAME__|<!--GAME_|\.\/src\//.test(html));
});

test('게임 페이지 모양이 달라지면 빌드가 멈춘다', () => {
  assert.throws(() => makePage(read('index.html'), GAME.replace('<style>', '<style media="x">'), 'm.js'), /스타일/);
});

test('여는 페이지 코드가 문법에 맞다 (번들러가 없어 빌드가 잡아 주지 않는다)', () => {
  execFileSync(process.execPath, ['--check', fileURLToPath(new URL('../src/main.js', import.meta.url))]);
});
