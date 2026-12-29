/**
 * 싸움 화면: 직교 카메라가 45도에서 내려다보는 띠 모양 구역.
 * 기사 · 적 · 보스 · 소품의 모델과 효과는 엘리멘탈 나이츠: 원소의 심연(games/edungeon) 것을 빌드 때 같이 쓴다.
 * 손맛의 화면 쪽: 흔들림, 번쩍임, 발밑 그림자(점프 높이를 읽게), 먼저 보이는 범위(예고).
 * 공격 · 피격 · 처치의 연출은 show.ts (무엇을 보여 줄지) 와 juice.ts (모양) 에 있다.
 */
import * as T from 'three';
import type { World as DungeonWorld } from '../../../edungeon/src/sim/world';
import { loadBoss } from '../../../edungeon/src/gfx/boss3d';
import { hasKnight, loadKnight, loadOwn } from './boss';
import { folkAct, hasFoe, hasStill, loadFoe, still, tickFolk } from './own';
import { Fall, kneel, type Fallen } from './fall.ts';
import { Extra, lenOf, ready, type Act, type Move } from './moves';
import { Fx, TONE } from '../../../edungeon/src/gfx/fx';
import { Mirror } from '../../../edungeon/src/gfx/mirror';
import { GRADE, Post } from '../../../edungeon/src/gfx/post';
import { Hero3D, loadHero } from '../../../edungeon/src/gfx/hero3d';
import { Herd, glow, softTex, toon } from '../../../edungeon/src/gfx/kit';
import { loadMob } from '../../../edungeon/src/gfx/mob3d';
import type { BossModel } from '../../../edungeon/src/gfx/models';
import { onPicture, prop } from '../../../edungeon/src/gfx/prop3d';
import { FOE } from '../data/foes.ts';
import { KNIGHT } from '../data/knights.ts';
import { DEPTH, type Elem, type KnightId, type Zone } from '../data/types.ts';
import type { Ev, Mob, World } from '../sim/world.ts';
import { CAM, Juice } from './juice.ts';
import { Pace } from './pace.ts';
import { Show, type Cue, type Feel } from './show.ts';
import { ERA, Stage } from './stage.ts';

export const VIEW_H = 11.5;
/** 하늘이 보이는 곳 (나머지는 실내라 어둡다) */
const OPEN = new Set(['lumen', 'airship', 'skyfort', 'ruin', 'wall', 'volcano', 'crater', 'temple']);
const M = new T.Matrix4(), P = new T.Vector3(), Q = new T.Quaternion(), S = new T.Vector3(), E = new T.Euler(), C = new T.Color(), C2 = new T.Color(), ONE = new T.Color(1, 1, 1);
/** 서 있는 것 (사람 · 물건): 게임 계층이 넘겨준다 */
// ── 멈춘 구역 (시간이 선 곳): 세상은 잿빛 · 푸른빛, 함께 다니는 기사만 제 색 ──
/** 여러 구역이 같이 쓰는 배경 재질은 이 값 하나로 켜고 끈다. 멈춘 사람은 재질을 따로 갖고 FZ1 을 쓴다 (멈추지 않은 같은 모델은 제 색) */
const FZ = { value: 0 }, FZ1 = { value: 1 };
const FZ_GLSL = '\n  { float fzL = dot(gl_FragColor.rgb, vec3(0.3, 0.59, 0.11)); gl_FragColor.rgb = mix(gl_FragColor.rgb, vec3(fzL) * vec3(0.74, 0.88, 1.12), uFz * 0.86); }\n';
function freeze(m: T.Material, u: { value: number }): void {
  if (m.userData.fz || m instanceof T.ShaderMaterial) return; m.userData.fz = true; const was = m.onBeforeCompile, key = m.customProgramCacheKey();
  m.onBeforeCompile = (s, r) => { was.call(m, s, r); const at = ['#include <dithering_fragment>', '#include <fog_fragment>'].find((q) => s.fragmentShader.includes(q)); if (!at || !s.fragmentShader.includes('void main() {')) return; s.uniforms.uFz = u; s.fragmentShader = s.fragmentShader.replace('void main() {', 'uniform float uFz;\nvoid main() {').replace(at, at + FZ_GLSL); };
  m.customProgramCacheKey = () => key + '|fz'; m.needsUpdate = true;
}
/** 떨어지다 공중에 멈춘 축제 종이 조각 (움직이지 않는 것이 요점이다) */
function confetti(w: number): T.InstancedMesh {
  const n = Math.round(w * 3.4), o = new T.InstancedMesh(new T.PlaneGeometry(0.14, 0.075), new T.MeshBasicMaterial({ side: T.DoubleSide }), n), M = new T.Matrix4(), Qn = new T.Quaternion(), E = new T.Euler(), P = new T.Vector3(), S = new T.Vector3(), C = new T.Color(), cols = ['#ffd76a', '#ff9bb0', '#9ad8ff', '#c6f5a8', '#ffffff', '#ffb36a'];
  let s = 20261; const r = (): number => { s = (s * 16807) % 2147483647; return s / 2147483647; };
  for (let i = 0; i < n; i++) { P.set(0.5 + r() * (w - 1), 0.25 + r() * 4.3, -DEPTH + r() * DEPTH * 2); E.set(r() * 6.3, r() * 6.3, r() * 6.3); const k = 0.7 + r() * 0.8; S.set(k, k, k); o.setMatrixAt(i, M.compose(P, Qn.setFromEuler(E), S)); o.setColorAt(i, C.set(cols[Math.floor(r() * cols.length)])); }
  o.frustumCulled = false; return o;
}

export interface Standee { id: string; x: number; z: number; look: string; /** 머리 위 표시: ! 할 말 · ? 뒤질 곳 · ★ 서브 이야기 · 없음 */ mark: string; still?: boolean }
interface Text { x: number; y: number; z: number; s: string; c: string; t: number; big: boolean; /** 약점을 찌른 큰 타격: 더 크게, 빛살과 함께 */ hot: boolean; vx: number }
/** 맞은 적의 반응: 규칙이 한 번에 민 거리를 미끄러지듯 보여 주고(ox · oz 가 0 으로 줄어든다), 움찔하는 세기 v 와 날아갈 쪽(ax · az)을 적어 둔다 */
interface React { x: number; z: number; ox: number; oz: number; h: number; v: number; ax: number; az: number }
/** 카메라를 보는 쪽 (탄환의 빛무리) */
const QCAM = new T.Quaternion().setFromEuler(new T.Euler(-Math.PI / 4, 0, 0));
/** 카메라 각도 (설정): 위에서 · 보통 · 옆에서 — 바닥에서 올려 잰 각도(도). 낮을수록 옆모습과 벽 · 건물이 더 보인다 */
export const TILTS = [45, 39, 33] as const;
/** 화면 맨 아래에 닿는 바닥의 앞뒤 자리 (어느 각도에서나 같다: 앞쪽 가장자리 밖이 드러나지 않는다) · 카메라까지의 거리 */
const FRONT_Z = 5.73, CAM_D = 14;
type Pose = { x: number; y: number; z: number; dir: number; moving: boolean; walk: number; vx: number; vz: number; atkT: number; atkLen: number; combo: number; hurtT: number; dead: boolean; cast: number; shape: string; lean: number; dashing: boolean; /** 이 게임만의 덧동작 (moves.ts) */ act?: Act; hip?: boolean; /** 무릎 꿇은 채 머문다: 쓰러지는 동작 안의 자리 0 ~ 1 (fall.ts kneel) */ knee?: number; /** 무기를 바닥에 짚는다 0 ~ 1 */ plant?: number };
const blank = (x: number, z: number, dir: number): Pose => ({ x, y: 0, z, dir, moving: false, walk: 0, vx: 0, vz: 0, atkT: 0, atkLen: 0.3, combo: 0, hurtT: 0, dead: false, cast: 0, shape: 'nova', lean: 0, dashing: false });

