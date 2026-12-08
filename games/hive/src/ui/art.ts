// 시아벌집 그림. 기존 게임 그림을 복사하지 않고 원래 자리에서 빌드할 때 가져온다 (import.meta.glob ?url, 시아트래픽과 같은 방식):
//   내 편 = 시아열두길 대원 시트 games/twelve/public/art/hero-<id>.png (가로 5칸: 서기 · 걷기 A · 걷기 B · 공격 · 구르기 × 세로 3줄: 앞 · 옆(오른쪽) · 뒤)
//   요괴 = 시아카드배틀 games/card/public/art/e-<이름>.png + 맞는 그림 -hit, 장의 마지막 판 대장 = b-<이름>.png / -hit
//   도깨비불 = e-wisp · 바닥 = 열두길 구역 바닥 floor-r01~r12 · 판 바깥 장식 = deco-r01~r12 · 바위 = 시아마을 n-rocks · 베기 = 시아디펜스 fx-slash · 쓰러짐 fx-pop
// 이 게임 그림 (public/art, art/build.py 로 만든다): 벌집 칸 hex-<테마>.webp · 판 바깥 바탕 bg-<테마>.webp · 돌장승 totem.webp
// 그림을 못 불러오면 코드로 그린 모양으로 대신 (ASSETS.md).
import { COLOR, css } from '../../../../shared/theme.js';

type Ctx = CanvasRenderingContext2D;
const PI2 = Math.PI * 2;
const INK = css(COLOR.outline);

/** 열두길 HERO_FRAME · 줄 · 칸 (traffic art.ts 와 같다) */
export const HERO_FRAME = 192;
const HERO_ROWS = { front: 0, side: 1, back: 2 } as const;
const HERO_COLS = { stand: 0, walkA: 1, walkB: 2, attack: 3 } as const;
/** 칸 안에서 발이 닿는 높이 (열두길 setOrigin(0.5, 0.86)) */
const FOOT = 0.86;

/** 장(10판)마다 내 편 띠: 1장 쥐 … 12장 돼지, 13장부터 다시 */
export const ZOD = ['rat', 'ox', 'tiger', 'rabbit', 'dragon', 'snake', 'horse', 'sheep', 'monkey', 'rooster', 'dog', 'pig'] as const;
export const ZOD_NAME: Record<string, string> = {
  rat: '쥐', ox: '소', tiger: '호랑이', rabbit: '토끼', dragon: '용', snake: '뱀', horse: '말', sheep: '양', monkey: '원숭이', rooster: '닭', dog: '개', pig: '돼지',
};
export const EMOJI: Record<string, string> = {
  rat: '🐭', ox: '🐮', tiger: '🐯', rabbit: '🐰', dragon: '🐲', snake: '🐍', horse: '🐴', sheep: '🐑', monkey: '🐵', rooster: '🐔', dog: '🐶', pig: '🐷',
};
/** 장 이름 (열두길 구역 이름) */
export const REGION = ['쥐의 들판', '소의 논밭', '호랑이 고개', '토끼의 달동산', '용의 연못', '뱀의 늪', '말의 초원', '양의 구름언덕', '원숭이 숲', '닭의 해돋이 마을', '개의 산성', '돼지의 염라전'];
export const chapterOf = (stage: number) => Math.ceil(Math.max(1, stage) / 10);
const r12 = (stage: number) => (chapterOf(stage) - 1) % 12;
export const zodOf = (stage: number) => ZOD[r12(stage)];
export const regionName = (stage: number) => `${chapterOf(stage)}장 · ${REGION[r12(stage)]}`;

/** 일반 요괴 모습 (판 번호로 하나, 규칙과 상관없음) */
const FOES = ['club', 'fox', 'skeleton', 'water', 'bamboo', 'guard', 'spirit', 'imp'] as const;
export const foeOf = (stage: number) => FOES[(Math.max(1, stage) * 3 + chapterOf(stage)) % FOES.length];
/** 장의 마지막 판 대장 (장마다) */
const BOSSES = ['bigDokkaebi', 'gumiho', 'jangsanbeom', 'imugi', 'centipede', 'dueoksini', 'gangcheori', 'yagwanggwi', 'bulgasal', 'guardCaptain', 'reaper', 'yeomra'] as const;
export const bossOf = (stage: number): string | null => (stage % 10 === 0 ? BOSSES[r12(stage)] : null);

