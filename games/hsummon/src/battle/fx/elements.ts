/**
 * 원소마다의 이펙트: 색 (PAL), 알갱이 모양과 움직임. 모르는 원소 이름이 와도 흰 반짝임으로 그린다.
 * 크기 · 빠르기는 모두 맞는 유닛의 키 (h, 캔버스 px) 의 배수라 화면 크기 · DPR 에 따라 저절로 맞는다.
 *   impact  맞는 순간의 조각 (기본 공격에도)        skill   스킬 · 필살기가 한 대상에 떨어질 때의 큰 그림
 *   strike  기본 공격이 닿는 순간의 원소 그림 (작고 빠르다)
 *   sweep   적 전체 · 한 줄을 쓸고 지나간다           cast    쓰는 쪽에 모이는 기운
 *   support 회복 · 강화 스킬을 쓰는 쪽               shoot   날아가는 것 (원거리)
 */
import { ADD, ALIGN, INOUT, SPIN, UNDER, type FxCore, type Frame } from './core';

export interface Pal { a: number; b: number; d: number }
export const PAL: Record<string, Pal> = {
  fire: { a: 0xff7a3d, b: 0xffd27a, d: 0xd8321c }, water: { a: 0x4fb5f0, b: 0xcdf1ff, d: 0x2277d6 }, wind: { a: 0x7de08a, b: 0xe6fff0, d: 0x35b96a },
  earth: { a: 0xd9a55b, b: 0xf5deb0, d: 0x8a5a2b }, lightning: { a: 0xffe14d, b: 0xffffff, d: 0xffa51f }, nature: { a: 0x8fd14f, b: 0xe3ffb0, d: 0x3e9c3a },
  poison: { a: 0xb76cff, b: 0xe6c8ff, d: 0x6b2bbf }, gravity: { a: 0x6f7dff, b: 0xc9ceff, d: 0x2b1f7a }, light: { a: 0xfff3b0, b: 0xffffff, d: 0xffc94a }, dark: { a: 0x9a5cff, b: 0xd9b8ff, d: 0x2a1040 },
};
const PLAIN: Pal = { a: 0xfff3d0, b: 0xffffff, d: 0xc9b48a };
export const palOf = (el: string): Pal => PAL[el] ?? PLAIN;
/** 원작 이펙트 그림 (불 · 물 · 바람 · 땅 네 벌) 중 그 원소가 빌려 쓰는 것 */
const ART: Record<string, string> = { fire: 'fire', water: 'water', wind: 'wind', earth: 'earth', lightning: 'wind', nature: 'earth', poison: 'water', gravity: 'earth', light: 'water', dark: 'fire' };
const art = (el: string, k: string): string => 'fx:' + (ART[el] ?? 'fire') + '_' + k;
const PI = Math.PI, TAU = PI * 2;
const rnd = (a: number, b: number): number => a + Math.random() * (b - a);
/** 그 원소의 조각 모양 */
const BIT: Record<string, Frame> = { fire: 'dot', water: 'drop', wind: 'leaf', earth: 'shard', lightning: 'spark', nature: 'leaf', poison: 'orb', gravity: 'orb', light: 'star', dark: 'orb' };
export const bitOf = (el: string): Frame => BIT[el] ?? 'star';

/** 가운데로 빨려드는 알갱이 (중력 · 모으기) */
export function implode(c: FxCore, f: Frame, x: number, y: number, r: number, n: number, ttl: number, size: number, c1: number, c2: number): void {
  n = c.n(n);
  for (let i = 0; i < n; i++) {
    const a = Math.random() * TAU, d = r * rnd(0.7, 1.1), v = d / ttl;
    c.p(f, x + Math.cos(a) * d, y + Math.sin(a) * d * 0.8, -Math.cos(a) * v, -Math.sin(a) * v * 0.8, ttl * 0.95, size, size * 0.3, Math.random() < 0.5 ? c1 : c2, ADD | (f === 'spark' ? ALIGN : 0));
  }
}
/** 둘레를 도는 알갱이 (회오리) */
function swirl(c: FxCore, f: Frame, x: number, y: number, r: number, n: number, ttl: number, size: number, c1: number, c2: number, flags: number): void {
  n = c.n(n);
  for (let i = 0; i < n; i++) {
    const a = Math.random() * TAU, d = r * rnd(0.4, 1), v = d * 5;
    c.p(f, x + Math.cos(a) * d, y + Math.sin(a) * d * 0.5, -Math.sin(a) * v, Math.cos(a) * v * 0.5 - r * 1.2, ttl * rnd(0.7, 1.2), size, size * 0.5, Math.random() < 0.5 ? c1 : c2, flags, 0, 1.6);
  }
}

