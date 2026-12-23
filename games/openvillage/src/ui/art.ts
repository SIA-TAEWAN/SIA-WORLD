/**
 * 그림. 농촌 건물 · 장식은 시아마을 그림(games/village/public/art)을, 몬스터 주민은 디펜스 · 카드배틀 그림을 빌드할 때 가져온다
 * (import.meta.glob — 패키지끼리 복사하지 않고 빌드 때 가져오는 저장소 규칙). 그 밖(도심 · 미래 · 랜드마크 · 도심/미래 장식 · 바닥 · 공사 중 · 비계 · 폐가)은
 * SpriteCook 그림 src/art/*.webp (art/build.py 가 만든다 — ASSETS.md). 그림을 못 불러오면 예전 코드 그림을 쓴다.
 */
import { BUILDING_BY_ID, DECO_BY_ID, MONSTER_BY_ID, TINTS, type BuildingDef, type DecoDef } from '../../../../supabase/functions/_shared/openvillage/data.ts';

const VILLAGE = import.meta.glob('../../../village/public/art/b-{paddy,house,market,lumber,quarry,jar,mill,brewery,hangwa,scarecrow,well,pavilion,feast,shrine,tree,haystack,flower,bench,stonewall,lantern,jangseung,sotdae,pond,stonetower,persimmon,hut,straw,jangdok,firewood,laundry,coop,fruitbasket}-*.png', { eager: true, query: '?url', import: 'default' }) as Record<string, string>;
const MONSTER_ART = {
  ...(import.meta.glob(['../../../defense/public/art/e-*.png', '../../../defense/public/art/b-*.png'], { eager: true, query: '?url', import: 'default' }) as Record<string, string>),
  ...(import.meta.glob(['../../../card/public/art/e-acorn.png', '../../../card/public/art/e-lynx.png', '../../../card/public/art/e-firecart.png', '../../../card/public/art/e-catfish.png', '../../../card/public/art/e-ferryman.png', '../../../card/public/art/e-bomber.png', '../../../card/public/art/e-fox-elite.png', '../../../card/public/art/b-final.png'], { eager: true, query: '?url', import: 'default' }) as Record<string, string>),
};

/** 이 게임의 그림 (src/art/<이름>.webp): b-<건물>-<단계> · d-<장식> · f-<바닥> · site-1~3 · fx-scaffold · fx-hammer · ruin-* · food-* · goods-* · box */
const OWN = import.meta.glob('../art/*.webp', { eager: true, query: '?url', import: 'default' }) as Record<string, string>;
export const ownArt = (name: string): string | null => OWN[`../art/${name}.webp`] ?? null;
/** 건물 그림 주소: 농촌 = 시아마을 그림, 그 밖 = 이 게임의 그림 (단계 그림이 없으면 1단계) */
export function buildingArt(d: BuildingDef, level: number): string | null {
  return d.art ? villageArt(d.art, level) : (ownArt(`b-${d.id}-${level}`) ?? ownArt(`b-${d.id}-1`));
}
/** 장식 · 바닥 그림 주소 */
export function decoArt(d: DecoDef): string | null {
  return d.art ? villageArt(d.art, 1) : ownArt(`${d.road ? 'f' : 'd'}-${d.id}`);
}

const villageUrl = (name: string) => VILLAGE[`../../../village/public/art/${name}`];
/** 시아마을 그림 주소: b-<art>-<단계>.png, 없으면 b-<art>-1.png */
export function villageArt(art: string | undefined, level: number): string | null {
  if (!art) return null;
  return villageUrl(`b-${art}-${level}.png`) ?? villageUrl(`b-${art}-1.png`) ?? null;
}
/** 몬스터 그림 주소 (없으면 null — 코드 그림) */
export function monsterArt(id: string): string | null {
  const m = MONSTER_BY_ID[id];
  if (!m?.img) return null;
  const file = m.img.split('/').pop()!;
  const game = m.img.split('/')[1];
  return MONSTER_ART[`../../../${game}/public/art/${file}`] ?? null;
}

const cache = new Map<string, HTMLImageElement | null>();
/** 그림 불러오기 (다 불러오면 onLoad — 화면을 다시 그린다). 못 불러오면 null 로 남아 코드 그림을 쓴다 */
export function image(url: string | null, onLoad: () => void): HTMLImageElement | null {
  if (!url) return null;
  if (cache.has(url)) {
    const img = cache.get(url)!;
    return img && img.complete && img.naturalWidth ? img : null;
  }
  const img = new Image();
  cache.set(url, img);
  img.onload = onLoad;
  img.onerror = () => cache.set(url, null);
  img.src = url;
  return null;
}

