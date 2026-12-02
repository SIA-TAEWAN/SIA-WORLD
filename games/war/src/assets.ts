/**
 * 시아대전 그림 이름 → 주소 (한 곳). 표는 ASSETS.md.
 * - 캐릭터 옆모습 동작 시트 · 지역 배경: SIA WORLD 공용 `shared/images/side|regions` (실행 중 주소 — 로비 · 보글 · 산책과 같은 파일)
 * - 시아대전 소품 (말 · 대포 · 요새 · 열차): 이 게임의 `public/art/` (SpriteCook, art/spritecook/pack/war 에서 복사)
 * - 지도 위 장군 얼굴만 시아열두길 `hero-*.png` 앞모습 (빌드 때 가져옴, 복사하지 않음)
 * 그림을 못 읽으면 그리는 쪽(ui/*.ts)이 코드 도형으로 대신한다.
 */
const HEROES = import.meta.glob('../../twelve/public/art/hero-*.png', { query: '?url', import: 'default', eager: true }) as Record<string, string>;

const pick = (m: Record<string, string>, tail: string): string | null => {
  for (const [k, v] of Object.entries(m)) if (k.endsWith(tail)) return v;
  return null;
};

/** 지도 말 (시아열두길 대원 시트: 5칸 × 3줄, 192px 칸. 첫 줄 = 앞모습) */
export const heroUrl = (id: string): string | null => pick(HEROES, `/hero-${id}.png`);
export const HERO_CELL = 192;

/** SIA WORLD 최상위 (shared/ 가 있는 곳, 실행 중 주소) */
const worldRoot = () => new URL('../../', document.baseURI);
/** 이 게임 public/ 파일 (상대 주소를 바로 완성 — CSS 변수 상대 url 함정 피함) */
const own = (p: string) => new URL(p, document.baseURI).href;

// ---------- 옆모습 동작 시트 (shared/images/side/<id>.png) ----------

/** 960×384, 192px 칸 5×2, 오른쪽 보기. 첫 줄 idle run1..run4, 둘째 줄 jumpUp jumpDown hurt attack hang. 발 = 칸 y 186 */
export const sideUrl = (id: string) => new URL(`shared/images/side/${id}.png`, worldRoot()).href;
export const SIDE_CELL = 192;
export const SIDE_FEET = 186;
/** 서 있는 키 (칸 px). 닭 · 뱀은 작게 그려져 있다 */
export const SIDE_STAND = 168;
export const SF = { idle: 0, run1: 1, run2: 2, run3: 3, run4: 4, jumpUp: 5, jumpDown: 6, hurt: 7, attack: 8, hang: 9 } as const;
/** 공격(팔 뻗기) 칸의 손 끝 (칸 px) — 총 · 칼을 코드로 쥐여 준다 */
const HAND: Record<string, [number, number]> = {
  rat: [170, 125], ox: [165, 130], tiger: [164, 120], rabbit: [156, 125], dragon: [163, 126], snake: [186, 101], horse: [173, 108],
  sheep: [164, 120], monkey: [167, 118], rooster: [159, 130], dog: [175, 112], pig: [169, 118], cat: [166, 114],
};
export const sideHand = (id: string): [number, number] => HAND[id] ?? [166, 120];

// ---------- 배경 (shared/images/regions/*.webp, 1920×960, 좌우 이어짐, 아래 ~20% 맨땅 띠) ----------

export type BgArt = 'field' | 'mountain' | 'forest' | 'river' | 'train' | 'fort';
const BG: Record<BgArt, { file: string; band: number; ground: string }> = {
  field: { file: 'r01', band: 752 / 960, ground: '#ADCA6B' },
  forest: { file: 'r03', band: 752 / 960, ground: '#61804A' },
  mountain: { file: 'r06', band: 780 / 960, ground: '#C0B5A1' },
  river: { file: 'w-river', band: 756 / 960, ground: '#AECC6C' },
  train: { file: 'r07', band: 764 / 960, ground: '#AECB6C' },
  fort: { file: 'r09', band: 796 / 960, ground: '#C9C0AE' },
};
export const bgUrl = (k: BgArt): string => new URL(`shared/images/regions/${BG[k].file}.webp`, worldRoot()).href;
/** 그림 아래 맨땅 띠가 시작하는 높이 (그림 높이의 비율) */
export const bgBand = (k: BgArt): number => BG[k].band;
/** 맨땅 띠 색 (그림 없을 때 · 코드 언덕) */
export const bgGround = (k: BgArt): string => BG[k].ground;

// ---------- 시아대전 소품 (public/art/) ----------

export type PropArt =
  | 'horse' | 'cannon-barrel' | 'cannon-wheel' | 'ball' | 'puff'
  | 'wall' | 'wall-slit' | 'battlement' | 'gate' | 'flagpole' | 'barrel'
  | 'train-loco' | 'train-passenger' | 'train-cargo';
export const propUrl = (k: PropArt): string => own(`art/${k}.png`);
/** 말 시트: 288×256 칸 5개 (idle run1..run4), 안장 가운데 (128,150), 땅 y 236 */
export const HORSE = { w: 288, h: 256, saddle: [128, 150] as const, ground: 236 };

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
/** 전투 · 요새 · 열차에 쓰는 소품 전부 */
export const PROPS: PropArt[] = [
  'horse', 'cannon-barrel', 'cannon-wheel', 'ball', 'puff', 'wall', 'wall-slit', 'battlement', 'gate', 'flagpole', 'barrel',
  'train-loco', 'train-passenger', 'train-cargo',
];
export const propUrls = () => PROPS.map(propUrl);
/** 한 판에 쓸 그림 미리 받기: 지도 얼굴(열두길) + 옆모습 시트(+ 요새 개) + 배경 6장 + 소품 */
export function preloadWar(ids: string[]): void {
  const all = [...new Set([...ids, 'dog'])];
  preload([
    ...ids.map(heroUrl), ...all.map(sideUrl),
    ...(['field', 'forest', 'mountain', 'river', 'train', 'fort'] as BgArt[]).map(bgUrl), ...propUrls(),
  ]);
}

/** SIA WORLD 공용 캐릭터 그림 (shared/images, 실행 중 주소 — 로비와 같은 파일, 메뉴 화면 DOM 용) */
export const fullUrl = (id: string) => new URL(`shared/images/zodiac/full/${id}.png`, worldRoot()).href;
export const faceUrl = (id: string) => new URL(`shared/images/zodiac/face/${id}.png`, worldRoot()).href;
