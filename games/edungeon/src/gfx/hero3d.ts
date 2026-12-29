/**
 * 3D 모델 직업 여섯 × 남녀. 파일은 scripts/knight-glb.mjs 로 만든다: 몸은 하나씩, 동작(knight-moves.glb)은 모두 같이 쓴다.
 * 기사마다 뼈의 기본 각도가 조금씩 달라서, 두 '살 붙인 자세'의 차이(pre · post)를 곱해 동작을 옮긴다.
 * 동작에서 뼈마다 목표 각도를 뽑아 지금 각도에서 그쪽으로 돌린다: 어떤 동작에서 어떤 동작으로 가도 튀지 않는다.
 * 달리기는 '움직인 거리'로 넘겨서 발이 땅에서 미끄러지지 않는다. 무기와 망토는 코드로 만들어 뼈에 단다.
 */
import * as T from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { clone } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { ELEMS, type Elem, type Sex, type Shape } from '../../../../supabase/functions/_shared/edungeon/data.ts';
import { STRIKE, type World } from '../sim/world.ts';
import { KEEP, RIM, mesh, skin, toon } from './kit';
import { prop } from './prop3d';
import { LOOK, weapon } from './knight';
import movesGlb from '../art/knight-moves.glb?url';

const FILES = Object.fromEntries(Object.entries(import.meta.glob<string>('../art/knight-*-[mf].{glb,webp}', { eager: true, query: '?url', import: 'default' })).map(([k, v]) => [k.slice(k.lastIndexOf('knight-') + 7), v]));
type Who = `${Elem}-${Sex}`;
const CLIPS = ['idle', 'run', 'atk', 'hit', 'dead', 'charge', 'thrust', 'ult', 'bow', 'roll', 'cast', 'ritual'] as const;
type Clip = (typeof CLIPS)[number];
interface Moves { clips: Record<Clip, T.AnimationClip>; rest: Map<string, T.Quaternion>; hipY: number }
export interface HeroModel { scene: T.Object3D; map: T.Texture; moves: Moves }
const got: Partial<Record<Who, HeroModel>> = {}, asked: Partial<Record<Who, Promise<void>>> = {}; let moves: Promise<Moves> | null = null;
/** 뼈마다 기본 자세의 전체 각도 */
const restOf = (o: T.Object3D): Map<string, T.Quaternion> => { const m = new Map<string, T.Quaternion>(); o.updateMatrixWorld(true); o.traverse((b) => m.set(b.name, b.getWorldQuaternion(new T.Quaternion()))); return m; };
const loadMoves = (): Promise<Moves> => (moves ??= new GLTFLoader().loadAsync(movesGlb).then((g) => ({ clips: Object.fromEntries(CLIPS.map((n) => [n, g.animations.find((a) => a.name === n)!])) as Moves['clips'], rest: restOf(g.scene), hipY: g.scene.getObjectByName('Hips')!.position.y }), (e) => { moves = null; throw e; }));
/** 다 받았으면 모델, 아니면 null (받는 대로 done). 못 받으면 임시 모델로 계속 한다 */
export function loadHero(elem: Elem, sex: Sex, done: () => void): HeroModel | null {
  const e: Who = `${elem}-${sex}`; if (got[e]) return got[e]!; const f = [FILES[e + '.glb'], FILES[e + '.webp']];
  asked[e] ??= Promise.all([new GLTFLoader().loadAsync(f[0]), new T.TextureLoader().loadAsync(f[1]), loadMoves()]).then(([g, map, mv]) => {
    map.flipY = false; map.anisotropy = 4; map.colorSpace = T.SRGBColorSpace; got[e] = { scene: g.scene, map, moves: mv };
  });
  asked[e]!.then(done, () => { delete asked[e]; }); return null;
}
/** 직업을 고르는 동안 나머지 직업도 미리 받아 둔다 (지금 보는 것을 다 받은 뒤에) */
export function warmHeroes(first: Elem, sex: Sex): void { const rest = (): void => { for (const e of ELEMS) loadHero(e, sex, () => undefined); }; if (loadHero(first, sex, rest)) rest(); }

