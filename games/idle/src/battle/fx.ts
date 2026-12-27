/**
 * 전투 효과의 재료: 그림 하나짜리 효과를 돌려 쓰는 통(pool) 과 알갱이 · 날아가는 것 · 퍼지는 고리.
 * 규칙과는 상관없는 꾸밈뿐이다. 오래 켜 두는 게임이라 효과 그림은 만들고 버리지 않고 통에 돌려놓아 다시 쓰고,
 * 한꺼번에 떠 있는 수에 상한을 둔다 (넘으면 알갱이부터 건너뛴다). '움직임 줄이기' 를 켠 기기에서는 알갱이를 1/3 만 낸다.
 */
import Phaser from 'phaser';

type Img = Phaser.GameObjects.Image;

/** '움직임 줄이기' 를 켠 기기: 흔들림 · 번쩍임 · 멈칫을 끄고 알갱이를 줄인다 */
export const CALM = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
/** 떠 있는 효과 그림 상한: 알갱이는 SOFT 에서, 꼭 보여야 하는 것(타격 · 발사체)은 HARD 에서 멈춘다 */
const SOFT = 110;
const HARD = 170;
/** 통에 남겨 두는 수 (넘는 것은 지운다) */
const KEEP = 96;

export type BitTex = 'glow' | 'streak' | 'shard';
/** 알갱이가 움직이는 모양: 사방으로 · 위로 피어오름 · 튀었다 떨어짐 · 방사형 빛줄기 · 한 방향으로 쓸림 */
export type BitMode = 'out' | 'up' | 'fall' | 'line' | 'sweep';
export interface Bits { tint: number; n: number; power: number; tex?: BitTex; mode?: BitMode; size?: number; depth?: number; /** sweep 의 방향 (라디안) */ dir?: number }
export interface Shot {
  key: string; size: number; ms: number; trail: number;
  /** 포물선 높이 (0 이면 곧게) */ arc?: number;
  /** 날면서 도는 속도 (라디안/초). 없으면 가는 쪽을 본다 */ spin?: number;
  add?: boolean; depth?: number;
}

export class Fx {
  /** 화면 높이 420 을 1 로 본 배율 (장면이 크기가 바뀔 때 넣어 준다) */
  u = 1;
  private pool: Img[] = [];
  private live = 0;

  constructor(private scene: Phaser.Scene) {
    const tx = scene.textures;
    // 부드러운 빛 알갱이 (떠다니는 것 · 튀는 불꽃)
    if (!tx.exists('glow')) {
      const c = tx.createCanvas('glow', 32, 32)!;
      const g = c.context.createRadialGradient(16, 16, 0, 16, 16, 16);
      g.addColorStop(0, 'rgba(255,255,255,1)');
      g.addColorStop(0.45, 'rgba(255,255,255,.55)');
      g.addColorStop(1, 'rgba(255,255,255,0)');
      c.context.fillStyle = g;
      c.context.fillRect(0, 0, 32, 32);
      c.refresh();
    }
    // 길쭉한 빛줄기 (바람결 · 속도선 · 할퀸 자국 · 빗줄기)
    if (!tx.exists('streak')) {
      const c = tx.createCanvas('streak', 64, 12)!;
      const x = c.context;
      x.save();
      x.translate(32, 6);
      x.scale(1, 6 / 32);
      const g = x.createRadialGradient(0, 0, 0, 0, 0, 32);
      g.addColorStop(0, 'rgba(255,255,255,1)');
      g.addColorStop(0.35, 'rgba(255,255,255,.7)');
      g.addColorStop(1, 'rgba(255,255,255,0)');
      x.fillStyle = g;
      x.fillRect(-32, -32, 64, 64);
      x.restore();
      c.refresh();
    }
    // 모난 조각 (돌 부스러기 · 얼음 조각): 한쪽 면을 어둡게 해 색을 입혀도 각이 보인다
    if (!tx.exists('shard')) {
      const c = tx.createCanvas('shard', 16, 16)!;
      const x = c.context;
      x.fillStyle = '#ffffff';
      x.beginPath(); x.moveTo(8, 0); x.lineTo(15, 6); x.lineTo(11, 15); x.lineTo(2, 11); x.closePath(); x.fill();
      x.fillStyle = 'rgba(0,0,0,.28)';
      x.beginPath(); x.moveTo(8, 0); x.lineTo(8, 9); x.lineTo(2, 11); x.closePath(); x.fill();
      x.beginPath(); x.moveTo(8, 9); x.lineTo(11, 15); x.lineTo(2, 11); x.closePath(); x.fill();
      c.refresh();
    }
  }

