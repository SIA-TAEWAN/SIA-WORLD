/** 기사단: 팀 편성 · 캐릭터 목록과 상세 (레벨 · 합성 · 초월 · 장비) · 장비 목록 */
import { CHAR, ELEMS, ELEM_NAME, GEAR, GRADE_NAME, K, ROLE, SET, SLOT_NAME, STRONG, TRAIT_NOTE, hasUlt, maxStage, powerOf, statsOf, type Elem } from '../../../../supabase/functions/_shared/hsummon/data.ts';
import { BAG_MAX, canFeed, canFuse, canTrans, charOf, gearOf, gearOpen, lvCost, specOf, wornBy, type Char } from '../../../../supabase/functions/_shared/hsummon/rules.ts';
import { faceOf } from '../battle/looks';
import { $, G, calm, call, closePop, confirmPop, cur, elDot, flash, gearCard, gearGradeName, gearStat, gotToast, gradeName, num, ownCard, pop, popOpen, showToast } from './core';
import { bigText, confetti, ringAt } from './fx';

let mode: 'chars' | 'gears' = 'chars';
let filter: Elem | '' = '';
/** 정렬 · 걸러 보기 (PRD '편의 기능'): 누를 때마다 다음 것으로 */
const SORTS = ['전투력', '레벨', '등급', '역할'] as const;
let sortBy = 0;
let gradeF = -1;
let roleF = '';
const ROLES = Object.keys(ROLE) as (keyof typeof ROLE)[];
let pickSlot = -1;
let selling: Set<number> | null = null;
const power = (ch: Char): number => powerOf(specOf(G.s, ch));

async function setTeam(t: number[]): Promise<void> { await call('team', [t]); }
function putInTeam(ch: Char): void {
  const s = G.s;
  const t = s.team.slice();
  const same = t.findIndex((u) => { const x = charOf(s, u); return !!x && x.c === ch.c; });
  if (same >= 0) t[same] = ch.u;
  else { const i = pickSlot >= 0 ? pickSlot : t.indexOf(0); if (i < 0) return showToast('팀이 꽉 찼어요. 바꿀 자리를 먼저 눌러요'); t[i] = ch.u; }
  pickSlot = -1;
  void setTeam(t);
}

