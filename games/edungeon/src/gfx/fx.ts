/** 이펙트: 빛나는 알갱이(한 번에 그린다, 날아가는 쪽으로 길어진다) · 베기 궤적 · 바닥 고리 · 빛기둥. 만들어 둔 것을 돌려쓴다 */
import * as T from 'three';
import type { Elem } from '../../../../supabase/functions/_shared/edungeon/data.ts';
import { glow, softTex } from './kit';

export const TONE: Record<Elem, [string, string, string]> = { fire: ['#ff5a1f', '#ffb03a', '#fff0b0'], water: ['#2f8fe8', '#6fd6ff', '#eafaff'], wind: ['#2fae78', '#6fe3a8', '#d2ffe4'], earth: ['#b8782e', '#ffc95e', '#fff2c4'], lightning: ['#8a5cff', '#ffd83a', '#fffbd0'], dark: ['#7a2fd0', '#d65cff', '#ffd2ff'] };
const MAX = 420, M = new T.Matrix4(), Q = new T.Quaternion(), P = new T.Vector3(), S = new T.Vector3(), E = new T.Euler(), C = new T.Color();
interface Bit { x: number; y: number; z: number; vx: number; vy: number; vz: number; t: number; max: number; s: number; g: number; r: number }
interface Flash { m: T.Mesh; t: number; max: number; from: number; to: number; op: number; spin: number; rise: number }
export class Fx {
  readonly group = new T.Group(); private inst: T.InstancedMesh; private bits: (Bit | null)[] = Array(MAX).fill(null); private cur = 0; private flashes: Flash[] = [];
  /** 0 … 1: 느린 기기에서는 알갱이를 줄인다 */ rate = 1;
  private arcs: T.BufferGeometry[]; private ring: T.BufferGeometry; private disc: T.BufferGeometry; private pillar: T.BufferGeometry; private bolt: T.BufferGeometry; private spare = new Map<T.BufferGeometry, T.Mesh[]>();
  constructor() {
    this.inst = new T.InstancedMesh(new T.PlaneGeometry(1, 1), glow({ map: softTex }), MAX); this.inst.frustumCulled = false; this.inst.instanceMatrix.setUsage(T.DynamicDrawUsage);
    for (let i = 0; i < MAX; i++) { this.inst.setMatrixAt(i, M.makeScale(0, 0, 0)); this.inst.setColorAt(i, C.set('#fff')); }
    this.group.add(this.inst);
    const flat = (g: T.BufferGeometry) => { g.rotateX(-Math.PI / 2); return g; };
    // 부채꼴 궤적: 가운데가 +z 를 보게. 바깥으로 갈수록 밝다
    const paint = (g: T.BufferGeometry, f: (d: number, a: number, y: number) => number) => { const p = g.attributes.position, c = new Float32Array(p.count * 3); for (let i = 0; i < p.count; i++) { const v = Math.max(0, f(Math.hypot(p.getX(i), p.getZ(i)), Math.atan2(p.getX(i), p.getZ(i)), p.getY(i))); c.set([v, v, v], i * 3); } g.setAttribute('color', new T.BufferAttribute(c, 3)); return g; };
    const edge = (d: number, at: number, w: number) => Math.max(0, 1 - Math.abs(d - at) / w);
    const arc = (a: number) => paint(flat(new T.RingGeometry(0.3, 1, 44, 8, -Math.PI / 2 - a, a * 2)), (d, q) => (Math.pow(Math.min(1, d / 0.9), 5) * Math.min(1, (1 - d) / 0.1)) * (a > 3 ? 1 : Math.pow(Math.max(0, Math.cos((q / a) * 1.571)), 1.3)));
    this.arcs = [arc(1.22), arc(Math.PI)]; this.ring = paint(flat(new T.RingGeometry(0.6, 1, 56, 8)), (d) => edge(d, 0.9, 0.1) + edge(d, 0.8, 0.2) * 0.35); this.disc = paint(flat(new T.RingGeometry(0, 1, 44, 8)), (d) => (d > 0.99 ? 0 : 0.35 + d * d * 0.65));
    const pg = new T.CylinderGeometry(0.5, 0.7, 1, 24, 6, true); pg.translate(0, 0.5, 0); this.pillar = paint(pg, (_d, _q, y) => Math.pow(1 - y, 1.4));
    // 번개 줄기: 길이 1, +z 쪽으로 꺾이며 뻗는 띠 둘(누운 것 · 선 것)
    const zig = [0, 0.09, -0.07, 0.1, -0.09, 0.06, -0.05, 0], pos: number[] = [], idx: number[] = []; for (const up of [0, 1]) zig.forEach((x, i) => { const z = i / 7, w = 0.028 * (1 - Math.abs(z - 0.4)), n = pos.length / 3; pos.push(...(up ? [x, x + w, z, x, x - w, z] : [x - w, x, z, x + w, x, z])); if (i) idx.push(n - 2, n - 1, n, n - 1, n + 1, n); });
    this.bolt = new T.BufferGeometry(); this.bolt.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); this.bolt.setIndex(idx);
  }
  spark(x: number, y: number, z: number, n: number, color: string, o: { v?: number; up?: number; s?: number; life?: number; g?: number; spread?: number } = {}): void {
    n = Math.max(1, Math.round(n * this.rate));
    for (let i = 0; i < n; i++) {
      const a = Math.random() * 6.283, v = (o.v ?? 3) * (0.35 + Math.random() * 0.65), sp = o.spread ?? 0, k = this.cur = (this.cur + 1) % MAX, life = (o.life ?? 0.45) * (0.6 + Math.random() * 0.6);
      this.bits[k] = { x: x + (Math.random() - 0.5) * sp * 2, y, z: z + (Math.random() - 0.5) * sp * 2, vx: Math.sin(a) * v, vy: (o.up ?? 3) * (0.4 + Math.random() * 0.8), vz: Math.cos(a) * v, t: life, max: life, s: (o.s ?? 0.16) * (0.7 + Math.random() * 0.6), g: o.g ?? 9, r: Math.random() * 3 };
      this.inst.setColorAt(k, C.set(color)); 
    }
    if (this.inst.instanceColor) this.inst.instanceColor.needsUpdate = true;
  }
  /** 번쩍임의 모양을 하나씩 보이지 않게 띄워 둔다: 처음 쓸 때 재질을 준비하느라 멈칫하지 않게 */
  warm(x: number, z: number): void { for (const g of [...this.arcs, this.ring, this.disc, this.pillar, this.bolt]) if (!this.spare.get(g)?.length) this.flash(g, '#000000', x, 0.05, z, { t: 0.05, from: 0.01, to: 0.01, op: 0 }); }
  private flash(geo: T.BufferGeometry, color: string, x: number, y: number, z: number, o: { t: number; from: number; to: number; op?: number; dir?: number; spin?: number; h?: number; rise?: number }): void {
    let l = this.spare.get(geo); if (!l) this.spare.set(geo, (l = []));
    const m = l.pop() ?? new T.Mesh(geo, glow({ vertexColors: !!geo.attributes.color })); (m.material as T.MeshBasicMaterial).color.set(color); m.position.set(x, y, z); m.rotation.y = o.dir ?? 0; m.scale.set(o.from, o.h ?? o.from, o.from); m.userData.h = o.h ?? 0; this.group.add(m);
    this.flashes.push({ m, t: o.t, max: o.t, from: o.from, to: o.to, op: o.op ?? 1, spin: o.spin ?? 0, rise: o.rise ?? 0 });
  }
  slash(e: Elem, x: number, z: number, dir: number, r: number, n: number, full: boolean): void {
    const [a, b, c] = TONE[e], g = this.arcs[full ? 1 : 0], s = n === 2 ? 1 : -1, last = n === 3;
    this.flash(g, a, x, 0.75, z, { t: last ? 0.26 : 0.18, from: r * 0.8, to: r * 1.12, dir: dir - s * 0.5, spin: s * 5, op: 0.9 }); this.flash(g, c, x, 0.85, z, { t: last ? 0.16 : 0.1, from: r * 0.7, to: r * 0.98, dir: dir - s * 0.4, spin: s * 5, op: 0.8 });
    if (last) { const fx = x + Math.sin(dir) * r * 0.7, fz = z + Math.cos(dir) * r * 0.7; this.ringAt(fx, fz, r * 0.7, b, 0.28); this.spark(fx, 0.3, fz, 14, b, { v: 5, up: 4 }); }
  }
  ringAt(x: number, z: number, r: number, color: string, t = 0.35): void { this.flash(this.ring, color, x, 0.08, z, { t, from: r * 0.25, to: r, op: 0.95 }); }
  discAt(x: number, z: number, r: number, color: string, t = 0.3, op = 0.5): void { this.flash(this.disc, color, x, 0.06, z, { t, from: r * 0.7, to: r, op }); }
  column(x: number, z: number, r: number, h: number, color: string, t = 0.4): void { this.flash(this.pillar, color, x, 0, z, { t, from: r, to: r * 0.4, h, op: 0.6 }); }
  /** 두 자리를 잇는 번개 */
  zap(x: number, z: number, tx: number, tz: number, a: string, b: string, t = 0.16): void { const l = Math.hypot(tx - x, tz - z), dir = Math.atan2(tx - x, tz - z); for (const [c, op] of [[a, 1], [b, 0.9]] as const) this.flash(this.bolt, c, x, 0.8, z, { t, from: l, to: l * 1.0001, dir, op, h: (Math.random() < 0.5 ? -1 : 1) * l * (0.7 + Math.random() * 0.6) }); this.spark(tx, 0.8, tz, 4, b, { v: 3.5, up: 2.5, s: 0.14, life: 0.25 }); }
  boom(e: Elem, x: number, z: number, r: number): void { const [a, b, c] = TONE[e]; this.discAt(x, z, r, a, 0.28, 0.6); this.ringAt(x, z, r * 1.1, b); this.spark(x, 0.4, z, 10 + r * 5, b, { v: r * 2.2, up: 5, s: 0.22, spread: r * 0.3 }); this.spark(x, 0.5, z, 6, c, { v: r, up: 6 }); }
  /** 보스의 힘이 바닥에서 솟는다: 원소마다 다르게 (s = 크기) */
  gush(e: Elem, x: number, z: number, s = 1): void {
    const [a, b, c] = TONE[e];
    if (e === 'fire') { this.column(x, z, 0.62 * s, 5 * s, a, 0.55); this.column(x, z, 0.32 * s, 3.4 * s, c, 0.4); this.spark(x, 0.4, z, 7, b, { v: 1.8, up: 8, g: 4, s: 0.34 * s, life: 0.75, spread: 0.4 * s }); }
    else if (e === 'water') { this.column(x, z, 0.8 * s, 3.4 * s, b, 0.5); this.ringAt(x, z, 1.5 * s, c, 0.45); this.spark(x, 0.3, z, 9, c, { v: 3, up: 9, g: 20, s: 0.26 * s, life: 0.8, spread: 0.3 * s }); }
    else if (e === 'wind') { this.column(x, z, 0.4 * s, 4.6 * s, '#bfeaff', 0.65); this.column(x + 0.36 * s, z + 0.2, 0.26 * s, 2.8 * s, '#ffffff', 0.5); this.spark(x, 0.5, z, 8, '#e4f8ff', { v: 4.5, up: 4, g: 9, s: 0.24 * s, life: 0.6 }); }
    else if (e === 'earth') { this.discAt(x, z, 1.1 * s, a, 0.6, 0.8); this.column(x, z, 0.9 * s, 2.6 * s, a, 0.45); this.spark(x, 0.3, z, 8, b, { v: 3.4, up: 8, g: 24, s: 0.4 * s, life: 0.8, spread: 0.4 * s }); }
    else { this.column(x, z, 0.6 * s, 5.4 * s, a, 0.65); this.ringAt(x, z, 1.3 * s, b, 0.5); this.spark(x, 0.6, z, 7, b, { v: 1.4, up: 5, g: -2, s: 0.32 * s, life: 0.8, spread: 0.6 * s }); }
  }
  update(dt: number): void {
    let any = false;
    for (let i = 0; i < MAX; i++) { const b = this.bits[i]; if (!b) continue; any = true; if ((b.t -= dt) <= 0) { this.bits[i] = null; this.inst.setMatrixAt(i, M.makeScale(0, 0, 0)); continue; } b.vy -= b.g * dt; b.x += b.vx * dt; b.y += b.vy * dt; b.z += b.vz * dt; if (b.y < 0.05) { b.y = 0.05; b.vy *= -0.3; b.vx *= 0.6; b.vz *= 0.6; } const s = b.s * 2.3 * Math.min(1, (b.t / b.max) * 1.6), vx = b.vx, vy = (b.vy - b.vz) * Math.SQRT1_2, l = 1 + Math.min(2.2, Math.hypot(vx, vy) * 0.22); this.inst.setMatrixAt(i, M.compose(P.set(b.x, b.y, b.z), Q.setFromEuler(E.set(-Math.PI / 4, 0, Math.atan2(vy, vx))), S.set(s * l, s / Math.sqrt(l), 1))); }
    if (any) this.inst.instanceMatrix.needsUpdate = true;
    this.flashes = this.flashes.filter((f) => {
      f.t -= dt; if (f.t <= 0) { this.group.remove(f.m); this.spare.get(f.m.geometry)!.push(f.m); return false; }
      const p = 1 - f.t / f.max, q = 1 - (1 - p) * (1 - p), s = f.from + (f.to - f.from) * q; f.m.scale.set(s, f.m.userData.h || s, s); f.m.rotation.y += f.spin * dt; (f.m.material as T.MeshBasicMaterial).opacity = f.op * (1 - p * p); return true;
    });
  }
}
