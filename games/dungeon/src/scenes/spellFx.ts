/**
 * 주문이 풀리는 순간의 연출 (PRD 「주문 연출」: 화려하게 — 주문마다 다르게). 마법 반지는 그 주문과 같은 연출.
 * 가운데 그림은 pixelfx (shared/pixelfx.js — 폭발 · 번개 · 서리 · 빛기둥 …, 2026-12-09 주인), 맞는 범위 고리 · 번쩍임 · 흔들림 · 날아가는 것은
 * 코드 그림 (fx.ts). pixelfx 그림을 못 읽었으면 (`pfx` 가 false) 예전 코드 그림으로 대신한다. 좌표는 화면 px.
 */
import type Phaser from 'phaser';
import { SPELL, type SpellId } from '../rules.ts';
import type { Fx } from './fx.ts';

export interface SpellLook { color: number; css: string; name: string }
/** 주문 색 (멈춤 마법진 · 이름 글자) */
export const SPELL_LOOK: Record<SpellId, SpellLook> = {
  arrow: { color: 0x9fd6ff, css: '#9fd6ff', name: '마법 화살' },
  fireball: { color: 0xff7a2a, css: '#ff9a3c', name: '화염구' },
  bolt: { color: 0xffe066, css: '#ffe066', name: '번개' },
  ice: { color: 0x7fe0ff, css: '#a8ecff', name: '얼음 폭풍' },
  haste: { color: 0x7be38a, css: '#9be27a', name: '가속' },
  meteor: { color: 0xff4d1a, css: '#ff6a3c', name: '대폭발' },
  heal: { color: 0x7be38a, css: '#9be27a', name: '치유' },
  hold: { color: 0xb388ff, css: '#c9a8ff', name: '붙잡기' },
  bless: { color: 0xffd34d, css: '#ffe066', name: '축복' },
  holy: { color: 0xfff0a0, css: '#fff3b0', name: '성스러운 일격' },
};

/** pixelfx 효과 하나 (기준점 = 땅 / center 면 그림 한가운데). delay = 틱. 그림이 없으면 false → 부르는 쪽이 코드 그림을 그린다 */
export type SpellPfx = (name: string, x: number, y: number, scale: number, o?: { center?: boolean; delay?: number; flip?: boolean }) => boolean;

export interface SpellCtx {
  fx: Fx;
  pfx: SpellPfx;
  cam: Phaser.Cameras.Scene2D.Camera;
  sfx: (name: string, o?: { rate?: number; volume?: number }) => void;
  /** 쓰는 사람 발 (화면 px) · 바라보는 쪽 */
  cx: number; cy: number; dir: number;
  /** 효과 가운데 (화염구 떨어지는 곳 등, 발 높이) */
  ex: number; ey: number;
  /** 맞은 요괴 (발 · 몸 높이). 마법 화살은 발마다 하나 (같은 요괴가 여러 번일 수 있다) */
  targets: { x: number; y: number; h: number }[];
  /** targets[i] 요괴가 지금 있는 곳 (몸 가운데, 화면 px) — 날아가는 동안 판이 돌아 요괴가 움직인다 (규칙 14). 없어졌으면 null */
  where?: (i: number) => { x: number; y: number } | null;
  /** 함께하는 사람 (치유 · 가속 · 축복) */
  party: { x: number; y: number }[];
}

const W = 960, H = 540;

/**
 * 주문마다 연출을 몇 배 천천히 보여 줄지 (2026-12-04 사용자: 너무 훅 지나감, 센 마법일수록 길게 — 얼음 폭풍 · 대폭발은 더욱 천천히).
 * 화면만 (규칙과 무관).
 */
export const SPELL_SLOW: Record<SpellId, number> = {
  // 2026-12-04 사용자: 전부 대폭발과 비슷하게 (센 것만 조금 더) → 3배는 느려서 예전(1배)과의 중간쯤으로
  arrow: 1.9, haste: 1.9, heal: 1.95, bless: 1.95, holy: 2, hold: 2, fireball: 2, bolt: 2, ice: 2.1, meteor: 2.1,
};
const rnd = (a: number, b: number) => a + Math.random() * (b - a);

export function playSpell(spell: SpellId, c: SpellCtx) {
  const k = SPELL_SLOW[spell];
  const m = c.fx.mark();
  drawSpell(spell, c, k);
  dress(spell, c);
  c.fx.stretch(m, k);
  flying(spell, c);
}

