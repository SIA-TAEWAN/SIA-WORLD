// 캐릭터 그림: 시아열두길 대원 시트(games/twelve/public/art/hero-<id>.png)를 복사하지 않고 빌드할 때 가져온다.
// 시트 = 가로 5칸(서기 · 걷기 A · 걷기 B · 공격 · 구르기) × 세로 3줄(앞 · 옆(오른쪽) · 뒤), 칸 HERO_FRAME (열두길 src/scenes/art.ts 와 같다).
// 시트를 못 불러오면 얼굴 그림(shared/images/zodiac/face/<id>.webp, 실행 중에 불러옴), 그것도 안 되면 동그라미 + 이모지.
import type { Dir } from '../rules.ts';

type Ctx = CanvasRenderingContext2D;
const PI2 = Math.PI * 2;

/** 열두길 HERO_FRAME · HERO_ROWS · HERO_FRAMES 와 같은 값 */
export const HERO_FRAME = 192;
export const HERO_ROWS = { front: 0, side: 1, back: 2 } as const;
export const HERO_FRAMES = { stand: 0, walkA: 1, walkB: 2, attack: 3, roll: 4 } as const;
/** 칸 안에서 발이 닿는 높이 (열두길 setOrigin(0.5, 0.86)) */
const FOOT = 0.86;

export const EMOJI: Record<string, string> = {
  rat: '🐭', ox: '🐮', tiger: '🐯', rabbit: '🐰', dragon: '🐲', snake: '🐍', horse: '🐴', sheep: '🐑', monkey: '🐵', rooster: '🐔', dog: '🐶', pig: '🐷',
};
export const NAME: Record<string, string> = {
  rat: '쥐', ox: '소', tiger: '호랑이', rabbit: '토끼', dragon: '용', snake: '뱀', horse: '말', sheep: '양', monkey: '원숭이', rooster: '닭', dog: '개', pig: '돼지',
};
/** 이모지 대신 그릴 때 · 파티클 색 */
export const TINT: Record<string, string> = {
  rat: '#B9A7A0', ox: '#8A5A3A', tiger: '#F39A2E', rabbit: '#F5D7E3', dragon: '#56B37A', snake: '#7FBF4A', horse: '#B07A4A', sheep: '#F4EEDC', monkey: '#C98A55', rooster: '#E2533F', dog: '#D9A36A', pig: '#F6A8B8',
};

const SHEETS = import.meta.glob(['../../../twelve/public/art/hero-*.png', '!**/hero-cat.png'], { query: '?url', import: 'default', eager: true }) as Record<string, string>;
export const heroUrl = (id: string): string | null => SHEETS[`../../../twelve/public/art/hero-${id}.png`] ?? null;

/** HAPPY WORLD 최상위 (games/traffic/ 에서 두 단계 위) — 얼굴 그림은 실행 중에 shared/ 에서 */
export function faceUrl(id: string): string {
  if (typeof document === 'undefined') return '';
  // 게임 화면(games/traffic/) · 미리 보기(games/traffic/scripts/) 어디서 열어도 HAPPY WORLD 최상위의 shared/
  const u = new URL(document.baseURI), i = u.pathname.indexOf('/games/traffic/');
  const root = i >= 0 ? new URL(u.pathname.slice(0, i + 1), u.origin) : new URL('../../', u);
  return new URL(`shared/images/zodiac/face/${id}.webp`, root).href;
}

type Got = { im: HTMLImageElement; ok: boolean; bad: boolean };
const sheets = new Map<string, Got>(), faces = new Map<string, Got>();
let onArt: (() => void) | null = null;
/** 그림이 새로 불러와지면 부른다 (판 그림 다시 그리기) */
export const onArtLoad = (fn: () => void) => { onArt = fn; };
function load(map: Map<string, Got>, id: string, url: string | null): Got | null {
  let g = map.get(id);
  if (!g) {
    if (!url || typeof Image === 'undefined') return null;
    const im = new Image();
    g = { im, ok: false, bad: false };
    const gg = g;
    im.onload = () => { gg.ok = true; onArt?.(); };
    im.onerror = () => { gg.bad = true; onArt?.(); };
    im.src = url;
    map.set(id, g);
  }
  return g;
}
export const sheetOf = (id: string) => load(sheets, id, heroUrl(id));
export const faceOf = (id: string) => load(faces, id, faceUrl(id));
/** 판에 나올 친구들 그림을 미리 불러 둔다 */
export const preloadFriends = (ids: Iterable<string>) => { for (const id of ids) { sheetOf(id); faceOf(id); } };

/** 친구 한 마리의 자세 */
export interface Pose {
  /** 바라보는 쪽 · 'front' 는 앞을 보고 선 모습 (양쪽 줄 가운데 아기) */
  face: Dir | 'front';
  /** 서기 · 걷기 A · 걷기 B · 공격 */
  frame: 'stand' | 'walkA' | 'walkB' | 'attack';
}

/**
 * 친구 한 마리 (발 위치 fx, fy · 크기 = 그림 칸 높이 size). shadow: 발밑 그림자 진하기, alpha
 */
