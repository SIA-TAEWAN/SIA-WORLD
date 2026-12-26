/**
 * 3D 모델 기사 (지금은 불 기사만, 나머지는 knight.ts 의 임시 모델). 파일은 scripts/knight-glb.mjs 로 만든다.
 * 동작(idle · run · atk)에서 뼈마다 목표 각도를 뽑아 지금 각도에서 그쪽으로 돌린다: 어떤 동작에서 어떤 동작으로 가도 튀지 않는다.
 * 달리기는 '움직인 거리'로 넘겨서 발이 땅에서 미끄러지지 않는다. 칼과 망토는 코드로 만들어 뼈에 단다.
 */
import * as T from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { clone } from 'three/examples/jsm/utils/SkeletonUtils.js';
import type { Elem } from '../../../../supabase/functions/_shared/edungeon/data.ts';
import { STRIKE, type World } from '../sim/world.ts';
import { mesh, skin, toon } from './kit';
import { LOOK, weapon } from './knight';
import fireGlb from '../art/knight-fire.glb?url';
import fireTex from '../art/knight-fire.webp?url';

const FILES: Partial<Record<Elem, [string, string]>> = { fire: [fireGlb, fireTex] };
type Clip = 'idle' | 'run' | 'atk';
export interface HeroModel { scene: T.Object3D; map: T.Texture; clips: Record<Clip, T.AnimationClip> }
const got: Partial<Record<Elem, HeroModel>> = {}, asked: Partial<Record<Elem, Promise<void>>> = {};
/** 다 받았으면 모델, 아니면 null (받는 대로 done). 못 받으면 임시 모델로 계속 한다 */
export function loadHero(e: Elem, done: () => void): HeroModel | null {
  const f = FILES[e]; if (!f || got[e]) return got[e] ?? null;
  asked[e] ??= Promise.all([new GLTFLoader().loadAsync(f[0]), new T.TextureLoader().loadAsync(f[1])]).then(([g, map]) => {
    map.flipY = false; map.colorSpace = T.SRGBColorSpace; const c = (n: Clip) => g.animations.find((a) => a.name === n)!;
    got[e] = { scene: g.scene, map, clips: { idle: c('idle'), run: c('run'), atk: c('atk') } };
  });
  asked[e]!.then(done, () => { delete asked[e]; }); return null;
}

const SCALE = 1.3;
/** 그림이 있는 모델은 명암 차를 줄이고 어둡게 받는다: 그대로 두면 횃불 빛에 색이 날아가고 머리카락이 자글거린다 */
const soft = new T.DataTexture(new Uint8Array([165, 165, 165, 255, 205, 205, 205, 255, 255, 255, 255, 255]), 3, 1); soft.minFilter = soft.magFilter = T.NearestFilter; soft.needsUpdate = true;
/** 카메라가 위에서 45도로 보므로 고개를 들어 얼굴이 보이게 한다 */
const CHIN = new T.Quaternion().setFromAxisAngle(new T.Vector3(1, 0, 0), -0.42);
/** 달리기 한 바퀴(두 걸음)에 나아가는 거리: 디딘 발이 뒤로 가는 빠르기를 재서 정했다 */
const RUN_LEN = 3.3 * SCALE;
/** 3연타 동작에서 타마다 [들어 올림, 맞는 순간, 끝] (초) */
const CUTS = [[0.62, 0.76, 1.0], [1.36, 1.54, 1.78], [2.12, 2.29, 2.62]];
const LOWER = /^(Hips|LeftUpLeg|LeftLeg|LeftFoot|LeftToeBase|RightUpLeg|RightLeg|RightFoot|RightToeBase)$/;
interface Joint { b: T.Object3D; low: boolean; q: Partial<Record<Clip, T.Interpolant>> }

