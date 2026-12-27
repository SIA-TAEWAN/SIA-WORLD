/**
 * 3D 모델 소품 · 건물 · 마을 사람 · 무기 · 함께 싸우는 것. 파일은 scripts/knight-glb.mjs 로 만든다 (mob: 하나 · kit: 여럿을 낱개로).
 * 모양 하나에 파일 하나(prop-이름.glb), 그림은 묶음끼리 같이 쓴다. 받는 동안은 코드로 만든 모양이 대신 서 있다가 바뀐다.
 */
import * as T from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { KEEP, RIM, toon } from './kit';

const FILES = Object.fromEntries(Object.entries(import.meta.glob<string>('../art/prop-*.{glb,webp}', { eager: true, query: '?url', import: 'default' })).map(([k, v]) => [k.slice(k.lastIndexOf('/prop-') + 6), v]));
/** 그림 파일 · 키(놓았을 때의 높이) · 앞(+z)을 보게 돌리는 각 · 쓰러뜨리는 각 · 원점의 높이(키의 비율, 0 이면 발밑) */
interface Look { map?: string; h: number; yaw?: number; tilt?: number; at?: number }
export const PROPS: Record<string, Look> = {
  // 던전
  rock: { map: 'kitA', h: 0.62 }, stub: { map: 'kitA', h: 1.05 }, bones: { map: 'kitA', h: 0.46 }, pot: { map: 'kitA', h: 0.62 }, coral: { map: 'kitB', h: 0.95 }, pine: { map: 'kitB', h: 1.55 }, shroom: { map: 'kitB', h: 0.85 }, icicle: { map: 'kitB', h: 1.3 },
  grave: { map: 'kitC', h: 0.95 }, bare: { map: 'kitC', h: 1.6 }, crystal: { map: 'kitC', h: 1.05 }, torch: { map: 'kitC', h: 1.5 }, mon0: { h: 3 }, mon1: { h: 2.7 }, mon2: { h: 3 }, mon3: { h: 3.1 }, mon4: { h: 3.6 },
  chest0: { h: 0.95 }, chest1: { h: 1 }, shrine: { h: 1.2 }, 'pet-water': { h: 1.3 }, 'pet-earth': { h: 2.1 }, 'pet-volt': { h: 1.9 }, 'pet-dark': { h: 1.6 },
  // 거점
  smith: { h: 1.6 }, merchant: { h: 1.75 }, clerk: { h: 1.75 }, cat: { h: 1.05 }, forge: { h: 2.5 }, stall: { h: 2.6 }, board: { h: 2.2 }, altar: { h: 1.2 }, gate: { h: 4.4 },
  anvil: { map: 'kitD', h: 0.86 }, rack: { map: 'kitD', h: 1.35 }, crate: { map: 'kitD', h: 1.05 }, barrel: { map: 'kitD', h: 0.82 }, tent: { map: 'kitE', h: 2.4 }, fire: { map: 'kitE', h: 1 }, books: { map: 'kitE', h: 1.65 }, shield: { map: 'kitE', h: 1.4 },
  // 무기: 손잡이가 원점, 날은 +y (활 · 석궁은 +z 로 쏜다)
  'w-fire0': { map: 'wpA', h: 1.7, at: 0.18 }, 'w-fire1': { map: 'wpA', h: 2.3, at: 0.18 }, 'w-water0': { map: 'wpA', h: 2.3, at: 0.32 }, 'w-water1': { map: 'wpA', h: 2.3, at: 0.32 },
  'w-wind0': { map: 'wpB', h: 1.35, at: 0.14 }, 'w-wind1': { map: 'wpB', h: 1, at: 0.2 }, 'w-earth0': { map: 'wpB', h: 1.6, at: 0.24, yaw: Math.PI / 2 }, 'w-earth1': { map: 'wpB', h: 1.65, at: 0.24, yaw: -Math.PI / 2 },
  'w-lightning0': { map: 'wpC', h: 1.7, at: 0.5, yaw: -Math.PI / 2 }, 'w-lightning1': { map: 'wpC', h: 1.15, at: 0.35, tilt: Math.PI / 2 }, 'w-dark0': { map: 'wpC', h: 2.3, at: 0.36 }, 'w-dark1': { map: 'wpC', h: 0.72, at: 0.1 }, 'w-smith': { map: 'wpC', h: 0.85, at: 0.1, yaw: Math.PI / 2 },
};
export type PropId = string;

