// 판 위 연출: 과즙 방울 · 파편 · 반짝이 · 색종이 · 퍼지는 고리 · 번쩍임 · 테두리 빛 · 떠오르는 글자.
// 보이는 것만 다룬다 (물리 · 점수와 무관). 아이폰 Safari 60fps 를 위해 알갱이 · 고리는 미리 만든 칸을 돌려 쓰고 (상한 고정),
// 그림자 · 그라디언트 없이 채우기만 쓴다.
import { COLOR, css, FONT } from '../../../../shared/theme.js';
import { BOX_H, BOX_W } from '../rules.ts';
import fxUrl from '../../assets/art/fx.webp?url';

const PI2 = Math.PI * 2;
const INK = css(COLOR.outline);
const WHITE = css(COLOR.white);

/** 알갱이 상한 (한꺼번에 많이 합쳐져도 이 수를 넘지 않는다 — 넘으면 가장 오래된 칸부터 다시 쓴다) */
export const MAX_PARTS = 320;
export const MAX_RINGS = 24;
const MAX_TEXTS = 12;
/** 이 크기부터는 글자를 그림으로 구워 두고 그린다 (연쇄 · 수박 · 최고 기록 글자) */
const BAKE_SIZE = 36;
const MAX_LATER = 24;

const DOT = 0, SHARD = 1, STAR = 2, CONFETTI = 3, LEAF = 4;
interface Part { on: boolean; kind: number; x: number; y: number; vx: number; vy: number; g: number; l: number; d: number; z: number; col: string; rot: number; spin: number }
interface Ring { on: boolean; x: number; y: number; r0: number; r1: number; l: number; d: number; w: number; col: string; fill: boolean }
export interface TextOpts { tag?: string; speed?: number; /** 무지개색으로 돈다 */ rainbow?: boolean; /** 좌우로 까딱거린다 */ wob?: boolean }
interface Text extends TextOpts {
  s: string; x: number; y: number; size: number; col: string; l: number; age: number; speed: number;
  /** 미리 그려 둔 글자 그림 (테두리 + 속) · 그 논리 크기 · 그렸을 때의 무지개 단계 · 해상도 */
  cv: HTMLCanvasElement | null; w: number; h: number; hue: number; px: number;
}

/** 과즙 얼룩 상한 (합쳐진 자리 뒤에 잠깐 남는 그림) */
export const MAX_SPLATS = 12;
interface Splat { on: boolean; x: number; y: number; r: number; l: number; d: number; rot: number; col: string }

/**
 * 효과 그림 (assets/art/fx.webp, SpriteCook): 가로 4칸 — 과즙 얼룩 · 방울 · 반짝이 · 잎. 흰 조각에 과일 색을 곱해 입혀
 * 작은 캔버스로 구워 두고 그린다 (갈색 외곽선은 남는다). 못 불러오면 null → 예전처럼 원 · 마름모로 그린다.
 */
const SPLAT = 0, DROP = 1, SPARK = 2, LEAFART = 3, CELL = 160;
let sheet: HTMLImageElement | null = null;
let fxLoading: Promise<void> | null = null;
const tinted = new Map<string, HTMLCanvasElement>();
export function loadFxArt(): Promise<void> {
  if (typeof document === 'undefined') return Promise.resolve();
  fxLoading ??= new Promise<void>(res => {
    const im = new Image();
    im.onload = () => { sheet = im; res(); };
    im.onerror = () => res();
    im.src = fxUrl;
  });
  return fxLoading;
}
/** 조각 cell 을 색 col(CSS 색, '' = 그대로)로 물들인 size px 그림 */
function tint(cell: number, col: string, size: number): HTMLCanvasElement | null {
  if (!sheet) return null;
  const key = cell + ':' + size + ':' + col;
  let cv = tinted.get(key);
  if (cv) return cv;
  cv = document.createElement('canvas');
  cv.width = cv.height = size;
  const x = cv.getContext('2d');
  if (!x) return null;
  x.imageSmoothingQuality = 'high';
  x.drawImage(sheet, cell * CELL, 0, CELL, CELL, 0, 0, size, size);
  if (col) {
    x.globalCompositeOperation = 'multiply'; x.fillStyle = col; x.fillRect(0, 0, size, size);
    x.globalCompositeOperation = 'destination-in'; x.drawImage(sheet, cell * CELL, 0, CELL, CELL, 0, 0, size, size);
    // 과즙 얼룩은 과일보다 크게 늘려 그린다 → 갈색 외곽선이 굵고 뿌연 검은 줄로 보였다. 과일 색을 덧입혀 외곽선을 '짙은 과일 색'으로
    if (cell === SPLAT) { x.globalCompositeOperation = 'source-atop'; x.globalAlpha = 0.62; x.fillRect(0, 0, size, size); x.globalAlpha = 1; }
  }
  if (tinted.size > 80) tinted.clear();
  tinted.set(key, cv);
  return cv;
}

