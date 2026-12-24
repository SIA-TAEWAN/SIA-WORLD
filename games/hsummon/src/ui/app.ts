/** 화면의 뼈대: 재화 줄 · 탭 다섯 · 모험 · 뽑기 · 상점. 기사단은 team.ts, 더보기의 창들은 more.ts */
import {
  BOSSES, CHAR, DG, GEAR, GEARS, K, KNIGHTS, REGIONS, RULE_NOTE, STARTERS, ELEM_NAME, STRONG, TRAIT_NOTE, ROLE,
  CHARS, MOBS, ELEMS, edge, dgFight, dgLevel, isBossStage, pickupOf, powerOf, stageFight, stageLevel, stageName, towerFight, towerLevel, towerRule, frontRank, type Fight,
} from '../../../../supabase/functions/_shared/hsummon/data.ts';
import {
  dgMax, dgOpen, dgOpenToday, dots, gearOpen, isWeekend, specOf, stageOpen, subOn, sweepMax, teamSpecs, towerOpen, towerWeekDia, type Pull,
} from '../../../../supabase/functions/_shared/hsummon/rules.ts';
import { LOCAL_MODE } from '../net/local';
import { faceOf } from '../battle/looks';
import { $, calm, CUR, G, call, charCard, closePop, confirmPop, cur, elDot, flash, gearCard, gearStat, gotToast, gradeName, gearGradeName, icon, num, pop, showToast, type Deps } from './core';
import { SETTINGS, setSetting } from '../settings';
import { bindTapSpark, confetti, roll, shakeApp } from './fx';
import { bindBattle, fight, inBattle, playStory } from './fight';
import { drawTeam } from './team';
import { drawMore, openAttend, openMail } from './more';

export { showToast };
type Tab = 'adv' | 'team' | 'gacha' | 'shop' | 'more';
let tab: Tab = 'adv';
let region = 0;
const view = (): HTMLElement => $('#view');
/** 재화 줄: 큰 수는 만 단위로 */
const short = (n: number): string => (n >= 1_000_000 ? num(n / 10_000) + '만' : num(n));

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
  const d = dots(s, G.d.api.now());
  $('#mailBtn .dot').classList.toggle('hidden', !d.mail);
  $('#attendBtn .dot').classList.toggle('hidden', !d.attend);
  $('#tabTeam .dot').classList.toggle('hidden', !d.fuse);
  $('#tabGacha .dot').classList.toggle('hidden', !d.pick);
  $('#tabMore .dot').classList.toggle('hidden', !(d.mission || d.ach || d.dex || d.pass || d.newbie));
}
function draw(): void {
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
  return `<div class="cards five">${out.join('')}</div>`;
};
const myPower = (): number => teamSpecs(G.s).reduce((a, x) => a + (x ? powerOf(x) : 0), 0);
const foePower = (f: Fight): number => Math.max(...f.waves.map((w) => w.reduce((a, x) => a + powerOf(x), 0)));
/**
 * 추천 편성 (PRD '편의 기능'): 그 전투의 적 원소에 유리하고 역할이 고른 네 명. 캐릭터 종류마다 가장 센 한 명만 본다.
 * 점수 = 전투력 × (1 + 상성 평균 × K.edge%). 앞줄에 설 근접이 하나는 있게 하고, 지원 · 제어가 크게 처지지 않으면 하나 넣는다.
 */
