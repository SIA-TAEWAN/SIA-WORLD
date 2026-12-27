/** 돌바닥 위에 덮이는 땅(재 · 모래 · 눈 · 풀 · 이끼)과 양탄자 · 바닥 문장 · 벽 장식. 지역과 방의 주제마다 다르다. 그림은 모두 코드로 그린다 */
import * as T from 'three';
import { DECO, type Floor } from '../../../../supabase/functions/_shared/edungeon/floor.ts';
import { Rng } from '../../../../supabase/functions/_shared/edungeon/rng.ts';
import { G, build, skin, type Bit } from './kit';

type Mark = 'speck' | 'ripple' | 'blade' | 'soft' | 'crackle' | 'pebble';
/** 땅: 바탕 · 밝은 얼룩 · 어두운 얼룩 · 무늬 · 무늬 색 */
interface Soil { c: string; hi: string; lo: string; mark: Mark; mc: string[] }
/** a 는 넓게, b 는 군데군데. tuft: 바닥에 돋은 작은 것. rug: 양탄자 [바탕, 무늬]. sign: 바닥 문장의 빛 */
export interface Land { a: Soil; b: Soil; tuft: () => Bit[]; rug: [string, string]; sign: string; hang: Hang[] }
type Hang = 'banner' | 'vine' | 'window' | 'chain';