function skillLine(name: string, d: string, tag: string): string { return `<div class="sk"><b>${tag}</b><span><b>${name}</b><br/><small>${d}</small></span></div>`; }
function detail(u: number): void {
  const s = G.s;
  const ch = charOf(s, u);
  if (!ch) return closePop();
  const d = CHAR[ch.c];
  const st = statsOf(specOf(s, ch));
  const cap = K.lvCap[ch.st - 1];
  const cost = lvCost(ch.lv + 1);
  const inTeam = s.team.includes(u);
  const feeds = s.chars.filter((m) => canFeed(s, ch, m));
  const trFeeds = s.chars.filter((m) => m.u !== u && m.c === ch.c && m.st === 4 && !m.lk && !s.team.includes(m.u));
  const gOpen = gearOpen(s);
  const slots = [0, 1, 2].map((i) => { const g = ch.g[i] ? gearOf(s, ch.g[i]) : undefined; return g ? gearCard(g, { cls: 'small' }).replace('<button', `<button data-slot="${i}"`) : `<button class="cc small empty" type="button" data-slot="${i}"><span class="nm">${SLOT_NAME[i]}</span></button>`; }).join('');
  const p = pop(`<div class="info"><img alt="" src="${faceOf(ch.c, ch.st)}" /><div><h2>${elDot(d.elem)} ${d.name}${ch.tr ? ' +' + ch.tr : ''}</h2>
      <p><small>${gradeName(ch.c)} · ${ROLE[d.role].name} · ${'★'.repeat(ch.st)}${'☆'.repeat(maxStage(d) - ch.st)} · Lv.${ch.lv}/${cap}</small><br/>
      <span class="st">체력 ${num(st.hp)}</span><span class="st">공격 ${num(st.atk)}</span><span class="st">방어 ${num(st.def)}</span><span class="st">속도 ${st.spd}</span><span class="st">치명 ${st.crit}%</span></p></div></div>
    <p class="note">${ELEM_NAME[d.elem]} 속성: ${TRAIT_NOTE[d.elem]} · 강함 ${STRONG[d.elem].map((e) => ELEM_NAME[e]).join('·')}</p>
    ${skillLine(d.sk.n, d.sk.d + (ch.st >= 2 ? ' (2단계: 위력 +20%)' : ''), '스킬')}${hasUlt(d, ch.st) ? skillLine(d.ult.n, d.ult.d, '필살') : skillLine(d.ult.n, '3단계에 열려요', '필살')}
    ${d.pas ? `<p class="note">고유: ${d.pas === 'revive' ? '쓰러지면 한 번 체력 30%로 일어남' : '체력이 낮을수록 공격이 오름'}</p>` : ''}
    <div class="two"><button class="btn gold" id="lv1" type="button"${ch.lv >= cap ? ' disabled' : ''}>${ch.lv >= cap ? '레벨 상한' : `레벨업 ${cur('gold', cost.gold)} ${cur('exp', cost.exp)}`}</button><button class="btn" id="lv10" type="button"${ch.lv >= cap ? ' disabled' : ''}>+10</button></div>
    ${ch.st < maxStage(d) ? `<button class="btn${canFuse(ch) && feeds.length ? ' gold' : ''}" id="fuse" type="button"${canFuse(ch) && feeds.length ? '' : ' disabled'}>${canFuse(ch) ? (feeds.length ? `합성 진급 → ${ch.st + 1}단계 ${cur('gold', (ch.st + 1) * K.fuseGold)}` : (ch.st === 3 ? '재료 없음 (같은 캐릭터 · 같은 속성 3단계 몬스터)' : '재료 없음 (같은 캐릭터 1명)')) : `Lv.${cap}이 되면 합성 진급`}</button>`
      : canTrans(ch) ? `<button class="btn${trFeeds.length ? ' gold' : ''}" id="trans" type="button"${trFeeds.length ? '' : ' disabled'}>초월 +${ch.tr + 1} ${cur('gold', K.trGold)}${trFeeds.length ? '' : ' (같은 4단계 필요)'}</button>` : ''}
    ${gOpen ? `<div class="sec">장비<small><button class="mini inline" id="autoEq" type="button">자동 장착</button></small></div><div class="cards three3">${slots}</div>` : `<p class="note">장비는 1-${K.gearOpen} 클리어 뒤 열려요</p>`}
    <div class="three"><button class="btn${inTeam ? '' : ' gold'}" id="teamBtn" type="button">${inTeam ? '팀에서 빼기' : '팀에 넣기'}</button><button class="btn" id="lock" type="button">${ch.lk ? '잠금 풀기' : '잠그기'}</button><button class="btn" data-close type="button">닫기</button></div>`, { wide: true });
  const lv = async (n: number): Promise<void> => { const r = await call('level', [u, n]); if (r) { G.d.sfx('levelup'); detail(u); flash(); bigText('LEVEL UP!', 'gold'); ringAt(document.querySelector('.pop .info img'), 170); } };
  $('#lv1', p).onclick = () => void lv(1);
  $('#lv10', p).onclick = () => void lv(10);
  const fuse = p.querySelector<HTMLElement>('#fuse');
  if (fuse) fuse.onclick = () => material(ch, feeds, 'fuse');
  const tr = p.querySelector<HTMLElement>('#trans');
  if (tr) tr.onclick = () => material(ch, trFeeds, 'trans');
  const ae = p.querySelector<HTMLElement>('#autoEq');
  if (ae) ae.onclick = async () => { const r = await call('autoEquip', [u]); if (r) { showToast(r.out.changed ? '더 좋은 장비로 바꿨어요' : '이미 가장 좋은 장비예요'); detail(u); } };
  for (const b of p.querySelectorAll<HTMLElement>('[data-slot]')) b.onclick = () => gearPick(u, Number(b.dataset.slot));
  $('#teamBtn', p).onclick = () => {
    if (inTeam) { const t = s.team.map((x) => (x === u ? 0 : x)); if (!t.some(Boolean)) return showToast('팀에 한 명은 있어야 해요'); void setTeam(t).then(() => detail(u)); }
    else { putInTeam(ch); closePop(); }
  };
  $('#lock', p).onclick = async () => { if (await call('lock', [u])) detail(u); };
}
function material(ch: Char, list: Char[], action: 'fuse' | 'trans'): void {
  // 덜 키운 것부터 보여 준다
  const sorted = list.slice().sort((a, z) => a.st - z.st || a.lv - z.lv);
  const p = pop(`<h2>재료를 골라요</h2><p><small>재료로 쓴 캐릭터는 사라져요 (잠근 캐릭터 · 팀에 있는 캐릭터는 안 나와요)</small></p><div class="cards five">${sorted.map((m) => ownCard(m)).join('')}</div><button class="btn" id="back" type="button">돌아가기</button>`, { wide: true });
  $('#back', p).onclick = () => detail(ch.u);
  for (const b of p.querySelectorAll<HTMLElement>('.cc')) b.onclick = async () => {
    const r = await call(action, [ch.u, Number(b.dataset.u)]);
    if (r) { flash('gold'); G.d.sfx('job_up'); showToast(action === 'fuse' ? CHAR[ch.c].name + ' ' + r.out.st + '단계 진급!' : '초월 +' + r.out.tr + '!', 2200); }
    detail(ch.u);
    if (r) {
      // 새 모습이 빛 속에서 나타난다. 4단계 각성은 그림과 각성 필살기 이름을 크게 한 번
      confetti(r.out.st === 4 || action === 'trans' ? 'jackpot' : 'big');
      ringAt(document.querySelector('.pop .info img'), 200);
      if (action === 'fuse' && r.out.st === 4) bigText('각성! ' + CHAR[ch.c].ult.n, 'gold', CHAR[ch.c].name);
    }
  };
}
function gearPick(u: number, slot: number): void {
  const s = G.s;
  const ch = charOf(s, u);
  if (!ch) return;
  const mine = ch.g[slot];
  const list = s.gears.filter((g) => GEAR[g.g].slot === slot).sort((a, z) => GEAR[z.g].grade - GEAR[a.g].grade || z.p - a.p);
  const p = pop(`<h2>${SLOT_NAME[slot]}</h2>${list.length ? '' : '<p><small>이 자리의 장비가 없어요. 스테이지 · 장비 던전 · 장비 뽑기에서 얻어요.</small></p>'}
    <div class="list">${list.map((g) => { const w = wornBy(s, g.u); return `<button class="row plate${g.u === mine ? ' on' : ''}" type="button" data-u="${g.u}">${gearCard(g, { cls: 'small' }).replace('<button', '<span').replace('</button>', '</span>')}<span><b>${GEAR[g.g].name}${g.p ? ' +' + g.p : ''}</b><small>${gearStat(g.g, g.p)}${w && w.u !== u ? ' · ' + CHAR[w.c].name + ' 착용 중' : ''}</small></span></button>`; }).join('')}</div>
    <div class="two">${mine ? '<button class="btn" id="off" type="button">벗기</button>' : '<span></span>'}<button class="btn" id="back" type="button">돌아가기</button></div>`, { wide: true });
  $('#back', p).onclick = () => detail(u);
  const off = p.querySelector<HTMLElement>('#off');
  if (off) off.onclick = async () => { await call('unequip', [u, slot]); detail(u); };
  for (const b of p.querySelectorAll<HTMLElement>('.row')) b.onclick = async () => { await call('equip', [u, Number(b.dataset.u)]); G.d.sfx('button'); detail(u); };
}
function gearDetail(gu: number): void {
  const s = G.s;
  const g = gearOf(s, gu);
  if (!g) return closePop();
  const d = GEAR[g.g];
  const w = wornBy(s, gu);
  const same = s.gears.filter((x) => x.u !== gu && x.g === g.g && !x.lk && !wornBy(s, x.u)).sort((a, z) => a.p - z.p)[0];
  const max = g.p >= K.maxPlus;
  const p = pop(`<div class="info">${gearCard(g).replace('<button', '<span').replace('</button>', '</span>')}<div><h2>${d.name}${g.p ? ' +' + g.p : ''}</h2><p><small>${gearGradeName(g.g)} · ${SLOT_NAME[d.slot]}${w ? ' · ' + CHAR[w.c].name + ' 착용 중' : ''}</small><br/>${gearStat(g.g, g.p)}</p></div></div>
    ${max ? '<p class="note">강화 끝 (+5)</p>' : `<p class="note">강화 +${g.p + 1}: ${gearStat(g.g, g.p + 1)}</p>
    <div class="two"><button class="btn gold" id="stone" type="button">강화석 ${cur('stone', g.p + 1)} ${cur('gold', K.stoneGold * (g.p + 1))}</button><button class="btn" id="mat" type="button"${same ? '' : ' disabled'}>같은 장비 1개로</button></div>`}
    <div class="two"><button class="btn" id="lock" type="button">${g.lk ? '잠금 풀기' : '잠그기'}</button><button class="btn" data-close type="button">닫기</button></div>`);
  const enh = async (m: number): Promise<void> => { const r = await call('enh', m ? [gu, m] : [gu]); if (r) { G.d.sfx('levelup'); flash(); } gearDetail(gu); if (r) ringAt(document.querySelector('.pop .info .cc'), 150); };
  const st = p.querySelector<HTMLElement>('#stone');
  if (st) st.onclick = () => void enh(0);
  const mt = p.querySelector<HTMLElement>('#mat');
  if (mt && same) mt.onclick = () => void enh(same.u);
  $('#lock', p).onclick = async () => { if (await call('glock', [gu])) gearDetail(gu); };
}
function presets(): void {
  const s = G.s;
  const names = (t: number[]): string => t.map((u) => { const c = charOf(s, u); return c ? `<img alt="" src="${faceOf(c.c, c.st)}" />` : '<i></i>'; }).join('');
  const p = pop(`<h2>팀 저장</h2><div class="list">${[0, 1, 2, 3, 4].map((i) => { const t = s.teams[i]; return `<div class="row plate preset"><span><b>${t ? t.n : '팀 ' + (i + 1)}</b><span class="faces">${t ? names(t.t) : '<small>비어 있음</small>'}</span></span><button class="btn" type="button" data-save="${i}">저장</button><button class="btn gold" type="button" data-load="${i}"${t && t.t.some(Boolean) ? '' : ' disabled'}>불러오기</button></div>`; }).join('')}</div><button class="btn" data-close type="button">닫기</button>`, { wide: true });
  for (const b of p.querySelectorAll<HTMLElement>('[data-save]')) b.onclick = async () => { if (await call('saveTeam', [Number(b.dataset.save), ''])) { showToast('지금 팀을 저장했어요'); presets(); } };
  for (const b of p.querySelectorAll<HTMLElement>('[data-load]')) b.onclick = async () => { if (await call('loadTeam', [Number(b.dataset.load)])) { closePop(); showToast('팀을 불러왔어요'); } };
}

