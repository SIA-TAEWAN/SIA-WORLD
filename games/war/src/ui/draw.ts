/**
 * 캔버스 공용: 960×540 화면 맞추기 · 고정 틱 루프 · 캐릭터(열두길 시트) · 진영 색 띠 · 배경.
 * 그림을 못 읽으면 동그라미 얼굴 같은 코드 그림으로 대신한다.
 */
import { HERO_CELL, heroUrl, img, bgUrl, type BgArt } from '../assets.ts';

export const W = 960;
export const H = 540;
/** 진영 색 (DESIGN.md --team-a / --team-b): 0 청군 · 1 홍군 */
export const TEAM = ['#3D8BFF', '#FF4D6D'] as const;
export const TEAM_DARK = ['#1F5FC0', '#C42A47'] as const;
export const TEAM_SOFT = ['#A9CCFF', '#FFB8C6'] as const;
export const INK = '#2A1A10';
export const FONT = "'Jua', 'Apple SD Gothic Neo', 'Malgun Gothic', system-ui, sans-serif";

export interface View { s: number; ox: number; oy: number; dpr: number; cw: number; ch: number }

/** 캔버스를 창에 맞추고 960×540 을 가운데 (top/bottom = 위아래 비울 CSS px) */
export function fitCanvas(cv: HTMLCanvasElement, top = 0, bottom = 0): View {
  const cw = window.innerWidth;
  const ch = window.innerHeight;
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const avail = Math.max(100, ch - top - bottom);
  const s = Math.min(cw / W, avail / H);
  const pw = Math.round(cw * dpr);
  const ph = Math.round(ch * dpr);
  if (cv.width !== pw || cv.height !== ph) { cv.width = pw; cv.height = ph; }
  cv.style.width = cw + 'px';
  cv.style.height = ch + 'px';
  return { s, ox: (cw - W * s) / 2, oy: top + (avail - H * s) / 2, dpr, cw, ch };
}
/** 화면 좌표 → 세계 좌표 (960×540) */
export const toWorld = (v: View, cx: number, cy: number) => ({ x: (cx - v.ox) / v.s, y: (cy - v.oy) / v.s });

export function beginFrame(ctx: CanvasRenderingContext2D, v: View, fill = '#2A1A10'): void {
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.fillStyle = fill;
  ctx.fillRect(0, 0, ctx.canvas.width, ctx.canvas.height);
  ctx.setTransform(v.dpr * v.s, 0, 0, v.dpr * v.s, v.dpr * v.ox, v.dpr * v.oy);
}

/** 1초 60틱 고정 루프: 프레임 시간을 모아 틱으로 (한 번에 최대 0.25초) */
export class Ticker {
  private raf = 0;
  private last = 0;
  private acc = 0;
  running = false;
  constructor(private tick: () => void, private draw: (dt: number) => void) {}
  start(): void {
    if (this.raf) return;
    this.last = performance.now();
    const loop = (now: number) => {
      const dt = Math.min(0.25, (now - this.last) / 1000);
      this.last = now;
      if (this.running) {
        this.acc += dt;
        while (this.acc >= 1 / 60) { this.acc -= 1 / 60; this.tick(); if (!this.running) { this.acc = 0; break; } }
      }
      this.draw(dt);
      this.raf = requestAnimationFrame(loop);
    };
    this.raf = requestAnimationFrame(loop);
  }
  stop(): void {
    cancelAnimationFrame(this.raf);
    this.raf = 0;
    this.running = false;
  }
}

/**
 * 캐릭터 한 칸 그리기. (x, y) = 발 가운데, h = 그릴 높이, row 0 앞 · 1 옆(오른쪽), col 0~4, flip = 왼쪽 보기.
 * 시트가 없으면 동그라미 얼굴.
 */