const blades = (c: string[], h = 0.36, e = 0): (() => Bit[]) => () => [[0, 0, 0], [0.13, 0.05, -0.35], [-0.12, 0.04, 0.4], [0.03, 0.13, 0.12], [-0.05, -0.1, -0.2]].map(([x, z, r], i) => ({ g: G.cone(3), c: c[i % c.length], p: [x, h * (0.5 - i * 0.05), z], r: [z * 1.4, i, r], s: [0.09, h * (1 - i * 0.1), 0.09], e }) as Bit);
const stones = (a: string, b: string, e = 0): (() => Bit[]) => () => [[0, 0, 0.26], [0.22, 0.1, 0.17], [-0.14, 0.18, 0.13]].map(([x, z, s], i) => ({ g: G.rock(), c: i ? b : a, p: [x, s * 0.25, z], r: [i, i * 2, 0], s: [s, s * 0.7, s], e: i === 2 ? e : 0 }) as Bit);
const flower = (stem: string, petal: string, e = 0.3): (() => Bit[]) => () => [...blades([stem, stem], 0.26)().slice(0, 3), ...[[0.04, 0.3, 0.02], [0.17, 0.22, -0.08], [-0.13, 0.25, 0.09]].map(([x, y, z]) => ({ g: G.ball(0), c: petal, p: [x, y, z], s: [0.13, 0.09, 0.13], e }) as Bit)];
const soil = (c: string, hi: string, lo: string, mark: Mark, ...mc: string[]): Soil => ({ c, hi, lo, mark, mc });
/** [앞 두 층, 뒤 세 층] × 지역 */
const LANDS: Land[][] = [[
  { a: soil('#2a2226', '#453a3c', '#140e10', 'speck', '#ff8a3a', '#6a5a58', '#8a7672'), b: soil('#6b3a2a', '#8f5238', '#42201a', 'pebble', '#a5674a', '#3a1c16'), tuft: stones('#3a2e32', '#ff7a2a', 0.8), rug: ['#8a1f1a', '#ffb84a'], sign: '#ff8a3a', hang: ['banner', 'chain', 'window'] },
  { a: soil('#c9b27c', '#e6d5a2', '#9c875a', 'ripple', '#a8925f', '#f0e2b6'), b: soil('#2f7a62', '#4aa27c', '#1b5446', 'blade', '#5cc08e', '#22644e'), tuft: blades(['#3fae86', '#2b8468', '#6fd6a4'], 0.5), rug: ['#1d4f86', '#ffe08a'], sign: '#6fe0ff', hang: ['vine', 'banner', 'window'] },
  { a: soil('#e9f1fa', '#ffffff', '#bfd2e6', 'soft', '#ffffff', '#cfdeee'), b: soil('#5f8f6a', '#84b184', '#3f6b52', 'blade', '#a5cf9a', '#46765a'), tuft: blades(['#dfeef8', '#8fb8a4', '#ffffff'], 0.34), rug: ['#2f7f6a', '#eafff4'], sign: '#8affd0', hang: ['banner', 'vine', 'window'] },
  { a: soil('#c99c56', '#e4bd78', '#96703a', 'ripple', '#a97f42', '#f0cf90'), b: soil('#7f8a45', '#a3ad5e', '#565f2c', 'blade', '#bcc774', '#5f6a30'), tuft: blades(['#b8b45a', '#8f8a3e', '#d8cf7a'], 0.42), rug: ['#8f3a22', '#ffd98a'], sign: '#ffd06a', hang: ['banner', 'vine', 'chain'] },
  { a: soil('#3d4a3e', '#5b6b56', '#222b25', 'blade', '#7a8f6c', '#2b372d'), b: soil('#594a3d', '#76634f', '#372c24', 'pebble', '#8f7a62', '#2c221c'), tuft: blades(['#6f8a68', '#4d6350', '#94a884'], 0.44), rug: ['#4a2a78', '#e6c8ff'], sign: '#b88aff', hang: ['chain', 'banner', 'vine'] },
], [
  { a: soil('#8b8079', '#aba09a', '#5f5651', 'speck', '#d8cec6', '#4c4440', '#ff6a3a'), b: soil('#3a1614', '#6b2820', '#1c0a0a', 'crackle', '#ff5a2a', '#ff8a4a'), tuft: stones('#7f746e', '#c8bcb2'), rug: ['#3a1216', '#ff8a5a'], sign: '#ff5a3a', hang: ['chain', 'banner', 'window'] },
  { a: soil('#d3a08f', '#eec3b2', '#a5736a', 'pebble', '#ffd9c8', '#8f5f5c', '#ff9ebb'), b: soil('#22685e', '#35907e', '#124640', 'blade', '#58c4a6', '#174f48'), tuft: flower('#2b8a78', '#ff9ebb', 0.35), rug: ['#0f5a5a', '#ffc8d8'], sign: '#7dffd8', hang: ['vine', 'vine', 'window'] },
  { a: soil('#a9dcf0', '#dff8ff', '#6fb2d4', 'crackle', '#f4feff', '#ffffff'), b: soil('#eef6fc', '#ffffff', '#c4d8e8', 'soft', '#ffffff', '#d4e4f0'), tuft: () => [[0, 0, 0.4, 0], [0.12, 0.06, 0.26, -0.4], [-0.12, 0.05, 0.3, 0.45]].map(([x, z, h, r]) => ({ g: G.gem(), c: '#c8f2ff', p: [x, h * 0.4, z], r: [0, 0, r], s: [0.12, h, 0.12], e: 0.35 }) as Bit), rug: ['#2a5a96', '#dff6ff'], sign: '#9fe8ff', hang: ['window', 'banner', 'vine'] },
  { a: soil('#4f7434', '#76a048', '#304a20', 'blade', '#9cc75e', '#3a5826'), b: soil('#6a4a2e', '#8c6641', '#44301e', 'pebble', '#a5804f', '#33231a'), tuft: flower('#6a9a3e', '#ffe27a'), rug: ['#5a4a1c', '#e8ffa0'], sign: '#c8ff7a', hang: ['vine', 'vine', 'banner'] },
  { a: soil('#1d1838', '#3a2c66', '#0c0a1c', 'speck', '#ffffff', '#ff9ae0', '#9ac8ff'), b: soil('#7a3a78', '#a85aa0', '#4a2050', 'soft', '#d08ac8', '#5a2a5c'), tuft: flower('#8a4a90', '#ff9ae0', 0.8), rug: ['#5a1a4a', '#ffc8f0'], sign: '#ff8ad8', hang: ['window', 'chain', 'banner'] },
]];
export const landOf = (region: number, look: number): Land | null => LANDS[look]?.[region] ?? null;

