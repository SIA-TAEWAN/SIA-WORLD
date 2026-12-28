/**
 * 전투 이펙트의 바탕 (그리기만 한다 — 규칙 · 결과에는 닿지 않는다).
 * - 그림 한 장 (TEX): 빛 알갱이 · 불꽃 줄기 · 돌 조각 · 잎 · 물방울 · 고리 · 육각 방패 · 화살표 · 초승달 베기 … 를 캔버스로 한 번 그려 둔다 (받는 파일 없음).
 * - 알갱이 (p / burst): 정해진 수의 Image 를 돌려 쓴다. 프레임마다 새로 만드는 것이 없다.
 * - 한 번 반짝이는 그림 (pulse), 번개 (bolt), 땅 금 (crack), 피해 숫자 (num), 화면 (어둡게 · 물들이기 · 번쩍 · 흔들기 · 당기기 · 멈칫 · 느리게).
 * 시간은 ×1 기준 ms 로 적고 배속만큼 빨리 흐른다. calm (움직임 줄이기) 이면 흔들림 · 번쩍임 · 알갱이를 내지 않는다.
 */
import Phaser from 'phaser';
import { calm } from '../../settings';

export const TEX = 'hsfx';
/** 화면 가장자리 번쩍임 (가운데는 비고 가장자리로 갈수록 짙은 그림 한 장) */
const EDGE = 'hsfx-edge';
export type Frame = 'dot' | 'orb' | 'spark' | 'shard' | 'leaf' | 'drop' | 'ring' | 'wave' | 'hex' | 'arrow' | 'cres' | 'star' | 'smoke' | 'conf' | 'plus';
/** 알갱이 · 반짝임의 성질 */
export const ADD = 1, ALIGN = 2, INOUT = 4, UNDER = 8, SPIN = 16, HOLD = 32;
/** 유닛 위 · 아래의 깊이 (유닛은 10 + y / 10) */
const D_UNDER = 7, D_OVER = 300, D_NUM = 400, D_FLASH = 500;
/** 집중선의 수 */
const NLINE = 26;
const FW: Record<string, number> = {};
const TAU = Math.PI * 2;

