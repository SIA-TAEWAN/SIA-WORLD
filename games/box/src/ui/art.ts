// 판 그림: 바닥 · 벽(테마) · 정령 둥지(목적지) · 나무 상자 · 정령(플레이어).
// 바닥 · 벽 · 상자는 테마마다 그림 시트(sprites.ts), 둥지는 모든 테마가 기본 시트 것. 못 불러오면 여기 코드 그림.
// 둥지와 '목적지 위 상자'(열린 뚜껑 + 고개 내민 정령 + 빛)는 모든 테마에서 같아서 작은 화면에서도 한눈에 구별된다.
import * as SPR from '../../../pang/src/game/spirits.js';
import { santaHat } from '../../../../shared/season.js';
import { FLOOR, WALL, type Board } from '../rules.ts';
import { mix, rr, type Theme } from './themes.ts';
import { tile } from './sprites.ts';

type Ctx = CanvasRenderingContext2D;
const PI2 = Math.PI * 2;

/** 시아팡팡 정령 아홉 (그림 순서) */
export const KINDS = ['fire', 'water', 'wind', 'bolt', 'leaf', 'earth', 'light', 'dark', 'heart'] as const;
export type Kind = typeof KINDS[number];
/** 판 번호로 돌아가며 정하는 플레이어 정령 (그림 역할만) */
export const playerKind = (stage: number): Kind => KINDS[((Math.max(1, stage) - 1) % KINDS.length + KINDS.length) % KINDS.length];
/** 목적지 i 번째 상자에서 고개를 내미는 정령 (플레이어와 다른 정령부터) */
export const boxKind = (stage: number, i: number): Kind => KINDS[(Math.max(1, stage) + i * 4) % KINDS.length];

/** 바닥 · 벽 · 둥지 바탕을 한 번 그린다 (판 · 칸 크기 · 테마가 바뀔 때만) */
export function paintStatic(x: Ctx, b: Board, S: number, th: Theme) {
  const { w, h } = b;
  // 바닥 판 (바닥 칸 아래 밤하늘)
  for (let r = 0; r < h; r++) for (let c = 0; c < w; c++) {
    const i = r * w + c;
    if (b.cell[i] !== FLOOR) continue;
    x.fillStyle = th.board; x.fillRect(c * S - 0.5, r * S - 0.5, S + 1, S + 1);
  }
  for (let r = 0; r < h; r++) for (let c = 0; c < w; c++) {
    const i = r * w + c;
    if (b.cell[i] !== FLOOR) continue;
    if (th.art && tile(x, (r + c) % 2 ? 'floor' : 'floorAlt', c * S + 0.5, r * S + 0.5, S - 1, S - 1, th.id)) continue;
    x.fillStyle = (r + c) % 2 ? th.floor : th.floorAlt;
    rr(x, c * S + 1.5, r * S + 1.5, S - 3, S - 3, S * 0.16); x.fill();
    if (th.grid) { x.strokeStyle = th.grid; x.lineWidth = 1; x.stroke(); }
  }
  for (const g of b.goals) nestBase(x, (g % w + 0.5) * S, (Math.floor(g / w) + 0.5) * S, S);
  for (let r = 0; r < h; r++) for (let c = 0; c < w; c++) {
    const i = r * w + c;
    if (b.cell[i] !== WALL) continue;
    const below = r + 1 < h && b.cell[i + w] === WALL;
    // 그림 벽: 아래도 벽이면 윗면만, 아니면 앞면(벽돌)이 보이는 칸
    if (th.art && tile(x, below ? 'wallTop' : 'wall', c * S, r * S, S, S + (below ? 1 : 0), th.id)) continue;
    th.wall(x, c * S, r * S, S, r, c, below);
  }
}

