/**
 * 궁극기 버튼 · 정령 · 던전 · 보상 창의 출석 / 업적 / 도감 · 유물 (PRD '더 할 거리'). 팝업 틀과 임무 줄은 app.ts 것을 받아 쓴다.
 * 여기서도 규칙은 계산하지 않는다: 누른 것을 store.do 로 보내고, 그린 것은 store.cur 에서 읽는다.
 */
import {
  ACH, ATTEND, B, BUFF_NAME, DUNGEON_NAME, ELEMS, ELEM_NAME, MOB_NAME, REGIONS, RELICS, RL, achFood, achShards, jobOf, masterCost, mobGold, relicCost, type Elem, type Reward,
} from '../../../../supabase/functions/_shared/idle/balance.ts';
import {
  achReady, achValue, attendIndex, canAttend, dexStars, dexTotal, dungeonFloor, dungeonOpen, dungeonReward, ultCd, ultReady, type ActionId, type IdleState,
} from '../../../../supabase/functions/_shared/idle/rules.ts';
import type { Store } from '../game/store';
import type { BattleApi } from '../battle/scene';
import { art, fmt } from '../util/fmt';

export interface MoreDeps {
  store: Store;
  sfx(name: string): void;
  pop(id: string, title: string, body: string, must?: boolean, icon?: string): HTMLElement;
  toast(html: string): void;
  act(a: ActionId, args?: unknown[], sound?: string): Promise<boolean>;
  /** 보상 창의 '임무' 칸 (쌓인 보상 + 하루 임무) */
  missionHtml(s: IdleState): string;
  wireMission(el: HTMLElement): void;
  battle: BattleApi;
  close(): void;
}
type Sub = 'mission' | 'attend' | 'ach' | 'dex';
const SUBS: [Sub, string][] = [['mission', '임무'], ['attend', '출석'], ['ach', '업적'], ['dex', '도감']];
/** 궁극기 그림 · 이름: 전직 단계마다 (1차 · 2차 · 3차) */
const ULT: Record<Elem, [string, string][]> = {
  fire: [['flame_slash', '화염 베기'], ['flame_storm', '불꽃 폭풍'], ['phoenix_descent', '피닉스 강림']],
  water: [['healing_stream', '치유의 물줄기'], ['whirlpool', '소용돌이'], ['great_deluge', '대해일']],
  wind: [['gale_combo', '질풍 연참'], ['storm_blades', '폭풍 칼날'], ['sky_tempest', '천공의 회오리']],
  earth: [['quake', '지진'], ['guardian_wall', '수호의 방벽'], ['gaia_wrath', '대지의 분노']],
};
export const ICON = { shard: 'ui/gem.png', book: 'items/scroll.webp', food: 'items/potion_small.webp', coin: 'items/coin.webp', gear: 'items/box_epic.webp' };
const $ = <T extends HTMLElement = HTMLElement>(sel: string) => document.querySelector<T>(sel)!;
const img = (src: string, cls = '') => '<img alt="" ' + (cls ? 'class="' + cls + '" ' : '') + 'src="' + art(src) + '" />';
const BUFF_ICON = ['items/coin.webp', 'icons/stat_str.webp', 'icons/exp.webp'];
const ACH_ICON: Record<string, string> = { stage: 'icons/goal.webp', kills: 'items/weapon.webp', boss: 'icons/trophy.webp', level: 'icons/exp.webp', train: 'icons/stat_str.webp', craft: 'icons/smithy.webp', rebirth: 'icons/orb.webp', pet: 'pets/azure_1.webp', dungeon: 'icons/dungeon.webp', skill: 'icons/skill.webp', dex: 'icons/quest.webp', attend: 'icons/attendance.webp' };
const bar = (v: number, need: number) => '<div class="pbar gold"><i style="width:' + Math.round(Math.min(1, need > 0 ? v / need : 1) * 100) + '%"></i></div>';
const amount = (icon: string, text: string) => '<span class="amt">' + img(icon) + text + '</span>';

