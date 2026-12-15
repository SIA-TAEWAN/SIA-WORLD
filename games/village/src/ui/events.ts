import { RES_NAME, type ResId } from '../data/balance';
import { BUILDING } from '../data/buildings';
import { josa } from '../data/goals';
import { RESIDENT, RESIDENTS, affLevel, type ResidentId } from '../data/residents';
import {
  FEST_GOALS, FUN, GUEST, GUESTS, QUARRELS, SIEGE_PRIZES, STORIES, STORY_COIN, TREASURES, TREASURE_NAME, TREASURE_PRIZES, TRIPS, amt, festDecor, festName, festReached, festRoom, freshStories,
  packOf, siegeLeft, siegeLoot, siegeNext, siegeWaves, tripOf, tripPct, YOKAI, type Gain, type GuestChoice, type StoryDef,
} from '../game/fun';
import { countOf, residentOf, type VillageState } from '../game/rules';
import type { FestInfo } from '../net/api';
import { duration, esc, num } from './app';
import { artUrl, icon, menuIcon } from './icons';
import { face, hearts } from './people';

/**
 * [마을 일] 판 (2026-12-15): 손님 · 지키기(요괴 습격 · 멍뭉이 · 되갚기) · 탐험 · 이야기 · 축제. 글과 모양만 만든다. 누르는 일은 ui/village.ts 가 받는다:
 *   data-etab="guest" · data-guest="0|1|2" · data-raid · data-guard · data-trip="곳" · data-crew="주민" · data-tripgo · data-tripback
 *   data-story="이야기" · data-quarrel="a|b|cake" · data-festn="±n" · data-festgive · data-festclaim="now|old"
 */
export type EventTab = 'guest' | 'guard' | 'trip' | 'story' | 'fest';
const TABS: [EventTab, string][] = [['guest', '손님'], ['guard', '지키기'], ['trip', '탐험'], ['story', '이야기'], ['fest', '축제']];

/** 탭마다 기다리는 일의 수 (배지) */
export function eventsTodo(s: VillageState, now: number): Record<EventTab, number> {
  const f = s.profile.fun;
  return {
    guest: f.guest && f.guest.until > now ? 1 : 0,
    guard: 0,
    trip: f.trip && f.trip.until <= now ? 1 : 0,
    story: (f.quarrel && f.quarrel.until > now ? 1 : 0) + freshStories(s).length,
    fest: 0,
  };
}

/** 화면이 들고 있는 것 (고르는 중인 것 · 서버에서 읽은 축제 합계) */
export interface EventsView {
  tripTo: string;
  crew: ResidentId[];
  fest: FestInfo | null;
  festFailed: boolean;
  festN: number;
}

const cost = (res: ResId, n: number, have?: number) => `<span class="cost ${have !== undefined && have < n ? 'lack' : ''}">${icon(res)}${num(n)}</span>`;
const clock = (left: number, live: string) => `<span data-live="${live}">${duration(left / 1000)}</span>`;
const lock = (level: number, what: string) => `<p class="soft empty">🔒 마을 레벨 ${level}부터 ${what}</p>`;
const art = (name: string, cls: string, alt = '') => `<img class="${cls}" src="${artUrl(name)}" alt="${alt}" draggable="false" onerror="this.style.visibility='hidden'" />`;

export function eventsPanel(s: VillageState, tab: EventTab, now: number, v: EventsView): string {
  const todo = eventsTodo(s, now);
  const tabs = TABS.map(([id, name]) => `<button data-etab="${id}" class="${tab === id ? 'sel' : ''}">${name}${todo[id] ? `<i class="dot">${todo[id]}</i>` : ''}</button>`).join('');
  const body = tab === 'guest' ? guestTab(s, now) : tab === 'guard' ? guardTab(s, now) : tab === 'trip' ? tripTab(s, now, v) : tab === 'story' ? storyTab(s, now) : festTab(s, now, v);
  return `<div class="sheet-head"><h3>${menuIcon('events', '🏮')} 마을 일</h3><button class="icon-btn" data-close aria-label="닫기">✕</button></div>
    <div class="seg wide ev-tabs">${tabs}</div>${body}`;
}

