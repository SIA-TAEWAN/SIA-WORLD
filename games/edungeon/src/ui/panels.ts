/** 거점의 창들: 가방 · 대장간 · 상점 · 보관함 · 스킬 · 의뢰 · 층 선택 · 설정 */
import { BOUNTIES, DIFFS, GEM_MAX, GRADES, K, KNIGHTS, OPTS, REGIONS, WEAR, type Core } from '../../../../supabase/functions/_shared/edungeon/data.ts';
import { KINDS, SETS, setKind } from '../../../../supabase/functions/_shared/edungeon/gear.ts';
import { STATS, TREE } from '../../../../supabase/functions/_shared/edungeon/tree.ts';
import { abyssOpen, canWear, knightNeed, sexOf, bountyReward, buyGold, enhanceCost, enhancePct, floorsOpen, gemOutGold, knightOpen, knightOrder, itemName, levelCap, meltDust, nextNode, nodeRank, nodeWhy, pieceOf, nextDayAt, regionOpen, resetGold, sellGold, skillNow, skillPoints, statPoints, statsOf, type Item } from '../../../../supabase/functions/_shared/edungeon/rules.ts';
import { sfx } from '../sfx';
import { gearArt } from './gearart';
import { saveSet, set } from '../settings';
import { G, act, ask, banner, draw, el, face, gain, gemPic, gemText, gemTitle, icon, itemCell, itemColor, itemInfo, knightName, mastLines, mastName, mmss, num, on, pct, pic, pop, setLines, sheet, skillImg, toast, unpop } from './core';

const purse = (): string => `<span class="chip">${icon('coin')}${num(G.st.gold)}</span><span class="chip">${draw('dust')}${num(G.st.dust)}</span>`;
const sortBag = (l: Item[]): Item[] => [...l].sort((a, b) => b.g - a.g || b.k - a.k || b.l - a.l || a.s.localeCompare(b.s));
const find = (id: number): Item | undefined => G.st.bag.find((x) => x.id === id) ?? Object.values(G.st.eq).find((x) => x.id === id) ?? G.st.stash.find((x) => x.id === id);

