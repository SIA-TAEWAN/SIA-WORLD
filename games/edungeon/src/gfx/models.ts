/** 코드로 만든 모델: 몬스터 16종 · 보스 4 · 거점 사람과 물건. 모두 앞(+z)을 보고, 발이 y=0 이다 */
import * as T from 'three';
import type { Role } from '../../../../supabase/functions/_shared/edungeon/data.ts';
import { G, build, mesh, skin, type Bit } from './kit';

const { box } = G;
type V3 = [number, number, number];
/** 둥근 덩어리 · 양쪽에 하나씩 */
const blob = (c: string, p: V3, s: V3 | number, r?: V3, e = 0): Bit => ({ g: G.ball(1), c, p, s, r, e });
const both = (f: (k: number) => Bit): Bit[] => [f(-1), f(1)];
/** 빛나는 눈 (전투용) */
const eyes = (y: number, z: number, x = 0.12, c: number | string = '#fff2a8', s = 0.09): Bit[] => both((k) => ({ g: G.ball(0), c, p: [x * k, y, z], s: [s, s * 1.15, 0.06], e: 1 }));
/** 큰 눈: 흰자 · 눈동자 · 반짝임. mean 이면 눈꺼풀을 기울인다 */
const bigEyes = (y: number, z: number, x: number, s: number, c: string, lid: string | null = null): Bit[] => [...both((k) => blob('#ffffff', [x * k, y, z], [s, s * 1.12, s * 0.5], undefined, 0.6)), ...both((k) => blob(c, [x * k * 0.94, y - s * 0.04, z + s * 0.2], [s * 0.6, s * 0.72, s * 0.3], undefined, 0.6)), ...both((k) => blob('#ffffff', [x * k * 0.94 + s * 0.12, y + s * 0.18, z + s * 0.33], s * 0.22, undefined, 1)), ...(lid ? both((k) => ({ g: box, c: lid, p: [x * k, y + s * 0.5, z + s * 0.06], r: [0, 0, 0.42 * k], s: [s * 1.25, s * 0.34, s * 0.62] })) : [])];
const legs2 = (c: string, h: number, x: number, w = 0.16, foot = c): Bit[] => [-1, 1].flatMap((k) => [{ g: G.rod(8, 1.1), c, p: [x * k, h / 2, 0], s: [w, h, w], limb: [k, h] }, { ...blob(foot, [x * k, 0.07, 0.06], [w * 1.35, 0.15, w * 1.9]), limb: [k, h] }] as Bit[]);
const legs4 = (c: string, h: number, x: number, z: number, w = 0.13, foot = c): Bit[] => ([[-1, -1], [1, -1], [-1, 1], [1, 1]] as const).flatMap(([a, b]) => [{ g: G.rod(8, 1.35), c, p: [x * a, h / 2, z * b], s: [w, h, w], limb: [a * b, h] }, { ...blob(foot, [x * a, 0.05, z * b + 0.03], [w * 1.4, 0.11, w * 1.6]), limb: [a * b, h] }] as Bit[]);
const spikes = (c: string, l: [number, number, number, number][], e = 0): Bit[] => l.map(([x, y, z, s]) => ({ g: e ? G.drop() : G.cone(4), c, p: [x, y, z], r: [-0.35, 0, 0], s: [s * 0.6, s, s * 0.6], e }) as Bit);

