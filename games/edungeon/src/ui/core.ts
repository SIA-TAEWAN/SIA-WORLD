/** 화면들이 같이 쓰는 것: 상태 · 서버 부르기 · 창 · 그림 조각 */
import { GRADES, KNIGHTS, OPTS, SLOTS, GEM_NAME, GEM_PLACES, GEM_PLACE_NAME, gemOpt, gemPlace, TIER3, tier3, tierOf, type Core, type Elem, type Sex, type SlotId } from '../../../../supabase/functions/_shared/edungeon/data.ts';
import { KINDS, SETS, SET_C, UNIQUE } from '../../../../supabase/functions/_shared/edungeon/gear.ts';
import { BASE_MOD, FAMILY, FAM_SLOTS, MASTERY, armOf, isJewel, sockMax } from '../../../../supabase/functions/_shared/edungeon/gear.ts';
import { baseOf, canWear, fits, lackOf, meets, needOf, itemMain, itemName, kindOf, mythOf, pieceOf, sexOf, statsOf, uniqOf, type ActionId, type EdState, type Item, type Stats } from '../../../../supabase/functions/_shared/edungeon/rules.ts';
import { STATS } from '../../../../supabase/functions/_shared/edungeon/tree.ts';
import { WORDS } from '../../../../supabase/functions/_shared/edungeon/season.ts';
import { gearArt, ico } from './gearart';
import { friendly, type Api } from '../net/api';
import { set } from '../settings';
import { sfx } from '../sfx';