// ── 가방 · 장비 ──
let bagTab: 'bag' | 'stat' | 'set' = 'bag';
export function bag(): void {
  const st = G.st, s = statsOf(st), wear = WEAR.map((w) => itemCell(st.eq[w.key], { id: `data-e="${w.key}"`, slot: w.slot })).join('');
  const line = (n: string, v: string) => `<span>${n}<b>${v}</b></span>`;
  const gems = Object.entries(st.gems).sort(), sp = statPoints(st), mine = st.stat[st.knight];
  const own = new Set([...st.bag, ...st.stash, ...Object.values(st.eq)].filter(pieceOf).map((x) => `${x.k}.${x.s}`)), wornSet = new Set(Object.values(st.eq).filter(pieceOf).map((x) => `${x.k}.${x.s}`));
  const p = sheet('bag', '가방', `
    <div class="card"><div class="row" style="align-items:center;margin-bottom:10px"><span class="face">${face()}<b>${st.lv}</b></span><div class="grow">${knightName(st.knight)}<br/><span class="dim t">${KNIGHTS[st.knight].role}</span></div><div class="c"><span class="dim t">전투력</span><br/><span class="pw">${num(s.power)}</span></div></div><div class="wear">${wear}</div><button class="mast" type="button" data-mast><span>${mastName()}</span><i>${[0, 1, 2, 3, 4].map((i) => `<u class="${i < s.mast ? 'on' : ''}"></u>`).join('')}</i><b class="${s.mast === 5 ? 'good' : ''}">${s.mast}/5</b></button></div>
    <div class="tabs"><button type="button" data-t="bag" class="${bagTab === 'bag' ? 'on' : ''}">장비 ${st.bag.length}/${K.bag}</button><button type="button" data-t="stat" class="${bagTab === 'stat' ? 'on' : ''}">능력치${sp ? '<i class="dot in"></i>' : ''}</button><button type="button" data-t="set" class="${bagTab === 'set' ? 'on' : ''}">세트</button></div>
    ${bagTab === 'bag' ? `<div class="grid">${sortBag(st.bag).map((x) => itemCell(x, { id: `data-i="${x.id}"`, up: true })).join('')}</div>${st.bag.length ? '' : '<p class="c dim">던전에서 장비를 주워 오세요</p>'}`
      : bagTab === 'set' ? SETS.map((x, k) => { const n = s.sets[k], P = Object.entries(x.piece) as [Item['s'], [string, number]][]; return `<div class="card${n >= x.fx[0].n ? ' lit' : ''}"><div class="row" style="align-items:baseline;margin:0 0 8px"><span class="setn grow">${x.n}</span><span class="dim t">${x.from}</span></div><div class="pcs">${P.map(([slot, [name]]) => `<div class="${wornSet.has(`${k}.${slot}`) ? 'worn' : own.has(`${k}.${slot}`) ? 'own' : ''}"><span>${gearArt(kindPic(k, slot), k)}</span>${name}</div>`).join('')}</div>${setLines(k, n)}</div>`; }).join('')
      : `<div class="card"><p class="c" style="margin:0 0 8px">남은 포인트 <span class="pw">${sp}</span></p>${STATS.map((x, i) => `<div class="srow"><span class="sic">${draw('st' + i)}</span><b>${x.n} <span class="goldc">${mine[i]}</span></b><span class="t grow">${x.v.map(([o, v]) => `${OPTS[o].n} <span class="good">+${pct(v * mine[i])}</span>`).join('<br/>')}</span><button class="btn gold sm" type="button" data-p="${i}" ${sp ? '' : 'disabled'} aria-label="${x.n} 올리기">＋</button><button class="btn sm" type="button" data-p10="${i}" ${sp >= 10 ? '' : 'disabled'} aria-label="${x.n} 10 올리기">＋10</button></div>`).join('')}</div>
        <div class="card stat">${line('공격력', num(s.atk))}${line('체력', num(s.hp))}${line('치명타 확률', s.crit + '%')}${line('치명타 피해', '+' + s.cdmg + '%')}${line('이동 속도', s.speed.toFixed(1))}${line('공격 속도', '×' + s.aspd.toFixed(2))}${line('스킬 피해', '+' + s.skill + '%')}${line('재사용 감소', s.cdr + '%')}${line('상태 이상 시간', '+' + s.status + '%')}${line('받는 피해 감소', s.dr + '%')}${line('스킬 범위', '+' + s.area + '%')}${line('마력 회복', '+' + s.mana + '%')}${line('골드 획득', '+' + s.gold + '%')}</div>
        <div class="card">${gems.length ? `<div class="grid">${gems.map(([k, n]) => `<button type="button" class="it" data-g="${k}" aria-label="${gemTitle(k)}">${gemPic(k)}<em>${k.slice(-1)}단계</em><u>${n}</u></button>`).join('')}</div>` : '<div class="c dim">보석은 정예와 보스가 떨어뜨려요</div>'}</div>`}`,
    bagTab === 'bag' ? `<button class="btn" type="button" data-best>좋은 장비 끼우기</button><button class="btn" type="button" data-melt ${st.bag.some((x) => !x.x) ? '' : 'disabled'}>한 번에 분해</button>` : bagTab === 'stat' ? `<button class="btn" type="button" data-sr ${mine.some((x) => x) ? '' : 'disabled'}>초기화</button><button class="btn gold" type="button" data-sa ${sp ? '' : 'disabled'}>추천대로 찍기</button>` : '', { right: purse() });
  const put = (i: number, n: number) => void act('stat', i, n).then((r) => { if (r) { sfx('promote'); bag(); } });
  on(p, '[data-p]', (e) => put(Number(e.dataset.p), 1)); on(p, '[data-p10]', (e) => put(Number(e.dataset.p10), 10)); on(p, '[data-sa]', () => void act('statAuto').then((r) => { if (r) { sfx('promote'); bag(); } }));
  on(p, '[data-sr]', () => ask('능력치 초기화', `${num(resetGold(G.st))}골드가 들어요.`, '초기화', () => void act('statReset').then((r) => { if (r) { sfx('claim'); bag(); } })));
  on(p, '[data-t]', (e) => { bagTab = e.dataset.t as 'bag'; bag(); }); on(p, '[data-i]', (e) => detail(Number(e.dataset.i), bag)); on(p, '[data-e]', (e) => { const it = G.st.eq[e.dataset.e!]; if (it) detail(it.id, bag, e.dataset.e); else toast('빈 칸이에요'); });
  on(p, '[data-g]', (e) => { const k = e.dataset.g!, n = G.st.gems[k], lv = Number(k.slice(-1)), q = pop(`<h3>${gemTitle(k)}</h3><p class="c">${gemText(k)}</p><p class="c t dim">홈이 있는 장비를 눌러 넣어요</p><div class="row"><button class="btn" type="button" data-x>닫기</button><button class="btn gold" type="button" data-up ${n >= 3 && lv < GEM_MAX ? '' : 'disabled'}>3개 합치기</button></div>`); on(q, '[data-up]', () => void act('gemUp', k).then((r) => { if (r) { sfx('promote'); unpop(); bag(); toast(gemTitle(String(r.gem)) + ' 완성!'); } })); });
  on(p, '[data-mast]', () => pop(`<h3>${mastName()} ${s.mast}/5</h3><p class="c t">투구 · 갑옷 · 장갑 · 허리띠 · 신발</p>${mastLines(s.mast)}<div class="row"><button class="btn quiet" type="button" data-x>닫기</button></div>`));
  on(p, '[data-best]', () => void best()); on(p, '[data-melt]', meltMany);
}
const kindPic = (k: number, s: Item['s']): string => KINDS[s][setKind(k, s, G.st.knight)].pic;
export async function best(): Promise<void> {
  let n = 0;
  for (let i = 0; i < 24; i++) { const b = G.st.bag.map((it) => ({ it, ...gain(it) })).sort((x, y) => y.d - x.d)[0]; if (!b || b.d <= 0) break; if (!(await act('equip', b.it.id, b.key))) break; n++; }
  if (n) sfx('equip'); toast(n ? `${n}개를 끼웠어요` : '이미 가장 좋은 장비예요'); bag();
}
function meltMany(): void {
  let up = 1;
  const show = () => {
    const l = G.st.bag.filter((x) => x.g <= up && !x.x && gain(x).d <= 0 && (x.g < 2 || canWear(G.st, x))), d = l.reduce((a, x) => a + meltDust(x), 0);
    const p = pop(`<h3>한 번에 분해</h3><div class="tabs">${GRADES.slice(0, 4).map((g, i) => `<button type="button" data-u="${i}" class="${i === up ? 'on' : ''}" style="color:${g.c}">${g.n}</button>`).join('')}</div><p class="t c">${GRADES[up].n} 등급까지 <b class="goldc">${l.length}개</b> → 강화 조각 <b class="goldc">${num(d)}</b><br/><span class="dim">더 센 장비와 잠근 장비는 남겨요</span></p><div class="row"><button class="btn" type="button" data-x>취소</button><button class="btn gold" type="button" data-y ${l.length ? '' : 'disabled'}>분해</button></div>`);
    on(p, '[data-u]', (e) => { up = Number(e.dataset.u); show(); }); on(p, '[data-y]', () => void act('melt', l.map((x) => x.id)).then((r) => { if (r) { sfx('sell'); unpop(); bag(); toast(`강화 조각 +${num(Number(r.dust))}`); } }));
  };
  show();
}
/** 장비 하나: 비교 · 끼우기 · 강화 · 보석 · 잠금 · 분해 */
export function detail(id: number, back: () => void, worn?: string): void {
  const it = find(id); if (!it) { unpop(); return; }
  const g = worn ? null : gain(it), old = g ? G.st.eq[g.key] : null, c = enhanceCost(it), re = () => { back(); detail(id, back, worn); };
  const ok = canWear(G.st, it), p = pop(`${itemInfo(it)}${!ok ? `<p class="c bad">${knightName(KINDS.weapon[it.b!].who!)}만 쓸 수 있어요</p>` : g ? `<p class="c">전투력 <b class="${g.d > 0 ? 'good' : g.d < 0 ? 'bad' : 'dim'}">${g.d > 0 ? '▲' : g.d < 0 ? '▼' : ''} ${num(Math.abs(g.d))}</b>${old ? ` <span class="dim t">(지금: <span style="color:${itemColor(old)}">${itemName(old)}${old.e ? ' +' + old.e : ''}</span>)</span>` : ''}</p>` : ''}
    ${it.j.length ? `<div class="row">${it.j.map((j, i) => `<button class="btn sm" type="button" data-j="${i}">${j ? '보석 빼기' : '보석 넣기'}</button>`).join('')}</div>` : ''}
    <div class="row"><button class="btn" type="button" data-enh ${it.e >= K.maxEnh ? 'disabled' : ''}>${it.e >= K.maxEnh ? '강화 끝' : `강화 ${enhancePct(it.e)}%`}</button><button class="btn" type="button" data-lock>${it.x ? '잠금 풀기' : '잠그기'}</button></div>
    ${it.e < K.maxEnh ? `<p class="t c dim" style="margin:6px 0 0">골드 <span class="${G.st.gold < c.gold ? 'bad' : ''}">${num(c.gold)}</span> · 조각 <span class="${G.st.dust < c.dust ? 'bad' : ''}">${num(c.dust)}</span></p>` : ''}
    <div class="row">${worn ? '<button class="btn" type="button" data-off>빼기</button>' : `<button class="btn" type="button" data-melt1 ${it.x ? 'disabled' : ''}>분해 +${meltDust(it)}</button><button class="btn gold" type="button" data-on ${ok ? '' : 'disabled'}>끼우기</button>`}</div><div class="row"><button class="btn quiet" type="button" data-x>닫기</button></div>`);
  on(p, '[data-on]', () => void act('equip', id, g!.key).then((r) => { if (r) { sfx('equip'); unpop(); back(); } })); on(p, '[data-off]', () => void act('unequip', worn).then((r) => { if (r) { sfx('equip'); unpop(); back(); } }));
  on(p, '[data-lock]', () => void act('lock', id).then((r) => r && re())); on(p, '[data-melt1]', () => void act('melt', [id]).then((r) => { if (r) { sfx('sell'); unpop(); back(); toast(`강화 조각 +${num(Number(r.dust))}`); } }));
  on(p, '[data-enh]', () => void act('enhance', id).then((r) => { if (!r) return; if (r.ok) sfx('enhance'); else sfx('ui_deny'); toast(r.ok ? '강화 성공!' : '실패했지만 장비는 그대로예요'); re(); }));
  on(p, '[data-j]', (e) => { const i = Number(e.dataset.j); if (it.j[i]) ask('보석 빼기', `골드 ${num(gemOutGold(G.st))}이 들어요`, '빼기', () => void act('gem', id, i, null).then((r) => r && re())); else gemPick(id, i, re); });
}
function gemPick(id: number, i: number, done: () => void): void {
  const l = Object.keys(G.st.gems).sort((a, b) => Number(b.slice(-1)) - Number(a.slice(-1)));
  const p = pop(`<h3>보석 넣기</h3>${l.length ? l.map((k) => `<button class="btn" type="button" data-k="${k}" style="width:100%;margin-bottom:6px;justify-content:flex-start"><span style="width:26px;height:26px">${gemPic(k)}</span>${gemTitle(k)}<span class="grow"></span><span class="good">${gemText(k)}</span></button>`).join('') : '<p class="c dim">가진 보석이 없어요</p>'}<div class="row"><button class="btn quiet" type="button" data-b>돌아가기</button></div>`);
  on(p, '[data-b]', done); on(p, '[data-k]', (e) => void act('gem', id, i, e.dataset.k).then((r) => { if (r) { sfx('equip'); done(); } }));
}

