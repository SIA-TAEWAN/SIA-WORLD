/**
 * 뼈대 애니메이션 기사: 원작 game/scenes/knight_rig.gd 를 Phaser 로 옮긴 것 (무릎 리그의 서 있기 · 걷기 · 공격 · 맞기 · 쓰러짐 · 표정 · 전직 덧그림).
 * 부위 그림 · 관절은 scripts/copy-art.py 가 만든 src/data/rigs.gen.json + public/art/rigs/<리그>.webp.
 * 이 컨테이너의 위치 = 발 가운데. 각도는 오른쪽을 보는 그림 기준, +각도 = 시계 방향 (화면 y 가 아래로 커진다).
 */
import Phaser from 'phaser';
import RIGS from '../data/rigs.gen.json';

interface Part { name: string; parent: string; z: number; pivot: number[]; offset: number[]; sole?: number[]; toe?: number; heel?: number }
interface Extra { name: string; frame: string; bone: string; pos: number[]; z: number; grip?: number[]; scale?: number | number[]; rot?: number; weapon?: boolean; sway?: number; bob?: number; modulate?: string }
interface RigData { size: number[]; scale: number; frames: Record<string, number[]>; parts: Part[]; extras: Record<string, Extra[]> }
const DATA = RIGS as unknown as Record<string, RigData>;
/** 다른 게임이 제 뼈대를 더한다 (같은 모양의 rigs.gen.json) */
export function registerRigs(extra: unknown): void { Object.assign(DATA, extra as Record<string, RigData>); }

export type AttackKind = 'slash' | 'thrust' | 'slam' | 'cast' | 'combo' | 'spin';
const ATTACK_TIMES: Record<AttackKind, number> = { slash: 0.34, thrust: 0.34, slam: 0.46, spin: 0.44, cast: 0.5, combo: 0.5 };
const WEAPON_ROT: Record<AttackKind, number> = { slash: 1.75, thrust: 3.1, slam: 3.1, spin: 3.1, cast: 2.2, combo: 1.9 };
const ATTACK_TIME = 0.34;
const HURT_TIME = 0.3;
const GAIT_HZ = 2.2;
const GAIT_THIGH = 0.78;
const GAIT_BACK = 0.26;
const GAIT_KNEE = 1.2;
const GAIT_KICK = 0.85;
const GAIT_KICK_END = 0.32;
const GAIT_TILT = 0.3;
const TOE_FIT = 0.6;
const HIP_MERGE = 0.9;
const ARM_SWING = [0.55, 0.45];
const ARM_SWING_FREE = [0.6, 1.15];
const TAU = Math.PI * 2;

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v);
const smooth = (a: number, b: number, x: number) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
/** Godot ease(x, c): c < 1 이면 빨리 시작해 느려진다 */
const ease = (x: number, c: number) => { const t = clamp(x, 0, 1); return c < 1 ? 1 - Math.pow(1 - t, 1 / c) : Math.pow(t, c); };
const toward = (a: number, b: number, d: number) => (Math.abs(b - a) <= d ? b : a + Math.sign(b - a) * d);
const fmod = (a: number, b: number) => ((a % b) + b) % b;
type Rot = Record<string, number>;

/** 걸음 한 주기의 [허벅지 각도, 무릎 접힘] */
function gait(p: number): [number, number] {
  let thigh = 0;
  let shin = 0;
  if (p < 0.5) {
    const u = p / 0.5;
    thigh = lerp(-GAIT_THIGH, GAIT_BACK, u);
    shin = lerp(-GAIT_TILT, GAIT_TILT * 0.6, u) + 0.1 * Math.sin(u * Math.PI);
  } else {
    const v = (p - 0.5) / 0.5;
    if (v < GAIT_KICK_END) {
      const u = smooth(0, GAIT_KICK_END, v);
      thigh = GAIT_BACK;
      shin = lerp(GAIT_TILT * 0.6, GAIT_BACK + GAIT_KICK, u);
    } else if (v < 0.68) {
      const u = smooth(GAIT_KICK_END, 0.68, v);
      thigh = lerp(GAIT_BACK, -GAIT_KNEE, u);
      shin = lerp(GAIT_BACK + GAIT_KICK, 0.05, u);
    } else {
      const u = smooth(0.68, 1, v);
      thigh = lerp(-GAIT_KNEE, -GAIT_THIGH, u);
      shin = lerp(0.05, -GAIT_TILT, u);
    }
  }
  return [thigh, Math.max(0, shin - thigh)];
}

