/** 더보기: 미션 · 업적 · 도감 · 시즌 패스 · 신규 7일 · 출석 · 우편 · 스토리 · 랭킹 · 소리 · 도움말 */
import { BOND } from '../../../../supabase/functions/_shared/hsummon/bonds.ts';
import { CHAR, CHARS, ELEMS, ELEM_NAME, K, REGIONS, SET, STRONG, maxStage } from '../../../../supabase/functions/_shared/hsummon/data.ts';
import {
  ACH, ATT_TOTAL, DAILY, NEWBIE, WEEKLY, achReward, attendReward, dexCount, dots, newbieDay, passLevel, passReward, type Reward,
} from '../../../../supabase/functions/_shared/hsummon/rules.ts';
import { LOCAL_MODE } from '../net/local';
import { startTut } from './tut';
import { $, CUR, G, call, charCard, closePop, cur, elDot, esc, flash, gotToast, ic, icon, num, onSeg, pop, rewardHtml, rewardTiles, seg, setVal, showToast, title } from './core';
import { UI, bgOf, faceOf } from '../battle/looks';
import { playStory } from './fight';
import { SETTINGS, setSetting, type Settings } from '../settings';
import { openCoupon, openEvents } from './events';
import { arenaHelp } from './arena';

const got = (r: { out: Record<string, unknown> } | null, snd = 'claim'): void => { if (r) { flash(); G.d.sfx(snd); gotToast(r.out.reward as Reward); } };
const bar = (v: number, max: number, text = ''): string => `<div class="pbar${text ? ' txt' : ''}"><i style="width:${Math.min(100, (v * 100) / Math.max(1, max))}%"></i>${text ? `<b>${text}</b>` : ''}</div>`;
const lockIc = (): string => `<img class="lockic" alt="잠김" src="${icon('lock')}" />`;
/** 받을 것이 있는 줄의 오른쪽 끝: 받을 수 있으면 '받기', 받았으면 체크, 아니면 아무것도 없다 */
const state = (ready: boolean, done: boolean): string => (done ? '<i class="chk on" aria-label="받음"></i>' : ready ? '<span class="claim">받기</span>' : '');
/** 할 일의 이름에서 고르는 작은 그림 (글만 있는 줄이 한눈에 구분되게). 맞는 것이 없으면 두루마리 */
const TASK_IC: [RegExp, string][] = [[/모두 완료/, 'box_legendary'], [/뽑기/, 'gacha'], [/탑/, 'tower'], [/던전/, 'box_epic'], [/아레나/, 'rank'], [/레벨|진급|단계|초월|성장/, 'promote'], [/장비|강화/, 'armor'], [/보스/, 'rank'], [/수집|도감/, 'dex'], [/별/, 'goal'], [/스테이지|지역/, 'dungeon'], [/누적|출석/, 'new']];
const taskIcon = (name: string): string => icon(TASK_IC.find(([re]) => re.test(name))?.[1] ?? 'quest') || icon('quest');
/** 보상 줄 하나 (누르면 받는다 — 받을 수 있을 때만 눌린다) */
export const taskRow = (attr: string, name: string, v: number, need: number, rew: string, ready: boolean, done: boolean): string =>
  `<button class="row plate task${ready ? ' ready' : ''}${done ? ' done' : ''}" type="button" ${attr}${ready ? '' : ' disabled'}><img class="tk-ic" alt="" src="${taskIcon(name)}" /><span><b>${name}</b>${bar(v, need, Math.min(v, need) + '/' + need)}</span><span class="rw">${rew}</span>${state(ready, done)}</button>`;
/** '모두 받기' 는 언제나 목록 위에 둔다: 목록이 길어도 (업적 · 우편) 창을 열자마자 보인다 */
const allBtn = (on: boolean): string => `<button class="btn gold big" id="all" type="button"${on ? '' : ' disabled'}>모두 받기</button>`;

