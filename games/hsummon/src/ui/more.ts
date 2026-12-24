/** 더보기: 미션 · 업적 · 도감 · 시즌 패스 · 신규 7일 · 출석 · 우편 · 스토리 · 랭킹 · 소리 · 도움말 */
import { CHAR, CHARS, ELEMS, ELEM_NAME, K, REGIONS, SET, STRONG, maxStage } from '../../../../supabase/functions/_shared/hsummon/data.ts';
import {
  ACH, ATT_TOTAL, DAILY, NEWBIE, WEEKLY, achReward, attendReward, dexCount, dots, newbieDay, passLevel, passReward, type Reward,
} from '../../../../supabase/functions/_shared/hsummon/rules.ts';
import { LOCAL_MODE } from '../net/local';
import { $, G, call, charCard, cur, elDot, esc, flash, gotToast, icon, num, pop, rewardHtml, showToast } from './core';
import { playStory } from './fight';
import { SETTINGS, setSetting, type Settings } from '../settings';

const got = (r: { out: Record<string, unknown> } | null): void => { if (r) { flash(); gotToast(r.out.reward as Reward); } };
const bar = (v: number, max: number): string => `<div class="pbar"><i style="width:${Math.min(100, (v * 100) / Math.max(1, max))}%"></i></div>`;