/** 맞는 순간: 원소의 조각. w = 무게 0 … 1.6, dir = 때린 쪽에서 맞은 쪽으로 (+1 = 오른쪽으로) */
export function impact(c: FxCore, el: string, x: number, y: number, h: number, w: number, dir: number): void {
  const p = palOf(el), n = 4 + 7 * w, feet = y + h * 0.48;
  switch (el) {
    case 'fire':
      c.burst('dot', x, y, n + 2, h * 0.5, h * 1.8, 0.55, h * 0.16, h * 0.03, p.a, p.b, ADD, -h * 1.6, 1.6);
      c.pulse('dot', x, y, 260, h * 0.9, h * 1.7, p.d, ADD, { a: 0.55 });
      break;
    case 'water':
      c.burst('drop', x, y, n, h * 1.2, h * 2.6, 0.55, h * 0.13, h * 0.07, p.a, p.b, ADD | ALIGN, h * 6, 0.4, -PI * 0.92, -PI * 0.08, 1.2);
      c.pulse('ring', x, feet, 360, h * 0.3, h * 1.3, p.b, ADD | UNDER, { ry: 0.32 });
      break;
    case 'wind':
      c.burst('spark', x, y, n, h * 2.5, h * 5, 0.22, h * 0.7, h * 0.2, p.b, p.a, ADD | ALIGN, 0, 2.5, dir > 0 ? -0.5 : PI - 0.5, dir > 0 ? 0.5 : PI + 0.5);
      c.burst('leaf', x, y, 2 + 2 * w, h * 0.8, h * 2, 0.6, h * 0.13, h * 0.1, p.a, p.d, SPIN, h * 1.5, 1.2);
      break;
    case 'earth':
      c.burst('shard', x, y, n, h * 1.2, h * 2.8, 0.6, h * 0.15, h * 0.09, p.a, p.d, SPIN, h * 7, 0.3, -PI * 0.95, -PI * 0.05);
      c.burst('smoke', x, feet, 2 + 2 * w, h * 0.3, h * 0.9, 0.6, h * 0.35, h * 0.7, p.b, p.a, UNDER, -h * 0.3, 1.5, -PI, 0);
      break;
    case 'lightning':
      c.burst('spark', x, y, n + 2, h * 2, h * 5.5, 0.18, h * 0.42, h * 0.1, p.b, p.a, ADD | ALIGN, 0, 3);
      if (w > 0.45) c.bolt(x + rnd(-0.3, 0.3) * h, y - h * 1.7, x, y, p.a, Math.max(2, h * 0.025), 170);
      break;
    case 'nature':
      c.burst('leaf', x, y, n + 1, h * 0.8, h * 2.3, 0.75, h * 0.17, h * 0.1, p.a, p.d, SPIN, h * 1.8, 1.4);
      c.pulse('dot', x, y, 240, h * 0.8, h * 1.4, p.d, ADD, { a: 0.4 });
      break;
    case 'poison':
      c.rise('orb', x, y + h * 0.3, h * 0.7, h * 0.6, n, h * 0.5, h * 1.3, 0.7, h * 0.07, h * 0.14, p.a, p.b, ADD | INOUT, 0, h * 0.6);
      c.pulse('smoke', x, y, 420, h * 0.7, h * 1.4, p.d, 0, { a: 0.55 });
      break;
    case 'gravity':
      implode(c, 'orb', x, y, h * 0.9, n + 2, 0.28, h * 0.1, p.a, p.b);
      c.pulse('ring', x, y, 240, h * 1.7, h * 0.3, p.a, ADD);
      break;
    case 'light':
      c.burst('spark', x, y, n + 2, h * 1.5, h * 3.2, 0.3, h * 0.6, h * 0.2, p.b, p.a, ADD | ALIGN, 0, 2.5);
      c.pulse('star', x, y, 260, h * 0.5, h * 1.3, p.b, ADD, { rot: 0, rot1: 0.8 });
      break;
    case 'dark':
      c.pulse('smoke', x, y, 380, h * 0.8, h * 1.5, p.d, 0, { a: 0.7 });
      implode(c, 'spark', x, y, h * 0.8, n, 0.24, h * 0.3, p.a, p.b);
      break;
    default:
      c.burst('star', x, y, n, h * 0.8, h * 2.2, 0.4, h * 0.16, h * 0.05, p.a, p.b, ADD | SPIN, 0, 2);
  }
}

/**
 * 기본 공격이 닿는 순간: 흰 베기 위에 얹는 그 원소만의 짧은 그림 — 스킬의 큰 그림 (skill) 보다 작고 빠르다.
 * w = 무게 0 … 1.6, dir = 때린 쪽에서 맞은 쪽으로 (+1 = 오른쪽으로)
 */