const boar = (fur: string, dark: string, mane: string, e: number): Bit[] => [
  blob(fur, [0, 0.52, -0.1], [0.68, 0.62, 0.92]), blob(fur, [0, 0.62, 0.14], [0.66, 0.64, 0.6]), blob(dark, [0, 0.52, 0.44], [0.5, 0.48, 0.46]), blob('#eaa48c', [0, 0.43, 0.66], [0.28, 0.22, 0.16]), ...both((k) => blob('#7a3a30', [0.06 * k, 0.44, 0.74], [0.05, 0.08, 0.04])),
  ...both((k) => ({ g: G.cone(4), c: '#fff6df', p: [0.2 * k, 0.46, 0.64], r: [0.35, 0, 0.35 * k], s: [0.09, 0.28, 0.09] })), ...both((k) => ({ g: G.cone(4), c: fur, p: [0.21 * k, 0.8, 0.36], r: [0.1, 0, -0.45 * k], s: [0.18, 0.24, 0.1] })),
  ...spikes(mane, [[0, 0.98, 0.26, 0.42], [0, 1.02, 0.02, 0.48], [0, 0.94, -0.24, 0.42], [0, 0.78, -0.46, 0.32]], e), { g: e ? G.drop() : G.rod(5), c: e ? mane : dark, p: [0, 0.62, -0.62], r: [-0.9, 0, 0], s: [0.12, 0.3, 0.12], e }, ...eyes(0.6, 0.62, 0.14, e ? '#ffe04a' : '#ffffff', 0.1), ...legs4(dark, 0.3, 0.2, 0.26, 0.14, '#2a1a18'),
];
const lizard = (skinC: string, belly: string, fin: string, e: number): Bit[] => [
  blob(skinC, [0, 0.5, -0.04], [0.5, 0.62, 0.48]), blob(belly, [0, 0.46, 0.08], [0.38, 0.5, 0.4]), blob(skinC, [0, 0.92, 0.12], [0.5, 0.42, 0.5]), blob(skinC, [0, 0.86, 0.34], [0.36, 0.24, 0.34]), blob(belly, [0, 0.79, 0.34], [0.32, 0.14, 0.32]), ...both((k) => blob('#3a1a14', [0.07 * k, 0.92, 0.49], 0.04)),
  { g: G.cone(5), c: skinC, p: [0, 0.24, -0.46], r: [-1.85, 0, 0], s: [0.32, 0.8, 0.28] }, ...both((k) => ({ g: G.rod(6), c: skinC, p: [0.25 * k, 0.5, 0.14], r: [-0.8, 0, 0.3 * k], s: [0.1, 0.3, 0.1] })),
  ...spikes(fin, [[0, 1.2, 0.04, 0.4], [0, 1.04, -0.16, 0.36], [0, 0.76, -0.3, 0.3]], e), ...bigEyes(0.99, 0.28, 0.17, 0.15, '#2a1410'), ...legs2(skinC, 0.28, 0.15, 0.15),
];
const slime = (c: string, core: string, shell: string | null): Bit[] => [
  { g: G.half(), c, p: [0, 0.02, 0], s: [1.2, 1.5, 1.14] }, blob(c, [0, 0.06, 0], [1.28, 0.26, 1.22]), blob('#ffffff', [-0.24, 0.6, 0.26], [0.22, 0.12, 0.12], [0.5, 0, 0.5], 0.7), blob(core, [0.26, 0.5, 0.3], 0.12, undefined, 0.8), blob(core, [-0.34, 0.26, 0.4], 0.09, undefined, 0.8),
  ...(shell ? ([{ g: box, c: shell, p: [0, 0.36, 0.56], s: [0.94, 0.56, 0.16] }, { g: box, c: '#6b5058', p: [0, 0.36, 0.62], s: [0.78, 0.42, 0.1] }, { g: G.gem(), c: core, p: [0, 0.36, 0.68], s: [0.26, 0.34, 0.1], e: 1 }, ...eyes(0.7, 0.36, 0.17, '#ffd84a', 0.13)] as Bit[]) : [...bigEyes(0.42, 0.46, 0.2, 0.2, '#143a5c'), blob('#143a5c', [0, 0.28, 0.55], [0.16, 0.07, 0.06])]),
];
const imp = (c: string, d: string, tip: string): Bit[] => [
  blob(c, [0, 0.54, 0], [0.66, 0.62, 0.6]), blob(tip, [0, 0.44, 0.14], [0.4, 0.34, 0.38]), blob(d, [0, 0.42, 0.33], [0.22, 0.08, 0.05]), ...both((k) => ({ g: G.cone(4), c: '#ffffff', p: [0.06 * k, 0.4, 0.345], r: [Math.PI, 0, 0], s: [0.05, 0.07, 0.03] })), ...bigEyes(0.62, 0.23, 0.14, 0.17, '#4a1410', c),
  { g: G.drop(), c: '#ff9a2a', p: [0, 1.02, -0.02], s: [0.32, 0.56, 0.32], e: 1 }, { g: G.drop(), c: tip, p: [0, 0.98, 0.04], s: [0.18, 0.34, 0.2], e: 1 }, ...both((k) => ({ g: G.cone(4), c: d, p: [0.24 * k, 0.84, 0], r: [0, 0, -0.6 * k], s: [0.13, 0.3, 0.13] })), ...both((k) => blob(d, [0.34 * k, 0.48, 0.08], [0.15, 0.24, 0.16])), ...legs2(d, 0.26, 0.13, 0.13),
];
const spirit = (c: string, lite: string): Bit[] => [
  blob(c, [0, 0.76, 0], [0.62, 0.62, 0.58]), { g: G.drop(), c, p: [0, 0.36, -0.06], r: [Math.PI + 0.25, 0, 0], s: [0.58, 0.8, 0.54] }, blob(lite, [0, 0.66, 0.1], [0.44, 0.4, 0.42]), { g: G.ring(0.05), c: lite, p: [0, 0.6, 0], r: [1.4, 0.2, 0], s: [1.1, 1.1, 0.8], e: 0.9 },
  { g: G.drop(), c: lite, p: [0, 1.16, -0.06], r: [-0.4, 0, 0], s: [0.22, 0.42, 0.22], e: 0.7 }, ...both((k) => ({ g: G.drop(), c, p: [0.36 * k, 0.86, -0.04], r: [0, 0, -1 * k], s: [0.16, 0.36, 0.14] })), ...bigEyes(0.8, 0.24, 0.14, 0.16, '#16303f'),
];
const wolf = (c: string, d: string): Bit[] => [
  blob(c, [0, 0.54, -0.14], [0.44, 0.44, 0.9]), blob('#ffffff', [0, 0.58, 0.2], [0.54, 0.56, 0.44]), blob(c, [0, 0.84, 0.42], [0.42, 0.38, 0.4]), blob('#ffffff', [0, 0.76, 0.6], [0.24, 0.2, 0.3]), blob('#22304a', [0, 0.8, 0.75], [0.09, 0.07, 0.06]),
  ...both((k) => ({ g: G.cone(4), c, p: [0.13 * k, 1.09, 0.36], r: [-0.1, 0, -0.18 * k], s: [0.16, 0.32, 0.1] })), ...both((k) => ({ g: G.cone(4), c: '#5a78a8', p: [0.13 * k, 1.07, 0.395], r: [-0.1, 0, -0.18 * k], s: [0.08, 0.2, 0.06] })), { g: G.drop(), c: d, p: [0, 0.76, -0.72], r: [-0.95, 0, 0], s: [0.28, 0.66, 0.26] }, { g: G.drop(), c: '#ffffff', p: [0, 0.92, -0.92], r: [-0.95, 0, 0], s: [0.16, 0.3, 0.16] },
  ...([[0.24, 0.8, 0.1], [-0.24, 0.8, 0.1], [0, 0.88, 0.06]] as V3[]).map((p) => ({ g: G.cone(4), c: '#ffffff', p, r: [-0.9, 0, -p[0] * 2], s: [0.18, 0.32, 0.14] }) as Bit), ...eyes(0.88, 0.59, 0.12, '#5fdcff', 0.09), ...legs4(d, 0.36, 0.14, 0.26, 0.12, '#ffffff'),
];
const guard = (c: string, d: string, lite: string): Bit[] => [
  { g: box, c, p: [0, 0.8, 0], s: [0.8, 0.66, 0.54] }, { g: box, c: d, p: [0, 0.52, 0], s: [0.62, 0.22, 0.46] }, { g: G.half(), c: d, p: [0, 1.12, 0.02], s: [0.52, 0.8, 0.5] }, { g: box, c: '#1c1a26', p: [0, 1.27, 0.2], s: [0.38, 0.13, 0.12] }, ...eyes(1.27, 0.27, 0.1, lite, 0.09), { g: G.cone(4), c: lite, p: [0, 1.62, -0.02], s: [0.14, 0.34, 0.24], e: 0.4 },
  ...both((k) => blob(d, [0.5 * k, 1.06, 0], [0.42, 0.38, 0.44])), ...both((k) => ({ g: G.cone(4), c: lite, p: [0.58 * k, 1.28, 0], r: [0, 0, -0.5 * k], s: [0.13, 0.26, 0.13], e: 0.3 })), ...both((k) => ({ g: G.rod(8), c, p: [0.52 * k, 0.72, 0.1], r: [-0.3, 0, 0], s: [0.22, 0.46, 0.22] })),
  { g: box, c: d, p: [0, 0.68, 0.46], s: [0.9, 0.94, 0.14] }, { g: box, c, p: [0, 0.68, 0.51], s: [0.72, 0.76, 0.12] }, { g: G.gem(), c: lite, p: [0, 0.72, 0.58], s: [0.3, 0.42, 0.12], e: 0.95 }, ...legs2(d, 0.46, 0.2, 0.24),
];
const crab = (): Bit[] => [
  { g: G.half(), c: '#c9a2f5', p: [0, 0.4, -0.12], s: [0.92, 1.1, 0.9] }, { g: G.ring(0.09), c: '#9a78d8', p: [0, 0.5, -0.12], r: [1.57, 0, 0], s: [0.88, 0.86, 0.8] }, { g: G.ring(0.09), c: '#e6d2ff', p: [0, 0.74, -0.14], r: [1.4, 0, 0], s: [0.62, 0.6, 0.7] }, { g: G.cone(6), c: '#e6d2ff', p: [0, 1.04, -0.22], r: [-0.35, 0, 0], s: [0.3, 0.4, 0.3] },
  blob('#ff8f6b', [0, 0.34, 0.24], [0.78, 0.4, 0.56]), ...both((k) => blob('#ff6a48', [0.42 * k, 0.4, 0.58], [0.34, 0.42, 0.28])), ...both((k) => ({ g: G.cone(4), c: '#ff6a48', p: [0.5 * k, 0.62, 0.66], r: [0.2, 0, -0.2 * k], s: [0.14, 0.3, 0.14] })), ...both((k) => ({ g: G.cone(4), c: '#ffb096', p: [0.34 * k, 0.6, 0.66], r: [0.2, 0, 0.25 * k], s: [0.11, 0.24, 0.12] })),
  ...both((k) => ({ g: G.rod(6), c: '#ff8f6b', p: [0.14 * k, 0.56, 0.4], s: [0.07, 0.24, 0.07] })), ...bigEyes(0.7, 0.42, 0.14, 0.17, '#33203a'), ...legs4('#ff6a48', 0.24, 0.36, 0.18, 0.1),
];
const puffer = (): Bit[] => [
  blob('#ffcf4a', [0, 0.6, 0], 0.88), blob('#fff6d8', [0, 0.5, 0.07], [0.78, 0.7, 0.8]), blob('#e07a4a', [0, 0.5, 0.46], [0.18, 0.1, 0.08]), ...bigEyes(0.74, 0.33, 0.2, 0.2, '#223a5c'), ...both((k) => ({ g: G.cone(4), c: '#ff9a3a', p: [0.5 * k, 0.56, 0], r: [0, 0, -1.7 * k], s: [0.28, 0.24, 0.08] })),
  ...([[0, 1.1, 0.04], [0.34, 0.94, 0], [-0.34, 0.94, 0], [0, 0.96, -0.32], [0.42, 0.66, -0.2], [-0.42, 0.66, -0.2], [0.2, 1.04, 0.2], [-0.2, 1.04, 0.2]] as V3[]).map((p) => ({ g: G.cone(4), c: '#e8862a', p, r: [p[2] * 1.6, 0, -p[0] * 2], s: [0.11, 0.24, 0.11] }) as Bit), { g: G.cone(4), c: '#ff9a3a', p: [0, 0.6, -0.54], r: [1.57, 0, 0], s: [0.44, 0.32, 0.1] },
];
const rabbit = (): Bit[] => [
  blob('#eef4ff', [0, 0.42, -0.02], [0.6, 0.56, 0.62]), blob('#ffffff', [0, 0.4, 0.12], [0.42, 0.42, 0.42]), blob('#eef4ff', [0, 0.82, 0.12], [0.52, 0.46, 0.46]), blob('#ffffff', [0, 0.42, -0.34], 0.22), ...both((k) => blob('#dbe6fb', [0.13 * k, 1.2, 0.04], [0.15, 0.5, 0.11], [-0.12, 0, -0.16 * k])), ...both((k) => blob('#ffb6cc', [0.13 * k, 1.19, 0.08], [0.08, 0.36, 0.07], [-0.12, 0, -0.16 * k])),
  { g: G.gem(), c: '#7fe0ff', p: [0, 1.08, 0.26], r: [0.35, 0, 0], s: [0.15, 0.44, 0.15], e: 0.9 }, ...bigEyes(0.85, 0.29, 0.13, 0.13, '#c22a44'), blob('#ff8fae', [0, 0.76, 0.35], [0.07, 0.05, 0.04]), ...legs2('#dbe6fb', 0.22, 0.15, 0.16),
];
const shroom = (): Bit[] => [
  { g: G.rod(7, 0.8), c: '#fbe9c6', p: [0, 0.38, 0], s: [0.5, 0.46, 0.48] }, blob('#fbe9c6', [0, 0.24, 0], [0.54, 0.3, 0.52]), { g: G.half(), c: '#e04a3c', p: [0, 0.68, -0.08], r: [-0.3, 0, 0], s: [1.04, 0.9, 1.0] }, blob('#f6d8a8', [0, 0.68, -0.08], [1, 0.12, 0.96], [-0.3, 0, 0]),
  ...([[0.26, 1.02, 0.14, 0.24], [-0.25, 1.04, 0.08, 0.2], [0, 1.1, -0.2, 0.26], [0.02, 0.96, 0.33, 0.18], [-0.44, 0.8, -0.05, 0.18], [0.44, 0.8, -0.14, 0.2]] as [number, number, number, number][]).map(([x, y, z, s]) => blob('#fff3da', [x, y, z], [s, s * 0.7, s])), ...bigEyes(0.44, 0.22, 0.12, 0.13, '#2b1a14', '#d8b88a'), blob('#8a4a3a', [0, 0.32, 0.26], [0.12, 0.05, 0.05]), ...both((k) => blob('#fbe9c6', [0.3 * k, 0.34, 0.08], [0.13, 0.2, 0.14])), ...legs2('#e8d2a4', 0.2, 0.13, 0.14),
];
/** REGIONS 순서 × [돌격, 원거리, 방패, 자폭] */
export const MOB_BITS: Record<Exclude<Role, 'boss'>, () => Bit[]>[] = [
  { rush: () => boar('#8a2f22', '#5c1d18', '#ff8a2a', 1), shoot: () => lizard('#d9502c', '#ffc56b', '#ffb02e', 1), shield: () => slime('#4a2a2a', '#ff7a1f', '#2c1c20'), bomb: () => imp('#ff6a3a', '#a32a1c', '#ffe25a') },
  { rush: () => slime('#4fb6e8', '#d6f6ff', null), shoot: () => spirit('#58c4ee', '#d9f8ff'), shield: crab, bomb: puffer },
  { rush: () => wolf('#cfdcf0', '#8fa5c9'), shoot: () => spirit('#a5ead0', '#f2fff6'), shield: () => guard('#a9d8f0', '#6fa9d6', '#e6fbff'), bomb: rabbit },
  { rush: () => boar('#a06f45', '#6b4527', '#4c3220', 0), shoot: () => lizard('#c9a35c', '#f2ddaa', '#8f6b34', 0), shield: () => guard('#7d7768', '#5a5448', '#ffcf5a'), bomb: shroom },
];
export const mobGeo = (region: number, role: Exclude<Role, 'boss'>): T.BufferGeometry => build(MOB_BITS[region][role]());

