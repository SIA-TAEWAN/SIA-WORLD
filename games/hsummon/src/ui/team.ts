/** 기사단: 팀 편성 · 캐릭터 목록과 상세 (레벨 · 합성 · 초월 · 장비) · 장비 목록 */
import { CHAR, ELEMS, ELEM_NAME, GEAR, GRADE_NAME, K, ROLE, SLOT_NAME, TRAIT_NOTE, hasUlt, maxStage, pasNote, powerOf, statsOf, type Elem } from '../../../../supabase/functions/_shared/hsummon/data.ts';
import { bondNews } from '../../../../supabase/functions/_shared/hsummon/bonds.ts';
import { BAG_MAX, canFeed, canFuse, canTrans, charOf, gearOf, gearOpen, lvCost, specOf, wornBy, type Char } from '../../../../supabase/functions/_shared/hsummon/rules.ts';
import { ELEM_CSS, faceOf } from '../battle/looks';
import { $, G, ROLE_IC, SLOT_IC, calm, call, closePop, confirmPop, cur, elDot, esc, flash, gearCard, gearGradeName, gearStatHtml, gotToast, gradeName, ic, icon, num, onSeg, onSyn, ownCard, pop, popOpen, roleTag, seg, showToast, strongIcons, synChips, title } from './core';
import { bondBody, bondHi, bondNew, onBond } from './bond';
import { bigText, confetti, ringAt } from './fx';
import { sfx } from '../sfx';
import { featFresh } from '../unlock';
import { growNudge } from '../grow';

/** 기사단 화면의 작은 탭: 팀 · 캐릭터 · 장비 */
let mode: 'team' | 'chars' | 'gears' = 'team';
/** 기사단에서 지금 보는 작은 탭 (app.ts 가 '새로 열린 장비' 점을 지울 때 본다) */
export const teamMode = (): string => mode;
/** '팀 바꾸기' · '편성'으로 올 때: 캐릭터 · 장비를 보고 있었어도 팀 화면을 편다 */
export function showTeam(): void { mode = 'team'; pickSlot = -1; selling = null; }
/** 캐릭터 창의 작은 탭: 정보 · 성장 · 장비 · 인연 (ui/bond.ts) */
let dTab = 'info';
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
/** 지금 팀의 캐릭터 id 들 (빈 자리는 빼고) */
export const teamIds = (): string[] => G.s.team.map((u) => charOf(G.s, u)?.c).filter((c): c is string => !!c);

async function setTeam(t: number[]): Promise<void> { if (await call('team', [t])) G.d.sfx('equip'); }
function putInTeam(ch: Char): void {
  const s = G.s;
  const t = s.team.slice();
  const same = t.findIndex((u) => { const x = charOf(s, u); return !!x && x.c === ch.c; });
  if (same >= 0) t[same] = ch.u;
  else { const i = pickSlot >= 0 ? pickSlot : t.indexOf(0); if (i < 0) { G.d.sfx('ui_deny'); return showToast('팀이 꽉 찼어요. 바꿀 자리를 먼저 눌러요'); } t[i] = ch.u; }
  pickSlot = -1;
  void setTeam(t);
}

