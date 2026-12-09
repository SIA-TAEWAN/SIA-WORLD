/**
 * pixelfx 효과 재생 (캔버스 2D · Phaser 공용). 그림은 shared/images/pixelfx/<이름>.webp — art/pixelfx/build.py 가 만든다.
 * 원본: pixelfx (MIT, © Patch · Hugo Duprez) https://github.com/patch-gg/pixelfx — 라이선스 shared/images/pixelfx/LICENSE.txt
 *
 * 한 장 = 위쪽 rows 줄에 불투명 프레임, 아래쪽 rows 줄에 같은 순서의 빛 프레임. 빛은 더하기('lighter' / Phaser ADD) 로
 * 그려서 밝은 배경에서도 탁해지지 않는다. 효과는 오른쪽을 본다 (flip 으로 왼쪽). 화면 그리기에만 쓴다 — 게임 규칙과 무관.
 * 게임 화면에 번들되어 들어간다 (그림만 실행 중에 부른다: urlOf(이름) → 전체 주소).
 */
import { PIXELFX } from './pixelfx-pack.js';

export { PIXELFX };

/** 효과 길이 (초) */
export function fxDuration(name) {
  const d = PIXELFX[name];
  return d ? d.frames / d.fps : 0;
}

/**
 * @typedef {{ name: string, x: number, y: number, t: number, scale: number, flip: boolean, angle: number, alpha: number,
 *   loop: boolean, speed: number, stop?: boolean, z?: number, [k: string]: any }} FxItem
 */

/** 캔버스 2D 효과 묶음: play() 로 띄우고, 매 장 update(dt 초) + draw(ctx) */
export class PixelFx {
  /** @param {(name: string) => string} urlOf */
  constructor(urlOf) {
    this.urlOf = urlOf;
    /** @type {Map<string, HTMLImageElement>} */
    this.imgs = new Map();
    /** @type {FxItem[]} */
    this.list = [];
  }

  /** @param {string[]} names */
  load(names) {
    for (const n of names) {
      if (this.imgs.has(n) || !PIXELFX[n]) continue;
      const im = new Image();
      im.decoding = 'async';
      im.src = this.urlOf(n);
      this.imgs.set(n, im);
    }
  }

  /**
   * 효과 하나 띄우기. x, y = 효과의 기준점(pivot = 원본 캐릭터의 발밑) 자리 (draw 의 at 이 없으면 화면 좌표).
   * center: true 면 x, y 가 효과 그림의 한가운데 (FX_CENTER) — 맞은 자리 · 몸 한가운데에 띄울 때.
   * @param {string} name
   * @param {number} x
   * @param {number} y
   * @param {{ scale?: number, flip?: boolean, angle?: number, alpha?: number, delay?: number, loop?: boolean, speed?: number, center?: boolean, [k: string]: any }} [o]
   * @returns {FxItem | null}
   */
  play(name, x, y, o = {}) {
    const d = PIXELFX[name];
    if (!d) return null;
    this.load([name]);
    /** @type {FxItem} */
    const it = { ...o, name, x, y, t: -(o.delay ?? 0), scale: o.scale ?? 1, flip: !!o.flip, angle: o.angle ?? 0, alpha: o.alpha ?? 1, loop: o.loop ?? d.loop, speed: o.speed ?? 1 };
    this.list.push(it);
    return it;
  }

  /** 그림을 다 읽었는지 (못 읽었으면 부르는 쪽이 원래 코드 그림으로 대신한다) @param {string} name */
  ready(name) {
    const im = this.imgs.get(name);
    return !!im && im.complete && im.naturalWidth > 0;
  }

  /** @param {number} dt 초 */
  update(dt) {
    let w = 0;
    for (const it of this.list) {
      it.t += dt * it.speed;
      if (it.stop || (!it.loop && it.t >= fxDuration(it.name))) continue;
      this.list[w++] = it;
    }
    this.list.length = w;
  }

  clear() { this.list.length = 0; }

  /**
   * @param {CanvasRenderingContext2D} ctx
   * @param {(it: FxItem) => (number[] | null)} [at] 효과 자리 → [화면 x, 화면 y, 추가 배율] (null = 그리지 않음)
   * @param {(it: FxItem) => boolean} [only] 이 효과만 (층 나누기)
   */
  draw(ctx, at, only) {
    for (const it of this.list) {
      if (it.t < 0 || (only && !only(it))) continue;
      const p = at ? at(it) : [it.x, it.y, 1];
      if (p) drawFx(ctx, this.imgs.get(it.name), it.name, it.t, p[0], p[1], it.scale * (p[2] ?? 1), it.flip, it.angle, it.alpha, it.loop, !!it.center);
    }
  }
}

