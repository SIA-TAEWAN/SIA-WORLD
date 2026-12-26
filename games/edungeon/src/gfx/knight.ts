/** 임시 기사(3D 모델을 받는 동안)와 무기 모양. 모두 같은 뼈대와 동작을 쓴다. 발은 gait.ts 로 디디고 두 마디 다리를 거기에 맞춘다 */
import * as T from 'three';
import type { Elem } from '../../../../supabase/functions/_shared/edungeon/data.ts';
import { footAt } from '../sim/gait.ts';
import type { World } from '../sim/world.ts';
import { G, build, mesh, skin, tris, type Bit } from './kit';

const { box } = G;
interface Look { hair: string; armor: string; dark: string; trim: string; cape: string; lite: string }
export const LOOK: Record<Elem, Look> = {
  fire: { hair: '#e8412c', armor: '#b83227', dark: '#5a1d22', trim: '#ffc247', cape: '#7c1f28', lite: '#ff9a3a' },
  water: { hair: '#3f8fe8', armor: '#2f6fc4', dark: '#1d2f63', trim: '#d6ecff', cape: '#254a9c', lite: '#6fd6ff' },
  wind: { hair: '#7fdc9a', armor: '#3b9c74', dark: '#1d4d43', trim: '#fff0b8', cape: '#2c7a63', lite: '#a8ffd0' },
  earth: { hair: '#8a5a34', armor: '#9a7440', dark: '#4a3524', trim: '#ffd77a', cape: '#6b4a2a', lite: '#ffc95e' },
  lightning: { hair: '#ffd968', armor: '#6a48b4', dark: '#2a2036', trim: '#ffc84a', cape: '#4b2f8c', lite: '#ffe24a' },
  dark: { hair: '#6a35a8', armor: '#43285f', dark: '#1d1728', trim: '#c9c4d8', cape: '#38205a', lite: '#e06cff' },
};
const HIP = 0.62, THIGH = 0.33, SHIN = 0.33;
/** 무기 모양. 손잡이가 원점, 날은 +y. 활 · 석궁은 +z 로 쏘고 마도서는 +z 쪽이 앞이다 */
export const weapon = (e: Elem, l: Look, v = 0): Bit[] => {
  const W = '#5a3a22';
  if (e === 'fire') return v ? [{ g: box, c: W, p: [0, 0.02, 0], s: [0.1, 0.42, 0.1] }, { g: G.gem(), c: l.lite, p: [0, -0.24, 0], s: 0.16, e: 0.8 }, { g: box, c: l.trim, p: [0, 0.26, 0], s: [0.58, 0.12, 0.16], e: 0.2 }, { g: box, c: '#ffd9b0', p: [0, 0.98, 0], s: [0.36, 1.36, 0.08], e: 0.3 }, { g: box, c: l.lite, p: [0, 0.94, 0], s: [0.12, 1.26, 0.11], e: 1 }, { g: G.cone(4), c: '#ffd9b0', p: [0, 1.8, 0], s: [0.36, 0.34, 0.09], e: 0.4 }, { g: G.gem(), c: '#ff4a2a', p: [0, 0.26, 0.08], s: 0.17, e: 1 }]
    : [{ g: box, c: W, p: [0, 0, 0], s: [0.09, 0.24, 0.09] }, { g: box, c: l.trim, p: [0, 0.15, 0], s: [0.36, 0.09, 0.12], e: 0.2 }, { g: box, c: '#ffe9c4', p: [0, 0.68, 0], s: [0.17, 1.0, 0.07], e: 0.35 }, { g: box, c: l.lite, p: [0, 0.66, 0], s: [0.07, 0.92, 0.09], e: 1 }, { g: G.cone(4), c: '#ffe9c4', p: [0, 1.26, 0], s: [0.17, 0.2, 0.08], e: 0.5 }];
  if (e === 'water') return v ? [{ g: G.rod(5), c: '#33507e', p: [0, 0.2, 0], s: [0.08, 1.7, 0.08] }, { g: box, c: l.trim, p: [0, 1.04, 0], s: [0.2, 0.12, 0.14], e: 0.2 }, { g: box, c: '#e6f6ff', p: [0, 1.32, 0.07], r: [0.16, 0, 0], s: [0.07, 0.56, 0.3], e: 0.35 }, { g: box, c: '#e6f6ff', p: [0, 1.68, 0.22], r: [0.5, 0, 0], s: [0.07, 0.46, 0.24], e: 0.35 }, { g: G.cone(4), c: '#e6f6ff', p: [0, 1.95, 0.4], r: [0.75, 0, 0], s: [0.07, 0.34, 0.22], e: 0.4 }, { g: box, c: l.lite, p: [0, 1.46, 0.02], r: [0.3, 0, 0], s: [0.09, 0.74, 0.07], e: 1 }, { g: G.cone(4), c: l.trim, p: [0, 1.14, -0.16], r: [-1.2, 0, 0], s: [0.07, 0.22, 0.12] }]
    : [{ g: G.rod(5), c: '#e8f2ff', p: [0, 0.32, 0], s: [0.08, 1.9, 0.08] }, { g: G.gem(), c: l.lite, p: [0, 1.4, 0], s: [0.26, 0.62, 0.12], e: 0.8 }, { g: box, c: l.trim, p: [0, 1.12, 0], s: [0.4, 0.09, 0.1] }];
  if (e === 'wind') return v ? [{ g: box, c: '#5a4a2a', p: [0, 0, 0], s: [0.09, 0.2, 0.09] }, { g: box, c: l.trim, p: [0, 0.12, 0], s: [0.24, 0.07, 0.12], e: 0.2 }, { g: box, c: '#f0fff6', p: [0, 0.3, 0], s: [0.17, 0.34, 0.06], e: 0.3 }, { g: G.cone(4), c: '#f0fff6', p: [0, 0.56, 0], s: [0.17, 0.24, 0.07], e: 0.4 }, { g: box, c: l.lite, p: [0, 0.32, 0], s: [0.06, 0.38, 0.08], e: 1 }]
    : [{ g: box, c: '#5a4a2a', p: [0, 0, 0], s: [0.08, 0.2, 0.08] }, { g: box, c: '#f0fff6', p: [0, 0.46, 0.02], s: [0.12, 0.74, 0.06], e: 0.3 }, { g: box, c: l.lite, p: [0.05, 0.46, 0], s: [0.05, 0.7, 0.08], e: 1 }];
  if (e === 'earth') return v ? [{ g: G.rod(5), c: '#6b4a2c', p: [0, 0.34, 0], s: [0.09, 1.3, 0.09] }, { g: box, c: '#8d8676', p: [0, 0.86, 0.1], s: [0.13, 0.3, 0.26] }, { g: box, c: '#cfc7b4', p: [0, 0.86, 0.3], s: [0.09, 0.52, 0.22] }, { g: box, c: '#cfc7b4', p: [0, 1.06, 0.36], r: [0.5, 0, 0], s: [0.08, 0.3, 0.2] }, { g: box, c: '#cfc7b4', p: [0, 0.66, 0.36], r: [-0.5, 0, 0], s: [0.08, 0.3, 0.2] }, { g: box, c: l.lite, p: [0, 0.86, 0.42], s: [0.05, 0.62, 0.06], e: 0.9 }, { g: G.cone(4), c: '#8d8676', p: [0, 0.86, -0.18], r: [-1.57, 0, 0], s: [0.14, 0.32, 0.12] }, { g: G.cone(4), c: l.trim, p: [0, 1.08, 0], s: [0.12, 0.24, 0.12], e: 0.2 }]
    : [{ g: G.rod(5), c: '#6b4a2c', p: [0, 0.3, 0], s: [0.1, 1.2, 0.1] }, { g: box, c: '#8d8676', p: [0, 0.98, 0], s: [0.44, 0.42, 0.74] }, { g: box, c: l.trim, p: [0, 0.98, 0], s: [0.47, 0.12, 0.78], e: 0.3 }, { g: G.gem(), c: l.lite, p: [0, 0.98, 0.4], s: [0.2, 0.26, 0.12], e: 1 }];
  if (e === 'lightning') {
    if (v) return [{ g: box, c: '#4a3270', p: [0, 0.02, 0.12], s: [0.13, 0.16, 0.86] }, { g: box, c: l.trim, p: [0, 0.11, 0.16], s: [0.06, 0.05, 0.8], e: 0.2 }, { g: box, c: W, p: [0, -0.14, -0.06], r: [0.3, 0, 0], s: [0.09, 0.24, 0.1] }, ...[-1, 1].flatMap((k) => [{ g: box, c: l.trim, p: [0.2 * k, 0.06, 0.46], r: [0, 0.35 * k, 0], s: [0.38, 0.08, 0.1], e: 0.2 }, { g: box, c: '#8a5cff', p: [0.45 * k, 0.06, 0.32], r: [0, 0.85 * k, 0], s: [0.26, 0.07, 0.08], e: 0.3 }, { g: box, c: l.lite, p: [0.27 * k, 0.09, 0.09], r: [0, -0.62 * k, 0], s: [0.62, 0.025, 0.025], e: 1 }] as Bit[]), { g: G.gem(), c: l.lite, p: [0, 0.13, 0.62], s: [0.12, 0.1, 0.3], e: 1 }];
    const arc = Array.from({ length: 9 }, (_, i) => { const q = ((i - 4) / 4) * 1.12; return { g: box, c: Math.abs(i - 4) < 1 ? W : i % 2 ? l.trim : '#7a52c8', p: [0, Math.sin(q) * 0.72, Math.cos(q) * 0.72 - 0.66], r: [-q, 0, 0], s: [0.08, 0.23, 0.1 - Math.abs(i - 4) * 0.008], e: 0.15 } as Bit; });
    return [...arc, { g: box, c: l.lite, p: [0, 0, -0.35], s: [0.022, 1.28, 0.022], e: 1 }, ...[-1, 1].map((k) => ({ g: G.cone(4), c: l.lite, p: [0, 0.72 * k, -0.32], r: [k > 0 ? -0.5 : 0.5 + Math.PI, 0, 0], s: [0.1, 0.22, 0.12], e: 0.8 }) as Bit), { g: G.gem(), c: l.lite, p: [0, 0, 0.12], s: 0.14, e: 1 }];
  }
  return v ? [{ g: box, c: '#3a2158', p: [0, 0, 0], s: [0.5, 0.08, 0.62] }, { g: box, c: '#fff0dc', p: [-0.12, 0.07, 0], r: [0, 0, -0.16], s: [0.24, 0.07, 0.54], e: 0.1 }, { g: box, c: '#fff0dc', p: [0.12, 0.07, 0], r: [0, 0, 0.16], s: [0.24, 0.07, 0.54], e: 0.1 }, ...[-1, 1].flatMap((k) => [{ g: box, c: l.trim, p: [0.24 * k, 0.01, 0.29], s: [0.09, 0.1, 0.09], e: 0.2 }, { g: box, c: l.trim, p: [0.24 * k, 0.01, -0.29], s: [0.09, 0.1, 0.09], e: 0.2 }] as Bit[]), { g: G.gem(), c: l.lite, p: [0, 0.4, 0], s: [0.17, 0.24, 0.17], e: 1 }]
    : [{ g: G.rod(6), c: '#4a2f6a', p: [0, 0.2, 0], s: [0.09, 1.7, 0.09] }, { g: box, c: l.trim, p: [0, 0.98, 0], s: [0.17, 0.12, 0.17], e: 0.15 }, ...Array.from({ length: 6 }, (_, i) => { const q = -2.2 + i * 0.86; return { g: box, c: l.trim, p: [Math.cos(q) * 0.27, 1.3 + Math.sin(q) * 0.27, 0], r: [0, 0, q], s: [0.09 - Math.abs(i - 2.5) * 0.012, 0.26, 0.09], e: 0.15 } as Bit; }), { g: G.ball(1), c: l.lite, p: [0.03, 1.32, 0], s: 0.25, e: 1 }, { g: G.cone(4), c: l.trim, p: [0, -0.68, 0], r: [Math.PI, 0, 0], s: [0.12, 0.18, 0.12] }];
};
export class Knight {
  readonly root = new T.Group(); readonly mat = skin(); private body = new T.Group(); private torso = new T.Group(); private head = new T.Group(); private cape: T.Mesh;
  private arm: [T.Group, T.Group] = [new T.Group(), new T.Group()]; private leg: { th: T.Mesh; sh: T.Mesh; ft: T.Mesh }[] = [];
  private amp = 0; private t = 0; private fall = 0; readonly triangles: number;
  constructor(readonly elem: Elem, kind = 0) {
    const l = LOOK[elem], m = this.mat, add = (p: T.Object3D, b: Bit[]) => { const o = mesh(b, m); o.castShadow = true; o.frustumCulled = false; p.add(o); return o; };
    add(this.torso, [
      { g: box, c: l.armor, p: [0, 0.27, 0], s: [0.5, 0.44, 0.34] }, { g: box, c: l.trim, p: [0, 0.3, 0.18], s: [0.12, 0.34, 0.04], e: 0.15 }, { g: box, c: l.dark, p: [0, 0.04, 0], s: [0.46, 0.14, 0.34] }, { g: box, c: l.trim, p: [0, 0.08, 0.17], s: [0.14, 0.12, 0.05], e: 0.2 },
      ...[-1, 1].flatMap((k) => [{ g: G.ball(1), c: l.armor, p: [0.33 * k, 0.45, 0], s: [0.32, 0.26, 0.34] }, { g: box, c: l.trim, p: [0.36 * k, 0.4, 0], s: [0.26, 0.05, 0.32], e: 0.15 }] as Bit[]), { g: box, c: l.dark, p: [0, -0.1, 0], s: [0.5, 0.18, 0.38] },
    ]);
    add(this.head, [
      { g: box, c: '#ffd9b5', p: [0, 0.22, 0.02], s: [0.44, 0.4, 0.42] }, { g: box, c: l.hair, p: [0, 0.42, -0.02], s: [0.54, 0.2, 0.52] }, { g: box, c: l.hair, p: [0, 0.2, -0.22], s: [0.54, 0.44, 0.14] }, { g: box, c: l.hair, p: [0, 0.36, 0.22], s: [0.44, 0.1, 0.08] },
      ...[-1, 1].flatMap((k) => [{ g: box, c: l.hair, p: [0.25 * k, 0.24, 0.04], s: [0.07, 0.34, 0.34] }, { g: box, c: '#2a1a22', p: [0.11 * k, 0.21, 0.235], s: [0.08, 0.12, 0.03] }] as Bit[]),
      ...([[0, 0.6, 0.02, 0], [0.16, 0.55, -0.06, -0.5], [-0.16, 0.55, -0.06, 0.5], [0, 0.52, -0.22, 0]] as [number, number, number, number][]).map(([x, y, z, r]) => ({ g: G.cone(4), c: l.hair, p: [x, y, z], r: [-0.3, 0, r], s: [0.22, 0.3, 0.22] }) as Bit),
      { g: box, c: l.trim, p: [0, 0.34, 0.25], s: [0.3, 0.05, 0.04], e: 0.3 },
    ]);
    this.head.position.y = 0.52; this.torso.add(this.head);
    this.cape = add(this.torso, [{ g: box, c: l.cape, p: [0, -0.34, 0], s: [0.48, 0.72, 0.05] }, { g: box, c: l.trim, p: [0, -0.68, 0], s: [0.5, 0.06, 0.06] }]); this.cape.position.set(0, 0.46, -0.2);
    const armBits = (k: number): Bit[] => [{ g: box, c: l.dark, p: [0, -0.16, 0], s: [0.15, 0.3, 0.15] }, { g: box, c: l.armor, p: [0, -0.36, 0], s: [0.18, 0.18, 0.18] }, { g: box, c: '#ffd9b5', p: [0, -0.49, 0], s: [0.13, 0.1, 0.13 + 0 * k] }];
    [-1, 1].forEach((k, i) => { const a = this.arm[i]; add(a, armBits(k)); a.position.set(0.35 * k, 0.42, 0); this.torso.add(a); });
    // 무기는 오른손(화면에서 +x 가 기사의 왼쪽이므로 -x 팔). 바람은 두 손에
    const hold = (i: number) => { const w = add(this.arm[i], weapon(elem, l, kind % 2)); w.position.y = -0.48; w.rotation.x = 1.35; };
    hold(0); if (elem === 'wind') hold(1);
    this.body.add(this.torso); this.root.add(this.body);
    for (let i = 0; i < 2; i++) this.leg.push({ th: add(this.root, [{ g: box, c: l.dark, s: [0.17, 1, 0.18] }]), sh: add(this.root, [{ g: box, c: l.armor, s: [0.16, 1, 0.17] }]), ft: add(this.root, [{ g: box, c: l.dark, p: [0, 0.07, 0.05], s: [0.19, 0.14, 0.32] }]) });
    this.root.scale.setScalar(1.18);
    let n = 0; this.root.traverse((o) => { if (o instanceof T.Mesh && o.material === m) n += tris(o.geometry); }); this.triangles = n;
  }
  private stick(m: T.Mesh, a: T.Vector3, b: T.Vector3): void {
    m.position.copy(a).add(b).multiplyScalar(0.5); V1.copy(a).sub(b); const l = V1.length() || 0.001; m.scale.y = l; m.quaternion.setFromUnitVectors(UP, V1.divideScalar(l));
  }
  /** 전투 값 → 자세 */
  pose(w: World, dt: number): void {
    const h = w.hero, k = 1 / 1.18; this.t += dt;
    this.root.position.set(h.x, 0, h.z); this.root.rotation.y = h.dir;
    this.amp += ((h.moving && !h.dash ? 1 : 0) - this.amp) * (1 - Math.exp(-dt / 0.05));
    this.mat.flash.value = h.hurtT > 0.1 ? 0.7 : 0;
    this.fall += ((h.dead ? 1 : 0) - this.fall) * (1 - Math.exp(-dt / 0.14));
    // 움직이는 방향을 몸 기준으로: 공격하느라 옆 · 뒤로 걸어도 발은 가는 방향으로 디딘다
    const sp = Math.hypot(h.vx, h.vz), mv = sp > 0.2 ? Math.atan2(h.vx, h.vz) - h.dir : 0, sx = Math.sin(mv), cz = Math.cos(mv);
    const bob = Math.abs(Math.sin((h.walk / 2.1) * Math.PI * 2)) * 0.06 * this.amp, breath = Math.sin(this.t * 2.6) * 0.012 * (1 - this.amp);
    const dash = h.dash ? 1 : 0, hip = HIP + bob - 0.04 * this.amp - dash * 0.12;
    for (let i = 0; i < 2; i++) {
      const s = i ? 1 : -1, f = footAt(h.walk * k, i as 0 | 1, 2.1 * k), a = this.amp;
      let fx = 0.13 * s + f.along * sx * a, fz = f.along * cz * a + (1 - a) * (h.atkT > 0 ? 0.2 * -s : 0.04 * -s), fy = f.lift * a;
      if (dash) { fx = 0.12 * s; fz = i ? 0.42 : -0.5; fy = i ? 0.02 : 0.2; }
      A.set(0.12 * s, hip, 0); B.set(fx, fy + 0.1, fz);
      // 두 마디 다리: 무릎은 늘 앞으로 굽는다
      const d = Math.min(THIGH + SHIN - 0.005, A.distanceTo(B)), up = Math.sqrt(Math.max(0, THIGH * THIGH - (d / 2) ** 2));
      V2.copy(B).sub(A).normalize(); C.set(0, 0, 1).addScaledVector(V2, -V2.z).normalize(); C.multiplyScalar(up).addScaledVector(V2, d / 2).add(A);
      const g = this.leg[i]; this.stick(g.th, A, C); this.stick(g.sh, C, B); g.ft.position.set(fx, fy, fz); g.ft.rotation.x = f.down || dash ? 0 : 0.5 * a * (fz < 0 ? 1 : -0.4);
    }
    this.body.position.y = hip + 0.06 + breath;
    // 윗몸 · 팔
    const run = Math.sin((h.walk / 2.1) * Math.PI * 2) * this.amp, T0 = this.torso, [R, L] = this.arm;
    let tx = 0.16 * this.amp * cz, ty = run * 0.12, rx = 0.25 - run * 0.7, ry = 0, rz = -0.12, lx = -0.1 + run * 0.7, ly = 0, lz = 0.16, hy = 0;
    if (h.atkT > 0) {
      const p = h.atkLen - h.atkT, e = Math.min(1, p / 0.15), q = e * e * (3 - 2 * e), back = Math.max(0, 1 - Math.max(0, p - 0.17) / 0.14);
      if (h.combo === 3) { rx = -3.0 + 2.5 * q; ry = 0; tx = -0.2 + 0.65 * q; hy = 0; lx = this.elem === 'wind' ? rx : -2.6 + 2.2 * q; lz = -0.3; }
      else { const s = h.combo === 1 ? 1 : -1; ty = s * (-0.75 + 1.5 * q); rx = -1.45; ry = s * (-1.15 + 2.3 * q); rz = 0; lx = this.elem === 'wind' ? -1.45 : -0.5; ly = this.elem === 'wind' ? -s * (-1.0 + 2.0 * q) : 0; tx = 0.18; }
      rx = 0.25 + (rx - 0.25) * back; ry *= back; ty *= back; tx *= back; ly *= back; lx = lx * back - 0.1 * (1 - back);
    } else if (dash) { tx = 0.75; rx = 0.9; lx = 0.7; rz = -0.5; lz = 0.5; }
    else if (h.cast > 0) { const p = 1 - h.cast / 0.28; rx = -2.9 + p * 0.5; lx = -2.7 + p * 0.5; rz = 0.35; lz = -0.35; tx = -0.18 + p * 0.3; }
    T0.rotation.set(tx, ty, 0); R.rotation.set(rx, ry, rz); L.rotation.set(lx, ly, lz); this.head.rotation.set(-tx * 0.6, -ty * 0.7 + hy, 0);
    this.cape.rotation.x = 0.12 + this.amp * 0.6 + dash * 0.5 + Math.sin(this.t * 7) * 0.05 * (0.3 + this.amp);
    this.root.rotation.z = 0; this.root.rotation.order = 'YXZ'; this.root.rotation.x = -this.fall * 1.45; this.root.position.y = this.fall * 0.18;
  }
  dispose(): void { this.root.traverse((o) => { if (o instanceof T.Mesh) o.geometry.dispose(); }); this.mat.dispose(); }
}
const A = new T.Vector3(), B = new T.Vector3(), C = new T.Vector3(), V1 = new T.Vector3(), V2 = new T.Vector3(), UP = new T.Vector3(0, 1, 0);
void build;