// ───────────────────────── 손님 ─────────────────────────

/** 선택지에 딸린 값 · 받는 것 */
function choiceHint(c: GuestChoice, s: VillageState): string {
  const lv = s.profile.level;
  const out: string[] = [];
  if (c.luck) out.push('뭘 받을지 몰라요');
  else if (c.coin) out.push(cost('coin', amt(c.coin, lv)));
  if (c.res) out.push(cost(c.res.res, amt(c.res.n, lv)));
  if (c.exp) out.push(`<span class="cost">${icon('exp')}${amt(c.exp, lv)}</span>`);
  if (c.aff) out.push(`<span class="cost aff">모두 ♥ +${c.aff}</span>`);
  if (c.hurry) out.push(`짓는 일 ${duration(c.hurry / 1000)} 당기기`);
  if (c.treasure) out.push('가끔 보물');
  return `<span class="costs">${c.pay ? `${cost(c.pay.res, amt(c.pay.n, lv), s.admin ? undefined : s.profile.resources[c.pay.res])}<i class="to">→</i>` : ''}${out.join(' ')}</span>`;
}
function guestTab(s: VillageState, now: number): string {
  const f = s.profile.fun;
  if (s.profile.level < FUN.guest_level) return lock(FUN.guest_level, '떠돌이 손님이 찾아와요');
  const dex = `<div class="dex-box"><b>만난 손님 ${f.met.length} / ${GUESTS.length}${countOf(s, 'prize_gourd') ? '' : ` · 모두 만나면 「${BUILDING.prize_gourd.name}」`}</b><div class="dex-row g8">${GUESTS.map((g) =>
    `<span class="dex ${f.met.includes(g.id) ? 'got' : ''}">${art(`guest-${g.id}`, f.met.includes(g.id) ? 'ev-dex' : 'ev-dex shut')}<small>${f.met.includes(g.id) ? g.name.split(' ').at(-1) : s.profile.level < g.level ? `레벨 ${g.level}` : '?'}</small></span>`).join('')}</div></div>`;
  const at = f.guest && f.guest.until > now ? f.guest : null;
  if (!at) return `<p class="soft empty">지금은 손님이 없어요${f.guestNext > now ? `<br/>${clock(f.guestNext - now, 'guestnext')} 뒤에 누가 올지도 몰라요` : ''}</p>${dex}`;
  const g = GUEST[at.id];
  const choice = (i: 0 | 1) => {
    const c = g.choices[i];
    const lack = !s.admin && !!c.pay && s.profile.resources[c.pay.res] < amt(c.pay.n, s.profile.level);
    const idle = !!c.hurry && !s.buildings.some((b) => b.state === 'building' || b.state === 'upgrading');
    return `<button class="btn ev-pick" data-guest="${i}" ${lack || idle ? 'disabled' : ''}><b>${c.label}</b>${idle ? '<span class="soft">지금은 짓는 일이 없어요</span>' : choiceHint(c, s)}</button>`;
  };
  return `<div class="ev-guest">${art(`guest-${g.id}`, 'ev-who')}<div class="ev-say"><b>${g.name}</b><p>${g.hello}</p><small class="soft">${clock(at.until - now, 'guestleft')} 뒤에 떠나요</small></div></div>
    <div class="ev-picks">${choice(0)}${choice(1)}<button class="btn small" data-guest="2">그냥 보내기</button></div>${dex}`;
}

// ───────────────────────── 지키기 ─────────────────────────

