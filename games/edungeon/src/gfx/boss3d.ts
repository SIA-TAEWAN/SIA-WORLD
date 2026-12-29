/**
 * 3D 모델 보스 다섯 (악몽 · 지옥의 모습과 아기 보스는 more3d.ts). 파일은 scripts/knight-glb.mjs still 로 만든다 (뼈 없는 모양 + 그림).
 * 뼈는 여기서 심는다: 정점마다 자리(모델 크기 1 기준)로 어느 조각에 얼마나 붙을지 정한다. 조각 이름이 임시 모델과 같아서 몸짓(view.ts drawBoss)을 같이 쓴다.
 */
import * as T from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { G, KEEP, RIM, mesh, skin, toon, type Bit } from './kit';
import { starHalo, sunHalo, type BossModel } from './models';
import glb0 from '../art/boss-0.glb?url';
import tex0 from '../art/boss-0.webp?url';
import glb1 from '../art/boss-1.glb?url';
import tex1 from '../art/boss-1.webp?url';
import glb2 from '../art/boss-2.glb?url';
import tex2 from '../art/boss-2.webp?url';
import glb3 from '../art/boss-3.glb?url';
import tex3 from '../art/boss-3.webp?url';
import glb4 from '../art/boss-4.glb?url';
import tex4 from '../art/boss-4.webp?url';

/** a 에서 b 로 가며 0 → 1 (a > b 도 된다) */
export const ss = (a: number, b: number, x: number): number => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
type Name = 'head' | 'armL' | 'armR' | 'legL' | 'legR' | 'wingL' | 'wingR' | 'tail';
export interface Rig { /** 게임 안 크기 · 몸 가운데(z) · 바닥(y) */ size: number; mid: number; foot: number; /** 앞(+z)을 보게 돌리는 각. 아래 자리는 모두 돌린 뒤의 것 */ yaw?: number;
  /** 어깨 아래에서 팔과 다리가 이어지지 않는 사람 모양: 이 높이 아래는 덩어리로 가른다 [높이, 팔로 보는 |x| 평균, 팔이면 이보다 높다] */ arm?: [number, number, number?];
  /** 뼈가 도는 자리 (왼쪽은 x 가 −) */ at: Partial<Record<Name, [number, number, number]>>; w(x: number, y: number, z: number, a: number): Partial<Record<Name, number>> }
