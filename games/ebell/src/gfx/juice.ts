/**
 * 타격 연출의 재료: 빛나는 모양(찌르기 줄기 · 베인 자국 · 초승달 궤적 · 얇은 충격파 · 금 간 바닥 · 마법진 · 번개 줄기 · 가시)을
 * 만들어 두고 돌려쓴다. 불티 · 굵은 궤적 · 빛기둥은 엘리멘탈 나이츠: 원소의 심연의 Fx 를 그대로 쓴다.
 * 그림 자산 없이 코드로 만든 도형이다. 한꺼번에 뜨는 수에 상한이 있고, 끝난 것은 풀로 돌아간다 (새 재질 · 모양을 매번 만들지 않는다).
 */
import * as T from 'three';
import { Fx, TONE } from '../../../edungeon/src/gfx/fx';
import { glow } from '../../../edungeon/src/gfx/kit';
import type { Elem } from '../data/types.ts';

export type Shape = 'streak' | 'shard' | 'crescent' | 'ring' | 'crack' | 'rune' | 'bolt' | 'spike';
/** 눕힌 모양(바닥) · 세운 모양(카메라를 본다) · 가시(땅에서 솟는다) */
const UP: Record<Shape, 0 | 1 | 2> = { streak: 0, shard: 1, crescent: 0, ring: 0, crack: 0, rune: 0, bolt: 1, spike: 2 };
/** 카메라가 내려다보는 각도 (라디안). 세운 모양이 카메라를 보게 눕히는 데 쓴다 — View.setTilt 가 바꾼다 */
export const CAM = { tilt: Math.PI / 4 };
/** 한꺼번에 뜨는 모양 · 미뤄 둔 일의 상한 */
const MAX = 120, MAX_LATER = 48;
export interface Put {
  /** 사는 시간(초) · 기다렸다가 뜬다 · 이 비율까지는 흐려지지 않는다 */
  t: number; wait?: number; hold?: number;
  /** 크기: s0 에서 s1 로 (없으면 s1 그대로). sx · sy · sz 는 축마다 곱한다 */
  s0?: number; s1: number; sx?: number; sy?: number; sz?: number;
  /** 눕힌 모양이 보는 쪽 · 세운 모양의 기울기 · 도는 빠르기 */
  dir?: number; roll?: number; spin?: number; op?: number;
  vx?: number; vy?: number; vz?: number;
}
interface Live { m: T.Mesh; shape: Shape; t: number; max: number; wait: number; hold: number; s0: number; s1: number; sx: number; sy: number; sz: number; op: number; spin: number; vx: number; vy: number; vz: number }

/** 밝기를 정점 색으로 칠한다 (재질의 색이 곱해진다) */
function paint(g: T.BufferGeometry, f: (x: number, y: number, z: number) => number): T.BufferGeometry {
  const p = g.attributes.position, c = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i++) { const v = Math.min(1, Math.max(0, f(p.getX(i), p.getY(i), p.getZ(i)))); c.set([v, v, v], i * 3); }
  g.setAttribute('color', new T.BufferAttribute(c, 3)); return g;
}
/** 점들을 잇는 띠 (폭 w0 → w1). up 이면 XY 평면, 아니면 XZ 평면 */
function strip(pts: [number, number][], w0: number, w1: number, up: boolean, pos: number[], idx: number[]): void {
  const n0 = pos.length / 3;
  pts.forEach(([a, b], i) => {
    const [pa, pb] = pts[Math.max(0, i - 1)], [qa, qb] = pts[Math.min(pts.length - 1, i + 1)], l = Math.hypot(qa - pa, qb - pb) || 1, na = -(qb - pb) / l, nb = (qa - pa) / l, w = (w0 + (w1 - w0) * (i / (pts.length - 1))) / 2;
    for (const s of [-1, 1]) pos.push(a + na * w * s, up ? b + nb * w * s : 0, up ? 0 : b + nb * w * s);
    if (i) { const n = n0 + i * 2; idx.push(n - 2, n - 1, n, n - 1, n + 1, n); }
  });
}
const made = (pos: number[], idx: number[]): T.BufferGeometry => { const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); g.setIndex(idx); return g; };