/** 정령 둥지 (목적지): 나뭇가지를 엮은 동그란 둥지 */
export function nestBase(x: Ctx, cx: number, cy: number, S: number) {
  const R = S * 0.36;
  x.save();
  x.translate(cx, cy + S * 0.04);
  if (tile(x, 'nest', -S * 0.44, -S * 0.44, S * 0.88, S * 0.88)) { x.restore(); return; }
  x.fillStyle = 'rgba(0,0,0,.25)'; x.beginPath(); x.ellipse(0, R * 0.25, R * 1.02, R * 0.62, 0, 0, PI2); x.fill();
  x.fillStyle = '#7A4E26'; x.beginPath(); x.ellipse(0, 0, R, R * 0.62, 0, 0, PI2); x.fill();
  x.fillStyle = '#3E2410'; x.beginPath(); x.ellipse(0, -R * 0.04, R * 0.66, R * 0.36, 0, 0, PI2); x.fill();
  // 가지
  x.strokeStyle = '#C89A5A'; x.lineWidth = Math.max(1, S * 0.035); x.lineCap = 'round';
  for (let i = 0; i < 9; i++) {
    const a = (i / 9) * PI2 + 0.3, a2 = a + 0.9;
    x.beginPath(); x.ellipse(0, 0, R * 0.86, R * 0.52, 0, a, a2); x.stroke();
  }
  x.strokeStyle = '#2A1A10'; x.lineWidth = Math.max(1, S * 0.03);
  x.beginPath(); x.ellipse(0, 0, R, R * 0.62, 0, 0, PI2); x.stroke();
  x.restore();
}

/** 둥지 빛 (빈 목적지 · 매 프레임, 깜빡이며 빛난다) */
export function nestGlow(x: Ctx, cx: number, cy: number, S: number, T: number, phase: number) {
  const p = 0.5 + 0.5 * Math.sin(T * 3 + phase);
  x.save();
  x.globalCompositeOperation = 'lighter';
  const R = S * (0.3 + p * 0.06);
  const g = x.createRadialGradient(cx, cy, 0, cx, cy, R);
  g.addColorStop(0, `rgba(255,236,150,${0.55 + p * 0.3})`); g.addColorStop(0.5, `rgba(255,211,77,${0.25 + p * 0.15})`); g.addColorStop(1, 'rgba(255,211,77,0)');
  x.fillStyle = g; x.beginPath(); x.arc(cx, cy, R, 0, PI2); x.fill();
  // 떠오르는 작은 빛 알갱이
  for (let i = 0; i < 3; i++) {
    const t = (T * 0.5 + i / 3 + phase) % 1;
    x.fillStyle = `rgba(255,245,200,${(1 - t) * 0.8})`;
    x.beginPath(); x.arc(cx + Math.sin(i * 2.1 + T + phase) * S * 0.15, cy - t * S * 0.4, Math.max(0.8, S * 0.03), 0, PI2); x.fill();
  }
  x.restore();
}

/**
 * 상자 하나 (가운데 cx, cy · 칸 S). open: 0 = 닫힘, 1 = 목적지 위 (뚜껑이 열리고 정령이 고개를 내민다).
 * warn: 0~1 막힘 알림 붉은 깜빡임
 */
