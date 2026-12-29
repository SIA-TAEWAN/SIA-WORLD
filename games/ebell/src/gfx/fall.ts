/**
 * 보스마다 다른 쓰러지는 모습. 규칙(sim)은 건드리지 않고, 쓰러진 뒤의 시각(Mob.deadT)만 보고 자세를 잡는다.
 *  1) 자세 (POSE): 뼈를 심은 보스의 몸 전체와 조각(머리 · 팔 · 다리 · 날개 · 꼬리)을 시각마다 정한다. 순수한 계산이라 시험이 본다 (tests/fall.test.ts).
 *  2) 조각 (Shards): 부서지는 보스는 그 순간의 자세 그대로 몇 덩이로 갈라 돌무더기 · 재 · 검은 유리 · 거울 조각으로 흩는다.
 *  3) 사라짐: 재질의 uGone (boss.ts) 이 0 → 1 로 가며 점점이 지워진다. 대화(정산)는 쓰러진 뒤 2.2초쯤 열리므로 그 전(GONE)에 다 사라진다.
 * 기사 둘(잿빛 기사 · 세라엘)은 이야기에서 무릎을 꿇은 채 말을 이으므로 사라지지 않는다 (kneel, 그리는 것은 view.ts).
 */
import * as T from 'three';
import type { Fx } from '../../../edungeon/src/gfx/fx';
import type { BossModel } from '../../../edungeon/src/gfx/models';
import type { BossId } from '../data/types.ts';
import type { Juice } from './juice.ts';

/** 0 → 1: 부드럽게 · 떨어지듯 점점 빠르게 · 솟았다 돌아오기 */
const ss = (a: number, b: number, t: number): number => { const k = Math.min(1, Math.max(0, (t - a) / (b - a))); return k * k * (3 - 2 * k); };
const drop = (a: number, b: number, t: number): number => { const k = Math.min(1, Math.max(0, (t - a) / (b - a))); return k * k; };
const bell = (a: number, b: number, t: number): number => { const k = (t - a) / (b - a); return k <= 0 || k >= 1 ? 0 : Math.sin(k * Math.PI); };

const NAMES = ['head', 'armL', 'armR', 'legL', 'legR', 'wingL', 'wingR', 'tail'] as const;
type Name = (typeof NAMES)[number];
/** 한 순간의 자세. 몸: 자리(side 옆 · y 높이) · 기울기 · 키(sy)와 폭(sw)의 배수. 조각: 돌린 각도 [x, y, z] */
export class Pose {
  side = 0; y = 0; rx = 0; rz = 0; sy = 1; sw = 1; /** 0 그대로 … 1 다 사라졌다 */ gone = 0;
  readonly bend: Record<Name, [number, number, number]> = { head: [0, 0, 0], armL: [0, 0, 0], armR: [0, 0, 0], legL: [0, 0, 0], legR: [0, 0, 0], wingL: [0, 0, 0], wingR: [0, 0, 0], tail: [0, 0, 0] };
  clear(): void { this.side = this.y = this.rx = this.rz = this.gone = 0; this.sy = this.sw = 1; for (const n of NAMES) this.bend[n].fill(0); }
}
export type Fallen = Exclude<BossId, 'ashen' | 'serael'>;
type Style = 'rubble' | 'ash' | 'glass' | 'mirror';
/** 이 시각(초)까지는 사라진다 */
export const GONE = 2.05;
/** 돌무더기(골렘)와 빈 갑옷(심판관)은 바로 뒤의 장면이 그것을 두고 말하므로 그동안 남아 있다가, 싸움터로 돌아오면 이때까지 사라진다 */
export const LATE = 2.85;
/** 부서지는 보스: [부서지는 순간, 흩어지는 모습] */
export const BREAK: Partial<Record<Fallen, [at: number, style: Style]>> = { golem: [1.1, 'rubble'], giant: [1.2, 'ash'], mu: [0.85, 'glass'], echo: [0.8, 'mirror'] };

