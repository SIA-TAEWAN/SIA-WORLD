/** 화면의 뼈대: 재화 줄 · 탭 다섯 · 모험 · 뽑기 · 상점. 기사단은 team.ts, 더보기의 창들은 more.ts */
import {
  BOSSES, BOSS_HINT, CHAR, DG, GEAR, GM_INFO, wardBreakers, GEARS, HARD, HELL, TIER_NAME, tierLevel, K, KNIGHTS, REGIONS, RULE_NOTE, STARTERS, TRAIT_NOTE,
  CHARS, ELEMS, MOBS, edge, dgFight, dgLevel, isBossStage, pasNote, powerOf, stageFight, stageName, towerFight, towerLevel, towerRule, frontRank, type Fight, type Spec,
} from '../../../../supabase/functions/_shared/hsummon/data.ts';
import {
  charOf, charRate, helpJoin, dgMax, dgOpen, dgOpenToday, dots, gearOpen, hardRegionOpen, hardSweepMax, hellRegionOpen, hellSweepMax, starsOf, stageXp, towerLoot, tierOpen, isWeekend, specOf, stageOpen, subOn, sweepMax, teamSpecs, towerOpen, towerWeekDia, type Pull, type Reward,
} from '../../../../supabase/functions/_shared/hsummon/rules.ts';
import { hpLeft, hpOpen, type Helper } from '../../../../supabase/functions/_shared/hsummon/helper.ts';
import { featured, pickKey, weekEnd, type Featured } from '../../../../supabase/functions/_shared/hsummon/events.ts';
import { LOCAL_MODE } from '../net/local';
import { recommend } from '../reco';
import { NEED, needRun, type Need } from '../need';
import { ELEM_CSS, KEY_PIC, UI, bgOf, faceOf } from '../battle/looks';
import { $, calm, CUR, G, NAV, call, charCard, closePop, confirmPop, cur, elDot, flash, gearCard, gearStatHtml, gotToast, gradeName, gearGradeName, hideToast, lastReply, ic, icon, now, num, onSeg, pop, rewardHtml, rewardTiles, roleTag, seg, showToast, strongIcons, synChips, title, type Deps } from './core';
import { SETTINGS, setSetting } from '../settings';
import { bindTapSpark, confetti, roll, shakeApp } from './fx';
import { gachaSfx } from '../sfx';
import { bindBattle, fight, fightBusy, inBattle, playStory } from './fight';
import { allyPop, allyRow } from './ally';
import { challengeDot, drawChallenge } from './daily';
import { drawTeam, openChar, showTeam, teamMode } from './team';
import { startTut } from './tut';
import { arenaEnter, arenaForfeit, drawArena } from './arena';
import { drawMore, openAttend, openMail } from './more';
import { leftText } from './events';
import { featFresh, seenFeat, type Feat } from '../unlock';
import { growNudge } from '../grow';

export { showToast };
type Tab = 'adv' | 'team' | 'gacha' | 'shop' | 'more';
let tab: Tab = 'adv';
let region = 0;
/** 화면 안의 작은 탭: 모험 (스테이지 · 탑 · 던전) · 뽑기 (캐릭터 · 장비) · 상점 (다이아 · 월정액 · 패스) */
let advTab = 'stage', gachaTab = 'c', shopTab = 'dia';
/** 스테이지 난이도: n 보통 · h 어려움 (그 지역의 보통 보스를 깨면 열린다) */
let diff = 'n';
const view = (): HTMLElement => $('#view');
/** 재화 줄: 큰 수는 만 단위로 */
const short = (n: number): string => (n >= 1_000_000 ? num(n / 10_000) + '만'
  // 폭이 아주 좁은 폰 (320) 에서는 여섯 자리가 우편함 단추에 잘려, 10만부터 줄여 쓴다 (90.4만)
  : n >= 100_000 && innerWidth < 345 ? String(Math.floor(n / 1000) / 10) + '만' : num(n));

/** 재화 줄에 지금 보이는 값 (숫자가 굴러가게 앞의 값을 기억한다) */
const shown = { dia: -1, gold: -1, sia: -1 };
function drawTop(): void {
  const s = G.s;
  const put = (id: string, k: 'dia' | 'gold' | 'sia', v: number, f: (n: number) => string): void => {
    const el = $(id);
    if (shown[k] < 0 || shown[k] === v) el.textContent = f(v); else roll(el, shown[k], v, f);
    shown[k] = v;
  };
  put('#vDia', 'dia', s.dia, short);
  put('#vGold', 'gold', s.gold, short);
  put('#vSia', 'sia', G.sia, num);
  // 해피코인은 쓰는 곳(상점)에서만 보인다 — 좁은 화면에서 다이아 · 골드가 잘리지 않게
  $('#curSia').classList.toggle('hidden', tab !== 'shop');
  $('#curGold').classList.toggle('hidden', tab === 'shop');
  const d = dots(s, G.d.api.now());
  $('#mailBtn .dot').classList.toggle('hidden', !d.mail);
  $('#attendBtn .dot').classList.toggle('hidden', !d.attend);
  // 방금 열려 아직 가 보지 않은 탑 · 던전 · 아레나 · 장비 (src/unlock.ts), 처음 온 사람의 '레벨을 올릴 때' (src/grow.ts) 도 점으로 알린다
  $('#tabAdv .dot').classList.toggle('hidden', !(d.arena || ADV_FEATS.some(featFresh)));
  $('#tabTeam .dot').classList.toggle('hidden', !(d.fuse || d.bond || featFresh('gear') || growNudge(s).size > 0));
  $('#tabGacha .dot').classList.toggle('hidden', !d.pick);
  $('#tabMore .dot').classList.toggle('hidden', !(d.mission || d.ach || d.dex || d.pass || d.newbie || d.event));
}
/** 모험의 작은 탭 가운데, 열린 것을 알리는 점이 붙는 곳 */
const ADV_FEATS: readonly Feat[] = ['tower', 'dg', 'arena'];
function draw(): void {
  // 새로 열린 곳을 지금 보고 있으면 그 점은 지운다
  if (!inBattle()) { if (tab === 'adv' && ADV_FEATS.includes(advTab as Feat)) seenFeat(advTab as Feat); if (tab === 'team' && teamMode() === 'gears') seenFeat('gear'); }
  drawTop();
  if (inBattle()) return;
  for (const b of document.querySelectorAll<HTMLElement>('#tabs .tab')) b.classList.toggle('on', b.dataset.tab === tab);
  const v = view();
  const top = v.scrollTop;
  if (tab === 'adv') drawAdv(v);
  else if (tab === 'team') drawTeam(v);
  else if (tab === 'gacha') drawGacha(v);
  else if (tab === 'shop') drawShop(v);
  else drawMore(v);
  v.scrollTop = top;
}

// ───── 모험 ─────
const foes = (f: Fight): string => {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const w of f.waves) for (const e of w) { if (seen.has(e.c)) continue; seen.add(e.c); out.push(charCard(e.c, { st: e.st, cls: 'small' + (e.boss ? ' bossc' : '') })); }
  return `<div class="cards five foes">${out.join('')}</div>`;
};
/**
 * 준비 창의 전투력 줄: 내 전투력 · 필요한 전투력 (src/need.ts — 지금 팀으로 그 전투를 미리 돌려 본 값).
 * 계산은 창을 띄운 뒤에 조금씩 한다 (느린 휴대폰에서 창이 늦게 뜨지 않게). 같은 팀 · 같은 전투는 다시 계산하지 않는다
 */
const needMemo = new Map<string, Need>();
let needJob = 0;
const vsHtml = (mine: number, nd: Need | null): string => {
  const me = `${ic('power', '내 전투력')}<b>${num(mine)}</b>`;
  if (!nd || !mine) return `<span>${me}</span><i class="vsline wait"><i style="width:50%"></i></i><span class="need"><small>필요</small><b>${mine ? '…' : '-'}</b></span>`;
  // 천장(NEED.hi%)으로도 못 이기면 숫자 대신 '3배 넘게 필요' (천장의 숫자는 '그쯤이면 된다'로 읽힌다)
  const need = nd.over ? `<b>${NEED.hi / 100}배 넘게</b><small>필요</small>` : `<small>필요</small><b>${num(nd.need)}</b>`;
  return `<span class="${mine >= nd.need ? 'up' : 'down'}">${me}</span><i class="vsline"><i style="width:${Math.round((mine * 100) / Math.max(1, mine + nd.need))}%"></i></i><span class="need">${need}</span>`;
};
const needKey = (key: string, my: (Spec | null)[]): string => key + '|' + JSON.stringify(my);
/**
 * 8ms 일하고 한 번 쉰다. 쉬는 사이 창을 닫았거나 다른 준비 창을 열었으면 (alive 가 거짓) 그만두고 null.
 * 같은 팀 · 같은 전투를 이미 재는 중이면 그 계산에 올라탄다 (나중에 부른 쪽의 alive 로 이어 간다)
 */