/** 공통 색(shared/theme.js COLOR 의 0xRRGGBB) → 'r,g,b' */
export const rgb = (n: number) => ((n >> 16) & 255) + ',' + ((n >> 8) & 255) + ',' + (n & 255);
const STAR_COLS = ['rgb(255,245,200)', css(COLOR.primary), 'rgb(255,179,200)'];
const CONFETTI_COLS = [css(COLOR.primary), css(COLOR.pink), css(COLOR.win), css(COLOR.teamA), 'rgb(255,179,200)'];
/** 'r,g,b' 를 흰색 쪽으로 t 만큼 밝게 */
function lighten(c: string, t: number) {
  const [r, g, b] = c.split(',').map(Number);
  return 'rgb(' + Math.round(r + (255 - r) * t) + ',' + Math.round(g + (255 - g) * t) + ',' + Math.round(b + (255 - b) * t) + ')';
}
/** 무지개 글자 색: 6프레임마다 한 칸씩 돈다 */
const rainbowAt = (age: number) => 'hsl(' + ((Math.floor(age / 6) * 47) % 360) + ',100%,72%)';
/** 살짝 넘쳤다 돌아오는 등장 (0→1) */
const backOut = (t: number) => { const u = t - 1; return 1 + 3.4 * u * u * u + 2.4 * u * u; };

