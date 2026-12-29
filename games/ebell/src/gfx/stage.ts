/**
 * 구역의 무대: 바닥 · 뒷벽 · 꾸밈. 배경(theme)이 모양을, 시대(era)가 색을 정한다.
 * 현재는 멈춘 정오의 금색, 과거는 푸른 하늘색, 미래는 붉은 기가 도는 회색 — 색만 봐도 어느 시대인지 알 수 있게.
 * 과거 · 현재 · 미래의 루멘은 같은 지형(같은 씨앗)을 쓰고 색 · 건물 상태 · 소품만 바꾼다.
 */
import * as T from 'three';
import { toon } from '../../../edungeon/src/gfx/kit';
import type { AirLook, Lamp } from '../../../edungeon/src/gfx/air';
import { wetFloor } from '../../../edungeon/src/gfx/mirror';
import { many } from '../../../edungeon/src/gfx/prop3d';
import { wallTex } from '../../../edungeon/src/gfx/stone';
import { DEPTH, type Era, type Theme, type Zone } from '../data/types.ts';
import { hasStill, still } from './own';

export const ERA: Record<Era, { name: string; sun: string; sky: string; ground: string; bg: string; k: number; fog: string }> = {
  now: { name: '현재', sun: '#ffe6b0', sky: '#fff1cf', ground: '#6a5a3c', bg: '#2b2314', k: 1, fog: '#ffd98a' },
  past: { name: '백 년 전', sun: '#e6f3ff', sky: '#bfe2ff', ground: '#3f5670', bg: '#16283c', k: 1.05, fog: '#9fd0ff' },
  future: { name: '백 년 뒤', sun: '#ffc4ae', sky: '#c9a8a0', ground: '#55484a', bg: '#241c1e', k: 0.82, fog: '#d89a8a' },
};
interface Look { floor: [string, string, string]; seam: string; wall: string; wallSeam: string; wallH: number; props: string[]; back: string[]; houses?: boolean; pillars?: boolean; water?: string; lava?: string; rail?: boolean; open?: boolean }
const LOOKS: Record<Theme, Look> = {
  lumen: { floor: ['#c9b48a', '#bda67c', '#d2bf98'], seam: '#8f7a55', wall: '#b79a72', wallSeam: '#6f5a3c', wallH: 1.1, props: ['barrel', 'crate', 'pot'], back: ['stall', 'tent', 'board'], houses: true, open: true },
  tower: { floor: ['#8d8a96', '#7f7c8a', '#9a97a4'], seam: '#4c4a58', wall: '#77748a', wallSeam: '#3a384a', wallH: 3.4, props: ['torch', 'rock', 'pot'], back: ['torch', 'shield', 'books'], pillars: true },
  sewer: { floor: ['#5f7078', '#566870', '#6a7c84'], seam: '#2c3a40', wall: '#4d6068', wallSeam: '#1f2c32', wallH: 3, props: ['rock', 'barrel', 'coral'], back: ['torch', 'coral', 'crate'], water: '#2f7fa8' },
  airship: { floor: ['#b08a5c', '#a37e52', '#bb9668'], seam: '#5e4326', wall: '#8a6a44', wallSeam: '#4a3420', wallH: 0.9, props: ['crate', 'barrel', 'rack'], back: ['crate', 'tent', 'barrel'], rail: true, open: true },
  skyfort: { floor: ['#a9b4c4', '#9ca8ba', '#b6c0ce'], seam: '#5a667a', wall: '#8e9bb0', wallSeam: '#48546a', wallH: 2.6, props: ['icicle', 'rock', 'shield'], back: ['torch', 'rack', 'shield'], pillars: true, open: true },
  ruin: { floor: ['#8a7c78', '#7e706c', '#968884'], seam: '#463a38', wall: '#6e605c', wallSeam: '#3a2e2c', wallH: 1.3, props: ['rock', 'bones', 'bare'], back: ['grave', 'bare', 'stub'], houses: true, open: true },
  wall: { floor: ['#857a76', '#796e6a', '#918682'], seam: '#3e3432', wall: '#6a5e5c', wallSeam: '#352a28', wallH: 3.6, props: ['crate', 'rock', 'barrel'], back: ['tent', 'fire', 'rack'], pillars: true, open: true },
  volcano: { floor: ['#5c4a48', '#50403e', '#685654'], seam: '#241816', wall: '#4a3836', wallSeam: '#1e1210', wallH: 1.6, props: ['rock', 'bones', 'stub'], back: ['rock', 'bare', 'crystal'], lava: '#ff6a1f', open: true },
  crater: { floor: ['#4e3c3c', '#443232', '#5a4848'], seam: '#1e1010', wall: '#3e2c2c', wallSeam: '#180c0c', wallH: 1.2, props: ['rock', 'crystal', 'bones'], back: ['rock', 'crystal', 'rock'], lava: '#ff7a2a', open: true },
  prison: { floor: ['#6a6a78', '#5e5e6c', '#767684'], seam: '#2e2e3a', wall: '#565664', wallSeam: '#24242e', wallH: 3.4, props: ['barrel', 'bones', 'crate'], back: ['torch', 'rack', 'books'], pillars: true },
  temple: { floor: ['#c8c0a4', '#bcb498', '#d4ccb0'], seam: '#7e7658', wall: '#b0a88c', wallSeam: '#665e44', wallH: 3, props: ['crystal', 'pot', 'rock'], back: ['torch', 'altar', 'books'], pillars: true, open: true },
  bell: { floor: ['#4a4658', '#403c4e', '#565264'], seam: '#1a1826', wall: '#3a3648', wallSeam: '#14121e', wallH: 2.2, props: ['crystal', 'rock', 'bones'], back: ['crystal', 'crystal', 'torch'], pillars: true },
};
/** 먼 풍경 그림 (src/art/back/<배경>-<시대>.webp 또는 <배경>.webp): 뒷벽 너머로 보이는 띠. v 는 뒷벽 꼭대기에 닿는 그림의 높이(아래 0 · 위 1), w 는 그림 한 장의 너비 */
const BACK = Object.fromEntries(Object.entries(import.meta.glob<string>('../art/back/*.webp', { eager: true, query: '?url', import: 'default' })).map(([k, v]) => [k.slice(k.lastIndexOf('/') + 1, -5), v]));
const BACK_AT: Record<string, { v?: number; w?: number }> = {};
const backs = new Map<string, T.Texture>();
/** 바닥과 뒷벽의 그림 (src/art/tex/<배경>-floor · -wall). 없으면 코드로 그린 돌판을 쓴다. 거울처럼 뒤집어 이어 붙여 이음매가 없다 */
const TEX = Object.fromEntries(Object.entries(import.meta.glob<string>('../art/tex/*.webp', { eager: true, query: '?url', import: 'default' })).map(([k, v]) => [k.slice(k.lastIndexOf('/') + 1, -5), v])), texs = new Map<string, T.Texture>();
/** 그림이 어두운 곳의 바닥을 밝히는 배수 */
const GAIN: Record<string, number> = { crater: 1.5, volcano: 1.15, bell: 1.35, tower: 1.2 };
/** 따뜻한 햇빛에 누렇게 뜨는 곳은 그림에 찬 빛을 곱한다 */
const HUE: Record<string, string> = { bell: '#b4a2f2', tower: '#c6c8ee' };
/** 받는 중인 그림을 기다리는 일들 (다 받으면 한 번씩 부른다) */
const waits = new Map<T.Texture, (() => void)[]>();
const arrived = (t: T.Texture): void => { const f = waits.get(t); waits.delete(t); for (const g of f ?? []) g(); };
/** 그림을 아직 못 받았으면 받은 뒤에 then 을 부른다. 벌써 받았으면 true */
const have = (t: T.Texture, then: () => void): boolean => { if (t.image) return true; const q = waits.get(t); if (q) q.push(then); else waits.set(t, [then]); return false; };
function picTex(k: string): T.Texture | null { const src = TEX[k]; if (!src) return null; let t = texs.get(k); if (!t) { const n = (t = new T.TextureLoader().load(src, () => arrived(n), undefined, () => { texs.delete(k); waits.delete(n); })); t.colorSpace = T.SRGBColorSpace; t.wrapS = t.wrapT = T.MirroredRepeatWrapping; t.anisotropy = 4; texs.set(k, t); } return t; }
/**
 * 뒷줄의 건물 · 큰 소품 (src/art/build, own.ts BUILD): 배경-시대 또는 배경마다 [이름, 뒷벽 앞면에서 뒤로 물린 거리] 를 gap 간격으로 돌아가며 세운다.
 * 화면이 위에서 비스듬히 내려다보므로 뒷벽 바로 뒤의 낮은 건물만 지붕까지 보인다. 뒤로 물린 거리가 음수면 벽 앞에 선다 (벽이 높은 곳)
 */
