/**
 * 로비 카드(shared/images/card-edungeon.png)와 첫 화면 그림(src/art/title-{p,l}.webp)을 게임의 3D 모델로 만든다: 여섯 직업이 앞에, 보스가 뒤에.
 * 지금은 쓰지 않는다 (2026-12-29): 카드와 첫 화면은 그린 그림이다 — scripts/key-art.py · ASSETS.md '로비 카드와 첫 화면'. 이것을 그냥 돌리면 그 그림을 덮어쓰니, 볼 때는 [만들 폴더] 를 준다.
 * 전에는: 모델을 바꾸면 다시 돌린다: 개발 서버를 켜고 `node scripts/card.mjs [주소] [만들 폴더]`
 */
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { writeFileSync } from 'node:fs';
const { chromium } = createRequire(new URL('../../../e2e/package.json', import.meta.url))('playwright');
const base = process.argv[2] ?? 'http://localhost:5323/games/edungeon/', dir = process.argv[3], at = (u) => (dir ? `${dir}/${u.split('/').pop()}` : fileURLToPath(new URL(u, import.meta.url)));
const br = await chromium.launch({ args: ['--use-angle=d3d11', '--enable-gpu'] }), p = await br.newPage({ viewport: { width: 640, height: 400 } });
p.on('pageerror', (e) => console.log('오류', e.message));
await p.addInitScript(() => performance.setResourceTimingBufferSize(3000));
await p.goto(base + '?local=1&reset=1&lv=16&clear=4'); await p.waitForFunction(() => window.__ed?.view);
const pics = await p.evaluate(async () => {
  const url = (s) => performance.getEntriesByType('resource').map((r) => r.name).filter((n) => n.includes(s)).pop(), mod = (s) => import(/* @vite-ignore */ url(s));
  const T = await mod('deps/three.js'), H = await mod('src/gfx/hero3d.ts'), D = await mod('src/gfx/boss3d.ts'), P = await mod('src/gfx/prop3d.ts');
  await Promise.all(Object.keys(P.PROPS).map((n) => new Promise((ok) => { if (P.loadProp(n, ok)) ok(); }))); await document.fonts.load('70px Jua', '엘리멘탈 나이츠: 원소의 심연');
  const gl = new T.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true }); gl.toneMapping = T.NeutralToneMapping; gl.toneMappingExposure = 1.12; 
  let cam;
  const light = (key, rim, amb) => { const a = new T.DirectionalLight(key, 3), b = new T.DirectionalLight(rim, 2.4); a.position.set(-4, 7, 9); b.position.set(5, 6, -7); return [a, b, new T.HemisphereLight('#ffffff', amb, 1.6)]; };
  const png = async (s) => { gl.render(s, cam); const i = new Image(); i.src = gl.domElement.toDataURL(); await i.decode(); return i; };
  // 뒤: 보스
  const boss = await new Promise((ok) => { const n = D.loadBoss(4, () => ok(D.loadBoss(4, () => 0))); if (n) ok(n); }), s1 = new T.Scene(); s1.add(boss.root, ...light('#e6c8ff', '#ff9a5a', '#3a2460')); const K = boss.root.scale.x;
  // 앞: 여섯 직업
  const s2 = new T.Scene(), H6 = []; s2.add(...light('#fff4e0', '#ffb070', '#6a5668')); const w0 = window.__ed.w;
  for (const [e, sex, dir, at] of [['dark', 'f', 0.75, 0.4], ['lightning', 'm', 0.3, 0.9], ['earth', 'm', 0.35, 0.2], ['water', 'm', 0.8, 0.6], ['wind', 'f', 0.45, 0.5], ['fire', 'f', 0.6, 0]]) {
    const m = await new Promise((ok) => { const n = H.loadHero(e, sex, () => ok(H.loadHero(e, sex, () => 0))); if (n) ok(n); }), k = new H.Hero3D(e, m, sex), w = Object.create(w0, { elem: { value: e }, hero: { value: { ...w0.hero, x: 0, z: 0, dir } } });
    for (let i = 0; i < 40; i++) k.pose(w, 1 / 30); for (let i = 0; i < 30; i++) k.apply('idle', at, 'idle', at, 1); k.root.scale.multiplyScalar(1.3); s2.add(k.root); H6.push(k.root);
  }
  const rnd = (i, k) => { const v = Math.sin(i * 127.1 + k * 311.7) * 43758.5; return v - Math.floor(v); };
  /** W·HH 크기 · 카메라 [시야, 높이, 거리, 보는 높이] · 보스 [y, z, 배율] · 기사 자리 [x, z] · 빛의 가운데 · 글자를 쓰는가 */
  const draw = async ({ W, HH, view, foe, at, mid, name }) => {
    cam = new T.PerspectiveCamera(view[0], W / HH, 0.1, 100); cam.position.set(0, view[1], view[2]); cam.lookAt(0, view[3], 0); gl.setSize(W * 1.5, HH * 1.5, false);
    boss.root.position.set(0, foe[0], foe[1]); boss.root.scale.setScalar(foe[2] * K); at.forEach(([x, z], i) => H6[i].position.set(x, 0, z));
    const back = await png(s1), front = await png(s2), c = document.createElement('canvas'); c.width = W; c.height = HH; const x = c.getContext('2d'), S = Math.max(W, HH) / 1280; x.imageSmoothingQuality = 'high';
    let g; const down = (y, a, b) => { g = x.createLinearGradient(0, y, 0, HH); g.addColorStop(0, a); g.addColorStop(1, b); x.fillStyle = g; x.fillRect(0, 0, W, HH); };
    g = x.createLinearGradient(0, 0, 0, HH); g.addColorStop(0, '#2a1658'); g.addColorStop(0.55, '#7a2f7e'); g.addColorStop(1, '#e8743a'); x.fillStyle = g; x.fillRect(0, 0, W, HH);
    const glow = (cx, cy, r, col) => { g = x.createRadialGradient(cx, cy, 0, cx, cy, r); g.addColorStop(0, col); g.addColorStop(1, 'transparent'); x.fillStyle = g; x.fillRect(0, 0, W, HH); };
    x.globalCompositeOperation = 'lighter'; glow(W / 2, mid, 520 * S, 'rgba(255,170,90,.75)'); glow(W / 2, mid - 40, 260 * S, 'rgba(255,240,190,.6)');
    x.save(); x.translate(W / 2, mid); for (let i = 0; i < 22; i++) { x.rotate((Math.PI * 2) / 22); x.fillStyle = `rgba(255,220,150,${i % 2 ? 0.05 : 0.1})`; x.beginPath(); x.moveTo(0, 0); x.lineTo(1500, -105); x.lineTo(1500, 105); x.fill(); } x.restore(); x.globalCompositeOperation = 'source-over';
    x.save(); x.shadowColor = 'rgba(255,200,120,.9)'; x.shadowBlur = 46; x.drawImage(back, 0, 0, W, HH); x.restore(); down(HH * 0.41, 'rgba(60,16,50,0)', 'rgba(60,16,40,.75)');
    // 불티 (기사 뒤에)
    x.globalCompositeOperation = 'lighter'; for (let i = 0; i < 46; i++) { const cx = rnd(i, 1) * W, cy = rnd(i, 2) * HH * 0.8, r = 6 + rnd(i, 3) * 16; g = x.createRadialGradient(cx, cy, 0, cx, cy, r); g.addColorStop(0, '#fff'); g.addColorStop(0.3, ['#ffb45e', '#8fe0ff', '#b8ff9a', '#d9a8ff'][i % 4]); g.addColorStop(1, 'transparent'); x.globalAlpha = 0.65; x.fillStyle = g; x.beginPath(); x.arc(cx, cy, r, 0, 7); x.fill(); } x.globalAlpha = 1; x.globalCompositeOperation = 'source-over';
    x.save(); x.shadowColor = 'rgba(20,4,24,.75)'; x.shadowBlur = 26; x.shadowOffsetY = 6; x.drawImage(front, 0, 0, W, HH); x.restore(); down(HH * 0.7, 'rgba(24,6,24,0)', 'rgba(24,6,24,.85)');
    if (name) { x.font = '132px Jua'; x.textAlign = 'center'; x.lineJoin = 'round'; x.strokeStyle = '#3c1230'; x.lineWidth = 26; x.strokeText('원소의 심연', 640, 764); x.fillStyle = '#ffe7ae'; x.fillText('원소의 심연', 640, 756); const s = document.createElement('canvas'); s.width = 640; s.height = 400; const y = s.getContext('2d'); y.imageSmoothingQuality = 'high'; y.drawImage(c, 0, 0, 640, 400); return s.toDataURL('image/png').split(',')[1]; }
    return c.toDataURL('image/webp', 0.84).split(',')[1];
  };
  return {
    card: await draw({ W: 1280, HH: 800, view: [26, 4.1, 13.5, 1.62], foe: [0.55, -4.2, 1.12], at: [[-3.55, -0.7], [3.75, -0.7], [2.55, 0.3], [-2.15, 0.3], [1.3, 1.1], [-0.45, 1.5]], mid: 300, name: true }),
    p: await draw({ W: 780, HH: 1600, view: [47, 6.8, 13, 2.35], foe: [1.7, -4.2, 0.95], at: [[-1.95, -2.3], [2.15, -2.3], [1.75, 0], [-1.5, 0], [0.95, 2.3], [-0.75, 2.5]], mid: 800 }),
    l: await draw({ W: 1600, HH: 760, view: [27, 3.6, 13.5, 1.95], foe: [-0.15, -4.2, 0.92], at: [[-4.9, -0.9], [4.9, -0.9], [3.7, 0.2], [-3.6, 0.2], [2.5, 1.1], [-2.2, 1.2]], mid: 330 }),
  };
});
await br.close();
for (const [k, u] of [['card', '../../../shared/images/card-edungeon.png'], ['p', '../src/art/title-p.webp'], ['l', '../src/art/title-l.webp']]) { const b = Buffer.from(pics[k], 'base64'); writeFileSync(at(u), b); console.log(u.split('/').pop(), (b.length / 1024).toFixed(0) + 'KB'); }
