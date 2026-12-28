// 🎨 테마 창: 테마마다 작은 판 그림 · 이름 · 쓰기 / 사기 (해피코인 THEME_PRICE 개, 한 번 더 눌러 확인)
import * as SPR from '../game/spirits.js';
import { ApiError } from '../net/api';
import { THEME_PRICE, THEMES, themeOf, useTheme } from './themes.js';

const KEY = 'sia:pang:theme';
/** 지난번 테마를 먼저 입힌다 (서버 답을 기다리는 동안 화면이 바뀌어 보이지 않게) */
export function applySavedTheme() {
  try { useTheme(localStorage.getItem(KEY) ?? 'basic'); } catch { useTheme('basic'); }
}
export function applyTheme(id) {
  useTheme(themeOf(id).id);
  try { localStorage.setItem(KEY, themeOf(id).id); } catch { /* 저장 못 해도 계속 */ }
}

/** 작은 판 그림: 2줄 × 4칸에 정령 */
function preview(th, cv) {
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const S = 24, W = S * 4, H = S * 2;
  cv.width = W * dpr; cv.height = H * dpr; cv.style.width = W + 'px'; cv.style.height = H + 'px';
  const x = cv.getContext('2d');
  x.scale(dpr, dpr);
  x.fillStyle = th.board; x.fillRect(0, 0, W, H);
  const pick = ['fire', 'water', 'leaf', 'bolt', 'heart', 'dark', 'wind', 'light'];
  pick.forEach((k, i) => {
    const r = Math.floor(i / 4), c = i % 4;
    th.cell(x, c * S, r * S, S, (r + c) % 2 === 1, 0, r, c);
  });
  pick.forEach((k, i) => {
    const r = Math.floor(i / 4), c = i % 4;
    x.save(); x.translate((c + 0.5) * S, (r + 0.5) * S); x.scale(S / 50, S / 50);
    SPR.draw(x, k, 0.4 + i, null);
    if (th.hat) th.hat(x, k);
    x.restore();
  });
  // 판 장식(테두리 · 눈)은 실제 판의 절반 굵기로 — 작은 미리보기에서 정령을 덮지 않게
  x.scale(0.5, 0.5); th.over?.(x, W * 2, H * 2, 1.3);
}

/** d = { api, popup, closePop, toast, sfx, onCoins(n), busyElsewhere() } */
export async function openThemes(d) {
  let info;
  try { info = await d.api.themes(); } catch { d.toast('테마를 불러오지 못했어요. 다시 해 주세요'); return; }
  // 기다리는 사이 판을 시작했거나 다른 창을 열었으면 띄우지 않는다
  if (d.busyElsewhere?.()) return;
  // 닫기를 누른 뒤 늦게 온 답이 창을 다시 열지 않게
  let open = true;
  const stillOpen = () => open && !document.getElementById('overlay')?.classList.contains('hidden') && !!document.querySelector('#pop .tlist');
  applyTheme(info.current);
  let asking = '';
  let busy = false;
  const render = () => {
    const rows = THEMES.map(th => {
      const own = th.id === 'basic' || info.owned.includes(th.id);
      const using = info.current === th.id;
      const btn = using ? '<button class="btn small" disabled>쓰는 중</button>'
        : own ? '<button class="btn small" data-use="' + th.id + '">쓰기</button>'
          : asking === th.id ? '<button class="btn small buy" data-buy="' + th.id + '">🪙 ' + THEME_PRICE + ' 내고 사기</button>'
            : '<button class="btn small" data-ask="' + th.id + '">🪙 ' + THEME_PRICE + '</button>';
      return '<div class="trow' + (using ? ' on' : '') + '"><canvas data-pv="' + th.id + '" aria-hidden="true"></canvas>' +
        '<div class="tname"><b>' + th.icon + ' ' + th.name + '</b><small>' + th.desc + '</small></div>' + btn + '</div>';
    }).join('');
    d.popup('<h3>테마</h3><div class="info">판과 칸 모양만 바뀌어요 · 내 해피코인 <b>🪙 ' + info.siaCoins.toLocaleString('ko-KR') + '</b></div>' +
      '<div class="tlist">' + rows + '</div><div class="row"><button class="btn primary" data-a="close">닫기</button></div>', el => {
      for (const cv of el.querySelectorAll('canvas[data-pv]')) preview(themeOf(cv.dataset.pv), cv);
      el.querySelector('[data-a=close]').addEventListener('click', () => { open = false; d.closePop(); });
      for (const b of el.querySelectorAll('[data-ask]')) b.addEventListener('click', () => { asking = b.dataset.ask; render(); });
      for (const b of el.querySelectorAll('[data-use]')) b.addEventListener('click', () => { b.classList.add('wait'); void use(b.dataset.use); });
      for (const b of el.querySelectorAll('[data-buy]')) b.addEventListener('click', () => { b.classList.add('wait'); void buy(b.dataset.buy); });
    });
  };
  const use = async id => {
    if (busy) return;
    busy = true;
    try { info.current = await d.api.setTheme(id); applyTheme(info.current); }
    catch { d.toast('테마를 바꾸지 못했어요. 다시 해 주세요'); }
    busy = false; asking = ''; if (stillOpen()) render();
  };
  const buy = async id => {
    if (busy) return;
    busy = true;
    try {
      const r = await d.api.buyTheme(id);
      // 산 것이든 이미 가진 것이든 서버가 준 목록으로 (다른 기기에서 이미 산 테마면 쓰기 단추로 바뀐다)
      info = { owned: r.owned ?? info.owned, current: r.current ?? info.current, price: r.price ?? info.price, siaCoins: r.siaCoins };
      d.onCoins(r.siaCoins);
      if (r.ok) { applyTheme(r.current); d.sfx('coin'); d.toast(themeOf(id).name + ' 테마를 샀어요'); }
      else if (r.reason === 'coin') d.toast('해피코인이 모자라요 (🪙 ' + THEME_PRICE + '개 필요)');
      else if (r.reason === 'owned') d.toast('이미 산 테마예요');
    } catch (e) {
      d.toast(e instanceof ApiError ? '살 수 없는 테마예요' : '테마를 사지 못했어요. 다시 해 주세요');
    }
    busy = false; asking = ''; if (stillOpen()) render();
  };
  render();
}