/**
 * 효과 한 장을 그린다 (t 초 지점).
 * @param {CanvasRenderingContext2D} ctx
 * @param {HTMLImageElement | undefined} img
 * @param {string} name
 * @param {number} t
 * @param {number} x
 * @param {number} y
 * @param {number} scale
 * @param {boolean} flip
 * @param {number} angle
 * @param {number} alpha
 * @param {boolean} loop
 * @param {boolean} [center] (x, y) = 그림 한가운데 (FX_CENTER), 아니면 기준점
 */
export function drawFx(ctx, img, name, t, x, y, scale, flip = false, angle = 0, alpha = 1, loop = false, center = false) {
  const d = PIXELFX[name];
  if (!d || !img || !img.complete || !img.naturalWidth) return;
  let i = Math.floor(t * d.fps);
  if (loop) i = ((i % d.frames) + d.frames) % d.frames;
  else if (i >= d.frames) return;
  let a = alpha;
  if (!loop && d.fade) a *= Math.min(1, (d.frames - t * d.fps) / (d.frames * 0.3));
  if (a <= 0) return;
  const sx = (i % d.cols) * d.w;
  const sy = Math.floor(i / d.cols) * d.h;
  const gy = sy + d.rows * d.h;
  const c = center ? FX_CENTER[name] ?? [0, 0] : [0, 0];
  const ox = -d.pivot[0] - c[0], oy = -d.pivot[1] - c[1];
  ctx.save();
  ctx.translate(x, y);
  if (angle) ctx.rotate(angle);
  ctx.scale(flip ? -scale : scale, scale);
  ctx.imageSmoothingEnabled = false;
  ctx.globalAlpha = a;
  ctx.drawImage(img, sx, sy, d.w, d.h, ox, oy, d.w, d.h);
  ctx.globalCompositeOperation = 'lighter';
  ctx.drawImage(img, sx, gy, d.w, d.h, ox, oy, d.w, d.h);
  ctx.restore();
}

// ---------------------------------------------------------------- Phaser

/** 장면마다 살아 있는 효과 수 @type {WeakMap<object, number>} */
const LIVE = new WeakMap();

/**
 * Phaser preload 에서 부른다: 효과 그림을 'pfx-<이름>' 스프라이트시트로.
 * @param {any} scene Phaser.Scene
 * @param {string[]} names
 * @param {(name: string) => string} urlOf
 */
export function phaserLoadFx(scene, names, urlOf) {
  for (const n of names) {
    const d = PIXELFX[n];
    if (d && !scene.textures.exists('pfx-' + n)) scene.load.spritesheet('pfx-' + n, urlOf(n), { frameWidth: d.w, frameHeight: d.h });
  }
}

/**
 * 효과 그림의 한가운데 = 기준점(pivot)에서 몇 px (오른쪽 +, 아래 +). 모든 장(불투명 + 빛)의 밝기 가중 무게중심
 * (shared/images/pixelfx/*.webp, 2026-12-09). 보이는 사각형의 가운데로 재면 hit · crit 처럼 가는 꼬리가 긴 효과는 빛나는 점이 옆으로 빠졌다.
 * hit 만은 무게중심(19, -20)이 아니라 가장 밝은 장의 별 자리 — 뒤로 끌리는 꼬리가 무게를 오른쪽으로 끌었다.
 * 효과를 다시 구우면 다시 잰다.
 * @type {Record<string, [number, number]>}
 */
export const FX_CENTER = {
  slash: [30, -36], cleave: [27, -15], claw: [33, -18], thrust: [61, -21], spin: [3, -17], hit: [4, -22], crit: [6, -26], blunt: [-1, -22],
  boom: [4, -29], plasma: [0, 0], fireball: [-20, -1], bolt: [3, -72], zap: [-7, -4], frost: [-1, -51], shatter: [11, -18], poof: [0, -22],
  collect: [0, -31], heal: [0, -20], smite: [-1, -12], splash: [-3, -7], confetti: [2, -31],
  mana: [1, -35], bigboom: [3, -46], nova: [-2, -6], wind: [-1, -35], healaoe: [3, -5], grasp: [-1, -15], blessing: [0, -34], pillar: [1, -106],
};

