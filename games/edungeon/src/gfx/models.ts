/** 임시 모델: 몬스터 16종 · 보스 4 · 거점 사람과 물건. 모두 앞(+z)을 보고, 발이 y=0 이다 */
import * as T from 'three';
import type { Role } from '../../../../supabase/functions/_shared/edungeon/data.ts';
import { G, build, mesh, skin, type Bit } from './kit';

const { box } = G;
const eyes = (y: number, z: number, x = 0.12, c: number | string = '#fff2a8', s = 0.09): Bit[] => [-1, 1].map((k) => ({ g: box, c, p: [x * k, y, z], s: [s, s, 0.06], e: 1 }) as Bit);
const legs2 = (c: string, h: number, x: number, w = 0.16, foot = c): Bit[] => [-1, 1].flatMap((k) => [{ g: box, c, p: [x * k, h / 2, 0], s: [w, h, w], limb: [k, h] }, { g: box, c: foot, p: [x * k, 0.05, 0.05], s: [w * 1.15, 0.1, w * 1.6], limb: [k, h] }] as Bit[]);
const legs4 = (c: string, h: number, x: number, z: number, w = 0.13): Bit[] => [[-1, -1], [1, -1], [-1, 1], [1, 1]].map(([a, b]) => ({ g: box, c, p: [x * a, h / 2, z * b], s: [w, h, w], limb: [a * b, h] }) as Bit);
const spikes = (c: string, l: [number, number, number, number][], e = 0): Bit[] => l.map(([x, y, z, s]) => ({ g: G.cone(4), c, p: [x, y, z], s: [s * 0.6, s, s * 0.6], e }) as Bit);