/** 편성 화면의 캐릭터가 가끔 혼잣말을 한다 (PRD '보상과 화면'). 카드 안의 글자만 잠깐 뜬다 */
const SAYS: Record<string, string[]> = {
  tank: ['내 뒤에 서!', '방패는 든든해'], melee: ['오늘도 앞장설게', '검이 근질거려'], fast: ['먼저 간다!', '느리면 놓쳐'],
  ranged: ['멀리서 맞힐게', '바람이 좋아'], support: ['다치면 말해 줘', '모두 힘내요'], control: ['발을 묶어 둘게', '서두르지 마'],
};
let sayT = 0;
function mumble(v: HTMLElement): void {
  clearTimeout(sayT);
  if (calm()) return;
  sayT = window.setTimeout(() => {
    const cards = [...v.querySelectorAll<HTMLElement>('.teamrow .cc[data-c]')];
    if (!cards.length || !v.isConnected || popOpen()) return;
    const el = cards[Math.floor(Math.random() * cards.length)];
    const lines = SAYS[CHAR[el.dataset.c!].role] ?? [];
    if (!lines.length) return;
    const say = document.createElement('span');
    say.className = 'say';
    say.textContent = lines[Math.floor(Math.random() * lines.length)];
    el.append(say);
    window.setTimeout(() => say.remove(), 2600);
    mumble(v);
  }, 5000 + Math.random() * 4000);
}

