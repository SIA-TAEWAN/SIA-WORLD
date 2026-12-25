/** 이벤트 (더보기 → 이벤트 · 쿠폰): 목록 · 오픈 기념 출석 · 누적 뽑기 · 기간 한정 픽업 · 탑 주간 순위 · 주말 2배 · 쿠폰 입력. 숫자와 기간은 규칙(events.ts)에서 그대로 읽는다 */
import { CHAR, DG } from '../../../../supabase/functions/_shared/hsummon/data.ts';
import { EV, featured, isWeekend, openEnd, openOn, pullsClaimEnd, pullsClaimOn, pullsOn, weekEnd, weekendEdge } from '../../../../supabase/functions/_shared/hsummon/events.ts';
import { evOpenReady, evOpenSt, evPullsReady, evPullsSt, type Reward } from '../../../../supabase/functions/_shared/hsummon/rules.ts';
import { $, CUR, G, call, closePop, cur, flash, gotToast, ic, icon, now, pop, rewardHtml, rewardTiles, showToast, title } from './core';
import { faceOf } from '../battle/looks';
import { openMail, taskRow } from './more';

const got = (r: { out: Record<string, unknown> } | null): void => { if (r) { flash(); G.d.sfx('claim'); gotToast(r.out.reward as Reward); } };
/** 남은 시간을 짧게: 3일 4시간 · 5시간 12분 · 12분 */
export function leftText(ms: number): string {
  const m = Math.max(0, Math.ceil(ms / 60_000));
  const d = Math.floor(m / 1440), h = Math.floor((m % 1440) / 60);
  return d > 0 ? `${d}일${h ? ' ' + h + '시간' : ''}` : h > 0 ? `${h}시간${m % 60 ? ' ' + (m % 60) + '분' : ''}` : `${Math.max(1, m)}분`;
}
const left = (until: number): string => `<span class="evleft">${leftText(until - now())} 남음</span>`;
/** 다른 탭으로 (탭 버튼을 누른 것과 같다) */
const goTab = (tab: string, inner = ''): void => {
  closePop();
  document.querySelector<HTMLElement>(tab)?.click();
  if (inner) document.querySelector<HTMLElement>(inner)?.click();
};