// ---------- 그림 불러오기 ----------
const G = import.meta.glob([
  '../../../twelve/public/art/hero-*.png', '!**/hero-cat.png',
  '../../../twelve/public/art/floor-r*.png', '../../../twelve/public/art/deco-r*.png',
  '../../../card/public/art/e-{club,fox,skeleton,water,bamboo,guard,spirit,imp,wisp}{,-hit}.{png,webp}',
  '../../../card/public/art/b-*.png',
  '../../../defense/public/art/fx-{slash,pop}.png',
  '../../../village/public/art/n-rocks.png',
], { query: '?url', import: 'default', eager: true }) as Record<string, string>;
// 시아카드배틀 요괴 그림은 일부가 webp 로 바뀌었다 (12-08) — png 이름으로 찾고 없으면 같은 이름의 webp
const OWN = 'own:';
const url = (path: string): string | null => path.startsWith(OWN) ? `${import.meta.env.BASE_URL}art/${path.slice(OWN.length)}` : G[`../../../${path}`] ?? G[`../../../${path.replace(/\.png$/, '.webp')}`] ?? null;

type Got = { im: HTMLImageElement; ok: boolean; bad: boolean };
const cache = new Map<string, Got>();
let onArt: (() => void) | null = null;
/** 그림이 새로 불러와지면 (판 그림 다시 만들기) */
export const onArtLoad = (fn: () => void) => { onArt = fn; };
function img(path: string): Got | null {
  let g = cache.get(path);
  if (!g) {
    const u = url(path);
    if (!u || typeof Image === 'undefined') return null;
    const im = new Image();
    g = { im, ok: false, bad: false };
    const gg = g;
    im.onload = () => { gg.ok = true; onArt?.(); };
    im.onerror = () => { gg.bad = true; onArt?.(); };
    im.src = u;
    cache.set(path, g);
  }
  return g;
}
const ready = (path: string) => { const g = img(path); return g?.ok ? g.im : null; };
const two = (n: number) => String(n).padStart(2, '0');
export const floorImg = (stage: number) => ready(`twelve/public/art/floor-r${two(r12(stage) + 1)}.png`);
export const decoImg = (stage: number) => ready(`twelve/public/art/deco-r${two(r12(stage) + 1)}.png`);
export const slashImg = () => ready('defense/public/art/fx-slash.png');
export const popImg = () => ready('defense/public/art/fx-pop.png');
/** 벌집 칸 시트 (public/art/hex-<테마>.webp): 가로 4칸 = 빈 칸 · 내 편 · 요괴 · 바위 바닥. 한 칸 w × h 안에 반지름 R 인 칸이 가운데 (art/build.py 와 같은 수) */
export const HEX_SHEET = { R: 96, w: 200, h: 216 } as const;
export const hexSheet = (theme: string) => ready(`${OWN}hex-${theme}.webp`);
/** 판 바깥 바탕 무늬 (public/art/bg-<테마>.webp, 이어 붙는 그림 · 작은 칸 한 변 BG_CELL px) */
export const BG_CELL = 64;
export const boardBg = (theme: string) => ready(`${OWN}bg-${theme}.webp`);
/** 테마 칸 그림들을 불러 둔다 (테마 창의 작은 판용). 다 불러오거나 못 불러오면 끝난다 */
export function loadHexSheets(themes: readonly string[], waitMs = 1500): Promise<void> {
  const gs = themes.map(t => img(`${OWN}hex-${t}.webp`)).filter((g): g is Got => !!g && !g.ok && !g.bad);
  if (!gs.length) return Promise.resolve();
  return new Promise(done => {
    let left = gs.length;
    const one = () => { if (--left <= 0) done(); };
    for (const g of gs) { g.im.addEventListener('load', one, { once: true }); g.im.addEventListener('error', one, { once: true }); }
    setTimeout(done, waitMs);
  });
}
/** 판에 쓸 그림을 미리 불러 둔다 */
export function preload(stage: number) {
  img(`twelve/public/art/hero-${zodOf(stage)}.png`);
  img(`twelve/public/art/floor-r${two(r12(stage) + 1)}.png`);
  img(`twelve/public/art/deco-r${two(r12(stage) + 1)}.png`);
  img(`${OWN}totem.webp`);
  const f = foeOf(stage);
  img(`card/public/art/e-${f}.png`); img(`card/public/art/e-${f}-hit.png`);
  img('card/public/art/e-wisp.png'); img('card/public/art/e-wisp-hit.png');
  const b = bossOf(stage);
  if (b) { img(`card/public/art/b-${b}.png`); img(`card/public/art/b-${b}-hit.png`); }
  img('defense/public/art/fx-slash.png'); img('defense/public/art/fx-pop.png'); img('village/public/art/n-rocks.png');
}

