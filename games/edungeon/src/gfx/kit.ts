/** 3D 부품: 부드러운 명암 재질 · 색 칠한 조각을 한 덩어리로 묶기. 모델은 모두 코드로 만든 임시 모델이다 */
import * as T from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/** 명암: 어두운 쪽에서 밝은 쪽으로 부드럽게 넘어간다. 테두리 선 없이 음영과 가장자리 빛(RIM)으로 덩어리를 가른다 */
const RAMP = 64, rampPx = new Uint8Array(RAMP * 4);
for (let i = 0; i < RAMP; i++) { const x = i / (RAMP - 1), st = (a: number) => { const t = Math.min(1, Math.max(0, (x - a) / 0.34 + 0.5)); return t * t * (3 - 2 * t); }, v = Math.round(255 * (0.3 + 0.36 * st(0.32) + 0.34 * st(0.72))); rampPx.set([v, v, v, 255], i * 4); }
const ramp = new T.DataTexture(rampPx, RAMP, 1); ramp.minFilter = ramp.magFilter = T.LinearFilter; ramp.needsUpdate = true;
export const toon = (o: T.MeshToonMaterialParameters = {}): T.MeshToonMaterial => new T.MeshToonMaterial({ gradientMap: ramp, ...o });
/** 가운데가 밝고 가장자리로 사라지는 동그란 빛: 불티 · 등불 · 발밑 그림자가 같이 쓴다 */
export const softTex = ((): T.DataTexture => { const N = 64, d = new Uint8Array(N * N * 4); for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) { const r = Math.min(1, Math.hypot(x - 31.5, y - 31.5) / 31.5), v = Math.pow(1 - r, 1.7); d.set([255, 255, 255, Math.round(255 * v)], (y * N + x) * 4); } const t = new T.DataTexture(d, N, N); t.minFilter = t.magFilter = T.LinearFilter; t.needsUpdate = true; return t; })();
/** 빛나는 것 (더하기 섞기). 앞뒤를 한 번에 그린다: 두 번에 나눠 그리면 장면마다 재질을 두 번씩 다시 고른다 */
export const glow = (o: T.MeshBasicMaterialParameters = {}): T.MeshBasicMaterial => new T.MeshBasicMaterial({ transparent: true, depthWrite: false, blending: T.AdditiveBlending, side: T.DoubleSide, forceSinglePass: true, ...o });