function openDays(): void {
  const s = G.s, t = now();
  const st = evOpenSt(s), n = EV.open.rewards.length;
  const ready = evOpenReady(s, t), all = st.n >= n;
  const cells = EV.open.rewards.map((r, i) => `<div class="evd${i < st.n ? ' done' : ''}${ready && i === st.n ? ' now' : ''}${i === n - 1 ? ' last' : ''}"><small>${i + 1}일</small>${rewardTiles(r)}${i < st.n ? '<i class="chk on" aria-label="받음"></i>' : ''}</div>`).join('');
  const p = pop(`${title('오픈 기념 출석', 'attendance')}<div class="ev7">${cells}</div>
    <button class="btn gold big" id="evGet" type="button"${ready ? '' : ' disabled'}>${all ? '모두 받았어요' : ready ? `${st.n + 1}일째 받기` : openOn(s.evc, t) ? '오늘은 받았어요' : '끝난 이벤트예요'}</button>
    <p class="hint${all ? ' fin' : ''}">${all ? `<i class="chk on" aria-hidden="true"></i>${n}일 출석을 모두 마쳤어요<br/>전설 보스 선택권은 뽑기 화면에서 써요` : '하루 한 번 · ' + (openOn(s.evc, t) ? leftText(openEnd(s.evc) - t) + ' 남음' : '기간이 끝났어요')}</p>`, { wide: true, tint: 'gold' });
  $('#evGet', p).onclick = async () => { got(await call('evOpen')); openDays(); };
}
function pullSteps(): void {
  const s = G.s, t = now();
  const st = evPullsSt(s), counting = pullsOn(s.evc, t);
  const rows = EV.pulls.steps.map((x, i) => { const done = st.got.includes(i); return taskRow(`data-p="${i}"`, `${x.need}번 뽑기`, st.n, x.need, rewardHtml(x.r), !done && st.n >= x.need && pullsClaimOn(s.evc, t), done); }).join('');
  const p = pop(`${title('누적 뽑기 보상', 'gacha')}<p class="bignum">${ic('gacha', '뽑은 횟수')}<b>${st.n}</b><small>번 뽑음</small></p><div class="list">${rows}</div>
    <button class="btn gold big" id="evGo" type="button"${counting ? '' : ' disabled'}>${counting ? '뽑으러 가기' : '집계가 끝났어요'}</button>
    <p class="hint">${counting ? '캐릭터 · 장비 뽑기 모두 · ' + leftText(s.evc.pulls[1] - t) + ' 남음' : '보상은 ' + leftText(pullsClaimEnd(s.evc) - t) + ' 안에 받아요'}</p>`, { wide: true, tint: 'purple' });
  for (const b of p.querySelectorAll<HTMLElement>('[data-p]')) b.onclick = async () => { got(await call('evPulls', [Number(b.dataset.p)])); pullSteps(); };
  $('#evGo', p).onclick = () => goTab('#tabGacha');
}
function towerRank(): void {
  const names = ['1위', '2위', '3위', '4 ~ 10위'], medals = ['medal_1', 'medal_2', 'medal_3', 'rank'];
  const rows = EV.tower.prizes.map(([, dia], i) => `<div class="row plate evprize">${ic(medals[i] ?? 'rank')}<span><b>${names[i] ?? ''}</b></span><span class="rw">${cur('dia', dia)}</span></div>`).join('');
  const p = pop(`${title('탑 주간 순위', 'tower')}<div class="list">${rows}</div>
    <button class="btn gold big" id="evRank" type="button">랭킹 보기</button>
    <p class="hint">이번 주에 새로 오른 층수 · 보상은 우편으로<br/>월요일 새벽 5시 마감 · ${leftText(weekEnd(now()) - now())} 남음</p>`, { wide: true, tint: 'blue' });
  $('#evRank', p).onclick = () => G.d.openRanking();
}
function weekend(): void {
  const on = isWeekend(G.s.day), t = now();
  const rew = [[CUR.gold.img], [CUR.exp.img], [CUR.stone.img, icon('armor')]];
  const rows = DG.map((d, i) => `<div class="row plate evprize"><img class="ic" alt="" src="${faceOf(d.boss)}" /><span><b>${d.name}</b></span><span class="rw left">${rew[i].map((u) => `<img class="ic" alt="" src="${u}" />`).join('')}<span class="rib x2">${EV.weekend.mul}배</span></span></div>`).join('');
  const p = pop(`${title('주말 던전 2배', 'dungeon')}<div class="list">${rows}</div>
    <button class="btn gold big" id="evDg" type="button">던전으로</button>
    <p class="hint">토 · 일에는 세 던전이 모두 열려요<br/>${on ? '지금 진행 중 · ' + leftText(weekendEdge(t) - t) + ' 남음' : '토요일 새벽 5시부터 · ' + leftText(weekendEdge(t) - t) + ' 뒤'}</p>`, { wide: true, tint: 'gold' });
  $('#evDg', p).onclick = () => goTab('#tabAdv', '[data-adv="dg"]');
}