// ---------- 벌집 칸 ----------
/** 뾰족한 꼭짓점이 위인 육각형 길 (가운데 cx, cy · 반지름 R) */
export function hexPath(x: Ctx, cx: number, cy: number, R: number) {
  x.beginPath();
  for (let k = 0; k < 6; k++) {
    const a = Math.PI / 6 + (k * Math.PI) / 3;
    const px = cx + R * Math.cos(a), py = cy + R * Math.sin(a);
    if (k) x.lineTo(px, py); else x.moveTo(px, py);
  }
  x.closePath();
}

// ---------- 내 편 ----------
/** 바라보는 쪽: 방향 글자 번호(0 오른쪽 · 1 오른쪽 아래 · 2 왼쪽 아래 · 3 왼쪽 · 4 왼쪽 위 · 5 오른쪽 위) → 줄 · 뒤집기 */
export function faceOfDir(d: number): { row: keyof typeof HERO_ROWS; flip: boolean } {
  if (d === 0) return { row: 'side', flip: false };
  if (d === 3) return { row: 'side', flip: true };
  if (d === 1 || d === 2) return { row: 'front', flip: d === 2 };
  return { row: 'back', flip: d === 4 };
}
export type HeroFrame = keyof typeof HERO_COLS;

/** 시트 한 칸을 붉게 물들인 그림 (그림이 있는 곳만). 캔버스 하나를 돌려 쓴다 */
let tintCv: HTMLCanvasElement | null = null;
function tintFrame(sh: HTMLImageElement, sx: number, sy: number, a: number): HTMLCanvasElement | null {
  try {
    if (!tintCv) { tintCv = document.createElement('canvas'); tintCv.width = HERO_FRAME; tintCv.height = HERO_FRAME; }
    const t = tintCv.getContext('2d');
    if (!t) return null;
    t.globalCompositeOperation = 'source-over';
    t.clearRect(0, 0, HERO_FRAME, HERO_FRAME);
    t.drawImage(sh, sx, sy, HERO_FRAME, HERO_FRAME, 0, 0, HERO_FRAME, HERO_FRAME);
    t.globalCompositeOperation = 'source-atop';
    t.fillStyle = `rgba(232,106,90,${a})`;
    t.fillRect(0, 0, HERO_FRAME, HERO_FRAME);
    t.globalCompositeOperation = 'source-over';
    return tintCv;
  } catch { return null; }
}

