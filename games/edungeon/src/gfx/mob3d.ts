/**
 * 3D 모델 몬스터 61종 (지역마다 열둘 + 보물 고블린). 그 가운데 30종은 more3d.ts 에 있다. 파일은 scripts/knight-glb.mjs mob 으로 만든다 (뼈 없는 모양 + 512px 그림).
 * 한 종을 한 번에 그리므로(Herd) 뼈 대신 정점마다 limb = [다리 쪽(±, 크기는 붙는 정도), 도는 높이, 흔들리는 정도] 를 심는다.
 */
import * as T from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import type { Role } from '../../../../supabase/functions/_shared/edungeon/data.ts';

type Kind = Exclude<Role, 'boss'>;
export const FILES = Object.fromEntries(Object.entries(import.meta.glob<string>('../art/mob-*.{glb,webp}', { eager: true, query: '?url', import: 'default' })).map(([k, v]) => [k.slice(k.lastIndexOf('/mob-') + 5), v]));
/** 0 에서 1 로 (a > b 도 된다) */
export const ss = (a: number, b: number, x: number): number => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
/** h 키 · yaw 앞(+z)을 보게 돌리는 각 · deep 앞뒤로 부풀리는 배수(납작하게 나온 모델) · up 떠 있는 높이 · hip 다리가 도는 높이(키의 비율, 0 이면 다리 없음) · four 네 발 · sway 흔들림(x, y, z 는 키를 1 로 본 자리, 앞이 +z) */
export interface Look { h: number; yaw?: number; deep?: number; up?: number; hip?: number; four?: boolean; sway?(x: number, y: number, z: number): number }
export const tail = (from: number, k = 0.07) => (_x: number, y: number, z: number): number => ss(from, from - 0.3, z) * ss(0.2, 0.5, y) * k;
export const top = (from: number, k = 0.05) => (_x: number, y: number): number => ss(from, 1, y) * k;
/** 이름은 지역 번호-역할 (mobName). 뒤에 2 · 3 이 붙으면 변종만의 모델 (ALT). 3 과 방패 · 폭탄의 2 는 more3d.ts 가 넣는다 */
export const LOOKS: Record<string, Look> = {
  '0-rush': { h: 1.15, hip: 0.3, four: true, sway: tail(-0.5) }, '0-shoot': { h: 1.25, yaw: -Math.PI / 2, hip: 0.26, four: true, sway: tail(-0.3) }, '0-shield': { h: 1.1, sway: top(0.78) }, '0-bomb': { h: 1.35, hip: 0.2, sway: top(0.72) },
  '1-rush': { h: 1.05, sway: top(0.6, 0.04) }, '1-shoot': { h: 1.4, up: 0.1, sway: top(0.65, 0.06) }, '1-shield': { h: 1.2, hip: 0.3, four: true }, '1-bomb': { h: 1.15, up: 0.2 },
  '2-rush': { h: 1.3, yaw: -Math.PI / 2, hip: 0.3, four: true, sway: tail(-0.3) }, '2-shoot': { h: 1.5, sway: (_x, y) => ss(0.35, 0, y) * 0.09 }, '2-shield': { h: 1.75, hip: 0.32 }, '2-bomb': { h: 1.45, hip: 0.16 },
  '3-rush': { h: 1.15, yaw: -Math.PI / 2, hip: 0.3, four: true, sway: tail(-0.5) }, '3-shoot': { h: 1.25, yaw: -Math.PI / 2, hip: 0.3, four: true, sway: tail(-0.3) }, '3-shield': { h: 1.75, hip: 0.3 }, '3-bomb': { h: 1.35, hip: 0.14 },
  '4-rush': { h: 1.3, hip: 0.3, four: true, sway: tail(-0.3) }, '4-shoot': { h: 1.45, up: 0.1, sway: (_x, y) => ss(0.4, 0, y) * 0.08 }, '4-shield': { h: 1.75, hip: 0.3 }, '4-bomb': { h: 1.4, hip: 0.13, sway: top(0.75, 0.06) },
  '0-rush2': { h: 1.65, yaw: -Math.PI / 2, hip: 0.3, sway: tail(-0.35) }, '0-shoot2': { h: 1.25, yaw: -Math.PI / 2, hip: 0.25, four: true },
  '1-rush2': { h: 1.15, hip: 0.25, four: true, sway: top(0.75, 0.05) }, '1-shoot2': { h: 1.35, sway: (_x, y) => ss(0.35, 0, y) * 0.06 },
  '2-rush2': { h: 1.45, hip: 0.15 }, '2-shoot2': { h: 1.45, hip: 0.2 },
  '3-rush2': { h: 1.15, hip: 0.3, four: true }, '3-shoot2': { h: 1.55, sway: top(0.3, 0.07) },
  '4-rush2': { h: 1.05, hip: 0.35, four: true }, '4-shoot2': { h: 1.6, sway: (_x, y) => ss(0.3, 0, y) * 0.05 },
  goblin: { h: 1.45, hip: 0.2 },
};

