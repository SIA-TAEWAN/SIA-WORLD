/**
 * 이 게임만의 기사 동작: 점프 · 공중 베기 · 내려찍기 · 슬라이딩 · 등장 · 대화 · 조사 · 놀람.
 * 던전 기사(Hero3D)가 제 동작을 잡은 뒤, 그 위에 덮어쓴다. 뼈대와 기준 자세가 던전의 동작 파일과 같아서
 * 던전 기사가 뼈마다 계산해 둔 보정값(joints 의 pre · post)을 그대로 쓴다. 파일은 scripts/moves-glb.mjs 로 만든다.
 */
import * as T from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import type { Hero3D } from '../../../edungeon/src/gfx/hero3d';
import file from '../art/move/knight.glb?url';

export type Move = 'jump' | 'airslash' | 'slam' | 'slide' | 'land' | 'talk' | 'pick' | 'shock';
/** [동작, 그 동작 안의 시각(초)] */
export type Act = [Move, number] | null;
type Line = { at(t: number): ArrayLike<number> };
interface Clips { len: Record<string, number>; rot: Record<string, Map<string, Line>>; hip: Record<string, Line> }
let got: Clips | null = null, asked: Promise<void> | null = null;
function load(): void {
  asked ??= new GLTFLoader().loadAsync(file).then((g) => {
    const c: Clips = { len: {}, rot: {}, hip: {} };
    for (const a of g.animations) {
      c.len[a.name] = a.duration; c.rot[a.name] = new Map();
      for (const tr of a.tracks) {
        const i = tr.name.lastIndexOf('.'), it = (tr as T.KeyframeTrack & { createInterpolant(): T.Interpolant }).createInterpolant(), line: Line = { at: (t) => it.evaluate(t) as ArrayLike<number> };
        if (tr.name.endsWith('.position')) c.hip[a.name] = line; else c.rot[a.name].set(tr.name.slice(0, i), line);
      }
    }
    got = c;
  }, () => { asked = null; });
}
/** 동작 파일을 다 받았다 */
export const ready = (): boolean => !!got;
/** 동작의 길이(초). 아직 못 받았으면 0 */
export const lenOf = (m: Move): number => got?.len[m] ?? 0;
interface Joint { b: T.Object3D; pre: T.Quaternion; post: T.Quaternion }
const Q = new T.Quaternion(), P = new T.Quaternion(), X = new T.Vector3(1, 0, 0);
/**
 * 달릴 때의 고개. 던전 기사는 위에서 내려다보는 카메라에 얼굴이 보이게 턱을 0.42 들어 둔다 (hero3d 의 CHIN).
 * 서 있을 때는 괜찮지만 달리는 동작은 고개가 이미 서 있어서, 낮은 카메라로 옆에서 보면 고개를 뒤로 젖히고 달리는 것처럼 보인다.
 * → 달리는 동안만 든 턱을 되돌리고(BOW), 몸 전체를 진행 방향으로 조금 더 숙인다(LEAN). 보이는 자세만 바꾼다.
 */
const BOW = 0.42, LEAN = 0.07;
/** 기사 하나에 얹는 동작 층 */
export class Extra {
  private w = 0; private last: Act = null; private joints: Joint[]; private hips: T.Object3D | undefined; private hipK: number;
  private head: T.Object3D | undefined; private top: T.Object3D; private run = 0; private kept: T.Quaternion | null = null;
  constructor(h: Hero3D) { const p = h as unknown as { joints?: Joint[]; hips?: T.Object3D; hipK?: number; head?: T.Object3D }; this.joints = p.joints ?? []; this.hips = p.hips; this.hipK = p.hipK ?? 1; this.head = p.head; this.top = h.root; load(); }
  /** 던전 기사가 자세를 잡기 '전' 에 부른다: 지난번에 숙인 고개를 되돌린다 (던전 기사는 지금 뼈의 각도에서 이어 가므로, 그대로 두면 숙임이 쌓인다) */
  back(): void { if (this.kept && this.head) this.head.quaternion.copy(this.kept); }
  /** 자세를 다 잡은 '뒤' 에 부른다. on: 달리는 동작이 윗몸을 잡고 있다. 몸 전체를 더 숙일 각도를 돌려준다 */
  bow(on: boolean, dt: number): number {
    this.run += ((on ? 1 : 0) - this.run) * (dt > 0 ? 1 - Math.exp(-dt / 0.09) : 0); if (this.run < 0.002) this.run = 0;
    const h = this.head; if (!h) return 0; (this.kept ??= new T.Quaternion()).copy(h.quaternion); if (!this.run) return 0;
    P.identity(); for (let o = h.parent; o && o !== this.top; o = o.parent) P.premultiply(o.quaternion); // 고개의 부모가 몸 안에서 향한 쪽
    Q.setFromAxisAngle(X, BOW * this.run).multiply(P); h.quaternion.premultiply(P.invert().multiply(Q)); // 몸의 가로축으로 앞으로 돌린다
    return LEAN * this.run;
  }
  /** 던전 기사가 자세를 잡은 뒤에 부른다. act 가 없으면 서서히 빠진다. hip: 엉덩이 높이도 동작을 따른다 (점프처럼 게임이 높이를 정하는 동작은 false) */
  put(act: Act, dt: number, hip: boolean): void {
    if (!got || !this.joints.length) return;
    this.w += ((act ? 1 : 0) - this.w) * (dt > 0 ? 1 - Math.exp(-dt / 0.05) : 1); if (act) this.last = act; else if (this.w < 0.02) { this.w = 0; this.last = null; }
    const a = this.last; if (!a || this.w <= 0) return; const rot = got.rot[a[0]], t = Math.min(a[1], got.len[a[0]]);
    for (const j of this.joints) { const l = rot.get(j.b.name); if (!l) continue; Q.fromArray(l.at(t) as number[]).premultiply(j.pre).multiply(j.post); j.b.quaternion.slerp(Q, this.w); }
    if (hip && this.hips && got.hip[a[0]]) this.hips.position.y += (got.hip[a[0]].at(t)[1] * this.hipK - this.hips.position.y) * this.w;
  }
}
