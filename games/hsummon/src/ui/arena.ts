/**
 * 아레나 화면 (PRD '아레나'): 모험의 네 번째 탭. 규칙 · 숫자는 supabase/functions/_shared/hsummon/arena.ts.
 * 한 화면에 한 가지: 탭에는 내 티어 · 입장권 · 상대 셋만 두고, 방어 팀 · 상점 · 순위 · 기록은 창으로 연다.
 */
import { CHAR, HS_RULES, K, frontRank, powerOf } from '../../../../supabase/functions/_shared/hsummon/data.ts';
import {
  AR, AR_SHOP, arDelta, arOpen, arRefreshLeft, arTickets, defUnits, isWeak, shopBought, teamPower, tierOf, weekReward, type ArReplay, type Opp, type ShopItem,
} from '../../../../supabase/functions/_shared/hsummon/arena.ts';
import { charOf, specOf, teamSpecs, type Reward } from '../../../../supabase/functions/_shared/hsummon/rules.ts';
import { $, CUR, G, call, charCard, closePop, confirmPop, cur, esc, gotToast, ic, icon, num, onSeg, ownCard, pop, rewardHtml, rewardTiles, seg, showToast, title } from './core';
import { bgOf, faceOf } from '../battle/looks';
import { fight, watchReplay } from './fight';
import { bigText, confetti } from './fx';
import { COIN_ART, tierArt } from './arena-art';

const lockIc = (): string => `<img class="lockic" alt="잠김" src="${icon('lock')}" />`;
const tb = (t: number, cls = ''): string => `<img class="tb ${cls}" alt="${AR.tiers[t].n}" src="${tierArt(t)}" />`;
/** 아레나 코인 n개 */
const ac = (n: number | string): string => `<span class="cv acv"><img alt="아레나 코인" src="${COIN_ART}" />${typeof n === 'number' ? num(n) : n}</span>`;
const myPower = (): number => teamPower(teamSpecs(G.s));
const faces = (team: { c: string; st?: number }[]): string => `<span class="arfaces">${team.map((x) => (CHAR[x.c] ? `<img alt="${CHAR[x.c].name}" src="${faceOf(x.c, Math.min(x.st ?? 1, 4))}" />` : '')).join('')}</span>`;
const signed = (n: number): string => (n > 0 ? '+' + n : String(n));
/** 다음 티어까지: [채운 %, 남은 점수] (마스터면 [100, 0]) */
function toNext(r: number): [number, number] {
  const t = tierOf(r);
  if (t >= AR.tiers.length - 1) return [100, 0];
  const lo = AR.tiers[t].min, hi = AR.tiers[t + 1].min;
  // 브론즈는 0점부터라 막대가 늘 가득해 보인다 → 시작 점수 아래 200점부터 그린다
  const from = t === 0 ? Math.min(lo + 800, r) : lo;
  return [Math.round(((r - from) * 100) / Math.max(1, hi - from)), hi - r];
}

/** 탭에 들어올 때: 서버에서 지금 점수 · 방어 기록을 받아 오고, 상대 목록이 낡았으면 새로 받는다 */
export function arenaEnter(): void {
  if (arOpen(G.s) && G.s.ar.on && !G.busy) void call('arFind', [], true);
}