interface Bone { parent: string | null; rx: number; ry: number; x: number; y: number; rot: number; wx: number; wy: number; wr: number }
interface Piece { img: Phaser.GameObjects.Image; bone: string; extra: Extra | null; phase: number; now: number }
interface Leg { hip: number[]; knee: number[]; sole: number[]; a1: number; a2: number; toe: number; heel: number }

export const rigTexture = (key: string) => `rig:${key}`;
export const rigUrl = (key: string) => new URL(`art/rigs/${key}.webp`, document.baseURI).href;
export const hasRig = (key: string) => !!DATA[key];
/** 받은 그림 한 장에 부위마다의 자리를 적는다 (한 번만) */
export function cutRigTexture(scene: Phaser.Scene, key: string): void {
  const tex = scene.textures.get(rigTexture(key));
  for (const [name, f] of Object.entries(DATA[key].frames)) if (!tex.has(name)) tex.add(name, 0, f[0], f[1], f[2], f[3]);
}

export class KnightRig extends Phaser.GameObjects.Container {
  moving = false;
  dead = false;
  private data_: RigData;
  private bones: Record<string, Bone> = {};
  private order: string[] = [];
  private pieces: Piece[] = [];
  private head: Phaser.GameObjects.Image | null = null;
  private legs: Record<string, Leg> = {};
  private knee = false;
  private s = 1;
  private t = Math.random() * 10;
  private walk = 0;
  private gaitK = 0;
  private attackT = -1;
  private attackKind: AttackKind = 'slash';
  private hurtT = -1;
  private hurtFace = 0;
  private atkFace = 0;
  private deadT = 0;
  private blinkIn = 1 + Math.random() * 4;
  private blinkT = -1;
  private face = 'normal';
  private happy = 0;
  private free: boolean;

