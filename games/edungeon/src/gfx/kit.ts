/** 3D 부품: 3단계로 끊은 명암 재질 · 색 칠한 조각을 한 덩어리로 묶기. 모델은 모두 코드로 만든 임시 모델이다 */
import * as T from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

const ramp = new T.DataTexture(new Uint8Array([95, 95, 95, 255, 175, 175, 175, 255, 255, 255, 255, 255]), 3, 1);
ramp.minFilter = ramp.magFilter = T.NearestFilter; ramp.needsUpdate = true;
export const toon = (o: T.MeshToonMaterialParameters = {}): T.MeshToonMaterial => new T.MeshToonMaterial({ gradientMap: ramp, ...o });
export const glow = (o: T.MeshBasicMaterialParameters = {}): T.MeshBasicMaterial => new T.MeshBasicMaterial({ transparent: true, depthWrite: false, blending: T.AdditiveBlending, side: T.DoubleSide, ...o });

/** 조각: 모양 · 색 · 자리 · 돌림 · 크기 · [다리 앞뒤(−1 · 1), 도는 높이] */
export interface Bit { g: T.BufferGeometry; c: number | string; p?: [number, number, number]; r?: [number, number, number]; s?: [number, number, number] | number; limb?: [number, number]; /** 스스로 빛나는 정도 */ e?: number }
const box = new T.BoxGeometry(1, 1, 1);
const cache = new Map<string, T.BufferGeometry>();
const memo = (k: string, f: () => T.BufferGeometry): T.BufferGeometry => { let g = cache.get(k); if (!g) cache.set(k, (g = f())); return g; };
export const G = {
  box,
  ball: (d = 1) => memo('b' + d, () => new T.IcosahedronGeometry(0.5, d)),
  cone: (n = 6) => memo('c' + n, () => new T.ConeGeometry(0.5, 1, n)),
  rod: (n = 6, top = 1) => memo(`r${n}_${top}`, () => new T.CylinderGeometry(0.5 * top, 0.5, 1, n)),
  gem: () => memo('g', () => new T.OctahedronGeometry(0.5)),
  half: () => memo('h', () => new T.SphereGeometry(0.5, 8, 4, 0, Math.PI * 2, 0, Math.PI / 2)),
  ring: (t = 0.12) => memo('t' + t, () => new T.TorusGeometry(0.5, t, 4, 10)),
};
/** 여러 조각을 정점 색이 있는 한 모양으로 */
export function build(bits: Bit[]): T.BufferGeometry {
  const out = bits.map((b) => {
    const g = (b.g.index ? b.g.toNonIndexed() : b.g.clone()) as T.BufferGeometry, m = new T.Matrix4();
    for (const k of Object.keys(g.attributes)) if (k !== 'position') g.deleteAttribute(k);
    const s = typeof b.s === 'number' ? [b.s, b.s, b.s] : (b.s ?? [1, 1, 1]);
    m.compose(new T.Vector3(...(b.p ?? [0, 0, 0])), new T.Quaternion().setFromEuler(new T.Euler(...(b.r ?? [0, 0, 0]))), new T.Vector3(...(s as [number, number, number])));
    g.applyMatrix4(m); g.computeVertexNormals(); // 각진 면 (도트로 줄여도 덩어리가 또렷하다)
    const n = g.attributes.position.count, c = new T.Color(b.c), col = new Float32Array(n * 3), lim = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) { col.set([c.r, c.g, c.b], i * 3); lim.set([b.limb?.[0] ?? 0, b.limb?.[1] ?? 0, b.e ?? 0], i * 3); }
    g.setAttribute('color', new T.BufferAttribute(col, 3)); g.setAttribute('limb', new T.BufferAttribute(lim, 3));
    return g;
  });
  return mergeGeometries(out)!;
}
export const mesh = (bits: Bit[], mat: T.Material = shared): T.Mesh => new T.Mesh(build(bits), mat);
export const tris = (g: T.BufferGeometry): number => g.attributes.position.count / 3;

/** 정점 색 + 스스로 빛나는 조각(limb.z) + 하얗게 번쩍임(flash) */
export function skin(): T.MeshToonMaterial & { flash: { value: number } } {
  const m = toon({ vertexColors: true }) as T.MeshToonMaterial & { flash: { value: number } };
  m.flash = { value: 0 };
  m.onBeforeCompile = (s) => {
    s.uniforms.uFlash = m.flash;
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec3 limb; varying float vGlow;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvGlow = limb.z;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nuniform float uFlash; varying float vGlow;')
      .replace('#include <opaque_fragment>', 'outgoingLight = mix(outgoingLight, diffuseColor.rgb * 1.25, vGlow); outgoingLight = mix(outgoingLight, vec3(1.0), uFlash);\n#include <opaque_fragment>');
  };
  return m;
}
export const shared = skin();

/**
 * 같은 몬스터를 한 번에 그리는 묶음: 걸음(다리 정점을 셰이더에서 돌린다) · 번쩍임 · 색 바꾸기가 마리마다 다르다.
 * anim = [걸음 위상, 걸음 크기, 번쩍임, 0]
 */
export class Herd {
  readonly mesh: T.InstancedMesh; private anim: T.InstancedBufferAttribute; private n = 0;
  constructor(geo: T.BufferGeometry, max: number) {
    const g = geo.clone(); this.anim = new T.InstancedBufferAttribute(new Float32Array(max * 4), 4); this.anim.setUsage(T.DynamicDrawUsage); g.setAttribute('anim', this.anim);
    const m = toon({ vertexColors: true });
    m.onBeforeCompile = (s) => {
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec3 limb; attribute vec4 anim; varying float vGlow; varying float vFl;')
        .replace('#include <begin_vertex>', `#include <begin_vertex>
vGlow = limb.z; vFl = anim.z;
if (limb.x != 0.0) { float a = sin(anim.x + (limb.x > 0.0 ? 0.0 : 3.14159)) * anim.y * abs(limb.x); float y = transformed.y - limb.y; float cs = cos(a), sn = sin(a); transformed.y = limb.y + y * cs + max(0.0, cos(anim.x + (limb.x > 0.0 ? 0.0 : 3.14159))) * anim.y * 0.12; transformed.z += y * sn; }`);
      s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vGlow; varying float vFl;')
        .replace('#include <opaque_fragment>', 'outgoingLight = mix(outgoingLight, diffuseColor.rgb * 1.25, vGlow); outgoingLight = mix(outgoingLight, vec3(1.0), vFl);\n#include <opaque_fragment>');
    };
    this.mesh = new T.InstancedMesh(g, m, max); this.mesh.frustumCulled = false; this.mesh.instanceMatrix.setUsage(T.DynamicDrawUsage); this.mesh.count = 0;
    this.mesh.setColorAt(0, new T.Color(1, 1, 1));
  }
  begin(): void { this.n = 0; }
  add(m: T.Matrix4, tint: T.Color, walk: number, amp: number, flash: number): void {
    if (this.n >= this.mesh.instanceMatrix.count) return;
    this.mesh.setMatrixAt(this.n, m); this.mesh.setColorAt(this.n, tint); this.anim.setXYZW(this.n, walk, amp, flash, 0); this.n++;
  }
  end(): void { this.mesh.count = this.n; this.mesh.instanceMatrix.needsUpdate = true; this.anim.needsUpdate = true; if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true; }
  dispose(): void { this.mesh.geometry.dispose(); (this.mesh.material as T.Material).dispose(); this.mesh.dispose(); }
}
