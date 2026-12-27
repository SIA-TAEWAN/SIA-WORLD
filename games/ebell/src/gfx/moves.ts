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
const Q = new T.Quaternion();
/** 기사 하나에 얹는 동작 층 */
export class Extra {
  private w = 0; private last: Act = null; private joints: Joint[]; private hips: T.Object3D | undefined; private hipK: number;
  constructor(h: Hero3D) { const p = h as unknown as { joints?: Joint[]; hips?: T.Object3D; hipK?: number }; this.joints = p.joints ?? []; this.hips = p.hips; this.hipK = p.hipK ?? 1; load(); }
  /** 던전 기사가 자세를 잡은 뒤에 부른다. act 가 없으면 서서히 빠진다. hip: 엉덩이 높이도 동작을 따른다 (점프처럼 게임이 높이를 정하는 동작은 false) */
  put(act: Act, dt: number, hip: boolean): void {
    if (!got || !this.joints.length) return;
    this.w += ((act ? 1 : 0) - this.w) * (dt > 0 ? 1 - Math.exp(-dt / 0.05) : 1); if (act) this.last = act; else if (this.w < 0.02) { this.w = 0; this.last = null; }
    const a = this.last; if (!a || this.w <= 0) return; const rot = got.rot[a[0]], t = Math.min(a[1], got.len[a[0]]);
    for (const j of this.joints) { const l = rot.get(j.b.name); if (!l) continue; Q.fromArray(l.at(t) as number[]).premultiply(j.pre).multiply(j.post); j.b.quaternion.slerp(Q, this.w); }
    if (hip && this.hips && got.hip[a[0]]) this.hips.position.y += (got.hip[a[0]].at(t)[1] * this.hipK - this.hips.position.y) * this.w;
  }
}
