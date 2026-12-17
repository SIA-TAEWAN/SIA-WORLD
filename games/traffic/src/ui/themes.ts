// 시아트래픽 테마: 판 틀 · 둘레 길 · 바위 · 판 바깥 장식만 바꾼다 (규칙과 상관없음, PRD 7).
// 판 바닥은 테마와 상관없이 floors.ts 대로 판마다 돌아가고, 캐릭터 그림 · 바라보는 방향은 모든 테마에서 그대로.
// 바위는 어느 테마에서나 '회색 돌' 이 바탕이라 캐릭터와 헷갈리지 않는다.
// 기본 '마을 마당' 은 시아마을 그림(tile-yard · n-rocks · n-tree · n-pine · n-flowers · n-bush)을 복사하지 않고 빌드 때 가져다 쓴다.
// 파는 테마 5종은 SpriteCook 그림 src/art/themes/<id>-road · rock0 · rock1 · deco0~3.webp (scripts/theme-art.py 가 굽는다).
// 그림을 못 불러오면 (또는 불러오기 전에는) 아래 코드 그림 · 이모지로 그린다. 판 테두리는 모든 테마가 코드 그림.
import { drawSeason, drawSnow } from '../../../../shared/season.js';
import { THEME_NAMES, type ThemeId } from './theme-data.ts';
export { THEME_IDS, THEME_PRICE, type ThemeId } from './theme-data.ts';


type Ctx = CanvasRenderingContext2D;
const PI2 = Math.PI * 2;

export function rr(x: Ctx, X: number, Y: number, w: number, h: number, r: number) {
  r = Math.max(0, Math.min(r, w / 2, h / 2));
  x.beginPath(); x.moveTo(X + r, Y); x.arcTo(X + w, Y, X + w, Y + h, r); x.arcTo(X + w, Y + h, X, Y + h, r); x.arcTo(X, Y + h, X, Y, r); x.arcTo(X, Y, X + w, Y, r); x.closePath();
}

// ---------- 시아마을 그림 ----------
const VILLAGE = import.meta.glob([
  '../../../village/public/art/tile-yard.png', '../../../village/public/art/n-rocks.png', '../../../village/public/art/n-tree.png',
  '../../../village/public/art/n-pine.png', '../../../village/public/art/n-flowers.png', '../../../village/public/art/n-bush.png',
], { query: '?url', import: 'default', eager: true }) as Record<string, string>;
export const VILLAGE_ART = ['tile-yard', 'n-rocks', 'n-tree', 'n-pine', 'n-flowers', 'n-bush'] as const;
export const villageUrl = (name: string): string | null => VILLAGE[`../../../village/public/art/${name}.png`] ?? null;
const vimg = new Map<string, HTMLImageElement>();
let onArt: (() => void) | null = null;
export const onThemeArt = (fn: () => void) => { onArt = fn; };
function village(name: string): HTMLImageElement | null {
  let im = vimg.get(name);
  if (!im) {
    const url = villageUrl(name);
    if (!url || typeof Image === 'undefined') return null;
    im = new Image();
    im.onload = () => { version++; onArt?.(); };
    im.src = url;
    vimg.set(name, im);
  }
  return im.complete && im.naturalWidth ? im : null;
}
export const preloadThemeArt = () => { for (const n of VILLAGE_ART) village(n); };

