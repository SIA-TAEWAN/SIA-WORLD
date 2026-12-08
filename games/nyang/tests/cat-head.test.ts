import { readFileSync } from 'node:fs';
import { inflateSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { POSE_ART } from '../src/data/poses.gen';
import { ART_TOP, HEAD_SIDE } from '../src/ui/cat';

/** 8비트 RGBA PNG 의 알파가 40 넘는 맨 위 줄 (작은 PNG 풀기 — 필터 0 ~ 4) */
function topRow(file: URL): number {
  const buf = readFileSync(file);
  let p = 8;
  let w = 0;
  let h = 0;
  let depth = 0;
  let type = 0;
  const idat: Buffer[] = [];
  while (p < buf.length) {
    const len = buf.readUInt32BE(p);
    const kind = buf.toString('latin1', p + 4, p + 8);
    const data = buf.subarray(p + 8, p + 8 + len);
    if (kind === 'IHDR') {
      w = data.readUInt32BE(0);
      h = data.readUInt32BE(4);
      depth = data[8];
      type = data[9];
    } else if (kind === 'IDAT') idat.push(data);
    p += 12 + len;
  }
  expect([depth, type]).toEqual([8, 6]);
  const raw = inflateSync(Buffer.concat(idat));
  const bpp = 4;
  const stride = w * bpp;
  const prev = new Uint8Array(stride);
  const cur = new Uint8Array(stride);
  for (let y = 0; y < h; y++) {
    const f = raw[y * (stride + 1)];
    const line = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1));
    for (let i = 0; i < stride; i++) {
      const a = i >= bpp ? cur[i - bpp] : 0;
      const b = prev[i];
      const c = i >= bpp ? prev[i - bpp] : 0;
      let v = line[i];
      if (f === 1) v += a;
      else if (f === 2) v += b;
      else if (f === 3) v += (a + b) >> 1;
      else if (f === 4) {
        const pp = a + b - c;
        const pa = Math.abs(pp - a);
        const pb = Math.abs(pp - b);
        const pc = Math.abs(pp - c);
        v += pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
      }
      cur[i] = v & 255;
    }
    for (let x = 0; x < w; x++) if (cur[x * 4 + 3] > 40) return y;
    prev.set(cur);
  }
  return h;
}

describe('말풍선 · 💢 기준: 자세 그림의 머리 꼭대기', () => {
  it('ART_TOP 이 모든 자세 그림의 맨 위 불투명 줄과 같다 (그림을 다시 만들면 고친다)', () => {
    for (const art of Object.keys(POSE_ART) as (keyof typeof POSE_ART)[]) {
      const top = topRow(new URL(`../art/cat/${art}.png`, import.meta.url));
      expect([art, ART_TOP[art]]).toEqual([art, top]);
      expect(top).toBeLessThan(POSE_ART[art].fy);
    }
  });
});

describe('옆모습 자세의 머리 자리 (HEAD_SIDE)', () => {
  it('있는 자세 그림이고, 머리는 그림 안 · 발 기준점보다 위', () => {
    for (const [art, h] of Object.entries(HEAD_SIDE) as [keyof typeof POSE_ART, { dx: number; top: number }][]) {
      const m = POSE_ART[art];
      expect(m, art).toBeTruthy();
      expect(h.top, art).toBeGreaterThanOrEqual(ART_TOP[art]);
      expect(h.top, art).toBeLessThan(m.fy);
      expect(m.fx + h.dx, art).toBeGreaterThan(0);
      expect(m.fx + h.dx, art).toBeLessThan(m.w);
    }
  });
});

describe('사이트용 자세 그림 (public/art/cat/*.webp)', () => {
  it('모든 자세가 무손실 WebP 로 있고 크기가 POSE_ART · art/cat/*.png 와 같다', () => {
    for (const art of Object.keys(POSE_ART) as (keyof typeof POSE_ART)[]) {
      const b = readFileSync(new URL(`../public/art/cat/${art}.webp`, import.meta.url));
      // RIFF … WEBP · VP8L(무손실) · 서명 0x2f 뒤 14비트씩 (너비 - 1) · (높이 - 1)
      expect([art, b.toString('latin1', 0, 4), b.toString('latin1', 8, 16), b[20]]).toEqual([art, 'RIFF', 'WEBPVP8L', 0x2f]);
      const bits = b.readUInt32LE(21);
      const w = (bits & 0x3fff) + 1;
      const h = ((bits >>> 14) & 0x3fff) + 1;
      const png = readFileSync(new URL(`../art/cat/${art}.png`, import.meta.url));
      expect([art, w, h]).toEqual([art, POSE_ART[art].w, POSE_ART[art].h]);
      expect([art, png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([art, w, h]);
    }
  });
});
