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
 * 163 업데이트까지의 건물은 모두 그림 파일이 있다 (코드 그림은 못 불러올 때 쓴다). 2026-12-07 에 더한 기념물 30종은 아직 코드 그림뿐이다.
 * 수박밭은 익었을 때의 그림도 따로 있다 (ripeKey: b-melon-<모습>-ripe.png)
 */
const NO_FILE: ReadonlySet<BuildingType> = new Set<BuildingType>([
  // 기념물 30종 (2026-12-07 village_monuments_more): 코드 그림뿐 (art.ts MON_MORE). SpriteCook 그림을 넣으면 여기서 뺀다 (ASSETS.md "새 기념물 30종")
  'mon_tower50', 'mon_tower100', 'mon_card1', 'mon_card5', 'mon_ace6', 'mon_ace12', 'mon_pang100', 'mon_pang200', 'mon_block10k', 'mon_block30k',
  'mon_swipe192', 'mon_swipe768', 'mon_fruit_melon', 'mon_fruit5k', 'mon_box100', 'mon_box200', 'mon_traffic100', 'mon_traffic200', 'mon_wall1', 'mon_wall10',
  'mon_nyang7', 'mon_nyang30', 'mon_walk18', 'mon_walk36', 'mon_bubble48', 'mon_bubble96', 'mon_war1', 'mon_war10', 'mon_dungeon4', 'mon_dungeon8',
]);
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

/** 그림 파일의 주소 */
export const artFileUrl = (key: string) => `${import.meta.env.BASE_URL}art/${key}.png`;

/** 미리 받기를 기다리는 가장 긴 시간 (ms). 넘으면 받은 것만 쓰고 나머지는 장면이 원래 주소로 받는다 */
export const PREFETCH_WAIT_MS = 15000;

/** 한 번의 미리 받기: 이름 → blob 주소 (못 받았으면 null) · 끝난 수 · 끊기 */
interface Prefetch {
  urls: Map<string, Promise<string | null>>;
  settled: number;
  stop: AbortController | null;
}
let run: Prefetch | null = null;

/**
 * 그림 파일을 지금 받기 시작한다 (여러 번 불러도 한 번만). 로그인 확인 · 정원 확인 · 마을 읽기(서버 왕복)를 기다리는 동안 받아 두면
 * 장면이 만들어질 때는 받은 것을 풀기만 한다. 서비스 워커(그림은 캐시 먼저)를 거치므로 두 번째부터는 캐시에서 바로 나온다.
 */
export function prefetchArt(): void {
  if (run || typeof fetch !== 'function' || typeof URL.createObjectURL !== 'function') return;
  const stop = typeof AbortController === 'undefined' ? null : new AbortController();
  const r: Prefetch = { urls: new Map(), settled: 0, stop };
  for (const k of ART_FILES) {
    r.urls.set(
      k,
      fetch(artFileUrl(k), stop ? { signal: stop.signal } : undefined)
        .then((res) => (res.ok ? res.blob() : null))
        // 끊긴 뒤에 끝난 것은 주소를 만들지 않는다 (풀어 줄 곳이 없다)
        .then((b) => (b && b.size > 0 && run === r ? URL.createObjectURL(b) : null))
        .catch(() => null)
        .finally(() => void r.settled++),
    );
  }
  run = r;
}

/**
 * 미리 받기가 끝나기를 (늦어도 PREFETCH_WAIT_MS) 기다려 그림 이름 → 불러올 주소를 준다
 * (받은 것은 blob 주소, 못 받은 것 · 늦은 것 · 미리 받지 않았으면 원래 주소 → 장면이 다시 받아 본다).
 * onProgress: 0 ~ 1 (끝난 수 / 전체). got = 미리 받은 몫 (0 ~ 1). 다 쓴 뒤에는 releaseArt 로 blob 주소를 푼다
 */
export async function artUrls(onProgress?: (p: number) => void, waitMs = PREFETCH_WAIT_MS): Promise<{ urls: Map<string, string>; got: number }> {
  const urls = new Map(ART_FILES.map((k) => [k, artFileUrl(k)]));
  const r = run;
  if (!r) return { urls, got: 0 };
  const tick = () => onProgress?.(r.settled / ART_FILES.length);
  tick();
  const timer = onProgress ? setInterval(tick, 100) : undefined;
  const late = Symbol('late');
  let limit: ReturnType<typeof setTimeout> | undefined;
  try {
    const all = Promise.all([...r.urls].map(async ([k, p]) => [k, await p] as const));
    const got = await Promise.race([all, new Promise<typeof late>((ok) => (limit = setTimeout(() => ok(late), waitMs)))]);
    // 늦으면 그때까지 끝난 것만 쓴다 (나머지는 장면이 원래 주소로 받는다)
    const done = got === late ? await Promise.all([...r.urls].map(async ([k, p]) => [k, await Promise.race([p, null])] as const)) : got;
    let n = 0;
    for (const [k, u] of done) {
      if (!u) continue;
      urls.set(k, u);
      n++;
    }
    return { urls, got: n / ART_FILES.length };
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
