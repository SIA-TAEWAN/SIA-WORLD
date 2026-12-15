import Phaser from 'phaser';
import { BUILDING, BUILDINGS, isGift, isMonument, type BuildingType } from '../data/buildings';
import { COLOR, MATGO, RACE, ROULETTE, TABLE } from '../theme';
import { ART_SET, BUBBLE_RES, ripeKey, texKey } from './art-files';
// 그림 파일 목록 · 이름은 Phaser 없이 쓸 수 있게 art-files.ts 에 있다 (main.ts 가 로그인 · 마을 읽기를 기다리는 동안 미리 받는다)
export { ART_FILES, ART_SET, BUBBLE_RES, artFileUrl, ripeKey, texKey } from './art-files';

/**
 * 그림 파일 (SpriteCook, public/art/<이름>.png): 장면이 먼저 불러오고, 못 불러온 이름만 아래 코드 그림으로 채운다.
 * 원본 시트와 만드는 법은 games/village/art/build.py · spritecook-assets.json.
 */

/**
 * 대신 쓰는 그림 (코드로 그린다. DESIGN.md: 굵은 갈색 외곽선 · 밝은 단색 · 흐린 그림자 없음. 색은 shared/theme.js 의 값만).
 * 정식 그림 목록은 games/village/ASSETS.md — 9단계에서 SpriteCook 그림으로 바꾼다 (같은 이름의 텍스처를 그림 파일로 먼저 채우면 된다).
 */

/** 한 칸의 크기 (장면 좌표) */
export const CELL = 96;
/** 건물 그림이 칸 위로 솟는 높이 (가로 한 칸마다) */
export const RISE = 40;
/** 먼 숲 무늬 한 장의 칸 수 */
export const FOREST_CELLS = 8;
/** 텍스처는 2배로 그린다 (확대해도 선명하게) */
const S = 2;

type G = Phaser.GameObjects.Graphics;
const LINE = 3;

/** 좌우를 뒤집어 그리는지: 돌담이 아닌 장식의 dir 1 (돌담의 dir 은 그림이 따로 있다) */
export const flipOf = (type: BuildingType, dir = 0) => type !== 'stonewall' && dir > 0;
/** 놓인 건물의 그림 이름: 세로 돌담(dir 1 · 2)은 makeTextures 가 만든 b-stonewall-L / -R */
export const viewKey = (type: BuildingType, look: number, dir = 0) => (type === 'stonewall' && dir ? `b-stonewall-${dir === 1 ? 'L' : 'R'}` : texKey(type, look));
/** 건물 그림의 크기 (장면 좌표) */
export const texSize = (w: number, h: number) => ({ w: w * CELL, h: h * CELL + RISE * w });

/** 땅 밖 자연물: 그림 이름 · 칸 너비에 대한 크기 · 고르는 비율 (나무가 대부분, 사이사이 덤불 · 바위 · 들꽃) */
const NATURE: readonly { key: string; size: number; weight: number }[] = [
  { key: 'b-tree-1', size: 0.95, weight: 4 },
  { key: 'n-pine', size: 1.0, weight: 4 },
  { key: 'n-tree', size: 1.02, weight: 3 },
  { key: 'n-bamboo', size: 0.88, weight: 2 },
  { key: 'n-bush', size: 0.72, weight: 2 },
  { key: 'n-rocks', size: 0.62, weight: 1 },
  { key: 'n-flowers', size: 0.6, weight: 1 },
];
const NATURE_SUM = NATURE.reduce((a, n) => a + n.weight, 0);
/** 좌표 해시로 자연물 하나를 고른다 (늘 같은 자리에 같은 것). 그림 파일이 없는 것은 b-tree-1 로, 그것도 없으면 null */
export function pickNature(h: number, files: Set<string>): { key: string; size: number } | null {
  let r = (h >>> 7) % NATURE_SUM;
  for (const n of NATURE) {
    if ((r -= n.weight) < 0) return files.has(n.key) ? n : files.has('b-tree-1') ? NATURE[0] : null;
  }
  return null;
}
/** 밤에 빛나는 것: 종류 → 모습 몇부터 (등불 · 사당의 돌 등 · 잔치 마당의 초롱 · 정자의 등 · 기와집의 등) */
export const GLOWS: Partial<Record<BuildingType, number>> = { lantern: 1, shrine: 1, feast: 1, pavilion: 2, jisin: 2, house: 3, hall: 3, mon_twelve_tower: 1, prize_lantern: 1, prize_beacon: 1, fest_lantern: 1 };

function box(g: G, x: number, y: number, w: number, h: number, r: number, fill: number, line = LINE) {
  g.fillStyle(fill, 1).fillRoundedRect(x, y, w, h, r);
  if (line > 0) g.lineStyle(line, COLOR.outline, 1).strokeRoundedRect(x, y, w, h, r);
}
function poly(g: G, pts: number[], fill: number, line = LINE) {
  const p: Phaser.Math.Vector2[] = [];
  for (let i = 0; i < pts.length; i += 2) p.push(new Phaser.Math.Vector2(pts[i], pts[i + 1]));
  g.fillStyle(fill, 1).fillPoints(p, true);
  g.lineStyle(line, COLOR.outline, 1).strokePoints(p, true, true);
}
function dot(g: G, x: number, y: number, r: number, fill: number, line = LINE) {
  g.fillStyle(fill, 1).fillCircle(x, y, r);
  if (line > 0) g.lineStyle(line, COLOR.outline, 1).strokeCircle(x, y, r);
}
function seg(g: G, x1: number, y1: number, x2: number, y2: number, w = 4, color = COLOR.outline) {
  g.lineStyle(w, color, 1).lineBetween(x1, y1, x2, y2);
}

/** 지붕: 초가(노랑, 둥글게) · 널(주황) · 기와(잿빛, 처마 끝이 들림) */
function roof(g: G, cx: number, top: number, w: number, h: number, look: number) {
  const l = cx - w / 2;
  const r = cx + w / 2;
  if (look === 1) {
    box(g, l, top, w, h, Math.min(h * 0.9, w / 2), COLOR.primary);
    g.lineStyle(2, COLOR.primaryDeep, 1).lineBetween(l + w * 0.25, top + h * 0.45, l + w * 0.3, top + h - 5).lineBetween(l + w * 0.7, top + h * 0.45, l + w * 0.75, top + h - 5);
  } else if (look === 2) {
    poly(g, [l - 4, top + h, l + w * 0.2, top, r - w * 0.2, top, r + 4, top + h], RACE.trackDark);
    g.lineStyle(2, COLOR.outline, 1).lineBetween(l + 6, top + h * 0.55, r - 6, top + h * 0.55);
  } else {
    poly(g, [l - 8, top + h - 6, l - 2, top + h * 0.55, l + w * 0.22, top, r - w * 0.22, top, r + 2, top + h * 0.55, r + 8, top + h - 6, r, top + h, l, top + h], ROULETTE.winter);
    box(g, l + w * 0.2, top - 5, w * 0.6, 9, 4, COLOR.primary, 2);
  }
}

/** 1×1 그림의 바닥 선 (칸의 아래쪽에서 조금 위) */
const BASE = RISE + CELL - 10;

function drawPaddy(g: G, look: number) {
  const top = RISE;
  box(g, 5, top + 5, CELL - 10, CELL - 12, 12, look === 1 ? COLOR.inkSoft : COLOR.emptyLine);
  box(g, 12, top + 12, CELL - 24, CELL - 26, 8, TABLE.blackjack, 2);
  const n = look === 1 ? 3 : 4;
  const tuft = look === 3 ? COLOR.primary : COLOR.win;
  for (let r = 0; r < 3; r++) {
    for (let c = 0; c < n; c++) {
      const x = 12 + ((CELL - 24) / (n + 1)) * (c + 1);
      const y = top + 26 + r * 19;
      g.lineStyle(3, COLOR.outline, 1).lineBetween(x, y + 6, x, y - 5).lineBetween(x, y + 6, x - 5, y - 2).lineBetween(x, y + 6, x + 5, y - 2);
      g.lineStyle(1.5, tuft, 1).lineBetween(x, y + 5, x, y - 4).lineBetween(x, y + 5, x - 4, y - 2).lineBetween(x, y + 5, x + 4, y - 2);
      if (look === 3) dot(g, x, y - 6, 2.5, COLOR.primaryLight, 1.5);
    }
  }
}

function drawHouse(g: G, look: number) {
  const w = look === 1 ? 56 : 64;
  box(g, 48 - w / 2, BASE - 44, w, 44, 6, COLOR.panel);
  box(g, 40, BASE - 28, 16, 28, 4, COLOR.inkSoft, 2);
  if (look >= 2) box(g, 48 + w / 2 - 20, BASE - 34, 12, 12, 3, TABLE.blackjack, 2);
  roof(g, 48, BASE - 44 - (look === 1 ? 34 : 38), w + 20, look === 1 ? 40 : 42, look);
  if (look === 3) dot(g, 48 - w / 2 - 2, BASE - 30, 5, COLOR.pink, 2);
}

function drawLumber(g: G, look: number) {
  // 지붕 달린 작업대 (2단계부터)
  if (look >= 2) {
    seg(g, 10, BASE - 2, 10, BASE - 62);
    seg(g, 86, BASE - 2, 86, BASE - 62);
    roof(g, 48, BASE - 94, 90, 34, look);
  }
  // 그루터기와 도끼
  box(g, 8, BASE - 20, 26, 20, 6, COLOR.inkSoft);
  dot(g, 21, BASE - 20, 10, COLOR.panel, 2);
  seg(g, 24, BASE - 24, 36, BASE - 48);
  poly(g, [32, BASE - 54, 46, BASE - 52, 42, BASE - 40, 32, BASE - 44], ROULETTE.winter, 2);
  // 통나무 더미
  const logs = look === 1 ? [[56, BASE - 10], [74, BASE - 10], [65, BASE - 26]] : [[52, BASE - 10], [68, BASE - 10], [84, BASE - 10], [60, BASE - 26], [76, BASE - 26], [68, BASE - 42]];
  for (const [x, y] of logs) {
    dot(g, x, y, 9, COLOR.inkSoft);
    dot(g, x, y, 4, COLOR.panel, 1.5);
  }
}

function drawStorage(g: G, look: number) {
  box(g, 12, BASE - 50, 72, 50, 6, look === 1 ? COLOR.panel : COLOR.panelStrong);
  box(g, 30, BASE - 36, 36, 36, 4, COLOR.inkSoft, 2);
  g.lineStyle(3, COLOR.outline, 1).lineBetween(30, BASE - 36, 66, BASE).lineBetween(66, BASE - 36, 30, BASE).lineBetween(48, BASE - 36, 48, BASE);
  roof(g, 48, BASE - 50 - 36, 92, 42, look);
  if (look === 3) dot(g, 48, BASE - 62, 7, COLOR.primary, 2);
}

/** 장터: 줄무늬 차양 아래 좌판 */
function drawMarket(g: G, look: number) {
  seg(g, 14, BASE, 14, BASE - 66);
  seg(g, 82, BASE, 82, BASE - 66);
  box(g, 10, BASE - 30, 76, 30, 5, COLOR.inkSoft);
  // 좌판 위의 물건
  dot(g, 28, BASE - 34, 8, COLOR.primary, 2);
  dot(g, 48, BASE - 34, 8, COLOR.lose, 2);
  dot(g, 68, BASE - 34, 8, COLOR.win, 2);
  // 차양
  const top = BASE - 96;
  for (let i = 0; i < 4; i++) box(g, 6 + i * 21, top, 21, 30, 4, i % 2 ? COLOR.white : look === 3 ? COLOR.primary : COLOR.pink, 2);
  box(g, 6, top - 6, 84, 10, 4, look === 1 ? COLOR.inkSoft : ROULETTE.winter, 2);
  if (look >= 2) dot(g, 48, top - 12, 7, COLOR.primary, 2);
}