/** 조각: 모양 · 색 · 자리 · 돌림 · 크기 · [다리 앞뒤(−1 · 1), 도는 높이] */
export interface Bit { g: T.BufferGeometry; c: number | string; p?: [number, number, number]; r?: [number, number, number]; s?: [number, number, number] | number; limb?: [number, number]; /** 스스로 빛나는 정도 */ e?: number }
const cache = new Map<string, T.BufferGeometry>();
const memo = (k: string, f: () => T.BufferGeometry): T.BufferGeometry => { let g = cache.get(k); if (!g) cache.set(k, (g = f())); return g; };
/** 모서리를 둥글린 상자가 기본 조각이다. 바위만 일부러 각지게 둔다 */
const box: T.BufferGeometry = new RoundedBoxGeometry(1, 1, 1, 2, 0.2);
/** 작은 조각은 면을 줄인다 (눈에는 같아 보인다) */
const LITE = new Map<T.BufferGeometry, T.BufferGeometry>([[box, new RoundedBoxGeometry(1, 1, 1, 1, 0.2)]]);
const small = (g: T.BufferGeometry, f: () => T.BufferGeometry): T.BufferGeometry => { LITE.set(g, f()); return g; };
export const G = {
  box,
  ball: (d = 1) => memo('b' + d, () => small(new T.IcosahedronGeometry(0.5, d + 2), () => new T.IcosahedronGeometry(0.5, 1))),
  rock: () => memo('k', () => { const g = new T.IcosahedronGeometry(0.5, 1).toNonIndexed(), p = g.attributes.position; for (let i = 0; i < p.count; i++) { const x = p.getX(i), y = p.getY(i), z = p.getZ(i), k = 1 + 0.13 * Math.sin(x * 17 + y * 9) + 0.1 * Math.sin(z * 15 - y * 11); p.setXYZ(i, x * k, y * k, z * k); } g.computeVertexNormals(); return g; }),
  cone: (n = 6) => memo('c' + n, () => small(new T.ConeGeometry(0.5, 1, n === 3 ? 3 : 14), () => new T.ConeGeometry(0.5, 1, n === 3 ? 3 : 7))),
  rod: (n = 6, top = 1) => memo(`r${n}_${top}`, () => new T.CylinderGeometry(0.5 * top, 0.5, 1, Math.max(14, n))),
  gem: () => memo('g', () => new T.OctahedronGeometry(0.5)),
  half: () => memo('h', () => new T.SphereGeometry(0.5, 24, 10, 0, Math.PI * 2, 0, Math.PI / 2)),
  /** 불꽃 · 물방울: 아래가 둥글고 위가 뾰족하다 */
  drop: () => memo('d', () => new T.LatheGeometry([[0, -0.5], [0.24, -0.43], [0.42, -0.26], [0.47, -0.08], [0.38, 0.12], [0.2, 0.32], [0.07, 0.45], [0, 0.55]].map(([x, y]) => new T.Vector2(x, y)), 14)),
  ring: (t = 0.12) => memo('t' + t, () => new T.TorusGeometry(0.5, t, 8, 30)),
};
/** 여러 조각을 정점 색이 있는 한 모양으로 */
export function build(bits: Bit[]): T.BufferGeometry {
  const out = bits.map((b) => {
    const big = typeof b.s === 'number' ? b.s : b.s ? Math.max(...b.s) : 1, src = (big < 0.4 && LITE.get(b.g)) || (big > 1.25 && b.g === G.ball(1) ? G.ball(2) : b.g), g = (src.index ? src.toNonIndexed() : src.clone()) as T.BufferGeometry, m = new T.Matrix4();
    for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'normal') g.deleteAttribute(k);
    const s = typeof b.s === 'number' ? [b.s, b.s, b.s] : (b.s ?? [1, 1, 1]);
    m.compose(new T.Vector3(...(b.p ?? [0, 0, 0])), new T.Quaternion().setFromEuler(new T.Euler(...(b.r ?? [0, 0, 0]))), new T.Vector3(...(s as [number, number, number])));
    g.applyMatrix4(m);
    const n = g.attributes.position.count, c = new T.Color(b.c), col = new Float32Array(n * 3), lim = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) { col.set([c.r, c.g, c.b], i * 3); lim.set([b.limb?.[0] ?? 0, b.limb?.[1] ?? 0, b.e ?? 0], i * 3); }
    g.setAttribute('color', new T.BufferAttribute(col, 3)); g.setAttribute('limb', new T.BufferAttribute(lim, 3));
    return g;
  });
  return mergeGeometries(out)!;
}
export const mesh = (bits: Bit[], mat: T.Material = shared): T.Mesh => new T.Mesh(build(bits), mat);
export const tris = (g: T.BufferGeometry): number => g.attributes.position.count / 3;

/** 등불 빛이 주황 · 초록이라 하늘색 머리가 회색으로 보인다: 밝기만 받고 빛의 색은 조금만 받는다 */
export const KEEP = 'float kL = dot(outgoingLight, vec3(0.3, 0.59, 0.11)) / max(dot(diffuseColor.rgb, vec3(0.3, 0.59, 0.11)), 0.03); outgoingLight = mix(outgoingLight, diffuseColor.rgb * kL, 0.75);\n';
/** 가장자리 빛 */
export const RIM = 'outgoingLight += (diffuseColor.rgb * 0.8 + 0.08) * pow(1.0 - clamp(normal.z, 0.0, 1.0), 2.5) * 0.75; ';
/** 정점 색 + 스스로 빛나는 조각(limb.z) + 하얗게 번쩍임(flash) */
export function skin(): T.MeshToonMaterial & { flash: { value: number } } {
  const m = toon({ vertexColors: true }) as T.MeshToonMaterial & { flash: { value: number } };
  m.flash = { value: 0 };
  m.onBeforeCompile = (s) => {
    s.uniforms.uFlash = m.flash;
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec3 limb; varying float vGlow;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvGlow = limb.z;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nuniform float uFlash; varying float vGlow;')
      .replace('#include <opaque_fragment>', RIM + 'outgoingLight = mix(outgoingLight, diffuseColor.rgb * 1.25, vGlow); outgoingLight = mix(outgoingLight, vec3(1.0, 0.96, 0.88), uFlash * 0.6);\n#include <opaque_fragment>');
  };
  return m;
}
export const shared = skin();

