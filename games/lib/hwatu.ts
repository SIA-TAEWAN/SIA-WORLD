/** 화투 테이블 화면 (시아맞고 2명 · 시아고스톱 3명이 같이 쓴다, 시작: startHwatu): 상대(위) · 바닥(가운데) · 나(아래). 손패를 눌러 내고, 고르기·고/스톱은 담요 위 팝업 */
import { bootGame, esc, sfx, type GameUI, type TableCtx, type TrackOpts } from './shell.ts';
import { worldRoot } from './world.ts';
import { cardBack, clamp, label, shortChips, sweepTable, tc, theme, viewSize } from './cards.ts';
import { soloPlay } from './solo-play.ts';
import { fxBurst, fxFlash, fxLater, fxPetals, fxRing, fxStop, fxWord, type FxTone } from './hwatu-fx.ts';
import { matgoChips, matgoMulText, matgoRiskText, matgoStopPreview } from './extras.ts';
import { CARDS, cardById, hwatuRules, type HwatuEngine, type MatgoPrivate, type MatgoPublic, type MatgoSummary } from '../../supabase/functions/_shared/matgo.ts';
import type PhaserNS from 'phaser';

type Ctx = TableCtx<MatgoPublic, MatgoPrivate>;

const DAN_NAME: Record<string, string> = { hong: '홍단', cheong: '청단', cho: '초단' };
/** 원래 화투 그림(식물·배경): SpriteCook으로 그린 12달 식물 (shared/images/hwatu/plant-MM.webp) */
const plantKey = (m: number) => `plant-${String(m).padStart(2, '0')}`;
const plantUrl = (m: number) => new URL(`shared/images/hwatu/${plantKey(m)}.webp`, worldRoot()).href;
/** 전통 화투 그림 (SpriteCook, shared/images/hwatu/cards/<카드 id>.png, 뒷면 back.png — 256색 PNG 라 webp 로 바꾸지 않음) */
const cardKey = (id: string) => `hw-${id}`;
const cardUrl = (id: string) => new URL(`shared/images/hwatu/cards/${id}.png`, worldRoot()).href;
const ANIMAL_KEY = ['', 'rat', 'ox', 'tiger', 'rabbit', 'dragon', 'snake', 'horse', 'sheep', 'monkey', 'rooster', 'dog', 'pig'];

/**
 * 화투 한 장 (id가 null이면 뒷면). 가운데 기준. 보통은 shared/images/hwatu/cards 그림을 그대로 쓴다.
 * 아래 코드 그림은 그림을 못 불러올 때만 (DESIGN.md 7장 예전 모양):
 * 크림 바탕, 모서리 8px(가로 60px 기준), 외곽선 2px · 광: --accent 테두리 + '광' 도장 · 띠: 홍·청·초단 색 띠 · 열끗: 캐릭터 크게 · 피: 발자국
 */
function hwatu(scene: PhaserNS.Scene, x: number, y: number, id: string | null, w: number, opts: { lift?: boolean; glow?: boolean; onClick?: () => void } = {}) {
  const T = theme();
  const C = T.COLOR;
  const h = Math.round(w * 1.55);
  const r = Math.max(4, (T.SHAPE.radiusHwatu * w) / 60);
  const line = Math.max(T.SHAPE.lineThin, w * 0.03);
  const depth = Math.max(2, w * 0.045);
  const c = scene.add.container(x, y - (opts.lift ? w * 0.14 : 0));
  // 판 정리 때 모을 수 있게 표시
  c.setData('kind', 'card');
  const g = scene.add.graphics();
  // 고를 수 있는 패: 노란 테두리로 강조
  if (opts.glow) {
    // 바깥 테두리는 얇게 (옆 패와 겹치지 않게: 패 사이 간격의 절반보다 작게). 대신 그림 위 안쪽에 두꺼운 노란 테두리를 더 그린다
    const pad = clamp(w * 0.03, 1.5, 3);
    g.fillStyle(C.primary, 1).fillRoundedRect(-w / 2 - pad, -h / 2 - pad, w + pad * 2, h + pad * 2 + depth, r + pad);
    g.lineStyle(1, C.outline, 1).strokeRoundedRect(-w / 2 - pad, -h / 2 - pad, w + pad * 2, h + pad * 2 + depth, r + pad);
  }
  g.fillStyle(C.outline, 1).fillRoundedRect(-w / 2, -h / 2 + depth, w, h, r);
  c.add(g);
  const art = cardKey(id ?? 'back');
  if (scene.textures.exists(art)) {
    // 전통 화투 그림: 테두리·둥근 모서리와 왼쪽 위 종류 표시(光 · 홍/청/초/비 · 열 · 쌍)가 그림에 들어 있다
    c.add(scene.add.image(0, 0, art).setDisplaySize(w, h));
    if (opts.glow) {
      // 낼 수 있는 패: 그림의 빨간 테두리 위에 두꺼운 노란 테두리 (카드 안쪽에 그려서 옆 패와 붙지 않는다)
      const lw = Math.max(2.5, w * 0.06);
      const gi = scene.add.graphics();
      gi.lineStyle(lw, C.primary, 1).strokeRoundedRect(-w / 2 + lw / 2, -h / 2 + lw / 2, w - lw, h - lw, Math.max(2, r - lw / 2));
      c.add(gi);
    }
    if (opts.onClick) {
      c.setSize(w, h).setInteractive({ useHandCursor: true });
      c.on('pointerdown', opts.onClick);
    }
    return c;
  }
  if (!id) {
    c.add(scene.add.image(0, 0, cardBack(scene, 'back-hwatu')).setDisplaySize(w, h));
    return c;
  }
  const card = cardById(id);
  g.fillStyle(C.panel, 1).fillRoundedRect(-w / 2, -h / 2, w, h, r);
  g.lineStyle(line, C.outline, 1).strokeRoundedRect(-w / 2, -h / 2, w, h, r);
  // 광: 금색 안쪽 테두리
  if (card.kind === 'gwang') g.lineStyle(Math.max(2.5, w * 0.05), C.accent, 1).strokeRoundedRect(-w / 2 + line * 1.8, -h / 2 + line * 1.8, w - line * 3.6, h - line * 3.6, r * 0.6);
  // 원래 화투 식물: 피는 식물이 주인공(진하게), 나머지는 캐릭터 뒤에 연하게
  if (scene.textures.exists(plantKey(card.month))) {
    const pl = scene.add.image(0, h * 0.04, plantKey(card.month));
    pl.setScale(Math.min((w * 0.86) / pl.width, (h * 0.8) / pl.height));
    pl.setAlpha(card.kind === 'pi' ? 0.95 : 0.4);
    c.add(pl);
  }
  const g2 = scene.add.graphics();
  c.add(g2);
  // 띠: 단 색 리본 (외곽선)
  if (card.kind === 'tti') {
    const col = card.dan ? T.HWATU[card.dan] : T.HWATU.plain;
    g2.fillStyle(col, 1).fillRect(-w * 0.13, -h * 0.3, w * 0.26, h * 0.6);
    g2.lineStyle(T.SHAPE.lineThin, C.outline, 1).strokeRect(-w * 0.13, -h * 0.3, w * 0.26, h * 0.6);
    if (card.dan) {
      c.add(
        scene.add
          .text(0, 0, DAN_NAME[card.dan].split('').join('\n'), { fontFamily: T.FONT, fontSize: `${Math.round(w * 0.17)}px`, color: tc('white'), align: 'center', lineSpacing: -w * 0.04 })
          .setOrigin(0.5),
      );
    }
  }
  // 캐릭터: 광·열끗은 크게, 띠는 작게 위쪽, 피는 없음
  const big = card.kind === 'yeol' || card.kind === 'gwang';
  const key = big ? `full-${ANIMAL_KEY[card.month]}` : `av-${ANIMAL_KEY[card.month]}`;
  if (card.kind !== 'pi' && scene.textures.exists(key)) {
    const img = scene.add.image(card.kind === 'tti' ? w * 0.26 : 0, card.kind === 'tti' ? -h * 0.3 : h * 0.08, key);
    if (big) img.setScale(Math.min((w * 0.8) / img.width, (h * 0.62) / img.height));
    else img.setScale((w * 0.36) / Math.max(img.width, img.height));
    c.add(img);
  }
  // 달: 왼쪽 위 키 배지 (바탕 --outline, 흰 숫자)
  const bw = Math.max(13, w * 0.28);
  const bh = Math.max(12, w * 0.24);
  const bx = -w / 2 + line + 2;
  const by = -h / 2 + line + 2;
  g2.fillStyle(C.outline, 1).fillRoundedRect(bx, by, bw, bh, Math.max(3, (T.SHAPE.radiusKey * w) / 60));
  c.add(scene.add.text(bx + bw / 2, by + bh / 2, `${card.month}`, { fontFamily: T.FONT, fontSize: `${Math.round(bh * 0.8)}px`, color: tc('white') }).setOrigin(0.5));
  // 광 도장: 오른쪽 위 둥근 도장 '광' (비광은 '비')
  if (card.kind === 'gwang') {
    const stampR = (cardW: number) => Math.max(7, cardW * 0.15);
    const sr = stampR(w);
    const off = line + sr + 2;
    const g4 = scene.add.graphics();
    g4.fillStyle(C.cardRed, 1).fillCircle(-off, off, sr);
    g4.lineStyle(T.SHAPE.lineThin, C.outline, 1).strokeCircle(-off, off, sr);
    const tx = scene.add.text(-off, off, card.bigwang ? '비' : '광', { fontFamily: T.FONT, fontSize: `${Math.round(sr * 1.15)}px`, color: tc('white') }).setOrigin(0.5);
    const stamp = scene.add.container(w / 2, -h / 2, [g4, tx]);
    c.add(stamp);
    steadyStamp(scene, c, stamp, w, stampR);
  }
  // 아래: 피 발자국 / 고도리·국진 태그
  if (card.kind === 'pi') {
    c.add(scene.add.text(0, h / 2 - line - 2, card.ssangpi ? '🐾🐾' : '🐾', { fontFamily: 'sans-serif', fontSize: `${Math.round(w * 0.24)}px` }).setOrigin(0.5, 1));
  } else if (card.godori || card.gukjin) {
    const t = scene.add
      .text(0, h / 2 - line - 2, card.godori ? '고도리' : '국진', {
        fontFamily: T.FONT,
        fontSize: `${Math.round(w * 0.18)}px`,
        color: tc('white'),
        backgroundColor: tc('pink'),
        padding: { x: 4, y: 1 },
      })
      .setOrigin(0.5, 1);
    c.add(t);
  }
  if (opts.onClick) {
    c.setSize(w, h).setInteractive({ useHandCursor: true });
    c.on('pointerdown', opts.onClick);
  }
  return c;
}

/**
 * '광' 도장 크기 맞추기.
 * 작은 패(먹은 패 칸)에서는 도장을 알아볼 수 있게 최소 크기로 그린다 (패에 견주면 크다). 그런데 먹는 패는 먹은 패 크기로 그린 뒤
 * 바닥 패 크기로 키워 놓고 바닥에서부터 날아가므로, 그대로 두면 먹자마자 — 아직 바닥에 있을 때부터 — '광' 글자만 커 보인다.
 * → 패가 커져 있는 동안에는 도장을 그 크기의 패에 맞는 크기로 줄여 두고, 먹은 패 자리로 가며 패가 작아질 때 제 크기가 되게 한다.
 */
function steadyStamp(scene: PhaserNS.Scene, card: PhaserNS.GameObjects.Container, stamp: PhaserNS.GameObjects.Container, w: number, stampR: (cardW: number) => number) {
  // 최소 크기에 걸리지 않는 큰 패는 그냥 같이 커지고 작아지면 된다
  if (stampR(w) <= stampR(w * 3) / 3 + 0.01) return;
  const fit = () => {
    const s = Math.abs(card.scaleY) || 1;
    // 지금 보이는 크기(s × w)의 패에 그렸을 도장 크기에 맞춘다 (판 정리처럼 패가 줄어들 때는 그대로)
    stamp.setScale(s > 1 ? stampR(s * w) / (s * stampR(w)) : 1);
  };
  scene.events.on('postupdate', fit);
  card.once('destroy', () => scene.events.off('postupdate', fit));
}

interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}
type Gfx = PhaserNS.GameObjects.Graphics;

/** 바느질 선: 둥근 사각형 둘레를 따라 짧은 선을 띄엄띄엄 (담요 가장자리 · 빈 자리 표시). 선 모양은 부르는 쪽에서 정한다 */
function stitch(g: Gfx, x: number, y: number, w: number, h: number, r: number, dash: number, gap: number) {
  const seg = (x1: number, y1: number, x2: number, y2: number) => {
    const len = Math.hypot(x2 - x1, y2 - y1);
    if (len < dash) return;
    const n = Math.max(1, Math.round(len / (dash + gap)));
    const unit = len / n;
    const l = (unit * dash) / (dash + gap);
    const ux = (x2 - x1) / len;
    const uy = (y2 - y1) / len;
    for (let i = 0; i < n; i++) {
      const a = i * unit + (unit - l) / 2;
      g.lineBetween(x1 + ux * a, y1 + uy * a, x1 + ux * (a + l), y1 + uy * (a + l));
    }
  };
  seg(x + r, y, x + w - r, y);
  seg(x + w, y + r, x + w, y + h - r);
  seg(x + w - r, y + h, x + r, y + h);
  seg(x, y + h - r, x, y + r);
  const arc = (cx: number, cy: number, a0: number) => {
    g.beginPath();
    g.arc(cx, cy, r, a0 + 0.3, a0 + Math.PI / 2 - 0.3);
    g.strokePath();
  };
  arc(x + w - r, y + r, -Math.PI / 2);
  arc(x + w - r, y + h - r, 0);
  arc(x + r, y + h - r, Math.PI / 2);
  arc(x + r, y + r, Math.PI);
}

/**
 * 담요: 초록 바탕에 연한 체크 무늬, 굵은 외곽선 + 아래 두께, 가장자리에는 크림색 바느질 선.
 * (평평한 단색 판 대신 포근한 놀이 담요 느낌. 색은 theme의 TABLE.matgo · MATGO)
 */
function drawMat(scene: PhaserNS.Scene, W: number, H: number) {
  const T = theme();
  const C = T.COLOR;
  const g = scene.add.graphics();
  const m = Math.max(4, Math.min(W, H) * 0.008);
  const d = T.SHAPE.depthPanel;
  const r = clamp(Math.min(W, H) * 0.06, 16, T.SHAPE.radiusPanelBig);
  const w = W - m * 2;
  const h = H - m * 2 - d;
  g.fillStyle(C.outline, 1).fillRoundedRect(m, m + d, w, h, r);
  g.fillStyle(T.TABLE.matgo, 1).fillRoundedRect(m, m, w, h, r);
  // 체크 무늬 (바느질 선 안쪽에만: 둥근 모서리 밖으로 나가지 않게)
  const inset = 10 + r * 0.3;
  const s = clamp(Math.min(W, H) * 0.075, 26, 46);
  const x1 = m + w - inset;
  const y1 = m + h - inset;
  g.fillStyle(T.MATGO.matLight, 1);
  for (let j = 0, y = m + inset; y < y1 - 1; j++, y += s) {
    for (let i = 0, x = m + inset; x < x1 - 1; i++, x += s) {
      if ((i + j) % 2 === 0) g.fillRect(x, y, Math.min(s, x1 - x), Math.min(s, y1 - y));
    }
  }
  g.lineStyle(T.SHAPE.lineBig, C.outline, 1).strokeRoundedRect(m, m, w, h, r);
  g.lineStyle(T.SHAPE.lineThin, C.panel, 0.95);
  stitch(g, m + 7, m + 7, w - 14, h - 14, Math.max(4, r - 7), 7, 6);
  return g;
}

/** 글자가 칸을 넘으면 뒤를 줄이고 '…' */
function fitText(tx: PhaserNS.GameObjects.Text, maxW: number) {
  let s = tx.text;
  while (tx.width > maxW && s.length > 1) {
    s = s.slice(0, -1);
    tx.setText(`${s}…`);
  }
  return tx;
}

type TagColor = 'pink' | 'teamA' | 'win' | 'accent' | 'track' | 'white';
interface PanelTag {
  text: string;
  color: TagColor;
  /** 통통 튀는 표시 (내 차례) */
  bounce?: boolean;
}
interface PanelOpts {
  name: string;
  avatar: string;
  /** 점수 (대기 중이면 null: 점수 방울을 그리지 않는다) */
  score: number | null;
  tags: PanelTag[];
  /** 점수 내역 (자리가 남을 때만) */
  sub?: string;
  turn: boolean;
  /** 오른쪽에 비워 둘 너비 (상대 손패 뒷면이 놓이는 자리) */
  reserve?: number;
  /** 점수가 오를 때 방울이 통 튀게: 자리를 가리는 이름 ('방:자리'). 없으면 튀지 않는다 */
  popKey?: string;
}

/** 자리별 마지막으로 그린 점수와 오른 때 (화면에 이미 나온 점수의 차이만 본다. 판을 다시 그려도 튀는 동작이 이어지게 시각을 적어 둔다) */
const scoreSeen = new Map<string, { score: number; at: number; gain: number }>();
const SCORE_POP_MS = 520;
const calmMotion = typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

/** 한마디(이모티콘) 말풍선 자리: 자리 판의 아바타 쪽. 위쪽 자리(상대)는 판 아래에, 아래쪽 자리(나)는 판 위에 띄운다 */
function sayAnchor(t: Ctx, seat: number, R: Rect, below: boolean) {
  const x = R.x + R.h / 2 + 24;
  if (below) t.anchor(`seat-below:${seat}`, x, R.y + R.h + 4);
  else t.anchor(`seat:${seat}`, x, R.y - 2);
}

/**
 * 자리 판: 큰 원형 아바타 + 이름 + 꼬리표(차례·고·흔들기) + 큰 점수 방울.
 * 차례인 사람은 판이 노랗게 바뀌고 바깥 흰 테두리가 깜빡이며 '내 차례!' 꼬리표가 통통 튄다.
 */
