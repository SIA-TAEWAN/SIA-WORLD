/**
 * 시아산책 그림 이름 → 주소 (한 곳, ASSETS.md 표).
 * 캐릭터 옆모습 · 지역 배경 · 친구 얼굴은 HAPPY WORLD 공용 그림(shared/images, 실행 중 전체 주소)이다.
 * 요괴 · 소품은 다른 게임의 public/art 를 복사하지 않고 빌드할 때 가져온다 (import.meta.glob ?url — 실행 중 ../other/ 주소는 배포 모양에 따라 깨진다).
 * 그림을 못 읽으면 그리는 쪽이 코드 도형으로 대신한다.
 */
const YOKAI = import.meta.glob(
  ['../../twelve/public/art/e-wisp.png', '../../twelve/public/art/e-imp.png', '../../twelve/public/art/e-spirit.png', '../../twelve/public/art/e-fox.png',
    '../../twelve/public/art/e-bamboo.png', '../../twelve/public/art/e-water.png', '../../twelve/public/art/e-skeleton.png', '../../twelve/public/art/e-club.png',
    '../../twelve/public/art/e-toad.png', '../../twelve/public/art/e-shade.png', '../../twelve/public/art/e-acorn.png', '../../twelve/public/art/e-bomber.png'],
  { query: '?url', import: 'default', eager: true },
) as Record<string, string>;
const PROPS = import.meta.glob(
  ['../../running/public/art/flag.png', '../../running/public/art/log.png', '../../defense/public/art/fx-bell.png', '../../ace/public/art/item-clock.png',
    '../../bubble/public/art/food-pouch.png', '../../bubble/public/art/food-treasure.png'],
  { query: '?url', import: 'default', eager: true },
) as Record<string, string>;

/** 땅 장식 (시아열두길 장식 시트 deco-r01~r12: 4×4 · 칸 128px, 앞 8칸 = 작은 바닥 장식) */
const DECO = import.meta.glob('../../twelve/public/art/deco-r*.png', { query: '?url', import: 'default', eager: true }) as Record<string, string>;
export const decoUrl = (sheet: number): string | null => pick(DECO, `/deco-r${String(sheet).padStart(2, '0')}.png`);
export const DECO_CELL = 128;

const pick = (m: Record<string, string>, tail: string): string | null => {
  for (const [k, v] of Object.entries(m)) if (k.endsWith(tail)) return v;
  return null;
};

/** 꼬마 요괴 (시아열두길 잡몹 그림) */
export type YokaiArt = 'wisp' | 'imp' | 'spirit' | 'fox' | 'bamboo' | 'water' | 'skeleton' | 'club' | 'toad' | 'shade' | 'acorn' | 'bomber';
export const yokaiUrl = (k: YokaiArt): string | null => pick(YOKAI, `/e-${k}.png`);

/**
 * 소품: 결승 깃발 · 굴러오는 통나무(마구리) · 방울 · 모래시계(시계) · 주머니 · 금주머니(보글 복주머니 · 보물상자)
 * 그림 크기: pouch / treasure 96×96 (그리는 쪽이 비율을 맞춘다)
 */
export type PropArt = 'goalFlag' | 'log' | 'bell' | 'clock' | 'pouch' | 'treasure';
const PROP_FILE: Record<PropArt, string> = {
  goalFlag: '/running/public/art/flag.png', log: '/running/public/art/log.png', bell: '/defense/public/art/fx-bell.png', clock: '/ace/public/art/item-clock.png',
  pouch: '/bubble/public/art/food-pouch.png', treasure: '/bubble/public/art/food-treasure.png',
};
export const propUrl = (k: PropArt): string | null => pick(PROPS, PROP_FILE[k]);

/**
 * 시아산책 소품 (이 게임의 public/art/, SpriteCook — games/walk/spritecook-assets.json): 튕기는 북 · 밟힌 북 · 덩굴 걸이 가지 ·
 * 돌 발판 · 돌 기둥 · 뗏목 · 낮은 / 높은 나무 울타리 · 공. 실행 중 전체 주소 (base './' 에서도 맞게)
 */
export type WalkArt = 'drum' | 'drum-hit' | 'vine-anchor' | 'plat-stone' | 'plat-pillar' | 'plat-raft' | 'fence-low' | 'fence-high' | 'ball'
  | 'plat-cloud' | 'plat-plank' | 'goal-arch' | 'goal-flag' | 'checkpoint' | 'checkpoint-on' | 'mound' | 'mound-basket'
  | 'fence-bamboo-low' | 'fence-bamboo-high' | 'fence-stone-low' | 'fence-stone-high'
  | 'ground-grass' | 'ground-grass-edge' | 'ground-stone' | 'ground-stone-edge' | 'ground-plaza' | 'ground-plaza-edge'
  | 'ground-cloud' | 'ground-cloud-edge' | 'ground-roof' | 'ground-roof-edge';
/**
 * 땅 타일 (256×128, 좌우 이어짐) + 오른쪽 둑 (왼쪽 둑은 오른쪽 절반을 통째로 뒤집어 그림): 밟는 선 y (타일 px) · 그릴 배율 · 타일 아래를 채울 색
 */
export const GROUND_ART: Record<'grass' | 'stone' | 'plaza' | 'cloud' | 'roof', { tile: WalkArt; edge: WalkArt; surf: number; k: number; fill: string }> = {
  grass: { tile: 'ground-grass', edge: 'ground-grass-edge', surf: 8, k: 0.75, fill: '#894A20' },
  stone: { tile: 'ground-stone', edge: 'ground-stone-edge', surf: 2, k: 0.75, fill: '#545959' },
  plaza: { tile: 'ground-plaza', edge: 'ground-plaza-edge', surf: 1, k: 0.75, fill: '#A15926' },
  cloud: { tile: 'ground-cloud', edge: 'ground-cloud-edge', surf: 5, k: 0.6, fill: '#C9DCEF' },
  roof: { tile: 'ground-roof', edge: 'ground-roof-edge', surf: 18, k: 0.75, fill: '#854719' },
};
export const walkArt = (k: WalkArt): string => new URL(`art/${k}.webp`, document.baseURI).href;
/** 덩굴 걸이 그림에서 덩굴이 매달리는 곳 (그림 크기에 대한 비율) */
export const VINE_KNOT = { x: 0.455, y: 0.8 };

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

/** HAPPY WORLD 공용 그림 (shared/images, 실행 중 주소 — 로비와 같은 파일) */
const worldRoot = () => new URL('../../', document.baseURI);
export const fullUrl = (id: string) => new URL(`shared/images/zodiac/full/${id}.webp`, worldRoot()).href;
export const faceUrl = (id: string) => new URL(`shared/images/zodiac/face/${id}.webp`, worldRoot()).href;
/** 옆모습 동작 시트 (960×384, 192px 칸 5×2, 오른쪽 보기 — 시아보글 · 시아대전과 같은 그림, `hero.ts` 의 FRAME) */
export const sideUrl = (id: string) => new URL(`shared/images/side/${id}.png`, worldRoot()).href;
/** 지역 배경 r01~r12 (1920×960, 좌우가 이어짐, 아래 약 20% 는 땅 색 띠 — `regions.ts` 의 horizon 에서 자른다) */
export const regionUrl = (region: number) => new URL(`shared/images/regions/r${String(region).padStart(2, '0')}.webp`, worldRoot()).href;
export const pfxUrl = (name: string) => new URL(`shared/images/pixelfx/${name}.webp`, worldRoot()).href;