/** 던전의 기사 모델을 이 게임의 값으로 움직인다 */
const PV = new T.Vector3(), PQ = new T.Quaternion(), PT = new T.Quaternion(), UP = new T.Vector3(0, 1, 0);
class Body {
  readonly root = new T.Group(); private h3: Hero3D | null = null; private ex: Extra | null = null; private temp: T.Mesh | null; private castN = 0; private last = 0; off = false; /** 쥔 무기와 그 본디 각도 (짚을 때만 쓴다) */ private held: [T.Object3D, T.Quaternion, number] | null = null;
  /** own = 이 게임만의 몸 (boss.ts loadKnight). 동작 · 무기 · 망토는 던전 기사의 것을 쓰고, 무기와 망토만 tint 로 물들인다 */
  constructor(readonly elem: Elem, readonly sex: 'm' | 'f', arm: number, tint: string | null, private scale = 1, own = '') {
    this.temp = new T.Mesh(new T.CapsuleGeometry(0.34, 0.9, 4, 10), toon({ color: tint ?? TONE[elem][1] })); this.temp.position.y = 0.8; this.temp.castShadow = true; this.root.add(this.temp);
    const put = (): void => {
      const m = loadHero(elem, sex, () => undefined), mine = own ? loadKnight(own, put) : 'none'; if (!m || !mine || this.off || this.h3) return;
      const h = (this.h3 = new Hero3D(elem, mine === 'none' ? m : { ...m, scene: mine.scene, map: mine.map }, sex, arm)); h.bow = false; // 고개는 아래 bow 가 숙인다
      if (tint && mine === 'none') h.mat.color.set(tint);
      else if (tint) { h.mat.emissive.set('#26262c'); const dim = new Map<T.Material, T.Material>(); h.root.traverse((o) => { if (!(o instanceof T.Mesh) || o.material === h.mat || Array.isArray(o.material)) return; let d = dim.get(o.material); if (!d) { d = (o.material as T.Material).clone(); (d as T.MeshToonMaterial).color?.set(tint); dim.set(o.material, d); } o.material = d; }); }
      this.root.remove(this.temp!); this.temp!.geometry.dispose(); (this.temp!.material as T.Material).dispose(); this.temp = null; this.root.add(h.root);
    };
    if (loadHero(elem, sex, put)) put();
  }
  set(p: Pose, dt: number): void {
    // 던전은 cast 가 '새로 커지면' 동작을 시작한다 → 스킬을 쓸 때마다 값을 올려 준다
    if (p.cast > this.last + 0.2) this.castN += 1; this.last = p.cast;
    if (this.h3) {
      const fake = { hero: { x: 0, z: 0, hurtT: p.hurtT, dash: p.dashing ? { soft: p.shape === 'roll', sk: { shape: p.shape }, vx: p.vx, vz: p.vz } : null, dir: p.dir, dead: p.dead, cast: this.castN + (p.cast > 0 ? 0.5 : 0), castI: 0, atkT: p.atkT, atkLen: p.atkLen, combo: p.combo, moving: p.moving, vx: p.vx, vz: p.vz, walk: p.walk }, skills: [{ shape: p.shape }] } as unknown as DungeonWorld;
      if (p.knee !== undefined) (this.h3 as unknown as { deadT: number }).deadT = p.knee * 1.05 - dt; // 쓰러지는 동작(1.05초)의 그 자리에 머문다
      this.ex?.back(); this.h3.pose(fake, dt); const ex = (this.ex ??= new Extra(this.h3)); ex.put(p.act ?? null, dt, !!p.hip);
      // 달릴 때는 고개를 들지 않고 진행 방향으로 살짝 숙인다 (공격 · 맞음 · 스킬 · 구르기 · 덧동작 중에는 그 동작대로)
      this.h3.root.rotation.x += p.lean + ex.bow(p.moving && !p.dashing && !p.dead && p.atkT <= 0 && p.hurtT <= 0 && p.cast <= 0 && !p.act, dt);
      if (p.plant) this.plant(p.plant, p.dir);
    } else if (this.temp) this.temp.rotation.set(p.lean, p.dir, 0, 'YXZ');
    this.root.position.set(p.x, p.y, p.z); this.root.scale.setScalar(this.scale);
  }
  /** 칼끝이 바닥에 닿게 무기를 짚는다 (무기의 날은 제 y 축). 손이 낮으면 그만큼 눕힌다 */
  private plant(k: number, dir: number): void {
    const hand = this.h3!.root.getObjectByName('RightHand'), w = hand?.children.at(-1); if (!hand || !w) return;
    hand.updateWorldMatrix(true, true); if (!this.held) { let top = 0; w.traverse((o) => { if (o instanceof T.Mesh) { o.geometry.computeBoundingBox(); top = Math.max(top, o.geometry.boundingBox!.max.y); } }); this.held = [w, w.quaternion.clone(), (top || 1) * w.getWorldScale(new T.Vector3()).y]; }
    const down = Math.min(0.97, Math.max(0.1, w.getWorldPosition(PV).y / this.held[2])), out = Math.sqrt(1 - down * down), to = PT.setFromUnitVectors(UP, PV.set(Math.sin(dir) * out, -down, Math.cos(dir) * out));
    w.quaternion.copy(this.held[1]).slerp(hand.getWorldQuaternion(PQ).invert().multiply(to), k);
  }
  dispose(): void { this.off = true; this.h3?.dispose(); if (this.temp) { this.temp.geometry.dispose(); (this.temp.material as T.Material).dispose(); } }
}

/** 받는 중인 그림 · 모델이 있는가 (three 의 기본 관리자가 센다: 이 게임의 모델 · 그림은 모두 그리로 받는다) */
let fetching = false; T.DefaultLoadingManager.onStart = () => { fetching = true; }; T.DefaultLoadingManager.onLoad = () => { fetching = false; };
export const loading = (): boolean => fetching;

