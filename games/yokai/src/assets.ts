/**
 * 시아요괴행 그림 이름 → 주소 (한 곳, ASSETS.md 표).
 * 캐릭터 옆모습 · 지역 배경 · 얼굴 · 전신은 HAPPY WORLD 공용 그림(shared/images, 실행 중 전체 주소)이다.
 * 이 게임 그림 (public/art: 보스 12 · 요괴 18 시트, 맵 배경 · 지형 · 소품 · 이야기 — art/spritecook/yokai/build.py) 은 실행 중 주소 (ownArt).
 * 대신 쓸 옛 요괴 시트 (시아던전) 와 아이템 그림은 다른 게임의 public/art 를 복사하지 않고 빌드할 때 가져온다 (import.meta.glob ?url).
 * 이 게임 그림을 못 읽으면 (artFailed) 전에 빌려 쓰던 그림 → 그것도 없으면 그리는 쪽이 코드 도형으로 대신한다.
 */
import OWN_META from './ui/art-meta.json';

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

/** 이 게임 그림 (public/art/<rel>) — 빌드는 base './' 라서 문서 주소 기준 전체 주소로 */
export const ownArt = (rel: string) => new URL(`art/${rel}`, document.baseURI).href;
const OWN_SHEETS = OWN_META as unknown as Record<string, FoeSheet>;

/** 시트 이름 → { 주소, 칸 정보 }: 'own:boss/<id>' · 'own:foe/<id>' = 이 게임 시트, 그 밖은 시아던전 시트 이름 */
export function sheetOf(name: string): { url: string; meta: FoeSheet } | null {
  if (name.startsWith('own:')) {
    const key = name.slice(4);
    const m = OWN_SHEETS[key];
    return m ? { url: ownArt(`${key}.webp`), meta: m } : null;
  }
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
  // 실패도 알린다 — 기다리던 화면(도감 등)이 다시 그리며 대신 쓸 그림으로 넘어간다
  el.onerror = () => { cache.set(url, null); for (const w of waiters) w(); };
  el.src = url;
  return null;
}
/** 읽다가 실패한 그림인가 (아직 읽는 중이면 false) — 대신 쓸 그림으로 넘어갈 때 */
export const artFailed = (url: string | null): boolean => !!url && cache.get(url) === null;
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
export const fullUrl = (id: string) => new URL(`shared/images/zodiac/full/${id}.webp`, worldRoot()).href;
export const faceUrl = (id: string) => new URL(`shared/images/zodiac/face/${id}.webp`, worldRoot()).href;
/** 옆모습 동작 시트 (960×384, 192px 칸 5×2, 오른쪽 보기 — `ui/hero.ts` 의 FRAME) */
export const sideUrl = (id: string) => new URL(`shared/images/side/${id}.png`, worldRoot()).href;
/** 지역 배경 r01~r12 (1920×960, 좌우가 이어짐, 아래 약 20% 는 땅 색 띠) */
export const regionUrl = (region: number) => new URL(`shared/images/regions/r${String(region).padStart(2, '0')}.webp`, worldRoot()).href;

/** 맵 배경 (테마 이름, 좌우가 이어짐 · 화면 높이를 꽉 채움) — 못 읽으면 regionUrl */
export const bgUrl = (theme: string) => ownArt(`bg/${theme}.webp`);
/** 지형: 테마 이름 = 384×432 (위 384 = 속 무늬 6칸 × 6칸, 아래 왼쪽 192×48 = 겉면 띠 3칸 · 걷는 면이 위에서 16), 조각 = plank · crumble · ladder · spike · ice · conv,
 *  물 · 용암 속 무늬 = water · water-swamp · water-under · lava (384×384, 사방으로 이어짐) */
export const tileUrl = (name: string) => ownArt(`tile/${name}.webp`);
/** 소품 (항아리 · 궤짝 · 깃발 · 문 · 열쇠 · 구슬 · 바위 · 함정 밑동 · 발판) */
export const propUrl = (name: string) => ownArt(`prop/${name}.webp`);
/** 투사체 (오른쪽으로 날아가는 모양): 캐릭터 = shuriken · mochi · pearl · poison · spear · wool · feather · bone · gourd,
 *  적 = fire · arrow · orb · drop · rock · icicle · meteor · shock, 함정 파도 = wave · wave-fire */
export const shotUrl = (name: string) => ownArt(`shot/${name}.webp`);
/** 이야기 · 엔딩 그림 (1280×720) */
export type OwnStory = 'story-1' | 'story-2' | 'story-3' | 'ending-1' | 'ending-2' | 'ending-3';
export const ownStoryUrl = (k: OwnStory) => ownArt(`story/${k}.webp`);

/** 이야기 · 엔딩 장면의 옛 그림 (시아던전 배경) — 이 게임 그림을 못 읽을 때만 보인다 */
const STORY_ART = import.meta.glob(
  ['../../dungeon/public/art/bg/title.webp', '../../dungeon/public/art/bg/map.webp', '../../dungeon/public/art/bg/room.webp',
    '../../dungeon/public/art/bg/ending-moon-shrine.webp', '../../dungeon/public/art/bg/ending-moon-roof.webp'],
  { query: '?url', import: 'default', eager: true },
) as Record<string, string>;
export type StoryArt = 'title' | 'map' | 'room' | 'ending-moon-shrine' | 'ending-moon-roof';
export const storyUrl = (k: StoryArt): string | null => pick(STORY_ART, `/${k}.webp`);