export function strike(c: FxCore, el: string, x: number, y: number, h: number, dir: number, w: number): void {
  const p = palOf(el), feet = y + h * 0.48, H = h * (1 + Math.min(1, w) * 0.35), ang = dir > 0 ? 0 : PI;
  // 어느 원소든: 원소 색 심지 + 퍼지는 물결 고리 (흰 베기만 보이던 자리에 색을 준다)
  c.pulse('dot', x, y, 300, H * 0.7, H * 1.5, p.a, ADD, { a: 0.75 });
  c.pulse('wave', x, y, 300, H * 0.4, H * 1.7, p.a, ADD, { a: 0.85 });
  switch (el) {
    case 'fire':
      // 부채꼴로 뻗는 불길 둘 + 위로 날리는 불티
      for (let i = 0; i < 2; i++) c.pulse('spark', x - dir * h * 0.15, y, 250, H * 1.0, H * 2.1, i ? p.b : p.a, ADD, { rot: ang + (i ? 0.45 : -0.45), x1: x + dir * h * 0.35, ry: 2.4, a: 0.9, delay: i * 30 });
      c.burst('dot', x, y, 8, h * 1.2, h * 3, 0.5, h * 0.2, h * 0.03, p.a, p.b, ADD, -h * 2.6, 1.6, ang - 0.9, ang + 0.9);
      break;
    case 'water':
      // 물 칼날 + 솟는 물보라 + 발밑 물결
      c.pulse('cres', x - dir * h * 0.1, y, 260, H * 0.9, H * 1.6, p.a, ADD, { rot: ang, ry: 0.9, x1: x + dir * h * 0.2 });
      c.burst('drop', x, y, 8, h * 1.6, h * 3.4, 0.6, h * 0.15, h * 0.07, p.a, p.b, ADD | ALIGN, h * 7, 0.3, -PI * 0.9, -PI * 0.1, 1.2);
      c.pulse('ring', x, feet, 380, H * 0.3, H * 1.6, p.b, ADD | UNDER, { ry: 0.32 });
      break;
    case 'wind':
      // 엇갈리는 바람 칼날 둘 + 지나가는 바람 줄기
      for (let i = 0; i < 2; i++) c.pulse('cres', x, y, 240, H * 0.9, H * 1.7, i ? p.b : p.a, ADD, { rot: ang + (i ? 0.9 : -0.9), rot1: ang + (i ? -0.3 : 0.3), ry: 0.6, delay: i * 50 });
      c.burst('spark', x - dir * h * 0.6, y, 6, h * 4, h * 7, 0.2, h * 0.8, h * 0.25, p.b, p.a, ADD | ALIGN, 0, 2, ang - 0.25, ang + 0.25);
      break;
    case 'earth':
      // 발밑에서 솟는 돌 송곳 둘 + 튀는 돌 조각 · 먼지
      for (let i = 0; i < 2; i++) c.pulse('shard', x + (i - 0.5) * H * 0.4, feet + h * 0.05, 380, H * 0.2, H * (0.7 + i * 0.2), i ? p.a : p.d, UNDER, { oy: 0.95, rot: (i - 0.5) * 0.5, delay: i * 40, depth: 299 });
      c.burst('shard', x, y, 7, h * 1.4, h * 3.2, 0.6, h * 0.16, h * 0.08, p.a, p.d, SPIN, h * 8, 0.3, -PI * 0.9, -PI * 0.1);
      c.burst('smoke', x, feet, 3, h * 0.4, h * 1.1, 0.6, h * 0.35, h * 0.8, p.b, p.a, UNDER, -h * 0.3, 1.6, -PI, 0);
      break;
    case 'lightning':
      // 때린 쪽에서 꽂히는 번개 + 사방으로 튀는 불꽃 + 별 모양 섬광
      c.bolt(x - dir * h * 1.1, y - h * 0.9, x, y, p.a, Math.max(2, h * 0.03), 190);
      c.pulse('star', x, y, 240, H * 0.6, H * 1.8, p.b, ADD, { rot: 0.3, rot1: 1.1 });
      c.burst('spark', x, y, 8, h * 2.5, h * 6, 0.2, h * 0.5, h * 0.1, p.b, p.a, ADD | ALIGN, 0, 3);
      break;
    case 'nature':
      // 덩굴 채찍 + 솟는 가시 + 흩날리는 잎
      c.pulse('cres', x, y, 280, H * 1.5, H * 0.9, p.a, ADD, { rot: ang + 0.5, rot1: ang - 1.1, ry: 0.9 });
      c.pulse('shard', x, feet + h * 0.05, 400, H * 0.15, H * 0.75, p.d, UNDER, { oy: 0.95, rot: -0.15 * dir, depth: 299 });
      c.burst('leaf', x, y, 8, h * 1, h * 2.6, 0.7, h * 0.18, h * 0.1, p.a, p.b, SPIN, h * 1.6, 1.3);
      break;
    case 'poison':
      // 터지는 독 방울 + 번지는 독 안개
      for (let i = 0; i < 2; i++) c.pulse('smoke', x + (i - 0.5) * H * 0.4, y, 460, H * 0.6, H * 1.3, i ? p.a : p.d, 0, { a: 0.6, delay: i * 60, rot: i * 2, rot1: i * 2 + 0.6 });
      c.burst('orb', x, y, 8, h * 1.2, h * 2.8, 0.5, h * 0.16, h * 0.04, p.a, p.b, ADD, h * 3, 1.4);
      break;
    case 'gravity':
      // 조여드는 고리 → 한순간 뒤 되튕기는 물결
      c.pulse('ring', x, y, 200, H * 2.0, H * 0.3, p.b, ADD);
      implode(c, 'orb', x, y, H * 1.0, 10, 0.22, h * 0.11, p.a, p.b);
      c.after(150, () => { c.pulse('wave', x, y, 260, H * 0.3, H * 1.9, p.b, ADD); c.burst('shard', x, y, 5, h * 1.5, h * 3.2, 0.45, h * 0.11, h * 0.05, p.a, p.d, SPIN, h * 3, 1); });
      break;
    case 'light':
      // 십자 빛줄기 + 비스듬한 작은 빛줄기 + 별
      for (let i = 0; i < 2; i++) c.pulse('spark', x, y, 280, H * 1.2, H * 2.8, p.b, ADD, { rot: i * PI * 0.5, ry: 1.5, a: 0.9 });
      c.pulse('spark', x, y, 240, H * 0.8, H * 1.9, p.d, ADD, { rot: PI * 0.25, ry: 1.3, a: 0.8, delay: 40 });
      c.burst('star', x, y, 6, h * 0.8, h * 2.4, 0.55, h * 0.2, h * 0.05, p.b, p.a, ADD | SPIN, 0, 1.6);
      break;
    case 'dark':
      // 검은 구멍 + 나란한 발톱 자국 셋 + 빨려드는 보랏빛
      c.pulse('orb', x, y, 320, H * 0.3, H * 0.9, 0x0c0418, 0, { a: 0.55 });
      for (let i = -1; i <= 1; i++) c.pulse('cres', x - dir * h * 0.1, y + i * h * 0.24, 230, H * 0.7, H * 1.35, i ? p.a : p.b, ADD, { rot: ang + 0.5 * dir, rot1: ang - 0.2 * dir, ry: 0.35, delay: (i + 1) * 35 });
      implode(c, 'spark', x, y, H * 0.9, 6, 0.24, h * 0.3, p.a, p.b);
      break;
    default:
      c.burst('star', x, y, 8, h * 1, h * 2.6, 0.45, h * 0.18, h * 0.05, p.a, p.b, ADD | SPIN, 0, 2);
  }
}

