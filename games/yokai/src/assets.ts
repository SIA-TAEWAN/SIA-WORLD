/**
 * 시아요괴행 그림 이름 → 주소 (한 곳, ASSETS.md 표).
 * 캐릭터 옆모습 · 지역 배경 · 얼굴 · 전신은 HAPPY WORLD 공용 그림(shared/images, 실행 중 전체 주소)이다.
 * 요괴 · 보스 동작 시트와 아이템 그림은 다른 게임의 public/art 를 복사하지 않고 빌드할 때 가져온다 (import.meta.glob ?url).
 * 그림을 못 읽으면 그리는 쪽이 코드 도형으로 대신한다.
 */

/** 시아던전 동작 시트 (같은 크기 칸 격자, 모두 왼쪽을 봄, 발 기준선 foot · 가운데 cx) */
export interface FoeSheet {
  fw: number;
  fh: number;
  foot: number;
  cx: number;
  cols: number;
  /** 서 있는 키 (칸 px) — 요괴는 stand, 보스는 idleH */
  stand?: number;
  idleH?: number;
  cells: Record<string, number[]>;
}

const SHEET_PNG = import.meta.glob(['../../dungeon/public/art/foe/{captain,caster,club,goblin,shadow,shield,slime,thrower,undead,winged,wisp}.png', '../../dungeon/public/art/boss/{bigWisp,cloudYokai,fireSnake,gumiho,imugi,monkeyKing,mortar,shadowBoss,shadowDragon,thunderRooster,windYokai,yokaiKing}.png'], { query: '?url', import: 'default', eager: true }) as Record<string, string>;
const SHEET_JSON = import.meta.glob(['../../dungeon/public/art/foe/{captain,caster,club,goblin,shadow,shield,slime,thrower,undead,winged,wisp}.json', '../../dungeon/public/art/boss/{bigWisp,cloudYokai,fireSnake,gumiho,imugi,monkeyKing,mortar,shadowBoss,shadowDragon,thunderRooster,windYokai,yokaiKing}.json'], { import: 'default', eager: true }) as Record<string, FoeSheet>;
const ITEM_PNG = import.meta.glob(
  ['../../ace/public/art/item-clock.png', '../../ace/public/art/item-coin.webp', '../../ace/public/art/item-coinbig.webp',
    '../../bubble/public/art/food-pouch.png', '../../bubble/public/art/food-treasure.png'],
  { query: '?url', import: 'default', eager: true },
) as Record<string, string>;

const pick = <T>(m: Record<string, T>, tail: string): T | null => {
  for (const [k, v] of Object.entries(m)) if (k.endsWith(tail)) return v;
  return null;
};

/** 시아던전 시트 이름 (foe/<이름> · boss/<이름>) → { 주소, 칸 정보 } */
export function sheetOf(name: string): { url: string; meta: FoeSheet } | null {
  const url = pick(SHEET_PNG, `/${name}.png`);
  const meta = pick(SHEET_JSON, `/${name}.json`);
  return url && meta ? { url, meta } : null;
}

/** 아이템 그림 (없으면 코드 도형): 시계 · 엽전 · 금괴 · 복주머니 · 보물 */
export type ItemArt = 'clock' | 'coin' | 'gold' | 'pouch' | 'treasure';
const ITEM_FILE: Record<ItemArt, string> = {
  clock: '/item-clock.png', coin: '/item-coin.webp', gold: '/item-coinbig.webp', pouch: '/food-pouch.png', treasure: '/food-treasure.png',
};
export const itemUrl = (k: ItemArt): string | null => pick(ITEM_PNG, ITEM_FILE[k]);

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
export const preload = (urls: (string | null)[]) => urls.forEach(u => img(u));

/** HAPPY WORLD 공용 그림 (shared/images, 실행 중 주소 — 로비와 같은 파일) */
const worldRoot = () => new URL('../../', document.baseURI);
/** pixelfx 효과 그림 (shared/images/pixelfx, 실행 중 주소) */
export const pfxUrl = (name: string) => new URL(`shared/images/pixelfx/${name}.webp`, worldRoot()).href;
export const fullUrl = (id: string) => new URL(`shared/images/zodiac/full/${id}.png`, worldRoot()).href;
export const faceUrl = (id: string) => new URL(`shared/images/zodiac/face/${id}.png`, worldRoot()).href;
/** 옆모습 동작 시트 (960×384, 192px 칸 5×2, 오른쪽 보기 — `ui/hero.ts` 의 FRAME) */
export const sideUrl = (id: string) => new URL(`shared/images/side/${id}.png`, worldRoot()).href;
/** 지역 배경 r01~r12 (1920×960, 좌우가 이어짐, 아래 약 20% 는 땅 색 띠) */
export const regionUrl = (region: number) => new URL(`shared/images/regions/r${String(region).padStart(2, '0')}.webp`, worldRoot()).href;

/** 이야기 · 엔딩 장면 그림 (시아던전 배경을 빌려 씀 — 전용 그림은 REDRAW-QUEUE) */
const STORY_ART = import.meta.glob(
  ['../../dungeon/public/art/bg/title.webp', '../../dungeon/public/art/bg/map.webp', '../../dungeon/public/art/bg/room.webp',
    '../../dungeon/public/art/bg/ending-moon-shrine.webp', '../../dungeon/public/art/bg/ending-moon-roof.webp'],
  { query: '?url', import: 'default', eager: true },
) as Record<string, string>;
export type StoryArt = 'title' | 'map' | 'room' | 'ending-moon-shrine' | 'ending-moon-roof';
export const storyUrl = (k: StoryArt): string | null => pick(STORY_ART, `/${k}.webp`);
