/**
 * 코드로 그리는 효과 (PRD: 베기 궤적 · 타격 불꽃 · 숫자 · 주문 연출은 코드 그림). 화면 좌표(960×540)로 받는다.
 * 입자는 한 Graphics 에 모아 그린다 (가볍게). 숫자는 글자를 돌려 쓴다.
 */
import Phaser from 'phaser';

/** 그리지 않는 걸음에 쓰는 붓: 어떤 그리기 호출도 아무 일 않고 자기를 돌려준다 (붓 호출을 이어 쓰는 곳도 있어) */
const NOOP: any = new Proxy({}, { get: () => () => NOOP });

interface Part { x: number; y: number; vx: number; vy: number; g: number; life: number; max: number; size: number; color: number; kind: 0 | 1 | 2 | 3; rot?: number; delay?: number; /** 화면에 붙은 입자 (얼음 폭풍 눈) — scroll 로 밀지 않는다 */ scr?: boolean }
interface Ring { x: number; y: number; r0: number; r1: number; life: number; max: number; color: number; width: number; flat: number }
interface Bolt { x0: number; y0: number; x1: number; y1: number; life: number; max: number; color: number; delay: number }
interface Num { t: Phaser.GameObjects.Text; vy: number; life: number }
/** 번개 줄기 (꺾인 선, 깜빡임) · 빛 기둥 · 곧은 줄 (유성) */
interface Jag { pts: number[]; life: number; max: number; color: number; width: number; delay: number }
interface Beam { x: number; y0: number; y1: number; w: number; life: number; max: number; color: number; delay: number }
/** 타격 순간의 빛줄기 (맞은 자리를 가로지르는 짧은 선) */
interface Cut { x: number; y: number; a: number; len: number; life: number; max: number; color: number; width: number }
interface Dart { x0: number; y0: number; x1: number; y1: number; life: number; max: number; color: number; delay: number; boom: (() => void) | null; to: (() => { x: number; y: number } | null) | null }
interface Lob { x0: number; y0: number; x1: number; y1: number; life: number; max: number; delay: number; arc: number }
interface Streak { x0: number; y0: number; x1: number; y1: number; life: number; max: number; color: number; delay: number; width: number; boom: (() => void) | null }

/**
 * 꽉 찬 원: Phaser 의 fillCircle 은 크기와 상관없이 점 101개짜리 다각형 (입자 수백 개면 휴대폰에서 프레임이 떨어진다) —
 * 작은 점은 네모, 나머지는 크기에 맞춘 점 수의 타원으로.
 */
export function dot(g: Phaser.GameObjects.Graphics, x: number, y: number, r: number) {
  if (r <= 0) return;
  if (r <= 2.5) g.fillRect(x - r, y - r, r * 2, r * 2);
  else g.fillEllipse(x, y, r * 2, r * 2, r < 10 ? 8 : r < 40 ? 14 : 24);
}

export class Fx {
  private g: Phaser.GameObjects.Graphics;
  private add: Phaser.GameObjects.Graphics;
  private parts: Part[] = [];
  private rings: Ring[] = [];
  private bolts: Bolt[] = [];
  private nums: Num[] = [];
  private jags: Jag[] = [];
  private beams: Beam[] = [];
  private streaks: Streak[] = [];
  private darts: Dart[] = [];
  private lobs: Lob[] = [];
  private cuts: Cut[] = [];
  private pool: Phaser.GameObjects.Text[] = [];
  private flashRect: Phaser.GameObjects.Rectangle;
  private flashA = 0;
  private flashFade = 0.06;
  private flashN = 0;
  private acc = 0;
  private numDepth: number;