const SCALE = 1.3;
/** 카메라가 위에서 45도로 보므로 고개를 들어 얼굴이 보이게 한다 */
const UP = 0.42, CHIN = new T.Quaternion().setFromAxisAngle(new T.Vector3(1, 0, 0), -UP);
/** 달릴 때 몸 전체를 진행 방향으로 숙이는 각도. 든 턱(UP)도 달리는 동안만 되돌린다: 그대로 두면 고개를 뒤로 젖히고 달리는 것처럼 보인다 */
const LEAN = 0.07;
/** 달리기 한 바퀴(두 걸음)에 나아가는 거리: 디딘 발이 뒤로 가는 빠르기를 재서 정했다 */
const RUN_LEN = 3.3 * SCALE;
/** 3연타 동작에서 타마다 [들어 올림, 맞는 순간, 끝] (초) */
const CUTS = [[0.62, 0.76, 1.0], [1.36, 1.54, 1.78], [2.12, 2.29, 2.62]];
/** 멀리 쏘는 직업의 공격 [동작, 들어 올림, 쏘는 순간, 끝] */
const AIM: Partial<Record<Elem, [Clip, number, number, number]>> = { lightning: ['bow', 2.12, 2.42, 3.2], dark: ['cast', 0.42, 0.68, 1.2] };
const LOWER = /^(Hips|LeftUpLeg|LeftLeg|LeftFoot|LeftToeBase|RightUpLeg|RightLeg|RightFoot|RightToeBase)$/;
/** 스킬 동작 [동작, 시작, 맞는 순간, 끝 (동작 안의 초), 전체 길이(초)]. 피해는 누르는 순간 들어가므로 휘두르기 직전부터 시작한다 */
type Act = [Clip, number, number, number, number];
const ACT: Record<'dash' | 'jet' | 'nova' | 'spin' | 'bow' | 'roll' | 'cast' | 'raise' | 'press', Act> = { bow: ['bow', 2.2, 2.45, 3.4, 0.5], roll: ['roll', 0.45, 0.72, 1.75, 0.42], cast: ['cast', 0.42, 0.68, 1.15, 0.36], raise: ['ritual', 1.55, 1.9, 2.3, 0.7], press: ['ritual', 0.42, 0.72, 1.3, 0.55], dash: ['thrust', 0.6, 0.82, 1.0, 0.3], jet: ['thrust', 0.66, 0.86, 1.0, 0.42], nova: ['ult', 0.88, 1.22, 1.6, 0.55], spin: ['charge', 1.03, 1.26, 1.5, 0.42] };
const actOf = (s: Shape, e: Elem): Act => ACT[s === 'roll' ? 'roll' : s === 'blink' ? 'cast' : e === 'dark' && (s === 'meteor' || s === 'summon' || s === 'storm') ? 'raise' : e === 'dark' && s === 'wave' ? 'cast' : e === 'lightning' ? 'bow' : e === 'dark' ? 'press' : s === 'dash' || s === 'jet' || s === 'nova' ? s : s === 'leap' || s === 'spikes' || s === 'summon' || s === 'buff' || s === 'meteor' ? 'nova' : 'spin'];
/** 쓰러지는 동작에서 쓰는 구간과 걸리는 시간 */
const FALL = [1.24, 2.72, 1.05];
interface Joint { b: T.Object3D; low: boolean; pre: T.Quaternion; post: T.Quaternion; q: Partial<Record<Clip, T.Interpolant>> }

