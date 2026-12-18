// 판 그림: 판 틀 · 바닥 · 솜뭉치 · 구덩이 · 문 · 상자 · 얼음 · 막대 · 가시. 그림 파일(public/art/, SpriteCook)은 솜뭉치 몸통 fluffs.webp ·
// 기본 테마 바닥 칸 floor.webp · 나무 상자와 가시 props.webp 이고 나머지는 코드로 그린다 (색 · 얼굴은 모든 테마에서 같다).
// 그림을 못 불러오면 모두 예전 코드 그림.
import { santaHat } from '../../../../shared/season.js';
import { FONT } from '../../../../shared/theme.js';
import { SPIKE_DOWN, SPIKE_UP, spikeUp, WALL, type BlsState, type Board, type Dir, type PitDef } from '../rules.ts';
import { mix, rr, type Theme } from './themes.ts';

type Ctx = CanvasRenderingContext2D;
const PI2 = Math.PI * 2;
const INK = '#2A1A10';

/** 솜뭉치 여덟 (규칙의 색 글자 a~h 순서). 색만으로 헷갈리지 않게 밝기를 서로 벌리고 (빨강·주황, 파랑·하늘·보라, 초록·주황) 머리 장식이 모두 다르다 */
export const FLUFFS = [
  { name: '빨강', main: '#EE3B45', light: '#FF9A93', dark: '#A31A2B', deco: 'bow' },
  { name: '주황', main: '#FF9A24', light: '#FFD08F', dark: '#BF5F08', deco: 'pom' },
  { name: '노랑', main: '#FFD633', light: '#FFF2A3', dark: '#C49200', deco: 'tuft' },
  { name: '초록', main: '#2FB86A', light: '#8EE8AE', dark: '#137A42', deco: 'sprout' },
  { name: '하늘', main: '#45D3EA', light: '#C0F6FC', dark: '#138AA3', deco: 'cloud' },
  { name: '파랑', main: '#3158DE', light: '#86A6FF', dark: '#17308F', deco: 'fin' },
  { name: '보라', main: '#B26AF0', light: '#DDB8FF', dark: '#6A2CAE', deco: 'star' },
  { name: '분홍', main: '#FF8CC2', light: '#FFCBE4', dark: '#CC4585', deco: 'heart' },
] as const;
export const fluffOf = (color: number) => FLUFFS[(color - 1 + FLUFFS.length) % FLUFFS.length];
/** 파티클 색 'r,g,b' */
export const rgbOf = (color: number) => [1, 3, 5].map(i => parseInt(fluffOf(color).main.slice(i, i + 2), 16)).join(',');

const rnd = (n: number) => { const s = Math.sin(n * 127.1) * 43758.5453; return s - Math.floor(s); };

// ---------- 솜뭉치 ----------
const bodies = new Map<string, HTMLCanvasElement>();
/**
 * 솜뭉치 몸통 그림 (SpriteCook, 얼굴 없음 · 머리 장식 포함): 256×256 칸 4×2, FLUFFS 순서.
 * 칸은 코드 그림의 몸통 캔버스(130 단위)와 같은 자리 · 크기라 (scripts/art.py) 눈 · 입은 그대로 코드로 얹는다.
 * 못 불러오면 null 인 채로 코드 그림을 쓴다.
 */