function buildEdge(scene: Phaser.Scene): void {
  if (scene.textures.exists(EDGE)) return;
  const t = scene.textures.createCanvas(EDGE, 128, 128);
  if (!t) return;
  const c = t.context, g = c.createRadialGradient(64, 64, 30, 64, 64, 90);
  g.addColorStop(0, 'rgba(255,255,255,0)'); g.addColorStop(0.55, 'rgba(255,255,255,0.28)'); g.addColorStop(1, 'rgba(255,255,255,1)');
  c.fillStyle = g; c.fillRect(0, 0, 128, 128);
  t.refresh();
}
function build(scene: Phaser.Scene): void {
  buildEdge(scene);
  if (scene.textures.exists(TEX)) return;
  const t = scene.textures.createCanvas(TEX, 1024, 512);
  if (!t) return;
  const c = t.context;
  let x = 2, y = 2, rowH = 0;
  const cell = (name: Frame, w: number, h: number, draw: (w: number, h: number) => void): void => {
    if (x + w + 2 > 1024) { x = 2; y += rowH + 2; rowH = 0; }
    c.save(); c.translate(x, y); c.beginPath(); c.rect(0, 0, w, h); c.clip();
    draw(w, h);
    c.restore();
    t.add(name, 0, x, y, w, h);
    FW[name] = w;
    x += w + 2; rowH = Math.max(rowH, h);
  };
  const glow = (cx: number, cy: number, r: number, stops: [number, number][]): void => {
    const g = c.createRadialGradient(cx, cy, 0, cx, cy, r);
    for (const [o, a] of stops) g.addColorStop(o, `rgba(255,255,255,${a})`);
    c.fillStyle = g; c.fillRect(cx - r, cy - r, r * 2, r * 2);
  };
  cell('dot', 96, 96, (w) => glow(w / 2, w / 2, w / 2, [[0, 1], [0.25, 0.75], [0.6, 0.2], [1, 0]]));
  cell('orb', 48, 48, (w) => glow(w / 2, w / 2, w / 2, [[0, 1], [0.62, 1], [0.8, 0.55], [1, 0]]));
  cell('spark', 128, 24, (w, h) => { c.translate(w / 2, h / 2); c.scale(1, h / w); glow(0, 0, w / 2, [[0, 1], [0.3, 0.8], [1, 0]]); });
  cell('shard', 40, 40, () => {
    c.fillStyle = '#fff'; c.beginPath(); c.moveTo(20, 2); c.lineTo(37, 28); c.lineTo(24, 38); c.lineTo(5, 27); c.closePath(); c.fill();
    c.fillStyle = 'rgba(0,0,0,.22)'; c.beginPath(); c.moveTo(20, 2); c.lineTo(24, 38); c.lineTo(5, 27); c.closePath(); c.fill();
  });
  cell('leaf', 40, 24, () => {
    c.fillStyle = '#fff'; c.beginPath(); c.moveTo(2, 12); c.quadraticCurveTo(20, -6, 38, 12); c.quadraticCurveTo(20, 30, 2, 12); c.fill();
    c.strokeStyle = 'rgba(0,0,0,.25)'; c.lineWidth = 2; c.beginPath(); c.moveTo(4, 12); c.lineTo(36, 12); c.stroke();
  });
  cell('drop', 28, 40, () => {
    c.fillStyle = '#fff'; c.beginPath(); c.moveTo(14, 2); c.quadraticCurveTo(27, 22, 24, 30); c.arc(14, 28, 10, 0.2, Math.PI - 0.2); c.quadraticCurveTo(1, 22, 14, 2); c.fill();
  });
  cell('ring', 192, 192, (w) => { c.strokeStyle = '#fff'; c.shadowColor = '#fff'; c.shadowBlur = 8; c.lineWidth = 6; c.beginPath(); c.arc(w / 2, w / 2, w / 2 - 12, 0, TAU); c.stroke(); });
  cell('wave', 192, 192, (w) => glow(w / 2, w / 2, w / 2, [[0, 0], [0.5, 0], [0.8, 0.9], [0.9, 0.55], [1, 0]]));
  cell('hex', 160, 160, (w) => {
    const hex = (r: number): void => { c.beginPath(); for (let i = 0; i < 6; i++) { const a = (i / 6) * TAU + Math.PI / 6; c[i ? 'lineTo' : 'moveTo'](w / 2 + Math.cos(a) * r, w / 2 + Math.sin(a) * r); } c.closePath(); };
    hex(72); c.fillStyle = 'rgba(255,255,255,.16)'; c.fill();
    c.strokeStyle = '#fff'; c.shadowColor = '#fff'; c.shadowBlur = 6; c.lineWidth = 5; c.stroke();
    c.shadowBlur = 0; c.lineWidth = 2; c.strokeStyle = 'rgba(255,255,255,.45)'; hex(48); c.stroke();
    for (let i = 0; i < 6; i++) { const a = (i / 6) * TAU + Math.PI / 6; c.beginPath(); c.moveTo(w / 2 + Math.cos(a) * 48, w / 2 + Math.sin(a) * 48); c.lineTo(w / 2 + Math.cos(a) * 72, w / 2 + Math.sin(a) * 72); c.stroke(); }
  });
  cell('arrow', 40, 44, () => {
    const chev = (yy: number): void => { c.beginPath(); c.moveTo(7, yy + 14); c.lineTo(20, yy); c.lineTo(33, yy + 14); c.stroke(); };
    c.lineCap = 'round'; c.lineJoin = 'round';
    c.strokeStyle = 'rgba(42,26,10,.85)'; c.lineWidth = 11; chev(8); chev(23);
    c.strokeStyle = '#fff'; c.lineWidth = 6; chev(8); chev(23);
  });
  cell('cres', 192, 192, (w) => {
    const m = w / 2, R = w * 0.47, a = 1.15, d = w * 0.31;
    const ex = m + R * Math.cos(a), ey = R * Math.sin(a), cx2 = m - d;
    const r2 = Math.hypot(ex - cx2, ey), a2 = Math.atan2(ey, ex - cx2);
    c.fillStyle = '#fff'; c.shadowColor = '#fff'; c.shadowBlur = 6;
    c.beginPath(); c.arc(m, m, R, -a, a); c.arc(cx2, m, r2, a2, -a2, true); c.closePath(); c.fill();
  });
  cell('star', 64, 64, (w) => {
    glow(w / 2, w / 2, w / 2, [[0, 0.7], [0.4, 0.2], [1, 0]]);
    c.fillStyle = '#fff'; c.beginPath();
    for (let i = 0; i < 8; i++) { const a = (i / 8) * TAU - Math.PI / 2, r = i % 2 ? 6 : 30; c[i ? 'lineTo' : 'moveTo'](w / 2 + Math.cos(a) * r, w / 2 + Math.sin(a) * r); }
    c.closePath(); c.fill();
  });
  cell('smoke', 128, 128, () => { for (const [px, py, r] of [[50, 60, 44], [80, 52, 40], [66, 82, 42], [40, 84, 30], [92, 84, 30]]) glow(px, py, r, [[0, 0.5], [0.6, 0.28], [1, 0]]); });
  cell('conf', 16, 10, (w, h) => { c.fillStyle = '#fff'; c.fillRect(0, 0, w, h); });
  cell('plus', 40, 40, () => {
    c.lineCap = 'round';
    c.strokeStyle = 'rgba(42,26,10,.8)'; c.lineWidth = 15; c.beginPath(); c.moveTo(20, 8); c.lineTo(20, 32); c.moveTo(8, 20); c.lineTo(32, 20); c.stroke();
    c.strokeStyle = '#fff'; c.lineWidth = 9; c.beginPath(); c.moveTo(20, 8); c.lineTo(20, 32); c.moveTo(8, 20); c.lineTo(32, 20); c.stroke();
  });
  t.refresh();
}

interface Pulse {
  im: Phaser.GameObjects.Image; on: boolean; t: number; dur: number; mode: number;
  x0: number; y0: number; x1: number; y1: number; s0: number; s1: number; ry: number; r0: number; r1: number; a: number;
}
export interface PulseOpt { ry?: number; rot?: number; rot1?: number; x1?: number; y1?: number; delay?: number; a?: number; depth?: number; ox?: number; oy?: number }
interface Timer { t: number; dur: number; step: ((k: number) => void) | null; done: (() => void) | null }
interface Bolt { on: boolean; pts: Float32Array; n: number; t: number; ttl: number; color: number; w: number; x0: number; y0: number; x1: number; y1: number; re: boolean }
interface Crack { on: boolean; pts: Float32Array; n: number; t: number; ttl: number; color: number; w: number }
interface Num { tx: Phaser.GameObjects.Text; on: boolean; t: number; dur: number; x: number; y: number; rise: number; s: number; w: number; h: number; big: boolean }