export function drawBox(x: Ctx, th: Theme, cx: number, cy: number, S: number, open: number, kind: string, T: number, warn = 0, xmasHat = false) {
  const L = th.box, s = S;
  const bw = s * 0.78, bh = s * 0.6, bx = -bw / 2, by = -s * 0.24;
  const lidH = s * 0.2, lw0 = s * 0.86;
  x.save();
  x.translate(cx, cy);
  // 목적지 위 빛
  if (open > 0) {
    x.save(); x.globalCompositeOperation = 'lighter';
    const p = 0.5 + 0.5 * Math.sin(T * 4);
    const g = x.createRadialGradient(0, 0, 0, 0, 0, s * 0.62);
    g.addColorStop(0, `rgba(255,236,150,${(0.45 + p * 0.2) * open})`); g.addColorStop(1, 'rgba(255,211,77,0)');
    x.fillStyle = g; x.beginPath(); x.arc(0, 0, s * 0.62, 0, PI2); x.fill();
    x.restore();
  }
  // 그림자
  x.fillStyle = 'rgba(0,0,0,.28)'; x.beginPath(); x.ellipse(0, by + bh + s * 0.02, bw * 0.55, s * 0.07, 0, 0, PI2); x.fill();
  if (th.art && boxArt(x, th, s, open, kind, T, xmasHat)) { boxWarn(x, s, warn, bx, by, bw, bh, lidH); x.restore(); return; }
  // 뚜껑: 닫히면 몸통 위, 열리면 위로 들려 뒤로 젖혀진다 (정령보다 뒤에 그린다)
  x.save();
  x.translate(0, by - open * s * 0.17);
  x.rotate(-open * 0.12);
  const lwk = lw0 * (1 - open * 0.08);
  boxLid(x, L, -lwk / 2, -lidH, lwk, lidH * (1 - open * 0.15), s);
  x.restore();
  // 열린 상자 안쪽 + 고개 내민 정령
  if (open > 0.05) {
    x.fillStyle = mix(L.bottom, '#000000', 0.55);
    rr(x, bx + s * 0.03, by - s * 0.05, bw - s * 0.06, s * 0.12, s * 0.05); x.fill();
    x.save();
    x.beginPath(); x.rect(-s, -s, 2 * s, by + s * 0.03 + s); x.clip();
    const peek = by + s * 0.14 - open * s * 0.3 + Math.sin(T * 3) * s * 0.02;
    x.translate(0, peek); const k = (s * 0.6) / 50; x.scale(k, k);
    SPR.draw(x, kind, T, null, [Math.sin(T * 0.9) * 2, -1]);
    if (xmasHat) { x.translate(0, -2); santaHat(x); }
    x.restore();
  }
  // 몸통
  boxBody(x, L, bx, by, bw, bh, s);
  if (open > 0.05) {
    // 목적지 위 상자: 금빛 테두리 + 반짝 별
    x.save(); x.globalAlpha = open;
    rr(x, bx, by, bw, bh, s * 0.07); x.lineWidth = Math.max(1.5, s * 0.05); x.strokeStyle = '#FFD34D'; x.stroke();
    const tw = 0.5 + 0.5 * Math.sin(T * 5);
    x.fillStyle = `rgba(255,250,210,${0.6 + tw * 0.4})`;
    star(x, bw * 0.42, by + bh * 0.1, s * (0.06 + tw * 0.04));
    x.restore();
  }
  boxWarn(x, s, warn, bx, by, bw, bh, lidH);
  x.restore();
}

/** 막힘 알림: 붉게 깜빡임 */
function boxWarn(x: Ctx, s: number, warn: number, bx: number, by: number, bw: number, bh: number, lidH: number) {
  if (warn <= 0) return;
  x.fillStyle = `rgba(232,106,90,${warn * 0.55})`;
  rr(x, bx - s * 0.04, by - lidH - s * 0.04, bw + s * 0.08, bh + lidH + s * 0.08, s * 0.12); x.fill();
  x.lineWidth = Math.max(2, s * 0.06); x.strokeStyle = `rgba(232,60,50,${warn})`; x.stroke();
}

/**
 * 그림 상자 (테마 시트 · 가운데가 원점). 닫힌 상자에서 열린 상자로 겹쳐 바뀌고, 열리면 뚜껑이 뒤로 들리고 정령이 고개를 내민다.
 * 그림이 없으면 false (코드 그림으로).
 */