/**
 * 날아가 닿는 것 (규칙 14 — 피해는 닿는 틱에 들어간다): 늘이지 않고 규칙과 같은 틱 수로 그린다 (fx 는 1초에 60걸음 = 규칙 틱).
 * 마법 화살 → hitT + i × gapT 틱에 꽂힘 · 화염구 → flyT 틱에 바닥 · 대폭발 유성 → hitT + i × gapT 틱에 칸 i.
 */
function flying(spell: SpellId, c: SpellCtx) {
  const { fx } = c;
  const chest = c.cy - 90;
  if (spell === 'arrow') {
    const a = SPELL.arrow;
    c.targets.forEach((t, i) => {
      const lane = ((i % 3) - 1) * 14;
      const to = c.where ? () => { const q = c.where!(i); return q ? { x: q.x, y: q.y + lane * 0.5 } : null; } : null;
      fx.arrow(c.cx + c.dir * 30, chest + lane, t.x, t.y - t.h * 0.5 + lane * 0.5, i % 2 ? 0xd6aaff : 0x9fd6ff, i * a.gapT, a.hitT, null, to);
    });
  } else if (spell === 'fireball') {
    fx.fireLob(c.cx + c.dir * 30, chest, c.ex, c.ey - 20, SPELL.fireball.flyT, 0, 130);
  } else if (spell === 'meteor') {
    const m = SPELL.meteor, life = 20;
    for (let i = 0; i < m.n; i++) {
      const tx = meteorSlotX(i), ty = c.cy - 20;
      fx.streak(tx + 260, -60, tx, ty, 0xff4d1a, m.hitT + i * m.gapT - life, life, 14);
    }
  }
}

/** 대폭발 유성 칸 화면 x (규칙 magic.ts meteorSlotX 와 같다) */
const meteorSlotX = (i: number) => 60 + 105 * i;

export interface BlastCtx { fx: Fx; pfx: SpellPfx; cam: Phaser.Cameras.Scene2D.Camera; sfx: SpellCtx['sfx']; x: number; y: number; i: number }

/** 주문이 닿은 순간 (규칙의 blast 사건): 화살 꽂힘 · 화염구 폭발 · 유성 하나 */
export function playBlast(spell: 'arrow' | 'fireball' | 'meteor', c: BlastCtx) {
  const { fx } = c;
  if (spell === 'arrow') {
    if (!c.pfx('mana', c.x, c.y, 0.7, { center: true })) fx.burst(c.x, c.y, [0x9fd6ff, 0xd6aaff, 0xffffff], 16, 5, 7, 0);
    fx.ring(c.x, c.y, 6, 46, 0x9fd6ff, 16, 5, 1);
    c.sfx('twelveBow', { rate: 1.6, volume: 0.5 });
    return;
  }
  const k = SPELL_SLOW[spell];
  const m = fx.mark();
  const cam = { shake: (ms: number, a: number) => c.cam.shake(ms * k, a) };
  if (spell === 'fireball') {
    c.sfx('tankBigBoom');
    fx.flash(0.8, 0xffd0a0);
    cam.shake(320, 0.016);
    const big = c.pfx('bigboom', c.x, c.y + 6, 2.4);
    if (!big) fx.burst(c.x, c.y - 40, [0xff4d1a, 0xff9a3c, 0xffe066, 0xffffff], 110, 13, 15, 2);
    // 바깥 고리 = 맞는 범위 (가로 반지름 radius · 깊이 depth, 규칙 13)
    const fr = SPELL.fireball.radius, flat = SPELL.fireball.depth / SPELL.fireball.radius;
    fx.ring(c.x, c.y, 30, fr * 0.75, 0xff9a3c, 36, 16, flat);
    fx.ring(c.x, c.y, 10, fr * 0.55, 0xffe066, 26, 9, flat);
    if (big) {
      // 범위 안 곳곳에 작은 폭발 (가운데 큰 폭발보다 조금 늦게)
      for (let i = 0; i < 4; i++) c.pfx('boom', c.x + (i - 1.5) * fr * 0.36 + rnd(-14, 14), c.y + rnd(-10, 24), 1.1, { delay: 5 + i * 5 });
    } else {
      for (let i = 0; i < 6; i++) fx.burst(c.x + rnd(-fr, fr) * 0.55, c.y + rnd(-30, 20), [0xff7a2a, 0xffe066], 12, 4, 10, 3);
      fx.beam(c.x, c.y - 260, c.y, 90, 0xff7a2a, 26);
      for (let i = 0; i < 4; i++) fx.beam(c.x + rnd(-fr, fr) * 0.45, c.y - 180, c.y + rnd(-20, 20), 40, 0xff9a3c, 30, 4 + i * 4);
    }
    fx.ring(c.x, c.y, 60, fr, 0xff4d1a, 50, 10, flat);
  } else {
    if (c.i % 2 === 0) c.sfx('tankBoom', { volume: 0.6, rate: 0.9 + c.i * 0.03 });
    if (!c.pfx('boom', c.x, c.y + 10, 1.7)) fx.burst(c.x, c.y - 30, [0xff4d1a, 0xff9a3c, 0xffe066, 0xffffff], 50, 11, 14, 2);
    fx.ring(c.x, c.y, 20, 140, 0xff9a3c, 30, 12, 0.45);
    if (c.i === 0) fx.flash(0.6, 0xffd0a0);
    cam.shake(160, 0.02);
  }
  fx.stretch(m, k);
}

