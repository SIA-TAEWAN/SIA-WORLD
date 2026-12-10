/**
 * 그림. 농촌 건물 · 장식은 시아마을 그림(games/village/public/art)을, 몬스터 주민은 디펜스 · 카드배틀 그림을 빌드할 때 가져온다
 * (import.meta.glob — 패키지끼리 복사하지 않고 빌드 때 가져오는 저장소 규칙). 그 밖(도심 · 미래 · 랜드마크 · 도심/미래 장식 · 바닥 · 공사 중 · 폐가)은
 * 코드로 그린다 — ASSETS.md '다시 그릴 목록'.
 */
import { BUILDING_BY_ID, DECO_BY_ID, MONSTER_BY_ID, TINTS, type BuildingDef, type DecoDef } from '../../../../supabase/functions/_shared/openvillage/data.ts';

const VILLAGE = import.meta.glob('../../../village/public/art/b-{paddy,house,market,lumber,quarry,jar,mill,brewery,hangwa,scarecrow,well,pavilion,feast,shrine,tree,haystack,flower,bench,stonewall,lantern,jangseung,sotdae,pond,stonetower,persimmon,hut,straw,jangdok,firewood,laundry,coop,fruitbasket}-*.png', { eager: true, query: '?url', import: 'default' }) as Record<string, string>;
const MONSTER_ART = {
  ...(import.meta.glob(['../../../defense/public/art/e-*.png', '../../../defense/public/art/b-*.png'], { eager: true, query: '?url', import: 'default' }) as Record<string, string>),
  ...(import.meta.glob(['../../../card/public/art/e-acorn.png', '../../../card/public/art/e-lynx.png', '../../../card/public/art/e-firecart.png', '../../../card/public/art/e-catfish.png', '../../../card/public/art/e-ferryman.png', '../../../card/public/art/e-bomber.png', '../../../card/public/art/e-fox-elite.png', '../../../card/public/art/b-final.png'], { eager: true, query: '?url', import: 'default' }) as Record<string, string>),
};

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
/** 그림 하나 그리기 — age 가 있으면 색을 뺀다 (filter 또는 회색 덮기) */
function drawAged(c: CanvasRenderingContext2D, img: HTMLImageElement, x: number, y: number, w: number, h: number, age: 'old' | 'ruin' | null) {
  if (!age || canFilter()) return c.drawImage(img, x, y, w, h);
  const k = Math.max(1, Math.abs(c.getTransform().a));
  const cw = Math.max(1, Math.ceil(w * k)), ch = Math.max(1, Math.ceil(h * k));
  scratch ??= document.createElement('canvas');
  scratch.width = cw;
  scratch.height = ch;
  const s = scratch.getContext('2d');
  if (!s) return c.drawImage(img, x, y, w, h);
  s.drawImage(img, 0, 0, cw, ch);
  s.globalCompositeOperation = 'source-atop';
  s.fillStyle = AGE_WASH[age];
  s.fillRect(0, 0, cw, ch);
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
  if (o.building) return drawSite(c, px, py, size, o);
  const img = image(villageArt(d.art, o.level), o.onLoad);
  c.save();
  const aged = o.age === 'ok' ? null : o.age;
  if (aged && canFilter()) c.filter = AGE_FILTER[aged];
  if (img) {
    const w = size * 0.98;
    const h = (img.naturalHeight / img.naturalWidth) * w;
    drawAged(c, img, px + (size - w) / 2, py + size - h - size * 0.02, w, h, aged);
    if (o.tint) {
      c.globalAlpha = 0.28;
      c.fillStyle = TINTS[o.tint];
      c.fillRect(px + size * 0.1, py + size * 0.35, size * 0.8, size * 0.55);
    }
  } else codeBuilding(c, d, px, py, size, o);
  c.restore();
  if (o.upgrading) drawScaffold(c, px, py, size);
  if (o.age === 'ruin') drawCracks(c, px, py, size);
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

/** 공사 중: 흙바닥 + 울타리 + '공사 중' 팻말 (누가 무엇을 짓는지는 보이지 않는다) */
export function drawSite(c: CanvasRenderingContext2D, px: number, py: number, size: number, o: Pick<DrawOpts, 'mine'>) {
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

function drawScaffold(c: CanvasRenderingContext2D, px: number, py: number, size: number) {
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

function drawCracks(c: CanvasRenderingContext2D, px: number, py: number, size: number) {
  c.strokeStyle = 'rgba(40,30,20,0.7)';
  c.lineWidth = Math.max(1, size * 0.02);
  c.beginPath();
  c.moveTo(px + size * 0.3, py + size * 0.4);
  c.lineTo(px + size * 0.4, py + size * 0.55);
  c.lineTo(px + size * 0.34, py + size * 0.7);
  c.moveTo(px + size * 0.65, py + size * 0.45);
  c.lineTo(px + size * 0.58, py + size * 0.62);
  c.stroke();
  c.font = `${Math.max(9, size * 0.17)}px Jua, sans-serif`;
  c.textAlign = 'center';
  c.textBaseline = 'bottom';
  c.fillStyle = '#fff';
  c.strokeStyle = '#3e2723';
  c.lineWidth = 3;
  c.strokeText('폐가', px + size / 2, py + size - 2);
  c.fillText('폐가', px + size / 2, py + size - 2);
}

/** 장식 하나 */
export function drawDeco(c: CanvasRenderingContext2D, d: DecoDef, px: number, py: number, size: number, ruin: boolean, onLoad: () => void) {
  const img = image(villageArt(d.art, 1), onLoad);
  c.save();
  if (ruin && canFilter()) c.filter = AGE_FILTER.ruin;
  if (img) {
    const w = size * 0.9;
    const h = (img.naturalHeight / img.naturalWidth) * w;
    drawAged(c, img, px + (size - w) / 2, py + size - h - size * 0.04, w, h, ruin ? 'ruin' : null);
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
export function drawRoad(c: CanvasRenderingContext2D, d: DecoDef, px: number, py: number, size: number, links: [boolean, boolean, boolean, boolean]) {
  c.fillStyle = d.color;
  c.fillRect(px, py, size, size);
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
  const url = b ? villageArt(b.art, 1) : d ? villageArt(d.art, 1) : null;
  if (url) return `<img class="thumb" src="${url}" alt="" />`;
  if (d?.road) return `<span class="thumb road" style="background:${d.color}"></span>`;
  return `<span class="thumb" style="background:${(b ?? d)?.color ?? '#ccc'}">${(b ?? d)?.icon ?? ''}</span>`;
}