const NP = 240, NPULSE = 80, NBOLT = 10, NCRACK = 6, NNUM = 14, SEG = 10;

export class FxCore {
  // 알갱이 (나란한 배열 — 프레임마다 만드는 객체가 없다)
  private pim: (Phaser.GameObjects.Image | null)[] = new Array(NP).fill(null);
  private pon = new Uint8Array(NP);
  private px = new Float32Array(NP); private py = new Float32Array(NP);
  private pvx = new Float32Array(NP); private pvy = new Float32Array(NP);
  private pg = new Float32Array(NP); private pdr = new Float32Array(NP);
  private pt = new Float32Array(NP); private pttl = new Float32Array(NP);
  private ps0 = new Float32Array(NP); private ps1 = new Float32Array(NP); private pry = new Float32Array(NP);
  private pvr = new Float32Array(NP); private pa = new Float32Array(NP); private pfl = new Uint8Array(NP); private pro = new Float32Array(NP);
  private hi = 0; private scan = 0;
  live = 0;
  private pulses: Pulse[] = [];
  private timers: Timer[] = [];
  private bolts: Bolt[] = [];
  private cracks: Crack[] = [];
  private nums: Num[] = [];
  private gAdd: Phaser.GameObjects.Graphics;
  private gLow: Phaser.GameObjects.Graphics;
  private dimR: Phaser.GameObjects.Rectangle;
  private tintR: Phaser.GameObjects.Rectangle;
  private flashR: Phaser.GameObjects.Rectangle;
  private edgeIm: Phaser.GameObjects.Image | null = null;
  private edgeA = 0;
  /** 집중선 (필살기): 화면 밖에서 한 점으로 모이는 쐐기들. 각도 · 굵기 · 안쪽 끝을 60ms 마다 다시 뽑아 떨리게 한다 */
  private gLine: Phaser.GameObjects.Graphics;
  private lineT = 0; private lineDur = 0; private lineX = 0; private lineY = 0; private lineC = 0xffffff; private lineRe = 0;
  private lineS = new Float32Array(NLINE * 3);
  /** 때린 방향으로 화면이 밀렸다 돌아온다 (px) */
  private kickX = 0; private kickY = 0;
  private dim = 0; private dimTo = 0; private tintA = 0; private tintTo = 0; private flashA = 0;
  private punchV = 0; private zoomNow = 1;
  private stopT = 0; private slowT = 0; private slowK = 1;
  private ema = 16;
  /** 배속 (1 · 2 · 3) */
  speed = 1;
  /** 밝은 배경 (탑): 더하는 빛이 묻히므로 색을 진하게 깐다 */
  bright = false;
  /** 느린 기기: 알갱이를 줄인다 */
  q = 1;
  private numF: number;

  constructor(readonly scene: Phaser.Scene, private font: string, readonly dpr: number) {
    build(scene);
    this.gLow = scene.add.graphics().setDepth(D_UNDER);
    this.gAdd = scene.add.graphics().setDepth(D_OVER + 2).setBlendMode(Phaser.BlendModes.ADD);
    this.dimR = scene.add.rectangle(0, 0, 4096, 4096, 0x0a0612, 1).setOrigin(0).setDepth(5.5).setVisible(false);
    this.tintR = scene.add.rectangle(0, 0, 4096, 4096, 0xffffff, 1).setOrigin(0).setDepth(5.6).setVisible(false);
    this.flashR = scene.add.rectangle(0, 0, 4096, 4096, 0xffffff, 1).setOrigin(0).setDepth(D_FLASH).setVisible(false);
    // 화면이 밀릴 때 (kick) 가장자리가 드러나지 않게: 화면을 덮는 막들은 카메라를 따라간다
    for (const r of [this.dimR, this.tintR, this.flashR]) r.setPosition(-512, -512).setScrollFactor(0);
    if (scene.textures.exists(EDGE)) this.edgeIm = scene.add.image(0, 0, EDGE).setOrigin(0.5).setScrollFactor(0).setDepth(D_FLASH - 1).setVisible(false);
    this.gLine = scene.add.graphics().setDepth(D_OVER + 3).setScrollFactor(0).setVisible(false);
    this.numF = Math.round(34 * dpr);
    for (let i = 0; i < NPULSE; i++) this.pulses.push({ im: scene.add.image(0, 0, TEX, 'dot').setVisible(false).setActive(false), on: false, t: 0, dur: 1, mode: 0, x0: 0, y0: 0, x1: 0, y1: 0, s0: 1, s1: 1, ry: 1, r0: 0, r1: 0, a: 1 });
    for (let i = 0; i < NBOLT; i++) this.bolts.push({ on: false, pts: new Float32Array((SEG + 1) * 2), n: 0, t: 0, ttl: 1, color: 0, w: 1, x0: 0, y0: 0, x1: 0, y1: 0, re: false });
    for (let i = 0; i < NCRACK; i++) this.cracks.push({ on: false, pts: new Float32Array(40), n: 0, t: 0, ttl: 1, color: 0, w: 1 });
    scene.events.once(Phaser.Scenes.Events.DESTROY, () => { for (const k of [TEX, EDGE]) if (scene.textures.exists(k)) scene.textures.remove(k); });
  }
  get W(): number { return this.scene.scale.width; }
  get H(): number { return this.scene.scale.height; }
  /** 움직임 줄이기 */
  get soft(): boolean { return calm(); }
  /** ×3 이거나 느린 기기: 무거운 연출을 줄인다 */
  get lite(): boolean { return this.speed >= 3 || this.q < 1; }
  /** 알갱이 수 (배속 · 기기에 맞춰 줄인다) */
  n(count: number): number { return this.soft ? 0 : Math.max(1, Math.round(count * this.q * (this.speed >= 3 ? 0.5 : this.speed === 2 ? 0.8 : 1))); }
  /** 한 프레임에 섞어 쓸 색 */
  mix(a: number, b: number, k: number): number {
    const r = ((a >> 16) & 255) + ((((b >> 16) & 255) - ((a >> 16) & 255)) * k), g = ((a >> 8) & 255) + ((((b >> 8) & 255) - ((a >> 8) & 255)) * k), bl = (a & 255) + (((b & 255) - (a & 255)) * k);
    return (Math.round(r) << 16) | (Math.round(g) << 8) | Math.round(bl);
  }