  constructor(private scene: Phaser.Scene, depth: number) {
    this.g = scene.add.graphics().setDepth(depth);
    this.add = scene.add.graphics().setDepth(depth + 1).setBlendMode(Phaser.BlendModes.ADD);
    // 화면보다 조금 크게: 카메라가 흔들릴 때 가장자리에 번쩍임 없는 띠가 보이지 않게
    this.flashRect = scene.add.rectangle(480, 270, 960 + 80, 540 + 80, 0xffffff, 1).setDepth(depth + 50).setAlpha(0);
    this.numDepth = depth + 2;
  }

  /** 타격 불꽃 */
  spark(x: number, y: number, color = 0xffe066, n = 10, speed = 5) {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2;
      const v = speed * (0.4 + Math.random());
      this.parts.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 1, g: 0.15, life: 18 + Math.random() * 10, max: 28, size: 3 + Math.random() * 3, color, kind: 1 });
    }
    this.ring(x, y, 6, 34, color, 12, 4, 1);
  }
  /** 타격 빛줄기: (x,y) 를 지나는 기운 선이 순식간에 뻗었다 사라진다. dir = 때린 방향, big = 넘어뜨리는 타격 (X 자 두 줄) */
  impact(x: number, y: number, dir: number, color = 0xffe066, big = false) {
    const a = (dir >= 0 ? -0.5 : Math.PI + 0.5) + (Math.random() - 0.5) * 0.5;
    this.cuts.push({ x, y, a, len: big ? 120 : 84, life: big ? 10 : 8, max: big ? 10 : 8, color, width: big ? 9 : 6 });
    if (big) this.cuts.push({ x, y, a: a + (dir >= 0 ? 1.15 : -1.15), len: 96, life: 10, max: 10, color, width: 7 });
  }
  /** 큰 입자 (주문 · 폭발) */
  burst(x: number, y: number, colors: number[], n = 30, speed = 7, size = 8, up = 0) {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2;
      const v = speed * (0.3 + Math.random());
      this.parts.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v * 0.7 - up, g: 0.08, life: 24 + Math.random() * 24, max: 48, size: size * (0.5 + Math.random()), color: colors[i % colors.length], kind: 2 });
    }
  }
  dust(x: number, y: number, n = 6) {
    for (let i = 0; i < n; i++) this.parts.push({ x: x + (Math.random() - 0.5) * 30, y, vx: (Math.random() - 0.5) * 3, vy: -Math.random() * 1.5, g: 0, life: 20, max: 20, size: 6 + Math.random() * 6, color: 0xe8dcc4, kind: 0 });
  }
  ring(x: number, y: number, r0: number, r1: number, color: number, life = 20, width = 5, flat = 0.4) {
    this.rings.push({ x, y, r0, r1, life, max: life, color, width, flat });
  }
  bolt(x0: number, y0: number, x1: number, y1: number, color: number, delay = 0, life = 22) {
    this.bolts.push({ x0, y0, x1, y1, life, max: life, color, delay });
  }
  number(x: number, y: number, text: string, color = '#ffffff', size = 26) {
    const t = this.pool.pop() ?? this.scene.add.text(0, 0, '', { fontFamily: 'Jua, sans-serif', fontSize: '26px', color: '#fff', stroke: '#2a1a10', strokeThickness: 5 }).setOrigin(0.5).setDepth(this.numDepth);
    t.setText(text).setColor(color).setFontSize(size).setPosition(x, y).setAlpha(1).setVisible(true);
    this.nums.push({ t, vy: -1.6, life: 46 });
  }
  flash(a = 0.8, color = 0xffffff) { this.flashRect.setFillStyle(color, 1); this.flashA = Math.max(this.flashA, a); this.flashFade = 0.06; this.flashN++; }

  /** 지금 있는 효과 수 (stretch 와 짝) */
  mark(): number[] { return [this.parts.length, this.rings.length, this.bolts.length, this.jags.length, this.beams.length, this.streaks.length, this.nums.length, this.flashN, this.darts.length, this.lobs.length]; }
  /**
   * mark() 뒤에 만든 효과를 k 배 천천히 (주문 연출 — 센 주문일수록 길게): 수명 · 기다림은 k 배, 입자 속도는 1/k (같은 거리를 천천히), 번쩍임도 k 배 천천히 사라짐
   */
  stretch(m: number[], k: number) {
    if (k === 1) return;
    const L = (v: number) => Math.round(v * k);
    for (const p of this.parts.slice(m[0])) { p.life = L(p.life); p.max = L(p.max); p.vx /= k; p.vy /= k; p.g /= k * k; if (p.delay) p.delay = L(p.delay); }
    for (const r of this.rings.slice(m[1])) { r.life = L(r.life); r.max = L(r.max); }
    for (const b of this.bolts.slice(m[2])) { b.life = L(b.life); b.max = L(b.max); b.delay = L(b.delay); }
    for (const j of this.jags.slice(m[3])) { j.life = L(j.life); j.max = L(j.max); j.delay = L(j.delay); }
    for (const b of this.beams.slice(m[4])) { b.life = L(b.life); b.max = L(b.max); b.delay = L(b.delay); }
    for (const o of this.streaks.slice(m[5])) { o.life = L(o.life); o.max = L(o.max); o.delay = L(o.delay); }
    for (const n of this.nums.slice(m[6])) { n.life = L(n.life); n.vy /= k; }
    for (const o of this.darts.slice(m[8])) { o.life = L(o.life); o.max = L(o.max); o.delay = L(o.delay); }
    for (const o of this.lobs.slice(m[9])) { o.life = L(o.life); o.max = L(o.max); o.delay = L(o.delay); }
    // 번쩍임은 mark 뒤에 새로 켠 것만 천천히 (다른 번쩍임 — 맞은 붉은빛 — 까지 느려지지 않게)
    if (this.flashN !== m[7]) this.flashFade = 0.06 / k;
  }

  /** 얼음 조각 · 깃털처럼 돌며 떨어지는 것 */
  shards(x: number, y: number, colors: number[], n = 12, speed = 4, size = 8, fall = 0.12, spread = 0, delayMax = 0) {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2;
      const v = speed * (0.3 + Math.random());
      this.parts.push({
        x: x + (Math.random() - 0.5) * spread, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v * 0.6 - speed * 0.3, g: fall, life: 40 + Math.random() * 30, max: 70,
        size: size * (0.5 + Math.random()), color: colors[i % colors.length], kind: 3, rot: Math.random() * 6, delay: Math.floor(Math.random() * delayMax),
      });
    }
  }
  /** 하늘에서 화면 전체로 내리는 눈 (얼음 폭풍): 위에서 고르게 시작해 바닥까지 내려오며 살짝 흔들림 */
  snow(n: number, colors: number[], delayMax = 0, w = 960, h = 540) {
    for (let i = 0; i < n; i++) {
      const vy = 3.2 + Math.random() * 2.4;
      this.parts.push({
        x: Math.random() * w, y: -20 - Math.random() * 60, vx: (Math.random() - 0.5) * 1.6, vy, g: 0, life: Math.ceil((h + 40) / vy), max: Math.ceil((h + 40) / vy),
        size: 4 + Math.random() * 7, color: colors[i % colors.length], kind: 3, rot: Math.random() * 6, delay: Math.floor(Math.random() * delayMax), scr: true,
      });
    }
  }
  /** 번개 줄기: (x0,y0) → (x1,y1) 꺾인 선 (깜빡이며 다시 꺾임) */
  lightning(x0: number, y0: number, x1: number, y1: number, color = 0xffe066, life = 18, width = 6, delay = 0) {
    this.jags.push({ pts: [x0, y0, x1, y1], life, max: life, color, width, delay });
  }
  /** 빛 기둥 (위에서 내려옴) */
  beam(x: number, y0: number, y1: number, w: number, color: number, life = 40, delay = 0) {
    this.beams.push({ x, y0, y1, w, life, max: life, color, delay });
  }
  /** 곧게 날아가는 것 (유성 · 빛 화살). 닿으면 boom */
  streak(x0: number, y0: number, x1: number, y1: number, color: number, delay = 0, life = 16, width = 10, boom: (() => void) | null = null) {
    this.streaks.push({ x0, y0, x1, y1, life, max: life, color, delay, width, boom });
  }

  /**
   * 빛 화살 (마법 화살): 화살촉 · 살대 · 깃이 있는 화살이 곧게 날아가 꽂힌다. 닿으면 boom.
   * to: 과녁을 따라간다 (요괴가 움직여도 그 몸에 꽂히게 — 날아가는 동안 판이 돈다, 규칙 14). null 이면 (x1, y1) 그대로
   */
  arrow(x0: number, y0: number, x1: number, y1: number, color: number, delay = 0, life = 14, boom: (() => void) | null = null, to: (() => { x: number; y: number } | null) | null = null) {
    this.darts.push({ x0, y0, x1, y1, life, max: life, color, delay, boom, to });
  }
  /** 불덩이 (화염구): (x0, y0) 에서 arc px 높이로 포물선을 그리며 날아가 life 틱 뒤 (x1, y1) 바닥에 닿는다 — 터지는 것은 규칙의 blast 가 그린다 */
  fireLob(x0: number, y0: number, x1: number, y1: number, life: number, delay = 0, arc = 120) {
    this.lobs.push({ x0, y0, x1, y1, life, max: life, delay, arc });
  }

  /**
   * 화면 주사율과 상관없이 1초에 60걸음 (120Hz 폰에서 연출이 절반 길이로 지나가고 30fps 에서 두 배로 늘어지던 것).
   * 걸음이 없는 프레임은 지난 그림을 그대로 둔다.
   */
  update(delta = 1000 / 60) {
    this.acc = Math.min(this.acc + delta, 100);
    const STEP = 1000 / 60;
    let n = 0;
    while (this.acc >= STEP - 0.01) { this.acc -= STEP; n++; }
    // 밀린 걸음은 움직이기만 하고, 그리기는 마지막 걸음 한 번만 (느린 폰의 긴 프레임에서 같은 그림을 여러 번 그리던 것)
    for (let i = 0; i < n; i++) this.step(i === n - 1);
  }

  private step(draw = true) {
    const g = draw ? this.g : NOOP, ad = draw ? this.add : NOOP;
    g.clear(); ad.clear();
    this.parts = this.parts.filter((p) => {
      p.life--;
      p.x += p.vx; p.y += p.vy; p.vy += p.g; p.vx *= 0.96;
      const a = Math.max(0, p.life / p.max);
      if (p.delay && p.delay > 0) { p.delay--; p.life++; p.x -= p.vx; p.y -= p.vy; p.vy -= p.g; return true; }
      if (p.kind === 3) {
        p.rot = (p.rot ?? 0) + 0.15;
        const r = p.size * (0.4 + a * 0.6), c = Math.cos(p.rot), sn = Math.sin(p.rot);
        ad.fillStyle(p.color, a);
        ad.fillTriangle(p.x + c * r, p.y + sn * r, p.x - sn * r * 0.4, p.y + c * r * 0.4, p.x - c * r, p.y - sn * r);
        ad.fillTriangle(p.x + c * r, p.y + sn * r, p.x + sn * r * 0.4, p.y - c * r * 0.4, p.x - c * r, p.y - sn * r);
        return p.life > 0;
      }
      if (p.kind === 0) { g.fillStyle(p.color, a * 0.7); dot(g, p.x, p.y, p.size * (1.4 - a * 0.4)); }
      else if (p.kind === 1) { ad.lineStyle(p.size * 0.6, p.color, a); ad.lineBetween(p.x, p.y, p.x - p.vx * 2.2, p.y - p.vy * 2.2); }
      else { ad.fillStyle(p.color, a); dot(ad, p.x, p.y, p.size * a); ad.fillStyle(0xffffff, a * 0.6); dot(ad, p.x, p.y, p.size * a * 0.4); }
      return p.life > 0;
    });
    this.rings = this.rings.filter((r) => {
      r.life--;
      const k = 1 - r.life / r.max;
      const rad = r.r0 + (r.r1 - r.r0) * k;
      ad.lineStyle(r.width * (1 - k * 0.6), r.color, 1 - k);
      if (r.flat > 0) ad.strokeEllipse(r.x, r.y, rad * 2, rad * 2 * r.flat); else ad.strokeCircle(r.x, r.y, rad);
      return r.life > 0;
    });
    this.cuts = this.cuts.filter((c) => {
      c.life--;
      const k = 1 - c.life / c.max;
      const half = (c.len / 2) * Math.min(1, 0.45 + k * 1.6);
      const cx = Math.cos(c.a) * half, cy = Math.sin(c.a) * half;
      ad.lineStyle(c.width * 2.2 * (1 - k), c.color, 0.45 * (1 - k)); ad.lineBetween(c.x - cx, c.y - cy, c.x + cx, c.y + cy);
      ad.lineStyle(c.width * (1 - k), 0xffffff, 1 - k * 0.6); ad.lineBetween(c.x - cx, c.y - cy, c.x + cx, c.y + cy);
      if (k < 0.4) { ad.fillStyle(0xffffff, 0.8 * (1 - k / 0.4)); dot(ad, c.x, c.y, c.width * 2.4); }
      return c.life > 0;
    });
    this.bolts = this.bolts.filter((b) => {
      if (b.delay > 0) { b.delay--; return true; }
      b.life--;
      const k = 1 - b.life / b.max;
      const head = Math.min(1, k * 3);
      const tail = Math.max(0, k * 3 - 1.2);
      const hx = b.x0 + (b.x1 - b.x0) * head, hy = b.y0 + (b.y1 - b.y0) * head - Math.sin(head * Math.PI) * 60;
      const tx = b.x0 + (b.x1 - b.x0) * tail, ty = b.y0 + (b.y1 - b.y0) * tail - Math.sin(tail * Math.PI) * 60;
      ad.lineStyle(10, b.color, 0.5 * (1 - k)); ad.lineBetween(tx, ty, hx, hy);
      ad.lineStyle(4, 0xffffff, 1 - k); ad.lineBetween(tx, ty, hx, hy);
      ad.fillStyle(0xffffff, 1 - k); dot(ad, hx, hy, 7);
      if (head >= 1 && b.life === Math.floor(b.max * 0.6)) { this.spark(b.x1, b.y1, b.color, 12, 6); }
      return b.life > 0;
    });
    this.jags = this.jags.filter((j) => {
      if (j.delay > 0) { j.delay--; return true; }
      j.life--;
      const k = j.life / j.max;
      const [x0, y0, x1, y1] = j.pts;
      const segs = 9;
      const pts: number[] = [];
      const nx = -(y1 - y0), ny = x1 - x0, len = Math.hypot(nx, ny) || 1;
      for (let i = 0; i <= segs; i++) {
        const t = i / segs;
        const off = i === 0 || i === segs ? 0 : (Math.random() - 0.5) * 34;
        pts.push(x0 + (x1 - x0) * t + (nx / len) * off, y0 + (y1 - y0) * t + (ny / len) * off);
      }
      const line = (w: number, c: number, al: number) => { ad.lineStyle(w, c, al); ad.beginPath(); ad.moveTo(pts[0], pts[1]); for (let i = 2; i < pts.length; i += 2) ad.lineTo(pts[i], pts[i + 1]); ad.strokePath(); };
      if (Math.random() < 0.85) { line(j.width * 2.6, j.color, 0.35 * k); line(j.width, 0xffffff, k); }
      return j.life > 0;
    });
    this.beams = this.beams.filter((b) => {
      if (b.delay > 0) { b.delay--; return true; }
      b.life--;
      const k = b.life / b.max;
      const grow = Math.min(1, (b.max - b.life) / 8);
      const yTop = b.y1 - (b.y1 - b.y0) * grow;
      ad.fillStyle(b.color, 0.35 * k); ad.fillRect(b.x - b.w / 2, yTop, b.w, b.y1 - yTop);
      ad.fillStyle(0xffffff, 0.55 * k); ad.fillRect(b.x - b.w / 5, yTop, b.w / 2.5, b.y1 - yTop);
      ad.fillStyle(b.color, 0.4 * k); ad.fillEllipse(b.x, b.y1, b.w * 2, b.w * 0.6);
      return b.life > 0;
    });
    this.streaks = this.streaks.filter((o) => {
      if (o.delay > 0) { o.delay--; return true; }
      o.life--;
      const t = 1 - o.life / o.max;
      const hx = o.x0 + (o.x1 - o.x0) * t, hy = o.y0 + (o.y1 - o.y0) * t;
      const tt = Math.max(0, t - 0.35);
      const tx = o.x0 + (o.x1 - o.x0) * tt, ty = o.y0 + (o.y1 - o.y0) * tt;
      ad.lineStyle(o.width * 2, o.color, 0.4); ad.lineBetween(tx, ty, hx, hy);
      ad.lineStyle(o.width * 0.6, 0xffffff, 0.95); ad.lineBetween(tx, ty, hx, hy);
      ad.fillStyle(0xffffff, 1); dot(ad, hx, hy, o.width * 0.8);
      ad.fillStyle(o.color, 0.6); dot(ad, hx, hy, o.width * 1.6);
      if (o.life <= 0 && o.boom) o.boom();
      return o.life > 0;
    });
    this.lobs = this.lobs.filter((o) => {
      if (o.delay > 0) { o.delay--; return true; }
      o.life--;
      const t = 1 - o.life / o.max;
      const at = (u: number) => [o.x0 + (o.x1 - o.x0) * u, o.y0 + (o.y1 - o.y0) * u - Math.sin(u * Math.PI) * o.arc] as const;
      // 꼬리 (지나온 길 몇 점) → 불꽃 머리
      for (let k = 6; k >= 1; k--) {
        const u = Math.max(0, t - k * 0.035);
        const [x, y] = at(u);
        ad.fillStyle(k > 3 ? 0xff4d1a : 0xff9a3c, 0.5 * (1 - k / 7)); dot(ad, x, y, 15 - k * 1.6);
      }
      const [hx, hy] = at(t);
      ad.fillStyle(0xff4d1a, 0.55); dot(ad, hx, hy, 24);
      ad.fillStyle(0xff9a3c, 0.85); dot(ad, hx, hy, 16);
      ad.fillStyle(0xffe066, 1); dot(ad, hx, hy, 10);
      ad.fillStyle(0xffffff, 1); dot(ad, hx, hy, 5);
      if (o.life % 2 === 0) this.parts.push({ x: hx, y: hy, vx: (Math.random() - 0.5) * 2, vy: -Math.random() * 1.5, g: -0.02, life: 16, max: 16, size: 5 + Math.random() * 5, color: Math.random() < 0.5 ? 0xff9a3c : 0xffe066, kind: 2 });
      return o.life > 0;
    });
    this.darts = this.darts.filter((o) => {
      if (o.delay > 0) { o.delay--; return true; }
      o.life--;
      if (o.to) { const q = o.to(); if (q) { o.x1 = q.x; o.y1 = q.y; } }
      const t = 1 - o.life / o.max;
      const dx = o.x1 - o.x0, dy = o.y1 - o.y0, len = Math.hypot(dx, dy) || 1;
      const ux = dx / len, uy = dy / len, nx = -uy, ny = ux;
      // 화살촉 끝이 과녁에 닿으며 끝난다 · 살대는 날아온 만큼만 (쏘는 사람 뒤로 튀어나오지 않게)
      const hx = o.x0 + dx * t, hy = o.y0 + dy * t;
      const shaft = Math.min(46, len * t);
      const tx = hx - ux * shaft, ty = hy - uy * shaft;
      const trail = Math.min(90, len * t);
      ad.lineStyle(6, o.color, 0.22); ad.lineBetween(hx - ux * trail, hy - uy * trail, tx, ty);
      ad.lineStyle(9, o.color, 0.4); ad.lineBetween(tx, ty, hx, hy);
      ad.lineStyle(3, 0xffffff, 1); ad.lineBetween(tx, ty, hx, hy);
      // 화살촉 (세모)
      ad.fillStyle(o.color, 0.55); ad.fillTriangle(hx + ux * 4, hy + uy * 4, hx - ux * 18 + nx * 11, hy - uy * 18 + ny * 11, hx - ux * 18 - nx * 11, hy - uy * 18 - ny * 11);
      ad.fillStyle(0xffffff, 1); ad.fillTriangle(hx, hy, hx - ux * 14 + nx * 7, hy - uy * 14 + ny * 7, hx - ux * 14 - nx * 7, hy - uy * 14 - ny * 7);
      // 깃 (꼬리에서 뒤로 벌어진 두 줄씩)
      if (shaft >= 30) {
        ad.lineStyle(3, o.color, 0.95);
        for (const back of [0, 7]) {
          const bx = tx + ux * back, by = ty + uy * back;
          ad.lineBetween(bx, by, bx - ux * 9 + nx * 7, by - uy * 9 + ny * 7);
          ad.lineBetween(bx, by, bx - ux * 9 - nx * 7, by - uy * 9 - ny * 7);
        }
      }
      if (o.life <= 0) { this.spark(o.x1, o.y1, o.color, 12, 6); if (o.boom) o.boom(); }
      return o.life > 0;
    });
    this.nums = this.nums.filter((n) => {
      n.life--;
      n.t.y += n.vy; n.vy *= 0.94;
      n.t.setAlpha(Math.min(1, n.life / 14));
      if (n.life <= 0) { n.t.setVisible(false); this.pool.push(n.t); return false; }
      return true;
    });
    if (this.flashA > 0) { this.flashRect.setAlpha(this.flashA); this.flashA = Math.max(0, this.flashA - this.flashFade); } else this.flashRect.setAlpha(0);
  }

  /**
   * 화면이 오른쪽으로 dx px 움직였다: 떠 있는 효과를 같이 왼쪽으로 밀어 맞은 자리에 붙어 있게 (번쩍임 · 얼음 폭풍 눈은 화면에 붙어 그대로).
   * 과녁을 따라가는 화살(to)은 다음 걸음에 과녁 위치를 다시 읽는다
   */
  scroll(dx: number) {
    if (!dx) return;
    for (const p of this.parts) if (!p.scr) p.x -= dx;
    for (const r of this.rings) r.x -= dx;
    for (const c of this.cuts) c.x -= dx;
    for (const b of this.bolts) { b.x0 -= dx; b.x1 -= dx; }
    for (const j of this.jags) { j.pts[0] -= dx; j.pts[2] -= dx; }
    for (const b of this.beams) b.x -= dx;
    for (const o of this.streaks) { o.x0 -= dx; o.x1 -= dx; }
    for (const o of this.darts) { o.x0 -= dx; o.x1 -= dx; }
    for (const o of this.lobs) { o.x0 -= dx; o.x1 -= dx; }
    for (const n of this.nums) n.t.x -= dx;
  }

  clear() {
    this.parts = []; this.rings = []; this.bolts = []; this.jags = []; this.beams = []; this.streaks = []; this.darts = []; this.lobs = []; this.cuts = [];
    for (const n of this.nums) { n.t.setVisible(false); this.pool.push(n.t); }
    this.nums = [];
    this.flashA = 0;
  }
}