const needBusy = new Map<string, { alive: () => boolean; run: Promise<Need | null> }>();
function needAsync(key: string, my: (Spec | null)[], f: Fight, alive: () => boolean): Promise<Need | null> {
  const k = needKey(key, my);
  const hit = needMemo.get(k);
  if (hit) return Promise.resolve(hit);
  const busy = needBusy.get(k);
  if (busy) { busy.alive = alive; return busy.run; }
  const job = { alive, run: Promise.resolve<Need | null>(null) };
  needBusy.set(k, job);
  job.run = (async () => {
    try {
      const it = needRun(my, f);
      let t0 = performance.now();
      for (;;) {
        const r = it.next();
        if (r.done) { if (needMemo.size >= 40) needMemo.clear(); needMemo.set(k, r.value); return r.value; }
        if (performance.now() - t0 < 8) continue;
        await new Promise((ok) => setTimeout(ok, 0));
        if (!job.alive()) return null;
        t0 = performance.now();
      }
    } finally { needBusy.delete(k); }
  })();
  return job.run;
}
/** 추천 편성: 계산은 src/reco.ts (역할 균형 → 상성) */
export const recommendTeam = (f: Fight): number[] => recommend(G.s, f);
/** 소탕 창 (스테이지 준비 창에서 한 번 더 들어온다): 남은 횟수 · ×1 ×5 ×10 · 횟수 사기 */
function sweepPop(id: number, tier = 0): void {
  const hard = tier > 0;
  const s = G.s, t = G.d.api.now();
  // 어려움 소탕은 하루 횟수가 따로다 (사서 늘릴 수 없다)
  const left = tier === 2 ? hellSweepMax() - s.sweep.x : hard ? hardSweepMax() - s.sweep.h : sweepMax(s, t) - s.sweep.used;
  const ns = hard ? [1, 3] : [1, 5, 10];
  const p = pop(`${title(hard ? TIER_NAME[tier] + ' 소탕' : '소탕', 'sweep')}<p class="bignum">${ic('sweep', '남은 소탕')}<b>${left}</b><small>회 남음</small></p>
    <div class="${hard ? 'two' : 'three'}">${ns.map((n) => `<button class="btn" data-sw="${n}" type="button"${left < n ? ' disabled' : ''}>×${n}</button>`).join('')}</div>
    ${!hard && s.sweep.bought < K.sweepBuyMax ? `<button class="btn quiet" id="swBuy" type="button">+${K.sweepBuyN}회 ${cur('dia', K.sweepBuyDia)}</button>` : ''}
    <button class="btn quiet" id="back" type="button">돌아가기</button>`, { closed: undefined });
  $('#back', p).onclick = () => prep('stage', id, tier);
  for (const b of p.querySelectorAll<HTMLElement>('[data-sw]')) b.onclick = async () => { const r = await call('sweep', hard ? [id, Number(b.dataset.sw), tier] : [id, Number(b.dataset.sw)]); if (r) gotToast(r.out.reward as never); sweepPop(id, tier); };
  const buy = p.querySelector<HTMLElement>('#swBuy');
  // 다이아를 쓰는 일이라 한 번 묻는다 (상점의 구매 확인과 같은 꼴: 무엇을 · 값 · 가진 것)
  if (buy) buy.onclick = async () => {
    if (G.s.dia < K.sweepBuyDia) { G.d.sfx('ui_deny'); return showToast('다이아가 부족해요'); }
    const yes = await confirmPop('소탕 횟수', `<div class="buyline">${ic('sweep')}<b>+${K.sweepBuyN}회</b></div><p class="pay">${cur('dia', K.sweepBuyDia)}<small>가진 것 ${num(G.s.dia)}</small></p>`, '사기');
    if (yes) await call('sweepBuy');
    sweepPop(id);
  };
}
function prep(kind: 'stage' | 'tower' | 'dg', id: number, tier = 0, helper?: Helper): void {
  const s = G.s, t = G.d.api.now();
  // 도우미 (스테이지에서만): 데려가면 팀 · 전투력 · 조합 효과를 모두 도우미가 낀 팀으로 보여 준다
  const canHelp = kind === 'stage' && hpOpen(s);
  const help = canHelp && helper && hpLeft(s) > 0 ? helper : undefined;
  const join = help ? helpJoin(s, help) : null;
  const specs = join ? join.my : teamSpecs(s);
  const power = specs.reduce((a, x) => a + (x ? powerOf(x) : 0), 0);
  // 스테이지의 tier 는 난이도 (1 = 어려움 · 2 = 지옥)
  const hard = kind === 'stage' && tier >= 1, hell = kind === 'stage' && tier === 2;
  const f = kind === 'stage' ? stageFight(id, tier) : kind === 'tower' ? towerFight(id) : dgFight(id, tier);
  const lv = kind === 'stage' ? tierLevel(id, tier) : kind === 'tower' ? towerLevel(id) : dgLevel(tier);
  // 보스가 하는 일과 맞서는 법 한 줄 (가진 추천 캐릭터는 얼굴이 밝다) · 어려움은 지역 특성 한 줄
  const bossC = f.waves.flat().find((x) => x.boss)?.c;
  const hint = bossC ? BOSS_HINT[bossC] : undefined;
  const hintHtml = hint ? `<div class="bhint"><p><b>보스</b>${hint.does}<span>${hint.tip}</span></p><span class="bh-f">${hint.pick.map((c) => `<img class="${s.chars.some((x) => x.c === c) ? '' : 'no'}" alt="${CHAR[c].name}" src="${faceOf(c)}" />`).join('')}</span></div>` : '';
  // 보스 기믹: 무엇을 하는지와 맞서는 법 (한 줄씩)
  const gms = f.waves.flat().find((x) => x.boss)?.gm ?? [];
  const gmHtml = gms.length ? `<ul class="gmlist">${gms.map((g) => `<li>${ic(g.k === 'charge' ? 'ult' : g.k === 'summon' ? 'party' : 'def')}<span><b>${GM_INFO[g.k].n}</b>${g.k === 'ward' && bossC ? wardBreakers(bossC).map((e) => elDot(e)).join('') + ' 속성으로 치면 깨져요' : GM_INFO[g.k].tip}</span></li>`).join('')}</ul>` : '';
  const affix = hard && !hell ? HARD.affix[Math.floor(id / 10)] : null;
  const xaffix = hell ? HELL.affix[Math.floor(id / 10)] : null;
  const affixHtml = xaffix ? `<p class="rule hardrule hellrule"><b>${xaffix.n}</b>적 모두: ${xaffix.pas.map(pasNote).join(' · ')}<br/><small>${f.boss ? '보스는 체력이 절반 아래로 내려가면 격노해요 (공격 +' + K.xEnrAtk + '%)' : xaffix.tip}</small></p>`
    : affix ? `<p class="rule hardrule"><b>${affix.n}</b>적 모두: ${pasNote(affix.pas)}<br/><small>적들이 저마다 고유 능력도 써요</small></p>` : '';
  const name = kind === 'stage' ? stageName(id) + ' ' + REGIONS[Math.floor(id / 10)].name + (hard ? ' · ' + TIER_NAME[tier] : '') : kind === 'tower' ? '끝없는 탑 ' + id + '층' : DG[id].name + ' ' + tier + '단계';
  const needK = kind + ':' + id + ':' + tier;
  const canSweep = kind === 'stage' && starsOf(s, tier)[id] >= 3;
  const dgLeft = kind === 'dg' ? dgMax(s, t) - s.dg.used[id] : 0;
  const team = specs.map((x, i) => (x ? charCard(x.c, { st: x.st, lv: x.lv, tr: x.tr, cls: 'small' + (join?.at === i ? ' helper' : ''), tag: join?.at === i ? '도우미' : undefined }) : '<span class="cc small empty"></span>')).join('');
  const dgSweep = kind === 'dg' && tier <= s.dg.best[id];
  const side = canSweep ? `<button class="btn big quiet" id="sw" type="button" aria-label="소탕">${ic('sweep')}소탕</button>` : dgSweep ? `<button class="btn big quiet" id="dgSw" type="button"${dgLeft <= 0 ? ' disabled' : ''}>${ic('sweep')}소탕</button>` : '';
  // 유리한 원소: 적들을 가장 많이 이기는 원소 둘까지 (내 팀에 그 원소가 있으면 밝다)
  const foeEl = f.waves.flat().map((x) => CHAR[x.c].elem);
  const recEl = ELEMS.map((e) => ({ e, n: foeEl.reduce((a, x) => a + edge(e, x), 0) })).filter((x) => x.n > 0).sort((a, b) => b.n - a.n).slice(0, 2);
  const myEl = new Set(specs.filter((x): x is Spec => !!x).map((x) => CHAR[x.c].elem));
  const recHtml = recEl.length ? `<span class="precel"><small>유리한 원소</small>${recEl.map((x) => `<span class="${myEl.has(x.e) ? 'have' : ''}">${elDot(x.e)}</span>`).join('')}</span>` : '';
  // 보상 미리보기: 이기면 꼭 받는 것만 (장비는 운이라 적지 않는다). 처음 깨는 스테이지는 다이아가 붙는다
  let pre: Reward | null = null;
  if (kind === 'stage') {
    const first = starsOf(s, tier)[id] === 0, boss = isBossStage(id);
    pre = tier === 2 ? { gold: lv * K.xGold, exp: lv * K.xExp, stone: K.xStone, ess: K.xRunEss } : tier === 1 ? { gold: lv * K.hGold, exp: lv * K.hExp, stone: K.hStone } : { gold: lv * 100, exp: lv * 2 };
    if (first) pre.dia = tier === 2 ? (boss ? K.xFirstBossDia : K.xFirstDia) : tier === 1 ? (boss ? K.hFirstBossDia : K.hFirstDia) : boss ? K.firstBossDia : K.firstDia;
  } else if (kind === 'tower') pre = towerLoot(id);
  const xpN = kind === 'stage' ? stageXp(id, tier) : 0;
  const preHtml = pre ? `<div class="prew"><small>이기면</small>${rewardTiles(pre)}${xpN ? `<span class="pxp">전투 경험치<b>+${xpN}</b></span>` : ''}</div>` : '';
  const p = pop(`${title(name, kind === 'tower' ? 'tower' : 'dungeon')}
    <div class="pstage" style="background-image:url('${bgOf(kind, id).far}')">
      <div class="pinfo"><span class="chip">${hell ? `권장 Lv.${K.lvCap[3]} · 초월` : `권장 Lv.${lv}`}</span><span class="waves" aria-label="적 ${f.waves.length}번">${'<i></i>'.repeat(f.waves.length)}</span>${f.boss ? '<span class="chip bossc">BOSS</span>' : ''}${kind === 'dg' ? `<span class="chip">오늘 ${dgLeft}회</span>${isWeekend(s.day) ? '<span class="rib x2">2배</span>' : ''}` : ''}</div>
      ${foes(f)}
    </div>
    ${f.rule ? `<p class="rule">${RULE_NOTE[f.rule]}</p>` : ''}${affixHtml}${hintHtml}${gmHtml}${recHtml || preHtml ? `<div class="pmeta">${recHtml}${preHtml}</div>` : ''}
    <div class="vsbar">${vsHtml(power, needMemo.get(needKey(needK, specs)) ?? null)}</div>
    <div class="teamline"><div class="cards four">${team}</div><button class="btn tool" id="reco" type="button" aria-label="추천 편성">${ic('reco')}<span>추천</span></button></div>${canHelp ? allyRow(s, join ? help : undefined) : ''}${synChips(specs.filter((x): x is Spec => !!x).map((x) => x.c), 1).replace('<button', '<span').replace('</button>', '</span>')}
    <div class="${side ? 'two go2' : ''}"><button class="btn gold big" id="go" type="button"${kind === 'dg' && dgLeft <= 0 ? ' disabled' : ''}>전투 시작</button>${side}</div>`, { tint: hell ? 'purple' : f.boss || hard ? 'red' : '' });
  // 어느 전투의 준비 창인지 적어 둔다 (튜토리얼이 1-1 의 창을 알아본다)
  p.dataset.prep = needK;
  // 아래에서 올라오는 준비 시트 (style.css 의 .pop.sheet)
  p.closest('.pop')?.classList.add('sheet');
  $('#go', p).onclick = async () => {
    const end = await fight(kind, id, tier, false, join && help ? help.i : 0);
    // 시작하지 못했다 (도우미가 그사이 거뒀다): 후보를 새로 받고 다시 고르게 한다
    if (!end && join && p.isConnected && !fightBusy()) { await call('hpFind', [1], true); if (p.isConnected && !fightBusy()) prep(kind, id, tier); }
  };
  const ally = p.querySelector<HTMLElement>('#hpBtn');
  if (ally) ally.onclick = () => { G.d.sfx('button'); if (join) prep(kind, id, tier); else void allyPop((x) => prep(kind, id, tier, x)); };
  const job = ++needJob;
  const alive = (): boolean => job === needJob && p.isConnected && !p.parentElement?.classList.contains('hidden');
  void needAsync(needK, specs, f, alive).then((nd) => { const bar = nd && alive() ? p.querySelector<HTMLElement>('.vsbar') : null; if (bar) bar.innerHTML = vsHtml(power, nd); });
  const recoB = $('#reco', p) as HTMLButtonElement;
  recoB.onclick = async () => {
    const t = recommendTeam(f);
    if (t.every((u, i) => u === s.team[i])) return showToast('지금 팀이 추천 편성이에요');
    // 추천은 어림(전투력 × 상성)이라 지금 팀이 이 전투에 더 잘 맞을 때가 있다 — 같은 자(필요한 배율)로 재서, 지금 팀이 더 나으면 그대로 둔다
    const now0 = teamSpecs(s);
    if (now0.some(Boolean)) {
      recoB.disabled = true;
      const cur = await needAsync(needK, now0, f, alive);
      const rec = cur && await needAsync(needK, t.map((u) => { const ch = u ? charOf(s, u) : undefined; return ch ? specOf(s, ch) : null; }), f, alive);
      // 재는 사이에 창이 닫혔거나 전투를 시작했으면 그만둔다 (전투 위에 준비 창이 다시 뜨지 않게)
      if (!alive() || fightBusy()) return;
      recoB.disabled = false;
      if (cur && rec && cur.s < rec.s) return showToast('지금 팀이 이 전투에 더 잘 맞아요');
    }
    if (fightBusy()) return;
    if ((await call('team', [t])) && !fightBusy()) { G.d.sfx('button'); showToast('추천 편성으로 바꿨어요'); prep(kind, id, tier, help); }
  };
  const sw = p.querySelector<HTMLElement>('#sw');
  if (sw) sw.onclick = () => sweepPop(id, tier);
  const ds = p.querySelector<HTMLElement>('#dgSw');
  if (ds) ds.onclick = async () => { const r = await call('dgSweep', [id, tier]); if (r) { gotToast(r.out.reward as never); if (r.out.x2) showToast('<span class="rib x2">주말 2배</span>' + rewardHtml(r.out.reward as never), 2200); prep(kind, id, tier); } };
}
const DG_REW = (): string[][] => [[CUR.gold.img], [CUR.exp.img], [CUR.stone.img, icon('armor')]];
const lockIc = (): string => `<img class="lockic" alt="잠김" src="${icon('lock')}" />`;
function drawAdv(v: HTMLElement): void {
  const s = G.s, t = G.d.api.now();
  const tabs = seg('adv', [['stage', '스테이지', 'dungeon'], ['tower', '탑', 'tower'], ['dg', '던전', 'party'], ['arena', '아레나', 'trophy'], ['ch', '도전', 'reco']], advTab).replace(/data-adv="ch">/, (m) => m + (challengeDot(s) ? '<i class="dot"></i>' : '')).replace(/data-adv="(tower|dg|arena)">/g, (m, k: Feat) => m + ((k === 'arena' && dots(s, t).arena) || featFresh(k) ? '<i class="dot"></i>' : ''));
  const open = (i: number): boolean => stageOpen(s, i);
  if (advTab === 'arena') drawArena(v, tabs);
  else if (advTab === 'ch') drawChallenge(v, tabs);
  else if (advTab === 'tower') {
    const tOpen = towerOpen(s);
    const rule = towerRule(s.tower.best + 1);
    v.innerHTML = `${tabs}<div class="hero tower" style="background-image:url('${UI.tbanner ?? bgOf('tower', 1).far}')"><img alt="" src="${icon('tower')}" /><b>끝없는 탑</b><span class="floor"><b>${s.tower.best + 1}</b>층</span></div>
      ${tOpen ? `<div class="kv"><span><small>최고</small><b>${s.tower.best}층</b></span><span><small>${s.tower.tried || !towerWeekDia(s.tower.best) ? '이번 주 보상' : '한 번 도전하면'}</small><b>${cur('dia', towerWeekDia(s.tower.best))}</b></span></div>
        <p class="rule${rule ? '' : ' soft'}">${rule ? RULE_NOTE[rule] : '5층마다 보스 · 10층마다 특별 규칙'}</p>` : `<p class="locknote">${lockIc()}2-10 클리어 뒤 열려요</p>`}
      <button class="btn gold big" type="button" id="towerBtn"${tOpen ? '' : ' disabled'}>${s.tower.best + 1}층 도전</button>`;
    $('#towerBtn', v).onclick = () => prep('tower', s.tower.best + 1);
  } else if (advTab === 'dg') {
    const dOpen = dgOpen(s);
    const rew = DG_REW();
    v.innerHTML = `${tabs}${!dOpen ? `<p class="locknote">${lockIc()}1-${K.dgOpen} 클리어 뒤 열려요</p>` : isWeekend(s.day) ? '<p class="rule soft">주말 이벤트 · 모두 열림 · 보상 2배</p>' : ''}${DG.map((d, i) => {
      const today = dgOpenToday(i, s.day);
      const left = dgMax(s, t) - s.dg.used[i];
      const on = dOpen && today;
      return `<button class="dgc${on ? '' : ' off'}" type="button" data-dg="${i}"${on ? '' : ' disabled'} style="background-image:url('${bgOf('dg', i).far}')"><img class="df" alt="" src="${faceOf(d.boss)}" />
        <span class="dt"><b>${d.name}${on && isWeekend(s.day) ? '<em class="rib x2">2배</em>' : ''}</b><span class="dr">${rew[i].map((u) => `<img alt="" src="${u}" />`).join('')}</span></span>
        <span class="dn">${!dOpen ? lockIc() : today ? `<b>${left}</b>/${dgMax(s, t)}` : `<small>${[...d.days.filter((x) => x !== 0 && x !== 6).map((x) => '일월화수목금토'[x]), '주말'].join(' · ')}</small>`}</span></button>`;
    }).join('')}`;
    for (const b of v.querySelectorAll<HTMLElement>('[data-dg]')) b.onclick = () => {
      const i = Number(b.dataset.dg);
      const max = Math.min(K.dgTiers, s.dg.best[i] + 1);
      const p = pop(`${title(DG[i].name, 'dungeon')}<div class="tiers">${Array.from({ length: K.dgTiers }, (_, k) => `<button class="btn${k + 1 === max ? ' gold' : ''}" type="button" data-t="${k + 1}"${k + 1 > max ? ' disabled' : ''}><b>${k + 1}</b><small>Lv.${dgLevel(k + 1)}</small></button>`).join('')}</div>`);
      for (const x of p.querySelectorAll<HTMLElement>('[data-t]')) x.onclick = () => prep('dg', i, Number(x.dataset.t));
    };
  } else {
    const reg = REGIONS[region];
    // 어려움: 보통 1지역 보스를 깬 뒤부터 고를 수 있다 (그 전에는 단추도 안 보인다)
    const hardSeen = hardRegionOpen(s, 0);
    // 지옥: 어려움 1지역 보스를 깬 뒤부터 보인다
    const hellSeen = hellRegionOpen(s, 0);
    if (!hardSeen || (diff === 'x' && !hellSeen)) diff = 'n';
    const hell = diff === 'x', hard = diff === 'h' || hell;
    const tier = hell ? 2 : hard ? 1 : 0;
    const rec = starsOf(s, tier);
    const hOpen = hardRegionOpen(s, region), xOpen = hellRegionOpen(s, region);
    const stages = Array.from({ length: 10 }, (_, k) => {
      const id = region * 10 + k;
      const ok = hard ? tierOpen(s, id, tier) : open(id);
      const next = ok && !rec[id];
      const boss = isBossStage(id);
      // 그 스테이지에 나오는 적의 얼굴 (보스 스테이지는 보스)
      const f = stageFight(id);
      const lead = boss ? reg.boss : f.waves[0][k % f.waves[0].length].c;
      return `<button class="stage${hard ? ' hard' : ''}${hell ? ' hell' : ''}${ok ? '' : ' off'}${next ? ' next' : ''}${boss ? ' boss' : ''}${ok && rec[id] ? ' done' : ''}" type="button" data-st="${id}"${ok ? '' : ' disabled'} style="left:${MAP_AT[k][0]}%;top:${MAP_AT[k][1]}%">
        ${next ? '<i class="here"></i>' : ''}<span class="sn"><img class="sf" alt="" src="${faceOf(lead)}" /></span><b>${stageName(id)}</b>${boss ? '<em>BOSS</em>' : ''}
        <span class="st3">${ok ? [1, 2, 3].map((i) => `<i class="${i <= rec[id] ? 'on' : ''}">★</i>`).join('') : lockIc()}</span></button>`;
    }).join('');
    // 지도: 지역 그림 위에 길을 따라 놓인 마디 열 개 (MAP_AT). reach = 갈 수 있는 마디 수 — 거기까지의 길이 금빛이다
    const mapBg = bgOf('stage', region * 10);
    const reach = Array.from({ length: 10 }, (_, k) => (hard ? tierOpen(s, region * 10 + k, tier) : open(region * 10 + k))).filter(Boolean).length;
    const sum = (a: number[]): number => a.slice(region * 10, region * 10 + 10).reduce((x, y) => x + y, 0);
    const got = sum(s.stars), hgot = sum(s.hstars), xgot = sum(s.xstars);
// 별은 지금 보는 난이도 것만 그림 위에. 나머지는 난이도 단추에 (세 줄을 그림 위에 쓰면 보스를 덮는다)
    const df = (name: string, on: boolean, n: number): string => (on ? `${name} <small class="dfs"><i>★</i>${n}</small>` : name);
    const dfs: [string, string][] = [['n', df('보통', hOpen, got)], ['h', df('어려움', hOpen, hgot)]];
    if (hellSeen) dfs.push(['x', df('지옥', xOpen, xgot)]);
    const diffSeg = hardSeen ? seg('df', dfs, diff) : '';
    const hardNote = hell ? (!xOpen ? `<p class="rule soft hardlock">${lockIc()}${region + 1}-10 보스를 어려움으로 깨면 열려요</p>` : `<p class="rule hardrule hellrule"><b>${HELL.affix[region].n}</b>적 모두: ${HELL.affix[region].pas.map(pasNote).join(' · ')}<span class="essn">${cur('ess', s.ess)}</span></p>`) : hard && !hOpen ? `<p class="rule soft hardlock">${lockIc()}${region + 1}-10 보스를 보통으로 깨면 열려요</p>` : hard ? `<p class="rule hardrule"><b>${HARD.affix[region].n}</b>적 모두: ${pasNote(HARD.affix[region].pas)}</p>` : '';
    v.innerHTML = `${tabs}<div class="regwrap"><div class="chips regions">${REGIONS.map((r, i) => `<button class="chip${i === region ? ' on' : ''}${open(i * 10) ? '' : ' off'}" type="button" data-rg="${i}">${open(i * 10) ? '' : lockIc()}${i + 1}. ${r.name}</button>`).join('')}</div></div>
      ${diffSeg}${hardNote}<div class="stages stagemap${hard ? ' hardgrid' : ''}${hell ? ' hellmap' : ''}${mapBg.ground ? '' : ' hall'}" style="--far:url('${mapBg.far}');--ground:${mapBg.ground ? `url('${mapBg.ground}')` : 'none'}">
        <div class="sm-plate"><b>${region + 1}. ${reg.name}</b><span class="rb-s${hell ? ' x' : hard ? ' h' : ''}"><i>★</i>${hell ? xgot : hard ? hgot : got}/30</span></div>
        <svg class="sm-path" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true"><polyline class="all" points="${MAP_AT.map((p) => p.join(',')).join(' ')}" /><polyline class="went" points="${MAP_AT.slice(0, Math.max(1, reach)).map((p) => p.join(',')).join(' ')}" /></svg>
        ${stages}</div>`;
    v.querySelector('.regions .on')?.scrollIntoView({ inline: 'center', block: 'nearest' });
    // 지금 할 스테이지가 화면 밖 (낮은 화면의 지도 아래쪽) 이면 보이는 데까지만 내린다
    v.querySelector('.stagemap .stage.next')?.scrollIntoView({ block: 'nearest' });
    // 오른쪽에 더 있다는 화살표는 끝까지 넘기면 지운다
    const rgs = v.querySelector<HTMLElement>('.regions')!;
    const atEnd = (): void => { rgs.parentElement!.classList.toggle('end', rgs.scrollLeft + rgs.clientWidth >= rgs.scrollWidth - 8); };
    atEnd();
    rgs.onscroll = atEnd;
    for (const b of v.querySelectorAll<HTMLElement>('[data-rg]')) b.onclick = () => { region = Number(b.dataset.rg); v.scrollTop = 0; draw(); };
    for (const b of v.querySelectorAll<HTMLElement>('[data-st]')) b.onclick = () => prep('stage', Number(b.dataset.st), tier);
    onSeg(v, 'df', (id) => { diff = id; draw(); });
  }
  onSeg(v, 'adv', (id) => { advTab = id; v.scrollTop = 0; draw(); if (id === 'arena') arenaEnter(); });
}

