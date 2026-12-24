/** 화면들이 같이 쓰는 것: 지금 상태 · 서버 부르기 · 창 · 알림 · 카드 그림 */
import { CHAR, ELEM_NAME, GEAR, GRADE_NAME, GEAR_GRADE_NAME, type Elem } from '../../../../supabase/functions/_shared/hsummon/data.ts';
import type { ActionId, Char, Gear, HsState, Reward } from '../../../../supabase/functions/_shared/hsummon/rules.ts';
import { ApiError, type HsApi, type Reply } from '../net/api';
import { ELEM_CSS, ICON, ITEM, UI, elemIcon, faceOf, tintOf } from '../battle/looks';
import { calm } from '../settings';
import { flyTo } from './fx';

export { calm };

export interface Deps {
  api: HsApi; first: Reply;
  sfx(name: string): void; openSound(): void; openRanking(): void; bgm(scene: 'main' | 'boss'): void; needLogin(): void;
}
export const G: { s: HsState; sia: number; d: Deps; busy: boolean; redraw: () => void } = { s: null as unknown as HsState, sia: 0, d: null as unknown as Deps, busy: false, redraw: () => undefined };
export const $ = <T extends HTMLElement = HTMLElement>(q: string, root: ParentNode = document): T => root.querySelector<T>(q)!;
export const esc = (s: string): string => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
export const num = (n: number): string => Math.floor(n).toLocaleString('ko-KR');
export const now = (): number => G.d.api.now();

const FAILS: Record<string, string> = {
  'no dia': '다이아가 부족해요', 'no gold': '골드가 부족해요', 'no coins': '해피코인이 부족해요', 'not enough coin': '해피코인이 부족해요', 'no ticket': '뽑기권이 없어요', 'no stone': '강화석이 부족해요',
  'no entry': '오늘 횟수를 다 썼어요', locked: '아직 열리지 않았어요', 'bag full': '가방이 가득 찼어요. 캐릭터나 장비를 정리해 주세요', 'max level': '더 올릴 수 없어요',
  'not ready': '아직 조건이 안 됐어요', 'bad material': '재료로 쓸 수 없어요', 'same char': '같은 캐릭터는 한 팀에 한 명만', 'empty team': '팀에 한 명은 있어야 해요',
  already: '이미 받았어요', nothing: '받을 것이 없어요', 'need starter': '먼저 기사를 골라 주세요', 'no run': '진행 중인 전투가 없어요', 'no pick': '선택권이 없어요',
  'game closed': '지금은 닫혀 있는 게임이에요', 'need login': '다시 로그인해 주세요', conflict: '다른 기기에서 바뀌었어요. 다시 해 주세요', 'no char': '없는 캐릭터예요', 'no gear': '없는 장비예요',
};
let toastT = 0;
export function showToast(html: string, ms = 1800): void {
  const t = $('#toast');
  t.innerHTML = html;
  t.classList.add('show');
  clearTimeout(toastT);
  toastT = window.setTimeout(() => t.classList.remove('show'), ms);
}
/** 서버(또는 기기 규칙)에 동작 하나. 실패하면 알리고 null */
let chain: Promise<unknown> = Promise.resolve();
export function call(action: ActionId, args: unknown[] = [], quiet = false): Promise<Reply | null> {
  const run = async (): Promise<Reply | null> => {
    G.busy = true;
    document.body.classList.add('busy');
    try {
      const r = await G.d.api.act(action, args);
      G.s = r.state; G.sia = r.sia;
      G.redraw();
      return r;
    } catch (e) {
      if (e instanceof ApiError && e.message === 'need login') G.d.needLogin();
      if (!quiet) showToast(e instanceof ApiError ? FAILS[e.message] ?? '처리하지 못했어요' : '연결이 불안정해요. 잠시 뒤에 다시 해 주세요', 2600);
      return null;
    } finally {
      G.busy = false;
      document.body.classList.remove('busy');
    }
  };
  const p = chain.then(run, run);
  chain = p;
  return p;
}

// ----- 창 -----
const overlay = (): HTMLElement => $('#overlay');
let onClose: (() => void) | null = null;
export function closePop(): void {
  overlay().classList.add('hidden');
  overlay().innerHTML = '';
  const f = onClose; onClose = null; f?.();
}
/** 창 하나를 띄운다. data-close 가 달린 것을 누르면 닫힌다. wide = 긴 목록용 */
export function pop(html: string, opts: { wide?: boolean; lock?: boolean; closed?: () => void } = {}): HTMLElement {
  const o = overlay();
  onClose = null;
  // 새로 뜨는 창만 탄성 있게 튀어나온다 (같은 창을 다시 그릴 때는 가만히)
  const fresh = o.classList.contains('hidden');
  o.innerHTML = `<div class="pop panel${opts.wide ? ' wide' : ''}${fresh ? ' in' : ''}">${html}</div>`;
  o.classList.remove('hidden');
  o.onclick = (e) => {
    const t = e.target as HTMLElement;
    if (t.closest('[data-close]') || (t === o && !opts.lock)) closePop();
  };
  onClose = opts.closed ?? null;
  return o.firstElementChild as HTMLElement;
}
export const popOpen = (): boolean => !overlay().classList.contains('hidden');
export function confirmPop(title: string, body: string, yes: string): Promise<boolean> {
  return new Promise((ok) => {
    let done = false;
    const p = pop(`<h2>${title}</h2><p>${body}</p><div class="two"><button class="btn gold" id="yes" type="button">${yes}</button><button class="btn" data-close type="button">취소</button></div>`, { closed: () => { if (!done) ok(false); } });
    $('#yes', p).onclick = () => { done = true; closePop(); ok(true); };
  });
}