const SHEET_CELL = 256;
let sheet: HTMLImageElement | null = null;
if (typeof Image !== 'undefined') {
  const im = new Image();
  im.onload = () => { if (im.naturalWidth >= SHEET_CELL * 4 && im.naturalHeight >= SHEET_CELL * 2) { sheet = im; bodies.clear(); } };
  im.src = new URL(`${import.meta.env.BASE_URL}art/fluffs.webp`, location.href).href;
}
/** 기본 테마 바닥 칸 (누빔 방석 160px) · 소품 시트 (224×256 칸 넷: 나무 상자 · 쇠띠 상자 · 가시 내림 · 가시 올림. 몸통 192 가 (16, 48) 에 — scripts/art.py) */
let floorPic: HTMLImageElement | null = null, propPic: HTMLImageElement | null = null, artV = 0;
const PROP = { w: 224, h: 256, body: 192, x: 16, y: 48 };
/** 그림이 불러와질 때마다 올라간다 (판 바탕 캐시 열쇠에 넣는다) */
export const artVersion = () => artV;
if (typeof Image !== 'undefined') {
  const load = (name: string, ok: (im: HTMLImageElement) => void) => {
    const im = new Image();
    im.onload = () => { if (im.naturalWidth > 0) { ok(im); artV++; } };
    im.src = new URL(`${import.meta.env.BASE_URL}art/${name}`, location.href).href;
  };
  load('floor.webp', im => { floorPic = im; });
  load('props.webp', im => { if (im.naturalWidth >= PROP.w * 4 && im.naturalHeight >= PROP.h) propPic = im; });
}
/** 소품 그림 한 칸을 몸통이 (X, Y) 에서 w × w 가 되게 */
function prop(x: Ctx, i: number, X: number, Y: number, w: number) {
  const k = w / PROP.body;
  x.drawImage(propPic!, i * PROP.w, 0, PROP.w, PROP.h, X - PROP.x * k, Y - PROP.y * k, PROP.w * k, PROP.h * k);
}
/** 털 몸통 (얼굴 없이). 크기마다 한 번만 그려 둔다 */
function body(color: number, px: number): HTMLCanvasElement {
  const key = `${color}:${px}`;
  let cv = bodies.get(key);
  if (cv && cv.width) return cv;
  if (bodies.size > 80) bodies.clear();
  cv = document.createElement('canvas');
  cv.width = cv.height = Math.max(8, Math.round(px * 1.3));
  const x = cv.getContext('2d')!, f = fluffOf(color), s = px / 100;
  if (sheet) {
    const i = (color - 1 + FLUFFS.length) % FLUFFS.length;
    x.imageSmoothingEnabled = true; x.imageSmoothingQuality = 'high';
    x.drawImage(sheet, (i % 4) * SHEET_CELL, Math.floor(i / 4) * SHEET_CELL, SHEET_CELL, SHEET_CELL, 0, 0, cv.width, cv.height);
    bodies.set(key, cv);
    return cv;
  }
  x.translate(cv.width / 2, cv.height / 2 + 4 * s); x.scale(s, s);
  x.lineCap = 'round'; x.lineJoin = 'round';
  deco(x, f.deco, f);
  // 몸통 = 둥근 털 뭉치 여럿을 이어 붙인 폭신한 공 (뾰족한 가시 없이)
  const N = 15, tuft = (i: number) => { const a = (i / N) * PI2 + 0.2; return [Math.cos(a) * 31.5, Math.sin(a) * 28 + 3, 8.5 + rnd(i + color * 9) * 2.5, a] as const; };
  const blob = (grow: number) => {
    x.beginPath(); x.ellipse(0, 3, 33 + grow, 31 + grow, 0, 0, PI2);
    for (let i = 0; i < N; i++) { const [X, Y, r] = tuft(i); x.moveTo(X + r + grow, Y); x.arc(X, Y, r + grow, 0, PI2); }
  };
  // 가장자리 잔털: 짧고 가늘게, 아래로 살짝 처진다
  x.lineWidth = 2;
  for (let i = 0; i < 60; i++) {
    const a = ((i + rnd(i + color * 5) * 0.8) / 60) * PI2, c = Math.cos(a), n = Math.sin(a), len = 43 + rnd(i * 3 + color) * 3;
    x.strokeStyle = i % 3 ? f.main : f.light;
    x.beginPath(); x.moveTo(c * 36, n * 33 + 3); x.quadraticCurveTo(c * 42, n * 39 + 3, c * len * 1.03, n * len * 0.94 + 5); x.stroke();
  }
  blob(2.2); x.fillStyle = f.dark; x.fill();
  const g = x.createRadialGradient(-11, -15, 4, 0, 4, 46);
  g.addColorStop(0, f.light); g.addColorStop(0.5, f.main); g.addColorStop(1, mix(f.main, f.dark, 0.55));
  blob(0); x.fillStyle = g; x.fill();
  x.save(); x.clip();
  // 털 뭉치마다 둥근 결 (위쪽은 밝게, 아래쪽은 어둡게)
  x.lineWidth = 2.2;
  for (let i = 0; i < N; i++) {
    const [X, Y, r, a] = tuft(i), up = Y < 6;
    x.strokeStyle = up ? f.light : f.dark; x.globalAlpha = up ? 0.5 : 0.22;
    x.beginPath(); x.arc(X * 0.9, Y * 0.9, r, a + Math.PI - 1, a + Math.PI + 1); x.stroke();
  }
  // 속털
  x.lineWidth = 1.5;
  for (let i = 0; i < 80; i++) {
    const a = rnd(i + color * 31) * PI2, d = Math.sqrt(rnd(i * 3 + color)) * 36, X = Math.cos(a) * d, Y = Math.sin(a) * d + 2;
    const len = 3 + rnd(i * 7) * 4, up = Y < 0;
    x.strokeStyle = up ? f.light : f.dark; x.globalAlpha = up ? 0.42 : 0.18;
    x.beginPath(); x.moveTo(X, Y); x.quadraticCurveTo(X + X * 0.05, Y + len * 0.4, X + X * 0.1 + (rnd(i * 5) - 0.5) * 3, Y + len); x.stroke();
  }
  x.globalAlpha = 1;
  const hl = x.createRadialGradient(-13, -15, 0, -13, -15, 20);
  hl.addColorStop(0, 'rgba(255,255,255,.38)'); hl.addColorStop(1, 'rgba(255,255,255,0)');
  x.fillStyle = hl; x.fillRect(-40, -40, 60, 60);
  x.restore();
  // 볼
  x.fillStyle = 'rgba(255,110,125,.4)';
  for (const sx of [-1, 1]) { x.beginPath(); x.ellipse(sx * 24, 13, 6.5, 4, 0, 0, PI2); x.fill(); }
  bodies.set(key, cv);
  return cv;
}
/** 머리 장식 (몸통 뒤) */
function deco(x: Ctx, k: string, f: typeof FLUFFS[number]) {
  x.strokeStyle = f.dark; x.lineWidth = 2.5;
  const leaf = (rot: number, len: number, col: string) => {
    x.save(); x.translate(0, -32); x.rotate(rot); x.fillStyle = col;
    x.beginPath(); x.moveTo(0, 2); x.quadraticCurveTo(-8, -len * 0.5, 0, -len); x.quadraticCurveTo(8, -len * 0.5, 0, 2); x.closePath(); x.fill(); x.stroke(); x.restore();
  };
  switch (k) {
    case 'bow': x.fillStyle = f.light; for (const sx of [-1, 1]) { x.beginPath(); x.moveTo(0, -38); x.quadraticCurveTo(sx * 9, -52, sx * 17, -47); x.quadraticCurveTo(sx * 20, -38, sx * 15, -31); x.quadraticCurveTo(sx * 8, -30, 0, -38); x.closePath(); x.fill(); x.stroke(); } x.fillStyle = '#FFFFFF'; x.beginPath(); x.arc(0, -39, 4.5, 0, PI2); x.fill(); x.stroke(); break;
    case 'pom': x.beginPath(); x.moveTo(-2, -30); x.quadraticCurveTo(-8, -44, 3, -47); x.stroke(); x.fillStyle = f.light; x.beginPath(); x.arc(6, -48, 6.5, 0, PI2); x.fill(); x.stroke(); break;
    case 'tuft': for (const r of [-0.5, 0, 0.5]) leaf(r, 18, f.light); break;
    case 'sprout': leaf(-0.75, 22, f.light); leaf(0.75, 22, f.light); break;
    case 'cloud': x.fillStyle = '#F2FDFF'; x.beginPath(); for (const [a, b, r] of [[-9, -36, 7], [0, -41, 9], [9, -36, 7]]) { x.moveTo(a + r, b); x.arc(a, b, r, 0, PI2); } x.stroke(); x.fill(); break;
    case 'fin': x.fillStyle = f.light; x.beginPath(); x.moveTo(-9, -32); x.quadraticCurveTo(-4, -50, 13, -50); x.quadraticCurveTo(5, -42, 10, -32); x.closePath(); x.fill(); x.stroke(); break;
    case 'star': x.fillStyle = '#FFE27A'; x.strokeStyle = '#8A5A10'; x.beginPath(); for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + (i * Math.PI) / 5, r = i % 2 ? 4.5 : 10; x.lineTo(Math.cos(a) * r, -41 + Math.sin(a) * r); } x.closePath(); x.fill(); x.stroke(); break;
    default: x.fillStyle = '#FF4F8B'; x.beginPath(); x.moveTo(0, -32); x.bezierCurveTo(-15, -42, -9, -53, 0, -46); x.bezierCurveTo(9, -53, 15, -42, 0, -32); x.closePath(); x.fill(); x.stroke();
  }
}

