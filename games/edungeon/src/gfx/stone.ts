/** 돌 질감을 그린다: 바닥 돌판 · 벽돌 · 벽 윗면. 그림 파일 없이 지역 색으로 만든다 */
import * as T from 'three';
import { Rng } from '../../../../supabase/functions/_shared/edungeon/rng.ts';

const mk = (w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] => { const c = document.createElement('canvas'); c.width = w; c.height = h; return [c, c.getContext('2d')!]; };
const tex = (c: HTMLCanvasElement, wrap = false): T.CanvasTexture => { const t = new T.CanvasTexture(c); t.colorSpace = T.SRGBColorSpace; t.anisotropy = 4; if (wrap) t.wrapS = t.wrapT = T.RepeatWrapping; return t; };
/** 돌 하나: 얼룩 · 빛 받는 위쪽 모서리 · 그늘진 아래쪽 모서리 */
function slab(g: CanvasRenderingContext2D, r: Rng, x: number, y: number, w: number, h: number, color: string, rad = 9): void {
  const f = (n: number) => r.int(1000) / 1000 * n;
  g.save(); g.beginPath(); g.roundRect(x, y, w, h, rad); g.clip(); g.fillStyle = color; g.fillRect(x, y, w, h);
  g.fillStyle = r.chance(50) ? `rgba(255,255,255,${f(0.09)})` : `rgba(0,0,0,${f(0.13)})`; g.fillRect(x, y, w, h);
  for (let i = 0; i < (w * h) / 900; i++) { const a = x + f(w), b = y + f(h), q = 8 + f(34), d = g.createRadialGradient(a, b, 0, a, b, q), c = r.chance(45) ? '255,255,255' : '0,0,0'; d.addColorStop(0, `rgba(${c},.075)`); d.addColorStop(1, `rgba(${c},0)`); g.fillStyle = d; g.fillRect(a - q, b - q, q * 2, q * 2); }
  for (let i = 0; i < (w * h) / 150; i++) { g.fillStyle = r.chance(50) ? 'rgba(255,255,255,.07)' : 'rgba(0,0,0,.12)'; g.beginPath(); g.arc(x + f(w), y + f(h), 0.5 + f(1.5), 0, 7); g.fill(); }
  for (let i = 0; i < 2; i++) if (r.chance(40)) { g.strokeStyle = 'rgba(0,0,0,.2)'; g.lineWidth = 1.2; g.beginPath(); let a = x + f(w), b = y + f(h); g.moveTo(a, b); for (let k = 0; k < 4; k++) g.lineTo((a += f(26) - 13), (b += f(22) - 6)); g.stroke(); }
  g.lineWidth = 5; g.strokeStyle = 'rgba(255,255,255,.13)'; g.beginPath(); g.moveTo(x + 1, y + h - rad); g.lineTo(x + 1, y + rad); g.quadraticCurveTo(x + 1, y + 1, x + rad, y + 1); g.lineTo(x + w - rad, y + 1); g.stroke();
  g.lineWidth = 7; g.strokeStyle = 'rgba(0,0,0,.26)'; g.beginPath(); g.moveTo(x + rad, y + h); g.lineTo(x + w - rad, y + h); g.quadraticCurveTo(x + w, y + h, x + w, y + h - rad); g.lineTo(x + w, y + rad); g.stroke(); g.restore();
}
/** 못의 물결: 사방으로 이어지는 무늬 */
export function poolTex(deep: string, light: string): T.CanvasTexture {
  const N = 256, [c, g] = mk(N, N), r = new Rng(deep.length * 77 + parseInt(light.slice(1), 16)); g.fillStyle = deep; g.fillRect(0, 0, N, N);
  const each = (f: (x: number, y: number) => void, x: number, y: number) => { for (const a of [-N, 0, N]) for (const b of [-N, 0, N]) f(x + a, y + b); };
  for (let i = 0; i < 26; i++) { const q = 24 + r.int(46), o = 0.1 + r.int(18) / 100; each((x, y) => { const d = g.createRadialGradient(x, y, 0, x, y, q); d.addColorStop(0, light); d.addColorStop(1, light + '00'); g.globalAlpha = o; g.fillStyle = d; g.fillRect(x - q, y - q, q * 2, q * 2); }, r.int(N), r.int(N)); }
  g.strokeStyle = light; g.lineCap = 'round';
  for (let i = 0; i < 20; i++) { const a = r.int(N), b = r.int(N), l = 14 + r.int(26), k = r.int(16) - 8; g.globalAlpha = 0.3 + r.int(40) / 100; g.lineWidth = 2 + r.int(4); each((x, y) => { g.beginPath(); g.moveTo(x - l, y); g.quadraticCurveTo(x, y + k, x + l, y + r.int(3)); g.stroke(); }, a, b); }
  return tex(c, true);
}
export const KINDS = 4;
/** 바닥: 돌판 네 가지 × (보통 · 갈라짐). lit = 갈라진 틈에서 새는 빛, bump = 높낮이 (빛나는 금을 칠하기 전의 그림: 밝은 금이 솟은 것으로 읽히지 않게) */
export function floorTex(stone: string[], seam: string, crack: string | null, seed: number): { map: T.CanvasTexture; lit: T.CanvasTexture | null; bump: T.CanvasTexture } {
  const N = 256, [c, g] = mk(N * KINDS, N * 2), [c2, g2] = mk((N * KINDS) / 2, N), r = new Rng(seed); g.fillStyle = seam; g.fillRect(0, 0, c.width, c.height); g2.fillStyle = '#000'; g2.fillRect(0, 0, c2.width, c2.height); g2.scale(0.5, 0.5); const cracks: Path2D[] = [];
  for (let j = 0; j < 2; j++) for (let i = 0; i < KINDS; i++) {
    const x = i * N, y = j * N, a = stone[i % 3], b = stone[(i + 1) % 3], p = 4;
    if (i === 1) { slab(g, r, x + p, y + p, N / 2 - p * 1.5, N - p * 2, a); slab(g, r, x + N / 2 + p / 2, y + p, N / 2 - p * 1.5, N - p * 2, b); }
    else if (i === 2) { slab(g, r, x + p, y + p, N - p * 2, N * 0.45 - p, a); slab(g, r, x + p, y + N * 0.45 + p, N * 0.6 - p, N * 0.55 - p * 2, b); slab(g, r, x + N * 0.6 + p, y + N * 0.45 + p, N * 0.4 - p * 2, N * 0.55 - p * 2, a); }
    else slab(g, r, x + p, y + p, N - p * 2, N - p * 2, a, 13);
    if (!j) continue;
    // 금: 가운데 줄기와 잔가지
    const path = new Path2D(), rnd = (n: number) => (r.int(1000) / 1000) * n; let u = x + N * 0.25 + rnd(N * 0.4), v = y + 22; path.moveTo(u, v);
    while (v < y + N - 34) { u = Math.min(x + N - 26, Math.max(x + 26, u + rnd(56) - 28)); v += 12 + rnd(22); path.lineTo(u, v); if (r.chance(45)) { path.lineTo(Math.min(x + N - 18, Math.max(x + 18, u + rnd(70) - 35)), Math.min(y + N - 18, v + rnd(20))); path.moveTo(u, v); } }
    g.lineJoin = g.lineCap = 'round'; g.strokeStyle = 'rgba(0,0,0,.55)'; g.lineWidth = 9; g.stroke(path);
    if (crack) { cracks.push(path); g2.lineJoin = g2.lineCap = 'round'; g2.strokeStyle = crack; for (const [w, o] of [[34, 0.07], [20, 0.13], [10, 0.28], [4, 1]]) { g2.globalAlpha = o; g2.lineWidth = w; g2.stroke(path); } g2.globalAlpha = 1; }
  }
  const map = tex(c); if (!crack) return { map, lit: null, bump: map };
  const [c3, g3] = mk(c.width, c.height); g3.drawImage(c, 0, 0); g.lineJoin = g.lineCap = 'round'; g.strokeStyle = crack; g.lineWidth = 3.5; for (const q of cracks) g.stroke(q);
  return { map, lit: tex(c2), bump: tex(c3) };
}
/** 벽돌: 가로 2칸 · 세로 1칸이 이어지는 무늬 */
export function wallTex(color: string, seam: string, seed: number): T.CanvasTexture {
  const W = 512, H = 256, [c, g] = mk(W, H), r = new Rng(seed ^ 991); g.fillStyle = seam; g.fillRect(0, 0, W, H);
  for (let y = 0; y < 3; y++) { const h = H / 3, n = 4, w = W / n, off = y % 2 ? w / 2 : 0; for (let i = 0; i < n; i++) { const x = i * w + off, s = r.int(1e6); for (const q of x + w > W ? [x, x - W] : [x]) slab(g, new Rng(s), q + 2.5, y * h + 2.5, w - 5, h - 5, color, 8); } }
  return tex(c, true);
}
/** 벽 윗면: 한 칸에 돌 하나 */
export function capTex(color: string, seam: string, seed: number): T.CanvasTexture {
  const N = 256, [c, g] = mk(N * 2, N), r = new Rng(seed ^ 313); g.fillStyle = seam; g.fillRect(0, 0, N * 2, N); for (let i = 0; i < 2; i++) slab(g, r, i * N + 3, 3, N - 6, N - 6, color, 12); return tex(c, true);
}
