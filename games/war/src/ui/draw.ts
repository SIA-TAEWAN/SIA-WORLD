/**
 * 캔버스 공용: 960×540 화면 맞추기 · 고정 틱 루프 · 캐릭터(옆모습 동작 시트 · 지도는 열두길 앞모습) · 진영 색 띠 · 배경.
 * 그림을 못 읽으면 동그라미 얼굴 같은 코드 그림으로 대신한다.
 */
import { ART, HERO_CELL, SIDE_CELL, SIDE_FEET, SIDE_STAND, bgBand, bgGround, bgUrl, heroUrl, img, propUrl, sideHand, sideUrl, tinted, type BgArt } from '../assets.ts';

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

/** 지도 말: 열두길 시트 한 칸. (x, y) = 발 가운데, h = 그릴 높이, row 0 앞 · 1 옆, col 0~4, flip = 왼쪽 보기. 시트가 없으면 동그라미 얼굴 */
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
  } else faceBlob(ctx, h);
  ctx.restore();
}

function faceBlob(ctx: CanvasRenderingContext2D, h: number): void {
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

/** 옆모습 시트의 1 칸 px 이 화면에서 몇 px 인지 (h = 예전 열두길 칸 높이 기준 — 서 있는 키 ≈ 0.964h 를 그대로 둔다) */
export const sideScale = (h: number): number => (h * 0.964) / SIDE_STAND;

/**
 * 옆모습 동작 시트 한 칸 (shared/images/side). (x, y) = 발 가운데, h = 크기 (예전 drawHero 와 같은 뜻: 서 있는 키 ≈ 0.964h),
 * frame = SF (0~9), flip = 왼쪽 보기. 시트가 없으면 동그라미 얼굴.
 */
export function drawSide(ctx: CanvasRenderingContext2D, id: string, x: number, y: number, h: number, frame: number, flip = false, alpha = 1): void {
  const im = img(sideUrl(id));
  ctx.save();
  ctx.globalAlpha *= alpha;
  ctx.translate(x, y);
  if (flip) ctx.scale(-1, 1);
  if (im) {
    const c = SIDE_CELL;
    const k = sideScale(h);
    ctx.drawImage(im, (frame % 5) * c, Math.floor(frame / 5) * c, c, c, -96 * k, -SIDE_FEET * k, c * k, c * k);
  } else faceBlob(ctx, h);
  ctx.restore();
}

/**
 * 총: 쏠 때는 뻗은 손으로 겨누고(몸 다음에 그림), 아니면 등에 멘다(몸보다 먼저 그림).
 * SpriteCook musket 그림을 (ax,ay)=개머리 → (bx,by)=총구 줄에 맞춰 놓는다 (손 끝 sideHand 기준 — 예전 코드 총과 같은 자리). 그림이 없으면 코드 총.
 */
export function drawMusket(ctx: CanvasRenderingContext2D, id: string, x: number, y: number, h: number, flip: boolean, aim: boolean): void {
  const k = sideScale(h);
  ctx.save();
  ctx.translate(x, y);
  if (flip) ctx.scale(-1, 1);
  ctx.lineCap = 'round';
  let ax: number, ay: number, bx: number, by: number;
  if (aim) {
    const [hx, hy] = sideHand(id);
    ax = (hx - 96 - 64) * k;
    ay = (hy - SIDE_FEET + 12) * k;
    bx = (hx - 96 + 24) * k;
    by = (hy - SIDE_FEET - 2) * k;
  } else {
    // 등에 멘 총 (몸 그림보다 먼저 그려 머리 뒤로 끝만 보인다)
    ax = 14 * k;
    ay = -46 * k;
    bx = -44 * k;
    by = -170 * k;
  }
  const gun = img(propUrl('musket'));
  if (gun) {
    // 그림의 총열 줄(y 27)을 개머리 → 총구 줄에 맞춘다. 길이는 코드 총보다 조금 길게 (개머리 판이 줄 밖으로 나온다)
    const M = ART.musket;
    const len = Math.hypot(bx - ax, by - ay);
    const sc = (len * 1.12) / M.w;
    ctx.translate(bx, by);
    ctx.rotate(Math.atan2(by - ay, bx - ax));
    // 등에 멘 총은 방아쇠가 위로 뒤집혀 보이지 않게 위아래를 바로잡는다
    if (!aim) ctx.scale(1, -1);
    ctx.drawImage(gun, -M.w * sc, -M.barrelY * sc, M.w * sc, M.h * sc);
    ctx.restore();
    return;
  }
  ctx.strokeStyle = INK;
  ctx.lineWidth = 3.6;
  ctx.beginPath();
  ctx.moveTo(ax, ay);
  ctx.lineTo(bx, by);
  ctx.stroke();
  const mx = ax + (bx - ax) * 0.42;
  const my = ay + (by - ay) * 0.42;
  ctx.lineWidth = 1.8;
  ctx.strokeStyle = '#A0693A';
  ctx.beginPath();
  ctx.moveTo(ax, ay);
  ctx.lineTo(mx, my);
  ctx.stroke();
  ctx.strokeStyle = '#6A6A78';
  ctx.beginPath();
  ctx.moveTo(mx, my);
  ctx.lineTo(bx, by);
  ctx.stroke();
  ctx.lineCap = 'butt';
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

/**
 * 작은 깃발 (진영 색): (x, y) = 깃대 아래, 깃대 높이 1.6 × size, 천 폭 = size, flip = 천이 왼쪽으로.
 * SpriteCook flag (흰 천 → 진영 색 multiply, 받침돌은 잘라 내고 깃대만)를 살짝 흔들어 그린다. 그림이 없으면 코드 깃발.
 */
export function drawFlag(ctx: CanvasRenderingContext2D, side: number, x: number, y: number, size: number, wave = 0, flip = false): void {
  const im = tinted('flag', TEAM[side], ART.flag.cloth);
  if (im) {
    const F = ART.flag;
    const cut = 150; // 받침돌 위까지만 (깃대 + 천)
    const sc = (size * 1.6) / cut;
    ctx.save();
    ctx.translate(x, y);
    if (flip) ctx.scale(-1, 1);
    ctx.rotate(wave * 0.035);
    ctx.drawImage(im, 0, 0, F.w, cut, -F.pole * sc, -cut * sc, F.w * sc, cut * sc);
    ctx.restore();
    return;
  }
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
 * 지역 배경 (1920×960, 좌우 이어짐): 그림 아래 맨땅 띠가 groundY 에서 시작하게 높이 hh 로 그리고, 옆으로 이어 붙인다.
 * 그림 아래(hh 밖)는 맨땅 띠 줄을 늘려 채운다. shiftX = 옆으로 흐르는 배경. 그림이 없으면 하늘 그라데이션 + 땅 색.
 */
export function drawBackdrop(ctx: CanvasRenderingContext2D, k: BgArt, groundY: number, hh = H, shiftX = 0, x0 = 0, x1 = W, sky: [string, string] = ['#4AA8FF', '#FFE9B8'], y1 = H): void {
  const im = img(bgUrl(k));
  if (im) {
    const iw = im.naturalWidth;
    const ih = im.naturalHeight;
    const dw = (iw * hh) / ih;
    const top = groundY - bgBand(k) * hh;
    // 가운데(480)에 그림 가운데가 오게, 양옆으로 이어 그린다
    const base = W / 2 - dw / 2 - (((shiftX % dw) + dw) % dw);
    let sx = base;
    while (sx > x0) sx -= dw;
    for (; sx < x1; sx += dw) {
      ctx.drawImage(im, 0, 0, iw, ih, sx, top, dw + 0.5, hh);
      // 그림 위(하늘)가 모자라면 맨 윗줄을 늘려 채운다
      if (top > 0) ctx.drawImage(im, 0, 0, iw, 4, sx, 0, dw + 0.5, top + 1);
      // 그림 아래가 모자라면(화면을 위로 올려 H 아래가 보일 때 포함) 맨 아랫줄을 늘려 채운다
      if (top + hh < y1) ctx.drawImage(im, 0, ih - 24, iw, 20, sx, top + hh - 1, dw + 0.5, y1 - top - hh + 1);
    }
    return;
  }
  const g = ctx.createLinearGradient(0, 0, 0, groundY);
  g.addColorStop(0, sky[0]);
  g.addColorStop(1, sky[1]);
  ctx.fillStyle = g;
  ctx.fillRect(x0, 0, x1 - x0, groundY);
  ctx.fillStyle = bgGround(k);
  ctx.fillRect(x0, groundY, x1 - x0, y1 - groundY);
}

/** 배경 그림이 준비됐나 (코드 땅 · 나무를 덜 그릴지) */
export const backdropReady = (k: BgArt): boolean => !!img(bgUrl(k));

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
  /** 이번 틱에 한 번 누른 것으로 (키보드 한 번 누르기) */
  tap(name: string): void {
    this.latched.add(name);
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