  /** look: 1 그대로 · 2 2차 덧그림 · 3 3차 무기 (3차 리그) */
  constructor(scene: Phaser.Scene, readonly key: string, look: number) {
    super(scene, 0, 0);
    const data = (this.data_ = DATA[key]);
    this.free = key.startsWith('apprentice');
    const tex = rigTexture(key);
    const pivots: Record<string, number[]> = { root: [0, 0] };
    for (const p of data.parts) pivots[p.name] = p.pivot;
    this.bones.root = { parent: null, rx: 0, ry: 0, x: 0, y: 0, rot: 0, wx: 0, wy: 0, wr: 0 };
    this.order.push('root');
    let left = data.parts.slice();
    for (let i = 0; i < 8 && left.length; i++) {
      const later: Part[] = [];
      for (const p of left) {
        if (!this.bones[p.parent]) { later.push(p); continue; }
        const rx = p.pivot[0] - pivots[p.parent][0];
        const ry = p.pivot[1] - pivots[p.parent][1];
        this.bones[p.name] = { parent: p.parent, rx, ry, x: rx, y: ry, rot: 0, wx: 0, wy: 0, wr: 0 };
        this.order.push(p.name);
      }
      left = later;
    }
    const rows: { z: number; part?: Part; extra?: Extra }[] = data.parts.map((p) => ({ z: p.z, part: p }));
    const extras = look >= 2 ? data.extras[String(look)] ?? (look >= 3 ? data.extras['2'] : undefined) ?? [] : [];
    for (const e of extras) if (this.bones[e.bone] && data.frames[e.frame]) rows.push({ z: e.z, extra: e });
    rows.sort((a, b) => a.z - b.z);
    const shadow = scene.add.ellipse(0, 2, 150, 26, 0x000000, 0.22);
    this.add(shadow);
    for (const r of rows) {
      if (r.part) {
        const f = data.frames[r.part.name];
        const img = scene.add.image(0, 0, tex, r.part.name).setOrigin(-r.part.offset[0] / f[2], -r.part.offset[1] / f[3]);
        if (r.part.name === 'head') this.head = img;
        this.add(img);
        this.pieces.push({ img, bone: r.part.name, extra: null, phase: 0, now: 0 });
      } else if (r.extra) {
        const e = r.extra;
        const f = data.frames[e.frame];
        const grip = e.grip ?? [f[2] / 2, f[3] / 2];
        const img = scene.add.image(0, 0, tex, e.frame).setOrigin(grip[0] / f[2], grip[1] / f[3]);
        const sc = e.scale ?? 1;
        if (Array.isArray(sc)) img.setScale(sc[0], sc[1]); else img.setScale(sc);
        if (e.modulate) img.setTint(Phaser.Display.Color.HexStringToColor(e.modulate).color);
        this.add(img);
        this.pieces.push({ img, bone: e.bone, extra: e, phase: this.pieces.length * 1.7, now: e.rot ?? 0 });
      }
    }
    // 무릎: 다리 길이 · 서 있는 각도 · 발 길이
    const by: Record<string, Part> = {};
    for (const p of data.parts) by[p.name] = p;
    this.knee = true;
    for (const side of ['f', 'b']) {
      const leg = this.bones[`leg_${side}`];
      const shin = this.bones[`shin_${side}`];
      if (!leg || !shin || by[`shin_${side}`].parent !== `leg_${side}`) { this.knee = false; break; }
      const knee = [shin.rx, shin.ry];
      const sole = by[`shin_${side}`].sole ?? [0, -(leg.ry + knee[1])];
      this.legs[side] = { hip: [leg.rx, leg.ry], knee, sole, a1: Math.atan2(-knee[0], knee[1]), a2: Math.atan2(-sole[0], sole[1]), toe: by[`shin_${side}`].toe ?? 14, heel: by[`shin_${side}`].heel ?? 8 };
    }
    this.setHeight(120);
    this.pose();
  }
  /** 화면에서의 키 (px) */
  setHeight(px: number): this {
    this.s = (px * this.data_.scale) / this.data_.size[1];
    this.setScale(this.s);
    return this;
  }
  attack(kind: AttackKind = 'slash'): void {
    if (this.dead) return;
    this.attackKind = kind;
    this.attackT = 0;
  }
  hurt(): void {
    if (this.dead) return;
    this.hurtT = 0;
    this.hurtFace = 0.5;
  }
  cheer(sec = 1.2): void { this.happy = sec; }
  get attacking(): boolean { return this.attackT >= 0; }
  /** 머리 위 (컨테이너 기준 화면 px, 음수) */
  get top(): number { return -this.data_.size[1] * this.s * 0.98; }