function playerPanel(scene: PhaserNS.Scene, R: Rect, o: PanelOpts) {
  const T = theme();
  const C = T.COLOR;
  const { x, y, w, h } = R;
  const depth = T.SHAPE.depthButton;
  const r = Math.min(h / 2, T.SHAPE.radiusPanel);
  if (o.turn) {
    const ring = scene.add.graphics();
    ring.lineStyle(T.SHAPE.lineBig, C.white, 1).strokeRoundedRect(x - 4, y - 4, w + 8, h + 8 + depth, r + 4);
    scene.tweens.add({ targets: ring, alpha: { from: 1, to: 0.2 }, duration: 620, yoyo: true, repeat: -1, ease: 'Sine.easeInOut' });
  }
  const g = scene.add.graphics();
  g.fillStyle(C.outline, 1).fillRoundedRect(x, y + depth, w, h, r);
  g.fillStyle(o.turn ? C.primary : C.panel, 1).fillRoundedRect(x, y, w, h, r);
  g.lineStyle(T.SHAPE.line, C.outline, 1).strokeRoundedRect(x, y, w, h, r);
  // 아바타: 판보다 살짝 크게 튀어나온 원
  const ra = h / 2 + 3;
  const ax = x + ra - 3;
  const ay = y + h / 2;
  g.fillStyle(C.outline, 1).fillCircle(ax, ay + 2, ra);
  g.fillStyle(C.white, 1).fillCircle(ax, ay, ra);
  g.lineStyle(T.SHAPE.line, C.outline, 1).strokeCircle(ax, ay, ra);
  const face = scene.textures.exists(`avc-${o.avatar}`) ? `avc-${o.avatar}` : `av-${o.avatar}`;
  if (scene.textures.exists(face)) {
    const img = scene.add.image(ax, ay, face);
    img.setScale((ra * 2 - 5) / Math.max(img.width, img.height));
  }
  // 점수 방울 (오른쪽)
  let right = x + w - (o.reserve ?? 0) - 7;
  if (o.score !== null) {
    const sh = Math.min(h - 10, 46, w * 0.2);
    const num = scene.add.text(0, 0, `${o.score}`, { fontFamily: T.FONT, fontSize: `${Math.round(sh * 0.66)}px`, color: tc('ink') }).setOrigin(0, 0.5);
    const unit = scene.add.text(0, 0, '점', { fontFamily: T.FONT, fontSize: `${Math.round(sh * 0.38)}px`, color: tc('inkSoft') }).setOrigin(0, 0.5);
    const sw = Math.max(sh * 1.35, num.width + unit.width + sh * 0.5);
    const sx = right - sw;
    const sy = y + (h - sh) / 2;
    g.fillStyle(C.outline, 1).fillRoundedRect(sx, sy + 2, sw, sh, sh / 2);
    g.fillStyle(o.turn ? C.white : C.primary, 1).fillRoundedRect(sx, sy, sw, sh, sh / 2);
    g.lineStyle(T.SHAPE.lineThin, C.outline, 1).strokeRoundedRect(sx, sy, sw, sh, sh / 2);
    const tw = num.width + 2 + unit.width;
    num.setPosition(sx + (sw - tw) / 2, sy + sh / 2);
    unit.setPosition(num.x + num.width + 2, sy + sh / 2 + sh * 0.1);
    // 점수가 올랐다: 숫자가 통 튀고 '+N' 이 떠오른다
    if (o.popKey && !calmMotion) {
      const now = performance.now();
      const seen = scoreSeen.get(o.popKey);
      if (!seen || o.score < seen.score) scoreSeen.set(o.popKey, { score: o.score, at: 0, gain: 0 });
      else if (o.score > seen.score) scoreSeen.set(o.popKey, { score: o.score, at: now, gain: o.score - seen.score });
      const rec = scoreSeen.get(o.popKey)!;
      const p = (now - rec.at) / SCORE_POP_MS;
      if (rec.at && p < 1) {
        const rest = SCORE_POP_MS * (1 - p);
        const cx = num.x + num.width / 2;
        num.setOrigin(0.5, 0.5).setX(cx).setScale(1 + 0.55 * (1 - p));
        scene.tweens.add({ targets: num, scale: 1, duration: rest, ease: 'Back.easeOut' });
        const up = scene.add
          .text(sx + sw / 2, sy - 2 - sh * 0.5 * p, `+${rec.gain}`, { fontFamily: T.FONT, fontSize: `${Math.round(sh * 0.56)}px`, color: tc('white'), stroke: tc('outline'), strokeThickness: 4 })
          .setOrigin(0.5, 1)
          .setDepth(50)
          .setAlpha(1 - p * 0.4);
        scene.tweens.add({ targets: up, y: sy - 2 - sh * 0.5, alpha: 0, duration: rest, ease: 'Cubic.easeIn' });
      }
    }
    right = sx - 6;
  }
  // 가운데: 이름 · 꼬리표 · 점수 내역
  const left = ax + ra + 7;
  const room = right - left;
  const tall = h >= 56;
  const fsName = clamp(h * (tall ? 0.25 : 0.36), 13, 20);
  const fsTag = clamp(h * (tall ? 0.19 : 0.28), 11, 15);
  const subTall = tall && !!o.sub;
  const rows = 1 + (o.tags.length ? 1 : 0) + (subTall ? 1 : 0);
  // 낮은 판(가로 휴대폰)의 두 줄: 이름은 위 끝, 꼬리표는 아래 끝에 붙인다 (꼬리표가 이름을 덮지 않게)
  const tight = h < 44 && rows === 2;
  const tagH = fsTag + (tight ? 4 : 6);
  const gapY = tight ? h - 3 - fsName / 2 - tagH / 2 : Math.min(fsName + 7, (h - 8) / rows);
  let ly = tight ? y + 2 + fsName / 2 : ay - ((rows - 1) * gapY) / 2;
  const name = fitText(scene.add.text(left, ly, o.name, { fontFamily: T.FONT, fontSize: `${Math.round(fsName)}px`, color: tc('ink') }).setOrigin(0, 0.5), room);
  const subStyle = { fontFamily: T.FONT, fontSize: `${Math.round(fsTag)}px`, color: tc(o.turn ? 'ink' : 'inkSoft') };
  if (o.sub && !tall && room - name.width > 70) fitText(scene.add.text(left + name.width + 8, ly + 1, o.sub, subStyle).setOrigin(0, 0.5), room - name.width - 8);
  if (o.tags.length) {
    ly += gapY;
    let tx = left;
    for (const tag of o.tags) {
      const dark = tag.color === 'track' || tag.color === 'white';
      const t = scene.add.text(0, 0, tag.text, { fontFamily: T.FONT, fontSize: `${Math.round(fsTag)}px`, color: tc(dark ? 'ink' : 'white') }).setOrigin(0.5);
      const pw = t.width + 12;
      const ph = tagH;
      if (tx + pw > right + 1) {
        t.destroy();
        break;
      }
      const pg = scene.add.graphics();
      pg.fillStyle(C[tag.color], 1).fillRoundedRect(-pw / 2, -ph / 2, pw, ph, ph / 2);
      pg.lineStyle(T.SHAPE.lineThin, C.outline, 1).strokeRoundedRect(-pw / 2, -ph / 2, pw, ph, ph / 2);
      const c = scene.add.container(tx + pw / 2, ly, [pg, t]);
      if (tag.bounce) scene.tweens.add({ targets: c, y: ly - 3, duration: 380, yoyo: true, repeat: -1, ease: 'Sine.easeInOut' });
      tx += pw + 4;
    }
  }
  if (subTall) {
    ly += gapY;
    fitText(scene.add.text(left, ly, o.sub!, subStyle).setOrigin(0, 0.5), room);
  }
}

/** 크림색 말풍선 알약 (테이블 가운데 안내) */
function bubble(scene: PhaserNS.Scene, x: number, y: number, s: string, fs: number) {
  const T = theme();
  const C = T.COLOR;
  const t = scene.add.text(0, 0, s, { fontFamily: T.FONT, fontSize: `${Math.round(fs)}px`, color: tc('ink') }).setOrigin(0.5);
  const w = t.width + fs * 1.6;
  const h = fs * 2;
  const g = scene.add.graphics();
  g.fillStyle(C.outline, 1).fillRoundedRect(-w / 2, -h / 2 + 4, w, h, h / 2);
  g.fillStyle(C.panel, 1).fillRoundedRect(-w / 2, -h / 2, w, h, h / 2);
  g.lineStyle(T.SHAPE.line, C.outline, 1).strokeRoundedRect(-w / 2, -h / 2, w, h, h / 2);
  return scene.add.container(x, y, [g, t]).setDepth(6);
}

/** 더미: 도톰하게 쌓인 뒷면 + 남은 장수 배지. 아래에는 바느질한 놓는 자리 */
function deck(scene: PhaserNS.Scene, x: number, y: number, w: number, count: number | null) {
  const T = theme();
  const C = T.COLOR;
  const h = w * 1.55;
  const g = scene.add.graphics();
  const pad = Math.max(4, w * 0.1);
  g.fillStyle(T.MATGO.matDark, 1).fillRoundedRect(x - w / 2 - pad, y - h / 2 - pad, w + pad * 2, h + pad * 2, pad * 2);
  g.lineStyle(T.SHAPE.lineThin, C.panel, 0.9);
  stitch(g, x - w / 2 - pad, y - h / 2 - pad, w + pad * 2, h + pad * 2, pad * 2, 6, 5);
  const layers = count === null ? 5 : clamp(Math.ceil(count / 4), count > 0 ? 1 : 0, 5);
  const off = Math.max(1.4, w * 0.035);
  for (let i = 0; i < layers; i++) hwatu(scene, x, y + ((layers - 1) / 2 - i) * off, null, w);
  if (count === null) return;
  // 남은 장수: 오른쪽 아래 모서리의 노란 배지
  const fs = clamp(w * 0.3, 12, 20);
  const t = scene.add.text(0, 0, `${count}`, { fontFamily: T.FONT, fontSize: `${Math.round(fs)}px`, color: tc('ink') }).setOrigin(0.5);
  const bw = Math.max(fs * 1.7, t.width + fs * 0.9);
  const bh = fs * 1.5;
  const bg = scene.add.graphics();
  bg.fillStyle(C.outline, 1).fillRoundedRect(-bw / 2, -bh / 2 + 2, bw, bh, bh / 2);
  bg.fillStyle(C.primary, 1).fillRoundedRect(-bw / 2, -bh / 2, bw, bh, bh / 2);
  bg.lineStyle(T.SHAPE.lineThin, C.outline, 1).strokeRoundedRect(-bw / 2, -bh / 2, bw, bh, bh / 2);
  scene.add.container(x + w / 2 - bw * 0.25, y + h / 2 - bh * 0.1, [bg, t]).setDepth(4);
}

/** 먹은 패 칸: 종류, 이름, 점수가 나기 시작하는 장수, 너비 비율 */
const TRAYS = [
  ['gwang', '광', 3, 0.17],
  ['yeol', '열끗', 5, 0.23],
  ['tti', '띠', 5, 0.23],
  ['pi', '피', 10, 0.37],
] as const;

/** 먹은 패 꼬리표가 칸 아래로 나가는 높이 */
const TAG_DROP = 5;
/** 먹은 패를 두 줄로 놓을 때 줄 사이 (윗줄 꼬리표가 나갈 자리) */
const ROW_GAP = TAG_DROP + 3;
/** 손패 크기: 자리에 꽉 차는 크기(full)의 87%. 먹은 패가 잘 보이게 그만큼 양보한다. 이미 작은 화면에서는 누르기 어려워지지 않게 36px 아래로는 줄이지 않는다 */
const handSize = (full: number) => Math.max(full * 0.87, Math.min(full, 36));

/** 한 줄(너비 w)로 놓을 때 먹은 패의 가장 큰 크기: 가장 좁은 광 칸에 3장이 겹쳐도 한 장의 5분의 1씩은 보이게 */
const rowFit = (w: number) => ((w - 24) * TRAYS[0][3] - 10) / 1.4;

/** 먹은 패 네 칸을 한 줄로 나눈다 */
function trayRow(R: Rect, w: number): Rect[] {
  const gap = clamp(w * 0.16, 4, 8);
  const usable = R.w - gap * 3;
  let x = R.x;
  return TRAYS.map(([, , , share]) => {
    const box = { x, y: R.y, w: usable * share, h: R.h };
    x += box.w + gap;
    return box;
  });
}

/**
 * 먹은 패: 광 · 열끗 · 띠 · 피 칸에 겹쳐서. 꼬리표에 장수(점수가 나는 장수까지 '3/10'), 점수가 나면 노랗게.
 * 꼬리표는 칸 아래쪽 테두리 오른쪽에 패 위로 걸친다 → 꼬리표 줄이 따로 필요 없어 그만큼 패가 커지고, 왼쪽 위의 종류 표시도 가리지 않는다.
 * 칸 너비는 고정 (패가 늘어도 다른 칸이 움직이지 않게), 넘치면 겹치는 간격만 줄인다.
 */
function captured(t: Ctx, scene: PhaserNS.Scene, boxes: Rect[], p: MatgoPublic['players'][number] | null, w: number, optsFor: (id: string) => TrackOpts) {
  const T = theme();
  const C = T.COLOR;
  const fs = clamp(w * 0.34, 11, 16);
  const g = scene.add.graphics();
  TRAYS.forEach(([kind, name, goal], k) => {
    const R = boxes[k];
    const x = R.x;
    const tw = R.w;
    const ids = p?.captured[kind] ?? [];
    const count = kind === 'pi' ? (p?.piCount ?? 0) : ids.length;
    g.fillStyle(T.MATGO.matDark, 1).fillRoundedRect(x, R.y, tw, R.h, 9);
    g.lineStyle(T.SHAPE.lineThin, C.outline, 1).strokeRoundedRect(x, R.y, tw, R.h, 9);
    const inner = tw - 10;
    const step = ids.length > 1 ? Math.min(w * 0.9, (inner - w) / (ids.length - 1)) : 0;
    ids.forEach((id, i) => t.track(hwatu(scene, x + 5 + w / 2 + i * step, R.y + R.h / 2 - 1, id, w), id, optsFor(id)));
    // 꼬리표: 칸 아래쪽 테두리에 걸친 알약. 먹은 패(깊이 10 · 11)보다 위에
    const scoring = count >= goal;
    const tx = scene.add.text(0, 0, scoring ? `${name} ${count}` : `${name} ${count}/${goal}`, { fontFamily: T.FONT, fontSize: `${Math.round(fs)}px`, color: tc('ink') }).setOrigin(0, 0.5);
    const th = fs + 4;
    const twd = tx.width + 12;
    const left = x + tw - twd - 5;
    const ty = R.y + R.h - th / 2 + TAG_DROP;
    const tag = scene.add.graphics().setDepth(12);
    tx.setDepth(13);
    tag.fillStyle(scoring ? C.primary : C.panel, 1).fillRoundedRect(left, ty - th / 2, twd, th, th / 2);
    tag.lineStyle(T.SHAPE.lineThin, C.outline, 1).strokeRoundedRect(left, ty - th / 2, twd, th, th / 2);
    tx.setPosition(left + 6, ty);
  });
}

/** 받은 뻑 보너스 몫(기본금의 몇 배) → 결과 줄 이름: 2 첫뻑 · 3 완전 첫뻑(축하금 포함) · 5 첫뻑+연뻑 · 6 완전 첫뻑+연뻑 */
function ppeokLabel(units: number) {
  const first = units === 3 || units === 6 ? '완전 첫뻑 ×3' : '첫뻑 ×2';
  return units >= 5 ? `${first} + 연뻑 ×3` : first;
}

/** 고르기 버튼에 넣는 작은 화투 (HTML 그림) */
function miniCard(id: string) {
  return `<span class="hw img"><img src="${cardUrl(id)}" alt="${esc(cardById(id).name)}"/></span>`;
}
/** (예전) 코드로 그린 작은 화투 — 그림을 못 불러올 때 대비 */
export function miniCardDrawn(id: string) {
  const card = cardById(id);
  const animal = ANIMAL_KEY[card.month];
  const big = card.kind === 'yeol' || card.kind === 'gwang';
  const char = card.kind === 'pi' ? '' : `<img class="ch ${big ? 'big' : 'small'}" src="${new URL(`shared/images/zodiac/${big ? 'full' : 'face'}/${animal}.webp`, worldRoot()).href}" alt=""/>`;
  const tti = card.kind === 'tti' ? `<i class="tti ${card.dan ?? 'plain'}">${card.dan ? DAN_NAME[card.dan] : ''}</i>` : '';
  const tag = card.kind === 'gwang' ? `<b class="stamp">${card.bigwang ? '비' : '광'}</b>` : '';
  const foot = card.kind === 'pi' ? `<em>${card.ssangpi ? '🐾🐾' : '🐾'}</em>` : card.godori ? '<em class="tag">고도리</em>' : card.gukjin ? '<em class="tag">국진</em>' : '';
  return `<span class="hw ${card.kind}"><img class="pl ${card.kind === 'pi' ? 'strong' : ''}" src="${plantUrl(card.month)}" alt=""/>${tti}${char}<u>${card.month}</u>${tag}${foot}</span>`;
}

/** 상대 한 사람의 자리: 자리 판 · 판 안에서 손패 뒷면에 남길 너비 · 손패 뒷면 가운데 · 먹은 패 네 칸 */
interface OppSpot {
  panel: Rect;
  reserve: number;
  hand: { x: number; y: number };
  trays: Rect[];
}

/**
 * 화면 배치.
 * 세로(휴대폰)는 위에서부터: 상대 자리 판(손패 뒷면 포함) · 상대 먹은 패 (오른쪽에 더미. 먹은 패는 상대·나 같은 크기, 긴 화면이면 두 줄: 광·열끗·띠 / 피) → 바닥 → 내 먹은 패 → 내 자리 판 → 손패 두 줄.
 * 가로(PC)는 왼쪽 기둥에 상대 자리 판 · 상대 손패 · 더미 · 내 자리 판, 오른쪽에 상대 먹은 패 → 바닥 → 내 먹은 패 → 손패 한 줄.
 * 남는 높이로 카드 크기를 정한다.
 */