export function drawArena(v: HTMLElement, tabs: string): void {
  const s = G.s, a = s.ar;
  const hero = (t: number, line: string): string => `<div class="hero arhero" style="background-image:url('${bgOf('tower', 1).far}')">${tb(t)}<b>아레나</b><span class="floor">${line}</span></div>`;
  if (!arOpen(s)) {
    v.innerHTML = `${tabs}${hero(0, '다른 소환사의 팀과 겨뤄요')}<p class="locknote">${lockIc()}2-10 클리어 뒤 열려요</p><button class="btn gold big" type="button" disabled>입장</button>`;
    return;
  }
  if (!a.on) {
    v.innerHTML = `${tabs}${hero(0, '다른 소환사의 팀과 겨뤄요')}
      <ul class="helpl arintro"><li>${ic('power')}<span>상대의 <b>방어 팀</b>과 싸워 점수를 올려요 · 상대는 자동으로 움직여요</span></li>
        <li>${ic('def')}<span>내 <b>방어 팀</b>도 다른 소환사의 도전을 받아요 (처음에는 지금 팀)</span></li>
        <li><img class="ic" alt="" src="${COIN_ART}" /><span>이기면 <b>아레나 코인</b> · 매주 월요일 티어 보상</span></li></ul>
      <button class="btn gold big" type="button" id="arIn">입장</button>`;
    $('#arIn', v).onclick = async () => { if (await call('arFind')) { G.d.sfx('button'); defPop(true); } };
    return;
  }
  const t = tierOf(a.r);
  const [pct, left] = toNext(a.r);
  const tix = arTickets(s);
  const max = AR.free + a.bought;
  const stale = !a.opp.length || a.od !== a.day || a.opp.every((o) => o.done);
  const mine = myPower();
  // 금색 버튼은 하나: 아직 안 싸운 상대 가운데 비슷한 점수(가운데)부터
  const gold = [1, 0, 2].find((i) => a.opp[i] && !a.opp[i].done) ?? -1;
  const opps = stale ? '' : a.opp.map((o, i) => {
    const d = arDelta(a.r, o.r, isWeak(o));
    const side = o.done
      ? `<span class="arstamp ${o.done === 1 ? 'win' : 'lose'}">${o.done === 1 ? '승리' : '패배'}</span>`
      : `<button class="btn${i === gold ? ' gold' : ''}" type="button" data-go="${i}"><span>도전</span><small>+${d.win}</small></button>`;
    return `<div class="plate aropp${o.done ? ' done' : ''}">${tb(tierOf(o.r), 'tbs')}
      <span class="who"><b>${esc(o.n)}</b><small>${num(o.r)}점 <span class="${o.pw > mine ? 'down' : 'up'}">${ic('power', '전투력')}${num(o.pw)}</span>${o.bot ? '<em class="arbot">연습 상대</em>' : ''}</small>${faces(o.team)}</span>${side}</div>`;
  }).join('');
  const unseen = a.log.some((x) => x.i > a.seen);
  const week = AR.week.map((x, i) => {
    const done = a.wg.includes(i), ready = !done && a.ww >= x.need;
    return `<button class="arstep${ready ? ' ready' : ''}${done ? ' done' : ''}" type="button" data-wk="${i}"${ready ? '' : ' disabled'}><small>${x.need}승</small>${x.ac ? ac(x.ac) : rewardHtml(x.r).replace('<div class="rew">', '').replace('</div>', '')}${done ? '<i class="chk on" aria-label="받음"></i>' : ''}</button>`;
  }).join('');
  v.innerHTML = `${tabs}
    <div class="plate arhead">${tb(t)}<div class="ar-r"><span><b>${AR.tiers[t].n}</b><em>${num(a.r)}점</em></span><div class="pbar gold"><i style="width:${pct}%"></i></div><small>${left > 0 ? `${AR.tiers[t + 1].n} 티어까지 ${num(left)}점` : '가장 높은 티어'} · ${a.w}승 ${a.l}패</small></div></div>
    <div class="arbar"><button class="artk" type="button" id="arBuy" aria-label="입장권 ${tix}장 · 더 사기"><span class="pips">${Array.from({ length: Math.max(AR.free, max) }, (_, i) => `<i class="${i < tix ? 'on' : ''}"></i>`).join('')}</span><b>입장 ${tix}/${max}</b><i class="plus">+</i></button>${ac(a.ac)}</div>
    ${stale ? `<p class="locknote arnone">${tb(t, 'tbg')}${a.opp.length && a.od === a.day ? '세 상대와 모두 싸웠어요' : '새 상대를 찾아요'}</p><button class="btn gold big" type="button" id="arFind">상대 찾기</button>`
      : `<div class="list">${opps}</div><button class="btn quiet" type="button" id="arRf"${arRefreshLeft(s) > 0 ? '' : ' disabled'}>${ic('release')}다른 상대 찾기 <small>${arRefreshLeft(s)}/${AR.refresh}</small></button>`}
    <div class="sec">이번 주 ${a.ww}승<small>월요일 새벽 5시에 새로</small></div><div class="arweek">${week}</div>
    <div class="artools"><button class="btn tool" type="button" id="arDef">${ic('def')}<span>방어 팀</span></button><button class="btn tool" type="button" id="arShop"><img alt="" src="${COIN_ART}" /><span>상점</span></button>
      <button class="btn tool" type="button" id="arRank">${ic('rank')}<span>순위</span></button><button class="btn tool" type="button" id="arLog">${ic('mail')}<span>방어 기록</span>${unseen ? '<i class="dot"></i>' : ''}</button></div>`;
  for (const b of v.querySelectorAll<HTMLElement>('[data-go]')) b.onclick = () => { G.d.sfx('button'); prep(Number(b.dataset.go)); };
  for (const b of v.querySelectorAll<HTMLElement>('[data-wk]')) b.onclick = async () => {
    const r = await call('arWeek', [Number(b.dataset.wk)]);
    if (!r) return;
    G.d.sfx('claim');
    if (r.out.ac) showToast(ac('+' + num(Number(r.out.ac))), 2000); else gotToast(r.out.reward as Reward);
  };
  const find = v.querySelector<HTMLElement>('#arFind');
  if (find) find.onclick = () => { G.d.sfx('button'); void call('arFind'); };
  const rf = v.querySelector<HTMLElement>('#arRf');
  if (rf) rf.onclick = () => { G.d.sfx('button'); void call('arFind', [1]); };
  $('#arBuy', v).onclick = () => { void buyAsk(); };
  $('#arDef', v).onclick = () => { G.d.sfx('button'); defPop(false); };
  $('#arShop', v).onclick = () => { G.d.sfx('button'); shopPop(); };
  $('#arRank', v).onclick = () => { G.d.sfx('button'); void rankPop(); };
  $('#arLog', v).onclick = () => { G.d.sfx('button'); logPop(); };
}

