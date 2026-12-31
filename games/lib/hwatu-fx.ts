/**
 * 화투 테이블 이펙트 (시아맞고 · 시아고스톱): 찰싹 · 쪽 · 따닥 · 뻑 먹기 · 폭탄 · 피 빼앗기 · 먹기 · 컷인 뒤의 꽃잎.
 * 테이블(Phaser)은 상태가 올 때마다 지우고 새로 그리므로, 그 안에 그린 이펙트는 도중에 끊긴다
 * → 화면 위 얇은 층(#hw-fx)에 따로 그린다: 알갱이 · 고리는 2D 캔버스 하나, 글자는 DOM. 움직이는 것이 있을 때만 돈다.
 * 움직임 줄이기 설정이면 글자만 움직임 없이 잠깐 보인다.
 */
import { tc } from './cards.ts';

export type FxTone = 'primary' | 'pink' | 'white' | 'win' | 'teamA' | 'accent';
type Shape = 'star' | 'petal' | 'dust' | 'spark';

const calm = () => typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
/** 한 번에 살아 있는 알갱이 수 (저사양 폰에서 끊기지 않게) */
const MAX_BITS = 260;

interface Bit {
  shape: Shape;
  x: number;
  y: number;
  vx: number;
  vy: number;
  g: number;
  drag: number;
  rot: number;
  vr: number;
  size: number;
  color: string;
  born: number;
  life: number;
}
interface Ring {
  x: number;
  y: number;
  r: number;
  w: number;
  color: string;
  born: number;
  life: number;
}

let host: HTMLElement | null = null;
let canvas: HTMLCanvasElement | null = null;
let g2: CanvasRenderingContext2D | null = null;
let raf = 0;
let last = 0;
let bits: Bit[] = [];
let rings: Ring[] = [];
const timers = new Set<ReturnType<typeof setTimeout>>();

function layer(): HTMLElement {
  if (host?.isConnected) return host;
  host = document.createElement('div');
  host.id = 'hw-fx';
  host.setAttribute('aria-hidden', 'true');
  canvas = document.createElement('canvas');
  host.append(canvas);
  document.body.append(host);
  g2 = canvas.getContext('2d');
  return host;
}

function kick() {
  if (raf) return;
  last = performance.now();
  raf = requestAnimationFrame(step);
}

function starPath(c: CanvasRenderingContext2D, r: number) {
  c.beginPath();
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * Math.PI * 2 - Math.PI / 2;
    const k = i % 2 ? r * 0.45 : r;
    c.lineTo(Math.cos(a) * k, Math.sin(a) * k);
  }
  c.closePath();
}

function step(now: number) {
  raf = 0;
  const c = g2;
  if (!c || !canvas) return;
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const W = Math.round(innerWidth * dpr);
  const H = Math.round(innerHeight * dpr);
  if (canvas.width !== W || canvas.height !== H) {
    canvas.width = W;
    canvas.height = H;
  }
  c.setTransform(dpr, 0, 0, dpr, 0, 0);
  c.clearRect(0, 0, innerWidth, innerHeight);
  const dt = Math.min(0.05, Math.max(0, now - last) / 1000);
  last = now;
  bits = bits.filter((b) => now - b.born < b.life);
  rings = rings.filter((r) => now - r.born < r.life);
  const line = tc('outline');
  for (const r of rings) {
    const p = Math.max(0, (now - r.born) / r.life);
    if (now < r.born) continue;
    const e = 1 - Math.pow(1 - p, 3);
    c.globalAlpha = 1 - p;
    c.lineWidth = Math.max(1, r.w * (1 - p * 0.7));
    c.strokeStyle = r.color;
    c.beginPath();
    c.arc(r.x, r.y, r.r * (0.25 + 0.75 * e), 0, Math.PI * 2);
    c.stroke();
  }
  for (const b of bits) {
    if (now < b.born) continue;
    const p = (now - b.born) / b.life;
    const k = Math.pow(b.drag, dt * 60);
    b.vx *= k;
    b.vy = b.vy * k + b.g * dt;
    b.x += b.vx * dt;
    b.y += b.vy * dt;
    b.rot += b.vr * dt;
    c.save();
    c.translate(b.x, b.y);
    c.rotate(b.rot);
    c.globalAlpha = p < 0.65 ? 1 : (1 - p) / 0.35;
    c.fillStyle = b.color;
    const s = b.size * (b.shape === 'dust' ? 1 + p : p < 0.12 ? p / 0.12 : 1);
    if (b.shape === 'star') {
      starPath(c, s);
      c.lineWidth = 2;
      c.strokeStyle = line;
      c.stroke();
      c.fill();
    } else if (b.shape === 'petal') {
      // 꽃잎: 끝이 뾰족한 타원 두 겹
      c.beginPath();
      c.moveTo(0, -s);
      c.quadraticCurveTo(s * 0.85, -s * 0.2, 0, s);
      c.quadraticCurveTo(-s * 0.85, -s * 0.2, 0, -s);
      c.lineWidth = 1.5;
      c.strokeStyle = line;
      c.stroke();
      c.fill();
    } else if (b.shape === 'dust') {
      c.globalAlpha *= 0.7 * (1 - p);
      c.beginPath();
      c.arc(0, 0, s, 0, Math.PI * 2);
      c.fill();
    } else {
      // 불꽃: 날아가는 방향으로 길쭉한 선
      c.rotate(Math.atan2(b.vy, b.vx) - b.rot);
      c.fillRect(-s * 1.6, -s * 0.22, s * 3.2, s * 0.44);
    }
    c.restore();
  }
  c.globalAlpha = 1;
  if (bits.length || rings.length) raf = requestAnimationFrame(step);
}