export class View {
  readonly gl: T.WebGLRenderer; readonly scene = new T.Scene(); readonly cam = new T.OrthographicCamera(-1, 1, 1, -1, -60, 120); readonly fx = new Fx(); readonly juice = new Juice(this.fx); private show: Show;
  private hud: CanvasRenderingContext2D; private sun = new T.DirectionalLight('#fff', 2.1); private sky = new T.HemisphereLight('#fff', '#444', 1.25);
  /** 빛 번짐 · 색 보정 · 비친 모습 */ private post: Post; private mirror: Mirror; /** 끄면 전처럼 바로 그린다 */ fancy = true;
  private stage: Stage | null = null; private zone: Zone | null = null; private frozen = false; private fzN = 0; private fzOwn: T.Material[] = []; private motes: T.InstancedMesh | null = null; private bodies = new Map<string, Body>(); private standees: { s: Standee; o: T.Object3D; body: Body | null; pose: Pose | null }[] = [];
  private herds = new Map<string, Herd | null>(); private blobs: T.InstancedMesh; private shots: T.InstancedMesh; private tails: T.InstancedMesh; private halos: T.InstancedMesh; private shields: T.InstancedMesh;
  private tells: { circle: T.Mesh[]; cone: T.Mesh[]; line: T.Mesh[]; ring: T.Mesh[]; edge: T.Mesh[] } = { circle: [], cone: [], line: [], ring: [], edge: [] }; private tellG = new T.Group();
  private bossM: BossModel | null = null; /** 이 게임의 모델이다 (던전 것을 빌릴 때의 크기 배수는 쓰지 않는다) */ private bossOwn = false; private bossB: Body | null = null; private bossId = ''; private bossPose: Pose | null = null; /** 쓰러지는 중인 보스 (fall.ts) */ private fall: Fall | null = null; /** 무릎 꿇는 기사 보스를 지난번에 그린 시각 */ private kneeAt = 0; private feel: Feel; private gateM: T.Mesh;
  private texts: Text[] = []; private marks = new Map<string, string>();
  private t = 0; private shake = 0; private punch = 0; private glintV = 0; private glintC = '255,255,255';
  /** 손맛의 시간 (맞는 순간의 멈춤 · 느린 화면). app 이 걸음마다 step 하고 그 값으로 규칙과 화면을 돌린다 */
  readonly pace = new Pace(); /** 소리 · 진동이 따라붙을 순간 (app 이 정한다) */ onCue: (c: Cue) => void = () => undefined;
  /** 때린 쪽으로 밀리는 화면 · 가장자리 번쩍임 · 맞은 적의 반응 */
  private kickA = 0; private kickT = 0; private kickX = 0; private kickY = 0; private edgeV = 0; private edgeC = '255,255,255'; private react = new WeakMap<Mob, React>(); private jolts: number[] = [];
  /** 움직임 줄이기 (기기 설정): 흔들림 · 번쩍임 · 당겨 보기를 줄인다 */
  private calm = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
  /** 설정의 '화면 흔들림 · 번쩍임 줄이기' (기기 설정이 켜져 있으면 늘 줄인다) */
  setCalm(on: boolean): void { this.calm = on || (typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches); }
  private cx = 0; private W = 1; private H = 1; private dpr = 1; lost = false; private pitch = Math.PI / 4;
  /** 카메라 각도를 바꾼다 (보이는 것만 — 싸움의 자리 · 판정은 그대로). 화면 위의 표시와 눌러서 조준하기는 project 를 거치므로 함께 맞는다 */
  setTilt(deg: number): void { this.pitch = (Math.min(60, Math.max(25, deg)) * Math.PI) / 180; CAM.tilt = this.pitch; QCAM.setFromEuler(E.set(-this.pitch, 0, 0)); this.cam.rotation.x = -this.pitch; this.stage?.tilt(this.pitch); }
  /** 0 좋음 … 3 가장 가벼움 */
  level = 0; private slow = 0; private fast = 0; auto = true;
  /** 주인공이 말하는 중이다 (대화 화면이 정한다) */
  talking = false; /** 지금 말하고 있는 마을 사람 (Standee.id). 그 사람이 말하는 몸짓을 한다 */ speaker: string | null = null; private one: { m: Move; t: number; to: number; k: number; hip: boolean } | null = null; private airWas = ''; private meWas = ''; private clock = 0;
  /** 한 번 하고 끝나는 동작: 조사(pick) · 놀람(shock) */
  play(m: 'pick' | 'shock'): void { this.one = m === 'pick' ? { m, t: 0.9, to: 3.1, k: 2.2, hip: true } : { m, t: 0.1, to: 0.9, k: 1, hip: true }; }
  /** 주인공의 덧동작 [동작과 시각, 엉덩이 높이도 따르는가]. 멈춘 화면(대화)에서도 움직이게 실제 시간으로 잰다 */
  private heroAct(w: World, dt: number, now: number): [Act, boolean] {
    const h = w.hero, id = w.me.id;
    if (id !== this.meWas) { if (this.meWas && h.ground) this.one = { m: 'land', t: 1.2, to: 2.3, k: 2.6, hip: false }; this.meWas = id; } // 교대해 들어온 기사
    if (this.airWas === 'dive' && h.ground) this.one = { m: 'slam', t: 1.62, to: 2.6, k: 2.4, hip: true }; // 내려찍고 일어난다
    this.airWas = h.ground ? '' : h.air;
    if (h.dead || w.me.down) { this.one = null; return [null, false]; }
    if (h.slideT > 0) { this.one = null; return [['slide', 0.36 + 0.46 * Math.min(1, Math.max(0, 1 - h.slideT / 0.34))], true]; }
    if (!h.ground) {
      this.one = null; if (h.air === 'dive') return [['slam', 1.3], false]; if (h.air === 'slide') return [['slide', 0.3], false];
      if (h.atkT > 0) return [['airslash', 0.4 + 0.75 * (1 - h.atkT / Math.max(0.05, h.atkLen))], false];
      const k = Math.max(-1, Math.min(1, h.vy / 9)); return [['jump', 0.82 - (k > 0 ? 0.27 : 0.23) * k], false];
    }
    const o = this.one; if (o) { o.t += dt * o.k; if (o.t >= o.to || h.moving || h.atkT > 0 || h.cast > 0 || h.dash || h.hurtT > 0.1) this.one = null; else return [[o.m, o.t], o.hip]; }
    if (this.talking && !h.moving && h.atkT <= 0) return [['talk', now % Math.max(0.1, lenOf('talk'))], false];
    return [null, false];
  }
  /** 카메라가 따라갈 가로 자리 (컷신에서 정한다). null 이면 기사 */
  focus: number | null = null;
  constructor(readonly canvas: HTMLCanvasElement, private hudC: HTMLCanvasElement) {
    this.gl = new T.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' }); this.gl.debug.checkShaderErrors = import.meta.env.DEV; onPicture.up = (t) => this.gl.initTexture(t);
    this.gl.toneMapping = T.NeutralToneMapping; this.gl.toneMappingExposure = 1.05; this.gl.shadowMap.type = T.PCFSoftShadowMap; this.gl.shadowMap.enabled = true;
    canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); this.lost = true; }); canvas.addEventListener('webglcontextrestored', () => { this.lost = false; });
    this.hud = hudC.getContext('2d')!; this.post = new Post(this.gl); this.post.grade(GRADE); this.post.warm(); this.mirror = new Mirror(this.gl);
    this.sun.castShadow = true; this.sun.shadow.mapSize.set(1024, 1024); const s = this.sun.shadow.camera; s.left = -16; s.right = 16; s.bottom = -10; s.top = 10; s.near = 1; s.far = 50; this.sun.shadow.bias = -0.0012; this.sun.shadow.normalBias = 0.03; this.sun.shadow.radius = 3;
    this.scene.add(this.sun, this.sun.target, this.sky, this.fx.group, this.juice.group, this.tellG);
    this.feel = {
      shake: (v) => { this.shake = Math.max(this.shake, this.calm ? Math.min(0.1, v * 0.3) : v); },
      punch: (v) => { if (!this.calm) this.punch = Math.max(this.punch, v); },
      glint: (rgb, v) => { v *= this.calm ? 0.4 : 1; if (v >= this.glintV) { this.glintV = v; this.glintC = rgb; } },
      say: (x, y, z, s, c, big, hot) => this.say(x, y, z, s, c, big, hot),
      stop: (sec) => this.pace.stop(sec), slow: (k, sec) => this.pace.slow(k, this.calm ? sec * 0.5 : sec),
      kick: (dir, v) => { v *= this.calm ? 0.25 : 1; if (v < this.kickA * Math.exp(-this.kickT * 13)) return; this.kickA = v; this.kickT = 0; this.kickX = Math.sin(dir); this.kickY = Math.cos(dir); },
      edge: (rgb, v) => { v *= this.calm ? 0.4 : 1; if (v >= this.edgeV) { this.edgeV = v; this.edgeC = rgb; } },
      jolt: (x, z, v) => { if (this.jolts.length < 48) this.jolts.push(x, z, v); },
      cue: (c) => this.onCue(c),
    };
    this.show = new Show(this.fx, this.juice, this.feel);
    const disc = new T.PlaneGeometry(2.4, 2.4); disc.rotateX(-Math.PI / 2);
    this.blobs = new T.InstancedMesh(disc, new T.MeshBasicMaterial({ color: '#000', map: softTex, transparent: true, opacity: 0.75, depthWrite: false }), 80); this.blobs.frustumCulled = false; this.blobs.count = 0; this.scene.add(this.blobs);
    this.shots = new T.InstancedMesh(new T.IcosahedronGeometry(1, 2), new T.MeshBasicMaterial(), 80); this.shots.frustumCulled = false; this.shots.setColorAt(0, ONE); this.shots.count = 0; this.scene.add(this.shots);
    // 탄환의 꼬리(날아온 쪽으로 길게)와 빛무리: 탄환마다 하나씩, 한 번에 그린다
    this.tails = new T.InstancedMesh(this.juice.geo.streak, glow({ vertexColors: true }), 80); this.tails.frustumCulled = false; this.tails.setColorAt(0, ONE); this.tails.count = 0; this.scene.add(this.tails);
    this.halos = new T.InstancedMesh(new T.PlaneGeometry(1, 1), glow({ map: softTex, opacity: 0.8 }), 80); this.halos.frustumCulled = false; this.halos.setColorAt(0, ONE); this.halos.count = 0; this.scene.add(this.halos);
    this.shields = new T.InstancedMesh(new T.CircleGeometry(0.75, 6), glow({ color: '#ffd77a', opacity: 0.6 }), 24); this.shields.frustumCulled = false; this.shields.count = 0; this.scene.add(this.shields);
    this.gateM = new T.Mesh(new T.PlaneGeometry(0.5, DEPTH * 2 + 1), glow({ color: '#ffd77a', opacity: 0.35 })); this.gateM.rotation.set(0, Math.PI / 2, 0); this.gateM.visible = false; this.scene.add(this.gateM);
    this.cam.rotation.x = -Math.PI / 4; this.resize();
  }
  resize(): void {
    this.dpr = Math.min(3, window.devicePixelRatio || 1); this.W = Math.max(1, this.canvas.clientWidth || innerWidth); this.H = Math.max(1, this.canvas.clientHeight || innerHeight);
    const k = [1, 0.85, 0.7, 0.55][this.level] * Math.min(2, this.dpr), z = Math.min(1, 1300 / (this.H * k)), h = Math.ceil(this.H * k * z), w = Math.ceil(this.W * k * z);
    this.gl.setPixelRatio(1); this.gl.setSize(w, h, false); const a = w / h; this.cam.top = VIEW_H / 2; this.cam.bottom = -VIEW_H / 2; this.cam.right = (VIEW_H * a) / 2; this.cam.left = -this.cam.right; this.cam.updateProjectionMatrix();
    this.hudC.width = Math.round(this.W * this.dpr); this.hudC.height = Math.round(this.H * this.dpr); this.sun.castShadow = this.level < 2; this.gl.shadowMap.enabled = this.level < 2;
    this.fx.rate = [1, 0.8, 0.6, 0.45][this.level]; this.juice.lite = this.level >= 2; // 느린 기기: 알갱이 · 곁들이는 모양을 줄인다
  }
  /** 느리면 한 단계씩 가볍게 (자동일 때만) */
  private tune(dt: number): void {
    if (!this.auto || dt <= 0) return; if (dt > 1 / 38) { this.slow += dt; this.fast = 0; } else { this.fast += dt; if (this.fast > 4) this.slow = 0; }
    if (this.slow > 2.5 && this.level < 3) { this.level++; this.slow = 0; this.resize(); }
  }
  /** 장면을 그린다: 좋음 · 보통에서는 빛 번짐과 색 보정을 얹고, 좋음에서는 젖은 바닥에 비친 모습도 그린다 */
  private paint(): void {
    const fine = this.fancy && this.level < 2, wet = this.stage?.wet ?? [];
    if (fine && this.level < 1 && wet.length) this.mirror.render(this.scene, this.cam, 0, wet); else this.mirror.off();
    if (fine) { this.post.air.aim(this.cam, this.frozen ? 0 : this.t, this.cx, 0); this.post.render(this.scene, this.cam); } else this.gl.render(this.scene, this.cam);
  }
  setLevel(n: number, auto: boolean): void { this.level = n; this.auto = auto; this.resize(); }

  // ── 구역 ──
  enter(z: Zone, things: Standee[]): void {
    this.leave(); this.zone = z; this.stage = new Stage(z, this.level < 2); this.stage.tilt(this.pitch); this.scene.add(this.stage.group); const e = ERA[z.era];
    this.scene.background = new T.Color(OPEN.has(z.theme) ? e.fog : e.bg); this.sun.color.set(e.sun); this.sun.intensity = 2.1 * e.k; this.sky.color.set(e.sky); this.sky.groundColor.set(e.ground); this.sky.intensity = 1.25 * e.k;
    // 멈춘 구역 (움직이지 않는 사람이 있는 곳)
    this.frozen = !!z.things?.some((q) => q.still); FZ.value = this.frozen ? 1 : 0; this.fzN = 0;
    if (this.frozen) { const b = this.scene.background as T.Color, l = b.r * 0.3 + b.g * 0.59 + b.b * 0.11; b.lerp(new T.Color(l * 0.74, l * 0.88, l * 1.12), 0.86); this.motes = confetti(z.w); this.scene.add(this.motes); }
    // 멈춘 구역은 빛도 잿빛이다
    const air = this.stage.air; this.post.air.set(this.frozen ? { ...air, sun: '#c4d4e8', lamp: '#b8c8dc', glow: air.glow * 0.5 } : air, this.stage.lamps);
    this.setThings(things); this.cx = -1; this.focus = null;
  }
  /** 멈춘 구역: 배경과 멈춘 것만 잿빛, 멈춤이 풀린 것은 제 색. 모델은 늦게 오므로 가끔 다시 훑는다 */
  private frost(): void {
    const mine = (m: T.Material): T.Material => { const c = m.clone(); c.onBeforeCompile = m.onBeforeCompile; c.customProgramCacheKey = m.customProgramCacheKey; delete c.userData.fz; freeze(c, FZ1); this.fzOwn.push(c); return c; };
    this.stage?.group.traverse((q) => { const m = (q as T.Mesh).material; if (m) for (const x of Array.isArray(m) ? m : [m]) freeze(x, FZ); });
    for (const q of this.standees) q.o.traverse((o) => {
      const k = o as T.Mesh; if (!k.material) return; const was = k.userData.fz0 as T.Material | T.Material[] | undefined;
      if (q.s.still && !was) { k.userData.fz0 = k.material; k.material = Array.isArray(k.material) ? k.material.map(mine) : mine(k.material); }
      else if (!q.s.still && was) { k.material = was; delete k.userData.fz0; }
    });
  }
  setThings(things: Standee[]): void {
    // 같은 자리의 같은 것은 그대로 둔다 (대화가 끝날 때마다 다시 세우면 마을 사람의 동작이 튄다)
    const key = (s: Standee): string => `${s.id}|${s.look}|${s.x}|${s.z}`, old = new Map(this.standees.map((q) => [key(q.s), q])); this.standees = []; this.marks.clear();
    for (const s of things) {
      const was = old.get(key(s)); if (s.mark) this.marks.set(s.id, s.mark); if (was) { old.delete(key(s)); was.s = s; this.standees.push(was); continue; }
      let o: T.Object3D, body: Body | null = null, pose: Pose | null = null;
      if (s.look.startsWith('knight:')) { const [, el, sex, own] = s.look.split(':'); body = new Body(el as Elem, sex as 'm' | 'f', 0, null, 1, own && hasKnight(own) ? own : ''); o = body.root; pose = blank(s.x, s.z, 0.35); }
      else if (s.look.startsWith('folk:')) { const [, kind, was] = s.look.split(':'), temp = (): T.Object3D => prop(was, () => { const m = new T.Mesh(new T.BoxGeometry(0.7, 1, 0.7), toon({ color: '#b8a888' })); m.position.y = 0.5; return m; }); o = hasStill('folk', kind) ? still('folk', kind, temp) : temp(); o.position.set(s.x, 0, s.z); }
      else { o = prop(s.look, () => { const m = new T.Mesh(new T.BoxGeometry(0.7, 1, 0.7), toon({ color: '#b8a888' })); m.position.y = 0.5; return m; }); o.position.set(s.x, 0, s.z); }
      this.scene.add(o); this.standees.push({ s, o, body, pose });
    }
    for (const q of old.values()) { this.scene.remove(q.o); q.body?.dispose(); q.o.traverse((o) => { o.userData.off = true; }); }
    // 사람이 거닐 수 있는 폭: 같은 줄(앞뒤 1.3 안)의 좌우에 선 것까지에서 1.6 을 남기고, 많아야 1.1. 좁으면 제자리에 선다 (own.ts 의 tickFolk)
    for (const q of this.standees) {
      if (!q.s.look.startsWith('folk:') || q.s.still) { delete q.o.userData.roam; continue; } let l = q.s.x - 1.5, r = (this.zone?.w ?? 0) - 1.5 - q.s.x;
      for (const p of this.standees) if (p !== q && Math.abs(p.s.z - q.s.z) < 1.3) { const d = p.s.x - q.s.x; if (d < 0) l = Math.min(l, -d - 1.6); else r = Math.min(r, d - 1.6); }
      const lo = -Math.min(1.1, Math.max(0, l)), hi = Math.min(1.1, Math.max(0, r)); if (hi - lo >= 0.9) q.o.userData.roam = [lo, hi]; else delete q.o.userData.roam;
    }
  }
  private leave(): void {
    FZ.value = 0; this.frozen = false; for (const m of this.fzOwn) m.dispose(); this.fzOwn = []; if (this.motes) { this.scene.remove(this.motes); this.motes.geometry.dispose(); (this.motes.material as T.Material).dispose(); this.motes.dispose(); this.motes = null; }
    if (this.stage) { this.scene.remove(this.stage.group); this.stage.dispose(); this.stage = null; }
    for (const h of this.herds.values()) if (h) { this.scene.remove(h.mesh); h.dispose(); } this.herds.clear();
    for (const b of this.bodies.values()) { this.scene.remove(b.root); b.dispose(); } this.bodies.clear();
    this.dropBoss(); this.texts = []; this.setThings([]); this.juice.clear(); this.show.reset(); this.punch = 0; this.glintV = 0; this.pace.reset(); this.kickA = 0; this.edgeV = 0; this.jolts.length = 0;
  }
  /** 맞은 적의 반응을 한 화면만큼 움직인다. 적이 방금 맞았으면(hurt 가 다시 찼으면) 그 세기를 적는다 */
  private reactOf(m: Mob, hx: number, hz: number, dt: number): React {
    let r = this.react.get(m); if (!r) { r = { x: m.x, z: m.z, ox: 0, oz: 0, h: 0, v: 0, ax: 0, az: 0 }; this.react.set(m, r); }
    if (m.hurt > r.h + 0.001) {
      const dx = m.x - r.x, dz = m.z - r.z, jump = Math.hypot(dx, dz), d = Math.hypot(m.x - hx, m.z - hz) || 1; r.ax = (m.x - hx) / d; r.az = (m.z - hz) / d; r.v = 1;
      const jl = this.jolts; for (let i = 0; i < jl.length; i += 3) if (Math.abs(jl[i] - m.x) < 0.02 && Math.abs(jl[i + 1] - m.z) < 0.02) r.v = Math.max(r.v, jl[i + 2]);
      // 규칙이 민 적은 그 거리를 미끄러져 가고, 밀리지 않는 적(공격 중 · 보스)은 제자리에서 뒤로 움찔했다 돌아온다
      if (jump > 0.15 && jump < 2.5) { r.ox -= dx; r.oz -= dz; } else { const k = (m.boss ? 0.1 : 0.16) * r.v; r.ox += r.ax * k; r.oz += r.az * k; }
    }
    r.h = m.hurt; r.x = m.x; r.z = m.z; const k = Math.exp(-dt * 15); r.ox *= k; r.oz *= k; return r;
  }
  private dropBoss(): void {
    this.fall?.dispose(); this.fall = null;
    // 이 게임의 보스는 만들 때마다 모양 · 재질 · 뼈대를 새로 만든다 (그림은 같이 쓴다) → 치울 때 버린다
    if (this.bossM) { const own = this.bossOwn; this.scene.remove(this.bossM.root); this.bossM.root.traverse((x) => { x.userData.off = true; if (!(x instanceof T.Mesh)) return; if (!x.geometry.userData.keep) x.geometry.dispose(); if (own && x instanceof T.SkinnedMesh) { (x.material as T.Material).dispose(); x.skeleton.dispose(); } }); } if (this.bossB) { this.scene.remove(this.bossB.root); this.bossB.dispose(); } this.bossM = null; this.bossB = null; this.bossId = ''; this.bossPose = null; }
  /** 미리 받아 둔다 */
  warm(ids: KnightId[]): void { for (const id of ids) loadHero(KNIGHT[id].elem, KNIGHT[id].sex, () => undefined); }

  private body(id: KnightId, tier: number): Body {
    const key = id + tier; let b = this.bodies.get(key);
    if (!b) { const k = KNIGHT[id]; b = new Body(k.elem, k.sex, tier, null, 1, hasKnight(id) ? id : ''); this.bodies.set(key, b); this.scene.add(b.root); }
    return b;
  }
  private herd(look: string): Herd | null {
    if (this.herds.has(look)) return this.herds.get(look)!;
    const again = (): void => { if (this.herds.get(look) === null) this.herds.delete(look); }, m = look.startsWith('own:') ? loadFoe(look.slice(4), again) : loadMob(look, again);
    if (!m || m === 'none') { this.herds.set(look, null); return null; }
    const h = new Herd(m.geo, 16, m.map); this.herds.set(look, h); this.scene.add(h.mesh); return h;
  }
  /** 세상의 한 점 → 화면 (CSS 픽셀) */
  project(x: number, y: number, z: number): [number, number] { P.set(x, y, z).project(this.cam); return [(P.x * 0.5 + 0.5) * this.W, (-P.y * 0.5 + 0.5) * this.H]; }

  // ── 일어난 일 → 효과 ──
  events(ev: Ev[], w: World): void { this.show.on(ev, w); }
  say(x: number, y: number, z: number, s: string, c: string, big: boolean, hot = false): void { if (this.texts.length < 40) { const n = Math.min(6, this.texts.length), wide = 0.5 + n * 0.22; this.texts.push({ x: x + (Math.random() - 0.5) * wide, y: y + (n % 3) * 0.16, z, s, c, t: 0, big, hot, vx: (Math.random() - 0.5) * (0.9 + n * 0.3) }); } } // 잇따라 뜨는 숫자는 넓게 흩어진다

  // ── 그리기 ──
  draw(w: World, dt: number, o: { tier: (id: KnightId) => number; near?: string | null; hideHero?: boolean }): void {
    if (this.lost || !this.zone) return; this.t += dt; this.tune(dt); const h = w.hero, half = this.cam.right;
    const want = Math.min(Math.max(this.focus ?? h.x + Math.sin(h.dir) * 1.2, half - 1.5), Math.max(half - 1.5, w.w - half + 1.5)); this.cx = this.cx < 0 ? want : this.cx + (want - this.cx) * Math.min(1, dt * 5);
    this.shake = Math.max(0, this.shake - dt * 1.4); const sh = this.shake * this.shake * 6, sx = (Math.random() - 0.5) * sh, sy = (Math.random() - 0.5) * sh;
    let kx = 0, ky = 0; if (this.kickA > 0) { this.kickT += dt; const k = this.kickA * Math.exp(-this.kickT * 13) * Math.cos(this.kickT * 34); kx = -this.kickX * k; ky = this.kickY * k * 0.7; if (this.kickT > 0.45) this.kickA = 0; } // 때린 쪽으로 장면이 밀렸다가 돌아온다
    // 화면 맨 아래가 늘 같은 바닥 자리(z = 5.73)에 닿게 본다. 45도에서는 화면 가운데가 z = -2.4 이고, 각도를 낮출수록 더 뒤를 봐서 뒷벽 너머의 건물과 먼 풍경이 넓게 보인다
    const ps = Math.sin(this.pitch), pc = Math.cos(this.pitch), z0 = FRONT_Z - VIEW_H / 2 / ps;
    this.cam.position.set(this.cx + sx + kx, CAM_D * ps + sy + ky, z0 + CAM_D * pc);
    // 큰 타격: 화면을 아주 잠깐 당겨 본다 (싸움의 시간은 그대로다)
    this.punch = Math.max(0, this.punch - dt * 5); const zoom = 1 + this.punch * this.punch * 0.045; if (this.cam.zoom !== zoom) { this.cam.zoom = zoom; this.cam.updateProjectionMatrix(); } this.sun.position.set(this.cx - 7, 16, 9); this.sun.target.position.set(this.cx, 0, 0); this.sun.target.updateMatrixWorld();
    this.stage?.update(this.frozen ? 0 : this.t, this.cx); if (this.frozen && this.fzN++ % 20 === 0) this.frost();
    // 마을 사람: 말을 걸 수 있게 다가온 기사 쪽을 보고, 말하는 동안에는 말하는 몸짓을 한다
    for (const q of this.standees) if (q.o.userData.live) { const on = q.s.id === this.speaker, p = q.o.position; folkAct(q.o, on ? 'talk' : 'idle', !q.s.still && (on || q.s.id === o.near) ? Math.atan2(w.hero.x - p.x, w.hero.z - p.z) : null, !!q.s.still); }
    // 기사
    const me = w.me, tier = o.tier(me.id), body = this.body(me.id, tier); for (const [k, b] of this.bodies) b.root.visible = k === me.id + tier && !o.hideHero;
    const now = performance.now() / 1000, real = Math.min(0.1, now - this.clock); this.clock = now; tickFolk(real); // 멈춘 화면(대화)에서도 사람들은 움직인다
    const [act, hip] = this.heroAct(w, real, now), on = !!act && ready(), slide = h.slideT > 0, air = !h.ground;
    const lean = on ? (h.air === 'dive' ? 0.3 : !air && !slide && h.whiff > 0 ? 0.35 : 0) : slide ? -0.95 : h.air === 'dive' ? 0.7 : air ? (h.vy > 0 ? -0.18 : 0.22) : h.whiff > 0 ? 0.35 : 0;
    // 공격의 무게: 휘두르는 동안 몸이 반 걸음 앞으로 실렸다가 돌아온다 (멀리 쏘는 기사는 살짝 물러난다). 보이는 자리만 — 판정의 자리는 그대로다
    const sw = h.atkT > 0 && h.ground && !slide && !h.dash && !h.dead ? Math.sin(Math.PI * Math.min(1, Math.max(0, 1 - h.atkT / Math.max(0.05, h.atkLen)))) : 0, lg = sw * (KNIGHT[me.id].far ? -0.1 : h.combo === 3 ? 0.34 : 0.18);
    body.set({ x: h.x + Math.sin(h.dir) * lg, y: h.y + (slide && !on ? -0.25 : 0), z: h.z + Math.cos(h.dir) * lg, dir: slide ? h.slideDir : h.dir, moving: h.moving && h.ground && !slide, walk: h.walk, vx: h.vx, vz: h.vz, atkT: h.atkT, atkLen: h.atkLen, combo: h.combo, hurtT: h.hurtT, dead: h.dead || me.down, cast: h.cast, shape: h.dash?.shape ?? h.castShape, lean: lean + (lg > 0 ? sw * 0.1 : 0), dashing: !!h.dash, act, hip }, dt);
    if (h.iframe > 0 && !o.hideHero) body.root.visible = Math.floor(this.t * 30) % 2 === 0 || h.slideT > 0 || w.cutT > 0;
    // 사람 · 물건
    for (const q of this.standees) { if (q.body && q.pose) { if (!q.s.still) q.pose.dir = Math.atan2(h.x - q.s.x, h.z - q.s.z) * 0.6 + 0.2; q.body.set(q.pose, q.s.still ? 0 : dt); } }
    // 적
    let nb = 0, ns = 0; const blob = (x: number, z: number, r: number, y: number): void => { if (nb < 80) { const k = r * (1 - Math.min(0.6, y * 0.14)); this.blobs.setMatrixAt(nb++, M.compose(P.set(x, 0.03, z), Q.identity(), S.set(k, 1, k * 0.8))); } };
    if (!o.hideHero) blob(h.x, h.z, 0.5, h.y);
    for (const q of this.standees) if (q.body) blob(q.s.x, q.s.z, 0.45, 0);
    for (const hd of this.herds.values()) hd?.begin();
    for (const m of w.mobs) {
      if (m.dead && m.deadT > 0.5 && m.role !== 'boss') continue;
      if (m.role === 'boss') { this.drawBoss(m, dt, h.x, h.z); blob(m.x, m.z, m.r * 1.5 * (this.fall ? this.fall.shade : m.dead ? 1 - Math.max(0, m.deadT - 2.6) / 0.4 : 1), m.dead ? 0 : m.y); continue; }
      const f = FOE[m.id!], own = !!f.own && hasFoe(f.own), hd = this.herd(own ? 'own:' + f.own : f.look), born = Math.min(1, 1 - m.bornT / 0.5);
      // 맞은 적: 납작하게 눌리며 뒤로 젖혀지고 밀려난다. 쓰러지는 적: 한 번 부풀었다가 때린 쪽 너머로 튕겨 나가며 사라진다
      const rc = this.reactOf(m, h.x, h.z, dt), hp = Math.min(1, m.hurt / 0.14) * (rc.v > 1 ? 1 : 0.6), dk = m.dead ? Math.min(1, m.deadT / 0.5) : 0, die = m.dead ? (1 + 0.28 * Math.max(0, 1 - dk * 5)) * (1 - dk * dk) : 1, sc = (f.role === 'fly' ? 0.85 : 1) * born * die;
      const fl = dk * (2 - dk) * 1.5, mx = m.x + rc.ox + rc.ax * fl, mz = m.z + rc.oz + rc.az * fl, my = m.y + (m.dead ? Math.sin(dk * Math.PI) * 0.6 : 0);
      const wind = m.st === 'wind' ? 1 : 0, act = m.st === 'act' ? 1 : 0, hop = m.role === 'fly' ? Math.sin(this.t * 4 + m.n) * 0.15 : m.role === 'rush' ? Math.abs(Math.sin(m.walk * 2.4)) * 0.1 : 0, stun = m.stun > 0;
      M.compose(P.set(mx, my + hop, mz), Q.setFromEuler(E.set((stun ? 0.25 : act * 0.4 - wind * 0.3) - hp * 0.42 - dk * 1.1, m.dir, (stun ? Math.sin(this.t * 12) * 0.14 : 0) + dk * 2.4, 'YXZ')), S.set(sc * (1 + wind * 0.08 + hp * 0.24), sc * (1 - wind * 0.1 - hp * 0.2), sc * (1 + wind * 0.08 + hp * 0.24)));
      C.set(own ? '#ffffff' : f.tint ?? '#ffffff'); if (wind && Math.floor(this.t * 14) % 2) C.lerp(C2.set('#ff5a4a'), 0.45); if (m.burn > 0) C.lerp(C2.set('#ff8a3a'), 0.3);
      if (hd) hd.add(M, C, m.walk, m.st === 'idle' ? 1 : 0, Math.min(1, Math.max(m.hurt * (rc.v > 1 ? 14 : 9), m.dead ? 1 - dk : 0) * 1.5), this.t + m.n);
      else { /* 모델을 받는 중: 그림자만 */ }
      blob(mx, mz, m.r * 1.4 * (1 - dk), my);
      if (m.role === 'shield' && m.shieldOff <= 0 && !m.dead && ns < 24) this.shields.setMatrixAt(ns++, M.compose(P.set(m.x + Math.sin(m.dir) * 0.7, 0.9, m.z + Math.cos(m.dir) * 0.7), Q.setFromEuler(E.set(0, m.dir, 0)), S.set(1, 1.2, 1)));
    }
    if (w.boss && w.boss.boss?.rule === 'shield' && w.boss.shieldOff <= 0 && !w.boss.dead && ns < 24) { const m = w.boss; this.shields.setMatrixAt(ns++, M.compose(P.set(m.x + Math.sin(m.dir) * (m.r + 0.4), 1.6, m.z + Math.cos(m.dir) * (m.r + 0.4)), Q.setFromEuler(E.set(0, m.dir, 0)), S.set(2.6, 2.8, 1))); }
    for (const hd of this.herds.values()) hd?.end(); this.jolts.length = 0;
    this.blobs.count = nb; this.blobs.instanceMatrix.needsUpdate = true; this.shields.count = ns; this.shields.instanceMatrix.needsUpdate = true;
    if (!w.boss && this.bossId) this.dropBoss();
    // 날아가는 것
    let n = 0;
    for (const s of w.shots) {
      if (n >= 80) break; const v = Math.hypot(s.vx, s.vz) || 1, arrow = s.elem === 'lightning', k = s.r * (s.mine ? 0.9 : 1.1), beat = s.mine ? 1 : 1 + Math.sin(this.t * 18 + s.x) * 0.14, tn = TONE[s.elem];
      // 번개는 화살처럼 길쭉하게, 나머지는 구슬. 적의 탄환은 두근거려서 눈에 띈다
      Q.setFromEuler(E.set(0, Math.atan2(s.vx, s.vz), 0)); this.shots.setMatrixAt(n, M.compose(P.set(s.x, s.y, s.z), Q, arrow ? S.set(k * 0.5, k * 0.5, k * 2.4) : S.setScalar(k * beat))); this.shots.setColorAt(n, C.set(tn[s.mine ? 2 : 1]));
      const len = Math.min(3.4, v * (s.mine ? 0.12 : 0.15)) * (arrow ? 1.3 : 1) * (s.n === 3 ? 1.3 : 1);
      this.tails.setMatrixAt(n, M.compose(P.set(s.x - (s.vx / v) * len, s.y, s.z - (s.vz / v) * len), Q, S.set(s.r * (arrow ? 1.8 : 2.8), 1, len))); this.tails.setColorAt(n, C.set(tn[s.mine ? 1 : 0]));
      this.halos.setMatrixAt(n, M.compose(P.set(s.x, s.y, s.z), QCAM, S.setScalar(s.r * (s.mine ? 4.4 : 5.2) * beat))); this.halos.setColorAt(n, C.set(tn[s.mine ? 1 : 0]));
      if (s.mine && s.n === 3 && dt > 0 && Math.random() < dt * 45) this.fx.spark(s.x, s.y, s.z, 1, tn[1], { v: 0.8, up: 0.6, g: 0, s: 0.2, life: 0.3 });
      n++;
    }
    for (const q of [this.shots, this.tails, this.halos]) { q.count = n; q.instanceMatrix.needsUpdate = true; if (q.instanceColor) q.instanceColor.needsUpdate = true; }
    this.drawTells(w);
    // 가둔 벽
    this.gateM.visible = !!w.lock && !w.boss; if (w.lock) { this.gateM.position.set(w.lock[1] + 0.4, 1.2, 0); this.gateM.rotation.set(0, Math.PI / 2, 0); (this.gateM.material as T.MeshBasicMaterial).opacity = 0.25 + Math.sin(this.t * 4) * 0.08; }
    this.show.frame(w, dt); this.fx.update(dt); this.juice.update(dt); this.paint(); this.drawHud(dt, w, o.near ?? null);
  }
  private pick<K extends keyof View['tells']>(k: K, i: number): T.Mesh {
    const l = this.tells[k]; if (l[i]) return l[i];
    const g = k === 'circle' ? new T.CircleGeometry(1, 40) : k === 'cone' ? new T.CircleGeometry(1, 24, Math.PI / 2 - 1.1, 2.2) : k === 'line' ? new T.PlaneGeometry(1, 1).translate(0, 0.5, 0) : k === 'edge' ? new T.RingGeometry(0.95, 1, 48) : new T.RingGeometry(0.9, 1, 48);
    const m = new T.Mesh(g, new T.MeshBasicMaterial({ transparent: true, depthWrite: false, side: T.DoubleSide })); m.rotation.order = 'YXZ'; m.renderOrder = 2; this.tellG.add(m); l[i] = m; return m;
  }
  /** 먼저 보이는 범위: 속이 차오르다가 번쩍인다. 원은 끝까지 닿는 자리를 테두리로 먼저 보여 준다 */
  private drawTells(w: World): void {
    const n = { circle: 0, cone: 0, line: 0, ring: 0, edge: 0 }, told = this.show.told; told.length = 0;
    for (const t of w.tells) {
      if (!t.done && told.length < 24) told.push({ k: t.k, x: t.x, z: t.z, r: t.r, dir: t.dir, len: t.len });
      const k = t.k === 'ring' && !t.done ? 'circle' : t.k, m = this.pick(k, n[k]++), mat = m.material as T.MeshBasicMaterial, p = t.done ? 1 : 1 - Math.max(0, t.t) / Math.max(0.01, t.max); m.visible = true;
      mat.color.set(t.big ? '#ff4a3a' : '#ff8a4a').lerp(C2.set(TONE[t.elem][1]), 0.25); mat.opacity = t.done ? 0.75 : 0.16 + p * 0.3 + (p > 0.8 ? Math.sin(this.t * 40) * 0.12 : 0);
      if (k === 'circle') {
        const r = t.k === 'ring' ? 2 : t.r; m.position.set(t.x, 0.05, t.z); m.rotation.set(-Math.PI / 2, 0, 0); m.scale.setScalar(r * (0.35 + p * 0.65));
        const e = this.pick('edge', n.edge++), em = e.material as T.MeshBasicMaterial; e.visible = true; e.position.set(t.x, 0.06, t.z); e.rotation.set(-Math.PI / 2, 0, 0); e.scale.setScalar(r); em.color.copy(mat.color).lerp(C2.set('#ffffff'), 0.35); em.opacity = 0.55 + p * 0.4;
      }
      else if (k === 'cone') { m.position.set(t.x, 0.05, t.z); m.rotation.set(Math.PI / 2, t.dir, 0); m.scale.setScalar(t.r); } // +Y 로 그린 부채를 눕히면 앞(+Z)을 본다
      else if (k === 'line') { m.position.set(t.x, 0.05, t.z); m.rotation.set(Math.PI / 2, t.dir, 0); m.scale.set(t.r * 2, t.len, 1); }
      else { m.position.set(t.x, 0.08, t.z); m.rotation.set(-Math.PI / 2, 0, 0); m.scale.setScalar(Math.max(0.1, t.rr)); mat.opacity = 0.85; mat.color.set(TONE[t.elem][1]); }
    }
    for (const k of ['circle', 'cone', 'line', 'ring', 'edge'] as const) for (let i = n[k]; i < this.tells[k].length; i++) this.tells[k][i].visible = false;
  }
  private drawBoss(m: Mob, dt: number, hx: number, hz: number): void {
    const b = m.boss!; if (this.bossId !== m.bossId) {
      this.dropBoss(); this.bossId = m.bossId!;
      if (typeof b.look === 'string') { const [, el, sex] = b.look.split(':'); this.bossB = new Body(el as Elem, sex as 'm' | 'f', 1, b.tint ?? null, b.scale ?? 1.15, hasKnight(m.bossId!) ? m.bossId! : ''); this.scene.add(this.bossB.root); this.bossPose = blank(m.x, m.z, m.dir); }
    }
    const wind = m.st === 'wind' ? 1 : 0, act = m.st === 'act' ? 1 : 0, down = m.st === 'down' || m.stun > 0, born = Math.min(1, 1 - m.bornT / 0.5);
    // 보스도 맞으면 움찔한다: 큰 타격에는 몸이 뒤로 젖혀지고 눌렸다가 돌아온다 (약한 타격은 번쩍임만)
    const rc = this.reactOf(m, hx, hz, dt), big = rc.v > 1, hp = Math.min(1, m.hurt / 0.14) * (big ? 1 : 0.3);
    if (this.bossB && this.bossPose) {
      const p = this.bossPose, moved = Math.hypot(m.x - p.x, m.z - p.z); p.vx = m.x - p.x; p.vz = m.z - p.z; p.x = m.x; p.y = m.y; p.z = m.z; p.dir = m.dir; p.moving = m.st === 'idle' && moved > 0.001; p.walk = m.walk; p.hurtT = m.hurt > 0 ? 0.2 : 0; p.dead = m.dead;
      if (act) { if (p.atkT <= 0) { p.combo = (p.combo % 3) + 1; p.atkLen = 0.34; p.atkT = 0.34; } } p.atkT = Math.max(0, p.atkT - dt); p.lean = (down ? 0.5 : wind ? -0.2 : 0) - hp * 0.3;
      // 진 기사는 한쪽 무릎을 꿇고 머문다 (바로 뒤의 장면에서 말을 한다)
      p.knee = undefined; if (m.dead) { const k = kneel(m.bossId!, m.deadT); p.moving = false; p.atkT = 0; p.hurtT = 0; p.y = m.y * Math.max(0, 1 - m.deadT / 0.3); p.x -= Math.sin(m.dir) * k.back; p.z -= Math.cos(m.dir) * k.back; p.knee = k.knee; p.plant = k.plant; p.lean = k.lean;
        if (this.kneeAt < k.at && m.deadT >= k.at) { this.fx.spark(p.x, 0.2, p.z, 12, '#e8dcc0', { v: 3, up: 2.4, g: 12, s: 0.24, life: 0.5 }); this.juice.wave(TONE[m.elem][2], p.x, p.z, 2.2, 0.35); this.feel.shake(0.2); } } this.kneeAt = m.dead ? m.deadT : 0;
      this.bossB.set(p, dt); this.bossB.root.position.x += rc.ox; this.bossB.root.position.z += rc.oz; 
      if (m.dead) { const s = Math.min(1, Math.max(0, (3 - m.deadT) / 0.35)); this.bossB.root.scale.multiplyScalar(s); this.bossB.root.visible = s > 0; }
      return;
    }
    if (!this.bossM && typeof b.look === 'number') { const own = loadOwn(m.bossId!), got = own === 'none' ? loadBoss(b.look, () => undefined, b.hue ?? 0) : own; if (got) { this.bossM = got; this.bossOwn = own !== 'none'; this.scene.add(got.root); } }
    const q = this.bossM; if (!q) return;
    if (m.dead) { // 쓰러진다: 보스마다 다른 모습 (fall.ts). 맞은 순간의 번쩍임만 잠깐 남긴다
      const f = (this.fall ??= new Fall(m.bossId as Fallen, q, m.x, m.z, m.y, m.dir, this.bossOwn ? 1 : b.scale ?? 1)); q.mat.flash.value = Math.max(0, 0.7 - m.deadT * 3); if (q.parts.halo) q.parts.halo.visible = false;
      f.update(m.deadT, { fx: this.fx, j: this.juice, shake: this.feel.shake, tone: TONE[m.elem], calm: this.calm, lite: this.level >= 2 }); return;
    }
    const sc = (this.bossOwn ? 1 : b.scale ?? 1) * born, t = this.t, breathe = Math.sin(t * 2.4), press = 1 - wind * 0.1 + act * 0.06 - hp * 0.07;
    q.root.visible = true; q.root.position.set(m.x + rc.ox, m.y + (m.fly ? Math.sin(t * 2) * 0.15 : 0) - (down ? 0.15 : 0), m.z + rc.oz); q.root.rotation.set((down ? 0.3 : act * 0.3 - wind * 0.25) - hp * 0.2, m.dir, down ? Math.sin(t * 9) * 0.04 : 0, 'YXZ'); q.root.scale.set(sc / Math.sqrt(press), sc * press, sc / Math.sqrt(press));
    q.mat.flash.value = Math.max(m.phase2 ? 0.05 + Math.sin(t * 8) * 0.04 : 0, Math.min(big ? 0.9 : 0.5, m.hurt * (big ? 7 : 3)), wind && Math.floor(t * 12) % 2 ? 0.18 : 0);
    const pt = q.parts, step = Math.sin(m.walk * 2.2);
    if (pt.head) pt.head.rotation.x = (down ? 0.35 : 0) - wind * 0.3 + breathe * 0.03; if (pt.armL && pt.armR) { pt.armL.rotation.x = act * 0.9 - wind * 1.1 + step * 0.2; pt.armR.rotation.x = act * 0.9 - wind * 1.1 - step * 0.2; }
    if (pt.legL && pt.legR) { pt.legL.rotation.x = -step * 0.35; pt.legR.rotation.x = step * 0.35; } if (pt.wingL && pt.wingR) { const f = Math.sin(t * (m.fly ? 9 : 4)) * 0.35; pt.wingL.rotation.z = -f; pt.wingR.rotation.z = f; } if (pt.tail) pt.tail.rotation.y = Math.sin(t * 2) * 0.35; if (pt.halo) pt.halo.rotation.z = t * (m.phase2 ? 1.6 : 0.6);
  }
  /** 화면 위 글자: 피해 숫자 · 머리 위 표시 */
  private drawHud(dt: number, w: World, near: string | null): void {
    const g = this.hud, k = this.dpr; g.setTransform(k, 0, 0, k, 0, 0); g.clearRect(0, 0, this.W, this.H); g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineJoin = 'round';
    if (this.glintV > 0) { g.fillStyle = `rgba(${this.glintC},${Math.min(0.5, this.glintV * 1.2)})`; g.fillRect(0, 0, this.W, this.H); this.glintV = Math.max(0, this.glintV - (dt || 1 / 60) * 1.1); }
    // 가장자리 번쩍임: 가운데(싸움이 보이는 곳)는 가리지 않는다. 맞았을 때는 붉게, 큰 타격은 희게
    if (this.edgeV > 0.01) { const gr = g.createRadialGradient(this.W / 2, this.H / 2, Math.min(this.W, this.H) * 0.32, this.W / 2, this.H / 2, Math.hypot(this.W, this.H) * 0.56); gr.addColorStop(0, `rgba(${this.edgeC},0)`); gr.addColorStop(1, `rgba(${this.edgeC},${Math.min(0.75, this.edgeV)})`); g.fillStyle = gr; g.fillRect(0, 0, this.W, this.H); this.edgeV = Math.max(0, this.edgeV - (dt || 1 / 60) * 1.9); } else this.edgeV = 0;
    const u = Math.max(0.8, Math.min(1.5, this.H / 400));
    for (const q of this.standees) {
      const mk = this.marks.get(q.s.id); if (!mk) continue; const [x, y] = this.project(q.body ? q.s.x : q.o.position.x, q.body ? 2.5 : 1.7, q.s.z), on = near === q.s.id, r = (on ? 15 : 11) * u, bob = Math.sin(this.t * 3 + q.s.x) * 3;
      g.beginPath(); g.arc(x, y + bob, r, 0, 6.283); g.fillStyle = on ? '#ffd77a' : 'rgba(20,24,44,.78)'; g.fill(); g.lineWidth = 2; g.strokeStyle = '#ffd77a'; g.stroke();
      g.font = `900 ${Math.round(r * 1.25)}px system-ui, sans-serif`; g.fillStyle = on ? '#1a1830' : '#ffd77a'; g.fillText(mk, x, y + bob + 1);
    }
    // 적 체력 (맞은 적만)
    for (const m of w.mobs) { if (m.dead || m.role === 'boss' || m.hp >= m.max) continue; const [x, y] = this.project(m.x, m.y + 1.7, m.z), bw = 34 * u; g.fillStyle = 'rgba(0,0,0,.55)'; g.fillRect(x - bw / 2, y, bw, 4 * u); g.fillStyle = '#ff6a5a'; g.fillRect(x - bw / 2, y, bw * Math.max(0, m.hp / m.max), 4 * u); }
    // 조준을 고정한 적: 금빛 테가 돌고 머리 위에 화살표가 뜬다
    const tg = w.target;
    if (tg && !tg.dead) {
      const big = tg.role === 'boss', [x, y] = this.project(tg.x, tg.y + (big ? 1.5 : 0.75), tg.z), r = (big ? 46 : 24) * u, a = this.calm ? 0.2 : this.t * 1.6, ty = y - r - 5 * u + (this.calm ? 0 : Math.sin(this.t * 5) * 2);
      for (const [lw, c] of [[5.5 * u, 'rgba(10,10,24,.7)'], [3 * u, '#ffd77a']] as const) { g.lineWidth = lw; g.strokeStyle = c; for (let i = 0; i < 4; i++) { g.beginPath(); g.arc(x, y, r, a + i * 1.5708 + 0.3, a + i * 1.5708 + 1.27); g.stroke(); } }
      g.beginPath(); g.moveTo(x - 7 * u, ty - 9 * u); g.lineTo(x + 7 * u, ty - 9 * u); g.lineTo(x, ty); g.closePath(); g.lineWidth = 2; g.strokeStyle = 'rgba(10,10,24,.8)'; g.stroke(); g.fillStyle = '#ffd77a'; g.fill();
    }
    this.texts = this.texts.filter((q) => (q.t += dt) < 0.75);
    for (const q of this.texts) {
      // 큰 타격의 숫자는 크게 튀어나왔다가 자리 잡는다. 약점을 찌른 큰 타격은 빛살이 붙는다
      // 튀어나오는 탄성: 작게 나와 확 커졌다가 출렁이며 자리 잡고, 위로 솟았다가 느려진다
      const amp = q.hot ? 0.95 : q.big ? 0.65 : 0.32, pop = this.calm ? 1 : q.t < 0.045 ? 0.6 + (0.4 + amp) * (q.t / 0.045) : 1 + amp * Math.exp(-(q.t - 0.045) * 20) * Math.cos((q.t - 0.045) * 30), rise = (q.big ? 3.5 : 3) * q.t - 2.3 * q.t * q.t;
      const [x, y] = this.project(q.x + q.vx * q.t, q.y + rise, q.z), a = Math.min(1, (0.75 - q.t) / 0.25), px = Math.round((q.hot ? 33 : q.big ? 25 : 17) * u * pop);
      g.globalAlpha = a;
      if (q.hot && q.t < 0.22) { const k = q.t / 0.22, r0 = px * (0.7 + k * 0.5), r1 = px * (1.1 + k * 0.9); g.strokeStyle = q.c; g.lineWidth = 2.5 * u * (1 - k); g.beginPath(); for (let i = 0; i < 8; i++) { const an = i * 0.785 + 0.39; g.moveTo(x + Math.cos(an) * r0 * 1.3, y + Math.sin(an) * r0 * 0.8); g.lineTo(x + Math.cos(an) * r1 * 1.3, y + Math.sin(an) * r1 * 0.8); } g.stroke(); }
      g.font = `900 ${px}px system-ui, sans-serif`; g.lineWidth = q.big ? 5 : 4; g.strokeStyle = 'rgba(10,10,24,.85)'; g.strokeText(q.s, x, y); g.fillStyle = q.c; g.fillText(q.s, x, y);
    }
    g.globalAlpha = 1;
  }
  dispose(): void { this.leave(); this.juice.dispose(); this.post.dispose(); this.mirror.dispose(); this.gl.dispose(); }
}
