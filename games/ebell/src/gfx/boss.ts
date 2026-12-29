/**
 * 이 게임의 보스 모델 일곱 (src/art/boss/<이름>.glb · .webp). 파일은 던전의 scripts/knight-glb.mjs still 로 만든다 (뼈 없는 모양 + 그림).
 * 뼈는 여기서 심는다: 정점의 자리(모델 크기 1 기준)로 어느 조각에 얼마나 붙을지 정한다. 조각 이름이 던전 보스와 같아서 몸짓(view.ts drawBoss)을 같이 쓴다.
 */
import * as T from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { KEEP, RIM, toon } from '../../../edungeon/src/gfx/kit';
import type { BossModel } from '../../../edungeon/src/gfx/models';

const GLB = import.meta.glob<string>('../art/boss/*.glb', { eager: true, query: '?url', import: 'default' }), TEX = import.meta.glob<string>('../art/boss/*.webp', { eager: true, query: '?url', import: 'default' });
/** a 에서 b 로 가며 0 → 1 (a > b 도 된다) */
const ss = (a: number, b: number, x: number): number => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
type Name = 'head' | 'armL' | 'armR' | 'legL' | 'legR' | 'wingL' | 'wingR' | 'tail';
interface Rig { /** 게임 안 크기 · 바닥에서 모델 가운데까지 */ size: number; foot: number; /** 뼈가 도는 자리 (왼쪽은 x 가 −) */ at: Partial<Record<Name, [number, number, number]>>; /** 팔: 높이 low 아래에서는 이어진 덩어리째로 가른다 (덩어리의 평균 |x| 가 thr 를 넘으면 팔). 위는 w 의 armR 로 어깨를 잇는다 */ arm?: [low: number, thr: number]; w(y: number, z: number, a: number): Partial<Record<Name, number>> }
/** w 의 a 는 |x|, armR · legR · wingR 로 적으면 x 의 부호에 맞는 쪽에 붙는다 */
const RIGS: Record<string, Rig> = {
  // 종지기 골렘: 종 모양 몸통 · 양옆의 돌 팔 · 짧은 다리
  golem: { size: 4.3, foot: 0.478, at: { head: [0, 0.28, 0], armR: [0.33, 0.2, 0], legR: [0.13, -0.27, 0] }, arm: [0.12, 0.27],
    w: (y, _z, a) => { const armR = ss(0.27, 0.34, a) * ss(0.1, 0.14, y); return { armR, head: ss(0.27, 0.33, y) * ss(0.22, 0.16, a), legR: ss(-0.27, -0.33, y) * ss(0.02, 0.06, a) * (1 - armR) }; } },
  // 수로의 히드라: 가운데 목 = 머리, 양옆 목 = 팔 (공격할 때 앞으로 뻗는다)
  hydra: { size: 4.6, foot: 0.496, at: { head: [0, -0.08, 0], armR: [0.2, -0.1, 0] },
    w: (y, _z, a) => ({ head: ss(-0.1, 0.06, y) * ss(0.15, 0.09, a), armR: ss(-0.1, 0.06, y) * ss(0.1, 0.16, a) }) },
  // 폭풍 그리폰: 네 발 · 날개 · 꼬리
  griffon: { size: 5.4, foot: 0.346, at: { head: [0, 0.06, 0.26], armR: [0.1, -0.12, 0.2], legR: [0.1, -0.12, -0.16], wingR: [0.1, 0.1, 0.04], tail: [0, -0.02, -0.3] },
    w: (y, z, a) => { const wingR = ss(0.14, 0.2, a) * ss(-0.05, 0.03, y), tail = ss(-0.3, -0.42, z) * (1 - wingR); return { wingR, tail, head: ss(0.02, 0.1, y) * ss(0.2, 0.28, z) * (1 - wingR), armR: ss(-0.13, -0.2, y) * ss(0.04, 0.12, z) * ss(0.02, 0.06, a), legR: ss(-0.13, -0.2, y) * ss(0.02, -0.06, z) * ss(0.02, 0.06, a) * (1 - tail) }; } },
  // 재의 거인: 긴 다리 · 늘어뜨린 팔 · 어깨에 묻힌 머리
  giant: { size: 5.6, foot: 0.48, at: { head: [0, 0.3, 0], armR: [0.27, 0.24, 0], legR: [0.11, -0.06, 0] }, arm: [0.16, 0.26],
    w: (y, _z, a) => { const armR = ss(0.24, 0.31, a) * ss(0.14, 0.18, y) * ss(0.42, 0.34, y); return { armR, head: ss(0.29, 0.35, y) * ss(0.13, 0.08, a), legR: ss(-0.07, -0.16, y) * ss(0.015, 0.05, a) * (1 - armR) }; } },
  // 메아리: 구부정한 그림자 · 길게 벌린 팔 · 망토에 가린 다리
  echo: { size: 4.4, foot: 0.494, at: { head: [0, 0.3, 0], armR: [0.24, 0.22, 0] }, arm: [0.2, 0.25],
    w: (y, _z, a) => { const armR = ss(0.22, 0.3, a) * ss(0.36, 0.28, y); return { armR, head: ss(0.27, 0.33, y) * ss(0.14, 0.08, a) }; } },
  // 감옥의 심판관: 문짝 같은 몸 · 망치 든 팔
  judge: { size: 4.6, foot: 0.496, at: { head: [0, 0.27, 0], armR: [0.3, 0.2, 0], legR: [0.13, -0.3, 0] }, arm: [0.1, 0.3],
    w: (y, _z, a) => { const armR = ss(0.28, 0.35, a) * ss(0.08, 0.12, y); return { armR, head: ss(0.26, 0.32, y) * ss(0.24, 0.18, a), legR: ss(-0.3, -0.36, y) * ss(0.02, 0.06, a) * (1 - armR) }; } },
  // 무: 바닥까지 늘어진 옷자락 · 긴 손
  mu: { size: 5.2, foot: 0.5, at: { head: [0, 0.3, 0], armR: [0.17, 0.24, 0] }, arm: [0.14, 0.24],
    w: (y, _z, a) => ({ head: ss(0.3, 0.37, y), armR: ss(0.15, 0.22, a) * ss(0.12, 0.16, y) * ss(0.3, 0.22, y) }) },
};
export const hasBoss = (name: string): boolean => !!RIGS[name] && !!GLB[`../art/boss/${name}.glb`] && !!TEX[`../art/boss/${name}.webp`];