export class Hero3D {
  readonly root = new T.Group(); readonly mat: T.MeshToonMaterial; private line = new T.MeshBasicMaterial({ color: '#1c0d12', side: T.BackSide }); private bits = skin(); private flash = { value: 0 }; readonly triangles: number;
  private joints: Joint[] = []; private hips!: T.Object3D; private hipY: Partial<Record<Clip, T.Interpolant>> = {}; private cape: T.Mesh; private capeAt = new T.Group(); private t = 0; private amp = 0; private fall = 0; private lean = 0;
  constructor(readonly elem: Elem, private m: HeroModel) {
    const flash = this.flash; this.mat = toon({ map: m.map, gradientMap: soft, color: '#77706f', emissive: '#8c8c92', emissiveMap: m.map });
    this.mat.onBeforeCompile = (s) => { s.uniforms.uFlash = flash; s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nuniform float uFlash;').replace('#include <opaque_fragment>', 'outgoingLight = mix(outgoingLight, vec3(1.0), uFlash);\n#include <opaque_fragment>'); };
    const body = clone(m.scene); this.root.add(body); let n = 0; const skins: T.SkinnedMesh[] = [];
    // 외곽선: 살짝 부풀린 뒷면을 어둡게 한 번 더 그린다 (바닥과 몸이 섞이지 않게)
    this.line.onBeforeCompile = (s) => { s.vertexShader = s.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\ntransformed += normalize(normal) * 0.022;').replace('#include <project_vertex>', '#include <project_vertex>\ngl_Position.z += 0.004;'); };
    body.traverse((o) => { if (o instanceof T.Mesh) { o.material = this.mat; o.castShadow = true; o.frustumCulled = false; if (o instanceof T.SkinnedMesh) skins.push(o); n += (o.geometry.index?.count ?? 0) / 3; } });
    for (const o of skins) { const e = new T.SkinnedMesh(o.geometry, this.line); e.bind(o.skeleton, o.bindMatrix); e.frustumCulled = false; e.position.copy(o.position); e.quaternion.copy(o.quaternion); e.scale.copy(o.scale); o.parent!.add(e); }
    for (const c of ['idle', 'run', 'atk'] as const) for (const tr of m.clips[c].tracks) {
      const at = tr.name.lastIndexOf('.'), name = tr.name.slice(0, at), b = body.getObjectByName(name); if (!b) continue;
      const it = (tr as T.KeyframeTrack & { createInterpolant(): T.Interpolant }).createInterpolant();
      if (tr.name.endsWith('.position')) { this.hips = b; this.hipY[c] = it; continue; }
      let j = this.joints.find((x) => x.b === b); if (!j) this.joints.push((j = { b, low: LOWER.test(name), q: {} })); j.q[c] = it;
    }
    // 칼 · 망토: 처음 자세(팔을 벌린 자세)에서 자리를 잡아 뼈에 단다
    this.root.updateMatrixWorld(true);
    const hand = body.getObjectByName('RightHand')!, fore = body.getObjectByName('RightForeArm')!, back = body.getObjectByName('Spine')!, A = new T.Vector3(), B = new T.Vector3();
    hand.getWorldPosition(A); fore.getWorldPosition(B); const arm = A.clone().sub(B).normalize();
    const sword = mesh(weapon(elem, LOOK[elem]), this.bits); sword.castShadow = true; sword.frustumCulled = false; sword.scale.setScalar(0.72);
    sword.position.copy(A).addScaledVector(arm, 0.09); sword.quaternion.setFromUnitVectors(new T.Vector3(0, 1, 0), arm.clone().multiplyScalar(0.55).add(new T.Vector3(0, 0, 1)).normalize()); this.root.add(sword); hand.attach(sword);
    this.cape = new T.Mesh(capeGeo(LOOK[elem].cape, LOOK[elem].lite), toon({ vertexColors: true, side: T.DoubleSide })); this.cape.castShadow = true; this.cape.frustumCulled = false;
    back.getWorldPosition(B); this.capeAt.position.set(0, B.y + 0.1, B.z - 0.13); this.capeAt.add(this.cape); this.root.add(this.capeAt); back.attach(this.capeAt);
    body.getObjectByName('Head')!.scale.setScalar(1.14); // 작게 보이므로 머리를 조금 키운다
    this.triangles = n; this.root.scale.setScalar(SCALE); this.apply('idle', 0, 'idle', 0, 1);
  }
  private apply(low: Clip, lt: number, up: Clip, ut: number, k: number): void {
    for (const j of this.joints) { const c = j.low ? low : up, v = j.q[c]?.evaluate(j.low ? lt : ut); if (!v) continue; Q.fromArray(v as unknown as number[]); if (j.b.name === 'Head') Q.multiply(CHIN); j.b.quaternion.slerp(Q, k); }
    const y = this.hipY[low]?.evaluate(lt); if (y) this.hips.position.set(0, this.hips.position.y + ((y as unknown as number[])[1] - this.hips.position.y) * k, 0).setX(0);
  }
  pose(w: World, dt: number): void {
    const h = w.hero; this.t += dt; this.flash.value = this.bits.flash.value = h.hurtT > 0.1 ? 0.7 : 0;
    this.root.position.set(h.x, 0, h.z); this.root.rotation.set(0, h.dir, 0, 'YXZ');
    this.fall += ((h.dead ? 1 : 0) - this.fall) * (1 - Math.exp(-dt / 0.14)); this.lean += ((h.dash ? 0.55 : 0) - this.lean) * (1 - Math.exp(-dt / 0.04));
    const moving = h.moving && !h.dash && !h.dead; this.amp += ((moving ? 1 : 0) - this.amp) * (1 - Math.exp(-dt / 0.08));
    const D = this.m.clips, idle = this.t % D.idle.duration, back = Math.cos(Math.atan2(h.vx, h.vz) - h.dir) < -0.2 ? -1 : 1, run = ((((h.walk / RUN_LEN) * back) % 1) + 1) % 1 * D.run.duration;
    let low: Clip = moving ? 'run' : 'idle', lt = moving ? run : idle, up = low as Clip, ut = lt, tau = 0.055;
    if (h.atkT > 0) {
      const c = CUTS[Math.max(0, h.combo - 1)], p = h.atkLen - h.atkT; up = 'atk'; tau = 0.018;
      ut = p < STRIKE ? c[0] + (c[1] - c[0]) * (p / STRIKE) : c[1] + (c[2] - c[1]) * Math.min(1, (p - STRIKE) / Math.max(0.05, h.atkLen - STRIKE));
      if (!moving) { low = 'atk'; lt = ut; }
    } else if (h.dash) { low = 'run'; lt = 0.2; up = 'atk'; ut = 0.8; tau = 0.03; }
    else if (h.cast > 0) { up = 'atk'; ut = 0.42 + (1 - h.cast / 0.28) * 0.34; tau = 0.03; if (!moving) { low = 'atk'; lt = ut; } }
    if (!h.dead) this.apply(low, lt, up, ut, dt > 0 ? 1 - Math.exp(-dt / tau) : 0);
    this.root.rotation.x = this.lean - this.fall * 1.45; this.root.position.y = this.fall * 0.2;
    // 망토: 달리면 뒤로 뜨고 끝이 물결친다
    const g = this.cape.geometry.attributes.position, up0 = 0.1 + this.amp * 0.75 + this.lean;
    for (let i = 0; i < g.count; i++) { const v = REST[i * 3 + 1] / -CAPE; g.setZ(i, -v * v * 0.1 + Math.sin(this.t * 9 - v * 4 + REST[i * 3] * 5) * 0.055 * v * (0.35 + this.amp)); }
    g.needsUpdate = true; this.capeAt.quaternion.slerp(Q.setFromAxisAngle(X, up0), dt > 0 ? 1 - Math.exp(-dt / 0.09) : 0);
  }
  dispose(): void { this.mat.dispose(); this.line.dispose(); this.bits.dispose(); this.cape.geometry.dispose(); (this.cape.material as T.Material).dispose(); this.root.traverse((o) => { if (o instanceof T.SkinnedMesh) o.skeleton.dispose(); }); }
}
const Q = new T.Quaternion(), X = new T.Vector3(1, 0, 0), CAPE = 0.72, REST: number[] = [];
/** 끝이 불꽃처럼 갈라진 망토: 위는 어두운 색, 끝은 밝은 색 */
function capeGeo(a: string, b: string): T.BufferGeometry {
  const g = new T.PlaneGeometry(1, CAPE, 6, 5), p = g.attributes.position, col: number[] = [], ca = new T.Color(a), cb = new T.Color(b), c = new T.Color(); REST.length = 0;
  for (let i = 0; i < p.count; i++) {
    const v = (CAPE / 2 - p.getY(i)) / CAPE, k = i % 7, x = p.getX(i) * (0.36 + 0.26 * v), y = -v * CAPE + (v > 0.99 && k % 2 ? 0.16 : 0);
    p.setXYZ(i, x, y, 0); REST.push(x, y, 0); c.copy(ca).lerp(cb, v > 0.95 ? 1 : v > 0.75 ? 0.35 : 0); col.push(c.r, c.g, c.b);
  }
  g.setAttribute('color', new T.Float32BufferAttribute(col, 3)); g.computeVertexNormals(); return g;
}