// ── 대장장이 · 상인 · 보관함 ──
export function smith(): void {
  const st = G.st, p = sheet('smith', '대장장이', `${banner('smith', '어떤 장비를 강화할까?<small>실패해도 장비는 그대로예요</small>')}<div class="grid">${WEAR.map((w) => itemCell(st.eq[w.key], { id: `data-e="${w.key}"`, slot: w.slot })).join('')}</div>`, '', { right: purse() });
  on(p, '[data-e]', (e) => { const it = G.st.eq[e.dataset.e!]; if (it) detail(it.id, smith, e.dataset.e); else toast('빈 칸이에요'); });
}
let shopTab: 'buy' | 'sell' = 'buy';
export function shop(): void {
  const st = G.st, left = nextDayAt(G.api.now()) - G.api.now(), sellable = sortBag(st.bag).filter((x) => !x.x);
  const p = sheet('shop', '상인', `${banner('shop', `좋은 물건 들어왔어!<small>새 물건까지 ${Math.floor(left / 3_600_000)}시간 ${Math.floor((left % 3_600_000) / 60_000)}분</small>`, '#6fce8a')}<div class="tabs"><button type="button" data-t="buy" class="${shopTab === 'buy' ? 'on' : ''}">사기</button><button type="button" data-t="sell" class="${shopTab === 'sell' ? 'on' : ''}">팔기</button></div>
    ${shopTab === 'buy' ? `${st.shop.items.map((it, i) => (it ? `<div class="card row" style="align-items:center">${itemCell(it, { big: true, up: true, id: `data-v="${i}"` })}<div class="grow"><span style="color:${itemColor(it)}">${itemName(it)}</span><br/><span class="dim t">${GRADES[it.g].n}</span></div><button class="btn gold sm" type="button" data-b="${i}">${icon('coin').replace('/>', 'width="18" height="18"/>')}${num(buyGold(it))}</button></div>` : '')).join('') || '<p class="c dim">오늘 물건은 다 팔렸어요</p>'}`
      : sellable.length ? `<div class="grid">${sellable.map((x) => itemCell(x, { id: `data-s="${x.id}"`, up: true })).join('')}</div>` : '<p class="c dim">팔 장비가 없어요</p>'}`, '', { right: purse() });
  on(p, '[data-t]', (e) => { shopTab = e.dataset.t as 'buy'; shop(); }); on(p, '[data-b]', (e) => void act('buy', Number(e.dataset.b)).then((r) => { if (r) { sfx('buy'); shop(); toast('가방에 넣었어요'); } }));
  on(p, '[data-v]', (e) => { const it = G.st.shop.items[Number(e.dataset.v)]; if (it) { const d = gain(it).d; pop(`${itemInfo(it)}${canWear(G.st, it) ? `<p class="c">전투력 <b class="${d > 0 ? 'good' : 'bad'}">${d > 0 ? '▲' : '▼'} ${num(Math.abs(d))}</b></p>` : ''}<div class="row"><button class="btn quiet" type="button" data-x>닫기</button></div>`); } });
  on(p, '[data-s]', (e) => { const it = find(Number(e.dataset.s)); if (!it) return; const q = pop(`${itemInfo(it)}<div class="row"><button class="btn quiet" type="button" data-x>닫기</button><button class="btn gold" type="button" data-y>${num(sellGold(it))}골드에 팔기</button></div>`); on(q, '[data-y]', () => void act('sell', [it.id]).then((r) => { if (r) { sfx('coin'); unpop(); shop(); } })); });
}
export function stash(): void {
  const st = G.st, p = sheet('stash', '보관함', `${banner('stash', '장비를 누르면 옮겨요', '#ffc84a')}<div class="card"><p class="c" style="margin:0 0 8px">보관함 ${st.stash.length}/${K.stash}</p><div class="grid">${sortBag(st.stash).map((x) => itemCell(x, { id: `data-o="${x.id}"` })).join('')}</div>${st.stash.length ? '' : '<p class="c dim">비어 있어요</p>'}</div><div class="card"><p class="c" style="margin:0 0 8px">가방 ${st.bag.length}/${K.bag}</p><div class="grid">${sortBag(st.bag).map((x) => itemCell(x, { id: `data-i="${x.id}"`, up: true })).join('')}</div>${st.bag.length ? '' : '<p class="c dim">비어 있어요</p>'}</div>`);
  on(p, '[data-o]', (e) => void act('stash', Number(e.dataset.o), false).then((r) => { if (r) { sfx('tap'); stash(); } })); on(p, '[data-i]', (e) => void act('stash', Number(e.dataset.i), true).then((r) => { if (r) { sfx('tap'); stash(); } }));
}