export function drawTeam(v: HTMLElement): void {
  const s = G.s;
  const gOpen = gearOpen(s);
  const team = s.team.map((u, i) => {
    const ch = u ? charOf(s, u) : undefined;
    const label = i < 2 ? '앞줄' : '뒷줄';
    return ch ? ownCard(ch, { cls: 'slot' + (pickSlot === i ? ' sel' : ''), tag: label }).replace('<button', `<button data-i="${i}"`) : `<button class="cc empty slot${pickSlot === i ? ' sel' : ''}" type="button" data-i="${i}"><span class="nm">${label}<br/>비어 있음</span></button>`;
  }).join('');
  const cnt = new Map<Elem, number>();
  for (const u of s.team) { const ch = charOf(s, u); if (ch) cnt.set(CHAR[ch.c].elem, (cnt.get(CHAR[ch.c].elem) ?? 0) + 1); }
  const sets = [...cnt].filter(([, n]) => n >= 2).map(([e, n]) => `<span class="chip on">${elDot(e)} ${n}명: ${SET[e].note} ${SET[e].v[n - 2]}${SET[e].unit}</span>`).join('') || '<span class="chip off">같은 속성 2명 이상이면 배치 보너스</span>';
  const total = s.team.reduce((a, u) => { const ch = charOf(s, u); return a + (ch ? power(ch) : 0); }, 0);
  let list = '';
  if (mode === 'chars') {
    const order = (a: Char, z: Char): number => (sortBy === 1 ? z.lv - a.lv || z.st - a.st : sortBy === 2 ? CHAR[z.c].grade - CHAR[a.c].grade || z.st - a.st : sortBy === 3 ? ROLES.indexOf(CHAR[a.c].role) - ROLES.indexOf(CHAR[z.c].role) : 0) || power(z) - power(a);
    const chars = s.chars.filter((c) => (!filter || CHAR[c.c].elem === filter) && (gradeF < 0 || CHAR[c.c].grade === gradeF) && (!roleF || CHAR[c.c].role === roleF)).sort(order);
    list = `<div class="chips"><button class="chip on" type="button" id="sortBtn">정렬: ${SORTS[sortBy]}</button><button class="chip${gradeF < 0 ? '' : ' on'}" type="button" id="gradeBtn">등급: ${gradeF < 0 ? '전체' : GRADE_NAME[gradeF]}</button><button class="chip${roleF ? ' on' : ''}" type="button" id="roleBtn">역할: ${roleF ? ROLE[roleF as keyof typeof ROLE].name : '전체'}</button></div>
      <div class="chips">${['' as const, ...ELEMS].map((e) => `<button class="chip${filter === e ? ' on' : ''}" type="button" data-f="${e}">${e ? elDot(e) : '전체'}</button>`).join('')}</div>
      <div class="cards five">${chars.map((c) => ownCard(c, { cls: (s.team.includes(c.u) ? 'inteam' : '') + (selling?.has(c.u) ? ' sel' : ''), tag: canFuse(c) && s.chars.some((m) => canFeed(s, c, m)) ? '진급' : '' })).join('')}</div>`;
  } else {
    const gears = s.gears.slice().sort((a, z) => GEAR[z.g].grade - GEAR[a.g].grade || GEAR[a.g].slot - GEAR[z.g].slot || z.p - a.p);
    list = gOpen ? `<div class="cards five">${gears.map((g) => gearCard(g, { cls: wornBy(s, g.u) ? 'inteam' : '' })).join('')}</div>${gears.length ? '' : '<p class="note">장비가 없어요. 스테이지 · 장비 던전 · 장비 뽑기에서 얻어요.</p>'}` : `<p class="note">장비는 1-${K.gearOpen} 클리어 뒤 열려요</p>`;
  }
  v.innerHTML = `<div class="sec">내 팀<small>전투력 ${num(total)} · <button class="mini inline" id="presetBtn" type="button">팀 저장</button></small></div>
    <div class="cards four teamrow">${team}</div><div class="chips">${sets}</div>
    <p class="note">${pickSlot >= 0 ? '바꿀 자리나 넣을 캐릭터를 눌러요' : '자리를 누르고 다른 자리를 누르면 서로 바뀌어요 · 근접 공격은 앞줄부터 맞아요'}</p>
    <div class="three"><button class="btn${mode === 'chars' ? ' gold' : ''}" id="mChars" type="button">캐릭터 ${s.chars.length}/${BAG_MAX}</button><button class="btn${mode === 'gears' ? ' gold' : ''}" id="mGears" type="button">장비 ${s.gears.length}/${BAG_MAX}</button>
      ${mode === 'chars' ? (selling ? `<button class="btn gold" id="sellGo" type="button">${selling.size}명 내보내기</button>` : '<button class="btn" id="fuseAll" type="button">한번에 진급</button>') : '<button class="btn" id="enhAll" type="button">한번에 강화</button>'}</div>
    ${mode === 'chars' ? `<div class="two"><button class="btn" id="sellBtn" type="button">${selling ? '취소' : '내보내기 (골드 · 물약)'}</button>${gOpen ? '<button class="btn" id="eqTeam" type="button">팀 자동 장착</button>' : '<span></span>'}</div>` : ''}${list}`;
  for (const b of v.querySelectorAll<HTMLElement>('.teamrow [data-i]')) b.onclick = () => {
    const i = Number(b.dataset.i);
    if (pickSlot < 0) { pickSlot = i; G.redraw(); return; }
    if (pickSlot === i) { pickSlot = -1; const u = s.team[i]; if (u) detail(u); else G.redraw(); return; }
    const t = s.team.slice(); [t[i], t[pickSlot]] = [t[pickSlot], t[i]]; pickSlot = -1;
    if (t.some(Boolean)) void setTeam(t); else G.redraw();
  };
  for (const b of v.querySelectorAll<HTMLElement>('[data-f]')) b.onclick = () => { filter = b.dataset.f as Elem | ''; G.redraw(); };
  $('#mChars', v).onclick = () => { mode = 'chars'; G.redraw(); };
  const cyc = (id: string, f: () => void): void => { const b = v.querySelector<HTMLElement>(id); if (b) b.onclick = () => { f(); G.redraw(); }; };
  cyc('#sortBtn', () => { sortBy = (sortBy + 1) % SORTS.length; });
  cyc('#gradeBtn', () => { gradeF = gradeF >= 2 ? -1 : gradeF + 1; });
  cyc('#roleBtn', () => { roleF = roleF ? ROLES[ROLES.indexOf(roleF as keyof typeof ROLE) + 1] ?? '' : ROLES[0]; });
  mumble(v);
  $('#mGears', v).onclick = () => { mode = 'gears'; selling = null; G.redraw(); };
  $('#presetBtn', v).onclick = presets;
  const q = <T extends HTMLElement>(id: string): T | null => v.querySelector<T>(id);
  const fa = q('#fuseAll');
  if (fa) fa.onclick = async () => { if (!(await confirmPop('한번에 진급', '레벨 상한에 닿은 캐릭터를, 같은 캐릭터의 1단계 · 1레벨 여벌로 진급시켜요.', '진급'))) return; const r = await call('fuseAll'); if (r) { flash('gold'); G.d.sfx('job_up'); showToast((r.out.done as number[]).length + '명 진급!'); } };
  const ea = q('#enhAll');
  if (ea) ea.onclick = async () => { if (!(await confirmPop('한번에 강화', '남는 같은 장비(강화 안 한 것 · 안 낀 것 · 안 잠근 것)를 재료로 써서 강화해요.', '강화'))) return; const r = await call('enhAll'); if (r) { G.d.sfx('levelup'); showToast(r.out.done + '번 강화!'); } };
  const et = q('#eqTeam');
  if (et) et.onclick = async () => { const r = await call('autoEquipTeam'); if (r) showToast(r.out.changed ? '팀 장비를 바꿨어요' : '이미 가장 좋은 장비예요'); };
  const sb = q('#sellBtn');
  if (sb) sb.onclick = () => { selling = selling ? null : new Set(); G.redraw(); };
  const sg = q('#sellGo');
  if (sg) sg.onclick = async () => {
    if (!selling?.size) return showToast('내보낼 캐릭터를 눌러요');
    if (!(await confirmPop('내보내기', selling.size + '명을 내보내고 골드와 경험치 물약을 받아요. 되돌릴 수 없어요.', '내보내기'))) return;
    const r = await call('sell', [[...selling]]);
    selling = null;
    if (r) gotToast(r.out.reward as never); else G.redraw();
  };
  for (const b of v.querySelectorAll<HTMLElement>('.cards.five .cc')) b.onclick = () => {
    const u = Number(b.dataset.u);
    if (mode === 'gears') return gearDetail(u);
    const ch = charOf(s, u);
    if (!ch) return;
    if (selling) {
      if (ch.lk || s.team.includes(u)) return showToast('잠근 캐릭터 · 팀에 있는 캐릭터는 내보낼 수 없어요');
      if (selling.has(u)) selling.delete(u); else selling.add(u);
      return G.redraw();
    }
    if (pickSlot >= 0 && !s.team.includes(u)) return putInTeam(ch);
    pickSlot = -1;
    detail(u);
  };
}