export function recommendTeam(f: Fight): number[] {
  const s = G.s;
  const foes = f.waves.flat().map((x) => CHAR[x.c].elem);
  const best = new Map<string, { u: number; c: string; score: number }>();
  for (const ch of s.chars) {
    const e = CHAR[ch.c].elem;
    const adv = foes.reduce((a, fe) => a + edge(e, fe) - edge(fe, e), 0) / Math.max(1, foes.length * 2);
    const score = Math.floor((powerOf(specOf(s, ch)) * (100 + Math.round(K.edge * adv))) / 100);
    const old = best.get(ch.c);
    if (!old || score > old.score) best.set(ch.c, { u: ch.u, c: ch.c, score });
  }
  const all = [...best.values()].sort((a, z) => z.score - a.score);
  const pick = all.slice(0, 4);
  const rest = all.slice(4);
  const melee = (x: { c: string }): boolean => !ROLE[CHAR[x.c].role].ranged;
  const helper = (x: { c: string }): boolean => CHAR[x.c].role === 'support' || CHAR[x.c].role === 'control';
  const swapIn = (ok: (x: { c: string }) => boolean, floor: number): void => {
    if (pick.length < 4 || pick.some(ok)) return;
    const cand = rest.find(ok);
    const last = pick[pick.length - 1];
    if (!cand || cand.score * 100 < last.score * floor) return;
    // 가장 약한 자리를 바꾸되, 하나뿐인 근접은 남긴다
    const i = [...pick.keys()].reverse().find((k) => !(melee(pick[k]) && pick.filter(melee).length === 1)) ?? pick.length - 1;
    rest.splice(rest.indexOf(cand), 1);
    pick[i] = cand;
  };
  swapIn(melee, 0);
  swapIn(helper, 70);
  pick.sort((a, z) => frontRank(a.c) - frontRank(z.c));
  const team = pick.map((x) => x.u);
  while (team.length < 4) team.push(0);
  return team;
}
function prep(kind: 'stage' | 'tower' | 'dg', id: number, tier = 0): void {
  const s = G.s, t = G.d.api.now();
  const f = kind === 'stage' ? stageFight(id) : kind === 'tower' ? towerFight(id) : dgFight(id, tier);
  const lv = kind === 'stage' ? stageLevel(id) : kind === 'tower' ? towerLevel(id) : dgLevel(tier);
  const title = kind === 'stage' ? stageName(id) + ' ' + REGIONS[Math.floor(id / 10)].name : kind === 'tower' ? '끝없는 탑 ' + id + '층' : DG[id].name + ' ' + tier + '단계';
  const mine = myPower(), theirs = foePower(f);
  const left = sweepMax(s, t) - s.sweep.used;
  const canSweep = kind === 'stage' && s.stars[id] >= 3;
  const dgLeft = kind === 'dg' ? dgMax(s, t) - s.dg.used[id] : 0;
  const team = s.team.map((u) => { const ch = s.chars.find((c) => c.u === u); return ch ? charCard(ch.c, { st: ch.st, lv: ch.lv, tr: ch.tr, cls: 'small' }) : '<span class="cc small empty"></span>'; }).join('');
  const p = pop(`<h2>${title}</h2>
    <p><small>권장 레벨 ${lv} · 적 ${f.waves.length}번${f.boss ? ' · 보스' : ''}${f.rule ? '<br/>' + RULE_NOTE[f.rule] : ''}</small></p>${foes(f)}
    <div class="vs"><span>내 팀 <b class="${mine >= theirs ? 'up' : 'down'}">${num(mine)}</b></span><span>적 <b>${num(theirs)}</b></span></div>
    <div class="cards four">${team}</div>
    <button class="btn" id="reco" type="button">추천 편성 (적 원소에 맞춰)</button>
    ${kind === 'dg' ? `<p><small>오늘 남은 횟수 ${dgLeft}${isWeekend(s.day) ? ' · 주말 보상 2배' : ''}</small></p>` : ''}
    <button class="btn gold big" id="go" type="button"${kind === 'dg' && dgLeft <= 0 ? ' disabled' : ''}>전투 시작</button>
    ${canSweep ? `<div class="three"><button class="btn" data-sw="1" type="button">소탕 ×1</button><button class="btn" data-sw="5" type="button">소탕 ×5</button><button class="btn" data-sw="10" type="button">소탕 ×10</button></div>
      <p><small>오늘 남은 소탕 ${left}회 ${s.sweep.bought < K.sweepBuyMax ? `<button class="mini inline" id="swBuy" type="button">+${K.sweepBuyN}회 (다이아 ${K.sweepBuyDia})</button>` : ''}</small></p>` : kind === 'stage' ? '<p><small>별 3개로 깨면 소탕할 수 있어요</small></p>' : ''}
    ${kind === 'dg' && tier <= s.dg.best[id] ? '<button class="btn" id="dgSw" type="button"' + (dgLeft <= 0 ? ' disabled' : '') + '>소탕 (바로 보상)</button>' : ''}
    <button class="btn" data-close type="button">닫기</button>`);
  $('#go', p).onclick = () => { void fight(kind, id, tier); };
  $('#reco', p).onclick = async () => {
    const t = recommendTeam(f);
    if (t.every((u, i) => u === s.team[i])) return showToast('지금 팀이 추천 편성이에요');
    if (await call('team', [t])) { G.d.sfx('button'); showToast('추천 편성으로 바꿨어요'); prep(kind, id, tier); }
  };
  for (const b of p.querySelectorAll<HTMLElement>('[data-sw]')) b.onclick = async () => { const r = await call('sweep', [id, Number(b.dataset.sw)]); if (r) { gotToast(r.out.reward as never); prep(kind, id, tier); } };
  const buy = p.querySelector<HTMLElement>('#swBuy');
  if (buy) buy.onclick = async () => { if (await call('sweepBuy')) prep(kind, id, tier); };
  const ds = p.querySelector<HTMLElement>('#dgSw');
  if (ds) ds.onclick = async () => { const r = await call('dgSweep', [id, tier]); if (r) { gotToast(r.out.reward as never); prep(kind, id, tier); } };
}
function drawAdv(v: HTMLElement): void {
  const s = G.s, t = G.d.api.now();
  const reg = REGIONS[region];
  const open = (i: number): boolean => stageOpen(s, i);
  const stages = Array.from({ length: 10 }, (_, k) => {
    const id = region * 10 + k;
    const ok = open(id);
    const next = ok && !s.stars[id];
    return `<button class="stage${ok ? '' : ' off'}${next ? ' next' : ''}${isBossStage(id) ? ' boss' : ''}" type="button" data-st="${id}"${ok ? '' : ' disabled'}>
      ${isBossStage(id) ? `<img alt="" src="${faceOf(reg.boss)}" />` : k === 4 ? `<img alt="" src="${faceOf(reg.mobs[(5) % 3])}" />` : ''}<b>${stageName(id)}</b>
      <span class="st3">${ok ? [1, 2, 3].map((i) => `<i class="${i <= s.stars[id] ? 'on' : ''}">★</i>`).join('') : '<img class="lockic" alt="잠김" src="' + icon('lock') + '" />'}</span></button>`;
  }).join('');
  const tOpen = towerOpen(s), dOpen = dgOpen(s);
  const dgs = DG.map((d, i) => {
    const today = dgOpenToday(i, s.day);
    const left = dgMax(s, t) - s.dg.used[i];
    return `<button class="row plate${dOpen && today ? '' : ' off'}" type="button" data-dg="${i}"${dOpen && today ? '' : ' disabled'}><img alt="" src="${faceOf(d.boss)}" /><span><b>${d.name}</b><small>${d.note} · ${!dOpen ? '1-' + K.dgOpen + ' 클리어 뒤 열려요' : today ? '오늘 ' + left + '회 남음' : '오늘은 쉬는 날 (' + d.days.map((x) => '일월화수목금토'[x]).join('·') + ')'}</small></span></button>`;
  }).join('');
  v.innerHTML = `<div class="chips regions">${REGIONS.map((r, i) => `<button class="chip${i === region ? ' on' : ''}${open(i * 10) ? '' : ' off'}" type="button" data-rg="${i}">${i + 1}. ${r.name}</button>`).join('')}</div>
    <div class="plate regionhead"><b>${region + 1}. ${reg.name}</b><small>${reg.story}</small><span class="regmobs">${reg.mobs.map((m) => `<img alt="" src="${faceOf(m)}" />`).join('')}<img class="b" alt="" src="${faceOf(reg.boss)}" /></span></div>
    <div class="stages">${stages}</div>
    <div class="sec">끝없는 탑<small>${tOpen ? '최고 ' + s.tower.best + '층 · 이번 주 보상 다이아 ' + towerWeekDia(s.tower.best) : '2-10 클리어 뒤 열려요'}</small></div>
    <button class="row plate${tOpen ? '' : ' off'}" type="button" id="towerBtn"${tOpen ? '' : ' disabled'}><img alt="" src="${icon('tower')}" /><span><b>${s.tower.best + 1}층 도전</b><small>${towerRule(s.tower.best + 1) ? RULE_NOTE[towerRule(s.tower.best + 1)] : '5층마다 보스 · 10층마다 특별 규칙'}</small></span></button>
    <div class="sec">일일 던전<small>${isWeekend(s.day) ? '주말: 모두 열림 · 보상 2배' : '요일마다 다른 던전'}</small></div>${dgs}`;
  for (const b of v.querySelectorAll<HTMLElement>('[data-rg]')) b.onclick = () => { region = Number(b.dataset.rg); v.scrollTop = 0; draw(); };
  for (const b of v.querySelectorAll<HTMLElement>('[data-st]')) b.onclick = () => prep('stage', Number(b.dataset.st));
  $('#towerBtn', v).onclick = () => prep('tower', s.tower.best + 1);
  for (const b of v.querySelectorAll<HTMLElement>('[data-dg]')) b.onclick = () => {
    const i = Number(b.dataset.dg);
    const max = Math.min(K.dgTiers, s.dg.best[i] + 1);
    const p = pop(`<h2>${DG[i].name}</h2><p><small>단계를 골라요 (깬 단계는 소탕할 수 있어요)</small></p><div class="tiers">${Array.from({ length: K.dgTiers }, (_, k) => `<button class="btn${k + 1 === max ? ' gold' : ''}" type="button" data-t="${k + 1}"${k + 1 > max ? ' disabled' : ''}>${k + 1}단계<br/>Lv.${dgLevel(k + 1)}</button>`).join('')}</div><button class="btn" data-close type="button">닫기</button>`);
    for (const x of p.querySelectorAll<HTMLElement>('[data-t]')) x.onclick = () => prep('dg', i, Number(x.dataset.t));
  };
}