// ---- 낡은 · 폐가 색 빼기 ----
// ctx.filter 를 못 쓰는 브라우저(일부 Safari)에서는 그림을 따로 그린 캔버스에 회색을 source-atop 으로 덮어 그린다.
// 쓸 수 있는 브라우저는 지금처럼 filter 를 쓴다.
let filterOk: boolean | null = null;
function canFilter(): boolean {
  if (filterOk !== null) return filterOk;
  try {
    const cv = document.createElement('canvas');
    cv.width = cv.height = 1;
    const x = cv.getContext('2d', { willReadFrequently: true })!;
    x.filter = 'grayscale(1)';
    x.fillStyle = '#f00';
    x.fillRect(0, 0, 1, 1);
    const [r, g] = x.getImageData(0, 0, 1, 1).data;
    filterOk = Math.abs(r - g) < 16;
  } catch {
    filterOk = false;
  }
  return filterOk;
}
const AGE_FILTER = { ruin: 'grayscale(0.9) brightness(0.7)', old: 'saturate(0.45)' } as const;
const AGE_WASH = { ruin: 'rgba(90,90,90,0.72)', old: 'rgba(160,160,160,0.4)' } as const;
let scratch: HTMLCanvasElement | null = null;
/** 그림 하나 그리기 — age 가 있으면 색을 뺀다 (filter 또는 회색 덮기), tint 가 있으면 그림 모양대로만 색을 얹는다 */
function drawAged(c: CanvasRenderingContext2D, img: HTMLImageElement, x: number, y: number, w: number, h: number, age: 'old' | 'ruin' | null, tint = '') {
  const wash = age && !canFilter() ? AGE_WASH[age] : '';
  if (!wash && !tint) return c.drawImage(img, x, y, w, h);
  const k = Math.max(1, Math.abs(c.getTransform().a));
  const cw = Math.max(1, Math.ceil(w * k)), ch = Math.max(1, Math.ceil(h * k));
  scratch ??= document.createElement('canvas');
  scratch.width = cw;
  scratch.height = ch;
  const s = scratch.getContext('2d');
  if (!s) return c.drawImage(img, x, y, w, h);
  s.drawImage(img, 0, 0, cw, ch);
  s.globalCompositeOperation = 'source-atop';
  if (tint) {
    s.globalAlpha = 0.3;
    s.fillStyle = tint;
    s.fillRect(0, 0, cw, ch);
    s.globalAlpha = 1;
  }
  if (wash) {
    s.fillStyle = wash;
    s.fillRect(0, 0, cw, ch);
  }
  c.drawImage(scratch, x, y, w, h);
}

/** 색을 밝게 · 어둡게 (#rrggbb, k: -1 ~ 1) */
export function shade(hex: string, k: number): string {
  const n = parseInt(hex.slice(1), 16);
  const f = (c: number) => Math.round(k >= 0 ? c + (255 - c) * k : c * (1 + k));
  const r = f((n >> 16) & 255), g = f((n >> 8) & 255), b = f(n & 255);
  return `rgb(${r},${g},${b})`;
}

export function roundRect(c: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  c.beginPath();
  c.moveTo(x + r, y);
  c.arcTo(x + w, y, x + w, y + h, r);
  c.arcTo(x + w, y + h, x, y + h, r);
  c.arcTo(x, y + h, x, y, r);
  c.arcTo(x, y, x + w, y, r);
  c.closePath();
}

export interface DrawOpts {
  level: number;
  tint: number;
  /** 짓는 중 · 재건축 중 (울타리 + 팻말) */
  building: boolean;
  /** 강화 중 (비계) */
  upgrading: boolean;
  age: 'ok' | 'old' | 'ruin';
  mine: boolean;
  onLoad: () => void;
}

/** 건물 하나 그리기: px, py = 왼쪽 위, size = 한 변 px */
export function drawBuilding(c: CanvasRenderingContext2D, d: BuildingDef, px: number, py: number, size: number, o: DrawOpts) {
  if (o.building) return drawSite(c, px, py, size, { mine: o.mine, cells: d.size, onLoad: o.onLoad });
  const img = image(buildingArt(d, o.level), o.onLoad);
  c.save();
  const aged = o.age === 'ok' ? null : o.age;
  if (aged && canFilter()) c.filter = AGE_FILTER[aged];
  if (img) {
    const w = size * 0.98;
    const h = (img.naturalHeight / img.naturalWidth) * w;
    drawAged(c, img, px + (size - w) / 2, py + size - h - size * 0.02, w, h, aged, o.tint ? TINTS[o.tint] : '');
  } else codeBuilding(c, d, px, py, size, o);
  c.restore();
  if (o.upgrading) drawScaffold(c, px, py, size, o.onLoad);
  if (o.age === 'ruin') drawCracks(c, px, py, size, o.onLoad);
  // 단계 별
  if (o.level > 1) {
    c.font = `${Math.max(9, size * 0.16)}px sans-serif`;
    c.textAlign = 'right';
    c.textBaseline = 'bottom';
    c.fillStyle = '#ffd54f';
    c.strokeStyle = '#5a3b1c';
    c.lineWidth = 2;
    const stars = '★'.repeat(o.level - 1);
    c.strokeText(stars, px + size - 3, py + size - 2);
    c.fillText(stars, px + size - 3, py + size - 2);
  }
}

