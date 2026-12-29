// 소스가 비공개 저장소에 있는 게임(엘리멘탈 5개)의 완성본을 받아 dist/ 에 푼다. 게임 폴더에서 npm run build 로 돈다.
//   games/<게임>/release.json 의 주소(이 저장소의 릴리스, 또는 builds 브랜치의 커밋 하나)에서 받고, SHA-256 이 같을 때만 쓴다.
//   BUILD_TAR=<내려받은 파일> npm run build   릴리스에 올리기 전에 내 컴퓨터에서 확인할 때 (SHA-256 은 똑같이 본다)
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';

const dir = process.cwd();
const game = path.basename(dir);
const { url, sha256 } = JSON.parse(fs.readFileSync(path.join(dir, 'release.json'), 'utf8'));

async function download() {
  for (let t = 1; ; t++) {
    try {
      const res = await fetch(url);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return Buffer.from(await res.arrayBuffer());
    } catch (e) {
      if (t === 3) throw new Error(`${game} 완성본을 받지 못했어요 (${e.message}) ${url}`);
      await new Promise((r) => setTimeout(r, 5000 * t));
    }
  }
}
const tar = process.env.BUILD_TAR ? fs.readFileSync(process.env.BUILD_TAR) : await download();
const got = crypto.createHash('sha256').update(tar).digest('hex');
if (got !== sha256) throw new Error(`${game} 완성본의 SHA-256 이 release.json 과 달라요\n  받은 것 ${got}\n  적힌 것 ${sha256}`);

const dist = path.join(dir, 'dist');
fs.rmSync(dist, { recursive: true, force: true });
fs.mkdirSync(dist);
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'build-'));
try {
  fs.writeFileSync(path.join(tmp, 'web.tar.gz'), tar);
  execFileSync('tar', ['-xzf', path.join(tmp, 'web.tar.gz'), '-C', dist, '--no-same-owner']);
} finally {
  fs.rmSync(tmp, { recursive: true, force: true });
}
// check-games.mjs 가 소스로 보던 것을 완성본으로 본다: 앱(PWA) 머리말, 소스가 섞이지 않았는지
const html = fs.readFileSync(path.join(dist, 'index.html'), 'utf8');
if (!html.includes('shared/pwa.js') || !html.includes('manifest.webmanifest')) throw new Error(`${game}: index.html 에 PWA 머리말(manifest · shared/pwa.js)이 없어요`);
const leak = fs.readdirSync(dist, { recursive: true }).filter((f) => /\.(ts|map|md)$/.test(f));
if (leak.length) throw new Error(`${game}: 완성본에 소스가 섞였어요 (${leak.slice(0, 3).join(', ')})`);
console.log(`${game} dist 준비 (${got.slice(0, 10)})`);