export function createFx() {
  const parts: Part[] = Array.from({ length: MAX_PARTS }, () => ({ on: false, kind: DOT, x: 0, y: 0, vx: 0, vy: 0, g: 0, l: 0, d: 0, z: 0, col: '', rot: 0, spin: 0 }));
  const rings: Ring[] = Array.from({ length: MAX_RINGS }, () => ({ on: false, x: 0, y: 0, r0: 0, r1: 0, l: 0, d: 0, w: 0, col: '', fill: false }));
  const splats: Splat[] = Array.from({ length: MAX_SPLATS }, () => ({ on: false, x: 0, y: 0, r: 0, l: 0, d: 0, rot: 0, col: '' }));
  let pCur = 0, rCur = 0, sCur = 0, live = 0, liveRings = 0, liveSplats = 0;
  let texts: Text[] = [];
  let later: { t: number; fn: () => void }[] = [];
  /** 판 전체 번쩍임 · 테두리 빛 */
  let flashA = 0, flashCol = '255,255,255', glowA = 0, glowCol = rgb(COLOR.primary);

  function part(kind: number, x: number, y: number, vx: number, vy: number, g: number, d: number, z: number, col: string, spin = 0) {
    // 빈 칸을 찾고, 다 찼으면 차례대로 돌아가며 덮어쓴다
    if (live < MAX_PARTS) { while (parts[pCur].on) pCur = (pCur + 1) % MAX_PARTS; live++; }
    const p = parts[pCur];
    pCur = (pCur + 1) % MAX_PARTS;
    p.on = true; p.kind = kind; p.x = x; p.y = y; p.vx = vx; p.vy = vy; p.g = g; p.l = 1; p.d = d; p.z = z; p.col = col; p.rot = Math.random() * PI2; p.spin = spin;
  }

  /** 퍼지는 고리 (fill = 속을 채운 번쩍임) */
  function ring(X: number, Y: number, r0: number, r1: number, c: string, w = 4, frames = 22, fill = false) {
    if (liveRings < MAX_RINGS) { while (rings[rCur].on) rCur = (rCur + 1) % MAX_RINGS; liveRings++; }
    const q = rings[rCur];
    rCur = (rCur + 1) % MAX_RINGS;
    q.on = true; q.x = X; q.y = Y; q.r0 = r0; q.r1 = r1; q.l = 1; q.d = 1 / frames; q.w = w; q.col = 'rgb(' + c + ')'; q.fill = fill;
  }

  /** 과즙: 색 c('r,g,b') 방울 n 개가 반지름 r 인 과일에서 튄다 */
  function juice(c: string, X: number, Y: number, n: number, r: number) {
    const col = 'rgb(' + c + ')';
    for (let i = 0; i < n; i++) {
      const a = Math.random() * PI2, sp = (1 + Math.random() * 2.6) * (0.6 + r / 60);
      part(DOT, X + Math.cos(a) * r * 0.5, Y + Math.sin(a) * r * 0.5, Math.cos(a) * sp, Math.sin(a) * sp - 1.2, 0.16, 0.028 + Math.random() * 0.02, 2 + Math.random() * 3 + r * 0.04, col);
    }
  }
  /** 합치기 한 번: 과즙 방울 + 밝은 파편 줄기 + 과일 색 고리 + 짧은 흰 번쩍임. 단계(level 1~11)가 높을수록 크게 */
  function burst(c: string, X: number, Y: number, r: number, level: number) {
    juice(c, X, Y, Math.round(7 + level * 1.4), r);
    const light = lighten(c, 0.55), n = Math.round(4 + level * 0.7);
    const a0 = Math.random() * PI2;
    for (let i = 0; i < n; i++) {
      // 파편은 고르게 둘러 튄다
      const a = a0 + (i / n) * PI2 + (Math.random() - 0.5) * 0.5, sp = (2.6 + Math.random() * 2.2) * (0.7 + r / 70);
      part(SHARD, X + Math.cos(a) * r * 0.7, Y + Math.sin(a) * r * 0.7, Math.cos(a) * sp, Math.sin(a) * sp, 0.05, 0.05 + Math.random() * 0.025, 3 + r * 0.07, light);
    }
    ring(X, Y, r * 0.55, r * 1.25, '255,255,255', 0, 9, true);
    ring(X, Y, r * 0.8, r * 1.7 + 8, c, 3 + level * 0.35, 18 + level);
    if (level >= 6) ring(X, Y, r * 0.5, r * 2.2 + 12, '255,255,255', 2, 24 + level);
    if (sheet) {
      // 그림이 있을 때: 과일 뒤 벽에 과일 색 과즙 얼룩이 퍼졌다 스러지고, 잎이 몇 장 날린다
      // 빈 칸, 다 찼으면 차례대로 덮어쓴다
      let i = splats.findIndex(q => !q.on);
      if (i < 0) { i = sCur; sCur = (sCur + 1) % MAX_SPLATS; } else liveSplats++;
      const q = splats[i];
      q.on = true; q.x = X; q.y = Y; q.r = r; q.l = 1; q.d = 1 / (26 + level * 2); q.rot = Math.random() * PI2; q.col = 'rgb(' + c + ')';
      const leaves = level >= 3 ? Math.min(4, 1 + Math.floor(level / 3)) : 0;
      for (let i = 0; i < leaves; i++) {
        const a = -Math.PI / 2 + (Math.random() - 0.5) * 2.6, sp = (1.6 + Math.random() * 2) * (0.7 + r / 80);
        part(LEAF, X + Math.cos(a) * r * 0.6, Y + Math.sin(a) * r * 0.6, Math.cos(a) * sp, Math.sin(a) * sp - 1, 0.07, 0.016 + Math.random() * 0.008, 5 + r * 0.05, '', (Math.random() - 0.5) * 0.3);
      }
    }
  }
  /** 내려앉는 먼지: 반지름 r 인 과일의 바닥(X, Y)에서 양옆으로 낮게 퍼지는 옅은 방울 몇 개 */
  function dust(X: number, Y: number, r: number) {
    const n = r > 40 ? 8 : 6;
    for (let i = 0; i < n; i++) {
      const side = i % 2 ? 1 : -1, sp = (0.8 + Math.random() * 1.6) * (0.7 + r / 60);
      part(DOT, X + side * r * (0.3 + Math.random() * 0.5), Y - 1, side * sp, -0.5 - Math.random() * 0.9, 0.05, 0.045 + Math.random() * 0.03, 1.6 + Math.random() * 1.6, 'rgb(255,250,235)');
    }
  }
  /** 반짝이 (수박 · 최고 기록 · 연쇄 문턱) */
  function sparkle(X: number, Y: number, n: number, power = 1) {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * PI2, sp = (1 + Math.random() * 4) * power;
      part(STAR, X, Y, Math.cos(a) * sp, Math.sin(a) * sp, 0.03, 0.012 + Math.random() * 0.01, 3 + Math.random() * 4, STAR_COLS[i % 3]);
    }
  }
  /** 색종이: (X, Y) 에서 위로 뿜어져 흩날린다 */
  function confetti(X: number, Y: number, n: number, power = 1) {
    for (let i = 0; i < n; i++) {
      const a = -Math.PI / 2 + (Math.random() - 0.5) * 2.2, sp = (3 + Math.random() * 5) * power;
      part(CONFETTI, X, Y, Math.cos(a) * sp, Math.sin(a) * sp, 0.12, 0.009 + Math.random() * 0.006, 3 + Math.random() * 3, CONFETTI_COLS[i % CONFETTI_COLS.length], (Math.random() - 0.5) * 0.5);
    }
  }
  /** 판 전체가 한 번 번쩍 (a 0~1) */
  function flash(c: string, a: number) { if (a >= flashA) { flashA = a; flashCol = c; } }
  /** 상자 테두리가 빛난다 (연쇄가 이어지는 동안 덧칠해 유지) */
  function glow(c: string, a: number) { if (a >= glowA * 0.8) { glowA = Math.max(glowA, a); glowCol = c; } }
  /** frames 프레임(60분의 1초) 뒤에 이어지는 연출 */
  function after(frames: number, fn: () => void) { if (later.length < MAX_LATER) later.push({ t: frames, fn }); }

  /** 다 쓴 글자 그림은 다음 글자가 다시 쓴다 (늘 false: filter 안에서 쓰기 좋게) */
  const spare: HTMLCanvasElement[] = [];
  function free(t: Text): false { if (t.cv && spare.length < MAX_TEXTS) spare.push(t.cv); t.cv = null; return false; }
  /**
   * 글자를 작은 캔버스에 한 번만 그려 둔다. 두꺼운 테두리의 큰 글자를 돌리거나 늘여 바로 그리면 프레임마다 글자 모양을 새로 구워
   * (그래픽 가속 없는 Chromium 에서) 프레임이 반으로 떨어졌다 — 그림으로 두면 커지기 · 까딱임이 그림 한 장 그리기 값이다.
   * 무지개 글자만 6프레임마다 색을 바꿔 다시 그린다.
   */
  function bake(t: Text, x: CanvasRenderingContext2D, px: number) {
    const hue = t.rainbow ? Math.floor(t.age / 6) : 0;
    if (t.cv && t.hue === hue && t.px === px) return;
    const font = Math.round(t.size) + 'px ' + FONT, lw = Math.max(3, t.size * 0.18);
    // 다시 구울 때마다 크기를 다시 잰다 (그사이 화면 크기가 바뀌었거나 글꼴이 늦게 실렸어도 잘리지 않게)
    x.font = font;
    t.w = Math.ceil(x.measureText(t.s).width + lw * 2 + 4); t.h = Math.ceil(t.size * 1.5 + lw); t.px = px;
    t.cv ??= spare.pop() ?? document.createElement('canvas');
    const cw = Math.ceil(t.w * px), ch = Math.ceil(t.h * px);
    if (t.cv.width !== cw || t.cv.height !== ch) { t.cv.width = cw; t.cv.height = ch; }
    t.hue = hue;
    const c = t.cv.getContext('2d')!;
    c.setTransform(px, 0, 0, px, 0, 0);
    c.clearRect(0, 0, t.w, t.h);
    c.font = font; c.textAlign = 'center'; c.textBaseline = 'middle'; c.lineJoin = 'round';
    c.strokeStyle = INK; c.lineWidth = lw; c.strokeText(t.s, t.w / 2, t.h / 2);
    c.fillStyle = t.rainbow ? rainbowAt(t.age) : t.col; c.fillText(t.s, t.w / 2, t.h / 2);
  }

  function text(s: string, X: number, Y: number, size: number, col = WHITE, tag?: string, speed = 1, o: TextOpts = {}) {
    if (tag) texts = texts.filter(t => t.tag !== tag || free(t));
    if (texts.length >= MAX_TEXTS) {
      // 꽉 차면 가장 오래된 점수 글자부터 뺀다 (오래 떠 있는 '최고 기록!' · 수박 · 연쇄 글자는 남긴다)
      const i = texts.findIndex(t => !t.tag);
      free(texts.splice(i < 0 ? 0 : i, 1)[0]);
    }
    texts.push({ ...o, s, x: X, y: Y, size, col, l: 1, age: 0, tag, speed, cv: null, w: 0, h: 0, hue: -1, px: 0 });
  }

  /** 과일 아래(상자 바탕 바로 위)에 그리는 것: 과즙 얼룩. 그림이 없으면 아무것도 없다 */
  function drawUnder(x: CanvasRenderingContext2D, k: number) {
    if (!liveSplats) return;
    for (const q of splats) {
      if (!q.on) continue;
      q.l -= q.d * k;
      const im = q.l > 0 ? tint(SPLAT, q.col, CELL) : null;
      if (!im) { q.on = false; liveSplats--; continue; }
      // 빠르게 퍼지고(처음 20%) 천천히 옅어진다
      const t = 1 - q.l, grow = Math.min(1, t / 0.2), R = q.r * (1.1 + 0.75 * (1 - (1 - grow) * (1 - grow)));
      x.save(); x.translate(q.x, q.y); x.rotate(q.rot);
      x.globalAlpha = Math.min(1, q.l * 1.6) * 0.7;
      x.drawImage(im, -R, -R, R * 2, R * 2);
      x.restore();
    }
    x.globalAlpha = 1;
  }

  function draw(x: CanvasRenderingContext2D, k: number) {
    if (later.length) {
      const due: (() => void)[] = [];
      later = later.filter(e => (e.t -= k) > 0 || (due.push(e.fn), false));
      for (const fn of due) fn();
    }
    // 테두리 빛 · 번쩍임 (과일 위, 알갱이 아래)
    if (glowA > 0.01) {
      x.strokeStyle = 'rgb(' + glowCol + ')';
      // 바깥이 진하고 안으로 옅어지게 두 겹 (그라디언트 대신)
      x.globalAlpha = glowA * 0.5; x.lineWidth = 5; x.strokeRect(2.5, 2.5, BOX_W - 5, BOX_H - 5);
      x.globalAlpha = glowA * 0.18; x.lineWidth = 13; x.strokeRect(6.5, 6.5, BOX_W - 13, BOX_H - 13);
      glowA *= Math.pow(0.955, k);
    } else glowA = 0;
    if (flashA > 0.01) {
      x.globalAlpha = flashA; x.fillStyle = 'rgb(' + flashCol + ')'; x.fillRect(0, 0, BOX_W, BOX_H);
      flashA *= Math.pow(0.8, k);
    } else flashA = 0;

    if (liveRings) {
      for (const q of rings) {
        if (!q.on) continue;
        q.l -= q.d * k;
        if (q.l <= 0) { q.on = false; liveRings--; continue; }
        const t = 1 - q.l, e = 1 - (1 - t) * (1 - t), R = q.r0 + (q.r1 - q.r0) * e;
        x.beginPath(); x.arc(q.x, q.y, R, 0, PI2);
        if (q.fill) { x.globalAlpha = q.l * q.l * 0.6; x.fillStyle = q.col; x.fill(); }
        else { x.globalAlpha = q.l * 0.85; x.strokeStyle = q.col; x.lineWidth = Math.max(0.8, q.w * q.l); x.stroke(); }
      }
    }

    if (live) {
      const drag = Math.pow(0.97, k);
      let stars = 0;
      for (const p of parts) {
        if (!p.on) continue;
        p.l -= p.d * k;
        if (p.l <= 0 || p.y > BOX_H + 30) { p.on = false; live--; continue; }
        p.vy += p.g * k; p.x += p.vx * k; p.y += p.vy * k; p.vx *= drag; p.rot += p.spin * k;
        if (p.kind === STAR) { stars++; continue; }
        x.globalAlpha = Math.min(1, p.l * 1.4) * 0.92;
        x.fillStyle = p.col;
        if (p.kind === LEAF) {
          const im = tint(LEAFART, '', 48);
          if (im) { x.save(); x.translate(p.x, p.y); x.rotate(p.rot); x.drawImage(im, -p.z, -p.z, p.z * 2, p.z * 2); x.restore(); }
        } else if (p.kind === DOT) {
          // 큰 방울은 그림(날아가는 쪽이 둥근 머리), 작은 것 · 그림이 없을 때는 점
          const z = Math.max(0.5, p.z * (0.4 + p.l * 0.6)), im = z >= 2.4 ? tint(DROP, p.col, 48) : null;
          if (im) { const R = z * 1.7; x.save(); x.translate(p.x, p.y); x.rotate(Math.atan2(p.vy, p.vx) - Math.PI / 2); x.drawImage(im, -R, -R, R * 2, R * 2); x.restore(); }
          else { x.beginPath(); x.arc(p.x, p.y, z, 0, PI2); x.fill(); }
        } else if (p.kind === SHARD) {
          // 날아가는 쪽으로 길쭉한 물방울 줄기
          const v = Math.hypot(p.vx, p.vy) || 1, ux = p.vx / v, uy = p.vy / v, len = p.z * (1.2 + v * 0.5) * p.l, w = p.z * 0.4 * p.l;
          x.beginPath(); x.moveTo(p.x + ux * len, p.y + uy * len); x.lineTo(p.x - uy * w, p.y + ux * w); x.lineTo(p.x - ux * len * 0.4, p.y - uy * len * 0.4); x.lineTo(p.x + uy * w, p.y - ux * w); x.closePath(); x.fill();
        } else {
          // 색종이: 뒤집히며 떨어지는 네모
          const c = Math.cos(p.rot), s = Math.sin(p.rot), hw = p.z, hh = p.z * 0.55 * Math.abs(Math.cos(p.rot * 1.7 + p.z));
          x.beginPath(); x.moveTo(p.x - c * hw + s * hh, p.y - s * hw - c * hh); x.lineTo(p.x + c * hw + s * hh, p.y + s * hw - c * hh); x.lineTo(p.x + c * hw - s * hh, p.y + s * hw + c * hh); x.lineTo(p.x - c * hw - s * hh, p.y - s * hw + c * hh); x.closePath(); x.fill();
        }
      }
      if (stars) {
        // 반짝이는 한 번에 모아서 밝게 겹쳐 그린다 (합성 방식을 알갱이마다 바꾸지 않게)
        x.globalCompositeOperation = 'lighter';
        for (const p of parts) {
          if (!p.on || p.kind !== STAR) continue;
          x.globalAlpha = Math.min(1, p.l * 1.4) * 0.85;
          x.fillStyle = p.col;
          const z = p.z * Math.sin(Math.max(0, p.l) * Math.PI), q = z * 0.25;
          const im = z >= 3 ? tint(SPARK, p.col, 48) : null;
          if (im) { x.globalCompositeOperation = 'source-over'; x.drawImage(im, p.x - z * 1.5, p.y - z * 1.5, z * 3, z * 3); x.globalCompositeOperation = 'lighter'; continue; }
          x.beginPath(); x.moveTo(p.x, p.y - z); x.lineTo(p.x + q, p.y - q); x.lineTo(p.x + z, p.y); x.lineTo(p.x + q, p.y + q); x.lineTo(p.x, p.y + z); x.lineTo(p.x - q, p.y + q); x.lineTo(p.x - z, p.y); x.lineTo(p.x - q, p.y - q); x.closePath(); x.fill();
        }
        x.globalCompositeOperation = 'source-over';
      }
    }
    x.globalAlpha = 1;

    if (texts.length) {
      texts = texts.filter(t => t.l > 0 || free(t));
      // 캔버스 한 칸이 화면 몇 px 인지 (글자 그림을 그 해상도로 굽는다). 시험용 가짜 캔버스에서는 1
      const px = Math.min(4, (x.getTransform?.()?.a as number | undefined) || 1);
      for (const t of texts) {
        t.l -= 0.016 * k * t.speed; t.age += k;
        t.y -= 0.5 * k;
        // 등장: 작게 시작해 살짝 넘쳤다 제 크기로 (8프레임)
        const pop = t.age < 8 ? 0.45 + 0.55 * backOut(t.age / 8) : 1;
        x.globalAlpha = Math.max(0, Math.min(1, t.l * 2.5));
        if (t.size < BAKE_SIZE || typeof document === 'undefined') {
          // 작은 글자(+점수)는 바로 그린다: 한꺼번에 여러 개가 생겨도 그림을 굽느라 멈칫하지 않게
          const size = Math.round(t.size * pop);
          x.font = size + 'px ' + FONT; x.textAlign = 'center'; x.textBaseline = 'middle'; x.lineJoin = 'round';
          x.strokeStyle = INK; x.lineWidth = Math.max(3, size * 0.18); x.strokeText(t.s, t.x, t.y);
          x.fillStyle = t.rainbow ? rainbowAt(t.age) : t.col; x.fillText(t.s, t.x, t.y);
          continue;
        }
        bake(t, x, px);
        if (t.wob) {
          x.save(); x.translate(t.x, t.y); x.rotate(Math.sin(t.age * 0.22) * 0.06 * Math.min(1, t.l * 2));
          x.drawImage(t.cv!, (-t.w / 2) * pop, (-t.h / 2) * pop, t.w * pop, t.h * pop);
          x.restore();
        } else x.drawImage(t.cv!, t.x - (t.w / 2) * pop, t.y - (t.h / 2) * pop, t.w * pop, t.h * pop);
      }
      x.globalAlpha = 1;
    }
  }
  const busy = () => live > 0 || liveRings > 0 || liveSplats > 0 || texts.length > 0 || later.length > 0 || flashA > 0 || glowA > 0;
  function clear() {
    for (const p of parts) p.on = false;
    for (const q of rings) q.on = false;
    for (const q of splats) q.on = false;
    live = 0; liveRings = 0; liveSplats = 0; for (const t of texts) free(t); texts = []; later = []; flashA = 0; glowA = 0;
  }
  return { juice, burst, dust, sparkle, confetti, ring, flash, glow, after, text, draw, drawUnder, busy, clear, get texts() { return texts; }, get count() { return live; }, get ringCount() { return liveRings; } };
}