  // ----- 알갱이 -----
  /** 알갱이 하나. 속도는 px/초, ttl 은 초 (×1 기준), 크기는 px */
  p(f: Frame, x: number, y: number, vx: number, vy: number, ttl: number, s0: number, s1: number, color: number, flags = ADD, g = 0, drag = 0, ry = 1, alpha = 1): void {
    if (this.soft || this.live >= NP) return;
    let i = this.scan;
    for (let k = 0; k < NP; k++, i = (i + 1) % NP) if (!this.pon[i]) break;
    if (this.pon[i]) return;
    this.scan = (i + 1) % NP;
    let im = this.pim[i];
    if (!im) { im = this.scene.add.image(0, 0, TEX, f); this.pim[i] = im; } else im.setFrame(f);
    const w = FW[f] || 32;
    let add = (flags & ADD) !== 0;
    // 밝은 배경에서는 더하는 빛의 절반을 진한 색으로 바꿔 깐다 (크림색 위에서 사라지지 않게)
    if (add && this.bright && (i & 1)) { add = false; color = this.mix(color, 0x402000, 0.25); }
    im.setBlendMode(add ? Phaser.BlendModes.ADD : Phaser.BlendModes.NORMAL).setTint(color).setDepth(flags & UNDER ? D_UNDER + 1 : D_OVER).setVisible(true).setActive(true);
    this.pro[i] = f === 'drop' ? Math.PI / 2 : 0;
    im.rotation = flags & ALIGN ? Math.atan2(vy, vx) + this.pro[i] : flags & SPIN ? Math.random() * TAU : 0;
    this.pon[i] = 1; this.px[i] = x; this.py[i] = y; this.pvx[i] = vx; this.pvy[i] = vy; this.pg[i] = g; this.pdr[i] = drag;
    this.pt[i] = 0; this.pttl[i] = Math.max(0.05, ttl); this.ps0[i] = s0 / w; this.ps1[i] = s1 / w; this.pry[i] = ry;
    this.pvr[i] = flags & SPIN ? (Math.random() - 0.5) * 9 : 0; this.pa[i] = alpha; this.pfl[i] = flags;
    im.x = x; im.y = y; im.alpha = flags & INOUT ? 0 : alpha; im.scaleX = this.ps0[i]; im.scaleY = this.ps0[i] * ry;
    if (i >= this.hi) this.hi = i + 1;
    this.live++;
  }
  /** 한 점에서 퍼지는 알갱이 n 개 (a0 … a1 방향, 빠르기 v0 … v1) */
  burst(f: Frame, x: number, y: number, n: number, v0: number, v1: number, ttl: number, s0: number, s1: number, c1: number, c2: number, flags = ADD, g = 0, drag = 0, a0 = 0, a1 = TAU, ry = 1): void {
    n = this.n(n);
    for (let i = 0; i < n; i++) {
      const a = a0 + Math.random() * (a1 - a0), v = v0 + Math.random() * (v1 - v0), k = 0.7 + Math.random() * 0.6;
      this.p(f, x, y, Math.cos(a) * v, Math.sin(a) * v, ttl * k, s0 * k, s1 * k, Math.random() < 0.5 ? c1 : c2, flags, g, drag, ry);
    }
  }
  /** 네모 안 여기저기에서 피어오르는 알갱이 */
  rise(f: Frame, x: number, y: number, w: number, h: number, n: number, vy0: number, vy1: number, ttl: number, s0: number, s1: number, c1: number, c2: number, flags = ADD | INOUT, g = 0, sway = 0): void {
    n = this.n(n);
    for (let i = 0; i < n; i++) {
      const k = 0.7 + Math.random() * 0.6;
      this.p(f, x + (Math.random() - 0.5) * w, y - Math.random() * h, (Math.random() - 0.5) * sway, -(vy0 + Math.random() * (vy1 - vy0)), ttl * k, s0 * k, s1 * k, Math.random() < 0.5 ? c1 : c2, flags, g, 0.6);
    }
  }

