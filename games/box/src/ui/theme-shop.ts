// 🎨 테마 창: 테마마다 작은 판 그림 · 이름 · 쓰기 / 사기 (해피코인 THEME_PRICE 개, 한 번 더 눌러 확인). 시아블록 theme-shop 과 같은 모양
import { ApiError, type BoxApi, type ThemeInfo } from '../net/api.ts';
import { parseLevel } from '../rules.ts';
import { drawBox, drawPlayer, nestGlow, paintStatic } from './art.ts';
import { onArt } from './sprites.ts';
import { rr, THEME_PRICE, THEMES, themeOf, useTheme, type Theme } from './themes.ts';

const KEY = 'sia:box:theme';
/** 지난번 테마를 먼저 입힌다 (서버 답을 기다리는 동안 화면이 바뀌어 보이지 않게) */
export function applySavedTheme() {
  try { useTheme(localStorage.getItem(KEY) ?? 'basic'); } catch { useTheme('basic'); }
}
export function applyTheme(id: string) {
  useTheme(themeOf(id).id);
  try { localStorage.setItem(KEY, themeOf(id).id); } catch { /* 저장 못 해도 계속 */ }
}

/** 작은 판: 벽 · 바닥 · 정령 · 상자 · 둥지 · 둥지 위 상자가 다 보이게 */
const MINI = parseLevel(['######', '#@$.*#', '######']);
export function preview(th: Theme, cv: HTMLCanvasElement, S = 22) {
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const b = MINI.board, W = b.w * S + 8, H = b.h * S + 8;
  cv.width = W * dpr; cv.height = H * dpr; cv.style.width = W + 'px'; cv.style.height = H + 'px';
  const x = cv.getContext('2d')!;
  x.scale(dpr, dpr);
  rr(x, 0, 0, W, H, 8); x.fillStyle = th.board; x.fill();
  if (th.frame) { x.lineWidth = 2; x.strokeStyle = th.frame; x.stroke(); }
  if (th.candy) { x.lineWidth = 3; x.strokeStyle = '#ffffff'; rr(x, 1.5, 1.5, W - 3, H - 3, 7); x.stroke(); x.setLineDash([5, 5]); x.strokeStyle = '#e0303a'; x.stroke(); x.setLineDash([]); }
  x.translate(4, 4);
  paintStatic(x, b, S, th);
  const at = (i: number): [number, number] => [(i % b.w + 0.5) * S, (Math.floor(i / b.w) + 0.5) * S];
  nestGlow(x, ...at(3 + b.w), S, 0.4, 0);
  const [px, py] = at(MINI.player);
  drawPlayer(x, 'fire', px, py, S, 0.4, [0, 1], 0, 0, 0);
  for (const bi of MINI.boxes) { const [cx, cy] = at(bi); drawBox(x, th, cx, cy, S, b.goal[bi] ? 1 : 0, 'heart', 0.4); }
}

// 테마 그림 시트는 쓸 때 불러온다: 늦게 온 그림으로 열려 있는 작은 판들을 다시 그린다
if (typeof document !== 'undefined') onArt(() => {
  for (const cv of document.querySelectorAll<HTMLCanvasElement>('canvas[data-pv]')) preview(themeOf(cv.dataset.pv), cv);
});

export interface ShopDeps {
  api: BoxApi;
  popup(html: string, bind?: (el: HTMLElement) => void): void;
  closePop(): void;
  toast(msg: string): void;
  sfx(name: string): void;
  /** 해피코인이 바뀌었을 때 (메인 화면 알약) */
  onCoins(n: number): void;
  /** 아직 메인 화면인가 — 답을 기다리는 사이 판이 시작됐으면 창을 다시 띄우지 않는다 */
  isHome(): boolean;
}

export async function openThemes(d: ShopDeps) {
  let info: ThemeInfo;
  try { info = await d.api.themes(); } catch { d.toast('테마를 불러오지 못했어요. 다시 해 주세요'); return; }
  if (!d.isHome()) return;
  applyTheme(info.current);
  let asking = '';
  let busy = false;
  const render = () => {
    const rows = THEMES.map(th => {
      const own = th.id === 'basic' || info.owned.includes(th.id);
      const using = info.current === th.id;
      const btn = using ? `<button class="btn small" disabled>쓰는 중</button>`
        : own ? `<button class="btn small" data-use="${th.id}">쓰기</button>`
          : asking === th.id ? `<button class="btn small primary" data-buy="${th.id}">🪙 ${THEME_PRICE} 내고 사기</button>`
            : `<button class="btn small" data-ask="${th.id}">🪙 ${THEME_PRICE} 사기</button>`;
      return `<div class="trow${using ? ' on' : ''}"><canvas data-pv="${th.id}" aria-hidden="true"></canvas>
        <div class="tname"><b>${th.icon} ${th.name}</b><small>${th.desc}</small></div>${btn}</div>`;
    }).join('');
    d.popup(`<h3>테마</h3>
      <div class="info">판 · 벽 · 상자 모양만 바뀌어요 · 내 해피코인 <b>🪙 ${info.siaCoins.toLocaleString('ko-KR')}</b></div>
      <div class="tlist">${rows}</div>
      <div class="col"><button class="btn" id="tClose">닫기</button></div>`, el => {
      for (const cv of el.querySelectorAll<HTMLCanvasElement>('canvas[data-pv]')) preview(themeOf(cv.dataset.pv), cv);
      el.querySelector('#tClose')!.addEventListener('click', () => { open = false; d.closePop(); });
      for (const b of el.querySelectorAll<HTMLElement>('[data-ask]')) b.addEventListener('click', () => { asking = b.dataset.ask!; render(); });
      for (const b of el.querySelectorAll<HTMLElement>('[data-use]')) b.addEventListener('click', () => { b.classList.add('wait'); void use(b.dataset.use!); });
      for (const b of el.querySelectorAll<HTMLElement>('[data-buy]')) b.addEventListener('click', () => { b.classList.add('wait'); void buy(b.dataset.buy!); });
    });
  };
  const use = async (id: string) => {
    if (busy) return;
    busy = true;
    try { info.current = await d.api.setTheme(id); applyTheme(info.current); }
    catch { d.toast('테마를 바꾸지 못했어요. 다시 해 주세요'); }
    busy = false; asking = ''; if (open && d.isHome()) render();
  };
  const buy = async (id: string) => {
    if (busy) return;
    busy = true;
    try {
      const r = await d.api.buyTheme(id);
      // 산 것이든 이미 가진 것이든 서버가 준 목록으로 (다른 기기에서 이미 산 테마면 쓰기 단추로 바뀐다)
      info = { owned: r.owned ?? info.owned, current: r.current ?? info.current, price: r.price ?? info.price, siaCoins: r.siaCoins };
      d.onCoins(r.siaCoins);
      if (r.ok) { applyTheme(r.current); d.sfx('boxTheme'); d.toast(`${themeOf(id).name} 테마를 샀어요`); }
      else if (r.reason === 'coin') d.toast(`해피코인이 모자라요 (🪙 ${THEME_PRICE}개 필요)`);
      else if (r.reason === 'owned') d.toast('이미 산 테마예요');
    } catch (e) {
      d.toast(e instanceof ApiError ? '살 수 없는 테마예요' : '테마를 사지 못했어요. 다시 해 주세요');
    }
    busy = false; asking = ''; if (open && d.isHome()) render();
  };
  // 닫기를 누른 뒤 늦게 온 답이 창을 다시 열지 않게
  let open = true;
  render();
}
