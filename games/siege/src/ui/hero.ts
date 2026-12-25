/**
 * 캐릭터 그림: HAPPY WORLD 공용 옆모습 동작 시트 (shared/images/side/<id>.png, 960×384, 192px 칸 5×2, 오른쪽 보기).
 * 1줄 = 서기 · 달리기1~4, 2줄 = 오름 · 내림 · 아야 · 공격(빈손) · 매달리기.
 * 땅 자세는 칸 안 발끝이 y=186 (BASE), 서 있는 키 168 (닭 152 · 뱀 151 — 그대로 작게 둔다). 매달리기는 손이 칸 맨 위(y≈3).
 * 가로는 알파 무게중심이 칸 가운데(96). 시트를 못 읽으면 전신 그림 한 장(shared/images/zodiac/full) → 그것도 없으면 동그란 몸.
 */
import { fullUrl, img, imgFailed, sideUrl } from '../assets.ts';

const CELL = 192;
/** 땅 자세의 발끝 (칸 안 y) */
const BASE = 186;
/** 서 있는 키 (칸 px) — 화면 키 h 가 이 키가 되게 줄인다 */
const STAND = 168;
/** 매달리기 칸에서 손 (칸 안 y) */
export const HANG_Y = 3;
/**
 * 매달리기 칸만 더 크게 그릴 캐릭터 (손 = 덩굴 끝 기준이라 잡은 곳은 그대로): 뱀은 꼬리 고리 + 머리 아래 자세가 가늘어 잘 안 보이고,
 * 닭은 몸이 작게 그려져 있다 (서 있는 키 152).
 */
export const HANG_SCALE: Record<string, number> = { snake: 1.4, rooster: 1.1 };

export const FRAME = {
  idle: 0, run1: 1, run2: 2, run3: 3, run4: 4,
  jumpUp: 5, jumpDown: 6, hurt: 7, attack: 8, hang: 9,
} as const;

export interface HeroArt { sheet: HTMLImageElement | null; full: HTMLImageElement | null }

const arts = new Map<string, HeroArt>();
/**
 * 유닛마다 프레임마다 부른다 → 캐릭터마다 한 개를 두고 돌려쓴다 (예전엔 부를 때마다 새로 만들었다).
 * 전신 그림(약 70 KB)은 동작 시트를 못 읽었을 때만 받는다 — 예전엔 쓰지도 않을 전신 그림을 캐릭터마다 받았다.
 */
export function heroArt(id: string): HeroArt {
  let a = arts.get(id);
  if (!a) arts.set(id, (a = { sheet: null, full: null }));
  if (!a.sheet) {
    const url = sideUrl(id);
    a.sheet = img(url);
    if (!a.sheet && !a.full && imgFailed(url)) a.full = img(fullUrl(id));
  }
  return a;
}

/**
 * 캐릭터 한 장: (fx, fy) = 기준점 (보통 발 가운데, anchorY 를 주면 칸 안 그 높이), h = 서 있는 키(px), frame 0~9 (FRAME), face 1 | -1.
 * sx · sy 늘이기, rot 회전(라디안, 기준점에서 pivot × h 만큼 위를 중심으로: 0 발 · 0.5 몸 가운데 · 1 머리)
 */
export function drawHero(
  ctx: CanvasRenderingContext2D, art: HeroArt, fx: number, fy: number, h: number, frame: number, face: number,
  o: { sx?: number; sy?: number; rot?: number; pivot?: number; alpha?: number; anchorY?: number } = {},
): void {
  const sx = o.sx ?? 1, sy = o.sy ?? 1, rot = o.rot ?? 0, pivot = o.pivot ?? 0;
  ctx.save();
  if (o.alpha != null) ctx.globalAlpha *= o.alpha;
  if (art.sheet) {
    const k = h / STAND;
    const f = Math.max(0, Math.min(9, frame | 0));
    ctx.translate(fx, fy - pivot * h * sy);
    if (rot) ctx.rotate(rot);
    ctx.scale(face * sx * k, sy * k);
    const ay = o.anchorY ?? BASE;
    ctx.drawImage(art.sheet, (f % 5) * CELL, Math.floor(f / 5) * CELL, CELL, CELL, -CELL / 2, -ay + pivot * h / k, CELL, CELL);
  } else if (art.full) {
    const w = (art.full.naturalWidth / art.full.naturalHeight) * h;
    // 매달리기처럼 위를 기준으로 그릴 때는 그림 머리를 기준점에
    const down = o.anchorY != null && o.anchorY < BASE / 2 ? h : 0;
    ctx.translate(fx, fy - pivot * h * sy);
    if (rot) ctx.rotate(rot);
    ctx.scale(face * sx, sy);
    ctx.drawImage(art.full, -w / 2, -h + pivot * h + down, w, h);
  } else {
    // 그림이 아직 없을 때: 동그란 몸
    const down = o.anchorY != null && o.anchorY < BASE / 2 ? h : 0;
    ctx.translate(fx, fy - pivot * h * sy);
    if (rot) ctx.rotate(rot);
    ctx.scale(sx, sy);
    ctx.fillStyle = '#FFE066';
    ctx.strokeStyle = '#2A1A10';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.ellipse(0, -h / 2 + pivot * h + down, h * 0.36, h / 2, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }
  ctx.restore();
}