const ROWS: Record<string, { gap: number; row: [n: string, back: number][] }> = {
  'lumen-now': { gap: 5.6, row: [['house1', 2], ['house2', 2], ['fountain', 1.7], ['house1', 2], ['belltower', 1.5], ['house2', 2]] },
  'lumen-past': { gap: 5.8, row: [['oldhouse', 2], ['windmill', 1.9], ['oldhouse', 2], ['oldtower', 1.8]] },
  ruin: { gap: 5.8, row: [['ruin1', 2], ['deadtree', 1.8], ['ruin2', 2], ['ruintower', 1.9]] },
  wall: { gap: 9, row: [['watch', -0.9], ['barricade', -0.7]] },
  tower: { gap: 11, row: [['statue', -0.45]] },
  sewer: { gap: 10, row: [['pipe', -0.35]] },
  airship: { gap: 9, row: [['mast', 1.6], ['engine', 1.4]] },
  skyfort: { gap: 10, row: [['turret', 1.9]] },
  volcano: { gap: 7, row: [['spire', 1.6], ['basalt', 1.5]] },
  crater: { gap: 7, row: [['basalt', 1.5], ['spire', 1.6]] },
  prison: { gap: 9, row: [['cage', -0.2]] },
  temple: { gap: 9, row: [['clock', -0.5], ['hourglass', -0.6]] },
  bell: { gap: 8, row: [['timecrystal', -0.6]] },
};
/** 공기 중의 빛: 빛나는 소품마다 불꽃의 높이 · 구역에서 하나만 쓰는 등불 색 (빛나는 결정이 주인 곳은 보랏빛) */
const LIT: Record<string, number> = { torch: 1.35, fire: 0.6, crystal: 0.6 };
const LAMP: Partial<Record<Theme, string>> = { bell: '#b48cff', temple: '#ffe0a0', volcano: '#ff8a3a', crater: '#ff7a2a' };
/** 돌의 울퉁불퉁함: 그림의 밝고 어두움을 높낮이로 읽는다 */
const BUMP = 1.8;
const rng = (seed: number): (() => number) => { let s = seed >>> 0 || 1; return () => { s ^= s << 13; s ^= s >>> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; }; };
const hash = (s: string): number => { let h = 2166136261; for (const c of s) h = Math.imul(h ^ c.charCodeAt(0), 16777619); return h >>> 0; };

