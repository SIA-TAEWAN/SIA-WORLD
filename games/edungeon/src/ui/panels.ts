/** 거점의 창들: 가방 · 대장간 · 상점 · 보관함 · 스킬 · 의뢰 · 층 선택 · 설정 */
import { abyssLevel, monsterLevel, TIER3, tier3, tierOf, BOSS_LOOT, BOUNTIES, DEEDS, DIFFS, GEM_MAX, GRADES, K, KNIGHTS, OPTS, REGIONS, SLOTS, WEAR, type Elem, type SlotId } from '../../../../supabase/functions/_shared/edungeon/data.ts';
import { KINDS, SETS, SET_C, UNIQUE, armOf, baseName, setKind, uniqId, setsAt } from '../../../../supabase/functions/_shared/edungeon/gear.ts';
import { PET, PETS } from '../../../../supabase/functions/_shared/edungeon/pets.ts';
import { SKILL_NODE, STATS, TREE } from '../../../../supabase/functions/_shared/edungeon/tree.ts';
import { JOURNEY, MIX_N, MYTH, MYTHIC, TIDES, WORDS, journeyReward, seasonEnd, tideOf } from '../../../../supabase/functions/_shared/edungeon/season.ts';
import { GAMBLE_FIND, abyssOpen, optSpan, canWord, forgeGold, journeyNow, mixOf, wordCost, canImprint, canWear, lackOf, meets, needOf, gambleGold, gradePct, deedNow, deedReward, imprintCost, rerollCost, uniqOf, bountyReward, buyGold, floorsOpen, gemOutGold, itemName, meltDust, nextNode, nodeRank, nodeWhy, pieceOf, nextDayAt, regionOpen, resetGold, sellGold, skillNow, skillPoints, statPoints, statsOf, type Item, type Reward } from '../../../../supabase/functions/_shared/edungeon/rules.ts';
import { sfx } from '../sfx';
import { gearArt } from './gearart';
import { KEYMAP, keepKeys, keyOf, keysNow } from '../keys';
import { editKeys, moveNames } from './keymap';
import { saveSet, set } from '../settings';
import { $, buzz, G, act, ask, banner, draw, face, gain, gemLines, gemPic, gemPlaceName, gemText, gemTitle, icon, itemCell, itemColor, itemInfo, josa, knightName, mastLines, mastName, mmss, num, on, optText, pct, pic, pop, setLines, sheet, skillImg, slotName, slotPic, toast, unpop, shut, versus, cost, find, wearSfx } from './core';
import { forge } from './forge';
import { together } from './together';

const purse = (): string => `<span class="chip">${icon('coin')}${num(G.st.gold)}</span><span class="chip">${draw('dust')}${num(G.st.dust)}</span>`;
const sortBag = (l: Item[]): Item[] => [...l].sort((a, b) => b.g - a.g || b.k - a.k || b.l - a.l || a.s.localeCompare(b.s));

