/**
 * 모험 → 도전: 오늘의 도전 (날마다 조건 하나) 과 주간 보스 (주마다 보스 하나, 준 피해를 점수로 쌓는다).
 * 규칙 · 숫자는 supabase/functions/_shared/hsummon/daily.ts 한 곳에 있고, 여기는 보여 주고 시작 단추를 누르게 할 뿐이다.
 * 한 화면에 카드 두 장: 무엇을 하면 되는지 한 줄 · 보상 · 단추 하나씩.
 */
import { CHAR, GM_INFO, gimmicks, stageName, weekOf, wardBreakers } from '../../../../supabase/functions/_shared/hsummon/data.ts';
import { DC, DC_INFO, WB, dailyOf, dcOf, dcTeamOk, wbBoss, wbOf, wbOpen } from '../../../../supabase/functions/_shared/hsummon/daily.ts';
import type { HsState } from '../../../../supabase/functions/_shared/hsummon/rules.ts';
import { faceOf } from '../battle/looks';
import { G, NAV, elDot, ic, icon, num, rewardHtml, showToast } from './core';
import { fight } from './fight';
import { teamIds } from './team';

const lockIc = (): string => `<img class="lockic" alt="잠김" src="${icon('lock')}" />`;
/** 도전 탭의 빨간 점: 오늘의 도전을 아직 안 했거나, 주간 보스 횟수가 남았다 */
export function challengeDot(s: HsState): boolean {
  const d = dailyOf(s.day, s.stars);
  if (d && !dcOf(s.dc, s.day).done) return true;
  return wbOpen(s.stars) && wbOf(s.wb, s.day, weekOf(s.day)).used < WB.tries;
}
export function drawChallenge(v: HTMLElement, tabs: string): void {
  const s = G.s;
  const d = dailyOf(s.day, s.stars);
  const done = !!dcOf(s.dc, s.day).done;
  const info = d ? DC_INFO[d.k] : null;
  const fit = d ? dcTeamOk(d.k, teamIds()) : false;
  const daily = !d || !info ? `<div class="plate chcard off"><div class="chhead">${ic('reco')}<span><b>오늘의 도전</b><small>날마다 새 조건</small></span></div><p class="locknote">${lockIc()}1-${DC.open} 클리어 뒤 열려요</p></div>`
    : `<div class="plate chcard${done ? ' done' : ''}"><div class="chhead">${ic(info.ic)}<span><b>오늘의 도전 · ${info.n}</b><small>새벽 5시에 바뀌어요</small></span>${done ? '<em class="chdone">완료</em>' : ''}</div>
        <p class="chcond">${ic('dungeon')}<span><b>${stageName(d.stage)}</b> 을 ${info.d}</span></p>
        <div class="chrew"><small>보상</small>${rewardHtml(DC.reward)}</div>
        ${done ? '' : !fit ? `<p class="hint">지금 팀은 조건에 맞지 않아요</p><button class="btn big" type="button" id="chTeam">${ic('guild')}팀 바꾸기</button>` : '<button class="btn gold big" type="button" id="chGo">도전</button>'}</div>`;
  const wOpen = wbOpen(s.stars);
  const week = weekOf(s.day);
  const w = wbOf(s.wb, s.day, week);
  const boss = wbBoss(week);
  const left = WB.tries - w.used;
  const steps = WB.steps.map((need, i) => `<span class="arstep${i < w.got ? ' done' : ''}"><small>${num(need)}점</small>${rewardHtml(WB.rewards[i])}${i < w.got ? '<i class="chk on"></i>' : ''}</span>`).join('');
  const next = WB.steps[w.got];
  const gms = gimmicks(boss, WB.gm).map((g) => `<li>${ic(g.k === 'charge' ? 'ult' : g.k === 'summon' ? 'party' : 'def')}<span><b>${GM_INFO[g.k].n}</b>${g.k === 'ward' ? wardBreakers(boss).map((e) => elDot(e)).join('') + ' 속성으로 치면 깨져요' : GM_INFO[g.k].tip}</span></li>`).join('');
  const weekly = !wOpen ? `<div class="plate chcard off"><div class="chhead">${ic('trophy')}<span><b>주간 보스</b><small>주마다 새 보스</small></span></div><p class="locknote">${lockIc()}${stageName(WB.open - 1)} 클리어 뒤 열려요</p></div>`
    : `<div class="plate chcard"><div class="chhead"><img class="chface" alt="" src="${faceOf(boss)}" /><span><b>주간 보스 · ${CHAR[boss].name}</b><small>${WB.limit}턴 동안 준 피해가 점수 · 월요일에 바뀌어요</small></span></div>
        <ul class="gmlist">${gms}</ul>
        <div class="chpts"><span><small>이번 주</small><b>${num(w.pts)}</b>점</span><div class="pbar gold"><i style="width:${next ? Math.min(100, (w.pts * 100) / next) : 100}%"></i></div><small>${next ? `다음 보상까지 ${num(Math.max(0, next - w.pts))}점` : '보상을 모두 받았어요'}${w.best ? ` · 최고 ${num(w.best)}점` : ''}</small></div>
        <div class="arweek four">${steps}</div>
        <button class="btn gold big" type="button" id="wbGo"${left > 0 ? '' : ' disabled'}>${left > 0 ? `도전 <small>${left}/${WB.tries}</small>` : '오늘은 다 했어요'}</button></div>`;
  v.innerHTML = `${tabs}${daily}${weekly}`;
  const go = v.querySelector<HTMLElement>('#chGo');
  if (go && d) go.onclick = () => { void fight('daily', d.stage, 0); };
  const tm = v.querySelector<HTMLElement>('#chTeam');
  if (tm) tm.onclick = () => { G.d.sfx('button'); showToast(info?.d ?? '', 2400); NAV.team(); };
  const wb = v.querySelector<HTMLElement>('#wbGo');
  if (wb) wb.onclick = () => { if (left > 0) void fight('wboss', week, 0); };
}