// ── 보스 ── 움직이는 조각은 이름으로 (head · armL · armR · tail · wingL · wingR · body)
export interface BossModel { root: T.Group; parts: Record<string, T.Object3D>; mat: { flash: { value: number } }; h: number; /** 3D 모델이면 참 (boss3d.ts) */ rig?: boolean }
function part(root: T.Object3D, parts: Record<string, T.Object3D>, name: string, bits: Bit[], mat: T.Material, at: [number, number, number]): void {
  const g = new T.Group(); g.position.set(...at); const m = mesh(bits, mat); m.castShadow = true; g.add(m); root.add(g); parts[name] = g;
}
/** 스핑크스 등 뒤의 태양 고리 */
export const sunHalo = (): Bit[] => [{ g: G.ring(0.06), c: '#ffb62e', s: [3, 3, 2], e: 1 }, ...Array.from({ length: 10 }, (_, i) => ({ g: G.drop(), c: '#ff8a2a', p: [Math.sin(i * 0.628) * 1.85, Math.cos(i * 0.628) * 1.85, 0], r: [0, 0, -i * 0.628], s: [0.3, 0.6, 0.12], e: 1 }) as Bit)];
export function boss(region: number): BossModel {
  const root = new T.Group(), parts: Record<string, T.Object3D> = {}, mat = skin(), P = (n: string, at: [number, number, number], b: Bit[]) => part(root, parts, n, b, mat, at);
  if (region === 0) { // 태양 스핑크스: 엎드린 사자 몸 · 금빛 두건 · 등 뒤의 태양 고리
    P('body', [0, 0, 0], [
      blob('#c98a35', [0, 1.02, -0.6], [1.9, 1.6, 3]), ...both((k) => blob('#c0813a', [0.72 * k, 0.6, -1.4], [0.9, 1.3, 1.5])), ...both((k) => blob('#dd9f45', [0.8 * k, 0.16, -0.8], [0.5, 0.34, 0.8])), { g: G.ring(0.09), c: '#ffcf4a', p: [0, 1.62, 0.9], r: [1.1, 0, 0], s: [1.5, 1.3, 1.6], e: 0.3 }, { g: box, c: '#2b5fa8', p: [0, 1.72, -0.5], s: [1.2, 0.12, 2] }, { g: box, c: '#ffd45e', p: [0, 1.75, -0.5], s: [0.3, 0.14, 2.1], e: 0.4 },
      blob('#dd9f45', [0, 1.25, 0.6], [1.6, 1.8, 1.1]), { g: G.gem(), c: '#ff6a2a', p: [0, 1.6, 1.14], s: [0.4, 0.5, 0.2], e: 1 },
    ]);
    P('head', [0, 2.3, 0.75], [
      blob('#d99a5a', [0, 0.45, 0.14], [0.98, 1.06, 0.92]), { g: box, c: '#ffcf4a', p: [0, 0.98, 0], s: [1.2, 0.34, 1], e: 0.25 }, ...[-1, 1].flatMap((k) => [{ g: box, c: '#ffcf4a', p: [0.6 * k, 0.3, -0.05], r: [0, 0, 0.14 * k], s: [0.34, 1.35, 0.7], e: 0.2 }, { g: box, c: '#2b5fa8', p: [0.6 * k, 0.1, 0], r: [0, 0, 0.14 * k], s: [0.36, 0.22, 0.74] }] as Bit[]),
      ...eyes(0.55, 0.53, 0.2, '#ffef7a', 0.17), { g: box, c: '#6b3a1c', p: [0, 0.18, 0.54], s: [0.34, 0.07, 0.06] }, { g: G.cone(5), c: '#ffcf4a', p: [0, -0.12, 0.42], r: [Math.PI, 0, 0], s: [0.22, 0.4, 0.2], e: 0.3 }, { g: G.cone(4), c: '#ff6a2a', p: [0, 1.32, 0.42], s: [0.22, 0.5, 0.22], e: 1 },
    ]);
    P('halo', [0, 3.1, -0.1], sunHalo());
    for (const k of [-1, 1]) P(k < 0 ? 'armL' : 'armR', [0.72 * k, 0.9, 0.9], [blob('#c98a35', [0, -0.5, 0.4], [0.66, 0.76, 1.9]), blob('#dd9f45', [0, -0.66, 1.25], [0.7, 0.5, 0.7]), { g: box, c: '#ffcf4a', p: [0, -0.55, 1], s: [0.62, 0.72, 0.24], e: 0.3 }, ...[-0.18, 0, 0.18].map((x) => ({ g: box, c: '#fff3d0', p: [x, -0.8, 1.46], s: [0.1, 0.14, 0.18] }) as Bit)]);
    P('tail', [0, 1, -1.9], [{ g: G.rod(5), c: '#c0813a', p: [0, 0.5, -0.3], r: [-0.5, 0, 0], s: [0.2, 1.5, 0.2] }, { g: G.drop(), c: '#ff6a2a', p: [0, 1.35, -0.72], s: [0.55, 0.9, 0.55], e: 1 }, { g: G.drop(), c: '#ffd45e', p: [0, 1.26, -0.66], s: [0.3, 0.5, 0.34], e: 1 }]);
  } else if (region === 1) { // 킹 슬라임
    P('body', [0, 0, 0], [{ g: new T.SphereGeometry(0.5, 36, 16, 0, Math.PI * 2, 0, Math.PI / 2), c: '#3f9fe0', s: [4, 4.6, 3.8] }, { g: G.ball(1), c: '#c9f2ff', p: [-0.7, 1.7, 0.9], s: [0.7, 0.4, 0.4], e: 0.6 }, ...eyes(1.1, 1.72, 0.55, '#14233f', 0.42), ...[-1, 1].map((k) => ({ g: box, c: '#fff', p: [0.5 * k, 1.22, 1.94], s: [0.13, 0.13, 0.05], e: 1 }) as Bit), { g: box, c: '#14233f', p: [0, 0.66, 1.84], s: [0.8, 0.16, 0.08] }, ...[-0.2, 0.2].map((x) => ({ g: box, c: '#fff', p: [x, 0.62, 1.88], s: [0.13, 0.13, 0.08] }) as Bit)]);
    P('head', [0, 2.2, 0], [{ g: G.rod(8, 1.1), c: '#ffc93a', p: [0, 0.2, 0], s: [1.5, 0.45, 1.5], e: 0.25 }, ...Array.from({ length: 6 }, (_, i) => ({ g: G.cone(4), c: '#ffc93a', p: [Math.sin(i * 1.047) * 0.68, 0.66, Math.cos(i * 1.047) * 0.68], s: [0.42, 0.66, 0.42], e: 0.25 }) as Bit), { g: G.gem(), c: '#ff4a6a', p: [0, 0.24, 0.78], s: [0.34, 0.38, 0.2], e: 1 }]);
  } else if (region === 2) { // 서리 드래곤
    P('body', [0, 0, 0], [blob('#8fc4ee', [0, 1.25, -0.2], [1.65, 2.1, 1.9], [-0.3, 0, 0]), blob('#e9f8ff', [0, 1.15, 0.16], [1.2, 1.8, 1.4], [-0.3, 0, 0]), ...[-1, 1].flatMap((k) => [blob('#6fa6da', [0.7 * k, 0.5, 0], [0.8, 1.1, 1.1]), blob('#6fa6da', [0.72 * k, 0.16, 0.4], [0.62, 0.34, 0.9]), ...[-0.18, 0, 0.18].map((x) => ({ g: G.cone(4), c: '#e9f8ff', p: [0.72 * k + x, 0.14, 0.86], r: [1.57, 0, 0], s: [0.13, 0.26, 0.13] }))] as Bit[]), ...spikes('#e9f8ff', [[0, 2.3, -0.6, 0.6], [0, 1.8, -1, 0.6], [0, 1.2, -1.2, 0.5]], 0.5)]);
    P('head', [0, 2.35, 0.5], [blob('#8fc4ee', [0, 0.08, 0], [0.76, 1.2, 0.76], [0.4, 0, 0]), blob('#8fc4ee', [0, 0.66, 0.36], [1.04, 0.84, 1.1]), blob('#b9e0fa', [0, 0.52, 0.9], [0.72, 0.46, 0.86]), blob('#e9f8ff', [0, 0.36, 0.84], [0.6, 0.24, 0.76]), ...both((k) => blob('#2a4a6a', [0.14 * k, 0.66, 1.26], 0.08)), ...both((k) => ({ g: G.cone(4), c: '#ffffff', p: [0.2 * k, 0.36, 1.14], r: [Math.PI, 0, 0], s: [0.09, 0.2, 0.09] })), ...eyes(0.76, 0.86, 0.3, '#ff5a8a', 0.18), ...[-1, 1].map((k) => ({ g: G.cone(5), c: '#e9f8ff', p: [0.34 * k, 1.16, 0.02], r: [-0.7, 0, -0.25 * k], s: [0.24, 0.9, 0.24], e: 0.5 }) as Bit)]);
    for (const k of [-1, 1]) P(k < 0 ? 'wingL' : 'wingR', [0.62 * k, 2, -0.5], [{ g: box, c: '#6fa6da', p: [0.8 * k, 0.5, 0], r: [0, 0, 0.55 * k], s: [1.9, 0.16, 0.18] }, { g: G.cone(3), c: '#c6e8ff', p: [0.75 * k, -0.1, -0.05], r: [Math.PI, 0, 0.3 * k], s: [1.9, 1.7, 0.08], e: 0.2 }, { g: G.cone(3), c: '#a8d6f6', p: [1.45 * k, 0.4, -0.05], r: [Math.PI, 0, 0.5 * k], s: [1.2, 1.3, 0.08], e: 0.2 }]);
    P('tail', [0, 0.6, -0.9], [{ g: G.cone(6), c: '#8fc4ee', p: [0, 0, -0.9], r: [-1.6, 0, 0], s: [0.8, 2.2, 0.7] }, { g: G.gem(), c: '#e9f8ff', p: [0, 0.05, -2], s: [0.5, 0.5, 0.7], e: 0.7 }]);
  } else { // 탑의 주인: 떠 있는 갑옷과 두 돌주먹
    P('body', [0, 0, 0], [{ g: G.cone(8), c: '#4a3f5e', p: [0, 0.95, 0], r: [Math.PI, 0, 0], s: [1.6, 1.6, 1.4] }, { g: box, c: '#6b5f82', p: [0, 2, 0], s: [1.8, 1.1, 1] }, blob('#6b5f82', [0, 1.6, 0], [1.3, 0.8, 0.9]), { g: G.ring(0.05), c: '#d8b04a', p: [0, 1.5, 0], r: [1.57, 0, 0], s: [1.35, 1, 2], e: 0.3 }, { g: box, c: '#d8b04a', p: [0, 2.05, 0.5], s: [1.2, 0.8, 0.12], e: 0.2 }, { g: G.gem(), c: '#ffb03a', p: [0, 2.05, 0.6], s: [0.5, 0.66, 0.24], e: 1 }, ...[-1, 1].map((k) => ({ g: G.ball(0), c: '#8a7f66', p: [1.12 * k, 2.4, 0], s: 0.95 }) as Bit), ...spikes('#d8b04a', [[-1.15, 3, 0, 0.6], [1.15, 3, 0, 0.6]], 0.2)]);
    P('head', [0, 2.7, 0.1], [{ g: box, c: '#3a3150', p: [0, 0.3, 0], s: [0.86, 0.86, 0.8] }, { g: box, c: '#d8b04a', p: [0, 0.6, 0.03], s: [0.94, 0.2, 0.86], e: 0.2 }, { g: box, c: '#15101f', p: [0, 0.32, 0.38], s: [0.62, 0.24, 0.1] }, ...eyes(0.32, 0.44, 0.16, '#ffb03a', 0.16), ...[-1, 1].map((k) => ({ g: G.cone(5), c: '#d8b04a', p: [0.44 * k, 0.86, 0], r: [0, 0, -0.5 * k], s: [0.24, 0.9, 0.24], e: 0.2 }) as Bit), { g: G.cone(4), c: '#d8b04a', p: [0, 0.95, 0.2], s: [0.24, 0.6, 0.2], e: 0.2 }]);
    for (const k of [-1, 1]) P(k < 0 ? 'armL' : 'armR', [1.5 * k, 1.3, 0.5], [{ g: box, c: '#8a7f66', s: [0.95, 0.85, 0.95] }, { g: box, c: '#6d6350', p: [0, 0.1, 0.45], s: [0.98, 0.3, 0.2] }, { g: G.ring(0.12), c: '#ffb03a', p: [0, 0.55, 0], r: [1.57, 0, 0], s: [0.8, 0.8, 1], e: 0.9 }]);
  }
  root.traverse((o) => { o.frustumCulled = false; });
  return { root, parts, mat, h: [4, 3.2, 3.8, 3.8][region] };
}