/** 스킬 · 필살기가 한 대상에게 떨어질 때 (그 원소만의 큰 그림). k = 크기 배율 (필살기 1.4) */
export function skill(c: FxCore, el: string, x: number, y: number, h: number, dir: number, k = 1): void {
  const p = palOf(el), feet = y + h * 0.48, H = h * k;
  switch (el) {
    case 'fire':
      c.pulse(art(el, 'pillar'), x, feet + h * 0.06, 520, H * 1.3, H * 2.3, null, ADD, { oy: 0.94 });
      c.pulse('dot', x, feet, 480, H * 1.2, H * 2.6, p.d, ADD | UNDER, { ry: 0.4, a: 0.7 });
      c.rise('dot', x, feet, H * 0.9, H * 0.3, 14, h * 1.2, h * 3, 0.8, h * 0.13, h * 0.02, p.a, p.b, ADD, 0, h * 0.8);
      break;
    case 'water':
      c.pulse('ring', x, feet, 420, H * 0.3, H * 2, p.b, ADD | UNDER, { ry: 0.32 });
      c.pulse('ring', x, feet, 480, H * 0.2, H * 1.5, p.a, ADD | UNDER, { ry: 0.32, delay: 110 });
      c.pulse(art(el, 'pillar'), x, feet + h * 0.06, 460, H * 1.1, H * 1.9, null, ADD, { oy: 0.94 });
      c.burst('drop', x, feet - h * 0.2, 14, h * 1.6, h * 3.6, 0.7, h * 0.13, h * 0.07, p.a, p.b, ADD | ALIGN, h * 7, 0.3, -PI * 0.85, -PI * 0.15, 1.2);
      break;
    case 'wind':
      for (let i = 0; i < 3; i++) c.pulse('cres', x, y, 300, H * 1.0, H * 1.7, i === 1 ? p.b : p.a, ADD, { rot: i * 2.1, rot1: i * 2.1 + 2.4 * dir, delay: i * 60, ry: 0.8 });
      swirl(c, 'leaf', x, y, H * 0.7, 9, 0.6, h * 0.14, p.a, p.d, SPIN);
      swirl(c, 'spark', x, y, H * 0.8, 8, 0.4, h * 0.45, p.b, p.a, ADD | ALIGN);
      break;
    case 'earth':
      c.crack(x, feet, H * 1.1, p.a, 800, 6);
      for (let i = 0; i < 4; i++) c.pulse('shard', x + (i - 1.5) * H * 0.3, feet + h * 0.05, 420, H * 0.2, H * rnd(0.7, 1.1), i % 2 ? p.a : p.d, UNDER, { oy: 0.95, delay: i * 45, rot: (i - 1.5) * 0.22, depth: 299 });
      c.burst('shard', x, feet, 10, h * 1.5, h * 3.4, 0.7, h * 0.14, h * 0.08, p.a, p.d, SPIN, h * 8, 0.3, -PI * 0.9, -PI * 0.1);
      c.burst('smoke', x, feet, 5, h * 0.5, h * 1.4, 0.7, h * 0.4, h * 0.9, p.b, p.a, UNDER, -h * 0.3, 1.6, -PI, 0);
      break;
    case 'lightning':
      c.bolt(x + rnd(-0.5, 0.5) * h, -10, x, y, p.a, Math.max(3, h * 0.035), 230);
      c.after(90, () => c.bolt(x + rnd(-0.8, 0.8) * h, -10, x, y + h * 0.2, p.b, Math.max(2, h * 0.025), 200));
      c.pulse('dot', x, y, 200, H * 1.6, H * 2.2, p.b, ADD, { a: 0.8 });
      c.burst('spark', x, y, 14, h * 2.5, h * 6, 0.22, h * 0.45, h * 0.1, p.b, p.a, ADD | ALIGN, 0, 3);
      c.pulse('ring', x, feet, 300, H * 0.3, H * 1.8, p.a, ADD | UNDER, { ry: 0.32 });
      break;
    case 'nature':
      for (let i = 0; i < 2; i++) c.pulse('cres', x, y, 360, H * 1.5, H * 0.9, i ? p.b : p.d, ADD, { rot: i * PI + 0.4, rot1: i * PI + 0.4 - 1.6, delay: i * 70, ry: 0.9 });
      for (let i = 0; i < 3; i++) c.pulse('shard', x + (i - 1) * H * 0.3, feet + h * 0.05, 440, H * 0.15, H * rnd(0.55, 0.85), p.d, UNDER, { oy: 0.95, delay: i * 50, rot: (i - 1) * 0.3, depth: 299 });
      swirl(c, 'leaf', x, y, H * 0.8, 14, 0.8, h * 0.16, p.a, p.b, SPIN);
      break;
    case 'poison':
      for (let i = 0; i < 3; i++) c.pulse('smoke', x + (i - 1) * H * 0.3, y + h * 0.1, 620, H * 0.8, H * 1.5, i === 1 ? p.a : p.d, 0, { a: 0.6, delay: i * 70, rot: i * 2, rot1: i * 2 + 0.6 });
      c.rise('orb', x, feet, H * 1.1, H * 0.5, 14, h * 0.6, h * 1.6, 0.9, h * 0.07, h * 0.16, p.a, p.b, ADD | INOUT, 0, h * 0.7);
      c.burst('drop', x, y - h * 0.5, 6, h * 0.2, h * 0.8, 0.6, h * 0.1, h * 0.06, p.a, p.d, 0, h * 5, 0, 0, PI, 1.3);
      break;
    case 'gravity':
      c.pulse('orb', x, y, 420, H * 0.2, H * 1.0, 0x120a30, 0, { a: 0.85 });
      c.pulse('ring', x, y, 300, H * 2.4, H * 0.4, p.a, ADD);
      c.pulse('ring', x, y, 300, H * 2.0, H * 0.3, p.b, ADD, { delay: 120 });
      implode(c, 'orb', x, y, H * 1.3, 16, 0.34, h * 0.11, p.a, p.b);
      c.after(330, () => { c.pulse('wave', x, y, 300, H * 0.4, H * 2.3, p.b, ADD); c.burst('shard', x, y, 8, h * 1.5, h * 3.5, 0.5, h * 0.11, h * 0.05, p.a, p.d, SPIN, h * 3, 1); });
      break;
    case 'light':
      c.pulse('spark', x, feet, 480, H * 4.2, H * 4.6, p.b, ADD, { rot: PI / 2, ry: 1.7, ox: 0.92, a: 0.9 });
      c.pulse('spark', x, feet, 380, H * 4.2, H * 4.4, p.a, ADD, { rot: PI / 2, ry: 3.2, ox: 0.92, a: 0.5 });
      c.pulse('ring', x, feet, 420, H * 0.3, H * 1.9, p.a, ADD | UNDER, { ry: 0.32 });
      c.burst('star', x, y, 10, h * 0.8, h * 2.4, 0.6, h * 0.2, h * 0.05, p.b, p.a, ADD | SPIN, -h * 0.8, 1.5);
      break;
    case 'dark':
      c.pulse('orb', x, y, 460, H * 0.3, H * 1.5, 0x0c0418, 0, { a: 0.8 });
      for (let i = 0; i < 2; i++) c.pulse('cres', x, y, 280, H * 1.1, H * 1.8, i ? p.b : p.a, ADD, { rot: i ? 2.2 : -0.9, rot1: i ? 0.4 : 0.9, delay: 60 + i * 80, ry: 0.75 });
      c.rise('smoke', x, feet, H * 0.9, H * 0.4, 6, h * 0.5, h * 1.3, 0.9, h * 0.3, h * 0.6, p.d, 0x1a0a30, INOUT, 0, h * 0.4);
      implode(c, 'spark', x, y, H * 1.1, 10, 0.3, h * 0.35, p.a, p.b);
      break;
    default:
      c.pulse('wave', x, y, 360, H * 0.4, H * 2, p.b, ADD);
      c.burst('star', x, y, 12, h * 1, h * 3, 0.5, h * 0.2, h * 0.05, p.a, p.b, ADD | SPIN, 0, 2);
  }
}