/** 채석장: 돌무더기와 곡괭이 */
function drawQuarry(g: G, look: number) {
  poly(g, [6, BASE, 16, BASE - 40, 40, BASE - 62, 70, BASE - 50, 90, BASE - 20, 90, BASE], ROULETTE.winter);
  g.lineStyle(2, COLOR.outline, 1).lineBetween(40, BASE - 62, 44, BASE - 30).lineBetween(44, BASE - 30, 70, BASE - 50).lineBetween(44, BASE - 30, 30, BASE);
  dot(g, 22, BASE - 8, 9, COLOR.lineSoft, 2);
  dot(g, 70, BASE - 8, 8, COLOR.lineSoft, 2);
  // 곡괭이
  seg(g, 58, BASE - 4, 76, BASE - 64, 5);
  seg(g, 58, BASE - 4, 76, BASE - 64, 2, COLOR.inkSoft);
  poly(g, [62, BASE - 70, 76, BASE - 72, 90, BASE - 60, 76, BASE - 62], COLOR.lineSoft, 2);
  if (look >= 2) {
    // 수레
    box(g, 4, BASE - 26, 30, 16, 3, COLOR.inkSoft, 2);
    dot(g, 12, BASE - 6, 6, COLOR.panel, 2);
    dot(g, 26, BASE - 6, 6, COLOR.panel, 2);
  }
  if (look === 3) dot(g, 40, BASE - 46, 6, COLOR.primary, 2);
}

/** 방앗간: 작은 집과 물레방아 */
function drawMill(g: G, look: number) {
  box(g, 26, BASE - 44, 58, 44, 6, COLOR.panel);
  box(g, 58, BASE - 26, 14, 26, 4, COLOR.inkSoft, 2);
  roof(g, 55, BASE - 44 - 34, 74, 40, look);
  // 물레방아
  dot(g, 24, BASE - 24, 22, look === 1 ? COLOR.emptyLine : COLOR.inkSoft);
  dot(g, 24, BASE - 24, 13, TABLE.blackjack, 2);
  for (let i = 0; i < 4; i++) {
    const a = (Math.PI / 4) * i;
    seg(g, 24 - Math.cos(a) * 21, BASE - 24 - Math.sin(a) * 21, 24 + Math.cos(a) * 21, BASE - 24 + Math.sin(a) * 21, 2.5);
  }
  dot(g, 24, BASE - 24, 4, COLOR.primary, 2);
}

/** 장독대: 낮은 단 위의 항아리들 */
function drawJar(g: G, look: number) {
  box(g, 6, BASE - 12, 84, 12, 5, COLOR.lineSoft);
  const jar = (x: number, s: number) => {
    const h = 34 * s;
    box(g, x - 13 * s, BASE - 12 - h, 26 * s, h, 11 * s, COLOR.inkSoft);
    box(g, x - 9 * s, BASE - 12 - h - 5, 18 * s, 8, 4, COLOR.outline, 0);
    box(g, x - 9 * s, BASE - 12 - h - 5, 18 * s, 8, 4, COLOR.emptyLine, 2);
  };
  if (look >= 2) {
    jar(22, 0.8);
    jar(74, 0.8);
  }
  jar(look === 1 ? 32 : 48, look === 1 ? 1 : 1.25);
  if (look === 1) jar(66, 0.85);
  if (look === 3) roof(g, 48, BASE - 96, 92, 26, 3);
}

function drawHall(g: G, look: number) {
  const W = CELL * 2;
  const base = RISE * 2 + CELL * 2 - 10;
  // 돌 기단
  box(g, 10, base - 18, W - 20, 18, 6, COLOR.lineSoft);
  // 벽과 기둥
  box(g, 26, base - 92, W - 52, 76, 6, COLOR.panel);
  for (const x of [26, 70, W - 82, W - 38]) box(g, x, base - 92, 12, 76, 3, COLOR.cardRed, 2);
  box(g, 82, base - 64, 28, 48, 4, COLOR.inkSoft, 2);
  g.lineStyle(2, COLOR.outline, 1).lineBetween(96, base - 64, 96, base - 16);
  box(g, 44, base - 74, 22, 20, 3, TABLE.blackjack, 2);
  box(g, W - 66, base - 74, 22, 20, 3, TABLE.blackjack, 2);
  // 지붕 (2단계부터 2층)
  roof(g, W / 2, base - 92 - 52, W - 8, 60, 3);
  if (look >= 2) {
    box(g, 58, base - 92 - 52 - 28, W - 116, 32, 4, COLOR.panel);
    roof(g, W / 2, base - 92 - 52 - 28 - 40, W - 72, 46, 3);
  }
  if (look === 3) {
    // 깃발과 금빛 장식
    seg(g, W / 2, base - 212, W / 2, base - 250);
    poly(g, [W / 2, base - 250, W / 2 + 26, base - 242, W / 2, base - 232], COLOR.pink, 2);
    dot(g, 30, base - 150, 6, COLOR.primary, 2);
    dot(g, W - 30, base - 150, 6, COLOR.primary, 2);
  }
  // 현판
  box(g, W / 2 - 22, base - 88, 44, 14, 3, COLOR.primary, 2);
}

/** 특별 건물 (2×2): 정자 · 잔치 마당 · 십이지 사당 */
function drawPavilion(g: G, look: number) {
  const W = CELL * 2;
  const base = RISE * 2 + CELL * 2 - 10;
  box(g, 20, base - 16, W - 40, 16, 6, COLOR.lineSoft);
  for (const x of [34, 76, W - 88, W - 46]) box(g, x, base - 96, 12, 82, 3, COLOR.cardRed, 2);
  box(g, 30, base - 46, W - 60, 10, 3, COLOR.inkSoft, 2);
  roof(g, W / 2, base - 96 - 60, W - 20, 66, 3);
  dot(g, W / 2, base - 96 - 66, look === 3 ? 12 : 8, COLOR.primary, 2);
  if (look >= 2) for (const x of [28, W - 28]) dot(g, x, base - 78, 7, COLOR.pink, 2);
}
function drawFeast(g: G, look: number) {
  const W = CELL * 2;
  const base = RISE * 2 + CELL * 2 - 10;
  // 멍석
  box(g, 10, base - 76, W - 20, 76, 14, COLOR.primaryLight);
  box(g, 22, base - 64, W - 44, 52, 10, COLOR.panel, 2);
  // 상과 떡
  box(g, 56, base - 54, 80, 30, 6, COLOR.inkSoft);
  for (const x of [72, 96, 120]) dot(g, x, base - 44, 9, COLOR.white, 2);
  dot(g, 96, base - 44, 4, COLOR.pink, 0);
  // 청사초롱 줄
  seg(g, 16, base - 80, 16, base - 150);
  seg(g, W - 16, base - 80, W - 16, base - 150);
  seg(g, 16, base - 146, W - 16, base - 146, 3);
  const n = look === 1 ? 3 : 5;
  for (let i = 0; i < n; i++) box(g, 30 + ((W - 76) / (n - 1)) * i, base - 142, 16, 22, 6, i % 2 ? COLOR.teamA : COLOR.pink, 2);
  if (look === 3) dot(g, W / 2, base - 160, 9, COLOR.primary, 2);
}
function drawShrine(g: G, look: number) {
  const W = CELL * 2;
  const base = RISE * 2 + CELL * 2 - 10;
  box(g, 14, base - 14, W - 28, 14, 5, COLOR.lineSoft);
  box(g, 34, base - 26, W - 68, 14, 5, COLOR.lineSoft);
  box(g, 50, base - 100, W - 100, 76, 6, COLOR.cardRed);
  box(g, 80, base - 76, 32, 52, 4, COLOR.outline, 0);
  box(g, 82, base - 74, 28, 50, 3, COLOR.primaryDeep, 2);
  roof(g, W / 2, base - 100 - 56, W - 44, 62, 3);
  dot(g, W / 2, base - 100 - 64, 9, COLOR.primary, 2);
  // 돌 등
  for (const x of [24, W - 24]) {
    box(g, x - 8, base - 44, 16, 30, 3, ROULETTE.winter, 2);
    box(g, x - 12, base - 60, 24, 18, 4, look >= 2 ? COLOR.primaryLight : COLOR.lineSoft, 2);
  }
  if (look === 3) for (const x of [58, W - 58]) dot(g, x, base - 120, 6, COLOR.primary, 2);
}

/** 열두 지신 문 (2×2): 붉은 기둥 둘 · 문짝 · 기와지붕, 지붕 위로 열두 지신 원판이 반달 모양으로 늘어선다 (모습 1 → 4개 · 2 → 8개 · 3 → 12개와 금빛 현판) */
function drawJisin(g: G, look: number) {
  const W = CELL * 2;
  const base = RISE * 2 + CELL * 2 - 10;
  box(g, 16, base - 16, W - 32, 16, 6, COLOR.lineSoft);
  for (const x of [38, W - 50]) box(g, x, base - 118, 12, 104, 3, COLOR.cardRed, 2);
  box(g, 50, base - 88, W - 100, 74, 4, look === 1 ? COLOR.inkSoft : COLOR.primaryDeep);
  seg(g, W / 2, base - 88, W / 2, base - 14, 3);
  for (const x of [W / 2 - 10, W / 2 + 10]) dot(g, x, base - 50, 4, COLOR.primary, 2);
  roof(g, W / 2, base - 118 - 46, W - 44, 52, look === 1 ? 2 : 3);
  const n = look === 1 ? 4 : look === 2 ? 8 : 12;
  for (let i = 0; i < n; i++) {
    const a = Math.PI * (0.08 + (0.84 * (i + 0.5)) / n);
    dot(g, W / 2 - Math.cos(a) * 74, base - 168 - Math.sin(a) * 48, 8, GIFT_COLORS[i % GIFT_COLORS.length], 2);
  }
  if (look === 3) box(g, W / 2 - 24, base - 112, 48, 16, 3, COLOR.primary, 2);
  else box(g, W / 2 - 20, base - 110, 40, 12, 3, COLOR.panel, 2);
}

// ───────────────────────── 과일 (163) ─────────────────────────

/** 잎 덩어리 */
function leaves(g: G, cx: number, cy: number, r: number, fill = COLOR.win) {
  dot(g, cx, cy, r, fill);
  dot(g, cx - r * 0.35, cy - r * 0.3, r * 0.25, MATGO.matLight, 0);
}
/** 과일 나무 한 그루 (줄기 · 잎 · 열매) */
function fruitTree(g: G, cx: number, fruit: number, n: number, small = false) {
  const r = small ? 18 : 22;
  box(g, cx - 5, BASE - 26, 10, 26, 3, COLOR.inkSoft, 2.5);
  leaves(g, cx, BASE - 26 - r + 4, r);
  const spots = [[-10, -8], [8, -14], [-2, 4], [12, 2], [-14, 6], [2, -20]];
  for (let i = 0; i < n; i++) dot(g, cx + spots[i][0], BASE - 26 - r + 4 + spots[i][1], small ? 4 : 5, fruit, 2);
}
/**
 * 과수원: 모습 1 참외 덩굴 · 2 복숭아나무 · 3 사과나무와 배나무 (PRD-fruit-seori 1장)
 */
function drawOrchard(g: G, look: number) {
  box(g, 6, RISE + 8, CELL - 12, CELL - 16, 12, COLOR.inkSoft, 2.5);
  box(g, 12, RISE + 14, CELL - 24, CELL - 28, 9, MATGO.matLight, 2);
  if (look === 1) {
    for (const [x, y] of [[26, BASE - 26], [60, BASE - 34], [40, BASE - 10], [72, BASE - 12]]) {
      g.lineStyle(3, TABLE.matgo, 1).lineBetween(x - 12, y + 4, x + 12, y - 4);
      dot(g, x - 8, y - 2, 6, COLOR.win, 2);
      g.fillStyle(COLOR.primary, 1).fillEllipse(x + 4, y, 18, 12);
      g.lineStyle(2.5, COLOR.outline, 1).strokeEllipse(x + 4, y, 18, 12);
      g.lineStyle(1.5, COLOR.white, 1).lineBetween(x, y - 4, x, y + 4).lineBetween(x + 6, y - 4, x + 6, y + 4);
    }
  } else if (look === 2) {
    fruitTree(g, 30, COLOR.pink, 4, true);
    fruitTree(g, 66, COLOR.pink, 5);
  } else {
    fruitTree(g, 30, COLOR.cardRed, 5, true);
    fruitTree(g, 66, COLOR.primaryLight, 5);
  }
}
/** 수박밭: 덩굴 (모습이 오를수록 덩굴이 무성하다). 익으면 큰 줄무늬 수박이 열린다 */
function drawMelon(g: G, look: number, ripe: boolean) {
  box(g, 6, RISE + 8, CELL - 12, CELL - 16, 12, COLOR.inkSoft, 2.5);
  box(g, 12, RISE + 14, CELL - 24, CELL - 28, 9, MATGO.matLight, 2);
  const vines = look + 1;
  for (let i = 0; i < vines; i++) {
    const y = RISE + 26 + i * (52 / vines);
    g.lineStyle(3, TABLE.matgo, 1).beginPath().moveTo(16, y).lineTo(34, y - 6).lineTo(52, y + 4).lineTo(78, y - 4).strokePath();
    for (const x of [24, 46, 68]) dot(g, x, y - 2, 5, COLOR.win, 1.5);
  }
  const spots: [number, number][] = look === 1 ? [[36, BASE - 22], [64, BASE - 34]] : look === 2 ? [[30, BASE - 20], [64, BASE - 20], [48, BASE - 44]] : [[28, BASE - 18], [66, BASE - 18], [46, BASE - 40], [72, BASE - 50]];
  for (const [x, y] of spots) {
    const r = ripe ? 13 : 7;
    dot(g, x, y, r, ripe ? TABLE.matgo : COLOR.win, 2.5);
    if (ripe) {
      g.lineStyle(2, COLOR.outline, 0.8);
      g.beginPath().arc(x, y, r * 0.55, Math.PI * 1.15, Math.PI * 1.85).strokePath();
      g.beginPath().arc(x, y, r * 0.9, Math.PI * 1.2, Math.PI * 1.8).strokePath();
    }
  }
}