/** 보스마다의 자세. t = 쓰러진 뒤의 초 · y0 = 쓰러진 순간의 높이 · calm = 흔들림 줄이기 (떨림을 뺀다) */
export const POSE: Record<Fallen, (p: Pose, t: number, y0: number, calm: boolean) => void> = {
  // 종지기 골렘: 휘청하고, 무릎이 꺾여 주저앉고, 고개를 떨군 뒤 돌무더기로 무너진다
  golem(p, t, y0) {
    const k = drop(0.3, 0.75, t); p.y = y0 * (1 - drop(0, 0.3, t)) - 1.3 * k; p.rx = -0.2 * bell(0, 0.4, t) + 0.14 * k; p.rz = 0.05 * Math.sin((t - 0.75) * 16) * ss(0.7, 0.76, t) * (1 - ss(0.76, 1.1, t));
    p.bend.legL[0] = p.bend.legR[0] = 2.35 * k; p.bend.head[0] = 0.5 * ss(0.72, 1, t); p.bend.armL[0] = p.bend.armR[0] = -0.5 * bell(0, 0.6, t) - 0.85 * k; p.bend.armR[2] = 0.45 * k; p.bend.armL[2] = -0.45 * k; p.gone = ss(2.5, LATE, t);
  },
  // 수로의 히드라: 세 머리가 하나씩 떨어지고, 몸은 물로 돌아가 퍼진다
  hydra(p, t, y0) {
    const back = 0.4 * bell(0, 0.5, t), l = drop(0.28, 0.6, t), r = drop(0.58, 0.9, t), h = drop(0.88, 1.2, t), melt = ss(1.2, 1.95, t);
    p.y = y0 * (1 - drop(0, 0.3, t)); p.bend.armL[0] = 1.55 * l - 0.12 * bell(0.6, 0.78, t) - back; p.bend.armL[2] = 0.5 * l; p.bend.armR[0] = 1.55 * r - 0.12 * bell(0.9, 1.08, t) - back; p.bend.armR[2] = -0.5 * r;
    p.bend.head[0] = 1.7 * h - 0.12 * bell(1.2, 1.36, t) - back; p.sy = 1 - 0.88 * melt; p.sw = 1 + 0.3 * melt; p.gone = ss(1.5, GONE, t);
  },
  // 폭풍 그리폰: 솟구쳐 날개를 허우적대다 옆으로 뒤집히며 떨어져, 다리를 뻗고 날개를 늘어뜨린 채 엎어진다
  griffon(p, t, y0, calm) {
    const top = Math.max(2.6, y0), down = drop(0.5, 1, t), hit = ss(0.98, 1.1, t), flap = Math.sin(t * (calm ? 9 : 24)) * 0.65 * (1 - ss(0.4, 0.6, t));
    p.y = (y0 + (top - y0) * ss(0, 0.42, t)) * (1 - down) + 0.22 * bell(1, 1.2, t) - 1.6 * hit; p.rx = -0.45 * bell(0, 0.6, t) + 0.3 * bell(0.45, 1.05, t) + 0.36 * hit; p.rz = 0.95 * bell(0.35, 1.1, t) + 0.16 * hit;
    p.bend.wingR[2] = flap + 1.0 * down * (1 - hit) - 0.5 * hit; p.bend.wingL[2] = -flap - 1.0 * down * (1 - hit) + 0.35 * hit; p.bend.head[0] = -0.4 * bell(0, 0.7, t) + 0.75 * hit; p.bend.tail[1] = 0.5 * Math.sin(t * 7) * (1 - hit); p.bend.tail[0] = -0.4 * down * (1 - hit);
    const kick = 0.6 * Math.sin(t * 13) * (1 - hit); p.bend.armL[0] = kick - 1.5 * hit; p.bend.armR[0] = -kick - 1.7 * hit; p.bend.legL[0] = -kick + 1.3 * hit; p.bend.legR[0] = kick + 1.1 * hit; p.gone = ss(1.55, GONE, t);
  },
  // 재의 거인: 한쪽 다리가 먼저 꺾이고, 손을 뻗은 채 앞으로 넘어져 재로 부서진다
  giant(p, t, y0) {
    const k = drop(0.18, 0.5, t), f = drop(0.5, 1.15, t); p.y = y0 * (1 - drop(0, 0.3, t)) - 0.7 * k * (1 - f); p.rz = -0.2 * k * (1 - f * 0.7); p.rx = -0.1 * bell(0, 0.35, t) + 0.12 * k + 1.36 * f;
    p.bend.legR[0] = 1.1 * k * (1 - f * 0.6); p.bend.legL[0] = 0.45 * k * (1 - f * 0.5); p.bend.armR[0] = -2.1 * ss(0.3, 0.85, t); p.bend.armL[0] = 0.5 * ss(0.4, 0.9, t); p.bend.head[0] = -0.4 * ss(0.45, 0.95, t); p.gone = ss(1.65, GONE, t);
  },
  // 감옥의 심판관: 등을 맞아 젖혀졌다가, 문짝이 넘어가듯 뻣뻣하게 앞으로 쓰러진다
  judge(p, t, y0) {
    const f = drop(0.5, 1.05, t); p.y = y0 * (1 - drop(0, 0.3, t)); p.rx = -0.2 * ss(0, 0.22, t) * (1 - ss(0.4, 0.6, t)) + 1.52 * f - 0.09 * bell(1.05, 1.25, t); p.rz = 0.05 * Math.sin(t * 13) * (1 - ss(0.3, 0.6, t));
    p.bend.head[0] = -0.35 * ss(0, 0.2, t) * (1 - f); p.bend.armR[2] = 0.55 * ss(0.05, 0.3, t) - 0.2 * f; p.bend.armL[2] = -0.55 * ss(0.05, 0.3, t) + 0.2 * f; p.bend.armR[0] = 0.4 * ss(0.05, 0.3, t) * (1 - f); p.bend.armL[0] = p.bend.armR[0]; p.gone = ss(2.5, LATE, t);
  },
  // 무: 소리 없이 고개를 젖히고 길게 늘어났다가, 검은 유리처럼 금이 가 제 속으로 빨려 들어간다
  mu(p, t, y0, calm) {
    const k = ss(0, 0.6, t); p.y = y0 * (1 - drop(0, 0.4, t)); p.side = calm ? 0 : 0.05 * Math.sin(t * 70) * ss(0.2, 0.8, t); p.bend.head[0] = -0.5 * k; p.bend.armL[0] = p.bend.armR[0] = -1.1 * k; p.bend.armR[2] = 0.25 * k; p.bend.armL[2] = -0.25 * k; p.sy = 1 + 0.12 * k; p.sw = 1 - 0.1 * k; p.gone = ss(1.35, 1.6, t);
  },
  // 메아리: 제 모습이 좌우로 울리듯 되풀이되다가 거울 조각으로 흩어진다
  echo(p, t, y0, calm) {
    const n = Math.floor(t / 0.1), fade = Math.max(0, 1 - t / 0.75); p.y = y0 * (1 - drop(0, 0.4, t)); p.side = calm ? 0 : (n % 2 ? 1 : -1) * 0.8 * fade * ss(0, 0.05, t); p.rx = -0.16 * ss(0, 0.5, t);
    p.bend.armR[2] = 0.7 * ss(0.1, 0.7, t); p.bend.armL[2] = -0.7 * ss(0.1, 0.7, t); p.bend.head[0] = -0.4 * ss(0.1, 0.6, t); p.gone = ss(1.5, GONE, t);
  },
};