function layout(W: number, H: number, portrait: boolean, floorCount: number) {
  if (!portrait) {
    const pad = 14;
    // 낮은 화면(가로로 든 휴대폰)에서도 겹치지 않게 높이에 맞춰 줄인다
    const full = clamp(Math.min(W / 11.5, (H - 104) / 6.7), 22, 88);
    const k = clamp(full / 75, 0.8, 1.2);
    const cw = handSize(full);
    const ch = cw * 1.55;
    const fw = full * 0.9;
    // 먹은 패(상대 것과 내 것이 같은 크기): 바닥 두 줄을 남기고 남는 높이를 모두 준다
    const colW = clamp(W * 0.24, 170, 270);
    const x0 = pad + colW + 12;
    const capW = clamp(Math.min(cw * 0.92, rowFit(W - pad - x0), (H - pad * 2 - 35 - cw * 1.69 - (fw * 3.12 + 12) - 20) / 3.1), 13, 84);
    const trayH = capW * 1.55 + 10;
    const panelH = Math.round(Math.min(72 * k, H * 0.22));
    const oppPanel: Rect = { x: pad, y: pad, w: colW, h: panelH };
    const myPanel: Rect = { x: pad, y: H - pad - 8 - panelH, w: colW, h: panelH };
    const handY = H - pad - 7 - ch / 2;
    const trayW = Math.min(W - pad - x0, capW * 21);
    const myTray: Rect = { x: x0, y: handY - ch / 2 - cw * 0.14 - 11 - trayH, w: trayW, h: trayH };
    const oppTray: Rect = { x: x0, y: pad, w: trayW, h: trayH };
    const floorTop = oppTray.y + oppTray.h + 9;
    const floor: Rect = { x: x0, y: floorTop, w: W - pad - x0, h: myTray.y - 8 - floorTop };
    const rowGap = Math.min(fw * 1.68, Math.max(fw * 0.9, floor.h - fw * 1.55 - 12));
    const y0 = floor.y + (floor.h - (rowGap + fw * 1.55)) / 2 + fw * 0.775;
    const left = x0 + 8;
    const right = x0 + (W - pad - x0) * 0.84;
    // 상대 손패(뒷면): 상대 자리 판 바로 아래
    const bw = cw * 0.36;
    const backStep = Math.min(bw * 0.55, (colW - bw - 12) / 9);
    const oppHand = { x: pad + colW / 2, y: oppPanel.y + panelH + 10 + bw * 0.78 };
    // 더미: 왼쪽 기둥 가운데 (상대 손패와 내 자리 판 사이)
    const pw = Math.min(fw, (myPanel.y - (oppHand.y + bw * 0.78) - 34) / 1.75);
    const pile = { x: pad + colW / 2, y: clamp(floor.y + floor.h / 2, oppHand.y + bw * 0.78 + 12 + pw * 0.9, myPanel.y - 22 - pw * 0.9) };
    const hx0 = x0 + cw / 2 + 4;
    return {
      cw,
      fw,
      capW,
      k,
      bw,
      pw,
      backStep,
      opps: [{ panel: oppPanel, reserve: 0, hand: oppHand, trays: trayRow(oppTray, capW) }] as OppSpot[],
      myPanel,
      pile,
      myTrays: trayRow(myTray, capW),
      extraY: myTray.y - 4,
      floor,
      slots: 12,
      turnCards: { x: x0 + (W - pad - x0) * 0.935, y: floor.y + floor.h / 2 },
      floorPos: (i: number, n: number) => {
        // 칸 수 고정 (12달 → 두 줄 6칸): 패가 들고 나도 다른 패 자리가 바뀌지 않게
        const cols = Math.max(6, Math.ceil(n / 2));
        return { x: left + ((i % cols) + 0.5) * ((right - left) / cols) - fw * 0.3, y: y0 + Math.floor(i / cols) * rowGap };
      },
      handPos: (i: number, n: number) => {
        const step = Math.min(cw * 1.08, (W - pad - 8 - cw / 2 - hx0) / Math.max(1, n - 1));
        return { x: hx0 + i * step, y: handY };
      },
    };
  }
  // 휴대폰: 손패는 한 줄 5장이 들어가는 크기보다 조금 작게 하고, 남는 높이는 두 사람이 먹은 패에 똑같이 준다 (높이가 모자라면 그만큼 줄인다)
  const pad = 12;
  // 바닥 패(두 줄 6칸)가 너비만큼 커질 높이를 먼저 남기고, 나머지 높이로 손패 크기를 정한다
  const fwW = (W - pad * 2 - 2) / 6 / 1.42;
  const full = clamp(Math.min((W - 28) / 6.5, (H - 124 - fwW * 3.24) / 5.88), 30, 110);
  const k = clamp(full / 75, 0.8, 1.2);
  const cw = handSize(full);
  const ch = cw * 1.55;
  const panelH = Math.round(50 * k);
  // 먹은 패(상대·나 같은 크기, 같은 배치): 자리 판 · 바닥 두 줄 · 손패를 뺀 높이를 모두 준다. 넉넉하면 두 줄(광·열끗·띠 / 피), 모자라면 한 줄
  const spare = H - 85 - panelH * 2 - cw * 3.24 - fwW * 3.24;
  const capTwo = Math.min(cw * 0.92, (spare - 4 * 6 - 2 * ROW_GAP) / (4 * 1.55));
  const twoRows = capTwo >= full * 0.42;
  const capW = twoRows ? capTwo : clamp((spare - 2 * 10) / (2 * 1.55), 13, Math.min(full * 0.52, rowFit(W - pad * 2 - cw * 0.62 - 18))); // 한 줄은 칸이 좁아 너무 키우면 많이 겹친다 (상대 쪽은 더미 자리를 뺀 너비)
  const rowH = capW * 1.55 + (twoRows ? 6 : 10);
  const trayH = twoRows ? rowH * 2 + ROW_GAP : rowH;
  /** 먹은 패 네 칸. 첫 줄 너비 topW: 상대 쪽은 오른쪽에 더미가 있어 좁다 */
  const trayBoxes = (y: number, topW: number): Rect[] => {
    const top: Rect = { x: pad, y, w: topW, h: rowH };
    if (!twoRows) return trayRow(top, capW);
    const gap = clamp(capW * 0.16, 4, 8);
    const u = topW - gap * 2;
    return [
      { ...top, w: u * 0.28 },
      { ...top, x: pad + u * 0.28 + gap, w: u * 0.36 },
      { ...top, x: pad + u * 0.64 + gap * 2, w: u * 0.36 },
      { x: pad, y: y + rowH + ROW_GAP, w: W - pad * 2, h: rowH },
    ];
  };
  // 손패 두 줄 (아래)
  const handBottomY = H - 16 - ch / 2;
  const handTopY = handBottomY - ch - 9;
  const myPanel: Rect = { x: pad, y: handTopY - ch / 2 - cw * 0.14 - 9 - panelH, w: W - pad * 2, h: panelH };
  const myTrayY = myPanel.y - 11 - trayH;
  // 맨 위: 상대 자리 판 + 상대 먹은 패, 그 오른쪽에 더미 (두 줄 높이)
  const pw = cw * 0.62;
  const deckCol = pw + 18;
  const oppPanel: Rect = { x: pad, y: 11, w: W - pad * 2 - deckCol, h: panelH };
  const oppTrayY = oppPanel.y + panelH + 7;
  const pile = { x: W - pad - pw / 2 - 5, y: (oppPanel.y + oppTrayY + rowH) / 2 - 6 };
  // 상대 손패(뒷면): 상대 자리 판 안 오른쪽에 촘촘히
  const bw = cw * 0.38;
  const backStep = bw * 0.27;
  const backsW = backStep * 9 + bw;
  const oppHand = { x: oppPanel.x + oppPanel.w - 9 - backsW / 2, y: oppPanel.y + panelH / 2 - 1 };
  const floorTop = oppTrayY + trayH + 9;
  const floor: Rect = { x: pad - 4, y: floorTop, w: W - pad * 2 + 8, h: myTrayY - 3 - floorTop };
  // 바닥 카드 크기: 두 줄 / 세 줄 / 네 줄 중 큰 쪽
  // 같은 달 패를 오른쪽으로 0.4장씩 겹쳐 쌓는다 → 맨 오른쪽 칸에 3장이 쌓여도(0.8장 더) 바닥 밖으로 나가지 않게 그만큼 너비를 남긴다
  const STACK_ROOM = 0.8;
  const fit = (rows: number) => {
    const cols = Math.max(4, Math.ceil(Math.max(12, floorCount) / rows));
    const byW = (floor.w - 10) / (cols * 1.42 + STACK_ROOM);
    const byH = (floor.h - 10) / (1.62 * rows);
    // 바닥 패도 손패와 거의 같은 크기로
    return { rows, cols, fw: Math.min(byW, byH, cw) };
  };
  const F = [fit(2), fit(3), fit(4)].reduce((x, y) => (y.fw > x.fw ? y : x));
  const fw = Math.max(26, F.fw);
  const rowGap = Math.min(fw * 1.62 + (floor.h - 10 - fw * 1.62 * F.rows) / F.rows, fw * 1.8);
  const used = rowGap * (F.rows - 1) + fw * 1.55;
  const y0 = floor.y + (floor.h - used) / 2 + fw * 0.775;
  return {
    cw,
    fw,
    capW,
    k,
    bw,
    pw,
    backStep,
    opps: [{ panel: oppPanel, reserve: backsW + 10, hand: oppHand, trays: trayBoxes(oppTrayY, oppPanel.w) }] as OppSpot[],
    myPanel,
    pile,
    // 내 것도 같은 너비로 나눠 상대 것과 똑같이 보이게
    myTrays: trayBoxes(myTrayY, twoRows ? oppPanel.w : W - pad * 2),
    extraY: myTrayY - 4,
    floor,
    slots: F.rows * F.cols,
    turnCards: null as { x: number; y: number } | null,
    floorPos: (i: number, _n?: number) => {
      // 겹친 패가 오른쪽으로 나가도 바닥 안에 들어오게: 칸 너비에서 쌓일 몫(STACK_ROOM)을 빼고 조금 왼쪽에
      const colW = (floor.w - 10 - fw * STACK_ROOM) / F.cols;
      return { x: floor.x + 5 + ((i % F.cols) + 0.5) * colW - fw * 0.1, y: y0 + Math.floor(i / F.cols) * rowGap };
    },
    handPos: (i: number, n: number) => {
      const perRow = 5;
      const inRow = Math.min(perRow, n - Math.floor(i / perRow) * perRow);
      // 빛나는 테두리끼리 닿지 않게 남는 너비만큼 벌린다
      const step = Math.min(cw * 1.16, (W - 30 - cw) / (perRow - 1));
      // 다섯 장 이하면 윗줄만 쓴다: 비는 아랫줄 자리에 고르기 · 고/스톱 팝업이 떠서 손패를 가리지 않는다
      const y = Math.floor(i / perRow) === 0 ? handTopY : handBottomY;
      return { x: W / 2 + ((i % perRow) - (inRow - 1) / 2) * step, y };
    },
  };
}

/**
 * 고스톱(3명, 가로 전용) 배치. 세 사람 몫이 모두 같은 크기 · 같은 모양(자리 판 + 먹은 패 한 줄)이다:
 *   위: 왼쪽 상대 · 오른쪽 상대(내 다음 차례) → 가운데: 더미 + 바닥 → 아래: 왼쪽에 내 손패, 오른쪽에 내 자리 판 + 먹은 패
 */
function layout3(W: number, H: number, floorCount: number): ReturnType<typeof layout> {
  const pad = clamp(H * 0.025, 8, 16);
  const mid = clamp(W * 0.014, 8, 20);
  const half = (W - pad * 2 - mid) / 2;
  const panelH = Math.round(clamp(H * 0.118, 28, 66));
  // 낮은 화면(아이폰 사파리는 테이블이 260px 쯤)에서도 바닥에 화면의 5분의 1은 남긴다: 먹은 패를 거기에 맞춰 줄인다
  const spare = (H * 0.78 - pad * 2 - 23) / 2 - panelH - 7 - 8;
  // 먹은 패(세 사람 같은 크기)를 크게, 손패는 자리에 꽉 차는 크기보다 조금 작게 (요청: 먹은 패가 잘 보이게)
  const capW = clamp(Math.min(rowFit(half), H * 0.115, spare / 1.55), 15, 92);
  const trayH = capW * 1.55 + 8;
  const block = panelH + 7 + trayH;
  const cw = handSize(clamp(Math.min((half - 8) / 7.5, (block - 6) / 1.55), 24, 104));
  const k = clamp(cw / 75, 0.8, 1.2);
  const xR = pad + half + mid;
  const bw = Math.min((panelH - 8) / 1.55, 30);
  const backStep = bw * 0.36;
  const backsW = backStep * 6 + bw;
  const spot = (x: number): OppSpot => ({
    panel: { x, y: pad, w: half, h: panelH },
    reserve: backsW + 10,
    hand: { x: x + half - 9 - backsW / 2, y: pad + panelH / 2 - 1 },
    trays: trayRow({ x, y: pad + panelH + 7, w: half, h: trayH }, capW),
  });
  const bottomY = H - pad - 5 - block;
  const myPanel: Rect = { x: xR, y: bottomY, w: half, h: panelH };
  const myTray: Rect = { x: xR, y: bottomY + panelH + 7, w: half, h: trayH };
  const floorTop = pad + block + 9;
  const floorH = bottomY - 9 - floorTop;
  // 더미는 바닥 왼쪽
  const pw = Math.max(18, Math.min(cw, (floorH - 16) / 1.7));
  const deckW = pw + 30;
  const floor: Rect = { x: pad + deckW, y: floorTop, w: W - pad * 2 - deckW, h: floorH };
  const STACK_ROOM = 0.8;
  const fit = (rows: number) => {
    const cols = Math.ceil(Math.max(12, floorCount) / rows);
    return { rows, cols, fw: Math.min((floor.w - 10) / (cols * 1.42 + STACK_ROOM), (floor.h - 8) / (1.62 * rows), cw) };
  };
  const F = [fit(1), fit(2)].reduce((x, y) => (y.fw > x.fw ? y : x));
  const fw = Math.max(20, F.fw);
  const rowGap = Math.min((floor.h - 8) / F.rows, fw * 1.85);
  const y0 = floor.y + floor.h / 2 - ((F.rows - 1) * rowGap) / 2;
  return {
    cw, fw, capW, k, bw, pw, backStep,
    opps: [spot(pad), spot(xR)],
    myPanel,
    pile: { x: pad + deckW / 2 - 4, y: floor.y + floor.h / 2 },
    myTrays: trayRow(myTray, capW),
    extraY: myPanel.y - 6,
    floor,
    slots: F.rows * F.cols,
    turnCards: null,
    floorPos: (i: number, _n?: number) => {
      const colW = (floor.w - 10 - fw * STACK_ROOM) / F.cols;
      return { x: floor.x + 5 + ((i % F.cols) + 0.5) * colW - fw * 0.1, y: y0 + Math.floor(i / F.cols) * rowGap };
    },
    handPos: (i: number, n: number) => {
      const step = Math.min(cw * 1.09, (half - 8 - cw) / Math.max(1, n - 1));
      return { x: pad + half / 2 + (i - (n - 1) / 2) * step, y: H - pad - 6 - (cw * 1.55) / 2 };
    },
  };
}

/** 상대들의 자리 번호 (화면 왼쪽부터): 2명이면 상대 하나, 3명이면 [내 앞 차례, 내 다음 차례] */
function seatOrder(seats: readonly number[], me: number): number[] {
  const n = seats.length;
  const i = Math.max(0, seats.indexOf(me));
  return seats.slice(1).map((_, k) => seats[(i + n - 1 - k) % n]);
}

/** 담요 위에 뜨는 안내 글자(바닥 가운데) · 폭탄/흔들기 버튼(내 먹은 패 위) 자리를 화면 배치에 맞춘다 (style.css 의 --mg-floor · --mg-extra) */
function placePops(scene: PhaserNS.Scene, floorY: number, extraY: number) {
  const stage = scene.game.canvas.parentElement;
  const page = stage?.closest<HTMLElement>('.table-page');
  if (!stage || !page) return;
  const top = stage.getBoundingClientRect().top - page.getBoundingClientRect().top;
  page.style.setProperty('--mg-floor', `${Math.round(top + floorY)}px`);
  page.style.setProperty('--mg-extra', `${Math.round(page.clientHeight - top - extraY)}px`);
}

/** 찰싹! 패가 바닥에 내려앉는 순간: 하얀 충격 링 + 별 조각 + 살짝 흔들림 (같은 달 패 위면 더 크게 + '찰싹!') */
/** 패 하나가 내려앉는 찰싹은 한 번만: 같은 패로 2.5초 안에 또 부르면 무시한다 (미리 내려놓은 패를 서버 답으로 다시 그릴 때 등) */
const slapAt = new Map<string, number>();
function slapCard(id: string, scene: PhaserNS.Scene, x: number, y: number, w: number, onStack: boolean, dpr: number) {
  const now = performance.now();
  if (now - (slapAt.get(id) ?? -1e9) < 2500) return;
  slapAt.set(id, now);
  if (slapAt.size > 80) for (const [k, v] of slapAt) if (now - v > 5000) slapAt.delete(k);
  slap(scene, x, y, w, onStack, dpr);
}
function slap(scene: PhaserNS.Scene, x: number, y: number, w: number, onStack: boolean, dpr: number) {
  void dpr;
  if (!scene.sys?.isActive()) return;
  sfx('slap', { volume: onStack ? 1 : 0.7, rate: onStack ? 1 : 1.15 });
  const at = toScreen(scene, x, y);
  const u = w * at.k;
  fxRing(at.x, at.y, u * (onStack ? 1.9 : 1.3), 'white', Math.max(4, u * 0.13));
  if (onStack) fxRing(at.x, at.y, u * 1.35, 'primary', Math.max(3, u * 0.09), 70);
  fxBurst(at.x, at.y + u * 0.5, { n: onStack ? 8 : 5, reach: u * 0.9, size: u * 0.16, shape: 'dust', tones: ['white'], life: 420, g: 0 });
  fxBurst(at.x, at.y, { n: onStack ? 12 : 6, reach: u * (onStack ? 1.7 : 1.1), size: clamp(u * 0.15, 6, 13), shape: 'star', tones: ['primary', 'white', 'accent'], life: onStack ? 640 : 460 });
  if (onStack) fxWord(at.x, at.y - u * 0.95, '찰싹!', { size: clamp(u * 0.46, 18, 34), ms: 620 });
  scene.cameras.main.shake(onStack ? 130 : 80, onStack ? 0.008 : 0.004);
}

/** 테이블 좌표 → 화면 좌표 (k: 배율) */
function toScreen(scene: PhaserNS.Scene, x: number, y: number) {
  const c = scene.game.canvas.getBoundingClientRect();
  const k = c.width / viewSize(scene).W;
  return { x: c.left + x * k, y: c.top + y * k, k };
}

/**
 * 패 흐름 재생 계획 (서버는 내 차례와 AI 차례를 한 번에 보낼 수 있다 → 사건 기록으로 차례대로 보여 준다)
 * 한 차례: 낸 패가 바닥으로(0초) → 다 내려앉은 뒤 더미 패가 뒤집히며 바닥으로(0.9초) → 먹을 게 있으면 짝지어 가져가기(1.65초).
 * 다음 차례는 2.4초 뒤.
 */