/** 이벤트 목록: 지금 열려 있는 것만 카드로. 받을 것이 있으면 금빛 + 받기 */
export function openEvents(): void {
  const s = G.s, t = now();
  /** pic = 앞의 작은 그림 (아이콘 · 픽업 보스의 얼굴) */
  const row = (id: string, pic: string, name: string, sub: string, ready = false, right = ''): string =>
    `<button class="row plate task evrow${ready ? ' ready' : ''}" type="button" data-ev="${id}">${pic}<span><b>${name}</b><small>${sub}</small></span>${ready ? '<span class="claim">받기</span>' : right || '<i class="arr"></i>'}</button>`;
  const rows: string[] = [];
  if (openOn(s.evc, t)) {
    const st = evOpenSt(s), all = st.n >= EV.open.rewards.length;
    rows.push(row('open', ic('attendance'), '오픈 기념 출석', `${st.n}/${EV.open.rewards.length}일 · ${all ? '모두 받았어요' : left(openEnd(s.evc))}`, evOpenReady(s, t), all ? '<i class="chk on" aria-label="모두 받음"></i>' : ''));
  }
  if (pullsClaimOn(s.evc, t)) {
    const st = evPullsSt(s);
    rows.push(row('pulls', ic('gacha'), '누적 뽑기 보상', `${st.n}번 · ${pullsOn(s.evc, t) ? left(s.evc.pulls[1]) : '집계 끝 · ' + left(pullsClaimEnd(s.evc))}`, evPullsReady(s, t), st.got.length >= EV.pulls.steps.length ? '<i class="chk on" aria-label="모두 받음"></i>' : ''));
  }
  // 기간 한정 픽업 (운영자가 연 것): 그 기간에만 보인다. 누르면 뽑기 화면으로 — 주간 픽업은 늘 도는 것이라 여기 적지 않는다
  const f = featured(s.evc, t);
  if (f.op) rows.push(row('pick', `<img class="ic" alt="" src="${faceOf(f.c)}" />`, '기간 한정 픽업', `${CHAR[f.c].name} · ${left(f.until)}`));
  const wk = isWeekend(s.day);
  rows.push(row('weekend', ic('dungeon'), '주말 던전 2배', wk ? `진행 중 · ${left(weekendEdge(t))}` : `토 · 일 · ${leftText(weekendEdge(t) - t)} 뒤 시작`, false, wk ? `<span class="rib x2">${EV.weekend.mul}배</span>` : ''));
  rows.push(row('tower', ic('tower'), '탑 주간 순위', `<span>1위</span>${cur('dia', EV.tower.prizes[0][1])}<span>· ${leftText(weekEnd(t) - t)} 남음</span>`));
  const p = pop(`${title('이벤트', 'box_legendary')}<div class="list">${rows.join('')}</div>
    <p class="hint">${ic('mail')}${EV.back.days}일 넘게 쉬다 돌아오면 우편으로 복귀 선물</p>`, { wide: true, tint: 'gold' });
  const open: Record<string, () => void> = { open: openDays, pulls: pullSteps, weekend, tower: towerRank, pick: () => goTab('#tabGacha', '[data-ga="c"]') };
  for (const b of p.querySelectorAll<HTMLElement>('[data-ev]')) b.onclick = () => open[b.dataset.ev!]?.();
}

/** 쿠폰 입력: 글자는 서버만 안다. 맞으면 보상이 우편함으로 온다 */
export function openCoupon(): void {
  const p = pop(`${title('쿠폰', 'box_epic')}
    <input class="codein" id="code" type="text" maxlength="${EV.coupon.maxLen}" autocomplete="off" autocapitalize="characters" spellcheck="false" enterkeyhint="done" placeholder="쿠폰 번호" aria-label="쿠폰 번호" />
    <button class="btn gold big" id="useCode" type="button">받기</button>
    <p class="hint">${ic('mail')}보상은 우편함으로 와요</p>`, { tint: 'gold' });
  const input = $<HTMLInputElement>('#code', p);
  const use = async (): Promise<void> => {
    const code = input.value.trim().toUpperCase();
    if (code.length < EV.coupon.minLen) { G.d.sfx('ui_deny'); return showToast('쿠폰 번호를 입력해 주세요'); }
    const r = await call('coupon', [code]);
    if (!r) return;
    flash(); G.d.sfx('claim');
    openMail();
    showToast('우편함으로 보냈어요');
  };
  $('#useCode', p).onclick = () => { void use(); };
  // 엔터를 누르고 있으면 같은 쿠폰이 여러 번 간다 (받은 직후 '이미 쓴 쿠폰' · 틀린 번호가 여러 번 세어진다) → 한 번만
  input.onkeydown = (e) => { if (e.key === 'Enter' && !e.repeat && !G.busy) void use(); };
}