/**
 * 모든 주문에 얹는 꾸밈 (2026-12-04 사용자: 조금 더 화려하게): 쓰는 사람 둘레 마법진 고리 두 겹 · 솟는 빛 기둥 · 주문 색 반짝이,
 * 맞은 요괴마다 주문 색 고리 + 반짝이, 화면에 흩날리는 빛 가루.
 */
function dress(spell: SpellId, c: SpellCtx) {
  const { fx } = c;
  const col = SPELL_LOOK[spell].color;
  const cols = [col, 0xffffff, col];
  fx.ring(c.cx, c.cy, 30, 230, col, 44, 10, 0.35);
  fx.ring(c.cx, c.cy, 10, 150, 0xffffff, 34, 5, 0.35);
  fx.beam(c.cx, c.cy - 300, c.cy, 60, col, 34);
  fx.shards(c.cx, c.cy - 60, cols, 22, 4, 8, -0.03, 90);
  fx.burst(c.cx, c.cy - 90, cols, 26, 5, 7, 1.5);
  c.targets.forEach((t, i) => {
    fx.ring(t.x, t.y, 12, Math.max(60, t.h * 0.7), col, 36, 7, 0.35);
    fx.shards(t.x, t.y - t.h * 0.5, cols, 10, 4, 7, 0.05, t.h * 0.5, i * 3);
  });
  for (let i = 0; i < 18; i++) fx.shards(rnd(30, W - 30), rnd(60, H - 120), cols, 1, 1, 6, -0.02, 0, 30);
}