/** 입장권 사기 (다이아). 샀으면 true */
async function buyAsk(): Promise<boolean> {
  const a = G.s.ar;
  if (a.bought >= AR.buyMax) { showToast(arTickets(G.s) > 0 ? '오늘은 더 살 수 없어요' : '오늘 입장을 다 썼어요. 새벽 5시에 다시 차요', 2400); G.d.sfx('ui_deny'); return false; }
  if (G.s.dia < AR.buyDia) { showToast('다이아가 부족해요'); G.d.sfx('ui_deny'); return false; }
  // 다이아를 쓰는 일이라 한 번 묻는다 (상점의 구매 확인과 같은 꼴: 무엇을 · 값 · 가진 것)
  if (!(await confirmPop('입장권 사기', `<div class="buyline">${ic('trophy')}<b>입장권 +1</b></div><p class="pay">${cur('dia', AR.buyDia)}<small>가진 것 ${num(G.s.dia)}</small></p><p class="hint">오늘 ${a.bought}/${AR.buyMax}번 샀어요</p>`, '사기'))) return false;
  if (!(await call('arBuy'))) return false;
  G.d.sfx('buy'); showToast('입장권 +1');
  return true;
}

/** 도전 준비: 상대 팀 · 전투력 · 이기고 질 때의 점수 */
function prep(i: number): void {
  const s = G.s, a = s.ar;
  const o: Opp | undefined = a.opp[i];
  if (!o || o.done) return;
  const weak = isWeak(o);
  const d = arDelta(a.r, o.r, weak);
  const mine = myPower();
  const team = s.team.map((u) => { const ch = u ? charOf(s, u) : undefined; return ch ? charCard(ch.c, { st: ch.st, lv: ch.lv, tr: ch.tr, cls: 'small' }) : '<span class="cc small empty"></span>'; }).join('');
  const foe = o.team.map((x) => charCard(x.c, { st: x.st, lv: x.lv, tr: x.tr, cls: 'small' })).join('');
  const tix = arTickets(s);
  const p = pop(`${title('도전', 'trophy')}
    <div class="pstage" style="background-image:url('${bgOf('tower', 1).far}')">
      <div class="pinfo">${tb(tierOf(o.r), 'tbs')}<span class="chip">${esc(o.n)} · ${num(o.r)}점</span>${o.bot ? '<span class="chip">연습 상대</span>' : ''}</div>
      <div class="cards four foes">${foe}</div>
    </div>
    <div class="vsbar"><span class="${mine >= o.pw ? 'up' : 'down'}">${ic('power', '내 전투력')}<b>${num(mine)}</b></span><i class="vsline"><i style="width:${Math.round((mine * 100) / Math.max(1, mine + o.pw))}%"></i></i><span>${ic('power', '상대 전투력')}<b>${num(o.pw)}</b></span></div>
    <div class="kv ardelta"><span><small>이기면</small><b class="up">+${d.win}점</b></span><span><small>지거나 나가면</small><b class="down">${signed(d.lose)}점</b></span></div>
    ${weak ? '<p class="rule soft">방어 팀이 약해서 이겨도 점수가 조금만 올라요</p>' : ''}
    <div class="cards four">${team}</div>
    <button class="btn gold big" type="button" id="go">전투 시작<small class="arcost">입장권 1 · 남은 ${tix}</small></button>`, { tint: 'red' });
  $('#go', p).onclick = async () => {
    if (arTickets(G.s) < 1) { if (await buyAsk()) prep(i); return; }
    const end = await fight('arena', i);
    if (end?.out) arenaResult(end.out);
  };
}

