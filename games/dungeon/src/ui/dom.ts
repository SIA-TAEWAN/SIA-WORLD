/** 화면 조각: 메뉴 · 알림 · 창 */
export const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
export const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

let toastTimer = 0;
/** 알림. who = 다른 사람 닉네임 (앞에 붙여 data-nobrand 안에 — shared/brand.js 가 바꾸지 않게) */
export function toast(msg: string, ms = 2200, who?: string) {
  const t = $('toast');
  if (who === undefined) t.textContent = msg;
  else {
    const name = document.createElement('span');
    name.dataset.nobrand = '';
    name.textContent = who;
    t.replaceChildren(name, msg);
  }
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
