// 장애물 · 보드 칸 그림 (SpriteCook 시트 → art/spritecook/pang/build.py 가 모은 game/art/blocks.webp · cells.webp · theme-cells.webp).
// 그림을 아직 못 불러왔거나 실패하면 sprite() 가 false 를 돌려주고, 부르는 쪽(app.js · themes.js)이 코드 그림을 그린다.
const CELL = { ice2: 0, ice1: 1, box1: 2, box2: 3, vine: 4, nut: 5, lock: 6, fog: 7, portalA: 8, portalB: 9, paint: 10 };
const COLS = 4, SIZE = 200, CELL_SIZE = 128;
function load(file) {
  const o = { img: null };
  if (typeof Image === 'undefined') return o;
  try { const im = new Image(); im.decoding = 'async'; im.onload = () => { o.img = im; }; im.src = file; } catch { /* 코드 그림으로 */ }
  return o;
}
const blocks = load(new URL('../game/art/blocks.webp', import.meta.url).href);
const cells = load(new URL('../game/art/cells.webp', import.meta.url).href);
const themeCells = load(new URL('../game/art/theme-cells.webp', import.meta.url).href);
/** theme-cells.webp 의 칸 차례 (윗줄 = 밝은 칸, 아랫줄 = 어두운 칸) */
const THEME_CELL = { jelly: 0, gem: 1, wood: 2, neon: 3, xmas: 4 };

/** 가운데가 원점인 곳에 한 변 size 로 그린다. 그림이 없으면 false */
export function sprite(x, name, size) {
  const im = blocks.img, i = CELL[name];
  if (!im || i === undefined) return false;
  x.drawImage(im, (i % COLS) * SIZE, Math.floor(i / COLS) * SIZE, SIZE, SIZE, -size / 2, -size / 2, size, size);
  return true;
}
/** 기본 테마 보드 칸 (왼쪽 위 X · Y, 한 변 S). 그림이 없으면 false */
export function cellSprite(x, X, Y, S, alt) {
  const im = cells.img;
  if (!im) return false;
  x.drawImage(im, alt ? CELL_SIZE : 0, 0, CELL_SIZE, CELL_SIZE, X + 1, Y + 1, S - 2, S - 2);
  return true;
}
/** 파는 테마의 보드 칸 (테마 id, 왼쪽 위 X · Y, 한 변 S). 그림이 없으면 false */
export function themeCellSprite(x, id, X, Y, S, alt) {
  const im = themeCells.img, i = THEME_CELL[id];
  if (!im || i === undefined) return false;
  x.drawImage(im, i * CELL_SIZE, alt ? 0 : CELL_SIZE, CELL_SIZE, CELL_SIZE, X + 1, Y + 1, S - 2, S - 2);
  return true;
}
let vineCv = null;
/** 덩굴: 가운데를 비워 묶인 정령의 얼굴이 보이게 한 것 (한 번 만들어 둔다). 그림이 없으면 null */
export function vineSprite() {
  const im = blocks.img;
  if (!im || typeof document === 'undefined') return null;
  if (!vineCv) {
    vineCv = document.createElement('canvas'); vineCv.width = vineCv.height = SIZE;
    const c = vineCv.getContext('2d'), h = SIZE / 2;
    c.drawImage(im, (CELL.vine % COLS) * SIZE, Math.floor(CELL.vine / COLS) * SIZE, SIZE, SIZE, 0, 0, SIZE, SIZE);
    const g = c.createRadialGradient(h, h, SIZE * 0.2, h, h, SIZE * 0.46);
    g.addColorStop(0, 'rgba(0,0,0,0.92)'); g.addColorStop(1, 'rgba(0,0,0,0)');
    c.globalCompositeOperation = 'destination-out'; c.fillStyle = g; c.fillRect(0, 0, SIZE, SIZE);
  }
  return vineCv;
}
const tinted = new Map();
/** 색을 입힌 자물쇠 (정령 색 col = 'r,g,b'). 한 번 만들어 둔다. 그림이 없으면 null */
export function lockSprite(col) {
  const im = blocks.img;
  if (!im || typeof document === 'undefined') return null;
  let cv = tinted.get(col);
  if (!cv) {
    cv = document.createElement('canvas'); cv.width = cv.height = SIZE;
    const c = cv.getContext('2d'), sx = (CELL.lock % COLS) * SIZE, sy = Math.floor(CELL.lock / COLS) * SIZE;
    c.drawImage(im, sx, sy, SIZE, SIZE, 0, 0, SIZE, SIZE);
    // 몸통(아래 2/3)만 정령 색으로 물들인다 — 고리는 쇠 색 그대로
    c.globalCompositeOperation = 'multiply'; c.fillStyle = 'rgb(' + col + ')'; c.fillRect(0, SIZE * 0.42, SIZE, SIZE);
    c.globalCompositeOperation = 'destination-in'; c.drawImage(im, sx, sy, SIZE, SIZE, 0, 0, SIZE, SIZE);
    tinted.set(col, cv);
  }
  return cv;
}