  // ----- 한 번 반짝이는 그림 -----
  /** 그림 하나가 커지며 (s0 → s1 px) 사라진다. key 는 TEX 의 프레임 이름이거나 'fx:…' (원작 이펙트 그림) */
  pulse(key: string, x: number, y: number, dur: number, s0: number, s1: number, color: number | null, flags = ADD, o?: PulseOpt): void {
    if (this.soft && !(flags & HOLD)) { if (o?.delay) return; s0 = s1 = Math.min(s0, s1) * 0.8; dur = Math.max(dur, 260); o = { a: 0.6 * (o?.a ?? 1), ry: o?.ry, rot: o?.rot }; }
    let u: Pulse | null = null;
    for (const q of this.pulses) if (!q.on) { u = q; break; }
    if (!u) return;
    const ext = key.startsWith('fx:');
    if (ext) { if (!this.scene.textures.exists(key)) return; u.im.setTexture(key); } else u.im.setTexture(TEX, key);
    const w = ext ? Math.max(u.im.width, u.im.height) : FW[key] || 32;
    let add = (flags & ADD) !== 0;
    if (add && this.bright && !ext && color !== null && (flags & HOLD) === 0 && Math.random() < 0.5) { add = false; }
    u.im.setBlendMode(add ? Phaser.BlendModes.ADD : Phaser.BlendModes.NORMAL).setDepth(o?.depth ?? (flags & UNDER ? D_UNDER + 1 : D_OVER + 1)).setOrigin(o?.ox ?? 0.5, o?.oy ?? 0.5);
    if (color === null) u.im.clearTint(); else u.im.setTint(color);
    u.on = true; u.t = -(o?.delay ?? 0); u.dur = Math.max(30, dur); u.mode = flags;
    u.x0 = x; u.y0 = y; u.x1 = o?.x1 ?? x; u.y1 = o?.y1 ?? y; u.s0 = s0 / w; u.s1 = s1 / w; u.ry = o?.ry ?? 1;
    u.r0 = o?.rot ?? 0; u.r1 = o?.rot1 ?? u.r0; u.a = o?.a ?? 1;
    u.im.setVisible(u.t >= 0).setActive(true);
    this.drawPulse(u);
  }
  private drawPulse(u: Pulse): void {
    const k = Math.max(0, Math.min(1, u.t / u.dur)), e = 1 - (1 - k) * (1 - k);
    const im = u.im;
    im.x = u.x0 + (u.x1 - u.x0) * e; im.y = u.y0 + (u.y1 - u.y0) * e;
    const s = u.s0 + (u.s1 - u.s0) * e;
    im.scaleX = s; im.scaleY = s * u.ry; im.rotation = u.r0 + (u.r1 - u.r0) * e;
    im.alpha = u.a * (u.mode & INOUT ? Math.sin(k * Math.PI) : k < 0.12 ? k / 0.12 : (1 - (k - 0.12) / 0.88) ** 1.4);
  }
  after(ms: number, done: () => void): void { this.timers.push({ t: 0, dur: Math.max(1, ms), step: null, done }); }
  tick(ms: number, step: (k: number) => void, done: (() => void) | null = null): void { this.timers.push({ t: 0, dur: Math.max(1, ms), step, done }); }

  // ----- 번개 · 땅 금 -----
  private zig(b: Bolt): void {
    const dx = b.x1 - b.x0, dy = b.y1 - b.y0, len = Math.hypot(dx, dy) || 1, nx = -dy / len, ny = dx / len;
    b.n = SEG + 1;
    for (let i = 0; i <= SEG; i++) {
      const k = i / SEG, j = i === 0 || i === SEG ? 0 : (Math.random() - 0.5) * len * 0.16;
      b.pts[i * 2] = b.x0 + dx * k + nx * j; b.pts[i * 2 + 1] = b.y0 + dy * k + ny * j;
    }
  }
  bolt(x0: number, y0: number, x1: number, y1: number, color: number, w: number, ms = 220): void {
    if (this.soft) return;
    for (const b of this.bolts) if (!b.on) {
      b.on = true; b.t = 0; b.ttl = ms; b.color = color; b.w = w; b.x0 = x0; b.y0 = y0; b.x1 = x1; b.y1 = y1; b.re = false;
      this.zig(b);
      return;
    }
  }
  /** 땅에 퍼지는 금 (유닛 아래) */
  crack(x: number, y: number, r: number, color: number, ms = 700, arms = 5): void {
    if (this.soft) return;
    for (const c of this.cracks) if (!c.on) {
      c.on = true; c.t = 0; c.ttl = ms; c.color = color; c.w = Math.max(2, r * 0.035);
      arms = Math.min(arms, 6); c.n = arms;
      for (let i = 0; i < arms; i++) {
        const a = (i / arms) * TAU + Math.random() * 0.7, l = r * (0.55 + Math.random() * 0.45), o = i * 6;
        // 한 갈래 = 세 점 (가운데 → 꺾임 → 끝), 세로는 눌러 땅에 붙인다
        c.pts[o] = x; c.pts[o + 1] = y;
        c.pts[o + 2] = x + Math.cos(a + 0.35) * l * 0.5; c.pts[o + 3] = y + Math.sin(a + 0.35) * l * 0.5 * 0.32;
        c.pts[o + 4] = x + Math.cos(a) * l; c.pts[o + 5] = y + Math.sin(a) * l * 0.32;
      }
      return;
    }
  }