/** 보상 한 묶음을 그림 + 숫자로 */
export function rewardHtml(r: Reward, s: IdleState): string {
  let h = '';
  if (r.goldKills) h += amount(ICON.coin, fmt(Math.floor(mobGold(s.best)) * r.goldKills));
  if (r.food) h += amount(ICON.food, String(r.food));
  if (r.books) h += amount(ICON.book, String(r.books));
  if (r.shards) h += amount(ICON.shard, String(r.shards));
  if (r.gear) h += amount(ICON.gear, String(r.gear[0]));
  return h;
}
export const ultName = (k: Elem, level: number): string => ULT[k][Math.max(1, jobOf(level)) - 1][1];

/** 환생 칸 아래의 유물 목록 */
export function relicHtml(s: IdleState): string {
  const rows = RELICS.map((r, i) => {
    const lv = s.relic[i];
    const max = lv >= r.max;
    const cost = max ? 0 : relicCost(i, lv);
    const can = !max && s.shards >= cost;
    const btn = i === RL.crown && max
      ? '<button class="chip ' + (s.autoUlt ? 'on' : '') + '" type="button" role="switch" aria-checked="' + s.autoUlt + '" data-autoult>자동 <i class="sw"></i></button>'
      : '<button class="btn feed ' + (can ? 'gold' : '') + '" type="button" data-relic="' + i + '" ' + (can ? '' : 'disabled') + '>' + (max ? '최대' : img(ICON.shard) + cost) + '</button>';
    return '<div class="card row pet">' + img(r.icon, 'ico') + '<div class="txt"><div class="name">' + r.name + (r.max > 1 ? ' <small>' + lv + '/' + r.max + '</small>' : '') + '</div><div class="sub">' + r.text + '</div></div>' + btn + '</div>';
  });
  return '<div class="head"><span>정령 조각으로 키워요</span><span class="amt">' + img(ICON.shard) + s.shards + '</span></div>' + rows.join('');
}
export const relicReady = (s: IdleState): boolean => RELICS.some((r, i) => s.relic[i] < r.max && s.shards >= relicCost(i, s.relic[i]));
export const masterReady = (s: IdleState): boolean => s.knights.some((k) => { const lv = s.kl[ELEMS.indexOf(k)]; return lv < B.klMax && s.books >= masterCost(lv); });
/** 기사 카드의 수련 버튼 */
export function masterBtn(s: IdleState, k: Elem): string {
  const e = ELEMS.indexOf(k);
  const lv = s.kl[e];
  if (lv >= B.klMax) return '<button class="btn small" type="button" disabled>수련 최대</button>';
  const c = masterCost(lv);
  const can = s.books >= c;
  return '<button class="btn small ' + (can ? 'gold' : '') + '" type="button" data-master="' + e + '" ' + (can ? '' : 'disabled') + '>수련 ' + img(ICON.book) + c + '</button>';
}