function missions(): void {
  const s = G.s;
  const row = (w: boolean, i: number): string => {
    const d = (w ? WEEKLY : DAILY)[i], m = w ? s.wm : s.dm;
    const p = Math.min(d.need, m.p[i] ?? 0), done = !!m.c[i], ready = !done && p >= d.need;
    return `<div class="row plate"><span><b>${d.name}</b>${bar(p, d.need)}<small>${p}/${d.need} · ${cur('dia', w ? K.wmDia : K.dmDia)} 패스 +${w ? K.wmXp : K.dmXp}</small></span><button class="btn${ready ? ' gold' : ''}" type="button" data-m="${w ? 'w' : 'd'}:${i}"${ready ? '' : ' disabled'}>${done ? '받음' : '받기'}</button></div>`;
  };
  const all = (w: boolean): string => {
    const m = w ? s.wm : s.dm, defs = w ? WEEKLY : DAILY;
    const ready = !m.all && defs.every((_, k) => m.c[k]);
    return `<div class="row plate"><span><b>모두 완료 보너스</b><small>${w ? cur('tc', K.wmTickets) : cur('dia', K.dmAll)}</small></span><button class="btn${ready ? ' gold' : ''}" type="button" data-m="${w ? 'w' : 'd'}:-1"${ready ? '' : ' disabled'}>${m.all ? '받음' : '받기'}</button></div>`;
  };
  const p = pop(`<h2>미션</h2><div class="sec">오늘의 미션<small>새벽 5시에 새로</small></div><div class="list">${DAILY.map((_, i) => row(false, i)).join('')}${all(false)}</div>
    <div class="sec">주간 미션<small>월요일 새벽 5시에 새로</small></div><div class="list">${WEEKLY.map((_, i) => row(true, i)).join('')}${all(true)}</div>
    <div class="two"><button class="btn gold" id="all" type="button"${dots(s, G.d.api.now()).mission ? '' : ' disabled'}>모두 받기</button><button class="btn" data-close type="button">닫기</button></div>`, { wide: true });
  for (const b of p.querySelectorAll<HTMLElement>('[data-m]')) b.onclick = async () => { const [w, i] = b.dataset.m!.split(':'); got(await call('mission', [w, Number(i)])); missions(); };
  $('#all', p).onclick = async () => { got(await call('missionAll')); missions(); };
}
function achievements(): void {
  const s = G.s;
  const rows = ACH.map((a) => {
    const tier = s.ach[a.id] ?? 0, v = a.val(s), max = tier >= a.tiers.length;
    const need = a.tiers[Math.min(tier, a.tiers.length - 1)];
    const ready = !max && v >= need;
    const r = achReward(Math.min(tier, a.tiers.length - 1));
    return `<div class="row plate"><span><b>${a.name} ${max ? '(완료)' : need}</b>${bar(v, need)}<small>${Math.min(v, need)}/${need}${max ? '' : ' · ' + cur('dia', r.dia ?? 0) + ' ' + cur('gold', r.gold ?? 0)}</small></span><button class="btn${ready ? ' gold' : ''}" type="button" data-a="${a.id}"${ready ? '' : ' disabled'}>${max ? '완료' : '받기'}</button></div>`;
  }).join('');
  const p = pop(`<h2>업적</h2><div class="list">${rows}</div><div class="two"><button class="btn gold" id="all" type="button"${dots(s, G.d.api.now()).ach ? '' : ' disabled'}>모두 받기</button><button class="btn" data-close type="button">닫기</button></div>`, { wide: true });
  for (const b of p.querySelectorAll<HTMLElement>('[data-a]')) b.onclick = async () => { got(await call('ach', [b.dataset.a])); achievements(); };
  $('#all', p).onclick = async () => { got(await call('achAll')); achievements(); };
}
function dex(): void {
  const s = G.s;
  const n = dexCount(s);
  const total = CHARS.reduce((a, c) => a + maxStage(c), 0);
  const cards = CHARS.map((c) => {
    const have = Math.min(s.dex[c.id] ?? 0, maxStage(c)), claim = have > (s.dexGot[c.id] ?? 0);
    return charCard(c.id, { st: have || undefined, dim: !have, tag: claim ? '받기' : have ? have + '/' + maxStage(c) : '' });
  }).join('');
  const p = pop(`<h2>도감 ${n}/${total}</h2><p><small>한 칸마다 팀 전체 체력 · 공격 +0.${K.dexBonus}% (지금 +${((n * K.dexBonus) / 10).toFixed(1)}%) · 새 칸마다 ${cur('dia', K.dexDia)}</small></p>
    <div class="cards five">${cards}</div><div class="two"><button class="btn gold" id="all" type="button"${dots(s, G.d.api.now()).dex ? '' : ' disabled'}>모두 받기</button><button class="btn" data-close type="button">닫기</button></div>`, { wide: true });
  for (const b of p.querySelectorAll<HTMLElement>('.cc')) b.onclick = async () => {
    const c = CHAR[b.dataset.c!];
    if ((s.dex[c.id] ?? 0) > (s.dexGot[c.id] ?? 0)) { got(await call('dex', [c.id])); return dex(); }
    showToast(`${c.name} · ${ELEM_NAME[c.elem]} · ${c.note}`, 2600);
  };
  $('#all', p).onclick = async () => { got(await call('dexAll')); dex(); };
}
function pass(): void {
  const s = G.s;
  const lv = passLevel(s);
  const cell = (t: 'f' | 'n' | 'p', i: number): string => {
    const owned = t === 'f' || (t === 'n' ? !!s.pass.bn : !!s.pass.bp);
    const taken = s.pass[t] >= i;
    return `<td class="${taken ? 'taken' : i <= lv && owned ? 'ready' : ''}${owned ? '' : ' off'}">${rewardHtml(passReward(t, i))}</td>`;
  };
  const rows = Array.from({ length: K.passLv }, (_, k) => `<tr class="${k + 1 <= lv ? 'on' : ''}"><th>${k + 1}</th>${cell('f', k + 1)}${cell('n', k + 1)}${cell('p', k + 1)}</tr>`).join('');
  const p = pop(`<h2>시즌 패스 Lv.${lv}/${K.passLv}</h2>${bar(s.pass.xp % K.passXp, lv >= K.passLv ? 1 : K.passXp)}<p><small>미션을 받으면 패스 경험치가 올라요 · 4주마다 새 시즌 · 일반 · 프리미엄은 상점에서</small></p>
    <div class="passwrap"><table class="pass"><thead><tr><th></th><th>무료</th><th>일반${s.pass.bn ? '' : ' 🔒'}</th><th>프리미엄${s.pass.bp ? '' : ' 🔒'}</th></tr></thead><tbody>${rows}</tbody></table></div>
    <div class="two"><button class="btn gold" id="all" type="button"${dots(s, G.d.api.now()).pass ? '' : ' disabled'}>모두 받기</button><button class="btn" data-close type="button">닫기</button></div>`, { wide: true });
  $('#all', p).onclick = async () => { got(await call('pass')); pass(); };
}
function newbie(): void {
  const s = G.s, day = newbieDay(s, G.d.api.now());
  const rows = NEWBIE.map((d, i) => {
    const done = s.nb.includes(i), open = day >= i + 1, ok = d.goals.every((g) => g.ok(s));
    return `<div class="row plate${open ? '' : ' off'}"><span><b>${i + 1}일차</b><small>${d.goals.map((g) => (g.ok(s) ? '✔ ' : '· ') + g.name).join('<br/>')}</small>${rewardHtml(d.r)}</span><button class="btn${!done && open && ok ? ' gold' : ''}" type="button" data-n="${i}"${!done && open && ok ? '' : ' disabled'}>${done ? '받음' : open ? '받기' : (i + 1) + '일차에'}</button></div>`;
  }).join('');
  const p = pop(`<h2>신규 모험가 7일</h2><p><small>${day <= K.newbieDays ? '시작한 지 ' + day + '일째 · ' + K.newbieDays + '일 안에 받아요' : '기간이 끝났어요'}</small></p><div class="list">${rows}</div><button class="btn" data-close type="button">닫기</button>`, { wide: true });
  for (const b of p.querySelectorAll<HTMLElement>('[data-n]')) b.onclick = async () => { got(await call('newbie', [Number(b.dataset.n)])); newbie(); };
}
export function openAttend(): void {
  const s = G.s;
  if (!s.starter) return;
  const today = s.att.day === s.day;
  const next = today ? s.att.n : (s.att.n % 28) + 1;
  const cells = Array.from({ length: 28 }, (_, k) => {
    const n = k + 1, r = attendReward(s, n);
    const done = today ? n <= s.att.n : n < next;
    return `<div class="att${done ? ' done' : ''}${!today && n === next ? ' now' : ''}"><b>${n}</b>${r.dia ? cur('dia', r.dia) : r.tc ? cur('tc', r.tc) : cur('gold', '')}</div>`;
  }).join('');
  const totals = ATT_TOTAL.map((t, i) => { const taken = s.att.got.includes(i), ready = !taken && s.att.total >= t.days; return `<div class="row plate"><span><b>누적 ${t.days}일</b>${rewardHtml(t.r)}</span><button class="btn${ready ? ' gold' : ''}" type="button" data-t="${i}"${ready ? '' : ' disabled'}>${taken ? '받음' : '받기'}</button></div>`; }).join('');
  const p = pop(`<h2>출석 ${next}일째</h2><p><small>누적 ${s.att.total}일 · 골드는 진행도만큼 늘어요 · 7일마다 뽑기권 · 28일에 다이아</small></p><div class="attgrid">${cells}</div>
    <button class="btn gold big" id="att" type="button"${today ? ' disabled' : ''}>${today ? '오늘은 받았어요' : '오늘 출석 받기'}</button><div class="list">${totals}</div><button class="btn" data-close type="button">닫기</button>`, { wide: true });
  $('#att', p).onclick = async () => { got(await call('attend')); openAttend(); };
  for (const b of p.querySelectorAll<HTMLElement>('[data-t]')) b.onclick = async () => { got(await call('attendTotal', [Number(b.dataset.t)])); openAttend(); };
}
export function openMail(): void {
  const s = G.s;
  const rows = s.mail.slice().reverse().map((m) => `<div class="row plate"><span><b>${esc(m.t)}</b>${rewardHtml(m.r)}<small>${Math.max(0, K.mailDays - Math.floor((G.d.api.now() - m.at) / 86_400_000))}일 남음</small></span><button class="btn gold" type="button" data-i="${m.i}">받기</button></div>`).join('');
  const p = pop(`<h2>우편함</h2><div class="list">${rows || '<p><small>받을 우편이 없어요</small></p>'}</div><div class="two"><button class="btn gold" id="all" type="button"${s.mail.length ? '' : ' disabled'}>모두 받기</button><button class="btn" data-close type="button">닫기</button></div>`, { wide: true });
  for (const b of p.querySelectorAll<HTMLElement>('[data-i]')) b.onclick = async () => { got(await call('mail', [Number(b.dataset.i)])); openMail(); };
  $('#all', p).onclick = async () => { got(await call('mailAll')); openMail(); };
}
function stories(): void {
  const s = G.s;
  const names = ['시작', '보스 앞', '보스 뒤'];
  const rows = REGIONS.map((r, i) => `<div class="row plate"><span><b>${i + 1}. ${r.name}</b><small>${r.story}</small></span><span class="three">${[0, 1, 2].map((k) => `<button class="btn" type="button" data-s="${i * 3 + k}"${s.story.includes(i * 3 + k) ? '' : ' disabled'}>${names[k]}</button>`).join('')}</span></div>`).join('');
  const p = pop(`<h2>지난 이야기</h2><p><small>본 장면을 다시 볼 수 있어요</small></p><div class="list">${rows}</div><button class="btn" data-close type="button">닫기</button>`, { wide: true });
  for (const b of p.querySelectorAll<HTMLElement>('[data-s]')) b.onclick = () => { void playStory(Number(b.dataset.s), true).then(stories); };
}
function help(): void {
  pop(`<h2>도움말</h2><div class="help">
    <p><b>전투</b> 4명 팀 턴제. 속도가 빠를수록 자주 행동해요. 스킬은 쓰고 나면 ${K.skillCd}턴 쉬고, 필살기는 게이지(공격 +${K.gaugeHit} · 피격 +${K.gaugeHurt})가 차면 써요. ${K.limit}턴 안에 못 이기면 패배.</p>
    <p><b>줄</b> 근접 공격은 앞줄(1 · 2번 자리)부터 맞아요. 원거리 · 지원 · 제어는 아무나 고를 수 있어요.</p>
    <p><b>상성</b> 유리하면 피해 +${K.edge}%, 불리하면 −${K.edge}%.</p>
    <div class="edges">${ELEMS.map((e) => `<span>${elDot(e)} ▶ ${STRONG[e].map((x) => elDot(x)).join('')}</span>`).join('')}</div>
    <p><b>배치 보너스</b> 같은 속성 2 · 3 · 4명</p>
    <div class="edges col">${ELEMS.map((e) => `<span>${elDot(e)} ${SET[e].note} ${SET[e].v.join('/')}${SET[e].unit}</span>`).join('')}</div>
    <p><b>성장</b> 레벨 상한(20 · 40 · 60 · 80)에 닿으면 같은 캐릭터 1명으로 합성 진급. 기사 · 보스의 4단계 각성은 같은 캐릭터나 같은 속성 3단계 몬스터로. 4단계끼리는 초월(+5까지).</p>
    <p><b>하루</b> 매일 새벽 5시에 미션 · 소탕 · 던전 횟수가 새로 차요.</p></div><button class="btn" data-close type="button">닫기</button>`, { wide: true });
}