function shapes(): Record<Shape, T.BufferGeometry> {
  // 찌르기 · 광선 · 꼬리: 길이 1 로 +z 쪽으로 뻗는다. 가운데가 밝고 꼬리(z = 0)가 흐리다
  const streak = paint(new T.PlaneGeometry(1, 1, 2, 8).rotateX(-Math.PI / 2).translate(0, 0, 0.5), (x, _y, z) => Math.pow(1 - Math.abs(x) * 2, 1.2) * Math.min(1, z / 0.2) * (0.3 + 0.7 * z) * Math.min(1, (1 - z) / 0.06));
  // 베인 자국: 가운데가 밝은 긴 마름모 (카메라를 보게 세운다)
  const shard = made([0, 0, 0, 0, 0.5, 0, 0.5, 0, 0, 0, -0.5, 0, -0.5, 0, 0], [0, 2, 1, 0, 3, 2, 0, 4, 3, 0, 1, 4]); paint(shard, (x, y) => (x === 0 && y === 0 ? 1 : 0));
  // 초승달 궤적: 끝으로 갈수록 가늘다. 가운데가 +z 를 본다
  const A = 1.25, crescent = new T.RingGeometry(0.72, 1, 40, 4, -Math.PI / 2 - A, A * 2).rotateX(-Math.PI / 2), cp = crescent.attributes.position;
  for (let i = 0; i < cp.count; i++) { const x = cp.getX(i), z = cp.getZ(i), d = Math.hypot(x, z), q = Math.atan2(x, z), taper = Math.pow(Math.max(0, Math.cos((q / A) * 1.571)), 0.8), nd = 1 - ((1 - d) / 0.28) * 0.28 * taper; cp.setXYZ(i, (x / d) * nd, 0, (z / d) * nd); }
  paint(crescent, (x, _y, z) => { const d = Math.hypot(x, z), q = Math.atan2(x, z), taper = Math.max(0, Math.cos((q / A) * 1.571)); return (d > 0.995 ? 0.5 : 0.25 + Math.pow(d, 6) * 0.75) * Math.pow(taper, 0.7); });
  // 얇은 충격파
  const ring = paint(new T.RingGeometry(0.88, 1, 56, 2).rotateX(-Math.PI / 2), (x, _y, z) => { const d = Math.hypot(x, z); return 1 - Math.abs(d - 0.96) / 0.08; });
  // 금 간 바닥: 가운데에서 삐뚤빼뚤 뻗는 금 일곱 줄
  let seed = 7; const rnd = (): number => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const cpos: number[] = [], cidx: number[] = [];
  for (let k = 0; k < 7; k++) { let a = (k / 7) * 6.283 + rnd() * 0.4; const pts: [number, number][] = []; for (let i = 0; i <= 5; i++) { const d = 0.06 + (i / 5) * (0.75 + rnd() * 0.25); a += (rnd() - 0.5) * 0.5; pts.push([Math.sin(a) * d, Math.cos(a) * d]); } strip(pts, 0.085, 0.01, false, cpos, cidx); }
  const crack = paint(made(cpos, cidx), (x, _y, z) => 1 - Math.hypot(x, z) * 0.5);
  // 마법진: 두 겹의 원과 엇갈린 세모 둘
  const rpos: number[] = [], ridx: number[] = [], circle = (r: number, w: number): void => { const pts: [number, number][] = []; for (let i = 0; i <= 48; i++) pts.push([Math.sin((i / 48) * 6.283) * r, Math.cos((i / 48) * 6.283) * r]); strip(pts, w, w, false, rpos, ridx); };
  circle(0.97, 0.05); circle(0.6, 0.03);
  for (const off of [0, Math.PI]) for (let i = 0; i < 3; i++) { const a = off + (i / 3) * 6.283, b = off + ((i + 1) / 3) * 6.283; strip([[Math.sin(a) * 0.94, Math.cos(a) * 0.94], [Math.sin(b) * 0.94, Math.cos(b) * 0.94]], 0.03, 0.03, false, rpos, ridx); }
  const rune = paint(made(rpos, ridx), () => 1);
  // 하늘에서 떨어지는 번개: 발끝(y = 0)에서 위로 1. 곁가지가 하나 있다
  const bpos: number[] = [], bidx: number[] = [], zig = [0, 0.1, -0.08, 0.12, -0.1, 0.07, -0.05, 0.03];
  strip(zig.map((x, i) => [x, i / 7] as [number, number]), 0.035, 0.1, true, bpos, bidx); strip([[0.12, 3 / 7], [0.3, 0.3], [0.26, 0.16]], 0.05, 0.01, true, bpos, bidx);
  const bolt = paint(made(bpos, bidx), () => 1);
  // 가시 (얼음 · 바위): 땅에서 솟는다
  const spike = paint(new T.ConeGeometry(0.5, 1, 5, 1).translate(0, 0.5, 0), (_x, y) => 0.3 + 0.7 * y);
  return { streak, shard, crescent, ring, crack, rune, bolt, spike };
}