interface MobModel { geo: T.BufferGeometry; map: T.Texture }
const got: Record<string, MobModel | undefined> = {}, asked: Record<string, Promise<void> | undefined> = {};
/** 변종(foes.ts VARY 1 · 2번)의 모델 이름 끝. 뛰어 찍기(rush 2)와 포격(shoot 1)이 먼저 만들어져 2 다 */
const ALT: Partial<Record<Kind, [string, string]>> = { rush: ['3', '2'], shoot: ['2', '3'], shield: ['2', '3'], bomb: ['2', '3'] };
/** 모델 이름. 제 모델이 없거나 못 받은 변종은 보통의 이름 (색만 다르다) */
export const mobName = (region: number, role: Kind, v = 0): string => { if (role === 'goblin') return role; const n = `${region}-${role}`, own = v ? n + (ALT[role]?.[v - 1] ?? '') : n; return LOOKS[own] && !bad.has(own) ? own : n; };
/** 이미 받은 모델 (묻기만 하고 받지는 않는다) */
export const peekMob = (n: string): MobModel | undefined => got[n];
/** 변종만의 모델인가 (그러면 몸 색을 물들이지 않는다) */
export const ownLook = (n: string): boolean => /\d$/.test(n);
/** 못 받은 변종 모델 */ const bad = new Set<string>();
/** 다 받았으면 모델, 아니면 null (받는 대로 done). 못 받으면 코드로 만든 모양으로 계속 한다 */
export function loadMob(n: string, done: () => void): MobModel | null {
  const f = [FILES[n + '.glb'], FILES[n + '.webp']]; if (!f[0]) return null; if (got[n]) return got[n];
  asked[n] ??= Promise.all([new GLTFLoader().loadAsync(f[0]), new T.TextureLoader().loadAsync(f[1])]).then(([g, map]) => {
    map.flipY = false; map.anisotropy = 4; map.colorSpace = T.SRGBColorSpace; let geo!: T.BufferGeometry; g.scene.traverse((o) => { if (o instanceof T.Mesh) geo = o.geometry as T.BufferGeometry; }); got[n] = { geo: plant(geo, LOOKS[n]), map };
  });
  asked[n]!.then(done, () => { asked[n] = undefined; if (ownLook(n) && !bad.has(n)) { bad.add(n); done(); } }); return null;
}
/** 앞을 보게 돌리고, 키를 맞추고, 발을 바닥에 놓은 뒤 다리와 흔들림을 심는다 */
export function plant(geo: T.BufferGeometry, L: Look): T.BufferGeometry {
  geo.rotateY(L.yaw ?? 0); if (L.deep) geo.scale(1, 1, L.deep); geo.computeBoundingBox(); let b = geo.boundingBox!; const k = L.h / (b.max.y - b.min.y);
  geo.translate(-(b.min.x + b.max.x) / 2, -b.min.y, -(b.min.z + b.max.z) / 2); geo.scale(k, k, k); geo.computeBoundingBox(); b = geo.boundingBox!;
  const p = geo.attributes.position, limb = new Float32Array(p.count * 3), hip = (L.hip ?? 0) * L.h;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i), w = hip ? ss(hip, hip * 0.55, y) * ss(0, 0.05, Math.abs(x)) * (L.four ? ss(0, 0.06, Math.abs(z)) : 1) * 0.62 : 0;
    limb.set([w * Math.sign(x) * (L.four ? Math.sign(z) : 1), hip + (L.up ?? 0), (L.sway?.(x / L.h, y / L.h, z / L.h) ?? 0) * L.h], i * 3);
  }
  geo.setAttribute('limb', new T.BufferAttribute(limb, 3)); if (L.up) geo.translate(0, L.up, 0); return geo;
}