function drawSpell(spell: SpellId, c: SpellCtx, k: number) {
  const { fx, sfx } = c;
  // 화면 흔들림도 같은 배로 길게
  const cam = { shake: (ms: number, a: number) => c.cam.shake(ms * k, a) };
  const L = SPELL_LOOK[spell];
  const chest = c.cy - 90;
  switch (spell) {
    case 'arrow': {
      sfx('twelveMagic', { rate: 1.5 });
      fx.flash(0.55, 0xd6ecff);
      cam.shake(200, 0.008);
      // 화살처럼: 화살촉 · 깃이 있는 빛 화살이 한 발씩 차례로 곧게 날아가 꽂힌다 (2026-12-06 사용자: 번개 같아 보였다) — flying() 이 규칙 틱에 맞춰 그린다
      fx.burst(c.cx, chest, [0x9fd6ff, 0xffffff, 0xd6aaff], 50, 9, 9);
      fx.ring(c.cx, c.cy, 20, 170, 0x9fd6ff, 30, 8);
      fx.shards(c.cx, chest, [0x9fd6ff, 0xffffff], 18, 6, 9, 0.05);
      fx.ring(c.cx, chest, 10, 120, 0xd6aaff, 30, 6, 1);
      break;
    }
    case 'fireball': {
      // 쓰는 순간: 손에 불이 모인다 → 불덩이는 flying() 이 날려 보내고, 바닥에 닿으면 playBlast 가 터뜨린다 (규칙 14)
      sfx('twelveMagic', { rate: 0.7 });
      fx.flash(0.35, 0xffd0a0);
      fx.burst(c.cx + c.dir * 30, chest, [0xff4d1a, 0xff9a3c, 0xffe066], 40, 6, 9, 1);
      fx.ring(c.cx + c.dir * 30, chest, 40, 6, 0xff9a3c, 20, 6, 1);
      break;
    }
    case 'bolt': {
      sfx('tankBigBoom', { rate: 1.4 });
      fx.flash(0.9, 0xfff6c0);
      cam.shake(360, 0.014);
      const y = c.cy - 60;
      // 맞는 깊이 (± bolt.depth) 만큼 위아래로 퍼진 줄기 (규칙 14: 52 → 72)
      const band = SPELL.bolt.depth * 0.6;
      for (let k = 0; k < 5; k++) { const off = ((k - 2) / 2) * band; fx.lightning(c.dir > 0 ? c.cx : W, y + off, c.dir > 0 ? W : 0, y + off + rnd(-10, 10), 0xffe066, 22 + (k % 3) * 4, k === 2 ? 7 : 4, k * 2); }
      fx.lightning(0, y, W, y, 0xfff6c0, 30, 4, 6);
      c.targets.forEach((t, i) => {
        if (c.pfx('bolt', t.x, t.y + 8, 1.9, { delay: 4 + i * 3, flip: i % 2 === 1 })) return;
        fx.lightning(t.x + rnd(-20, 20), 0, t.x, t.y - t.h * 0.4, 0xffe066, 20, 6, 4 + i * 3);
        fx.burst(t.x, t.y - t.h * 0.5, [0xffe066, 0xffffff], 18, 6, 7);
      });
      fx.ring(c.cx, c.cy, 20, 200, 0xffe066, 26, 8);
      for (let i = 0; i < 6; i++) { const x = rnd(40, W - 40); if (c.pfx('bolt', x, c.cy + rnd(-band, band) * 0.6 + 8, 1.3, { delay: 6 + i * 4, flip: i % 2 === 0 })) continue; fx.lightning(x + rnd(-30, 30), -10, x, y + rnd(-10, 30), 0xfff6c0, 16, 4, 6 + i * 4); fx.burst(x, y + 10, [0xffe066, 0xffffff], 10, 4, 6); }
      break;
    }
    case 'ice': {
      sfx('twelveMagic', { rate: 0.6 });
      fx.flash(0.85, 0xd6f6ff);
      cam.shake(260, 0.01);
      for (let i = 0; i < 6; i++) fx.shards(rnd(40, W - 40), -10, [0xbff2ff, 0xffffff, 0x7fe0ff], 10, 2, 11, 0.18, 120, 30);
      fx.ring(W / 2, c.cy, 40, 520, 0xbff2ff, 40, 12, 0.3);
      fx.ring(W / 2, c.cy, 20, 380, 0xffffff, 50, 6, 0.3);
      for (let i = 0; i < 8; i++) fx.shards(rnd(40, W - 40), -10, [0xffffff, 0x7fe0ff], 8, 2, 14, 0.2, 160, 50);
      // 하늘에서 화면 전체로 내리는 눈 (2026-12-04 사용자: 양을 늘려 화면 전체로) — 가로로 고르게 · 시간차를 두고
      fx.snow(260, [0xffffff, 0xe8f8ff, 0xbff2ff], 70, W, H);
      // 땅에서 솟는 서리 고리 (쓰는 사람 발밑 크게) + 맞은 요괴마다 눈꽃
      c.pfx('nova', c.cx, c.cy, 3);
      c.targets.forEach((t, i) => {
        if (!c.pfx('frost', t.x, t.y, Math.max(1.4, t.h / 70), { delay: 6 + i * 2 })) fx.shards(t.x, t.y - t.h * 0.5, [0xbff2ff, 0xffffff], 16, 6, 10, 0.1);
        fx.ring(t.x, t.y, 10, 70, 0x7fe0ff, 30, 6, 0.4);
      });
      break;
    }
    case 'haste': {
      sfx('slide', { rate: 1.4 });
      fx.flash(0.4, 0xd8ffd0);
      for (let i = 0; i < 14; i++) { const y = rnd(80, H - 40); fx.streak(-40, y, W + 40, y + rnd(-20, 20), 0x9be27a, i * 2, 18, 4); }
      for (const p of c.party) {
        fx.ring(p.x, p.y, 20, 110, 0x9be27a, 30, 8); fx.ring(p.x, p.y, 10, 160, 0xffffff, 40, 4);
        if (c.pfx('wind', p.x, p.y, 2.4)) continue;
        fx.burst(p.x, p.y - 70, [0x9be27a, 0xffffff], 40, 6, 7, 2);
        for (let k = 0; k < 6; k++) fx.streak(p.x - 140, p.y - 30 - k * 18, p.x + 40, p.y - 30 - k * 18, 0xd8ffd0, k * 3, 12, 4);
      }
      break;
    }
    case 'meteor': {
      sfx('tankBigBoom');
      fx.flash(1, 0xffd0a0);
      // 유성은 flying() 이 규칙 틱에 맞춰 떨어뜨리고, 떨어지는 순간은 playBlast (규칙 14)
      fx.ring(W / 2, c.cy, 60, 620, 0xffe066, 60, 16, 0.35);
      for (const t of c.targets) fx.burst(t.x, t.y - t.h * 0.5, [0xffffff, 0xff9a3c], 10, 4, 8);
      break;
    }
    case 'heal': {
      sfx('tankHeal');
      fx.flash(0.4, 0xe0ffe0);
      for (const p of c.party) {
        const pic = c.pfx('healaoe', p.x, p.y, 1.5);
        if (!pic) { fx.beam(p.x, p.y - 320, p.y, 70, 0x7be38a, 46); fx.burst(p.x, p.y - 40, [0x9be27a, 0xffffff, 0xd8ffd0], 30, 3, 7, 3); }
        fx.ring(p.x, p.y, 20, 120, 0x9be27a, 36, 8);
        for (let k = 0; k < 6; k++) fx.number(p.x + rnd(-40, 40), p.y - rnd(60, 150), '+', '#9be27a', 26);
        if (!pic) fx.shards(p.x, p.y - 20, [0x9be27a, 0xffffff, 0xd8ffd0], 24, 3, 8, -0.06, 70);
        fx.ring(p.x, p.y, 10, 180, 0xd8ffd0, 46, 5);
      }
      break;
    }
    case 'hold': {
      sfx('twelveMagic', { rate: 0.7 });
      fx.flash(0.45, 0xe8d8ff);
      c.targets.forEach((t, i) => {
        // 땅에서 솟아 붙잡는 보라 손 (요괴 키에 맞춰) — 그림이 없으면 조여 드는 고리 두 겹
        if (!c.pfx('grasp', t.x, t.y + 4, Math.max(1.3, t.h / 62), { delay: i * 2 })) {
          fx.lightning(c.cx, chest, t.x, t.y - t.h * 0.5, 0xb388ff, 26, 4, i * 2);
          fx.ring(t.x, t.y - t.h * 0.5, t.h * 1.05, t.h * 0.62, 0xb388ff, 40, 9, 1);
          fx.ring(t.x, t.y - t.h * 0.5, t.h * 0.9, t.h * 0.58, 0xe8d8ff, 34, 5, 1);
          fx.shards(t.x, t.y - t.h * 0.5, [0xb388ff, 0xe8d8ff], 10, 3, 7, 0.02, t.h * 0.6);
        }
        fx.ring(t.x, t.y, 20, t.h * 0.8, 0xd6aaff, 34, 7, 0.35);
      });
      fx.ring(c.cx, c.cy, 20, 260, 0xb388ff, 34, 10, 0.4);
      break;
    }
    case 'bless': {
      sfx('survLevel', { rate: 1.2 });
      fx.flash(0.5, 0xfff3c0);
      for (const p of c.party) {
        if (!c.pfx('blessing', p.x, p.y, 2.2)) {
          fx.beam(p.x, p.y - 360, p.y, 90, 0xffd34d, 50);
          fx.shards(p.x, p.y - 220, [0xffe066, 0xffffff], 16, 3, 7, 0.08, 80);
          fx.shards(p.x, p.y - 20, [0xffe066, 0xffffff], 20, 3, 8, -0.05, 70);
        }
        fx.ring(p.x, p.y - 160, 40, 18, 0xffe066, 40, 6, 0.35);
        fx.ring(p.x, p.y, 20, 170, 0xffe066, 44, 7);
      }
      break;
    }
    case 'holy': {
      sfx('survLevel', { rate: 0.8 });
      fx.flash(0.75, 0xfffbe0);
      cam.shake(180, 0.006);
      const pic = c.pfx('pillar', c.cx, c.cy, 2.1);
      if (!pic) {
        fx.beam(c.cx, -20, c.cy, 130, 0xfff0a0, 54);
        fx.streak(c.cx - 120, chest, c.cx + 120, chest, 0xfff0a0, 6, 14, 10);
        fx.streak(c.cx, chest - 120, c.cx, chest + 80, 0xfff0a0, 6, 14, 10);
        fx.burst(c.cx, chest, [0xffffff, 0xfff0a0, 0xffe066], 60, 8, 9, 1);
        fx.shards(c.cx, chest, [0xfff0a0, 0xffffff], 30, 6, 9, 0.04);
      }
      fx.ring(c.cx, c.cy, 20, 180, 0xfff0a0, 40, 10);
      fx.ring(c.cx, chest, 10, 160, 0xffffff, 40, 6, 1);
      break;
    }
  }
  void L; void cam;
}