const Q = new T.Quaternion(), W = new T.Vector3();
/** 뼈대가 붙은 몸을 찾는다 */
const bodyOf = (o: T.Object3D): T.SkinnedMesh | null => { let b: T.SkinnedMesh | null = null; o.traverse((q) => { if (!b && q instanceof T.SkinnedMesh) b = q; }); return b; };

/** 몇 덩이로 가른 몸. 어느 세모가 어느 덩이인지는 쓰러진 순간(화면이 잠깐 멈춘 동안)에 미리 정해 두고(만들기), 부서지는 순간에는 그때의 자세만 옮겨 담는다(release). 그 뒤로는 화면마다 덩이의 자리만 바꾼다 */
class Shards {
  readonly mesh: T.SkinnedMesh; out = false; private bones: T.Bone[] = []; private inv: T.Matrix4[] = []; private n: number; private v: Float32Array; private w: Float32Array; private r: Float32Array; private at: Float32Array; private own: Uint16Array; private wp: Float32Array; private wn: Float32Array; private age = 0; private cx = 0; private cy = 0; private cz = 0;
  constructor(private src: T.SkinnedMesh, private style: Style, n: number, private calm: boolean) {
    const g = src.geometry, p = g.attributes.position, uv = g.attributes.uv, ix = g.index, tri = (ix ? ix.count : p.count) / 3, mid = new Float32Array(tri * 3);
    for (let t = 0; t < tri; t++) for (let j = 0; j < 3; j++) { const i = ix ? ix.getX(t * 3 + j) : t * 3 + j; mid[t * 3] += p.getX(i) / 3; mid[t * 3 + 1] += p.getY(i) / 3; mid[t * 3 + 2] += p.getZ(i) / 3; }
    // 덩이의 씨앗: 서로 가장 먼 세모부터 고르고, 나머지 세모는 가까운 씨앗에 붙인다
    const own = (this.own = new Uint16Array(tri)), far = new Float32Array(tri).fill(Infinity); let seed = 0;
    for (let s = 0; s < n; s++) { let best = 0, bd = -1; const sx = mid[seed * 3], sy = mid[seed * 3 + 1], sz = mid[seed * 3 + 2]; for (let t = 0; t < tri; t++) { const x = mid[t * 3] - sx, y = mid[t * 3 + 1] - sy, z = mid[t * 3 + 2] - sz, d = x * x + y * y + z * z; if (d < far[t]) { far[t] = d; own[t] = s; } if (far[t] > bd) { bd = far[t]; best = t; } } seed = best; }
    const tex = new Float32Array(tri * 6), idx = new Uint16Array(tri * 12), wgt = new Float32Array(tri * 12);
    for (let t = 0; t < tri; t++) for (let j = 0; j < 3; j++) { const i = ix ? ix.getX(t * 3 + j) : t * 3 + j, k = t * 3 + j; tex[k * 2] = uv.getX(i); tex[k * 2 + 1] = uv.getY(i); idx[k * 4] = own[t]; wgt[k * 4] = 1; }
    const geo = new T.BufferGeometry(); geo.setAttribute('position', new T.BufferAttribute(new Float32Array(tri * 9), 3)); geo.setAttribute('normal', new T.BufferAttribute(new Float32Array(tri * 9), 3)); geo.setAttribute('uv', new T.BufferAttribute(tex, 2)); geo.setAttribute('skinIndex', new T.BufferAttribute(idx, 4)); geo.setAttribute('skinWeight', new T.BufferAttribute(wgt, 4));
    this.mesh = new T.SkinnedMesh(geo, src.material); this.mesh.castShadow = true; this.mesh.frustumCulled = false; this.n = n; this.at = new Float32Array(n * 3); this.v = new Float32Array(n * 3); this.w = new Float32Array(n * 3); this.r = new Float32Array(n); this.wp = new Float32Array(p.count * 3); this.wn = new Float32Array(p.count * 3);
    for (let s = 0; s < n; s++) { const b = new T.Bone(); this.mesh.add(b); this.bones.push(b); this.inv.push(new T.Matrix4()); }
    this.mesh.bind(new T.Skeleton(this.bones, this.inv), new T.Matrix4());
  }
  /** 지금 자세 그대로 갈라놓는다. (cx, cy, cz) = 흩어지는 가운데 */
  release(cx: number, cy: number, cz: number): void {
    const { src, own, at: c, wp, wn, style, n, calm } = this; this.out = true; this.cx = cx; this.cy = cy; this.cz = cz; src.updateMatrixWorld(true); src.skeleton.update();
    const g = src.geometry, p = g.attributes.position, nr = g.attributes.normal, si = g.attributes.skinIndex, sw = g.attributes.skinWeight, bm = src.skeleton.boneMatrices!, ix = g.index, tri = own.length;
    // 정점마다 지금 자세의 자리 · 법선 (세상 좌표)
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), y = p.getY(i), z = p.getZ(i), nx = nr.getX(i), ny = nr.getY(i), nz = nr.getZ(i);
      for (let j = 0; j < 4; j++) { const k = sw.getComponent(i, j); if (!k) continue; const b = si.getComponent(i, j) * 16; for (let a = 0; a < 3; a++) { wp[i * 3 + a] += k * (bm[b + a] * x + bm[b + 4 + a] * y + bm[b + 8 + a] * z + bm[b + 12 + a]); wn[i * 3 + a] += k * (bm[b + a] * nx + bm[b + 4 + a] * ny + bm[b + 8 + a] * nz); } }
    }
    const pos = this.mesh.geometry.attributes.position.array as Float32Array, nor = this.mesh.geometry.attributes.normal.array as Float32Array, num = new Uint32Array(n);
    for (let t = 0; t < tri; t++) { const s = own[t]; num[s] += 3; for (let j = 0; j < 3; j++) { const i = (ix ? ix.getX(t * 3 + j) : t * 3 + j) * 3, k = (t * 3 + j) * 3; for (let a = 0; a < 3; a++) { pos[k + a] = wp[i + a]; nor[k + a] = wn[i + a]; c[s * 3 + a] += wp[i + a]; } } }
    for (let s = 0; s < n; s++) for (let a = 0; a < 3; a++) c[s * 3 + a] /= Math.max(1, num[s]);
    for (let t = 0; t < tri; t++) { const s = own[t] * 3; for (let j = 0; j < 3; j++) { const k = (t * 3 + j) * 3, x = pos[k] - c[s], y = pos[k + 1] - c[s + 1], z = pos[k + 2] - c[s + 2], d = x * x + y * y + z * z; if (d > this.r[own[t]]) this.r[own[t]] = d; } }
    this.mesh.geometry.attributes.position.needsUpdate = this.mesh.geometry.attributes.normal.needsUpdate = true; const k = calm ? 0.5 : 1;
    for (let s = 0; s < n; s++) {
      const x = c[s * 3], y = c[s * 3 + 1], z = c[s * 3 + 2]; this.r[s] = Math.sqrt(this.r[s]); this.bones[s].position.set(x, y, z); this.inv[s].makeTranslation(-x, -y, -z);
      const dx = x - cx, dz = z - cz, l = Math.hypot(dx, dz) || 1, R = Math.random, out = style === 'rubble' ? 0.8 + R() * 1.8 : style === 'mirror' ? 0.9 + R() * 1.7 : style === 'ash' ? R() * 0.5 : 0.5;
      this.v[s * 3] = (dx / l) * out * k; this.v[s * 3 + 1] = (style === 'rubble' ? R() * 1.6 : style === 'mirror' ? 0.3 + R() * 1.1 : style === 'ash' ? 0.2 + R() * 0.7 : 0) * k; this.v[s * 3 + 2] = (dz / l) * out * k;
      const sp = (style === 'rubble' ? 5 : style === 'mirror' ? 3 : style === 'glass' ? 6 : 1.2) * k; for (let a = 0; a < 3; a++) this.w[s * 3 + a] = (R() - 0.5) * 2 * sp;
    }
  }
  step(dt: number): void {
    if (dt <= 0) return; this.age += dt; const { v, w, at, style } = this;
    for (let s = 0; s < this.n; s++) {
      const i = s * 3, b = this.bones[s], late = (s * 0.618) % 1; let k = 1;
      if (style === 'rubble') {
        v[i + 1] -= 24 * dt; at[i] += v[i] * dt; at[i + 1] += v[i + 1] * dt; at[i + 2] += v[i + 2] * dt; const low = this.r[s] * 0.5;
        if (at[i + 1] < low) { at[i + 1] = Math.min(low, at[i + 1] + 6 * dt); if (v[i + 1] < 0) { v[i + 1] = v[i + 1] < -2 ? v[i + 1] * -0.22 : 0; v[i] *= 0.5; v[i + 2] *= 0.5; w[i] *= 0.4; w[i + 1] *= 0.4; w[i + 2] *= 0.4; } }
      } else if (style === 'ash') { v[i] += 1.6 * dt; at[i] += v[i] * dt; at[i + 1] += v[i + 1] * dt; at[i + 2] += v[i + 2] * dt; k = 1 - ss(0.05 + late * 0.3, 0.45 + late * 0.35, this.age); }
      else if (style === 'mirror') { at[i] += v[i] * dt; at[i + 1] += v[i + 1] * dt; at[i + 2] += v[i + 2] * dt; k = 1 - ss(0.35 + late * 0.35, 0.8 + late * 0.4, this.age); }
      else if (this.age < 0.14) { at[i] += v[i] * dt; at[i + 1] += v[i + 1] * dt; at[i + 2] += v[i + 2] * dt; } // 금이 벌어진다
      else { const q = 1 - Math.exp(-dt * (4 + 26 * (this.age - 0.14))); at[i] += (this.cx - at[i]) * q; at[i + 1] += (this.cy - at[i + 1]) * q; at[i + 2] += (this.cz - at[i + 2]) * q; k = 1 - 0.95 * ss(0.14, 0.55, this.age); } // 제 속으로 빨려 든다
      b.position.set(at[i], at[i + 1], at[i + 2]); W.set(w[i], w[i + 1], w[i + 2]); const a = W.length() * dt; if (a > 1e-6) b.quaternion.premultiply(Q.setFromAxisAngle(W.normalize(), a)); b.scale.setScalar(Math.max(0.001, k));
    }
  }
  dispose(): void { this.mesh.removeFromParent(); this.mesh.geometry.dispose(); this.mesh.skeleton.dispose(); }
}