export class Juice {
  readonly group = new T.Group(); readonly geo = shapes();
  /** 느린 기기: 곁들이는 모양을 줄인다 */ lite = false;
  private spare = new Map<Shape, T.Mesh[]>(); private live: Live[] = []; private todo: { t: number; f: () => void }[] = [];
  constructor(readonly fx: Fx) {}

  /** 모양 하나를 띄운다 */
  put(shape: Shape, color: string, x: number, y: number, z: number, o: Put): void {
    if (this.live.length >= MAX) return;
    let l = this.spare.get(shape); if (!l) this.spare.set(shape, (l = []));
    const m = l.pop() ?? new T.Mesh(this.geo[shape], glow({ vertexColors: true })), up = UP[shape]; (m.material as T.MeshBasicMaterial).color.set(color); (m.material as T.MeshBasicMaterial).opacity = 0;
    m.position.set(x, y, z); if (up === 1) m.rotation.set(-CAM.tilt, 0, o.roll ?? 0); else m.rotation.set(0, o.dir ?? (up === 2 ? Math.random() * 6.283 : 0), up === 2 ? (o.roll ?? 0) : 0);
    m.visible = false; m.renderOrder = 3; this.group.add(m);
    this.live.push({ m, shape, t: o.t, max: o.t, wait: o.wait ?? 0, hold: o.hold ?? 0, s0: o.s0 ?? o.s1, s1: o.s1, sx: o.sx ?? 1, sy: o.sy ?? 1, sz: o.sz ?? 1, op: o.op ?? 1, spin: o.spin ?? 0, vx: o.vx ?? 0, vy: o.vy ?? 0, vz: o.vz ?? 0 });
  }
  /** 조금 뒤에 한다 (화면 시간) */
  later(t: number, f: () => void): void { if (t <= 0) f(); else if (this.todo.length < MAX_LATER) this.todo.push({ t, f }); }
  update(dt: number): void {
    if (dt <= 0) return;
    if (this.todo.length) { const due: (() => void)[] = []; this.todo = this.todo.filter((q) => ((q.t -= dt) > 0 ? true : (due.push(q.f), false))); for (const f of due) f(); }
    this.live = this.live.filter((f) => {
      if (f.wait > 0) { f.wait -= dt; return true; }
      f.t -= dt; if (f.t <= 0) { this.group.remove(f.m); this.spare.get(f.shape)!.push(f.m); return false; }
      const p = 1 - f.t / f.max, q = 1 - (1 - p) * (1 - p), s = f.s0 + (f.s1 - f.s0) * q, fade = f.hold >= 1 ? 0 : Math.max(0, (p - f.hold) / (1 - f.hold)), m = f.m; m.visible = true;
      m.scale.set(s * f.sx, s * f.sy, s * f.sz); m.position.x += f.vx * dt; m.position.y += f.vy * dt; m.position.z += f.vz * dt;
      if (UP[f.shape] === 1) m.rotation.z += f.spin * dt; else m.rotation.y += f.spin * dt;
      (m.material as T.MeshBasicMaterial).opacity = f.op * (1 - fade * fade); return true;
    });
  }
  /** 구역을 떠날 때: 떠 있는 것을 모두 거둔다 */
  clear(): void { for (const f of this.live) { this.group.remove(f.m); this.spare.get(f.shape)!.push(f.m); } this.live = []; this.todo = []; }
  dispose(): void { this.clear(); for (const l of this.spare.values()) for (const m of l) (m.material as T.Material).dispose(); this.spare.clear(); for (const g of Object.values(this.geo)) g.dispose(); }

