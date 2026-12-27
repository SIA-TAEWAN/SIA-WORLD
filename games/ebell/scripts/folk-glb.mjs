/**
 * 움직이는 마을 사람 만들기: 뼈대와 동작이 든 GLB (Meshy Animation 결과) → 그림을 뺀 GLB + 512px webp 그림.
 *   node scripts/folk-glb.mjs <원본.glb> src/art/folk/<이름>.anim.glb
 * 동작은 1초에 15장으로 줄이고, 뼈의 회전과 엉덩이 높이만 남긴다 (자리는 게임이 정한다). 동작 이름은 idle 로 바꾼다.
 * three 와 playwright 를 못 찾으면 KIT_ROOT 에 그것들이 깔린 게임 폴더를 준다 (예: 던전 작업 폴더).
 */
import http from 'node:http';
import { readFile, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';

const [src, out] = process.argv.slice(2);
if (!src || !out) throw new Error('쓰는 법: node scripts/folk-glb.mjs <원본.glb> <만들 파일.glb>');
const root = resolve(process.env.KIT_ROOT ?? join(import.meta.dirname, '..')), { chromium } = createRequire(join(root, '../../e2e/package.json'))('playwright');
const page0 = `<script type="importmap">{"imports":{"three":"/three/build/three.module.js","three/addons/":"/three/examples/jsm/"}}</script><script type="module">
import * as T from 'three'; import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'; import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js';
const g = await new GLTFLoader().loadAsync('/one'), scene = g.scene, PX = 512, FPS = 15; let skin; scene.traverse((o) => { if (o.isSkinnedMesh) skin = o; });
{ const c = document.createElement('canvas'); c.width = c.height = PX; const x = c.getContext('2d'); x.imageSmoothingQuality = 'high'; x.drawImage(skin.material.map.image, 0, 0, PX, PX); window.tex = c.toDataURL('image/webp', 0.88).split(',')[1]; }
skin.geometry.deleteAttribute('tangent'); skin.material = new T.MeshStandardMaterial(); skin.name = 'body';
const c = g.animations[0]; c.name = 'idle'; const n = Math.max(2, Math.round(c.duration * FPS) + 1);
c.tracks = c.tracks.filter((t) => t.name.endsWith('.quaternion') || t.name === 'Hips.position').map((t) => {
  const it = t.createInterpolant(), size = t.getValueSize(), times = new Float32Array(n), vals = new Float32Array(n * size);
  for (let i = 0; i < n; i++) { times[i] = (c.duration * i) / (n - 1); vals.set(it.evaluate(times[i]), i * size); }
  if (size === 3) for (let i = 0; i < n; i++) { vals[i * 3] = vals[0]; vals[i * 3 + 2] = vals[2]; }
  return new t.constructor(t.name, times, vals);
});
c.resetDuration(); window.info = [skin.geometry.index.count / 3, skin.skeleton.bones.length, c.duration, c.tracks.length];
const b = await new GLTFExporter().parseAsync(scene, { binary: true, animations: [c] }); let s = ''; const u = new Uint8Array(b); for (let i = 0; i < u.length; i += 32768) s += String.fromCharCode(...u.subarray(i, i + 32768)); window.out = btoa(s);
</script>`;
const srv = http.createServer(async (q, s) => {
  const u = q.url.split('?')[0]; if (u === '/') { s.setHeader('content-type', 'text/html'); return s.end(page0); }
  try { const b = await readFile(u === '/one' ? src : join(root, 'node_modules', u)); s.setHeader('content-type', u.endsWith('.js') ? 'text/javascript' : 'application/octet-stream'); s.end(b); } catch { s.statusCode = 404; s.end(); }
}).listen(0);
const br = await chromium.launch();
try {
  const p = await br.newPage(); p.on('pageerror', (e) => { console.error(e.message); process.exit(1); }); await p.goto(`http://localhost:${srv.address().port}/`);
  await p.waitForFunction('window.out', null, { timeout: 40_000 });
  const b = Buffer.from(await p.evaluate('window.out'), 'base64'); await writeFile(out, b); console.log(out, b.length, 'tris · bones · secs · tracks', (await p.evaluate('window.info')).join(' '));
  const x = Buffer.from(await p.evaluate('window.tex'), 'base64'), img = out.replace(/\.anim\.glb$|\.glb$/, '.webp'); await writeFile(img, x); console.log(img, x.length);
} finally { await br.close(); srv.close(); }