/** 내 편 한 명 (발 위치 fx, fy · 그림 칸 크기 size) */
export function drawHero(x: Ctx, id: string, fx: number, fy: number, size: number, dir: number, frame: HeroFrame, alpha = 1, flash = 0) {
  if (alpha <= 0) return;
  x.save();
  x.globalAlpha = alpha;
  x.fillStyle = 'rgba(0,0,0,.25)';
  x.beginPath(); x.ellipse(fx, fy - size * 0.01, size * 0.22, size * 0.065, 0, 0, PI2); x.fill();
  const sh = ready(`twelve/public/art/hero-${id}.png`);
  const f = faceOfDir(dir);
  if (sh) {
    x.translate(fx, fy);
    if (f.flip && f.row === 'side') x.scale(-1, 1);
    const sx = HERO_COLS[frame] * HERO_FRAME, sy = HERO_ROWS[f.row] * HERO_FRAME;
    // 맞은 번쩍임은 따로 만든 캔버스에서 물들여 그린다 — 판 캔버스에 바로 source-atop 을 하면 칸·이웃까지 네모로 물든다
    const tinted = flash > 0 ? tintFrame(sh, sx, sy, Math.min(0.8, flash)) : null;
    if (tinted) x.drawImage(tinted, -size / 2, -size * FOOT, size, size);
    else x.drawImage(sh, sx, sy, HERO_FRAME, HERO_FRAME, -size / 2, -size * FOOT, size, size);
  } else {
    // 대신 그리기: 동그라미 + 이모지
    const r = size * 0.28, cy = fy - size * 0.34 + (frame === 'walkA' ? -size * 0.03 : 0);
    x.fillStyle = flash > 0 ? css(COLOR.lose) : '#FFE6EE';
    x.strokeStyle = INK; x.lineWidth = Math.max(1.5, size * 0.03);
    x.beginPath(); x.arc(fx, cy, r, 0, PI2); x.fill(); x.stroke();
    x.textAlign = 'center'; x.textBaseline = 'middle'; x.font = `${Math.round(r * 1.3)}px sans-serif`;
    x.fillText(EMOJI[id] ?? '🐾', fx, cy + r * 0.05);
  }
  x.restore();
}

// ---------- 요괴 ----------
export type FoeLook = 'foe' | 'wisp' | 'boss';
/** 요괴 하나 (발 위치 fx, fy · 크기 size). hit = 맞는 그림, flash = 붉은 번쩍임, bob = 들썩임 박자 */
export function drawFoe(x: Ctx, stage: number, look: FoeLook, fx: number, fy: number, size: number, T: number, bob: number, hit = false, alpha = 1, flip = false) {
  if (alpha <= 0) return;
  const name = look === 'wisp' ? 'wisp' : look === 'boss' ? bossOf(stage) ?? foeOf(stage) : foeOf(stage);
  const pre = look === 'boss' && bossOf(stage) ? 'b' : 'e';
  const im = (hit ? ready(`card/public/art/${pre}-${name}-hit.png`) : null) ?? ready(`card/public/art/${pre}-${name}.png`);
  x.save();
  x.globalAlpha = alpha;
  const s = size * (look === 'boss' ? 1.18 : look === 'wisp' ? 0.95 : 1);
  const lift = look === 'wisp' ? size * (0.1 + 0.05 * Math.sin(T * 3 + bob)) : Math.abs(Math.sin(T * 2.2 + bob)) * size * 0.025;
  x.fillStyle = 'rgba(0,0,0,.22)';
  x.beginPath(); x.ellipse(fx, fy - size * 0.01, size * 0.22, size * 0.06, 0, 0, PI2); x.fill();
  x.translate(fx, fy - lift);
  if (hit) x.translate((Math.random() - 0.5) * size * 0.06, 0);
  if (flip) x.scale(-1, 1);
  if (im) x.drawImage(im, -s / 2, -s * 0.92, s, s);
  else {
    // 대신 그리기: 뿔 달린 청록 도깨비 얼굴 (도깨비불은 푸른 불꽃)
    const r = s * 0.27, cy = -s * 0.36;
    if (look === 'wisp') {
      x.fillStyle = 'rgba(110,200,255,.85)'; x.beginPath(); x.moveTo(0, cy - r * 1.6); x.quadraticCurveTo(r * 1.2, cy, 0, cy + r); x.quadraticCurveTo(-r * 1.2, cy, 0, cy - r * 1.6); x.fill();
    } else {
      x.fillStyle = hit ? '#FFB3A8' : '#7FD1C2'; x.strokeStyle = INK; x.lineWidth = Math.max(1.5, s * 0.03);
      x.beginPath(); x.moveTo(-r * 0.6, cy - r * 0.7); x.lineTo(-r * 0.3, cy - r * 1.35); x.lineTo(0, cy - r * 0.8); x.lineTo(r * 0.3, cy - r * 1.35); x.lineTo(r * 0.6, cy - r * 0.7); x.fill(); x.stroke();
      x.beginPath(); x.arc(0, cy, r, 0, PI2); x.fill(); x.stroke();
      x.fillStyle = INK; x.beginPath(); x.arc(-r * 0.35, cy - r * 0.1, r * 0.12, 0, PI2); x.arc(r * 0.35, cy - r * 0.1, r * 0.12, 0, PI2); x.fill();
    }
  }
  x.restore();
}