interface CardPlan {
  /** 출발 시각 (지금부터 ms) */
  startAt: number;
  /** 어디서: 낸 사람 손 / 더미 */
  src: 'hand' | 'pile';
  seat: number | null;
  flip: boolean;
  /** 가져가는 시각 (먹은 패만) */
  captureAt: number | null;
  /** 낸 패·뒤집은 패가 먹힐 때 먼저 내려앉을 바닥 자리 (그릴 때 정한다) */
  via: { x: number; y: number } | null;
  /** 그 차례에 함께 움직인 카드들 (같은 달 짝 찾기용) */
  turn: number;
  /** 원래 바닥에 있다가 먹힌 패 */
  floor: boolean;
  /** 같은 묶음 안에서 먹자마자 빼앗긴 패: 빼앗기기 전의 움직임 (내기 · 뒤집기 · 먹기도 다 보인 뒤에 옮겨 간다) */
  prev?: CardPlan;
}
const TURN_MS = 2400;
/** 폭탄: 세 장을 이 간격으로 한 장씩 내려놓고(쾅쾅쾅), 다 놓인 뒤 '폭탄!'을 띄우고, 그만큼 뒤집기·먹기를 늦춘다 */
const BOMB_GAP = 260;
const BOMB_CUTIN_AT = 2 * BOMB_GAP + 640;
const BOMB_EXTRA = 1900;
/** 컷인 하나가 보이는 시간 (style.css cutin 1.2초): 컷인끼리 서로 지우지 않고, 컷인이 패의 움직임을 가리지 않게 그만큼 뒤를 늦춘다 */
const CUTIN_SHOW = 1250;
/** 쪽 · 따닥 · 뻑 먹기: 두 패가 겹쳐 앉은 것을 보여 주고 나서 가져간다 */
const WORD_EXTRA = 600;
/** 상대마다 피를 빼앗아 올 때 한 장씩 보이게 하는 간격 */
const STEAL_GAP = 320;
const AT_PLAY = 0;
// 낸 패가 다 내려앉고(0.56초) 한 박자 쉰 뒤에 더미를 뒤집는다: 두 패가 같이 움직이는 것처럼 보이지 않게
const AT_FLIP = 900;
const AT_TAKE = 1650;
/** 판쓸이: 먹은 패가 다 자리에 놓인 뒤(가져가기 0.56초)에 '판쓸이!'를 띄우고 상대 피 1장을 가져온다. 그만큼 다음 차례의 연출을 늦춘다 */
const SSEUL_AT = AT_TAKE + 700;
const plan = new Map<string, CardPlan>();
let planRound = '';
let planSeen = 0;
/** 사건 번호 → 그 사건의 컷인을 띄울 때 (계획을 세운 순간부터 ms). 여기 없는 컷인(고 · 스톱 · 박)은 카드 연출이 끝난 뒤 차례로 */
const cutinAt = new Map<number, number>();
/** 컷인이 없는 사건의 이펙트 (쪽 · 따닥 · 남의 뻑 먹기 · 먹기 · 피 빼앗기 · 국진 · 폭탄의 충격): 언제 무엇을 */
interface PlanFx {
  at: number;
  kind: 'jjok' | 'ttadak' | 'eat' | 'take' | 'steal' | 'lost' | 'gukjin' | 'boom' | 'sweep';
  seat: number;
  /** 이펙트가 터질 자리를 정하는 패 */
  cards: string[];
  text?: string;
}
let planFx: PlanFx[] = [];
/** 이펙트를 예약해 둔 계획 (planSeq): 같은 계획을 다시 그릴 때 두 번 터뜨리지 않게 */
let fxSeq = 0;
let planBuiltAt = 0;
/** 계획을 새로 세운 횟수 (나눠 주기 도중에 세운 계획마다 한 번씩 늦추려고) */
let planSeq = 0;
/**
 * 연출 없이 건너뛸 곳 (기기 진행을 서버와 다시 맞출 때: 새로고침 뒤 이어 가기 등). 그 판의 이 사건 번호까지는 이미 본 것으로 친다
 * → 지나간 여러 차례를 처음부터 다시 재생하느라 내 차례가 한참 막히지 않게
 */
let planSkip: { key: string; id: number } | null = null;
/**
 * 연출을 건너뛴 차례의 패 (판이 끝난 상태에 여러 차례가 한꺼번에 들어왔을 때 앞 차례들): 이번 그림에서 날아다니지 않고 제자리에 바로 놓는다
 */
const planQuiet = new Set<string>();
/** 결과가 든 상태에 차례가 한 바퀴(사람 수)보다 많이 한꺼번에 들어오면 마지막 한 바퀴만 연출한다 (나머지는 건너뛴다 → 결과 창이 20~30초씩 늦지 않게) */
const endTurns = (p: MatgoPublic) => p.seats.length;

/**
 * 지금 그리는 차례 연출(상대가 낸 패·뒤집은 패·먹기)이 끝날 때까지 남은 시간 (ms).
 * 서버 상태로는 이미 내 차례여도, 화면에서 상대 차례 연출이 끝나기 전에는 내 패를 누를 수 없게 한다.
 */
function animLeft(): number {
  let end = 0;
  for (const pl of plan.values()) end = Math.max(end, (pl.captureAt ?? pl.startAt) + 620);
  return plan.size ? planBuiltAt + end - performance.now() : 0;
}
let enableTimer: ReturnType<typeof setTimeout> | null = null;
/** 계획 속의 차례들: 언제부터(계획을 세운 때부터 ms) 누구의 연출인가 → 그 연출이 끝날 때까지 화면의 '차례'는 그 사람 */
let planActors: { at: number; seat: number }[] = [];
/** 자리(seat)가 '그 행동을 한 사람'이 아닌 사건 (박은 진 사람 자리로 온다) */
const NOT_ACTOR = new Set(['pibak', 'gwangbak', 'meongbak', 'gobak', 'nagari']);
/** 내 손패를 달 순서로 고쳐 놓기 시작한 때 (판마다 한 번. 패를 다 받은 뒤의 첫 그림) */
let handSortKey = '';
let handSortAt = 0;
/** 패 나눠 주기(와 그 뒤 손패 정렬)가 끝날 때까지 남은 시간 (ms). 이어 하는 판(새로고침 등)은 나눠 주지 않으므로 0 */
function dealLeft(): number {
  if (!dealFresh) return 0;
  const now = performance.now();
  // 아직 정렬을 시작하지 못했으면 (다시 그릴 때 시작한다) 조금 더 기다린다
  const sortEnd = handSortKey === dealKey ? handSortAt + 620 : now + 200;
  return Math.max(dealStartAt + DEAL_MS, sortEnd) - now;
}
/**
 * 입력을 열고 차례 표시를 넘기기까지 남은 시간 (ms): 패 나눠 주기 · 차례 연출(낸 패 → 뒤집기 → 먹기 → 피 빼앗기) · 컷인이 모두 끝나야 0 이하.
 * 이 시간 동안에는 손패·버튼(폭탄 피 뒤집기 포함)을 누를 수 없고, 화면의 차례도 방금 둔 사람 그대로다
 */
function holdLeft(t: Ctx): number {
  return Math.max(animLeft(), dealLeft(), t.cutinLeft());
}
/** 화면에 보여 줄 차례: 연출이 남아 있으면 지금 그 연출의 주인, 다 끝났으면 상태의 차례 */
function shownTurn(p: MatgoPublic, hold: number): number | null {
  if (hold <= 0 || !planActors.length) return p.turn;
  const el = performance.now() - planBuiltAt;
  let seat = planActors[0].seat;
  for (const a of planActors) if (a.at <= el) seat = a.seat;
  return seat;
}
/** 그림을 그린 횟수 (다시 그리기 요청이 테이블까지 그렸는지 알려고) */
let drawSeq = 0;
/** 다시 그리기: 셸이 연출 재생 중이라 테이블을 건너뛰었으면 테이블만이라도 다시 그린다 (연출이 끝난 것을 화면에 반영해야 한다) */
function forceRedraw(t: Ctx) {
  const before = drawSeq;
  t.redraw();
  // (판 정리로 패를 모으는 중에는 그리지 않는다: 모으던 패가 제자리로 돌아간다)
  if (drawSeq === before && performance.now() >= sweepUntil) t.redrawTable();
}
/** 판 정리(패를 더미로 모으기)가 끝나는 때 */
let sweepUntil = 0;

/** 새 사건들로 계획 세우기 (같은 상태를 다시 그릴 때는 그대로) */
function updatePlan(p: MatgoPublic, round: number, roomId: string) {
  // 방이 바뀌거나 새 판이면 처음부터 (모듈 상태는 방을 옮겨도 남는다)
  const key = `${roomId}:${round}`;
  // 사건 번호가 처음부터 다시 시작했으면 새 판이다 (판 번호가 늦게 바뀌어도 지난 판의 계획이 남지 않게)
  const maxId = Math.max(0, ...(p.events ?? []).map((e) => e.id));
  if (planSkip && planSkip.key === key && maxId >= planSkip.id) {
    planSkip = null;
    planRound = key;
    planSeen = maxId;
    plan.clear();
    cutinAt.clear();
    planFx = [];
    planActors = [];
    return;
  }
  if (key !== planRound || maxId < planSeen) {
    const firstSeen = key !== planRound;
    planRound = key;
    planSeen = 0;
    plan.clear();
    cutinAt.clear();
    planFx = [];
    planActors = [];
    // 처음 보는 판인데 이미 두 수 넘게 지났다 (판 중간에 새로고침·입장): 지난 차례를 처음부터 다시 연출하지 않고 본 것으로 친다
    // (전부 연출하면 차례마다 2초씩 수십 초 동안 내 패를 누를 수 없다). 새 판 첫 상태에 상대의 첫 수가 같이 온 것(한 수)은 그대로 연출한다
    // (고스톱은 새 판 첫 상태에 상대 둘의 첫 수가 같이 올 수 있다 → 상대 수만큼은 그대로 연출한다)
    if (firstSeen && (p.events ?? []).filter((e) => e.t === 'play' || e.t === 'bomb').length > p.seats.length - 1) {
      planSeen = maxId;
      planQuiet.clear();
      return;
    }
  }
  let evs = (p.events ?? []).filter((e) => e.id > planSeen);
  if (!evs.length) return;
  planSeq++;
  cutinAt.clear();
  planFx = [];
  planActors = [];
  planQuiet.clear();
  planBuiltAt = performance.now();
  // 판이 끝난 상태에 여러 차례가 한꺼번에 들어왔다 (서버가 남은 판을 대신 뒀다): 마지막 두 차례만 연출하고 앞 차례는 건너뛴다
  // (전부 연출하면 차례당 2초씩, 결과 창이 한참 뒤에 뜬다)
  let skipped = false;
  if ((p as unknown as { result?: unknown }).result) {
    // 차례가 시작되는 사건 (아래 계획과 같은 규칙: 패를 냈거나, 폭탄 피로 뒤집기만 한 차례)
    const starts: number[] = [];
    let flipped = !(evs[0].t === 'flip' || evs[0].t === 'capture' || evs[0].t === 'steal');
    evs.forEach((e, i) => {
      if (e.t === 'play' || e.t === 'bomb' || (e.t === 'flip' && flipped)) {
        starts.push(i);
        flipped = false;
      }
      if (e.t === 'flip') flipped = true;
    });
    if (starts.length > endTurns(p)) {
      let cut = starts[starts.length - endTurns(p)];
      // 흔들고 낸 차례면 흔들기부터
      if (cut > 0 && evs[cut - 1].t === 'shake') cut--;
      for (const e of evs.slice(0, cut)) {
        for (const id of (e.cards as string[] | undefined) ?? []) planQuiet.add(id);
        if (typeof e.card === 'string') planQuiet.add(e.card);
      }
      planSeen = Math.max(planSeen, ...evs.map((e) => e.id));
      evs = evs.slice(cut);
      skipped = true;
    }
  }
  // 이전 계획은 이미 지나간 것이므로 비운다 (새로 들어온 사건만 재생)
  // 단, 패 고르기로 한 차례가 두 번에 나뉘어 오면 (첫 사건이 낸 패가 아님) 앞서 낸·뒤집은 패는 이미 내려앉은 채로 이어 간다
  const continuing = !skipped && (evs[0].t === 'flip' || evs[0].t === 'capture' || evs[0].t === 'steal' || evs[0].t === 'ppeok_eat');
  const lastTurn = Math.max(-1, ...[...plan.values()].map((x) => x.turn));
  const kept = continuing ? [...plan].filter(([, x]) => x.turn === lastTurn && !x.floor && x.captureAt === null) : [];
  plan.clear();
  // 이미 앞면으로 내려앉은 패: 다시 뒤집지 않는다
  for (const [id, x] of kept) plan.set(id, { ...x, startAt: 0, turn: 0, flip: false });
  // 연출하는 차례에 다시 움직이는 패(건너뛴 차례에 바닥에 놓였다가 마지막 차례에 먹힌 패)는 계획대로 움직인다
  if (skipped) for (const e of evs) {
    for (const id of (e.cards as string[] | undefined) ?? []) planQuiet.delete(id);
    if (typeof e.card === 'string') planQuiet.delete(e.card);
  }
  planSeen = Math.max(planSeen, ...evs.map((e) => e.id));
  let turn = continuing ? 0 : -1;
  let hasFlip = kept.length ? kept.some(([, x]) => x.flip) : !continuing;
  // 이 차례가 시작되는 때 · 이 차례 안에서 뒤로 미룬 만큼 · 이 차례의 마지막 컷인이 끝나는 때 · 이 차례가 끝나는 때 (다음 차례는 그 뒤)
  let start = 0;
  let off = 0;
  let cutEnd = 0;
  let end = TURN_MS;
  // 가져올 패를 고른 뒤에 이어지는 연출: 낸 패는 이미 바닥에 있으므로 기다리지 않고 바로 이어 간다
  if (continuing) off = evs.some((e) => e.t === 'flip') ? -(AT_FLIP - 350) : -(AT_TAKE - 350);
  const at = () => start + off;
  const newTurn = () => {
    if (turn >= 0) start = Math.max(end, start + TURN_MS);
    else start = Math.max(start, cutEnd);
    turn += 1;
    hasFlip = false;
    off = 0;
    cutEnd = 0;
    end = start + TURN_MS;
  };
  const cut = (id: number, when: number) => {
    const a = Math.max(0, when, cutEnd);
    cutinAt.set(id, a);
    cutEnd = a + CUTIN_SHOW;
    end = Math.max(end, cutEnd - 100);
    return a;
  };
  const until = (t: number) => (end = Math.max(end, t));
  // 흔들기는 패를 내기 전에 온다: 흔들기가 연 차례에 이어지는 '냄' 이 차례를 또 열지 않게
  let opened = false;
  // i 번째 사건 뒤로 쪽 · 뻑 먹기 등으로 받는 피가 이어지면 그것을 다 가져오는 때 (0 = 없다).
  // 판쓸이 · 5광 컷인은 그 뒤에 (컷인이 그 움직임을 가리지 않게)
  const takenAfter = (i: number) => {
    let n = 0;
    for (let k = i + 1; k < evs.length && (evs[k].t === 'steal' || evs[k].t === 'sseul'); k++) if (evs[k].t === 'steal' && evs[k].reason !== '쓸') n++;
    return n ? AT_TAKE + 480 + (n - 1) * STEAL_GAP + 900 : 0;
  };
  let steals = 0;
  let sseulAt = 0;
  for (const [i, e] of evs.entries()) {
    const seat = typeof e.seat === 'number' ? e.seat : null;
    if (e.t === 'shake' || ((e.t === 'play' || e.t === 'bomb') && !opened) || (e.t === 'flip' && hasFlip)) {
      newTurn();
      steals = 0;
      sseulAt = 0;
    }
    opened = e.t === 'shake';
    if (seat !== null && !NOT_ACTOR.has(e.t) && planActors[planActors.length - 1]?.seat !== seat) planActors.push({ at: start, seat });
    if (e.t === 'shake') {
      // 흔들기: 석 장을 보여 주는 컷인이 끝난 뒤에 패를 낸다
      cut(e.id, start + 100);
      off += CUTIN_SHOW + 50;
    } else if (e.t === 'play' || e.t === 'bomb') {
      const b0 = at();
      const cards = (e.cards as string[]) ?? [];
      cards.forEach((id, i) =>
        plan.set(id, { startAt: b0 + AT_PLAY + (e.t === 'bomb' ? i * BOMB_GAP : 0), src: 'hand', seat, flip: false, captureAt: null, via: null, turn, floor: false }),
      );
      if (e.t === 'bomb') {
        planFx.push({ at: b0 + 2 * BOMB_GAP + 560, kind: 'boom', seat: seat ?? 0, cards });
        cut(e.id, b0 + BOMB_CUTIN_AT);
        off += BOMB_EXTRA;
      }
    } else if (e.t === 'flip' && typeof e.card === 'string') {
      hasFlip = true;
      plan.set(e.card, { startAt: at() + AT_FLIP, src: 'pile', seat, flip: true, captureAt: null, via: null, turn: Math.max(0, turn), floor: false });
    } else if (e.t === 'jjok' || e.t === 'ttadak') {
      planFx.push({ at: at() + AT_FLIP + 580, kind: e.t, seat: seat ?? 0, cards: monthCards(e.month) });
      off += WORD_EXTRA;
    } else if (e.t === 'ppeok') {
      cut(e.id, at() + AT_FLIP + 600);
    } else if (e.t === 'ppeok_eat') {
      if (e.own) {
        // 자뻑: 컷인이 끝난 뒤에 더미를 가져간다 (가져가는 동작 · 빼앗는 피가 컷인에 가리지 않게)
        const a = cut(e.id, at() + AT_FLIP + 600);
        off = Math.max(off, a + CUTIN_SHOW - AT_TAKE - start);
      } else {
        planFx.push({ at: at() + AT_FLIP + 580, kind: 'eat', seat: seat ?? 0, cards: monthCards(e.month) });
        off += WORD_EXTRA;
      }
    } else if (e.t === 'capture') {
      const t0 = at() + AT_TAKE;
      const cards = (e.cards as string[]) ?? [];
      for (const id of cards) {
        const cur = plan.get(id);
        if (cur) cur.captureAt = t0;
        else plan.set(id, { startAt: t0, src: 'hand', seat, flip: false, captureAt: t0, via: null, turn: Math.max(0, turn), floor: true });
      }
      planFx.push({ at: t0 + 540, kind: 'take', seat: seat ?? 0, cards });
      until(t0 + 640);
      // 5광이 된 순간: 광이 자리에 놓인 뒤
      if (seat !== null && p.players[seat]?.captured.gwang.length === 5 && cards.some((id) => cardById(id).kind === 'gwang') && !fiveGwang.has(`${key}:${seat}`)) cut(e.id, at() + (takenAfter(i) || AT_TAKE + 600));
    } else if (e.t === 'sseul') {
      sseulAt = cut(e.id, at() + (takenAfter(i) || SSEUL_AT));
      planFx.push({ at: at() + AT_TAKE + 560, kind: 'sweep', seat: seat ?? 0, cards: [] });
    } else if (e.t === 'steal' && typeof e.card === 'string') {
      // 빼앗은 피는 먹은 패가 놓인 뒤에 한 장씩. 판쓸이로 받는 피는 '판쓸이!' 컷인이 끝난 뒤 (다른 움직임에 묻히지 않게)
      const t0 = Math.max(e.reason === '쓸' ? sseulAt + CUTIN_SHOW : 0, at() + AT_TAKE + 480) + steals++ * STEAL_GAP;
      const before = plan.get(e.card);
      plan.set(e.card, { startAt: t0, src: 'hand', seat, flip: false, captureAt: t0, via: null, turn: Math.max(0, turn), floor: false, ...(before?.captureAt != null ? { prev: { ...before, prev: undefined } } : {}) });
      const two = cardById(e.card).ssangpi || cardById(e.card).gukjin;
      if (typeof e.from === 'number') planFx.push({ at: t0, kind: 'lost', seat: e.from, cards: [e.card] });
      planFx.push({ at: t0 + 540, kind: 'steal', seat: seat ?? 0, cards: [e.card], text: two ? '쌍피 빼앗기!' : '피 빼앗기!' });
      until(t0 + 900);
    } else if (e.t === 'go' && evs.slice(i + 1).some((x) => x.t === 'play' || x.t === 'bomb' || x.t === 'flip')) {
      // '고!' 뒤로 상대의 차례가 같이 들어왔다: 고부터 보이고 상대가 둔다 (없으면 다른 컷인처럼 연출이 끝난 뒤에)
      cut(e.id, turn < 0 ? 0 : end - 100);
    } else if (e.t === 'gukjin') {
      planFx.push({ at: start, kind: 'gukjin', seat: seat ?? 0, cards: [], text: e.as === 'ssangpi' ? '국진은 쌍피!' : '국진은 열끗!' });
    }
  }
}
/** 그 패가 바닥을 거쳐 가는 움직임 (빼앗긴 패면 빼앗기기 전의 것) */
const legOf = (id: string) => plan.get(id)?.prev ?? plan.get(id);
const monthCards = (m: unknown) => CARDS.filter((c) => c.month === m).map((c) => c.id);

