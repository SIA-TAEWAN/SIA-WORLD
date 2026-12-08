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

/** 요괴(e-<id>) · 보스(b-<id>) 앞모습 그림 */
export const foeUrl = (id: string, boss: boolean): string | null => pick(FOE_ART, `/${boss ? 'b' : 'e'}-${id}.png`);

/** HAPPY WORLD 최상위 (games/siege/ 에서 두 단계 위) */
const worldRoot = () => new URL('../../', document.baseURI);
export const faceUrl = (id: string) => new URL(`shared/images/zodiac/face/${id}.png`, worldRoot()).href;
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
export const preload = (urls: (string | null)[]) => urls.forEach((u) => img(u));