export interface FluffPose {
  T: number;
  /** 흔들림 · 눈 깜빡임이 서로 다르게 */
  seed: number;
  /** 보는 쪽 (-1~1) */
  look?: readonly [number, number];
  /** 0~1 신남 (같은 색 구덩이를 끄는 중) */
  happy?: number;
  scale?: number;
  hat?: boolean;
}
/** 솜뭉치 하나 (가운데 cx, cy · 칸 S) */
export function drawFluff(x: Ctx, color: number, cx: number, cy: number, S: number, dpr: number, p: FluffPose) {
  const happy = p.happy ?? 0, k = p.scale ?? 1;
  const hop = happy ? Math.abs(Math.sin(p.T * 7 + p.seed)) * S * 0.07 * happy : 0;
  const breathe = 1 + Math.sin(p.T * 2.2 + p.seed * 1.7) * 0.018;
  const cv = body(color, Math.round(S * dpr));
  const w = cv.width / dpr;
  x.save();
  x.translate(cx, cy);
  if (k === 1) { x.fillStyle = 'rgba(0,0,0,.28)'; x.beginPath(); x.ellipse(0, S * 0.4, S * 0.3 * (1 - hop / S), S * 0.06, 0, 0, PI2); x.fill(); }
  x.translate(0, -hop); x.scale(k * (2 - breathe), k * breathe);
  x.drawImage(cv, -w / 2, -w / 2, w, w);
  const u = S / 100, lx = (p.look?.[0] ?? 0) * 3, ly = (p.look?.[1] ?? 0) * 3;
  x.scale(u, u); x.translate(0, 4);
  const blink = (p.T * 0.37 + p.seed * 0.618) % 1 > 0.965;
  for (const sx of [-1, 1]) {
    if (blink) { x.strokeStyle = INK; x.lineWidth = 3; x.lineCap = 'round'; x.beginPath(); x.arc(sx * 13, 0, 5.5, 0.15 * Math.PI, 0.85 * Math.PI); x.stroke(); continue; }
    x.fillStyle = '#FFFFFF'; x.strokeStyle = 'rgba(42,26,16,.55)'; x.lineWidth = 1.5;
    x.beginPath(); x.ellipse(sx * 13, -1, 9, 10, 0, 0, PI2); x.fill(); x.stroke();
    x.fillStyle = INK; x.beginPath(); x.arc(sx * 12 + lx, lx ? ly - 0.5 : ly, 5.6, 0, PI2); x.fill();
    x.fillStyle = '#FFFFFF'; x.beginPath(); x.arc(sx * 12 + lx - 1.8, ly - 2.4, 1.9, 0, PI2); x.fill();
  }
  x.strokeStyle = INK; x.lineWidth = 2.4; x.lineCap = 'round';
  if (happy > 0.4) { x.fillStyle = '#7A2430'; x.beginPath(); x.arc(0, 12, 5.5, 0, Math.PI); x.closePath(); x.fill(); x.stroke(); }
  else { x.beginPath(); x.arc(0, 11, 4, 0.15 * Math.PI, 0.85 * Math.PI); x.stroke(); }
  if (p.hat) { x.translate(0, -12); x.scale(1.5, 1.5); santaHat(x); }
  x.restore();
}