/** 화면 쪽에서 넘겨주는 것: 효과 · 흔들림 (흔들림 줄이기는 View 가 반영한다) */
export interface Stagehand { fx: Fx; j: Juice; shake(v: number): void; tone: readonly string[]; calm: boolean; lite: boolean }
const DUST = '#e8dcc0', ASH = '#b8b0ac';
/** 순간마다 한 번 일어나는 일 [시각, 할 일] */
type Beat = [at: number, f: (b: Fall, h: Stagehand) => void];
const thud = (h: Stagehand, x: number, z: number, r: number, c: string, v: number): void => { h.fx.spark(x, 0.25, z, 14, c, { v: 4.5, up: 3.4, g: 12, s: 0.34, life: 0.6 }); h.j.wave('#ffffff', x, z, r, 0.35); h.j.put('crack', DUST, x, 0.07, z, { t: 0.9, hold: 0.55, s0: r * 0.35, s1: r * 0.7 }); h.shake(v); };
const splash = (b: Fall, h: Stagehand, side: number): void => { const [x, z] = b.spot(1.9, side); h.fx.spark(x, 0.3, z, 14, h.tone[2], { v: 3.4, up: 6, g: 18, s: 0.24, life: 0.6 }); h.j.wave(h.tone[1], x, z, 2.6, 0.4); h.j.wave(h.tone[2], x, z, 1.7, 0.3, 0.06); h.shake(0.22); };
const BEATS: Record<Fallen, Beat[]> = {
  golem: [[0.75, (b, h) => thud(h, b.x, b.z, 3.2, DUST, 0.3)], [1.1, (b, h) => { h.fx.spark(b.x, 1.6, b.z, 20, DUST, { v: 4, up: 3, g: 16, s: 0.36, life: 0.7, spread: 1 }); h.shake(0.3); }], [1.38, (b, h) => thud(h, b.x, b.z, 4, DUST, 0.35)]],
  hydra: [[0.6, (b, h) => splash(b, h, -1.5)], [0.9, (b, h) => splash(b, h, 1.5)], [1.2, (b, h) => splash(b, h, 0)], [1.55, (b, h) => { for (let i = 0; i < 3; i++) h.j.wave(h.tone[i], b.x, b.z, 3 + i * 1.6, 0.6, i * 0.08); h.fx.spark(b.x, 0.4, b.z, 18, h.tone[2], { v: 2.6, up: 4, g: 10, s: 0.2, life: 0.7, spread: 1.4 }); }]],
  griffon: [[0.12, (b, h) => h.fx.spark(b.x, 2.6, b.z, 12, '#ffffff', { v: 3.4, up: 2, g: 1.6, s: 0.22, life: 1.1, spread: 1 })], [0.5, (b, h) => h.fx.spark(b.x, 3, b.z, 10, h.tone[2], { v: 3, up: 1, g: 1.4, s: 0.2, life: 1.1, spread: 1.2 })], [1, (b, h) => { thud(h, b.x, b.z, 4, DUST, 0.42); h.fx.spark(b.x, 0.8, b.z, 14, '#ffffff', { v: 3.6, up: 4, g: 2.4, s: 0.2, life: 1, spread: 1 }); }]],
  giant: [[0.5, (b, h) => thud(h, b.x, b.z, 2.6, ASH, 0.26)], [1.15, (b, h) => { const [x, z] = b.spot(2.6, 0); thud(h, x, z, 4.6, ASH, 0.45); }], [1.25, (b, h) => { for (let i = 0; i < 4; i++) { const [x, z] = b.spot(0.6 + i * 1.3, 0); h.fx.spark(x, 0.7, z, 10, i % 2 ? '#8d8682' : ASH, { v: 1.6, up: 2.6, g: -1.2, s: 0.34, life: 1, spread: 0.7 }); h.fx.spark(x, 0.5, z, 3, '#ff9a5a', { v: 1, up: 2.4, g: -1, s: 0.14, life: 0.9, spread: 0.6 }); } }]],
  judge: [[0.08, (b, h) => { for (let i = 0; i < 4; i++) h.j.put('shard', '#d8c8ff', b.x, 1.2 + i * 0.5, b.z, { t: 0.25, wait: i * 0.05, s0: 0.4, s1: 1, sx: 0.08, sy: 3.4, roll: -1 + i * 0.7 }); h.fx.spark(b.x, 2, b.z, 14, '#c9c6d8', { v: 6, up: 3, g: 20, s: 0.18, life: 0.6, spread: 0.8 }); }], [1.05, (b, h) => { const [x, z] = b.spot(2.2, 0); thud(h, x, z, 5, DUST, 0.5); for (let i = -1; i < 2; i += 2) { const [p, q] = b.spot(2.2, i * 1.6); h.fx.spark(p, 0.2, q, 8, ASH, { v: 3.4, up: 1.6, g: 5, s: 0.36, life: 0.6 }); } }], [1.55, (b, h) => { const [x, z] = b.spot(2, 0); h.fx.spark(x, 0.4, z, 16, h.tone[1], { v: 1.4, up: 2.6, g: -2, s: 0.26, life: 0.8, spread: 1.6 }); }]],
  mu: [[0.85, (b, h) => { h.j.star('#ffffff', b.x, 2.4, b.z, 5, 4.4, 0.3, 0.03); h.shake(0.2); }], [1, (b, h) => { for (let i = 0; i < 3; i++) h.fx.suck(b.x, b.z, 5 - i, h.tone[1], 0.35, i * 0.08); }], [1.36, (b, h) => { h.j.star('#ffffff', b.x, 2.4, b.z, 4, 3.2, 0.25, 0.08); h.shake(0.3); }]],
  echo: [[0.8, (b, h) => { for (let i = 0; i < 3; i++) h.j.wave(['#ffffff', h.tone[2], h.tone[1]][i], b.x, b.z, 3 + i * 2, 0.55, i * 0.1); ['#ff8a4a', '#6ac8ff', '#8aff9a', '#e0b070', '#ffe04a', '#c07aff'].forEach((c, i) => h.fx.spark(b.x + Math.sin(i) * 0.8, 1.2 + i * 0.35, b.z, 5, c, { v: 3, up: 1.6, g: 0, s: 0.18, life: 0.9, spread: 0.6 })); }]],
};

