/** 화면들이 같이 쓰는 것: 상태 · 서버 부르기 · 창 · 그림 조각 */
import { GRADES, KNIGHTS, OPTS, SETS, REGIONS, SLOTS, UNIQUE, GEM_NAME, GEM_OPT, gemValue, type Elem, type SlotId } from '../../../../supabase/functions/_shared/edungeon/data.ts';
import { itemMain, statsOf, type ActionId, type EdState, type Item } from '../../../../supabase/functions/_shared/edungeon/rules.ts';
import { friendly, type Api } from '../net/api';
import { sfx } from '../sfx';

export const $ = <E extends HTMLElement = HTMLElement>(s: string, r: ParentNode = document): E => r.querySelector<E>(s)!;
export const G = { api: null as unknown as Api, st: null as unknown as EdState, paid: 0, needLogin: (): void => undefined, openRanking: (): void => undefined, openSound: (): void => undefined, redraw: (): void => undefined };
const url = (g: Record<string, unknown>) => Object.fromEntries(Object.entries(g).map(([k, v]) => [k.slice(k.lastIndexOf('/') + 1, k.lastIndexOf('.')), v as string]));
const SK = url(import.meta.glob('../../../idle/public/art/skills/*.webp', { eager: true, query: '?url', import: 'default' }));
const IC = url(import.meta.glob('../../../idle/public/art/icons/{el_*,skill,settings,quest,rank,lock,happycoin,exp,guild}.webp', { eager: true, query: '?url', import: 'default' }));
const IT = url(import.meta.glob('../../../idle/public/art/items/{armor,coin,gloves,helmet,ring,shoes,weapon,box_epic,scroll}.webp', { eager: true, query: '?url', import: 'default' }));
const PICS = url(import.meta.glob('../art/pic-*.webp', { eager: true, query: '?url', import: 'default' }));
/** 게임 모델로 찍은 그림 (scripts/portraits.mjs): hero-<원소> · boss-<지역> · smith · shop · stash · bounty · gate */
export const pic = (id: string): string => `<img alt="" src="${PICS['pic-' + id]}" />`;
/** 창 위의 그림 띠 */
export const banner = (id: string, text: string, c = '#ff9a3a'): string => `<div class="ban" style="--bc:${c}"><div class="grow">${text}</div>${pic(id)}</div>`;
export const skillImg = (id: string): string => SK[id] ?? SK.basic;
export const icon = (id: string): string => `<img alt="" src="${IC[id] ?? IT[id]}" />`;
export const el = (e: Elem): string => icon('el_' + e);
/** 원작 그림이 없는 것(보조 무기 · 허리띠 · 목걸이 · 조각 · 가방)은 같은 느낌으로 그린다 */
const svg = (b: string) => `<svg viewBox="0 0 48 48" aria-hidden="true">${b}</svg>`;
const DRAW: Record<string, string> = {
  off: svg('<path d="M24 4 41 10v13c0 11-8 17-17 21C15 40 7 34 7 23V10z" fill="#c9793a" stroke="#4a2614" stroke-width="3" stroke-linejoin="round"/><path d="M24 9 36 13v10c0 8-5 12-12 16z" fill="#f0b05a"/><path d="M24 15l3.500 6 6.500 1-5 5 1.200 7L24 31l-6.200 3 1.200-7-5-5 6.500-1z" fill="#fff0c4" stroke="#7a4218" stroke-width="1.500"/>'),
  kill: svg('<path d="M24 5c11 0 18 7 18 17 0 6-3 9-6 11v7H12v-7c-3-2-6-5-6-11C6 12 13 5 24 5z" fill="#fff3dc" stroke="#4a2614" stroke-width="3" stroke-linejoin="round"/><circle cx="16.500" cy="23" r="4.800" fill="#e0452e"/><circle cx="31.500" cy="23" r="4.800" fill="#e0452e"/><path d="m24 27 3 5h-6zM19 35v5M24 35v5M29 35v5" fill="#4a2614" stroke="#4a2614" stroke-width="2"/>'),
  elite: svg('<path d="M5 14l10 8 9-15 9 15 10-8-4 25H9z" fill="#ffc84a" stroke="#6b3a10" stroke-width="3" stroke-linejoin="round"/><path d="M10 34h28" stroke="#6b3a10" stroke-width="2.500"/><path d="m24 20 5 6-5 7-5-7z" fill="#ff5a4a" stroke="#6b1a10" stroke-width="2" stroke-linejoin="round"/>'),
  floor: svg('<path d="M4 42V32h10v-8h10v-8h10V8h10v34z" fill="#8f86a8" stroke="#2c2438" stroke-width="3" stroke-linejoin="round"/><path d="M6 33h8M16 25h8M26 17h8M36 10h6" stroke="#d8d0ea" stroke-width="3"/><path d="M12 6v12m-5-5 5 6 5-6" fill="none" stroke="#ffc84a" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/>'),
  boss: svg('<path d="M8 6c1 8 4 11 9 12h14c5-1 8-4 9-12 5 8 4 17-3 21l-3 12-10 5-10-5-3-12C4 23 3 14 8 6z" fill="#b5422e" stroke="#431410" stroke-width="3" stroke-linejoin="round"/><path d="m13 25 8 4-6 3zM35 25l-8 4 6 3z" fill="#ffe07a"/><path d="M18 37h12l-2 4-2-3-2 3-2-3-2 3z" fill="#fff3dc"/>'),
  pure: svg('<path d="M18 4h12v5l-2 2v8l10 16c2 5-1 9-6 9H16c-5 0-8-4-6-9l10-16v-8l-2-2z" fill="#ffe9d6" stroke="#4a1a1a" stroke-width="3" stroke-linejoin="round"/><path d="M16 29h16l5 8c1 3 0 5-4 5H15c-4 0-5-2-4-5z" fill="#ff4a5a"/><path d="M7 7l34 34" stroke="#2a1014" stroke-width="8" stroke-linecap="round"/><path d="M7 7l34 34" stroke="#ffc84a" stroke-width="4" stroke-linecap="round"/>'),
  fast: svg('<path d="M20 3h8v6h-8z" fill="#c9793a" stroke="#4a2614" stroke-width="3"/><circle cx="24" cy="27" r="17" fill="#fff3dc" stroke="#4a2614" stroke-width="3"/><path d="M24 27V14a13 13 0 0 1 12 9z" fill="#ff8a3a"/><path d="M24 16v11l7 5" fill="none" stroke="#4a2614" stroke-width="3.500" stroke-linecap="round" stroke-linejoin="round"/>'),
  belt: svg('<path d="M3 20c9-5 33-5 42 0v11c-9 5-33 5-42 0z" fill="#8a4f2c" stroke="#40210f" stroke-width="3" stroke-linejoin="round"/><path d="M5 22c9-4 29-4 38 0" fill="none" stroke="#c98350" stroke-width="2"/><rect x="15" y="14" width="18" height="21" rx="4" fill="#ffc84a" stroke="#6b3a10" stroke-width="3"/><rect x="20" y="20" width="8" height="9" rx="2" fill="#d8483a" stroke="#6b3a10" stroke-width="2"/>'),
  neck: svg('<path d="M9 6c0 17 6 24 15 24S39 23 39 6" fill="none" stroke="#6b3a10" stroke-width="6"/><path d="M9 6c0 17 6 24 15 24S39 23 39 6" fill="none" stroke="#ffc84a" stroke-width="3"/><path d="m24 25 8 8-8 11-8-11z" fill="#5ab4ff" stroke="#1d3f7a" stroke-width="3" stroke-linejoin="round"/><path d="m24 28 4 5-4 3-4-3z" fill="#d9f1ff"/>'),
  dust: svg('<path d="m24 4 11 14-11 26L13 18z" fill="#ff9a4a" stroke="#6b2a10" stroke-width="3" stroke-linejoin="round"/><path d="m24 8 6 10-6 5-6-5z" fill="#ffe2a8"/><path d="m8 26 5 5-4 10-6-9zm32 0 6 6-6 9-4-10z" fill="#ffc278" stroke="#6b2a10" stroke-width="2.500" stroke-linejoin="round"/>'),
  bag: svg('<path d="M16 14c0-11 16-11 16 0" fill="none" stroke="#5a3218" stroke-width="4"/><path d="M8 18c0-5 4-7 16-7s16 2 16 7l2 19c0 5-4 7-18 7S6 42 6 37z" fill="#b06a38" stroke="#40210f" stroke-width="3"/><path d="M8 19c4 9 28 9 32 0" fill="#d48a50" stroke="#40210f" stroke-width="2.500"/><rect x="19" y="22" width="10" height="10" rx="3" fill="#ffc84a" stroke="#6b3a10" stroke-width="2.500"/>'),
};
for (const k of Object.keys(DRAW)) DRAW[k] = DRAW[k].replace(/(\d)\.(\d)00/g, '$1.$2');
export const draw = (k: string): string => DRAW[k];
const PIC: Partial<Record<SlotId, string>> = { weapon: 'weapon', helm: 'helmet', armor: 'armor', gloves: 'gloves', boots: 'shoes', ring: 'ring' };
export const slotPic = (s: SlotId): string => (PIC[s] ? icon(PIC[s]!) : DRAW[s]);
export const slotName = (s: SlotId): string => SLOTS.find((x) => x.id === s)!.n;
const GEMC: Record<Elem, [string, string]> = { fire: ['#ff5a3a', '#ffc0a0'], water: ['#3f9bff', '#c8e6ff'], wind: ['#3fcf8a', '#d0ffe4'], earth: ['#d99a3a', '#ffe9b8'] };
export const gemPic = (key: string): string => { const [a, b] = GEMC[key.slice(0, -1) as Elem]; return svg(`<path d="M14 6h20l9 12-19 25L5 18z" fill="${a}" stroke="#24141c" stroke-width="3" stroke-linejoin="round"/><path d="M14 6l3 12h14l3-12zM5 18h12l7 25z" fill="${b}" opacity=".55"/>`); };
export const gemText = (key: string): string => { const e = key.slice(0, -1) as Elem, l = Number(key.slice(-1)); return `${OPTS[GEM_OPT[e]].n} +${gemValue(e, l)}%`; };
export const gemTitle = (key: string): string => `${GEM_NAME[key.slice(0, -1) as Elem]} ${key.slice(-1)}단계`;
export const num = (n: number): string => (n >= 1e8 ? (n / 1e8).toFixed(1) + '억' : n >= 1e5 ? (n / 1e4).toFixed(n >= 1e6 ? 0 : 1) + '만' : Math.round(n).toLocaleString('ko-KR'));
export const mmss = (ms: number): string => { const s = Math.floor(ms / 1000); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
export const itemName = (it: Item): string => `${it.k >= 0 ? REGIONS[it.k].set + ' ' : ''}${it.g === 4 ? UNIQUE[it.s].n : slotName(it.s)}`;

/** 끼울 수 있는 칸 가운데 가장 이득인 칸과 전투력 차이 */
export function gain(it: Item, st = G.st): { key: string; d: number } {
  const now = statsOf(st).power, keys = it.s === 'ring' ? ['ring1', 'ring2'] : [it.s as string];
  return keys.map((key) => ({ key, d: statsOf(st, { ...st.eq, [key]: it }).power - now })).sort((a, b) => b.d - a.d)[0];
}
export function itemCell(it: Item | null | undefined, o: { id?: string; up?: boolean; slot?: SlotId; big?: boolean } = {}): string {
  if (!it) return `<button type="button" class="it empty" ${o.id ?? ''} aria-label="${o.slot ? slotName(o.slot) : '빈 칸'}">${o.slot ? slotPic(o.slot) : ''}</button>`;
  return `<button type="button" class="it${o.big ? ' big' : ''}" style="--g:${GRADES[it.g].c}" ${o.id ?? ''} aria-label="${GRADES[it.g].n} ${itemName(it)}">${slotPic(it.s)}<em>${it.l}</em>${it.e ? `<u>+${it.e}</u>` : ''}${it.x ? '<s>🔒</s>' : ''}${o.up && gain(it).d > 0 ? '<s class="up">▲</s>' : ''}</button>`;
}
export function itemInfo(it: Item): string {
  const m = itemMain(it), g = GRADES[it.g];
  const line = (n: string, v: string) => `<div class="opt"><span>${n}</span><b>${v}</b></div>`;
  const worn = it.k >= 0 ? Object.values(G.st.eq).filter((x) => x.k === it.k).length : 0;
  return `<div class="row" style="align-items:center;margin:0 0 8px">${itemCell(it, { big: true })}<div><div style="color:${g.c};font-size:18px">${itemName(it)}${it.e ? ' +' + it.e : ''}</div><div class="dim">${g.n} · ${slotName(it.s)} · ${it.l}레벨</div></div></div>
    ${m.atk ? line('공격력', '+' + num(Math.max(1, m.atk))) : ''}${m.hp ? line('최대 체력', '+' + num(m.hp)) : ''}${it.o.map(([o, v]) => line(OPTS[o].n, `<span class="good">+${v}%</span>`)).join('')}
    ${it.g === 4 ? `<div class="uq">★ ${UNIQUE[it.s].d}</div>` : ''}${it.j.map((j) => `<div class="opt"><span class="${j ? '' : 'dim'}">${j ? gemTitle(j) : '빈 홈'}</span><b class="good">${j ? gemText(j) : ''}</b></div>`).join('')}
    ${it.k >= 0 ? `<div class="t" style="margin-top:6px"><span class="goldc">${REGIONS[it.k].set} 세트 (${worn}개 착용)</span><br/><span class="${worn >= 2 ? 'good' : 'dim'}">2개: ${SETS[it.k].d2}</span><br/><span class="${worn >= 4 ? 'good' : 'dim'}">4개: ${SETS[it.k].d4}</span></div>` : ''}`;
}

let toastT = 0;
export function toast(s: string): void { const t = $('#toast'); t.textContent = s; t.classList.add('on'); clearTimeout(toastT); toastT = window.setTimeout(() => t.classList.remove('on'), 2200); }
let busy = false;
/** 동작 하나. 겹쳐 누르면 앞의 것만. 실패하면 알림을 띄우고 null */
export async function act(a: ActionId, ...args: unknown[]): Promise<Record<string, unknown> | null> {
  if (busy) return null; busy = true; document.body.classList.add('busy');
  try { const r = await G.api.act(a, args); G.st = r.state; G.paid = r.paid; G.redraw(); return r.out; } catch (e) { sfx('ui_deny'); toast(friendly(e)); if (e instanceof Error && e.message === 'need login') G.needLogin(); return null; } finally { busy = false; document.body.classList.remove('busy'); }
}
/** 전체 창. 그릴 때마다 굴린 자리를 지킨다 */
let sheetKey = '', onShut: (() => void) | null = null, back: HTMLElement | null = null;
export const sheetOpen = (): string => sheetKey;
export function sheet(key: string, title: string, body: string, foot = '', o: { noClose?: boolean; shut?: () => void; right?: string } = {}): HTMLElement {
  const s = $('#sheet'), top = sheetKey === key ? (s.querySelector('.sbody')?.scrollTop ?? 0) : 0; if (!sheetKey) { back = document.activeElement as HTMLElement | null; sfx('ui_open'); } sheetKey = key; onShut = o.shut ?? null;
  s.setAttribute('aria-label', title); s.innerHTML = `${title ? `<div class="shead"><h2>${title}</h2>${o.right ?? ''}${o.noClose ? '' : '<button class="round" type="button" data-shut aria-label="닫기"><svg viewBox="0 0 24 24"><path d="M5 5l14 14M19 5 5 19" stroke="currentColor" stroke-width="3" stroke-linecap="round"/></svg></button>'}</div>` : ''}<div class="sbody">${body}</div>${foot ? `<div class="sfoot">${foot}</div>` : ''}`;
  s.classList.remove('hidden'); $('.sbody', s).scrollTop = top; s.querySelector('[data-shut]')?.addEventListener('click', shut); return s;
}
export function shut(): void { if (!sheetKey) return; sheetKey = ''; $('#sheet').classList.add('hidden'); $('#sheet').innerHTML = ''; sfx('ui_close'); const f = onShut; onShut = null; f?.(); back?.focus?.({ preventScroll: true }); }
export function pop(html: string): HTMLElement { const p = $('#pop'); p.innerHTML = `<div class="box">${html}</div>`; p.classList.remove('hidden'); p.querySelectorAll('[data-x]').forEach((b) => b.addEventListener('click', unpop)); return p; }
export function unpop(): void { $('#pop').classList.add('hidden'); $('#pop').innerHTML = ''; }
export function ask(title: string, text: string, yes: string, f: () => void): void { const p = pop(`<h3>${title}</h3><p class="t c">${text}</p><div class="row"><button class="btn" type="button" data-x>취소</button><button class="btn gold" type="button" data-y>${yes}</button></div>`); $('[data-y]', p).addEventListener('click', () => { unpop(); f(); }); }
export const on = (r: ParentNode, s: string, f: (e: HTMLElement) => void): void => r.querySelectorAll<HTMLElement>(s).forEach((e) => e.addEventListener('click', () => f(e)));
export const knightName = (e: Elem): string => KNIGHTS[e].name;
