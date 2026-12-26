/** 던전 · 거점의 바닥, 벽, 소품. 지역마다 색과 소품이 다르다 */
import * as T from 'three';
import type { Floor } from '../../../../supabase/functions/_shared/edungeon/floor.ts';
import { Rng } from '../../../../supabase/functions/_shared/edungeon/rng.ts';
import { G, build, glow, skin, toon, type Bit } from './kit';

interface Theme { bg: string; stone: [string, string, string]; seam: string; crack: string | null; wall: string; top: string; sky: string; ground: string; sun: string; lamp: string; props: (() => Bit[])[]; lampBits: () => Bit[]; mote: string }
const { box } = G;
const rock = (a: string, b: string) => (): Bit[] => [{ g: G.ball(0), c: a, p: [0, 0.22, 0], r: [0.3, 0.6, 0], s: [0.9, 0.7, 0.8] }, { g: G.ball(0), c: b, p: [0.4, 0.14, 0.16], s: [0.46, 0.4, 0.44] }];
const stub = (a: string, b: string) => (): Bit[] => [{ g: box, c: b, p: [0, 0.1, 0], s: [0.9, 0.2, 0.9] }, { g: G.rod(8), c: a, p: [0, 0.6, 0], r: [0.06, 0, 0.05], s: [0.66, 0.9, 0.66] }, { g: box, c: b, p: [0.6, 0.12, 0.35], r: [0, 0.5, 0], s: [0.36, 0.24, 0.3] }];
const crystal = (c: string, d: string) => (): Bit[] => [{ g: G.gem(), c, p: [0, 0.5, 0], r: [0.1, 0, 0.15], s: [0.42, 1.3, 0.42], e: 0.55 }, { g: G.gem(), c: d, p: [0.3, 0.3, 0.08], r: [0, 0, -0.5], s: [0.3, 0.8, 0.3], e: 0.45 }, { g: G.gem(), c: d, p: [-0.28, 0.24, 0.1], r: [0, 0, 0.6], s: [0.24, 0.62, 0.24], e: 0.45 }];
const torch = (metal: string, fire: string, core: string) => (): Bit[] => [{ g: G.rod(6, 0.6), c: metal, p: [0, 0.4, 0], s: [0.3, 0.8, 0.3] }, { g: G.rod(6, 1.4), c: metal, p: [0, 0.88, 0], s: [0.42, 0.2, 0.42] }, { g: G.gem(), c: fire, p: [0, 1.2, 0], s: [0.42, 0.72, 0.42], e: 1 }, { g: G.gem(), c: core, p: [0, 1.12, 0.06], s: [0.24, 0.42, 0.3], e: 1 }];
const bones = (): Bit[] => [{ g: G.ball(1), c: '#e9dfc8', p: [0, 0.16, 0], s: [0.34, 0.3, 0.36] }, { g: box, c: '#2b2024', p: [0, 0.15, 0.17], s: [0.2, 0.08, 0.04] }, { g: box, c: '#d8ccb2', p: [0.34, 0.05, 0.1], r: [0, 0.7, 0], s: [0.5, 0.08, 0.09] }, { g: box, c: '#d8ccb2', p: [-0.3, 0.05, 0.16], r: [0, -0.5, 0], s: [0.44, 0.08, 0.09] }];
const coral = (): Bit[] => [{ g: G.rod(5, 0.7), c: '#ff7fa6', p: [0, 0.36, 0], s: [0.2, 0.72, 0.2] }, { g: G.rod(5, 0.7), c: '#ff7fa6', p: [0.2, 0.6, 0], r: [0, 0, -0.8], s: [0.14, 0.5, 0.14] }, { g: G.rod(5, 0.7), c: '#ff9ebb', p: [-0.18, 0.5, 0.04], r: [0, 0, 0.8], s: [0.14, 0.46, 0.14] }];
const pine = (): Bit[] => [{ g: G.rod(5), c: '#5a4636', p: [0, 0.2, 0], s: [0.18, 0.4, 0.18] }, ...[0, 1, 2].map((i) => ({ g: G.cone(6), c: i === 2 ? '#f4fbff' : '#7fa8b8', p: [0, 0.6 + i * 0.36, 0], s: [1 - i * 0.24, 0.6, 1 - i * 0.24] }) as Bit)];
const pot = (): Bit[] => [{ g: G.rod(7, 0.7), c: '#a5673a', p: [0, 0.26, 0], s: [0.5, 0.52, 0.5] }, { g: G.rod(7), c: '#c48a4e', p: [0, 0.54, 0], s: [0.42, 0.1, 0.42] }];
const barrel = (): Bit[] => [{ g: G.rod(8), c: '#8a5a34', p: [0, 0.4, 0], s: [0.62, 0.8, 0.62] }, { g: G.rod(8), c: '#4a4650', p: [0, 0.22, 0], s: [0.66, 0.08, 0.66] }, { g: G.rod(8), c: '#4a4650', p: [0, 0.6, 0], s: [0.66, 0.08, 0.66] }];
/** 0 불 · 1 물 · 2 바람 · 3 땅 · 4 거점 */
export const THEMES: Theme[] = [
  { bg: '#140a0e', stone: ['#4b3a42', '#54424a', '#433239'], seam: '#22161b', crack: '#ff7a24', wall: '#3a2b33', top: '#5e4850', sky: '#ffd9b8', ground: '#6b3a38', sun: '#ffe2c0', lamp: '#ff9a4a', props: [rock('#4a363e', '#5e4850'), stub('#5a464e', '#6a555c'), bones, crystal('#ff8a3a', '#ff5a2a')], lampBits: torch('#3a3038', '#ff7a1f', '#ffe27a'), mote: '#ff9a3a' },
  { bg: '#07131f', stone: ['#3f6478', '#48707f', '#38596c'], seam: '#1e3648', crack: null, wall: '#2b4a60', top: '#4d7a8c', sky: '#cfeaff', ground: '#2d5570', sun: '#e2f4ff', lamp: '#6fd6ff', props: [coral, rock('#3a5c70', '#4d7a8c'), stub('#527a8a', '#64909e'), crystal('#7fe3ff', '#4fb6e8')], lampBits: torch('#2f4a5c', '#4fc4ff', '#e2fbff'), mote: '#9fe8ff' },
  { bg: '#101a2c', stone: ['#93a9c4', '#a2b7cf', '#8499b6'], seam: '#5f7594', crack: null, wall: '#64789a', top: '#e4f0fb', sky: '#f0f8ff', ground: '#6f86a8', sun: '#ffffff', lamp: '#a8ffd8', props: [pine, crystal('#bfeaff', '#8fd0ff'), rock('#7288a8', '#e4f0fb'), stub('#8ba0be', '#a9bcd4')], lampBits: torch('#5a6d8c', '#7dffc4', '#f2fff8'), mote: '#ffffff' },
  { bg: '#130f0a', stone: ['#77664a', '#837153', '#6b5b41'], seam: '#3f3422', crack: null, wall: '#574a35', top: '#8f7d5c', sky: '#fff0cc', ground: '#6b5636', sun: '#ffeec6', lamp: '#ffd06a', props: [pot, stub('#84745a', '#96866a'), rock('#66573f', '#8f7d5c'), bones], lampBits: torch('#4a3f2c', '#ffc03a', '#fff3b8'), mote: '#ffe08a' },
  { bg: '#0e0d18', stone: ['#5d5a72', '#67647d', '#545168'], seam: '#322f42', crack: null, wall: '#3f3c52', top: '#6d6985', sky: '#dcd8ff', ground: '#4a3f58', sun: '#ffe9cc', lamp: '#ffb35a', props: [barrel, pot, rock('#4c495f', '#6d6985'), barrel], lampBits: torch('#3a3748', '#ff9a3a', '#ffe9a0'), mote: '#ffcf8a' },
];
const N = 4, PX = 24;
/** 바닥 판 그림: 돌판 네 가지 × (보통 · 갈라짐). 한 칸 = 24픽셀 */
function tileTex(th: Theme, region: number): T.CanvasTexture {
  const c = document.createElement('canvas'); c.width = PX * N; c.height = PX * 2; const g = c.getContext('2d')!, r = new Rng(77 + region);
  for (let j = 0; j < 2; j++) for (let i = 0; i < N; i++) {
    const x = i * PX, y = j * PX; g.fillStyle = th.stone[i % 3]; g.fillRect(x, y, PX, PX);
    for (let k = 0; k < 22; k++) { g.fillStyle = r.chance(50) ? 'rgba(255,255,255,.06)' : 'rgba(0,0,0,.1)'; g.fillRect(x + r.int(PX - 2), y + r.int(PX - 2), 1 + r.int(3), 1 + r.int(2)); }
    g.fillStyle = 'rgba(255,255,255,.1)'; g.fillRect(x, y, PX, 1); g.fillRect(x, y, 1, PX);
    g.fillStyle = th.seam; g.fillRect(x, y + PX - 1, PX, 1); g.fillRect(x + PX - 1, y, 1, PX);
    if (i === 1) g.fillRect(x + 11, y, 1, PX); if (i === 2) { g.fillRect(x, y + 11, PX, 1); }
    if (j) { let a = x + 3 + r.int(6), b = y + 2; g.fillStyle = th.crack ?? th.seam; while (b < y + PX - 3) { g.fillRect(a, b, th.crack ? 2 : 1, 2); a = Math.min(x + PX - 4, Math.max(x + 2, a + r.int(5) - 1)); b += 1 + r.int(2); } }
  }
  const t = new T.CanvasTexture(c); t.magFilter = T.NearestFilter; t.minFilter = T.NearestFilter; t.generateMipmaps = false; t.colorSpace = T.SRGBColorSpace; return t;
}
export interface Stage { group: T.Group; theme: Theme; lamps: { x: number; z: number }[]; flames: T.InstancedMesh | null; dispose(): void }
export function buildStage(f: Floor, region: number, seed: number, clear: { x: number; z: number; r: number }[] = []): Stage {
  const th = THEMES[region], group = new T.Group(), r = new Rng(seed ^ 0x5bd1e995), { w, h, cells } = f, at = (x: number, z: number) => (x < 0 || z < 0 || x >= w || z >= h ? 0 : cells[z * w + x] ? 1 : 0);
  const pos: number[] = [], uv: number[] = [], col: number[] = [], idx: number[] = [], walls: [number, number, number][] = [];
  for (let z = 0; z < h; z++) for (let x = 0; x < w; x++) {
    if (at(x, z)) {
      const b = pos.length / 3, kind = r.int(N), v = r.chance(th.crack ? 12 : 9) ? 1 : 0;
      pos.push(x, 0, z, x + 1, 0, z, x + 1, 0, z + 1, x, 0, z + 1);
      const u0 = kind / N + 0.0005, u1 = (kind + 1) / N - 0.0005, v0 = 1 - v / 2, v1 = 1 - (v + 1) / 2; uv.push(u0, v0, u1, v0, u1, v1, u0, v1); idx.push(b, b + 3, b + 2, b, b + 2, b + 1);
      // 벽 가까운 모서리는 어둡게
      for (const [cx, cz] of [[x, z], [x + 1, z], [x + 1, z + 1], [x, z + 1]]) { const s = (at(cx - 1, cz - 1) + at(cx, cz - 1) + at(cx - 1, cz) + at(cx, cz)) / 4, q = 0.5 + 0.5 * s; col.push(q, q, q); }
    } else if (at(x - 1, z) || at(x + 1, z) || at(x, z - 1) || at(x, z + 1) || at(x - 1, z - 1) || at(x + 1, z + 1) || at(x + 1, z - 1) || at(x - 1, z + 1)) {
      // 화면 앞쪽(남쪽) 벽은 낮게: 방 안을 가리지 않는다
      const front = at(x, z - 1) || at(x, z - 2) || at(x - 1, z - 1) || at(x + 1, z - 1);
      walls.push([x, z, front ? 0.42 : 1.7 + r.int(4) * 0.22]);
    }
  }
  const fg = new T.BufferGeometry(); fg.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); fg.setAttribute('uv', new T.Float32BufferAttribute(uv, 2)); fg.setAttribute('color', new T.Float32BufferAttribute(col, 3)); fg.setIndex(idx); fg.computeVertexNormals();
  const tex = tileTex(th, region), fm = new T.Mesh(fg, toon({ map: tex, vertexColors: true })); fm.receiveShadow = true; group.add(fm);
  const M = new T.Matrix4(), Q = new T.Quaternion(), P = new T.Vector3(), S = new T.Vector3(), UP = new T.Vector3(0, 1, 0), C = new T.Color();
  const wg = build([{ g: box, c: '#ffffff', p: [0, 0.5, 0] }]), side = new T.InstancedMesh(wg, skin(), walls.length), cap = new T.InstancedMesh(build([{ g: box, c: '#ffffff', p: [0, 0, 0] }]), skin(), walls.length);
  walls.forEach(([x, z, hh], i) => {
    side.setMatrixAt(i, M.compose(P.set(x + 0.5, 0, z + 0.5), Q.identity(), S.set(1, hh, 1))); side.setColorAt(i, C.set(th.wall).multiplyScalar(0.86 + r.int(5) * 0.07));
    cap.setMatrixAt(i, M.compose(P.set(x + 0.5, hh + 0.05, z + 0.5), Q.identity(), S.set(1.04, 0.14, 1.04))); cap.setColorAt(i, C.set(th.top).multiplyScalar(0.88 + r.int(5) * 0.06));
  });
  side.frustumCulled = cap.frustumCulled = false; group.add(side, cap);
  // 소품: 벽에 붙은 바닥 칸에만 (길을 막지 않는다)
  const spots: { x: number; z: number; back: boolean }[] = [];
  for (let z = 1; z < h - 1; z++) for (let x = 1; x < w - 1; x++) if (at(x, z)) { const n = at(x - 1, z) + at(x + 1, z) + at(x, z - 1) + at(x, z + 1); if (n === 2 || (n === 3 && !at(x, z - 1))) spots.push({ x: x + 0.5, z: z + 0.5, back: !at(x, z - 1) }); }
  const lists: { x: number; z: number; s: number; a: number }[][] = th.props.map(() => []), lamps: { x: number; z: number }[] = [];
  for (const s of spots) {
    if (clear.some((c) => Math.hypot(c.x - s.x, c.z - s.z) < c.r) || Math.hypot(f.start.x - s.x, f.start.z - s.z) < 2) continue;
    if (s.back && r.chance(16) && !lamps.some((l) => Math.hypot(l.x - s.x, l.z - s.z) < 4)) { lamps.push({ x: s.x, z: s.z - 0.2 }); continue; }
    if (r.chance(24)) lists[r.int(lists.length)].push({ x: s.x, z: s.z - (s.back ? 0.2 : 0), s: 0.75 + r.int(5) * 0.1, a: r.int(7) });
  }
  const inst = (bits: Bit[], l: { x: number; z: number; s?: number; a?: number }[]) => { if (!l.length) return; const m = new T.InstancedMesh(build(bits), skin(), l.length); l.forEach((o, i) => m.setMatrixAt(i, M.compose(P.set(o.x, 0, o.z), Q.setFromAxisAngle(UP, (o.a ?? 0) * 0.9), S.setScalar(o.s ?? 1)))); m.frustumCulled = false; group.add(m); };
  th.props.forEach((p, i) => inst(p(), lists[i])); inst(th.lampBits(), lamps);
  // 등불이 바닥에 비친 빛
  let flames: T.InstancedMesh | null = null;
  if (lamps.length) {
    const pg = new T.CircleGeometry(1, 14); pg.rotateX(-Math.PI / 2); flames = new T.InstancedMesh(pg, glow({ color: th.lamp, opacity: 0.16 }), lamps.length * 2);
    lamps.forEach((l, i) => { flames!.setMatrixAt(i * 2, M.compose(P.set(l.x, 0.03, l.z + 0.4), Q.identity(), S.set(2.3, 1, 2))); flames!.setMatrixAt(i * 2 + 1, M.compose(P.set(l.x, 0.04, l.z + 0.4), Q.identity(), S.set(1.3, 1, 1.1))); });
    flames.frustumCulled = false; group.add(flames);
  }
  return { group, theme: th, lamps, flames, dispose() { group.traverse((o) => { if (o instanceof T.Mesh) { o.geometry.dispose(); (o.material as T.Material).dispose(); if (o instanceof T.InstancedMesh) o.dispose(); } }); tex.dispose(); } };
}