  /** 효과 그림 하나를 통에서 꺼낸다 (자리가 없으면 null). must 가 아니면 알갱이 상한에서 멈춘다 */
  take(key: string, x: number, y: number, depth: number, add = false, must = true): Img | null {
    if (this.live >= (must ? HARD : SOFT)) return null;
    let img = this.pool.pop();
    if (img) img.setTexture(key); else img = this.scene.add.image(0, 0, key);
    this.live++;
    return img.setPosition(x, y).setDepth(depth).setAlpha(1).setScale(1).setRotation(0).setOrigin(0.5).clearTint().setFlip(false, false)
      .setBlendMode(add ? Phaser.BlendModes.ADD : Phaser.BlendModes.NORMAL).setVisible(true);
  }
  /** 다 쓴 그림을 통에 돌려놓는다 */
  free(img: Img): void {
    this.live--;
    img.setVisible(false);
    if (this.pool.length < KEEP) this.pool.push(img); else img.destroy();
  }
  /** 움직이고 나면 스스로 통으로 돌아간다 */
  go(img: Img, cfg: Omit<Phaser.Types.Tweens.TweenBuilderConfig, 'targets'>): void {
    this.scene.tweens.add({ ...cfg, targets: img, onComplete: () => this.free(img) });
  }
  /** 지금 떠 있는 효과 그림 수 (점검용) */
  get count(): number { return this.live; }

  /** 알갱이 n 개 */
  bits(x: number, y: number, o: Bits): void {
    const n = CALM ? Math.ceil(o.n / 3) : o.n;
    const tex = o.tex ?? 'glow';
    const mode = o.mode ?? 'out';
    for (let i = 0; i < n; i++) {
      const img = this.take(tex, x, y, o.depth ?? 21, tex !== 'shard', false);
      if (!img) return;
      img.setTint(tex !== 'shard' && i % 4 === 0 ? 0xffffff : o.tint);
      const sz = (o.size ?? 1) * (8 + Math.random() * 10) * this.u;
      const a = Math.random() * Math.PI * 2;
      const d = o.power * (0.35 + Math.random() * 0.65);
      const dur = 320 + Math.random() * 260;
      // 그림마다 본디 크기가 달라 배율도 다르다
      const kx = tex === 'streak' ? (sz * 2.6) / 64 : tex === 'shard' ? (sz * 0.75) / 16 : sz / 32;
      const ky = tex === 'streak' ? (sz * 0.5) / 12 : kx;
      img.setScale(kx, ky);
      if (mode === 'out') {
        this.go(img, { x: x + Math.cos(a) * d, y: y + Math.sin(a) * d * 0.8 + d * 0.25, scaleX: 0, scaleY: 0, alpha: 0, duration: dur, ease: 'Cubic.easeOut' });
      } else if (mode === 'up') {
        // 불티 · 회복 빛: 옆으로 조금 퍼진 채 피어오른다
        img.x = x + (Math.random() - 0.5) * o.power * 0.9;
        img.y = y + (Math.random() - 0.5) * o.power * 0.3;
        this.go(img, { x: img.x + (Math.random() - 0.5) * o.power * 0.5, y: img.y - d, scaleX: 0, scaleY: 0, alpha: 0, duration: dur * 1.6, ease: 'Sine.easeOut' });
      } else if (mode === 'fall') {
        // 물방울 · 돌 조각: 위로 튀었다가 떨어진다
        img.setRotation(a);
        this.go(img, {
          props: {
            x: { value: x + Math.cos(a) * d * 0.9, ease: 'Linear' },
            y: { value: y + d * (0.5 + Math.random() * 0.5), ease: 'Back.easeIn', easeParams: [3 + Math.random() * 3] },
            rotation: { value: a + (Math.random() - 0.5) * 8, ease: 'Linear' },
            alpha: { value: 0, ease: 'Expo.easeIn' },
          },
          duration: dur * 1.5,
        });
      } else if (mode === 'line') {
        // 속도선: 가운데에서 바깥으로 뻗는다
        img.setRotation(a).setPosition(x + Math.cos(a) * d * 0.3, y + Math.sin(a) * d * 0.3);
        this.go(img, { x: x + Math.cos(a) * d * 1.15, y: y + Math.sin(a) * d * 1.15, scaleX: kx * 0.3, scaleY: 0, alpha: 0, duration: dur * 0.6, ease: 'Cubic.easeOut' });
      } else {
        // 쓸림: 넓게 흩어진 자리에서 모두 한쪽으로 흐른다 (바람 · 비 · 떨어지는 돌)
        const dir = o.dir ?? 0;
        const px = x + (Math.random() - 0.5) * o.power * 2.2;
        const py = y + (Math.random() - 0.5) * o.power * 1.1;
        img.setRotation(tex === 'shard' ? a : dir).setPosition(px, py).setAlpha(0);
        const far = o.power * (0.7 + Math.random() * 0.6);
        this.scene.tweens.add({ targets: img, alpha: 1, duration: 70, delay: i * 14 });
        this.go(img, { x: px + Math.cos(dir) * far, y: py + Math.sin(dir) * far, delay: i * 14, duration: dur * 0.9, ease: 'Quad.easeIn', ...(tex === 'shard' ? { rotation: a + 5 } : { scaleY: 0 }) });
      }
    }
  }