/** 설정 (PRD '편의 기능'): 소리 크기는 HAPPY WORLD 공용 창, 나머지는 이 기기에 남는다 */
function settings(): void {
  const row = (k: keyof Settings, name: string, note: string): string => `<div class="row plate"><span><b>${name}</b><small>${note}</small></span><button class="btn${SETTINGS[k] ? ' gold' : ''}" type="button" data-set="${k}">${SETTINGS[k] ? '켬' : '끔'}</button></div>`;
  const p = pop(`<h2>설정</h2><div class="list">
    <div class="row plate"><span><b>소리</b><small>배경음 · 효과음 크기</small></span><button class="btn" type="button" id="snd">열기</button></div>
    ${row('cutin', '필살기 컷인', '필살기를 쓸 때 그림과 이름을 크게 보여 줘요')}
    ${row('skipGacha', '뽑기 연출 늘 건너뛰기', '뽑은 결과를 바로 보여 줘요')}
    ${row('calm', '움직임 줄이기', '흔들림 · 번쩍임 · 색종이를 빼요 (전투 화면은 다음 전투부터)')}</div>
    <button class="btn" data-close type="button">닫기</button>`, { wide: true });
  $('#snd', p).onclick = () => G.d.openSound();
  for (const b of p.querySelectorAll<HTMLElement>('[data-set]')) b.onclick = () => { const k = b.dataset.set as keyof Settings; setSetting(k, !SETTINGS[k]); G.d.sfx('button'); settings(); };
}