  // ----- 피해 숫자 -----
  /** 숫자가 튀어나와 (살짝 넘쳤다 돌아오며) 떠오른다. 같은 자리에 겹치면 위로 쌓는다 */
  num(x: number, y: number, text: string, color: string, size: number, big = false, glow = 0, dur = 0): void {
    size = Math.min(size, this.W * 0.1);
    let u: Num | null = null, old: Num | null = null;
    for (const q of this.nums) { if (!q.on) { u = q; break; } if (!old || q.t / q.dur > old.t / old.dur) old = q; }
    if (!u && this.nums.length < NNUM) {
      const tx = this.scene.add.text(0, 0, '', { fontFamily: this.font, fontStyle: 'bold', fontSize: this.numF + 'px', color: '#ffffff', stroke: '#2a1a0a', strokeThickness: Math.round(this.numF / 5.5) }).setOrigin(0.5, 0.5).setDepth(D_NUM);
      u = { tx, on: false, t: 0, dur: 1, x: 0, y: 0, rise: 0, s: 1, w: 0, h: 0, big: false };
      this.nums.push(u);
    }
    u ??= old;
    if (!u) return;
    const tx = u.tx;
    tx.style.color = color;
    (tx as unknown as { _text: string })._text = text;
    tx.style.update(false);
    u.s = size / this.numF;
    u.w = tx.width * u.s; u.h = size * 1.02;
    // 화면 안에 두고, 아직 떠 있는 숫자와 겹치면 위로 올린다
    x = Math.max(u.w / 2 + 4, Math.min(this.W - u.w / 2 - 4, x + (Math.random() - 0.5) * size * 0.5));
    y -= size * 0.5;
    for (let pass = 0; pass < 6; pass++) {
      let hit = false;
      for (const q of this.nums) if (q !== u && q.on && q.t < q.dur * 0.75 && Math.abs(q.x - x) < (q.w + u.w) * 0.5 && Math.abs(q.y - q.rise * this.up(q) - y) < (q.h + u.h) * 0.5) { y = q.y - q.rise * this.up(q) - (q.h + u.h) * 0.5 - 1; hit = true; }
      if (!hit) break;
    }
    y = Math.max(u.h * 0.6, y);
    u.on = true; u.t = 0; u.dur = dur || (big ? 900 : 760); u.x = x; u.y = y; u.rise = size * (big ? 1.1 : 1.4); u.big = big;
    // 치명타 숫자: 뒤에서 터지는 별 모양 섬광과 가로 빛줄기 (숫자가 자리 잡은 곳에)
    if (glow && !this.soft) {
      this.pulse('star', x, y, 460, size * 1.8, size * 3.4, glow, ADD, { rot: -0.3, rot1: 0.4, a: 0.9, depth: D_NUM - 1 });
      this.pulse('spark', x, y, 380, size * 2.4, size * 5.2, 0xfff0b0, ADD, { a: 0.85, depth: D_NUM - 1 });
    }
    tx.setVisible(true).setActive(true).setPosition(x, y).setAlpha(1).setScale(this.soft ? u.s : u.s * 0.4).setAngle(0);
  }
  private up(q: Num): number { const k = q.t / q.dur; return k < 0.42 ? 0 : ((k - 0.42) / 0.58) ** 2; }

  // ----- 화면 -----
  /** 장면을 어둡게 (0 … 1), 원소 색으로 물들인다. 유닛 · 체력 막대는 그 위에 그대로 밝다 */
  shade(dim: number, color = 0, tint = 0): void {
    if (this.soft) return;
    this.dimTo = dim; this.tintTo = tint;
    if (tint > 0) this.tintR.setFillStyle(color, 1);
  }
  flash(color: number, alpha: number): void {
    if (this.soft || alpha <= this.flashA) return;
    this.flashR.setFillStyle(color, 1);
    this.flashA = Math.min(0.6, alpha);
  }
  shake(power: number, ms = 140): void { if (!this.soft && power > 0) this.scene.cameras.main.shake(ms / this.speed, Math.min(0.016, power)); }
  /** 화면을 잠깐 당긴다 */
  punch(v: number): void { if (!this.soft && !this.lite) this.punchV = Math.max(this.punchV, Math.min(0.09, v)); }
  /** 멈칫 (×1 기준 ms — 배속만큼 줄어든다): 유닛의 몸짓이 그동안 멈춘다. 값이 싸서 느린 기기에서도 한다 (×3 에서만 뺀다) */
  freeze(ms: number): void { if (!this.soft && this.speed < 3) this.stopT = Math.max(this.stopT, ms / this.speed); }
  /** 화면 가장자리가 색으로 번쩍인다 (큰 타격 · 치명타 · 우리 편이 크게 맞았을 때) */
  edge(color: number, alpha: number): void {
    if (this.soft || !this.edgeIm || alpha <= this.edgeA) return;
    this.edgeIm.setTint(color);
    this.edgeA = Math.min(0.85, alpha);
  }
  /** 집중선: (x, y) 로 모이는 쐐기들이 ms 동안 떨린다 (필살기). 가는 세모 26개라 느린 기기에서도 그린다 (×3 에서만 뺀다) */
  lines(x: number, y: number, color: number, ms: number): void {
    if (this.soft || this.speed >= 3) return;
    this.lineX = x; this.lineY = y; this.lineC = color; this.lineT = 0; this.lineDur = ms; this.lineRe = 1e9;
  }
  /** 때린 방향으로 화면이 px 만큼 밀렸다가 돌아온다 */
  kick(dx: number, dy = 0): void {
    if (this.soft || this.speed >= 3) return;
    const m = this.W * 0.03;
    if (Math.abs(dx) > Math.abs(this.kickX)) this.kickX = Math.max(-m, Math.min(m, dx));
    if (Math.abs(dy) > Math.abs(this.kickY)) this.kickY = Math.max(-m, Math.min(m, dy));
  }
  /** 느리게 (ms, 실제 시간) */
  slow(ms: number, k = 0.3): void { if (!this.soft && !this.lite) { this.slowT = ms; this.slowK = k; } }

