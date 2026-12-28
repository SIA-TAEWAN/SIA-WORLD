// 🎨 테마 창: 테마마다 작은 판 그림 · 이름 · 쓰기 / 사기 (해피코인 THEME_PRICE 개, 한 번 더 눌러 확인). 시아상자 theme-shop 과 같은 모양
import { ApiError, type TrafficApi, type ThemeInfo } from '../net/api.ts';
import { parseLevel } from '../rules.ts';
import { sheetOf } from './art.ts';
import { geoOf, paintStatic, pushPiece, type Sprite } from './board.ts';
import { floorOf } from './floors.ts';
import { THEME_PRICE, THEMES, themeOf, useTheme, type Theme } from './themes.ts';

const KEY = 'sia:traffic:theme';
/** 지난번 테마를 먼저 입힌다 (서버 답을 기다리는 동안 화면이 바뀌어 보이지 않게) */
export function applySavedTheme() {
  try { useTheme(localStorage.getItem(KEY) ?? 'basic'); } catch { useTheme('basic'); }
}
export function applyTheme(id: string) {
  useTheme(themeOf(id).id);
  try { localStorage.setItem(KEY, themeOf(id).id); } catch { /* 저장 못 해도 계속 */ }
}

/** 작은 판: 길 · 바닥 · 친구 줄 · 바위 · 장식이 다 보이게 */
const MINI = parseLevel('00r2 21#', 3, 2);
export function preview(th: Theme, cv: HTMLCanvasElement, S = 22) {
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const b = MINI.board, g = geoOf(b, S);
  cv.width = g.W * dpr; cv.height = g.H * dpr; cv.style.width = g.W + 'px'; cv.style.height = g.H + 'px';
  // 그림(바닥 · 친구 · 마을 그림)이 늦게 오면 조금 뒤에 다시 그린다
  let tries = 0;
  const again = () => { if (tries++ < 8 && cv.isConnected) setTimeout(draw, 250); };
  const draw = () => {
    if (tries < 3 || !sheetOf('rabbit')?.ok) again();
    const x = cv.getContext('2d')!;
    x.setTransform(dpr, 0, 0, dpr, 0, 0);
    x.clearRect(0, 0, g.W, g.H);
    paintStatic(x, b, g, th, floorOf(1), draw);
    const out: Sprite[] = [];
    pushPiece(out, x, b, g, b.pieces[0], 'rabbit', {}, 0.4, 0.3);
    out.sort((a, c) => a.y - c.y);
    for (const s of out) s.draw();
  };
  draw();
}

export interface ShopDeps {
  api: TrafficApi;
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
      <div class="info">판 틀 · 길 · 바위 · 장식만 바뀌어요 · 내 해피코인 <b>🪙 ${info.siaCoins.toLocaleString('ko-KR')}</b></div>
      <div class="tlist">${rows}</div>
      <div class="col"><button class="btn" id="tClose">닫기</button></div>`, el => {
      for (const cv of el.querySelectorAll<HTMLCanvasElement>('canvas[data-pv]')) preview(themeOf(cv.dataset.pv), cv);
      el.querySelector('#tClose')!.addEventListener('click', () => { open = false; d.closePop(); });
      for (const b of el.querySelectorAll<HTMLElement>('[data-ask]')) b.addEventListener('click', () => { asking = b.dataset.ask!; render(); });
      for (const b of el.querySelectorAll<HTMLElement>('[data-use]')) b.addEventListener('click', () => void use(b.dataset.use!));
      for (const b of el.querySelectorAll<HTMLElement>('[data-buy]')) b.addEventListener('click', () => void buy(b.dataset.buy!));
    });
  };
  /** 서버 답을 기다리는 동안 누른 단추에 기다림을 적고 꺼 둔다 (답이 오면 render 가 다시 그린다) */
  const waitOn = (sel: string, text: string) => {
    const b = document.querySelector<HTMLButtonElement>(`#pop ${sel}`);
    if (b) { b.textContent = text; b.disabled = true; }
  };
  const use = async (id: string) => {
    if (busy) return;
    busy = true;
    waitOn(`[data-use="${id}"]`, '바꾸는 중…');
    try { info.current = await d.api.setTheme(id); applyTheme(info.current); }
    catch { d.toast('테마를 바꾸지 못했어요. 다시 해 주세요'); }
    busy = false; asking = ''; if (open && d.isHome()) render();
  };
  const buy = async (id: string) => {
    if (busy) return;
    busy = true;
    waitOn(`[data-buy="${id}"]`, '사는 중…');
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