export function drawFriend(x: Ctx, id: string, fx: number, fy: number, size: number, pose: Pose, shadow = 0.3, alpha = 1) {
  if (alpha <= 0) return;
  x.save();
  x.globalAlpha = alpha;
  // 발밑 그림자
  if (shadow > 0) {
    x.fillStyle = `rgba(0,0,0,${shadow})`;
    x.beginPath(); x.ellipse(fx, fy - size * 0.01, size * 0.24, size * 0.07, 0, 0, PI2); x.fill();
  }
  const sh = sheetOf(id);
  if (sh?.ok) {
    const dir = pose.face;
    const row = dir === 'u' ? HERO_ROWS.back : dir === 'd' || dir === 'front' ? HERO_ROWS.front : HERO_ROWS.side;
    const col = HERO_FRAMES[pose.frame];
    x.translate(fx, fy);
    if (dir === 'l') x.scale(-1, 1);
    x.drawImage(sh.im, col * HERO_FRAME, row * HERO_FRAME, HERO_FRAME, HERO_FRAME, -size / 2, -size * FOOT, size, size);
    x.restore();
    return;
  }
  // 대신 그리기: 얼굴 그림 → 동그라미 + 이모지
  const r = size * 0.3, cy = fy - size * 0.36;
  const fc = faceOf(id);
  const hop = pose.frame === 'walkA' ? -size * 0.03 : pose.frame === 'walkB' ? size * 0.01 : 0;
  if (fc?.ok) {
    x.translate(fx, cy + hop);
    if (pose.face === 'l') x.scale(-1, 1);
    x.drawImage(fc.im, -r * 1.15, -r * 1.15, r * 2.3, r * 2.3);
  } else {
    x.fillStyle = TINT[id] ?? '#FFD34D';
    x.strokeStyle = '#2A1A10'; x.lineWidth = Math.max(1.5, size * 0.03);
    x.beginPath(); x.arc(fx, cy + hop, r, 0, PI2); x.fill(); x.stroke();
    x.textAlign = 'center'; x.textBaseline = 'middle';
    x.font = `${Math.round(r * 1.3)}px sans-serif`;
    x.fillText(EMOJI[id] ?? '?', fx, cy + hop + r * 0.05);
    // 바라보는 쪽 작은 점 (그림이 없을 때만)
    const v = pose.face === 'front' ? [0, 1] : { u: [0, -1], d: [0, 1], l: [-1, 0], r: [1, 0] }[pose.face];
    x.fillStyle = '#2A1A10';
    x.beginPath(); x.arc(fx + v[0] * r * 1.15, cy + hop + v[1] * r * 1.15, Math.max(1.5, r * 0.14), 0, PI2); x.fill();
  }
  x.restore();
}

/** 얼굴 아이콘 (결과 화면 · 오늘 빼낸 친구들): 실행 중에 shared/ 에서 불러오는 그림. 못 불러오면 이모지 */
export function faceImg(id: string, size = 28): HTMLElement {
  const im = document.createElement('img');
  im.src = faceUrl(id); im.alt = NAME[id] ?? ''; im.width = size; im.height = size; im.decoding = 'async'; im.draggable = false;
  im.onerror = () => {
    const s = document.createElement('span'); s.className = 'facefb'; s.textContent = EMOJI[id] ?? '❓';
    s.style.fontSize = Math.round(size * 0.8) + 'px';
    im.replaceWith(s);
  };
  return im;
}

/** 💫 (부딪힌 대장 머리 위) */
export function drawDizzy(x: Ctx, cx: number, cy: number, S: number, T: number, a: number) {
  x.save(); x.globalAlpha = Math.max(0, Math.min(1, a));
  for (let i = 0; i < 3; i++) {
    const t = T * 5 + (i / 3) * PI2;
    const X = cx + Math.cos(t) * S * 0.3, Y = cy + Math.sin(t) * S * 0.1;
    star(x, X, Y, S * 0.09, '#FFD34D');
  }
  x.restore();
}
export function star(x: Ctx, X: number, Y: number, z: number, col: string) {
  x.fillStyle = col; x.strokeStyle = '#2A1A10'; x.lineWidth = Math.max(1, z * 0.25);
  x.beginPath();
  for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + (i * Math.PI) / 5, rr = i % 2 ? z * 0.45 : z; x.lineTo(X + Math.cos(a) * rr, Y + Math.sin(a) * rr); }
  x.closePath(); x.fill(); x.stroke();
}

/** 하트 모양 길 */
export function heartPath(x: Ctx, X: number, Y: number, z: number) {
  x.beginPath();
  x.moveTo(X, Y + z * 0.9);
  x.bezierCurveTo(X - z * 1.4, Y - z * 0.1, X - z * 0.7, Y - z * 1.2, X, Y - z * 0.45);
  x.bezierCurveTo(X + z * 0.7, Y - z * 1.2, X + z * 1.4, Y - z * 0.1, X, Y + z * 0.9);
  x.closePath();
}