/**
 * 같은 몬스터를 한 번에 그리는 묶음: 걸음(다리 정점을 셰이더에서 돌린다) · 번쩍임 · 색 바꾸기가 마리마다 다르다.
 * anim = [걸음 위상, 걸음 크기, 번쩍임, 흔들림 위상]. 3D 모델(map)은 limb.z 가 빛 대신 흔들리는 정도다 (꼬리 · 불꽃 · 촉수)
 */
const WALK = `if (limb.x != 0.0) { float a = sin(anim.x + (limb.x > 0.0 ? 0.0 : 3.14159)) * anim.y * abs(limb.x); float y = transformed.y - limb.y; float cs = cos(a), sn = sin(a); transformed.y = limb.y + y * cs + max(0.0, cos(anim.x + (limb.x > 0.0 ? 0.0 : 3.14159))) * anim.y * 0.12; transformed.z += y * sn; }`;
const SWAY = 'transformed.x += sin(anim.w + position.y * 3.0) * limb.z; transformed.z += cos(anim.w * 0.8 + position.y * 3.0) * limb.z * 0.5;';
export class Herd {
  readonly mesh: T.InstancedMesh; private anim: T.InstancedBufferAttribute; private n = 0; /** 제 모델이 올 때까지 대신 서 있다 */ wait = false;
  constructor(geo: T.BufferGeometry, max: number, readonly map: T.Texture | null = null) {
    const g = geo.clone(); this.anim = new T.InstancedBufferAttribute(new Float32Array(max * 4), 4); this.anim.setUsage(T.DynamicDrawUsage); g.setAttribute('anim', this.anim);
    const m = map ? toon({ map, color: '#c4bebe', emissive: '#3a3a40', emissiveMap: map, side: T.DoubleSide }) : toon({ vertexColors: true });
    m.customProgramCacheKey = () => (map ? 'herd3d' : 'herd');
    m.onBeforeCompile = (s) => {
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec3 limb; attribute vec4 anim; varying float vGlow; varying float vFl;')
        .replace('#include <begin_vertex>', `#include <begin_vertex>\nvGlow = ${map ? '0.0' : 'limb.z'}; vFl = anim.z;\n` + WALK + (map ? SWAY : ''));
      s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vGlow; varying float vFl;')
        .replace('#include <opaque_fragment>', (map ? KEEP : '') + RIM + 'outgoingLight = mix(outgoingLight, diffuseColor.rgb * 1.25, vGlow); outgoingLight = mix(outgoingLight, vec3(1.0, 0.96, 0.88), vFl * 0.6);\n#include <opaque_fragment>');
    };
    this.mesh = new T.InstancedMesh(g, m, max); this.mesh.frustumCulled = false; this.mesh.instanceMatrix.setUsage(T.DynamicDrawUsage); this.mesh.count = 0;
    this.mesh.setColorAt(0, new T.Color(1, 1, 1)); this.mesh.castShadow = true;
  }
  begin(): void { this.n = 0; }
  add(m: T.Matrix4, tint: T.Color, walk: number, amp: number, flash: number, sway = 0): void {
    if (this.n >= this.mesh.instanceMatrix.count) return;
    this.mesh.setMatrixAt(this.n, m); this.mesh.setColorAt(this.n, tint); this.anim.setXYZW(this.n, walk, amp, flash, sway); this.n++;
  }
  end(): void { this.mesh.count = this.n; this.mesh.instanceMatrix.needsUpdate = true; this.anim.needsUpdate = true; if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true; }
  dispose(): void { this.mesh.geometry.dispose(); (this.mesh.material as T.Material).dispose(); this.mesh.dispose(); }
}