/** 스테이지 지도의 마디 자리 (지도 상자의 %, 왼쪽 아래에서 굽이굽이 올라가 오른쪽 위의 보스까지) */
const MAP_AT: [number, number][] = [[15, 90], [39, 84], [63, 90], [85, 77], [64, 65], [39, 70], [15, 57], [29, 40], [55, 46], [74, 22]];

// ───── 뽑기 ─────
/** 전설 캐릭터는 목록보다 먼저 한 명씩 크게 보여 준다 (저절로 지나간다 — 누를 것이 없다) */
function spotlight(c: string, fresh: boolean): Promise<void> {
  return new Promise((ok) => {
    const el = $('#cutin');
    flash('gold'); G.d.sfx('gacha_legend'); confetti('jackpot'); shakeApp(5);
    el.innerHTML = `<div class="spot" style="--el:${ELEM_CSS[CHAR[c].elem]}"><img alt="" src="${faceOf(c)}" /><small>${gradeName(c)}${fresh ? ' · NEW' : ''}</small><b>${CHAR[c].name}</b></div>`;
    el.classList.remove('hidden');
    window.setTimeout(() => { el.classList.add('hidden'); el.innerHTML = ''; ok(); }, 1150);
  });
}
/**
 * 소환 연출: 결과보다 먼저 마법진이 돌다가 터진다 (저절로 지나간다 — 누를 것이 없다). 빛의 색이 이번에 나온 가장 높은 등급이다:
 * 일반은 은빛 그대로, 영웅 · 전설은 도는 중에 한 단계씩 색이 올라간다 (은 → 파랑 → 금). 마법진은 CSS (style.css .summon), 그 앞에 소환 문 그림이 선다 (아래 GATE)
 */