/**
 * 적 한쪽을 쓸고 지나간다 (전체 · 한 줄 스킬). x0 → x1 = 쓰는 쪽에서 먼 쪽으로, yT … yB = 그 줄의 발 높이, ms = 걸리는 시간.
 * big = 필살기 (더 많이, 끝에 큰 마무리)
 */
export function sweep(c: FxCore, el: string, x0: number, x1: number, yT: number, yB: number, h: number, ms: number, big: boolean): void {
  const p = palOf(el), dir = x1 > x0 ? 1 : -1, mx = (x0 + x1) / 2, my = (yT + yB) / 2 - h * 0.45, span = Math.abs(x1 - x0), tall = yB - yT + h * 1.3;
  const steps = c.lite ? 4 : big ? 8 : 6;
  let done = 0;
  const along = (emit: (x: number, y: number, i: number) => void): void => c.tick(ms, (k) => { while (done < Math.min(steps, Math.floor(k * steps) + 1)) { emit(x0 + (x1 - x0) * ((done + 0.5) / steps), done % 2 ? yB : yT, done); done++; } });
  switch (el) {
    case 'fire':
      along((x, y, i) => {
        if (i % 2 === 0 || big) c.pulse(art(el, 'pillar'), x, y + h * 0.06, 460, h * 1.1, h * (big ? 2.3 : 1.8), null, ADD, { oy: 0.94 });
        c.rise('dot', x, y, span / steps, h * 0.4, 5, h * 1.2, h * 3.2, 0.8, h * 0.14, h * 0.02, p.a, p.b, ADD, 0, h);
        c.pulse('dot', x, y, 420, h * 1.2, h * 2.4, p.d, ADD | UNDER, { ry: 0.4, a: 0.6 });
      });
      break;
    case 'water':
      c.pulse('cres', x0, my, ms + 120, tall * 0.8, tall * 1.25, p.a, ADD, { x1, rot: dir > 0 ? 0 : PI, ry: 1.1, a: 0.9 });
      c.pulse('cres', x0 - dir * h * 0.3, my, ms + 160, tall * 0.7, tall * 1.1, p.b, ADD, { x1: x1 - dir * h * 0.3, rot: dir > 0 ? 0 : PI, ry: 1.1, a: 0.7, delay: 50 });
      along((x, y) => {
        c.burst('drop', x, y - h * 0.3, 5, h * 1.5, h * 3.4, 0.7, h * 0.13, h * 0.07, p.a, p.b, ADD | ALIGN, h * 7, 0.3, -PI * 0.9, -PI * 0.1, 1.2);
        c.pulse('ring', x, y, 420, h * 0.3, h * 1.6, p.b, ADD | UNDER, { ry: 0.32 });
      });
      break;
    case 'wind':
      for (let i = 0; i < 3; i++) c.pulse('cres', x0, my + (i - 1) * tall * 0.26, ms, h * 1.2, h * 1.9, i === 1 ? p.b : p.a, ADD, { x1: x1 + dir * h, rot: dir > 0 ? 0 : PI, ry: 0.7, delay: i * 55 });
      along((x, y) => {
        c.burst('spark', x - dir * h, y - rnd(0.1, 1) * h, 4, h * 5, h * 9, 0.22, h * 0.9, h * 0.3, p.b, p.a, ADD | ALIGN, 0, 1.5, dir > 0 ? -0.12 : PI - 0.12, dir > 0 ? 0.12 : PI + 0.12);
        swirl(c, 'leaf', x, y - h * 0.4, h * 0.7, 3, 0.7, h * 0.14, p.a, p.d, SPIN);
      });
      break;
    case 'earth':
      along((x, y, i) => {
        c.crack(x, y, h * 0.9, p.a, 800, 4);
        c.pulse('shard', x, y + h * 0.05, 420, h * 0.2, h * rnd(0.8, 1.2) * (big ? 1.25 : 1), i % 2 ? p.a : p.d, UNDER, { oy: 0.95, rot: rnd(-0.25, 0.25), depth: 299 });
        c.burst('shard', x, y, 4, h * 1.4, h * 3.2, 0.7, h * 0.13, h * 0.07, p.a, p.d, SPIN, h * 8, 0.3, -PI * 0.9, -PI * 0.1);
        c.burst('smoke', x, y, 2, h * 0.5, h * 1.2, 0.7, h * 0.4, h * 0.9, p.b, p.a, UNDER, -h * 0.3, 1.6, -PI, 0);
      });
      break;
    case 'lightning':
      c.bolt(x0, my, x1, my + rnd(-0.3, 0.3) * h, p.a, Math.max(3, h * 0.03), ms + 80);
      along((x, y, i) => {
        c.bolt(x + rnd(-0.6, 0.6) * h, -10, x, y - h * 0.3, i % 2 ? p.b : p.a, Math.max(2, h * 0.03), 200);
        c.burst('spark', x, y - h * 0.4, 5, h * 2.5, h * 6, 0.2, h * 0.45, h * 0.1, p.b, p.a, ADD | ALIGN, 0, 3);
        c.pulse('dot', x, y - h * 0.4, 180, h * 1.3, h * 1.9, p.b, ADD, { a: 0.7 });
      });
      break;
    case 'nature':
      along((x, y, i) => {
        c.burst('leaf', x - dir * h, y - rnd(0.1, 1) * h, 5, h * 3, h * 6, 0.6, h * 0.17, h * 0.1, p.a, p.b, SPIN, h * 0.8, 1, dir > 0 ? -0.3 : PI - 0.3, dir > 0 ? 0.3 : PI + 0.3);
        c.pulse('shard', x, y + h * 0.05, 440, h * 0.15, h * rnd(0.6, 0.95), i % 2 ? p.d : p.a, UNDER, { oy: 0.95, rot: rnd(-0.35, 0.35), depth: 299 });
        if (i % 2 === 0) c.pulse('cres', x, y - h * 0.45, 320, h * 1.3, h * 0.8, p.b, ADD, { rot: rnd(0, TAU), rot1: rnd(0, TAU), ry: 0.9, a: 0.8 });
      });
      break;
    case 'poison':
      along((x, y, i) => {
        c.pulse('smoke', x, y - h * 0.35, 760, h * 1.1, h * 2.1, i % 2 ? p.a : p.d, 0, { a: 0.6, rot: i, rot1: i + 0.7, x1: x + dir * h * 0.5 });
        c.rise('orb', x, y, span / steps, h * 0.5, 5, h * 0.6, h * 1.6, 0.9, h * 0.07, h * 0.16, p.a, p.b, ADD | INOUT, 0, h * 0.7);
      });
      break;
    case 'gravity':
      c.pulse('orb', mx, my, ms + 260, h * 0.3, h * (big ? 2.2 : 1.6), 0x120a30, 0, { a: 0.85 });
      c.pulse('ring', mx, my, ms, span * 1.9, h * 0.5, p.a, ADD);
      c.pulse('ring', mx, my, ms, span * 1.5, h * 0.4, p.b, ADD, { delay: 110 });
      implode(c, 'orb', mx, my, span * 0.8, big ? 30 : 20, (ms / 1000) * 0.9, h * 0.12, p.a, p.b);
      implode(c, 'shard', mx, my, span * 0.7, 8, (ms / 1000) * 0.9, h * 0.13, p.d, p.a);
      c.after(ms, () => { c.pulse('wave', mx, my, 360, h * 0.5, span * 1.8, p.b, ADD); c.burst('orb', mx, my, 14, h * 2, h * 5, 0.5, h * 0.1, h * 0.03, p.a, p.b, ADD, 0, 2); });
      break;
    case 'light':
      along((x, y, i) => {
        c.pulse('spark', x, y, 460, h * 4.4, h * 4.8, i % 2 ? p.a : p.b, ADD, { rot: PI / 2, ry: 1.5, ox: 0.92, a: 0.9 });
        c.pulse('ring', x, y, 380, h * 0.3, h * 1.5, p.a, ADD | UNDER, { ry: 0.32 });
        c.burst('star', x, y - h * 0.5, 4, h * 0.8, h * 2.2, 0.6, h * 0.2, h * 0.05, p.b, p.a, ADD | SPIN, -h * 0.8, 1.5);
      });
      break;
    case 'dark':
      c.pulse('cres', x0, my, ms + 140, tall * 0.9, tall * 1.3, p.a, ADD, { x1, rot: dir > 0 ? 0 : PI, ry: 1.1 });
      c.pulse('cres', x0 - dir * h * 0.25, my, ms + 140, tall * 0.9, tall * 1.3, 0x0c0418, 0, { x1: x1 - dir * h * 0.25, rot: dir > 0 ? 0 : PI, ry: 1.1, a: 0.8 });
      along((x, y, i) => {
        c.pulse('smoke', x, y - h * 0.4, 620, h * 0.9, h * 1.7, i % 2 ? 0x1a0a30 : p.d, 0, { a: 0.65 });
        implode(c, 'spark', x, y - h * 0.4, h * 0.9, 4, 0.28, h * 0.32, p.a, p.b);
      });
      break;
    default:
      along((x, y) => { c.pulse('wave', x, y - h * 0.4, 340, h * 0.4, h * 1.8, p.b, ADD); c.burst('star', x, y - h * 0.4, 5, h, h * 3, 0.5, h * 0.2, h * 0.05, p.a, p.b, ADD | SPIN, 0, 2); });
  }
  if (big) c.after(ms * 0.9, () => {
    // 마무리: 큰 물결 고리 + 오래 남는 알갱이
    c.pulse('wave', mx, my, 520, h * 0.6, span * 2.4, p.b, ADD, { a: 0.9 });
    c.pulse('dot', mx, my, 420, span * 1.2, span * 2.2, p.a, ADD, { a: 0.55 });
    c.rise(bitOf(el), mx, yB, span * 1.2, tall * 0.8, c.lite ? 8 : 20, h * 0.25, h * 0.9, 1.7, h * 0.11, h * 0.04, p.a, p.b, ADD | INOUT | (el === 'wind' || el === 'nature' || el === 'earth' ? SPIN : 0), 0, h * 0.5);
  });
}

