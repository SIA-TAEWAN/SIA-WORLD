/** 화면들이 같이 쓰는 것: 상태 · 서버 부르기 · 창 · 그림 조각 */
import { GRADES, KNIGHTS, OPTS, SLOTS, GEM_NAME, GEM_OPT, gemValue, type Core, type Elem, type Sex, type SlotId } from '../../../../supabase/functions/_shared/edungeon/data.ts';
import { KINDS, SETS, SET_C, UNIQUE } from '../../../../supabase/functions/_shared/edungeon/gear.ts';
import { FAMILY, FAM_SLOTS, MASTERY, armOf } from '../../../../supabase/functions/_shared/edungeon/gear.ts';
import { canWear, fits, itemMain, itemName, kindOf, mythOf, pieceOf, sexOf, statsOf, uniqOf, type ActionId, type EdState, type Item } from '../../../../supabase/functions/_shared/edungeon/rules.ts';
import { WORDS } from '../../../../supabase/functions/_shared/edungeon/season.ts';
import { gearArt, ico } from './gearart';
import { friendly, type Api } from '../net/api';
import { set } from '../settings';
import { sfx } from '../sfx';

export const $ = <E extends HTMLElement = HTMLElement>(s: string, r: ParentNode = document): E => r.querySelector<E>(s)!;
export const G = { api: null as unknown as Api, st: null as unknown as EdState, paid: 0, needLogin: (): void => undefined, openRanking: (): void => undefined, openSound: (): void => undefined, roster: (): void => undefined, redraw: (): void => undefined, /** 마을에 선 펫을 바꾼다 */ repet: (): void => undefined };
const url = (g: Record<string, unknown>) => Object.fromEntries(Object.entries(g).map(([k, v]) => [k.slice(k.lastIndexOf('/') + 1, k.lastIndexOf('.')), v as string]));
const SK = { ...url(import.meta.glob('../../../idle/public/art/skills/*.webp', { eager: true, query: '?url', import: 'default' })), ...Object.fromEntries(Object.entries(url(import.meta.glob('../art/sk-*.webp', { eager: true, query: '?url', import: 'default' }))).map(([k, v]) => [k.slice(3), v])) };
const IC = url({ ...import.meta.glob('../../../hduel/public/art/icons/{el_lightning,el_dark}.webp', { eager: true, query: '?url', import: 'default' }), ...import.meta.glob('../../../idle/public/art/icons/{el_*,skill,settings,quest,rank,lock,happycoin,exp,guild}.webp', { eager: true, query: '?url', import: 'default' }) });
const IT = url(import.meta.glob('../../../idle/public/art/items/{coin,box_epic,scroll}.webp', { eager: true, query: '?url', import: 'default' }));
const PICS = url(import.meta.glob('../art/pic-*.webp', { eager: true, query: '?url', import: 'default' }));
/** 게임 모델로 찍은 그림 (scripts/portraits.mjs): hero-<원소>-<남 m · 여 f> · boss-<지역> · smith · shop · stash · bounty · gate · pet-<번호>(희귀한 색은 r) · egg-<번호> */
export const pic = (id: string): string => `<img alt="" src="${PICS['pic-' + id]}" />`;
/** 직업 얼굴 */
export const face = (e: Elem = G.st.knight, s: Sex = sexOf(G.st, e)): string => pic(`hero-${e}-${s}`);
/** 창 위의 그림 띠 */
export const banner = (id: string, text: string, c = '#ff9a3a'): string => `<div class="ban" style="--bc:${c}"><div class="grow">${text}</div>${pic(id)}</div>`;
export const skillImg = (id: string): string => SK[id] ?? SK.basic;
export const icon = (id: string): string => `<img alt="" src="${IC[id] ?? IT[id]}" />`;
export const el = (e: Elem): string => icon('el_' + e);
/** 조각 · 가방 · 능력치 · 의뢰 · 성소 · 특성의 그림 (art/ic-*.webp) */
export const draw = (k: string): string => ico(k);
export const slotPic = (s: SlotId): string => gearArt(KINDS[s][s === 'weapon' ? armOf(G.st.knight) : 0].pic);
export const slotName = (s: SlotId): string => SLOTS.find((x) => x.id === s)!.n;
export const gemPic = (key: string): string => ico('gem-' + key.slice(0, -1));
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
  return `<button type="button" class="it${o.big ? ' big' : ''}${it.g > 4 ? ' my' : ''}" style="--g:${itemColor(it)}" ${o.id ?? ''} aria-label="${pieceOf(it) ? '세트' : GRADES[it.g].n} ${itemName(it)}">${itemPic(it)}${it.e ? `<u>+${it.e}</u>` : ''}${it.x ? '<s>🔒</s>' : ''}${o.up && gain(it).d > 0 ? '<s class="up">▲</s>' : ''}</button>`;
}
export const optText = (l: [keyof typeof OPTS, number][]): string => l.map(([o, v]) => `${OPTS[o].n} +${v}%`).join(', ');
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
    ${mythOf(it) ? `<div class="uq myq">✦ ${mythOf(it)!.d}</div>` : ''}${uniqOf(it) >= 0 ? `<div class="uq">★ ${UNIQUE[it.s][uniqOf(it)].d}</div>` : ''}${it.w !== undefined ? `<div class="uq wdq">◆ ${WORDS[it.w].n}: ${optText(WORDS[it.w].o)}</div>` : ''}${it.j.map((j) => `<div class="opt"><span class="${j ? '' : 'dim'}">${j ? gemTitle(j) : '빈 홈'}</span><b class="good">${j ? gemText(j) : ''}</b></div>`).join('')}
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