/**
 * Phaser 효과 하나: 불투명 스프라이트 + 빛(ADD) 스프라이트. 한 번 도는 효과는 끝나면 스스로 사라진다.
 * 그림을 못 읽었으면 null (부르는 쪽이 원래 효과를 그린다). 한 장면에 살아 있는 효과가 o.max (기본 40) 개면 건너뛴다
 * (적이 많이 한꺼번에 맞는 판에서 휴대폰이 느려지지 않게).
 * @param {any} scene
 * @param {string} name
 * @param {number} x
 * @param {number} y
 * 돌릴 때 (angle · aim): 그림의 기준점은 발밑(땅)이라 그대로 돌리면 효과가 옆으로 비껴 간다 (시아의탑 위로 베기, 주인 2026-12-09).
 *  - center: true → (x, y) 가 효과 그림의 한가운데 (FX_CENTER), 그 둘레로 angle 만큼 돈다.
 *  - aim: 방향(라디안) → (x, y) 에서 그 방향으로 뻗는 효과 (베기 · 발톱 · 찌르기). 그림 가운데 높이의 선을 축으로 돌리고, 왼쪽을 보면 좌우를 뒤집어 거꾸로 서지 않게 한다.
 * @param {{ scale?: number, flip?: boolean, angle?: number, center?: boolean, aim?: number, depth?: number, loop?: boolean, alpha?: number, speed?: number, max?: number }} [o]
 * @returns {{ solid: any, glow: any, setPosition: (x: number, y: number) => void, destroy: () => void } | null}
 */
export function phaserFx(scene, name, x, y, o = {}) {
  const d = PIXELFX[name];
  const key = 'pfx-' + name;
  if (!d || !scene.textures.exists(key) || scene.textures.get(key).frameTotal < 2 * d.cols * d.rows) return null;
  const live = LIVE.get(scene) ?? 0;
  if (live >= (o.max ?? 40)) return null;
  const loop = o.loop ?? d.loop;
  const speed = o.speed ?? 1;
  for (const part of ['s', 'g']) {
    const ak = `${key}-${part}`;
    if (scene.anims.exists(ak)) continue;
    const off = part === 'g' ? d.rows * d.cols : 0;
    scene.anims.create({ key: ak, frames: Array.from({ length: d.frames }, (_, i) => ({ key, frame: off + i })), frameRate: d.fps, repeat: -1 });
  }
  const s = o.scale ?? 1;
  const c = FX_CENTER[name] ?? [0, 0];
  let ox = d.pivot[0], oy = d.pivot[1], flip = !!o.flip, angle = o.angle ?? 0;
  if (o.aim !== undefined) {
    const n = Math.atan2(Math.sin(o.aim), Math.cos(o.aim));
    flip = Math.abs(n) > Math.PI / 2;
    angle = flip ? n - Math.PI * Math.sign(n) : n;
    oy += c[1];
  } else if (o.center) {
    ox += c[0];
    oy += c[1];
  }
  const mk = (part) => {
    const sp = scene.add.sprite(x, y, key, part === 'g' ? d.rows * d.cols : 0);
    // Phaser 의 flipX 는 기준점이 아니라 그림 칸 안에서 좌우를 뒤집는다 → 뒤집으면 기준점도 거울 자리 (안 그러면 왼쪽을 볼 때 효과가 (칸 너비 - 2 × 기준점) 만큼 비껴 갔다)
    sp.setOrigin((flip ? d.w - ox : ox) / d.w, oy / d.h).setScale(s).setFlipX(flip).setRotation(angle).setAlpha(o.alpha ?? 1);
    if (o.depth !== undefined) sp.setDepth(o.depth + (part === 'g' ? 0.01 : 0));
    if (part === 'g') sp.setBlendMode(1); // ADD
    sp.play({ key: `${key}-${part}`, repeat: loop ? -1 : 0, timeScale: speed });
    return sp;
  };
  const solid = mk('s');
  const glow = mk('g');
  // 장면이 다시 시작되면 스프라이트는 Phaser 가 지운다 → 셈도 처음부터 (장면마다 한 번만 건다)
  if (!LIVE.has(scene)) scene.events.once('shutdown', () => LIVE.delete(scene));
  LIVE.set(scene, live + 1);
  let alive = true;
  const fx = {
    solid, glow,
    setPosition(nx, ny) { solid.setPosition(nx, ny); glow.setPosition(nx, ny); },
    destroy() {
      if (!alive) return;
      alive = false;
      LIVE.set(scene, Math.max(0, (LIVE.get(scene) ?? 1) - 1));
      solid.destroy();
      glow.destroy();
    },
  };
  if (!loop) {
    solid.once('animationcomplete', () => fx.destroy());
    if (d.fade) {
      const dur = (d.frames / d.fps) * 1000 / speed;
      scene.tweens.add({ targets: [solid, glow], alpha: 0, delay: dur * 0.7, duration: dur * 0.3 });
    }
  }
  return fx;
}