const SUMMON_MS = [700, 1000, 1300];
/**
 * 소환 문 그림 (public/art/ui/gate_{closed,silver,blue,gold}.webp — ASSETS.md): 닫힌 문이 떨다가 열리며 빛이 쏟아지고, 빛의 색이 등급을 따라 올라간다.
 * 첫 화면에서는 받지 않는다 — 뽑기 화면에 들어올 때 미리 받아 두고 (warmGate), 넷을 다 받았을 때만 쓴다. 아직이거나 못 받았으면 전처럼 마법진만 돈다
 */
const GATE = ['closed', 'silver', 'blue', 'gold'].map((k) => UI['gate_' + k]);
let gateAsked = false, gateReady = false;
function warmGate(): void {
  if (gateAsked || GATE.some((u) => !u)) return;
  gateAsked = true;
  void Promise.all(GATE.map((u) => new Promise<void>((ok, no) => { const im = new Image(); im.onload = () => ok(); im.onerror = () => no(); im.src = u; })))
    .then(() => { gateReady = true; }, () => undefined);
}
/** 등급마다의 문 소리 (public/sfx/gate_*.mp3 — 문이 열리고 빛이 나온다). 파일이 없으면 조용히 넘어간다 */
const GATE_SFX = ['gate_common', 'gate_hero', 'gate_legend'];
function summon(best: number): Promise<void> {
  return new Promise((ok) => {
    const el = $('#cutin');
    const g = Math.min(2, Math.max(0, best));
    const gate = gateReady ? `<span class="sm-gate">${GATE.slice(0, g + 2).map((u, i) => `<img class="g${i}" alt="" src="${u}" />`).join('')}</span>` : '';
    el.innerHTML = `<div class="summon r${g}${gate ? ' art' : ''}" style="--d:${SUMMON_MS[g]}ms"><i class="sm-rays"></i><i class="sm-ring"></i><i class="sm-ring in"></i><i class="sm-orb"></i>${gate}${g ? '<i class="sm-up"></i>' : ''}${g > 1 ? '<i class="sm-up two"></i>' : ''}</div>`;
    el.classList.remove('hidden');
    G.d.sfx(GATE_SFX[g]);
    // 색이 올라가는 순간마다 한 음씩 높게
    for (let i = 1; i <= g; i++) window.setTimeout(() => { if (!el.classList.contains('hidden')) G.d.sfx('gacha_flip', 1 + i * 0.26); }, (SUMMON_MS[g] * (g === 1 ? 0.5 : i === 1 ? 0.34 : 0.62)));
    // 끝: 전설은 바로 이어지는 큰 그림이 금빛으로 번쩍이므로, 그 아래 등급만 여기서 한 번 희게
    window.setTimeout(() => { el.classList.add('hidden'); el.innerHTML = ''; if (g < 2) flash(); ok(); }, SUMMON_MS[g]);
  });
}
/** 뽑은 것을 한 장씩 보여 준다. 등급마다 빛이 다르고, '늘 건너뛰기'를 켜면 결과만 바로 보여 준다 */
export async function reveal(pulls: Pull[], head = '뽑기 결과'): Promise<void> {
  const gradeOf = (p: Pull): number => (p.pick ? 2 : p.c ? CHAR[p.c].grade : p.g ? GEAR[p.g].grade : 0);
  const best = Math.max(0, ...pulls.map(gradeOf));
  const skip = (): boolean => SETTINGS.skipGacha || calm();
  const spots = skip() ? [] : pulls.filter((x) => x.c && CHAR[x.c].grade === 2).slice(0, 3);
  // 연출 동안에는 창이 없어 아래의 뽑기 단추가 그대로 눌린다: 넘기려고 누른 손가락이 한 번 더 뽑지 않게 화면을 잠근다 (style.css body.hold)
  if (!skip()) document.body.classList.add('hold');
  try { if (!skip()) await summon(best); for (const p of spots) await spotlight(p.c!, !!p.fresh); } finally { document.body.classList.remove('hold'); }
  return new Promise((ok) => {
    if (best >= 2) flash('gold');
    if (!skip() && best >= 1) confetti(best >= 2 ? 'big' : 'win');
    const cards = pulls.map((p, i) => {
      const inner = p.pick ? `<span class="cc g2 pickc"><span class="pic"><img alt="" src="${CUR.hsel.img}" /></span><span class="nm">선택권!</span></span>`
        : p.c ? charCard(p.c, { st: 1, tag: p.fresh ? 'NEW' : '' }) : gearCard(p.g!, { tag: p.fresh ? 'NEW' : '' });
      return `<div class="flip r${gradeOf(p)}" style="animation-delay:${skip() ? 0 : i * 0.09}s">${inner}</div>`;
    }).join('');
    const label = (): string => `<i class="chk${SETTINGS.skipGacha ? ' on' : ''}"></i>연출 건너뛰기`;
    const el = pop(`${title(head, 'gacha')}<div class="cards five reveal${skip() ? ' now' : ''}${pulls.length === 1 ? ' one' : ''}">${cards}</div>${pulls.some((p) => p.pick) ? `<p class="hint">${ic('hsel')}천장 도달! 뽑기 화면에서 골라요</p>` : ''}
      <button class="btn gold big" data-close type="button">확인</button><button class="mini" id="skipAll" type="button" aria-pressed="${SETTINGS.skipGacha}">${label()}</button>`, { lock: true, closed: ok, tint: 'purple' });
    // '확인' 이 뽑기 단추와 같은 자리에 뜬다: 빠르게 이어 누른 손가락이 창을 닫고 한 번 더 뽑지 않게 잠깐 눌리지 않는다
    el.style.pointerEvents = 'none';
    window.setTimeout(() => { el.style.pointerEvents = ''; }, 500);
    // 소리: 카드마다 한 번, 끝에 가장 높은 등급의 소리 (전설을 이미 크게 보여 줬으면 한 단계 낮춰서)
    gachaSfx(pulls.length, best >= 2 && !spots.length ? 'gacha_legend' : best >= 2 || pulls.some((p) => p.c && CHAR[p.c].grade === 1) ? 'gacha_hero' : best ? 'gacha_rare' : 'gacha_common', skip(), () => el.isConnected);
    $('#skipAll', el).onclick = () => { G.d.sfx('ui_toggle', SETTINGS.skipGacha ? 0.84 : 1); setSetting('skipGacha', !SETTINGS.skipGacha); $('#skipAll', el).innerHTML = label(); $('#skipAll', el).setAttribute('aria-pressed', String(SETTINGS.skipGacha)); el.querySelector('.reveal')!.classList.add('now'); };
  });
}
/**
 * 뽑기 화면이 지금 보여 주는 픽업 (규칙 events.ts 의 featured: 주간 픽업 또는 운영자가 연 기간 한정 픽업).
 * 배너 · 확률 창 · 뽑을 때 함께 보내는 표시(pickKey)가 모두 이 하나에서 나온다 — 화면에 적힌 것과 다른 확률로 뽑히지 않는다.
 */