/** 낸 패·뒤집은 패가 먹힐 때 내려앉을 바닥 자리: 같은 달 바닥 패가 있던 자리 위, 없으면 같은 차례에 먼저 내려앉은 같은 달 패 위, 그것도 없으면 빈 칸 */
function landingSpot(t: Ctx, id: string, fw: number, fallback: { x: number; y: number }) {
  const me = legOf(id)!;
  const m = cardById(id).month;
  // 같은 차례·같은 달: 원래 바닥에 있던 패들 (가장 왼쪽 것이 묶음의 첫 자리)과, 나보다 먼저 내려앉는 패의 수
  let first: { x: number; y: number } | null = null;
  let onFloor = 0;
  let earlier = 0;
  let earlierSpot: { x: number; y: number } | null = null;
  for (const other of plan.keys()) {
    const pl = legOf(other)!;
    if (other === id || pl.turn !== me.turn || cardById(other).month !== m) continue;
    if (pl.floor) {
      // 원래 바닥에 있던 패 (손·더미에서 온 패가 아닌 것)
      const lp = t.lastPos(other);
      if (!lp) continue;
      onFloor++;
      if (!first || lp.x < first.x) first = lp;
    } else if (pl.via && pl.startAt < me.startAt) {
      earlier++;
      if (!earlierSpot || pl.via.x > earlierSpot.x) earlierSpot = pl.via;
    }
  }
  // 바닥 묶음이 있으면 그 옆으로 한 칸씩 (바닥 패 수 + 먼저 내려앉은 패 수만큼 밀어서 서로 겹치지 않게)
  if (first) {
    const k = onFloor + earlier;
    return { x: first.x + k * fw * 0.4, y: first.y + k * fw * 0.06 };
  }
  // 바닥 패는 없고 같은 차례에 먼저 내려앉은 같은 달 패가 있으면 그 옆, 그것도 없으면 빈 칸
  if (earlierSpot) return { x: earlierSpot.x + fw * 0.4, y: earlierSpot.y + fw * 0.06 };
  return { x: fallback.x, y: fallback.y };
}

/** 바닥 자리: 달마다 한 번 정한 칸을 그 달 패가 다 없어질 때까지 유지 (패가 들고 나도 다른 패는 그대로) */
const slotOf = new Map<string, number>();
let slotKey = '';
/** 방금 비워진 칸 → 비워진 때. 한 차례의 연출(먹은 패가 날아가기까지)이 끝날 동안은 다른 패를 놓지 않는다 */
const slotFreedAt = new Map<number, number>();
const SLOT_HOLD_MS = TURN_MS + 600;
const FLOOR_SLOTS = 12;
/**
 * 임시로 내려놓은 패(방금 누른 내 패 · 고르기를 기다리는 낸 패)가 앉은 빈 칸: 달 → 칸.
 * 새 상태가 와서 그 달의 묶음이 바닥에 생기면 바로 그 칸을 준다. 이게 없으면 칸을 달 순서로 다시 나눠 주면서
 * 뒤집은 패(더 작은 달)가 그 칸을 차지하고, 이미 내려앉은 내 패가 옆 칸으로 옮겨 간다
 */
const restSlot = new Map<number, number>();
function floorSlots(floor: MatgoPublic['floor'], key: string): { slots: number[]; free: number; frees: number[] } {
  if (key !== slotKey) {
    slotKey = key;
    slotOf.clear();
    slotFreedAt.clear();
    restSlot.clear();
  }
  const keys = floor.map((f, i) => (f.cards.length ? `m${cardById(f.cards[0]).month}` : `e${i}`));
  const now = performance.now();
  for (const [k, n] of [...slotOf]) {
    if (keys.includes(k)) continue;
    slotOf.delete(k);
    // 방금 먹힌 패가 있던 칸: 그 패들이 날아가는 동안에는 새 패(뒤집은 패 등)를 그 위에 놓지 않는다
    slotFreedAt.set(n, now);
  }
  for (const [n, at] of [...slotFreedAt]) if (now - at > SLOT_HOLD_MS) slotFreedAt.delete(n);
  const used = new Set(slotOf.values());
  // 임시로 내려놓은 패가 앉아 있는 칸: 그 달의 묶음이 생기면 그 칸을 그대로 쓰고, 다른 달은 그 칸을 쓰지 않는다
  for (const [m, n] of [...restSlot]) {
    if (used.has(n)) restSlot.delete(m);
    else if (keys.includes(`m${m}`) && !slotOf.has(`m${m}`)) {
      slotOf.set(`m${m}`, n);
      used.add(n);
    }
  }
  const held = new Set(restSlot.values());
  const lowestFree = () => {
    // 비어 있고 방금 비워진 칸도 아닌 곳부터. 그런 칸이 없으면 (바닥이 꽉 찼으면) 방금 비워진 칸이라도 쓴다
    for (let n = 0; n < FLOOR_SLOTS; n++) if (!used.has(n) && !held.has(n) && !slotFreedAt.has(n)) return n;
    let n = 0;
    while (used.has(n) || held.has(n)) n++;
    return n;
  };
  const slots = keys.map((k) => {
    let n = slotOf.get(k);
    if (n === undefined) {
      n = lowestFree();
      slotOf.set(k, n);
      used.add(n);
    }
    return n;
  });
  // 빈 칸들 (앞에서부터 쓸 순서). 서로 다른 달의 패가 같은 빈 칸에 겹쳐 놓이지 않게 여러 개를 준다
  const frees: number[] = [];
  const tmp = new Set([...used, ...held]);
  for (let i = 0; i < 6; i++) {
    let n = -1;
    for (let k = 0; k < FLOOR_SLOTS; k++) if (!tmp.has(k) && !slotFreedAt.has(k)) { n = k; break; }
    if (n < 0) for (let k = 0; k < FLOOR_SLOTS + 6; k++) if (!tmp.has(k)) { n = k; break; }
    tmp.add(n);
    frees.push(n);
  }
  return { slots, free: frees[0], frees };
}

let shake = false;
/** 더미 자리 (판 정리 때 패를 이리로 모은다) */
let pilePos = { x: 0, y: 0 };
/** 패 나눠 주기: 이 판(방:판 번호)을 처음 그린 때와, 그때 막 시작한 판이었는지 */
let dealKey = '';
let dealStartAt = 0;
let dealFresh = false;
let planDelayedFor = '';
/** 내 손패 10장을 다 받는 데 걸리는 시간 (그 뒤에 달 순서로 정렬한다) */
const HAND_DEAL_MS = 2500;
let sortTimer: ReturnType<typeof setTimeout> | null = null;
/**
 * 총통 (처음 받은 손패에 같은 달 4장 → 그 자리에서 승리): 패를 다 나눠 준 뒤 그 4장을 바닥 가운데에 펼쳐 보여 주고 '총통!' → 결과 창.
 * CHONG_CUTIN_AT: 나눠 주기가 끝난 뒤 4장이 다 펼쳐지고 컷인이 뜨기까지
 */
let chongTimer: ReturnType<typeof setTimeout> | null = null;
const CHONG_GAP = 150;
const CHONG_CUTIN_AT = 3 * CHONG_GAP + 800;
/** 패를 다 나눠 주는 데 걸리는 시간 (손패 10장씩 + 바닥 8장을 0.09초 간격으로) */
const DEAL_MS = 3200;
/** 방금 누른 내 패 (서버 답을 기다리지 않고 바로 바닥에 내려놓는다) */
let picked: string | null = null;
/** 이 화면의 '내가 패를 낼 차례' (방·판·마지막 사건 id). 내 차례가 아니면 '' — 흔들기 체크를 되살릴 때 같은 차례인지 본다 */
/** '낼 패를 누르세요' 를 띄운 차례와 그 시각 */
let hintKey = '';
let hintAt = 0;
let playTurnKey = '';
const turnKeyOf = (t: Ctx) => {
  const p = t.pub;
  if (!p) return '';
  const round = (p as unknown as { round?: number }).round ?? t.room.round_no;
  return `${t.room.id}:${round}:${p.events[p.events.length - 1]?.id ?? 0}`;
};
/** 지금 바닥에 임시로 놓여 있는 패 (방금 누른 내 패 · 고르기 대기 중인 낸 패·뒤집은 패). 먹을 때 그 자리에서 이어 간다 */
const onFloorNow = new Set<string>();

/** 패 내기: 누르자마자 그 패를 바닥에 내려놓고 서버에 보낸다 (답을 기다리느라 반응이 늦어 보이지 않게) */
function playCard(t: Ctx, id: string) {
  // 그린 뒤에 연출이 다시 시작됐을 수도 있다: 누르는 순간에도 한 번 더 본다
  if (t.busy || picked || holdLeft(t) > 0) return;
  picked = id;
  const withShake = shake && !!t.priv?.shakeable.includes(cardById(id).month);
  t.redraw();
  // 흔들기 체크는 이번에 낸 패에만: 다음 차례에 남아 있지 않게 (받지 않았으면 다시 켜 둔다)
  shake = false;
  const key = turnKeyOf(t);
  void t.act({ type: 'play', card: id, shake: withShake }).then((ok) => {
    // 받지 않았으면 체크를 되살린다 — 아직 같은 판·같은 차례(내가 낼 차례)이고 이 패를 고른 채일 때만
    if (!ok && withShake && picked === id && key && playTurnKey === key) shake = true;
    // 서버가 받지 않았으면 다시 고를 수 있게
    if (!ok && picked === id) {
      picked = null;
      t.redraw();
    }
    // 받았는데도 새 상태가 오지 않으면 (통신 문제) 4초 뒤에는 풀어 준다
    if (ok) setTimeout(() => picked === id && ((picked = null), t.redraw()), 4000);
  });
}
/** 이펙트가 터질 자리 (마지막으로 그린 배치) */
let spotsNow: { fw: number; capW: number; panels: Map<number, Rect>; trays: Map<number, Rect[]>; floor: Rect } | null = null;
/** 먹은 패 칸 번호 (TRAYS 순서) */
const trayOf = (id: string) => TRAYS.findIndex(([k]) => k === cardById(id).kind);

/** 컷인이 없는 사건의 이펙트 하나 */
function runFx(t: Ctx, f: PlanFx, seq: number) {
  const S = spotsNow;
  const { scene } = t;
  if (!S || !scene.sys?.isActive()) return;
  const spot = (x: number, y: number) => toScreen(scene, x, y);
  const mine = f.seat === t.mySeat;
  if (f.kind === 'jjok' || f.kind === 'ttadak' || f.kind === 'eat') {
    // 그 달 패가 내려앉은 자리
    const here = (seq === planSeq ? f.cards.map((id) => legOf(id)?.via ?? (legOf(id)?.floor ? t.lastPos(id) : null)) : []).filter((q): q is { x: number; y: number } => !!q);
    const q = here.length ? here.reduce((a, b) => (b.x > a.x ? b : a)) : { x: S.floor.x + S.floor.w / 2, y: S.floor.y + S.floor.h / 2 };
    const at = spot(q.x, q.y);
    const u = S.fw * at.k;
    const big = f.kind === 'ttadak';
    const text = f.kind === 'jjok' ? '쪽!' : big ? '따닥!' : '뻑 먹기!';
    sfx('coin', { rate: big ? 1.25 : 1.1 });
    fxFlash('primary', big ? 0.26 : 0.16);
    fxRing(at.x, at.y, u * 2.6, 'primary', Math.max(6, u * 0.18));
    fxRing(at.x, at.y, u * 1.8, 'pink', Math.max(4, u * 0.12), 90);
    fxBurst(at.x, at.y, { n: big ? 26 : 18, reach: u * 2.4, size: clamp(u * 0.2, 9, 16), shape: 'petal', tones: ['pink', 'primary', 'white'], life: 950 });
    fxBurst(at.x, at.y, { n: 12, reach: u * 2.1, size: clamp(u * 0.17, 8, 14), shape: 'star', tones: ['primary', 'white'], life: 800 });
    fxWord(at.x, at.y - u * 0.4, text, { size: clamp(u * 1.15, 38, 72), tone: 'primary', ms: 1150 });
    return;
  }
  if (f.kind === 'boom') {
    const q = f.cards.map((id) => legOf(id)?.via ?? t.lastPos(id)).find((x) => !!x) ?? { x: S.floor.x + S.floor.w / 2, y: S.floor.y + S.floor.h / 2 };
    const at = spot(q.x, q.y);
    const u = S.fw * at.k;
    sfx('bust', { rate: 0.8 });
    fxFlash('white', 0.55, 380);
    fxRing(at.x, at.y, u * 4, 'accent', Math.max(10, u * 0.3));
    fxRing(at.x, at.y, u * 2.8, 'white', Math.max(7, u * 0.2), 80);
    fxBurst(at.x, at.y, { n: 30, reach: u * 3.4, size: clamp(u * 0.2, 8, 15), shape: 'spark', tones: ['accent', 'primary', 'white'], life: 700, g: 80 });
    fxBurst(at.x, at.y, { n: 14, reach: u * 1.8, size: u * 0.34, shape: 'dust', tones: ['white', 'accent'], life: 720, g: -40 });
    scene.cameras.main.shake(320, 0.016);
    return;
  }
  if (f.kind === 'sweep') {
    // 판쓸이: 빈 바닥을 훑는 반짝임
    const n = 7;
    for (let i = 0; i < n; i++) {
      const at = spot(S.floor.x + (S.floor.w * (i + 0.5)) / n, S.floor.y + S.floor.h / 2);
      fxLater(i * 45, () => fxBurst(at.x, at.y, { n: 6, reach: S.fw * at.k * 1.1, size: 9, shape: 'star', tones: ['primary', 'white'], life: 620 }));
    }
    return;
  }
  const panel = S.panels.get(f.seat);
  const trays = S.trays.get(f.seat);
  if (!panel || !trays) return;
  if (f.kind === 'gukjin') {
    const at = spot(panel.x + panel.w / 2, panel.y + panel.h / 2);
    sfx('coin');
    fxRing(at.x, at.y, panel.h * at.k * 1.6, 'primary', 6);
    fxBurst(at.x, at.y, { n: 12, reach: panel.h * at.k * 1.3, size: 10, shape: 'petal', tones: ['accent', 'primary', 'white'], life: 800 });
    fxWord(at.x, at.y, f.text ?? '', { size: clamp(panel.h * at.k * 0.6, 24, 38), tone: 'primary', ms: 1100 });
    return;
  }
  if (f.kind === 'take') {
    // 먹은 패가 놓이는 칸마다 반짝
    const kinds = new Set(f.cards.map(trayOf));
    for (const k of kinds) {
      const R = trays[k];
      if (!R) continue;
      const at = spot(R.x + R.w / 2, R.y + R.h / 2);
      const good = k < 3;
      fxRing(at.x, at.y, R.h * at.k * (good ? 0.95 : 0.7), good ? 'primary' : 'white', good ? 5 : 3);
      fxBurst(at.x, at.y, { n: k === 0 ? 14 : good ? 8 : 5, reach: R.h * at.k * (k === 0 ? 1.1 : 0.8), size: clamp(R.h * at.k * 0.16, 6, 11), shape: 'star', tones: k === 0 ? ['accent', 'primary'] : ['primary', 'white'], life: k === 0 ? 760 : 520 });
    }
    return;
  }
  // 피 빼앗기: 빼앗긴 쪽 · 빼앗은 쪽
  const R = trays[3];
  const at = spot(R.x + R.w / 2, R.y + R.h / 2);
  const size = clamp(R.h * at.k * 0.52, 20, 34);
  if (f.kind === 'lost') {
    fxBurst(at.x, at.y, { n: 7, reach: R.h * at.k * 0.7, size: R.h * at.k * 0.14, shape: 'dust', tones: ['white'], life: 480, g: 0 });
    fxWord(at.x, at.y, f.seat === t.mySeat ? '앗!' : '휙!', { size: size * 0.9, tone: 'white', ms: 700 });
  } else {
    sfx('coin', { rate: 1.2, volume: mine ? 1 : 0.7 });
    fxRing(at.x, at.y, R.h * at.k * 1.1, 'pink', 5);
    fxBurst(at.x, at.y, { n: 10, reach: R.h * at.k, size: clamp(R.h * at.k * 0.18, 7, 12), shape: 'star', tones: ['pink', 'primary'], life: 640 });
    fxWord(at.x, at.y, f.text ?? '', { size, tone: 'primary', ms: 950 });
  }
}

/** 판 끝의 박: 한 사람이 쓴 박은 컷인 하나로 묶는다 ('독박 · 피박!'). 사람마다 따로따로 띄우면 앞의 '스톱!' 이 밀려난다 */
const BAKS: Record<string, string> = { gobak: '고박', pibak: '피박', gwangbak: '광박', meongbak: '멍박' };

/** 5광 컷인을 이미 보여 준 방:판:자리 (방마다 판 번호가 1부터 다시 시작하니 방 id 도 넣는다) */
const fiveGwang = new Set<string>();

/** 컷인이 뜨는 순간의 충격: 번쩍 · 고리 · 꽃잎 · 흔들림 (상대의 것도. 박 · 뻑은 붉게, 고 · 판쓸이 등은 노랗게) */
function cutinImpact(ev: { t: string; count?: unknown }, t: Ctx) {
  const bad = !!BAKS[ev.t] || ev.t === 'ppeok' || ev.t === 'nagari';
  const go = ev.t === 'go' ? Number(ev.count) || 1 : 0;
  const huge = ev.t === 'chongtong' || ev.t === 'capture' || ev.t === 'bomb' || ev.t === 'sseul' || go >= 3;
  const tone: FxTone = bad ? 'pink' : ev.t === 'go' ? 'teamA' : 'primary';
  const c = t.scene.game.canvas.getBoundingClientRect();
  const x = c.left + c.width / 2;
  const y = c.top + c.height / 2;
  const u = Math.min(innerWidth, innerHeight);
  fxFlash(tone, huge ? 0.42 : 0.28, 360);
  fxRing(x, y, u * (huge ? 0.62 : 0.48), tone, huge ? 14 : 9);
  if (huge) fxRing(x, y, u * 0.44, 'white', 8, 90);
  if (ev.t === 'nagari') return;
  fxBurst(x, y, { n: huge ? 44 : 24, reach: u * (huge ? 0.42 : 0.32), size: huge ? 14 : 11, shape: bad ? 'spark' : 'petal', tones: bad ? ['pink', 'white', 'accent'] : ['pink', 'primary', 'white'], life: huge ? 1250 : 950 });
  t.scene.cameras.main.shake(huge ? 280 : 160, huge ? 0.012 : 0.006);
}

export interface HwatuGame {
  game: 'matgo' | 'gostop';
  title: string;
  manual: string;
  engine: HwatuEngine;
  players: 2 | 3;
}

