/**
 * 움직이는 마을 사람 만들기: 뼈대와 동작이 든 GLB (Meshy Animation 결과) → 그림을 뺀 GLB + 512px webp 그림.
 *   node scripts/folk-glb.mjs src/art/live/<이름>.glb idle=<서 있기.glb> [talk=<말하기.glb>] …
 *     몸은 첫 파일의 것을 쓰고, 파일마다 든 동작 하나를 그 이름으로 담는다 (같은 뼈대로 만든 파일이어야 한다).
 *   node scripts/folk-glb.mjs src/art/live/cat.glb rig=<뼈대만.glb> sway
 *     동작이 없는 네 발 뼈대: 꼬리를 흔들고 고개를 돌리는 서 있기(idle)를 여기서 만들어 담는다.
 * 동작은 1초에 15장으로 줄이고, 뼈의 회전과 엉덩이 높이만 남긴다 (자리는 게임이 정한다).
 * three 와 playwright 를 못 찾으면 KIT_ROOT 에 그것들이 깔린 게임 폴더를 준다 (예: 던전 작업 폴더).
 */
import http from 'node:http';
import { readFile, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';

const [out, ...rest] = process.argv.slice(2), sway = rest.includes('sway'), parts = rest.filter((a) => a.includes('=')).map((a) => [a.slice(0, a.indexOf('=')), a.slice(a.indexOf('=') + 1)]);
if (!out || !parts.length) throw new Error('쓰는 법: node scripts/folk-glb.mjs <만들 파일.glb> idle=<원본.glb> [talk=<원본.glb>] …  |  <만들 파일.glb> rig=<뼈대.glb> sway');
const root = resolve(process.env.KIT_ROOT ?? join(import.meta.dirname, '..')), { chromium } = createRequire(join(root, '../../e2e/package.json'))('playwright');
const page0 = `<script type="importmap">{"imports":{"three":"/three/build/three.module.js","three/addons/":"/three/examples/jsm/"}}</script><script type="module">
import * as T from 'three'; import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'; import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js';
const NAMES = ${JSON.stringify(parts.map((p) => p[0]))}, SWAY = ${sway}, PX = 512, FPS = 15, load = (i) => new GLTFLoader().loadAsync('/src/' + i);
const first = await load(0), scene = first.scene; let skin; scene.traverse((o) => { if (o.isSkinnedMesh) skin = o; });
{ const c = document.createElement('canvas'); c.width = c.height = PX; const x = c.getContext('2d'); x.imageSmoothingQuality = 'high'; x.drawImage(skin.material.map.image, 0, 0, PX, PX); window.tex = c.toDataURL('image/webp', 0.88).split(',')[1]; }
skin.geometry.deleteAttribute('tangent'); skin.material = new T.MeshStandardMaterial(); skin.name = 'body';
const clips = [];
for (let i = 0; i < NAMES.length; i++) {
  const c = (i ? await load(i) : first).animations[0]; if (!c) continue; c.name = NAMES[i]; const n = Math.max(2, Math.round(c.duration * FPS) + 1);
  c.tracks = c.tracks.filter((t) => t.name.endsWith('.quaternion') || /^hips\\.position$/i.test(t.name)).map((t) => {
    const it = t.createInterpolant(), size = t.getValueSize(), times = new Float32Array(n), vals = new Float32Array(n * size);
    for (let k = 0; k < n; k++) { times[k] = (c.duration * k) / (n - 1); vals.set(it.evaluate(times[k]), k * size); }
    if (size === 3) for (let k = 0; k < n; k++) { vals[k * 3] = vals[0]; vals[k * 3 + 2] = vals[2]; }
    return new t.constructor(t.name, times, vals);
  });
  c.resetDuration(); clips.push(c);
}
if (SWAY) {
  // 네 발 뼈대의 서 있기: 6초에 꼬리가 세 번 흔들리고 (끝으로 갈수록 크게, 조금씩 늦게), 고개가 한 번 좌우로 돌고, 몸통이 두 번 숨을 쉰다
  const D = 6, n = D * FPS + 1, tracks = [], q = new T.Quaternion(), e = new T.Euler();
  const add = (bone, f) => { const times = new Float32Array(n), vals = new Float32Array(n * 4); for (let k = 0; k < n; k++) { const t = (D * k) / (n - 1); times[k] = t; const [x, y, z] = f((t / D) * Math.PI * 2); q.copy(bone.quaternion).multiply(new T.Quaternion().setFromEuler(e.set(x, y, z))); q.toArray(vals, k * 4); } tracks.push(new T.QuaternionKeyframeTrack(bone.name + '.quaternion', times, vals)); };
  const tail = skin.skeleton.bones.filter((b) => /^tail/i.test(b.name)), depth = (b) => { let d = 0; for (let p = b.parent; p; p = p.parent) d++; return d; }; tail.sort((a, b) => depth(a) - depth(b));
  tail.forEach((b, i) => add(b, (a) => [0, 0, 0.16 * (0.5 + i * 0.35) * Math.sin(a * 3 - i * 0.55)]));
  for (const b of skin.skeleton.bones) { if (/^neck/i.test(b.name)) add(b, (a) => [0.03 * Math.sin(a * 2), 0.16 * Math.sin(a), 0]); else if (/^head$/i.test(b.name)) add(b, (a) => [0, 0.2 * Math.sin(a - 0.5), 0.05 * Math.sin(a * 2)]); else if (/^chest$/i.test(b.name)) add(b, (a) => [0.018 * Math.sin(a * 2), 0, 0]); }
  clips.push(new T.AnimationClip('idle', D, tracks));
}
window.info = [skin.geometry.index.count / 3, skin.skeleton.bones.length, clips.map((c) => c.name + ' ' + c.duration.toFixed(1) + 's ' + c.tracks.length).join(' · ')];
const b = await new GLTFExporter().parseAsync(scene, { binary: true, animations: clips }); let s = ''; const u = new Uint8Array(b); for (let i = 0; i < u.length; i += 32768) s += String.fromCharCode(...u.subarray(i, i + 32768)); window.out = btoa(s);
</script>`;
const srv = http.createServer(async (q, s) => {
  const u = q.url.split('?')[0]; if (u === '/') { s.setHeader('content-type', 'text/html'); return s.end(page0); }
  try { const b = await readFile(u.startsWith('/src/') ? parts[Number(u.slice(5))][1] : join(root, 'node_modules', u)); s.setHeader('content-type', u.endsWith('.js') ? 'text/javascript' : 'application/octet-stream'); s.end(b); } catch { s.statusCode = 404; s.end(); }
}).listen(0);
const br = await chromium.launch();
try {
  const p = await br.newPage(); p.on('pageerror', (e) => { console.error(e.message); process.exit(1); }); await p.goto(`http://localhost:${srv.address().port}/`);
  await p.waitForFunction('window.out', null, { timeout: 60_000 });
  const b = Buffer.from(await p.evaluate('window.out'), 'base64'); await writeFile(out, b); console.log(out, b.length, 'tris · bones · clips', (await p.evaluate('window.info')).join(' | '));
  const x = Buffer.from(await p.evaluate('window.tex'), 'base64'), img = out.replace(/\.glb$/, '.webp'); await writeFile(img, x); console.log(img, x.length);
} finally { await br.close(); srv.close(); }