  /** 알갱이가 한 점으로 모여든다 (큰 공격을 모으는 낌새) */
  gather(x: number, y: number, tint: number, n: number, r: number, ms: number): void {
    const m = CALM ? Math.ceil(n / 3) : n;
    for (let i = 0; i < m; i++) {
      const a = (i / m) * Math.PI * 2 + Math.random() * 0.5;
      const img = this.take('glow', x + Math.cos(a) * r, y + Math.sin(a) * r * 0.8, 21, true, false);
      if (!img) return;
      img.setTint(i % 3 === 0 ? 0xffffff : tint).setScale(((7 + Math.random() * 8) * this.u) / 32).setAlpha(0);
      this.scene.tweens.add({ targets: img, alpha: 1, duration: ms * 0.3 });
      this.go(img, { x, y, scale: 0.05, duration: ms * (0.7 + Math.random() * 0.3), ease: 'Cubic.easeIn' });
    }
  }

  /** 그림 하나가 커지며 사라진다. spin 을 주면 돌면서 */
  burst(key: string, x: number, y: number, tint: number, size: number, add = true, spin = 0, ms = 240): void {
    const img = this.take(key, x, y, 20, add);
    if (!img) return;
    const k = size / Math.max(img.width, img.height);
    const r = (Math.random() - 0.5) * 0.9;
    img.setTint(tint).setScale(k * 0.55).setRotation(r);
    this.go(img, { scale: k, alpha: 0, rotation: r + spin, duration: ms, ease: 'Cubic.easeOut' });
  }
  /** 퍼지는 충격 고리. flat 이면 바닥에 눕힌 모양, 아니면 둥글게 */
  ring(key: string, x: number, y: number, tint: number, size: number, flat = true, ms = 420): void {
    const img = this.take(key, x, y, flat ? 7 : 20, true);
    if (!img) return;
    const k = size / Math.max(img.width, 1);
    img.setTint(tint).setScale(k * 0.2, k * (flat ? 0.08 : 0.2));
    this.go(img, { scaleX: k, scaleY: k * (flat ? 0.38 : 1), alpha: 0, duration: ms, ease: 'Cubic.easeOut' });
  }
  /** 바닥(footY)에서 솟는 기둥 */
  pillar(key: string, x: number, footY: number, h: number, add = true): void {
    const img = this.take(key, x, footY, 19, add);
    if (!img) return;
    img.setOrigin(0.5, 1);
    const k = h / Math.max(img.height, 1);
    img.setScale(k * 0.7, k * 0.15);
    this.scene.tweens.add({ targets: img, scaleY: k, scaleX: k, duration: 130, ease: 'Back.easeOut' });
    this.go(img, { alpha: 0, scaleX: k * 0.6, delay: 260, duration: 240 });
  }
  /** 뭉게 피어오르는 연기 · 흙먼지 */
  puff(x: number, y: number, tint: number, size: number): void {
    const img = this.take('fx:smoke', x, y, 18, false, false);
    if (!img) return;
    const k = size / Math.max(img.width, 1);
    img.setTint(tint).setScale(k * 0.4).setAlpha(0.75).setRotation(Math.random() * 6);
    this.go(img, { scale: k, alpha: 0, y: y - size * 0.25, rotation: img.rotation + 0.6, duration: 520, ease: 'Cubic.easeOut' });
  }
  /** 비스듬히 긋는 자국 (할퀴기 · 베기): n 줄이 나란히 */
  claw(x: number, y: number, tint: number, len: number, n: number, rot: number): void {
    for (let i = 0; i < n; i++) {
      const off = (i - (n - 1) / 2) * len * 0.22;
      const img = this.take('streak', x + Math.cos(rot + Math.PI / 2) * off, y + Math.sin(rot + Math.PI / 2) * off, 22, true);
      if (!img) return;
      const kx = len / 64;
      img.setTint(tint).setRotation(rot).setScale(kx * 0.2, (len * 0.16) / 12);
      this.scene.tweens.add({ targets: img, scaleX: kx, duration: 70, delay: i * 25, ease: 'Cubic.easeOut' });
      this.go(img, { alpha: 0, scaleY: 0, delay: 110 + i * 25, duration: 170 });
    }
  }

