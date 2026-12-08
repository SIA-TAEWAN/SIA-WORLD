import { lookOf } from '../data/balance';
import { BUILDINGS, upgradable, type BuildingType } from '../data/buildings';

/**
 * 장면이 먼저 불러오는 그림 파일 목록과 미리 받기. Phaser 를 부르지 않는다 —
 * main.ts 가 로그인 · 마을 읽기를 기다리는 동안(운영에서 몇 초) 그림을 먼저 받아 두려고 Phaser 묶음과 따로 둔다.
 */

/** 건물 그림의 이름. 장식물 · 길은 모습이 하나다 */
export const texKey = (type: BuildingType, look: number) => `b-${type}-${upgradable(type) ? look : 1}`;
/** 익는 건물(수박밭)의 익은 모습 그림 이름 */
export const ripeKey = (type: BuildingType, look: number) => `${texKey(type, look)}-ripe`;
/**
 * 아직 그림 파일이 없는 것: 불러오지 않고 코드 그림을 쓴다. 그림을 넣으면 여기서 뺀다 (public/art/b-<종류>-<모습>.png).
 * 지금은 모든 건물 · 기념물에 그림 파일이 있어 비어 있다 (코드 그림은 못 불러올 때 쓴다). 2026-12-07 에 더한 기념물 30종도 SpriteCook 그림(시트 monG ~ monK)이 있다.
 * 수박밭은 익었을 때의 그림도 따로 있다 (ripeKey: b-melon-<모습>-ripe.png)
 */
const NO_FILE: ReadonlySet<BuildingType> = new Set<BuildingType>([]);
/** 수확 방울이 있는 자원 (그림 파일 public/art/bubble-<자원>.png, 없으면 코드 그림) */
export const BUBBLE_RES = ['rice', 'wood', 'stone', 'cake', 'fruit', 'fish', 'special', 'jam', 'charcoal', 'gulbi', 'makgeolli', 'pottery', 'yakgwa'] as const;
/** 그림 파일로 먼저 채우는 텍스처 이름 (public/art/<이름>.png) */
export const ART_FILES: string[] = [
  ...BUILDINGS.filter((d) => !NO_FILE.has(d.id)).flatMap((d) => (upgradable(d.id) ? [1, 2, 3] : [1]).map((look) => texKey(d.id, look))),
  ...(NO_FILE.has('melon') ? [] : [1, 2, 3].map((look) => ripeKey('melon', look))),
  'site-1', 'site-2', 'tile-yard', 'tile-meadow',
  'w-wall-1', 'w-wall-2', 'w-post', 'g-tuft', 'g-flowers', 'g-pebbles',
  ...BUBBLE_RES.map((r) => `bubble-${r}`),
  'n-pine', 'n-tree', 'n-bamboo', 'n-bush', 'n-rocks', 'n-flowers',
  // 다음에 열릴 땅 (우거진 풀밭 무늬 · 자물쇠 팻말) · 강화 중인 건물의 비계 · 망치 · 널빤지 · 완성 반짝임. 코드 그림은 없다 (못 불러오면 옅은 띠 / 진행 막대만)
  'tile-locked', 'g-lock', 'fx-upgrade', 'fx-hammer', 'fx-planks', 'fx-spark',
];

/** 그림 파일이 있는 텍스처 이름 전부 */
export const ART_SET: ReadonlySet<string> = new Set(ART_FILES);
/**
 * 마을이 무엇이든 처음부터 받는 그림: 땅 · 들판 · 숲 · 돌담 · 풀포기 · 수확 방울 · 공사 그림 (건물 그림 b-… 이 아닌 것) + 숲 무늬를 찍는 b-tree-1.
 * 건물 그림(기념물 59종 · 3단계 모습 포함 약 140장)은 마을에 있는 것만 먼저 받고 나머지는 장면이 뜬 뒤 뒤에서 받는다 (VillageScene 의 artKey · wantArt)
 */
export const BASE_ART: string[] = ART_FILES.filter((k) => !k.startsWith('b-') || k === texKey('tree', 1));

/**
 * 이 건물들을 그리는 데 필요한 그림 (BASE_ART + 서 있는 건물의 지금 모습, 수박밭은 익은 모습도). 처음 화면 · 구경할 마을에 쓴다.
 * 보관함에 든 것은 마을에 없어 빼고, 짓는 중인 것은 다 지으면 바로 보이니 넣는다
 */
export function artKeysFor(buildings: readonly { type: BuildingType; level: number; state: string }[]): string[] {
  const keys = new Set(BASE_ART);
  for (const b of buildings) {
    if (b.state === 'stored') continue;
    const look = lookOf(b.level);
    for (const k of [texKey(b.type, look), ripeKey(b.type, look)]) if (ART_SET.has(k)) keys.add(k);
  }
  return [...keys];
}

/** 그림 파일의 주소 */
export const artFileUrl = (key: string) => `${import.meta.env.BASE_URL}art/${key}.png`;