const canvas = (w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] => { const c = document.createElement('canvas'); c.width = w; c.height = h; return [c, c.getContext('2d')!]; };
const texture = (c: HTMLCanvasElement, wrap: boolean): T.CanvasTexture => { const t = new T.CanvasTexture(c); t.colorSpace = T.SRGBColorSpace; t.anisotropy = 4; if (wrap) t.wrapS = t.wrapT = T.RepeatWrapping; return t; };
/** 사방으로 이어지는 땅 그림 (여섯 칸이 한 장) */
function soilTex(s: Soil, seed: number): T.CanvasTexture {
  const N = 512, [c, g] = canvas(N, N), r = new Rng(seed), f = (n: number): number => (r.int(1000) / 1000) * n; g.fillStyle = s.c; g.fillRect(0, 0, N, N);
  const wrap = (x: number, y: number, q: number, draw: (x: number, y: number) => void): void => { for (const a of [-N, 0, N]) for (const b of [-N, 0, N]) if (x + a > -q && x + a < N + q && y + b > -q && y + b < N + q) draw(x + a, y + b); };
  for (let i = 0; i < 90; i++) { const q = 30 + f(80), col = i % 2 ? s.hi : s.lo, o = 0.1 + f(0.2); wrap(f(N), f(N), q, (x, y) => { const d = g.createRadialGradient(x, y, 0, x, y, q); d.addColorStop(0, col); d.addColorStop(1, col + '00'); g.globalAlpha = o; g.fillStyle = d; g.fillRect(x - q, y - q, q * 2, q * 2); }); }
  g.lineCap = g.lineJoin = 'round';
  const pen = (): string => s.mc[r.int(s.mc.length)];
  if (s.mark === 'blade') for (let i = 0; i < 1500; i++) { const l = 9 + f(16), k = f(12) - 6, col = pen(), o = 0.25 + f(0.45), wd = 1.5 + f(2); wrap(f(N), f(N), 30, (x, y) => { g.globalAlpha = o; g.strokeStyle = col; g.lineWidth = wd; g.beginPath(); g.moveTo(x, y); g.quadraticCurveTo(x + k * 0.3, y - l * 0.6, x + k, y - l); g.stroke(); }); }
  if (s.mark === 'ripple') for (let i = 0; i < 130; i++) { const l = 30 + f(60), k = 5 + f(9), col = pen(), o = 0.16 + f(0.24), wd = 2 + f(3); wrap(f(N), f(N), 100, (x, y) => { g.globalAlpha = o; g.strokeStyle = col; g.lineWidth = wd; g.beginPath(); g.moveTo(x - l, y); g.bezierCurveTo(x - l / 2, y - k, x + l / 2, y + k, x + l, y); g.stroke(); }); }
  if (s.mark === 'crackle') for (let i = 0; i < 34; i++) { const p: number[][] = [[0, 0]]; let a = f(6.28); for (let j = 0; j < 5; j++) { a += f(1.2) - 0.6; const [x, y] = p[p.length - 1], l = 16 + f(26); p.push([x + Math.cos(a) * l, y + Math.sin(a) * l]); } const col = pen(), o = 0.35 + f(0.5), wd = 1.5 + f(2.5); wrap(f(N), f(N), 220, (x, y) => { g.globalAlpha = o; g.strokeStyle = col; g.lineWidth = wd; g.beginPath(); p.forEach(([u, v], j) => (j ? g.lineTo(x + u, y + v) : g.moveTo(x + u, y + v))); g.stroke(); }); }
  if (s.mark === 'soft') for (let i = 0; i < 50; i++) { const q = 24 + f(50), col = pen(), o = 0.2 + f(0.3); wrap(f(N), f(N), q * 2, (x, y) => { g.globalAlpha = o; g.fillStyle = col; g.beginPath(); g.ellipse(x, y, q, q * 0.4, 0, 0, 7); g.fill(); }); }
  // 모래알 · 자갈 · 불티는 모든 땅에 조금씩
  const n = s.mark === 'pebble' ? 420 : s.mark === 'speck' ? 700 : 260, big = s.mark === 'pebble' ? 7 : 2.4; for (let i = 0; i < n; i++) { const q = 0.7 + f(big) * f(1), col = i % 3 ? pen() : s.lo, o = 0.35 + f(0.5); wrap(f(N), f(N), 12, (x, y) => { g.globalAlpha = o; g.fillStyle = col; g.beginPath(); g.ellipse(x, y, q, q * 0.75, 0, 0, 7); g.fill(); }); }
  g.globalAlpha = 1; return texture(c, true);
}
/** 양탄자 세 칸 너비: 술 달린 가장자리와 마름모 무늬 */
function rugTex([base, gold]: [string, string]): T.CanvasTexture {
  const N = 384, [c, g] = canvas(N, N), r = new Rng(41); g.fillStyle = base; g.fillRect(0, 0, N, N); g.strokeStyle = g.fillStyle = gold;
  g.globalAlpha = 0.85; g.lineWidth = 9; for (const x of [20, N - 20]) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x, N); g.stroke(); } g.lineWidth = 3; for (const x of [40, N - 40]) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x, N); g.stroke(); }
  g.globalAlpha = 0.5; for (const y of [0, N / 2, N]) { g.lineWidth = 7; g.beginPath(); g.moveTo(N / 2, y - 78); g.lineTo(N / 2 + 78, y); g.lineTo(N / 2, y + 78); g.lineTo(N / 2 - 78, y); g.closePath(); g.stroke(); g.beginPath(); g.arc(N / 2, y, 20, 0, 7); g.fill(); } for (const y of [N / 4, (N * 3) / 4]) for (const x of [92, N - 92]) { g.beginPath(); g.arc(x, y, 11, 0, 7); g.fill(); }
  for (let i = 0; i < 1700; i++) { g.globalAlpha = 0.05 + r.int(10) / 100; g.fillStyle = r.chance(50) ? '#000' : '#fff'; g.fillRect(r.int(N), r.int(N), 5, 1.5); } g.globalAlpha = 1; return texture(c, true);
}
/** 바닥에 새긴 문장: 두 고리와 별 */
function signTex(col: string): T.CanvasTexture {
  const N = 512, [c, g] = canvas(N, N), M = N / 2; g.strokeStyle = g.fillStyle = col; g.shadowColor = col; g.shadowBlur = 16;
  for (const [q, w] of [[236, 7], [212, 3], [138, 4]]) { g.lineWidth = w; g.beginPath(); g.arc(M, M, q, 0, 7); g.stroke(); }
  for (const k of [0, 1]) { g.lineWidth = 5; g.beginPath(); for (let i = 0; i < 4; i++) { const a = i * 1.5708 + k * 0.7854; g.lineTo(M + Math.cos(a) * 212, M + Math.sin(a) * 212); } g.closePath(); g.stroke(); }
  for (let i = 0; i < 16; i++) { const a = i * 0.3927; g.beginPath(); g.arc(M + Math.cos(a) * 224, M + Math.sin(a) * 224, i % 2 ? 4 : 8, 0, 7); g.fill(); } g.lineWidth = 6; g.beginPath(); for (let i = 0; i < 16; i++) { const a = i * 0.3927 - 1.5708, q = i % 2 ? 46 : 118; g.lineTo(M + Math.cos(a) * q, M + Math.sin(a) * q); } g.closePath(); g.stroke(); return texture(c, false);
}
/** 벽 장식 한 장 (너비 1.1 · 높이 1.7) */
function hangTex(k: Hang, L: Land): T.CanvasTexture {
  const W = 176, H = 272, [c, g] = canvas(W, H), r = new Rng(k.length * 97 + L.sign.charCodeAt(2)), [base, gold] = L.rug;
  if (k === 'banner') {
    g.fillStyle = '#2a2026'; g.fillRect(8, 6, W - 16, 10); g.beginPath(); g.moveTo(22, 14); g.lineTo(W - 22, 14); g.lineTo(W - 22, 214); g.lineTo(W / 2, 258); g.lineTo(22, 214); g.closePath(); g.fillStyle = base; g.fill(); g.save(); g.clip(); for (let i = 0; i < 5; i++) { const x = 22 + i * 30, d = g.createLinearGradient(x, 0, x + 30, 0); d.addColorStop(0, 'rgba(0,0,0,.28)'); d.addColorStop(0.5, 'rgba(255,255,255,.14)'); d.addColorStop(1, 'rgba(0,0,0,.28)'); g.fillStyle = d; g.fillRect(x, 0, 30, H); } g.restore();
    g.strokeStyle = g.fillStyle = gold; g.lineWidth = 5; g.beginPath(); g.moveTo(32, 18); g.lineTo(32, 208); g.lineTo(W / 2, 245); g.lineTo(W - 32, 208); g.lineTo(W - 32, 18); g.stroke(); g.beginPath(); for (let i = 0; i < 16; i++) { const a = i * 0.3927 - 1.5708, q = i % 2 ? 15 : 38; g.lineTo(W / 2 + Math.cos(a) * q, 112 + Math.sin(a) * q); } g.closePath(); g.fill();
  } else if (k === 'vine') {
    for (let i = 0; i < 9; i++) { let x = 14 + i * 18 + r.int(8), y = 0; const end = 90 + r.int(170), col = L.b.mark === 'blade' ? L.b : L.a; g.strokeStyle = col.lo; g.lineWidth = 5; const p: number[][] = [[x, y]]; while (y < end) { y += 14; x += r.int(11) - 5; p.push([x, y]); } g.beginPath(); p.forEach(([u, v]) => g.lineTo(u, v)); g.stroke(); p.forEach(([u, v], j) => { g.fillStyle = j % 3 ? col.hi : col.mc[0]; g.beginPath(); g.ellipse(u + (j % 2 ? 8 : -8), v, 9, 5, j % 2 ? 0.6 : -0.6, 0, 7); g.fill(); }); }
  } else if (k === 'window') {
    const arch = (q: number): void => { g.beginPath(); g.moveTo(30 + q, 236 - q); g.lineTo(30 + q, 104); g.quadraticCurveTo(30 + q, 30 + q, W / 2, 26 + q); g.quadraticCurveTo(W - 30 - q, 30 + q, W - 30 - q, 104); g.lineTo(W - 30 - q, 236 - q); g.closePath(); };
    arch(-8); g.fillStyle = '#1a1620'; g.fill(); arch(4); g.save(); g.clip(); const d = g.createLinearGradient(0, 30, 0, 236); d.addColorStop(0, '#ffffff'); d.addColorStop(0.35, L.sign); d.addColorStop(1, base); g.fillStyle = d; g.fillRect(0, 0, W, H); g.strokeStyle = '#1a1620'; g.lineWidth = 6; for (const x of [W / 2]) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x, H); g.stroke(); } for (const y of [90, 146, 200]) { g.beginPath(); g.moveTo(0, y); g.lineTo(W, y); g.stroke(); } g.lineWidth = 4; g.beginPath(); g.arc(W / 2, 90, 30, 0, 7); g.stroke(); g.restore();
  } else for (const [x, n] of [[40, 11], [88, 7], [134, 13]]) { for (let i = 0; i < n; i++) { g.strokeStyle = i % 2 ? '#8b8794' : '#5c5866'; g.lineWidth = 5; g.beginPath(); g.ellipse(x, 10 + i * 17, i % 2 ? 4 : 8, 10, 0, 0, 7); g.stroke(); } g.lineWidth = 7; g.strokeStyle = '#74707e'; g.beginPath(); g.arc(x, 18 + n * 17, 15, -0.4, 3.6); g.stroke(); }
  return texture(c, false);
}
/** 방의 주제마다 땅이 덮이는 정도 (0 = 돌바닥 · 1 = 온통 땅) */
const COVER: Record<string, number> = { grove: 0.95, graves: 0.8, camp: 0.75, ruin: 0.62, pools: 0.72, pond: 0.5, isle: 0.6, canal: 0.42, statue: 0.3, pillar: 0.45, bare: 0.5, four: 0.28, hall: 0.12, altar: 0.12, archive: 0.05 };
const smooth = (t: number): number => t * t * (3 - 2 * t);
/** 부드러운 잡음 0 ~ 1 */
const noise = (seed: number) => { const at = (x: number, z: number): number => { let q = Math.imul(x, 374761393) ^ Math.imul(z, 668265263) ^ seed; q = Math.imul(q ^ (q >>> 13), 1274126177); return ((q ^ (q >>> 16)) >>> 0) / 4294967296; }; return (x: number, z: number): number => { const a = Math.floor(x), b = Math.floor(z), u = smooth(x - a), v = smooth(z - b); return (at(a, b) * (1 - u) + at(a + 1, b) * u) * (1 - v) + (at(a, b + 1) * (1 - u) + at(a + 1, b + 1) * u) * v; }; };