export const $ = <E extends HTMLElement = HTMLElement>(s: string, r: ParentNode = document): E => r.querySelector<E>(s)!;
export const G = { api: null as unknown as Api, st: null as unknown as EdState, paid: 0, /** 관리자 계정 */ admin: false, needLogin: (): void => undefined, openRanking: (): void => undefined, openSound: (): void => undefined, roster: (): void => undefined, redraw: (): void => undefined, /** 가방의 가운데 창(el)에 캐릭터를 비춘다 (null = 그만). 비추면 true */ doll: (_el: HTMLElement | null): boolean => false, /** 마을에 선 펫을 바꾼다 */ repet: (): void => undefined };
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
/** 그 칸에 박았을 때의 효과 (같은 보석도 무기 · 방어구 · 장신구마다 다르다: data.ts gemOpt) */
export const gemText = (key: string, s: SlotId): string => { const o = gemOpt(key, s); return o ? `${OPTS[o[0]].n} +${o[1]}%` : ''; };
/** 세 묶음에서의 효과를 한 줄씩. at 을 주면 그 장비의 묶음을 밝게 */
export const gemLines = (key: string, at?: SlotId): string => `<div class="gfx">${GEM_PLACES.map((p) => `<span class="${at && gemPlace(at) !== p.id ? 'dim' : ''}">${GEM_PLACE_NAME[p.id]}</span><b class="${at && gemPlace(at) !== p.id ? 'dim' : 'good'}">${gemText(key, p.s)}</b>`).join('')}</div>`;
export const gemPlaceName = (s: SlotId): string => GEM_PLACE_NAME[gemPlace(s)];
export const gemTitle = (key: string): string => `${GEM_NAME[key.slice(0, -1) as Core]} ${key.slice(-1)}단계`;
export const num = (n: number): string => (n >= 1e8 ? Math.floor(n / 1e7) / 10 + '억' : n >= 1e6 ? Math.floor(n / 1e4).toLocaleString('ko-KR') + '만' : n >= 1e5 ? Math.floor(n / 1e3) / 10 + '만' : Math.round(n).toLocaleString('ko-KR'));
export const mmss = (ms: number): string => { const s = Math.floor(ms / 1000); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
/** 등급 색. 세트 조각은 세트 색 */
export const itemColor = (it: Item): string => (pieceOf(it) ? SET_C : GRADES[it.g].c);
export const itemPic = (it: Item): string => gearArt(kindOf(it).pic, pieceOf(it) ? it.k : -1);

/** 끼울 수 있는 칸 가운데 가장 이득인 칸과 전투력 차이 (다른 직업의 무기는 0). 능력치가 모자란 것은 채웠을 때의 차이 */
export function gain(it: Item, st = G.st): { key: string; d: number } {
  if (!canWear(st, it)) return { key: it.s, d: 0 };
  const now = statsOf(st).power, keys = it.s === 'ring' ? ['ring1', 'ring2'] : [it.s as string];
  return keys.map((key) => ({ key, d: statsOf(st, { ...st.eq, [key]: it }, it.id).power - now })).sort((a, b) => b.d - a.d)[0];
}
/** 지금 끼고 있는 장비인가 */
export const isWorn = (it: Item): boolean => Object.values(G.st.eq).some((x) => x.id === it.id);
/** worn: 끼고 있는 것에 '착용' 딱지 (끼운 것과 가방의 것이 섞여 나오는 목록에서) */
export function itemCell(it: Item | null | undefined, o: { id?: string; up?: boolean; slot?: SlotId; big?: boolean; worn?: boolean; socks?: boolean } = {}): string {
  if (!it) return `<button type="button" class="it empty" ${o.id ?? ''} aria-label="${o.slot ? slotName(o.slot) : '빈 칸'}">${o.slot ? slotPic(o.slot) : ''}</button>`;
  return `<button type="button" class="it${o.big ? ' big' : ''}${it.g > 4 ? ' my' : ''}${canWear(G.st, it) && !meets(G.st, it) ? ' lack' : ''}" style="--g:${itemColor(it)}" ${o.id ?? ''} aria-label="${pieceOf(it) ? '세트' : GRADES[it.g].n} ${itemName(it)}${o.socks && it.j.length ? ` 보석 ${it.j.filter(Boolean).length}/${it.j.length}` : ''}">${itemPic(it)}${o.socks && it.j.length ? `<span class="jj">${it.j.map((j) => `<i>${j ? gemPic(j) : ''}</i>`).join('')}</span>` : ''}${it.e ? `<u>+${it.e}</u>` : ''}${o.worn && isWorn(it) ? '<em class="on">착용</em>' : ''}${it.x ? '<s>🔒</s>' : ''}${o.up && meets(G.st, it) && gain(it).d > 0 ? '<s class="up">▲</s>' : ''}</button>`;
}
export const optText = (l: [keyof typeof OPTS, number][]): string => l.map(([o, v]) => `${OPTS[o].n} +${v}%`).join(', ');
export const pct = (v: number): string => `${Math.round(v * 10) / 10}%`;
/** 세트 효과 줄: 켜진 것은 초록 */
export const setLines = (k: number, worn: number): string => SETS[k].fx.map((f) => `<div class="fxl ${worn >= f.n ? 'good' : 'dim'}"><b>${f.n}</b>${f.d}</div>`).join('');
/** 방어구 숙련: 이름 · 효과 줄 */
export const mastName = (e: Elem = G.st.knight): string => `${FAMILY[MASTERY[e].fam]} 숙련`;
export const mastLines = (n: number, e: Elem = G.st.knight): string => { const m = MASTERY[e], o = (x: [keyof typeof OPTS, number], k = 1) => `${OPTS[x[0]].n} +${x[1] * k}%`; return `<div class="fxl ${n ? 'good' : 'dim'}"><b>1</b>한 칸마다 ${o(m.each)}</div><div class="fxl ${n >= FAM_SLOTS.length ? 'good' : 'dim'}"><b>${FAM_SLOTS.length}</b>${m.full.map((x) => o(x)).join(', ')}</div>`; };
/** 비교 창에 견주는 능력치 [이름, 값, 보이는 꼴] */
const VS: [string, (s: Stats) => number, (v: number) => string][] = [['공격력', (s) => s.atk, num], ['체력', (s) => s.hp, num], ['치명타 확률', (s) => s.crit, pct], ['치명타 피해', (s) => s.cdmg, pct], ['공격 속도', (s) => s.aspd, (v) => '×' + v.toFixed(2)], ['이동 속도', (s) => s.speed, (v) => v.toFixed(1)], ['스킬 피해', (s) => s.skill, pct], ['스킬 범위', (s) => s.area, pct], ['재사용 감소', (s) => s.cdr, pct], ['마력 회복', (s) => s.mana, pct], ['상태 이상 시간', (s) => s.status, pct], ['받는 피해 감소', (s) => s.dr, pct], ['골드 획득', (s) => s.gold, pct]];
/** 끼고 있는 것과 나란히: 두 장비 · 달라지는 능력치 · 켜지고 꺼지는 효과 */
export function versus(it: Item, key: string): string {
  const st = G.st, old = st.eq[key] as Item | undefined, a = statsOf(st), b = statsOf(st, { ...st.eq, [key]: it }, it.id), up = (d: number) => (d > 0 ? 'good' : d < 0 ? 'bad' : 'dim'), mark = (d: number) => (d > 0 ? '▲' : d < 0 ? '▼' : '');
  const one = (x: Item | undefined, t: string) => `<div class="vc"><small>${t}</small>${x ? itemCell(x) : `<i class="it empty"></i>`}<span style="color:${x ? itemColor(x) : 'var(--dim)'}">${x ? itemName(x) + (x.e ? ' +' + x.e : '') : '빈 칸'}</span>${x ? `<small>${isJewel(x.s) ? '' : TIER3[tier3(x.l)] + ' · '}${pieceOf(x) ? '세트' : GRADES[x.g].n}</small>` : ''}</div>`;
  const rows = VS.map(([n, f, show]) => ({ n, was: show(f(a)), now: show(f(b)), d: f(b) - f(a) })).filter((r) => r.was !== r.now).map((r) => `<span>${r.n}</span><i>${r.was}</i><b class="${up(r.d)}">${r.now} ${mark(r.d)}</b>`).join('');
  const fx = (x: Item | undefined): string[] => (x ? [...(uniqOf(x) >= 0 ? [UNIQUE[x.s][uniqOf(x)].d] : []), ...(mythOf(x) ? [mythOf(x)!.d] : [])] : []), was = fx(old), now = fx(it);
  const sets = SETS.flatMap((s, i) => { const lit = (n: number) => s.fx.filter((f) => n >= f.n).length; return a.sets[i] === b.sets[i] ? [] : [`<div class="${lit(b.sets[i]) === lit(a.sets[i]) ? 'dim' : up(b.sets[i] - a.sets[i])}">${s.n} 세트 ${a.sets[i]} → ${b.sets[i]}</div>`]; });
  const more = [...was.filter((x) => !now.includes(x)).map((x) => `<div class="bad">− ${x}</div>`), ...now.filter((x) => !was.includes(x)).map((x) => `<div class="good">＋ ${x}</div>`), ...sets, ...(a.mast !== b.mast ? [`<div class="${up(b.mast - a.mast)}">${mastName()} ${a.mast} → ${b.mast}</div>`] : [])].join('');
  const d = b.power - a.power; return `<div class="vs">${one(old, '지금')}<i>▶</i>${one(it, '바꾸면')}</div><div class="vp">전투력 <i>${num(a.power)}</i> → <b class="${up(d)}">${num(b.power)}${d ? ` ${mark(d)}${num(Math.abs(d))}` : ''}</b></div>${rows ? `<div class="vt">${rows}</div>` : ''}${more ? `<div class="vf">${more}</div>` : ''}`;
}
export const find = (id: number): Item | undefined => G.st.bag.find((x) => x.id === id) ?? Object.values(G.st.eq).find((x) => x.id === id) ?? G.st.stash.find((x) => x.id === id);
/** 한 단계 강화하면 오르는 것: 장비의 기본 능력 · 끼웠을 때 내 능력 [이름, 지금, 뒤] */
export function rise(it: Item, key: string | null): { own: [string, string, string][]; rows: [string, string, string][] } {
  const up: Item = { ...it, e: it.e + 1 }, m = itemMain(it), n = itemMain(up), show = (a: number, b: number): [string, string] => (num(a) === num(b) || b < 20 ? ['+' + a.toFixed(1), '+' + b.toFixed(1)] : ['+' + num(a), '+' + num(b)]), own: [string, string, string][] = [];
  if (m.atk) own.push(['장비 공격력', ...show(m.atk, n.atk)]); if (m.hp) own.push(['장비 체력', ...show(m.hp, n.hp)]); if (!key) return { own, rows: [] };
  const a = statsOf(G.st, { ...G.st.eq, [key]: it }, it.id), b = statsOf(G.st, { ...G.st.eq, [key]: up }, it.id); return { own, rows: [['전투력', num(a.power), num(b.power)] as [string, string, string], ...VS.map(([t, f, s]): [string, string, string] => ['내 ' + t, s(f(a)), s(f(b))])].filter((r) => r[1] !== r[2]) };
}
/** 드는 재료: 그림 · 필요한 수 · 가진 수. 모자라면 붉게 */
export const cost = (c: { gold: number; dust: number }): string => `<div class="mats">${([[icon('coin'), '골드', c.gold, G.st.gold], [ico('dust'), '강화 조각', c.dust, G.st.dust]] as const).filter((x) => x[2]).map(([p, n, need, have]) => `<div class="${have < need ? 'lack' : ''}"><span>${p}</span><div><small>${n}</small><b>${num(need)}</b><small>가진 것 ${num(have)}</small></div></div>`).join('')}</div>`;
/** 보석 홈: 빈 곳은 구멍, 채운 곳은 보석. id 를 주면 누를 수 있다 */
export const sockets = (it: Item, id = ''): string => (it.j.length ? `<div class="socks">${it.j.map((j, i) => { const t = id ? 'button' : 'span'; return `<${t} ${id ? `type="button" ${id}="${i}"` : 'role="img"'} class="sock ${j ? 'full' : ''}" aria-label="${j ? `${gemTitle(j)} ${gemText(j, it.s)}` : '빈 홈'}"><i>${j ? gemPic(j) : ''}</i>${j ? `<small>${gemText(j, it.s)}</small>` : ''}</${t}>`; }).join('')}</div>` : '');
/** 끼울 때 나는 소리: 쇠 · 천 · 장신구 */
export const wearSfx = (it: Item): void => sfx(it.s === 'neck' || it.s === 'ring' ? 'charm' : it.s === 'weapon' || kindOf(it).fam === 'heavy' || kindOf(it).pic === 'shield' ? 'metal' : 'cloth');
/** head = 그림과 이름 (비교 창에는 이미 있다) */
/** 필요 능력치 한 줄 (모자라면 빨갛게) */
export function needLine(it: Item): string {
  const lack = lackOf(G.st, it), l = needOf(it).flatMap((n, i) => (n ? [`<b class="${lack[i] ? 'bad' : 'good'}">${STATS[i].n} ${n}</b>`] : []));
  return l.length ? `<div class="opt need"><span>필요</span><span>${l.join('')}</span></div>` : '';
}
/** 바탕의 개성 한 줄: 무기는 빠르기 · 피해 · 거리, 홈이 하나 더 들어가는 바탕 */
export function baseLine(it: Item): string {
  if (isJewel(it.s)) return '';
  const M = BASE_MOD[it.h ? 1 : 0], x = (n: string, v: number) => (v === 1 ? [] : [`${n} ${v > 1 ? '+' : '−'}${Math.round(Math.abs(v - 1) * 100)}%`]);
  const l = [...(it.s === 'weapon' ? [M.n, ...x('빠르기', M.spd), ...x('피해', M.m), ...x('거리', M.r)] : []), `홈 ${it.j.length}/${Math.max(it.j.length, sockMax(it.s, tierOf(it.l) % 5))}`];
  return `<div class="t c dim" style="margin-bottom:6px">${l.join(' · ')}</div>`;
}
export function itemInfo(it: Item, head = true, tap = ''): string {
  const m = itemMain(it), c = itemColor(it), set = pieceOf(it), [ko, kv] = kindOf(it).o;
  const line = (n: string, v: string) => `<div class="opt"><span>${n}</span><b>${v}</b></div>`;
  return `${head ? `<div class="row" style="align-items:center;margin:0 0 8px">${itemCell(it, { big: true })}<div><div style="color:${c};font-size:18px">${itemName(it)}${it.e ? ' +' + it.e : ''}</div><div class="dim">${isJewel(it.s) ? '' : TIER3[tier3(it.l)] + ' · '}${set ? '세트' : GRADES[it.g].n} · ${itemName(it).endsWith(baseOf(it)) ? kindOf(it).n : baseOf(it)}${kindOf(it).who ? ` · <span class="${canWear(G.st, it) ? '' : 'bad'}">${KNIGHTS[kindOf(it).who!].name}</span>` : ''}</div></div></div>` : ''}${kindOf(it).arm ? `<div class="t c goldc" style="margin-bottom:6px">${kindOf(it).arm!.d}</div>` : ''}${baseLine(it)}
    ${FAM_SLOTS.includes(it.s) ? `<div class="t c ${fits(G.st.knight, it) ? 'good' : 'dim'}" style="margin-bottom:6px">${set ? '모든 직업' : FAMILY[kindOf(it).fam!]} · ${mastName()} ${fits(G.st.knight, it) ? '✓' : '✕'}</div>` : ''}
    ${needLine(it)}${m.atk ? line('공격력', '+' + num(Math.max(1, m.atk))) : ''}${m.hp ? line('최대 체력', '+' + num(m.hp)) : ''}${line(OPTS[ko].n, `+${pct(kv)}`)}${it.o.map(([o, v]) => line(OPTS[o].n, `<span class="good">+${v}%</span>`)).join('')}
    ${mythOf(it) ? `<div class="uq myq">✦ ${mythOf(it)!.d}</div>` : ''}${uniqOf(it) >= 0 ? `<div class="uq">★ ${UNIQUE[it.s][uniqOf(it)].d}</div>` : ''}${it.w !== undefined ? `<div class="uq wdq">◆ ${WORDS[it.w].n}: ${optText(WORDS[it.w].o)}</div>` : ''}${sockets(it, tap)}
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
/** 이름 + 이/가 (또는 을/를, 은/는) */
export const josa = (n: string, a = '이', b = '가'): string => n + ((n.charCodeAt(n.length - 1) - 0xac00) % 28 ? a : b);
export const esc = (s: string): string => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
export const sheetOpen = (): string => sheetKey;
/** 창이 막 뜬 순간의 클릭은 버린다: 마을 사람을 터치해 열면 그 터치의 클릭이 방금 뜬 창의 장비 칸에 들어가 강화 · 판매 창까지 열렸다 */
let hushUntil = 0, hushed = false;
function hush(s: HTMLElement): void { hushUntil = performance.now() + 350; if (hushed) return; hushed = true; s.addEventListener('click', (e) => { if (performance.now() < hushUntil) { e.stopPropagation(); e.preventDefault(); } }, true); }
export function sheet(key: string, title: string, body: string, foot = '', o: { noClose?: boolean; shut?: () => void; right?: string } = {}): HTMLElement {
  const s = $('#sheet'), top = sheetKey === key ? (s.querySelector('.sbody')?.scrollTop ?? 0) : 0; if (!sheetKey) { back = document.activeElement as HTMLElement | null; sfx('ui_open'); hush(s); } if (sheetKey && sheetKey !== key) onShut?.(); /* 다른 창으로 바뀔 때도 앞 창을 닫은 것으로 */ sheetKey = key; onShut = o.shut ?? null; s.classList.remove('see');
  s.setAttribute('aria-label', title); s.innerHTML = `${title ? `<div class="shead"><h2>${title}</h2>${o.right ?? ''}${o.noClose ? '' : '<button class="round" type="button" data-shut aria-label="닫기"><svg viewBox="0 0 24 24"><path d="M5 5l14 14M19 5 5 19" stroke="currentColor" stroke-width="3" stroke-linecap="round"/></svg></button>'}</div>` : ''}<div class="sbody">${body}</div>${foot ? `<div class="sfoot">${foot}</div>` : ''}`;
  s.classList.remove('hidden'); $('.sbody', s).scrollTop = top; s.querySelector('[data-shut]')?.addEventListener('click', shut); return s;
}
export function shut(): void { if (!sheetKey) return; sheetKey = ''; $('#sheet').classList.add('hidden'); $('#sheet').innerHTML = ''; sfx('ui_close'); const f = onShut; onShut = null; f?.(); back?.focus?.({ preventScroll: true }); }
export function pop(html: string): HTMLElement { const p = $('#pop'); p.innerHTML = `<div class="box">${html}</div>`; p.classList.remove('hidden'); p.querySelectorAll('[data-x]').forEach((b) => b.addEventListener('click', unpop)); return p; }
export function unpop(): void { $('#pop').classList.add('hidden'); $('#pop').innerHTML = ''; }
export function ask(title: string, text: string, yes: string, f: () => void): void { const p = pop(`<h3>${title}</h3><p class="t c">${text}</p><div class="row"><button class="btn" type="button" data-x>취소</button><button class="btn gold" type="button" data-y>${yes}</button></div>`); $('[data-y]', p).addEventListener('click', () => { unpop(); f(); }); }
export const on = (r: ParentNode, s: string, f: (e: HTMLElement) => void): void => r.querySelectorAll<HTMLElement>(s).forEach((e) => e.addEventListener('click', () => f(e)));
export const knightName = (e: Elem): string => KNIGHTS[e].name;