interface ArOut { win: boolean; d: number; r0: number; r1: number; t0: number; t1: number; up: boolean; tierDia: number; ac: number; first: boolean; weak: boolean; name: string; bot: boolean; reward: Reward }
/** 전투 결과: 점수가 어떻게 바뀌었나 · 티어 · 받은 것 */
export function arenaResult(out: Record<string, unknown>): void {
  const x = out.arena as ArOut | undefined;
  if (!x) return;
  const down = x.t1 < x.t0;
  const p = pop(`<div class="bigt ${x.win ? 'win' : 'lose'}">${out.bad ? '기록 오류' : x.win ? '승리!' : '패배'}</div>
    <div class="arres${x.up ? ' up' : ''}">${tb(x.t1, 'tbl')}<b>${AR.tiers[x.t1].n}${x.up ? ' 승급!' : ''}</b>
      <p class="bignum"><b>${num(x.r1)}</b><small class="${x.d >= 0 ? 'up' : 'down'}">${signed(x.d)}</small></p></div>
    <div class="rewbox"><span class="rts"><span class="rt"><img alt="아레나 코인" src="${COIN_ART}" /><b>${x.ac}</b></span>${rewardTiles(x.reward).replace('<span class="rts">', '')}</div>
    ${x.first ? `<p class="hint">오늘 첫 승리 보너스 ${ac('+' + AR.firstAc)}</p>` : ''}${x.up && x.tierDia ? `<p class="hint">${AR.tiers[x.t1].n} 티어 첫 달성 ${cur('dia', x.tierDia)}</p>` : ''}
    ${x.win && x.weak ? '<p class="hint">방어 팀이 약한 상대라 점수가 조금만 올랐어요</p>' : ''}${down ? '<p class="hint">티어가 한 단계 내려갔어요</p>' : ''}${out.left ? '<p class="hint">전투 중에 나가서 패배로 처리됐어요</p>' : out.bad ? '<p class="hint">전투 기록이 맞지 않아 패배로 처리됐어요</p>' : !x.win ? '<p class="hint">방어 쪽은 자동으로 싸워요. 속성이 유리한 캐릭터로 바꿔 보세요</p>' : ''}
    <button class="btn gold big" type="button" id="ok">확인</button>`, { lock: true, tint: x.win ? 'gold' : 'red' });
  $('#ok', p).onclick = () => closePop();
  if (x.up) { confetti('jackpot'); bigText(AR.tiers[x.t1].n + ' 승급!', 'gold high'); window.setTimeout(() => G.d.sfx('record'), 500); }
}
/** 아레나 전투를 끝내지 않고 나갔다가 다시 들어왔을 때 (app.ts): 이어서 할 수 없고 진 것으로 끝난다 — 그 결과와 까닭을 알려 준다 */
export function arenaForfeit(out: Record<string, unknown> | undefined): void {
  if (out?.forfeit) arenaResult({ arena: out.forfeit, left: true });
}