// ───────────────────────── 장식물 · 길 ─────────────────────────

const DECO: Partial<Record<BuildingType, (g: G) => void>> = {
  tree(g) {
    box(g, 42, BASE - 30, 12, 30, 3, COLOR.inkSoft, 2.5);
    dot(g, 48, BASE - 52, 28, COLOR.win);
    dot(g, 38, BASE - 60, 7, MATGO.matLight, 0);
  },
  haystack(g) {
    poly(g, [14, BASE, 26, BASE - 46, 48, BASE - 64, 70, BASE - 46, 82, BASE], COLOR.primary);
    g.lineStyle(2, COLOR.primaryDeep, 1).lineBetween(34, BASE - 6, 40, BASE - 44).lineBetween(48, BASE - 6, 48, BASE - 52).lineBetween(62, BASE - 6, 56, BASE - 44);
    box(g, 22, BASE - 36, 52, 7, 3, COLOR.inkSoft, 2);
  },
  flower(g) {
    box(g, 8, BASE - 22, 80, 22, 10, COLOR.inkSoft);
    const cols = [COLOR.pink, COLOR.primary, COLOR.white, COLOR.teamA, COLOR.pink];
    cols.forEach((c, i) => {
      const x = 18 + i * 15;
      const y = BASE - 28 - (i % 2) * 8;
      seg(g, x, BASE - 14, x, y, 3, COLOR.win);
      dot(g, x, y, 7, c, 2);
      dot(g, x, y, 2.5, COLOR.primaryDeep, 0);
    });
  },
  scarecrow(g) {
    seg(g, 48, BASE, 48, BASE - 60, 5);
    seg(g, 22, BASE - 40, 74, BASE - 40, 5);
    poly(g, [30, BASE - 48, 66, BASE - 48, 62, BASE - 18, 34, BASE - 18], COLOR.teamA, 2.5);
    dot(g, 48, BASE - 62, 12, COLOR.panel, 2.5);
    poly(g, [30, BASE - 70, 66, BASE - 70, 48, BASE - 90], COLOR.primary, 2.5);
  },
  stonewall(g) {
    const rows = [[8, 30, 54, 76], [18, 42, 66]];
    rows.forEach((xs, r) => xs.forEach((x) => box(g, x - 4, BASE - 20 - r * 18, 24, 20, 7, r ? COLOR.lineSoft : ROULETTE.winter, 2.5)));
  },
  bench(g) {
    for (const x of [16, 76]) box(g, x - 4, BASE - 14, 8, 14, 2, COLOR.inkSoft, 2);
    box(g, 8, BASE - 28, 80, 16, 5, COLOR.emptyLine);
    g.lineStyle(2, COLOR.inkSoft, 1).lineBetween(28, BASE - 26, 28, BASE - 14).lineBetween(48, BASE - 26, 48, BASE - 14).lineBetween(68, BASE - 26, 68, BASE - 14);
  },
  lantern(g) {
    seg(g, 48, BASE, 48, BASE - 62, 5);
    box(g, 36, BASE - 8, 24, 8, 3, COLOR.lineSoft, 2);
    box(g, 34, BASE - 84, 28, 30, 8, COLOR.primaryLight);
    box(g, 30, BASE - 90, 36, 9, 4, COLOR.cardRed, 2);
    box(g, 30, BASE - 58, 36, 7, 3, COLOR.cardRed, 2);
  },
  well(g) {
    seg(g, 22, BASE - 20, 22, BASE - 70);
    seg(g, 74, BASE - 20, 74, BASE - 70);
    roof(g, 48, BASE - 92, 76, 26, 2);
    box(g, 14, BASE - 34, 68, 34, 10, ROULETTE.winter);
    box(g, 22, BASE - 30, 52, 12, 6, TABLE.blackjack, 2);
  },
  jangseung(g) {
    box(g, 34, BASE - 84, 28, 84, 8, COLOR.inkSoft);
    dot(g, 42, BASE - 66, 4, COLOR.white, 2);
    dot(g, 54, BASE - 66, 4, COLOR.white, 2);
    box(g, 40, BASE - 54, 16, 8, 3, COLOR.cardRed, 2);
    box(g, 30, BASE - 96, 36, 14, 5, COLOR.outline, 0);
    box(g, 32, BASE - 94, 32, 10, 4, COLOR.emptyLine, 2);
  },
  sotdae(g) {
    seg(g, 48, BASE, 48, BASE - 84, 5);
    seg(g, 48, BASE, 48, BASE - 84, 2, COLOR.inkSoft);
    box(g, 38, BASE - 8, 20, 8, 3, COLOR.lineSoft, 2);
    // 새
    poly(g, [30, BASE - 92, 56, BASE - 100, 66, BASE - 90, 52, BASE - 84], COLOR.panel, 2.5);
    poly(g, [66, BASE - 90, 76, BASE - 88, 66, BASE - 84], COLOR.primary, 2);
  },
  pond(g) {
    box(g, 6, BASE - 44, 84, 44, 22, ROULETTE.winter);
    box(g, 14, BASE - 38, 68, 32, 16, TABLE.blackjack, 2);
    dot(g, 34, BASE - 20, 9, COLOR.win, 2);
    dot(g, 60, BASE - 26, 7, COLOR.win, 2);
    dot(g, 60, BASE - 28, 4, COLOR.pink, 1.5);
  },
  stonetower(g) {
    [[48, 26], [48, 21], [48, 16], [48, 11], [48, 7]].forEach(([x, r], i) => {
      const y = BASE - 12 - i * 19;
      box(g, x - r, y - 8, r * 2, 20, 9, i % 2 ? COLOR.lineSoft : ROULETTE.winter, 2.5);
    });
  },
  // 163: 감나무 · 원두막 · 소품
  persimmon(g) {
    box(g, 42, BASE - 34, 12, 34, 3, COLOR.inkSoft, 2.5);
    leaves(g, 48, BASE - 58, 28, TABLE.matgo);
    for (const [x, y] of [[34, BASE - 64], [58, BASE - 70], [46, BASE - 48], [64, BASE - 52], [30, BASE - 46]]) dot(g, x, y, 5, COLOR.accent, 2);
    // 곶감 줄
    seg(g, 14, BASE - 40, 30, BASE - 40, 2);
    for (const y of [BASE - 34, BASE - 26, BASE - 18]) dot(g, 20, y, 4, COLOR.primaryDeep, 1.5);
  },
  hut(g) {
    for (const x of [16, 78]) box(g, x - 4, BASE - 44, 8, 44, 2, COLOR.inkSoft, 2.5);
    box(g, 8, BASE - 48, 80, 10, 3, COLOR.emptyLine);
    seg(g, 30, BASE, 40, BASE - 38, 3);
    seg(g, 38, BASE, 48, BASE - 38, 3);
    for (const y of [BASE - 10, BASE - 22]) seg(g, 32, y, 44, y, 2);
    poly(g, [4, BASE - 66, 48, BASE - 96, 92, BASE - 66, 84, BASE - 58, 12, BASE - 58], COLOR.primary);
    g.lineStyle(2, COLOR.primaryDeep, 1).lineBetween(26, BASE - 64, 48, BASE - 88).lineBetween(70, BASE - 64, 48, BASE - 88);
    dot(g, 66, BASE - 54, 7, TABLE.matgo, 2);
  },
  straw(g) {
    poly(g, [30, BASE, 36, BASE - 44, 60, BASE - 44, 66, BASE], COLOR.primary);
    box(g, 30, BASE - 26, 36, 6, 2, COLOR.inkSoft, 2);
    g.lineStyle(2, COLOR.primaryDeep, 1).lineBetween(42, BASE - 4, 44, BASE - 40).lineBetween(54, BASE - 4, 52, BASE - 40);
  },
  jangdok(g) {
    g.fillStyle(COLOR.inkSoft, 1).fillEllipse(48, BASE - 22, 44, 40);
    g.lineStyle(LINE, COLOR.outline, 1).strokeEllipse(48, BASE - 22, 44, 40);
    box(g, 34, BASE - 46, 28, 8, 4, COLOR.emptyLine, 2.5);
    g.lineStyle(2, COLOR.lineSoft, 1).lineBetween(36, BASE - 30, 42, BASE - 34);
  },
  firewood(g) {
    for (const [x, y] of [[30, BASE - 10], [50, BASE - 10], [70, BASE - 10], [40, BASE - 26], [60, BASE - 26], [50, BASE - 42]]) {
      dot(g, x, y, 9, COLOR.inkSoft, 2.5);
      dot(g, x, y, 4, COLOR.panel, 1.5);
    }
  },
  laundry(g) {
    for (const x of [14, 82]) seg(g, x, BASE, x, BASE - 66, 4);
    g.lineStyle(2, COLOR.outline, 1).lineBetween(14, BASE - 60, 82, BASE - 60);
    box(g, 22, BASE - 60, 18, 24, 3, COLOR.white, 2);
    box(g, 44, BASE - 60, 16, 30, 3, COLOR.teamA, 2);
    box(g, 64, BASE - 60, 12, 20, 3, COLOR.pink, 2);
  },
  coop(g) {
    box(g, 16, BASE - 46, 64, 46, 5, COLOR.emptyLine);
    poly(g, [10, BASE - 44, 48, BASE - 70, 86, BASE - 44], COLOR.cardRed);
    g.lineStyle(1.5, COLOR.inkSoft, 1);
    for (let x = 24; x < 80; x += 8) g.lineBetween(x, BASE - 40, x, BASE - 4);
    dot(g, 48, BASE - 18, 8, COLOR.white, 2);
    poly(g, [44, BASE - 30, 48, BASE - 34, 52, BASE - 30], COLOR.cardRed, 1.5);
  },
  fruitbasket(g) {
    for (const [x, y, c] of [[36, BASE - 30, COLOR.cardRed], [50, BASE - 34, COLOR.pink], [62, BASE - 28, COLOR.primary], [44, BASE - 24, COLOR.accent]] as const) dot(g, x, y, 8, c, 2);
    poly(g, [22, BASE - 24, 74, BASE - 24, 66, BASE, 30, BASE], COLOR.primaryDeep);
    g.lineStyle(1.5, COLOR.inkSoft, 1).lineBetween(28, BASE - 14, 68, BASE - 14);
  },
  tangerine(g) {
    for (const [x, y] of [[34, BASE - 36], [48, BASE - 40], [62, BASE - 36], [41, BASE - 32], [55, BASE - 32]]) dot(g, x, y, 8, COLOR.accent, 2);
    dot(g, 48, BASE - 47, 3, COLOR.win, 1);
    box(g, 20, BASE - 30, 56, 30, 4, COLOR.emptyLine);
    box(g, 32, BASE - 22, 32, 12, 3, COLOR.white, 2);
    dot(g, 48, BASE - 16, 3, COLOR.accent, 0);
  },
  // 호수 (2×2): 물가 풀 · 맑은 물 · 연잎 · 갈대 · 나무 발판
  lake(g) {
    const W = CELL * 2;
    const top = RISE * 2;
    box(g, 6, top + 8, W - 12, CELL * 2 - 18, 60, COLOR.win);
    box(g, 16, top + 18, W - 32, CELL * 2 - 40, 52, ROULETTE.winter, 2.5);
    box(g, 26, top + 28, W - 52, CELL * 2 - 62, 44, TABLE.blackjack, 0);
    g.lineStyle(2, COLOR.white, 0.7).lineBetween(54, top + 70, 84, top + 70).lineBetween(110, top + 120, 140, top + 120).lineBetween(70, top + 140, 92, top + 140);
    for (const [x, y] of [[60, top + 104], [132, top + 74]]) {
      dot(g, x, y, 11, COLOR.win, 2);
      dot(g, x + 4, y - 3, 3, COLOR.pink, 0);
    }
    for (const x of [22, 30, 38]) {
      seg(g, x, top + 160, x + 2, top + 118, 3, COLOR.inkSoft);
      box(g, x - 2, top + 116, 6, 16, 3, COLOR.primaryDeep, 1.5);
    }
    // 발판과 찌
    box(g, W - 70, top + 140, 52, 16, 4, COLOR.emptyLine);
    for (const x of [W - 62, W - 30]) seg(g, x, top + 156, x, top + 170, 5);
    dot(g, W - 96, top + 112, 5, COLOR.cardRed, 2);
  },
  // 낚시꾼 허수아비: 삿갓 · 낚싯대 · 매달린 물고기
  prize_angler(g) {
    seg(g, 44, BASE, 44, BASE - 58, 5);
    seg(g, 22, BASE - 40, 66, BASE - 40, 5);
    poly(g, [28, BASE - 48, 60, BASE - 48, 56, BASE - 18, 32, BASE - 18], COLOR.teamA, 2.5);
    dot(g, 44, BASE - 60, 11, COLOR.panel, 2.5);
    poly(g, [20, BASE - 66, 68, BASE - 66, 44, BASE - 84], COLOR.primaryLight, 2.5);
    seg(g, 64, BASE - 40, 88, BASE - 92, 3, COLOR.inkSoft);
    g.lineStyle(1.5, COLOR.outline, 1).lineBetween(88, BASE - 92, 88, BASE - 52);
    poly(g, [80, BASE - 50, 96, BASE - 50, 92, BASE - 36, 84, BASE - 36], ROULETTE.winter, 2);
  },
  // 용궁 석등: 푸른 돌 등과 안의 불빛 · 비늘 무늬
  prize_lantern(g) {
    box(g, 26, BASE - 14, 44, 14, 5, ROULETTE.winter);
    box(g, 40, BASE - 44, 16, 32, 3, ROULETTE.winter, 2.5);
    box(g, 28, BASE - 74, 40, 32, 6, TABLE.blackjack);
    box(g, 38, BASE - 66, 20, 18, 4, COLOR.primary, 2);
    poly(g, [18, BASE - 74, 78, BASE - 74, 48, BASE - 96], ROULETTE.winter, 2.5);
    dot(g, 48, BASE - 100, 5, COLOR.primary, 2);
    for (const x of [32, 44, 56]) dot(g, x + 4, BASE - 30 + (x % 8), 3, COLOR.white, 1);
  },
  road(g) {
    box(g, 3, RISE + 3, CELL - 6, CELL - 6, 12, COLOR.lineSoft, 0);
    for (const [x, y, r] of [[22, 22, 9], [58, 18, 7], [78, 44, 8], [36, 52, 10], [66, 72, 9], [20, 76, 7]]) dot(g, x, RISE + y, r, COLOR.emptyLine, 0);
  },
};

