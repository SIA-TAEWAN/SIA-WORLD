// 정령 블록 칸 그림: 지금 테마(themes.ts)의 블록 그림을 칸 크기로 한 번 그려 두고 다시 쓴다. 칸이 작아도 색 + 모양으로 구별된다.
import * as SPR from '../../../pang/src/game/spirits.js';
import { SPIRITS } from '../rules.ts';
import { onArt, rr, theme, TILE } from './themes.ts';

export { rr, TILE };
const GREY: [string, string, string] = ['#B8B4C4', '#7E7990', '#3E3A4C'];

const cache = new Map<string, HTMLCanvasElement>();
// 기본 테마 블록 그림이 늦게 불러와지면 코드 그림으로 만들어 둔 칸을 버린다
onArt(() => cache.clear());
// 팡팡 정령 그림(얼굴)이 늦게 불러와질 때도 같다
SPR.onArt(() => cache.clear());
/** spirit 번호 (−1 = 회색: 게임 끝) · 칸 크기 s (CSS px) · dpr */
export function tile(spirit: number, s: number, dpr: number, grey = false): HTMLCanvasElement {
  const px = Math.max(4, Math.round(s * dpr));
  const th = theme();
  const key = (grey ? 'g' : th.id) + ':' + spirit + ':' + px;
  let c = cache.get(key);
  if (c) return c;
  if (cache.size > 120) { for (const v of cache.values()) { v.width = 0; v.height = 0; } cache.clear(); }
  c = document.createElement('canvas');
  c.width = c.height = px;
  const x = c.getContext('2d')!;
  const k = SPIRITS[spirit] ?? 'light';
  if (!grey) { th.tile(x, k, px); cache.set(key, c); return c; }
  // 게임 끝: 모든 테마에서 같은 회색 블록
  const [top, bot, line] = GREY;
  const pad = px * 0.04, w = px - pad * 2, r = px * 0.2;
  const g = x.createLinearGradient(0, pad, 0, pad + w);
  g.addColorStop(0, top); g.addColorStop(1, bot);
  rr(x, pad, pad, w, w, r); x.fillStyle = g; x.fill();
  x.lineWidth = Math.max(1, px * 0.05); x.strokeStyle = line; x.stroke();
  x.save();
  x.translate(px / 2, px / 2 + px * 0.02);
  const sc = (px * 0.7) / 50;
  x.scale(sc, sc);
  x.globalAlpha = 0.35;
  SPR.draw(x, k, 0.4, null, null);
  x.restore();
  rr(x, pad, pad, w, w, r); x.fillStyle = 'rgba(70,66,86,0.35)'; x.fill();
  cache.set(key, c);
  return c;
}