const makeUi = (o: HwatuGame): GameUI<MatgoPublic, MatgoPrivate> => ({
  game: o.game,
  title: o.title,
  manual: o.manual,
  // 배경음: 누가 한 번이라도 고를 부르면 판이 커진다 → 긴장 곡
  bgmBoss: (pub) => Object.values(pub.players ?? {}).some((p) => (p?.go ?? 0) > 0),
  icon: '🎴',
  back: '',
  backLabel: '해피월드 카지노',
  felt: () => theme().COLOR.skyMid,
  // 조작부는 담요 위에 뜨는 팝업이라 높이를 잡지 않는다 (담요가 화면 끝까지 쓴다: style.css 시아맞고)
  stableControls: false,
  landscape: o.players === 3,

  // 판은 기기에서 먼저 진행한다 (lib/solo-play.ts): 혼자 하는 판(사람 1명 + AI)은 서버 응답을 기다리지 않고 바로 두고 AI 는 내 차례의 연출이 다 끝난 뒤에 두며,
  // 사람 둘인 판은 내 행동을 바로 적용해 방 채널로 알리고 서버(심판)에는 뒤에서 차례로 보낸다
  local: soloPlay(o.engine, {
    // 낸 패 → 뒤집은 패 → 먹기까지의 연출 계획이 끝날 때까지.
    // 판 시작에는 패 나눠 주기(와 손패 정렬)가 끝날 때까지도: 내 화면에 패가 다 깔리기 전에 AI · 상대의 첫 수가 들어오지 않게
    busyLeft: () => Math.max(animLeft(), dealLeft()),
    onJump: (pub, round, roomId) => {
      const events = (pub as unknown as MatgoPublic).events ?? [];
      planSkip = { key: `${roomId}:${round}`, id: Math.max(0, ...events.map((e) => e.id)) };
      // 이어 가는 판이다: 패를 처음부터 나눠 주는 연출도 하지 않는다
      dealKey = planSkip.key;
      dealFresh = false;
    },
  }),

  // 화면의 차례: 방금 둔 사람의 연출이 끝날 때까지는 그 사람 (자리 줄 · 타이머 막대)
  turnSeat(t: Ctx) {
    return t.pub ? shownTurn(t.pub, holdLeft(t)) : undefined;
  },

  // 방을 나갈 때: 걸어 둔 타이머를 치운다 (남아 있으면 나간 방의 화면을 붙들고, 다시 들어온 방에서 새 타이머를 걸지 못한다)
  leave() {
    if (enableTimer) clearTimeout(enableTimer);
    enableTimer = null;
    if (sortTimer) clearTimeout(sortTimer);
    sortTimer = null;
    if (chongTimer) clearTimeout(chongTimer);
    chongTimer = null;
    picked = null;
    shake = false;
    playTurnKey = '';
    onFloorNow.clear();
    planQuiet.clear();
    planFx = [];
    fxStop();
  },

  // 화투 그림만 미리 받는다. 코드로 그리는 대신 그림(hwatu: 12달 식물 · 십이지 전신)은 화투 그림을 못 받은 패가 있을 때만
  // 같은 불러오기 안에서 더 받는다 (불러오기가 끝나기 전에 넣으므로 테이블을 그릴 때는 이미 있다). 예전에는 늘 받았다 (식물 12장 · 전신 12장)
  lazyFullArt: true,
  preload(scene, _avatarUrl, fullUrl) {
    for (const c of CARDS) scene.load.image(cardKey(c.id), cardUrl(c.id));
    scene.load.image(cardKey('back'), cardUrl('back'));
    let fallbackArt = false;
    scene.load.on('loaderror', (file: { key?: string }) => {
      if (fallbackArt || !String(file?.key ?? '').startsWith('hw-')) return;
      fallbackArt = true;
      for (let m = 1; m <= 12; m++) scene.load.image(plantKey(m), plantUrl(m));
      for (const a of ANIMAL_KEY) if (a) scene.load.image(`full-${a}`, fullUrl(a));
    });
  },

  draw(t: Ctx) {
    drawSeq++;
    const { scene } = t;
    const { W, H } = viewSize(scene);
    const T = theme();
    const C = T.COLOR;
    const p = t.pub;
    drawMat(scene, W, H);
    // 세로 화면(휴대폰): 손패는 다섯 장씩 두 줄
    const portrait = H > W * 1.15 || W < 520;
    const L = o.players === 3 ? layout3(W, H, p?.floor.length ?? 6) : layout(W, H, portrait, p?.floor.length ?? 8);
    const { cw, fw, capW } = L;
    placePops(scene, L.floor.y + L.floor.h / 2, L.extraY);

    // 바닥: 살짝 어두운 자리 + 패 놓는 칸마다 바느질 테두리
    const fg = scene.add.graphics();
    fg.fillStyle(T.MATGO.matDark, 0.45).fillRoundedRect(L.floor.x, L.floor.y, L.floor.w, L.floor.h, 16);
    const fh = fw * 1.55;
    for (let i = 0; i < L.slots; i++) {
      const { x, y } = L.floorPos(i, 12);
      fg.fillStyle(T.MATGO.matDark, 0.6).fillRoundedRect(x - fw / 2, y - fh / 2, fw, fh, fw * 0.14);
      fg.lineStyle(T.SHAPE.lineThin, C.panel, 0.75);
      stitch(fg, x - fw / 2 + 1, y - fh / 2 + 1, fw - 2, fh - 2, fw * 0.14, 5, 4);
    }

    if (!p) {
      // 대기 중: 자리 판(레디 표시) · 빈 먹은 패 칸 · 더미 · 내 손패 자리(뒷면)
      const mine = t.seats.find((s) => s.seat_no === t.mySeat) ?? t.seats[0];
      const others = seatOrder(t.seats.map((s) => s.seat_no), mine?.seat_no ?? 0).map((n) => t.seats.find((s) => s.seat_no === n)!);
      const waitTag = (s: (typeof t.seats)[number]): PanelTag[] => [!s.user_id || s.left_game ? { text: 'AI', color: 'track' } : s.ready ? { text: '레디!', color: 'win' } : { text: '준비 중', color: 'track' }];
      others.forEach((other, i) => {
        const O = L.opps[i];
        if (!O) return;
        playerPanel(scene, O.panel, { name: other.nickname, avatar: other.avatar, score: null, tags: waitTag(other), turn: false });
        sayAnchor(t, other.seat_no, O.panel, true);
      });
      for (const O of L.opps) captured(t, scene, O.trays, null, capW, () => ({}));
      if (mine) playerPanel(scene, L.myPanel, { name: mine.nickname, avatar: mine.avatar, score: null, tags: waitTag(mine), turn: false });
      if (mine) sayAnchor(t, mine.seat_no, L.myPanel, false);
      captured(t, scene, L.myTrays, null, capW, () => ({}));
      deck(scene, L.pile.x, L.pile.y, L.pw, null);
      const hand0 = hwatuRules(o.players).hand;
      for (let i = 0; i < hand0; i++) {
        const { x, y } = L.handPos(i, hand0);
        hwatu(scene, x, y, null, cw);
      }
      bubble(scene, L.floor.x + L.floor.w / 2, L.floor.y + L.floor.h / 2, '모두 레디하면 시작해요', clamp(Math.min(W, H) * 0.04, 15, 22));
      return;
    }

    const me = t.mySeat ?? p.seats[0];
    const P = p.players;
    /** 상대들 (화면 왼쪽부터). 고스톱은 내 다음 차례가 오른쪽 */
    const opps = seatOrder(p.seats, me);
    const oppHandOf = (seat: number | null) => L.opps[Math.max(0, opps.indexOf(seat ?? -1))].hand;
    const nSeats = p.seats.length;
    spotsNow = { fw, capW, panels: new Map(p.seats.map((s) => [s, s === me ? L.myPanel : L.opps[Math.max(0, opps.indexOf(s))].panel])), trays: new Map(p.seats.map((s) => [s, s === me ? L.myTrays : L.opps[Math.max(0, opps.indexOf(s))].trays])), floor: L.floor };
    const mp = P[me];
    const allCaptured = (pl: (typeof P)[number]) => [...pl.captured.gwang, ...pl.captured.yeol, ...pl.captured.tti, ...pl.captured.pi];
    // 판 시작(아직 아무도 안 냄): 더미에서 한 장씩 착착 나눠 준다 (내 패 → 상대 패 번갈아, 그다음 바닥)
    // 판 번호는 공개 상태에 든 값으로 (방 정보의 판 번호는 상태보다 늦게 바뀔 수 있다 → 새 판에 지난 판의 연출 계획이 남는다)
    const roundNo = (p as unknown as { round?: number }).round ?? t.room.round_no;
    updatePlan(p, roundNo, t.room.id);
    // 판 시작(패 나눠 주기): 아직 아무도 패를 내지 않았거나, 새 판을 처음 그리는 때 (상대가 선이면 상대의 첫 수가 같이 도착한다)
    const dealKeyNow = `${t.room.id}:${roundNo}`;
    if (dealKeyNow !== dealKey) {
      dealKey = dealKeyNow;
      dealStartAt = performance.now();
      // 이미 여러 차례가 지난 판(중간에 들어옴·새로고침)이면 나눠 주기 없이
      dealFresh = (p.events ?? []).filter((e) => e.t === 'play' || e.t === 'bomb').length <= p.seats.length - 1;
    }
    const noMoveYet = !p.turnCards && Object.values(P).every((x) => allCaptured(x).length === 0) && !(p.events ?? []).some((e) => e.t === 'play' || e.t === 'flip');
    const dealing = noMoveYet || (dealFresh && performance.now() - dealStartAt < 1200);
    // 상대의 첫 수는 패를 다 나눠 준 뒤에 보여 준다 (계획마다 한 번만 늦춘다).
    // 나눠 주는 도중에 도착한 수도 (상대 기기가 먼저 시작했다 · 서버가 공개한 상태로 따라간다) 남은 나눠 주기 시간만큼 늦춘다.
    // 나눠 주는 도중에 계획을 다시 세웠으면 (한 차례가 고르기로 두 번에 나뉘어 왔다 등) 그 계획도 늦춘다
    const dealRest = dealFresh ? dealStartAt + DEAL_MS - performance.now() : 0;
    const delayKey = `${dealKeyNow}:${planSeq}`;
    if (dealRest > 0 && !noMoveYet && plan.size && planDelayedFor !== delayKey) {
      planDelayedFor = delayKey;
      for (const pl of plan.values()) {
        pl.startAt += dealRest;
        if (pl.captureAt !== null) pl.captureAt += dealRest;
        if (pl.prev) {
          pl.prev.startAt += dealRest;
          if (pl.prev.captureAt !== null) pl.prev.captureAt += dealRest;
        }
      }
      for (const [k, v] of cutinAt) cutinAt.set(k, v + dealRest);
      for (const f of planFx) f.at += dealRest;
      for (const a of planActors) a.at += dealRest;
    }

    if (planSeq !== fxSeq) {
      fxSeq = planSeq;
      const seq = planSeq;
      // 여러 차례가 한꺼번에 들어왔으면 차례가 넘어갈 때마다 다시 그린다 ('차례' 표시가 지금 두는 사람에게 가게)
      for (const a of planActors.slice(1)) fxLater(planBuiltAt + a.at - performance.now() + 20, () => seq === planSeq && scene.sys?.isActive() && forceRedraw(t));
      for (const f of planFx) fxLater(planBuiltAt + f.at - performance.now(), () => runFx(t, f, seq));
    }
    const DEAL_GAP = 90;
    // 총통: 나눠 주기가 끝나면 그 4장을 펼쳐 보여 준다 (그때 한 번 다시 그린다). 이어 보는 판(새로고침 등)은 바로 펼친 채로
    const chongEv = (p.events ?? []).find((e) => e.t === 'chongtong');
    const chongCards = chongEv && Array.isArray(chongEv.cards) && chongEv.cards.length === 4 ? (chongEv.cards as string[]) : [];
    const chongSeat = typeof chongEv?.seat === 'number' ? chongEv.seat : null;
    const chongWait = chongCards.length && dealFresh ? dealStartAt + DEAL_MS - performance.now() : 0;
    const chongShow = chongCards.length > 0 && chongWait <= 0;
    if (chongCards.length && chongWait > 0 && !chongTimer) {
      chongTimer = setTimeout(() => {
        chongTimer = null;
        forceRedraw(t);
      }, chongWait + 30);
    }

    // 자리 판: 아바타 · 이름 · 꼬리표(차례 · 고 · 흔들기 · 폭탄 피) · 점수 방울
    // 차례 표시는 방금 둔 사람의 연출이 다 끝난 뒤에 넘어간다 (내 패를 뒤집는 중인데 '상대 차례'로 보이지 않게)
    const handDealt = !dealFresh || performance.now() - dealStartAt >= HAND_DEAL_MS;
    if (handDealt && dealFresh && handSortKey !== dealKeyNow) {
      handSortKey = dealKeyNow;
      handSortAt = performance.now();
    }
    const hold = holdLeft(t);
    const turnNow = shownTurn(p, hold);
    const tagsOf = (pl: (typeof P)[number], seat: number): PanelTag[] => [
      // (끝난 판: 스톱 · 박 컷인이 나오는 동안 '패 내는 중…' 이 남지 않게)
      ...(turnNow === seat && p.phase !== 'done' ? [{ text: seat === t.mySeat ? '내 차례!' : hold > 0 && p.turn !== seat ? '패 내는 중…' : '생각 중…', color: 'pink', bounce: true } as PanelTag] : []),
      // 위쪽 자리 줄을 숨긴 대신 여기서 알려 준다: 나간 사람 자리(AI 대신) · 다음 판에 들어올 사람 · 레디/대기
      ...seatTags(seat),
      ...(pl.go ? [{ text: `${pl.go}고`, color: 'teamA' } as PanelTag] : []),
      ...(pl.shakes ? [{ text: `흔들기 ${pl.shakes}`, color: 'accent' } as PanelTag] : []),
      // 이번 판에 낸 뻑 횟수 (세 번이면 삼뻑 승리. 보너스는 첫 차례의 첫뻑 ×2 · 이어진 둘째 차례의 연뻑 ×3 뿐이다)
      ...(pl.ppeok ? [{ text: pl.ppeok >= 3 ? '삼뻑!' : `뻑 ${pl.ppeok}`, color: 'pink' } as PanelTag] : []),
      ...(pl.bombFill ? [{ text: `폭탄 피 ${pl.bombFill}`, color: 'track' } as PanelTag] : []),
      // 족보 진행 · 박 경고 ('고도리 2/3' · '피 6장 · 피박 위험'): 자리가 모자라면 뒤쪽 칸부터 빠진다 (경고가 앞)
      ...(p.phase === 'done' ? [] : matgoChips(pl, p.seats.filter((x) => x !== seat).map((x) => P[x])).map((c) => ({ text: c.text, color: c.warn ? 'pink' : 'white' }) as PanelTag)),
    ];
    function seatTags(seat: number): PanelTag[] {
      const row = t.seats.find((s) => s.seat_no === seat);
      if (!row) return [];
      const out: PanelTag[] = [];
      // AI 자리: 방에 이어 온 AI 돈 (shell seatBank)
      const bank = t.seatBank(seat);
      if (bank !== null) out.push({ text: `💰 ${shortChips(bank)}냥`, color: 'track' } as PanelTag);
      if (row.user_id && row.left_game) out.push({ text: 'AI 대신', color: 'track' } as PanelTag);
      if (row.pending_user_id) out.push({ text: `다음 판: ${row.pending_nickname ?? '새 친구'}`, color: 'teamA' } as PanelTag);
      if (t.room.status === 'waiting' && row.user_id && !row.left_game) {
        if (row.ready) out.push({ text: '레디!', color: 'win' });
        // (방은 판이 끝나는 순간 '대기'가 된다: 컷인 · 결과를 보는 동안에는 붙이지 않는다)
        else if (p?.phase !== 'done') out.push({ text: '대기', color: 'track' });
      }
      return out;
    }
    const subOf = (pl: (typeof P)[number]) => pl.breakdown.map((l) => `${l.label} ${l.points}점`).join(' · ');
    opps.forEach((opp, k) => {
      const O = L.opps[k], op = P[opp];
      playerPanel(scene, O.panel, { name: t.seatName(opp), avatar: t.seatAvatar(opp), score: op.score, tags: tagsOf(op, opp), sub: portrait ? undefined : subOf(op), turn: turnNow === opp, reserve: O.reserve, popKey: `${t.room.id}:${opp}` });
      sayAnchor(t, opp, O.panel, true);
      // 상대 손패(뒷면). 상대의 총통: 펼쳐 보인 4장만큼 뒷면이 줄어든다
      const backs = Math.max(0, op.handCount - (chongShow && chongSeat === opp ? 4 : 0));
      for (let i = 0; i < backs; i++) {
        const back = hwatu(scene, O.hand.x + (i - (backs - 1) / 2) * L.backStep, O.hand.y, null, L.bw);
        t.track(back, nSeats === 2 ? `opp:${i}` : `opp:${opp}:${i}`, { from: L.pile, delay: dealing ? (i * nSeats + k + 1) * DEAL_GAP : 0 });
      }
    });
    playerPanel(scene, L.myPanel, { name: t.seatName(me), avatar: t.seatAvatar(me), score: mp.score, tags: tagsOf(mp, me), sub: subOf(mp), turn: turnNow === me, popKey: `${t.room.id}:${me}` });
    sayAnchor(t, me, L.myPanel, false);

    const pile = L.pile;
    pilePos = pile;
    // 공개 상태에서 이미 바닥·먹은 패에 있는 패 (내 비공개 손패가 늦게 와도 두 곳에 보이지 않게)
    const shownNow = new Set<string>([...p.floor.flatMap((f) => f.cards), ...Object.values(P).flatMap(allCaptured)]);
    const myHand = { x: W * 0.6, y: L.handPos(0, 10).y };
    // 이미 바닥에 내려놓아 둔 패(누르자마자 놓은 내 패 · 고르기를 기다리던 패)는 그 자리에서 이어 간다
    const srcOf = (id: string, pl: CardPlan) =>
      onFloorNow.has(id) && t.lastPos(id) ? t.lastPos(id)! : pl.src === 'pile' ? pile : pl.seat === me ? (t.lastPos(id) ?? myHand) : oppHandOf(pl.seat);
    // 내가 낸 패는 이미 눌러서 올려 둔 패라 빨리 내려앉는다 (0.22초. 다른 움직임은 0.56초)
    const myPlayDur = (pl: CardPlan) => (pl.src === 'hand' && pl.seat === me && !pl.floor ? 220 : undefined);
    // 늦게 내려앉는 패(뒤집은 패)가 먼저 내려앉은 패·바닥 패 위에 덮이게: 출발이 늦을수록 위
    const overOf = (pl: CardPlan) => Math.min(0.9, pl.startAt / 20000 + (pl.flip ? 0.05 : 0));
    const fromOpp = (pl: CardPlan) => pl.src === 'hand' && pl.seat !== me && !pl.floor;
    const srcSize = (pl: CardPlan) => (pl.src === 'pile' ? L.pw : pl.seat === me ? cw : L.bw);
    // 낸 패·뒤집은 패가 먹힐 때 먼저 내려앉을 바닥 자리 (시간 순서대로 한 번만 정한다)
    const FS = floorSlots(p.floor, `${t.room.id}:${roundNo}`);
    // 같은 달 바닥 패가 없을 때 내려앉을 빈 칸: 차례·달마다 다른 칸 (다른 달 패끼리 한 칸에 겹치지 않게)
    const freeFor = new Map<string, number>();
    const emptySlot = (key: string) => {
      if (!freeFor.has(key)) freeFor.set(key, freeFor.size);
      return FS.frees[Math.min(FS.frees.length - 1, freeFor.get(key)!)];
    };
    const emptySpot = (key: string) => L.floorPos(emptySlot(key), 12);
    [...plan.keys()]
      .map((id) => [id, legOf(id)!] as const)
      .filter(([, pl]) => pl.captureAt !== null && !pl.floor && pl.src !== 'hand' || (pl.captureAt !== null && !pl.floor && pl.startAt !== pl.captureAt))
      .filter(([, pl]) => !pl.via && pl.startAt !== pl.captureAt)
      .sort((a, b) => a[1].startAt - b[1].startAt)
      .forEach(([id, pl]) => (pl.via = onFloorNow.has(id) && t.lastPos(id) ? t.lastPos(id)! : landingSpot(t, id, fw, emptySpot(`${pl.turn}:${cardById(id).month}`))));
    /** 먹은 패 자리로 가는 카드의 움직임 */
    const capOpts = (id: string): TrackOpts => {
      const whole = plan.get(id);
      const pl = legOf(id);
      // 먹자마자 빼앗긴 패: 먼저 먹은 사람의 피 칸에 놓였다가 빼앗은 사람에게 간다
      const R0 = whole?.prev && pl ? spotsNow?.trays.get(pl.seat ?? -1)?.[3] : undefined;
      const stop = R0 ? { x: R0.x + R0.w / 2, y: R0.y + R0.h / 2, leave: whole!.captureAt! } : undefined;
      // (연출을 건너뛴 차례에 먹은 패는 제자리에 바로)
      if (!pl) return planQuiet.has(id) ? { still: true } : { order: 2 };
      if (pl.via && pl.captureAt !== null) {
        // 손·더미 → 바닥(찰싹) → 잠깐 → 먹은 패 자리
        const via = pl.via;
        return {
          from: srcOf(id, pl),
          delay: pl.startAt,
          dur: myPlayDur(pl),
          over: overOf(pl),
          flip: pl.flip,
          hideFirst: fromOpp(pl),
          sound: onFloorNow.has(id) ? undefined : pl.flip ? 'flip' : 'deal',
          fromScale: (onFloorNow.has(id) ? fw : srcSize(pl)) / capW,
          via,
          viaScale: fw / capW,
          viaLeave: pl.captureAt,
          stop,
          // 이미 바닥에 내려놓아 둔 패는 다시 찰싹하지 않는다
          onLand: onFloorNow.has(id) ? undefined : () => slapCard(id, scene, via.x, via.y, fw, true, t.dpr),
        };
      }
      // 바닥에 있던 패 (또는 뺏어 온 피): 가져가기 차례에 지금 자리에서 출발
      // 바닥 패는 가져가기 전까지 바닥 크기 그대로 있다가, 날아가면서 먹은 패 크기로 줄어든다
      return { delay: pl.captureAt ?? AT_TAKE, sound: 'chip', fromScale: pl.floor ? fw / capW : undefined, ...(stop ? { via: stop, viaLeave: stop.leave } : {}) };
    };
    opps.forEach((opp, k) => captured(t, scene, L.opps[k].trays, P[opp], capW, capOpts));

    // 바닥 (달별로 모아서)
    const floor = p.floor;
    // 내 차례이고, 화면의 차례 연출도 끝났을 때만 누를 수 있다 (연출이 끝나면 한 번 다시 그려 켠다)
    // (패 나눠 주기 · 상대 차례 연출 · 컷인이 남아 있으면 손패는 눌러도 아무 반응이 없다: 누를 수 있는 것으로 그리지 않는다)
    const myTurnNow = t.myTurn && hold <= 0;
    // 연출이 끝나면 한 번 다시 그린다: 차례 표시를 넘기고, 내 차례면 손패·버튼을 켠다
    if (hold > 0 && !enableTimer) {
      enableTimer = setTimeout(() => {
        enableTimer = null;
        forceRedraw(t);
      }, Math.min(hold, 20000) + 40);
    }
    // 바닥에 임시로 놓이는 패 (서버 상태의 바닥에는 아직 없다):
    //   · 방금 누른 내 패: 서버 답을 기다리지 않고 바로 바닥에 내려놓는다
    //   · 고르기 대기 중 (바닥에 같은 달이 2장): 이번 차례에 낸 패·뒤집은 패를 그 묶음 위에 놓아 3장으로 보이게 한 뒤 고른다
    // (내 총통: 펼쳐 보이는 4장은 손패에서 뺀다 — 손에서 바닥 가운데로 날아간다)
    const rawHand = (t.priv?.hand ?? []).filter((id) => !shownNow.has(id) && !(chongShow && chongSeat === me && chongCards.includes(id)));
    if (picked && !rawHand.includes(picked)) picked = null;
    const resting: { id: string; mine: boolean; flipped: boolean }[] = [];
    if (p.turnCards && p.choice?.kind === 'choose') {
      const mineTurn = p.choice.seat === me;
      for (const id of p.turnCards.played) if (!shownNow.has(id)) resting.push({ id, mine: mineTurn, flipped: false });
      if (p.turnCards.flipped && !shownNow.has(p.turnCards.flipped)) resting.push({ id: p.turnCards.flipped, mine: mineTurn, flipped: true });
    }
    if (picked && !resting.some((r) => r.id === picked)) resting.push({ id: picked, mine: true, flipped: false });
    /**
     * 같은 달을 겹쳐 놓을 때 한 장마다 벌리는 폭: 보통 패 너비의 0.4.
     * 오른쪽 칸에 다른 달이 있고 장수(n)가 많아 그 패를 덮게 되면 그만큼만 좁힌다
     */
    const usedSlots = new Set(FS.slots.filter((_, i) => floor[i]?.cards.length));
    const restIn = (m: number) => resting.filter((r) => cardById(r.id).month === m).length;
    const stackGap = (slot: number, n: number) => {
      const wide = fw * 0.4;
      if (n < 2 || !usedSlots.has(slot + 1)) return wide;
      const a = L.floorPos(slot, 12);
      const b = L.floorPos(slot + 1, 12);
      return b.y !== a.y ? wide : clamp((b.x - a.x - fw * 1.04) / (n - 1), fw * 0.16, wide);
    };
    const pick = p.choice?.kind === 'choose' && myTurnNow && !t.busy;
    let floorSeq = 0;
    floor.forEach((f, i) => {
      const { x, y } = L.floorPos(FS.slots[i], 12);
      // 한 묶음 안에서는 원래 있던 패가 아래, 이번에 온 패는 온 순서대로 위에 (낸 패 → 뒤집은 패)
      const arrive = (id: string) => plan.get(id)?.startAt ?? -1;
      const stack = f.cards.map((id, k) => ({ id, k })).sort((a, b) => arrive(a.id) - arrive(b.id) || a.k - b.k);
      const gap = f.cards.length ? stackGap(FS.slots[i], f.cards.length + restIn(cardById(f.cards[0]).month)) : 0;
      stack.forEach(({ id }, j) => {
        const glow = p.choice?.kind === 'choose' && p.choice.options.includes(id);
        const cx = x + j * gap;
        const cy = y + j * fw * 0.06;
        const card = hwatu(scene, cx, cy, id, fw, {
          glow,
          onClick: glow && pick ? () => void t.act({ type: 'choose', card: id }) : undefined,
        });
        // 처음 보는 패: 판 시작이면 더미에서 차례로, 아니면 사건 기록대로 (낸 패는 손에서, 뒤집은 패는 더미에서 뒤집으며)
        // 이번에 온 패(계획이 있는 패)는 사건 기록대로, 판 시작 때 깔린 패는 더미에서 차례로
        const pl = plan.get(id);
        if (!pl && dealing) t.track(card, id, { from: pile, delay: (hwatuRules(nSeats).hand * nSeats + floorSeq++) * DEAL_GAP, fromScale: L.pw / fw, sound: 'deal' });
        else if (pl)
          t.track(card, id, {
            from: srcOf(id, pl),
            delay: pl.startAt,
            dur: myPlayDur(pl),
            over: overOf(pl),
            flip: pl.flip,
            hideFirst: fromOpp(pl),
            // 이미 바닥에 내려놓아 둔 패(누르자마자 놓은 내 패 등)는 자리만 맞춘다: 소리·찰싹을 한 번 더 내지 않는다
            sound: onFloorNow.has(id) ? undefined : pl.flip ? 'flip' : 'deal',
            // 손패(또는 뒷면·더미) 크기에서 바닥 크기로
            fromScale: onFloorNow.has(id) ? 1 : srcSize(pl) / fw,
            // 바닥에 내려앉을 때 찰싹 (같은 달 패가 있으면 그 위에)
            onLand: onFloorNow.has(id) ? undefined : () => slapCard(id, scene, cx, cy, fw, j > 0, t.dpr),
          });
        else if (planQuiet.has(id)) t.track(card, id, { still: true });
        else t.track(card, id, { from: pile, fromScale: L.pw / fw });
      });
      if (f.ppeok || f.stacked) {
        const tag = label(scene, x, y - fw * 0.95, f.ppeok ? '뻑' : '쌓임', clamp(fw * 0.26, 12, 20), tc('pink')).setDepth(12);
        // 이번 차례에 온 패가 다 내려앉은 뒤에 표시한다 (겹치기도 전에 '뻑'이 먼저 보이지 않게)
        const lastLand = Math.max(0, ...f.cards.map((id) => (plan.has(id) ? planBuiltAt + plan.get(id)!.startAt + 620 : 0)));
        const wait = lastLand - performance.now();
        if (wait > 0) {
          tag.setVisible(false);
          scene.time.delayedCall(wait, () => tag.active && tag.setVisible(true));
        }
      }
    });
    const seenNow = new Set<string>();
    const extra = new Map<number, number>(); // 묶음(칸) → 이번에 더 얹은 장수
    const restOnFree = new Map<number, number>(); // 달 → 빈 칸에 임시로 놓은 장수
    for (const r of resting) {
      const m = cardById(r.id).month;
      const gi = floor.findIndex((f) => f.cards.length && cardById(f.cards[0]).month === m);
      let pos: { x: number; y: number };
      let onStack = false;
      if (gi >= 0) {
        const base = L.floorPos(FS.slots[gi], 12);
        const k = floor[gi].cards.length + (extra.get(gi) ?? 0);
        extra.set(gi, (extra.get(gi) ?? 0) + 1);
        pos = { x: base.x + k * stackGap(FS.slots[gi], floor[gi].cards.length + restIn(m)), y: base.y + k * fw * 0.06 };
        onStack = true;
      } else {
        // 같은 달이 없으면 빈 칸 (먼저 임시로 놓은 같은 달 패가 있으면 그 옆)
        // 같은 달끼리는 한 칸에 차례로, 다른 달은 다른 빈 칸
        // 한 번 앉은 칸은 그 달의 묶음이 바닥에 생길 때까지 지킨다 (새 상태가 와도 그 자리 그대로 → 옮겨 가지 않는다)
        const slot = restSlot.get(m) ?? emptySlot(`rest:${m}`);
        restSlot.set(m, slot);
        const base = L.floorPos(slot, 12);
        const k = restOnFree.get(m) ?? 0;
        restOnFree.set(m, k + 1);
        pos = { x: base.x + k * fw * 0.4, y: base.y + k * fw * 0.06 };
      }
      const card = hwatu(scene, pos.x, pos.y, r.id, fw);
      const first = !onFloorNow.has(r.id);
      t.track(card, r.id, {
        from: r.flipped ? pile : r.mine ? (t.lastPos(r.id) ?? myHand) : oppHandOf(p.choice?.seat ?? null),
        // 뒤집은 패로 고르기가 떴을 때도 차례대로: 낸 패가 내려앉은 뒤에 뒤집는다 (이 값이 없어 둘이 한꺼번에 날아갔다)
        delay: plan.get(r.id)?.startAt ?? 0,
        dur: r.mine && !r.flipped ? 220 : undefined,
        over: r.flipped ? 0.6 : 0.5,
        flip: r.flipped && first,
        sound: first ? (r.flipped ? 'flip' : 'deal') : undefined,
        fromScale: (r.flipped ? L.pw : r.mine ? cw : L.bw) / fw,
        onLand: first ? () => slapCard(r.id, scene, pos.x, pos.y, fw, onStack, t.dpr) : undefined,
      });
      seenNow.add(r.id);
    }
    // 이번에 임시로 놓지 않은 패는 표시를 지운다 (이번 그림의 먹기·바닥 계산에는 위에서 이미 썼다)
    for (const id of [...onFloorNow]) if (!seenNow.has(id)) onFloorNow.delete(id);
    for (const id of seenNow) onFloorNow.add(id);
    // 지켜 둔 빈 칸도 마찬가지: 이번에 그 달의 임시 패가 없으면 놓아준다 (묶음이 생겼으면 위에서 이미 그 칸을 받았다)
    for (const m of [...restSlot.keys()]) if (!restOnFree.has(m)) restSlot.delete(m);
    // 더미 (도톰한 뒷면 + 남은 장수 배지), 나가리 배수는 더미 아래
    deck(scene, pile.x, pile.y, L.pw, p.pileCount);
    if (p.nagariMul > 1) label(scene, pile.x, pile.y + L.pw * 0.775 + clamp(L.pw * 0.3, 12, 20) * 1.5, `나가리 ×${p.nagariMul}`, clamp(L.pw * 0.24, 11, 18), tc('primary'));
    // 이번 차례에 낸 패·뒤집은 패 (가로 화면만)
    if (p.turnCards && L.turnCards) {
      const tcards = [...p.turnCards.played, ...(p.turnCards.flipped ? [p.turnCards.flipped] : [])];
      const tx = L.turnCards.x;
      tcards.forEach((id, i) => hwatu(scene, tx - i * fw * 0.45, L.turnCards!.y, id, fw * 0.85));
      label(scene, tx, L.turnCards.y + fw * 1.0, '이번 차례', clamp(fw * 0.22, 12, 18));
    }

    // 나: 먹은 패 · 손패
    captured(t, scene, L.myTrays, mp, capW, capOpts);
    // 공개 상태가 내 비공개 손패보다 먼저 도착하면 방금 낸 패가 두 곳에 보인다 → 이미 바닥·먹은 패에 있는 패는 손패에서 뺀다
    // 내 패를 다 받은 뒤에는 달 순서로 정렬해 보여 준다 (받는 동안은 받은 순서대로 → 다 받으면 한 번 자리를 바꾼다)
    if (!handDealt && !sortTimer) {
      sortTimer = setTimeout(() => {
        sortTimer = null;
        forceRedraw(t);
      }, Math.max(0, dealStartAt + HAND_DEAL_MS - performance.now()) + 30);
    }
    const KIND_ORDER: Record<string, number> = { gwang: 0, yeol: 1, tti: 2, pi: 3 };
    const sortKey = (id: string) => cardById(id).month * 10 + (KIND_ORDER[cardById(id).kind] ?? 9);
    // 방금 누른 패는 이미 바닥에 내려놓았으므로 손패에서 뺀다
    const handRaw = rawHand.filter((id) => id !== picked);
    const hand = handDealt ? handRaw.map((id, k) => ({ id, k })).sort((a, b) => sortKey(a.id) - sortKey(b.id) || a.k - b.k).map((x) => x.id) : handRaw;
    // 나눠 받는 중일 때만 한 장씩 차례로 (정렬로 자리를 바꿀 때는 한꺼번에, 소리 없이)
    const dealingHand = dealing && !handDealt;
    const canPlay = myTurnNow && p.choice?.kind === 'play';
    // 바닥에 같은 달이 있어 먹을 수 있는 패는 노란 테두리로 (고를 수 있는 패와 같은 표시)
    const floorMonths = new Set(p.floor.filter((f) => f.cards.length).map((f) => cardById(f.cards[0]).month));
    hand.forEach((id, i) => {
      const { x, y } = L.handPos(i, hand.length);
      t.track(
        hwatu(scene, x, y, id, cw, {
          lift: canPlay,
          glow: floorMonths.has(cardById(id).month),
          onClick: canPlay && !t.busy && !picked ? () => playCard(t, id) : undefined,
        }),
        id,
        { from: pile, delay: dealingHand ? i * nSeats * DEAL_GAP : 0, sound: dealingHand ? 'deal' : undefined },
      );
    });

    // 총통: 그 4장을 바닥 가운데에 크게 펼친다 (내 것은 손에서, 상대 것은 상대 손에서 뒤집히며 한 장씩)
    if (chongShow) {
      const mineCt = chongSeat === me;
      const w = Math.min(fw * 1.35, (L.floor.w - 40) / 4.6);
      const h = w * 1.55;
      const gap = w * 1.12;
      const cx = L.floor.x + L.floor.w / 2;
      const cy = L.floor.y + L.floor.h / 2;
      const fs = clamp(w * 0.3, 14, 24);
      const pw = gap * 3 + w + 28;
      const ph = h + fs * 2 + 30;
      const panel = scene.add.graphics().setDepth(28);
      panel.fillStyle(T.MATGO.matDark, 0.92).fillRoundedRect(cx - pw / 2, cy - ph / 2, pw, ph, 16);
      panel.lineStyle(T.SHAPE.lineThin, C.outline, 1).strokeRoundedRect(cx - pw / 2, cy - ph / 2, pw, ph, 16);
      const who = chongSeat === null ? '' : t.seatName(chongSeat);
      label(scene, cx, cy - ph / 2 + fs * 0.95, `${who} 총통 · ${cardById(chongCards[0]).month}월 4장`, fs, tc('primary')).setDepth(31);
      chongCards.forEach((id, i) => {
        const x = cx + (i - 1.5) * gap;
        const y = cy + fs * 0.8;
        const card = hwatu(scene, x, y, id, w).setDepth(30);
        // 내 패는 손패 자리에서 그대로 이어 날아오고 (같은 패), 상대 패는 상대 손에서 뒤집히며 나온다
        t.track(card, mineCt ? id : `chong:${id}`, {
          from: mineCt ? (t.lastPos(id) ?? myHand) : oppHandOf(chongSeat),
          delay: i * CHONG_GAP,
          fromScale: (mineCt ? cw : L.bw) / w,
          flip: !mineCt,
          sound: 'deal',
          depth: 30,
          onLand: () => slapCard(id, scene, x, y, w, false, t.dpr),
        });
      });
    }
  },

  controls(t: Ctx, el: HTMLElement) {
    const p = t.pub;
    if (!p || t.mySeat === null) return;
    const c = p.choice;
    const turnKey = t.myTurn && c?.kind === 'play' ? turnKeyOf(t) : '';
    // 새 차례(다른 방·판·사건)가 되면 흔들기 체크를 지운다 — 시간 초과 자동 내기·상대 차례처럼 playCard 를 거치지 않고 차례가 넘어가도 남지 않게.
    // 같은 차례 안에서 다시 그릴 때는 그대로 둔다 (보내기 실패 뒤 되살린 체크 포함)
    if (turnKey && turnKey !== playTurnKey) shake = false;
    playTurnKey = turnKey;
    /** 팝업의 글자 (+ 작은 설명) */
    const ask = (text: string, small = '') => `<p class="mg-ask">${text}${small ? `<small>${small}</small>` : ''}</p>`;
    const hold = holdLeft(t);
    if (!t.myTurn || !c || hold > 0) {
      // 상대 차례 · 앞선 연출 중에는 아무것도 띄우지 않는다: 자리 판의 '생각 중…' · '패 내는 중…' 꼬리표가 알려 준다
      el.innerHTML = '';
      return;
    }
    // 버튼은 그린 뒤에도 누르는 순간에 한 번 더 확인한다 (그 사이 연출이 시작됐으면 아무 일도 하지 않는다)
    const send = (payload: Record<string, unknown>) => {
      if (holdLeft(t) > 0) return;
      void t.act(payload);
    };
    const dis = t.busy ? 'disabled' : '';
    if (c.kind === 'play') {
      const pv = t.priv;
      const shakeable = pv?.shakeable ?? [];
      const bombs = pv?.bombable ?? [];
      const extra = `${shakeable.length ? `<label class="btn"><input type="checkbox" id="shake" ${shake ? 'checked' : ''}/> 흔들기 (${shakeable.map((m) => `${m}월`).join(', ')})</label>` : ''}
        ${bombs.map((m) => `<button class="btn primary" data-bomb="${m}" ${dis}>💣 ${m}월 폭탄</button>`).join('')}
        ${c.canFlip ? `<button class="btn" id="flip" ${dis}>더미 뒤집기 (폭탄 피)</button>` : ''}`;
      // 안내는 차례가 올 때 글자로만 잠깐 (다시 그려도 처음부터 나오지 않게 지난 시간만큼 당겨 둔다)
      if (hintKey !== turnKey) {
        hintKey = turnKey;
        hintAt = performance.now();
      }
      el.innerHTML = `<p class="mg-hint" style="animation-delay:-${Math.round(performance.now() - hintAt)}ms">낼 패를 누르세요</p>${extra.trim() ? `<div class="mg-btns mg-extra">${extra}</div>` : ''}`;
      el.querySelector<HTMLInputElement>('#shake')?.addEventListener('change', (e) => (shake = (e.target as HTMLInputElement).checked));
      // 폭탄·더미 뒤집기를 보내면 흔들기 체크는 지운다 (다음 차례에 남아 있지 않게)
      const sendNoShake = (payload: Record<string, unknown>) => {
        if (holdLeft(t) > 0) return;
        shake = false;
        send(payload);
      };
      el.querySelectorAll<HTMLButtonElement>('[data-bomb]').forEach((b) => b.addEventListener('click', () => sendNoShake({ type: 'bomb', month: Number(b.dataset.bomb) })));
      el.querySelector('#flip')?.addEventListener('click', () => sendNoShake({ type: 'flip' }));
      return;
    }
    shake = false;
    if (c.kind === 'choose') {
      el.innerHTML = `<div class="mg-ctl mg-pop pick">${ask(`${c.stage === 'flip' ? '뒤집은 패로' : '낸 패로'} 가져올 패를 고르세요`)}<div class="mg-btns">${c.options
        .map((id) => `<button class="hw-pick" data-c="${id}" ${dis} title="${esc(cardById(id).name)}">${miniCard(id)}</button>`)
        .join('')}</div></div>`;
      el.querySelectorAll<HTMLButtonElement>('[data-c]').forEach((b) => b.addEventListener('click', () => send({ type: 'choose', card: b.dataset.c })));
      return;
    }
    if (c.kind === 'gukjin') {
      el.innerHTML = `<div class="mg-ctl mg-pop">${ask('국진(9월 열끗)을 어떻게 쓸까요?')}<div class="mg-btns">
        <button class="btn big" data-g="yeol" ${dis}>열끗으로</button><button class="btn big primary" data-g="ssangpi" ${dis}>쌍피로</button></div></div>`;
      el.querySelectorAll<HTMLButtonElement>('[data-g]').forEach((b) => b.addEventListener('click', () => send({ type: 'gukjin', as: b.dataset.g })));
      return;
    }
    if (c.kind === 'goStop') {
      // 판단 도우미: 지금 스톱하면 받을 금액(배수 포함, 엔진 정산과 같은 식)과 상대 위험(점수 · 남은 손패)
      const pre = matgoStopPreview(p, t.mySeat, t.room.base_unit);
      const oppNow = p.seats.filter((x) => x !== t.mySeat).map((x) => p.players[x]);
      const mulText = pre ? matgoMulText(pre.multipliers) : '';
      // 상대 위험을 앞에: 아랫줄은 한 줄로 자르므로(말줄임) 배수가 많아도 위험 문구는 늘 보인다
      const risk = [matgoRiskText(oppNow), mulText].filter(Boolean).join(' · ');
      const gain = pre ? `<small>${pre.total < 0 ? '-' : '+'}${t.fmt(Math.abs(pre.total))}냥</small>` : '';
      el.innerHTML = `<div class="mg-ctl mg-pop gs">${ask(`${c.score}점! 고 할까요, 스톱 할까요?${c.go ? ` (지금 ${c.go}고)` : ''}`, esc(risk))}<div class="mg-btns">
        <button class="btn big primary mg-go" id="go" ${dis}>고! ▶</button><button class="btn big mg-stop" id="stop" ${dis} ${pre ? `title="지금 스톱하면 ${t.fmt(pre.score)}점${mulText ? ` · ${esc(mulText)}` : ''}"` : ''}>스톱 ✋${gain}</button></div></div>`;
      el.querySelector('#go')!.addEventListener('click', () => send({ type: 'go' }));
      el.querySelector('#stop')!.addEventListener('click', () => send({ type: 'stop' }));
    }
  },

  resultHtml(t: Ctx) {
    const r = (t.pub as unknown as { result?: MatgoSummary })?.result;
    if (!r) return '<p>판이 끝났어요</p>';
    const full = (seat: number) => new URL(`shared/images/zodiac/full/${t.seatAvatar(seat)}.webp`, worldRoot()).href;
    const name = (seat: number) => t.pub?.players[seat]?.name ?? t.seatName(seat);
    // 뻑 보너스 (첫 차례의 첫뻑 기본금 ×2, 판의 맨 첫 패면 완전 첫뻑 ×3 · 이어서 둘째 차례에도 뻑이면 연뻑 ×3): 뻑을 낸 사람이 상대에게서 받는다.
    // 보너스가 붙지 않은 뻑(판 중간의 뻑)은 줄을 만들지 않는다. 예전 판 결과에는 없거나 몫(units)이 없을 수 있다 (그때는 횟수 기준)
    const ppeoks = (r.ppeoks ?? []).filter((x) => x.bonus > 0);
    const ppeokLines = ppeoks
      .map((x) => `<li><span>뻑 보너스 · <span data-nobrand>${esc(name(x.seat))}</span> ${ppeokLabel(x.units ?? (x.count >= 2 ? 5 : 2))}</span><b>${r.winner !== null && x.seat !== r.winner ? '-' : '+'}${t.fmt(r.winner !== null && x.seat !== r.winner ? x.bonus : x.bonus * (o.players - 1))}냥</b></li>`)
      .join('');
    if (r.result === 'nagari') {
      // 나가리여도 뻑 보너스는 오간다
      // 어느 자리든 고를 한 번이라도 불렀으면 '아무도 점수를 못 냈다' 가 아니다
      const goNagari = Object.values(t.pub?.players ?? {}).some((x) => (x?.go ?? 0) >= 1);
      const mine = t.resultSeat !== null ? (r.net?.[t.resultSeat] ?? 0) : 0;
      return `<div class="mg-res draw"><div class="mg-res-head"><div><b>나가리!</b><span>${goNagari ? '고 한 뒤 점수를 더 못 냈어요' : '아무도 점수를 못 냈어요'}</span></div></div>
        <p class="mg-res-money">다음 판 ×${r.nextNagari}</p>
        ${ppeokLines ? `<ul class="mg-res-lines">${ppeokLines}${mine ? `<li class="sum"><span>내 뻑 정산</span><b>${mine > 0 ? '+' : '-'}${t.fmt(Math.abs(mine))}냥</b></li>` : ''}</ul>` : ''}</div>`;
    }
    const meWin = r.winner === t.resultSeat;
    const payers = r.payers ?? [];
    // 3명: 진 사람마다 낸 돈이 다르므로 내 증감을 크게 보여 준다 (구경은 이긴 사람이 받은 돈)
    const myNet = r.net?.[t.resultSeat ?? r.winner!] ?? 0;
    // 졌어도 뻑 보너스로 번 판이면 '졌어요…' 대신 '판 끝!'
    const meLose = payers.length ? payers.some((x) => x.seat === t.resultSeat) && myNet <= 0 : r.loser === t.resultSeat;
    const money = payers.length ? Math.abs(myNet) : r.paid;
    // 부호: 3명이면 실제 증감 (졌어도 뻑 보너스로 벌 수 있고, 다른 사람의 독박 덕에 0 일 수 있다)
    const sign = payers.length ? Math.sign(myNet) : meWin ? 1 : meLose ? -1 : 0;
    const mulsOf = (list: string[]) => (list.length ? ` · ${matgoMulText(list)}` : '');
    const payerLines = payers
      .map((x) => `<li><span><span data-nobrand>${esc(name(x.seat))}</span>${x.covers ? ' · 독박 (두 사람 몫)' : ''}${mulsOf(x.multipliers)}</span><b>${x.covered ? '안 냄' : `${t.fmt(x.amount)}냥`}</b></li>`)
      .join('');
    const base = payers.length ? r.score * r.baseUnit * r.multiplier : r.amount;
    // 점수 금액 + 뻑 보너스 (이긴 사람 기준)
    const total = r.amount + ppeoks.reduce((a, x) => a + (x.seat === r.winner ? x.bonus * Math.max(1, payers.length) : -x.bonus), 0);
    // 셈 순서대로 하나씩 나타나게 (보여 주는 순서만: 숫자는 그대로). 자동으로 닫히기 전에 끝나도록 줄이 많으면 간격을 줄인다
    const stepMs = Math.min(110, Math.round(800 / Math.max(1, r.breakdown.length + 3)));
    let tallyAt = 180;
    const tl = () => `class="tl" style="--d:${(tallyAt += stepMs)}ms"`;
    const tlc = (cls: string) => `class="${cls} tl" style="--d:${(tallyAt += stepMs)}ms"`;
    const lines = r.breakdown.map((l) => `<li ${tl()}><span>${esc(l.label)}</span><b>${l.points}점</b></li>`).join('');
    // 배수: '3고 ×2'는 최종 점수에 이미 들어 있다 (점수 내역에 한 줄로) → 계산식에는 나머지 배수만
    const isGoMul = (m: string) => /^\d+고 ×/.test(m);
    const muls = r.multipliers.filter((m) => !isGoMul(m)).map((m) => (m.includes('×') ? m : `${m} ×2`));
    return `<div class="mg-res ${meWin ? 'win' : meLose ? 'lose' : 'draw'}">
      <div class="mg-res-head"><img src="${full(r.winner!)}" alt=""/><div><b>${meWin ? '이겼어요!' : meLose ? '졌어요…' : '판 끝!'}</b><span><span data-nobrand>${esc(name(r.winner!))}</span> 승리${r.samPpeok ? ' (삼뻑)' : r.chongtong ? ' (총통)' : ''}</span></div></div>
      <p class="mg-res-money ${sign > 0 ? 'plus' : sign < 0 ? 'minus' : ''}">${sign > 0 ? '+' : sign < 0 ? '-' : ''}${t.fmt(money)}냥</p>
      <ul class="mg-res-lines">${lines}
        ${r.goMultiplier > 1 ? `<li ${tl()}><span>${r.goCount}고</span><b>×${r.goMultiplier}</b></li>` : ''}
        <li ${tlc('sum')}><span>점수</span><b>${r.score}점</b></li></ul>
      <div class="mg-res-calc"><i ${tl()}>${r.score}점</i><em>×</em><i ${tl()}>점당 ${t.fmt(r.baseUnit)}냥</i>${muls.map((m) => `<em>×</em><i ${tlc('mul')}>${esc(m)}</i>`).join('')}<em>=</em><b ${tl()}>${t.fmt(base)}냥</b></div>
      ${payerLines ? `<ul ${tlc('mg-res-lines')}>${payerLines}</ul>` : ''}
      ${ppeokLines ? `<ul ${tlc('mg-res-lines')}>${ppeokLines}<li class="sum"><span>합계</span><b>${t.fmt(total)}냥</b></li></ul>` : ''}
      ${(payers.length ? (r.net[r.winner!] ?? 0) : r.paid) < total ? `<p ${tlc('mg-res-note')}>가진 만큼만 ${t.fmt(payers.length ? (r.net[r.winner!] ?? 0) : r.paid)}냥</p>` : ''}
    </div>`.replace('class="mg-res-money ', `style="--d:${tallyAt + stepMs}ms" class="tl mg-res-money `);
  },

  // 컷인은 그 사건이 든 차례의 연출에 맞춰 띄운다 (내 뻑이 상대 차례 연출까지 끝난 뒤에 뜨지 않게)
  // 판 정리 (점수를 확인한 뒤): 바닥·먹은 패·손패를 더미로 차례로 모은다 (더미에서 가까운 패부터) → 끝나면 레디
  cleanup(t: Ctx) {
    const ms = sweepTable(t.scene, pilePos, { stagger: 22, dur: 300, onStart: (i) => i % 5 === 0 && sfx('deal', { volume: 0.45 }) });
    sweepUntil = performance.now() + ms + 200;
    return ms;
  },

  // 컷인 이펙트: 누구의 컷인이든 뜨는 순간의 충격(cutinImpact)이 있고, 내가 부른 반가운 컷인은 별 · 색종이가 더 터진다 (스톱은 결과 창이 승리 이펙트를 낸다)
  // 총통 · 5광 = 잭팟, 폭탄 · 판쓸이 · 3고부터 = 큰 승리, 고 · 흔들기 · 자뻑 = 승리
  cutinFx: (ev, t: Ctx) => {
    cutinImpact(ev, t);
    if (t.mySeat === null || ev.seat !== t.mySeat) return null;
    switch (ev.t) {
      case 'chongtong':
      case 'capture':
        return 'jackpot';
      case 'bomb':
      case 'sseul':
        return 'big';
      case 'go':
        return (Number(ev.count) || 0) >= 3 ? 'big' : 'win';
      case 'shake':
        return 'win';
      case 'ppeok_eat':
        return ev.own ? 'win' : null;
      default:
        return null;
    }
  },

  cutinDelay(ev) {
    // 총통: 패를 다 나눠 주고 그 4장을 펼친 뒤에 (이어 보는 판이면 평소처럼 연출이 끝난 뒤)
    if (ev.t === 'chongtong') return dealFresh ? Math.max(0, dealStartAt + DEAL_MS + CHONG_CUTIN_AT - performance.now()) : null;
    // 패의 움직임과 함께 보여야 하는 것만 때를 맞춘다 (updatePlan 이 정한다: 컷인끼리 · 컷인과 패의 움직임이 서로 가리지 않게).
    // 고·스톱·박 등은 카드 연출이 끝난 뒤 차례로 (그 뒤에 결과 창)
    const at = cutinAt.get(ev.id);
    return at === undefined ? null : Math.max(0, planBuiltAt + at - performance.now());
  },

  // 판 끝에는 '스톱!' 뒤로 박이 사람마다 이어진다 (고스톱: 스톱 · 멍박 · 진 사람 둘)
  cutinMax: 4,

  // 흔들기 · 폭탄은 그 석 장을, 5광은 광 다섯 장을 컷인에 같이 보여 준다
  cutinArt(ev, t: Ctx) {
    const ids = ev.t === 'shake' || ev.t === 'bomb' ? (ev.cards as string[] | undefined) : ev.t === 'capture' && typeof ev.seat === 'number' ? t.pub?.players[ev.seat]?.captured.gwang : null;
    return ids?.length ? `<p class="cards">${ids.map((id, i) => `<img src="${cardUrl(id)}" alt="" style="--i:${i - (ids.length - 1) / 2}"/>`).join('')}</p>` : '';
  },

  // 이긴 판의 결과 창: 꽃잎이 흩날린다
  onResult(_t: Ctx, won: boolean) {
    if (won) fxPetals(46, 2600, true);
  },

  cutin(ev, t: Ctx) {
    switch (ev.t) {
      case 'go':
        return `${ev.count ?? ''}고!`;
      case 'stop':
        return '스톱!';
      case 'pibak':
      case 'gwangbak':
      case 'meongbak':
      case 'gobak': {
        const same = (t.pub?.events ?? []).filter((e) => BAKS[e.t] && e.seat === ev.seat);
        if (same.length && same[0].id !== ev.id) return null;
        const names = (same.length ? same : [ev]).map((e) => (e.t === 'gobak' && o.players === 3 ? '독박' : BAKS[e.t]));
        return `${names.join(' · ')}!`;
      }
      case 'chongtong':
        return '총통!';
      case 'bomb':
        return '폭탄!';
      case 'shake':
        return '흔들기!';
      // 바닥을 다 비웠다 (상대 피 1장을 받는다. 상대에게 피가 없으면 컷인만)
      case 'sseul':
        return '판쓸이!';
      case 'ppeok': {
        // 세 번째 뻑은 삼뻑 승리. 보너스가 붙은 뻑(첫 차례의 첫뻑 ×2 · 이어진 둘째 차례의 연뻑 ×3)만 배수를 알리고, 그 밖의 뻑은 그냥 '뻑!'
        const n = Number(ev.count) || 0;
        if (n >= 3) return '삼뻑!';
        // (bonus 칸이 없는 예전 사건은 그때 규칙대로 횟수 기준)
        const bonus = typeof ev.bonus === 'number' ? ev.bonus : n === 2 ? 3 : n === 1 ? 2 : 0;
        if (ev.opening) return '완전 첫뻑! ×3';
        if (bonus === 3) return '연뻑 ×3';
        if (bonus === 2) return '첫뻑 ×2';
        return '뻑!';
      }
      // 자기가 낸 뻑을 자기가 먹었다 (상대 피 2장)
      case 'ppeok_eat':
        return ev.own ? '자뻑!' : null;
      case 'nagari':
        return '나가리';
      default: {
        // 5광: 광이 5장이 된 그 순간만 (자리마다 한 번)
        if (ev.t !== 'capture' || typeof ev.seat !== 'number' || !t.pub) return null;
        const n = t.pub.players[ev.seat]?.captured.gwang.length ?? 0;
        const key = `${t.room.id}:${(t.pub as unknown as { round?: number }).round ?? 0}:${ev.seat}`;
        if (n === 5 && !fiveGwang.has(key)) {
          fiveGwang.add(key);
          return '5광!';
        }
        return null;
      }
    }
  },
});

/** 화투 게임 페이지를 연다 */
export const startHwatu = (o: HwatuGame) => void bootGame(makeUi(o));