/** 주민 선물: 받침 위의 선물 꾸러미 (주민마다 리본 색이 다르다) */
const GIFT_COLORS = [ROULETTE.winter, COLOR.inkSoft, RACE.track, COLOR.pink, COLOR.win, TABLE.poker, RACE.trackDark, COLOR.white, COLOR.primaryDeep, COLOR.cardRed, COLOR.emptyLine, ROULETTE.summer, COLOR.teamA];
function drawGift(g: G, i: number) {
  box(g, 14, BASE - 12, 68, 12, 5, COLOR.lineSoft);
  box(g, 24, BASE - 56, 48, 44, 8, COLOR.primaryLight);
  box(g, 43, BASE - 56, 10, 44, 0, GIFT_COLORS[i % GIFT_COLORS.length], 2);
  box(g, 24, BASE - 40, 48, 10, 0, GIFT_COLORS[i % GIFT_COLORS.length], 2);
  dot(g, 40, BASE - 62, 9, GIFT_COLORS[i % GIFT_COLORS.length], 2.5);
  dot(g, 56, BASE - 62, 9, GIFT_COLORS[i % GIFT_COLORS.length], 2.5);
  dot(g, 48, BASE - 58, 5, COLOR.primary, 2);
}

/** 기념물: 돌 받침 위의 상징 (게임마다 모양이 다르다) */
const plinth = (g: G, gold = false) => box(g, 12, BASE - 14, 72, 14, 5, gold ? COLOR.primary : ROULETTE.winter);
const MON: Partial<Record<BuildingType, (g: G) => void>> = {
  mon_tank1(g) { plinth(g); box(g, 26, BASE - 34, 44, 20, 6, COLOR.inkSoft); poly(g, [40, BASE - 44, 76, BASE - 62, 82, BASE - 52, 48, BASE - 30], COLOR.lineSoft); dot(g, 34, BASE - 16, 9, COLOR.inkSoft, 2.5); dot(g, 62, BASE - 16, 9, COLOR.inkSoft, 2.5); },
  mon_tank10(g) { plinth(g, true); box(g, 26, BASE - 34, 44, 20, 6, COLOR.primaryDeep); poly(g, [40, BASE - 44, 76, BASE - 62, 82, BASE - 52, 48, BASE - 30], COLOR.primary); dot(g, 34, BASE - 16, 9, COLOR.primary, 2.5); dot(g, 62, BASE - 16, 9, COLOR.primary, 2.5); dot(g, 80, BASE - 66, 6, COLOR.white, 2); },
  mon_volley1(g) { plinth(g); seg(g, 20, BASE - 14, 20, BASE - 70, 5); seg(g, 76, BASE - 14, 76, BASE - 70, 5); box(g, 20, BASE - 68, 56, 24, 2, COLOR.white, 2.5); g.lineStyle(1.5, COLOR.lineSoft, 1); for (let x = 30; x < 76; x += 10) g.lineBetween(x, BASE - 66, x, BASE - 46); g.lineBetween(22, BASE - 56, 74, BASE - 56); dot(g, 48, BASE - 26, 10, COLOR.primaryLight, 2.5); },
  mon_volley10(g) { plinth(g, true); seg(g, 30, BASE - 14, 30, BASE - 84, 5); poly(g, [32, BASE - 84, 78, BASE - 72, 32, BASE - 52], COLOR.cardRed); dot(g, 46, BASE - 70, 6, COLOR.primary, 2); dot(g, 30, BASE - 86, 5, COLOR.primary, 2); },
  mon_race1(g) { plinth(g); seg(g, 30, BASE - 14, 30, BASE - 84, 5); box(g, 32, BASE - 84, 44, 30, 2, COLOR.white, 2.5); g.fillStyle(COLOR.outline, 1); for (let i = 0; i < 4; i++) for (let j = 0; j < 3; j++) if ((i + j) % 2 === 0) g.fillRect(32 + i * 11, BASE - 84 + j * 10, 11, 10); },
  mon_race2(g) { plinth(g); box(g, 14, BASE - 70, 10, 58, 3, RACE.trackDark); box(g, 72, BASE - 70, 10, 58, 3, RACE.trackDark); box(g, 10, BASE - 86, 76, 20, 8, COLOR.cardRed); box(g, 24, BASE - 81, 48, 10, 3, COLOR.white, 2); },
  mon_surv_field(g) { plinth(g); statue(g, COLOR.lineSoft); poly(g, [36, BASE - 74, 40, BASE - 90, 46, BASE - 76], COLOR.primary, 2); poly(g, [50, BASE - 76, 56, BASE - 90, 60, BASE - 74], COLOR.primary, 2); },
  mon_surv_bamboo(g) { plinth(g); statue(g, COLOR.white); poly(g, [32, BASE - 70, 34, BASE - 92, 46, BASE - 78], COLOR.white, 2.5); poly(g, [50, BASE - 78, 62, BASE - 92, 64, BASE - 70], COLOR.white, 2.5); for (const x of [18, 78]) dot(g, x, BASE - 30, 8, COLOR.pink, 2); },
  mon_surv_palace(g) { plinth(g); g.lineStyle(13, COLOR.outline, 1).beginPath().arc(48, BASE - 44, 22, Math.PI * 0.2, Math.PI * 1.9).strokePath(); g.lineStyle(8, COLOR.win, 1).beginPath().arc(48, BASE - 44, 22, Math.PI * 0.2, Math.PI * 1.9).strokePath(); dot(g, 68, BASE - 56, 11, COLOR.win, 2.5); dot(g, 71, BASE - 59, 2.5, COLOR.outline, 0); dot(g, 48, BASE - 44, 7, COLOR.primary, 2); },
  mon_surv_underworld(g) { plinth(g, true); statue(g, COLOR.cardRed); box(g, 28, BASE - 92, 40, 12, 3, COLOR.outline, 0); box(g, 36, BASE - 100, 24, 10, 3, COLOR.outline, 0); seg(g, 22, BASE - 86, 22, BASE - 74, 3); seg(g, 74, BASE - 86, 74, BASE - 74, 3); },
  mon_def3(g) { for (const x of [26, 66]) seg(g, x, BASE, x - 2, BASE - 56, 6); seg(g, 26, BASE - 20, 66, BASE - 36, 3); seg(g, 66, BASE - 20, 26, BASE - 36, 3); box(g, 16, BASE - 68, 64, 14, 3, COLOR.emptyLine); roof(g, 48, BASE - 96, 70, 26, 2); },
  mon_def6(g) { box(g, 8, BASE - 50, 80, 50, 4, ROULETTE.winter); box(g, 34, BASE - 34, 28, 34, 12, COLOR.inkSoft); g.fillStyle(ROULETTE.winter, 1).fillRect(34, BASE - 3, 28, 3); roof(g, 48, BASE - 78, 92, 28, 3); },
  mon_def9(g) { box(g, 10, BASE - 16, 76, 16, 4, ROULETTE.winter); for (const x of [20, 46, 70]) box(g, x, BASE - 52, 7, 36, 2, COLOR.cardRed, 2.5); roof(g, 48, BASE - 76, 88, 26, 3); box(g, 30, BASE - 96, 36, 14, 3, COLOR.panel); roof(g, 48, BASE - 112, 54, 18, 3); },
  mon_def12(g) { box(g, 14, BASE - 12, 68, 12, 4, COLOR.primary); [0, 1, 2, 3].forEach((i) => { const w = 60 - i * 12; box(g, 48 - w / 2 + 5, BASE - 30 - i * 24, w - 10, 20, 3, COLOR.panel, 2.5); roof(g, 48, BASE - 40 - i * 24, w + 6, 12, 3); }); dot(g, 48, BASE - 116, 6, COLOR.primary, 2); },
  mon_matgo(g) { for (const x of [18, 72]) box(g, x, BASE - 16, 7, 16, 2, COLOR.inkSoft, 2); box(g, 8, BASE - 30, 80, 16, 5, COLOR.emptyLine); box(g, 20, BASE - 52, 18, 26, 3, COLOR.cardRed, 2.5); dot(g, 29, BASE - 40, 5, COLOR.white, 0); box(g, 42, BASE - 56, 18, 26, 3, COLOR.outline, 2.5); dot(g, 51, BASE - 46, 6, COLOR.primary, 0); box(g, 62, BASE - 50, 18, 26, 3, COLOR.cardRed, 2.5); dot(g, 71, BASE - 36, 4, COLOR.pink, 0); },
  mon_casino(g) { box(g, 8, BASE - 22, 80, 22, 10, ROULETTE.winter); box(g, 16, BASE - 18, 64, 10, 5, COLOR.teamA, 2); box(g, 42, BASE - 54, 12, 36, 4, COLOR.lineSoft); box(g, 28, BASE - 62, 40, 10, 5, ROULETTE.winter); dot(g, 48, BASE - 72, 9, COLOR.primary, 2.5); for (const [x, y] of [[26, BASE - 44], [70, BASE - 44], [20, BASE - 30], [76, BASE - 30]]) dot(g, x, y, 3.5, COLOR.teamA, 1.5); },
  // 시아돌격대: 북 · 금빛 깃발과 창 · 이정표 돌
  mon_charge30(g) { plinth(g); seg(g, 30, BASE - 14, 24, BASE - 30, 4); seg(g, 66, BASE - 14, 72, BASE - 30, 4); box(g, 22, BASE - 66, 52, 44, 12, COLOR.cardRed); box(g, 22, BASE - 72, 52, 16, 8, COLOR.panel); for (const x of [32, 48, 64]) dot(g, x, BASE - 30, 3, COLOR.primary, 1.5); seg(g, 58, BASE - 76, 82, BASE - 94, 4); dot(g, 58, BASE - 76, 5, COLOR.primary, 2); },
  mon_charge100(g) { plinth(g, true); seg(g, 22, BASE - 14, 40, BASE - 70, 4); seg(g, 74, BASE - 14, 56, BASE - 70, 4); seg(g, 48, BASE - 14, 48, BASE - 96, 5); poly(g, [50, BASE - 96, 86, BASE - 88, 74, BASE - 76, 86, BASE - 62, 50, BASE - 56], COLOR.primary); dot(g, 62, BASE - 76, 7, COLOR.cardRed, 2); dot(g, 48, BASE - 98, 5, COLOR.primaryLight, 2); },
  mon_charge_road(g) { plinth(g); box(g, 34, BASE - 80, 28, 68, 10, COLOR.lineSoft); box(g, 40, BASE - 70, 16, 6, 3, COLOR.outline, 0); box(g, 40, BASE - 58, 16, 6, 3, COLOR.outline, 0); poly(g, [56, BASE - 44, 76, BASE - 44, 86, BASE - 34, 76, BASE - 24, 56, BASE - 24], COLOR.primary, 2.5); dot(g, 22, BASE - 18, 6, COLOR.win, 2); },
  // 시아핑거: 받침 위의 구슬 (튕기는 자국) · 금 구슬 · 요괴 탑
  mon_finger30(g) { plinth(g); for (const [x, y] of [[14, 70], [22, 60], [30, 50]]) dot(g, x, BASE - y, 3, COLOR.white, 1.5); dot(g, 52, BASE - 40, 26, COLOR.teamA); dot(g, 43, BASE - 50, 7, COLOR.white, 0); seg(g, 34, BASE - 22, 70, BASE - 22, 3); },
  mon_finger100(g) { plinth(g, true); dot(g, 48, BASE - 42, 28, COLOR.primary); dot(g, 38, BASE - 54, 8, COLOR.primaryLight, 0); dot(g, 48, BASE - 42, 10, COLOR.cardRed, 2); poly(g, [76, BASE - 86, 80, BASE - 76, 90, BASE - 72, 80, BASE - 68, 76, BASE - 58, 72, BASE - 68, 62, BASE - 72, 72, BASE - 76], COLOR.white, 2); },
  mon_finger_tower(g) { box(g, 12, BASE - 12, 72, 12, 4, ROULETTE.winter); [0, 1, 2, 3].forEach((i) => { const w = 60 - i * 11; box(g, 48 - w / 2, BASE - 32 - i * 20, w, 20, 3, i % 2 ? COLOR.lineSoft : ROULETTE.winter, 2.5); }); box(g, 41, BASE - 30, 14, 18, 6, COLOR.outline, 0); poly(g, [34, BASE - 92, 36, BASE - 108, 44, BASE - 92], COLOR.cardRed, 2); poly(g, [52, BASE - 92, 60, BASE - 108, 62, BASE - 92], COLOR.cardRed, 2); for (const x of [42, 54]) dot(g, x, BASE - 82, 2.5, COLOR.primary, 0); },
  // 시아열두길: 열쇠를 건 돌기둥 · 비석 · 금빛 문 · 구름 위 탑의 등불
  mon_twelve_keys(g) { plinth(g); box(g, 36, BASE - 84, 24, 72, 8, ROULETTE.winter); for (const [x, y] of [[26, 70], [70, 62], [26, 46], [70, 38], [26, 22], [70, 22]]) { seg(g, x < 48 ? 36 : 60, BASE - y - 4, x, BASE - y, 2); dot(g, x, BASE - y + 4, 5, COLOR.primary, 2); } dot(g, 48, BASE - 90, 7, COLOR.primaryLight, 2); },
  mon_twelve_final(g) { plinth(g); box(g, 26, BASE - 92, 44, 80, 14, COLOR.lineSoft); box(g, 34, BASE - 80, 28, 50, 6, COLOR.panel, 2); for (let i = 0; i < 3; i++) seg(g, 40, BASE - 70 + i * 14, 56, BASE - 70 + i * 14, 3); dot(g, 48, BASE - 96, 6, COLOR.cardRed, 2); },
  mon_twelve_hard(g) { plinth(g, true); box(g, 18, BASE - 80, 10, 66, 3, COLOR.primaryDeep); box(g, 68, BASE - 80, 10, 66, 3, COLOR.primaryDeep); box(g, 28, BASE - 66, 40, 52, 4, COLOR.primary); seg(g, 48, BASE - 66, 48, BASE - 14, 3); roof(g, 48, BASE - 104, 80, 26, 3); dot(g, 48, BASE - 40, 6, COLOR.cardRed, 2); poly(g, [82, BASE - 96, 85, BASE - 88, 92, BASE - 85, 85, BASE - 82, 82, BASE - 74, 79, BASE - 82, 72, BASE - 85, 79, BASE - 88], COLOR.white, 2); },
  mon_twelve_tower(g) { box(g, 12, BASE - 12, 72, 12, 4, ROULETTE.winter); [0, 1, 2].forEach((i) => { const w = 44 - i * 8; box(g, 48 - w / 2, BASE - 34 - i * 22, w, 22, 3, i % 2 ? COLOR.panel : COLOR.lineSoft, 2.5); roof(g, 48, BASE - 42 - i * 22, w + 12, 10, 3); }); for (const [x, y, r] of [[18, 30, 9], [28, 26, 11], [74, 36, 9], [84, 32, 7]]) dot(g, x, BASE - y, r, COLOR.white, 2); box(g, 41, BASE - 112, 14, 16, 5, COLOR.primaryLight); box(g, 38, BASE - 116, 20, 6, 3, COLOR.cardRed, 2); },
  // 오늘의 도전: 돌 받침 위의 달력 판 · 장원 깃발
  mon_daily7(g) { plinth(g); seg(g, 30, BASE - 14, 30, BASE - 30, 4); seg(g, 66, BASE - 14, 66, BASE - 30, 4); box(g, 16, BASE - 88, 64, 60, 6, COLOR.panel); box(g, 16, BASE - 88, 64, 14, 6, COLOR.cardRed, 3); for (let i = 0; i < 7; i++) { const x = 24 + (i % 4) * 13; const y = BASE - 68 + Math.floor(i / 4) * 16; box(g, x, y, 10, 10, 3, i === 6 ? COLOR.primary : COLOR.lineSoft, 1.5); } },
  mon_daily_first(g) { plinth(g, true); seg(g, 34, BASE - 14, 34, BASE - 100, 5); poly(g, [36, BASE - 98, 80, BASE - 92, 74, BASE - 78, 80, BASE - 64, 36, BASE - 60], COLOR.cardRed); dot(g, 56, BASE - 79, 9, COLOR.primary, 2); dot(g, 34, BASE - 102, 5, COLOR.primary, 2); for (const x of [56, 70]) seg(g, x, BASE - 14, x, BASE - 30, 3); dot(g, 63, BASE - 36, 8, COLOR.primaryLight, 2); },
  // 시아레이스 주간 랭킹: 1 · 2 · 3 시상대와 트로피
  mon_race_week(g) { box(g, 36, BASE - 46, 24, 46, 3, COLOR.primary); box(g, 12, BASE - 30, 24, 30, 3, ROULETTE.winter); box(g, 60, BASE - 22, 24, 22, 3, RACE.trackDark); box(g, 41, BASE - 72, 14, 16, 6, COLOR.primary); seg(g, 48, BASE - 56, 48, BASE - 48, 4); box(g, 40, BASE - 52, 16, 6, 3, COLOR.primaryDeep, 2); for (const x of [36, 60]) dot(g, x, BASE - 68, 5, COLOR.primary, 2); dot(g, 24, BASE - 36, 4, COLOR.white, 1.5); dot(g, 72, BASE - 28, 4, COLOR.white, 1.5); },
};