function guardTab(s: VillageState, now: number): string {
  const f = s.profile.fun;
  const stage = siegeNext(s);
  const left = siegeLeft(s, now);
  const done = f.siege >= FUN.siege_stages;
  const boss = siegeWaves(stage).find((w) => YOKAI[w.id].boss);
  const prize = SIEGE_PRIZES.find((p) => p.stage > f.siege);
  const loot = siegeLoot(stage, !done);
  const raid = s.profile.level < FUN.siege_level
    ? lock(FUN.siege_level, '밤에 요괴가 쳐들어와요')
    : `<div class="ev-raid">
        <div class="p-tx"><b>👹 요괴 습격 <small>${done ? `${FUN.siege_stages}단계를 모두 막았어요` : `${stage}단계`}</small>${boss ? ` <i class="tag">대장 ${YOKAI[boss.id].name}</i>` : ''}</b>
          <span class="soft">주민을 세워 밤새 마을 회관을 지켜요. 져도 잃는 것은 없어요</span>
          <span class="costs">${cost('coin', loot.coin)}${cost('stone', loot.stone)}<span class="cost">${icon('exp')}${loot.exp}</span></span>
          <small class="soft">오늘 전리품 ${left}번 남음 · 처음 막은 단계는 언제나 두 배${prize ? ` · ${prize.stage}단계 「${BUILDING[prize.type].name}」` : ''}</small></div>
        <button class="btn primary" data-raid>막으러 가기</button></div>
      <p class="soft note">화살 망루는 쏘고, 장승 둘레는 요괴가 느려지고, 덫은 묶고, 돌담은 길을 막아요. 어디에 두느냐가 중요해요</p>`;
  const dog = residentOf(s, 'dog');
  const on = f.guardUntil > now;
  const guard = `<h4>서리 막기</h4><div class="p-row ${dog ? '' : 'off'}">${face('dog')}<div class="p-tx"><b>멍뭉이에게 밤 지키기 맡기기</b><span class="soft">${duration(FUN.guard_ms / 1000)} 동안 서리 성공 확률 −${FUN.guard_pct}%p</span></div>
      ${!dog ? '<span class="lock">🔒 멍뭉이가 이사 와야 해요</span>' : on ? `<span class="lock on">지키는 중<br/>${clock(f.guardUntil - now, 'guard')}</span>` : `<button class="btn small primary" data-guard ${!s.admin && s.profile.resources.cake < FUN.guard_cake ? 'disabled' : ''}>${cost('cake', FUN.guard_cake, s.admin ? undefined : s.profile.resources.cake)} 주기</button>`}</div>
    <div class="p-row"><div class="p-tx"><b>덫 ${countOf(s, 'snare')}개</b><span class="soft">들킨 서리꾼이 엽전 ${FUN.snare_fine}닢을 더 물어줘요. 요괴도 걸려요</span></div><button class="btn small" data-tab="deco">짓기</button></div>`;
  const back = f.grudges.filter((g) => g.until > now);
  const list = back.length
    ? back.map((g) => `<div class="r-row"><em class="r-pl">😤</em><div class="p-tx" data-nobrand><b>${esc(g.nick || '누군가')}</b><span class="soft">${duration((g.until - now) / 1000)} 안에 되갚을 수 있어요</span></div><button class="btn small primary" data-visit="${esc(g.who)}">되갚아 주기</button></div>`).join('')
    : '<p class="soft note">서리를 당하면 이틀 안에 되갚을 수 있어요</p>';
  return `${raid}${guard}<h4>되갚기 <small class="soft">성공 확률 +${FUN.grudge_pct}%p · 하루 횟수를 쓰지 않아요</small></h4><div class="b-list">${list}</div>`;
}

// ───────────────────────── 탐험 ─────────────────────────