// ---------- 구덩이 ----------
type Cells = readonly (readonly [number, number])[];
/** 칸들을 이어 붙인 모양 (inset 만큼 안쪽) 을 지금 fillStyle 로 칠한다 */
function union(x: Ctx, cells: Cells, S: number, inset: number, rad: number) {
  const has = (r: number, c: number) => cells.some(([a, b]) => a === r && b === c);
  const d = S - inset * 2;
  for (const [r, c] of cells) {
    rr(x, c * S + inset, r * S + inset, d, d, rad); x.fill();
    if (has(r, c + 1)) x.fillRect(c * S + S / 2, r * S + inset, S, d);
    if (has(r + 1, c)) x.fillRect(c * S + inset, r * S + S / 2, d, S);
    if (has(r, c + 1) && has(r + 1, c) && has(r + 1, c + 1)) x.fillRect(c * S + S / 2, r * S + S / 2, S, S);
  }
}
/** 숫자를 붙일 칸: 맨 아래 줄의 맨 오른쪽 */
const badgeCell = (cells: Cells) => cells.reduce((a, b) => (b[0] > a[0] || (b[0] === a[0] && b[1] > a[1]) ? b : a));

function badge(x: Ctx, X: number, Y: number, S: number, text: string, fill: string, pop = 0) {
  const k = 1 + pop * 0.35, h = S * 0.4, w = Math.max(h, S * (0.16 + 0.2 * text.length));
  x.save(); x.translate(X, Y); x.scale(k, k);
  rr(x, -w / 2, -h / 2, w, h, h * 0.42); x.fillStyle = fill; x.fill(); x.lineWidth = Math.max(1.5, S * 0.035); x.strokeStyle = INK; x.stroke();
  x.font = `${Math.round(S * 0.32)}px ${FONT}`; x.textAlign = 'center'; x.textBaseline = 'middle';
  x.lineJoin = 'round'; x.lineWidth = Math.max(2, S * 0.06); x.strokeStyle = INK; x.strokeText(text, 0, S * 0.015);
  x.fillStyle = '#FFFFFF'; x.fillText(text, 0, S * 0.015);
  x.restore();
}
function arrows(x: Ctx, cells: Cells, S: number, axis: 'h' | 'v', col: string) {
  const rs = cells.map(c => c[0]), cs = cells.map(c => c[1]);
  // 화살표는 가장 긴 줄 위에
  const lineR = axis === 'h' ? mode(rs) : 0, lineC = axis === 'v' ? mode(cs) : 0;
  const on = cells.filter(([r, c]) => (axis === 'h' ? r === lineR : c === lineC)).map(([r, c]) => (axis === 'h' ? c : r));
  const a = Math.min(...on), b = Math.max(...on) + 1;
  x.save();
  if (axis === 'h') x.translate(((a + b) / 2) * S, (lineR + 0.5) * S); else { x.translate((lineC + 0.5) * S, ((a + b) / 2) * S); x.rotate(Math.PI / 2); }
  const L = ((b - a) * S) / 2 - S * 0.16, t = S * 0.055, hd = S * 0.15;
  x.fillStyle = col; x.beginPath();
  x.moveTo(-L, 0); x.lineTo(-L + hd, -hd); x.lineTo(-L + hd, -t); x.lineTo(L - hd, -t); x.lineTo(L - hd, -hd); x.lineTo(L, 0);
  x.lineTo(L - hd, hd); x.lineTo(L - hd, t); x.lineTo(-L + hd, t); x.lineTo(-L + hd, hd); x.closePath(); x.fill();
  x.restore();
}
const mode = (l: number[]) => l.reduce((a, b) => (l.filter(v => v === b).length > l.filter(v => v === a).length ? b : a));