export interface BurstOpts {
  n: number;
  /** 퍼지는 거리의 기준 (px) */
  reach: number;
  size: number;
  shape: Shape;
  tones: FxTone[];
  life?: number;
  /** 아래로 떨어지는 힘 */
  g?: number;
}

/** (x, y) 화면 좌표에서 사방으로 터진다 */
export function fxBurst(x: number, y: number, o: BurstOpts) {
  if (calm()) return;
  layer();
  const now = performance.now();
  const life = o.life ?? 800;
  const n = Math.min(o.n, MAX_BITS - bits.length);
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2 + Math.random() * 0.6;
    const v = o.reach * (2.4 + Math.random() * 2.2);
    bits.push({
      shape: o.shape,
      x,
      y,
      vx: Math.cos(a) * v,
      vy: Math.sin(a) * v,
      g: o.g ?? 260,
      drag: 0.9,
      rot: Math.random() * 6,
      vr: (Math.random() - 0.5) * 10,
      size: o.size * (0.7 + Math.random() * 0.6),
      color: tc(o.tones[i % o.tones.length]),
      born: now + Math.random() * 40,
      life: life * (0.75 + Math.random() * 0.45),
    });
  }
  kick();
}

/** 퍼지는 고리 */
export function fxRing(x: number, y: number, r: number, tone: FxTone = 'white', width = 5, delay = 0) {
  if (calm()) return;
  layer();
  rings.push({ x, y, r, w: width, color: tc(tone), born: performance.now() + delay, life: 460 });
  kick();
}

let frontTimer: ReturnType<typeof setTimeout> | undefined;
/** 화면 위에서 꽃잎이 흩날린다 (이긴 판 · 큰 컷인) */
export function fxPetals(n: number, life = 2400, front = false) {
  if (calm()) return;
  if (front) {
    // 결과 창 앞으로는 이 꽃잎이 지는 동안만 (그대로 두면 다음 판의 이펙트가 컷인 · 창 위를 덮는다)
    const el = layer();
    el.classList.add('front');
    clearTimeout(frontTimer);
    frontTimer = setTimeout(() => el.classList.remove('front'), life * 1.2);
  }
  const now = performance.now();
  const tones: FxTone[] = ['pink', 'white', 'primary', 'pink', 'accent'];
  for (let i = 0; i < Math.min(n, MAX_BITS - bits.length); i++) {
    bits.push({
      shape: 'petal',
      x: Math.random() * innerWidth,
      y: -20 - Math.random() * 40,
      vx: (Math.random() - 0.5) * 90,
      vy: innerHeight * 0.25,
      g: innerHeight * 0.16,
      drag: 0.995,
      rot: Math.random() * 6,
      vr: (Math.random() - 0.5) * 6,
      size: 8 + Math.random() * 6,
      color: tc(tones[i % tones.length]),
      born: now + Math.random() * 700,
      life: life * (0.8 + Math.random() * 0.4),
    });
  }
  kick();
}

/** 화면이 한 번 번쩍인다 */
export function fxFlash(tone: FxTone, strength = 0.35, ms = 320) {
  if (calm()) return;
  const f = document.createElement('i');
  f.className = 'flash';
  f.style.background = tc(tone);
  layer().append(f);
  f.animate([{ opacity: 0 }, { opacity: strength, offset: 0.2 }, { opacity: 0 }], { duration: ms, easing: 'ease-out' }).onfinish = () => f.remove();
}

/** 크게 튀어나왔다 떠오르며 사라지는 글자 ('쪽!' · '+피 1장'). 화면 밖으로 나가지 않게 안쪽으로 당긴다 */
export function fxWord(x: number, y: number, text: string, o: { size: number; tone?: FxTone; ms?: number; rise?: number }) {
  const b = document.createElement('b');
  b.className = 'word';
  b.textContent = text;
  b.style.fontSize = `${Math.round(o.size)}px`;
  b.style.color = tc(o.tone ?? 'white');
  layer().append(b);
  const w = b.offsetWidth / 2 + 6;
  const h = b.offsetHeight / 2 + 4;
  const cx = Math.max(w, Math.min(innerWidth - w, x));
  const cy = Math.max(h, Math.min(innerHeight - h, y));
  const ms = o.ms ?? 1000;
  const rise = Math.min(o.rise ?? o.size * 0.7, Math.max(0, cy - h));
  const at = (dy: number, s: number) => `translate(${cx}px, ${cy - dy}px) translate(-50%, -50%) scale(${s})`;
  if (calm()) {
    b.style.transform = at(0, 1);
    setTimeout(() => b.remove(), ms);
    return;
  }
  b.animate(
    [
      { transform: at(0, 0.2), opacity: 0 },
      { transform: at(0, 1.3), opacity: 1, offset: 0.14 },
      { transform: at(0, 1), opacity: 1, offset: 0.26 },
      { transform: at(rise * 0.4, 1), opacity: 1, offset: 0.76 },
      { transform: at(rise, 0.95), opacity: 0 },
    ],
    { duration: ms, easing: 'ease-out', fill: 'both' },
  ).onfinish = () => b.remove();
}

/** 이펙트를 ms 뒤에 (방을 나가면 fxStop 이 함께 치운다) */
export function fxLater(ms: number, fn: () => void) {
  const id = setTimeout(() => {
    timers.delete(id);
    fn();
  }, Math.max(0, ms));
  timers.add(id);
}

/** 모두 치운다 (방 나가기) */
export function fxStop() {
  for (const t of timers) clearTimeout(t);
  timers.clear();
  bits = [];
  rings = [];
  if (raf) cancelAnimationFrame(raf);
  raf = 0;
  host?.remove();
  host = canvas = g2 = null;
}
