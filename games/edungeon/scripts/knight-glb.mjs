/**
 * 기사 GLB 만들기: Meshy 가 동작마다 따로 준 파일(idle · run · atk)을 뼈대 하나 · 동작 셋인 파일로 합치고 가볍게 줄인다.
 *   node scripts/knight-glb.mjs <원본 폴더> <만들 파일.glb>     (e2e 폴더의 playwright 를 쓴다)
 * 하는 일: 그림을 1024px webp 파일로 빼냄 · 엉덩이의 앞뒤좌우 이동을 뺌(자리는 게임이 정한다) · 쓰지 않는 트랙을 버림
 */
import http from 'node:http';
import { readFile, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';

const [src, out] = process.argv.slice(2);
if (!src || !out) throw new Error('쓰는 법: node scripts/knight-glb.mjs <원본 폴더> <만들 파일.glb>');
const root = resolve(import.meta.dirname, '..'), { chromium } = createRequire(join(root, '../../e2e/package.json'))('playwright');
const page0 = `<script type="importmap">{"imports":{"three":"/three/build/three.module.js","three/addons/":"/three/examples/jsm/"}}</script><script type="module">
import * as T from 'three'; import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'; import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js';
const L = new GLTFLoader(), names = ['idle', 'run', 'atk'], all = await Promise.all(names.map((n) => L.loadAsync('/src/' + n + '.glb'))), scene = all[0].scene;
const clips = all.map((g, i) => {
  const c = g.animations[0]; c.name = names[i];
  c.tracks = c.tracks.filter((t) => t.name.endsWith('.quaternion') || t.name === 'Hips.position');
  const p = c.tracks.find((t) => t.name === 'Hips.position'); for (let k = 0; k < p.values.length; k += 3) { p.values[k] = 0; p.values[k + 2] = 0; }
  if (names[i] === 'atk') { c.tracks.forEach((t) => t.trim(0, 2.95)); c.resetDuration(); }
  return c.optimize();
});
scene.traverse((o) => { if (!o.isMesh) return; const m = o.material, c = document.createElement('canvas'); c.width = c.height = 1024; const x = c.getContext('2d'); x.imageSmoothingQuality = 'high'; x.drawImage(m.map.image, 0, 0, 1024, 1024);
  window.tex = c.toDataURL('image/webp', 0.9).split(',')[1]; o.geometry.deleteAttribute('tangent'); o.material = new T.MeshStandardMaterial(); o.name = 'body'; });
const b = await new GLTFExporter().parseAsync(scene, { binary: true, animations: clips });
let s = ''; const u = new Uint8Array(b); for (let i = 0; i < u.length; i += 32768) s += String.fromCharCode(...u.subarray(i, i + 32768)); window.out = btoa(s);
</script>`;
const srv = http.createServer(async (q, s) => {
  const u = q.url.split('?')[0]; if (u === '/') { s.setHeader('content-type', 'text/html'); return s.end(page0); }
  try { const b = await readFile(u.startsWith('/src/') ? join(src, u.slice(5)) : join(root, 'node_modules', u)); s.setHeader('content-type', u.endsWith('.js') ? 'text/javascript' : 'application/octet-stream'); s.end(b); } catch { s.statusCode = 404; s.end(); }
}).listen(0);
const br = await chromium.launch();
try {
  const p = await br.newPage(); p.on('pageerror', (e) => console.error(e.message)); await p.goto(`http://localhost:${srv.address().port}/`);
  await p.waitForFunction('window.out', null, { timeout: 40_000 }); const b = Buffer.from(await p.evaluate('window.out'), 'base64'); const x = Buffer.from(await p.evaluate('window.tex'), 'base64'), img = out.replace(/\.glb$/, '.webp'); await writeFile(out, b); await writeFile(img, x); console.log(out, b.length, img, x.length);
} finally { await br.close(); srv.close(); }