/** 코드 그림 건물: 벽 + 지붕 + 아이콘 (단계마다 층이 오른다) */
function codeBuilding(c: CanvasRenderingContext2D, d: BuildingDef, px: number, py: number, size: number, o: DrawOpts) {
  if (d.id === 'festival') return drawFestival(c, px, py, size);
  const base = o.tint ? TINTS[o.tint] : d.color;
  const pad = size * 0.08;
  const floors = d.kind === 'landmark' ? 1 : o.level;
  const wallH = size * (0.42 + floors * 0.08);
  const top = py + size - pad - wallH;
  // 그림자
  c.fillStyle = 'rgba(0,0,0,0.15)';
  c.beginPath();
  c.ellipse(px + size / 2, py + size - pad * 0.6, size * 0.44, size * 0.08, 0, 0, Math.PI * 2);
  c.fill();
  // 벽
  roundRect(c, px + pad, top, size - pad * 2, wallH, size * 0.06);
  c.fillStyle = shade(base, 0.25);
  c.fill();
  c.lineWidth = Math.max(1.5, size * 0.025);
  c.strokeStyle = '#5a3b1c';
  c.stroke();
  // 창문 (층마다)
  c.fillStyle = d.stage === 2 ? '#b2ebf2' : '#fff8e1';
  const winW = size * 0.12;
  for (let f = 0; f < floors; f++) {
    const wy = top + wallH * 0.22 + f * size * 0.1;
    for (const k of [0.25, 0.63]) c.fillRect(px + size * k, wy, winW, winW * 0.8);
  }
  // 지붕
  c.beginPath();
  if (d.stage === 0) {
    c.moveTo(px + pad * 0.3, top + size * 0.04);
    c.lineTo(px + size / 2, top - size * 0.22);
    c.lineTo(px + size - pad * 0.3, top + size * 0.04);
  } else {
    roundRect(c, px + pad * 0.6, top - size * 0.08, size - pad * 1.2, size * 0.12, size * 0.04);
  }
  c.closePath();
  c.fillStyle = shade(base, -0.25);
  c.fill();
  c.stroke();
  // 미래: 빛나는 띠
  if (d.stage === 2) {
    c.strokeStyle = 'rgba(0,229,255,0.8)';
    c.lineWidth = Math.max(1, size * 0.02);
    c.strokeRect(px + pad * 1.4, top + wallH * 0.78, size - pad * 2.8, 0);
  }
  // 아이콘
  c.font = `${size * (d.size >= 2 ? 0.34 : 0.4)}px sans-serif`;
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  c.fillText(d.icon, px + size / 2, top + wallH * 0.62);
}

/** 공사 중: 울타리를 친 공사 터 그림(1 · 2 · 3칸) + '공사 중' 꼬리표 (누가 무엇을 짓는지는 보이지 않는다). 그림이 없으면 코드 그림 */
export function drawSite(c: CanvasRenderingContext2D, px: number, py: number, size: number, o: { mine: boolean; cells?: number; onLoad?: () => void; label?: string }) {
  const label = o.label ?? '공사 중';
  const cells = Math.max(1, Math.min(3, Math.round(o.cells ?? 1)));
  const img = image(ownArt(`site-${cells}`), o.onLoad ?? (() => {}));
  if (!img) return codeSite(c, px, py, size, o);
  const w = size * 0.98;
  const h = (img.naturalHeight / img.naturalWidth) * w;
  c.drawImage(img, px + (size - w) / 2, py + size - h - size * 0.01, w, h);
  // 꼬리표: 내 공사는 노란색 (한 칸짜리를 멀리서 볼 때는 그림을 다 가리므로 뺀다)
  if (size < 64) return;
  const fs = Math.max(8, Math.min(16, size * 0.15));
  c.font = `${fs}px Jua, sans-serif`;
  const tw = c.measureText(label).width + fs * 0.9, th = fs * 1.5;
  const ty = py + size - h - th * 0.35;
  roundRect(c, px + (size - tw) / 2, ty, tw, th, th / 2);
  c.fillStyle = o.mine ? '#ffe082' : '#fff3c4';
  c.fill();
  c.strokeStyle = '#5a3b1c';
  c.lineWidth = Math.max(1, fs * 0.14);
  c.stroke();
  c.fillStyle = '#5a3b1c';
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  c.fillText(label, px + size / 2, ty + th / 2 + 1);
}

function codeSite(c: CanvasRenderingContext2D, px: number, py: number, size: number, o: { mine: boolean }) {
  c.fillStyle = '#c9a26b';
  c.fillRect(px + 2, py + 2, size - 4, size - 4);
  c.strokeStyle = '#8d6e63';
  c.lineWidth = Math.max(1, size * 0.03);
  const n = Math.max(3, Math.round(size / 10));
  for (let i = 0; i <= n; i++) {
    const x = px + 3 + ((size - 6) * i) / n;
    c.beginPath();
    c.moveTo(x, py + size * 0.55);
    c.lineTo(x, py + size - 3);
    c.stroke();
  }
  c.beginPath();
  c.moveTo(px + 3, py + size * 0.65);
  c.lineTo(px + size - 3, py + size * 0.65);
  c.moveTo(px + 3, py + size * 0.85);
  c.lineTo(px + size - 3, py + size * 0.85);
  c.stroke();
  // 팻말
  const w = size * 0.7, h = size * 0.24;
  roundRect(c, px + (size - w) / 2, py + size * 0.18, w, h, 3);
  c.fillStyle = o.mine ? '#ffe082' : '#fff3c4';
  c.fill();
  c.strokeStyle = '#5a3b1c';
  c.stroke();
  c.fillStyle = '#5a3b1c';
  c.font = `${Math.max(8, h * 0.62)}px Jua, sans-serif`;
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  c.fillText('공사 중', px + size / 2, py + size * 0.18 + h / 2 + 1);
}

