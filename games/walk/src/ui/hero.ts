/**
 * 캐릭터 그림: 시아열두길 대원 시트의 옆모습 줄 (192px 칸 5개: 걷기 0~2 · 팔 뻗기 3 · 몸 말기 4).
 * 칸마다 그림이 있는 상자를 한 번 재 두고(발 위치 · 가운데) 발이 땅에 닿게 그린다. 시트를 못 읽으면 전신 그림 한 장(shared/images/zodiac/full)으로.
 */
import { fullUrl, heroUrl, img } from '../assets.ts';

const CELL = 192;
const ROW = 1;
interface Box { x0: number; y0: number; x1: number; y1: number }
export interface HeroArt { sheet: HTMLImageElement | null; full: HTMLImageElement | null; boxes: Box[] | null }

const measured = new Map<HTMLImageElement, Box[]>();
function measure(sheet: HTMLImageElement): Box[] {
  const got = measured.get(sheet);
  if (got) return got;
  const boxes: Box[] = [];
  try {
    const c = document.createElement('canvas');
    c.width = CELL * 5;
    c.height = CELL;
    const x = c.getContext('2d', { willReadFrequently: true })!;
    x.drawImage(sheet, 0, ROW * CELL, CELL * 5, CELL, 0, 0, CELL * 5, CELL);
    const d = x.getImageData(0, 0, CELL * 5, CELL).data;
    for (let f = 0; f < 5; f++) {
      let x0 = CELL, y0 = CELL, x1 = 0, y1 = 0;
      for (let yy = 0; yy < CELL; yy++) {
        for (let xx = 0; xx < CELL; xx++) {
          if (d[(yy * CELL * 5 + f * CELL + xx) * 4 + 3] > 60) {
            if (xx < x0) x0 = xx;
            if (xx > x1) x1 = xx;
            if (yy < y0) y0 = yy;
            if (yy > y1) y1 = yy;
          }
        }
      }
      boxes.push(x1 > x0 ? { x0, y0, x1, y1 } : { x0: 20, y0: 20, x1: 172, y1: 180 });
    }
  } catch {
    for (let f = 0; f < 5; f++) boxes.push({ x0: 20, y0: 20, x1: 172, y1: 180 });
  }
  measured.set(sheet, boxes);
  return boxes;
}

export function heroArt(id: string): HeroArt {
  const sheet = img(heroUrl(id));
  const full = img(fullUrl(id));
  return { sheet, full, boxes: sheet ? measure(sheet) : null };
}

/**
 * 캐릭터 한 장: (fx, fy) = 발 가운데, h = 서 있는 키(px), frame 0~4, face 1 | -1.
 * sx · sy 늘이기, rot 회전(라디안, 발 기준이 아니라 pivotY 기준: 0 발 · 1 머리)
 */
export function drawHero(
  ctx: CanvasRenderingContext2D, art: HeroArt, fx: number, fy: number, h: number, frame: number, face: number,
  o: { sx?: number; sy?: number; rot?: number; pivot?: number; alpha?: number; silhouette?: boolean } = {},
): void {
  const sx = o.sx ?? 1, sy = o.sy ?? 1, rot = o.rot ?? 0, pivot = o.pivot ?? 0;
  ctx.save();
  if (o.alpha != null) ctx.globalAlpha *= o.alpha;
  if (art.sheet && art.boxes) {
    const b0 = art.boxes[0];
    const b = art.boxes[frame] ?? b0;
    const k = h / (b0.y1 - b0.y0);
    const cx = (b0.x0 + b0.x1) / 2;
    const py = fy - pivot * h * sy;
    ctx.translate(fx, py);
    if (rot) ctx.rotate(rot);
    ctx.scale(face * sx * k, sy * k);
    // 발(그림 아래 끝)이 (0, pivot 높이) 에 오게
    const dy = pivot * h / k;
    ctx.drawImage(art.sheet, frame * CELL, ROW * CELL, CELL, CELL, -cx, -b.y1 + dy, CELL, CELL);
  } else if (art.full) {
    const w = (art.full.naturalWidth / art.full.naturalHeight) * h;
    ctx.translate(fx, fy - pivot * h * sy);
    if (rot) ctx.rotate(rot);
    ctx.scale(face * sx, sy);
    ctx.drawImage(art.full, -w / 2, -h + pivot * h, w, h);
  } else {
    // 그림이 아직 없을 때: 동그란 몸
    ctx.translate(fx, fy - pivot * h * sy);
    if (rot) ctx.rotate(rot);
    ctx.scale(sx, sy);
    ctx.fillStyle = '#FFE066';
    ctx.strokeStyle = '#2A1A10';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.ellipse(0, -h / 2 + pivot * h, h * 0.36, h / 2, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }
  ctx.restore();
}
