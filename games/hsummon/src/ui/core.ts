/** 화면들이 같이 쓰는 것: 지금 상태 · 서버 부르기 · 창 · 알림 · 카드 그림 */
import { CHAR, ELEM_NAME, GEAR, GRADE_NAME, GEAR_GRADE_NAME, K, ROLE, SET, STRONG, SYN, SYNS, synOf, type Elem, type Role, type SynRow } from '../../../../supabase/functions/_shared/hsummon/data.ts';
import type { ActionId, Char, Gear, HsState, Reward } from '../../../../supabase/functions/_shared/hsummon/rules.ts';
import { ApiError, type HsApi, type Reply } from '../net/api';
import { ELEM_CSS, ICON, ITEM, SKILL_ICON, UI, elemIcon, faceOf, tintOf } from '../battle/looks';
import { calm } from '../settings';
import { flyTo } from './fx';

export { calm };

export interface Deps {
  api: HsApi; first: Reply;
  sfx(name: string, rate?: number, gain?: number): void; openSound(): void; openRanking(): void; bgm(scene: 'main' | 'boss'): void; needLogin(): void;
}
export const G: { s: HsState; sia: number; d: Deps; busy: boolean; redraw: () => void } = { s: null as unknown as HsState, sia: 0, d: null as unknown as Deps, busy: false, redraw: () => undefined };
/**
 * 다른 화면으로 데려가는 길 (ui/app.ts 가 채운다 — 전투 · 튜토리얼이 app.ts 를 직접 부르면 서로 물고 물린다):
 * grow = 기사단으로 옮겨 그 캐릭터의 성장 탭 · fill = 팀의 빈 자리를 뽑은 동료로 채움 · welcome = 무료 10번을 뽑고 팀까지 채움
 */
export const NAV: { grow(u: number): void; gear(u: number): void; team(): void; fill(): Promise<void>; welcome(): Promise<void> } = { grow: () => undefined, gear: () => undefined, team: () => undefined, fill: () => Promise.resolve(), welcome: () => Promise.resolve() };
export const $ = <T extends HTMLElement = HTMLElement>(q: string, root: ParentNode = document): T => root.querySelector<T>(q)!;
export const esc = (s: string): string => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
export const num = (n: number): string => Math.floor(n).toLocaleString('ko-KR');
export const now = (): number => G.d.api.now();