/**
 * 기념물 30종 (2026-12-07, 나중에 나온 게임 15개 × 2). 그림 파일(SpriteCook)이 들어오기 전까지 쓰는 코드 그림 —
 * art-files.ts 의 NO_FILE 에 있는 동안은 이것만 보인다. 그림 파일을 넣으면 NO_FILE 에서 빼고, 이것은 못 불러올 때만 쓴다.
 */
/** 별 (꼭짓점 5개) */
function star(g: G, cx: number, cy: number, r: number, fill: number, line = 2) {
  const pts: number[] = [];
  for (let i = 0; i < 10; i++) {
    const a = -Math.PI / 2 + (i * Math.PI) / 5;
    const rr = i % 2 ? r * 0.45 : r;
    pts.push(cx + Math.cos(a) * rr, cy + Math.sin(a) * rr);
  }
  poly(g, pts, fill, line);
}
/** 기울인 네모 (카드) */
function tilted(g: G, cx: number, cy: number, w: number, h: number, a: number, fill: number, line = 2.5) {
  const c = Math.cos(a);
  const sn = Math.sin(a);
  const pts: number[] = [];
  for (const [x, y] of [[-w / 2, -h / 2], [w / 2, -h / 2], [w / 2, h / 2], [-w / 2, h / 2]]) pts.push(cx + x * c - y * sn, cy + x * sn + y * c);
  poly(g, pts, fill, line);
}
/** 일곱 토막 숫자 (스와이프 타일의 숫자) */
const SEVEN = ['abcdef', 'bc', 'abged', 'abgcd', 'fgbc', 'afgcd', 'afgedc', 'abc', 'abcdefg', 'abcdfg'];
function digits(g: G, cx: number, y: number, n: string, color: number) {
  const w = 7;
  const h = 14;
  const gap = 5;
  const x0 = cx - (n.length * w + (n.length - 1) * gap) / 2;
  [...n].forEach((ch, i) => {
    const x = x0 + i * (w + gap);
    const m = y + h / 2;
    const segs: Record<string, [number, number, number, number]> = {
      a: [x, y, x + w, y], b: [x + w, y, x + w, m], c: [x + w, m, x + w, y + h], d: [x, y + h, x + w, y + h], e: [x, m, x, y + h], f: [x, y, x, m], g: [x, m, x + w, m],
    };
    for (const k of SEVEN[Number(ch)] ?? '') {
      const [x1, y1, x2, y2] = segs[k];
      seg(g, x1, y1, x2, y2, 3, color);
    }
  });
}
/** 작은 비행기 (옆에서 본 모습, 오른쪽을 본다) */
function plane(g: G, cx: number, cy: number, k: number, body: number, wing: number) {
  poly(g, [cx - 30 * k, cy - 14 * k, cx - 22 * k, cy - 14 * k, cx - 14 * k, cy - 4 * k, cx - 30 * k, cy - 2 * k], wing, 2.5);
  box(g, cx - 30 * k, cy - 6 * k, 58 * k, 12 * k, 6 * k, body, 2.5);
  poly(g, [cx - 10 * k, cy, cx + 12 * k, cy, cx - 4 * k, cy + 18 * k, cx - 16 * k, cy + 18 * k], wing, 2.5);
  dot(g, cx + 16 * k, cy - 2 * k, 3.5 * k, COLOR.teamA, 1.5);
}
/** 반원 테두리 (아치 · 바구니 손잡이 · 무지개) */
const arcLine = (g: G, cx: number, cy: number, r: number, w: number, color: number, from = Math.PI, to = 0) => g.lineStyle(w, color, 1).beginPath().arc(cx, cy, r, from, to).strokePath();
const MON_MORE: Partial<Record<BuildingType, (g: G) => void>> = {
  // 시아의탑: 돌로 쌓은 작은 탑 + 꼭대기 횃불 · 금빛 첨탑 + 별
  mon_tower50(g) { plinth(g); [0, 1, 2].forEach((i) => { const w = 48 - i * 10; box(g, 48 - w / 2, BASE - 36 - i * 22, w, 22, 3, i % 2 ? COLOR.lineSoft : ROULETTE.winter, 2.5); }); box(g, 41, BASE - 32, 14, 18, 6, COLOR.outline, 0); seg(g, 48, BASE - 80, 48, BASE - 92, 4, COLOR.inkSoft); poly(g, [40, BASE - 92, 56, BASE - 92, 48, BASE - 112], COLOR.cardRed, 2); poly(g, [44, BASE - 92, 52, BASE - 92, 48, BASE - 104], COLOR.primary, 0); },
  mon_tower100(g) { plinth(g, true); box(g, 30, BASE - 40, 36, 26, 4, COLOR.primaryDeep); poly(g, [34, BASE - 40, 62, BASE - 40, 48, BASE - 100], COLOR.primary); seg(g, 40, BASE - 60, 56, BASE - 60, 3, COLOR.primaryDeep); box(g, 43, BASE - 34, 10, 20, 5, COLOR.outline, 0); star(g, 48, BASE - 108, 10, COLOR.primaryLight); },
  // 시아카드배틀: 카드 세 장 부채꼴 돌판 · 금테 거대 카드 받침대
  mon_card1(g) { box(g, 12, BASE - 24, 72, 24, 8, ROULETTE.winter); tilted(g, 36, BASE - 54, 22, 32, -0.4, COLOR.panel); tilted(g, 60, BASE - 54, 22, 32, 0.4, COLOR.panel); tilted(g, 48, BASE - 58, 22, 32, 0, COLOR.white); dot(g, 48, BASE - 58, 5, COLOR.cardRed, 1.5); dot(g, 34, BASE - 56, 3, COLOR.teamA, 0); dot(g, 62, BASE - 56, 3, COLOR.win, 0); },
  mon_card5(g) { plinth(g, true); box(g, 40, BASE - 30, 16, 18, 3, COLOR.primaryDeep); box(g, 22, BASE - 108, 52, 78, 8, COLOR.primary); box(g, 29, BASE - 101, 38, 64, 5, COLOR.panel, 2); star(g, 48, BASE - 69, 12, COLOR.cardRed); for (const [x, y] of [[34, BASE - 94], [62, BASE - 44]]) dot(g, x, y, 3, COLOR.primaryDeep, 0); },
  // 시아에이스: 받침대 위 작은 비행기 모형 · 날개 편 은빛 전투기 동상
  mon_ace6(g) { plinth(g); seg(g, 48, BASE - 14, 48, BASE - 46, 5); plane(g, 48, BASE - 56, 0.8, COLOR.cardRed, COLOR.panel); },
  mon_ace12(g) { plinth(g, true); box(g, 40, BASE - 36, 16, 22, 3, ROULETTE.winter); poly(g, [48, BASE - 112, 56, BASE - 80, 90, BASE - 58, 56, BASE - 60, 54, BASE - 40, 42, BASE - 40, 40, BASE - 60, 6, BASE - 58, 40, BASE - 80], ROULETTE.winter); seg(g, 48, BASE - 104, 48, BASE - 46, 3, COLOR.white); dot(g, 48, BASE - 88, 4, COLOR.teamA, 1.5); },
  // 시아팡팡: 보석 세 개 쌓은 분수 · 정령이 앉은 무지개 보석 분수
  mon_pang100(g) { box(g, 10, BASE - 28, 76, 28, 12, ROULETTE.winter); box(g, 18, BASE - 24, 60, 10, 5, TABLE.blackjack, 2); const gem = (y: number, c: number) => poly(g, [48, y - 14, 60, y, 48, y + 14, 36, y], c, 2.5); gem(BASE - 44, COLOR.teamA); gem(BASE - 68, COLOR.win); gem(BASE - 92, COLOR.pink); for (const x of [22, 74]) dot(g, x, BASE - 36, 4, TABLE.blackjack, 1.5); },
  mon_pang200(g) { box(g, 6, BASE - 30, 84, 30, 12, COLOR.primary); box(g, 14, BASE - 26, 68, 10, 5, TABLE.blackjack, 2); [COLOR.cardRed, COLOR.primaryDeep, COLOR.win, COLOR.teamA].forEach((c, i) => arcLine(g, 48, BASE - 34, 40 - i * 6, 5, c)); poly(g, [48, BASE - 62, 60, BASE - 48, 48, BASE - 36, 36, BASE - 48], COLOR.pink, 2.5); dot(g, 48, BASE - 76, 12, COLOR.white, 2.5); for (const x of [43, 53]) dot(g, x, BASE - 78, 2, COLOR.outline, 0); poly(g, [38, BASE - 84, 40, BASE - 96, 46, BASE - 86], COLOR.white, 2); poly(g, [50, BASE - 86, 56, BASE - 96, 58, BASE - 84], COLOR.white, 2); },
  // 시아블록: 나무 블록 쌓은 조각 · 금빛 블록 높은 탑
  mon_block10k(g) { plinth(g); const b = (x: number, y: number, c: number) => box(g, x, BASE - 14 - y, 18, 18, 3, c, 2.5); b(20, 18, RACE.trackDark); b(38, 18, RACE.track); b(56, 18, RACE.trackDark); b(29, 36, COLOR.emptyLine); b(47, 36, RACE.track); b(38, 54, RACE.trackDark); },
  mon_block30k(g) { plinth(g, true); const b = (x: number, y: number, c: number) => box(g, x, BASE - 14 - y, 18, 18, 3, c, 2.5); [[30, 18], [48, 18], [39, 36], [30, 54], [48, 54], [39, 72], [39, 90]].forEach(([x, y], i) => b(x, y, i % 2 ? COLOR.primaryDeep : COLOR.primary)); star(g, 48, BASE - 112, 7, COLOR.white); },
  // 시아스와이프: '192' 숫자 타일 석판 · 빛나는 '768' 금 타일 기념비
  mon_swipe192(g) { box(g, 14, BASE - 18, 68, 18, 5, ROULETTE.winter); box(g, 20, BASE - 70, 56, 52, 8, COLOR.lineSoft); box(g, 26, BASE - 64, 44, 40, 6, COLOR.panel, 2); digits(g, 48, BASE - 51, '192', COLOR.cardRed); },
  mon_swipe768(g) { plinth(g, true); for (const [x1, y1, x2, y2] of [[48, BASE - 112, 48, BASE - 120], [14, BASE - 80, 6, BASE - 84], [82, BASE - 80, 90, BASE - 84], [22, BASE - 104, 16, BASE - 110], [74, BASE - 104, 80, BASE - 110]]) seg(g, x1, y1, x2, y2, 3, COLOR.primaryDeep); box(g, 18, BASE - 106, 60, 92, 10, COLOR.primary); box(g, 25, BASE - 99, 46, 46, 6, COLOR.white, 2); digits(g, 48, BASE - 83, '768', COLOR.primaryDeep); for (const x of [34, 48, 62]) dot(g, x, BASE - 34, 4, COLOR.primaryLight, 1.5); },
  // 시아과일: 수박 모양 돌 의자 · 과일 가득 큰 바구니
  mon_fruit_melon(g) { box(g, 18, BASE - 16, 60, 16, 5, ROULETTE.winter); g.fillStyle(COLOR.win, 1).slice(48, BASE - 16, 34, Math.PI, 0, false).fillPath(); g.lineStyle(3, COLOR.outline, 1).slice(48, BASE - 16, 34, Math.PI, 0, false).strokePath(); for (const x of [26, 40, 56, 70]) seg(g, x, BASE - 18, 48 + (x - 48) * 0.7, BASE - 44, 3, MATGO.matDark); box(g, 22, BASE - 22, 52, 6, 3, COLOR.cardRed, 2); },
  mon_fruit5k(g) { for (const [x, y, r, c] of [[30, 52, 11, COLOR.cardRed], [48, 58, 12, COLOR.primary], [66, 52, 11, COLOR.win], [38, 66, 9, COLOR.pink], [58, 68, 10, COLOR.primaryDeep]] as const) dot(g, x, BASE - y, r, c, 2.5); poly(g, [10, BASE - 46, 86, BASE - 46, 76, BASE, 20, BASE], RACE.trackDark); for (const y of [34, 22, 10]) seg(g, 16, BASE - y, 80, BASE - y, 2, COLOR.inkSoft); arcLine(g, 48, BASE - 46, 34, 5, COLOR.outline); arcLine(g, 48, BASE - 46, 34, 3, RACE.trackDark); },
  // 시아상자: 나무 상자 더미와 손수레 · 리본 두른 금빛 보물 상자
  mon_box100(g) { box(g, 8, BASE - 30, 50, 10, 3, RACE.trackDark); seg(g, 58, BASE - 26, 84, BASE - 40, 4, COLOR.inkSoft); dot(g, 22, BASE - 12, 9, COLOR.inkSoft, 2.5); dot(g, 46, BASE - 12, 9, COLOR.inkSoft, 2.5); const crate = (x: number, y: number) => { box(g, x, y, 22, 22, 2, RACE.track, 2.5); seg(g, x + 3, y + 3, x + 19, y + 19, 2); seg(g, x + 19, y + 3, x + 3, y + 19, 2); }; crate(10, BASE - 52); crate(34, BASE - 52); crate(22, BASE - 74); crate(62, BASE - 22); },
  mon_box200(g) { plinth(g, true); box(g, 18, BASE - 56, 60, 42, 4, COLOR.primary); box(g, 16, BASE - 74, 64, 22, 10, COLOR.primaryDeep); box(g, 43, BASE - 74, 10, 60, 0, COLOR.cardRed, 2); box(g, 40, BASE - 52, 16, 12, 3, COLOR.panel, 2); dot(g, 40, BASE - 80, 8, COLOR.cardRed, 2.5); dot(g, 56, BASE - 80, 8, COLOR.cardRed, 2.5); dot(g, 48, BASE - 78, 4, COLOR.primaryLight, 2); for (const [x, y] of [[24, 92], [74, 88]]) star(g, x, BASE - y, 5, COLOR.white, 1.5); },
  // 시아트래픽: 작은 신호등 · 십이지 얼굴 새긴 이정표 기둥
  mon_traffic100(g) { plinth(g); seg(g, 48, BASE - 14, 48, BASE - 42, 6); box(g, 34, BASE - 108, 28, 68, 8, COLOR.inkSoft); for (const [y, c] of [[96, COLOR.cardRed], [76, COLOR.primary], [56, COLOR.win]] as const) dot(g, 48, BASE - y, 8, c, 2); },
  mon_traffic200(g) { plinth(g); box(g, 40, BASE - 110, 16, 96, 4, RACE.trackDark); poly(g, [18, BASE - 100, 46, BASE - 100, 46, BASE - 84, 18, BASE - 84, 10, BASE - 92], COLOR.panel, 2.5); poly(g, [50, BASE - 80, 80, BASE - 80, 88, BASE - 72, 80, BASE - 64, 50, BASE - 64], COLOR.panel, 2.5); poly(g, [16, BASE - 58, 46, BASE - 58, 46, BASE - 42, 16, BASE - 42, 8, BASE - 50], COLOR.panel, 2.5); for (const [x, y, c] of [[30, 92, COLOR.pink], [68, 72, COLOR.primaryDeep], [30, 50, COLOR.win]] as const) { dot(g, x, BASE - y, 5, c, 1.5); dot(g, x - 2, BASE - y - 1, 1, COLOR.outline, 0); dot(g, x + 2, BASE - y - 1, 1, COLOR.outline, 0); } dot(g, 48, BASE - 114, 6, COLOR.primary, 2); },
  // 시아벽바둑: 작은 바둑판과 나무 벽 조각 · 돌 바둑판 정자
  mon_wall1(g) { box(g, 10, BASE - 40, 60, 34, 5, RACE.track); g.lineStyle(1.5, COLOR.outline, 0.7); for (let i = 1; i < 6; i++) { g.lineBetween(10 + i * 10, BASE - 37, 10 + i * 10, BASE - 9); g.lineBetween(13, BASE - 40 + i * 5.7, 67, BASE - 40 + i * 5.7); } box(g, 26, BASE - 30, 30, 6, 2, RACE.trackDark, 2); dot(g, 22, BASE - 18, 4, COLOR.white, 1.5); dot(g, 58, BASE - 30, 4, COLOR.outline, 0); box(g, 72, BASE - 44, 8, 40, 2, RACE.trackDark, 2.5); box(g, 82, BASE - 34, 8, 30, 2, RACE.trackDark, 2.5); },
  mon_wall10(g) { box(g, 8, BASE - 10, 80, 10, 3, ROULETTE.winter); for (const x of [16, 74]) box(g, x, BASE - 72, 7, 62, 2, COLOR.cardRed, 2.5); roof(g, 48, BASE - 104, 92, 32, 3); box(g, 28, BASE - 34, 40, 18, 4, COLOR.lineSoft); g.lineStyle(1.5, COLOR.outline, 0.7); for (let i = 1; i < 4; i++) g.lineBetween(28 + i * 10, BASE - 32, 28 + i * 10, BASE - 18); dot(g, 38, BASE - 26, 3.5, COLOR.white, 1.5); dot(g, 58, BASE - 26, 3.5, COLOR.outline, 0); seg(g, 40, BASE - 16, 40, BASE - 10, 4); seg(g, 56, BASE - 16, 56, BASE - 10, 4); },
  // 시아집사: 고양이 집 + 밥그릇 · 방석 위 졸고 있는 흰 고양이 동상
  mon_nyang7(g) { box(g, 10, BASE - 52, 50, 52, 4, RACE.track); poly(g, [4, BASE - 50, 35, BASE - 84, 66, BASE - 50], COLOR.cardRed); g.fillStyle(COLOR.outline, 1).fillCircle(35, BASE - 18, 13).fillRect(22, BASE - 18, 26, 18); poly(g, [64, BASE - 16, 90, BASE - 16, 86, BASE, 68, BASE], COLOR.teamA, 2.5); for (const x of [72, 78, 84]) dot(g, x, BASE - 19, 3, RACE.trackDark, 1.5); },
  mon_nyang30(g) { box(g, 10, BASE - 22, 76, 22, 10, COLOR.pink); box(g, 18, BASE - 18, 60, 8, 4, COLOR.primaryLight, 0); box(g, 20, BASE - 52, 56, 34, 17, COLOR.white); dot(g, 64, BASE - 54, 14, COLOR.white); poly(g, [54, BASE - 62, 56, BASE - 76, 64, BASE - 66], COLOR.white, 2.5); poly(g, [66, BASE - 66, 74, BASE - 76, 76, BASE - 62], COLOR.white, 2.5); for (const x of [59, 69]) seg(g, x - 3, BASE - 54, x + 3, BASE - 54, 2); arcLine(g, 24, BASE - 34, 12, 5, COLOR.outline, Math.PI * 0.5, Math.PI * 1.5); g.lineStyle(2.5, COLOR.inkSoft, 1); for (const [x, y, k] of [[30, 84, 6], [40, 96, 8]]) { g.lineBetween(x, BASE - y, x + k, BASE - y); g.lineBetween(x + k, BASE - y, x, BASE - y + k); g.lineBetween(x, BASE - y + k, x + k, BASE - y + k); } },
  // 시아산책: 나무 표지판과 오솔길 돌 · 꽃 덩굴 감긴 아치 문
  mon_walk18(g) { for (const [x, y, r] of [[18, 8, 7], [36, 14, 6], [56, 10, 7], [76, 16, 6]]) dot(g, x, BASE - y, r, COLOR.lineSoft, 2); seg(g, 40, BASE - 18, 40, BASE - 92, 6, COLOR.outline); seg(g, 40, BASE - 18, 40, BASE - 92, 3, RACE.trackDark); poly(g, [22, BASE - 92, 66, BASE - 92, 78, BASE - 82, 66, BASE - 72, 22, BASE - 72], RACE.track, 2.5); poly(g, [58, BASE - 66, 18, BASE - 66, 8, BASE - 57, 18, BASE - 48, 58, BASE - 48], RACE.trackDark, 2.5); dot(g, 54, BASE - 26, 5, COLOR.win, 1.5); },
  mon_walk36(g) { for (const x of [14, 70]) box(g, x, BASE - 74, 12, 74, 3, ROULETTE.winter); arcLine(g, 48, BASE - 72, 28, 16, COLOR.outline); arcLine(g, 48, BASE - 72, 28, 11, ROULETTE.winter); arcLine(g, 48, BASE - 72, 28, 4, TABLE.matgo, Math.PI * 1.05, Math.PI * 1.95); for (const x of [17, 23]) seg(g, x, BASE - 70, x + 3, BASE - 6, 3, TABLE.matgo); for (const [x, y, c] of [[22, 88, COLOR.pink], [36, 100, COLOR.primary], [56, 102, COLOR.pink], [72, 90, COLOR.primaryLight], [20, 40, COLOR.primary], [76, 50, COLOR.pink], [20, 20, COLOR.pink]] as const) dot(g, x, BASE - y, 5, c, 2); },
  // 시아보글: 커다란 비눗방울 조각 · 거품 속 글자 분수
  mon_bubble48(g) { plinth(g); dot(g, 48, BASE - 52, 34, TABLE.blackjack); dot(g, 36, BASE - 64, 9, COLOR.white, 0); dot(g, 30, BASE - 52, 3, COLOR.white, 0); arcLine(g, 48, BASE - 52, 26, 2, COLOR.white, Math.PI * 0.1, Math.PI * 0.45); dot(g, 82, BASE - 82, 6, TABLE.blackjack, 2); },
  mon_bubble96(g) { box(g, 8, BASE - 26, 80, 26, 10, ROULETTE.winter); box(g, 16, BASE - 22, 64, 8, 4, TABLE.blackjack, 2); seg(g, 48, BASE - 26, 48, BASE - 44, 6); for (const [x, y, r, c] of [[26, 58, 14, COLOR.pink], [70, 58, 14, COLOR.primary], [38, 88, 13, COLOR.win], [60, 92, 13, COLOR.teamA]] as const) { dot(g, x, BASE - y, r, TABLE.blackjack); box(g, x - 5, BASE - y - 5, 10, 10, 3, c, 2); dot(g, x - r / 2, BASE - y - r / 2, 2.5, COLOR.white, 0); } },
  // 시아대전: 작은 대포와 깃발 · 승리 깃발 꽂힌 요새 망루
  mon_war1(g) { seg(g, 70, BASE, 70, BASE - 100, 4); poly(g, [72, BASE - 100, 94, BASE - 92, 72, BASE - 82], COLOR.teamA, 2.5); poly(g, [14, BASE - 40, 52, BASE - 58, 56, BASE - 48, 20, BASE - 28], COLOR.inkSoft); box(g, 14, BASE - 32, 40, 14, 4, RACE.trackDark); dot(g, 24, BASE - 12, 10, RACE.track, 2.5); dot(g, 46, BASE - 12, 10, RACE.track, 2.5); for (const x of [24, 46]) dot(g, x, BASE - 12, 3, COLOR.outline, 0); },
  mon_war10(g) { box(g, 22, BASE - 78, 52, 78, 4, ROULETTE.winter); for (const x of [18, 34, 50, 66]) box(g, x, BASE - 90, 12, 14, 2, ROULETTE.winter, 2.5); box(g, 40, BASE - 30, 16, 30, 8, COLOR.outline, 0); for (const y of [60, 44]) box(g, 32, BASE - y, 8, 10, 2, COLOR.outline, 0); seg(g, 48, BASE - 90, 48, BASE - 124, 4); poly(g, [50, BASE - 124, 82, BASE - 116, 50, BASE - 106], COLOR.cardRed, 2.5); star(g, 60, BASE - 115, 4, COLOR.primary, 1.5); },
  // 시아던전: 칼이 꽂힌 바위 · 왕관 얹은 보물 더미
  mon_dungeon4(g) { box(g, 41, BASE - 104, 14, 60, 3, COLOR.white); poly(g, [41, BASE - 104, 48, BASE - 114, 55, BASE - 104], COLOR.white, 2.5); box(g, 28, BASE - 48, 40, 8, 3, COLOR.primaryDeep, 2.5); poly(g, [8, BASE, 18, BASE - 30, 38, BASE - 44, 62, BASE - 42, 80, BASE - 26, 90, BASE], COLOR.lineSoft); seg(g, 28, BASE - 24, 40, BASE - 30, 2, COLOR.emptyLine); seg(g, 58, BASE - 18, 72, BASE - 14, 2, COLOR.emptyLine); box(g, 42, BASE - 46, 12, 8, 0, COLOR.inkSoft, 0); },
  mon_dungeon8(g) { poly(g, [6, BASE, 22, BASE - 30, 48, BASE - 46, 74, BASE - 30, 90, BASE], COLOR.primaryDeep); for (const [x, y] of [[18, 10], [32, 22], [48, 30], [64, 22], [78, 10], [40, 10], [58, 12], [26, 6], [70, 4]]) dot(g, x, BASE - y, 6, COLOR.primary, 2); poly(g, [28, BASE - 50, 28, BASE - 84, 38, BASE - 70, 48, BASE - 90, 58, BASE - 70, 68, BASE - 84, 68, BASE - 50], COLOR.primary); dot(g, 48, BASE - 62, 5, COLOR.cardRed, 2); for (const x of [36, 60]) dot(g, x, BASE - 60, 3.5, COLOR.teamA, 1.5); for (const x of [28, 48, 68]) dot(g, x, BASE - (x === 48 ? 92 : 86), 3, COLOR.primaryLight, 1.5); },
};
Object.assign(MON, MON_MORE);
/** 석상의 몸 (서바이벌 보스 석상의 바탕) */
function statue(g: G, fill: number) {
  box(g, 30, BASE - 48, 36, 36, 10, fill);
  dot(g, 48, BASE - 62, 19, fill);
  dot(g, 41, BASE - 64, 3, COLOR.outline, 0);
  dot(g, 55, BASE - 64, 3, COLOR.outline, 0);
  seg(g, 42, BASE - 54, 54, BASE - 54, 3);
}