function tripTab(s: VillageState, now: number, v: EventsView): string {
  const f = s.profile.fun;
  if (s.profile.level < FUN.trip_level) return lock(FUN.trip_level, '주민을 탐험 보낼 수 있어요');
  const next = TREASURE_PRIZES.find((p) => p.n > f.treasures.length);
  const dex = `<div class="dex-box"><b>보물 ${f.treasures.length} / ${TREASURES.length}${next ? ` · ${next.n}가지 모으면 「${BUILDING[next.type].name}」` : ''}</b><div class="dex-row g8">${TREASURES.map((t) =>
    `<span class="dex ${f.treasures.includes(t.id) ? 'got' : ''}">${art(`tre-${t.id}`, f.treasures.includes(t.id) ? 'ev-dex' : 'ev-dex shut')}<small>${f.treasures.includes(t.id) ? t.name.split(' ').at(-1) : '?'}</small></span>`).join('')}</div></div>`;
  if (f.trip) {
    const t = tripOf(f.trip.to)!;
    const back = f.trip.until <= now;
    return `<div class="ev-trip"><b>${t.name}${back ? '에서 돌아왔어요!' : '에 갔어요'}</b><div class="ev-crew">${f.trip.crew.map((id) => face(id)).join('')}</div>
      ${back ? '<button class="btn primary" data-tripback>맞이하기 🎒</button>' : `<div class="exp"><i data-live="tripbar"></i><span data-live="trip"></span></div><small class="soft">탐험 간 주민은 습격 때 함께 싸울 수 없어요 (일터의 힘은 그대로)</small>`}</div>${dex}`;
  }
  const to = tripOf(v.tripTo) ?? TRIPS[0];
  const crew = v.crew.filter((id) => residentOf(s, id));
  const places = TRIPS.map((t) => {
    const shut = s.profile.level < t.level;
    const fresh = t.treasures.filter((x) => !f.treasures.includes(x)).length;
    return `<button class="ev-place ${t.id === to.id ? 'sel' : ''}" data-trip="${t.id}" ${shut ? 'disabled' : ''}><b>${t.name}</b><small>${shut ? `🔒 레벨 ${t.level}` : `${t.hours}시간${fresh ? ' · 새 보물' : ''}`}</small></button>`;
  }).join('');
  const pack = packOf(s, to, Math.max(1, crew.length));
  const lack = !s.admin && s.profile.resources[pack.res] < pack.n;
  return `<div class="ev-places">${places}</div>
    <p class="soft note">${to.say} · 한 명마다 ${to.loot.map((l) => cost(l.res, amt(l.n, s.profile.level))).join(' ')}</p>
    <h4>누가 갈까요? <small class="soft">${FUN.trip_crew}명까지 · 친할수록 보물을 잘 찾아요</small></h4>
    <div class="ev-pickers">${RESIDENTS.filter((d) => residentOf(s, d.id)).map((d) => `<button class="${crew.includes(d.id) ? 'sel' : ''}" data-crew="${d.id}" aria-pressed="${crew.includes(d.id)}">${face(d.id)}<small>${d.nick}</small></button>`).join('')}</div>
    <div class="actions ev-go"><button class="btn primary" data-tripgo ${crew.length === 0 || lack ? 'disabled' : ''}>도시락 ${cost(pack.res, pack.n, s.admin ? undefined : s.profile.resources[pack.res])} 싸서 보내기${crew.length ? ` · 보물 ${tripPct(s, crew)}%` : ''}</button></div>${dex}`;
}

// ───────────────────────── 이야기 ─────────────────────────

