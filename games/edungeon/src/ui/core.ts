/** 화면들이 같이 쓰는 것: 상태 · 서버 부르기 · 창 · 그림 조각 */
import { GRADES, KNIGHTS, OPTS, SLOTS, GEM_NAME, GEM_OPT, gemValue, type Core, type Elem, type Sex, type SlotId } from '../../../../supabase/functions/_shared/edungeon/data.ts';
import { KINDS, SETS, SET_C, UNIQUE } from '../../../../supabase/functions/_shared/edungeon/gear.ts';
import { FAMILY, FAM_SLOTS, MASTERY, armOf } from '../../../../supabase/functions/_shared/edungeon/gear.ts';
import { canWear, fits, itemMain, itemName, kindOf, pieceOf, sexOf, statsOf, uniqOf, type ActionId, type EdState, type Item } from '../../../../supabase/functions/_shared/edungeon/rules.ts';
import { gearArt } from './gearart';
import { friendly, type Api } from '../net/api';
import { set } from '../settings';
import { sfx } from '../sfx';

export const $ = <E extends HTMLElement = HTMLElement>(s: string, r: ParentNode = document): E => r.querySelector<E>(s)!;
export const G = { api: null as unknown as Api, st: null as unknown as EdState, paid: 0, needLogin: (): void => undefined, openRanking: (): void => undefined, openSound: (): void => undefined, roster: (): void => undefined, redraw: (): void => undefined };
const url = (g: Record<string, unknown>) => Object.fromEntries(Object.entries(g).map(([k, v]) => [k.slice(k.lastIndexOf('/') + 1, k.lastIndexOf('.')), v as string]));
const SK = { ...url(import.meta.glob('../../../idle/public/art/skills/*.webp', { eager: true, query: '?url', import: 'default' })), ...Object.fromEntries(Object.entries(url(import.meta.glob('../art/sk-*.webp', { eager: true, query: '?url', import: 'default' }))).map(([k, v]) => [k.slice(3), v])) };
const IC = url({ ...import.meta.glob('../../../hduel/public/art/icons/{el_lightning,el_dark}.webp', { eager: true, query: '?url', import: 'default' }), ...import.meta.glob('../../../idle/public/art/icons/{el_*,skill,settings,quest,rank,lock,happycoin,exp,guild}.webp', { eager: true, query: '?url', import: 'default' }) });
const IT = url(import.meta.glob('../../../idle/public/art/items/{coin,box_epic,scroll}.webp', { eager: true, query: '?url', import: 'default' }));
const PICS = url(import.meta.glob('../art/pic-*.webp', { eager: true, query: '?url', import: 'default' }));
/** 게임 모델로 찍은 그림 (scripts/portraits.mjs): hero-<원소>-<남 m · 여 f> · boss-<지역> · smith · shop · stash · bounty · gate */
export const pic = (id: string): string => `<img alt="" src="${PICS['pic-' + id]}" />`;
/** 직업 얼굴 */
export const face = (e: Elem = G.st.knight, s: Sex = sexOf(G.st, e)): string => pic(`hero-${e}-${s}`);
/** 창 위의 그림 띠 */
export const banner = (id: string, text: string, c = '#ff9a3a'): string => `<div class="ban" style="--bc:${c}"><div class="grow">${text}</div>${pic(id)}</div>`;
export const skillImg = (id: string): string => SK[id] ?? SK.basic;
export const icon = (id: string): string => `<img alt="" src="${IC[id] ?? IT[id]}" />`;
export const el = (e: Elem): string => icon('el_' + e);
/** 원작 그림이 없는 것(조각 · 가방 · 능력치 · 의뢰)은 같은 느낌으로 그린다. 장비는 gearart.ts */
const svg = (b: string) => `<svg viewBox="0 0 48 48" aria-hidden="true">${b}</svg>`;
const DRAW: Record<string, string> = {
  kill: svg('<path d="M24 5c11 0 18 7 18 17 0 6-3 9-6 11v7H12v-7c-3-2-6-5-6-11C6 12 13 5 24 5z" fill="#fff3dc" stroke="#4a2614" stroke-width="3" stroke-linejoin="round"/><circle cx="16.500" cy="23" r="4.800" fill="#e0452e"/><circle cx="31.500" cy="23" r="4.800" fill="#e0452e"/><path d="m24 27 3 5h-6zM19 35v5M24 35v5M29 35v5" fill="#4a2614" stroke="#4a2614" stroke-width="2"/>'),
  elite: svg('<path d="M5 14l10 8 9-15 9 15 10-8-4 25H9z" fill="#ffc84a" stroke="#6b3a10" stroke-width="3" stroke-linejoin="round"/><path d="M10 34h28" stroke="#6b3a10" stroke-width="2.500"/><path d="m24 20 5 6-5 7-5-7z" fill="#ff5a4a" stroke="#6b1a10" stroke-width="2" stroke-linejoin="round"/>'),
  floor: svg('<path d="M4 42V32h10v-8h10v-8h10V8h10v34z" fill="#8f86a8" stroke="#2c2438" stroke-width="3" stroke-linejoin="round"/><path d="M6 33h8M16 25h8M26 17h8M36 10h6" stroke="#d8d0ea" stroke-width="3"/><path d="M12 6v12m-5-5 5 6 5-6" fill="none" stroke="#ffc84a" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/>'),
  boss: svg('<path d="M8 6c1 8 4 11 9 12h14c5-1 8-4 9-12 5 8 4 17-3 21l-3 12-10 5-10-5-3-12C4 23 3 14 8 6z" fill="#b5422e" stroke="#431410" stroke-width="3" stroke-linejoin="round"/><path d="m13 25 8 4-6 3zM35 25l-8 4 6 3z" fill="#ffe07a"/><path d="M18 37h12l-2 4-2-3-2 3-2-3-2 3z" fill="#fff3dc"/>'),
  chest: svg('<path d="M5 20c0-9 5-13 11-13h16c6 0 11 4 11 13z" fill="#b5762a" stroke="#4a2810" stroke-width="3" stroke-linejoin="round"/><path d="M5 20h38v20H5z" fill="#8a5420" stroke="#4a2810" stroke-width="3" stroke-linejoin="round"/><path d="M12 8v32M36 8v32" stroke="#ffd34a" stroke-width="4"/><path d="M5 21h38" stroke="#ffd34a" stroke-width="4"/><rect x="19" y="17" width="10" height="12" rx="2" fill="#ffe9a0" stroke="#4a2810" stroke-width="2.500"/><path d="M24 21v4" stroke="#4a2810" stroke-width="3" stroke-linecap="round"/>'),
  sh_rage: svg('<path d="M8 40 30 18M26 8l14-2-2 14-8 6-10-10z" fill="#ff7a5a" stroke="#ffe0d0" stroke-width="4" stroke-linejoin="round" stroke-linecap="round"/>'), sh_swift: svg('<path d="M6 14h24a6 6 0 1 0-6-6M6 24h32a6 6 0 1 1-6 6M6 34h16a5 5 0 1 1-5 5" fill="none" stroke="#c8ffe0" stroke-width="4.500" stroke-linecap="round"/>'), sh_ward: svg('<path d="M24 5 41 11v12c0 11-8 17-17 20C15 40 7 34 7 23V11z" fill="#6fb6ff" stroke="#e4f2ff" stroke-width="4" stroke-linejoin="round"/>'), sh_focus: svg('<path d="M14 6h20c0 9-7 13-8 18 1 5 8 9 8 18H14c0-9 7-13 8-18-1-5-8-9-8-18z" fill="#c583ff" stroke="#f4e4ff" stroke-width="4" stroke-linejoin="round"/>'), sh_storm: svg('<path d="M28 4 10 27h12l-4 17 20-25H26z" fill="#ffd83a" stroke="#fffbe0" stroke-width="3.500" stroke-linejoin="round"/>'),
  dice: svg('<path d="M24 4 42 14v20L24 44 6 34V14z" fill="#9a5cff" stroke="#2c1450" stroke-width="3" stroke-linejoin="round"/><path d="M6 14l18 10 18-10M24 24v20" fill="none" stroke="#2c1450" stroke-width="2.500"/><path d="M20 12c0-5 8-5 8 0 0 3-4 3-4 6" fill="none" stroke="#fff" stroke-width="3" stroke-linecap="round"/><circle cx="14" cy="28" r="2.500" fill="#fff"/><circle cx="33" cy="27" r="2.500" fill="#fff"/><circle cx="33" cy="35" r="2.500" fill="#fff"/>'),
  book: svg('<path d="M8 8c0-3 2-4 5-4h27v34H13c-3 0-5 2-5 4z" fill="#a0402a" stroke="#40140c" stroke-width="3" stroke-linejoin="round"/><path d="M8 42c0-3 2-4 5-4h27v6H13c-3 0-5 0-5-2z" fill="#fff0d0" stroke="#40140c" stroke-width="3" stroke-linejoin="round"/><path d="m25 11 3 7 8 1-6 5 2 8-7-4-7 4 2-8-6-5 8-1z" fill="#ffc84a"/>'),
  pure: svg('<path d="M18 4h12v5l-2 2v8l10 16c2 5-1 9-6 9H16c-5 0-8-4-6-9l10-16v-8l-2-2z" fill="#ffe9d6" stroke="#4a1a1a" stroke-width="3" stroke-linejoin="round"/><path d="M16 29h16l5 8c1 3 0 5-4 5H15c-4 0-5-2-4-5z" fill="#ff4a5a"/><path d="M7 7l34 34" stroke="#2a1014" stroke-width="8" stroke-linecap="round"/><path d="M7 7l34 34" stroke="#ffc84a" stroke-width="4" stroke-linecap="round"/>'),
  fast: svg('<path d="M20 3h8v6h-8z" fill="#c9793a" stroke="#4a2614" stroke-width="3"/><circle cx="24" cy="27" r="17" fill="#fff3dc" stroke="#4a2614" stroke-width="3"/><path d="M24 27V14a13 13 0 0 1 12 9z" fill="#ff8a3a"/><path d="M24 16v11l7 5" fill="none" stroke="#4a2614" stroke-width="3.500" stroke-linecap="round" stroke-linejoin="round"/>'),
  dust: svg('<path d="m24 4 11 14-11 26L13 18z" fill="#ff9a4a" stroke="#6b2a10" stroke-width="3" stroke-linejoin="round"/><path d="m24 8 6 10-6 5-6-5z" fill="#ffe2a8"/><path d="m8 26 5 5-4 10-6-9zm32 0 6 6-6 9-4-10z" fill="#ffc278" stroke="#6b2a10" stroke-width="2.500" stroke-linejoin="round"/>'),
  bag: svg('<path d="M16 14c0-11 16-11 16 0" fill="none" stroke="#5a3218" stroke-width="4"/><path d="M8 18c0-5 4-7 16-7s16 2 16 7l2 19c0 5-4 7-18 7S6 42 6 37z" fill="#b06a38" stroke="#40210f" stroke-width="3"/><path d="M8 19c4 9 28 9 32 0" fill="#d48a50" stroke="#40210f" stroke-width="2.500"/><rect x="19" y="22" width="10" height="10" rx="3" fill="#ffc84a" stroke="#6b3a10" stroke-width="2.500"/>'),
  st0: svg('<path d="M9 30c-3-6-1-13 5-15l6-9c3-4 9-1 7 4l-3 6 9 1c9 1 12 9 9 16-3 8-11 11-19 9-7-1-11-5-14-12z" fill="#ff8a5a" stroke="#4a1a10" stroke-width="3" stroke-linejoin="round"/><path d="M14 27c2-5 7-7 12-5M27 33c4 1 8-1 9-5" fill="none" stroke="#ffd0b0" stroke-width="3" stroke-linecap="round"/>'),
  st1: svg('<path d="M24 42C8 31 4 23 6 15 9 6 20 6 24 14c4-8 15-8 18 1 2 8-2 16-18 27z" fill="#ff5a6a" stroke="#4a1020" stroke-width="3" stroke-linejoin="round"/><path d="M12 18c1-4 4-5 7-5" fill="none" stroke="#ffd0d6" stroke-width="3.500" stroke-linecap="round"/>'),
  st2: svg('<path d="M28 3 9 27h12l-4 18 22-27H26z" fill="#7be08a" stroke="#143a20" stroke-width="3" stroke-linejoin="round"/><path d="M26 11 17 23" stroke="#e4ffe8" stroke-width="3" stroke-linecap="round"/>'),
  st3: svg('<path d="m24 3 6 14 15 2-11 10 3 15-13-8-13 8 3-15L3 19l15-2z" fill="#7ab0ff" stroke="#14285a" stroke-width="3" stroke-linejoin="round"/><path d="m24 14 3 7 7 1-5 5" fill="none" stroke="#e4f0ff" stroke-width="2.500" stroke-linecap="round" stroke-linejoin="round"/>'),
  op_cdmg: svg('<circle cx="24" cy="24" r="17" fill="#ffd45e" stroke="#5e3410" stroke-width="3"/><circle cx="24" cy="24" r="9" fill="#e0452e" stroke="#5e3410" stroke-width="2.500"/><path d="M24 2v12M24 34v12M2 24h12M34 24h12" stroke="#5e3410" stroke-width="4" stroke-linecap="round"/>'),
  op_status: svg('<path d="M24 3c3 9 14 13 13 26-1 9-7 15-13 15s-13-6-13-15c0-6 3-8 5-12 1 4 2 5 4 6 0-8 1-14 4-20z" fill="#c583ff" stroke="#34144e" stroke-width="3" stroke-linejoin="round"/><path d="M24 26c2 4 6 6 5 11-1 3-3 4-5 4s-5-2-5-5c0-4 3-6 5-10z" fill="#f0dcff"/>'),
  op_mana: svg('<path d="M24 3c8 12 15 19 15 27 0 9-7 15-15 15S9 39 9 30C9 22 16 15 24 3z" fill="#4a9aff" stroke="#10285a" stroke-width="3" stroke-linejoin="round"/><path d="M16 31c0 4 3 7 7 7" fill="none" stroke="#d8ecff" stroke-width="3.500" stroke-linecap="round"/>'),
  op_dr: svg('<path d="M24 4 41 10v13c0 11-8 17-17 21C15 40 7 34 7 23V10z" fill="#8fa6c0" stroke="#22304a" stroke-width="3" stroke-linejoin="round"/><path d="M24 10v28M13 22h22" stroke="#eaf3ff" stroke-width="4.500" stroke-linecap="round"/>'),
  op_area: svg('<circle cx="24" cy="24" r="6" fill="#ffb45e" stroke="#4a2614" stroke-width="2.500"/><circle cx="24" cy="24" r="13" fill="none" stroke="#ffb45e" stroke-width="3.500" stroke-dasharray="8 4"/><circle cx="24" cy="24" r="20" fill="none" stroke="#ff7a3a" stroke-width="3.500" stroke-dasharray="12 5"/>'),
  op_aspd: svg('<path d="M6 8l16 16L6 40z" fill="#7be0c0" stroke="#143a34" stroke-width="3" stroke-linejoin="round"/><path d="M24 8l18 16-18 16z" fill="#7be0c0" stroke="#143a34" stroke-width="3" stroke-linejoin="round"/>'),
  op_speed: svg('<path d="M14 6h14v18l11 6c3 2 3 5 3 9H12c2-9 2-20 2-33z" fill="#c98350" stroke="#40210f" stroke-width="3" stroke-linejoin="round"/><path d="M2 16h8M2 24h7M2 32h6" stroke="#ffe6b0" stroke-width="3.500" stroke-linecap="round"/>'),
  op_cdr: svg('<path d="M12 4h24M12 44h24" stroke="#5e3410" stroke-width="5" stroke-linecap="round"/><path d="M14 6h20c0 9-7 13-8 18 1 5 8 9 8 18H14c0-9 7-13 8-18-1-5-8-9-8-18z" fill="#fff3dc" stroke="#5e3410" stroke-width="3" stroke-linejoin="round"/><path d="M18 12h12l-6 8zM17 40c1-5 5-7 7-9 2 2 6 4 7 9z" fill="#ffb03a"/>'),
  key: svg('<path d="M24 3l5 8 10-2-2 10 8 5-8 5 2 10-10-2-5 8-5-8-10 2 2-10-8-5 8-5-2-10 10 2z" fill="#ffc84a" stroke="#6b3a10" stroke-width="3" stroke-linejoin="round"/><circle cx="24" cy="24" r="8" fill="#e0452e" stroke="#6b1a10" stroke-width="2.500"/><circle cx="21.500" cy="21.500" r="2.200" fill="#ffd9c8"/>'),
};
for (const k of Object.keys(DRAW)) DRAW[k] = DRAW[k].replace(/(\d)\.(\d)00/g, '$1.$2');
export const draw = (k: string): string => DRAW[k];
export const slotPic = (s: SlotId): string => gearArt(KINDS[s][s === 'weapon' ? armOf(G.st.knight) : 0].pic);
export const slotName = (s: SlotId): string => SLOTS.find((x) => x.id === s)!.n;
const GEMC: Record<Core, [string, string]> = { fire: ['#ff5a3a', '#ffc0a0'], water: ['#3f9bff', '#c8e6ff'], wind: ['#3fcf8a', '#d0ffe4'], earth: ['#d99a3a', '#ffe9b8'] };
export const gemPic = (key: string): string => { const [a, b] = GEMC[key.slice(0, -1) as Core]; return svg(`<path d="M14 6h20l9 12-19 25L5 18z" fill="${a}" stroke="#24141c" stroke-width="3" stroke-linejoin="round"/><path d="M14 6l3 12h14l3-12zM5 18h12l7 25z" fill="${b}" opacity=".55"/>`); };
export const gemText = (key: string): string => { const e = key.slice(0, -1) as Core, l = Number(key.slice(-1)); return `${OPTS[GEM_OPT[e]].n} +${gemValue(e, l)}%`; };
export const gemTitle = (key: string): string => `${GEM_NAME[key.slice(0, -1) as Core]} ${key.slice(-1)}단계`;
export const num = (n: number): string => (n >= 1e8 ? Math.floor(n / 1e7) / 10 + '억' : n >= 1e6 ? Math.floor(n / 1e4).toLocaleString('ko-KR') + '만' : n >= 1e5 ? Math.floor(n / 1e3) / 10 + '만' : Math.round(n).toLocaleString('ko-KR'));
export const mmss = (ms: number): string => { const s = Math.floor(ms / 1000); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
/** 등급 색. 세트 조각은 세트 색 */
export const itemColor = (it: Item): string => (pieceOf(it) ? SET_C : GRADES[it.g].c);
export const itemPic = (it: Item): string => gearArt(kindOf(it).pic, pieceOf(it) ? it.k : -1);

/** 끼울 수 있는 칸 가운데 가장 이득인 칸과 전투력 차이 (다른 직업의 무기는 0) */
export function gain(it: Item, st = G.st): { key: string; d: number } {
  if (!canWear(st, it)) return { key: it.s, d: 0 };
  const now = statsOf(st).power, keys = it.s === 'ring' ? ['ring1', 'ring2'] : [it.s as string];
  return keys.map((key) => ({ key, d: statsOf(st, { ...st.eq, [key]: it }).power - now })).sort((a, b) => b.d - a.d)[0];
}
export function itemCell(it: Item | null | undefined, o: { id?: string; up?: boolean; slot?: SlotId; big?: boolean } = {}): string {
  if (!it) return `<button type="button" class="it empty" ${o.id ?? ''} aria-label="${o.slot ? slotName(o.slot) : '빈 칸'}">${o.slot ? slotPic(o.slot) : ''}</button>`;
  return `<button type="button" class="it${o.big ? ' big' : ''}" style="--g:${itemColor(it)}" ${o.id ?? ''} aria-label="${pieceOf(it) ? '세트' : GRADES[it.g].n} ${itemName(it)}">${itemPic(it)}${it.e ? `<u>+${it.e}</u>` : ''}${it.x ? '<s>🔒</s>' : ''}${o.up && gain(it).d > 0 ? '<s class="up">▲</s>' : ''}</button>`;
}
export const pct = (v: number): string => `${Math.round(v * 10) / 10}%`;
/** 세트 효과 줄: 켜진 것은 초록 */
export const setLines = (k: number, worn: number): string => SETS[k].fx.map((f) => `<div class="fxl ${worn >= f.n ? 'good' : 'dim'}"><b>${f.n}</b>${f.d}</div>`).join('');
/** 방어구 숙련: 이름 · 효과 줄 */
export const mastName = (e: Elem = G.st.knight): string => `${FAMILY[MASTERY[e].fam]} 숙련`;
export const mastLines = (n: number, e: Elem = G.st.knight): string => { const m = MASTERY[e], o = (x: [keyof typeof OPTS, number], k = 1) => `${OPTS[x[0]].n} +${x[1] * k}%`; return `<div class="fxl ${n ? 'good' : 'dim'}"><b>1</b>한 칸마다 ${o(m.each)}</div><div class="fxl ${n >= FAM_SLOTS.length ? 'good' : 'dim'}"><b>${FAM_SLOTS.length}</b>${m.full.map((x) => o(x)).join(', ')}</div>`; };
export function itemInfo(it: Item): string {
  const m = itemMain(it), c = itemColor(it), set = pieceOf(it), [ko, kv] = kindOf(it).o;
  const line = (n: string, v: string) => `<div class="opt"><span>${n}</span><b>${v}</b></div>`;
  return `<div class="row" style="align-items:center;margin:0 0 8px">${itemCell(it, { big: true })}<div><div style="color:${c};font-size:18px">${itemName(it)}${it.e ? ' +' + it.e : ''}</div><div class="dim">${set ? '세트' : GRADES[it.g].n} · ${kindOf(it).n}${kindOf(it).who ? ` · <span class="${canWear(G.st, it) ? '' : 'bad'}">${KNIGHTS[kindOf(it).who!].name}</span>` : ''}</div></div></div>${kindOf(it).arm ? `<div class="t c goldc" style="margin-bottom:6px">${kindOf(it).arm!.d}</div>` : ''}
    ${FAM_SLOTS.includes(it.s) ? `<div class="t c ${fits(G.st.knight, it) ? 'good' : 'dim'}" style="margin-bottom:6px">${set ? '모든 직업' : FAMILY[kindOf(it).fam!]} · ${mastName()} ${fits(G.st.knight, it) ? '✓' : '✕'}</div>` : ''}
    ${m.atk ? line('공격력', '+' + num(Math.max(1, m.atk))) : ''}${m.hp ? line('최대 체력', '+' + num(m.hp)) : ''}${line(OPTS[ko].n, `+${pct(kv)}`)}${it.o.map(([o, v]) => line(OPTS[o].n, `<span class="good">+${v}%</span>`)).join('')}
    ${uniqOf(it) >= 0 ? `<div class="uq">★ ${UNIQUE[it.s][uniqOf(it)].d}</div>` : ''}${it.j.map((j) => `<div class="opt"><span class="${j ? '' : 'dim'}">${j ? gemTitle(j) : '빈 홈'}</span><b class="good">${j ? gemText(j) : ''}</b></div>`).join('')}
    ${set ? `<div class="setbox"><div class="setn">${SETS[it.k].n} <span>${statsOf(G.st).sets[it.k]}/${Object.keys(SETS[it.k].piece).length}</span></div>${setLines(it.k, statsOf(G.st).sets[it.k])}</div>` : ''}`;
}

/** 휴대폰 떨림 */
export const buzz = (v: number | number[]): void => { if (set.vib) navigator.vibrate?.(v); };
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
/** 남이 정한 글자(이름)를 그대로 넣지 않게 */
export const esc = (s: string): string => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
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