// ───── 뽑기 ─────
/** 전설 캐릭터는 목록보다 먼저 한 명씩 크게 보여 준다 (저절로 지나간다 — 누를 것이 없다) */
function spotlight(c: string, fresh: boolean): Promise<void> {
  return new Promise((ok) => {
    const el = $('#cutin');
    flash('gold'); G.d.sfx('job_up'); confetti('jackpot'); shakeApp(5);
    el.innerHTML = `<div class="spot"><img alt="" src="${faceOf(c)}" /><small>${gradeName(c)}${fresh ? ' · NEW' : ''}</small><b>${CHAR[c].name}</b></div>`;
    el.classList.remove('hidden');
    window.setTimeout(() => { el.classList.add('hidden'); el.innerHTML = ''; ok(); }, 1150);
  });
}
/** 뽑은 것을 한 장씩 보여 준다. 등급마다 빛이 다르고, '늘 건너뛰기'를 켜면 결과만 바로 보여 준다 */
export async function reveal(pulls: Pull[], title = '뽑기 결과'): Promise<void> {
  const gradeOf = (p: Pull): number => (p.pick ? 2 : p.c ? CHAR[p.c].grade : p.g ? GEAR[p.g].grade : 0);
  const best = Math.max(0, ...pulls.map(gradeOf));
  const skip = (): boolean => SETTINGS.skipGacha || calm();
  if (!skip()) for (const p of pulls.filter((x) => x.c && CHAR[x.c].grade === 2).slice(0, 3)) await spotlight(p.c!, !!p.fresh);
  return new Promise((ok) => {
    if (best >= 2) { flash('gold'); G.d.sfx('job_up'); } else G.d.sfx(best ? 'levelup' : 'coin');
    if (!skip() && best >= 1) confetti(best >= 2 ? 'big' : 'win');
    const cards = pulls.map((p, i) => {
      const inner = p.pick ? `<span class="cc g2 pickc"><span class="pic"><img alt="" src="${CUR.hsel.img}" /></span><span class="nm">선택권!</span></span>`
        : p.c ? charCard(p.c, { st: 1, tag: p.fresh ? 'NEW' : '' }) : gearCard(p.g!, { tag: p.fresh ? 'NEW' : '' });
      return `<div class="flip r${gradeOf(p)}" style="animation-delay:${skip() ? 0 : i * 0.09}s">${inner}</div>`;
    }).join('');
    const label = (): string => '연출 늘 건너뛰기 <b>' + (SETTINGS.skipGacha ? '켬' : '끔') + '</b>';
    const el = pop(`<h2>${title}</h2><div class="cards five reveal${skip() ? ' now' : ''}">${cards}</div>${pulls.some((p) => p.pick) ? '<p><small>천장 도달! 뽑기 화면에서 원하는 것을 고르세요.</small></p>' : ''}
      <button class="btn gold" data-close type="button">확인</button><button class="mini" id="skipAll" type="button">${label()}</button>`, { lock: true, closed: ok });
    $('#skipAll', el).onclick = () => { setSetting('skipGacha', !SETTINGS.skipGacha); $('#skipAll', el).innerHTML = label(); el.querySelector('.reveal')!.classList.add('now'); };
  });
}
/** 뽑기 확률 화면 (PRD '편의 기능'): 등급과 항목마다의 확률 · 천장 · 픽업. 숫자는 규칙(K)에서 그대로 계산한다 */
function ratesPop(): void {
  const up = pickupOf(G.s.week);
  const pct = (x: number): string => String(Math.round(x * 1000) / 1000) + '%';
  const row = (name: string, x: number, mark = ''): string => `<span class="rate${mark ? ' up' : ''}"><span>${name}${mark}</span><b>${pct(x)}</b></span>`;
  const boss = K.rateBoss / 100, knight = K.rateKnight / 100, mob = 100 - boss - knight;
  const bosses = BOSSES.map((c) => row(CHAR[c].name, c === up ? boss / 2 : boss / 2 / (BOSSES.length - 1), c === up ? ' ★픽업' : '')).join('');
  const knights = KNIGHTS.map((c) => row(CHAR[c].name, knight / KNIGHTS.length)).join('');
  const mobs = MOBS.map((c) => row(CHAR[c].name, mob / ELEMS.length / MOBS.filter((m) => CHAR[m].elem === CHAR[c].elem).length)).join('');
  const gl = K.rateGL / 100, gr = K.rateGR / 100, gn = 100 - gl - gr;
  const gears = [2, 1, 0].map((g) => { const list = GEARS.filter((x) => x.grade === g); const each = (g === 2 ? gl : g === 1 ? gr : gn) / list.length; return `<div class="sec">${gearGradeName(list[0].id)} ${pct(g === 2 ? gl : g === 1 ? gr : gn)}<small>${list.length}종 · 하나에 ${pct(each)}</small></div><div class="rates">${list.map((x) => row(x.name, each)).join('')}</div>`; }).join('');
  const sure = Math.round((K.rateBoss * 1000) / (K.rateBoss + K.rateKnight)) / 10;
  pop(`<h2>뽑기 확률</h2>
    <div class="sec">캐릭터 뽑기<small>${CHARS.length}종</small></div>
    <p class="note">10번 뽑기: 앞의 9번에 영웅 이상이 없으면 10번째는 영웅 이상 확정 (전설 ${sure}% · 영웅 ${Math.round((100 - sure) * 10) / 10}%)<br/>
      천장: 전설 없이 ${K.pityC - 1}번을 뽑으면 ${K.pityC}번째에 전설 보스 선택권 (전설이 나오면 다시 셈)<br/>
      픽업: 전설이 나오면 절반은 이번 주 픽업 보스 (매주 월요일 새벽 5시에 바뀜)</p>
    <div class="sec">전설 (보스) ${pct(boss)}</div><div class="rates">${bosses}</div>
    <div class="sec">영웅 (기사) ${pct(knight)}</div><div class="rates">${knights}</div>
    <div class="sec">일반 (몬스터) ${pct(mob)}<small>속성을 고른 뒤 그 속성의 몬스터 중 하나</small></div><div class="rates">${mobs}</div>
    <div class="sec">장비 뽑기<small>${GEARS.length}종</small></div>
    <p class="note">10번 뽑기: 10번째는 희귀 이상 확정 · 천장: 전설 없이 ${K.pityG - 1}번을 뽑으면 ${K.pityG}번째에 전설 장비 선택권</p>${gears}
    <button class="btn" data-close type="button">닫기</button>`, { wide: true });
}
function pickPop(kind: 'c' | 'g' | 'h'): void {
  const list = kind === 'c' ? BOSSES.map((c) => charCard(c)) : kind === 'h' ? KNIGHTS.map((c) => charCard(c)) : GEARS.filter((g) => g.grade === 2).map((g) => gearCard(g.id));
  const p = pop(`<h2>${kind === 'c' ? '전설 보스 선택' : kind === 'h' ? '영웅 기사 선택' : '전설 장비 선택'}</h2><p><small>하나를 골라요</small></p><div class="cards five">${list.join('')}</div><button class="btn" data-close type="button">닫기</button>`, { wide: true });
  for (const b of p.querySelectorAll<HTMLElement>('.cc')) b.onclick = async () => {
    const id = b.dataset.c ?? b.dataset.g!;
    const name = b.dataset.c ? CHAR[id].name : GEAR[id].name + ' — ' + gearStat(id);
    if (!(await confirmPop('이것으로 할까요?', name, '받기'))) return pickPop(kind);
    const r = kind === 'h' ? await call('hero', [id]) : await call('pick', [kind, id]);
    if (r) await reveal(r.out.pulls as Pull[], '획득!');
  };
}
async function doPull(kind: 'c' | 'g', n: number, ticket: boolean): Promise<void> {
  const r = await call('pull', [kind, n, ticket]);
  if (r) await reveal(r.out.pulls as Pull[]);
}
function drawGacha(v: HTMLElement): void {
  const s = G.s;
  const up = pickupOf(s.week);
  const gOpen = gearOpen(s);
  const picks = [s.pickC ? `<button class="btn gold" type="button" data-pick="c">전설 보스 선택권 ×${s.pickC}</button>` : '', s.hsel ? `<button class="btn gold" type="button" data-pick="h">영웅 선택권 ×${s.hsel}</button>` : '', s.pickG ? `<button class="btn gold" type="button" data-pick="g">전설 장비 선택권 ×${s.pickG}</button>` : ''].join('');
  const box = (k: 'c' | 'g', cost: number, tk: number, pity: number, max: number): string => `
    <div class="pbar gold pity"><i style="width:${(pity * 100) / max}%"></i></div><p class="note">전설 확정까지 ${max - pity}번</p>
    <div class="two"><button class="btn gold" type="button" data-pull="${k}:10:0">10번 ${cur('dia', cost * 10)}</button><button class="btn" type="button" data-pull="${k}:1:0">1번 ${cur('dia', cost)}</button></div>
    ${tk ? `<div class="two"><button class="btn" type="button" data-pull="${k}:10:1"${tk < 10 ? ' disabled' : ''}>뽑기권 10번</button><button class="btn" type="button" data-pull="${k}:1:1">뽑기권 1번 (${tk}장)</button></div>` : ''}`;
  v.innerHTML = `${!s.free10 ? '<button class="btn gold big" id="free10" type="button">처음 10번 무료 뽑기!</button>' : ''}${picks ? `<div class="col">${picks}</div>` : ''}
    <div class="plate banner"><img alt="" src="${faceOf(up)}" /><div><small>이번 주 픽업</small><b>${CHAR[up].name}</b><small>${elDot(CHAR[up].elem)} 전설이 나오면 절반은 이 보스</small></div></div>
    <div class="sec">캐릭터 뽑기<small>전설 3% · 영웅 17% · 일반 80%</small></div>${box('c', K.pullC, s.tc, s.pc, K.pityC)}
    <div class="sec">장비 뽑기<small>${gOpen ? '전설 5% · 희귀 25% · 일반 70%' : '1-' + K.gearOpen + ' 클리어 뒤 열려요'}</small></div>${gOpen ? box('g', K.pullG, s.tg, s.pg, K.pityG) : ''}
    <p class="note">10번 뽑기는 영웅(희귀) 이상 1개 확정 · 같은 캐릭터는 합성 진급의 재료가 돼요</p>
    <button class="btn" id="ratesBtn" type="button">확률 보기 (항목마다 · 천장 · 픽업)</button>`;
  $('#ratesBtn', v).onclick = ratesPop;
  const f = v.querySelector<HTMLElement>('#free10');
  if (f) f.onclick = async () => { const r = await call('free10'); if (r) await reveal(r.out.pulls as Pull[], '무료 10번 뽑기'); };
  for (const b of v.querySelectorAll<HTMLElement>('[data-pull]')) b.onclick = () => { const [k, n, t] = b.dataset.pull!.split(':'); void doPull(k as 'c' | 'g', Number(n), t === '1'); };
  for (const b of v.querySelectorAll<HTMLElement>('[data-pick]')) b.onclick = () => pickPop(b.dataset.pick as 'c' | 'g' | 'h');
}