const lockBtn = (on: boolean): string => `<button class="lockb${on ? ' on' : ''}" id="lock" type="button" aria-pressed="${on}" aria-label="${on ? '잠금 풀기' : '잠그기'}"><img alt="" src="${icon('lock')}" /></button>`;
function skillLine(name: string, d: string, icn: string, off = false): string { return `<div class="sk${off ? ' off' : ''}">${ic(icn)}<span><b>${name}</b><small>${d}</small></span></div>`; }
function detail(u: number, tab = dTab): void {
  const s = G.s;
  const ch = charOf(s, u);
  if (!ch) return closePop();
  dTab = tab;
  const d = CHAR[ch.c];
  const st = statsOf(specOf(s, ch));
  const cap = K.lvCap[ch.st - 1];
  const cost = lvCost(ch.lv + 1);
  const inTeam = s.team.includes(u);
  const feeds = s.chars.filter((m) => canFeed(s, ch, m));
  const trFeeds = s.chars.filter((m) => m.u !== u && m.c === ch.c && m.st === 4 && !m.lk && !s.team.includes(m.u));
  const gOpen = gearOpen(s);
  const atCap = ch.lv >= cap;
  const stat = (k: string, name: string, v: string): string => `<span class="stat">${ic(k, name)}<small>${name}</small><b>${v}</b></span>`;
  let body: string;
  if (tab === 'grow') {
    const canUp = ch.st < maxStage(d);
    const fuseOk = canFuse(ch) && feeds.length > 0;
    const need = ch.st === 3 ? '같은 캐릭터나 같은 속성 3단계 몬스터' : '같은 캐릭터';
    body = `<div class="lvrow"><b>Lv.${ch.lv}</b><div class="pbar"><i style="width:${(ch.lv * 100) / cap}%"></i></div><small>${cap}</small></div>
      ${atCap ? '' : `<div class="two wide1"><button class="btn gold big" id="lv1" type="button">레벨업 ${cur('gold', cost.gold)} ${cur('exp', cost.exp)}</button><button class="btn big quiet" id="lv10" type="button">+10</button></div>`}
      ${canUp ? `<div class="promo${atCap ? '' : ' wait'}"><div class="pv"><img alt="" src="${faceOf(ch.c, ch.st)}" /><i class="arr"></i><img class="nx" alt="" src="${faceOf(ch.c, ch.st + 1)}" /><span class="stg">${'★'.repeat(ch.st + 1)}</span></div>
          <ul class="needs"><li class="${atCap ? 'ok' : ''}"><i class="chk${atCap ? ' on' : ''}"></i>Lv.${cap}</li><li class="${feeds.length ? 'ok' : ''}"><i class="chk${feeds.length ? ' on' : ''}"></i>${need} 1명 <small>(${feeds.length}명 있음)</small></li></ul>
          <button class="btn${fuseOk ? ' gold' : ''} big" id="fuse" type="button"${fuseOk ? '' : ' disabled'}>${ic('promote')}진급 ${cur('gold', (ch.st + 1) * K.fuseGold)}</button></div>`
        : canTrans(ch) ? `<div class="promo"><ul class="needs"><li class="${trFeeds.length ? 'ok' : ''}"><i class="chk${trFeeds.length ? ' on' : ''}"></i>같은 4단계 캐릭터 1명 <small>(${trFeeds.length}명 있음)</small></li>
            <li class="${s.ess >= K.trEss ? 'ok' : ''}"><i class="chk${s.ess >= K.trEss ? ' on' : ''}"></i>또는 원소 정수 ${K.trEss}개 <small>(${s.ess}개 있음 · 지옥 난이도)</small></li></ul>
          <button class="btn${trFeeds.length ? ' gold' : ''} big" id="trans" type="button"${trFeeds.length ? '' : ' disabled'}>${ic('promote')}초월 +${ch.tr + 1} ${cur('gold', K.trGold)}</button>
          ${s.ess >= K.trEss || s.xstars.some((x) => x > 0) ? `<button class="btn${s.ess >= K.trEss ? ' gold' : ''} big" id="transE" type="button"${s.ess >= K.trEss ? '' : ' disabled'}>정수로 초월 ${cur('ess', K.trEss)} ${cur('gold', K.trGold)}</button>` : ''}</div>` : atCap ? '<p class="rule soft">끝까지 키웠어요</p>' : ''}`;
  } else if (tab === 'bond') {
    body = bondBody(ch.c);
  } else if (tab === 'gear') {
    const slots = [0, 1, 2].map((i) => { const g = ch.g[i] ? gearOf(s, ch.g[i]) : undefined; return g ? gearCard(g).replace('<button', `<button data-slot="${i}"`) : `<button class="cc empty gslot" type="button" data-slot="${i}" aria-label="${SLOT_NAME[i]} 비어 있음"><span class="pic"><img alt="" src="${icon(SLOT_IC[i])}" /></span><span class="nm">${SLOT_NAME[i]}</span></button>`; }).join('');
    body = gOpen ? `<div class="cards three3">${slots}</div><button class="btn big" id="autoEq" type="button">${ic('reco')}자동 장착</button>` : `<p class="locknote"><img class="lockic" alt="잠김" src="${icon('lock')}" />1-${K.gearOpen} 클리어 뒤 열려요</p>`;
  } else {
    body = `<div class="stats">${stat('power', '전투력', num(power(ch)))}${stat('stat_vit', '체력', num(st.hp))}${stat('stat_str', '공격', num(st.atk))}${stat('def', '방어', num(st.def))}${stat('spd', '속도', String(st.spd))}${stat('crit', '치명', st.crit + '%')}</div>
      <div class="trait">${strongIcons(d.elem)}<small>${TRAIT_NOTE[d.elem]}</small></div>
      ${skillLine(d.sk.n, d.sk.d + (ch.st >= 2 ? ' (2단계: 위력 +20%)' : ''), 'skill')}${hasUlt(d, ch.st) ? skillLine(d.ult.n, d.ult.d, 'ult') : skillLine(d.ult.n, '3단계에 열려요', 'lock', true)}
      ${skillLine('고유 능력', pasNote(d.pas), 'new').replace('class="sk"', 'class="sk pasv"')}
      <div class="stickbar"><button class="btn${inTeam ? '' : ' gold'} big" id="teamBtn" type="button">${inTeam ? '팀에서 빼기' : '팀에 넣기'}</button></div>`;
  }
  // 인연 탭에서는 그림 옆에 인사 말풍선 (그림이 왼쪽으로 조금 비킨다)
  const hi = tab === 'bond' ? bondHi(ch.c) : '';
  const p = pop(`<div class="dhero g${d.grade}${hi ? ' says' : ''}" style="--el:${ELEM_CSS[d.elem]}">${lockBtn(!!ch.lk)}<img class="dimg" alt="" src="${faceOf(ch.c, ch.st)}" />${hi ? `<q class="bsay">${esc(hi)}</q>` : ''}
      <div class="dname"><h2>${elDot(d.elem)}${d.name}${ch.tr ? '<em>+' + ch.tr + '</em>' : ''}</h2>
      <span class="dsub"><span class="stg">${'★'.repeat(ch.st)}<i>${'★'.repeat(maxStage(d) - ch.st)}</i></span><b>Lv.${ch.lv}</b>${roleTag(d.role)}<small>${gradeName(ch.c)}</small></span></div></div>
    ${seg('dt', [['info', '정보'], ['grow', '성장', atCap && feeds.length && canFuse(ch) ? 'promote' : ''], ['gear', '장비'], ['bond', '인연']], tab).replace('data-dt="bond">', 'data-dt="bond">' + (bondNew(ch.c) ? '<i class="dot"></i>' : '')).replace('data-dt="grow">', 'data-dt="grow">' + (tab !== 'grow' && growNudge(s).has(u) ? '<i class="dot"></i>' : ''))}<div class="dbody">${body}</div>`, { wide: true });
  // 누구의 창인지 적어 둔다 (튜토리얼이 이 캐릭터의 레벨을 올릴 수 있는지 본다)
  p.dataset.u = String(u);
  onSeg(p, 'dt', (id) => detail(u, id));
  const lv = async (n: number): Promise<void> => {
    // 무엇이 모자란지 가려서 알린다 (서버의 답은 골드와 물약을 가리지 않고 '골드가 부족해요' 다)
    const c = lvCost(ch.lv + 1);
    if (G.s.gold >= c.gold && G.s.exp < c.exp) { G.d.sfx('ui_deny'); return showToast('경험치 물약이 부족해요'); }
    const r = await call('level', [u, n]); if (r) { G.d.sfx('levelup'); detail(u); flash(); bigText('LEVEL UP!', 'gold', '', icon('em_lvup')); ringAt(document.querySelector('.pop .dhero .dimg'), 170); } };
  const on = (id: string, f: () => void): void => { const b = p.querySelector<HTMLElement>(id); if (b) b.onclick = f; };
  on('#lv1', () => void lv(1));
  on('#lv10', () => void lv(10));
  on('#fuse', () => material(ch, feeds, 'fuse'));
  on('#trans', () => material(ch, trFeeds, 'trans'));
  on('#transE', async () => {
    const r = await call('trans', [u, 0]);
    if (r) { flash('gold'); G.d.sfx('awaken'); showToast('초월 +' + r.out.tr + '!', 2200); detail(u); confetti('jackpot'); }
  });
  on('#autoEq', async () => { const r = await call('autoEquip', [u]); if (r) { if (r.out.changed) G.d.sfx('equip'); showToast(r.out.changed ? '더 좋은 장비로 바꿨어요' : '이미 가장 좋은 장비예요'); detail(u); } });
  for (const b of p.querySelectorAll<HTMLElement>('[data-slot]')) b.onclick = () => gearPick(u, Number(b.dataset.slot));
  if (tab === 'bond') onBond(p, ch.c, ch.st, () => detail(u, 'bond'));
  on('#teamBtn', () => {
    if (inTeam) { const t = s.team.map((x) => (x === u ? 0 : x)); if (!t.some(Boolean)) { G.d.sfx('ui_deny'); return showToast('팀에 한 명은 있어야 해요'); } void setTeam(t).then(() => detail(u)); }
    else { putInTeam(ch); closePop(); }
  });
  $('#lock', p).onclick = async () => { if (await call('lock', [u])) { G.d.sfx('ui_toggle', charOf(G.s, u)?.lk ? 1 : 0.84); showToast(charOf(G.s, u)?.lk ? '잠갔어요 · 재료나 내보내기에 안 쓰여요' : '잠금을 풀었어요'); detail(u); } };
}
/** 밖에서 캐릭터 창을 바로 연다 (결과 창의 '레벨 올리러 가기'): 기사단의 팀 탭으로 맞춰 두고 그 캐릭터의 창을 띄운다. 화면은 부른 쪽이 다시 그린다 */
export function openChar(u: number, tab = 'info'): void { mode = 'team'; pickSlot = -1; selling = null; detail(u, tab); }
function material(ch: Char, list: Char[], action: 'fuse' | 'trans'): void {
  // 덜 키운 것부터 보여 준다
  const sorted = list.slice().sort((a, z) => a.st - z.st || a.lv - z.lv);
  const p = pop(`${title('재료를 골라요', 'promote')}<p><small>고른 캐릭터는 사라져요</small></p><div class="cards four">${sorted.map((m) => ownCard(m)).join('')}</div><button class="btn quiet" id="back" type="button">돌아가기</button>`, { wide: true, tint: 'green' });
  $('#back', p).onclick = () => detail(ch.u);
  for (const b of p.querySelectorAll<HTMLElement>('.cc')) b.onclick = async () => {
    const r = await call(action, [ch.u, Number(b.dataset.u)]);
    if (r) { flash('gold'); G.d.sfx(action === 'trans' || r.out.st === 4 ? 'awaken' : 'promote'); showToast(action === 'fuse' ? CHAR[ch.c].name + ' ' + r.out.st + '단계 진급!' : '초월 +' + r.out.tr + '!', 2200); }
    detail(ch.u);
    if (r) {
      // 새 모습이 빛 속에서 나타난다. 4단계 각성은 그림과 각성 필살기 이름을 크게 한 번
      confetti(r.out.st === 4 || action === 'trans' ? 'jackpot' : 'big');
      ringAt(document.querySelector('.pop .dhero .dimg'), 200);
      if (action === 'fuse' && r.out.st === 4) bigText('각성! ' + CHAR[ch.c].ult.n, 'gold', CHAR[ch.c].name);
    }
  };
}
const asSpan = (h: string): string => h.replace('<button', '<span').replace('</button>', '</span>');
function gearPick(u: number, slot: number): void {
  const s = G.s;
  const ch = charOf(s, u);
  if (!ch) return;
  const mine = ch.g[slot];
  const list = s.gears.filter((g) => GEAR[g.g].slot === slot).sort((a, z) => GEAR[z.g].grade - GEAR[a.g].grade || z.p - a.p);
  const p = pop(`${title(SLOT_NAME[slot], SLOT_IC[slot])}${list.length ? '' : `<p class="emptyst">${ic(SLOT_IC[slot])}<small>스테이지 · 장비 던전 · 장비 뽑기에서 얻어요</small></p>`}
    <div class="list">${list.map((g) => { const w = wornBy(s, g.u); return `<button class="row plate${g.u === mine ? ' on' : ''}" type="button" data-u="${g.u}">${asSpan(gearCard(g, { cls: 'small' }))}<span><b>${GEAR[g.g].name}${g.p ? ' +' + g.p : ''}</b>${gearStatHtml(g.g, g.p)}</span>${w && w.u !== u ? `<img class="worn" alt="${CHAR[w.c].name} 착용 중" src="${faceOf(w.c, w.st)}" />` : g.u === mine ? '<i class="chk on"></i>' : ''}</button>`; }).join('')}</div>
    <div class="two">${mine ? '<button class="btn quiet" id="off" type="button">벗기</button>' : '<span></span>'}<button class="btn quiet" id="back" type="button">돌아가기</button></div>`, { wide: true });
  $('#back', p).onclick = () => detail(u);
  const off = p.querySelector<HTMLElement>('#off');
  if (off) off.onclick = async () => { if (await call('unequip', [u, slot])) sfx('equip', 0.8); detail(u); };
  for (const b of p.querySelectorAll<HTMLElement>('.row')) b.onclick = async () => { if (await call('equip', [u, Number(b.dataset.u)])) G.d.sfx('equip'); detail(u); };
}
function gearDetail(gu: number): void {
  const s = G.s;
  const g = gearOf(s, gu);
  if (!g) return closePop();
  const d = GEAR[g.g];
  const w = wornBy(s, gu);
  const same = s.gears.filter((x) => x.u !== gu && x.g === g.g && !x.lk && !wornBy(s, x.u)).sort((a, z) => a.p - z.p)[0];
  const max = g.p >= K.maxPlus;
  const p = pop(`<div class="dhero gear g${d.grade}" style="--el:${['#b9c4e6', '#7fd4ff', '#ffd166'][d.grade]}">${lockBtn(!!g.lk)}<img class="dimg" alt="" src="${icon(d.art)}" />
      <div class="dname"><h2>${d.name}${g.p ? '<em>+' + g.p + '</em>' : ''}</h2><span class="dsub"><small>${gearGradeName(g.g)} · ${SLOT_NAME[d.slot]}</small>${w ? `<img class="worn" alt="${CHAR[w.c].name} 착용 중" src="${faceOf(w.c, w.st)}" />` : ''}</span></div></div>
    <div class="gstat">${gearStatHtml(g.g, g.p)}</div>
    ${max ? `<p class="rule soft">강화 끝 (+${K.maxPlus})</p>` : `<div class="sec">${ic('stone')}강화 +${g.p + 1}</div><div class="gstat next">${gearStatHtml(g.g, g.p + 1)}</div>
    <div class="two wide1"><button class="btn gold big" id="stone" type="button">강화 ${cur('stone', g.p + 1)} ${cur('gold', K.stoneGold * (g.p + 1))}</button><button class="btn big quiet matb" id="mat" type="button"${same ? '' : ' disabled'} aria-label="같은 장비 1개로 강화"><img alt="" src="${icon(d.art)}" />×1</button></div>`}`);
  const enh = async (m: number): Promise<void> => { const r = await call('enh', m ? [gu, m] : [gu]); if (r) { G.d.sfx('enhance'); flash(); } gearDetail(gu); if (r) ringAt(document.querySelector('.pop .dhero .dimg'), 150); };
  const st = p.querySelector<HTMLElement>('#stone');
  if (st) st.onclick = () => void enh(0);
  const mt = p.querySelector<HTMLElement>('#mat');
  if (mt && same) mt.onclick = () => void enh(same.u);
  $('#lock', p).onclick = async () => { if (await call('glock', [gu])) { G.d.sfx('ui_toggle', g.lk ? 0.84 : 1); gearDetail(gu); } };
}
function presets(): void {
  const s = G.s;
  const names = (t: number[]): string => t.map((u) => { const c = charOf(s, u); return c ? `<img alt="" src="${faceOf(c.c, c.st)}" />` : '<i></i>'; }).join('');
  const p = pop(`${title('팀 저장', 'party')}<div class="list">${[0, 1, 2, 3, 4].map((i) => { const t = s.teams[i]; const has = !!t && t.t.some(Boolean); return `<div class="row plate preset"><b class="pnum">${i + 1}</b><span class="faces">${has ? names(t.t) : '<small>비어 있음</small>'}</span><button class="btn quiet" type="button" data-save="${i}">저장</button><button class="btn" type="button" data-load="${i}"${has ? '' : ' disabled'}>쓰기</button></div>`; }).join('')}</div>`, { wide: true });
  for (const b of p.querySelectorAll<HTMLElement>('[data-save]')) b.onclick = async () => { if (await call('saveTeam', [Number(b.dataset.save), ''])) { showToast('지금 팀을 저장했어요'); presets(); } };
  for (const b of p.querySelectorAll<HTMLElement>('[data-load]')) b.onclick = async () => { if (await call('loadTeam', [Number(b.dataset.load)])) { closePop(); showToast('팀을 불러왔어요'); } };
}
/** 한꺼번에 하는 일은 이 창 하나에 모은다 (한번에 진급 · 내보내기 · 한번에 강화 · 팀 자동 장착) */
function bulkMenu(): void {
  const row = (id: string, icn: string, name: string, note: string): string => `<button class="row plate menu" type="button" id="${id}">${ic(icn)}<span><b>${name}</b><small>${note}</small></span></button>`;
  const p = pop(`${title('한꺼번에', 'more')}<div class="list">${mode === 'gears'
    ? row('enhAll', 'stone', '한 번에 강화', '남는 같은 장비를 재료로') + row('eqTeam', 'reco', '팀 자동 장착', '팀 모두에게 가장 좋은 장비')
    : row('fuseAll', 'promote', '한 번에 진급', '1단계 · 1레벨 여벌을 재료로') + row('sellBtn', 'release', '내보내기', '골드 · 경험치 물약을 받아요')}</div>`);
  const on = (id: string, f: () => void): void => { const b = p.querySelector<HTMLElement>(id); if (b) b.onclick = f; };
  on('#fuseAll', async () => { if (!(await confirmPop('한 번에 진급', '<p>레벨 상한에 닿은 캐릭터를, 같은 캐릭터의 1단계 · 1레벨 여벌로 진급시켜요.</p>', '진급'))) return; const r = await call('fuseAll'); if (r) { flash('gold'); G.d.sfx('promote'); showToast((r.out.done as number[]).length + '명 진급!'); } });
  on('#enhAll', async () => { if (!(await confirmPop('한 번에 강화', '<p>남는 같은 장비(강화 안 한 것 · 안 낀 것 · 안 잠근 것)를 재료로 써서 강화해요.</p>', '강화'))) return; const r = await call('enhAll'); if (r) { G.d.sfx('enhance'); showToast(r.out.done + '번 강화!'); } });
  on('#eqTeam', async () => { closePop(); const r = await call('autoEquipTeam'); if (r?.out.changed) G.d.sfx('equip'); if (r) showToast(r.out.changed ? '팀 장비를 바꿨어요' : '이미 가장 좋은 장비예요'); });
  on('#sellBtn', () => { selling = new Set(); closePop(); G.redraw(); });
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
  // 인연: 새 이야기를 읽을 수 있는 캐릭터 (종류마다 가장 레벨이 높은 한 명) 의 카드와 '캐릭터' 탭에 빨간 점
  const news = new Set(bondNews(s));
  const tabs = seg('tm', [['team', '팀', 'party'], ['chars', `캐릭터 ${s.chars.length}`, 'guild'], ['gears', `장비 ${s.gears.length}`, 'armor']], mode).replace('data-tm="chars">', 'data-tm="chars">' + (news.size ? '<i class="dot"></i>' : '')).replace('data-tm="gears">', 'data-tm="gears">' + (featFresh('gear') ? '<i class="dot"></i>' : ''));
  // 처음 온 사람: 지금 레벨을 올리면 좋은 팀 캐릭터에 'UP' 딱지 (src/grow.ts)
  const grow = growNudge(s);
  let html: string;
  if (mode === 'team') {
    const team = s.team.map((u, i) => {
      const ch = u ? charOf(s, u) : undefined;
      return ch ? ownCard(ch, { cls: 'slot' + (pickSlot === i ? ' sel' : ''), dot: news.has(ch.u), lvu: grow.has(ch.u) }).replace('<button', `<button data-i="${i}"`) : `<button class="cc empty slot${pickSlot === i ? ' sel' : ''}" type="button" data-i="${i}" aria-label="빈 자리"><span class="pic"><b class="plusic">+</b></span><span class="nm">비어 있음</span></button>`;
    }).join('');
    // 팀 조합 효과: 켜진 것과 한 명만 더 넣으면 켜지는 것 (누르면 설명)
    const sets = synChips(teamIds());
    const total = s.team.reduce((a, u) => { const ch = charOf(s, u); return a + (ch ? power(ch) : 0); }, 0);
    const bench = pickSlot >= 0 ? s.chars.filter((c) => !s.team.includes(c.u)).sort((a, z) => power(z) - power(a)) : [];
    html = `<div class="teamhead"><span class="pw">${ic('power', '전투력')}<b>${num(total)}</b></span><button class="btn tool" id="presetBtn" type="button" aria-label="팀 저장">${ic('party')}<span>저장</span></button></div>
      <div class="rowlab"><span>앞줄</span><span>뒷줄</span></div>
      <div class="cards four teamrow">${team}</div>${sets}
      ${pickSlot >= 0 ? `<div class="sec">${ic('guild')}바꿀 자리나 넣을 캐릭터를 눌러요</div><div class="cards four clist">${bench.map((c) => ownCard(c)).join('')}</div>`
        : `<p class="hint">${grow.size ? '<b class="lvu in">UP</b> 표시된 캐릭터는 레벨을 올릴 수 있어요 · 두 번 누르면 정보' : '자리를 누르면 바꿀 수 있어요 · 조합을 맞추면 효과가 켜져요'}</p>`}`;
  } else if (mode === 'chars') {
    const order = (a: Char, z: Char): number => (sortBy === 1 ? z.lv - a.lv || z.st - a.st : sortBy === 2 ? CHAR[z.c].grade - CHAR[a.c].grade || z.st - a.st : sortBy === 3 ? ROLES.indexOf(CHAR[a.c].role) - ROLES.indexOf(CHAR[z.c].role) : 0) || power(z) - power(a);
    const chars = s.chars.filter((c) => (!filter || CHAR[c.c].elem === filter) && (gradeF < 0 || CHAR[c.c].grade === gradeF) && (!roleF || CHAR[c.c].role === roleF)).sort(order);
    html = `<div class="filters"><div class="elgrid">${['' as const, ...ELEMS].map((e) => `<button class="chip${filter === e ? ' on' : ''}" type="button" data-f="${e}" aria-label="${e ? ELEM_NAME[e] + ' 속성' : '모든 속성'}">${e ? elDot(e) : '전체'}</button>`).join('')}</div>
        <div class="chips"><button class="chip" type="button" id="sortBtn" aria-label="정렬"><i class="sorti"></i>${SORTS[sortBy]}</button><button class="chip${gradeF < 0 ? '' : ' on g' + gradeF}" type="button" id="gradeBtn" aria-label="등급">${gradeF < 0 ? '모든 등급' : GRADE_NAME[gradeF]}</button><button class="chip${roleF ? ' on' : ''}" type="button" id="roleBtn" aria-label="역할">${roleF ? ic(ROLE_IC[roleF as keyof typeof ROLE]) + ROLE[roleF as keyof typeof ROLE].name : '모든 역할'}</button>
        <small class="cnt">${s.chars.length}/${BAG_MAX}</small><button class="chip menub" type="button" id="bulkBtn" aria-label="한꺼번에 하기"><i></i><i></i><i></i></button></div></div>
      ${selling ? `<div class="sellbar"><span>${ic('release')}캐릭터를 눌러요</span><button class="btn quiet" id="sellCancel" type="button">취소</button><button class="btn gold" id="sellGo" type="button">${selling.size}명 내보내기</button></div>` : ''}
      <div class="cards four clist">${chars.map((c) => ownCard(c, { cls: (s.team.includes(c.u) ? 'inteam' : '') + (selling?.has(c.u) ? ' sel' : ''), up: canFuse(c) && s.chars.some((m) => canFeed(s, c, m)), dot: news.has(c.u), lvu: grow.has(c.u) })).join('')}</div>${chars.length ? '' : `<p class="emptyst">${ic('guild')}<small>맞는 캐릭터가 없어요</small></p>`}`;
  } else {
    const gears = s.gears.slice().sort((a, z) => GEAR[z.g].grade - GEAR[a.g].grade || GEAR[a.g].slot - GEAR[z.g].slot || z.p - a.p);
    html = gOpen ? `${gears.length ? `<div class="filters"><div class="chips"><small class="cnt">${gears.length}/${BAG_MAX}</small><button class="chip menub" type="button" id="bulkBtn" aria-label="한꺼번에 하기"><i></i><i></i><i></i></button></div></div>` : ''}<div class="cards four clist">${gears.map((g) => gearCard(g, { cls: wornBy(s, g.u) ? 'inteam' : '' })).join('')}</div>${gears.length ? '' : `<p class="emptyst">${ic('armor')}<small>스테이지 · 장비 던전 · 장비 뽑기에서 얻어요</small></p>`}` : `<p class="locknote"><img class="lockic" alt="잠김" src="${icon('lock')}" />1-${K.gearOpen} 클리어 뒤 열려요</p>`;
  }
  v.innerHTML = tabs + html;
  onSeg(v, 'tm', (id) => { mode = id as typeof mode; pickSlot = -1; selling = null; v.scrollTop = 0; G.redraw(); });
  onSyn(v, teamIds);
  for (const b of v.querySelectorAll<HTMLElement>('.teamrow [data-i]')) b.onclick = () => {
    const i = Number(b.dataset.i);
    if (pickSlot < 0) { pickSlot = i; G.redraw(); return; }
    if (pickSlot === i) { pickSlot = -1; const u = s.team[i]; if (u) detail(u, 'info'); else G.redraw(); return; }
    const t = s.team.slice(); [t[i], t[pickSlot]] = [t[pickSlot], t[i]]; pickSlot = -1;
    if (t.some(Boolean)) void setTeam(t); else G.redraw();
  };
  for (const b of v.querySelectorAll<HTMLElement>('[data-f]')) b.onclick = () => { filter = b.dataset.f as Elem | ''; G.redraw(); };
  const q = <T extends HTMLElement>(id: string): T | null => v.querySelector<T>(id);
  const cyc = (id: string, f: () => void): void => { const b = q(id); if (b) b.onclick = () => { f(); G.redraw(); }; };
  cyc('#sortBtn', () => { sortBy = (sortBy + 1) % SORTS.length; });
  cyc('#gradeBtn', () => { gradeF = gradeF >= 2 ? -1 : gradeF + 1; });
  cyc('#roleBtn', () => { roleF = roleF ? ROLES[ROLES.indexOf(roleF as keyof typeof ROLE) + 1] ?? '' : ROLES[0]; });
  cyc('#sellCancel', () => { selling = null; });
  if (mode === 'team') mumble(v);
  const pb = q('#presetBtn');
  if (pb) pb.onclick = presets;
  const bb = q('#bulkBtn');
  if (bb) bb.onclick = bulkMenu;
  const sg = q('#sellGo');
  if (sg) sg.onclick = async () => {
    if (!selling?.size) { G.d.sfx('ui_deny'); return showToast('내보낼 캐릭터를 눌러요'); }
    if (!(await confirmPop('내보내기', `<p class="bignum">${ic('release')}<b>${selling.size}</b><small>명</small></p><p>골드와 경험치 물약을 받아요.<br/><b>되돌릴 수 없어요.</b></p>`, '내보내기'))) return;
    const r = await call('sell', [[...selling]]);
    selling = null;
    if (r) { G.d.sfx('sell'); gotToast(r.out.reward as never); } else G.redraw();
  };
  for (const b of v.querySelectorAll<HTMLElement>('.clist .cc')) b.onclick = () => {
    const u = Number(b.dataset.u);
    if (mode === 'gears') return gearDetail(u);
    const ch = charOf(s, u);
    if (!ch) return;
    if (selling) {
      if (ch.lk || s.team.includes(u)) { G.d.sfx('ui_deny'); return showToast('잠금 · 팀 캐릭터는 못 내보내요'); }
      if (selling.has(u)) selling.delete(u); else selling.add(u);
      return G.redraw();
    }
    if (pickSlot >= 0 && !s.team.includes(u)) return putInTeam(ch);
    pickSlot = -1;
    detail(u, 'info');
  };
}