function boxArt(x: Ctx, th: Theme, s: number, open: number, kind: string, T: number, xmasHat: boolean): boolean {
  const pic = th.pic ?? {}, id = th.id;
  // 그림 칸 (상자는 칸 아래에 붙어 있다 — 테마마다 크기가 달라도 바닥 자리는 같게)
  const z = s * 0.93 * (pic.z ?? 1), X = -z / 2, Y = s * 0.41 - z;
  if (open <= 0.05) return tile(x, 'box', X, Y, z, z, id);
  if (pic.lid !== false) {
    // 뚜껑: 뒤로 들려 젖혀진다 (정령 · 몸통보다 뒤)
    x.save();
    x.globalAlpha = Math.min(1, open * 1.4);
    x.translate(-s * 0.05, Y + s * 0.06 - open * s * 0.1); x.rotate(-0.22 * open);
    const ok = tile(x, 'lid', -z * 0.42, -z * 0.42, z * 0.84, z * 0.84, id);
    x.restore();
    if (!ok) return false;
  }
  if (open < 1) { x.save(); x.globalAlpha = 1 - open; const ok = tile(x, 'box', X, Y, z, z, id); x.restore(); if (!ok) return false; }
  x.save(); x.globalAlpha = open; tile(x, 'boxOpen', X, Y, z, z, id); x.restore();
  // 고개 내민 정령 (앞쪽 테두리 위로만 보인다)
  const rim = Y + z * (pic.rim ?? 0.3);
  x.save();
  x.beginPath(); x.rect(-s, -s * 1.5, 2 * s, rim + s * 1.5); x.clip();
  x.translate(0, rim + s * 0.2 - open * s * 0.3 + Math.sin(T * 3) * s * 0.02);
  const k = (s * 0.6) / 50; x.scale(k, k);
  SPR.draw(x, kind, T, null, [Math.sin(T * 0.9) * 2, -1]);
  if (xmasHat) { x.translate(0, -2); santaHat(x); }
  x.restore();
  // 목적지 위 상자: 금빛 테두리 + 반짝 별
  x.save(); x.globalAlpha = open;
  rr(x, X + z * 0.07, rim, z * 0.86, Y + z - rim - z * 0.02, s * 0.05); x.lineWidth = Math.max(1.5, s * 0.045); x.strokeStyle = '#FFD34D'; x.stroke();
  const tw = 0.5 + 0.5 * Math.sin(T * 5);
  x.fillStyle = `rgba(255,250,210,${0.6 + tw * 0.4})`;
  star(x, z * 0.4, rim + s * 0.06, s * (0.06 + tw * 0.04));
  x.restore();
  return true;
}

function star(x: Ctx, X: number, Y: number, z: number) {
  x.beginPath(); x.moveTo(X, Y - z); x.lineTo(X + z * 0.3, Y - z * 0.3); x.lineTo(X + z, Y); x.lineTo(X + z * 0.3, Y + z * 0.3); x.lineTo(X, Y + z); x.lineTo(X - z * 0.3, Y + z * 0.3); x.lineTo(X - z, Y); x.lineTo(X - z * 0.3, Y - z * 0.3); x.closePath(); x.fill();
}