// 명인의 장터 가판 (163): 그림 파일을 못 불러오면 원두막 모양으로
DECO.prize_stall = DECO.hut;
// 마을 일의 장식물 · 덫: 그림 파일을 못 불러왔을 때만
for (const t of ['prize_gourd', 'prize_drum', 'prize_beacon', 'prize_haetae', 'prize_ginseng', 'prize_shell', 'fest_lantern', 'fest_kite', 'fest_mask', 'fest_arch', 'snare'] as const) DECO[t] = DECO.hut;

const MAIN: Partial<Record<BuildingType, (g: G, look: number) => void>> = {
  hall: drawHall, paddy: drawPaddy, house: drawHouse, lumber: drawLumber, storage: drawStorage, market: drawMarket, quarry: drawQuarry, mill: drawMill, jar: drawJar,
  pavilion: drawPavilion, feast: drawFeast, jisin: drawJisin, shrine: drawShrine,
  orchard: drawOrchard, melon: (g, look) => drawMelon(g, look, false),
  // 특산품 공방 (163): 그림 파일을 못 불러오면 방앗간 모양으로
  kiln: drawMill, drying: drawMill, brewery: drawMill, potter: drawMill, hangwa: drawMill, watchtower: drawMill,
};

/** 짓는 중인 터: 다진 흙바닥 + 말뚝과 줄 + 쌓아 둔 널빤지와 삽 */
function drawSite(g: G, w: number, h: number) {
  const top = RISE * w;
  const W = w * CELL;
  const H = h * CELL;
  box(g, 8, top + 10, W - 16, H - 20, 14, RACE.track);
  // 흙더미
  box(g, W * 0.12, top + H - 44, W * 0.34, 30, 14, RACE.trackDark, 2.5);
  // 널빤지
  for (let i = 0; i < 3; i++) box(g, W * 0.5, top + H - 26 - i * 9, W * 0.36, 9, 3, COLOR.emptyLine, 2);
  // 네 귀퉁이 말뚝과 줄
  const posts = [[14, top + 16], [W - 14, top + 16], [14, top + H - 14], [W - 14, top + H - 14]];
  g.lineStyle(2.5, COLOR.cardRed, 1).strokeRect(14, top + 8, W - 28, H - 30);
  for (const [x, y] of posts) box(g, x - 4, y - 18, 8, 22, 3, COLOR.inkSoft, 2);
  // 삽
  seg(g, W * 0.3, top + H - 40, W * 0.38, top + H - 78, 5);
  seg(g, W * 0.3, top + H - 40, W * 0.38, top + H - 78, 2, COLOR.emptyLine);
  poly(g, [W * 0.24, top + H - 40, W * 0.36, top + H - 44, W * 0.33, top + H - 26, W * 0.26, top + H - 24], ROULETTE.winter, 2);
}