let pickNow: Featured | null = null;
let pickTimer = 0;
/** 픽업 몫을 글로: 1/2 = '절반은' · 3/4 = '75%는' */
const shareText = (f: Featured): string => (f.num * 2 === f.den ? '절반은' : `${Math.round((f.num * 1000) / f.den) / 10}%는`);
/** 남은 시간 글을 30초마다 고치고, 픽업이 바뀌는 시각에는 뽑기 화면을 다시 그린다 (주간 ↔ 기간 한정 · 주가 바뀜) */
function armPick(): void {
  clearTimeout(pickTimer);
  const f = pickNow;
  if (!f) return;
  pickTimer = window.setTimeout(() => {
    if (tab !== 'gacha' || inBattle()) return;
    if (now() >= f.until) return draw();
    const el = document.querySelector<HTMLElement>('#view .gleft');
    if (el) el.textContent = leftText(f.until - now()) + ' 남음';
    armPick();
  }, Math.min(30_000, Math.max(250, f.until - now() + 250)));
}
/** 확률 창이 열려 있는데 픽업이 바뀌었으면 연 채로 다시 그린다 — 적힌 확률이 늘 지금 것이게 */
function refreshRates(f: Featured): void {
  const p = document.querySelector<HTMLElement>('#overlay:not(.hidden) .pop[data-rates]');
  if (p && p.dataset.pick !== pickKey(f)) ratesPop(p.dataset.rates);
}
/**
 * 뽑기 확률 화면 (PRD '편의 기능'): 등급과 항목마다의 확률 · 천장 · 픽업. 같은 확률인 것끼리 묶어 '하나에 x%' 로 적는다.
 * 캐릭터의 숫자는 모두 규칙의 charRate (뽑는 코드 rollChar 와 같은 숫자 · 같은 갈래 — tests/pickup.test.ts 가 견준다) 에 지금의 픽업을 넣어 얻는다.
 */