let mTab = 'd';
function missions(): void {
  const s = G.s;
  const w = mTab === 'w';
  const defs = w ? WEEKLY : DAILY, m = w ? s.wm : s.dm;
  const rows = defs.map((d, i) => {
    const p = Math.min(d.need, m.p[i] ?? 0), done = !!m.c[i];
    return taskRow(`data-m="${mTab}:${i}"`, d.name, p, d.need, `${cur('dia', w ? K.wmDia : K.dmDia)}<span class="cv">${ic('pxp', '패스 경험치')}${w ? K.wmXp : K.dmXp}</span>`, !done && p >= d.need, done);
  }).join('');
  const n = defs.filter((_, k) => m.c[k]).length;
  const allReady = !m.all && n >= defs.length;
  const p = pop(`${title('미션', 'quest')}${seg('mt', [['d', '오늘'], ['w', '주간']], mTab)}${allBtn(dots(s, G.d.api.now()).mission)}<div class="list">${rows}
    ${taskRow(`data-m="${mTab}:-1"`, '모두 완료 보너스', n, defs.length, w ? cur('tc', K.wmTickets) : cur('dia', K.dmAll), allReady, !!m.all).replace('task', 'task bonus')}</div>
    <p class="hint">${w ? '월요일 ' : ''}새벽 5시에 새로</p>`, { wide: true, tint: 'gold' });
  onSeg(p, 'mt', (id) => { mTab = id; missions(); });
  for (const b of p.querySelectorAll<HTMLElement>('[data-m]')) b.onclick = async () => { const [k, i] = b.dataset.m!.split(':'); got(await call('mission', [k, Number(i)]), 'quest'); missions(); };
  $('#all', p).onclick = async () => { got(await call('missionAll'), 'quest'); missions(); };
}
function achievements(): void {
  const s = G.s;
  const rows = ACH.map((a) => {
    const tier = s.ach[a.id] ?? 0, v = a.val(s), max = tier >= a.tiers.length;
    const need = a.tiers[Math.min(tier, a.tiers.length - 1)];
    const r = achReward(Math.min(tier, a.tiers.length - 1));
    return taskRow(`data-a="${a.id}"`, `${a.name} ${max ? '' : num(need)}`, v, need, max ? '' : cur('dia', r.dia ?? 0) + cur('gold', r.gold ?? 0), !max && v >= need, max);
  }).join('');
  const p = pop(`${title('업적', 'goal')}${allBtn(dots(s, G.d.api.now()).ach)}<div class="list">${rows}</div>`, { wide: true, tint: 'gold' });
  for (const b of p.querySelectorAll<HTMLElement>('[data-a]')) b.onclick = async () => { got(await call('ach', [b.dataset.a]), 'quest'); achievements(); };
  $('#all', p).onclick = async () => { got(await call('achAll'), 'quest'); achievements(); };
}
function dex(): void {
  const s = G.s;
  const n = dexCount(s);
  const total = CHARS.reduce((a, c) => a + maxStage(c), 0);
  const cards = CHARS.map((c) => {
    const have = Math.min(s.dex[c.id] ?? 0, maxStage(c)), claim = have > (s.dexGot[c.id] ?? 0);
    return charCard(c.id, { st: have || undefined, dim: !have, tag: claim ? '받기' : '' });
  }).join('');
  const any = dots(s, G.d.api.now()).dex;
  const p = pop(`${title('도감', 'dex')}${bar(n, total, n + ' / ' + total)}
    <div class="kv"><span><small>팀 체력 · 공격</small><b>+${((n * K.dexBonus) / 10).toFixed(1)}%</b></span><span><small>새 칸마다</small><b>${cur('dia', K.dexDia)} · +0.${K.dexBonus}%</b></span></div>
    ${any ? allBtn(true) : ''}<div class="cards four">${cards}</div>`, { wide: true });
  for (const b of p.querySelectorAll<HTMLElement>('.cc')) b.onclick = async () => {
    const c = CHAR[b.dataset.c!];
    if ((s.dex[c.id] ?? 0) > (s.dexGot[c.id] ?? 0)) { got(await call('dex', [c.id])); return dex(); }
    showToast(`${c.name} · ${ELEM_NAME[c.elem]} · ${c.note}`, 2600);
  };
  const all = p.querySelector<HTMLElement>('#all');
  if (all) all.onclick = async () => { got(await call('dexAll')); dex(); };
}
function pass(): void {
  const s = G.s;
  const lv = passLevel(s);
  const cell = (t: 'f' | 'n' | 'p', i: number): string => {
    const owned = t === 'f' || (t === 'n' ? !!s.pass.bn : !!s.pass.bp);
    const taken = s.pass[t] >= i;
    return `<td class="${taken ? 'taken' : i <= lv && owned ? 'ready' : ''}${owned ? '' : ' off'}">${rewardTiles(passReward(t, i))}${taken ? '<i class="chk on"></i>' : ''}</td>`;
  };
  const rows = Array.from({ length: K.passLv }, (_, k) => `<tr class="${k + 1 <= lv ? 'on' : ''}"><th>${k + 1}</th>${cell('f', k + 1)}${cell('n', k + 1)}${cell('p', k + 1)}</tr>`).join('');
  const any = dots(s, G.d.api.now()).pass;
  const p = pop(`${title('시즌 패스', 'pass')}<div class="lvrow"><b>Lv.${lv}</b>${bar(lv >= K.passLv ? 1 : s.pass.xp % K.passXp, lv >= K.passLv ? 1 : K.passXp, lv >= K.passLv ? 'MAX' : (s.pass.xp % K.passXp) + ' / ' + K.passXp)}${ic('pxp', '패스 경험치')}</div>
    ${any ? allBtn(true) : ''}
    <div class="passwrap"><table class="pass"><thead><tr><th></th><th>무료</th><th class="n">일반${s.pass.bn ? '' : lockIc()}</th><th class="p">프리미엄${s.pass.bp ? '' : lockIc()}</th></tr></thead><tbody>${rows}</tbody></table></div>
    <p class="hint">미션 보상을 받으면 경험치 · 4주마다 새 시즌<br/>일반 · 프리미엄 패스는 상점에서</p>`, { wide: true, tint: 'gold' });
  const all = p.querySelector<HTMLElement>('#all');
  if (all) all.onclick = async () => { got(await call('pass')); pass(); };
  p.querySelector('td.ready')?.scrollIntoView({ block: 'center' });
}
let nbSel = -1;
function newbie(): void {
  const s = G.s, day = newbieDay(s, G.d.api.now());
  const ready = (i: number): boolean => !s.nb.includes(i) && day >= i + 1 && NEWBIE[i].goals.every((g) => g.ok(s));
  if (nbSel < 0) { const r = NEWBIE.findIndex((_, i) => ready(i)); nbSel = r >= 0 ? r : Math.min(6, Math.max(0, day - 1)); }
  const d = NEWBIE[nbSel], done = s.nb.includes(nbSel), open = day >= nbSel + 1;
  const days = NEWBIE.map((_, i) => `<button class="dayb${i === nbSel ? ' on' : ''}${s.nb.includes(i) ? ' done' : ''}${ready(i) ? ' ready' : ''}" type="button" data-d="${i}" aria-label="${i + 1}일차">${s.nb.includes(i) ? '<i class="chk on"></i>' : day >= i + 1 ? `<b>${i + 1}</b>` : lockIc()}</button>`).join('');
  const p = pop(`${title('신규 모험가 7일', 'new')}<div class="days">${days}</div>
    <div class="nbday"><b class="nbt">${nbSel + 1}일차</b><ul class="needs">${d.goals.map((g) => `<li class="${g.ok(s) ? 'ok' : ''}"><i class="chk${g.ok(s) ? ' on' : ''}"></i>${g.name}</li>`).join('')}</ul>${rewardTiles(d.r)}</div>
    <button class="btn gold big" type="button" id="nbGet"${ready(nbSel) ? '' : ' disabled'}>${done ? '받았어요' : open ? '받기' : (nbSel + 1) + '일차에 열려요'}</button>
    <p class="hint">${day <= K.newbieDays ? `${day}일째 · ${K.newbieDays}일 안에 받아요` : '기간이 끝났어요'}</p>`, { wide: true, tint: 'green', closed: () => { nbSel = -1; } });
  for (const b of p.querySelectorAll<HTMLElement>('[data-d]')) b.onclick = () => { nbSel = Number(b.dataset.d); const keep = nbSel; newbie(); nbSel = keep; };
  $('#nbGet', p).onclick = async () => { const keep = nbSel; got(await call('newbie', [keep])); nbSel = -1; newbie(); };
}
let aTab = 'day';
export function openAttend(): void {
  const s = G.s;
  if (!s.starter) return;
  const today = s.att.day === s.day;
  const next = today ? s.att.n : (s.att.n % 28) + 1;
  let body: string;
  if (aTab === 'total') {
    body = `<div class="list">${ATT_TOTAL.map((t, i) => { const taken = s.att.got.includes(i); return taskRow(`data-t="${i}"`, `누적 ${t.days}일`, s.att.total, t.days, rewardHtml(t.r), !taken && s.att.total >= t.days, taken); }).join('')}</div>`;
  } else {
    const cells = Array.from({ length: 28 }, (_, k) => {
      const n = k + 1, r = attendReward(s, n);
      const done = today ? n <= s.att.n : n < next;
      const k2 = r.dia ? 'dia' : r.tc ? 'tc' : 'gold';
      return `<div class="att${done ? ' done' : ''}${!today && n === next ? ' now' : ''}${r.dia || r.tc ? ' big' : ''}"><small>${n}</small><img alt="${CUR[k2].name}" src="${CUR[k2].img}" />${r.dia || r.tc ? `<b>${r.dia || r.tc}</b>` : ''}${done ? '<i class="chk on"></i>' : ''}</div>`;
    }).join('');
    body = `<div class="attgrid">${cells}</div><button class="btn gold big" id="att" type="button"${today ? ' disabled' : ''}>${today ? '오늘은 받았어요' : '출석 받기'}</button>`;
  }
  const tot = ATT_TOTAL.some((t, i) => !s.att.got.includes(i) && s.att.total >= t.days);
  const p = pop(`${title(`출석 ${next}일째`, 'attendance')}${seg('at', [['day', '출석'], ['total', `누적 ${s.att.total}일`, tot ? 'new' : '']], aTab)}${body}`, { wide: true, tint: 'gold', closed: () => { aTab = 'day'; } });
  onSeg(p, 'at', (id) => { aTab = id; const keep = id; openAttend(); aTab = keep; });
  const at = p.querySelector<HTMLElement>('#att');
  if (at) at.onclick = async () => { got(await call('attend')); aTab = 'day'; openAttend(); };
  for (const b of p.querySelectorAll<HTMLElement>('[data-t]')) b.onclick = async () => { got(await call('attendTotal', [Number(b.dataset.t)])); aTab = 'total'; openAttend(); };
}
export function openMail(): void {
  const s = G.s;
  const rows = s.mail.slice().reverse().map((m) => `<button class="row plate task ready" type="button" data-i="${m.i}"><span><b>${esc(m.t)}</b><span class="rw left">${rewardHtml(m.r)}</span><small>${Math.max(0, K.mailDays - Math.floor((G.d.api.now() - m.at) / 86_400_000))}일 남음</small></span><span class="claim">받기</span></button>`).join('');
  const p = pop(`${title('우편함', 'mail')}${rows ? `${allBtn(true)}<div class="list">${rows}</div>` : `<p class="emptyst">${ic('mail')}<small>받을 우편이 없어요</small></p>`}`, { wide: true });
  for (const b of p.querySelectorAll<HTMLElement>('[data-i]')) b.onclick = async () => { got(await call('mail', [Number(b.dataset.i)])); openMail(); };
  const all = p.querySelector<HTMLElement>('#all');
  if (all) all.onclick = async () => { got(await call('mailAll')); openMail(); };
}
function stories(): void {
  const s = G.s;
  const names = ['시작', '보스 앞', '보스 뒤'];
  // 본 이야기만 열린다. '보스 뒤' 는 첫 클리어 직후 한 번만 뜨므로, 그때 못 봤어도 (앱을 닫음 · 저장 실패) 그 지역의 보스를 깼으면 여기서 볼 수 있다
  const seen = (i: number, k: number): boolean => s.story.includes(i * 3 + k) || (k === 2 && s.stars[i * 10 + 9] > 0);
  const rows = REGIONS.map((r, i) => `<div class="srow art${[0, 1, 2].some((k) => seen(i, k)) ? '' : ' off'}"><div class="sr-pic" style="background-image:url('${UI['map_' + (i + 1)] ?? bgOf('stage', i * 10).far}')"><img alt="" src="${faceOf(r.boss)}" /><b>${i + 1}. ${r.name}</b><span class="sr-n">${[0, 1, 2].filter((k) => seen(i, k)).length}/3</span></div><small>${r.story}</small><div class="three">${[0, 1, 2].map((k) => `<button class="btn${seen(i, k) ? ' seen' : ''}" type="button" data-s="${i * 3 + k}"${seen(i, k) ? '' : ' disabled'}>${seen(i, k) ? ic('story') : lockIc()}${names[k]}</button>`).join('')}</div></div>`).join('');
  const p = pop(`${title('지난 이야기', 'story')}<div class="list">${rows}</div>`, { wide: true });
  for (const b of p.querySelectorAll<HTMLElement>('[data-s]')) b.onclick = () => { void playStory(Number(b.dataset.s), true).then(stories); };
}
let hTab = 'fight';
function help(): void {
  const body = hTab === 'arena' ? arenaHelp() : hTab === 'elem'
    ? `<p>유리하면 피해 <b>+${K.edge}%</b> · 불리하면 <b>−${K.edge}%</b></p><div class="edges">${ELEMS.map((e) => `<span>${elDot(e)}<i class="arr"></i>${STRONG[e].map((x) => elDot(x)).join('')}</span>`).join('')}</div>
      <div class="sec">배치 보너스<small>같은 속성 2 · 3 · 4명</small></div><table class="settab">${ELEMS.map((e) => `<tr><th>${elDot(e)}</th><td>${SET[e].note}</td><td><b>${setVal(e, SET[e].v)}</b></td></tr>`).join('')}</table>`
    : hTab === 'grow'
      ? `<ul class="helpl"><li>${ic('exp')}<span>레벨 상한 <b>20 · 40 · 60 · 100</b> (4단계는 100까지)</span></li><li>${ic('promote')}<span>상한에 닿으면 <b>같은 캐릭터 1명</b>으로 진급</span></li>
        <li>${ic('ult')}<span>기사 · 보스의 4단계 각성은 같은 캐릭터나 같은 속성 3단계 몬스터로</span></li><li>${ic('hsel')}<span>Lv.80부터 4단계끼리 초월 (+5까지) · <b>원소 정수</b> ${K.trEss}개로도 돼요</span></li>
        <li>${ic('story')}<span>레벨 <b>${BOND.lv.join(' · ')}</b>에 캐릭터의 <b>인연</b> 이야기가 열려요</span></li>
        <li>${ic('attendance')}<span>매일 새벽 5시에 미션 · 소탕 · 던전 횟수가 새로 차요</span></li></ul>`
      : `<ul class="helpl"><li>${ic('spd')}<span>4명 팀 턴제 · <b>속도</b>가 빠를수록 자주 행동</span></li><li>${ic('skill')}<span>스킬은 쓰고 나면 <b>${K.skillCd}턴</b> 쉬어요</span></li>
        <li>${ic('ult')}<span>필살기는 게이지가 차면 (행동 +${K.gaugeHit} · 피격 +${K.gaugeHurt})</span></li><li>${ic('def')}<span>근접 공격은 <b>앞줄</b>부터 맞아요 · 원거리 · 지원 · 제어는 아무나</span></li>
        <li>${ic('lock')}<span><b>${K.limit}턴</b> 안에 못 이기면 패배</span></li>
        <li>${ic('hsel')}<span>캐릭터마다 <b>고유 능력</b>이 하나씩 · 전투 중 얼굴을 누르면 상태와 함께 보여요</span></li>
        <li>${ic('control')}<span><b>연계</b> 젖은 적을 번개로 치면 피해 +${K.wetBolt}%와 감전 · 불붙은 적을 바람으로 치면 옆으로 번져요</span></li>
        <li>${ic('dungeon')}<span>지역 보스를 깨면 그 지역의 <b>어려움</b>이 열려요 · 별과 첫 클리어 보상이 따로</span></li>
        <li>${ic('ess')}<span>어려움 보스를 깨면 <b>지옥</b>이 열려요 · 지역 특성 2개 · 보스 격노 · 원소 정수</span></li></ul>`;
  const p = pop(`${title('도움말', 'skill')}${seg('ht', [['fight', '전투'], ['elem', '상성'], ['grow', '성장'], ['arena', '아레나']], hTab)}<div class="help">${body}</div>`, { wide: true, closed: () => { hTab = 'fight'; } });
  onSeg(p, 'ht', (id) => { hTab = id; const keep = id; help(); hTab = keep; });
}