export function drawMore(v: HTMLElement): void {
  const s = G.s, d = dots(s, G.d.api.now());
  const nb = newbieDay(s, G.d.api.now()) <= K.newbieDays && s.nb.length < 7;
  const item = (id: string, img: string, name: string, note: string, dot = false): string => `<button class="row plate" type="button" id="${id}"><img alt="" src="${img}" /><span><b>${name}</b><small>${note}</small></span>${dot ? '<i class="dot"></i>' : ''}</button>`;
  v.innerHTML = [
    item('mMission', icon('quest'), '미션', '오늘 · 이번 주 할 일', d.mission),
    nb ? item('mNewbie', icon('new'), '신규 모험가 7일', '날마다 열리는 목표', d.newbie) : '',
    item('mPass', icon('trophy'), '시즌 패스', 'Lv.' + passLevel(s) + ' / ' + K.passLv, d.pass),
    item('mAch', icon('goal'), '업적', '한 번씩 받는 큰 보상', d.ach),
    item('mDex', icon('party'), '도감', dexCount(s) + '칸 · 팀 능력치 보너스', d.dex),
    item('mRank', icon('rank'), '랭킹', '끝없는 탑 · 이번 주 오른 층'),
    item('mStory', icon('ghost'), '지난 이야기', s.story.length + ' / 21 장면'),
    item('mHelp', icon('skill'), '도움말', '상성 · 배치 보너스 · 성장'),
    item('mSound', icon('settings'), '설정', '소리 · 필살기 컷인 · 뽑기 연출 · 움직임 줄이기'),
    LOCAL_MODE ? `<p class="note">테스트 모드: 이 기기에만 저장돼요 · 해피코인 ${num(G.sia)} (시험용)</p>` : '',
  ].join('');
  const on = (id: string, f: () => void): void => { const b = v.querySelector<HTMLElement>(id); if (b) b.onclick = f; };
  on('#mMission', missions); on('#mNewbie', newbie); on('#mPass', pass); on('#mAch', achievements); on('#mDex', dex);
  on('#mRank', () => G.d.openRanking()); on('#mStory', stories); on('#mHelp', help); on('#mSound', settings);
}
