/**
 * 기사 GLB 만들기 (e2e 폴더의 playwright 를 쓴다)
 *   node scripts/knight-glb.mjs body  <뼈대 붙은 모델.glb> <만들 파일.glb>   몸 하나 + 1024px webp 그림 (동작 없음)
 *   node scripts/knight-glb.mjs moves <동작 파일 폴더> <만들 파일.glb>       모두가 같이 쓰는 동작 (몸 없이 뼈대와 동작만. 뼈대가 다른 원본은 idle 의 뼈대로 옮긴다)
 *   node scripts/knight-glb.mjs still  <뼈대 없는 모델.glb> <만들 파일.glb>  보스: 모양 + 1024px webp 그림. 뼈는 게임이 심는다 (boss3d.ts)
 *   node scripts/knight-glb.mjs mob    <뼈대 없는 모델.glb> <만들 파일.glb>  몬스터 · 소품: still 과 같고 그림이 512px. 삼각형이 4,400을 넘으면 거기까지 줄인다 (mob3d.ts)
 *   node scripts/knight-glb.mjs kit    <묶음 모델.glb> <묶음 이름.webp> 이름:x,y,z ...  소품 묶음을 낱개로: 이어진 덩어리를 가장 가까운 자리로 나눠 prop-이름.glb 로 (그림 하나를 같이 쓴다, prop3d.ts)
 * 두 파일 모두 뼈를 '살을 붙인 자세'로 되돌려 담는다: 게임이 두 자세의 차이로 동작을 옮긴다 (hero3d.ts).
 * 동작에서는 쓰는 구간만 남기고, 엉덩이의 앞뒤좌우 이동을 뺀다(자리는 게임이 정한다).
 */