function drawScaffold(c: CanvasRenderingContext2D, px: number, py: number, size: number, onLoad: () => void) {
  const img = image(ownArt('fx-scaffold'), onLoad);
  if (img) {
    // 비계 그림을 건물 앞에 덮고, 오른쪽 위에 망치 · 톱
    const w = size * 0.96;
    const h = (img.naturalHeight / img.naturalWidth) * w;
    c.drawImage(img, px + (size - w) / 2, py + size - h - size * 0.02, w, h);
    const tool = image(ownArt('fx-hammer'), onLoad);
    const t = size * 0.34;
    if (tool) c.drawImage(tool, px + size - t * 0.95, py + size - h - t * 0.45, t, t);
    return;
  }
  c.strokeStyle = 'rgba(141,110,99,0.9)';
  c.lineWidth = Math.max(1, size * 0.025);
  for (const k of [0.12, 0.88]) {
    c.beginPath();
    c.moveTo(px + size * k, py + size * 0.15);
    c.lineTo(px + size * k, py + size * 0.95);
    c.stroke();
  }
  for (const k of [0.3, 0.6]) {
    c.beginPath();
    c.moveTo(px + size * 0.12, py + size * k);
    c.lineTo(px + size * 0.88, py + size * k);
    c.stroke();
  }
  c.font = `${size * 0.22}px sans-serif`;
  c.textAlign = 'right';
  c.textBaseline = 'bottom';
  c.fillText('🔨', px + size, py + size * 0.35);
}

/** 폐가 덮개: 널빤지(가운데) · 덩굴(위) · 거미줄(왼쪽 아래) + '폐가' 글자. 그림이 없으면 금 */
function drawCracks(c: CanvasRenderingContext2D, px: number, py: number, size: number, onLoad: () => void) {
  const boards = image(ownArt('ruin-boards'), onLoad);
  const vines = image(ownArt('ruin-vines'), onLoad);
  const web = image(ownArt('ruin-web'), onLoad);
  const put = (img: HTMLImageElement, cx: number, top: number, w: number) => c.drawImage(img, px + size * cx - (size * w) / 2, py + size * top, size * w, (img.naturalHeight / img.naturalWidth) * size * w);
  // 건물이 무엇인지는 알아볼 수 있게 작게 얹는다
  if (vines) put(vines, 0.36, 0.3, 0.56);
  if (boards) put(boards, 0.64, 0.5, 0.3);
  if (web) put(web, 0.18, 0.68, 0.28);
  if (!boards && !vines) {
    c.strokeStyle = 'rgba(40,30,20,0.7)';
    c.lineWidth = Math.max(1, size * 0.02);
    c.beginPath();
    c.moveTo(px + size * 0.3, py + size * 0.4);
    c.lineTo(px + size * 0.4, py + size * 0.55);
    c.lineTo(px + size * 0.34, py + size * 0.7);
    c.moveTo(px + size * 0.65, py + size * 0.45);
    c.lineTo(px + size * 0.58, py + size * 0.62);
    c.stroke();
  }
  c.font = `${Math.max(9, size * 0.17)}px Jua, sans-serif`;
  c.textAlign = 'center';
  c.textBaseline = 'bottom';
  c.fillStyle = '#fff';
  c.strokeStyle = '#3e2723';
  c.lineWidth = 3;
  c.strokeText('폐가', px + size / 2, py + size - 2);
  c.fillText('폐가', px + size / 2, py + size - 2);
}

