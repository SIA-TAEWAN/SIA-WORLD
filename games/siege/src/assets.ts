/**
 * 시아공성전 그림 이름 → 주소 (한 곳, ASSETS.md 표).
 * 영웅 옆모습 · 지역 배경 · 얼굴은 HAPPY WORLD 공용 그림(shared/images, 실행 중 전체 주소).
 * 요괴 · 보스는 시아디펜스 그림(games/defense/public/art/e-*.png · b-*.png)을 복사하지 않고 빌드할 때 가져온다
 * (import.meta.glob ?url — 실행 중 ../defense/ 주소는 배포 모양에 따라 깨진다). 못 읽으면 그리는 쪽이 코드 도형으로 대신한다.
 */
const FOE_ART = import.meta.glob(['../../defense/public/art/e-*.png', '../../defense/public/art/b-*.png'], {
  query: '?url', import: 'default', eager: true,
}) as Record<string, string>;

const pick = (m: Record<string, string>, tail: string): string | null => {
  for (const [k, v] of Object.entries(m)) if (k.endsWith(tail)) return v;
  return null;
};

/**
 * 시아공성전 전용 그림 (SpriteCook 2026-12-17, src/art/*.webp — 만드는 법 art/siege/build.py):
 * 성 castle-a|b|y-0..3 (480×600, 성문이 오른쪽) · 단지 jar-1..5 · 북 drum · 번개 bolt-1..3 · 성문 부적 seal · 카드 틀 card-frame(CSS) ·
 * 요괴 · 보스 옆모습 side/e-<id> · side/b-<id> (오른쪽 보기) · 투사체 p-<name> · 땅 띠 ground-<지역> (2026-12-18, art/siege/build2.py). 못 읽으면 그리는 쪽이 예전 코드 그림 / 앞모습으로 대신한다.
 */
const OWN_ART = import.meta.glob(['./art/*.webp', './art/side/*.webp'], {
  query: '?url', import: 'default', eager: true,
}) as Record<string, string>;
/** 전용 그림 주소 (이름 = art/ 아래 경로, 확장자 없이). 없으면 null */
export const artUrl = (name: string): string | null => pick(OWN_ART, `/art/${name}.webp`);
/** 싸움터의 요괴 · 보스: 옆모습 그림, 없으면 앞모습 */
export const foeSideUrl = (id: string, boss: boolean): string | null =>
  artUrl(`side/${boss ? 'b' : 'e'}-${id}`) ?? foeUrl(id, boss);

/** 요괴(e-<id>) · 보스(b-<id>) 앞모습 그림 (도감 · 출전 준비 · 지도) */
export const foeUrl = (id: string, boss: boolean): string | null => pick(FOE_ART, `/${boss ? 'b' : 'e'}-${id}.png`);

/** HAPPY WORLD 최상위 (games/siege/ 에서 두 단계 위) */
const worldRoot = () => new URL('../../', document.baseURI);
export const faceUrl = (id: string) => new URL(`shared/images/zodiac/face/${id}.png`, worldRoot()).href;
/** pixelfx 효과 그림 (shared/images/pixelfx, 실행 중 주소) */
export const pfxUrl = (name: string) => new URL(`shared/images/pixelfx/${name}.webp`, worldRoot()).href;
export const fullUrl = (id: string) => new URL(`shared/images/zodiac/full/${id}.png`, worldRoot()).href;
/** 옆모습 동작 시트 (960×384, 192px 칸 5×2, 오른쪽 보기) */
export const sideUrl = (id: string) => new URL(`shared/images/side/${id}.png`, worldRoot()).href;
/** 지역 배경 r01~r12 (1920×960, 좌우가 이어짐, 아래 약 20 % 는 땅 띠) */
export const regionUrl = (bg: string) => new URL(`shared/images/regions/${bg}.webp`, worldRoot()).href;

// ---------- 불러오기 ----------

