/** 이펙트: 빛나는 알갱이(한 번에 그린다, 날아가는 쪽으로 길어진다) · 베기 궤적 · 바닥 고리 · 빛기둥 · 번쩍이는 별 · 날아가는 것의 꼬리. 만들어 둔 것을 돌려쓴다 */
import * as T from 'three';
import type { Elem } from '../../../../supabase/functions/_shared/edungeon/data.ts';
import { glow, softTex } from './kit';

export const TONE: Record<Elem, [string, string, string]> = { fire: ['#ff5a1f', '#ffb03a', '#fff0b0'], water: ['#2f8fe8', '#6fd6ff', '#eafaff'], wind: ['#2fae78', '#6fe3a8', '#d2ffe4'], earth: ['#b8782e', '#ffc95e', '#fff2c4'], lightning: ['#8a5cff', '#ffd83a', '#fffbd0'], dark: ['#7a2fd0', '#d65cff', '#ffd2ff'] };
/** 알갱이 · 꼬리 · 작은 번쩍임이 더 못 끼는 수 · 큰 번쩍임까지 막는 수 */
const MAX = 600, TAILS = 170, SOFT = 56, HARD = 150, M = new T.Matrix4(), Q = new T.Quaternion(), P = new T.Vector3(), S = new T.Vector3(), E = new T.Euler(), C = new T.Color();
interface Bit { x: number; y: number; z: number; vx: number; vy: number; vz: number; t: number; max: number; s: number; g: number; r: number }
interface Flash { m: T.Mesh; t: number; max: number; from: number; to: number; op: number; spin: number; rise: number; /** 이만큼 뒤에 나타난다 */ wait: number }
export class Fx {
  readonly group = new T.Group(); private inst: T.InstancedMesh; private bits: (Bit | null)[] = Array(MAX).fill(null); private cur = 0; private flashes: Flash[] = [];
  /** 0 … 1: 느린 기기에서는 알갱이를 줄인다 */ rate = 1; /** 움직임 줄이기: 번쩍이는 별을 그리지 않는다 */ calm = false;
  /** 이번 프레임에 그린 타격 · 처치 수: 한꺼번에 많이 맞으면 뒤의 것은 가볍게 */ private busy = 0; private tails: T.InstancedMesh; private tn = 0; private star: T.BufferGeometry; private flare: T.BufferGeometry;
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
    // 번쩍이는 별: 가운데가 밝고 끝이 사라지는 빛살. 카메라(45° 내려다봄)를 마주 보게 눕혀 둔다
    const rays = (ls: number[], w: number, rot = 0) => { const p: number[] = [], c: number[] = []; ls.forEach((L, i) => { const q = rot + (i / ls.length) * 6.283, cx = Math.cos(q), cy = Math.sin(q), px = -cy * w, py = cx * w, k = 0.16; p.push(0, 0, 0, cx * L * k + px, cy * L * k + py, 0, cx * L, cy * L, 0, 0, 0, 0, cx * L, cy * L, 0, cx * L * k - px, cy * L * k - py, 0); c.push(1, 1, 1, 0.8, 0.8, 0.8, 0, 0, 0, 1, 1, 1, 0, 0, 0, 0.8, 0.8, 0.8); }); const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(p, 3)); g.setAttribute('color', new T.Float32BufferAttribute(c, 3)); g.rotateX(-Math.PI / 4); return g; };
    this.star = rays([1, 0.5, 1, 0.5], 0.085); this.flare = rays([1, 0.45, 0.75, 0.45, 1, 0.45, 0.75, 0.45], 0.07, 0.39);
    // 꼬리: 머리(z = 0)에서 뒤(−z)로 가늘어지며 사라지는 띠. 한 번에 그린다
    const tg = new T.BufferGeometry(); tg.setAttribute('position', new T.Float32BufferAttribute([-0.5, 0, 0, 0.5, 0, 0, -0.1, 0, -1, 0.1, 0, -1], 3)); tg.setAttribute('color', new T.Float32BufferAttribute([1, 1, 1, 1, 1, 1, 0, 0, 0, 0, 0, 0], 3)); tg.setIndex([0, 1, 2, 1, 3, 2]);
    this.tails = new T.InstancedMesh(tg, glow({ vertexColors: true, opacity: 0.85 }), TAILS); this.tails.frustumCulled = false; this.tails.instanceMatrix.setUsage(T.DynamicDrawUsage); this.tails.setColorAt(0, C.set('#fff')); this.tails.count = 0; this.group.add(this.tails);
  }
  spark(x: number, y: number, z: number, n: number, color: string, o: { v?: number; up?: number; s?: number; life?: number; g?: number; spread?: number; /** 이쪽으로 (없으면 사방) · 그 너비 */ dir?: number; arc?: number } = {}): void {
    n = Math.max(1, Math.round(n * this.rate));
    for (let i = 0; i < n; i++) {
      const a = o.dir === undefined ? Math.random() * 6.283 : o.dir + (Math.random() - 0.5) * (o.arc ?? 1.2), v = (o.v ?? 3) * (0.35 + Math.random() * 0.65), sp = o.spread ?? 0, k = this.cur = (this.cur + 1) % MAX, life = (o.life ?? 0.45) * (0.6 + Math.random() * 0.6);
      this.bits[k] = { x: x + (Math.random() - 0.5) * sp * 2, y, z: z + (Math.random() - 0.5) * sp * 2, vx: Math.sin(a) * v, vy: (o.up ?? 3) * (0.4 + Math.random() * 0.8), vz: Math.cos(a) * v, t: life, max: life, s: (o.s ?? 0.16) * (0.7 + Math.random() * 0.6), g: o.g ?? 9, r: Math.random() * 3 };
      this.inst.setColorAt(k, C.set(color)); 
    }
    if (this.inst.instanceColor) this.inst.instanceColor.needsUpdate = true;
  }
  /** 번쩍임의 모양을 하나씩 보이지 않게 띄워 둔다: 처음 쓸 때 재질을 준비하느라 멈칫하지 않게 */
  warm(x: number, z: number): void { // 한꺼번에 많이 터질 때(별똥별 · 큰 폭발) 그 자리에서 새로 만들지 않도록 자주 쓰는 모양은 여러 개씩
    for (const [g, n] of [[this.arcs[0], 6], [this.arcs[1], 2], [this.ring, 16], [this.disc, 10], [this.pillar, 8], [this.bolt, 6], [this.star, 10], [this.flare, 8]] as const) if (!this.spare.get(g)?.length) for (let i = 0; i < n; i++) this.flash(g, '#000000', x, 0.05, z, { t: 0.05, from: 0.01, to: 0.01, op: 0 }); }
  private flash(geo: T.BufferGeometry, color: string, x: number, y: number, z: number, o: { t: number; from: number; to: number; op?: number; dir?: number; spin?: number; h?: number; rise?: number; wait?: number }): void {
    if (this.flashes.length >= HARD) return;
    let l = this.spare.get(geo); if (!l) this.spare.set(geo, (l = []));
    const m = l.pop() ?? new T.Mesh(geo, glow({ vertexColors: !!geo.attributes.color })); (m.material as T.MeshBasicMaterial).color.set(color); m.position.set(x, y, z); m.rotation.y = o.dir ?? 0; m.scale.set(o.from, o.h ?? o.from, o.from); m.userData.h = o.h ?? 0; m.visible = !o.wait; this.group.add(m);
    this.flashes.push({ m, t: o.t, max: o.t, from: o.from, to: o.to, op: o.op ?? 1, spin: o.spin ?? 0, rise: o.rise ?? 0, wait: o.wait ?? 0 });
  }
  slash(e: Elem, x: number, z: number, dir: number, r: number, n: number, full: boolean): void {
    const [a, b, c] = TONE[e], g = this.arcs[full ? 1 : 0], s = n === 2 ? 1 : -1, last = n === 3;
    this.flash(g, a, x, 0.75, z, { t: last ? 0.26 : 0.18, from: r * 0.8, to: r * 1.12, dir: dir - s * 0.5, spin: s * 5, op: 0.9 }); this.flash(g, c, x, 0.85, z, { t: last ? 0.16 : 0.1, from: r * 0.7, to: r * 0.98, dir: dir - s * 0.4, spin: s * 5, op: 0.8 });
    if (last) { const fx = x + Math.sin(dir) * r * 0.7, fz = z + Math.cos(dir) * r * 0.7; this.ringAt(fx, fz, r * 0.7, b, 0.28); this.spark(fx, 0.3, fz, 14, b, { v: 5, up: 4 }); this.glint(fx, 0.9, fz, r * 0.7, c, 0.18, true); }
  }
  ringAt(x: number, z: number, r: number, color: string, t = 0.35, wait = 0): void { this.flash(this.ring, color, x, 0.08, z, { t, from: r * 0.25, to: r, op: 0.95, wait }); }
  /** 안으로 오므라드는 고리 */
  suck(x: number, z: number, r: number, color: string, t = 0.3, wait = 0): void { this.flash(this.ring, color, x, 0.08, z, { t, from: r, to: r * 0.2, op: 0.9, wait }); }
  /** 번쩍이는 별 (big = 빛살 여덟) */
  glint(x: number, y: number, z: number, s: number, color: string, t = 0.16, big = false, wait = 0): void { if (!this.calm) this.flash(big ? this.flare : this.star, color, x, y, z, { t, from: s * 0.45, to: s, op: 1, wait }); }
  /** 작은 꾸밈을 더 그려도 되는가 */
  private room(extra = 0): boolean { return this.flashes.length < SOFT + extra && this.busy < 16 + extra; }
  /** 날아가는 것의 꼬리: 프레임마다 다시 부르고 끝에 tailsEnd */
  tail(x: number, y: number, z: number, dir: number, len: number, w: number, color: string): void { if (this.tn >= TAILS) return; this.tails.setMatrixAt(this.tn, M.compose(P.set(x, y, z), Q.setFromEuler(E.set(0, dir, 0)), S.set(w, 1, len))); this.tails.setColorAt(this.tn++, C.set(color)); }
  tailsEnd(): void { this.tails.count = this.tn; this.tn = 0; this.tails.instanceMatrix.needsUpdate = true; if (this.tails.instanceColor) this.tails.instanceColor.needsUpdate = true; }
  /** 맞은 자리: 원소마다 다른 모양 (dir = 때린 쪽에서 맞은 쪽으로) */
  hitAt(e: Elem, x: number, z: number, dir: number, crit: boolean): void {
    const [a, b, c] = TONE[e], n = crit ? 2 : 1, deco = this.room(crit ? 24 : 0) && (crit || this.rate >= 1 || Math.random() < this.rate); this.busy++;
    if (this.busy > 28) { this.spark(x, 0.7, z, 2, crit ? c : b, { v: 4, up: 3, s: 0.14, life: 0.3 }); return; }
    if (e === 'fire') { this.spark(x, 0.8, z, 3 * n, b, { dir, arc: 1.8, v: 4.6, up: 3.6, g: 4, s: 0.17, life: 0.38 }); this.spark(x, 0.7, z, n, a, { v: 0.8, up: 3.4, g: -3, s: 0.3, life: 0.45 }); if (deco) this.glint(x, 0.9, z, 0.9, b, 0.13); } // 불똥이 튀고 불씨가 오른다
    else if (e === 'water') { this.spark(x, 0.8, z, 4 * n, c, { dir, arc: 2.4, v: 3.4, up: 5.4, g: 24, s: 0.15, life: 0.5 }); if (deco) { this.ringAt(x, z, 0.85, b, 0.2); this.glint(x, 0.9, z, 0.7, c, 0.12); } } // 물방울이 튀어 떨어진다
    else if (e === 'wind') { this.spark(x, 0.9, z, 3 * n, c, { dir, arc: 0.5, v: 8.5, up: 0.8, g: 1, s: 0.13, life: 0.2 }); if (deco) this.flash(this.arcs[0], b, x, 0.8, z, { t: 0.14, from: 0.6, to: 1.1, dir: Math.random() * 6.283, spin: 9, op: 0.8 }); } // 바람 줄기가 스치고 초승달이 돈다
    else if (e === 'earth') { this.spark(x, 0.6, z, 3 * n, b, { dir, arc: 2.2, v: 3, up: 5.6, g: 26, s: 0.24, life: 0.55 }); this.spark(x, 0.3, z, n, a, { v: 1.2, up: 1.4, g: 0, s: 0.34, life: 0.4 }); if (deco) { this.discAt(x, z, 0.85, a, 0.16, 0.6); this.glint(x, 0.8, z, 0.7, c, 0.12); } } // 돌 조각이 무겁게 튀고 흙먼지가 인다
    else if (e === 'lightning') { this.spark(x, 0.9, z, 3 * n, c, { v: 6.5, up: 3, g: 8, s: 0.12, life: 0.2 }); if (deco) { const q = dir + 3.14 + (Math.random() - 0.5) * 2.4, l = 1.1 + Math.random() * 0.6; this.flash(this.bolt, b, x + Math.sin(q) * l, 0.85, z + Math.cos(q) * l, { t: 0.12, from: l, to: l * 1.0001, dir: q + 3.14, op: 1, h: (Math.random() < 0.5 ? -1 : 1) * l }); this.glint(x, 0.9, z, 0.85, c, 0.1); } } // 짧은 번개가 꽂힌다
    else { this.spark(x, 0.9, z, 3 * n, b, { v: 2.6, up: 2.4, g: -4, s: 0.2, life: 0.5 }); if (deco) { this.suck(x, z, 1, a, 0.2); this.glint(x, 0.9, z, 0.75, c, 0.13); } } // 어둠이 오므라들고 넋이 떠오른다
    if (crit && this.room(40)) { this.glint(x, 1, z, 1.9, c, 0.2, true); this.ringAt(x, z, 1.5, c, 0.2); this.ringAt(x, z, 2.1, b, 0.26, 0.05);
      // 치명타만의 모양: 맞은 자리를 가로지르는 흰 칼자국 둘(X) + 금빛 불티
      for (const s of [-1, 1]) { const q = dir + s * 0.75, r = 1.7; this.flash(this.arcs[0], s < 0 ? '#ffffff' : c, x - Math.sin(q) * r * 0.9, 0.95, z - Math.cos(q) * r * 0.9, { t: 0.15, from: r * 0.92, to: r * 1.1, dir: q + s * 0.35, spin: -s * 5, op: 0.95, wait: s < 0 ? 0 : 0.03 }); }
      this.spark(x, 0.9, z, 5, '#ffe14a', { v: 5.5, up: 5, g: 14, s: 0.15, life: 0.4 }); }
    else if (!crit && this.busy <= 12) this.spark(x, 0.9, z, 2, '#ffffff', { dir, arc: 0.7, v: 9, up: 1.2, g: 3, s: 0.11, life: 0.15 }); // 맞은 쪽으로 스치는 흰 불티
  }
  /** 쓰러진 자리가 터진다 (big: 1 보통 · 2.4 정예 · 5 보스) */
  killAt(e: Elem, x: number, z: number, big: number): void {
    const [a, b, c] = TONE[e]; this.busy++;
    this.spark(x, 0.5, z, 8 * big, a, { v: 3 + big, up: 4, s: 0.2 }); this.spark(x, 0.6, z, 5 * big, b, { v: 2.5 + big, up: 5, s: 0.14 });
    if (big <= 1) { if (!this.room() || this.busy > 9) return; this.discAt(x, z, 1, a, 0.2, 0.4); this.ringAt(x, z, 1.5, b, 0.3); this.glint(x, 0.9, z, 1.2, c, 0.16); this.spark(x, 0.6, z, 3, c, { v: 0.6, up: 3.2, g: -2, s: 0.22, life: 0.7, spread: 0.3 }); return; }
    this.discAt(x, z, 1.4 * big, a, 0.35, 0.7); this.ringAt(x, z, 2.2 * big, b, 0.5); this.ringAt(x, z, 3 * big, c, 0.5, 0.12); this.column(x, z, big, 5, b, 0.6); this.glint(x, 1.1, z, 1.6 * big, c, 0.26, true); this.gush(e, x, z, 0.6 + big * 0.25);
    this.spark(x, 0.8, z, 6 * big, c, { v: 1.2, up: 5, g: -2, s: 0.28, life: 0.9, spread: big * 0.4 });
    if (big > 3) { for (let i = 0; i < 3; i++) this.ringAt(x, z, 6 + i * 3.5, i % 2 ? a : b, 0.6, 0.2 + i * 0.16); for (let i = 0; i < 6; i++) { const q = i * 1.047; this.flash(this.pillar, i % 2 ? a : c, x + Math.sin(q) * 2.6, 0, z + Math.cos(q) * 2.6, { t: 0.6, from: 0.8, to: 0.3, h: 7, op: 0.6, wait: 0.1 + i * 0.07 }); } this.glint(x, 1.4, z, 11, '#ffffff', 0.4, true, 0.1); }
  }
  /** 쏘는 자리: 쏘는 쪽으로 불티가 뿜는다 */
  muzzle(e: Elem, x: number, z: number, dir: number, big: boolean): void {
    const [a, b, c] = TONE[e], mx = x + Math.sin(dir) * 0.9, mz = z + Math.cos(dir) * 0.9;
    this.spark(mx, 0.9, mz, big ? 9 : 5, b, { dir, arc: 0.9, v: big ? 7 : 5, up: 1.4, g: 2, s: 0.16, life: 0.24 }); this.glint(mx, 0.95, mz, big ? 1.5 : 0.95, c, 0.12, big);
    if (big) { this.ringAt(mx, mz, 1.3, c, 0.2); this.discAt(mx, mz, 1, a, 0.18, 0.6); } else if (this.room()) this.ringAt(mx, mz, 0.7, b, 0.14);
  }
  /** 큰 기술을 쓰는 몸 둘레 */
  ultAt(e: Elem, x: number, z: number): void { const [a, b, c] = TONE[e]; this.column(x, z, 1.5, 9, b, 0.6); this.discAt(x, z, 2.6, a, 0.4, 0.5); this.ringAt(x, z, 3.2, c, 0.35); this.ringAt(x, z, 5, b, 0.5, 0.1); this.ringAt(x, z, 7, a, 0.6, 0.22); this.glint(x, 1.2, z, 3.6, c, 0.26, true); this.spark(x, 0.6, z, 30, b, { v: 6, up: 7, s: 0.26, life: 0.7 }); }
  /** 내가 맞았다 */
  hurtAt(e: Elem, x: number, z: number): void { const tc = TONE[e]; this.spark(x, 1, z, 7, '#ff5a5a', { v: 4, up: 3.4, s: 0.16, life: 0.35 }); this.spark(x, 1, z, 3, tc[1], { v: 2.6, up: 3, s: 0.16, life: 0.35 }); this.glint(x, 1.1, z, 1.5, '#ffd0c8', 0.14); this.ringAt(x, z, 1.3, '#ff5a5a', 0.22); }
  discAt(x: number, z: number, r: number, color: string, t = 0.3, op = 0.5): void { this.flash(this.disc, color, x, 0.06, z, { t, from: r * 0.7, to: r, op }); }
  column(x: number, z: number, r: number, h: number, color: string, t = 0.4): void { this.flash(this.pillar, color, x, 0, z, { t, from: r, to: r * 0.4, h, op: 0.6 }); }
  /** 두 자리를 잇는 번개 */
  zap(x: number, z: number, tx: number, tz: number, a: string, b: string, t = 0.16): void { const l = Math.hypot(tx - x, tz - z), dir = Math.atan2(tx - x, tz - z); for (const [c, op] of [[a, 1], [b, 0.9]] as const) this.flash(this.bolt, c, x, 0.8, z, { t, from: l, to: l * 1.0001, dir, op, h: (Math.random() < 0.5 ? -1 : 1) * l * (0.7 + Math.random() * 0.6) }); this.spark(tx, 0.8, tz, 4, b, { v: 3.5, up: 2.5, s: 0.14, life: 0.25 }); }
  boom(e: Elem, x: number, z: number, r: number): void {
    const [a, b, c] = TONE[e]; this.busy++; this.discAt(x, z, r, a, 0.28, 0.6); this.ringAt(x, z, r * 1.1, b); this.spark(x, 0.4, z, 10 + r * 5, b, { v: r * 2.2, up: 5, s: 0.22, spread: r * 0.3 }); this.spark(x, 0.5, z, 6, c, { v: r, up: 6 });
    if (r >= 2.2) { if (!this.room(30)) return; this.glint(x, 1, z, r * 0.75, c, 0.22, true); this.ringAt(x, z, r * 1.45, c, 0.45, 0.07); this.gush(e, x, z, Math.min(1.7, 0.5 + r * 0.22)); } // 큰 폭발: 별이 번쩍이고 충격파가 한 번 더 퍼지며 원소가 솟는다
    else if (this.room()) this.glint(x, 0.9, z, 0.6 + r * 0.5, c, 0.16);
  }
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
    let any = false; this.busy = 0;
    for (let i = 0; i < MAX; i++) { const b = this.bits[i]; if (!b) continue; any = true; if ((b.t -= dt) <= 0) { this.bits[i] = null; this.inst.setMatrixAt(i, M.makeScale(0, 0, 0)); continue; } b.vy -= b.g * dt; b.x += b.vx * dt; b.y += b.vy * dt; b.z += b.vz * dt; if (b.y < 0.05) { b.y = 0.05; b.vy *= -0.3; b.vx *= 0.6; b.vz *= 0.6; } const s = b.s * 2.3 * Math.min(1, (b.t / b.max) * 1.6), vx = b.vx, vy = (b.vy - b.vz) * Math.SQRT1_2, l = 1 + Math.min(2.2, Math.hypot(vx, vy) * 0.22); this.inst.setMatrixAt(i, M.compose(P.set(b.x, b.y, b.z), Q.setFromEuler(E.set(-Math.PI / 4, 0, Math.atan2(vy, vx))), S.set(s * l, s / Math.sqrt(l), 1))); }
    if (any) this.inst.instanceMatrix.needsUpdate = true;
    this.flashes = this.flashes.filter((f) => {
      if (f.wait > 0) { if ((f.wait -= dt) > 0) return true; f.m.visible = true; }
      f.t -= dt; if (f.t <= 0) { this.group.remove(f.m); this.spare.get(f.m.geometry)!.push(f.m); return false; }
      const p = 1 - f.t / f.max, q = 1 - (1 - p) * (1 - p), s = f.from + (f.to - f.from) * q; f.m.scale.set(s, f.m.userData.h || s, s); f.m.rotation.y += f.spin * dt; (f.m.material as T.MeshBasicMaterial).opacity = f.op * (1 - p * p); return true;
    });
  }
}