const got: Record<string, T.Group> = {}, asked: Record<string, Promise<void> | undefined> = {}, bad = new Set<string>();
/** 다 받았으면 새 보스, 아직이면 null. 못 받았으면 'none' (던전 모델로 대신한다) */
export function loadOwn(name: string): BossModel | null | 'none' {
  if (bad.has(name) || !hasBoss(name)) return 'none';
  if (got[name]) return make(name, got[name]);
  asked[name] ??= Promise.all([new GLTFLoader().loadAsync(GLB[`../art/boss/${name}.glb`]), new T.TextureLoader().loadAsync(TEX[`../art/boss/${name}.webp`])]).then(([g, map]) => {
    map.flipY = false; map.anisotropy = 4; map.colorSpace = T.SRGBColorSpace; g.scene.userData.map = map; got[name] = g.scene;
  }, () => { bad.add(name); });
  return null;
}

/** 쓰러진 뒤 점점이 지워진다 (uGone 0 → 1, fall.ts). 지워지는 가장자리는 잠깐 빛난다 */
const FADE = 'if (uGone > 0.0) { vec2 gq = floor(vMapUv * 96.0); float gn = fract(sin(dot(gq, vec2(127.1, 311.7))) * 43758.5453); if (gn < uGone) discard; outgoingLight += vec3(1.0, 0.86, 0.6) * smoothstep(0.16, 0.0, gn - uGone) * 0.7; }\n';
function make(name: string, src: T.Group): BossModel {
  const R = RIGS[name], flash = { value: 0 }, gone = { value: 0 }, map = src.userData.map as T.Texture, mat = toon({ map, color: '#c4bebe', emissive: '#3a3a40', emissiveMap: map, side: T.DoubleSide });
  mat.onBeforeCompile = (s) => { s.uniforms.uFlash = flash; s.uniforms.uGone = gone; s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nuniform float uFlash;\nuniform float uGone;').replace('#include <opaque_fragment>', KEEP + RIM + 'outgoingLight = mix(outgoingLight, vec3(1.0, 0.96, 0.88), uFlash * 0.6);\n' + FADE + '#include <opaque_fragment>'); };
  let geo!: T.BufferGeometry; src.traverse((o) => { if (o instanceof T.Mesh) geo = o.geometry as T.BufferGeometry; }); geo = geo.clone();
  const base = new T.Bone(), bones: T.Bone[] = [base], parts: Record<string, T.Object3D> = {}, idx: Record<string, number> = {}, bone = (n: string, x: number, y: number, z: number): void => { const b = new T.Bone(); b.position.set(x, y, z); base.add(b); idx[n] = bones.push(b) - 1; parts[n] = b; };
  for (const [n, [x, y, z]] of Object.entries(R.at)) { bone(n, x, y, z); if (n.endsWith('R')) bone(n.slice(0, -1) + 'L', -x, y, z); }
  const p = geo.attributes.position, si = new Uint16Array(p.count * 4), sw = new Float32Array(p.count * 4);
  // 어깨 아래: 같은 자리의 정점을 하나로 보고 이어진 덩어리를 찾는다. 팔은 덩어리째 팔 뼈에 붙여 늘어나지 않게 한다
  const arm = new Map<number, number>();
  if (R.arm) {
    const [low, thr] = R.arm, ix = geo.index!, at = new Map<string, number>(), up: number[] = [], id: number[] = [], top = (a: number): number => { while (up[a] !== a) a = up[a] = up[up[a]]; return a; };
    for (let i = 0; i < p.count; i++) { const k = `${Math.round(p.getX(i) * 1e4)},${Math.round(p.getY(i) * 1e4)},${Math.round(p.getZ(i) * 1e4)}`; let n = at.get(k); if (n === undefined) { at.set(k, (n = up.length)); up.push(n); } id.push(n); }
    for (let i = 0; i < ix.count; i += 3) { const t = [ix.getX(i), ix.getX(i + 1), ix.getX(i + 2)].filter((v) => p.getY(v) < low); for (let j = 1; j < t.length; j++) up[top(id[t[j]])] = top(id[t[0]]); }
    const sum = new Map<number, [number, number]>(); for (let i = 0; i < p.count; i++) if (p.getY(i) < low) { const r = top(id[i]), q = sum.get(r) ?? [0, 0]; q[0] += Math.abs(p.getX(i)); q[1]++; sum.set(r, q); }
    for (let i = 0; i < p.count; i++) if (p.getY(i) < low) { const q = sum.get(top(id[i]))!; arm.set(i, q[0] / q[1] > thr ? 1 : 0); }
  }
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), w0 = R.w(p.getY(i), p.getZ(i), Math.abs(x)); if (arm.has(i)) { w0.armR = arm.get(i)!; if (w0.armR) w0.legR = 0; }
    const ws = Object.entries(w0).filter(([, v]) => v > 0.001).sort((a, b) => b[1] - a[1]).slice(0, 3), sum = ws.reduce((s, [, v]) => s + v, 0), k = Math.max(1, sum);
    sw[i * 4] = Math.max(0, 1 - sum); ws.forEach(([n, v], j) => { si[i * 4 + j + 1] = idx[x < 0 && n.endsWith('R') ? n.slice(0, -1) + 'L' : n]; sw[i * 4 + j + 1] = v / k; });
  }
  geo.setAttribute('skinIndex', new T.BufferAttribute(si, 4)); geo.setAttribute('skinWeight', new T.BufferAttribute(sw, 4));
  const root = new T.Group(), body = new T.SkinnedMesh(geo, mat); body.add(base); body.updateMatrixWorld(true); body.bind(new T.Skeleton(bones));
  body.castShadow = true; body.scale.setScalar(R.size); body.position.set(0, R.foot * R.size, 0); root.add(body);
  root.traverse((o) => { o.frustumCulled = false; }); root.userData.gone = gone;
  return { root, parts, mat: { flash }, h: R.size * R.foot * 2, rig: true };
}