function boxBody(x: Ctx, L: Theme['box'], X: number, Y: number, w: number, h: number, s: number) {
  const g = x.createLinearGradient(0, Y, 0, Y + h);
  g.addColorStop(0, L.top); g.addColorStop(1, L.bottom);
  const lwid = Math.max(1, s * 0.045);
  switch (L.kind) {
    case 'jelly': {
      rr(x, X, Y, w, h, s * 0.16); x.fillStyle = g; x.globalAlpha = 0.92; x.fill(); x.globalAlpha = 1;
      x.lineWidth = lwid; x.strokeStyle = L.line; x.stroke();
      x.fillStyle = 'rgba(255,255,255,.55)'; x.beginPath(); x.ellipse(X + w * 0.3, Y + h * 0.28, w * 0.18, h * 0.1, -0.3, 0, PI2); x.fill();
      x.fillStyle = 'rgba(255,255,255,.8)'; x.beginPath(); x.arc(X + w * 0.78, Y + h * 0.74, s * 0.035, 0, PI2); x.fill();
      break;
    }
    case 'neon': {
      rr(x, X, Y, w, h, s * 0.08); x.fillStyle = 'rgba(255,123,224,.14)'; x.fill();
      x.save(); x.shadowColor = L.line; x.shadowBlur = s * 0.25; x.lineWidth = Math.max(1.5, s * 0.06); x.strokeStyle = L.line; x.stroke(); x.restore();
      x.lineWidth = Math.max(1, s * 0.02); x.strokeStyle = '#FFFFFF'; x.stroke();
      x.save(); x.shadowColor = L.line; x.shadowBlur = s * 0.15; x.strokeStyle = L.line; x.lineWidth = Math.max(1, s * 0.035);
      x.beginPath(); x.moveTo(X + w * 0.2, Y + h * 0.2); x.lineTo(X + w * 0.8, Y + h * 0.8); x.moveTo(X + w * 0.8, Y + h * 0.2); x.lineTo(X + w * 0.2, Y + h * 0.8); x.stroke(); x.restore();
      break;
    }
    default: {
      rr(x, X, Y, w, h, s * 0.07); x.fillStyle = g; x.fill();
      x.save(); rr(x, X, Y, w, h, s * 0.07); x.clip();
      if (L.kind === 'wood') {
        // 널빤지 + X 버팀목
        x.strokeStyle = 'rgba(74,42,18,.45)'; x.lineWidth = Math.max(1, s * 0.025);
        for (const f of [0.34, 0.67]) { x.beginPath(); x.moveTo(X, Y + h * f); x.lineTo(X + w, Y + h * f); x.stroke(); }
        x.strokeStyle = L.trim; x.lineWidth = Math.max(1.5, s * 0.07);
        x.beginPath(); x.moveTo(X + w * 0.1, Y + h * 0.1); x.lineTo(X + w * 0.9, Y + h * 0.9); x.stroke();
        x.fillStyle = 'rgba(255,255,255,.18)'; x.fillRect(X, Y, w, h * 0.12);
      } else if (L.kind === 'gem') {
        x.fillStyle = L.trim; x.fillRect(X, Y + h * 0.42, w, h * 0.12);
        x.fillStyle = 'rgba(255,255,255,.15)'; x.fillRect(X, Y, w, h * 0.2);
        // 가운데 보석
        const cx = X + w / 2, cy = Y + h * 0.48, z = s * 0.1;
        x.fillStyle = '#FF6B9A'; x.beginPath(); x.moveTo(cx, cy - z); x.lineTo(cx + z, cy); x.lineTo(cx, cy + z); x.lineTo(cx - z, cy); x.closePath(); x.fill();
        x.strokeStyle = '#7A1F48'; x.lineWidth = Math.max(1, s * 0.02); x.stroke();
        x.fillStyle = 'rgba(255,255,255,.8)'; x.beginPath(); x.arc(cx - z * 0.3, cy - z * 0.3, z * 0.22, 0, PI2); x.fill();
      } else if (L.kind === 'toy') {
        x.fillStyle = L.trim;
        for (let i = -1; i < 4; i++) { x.beginPath(); x.moveTo(X + i * w * 0.3, Y + h); x.lineTo(X + i * w * 0.3 + w * 0.12, Y + h); x.lineTo(X + i * w * 0.3 + w * 0.42, Y); x.lineTo(X + i * w * 0.3 + w * 0.3, Y); x.closePath(); x.fill(); }
        x.fillStyle = 'rgba(255,255,255,.2)'; x.fillRect(X, Y, w, h * 0.14);
      } else if (L.kind === 'gift') {
        x.fillStyle = L.trim; x.fillRect(X + w * 0.42, Y, w * 0.16, h);
        x.fillStyle = 'rgba(255,255,255,.7)';
        for (const [a, b] of [[0.18, 0.3], [0.75, 0.62], [0.25, 0.78], [0.8, 0.25]]) { x.beginPath(); x.arc(X + w * a, Y + h * b, s * 0.025, 0, PI2); x.fill(); }
      }
      x.restore();
      rr(x, X, Y, w, h, s * 0.07); x.lineWidth = lwid; x.strokeStyle = L.line; x.stroke();
    }
  }
}