// ----- 그림 -----
export const icon = (k: string): string => UI[k] ?? ICON[k] ?? ITEM[k] ?? '';
export const CUR: Record<string, { name: string; img: string }> = {
  dia: { name: '다이아', img: icon('dia') }, gold: { name: '골드', img: ITEM.coin }, exp: { name: '경험치 물약', img: ITEM.potion_small }, stone: { name: '강화석', img: icon('stone') },
  tc: { name: '캐릭터 뽑기권', img: icon('tc') }, tg: { name: '장비 뽑기권', img: icon('tg') }, hsel: { name: '영웅 선택권', img: icon('hsel') }, sia: { name: '해피코인', img: icon('happycoin') },
};
export const cur = (k: string, v: number | string): string => `<span class="cv"><img alt="${CUR[k].name}" src="${CUR[k].img}" />${typeof v === 'number' ? num(v) : v}</span>`;
export function rewardHtml(r: Reward): string {
  const out: string[] = [];
  for (const k of ['dia', 'gold', 'exp', 'stone', 'tc', 'tg', 'hsel'] as const) if (r[k]) out.push(cur(k, r[k]!));
  for (const g of r.gear ?? []) out.push(`<span class="cv g${GEAR[g].grade}"><img alt="" src="${ITEM[GEAR[g].art]}" />${GEAR[g].name}</span>`);
  for (const c of r.chars ?? []) out.push(`<span class="cv"><img alt="" src="${faceOf(c)}" />${CHAR[c].name}</span>`);
  return `<div class="rew">${out.join('') || '<span class="cv">—</span>'}</div>`;
}
/** 보상 알림: 골드와 다이아는 위쪽 재화 줄로 날아간다 */
export function gotToast(r: Reward | undefined): void {
  if (!r) return;
  showToast(rewardHtml(r), 2200); G.d.sfx('coin');
  if (r.dia) flyTo(document.querySelector('#curDia'), CUR.dia.img, Math.min(6, 2 + Math.floor(r.dia / 20)));
  if (r.gold) flyTo(document.querySelector('#curGold'), CUR.gold.img, 4);
}
export const elDot = (e: Elem): string => { const u = elemIcon(e); return u ? `<img class="eldot" alt="${ELEM_NAME[e]}" src="${u}" />` : `<i class="eldot" style="--el:${ELEM_CSS[e]}">${ELEM_NAME[e][0]}</i>`; };
const stars = (st: number, tr = 0): string => `<span class="stg${tr ? ' tr' : ''}">${'★'.repeat(st)}${tr ? '+' + tr : ''}</span>`;
/** 캐릭터 카드 (종류만 · 또는 가진 캐릭터) */
export function charCard(c: string, o: { st?: number; lv?: number; tr?: number; u?: number; cls?: string; tag?: string; dim?: boolean } = {}): string {
  const d = CHAR[c];
  const tint = tintOf(c);
  return `<button class="cc g${d.grade} ${o.cls ?? ''}${o.dim ? ' dim' : ''}" type="button" data-c="${c}"${o.u ? ` data-u="${o.u}"` : ''} style="--el:${ELEM_CSS[d.elem]}">
    <span class="pic"><img alt="" loading="lazy" src="${faceOf(c, o.st ?? 1)}" />${tint ? `<i class="wash" style="background:${tint}"></i>` : ''}</span>
    ${elDot(d.elem)}${o.st ? stars(o.st, o.tr) : ''}${o.lv ? `<span class="lv">Lv.${o.lv}</span>` : ''}${o.tag ? `<span class="tagx">${o.tag}</span>` : ''}
    <span class="nm">${d.name}</span></button>`;
}
export const ownCard = (ch: Char, o: { cls?: string; tag?: string } = {}): string => charCard(ch.c, { st: ch.st, lv: ch.lv, tr: ch.tr, u: ch.u, cls: (o.cls ?? '') + (ch.lk ? ' lk' : ''), tag: o.tag });
export function gearCard(g: Gear | string, o: { cls?: string; tag?: string } = {}): string {
  const id = typeof g === 'string' ? g : g.g;
  const d = GEAR[id];
  const own = typeof g === 'string' ? null : g;
  return `<button class="cc gear g${d.grade} ${o.cls ?? ''}${own?.lk ? ' lk' : ''}" type="button" data-g="${id}"${own ? ` data-u="${own.u}"` : ''}>
    <span class="pic"><img alt="" loading="lazy" src="${ITEM[d.art]}" /></span>${own && own.p ? `<span class="lv">+${own.p}</span>` : ''}${o.tag ? `<span class="tagx">${o.tag}</span>` : ''}
    <span class="nm">${d.name}</span></button>`;
}
export const gradeName = (c: string): string => GRADE_NAME[CHAR[c].grade];
export const gearGradeName = (g: string): string => GEAR_GRADE_NAME[GEAR[g].grade];
export function gearStat(id: string, p = 0): string {
  const d = GEAR[id], m = 10 + p;
  const v = (x: number): number => Math.floor((x * m) / 10);
  const out: string[] = [];
  if (d.atk) out.push('공격 +' + v(d.atk) + '%');
  if (d.hp) out.push('체력 +' + v(d.hp) + '%');
  if (d.def) out.push('방어 +' + v(d.def) + '%');
  if (d.spd) out.push('속도 +' + v(d.spd) + '%');
  if (d.crit) out.push('치명 +' + v(d.crit) + '%p');
  if (d.note) out.push(d.note);
  return out.join(' · ');
}
/** 화면 가운데 반짝 (뽑기 · 진급 · 보상) */
export function flash(cls = ''): void {
  if (calm()) return;
  const f = document.createElement('i');
  f.className = 'flashfx ' + cls;
  document.body.appendChild(f);
  f.addEventListener('animationend', () => f.remove());
}