/** 설정 (PRD '편의 기능'): 소리 크기는 HAPPY WORLD 공용 창, 나머지는 이 기기에 남는다 */
function settings(): void {
  const row = (k: keyof Settings, icn: string, name: string, note = ''): string => `<button class="row plate setrow" type="button" data-set="${k}" role="switch" aria-checked="${SETTINGS[k]}">${ic(icn)}<span><b>${name}</b>${note ? `<small>${note}</small>` : ''}</span><i class="sw${SETTINGS[k] ? ' on' : ''}"></i></button>`;
  const p = pop(`${title('설정', 'settings')}<div class="list">
    <button class="row plate setrow" type="button" id="snd">${ic('sound')}<span><b>소리</b><small>배경음 · 효과음</small></span><i class="arr"></i></button>
    ${row('cutin', 'ult', '필살기 컷인')}
    ${row('skipGacha', 'gacha', '뽑기 연출 건너뛰기')}
    ${row('calm', 'auto', '움직임 줄이기', '흔들림 · 번쩍임 · 색종이를 빼요')}
    ${row('vib', 'skill', '전투 진동', '세게 치고 맞을 때 휴대폰이 떨려요')}
    ${row('voice', 'sound', '안내 목소리', '튜토리얼에서 기사가 말해요')}
    <button class="row plate setrow" type="button" id="tutAgain">${ic('new')}<span><b>튜토리얼 다시 보기</b><small>처음의 안내를 한 번 더 따라가요</small></span><i class="arr"></i></button></div>`, { wide: true });
  $('#snd', p).onclick = () => G.d.openSound();
  $('#tutAgain', p).onclick = () => { closePop(); if (!startTut(true)) showToast('지금은 볼 수 없어요'); };
  for (const b of p.querySelectorAll<HTMLElement>('[data-set]')) b.onclick = () => { const k = b.dataset.set as keyof Settings; setSetting(k, !SETTINGS[k]); G.d.sfx('ui_toggle', SETTINGS[k] ? 1 : 0.84); settings(); };
}

