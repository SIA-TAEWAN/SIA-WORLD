// 크리스마스의꿈을 games/christmas/dist 에 모은다. 게임은 다른 저장소(christmas-dream)에서 빌드해 이 저장소의 릴리스에 올린다:
// release.json 의 주소에서 받아 SHA-256 이 같을 때만 쓴다.
//   GAME_TAR=<파일> npm run build   릴리스에 올리기 전에 내 컴퓨터에서 확인할 때 (SHA-256 은 똑같이 본다)
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { makePage } from './page.mjs';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const sha = (d) => crypto.createHash('sha256').update(d).digest('hex');
const { url, sha256 } = JSON.parse(fs.readFileSync(path.join(ROOT, 'release.json'), 'utf8'));

let tar;
if (process.env.GAME_TAR) tar = fs.readFileSync(process.env.GAME_TAR);
else {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`게임 파일을 받지 못했어요 (${res.status}) ${url}`);
  tar = Buffer.from(await res.arrayBuffer());
}
if (sha(tar) !== sha256) throw new Error(`게임 파일의 SHA-256 이 release.json 과 달라요\n  받은 것 ${sha(tar)}\n  적힌 것 ${sha256}`);

const dist = path.join(ROOT, 'dist');
fs.rmSync(dist, { recursive: true, force: true });
fs.mkdirSync(dist, { recursive: true });
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'christmas-'));
try {
  fs.writeFileSync(path.join(tmp, 'web.tar.gz'), tar);
  execFileSync('tar', ['-xzf', 'web.tar.gz'], { cwd: tmp });
  fs.cpSync(path.join(tmp, 'assets'), path.join(dist, 'assets'), { recursive: true });
  const main = fs.readFileSync(path.join(ROOT, 'src/main.js'));
  const mainJs = `./assets/main-${sha(main).slice(0, 10)}.js`;
  fs.writeFileSync(path.join(dist, mainJs), main);
  const read = (...f) => fs.readFileSync(path.join(...f), 'utf8');
  fs.writeFileSync(path.join(dist, 'index.html'), makePage(read(ROOT, 'index.html'), read(tmp, 'index.html'), mainJs));
} finally {
  fs.rmSync(tmp, { recursive: true, force: true });
}
console.log(`dist 준비 (${sha256.slice(0, 10)})`);
