/** 던전 · 거점의 바닥, 벽, 소품. 지역마다 색과 소품이 다르다 */
import * as T from 'three';
import type { Floor } from '../../../../supabase/functions/_shared/edungeon/floor.ts';
import { Rng } from '../../../../supabase/functions/_shared/edungeon/rng.ts';
import { G, build, glow, skin, softTex, type Bit } from './kit';
import { KINDS, capTex, floorTex, wallTex } from './stone';

interface Theme { bg: string; stone: [string, string, string]; seam: string; crack: string | null; wall: string; top: string; sky: string; ground: string; sun: string; lamp: string; props: (() => Bit[])[]; lampBits: () => Bit[]; mote: string }
const { box } = G;
const rock = (a: string, b: string) => (): Bit[] => [{ g: G.rock(), c: a, p: [0, 0.22, 0], r: [0.3, 0.6, 0], s: [0.9, 0.7, 0.8] }, { g: G.rock(), c: b, p: [0.4, 0.14, 0.16], s: [0.46, 0.4, 0.44] }];
const stub = (a: string, b: string) => (): Bit[] => [{ g: box, c: b, p: [0, 0.1, 0], s: [0.9, 0.2, 0.9] }, { g: G.rod(8), c: a, p: [0, 0.6, 0], r: [0.06, 0, 0.05], s: [0.66, 0.9, 0.66] }, { g: box, c: b, p: [0.6, 0.12, 0.35], r: [0, 0.5, 0], s: [0.36, 0.24, 0.3] }];
const crystal = (c: string, d: string) => (): Bit[] => [{ g: G.gem(), c, p: [0, 0.5, 0], r: [0.1, 0, 0.15], s: [0.42, 1.3, 0.42], e: 0.55 }, { g: G.gem(), c: d, p: [0.3, 0.3, 0.08], r: [0, 0, -0.5], s: [0.3, 0.8, 0.3], e: 0.45 }, { g: G.gem(), c: d, p: [-0.28, 0.24, 0.1], r: [0, 0, 0.6], s: [0.24, 0.62, 0.24], e: 0.45 }];
const torch = (metal: string, fire: string, core: string) => (): Bit[] => [{ g: G.rod(6, 0.6), c: metal, p: [0, 0.4, 0], s: [0.3, 0.8, 0.3] }, { g: G.rod(6, 1.4), c: metal, p: [0, 0.88, 0], s: [0.42, 0.2, 0.42] }, { g: G.drop(), c: fire, p: [0, 1.3, 0], s: [0.46, 0.8, 0.46], e: 1 }, { g: G.drop(), c: core, p: [0, 1.22, 0.1], s: [0.26, 0.46, 0.34], e: 1 }, { g: G.drop(), c: fire, p: [0.16, 1.16, 0.04], r: [0, 0, -0.35], s: [0.2, 0.42, 0.2], e: 1 }];
const bones = (): Bit[] => [{ g: G.ball(1), c: '#e9dfc8', p: [0, 0.16, 0], s: [0.34, 0.3, 0.36] }, { g: box, c: '#2b2024', p: [0, 0.15, 0.17], s: [0.2, 0.08, 0.04] }, { g: box, c: '#d8ccb2', p: [0.34, 0.05, 0.1], r: [0, 0.7, 0], s: [0.5, 0.08, 0.09] }, { g: box, c: '#d8ccb2', p: [-0.3, 0.05, 0.16], r: [0, -0.5, 0], s: [0.44, 0.08, 0.09] }];
const coral = (): Bit[] => [{ g: G.rod(5, 0.7), c: '#ff7fa6', p: [0, 0.36, 0], s: [0.2, 0.72, 0.2] }, { g: G.rod(5, 0.7), c: '#ff7fa6', p: [0.2, 0.6, 0], r: [0, 0, -0.8], s: [0.14, 0.5, 0.14] }, { g: G.rod(5, 0.7), c: '#ff9ebb', p: [-0.18, 0.5, 0.04], r: [0, 0, 0.8], s: [0.14, 0.46, 0.14] }];
const pine = (): Bit[] => [{ g: G.rod(5), c: '#5a4636', p: [0, 0.2, 0], s: [0.18, 0.4, 0.18] }, ...[0, 1, 2].map((i) => ({ g: G.cone(6), c: i === 2 ? '#f4fbff' : '#7fa8b8', p: [0, 0.6 + i * 0.36, 0], s: [1 - i * 0.24, 0.6, 1 - i * 0.24] }) as Bit)];
const pot = (): Bit[] => [{ g: G.rod(7, 0.7), c: '#a5673a', p: [0, 0.26, 0], s: [0.5, 0.52, 0.5] }, { g: G.rod(7), c: '#c48a4e', p: [0, 0.54, 0], s: [0.42, 0.1, 0.42] }];
const barrel = (): Bit[] => [{ g: G.rod(8), c: '#8a5a34', p: [0, 0.4, 0], s: [0.62, 0.8, 0.62] }, { g: G.rod(8), c: '#4a4650', p: [0, 0.22, 0], s: [0.66, 0.08, 0.66] }, { g: G.rod(8), c: '#4a4650', p: [0, 0.6, 0], s: [0.66, 0.08, 0.66] }];
/** 0 불 · 1 물 · 2 바람 · 3 땅 · 4 거점 */
export const THEMES: Theme[] = [
  { bg: '#140a0e', stone: ['#4b3a42', '#54424a', '#433239'], seam: '#22161b', crack: '#ff7a24', wall: '#3a2b33', top: '#5e4850', sky: '#ffd9b8', ground: '#6b3a38', sun: '#ffe2c0', lamp: '#ff9a4a', props: [rock('#4a363e', '#5e4850'), stub('#5a464e', '#6a555c'), bones, crystal('#ff8a3a', '#ff5a2a')], lampBits: torch('#3a3038', '#ff7a1f', '#ffe27a'), mote: '#ff9a3a' },
  { bg: '#07131f', stone: ['#3f6478', '#48707f', '#38596c'], seam: '#1e3648', crack: null, wall: '#2b4a60', top: '#4d7a8c', sky: '#cfeaff', ground: '#2d5570', sun: '#e2f4ff', lamp: '#6fd6ff', props: [coral, rock('#3a5c70', '#4d7a8c'), stub('#527a8a', '#64909e'), crystal('#7fe3ff', '#4fb6e8')], lampBits: torch('#2f4a5c', '#4fc4ff', '#e2fbff'), mote: '#9fe8ff' },
  { bg: '#101a2c', stone: ['#6d819c', '#788da8', '#61758f'], seam: '#44566f', crack: null, wall: '#4a5c7a', top: '#b4c6da', sky: '#d6e6f8', ground: '#4d6180', sun: '#f2f8ff', lamp: '#a8ffd8', props: [pine, crystal('#bfeaff', '#8fd0ff'), rock('#7288a8', '#e4f0fb'), stub('#8ba0be', '#a9bcd4')], lampBits: torch('#5a6d8c', '#7dffc4', '#f2fff8'), mote: '#ffffff' },
  { bg: '#130f0a', stone: ['#75695a', '#817463', '#695e50'], seam: '#3f3422', crack: null, wall: '#574a35', top: '#8f7d5c', sky: '#fff0cc', ground: '#6b5636', sun: '#ffeec6', lamp: '#ffd06a', props: [pot, stub('#84745a', '#96866a'), rock('#66573f', '#8f7d5c'), bones], lampBits: torch('#4a3f2c', '#ffc03a', '#fff3b8'), mote: '#ffe08a' },
  { bg: '#0e0d18', stone: ['#5d5a72', '#67647d', '#545168'], seam: '#322f42', crack: null, wall: '#3f3c52', top: '#6d6985', sky: '#dcd8ff', ground: '#4a3f58', sun: '#ffe9cc', lamp: '#ffb35a', props: [barrel, pot, rock('#4c495f', '#6d6985'), barrel], lampBits: torch('#3a3748', '#ff9a3a', '#ffe9a0'), mote: '#ffcf8a' },
];
/** 뒷벽 높이 · 화면 앞쪽 벽 높이 */
const HIGH = 2.1, LOW = 0.4;
export interface Stage { group: T.Group; theme: Theme; lamps: { x: number; z: number }[]; flames: T.InstancedMesh | null; dispose(): void }
export function buildStage(f: Floor, region: number, seed: number, clear: { x: number; z: number; r: number }[] = []): Stage {
  const th = THEMES[region], group = new T.Group(), r = new Rng(seed ^ 0x5bd1e995), { w, h, cells } = f, at = (x: number, z: number) => (x < 0 || z < 0 || x >= w || z >= h ? 0 : cells[z * w + x] ? 1 : 0);
  const pos: number[] = [], uv: number[] = [], col: number[] = [], idx: number[] = [], high = new Map<number, number>();
  for (let z = 0; z < h; z++) for (let x = 0; x < w; x++) {
    if (at(x, z)) {
      const b = pos.length / 3, kind = r.int(KINDS), v = r.chance(th.crack ? 12 : 9) ? 1 : 0;
      pos.push(x, 0, z, x + 1, 0, z, x + 1, 0, z + 1, x, 0, z + 1);
      const u0 = kind / KINDS + 0.001, u1 = (kind + 1) / KINDS - 0.001, v0 = 1 - v / 2, v1 = 1 - (v + 1) / 2; uv.push(u0, v0, u1, v0, u1, v1, u0, v1); idx.push(b, b + 3, b + 2, b, b + 2, b + 1);
      // 벽 가까운 모서리는 어둡게
      for (const [cx, cz] of [[x, z], [x + 1, z], [x + 1, z + 1], [x, z + 1]]) { const s = (at(cx - 1, cz - 1) + at(cx, cz - 1) + at(cx - 1, cz) + at(cx, cz)) / 4, q = 0.42 + 0.58 * s; col.push(q, q, q); }
    } else if (at(x - 1, z) || at(x + 1, z) || at(x, z - 1) || at(x, z + 1) || at(x - 1, z - 1) || at(x + 1, z + 1) || at(x + 1, z - 1) || at(x - 1, z + 1)) {
      // 화면 앞쪽(남쪽) 벽은 낮게: 방 안을 가리지 않는다
      const front = at(x, z - 1) || at(x, z - 2) || at(x - 1, z - 1) || at(x + 1, z - 1);
      high.set(z * w + x, front ? LOW : HIGH);
    }
  }
  const fg = new T.BufferGeometry(); fg.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); fg.setAttribute('uv', new T.Float32BufferAttribute(uv, 2)); fg.setAttribute('color', new T.Float32BufferAttribute(col, 3)); fg.setIndex(idx); fg.computeVertexNormals();
  const ft = floorTex(th.stone, th.seam, th.crack, 77 + region), fm = new T.Mesh(fg, new T.MeshLambertMaterial({ map: ft.map, vertexColors: true, ...(ft.lit ? { emissive: '#ffffff', emissiveMap: ft.lit, emissiveIntensity: 1.1 } : {}) })); fm.receiveShadow = true; group.add(fm);
  const M = new T.Matrix4(), Q = new T.Quaternion(), P = new T.Vector3(), S = new T.Vector3(), UP = new T.Vector3(0, 1, 0);
  // 벽: 옆보다 높은 쪽 면만 만들고 벽돌 무늬를 잇는다. 아래로 갈수록 어둡다
  const quads = () => ({ p: [] as number[], u: [] as number[], c: [] as number[], i: [] as number[] }), wq = quads(), cq = quads(), H = (x: number, z: number) => (at(x, z) ? 0 : (high.get(z * w + x) ?? 0));
  const quad = (q: ReturnType<typeof quads>, v: number[][], uvs: number[][], shade: number[]) => { const b = q.p.length / 3; v.forEach((a, k) => { q.p.push(...a); q.u.push(...uvs[k]); q.c.push(shade[k], shade[k], shade[k]); }); q.i.push(b, b + 1, b + 2, b, b + 2, b + 3); };
  const posts: { x: number; z: number }[] = [];
  for (const [k, hh] of high) {
    const x = k % w, z = (k - x) / w, t = 0.9 + r.int(5) * 0.04;
    for (const [dx, dz, x0, z0, x1, z1] of [[0, 1, x, z + 1, x + 1, z + 1], [0, -1, x + 1, z, x, z], [1, 0, x + 1, z + 1, x + 1, z], [-1, 0, x, z, x, z + 1]]) {
      const lo = H(x + dx, z + dz); if (lo >= hh || (z + dz < 0 && dz)) continue; const a = dz ? x0 / 2 : z0 / 2, b = dz ? x1 / 2 : z1 / 2, s0 = 0.75 + 0.5 * (lo / HIGH), s1 = 1 + 0.5 * (hh / HIGH);
      quad(wq, [[x0, lo, z0], [x1, lo, z1], [x1, hh, z1], [x0, hh, z0]], [[a, lo], [b, lo], [b, hh], [a, hh]], [s0 * t, s0 * t, s1 * t, s1 * t]);
    }
    const u = ((x * 7 + z * 13) % 2) / 2; quad(cq, [[x, hh, z + 1], [x + 1, hh, z + 1], [x + 1, hh, z], [x, hh, z]], [[u, 0], [u + 0.5, 0], [u + 0.5, 1], [u, 1]], [t, t, t, t]);
    if (hh === HIGH && at(x, z + 1) && (x + (z % 3)) % 4 === 0) posts.push({ x: x + 0.5, z: z + 1 });
  }
  const wtex = wallTex(th.wall, th.seam, region), ctex = capTex(th.top, th.seam, region);
  for (const [q, m] of [[wq, wtex], [cq, ctex]] as const) { const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(q.p, 3)); g.setAttribute('uv', new T.Float32BufferAttribute(q.u, 2)); g.setAttribute('color', new T.Float32BufferAttribute(q.c, 3)); g.setIndex(q.i); g.computeVertexNormals(); const o = new T.Mesh(g, new T.MeshLambertMaterial({ map: m, vertexColors: true })); o.castShadow = o.receiveShadow = true; group.add(o); }
  // 소품: 벽에 붙은 바닥 칸에만 (길을 막지 않는다)
  const spots: { x: number; z: number; back: boolean }[] = [];
  for (let z = 1; z < h - 1; z++) for (let x = 1; x < w - 1; x++) if (at(x, z)) { const n = at(x - 1, z) + at(x + 1, z) + at(x, z - 1) + at(x, z + 1); if (n === 2 || (n === 3 && !at(x, z - 1))) spots.push({ x: x + 0.5, z: z + 0.5, back: !at(x, z - 1) }); }
  const lists: { x: number; z: number; s: number; a: number }[][] = th.props.map(() => []), lamps: { x: number; z: number }[] = [];
  for (const s of spots) {
    if (clear.some((c) => Math.hypot(c.x - s.x, c.z - s.z) < c.r) || Math.hypot(f.start.x - s.x, f.start.z - s.z) < 2) continue;
    if (s.back && r.chance(16) && !lamps.some((l) => Math.hypot(l.x - s.x, l.z - s.z) < 4)) { lamps.push({ x: s.x, z: s.z - 0.2 }); continue; }
    if (r.chance(24)) lists[r.int(lists.length)].push({ x: s.x, z: s.z - (s.back ? 0.2 : 0), s: 0.75 + r.int(5) * 0.1, a: r.int(7) });
  }
  const inst = (bits: Bit[], l: { x: number; z: number; s?: number; a?: number }[]) => { if (!l.length) return; const m = new T.InstancedMesh(build(bits), skin(), l.length); l.forEach((o, i) => m.setMatrixAt(i, M.compose(P.set(o.x, 0, o.z), Q.setFromAxisAngle(UP, (o.a ?? 0) * 0.9), S.setScalar(o.s ?? 1)))); m.frustumCulled = false; m.castShadow = m.receiveShadow = true; group.add(m); };
  inst([{ g: box, c: th.top, p: [0, 0.12, 0.02], s: [0.56, 0.24, 0.36] }, { g: box, c: th.stone[1], p: [0, 1.05, 0], s: [0.4, 1.9, 0.26] }, { g: box, c: th.top, p: [0, 2.04, 0.02], s: [0.58, 0.26, 0.38] }], posts.filter((p) => !lamps.some((l) => Math.abs(l.x - p.x) < 0.6 && Math.abs(l.z - p.z) < 1.2)));
  th.props.forEach((p, i) => inst(p(), lists[i])); inst(th.lampBits(), lamps);
  // 등불이 바닥에 비친 빛
  let flames: T.InstancedMesh | null = null;
  if (lamps.length) {
    const pg = new T.PlaneGeometry(2, 2); pg.rotateX(-Math.PI / 2); flames = new T.InstancedMesh(pg, glow({ color: th.lamp, map: softTex, opacity: 0.5 }), lamps.length * 2);
    const face = new T.Quaternion().setFromAxisAngle(new T.Vector3(1, 0, 0), Math.PI / 4);
    lamps.forEach((l, i) => { flames!.setMatrixAt(i * 2, M.compose(P.set(l.x, 0.03, l.z + 0.5), Q.identity(), S.set(3.1, 1, 2.6))); flames!.setMatrixAt(i * 2 + 1, M.compose(P.set(l.x, 1.35, l.z + 0.25), face, S.set(1.25, 1, 1.25))); });
    flames.frustumCulled = false; group.add(flames);
  }
  return { group, theme: th, lamps, flames, dispose() { group.traverse((o) => { if (o instanceof T.Mesh) { o.geometry.dispose(); (o.material as T.Material).dispose(); if (o instanceof T.InstancedMesh) o.dispose(); } }); for (const t of [ft.map, ft.lit, wtex, ctex]) t?.dispose(); } };
}