export interface PitPose {
  left: number;
  ice: number;
  /** 0~1 끄는 중 (빛) */
  lift?: number;
  /** 0~1 숫자 튀기 */
  pop?: number;
  /** 0~1 닫히는 중 */
  close?: number;
  T: number;
}
/** 구덩이 하나. (X, Y) = 모양 왼쪽 위. inside 는 구멍 안에 잘라 그릴 것 (떨어지는 솜뭉치) */
export function drawPit(x: Ctx, def: PitDef, cells: Cells, color: number, X: number, Y: number, S: number, p: PitPose, inside?: () => void) {
  x.save();
  x.translate(X, Y);
  const close = p.close ?? 0;
  if (close > 0) {
    const cx = (Math.max(...cells.map(c => c[1])) + 1) * S / 2, cy = (Math.max(...cells.map(c => c[0])) + 1) * S / 2, k = 1 + Math.sin(Math.min(1, close * 1.6) * Math.PI) * 0.08 - Math.max(0, close - 0.6) * 2.2;
    x.translate(cx, cy); x.scale(Math.max(0.01, k), Math.max(0.01, k)); x.translate(-cx, -cy);
  }
  if (!color) { drawBar(x, def, cells, S, p.lift ?? 0); x.restore(); return; }
  const hidden = def.hide && p.ice > 0;
  const f = fluffOf(color), rim = S * 0.035, wallW = S * 0.12;
  if (p.lift) { x.save(); x.shadowColor = '#FFF3B0'; x.shadowBlur = S * 0.35 * p.lift; x.fillStyle = '#FFF3B0'; union(x, cells, S, 0, S * 0.24); x.restore(); }
  x.fillStyle = INK; union(x, cells, S, rim * 0.2, S * 0.24);
  x.fillStyle = hidden ? '#8D97A8' : f.main; union(x, cells, S, rim + S * 0.015, S * 0.21);
  x.save();
  x.translate(0, 0);
  x.fillStyle = hidden ? '#B9C2D0' : f.light; union(x, cells, S, rim + S * 0.045, S * 0.18);
  x.fillStyle = hidden ? '#707A8C' : mix(f.main, f.dark, 0.35); union(x, cells, S, wallW, S * 0.14);
  x.restore();
  // 구멍: 위 · 옆 안쪽 벽이 보이고, 바닥은 위쪽(벽 그늘)이 더 어둡다
  x.save();
  clipUnion(x, cells, S, wallW, S * 0.14);
  const rows = cells.map(c => c[0]), y0 = Math.min(...rows) * S, y1 = (Math.max(...rows) + 1) * S;
  const wg = x.createLinearGradient(0, y0, 0, y1);
  wg.addColorStop(0, hidden ? '#5A6374' : mix(f.dark, '#000000', 0.12)); wg.addColorStop(1, hidden ? '#4C5566' : mix(f.dark, '#000000', 0.4));
  x.fillStyle = wg; x.fillRect(-S, -S, S * 8, S * 8);
  const fg = x.createLinearGradient(0, y0, 0, y1 + S * 0.1);
  fg.addColorStop(0, hidden ? '#30363F' : mix(f.dark, '#000000', 0.8)); fg.addColorStop(1, hidden ? '#454D5C' : mix(f.dark, '#000000', 0.55));
  x.translate(0, S * 0.1);
  x.fillStyle = fg; union(x, cells, S, wallW + S * 0.055, S * 0.1);
  x.translate(0, -S * 0.1);
  // 색 표식: 그 색 솜뭉치의 머리 장식 (리본 · 방울 · 잎 …) 을 구멍 바닥에 — 색이 헷갈려도 모양으로 짝을 찾는다
  if (!hidden && !(p.ice > 0)) {
    const [er, ec] = cells[0], u = S / 100;
    x.save(); x.globalAlpha = 0.85; x.translate((ec + 0.5) * S, (er + 0.5) * S + S * 0.1); x.scale(u * 1.5, u * 1.5); x.translate(0, 41);
    x.lineCap = 'round'; x.lineJoin = 'round'; deco(x, f.deco, f); x.restore();
  }
  inside?.();
  x.restore();
  if (def.axis) arrows(x, cells, S, def.axis, 'rgba(255,255,255,.78)');
  if (close > 0) {
    // 뚜껑이 덮인다
    // (겹쳐 칠하는 union 을 반투명으로 쓰면 이음매가 보여서, 모양으로 잘라 한 번에 칠한다)
    const lid = wallW * (1.4 - Math.min(1, close * 3) * 0.6);
    x.save(); x.globalAlpha = Math.min(1, close * 3);
    x.save(); clipUnion(x, cells, S, lid, S * 0.16); x.fillStyle = f.main; x.fillRect(-S, -S, S * 8, S * 8);
    x.fillStyle = f.light; x.globalAlpha *= 0.55; x.fillRect(-S, -S, S * 8, S * (1 + Math.min(...cells.map(c => c[0])) + 0.28)); x.restore();
    const [r, c] = badgeCell(cells); x.lineCap = 'round'; x.lineJoin = 'round';
    x.beginPath(); x.moveTo((c + 0.3) * S, (r + 0.5) * S); x.lineTo((c + 0.45) * S, (r + 0.65) * S); x.lineTo((c + 0.72) * S, (r + 0.34) * S);
    x.strokeStyle = INK; x.lineWidth = S * 0.17; x.stroke(); x.strokeStyle = '#FFFFFF'; x.lineWidth = S * 0.1; x.stroke(); x.restore();
  }
  if (p.ice > 0) {
    // 얼음 덩어리: 구덩이 색 테두리는 남기고 (물음표는 회색) 하얀 서리 테 + 하늘빛 얼음 + 빗금 반짝임
    const rows = cells.map(c => c[0]), cols = cells.map(c => c[1]);
    x.fillStyle = '#FFFFFF'; union(x, cells, S, wallW - S * 0.015, S * 0.15);
    const ig = x.createLinearGradient(0, Math.min(...rows) * S, 0, (Math.max(...rows) + 1) * S);
    ig.addColorStop(0, '#DDF4FF'); ig.addColorStop(1, '#8CCBF2');
    x.fillStyle = ig; union(x, cells, S, wallW + S * 0.02, S * 0.12);
    x.save(); clipUnion(x, cells, S, wallW + S * 0.02, S * 0.12);
    x.fillStyle = 'rgba(255,255,255,.5)';
    for (let d = Math.min(...cols) + Math.min(...rows); d <= Math.max(...cols) + Math.max(...rows) + 1; d++) {
      for (const [o, w] of [[0.3, 0.16], [0.56, 0.06]]) { x.beginPath(); x.moveTo((d + o) * S, -S); x.lineTo((d + o + w) * S, -S); x.lineTo((d + o + w - 8) * S, S * 7); x.lineTo((d + o - 8) * S, S * 7); x.closePath(); x.fill(); }
    }
    x.strokeStyle = 'rgba(255,255,255,.95)'; x.lineWidth = Math.max(1, S * 0.03); x.lineCap = 'round'; x.lineJoin = 'round';
    cells.forEach(([r, c], i) => {
      const a = rnd(i + 3), b = rnd(i + 9);
      x.beginPath(); x.moveTo((c + 0.62) * S, (r + 0.5 + b * 0.1) * S); x.lineTo((c + 0.74) * S, (r + 0.68) * S); x.lineTo((c + 0.66 + a * 0.1) * S, (r + 0.86) * S);
      x.moveTo((c + 0.74) * S, (r + 0.68) * S); x.lineTo((c + 0.88) * S, (r + 0.7) * S); x.stroke();
    });
    x.restore();
    const one = hidden && cells.length === 1;
    if (hidden) {
      x.font = `${Math.round(S * 0.52)}px ${FONT}`; x.textAlign = 'center'; x.textBaseline = 'middle'; x.lineJoin = 'round';
      x.strokeStyle = '#2C5E8C'; x.lineWidth = Math.max(2, S * 0.09); x.fillStyle = '#FFFFFF';
      // 한 칸짜리는 ❄ 를 위로 올리고 그 아래에
      const at = one ? 0.7 : 0.52;
      (one ? cells : cells.slice(1)).forEach(([r, c]) => { x.strokeText('?', (c + 0.5) * S, (r + at) * S); x.fillText('?', (c + 0.5) * S, (r + at) * S); });
    }
    const [r, c] = cells[0];
    badge(x, (c + 0.5) * S, (r + (one ? 0.26 : 0.5)) * S, S * (one ? 0.85 : 1.05), `❄${p.ice}`, '#2F7FC8', p.pop);
  }
  if (!hidden && close <= 0) { const [r, c] = badgeCell(cells); badge(x, (c + 0.78) * S, (r + 0.8) * S, S, String(p.left), f.main, p.pop); }
  x.restore();
}
function clipUnion(x: Ctx, cells: Cells, S: number, inset: number, rad: number) {
  const has = (r: number, c: number) => cells.some(([a, b]) => a === r && b === c);
  const d = S - inset * 2, p = new Path2D();
  const rrp = (X: number, Y: number, w: number, h: number, R: number) => { p.moveTo(X + R, Y); p.arcTo(X + w, Y, X + w, Y + h, R); p.arcTo(X + w, Y + h, X, Y + h, R); p.arcTo(X, Y + h, X, Y, R); p.arcTo(X, Y, X + w, Y, R); p.closePath(); };
  for (const [r, c] of cells) {
    rrp(c * S + inset, r * S + inset, d, d, rad);
    if (has(r, c + 1)) p.rect(c * S + S / 2, r * S + inset, S, d);
    if (has(r + 1, c)) p.rect(c * S + inset, r * S + S / 2, d, S);
    if (has(r, c + 1) && has(r + 1, c) && has(r + 1, c + 1)) p.rect(c * S + S / 2, r * S + S / 2, S, S);
  }
  x.clip(p);
}
function drawBar(x: Ctx, def: PitDef, cells: Cells, S: number, lift: number) {
  if (lift) { x.save(); x.shadowColor = '#FFF3B0'; x.shadowBlur = S * 0.35 * lift; x.fillStyle = '#FFF3B0'; union(x, cells, S, 0, S * 0.24); x.restore(); }
  x.fillStyle = INK; union(x, cells, S, S * 0.01, S * 0.22);
  x.fillStyle = '#7B818D'; union(x, cells, S, S * 0.05, S * 0.19);
  x.save(); x.translate(0, -S * 0.045); x.fillStyle = '#D5D9E0'; union(x, cells, S, S * 0.09, S * 0.16);
  x.fillStyle = '#F4F6F9'; union(x, cells, S, S * 0.14, S * 0.12);
  x.translate(0, S * 0.035); x.fillStyle = '#C3C8D1'; union(x, cells, S, S * 0.14, S * 0.12);
  arrows(x, cells, S, def.axis ?? 'h', '#4A5162'); x.restore();
}