/** 바닥 그림: 돌판이 어긋나게 깔린다. 가로로 이어 붙는다 */
function groundTex(L: Look, seed: number): T.CanvasTexture {
  const N = 512, c = document.createElement('canvas'); c.width = c.height = N; const g = c.getContext('2d')!, r = rng(seed); g.fillStyle = L.seam; g.fillRect(0, 0, N, N);
  const rows = 8, h = N / rows;
  for (let y = 0; y < rows; y++) { let x = y % 2 ? -h * 0.6 : 0; while (x < N) { const w = h * (1 + Math.floor(r() * 3) * 0.5); g.fillStyle = L.floor[Math.floor(r() * 3)]; for (const q of x + w > N ? [x, x - N] : [x]) { g.beginPath(); g.roundRect(q + 2.5, y * h + 2.5, w - 5, h - 5, 7); g.fill(); g.globalAlpha = 0.07; g.fillStyle = '#fff'; g.fillRect(q + 5, y * h + 5, w - 10, 4); g.globalAlpha = 1; } x += w; } }
  for (let i = 0; i < 260; i++) { g.globalAlpha = 0.05 + r() * 0.07; g.fillStyle = r() < 0.5 ? '#000' : '#fff'; const s = 2 + r() * 5; g.fillRect(r() * N, r() * N, s, s); } g.globalAlpha = 1;
  const t = new T.CanvasTexture(c); t.wrapS = t.wrapT = T.RepeatWrapping; t.colorSpace = T.SRGBColorSpace; t.anisotropy = 4; return t;
}