/** 하트 모양 길 (cx, cy = 가운데, r = 반 너비) */
function heartPath(c: CanvasRenderingContext2D, cx: number, cy: number, r: number) {
  c.beginPath();
  c.moveTo(cx, cy + r * 0.9);
  c.bezierCurveTo(cx - r * 1.5, cy - r * 0.1, cx - r * 0.7, cy - r * 1.2, cx, cy - r * 0.4);
  c.bezierCurveTo(cx + r * 0.7, cy - r * 1.2, cx + r * 1.5, cy - r * 0.1, cx, cy + r * 0.9);
  c.closePath();
}
/** 글자를 작은 수로 (낙서 그림 고르기 — 남긴 사람마다 같은 그림) */
const hashOf = (s: string) => {
  let h = 7;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
  return h;
};
/** 낙서 3종 (코드 그림): 0 웃는 얼굴 · 1 별 · 2 꼬불꼬불 */
function drawDoodle(c: CanvasRenderingContext2D, kind: number, cx: number, cy: number, r: number) {
  c.save();
  c.strokeStyle = ['#e53935', '#1e88e5', '#8e24aa'][kind % 3];
  c.lineWidth = Math.max(1.2, r * 0.16);
  c.lineCap = 'round';
  c.lineJoin = 'round';
  c.beginPath();
  if (kind % 3 === 0) {
    c.arc(cx, cy, r * 0.8, 0.2, Math.PI * 2 + 0.5);
    c.moveTo(cx - r * 0.3, cy - r * 0.2);
    c.lineTo(cx - r * 0.3, cy - r * 0.05);
    c.moveTo(cx + r * 0.3, cy - r * 0.2);
    c.lineTo(cx + r * 0.3, cy - r * 0.05);
    c.moveTo(cx - r * 0.4, cy + r * 0.25);
    c.quadraticCurveTo(cx, cy + r * 0.7, cx + r * 0.4, cy + r * 0.25);
  } else if (kind % 3 === 1) {
    for (let i = 0; i <= 5; i++) {
      const a = -Math.PI / 2 + (i * 4 * Math.PI) / 5;
      const x = cx + Math.cos(a) * r * 0.9, y = cy + Math.sin(a) * r * 0.9;
      if (i === 0) c.moveTo(x, y);
      else c.lineTo(x, y);
    }
  } else {
    c.moveTo(cx - r, cy);
    for (let i = 0; i < 4; i++) c.quadraticCurveTo(cx - r + r * (0.25 + i * 0.5), cy + (i % 2 ? r * 0.8 : -r * 0.8), cx - r + r * 0.5 * (i + 1), cy);
  }
  c.stroke();
  c.restore();
}
/** 건물에 남은 흔적: 하트는 왼쪽 위에 나란히, 낙서는 벽(아래쪽)에 */
export function drawMarks(c: CanvasRenderingContext2D, marks: readonly { by: string; k: string }[], px: number, py: number, size: number) {
  const r = Math.max(4, Math.min(11, size * 0.11));
  let hearts = 0, doodles = 0;
  for (const m of marks) {
    if (m.k === 'heart') {
      const cx = px + r * 1.6 + hearts++ * r * 2.1, cy = py + size * 0.16;
      heartPath(c, cx, cy, r);
      c.fillStyle = '#ff5c8a';
      c.fill();
      c.lineWidth = Math.max(1, r * 0.22);
      c.strokeStyle = '#2a1a10';
      c.stroke();
    } else {
      drawDoodle(c, hashOf(m.by), px + size * (0.28 + doodles++ * 0.24), py + size * 0.74, r * 1.15);
    }
  }
}
/** 하루 이벤트 표시 (칸 하나, 코드 그림): 황금 작물(반짝이는 금빛 이삭) · 떠돌이 상인(차양 달린 수레). phase 0 ~ 1 = 반짝임 */
export function drawEvent(c: CanvasRenderingContext2D, kind: 'gold' | 'merchant', px: number, py: number, size: number, phase: number) {
  c.save();
  c.lineWidth = Math.max(1.2, size * 0.04);
  c.strokeStyle = '#2a1a10';
  const cx = px + size / 2;
  // 빛 무리
  const glow = c.createRadialGradient(cx, py + size * 0.5, size * 0.1, cx, py + size * 0.5, size * (0.6 + phase * 0.15));
  glow.addColorStop(0, kind === 'gold' ? 'rgba(255,224,90,0.75)' : 'rgba(255,255,255,0.6)');
  glow.addColorStop(1, 'rgba(255,224,90,0)');
  c.fillStyle = glow;
  c.fillRect(px - size * 0.3, py - size * 0.3, size * 1.6, size * 1.6);
  if (kind === 'gold') {
    // 이삭 세 줄기
    for (const [dx, lean] of [[-0.2, -0.25], [0, 0], [0.2, 0.25]] as const) {
      c.beginPath();
      c.moveTo(cx + size * dx * 0.4, py + size * 0.9);
      c.quadraticCurveTo(cx + size * dx, py + size * 0.55, cx + size * (dx + lean * 0.5), py + size * 0.28);
      c.strokeStyle = '#8d6e1a';
      c.stroke();
      c.strokeStyle = '#2a1a10';
      for (let i = 0; i < 3; i++) {
        c.beginPath();
        c.ellipse(cx + size * (dx + lean * (0.2 + i * 0.12)), py + size * (0.5 - i * 0.11), size * 0.075, size * 0.11, lean, 0, Math.PI * 2);
        c.fillStyle = '#ffd34d';
        c.fill();
        c.stroke();
      }
    }
  } else {
    // 수레: 바퀴 · 짐칸 · 줄무늬 차양
    roundRect(c, px + size * 0.16, py + size * 0.5, size * 0.68, size * 0.26, size * 0.05);
    c.fillStyle = '#c98b4a';
    c.fill();
    c.stroke();
    for (const k of [0.3, 0.7]) {
      c.beginPath();
      c.arc(px + size * k, py + size * 0.82, size * 0.1, 0, Math.PI * 2);
      c.fillStyle = '#5d4037';
      c.fill();
      c.stroke();
    }
    for (let i = 0; i < 4; i++) {
      c.beginPath();
      c.moveTo(px + size * (0.1 + i * 0.2), py + size * 0.3);
      c.lineTo(px + size * (0.3 + i * 0.2), py + size * 0.3);
      c.lineTo(px + size * (0.27 + i * 0.2), py + size * 0.46);
      c.lineTo(px + size * (0.13 + i * 0.2), py + size * 0.46);
      c.closePath();
      c.fillStyle = i % 2 ? '#fff' : '#e53935';
      c.fill();
      c.stroke();
    }
    c.fillStyle = '#ffd34d';
    c.beginPath();
    c.arc(px + size * 0.5, py + size * 0.6, size * 0.07, 0, Math.PI * 2);
    c.fill();
    c.stroke();
  }
  // 반짝이 (네 갈래 별)
  const star = (x: number, y: number, r: number) => {
    c.beginPath();
    c.moveTo(x, y - r);
    c.quadraticCurveTo(x, y, x + r, y);
    c.quadraticCurveTo(x, y, x, y + r);
    c.quadraticCurveTo(x, y, x - r, y);
    c.quadraticCurveTo(x, y, x, y - r);
    c.fillStyle = '#fffde7';
    c.fill();
  };
  star(px + size * 0.84, py + size * 0.2, size * (0.08 + phase * 0.08));
  star(px + size * 0.14, py + size * 0.36, size * (0.14 - phase * 0.07));
  c.restore();
}
/** 수배 전단 (지붕 위 표시 · 단추) */
export function drawPoster(c: CanvasRenderingContext2D, cx: number, cy: number, r: number) {
  c.save();
  c.translate(cx, cy);
  c.rotate(-0.12);
  c.fillStyle = '#f5e6c4';
  c.strokeStyle = '#2a1a10';
  c.lineWidth = Math.max(1.2, r * 0.12);
  roundRect(c, -r * 0.7, -r * 0.9, r * 1.4, r * 1.8, r * 0.15);
  c.fill();
  c.stroke();
  c.fillStyle = '#c62828';
  c.fillRect(-r * 0.5, -r * 0.72, r, r * 0.26);
  c.fillStyle = '#37474f';
  c.beginPath();
  c.arc(0, r * 0.05, r * 0.3, 0, Math.PI * 2);
  c.fill();
  c.fillRect(-r * 0.42, r * 0.5, r * 0.84, r * 0.14);
  c.restore();
}
/** 함께 지은 마을 축제탑 (3×3, 코드 그림): 단 위의 3층 탑 + 깃발 줄 + 등 */
function drawFestival(c: CanvasRenderingContext2D, px: number, py: number, size: number) {
  const line = Math.max(1.5, size * 0.018);
  c.lineWidth = line;
  c.strokeStyle = '#2a1a10';
  // 그림자 · 단
  c.fillStyle = 'rgba(0,0,0,0.15)';
  c.beginPath();
  c.ellipse(px + size / 2, py + size * 0.92, size * 0.44, size * 0.07, 0, 0, Math.PI * 2);
  c.fill();
  roundRect(c, px + size * 0.12, py + size * 0.78, size * 0.76, size * 0.13, size * 0.03);
  c.fillStyle = '#d7b98c';
  c.fill();
  c.stroke();
  // 3층 탑 (위로 갈수록 좁게)
  const floors: [number, number, string][] = [[0.52, 0.2, '#ff8a65'], [0.4, 0.18, '#ffb74d'], [0.28, 0.16, '#fff176']];
  let top = py + size * 0.78;
  for (const [w, h, col] of floors) {
    const fw = size * w, fh = size * h;
    top -= fh;
    roundRect(c, px + (size - fw) / 2, top, fw, fh, size * 0.02);
    c.fillStyle = col;
    c.fill();
    c.stroke();
    // 처마
    c.beginPath();
    c.moveTo(px + (size - fw) / 2 - size * 0.05, top + size * 0.02);
    c.lineTo(px + (size + fw) / 2 + size * 0.05, top + size * 0.02);
    c.lineTo(px + (size + fw) / 2, top - size * 0.03);
    c.lineTo(px + (size - fw) / 2, top - size * 0.03);
    c.closePath();
    c.fillStyle = '#c0392b';
    c.fill();
    c.stroke();
    c.fillStyle = '#fff8e1';
    c.fillRect(px + size / 2 - fw * 0.12, top + fh * 0.35, fw * 0.24, fh * 0.45);
  }
  // 꼭대기 깃대 · 깃발
  c.beginPath();
  c.moveTo(px + size / 2, top - size * 0.03);
  c.lineTo(px + size / 2, top - size * 0.16);
  c.stroke();
  c.beginPath();
  c.moveTo(px + size / 2, top - size * 0.16);
  c.lineTo(px + size * 0.62, top - size * 0.125);
  c.lineTo(px + size / 2, top - size * 0.09);
  c.closePath();
  c.fillStyle = '#ff5c8a';
  c.fill();
  c.stroke();
  // 깃발 줄 (양쪽으로 늘어진 삼각 깃발)
  const cols = ['#ff5c8a', '#4fc3f7', '#ffd34d', '#81c784'];
  for (const dir of [-1, 1]) {
    for (let i = 1; i <= 4; i++) {
      const k = i / 5;
      const x = px + size / 2 + dir * size * 0.4 * k, y = top - size * 0.1 + size * 0.5 * k * k + size * 0.1 * k;
      c.beginPath();
      c.moveTo(x - size * 0.025, y);
      c.lineTo(x + size * 0.025, y);
      c.lineTo(x, y + size * 0.05);
      c.closePath();
      c.fillStyle = cols[(i + (dir > 0 ? 1 : 0)) % cols.length];
      c.fill();
      c.stroke();
    }
  }
}

