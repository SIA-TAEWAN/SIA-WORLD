/**
 * 코드로 그리는 효과 (PRD: 베기 궤적 · 타격 불꽃 · 숫자 · 주문 연출은 코드 그림). 화면 좌표(960×540)로 받는다.
 * 입자는 한 Graphics 에 모아 그린다 (가볍게). 숫자는 글자를 돌려 쓴다.
 */
import Phaser from 'phaser';

interface Part { x: number; y: number; vx: number; vy: number; g: number; life: number; max: number; size: number; color: number; kind: 0 | 1 | 2 }
interface Ring { x: number; y: number; r0: number; r1: number; life: number; max: number; color: number; width: number; flat: number }
interface Bolt { x0: number; y0: number; x1: number; y1: number; life: number; max: number; color: number; delay: number }
interface Num { t: Phaser.GameObjects.Text; vy: number; life: number }

export class Fx {
  private g: Phaser.GameObjects.Graphics;
  private add: Phaser.GameObjects.Graphics;
  private parts: Part[] = [];
  private rings: Ring[] = [];
  private bolts: Bolt[] = [];
  private nums: Num[] = [];
  private pool: Phaser.GameObjects.Text[] = [];
  private flashRect: Phaser.GameObjects.Rectangle;
  private flashA = 0;

  constructor(private scene: Phaser.Scene, depth: number) {
    this.g = scene.add.graphics().setDepth(depth);
    this.add = scene.add.graphics().setDepth(depth + 1).setBlendMode(Phaser.BlendModes.ADD);
    this.flashRect = scene.add.rectangle(480, 270, 960, 540, 0xffffff, 1).setDepth(depth + 50).setAlpha(0);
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
    const t = this.pool.pop() ?? this.scene.add.text(0, 0, '', { fontFamily: 'Jua, sans-serif', fontSize: '26px', color: '#fff', stroke: '#2a1a10', strokeThickness: 5 }).setOrigin(0.5).setDepth(900);
    t.setText(text).setColor(color).setFontSize(size).setPosition(x, y).setAlpha(1).setVisible(true);
    this.nums.push({ t, vy: -1.6, life: 46 });
  }
  flash(a = 0.8) { this.flashA = Math.max(this.flashA, a); }

  update() {
    const g = this.g, ad = this.add;
    g.clear(); ad.clear();
    this.parts = this.parts.filter((p) => {
      p.life--;
      p.x += p.vx; p.y += p.vy; p.vy += p.g; p.vx *= 0.96;
      const a = Math.max(0, p.life / p.max);
      if (p.kind === 0) { g.fillStyle(p.color, a * 0.7); g.fillCircle(p.x, p.y, p.size * (1.4 - a * 0.4)); }
      else if (p.kind === 1) { ad.lineStyle(p.size * 0.6, p.color, a); ad.lineBetween(p.x, p.y, p.x - p.vx * 2.2, p.y - p.vy * 2.2); }
      else { ad.fillStyle(p.color, a); ad.fillCircle(p.x, p.y, p.size * a); ad.fillStyle(0xffffff, a * 0.6); ad.fillCircle(p.x, p.y, p.size * a * 0.4); }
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
      ad.fillStyle(0xffffff, 1 - k); ad.fillCircle(hx, hy, 7);
      if (head >= 1 && b.life === Math.floor(b.max * 0.6)) { this.spark(b.x1, b.y1, b.color, 12, 6); }
      return b.life > 0;
    });
    this.nums = this.nums.filter((n) => {
      n.life--;
      n.t.y += n.vy; n.vy *= 0.94;
      n.t.setAlpha(Math.min(1, n.life / 14));
      if (n.life <= 0) { n.t.setVisible(false); this.pool.push(n.t); return false; }
      return true;
    });
    if (this.flashA > 0) { this.flashRect.setAlpha(this.flashA); this.flashA = Math.max(0, this.flashA - 0.06); } else this.flashRect.setAlpha(0);
  }

  clear() {
    this.parts = []; this.rings = []; this.bolts = [];
    for (const n of this.nums) { n.t.setVisible(false); this.pool.push(n.t); }
    this.nums = [];
    this.flashA = 0;
  }
}