// ── 스킬 트리 · 기사 ──
const needText = (i: number): string => { const [d, g] = knightNeed(i); return `${d ? DIFFS[d].name + ' ' : ''}${g + 1}지역 보스`; };
let sel = 3;
const EFF: Record<string, string> = { atk: 'st0', hp: 'st1', crit: 'st2', skill: 'st3' };
const CW = 68, CH = 96, NX = (x: number) => 34 + x * CW, NY = (y: number) => 32 + y * CH;
export function skills(): void {
  const st = G.st, k = KNIGHTS[st.knight], T = TREE[st.knight], pt = skillPoints(st), area = statsOf(st).area, cdr = statsOf(st).cdr;
  // 선: 앞 노드에서 내려와 옆으로 갈라진다. 켜진 길은 금색
  const wire = T.map((o, i) => { if (!o.need) return ''; const f = T[o.need[0]], met = nodeRank(st, o.need[0]) >= o.need[1], y = NY(o.y) - 37; return `<path class="${nodeRank(st, i) ? 'on' : met ? 'met' : ''}" d="M${NX(f.x)} ${NY(f.y)}V${y}H${NX(o.x)}V${NY(o.y)}"/>`; });
  const node = (i: number) => { const o = T[i], n = nodeRank(st, i), why = nodeWhy(st, i), dead = why === 'chosen';
    const art = o.i >= 0 ? `<img alt="" src="${skillImg(k.skills[o.i].id)}" />` : o.key ? draw('key') : draw(EFF[o.o![0]] ?? 'op_' + o.o![0]);
    return `<button type="button" data-n="${i}" class="nd ${o.kind} ${n ? 'on' : ''} ${!why ? 'can' : ''} ${dead ? 'dead' : ''} ${sel === i ? 'sel' : ''} ${o.kind === 'mod' ? 'm' + o.j : ''}" style="left:${NX(o.x)}px;top:${NY(o.y)}px" aria-label="${o.n} ${n}/${o.max}">${art}<b>${st.lv < o.lv ? `Lv${o.lv}` : `${n}/${o.max}`}</b><small>${o.n}</small></button>`; };
  const o = T[sel], n = nodeRank(st, sel), why = nodeWhy(st, sel);
  const val = (r: number): string => { if (o.kind !== 'skill') return o.o ? `${OPTS[o.o[0]].n} +${pct(o.o[1] * r)}` : ''; const s = skillNow(st, o.i, area, r); return `피해 ${Math.round(s.m * 100)}%${s.hits > 1 ? ` × ${s.hits}` : ''}`; };
  const extra = o.kind === 'skill' && o.i ? ` · ${(skillNow(st, o.i, area).cd * (1 - cdr / 100)).toFixed(1)}초 · 마력 ${k.skills[o.i].mp}` : '';
  const block = why === 'level low' ? `${o.lv}레벨부터` : why === 'need node' ? `${T[o.need![0]].n} ${o.need![1]}등급이 먼저` : why === 'chosen' ? 'A와 B 중 하나만' : '';
  const p = sheet('skills', '스킬', `<div class="kn" style="margin-bottom:10px">${knightOrder(st).map((e, i) => `<button type="button" data-k="${e}" class="${e === st.knight ? 'on' : ''}" ${knightOpen(st, e) ? '' : 'disabled'}>${face(e)}<span>${knightName(e)}${knightOpen(st, e) ? '' : `<small class="dim">${needText(i)}</small>`}</span></button>`).join('')}</div>
    <div class="tabs">${(['m', 'f'] as const).map((s) => `<button type="button" data-sex="${s}" class="${sexOf(st) === s ? 'on' : ''}">${s === 'm' ? '남자' : '여자'}</button>`).join('')}</div>
    <div class="ptbar">남은 포인트 <span class="pw">${pt}</span></div>
    <div class="tree"><svg viewBox="0 0 340 480" aria-hidden="true">${wire.join('')}</svg>${T.map((_, i) => node(i)).join('')}</div>`,
    `<div class="nfoot"><div class="row" style="align-items:center;margin:0"><div class="grow"><b class="goldc">${o.n}</b> <span class="dim">${n}/${o.max}</span><div class="t">${o.kind === 'passive' ? '' : o.d}</div>${o.kind === 'skill' || o.o ? `<div class="t">${n ? val(n) : ''}${n && n < o.max ? ' → ' : ''}${n < o.max ? `<span class="good">${val(n + 1)}</span>` : ''}${extra}</div>` : ''}${block ? `<div class="t bad">${block}</div>` : ''}</div>
      <button class="btn gold" type="button" data-s ${why ? 'disabled' : ''} aria-label="${o.n} 올리기">＋</button>${o.max >= 10 ? `<button class="btn" type="button" data-s5 ${nodeWhy(st, sel, 5) ? 'disabled' : ''} aria-label="${o.n} 5 올리기">＋5</button>` : ''}</div>
      <div class="row"><button class="btn" type="button" data-r ${st.tree[st.knight].some((x) => x) ? '' : 'disabled'}>초기화</button><button class="btn" type="button" data-a ${nextNode(st) >= 0 ? '' : 'disabled'}>추천대로 찍기</button></div></div>`, { right: purse() });
  const done = (r: unknown) => { if (r) { sfx('promote'); skills(); } };
  on(p, '[data-sex]', (e) => void act('knight', st.knight, e.dataset.sex).then((r) => { if (r) { sfx('equip'); skills(); } }));
  on(p, '[data-n]', (e) => { sel = Number(e.dataset.n); sfx('tap'); skills(); });
  on(p, '[data-s]', () => void act('skill', sel, 1).then(done)); on(p, '[data-s5]', () => void act('skill', sel, 5).then(done)); on(p, '[data-a]', () => void act('skillAuto').then(done));
  on(p, '[data-r]', () => ask('스킬 초기화', `${num(resetGold(G.st))}골드가 들어요.`, '초기화', () => void act('skillReset').then((r) => { if (r) { sfx('claim'); skills(); } })));
  on(p, '[data-k]', (e) => void act('knight', e.dataset.k).then((r) => { if (r) { sfx('equip'); skills(); } }));
}
export function bounties(): void {
  const st = G.st, w = bountyReward(st), left = nextDayAt(G.api.now()) - G.api.now();
  const p = sheet('bounty', '의뢰', `${banner('bounty', `오늘의 의뢰<small>새 의뢰까지 ${Math.floor(left / 3_600_000)}시간 ${Math.floor((left % 3_600_000) / 60_000)}분</small>`, '#e8b06a')}${st.bounty.ids.map((b, i) => { const q = BOUNTIES[b], n = st.bounty.n[i], ok = n >= q.goal; return `<div class="card"><div class="row" style="align-items:center;margin:0"><span class="qi">${draw(q.id)}</span><div class="grow">${q.n}<div class="bar" style="margin:7px 0 0"><i style="transform:scaleX(${Math.min(1, n / q.goal)});background:var(--gold)"></i><span>${n}/${q.goal}</span></div></div><button class="btn gold sm" type="button" data-b="${i}" ${ok && !st.bounty.got[i] ? '' : 'disabled'}>${st.bounty.got[i] ? '완료' : '받기'}</button></div></div>`; }).join('')}<div class="card c"><div class="dim t" style="margin-bottom:8px">의뢰 하나마다</div><span class="chip">${icon('coin')}${num(w.gold)}</span> <span class="chip">${draw('dust')}${num(w.dust)}</span> <span class="chip">${gemPic('fire1')}1</span></div>`);
  on(p, '[data-b]', (e) => void act('bounty', Number(e.dataset.b)).then((r) => { if (r) { sfx('claim'); bounties(); toast(`골드 +${num(Number(r.gold))} · ${gemTitle(String(r.gem))}`); } }));
}