const FAILS: Record<string, string> = {
  'no dia': '다이아가 부족해요', 'no gold': '골드가 부족해요', 'no coins': '해피코인이 부족해요', 'not enough coin': '해피코인이 부족해요', 'no ticket': '뽑기권이 없어요', 'no stone': '강화석이 부족해요',
  'no entry': '오늘 횟수를 다 썼어요', locked: '아직 열리지 않았어요', 'bag full': '가방이 가득 찼어요. 캐릭터나 장비를 정리해 주세요', 'max level': '더 올릴 수 없어요',
  'not ready': '아직 조건이 안 됐어요', 'bad material': '재료로 쓸 수 없어요', 'same char': '같은 캐릭터는 한 팀에 한 명만', 'empty team': '팀에 한 명은 있어야 해요',
  already: '이미 받았어요', nothing: '받을 것이 없어요', 'no fuse': '진급할 수 있는 캐릭터가 없어요', 'no enhance': '강화에 쓸 남는 장비가 없어요', 'sub max': '월정액은 ' + K.subMaxDays + '일까지만 쌓을 수 있어요', 'need starter': '먼저 기사를 골라 주세요', 'no run': '진행 중인 전투가 없어요', 'no pick': '선택권이 없어요', 'no essence': '원소 정수가 모자라요',
  ended: '끝난 이벤트예요', 'bad coupon': '없는 쿠폰이에요', 'coupon used': '이미 쓴 쿠폰이에요. 우편함을 확인해 주세요', 'coupon expired': '기간이 지난 쿠폰이에요',
  'coupon ended': '모두 소진된 쿠폰이에요', 'coupon wait': '여러 번 틀렸어요. 10분 뒤에 다시 해 주세요',
  'no opponent': '상대 목록이 바뀌었어요. 다시 찾아 주세요', 'no replay': '다시 볼 수 없는 전투예요', 'old rules': '예전 규칙이라 볼 수 없어요', 'no helper': '지금은 데려갈 수 없는 도우미예요. 다시 골라 주세요', 'arena off': '아레나는 지금 점검 중이에요', 'no arena coin': '아레나 코인이 부족해요', 'sold out': '다 팔렸어요',
  'game closed': '지금은 닫혀 있는 게임이에요', 'need login': '다시 로그인해 주세요', conflict: '다른 기기에서 바뀌었어요. 다시 해 주세요', 'no char': '없는 캐릭터예요', 'no gear': '없는 장비예요',
  'pickup changed': '픽업이 바뀌었어요. 확인하고 다시 뽑아 주세요',
};
let toastT = 0;
export function showToast(html: string, ms = 1800): void {
  const t = $('#toast');
  t.innerHTML = html;
  // 창이 떠 있으면 위쪽에 (창 아래의 버튼을 가리지 않게)
  t.classList.toggle('top', popOpen());
  // 전투 중 (창이 없을 때) 에는 전투 그림 위쪽에 — 아래의 행동 버튼을 가리지 않게
  t.classList.toggle('mid', !popOpen() && !$('#battle').classList.contains('hidden'));
  t.classList.add('show');
  clearTimeout(toastT);
  toastT = window.setTimeout(() => t.classList.remove('show'), ms);
  toastAt = performance.now();
}
let toastAt = 0;
/** 알림은 다음에 화면을 누르면 바로 사라진다 (화면을 가리지 않게) */
export function hideToast(): void { clearTimeout(toastT); $('#toast').classList.remove('show'); }
if (typeof document !== 'undefined') document.addEventListener('pointerdown', () => { if (performance.now() - toastAt > 500) hideToast(); }, { passive: true, capture: true });
/** 서버(또는 기기 규칙)에 동작 하나. 실패하면 알리고 null */
let chain: Promise<unknown> = Promise.resolve();
let resync = false;
/** 마지막으로 서버 답을 받은 때 (화면으로 돌아올 때마다 다시 읽지 않게) */
export let lastReply = 0;
export function call(action: ActionId, args: unknown[] = [], quiet = false): Promise<Reply | null> {
  const run = async (): Promise<Reply | null> => {
    G.busy = true;
    document.body.classList.add('busy');
    try {
      const r = await G.d.api.act(action, args);
      G.s = r.state; G.sia = r.sia; lastReply = Date.now();
      G.redraw();
      return r;
    } catch (e) {
      if (e instanceof ApiError && e.message === 'need login') G.d.needLogin();
      if (!quiet) showToast(e instanceof ApiError ? FAILS[e.message] ?? '처리하지 못했어요' : '연결이 불안정해요. 잠시 뒤에 다시 해 주세요', 2600);
      if (!quiet) G.d.sfx('ui_deny');
      // 응답을 못 받은 동작은 서버에서는 됐을 수 있다 (뽑기 · 구매): 조용히 한 번 다시 읽어 화면을 서버와 맞춘다.
      // 'pickup changed' = 화면이 옛 픽업을 보여 주고 있었다 (픽업이 바뀌는 순간 · 운영자가 방금 바꿈): 뽑히지 않았고, 바로 다시 읽어 새 픽업을 그린다
      const stale = e instanceof ApiError && e.message === 'pickup changed';
      if ((stale || !(e instanceof ApiError)) && action !== 'ping' && !resync) { resync = true; window.setTimeout(() => { void call('ping', [], true).finally(() => { resync = false; }); }, stale ? 0 : 1500); }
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
  if (popOpen()) G.d.sfx('ui_close');
  overlay().classList.add('hidden');
  overlay().innerHTML = '';
  setScene(overlay(), undefined);
  const f = onClose; onClose = null; f?.();
}
/** 창 뒤의 그림 (이야기 장면): 지역의 전투 배경을 크림빛으로 씻어 깐다. 없으면 여느 어두운 가림막 */
function setScene(o: HTMLElement, bg: { far: string; ground?: string } | undefined): void {
  o.classList.toggle('hall', !!bg && !bg.ground);
  o.classList.toggle('scene', !!bg);
  if (bg) { o.style.setProperty('--far', `url("${bg.far}")`); o.style.setProperty('--ground', bg.ground ? `url("${bg.ground}")` : 'none'); }
  else { o.style.removeProperty('--far'); o.style.removeProperty('--ground'); }
}
/** 창의 빛깔: 보상 gold · 뽑기 purple · 성장 green · 전투 red · 그 밖 (없음) */
export type Tint = '' | 'gold' | 'purple' | 'green' | 'red' | 'blue';
/** 창 하나를 띄운다. data-close 가 달린 것을 누르면 닫힌다 (잠근 창이 아니면 오른쪽 위에 닫기 단추가 붙는다). wide = 긴 목록용 */
export function pop(html: string, opts: { wide?: boolean; lock?: boolean; closed?: () => void; tint?: Tint; scene?: { far: string; ground?: string } } = {}): HTMLElement {
  const o = overlay();
  onClose = null;
  setScene(o, opts.scene);
  // 새로 뜨는 창만 탄성 있게 튀어나온다 (같은 창을 다시 그릴 때는 가만히). 다시 그릴 때는 읽던 자리를 지킨다
  const fresh = o.classList.contains('hidden');
  if (fresh && !opts.lock) G.d.sfx('ui_open');
  const top = fresh ? 0 : o.querySelector('.popin')?.scrollTop ?? 0;
  o.innerHTML = `<div class="pop panel${opts.wide ? ' wide' : ''}${fresh ? ' in' : ''}${opts.tint ? ' t-' + opts.tint : ''}">${opts.lock ? '' : `<button class="xbtn" data-close type="button" aria-label="닫기"><img alt="" src="${icon('close')}" /></button>`}<div class="popin">${html}</div></div>`;
  o.classList.remove('hidden');
  if (top && sameTitle === titleOf(o)) o.querySelector('.popin')!.scrollTop = top;
  sameTitle = titleOf(o);
  o.onclick = (e) => {
    const t = e.target as HTMLElement;
    // 서버 답을 기다리는 동안에는 바깥을 눌러도 닫지 않는다: 창 안의 단추도 그동안 눌리지 않고, 닫아도 답이 오면 다시 뜬다
    if (G.busy && t === o) return;
    if (t.closest('[data-close]') || (t === o && !opts.lock)) closePop();
  };
  onClose = opts.closed ?? null;
  return o.firstElementChild as HTMLElement;
}
let sameTitle = '';
const titleOf = (o: HTMLElement): string => o.querySelector('h2')?.textContent ?? '';
/** 창 제목 (금빛 이름판 + 아이콘) */
export const title = (text: string, ic = ''): string => `<h2 class="ttl">${ic ? `<img alt="" src="${icon(ic)}" />` : ''}<span>${text}</span></h2>`;
export const popOpen = (): boolean => !overlay().classList.contains('hidden');
export function confirmPop(head: string, body: string, yes: string): Promise<boolean> {
  return new Promise((ok) => {
    let done = false;
    const p = pop(`${title(head)}<div class="cbody">${body}</div><div class="two"><button class="btn gold" id="yes" type="button">${yes}</button><button class="btn quiet" data-close type="button">취소</button></div>`, { closed: () => { if (!done) ok(false); } });
    $('#yes', p).onclick = () => { done = true; closePop(); ok(true); };
  });
}

// ----- 그림 -----
export const icon = (k: string): string => UI[k] ?? (ICON as Record<string, string>)[k] ?? ITEM[k] ?? SKILL_ICON[k] ?? '';
/** 글자 대신 쓰는 작은 그림 */
export const ic = (k: string, alt = ''): string => `<img class="ic" alt="${alt}" src="${icon(k)}" />`;
export const ROLE_IC: Record<Role, string> = { tank: 'def', melee: 'weapon', fast: 'spd', ranged: 'ranged', support: 'support', control: 'control' };
export const roleTag = (r: Role): string => `<span class="rtag">${ic(ROLE_IC[r])}${ROLE[r].name}</span>`;
/** 이 속성이 강한 상대 (그림으로) */
export const strongIcons = (e: Elem): string => `<span class="edge">${elDot(e)}<i class="arr"></i>${STRONG[e].map((x) => elDot(x)).join('')}</span>`;
export const SLOT_IC = ['weapon', 'armor', 'ring'];
/** 화면 안의 작은 탭 (한 화면에 한 가지씩 보이게 나눈다). data-<name>="<id>" 로 누른 것을 안다 */
export const seg = (name: string, items: [string, string, string?][], cur: string): string =>
  `<div class="seg" role="tablist">${items.map(([id, label, icn]) => `<button class="segb${id === cur ? ' on' : ''}" type="button" role="tab" aria-selected="${id === cur}" data-${name}="${id}">${icn ? ic(icn) : ''}<span>${label}</span></button>`).join('')}</div>`;
export function onSeg(root: ParentNode, name: string, f: (id: string) => void): void {
  for (const b of root.querySelectorAll<HTMLElement>(`[data-${name}]`)) b.onclick = () => { G.d.sfx('ui_tab'); f(b.dataset[name]!); };
}
export const CUR: Record<string, { name: string; img: string }> = {
  dia: { name: '다이아', img: icon('dia') }, gold: { name: '골드', img: ITEM.coin }, exp: { name: '경험치 물약', img: ITEM.potion_small }, stone: { name: '강화석', img: icon('stone') }, ess: { name: '원소 정수', img: icon('ess') },
  tc: { name: '캐릭터 뽑기권', img: icon('tc') }, tg: { name: '장비 뽑기권', img: icon('tg') }, hsel: { name: '영웅 선택권', img: icon('hsel') }, pick: { name: '전설 보스 선택권', img: icon('hsel') }, sia: { name: '해피코인', img: icon('happycoin') },
};
export const cur = (k: string, v: number | string): string => `<span class="cv"><img alt="${CUR[k].name}" src="${CUR[k].img}" />${typeof v === 'number' ? num(v) : v}</span>`;
/** 큰 보상 칸 (출석 · 패스 · 신규 7일): 그림 위에 수 */
export function rewardTiles(r: Reward): string {
  const out: string[] = [];
  if (r.pick) out.push(`<span class="rt g2"><img alt="${CUR.pick.name}" src="${CUR.pick.img}" /><b>전설 ${r.pick}</b></span>`);
  for (const k of ['dia', 'gold', 'exp', 'stone', 'ess', 'tc', 'tg', 'hsel'] as const) if (r[k]) out.push(`<span class="rt"><img alt="${CUR[k].name}" src="${CUR[k].img}" /><b>${r[k]! >= 10000 ? String(Math.floor(r[k]! / 1000) / 10) + '만' : num(r[k]!)}</b></span>`);
  for (const g of r.gear ?? []) out.push(`<span class="rt"><img alt="${GEAR[g].name}" src="${ITEM[GEAR[g].art]}" /><b>1</b></span>`);
  for (const c of r.chars ?? []) out.push(`<span class="rt"><img alt="${CHAR[c].name}" src="${faceOf(c)}" /><b>1</b></span>`);
  return `<span class="rts">${out.join('')}</span>`;
}
export function rewardHtml(r: Reward): string {
  const out: string[] = [];
  if (r.pick) out.push(`<span class="cv g2"><img alt="${CUR.pick.name}" src="${CUR.pick.img}" />전설 보스 선택권 ${r.pick}</span>`);
  for (const k of ['dia', 'gold', 'exp', 'stone', 'ess', 'tc', 'tg', 'hsel'] as const) if (r[k]) out.push(cur(k, r[k]!));
  for (const g of r.gear ?? []) out.push(`<span class="cv g${GEAR[g].grade}"><img alt="" src="${ITEM[GEAR[g].art]}" />${GEAR[g].name}</span>`);
  for (const c of r.chars ?? []) out.push(`<span class="cv"><img alt="" src="${faceOf(c)}" />${CHAR[c].name}</span>`);
  return `<div class="rew">${out.join('') || '<span class="cv">—</span>'}</div>`;
}
/** 보상 알림: 골드와 다이아는 위쪽 재화 줄로 날아간다 */
export function gotToast(r: Reward | undefined): void {
  if (!r) return;
  showToast(rewardHtml(r), 2200); G.d.sfx(r.dia ? 'get_dia' : r.tc || r.tg || r.hsel || r.pick ? 'get_ticket' : 'coin');
  if (r.dia) flyTo(document.querySelector('#curDia'), CUR.dia.img, Math.min(6, 2 + Math.floor(r.dia / 20)));
  if (r.gold) flyTo(document.querySelector('#curGold'), CUR.gold.img, 4);
}
/** 배치 보너스 값을 적는 글자. 독은 규칙이 천분율로 들고 있어 (10 = 1%) %로 바꿔 적는다 — 화면에는 ‰ 를 쓰지 않는다 */
export const setVal = (e: Elem, list: number[]): string => list.map((v) => (SET[e].unit === '‰' ? v / 10 : v)).join(' / ') + '%';
export const elDot = (e: Elem): string => { const u = elemIcon(e); return u ? `<img class="eldot" alt="${ELEM_NAME[e]}" src="${u}" />` : `<i class="eldot" style="--el:${ELEM_CSS[e]}">${ELEM_NAME[e][0]}</i>`; };
/**
 * 팀 조합 효과 (data.ts synOf): 켜진 것은 금빛 칩, 한 명만 더 넣으면 켜지는 것은 점선 칩에 '+1'. 줄을 누르면 설명 창 (synPop).
 * 편성 화면 · 전투 준비 · 전투 시작 알림이 같은 줄을 쓴다. near = '하나만 더'를 몇 개까지 보일지
 */
const synIc = (r: SynRow): string => (r.set ? elDot(r.set) : ic(r.ic));
export const synVal = (r: SynRow, v = r.v): string => (r.unit === '‰' ? v / 10 + '%' : r.unit ? '+' + v + r.unit : '+' + v);
export function synChips(ids: string[], near = 3): string {
  const rows = synOf(ids).rows;
  const on = rows.filter((r) => r.on), more = rows.filter((r) => r.near).slice(0, near);
  if (!on.length && !more.length) return '';
  return `<button class="synrow" type="button" data-syn aria-label="팀 조합 효과 보기">${on.map((r) => `<span class="syn on">${synIc(r)}<b>${r.set ? SET[r.set].note : r.n}</b></span>`).join('')}${more.map((r) => `<span class="syn near">${synIc(r)}<b>${r.set ? ELEM_NAME[r.set] : r.n}</b><em>+1</em></span>`).join('')}</button>`;
}
/** 조합 효과 설명 창: 켜진 것 · 하나만 더 · (all 이면) 나머지도 */
export function synPop(ids: string[]): void {
  const rows = synOf(ids).rows;
  const line = (r: SynRow): string => `<li class="${r.on ? 'on' : 'near'}">${synIc(r)}<span><b>${r.set ? ELEM_NAME[r.set] + ' 속성 모으기' : r.n}</b><small>${r.note} ${synVal(r)}${r.next ? ' → 한 명 더 ' + synVal(r, r.next) : ''}</small></span><em>${r.on ? '켜짐' : '1명 더'}</em></li>`;
  const have = new Set(rows.map((r) => r.id));
  const rest = SYNS.filter((k) => !have.has(k)).map((k) => `<li class="off">${ic(SYN[k].ic)}<span><b>${SYN[k].n}</b><small>${SYN[k].need} · ${SYN[k].note}</small></span></li>`).join('');
  pop(`${title('팀 조합 효과', 'party')}<ul class="synlist">${rows.map(line).join('')}${rest}</ul><p class="hint">같은 속성은 2명부터, 3 · 4명이면 더 세져요</p>`);
}
export function onSyn(root: ParentNode, ids: () => string[]): void { for (const b of root.querySelectorAll<HTMLElement>('[data-syn]')) b.onclick = () => synPop(ids()); }
const stars = (st: number, tr = 0): string => `<span class="stg${tr ? ' tr' : ''}">${'★'.repeat(st)}${tr ? '<b>+' + tr + '</b>' : ''}</span>`;
/** 캐릭터 카드 (종류만 · 또는 가진 캐릭터). dot = 오른쪽 위 모서리의 빨간 점 (읽을 새 인연 이야기가 있다) */
export function charCard(c: string, o: { st?: number; lv?: number; tr?: number; u?: number; cls?: string; tag?: string; dim?: boolean; up?: boolean; dot?: boolean; lvu?: boolean } = {}): string {
  const d = CHAR[c];
  const tint = tintOf(c);
  return `<button class="cc g${d.grade} ${o.cls ?? ''}${o.dim ? ' dim' : ''}" type="button" data-c="${c}"${o.u ? ` data-u="${o.u}"` : ''} style="--el:${ELEM_CSS[d.elem]}">
    <span class="pic"><img alt="" loading="lazy" src="${faceOf(c, o.st ?? 1)}" />${tint ? `<i class="wash" style="background:${tint}"></i>` : ''}${o.st ? stars(o.st, o.tr) : ''}</span>
    ${elDot(d.elem)}${o.lv ? `<span class="lv">${o.lv}</span>` : ''}${o.tag ? `<span class="tagx">${o.tag}</span>` : ''}${o.up ? `<img class="upic" alt="진급할 수 있음" src="${icon('promote')}" />` : ''}${o.dot ? '<i class="dot" aria-label="새 인연 이야기"></i>' : ''}${o.lvu ? '<b class="lvu" aria-label="레벨을 올릴 수 있음">UP</b>' : ''}
    <span class="nm">${d.name}</span></button>`;
}
export const ownCard = (ch: Char, o: { cls?: string; tag?: string; up?: boolean; dot?: boolean; lvu?: boolean } = {}): string => charCard(ch.c, { st: ch.st, lv: ch.lv, tr: ch.tr, u: ch.u, cls: (o.cls ?? '') + (ch.lk ? ' lk' : ''), tag: o.tag, up: o.up, dot: o.dot, lvu: o.lvu });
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
/** 장비 능력치를 그림 + 수로 */
export function gearStatHtml(id: string, p = 0): string {
  const d = GEAR[id], m = 10 + p;
  const v = (x: number): number => Math.floor((x * m) / 10);
  const one = (k: string, name: string, x: number, unit = '%'): string => `<span class="sv">${ic(k, name)}+${v(x)}${unit}</span>`;
  return `<span class="svs">${d.atk ? one('stat_str', '공격', d.atk) : ''}${d.hp ? one('stat_vit', '체력', d.hp) : ''}${d.def ? one('def', '방어', d.def) : ''}${d.spd ? one('spd', '속도', d.spd) : ''}${d.crit ? one('crit', '치명', d.crit, '%p') : ''}</span>${d.note ? `<small class="gnote">${d.note}</small>` : ''}`;
}
/** 화면 가운데 반짝 (뽑기 · 진급 · 보상) */
export function flash(cls = ''): void {
  if (calm()) return;
  const f = document.createElement('i');
  f.className = 'flashfx ' + cls;
  document.body.appendChild(f);
  f.addEventListener('animationend', () => f.remove());
}
