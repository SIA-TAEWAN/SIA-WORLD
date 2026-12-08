/**
 * 시아대전 그림 이름 → 주소 (한 곳). 표는 ASSETS.md.
 * - 캐릭터 옆모습 동작 시트 · 지역 배경: HAPPY WORLD 공용 `shared/images/side|regions` (실행 중 주소 — 로비 · 보글 · 산책과 같은 파일)
 * - 시아대전 소품 (말 · 대포 · 요새 · 열차): 이 게임의 `public/art/` (SpriteCook, art/spritecook/pack/war 에서 복사)
 * - 지도 위 장군 얼굴만 시아열두길 `hero-*.png` 앞모습 (빌드 때 가져옴, 복사하지 않음)
 * 그림을 못 읽으면 그리는 쪽(ui/*.ts)이 코드 도형으로 대신한다.
 */
const HEROES = import.meta.glob('../../twelve/public/art/hero-*.png', { query: '?url', import: 'default', eager: true }) as Record<string, string>;

/**
 * 같은 인자 → 같은 주소를 한 번만 만든다. 그리는 쪽이 매 프레임 · 병사마다 주소를 물어서 (new URL · 문자열 · 표 훑기)
 * 쓰레기가 쌓이던 것 (아이폰 Safari GC 끊김). 주소는 이 페이지 폴더 기준이라 바뀌지 않는다.
 */
function memo<A, R>(f: (a: A) => R): (a: A) => R {
  const m = new Map<A, R>();
  return a => {
    if (m.has(a)) return m.get(a) as R;
    const v = f(a);
    m.set(a, v);
    return v;
  };
}

const pick = (m: Record<string, string>, tail: string): string | null => {
  for (const [k, v] of Object.entries(m)) if (k.endsWith(tail)) return v;
  return null;
};

/** 지도 말 (시아열두길 대원 시트: 5칸 × 3줄, 192px 칸. 첫 줄 = 앞모습) */
export const heroUrl = memo((id: string): string | null => pick(HEROES, `/hero-${id}.png`));
export const HERO_CELL = 192;

/** HAPPY WORLD 최상위 (shared/ 가 있는 곳, 실행 중 주소) */
const worldRoot = () => new URL('../../', document.baseURI);
/** 이 게임 public/ 파일 (상대 주소를 바로 완성 — CSS 변수 상대 url 함정 피함) */
const own = (p: string) => new URL(p, document.baseURI).href;

// ---------- 옆모습 동작 시트 (shared/images/side/<id>.png) ----------

/** 960×384, 192px 칸 5×2, 오른쪽 보기. 첫 줄 idle run1..run4, 둘째 줄 jumpUp jumpDown hurt attack hang. 발 = 칸 y 186 */
/** pixelfx 효과 그림 (shared/images/pixelfx, 실행 중 주소) */
export const pfxUrl = (name: string) => new URL(`shared/images/pixelfx/${name}.webp`, worldRoot()).href;
export const sideUrl = memo((id: string) => new URL(`shared/images/side/${id}.png`, worldRoot()).href);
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
export const bgUrl = memo((k: BgArt): string => new URL(`shared/images/regions/${BG[k].file}.webp`, worldRoot()).href);
/** 그림 아래 맨땅 띠가 시작하는 높이 (그림 높이의 비율) */
export const bgBand = (k: BgArt): number => BG[k].band;
/** 맨땅 띠 색 (그림 없을 때 · 코드 언덕) */
export const bgGround = (k: BgArt): string => BG[k].ground;

// ---------- 시아대전 소품 (public/art/) ----------