/** 이 게임만의 기사 몸 (src/art/knight/<이름>.glb · .webp, 던전의 scripts/knight-glb.mjs body 로 만든다). 동작은 던전 기사의 것을 같이 쓴다 */
const KGLB = import.meta.glob<string>('../art/knight/*.glb', { eager: true, query: '?url', import: 'default' }), KTEX = import.meta.glob<string>('../art/knight/*.webp', { eager: true, query: '?url', import: 'default' });
/**
 * 리나의 뼈대는 처음 자세가 옆(+x)을 보고 왼쪽 · 오른쪽 뼈의 이름이 서로 바뀌어 있다 → 앞(+z)을 보게 돌리고 이름을 바로잡는다.
 * 골반에서 돌린다: 맨 위에서 돌리면 동작을 옮길 때(hero3d.ts 의 pre) 한 번 더 돌아간다
 */
function facing(o: T.Object3D): void {
  o.traverse((b) => { if ((b as T.Bone).isBone) b.name = b.name.replace(/^(Left|Right)/, (w) => (w === 'Left' ? 'Right' : 'Left')); });
  const hips = o.getObjectByName('Hips')!; o.updateMatrixWorld(true);
  const up = hips.parent!.getWorldQuaternion(new T.Quaternion()), turn = up.clone().invert().multiply(new T.Quaternion().setFromAxisAngle(new T.Vector3(0, 1, 0), -Math.PI / 2)).multiply(up);
  hips.quaternion.premultiply(turn); hips.position.applyQuaternion(turn);
}
const kGot: Record<string, { scene: T.Object3D; map: T.Texture }> = {}, kAsked: Record<string, Promise<void> | undefined> = {};
export const hasKnight = (name: string): boolean => !!KGLB[`../art/knight/${name}.glb`] && !!KTEX[`../art/knight/${name}.webp`];
/** 다 받았으면 몸과 그림, 아직이면 null (받는 대로 done). 못 받았으면 'none' */
export function loadKnight(name: string, done: () => void): { scene: T.Object3D; map: T.Texture } | null | 'none' {
  if (bad.has('k:' + name) || !hasKnight(name)) return 'none';
  if (kGot[name]) return kGot[name];
  kAsked[name] ??= Promise.all([new GLTFLoader().loadAsync(KGLB[`../art/knight/${name}.glb`]), new T.TextureLoader().loadAsync(KTEX[`../art/knight/${name}.webp`])]).then(([g, map]) => {
    map.flipY = false; map.anisotropy = 4; map.colorSpace = T.SRGBColorSpace; if (name === 'rina') facing(g.scene); kGot[name] = { scene: g.scene, map };
  }, () => { bad.add('k:' + name); });
  void kAsked[name]!.then(done); return null;
}