/** 미리 받기를 기다리는 가장 긴 시간 (ms). 넘으면 받은 것만 쓰고 나머지는 장면이 원래 주소로 받는다 */
export const PREFETCH_WAIT_MS = 15000;

/** 한 번의 미리 받기: 이름 → blob 주소 (못 받았으면 null) · 끊기 */
interface Prefetch {
  urls: Map<string, Promise<string | null>>;
  stop: AbortController | null;
}
let run: Prefetch | null = null;

/**
 * 그림 파일을 지금 받기 시작한다 (같은 그림은 한 번만 — 여러 번 불러 더 받을 그림을 보탤 수 있다). 로그인 확인 · 정원 확인 · 마을 읽기(서버 왕복)를 기다리는 동안 받아 두면
 * 장면이 만들어질 때는 받은 것을 풀기만 한다. 서비스 워커(그림은 캐시 먼저)를 거치므로 두 번째부터는 캐시에서 바로 나온다.
 * keys: 처음엔 BASE_ART (마을을 읽기 전), 마을을 읽은 뒤 showVillage 가 artKeysFor(그 마을) 을 보탠다
 */
export function prefetchArt(keys: readonly string[] = BASE_ART): void {
  if (typeof fetch !== 'function' || typeof URL.createObjectURL !== 'function') return;
  let r = run;
  if (!r) {
    const stop = typeof AbortController === 'undefined' ? null : new AbortController();
    r = run = { urls: new Map(), stop };
  }
  const cur = r;
  for (const k of keys) {
    if (cur.urls.has(k) || !ART_SET.has(k)) continue;
    cur.urls.set(
      k,
      fetch(artFileUrl(k), cur.stop ? { signal: cur.stop.signal } : undefined)
        .then((res) => (res.ok ? res.blob() : null))
        // 끊긴 뒤에 끝난 것은 주소를 만들지 않는다 (풀어 줄 곳이 없다)
        .then((b) => (b && b.size > 0 && run === cur ? URL.createObjectURL(b) : null))
        .catch(() => null),
    );
  }
}

/**
 * 미리 받기가 끝나기를 (늦어도 PREFETCH_WAIT_MS) 기다려 그림 이름 → 불러올 주소를 준다
 * (받은 것은 blob 주소, 못 받은 것 · 늦은 것 · 미리 받지 않았으면 원래 주소 → 장면이 다시 받아 본다).
 * keys: 장면이 처음에 읽을 그림 (prefetchArt 로 보탠 것과 같게). onProgress: 0 ~ 1 (끝난 수 / 전체). got = 미리 받은 몫 (0 ~ 1). 다 쓴 뒤에는 releaseArt 로 blob 주소를 푼다
 */
export async function artUrls(keys: readonly string[] = ART_FILES, onProgress?: (p: number) => void, waitMs = PREFETCH_WAIT_MS): Promise<{ urls: Map<string, string>; got: number }> {
  const urls = new Map(keys.map((k) => [k, artFileUrl(k)]));
  const r = run;
  if (!r) return { urls, got: 0 };
  const mine = [...r.urls].filter(([k]) => urls.has(k));
  const total = Math.max(1, mine.length);
  let settled = 0;
  for (const [, p] of mine) void p.finally(() => void settled++);
  const tick = () => onProgress?.(settled / total);
  tick();
  const timer = onProgress ? setInterval(tick, 100) : undefined;
  const late = Symbol('late');
  let limit: ReturnType<typeof setTimeout> | undefined;
  try {
    const all = Promise.all(mine.map(async ([k, p]) => [k, await p] as const));
    const got = await Promise.race([all, new Promise<typeof late>((ok) => (limit = setTimeout(() => ok(late), waitMs)))]);
    // 늦으면 그때까지 끝난 것만 쓴다 (나머지는 장면이 원래 주소로 받는다)
    const done = got === late ? await Promise.all(mine.map(async ([k, p]) => [k, await Promise.race([p, null])] as const)) : got;
    // 늦은 것은 끊는다: 장면이 원래 주소로 다시 받으니, 계속 받으면 좁은 회선에서 같은 그림을 두 번 받는다 (받아 둔 blob 은 그대로)
    if (got === late) r.stop?.abort();
    let n = 0;
    for (const [k, u] of done) {
      if (!u) continue;
      urls.set(k, u);
      n++;
    }
    return { urls, got: n / keys.length };
  } finally {
    clearInterval(timer);
    clearTimeout(limit);
  }
}

/** 장면이 그림을 다 읽은 뒤(또는 들어가지 못했을 때) 받기를 끊고 blob 주소를 푼다. 다음에 필요하면 원래 주소로 받는다 */
export function releaseArt(): void {
  const r = run;
  if (!r) return;
  run = null;
  r.stop?.abort();
  for (const p of r.urls.values()) void p.then((u) => u && URL.revokeObjectURL(u));
}