// ── 가방 · 장비 ──
let bagTab: 'bag' | 'stat' | 'set' | 'pet' = 'bag';
/** 펫 창에서 희귀한 색을 보고 있는 펫 */
const petC: Record<number, number> = {};
export const stars = (n: number): string => `<span class="stars">${Array.from({ length: PET.stars }, (_, i) => `<i class="${i < n ? 'on' : ''}">★</i>`).join('')}</span>`;
export const petOpt = (i: number, n: number): string => { const [o, v] = PETS[i].o; return `${OPTS[o].n} +${v * n}%`; };
function petCards(): string {
  const st = G.st, P = st.pets;
  return `<div class="pets">${PETS.map((x, i) => { const s = P.s[i], on = st.pet === i, c = P.c[i] ? (petC[i] ?? (on ? st.petc : 0)) : 0, wear = on && st.petc === c;
    return `<div class="card pt${on ? ' on' : ''}${s ? '' : ' no'}"><span class="pimg">${pic(`pet-${i}${c ? 'r' : ''}`)}${P.c[i] ? `<button type="button" class="hue" data-hue="${i}" aria-label="${x.n} 색 바꾸기"></button>` : ''}</span><b>${x.n}</b>${s ? `${stars(s)}<span class="t good">${petOpt(i, s)}</span>` : `<span class="t dim">${REGIONS[i].boss}의 알</span>`}
      <div class="bar bits"><i style="transform:scaleX(${Math.min(1, P.n[i] / PET.need)})"></i><span>조각 ${P.n[i]}/${PET.need}</span></div>${s ? `<button class="btn sm ${wear ? '' : 'gold'}" type="button" data-pet="${wear ? -1 : i}" data-c="${c}">${wear ? '쉬게 하기' : '데려가기'}</button>` : ''}</div>`; }).join('')}</div>`;
}
/** 알이 깨지고 펫이 나온다 */
export function hatched(r: NonNullable<Reward['pet']>, done: () => void): void {
  const x = PETS[r.i], p = pop(`<div class="hatch"><div class="egg">${pic('egg-' + r.i)}</div><div class="born">${pic(`pet-${r.i}${r.rare ? 'r' : ''}`)}</div></div><h3>${r.isNew ? `${x.n}!` : r.dust ? `${x.n}의 알` : `${x.n} 별 ${r.star}개!`}</h3><p class="c" style="margin:0">${stars(r.star)}</p><p class="c good">${r.dust ? `강화 조각 +${r.dust}` : petOpt(r.i, r.star)}</p>${r.rare ? '<p class="c goldc">희귀한 색을 얻었어요</p>' : ''}<div class="row"><button class="btn gold" type="button" data-ok>좋아!</button></div>`);
  on(p, '[data-ok]', () => { unpop(); done(); }); window.setTimeout(() => sfx('ed_hatch'), 900);
}
/** 정해진 칸 수만큼 (남는 칸은 빈칸으로) */
const cells = (l: Item[], n: number, at: string, up = false): string => l.map((x) => itemCell(x, { id: `${at}="${x.id}"`, up })).join('') + '<i class="it void"></i>'.repeat(Math.max(0, n - l.length));
export function bag(tab?: 'bag' | 'stat' | 'set' | 'pet'): void {
  if (tab) bagTab = tab; const st = G.st, s = statsOf(st), wear = (keys: string[]) => keys.map((k) => { const w = WEAR.find((x) => x.key === k)!; return itemCell(st.eq[w.key], { id: `data-e="${w.key}"`, slot: w.slot, socks: true }); }).join('');
  const line = (n: string, v: string) => `<span>${n}<b>${v}</b></span>`;
  const gems = Object.entries(st.gems).sort(), sp = statPoints(st), mine = st.stat[st.knight], want = STATS.map((_, i) => Math.max(0, ...Object.values(st.eq).map((x) => needOf(x)[i])));
  const own = new Set([...st.bag, ...st.stash, ...Object.values(st.eq)].filter(pieceOf).map((x) => `${x.k}.${x.s}`)), wornSet = new Set(Object.values(st.eq).filter(pieceOf).map((x) => `${x.k}.${x.s}`));
  const p = sheet('bag', '가방', `
    <div class="dollwrap"><div class="dcol">${wear(['helm', 'armor', 'gloves', 'belt', 'boots'])}</div><div class="dmid" id="doll"><div class="dname"><b>Lv ${st.lv}</b> ${knightName(st.knight)}<small>${KNIGHTS[st.knight].role}</small></div><span class="dface">${face()}</span><div class="dpw"><small>전투력</small><span class="pw">${num(s.power)}</span></div></div><div class="dcol">${wear(['weapon', 'off', 'neck', 'ring1', 'ring2'])}</div></div>
    <div class="rest"><button class="mast" type="button" data-mast><span>${mastName()}</span><i>${[0, 1, 2, 3, 4].map((i) => `<u class="${i < s.mast ? 'on' : ''}"></u>`).join('')}</i><b class="${s.mast === 5 ? 'good' : ''}">${s.mast}/5</b></button>
    <div class="tabs"><button type="button" data-t="bag" class="${bagTab === 'bag' ? 'on' : ''}">장비 ${st.bag.length}/${K.bag}</button><button type="button" data-t="stat" class="${bagTab === 'stat' ? 'on' : ''}">능력치${sp ? '<i class="dot in"></i>' : ''}</button><button type="button" data-t="set" class="${bagTab === 'set' ? 'on' : ''}">세트</button><button type="button" data-t="pet" class="${bagTab === 'pet' ? 'on' : ''}">펫</button></div>
    ${bagTab === 'bag' ? `<div class="grid">${cells(sortBag(st.bag), K.bag, 'data-i', true)}</div>`
      : bagTab === 'pet' ? petCards() : bagTab === 'set' ? SETS.map((x, k) => { const n = s.sets[k], P = Object.entries(x.piece) as [Item['s'], [string, number]][]; return `<div class="card${n >= x.fx[0].n ? ' lit' : ''}"><div class="row" style="align-items:baseline;margin:0 0 8px"><span class="setn grow${n ? '' : ' off'}">${x.n} <span class="${n ? 'goldc' : 'dim'}">${n}/${P.length}</span></span><span class="dim t">${x.lv > 1 ? `몬스터 Lv ${x.lv}부터` : '어디서나'}</span></div><div class="pcs">${P.map(([slot, [name]]) => `<div class="${wornSet.has(`${k}.${slot}`) ? 'worn' : own.has(`${k}.${slot}`) ? 'own' : ''}"><span>${gearArt(kindPic(k, slot), k)}</span>${name}</div>`).join('')}</div>${setLines(k, n)}</div>`; }).join('')
      : `<div class="card"><p class="c" style="margin:0 0 8px">남은 포인트 <span class="pw">${sp}</span></p>${STATS.map((x, i) => `<div class="srow"><span class="sic">${draw('st' + i)}</span><b>${x.n} <span class="goldc">${mine[i]}</span>${want[i] ? `<small class="${want[i] > mine[i] ? 'bad' : 'dim'}">필요 ${want[i]}</small>` : ''}</b><span class="t grow">${x.v.map(([o, v]) => `${OPTS[o].n} <span class="good">+${pct(v * mine[i])}</span>`).join('<br/>')}</span><button class="btn gold sm" type="button" data-p="${i}" ${sp ? '' : 'disabled'} aria-label="${x.n} 올리기">＋</button><button class="btn sm" type="button" data-p10="${i}" ${sp >= 10 ? '' : 'disabled'} aria-label="${x.n} 10 올리기">＋10</button></div>`).join('')}</div>
        <div class="card stat">${line('공격력', num(s.atk))}${line('체력', num(s.hp))}${line('치명타 확률', s.crit + '%')}${line('치명타 피해', '+' + s.cdmg + '%')}${line('이동 속도', s.speed.toFixed(1))}${line('공격 속도', '×' + s.aspd.toFixed(2))}${line('스킬 피해', '+' + s.skill + '%')}${line('재사용 감소', s.cdr + '%')}${line('상태 이상 시간', '+' + s.status + '%')}${line('받는 피해 감소', s.dr + '%')}${line('스킬 범위', '+' + s.area + '%')}${line('마력 회복', '+' + s.mana + '%')}${line('골드 획득', '+' + s.gold + '%')}</div>
        <div class="card">${gems.length ? `<div class="grid">${gems.map(([k, n]) => `<button type="button" class="it" data-g="${k}" aria-label="${gemTitle(k)}">${gemPic(k)}<em>${k.slice(-1)}단계</em><u>${n}</u></button>`).join('')}</div>` : '<div class="c dim">보석은 정예와 보스가 떨어뜨려요</div>'}</div>`}</div>`,
    bagTab === 'bag' ? `<button class="btn" type="button" data-best>좋은 장비 끼우기</button><button class="btn" type="button" data-melt ${st.bag.some((x) => !x.x) ? '' : 'disabled'}>한 번에 분해</button>` : bagTab === 'stat' ? `<button class="btn" type="button" data-sr ${mine.some((x) => x) ? '' : 'disabled'}>초기화</button><button class="btn gold" type="button" data-sa ${sp ? '' : 'disabled'}>추천대로 찍기</button>` : '', { right: purse(), shut: () => G.doll(null) });
  // 가운데 창으로 진짜 캐릭터가 비친다 (거점에서만. 다른 곳에서는 얼굴 그림)
  { const d = p.querySelector<HTMLElement>('#doll')!, live = () => p.classList.toggle('see', G.doll(d)); live(); p.querySelector('.sbody')!.addEventListener('scroll', live, { passive: true }); }
  const put = (i: number, n: number) => void act('stat', i, n).then((r) => { if (r) { sfx('point'); bag(); } });
  on(p, '[data-p]', (e) => put(Number(e.dataset.p), 1)); on(p, '[data-p10]', (e) => put(Number(e.dataset.p10), 10)); on(p, '[data-sa]', () => void act('statAuto').then((r) => { if (r) { sfx('learn'); bag(); } }));
  on(p, '[data-sr]', () => ask('능력치 초기화', `${num(resetGold(G.st))}골드가 들어요.<br/>능력치가 모자란 장비는 힘을 잃어요.`, '초기화', () => void act('statReset').then((r) => { if (r) { sfx('melt'); bag(); } })));
  on(p, '[data-t]', (e) => { bagTab = e.dataset.t as 'bag'; bag(); }); on(p, '[data-i]', (e) => detail(Number(e.dataset.i), bag)); on(p, '[data-e]', (e) => { const it = G.st.eq[e.dataset.e!]; if (it) detail(it.id, bag, e.dataset.e); else toast('빈 칸이에요'); });
  on(p, '[data-g]', (e) => { const k = e.dataset.g!, n = G.st.gems[k], lv = Number(k.slice(-1)), q = pop(`<h3>${gemTitle(k)}</h3>${gemLines(k)}<p class="c t dim">넣는 장비에 따라 효과가 달라요</p><div class="row"><button class="btn" type="button" data-x>닫기</button><button class="btn gold" type="button" data-up ${n >= 3 && lv < GEM_MAX ? '' : 'disabled'}>3개 합치기</button></div>`); on(q, '[data-up]', () => void act('gemUp', k).then((r) => { if (r) { sfx('sock'); sfx('loot3'); unpop(); bag(); toast(gemTitle(String(r.gem)) + ' 완성!'); } })); });
  on(p, '[data-mast]', () => pop(`<h3>${mastName()} ${s.mast}/5</h3><p class="c t">투구 · 갑옷 · 장갑 · 허리띠 · 신발</p>${mastLines(s.mast)}<div class="row"><button class="btn quiet" type="button" data-x>닫기</button></div>`));
  on(p, '[data-hue]', (e) => { const i = Number(e.dataset.hue); petC[i] = 1 - (petC[i] ?? (G.st.pet === i ? G.st.petc : 0)); sfx('tap'); bag(); }); on(p, '[data-pet]', (e) => void act('pet', Number(e.dataset.pet), Number(e.dataset.pet) < 0 ? 0 : Number(e.dataset.c)).then((r) => { if (r) { sfx('rise'); bag(); G.repet(); } }));
  on(p, '[data-best]', () => void best()); on(p, '[data-melt]', meltMany);
}
const kindPic = (k: number, s: Item['s']): string => KINDS[s][setKind(k, s, G.st.knight)].pic;
export async function best(): Promise<void> {
  let n = 0;
  for (let i = 0; i < 24; i++) { const b = G.st.bag.filter((it) => meets(G.st, it)).map((it) => ({ it, ...gain(it) })).sort((x, y) => y.d - x.d)[0]; if (!b || b.d <= 0) break; if (!(await act('equip', b.it.id, b.key))) break; n++; }
  if (n) sfx('metal'); toast(n ? `${n}개를 끼웠어요` : G.st.bag.some((it) => canWear(G.st, it) && !meets(G.st, it) && gain(it).d > 0) ? '능력치를 찍으면 낄 수 있는 장비가 있어요' : '이미 가장 좋은 장비예요'); bag();
}
/** 한 번에 팔기: 고른 등급까지, 지금 것보다 약하고 잠그지 않은 장비만 */
function sellMany(): void {
  let up = 1;
  const show = () => {
    const l = G.st.bag.filter((x) => x.g <= up && !x.x && gain(x).d <= 0 && (x.g < 2 || canWear(G.st, x))), g = l.reduce((a, x) => a + sellGold(x), 0);
    const p = pop(`<h3>한 번에 팔기</h3><div class="tabs">${GRADES.slice(0, 4).map((x, i) => `<button type="button" data-u="${i}" class="${i === up ? 'on' : ''}" style="color:${x.c}">${x.n}</button>`).join('')}</div><p class="t c">${GRADES[up].n} 등급까지 <b class="goldc">${l.length}개</b> → 골드 <b class="goldc">${num(g)}</b><br/><span class="dim">더 센 장비와 잠근 장비는 남겨요</span></p><div class="row"><button class="btn" type="button" data-x>취소</button><button class="btn gold" type="button" data-y ${l.length ? '' : 'disabled'}>팔기</button></div>`);
    on(p, '[data-u]', (e) => { up = Number(e.dataset.u); show(); }); on(p, '[data-y]', () => void act('sell', l.map((x) => x.id)).then((r) => { if (r) { sfx('sell'); sfx('coin'); unpop(); shop(); toast(`골드 +${num(Number(r.gold))}`); } }));
  };
  show();
}
function meltMany(): void {
  let up = 1;
  const show = () => {
    const l = G.st.bag.filter((x) => x.g <= up && !x.x && gain(x).d <= 0 && (x.g < 2 || canWear(G.st, x))), d = l.reduce((a, x) => a + meltDust(x), 0);
    const p = pop(`<h3>한 번에 분해</h3><div class="tabs">${GRADES.slice(0, 4).map((g, i) => `<button type="button" data-u="${i}" class="${i === up ? 'on' : ''}" style="color:${g.c}">${g.n}</button>`).join('')}</div><p class="t c">${GRADES[up].n} 등급까지 <b class="goldc">${l.length}개</b> → 강화 조각 <b class="goldc">${num(d)}</b><br/><span class="dim">더 센 장비와 잠근 장비는 남겨요</span></p><div class="row"><button class="btn" type="button" data-x>취소</button><button class="btn gold" type="button" data-y ${l.length ? '' : 'disabled'}>분해</button></div>`);
    on(p, '[data-u]', (e) => { up = Number(e.dataset.u); show(); }); on(p, '[data-y]', () => void act('melt', l.map((x) => x.id)).then((r) => { if (r) { sfx('melt'); unpop(); bag(); toast(`강화 조각 +${num(Number(r.dust))}`); } }));
  };
  show();
}
/** 장비 하나: 비교 · 끼우기 · 강화 · 보석 · 잠금 · 분해 */
export function detail(id: number, back: () => void, worn?: string, at?: string): void {
  const it = find(id); if (!it) { unpop(); return; }
  const ok = canWear(G.st, it), lack = lackOf(G.st, it), short = lack.reduce((a, n) => a + n, 0), fill = short > 0 && statPoints(G.st) >= short, g = worn ? null : at ? { key: at, d: 0 } : gain(it), re = () => { back(); detail(id, back, worn, at); };
  const p = pop(`${g && ok ? `${it.s === 'ring' && G.st.eq.ring1 && G.st.eq.ring2 ? `<div class="tabs sub">${['ring1', 'ring2'].map((k, i) => `<button type="button" data-at="${k}" class="${k === g.key ? 'on' : ''}">반지 ${i + 1}</button>`).join('')}</div>` : ''}${versus(it, g.key)}<div class="vi">${itemInfo(it, false, 'data-j')}</div>` : `${itemInfo(it, true, 'data-j')}${ok ? '' : `<p class="c bad">${knightName(KINDS.weapon[it.b!].who!)}만 쓸 수 있어요</p>`}`}
    <div class="row"><button class="btn" type="button" data-enh ${it.e >= K.maxEnh ? 'disabled' : ''}>${it.e >= K.maxEnh ? '강화 끝' : `${draw('dust')}강화`}</button><button class="btn" type="button" data-lock>${it.x ? '잠금 풀기' : '잠그기'}</button></div>
    ${it.o.length || (it.g === 4 && !worn) ? `<div class="row">${it.o.length ? '<button class="btn" type="button" data-rr>옵션 다시 뽑기</button>' : ''}${canExtract(it, worn) ? '<button class="btn" type="button" data-ex>효과 추출</button>' : ''}</div>` : ''}
    <div class="row foot"><button class="btn quiet" type="button" data-x>닫기</button>${worn ? '<button class="btn" type="button" data-off>빼기</button>' : `<button class="btn" type="button" data-melt1 ${it.x ? 'disabled' : ''}>분해 +${meltDust(it)}</button><button class="btn gold" type="button" data-on ${ok && (!short || fill) ? '' : 'disabled'}>${ok && short ? (fill ? `${short}점 찍고 끼우기` : '능력치 부족') : '끼우기'}</button>`}</div>`);
  on(p, '[data-at]', (e) => detail(id, back, worn, e.dataset.at));
  on(p, '[data-on]', () => void (async () => { for (const [i, n] of lack.entries()) for (let left = n; left > 0; left -= 100) if (!(await act('stat', i, Math.min(100, left)))) return; if (await act('equip', id, g!.key)) { wearSfx(it); unpop(); back(); } })()); on(p, '[data-off]', () => void act('unequip', worn).then((r) => { if (r) { sfx('cloth'); unpop(); back(); } }));
  on(p, '[data-lock]', () => void act('lock', id).then((r) => { if (r) { sfx('lock'); re(); } })); on(p, '[data-melt1]', () => void act('melt', [id]).then((r) => { if (r) { sfx('melt'); unpop(); back(); toast(`강화 조각 +${num(Number(r.dust))}`); } }));
  on(p, '[data-rr]', () => reroll(id, re)); on(p, '[data-ex]', () => extract(it, back));
  on(p, '[data-enh]', () => forge(id, re, worn));
  on(p, '[data-j]', (e) => { const i = Number(e.dataset.j); if (it.j[i]) ask('보석 빼기', `골드 ${num(gemOutGold(G.st))}이 들어요`, '빼기', () => void act('gem', id, i, null).then((r) => { if (r) { sfx('unsock'); re(); } })); else gemPick(it, i, re); });
}
function gemPick(it: Item, i: number, done: () => void): void {
  const l = Object.keys(G.st.gems).sort((a, b) => Number(b.slice(-1)) - Number(a.slice(-1)));
  const p = pop(`<h3>보석 넣기 · ${gemPlaceName(it.s)}</h3><p class="c t dim" style="margin:0 0 8px">무기는 공격 · 방어구는 생존 · 장신구는 보조</p>${l.length ? l.map((k) => `<button class="btn gk" type="button" data-k="${k}" aria-label="${gemTitle(k)} ${gemText(k, it.s)}"><span class="gi">${gemPic(k)}</span><span class="gn">${gemTitle(k)}<small>${G.st.gems[k]}개</small></span><span class="good">${gemText(k, it.s)}</span></button>`).join('') : '<p class="c dim">가진 보석이 없어요</p>'}<div class="row"><button class="btn quiet" type="button" data-b>돌아가기</button></div>`);
  on(p, '[data-b]', done); on(p, '[data-k]', (e) => void act('gem', it.id, i, e.dataset.k).then((r) => { if (r) { sfx('sock'); done(); } }));
}