  /** 날아가는 것: 뒤에 잔상과 빛 알갱이를 흘린다 */
  shot(x0: number, y0: number, x1: number, y1: number, o: Shot): void {
    const img = this.take(o.key, x0, y0, o.depth ?? 20, o.add ?? false);
    if (!img) return;
    const k = o.size / Math.max(img.width, img.height);
    const arc = o.arc ?? 0;
    img.setScale(k).setRotation(Math.atan2(y1 - y0, x1 - x0));
    let shed = 0;
    this.scene.tweens.addCounter({
      from: 0, to: 1, duration: o.ms,
      onUpdate: (tw) => {
        const t = tw.getValue() ?? 0;
        const px = img.x;
        const py = img.y;
        img.setPosition(x0 + (x1 - x0) * t, y0 + (y1 - y0) * t - arc * 4 * t * (1 - t));
        if (o.spin) img.setRotation(Math.atan2(y1 - y0, x1 - x0) + (o.spin * tw.elapsed) / 1000);
        else if (t > 0) img.setRotation(Math.atan2(img.y - py, img.x - px));
        const el = tw.elapsed;
        if (el - shed < 26) return;
        shed = el;
        // 잔상: 같은 그림이 그 자리에 옅게 남았다 사라진다
        if (!CALM) {
          const g = this.take(o.key, img.x, img.y, (o.depth ?? 20) - 1, true, false);
          if (g) { g.setScale(k * 0.92).setRotation(img.rotation).setAlpha(0.42).setTint(o.trail); this.go(g, { alpha: 0, scale: k * 0.6, duration: 170 }); }
        }
        const p = this.take('glow', img.x - Math.cos(img.rotation) * o.size * 0.25, img.y + (Math.random() - 0.5) * o.size * 0.3, 19, true, false);
        if (p) { p.setTint(o.trail).setScale((o.size * (0.22 + Math.random() * 0.14)) / 32); this.go(p, { alpha: 0, scale: 0, y: p.y + (Math.random() - 0.5) * o.size * 0.4, duration: 260 }); }
      },
      onComplete: () => this.free(img),
    });
  }
}
