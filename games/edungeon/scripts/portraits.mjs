/**
 * 창에 넣는 그림(기사 얼굴 · 보스 · 거점 사람 · 심연 입구)을 게임 모델로 찍어 src/art/pic-*.webp 로 만든다.
 * 모델을 바꾸면 다시 돌린다: 개발 서버를 켜고 `node scripts/portraits.mjs [주소]`
 */
import { createRequire } from 'node:module';
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
const { chromium } = createRequire(new URL('../../../e2e/package.json', import.meta.url))('playwright');
const base = process.argv[2] ?? 'http://localhost:5323/games/edungeon/', out = fileURLToPath(new URL('../src/art/', import.meta.url));
const br = await chromium.launch({ args: ['--use-angle=d3d11', '--enable-gpu'] }), p = await br.newPage({ viewport: { width: 400, height: 700 } });
p.on('pageerror', (e) => console.log('오류', e.message));
await p.addInitScript(() => performance.setResourceTimingBufferSize(3000)); // 아래 mod() 가 기록에서 주소를 찾는다 (기본 250개로는 모자란다)
await p.goto(base + '?local=1&reset=1&lv=16&clear=4'); await p.waitForFunction(() => window.__ed?.view);
const pics = await p.evaluate(async () => {
  // 게임이 이미 읽은 모듈을 그대로 쓴다 (주소 뒤의 ?t= 까지 같아야 같은 모듈)
  const url = (s) => performance.getEntriesByType('resource').map((r) => r.name).filter((n) => n.includes(s)).pop(), mod = (s) => import(/* @vite-ignore */ url(s));
  const T = await mod('deps/three.js'), M = await mod('src/gfx/models.ts'), H = await mod('src/gfx/hero3d.ts'), D = await mod('src/gfx/boss3d.ts');
  const gl = new T.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true }); gl.toneMapping = T.NeutralToneMapping; gl.toneMappingExposure = 1.1; gl.shadowMap.enabled = true;
  const shot = async (o, w, h, [cx, cy, view, yaw, pitch], q = 0.86) => {
    const s = new T.Scene(), sun = new T.DirectionalLight('#fff4e0', 3), back = new T.DirectionalLight('#ffb070', 1.6); sun.position.set(-5, 9, 8); back.position.set(6, 5, -6); s.add(new T.HemisphereLight('#ffffff', '#5a4650', 1.7), sun, back, o); o.rotation.y = yaw;
    const a = w / h, cam = new T.OrthographicCamera((-view * a) / 2, (view * a) / 2, view / 2, -view / 2, 0.1, 80), t = new T.Vector3(cx, cy, 0); cam.position.set(cx, cy + Math.sin(pitch) * 30, Math.cos(pitch) * 30); cam.lookAt(t);
    gl.setSize(w, h, false); gl.render(s, cam); const b = await new Promise((r) => gl.domElement.toBlob(r, 'image/webp', q)), u = new Uint8Array(await b.arrayBuffer()); let x = ''; for (const c of u) x += String.fromCharCode(c); return btoa(x);
  };
  // 3D 파일을 다 받은 뒤에 찍는다 (받는 동안은 코드 모양이 서 있다)
  const P = await mod('src/gfx/prop3d.ts'); await Promise.all(Object.keys(P.PROPS).map((n) => new Promise((ok) => { if (P.loadProp(n, ok)) ok(); })));
  const r = {}, w0 = window.__ed.w;
  for (const e of ['fire', 'water', 'wind', 'earth', 'lightning', 'dark']) for (const sex of ['m', 'f']) {
    const m = await new Promise((ok) => { const n = H.loadHero(e, sex, () => ok(H.loadHero(e, sex, () => 0))); if (n) ok(n); }), k = new H.Hero3D(e, m, sex), w = Object.create(w0, { elem: { value: e }, hero: { value: { ...w0.hero, x: 0, z: 0, dir: 0 } } });
    for (let i = 0; i < 40; i++) k.pose(w, 1 / 30); const g = new T.Group(); g.add(k.root); k.root.updateMatrixWorld(true); const at = k.root.getObjectByName('Head').getWorldPosition(new T.Vector3()); k.root.position.x -= at.x; r[`hero-${e}-${sex}`] = await shot(g, 256, 256, [0, at.y + 0.12, 1.35, 0.35, 0.36], 0.9);
  }
  const B = [[0.1, 2.35, 5.4], [0, 1.75, 4.1], [0, 1.95, 4.6], [0, 2.1, 4.7], [0, 2.4, 5.4]]; for (let i = 0; i < 5; i++) { const b = await new Promise((ok) => { const n = D.loadBoss(i, () => ok(D.loadBoss(i, () => 0))); if (n) ok(n); }); r['boss-' + i] = await shot(b.root, 640, 440, [...B[i], -0.45, 0.24]); }
  // 펫과 알
  for (let i = 0; i < 5; i++) for (const c of [0, 1]) { const b = await new Promise((ok) => { const n = D.loadPal(i, !!c, () => ok(D.loadPal(i, !!c, () => 0))); if (n) ok(n); }), bx = new T.Box3().setFromObject(b.root), h = Math.max(bx.max.y - bx.min.y, (bx.max.x - bx.min.x) * 0.9); r[`pet-${i}${c ? 'r' : ''}`] = await shot(b.root, 288, 288, [0, (bx.max.y + bx.min.y) / 2, h * 1.24, -0.45, 0.2], 0.9); }
  const EGG = [['#ffb04a', '#fff0c0', '#d8452a'], ['#5fc0f5', '#e2f7ff', '#ffcf4a'], ['#c9e8f7', '#ffffff', '#6aa6e0'], ['#c9a06a', '#f6e3bd', '#5fae5a'], ['#5a3d9a', '#d9c2ff', '#ffd76a']];
  for (let i = 0; i < 5; i++) {
    const [c0, c1, c2] = EGG[i], cv = document.createElement('canvas'); cv.width = 1024; cv.height = 512; const x = cv.getContext('2d'), gr = x.createLinearGradient(0, 0, 0, 512); gr.addColorStop(0, c1); gr.addColorStop(0.65, c0); x.fillStyle = gr; x.fillRect(0, 0, 1024, 512); x.fillStyle = c2;
    x.beginPath(); x.moveTo(0, 512); for (let k = 0; k <= 16; k++) x.lineTo(k * 64, k % 2 ? 335 : 385); x.lineTo(1024, 512); x.fill();
    for (let k = 0; k < 22; k++) { x.beginPath(); x.ellipse((k * 397) % 1024, 90 + ((k * 0.618) % 1) * 200, 20 + (k % 4) * 6, 17 + (k % 4) * 5, 0, 0, 7); x.fill(); }
    const map = new T.CanvasTexture(cv); map.colorSpace = T.SRGBColorSpace; map.wrapS = T.RepeatWrapping; map.anisotropy = 8;
    const pts = []; for (let k = 0; k <= 48; k++) { const a = (k / 48) * Math.PI, y = -Math.cos(a); pts.push(new T.Vector2(Math.sin(a) * (0.5 - y * 0.075), y * 0.66)); }
    const m = new T.Mesh(new T.LatheGeometry(pts, 96), new T.MeshStandardMaterial({ map, roughness: 0.32, metalness: 0.05 })), o = new T.Group(); m.rotation.z = -0.14; o.add(m); r['egg-' + i] = await shot(o, 224, 256, [0, 0, 1.5, 0.3, 0.16], 0.9);
  }
  r.smith = await shot(M.npc('smith'), 640, 300, [-0.1, 0.95, 2.5, 0, 0.35]); r.shop = await shot(M.npc('shop'), 640, 300, [0, 1.35, 3, 0, 0.3]); r.gate = await shot(M.npc('gate'), 640, 440, [0, 2, 5, 0, 0.12]); r.bounty = await shot(M.npc('bounty'), 640, 300, [0, 0.95, 2.1, 0, 0.2]); r.stash = await shot(M.npc('stash'), 640, 300, [0, 0.55, 1.9, -0.4, 0.45]);
  for (const [id, x] of [['smith', 0], ['shop', 0], ['bounty', -1.28]]) { const n = M.npc(id), p = n.getObjectByName('idle'), g = new T.Group(); p.position.set(0, 0, 0); g.add(p); r['talk-' + id] = await shot(g, 300, 372, [0, id === 'smith' ? 0.92 : 1.05, 1.75, 0.3, 0.12], 0.9); }
  return r;
});
let sum = 0; for (const [k, v] of Object.entries(pics)) { const b = Buffer.from(v, 'base64'); sum += b.length; writeFileSync(`${out}pic-${k}.webp`, b); console.log(k, (b.length / 1024).toFixed(1) + 'KB'); }
console.log('모두', (sum / 1024).toFixed(0) + 'KB'); await br.close();