function ratesPop(kind = gachaTab): void {
  const t = now(), f = featured(G.s.evc, t), up = f.c;
  // 소수 넷째 자리까지: 다른 보스 한 종의 몫처럼 작은 값이 그대로 적히게 (0.0625% 를 셋째 자리에서 끊으면 0.063% 가 된다). 끝의 0 은 적지 않는다
  const pct = (x: number): string => String(Math.round(x * 10000) / 10000) + '%';
  const nchip = (name: string, img: string, cls = ''): string => `<span class="nchip ${cls}"><img alt="" src="${img}" />${name}</span>`;
  const group = (each: number, chips: string[], lead = ''): string => `<div class="rgroup"><span class="each">${lead}하나에 <b>${pct(each)}</b></span><div class="nchips">${chips.join('')}</div></div>`;
  const rule = (tag: string, text: string): string => `<li><b>${tag}</b><span>${text}</span></li>`;
  const head = (cls: string, name: string, all: number, n: number, note = ''): string => `<div class="sec ${cls}">${name}<b class="tot">${pct(all)}</b><small>${n}종${note}</small></div>`;
  let body: string;
  if (kind === 'c') {
    const rate = (c: string, hero = false): number => charRate(c, f, hero);
    const sum = (list: readonly string[], hero = false): number => list.reduce((a, c) => a + rate(c, hero), 0);
    const cface = (c: string, cls = ''): string => nchip(CHAR[c].name, faceOf(c), cls);
    const rest = BOSSES.filter((c) => c !== up);
    const mobGroups = new Map<string, string[]>();
    for (const c of MOBS) { const k = pct(rate(c)); mobGroups.set(k, [...(mobGroups.get(k) ?? []), c]); }
    body = `<ul class="rules">${rule('×10', `앞의 9번에 영웅 이상이 없으면 10번째는 영웅 이상 확정 (전설 ${pct(sum(BOSSES, true))} · 영웅 ${pct(sum(KNIGHTS, true))})`)}
      ${rule('천장', `전설 없이 ${K.pityC - 1}번을 뽑으면 ${K.pityC}번째에 전설 보스 선택권 (전설이 나오면 다시 셈)`)}
      ${rule('픽업', f.op ? `전설이 나오면 ${shareText(f)} 기간 한정 픽업 보스<br/>${leftText(f.until - t)} 남음 · 끝나면 주간 픽업으로`
        : `전설이 나오면 ${shareText(f)} 이번 주 픽업 보스${f.until < weekEnd(t) ? `<br/>${leftText(f.until - t)} 뒤 기간 한정 픽업으로 바뀜` : ' (매주 월요일 새벽 5시에 바뀜)'}`)}</ul>
      ${head('g2', '전설 (보스)', sum(BOSSES), BOSSES.length)}${group(rate(up), [cface(up, 'up')], '픽업 · ')}${group(rate(rest[0]), rest.map((c) => cface(c)))}
      ${head('g1', '영웅 (기사)', sum(KNIGHTS), KNIGHTS.length)}${group(rate(KNIGHTS[0]), KNIGHTS.map((c) => cface(c)))}
      ${head('g0', '일반 (몬스터)', sum(MOBS), MOBS.length)}<p class="hint tl">먼저 속성 하나를 고른 뒤, 그 속성의 몬스터 중 하나가 나와요</p>${[...mobGroups.values()].map((list) => group(rate(list[0]), list.map((c) => cface(c)))).join('')}`;
  } else {
    const gl = K.rateGL / 100, gr = K.rateGR / 100, gn = 100 - gl - gr;
    body = `<ul class="rules">${rule('×10', `앞의 9번에 희귀 이상이 없으면 10번째는 희귀 이상 확정 (전설 ${pct((K.rateGL / (K.rateGL + K.rateGR)) * 100)} · 희귀 ${pct((K.rateGR / (K.rateGL + K.rateGR)) * 100)})`)}${rule('천장', `전설 없이 ${K.pityG - 1}번을 뽑으면 ${K.pityG}번째에 전설 장비 선택권`)}</ul>
      ${[2, 1, 0].map((g) => { const list = GEARS.filter((x) => x.grade === g); const all = g === 2 ? gl : g === 1 ? gr : gn; return head('g' + g, gearGradeName(list[0].id), all, list.length) + group(all / list.length, list.map((x) => nchip(x.name, icon(x.art)))); }).join('')}`;
  }
  const p = pop(`${title('뽑기 확률', 'gacha')}${seg('rt', [['c', '캐릭터 ' + CHARS.length + '종', 'tc'], ['g', '장비 ' + GEARS.length + '종', 'tg']], kind)}${body}`, { wide: true, tint: 'purple' });
  // 어느 탭 · 어느 픽업으로 그렸는지 적어 둔다 (refreshRates 가 픽업이 바뀌면 다시 그린다)
  p.dataset.rates = kind; p.dataset.pick = pickKey(f);
  onSeg(p, 'rt', (id) => ratesPop(id));
}
function pickPop(kind: 'c' | 'g' | 'h'): void {
  const list = kind === 'c' ? BOSSES.map((c) => charCard(c)) : kind === 'h' ? KNIGHTS.map((c) => charCard(c)) : GEARS.filter((g) => g.grade === 2).map((g) => gearCard(g.id));
  const p = pop(`${title(kind === 'c' ? '전설 보스 선택' : kind === 'h' ? '영웅 기사 선택' : '전설 장비 선택', 'hsel')}<div class="cards four">${list.join('')}</div>`, { wide: true, tint: 'gold' });
  for (const b of p.querySelectorAll<HTMLElement>('.cc')) b.onclick = async () => {
    const id = b.dataset.c ?? b.dataset.g!;
    const what = b.dataset.c ? `<div class="buyline"><img alt="" src="${faceOf(id)}" /><b>${CHAR[id].name}</b></div>` : `<div class="buyline"><img alt="" src="${icon(GEAR[id].art)}" /><b>${GEAR[id].name}</b></div><p>${gearStatHtml(id)}</p>`;
    if (!(await confirmPop('이것으로 할까요?', what, '받기'))) return pickPop(kind);
    const r = kind === 'h' ? await call('hero', [id]) : await call('pick', [kind, id]);
    if (r) await reveal(r.out.pulls as Pull[], '획득!');
  };
}
/** 화면이 보여 준 픽업의 표시 (규칙의 pickKey). 캐릭터 뽑기와 함께 보낸다: 서버의 픽업과 다르면 서버가 뽑지 않고 ('pickup changed') 화면을 다시 맞춘다 */
const shownPick = (): string => pickKey(pickNow ?? featured(G.s.evc, now()));
async function doPull(kind: 'c' | 'g', n: number, ticket: boolean): Promise<void> {
  G.d.sfx('gacha_pull');
  const r = await call('pull', kind === 'c' ? [kind, n, ticket, shownPick()] : [kind, n, ticket]);
  if (r) await reveal(r.out.pulls as Pull[]);
}
function drawGacha(v: HTMLElement): void {
  warmGate();
  const s = G.s, t = now();
  const f = featured(s.evc, t), up = f.c;
  pickNow = f;
  armPick();
  refreshRates(f);
  const gOpen = gearOpen(s);
  const k = gachaTab === 'g' ? 'g' : 'c';
  // 받아 둔 선택권: 한 줄에 나란히 (받을 것이 있다는 금빛 테두리) — 뽑기 버튼을 아래로 밀어내지 않게 짧게 적는다
  const pickb = (k: string, n: number, short: string, full: string): string => (n ? `<button class="btn quiet pickb" type="button" data-pick="${k}" aria-label="${full} ${n}장">${ic('hsel')}<span>${short}</span><b>×${n}</b></button>` : '');
  const picks = pickb('c', s.pickC, '보스', '전설 보스 선택권') + pickb('h', s.hsel, '영웅', '영웅 선택권') + pickb('g', s.pickG, '장비', '전설 장비 선택권');
  const rchips = (a: [string, number][]): string => `<div class="rchips">${a.map(([n, x], i) => `<span class="rchip g${2 - i}">${n} <b>${x}%</b></span>`).join('')}<button class="ibtn" type="button" id="ratesBtn" aria-label="확률 보기"><i class="info">i</i>확률</button></div>`;
  const cost = k === 'c' ? K.pullC : K.pullG, tk = k === 'c' ? s.tc : s.tg, pity = k === 'c' ? s.pc : s.pg, max = k === 'c' ? K.pityC : K.pityG;
  const free = k === 'c' && !s.free10;
  const legend = GEARS.filter((g) => g.grade === 2).slice(0, 3);
  const banner = k === 'c'
    ? `<div class="gbanner${f.op ? ' op' : ''}" style="--el:${ELEM_CSS[CHAR[up].elem]};background-image:url('${KEY_PIC}')"><i class="glow"></i><img class="gch" alt="" src="${faceOf(up)}" />
        <div class="gt"><span class="ribs"><span class="rib${f.op ? ' op' : ''}">${f.op ? '기간 한정 픽업' : 'PICK UP'}</span><span class="gleft">${leftText(f.until - t)} 남음</span></span><b>${CHAR[up].name}</b><small>${elDot(CHAR[up].elem)}전설이 나오면 ${shareText(f)} 이 보스</small></div></div>`
    : `<div class="gbanner gear" style="--el:#e0a020;background-image:url('${UI.gbanner ?? ''}')">
        <div class="gt"><span class="rib">전설 장비</span><b>${legend.map((g) => g.name).slice(0, 1).join('')} 외</b></div></div>`;
  const body = k === 'g' && !gOpen ? `<p class="locknote">${lockIc()}1-${K.gearOpen} 클리어 뒤 열려요</p>` : `
    ${k === 'c' ? rchips([['전설', K.rateBoss / 100], ['영웅', K.rateKnight / 100], ['일반', 100 - K.rateBoss / 100 - K.rateKnight / 100]]) : rchips([['전설', K.rateGL / 100], ['희귀', K.rateGR / 100], ['일반', 100 - K.rateGL / 100 - K.rateGR / 100]])}
    <div class="pityrow" aria-label="전설 확정까지 ${max - pity}번"><span>천장</span><div class="pbar gold pity"><i style="width:${(pity * 100) / max}%"></i><b>${pity} / ${max}</b></div><img alt="전설 선택권" src="${CUR.hsel.img}" /></div>
    ${free ? '<button class="btn gold big" id="free10" type="button">처음 10번 무료!</button>' : ''}
    <div class="two pulls"><button class="btn${free ? '' : ' gold'} pullb" type="button" data-pull="${k}:10:0"><em class="sure">${k === 'c' ? '영웅' : '희귀'} 이상 1 확정</em><b>×10</b>${cur('dia', cost * 10)}</button><button class="btn pullb" type="button" data-pull="${k}:1:0"><b>×1</b>${cur('dia', cost)}</button></div>
    ${tk ? `<div class="two"><button class="btn quiet" type="button" data-pull="${k}:10:1"${tk < 10 ? ' disabled' : ''}>${cur(k === 'c' ? 'tc' : 'tg', '×10')}</button><button class="btn quiet" type="button" data-pull="${k}:1:1">${cur(k === 'c' ? 'tc' : 'tg', '×1')}<small>${tk}장</small></button></div>` : ''}`;
  v.innerHTML = `${seg('ga', [['c', '캐릭터', 'tc'], ['g', '장비', 'tg']], k)}${banner}${picks ? `<div class="pickrow">${picks}</div>` : ''}${body}`;
  onSeg(v, 'ga', (id) => { gachaTab = id; v.scrollTop = 0; draw(); });
  const rb = v.querySelector<HTMLElement>('#ratesBtn');
  if (rb) rb.onclick = () => ratesPop(k);
  const fb = v.querySelector<HTMLElement>('#free10');
  if (fb) fb.onclick = async () => { G.d.sfx('gacha_pull'); const r = await call('free10', [shownPick()]); if (r) await reveal(r.out.pulls as Pull[], '무료 10번 뽑기'); };
  for (const b of v.querySelectorAll<HTMLElement>('[data-pull]')) b.onclick = () => { const [kk, n, t] = b.dataset.pull!.split(':'); void doPull(kk as 'c' | 'g', Number(n), t === '1'); };
  for (const b of v.querySelectorAll<HTMLElement>('[data-pick]')) b.onclick = () => pickPop(b.dataset.pick as 'c' | 'g' | 'h');
}

