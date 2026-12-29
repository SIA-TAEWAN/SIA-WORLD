/** 던전 · 거점의 바닥, 벽, 소품. 지역마다 색과 소품이 다르다 */
import * as T from 'three';
import type { Floor, SolidKind } from '../../../../supabase/functions/_shared/edungeon/floor.ts';
import { Rng } from '../../../../supabase/functions/_shared/edungeon/rng.ts';
import { G, build, glow, skin, softTex, type Bit } from './kit';
import { landOf, layLand } from './land';
import { many, type Tint } from './prop3d';
import { wetFloor, wetMat } from './mirror';
import type { AirLook } from './air';
import { KINDS, capTex, floorTex, poolTex, wallTex } from './stone';

interface Theme { bg: string; stone: [string, string, string]; seam: string; crack: string | null; wall: string; top: string; sky: string; ground: string; sun: string; lamp: string; props: Prop[]; lampBits: Prop; mote: string }
/** 소품: 3D 모델 이름 · 물들일 색 · 받는 동안의 모양 */
interface Prop { id: string; t?: Tint; bits: () => Bit[] }
const { box } = G;
const rock = (a: string, b: string): Prop => ({ id: 'rock', t: { c: b, k: 1.7 }, bits: () => [{ g: G.rock(), c: a, p: [0, 0.22, 0], r: [0.3, 0.6, 0], s: [0.9, 0.7, 0.8] }, { g: G.rock(), c: b, p: [0.4, 0.14, 0.16], s: [0.46, 0.4, 0.44] }] });
const stub = (a: string, b: string): Prop => ({ id: 'stub', t: { c: b, k: 1.6 }, bits: () => [{ g: box, c: b, p: [0, 0.1, 0], s: [0.9, 0.2, 0.9] }, { g: G.rod(8), c: a, p: [0, 0.6, 0], r: [0.06, 0, 0.05], s: [0.66, 0.9, 0.66] }, { g: box, c: b, p: [0.6, 0.12, 0.35], r: [0, 0.5, 0], s: [0.36, 0.24, 0.3] }] });
const crystal = (c: string, d: string): Prop => ({ id: 'crystal', t: { c, k: 1.25 }, bits: () => [{ g: G.gem(), c, p: [0, 0.5, 0], r: [0.1, 0, 0.15], s: [0.42, 1.3, 0.42], e: 0.55 }, { g: G.gem(), c: d, p: [0.3, 0.3, 0.08], r: [0, 0, -0.5], s: [0.3, 0.8, 0.3], e: 0.45 }, { g: G.gem(), c: d, p: [-0.28, 0.24, 0.1], r: [0, 0, 0.6], s: [0.24, 0.62, 0.24], e: 0.45 }] });
const torch = (metal: string, fire: string, core: string): Prop => ({ id: 'torch', t: { c: fire, k: 1.3 }, bits: () => [{ g: G.rod(6, 0.6), c: metal, p: [0, 0.4, 0], s: [0.3, 0.8, 0.3] }, { g: G.rod(6, 1.4), c: metal, p: [0, 0.88, 0], s: [0.42, 0.2, 0.42] }, { g: G.drop(), c: fire, p: [0, 1.3, 0], s: [0.46, 0.8, 0.46], e: 1 }, { g: G.drop(), c: core, p: [0, 1.22, 0.1], s: [0.26, 0.46, 0.34], e: 1 }, { g: G.drop(), c: fire, p: [0.16, 1.16, 0.04], r: [0, 0, -0.35], s: [0.2, 0.42, 0.2], e: 1 }] });
const bones: Prop = { id: 'bones', bits: () => [{ g: G.ball(1), c: '#e9dfc8', p: [0, 0.16, 0], s: [0.34, 0.3, 0.36] }, { g: box, c: '#2b2024', p: [0, 0.15, 0.17], s: [0.2, 0.08, 0.04] }, { g: box, c: '#d8ccb2', p: [0.34, 0.05, 0.1], r: [0, 0.7, 0], s: [0.5, 0.08, 0.09] }, { g: box, c: '#d8ccb2', p: [-0.3, 0.05, 0.16], r: [0, -0.5, 0], s: [0.44, 0.08, 0.09] }] };
const coral: Prop = { id: 'coral', bits: () => [{ g: G.rod(5, 0.7), c: '#ff7fa6', p: [0, 0.36, 0], s: [0.2, 0.72, 0.2] }, { g: G.rod(5, 0.7), c: '#ff7fa6', p: [0.2, 0.6, 0], r: [0, 0, -0.8], s: [0.14, 0.5, 0.14] }, { g: G.rod(5, 0.7), c: '#ff9ebb', p: [-0.18, 0.5, 0.04], r: [0, 0, 0.8], s: [0.14, 0.46, 0.14] }] };
const pine: Prop = { id: 'pine', bits: () => [{ g: G.rod(5), c: '#5a4636', p: [0, 0.2, 0], s: [0.18, 0.4, 0.18] }, ...[0, 1, 2].map((i) => ({ g: G.cone(6), c: i === 2 ? '#f4fbff' : '#7fa8b8', p: [0, 0.6 + i * 0.36, 0], s: [1 - i * 0.24, 0.6, 1 - i * 0.24] }) as Bit)] };
const pot: Prop = { id: 'pot', bits: () => [{ g: G.rod(7, 0.7), c: '#a5673a', p: [0, 0.26, 0], s: [0.5, 0.52, 0.5] }, { g: G.rod(7), c: '#c48a4e', p: [0, 0.54, 0], s: [0.42, 0.1, 0.42] }] };
const barrel: Prop = { id: 'barrel', bits: () => [{ g: G.rod(8), c: '#8a5a34', p: [0, 0.4, 0], s: [0.62, 0.8, 0.62] }, { g: G.rod(8), c: '#4a4650', p: [0, 0.22, 0], s: [0.66, 0.08, 0.66] }, { g: G.rod(8), c: '#4a4650', p: [0, 0.6, 0], s: [0.66, 0.08, 0.66] }] };
const grave: Prop = { id: 'grave', bits: () => [{ g: box, c: '#5a5270', p: [0, 0.42, 0], r: [0, 0, 0.08], s: [0.56, 0.8, 0.18] }, { g: G.rod(12), c: '#5a5270', p: [-0.03, 0.8, 0], r: [1.57, 0, 0], s: [0.56, 0.18, 0.56] }, { g: G.gem(), c: '#b06cff', p: [-0.02, 0.66, 0.1], s: [0.14, 0.22, 0.05], e: 0.8 }, { g: box, c: '#3c3650', p: [0, 0.06, 0.1], s: [0.8, 0.12, 0.6] }] };
const bare: Prop = { id: 'bare', bits: () => [{ g: G.rod(6, 0.6), c: '#3a3048', p: [0, 0.6, 0], r: [0.05, 0, 0.08], s: [0.26, 1.2, 0.26] }, ...([[0.3, 1.24, -0.85, 0.75], [-0.3, 1.1, 0.9, 0.7], [0.08, 1.5, -0.2, 0.7], [-0.14, 1.42, 0.5, 0.45]] as const).map(([x, y, r, l]) => ({ g: G.cone(5), c: '#3a3048', p: [x, y, 0], r: [0, 0, r], s: [0.13, l, 0.13] }) as Bit), { g: G.rock(), c: '#2c2438', p: [0, 0.06, 0], s: [0.7, 0.22, 0.6] }] };
/** 거점의 THEMES 번호 (그 앞은 REGIONS 차례) */
export const TOWN = 5;
/** 0 불 · 1 물 · 2 바람 · 3 땅 · 4 어둠 · 5 거점 */
export const THEMES: Theme[] = [
  { bg: '#140a0e', stone: ['#4b3a42', '#54424a', '#433239'], seam: '#22161b', crack: '#ff7a24', wall: '#3a2b33', top: '#5e4850', sky: '#ffd9b8', ground: '#6b3a38', sun: '#ffe2c0', lamp: '#ff9a4a', props: [rock('#4a363e', '#5e4850'), stub('#5a464e', '#6a555c'), bones, crystal('#ff8a3a', '#ff5a2a')], lampBits: torch('#3a3038', '#ff7a1f', '#ffe27a'), mote: '#ff9a3a' },
  { bg: '#07131f', stone: ['#3f6478', '#48707f', '#38596c'], seam: '#1e3648', crack: null, wall: '#2b4a60', top: '#4d7a8c', sky: '#cfeaff', ground: '#2d5570', sun: '#e2f4ff', lamp: '#6fd6ff', props: [coral, rock('#3a5c70', '#4d7a8c'), stub('#527a8a', '#64909e'), crystal('#7fe3ff', '#4fb6e8')], lampBits: torch('#2f4a5c', '#4fc4ff', '#e2fbff'), mote: '#9fe8ff' },
  { bg: '#101a2c', stone: ['#6d819c', '#788da8', '#61758f'], seam: '#44566f', crack: null, wall: '#4a5c7a', top: '#b4c6da', sky: '#d6e6f8', ground: '#4d6180', sun: '#f2f8ff', lamp: '#a8ffd8', props: [pine, crystal('#bfeaff', '#8fd0ff'), rock('#7288a8', '#e4f0fb'), stub('#8ba0be', '#a9bcd4')], lampBits: torch('#5a6d8c', '#7dffc4', '#f2fff8'), mote: '#ffffff' },
  { bg: '#130f0a', stone: ['#75695a', '#817463', '#695e50'], seam: '#3f3422', crack: null, wall: '#574a35', top: '#8f7d5c', sky: '#fff0cc', ground: '#6b5636', sun: '#ffeec6', lamp: '#ffd06a', props: [pot, stub('#84745a', '#96866a'), rock('#66573f', '#8f7d5c'), bones], lampBits: torch('#4a3f2c', '#ffc03a', '#fff3b8'), mote: '#ffe08a' },
  { bg: '#0a0616', stone: ['#4a4066', '#544a72', '#40375a'], seam: '#1c1530', crack: '#a04cff', wall: '#332a4c', top: '#5e5284', sky: '#d8c8ff', ground: '#4a3470', sun: '#e6dcff', lamp: '#b46cff', props: [grave, bare, crystal('#c07cff', '#7a4ce8'), rock('#3a3054', '#5e5284')], lampBits: torch('#2c2440', '#a050ff', '#f4dcff'), mote: '#ffe9a0' },
  { bg: '#0e0d18', stone: ['#5d5a72', '#67647d', '#545168'], seam: '#322f42', crack: null, wall: '#3f3c52', top: '#6d6985', sky: '#dcd8ff', ground: '#4a3f58', sun: '#ffe9cc', lamp: '#ffb35a', props: [barrel, pot, rock('#4c495f', '#6d6985'), barrel], lampBits: torch('#3a3748', '#ff9a3a', '#ffe9a0'), mote: '#ffcf8a' },
];
const shroom: Prop = { id: 'shroom', bits: () => [{ g: G.rod(8, 0.8), c: '#d8ccb0', p: [0, 0.3, 0], s: [0.24, 0.6, 0.24] }, { g: G.half(), c: '#6fae5a', p: [0, 0.52, 0], s: [0.86, 0.6, 0.86] }, ...[[0.2, 0.74, 0.14], [-0.18, 0.72, 0.2], [0, 0.8, -0.1]].map(([x, y, z]) => ({ g: G.ball(0), c: '#e8ffb0', p: [x, y, z], s: [0.13, 0.08, 0.13], e: 0.8 }) as Bit), { g: G.rod(8, 0.8), c: '#d8ccb0', p: [0.42, 0.16, 0.12], s: [0.14, 0.32, 0.14] }, { g: G.half(), c: '#8ac86a', p: [0.42, 0.28, 0.12], s: [0.46, 0.36, 0.46] }] };
const icicle: Prop = { id: 'icicle', bits: () => [[0, 0, 1.5, 0.4], [0.32, 0.1, 0.9, 0.28], [-0.3, 0.06, 1.05, 0.3], [0.06, 0.3, 0.6, 0.24]].map(([x, z, h, s], i) => ({ g: G.cone(5), c: i % 2 ? '#c8efff' : '#9fd8f6', p: [x, h / 2, z], r: [0, 0, -x * 0.3], s: [s, h, s], e: 0.3 }) as Bit) };
/** 뒤 다섯 층의 모습: 같은 지역의 더 깊은 곳 (이름은 ui/guide.ts AREA) */
const DEEP: Partial<Theme>[] = [
  { bg: '#0d0708', stone: ['#3b3436', '#463c3e', '#322c2f'], seam: '#1a1214', crack: '#ff3a24', wall: '#2c2224', top: '#58403e', ground: '#4a2020', sky: '#ffc2a8', lamp: '#ff5630', props: [bones, grave, stub('#4a3c3e', '#6a4038'), bare], mote: '#c8bcb8' },
  { bg: '#04161a', stone: ['#3c6a64', '#467870', '#335c57'], seam: '#163a38', wall: '#205450', top: '#57a494', ground: '#1f5a50', sky: '#c8fff0', lamp: '#7dffd8', props: [coral, coral, crystal('#7fffd8', '#46c8b0'), rock('#2f5e58', '#57a494')], mote: '#b0ffe8' },
  { bg: '#0a1c2e', stone: ['#86abc4', '#94b8d0', '#789db8'], seam: '#4c7492', wall: '#4f7c9e', top: '#e4f6ff', ground: '#3d6d94', sky: '#e0f4ff', lamp: '#8fe0ff', props: [icicle, icicle, crystal('#bff4ff', '#7fd0ff'), rock('#7fa8c4', '#eafaff')], mote: '#e8fbff' },
  { bg: '#0c110a', stone: ['#5b6047', '#676d50', '#50553f'], seam: '#2b3020', wall: '#434a34', top: '#82935a', ground: '#46552c', sky: '#efffd0', lamp: '#c8ff7a', props: [shroom, shroom, rock('#4e5438', '#82935a'), pot], mote: '#d8ff9a' },
  { bg: '#12040f', stone: ['#57395a', '#644268', '#4a304d'], seam: '#28122a', crack: '#ff4ca0', wall: '#40233f', top: '#8a4a80', ground: '#5a2450', sky: '#ffd0f0', lamp: '#ff70c0', props: [crystal('#ff8ad0', '#d048a0'), bones, grave, bare], mote: '#ffd0f0' },
];
/** 못: [깊은 색, 밝은 색] */
const POOL: [string, string][] = [['#c8300a', '#ffd04a'], ['#0c5684', '#7fe4ff'], ['#3a86b8', '#eafcff'], ['#5a3c14', '#e0a84a'], ['#14062c', '#9a54ff'], ['#0c5684', '#7fe4ff']];
/** 지역의 공기: [빛기둥의 세기, 등불 빛무리의 세기, 바닥에 고인 물기]. 불은 재 섞인 빛이 옅고 바닥이 마르다 */
const AIR: [number, number, number][] = [[0.22, 0.075, 0.15], [0.42, 0.07, 1], [0.45, 0.06, 0.7], [0.5, 0.075, 0.3], [0.34, 0.08, 0.7], [0.26, 0.07, 0.35]];
/** 돌의 울퉁불퉁함: 돌판 그림의 밝고 어두움을 높낮이로 읽어, 모서리와 틈이 빛의 방향에 따라 달라진다 */
const BUMP = 2.4;
/** 방 가운데의 조형물 (3×3 칸) */
const MONUMENT: (() => Bit[])[] = [
  () => [{ g: G.rod(8, 0.86), c: '#2c2226', p: [0, 0.16, 0], s: [2.9, 0.32, 2.9] }, { g: G.rod(8, 0.8), c: '#4a363c', p: [0, 0.46, 0], s: [2.1, 0.3, 2.1] }, { g: G.rod(12, 1.5), c: '#6a4038', p: [0, 0.94, 0], s: [1.2, 0.7, 1.2] }, { g: G.rod(16), c: '#ffb03a', p: [0, 1.3, 0], s: [1.5, 0.06, 1.5], e: 1 }, { g: G.drop(), c: '#ff6a1f', p: [0, 2, 0], s: [1.2, 1.7, 1.2], e: 1 }, { g: G.drop(), c: '#ffe27a', p: [0, 1.8, 0.2], s: [0.7, 1, 0.7], e: 1 }, ...[0, 1, 2, 3].map((i) => ({ g: G.cone(4), c: '#1f181c', p: [Math.sin(i * 1.571 + 0.785) * 1.2, 0.8, Math.cos(i * 1.571 + 0.785) * 1.2], s: [0.34, 1.3, 0.34] }) as Bit)],
  () => [{ g: G.rod(16, 0.94), c: '#4d7a8c', p: [0, 0.22, 0], s: [2.9, 0.44, 2.9] }, { g: G.rod(16), c: '#5fd0f0', p: [0, 0.45, 0], s: [2.5, 0.05, 2.5], e: 0.7 }, { g: G.rod(10, 0.7), c: '#6a98a8', p: [0, 0.9, 0], s: [0.6, 1, 0.6] }, { g: G.rod(14, 1.7), c: '#7fb0c0', p: [0, 1.46, 0], s: [0.86, 0.26, 0.86] }, { g: G.rod(14), c: '#bff2ff', p: [0, 1.6, 0], s: [1.26, 0.05, 1.26], e: 1 }, { g: G.drop(), c: '#9fe8ff', p: [0, 2.05, 0], s: [0.56, 0.9, 0.56], e: 0.8 }, ...[0, 1, 2, 3, 4].map((i) => ({ g: G.ball(1), c: '#ff9ebb', p: [Math.sin(i * 1.257) * 1.32, 0.5, Math.cos(i * 1.257) * 1.32], s: [0.34, 0.3, 0.34] }) as Bit)],
  () => [{ g: G.rock(), c: '#a8c4dc', p: [0, 0.2, 0], s: [3, 0.8, 2.8] }, ...[[0, 0, 3, 0.9, 0], [0.7, 0.2, 1.9, 0.6, -0.3], [-0.66, 0.1, 2.1, 0.64, 0.28], [0.2, 0.74, 1.3, 0.5, -0.05], [-0.3, -0.6, 1.6, 0.5, 0.1]].map(([x, z, h, s, r], i) => ({ g: G.gem(), c: i % 2 ? '#8fd6ff' : '#d8f6ff', p: [x, h * 0.42, z], r: [0, i, r], s: [s, h, s], e: 0.45 }) as Bit)],
  () => [{ g: box, c: '#6b5a3c', p: [0, 0.2, 0], s: [2.7, 0.4, 2.7] }, { g: box, c: '#857250', p: [0, 0.54, 0], s: [2, 0.3, 2] }, { g: G.rod(8, 0.82), c: '#8f7d5c', p: [0, 1.5, 0], s: [1.1, 1.7, 1.1] }, { g: G.ball(1), c: '#a59270', p: [0, 2.6, 0], s: [0.86, 0.94, 0.86] }, { g: box, c: '#ffd06a', p: [0, 2.62, 0.4], s: [0.5, 0.1, 0.1], e: 1 }, { g: box, c: '#a59270', p: [0.8, 1.6, 0.2], r: [0, 0, 0.35], s: [0.34, 1.3, 0.4] }, { g: G.rock(), c: '#8f7d5c', p: [-1.1, 0.5, 0.9], s: [0.7, 0.6, 0.6] }, { g: box, c: '#d8a84a', p: [0, 1.7, 0.56], s: [0.5, 0.5, 0.08], e: 0.4 }],
  () => [{ g: G.rod(6, 0.9), c: '#2e2548', p: [0, 0.18, 0], s: [2.9, 0.36, 2.9] }, { g: G.ring(0.04), c: '#c07cff', p: [0, 0.4, 0], r: [1.57, 0, 0], s: [2.3, 2.3, 1], e: 1 }, { g: G.rod(4, 0.55), c: '#40345f', p: [0, 1.5, 0], s: [0.9, 2.4, 0.9] }, { g: G.gem(), c: '#f0d8ff', p: [0, 3.05, 0], s: [0.6, 0.9, 0.6], e: 1 }, { g: G.ring(0.07), c: '#ffe9a0', p: [0, 3.05, 0], r: [1.2, 0.3, 0], s: [1.4, 1.4, 1], e: 0.9 }, ...[0.8, 1.4, 2].map((y) => ({ g: G.gem(), c: '#b06cff', p: [0, y, 0.38 - y * 0.05], s: [0.2, 0.3, 0.08], e: 1 }) as Bit)],
];
const wood = (id: string, c: string, d: string): Prop => ({ id, bits: () => [{ g: box, c, p: [0, 0.6, 0], s: [0.9, 1.2, 0.5] }, { g: box, c: d, p: [0, 0.7, 0.24], s: [0.74, 0.7, 0.1] }] });
/** 길을 막는 소품의 모습: 종류마다 후보 [소품, 크기] */
const SOLID = (region: number, look: number, th: Theme): Record<SolidKind, [Prop, number][]> => {
  const cry = th.props.find((p) => p.id === 'crystal') ?? crystal(th.lamp, th.mote), rk = th.props.find((p) => p.id === 'rock') ?? rock(th.wall, th.top), st = th.props.find((p) => p.id === 'stub') ?? stub(th.wall, th.top);
  const tree: [Prop, number][] = [[[[bare, 1.5], [rk, 2.1]], [[coral, 2], [coral, 1.6]], [[pine, 1.7], [pine, 1.4]], [[st, 1.7], [pine, 1.3]], [[bare, 1.7], [bare, 1.4]]], [[[bare, 1.6], [cry, 1.8]], [[coral, 2.1], [cry, 1.8]], [[icicle, 1.7], [cry, 1.9]], [[shroom, 2.2], [shroom, 1.7]], [[cry, 2.1], [bare, 1.6]]]][look][region] as [Prop, number][];
  return { tree, rock: [[rk, 1.9], [cry, 1.4]], grave: region === 4 || (region === 0 && look) ? [[grave, 1.25], [grave, 1.1]] : region === 3 ? [[pot, 1.8], [st, 1.2]] : [[st, 1.3], [rk, 1.6]], shelf: [[wood('books', '#6a4428', '#a5443a'), 1.15], [wood('rack', '#5a3a24', '#b8b4c0'), 1.05]], crate: [[wood('crate', '#8a5a34', '#a5713f'), 1.05], [barrel, 1.2]], tent: [[wood('tent', '#a5443a', '#e8d8b0'), 1]], fire: [[wood('fire', '#5a3a24', '#ff9a3a'), 1.15]], lamp: [[th.lampBits, 1.35]] };
};
/** 함정 구멍 자리 */
const HOLES: [number, number][] = [-0.8, 0, 0.8].flatMap((x) => [-0.8, 0, 0.8].map((z): [number, number] => [x, z])).concat([[-0.4, -0.4], [0.4, -0.4], [-0.4, 0.4], [0.4, 0.4]]);
/** 뒷벽 높이 · 화면 앞쪽 벽 높이 */
const HIGH = 2.1, LOW = 0.4;
export interface Stage { group: T.Group; theme: Theme; /** 공기 중의 빛 */ air: AirLook; lamps: { x: number; z: number }[]; flames: T.InstancedMesh | null; /** 못의 물결 */ pool: T.Texture | null; poolC: string; /** 물 (없으면 null) · 물의 높이 · 그 둘레에 물이 있는가 */ water: T.Mesh | null; /** 비친 모습을 읽는 것들 (바닥 · 물) */ wet: T.Object3D[]; /** 함정의 창살: up(번호) = 0(숨음) ~ 1(솟음) */ spikes(up: (i: number) => number): void; dispose(): void }
export function buildStage(f: Floor, region: number, seed: number, clear: { x: number; z: number; r: number }[] = [], /** 돌에 높낮이를 준다 (느린 기기에서는 뺀다) */ rich = true): Stage {
  const th = f.look ? { ...THEMES[region], ...DEEP[region] } : THEMES[region], group = new T.Group(), r = new Rng(seed ^ 0x5bd1e995), { w, h, cells } = f, at = (x: number, z: number) => (x < 0 || z < 0 || x >= w || z >= h ? 0 : cells[z * w + x] ? 1 : 0);
  const pos: number[] = [], uv: number[] = [], col: number[] = [], idx: number[] = [], high = new Map<number, number>();
  const wet = (x: number, z: number) => cells[z * w + x] === 3, wp: number[] = [], wu: number[] = [], wi: number[] = [], bp: number[] = [], bi: number[] = [], DEPTH = -0.34;
  for (let z = 0; z < h; z++) for (let x = 0; x < w; x++) {
    if (wet(x, z)) { // 못: 바닥보다 낮은 물낯과 그 둘레의 턱
      const b = wp.length / 3; wp.push(x, DEPTH, z, x + 1, DEPTH, z, x + 1, DEPTH, z + 1, x, DEPTH, z + 1); wu.push(x / 5, z / 5, (x + 1) / 5, z / 5, (x + 1) / 5, (z + 1) / 5, x / 5, (z + 1) / 5); wi.push(b, b + 3, b + 2, b, b + 2, b + 1);
      for (const [dx, dz, xa, za, xb, zb] of [[0, -1, x, z, x + 1, z], [-1, 0, x, z + 1, x, z], [1, 0, x + 1, z, x + 1, z + 1], [0, 1, x + 1, z + 1, x, z + 1]]) if (!wet(x + dx, z + dz)) { const q = bp.length / 3; bp.push(xa, DEPTH, za, xb, DEPTH, zb, xb, 0, zb, xa, 0, za); bi.push(q, q + 1, q + 2, q, q + 2, q + 3); }
    } else if (at(x, z)) {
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
  const ft = floorTex(th.stone, th.seam, th.crack, 77 + region + f.look * 40), fm = new T.Mesh(fg, wetFloor(new T.MeshLambertMaterial({ map: ft.map, ...(rich ? { bumpMap: ft.bump, bumpScale: BUMP } : {}), vertexColors: true, ...(ft.lit ? { emissive: '#ffffff', emissiveMap: ft.lit, emissiveIntensity: 1.1 } : {}) }), 0.24, AIR[region][2])); fm.receiveShadow = true; group.add(fm);
  const near = (cx: number, cz: number): number => 0.42 + 0.145 * (at(cx - 1, cz - 1) + at(cx, cz - 1) + at(cx - 1, cz) + at(cx, cz));
  let pool: T.Texture | null = null, water: T.Mesh | null = null; const raw = (p: number[], i: number[], m: T.Material, u?: number[]) => { const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(p, 3)); if (u) g.setAttribute('uv', new T.Float32BufferAttribute(u, 2)); g.setIndex(i); const o = new T.Mesh(g, m); group.add(o); return o; };
  if (wi.length) { pool = poolTex(...POOL[region]); water = raw(wp, wi, wetMat(pool), wu); raw(bp, bi, new T.MeshBasicMaterial({ color: new T.Color(th.wall).lerp(new T.Color(POOL[region][1]), 0.22), side: T.DoubleSide })); }
  const M = new T.Matrix4(), Q = new T.Quaternion(), P = new T.Vector3(), S = new T.Vector3(), UP = new T.Vector3(0, 1, 0);
  // 벽: 옆보다 높은 쪽 면만 만들고 벽돌 무늬를 잇는다. 아래로 갈수록 어둡다
  const quads = () => ({ p: [] as number[], u: [] as number[], c: [] as number[], i: [] as number[] }), wq = quads(), cq = quads(), H = (x: number, z: number) => (at(x, z) ? 0 : (high.get(z * w + x) ?? 0));
  const quad = (q: ReturnType<typeof quads>, v: number[][], uvs: number[][], shade: number[]) => { const b = q.p.length / 3; v.forEach((a, k) => { q.p.push(...a); q.u.push(...uvs[k]); q.c.push(shade[k], shade[k], shade[k]); }); q.i.push(b, b + 1, b + 2, b, b + 2, b + 3); };
  const posts: { x: number; z: number }[] = [], backs: { x: number; z: number }[] = [];
  for (const [k, hh] of high) {
    const x = k % w, z = (k - x) / w, t = 0.9 + r.int(5) * 0.04;
    for (const [dx, dz, x0, z0, x1, z1] of [[0, 1, x, z + 1, x + 1, z + 1], [0, -1, x + 1, z, x, z], [1, 0, x + 1, z + 1, x + 1, z], [-1, 0, x, z, x, z + 1]]) {
      const lo = H(x + dx, z + dz); if (lo >= hh || (z + dz < 0 && dz)) continue; const a = dz ? x0 / 2 : z0 / 2, b = dz ? x1 / 2 : z1 / 2, s0 = 0.75 + 0.5 * (lo / HIGH), s1 = 1 + 0.5 * (hh / HIGH);
      quad(wq, [[x0, lo, z0], [x1, lo, z1], [x1, hh, z1], [x0, hh, z0]], [[a, lo], [b, lo], [b, hh], [a, hh]], [s0 * t, s0 * t, s1 * t, s1 * t]);
    }
    const u = ((x * 7 + z * 13) % 2) / 2; quad(cq, [[x, hh, z + 1], [x + 1, hh, z + 1], [x + 1, hh, z], [x, hh, z]], [[u, 0], [u + 0.5, 0], [u + 0.5, 1], [u, 1]], [t, t, t, t]);
    if (hh === HIGH && at(x, z + 1) && (x + (z % 3)) % 4 === 0) posts.push({ x: x + 0.5, z: z + 1 });
    else if (hh === HIGH && at(x, z + 1) && at(x, z + 2)) backs.push({ x: x + 0.5, z: z + 1 });
  }
  const wtex = wallTex(th.wall, th.seam, region), ctex = capTex(th.top, th.seam, region);
  for (const [q, m] of [[wq, wtex], [cq, ctex]] as const) { const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(q.p, 3)); g.setAttribute('uv', new T.Float32BufferAttribute(q.u, 2)); g.setAttribute('color', new T.Float32BufferAttribute(q.c, 3)); g.setIndex(q.i); g.computeVertexNormals(); const o = new T.Mesh(g, new T.MeshLambertMaterial({ map: m, ...(rich ? { bumpMap: m, bumpScale: BUMP } : {}), vertexColors: true })); o.castShadow = o.receiveShadow = true; group.add(o); }
  // 소품: 벽에 붙은 바닥 칸에만 (길을 막지 않는다)
  const spots: { x: number; z: number; back: boolean }[] = [];
  for (let z = 1; z < h - 1; z++) for (let x = 1; x < w - 1; x++) if (cells[z * w + x] === 1) { const n = at(x - 1, z) + at(x + 1, z) + at(x, z - 1) + at(x, z + 1); if (n === 2 || (n === 3 && !at(x, z - 1))) spots.push({ x: x + 0.5, z: z + 0.5, back: !at(x, z - 1) }); }
  const lists: { x: number; z: number; s: number; a: number }[][] = th.props.map(() => []), lamps: { x: number; z: number }[] = [], lit: { x: number; z: number }[] = [];
  for (const s of spots) {
    if (clear.some((c) => Math.hypot(c.x - s.x, c.z - s.z) < c.r) || Math.hypot(f.start.x - s.x, f.start.z - s.z) < 2) continue;
    if (s.back && r.chance(16) && !lamps.some((l) => Math.hypot(l.x - s.x, l.z - s.z) < 4)) { lamps.push({ x: s.x, z: s.z - 0.2 }); continue; }
    if (r.chance(24)) lists[r.int(lists.length)].push({ x: s.x, z: s.z - (s.back ? 0.2 : 0), s: 0.75 + r.int(5) * 0.1, a: r.int(7) });
  }
  const inst = (p: Prop, l: { x: number; z: number; s?: number; a?: number }[]) => {
    if (!l.length) return; const at = l.map((o) => new T.Matrix4().compose(P.set(o.x, 0, o.z), Q.setFromAxisAngle(UP, (o.a ?? 0) * 0.9), S.setScalar(o.s ?? 1)));
    group.add(many(p.id, () => { const m = new T.InstancedMesh(build(p.bits()), skin(), at.length); at.forEach((q, i) => m.setMatrixAt(i, q)); m.frustumCulled = false; m.castShadow = m.receiveShadow = true; return m; }, at, p.t));
  };
  inst({ id: 'post', bits: () => [{ g: box, c: th.top, p: [0, 0.12, 0.02], s: [0.56, 0.24, 0.36] }, { g: box, c: th.stone[1], p: [0, 1.05, 0], s: [0.4, 1.9, 0.26] }, { g: box, c: th.top, p: [0, 2.04, 0.02], s: [0.58, 0.26, 0.38] }] }, posts.filter((p) => !lamps.some((l) => Math.abs(l.x - p.x) < 0.6 && Math.abs(l.z - p.z) < 1.2)));
  if (MONUMENT[region]) inst({ id: 'mon' + region, bits: MONUMENT[region] }, f.decor);
  th.props.forEach((p, i) => inst(p, lists[i]));
  // 방의 주제에 놓인 소품. 모닥불과 화로는 빛도 낸다
  if (f.solid.length) {
    const look = SOLID(region, f.look, th), by = new Map<Prop, { x: number; z: number; s: number; a: number }[]>();
    for (const o of f.solid) { const c = look[o.k], [p, s] = c[r.int(c.length)], l = by.get(p) ?? []; by.set(p, l); if (o.k === 'lamp') { lamps.push({ x: o.x, z: o.z }); continue; } if (o.k === 'fire') lit.push({ x: o.x, z: o.z }); l.push({ x: o.x, z: o.z, s: s * (0.9 + r.int(5) * 0.05), a: o.k === 'shelf' || o.k === 'grave' ? 0 : r.int(7) }); }
    for (const [p, l] of by) inst(p, l);
  }
  inst(th.lampBits, lamps); lamps.push(...lit);
  const land = landOf(region, f.look), laid = land && f.rooms.length ? layLand(group, f, land, seed, near, backs.filter((b) => !lamps.some((l) => Math.abs(l.x - b.x) < 1.2 && Math.abs(l.z - b.z) < 1.4)), (x, z) => !f.spots.some((q) => Math.hypot(q.x - x, q.z - z) < 1)) : null;
  // 함정: 구멍 뚫린 철판과 그 아래 숨은 창살
  const nails: T.InstancedMesh | null = f.traps.length ? new T.InstancedMesh(build(HOLES.map(([x, z]) => ({ g: G.cone(5), c: '#d8dce8', p: [x, 0.5, z] as [number, number, number], s: [0.17, 1, 0.17] as [number, number, number], e: 0.25 }))), skin(), f.traps.length) : null;
  if (nails) {
    nails.frustumCulled = false; nails.castShadow = true; group.add(nails);
    inst({ id: 'trap', bits: () => [{ g: box, c: '#6a625e', p: [0, 0.015, 0], s: [2.5, 0.05, 2.5] }, { g: box, c: '#3a3436', p: [0, 0.03, 0], s: [2.26, 0.05, 2.26] }, ...HOLES.map(([x, z]) => ({ g: G.rod(8), c: '#080507', p: [x, 0.05, z] as [number, number, number], s: [0.3, 0.02, 0.3] as [number, number, number] })), ...[[-1.12, -1.12], [1.12, -1.12], [-1.12, 1.12], [1.12, 1.12]].map(([x, z]) => ({ g: G.ball(0), c: '#a08a70', p: [x, 0.05, z] as [number, number, number], s: 0.14 }))] }, f.traps.map((t) => ({ x: t.x, z: t.z })));
  }
  const spikes = (up: (i: number) => number): void => { if (!nails) return; f.traps.forEach((t, i) => { const k = up(i); nails.setMatrixAt(i, M.compose(P.set(t.x, k > 0 ? 0.03 : -3, t.z), Q.identity(), S.set(1, Math.max(0.01, k), 1))); }); nails.instanceMatrix.needsUpdate = true; };
  spikes(() => 0);
  // 등불이 바닥에 비친 빛
  let flames: T.InstancedMesh | null = null;
  if (lamps.length) {
    const pg = new T.PlaneGeometry(2, 2); pg.rotateX(-Math.PI / 2); flames = new T.InstancedMesh(pg, glow({ color: th.lamp, map: softTex, opacity: 0.5 }), lamps.length * 3);
    const face = new T.Quaternion().setFromAxisAngle(new T.Vector3(1, 0, 0), Math.PI / 4);
    // 한 등불에 셋: 바닥에 비친 빛 · 불꽃 둘레 · 공기 중에 보이는 빛줄기 (화면을 마주 보고 위로 길게 선다)
    const dim = new T.Color(0.3, 0.3, 0.3), full = new T.Color(1, 1, 1);
    lamps.forEach((l, i) => { flames!.setMatrixAt(i * 3, M.compose(P.set(l.x, 0.03, l.z + 0.5), Q.identity(), S.set(3.1, 1, 2.6))); flames!.setMatrixAt(i * 3 + 1, M.compose(P.set(l.x, 1.35, l.z + 0.25), face, S.set(1.25, 1, 1.25))); flames!.setMatrixAt(i * 3 + 2, M.compose(P.set(l.x, 1.35 + 1.5, l.z + 0.25 - 1.5), face, S.set(1.9, 1, 4.4)));
      flames!.setColorAt(i * 3, full); flames!.setColorAt(i * 3 + 1, full); flames!.setColorAt(i * 3 + 2, dim); });
    flames.frustumCulled = false; group.add(flames);
  }
  return { group, theme: th, air: { sun: th.sun, beam: AIR[region][0], lamp: th.lamp, glow: AIR[region][1] }, lamps, flames, pool, poolC: POOL[region][1], water, wet: water ? [fm, water] : [fm], spikes, dispose() { group.traverse((o) => { o.userData.off = true; if (o instanceof T.Mesh) { if (!o.geometry.userData.keep) o.geometry.dispose(); (o.material as T.Material).dispose(); if (o instanceof T.InstancedMesh) o.dispose(); } }); for (const t of [ft.map, ft.lit, ft.bump, wtex, ctex, pool, ...(laid?.textures ?? [])]) t?.dispose(); } };
}