export type PropArt =
  | 'horse' | 'cannon-barrel' | 'cannon-wheel' | 'ball' | 'puff'
  | 'wall' | 'wall-slit' | 'battlement' | 'gate' | 'flagpole' | 'barrel'
  | 'train-loco' | 'train-passenger' | 'train-cargo'
  // 그림 2차 (2026-12-02): 지도 바탕 · 지도 말 받침 · 총칼 · 깔개 · 깃발 · 효과 · 요새 총구멍 / 바닥 · 버튼 그림 · 타이틀
  | 'map' | 'map2' | 'title' | 'token' | 'musket' | 'sabre' | 'saddle' | 'flag' | 'loophole' | 'floor'
  | 'boom' | 'dust' | 'flash' | 'slash' | 'shield' | 'tracer'
  | 'icon-inf' | 'icon-cav' | 'icon-art' | 'icon-auto' | 'icon-retreat'
  // 그림 3차 (2026-12-03): 산 언덕 · 방어 흙벽 · 강 다리 · 물 · 열차 선로 / 흙길 / 사다리 / 신호 기둥 · 지도 표시 · 메뉴 / HUD 그림
  | 'soil' | 'grass-edge' | 'mound' | 'stakes' | 'boulders' | 'tuft1' | 'tuft2' | 'tuft3' | 'tuft4'
  | 'bridge' | 'bridge-broken' | 'plank1' | 'plank2' | 'plank3' | 'water'
  | 'track' | 'dirt' | 'ladder' | 'signal' | 'pebbles' | 'steam'
  | 'plate' | 'road' | 'rail'
  | 'icon-crown' | 'icon-fort' | 'icon-station' | 'icon-battle' | 'icon-train'
  | 'icon-duel' | 'icon-trophy' | 'icon-book' | 'icon-scroll' | 'icon-money' | 'icon-flag' | 'icon-medal' | 'icon-ship'
  | 'icon-sleep' | 'icon-chat' | 'icon-clock' | 'icon-link';
/**
 * 소품은 webp (2026-12-08 속도: PNG 2.7MB → webp q90 0.65MB, 크기 · 투명 그대로). 말 시트만 PNG —
 * 시아던전(games/dungeon/src/assets.ts)이 `war/public/art/horse.png` 를 그대로 가져다 쓴다.
 */
const PNG: ReadonlySet<PropArt> = new Set<PropArt>(['horse']);
/**
 * 지도 바탕 그림. 17지역 그림 map2.webp (1440×810, 지역 자리 = REGIONS cx/cy × 1.5). null 이면 코드로 그린 지도. 예전 map.webp (12지역 땅 모양)는 쓰지 않는다.
 */
export const MAP_ART: PropArt | null = 'map2';
export const propUrl = memo((k: PropArt): string => own(`art/${k}.${PNG.has(k) ? 'png' : 'webp'}`));
/**
 * 새 소품 기준점 (그림 px). 원본 · 자르기: art/spritecook/pack/war/README.md
 * - musket 224×88 오른쪽이 총구: 총열 높이 y 27
 * - sabre 233×76 오른쪽이 칼끝: 자루 grip
 * - flag 144×182: 깃대 가운데 x 27, 받침 아래 = 그림 아래 끝, 흰 천 = cloth (x0,y0,x1,y1) → 진영 색 multiply
 * - token 162×169: 원 가운데 (81,80), 안쪽 원 반지름 54, 바깥 81 (아래 리본 포함 높이 169). 흰 받침 → 진영 색 multiply
 * - loophole 153×187: 뚫린 곳 x 39~118 · y 40~148 (아래 39px 는 돌 턱)
 * - boom 740×194 = 185px 칸 4개 (번쩍 → 불꽃 → 불꽃 + 연기 → 연기 고리)
 * 3차:
 * - bridge / bridge-broken 888×198 = 게임 444×99 (2배). 판 윗선 y 28, 앞 들보 윗선 y 136, 아래는 받침 기둥. broken 은 가운데 x 344~544 가 빠진 것
 * - grass-edge 1088×73: 좌우로 이어지는 풀 띠 (위 40px 풀, 아래 흙 턱)
 * - track 818×64: 좌우로 이어지는 선로 (레일 윗면 y 2, 침목 10개), dirt 1802×64: 좌우로 이어지는 흙길 (윗면 밝은 곳 y 0~38)
 * - signal 71×299: 등 머리 y 0~70 · 줄무늬 기둥 y 72~246 (폭 가운데 33px) · 받침 y 248~299
 */