// ── 대장장이 · 상인 · 보관함 ──
const canExtract = (it: Item, worn?: string): boolean => it.g === 4 && !worn && !it.x && !G.st.codex.includes(uniqId(it.s, uniqOf(it))) && G.st.bag.includes(it);
/** 전설을 없애고 고유 효과를 책에 적는다 */
function extract(it: Item, back: () => void): void {
  const u = UNIQUE[it.s][uniqOf(it)];
  ask('효과 추출', `<span class="uq">★ ${u.d}</span><br/>이 장비는 사라지고, 효과는 다른 장비에 몇 번이든 새길 수 있어요.`, '추출', () => void act('extract', it.id).then((r) => { if (r) { sfx('gacha_legend'); back(); toast(`${u.n} 효과를 책에 적었어요`); } }));
}
const optRow = (o: keyof typeof OPTS, v: number, g: number): string => { const [lo, hi] = optSpan(o, g); return `<span class="grow" style="text-align:left">${OPTS[o].n}</span><b class="good">+${v}%</b><small class="dim">${lo}~${hi}</small>`; };
/** 옵션 한 줄 다시 뽑기: 줄을 고르면 새 옵션 둘이 나오고, 셋 중 하나를 고른다 */
function reroll(id: number, done: () => void): void {
  const st = G.st, q = st.roll; if (q) { const old = find(q.id); if (old) { choose(old, done); return; } }
  const it = find(id); if (!it) { unpop(); return; } const c = rerollCost(it), ok = st.gold >= c.gold && st.dust >= c.dust; let i = it.r ?? 0;
  const show = () => {
    const p = pop(`<h3>옵션 다시 뽑기</h3><div class="row" style="align-items:center;margin:0 0 10px">${itemCell(it, { big: true })}<div style="color:${itemColor(it)}">${itemName(it)}</div></div>${it.o.map(([o, v], k) => `<button class="btn orow ${k === i ? 'sel' : ''}" type="button" data-o="${k}" ${it.r !== undefined && it.r !== k ? 'disabled' : ''}>${optRow(o, v, it.g)}</button>`).join('')}
      <p class="t c dim">${it.r === undefined ? '장비 하나에 한 줄만 바꿀 수 있어요' : '이 장비는 고른 한 줄만 바꿀 수 있어요'}</p>${cost(c)}<div class="row"><button class="btn" type="button" data-b>돌아가기</button><button class="btn gold" type="button" data-y ${ok ? '' : 'disabled'}>뽑기</button></div>`);
    on(p, '[data-o]', (e) => { i = Number(e.dataset.o); show(); }); on(p, '[data-b]', done); on(p, '[data-y]', () => void act('reroll', id, i).then((r) => { if (r) { sfx('roll_dice'); choose(find(id)!, done); } }));
  };
  show();
}
function choose(it: Item, done: () => void): void {
  const q = G.st.roll!, l = [it.o[q.i], ...q.c], p = pop(`<h3>하나를 고르세요</h3><p class="c t" style="color:${itemColor(it)}">${itemName(it)}</p>${l.map(([o, v], k) => `<button class="btn orow ${k ? 'new' : ''}" type="button" data-k="${k}">${k ? '' : '<small class="dim">지금</small>'}${optRow(o, v, it.g)}</button>`).join('')}`);
  on(p, '[data-k]', (e) => void act('rerollPick', Number(e.dataset.k)).then((r) => { if (r) { sfx('learn'); done(); } }));
}
let sTab: 'up' | 'roll' | 'book' | 'mix' = 'up', sSlot: SlotId = 'weapon';
export function smith(tab?: 'up'): void {
  if (tab) sTab = tab; const st = G.st, n = st.codex.length, all = SLOTS.reduce((a, x) => a + UNIQUE[x.id].length, 0), worn = WEAR.map((w) => itemCell(st.eq[w.key], { id: `data-e="${w.key}"`, slot: w.slot })).join(''), rollable = sortBag(st.bag).filter((x) => x.o.length && x.g >= 2), leg = sortBag(st.bag).filter((x) => canExtract(x));
  const text = { up: '어떤 장비를 강화할까?<small>실패해도 장비는 그대로예요</small>', roll: '어떤 옵션을 바꿀까?<small>한 줄을 새로 뽑아 드려요</small>', book: `전설 효과의 책<small>모은 효과 ${n}/${all}</small>`, mix: '남는 장비를 섞어 볼까?<small>무엇이 나올지는 불길만 알지</small>' }[sTab];
  const p = sheet('smith', '대장장이', `${banner('smith', text)}<div class="tabs">${([['up', '강화'], ['roll', '옵션 뽑기'], ['book', '전설 효과'], ['mix', '조합']] as const).map(([k, t]) => `<button type="button" data-t="${k}" class="${k === sTab ? 'on' : ''}">${t}${k === 'book' && leg.length ? '<i class="dot in"></i>' : ''}</button>`).join('')}</div>
    ${sTab === 'mix' ? mixBody() : sTab === 'up' ? `<div class="card"><p class="c dim" style="margin:0 0 8px">끼운 장비</p><div class="grid">${worn}</div></div>${st.bag.length ? `<div class="card"><p class="c dim" style="margin:0 0 8px">가방</p><div class="grid">${sortBag(st.bag).map((x) => itemCell(x, { id: `data-f="${x.id}"` })).join('')}</div></div>` : ''}` : sTab === 'roll' ? `<div class="card"><p class="c dim" style="margin:0 0 8px">끼운 장비</p><div class="grid">${worn}</div></div>${rollable.length ? `<div class="card"><p class="c dim" style="margin:0 0 8px">가방</p><div class="grid">${rollable.map((x) => itemCell(x, { id: `data-i="${x.id}"` })).join('')}</div></div>` : ''}`
      : `${leg.length ? `<div class="card"><p class="c" style="margin:0 0 8px">추출할 수 있는 전설</p><div class="grid">${leg.map((x) => itemCell(x, { id: `data-l="${x.id}"` })).join('')}</div></div>` : ''}<div class="slots">${SLOTS.map((s) => `<button type="button" data-s="${s.id}" class="${s.id === sSlot ? 'on' : ''}" aria-label="${s.n}">${slotPic(s.id)}<small>${UNIQUE[s.id].filter((_, u) => st.codex.includes(uniqId(s.id, u))).length}/${UNIQUE[s.id].length}</small></button>`).join('')}</div>
        ${UNIQUE[sSlot].map((x, u) => { const has = st.codex.includes(uniqId(sSlot, u)); return `<div class="card ucard ${has ? 'lit' : ''}"><span class="qi">${draw(has ? 'codex' : 'lock')}</span><div class="grow"><b>${x.n}</b><div class="t ${has ? '' : 'dim'}">${x.d}</div></div>${has ? `<button class="btn gold sm" type="button" data-u="${u}">새기기</button>` : ''}</div>`; }).join('')}<p class="t c dim">전설 장비에서 효과를 추출해 희귀 이상 장비에 새겨요</p>`}`, sTab === 'mix' ? mixFoot() : '', { right: purse() }); if (sTab === 'mix') mixOn(p);
  on(p, '[data-t]', (e) => { sTab = e.dataset.t as 'up'; smith(); }); on(p, '[data-s]', (e) => { sSlot = e.dataset.s as SlotId; sfx('tap'); smith(); });
  const done = () => { unpop(); smith(); };
  on(p, '[data-e]', (e) => { const it = G.st.eq[e.dataset.e!]; if (!it) toast('빈 칸이에요'); else if (sTab === 'up') forge(it.id, done, e.dataset.e); else if (!it.o.length) toast('바꿀 옵션이 없는 장비예요'); else reroll(it.id, done); });
  on(p, '[data-f]', (e) => forge(Number(e.dataset.f), done)); on(p, '[data-i]', (e) => reroll(Number(e.dataset.i), done)); on(p, '[data-l]', (e) => extract(find(Number(e.dataset.l))!, smith)); on(p, '[data-u]', (e) => imprint(sSlot, Number(e.dataset.u)));
  if (st.roll && find(st.roll.id)) choose(find(st.roll.id)!, done);
}
// ── 조합 ── 섞기(같은 등급 → 한 등급 위) · 조합식(보석) · 신화(조각)
let mTab: 'mix' | 'word' | 'myth' = 'mix', mixed: number[] = [], mSlot: SlotId = 'weapon';
const gradeName = (g: number, n: string = GRADES[g].n): string => `<b style="color:${GRADES[g].c}">${n}</b>`;
const mixItems = (): Item[] => { const l = mixed.map((id) => G.st.bag.find((x) => x.id === id && !x.x)).filter((x): x is Item => !!x); mixed = l.map((x) => x.id); return l; };
const loose = (): Item[] => sortBag(G.st.bag).filter((x) => !x.x && x.g < 5);
const gemHave = (k: string): number => G.st.gems[k] ?? 0;
function mixBody(): string {
  const st = G.st, tabs = `<div class="tabs sub">${([['mix', '섞기'], ['word', '조합식'], ['myth', '신화']] as const).map(([k, t]) => `<button type="button" data-mt="${k}" class="${k === mTab ? 'on' : ''}">${t}${k === 'myth' && st.shard >= MYTHIC.need ? '<i class="dot in"></i>' : ''}</button>`).join('')}</div>`;
  if (mTab === 'word') return tabs + WORDS.map((x, i) => { const ok = Object.entries(x.gem).every(([k, n]) => gemHave(k) >= n); return `<div class="card word${ok ? ' lit' : ''}"><div class="grow"><b>${x.n}</b> <span class="dim t">${x.s.map(slotName).join(' · ')}</span><div class="t good">${optText(x.o)}</div><div class="gems">${Object.entries(x.gem).map(([k, n]) => `<span class="${gemHave(k) >= n ? '' : 'bad'}">${gemPic(k)}${k.slice(-1)}단계 ${Math.min(n, gemHave(k))}/${n}</span>`).join('')}</div></div><button class="btn gold sm" type="button" data-w="${i}" ${ok ? '' : 'disabled'}>새기기</button></div>`; }).join('');
  if (mTab === 'myth') return `${tabs}<div class="card c"><p style="margin:0 0 8px"><span class="shic">${draw('key')}</span> 신화 조각 <span class="pw">${st.shard}</span> / ${MYTHIC.need}</p><div class="bar"><i style="transform:scaleX(${Math.min(1, st.shard / MYTHIC.need)});background:${GRADES[5].c}"></i></div><p class="t dim" style="margin:8px 0 0">악몽 · 지옥의 보스와 심연 ${MYTHIC.depth}층부터 나와요 · 오늘 ${st.cap.n}/${MYTHIC.day}</p></div>
    <div class="slots">${SLOTS.map((s) => `<button type="button" data-ms="${s.id}" class="${s.id === mSlot ? 'on' : ''}" aria-label="${s.n}">${slotPic(s.id)}</button>`).join('')}</div><div class="card mythc"><div style="color:${GRADES[5].c};font-size:18px">${MYTH[mSlot].n}</div><div class="uq myq">✦ ${MYTH[mSlot].d}</div></div>`;
  const l = mixItems(), m = mixOf(l), g = l[0]?.g ?? -1, need = g < 0 ? 3 : MIX_N[g], can = loose();
  const say = m ? (m.set >= 0 ? `<b style="color:${SET_C}">${SETS[m.set].n}</b>의 다른 조각` : `${m.slot ? slotName(m.slot) + ' ' : ''}${gradeName(m.g)} 장비 하나`) : g < 0 ? '같은 등급 장비를 골라 주세요' : `${gradeName(g)} ${l.length}/${need}개${l.length < 3 && l.every((x) => pieceOf(x) && x.k === l[0].k) ? ` <span class="dim t">· 같은 세트는 3개</span>` : ''}`;
  return `${tabs}<div class="card mixer"><div class="mixrow">${Array.from({ length: need }, (_, i) => (l[i] ? itemCell(l[i], { id: `data-m="${l[i].id}"` }) : '<i class="it void"></i>')).join('')}</div><p class="c" style="margin:10px 0 0">${m ? '→ ' : ''}${say}</p></div>
    ${can.length ? `<div class="grid pickg">${can.map((x) => itemCell(x, { id: `data-m="${x.id}" ${g >= 0 && x.g !== g ? 'disabled' : ''} ${mixed.includes(x.id) ? 'data-sel' : ''}` })).join('')}</div>` : '<p class="c dim">섞을 장비가 없어요</p>'}`;
}
function mixFoot(): string {
  if (mTab === 'word') return '';
  if (mTab === 'myth') { const c = forgeGold(G.st), ok = G.st.shard >= MYTHIC.need && G.st.gold >= c && G.st.dust >= MYTHIC.dust; return `<button class="btn gold" type="button" data-forge ${ok ? '' : 'disabled'}>만들기 · 골드 ${num(c)} · 강화 조각 ${MYTHIC.dust}</button>`; }
  const l = mixItems(), m = mixOf(l); return `<button class="btn" type="button" data-fill ${l.length && !m ? '' : 'disabled'}>채우기</button><button class="btn gold" type="button" data-mixgo ${m && G.st.gold >= m.gold ? '' : 'disabled'}>섞기${m ? ` · 골드 ${num(m.gold)}` : ''}</button>`;
}
/** 새로 만든 장비를 크게 보여 준다 */
export function born(it: Item, title: string, done: () => void): void {
  sfx(['get_ticket', 'get_ticket', 'gacha_rare', 'ed_hero', 'ed_legend', 'ed_myth'][it.g]); const ok = canWear(G.st, it), d = ok ? gain(it).d : 0;
  const p = pop(`<h3 style="color:${itemColor(it)}">${title}</h3><div class="luck" style="--g:${itemColor(it)}">${itemInfo(it)}</div>${ok ? `<p class="c">전투력 <b class="${d > 0 ? 'good' : 'bad'}">${d > 0 ? '▲' : '▼'} ${num(Math.abs(d))}</b></p>` : ''}<div class="row foot"><button class="btn gold" type="button" data-ok>좋아!</button></div>`); on(p, '[data-ok]', () => { unpop(); done(); });
}
function mixOn(p: HTMLElement): void {
  on(p, '[data-mt]', (e) => { mTab = e.dataset.mt as 'mix'; sfx('tap'); smith(); }); on(p, '[data-ms]', (e) => { mSlot = e.dataset.ms as SlotId; sfx('tap'); smith(); });
  on(p, '[data-m]', (e) => { const id = Number(e.dataset.m), g = mixItems()[0]?.g ?? -1; if (mixed.includes(id)) mixed = mixed.filter((x) => x !== id); else { if (g >= 0 && mixed.length >= MIX_N[g]) { toast(`${MIX_N[g]}개까지 골라요`); return; } mixed.push(id); } sfx('tap'); smith(); });
  // 채우기: 덜 좋은 장비부터. 세트 조각을 골랐으면 같은 세트 셋을 먼저 맞춘다
  on(p, '[data-fill]', () => { const f = mixItems()[0], g = f.g, l = loose().filter((x) => x.g === g).map((x) => ({ x, d: gain(x).d })).sort((a, b) => a.d - b.d).map((o) => o.x), same = pieceOf(f) ? l.filter((x) => pieceOf(x) && x.k === f.k) : [], set = same.length >= 3; if (set) mixed = [f.id];
    for (const x of set ? same : l) if (mixed.length < (set ? 3 : MIX_N[g]) && !mixed.includes(x.id)) mixed.push(x.id); if (!mixOf(mixItems())) toast('같은 등급이 모자라요'); smith(); });
  on(p, '[data-mixgo]', () => { const l = mixItems(), better = l.some((x) => gain(x).d > 0), run = () => void act('mix', l.map((x) => x.id)).then((r) => { if (r) { mixed = []; smith(); born(r.item as Item, '조합 완성!', smith); } }); if (better || l[0].g >= 3) ask('장비 섞기', `${gradeName(l[0].g)} 장비 ${l.length}개가 사라져요.${better ? '<br/><span class="bad">지금 낀 것보다 센 장비가 있어요</span>' : ''}`, '섞기', run); else run(); });
  on(p, '[data-w]', (e) => wordPick(Number(e.dataset.w)));
  on(p, '[data-forge]', () => ask('신화 만들기', `${gradeName(5, MYTH[mSlot].n)}<br/>신화 조각 ${MYTHIC.need}개를 써요`, '만들기', () => void act('forge', mSlot).then((r) => { if (r) { smith(); born(r.item as Item, '신화 탄생!', smith); } })));
}
/** 조합식을 새길 장비 고르기 */
function wordPick(w: number): void {
  const st = G.st, x = WORDS[w], l = [...Object.values(st.eq), ...sortBag(st.bag)].filter((it) => canWord(it, w) && canWear(st, it));
  const p = pop(`<h3>${x.n}</h3><div class="uq wdq c">◆ ${optText(x.o)}</div>${l.length ? `<div class="grid" style="grid-template-columns:repeat(4,1fr)">${l.map((it) => itemCell(it, { id: `data-i="${it.id}"`, worn: true })).join('')}</div>` : `<p class="c dim">새길 수 있는 희귀 이상 장비가 없어요</p>`}<div class="row"><button class="btn quiet" type="button" data-x>닫기</button></div>`);
  on(p, '[data-i]', (e) => { const it = find(Number(e.dataset.i))!, c = wordCost(it); ask('조합식 새기기', `${itemName(it)}<br/>${it.w !== undefined ? `<span class="dim">지금 새긴 ${josa(WORDS[it.w].n, '은', '는')} 지워져요</span><br/>` : ''}보석은 사라져요${cost(c)}`, '새기기', () => void act('word', it.id, w).then((r) => { if (r) { sfx('gacha_legend'); smith(); toast(`${josa(x.n, '을', '를')} 새겼어요!`); } })); });
}
/** 책의 효과를 새길 장비 고르기 */
function imprint(s: SlotId, u: number): void {
  const st = G.st, x = UNIQUE[s][u], l = [...Object.values(st.eq), ...sortBag(st.bag)].filter((it) => it.s === s && canImprint(it) && canWear(st, it) && uniqOf(it) !== u);
  const p = pop(`<h3>${x.n}</h3><div class="uq c">★ ${x.d}</div>${l.length ? `<div class="grid" style="grid-template-columns:repeat(4,1fr)">${l.map((it) => itemCell(it, { id: `data-i="${it.id}"`, worn: true })).join('')}</div>` : `<p class="c dim">새길 수 있는 ${josa(slotName(s))} 없어요</p>`}<div class="row"><button class="btn quiet" type="button" data-x>닫기</button></div>`);
  on(p, '[data-i]', (e) => { const it = find(Number(e.dataset.i))!, c = imprintCost(it), was = uniqOf(it); ask('효과 새기기', `${itemName(it)}<br/>${was >= 0 ? `<span class="dim">지금 효과(${UNIQUE[s][was].n})는 지워져요</span><br/>` : ''}${cost(c)}`, '새기기', () => void act('imprint', it.id, u).then((r) => { if (r) { sfx('gacha_legend'); smith(); toast('새겼어요!'); } })); });
}
let shopTab: 'buy' | 'luck' | 'sell' = 'buy';
/** 뽑기: 칸만 고른다 */
async function gamble(s: SlotId): Promise<void> {
  const r = await act('gamble', s); if (!r) return; const it = r.item as Item, d = canWear(G.st, it) ? gain(it).d : 0; sfx(['get_ticket', 'get_ticket', 'gacha_rare', 'gacha_hero', 'gacha_legend'][it.g]); shop();
  const p = pop(`<div class="luck" style="--g:${itemColor(it)}">${itemInfo(it)}</div>${canWear(G.st, it) ? `<p class="c">전투력 <b class="${d > 0 ? 'good' : 'bad'}">${d > 0 ? '▲' : '▼'} ${num(Math.abs(d))}</b></p>` : ''}<div class="row foot"><button class="btn" type="button" data-x>닫기</button><button class="btn gold" type="button" data-y ${G.st.gold >= gambleGold(G.st) ? '' : 'disabled'}>${icon('coin').replace('/>', 'width="18" height="18"/>')}${num(gambleGold(G.st))} 한 번 더</button></div>`);
  on(p, '[data-y]', () => void gamble(s));
}
export function shop(tab?: 'buy'): void {
  if (tab) shopTab = tab; const st = G.st, left = nextDayAt(G.api.now()) - G.api.now(), sellable = sortBag(st.bag).filter((x) => !x.x);
  const p = sheet('shop', '상인', `${banner('shop', `좋은 물건 들어왔어!<small>새 물건까지 ${Math.floor(left / 3_600_000)}시간 ${Math.floor((left % 3_600_000) / 60_000)}분</small>`, '#6fce8a')}<div class="tabs"><button type="button" data-t="buy" class="${shopTab === 'buy' ? 'on' : ''}">사기</button><button type="button" data-t="luck" class="${shopTab === 'luck' ? 'on' : ''}">뽑기</button><button type="button" data-t="sell" class="${shopTab === 'sell' ? 'on' : ''}">팔기</button></div>
    ${shopTab === 'buy' ? `${st.shop.items.map((it, i) => (it ? `<div class="card row" style="align-items:center">${itemCell(it, { big: true, up: true, id: `data-v="${i}"` })}<div class="grow"><span style="color:${itemColor(it)}">${itemName(it)}</span><br/><span class="dim t">${GRADES[it.g].n}</span></div><button class="btn gold sm" type="button" data-b="${i}">${icon('coin').replace('/>', 'width="18" height="18"/>')}${num(buyGold(it))}</button></div>` : '')).join('') || '<p class="c dim">오늘 물건은 다 팔렸어요</p>'}`
      : shopTab === 'luck' ? `<p class="c" style="margin:4px auto 10px">어떤 장비를 뽑을까? <span class="chip">${icon('coin')}<span class="${st.gold < gambleGold(st) ? 'bad' : ''}">${num(gambleGold(st))}</span></span></p><div class="lucks">${SLOTS.map((s) => `<button type="button" data-l="${s.id}" ${st.gold < gambleGold(st) ? 'disabled' : ''}><span>${slotPic(s.id)}<i>?</i></span>${s.n}</button>`).join('')}</div><div class="card t odds">${gradePct(GAMBLE_FIND).slice(0, 5).map((x, i) => `<span style="color:${GRADES[i].c}">${GRADES[i].n}<b>${x.toFixed(1)}%</b></span>`).join('')}</div>`
      : sellable.length ? `<div class="grid">${sellable.map((x) => itemCell(x, { id: `data-s="${x.id}"`, up: true })).join('')}</div>` : '<p class="c dim">팔 장비가 없어요</p>'}`, shopTab === 'sell' ? `<button class="btn gold" type="button" data-sellall ${sellable.length ? '' : 'disabled'}>한 번에 팔기</button>` : '', { right: purse() });
  on(p, '[data-sellall]', sellMany);
  on(p, '[data-l]', (e) => void gamble(e.dataset.l as SlotId));
  on(p, '[data-t]', (e) => { shopTab = e.dataset.t as 'buy'; shop(); }); on(p, '[data-b]', (e) => void act('buy', Number(e.dataset.b)).then((r) => { if (r) { sfx('buy'); shop(); toast('가방에 넣었어요'); } }));
  on(p, '[data-v]', (e) => { const it = G.st.shop.items[Number(e.dataset.v)]; if (it) pop(`${canWear(G.st, it) ? `${versus(it, gain(it).key)}<div class="vi">${itemInfo(it, false)}</div>` : itemInfo(it)}<div class="row foot"><button class="btn quiet" type="button" data-x>닫기</button></div>`); });
  on(p, '[data-s]', (e) => { const it = find(Number(e.dataset.s)); if (!it) return; const q = pop(`${itemInfo(it)}<div class="row"><button class="btn quiet" type="button" data-x>닫기</button><button class="btn gold" type="button" data-y>${num(sellGold(it))}골드에 팔기</button></div>`); on(q, '[data-y]', () => void act('sell', [it.id]).then((r) => { if (r) { sfx('sell'); sfx('coin'); unpop(); shop(); } })); });
}
export function stash(): void {
  const st = G.st, box = (n: string, l: Item[], max: number, at: string, up: boolean) => `<div class="card"><div class="opt" style="padding:0 0 8px"><span>${n}</span><b class="${l.length >= max ? 'bad' : 'dim'}">${l.length}/${max}</b></div><div class="grid">${cells(sortBag(l), max, at, up)}</div></div>`;
  const p = sheet('stash', '공용 창고', `${banner('stash', '내 캐릭터 모두가<br/>함께 쓰는 창고', '#ffc84a')}${box('공용 창고', st.stash, K.stash, 'data-o', true)}${box('가방', st.bag, K.bag, 'data-i', true)}`);
  const ask1 = (id: number, into: boolean) => { const it = find(id); if (!it) return; const ok = canWear(G.st, it), q = pop(`${ok ? `${versus(it, gain(it).key)}<div class="vi">${itemInfo(it, false)}</div>` : `${itemInfo(it)}<p class="c dim">${knightName(KINDS.weapon[it.b!].who!)}에게 주면 좋아요</p>`}<div class="row foot"><button class="btn quiet" type="button" data-x>닫기</button><button class="btn gold" type="button" data-y>${into ? '창고에 넣기' : '가방으로 꺼내기'}</button></div>`); on(q, '[data-y]', () => void act('stash', id, into).then((r) => { if (r) { wearSfx(it); unpop(); stash(); } })); };
  on(p, '[data-o]', (e) => ask1(Number(e.dataset.o), false)); on(p, '[data-i]', (e) => ask1(Number(e.dataset.i), true));
}