/** 쓰는 쪽에 기운이 모인다 (스킬 · 필살기를 쓰기 직전). big = 필살기 */
export function cast(c: FxCore, el: string, x: number, y: number, h: number, big: boolean): void {
  const p = palOf(el), feet = y + h * 0.48;
  c.pulse('ring', x, feet, big ? 520 : 320, h * (big ? 2.6 : 1.8), h * 0.5, p.a, ADD | UNDER, { ry: 0.32 });
  c.pulse('dot', x, y, big ? 480 : 300, h * 0.6, h * (big ? 2 : 1.4), p.a, ADD, { a: 0.5 });
  implode(c, bitOf(el) === 'shard' || bitOf(el) === 'leaf' || bitOf(el) === 'drop' ? 'dot' : bitOf(el), x, y, h * (big ? 1.3 : 0.9), big ? 16 : 8, big ? 0.4 : 0.26, h * 0.1, p.a, p.b);
  if (big) {
    c.rise('spark', x, feet, h * 1.1, h * 0.2, 12, h * 2.5, h * 5, 0.45, h * 0.6, h * 0.2, p.b, p.a, ADD | ALIGN, 0, 0);
    c.pulse('wave', x, feet, 460, h * 0.4, h * 2.6, p.b, ADD | UNDER, { ry: 0.32, delay: 120 });
  }
}