export const ART = {
  musket: { w: 224, h: 88, barrelY: 27 },
  sabre: { w: 233, h: 76, grip: [37, 32] as const },
  flag: { w: 144, h: 182, pole: 27, cloth: [38, 20, 144, 124] as const },
  token: { w: 162, h: 169, c: [81, 80] as const, inner: 54, outer: 81 },
  loophole: { w: 153, h: 187, hole: [39, 40, 118, 148] as const },
  boom: { cell: 185, h: 194, n: 4 },
  bridge: { w: 888, h: 198, deck: 28 },
  grass: { w: 1088, h: 73 },
  track: { w: 818, h: 64, rail: 2 },
  dirt: { w: 1802, h: 64 },
  signal: { w: 71, h: 299, head: 70, pole: [72, 246] as const, base: 248 },
} as const;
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
  ...(MAP_ART ? [MAP_ART] : []), 'token', 'musket', 'sabre', 'saddle', 'flag', 'loophole', 'floor', 'boom', 'dust', 'flash', 'slash', 'shield', 'tracer',
  'soil', 'grass-edge', 'mound', 'stakes', 'boulders', 'tuft1', 'tuft2', 'tuft3', 'tuft4', 'bridge', 'bridge-broken', 'plank1', 'plank2', 'plank3', 'water',
  'track', 'dirt', 'ladder', 'signal', 'pebbles', 'steam', 'plate', 'road', 'rail',
  'icon-crown', 'icon-fort', 'icon-station', 'icon-battle', 'icon-train', 'icon-sleep',
];
export const propUrls = () => PROPS.map(propUrl);
/** 한 판에 쓸 그림 미리 받기: 지도 얼굴(공용 얼굴 + 열두길) + 옆모습 시트(+ 요새 개) + 배경 6장 + 소품 */
export function preloadWar(ids: string[]): void {
  const all = [...new Set([...ids, 'dog'])];
  preload([
    ...ids.map(heroUrl), ...ids.map(faceUrl), ...all.map(sideUrl),
    ...(['field', 'forest', 'mountain', 'river', 'train', 'fort'] as BgArt[]).map(bgUrl), ...propUrls(),
  ]);
}

/** HAPPY WORLD 공용 캐릭터 그림 (shared/images, 실행 중 주소 — 로비와 같은 파일, 메뉴 화면 DOM 용) */
export const fullUrl = memo((id: string) => new URL(`shared/images/zodiac/full/${id}.webp`, worldRoot()).href);
export const faceUrl = memo((id: string) => new URL(`shared/images/zodiac/face/${id}.webp`, worldRoot()).href);

// ---------- 흰 그림을 진영 색으로 (multiply) ----------

const tintCache = new Map<string, HTMLCanvasElement>();
/**
 * 흰 소품(깃발 천 · 안장 깔개 · 지도 말 받침)을 색으로 물들인 것. clip = 물들일 네모 (x0,y0,x1,y1), 없으면 전부.
 * 그림이 아직이면 null (→ 코드 그림). 외곽선(어두운 색)은 multiply 라 그대로 남는다.
 */
export function tinted(k: PropArt, color: string, clip?: readonly [number, number, number, number]): HTMLCanvasElement | null {
  const key = `${k}|${color}|${clip ? clip.join(',') : ''}`;
  const hit = tintCache.get(key);
  if (hit) return hit;
  const im = img(propUrl(k));
  if (!im) return null;
  const c = document.createElement('canvas');
  c.width = im.naturalWidth;
  c.height = im.naturalHeight;
  const g = c.getContext('2d');
  if (!g) return null;
  g.drawImage(im, 0, 0);
  g.save();
  if (clip) {
    g.beginPath();
    g.rect(clip[0], clip[1], clip[2] - clip[0], clip[3] - clip[1]);
    g.clip();
  }
  g.globalCompositeOperation = 'multiply';
  g.fillStyle = color;
  g.fillRect(0, 0, c.width, c.height);
  g.restore();
  g.globalCompositeOperation = 'destination-in';
  g.drawImage(im, 0, 0);
  tintCache.set(key, c);
  return c;
}

// ---------- 이어 붙는 무늬 (흙 · 물) ----------

const patCache = new Map<PropArt, CanvasPattern>();
/** 타일 그림을 되풀이 무늬로 (아직이면 null → 코드 색). 무늬는 한 번 만들어 모든 캔버스에서 쓴다 */
export function pattern(ctx: CanvasRenderingContext2D, k: PropArt): CanvasPattern | null {
  const hit = patCache.get(k);
  if (hit) return hit;
  const im = img(propUrl(k));
  if (!im) return null;
  const p = ctx.createPattern(im, 'repeat');
  if (p) patCache.set(k, p);
  return p;
}

// ---------- DOM 그림 (버튼 그림 · 타이틀 바탕) ----------

/**
 * `<span class="ico" data-art="icon-inf" data-emo="🔫">` 안에 그림을 넣는다. 그림을 못 읽으면 지워서 CSS 가 data-emo 이모지를 보여 준다.
 * (주소는 여기서 완성 — CSS 변수 상대 url 함정 없음)
 */