  /** 프레임마다. 돌려주는 값 = 유닛 몸짓에 곱할 시간 배율 (멈칫 0 · 느리게 0.3 · 보통 1) */
  step(ms: number): number {
    ms = Math.min(50, ms);
    this.ema += (ms - this.ema) * 0.05;
    // Canvas 로 그릴 때 (WebGL 없음) 는 색 입히기도 안 되고 느리다: 늘 가볍게
    if (this.scene.game.renderer.type === Phaser.CANVAS) this.q = 0.55;
    else if (this.q === 1 && this.ema > 24) this.q = 0.55; else if (this.q < 1 && this.ema < 17.5) this.q = 1;
    let ts = 1;
    if (this.stopT > 0) { this.stopT -= ms; ts = 0; } else if (this.slowT > 0) { this.slowT -= ms; ts = this.slowK; }
    const bms = ms * this.speed * (ts === 0 ? 1 : ts), dt = (ms / 1000) * Math.sqrt(this.speed) * (ts === 0 ? 1 : ts);
    // 알갱이
    if (this.live > 0) {
      let top = 0;
      for (let i = 0; i < this.hi; i++) {
        if (!this.pon[i]) continue;
        const im = this.pim[i]!;
        const t = (this.pt[i] += dt), ttl = this.pttl[i];
        if (t >= ttl) { this.pon[i] = 0; this.live--; im.setVisible(false).setActive(false); continue; }
        top = i + 1;
        const k = t / ttl, fl = this.pfl[i], dr = 1 - Math.min(1, this.pdr[i] * dt);
        this.pvx[i] *= dr; this.pvy[i] = this.pvy[i] * dr + this.pg[i] * dt;
        im.x = (this.px[i] += this.pvx[i] * dt); im.y = (this.py[i] += this.pvy[i] * dt);
        const s = this.ps0[i] + (this.ps1[i] - this.ps0[i]) * k;
        im.scaleX = s; im.scaleY = s * this.pry[i];
        im.alpha = this.pa[i] * (fl & INOUT ? Math.sin(k * Math.PI) : 1 - k * k);
        if (fl & ALIGN) im.rotation = Math.atan2(this.pvy[i], this.pvx[i]) + this.pro[i]; else if (fl & SPIN) im.rotation += this.pvr[i] * dt;
      }
      this.hi = top;
    }
    for (const u of this.pulses) {
      if (!u.on) continue;
      const was = u.t;
      u.t += bms;
      if (u.t >= u.dur) { u.on = false; u.im.setVisible(false).setActive(false); continue; }
      if (u.t < 0) continue;
      if (was < 0) u.im.setVisible(true);
      this.drawPulse(u);
    }
    for (let i = this.timers.length - 1; i >= 0; i--) {
      const m = this.timers[i];
      m.t += bms;
      const k = Math.min(1, m.t / m.dur);
      m.step?.(k);
      if (k >= 1) { this.timers.splice(i, 1); m.done?.(); }
    }
    // 번개 · 금
    let any = false;
    this.gAdd.clear();
    for (const b of this.bolts) {
      if (!b.on) continue;
      b.t += bms;
      if (b.t >= b.ttl) { b.on = false; continue; }
      if (!b.re && b.t > b.ttl * 0.4) { b.re = true; this.zig(b); }
      any = true;
      const a = 1 - (b.t / b.ttl) ** 2;
      this.path(this.gAdd, b.pts, 0, b.n, b.w * 3.2, b.color, a * 0.45);
      this.path(this.gAdd, b.pts, 0, b.n, b.w, 0xffffff, a);
    }
    this.gAdd.setVisible(any);
    any = false;
    this.gLow.clear();
    for (const c of this.cracks) {
      if (!c.on) continue;
      c.t += bms;
      if (c.t >= c.ttl) { c.on = false; continue; }
      any = true;
      const k = c.t / c.ttl, grow = Math.min(1, k * 5), a = k < 0.6 ? 1 : 1 - (k - 0.6) / 0.4;
      for (let i = 0; i < c.n; i++) {
        this.arm(c, i, grow, c.w * 2.6, c.color, a * 0.5);
        this.arm(c, i, grow, c.w, 0x24140a, a * 0.9);
      }
    }
    this.gLow.setVisible(any);
    // 숫자
    for (const u of this.nums) {
      if (!u.on) continue;
      u.t += ms * Math.sqrt(this.speed);
      const k = u.t / u.dur;
      if (k >= 1) { u.on = false; u.tx.setVisible(false).setActive(false); continue; }
      if (this.soft) { u.tx.alpha = k < 0.7 ? 1 : 1 - (k - 0.7) / 0.3; continue; }
      // 0 … 0.2: 0.4 → 1.28 → 1 (넘쳤다 돌아온다), 그 뒤 잠깐 머물다 떠오르며 사라진다
      const pk = Math.min(1, k / 0.2);
      const sc = pk < 0.55 ? 0.4 + (u.big ? 1.1 : 0.88) * (pk / 0.55) : (u.big ? 1.5 : 1.28) - (u.big ? 0.5 : 0.28) * ((pk - 0.55) / 0.45);
      u.tx.setScale(u.s * sc);
      u.tx.y = u.y - u.rise * this.up(u);
      u.tx.alpha = k < 0.6 ? 1 : 1 - ((k - 0.6) / 0.4) ** 1.5;
      if (u.big && pk < 1) u.tx.angle = (1 - pk) * (u.x > this.W / 2 ? 7 : -7);
    }
    // 화면
    const f = Math.min(1, ms / 90);
    this.dim += (this.dimTo - this.dim) * f; this.tintA += (this.tintTo - this.tintA) * f;
    this.dimR.setVisible(this.dim > 0.01); if (this.dimR.visible) this.dimR.alpha = this.dim;
    this.tintR.setVisible(this.tintA > 0.01); if (this.tintR.visible) this.tintR.alpha = this.tintA;
    if (this.flashA > 0) { this.flashA -= (ms / 1000) * 2.6 * this.speed + this.flashA * f * 0.5; this.flashR.setVisible(this.flashA > 0.01); this.flashR.alpha = Math.max(0, this.flashA); }
    if (this.edgeIm) {
      if (this.edgeA > 0) {
        this.edgeA -= (ms / 1000) * 1.9 * this.speed + this.edgeA * f * 0.35;
        this.edgeIm.setVisible(this.edgeA > 0.01);
        if (this.edgeIm.visible) { this.edgeIm.setPosition(this.W / 2, this.H / 2).setDisplaySize(this.W * 1.12, this.H * 1.12); this.edgeIm.alpha = Math.max(0, this.edgeA); }
      } else if (this.edgeIm.visible) this.edgeIm.setVisible(false);
    }
    if (this.lineDur > 0) {
      this.lineT += bms; this.lineRe += ms;
      const k = this.lineT / this.lineDur, g = this.gLine;
      if (k >= 1) { this.lineDur = 0; g.clear().setVisible(false); }
      else {
        if (this.lineRe > 60) { this.lineRe = 0; for (let i = 0; i < NLINE; i++) { this.lineS[i * 3] = ((i + Math.random()) / NLINE) * TAU; this.lineS[i * 3 + 1] = 0.006 + Math.random() * 0.016; this.lineS[i * 3 + 2] = 0.3 + Math.random() * 0.22; } }
        const far = Math.hypot(this.W, this.H), min = Math.min(this.W, this.H), a = (k < 0.15 ? k / 0.15 : 1 - ((k - 0.15) / 0.85) ** 2) * 0.55;
        g.clear().setVisible(true).fillStyle(this.lineC, a);
        for (let i = 0; i < NLINE; i++) {
          const an = this.lineS[i * 3], w = this.lineS[i * 3 + 1], r = this.lineS[i * 3 + 2] * min;
          g.fillTriangle(this.lineX + Math.cos(an) * r, this.lineY + Math.sin(an) * r, this.lineX + Math.cos(an - w) * far, this.lineY + Math.sin(an - w) * far, this.lineX + Math.cos(an + w) * far, this.lineY + Math.sin(an + w) * far);
        }
      }
    }
    if (this.kickX !== 0 || this.kickY !== 0) {
      const d = Math.min(1, (ms / 70) * Math.max(1, this.speed * 0.7));
      this.kickX -= this.kickX * d; this.kickY -= this.kickY * d;
      if (Math.abs(this.kickX) < 0.3 && Math.abs(this.kickY) < 0.3) this.kickX = this.kickY = 0;
      this.scene.cameras.main.setScroll(-this.kickX, -this.kickY);
    }
    if (this.punchV > 0 || this.zoomNow !== 1) {
      this.punchV = Math.max(0, this.punchV - (ms / 1000) * 0.45 * this.speed - this.punchV * f * 0.6);
      const z = 1 + this.punchV;
      if (z !== this.zoomNow) { this.zoomNow = z; this.scene.cameras.main.setZoom(z); }
    }
    return ts;
  }
  private path(g: Phaser.GameObjects.Graphics, pts: Float32Array, from: number, n: number, w: number, color: number, a: number): void {
    g.lineStyle(w, color, a).beginPath().moveTo(pts[from], pts[from + 1]);
    for (let i = 1; i < n; i++) g.lineTo(pts[from + i * 2], pts[from + i * 2 + 1]);
    g.strokePath();
  }
  private arm(c: Crack, i: number, grow: number, w: number, color: number, a: number): void {
    const o = i * 6, p = c.pts, g = this.gLow;
    const mx = p[o + 2], my = p[o + 3], ex = mx + (p[o + 4] - mx) * Math.max(0, grow * 2 - 1), ey = my + (p[o + 5] - my) * Math.max(0, grow * 2 - 1);
    const k1 = Math.min(1, grow * 2);
    g.lineStyle(w, color, a).beginPath().moveTo(p[o], p[o + 1]).lineTo(p[o] + (mx - p[o]) * k1, p[o + 1] + (my - p[o + 1]) * k1);
    if (grow > 0.5) g.lineTo(ex, ey);
    g.strokePath();
  }