export interface Laid { /** 이 모서리가 땅에 덮인 정도 */ cover(x: number, z: number): number; textures: T.Texture[] }
/** 바닥 위에 까는 것 모두. shade: 벽 가까운 모서리의 어둡기 */
export function layLand(group: T.Group, f: Floor, L: Land, seed: number, shade: (x: number, z: number) => number, backs: { x: number; z: number }[], keep: (x: number, z: number) => boolean): Laid {
  const { w, h, cells } = f, textures: T.Texture[] = [], n1 = noise(seed), n2 = noise(seed ^ 0x77aa11), n3 = noise(seed ^ 0x1234567), r = new Rng(seed ^ 0x2545f491), names = f.rooms.map((o) => DECO[o.deco] ?? 'bare');
  // 모서리마다: 가까운 방의 주제에서 정도를 얻는다
  const bias = new Float32Array((w + 1) * (h + 1)).fill(0.4); f.rooms.forEach((o, i) => { const v = COVER[names[i]] ?? 0.5; for (let z = Math.max(0, o.z - 2); z <= Math.min(h, o.z + o.h + 2); z++) for (let x = Math.max(0, o.x - 2); x <= Math.min(w, o.x + o.w + 2); x++) bias[z * (w + 1) + x] = v; });
  const wide = (x: number, z: number): number => { const v = bias[z * (w + 1) + x]; return Math.max(0, Math.min(1, v + (n1(x / 5, z / 5) * 0.7 + n2(x / 2.2, z / 2.2) * 0.3 - 0.5) * 1.5 + (1 - shade(x, z)) * 0.5)); }, spot = (x: number, z: number): number => Math.max(0, Math.min(1, (n3(x / 4.2, z / 4.2) - 0.56) * 3.4 + bias[z * (w + 1) + x] * 0.25));
  for (const [k, s] of [L.a, L.b].entries()) {
    const at = k ? spot : wide, pos: number[] = [], uv: number[] = [], col: number[] = [], idx: number[] = [];
    for (let z = 0; z < h; z++) for (let x = 0; x < w; x++) { const c = cells[z * w + x]; if (c !== 1 && c !== 2) continue; const q = [[x, z], [x + 1, z], [x + 1, z + 1], [x, z + 1]], a = q.map(([u, v]) => at(u, v)); if (Math.max(...a) < 0.2) continue; const b = pos.length / 3; q.forEach(([u, v], i) => { pos.push(u, 0.008 + k * 0.006, v); uv.push(u / 6 + k * 0.4, v / 6); const y = shade(u, v) * (0.9 + n2(u / 6, v / 6) * 0.2); col.push(y, y, y, a[i]); }); idx.push(b, b + 3, b + 2, b, b + 2, b + 1); }
    if (!idx.length) continue; const map = soilTex(s, seed % 1000 + k * 7 + 3), g = new T.BufferGeometry(); textures.push(map); g.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new T.Float32BufferAttribute(uv, 2)); g.setAttribute('color', new T.Float32BufferAttribute(col, 4)); g.setIndex(idx); g.computeVertexNormals();
    const m = new T.MeshLambertMaterial({ map, vertexColors: true, transparent: true, depthWrite: false }); // 가장자리는 그림의 밝기를 따라 들쭉날쭉하게
    m.onBeforeCompile = (o) => { o.fragmentShader = o.fragmentShader.replace('#include <color_fragment>', '#include <color_fragment>\n float lum = dot(texture2D(map, vMapUv * 2.0).rgb, vec3(0.333)); diffuseColor.a = smoothstep(0.42, 0.6, vColor.a + (fract(lum * 7.0) - 0.5) * 0.22);'); };
    const o = new T.Mesh(g, m); o.receiveShadow = true; o.renderOrder = -8 + k; group.add(o);
  }
  // 양탄자: 기둥 홀 · 서고 · 제단의 가운데 길
  const rp: number[] = [], ru: number[] = [], ri: number[] = [], signs: [number, number, number][] = [], ruggy = new Set<number>();
  f.rooms.forEach((o, i) => {
    if (['hall', 'archive', 'altar', 'four'].includes(names[i])) for (let z = o.z + 1; z < o.z + o.h - 1; z++) { if ([-1, 0, 1].some((d) => cells[z * w + o.cx + d] !== 1)) continue; const b = rp.length / 3; rp.push(o.cx - 1, 0.022, z, o.cx + 2, 0.022, z, o.cx + 2, 0.022, z + 1, o.cx - 1, 0.022, z + 1); ru.push(0, z / 3, 1, z / 3, 1, (z + 1) / 3, 0, (z + 1) / 3); ri.push(b, b + 3, b + 2, b, b + 2, b + 1); for (const d of [-1, 0, 1]) ruggy.add(z * w + o.cx + d); }
    if (names[i] === 'altar') signs.push([o.cx + 0.5, o.cz + 0.5, 7.2]); else if (i === f.rooms.length - 1) signs.push([o.cx + 0.5, o.cz + 0.5, f.boss ? 13 : 9]); else if (i === 0) signs.push([o.cx + 0.5, o.cz + 0.5, 5]);
  });
  if (ri.length) { const map = rugTex(L.rug), g = new T.BufferGeometry(); textures.push(map); g.setAttribute('position', new T.Float32BufferAttribute(rp, 3)); g.setAttribute('uv', new T.Float32BufferAttribute(ru, 2)); g.setIndex(ri); g.computeVertexNormals(); const o = new T.Mesh(g, new T.MeshLambertMaterial({ map, polygonOffset: true, polygonOffsetFactor: -2 })); o.receiveShadow = true; o.renderOrder = -6; group.add(o); }
  { const map = signTex(L.sign), pg = new T.PlaneGeometry(1, 1), o = new T.InstancedMesh(pg, new T.MeshBasicMaterial({ map, transparent: true, depthWrite: false, opacity: 0.4 }), signs.length), m = new T.Matrix4(); pg.rotateX(-Math.PI / 2); textures.push(map); signs.forEach(([x, z, s], i) => o.setMatrixAt(i, m.compose(new T.Vector3(x, 0.03, z), new T.Quaternion(), new T.Vector3(s, 1, s)))); o.frustumCulled = false; o.renderOrder = -5; group.add(o); }
  // 돋은 것: 땅이 덮인 곳에
  const tufts: T.Matrix4[] = [], up = new T.Vector3(0, 1, 0); for (let z = 1; z < h - 1; z++) for (let x = 1; x < w - 1; x++) { if (cells[z * w + x] !== 1 || ruggy.has(z * w + x) || tufts.length >= 700 || !keep(x + 0.5, z + 0.5)) continue; const c = wide(x, z); if (c > 0.45 && r.chance(4 + c * 13)) tufts.push(new T.Matrix4().compose(new T.Vector3(x + 0.2 + r.int(60) / 100, 0, z + 0.2 + r.int(60) / 100), new T.Quaternion().setFromAxisAngle(up, r.int(628) / 100), new T.Vector3().setScalar(0.75 + r.int(60) / 100))); }
  if (tufts.length) { const o = new T.InstancedMesh(build(L.tuft()), skin(), tufts.length); tufts.forEach((q, i) => o.setMatrixAt(i, q)); o.frustumCulled = false; o.receiveShadow = true; group.add(o); }
  // 뒷벽의 장식
  const list: Record<string, T.Matrix4[]> = {}; let last = { x: -9, z: -9 }; for (const b of backs) { if (Math.abs(b.x - last.x) + Math.abs(b.z - last.z) < 2.4 || !r.chance(40)) continue; last = b; (list[L.hang[r.int(L.hang.length)]] ??= []).push(new T.Matrix4().makeTranslation(b.x, 1.14, b.z + 0.04)); }
  for (const [k, l] of Object.entries(list)) { const map = hangTex(k as Hang, L), lit = k === 'window'; textures.push(map); const o = new T.InstancedMesh(new T.PlaneGeometry(1.1, 1.7), new T.MeshLambertMaterial({ map, alphaTest: 0.4, side: T.DoubleSide, ...(lit ? { emissive: '#ffffff', emissiveMap: map, emissiveIntensity: 0.75 } : {}) }), l.length); l.forEach((q, i) => o.setMatrixAt(i, q)); o.frustumCulled = false; group.add(o); }
  return { cover: wide, textures };
}
