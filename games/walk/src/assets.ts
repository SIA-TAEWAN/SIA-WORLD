/**
 * 시아산책 그림 이름 → 주소 (한 곳). 나중에 SpriteCook 그림으로 바꿀 때는 파일을 넣고 여기 주소만 바꾼다 (ASSETS.md 표).
 * 다른 게임의 public/art 를 복사하지 않고 빌드할 때 가져온다 (import.meta.glob ?url — 실행 중 ../other/ 주소는 배포 모양에 따라 깨진다).
 * 그림을 못 읽으면 그리는 쪽이 코드 도형으로 대신한다.
 */
const HEROES = import.meta.glob('../../twelve/public/art/hero-*.png', { query: '?url', import: 'default', eager: true }) as Record<string, string>;
const YOKAI = import.meta.glob(
  ['../../twelve/public/art/e-wisp.png', '../../twelve/public/art/e-imp.png', '../../twelve/public/art/e-spirit.png', '../../twelve/public/art/e-fox.png',
    '../../twelve/public/art/e-bamboo.png', '../../twelve/public/art/e-water.png', '../../twelve/public/art/e-skeleton.png', '../../twelve/public/art/e-club.png',
    '../../twelve/public/art/e-toad.png', '../../twelve/public/art/e-shade.png', '../../twelve/public/art/e-acorn.png', '../../twelve/public/art/e-bomber.png'],
  { query: '?url', import: 'default', eager: true },
) as Record<string, string>;
const BGS = import.meta.glob(
  ['../../tank/public/bg/target.jpg', '../../tank/public/bg/valley.jpg', '../../tank/public/bg/ledge.jpg', '../../tank/public/bg/sky.jpg',
    '../../volleyball/public/art/bg-0.webp', '../../volleyball/public/art/bg-1.webp', '../../volleyball/public/art/bg-2.webp',
    '../../finger/public/art/bg-bamboo.png', '../../finger/public/art/bg-tower.png', '../../pang/public/art/maps/ch01.webp'],
  { query: '?url', import: 'default', eager: true },
) as Record<string, string>;
const PROPS = import.meta.glob(
  ['../../running/public/art/flag.png', '../../running/public/art/log.png', '../../defense/public/art/fx-bell.png', '../../ace/public/art/item-clock.png'],
  { query: '?url', import: 'default', eager: true },
) as Record<string, string>;

const pick = (m: Record<string, string>, tail: string): string | null => {
  for (const [k, v] of Object.entries(m)) if (k.endsWith(tail)) return v;
  return null;
};

/** 캐릭터 동작 시트 (시아열두길 대원 시트: 5칸 × 3줄, 192px 칸. 둘째 줄 = 오른쪽 옆모습 걷기 0~2 · 팔 뻗기 3 · 몸 말기 4) */
export const heroUrl = (id: string): string | null => pick(HEROES, `/hero-${id}.png`);

/** 꼬마 요괴 (시아열두길 잡몹 그림) */
export type YokaiArt = 'wisp' | 'imp' | 'spirit' | 'fox' | 'bamboo' | 'water' | 'skeleton' | 'club' | 'toad' | 'shade' | 'acorn' | 'bomber';
export const yokaiUrl = (k: YokaiArt): string | null => pick(YOKAI, `/e-${k}.png`);

/** 지역 배경 (다른 게임 배경 + 색 필터) */
export type BgArt = 'target' | 'valley' | 'ledge' | 'sky' | 'vb0' | 'vb1' | 'vb2' | 'bamboo' | 'tower' | 'garden';
const BG_FILE: Record<BgArt, string> = {
  target: '/tank/public/bg/target.jpg', valley: '/tank/public/bg/valley.jpg', ledge: '/tank/public/bg/ledge.jpg', sky: '/tank/public/bg/sky.jpg',
  vb0: '/volleyball/public/art/bg-0.webp', vb1: '/volleyball/public/art/bg-1.webp', vb2: '/volleyball/public/art/bg-2.webp',
  bamboo: '/finger/public/art/bg-bamboo.png', tower: '/finger/public/art/bg-tower.png', garden: '/pang/public/art/maps/ch01.webp',
};
export const bgUrl = (k: BgArt): string | null => pick(BGS, BG_FILE[k]);
/** 배경에서 쓸 부분 (그림 크기에 대한 비율: 왼쪽 위 x, y, 폭, 높이). 세로 그림(배구)은 아래쪽 띠만 (축제 광장은 오른쪽 달을 빼서 이어 붙일 때 달이 둘 되지 않게) */
export const BG_CROP: Partial<Record<BgArt, [number, number, number, number]>> = {
  vb0: [0, 0.52, 1, 0.48], vb1: [0, 0.52, 1, 0.48], vb2: [0, 0, 0.82, 0.62],
};

/** 소품: 결승 깃발 · 굴러오는 통나무(마구리) · 방울 · 모래시계(시계) */
export type PropArt = 'goalFlag' | 'log' | 'bell' | 'clock';
const PROP_FILE: Record<PropArt, string> = { goalFlag: '/running/public/art/flag.png', log: '/running/public/art/log.png', bell: '/defense/public/art/fx-bell.png', clock: '/ace/public/art/item-clock.png' };
export const propUrl = (k: PropArt): string | null => pick(PROPS, PROP_FILE[k]);

// ---------- 불러오기 ----------

const cache = new Map<string, HTMLImageElement | null>();
const waiters = new Set<() => void>();
/** 그림 하나 (아직이면 null, 다 읽으면 onArt 콜백) */
export function img(url: string | null): HTMLImageElement | null {
  if (!url) return null;
  const c = cache.get(url);
  if (c !== undefined) return c && c.complete && c.naturalWidth ? c : null;
  const el = new Image();
  el.decoding = 'async';
  cache.set(url, el);
  el.onload = () => { for (const w of waiters) w(); };
  el.onerror = () => cache.set(url, null);
  el.src = url;
  return null;
}
/** 그림이 새로 읽힐 때마다 */
export function onArt(cb: () => void): () => void {
  waiters.add(cb);
  return () => waiters.delete(cb);
}
/** 미리 읽기 */
export const preload = (urls: (string | null)[]) => urls.forEach(u => img(u));

/** SIA WORLD 공용 그림 (shared/images, 실행 중 주소 — 로비와 같은 파일) */
const worldRoot = () => new URL('../../', document.baseURI);
export const fullUrl = (id: string) => new URL(`shared/images/zodiac/full/${id}.png`, worldRoot()).href;
export const faceUrl = (id: string) => new URL(`shared/images/zodiac/face/${id}.png`, worldRoot()).href;