/** 방어 팀 고르기 */
function defPop(first: boolean): void {
  const s = G.s;
  let draft = defUnits(s, { charOf }).slice();
  const rank = (u: number): number => { const ch = charOf(s, u); return ch ? frontRank(ch.c) : 99; };
  const draw = (): void => {
    const picked = draft.filter(Boolean);
    const power = picked.reduce((n, u) => { const ch = charOf(s, u); return n + (ch ? powerOf(specOf(s, ch)) : 0); }, 0);
    const slots = Array.from({ length: draft.length }, (_, i) => { const ch = picked[i] ? charOf(s, picked[i]) : undefined; return ch ? ownCard(ch, { cls: 'small' }) : '<span class="cc small empty"></span>'; }).join('');
    const own = s.chars.slice().sort((x, y) => powerOf(specOf(s, y)) - powerOf(specOf(s, x))).map((ch) => ownCard(ch, { cls: picked.includes(ch.u) ? 'sel' : '' })).join('');
    const p = pop(`${title('방어 팀', 'def')}<p class="hint">${first ? '아레나에 들어왔어요! ' : ''}다른 소환사가 도전하면 이 팀이 자동으로 싸워요</p>
      <div class="cards four ardef">${slots}</div><div class="sec">${ic('power')}${num(power)}<small>눌러서 넣고 빼요 · 같은 캐릭터는 한 명</small></div>
      <div class="cards five arpick">${own}</div>
      <div class="two"><button class="btn gold" type="button" id="save"${picked.length ? '' : ' disabled'}>저장</button><button class="btn quiet" type="button" id="same">지금 팀으로</button></div>`, { wide: true });
    for (const b of p.querySelectorAll<HTMLElement>('.arpick [data-u], .ardef [data-u]')) b.onclick = () => {
      const u = Number(b.dataset.u), ch = charOf(s, u);
      if (!ch) return;
      let next = draft.filter(Boolean);
      if (next.includes(u)) next = next.filter((x) => x !== u);
      else if (next.some((x) => charOf(s, x)?.c === ch.c)) { showToast('같은 캐릭터는 한 팀에 한 명만'); G.d.sfx('ui_deny'); return; }
      else if (next.length >= draft.length) { showToast('네 명까지예요. 먼저 한 명을 빼 주세요'); G.d.sfx('ui_deny'); return; }
      else next.push(u);
      G.d.sfx('equip');
      next.sort((x, y) => rank(x) - rank(y));
      draft = Array.from({ length: draft.length }, (_, i) => next[i] ?? 0);
      draw();
    };
    $('#same', p).onclick = () => { draft = s.team.slice(); G.d.sfx('equip'); draw(); };
    $('#save', p).onclick = async () => { if (await call('arDef', [draft])) { G.d.sfx('button'); closePop(); showToast('방어 팀을 저장했어요'); } };
  };
  draw();
}

/** 아레나 상점 */
function shopPop(): void {
  const s = G.s, a = s.ar;
  const row = (it: ShopItem): string => {
    const got = shopBought(s, it), out = got >= it.max, poor = a.ac < it.cost;
    const k = Object.keys(it.r)[0] as keyof typeof CUR;
    return `<button class="row plate arshop${out ? ' out' : ''}" type="button" data-buy="${it.id}"${out ? ' disabled' : ''}><img class="ic" alt="" src="${CUR[k].img}" /><span><b>${it.name}</b><small>${it.per === 'w' ? '이번 주' : '이번 시즌'} ${got}/${it.max}</small></span>
      ${out ? '<span class="arsold">품절</span>' : `<span class="claim${poor ? ' poor' : ''}">${ac(it.cost)}</span>`}</button>`;
  };
  const p = pop(`${title('아레나 상점', 'shop')}<p class="arwallet">${ac(a.ac)}</p><div class="list">${AR_SHOP.filter((x) => x.per === 'w').map(row).join('')}
    <div class="sec">시즌 상품<small>4주마다 다시 채워져요</small></div>${AR_SHOP.filter((x) => x.per === 's').map(row).join('')}</div>
    <p class="hint">주간 상품은 월요일 새벽 5시에 다시 채워져요</p>`, { wide: true, tint: 'gold' });
  for (const b of p.querySelectorAll<HTMLElement>('[data-buy]')) b.onclick = async () => {
    const it = AR_SHOP.find((x) => x.id === b.dataset.buy)!;
    if (G.s.ar.ac < it.cost) { showToast('아레나 코인이 부족해요'); G.d.sfx('ui_deny'); return; }
    const k = Object.keys(it.r)[0] as keyof typeof CUR;
    if (it.cost >= 100 && !(await confirmPop('아레나 상점', `<div class="buyline"><img alt="" src="${CUR[k].img}" /><b>${it.name}</b></div><p class="pay">${ac(it.cost)}<small>가진 것 ${num(G.s.ar.ac)}</small></p>`, '사기'))) { shopPop(); return; }
    const r = await call('arShop', [it.id]);
    if (r) { G.d.sfx('buy'); gotToast(r.out.reward as Reward); }
    shopPop();
  };
}