interface Model { geo: T.BufferGeometry; map: T.Texture }
const got: Record<string, Model | undefined> = {}, asked: Record<string, Promise<void> | undefined> = {}, maps: Record<string, Promise<T.Texture> | undefined> = {};
/** 받은 그림을 바로 그래픽 카드에 올린다 (화면이 넣는다). 그냥 두면 그 소품이 처음 화면에 들어오는 순간에 올라가서, 싸우다가 멈칫한다 */
export const onPicture: { up: (t: T.Texture) => void } = { up: () => undefined };
const picture = (n: string): Promise<T.Texture> => (maps[n] ??= new T.TextureLoader().loadAsync(FILES[n + '.webp']).then((map) => { map.flipY = false; map.anisotropy = 4; map.colorSpace = T.SRGBColorSpace; onPicture.up(map); return map; }, (e) => { maps[n] = undefined; throw e; }));
/** 다 받았으면 모델, 아니면 null (받는 대로 done). 못 받으면 코드로 만든 모양으로 계속 한다 */
export function loadProp(n: PropId, done: () => void = () => undefined): Model | null {
  if (got[n]) return got[n]!; const L = PROPS[n], f = FILES[n + '.glb']; if (!L || !f) return null;
  asked[n] ??= Promise.all([new GLTFLoader().loadAsync(f), picture(L.map ?? n)]).then(([g, map]) => {
    let geo!: T.BufferGeometry; g.scene.traverse((o) => { if (o instanceof T.Mesh) geo = o.geometry as T.BufferGeometry; }); got[n] = { geo: stand(geo, L), map };
  });
  asked[n]!.then(done, () => { asked[n] = undefined; }); return null;
}
/** 앞을 보게 돌리고 키를 맞춰 원점에 세운다 */
export function stand(geo: T.BufferGeometry, L: Look): T.BufferGeometry {
  geo.rotateY(L.yaw ?? 0); geo.computeBoundingBox(); const b = geo.boundingBox!, y = b.max.y - b.min.y, k = L.h / y;
  geo.translate(-(b.min.x + b.max.x) / 2, -b.min.y - y * (L.at ?? 0), -(b.min.z + b.max.z) / 2); geo.scale(k, k, k); geo.userData.keep = true; if (L.tilt) geo.rotateX(L.tilt); return geo;
}
/** 1 보다 밝은 색도 된다: 흰 돌 · 흰 결정을 지역의 색으로 물들일 때 */
const paint = (map: T.Texture, tint?: T.ColorRepresentation, k = 1): T.MeshToonMaterial => {
  const c = new T.Color(tint ?? '#ffffff').multiplyScalar(k), m = toon({ map, color: new T.Color('#c4bebe').multiply(c), emissive: new T.Color('#3a3a40').multiply(c), emissiveMap: map, side: T.DoubleSide });
  m.onBeforeCompile = (s) => { s.fragmentShader = s.fragmentShader.replace('#include <opaque_fragment>', KEEP + RIM + '\n#include <opaque_fragment>'); }; return m;
};
export interface Tint { c?: string; k?: number }
const body = (m: Model, t: Tint): T.Mesh => { const o = new T.Mesh(m.geo, paint(m.map, t.c, t.k)); o.castShadow = true; return o; };
/** 자리 하나: 받는 동안은 temp 가 서 있고, 다 받으면 모델로 바뀐다. swap 은 모델을 더 손볼 때 */
export function prop(n: PropId, temp: () => T.Object3D, t: Tint = {}, swap: (m: T.Mesh, slot: T.Group) => void = () => undefined): T.Group {
  const slot = new T.Group(), put = (m: Model): void => { slot.clear(); const o = body(m, t); slot.add(o); swap(o, slot); }, m = loadProp(n, () => { const q = got[n]; if (q && !slot.userData.off) put(q); });
  if (m) put(m); else slot.add(temp()); return slot;
}
/** 같은 소품 여러 개를 한 번에 그린다 */
export function many(n: PropId, temp: () => T.InstancedMesh, at: T.Matrix4[], t: Tint = {}): T.Group {
  const slot = new T.Group(), put = (m: Model): void => {
    const o = new T.InstancedMesh(m.geo, paint(m.map, t.c, t.k), at.length); at.forEach((q, i) => o.setMatrixAt(i, q)); o.frustumCulled = false; o.castShadow = o.receiveShadow = true;
    for (const c of slot.children) if (c instanceof T.InstancedMesh) { if (!c.geometry.userData.keep) c.geometry.dispose(); c.dispose(); } slot.clear(); slot.add(o);
  }, m = loadProp(n, () => { const q = got[n]; if (q && !slot.userData.off) put(q); });
  if (m) put(m); else slot.add(temp()); return slot;
}
/** 상자의 뚜껑과 몸: 닫힌 모델을 cut(키의 비율) 높이에서 가른다. 경첩은 뒤쪽 가장자리 */
const CUT = 0.58, halves: Record<string, { body: T.BufferGeometry; lid: T.BufferGeometry; hinge: T.Vector3 } | undefined> = {};
export function chestParts(n: PropId): { body: T.Mesh; lid: T.Mesh; hinge: T.Vector3 } | null {
  const m = got[n]; if (!m) return null; let q = halves[n];
  if (!q) {
    const g = m.geo.index ? m.geo.toNonIndexed() : m.geo, p = g.attributes.position; g.computeBoundingBox(); const y = g.boundingBox!.max.y * CUT, hinge = new T.Vector3(0, y, g.boundingBox!.min.z);
    const part = (up: boolean): T.BufferGeometry => {
      const keep: number[] = []; for (let i = 0; i < p.count; i += 3) if ((p.getY(i) + p.getY(i + 1) + p.getY(i + 2)) / 3 > y === up) keep.push(i, i + 1, i + 2);
      const o = new T.BufferGeometry(); for (const k of ['position', 'normal', 'uv']) { const a = g.attributes[k], v = new Float32Array(keep.length * a.itemSize); keep.forEach((i, j) => { for (let c = 0; c < a.itemSize; c++) v[j * a.itemSize + c] = a.getComponent(i, c); }); o.setAttribute(k, new T.BufferAttribute(v, a.itemSize)); }
      if (up) o.translate(-hinge.x, -hinge.y, -hinge.z); o.userData.keep = true; return o;
    };
    q = halves[n] = { body: part(false), lid: part(true), hinge };
  }
  const mat = paint(m.map), one = (g: T.BufferGeometry): T.Mesh => { const o = new T.Mesh(g, mat); o.castShadow = true; return o; }; return { body: one(q.body), lid: one(q.lid), hinge: q.hinge };
}