/** 회복 · 강화 스킬을 쓰는 쪽: 발밑 고리와 피어오르는 원소 조각 */
export function support(c: FxCore, el: string, x: number, y: number, h: number, big: boolean): void {
  const p = palOf(el), feet = y + h * 0.48;
  c.pulse('ring', x, feet, 460, h * 0.4, h * (big ? 2.6 : 1.9), p.a, ADD | UNDER, { ry: 0.32 });
  c.pulse('ring', x, feet, 460, h * 0.3, h * (big ? 2.1 : 1.5), p.b, ADD | UNDER, { ry: 0.32, delay: 110 });
  c.rise(bitOf(el) === 'shard' ? 'star' : bitOf(el), x, feet, h * 0.9, h * 0.2, big ? 14 : 8, h * 0.5, h * 1.5, 0.9, h * 0.1, h * 0.05, p.a, p.b, ADD | INOUT, 0, h * 0.4);
  c.pulse('star', x, y - h * 0.7, 420, h * 0.3, h * 0.9, p.b, ADD, { rot: 0, rot1: 1.2 });
}

/** 날아가는 것 (원거리 · 마법): ms 뒤에 닿는다. 꼬리를 남긴다. 번개는 바로 잇는 줄기 */
export function shoot(c: FxCore, el: string, x0: number, y0: number, x1: number, y1: number, h: number, ms: number, magic: boolean): void {
  if (c.soft) return;
  const p = palOf(el);
  if (el === 'lightning') { c.bolt(x0, y0, x1, y1, p.a, Math.max(2, h * 0.028), ms + 60); c.pulse('dot', x0, y0, 160, h * 0.5, h * 0.9, p.b, ADD); return; }
  const ang = Math.atan2(y1 - y0, x1 - x0), len = Math.hypot(x1 - x0, y1 - y0);
  const head: Frame = el === 'wind' ? 'cres' : el === 'earth' ? 'shard' : el === 'water' ? 'orb' : magic || el === 'poison' || el === 'gravity' || el === 'dark' ? 'orb' : 'spark';
  const hs = h * (head === 'cres' ? 0.75 : head === 'spark' ? 1.1 : 0.34);
  // 쏘는 순간: 총구의 빛과 퍼지는 고리
  c.pulse('dot', x0, y0, 170, h * 0.5, h * 1.2, p.b, ADD);
  c.pulse('ring', x0, y0, 220, h * 0.2, h * 1.0, p.a, ADD, { a: 0.8 });
  // 머리 뒤로 길게 늘어지는 빛 꼬리 (머리보다 조금 뒤를 따라간다) + 원소 색 후광 + 머리
  c.pulse('spark', x0, y0, ms, h * 0.8, Math.max(h * 1.6, len * 0.55), p.a, ADD, { x1: x1 - Math.cos(ang) * h * 0.5, y1: y1 - Math.sin(ang) * h * 0.5, rot: ang, ry: 1.6, a: 0.75 });
  c.pulse('dot', x0, y0, ms, h * 0.7, h * 1.0, p.a, ADD, { x1, y1, a: 0.85 });
  c.pulse(head, x0, y0, ms, hs, hs, head === 'shard' ? p.a : p.b, head === 'shard' ? 0 : ADD, { x1, y1, rot: head === 'shard' ? 0 : ang, rot1: head === 'shard' ? 9 * Math.sign(x1 - x0) : ang, a: 1 });
  // 꼬리: 머리가 간 자리에 조각을 흘린다 (pulse 와 같은 감속 곡선)
  const trail = bitOf(el), flags = trail === 'leaf' || trail === 'shard' ? SPIN : ADD;
  let last = -1;
  const n = c.lite ? 6 : 14;
  c.tick(ms, (k) => {
    const e = 1 - (1 - k) * (1 - k), i = Math.floor(k * n);
    if (i === last) return;
    last = i;
    const x = x0 + (x1 - x0) * e, y = y0 + (y1 - y0) * e;
    c.p(trail === 'spark' || trail === 'star' ? 'dot' : trail, x, y, rnd(-0.4, 0.4) * h, rnd(-0.4, 0.4) * h, 0.36, h * 0.17, h * 0.03, Math.random() < 0.5 ? p.a : p.b, flags, trail === 'drop' || trail === 'shard' ? h * 3 : 0, 1);
    c.p('dot', x, y, 0, 0, 0.24, h * 0.3, h * 0.05, p.a, ADD);
  });
}