/** w 의 a 는 |x|, armR · legR · wingR 로 적으면 x 의 부호에 맞는 쪽에 붙는다 */
const RIGS: Rig[] = [
  { size: 4.7, mid: 0.17, foot: 0.425, at: { head: [0, 0.06, 0.26], armR: [0.14, -0.08, 0.34], legR: [0.13, -0.1, -0.08], tail: [0, -0.03, -0.14] },
    w: (_x, y, z, a) => { const tail = y > -0.11 ? ss(-0.13, -0.26, z) : ss(-0.205, -0.23, z); return { tail, head: ss(0, 0.14, y) * ss(-0.08, 0.02, z), armR: ss(-0.1, -0.2, y) * ss(0.14, 0.2, z) * ss(0.03, 0.075, a), legR: ss(-0.1, -0.2, y) * ss(0.14, 0.08, z) * ss(0.01, 0.05, a) * (1 - tail) }; } },
  { size: 4.1, mid: 0, foot: 0.42, at: { head: [0, 0.13, 0], armR: [0.2, -0.11, 0.18] },
    w: (_x, y, z, a) => ({ head: ss(0.11, 0.17, y), armR: ss(0.105, 0.088, Math.hypot(a - 0.3, y + 0.11, z - 0.33)) }) },
  { size: 5.6, mid: 0.27, foot: 0.32, at: { head: [0, -0.02, 0.38], armR: [0.11, -0.08, 0.41], legR: [0.11, -0.1, 0.15], wingR: [0.08, 0, 0.3], tail: [0, -0.08, 0.06] },
    w: (_x, y, z, a) => { const wingR = z > 0.2 && z < 0.4 ? Math.max(ss(0.075, 0.14, a) * ss(-0.03, 0.03, y), y > -0.14 ? ss(0.17, 0.2, a) : 0) : 0; return { wingR, head: ss(-0.03, 0.12, y) * ss(0.24, 0.3, z) * (1 - wingR), tail: ss(0.06, -0.3, z), armR: ss(-0.09, -0.17, y) * ss(0.27, 0.32, z) * ss(0.04, 0.075, a) * (1 - wingR), legR: ss(-0.1, -0.18, y) * ss(0.27, 0.24, z) * ss(0.02, 0.05, a) * (1 - ss(0.07, 0, z)) }; } },
  { size: 4.1, mid: 0, foot: 0.485, arm: [0.02, 0.24], at: { head: [0, 0.19, 0], armR: [0.21, 0.15, 0], legR: [0.11, -0.1, 0] },
    w: (_x, y, _z, a) => { const k = 0.06 * ss(0.02, -0.1, y), armR = y > -0.36 ? ss(0.15 + k, 0.2 + k, a) : 0; return { armR, head: ss(0.17, 0.23, y) * ss(0.16, 0.13, a), legR: ss(-0.1, -0.18, y) * ss(0.035, 0.06, a) * (1 - armR) }; } },
  { size: 4.7, mid: 0.06, foot: 0.49, arm: [0, 0.28, -0.38], at: { head: [0, 0.13, 0.07], armR: [0.23, 0.1, 0.07] },
    w: (_x, y, _z, a) => { const edge = y - 0.02, head = ss(0.1, 0.16, y) * ss(edge + 0.02, edge - 0.02, a); return { head, armR: y > 0 ? ss(0.15, 0.21, a) * (1 - head) : 0 }; } },
];

/** 이어진 덩어리마다 정점 번호들 (같은 자리의 정점은 하나로 본다). low 를 주면 그 높이 아래만 본다 */
function shells(g: T.BufferGeometry, low = Infinity): number[][] {
  const p = g.attributes.position, ix = g.index!, at = new Map<string, number>(), up: number[] = [], id: number[] = [], top = (a: number): number => { while (up[a] !== a) a = up[a] = up[up[a]]; return a; };
  for (let i = 0; i < p.count; i++) { const k = [p.getX(i), p.getY(i), p.getZ(i)].map((v) => Math.round(v * 1e4)).join(); let n = at.get(k); if (n === undefined) { at.set(k, (n = up.length)); up.push(n); } id.push(n); }
  for (let i = 0; i < ix.count; i += 3) { const t = [0, 1, 2].map((j) => ix.getX(i + j)).filter((v) => p.getY(v) < low); for (let j = 1; j < t.length; j++) up[top(id[t[j]])] = top(id[t[0]]); }
  const out = new Map<number, number[]>(); for (let i = 0; i < p.count; i++) if (p.getY(i) < low) { const r = top(id[i]), l = out.get(r); if (l) l.push(i); else out.set(r, [i]); }
  return [...out.values()];
}
interface Body { files: [string, string]; rig: Rig }
/** 이름: 0 ~ 4 보통 보스 · 0n 악몽 · 0h 지옥 · pet0 아기 보스 (보통 말고는 more3d.ts 가 넣는다. 이 파일을 빌려 쓰는 멈춘 종에는 보통 다섯만 있다) */
export const BODIES: Record<string, Body> = Object.fromEntries([[glb0, tex0], [glb1, tex1], [glb2, tex2], [glb3, tex3], [glb4, tex4]].map((f, i) => [i, { files: f as [string, string], rig: RIGS[i] }]));
const got: Record<string, T.Group | undefined> = {}, asked: Record<string, Promise<void> | undefined> = {}, /** 못 받은 것: 다시 묻지 않고 전의 모습을 쓴다 */ bad = new Set<string>();
/** 모양과 그림을 받는다. 다 받았으면 준다 */
function body(n: string, done: () => void): T.Group | null {
  if (got[n]) return got[n]!; const { files, rig } = BODIES[n];
  asked[n] ??= Promise.all([new GLTFLoader().loadAsync(files[0]), new T.TextureLoader().loadAsync(files[1])]).then(([g, map]) => {
    map.flipY = false; map.anisotropy = 4; map.colorSpace = T.SRGBColorSpace; g.scene.userData.map = map; if (rig.yaw) g.scene.traverse((o) => { if (o instanceof T.Mesh) (o.geometry as T.BufferGeometry).rotateY(rig.yaw!); }); got[n] = g.scene;
  });
  asked[n]!.then(done, () => { asked[n] = undefined; if (n.length > 1 && !bad.has(n)) { bad.add(n); done(); } }); return null;
}
/** 다 받았으면 새 보스, 아니면 null (받는 대로 done). 못 받으면 임시 모델로 계속 한다. wild: 1 악몽 · 2 지옥의 제 모습 (없거나 못 받으면 보통 모습에 hue 로 색을 돌린다) */
export function loadBoss(region: number, done: () => void, hue = 0, wild = 0): BossModel | null {
  if (!BODIES[region]) return null; const own = region + ['', 'n', 'h'][wild], n = BODIES[own] && !bad.has(own) ? own : String(region);
  const g = body(n, done); return g && make(region, g, BODIES[n].rig, wild && n === own ? 0 : hue);
}