// ───── 상점 (해피코인) ─────
async function buy(title: string, coin: number, action: 'buyDia' | 'buySub' | 'buyPkg' | 'passBuy', args: unknown[]): Promise<void> {
  if (G.sia < coin) return showToast('해피코인이 부족해요 (가진 것 ' + num(G.sia) + ')', 2400);
  if (!(await confirmPop(title, `해피코인 <b>${num(coin)}</b>개를 써요. (가진 것 ${num(G.sia)})`, '사기'))) return;
  const r = await call(action, args);
  if (r) { G.d.sfx('coin'); flash('gold'); if (r.out.reward) gotToast(r.out.reward as never); else showToast('샀어요!'); }
}
function drawShop(v: HTMLElement): void {
  const s = G.s, t = G.d.api.now();
  const days = (k: 'n' | 'p'): string => (subOn(s, k, t) ? Math.ceil((s.sub[k] - t) / 86_400_000) + '일 남음' : '');
  const item = (id: string, img: string, name: string, note: string, coin: number, off = ''): string =>
    `<div class="row plate shop"><img alt="" src="${img}" /><span><b>${name}</b><small>${note}</small></span><button class="btn gold" type="button" data-buy="${id}"${off ? ' disabled' : ''}>${off || cur('sia', coin)}</button></div>`;
  v.innerHTML = `<p class="note">상점은 HAPPY WORLD의 해피코인으로 사요. 해피소환사는 해피코인을 주지 않아요.</p>
    <div class="sec">첫 구매 패키지<small>한 번만</small></div>${item('pkg', CUR.hsel.img, '모험가 패키지', `다이아 ${K.pkgFirst.dia} · 뽑기권 ${K.pkgFirst.tc} · 골드 ${num(K.pkgFirst.gold)} · 물약 ${K.pkgFirst.exp}`, K.pkgFirst.coin, s.pkg ? '구매함' : '')}
    <div class="sec">월정액<small>${K.subDays}일 · 매일 접속하면 우편으로</small></div>
    ${item('subn', icon('sub_n'), '일반 월정액 ' + days('n'), `바로 ${K.subN.now} + 매일 ${K.subN.day} 다이아 · 소탕 +${K.subN.sweep}`, K.subN.coin)}
    ${item('subp', icon('sub_p'), '프리미엄 월정액 ' + days('p'), `바로 ${K.subP.now} + 매일 ${K.subP.day} 다이아 · 소탕 +${K.subP.sweep} · 던전 +${K.subP.dg}`, K.subP.coin)}
    <div class="sec">다이아</div>${K.diaPacks.map((p, i) => item('dia' + i, icon('dia_' + (i + 1)), '다이아 ' + p[1], p[1] > p[0] ? '보너스 +' + (p[1] - p[0]) : '', p[0])).join('')}
    <div class="sec">시즌 패스<small>더보기 → 시즌 패스에서 받아요</small></div>
    ${item('passn', icon('pass'), '일반 패스', '뽑기권 · 다이아 · 강화석', K.passN, s.pass.bn ? '구매함' : '')}${item('passp', icon('pass_p'), '프리미엄 패스', '장비 뽑기권 · 다이아 · 30레벨 영웅 선택권', K.passP, s.pass.bp ? '구매함' : '')}`;
  for (const b of v.querySelectorAll<HTMLElement>('[data-buy]')) b.onclick = () => {
    const id = b.dataset.buy!;
    if (id === 'pkg') void buy('모험가 패키지', K.pkgFirst.coin, 'buyPkg', []);
    else if (id === 'subn') void buy('일반 월정액', K.subN.coin, 'buySub', ['n']);
    else if (id === 'subp') void buy('프리미엄 월정액', K.subP.coin, 'buySub', ['p']);
    else if (id === 'passn') void buy('일반 패스', K.passN, 'passBuy', ['n']);
    else if (id === 'passp') void buy('프리미엄 패스', K.passP, 'passBuy', ['p']);
    else { const i = Number(id.slice(3)); void buy('다이아 ' + K.diaPacks[i][1], K.diaPacks[i][0], 'buyDia', [i]); }
  };
}

