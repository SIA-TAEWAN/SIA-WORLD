// 판 그림 · 정령 둥지 · 화면 바탕 (SpriteCook 시트 → art/spritecook/box/build.py 가 모은 art/tiles*.webp · bg*.webp).
// 기본 테마 시트(tiles.webp)에는 둥지가 같이 있고, 파는 테마 5종은 테마마다 한 장(tiles-<id>.webp · 쓸 때 불러온다).
// 그림을 아직 못 불러왔거나 실패하면 tile() 이 false 를 돌려주고, 부르는 쪽(art.ts)이 코드 그림을 그린다.
type Ctx = CanvasRenderingContext2D;
const CELL = { floor: 0, floorAlt: 1, wall: 2, wallTop: 3, box: 4, boxOpen: 5, lid: 6, nest: 7 } as const;
export type TileName = keyof typeof CELL;
const COLS = 4, SIZE = 200;

// 운영 빌드는 base './' 라 주소는 여기서 전체 주소로 만든다 (Vite 가 묶도록 하나씩 적는다)
const SHEET: Record<string, string> = {
  basic: new URL('./art/tiles.webp', import.meta.url).href,
  jelly: new URL('./art/tiles-jelly.webp', import.meta.url).href,
  gem: new URL('./art/tiles-gem.webp', import.meta.url).href,
  wood: new URL('./art/tiles-wood.webp', import.meta.url).href,
  neon: new URL('./art/tiles-neon.webp', import.meta.url).href,
  xmas: new URL('./art/tiles-xmas.webp', import.meta.url).href,
};
const PAGE: Record<string, string> = {
  basic: new URL('./art/bg.webp', import.meta.url).href,
  jelly: new URL('./art/bg-jelly.webp', import.meta.url).href,
  gem: new URL('./art/bg-gem.webp', import.meta.url).href,
  wood: new URL('./art/bg-wood.webp', import.meta.url).href,
  neon: new URL('./art/bg-neon.webp', import.meta.url).href,
  xmas: new URL('./art/bg-xmas.webp', import.meta.url).href,
};

/** 테마 → 시트 (null = 불러오는 중이거나 실패) */
const sheets = new Map<string, HTMLImageElement | null>();
let version = 0;
const waiters: (() => void)[] = [];
function sheet(id: string): HTMLImageElement | null {
  const have = sheets.get(id);
  if (have !== undefined) return have;
  sheets.set(id, null);
  if (typeof Image === 'undefined' || !SHEET[id]) return null;
  try {
    const im = new Image();
    im.decoding = 'async';
    im.onload = () => { if (im.naturalWidth < COLS * SIZE) return; sheets.set(id, im); version++; for (const f of waiters) f(); };
    im.src = SHEET[id];
  } catch { /* 코드 그림으로 */ }
  return null;
}
sheet('basic');
/** 그림을 불러오면 올라간다 (한 번 그려 두는 판 바탕을 다시 그리게) */
export const artVersion = () => version;
/** 그림이 불러와질 때마다 부를 것 (테마 창의 작은 판을 다시 그린다). 돌려주는 함수로 그만둔다 */
export function onArt(fn: () => void): () => void {
  waiters.push(fn);
  return () => { const i = waiters.indexOf(fn); if (i >= 0) waiters.splice(i, 1); };
}

/** (X, Y) 에서 w × h 로 그린다. theme = 어느 테마 시트 (둥지는 늘 기본 시트). 그림이 없으면 false */
export function tile(x: Ctx, name: TileName, X: number, Y: number, w: number, h: number, theme = 'basic'): boolean {
  const img = sheet(name === 'nest' ? 'basic' : theme);
  if (!img) return false;
  const i = CELL[name];
  x.drawImage(img, (i % COLS) * SIZE, Math.floor(i / COLS) * SIZE, SIZE, SIZE, X, Y, w, h);
  return true;
}

let pageWant = '';
/**
 * 화면 바탕 그림 (기본 = 밤의 정령 창고, 파는 테마는 테마마다 한 장): 다 불러온 뒤에만 깐다.
 * 그 전 · 실패하면 body 의 테마 바탕(하늘 · 테마 그라데이션) 그대로. 테마를 바꿀 때마다 부른다 (themes.ts useTheme).
 */
export function setPageBg(theme: string) {
  if (typeof document === 'undefined' || typeof Image === 'undefined') return;
  pageWant = theme;
  const old = document.querySelector<HTMLElement>('.pagebg');
  if (old && old.dataset.for !== theme) old.hidden = true;
  const url = PAGE[theme];
  if (!url) return;
  const im = new Image();
  im.onload = () => {
    if (pageWant !== theme) return;
    // 지금 있는 것을 다시 찾는다: 시작할 때 두 번 불리면(저장된 테마 → 서버 테마) 둘 다 '없음'으로 보고 두 장을 만들어, 테마를 바꿔도 예전 바탕이 위에 남았다
    let el = document.querySelector<HTMLElement>('.pagebg');
    if (!el) {
      el = document.createElement('div');
      el.className = 'pagebg';
      el.setAttribute('aria-hidden', 'true');
      document.body.prepend(el);
    }
    el.dataset.for = theme;
    el.style.backgroundImage = `url("${url}")`;
    el.hidden = false;
  };
  im.src = url;
}