/** 쓰러지는 보스 하나. View 가 쓰러진 순간 만들고, 보스를 치울 때 버린다 */
export class Fall {
  private pose = new Pose(); private from: Record<string, [number, number, number]> = {}; private rx0: number; private last = 0; private shards: Shards | null = null; private body: T.SkinnedMesh | null; private spots: number[] = []; private gone: { value: number } | undefined;
  constructor(private id: Fallen, private q: BossModel, readonly x: number, readonly z: number, private y0: number, private dir: number, private sc: number) {
    for (const n of NAMES) { const o = q.parts[n]; if (o) this.from[n] = [o.rotation.x, o.rotation.y, o.rotation.z]; }
    this.rx0 = q.root.rotation.x; this.body = bodyOf(q.root); this.gone = q.root.userData.gone as { value: number } | undefined;
    // 바닥에 닿을 만한 점: 뼈마다 열네 방향으로 가장 먼 정점
    const g = this.body?.geometry; if (g?.attributes.skinIndex) {
      const p = g.attributes.position, si = g.attributes.skinIndex, sw = g.attributes.skinWeight, best = new Map<number, [number, number]>();
      for (let i = 0; i < p.count; i++) { let b = 0, bw = -1; for (let j = 0; j < 4; j++) { const k = sw.getComponent(i, j); if (k > bw) { bw = k; b = si.getComponent(i, j); } } const x = p.getX(i), y = p.getY(i), z = p.getZ(i); for (let d = 0; d < 14; d++) { const v = d < 6 ? [x, -x, y, -y, z, -z][d] : (d & 1 ? x : -x) + (d & 2 ? y : -y) + (d < 10 ? z : -z), k = b * 14 + d, o = best.get(k); if (!o || v > o[1]) best.set(k, [i, v]); } }
      this.spots = [...new Set([...best.values()].map(([i]) => i))];
    }
  }
  /** 보스가 보는 쪽으로 f, 옆으로 s 만큼 떨어진 바닥 */
  spot(f: number, s: number): [number, number] { const a = Math.sin(this.dir), c = Math.cos(this.dir); return [this.x + a * f + c * s, this.z + c * f - a * s]; }
  /** 발밑 그림자의 크기 */
  get shade(): number { return 1 - this.pose.gone; }
  /** 가장 낮은 점이 바닥보다 얼마나 아래에 있는가 */
  private sunk(): number {
    const b = this.body; if (!b || !this.spots.length) return 0; this.q.root.updateMatrixWorld(true); b.skeleton.update();
    const p = b.geometry.attributes.position, si = b.geometry.attributes.skinIndex, sw = b.geometry.attributes.skinWeight, m = b.skeleton.boneMatrices!; let low = 0;
    for (const i of this.spots) { let y = 0; for (let j = 0; j < 4; j++) { const k = sw.getComponent(i, j); if (k) { const o = si.getComponent(i, j) * 16; y += k * (m[o + 1] * p.getX(i) + m[o + 5] * p.getY(i) + m[o + 9] * p.getZ(i) + m[o + 13]); } } if (y < low) low = y; }
    return -low;
  }
  update(t: number, h: Stagehand): void {
    const p = this.pose, was = this.last, q = this.q, r = q.root; if (t < was) return; this.last = t; p.clear(); POSE[this.id](p, t, this.y0, h.calm);
    for (const [at, f] of BEATS[this.id]) if (was < at && t >= at) f(this, h);
    if (this.gone) this.gone.value = p.gone; const brk = BREAK[this.id];
    if (this.shards?.out) this.shards.step(t - was);
    else {
      // 쓰러지기 직전의 몸짓에서 0.16초에 걸쳐 이어진다
      const k = ss(0, 0.16, t), [sx, sz] = this.spot(0, p.side), s = this.sc; r.position.set(sx, p.y, sz); r.rotation.set(this.rx0 * (1 - k) + p.rx, this.dir, p.rz, 'YXZ'); r.scale.set(s * p.sw, s * p.sy, s * p.sw);
      for (const n of NAMES) { const o = q.parts[n], a = this.from[n]; if (!o || !a) continue; const b = p.bend[n]; o.rotation.set(a[0] * (1 - k) + b[0], a[1] * (1 - k) + b[1], a[2] * (1 - k) + b[2]); }
      r.position.y += this.sunk();
      if (brk && this.body && this.gone && !this.shards) this.shards = new Shards(this.body, brk[1], h.lite ? 12 : brk[1] === 'mirror' || brk[1] === 'glass' ? 30 : 22, h.calm);
      if (brk && t >= brk[0] && this.shards && r.parent) { this.shards.release(this.x, 2.4, this.z); r.parent.add(this.shards.mesh); r.visible = false; }
      else if (!this.gone) r.scale.multiplyScalar(Math.max(0.001, 1 - p.gone)); // 던전 모델로 대신할 때: 지워지는 재질이 없어 작아지며 사라진다
      else r.visible = p.gone < 1;
    }
    if (this.shards?.out) this.shards.mesh.visible = p.gone < 1;
  }
  dispose(): void { this.shards?.dispose(); this.shards = null; }
}