/** 돌장승 (public/art/totem.webp: 192px 2칸 = 보통 · 맞음). 못 불러오면 코드로 그린 돌기둥 얼굴 */
export function drawTotem(x: Ctx, fx: number, fy: number, size: number, hit = false, alpha = 1) {
  if (alpha <= 0) return;
  x.save();
  x.globalAlpha = alpha;
  x.fillStyle = 'rgba(0,0,0,.25)';
  x.beginPath(); x.ellipse(fx, fy - size * 0.01, size * 0.24, size * 0.065, 0, 0, PI2); x.fill();
  if (hit) x.translate((Math.random() - 0.5) * size * 0.05, 0);
  const sheet = ready(`${OWN}totem.webp`);
  const s = size * 0.95;
  if (sheet) {
    const cell = sheet.naturalHeight;
    x.drawImage(sheet, hit ? cell : 0, 0, cell, cell, fx - s / 2, fy - s * 0.955, s, s);
  } else {
    const w = s * 0.34, h = s * 0.78;
    x.fillStyle = hit ? '#C9A39E' : '#A8AEB5'; x.strokeStyle = INK; x.lineWidth = Math.max(1.5, s * 0.03);
    x.beginPath(); x.roundRect?.(fx - w / 2, fy - h, w, h, w * 0.4); x.fill(); x.stroke();
    x.fillStyle = INK;
    x.beginPath(); x.arc(fx - w * 0.2, fy - h * 0.72, w * 0.07, 0, PI2); x.arc(fx + w * 0.2, fy - h * 0.72, w * 0.07, 0, PI2); x.fill();
    x.lineWidth = Math.max(1, s * 0.02); x.beginPath(); x.arc(fx, fy - h * 0.6, w * 0.22, 0.15 * Math.PI, 0.85 * Math.PI); x.stroke();
  }
  x.restore();
}

/** 바위 (시아마을 n-rocks, 못 불러오면 회색 돌 무더기) */
export function drawRock(x: Ctx, cx: number, cy: number, R: number, gem = false, snow = false) {
  const im = gem ? null : ready('village/public/art/n-rocks.png');
  x.save();
  if (im) {
    const h = R * 1.55, w = (h * im.naturalWidth) / im.naturalHeight;
    x.drawImage(im, cx - w / 2, cy - h * 0.62, w, h);
    if (snow) { const cap = snowCap(im); if (cap) x.drawImage(cap, cx - w / 2, cy - h * 0.62, w, h); }
  } else {
    const stones: [number, number, number][] = [[-0.32, 0.18, 0.42], [0.3, 0.2, 0.38], [0, -0.12, 0.5]];
    for (const [dx, dy, r] of stones) {
      x.fillStyle = gem ? (dx < 0 ? '#9C6BEA' : dx > 0 ? '#4FB6E8' : '#F05C9A') : '#A9A39A';
      x.strokeStyle = INK; x.lineWidth = Math.max(1.2, R * 0.06);
      x.beginPath(); x.ellipse(cx + dx * R, cy + dy * R, r * R, r * R * 0.8, 0, 0, PI2); x.fill(); x.stroke();
      x.fillStyle = 'rgba(255,255,255,.45)'; x.beginPath(); x.ellipse(cx + dx * R - r * R * 0.3, cy + dy * R - r * R * 0.3, r * R * 0.25, r * R * 0.15, -0.5, 0, PI2); x.fill();
    }
  }
  if (snow && !im) {
    x.fillStyle = '#FFFFFF'; x.strokeStyle = 'rgba(150,180,210,.7)'; x.lineWidth = Math.max(1, R * 0.04);
    x.beginPath(); x.ellipse(cx, cy - R * 0.42, R * 0.5, R * 0.16, 0, 0, PI2); x.fill(); x.stroke();
  }
  x.restore();
}