import http from 'node:http';
import { readFile, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';

const [mode, src, out, ...spots] = process.argv.slice(2);
if (!['body', 'moves', 'still', 'mob', 'kit'].includes(mode) || !src || !out) throw new Error('쓰는 법: node scripts/knight-glb.mjs body|moves|still|mob|kit <원본> <만들 파일.glb>');
const root = resolve(import.meta.dirname, '..'), { chromium } = createRequire(join(root, '../../e2e/package.json'))('playwright');
const page0 = `<script type="importmap">{"imports":{"three":"/three/build/three.module.js","three/addons/":"/three/examples/jsm/"}}</script><script type="module">
import * as T from 'three'; import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'; import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js';
const L = new GLTFLoader(), CUT = { idle: [0, 99], run: [0, 99], atk: [0, 2.95], hit: [0.3, 1.1], dead: [1.2, 2.75], charge: [0.9, 1.7], thrust: [0.5, 1.15], ult: [0.6, 1.9], bow: [1.9, 4.1], roll: [0.35, 1.83], cast: [0.35, 1.3], ritual: [0.3, 2.4] }, body = ${mode !== 'moves'}, still = ${['still', 'mob', 'kit'].includes(mode)}, KIT = ${JSON.stringify(spots.map((x) => [x.split(':')[0], x.split(':')[1].split(',').map(Number)]))}, PX = ${mode === 'mob' ? 512 : 1024}, MOB = ${mode === 'mob'};
const all = body ? [await L.loadAsync('/one')] : await Promise.all(Object.keys(CUT).map((n) => L.loadAsync('/src/' + n + '.glb'))), scene = all[0].scene;
scene.updateMatrixWorld(true); const bind = {}; let skin; scene.traverse((o) => { if (still && o.isMesh) { skin = o; o.updateMatrixWorld(true); o.geometry.applyMatrix4(o.matrixWorld); } if (o.isSkinnedMesh) { skin = o; o.skeleton.bones.forEach((x, i) => (bind[x.name] = o.skeleton.boneInverses[i].clone().invert())); } });
if (!still) for (const x of skin.skeleton.bones) { const p = bind[x.parent.name] ?? x.parent.matrixWorld; p.clone().invert().multiply(bind[x.name]).decompose(x.position, x.quaternion, x.scale); }
// 살 붙인 자세의 뼈 각도(전체) · 엉덩이 높이
const restOf = (sc) => { const r = {}; let sk; sc.updateMatrixWorld(true); sc.traverse((o) => { if (o.isSkinnedMesh) sk = o; }); sk.skeleton.bones.forEach((x, i) => { const m = sk.skeleton.boneInverses[i].clone().invert(), q = new T.Quaternion(), p = new T.Vector3(); m.decompose(p, q, new T.Vector3()); r[x.name] = q; }); const h = sk.skeleton.bones.find((x) => x.name === 'Hips'); r[h.parent.name] ??= h.parent.getWorldQuaternion(new T.Quaternion()); return { q: r, y: h.position.y, up: Object.fromEntries(sk.skeleton.bones.map((x) => [x.name, x.parent.name])) }; };
const base = body ? null : restOf(scene);
const clips = body ? [] : all.map((g, i) => {
  const c = g.animations[0], n = (c.name = Object.keys(CUT)[i]);
  c.tracks = c.tracks.filter((t) => t.name.endsWith('.quaternion') || t.name === 'Hips.position');
  const p = c.tracks.find((t) => t.name === 'Hips.position'); for (let k = 0; k < p.values.length; k += 3) { p.values[k] = 0; p.values[k + 2] = 0; }
  const me = restOf(g.scene), q = new T.Quaternion();
  if (i) for (const t of c.tracks) {
    if (t === p) { for (let k = 1; k < t.values.length; k += 3) t.values[k] *= base.y / me.y; continue; }
    const b = t.name.slice(0, t.name.lastIndexOf('.')), u = me.up[b]; if (!u || !base.q[u] || !me.q[u]) continue;
    const pre = base.q[u].clone().invert().multiply(me.q[u]), post = me.q[b].clone().invert().multiply(base.q[b]);
    for (let k = 0; k < t.values.length; k += 4) { q.fromArray(t.values, k).premultiply(pre).multiply(post); q.toArray(t.values, k); }
  }
  c.tracks.forEach((t) => t.trim(...CUT[n])); c.resetDuration(); return c.optimize();
});
if (body) { const m = skin.material, c = document.createElement('canvas'); c.width = c.height = PX; const x = c.getContext('2d'); x.imageSmoothingQuality = 'high'; x.drawImage(m.map.image, 0, 0, PX, PX);
  window.tex = c.toDataURL('image/webp', 0.9).split(',')[1]; skin.geometry.deleteAttribute('tangent'); skin.material = new T.MeshStandardMaterial(); skin.name = 'body'; } else skin.removeFromParent();
const b64 = (b) => { let s = ''; const u = new Uint8Array(b); for (let i = 0; i < u.length; i += 32768) s += String.fromCharCode(...u.subarray(i, i + 32768)); return btoa(s); };
if (KIT.length) {
  const g = skin.geometry, p = g.attributes.position, ix = g.index.array, par = Array.from({ length: p.count }, (_, i) => i), key = new Map(), find = (x) => { while (par[x] !== x) x = par[x] = par[par[x]]; return x; };
  for (let i = 0; i < p.count; i++) { const k = [p.getX(i), p.getY(i), p.getZ(i)].map((v) => v.toFixed(4)).join(); if (key.has(k)) par[find(i)] = find(key.get(k)); else key.set(k, i); }
  for (let i = 0; i < ix.length; i += 3) { par[find(ix[i + 1])] = find(ix[i]); par[find(ix[i + 2])] = find(ix[i]); }
  const box = new Map(), V = new T.Vector3(), own = new Map(); for (const i of ix) { const r = find(i); if (!box.has(r)) box.set(r, new T.Box3()); box.get(r).expandByPoint(V.fromBufferAttribute(p, i)); }
  for (const [r, b] of box) { b.getCenter(V); own.set(r, KIT.map(([, c], i) => [V.distanceTo(new T.Vector3(...c)), i]).sort((a, b) => a[0] - b[0])[0][1]); }
  window.kit = []; for (let n = 0; n < KIT.length; n++) {
    const at = new Map(), idx = [], o = new T.BufferGeometry(); for (const i of ix) if (own.get(find(i)) === n) { if (!at.has(i)) at.set(i, at.size); idx.push(at.get(i)); }
    for (const k of ['position', 'normal', 'uv']) { const a = g.attributes[k], v = new Float32Array(at.size * a.itemSize); for (const [i, j] of at) for (let c = 0; c < a.itemSize; c++) v[j * a.itemSize + c] = a.getComponent(i, c); o.setAttribute(k, new T.BufferAttribute(v, a.itemSize)); }
    o.setIndex(idx); window.kit.push([KIT[n][0], b64(await new GLTFExporter().parseAsync(new T.Mesh(o, skin.material), { binary: true })), idx.length / 3]);
  }
}
if (MOB && skin.geometry.index.count > 3 * 4400) { // 이음새(그림이 나뉜 곳)와 결을 지키며 줄이고, 안 쓰는 점을 버린다
  const { MeshoptSimplifier: S } = await import('/meshoptimizer/meshopt_simplifier.module.js'); await S.ready; S.useExperimentalFeatures = true; const g = skin.geometry, { position: p, normal: n, uv } = g.attributes, at = new Float32Array(p.count * 5);
  for (let i = 0; i < p.count; i++) at.set([n.getX(i), n.getY(i), n.getZ(i), uv.getX(i), uv.getY(i)], i * 5);
  const pos = new Float32Array(p.count * 3); for (let i = 0; i < p.count; i++) pos.set([p.getX(i), p.getY(i), p.getZ(i)], i * 3);
  const [ix] = S.simplifyWithAttributes(new Uint32Array(g.index.array), pos, 3, at, 5, [0.4, 0.4, 0.4, 0.8, 0.8], null, 4400 * 3, 0.05), [map, cnt] = S.compactMesh(ix), o = new T.BufferGeometry();
  for (const k of ['position', 'normal', 'uv']) { const a = g.attributes[k], v = new Float32Array(cnt * a.itemSize); map.forEach((j, i) => { if (j !== 0xffffffff) for (let c = 0; c < a.itemSize; c++) v[j * a.itemSize + c] = a.getComponent(i, c); }); o.setAttribute(k, new T.BufferAttribute(v, a.itemSize)); }
  o.setIndex([...ix]); skin.geometry = o;
}
const b = await new GLTFExporter().parseAsync(still ? new T.Mesh(skin.geometry, skin.material) : scene, { binary: true, animations: clips });
window.out = b64(b);
</script>`;
const srv = http.createServer(async (q, s) => {
  const u = q.url.split('?')[0]; if (u === '/') { s.setHeader('content-type', 'text/html'); return s.end(page0); }
  try { const b = await readFile(u === '/one' ? src : u.startsWith('/src/') ? join(src, u.slice(5)) : join(root, 'node_modules', u)); s.setHeader('content-type', u.endsWith('.js') ? 'text/javascript' : 'application/octet-stream'); s.end(b); } catch { s.statusCode = 404; s.end(); }
}).listen(0);
const br = await chromium.launch();
try {
  const p = await br.newPage(); p.on('pageerror', (e) => { console.error(e.message); process.exit(1); }); await p.goto(`http://localhost:${srv.address().port}/`);
  await p.waitForFunction('window.out', null, { timeout: 40_000 }); 
  if (mode === 'kit') { for (const [n, d, k] of await p.evaluate('window.kit')) { const f = join(out, '..', `prop-${n}.glb`), b = Buffer.from(d, 'base64'); await writeFile(f, b); console.log(f, b.length, k); } }
  else { const b = Buffer.from(await p.evaluate('window.out'), 'base64'); await writeFile(out, b); console.log(out, b.length); }
  if (mode !== 'moves') { const x = Buffer.from(await p.evaluate('window.tex'), 'base64'), img = out.replace(/\.glb$/, '.webp'); await writeFile(img, x); console.log(img, x.length); }
} finally { await br.close(); srv.close(); }