// ── 스킬 트리 · 기사 ──
let sel = 3;
const EFF: Record<string, string> = { atk: 'st0', hp: 'st1', crit: 'st2', skill: 'st3' };
const CW = 68, CH = 95, NX = (x: number) => 34 + x * CW, NY = (y: number) => 32 + y * CH;
export function skills(): void {
  const st = G.st, k = KNIGHTS[st.knight], T = TREE[st.knight], pt = skillPoints(st), area = statsOf(st).area, cdr = statsOf(st).cdr;
  // 선: 앞 노드에서 내려와 옆으로 갈라진다. 켜진 길은 금색
  const wire = T.map((o, i) => { if (!o.need) return ''; const f = T[o.need[0]], met = nodeRank(st, o.need[0]) >= o.need[1], y = NY(o.y) - 37; return `<path class="${nodeRank(st, i) ? 'on' : met ? 'met' : ''}" d="M${NX(f.x)} ${NY(f.y)}V${y}H${NX(o.x)}V${NY(o.y)}"/>`; });
  const node = (i: number) => { const o = T[i], n = nodeRank(st, i), why = nodeWhy(st, i), dead = why === 'chosen';
    const art = o.i >= 0 ? `<img alt="" src="${skillImg(k.skills[o.i].id)}" />` : o.key ? draw('key') : draw(EFF[o.o![0]] ?? 'op_' + o.o![0]);
    return `<button type="button" data-n="${i}" class="nd ${o.kind} ${n ? 'on' : ''} ${!why ? 'can' : ''} ${dead ? 'dead' : ''} ${sel === i ? 'sel' : ''} ${o.kind === 'mod' ? 'm' + o.j : ''}${o.kind === 'key' && o.x > 2 ? ' kr' : ''}" style="left:${NX(o.x)}px;top:${NY(o.y)}px" aria-label="${o.n} ${n}/${o.max}">${art}<b>${st.lv < o.lv ? `Lv${o.lv}` : `${n}/${o.max}`}</b><small>${o.n}</small></button>`; };
  const o = T[sel], n = nodeRank(st, sel), why = nodeWhy(st, sel), used = st.load[st.knight].includes(o.i);
  const val = (r: number): string => { if (o.kind !== 'skill') return o.o ? `${OPTS[o.o[0]].n} +${pct(o.o[1] * r)}` : ''; const s = skillNow(st, o.i, area, r); return `피해 ${Math.round(s.m * 100)}%${s.hits > 1 ? ` × ${s.hits}` : ''}`; };
  const extra = o.kind === 'skill' && o.i ? ` · ${(skillNow(st, o.i, area).cd * (1 - cdr / 100)).toFixed(1)}초 · 마력 ${k.skills[o.i].mp}` : '';
  const block = why === 'level low' ? `${o.lv}레벨부터` : why === 'need node' ? `${T[o.need![0]].n} ${o.need![1]}등급이 먼저` : why === 'chosen' ? 'A와 B 중 하나만' : '';
  const p = sheet('skills', '스킬', `<div class="ptbar">남은 포인트 <span class="pw">${pt}</span></div>
    <div class="load">${st.load[st.knight].map((q, i) => { const lock = i === 3 && st.lv < K.slot4, open = !lock && nodeRank(st, SKILL_NODE[q]) > 0; if (lock) return `<button type="button" disabled class="off lock"><span class="lk">${draw('lock')}</span><span>${K.slot4}레벨</span></button>`; return `<button type="button" data-l="${i}" class="${open ? '' : 'off'} ${k.skills[q].ult ? 'u' : ''}"><img alt="" src="${skillImg(k.skills[q].id)}" /><span>${k.skills[q].n}</span></button>`; }).join('')}</div>
    <div class="tree"><svg viewBox="0 0 340 850" aria-hidden="true">${wire.join('')}</svg>${T.map((_, i) => node(i)).join('')}</div>`,
    `<div class="nfoot"><div class="row" style="align-items:center;margin:0"><div class="grow"><b class="goldc">${o.n}</b> <span class="dim">${n}/${o.max}</span><div class="t">${o.kind === 'passive' ? '' : o.d}</div>${o.kind === 'skill' || o.o ? `<div class="t">${n ? val(n) : ''}${n && n < o.max ? ' → ' : ''}${n < o.max ? `<span class="good">${val(n + 1)}</span>` : ''}${extra}</div>` : ''}${block ? `<div class="t bad">${block}</div>` : ''}</div>
      <button class="btn gold" type="button" data-s ${why ? 'disabled' : ''} aria-label="${o.n} 올리기">＋</button>${o.max >= 10 ? `<button class="btn" type="button" data-s5 ${nodeWhy(st, sel, 5) ? 'disabled' : ''} aria-label="${o.n} 5 올리기">＋5</button>` : ''}</div>
      <div class="row">${o.i > 0 && o.kind === 'skill' ? `<button class="btn ${n && !used ? 'gold' : ''}" type="button" data-put ${n && !used ? '' : 'disabled'}>${used ? '쓰는 중' : '쓰기'}</button>` : ''}<button class="btn" type="button" data-r ${st.tree[st.knight].some((x) => x) ? '' : 'disabled'}>초기화</button><button class="btn" type="button" data-a ${nextNode(st) >= 0 ? '' : 'disabled'}>추천대로 찍기</button></div></div>`, { right: purse() });
  const done = (r: unknown) => { if (r) { sfx('learn'); skills(); } }, put = (i: number, q: number) => void act('load', i, q).then((r) => { if (r) { sfx('sock'); unpop(); skills(); } });
  const cell = (q: number, a: string, dis = false) => `<button type="button" ${a} ${dis ? 'disabled' : ''} class="${k.skills[q].ult ? 'u' : ''}"><img alt="" src="${skillImg(k.skills[q].id)}" /><span>${k.skills[q].n}</span></button>`;
  on(p, '[data-put]', () => on(pop(`<h3>어느 칸에 넣을까요?</h3><div class="load">${st.load[st.knight].map((q, i) => (i === 3 && st.lv < K.slot4 ? '' : cell(q, `data-i="${i}"`))).join('')}</div><div class="row"><button class="btn quiet" type="button" data-x>닫기</button></div>`), '[data-i]', (e) => put(Number(e.dataset.i), o.i)));
  on(p, '[data-l]', (e) => { const i = Number(e.dataset.l); on(pop(`<h3>${i + 1}번 스킬</h3><div class="load six">${k.skills.map((_, q) => (q ? cell(q, `data-q="${q}"`, !nodeRank(st, SKILL_NODE[q])) : '')).join('')}</div><div class="row"><button class="btn quiet" type="button" data-x>닫기</button></div>`), '[data-q]', (b) => put(i, Number(b.dataset.q))); });
  on(p, '[data-n]', (e) => { sel = Number(e.dataset.n); sfx('tap'); skills(); });
  on(p, '[data-s]', () => void act('skill', sel, 1).then(done)); on(p, '[data-s5]', () => void act('skill', sel, 5).then(done)); on(p, '[data-a]', () => void act('skillAuto').then(done));
  on(p, '[data-r]', () => ask('스킬 초기화', `${num(resetGold(G.st))}골드가 들어요.`, '초기화', () => void act('skillReset').then((r) => { if (r) { sfx('melt'); skills(); } })));
}
let bTab: 'day' | 'deed' | 'sea' = 'day';
/** 받을 여정이 있나 */
export const journeyReady = (): boolean => JOURNEY.some((j, i) => !G.st.season.got[i] && journeyNow(G.st, i) >= j.goal);
const JIC: Record<string, string> = { level: 'st3', elite: 'elite', boss: 'boss', depth: 'key', clear0: 'floor', clear1: 'floor', clear2: 'floor' };
export const TIDE_IC = ['sh_focus', 'sh_rage', 'sh_storm', 'sh_ward'];
/** 시즌의 이름 · 힘 · 남은 날 */
export function seasonCard(): string { const n = G.st.season.n, t = tideOf(n), x = TIDES[t], left = Math.max(0, seasonEnd(n) - G.api.now()), d = Math.floor(left / 86_400_000); return `<div class="card tide" style="--tc:${x.c}"><span class="qi">${draw(TIDE_IC[t])}</span><div class="grow"><b>시즌 ${n} · ${x.n}</b><div class="t">${x.d}</div></div><span class="t dim">${d ? `${d}일` : `${Math.floor(left / 3_600_000)}시간`} 남음</span></div>`; }
function journey(): string {
  const st = G.st, s = st.season, done = s.got.filter((x) => x).length;
  const l = JOURNEY.map((q, i) => { const n = Math.min(q.goal, journeyNow(st, i)), got = !!s.got[i], ok = !got && n >= q.goal, w = journeyReward(i); return { got, ok, h: `<div class="card"><div class="row" style="align-items:center;margin:0"><span class="qi">${draw(JIC[q.id])}</span><div class="grow">${q.n}<div class="bar" style="margin:7px 0 0"><i style="transform:scaleX(${n / q.goal});background:var(--gold)"></i><span>${n}/${q.goal}</span></div>${got ? '' : `<div class="rwd">${icon('coin')}${num(w.gold)} ${draw('dust')}${w.dust} ${gemPic('fire' + w.gem)}1${w.shard ? ` <span style="color:${GRADES[5].c}">신화 조각 ${w.shard}</span>` : ''}</div>`}</div><button class="btn gold sm" type="button" data-j="${i}" ${ok ? '' : 'disabled'}>${got ? '완료' : '받기'}</button></div></div>` }; });
  return `${seasonCard()}<div class="card opt" style="align-items:center;padding:8px 14px"><span>시즌 심연 기록</span><b class="goldc">${s.best ? `${s.best}층 · ${mmss(s.ms)}` : '없음'}</b></div><p class="c t dim">여정 ${done}/${JOURNEY.length}</p>${[...l.filter((x) => x.ok), ...l.filter((x) => !x.ok && !x.got), ...l.filter((x) => x.got)].map((x) => x.h).join('')}`;
}
/** 받을 업적이 있나 */
export const deedReady = (): boolean => DEEDS.some((d, i) => G.st.deed[i] < d.goals.length && deedNow(G.st, i) >= d.goals[G.st.deed[i]]);
const DIC: Record<string, string> = { level: 'st3', depth: 'key', codex: 'codex' };
function deeds(): string {
  const st = G.st, l = DEEDS.map((q, i) => { const k = st.deed[i], end = k >= q.goals.length, goal = q.goals[Math.min(k, q.goals.length - 1)], n = Math.min(goal, deedNow(st, i)); return { ok: !end && n >= goal, end, h: `<div class="card"><div class="row" style="align-items:center;margin:0"><span class="qi">${draw(DIC[q.id] ?? q.id)}</span><div class="grow">${q.n} <span class="stars">${q.goals.map((_, x) => `<i class="${x < k ? 'on' : ''}">★</i>`).join('')}</span><div class="bar" style="margin:7px 0 0"><i style="transform:scaleX(${n / goal});background:var(--gold)"></i><span>${num(n)}/${num(goal)}</span></div>${end ? '' : `<div class="rwd">${icon('coin')}${num(deedReward(k).gold)} ${draw('dust')}${num(deedReward(k).dust)} ${gemPic('fire' + deedReward(k).gem)}1</div>`}</div><button class="btn gold sm" type="button" data-d="${i}" ${!end && n >= goal ? '' : 'disabled'}>${end ? '완료' : '받기'}</button></div></div>` }; });
  return [...l.filter((x) => x.ok), ...l.filter((x) => !x.ok && !x.end), ...l.filter((x) => x.end)].map((x) => x.h).join('');
}
export function bounties(tab?: 'day'): void {
  if (tab) bTab = tab; const st = G.st, w = bountyReward(st), left = nextDayAt(G.api.now()) - G.api.now();
  const p = sheet('bounty', '의뢰', `${banner('bounty', bTab === 'sea' ? '시즌<small>지금 캐릭터 그대로 함께해요</small>' : bTab === 'deed' ? '업적' : `오늘의 의뢰<small>새 의뢰까지 ${Math.floor(left / 3_600_000)}시간 ${Math.floor((left % 3_600_000) / 60_000)}분</small>`, '#e8b06a')}<div class="tabs"><button type="button" data-t="day" class="${bTab === 'day' ? 'on' : ''}">오늘의 의뢰</button><button type="button" data-t="deed" class="${bTab === 'deed' ? 'on' : ''}">업적${deedReady() ? '<i class="dot in"></i>' : ''}</button><button type="button" data-t="sea" class="${bTab === 'sea' ? 'on' : ''}">시즌${journeyReady() ? '<i class="dot in"></i>' : ''}</button></div>${bTab === 'sea' ? journey() : bTab === 'deed' ? deeds() : `${st.bounty.ids.map((b, i) => { const q = BOUNTIES[b], n = st.bounty.n[i], ok = n >= q.goal; return `<div class="card"><div class="row" style="align-items:center;margin:0"><span class="qi">${draw(q.id)}</span><div class="grow">${q.n}<div class="bar" style="margin:7px 0 0"><i style="transform:scaleX(${Math.min(1, n / q.goal)});background:var(--gold)"></i><span>${n}/${q.goal}</span></div></div><button class="btn gold sm" type="button" data-b="${i}" ${ok && !st.bounty.got[i] ? '' : 'disabled'}>${st.bounty.got[i] ? '완료' : '받기'}</button></div></div>`; }).join('')}<div class="card c"><div class="dim t" style="margin-bottom:8px">의뢰 하나마다</div><span class="chip">${icon('coin')}${num(w.gold)}</span> <span class="chip">${draw('dust')}${num(w.dust)}</span> <span class="chip">${gemPic('fire1')}1</span></div>`}`);
  on(p, '[data-t]', (e) => { bTab = e.dataset.t as 'day'; bounties(); });
  on(p, '[data-j]', (e) => void act('journey', Number(e.dataset.j)).then((r) => { if (r) { sfx('promote'); sfx('claim'); bounties(); toast(`골드 +${num(Number(r.gold))}${r.shard ? ` · 신화 조각 +${r.shard}` : ''}`); } })); on(p, '[data-d]', (e) => void act('deed', Number(e.dataset.d)).then((r) => { if (r) { sfx('promote'); sfx('claim'); bounties(); toast(`골드 +${num(Number(r.gold))} · ${gemTitle(String(r.gem))}`); } }));
  on(p, '[data-b]', (e) => void act('bounty', Number(e.dataset.b)).then((r) => { if (r) { sfx('claim'); bounties(); toast(`골드 +${num(Number(r.gold))} · ${gemTitle(String(r.gem))}`); } }));
}

