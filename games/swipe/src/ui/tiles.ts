// 타일 그림: 지금 테마(themes.ts)로 칸 크기에 한 번 그려 두고 다시 쓴다. 숫자 · 색 · 정령 얼굴로 바로 구별된다.
import { COLOR, css, FONT } from '../../../../shared/theme.js';
import { onTheme, paintTile, rr, theme } from './themes.ts';

export { rr };
const GOLD_LIGHT = css(COLOR.primaryLight), GOLD_DEEP = css(COLOR.primaryDeep), INK = css(COLOR.ink), WHITE = css(COLOR.white);
const cache = new Map<string, HTMLCanvasElement>();
const drop = () => { for (const v of cache.values()) { v.width = 0; v.height = 0; } cache.clear(); };
onTheme(drop);
// 글꼴(Jua)이 늦게 오면 숫자를 다시 그린다 (Jua 는 글자 묶음마다 따로 받아서 숫자 묶음을 먼저 부른다)
try {
  void document.fonts?.ready.then(drop);
  void document.fonts?.load(`40px ${FONT}`, '0123456789+점').then(f => { if (f.length) drop(); }).catch(() => {});
} catch { /* 그대로 */ }

/** 숫자 v 타일 · 칸 크기 s (CSS px) · dpr. grey = 게임 끝 (점수 없는 1 · 2) */
export function tile(v: number, s: number, dpr: number, grey = false): HTMLCanvasElement {
  const px = Math.max(4, Math.round(s * dpr));
  const th = theme();
  const key = th.id + ':' + v + ':' + px + (grey ? 'g' : '');
  let c = cache.get(key);
  if (c) return c;
  if (cache.size > 160) drop();
  c = document.createElement('canvas');
  c.width = c.height = px;
  const x = c.getContext('2d')!;
  paintTile(x, v, px, th, FONT);
  if (grey) { x.globalCompositeOperation = 'source-atop'; x.fillStyle = 'rgba(70,66,86,0.55)'; x.fillRect(0, 0, px, px); }
  cache.set(key, c);
  return c;
}

/** 끝날 때 뒤집힌 타일 뒷면: 그 타일 점수 */
export function scoreTile(points: number, s: number, dpr: number): HTMLCanvasElement {
  const px = Math.max(4, Math.round(s * dpr));
  const key = 'pts:' + points + ':' + px;
  let c = cache.get(key);
  if (c) return c;
  c = document.createElement('canvas');
  c.width = c.height = px;
  const x = c.getContext('2d')!;
  const pad = px * 0.04, w = px - pad * 2;
  const g = x.createLinearGradient(0, pad, 0, pad + w); g.addColorStop(0, GOLD_LIGHT); g.addColorStop(1, GOLD_DEEP);
  rr(x, pad, pad, w, w, px * 0.18); x.fillStyle = g; x.fill(); x.lineWidth = Math.max(1, px * 0.04); x.strokeStyle = INK; x.stroke();
  const label = points.toLocaleString('ko-KR');
  let size = px * 0.3;
  x.font = `${Math.round(size)}px ${FONT}`;
  const tw = x.measureText(label).width, maxW = px * 0.84;
  if (tw > maxW) { size *= maxW / tw; x.font = `${Math.round(size)}px ${FONT}`; }
  x.textAlign = 'center'; x.textBaseline = 'middle'; x.lineJoin = 'round';
  x.lineWidth = Math.max(2, size * 0.18); x.strokeStyle = INK; x.strokeText(label, px / 2, px * 0.5);
  x.fillStyle = WHITE; x.fillText(label, px / 2, px * 0.5);
  x.font = `${Math.round(px * 0.14)}px ${FONT}`; x.fillStyle = INK; x.fillText('점', px / 2, px * 0.78);
  cache.set(key, c);
  return c;
}