// ---------- 파는 테마 그림 (SpriteCook) ----------
const PACK = import.meta.glob('../art/themes/*.webp', { query: '?url', import: 'default', eager: true }) as Record<string, string>;
/** 테마 하나의 그림 이름: 길 무늬 · 바위 2 · 모서리 장식 4 (왼쪽 위 · 오른쪽 위 · 왼쪽 아래 · 오른쪽 아래) */
export const PACK_PARTS = ['road', 'rock0', 'rock1', 'deco0', 'deco1', 'deco2', 'deco3'] as const;
export const packUrl = (id: string, part: string): string | null => PACK[`../art/themes/${id}-${part}.webp`] ?? null;
const pimg = new Map<string, HTMLImageElement>();
function pack(id: string, part: string): HTMLImageElement | null {
  const key = `${id}-${part}`;
  let im = pimg.get(key);
  if (!im) {
    const url = packUrl(id, part);
    if (!url || typeof Image === 'undefined') return null;
    im = new Image();
    im.onload = () => { version++; onArt?.(); };
    im.src = url;
    pimg.set(key, im);
  }
  return im.complete && im.naturalWidth ? im : null;
}
const preloadPack = (id: string) => { for (const part of PACK_PARTS) pack(id, part); };
type Road = Theme['road']; type Rock = Theme['rock']; type Deco = Theme['deco'];
/** 길: 무늬 그림을 칸 3개 폭으로 깔기 (없으면 코드 그림) */
const packRoad = (id: string, fallback: Road): Road => (x, W, H, R, S) => {
  const im = pack(id, 'road');
  if (!im) { fallback(x, W, H, R, S); return; }
  const T = Math.max(8, Math.round(S * 3));
  for (let y = 0; y < H; y += T) for (let xx = 0; xx < W; xx += T) x.drawImage(im, xx, y, T + 0.5, T + 0.5);
};
/** 바위: 두 모양을 번갈아, 칸 안에 들어가게 (없으면 코드 그림) */
const packRock = (id: string, fallback: Rock): Rock => (x, cx, cy, S, i) => {
  const im = pack(id, i % 2 ? 'rock1' : 'rock0');
  if (!im) { fallback(x, cx, cy, S, i); return; }
  const k = Math.min(S * 0.9 / im.naturalWidth, S * 0.84 / im.naturalHeight);
  const w = im.naturalWidth * k, h = im.naturalHeight * k, by = cy + S * 0.42;
  x.fillStyle = 'rgba(0,0,0,.26)'; x.beginPath(); x.ellipse(cx, by - S * 0.04, w * 0.46, S * 0.09, 0, 0, PI2); x.fill();
  x.drawImage(im, cx - w / 2, by - h, w, h);
};
/** 모서리 장식 넷: 길 모서리 칸(R × R)에 조금 넘치게 (하나라도 없으면 코드 그림) */
const packDeco = (id: string, fallback: Deco): Deco => (x, W, H, R) => {
  const ims = [0, 1, 2, 3].map(i => pack(id, `deco${i}`));
  if (ims.some(im => !im)) { fallback(x, W, H, R); return; }
  const at: [number, number][] = [[R / 2, R / 2], [W - R / 2, R / 2], [R / 2, H - R / 2], [W - R / 2, H - R / 2]];
  const box = R * 1.12;
  ims.forEach((im, i) => {
    const k = Math.min(box / im!.naturalWidth, box / im!.naturalHeight);
    const w = im!.naturalWidth * k, h = im!.naturalHeight * k;
    // 캔버스 밖으로 잘리지 않게
    const px = Math.max(1, Math.min(W - w - 1, at[i][0] - w / 2)), py = Math.max(1, Math.min(H - h - 1, at[i][1] - h / 2));
    x.fillStyle = 'rgba(0,0,0,.2)'; x.beginPath(); x.ellipse(px + w / 2, py + h * 0.95, w * 0.4, h * 0.07, 0, 0, PI2); x.fill();
    x.drawImage(im!, px, py, w, h);
  });
};

export interface Theme {
  id: ThemeId;
  name: string;
  icon: string;
  desc: string;
  /** 화면 바탕 (없으면 하늘) */
  page?: string;
  /** 판 둘레 길 (W × H 캔버스 전체, 길 폭 R) — 판 칸은 그 위에 바닥으로 덮인다 */
  road(x: Ctx, W: number, H: number, R: number, S: number): void;
  /** 판과 길 사이 테두리 (판 칸 X, Y, w × h) */
  edge(x: Ctx, X: number, Y: number, w: number, h: number, S: number): void;
  /** 바위 한 칸 (가운데 cx, cy · 칸 S) */
  rock(x: Ctx, cx: number, cy: number, S: number, i: number): void;
  /** 판 바깥 네 모서리 장식 (누르기와 상관없음) */
  deco(x: Ctx, W: number, H: number, R: number): void;
  /** 판 위 덧장식 (사탕 지팡이 테두리 · 내리는 눈 · 네온 빛) */
  candy?: boolean; snow?: boolean; glow?: string;
}