export function drawMore(v: HTMLElement): void {
  const s = G.s, d = dots(s, G.d.api.now());
  const nb = newbieDay(s, G.d.api.now()) <= K.newbieDays && s.nb.length < 7;
  const item = (id: string, img: string, name: string, badge = '', dot = false, cls = ''): string => `<button class="tile ${cls}${dot ? ' ready' : ''}" type="button" id="${id}"><img alt="" src="${img}" /><b>${name}</b>${badge ? `<small>${badge}</small>` : ''}${dot ? '<i class="dot"></i>' : ''}</button>`;
  v.innerHTML = `<div class="vhead" aria-hidden="true" style="background-image:url('${UI.hd_more ?? ''}')"></div><div class="tiles">${[
    item('mEvent', icon('box_legendary'), '이벤트', '', d.event, 'gold'),
    item('mMission', icon('quest'), '미션', '', d.mission, 'gold'),
    nb ? item('mNewbie', icon('new'), '신규 7일', '', d.newbie, 'green') : '',
    item('mPass', icon('pass'), '시즌 패스', 'Lv.' + passLevel(s), d.pass, 'gold'),
    item('mAch', icon('goal'), '업적', '', d.ach, 'gold'),
    item('mDex', icon('dex'), '도감', String(dexCount(s)), d.dex, 'blue'),
    item('mRank', icon('rank'), '랭킹', '', false, 'blue'),
    item('mStory', icon('story'), '이야기', s.story.length + '/' + REGIONS.length * 3, false, 'purple'),
    item('mCoupon', icon('box_epic'), '쿠폰'),
    item('mHelp', icon('skill'), '도움말'),
    item('mSound', icon('settings'), '설정'),
  ].join('')}</div>${LOCAL_MODE ? `<p class="hint">테스트 모드 · 이 기기에만 저장 · 해피코인 ${num(G.sia)} (시험용)</p>` : ''}`;
  const on = (id: string, f: () => void): void => { const b = v.querySelector<HTMLElement>(id); if (b) b.onclick = f; };
  on('#mMission', missions); on('#mNewbie', newbie); on('#mPass', pass); on('#mAch', achievements); on('#mDex', dex);
  on('#mEvent', openEvents); on('#mCoupon', openCoupon);
  on('#mRank', () => G.d.openRanking()); on('#mStory', stories); on('#mHelp', help); on('#mSound', settings);
}