  /** 모두 치운다 (새 전투 · 나가기 · 건너뛰기) */
  clear(): void {
    for (let i = 0; i < NP; i++) if (this.pon[i]) { this.pon[i] = 0; this.pim[i]?.setVisible(false).setActive(false); }
    this.live = 0; this.hi = 0;
    for (const u of this.pulses) { u.on = false; u.im.setVisible(false).setActive(false); }
    for (const b of this.bolts) b.on = false;
    for (const c of this.cracks) c.on = false;
    for (const u of this.nums) { u.on = false; u.tx.setVisible(false).setActive(false); }
    this.timers.length = 0;
    this.gAdd.clear().setVisible(false); this.gLow.clear().setVisible(false);
    this.dim = this.dimTo = this.tintA = this.tintTo = this.flashA = this.punchV = 0;
    this.dimR.setVisible(false); this.tintR.setVisible(false); this.flashR.setVisible(false);
    this.stopT = this.slowT = 0;
    this.zoomNow = 1;
    this.edgeA = 0; this.edgeIm?.setVisible(false);
    this.lineDur = 0; this.gLine.clear().setVisible(false);
    this.kickX = this.kickY = 0;
    const cam = this.scene.cameras.main;
    cam.setZoom(1); cam.setScroll(0, 0); cam.resetFX();
  }
}