// ---------- 판 ----------
export interface Layout { S: number; ox: number; oy: number; W: number; H: number }
/** 판 둘레 여백 (칸 단위): 문이 붙은 쪽은 한 칸 넘게 */
export function margins(b: Board): { l: number; r: number; t: number; b: number } {
  const m = { l: 0.22, r: 0.22, t: 0.22, b: 0.22 };
  for (const g of b.gates) {
    const r = Math.floor(g.at / b.w), c = g.at % b.w;
    if (g.side === 'u' && r === 0) m.t = 1.12;
    if (g.side === 'd' && r === b.h - 1) m.b = 1.12;
    if (g.side === 'l' && c === 0) m.l = 1.12;
    if (g.side === 'r' && c === b.w - 1) m.r = 1.12;
  }
  return m;
}
const SIDE: Record<Dir, readonly [number, number]> = { u: [-1, 0], d: [1, 0], l: [0, -1], r: [0, 1] };

/** 판 틀 · 바닥 · 문 바탕 (판 · 칸 크기 · 테마가 바뀔 때만). 원점 = 0번 칸 왼쪽 위 */
export function paintStatic(x: Ctx, b: Board, S: number, th: Theme) {
  const on = (r: number, c: number) => r >= 0 && c >= 0 && r < b.h && c < b.w && b.kind[r * b.w + c] !== WALL;
  // 칸들을 grow 만큼 키워 이어 붙인다 (이웃 사이 · 네 칸 모서리를 메워 가장자리가 매끈하게)
  const spread = (grow: number, col: string, rad: number) => {
    x.fillStyle = col;
    for (let r = 0; r < b.h; r++) for (let c = 0; c < b.w; c++) {
      if (!on(r, c)) continue;
      const X = c * S, Y = r * S;
      rr(x, X - grow, Y - grow, S + grow * 2, S + grow * 2, rad); x.fill();
      if (on(r, c + 1)) x.fillRect(X + S / 2, Y - grow, S, S + grow * 2);
      if (on(r + 1, c)) x.fillRect(X - grow, Y + S / 2, S + grow * 2, S);
    }
  };
  spread(S * 0.2, th.edgeLine, S * 0.3);
  spread(S * 0.165, th.edge, S * 0.27);
  for (const g of b.gates) gateHouse(x, g.at % b.w, Math.floor(g.at / b.w), g.side, S, th);
  spread(S * 0.06, th.board, S * 0.16);
  for (let r = 0; r < b.h; r++) for (let c = 0; c < b.w; c++) {
    if (!on(r, c)) continue;
    x.fillStyle = (r + c) % 2 ? th.floor : th.floorAlt;
    rr(x, c * S + 1.5, r * S + 1.5, S - 3, S - 3, S * 0.16); x.fill();
    if (floorPic && th.id === 'basic') {
      // 기본 테마: 누빔 방석 그림 (한 칸 걸러 조금 밝게)
      x.save(); x.clip(); x.imageSmoothingQuality = 'high';
      x.drawImage(floorPic, c * S + 1.5, r * S + 1.5, S - 3, S - 3);
      if ((r + c) % 2 === 0) { x.fillStyle = 'rgba(255,255,255,.07)'; x.fillRect(c * S, r * S, S, S); }
      x.restore();
    }
    if (th.grid) { x.strokeStyle = th.grid; x.lineWidth = 1; x.stroke(); }
  }
  // 판 안에 갇힌 벽 (바깥과 이어지지 않은 벽 칸) 은 틀과 같은 색의 도드라진 블록으로 (비워 두면 화면 바탕이 비친다)
  const wall = (r: number, c: number) => r >= 0 && c >= 0 && r < b.h && c < b.w && b.kind[r * b.w + c] === WALL;
  const open = new Set<number>(), todo: number[] = [];
  for (let r = 0; r < b.h; r++) for (let c = 0; c < b.w; c++) if (wall(r, c) && (!r || !c || r === b.h - 1 || c === b.w - 1)) todo.push(r * b.w + c);
  while (todo.length) {
    const i = todo.pop()!; if (open.has(i)) continue; open.add(i);
    const r = Math.floor(i / b.w), c = i % b.w;
    for (const [dr, dc] of Object.values(SIDE)) if (wall(r + dr, c + dc)) todo.push((r + dr) * b.w + c + dc);
  }
  const inner = (r: number, c: number) => wall(r, c) && !open.has(r * b.w + c);
  for (const [grow, col] of [[S * 0.07, th.edgeLine], [S * 0.03, mix(th.edge, '#000000', 0.28)], [-S * 0.08, th.edge]] as const) {
    x.fillStyle = col;
    for (let r = 0; r < b.h; r++) for (let c = 0; c < b.w; c++) {
      if (!inner(r, c)) continue;
      rr(x, c * S - grow, r * S - grow, S + grow * 2, S + grow * 2, S * 0.16); x.fill();
      if (inner(r, c + 1)) x.fillRect(c * S + S / 2, r * S - grow, S, S + grow * 2);
      if (inner(r + 1, c)) x.fillRect(c * S - grow, r * S + S / 2, S + grow * 2, S);
    }
  }
}
function gateHouse(x: Ctx, c: number, r: number, side: Dir, S: number, th: Theme) {
  const [dr, dc] = SIDE[side], X = (c + dc) * S, Y = (r + dr) * S, g = S * 0.02;
  rr(x, X - g, Y - g, S + g * 2, S + g * 2, S * 0.26); x.fillStyle = th.edgeLine; x.fill();
  rr(x, X + S * 0.02, Y + S * 0.02, S * 0.96, S * 0.96, S * 0.23); x.fillStyle = th.edge; x.fill();
  rr(x, X + S * 0.11, Y + S * 0.11, S * 0.78, S * 0.78, S * 0.16); x.fillStyle = th.board; x.fill();
}
/** 문: 다음에 나올 솜뭉치 + 남은 수 + 들어가는 쪽 화살표 */
export function drawGate(x: Ctx, c: number, r: number, side: Dir, next: number | null, remain: number, S: number, dpr: number, T: number, seed: number) {
  const [dr, dc] = SIDE[side], cx = (c + dc + 0.5) * S, cy = (r + dr + 0.5) * S;
  if (next) drawFluff(x, next, cx, cy, S * 0.8, dpr, { T, seed, look: [-dc, -dr] });
  else { x.globalAlpha = 0.5; x.font = `${Math.round(S * 0.3)}px ${FONT}`; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillStyle = '#FFFFFF'; x.fillText('✓', cx, cy); x.globalAlpha = 1; }
  x.save(); x.translate(cx - dc * S * 0.52, cy - dr * S * 0.52); x.rotate(Math.atan2(-dr, -dc));
  x.fillStyle = next ? '#FFD34D' : 'rgba(255,255,255,.35)';
  for (const o of [-0.26, 0, 0.26]) { x.beginPath(); x.moveTo(-S * 0.05, (o - 0.09) * S); x.lineTo(S * 0.06, o * S); x.lineTo(-S * 0.05, (o + 0.09) * S); x.closePath(); x.fill(); }
  x.restore();
  if (remain > 1) badge(x, cx + S * 0.3, cy - S * 0.36, S * 0.72, `×${remain}`, '#5A4A7A');
}

