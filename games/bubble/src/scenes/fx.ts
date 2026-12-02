/**
 * 가벼운 입자 연출 (연쇄 터짐 · 라운드 클리어 · 지역 클리어 꽃가루).
 * 이미지를 미리 만들어 두고 돌려 쓴다 (트윈 · 객체를 입자마다 만들지 않는다) — 중간급 안드로이드에서도 프레임이 흔들리지 않게.
 * 한꺼번에 MAX 개까지만: 넘치면 가장 오래된 것부터 다시 쓴다. 엔진 상태와 상관없는 그림이라 판 진행에 영향이 없다.
 */
import Phaser from 'phaser';

const MAX = 220;

interface Part {
  im: Phaser.GameObjects.Image;
  on: boolean;
  x: number; y: number; vx: number; vy: number;
  /** 아래로 당기는 힘 (px/s²) · 공기 저항 (초당 남는 비율) */
  g: number; drag: number;
  life: number; max: number;
  s0: number; s1: number; a0: number;
  spin: number;
  born: number;
}

export interface Emit {
  key?: 'dot' | 'star' | 'ring' | 'flare';
  x: number; y: number;
  vx?: number; vy?: number;
  g?: number; drag?: number;
  /** ms */
  life: number;
  color?: number;
  /** 크기: 처음 → 끝 */
  s0?: number; s1?: number;
  alpha?: number;
  spin?: number;
  add?: boolean;
}

export class Particles {
  private parts: Part[] = [];
  private seq = 0;

  constructor(private scene: Phaser.Scene, private depth: number) {}

  /** 장면이 새로 만들어질 때 (이전 이미지는 장면과 함께 사라졌다) */
  reset() { this.parts = []; }

  emit(o: Emit) {
    let p = this.parts.find((q) => !q.on);
    if (!p) {
      if (this.parts.length < MAX) {
        const im = this.scene.add.image(0, 0, 'dot').setDepth(this.depth).setVisible(false);
        p = { im, on: false, x: 0, y: 0, vx: 0, vy: 0, g: 0, drag: 1, life: 0, max: 1, s0: 1, s1: 1, a0: 1, spin: 0, born: 0 };
        this.parts.push(p);
      } else {
        // 가득 찼다: 가장 오래된 것
        p = this.parts.reduce((a, b) => (a.born <= b.born ? a : b));
      }
    }
    const key = o.key ?? 'dot';
    if (p.im.texture.key !== key) p.im.setTexture(key);
    p.on = true;
    p.x = o.x; p.y = o.y; p.vx = o.vx ?? 0; p.vy = o.vy ?? 0;
    p.g = o.g ?? 0; p.drag = o.drag ?? 1;
    p.life = 0; p.max = Math.max(1, o.life);
    p.s0 = o.s0 ?? 1; p.s1 = o.s1 ?? p.s0; p.a0 = o.alpha ?? 1;
    p.spin = o.spin ?? 0;
    p.born = ++this.seq;
    p.im.setVisible(true).setPosition(p.x, p.y).setScale(p.s0).setAlpha(p.a0).setAngle(0)
      .setTint(o.color ?? 0xffffff).setBlendMode(o.add ? Phaser.BlendModes.ADD : Phaser.BlendModes.NORMAL);
  }

  /** 프레임마다 (dt ms) */
  update(dtMs: number) {
    const dt = Math.min(dtMs, 50) / 1000;
    if (!(dt > 0)) return;
    for (const p of this.parts) {
      if (!p.on) continue;
      p.life += dtMs;
      if (p.life >= p.max) { p.on = false; p.im.setVisible(false); continue; }
      const k = p.life / p.max;
      if (p.drag !== 1) { const d = Math.pow(p.drag, dt); p.vx *= d; p.vy *= d; }
      p.vy += p.g * dt;
      p.x += p.vx * dt; p.y += p.vy * dt;
      p.im.setPosition(p.x, p.y).setScale(p.s0 + (p.s1 - p.s0) * k).setAlpha(p.a0 * (k < 0.6 ? 1 : 1 - (k - 0.6) / 0.4));
      if (p.spin) p.im.angle += p.spin * dt;
    }
  }

  get active() { return this.parts.filter((p) => p.on).length; }
}

/** 연쇄 수 → 색 (1 흰색 · 2 노랑 · 3 주황 · 4 분홍 · 5 보라 · 6+ 하늘) */
export const CHAIN_COLORS = [0xffffff, 0xffffff, 0xffd34d, 0xff9a3c, 0xff6fb0, 0xb388ff, 0x4dd2ff];
export const chainColor = (n: number) => CHAIN_COLORS[Math.max(1, Math.min(CHAIN_COLORS.length - 1, n))];
export const hex = (c: number) => `#${c.toString(16).padStart(6, '0')}`;
