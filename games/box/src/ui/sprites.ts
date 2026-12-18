// 기본 테마 판 그림 · 정령 둥지 · 화면 바탕 (SpriteCook 시트 → art/spritecook/box/build.py 가 모은 art/tiles.webp · bg.webp).
// 그림을 아직 못 불러왔거나 실패하면 tile() 이 false 를 돌려주고, 부르는 쪽(art.ts)이 코드 그림을 그린다.
type Ctx = CanvasRenderingContext2D;
const CELL = { floor: 0, floorAlt: 1, wall: 2, wallTop: 3, box: 4, boxOpen: 5, lid: 6, nest: 7 } as const;
export type TileName = keyof typeof CELL;
const COLS = 4, SIZE = 200;

let img: HTMLImageElement | null = null;
let version = 0;
if (typeof Image !== 'undefined') {
  try {
    const im = new Image();
    im.decoding = 'async';
    im.onload = () => { img = im; version++; };
    im.src = new URL('./art/tiles.webp', import.meta.url).href;
  } catch { /* 코드 그림으로 */ }
}
/** 그림을 불러오면 올라간다 (한 번 그려 두는 판 바탕을 다시 그리게) */
export const artVersion = () => version;

/** (X, Y) 에서 w × h 로 그린다. 그림이 없으면 false */
export function tile(x: Ctx, name: TileName, X: number, Y: number, w: number, h: number): boolean {
  if (!img) return false;
  const i = CELL[name];
  x.drawImage(img, (i % COLS) * SIZE, Math.floor(i / COLS) * SIZE, SIZE, SIZE, X, Y, w, h);
  return true;
}

/**
 * 화면 바탕 (밤의 정령 창고): 다 불러온 뒤에만 깐다 (그 전 · 실패하면 하늘 그대로). 기본 테마에서만 보인다 (style.css .pagebg).
 * 운영 빌드는 base './' 라 CSS 에 상대 url 을 두지 않고 여기서 전체 주소를 넣는다.
 */
export function mountPageBg() {
  if (typeof document === 'undefined' || document.querySelector('.pagebg')) return;
  const url = new URL('./art/bg.webp', import.meta.url).href;
  const im = new Image();
  im.onload = () => {
    const el = document.createElement('div');
    el.className = 'pagebg';
    el.setAttribute('aria-hidden', 'true');
    el.style.backgroundImage = `url("${url}")`;
    document.body.prepend(el);
  };
  im.src = url;
}