export class Hero3D {
  readonly root = new T.Group(); readonly mat: T.MeshToonMaterial; private bits = skin(); private flash = { value: 0 }; readonly triangles: number; /** 발끝에서 머리끝까지 (칸): 고르는 화면에서 모두 같은 크기로 보이게 */ tall = 2;
  private joints: Joint[] = []; private hips!: T.Object3D; private hipY: Partial<Record<Clip, T.Interpolant>> = {}; private cape: T.Mesh; private capeAt = new T.Group(); private capeQ = new T.Quaternion(); private t = 0; private amp = 0; private lean = 0; private hipK = 1; private act: Act | null = null; private actT = 0; private cast0 = 0; private hitT = 9; private hurt0 = 0; private deadT = 0; private look = 1; private turn = 0; private head!: T.Object3D; private left!: T.Object3D; private aside = 0; private kept: T.Quaternion[] | null = null; private headQ = new T.Quaternion();
  /** 달릴 때 고개를 숙인다. 멈춘 종(ebell)은 제 동작을 덧입힌 뒤에 직접 숙이므로 끈다 */ bow = true; private run = 0; private raised: T.Quaternion | null = null;
  constructor(readonly elem: Elem, private m: HeroModel, readonly sex: Sex = 'm', readonly arm = 0) {
    const flash = this.flash; this.mat = toon({ map: m.map, color: '#b4aeae', emissive: '#3a3a40', emissiveMap: m.map });
    this.mat.onBeforeCompile = (s) => { s.uniforms.uFlash = flash; s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nuniform float uFlash;').replace('#include <opaque_fragment>', KEEP + RIM + 'outgoingLight = mix(outgoingLight, vec3(1.0), uFlash);\n#include <opaque_fragment>'); };
    const body = clone(m.scene); this.root.add(body); let n = 0; const skins: T.SkinnedMesh[] = [];
    body.traverse((o) => { if (o instanceof T.Mesh) { o.material = this.mat; o.castShadow = true; o.frustumCulled = false; if (o instanceof T.SkinnedMesh) skins.push(o); n += (o.geometry.index?.count ?? 0) / 3; } });
    const mine = restOf(body), rest = m.moves.rest; this.hipK = body.getObjectByName('Hips')!.position.y / m.moves.hipY;
    for (const c of CLIPS) for (const tr of m.moves.clips[c].tracks) {
      const at = tr.name.lastIndexOf('.'), name = tr.name.slice(0, at), b = body.getObjectByName(name); if (!b) continue;
      const it = (tr as T.KeyframeTrack & { createInterpolant(): T.Interpolant }).createInterpolant();
      if (tr.name.endsWith('.position')) { this.hips = b; this.hipY[c] = it; continue; }
      let j = this.joints.find((x) => x.b === b); if (!j) {
        const up = b.parent!.name, pre = mine.get(up)!.clone().invert().multiply(rest.get(up) ?? mine.get(up)!), post = rest.get(name)!.clone().invert().multiply(mine.get(name)!);
        if (name === 'Head') post.premultiply(CHIN); this.joints.push((j = { b, low: LOWER.test(name), pre, post, q: {} }));
      } j.q[c] = it;
    }
    // 칼 · 망토: 처음 자세(팔을 벌린 자세)에서 자리를 잡아 뼈에 단다
    this.root.updateMatrixWorld(true);
    const back = body.getObjectByName('Spine')!, A = new T.Vector3(), B = new T.Vector3();
    const v = arm % 2, aim = elem === 'lightning' || (elem === 'dark' && v === 1); // 활 · 석궁 · 마도서는 왼손
    for (const side of elem === 'wind' ? ['Right', 'Left'] : [aim ? 'Left' : 'Right']) { // 바람은 두 손에
      const hand = body.getObjectByName(side + 'Hand')!; hand.getWorldPosition(A); body.getObjectByName(side + 'ForeArm')!.getWorldPosition(B); const arm3 = A.clone().sub(B).normalize();
      const w = prop('w-' + elem + v, () => { const o = mesh(weapon(elem, LOOK[elem], v), this.bits); o.castShadow = true; o.frustumCulled = false; return o; }, {}, (_m, slot) => { if (elem === 'lightning' && v === 0) slot.add(new T.Line(new T.BufferGeometry().setFromPoints([new T.Vector3(0, 0.83, -0.12), new T.Vector3(0, -0.83, -0.12)]), new T.LineBasicMaterial({ color: '#fff2b8' }))); }); w.scale.setScalar(0.72);
      w.position.copy(A).addScaledVector(arm3, 0.09); w.quaternion.setFromUnitVectors(new T.Vector3(0, 1, 0), arm3.clone().multiplyScalar(0.55).add(new T.Vector3(0, 0, 1)).normalize());
      if (aim) { const f = arm3, up = new T.Vector3(0, 0, 1).addScaledVector(f, -f.z).normalize(); w.quaternion.setFromRotationMatrix(new T.Matrix4().makeBasis(new T.Vector3().crossVectors(up, f), up, f)); if (elem === 'dark') w.position.addScaledVector(up, 0.1); }
      if (v && (elem === 'water' || elem === 'earth')) w.rotateY(Math.PI / 2); // 날이 휘두르는 쪽을 보게
      this.root.add(w); hand.attach(w);
    }
    this.cape = new T.Mesh(capeGeo(elem), toon({ vertexColors: true, side: T.DoubleSide })); this.cape.castShadow = true; this.cape.frustumCulled = false;
    back.getWorldPosition(B); this.capeAt.position.set(0, B.y + 0.1, B.z - 0.13); this.capeAt.add(this.cape); this.root.add(this.capeAt); back.attach(this.capeAt); this.capeQ.copy(this.capeAt.quaternion); // 등뼈의 축은 몸마다 다르다
    body.getObjectByName('Head')!.scale.setScalar(1.14); // 작게 보이므로 머리를 조금 키운다
    { const box = new T.Box3(); this.root.updateMatrixWorld(true); for (const s of skins) { s.skeleton.update(); s.computeBoundingBox(); box.union(s.boundingBox!.clone().applyMatrix4(s.matrixWorld)); } this.tall = Math.max(1, box.max.y) * SCALE; }
    this.triangles = n; this.root.scale.setScalar(SCALE); this.apply('idle', 0, 'idle', 0, 1);
    this.head = body.getObjectByName('Head')!; this.left = body.getObjectByName('LeftArm')!; this.aside = elem === 'wind' || aim ? 0.75 : 0; this.headQ.copy(mine.get('Head')!); this.root.updateMatrixWorld(true);
    // 대기 동작에서 가슴과 골반이 바라보는 쪽
    { const yaw = (b: string): number => { const d = new T.Vector3(0, 0, 1).applyQuaternion(body.getObjectByName(b)!.getWorldQuaternion(new T.Quaternion()).multiply(mine.get(b)!.clone().invert())); return Math.atan2(d.x, d.z); }; this.turn = -yaw(back.name); }
  }
  /** 고르는 화면: 뒤로 tilt 만큼 눕혀 카메라를 똑바로 보게 한다. 대기 동작은 몸을 옆으로 튼 자세라, 튼 만큼 되돌리고 고개도 정면으로 */
  front(tilt: number, calm: boolean, dt: number): void {
    this.look += ((calm ? 1 : 0) - this.look) * (1 - Math.exp(-dt / 0.12)); this.root.rotation.set(tilt, this.turn, 0, 'XYZ'); this.root.updateMatrixWorld(true);
    this.kept = [this.head.quaternion.clone(), this.left.quaternion.clone()]; const up = Q.setFromAxisAngle(X, tilt).clone(), p = this.head.parent!.getWorldQuaternion(new T.Quaternion()).invert();
    this.head.quaternion.slerp(p.multiply(up).multiply(this.headQ), this.look);
    // 왼손에 든 것(쌍검 · 활 · 책)이 얼굴을 가리지 않게 왼팔을 바깥으로 벌린다
    if (this.aside) { const g = this.left.parent!.getWorldQuaternion(new T.Quaternion()), r = new T.Quaternion().setFromAxisAngle(new T.Vector3(0, 1, 0).applyQuaternion(up), this.aside * this.look); this.left.quaternion.premultiply(g.clone().invert().multiply(r).multiply(g)); }
  }
  private apply(low: Clip, lt: number, up: Clip, ut: number, k: number): void {
    for (const j of this.joints) { const c = j.low ? low : up, v = j.q[c]?.evaluate(j.low ? lt : ut); if (!v) continue; Q.fromArray(v as unknown as number[]).premultiply(j.pre).multiply(j.post); j.b.quaternion.slerp(Q, k); }
    const y = this.hipY[low]?.evaluate(lt); if (y) this.hips.position.set(0, this.hips.position.y + ((y as unknown as number[])[1] * this.hipK - this.hips.position.y) * k, 0).setX(0);
  }
  pose(w: World, dt: number): void {
    if (this.kept) { this.head.quaternion.copy(this.kept[0]); this.left.quaternion.copy(this.kept[1]); this.kept = null; }
    if (this.raised) { this.head.quaternion.copy(this.raised); this.raised = null; } // 지난번에 숙인 고개를 되돌린다 (지금 각도에서 이어 가므로, 두면 쌓인다)
    const h = w.hero; this.t += dt; this.flash.value = this.bits.flash.value = h.hurtT > 0.1 ? 0.35 : 0;
    this.root.position.set(h.x, 0, h.z); this.root.rotation.set(0, h.dash?.soft && h.dash.sk.shape === 'roll' ? Math.atan2(h.dash.vx, h.dash.vz) : h.dir, 0, 'YXZ');
    this.deadT = h.dead ? this.deadT + dt : 0; this.hitT += dt; if (h.hurtT > this.hurt0) this.hitT = 0; this.hurt0 = h.hurtT;
    if (h.cast > this.cast0) { this.act = actOf(w.skills[h.castI].shape, this.elem); this.actT = 0; } else this.actT += dt; this.cast0 = h.cast;
    if (this.act && (this.actT > this.act[4] || h.atkT > 0 || (h.moving && h.cast <= 0 && !h.dash))) this.act = null;
    this.lean += ((h.dash && !h.dash.soft ? 0.3 : 0) - this.lean) * (1 - Math.exp(-dt / 0.04));
    const moving = h.moving && !h.dash && !h.dead; this.amp += ((moving ? 1 : 0) - this.amp) * (1 - Math.exp(-dt / 0.08));
    const D = this.m.moves.clips, idle = this.t % D.idle.duration, back = Math.cos(Math.atan2(h.vx, h.vz) - h.dir) < -0.2 ? -1 : 1, run = ((((h.walk / RUN_LEN) * back) % 1) + 1) % 1 * D.run.duration;
    let low: Clip = moving ? 'run' : 'idle', lt = moving ? run : idle, up = low as Clip, ut = lt, tau = 0.055;
    if (h.dead) { low = up = 'dead'; lt = ut = FALL[0] + (FALL[1] - FALL[0]) * Math.min(1, this.deadT / FALL[2]); tau = 0.05; }
    else if (h.atkT > 0) {
      const far = AIM[this.elem], c = far ? (far.slice(1) as number[]) : CUTS[Math.max(0, h.combo - 1)], p = h.atkLen - h.atkT; up = far ? far[0] : 'atk'; tau = 0.018;
      ut = p < STRIKE ? c[0] + (c[1] - c[0]) * (p / STRIKE) : c[1] + (c[2] - c[1]) * Math.min(1, (p - STRIKE) / Math.max(0.05, h.atkLen - STRIKE));
      if (!moving) { low = up; lt = ut; }
    } else if (this.act) {
      const [c, a, b, e, len] = this.act, p = this.actT / len; up = c; tau = 0.022; ut = p < 0.25 ? a + (b - a) * p * 4 : b + (e - b) * (p - 0.25) / 0.75;
      if (!moving) { low = c; lt = ut; }
    } else if (this.hitT < 0.3) { up = 'hit'; ut = 0.6 + this.hitT; tau = 0.035; if (!moving) { low = 'hit'; lt = ut; } }
    this.apply(low, lt, up, ut, dt > 0 ? 1 - Math.exp(-dt / tau) : 0);
    this.run += ((this.bow && up === 'run' ? 1 : 0) - this.run) * (dt > 0 ? 1 - Math.exp(-dt / 0.09) : 0); if (this.run < 0.002) this.run = 0;
    if (this.run) { // 몸의 가로축으로 앞으로 돌린다
      this.raised = this.head.quaternion.clone(); const p = new T.Quaternion(); for (let o = this.head.parent; o && o !== this.root; o = o.parent) p.premultiply(o.quaternion);
      Q.setFromAxisAngle(X, UP * this.run).multiply(p); this.head.quaternion.premultiply(p.invert().multiply(Q));
    }
    this.root.rotation.x = this.lean + LEAN * this.run;
    // 망토: 달리면 뒤로 뜨고 끝이 물결친다
    const g = this.cape.geometry.attributes.position, rest = this.cape.geometry.userData.rest as number[], len = this.cape.geometry.userData.len as number, up0 = h.dead ? 0.05 : 0.1 + this.amp * 0.75 + this.lean;
    for (let i = 0; i < g.count; i++) { const v = rest[i * 3 + 1] / -len; g.setZ(i, -v * v * 0.1 + Math.sin(this.t * 9 - v * 4 + rest[i * 3] * 5) * 0.055 * v * (0.35 + this.amp)); }
    g.needsUpdate = true; this.capeAt.quaternion.slerp(Q.setFromAxisAngle(X, up0).premultiply(this.capeQ), dt > 0 ? 1 - Math.exp(-dt / 0.09) : 0);
  }
  dispose(): void { this.mat.dispose(); this.bits.dispose(); this.cape.geometry.dispose(); (this.cape.material as T.Material).dispose(); this.root.traverse((o) => { if (o instanceof T.SkinnedMesh) o.skeleton.dispose(); }); }
}
const Q = new T.Quaternion(), X = new T.Vector3(1, 0, 0);
/** 망토 [위 색, 끝 색]: 불은 불꽃, 물은 물결, 땅은 돌 조각처럼 끝이 갈라지고 바람은 두 갈래 목도리다 */
const CAPE: Record<Elem, [string, string]> = { fire: [LOOK.fire.cape, LOOK.fire.lite], water: ['#1f6a94', '#9be8ee'], wind: ['#3f9a4e', '#d8f5bf'], earth: ['#5a3a22', '#cbb08a'], lightning: ['#4b2f8c', '#ffd83a'], dark: ['#2c1846', '#b45cf0'] };
function capeGeo(e: Elem): T.BufferGeometry {
  const len = e === 'wind' ? 0.92 : e === 'earth' ? 0.66 : e === 'lightning' ? 0.6 : e === 'dark' ? 0.86 : 0.72, strips = e === 'wind' ? [-1, 1] : [0], ca = new T.Color(CAPE[e][0]), cb = new T.Color(CAPE[e][1]), c = new T.Color(), pos: number[] = [], col: number[] = [], idx: number[] = [];
  const N = e === 'wind' ? 2 : 8, M = 7;
  for (const s of strips) {
    const base = pos.length / 3;
    for (let j = 0; j <= M; j++) for (let i = 0; i <= N; i++) {
      const v = j / M, u = i / N - 0.5, end = v > 0.99;
      const cut = !end ? 0 : e === 'fire' || e === 'dark' ? (i % 2 ? 0.16 : 0) : e === 'lightning' ? (i % 4) * 0.05 : e === 'water' ? 0.05 + 0.05 * Math.cos(u * 25) : e === 'earth' ? (i % 4 < 2 ? 0.09 : 0) : u < 0 ? 0.12 : 0;
      const x = s ? s * (0.07 + 0.1 * v) + u * (0.13 + 0.05 * v) : u * (0.36 + 0.26 * v);
      pos.push(x, -v * len + cut, 0); c.copy(ca).lerp(cb, end ? 1 : v > 0.75 ? 0.4 : 0); col.push(c.r, c.g, c.b);
      if (j && i) { const a = base + j * (N + 1) + i; idx.push(a - N - 2, a - 1, a, a - N - 2, a, a - N - 1); }
    }
  }
  const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); g.setAttribute('color', new T.Float32BufferAttribute(col, 3)); g.setIndex(idx); g.computeVertexNormals(); g.userData = { rest: pos.slice(), len }; return g;
}