// ---------- 바위 (회색 돌 바탕) ----------
function stone(x: Ctx, cx: number, cy: number, S: number, top: string, side: string, line: string) {
  const w = S * 0.74, h = S * 0.56;
  x.fillStyle = 'rgba(0,0,0,.28)'; x.beginPath(); x.ellipse(cx, cy + h * 0.42, w * 0.55, h * 0.2, 0, 0, PI2); x.fill();
  x.beginPath();
  x.moveTo(cx - w * 0.5, cy + h * 0.3);
  x.quadraticCurveTo(cx - w * 0.56, cy - h * 0.3, cx - w * 0.12, cy - h * 0.5);
  x.quadraticCurveTo(cx + w * 0.35, cy - h * 0.62, cx + w * 0.5, cy - h * 0.05);
  x.quadraticCurveTo(cx + w * 0.58, cy + h * 0.45, cx + w * 0.1, cy + h * 0.45);
  x.quadraticCurveTo(cx - w * 0.3, cy + h * 0.5, cx - w * 0.5, cy + h * 0.3);
  x.closePath();
  const g = x.createLinearGradient(0, cy - h * 0.5, 0, cy + h * 0.5); g.addColorStop(0, top); g.addColorStop(1, side);
  x.fillStyle = g; x.fill();
  x.lineWidth = Math.max(1.5, S * 0.045); x.strokeStyle = line; x.stroke();
  x.fillStyle = 'rgba(255,255,255,.35)'; x.beginPath(); x.ellipse(cx - w * 0.18, cy - h * 0.25, w * 0.14, h * 0.08, -0.4, 0, PI2); x.fill();
}
function rockBasic(x: Ctx, cx: number, cy: number, S: number) {
  const im = village('n-rocks');
  if (!im) { stone(x, cx, cy, S, '#B9B4AC', '#7D7870', '#2A1A10'); return; }
  const w = S * 1.02, h = w * (im.naturalHeight / im.naturalWidth);
  // 그림의 아래쪽(돌이 있는 곳)이 칸 가운데쯤에 오게
  x.drawImage(im, cx - w / 2, cy + S * 0.42 - h, w, h);
}
function rockJelly(x: Ctx, cx: number, cy: number, S: number) {
  stone(x, cx, cy, S, '#C9C3D6', '#8E87A3', '#5A2A58');
  x.fillStyle = 'rgba(255,184,217,.85)'; x.beginPath(); x.arc(cx + S * 0.12, cy - S * 0.14, S * 0.07, 0, PI2); x.fill();
}
function rockGem(x: Ctx, cx: number, cy: number, S: number, i: number) {
  stone(x, cx, cy, S, '#A9A6B8', '#6B6880', '#24104C');
  const cols = ['#FF6B9A', '#6BD0FF', '#B48BF0', '#7CE3A0'];
  const z = S * 0.1, X = cx + S * 0.08, Y = cy - S * 0.06;
  x.fillStyle = cols[i % cols.length]; x.beginPath(); x.moveTo(X, Y - z); x.lineTo(X + z, Y); x.lineTo(X, Y + z); x.lineTo(X - z, Y); x.closePath(); x.fill();
  x.strokeStyle = '#24104C'; x.lineWidth = Math.max(1, S * 0.02); x.stroke();
}
function rockWood(x: Ctx, cx: number, cy: number, S: number) {
  // 회색으로 칠한 나무 블록
  const w = S * 0.7, X = cx - w / 2, Y = cy - w / 2 + S * 0.02;
  x.fillStyle = 'rgba(0,0,0,.28)'; x.beginPath(); x.ellipse(cx, cy + w * 0.5, w * 0.55, S * 0.08, 0, 0, PI2); x.fill();
  rr(x, X, Y, w, w, S * 0.1); x.fillStyle = '#7F7A74'; x.fill();
  rr(x, X, Y, w, w * 0.82, S * 0.1); x.fillStyle = '#ABA59C'; x.fill();
  rr(x, X, Y, w, w, S * 0.1); x.lineWidth = Math.max(1.5, S * 0.045); x.strokeStyle = '#4A2A12'; x.stroke();
  x.strokeStyle = 'rgba(60,30,10,.25)'; x.lineWidth = Math.max(1, S * 0.025);
  for (let j = 0; j < 2; j++) { const y = Y + w * (0.3 + j * 0.25); x.beginPath(); x.moveTo(X + w * 0.15, y); x.lineTo(X + w * 0.85, y); x.stroke(); }
}
function rockNeon(x: Ctx, cx: number, cy: number, S: number) {
  stone(x, cx, cy, S, '#5A5A70', '#2E2E40', '#9AA0B8');
  x.save(); x.shadowColor = '#3CE0FF'; x.shadowBlur = S * 0.2; x.strokeStyle = 'rgba(60,224,255,.7)'; x.lineWidth = Math.max(1, S * 0.03);
  x.beginPath(); x.ellipse(cx, cy, S * 0.4, S * 0.3, 0, 0, PI2); x.stroke(); x.restore();
}
function rockXmas(x: Ctx, cx: number, cy: number, S: number) {
  stone(x, cx, cy, S, '#B9B4AC', '#7D7870', '#2A1A10');
  // 위에 쌓인 눈
  const w = S * 0.6;
  x.fillStyle = '#FFFFFF'; x.beginPath();
  x.ellipse(cx - S * 0.02, cy - S * 0.2, w * 0.5, S * 0.12, -0.08, 0, PI2); x.fill();
  x.strokeStyle = 'rgba(150,180,210,.7)'; x.lineWidth = Math.max(1, S * 0.02); x.stroke();
}