// ───── 상점 (해피코인) ─────
async function buy(name: string, gets: string, coin: number, action: 'buyDia' | 'buySub' | 'buyPkg' | 'passBuy', args: unknown[]): Promise<void> {
  if (G.sia < coin) { G.d.sfx('ui_deny'); return showToast('해피코인이 부족해요 (가진 것 ' + num(G.sia) + ')', 2400); }
  if (!(await confirmPop(name, `<div class="buyline">${gets}</div><p class="pay">${cur('sia', coin)}<small>가진 것 ${num(G.sia)}</small></p>`, '사기'))) return;
  const r = await call(action, args);
  if (r) { G.d.sfx('buy'); flash('gold'); if (r.out.reward) gotToast(r.out.reward as never); else showToast('샀어요!'); }
}
function drawShop(v: HTMLElement): void {
  const s = G.s, t = G.d.api.now();
  const days = (k: 'n' | 'p'): string => (subOn(s, k, t) ? `<span class="left">${Math.ceil((s.sub[k] - t) / 86_400_000)}일 남음</span>` : '');
  const price = (id: string, coin: number, off = ''): string => `<button class="price" type="button" data-buy="${id}"${off ? ' disabled' : ''}>${off || cur('sia', coin)}</button>`;
  const card = (id: string, cls: string, img: string, name: string, body: string, coin: number, off = '', rib = ''): string =>
    `<div class="pcard ${cls}">${rib ? `<span class="rib">${rib}</span>` : ''}<img class="pimg" alt="" src="${img}" /><b class="pn">${name}</b><div class="pbody">${body}</div>${price(id, coin, off)}</div>`;
  const sub = (x: { now: number; day: number; sweep: number; dg?: number }): string =>
    `<span>바로 ${cur('dia', x.now)}</span><span>매일 ${cur('dia', x.day)}</span><span>${ic('sweep')}소탕 +${x.sweep}</span>${x.dg ? `<span>${ic('dungeon')}던전 +${x.dg}</span>` : ''}`;
  const bestI = K.diaPacks.reduce((b, p, i) => (p[1] * K.diaPacks[b][0] > K.diaPacks[b][1] * p[0] ? i : b), 0);
  const BODY: Record<string, string> = {
    pkg: rewardTiles({ dia: K.pkgFirst.dia, tc: K.pkgFirst.tc, gold: K.pkgFirst.gold, exp: K.pkgFirst.exp }),
    subn: sub(K.subN), subp: sub(K.subP),
    passn: `<span>${ic('tc')}뽑기권</span><span>${ic('dia')}다이아</span><span>${ic('stone')}강화석</span>`,
    passp: `<span>${ic('tg')}장비 뽑기권</span><span>${ic('dia')}다이아</span><span>${ic('hsel')}Lv.30 영웅 선택권</span>`,
  };
  const list = shopTab === 'sub'
    ? `<div class="pgrid">${card('subn', 'sub', icon('sub_n'), '일반' + days('n'), BODY.subn, K.subN.coin)}${card('subp', 'sub prem', icon('sub_p'), '프리미엄' + days('p'), BODY.subp, K.subP.coin)}</div><p class="shopnote">${K.subDays}일 동안, 접속한 날마다 우편으로 받아요</p>`
    : shopTab === 'pass'
      ? `<div class="pgrid">${card('passn', 'pass', icon('pass'), '일반 패스', BODY.passn, K.passN, s.pass.bn ? '구매함' : '')}${card('passp', 'pass prem', icon('pass_p'), '프리미엄 패스', BODY.passp, K.passP, s.pass.bp ? '구매함' : '')}</div><p class="shopnote">보상은 더보기 → 시즌 패스에서 받아요</p>`
      : `${s.pkg ? '' : `<div class="pcard wide pkg"><span class="rib">첫 구매 · 한 번만</span><img class="pimg" alt="" src="${CUR.hsel.img}" /><div class="pkw"><b class="pn">모험가 패키지</b>${BODY.pkg}</div>${price('pkg', K.pkgFirst.coin)}</div>`}
        <div class="pgrid">${K.diaPacks.map((p, i) => card('dia' + i, 'dia', icon('dia_' + (i + 1)), cur('dia', p[1]), p[1] > p[0] ? `<span class="bonus">+${p[1] - p[0]} 보너스</span>` : '<span class="bonus none"></span>', p[0], '', i === bestI && p[1] > p[0] ? 'BEST' : '')).join('')}</div>
        ${s.pkg ? `<p class="shopnote">모험가 패키지: 구매함</p>` : ''}`;
  // 머리 그림 (누를 수 없다) 아래 띠에 안내 한 줄
  v.innerHTML = `<div class="vhead" style="background-image:url('${UI.hd_shop ?? ''}')"><p class="shopnote">${ic('happycoin')}해피코인으로 사요 · 이 게임에서는 얻을 수 없어요</p></div>${seg('sh', [['dia', '다이아', 'dia'], ['sub', '월정액', 'sub_n'], ['pass', '패스', 'pass']], shopTab)}${list}`;
  onSeg(v, 'sh', (id) => { shopTab = id; v.scrollTop = 0; draw(); });
  for (const b of v.querySelectorAll<HTMLElement>('[data-buy]')) b.onclick = () => {
    const id = b.dataset.buy!;
    const col = (x: string): string => `<span class="getcol">${x}</span>`;
    if (id === 'pkg') void buy('모험가 패키지', BODY.pkg, K.pkgFirst.coin, 'buyPkg', []);
    else if (id === 'subn') void buy(`일반 월정액 (${K.subDays}일)`, col(BODY.subn), K.subN.coin, 'buySub', ['n']);
    else if (id === 'subp') void buy(`프리미엄 월정액 (${K.subDays}일)`, col(BODY.subp), K.subP.coin, 'buySub', ['p']);
    else if (id === 'passn') void buy('일반 패스', col(BODY.passn), K.passN, 'passBuy', ['n']);
    else if (id === 'passp') void buy('프리미엄 패스', col(BODY.passp), K.passP, 'passBuy', ['p']);
    else { const i = Number(id.slice(3)); void buy('다이아', `<img alt="" src="${icon('dia_' + (i + 1))}" /><b>${cur('dia', K.diaPacks[i][1])}</b>`, K.diaPacks[i][0], 'buyDia', [i]); }
  };
}