/** 서리 중인 건물 위의 도둑 (복면 쓴 얼굴 + 자루) 과 남은 초. cx, cy = 가운데, r = 크기 px */
export function drawThief(c: CanvasRenderingContext2D, cx: number, cy: number, r: number, secs: number) {
  c.save();
  c.lineWidth = Math.max(1.5, r * 0.09);
  c.strokeStyle = '#2a1a10';
  // 자루
  c.fillStyle = '#c9a36b';
  c.beginPath();
  c.ellipse(cx + r * 0.42, cy + r * 0.22, r * 0.3, r * 0.36, 0.3, 0, Math.PI * 2);
  c.fill();
  c.stroke();
  // 얼굴
  c.fillStyle = '#ffe0b2';
  c.beginPath();
  c.arc(cx - r * 0.08, cy, r * 0.42, 0, Math.PI * 2);
  c.fill();
  c.stroke();
  // 털모자 · 복면
  c.fillStyle = '#37474f';
  c.beginPath();
  c.arc(cx - r * 0.08, cy - r * 0.08, r * 0.43, Math.PI, 0);
  c.closePath();
  c.fill();
  c.stroke();
  c.fillStyle = '#263238';
  c.fillRect(cx - r * 0.5, cy - r * 0.06, r * 0.84, r * 0.2);
  c.fillStyle = '#fff';
  for (const k of [-0.24, 0.08]) {
    c.beginPath();
    c.arc(cx + r * k, cy + r * 0.04, r * 0.07, 0, Math.PI * 2);
    c.fill();
  }
  // 남은 초
  const fs = Math.max(10, r * 0.5);
  c.font = `${fs}px Jua, sans-serif`;
  const text = `${Math.max(0, secs)}초`;
  const tw = c.measureText(text).width + fs * 0.7, th = fs * 1.3;
  roundRect(c, cx - tw / 2, cy + r * 0.56, tw, th, th / 2);
  c.fillStyle = '#e53935';
  c.fill();
  c.stroke();
  c.fillStyle = '#fff';
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  c.fillText(text, cx, cy + r * 0.56 + th / 2 + 1);
  c.restore();
}