// ── 층 선택 ──
const RC: Record<Elem, [string, string]> = { fire: ['#ff8a3a', '#4a2018'], water: ['#5fc4ff', '#163650'], wind: ['#a8f0d0', '#2a4258'], earth: ['#ffcf6a', '#453620'], lightning: ['#ffe07a', '#3a3058'], dark: ['#d08cff', '#2e1a4a'] };
let gTab: 'story' | 'abyss' = 'story', gR = -1, gD = 0;
export function gate(go: (mode: 'story' | 'abyss', a: number, b?: number, c?: number) => void, visit: (code: string) => void): void {
  const st = G.st;
  if (gR < 0 || !regionOpen(st, gR, gD)) { gD = 0; gR = 0; while (gR < REGIONS.length - 1 && regionOpen(st, gR + 1, 0) && st.cleared[0][gR] >= K.floors) gR++; }
  const R = REGIONS[gR], open = floorsOpen(st, gR, gD), c = st.cleared[gD][gR], [rc, rb] = RC[R.elem], best = st.abyss.best;
  const again = () => gate(go, visit);
  // 지역: 보스 얼굴의 문 다섯. 층: 아래로 내려가는 계단 (주인 요청 2026-12-27: 표 같은 단추 대신 그림으로)
  const lvOf = (f: number) => monsterLevel(gR, f, gD), next = Math.min(K.floors, c + 1);
  const story = `<div id="rooms"></div><div class="gregs">${REGIONS.map((x, i) => { const ok = regionOpen(st, i, gD), n = st.cleared[gD][i]; return `<button type="button" data-r="${i}" class="${i === gR ? 'on' : ''}${n >= K.floors ? ' done' : ''}" style="--rc:${RC[x.elem][0]}" ${ok ? '' : 'disabled'} aria-label="${x.name}${ok ? '' : ' 잠김'}"><span>${pic('boss-' + i)}</span><small>${ok ? x.name.split(' ')[0] : '잠김'}</small></button>`; }).join('')}</div>
    <div class="gmap" style="--rc:${rc};--rb:${rb}"><div class="ghero">${pic('boss-' + gR)}<div class="gdiff">${DIFFS.map((d, i) => `<button type="button" data-d="${i}" class="${i === gD ? 'on' : ''}" ${regionOpen(st, 0, i) ? '' : 'disabled'}>${d.name}</button>`).join('')}</div><div class="gtitle"><h3>${R.name}</h3><span>${R.boss}</span></div></div>
    <p class="t dim gtxt">${c >= K.floors ? R.outro : R.intro}</p>
    <div class="gpath"><svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true"><polyline points="${Array.from({ length: K.floors }, (_, i) => `${10 + i * 20},${14 + i * 17}`).join(' ')}"/></svg>${Array.from({ length: K.floors }, (_, i) => i + 1).map((f) => { const ok = open.includes(f), boss = f === K.floors; return `<button type="button" class="gnode${f <= c ? ' done' : ''}${f === next && ok ? ' now' : ''}${boss ? ' boss' : ''}" style="--i:${f - 1}" data-f="${f}" ${ok ? '' : 'disabled'} aria-label="${f}층${boss ? ` ${R.boss}` : ''} ${lvOf(f)}레벨${ok ? '' : ' 잠김'}"><i>${boss ? pic('boss-' + gR) : `<b>${f}</b>`}${ok ? '' : icon('lock')}</i><small>${boss ? '보스 · ' : ''}Lv ${lvOf(f)}</small></button>`; }).join('')}</div>
    <div class="loots"><span>나오는 장비</span><b class="goldc">${TIER3[tier3(lvOf(1))]} · ${[0, 1].map((v) => baseName('weapon', armOf(st.knight, 0), tierOf(lvOf(1)), !!v)).join(' · ')}</b></div><div class="loots"><span>보스 전리품</span>${BOSS_LOOT[gR].slots.map((x) => `<i role="img" aria-label="${slotName(x)}">${slotPic(x)}</i>`).join('')}<i role="img" aria-label="${PETS[gR].n}의 알">${pic(`egg-${gR}`)}</i><b>세트 ${setsAt(lvOf(K.floors)).length}종</b></div></div>
    `;  const deep = (n: number, label: string, gold = false) => `<button class="btn${gold ? ' gold' : ''}" type="button" data-a="${n}"><span>${label}</span><span style="font-size:14px">Lv ${abyssLevel(n)}</span></button>`;
  const abyss = `<div class="gmap gabyss" style="--rc:#c58bff;--rb:#2c1c44"><div class="gvoid"><u></u><u></u><u></u>${pic('gate')}<div class="gdepth"><small>내 기록</small><b>${best}<em>층</em></b>${best ? `<small>${mmss(st.abyss.ms)}</small>` : ''}</div></div><div class="gtitle still"><h3>끝없는 심연</h3><span>4분 안에 정예를 잡고 더 깊이 내려가요</span></div><p class="t dim c gtxt">시즌 ${st.season.n} 기록 ${st.season.best}층</p><div class="fbtn">${deep(best + 1, `${best + 1}층 도전`, true)}${best ? deep(best, `${best}층 기록 줄이기`) : ''}${best > 5 ? deep(best - 5, `${best - 5}층`) : ''}</div></div>`;
  const p = sheet('gate', '심연 입구', `<div class="tabs"><button type="button" data-g="story" class="${gTab === 'story' ? 'on' : ''}">지역</button><button type="button" data-g="abyss" class="${gTab === 'abyss' ? 'on' : ''}" ${abyssOpen(st) ? '' : 'disabled'}>끝없는 심연${abyssOpen(st) ? '' : ' 🔒'}</button></div>${gTab === 'abyss' && abyssOpen(st) ? abyss : story}`, '', { shut: () => together.roomsOff() }); const box = p.querySelector<HTMLElement>('#rooms'); if (box) together.rooms(box, visit);
  on(p, '[data-g]', (e) => { gTab = e.dataset.g as 'story'; again(); }); on(p, '[data-r]', (e) => { gR = Number(e.dataset.r); again(); }); on(p, '[data-d]', (e) => { gD = Number(e.dataset.d); while (gR && !regionOpen(st, gR, gD)) gR--; again(); });
  on(p, '[data-f]', (e) => go('story', gR, Number(e.dataset.f), gD)); on(p, '[data-a]', (e) => go('abyss', Number(e.dataset.a)));
}