function storyTab(s: VillageState, now: number): string {
  const f = s.profile.fun;
  const q = f.quarrel && f.quarrel.until > now ? f.quarrel : null;
  const nick = (id: ResidentId) => RESIDENT[id].nick;
  let top = '';
  if (q) {
    const k = QUARRELS[q.k];
    top = `<div class="ev-quarrel"><b>💢 ${k.why} 다퉈요</b>
      <div class="ev-line">${face(q.a)}<p>${k.a}</p></div><div class="ev-line r"><p>${k.b}</p>${face(q.b)}</div>
      <div class="ev-picks three"><button class="btn small" data-quarrel="a">${nick(q.a)} 편들기<small>♥ +${FUN.quarrel_side}</small></button><button class="btn small" data-quarrel="b">${nick(q.b)} 편들기<small>♥ +${FUN.quarrel_side}</small></button>
      <button class="btn small primary" data-quarrel="cake" ${!s.admin && s.profile.resources.cake < FUN.quarrel_cake ? 'disabled' : ''}>떡 나눠 화해 ${cost('cake', FUN.quarrel_cake, s.admin ? undefined : s.profile.resources.cake)}<small>둘 다 ♥ +${FUN.quarrel_both}</small></button></div></div>`;
  }
  const fresh = freshStories(s);
  const rows = STORIES.filter((x) => residentOf(s, x.who)).map((x) => {
    const read = f.stories.includes(x.id);
    const open = read || fresh.includes(x);
    const lv = affLevel(residentOf(s, x.who)!.affinity);
    const n = open ? (read ? 1 : 0) : 2;
    return { n, html: `<div class="p-row ${open ? '' : 'off'}">${face(x.who)}<div class="p-tx"><b>${open ? x.title : '아직 모르는 이야기'}${open && !read ? ' <i class="tag">새 이야기</i>' : ''}</b><span class="soft">${nick(x.who)} ${hearts(lv)}</span></div>
      ${open ? `<button class="btn small ${read ? '' : 'primary'}" data-story="${x.id}">${read ? '다시 듣기' : `듣기 ${cost('coin', STORY_COIN[x.aff])}`}</button>` : `<span class="lock">🔒 친밀도 ♥${x.aff}</span>`}</div>` };
  });
  return `${top}<p class="soft note">주민과 친해지면 속마음을 들려줘요 · <b>${f.stories.length}</b> / ${STORIES.length}</p>
    <div class="b-list">${rows.sort((a, b) => a.n - b.n).map((r) => r.html).join('') || '<p class="soft empty">아직 주민이 없어요</p>'}</div>`;
}

// ───────────────────────── 축제 ─────────────────────────

/** 낼 수 있는 가장 많은 떡 */
export const festMax = (s: VillageState, now: number) => Math.min(festRoom(s.profile.fun, now), s.admin ? FUN.fest_day_cap : s.profile.resources.cake);
/** 받을 보상이 있나 */
export const festReady = (s: VillageState, fest: FestInfo | null, which: 'now' | 'old') => {
  const m = which === 'now' ? s.profile.fun.fest : s.profile.fun.festOld;
  return !!fest && m.gave >= FUN.fest_min && festReached(fest[which]) > m.got;
};
function festTab(s: VillageState, now: number, v: EventsView): string {
  if (s.profile.level < FUN.fest_level) return lock(FUN.fest_level, '마을 축제에 함께해요');
  const f = s.profile.fun;
  const fest = v.fest;
  if (!fest) return `<p class="soft empty">${v.festFailed ? '축제 소식을 불러오지 못했어요. 잠시 후 다시 열어 주세요' : '불러오는 중…'}</p>`;
  const lv = s.profile.level;
  const deco = festDecor(f.fest.id);
  const top = FEST_GOALS[FEST_GOALS.length - 1];
  const max = festMax(s, now);
  const n = Math.max(0, Math.min(v.festN, max));
  const prizes = [cost('coin', amt(40, lv)), cost('coin', amt(80, lv)), `<span class="cost">${BUILDING[deco].name}</span>`];
  const old = festReady(s, fest, 'old') ? `<div class="p-row"><div class="p-tx"><b>지난달 ${festName(f.festOld.id)}</b><span class="soft">받지 않은 보상이 있어요</span></div><button class="btn small primary" data-festclaim="old">받기</button></div>` : '';
  return `${old}<div class="ev-fest"><b>🏮 ${festName(f.fest.id)}</b><span class="soft">모든 마을이 떡을 모아 여는 이달의 잔치예요 · ${num(fest.people)}명이 함께</span>
      <div class="exp"><i style="width:${Math.min(100, (fest.now / top) * 100)}%"></i><span>떡 ${num(fest.now)} / ${num(top)}</span></div>
      <div class="ev-goals">${FEST_GOALS.map((g, i) => `<span class="${fest.now >= g ? 'got' : ''}"><b>${fest.now >= g ? '✔ ' : ''}${num(g)}개</b>${prizes[i]}</span>`).join('')}</div>
      <div class="ev-give"><button class="btn small" data-festn="-10">−10</button><button class="btn small" data-festn="-1">−</button><span class="cost big">${icon('cake')}${n}</span><button class="btn small" data-festn="1">＋</button><button class="btn small" data-festn="10">＋10</button></div>
      <div class="actions"><button class="btn primary" data-festgive ${n < 1 ? 'disabled' : ''}>떡 ${n}개 내기</button><button class="btn ${festReady(s, fest, 'now') ? 'primary' : ''}" data-festclaim="now" ${festReady(s, fest, 'now') ? '' : 'disabled'}>보상 받기</button></div>
      <small class="soft">내가 낸 떡 ${num(f.fest.gave)}개 · 오늘 ${num(festRoom(f, now))}개 더 낼 수 있어요 · ${FUN.fest_min}개 이상 낸 마을이 보상을 받아요</small></div>
    ${fest.top.length ? `<h4>떡을 많이 낸 마을</h4><div class="b-list">${fest.top.map((t, i) => `<div class="r-row"><em class="r-pl">${i + 1}</em><div class="p-tx" data-nobrand><b>${esc(t.nick)}</b></div><span class="cost">${icon('cake')}${num(t.n)}</span></div>`).join('')}</div>` : ''}`;
}