/** 다른 게임 트로피 장식 4종 (코드 그림, 1칸): 피구 우승컵 · 황금 우승컵 · 공성 깃발 · 공성 대전 군기 */
function drawTrophy(c: CanvasRenderingContext2D, id: string, px: number, py: number, size: number) {
  const X = (k: number) => px + size * k, Y = (k: number) => py + size * k;
  c.lineWidth = Math.max(1.2, size * 0.035);
  c.strokeStyle = '#2a1a10';
  c.lineJoin = 'round';
  // 그림자 · 받침
  c.fillStyle = 'rgba(0,0,0,0.14)';
  c.beginPath();
  c.ellipse(X(0.5), Y(0.9), size * 0.3, size * 0.07, 0, 0, Math.PI * 2);
  c.fill();
  roundRect(c, X(0.3), Y(0.76), size * 0.4, size * 0.12, size * 0.03);
  c.fillStyle = id.startsWith('dodge') ? '#8d6e63' : '#9e9e9e';
  c.fill();
  c.stroke();
  if (id === 'dodgecup' || id === 'dodgegold') {
    const gold = id === 'dodgegold';
    const col = gold ? '#ffc107' : '#cfd8dc';
    // 손잡이
    c.lineWidth = Math.max(1.5, size * 0.05);
    for (const dir of [-1, 1]) {
      c.beginPath();
      c.arc(X(0.5 + dir * 0.2), Y(0.42), size * 0.1, 0, Math.PI * 2);
      c.stroke();
    }
    c.lineWidth = Math.max(1.2, size * 0.035);
    // 컵
    c.beginPath();
    c.moveTo(X(0.28), Y(0.28));
    c.lineTo(X(0.72), Y(0.28));
    c.quadraticCurveTo(X(0.7), Y(0.62), X(0.5), Y(0.64));
    c.quadraticCurveTo(X(0.3), Y(0.62), X(0.28), Y(0.28));
    c.closePath();
    c.fillStyle = col;
    c.fill();
    c.stroke();
    c.fillStyle = col;
    c.fillRect(X(0.46), Y(0.64), size * 0.08, size * 0.12);
    c.strokeRect(X(0.46), Y(0.64), size * 0.08, size * 0.12);
    // 피구공 (빨간 공 + 흰 줄)
    c.beginPath();
    c.arc(X(0.5), Y(gold ? 0.2 : 0.22), size * (gold ? 0.13 : 0.11), 0, Math.PI * 2);
    c.fillStyle = '#ef5350';
    c.fill();
    c.stroke();
    c.beginPath();
    c.arc(X(0.5), Y(gold ? 0.2 : 0.22), size * 0.07, 0.3, 2.4);
    c.strokeStyle = '#fff';
    c.stroke();
    c.strokeStyle = '#2a1a10';
    if (gold) {
      c.fillStyle = '#fff8e1';
      c.font = `${size * 0.2}px sans-serif`;
      c.textAlign = 'center';
      c.textBaseline = 'middle';
      c.fillText('★', X(0.5), Y(0.46));
    }
    return;
  }
  // 깃대
  c.beginPath();
  c.moveTo(X(0.36), Y(0.78));
  c.lineTo(X(0.36), Y(0.1));
  c.lineWidth = Math.max(2, size * 0.05);
  c.stroke();
  c.lineWidth = Math.max(1.2, size * 0.035);
  if (id === 'siegeflag') {
    // 삼각 깃발 (성 무늬)
    c.beginPath();
    c.moveTo(X(0.36), Y(0.12));
    c.lineTo(X(0.84), Y(0.26));
    c.lineTo(X(0.36), Y(0.42));
    c.closePath();
    c.fillStyle = '#e53935';
    c.fill();
    c.stroke();
    c.fillStyle = '#fff8e1';
    c.fillRect(X(0.44), Y(0.22), size * 0.14, size * 0.1);
    for (const k of [0.44, 0.49, 0.54]) c.fillRect(X(k), Y(0.19), size * 0.035, size * 0.04);
  } else {
    // 세로 군기 (방패 무늬 + 술)
    c.beginPath();
    c.moveTo(X(0.36), Y(0.12));
    c.lineTo(X(0.78), Y(0.12));
    c.lineTo(X(0.78), Y(0.58));
    c.lineTo(X(0.57), Y(0.5));
    c.lineTo(X(0.36), Y(0.58));
    c.closePath();
    c.fillStyle = '#5c6bc0';
    c.fill();
    c.stroke();
    c.beginPath();
    c.moveTo(X(0.47), Y(0.2));
    c.lineTo(X(0.67), Y(0.2));
    c.lineTo(X(0.67), Y(0.32));
    c.quadraticCurveTo(X(0.57), Y(0.44), X(0.47), Y(0.32));
    c.closePath();
    c.fillStyle = '#ffd34d';
    c.fill();
    c.stroke();
  }
  c.beginPath();
  c.arc(X(0.36), Y(0.09), size * 0.045, 0, Math.PI * 2);
  c.fillStyle = '#ffd34d';
  c.fill();
  c.stroke();
}