export function startMore(d: MoreDeps) {
  const { store } = d;
  let sub: Sub = 'mission';
  let ultSig = '?';
  let attendAsked = -1;
  let ultPrev: number[] | null = null;
  const ults = $('#ults');

  // ---------- 궁극기 ----------
  function drawUlts(s: IdleState, now: number): void {
    const job = jobOf(s.level);
    const sig = job < 1 ? '' : s.knights.join(',') + job;
    if (sig !== ultSig) {
      ultSig = sig;
      ults.innerHTML = job < 1 ? '' : s.knights.map((k, i) => '<button class="ult el-' + k + '" type="button" data-ult="' + i + '" aria-label="' + ELEM_NAME[k] + ' 궁극기 ' + ULT[k][job - 1][1] + '">' + img('skills/' + ULT[k][job - 1][0] + '.webp') + '<i></i><em></em></button>').join('');
    }
    if (job < 1) return;
    const cd = ultCd(s) * 1000;
    ults.querySelectorAll<HTMLElement>('.ult').forEach((b, i) => {
      const left = s.ult[ELEMS.indexOf(s.knights[i])] - now;
      const wait = left > 0;
      b.classList.toggle('wait', wait);
      b.style.setProperty('--p', String(wait ? Math.min(100, (left / cd) * 100) : 0));
      const t = wait ? String(Math.ceil(left / 1000)) : '';
      const em = b.lastElementChild!;
      if (em.textContent !== t) em.textContent = t;
    });
  }
  /** 궁극기를 썼다 (대기 시각이 뒤로 갔다): 기술 이름 띠와 번쩍임. 알아서 쓴 것도 같이 잡힌다 */
  function ultShow(s: IdleState): void {
    const prev = ultPrev;
    ultPrev = s.ult.slice();
    if (!prev) return;
    const job = jobOf(s.level);
    if (job < 1) return;
    const k = s.knights.find((x) => s.ult[ELEMS.indexOf(x)] > prev[ELEMS.indexOf(x)]);
    if (!k) return;
    const el = $('#ultBanner');
    el.innerHTML = img('skills/' + ULT[k][job - 1][0] + '.webp') + '<b>' + ULT[k][job - 1][1] + '</b>';
    for (const x of [el, $('#ultFlash')]) { x.className = x.id === 'ultBanner' ? 'ultbanner' : 'ultflash'; void x.offsetWidth; x.classList.add('el-' + k, 'go'); }
  }
  ults.addEventListener('click', (e) => {
    const b = (e.target as HTMLElement).closest<HTMLElement>('.ult');
    if (!b) return;
    const i = Number(b.dataset.ult);
    const s = store.cur;
    if (!ultReady(s, i, store.now())) return;
    void d.act('ult', [i], 'skill_' + s.knights[i]);
  });

  // ---------- 정령 ----------
  $('#wisp').addEventListener('click', () => {
    void d.act('wisp', [], 'levelup').then((ok) => { const b = store.cur.buff; if (ok && b) d.toast(img(BUFF_ICON[b.k]) + '×' + B.buffMult[b.k] + ' · ' + Math.round((b.until - store.now()) / 1000) + '초'); });
  });

  // ---------- 던전 ----------
  function dungeonPop(res = ''): void {
    const s = store.cur;
    if (!dungeonOpen(s)) { d.pop('info', '던전', '<p>' + B.dgOpen + '스테이지를 깨면 열려요</p>', false, 'icons/dungeon.webp'); return; }
    const lv = dungeonFloor(s);
    const icons = [ICON.coin, ICON.food, ICON.gear];
    const rows = [0, 1, 2].map((i) => {
      const [gold, food, gear, books] = dungeonReward(s, i, lv);
      const left = B.dgPerDay - s.dg.used[i];
      const what = (gold ? amount(ICON.coin, fmt(gold)) : '') + (food ? amount(ICON.food, String(food)) : '') + (gear ? amount(ICON.gear, String(gear)) + amount(ICON.book, String(books)) : '');
      return '<div class="card row pet">' + img(icons[i], 'ico') + '<div class="txt"><div class="name">' + DUNGEON_NAME[i] + '</div><div class="sub">' + what + '</div></div>'
        + '<button class="btn feed gold" type="button" data-dg="' + i + '" ' + (left > 0 ? '' : 'disabled') + '>' + (left > 0 ? '입장 ' + left + '/' + B.dgPerDay : '내일 다시') + '</button></div>';
    }).join('');
    const el = d.pop('dungeon', '던전 ' + lv + '층', res + rows, false, 'icons/dungeon.webp');
    el.addEventListener('click', (e) => {
      const t = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-dg]');
      if (!t || t.disabled) return;
      void enterDungeon(Number(t.dataset.dg));
    });
  }
  /** 던전에 들어간다: 전투 화면에서 그 층의 대장과 싸우는 것을 보여 준 뒤 보상을 받는다 (도중에 나가면 횟수는 줄지 않는다) */
  let inDungeon = false;
  async function enterDungeon(i: number): Promise<void> {
    if (inDungeon) return;
    inDungeon = true;
    const lv = dungeonFloor(store.cur);
    const [gold, food, gear, books] = dungeonReward(store.cur, i, lv);
    d.close();
    d.sfx('boss_appear');
    $('#dgName').textContent = DUNGEON_NAME[i] + ' ' + lv + '층';
    $('#dgBar').classList.remove('hidden');
    document.body.classList.add('indungeon');
    await d.battle.dungeon(i, lv);
    $('#dgBar').classList.add('hidden');
    document.body.classList.remove('indungeon');
    const ok = await d.act('dungeon', [i], 'coin');
    inDungeon = false;
    if (!ok) return;
    const got = gold ? amount(ICON.coin, '+' + fmt(gold)) : food ? amount(ICON.food, '+' + food) : amount(ICON.gear, '+' + gear) + amount(ICON.book, '+' + books);
    dungeonPop('<div class="dgres">' + img('items/box_legendary.webp', 'chest') + '<b>' + DUNGEON_NAME[i] + ' ' + lv + '층 돌파!</b><div>' + got + '</div></div>');
  }
  $('#dgSkip').addEventListener('click', () => { d.sfx('button'); d.battle.skipDungeon(); });
  $('#dungeonBtn').addEventListener('click', () => { d.sfx('button'); dungeonPop(); });

  // ---------- 보상 창: 임무 · 출석 · 업적 · 도감 ----------
  const achAny = (s: IdleState) => ACH.some((a) => achReady(s, a.id));
  const subDot = (id: Sub, s: IdleState, now: number) => (id === 'mission' ? s.pending.sec >= 60 : id === 'attend' ? canAttend(s, now) : id === 'ach' ? achAny(s) : false);
  function attendHtml(s: IdleState, now: number): string {
    const can = canAttend(s, now);
    const next = attendIndex(s);
    // 이번 7일 가운데 받은 수 (오늘 받았고 7일째였으면 일곱 칸 모두)
    const done = can || s.att.n === 0 ? next : next === 0 ? ATTEND.length : next;
    const days = ATTEND.map((r, i) => '<div class="day ' + (i < done ? 'done' : can && i === next ? 'now' : '') + '"><b>' + (i + 1) + '일</b><span class="rw">' + rewardHtml(r, s) + '</span>' + (i < done ? img('icons/check.webp', 'ck') : '') + '</div>').join('');
    return '<div class="days">' + days + '</div><button class="btn gold big" type="button" data-attend ' + (can ? '' : 'disabled') + '>' + (can ? '출석 보상 받기' : '내일 다시 와요') + '</button>';
  }
  function achHtml(s: IdleState): string {
    const rows = ACH.map((a, i) => {
      const t = s.ach[a.id] ?? 0;
      const all = t >= a.need.length;
      const v = achValue(s, a.id);
      const need = all ? a.need[a.need.length - 1] : a.need[t];
      const ok = !all && v >= need;
      const html = '<div class="card row pet ach ' + (all ? 'all' : '') + '">' + img(ACH_ICON[a.id] ?? 'icons/trophy.webp', 'ico') + '<div class="txt"><div class="name">' + a.name + (all ? '' : ' <small>' + (t + 1) + '단계</small>') + '</div>' + bar(v, need)
        + '<div class="sub">' + (all ? '모두 받았어요' : fmt(Math.min(v, need)) + ' / ' + fmt(need) + ' · ' + amount(ICON.shard, String(achShards(t))) + amount(ICON.food, String(achFood(t)))) + '</div></div>'
        + '<button class="btn feed ' + (ok ? 'gold' : '') + '" type="button" data-ach="' + a.id + '" ' + (ok ? '' : 'disabled') + '>' + (all ? '완료' : '받기') + '</button></div>';
      // 받을 수 있는 것이 위로, 다 받은 것이 아래로
      return { html, key: (ok ? 0 : all ? 2 : 1) * 100 + i };
    });
    return rows.sort((x, y) => x.key - y.key).map((r) => r.html).join('');
  }
  /** 보상으로 받는 것들을 지금 얼마나 가졌나 */
  const walletHtml = (s: IdleState) => '<div class="wallet">' + amount(ICON.shard, String(s.shards)) + amount(ICON.book, String(s.books)) + amount(ICON.food, String(s.food)) + '</div>';
  function dexHtml(s: IdleState): string {
    const star = (n: number) => '<i>' + '★'.repeat(n) + '<s>' + '★'.repeat(3 - n) + '</s></i>';
    const tiles: string[] = [];
    REGIONS.forEach((r, ri) => {
      r.mobs.forEach((m, j) => { const n = s.dex[ri * 3 + j]; tiles.push('<div class="dex ' + (n ? '' : 'none') + '">' + img('mobs/' + m + '.webp') + '<b>' + (n ? MOB_NAME[m] : '???') + '</b>' + star(dexStars(n, false)) + '<small>' + fmt(n) + '</small></div>'); });
    });
    REGIONS.forEach((r, ri) => { const n = s.dex[18 + ri]; tiles.push('<div class="dex boss ' + (n ? '' : 'none') + '">' + img('mobs/' + r.boss + '.webp') + '<b>' + (n ? r.bossName : '???') + '</b>' + star(dexStars(n, true)) + '<small>' + fmt(n) + '</small></div>'); });
    const total = dexTotal(s);
    return '<div class="wallet big"><span class="amt star">★ ' + total + '</span><span class="amt up">' + img(ICON.coin) + '+' + Math.round(total * B.dexRate * 100) + '%</span></div><div class="dexgrid">' + tiles.join('') + '</div>';
  }
  function hub(want: Sub = sub, keep = 0): void {
    sub = want;
    const s = store.cur;
    const now = store.now();
    const seg = SUBS.map(([id, name]) => '<button type="button" class="segb ' + (id === sub ? 'on' : '') + '" data-sub="' + id + '">' + name + (subDot(id, s, now) ? '<i class="dot"></i>' : '') + '</button>').join('');
    const body = sub === 'mission' ? d.missionHtml(s) : sub === 'attend' ? attendHtml(s, now) + walletHtml(s) : sub === 'ach' ? walletHtml(s) + achHtml(s) : dexHtml(s);
    const el = d.pop('hub', '보상', '<div class="seg">' + seg + '</div>' + body, false, 'items/box_epic.webp');
    const scr = el.querySelector<HTMLElement>('.popin')!; // 긴 창은 안쪽이 스크롤된다
    scr.scrollTop = keep;
    if (sub === 'mission') d.wireMission(el);
    el.addEventListener('click', (e) => {
      const t = (e.target as HTMLElement).closest<HTMLButtonElement>('button');
      if (!t || t.disabled) return;
      if (t.dataset.sub) { d.sfx('button'); hub(t.dataset.sub as Sub); }
      else if (t.dataset.attend !== undefined) { const r = ATTEND[attendIndex(store.cur)]; void d.act('attend', [], 'coin'); d.toast('출석 보상 ' + rewardHtml(r, store.cur)); hub('attend'); }
      else if (t.dataset.ach) { void d.act('ach', [t.dataset.ach], 'coin'); hub('ach', scr.scrollTop); }
    });
  }

  /** 0.2초마다: 궁극기 대기 · 알아서 쓰기 · 정령 · 버프 · 빨간 점 */
  function tick(s: IdleState, now: number, popOpen: string): void {
    drawUlts(s, now);
    ultShow(s);
    if (s.autoUlt && !document.hidden) {
      for (let i = 0; i < s.knights.length; i++) if (ultReady(s, i, now)) { void store.do('ult', [i]); break; }
    }
    $('#wisp').classList.toggle('hidden', now < s.wisp);
    const chip = $('#buffChip');
    const on = !!s.buff && now < s.buff.until;
    chip.classList.toggle('hidden', !on);
    if (on) { const t = '×' + B.buffMult[s.buff!.k] + ' ' + Math.ceil((s.buff!.until - now) / 1000) + '초'; if (chip.dataset.t !== t) { chip.dataset.t = t; chip.innerHTML = img(BUFF_ICON[s.buff!.k]) + t; chip.setAttribute('aria-label', BUFF_NAME[s.buff!.k]); } }
    $('#rewardDot').classList.toggle('hidden', !(s.pending.sec >= 60 || canAttend(s, now) || achAny(s)));
    $('#dungeonBtn').classList.toggle('lock', !dungeonOpen(s));
    $('#dungeonDot').classList.toggle('hidden', !(dungeonOpen(s) && s.dg.used.some((u) => u < B.dgPerDay)));
    // 출석: 기사를 둘 모은 뒤부터, 들어온 날 한 번 알아서 연다 (처음 온 사람의 첫 훈련을 막지 않는다)
    if (!popOpen && s.pending.sec < 60 && s.knights.length >= 2 && canAttend(s, now) && attendAsked !== s.day) { attendAsked = s.day; hub('attend'); }
  }
  return { tick, hub, dungeonPop };
}