/** 수확 방울 안의 자원 그림 */
function drawRes(g: G, res: string, cx: number, cy: number) {
  if (res === 'rice') {
    for (const [dx, dy, a] of [[-7, 4, -0.5], [7, 4, 0.5], [0, -6, 0]] as const) {
      g.save();
      g.translateCanvas(cx + dx, cy + dy);
      g.rotateCanvas(a);
      g.fillStyle(COLOR.white, 1).fillEllipse(0, 0, 11, 17);
      g.lineStyle(2.5, COLOR.outline, 1).strokeEllipse(0, 0, 11, 17);
      g.restore();
    }
  } else if (res === 'wood') {
    box(g, cx - 15, cy - 7, 30, 14, 7, COLOR.inkSoft, 2.5);
    dot(g, cx + 10, cy, 6, COLOR.panel, 2);
  } else if (res === 'stone') {
    poly(g, [cx - 14, cy + 10, cx - 10, cy - 6, cx + 2, cy - 13, cx + 13, cy - 4, cx + 15, cy + 10], ROULETTE.winter, 2.5);
  } else if (res === 'cake') {
    box(g, cx - 14, cy - 10, 28, 20, 9, COLOR.white, 2.5);
    dot(g, cx, cy, 4.5, COLOR.pink, 1.5);
  } else if (res === 'fruit') {
    // 과일: 복숭아 하나와 잎
    dot(g, cx, cy + 2, 13, COLOR.pink, 2.5);
    g.lineStyle(2, COLOR.cardRed, 1).lineBetween(cx, cy - 8, cx + 2, cy + 8);
    g.fillStyle(COLOR.win, 1).fillEllipse(cx + 8, cy - 12, 12, 7);
    g.lineStyle(2, COLOR.outline, 1).strokeEllipse(cx + 8, cy - 12, 12, 7);
  } else {
    // 특산품: 작은 항아리
    box(g, cx - 11, cy - 9, 22, 22, 9, COLOR.inkSoft, 2.5);
    box(g, cx - 8, cy - 14, 16, 7, 3, COLOR.emptyLine, 2);
  }
}