const cache = new Map<string, HTMLImageElement | null>();
/** 그림 하나 (아직이면 null) */
export function img(url: string | null): HTMLImageElement | null {
  if (!url) return null;
  const c = cache.get(url);
  if (c !== undefined) return c && c.complete && c.naturalWidth ? c : null;
  const el = new Image();
  el.decoding = 'async';
  cache.set(url, el);
  el.onerror = () => cache.set(url, null);
  el.src = url;
  return null;
}
/** 그 그림은 읽지 못했다 (주소 없음 포함). 아직 부르지 않았거나 받는 중이면 false */
export const imgFailed = (url: string | null): boolean => !url || cache.get(url) === null;
export const preload = (urls: (string | null)[]) => urls.forEach((u) => img(u));

// ---------- 그림 아래 빈칸 ----------

const padCache = new WeakMap<HTMLImageElement, number>();
/**
 * 그림 아래쪽 투명한 줄의 비율 (0..1). 디펜스 요괴·보스 그림은 발밑에 빈칸이 있어
 * (e-* 약 5 %, 보스 11~16 %) 그대로 그리면 발이 그림자 위로 뜬다 — 그만큼 내려 그린다.
 * 그림마다 한 번만 재고, 읽을 수 없으면 0.
 */
export function bottomPad(im: HTMLImageElement): number {
  const got = padCache.get(im);
  if (got !== undefined) return got;
  let pad = 0;
  try {
    const w = Math.min(128, im.naturalWidth);
    const h = Math.max(1, Math.round((im.naturalHeight * w) / im.naturalWidth));
    const cv = document.createElement('canvas');
    cv.width = w;
    cv.height = h;
    const g = cv.getContext('2d', { willReadFrequently: true });
    if (g) {
      g.drawImage(im, 0, 0, w, h);
      const d = g.getImageData(0, 0, w, h).data;
      let row = h - 1;
      scan: for (; row >= 0; row--) for (let x = 0; x < w; x++) if (d[(row * w + x) * 4 + 3] > 40) break scan;
      pad = row < 0 ? 0 : (h - 1 - row) / h;
    }
  } catch {
    pad = 0;
  }
  padCache.set(im, pad);
  return pad;
}

const frontCache = new WeakMap<HTMLImageElement, number>();
/**
 * 그림 오른쪽(성문 쪽) 빈칸의 비율 (0..1). 성 그림은 부서짐 단계마다 폭이 달라(요괴 성 3 · 4단계는 훨씬 좁다)
 * 판 가운데에 맞춰 그리면 단계가 바뀔 때 성문이 옆으로 튄다 — 멀쩡한 성과 앞쪽 끝을 맞추는 데 쓴다.
 * 튀어나온 돌 조각 몇 개는 세지 않는다 (세로 줄의 6 % 이상이 칠해진 줄부터). 읽을 수 없으면 0.
 */
export function frontPad(im: HTMLImageElement): number {
  const got = frontCache.get(im);
  if (got !== undefined) return got;
  let pad = 0;
  try {
    const w = Math.min(160, im.naturalWidth);
    const h = Math.max(1, Math.round((im.naturalHeight * w) / im.naturalWidth));
    const cv = document.createElement('canvas');
    cv.width = w;
    cv.height = h;
    const g = cv.getContext('2d', { willReadFrequently: true });
    if (g) {
      g.drawImage(im, 0, 0, w, h);
      const d = g.getImageData(0, 0, w, h).data;
      const need = Math.max(2, Math.round(h * 0.06));
      let col = w - 1;
      for (; col >= 0; col--) {
        let n = 0;
        for (let y = 0; y < h; y++) if (d[(y * w + col) * 4 + 3] > 40) n++;
        if (n >= need) break;
      }
      pad = col < 0 ? 0 : (w - 1 - col) / w;
    }
  } catch {
    pad = 0;
  }
  frontCache.set(im, pad);
  return pad;
}
