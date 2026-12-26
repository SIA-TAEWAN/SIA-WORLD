/** 원소 기사: 넷이 같은 뼈대와 동작을 쓴다. 발은 gait.ts 로 디디고 두 마디 다리를 거기에 맞춘다 */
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
};
const HIP = 0.62, THIGH = 0.33, SHIN = 0.33;
export const weapon = (e: Elem, l: Look): Bit[] => {
  if (e === 'fire') return [{ g: box, c: '#5a3a22', p: [0, 0, 0], s: [0.09, 0.24, 0.09] }, { g: box, c: l.trim, p: [0, 0.15, 0], s: [0.36, 0.09, 0.12], e: 0.2 }, { g: box, c: '#ffe9c4', p: [0, 0.68, 0], s: [0.17, 1.0, 0.07], e: 0.35 }, { g: box, c: l.lite, p: [0, 0.66, 0], s: [0.07, 0.92, 0.09], e: 1 }, { g: G.cone(4), c: '#ffe9c4', p: [0, 1.26, 0], s: [0.17, 0.2, 0.08], e: 0.5 }];
  if (e === 'water') return [{ g: G.rod(5), c: '#e8f2ff', p: [0, 0.32, 0], s: [0.08, 1.9, 0.08] }, { g: G.gem(), c: l.lite, p: [0, 1.4, 0], s: [0.26, 0.62, 0.12], e: 0.8 }, { g: box, c: l.trim, p: [0, 1.12, 0], s: [0.4, 0.09, 0.1] }];
  if (e === 'wind') return [{ g: box, c: '#5a4a2a', p: [0, 0, 0], s: [0.08, 0.2, 0.08] }, { g: box, c: '#f0fff6', p: [0, 0.46, 0.02], s: [0.12, 0.74, 0.06], e: 0.3 }, { g: box, c: l.lite, p: [0.05, 0.46, 0], s: [0.05, 0.7, 0.08], e: 1 }];
  return [{ g: G.rod(5), c: '#6b4a2c', p: [0, 0.3, 0], s: [0.1, 1.2, 0.1] }, { g: box, c: '#8d8676', p: [0, 0.98, 0], s: [0.44, 0.42, 0.74] }, { g: box, c: l.trim, p: [0, 0.98, 0], s: [0.47, 0.12, 0.78], e: 0.3 }, { g: G.gem(), c: l.lite, p: [0, 0.98, 0.4], s: [0.2, 0.26, 0.12], e: 1 }];
};
export class Knight {
  readonly root = new T.Group(); readonly mat = skin(); private body = new T.Group(); private torso = new T.Group(); private head = new T.Group(); private cape: T.Mesh;
  private arm: [T.Group, T.Group] = [new T.Group(), new T.Group()]; private leg: { th: T.Mesh; sh: T.Mesh; ft: T.Mesh }[] = [];
  private amp = 0; private t = 0; private fall = 0; readonly triangles: number;
  constructor(readonly elem: Elem) {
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
    const hold = (i: number) => { const w = add(this.arm[i], weapon(elem, l)); w.position.y = -0.48; w.rotation.x = 1.35; };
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