function make(scene: Phaser.Scene, key: string, w: number, h: number, draw: (g: G) => void) {
  if (scene.textures.exists(key)) return;
  const g = scene.make.graphics({ x: 0, y: 0 }, false);
  g.scaleCanvas(S, S);
  draw(g);
  g.generateTexture(key, Math.ceil(w * S), Math.ceil(h * S));
  g.destroy();
}

export const BUBBLE = 64;

/**
 * 세로 돌담 (한 칸의 왼쪽 · 오른쪽 끝): 땅 둘레 양옆 돌담처럼 돌무더기 w-post 를 위에서 아래로 겹쳐 쌓는다 (아래 것이 위 것을 덮는다).
 * 위아래로 이어 놓으면 옆 칸의 돌무더기와 맞닿는다. w-post 가 없으면 코드 그림 (돌 토막을 세로로)
 */
function makeSideWalls(scene: Phaser.Scene, files: Set<string>) {
  const sz = texSize(1, 1);
  const N = 5;
  for (const side of ['L', 'R'] as const) {
    const key = `b-stonewall-${side}`;
    if (scene.textures.exists(key)) continue;
    const cx = side === 'L' ? 15 : CELL - 15;
    if (files.has('w-post')) {
      const ct = scene.textures.createCanvas(key, sz.w * S, sz.h * S);
      if (!ct) continue;
      const c = ct.getContext();
      const src = scene.textures.get('w-post').getSourceImage() as HTMLImageElement;
      const top = RISE + 14; // 맨 위 돌무더기의 발 (칸 위쪽 끝 조금 아래)
      const bot = sz.h - 2; // 맨 아래 돌무더기의 발 (칸 아래쪽 끝)
      for (let i = 0; i < N; i++) {
        const dw = 32 + ((i * 7 + (side === 'L' ? 0 : 3)) % 5) - 2;
        const dh = (dw * src.height) / src.width;
        const x = cx + ((i * 5 + (side === 'L' ? 1 : 4)) % 5) - 2;
        const y = top + ((bot - top) * i) / (N - 1);
        c.drawImage(src, (x - dw / 2) * S, (y - dh) * S, dw * S, dh * S);
      }
      ct.refresh();
    } else {
      make(scene, key, sz.w, sz.h, (g) => {
        for (let i = 0; i < N; i++) box(g, cx - 13, RISE - 6 + i * 20, 26, 24, 7, i % 2 ? COLOR.lineSoft : ROULETTE.winter, 2.5);
      });
    }
  }
}

/** 건물 그림 이름 → 코드 그림 (크기 · 그리기). 이름마다 처음 것 하나 (모습이 하나인 건물은 1 · 2 · 3 이 같은 이름) */
let codeArt: Map<string, { w: number; h: number; draw: (g: G) => void }> | null = null;
function codeArtOf(key: string) {
  if (!codeArt) {
    const m = new Map<string, { w: number; h: number; draw: (g: G) => void }>();
    const put = (k: string, w: number, h: number, draw: (g: G) => void) => void (m.has(k) || m.set(k, { w, h, draw }));
    let gifts = 0;
    for (const d of BUILDINGS) {
      const sz = texSize(d.w, d.h);
      const main = MAIN[d.id];
      if (main) for (const look of [1, 2, 3]) put(texKey(d.id, look), sz.w, sz.h, (g) => main(g, look));
      if (d.id === 'melon') for (const look of [1, 2, 3]) put(ripeKey(d.id, look), sz.w, sz.h, (g) => drawMelon(g, look, true));
      else if (isGift(d.id)) {
        const i = gifts++;
        put(texKey(d.id, 1), sz.w, sz.h, (g) => drawGift(g, i));
      } else if (isMonument(d.id)) put(texKey(d.id, 1), sz.w, sz.h, (g) => MON[d.id]?.(g));
      else put(texKey(d.id, 1), sz.w, sz.h, (g) => DECO[d.id]?.(g));
    }
    codeArt = m;
  }
  return codeArt.get(key);
}

/** 그림 파일 대신 쓰는 건물의 코드 그림을 텍스처 이름 as 로 만든다 (그림 파일을 아직 못 받았거나 못 불러왔을 때). 건물 그림이 아니면 false */
export function makeFallback(scene: Phaser.Scene, key: string, as: string): boolean {
  const c = codeArtOf(key);
  if (!c) return false;
  make(scene, as, c.w, c.h, c.draw);
  return true;
}

/**
 * 장면이 쓰는 코드 그림 텍스처를 만든다. 그림 파일이 있는 건물(ART_SET)은 여기서 만들지 않는다 — 장면이 처음에 받은 것은 파일 그대로,
 * 아직 받지 않은 것 · 못 불러온 것은 쓰는 순간 VillageScene.artKey 가 makeFallback 으로 다른 이름(fb:…)에 만든다
 */
export function makeTextures(scene: Phaser.Scene, files: Set<string> = new Set()) {
  for (const d of BUILDINGS) {
    for (const look of [1, 2, 3]) {
      for (const k of [texKey(d.id, look), ripeKey(d.id, look)]) if (!ART_SET.has(k)) makeFallback(scene, k, k);
    }
  }
  makeSideWalls(scene, files);
  for (const w of [1, 2]) {
    const sz = texSize(w, w);
    make(scene, `site-${w}`, sz.w, sz.h, (g) => drawSite(g, w, w));
  }
  for (const res of BUBBLE_RES) {
    make(scene, `bubble-${res}`, BUBBLE, BUBBLE + 10, (g) => {
      poly(g, [BUBBLE / 2 - 9, BUBBLE - 12, BUBBLE / 2 + 9, BUBBLE - 12, BUBBLE / 2, BUBBLE + 6], COLOR.white);
      dot(g, BUBBLE / 2, BUBBLE / 2 - 2, BUBBLE / 2 - 5, COLOR.white);
      g.fillStyle(COLOR.white, 1).fillRect(BUBBLE / 2 - 7, BUBBLE - 16, 14, 8);
      drawRes(g, res, BUBBLE / 2, BUBBLE / 2 - 2);
    });
  }
  // 땅 밖의 나무
  const outTree = (g: G, x: number, y: number) => {
    box(g, x + 42, y + 58, 12, 26, 3, COLOR.inkSoft, 2.5);
    dot(g, x + 48, y + 40, 26, TABLE.matgo);
    dot(g, x + 38, y + 34, 6, MATGO.matLight, 0);
  };
  make(scene, 'tree', CELL, CELL, (g) => outTree(g, 0, 0));
  // 밤의 등불 빛: 가운데가 밝은 노란 동그라미 (더하기로 겹친다)
  make(scene, 'glow', 128, 128, (g) => {
    for (let i = 10; i >= 1; i--) g.fillStyle(COLOR.primaryLight, 0.06 + (10 - i) * 0.012).fillCircle(64, 64, i * 6.2);
  });
  // 더 먼 숲: FOREST_CELLS 칸 한 장을 되풀이해 깐다 (나무는 가장자리에 걸치지 않게, 1배로 그려 가볍게)
  // 나무 그림 파일이 있으면 그것을 찍어 만든다 (땅 밖 가까운 나무와 같은 그림)
  if (!scene.textures.exists('forest') && files.has(texKey('tree', 1))) {
    const T = FOREST_CELLS * CELL;
    // TileSprite 는 DynamicTexture 를 못 쓰므로 캔버스 텍스처에 그린다
    const ct = scene.textures.createCanvas('forest', T, T);
    if (ct) {
      const c = ct.getContext();
      // 들판 무늬가 있으면 그 위에 겹쳐 깔리므로 바탕은 비워 둔다 (VillageScene 이 tile-meadow 를 아래에 깐다)
      if (!files.has('tile-meadow')) {
        c.fillStyle = `#${MATGO.matDark.toString(16).padStart(6, '0')}`;
        c.fillRect(0, 0, T, T);
      }
      c.filter = 'brightness(0.88) saturate(0.9)';
      for (let y = 0; y < FOREST_CELLS; y++) {
        for (let x = 0; x < FOREST_CELLS; x++) {
          const h = ((x * 73856093) ^ (y * 19349663) ^ 0x5bd1e995) >>> 0;
          if (h % 3 !== 0) continue;
          const n = pickNature(h, files);
          if (!n) continue;
          const src = scene.textures.get(n.key).getSourceImage() as HTMLImageElement;
          const tw = CELL * n.size;
          const th = (tw * src.height) / src.width;
          const ox = Math.min(T - tw - 2, Math.max(2, x * CELL + (CELL - tw) / 2 + (h % 17) - 8));
          const oy = Math.min(T - th - 2, Math.max(2, y * CELL + CELL - th + ((h >> 5) % 17) - 8 + CELL * 0.6));
          c.drawImage(src, ox, oy, tw, th);
        }
      }
      ct.refresh();
    }
  }
  if (!scene.textures.exists('forest')) {
    const T = FOREST_CELLS * CELL;
    const g = scene.make.graphics({ x: 0, y: 0 }, false);
    g.fillStyle(MATGO.matDark, 1).fillRect(0, 0, T, T);
    for (let y = 0; y < FOREST_CELLS; y++) {
      for (let x = 0; x < FOREST_CELLS; x++) {
        const h = ((x * 73856093) ^ (y * 19349663) ^ 0x5bd1e995) >>> 0;
        if (h % 3 !== 0) continue;
        const ox = Math.min(T - CELL - 2, Math.max(2, x * CELL + (h % 17) - 8));
        const oy = Math.min(T - CELL - 2, Math.max(2, y * CELL + ((h >> 5) % 17) - 8));
        outTree(g, ox, oy);
      }
    }
    g.generateTexture('forest', T, T);
    g.destroy();
  }
}

/** 그 건물이 만드는 것의 방울 그림 이름 (없으면 null) */
export function bubbleKey(type: BuildingType, craftOut: string | null): string | null {
  const res = craftOut ?? BUILDING[type].product;
  return res && (BUBBLE_RES as readonly string[]).includes(res) ? `bubble-${res}` : null;
}