function boxLid(x: Ctx, L: Theme['box'], X: number, Y: number, w: number, h: number, s: number) {
  const lwid = Math.max(1, s * 0.045);
  if (L.kind === 'neon') {
    rr(x, X, Y, w, h, s * 0.06); x.fillStyle = 'rgba(255,123,224,.18)'; x.fill();
    x.save(); x.shadowColor = L.line; x.shadowBlur = s * 0.2; x.lineWidth = Math.max(1.5, s * 0.05); x.strokeStyle = L.line; x.stroke(); x.restore();
    x.lineWidth = Math.max(1, s * 0.02); x.strokeStyle = '#FFFFFF'; x.stroke();
    return;
  }
  const g = x.createLinearGradient(0, Y, 0, Y + h);
  g.addColorStop(0, mix(L.top, '#ffffff', 0.25)); g.addColorStop(1, L.top);
  rr(x, X, Y, w, h, L.kind === 'jelly' ? s * 0.1 : s * 0.05); x.fillStyle = g; x.fill();
  x.lineWidth = lwid; x.strokeStyle = L.line; x.stroke();
  if (L.kind === 'wood') {
    x.fillStyle = L.trim; x.fillRect(X + w * 0.12, Y + h * 0.3, w * 0.1, h * 0.4); x.fillRect(X + w * 0.78, Y + h * 0.3, w * 0.1, h * 0.4);
  } else if (L.kind === 'gem') {
    x.fillStyle = L.trim; x.fillRect(X, Y + h * 0.7, w, h * 0.3);
  } else if (L.kind === 'gift') {
    x.fillStyle = L.trim; x.fillRect(X + w * 0.42, Y, w * 0.16, h);
    // 리본 매듭
    x.beginPath(); x.ellipse(X + w * 0.38, Y - h * 0.15, w * 0.12, h * 0.4, -0.5, 0, PI2); x.fill();
    x.beginPath(); x.ellipse(X + w * 0.62, Y - h * 0.15, w * 0.12, h * 0.4, 0.5, 0, PI2); x.fill();
  } else if (L.kind === 'toy') {
    x.fillStyle = L.trim; x.beginPath(); x.arc(X + w / 2, Y + h / 2, h * 0.28, 0, PI2); x.fill();
  }
}

/**
 * 플레이어 정령 (가운데 cx, cy). dir: 보는 방향 [줄, 칸], push: 0~1 힘주는 정도, walk: 0~1 걷는 중 (통통 튐), squash: 부딪힘
 */
export function drawPlayer(x: Ctx, kind: string, cx: number, cy: number, S: number, T: number, dir: readonly [number, number], push: number, walk: number, bump: number, hat = false) {
  const [dr, dc] = dir;
  x.save();
  // 그림자
  x.fillStyle = 'rgba(0,0,0,.3)'; x.beginPath(); x.ellipse(cx, cy + S * 0.3, S * 0.26, S * 0.07, 0, 0, PI2); x.fill();
  const hopY = -Math.abs(Math.sin(walk * Math.PI)) * S * 0.08;
  const lean = push * S * 0.08 + bump * S * 0.06;
  x.translate(cx + dc * lean, cy + dr * lean + hopY + Math.sin(T * 2.4) * S * 0.015);
  // 힘줄 때 미는 쪽으로 납작 (가로 · 세로)
  const sq = 1 - push * 0.12 - bump * 0.1;
  const sx = dc ? sq : 1 + (1 - sq) * 0.6, sy = dr ? sq : 1 + (1 - sq) * 0.6;
  const k = (S * 0.84) / 50;
  x.scale(k * sx, k * sy);
  SPR.draw(x, kind, T, null, [dc * 4, dr * 3]);
  if (hat) santaHat(x);
  x.restore();
  // 힘주는 땀방울
  if (push > 0.3) {
    const side = dc !== 0 ? -dc : 1;
    x.fillStyle = 'rgba(160,215,255,.95)';
    for (let i = 0; i < 2; i++) {
      const t = (T * 2.2 + i * 0.5) % 1;
      const X = cx + side * S * (0.28 + t * 0.12) - dc * S * 0.05, Y = cy - S * (0.32 - t * 0.12) + dr * S * 0.05;
      x.globalAlpha = (1 - t) * push;
      x.beginPath(); x.moveTo(X, Y - S * 0.05); x.quadraticCurveTo(X + S * 0.035, Y, X, Y + S * 0.025); x.quadraticCurveTo(X - S * 0.035, Y, X, Y - S * 0.05); x.fill();
    }
    x.globalAlpha = 1;
  }
}
