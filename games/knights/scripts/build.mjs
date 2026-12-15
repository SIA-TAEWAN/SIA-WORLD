// 엘리멘탈 나이츠 브라우저판을 dist/ 에 모은다. 게임(Godot 웹 빌드)은 다른 저장소에서 만들어 이 저장소의 릴리스에 올린다:
// 크고(84MB) 자주 바뀌어 git 에 넣지 않는다. release.json 의 주소에서 받아 SHA-256 이 같을 때만 쓴다.
//   KNIGHTS_TAR=<내려받은 파일> npm run build   릴리스에 올리기 전에 내 컴퓨터에서 확인할 때 (SHA-256 은 똑같이 본다)
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import zlib from 'node:zlib';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const FILES = ['js', 'wasm', 'pck', 'audio.worklet.js', 'audio.position.worklet.js'];
const { url, sha256 } = JSON.parse(fs.readFileSync(path.join(ROOT, 'release.json'), 'utf8'));

let tar;
if (process.env.KNIGHTS_TAR) tar = fs.readFileSync(process.env.KNIGHTS_TAR);
else {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`게임 파일을 받지 못했어요 (${res.status}) ${url}`);
  tar = Buffer.from(await res.arrayBuffer());
}
const got = crypto.createHash('sha256').update(tar).digest('hex');
if (got !== sha256) throw new Error(`게임 파일의 SHA-256 이 release.json 과 달라요\n  받은 것 ${got}\n  적힌 것 ${sha256}`);

const dist = path.join(ROOT, 'dist');
fs.rmSync(dist, { recursive: true, force: true });
fs.mkdirSync(path.join(dist, 'assets'), { recursive: true });
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'knights-'));
try {
  fs.writeFileSync(path.join(tmp, 'web.tar.gz'), tar);
  execFileSync('tar', ['-xzf', 'web.tar.gz'], { cwd: tmp });
  // 이름에 해시를 붙인다: 서비스 워커(sw.js)가 assets/이름-해시.확장자 는 한 번만 받는다
  const name = `knights-${sha256.slice(0, 10)}`;
  const sizes = {};
  for (const f of FILES) {
    const to = `assets/${name}.${f}`;
    fs.copyFileSync(path.join(tmp, `knights.${f}`), path.join(dist, to));
    sizes[to] = fs.statSync(path.join(dist, to)).size;
  }
  // 다운로드 창에 보일 크기: wasm 은 GitHub Pages 가 gzip 으로 보낸다
  const wire = { wasm: zlib.gzipSync(fs.readFileSync(path.join(tmp, 'knights.wasm'))).length, pck: sizes[`assets/${name}.pck`] };
  const hash = (f) => crypto.createHash('sha256').update(fs.readFileSync(path.join(ROOT, 'src', f))).digest('hex').slice(0, 10);
  const named = (f) => f.replace(/\.(\w+)$/, `-${hash(f)}.$1`);
  for (const f of ['main.js', 'download.js', 'style.css', 'cover.webp']) fs.copyFileSync(path.join(ROOT, 'src', f), path.join(dist, 'assets', named(f)));
  let html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  for (const f of ['main.js', 'download.js', 'style.css', 'cover.webp']) html = html.replaceAll(`./src/${f}`, `./assets/${named(f)}`);
  html = html.replace('__GAME__', JSON.stringify({ exe: `assets/${name}`, sizes, wire }));
  fs.writeFileSync(path.join(dist, 'index.html'), html);
} finally {
  fs.rmSync(tmp, { recursive: true, force: true });
}
console.log(`dist 준비 (${got.slice(0, 10)})`);