// ── 층 선택 ──
const RC: Record<Core, [string, string]> = { fire: ['#ff8a3a', '#4a2018'], water: ['#5fc4ff', '#163650'], wind: ['#a8f0d0', '#2a4258'], earth: ['#ffcf6a', '#453620'] };
let gTab: 'story' | 'abyss' = 'story', gR = -1, gD = 0;
export function gate(go: (mode: 'story' | 'abyss', a: number, b?: number, c?: number) => void): void {
  const st = G.st;
  if (gR < 0 || !regionOpen(st, gR, gD)) { gD = 0; gR = 0; while (gR < 3 && regionOpen(st, gR + 1, 0) && st.cleared[0][gR] >= K.floors) gR++; }
  const R = REGIONS[gR], open = floorsOpen(st, gR, gD), c = st.cleared[gD][gR], [rc, rb] = RC[R.elem], base = 1 + gR * 10 + DIFFS[gD].lv, best = st.abyss.best;
  const again = () => gate(go);
  const story = `<div class="tabs">${REGIONS.map((x, i) => `<button type="button" data-r="${i}" class="${i === gR ? 'on' : ''}" ${regionOpen(st, i, 0) ? '' : 'disabled'} aria-label="${x.name}"><span style="display:inline-block;width:22px;height:22px;vertical-align:middle">${el(x.elem).replace('/>', 'width="22" height="22"/>')}</span></button>`).join('')}</div>
    <div class="reg" style="--rc:${rc};--rb:${rb}"><div class="rpic">${pic('boss-' + gR)}</div><h3>${R.name}</h3><div class="t dim">${c >= K.floors ? R.outro : R.intro}</div><div class="fls">${Array.from({ length: K.floors }, (_, i) => `<i class="${i < c ? 'on' : ''}"></i>`).join('')}</div>
    <div class="tabs">${DIFFS.map((d, i) => `<button type="button" data-d="${i}" class="${i === gD ? 'on' : ''}" ${regionOpen(st, gR, i) ? '' : 'disabled'}>${d.name}</button>`).join('')}</div>
    <div class="fbtn">${[...open].reverse().map((f) => `<button type="button" class="btn ${f === Math.min(K.floors, c + 1) ? 'gold' : ''}" data-f="${f}"><span>${f}층${f === K.floors ? ` · ${R.boss}` : ''}</span><span style="font-size:14px">${base + f - 1}레벨</span></button>`).join('')}</div></div>
    ${c < K.floors ? '' : `<p class="t c dim">${levelCap(st)}레벨까지 오를 수 있어요</p>`}`;
  const abyss = `<div class="reg" style="--rc:#c58bff;--rb:#2c1c44"><div class="rpic">${pic('gate')}</div><h3>끝없는 심연</h3><div class="t dim">4분 안에 정예를 잡고 더 깊이 내려가요</div><p class="c">내 기록 <span class="pw">${best}층</span>${best ? ` <span class="dim">${mmss(st.abyss.ms)}</span>` : ''}</p><div class="fbtn"><button class="btn gold" type="button" data-a="${best + 1}"><span>${best + 1}층 도전</span><span style="font-size:14px">${10 + (best + 1) * 2}레벨</span></button>${best ? `<button class="btn" type="button" data-a="${best}"><span>${best}층 기록 줄이기</span><span style="font-size:14px">${10 + best * 2}레벨</span></button>` : ''}${best > 5 ? `<button class="btn" type="button" data-a="${best - 5}"><span>${best - 5}층</span><span style="font-size:14px">${10 + (best - 5) * 2}레벨</span></button>` : ''}</div></div>`;
  const p = sheet('gate', '심연 입구', `<div class="tabs"><button type="button" data-g="story" class="${gTab === 'story' ? 'on' : ''}">지역</button><button type="button" data-g="abyss" class="${gTab === 'abyss' ? 'on' : ''}" ${abyssOpen(st) ? '' : 'disabled'}>끝없는 심연${abyssOpen(st) ? '' : ' 🔒'}</button></div>${gTab === 'abyss' && abyssOpen(st) ? abyss : story}`);
  on(p, '[data-g]', (e) => { gTab = e.dataset.g as 'story'; again(); }); on(p, '[data-r]', (e) => { gR = Number(e.dataset.r); if (!regionOpen(st, gR, gD)) gD = 0; again(); }); on(p, '[data-d]', (e) => { gD = Number(e.dataset.d); again(); });
  on(p, '[data-f]', (e) => go('story', gR, Number(e.dataset.f), gD)); on(p, '[data-a]', (e) => go('abyss', Number(e.dataset.a)));
}