// ---------- 길 ----------
function roadBasic(x: Ctx, W: number, H: number, _R: number, S: number) {
  const im = village('tile-yard');
  if (im) {
    const T = S * 3;
    for (let y = 0; y < H; y += T) for (let xx = 0; xx < W; xx += T) x.drawImage(im, xx, y, T + 0.5, T + 0.5);
  } else { x.fillStyle = '#E2B97E'; x.fillRect(0, 0, W, H); }
}
function solidRoad(fill: string, dash: string | null, line = 'rgba(255,255,255,.55)') {
  return (x: Ctx, W: number, H: number, R: number, S: number) => {
    x.fillStyle = fill; x.fillRect(0, 0, W, H);
    if (!dash) return;
    // 길 가운데 점선
    x.save(); x.strokeStyle = dash; x.lineWidth = Math.max(2, S * 0.08); x.setLineDash([S * 0.3, S * 0.3]); x.lineCap = 'round';
    rr(x, R / 2, R / 2, W - R, H - R, R * 0.6); x.stroke(); x.restore();
    void line;
  };
}
function roadJelly(x: Ctx, W: number, H: number, R: number, S: number) {
  x.fillStyle = '#FFD6E8'; x.fillRect(0, 0, W, H);
  // 사탕 줄무늬
  x.save(); x.strokeStyle = 'rgba(255,255,255,.75)'; x.lineWidth = S * 0.22;
  for (let i = -H; i < W + H; i += S * 0.7) { x.beginPath(); x.moveTo(i, 0); x.lineTo(i - H, H); x.stroke(); }
  x.restore();
  x.fillStyle = 'rgba(242,100,156,.35)';
  for (let i = 0; i < 40; i++) { const px = ((i * 97) % 100) / 100 * W, py = ((i * 61) % 100) / 100 * H; x.beginPath(); x.arc(px, py, S * 0.05, 0, PI2); x.fill(); }
  void R;
}
function roadWood(x: Ctx, W: number, H: number, _R: number, S: number) {
  x.fillStyle = '#C99A62'; x.fillRect(0, 0, W, H);
  x.strokeStyle = 'rgba(90,50,20,.35)'; x.lineWidth = Math.max(1, S * 0.03);
  for (let y = 0; y < H; y += S * 0.5) { x.beginPath(); x.moveTo(0, y); x.lineTo(W, y); x.stroke(); }
  x.strokeStyle = 'rgba(90,50,20,.18)';
  for (let y = 0, k = 0; y < H; y += S * 0.5, k++) for (let xx = (k % 2) * S; xx < W; xx += S * 2) { x.beginPath(); x.moveTo(xx, y); x.lineTo(xx, y + S * 0.5); x.stroke(); }
}