// ───── 시작 ─────
function starterPop(): void {
  const p = pop(`<h2>함께할 기사를 골라요</h2><p><small>원소 결정 조각을 찾는 모험의 첫 동료예요. 나머지 기사도 뽑기로 만날 수 있어요.</small></p>
    <div class="picks two2">${STARTERS.map((c) => { const d = CHAR[c]; return `<button class="opt col" type="button" data-s="${c}" id="pick_${c}"><img alt="" src="${faceOf(c)}" /><b>${elDot(d.elem)} ${d.name}</b><small>${ROLE[d.role].name} · ${TRAIT_NOTE[d.elem]}</small><small>강함: ${STRONG[d.elem].map((e) => ELEM_NAME[e]).join(' · ')}</small></button>`; }).join('')}</div>`, { lock: true });
  for (const b of p.querySelectorAll<HTMLElement>('[data-s]')) b.onclick = async () => {
    if (!(await call('starter', [b.dataset.s]))) return starterPop();
    closePop();
    G.d.sfx('job_up');
    const r = await call('free10');
    if (r) await reveal(r.out.pulls as Pull[], '환영 선물: 무료 10번 뽑기');
    // 뽑은 동료로 팀을 채운다 (앞줄부터)
    const s = G.s;
    const team = [s.team[0], 0, 0, 0];
    const seen = new Set([s.starter]);
    for (const ch of s.chars.slice().sort((a, z) => CHAR[z.c].grade - CHAR[a.c].grade)) { if (seen.has(ch.c)) continue; const i = team.indexOf(0); if (i < 0) break; team[i] = ch.u; seen.add(ch.c); }
    const rank = (u: number): number => { const c = s.chars.find((x) => x.u === u); return c ? frontRank(c.c) : 99; };
    team.sort((a, z) => rank(a) - rank(z));
    await call('team', [team], true);
    showToast('팀이 준비됐어요! 1-1부터 시작해요', 2400);
  };
}
export function startUi(deps: Deps): void {
  G.d = deps; G.s = deps.first.state; G.sia = deps.first.sia;
  G.redraw = draw;
  for (const im of document.querySelectorAll<HTMLImageElement>('img[data-icon]')) im.src = icon(im.dataset.icon!);
  for (const im of document.querySelectorAll<HTMLImageElement>('img[data-item]')) im.src = icon(im.dataset.item!);
  for (const b of document.querySelectorAll<HTMLElement>('#tabs .tab')) b.onclick = () => { tab = b.dataset.tab as Tab; G.d.sfx('button'); view().scrollTop = 0; draw(); };
  $('#mailBtn').onclick = openMail;
  $('#attendBtn').onclick = openAttend;
  $('#curSia').title = LOCAL_MODE ? '테스트용 해피코인' : '';
  bindBattle();
  bindTapSpark();
  // 가장 멀리 간 지역부터 보여 준다
  region = Math.min(6, Math.floor(G.s.stars.filter((x) => x > 0).length / 10));
  draw();
  // 날이 바뀌면 (새벽 5시) 다시 읽는다
  window.setInterval(() => { if (!document.hidden && !inBattle() && !G.busy) void call('ping', [], true); }, 5 * 60_000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden && !inBattle() && !G.busy) void call('ping', [], true); });
  if (!G.s.starter) starterPop();
  else if (G.s.run) {
    const run = G.s.run;
    void confirmPop('하던 전투가 있어요', '처음부터 이어서 할까요?', '이어서 하기').then((yes) => { if (yes) void fight(run.k, run.id, run.tier, true); else void call('quit', [], true); });
  } else if (dots(G.s, G.d.api.now()).attend) openAttend();
  void playStory;
}