// ───────────────────────── 받은 것 ─────────────────────────

/** 받은 것 목록 (창 안) */
export function gainHtml(g: Gain): string {
  const out = (Object.entries(g.res) as [ResId, number][]).map(([k, n]) => cost(k, n));
  if (g.exp) out.push(`<span class="cost">${icon('exp')}${num(g.exp)}</span>`);
  if (g.aff) out.push(`<span class="cost aff">♥ +${g.aff}</span>`);
  return `${out.length ? `<div class="costs ev-gain">${out.join('')}</div>` : ''}${g.treasure ? `<p class="ev-new">${art(`tre-${g.treasure}`, 'ev-tre')}보물 <b>${TREASURE_NAME[g.treasure]}</b>${josa(TREASURE_NAME[g.treasure], '을', '를')} 찾았어요!</p>` : ''}${
    g.gifts.map((t) => `<p class="ev-new">🎁 <b>${BUILDING[t].name}</b>${josa(BUILDING[t].name, '이', '가')} 보관함에 들어왔어요</p>`).join('')}`;
}
/** 받은 것 한 줄 (알림) */
export function gainText(g: Gain): string {
  const out = (Object.entries(g.res) as [ResId, number][]).map(([k, n]) => `${RES_NAME[k]} ${num(n)}`);
  if (g.exp) out.push(`경험치 ${num(g.exp)}`);
  if (g.aff) out.push(`친밀도 +${g.aff}`);
  if (g.treasure) out.push(`보물 「${TREASURE_NAME[g.treasure]}」`);
  for (const t of g.gifts) out.push(`「${BUILDING[t].name}」`);
  return out.join(' · ');
}
export const storyHtml = (x: StoryDef) => `<div class="ev-story">${face(x.who)}${x.lines.map((l) => `<p>${l}</p>`).join('')}</div>`;
/** 습격 끝 창의 글 */
export function raidEndHtml(r: Gain & { win: boolean; paid: boolean }, down: number): string {
  if (!r.win) return `<p>요괴들이 마을 회관에서 신나게 놀다 갔어요. 잃은 것은 없어요!</p><p class="soft">망루를 올리거나, 요괴가 오는 쪽에 덫 · 장승을 두고 주민과 더 친해져 보세요</p>`;
  return `<p>${down === 0 ? '아무도 쓰러지지 않고 막아 냈어요!' : '밤새 마을을 지켜 냈어요!'}</p>${gainHtml(r)}${r.paid ? '' : '<p class="soft">오늘 전리품은 다 받았어요. 다음 단계를 막으면 또 받아요</p>'}`;
}