// ---------- 판과 길 사이 테두리 ----------
function edgeLine(col: string, wid = 0.08, glow?: string) {
  return (x: Ctx, X: number, Y: number, w: number, h: number, S: number) => {
    x.save();
    if (glow) { x.shadowColor = glow; x.shadowBlur = S * 0.3; }
    rr(x, X - 1, Y - 1, w + 2, h + 2, S * 0.18); x.lineWidth = Math.max(2, S * wid); x.strokeStyle = col; x.stroke();
    x.restore();
  };
}
function edgeGem(x: Ctx, X: number, Y: number, w: number, h: number, S: number) {
  rr(x, X - 2, Y - 2, w + 4, h + 4, S * 0.16); x.lineWidth = Math.max(3, S * 0.12); x.strokeStyle = '#D9B45A'; x.stroke();
  x.lineWidth = Math.max(1, S * 0.03); x.strokeStyle = '#7A5A1A'; x.stroke();
}

// ---------- 바깥 장식 ----------
function decoBasic(x: Ctx, W: number, H: number, R: number) {
  const put = (name: string, cx: number, by: number, sz: number) => {
    const im = village(name);
    if (!im) return;
    const w = sz, h = w * (im.naturalHeight / im.naturalWidth);
    x.drawImage(im, cx - w / 2, by - h, w, h);
  };
  const s = R * 1.25;
  put('n-tree', R * 0.5, R * 1.02, s);
  put('n-pine', W - R * 0.5, R * 1.02, s);
  put('n-flowers', R * 0.5, H - R * 0.02, s * 0.95);
  put('n-bush', W - R * 0.5, H - R * 0.02, s * 0.95);
}
function decoEmoji(list: [string, string, string, string]) {
  return (x: Ctx, W: number, H: number, R: number) => {
    x.save(); x.textAlign = 'center'; x.textBaseline = 'middle'; x.font = `${Math.round(R * 0.72)}px sans-serif`;
    const at: [number, number][] = [[R / 2, R / 2], [W - R / 2, R / 2], [R / 2, H - R / 2], [W - R / 2, H - R / 2]];
    at.forEach(([cx, cy], i) => x.fillText(list[i], cx, cy + R * 0.04));
    x.restore();
  };
}
function decoNeon(x: Ctx, W: number, H: number, R: number) {
  const at: [number, number][] = [[R / 2, R / 2], [W - R / 2, R / 2], [R / 2, H - R / 2], [W - R / 2, H - R / 2]];
  const cols = ['#FF7BE0', '#3CE0FF', '#FFE45C', '#7CFF9A'];
  x.save();
  at.forEach(([cx, cy], i) => {
    x.shadowColor = cols[i]; x.shadowBlur = R * 0.4; x.strokeStyle = cols[i]; x.lineWidth = Math.max(2, R * 0.08);
    x.beginPath(); x.arc(cx, cy, R * 0.22, 0, PI2); x.stroke();
  });
  x.restore();
}