/**
 * 기사 보스: 쓰러지는 동작을 무릎 꿇은 데서 멈추고, 그대로 머문다 (이어지는 장면에서 말을 한다).
 * 잿빛 기사는 뒤로 밀리며 버티다 끝내 검을 짚고 무너지고, 세라엘은 바로 주저앉았다가 일어서려다 다시 무릎을 꿇는다.
 * knee: 던전 기사의 쓰러지는 동작 안의 자리 (0 서 있다 · 0.35 안팎 한쪽 무릎 · 1 엎어진다) · lean 앞으로 숙임 · back 뒤로 밀린 거리 · at 무릎이 바닥에 닿는 순간 · plant 무기를 바닥에 짚는다
 */
export function kneel(id: string, t: number): { knee: number; lean: number; back: number; at: number; plant: number } {
  if (id === 'ashen') return { knee: 0.08 * ss(0, 0.3, t) + 0.3 * ss(0.62, 1, t), lean: -0.3 * bell(0, 0.55, t) + 0.1 * ss(0.95, 1.3, t), back: 0.45 * ss(0, 0.25, t) + 0.4 * ss(0.32, 0.6, t), at: 0.95, plant: ss(0.6, 0.95, t) };
  return { knee: 0.31 * ss(0.1, 0.42, t) - 0.17 * bell(0.85, 1.45, t), lean: -0.18 * bell(0, 0.3, t) + 0.16 * ss(1.2, 1.55, t), back: 0.35 * ss(0, 0.3, t), at: 0.4, plant: 0 };
}