/** 장식 하나 */
export function drawDeco(c: CanvasRenderingContext2D, d: DecoDef, px: number, py: number, size: number, ruin: boolean, onLoad: () => void) {
  const img = image(decoArt(d), onLoad);
  c.save();
  if (ruin && canFilter()) c.filter = AGE_FILTER.ruin;
  if (img) {
    const w = size * 0.9;
    const h = (img.naturalHeight / img.naturalWidth) * w;
    drawAged(c, img, px + (size - w) / 2, py + size - h - size * 0.04, w, h, ruin ? 'ruin' : null);
  } else if (d.trophy) {
    drawTrophy(c, d.id, px, py, size);
  } else {
    c.fillStyle = 'rgba(0,0,0,0.12)';
    c.beginPath();
    c.ellipse(px + size / 2, py + size * 0.86, size * 0.32, size * 0.08, 0, 0, Math.PI * 2);
    c.fill();
    if (d.stage === 2) {
      c.shadowColor = d.color;
      c.shadowBlur = size * 0.3;
    }
    c.font = `${size * 0.62}px sans-serif`;
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.fillText(d.icon, px + size / 2, py + size * 0.5);
  }
  c.restore();
}

/** 바닥 · 도로: 이웃 칸(위 · 오른쪽 · 아래 · 왼쪽)이 도로면 이어지게 */
export function drawRoad(c: CanvasRenderingContext2D, d: DecoDef, px: number, py: number, size: number, links: [boolean, boolean, boolean, boolean], onLoad: () => void = () => {}) {
  const img = image(decoArt(d), onLoad);
  if (img) {
    // 바닥 그림 (칸을 꽉 채운다, 칸 사이 틈이 보이지 않게 조금 넘치게). 가운데 선이 있는 길(아스팔트 · 빛나는 라인)만 아래에서 선을 덧그린다
    c.drawImage(img, px - 0.5, py - 0.5, size + 1, size + 1);
    if (d.id !== 'asphalt' && d.id !== 'glowroad') return;
  } else {
    c.fillStyle = d.color;
    c.fillRect(px, py, size, size);
  }
  if (d.id === 'crosswalk') {
    c.fillStyle = '#f5f5f5';
    for (let i = 0; i < 4; i++) c.fillRect(px + size * (0.12 + i * 0.22), py + size * 0.15, size * 0.12, size * 0.7);
    return;
  }
  if (d.id === 'sidewalk') {
    c.strokeStyle = 'rgba(0,0,0,0.12)';
    c.lineWidth = 1;
    for (const k of [0.33, 0.66]) {
      c.beginPath();
      c.moveTo(px, py + size * k);
      c.lineTo(px + size, py + size * k);
      c.moveTo(px + size * k, py);
      c.lineTo(px + size * k, py + size);
      c.stroke();
    }
    return;
  }
  if (d.id === 'glassfloor') {
    c.strokeStyle = 'rgba(255,255,255,0.8)';
    c.lineWidth = 1.5;
    c.strokeRect(px + 2, py + 2, size - 4, size - 4);
    return;
  }
  // 가운데 선: 이어진 쪽으로
  const mid = d.id === 'glowroad' ? '#00e5ff' : d.id === 'asphalt' ? '#fdd835' : 'rgba(255,255,255,0.35)';
  c.strokeStyle = mid;
  c.lineWidth = Math.max(1, size * (d.id === 'dirt' ? 0.06 : 0.04));
  c.setLineDash(d.id === 'asphalt' ? [size * 0.12, size * 0.1] : []);
  const cx = px + size / 2, cy = py + size / 2;
  const ends: [number, number][] = [[cx, py], [px + size, cy], [cx, py + size], [px, cy]];
  let any = false;
  links.forEach((on, i) => {
    if (!on) return;
    any = true;
    c.beginPath();
    c.moveTo(cx, cy);
    c.lineTo(...ends[i]);
    c.stroke();
  });
  if (!any) {
    c.beginPath();
    c.moveTo(px + size * 0.2, cy);
    c.lineTo(px + size * 0.8, cy);
    c.stroke();
  }
  c.setLineDash([]);
}

/** 목록 · 창에 쓰는 작은 그림 (HTML) */
export function thumb(type: string): string {
  const b = BUILDING_BY_ID[type];
  const d = DECO_BY_ID[type];
  const url = b ? buildingArt(b, 1) : d ? decoArt(d) : null;
  if (url) return `<img class="thumb${d?.road ? ' road' : ''}" src="${url}" alt="" />`;
  if (d?.road) return `<span class="thumb road" style="background:${d.color}"></span>`;
  return `<span class="thumb" style="background:${(b ?? d)?.color ?? '#ccc'}">${(b ?? d)?.icon ?? ''}</span>`;
}