export const THEMES: Theme[] = [
  { id: 'basic', name: THEME_NAMES.basic, icon: '🏡', desc: '마을 흙길 둘레 · 이끼 바위 · 나무와 꽃 장식',
    road: roadBasic, edge: edgeLine('#5A3A1E', 0.07), rock: rockBasic, deco: decoBasic },
  { id: 'jelly', name: THEME_NAMES.jelly, icon: '🍬', desc: '말랑한 젤리 판 틀과 사탕 길',
    page: 'linear-gradient(180deg,#ffb8d9 0,#e7c8ff 300px,#ffe6f2 100%)',
    road: packRoad('jelly', roadJelly), edge: edgeLine('#F2649C', 0.12), rock: packRock('jelly', rockJelly), deco: packDeco('jelly', decoEmoji(['🍭', '🍬', '🧁', '🍩'])) },
  { id: 'gem', name: THEME_NAMES.gem, icon: '💎', desc: '금테 판 틀과 벨벳 길, 보석 박힌 바위',
    page: 'linear-gradient(180deg,#2c2f6e 0,#5a3f8c 300px,#8a6bb0 100%)',
    road: packRoad('gem', solidRoad('#4A1F5E', 'rgba(217,180,90,.55)')), edge: edgeGem, rock: packRock('gem', rockGem), deco: packDeco('gem', decoEmoji(['💎', '👑', '💍', '✨'])) },
  { id: 'wood', name: THEME_NAMES.wood, icon: '🪵', desc: '나무 판자 길과 나무 블록 바위',
    page: 'linear-gradient(180deg,#8fcf8a 0,#cfe8c2 300px,#f3e2bf 100%)',
    road: packRoad('wood', roadWood), edge: edgeLine('#4A2A12', 0.1), rock: packRock('wood', rockWood), deco: packDeco('wood', decoEmoji(['🧸', '🪀', '🚂', '🪁'])) },
  { id: 'neon', name: THEME_NAMES.neon, icon: '🌃', desc: '깜깜한 길에 빛나는 네온 판 틀',
    page: 'linear-gradient(180deg,#0b0b1e 0,#22123c 300px,#3a1450 100%)',
    road: packRoad('neon', solidRoad('#121232', 'rgba(255,123,224,.75)')), edge: edgeLine('#3CE0FF', 0.07, '#3CE0FF'), rock: packRock('neon', rockNeon), deco: packDeco('neon', decoNeon), glow: '#3CE0FF' },
  { id: 'xmas', name: THEME_NAMES.xmas, icon: '🎄', desc: '눈 덮인 길과 바위, 사탕 지팡이 테두리, 내리는 눈',
    page: 'linear-gradient(180deg,#1b2a5c 0,#3a2a60 300px,#7a1f2e 100%)',
    road: packRoad('xmas', solidRoad('#F4F8FF', 'rgba(150,180,210,.6)')), edge: edgeLine('#1E7A3A', 0.09), rock: packRock('xmas', rockXmas), deco: packDeco('xmas', decoEmoji(['🎄', '⛄', '🎁', '🔔'])), candy: true, snow: true },
];
export const themeOf = (id: string | null | undefined): Theme => THEMES.find(t => t.id === id) ?? THEMES[0];
export const isThemeId = (id: unknown): id is ThemeId => typeof id === 'string' && THEMES.some(t => t.id === id);

let current: Theme = THEMES[0];
let version = 0;
export const theme = () => current;
/** 테마가 바뀌거나 그림이 새로 불러와질 때마다 올라간다 (판 그림 캐시를 다시 만들게) */
export const themeVersion = () => version;
export function useTheme(id: string) {
  current = themeOf(id);
  version++;
  if (current.id === 'basic') preloadThemeArt(); else preloadPack(current.id);
  if (typeof document === 'undefined') return;
  document.body.style.background = current.page ? current.page + ' fixed' : '';
  document.body.dataset.theme = current.id;
}

/** 판 위 덧장식 (사탕 지팡이 테두리 · 내리는 눈). 캔버스 전체에 매 프레임 */
export function decorateBoard(x: Ctx, W: number, H: number, T: number) {
  const th = current;
  if (th.candy) {
    x.save(); x.lineWidth = 6; x.strokeStyle = '#ffffff'; rr(x, 3, 3, W - 6, H - 6, 14); x.stroke();
    x.setLineDash([10, 10]); x.lineDashOffset = -T * 6; x.strokeStyle = '#e0303a'; x.stroke(); x.restore();
  }
  if (!th.snow) drawSeason(x, W, H, T, Math.round((W * H) / 9000), 0.7); // 계절 꾸미기 (shared/season.js): 파는 눈 테마가 아니면 계절 것을 옅게
  if (th.snow) drawSnow(x, W, H, T, Math.round((W * H) / 5000), 0.85);
}