const boar = (fur: string, dark: string, mane: string, e: number): Bit[] => [
  { g: box, c: fur, p: [0, 0.48, -0.05], s: [0.52, 0.46, 0.82] }, { g: box, c: dark, p: [0, 0.5, 0.46], s: [0.42, 0.38, 0.3] }, { g: box, c: '#e8a08a', p: [0, 0.42, 0.64], s: [0.24, 0.18, 0.1] },
  ...[-1, 1].map((k) => ({ g: G.cone(4), c: '#fff6df', p: [0.19 * k, 0.45, 0.66], r: [0.5, 0, 0], s: [0.08, 0.24, 0.08] }) as Bit), ...[-1, 1].map((k) => ({ g: G.cone(4), c: dark, p: [0.16 * k, 0.75, 0.42], s: [0.13, 0.17, 0.1] }) as Bit),
  ...spikes(mane, [[0, 0.8, 0.28, 0.34], [0, 0.84, 0.04, 0.38], [0, 0.8, -0.2, 0.3]], e), ...eyes(0.58, 0.61, 0.12, e ? '#ffd83a' : '#ffffff'), ...legs4(dark, 0.27, 0.17, 0.27),
];
const lizard = (skinC: string, belly: string, fin: string, e: number): Bit[] => [
  { g: box, c: skinC, p: [0, 0.52, 0], r: [-0.25, 0, 0], s: [0.38, 0.52, 0.34] }, { g: box, c: belly, p: [0, 0.5, 0.16], r: [-0.25, 0, 0], s: [0.26, 0.42, 0.08] }, { g: box, c: skinC, p: [0, 0.9, 0.16], s: [0.38, 0.3, 0.46] },
  { g: box, c: belly, p: [0, 0.81, 0.36], s: [0.28, 0.1, 0.16] }, { g: G.cone(5), c: skinC, p: [0, 0.3, -0.42], r: [-1.9, 0, 0], s: [0.24, 0.7, 0.24] },
  ...spikes(fin, [[0, 1.12, 0.06, 0.3], [0, 0.95, -0.14, 0.26], [0, 0.72, -0.24, 0.22]], e), ...eyes(0.95, 0.38, 0.14), ...legs2(skinC, 0.3, 0.14, 0.14),
];
const slime = (c: string, core: string, shell: string | null): Bit[] => [
  { g: G.half(), c, p: [0, 0, 0], s: [1.15, 1.35, 1.1] }, { g: G.ball(0), c: core, p: [0, 0.42, 0.28], s: 0.34, e: 0.9 }, ...eyes(0.42, 0.5, 0.17, '#1c1420', 0.12),
  ...(shell ? ([{ g: box, c: shell, p: [0, 0.34, 0.56], s: [0.86, 0.5, 0.12] }, { g: box, c: core, p: [0, 0.34, 0.63], s: [0.2, 0.26, 0.04], e: 0.8 }] as Bit[]) : []),
];
const imp = (c: string, d: string, tip: string): Bit[] => [
  { g: G.ball(1), c, p: [0, 0.52, 0], s: [0.56, 0.52, 0.52] }, { g: box, c: d, p: [0, 0.4, 0.24], s: [0.24, 0.06, 0.06] }, ...eyes(0.58, 0.25, 0.12, '#fff'), { g: G.cone(5), c: tip, p: [0, 0.92, 0], s: [0.2, 0.36, 0.2], e: 1 },
  ...[-1, 1].map((k) => ({ g: G.cone(4), c: d, p: [0.2 * k, 0.82, 0], r: [0, 0, -0.5 * k], s: [0.12, 0.26, 0.12] }) as Bit), ...legs2(d, 0.26, 0.12, 0.12),
];
const spirit = (c: string, lite: string): Bit[] => [
  { g: G.ball(1), c, p: [0, 0.72, 0], s: [0.5, 0.56, 0.48] }, { g: G.cone(6), c, p: [0, 0.34, 0], r: [Math.PI, 0, 0], s: [0.42, 0.56, 0.4] }, { g: G.ring(0.09), c: lite, p: [0, 0.6, 0], r: [1.45, 0, 0], s: [0.95, 0.95, 0.7], e: 0.8 },
  { g: G.cone(5), c: lite, p: [0, 1.12, -0.04], s: [0.16, 0.34, 0.16], e: 0.7 }, ...eyes(0.76, 0.22, 0.11, '#16303f', 0.1),
];
const wolf = (c: string, d: string): Bit[] => [
  { g: box, c, p: [0, 0.52, -0.06], s: [0.36, 0.34, 0.78] }, { g: box, c: '#fff', p: [0, 0.54, 0.22], s: [0.42, 0.42, 0.26] }, { g: box, c, p: [0, 0.78, 0.46], s: [0.32, 0.28, 0.28] }, { g: box, c: d, p: [0, 0.71, 0.66], s: [0.16, 0.14, 0.18] },
  ...[-1, 1].map((k) => ({ g: G.cone(4), c: d, p: [0.11 * k, 1.0, 0.42], s: [0.12, 0.22, 0.1] }) as Bit), { g: G.cone(5), c: d, p: [0, 0.66, -0.58], r: [-2.1, 0, 0], s: [0.2, 0.52, 0.2] }, ...eyes(0.82, 0.6, 0.1, '#7fe3ff', 0.07), ...legs4(d, 0.36, 0.13, 0.28, 0.11),
];
const guard = (c: string, d: string, lite: string): Bit[] => [
  { g: box, c, p: [0, 0.78, 0], s: [0.72, 0.62, 0.44] }, { g: box, c: d, p: [0, 1.24, 0.02], s: [0.4, 0.34, 0.38] }, { g: box, c: lite, p: [0, 1.24, 0.21], s: [0.28, 0.07, 0.05], e: 1 },
  ...[-1, 1].map((k) => ({ g: G.ball(0), c: d, p: [0.46 * k, 1.02, 0], s: 0.34 }) as Bit), ...[-1, 1].map((k) => ({ g: box, c, p: [0.48 * k, 0.68, 0.08], s: [0.2, 0.5, 0.22] }) as Bit),
  { g: box, c: d, p: [0, 0.72, 0.42], s: [0.78, 0.82, 0.1] }, { g: G.gem(), c: lite, p: [0, 0.76, 0.48], s: [0.26, 0.34, 0.1], e: 0.9 }, ...legs2(d, 0.48, 0.2, 0.24),
];
const crab = (): Bit[] => [
  { g: G.cone(7), c: '#d9b6ff', p: [0, 0.7, -0.12], r: [-0.5, 0, 0], s: [0.8, 0.9, 0.8] }, { g: G.ring(0.1), c: '#a98be0', p: [0, 0.6, -0.08], r: [1.1, 0, 0], s: [0.78, 0.78, 0.6] }, { g: box, c: '#ff8f6b', p: [0, 0.34, 0.26], s: [0.6, 0.3, 0.4] },
  ...[-1, 1].map((k) => ({ g: box, c: '#ff7350', p: [0.36 * k, 0.4, 0.6], s: [0.3, 0.38, 0.2] }) as Bit), ...eyes(0.6, 0.46, 0.13, '#fff'), ...legs4('#ff7350', 0.24, 0.32, 0.18, 0.1),
];
const puffer = (): Bit[] => [
  { g: G.ball(1), c: '#ffd45e', p: [0, 0.6, 0], s: 0.74 }, { g: G.ball(1), c: '#fff6d8', p: [0, 0.48, 0.08], s: 0.6 }, ...eyes(0.7, 0.33, 0.17, '#223', 0.11),
  ...([[0, 1.05, 0], [0.36, 0.8, 0], [-0.36, 0.8, 0], [0, 0.85, -0.34]] as [number, number, number][]).map((p) => ({ g: G.cone(4), c: '#e08a2c', p, s: [0.12, 0.24, 0.12] }) as Bit), { g: G.cone(4), c: '#e08a2c', p: [0, 0.6, -0.48], r: [1.57, 0, 0], s: [0.4, 0.3, 0.1] },
];
const rabbit = (): Bit[] => [
  { g: G.ball(1), c: '#f2f6ff', p: [0, 0.44, 0], s: [0.5, 0.48, 0.52] }, { g: box, c: '#f2f6ff', p: [0, 0.78, 0.14], s: [0.36, 0.32, 0.32] }, ...[-1, 1].map((k) => ({ g: box, c: '#cfdcf5', p: [0.1 * k, 1.12, 0.08], r: [0, 0, -0.15 * k], s: [0.1, 0.4, 0.08] }) as Bit),
  { g: G.cone(5), c: '#7fd6ff', p: [0, 1.04, 0.24], r: [0.4, 0, 0], s: [0.11, 0.36, 0.11], e: 0.8 }, ...eyes(0.8, 0.31, 0.1, '#d2354a', 0.08), ...legs2('#cfdcf5', 0.22, 0.14, 0.15),
];
const shroom = (): Bit[] => [
  { g: G.rod(7, 0.8), c: '#fbe9c6', p: [0, 0.4, 0], s: [0.42, 0.44, 0.42] }, { g: G.half(), c: '#d8483f', p: [0, 0.58, 0], s: [0.96, 0.8, 0.96] }, ...([[0.24, 0.86, 0.16], [-0.22, 0.84, 0.2], [0, 0.98, -0.08], [0.02, 0.72, 0.42]] as [number, number, number][]).map((p) => ({ g: G.ball(0), c: '#fff3da', p, s: 0.16 }) as Bit),
  ...eyes(0.44, 0.2, 0.09, '#2b1a14', 0.08), ...legs2('#fbe9c6', 0.2, 0.12, 0.13),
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
export interface BossModel { root: T.Group; parts: Record<string, T.Object3D>; mat: ReturnType<typeof skin>; h: number }
function part(root: T.Object3D, parts: Record<string, T.Object3D>, name: string, bits: Bit[], mat: T.Material, at: [number, number, number]): void {
  const g = new T.Group(); g.position.set(...at); const m = mesh(bits, mat); m.castShadow = true; g.add(m); root.add(g); parts[name] = g;
}
export function boss(region: number): BossModel {
  const root = new T.Group(), parts: Record<string, T.Object3D> = {}, mat = skin(), P = (n: string, at: [number, number, number], b: Bit[]) => part(root, parts, n, b, mat, at);
  if (region === 0) { // 태양 스핑크스: 엎드린 사자 몸 · 금빛 두건 · 등 뒤의 태양 고리
    P('body', [0, 0, 0], [
      { g: box, c: '#d9a04a', p: [0, 1.05, -0.6], s: [1.7, 1.3, 2.6] }, { g: box, c: '#c0813a', p: [0, 0.5, -1.5], s: [2.1, 1, 1] }, { g: box, c: '#2b5fa8', p: [0, 1.72, -0.5], s: [1.2, 0.12, 2] }, { g: box, c: '#ffd45e', p: [0, 1.75, -0.5], s: [0.3, 0.14, 2.1], e: 0.4 },
      { g: box, c: '#e8b25c', p: [0, 1.3, 0.75], s: [1.4, 1.5, 0.7] }, { g: G.gem(), c: '#ff6a2a', p: [0, 1.6, 1.14], s: [0.4, 0.5, 0.2], e: 1 },
    ]);
    P('head', [0, 2.3, 0.75], [
      { g: box, c: '#e9b877', p: [0, 0.45, 0.12], s: [0.86, 0.95, 0.8] }, { g: box, c: '#ffcf4a', p: [0, 0.98, 0], s: [1.2, 0.34, 1], e: 0.25 }, ...[-1, 1].flatMap((k) => [{ g: box, c: '#ffcf4a', p: [0.6 * k, 0.3, -0.05], r: [0, 0, 0.14 * k], s: [0.34, 1.35, 0.7], e: 0.2 }, { g: box, c: '#2b5fa8', p: [0.6 * k, 0.1, 0], r: [0, 0, 0.14 * k], s: [0.36, 0.22, 0.74] }] as Bit[]),
      ...eyes(0.55, 0.53, 0.2, '#ffef7a', 0.17), { g: box, c: '#6b3a1c', p: [0, 0.18, 0.54], s: [0.34, 0.07, 0.06] }, { g: G.cone(5), c: '#ffcf4a', p: [0, -0.12, 0.42], r: [Math.PI, 0, 0], s: [0.22, 0.4, 0.2], e: 0.3 }, { g: G.cone(4), c: '#ff6a2a', p: [0, 1.32, 0.42], s: [0.22, 0.5, 0.22], e: 1 },
    ]);
    P('halo', [0, 3.1, -0.1], [{ g: G.ring(0.06), c: '#ffb62e', s: [3, 3, 2], e: 1 }, ...Array.from({ length: 10 }, (_, i) => ({ g: G.cone(3), c: '#ff8a2a', p: [Math.sin(i * 0.628) * 1.85, Math.cos(i * 0.628) * 1.85, 0], r: [0, 0, -i * 0.628], s: [0.3, 0.6, 0.12], e: 1 }) as Bit)]);
    for (const k of [-1, 1]) P(k < 0 ? 'armL' : 'armR', [0.72 * k, 0.9, 0.9], [{ g: box, c: '#d9a04a', p: [0, -0.55, 0.55], s: [0.56, 0.66, 1.7] }, { g: box, c: '#ffcf4a', p: [0, -0.55, 1], s: [0.62, 0.72, 0.24], e: 0.3 }, ...[-0.18, 0, 0.18].map((x) => ({ g: box, c: '#fff3d0', p: [x, -0.8, 1.46], s: [0.1, 0.14, 0.18] }) as Bit)]);
    P('tail', [0, 1, -1.9], [{ g: G.rod(5), c: '#c0813a', p: [0, 0.5, -0.3], r: [-0.5, 0, 0], s: [0.2, 1.5, 0.2] }, { g: G.ball(0), c: '#ff6a2a', p: [0, 1.2, -0.7], s: 0.5, e: 0.9 }]);
  } else if (region === 1) { // 킹 슬라임
    P('body', [0, 0, 0], [{ g: new T.SphereGeometry(0.5, 14, 7, 0, Math.PI * 2, 0, Math.PI / 2), c: '#3f9fe0', s: [4, 4.6, 3.8] }, { g: G.ball(1), c: '#c9f2ff', p: [-0.7, 1.7, 0.9], s: [0.7, 0.4, 0.4], e: 0.6 }, ...eyes(1.1, 1.72, 0.55, '#14233f', 0.42), ...[-1, 1].map((k) => ({ g: box, c: '#fff', p: [0.5 * k, 1.22, 1.94], s: [0.13, 0.13, 0.05], e: 1 }) as Bit), { g: box, c: '#14233f', p: [0, 0.66, 1.84], s: [0.8, 0.16, 0.08] }, ...[-0.2, 0.2].map((x) => ({ g: box, c: '#fff', p: [x, 0.62, 1.88], s: [0.13, 0.13, 0.08] }) as Bit)]);
    P('head', [0, 2.2, 0], [{ g: G.rod(8, 1.1), c: '#ffc93a', p: [0, 0.2, 0], s: [1.5, 0.45, 1.5], e: 0.25 }, ...Array.from({ length: 6 }, (_, i) => ({ g: G.cone(4), c: '#ffc93a', p: [Math.sin(i * 1.047) * 0.68, 0.66, Math.cos(i * 1.047) * 0.68], s: [0.42, 0.66, 0.42], e: 0.25 }) as Bit), { g: G.gem(), c: '#ff4a6a', p: [0, 0.24, 0.78], s: [0.34, 0.38, 0.2], e: 1 }]);
  } else if (region === 2) { // 서리 드래곤
    P('body', [0, 0, 0], [{ g: box, c: '#8fc4ee', p: [0, 1.25, -0.2], r: [-0.3, 0, 0], s: [1.35, 1.7, 1.5] }, { g: box, c: '#e9f8ff', p: [0, 1.2, 0.56], r: [-0.3, 0, 0], s: [0.95, 1.6, 0.3] }, ...[-1, 1].flatMap((k) => [{ g: box, c: '#6fa6da', p: [0.68 * k, 0.45, 0], s: [0.62, 0.9, 0.9] }, { g: box, c: '#e9f8ff', p: [0.68 * k, 0.1, 0.5], s: [0.6, 0.2, 0.4] }] as Bit[]), ...spikes('#e9f8ff', [[0, 2.3, -0.6, 0.6], [0, 1.8, -1, 0.6], [0, 1.2, -1.2, 0.5]], 0.5)]);
    P('head', [0, 2.35, 0.5], [{ g: box, c: '#8fc4ee', p: [0, 0.1, 0], r: [-0.5, 0, 0], s: [0.6, 0.9, 0.6] }, { g: box, c: '#8fc4ee', p: [0, 0.62, 0.4], s: [0.9, 0.66, 0.9] }, { g: box, c: '#b9e0fa', p: [0, 0.48, 1], s: [0.62, 0.36, 0.6] }, ...eyes(0.76, 0.86, 0.3, '#ff5a8a', 0.18), ...[-1, 1].map((k) => ({ g: G.cone(5), c: '#e9f8ff', p: [0.34 * k, 1.16, 0.02], r: [-0.7, 0, -0.25 * k], s: [0.24, 0.9, 0.24], e: 0.5 }) as Bit)]);
    for (const k of [-1, 1]) P(k < 0 ? 'wingL' : 'wingR', [0.62 * k, 2, -0.5], [{ g: box, c: '#6fa6da', p: [0.8 * k, 0.5, 0], r: [0, 0, 0.55 * k], s: [1.9, 0.16, 0.18] }, { g: G.cone(3), c: '#c6e8ff', p: [0.75 * k, -0.1, -0.05], r: [Math.PI, 0, 0.3 * k], s: [1.9, 1.7, 0.08], e: 0.2 }, { g: G.cone(3), c: '#a8d6f6', p: [1.45 * k, 0.4, -0.05], r: [Math.PI, 0, 0.5 * k], s: [1.2, 1.3, 0.08], e: 0.2 }]);
    P('tail', [0, 0.6, -0.9], [{ g: G.cone(6), c: '#8fc4ee', p: [0, 0, -0.9], r: [-1.6, 0, 0], s: [0.8, 2.2, 0.7] }, { g: G.gem(), c: '#e9f8ff', p: [0, 0.05, -2], s: [0.5, 0.5, 0.7], e: 0.7 }]);
  } else { // 탑의 주인: 떠 있는 갑옷과 두 돌주먹
    P('body', [0, 0, 0], [{ g: G.cone(8), c: '#4a3f5e', p: [0, 0.95, 0], r: [Math.PI, 0, 0], s: [1.6, 1.6, 1.4] }, { g: box, c: '#6b5f82', p: [0, 2, 0], s: [1.8, 1.1, 1] }, { g: box, c: '#d8b04a', p: [0, 2.05, 0.5], s: [1.2, 0.8, 0.12], e: 0.2 }, { g: G.gem(), c: '#ffb03a', p: [0, 2.05, 0.6], s: [0.5, 0.66, 0.24], e: 1 }, ...[-1, 1].map((k) => ({ g: G.ball(0), c: '#8a7f66', p: [1.12 * k, 2.4, 0], s: 0.95 }) as Bit), ...spikes('#d8b04a', [[-1.15, 3, 0, 0.6], [1.15, 3, 0, 0.6]], 0.2)]);
    P('head', [0, 2.7, 0.1], [{ g: box, c: '#3a3150', p: [0, 0.3, 0], s: [0.8, 0.8, 0.76] }, { g: box, c: '#ffb03a', p: [0, 0.32, 0.4], s: [0.54, 0.12, 0.06], e: 1 }, ...[-1, 1].map((k) => ({ g: G.cone(5), c: '#d8b04a', p: [0.44 * k, 0.86, 0], r: [0, 0, -0.5 * k], s: [0.24, 0.9, 0.24], e: 0.2 }) as Bit), { g: G.cone(4), c: '#d8b04a', p: [0, 0.95, 0.2], s: [0.24, 0.6, 0.2], e: 0.2 }]);
    for (const k of [-1, 1]) P(k < 0 ? 'armL' : 'armR', [1.5 * k, 1.3, 0.5], [{ g: box, c: '#8a7f66', s: [0.95, 0.85, 0.95] }, { g: box, c: '#6d6350', p: [0, 0.1, 0.45], s: [0.98, 0.3, 0.2] }, { g: G.ring(0.12), c: '#ffb03a', p: [0, 0.55, 0], r: [1.57, 0, 0], s: [0.8, 0.8, 1], e: 0.9 }]);
  }
  root.traverse((o) => { o.frustumCulled = false; });
  return { root, parts, mat, h: [4, 3.2, 3.8, 3.8][region] };
}

// ── 거점 ──
const person = (body: string, trim: string, hair: string, extra: Bit[] = []): Bit[] => [
  { g: G.rod(7, 0.7), c: body, p: [0, 0.42, 0], s: [0.66, 0.84, 0.56] }, { g: box, c: trim, p: [0, 0.6, 0.02], s: [0.56, 0.1, 0.52] }, { g: box, c: '#f3c8a0', p: [0, 1.12, 0.02], s: [0.52, 0.48, 0.48] }, { g: box, c: hair, p: [0, 1.36, -0.03], s: [0.6, 0.2, 0.56] }, { g: box, c: hair, p: [0, 1.14, -0.24], s: [0.58, 0.46, 0.14] },
  ...eyes(1.12, 0.26, 0.12, '#2b1c1a', 0.09), ...[-1, 1].map((k) => ({ g: box, c: body, p: [0.36 * k, 0.6, 0.08], r: [-0.4, 0, 0.12 * k], s: [0.17, 0.46, 0.18] }) as Bit), ...extra,
];
export type NpcId = 'smith' | 'shop' | 'stash' | 'gate' | 'bounty' | 'skill';
export function npc(id: NpcId): T.Group {
  const g = new T.Group(), add = (b: Bit[], at: [number, number, number] = [0, 0, 0]) => { const m = mesh(b); m.position.set(...at); m.castShadow = true; g.add(m); };
  if (id === 'smith') {
    add(person('#7a3b26', '#3a2a24', '#5b4636', [{ g: box, c: '#8a6a52', p: [0, 0.94, 0.26], s: [0.4, 0.2, 0.12] }, { g: G.rod(5), c: '#6b4a2c', p: [0.46, 0.75, 0.3], r: [0.5, 0, 0], s: [0.09, 0.6, 0.09] }, { g: box, c: '#9aa3b4', p: [0.46, 1.04, 0.44], s: [0.2, 0.2, 0.4] }]));
    add([{ g: box, c: '#4a4d5c', p: [0, 0.42, 0], s: [1, 0.24, 0.46] }, { g: box, c: '#373a48', p: [0, 0.17, 0], s: [0.5, 0.34, 0.36] }, { g: G.cone(4), c: '#4a4d5c', p: [0.66, 0.44, 0], r: [0, 0, -1.57], s: [0.2, 0.4, 0.4] }], [0, 0, 0.95]);
    add([{ g: box, c: '#5a4a48', p: [0, 0.6, 0], s: [1.5, 1.2, 1] }, { g: box, c: '#ff7a1f', p: [0, 0.45, 0.5], s: [0.8, 0.5, 0.06], e: 1 }, { g: box, c: '#463a3a', p: [0, 1.6, -0.1], s: [0.7, 0.9, 0.6] }], [-1.5, 0, -0.3]);
  } else if (id === 'shop') {
    add(person('#3f6b52', '#d8b04a', '#8a4a2c'));
    add([{ g: box, c: '#7a5233', p: [0, 0.4, 0], s: [2.2, 0.8, 0.6] }, ...[-0.7, 0, 0.7].map((x, i) => ({ g: i === 1 ? G.gem() : G.ball(0), c: ['#ff5a5a', '#ffd45e', '#5aa9ff'][i], p: [x, 0.98, 0.02], s: 0.3, e: 0.5 }) as Bit)], [0, 0, 0.85]);
    add([...[-1.15, 1.15].map((x) => ({ g: box, c: '#5a3c26', p: [x, 1.2, 0], s: [0.12, 2.4, 0.12] }) as Bit), ...[-1, -0.5, 0, 0.5, 1].map((x, i) => ({ g: box, c: i % 2 ? '#f2e4c4' : '#c8443a', p: [x, 2.4, 0.2], r: [0.35, 0, 0], s: [0.5, 0.1, 1.3] }) as Bit)], [0, 0, 0.2]);
  } else if (id === 'stash') add([{ g: box, c: '#8a5a30', p: [0, 0.36, 0], s: [1.2, 0.72, 0.8] }, { g: G.rod(8), c: '#a06a38', p: [0, 0.72, 0], r: [0, 0, 1.57], s: [0.8, 1.2, 0.8] }, ...[-0.42, 0.42].map((x) => ({ g: box, c: '#d8b04a', p: [x, 0.55, 0], s: [0.12, 1.16, 0.86], e: 0.15 }) as Bit), { g: box, c: '#ffd45e', p: [0, 0.68, 0.42], s: [0.24, 0.28, 0.1], e: 0.4 }]);
  else if (id === 'bounty') add([...[-0.75, 0.75].map((x) => ({ g: box, c: '#5a3c26', p: [x, 0.8, 0], s: [0.14, 1.6, 0.14] }) as Bit), { g: box, c: '#8a5f3a', p: [0, 1.1, 0], s: [1.6, 0.95, 0.12] }, { g: box, c: '#5a3c26', p: [0, 1.64, 0], s: [1.9, 0.14, 0.36] }, ...([[-0.45, 1.2, '#fbf1d8'], [0.05, 1.05, '#f3dfb0'], [0.48, 1.22, '#fbf1d8']] as [number, number, string][]).map(([x, y, c]) => ({ g: box, c, p: [x, y, 0.09], r: [0, 0, x * 0.2], s: [0.36, 0.48, 0.03] }) as Bit)]);
  else if (id === 'skill') { add([{ g: G.rod(8, 0.8), c: '#5b5872', p: [0, 0.25, 0], s: [1.5, 0.5, 1.5] }, { g: G.rod(6, 0.7), c: '#77738f', p: [0, 0.75, 0], s: [0.7, 0.6, 0.7] }]); const c = mesh([{ g: G.gem(), c: '#b58cff', s: [0.62, 0.95, 0.62], e: 0.9 }]); c.position.y = 1.7; c.name = 'float'; g.add(c); }
  else { // 심연 입구
    add([...[-1.5, 1.5].flatMap((x) => [{ g: box, c: '#4c4860', p: [x, 1.4, 0], s: [0.7, 2.8, 0.7] }, { g: box, c: '#6a6582', p: [x, 2.85, 0], s: [0.9, 0.24, 0.9] }, { g: G.gem(), c: '#ff8a2a', p: [x, 1.7, 0.38], s: [0.24, 0.5, 0.16], e: 1 }] as Bit[]), { g: box, c: '#4c4860', p: [0, 3.2, 0], s: [3.7, 0.6, 0.7] }, { g: G.cone(4), c: '#6a6582', p: [0, 3.8, 0], s: [0.8, 0.9, 0.6] }, { g: box, c: '#6a6582', p: [0, 0.08, 0.6], s: [3, 0.16, 1.2] }]);
    const v = mesh([{ g: G.rod(12), c: '#ff6a1f', r: [1.57, 0, 0], s: [2.3, 0.05, 2.7], e: 1 }, { g: G.rod(10), c: '#ffc04a', p: [0, 0, 0.04], r: [1.57, 0, 0], s: [1.5, 0.05, 1.8], e: 1 }, { g: G.rod(8), c: '#fff2c0', p: [0, 0, 0.08], r: [1.57, 0, 0], s: [0.7, 0.05, 0.9], e: 1 }]); v.position.set(0, 1.55, 0); v.name = 'portal'; g.add(v);
  }
  return g;
}