/** 가시 한 칸. up 0~1 */
export function drawSpike(x: Ctx, c: number, r: number, S: number, up: number) {
  const X = c * S, Y = r * S;
  if (propPic) {
    // 그림: 내려간 판 위에 솟은 판을 겹쳐 바꾼다 (가시는 조금씩 올라온다)
    const w = S * 0.88, o = S * 0.06, a = Math.max(0, Math.min(1, up));
    if (a < 1) prop(x, 2, X + o, Y + o, w);
    if (a > 0) { x.save(); x.globalAlpha = a; prop(x, 3, X + o, Y + o + (1 - a) * S * 0.08, w); x.restore(); }
    return;
  }
  rr(x, X + S * 0.05, Y + S * 0.05, S * 0.9, S * 0.9, S * 0.14); x.fillStyle = mix('#4E5A72', '#A23A4E', up); x.fill();
  x.strokeStyle = 'rgba(0,0,0,.35)'; x.lineWidth = Math.max(1, S * 0.03); x.stroke();
  for (const [a, b] of [[0.28, 0.42], [0.72, 0.42], [0.28, 0.84], [0.72, 0.84]]) {
    // 내려가 있어도 끝이 살짝 보인다 (구멍 난 칸이 아니라 가시라는 것을 알게)
    const px = X + S * a, py = Y + S * b, h = S * (0.08 + 0.26 * up), w = S * (0.07 + 0.04 * up);
    x.fillStyle = 'rgba(0,0,0,.5)'; x.beginPath(); x.ellipse(px, py, S * 0.14, S * 0.07, 0, 0, PI2); x.fill();
    const g = x.createLinearGradient(px - w, 0, px + w, 0); g.addColorStop(0, '#FFFFFF'); g.addColorStop(1, up > 0.5 ? '#98A4BA' : '#7C879C');
    x.fillStyle = g; x.strokeStyle = INK; x.lineWidth = Math.max(1, S * 0.025); x.lineJoin = 'round';
    x.beginPath(); x.moveTo(px - w, py); x.lineTo(px, py - h); x.lineTo(px + w, py); x.quadraticCurveTo(px, py + S * 0.05, px - w, py); x.closePath(); x.fill(); x.stroke();
  }
}
export const isSpike = (b: Board, at: number) => b.kind[at] === SPIKE_UP || b.kind[at] === SPIKE_DOWN;