export function mountArt(root: ParentNode = document): void {
  root.querySelectorAll<HTMLElement>('[data-art]').forEach(el => {
    if (el.firstElementChild || el.dataset.loading) return;
    const src = propUrl(el.dataset.art as PropArt);
    // 못 읽은 그림은 다시 받지 않는다 (글자가 바뀔 때마다 되풀이해 요청하지 않게) — 이모지 그대로
    if (artFailed.has(src)) return;
    const im = new Image();
    im.alt = '';
    im.decoding = 'async';
    im.draggable = false;
    // 다 읽힌 뒤에만 넣는다 — 그동안은 칸이 비어 있어 data-emo 이모지가 보인다 (못 읽으면 이모지 그대로)
    if (artReady.has(src)) {
      // 한 번 읽은 그림은 곧바로 (자주 바뀌는 글자 — 시계 · 병력 수 — 에서 이모지가 깜빡이지 않게)
      im.src = src;
      el.appendChild(im);
      return;
    }
    el.dataset.loading = '1';
    im.onload = () => {
      delete el.dataset.loading;
      artReady.add(src);
      if (!el.firstElementChild) el.appendChild(im);
    };
    im.onerror = () => {
      delete el.dataset.loading;
      artFailed.add(src);
    };
    im.src = src;
  });
}
const artReady = new Set<string>();
const artFailed = new Set<string>();

/**
 * 글자 속 이모지 → 그림 (3차). 화면 글자는 예전대로 이모지로 쓰고, 여기서 한꺼번에 `<i class="ico" data-art data-emo>` 로 바꾼다
 * (그림을 못 읽으면 CSS 가 data-emo 이모지를 그대로 보여 준다). 🪙 ⚙️ 처럼 HAPPY WORLD 공통인 것은 바꾸지 않는다.
 */
const EMO_ART: Record<string, PropArt> = {
  '⚔': 'icon-battle', '🤝': 'icon-duel', '🏆': 'icon-trophy', '📖': 'icon-book', '📜': 'icon-scroll', '💰': 'icon-money', '🚩': 'icon-flag',
  '🎖': 'icon-medal', '🏅': 'icon-medal', '⛵': 'icon-ship', '💤': 'icon-sleep', '💬': 'icon-chat', '⏱': 'icon-clock', '🔗': 'icon-link',
  '👑': 'icon-crown', '🏰': 'icon-fort', '🚉': 'icon-station', '🚂': 'icon-train',
  '🔫': 'icon-inf', '🐎': 'icon-cav', '💣': 'icon-art', '🤖': 'icon-auto', '🏳': 'icon-retreat',
};
const EMO_RE = new RegExp(`(${Object.keys(EMO_ART).join('|')})\\uFE0F?`, 'u');
/** 바꾸지 않는 곳: 입력 칸, 남이 쓴 글(닉네임 · 방 이름 = data-nobrand), 이미 바꾼 그림 칸 */
const EMO_SKIP = 'input, textarea, script, style, [data-nobrand], [data-art]';

function emojiNode(t: Text): void {
  let node: Text | null = t;
  while (node) {
    const m: RegExpExecArray | null = EMO_RE.exec(node.data);
    if (!m) return;
    const rest: Text = node.splitText(m.index);
    rest.data = rest.data.slice(m[0].length);
    const i = document.createElement('i');
    i.className = 'ico';
    i.dataset.art = EMO_ART[m[1]];
    i.dataset.emo = m[0];
    i.setAttribute('aria-hidden', 'true');
    rest.before(i);
    node = rest;
  }
}
function emojiTree(root: Node): void {
  if (root.nodeType === Node.TEXT_NODE) {
    if (!(root.parentElement?.closest(EMO_SKIP))) emojiNode(root as Text);
    return;
  }
  if (!(root instanceof Element) || root.closest(EMO_SKIP)) return;
  const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const list: Text[] = [];
  for (let n = w.nextNode(); n; n = w.nextNode()) if (EMO_RE.test((n as Text).data) && !n.parentElement?.closest(EMO_SKIP)) list.push(n as Text);
  list.forEach(emojiNode);
  mountArt(root);
}
let emojiOn = false;
/** 화면 전체(root)의 이모지를 그림으로 바꾸고, 뒤에 바뀌는 글자도 따라 바꾼다 (한 번만 건다) */
export function watchEmojiArt(root: HTMLElement = document.body): void {
  if (emojiOn) return;
  emojiOn = true;
  emojiTree(root);
  new MutationObserver(list => {
    for (const m of list) {
      if (m.type === 'characterData') emojiTree(m.target);
      else m.addedNodes.forEach(emojiTree);
    }
    mountArt(root);
  }).observe(root, { childList: true, subtree: true, characterData: true });
}