  // ── 자주 쓰는 묶음 ──
  /** 바닥의 얇은 충격파 */
  wave(color: string, x: number, z: number, r: number, t = 0.35, wait = 0, from = 0.25): void { this.put('ring', color, x, 0.09, z, { t, wait, s0: r * from, s1: r }); }
  /** 카메라를 보는 별 모양 번쩍임 (베인 자국 n 줄) */
  star(color: string, x: number, y: number, z: number, n: number, len: number, t = 0.2, w = 0.14): void { const r0 = Math.random() * 3.14; for (let i = 0; i < n; i++) this.put('shard', color, x, y, z, { t, s0: 0.45, s1: 1, sx: len * w, sy: len, roll: r0 + (i / n) * Math.PI }); }
  /** 앞으로 뻗는 줄기 두 겹 (바깥 색 · 속 색) */
  line(out: string, core: string, x: number, z: number, dir: number, len: number, w: number, t = 0.26, y = 0.5): void {
    this.put('streak', out, x, y, z, { t, dir, s0: 0.55, s1: 1, sx: w * 2, sz: len, op: 0.85 }); this.put('streak', core, x, y + 0.1, z, { t: t * 0.75, dir, s0: 0.45, s1: 1, sx: w * 0.8, sz: len * 1.04 });
  }
  /** 둥글게 솟는 가시 n 개 */
  spikes(c1: string, c2: string, x: number, z: number, r: number, n: number, h: number, t = 0.6, spiral = false): void {
    if (this.lite) n = Math.ceil(n / 2);
    for (let i = 0; i < n; i++) { const q = spiral ? i * 2.4 : (i / n) * 6.283 + 0.3, rr = spiral ? r * Math.sqrt((i + 1) / (n + 1)) : r * (0.85 + (i % 3) * 0.1); this.put('spike', i % 2 ? c1 : c2, x + Math.sin(q) * rr, 0, z + Math.cos(q) * rr, { t: t * (0.85 + (i % 4) * 0.08), wait: i * 0.014, hold: 0.6, s0: 0.25, s1: 1, sx: 0.5 + (i % 2) * 0.15, sz: 0.5 + (i % 2) * 0.15, sy: h * (0.75 + (i % 3) * 0.25), roll: ((i % 3) - 1) * 0.16 }); }
  }
  /** 하늘에서 떨어지는 덩이: 닿는 순간은 0.08초 뒤 (그때의 폭발은 부르는 쪽이 later 로 잇는다) */
  fall(out: string, core: string, x: number, z: number, size: number): void {
    this.put('shard', out, x, 6.2, z, { t: 0.09, s1: 1, sx: 0.9 * size, sy: 4.6 * size, vy: -62, op: 0.9 }); this.put('shard', core, x, 6.2, z, { t: 0.09, s1: 1, sx: 0.4 * size, sy: 3.6 * size, vy: -62 });
  }
  /** 번개가 내리꽂힌다 */
  strike(e: Elem, x: number, z: number, h = 6.5, wait = 0): void {
    const [a, b, c] = TONE[e], flip = Math.random() < 0.5 ? -1 : 1; this.put('bolt', c, x, 0, z, { t: 0.17, wait, s1: 1, sx: 3.2 * flip, sy: h }); this.put('bolt', b, x + 0.08, 0, z, { t: 0.24, wait, s1: 1, sx: -4.4 * flip, sy: h * 0.92, op: 0.7 });
    this.later(wait, () => { this.fx.discAt(x, z, 1.1, a, 0.22, 0.7); this.fx.spark(x, 0.3, z, 6, c, { v: 5, up: 3, s: 0.16, life: 0.28 }); }); this.wave(b, x, z, 1.5, 0.25, wait);
  }
  /**
   * 맞은 자리의 번쩍임: 베인 자국 + 원소마다 다른 부스러기. big 이면 별과 충격파가 붙는다.
   * (y 는 맞은 높이. 카메라를 보는 모양이라 어느 높이에서도 읽힌다)
   */
  impact(e: Elem, x: number, y: number, z: number, big: boolean, strong: boolean): void {
    const fx = this.fx, [a, b, c] = TONE[e], roll = Math.random() * 3.14, k = big ? 1.5 : 1;
    this.put('shard', c, x, y, z, { t: big ? 0.2 : 0.14, s0: 0.4, s1: 1, sx: 0.2 * k, sy: 1.9 * k, roll }); this.put('shard', b, x, y, z, { t: big ? 0.24 : 0.17, s0: 0.5, s1: 1, sx: 0.34 * k, sy: 1.2 * k, roll: roll + 1.2, op: 0.8 });
    if (big) { this.put('shard', c, x, y, z, { t: 0.2, s0: 0.4, s1: 1, sx: 0.2, sy: 1.6, roll: roll + 2.2 }); this.wave(b, x, z, 1.5, 0.26); }
    if (strong) this.star('#fff2a8', x, y, z, 4, 2.3, 0.26, 0.09);
    if (e === 'fire') fx.spark(x, y, z, big ? 9 : 5, b, { v: 3, up: 4.5, g: 3, s: 0.2, life: 0.5 });
    else if (e === 'water') { fx.spark(x, y, z, big ? 9 : 5, c, { v: 3.6, up: 4, g: 18, s: 0.17, life: 0.5 }); if (!this.lite) this.wave(c, x, z, 0.9, 0.2); }
    else if (e === 'wind') { fx.spark(x, y, z, big ? 7 : 4, c, { v: 5.5, up: 1.6, g: 2, s: 0.15, life: 0.3 }); this.put('crescent', b, x, y, z, { t: 0.14, dir: Math.random() * 6.283, s0: 0.5, s1: 1.1 * k, spin: 9 }); }
    else if (e === 'earth') fx.spark(x, y, z, big ? 8 : 4, b, { v: 3.2, up: 5, g: 26, s: 0.3, life: 0.55 });
    else if (e === 'lightning') { fx.spark(x, y, z, big ? 7 : 4, c, { v: 6, up: 2.5, s: 0.14, life: 0.22 }); const q = Math.random() * 6.283; fx.zap(x, z, x + Math.sin(q) * 1.4 * k, z + Math.cos(q) * 1.4 * k, b, c, 0.12); }
    else { fx.spark(x, y, z, big ? 8 : 5, b, { v: 1.8, up: 2.5, g: -3, s: 0.22, life: 0.5 }); this.put('ring', a, x, 0.09, z, { t: 0.2, s0: 1.3 * k, s1: 0.3 }); }
  }
  /** 적이 쓰러질 때: 그 적의 원소 색으로 터진다 */
  burst(e: Elem, x: number, y: number, z: number): void {
    const fx = this.fx, [a, b, c] = TONE[e];
    this.wave(b, x, z, 2.3, 0.32); this.star(c, x, y, z, this.lite ? 3 : 4, 2.9, 0.24); fx.discAt(x, z, 1.3, a, 0.22, 0.55);
    fx.spark(x, y, z, 10, a, { v: 4.2, up: 5, s: 0.22, life: 0.5 }); fx.spark(x, y, z, 6, c, { v: 1.4, up: 3, g: -2.5, s: 0.18, life: 0.7, spread: 0.3 });
  }
}