/** 색을 돌린다 (희귀한 색 펫). 0 이면 그대로 */
const HUE = 'uniform float uHue; vec3 turnHue(vec3 c) { float a = uHue, s = sin(a), k = cos(a); vec3 u = vec3(0.57735); return max(vec3(0.0), c * k + cross(u, c) * s + u * dot(u, c) * (1.0 - k)); }\n';
/** 제 모델을 못 받은 펫: 보스를 작게, 머리는 크게. 보스마다 [크기, 머리 배수] */
const BABY: [number, number][] = [[0.3, 1.45], [0.31, 1], [0.32, 1.5], [0.29, 1.5], [0.28, 1.45]];
/** 희귀한 색 (라디안) */
const RARE = [2.5, 0.95, 2.2, 3.4, -1.5];
export function loadPal(i: number, rare: boolean, done: () => void): BossModel | null {
  const n = 'pet' + i; if (BODIES[n] && !bad.has(n)) { const g = body(n, done); return g && make(-1, g, BODIES[n].rig, rare ? RARE[i] : 0); }
  const m = loadBoss(i, done, rare ? RARE[i] : 0); if (!m) return null; const [k, h] = BABY[i]; m.root.scale.setScalar(k); m.parts.head?.scale.setScalar(h); return m;
}

/** region −1 = 펫 (해 고리 · 보석 · 별 고리가 없다) */
function make(region: number, src: T.Group, R: Rig, hue = 0): BossModel {
  const flash = { value: 0 }, map = src.userData.map as T.Texture, mat = toon({ map, color: '#c4bebe', emissive: '#3a3a40', emissiveMap: map, side: T.DoubleSide }); // 날개막은 한 겹이다
  mat.onBeforeCompile = (s) => { s.uniforms.uFlash = flash; s.uniforms.uHue = { value: hue }; s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nuniform float uFlash;' + HUE).replace('#include <map_fragment>', '#include <map_fragment>\nif (uHue != 0.0) diffuseColor.rgb = turnHue(diffuseColor.rgb);').replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\nif (uHue != 0.0) totalEmissiveRadiance = turnHue(totalEmissiveRadiance);').replace('#include <opaque_fragment>', KEEP + RIM + 'outgoingLight = mix(outgoingLight, vec3(1.0, 0.96, 0.88), uFlash * 0.6);\n#include <opaque_fragment>'); };
  let geo!: T.BufferGeometry; src.traverse((o) => { if (o instanceof T.Mesh) geo = o.geometry as T.BufferGeometry; }); geo = geo.clone();
  const base = new T.Bone(), bones: T.Bone[] = [base], parts: Record<string, T.Object3D> = {}, idx: Record<string, number> = {}, bone = (n: string, x: number, y: number, z: number) => { const b = new T.Bone(); b.position.set(x, y, z); base.add(b); idx[n] = bones.push(b) - 1; parts[n] = b; };
  for (const [n, [x, y, z]] of Object.entries(R.at)) { bone(n, x, y, z); if (n.endsWith('R')) bone(n.slice(0, -1) + 'L', -x, y, z); }
  const p = geo.attributes.position, si = new Uint16Array(p.count * 4), sw = new Float32Array(p.count * 4);
  // 따로 떨어진 작은 덩어리(보석 · 단추 · 발톱)는 가운데 자리의 값으로 통째로 붙여 늘어나지 않게 한다
  const spot = Array.from({ length: p.count }, (_, i) => [p.getX(i), p.getY(i), p.getZ(i)]), mean = (l: number[]) => [0, 1, 2].map((k) => l.reduce((s, i) => s + p.getComponent(i, k), 0) / l.length), arm = new Map<number, number>();
  for (const l of shells(geo)) if (l.length < 260) { const c = mean(l); for (const i of l) spot[i] = c; }
  if (R.arm) { const [low, far, min = -1] = R.arm; for (const l of shells(geo, low)) { const v = l.reduce((s, i) => s + Math.abs(p.getX(i)), 0) / l.length > far && mean(l)[1] > min ? 1 : 0; for (const i of l) arm.set(i, v); } }
  for (let i = 0; i < p.count; i++) {
    const [x, y, z] = spot[i], w0 = R.w(x, y, z, Math.abs(x)); if (arm.has(i)) { w0.armR = arm.get(i)!; if (w0.armR) w0.legR = 0; }
    const ws = Object.entries(w0).filter(([, v]) => v > 0.001).sort((a, b) => b[1] - a[1]).slice(0, 3), sum = ws.reduce((s, [, v]) => s + v, 0), k = Math.max(1, sum);
    sw[i * 4] = Math.max(0, 1 - sum); ws.forEach(([n, v], j) => { si[i * 4 + j + 1] = idx[x < 0 && n.endsWith('R') ? n.slice(0, -1) + 'L' : n]; sw[i * 4 + j + 1] = v / k; });
  }
  geo.setAttribute('skinIndex', new T.BufferAttribute(si, 4)); geo.setAttribute('skinWeight', new T.BufferAttribute(sw, 4));
  const root = new T.Group(), body = new T.SkinnedMesh(geo, mat); body.add(base); body.updateMatrixWorld(true); body.bind(new T.Skeleton(bones));
  body.castShadow = true; body.scale.setScalar(R.size); body.position.set(0, R.foot * R.size, -R.mid * R.size); root.add(body);
  const lit = skin();
  if (region === 0) { const h = new T.Group(); h.position.set(0, 3, 0.1); h.add(mesh(sunHalo(), lit)); root.add(h); parts.halo = h; }
  if (region === 4) { const h = new T.Group(); h.position.set(0, 2.7, -0.75); h.add(mesh(starHalo(), lit)); root.add(h); parts.halo = h; }
  if (region === 3) { // 둘레를 도는 네 원소 보석
    const h = new T.Group(); h.position.y = 2.5; h.add(mesh(['#ff5a3a', '#4fb6ff', '#5fe08a', '#ffc23a'].map((c, i) => ({ g: G.gem(), c, p: [Math.sin(i * 1.571) * 2.5, 0, Math.cos(i * 1.571) * 2.5], s: [0.42, 0.7, 0.42], e: 0.8 }) as Bit), lit)); root.add(h); parts.gems = h;
  }
  root.traverse((o) => { o.frustumCulled = false; });
  return { root, parts, mat: { flash }, h: [4, 3.2, 3.8, 3.8, 4.2][region] ?? 1, rig: true };
}
