/**
 * 시아대전 그림 이름 → 주소 (한 곳). 나중에 SpriteCook 그림으로 바꿀 때는 파일을 넣고 여기 주소만 바꾼다 (ASSETS.md 표).
 * 다른 게임의 public/art 를 복사하지 않고 빌드할 때 가져온다 (import.meta.glob ?url).
 * 그림을 못 읽으면 그리는 쪽(ui/draw.ts)이 코드 도형으로 대신한다. 대포 · 포탄 · 총알 · 열차 · 요새 벽 · 진영 색 띠는 처음부터 코드 그림.
 */
const HEROES = import.meta.glob('../../twelve/public/art/hero-*.png', { query: '?url', import: 'default', eager: true }) as Record<string, string>;
const BGS = import.meta.glob(
  ['../../tank/public/bg/valley.jpg', '../../tank/public/bg/target.jpg', '../../tank/public/bg/sky.jpg', '../../finger/public/art/bg-bamboo.png', '../../finger/public/art/bg-palace.png'],
  { query: '?url', import: 'default', eager: true },
) as Record<string, string>;

const pick = (m: Record<string, string>, tail: string): string | null => {
  for (const [k, v] of Object.entries(m)) if (k.endsWith(tail)) return v;
  return null;
};

/** 캐릭터 동작 시트 (시아열두길 대원 시트: 5칸 × 3줄, 192px 칸. 첫 줄 = 앞모습, 둘째 줄 = 오른쪽 옆모습 걷기 0~2 · 팔 뻗기 3 · 몸 말기 4) */
export const heroUrl = (id: string): string | null => pick(HEROES, `/hero-${id}.png`);
export const HERO_CELL = 192;

/** 배경: 전장(지형별) · 지도 · 요새 */
export type BgArt = 'field' | 'mountain' | 'forest' | 'river' | 'sky' | 'fort';
const BG_FILE: Record<BgArt, string> = {
  field: '/tank/public/bg/target.jpg', mountain: '/tank/public/bg/valley.jpg', forest: '/finger/public/art/bg-bamboo.png',
  river: '/tank/public/bg/valley.jpg', sky: '/tank/public/bg/sky.jpg', fort: '/finger/public/art/bg-palace.png',
};
export const bgUrl = (k: BgArt): string | null => pick(BGS, BG_FILE[k]);

// ---------- 불러오기 ----------

const cache = new Map<string, HTMLImageElement | null>();
/** 그림 하나 (아직이거나 못 읽으면 null → 코드 그림) */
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
export const preload = (urls: (string | null)[]) => urls.forEach(u => img(u));

/** SIA WORLD 공용 캐릭터 그림 (shared/images, 실행 중 주소 — 로비와 같은 파일, 메뉴 화면 DOM 용) */
const worldRoot = () => new URL('../../', document.baseURI);
export const fullUrl = (id: string) => new URL(`shared/images/zodiac/full/${id}.png`, worldRoot()).href;
export const faceUrl = (id: string) => new URL(`shared/images/zodiac/face/${id}.png`, worldRoot()).href;
