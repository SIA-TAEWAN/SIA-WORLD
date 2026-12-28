// 🎨 테마 창: 테마마다 작은 상자 그림 · 이름 · 쓰기 / 사기 (해피코인 THEME_PRICE 개, 한 번 더 눌러 확인) — 시아블록과 같은 창
import { ApiError, type FruitApi, type ThemeInfo } from '../net/api.ts';
import { drawFruit } from './art.ts';
import { drawBox, loadBoxArt, rr, THEME_PRICE, THEMES, themeOf, useTheme, type Theme } from './themes.ts';

const KEY = 'sia:fruit:theme';
/** 지난번 테마를 먼저 입힌다 (서버 답을 기다리는 동안 화면이 바뀌어 보이지 않게) */
export function applySavedTheme() {
  try { useTheme(localStorage.getItem(KEY) ?? 'basic'); } catch { useTheme('basic'); }
}
export function applyTheme(id: string) {
  useTheme(themeOf(id).id);
  try { localStorage.setItem(KEY, themeOf(id).id); } catch { /* 저장 못 해도 계속 */ }
}

/** 작은 상자 그림: 상자 배경 + 과일 몇 개 */
function preview(th: Theme, cv: HTMLCanvasElement) {
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const W = 96, H = 56;
  cv.width = W * dpr; cv.height = H * dpr; cv.style.width = W + 'px'; cv.style.height = H + 'px';
  const x = cv.getContext('2d')!;
  x.scale(dpr, dpr);
  x.save(); rr(x, 0, 0, W, H, 8); x.clip();
  drawBox(x, th, W, H);
  for (const [lv, X, r] of [[8, 22, 17], [3, 50, 12], [4, 68, 8], [7, 80, 14], [1, 40, 6]] as const) drawFruit(x, lv, X, H - r - 2 - (lv === 1 ? 22 : 0), r, dpr);
  x.restore();
  rr(x, 1.5, 1.5, W - 3, H - 3, 7); x.lineWidth = 3; x.strokeStyle = th.frame; x.stroke();
  if (th.candy) { x.setLineDash([5, 5]); x.strokeStyle = '#ffffff'; x.stroke(); x.setLineDash([]); }
}

/** 상자 그림 받기가 끝난 테마 */
const artReady = new Set<string>();

export interface ShopDeps {
  api: FruitApi;
  popup(html: string, bind?: (el: HTMLElement) => void): void;
  closePop(): void;
  toast(msg: string): void;
  sfx(name: string): void;
  /** 해피코인이 바뀌었을 때 (메인 화면 알약) */
  onCoins(n: number): void;
  /** 아직 이 창을 열어도 되는 화면인가 (답을 기다리는 사이 판을 시작했으면 열지 않는다) */
  canOpen(): boolean;
}

export async function openThemes(d: ShopDeps) {
  let info: ThemeInfo;
  try { info = await d.api.themes(); } catch { d.toast('테마를 불러오지 못했어요. 다시 해 주세요'); return; }
  if (!d.canOpen()) return;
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
            : `<button class="btn small" data-ask="${th.id}">🪙 ${THEME_PRICE}</button>`;
      return `<div class="trow${using ? ' on' : ''}"><canvas data-pv="${th.id}" aria-hidden="true"></canvas>
        <div class="tname"><b>${th.icon} ${th.name}</b><small>${th.desc}</small></div>${btn}</div>`;
    }).join('');
    d.popup(`<h3>테마</h3>
      <div class="info">상자 배경만 바뀌어요 · 내 해피코인 <b>🪙 ${info.siaCoins.toLocaleString('ko-KR')}</b></div>
      <div class="tlist">${rows}</div>
      <div class="col"><button class="btn" id="tClose">닫기</button></div>`, el => {
      for (const cv of el.querySelectorAll<HTMLCanvasElement>('canvas[data-pv]')) {
        const th = themeOf(cv.dataset.pv);
        preview(th, cv);
        // 상자 그림을 아직 안 받은 테마는 받은 뒤 다시 그린다 (못 받으면 코드 무늬 그대로)
        if (!artReady.has(th.id)) void loadBoxArt(th.id).then(() => { artReady.add(th.id); if (cv.isConnected) preview(th, cv); });
      }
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
    busy = false; asking = ''; if (open) render();
  };
  const buy = async (id: string) => {
    if (busy) return;
    busy = true;
    try {
      const r = await d.api.buyTheme(id);
      // 산 것이든 이미 가진 것이든 서버가 준 목록으로 (다른 기기에서 이미 산 테마면 쓰기 단추로 바뀐다)
      info = { owned: r.owned ?? info.owned, current: r.current ?? info.current, price: r.price ?? info.price, siaCoins: r.siaCoins };
      d.onCoins(r.siaCoins);
      if (r.ok) { applyTheme(r.current); d.sfx('fruitBuy'); d.toast(`${themeOf(id).name} 테마를 샀어요`); }
      else if (r.reason === 'coin') d.toast(`해피코인이 모자라요 (🪙 ${THEME_PRICE}개 필요)`);
      else if (r.reason === 'owned') d.toast('이미 산 테마예요');
    } catch (e) {
      d.toast(e instanceof ApiError ? '살 수 없는 테마예요' : '테마를 사지 못했어요. 다시 해 주세요');
    }
    busy = false; asking = ''; if (open) render();
  };
  // 닫기를 누른 뒤 늦게 온 답이 창을 다시 열지 않게
  let open = true;
  render();
}