interface RankRow { place: number; n: string; r: number; w: number; team: string[]; me: boolean }
interface Rank { rows: RankRow[]; me: { place: number; r: number } | null; total: number }
let rkTab = 'list';
let rank: Rank | null = null;
/** 순위 · 주간 보상 */
async function rankPop(fetch = true): Promise<void> {
  if (fetch) { rkTab = 'list'; const r = await call('arRank'); rank = r ? (r.out.rank as Rank | null) : null; }
  const a = G.s.ar;
  const medal = (n: number): string => (n <= 3 ? ic('medal_' + (4 - n), n + '위') : `<b class="pl">${n}</b>`);
  let body: string;
  if (rkTab === 'rew') {
    body = `<p class="hint">이번 주에 <b>${AR.minFights}판</b> 이상 싸우면 월요일에 우편으로 받아요 · 지금 ${Math.min(a.wf, AR.minFights)}/${AR.minFights}</p>
      <div class="list">${AR.tiers.map((x, t) => `<div class="row plate arrew${t === tierOf(a.r) ? ' on' : ''}">${tb(t, 'tbs')}<span><b>${x.n}</b><small>${num(x.min)}점부터</small></span>${rewardHtml(weekReward(t, 0))}</div>`).reverse().join('')}</div>
      <div class="sec">순위 보너스</div><div class="kv arbonus">${AR.rankDia.map((d, i) => `<span><small>${i + 1}위</small><b>${cur('dia', '+' + d)}</b></span>`).join('')}<span><small>4 ~ 10위</small><b>${cur('dia', '+' + AR.rank10)}</b></span></div>
      <p class="hint">월요일마다 ${num(AR.soft)}점을 넘는 만큼은 절반으로 줄어요</p>`;
  } else if (!rank) body = '<p class="emptyst">순위를 불러오지 못했어요</p>';
  else {
    const rows = rank.rows.map((x) => `<div class="row plate arrk${x.me ? ' on' : ''}">${medal(x.place)}${tb(tierOf(x.r), 'tbs')}<span><b>${esc(x.n)}</b><small>${num(x.r)}점 · ${num(x.w)}승</small></span>${faces(x.team.map((y) => { const [c, st] = String(y).split(':'); return { c, st: Number(st) || 1 }; }))}</div>`).join('');
    body = `${rows ? `<div class="list">${rows}</div>` : '<p class="emptyst">아직 순위가 없어요. 첫 번째로 올라 보세요</p>'}
      <p class="hint fin">${rank.me ? `내 순위 <b>${num(rank.me.place)}위</b> · ${num(rank.total)}명 가운데` : '한 판 싸우면 순위에 올라요'}</p>`;
  }
  const p = pop(`${title('아레나 순위', 'rank')}${seg('rk', [['list', '순위'], ['rew', '주간 보상']], rkTab)}${body}`, { wide: true });
  onSeg(p, 'rk', (id) => { rkTab = id; void rankPop(false); });
}