/** 나무 상자 (테마마다 모양). hp 2 = 쇠띠 */
export function drawCrate(x: Ctx, th: Theme, c: number, r: number, S: number, hp: number, shake: number) {
  const X = c * S + S * 0.07 + shake, Y = r * S + S * 0.07, w = S * 0.86, L = th.box;
  // 기본 테마의 나무 상자는 그림 (다른 테마는 테마 모양 그대로 코드)
  if (propPic && L.kind === 'wood') { prop(x, hp > 1 ? 1 : 0, X, Y, w); return; }
  x.save();
  const g = x.createLinearGradient(0, Y, 0, Y + w); g.addColorStop(0, L.top); g.addColorStop(1, L.bottom);
  rr(x, X, Y, w, w, S * 0.1); x.fillStyle = g; x.fill();
  x.save(); x.clip();
  x.strokeStyle = L.trim; x.lineWidth = S * 0.1;
  x.beginPath(); x.moveTo(X, Y); x.lineTo(X + w, Y + w); x.moveTo(X + w, Y); x.lineTo(X, Y + w); x.stroke();
  x.lineWidth = S * 0.16; x.strokeRect(X, Y, w, w);
  x.fillStyle = 'rgba(255,255,255,.22)'; x.fillRect(X, Y, w, S * 0.07);
  if (hp > 1) { x.fillStyle = '#7E8796'; x.fillRect(X, Y + w * 0.38, w, w * 0.24); x.fillStyle = '#E8ECF2'; for (const a of [0.14, 0.5, 0.86]) { x.beginPath(); x.arc(X + w * a, Y + w * 0.5, S * 0.04, 0, PI2); x.fill(); } }
  x.restore();
  rr(x, X, Y, w, w, S * 0.1); x.lineWidth = Math.max(1.5, S * 0.045); x.strokeStyle = L.line; x.stroke();
  x.restore();
}

/** 멈춘 판 한 장 (테마 미리 보기 · 로비 카드 · 판 미리 보기). 원점 = 0번 칸 왼쪽 위 */
export function paintLevel(x: Ctx, st: BlsState, S: number, th: Theme, dpr: number, T = 0.4) {
  const b = st.board, at = (i: number) => [i % b.w, Math.floor(i / b.w)] as const;
  paintStatic(x, b, S, th);
  b.kind.forEach((_, i) => { if (isSpike(b, i)) drawSpike(x, ...at(i), S, spikeUp(st, i) ? 1 : 0); });
  b.pits.forEach((p, i) => { if (st.pr[i] >= 0) drawPit(x, p, b.cells[i], b.col[i], st.pc[i] * S, st.pr[i] * S, S, { left: st.left[i], ice: st.ice[i], T }); });
  b.gates.forEach((g, i) => drawGate(x, ...at(g.at), g.side, g.q[st.out[i]] ?? null, g.q.length - st.out[i], S, dpr, T, i * 3));
  st.cell.forEach((v, i) => {
    const [c, r] = at(i);
    if (v > 0) drawFluff(x, v, (c + 0.5) * S, (r + 0.5) * S, S, dpr, { T, seed: i });
    if (v < 0) drawCrate(x, th, c, r, S, -v, 0);
  });
}
