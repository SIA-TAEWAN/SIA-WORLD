/** 화면 조각 (main.ts · duo/ui.ts 공용): 메뉴 · 알림 · 창 · 그림 주소 */
export const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
export const shared = (p: string) => new URL(`../../shared/${p}`, document.baseURI).href;
export const face = (id: string) => shared(`images/zodiac/face/${id}.png`);
export const full = (id: string) => shared(`images/zodiac/full/${id}.png`);
export const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
export const LOCK = '<svg class="lock" viewBox="0 0 24 24" aria-hidden="true"><rect x="5" y="10" width="14" height="10" rx="2" fill="currentColor"/><path d="M8 10V7a4 4 0 0 1 8 0v3" fill="none" stroke="currentColor" stroke-width="2.5"/></svg>';

let toastTimer = 0;
export function toast(msg: string, ms = 2200) {
  const t = $('toast');
  t.textContent = msg;
  t.classList.add('on');
  clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => t.classList.remove('on'), ms);
}
export function popup(html: string, bind?: (el: HTMLElement) => void) {
  $('pop').innerHTML = html;
  $('overlay').classList.remove('hidden');
  bind?.($('pop'));
}
export const closePop = () => $('overlay').classList.add('hidden');
export const popOpen = () => !$('overlay').classList.contains('hidden');