// ───── 시작 ─────
function starterPop(): void {
  const p = pop(`${title('함께할 기사를 골라요', 'guild')}
    <div class="picks two2">${STARTERS.map((c) => { const d = CHAR[c]; return `<button class="opt col" type="button" data-s="${c}" id="pick_${c}" style="--el:${ELEM_CSS[d.elem]}"><img alt="" src="${faceOf(c)}" /><b>${d.name}</b>${roleTag(d.role)}<small>${TRAIT_NOTE[d.elem]}</small>${strongIcons(d.elem)}</button>`; }).join('')}</div>
    <p><small>나머지 기사도 뽑기로 만나요</small></p>`, { lock: true });
  for (const b of p.querySelectorAll<HTMLElement>('[data-s]')) b.onclick = async () => {
    // 답만 못 받았을 수 있다: 다시 읽어 서버에 이미 골라져 있으면 그대로 이어 간다 (그러지 않으면 누를 때마다 '이미 받았어요' 만 뜨는 창에 갇힌다)
    if (!(await call('starter', [b.dataset.s])) && !G.s.starter) await call('ping', [], true);
    if (!G.s.starter) return starterPop();
    closePop();
    G.d.sfx('job_up');
    // 처음 온 사람은 여기서부터 튜토리얼이 손잡고 간다 (첫 뽑기 · 편성을 직접 눌러 본다 — ui/tut.ts). 아니면 전처럼 대신 해 준다
    if (startTut()) return;
    await welcome();
  };
}
/** 뽑은 동료로 팀의 빈 자리를 채운다 (등급이 높은 동료부터 · 앞줄에 설 캐릭터가 앞으로) */
async function fillTeam(): Promise<void> {
  const s = G.s;
  const team = s.team.slice();
  if (!team.includes(0)) return;
  const seen = new Set(team.map((u) => s.chars.find((x) => x.u === u)?.c));
  for (const ch of s.chars.slice().sort((a, z) => CHAR[z.c].grade - CHAR[a.c].grade)) { if (seen.has(ch.c)) continue; const i = team.indexOf(0); if (i < 0) break; team[i] = ch.u; seen.add(ch.c); }
  const rank = (u: number): number => { const c = s.chars.find((x) => x.u === u); return c ? frontRank(c.c) : 99; };
  team.sort((a, z) => rank(a) - rank(z));
  await call('team', [team], true);
}
/** 환영 선물: 무료 10번을 뽑아 보여 주고 팀까지 채운다 (튜토리얼을 하지 않거나 건너뛴 사람) */
async function welcome(): Promise<void> {
  if (!G.s.free10) {
    // 지금의 픽업을 같이 보낸다 (뽑기 화면의 단추와 같은 약속 — 운영자 픽업 동안에는 이 표시가 없으면 서버가 뽑아 주지 않는다)
    const r = await call('free10', [pickKey(featured(G.s.evc, now()))]);
    if (r) await reveal(r.out.pulls as Pull[], '환영 선물 · 무료 10번');
  }
  await fillTeam();
  showToast('팀 준비 끝! 1-1부터', 1600);
}
export function startUi(deps: Deps): void {
  G.d = deps; G.s = deps.first.state; G.sia = deps.first.sia;
  G.redraw = draw;
  NAV.grow = (u) => { tab = 'team'; hideToast(); view().scrollTop = 0; openChar(u, 'grow'); draw(); };
  NAV.gear = (u) => { tab = 'team'; hideToast(); view().scrollTop = 0; openChar(u, 'gear'); draw(); };
  NAV.team = () => { tab = 'team'; hideToast(); view().scrollTop = 0; showTeam(); draw(); };
  NAV.fill = fillTeam;
  NAV.welcome = welcome;
  for (const im of document.querySelectorAll<HTMLImageElement>('img[data-icon]')) im.src = icon(im.dataset.icon!);
  for (const im of document.querySelectorAll<HTMLImageElement>('img[data-item]')) im.src = icon(im.dataset.item!);
  for (const b of document.querySelectorAll<HTMLElement>('#tabs .tab')) b.onclick = () => { tab = b.dataset.tab as Tab; G.d.sfx('ui_tab'); hideToast(); view().scrollTop = 0; draw(); };
  $('#mailBtn').onclick = openMail;
  $('#attendBtn').onclick = openAttend;
  $('#curSia').title = LOCAL_MODE ? '테스트용 해피코인' : '';
  // 재화를 누르면 정확한 수를 알려 준다
  $('#curDia').onclick = () => showToast(cur('dia', G.s.dia));
  $('#curGold').onclick = () => showToast(cur('gold', G.s.gold));
  bindBattle();
  bindTapSpark();
  // 가장 멀리 간 지역부터 보여 준다
  region = Math.min(REGIONS.length - 1, Math.floor(G.s.stars.filter((x) => x > 0).length / 10));
  draw();
  // 날이 바뀌면 (새벽 5시) 다시 읽는다
  window.setInterval(() => { if (!document.hidden && !inBattle() && !G.busy) void call('ping', [], true); }, 5 * 60_000);
  // 화면으로 돌아왔을 때: 방금(30초 안) 서버 답을 받았으면 다시 묻지 않는다
  document.addEventListener('visibilitychange', () => { if (!document.hidden && !inBattle() && !G.busy && Date.now() - lastReply > 30_000) void call('ping', [], true); });
  if (!G.s.starter) starterPop();
  else if (G.s.run) {
    const run = G.s.run;
    // 아레나는 이어서 하지 못한다: 같은 씨앗의 판을 처음부터 다시 해 볼 수 있으면 질 것 같을 때마다 나갔다 들어오게 된다 → 나간 것과 같이 패배
    if (run.k === 'arena') void call('quit', [], true).then((r) => arenaForfeit(r?.out));
    else void confirmPop('하던 전투가 있어요', '<p>그 전투를 처음부터 다시 할까요?</p>', '다시 하기').then((yes) => { if (yes) void fight(run.k, run.id, run.tier, true); else void call('quit', [], true); });
  } else if (startTut()) { /* 튜토리얼을 하다 나간 사람: 하던 곳부터 잇는다 (출석 창은 다음에 들어올 때) */ }
  else if (dots(G.s, G.d.api.now()).attend) openAttend();
  void playStory;
}