export function drawHero(ctx: CanvasRenderingContext2D, id: string, x: number, y: number, h: number, row: number, col: number, flip = false, alpha = 1): void {
  const im = img(heroUrl(id));
  ctx.save();
  ctx.globalAlpha *= alpha;
  ctx.translate(x, y);
  if (flip) ctx.scale(-1, 1);
  if (im) {
    const c = HERO_CELL;
    // 칸 아래쪽에 여백이 조금 있다 → 발이 y 에 오게 살짝 내림
    ctx.drawImage(im, col * c, row * c, c, c, -h / 2, -h * 0.96, h, h);
  } else {
    ctx.fillStyle = '#FFE9B8';
    ctx.strokeStyle = INK;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(0, -h * 0.55, h * 0.3, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = INK;
    ctx.fillRect(h * 0.08, -h * 0.6, 2, 3);
  }
  ctx.restore();
}

/** 진영 색 띠 (몸통에 두르는 띠): (x, y) = 발, h = 캐릭터 높이 */
export function drawBand(ctx: CanvasRenderingContext2D, side: number, x: number, y: number, h: number, flip = false): void {
  const w = h * 0.42;
  const by = y - h * 0.36;
  ctx.save();
  ctx.translate(x, by);
  ctx.rotate(flip ? 0.25 : -0.25);
  ctx.fillStyle = TEAM[side];
  ctx.strokeStyle = INK;
  ctx.lineWidth = 1.4;
  ctx.fillRect(-w / 2, -h * 0.05, w, h * 0.1);
  ctx.strokeRect(-w / 2, -h * 0.05, w, h * 0.1);
  ctx.restore();
}

/** 작은 깃발 (진영 색) */
export function drawFlag(ctx: CanvasRenderingContext2D, side: number, x: number, y: number, size: number, wave = 0, flip = false): void {
  const d = flip ? -1 : 1;
  ctx.strokeStyle = INK;
  ctx.lineWidth = Math.max(1.5, size * 0.08);
  ctx.beginPath();
  ctx.moveTo(x, y);
  ctx.lineTo(x, y - size * 1.6);
  ctx.stroke();
  ctx.fillStyle = TEAM[side];
  ctx.beginPath();
  const top = y - size * 1.6;
  ctx.moveTo(x, top);
  ctx.quadraticCurveTo(x + d * size * 0.5, top + size * 0.1 + wave * 3, x + d * size, top + size * 0.15);
  ctx.lineTo(x + d * size, top + size * 0.65);
  ctx.quadraticCurveTo(x + d * size * 0.5, top + size * 0.6 - wave * 3, x, top + size * 0.7);
  ctx.closePath();
  ctx.fill();
  ctx.lineWidth = Math.max(1, size * 0.06);
  ctx.stroke();
}

/** 960 밖으로 보이는 폭 (넓은 화면의 양옆, 세계 px) */
export const sideExtra = (v: View): number => Math.max(0, v.ox / v.s);

/**
 * 배경 그림을 (x0,0)-(x1,hh) 에 꽉 차게 (비율 유지, 위아래를 잘라냄). shiftX = 옆으로 흐르는 배경 (이어 그리기). 없으면 하늘 그라데이션
 */
export function drawBackdrop(ctx: CanvasRenderingContext2D, k: BgArt, hh: number, shiftX = 0, sky: [string, string] = ['#4AA8FF', '#FFE9B8'], x0 = 0, x1 = W): void {
  const im = img(bgUrl(k));
  const w = x1 - x0;
  if (im) {
    const sw = im.naturalWidth;
    const sh = Math.min(im.naturalHeight, (sw * hh) / w);
    if (shiftX) {
      const off = ((shiftX % w) + w) % w;
      ctx.drawImage(im, 0, 0, sw, sh, x0 - off, 0, w, hh);
      ctx.drawImage(im, 0, 0, sw, sh, x0 + w - off, 0, w, hh);
    } else ctx.drawImage(im, 0, 0, sw, sh, x0, 0, w, hh);
    return;
  }
  const g = ctx.createLinearGradient(0, 0, 0, hh);
  g.addColorStop(0, sky[0]);
  g.addColorStop(1, sky[1]);
  ctx.fillStyle = g;
  ctx.fillRect(x0, 0, w, hh);
}

/** 외곽선 글자 */
export function outlineText(ctx: CanvasRenderingContext2D, t: string, x: number, y: number, size: number, fill = '#fff', align: CanvasTextAlign = 'center'): void {
  ctx.font = `${size}px ${FONT}`;
  ctx.textAlign = align;
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  ctx.lineWidth = Math.max(2, size * 0.18);
  ctx.strokeStyle = INK;
  ctx.strokeText(t, x, y);
  ctx.fillStyle = fill;
  ctx.fillText(t, x, y);
}

export function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

/**
 * 화면 버튼 누르기: 누르는 동안 켜짐 + 짧게 톡 눌러도 한 틱은 켜지게 (latch). 손가락마다 따로.
 */
export class Pad {
  private held = new Map<number, string>();
  private latched = new Set<string>();
  keys = new Set<string>();
  private off: (() => void)[] = [];
  bind(el: HTMLElement, name: string, onDown?: () => void): void {
    const down = (e: PointerEvent) => {
      e.preventDefault();
      this.held.set(e.pointerId, name);
      this.latched.add(name);
      try { el.setPointerCapture(e.pointerId); } catch { /* 그대로 */ }
      el.classList.add('on');
      onDown?.();
    };
    const up = (e: PointerEvent) => {
      if (this.held.get(e.pointerId) !== name) return;
      this.held.delete(e.pointerId);
      if (![...this.held.values()].includes(name)) el.classList.remove('on');
    };
    el.addEventListener('pointerdown', down);
    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', up);
    el.addEventListener('lostpointercapture', up);
    el.addEventListener('contextmenu', e => e.preventDefault());
    this.off.push(() => {
      el.removeEventListener('pointerdown', down);
      el.removeEventListener('pointerup', up);
      el.removeEventListener('pointercancel', up);
      el.removeEventListener('lostpointercapture', up);
      el.classList.remove('on');
    });
  }
  /** 지금 켜졌나 (누르는 중 · 키 · 이번 틱에 톡 눌렀음) */
  on(name: string): boolean {
    return this.keys.has(name) || this.latched.has(name) || [...this.held.values()].includes(name);
  }
  /** 틱 하나를 쓴 뒤 */
  consumed(): void {
    this.latched.clear();
  }
  clear(): void {
    this.held.clear();
    this.latched.clear();
    this.keys.clear();
  }
  dispose(): void {
    this.off.forEach(f => f());
    this.off = [];
    this.clear();
  }
}