/** 바위 그림 윤곽의 위쪽 가장자리에만 얹히는 눈 (그림과 같은 크기의 캔버스, 한 번 만들어 둔다) */
const caps = new WeakMap<HTMLImageElement, HTMLCanvasElement | null>();
function snowCap(im: HTMLImageElement): HTMLCanvasElement | null {
  if (caps.has(im)) return caps.get(im)!;
  let out: HTMLCanvasElement | null = null;
  try {
    const W = im.naturalWidth, H = im.naturalHeight, d = Math.max(3, Math.round(H * 0.05));
    const mk = () => { const c = document.createElement('canvas'); c.width = W; c.height = H; return c; };
    // 1) 눈 띠 = 돌 윤곽 − 아래로 d 만큼 민 윤곽 (위에서 d px 두께)
    const band = mk(), b = band.getContext('2d')!;
    b.drawImage(im, 0, 0);
    b.globalCompositeOperation = 'source-in'; b.fillStyle = '#fff'; b.fillRect(0, 0, W, H);
    b.globalCompositeOperation = 'destination-out'; b.drawImage(im, 0, d);
    // 2) 아래 가장자리를 물결로 늘어뜨리고 (조금씩 아래로 겹쳐 그림) 옅은 하늘색 그림자 + 윗면 광택
    out = mk(); const o = out.getContext('2d')!;
    o.globalAlpha = 0.55; o.filter = 'blur(0.6px)';
    for (let k = 1; k <= 3; k++) o.drawImage(band, 0, Math.round(d * 0.25 * k));
    o.globalAlpha = 1; o.filter = 'none';
    o.globalCompositeOperation = 'source-in'; o.fillStyle = '#B9D3EA'; o.fillRect(0, 0, W, H);
    o.globalCompositeOperation = 'source-over'; o.drawImage(band, 0, 0);
    // 돌 밖으로 나간 부분은 잘라 낸다
    o.globalCompositeOperation = 'destination-in'; o.drawImage(im, 0, 0);
  } catch { out = null; }
  caps.set(im, out);
  return out;
}

/** 베기 (시아디펜스 fx-slash, 못 불러오면 흰 호) — t 0→1 */
export function drawSlash(x: Ctx, cx: number, cy: number, R: number, t: number) {
  if (t <= 0 || t >= 1) return;
  const im = slashImg();
  x.save();
  x.globalAlpha = 1 - t;
  x.translate(cx, cy); x.rotate(t * Math.PI * 1.6);
  const s = R * (2.2 + t * 1.2);
  if (im) x.drawImage(im, -s / 2, -s / 2, s, s);
  else {
    x.strokeStyle = '#FFFFFF'; x.lineWidth = R * 0.18; x.lineCap = 'round';
    x.beginPath(); x.arc(0, 0, s * 0.4, 0, Math.PI * 1.3); x.stroke();
  }
  x.restore();
}
/** 쓰러짐 펑 (fx-pop) — t 0→1 */
export function drawPop(x: Ctx, cx: number, cy: number, R: number, t: number) {
  if (t <= 0 || t >= 1) return;
  const im = popImg();
  x.save();
  x.globalAlpha = 1 - t;
  const s = R * (1.2 + t * 1.3);
  if (im) x.drawImage(im, cx - s / 2, cy - s / 2, s, s);
  else { x.fillStyle = '#FFF4C2'; x.beginPath(); x.arc(cx, cy, s * 0.4, 0, PI2); x.fill(); }
  x.restore();
}