// ── 설정 ──
const keyLine = (): string => `이동 ${moveNames(keysNow())} · 공격 마우스 왼쪽, ${keyOf('atk')} · 스킬 ${(['s1', 's2', 's3', 's4'] as const).map((a) => keyOf(a)).join(' ')} · 물약 ${keyOf('pot')} ${keyOf('mana')} · 말 걸기 ${keyOf('use')} · 메뉴 Esc`;
/** 컴퓨터 키 설정: 칸을 누르고 새 키를 누른다. 다른 동작이 쓰던 키면 서로 바꾼다 (keymap.ts). 설정 창 위에 뜬다 */
function keysWin(note = ''): void {
  const p = pop('<h3>컴퓨터 키 설정</h3><p class="keynote t dim" role="status"></p><div class="keyset"></div><p class="t dim">마우스 왼쪽 공격과 Esc 메뉴는 늘 그대로예요. 거점에서는 마나 물약 키로도 말을 걸어요.</p><div class="row"><button class="btn" type="button" data-base>처음 값으로</button><button class="btn gold" type="button" data-x>닫기</button></div>'); $('.box', p).classList.add('keybox');
  const stop = editKeys($('.keyset', p), $('.keynote', p), KEYMAP, keysNow, (k) => { keepKeys(k); const l = document.querySelector('#keyline'); if (l) l.textContent = keyLine(); }, note);
  on(p, '[data-x]', stop); on(p, '[data-base]', () => { stop(); keepKeys(KEYMAP.base()); $('#keyline').textContent = keyLine(); keysWin('키를 처음 값으로 되돌렸어요'); });
}
export function settings(done: () => void, extra = ''): void {
  const seg = (k: string, l: [string, string][], v: string) => `<div class="tabs" data-seg="${k}">${l.map(([a, b]) => `<button type="button" data-v="${a}" class="${a === v ? 'on' : ''}">${b}</button>`).join('')}</div>`;
  const p = sheet('settings', '설정', `<div class="card"><div class="set">소리<button class="btn sm" type="button" data-snd>소리 설정</button></div><div class="set">진동${seg('vib', [['1', '켜기'], ['0', '끄기']], set.vib ? '1' : '0')}</div><div class="set">화면 흔들림${seg('shake', [['1', '켜기'], ['0', '끄기']], set.shake ? '1' : '0')}</div><div class="set">그래픽${seg('gfx', [['auto', '자동'], ['high', '높음'], ['low', '낮음']], set.gfx)}</div></div>
    <div class="card"><div class="set">같이 하기${seg('room', [['all', '모두'], ['friend', '친구만'], ['solo', '혼자']], set.room)}</div></div>
    <div class="card">${([['hpot', 'potion', '체력 물약 자동', set.hpot], ['mpot', 'mpotion', '마나 물약 자동', set.mpot]] as const).map(([k, i, n, v]) => `<div class="set wr"><span>${gearArt(i)}${n}</span>${seg(k, [['0', '끄기'], ['30', '30%'], ['50', '50%'], ['70', '70%']], String(v))}</div>`).join('')}</div>
    <div class="card"><div style="margin-bottom:8px">자동 줍기</div>${seg('pick', GRADES.slice(0, 5).map((g, i) => [String(i), i ? g.n + '↑' : '모두'] as [string, string]), String(set.pick))}<div class="t dim">이 등급부터는 멀리서도 끌려와요 · 나머지는 곁을 지나가거나 눌러 주워요</div></div>
    <div class="card t"><b>터치 조작</b><br/>화면 왼쪽을 누른 채 끌면 이동 · 공격 단추를 누르고 있으면 연속 공격 · 바닥의 장비와 거점의 사람은 직접 눌러요<br/><br/><b>PC 조작</b><br/><span id="keyline"></span><button class="btn sm" type="button" data-keys style="width:100%;margin-top:10px">컴퓨터 키 설정</button><button class="btn sm" type="button" data-tips style="width:100%;margin-top:10px">처음 안내 다시 보기</button></div>${extra}${document.body.className === 'town' ? '<button class="btn" type="button" data-ro style="width:100%">캐릭터 바꾸기</button>' : ''}`, '', { shut: done });
  // 조작 안내와 한 번씩만 뜨는 안내를 처음부터 다시 (거점 사람들의 이야기 `t<칸>.` 은 그대로 둔다)
  on(p, '[data-tips]', () => { set.tut = 0; set.seen = set.seen.filter((x) => /^t\d+\./.test(x)); saveSet(); toast('안내를 처음부터 다시 보여 드려요'); });
  $('#keyline', p).textContent = keyLine(); on(p, '[data-keys]', () => keysWin());
  on(p, '[data-snd]', () => G.openSound()); on(p, '[data-ro]', () => { shut(); G.roster(); }); on(p, '[data-seg] button', (e) => { const k = (e.parentElement as HTMLElement).dataset.seg, v = e.dataset.v!; if (k === 'shake') set.shake = v === '1'; else if (k === 'vib') { set.vib = v === '1'; buzz(40); } else if (k === 'gfx') { set.gfx = v as 'auto'; toast('다음 판부터 바뀌어요'); } else if (k === 'room') { set.room = v as 'all'; if (document.body.className.includes('fight')) toast('다음 층부터 바뀌어요'); } else if (k === 'hpot' || k === 'mpot') set[k] = Number(v); else set.pick = Number(v); saveSet(); sfx('tap'); settings(done, extra); });
}