export class Stage {
  readonly group = new T.Group(); private tex: T.Texture[] = []; private mats: T.Material[] = []; private geos: T.BufferGeometry[] = []; private flow: T.Texture | null = null;
  /** 비친 모습을 읽는 것 (젖은 바닥). 없으면 비친 모습을 그리지 않는다 */ readonly wet: T.Object3D[] = [];
  /** 공기 중의 빛과 등불의 자리 */ readonly air: AirLook; readonly lamps: Lamp[] = [];
  private far: T.Mesh | null = null; private farW = 16; private gone = false; /** 먼 풍경 판: 뒷벽 높이 · 그림의 높이 · 뒷벽 꼭대기에 닿는 그림의 높이 */ private farAt: [wallH: number, h: number, v: number] = [1, 10, 0.36];
  /** 카메라가 내려다보는 각도(라디안)에 맞춰 먼 풍경 판을 세운다: 늘 화면을 마주 보고, 그림의 v 높이가 화면에서 뒷벽 꼭대기에 닿는다 */
  tilt(a: number): void {
    const far = this.far; if (!far) return; const [wallH, h, v] = this.farAt, s = Math.sin(a), c = Math.cos(a), mid = wallH * c + (DEPTH + 0.7) * s + (0.5 - v) * h, push = 25;
    far.rotation.x = -a; far.position.y = mid * c - push * s; far.position.z = -mid * s - push * c;
  }
  constructor(z: Zone, /** 돌에 높낮이를 준다 (느린 기기에서는 뺀다) */ rich = true) {
    const L = LOOKS[z.theme], E = ERA[z.era], seed = hash(z.theme === 'lumen' || z.theme === 'ruin' ? 'lumen' : z.theme + z.id), r = rng(seed), W = z.w, tint = new T.Color(E.sky).lerp(new T.Color('#ffffff'), 0.35);
    const keep = <M extends T.Material>(m: M): M => { this.mats.push(m); return m; }, geo = <G extends T.BufferGeometry>(g: G): G => { this.geos.push(g); return g; };
    // 하늘이 열린 곳은 햇살이 옅게, 지붕 아래는 틈으로 든 빛이 또렷하게
    this.air = { sun: E.sun, beam: (L.open ? 0.2 : 0.5) * E.k, lamp: LAMP[z.theme] ?? '#ffb35a', glow: 0.06, top: 6, back: -DEPTH - 0.7 };
    // 바닥
    const pic = (k: number): T.Color => tint.clone().multiply(new T.Color(HUE[z.theme] ?? '#ffffff')).multiplyScalar(E.k * k * (GAIN[z.theme] ?? 1));
    // 높낮이는 임시 돌판에도 준다: 그림이 싸우는 도중에 와도 셰이더를 새로 만들지 않는다
    const rough = (m: T.MeshToonMaterial, t: T.Texture): void => { if (rich) { m.bumpMap = t; m.bumpScale = BUMP; } };
    // 그림을 받는 동안은 코드로 그린 돌판으로 서 있다가, 받으면 바꾼다 (못 받아도 까맣게 비지 않는다)
    const swap = (m: T.MeshToonMaterial, t: T.Texture, k: number, rx: number, ry: number): void => { if (this.gone) return; t.repeat.set(rx, ry); m.map = t; rough(m, t); m.color.copy(pic(k)); m.needsUpdate = true; };
    const gp = picTex(z.theme + '-floor'), gx = (W + 24) / 12, gy = (DEPTH * 2 + 3) / 12, fm = keep(toon({ color: tint.clone().multiplyScalar(E.k) })); if (!L.open) wetFloor(fm, 0.34, 0.7); // 지붕 아래의 돌바닥은 젖은 듯 비친다
    if (gp && have(gp, () => swap(fm, gp, 1, gx, gy))) swap(fm, gp, 1, gx, gy); else { const gt = groundTex(L, seed); this.tex.push(gt); gt.repeat.set(gx, gy); fm.map = gt; rough(fm, gt); }
    const floor = new T.Mesh(geo(new T.PlaneGeometry(W + 24, DEPTH * 2 + 3)), fm); floor.rotation.x = -Math.PI / 2; floor.position.set(W / 2, 0, 0); floor.receiveShadow = true; this.group.add(floor); if (!L.open) this.wet.push(floor);
    // 앞쪽 가장자리 아래: 물 · 용암 · 어둠
    const edge = new T.Mesh(geo(new T.PlaneGeometry(W + 24, 9)), keep(new T.MeshBasicMaterial({ color: L.water ?? L.lava ?? E.bg }))); edge.rotation.x = -Math.PI / 2; edge.position.set(W / 2, -0.35, DEPTH + 6); this.group.add(edge);
    if (L.water || L.lava) { const c = document.createElement('canvas'); c.width = c.height = 128; const g = c.getContext('2d')!; g.fillStyle = L.water ?? L.lava!; g.fillRect(0, 0, 128, 128); g.strokeStyle = L.water ? '#bfeaff' : '#ffe08a'; g.globalAlpha = 0.5; g.lineWidth = 3; for (let i = 0; i < 9; i++) { const y = r() * 128, x = r() * 128; g.beginPath(); g.moveTo(x, y); g.quadraticCurveTo(x + 20, y + (r() - 0.5) * 12, x + 40, y); g.stroke(); } const t = new T.CanvasTexture(c); t.wrapS = t.wrapT = T.RepeatWrapping; t.colorSpace = T.SRGBColorSpace; t.repeat.set((W + 24) / 6, 1.5); (edge.material as T.MeshBasicMaterial).map = t; (edge.material as T.MeshBasicMaterial).color.set('#ffffff'); this.flow = t; this.tex.push(t); }
    // 뒷벽
    const wp = picTex(z.theme + '-wall'), wx = (W + 24) / 5, wy = L.wallH / 5, wm = keep(toon({ color: tint.clone().multiplyScalar(E.k * 0.92) }));
    if (wp && have(wp, () => swap(wm, wp, 0.92, wx, wy))) swap(wm, wp, 0.92, wx, wy); else { const wt = wallTex(L.wall, L.wallSeam, seed); this.tex.push(wt); wt.wrapS = wt.wrapT = T.RepeatWrapping; wt.repeat.set((W + 24) / 4, L.wallH / 2); wm.map = wt; rough(wm, wt); }
    const wall = new T.Mesh(geo(new T.BoxGeometry(W + 24, L.wallH, 0.8)), wm); wall.position.set(W / 2, L.wallH / 2, -DEPTH - 1.1); wall.castShadow = wall.receiveShadow = true; this.group.add(wall);
    // 먼 풍경: 화면을 보는 넓은 판을 모든 것의 뒤에 둔다 (카메라를 따라가고, 그림은 천천히 흐른다)
    const bk = BACK[`${z.theme}-${z.era}`] ? `${z.theme}-${z.era}` : z.theme, src = BACK[bk];
    if (src) {
      const at = BACK_AT[bk] ?? {}, w = (this.farW = at.w ?? 16), h = w / 1.5, wide = 96; this.farAt = [L.wallH, h, at.v ?? 0.36];
      let t = backs.get(bk); if (!t) { const n = (t = new T.TextureLoader().load(src, () => arrived(n), undefined, () => { backs.delete(bk); waits.delete(n); })); t.colorSpace = T.SRGBColorSpace; t.wrapS = T.MirroredRepeatWrapping; backs.set(bk, t); } t.repeat.set(wide / w, 1);
      const far = (this.far = new T.Mesh(geo(new T.PlaneGeometry(wide, h)), keep(new T.MeshBasicMaterial({ map: t, fog: false, depthWrite: false, color: new T.Color('#ffffff').multiplyScalar(Math.min(1, E.k + 0.1)) })))); far.position.x = W / 2; far.renderOrder = -5; far.visible = have(t, () => { far.visible = true; }); this.group.add(far);
    }
    this.tilt(Math.PI / 4);
    if (!L.open && !src) { const dark = new T.Mesh(geo(new T.PlaneGeometry(W + 24, 14)), keep(new T.MeshBasicMaterial({ color: new T.Color(E.bg).multiplyScalar(0.7) }))); dark.position.set(W / 2, L.wallH + 7, -DEPTH - 1.2); this.group.add(dark); }
    // 기둥 · 난간
    const stone = keep(toon({ color: new T.Color(L.wall).multiply(tint).multiplyScalar(E.k * 1.05) }));
    if (L.pillars) { const pg = geo(new T.CylinderGeometry(0.45, 0.55, L.wallH + 1.4, 10)), n = Math.floor(W / 9), im = new T.InstancedMesh(pg, stone, n + 1), M = new T.Matrix4(); for (let i = 0; i <= n; i++) im.setMatrixAt(i, M.makeTranslation(4 + i * 9, (L.wallH + 1.4) / 2, -DEPTH - 0.55)); im.castShadow = true; this.group.add(im); }
    if (L.rail) { const rail = new T.Mesh(geo(new T.BoxGeometry(W + 24, 0.18, 0.18)), stone); rail.position.set(W / 2, 1.25, -DEPTH - 0.6); this.group.add(rail); const front = new T.Mesh(geo(new T.BoxGeometry(W + 24, 0.5, 0.3)), stone); front.position.set(W / 2, 0.05, DEPTH + 1.2); this.group.add(front); }
    // 건물 · 큰 소품의 모델이 있으면 그것을 세운다 (없는 것은 건너뛴다). 같은 배경은 구역이 달라도 같은 차례로 선다
    const rw = ROWS[`${z.theme}-${z.era}`] ?? ROWS[z.theme], row = rw?.row.filter(([n]) => hasStill('build', n)) ?? [];
    if (row.length) { const br = rng(hash('row-' + z.theme + z.era)), tc = { c: '#' + tint.getHexString(), k: E.k * (L.lava ? 1.7 : 1) }; let i = Math.floor(br() * row.length); for (let x = 3.5 + br() * 2; x < W - 2; x += rw.gap * (0.85 + br() * 0.3), i++) { const [n, back] = row[i % row.length], o = still('build', n, () => new T.Group(), tc); o.position.set(x, 0, -DEPTH - 0.7 - back); this.group.add(o); } }
    // 집: 루멘은 시대마다 같은 자리에 선다. 폐허에서는 지붕이 없고 기울었다
    if (L.houses && !row.length) {
      const ruin = z.theme === 'ruin', wallM = keep(toon({ color: new T.Color(ruin ? '#7a6e6a' : z.era === 'past' ? '#e8dcc4' : '#f0dfbd').multiply(tint).multiplyScalar(E.k) })), roofM = keep(toon({ color: new T.Color(z.era === 'past' ? '#4f7fb8' : '#c8643c').multiplyScalar(E.k) })), doorM = keep(toon({ color: '#5a3c22' }));
      const bg = geo(new T.BoxGeometry(1, 1, 1)), rg = geo(new T.ConeGeometry(0.78, 1, 4)), hr = rng(hash('lumen-houses'));
      for (let x = 5; x < W - 3; x += 8.5 + hr() * 3) {
        const w = 4 + hr() * 1.6, h = 2.4 + hr() * 1.2, lean = ruin ? (hr() - 0.5) * 0.12 : 0, hh = ruin ? h * (0.45 + hr() * 0.4) : h, b = new T.Mesh(bg, wallM); b.scale.set(w, hh, 3); b.position.set(x, hh / 2, -DEPTH - 3.2); b.rotation.z = lean; b.castShadow = true; this.group.add(b);
        if (!ruin) { const rf = new T.Mesh(rg, roofM); rf.scale.set(w * 0.95, 1.6, 3.2); rf.rotation.y = Math.PI / 4; rf.position.set(x, h + 0.8, -DEPTH - 3.2); this.group.add(rf); }
        const d = new T.Mesh(bg, doorM); d.scale.set(0.9, 1.5, 0.1); d.position.set(x + (hr() - 0.5) * 1.4, 0.75, -DEPTH - 1.68); if (!ruin || hr() < 0.5) this.group.add(d);
      }
    }
    // 소품: 뒷벽 앞과 앞쪽 가장자리에
    const at: Record<string, T.Matrix4[]> = {}, put = (n: string, x: number, zz: number, s: number): void => { if (LIT[n]) this.lamps.push({ x, z: zz, y: LIT[n] * s }); (at[n] ??= []).push(new T.Matrix4().compose(new T.Vector3(x, 0, zz), new T.Quaternion().setFromAxisAngle(new T.Vector3(0, 1, 0), r() * 6.28), new T.Vector3(s, s, s))); };
    for (let x = 3; x < W - 2; x += 5 + r() * 5) put(L.back[Math.floor(r() * L.back.length)], x, -DEPTH - 0.1 + r() * 0.3, 1 + r() * 0.25);
    for (let x = 4; x < W - 2; x += 6 + r() * 7) put(L.props[Math.floor(r() * L.props.length)], x, DEPTH + 0.5 + r() * 0.5, 0.9 + r() * 0.3);
    const tmp = new T.BoxGeometry(0.5, 0.7, 0.5); this.geos.push(tmp);
    for (const [n, ms] of Object.entries(at)) this.group.add(many(n, () => { const im = new T.InstancedMesh(tmp, stone, ms.length); ms.forEach((m, i) => im.setMatrixAt(i, m)); return im; }, ms, { c: '#' + tint.getHexString(), k: E.k }));
  }
  update(t: number, cx = 0): void { if (this.flow) this.flow.offset.x = t * 0.03; if (this.far) { this.far.position.x = cx; (this.far.material as T.MeshBasicMaterial).map!.offset.x = (cx * 0.3) / this.farW; } }
  dispose(): void { this.gone = true; this.group.traverse((o) => { o.userData.off = true; }); for (const t of this.tex) t.dispose(); for (const m of this.mats) m.dispose(); for (const g of this.geos) g.dispose(); }
}