const ago = (at: number): string => {
  const m = Math.max(0, Math.floor((G.d.api.now() - at) / 60_000));
  return m < 1 ? '방금' : m < 60 ? m + '분 전' : m < 1440 ? Math.floor(m / 60) + '시간 전' : Math.floor(m / 1440) + '일 전';
};
/** 방어 기록: 누가 내 방어 팀에 도전했나 */
function logPop(): void {
  const a = G.s.ar;
  const rows = a.log.map((x) => `<div class="row plate arlog ${x.win ? 'lost' : 'held'}">${tb(tierOf(x.r), 'tbs')}<span><b>${esc(x.n) || '떠난 소환사'}</b><small>${num(x.r)}점 · ${ago(x.at)}${x.v && x.v !== HS_RULES ? '<br/>예전 규칙이라 볼 수 없어요' : ''}</small></span>${x.v === HS_RULES ? `<button class="btn quiet" type="button" data-rp="${x.i}" aria-label="다시 보기">보기</button>` : ''}
    <span class="arstamp ${x.win ? 'lose' : 'win'}">${x.win ? '방어 실패' : '방어 성공'}${x.d ? `<small>${signed(x.d)}</small>` : ''}</span></div>`).join('');
  // 한눈에: 남아 있는 기록 (최근 AR.log 번) 의 방어 성공 · 실패와 점수 변화
  const held = a.log.filter((x) => !x.win).length, lost = a.log.length - held, sum = a.log.reduce((n, x) => n + (x.d || 0), 0);
  const head = a.log.length ? `<div class="kv arsum"><span><small>방어 성공</small><b class="up">${held}번</b></span><span><small>방어 실패</small><b class="down">${lost}번</b></span><span><small>점수 변화</small><b class="${sum < 0 ? 'down' : ''}">${signed(sum)}</b></span></div>` : '';
  pop(`${title('방어 기록', 'mail')}${head}${rows ? `<div class="list">${rows}</div>` : '<p class="emptyst">아직 도전한 소환사가 없어요</p>'}
    <p class="hint">방어에 지면 점수가 조금 내려요 (하루 ${AR.defDayCap}점까지) · 이겨도 오르지는 않아요</p>${lost > held ? '<button class="btn" type="button" id="logDef">' + ic('def') + '방어 팀 바꾸기</button>' : ''}`, { wide: true });
  for (const b of document.querySelectorAll<HTMLElement>('.pop [data-rp]')) b.onclick = async () => {
    G.d.sfx('button');
    const r = await call('arReplay', [Number(b.dataset.rp)]);
    if (r) { await watchReplay(r.out.replay as ArReplay); logPop(); }
  };
  const ld = document.querySelector<HTMLElement>('.pop #logDef');
  if (ld) ld.onclick = () => { G.d.sfx('button'); closePop(); defPop(false); };
  if (a.log.some((x) => x.i > a.seen)) void call('arSeen', [], true);
}

/** 도움말의 아레나 쪽 (more.ts) */
export const arenaHelp = (): string => `<ul class="helpl"><li>${ic('dungeon')}<span><b>2-10</b>을 깨면 모험의 아레나가 열려요</span></li>
  <li>${ic('power')}<span>하루 <b>${AR.free}번</b> 무료 · 다이아 ${AR.buyDia}개에 1번씩 ${AR.buyMax}번 더 · 상대의 방어 팀은 자동으로 싸워요</span></li>
  <li>${ic('spd')}<span>아레나에서는 양쪽 공격이 <b>${AR.atk / 100}배</b> · ${K.limit}턴 안에 못 이기거나 나가면 패배</span></li>
  <li><img class="ic" alt="" src="${tierArt(2)}" /><span>${AR.tiers.map((x) => x.n).join(' → ')} · 높은 상대를 이길수록 많이 올라요</span></li>
  <li>${ic('def')}<span>방어에 지면 점수가 조금 내려요 (하루 ${AR.defDayCap}점까지) · 같은 상대와는 하루 한 번</span></li>
  <li><img class="ic" alt="" src="${COIN_ART}" /><span>이기면 <b>아레나 코인</b> → 아레나 상점 · 월요일마다 티어 보상이 우편으로</span></li></ul>`;