  step(dt: number): void {
    this.t += dt;
    const walking = this.moving && !this.dead;
    this.gaitK = toward(this.gaitK, walking ? 1 : 0, dt * (walking ? 9 : 7));
    if (walking) this.walk += dt * 1.15;
    else if (this.gaitK <= 0 || this.dead) { this.walk = 0; this.gaitK = 0; }
    if (this.attackT >= 0) {
      this.attackT += dt;
      if (this.attackT > ATTACK_TIMES[this.attackKind]) this.attackT = -1;
    }
    if (this.hurtT >= 0) {
      this.hurtT += dt;
      if (this.hurtT > HURT_TIME) this.hurtT = -1;
    }
    this.deadT = this.dead ? Math.min(this.deadT + dt, 1) : 0;
    this.happy = Math.max(0, this.happy - dt);
    // 무기 각도
    for (const p of this.pieces) {
      if (!p.extra?.weapon) continue;
      const attacking = this.attackT >= 0 && !this.dead;
      const target = attacking ? WEAPON_ROT[this.attackKind] : p.extra.rot ?? 0;
      p.now = lerp(p.now, target, clamp(dt * (attacking ? 26 : 9), 0, 1));
    }
    this.faceStep(dt);
    this.pose();
  }
  private faceStep(dt: number): void {
    if (!this.head) return;
    this.hurtFace = Math.max(0, this.hurtFace - dt);
    this.atkFace = this.attackT >= 0 ? 0.14 : Math.max(0, this.atkFace - dt);
    let want = 'normal';
    if (this.dead) want = 'dead';
    else if (this.hurtFace > 0) want = 'hurt';
    else if (this.happy > 0) want = 'happy';
    else if (this.atkFace > 0) want = 'attack';
    if (want === 'normal') {
      if (this.blinkT >= 0) {
        this.blinkT += dt;
        if (this.blinkT >= 0.12) { this.blinkT = -1; this.blinkIn = 2.2 + Math.random() * 3.3; }
      } else {
        this.blinkIn -= dt;
        if (this.blinkIn <= 0) this.blinkT = 0;
      }
      if (this.blinkT >= 0) want = 'blink';
    } else {
      this.blinkT = -1;
      this.blinkIn = Math.max(this.blinkIn, 0.5);
    }
    if (want !== 'normal' && !this.data_.frames[`head_${want}`]) want = 'normal';
    if (want !== this.face) {
      this.face = want;
      this.head.setFrame(want === 'normal' ? 'head' : `head_${want}`);
    }
  }
  private legLen(): number { return Math.abs(this.bones.leg_f?.ry ?? 40); }
  private legSet(rot: Rot, side: string, thigh: number, bend: number, k = 1): void {
    const l = this.legs[side];
    rot[`leg_${side}`] = lerp(rot[`leg_${side}`] ?? 0, thigh - l.a1, k);
    rot[`shin_${side}`] = lerp(rot[`shin_${side}`] ?? 0, bend - (l.a2 - l.a1), k);
  }
  /** 그 다리의 가장 낮은 점의 y (0 = 땅, + = 땅 밑) */
  private footLow(rot: Rot, side: string, part: number): number {
    const l = this.legs[side];
    const r1 = rot[`leg_${side}`] ?? 0;
    const r2 = r1 + (rot[`shin_${side}`] ?? 0);
    const y = l.hip[1] + l.knee[0] * Math.sin(r1) + l.knee[1] * Math.cos(r1) + l.sole[0] * Math.sin(r2) + l.sole[1] * Math.cos(r2);
    return y + Math.max(0, l.toe * Math.sin(r2), -l.heel * Math.sin(r2)) * part;
  }
  private attackPose(kind: AttackKind, a: number, rot: Rot): { lift: number; lunge: number } {
    const u = clamp(a / ATTACK_TIMES[kind], 0, 1);
    let lift = 0;
    let lunge = 0;
    if (kind === 'thrust') {
      const arm = u < 0.3 ? lerp(0, 0.7, u / 0.3) : u < 0.55 ? lerp(0.7, -1.6, ease((u - 0.3) / 0.25, 0.3)) : lerp(-1.6, 0, (u - 0.55) / 0.45);
      const lean = lerp(-0.05, 0.2, clamp((u - 0.3) / 0.25, 0, 1)) * (1 - clamp((u - 0.6) / 0.4, 0, 1));
      rot.arm_f = arm;
      rot.torso += lean;
      rot.leg_f -= lean * 1.5;
      rot.leg_b += lean * 1.2;
      lunge = 40 * clamp((u - 0.3) / 0.2, 0, 1) * (1 - clamp((u - 0.6) / 0.4, 0, 1));
    } else if (kind === 'slam') {
      if (u < 0.45) {
        const k = ease(u / 0.45, 0.5);
        rot.arm_f = -3 * k; rot.arm_b = -2.6 * k; rot.torso -= 0.12 * k;
        lift = 18 * Math.sin(k * Math.PI * 0.5);
      } else if (u < 0.62) {
        const k = (u - 0.45) / 0.17;
        rot.arm_f = lerp(-3, -0.7, k); rot.arm_b = lerp(-2.6, -0.5, k); rot.torso += lerp(-0.12, 0.32, k);
        lift = lerp(18, -4, k);
      } else {
        const k = (u - 0.62) / 0.38;
        rot.arm_f = lerp(-0.7, 0, k); rot.arm_b = lerp(-0.5, 0, k); rot.torso += lerp(0.32, 0, k);
        lift = lerp(-4, 0, k);
      }
    } else if (kind === 'spin') {
      if (u < 0.25) {
        const k = ease(u / 0.25, 0.5);
        rot.arm_f = 1.3 * k; rot.arm_b = -0.6 * k; rot.torso -= 0.2 * k; rot.head += 0.1 * k; rot.leg_f -= 0.45 * k; rot.leg_b += 0.35 * k;
        lift = -7 * k;
      } else if (u < 0.7) {
        const k = ease((u - 0.25) / 0.45, 0.6);
        rot.arm_f = lerp(1.3, -4.4, k); rot.arm_b = lerp(-0.6, 1.4, k); rot.torso += lerp(-0.2, 0.26, k); rot.head += lerp(0.1, -0.12, k);
        rot.leg_f -= lerp(0.45, -0.25, k); rot.leg_b += lerp(0.35, -0.2, k); rot.cape += 0.55 * Math.sin(k * Math.PI);
        lift = lerp(-7, 10, Math.sin(k * Math.PI * 0.5));
        lunge = 14 * Math.sin(k * Math.PI);
      } else {
        const k = ease((u - 0.7) / 0.3, 0.6);
        rot.arm_f = lerp(-4.4, 0, k); rot.arm_b = lerp(1.4, 0, k); rot.torso += lerp(0.26, 0, k); rot.head += lerp(-0.12, 0, k);
        rot.leg_f -= lerp(-0.25, 0, k); rot.leg_b += lerp(-0.2, 0, k);
        lift = lerp(10, 0, k);
      }
    } else if (kind === 'cast') {
      const k = ease(clamp(u / 0.35, 0, 1), 0.5) * (1 - clamp((u - 0.75) / 0.25, 0, 1));
      rot.arm_f = -2.2 * k; rot.arm_b = -1.9 * k; rot.head -= 0.12 * k; rot.torso -= 0.05 * k; rot.cape += 0.25 * k;
      lift = 8 * k;
    } else if (kind === 'combo') {
      const n = Math.min(Math.floor(u * 3), 2);
      const v = u * 3 - n;
      const arm = v > 0.25 ? lerp(-2.4, -0.3, ease(v, 0.4)) : lerp(-0.3, -2.4, v / 0.25);
      if (n === 1) { rot.arm_b = arm; rot.arm_f = -0.3; } else rot.arm_f = arm;
      rot.torso += 0.1 * Math.sin(v * Math.PI);
      if (u > 0.9) rot.arm_f = lerp(rot.arm_f, 0, (u - 0.9) / 0.1);
      lunge = 16 * Math.sin(clamp(v, 0, 1) * Math.PI) + 10 * Math.sin(u * Math.PI);
    } else {
      let arm = 0;
      let lean = 0;
      if (a < 0.08) { const k = a / 0.08; arm = lerp(0, -2.6, k); lean = lerp(0, -0.08, k); }
      else if (a < 0.18) { const k = (a - 0.08) / 0.1; arm = lerp(-2.6, -0.5, ease(k, 0.4)); lean = lerp(-0.08, 0.14, k); }
      else { const k = (a - 0.18) / (ATTACK_TIME - 0.18); arm = lerp(-0.5, 0, k); lean = lerp(0.14, 0, k); }
      rot.arm_f = arm;
      rot.torso += lean;
      rot.head += -lean * 0.4;
      rot.arm_b += lean * 1.5;
      lunge = 30 * (a < 0.18 ? clamp((a - 0.06) / 0.08, 0, 1) : 1 - ease((a - 0.18) / (ATTACK_TIME - 0.18), 0.6));
      rot.leg_f -= lunge * 0.012;
      rot.leg_b += lunge * 0.01;
    }
    return { lift, lunge };
  }
  private pose(): void {
    const rot: Rot = { root: 0, torso: 0, head: 0, arm_f: 0, arm_b: 0, leg_f: 0, leg_b: 0, shin_f: 0, shin_b: 0, cape: 0 };
    const breath = Math.sin(this.t * TAU * 0.5);
    const b01 = breath * 0.5 + 0.5;
    rot.head = breath * 0.025;
    rot.arm_f = -0.04 + breath * 0.04;
    rot.arm_b = 0.04 - breath * 0.04;
    rot.cape = 0.04 + Math.sin(this.t * TAU * 0.4 + 1) * 0.04;
    let hop = 0;
    let push = 0;
    let merge = 0;
    if (this.knee) for (const side of ['f', 'b']) { rot[`leg_${side}`] = -0.025 * b01; rot[`shin_${side}`] = 0.05 * b01; }
    if (this.gaitK > 0 && !this.dead && this.knee) {
      const g = this.gaitK * this.gaitK * (3 - 2 * this.gaitK);
      const ph = this.walk * GAIT_HZ;
      const pf = fmod(ph, 1);
      const gf = gait(pf);
      const gb = gait(fmod(ph + 0.5, 1));
      this.legSet(rot, 'f', gf[0], gf[1], g);
      this.legSet(rot, 'b', gb[0], gb[1], g);
      const sw = Math.cos(pf * TAU);
      if (this.free) {
        rot.arm_f = lerp(rot.arm_f, lerp(-ARM_SWING_FREE[1], ARM_SWING_FREE[0], sw * 0.5 + 0.5), g);
        rot.arm_b = lerp(rot.arm_b, lerp(-ARM_SWING_FREE[1], ARM_SWING_FREE[0], 0.5 - sw * 0.5), g);
      } else {
        rot.arm_f = lerp(rot.arm_f, lerp(-ARM_SWING[1], ARM_SWING[0], sw * 0.5 + 0.5), g);
        rot.arm_b = lerp(rot.arm_b, -0.5 * sw - 0.1, g);
      }
      rot.torso = 0.09 * g;
      rot.head = lerp(rot.head, -0.04 + Math.sin(ph * TAU * 2) * 0.025, g);
      rot.cape = lerp(rot.cape, 0.22 + Math.sin(ph * TAU * 2) * 0.06, g);
      merge = g * HIP_MERGE;
    }
    if (this.happy > 0 && !this.dead && this.attackT < 0) {
      // 기쁨: 두 팔을 들고 콩콩 뛴다
      const k = Math.min(1, this.happy * 4);
      rot.arm_f = lerp(rot.arm_f, -2.6, k);
      rot.arm_b = lerp(rot.arm_b, -2.3, k);
      hop += Math.abs(Math.sin(this.t * 9)) * 10 * k;
    }
    if (this.attackT >= 0 && !this.dead) {
      const lf = rot.leg_f;
      const lb = rot.leg_b;
      const res = this.attackPose(this.attackKind, this.attackT, rot);
      push = res.lunge;
      hop = Math.max(hop, res.lift);
      if (this.knee) {
        rot.shin_f += Math.max(0, lf - rot.leg_f) * 0.9;
        rot.shin_b += Math.max(0, lb - rot.leg_b) * 0.9;
        if (res.lift < 0) {
          const c = Math.acos(clamp(1 + res.lift / this.legLen(), 0, 1));
          for (const side of ['f', 'b']) { rot[`leg_${side}`] -= c; rot[`shin_${side}`] += 2 * c; }
        }
      }
    }
    if (this.hurtT >= 0 && !this.dead) {
      const k = 1 - this.hurtT / HURT_TIME;
      rot.torso -= 0.22 * k; rot.head -= 0.15 * k; rot.arm_f += 0.4 * k; rot.arm_b += 0.4 * k; rot.shin_f += 0.25 * k; rot.leg_f -= 0.12 * k;
      push -= 20 * k * k + Math.sin(this.hurtT * 80) * 5 * k;
    }
    let lowMin = -Infinity;
    if (this.dead) {
      const k = ease(this.deadT < 0.4 ? this.deadT / 0.4 : 1, 0.5);
      rot.leg_f = 0; rot.shin_f = 0; rot.leg_b = 0; rot.shin_b = 0;
      if (this.knee) { this.legSet(rot, 'f', -1.9, 0.95, k); this.legSet(rot, 'b', -1.7, 0.6, k); }
      rot.torso = -0.38 * k; rot.head = -0.18 * k; rot.arm_f = 0.35 * k; rot.arm_b = 0.5 * k; rot.cape = 0.25 * k;
      hop = 0;
      push = 0;
      lowMin = -(this.legLen() - 13) * k;
    }
    let lift = hop;
    if (this.knee) {
      const part = lerp(1, TOE_FIT, merge / HIP_MERGE);
      lift = Math.max(this.footLow(rot, 'f', part), this.footLow(rot, 'b', part), lowMin) + hop;
    }
    // 뼈에 각도 · 위치를 적고, 뿌리부터 화면 변환을 만든다
    for (const n of this.order) {
      const b = this.bones[n];
      b.rot = rot[n] ?? 0;
      b.x = b.rx;
      b.y = b.ry;
    }
    if (merge > 0 && this.knee) {
      const cx = (this.legs.f.hip[0] + this.legs.b.hip[0]) * 0.5;
      this.bones.leg_f.x = lerp(this.bones.leg_f.x, cx, merge);
      this.bones.leg_b.x = lerp(this.bones.leg_b.x, cx, merge);
    }
    this.bones.root.x = push;
    this.bones.root.y = -lift;
    for (const n of this.order) {
      const b = this.bones[n];
      const p = b.parent ? this.bones[b.parent] : null;
      if (!p) { b.wx = b.x; b.wy = b.y; b.wr = b.rot; continue; }
      const c = Math.cos(p.wr);
      const s = Math.sin(p.wr);
      b.wx = p.wx + b.x * c - b.y * s;
      b.wy = p.wy + b.x * s + b.y * c;
      b.wr = p.wr + b.rot;
    }
    for (const p of this.pieces) {
      const b = this.bones[p.bone];
      if (!p.extra) { p.img.setPosition(b.wx, b.wy).setRotation(b.wr); continue; }
      const e = p.extra;
      const hx = e.pos[0];
      const hy = e.pos[1] + (e.bob ?? 0) * Math.sin(this.t * 2.6 + p.phase);
      const c = Math.cos(b.wr);
      const s = Math.sin(b.wr);
      const r = (e.weapon ? p.now : e.rot ?? 0) + (e.sway ?? 0) * (Math.sin(this.t * 2.1 + p.phase) + (this.moving && !this.dead ? 1.6 : 0));
      p.img.setPosition(b.wx + hx * c - hy * s, b.wy + hx * s + hy * c).setRotation(b.wr + r);
    }
    const flash = this.hurtT >= 0 && this.hurtT < 0.07 && !this.dead;
    for (const p of this.pieces) {
      if (flash) p.img.setTintFill(0xffffff);
      else if (p.extra?.modulate) p.img.setTint(Phaser.Display.Color.HexStringToColor(p.extra.modulate).color);
      else p.img.clearTint();
    }
  }
}