// ── 설정 ──
export function settings(done: () => void, extra = ''): void {
  const seg = (k: string, l: [string, string][], v: string) => `<div class="tabs" data-seg="${k}">${l.map(([a, b]) => `<button type="button" data-v="${a}" class="${a === v ? 'on' : ''}">${b}</button>`).join('')}</div>`;
  const p = sheet('settings', '설정', `<div class="card"><div class="set">소리<button class="btn sm" type="button" data-snd>소리 설정</button></div><div class="set">화면 흔들림${seg('shake', [['1', '켜기'], ['0', '끄기']], set.shake ? '1' : '0')}</div><div class="set">그래픽${seg('gfx', [['auto', '자동'], ['high', '높음'], ['low', '낮음']], set.gfx)}</div></div>
    <div class="card"><div style="margin-bottom:8px">자동 줍기</div>${seg('pick', GRADES.map((g, i) => [String(i), i ? g.n + '↑' : '모두'] as [string, string]), String(set.pick))}<div class="t dim">나머지는 바닥에서 눌러 주워요</div></div>
    <div class="card t"><b>PC 조작</b><br/>이동 W A S D · 공격 마우스 왼쪽 · 스킬 1 2 3 · 물약 Q · 메뉴 Esc</div>${extra}`, '', { shut: done });
  on(p, '[data-snd]', () => G.openSound()); on(p, '[data-seg] button', (e) => { const k = (e.parentElement as HTMLElement).dataset.seg, v = e.dataset.v!; if (k === 'shake') set.shake = v === '1'; else if (k === 'gfx') { set.gfx = v as 'auto'; toast('다음 판부터 바뀌어요'); } else set.pick = Number(v); saveSet(); sfx('tap'); settings(done, extra); });
}