// ── 거점 ──
const person = (body: string, trim: string, hair: string, extra: Bit[] = []): Bit[] => [
  { g: G.rod(7, 0.7), c: body, p: [0, 0.42, 0], s: [0.66, 0.84, 0.56] }, { g: box, c: trim, p: [0, 0.6, 0.02], s: [0.56, 0.1, 0.52] }, blob('#f3c8a0', [0, 1.14, 0.02], [0.6, 0.58, 0.56]), { g: G.half(), c: hair, p: [0, 1.2, -0.03], r: [-0.22, 0, 0], s: [0.68, 0.62, 0.66] }, blob(hair, [0, 1.1, -0.18], [0.6, 0.52, 0.36]), ...both((k) => blob('#f0a88c', [0.19 * k, 1.03, 0.24], [0.1, 0.06, 0.05])),
  ...eyes(1.13, 0.29, 0.12, '#2b1c1a', 0.09), ...both((k) => blob(body, [0.36 * k, 0.62, 0.08], [0.2, 0.5, 0.22], [-0.4, 0, 0.15 * k])), ...both((k) => blob('#f3c8a0', [0.4 * k, 0.42, 0.2], 0.15)), ...extra,
];
/** 심연 입구의 소용돌이 */
let swirlT: T.CanvasTexture | null = null;
function swirl(): T.CanvasTexture {
  if (swirlT) return swirlT; const N = 256, c = document.createElement('canvas'); c.width = c.height = N; const g = c.getContext('2d')!; g.translate(N / 2, N / 2);
  const d = g.createRadialGradient(0, 0, 4, 0, 0, N / 2); for (const [a, k] of [[0, '#fffbe6'], [0.18, '#ffd45e'], [0.45, '#ff7a1f'], [0.75, '#a3240f'], [1, '#2a0a10']] as [number, string][]) d.addColorStop(a, k); g.fillStyle = d; g.beginPath(); g.arc(0, 0, N / 2, 0, 7); g.fill(); g.lineCap = 'round';
  for (let i = 0; i < 7; i++) { g.strokeStyle = i % 2 ? 'rgba(255,240,180,.5)' : 'rgba(60,8,8,.35)'; for (let k = 0; k < 26; k++) { const q = (r: number) => i * 0.898 + r * 0.032, r0 = 14 + k * 4.2, r1 = r0 + 4.8; g.lineWidth = 3 + 9 * Math.sin((k / 26) * Math.PI); g.beginPath(); g.moveTo(Math.cos(q(r0)) * r0, Math.sin(q(r0)) * r0); g.lineTo(Math.cos(q(r1)) * r1, Math.sin(q(r1)) * r1); g.stroke(); } }
  swirlT = new T.CanvasTexture(c); swirlT.colorSpace = T.SRGBColorSpace; return swirlT;
}
/** 거점 장식: 가운데 원소 문양, 화로 둘, 무기 걸이, 짐 */
export function townDecor(cx: number, cz: number): T.Group {
  const g = new T.Group(), add = (b: Bit[], x: number, z: number) => { const m = mesh(b); m.position.set(cx + x, 0, cz + z); m.castShadow = true; g.add(m); };
  const N = 512, c = document.createElement('canvas'); c.width = c.height = N; const q = c.getContext('2d')!; q.translate(N / 2, N / 2); q.lineCap = 'round';
  const ring = (r: number, w: number, s: string) => { q.lineWidth = w; q.strokeStyle = s; q.beginPath(); q.arc(0, 0, r, 0, 7); q.stroke(); };
  q.fillStyle = 'rgba(38,24,44,.62)'; q.beginPath(); q.arc(0, 0, 236, 0, 7); q.fill(); ring(236, 9, '#c9964a'); ring(214, 3, 'rgba(255,214,140,.6)'); ring(96, 6, '#c9964a');
  for (let i = 0; i < 24; i++) { const a = i * 0.2618; q.strokeStyle = 'rgba(255,214,140,.55)'; q.lineWidth = 3; q.beginPath(); q.moveTo(Math.cos(a) * 214, Math.sin(a) * 214); q.lineTo(Math.cos(a) * (i % 6 ? 204 : 190), Math.sin(a) * (i % 6 ? 204 : 190)); q.stroke(); }
  ['#ff7a3a', '#4fb4ff', '#6fe0a8', '#e0a84a'].forEach((col, i) => { q.save(); q.rotate(i * 1.5708); q.translate(0, -154); q.fillStyle = col; q.globalAlpha = 0.9; q.beginPath(); q.moveTo(0, -42); q.quadraticCurveTo(34, 4, 0, 42); q.quadraticCurveTo(-34, 4, 0, -42); q.fill(); q.globalAlpha = 0.5; q.fillStyle = '#fff'; q.beginPath(); q.ellipse(0, 12, 7, 15, 0, 0, 7); q.fill(); q.restore(); });
  q.fillStyle = '#d8a452'; for (let i = 0; i < 4; i++) { q.save(); q.rotate(i * 1.5708); q.beginPath(); q.moveTo(0, -84); q.lineTo(17, -17); q.lineTo(0, 0); q.lineTo(-17, -17); q.fill(); q.restore(); }
  const tx = new T.CanvasTexture(c); tx.colorSpace = T.SRGBColorSpace; tx.anisotropy = 4; const e = new T.Mesh(new T.PlaneGeometry(4.6, 4.6).rotateX(-Math.PI / 2), new T.MeshLambertMaterial({ map: tx, transparent: true, depthWrite: false })); e.position.set(cx, 0.015, cz); e.receiveShadow = true; g.add(e);
  for (const k of [-1, 1]) add([{ g: G.rod(6, 0.7), c: '#4c4860', p: [0, 0.4, 0], s: [0.44, 0.8, 0.44] }, { g: G.rod(8, 1.5), c: '#6a5a4c', p: [0, 0.9, 0], s: [0.5, 0.3, 0.5] }, { g: G.drop(), c: '#ff7a1f', p: [0, 1.28, 0], s: [0.46, 0.8, 0.46], e: 1 }, { g: G.drop(), c: '#ffe08a', p: [0, 1.18, 0.08], s: [0.24, 0.46, 0.24], e: 1 }], 2.45 * k, -5.2);
  add([...[-0.5, 0.5].map((x) => ({ g: box, c: '#5a3c26', p: [x, 0.5, 0], s: [0.12, 1, 0.12] }) as Bit), { g: box, c: '#7a5233', p: [0, 0.8, 0], s: [1.2, 0.1, 0.14] }, ...[-0.28, 0.04, 0.34].flatMap((x, i) => [{ g: box, c: '#cfd6e4', p: [x, 0.62, 0.12], r: [-0.12, 0, 0], s: [0.1, 0.8, 0.04] }, { g: box, c: ['#ffb13a', '#c8443a', '#5aa9ff'][i], p: [x, 1.02, 0.08], s: [0.26, 0.07, 0.08] }] as Bit[])], -2.6, 5);
  add([{ g: box, c: '#8a5a30', p: [0, 0.32, 0], r: [0, 0.2, 0], s: [0.64, 0.64, 0.64] }, { g: box, c: '#a06a38', p: [0.06, 0.86, 0], r: [0, -0.3, 0], s: [0.46, 0.46, 0.46] }, { g: G.rod(8), c: '#7a4a2a', p: [-0.7, 0.36, 0.1], s: [0.54, 0.72, 0.54] }, { g: G.ring(0.05), c: '#c9a04a', p: [-0.7, 0.36, 0.1], r: [1.57, 0, 0], s: [0.57, 0.57, 1] }], 3, 5);
  return g;
}
export type NpcId = 'smith' | 'shop' | 'stash' | 'gate' | 'bounty' | 'skill';
export function npc(id: NpcId): T.Group {
  const g = new T.Group(), add = (b: Bit[], at: [number, number, number] = [0, 0, 0]) => { const m = mesh(b); m.position.set(...at); m.castShadow = true; g.add(m); };
  if (id === 'smith') {
    add(person('#7a3b26', '#3a2a24', '#5b4636', [{ g: box, c: '#8a6a52', p: [0, 0.94, 0.26], s: [0.4, 0.2, 0.12] }, { g: G.rod(5), c: '#6b4a2c', p: [0.46, 0.75, 0.3], r: [0.5, 0, 0], s: [0.09, 0.6, 0.09] }, { g: box, c: '#9aa3b4', p: [0.46, 1.04, 0.44], s: [0.2, 0.2, 0.4] }]));
    add([{ g: box, c: '#4a4d5c', p: [0, 0.42, 0], s: [1, 0.24, 0.46] }, { g: box, c: '#373a48', p: [0, 0.17, 0], s: [0.5, 0.34, 0.36] }, { g: G.cone(4), c: '#4a4d5c', p: [0.66, 0.44, 0], r: [0, 0, -1.57], s: [0.2, 0.4, 0.4] }], [0, 0, 0.95]);
    add([{ g: box, c: '#5a4a48', p: [0, 0.6, 0], s: [1.5, 1.2, 1] }, { g: box, c: '#ff7a1f', p: [0, 0.45, 0.5], s: [0.8, 0.5, 0.06], e: 1 }, { g: box, c: '#463a3a', p: [0, 1.6, -0.1], s: [0.7, 0.9, 0.6] }], [-0.75, 0, -1.35]);
  } else if (id === 'shop') {
    add(person('#3f6b52', '#d8b04a', '#8a4a2c'));
    add([{ g: box, c: '#7a5233', p: [0, 0.4, 0], s: [2.2, 0.8, 0.6] }, ...[-0.7, 0, 0.7].map((x, i) => ({ g: i === 1 ? G.gem() : G.ball(0), c: ['#ff5a5a', '#ffd45e', '#5aa9ff'][i], p: [x, 0.98, 0.02], s: 0.3, e: 0.5 }) as Bit)], [0, 0, 0.85]);
    add([...[-1.15, 1.15].map((x) => ({ g: box, c: '#5a3c26', p: [x, 1.2, 0], s: [0.12, 2.4, 0.12] }) as Bit), ...[-1, -0.5, 0, 0.5, 1].map((x, i) => ({ g: box, c: i % 2 ? '#f2e4c4' : '#c8443a', p: [x, 2.4, 0.2], r: [0.35, 0, 0], s: [0.5, 0.1, 1.3] }) as Bit)], [0, 0, 0.2]);
  } else if (id === 'stash') add([{ g: box, c: '#8a5a30', p: [0, 0.36, 0], s: [1.2, 0.72, 0.8] }, { g: G.rod(8), c: '#a06a38', p: [0, 0.72, 0], r: [0, 0, 1.57], s: [0.8, 1.2, 0.8] }, ...[-0.42, 0.42].map((x) => ({ g: box, c: '#d8b04a', p: [x, 0.55, 0], s: [0.12, 1.16, 0.86], e: 0.15 }) as Bit), { g: box, c: '#ffd45e', p: [0, 0.68, 0.42], s: [0.24, 0.28, 0.1], e: 0.4 }]);
  else if (id === 'bounty') add([...[-0.75, 0.75].map((x) => ({ g: box, c: '#5a3c26', p: [x, 0.8, 0], s: [0.14, 1.6, 0.14] }) as Bit), { g: box, c: '#8a5f3a', p: [0, 1.1, 0], s: [1.6, 0.95, 0.12] }, { g: box, c: '#5a3c26', p: [0, 1.64, 0], s: [1.9, 0.14, 0.36] }, ...([[-0.45, 1.2, '#fbf1d8'], [0.05, 1.05, '#f3dfb0'], [0.48, 1.22, '#fbf1d8']] as [number, number, string][]).map(([x, y, c]) => ({ g: box, c, p: [x, y, 0.09], r: [0, 0, x * 0.2], s: [0.36, 0.48, 0.03] }) as Bit)]);
  else if (id === 'skill') { add([{ g: G.rod(8, 0.8), c: '#5b5872', p: [0, 0.25, 0], s: [1.5, 0.5, 1.5] }, { g: G.rod(6, 0.7), c: '#77738f', p: [0, 0.75, 0], s: [0.7, 0.6, 0.7] }]); const c = mesh([{ g: G.gem(), c: '#b58cff', s: [0.62, 0.95, 0.62], e: 0.9 }]); c.position.y = 1.7; c.name = 'float'; g.add(c); }
  else { // 심연 입구
    add([...[-1.5, 1.5].flatMap((x) => [{ g: box, c: '#4c4860', p: [x, 1.4, 0], s: [0.7, 2.8, 0.7] }, { g: box, c: '#6a6582', p: [x, 2.85, 0], s: [0.9, 0.24, 0.9] }, { g: G.gem(), c: '#ff8a2a', p: [x, 1.7, 0.38], s: [0.24, 0.5, 0.16], e: 1 }] as Bit[]), { g: box, c: '#4c4860', p: [0, 3.2, 0], s: [3.7, 0.6, 0.7] }, { g: G.cone(4), c: '#6a6582', p: [0, 3.8, 0], s: [0.8, 0.9, 0.6] }, { g: box, c: '#6a6582', p: [0, 0.08, 0.6], s: [3, 0.16, 1.2] }]);
    const v = new T.Mesh(new T.PlaneGeometry(2.6, 2.9), new T.MeshBasicMaterial({ map: swirl(), transparent: true })); v.position.set(0, 1.55, 0); v.name = 'portal'; g.add(v);
  }
  return g;
}
