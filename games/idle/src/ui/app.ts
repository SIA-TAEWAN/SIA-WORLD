/**
 * 성장 메뉴 · 팝업 (HTML). 전투는 battle/scene.ts (Phaser). 화면 규칙은 PRD '화면 디자인 규칙':
 * 그림 먼저, 카드는 이름 · 지금 값 → 다음 값 · 버튼, 금색 버튼은 지금 할 일, 못 누르는 까닭은 버튼에.
 */
import {
  B, ELEMS, ELEM_NAME, GRADE_NAME, JOB_NAME, MISSIONS, MISSION_NAME, PET_EFFECT, REGIONS, SLOT_ICON, SLOT_NAME, STRONG, critCost, isBoss, jobOf, powi,
  stageElem, stageName, trainCost, EXP, type Elem,
} from '../../../../supabase/functions/_shared/idle/balance.ts';
import { canRebirth, critChance, idleCap, itemScore, knightSlots, leadElem, powerShown, rebirthStart, slotValue, type IdleState } from '../../../../supabase/functions/_shared/idle/rules.ts';
import { ICON, masterBtn, masterReady, relicHtml, relicReady, startMore } from './more';
import type { Store } from '../game/store';
import type { BattleApi } from '../battle/scene';
import { art, dur, esc, fmt, pct } from '../util/fmt';
import { petShown, togglePet } from '../util/petshow';
import { bump, lastTap, roller, sparkle } from './juice';

export interface UiDeps {
  battle: BattleApi;
  store: Store;
  sfx(name: string): void;
  openSound(): void;
  openRanking(): void;
}
type Tab = 'train' | 'gear' | 'knight' | 'pet' | 'rebirth';
const $ = <T extends HTMLElement = HTMLElement>(sel: string) => document.querySelector<T>(sel)!;
const ROLE: Record<Elem, string> = { fire: '한 방 딜러', water: '회복', wind: '빠른 딜러', earth: '앞에서 버티기' };
const SKILLS: Record<Elem, [string, string, number][]> = {
  fire: [['flame_slash', '화염 베기', 10], ['flame_storm', '불꽃 폭풍', 50], ['phoenix_descent', '피닉스 강림', 80]],
  water: [['healing_stream', '치유의 물줄기', 10], ['whirlpool', '소용돌이', 50], ['great_deluge', '대해일', 80]],
  wind: [['gale_combo', '질풍 연참', 10], ['storm_blades', '폭풍 칼날', 50], ['sky_tempest', '천공의 회오리', 80]],
  earth: [['quake', '지진', 10], ['guardian_wall', '수호의 방벽', 50], ['gaia_wrath', '대지의 분노', 80]],
};
const FAIL: Record<string, string> = {
  'no gold': '골드가 모자라요', 'train max': '끝까지 올렸어요', 'cannot merge': '같은 등급 3개가 필요해요', 'enhance max': '끝까지 강화했어요', 'knight locked': '아직 합류할 수 없어요',
  'skill locked': '10레벨에 전직하면 쓸 수 있어요', 'skill wait': '아직 준비 중이에요', 'no wisp': '정령이 사라졌어요', attended: '오늘은 이미 받았어요', 'dungeon locked': '10스테이지를 깨면 열려요',
  'dungeon done': '오늘은 다 들어갔어요', 'no books': '기술서가 모자라요', 'master max': '끝까지 수련했어요', 'no shards': '정령 조각이 모자라요', 'relic max': '끝까지 올렸어요', 'relic locked': '지휘관의 잔이 필요해요',
  'ach not yet': '아직 채우지 못했어요',
  'no boss': '지금은 도전할 보스가 없어요', nothing: '쌓인 보상이 없어요', 'no food': '먹이가 없어요', 'pet max': '다 자랐어요', 'cannot rebirth': '아직 환생할 수 없어요',
  network: '연결이 잠시 끊겼어요', 'need login': '다시 로그인해 주세요', 'game closed': '지금은 닫혀 있는 게임이에요', busy: '잠시 뒤에 다시 해 주세요',
};
const coin = () => `<img alt="" src="${art('items/coin.webp')}" />`;
const faceUrl = (k: Elem, s: IdleState) => art(`knights/${k}${s.female[ELEMS.indexOf(k)] ? '_f' : ''}.webp`);

export function startUi(d: UiDeps): void {
  const { store } = d;
  let tab: Tab = 'train';
  let mult = 1; // 훈련 한 번에: 1 · 10 · 0(최대)
  let slot = 0;
  let rebSub: '' | 'rebirth' | 'relic' = ''; // 환생 탭의 칸. 처음에는 환생이 열렸는지에 따라 고른다
  let panelSig = '';
  let popOpen = '';
  let idleShown = false;
  let pickAsked = -1;
  let seenJob = jobOf(store.cur.level);
  let seenFight = store.cur.last?.at ?? 0;
  let toastTimer = 0;

  for (const img of document.querySelectorAll<HTMLImageElement>('img[data-art]')) img.src = art(img.dataset.art!);

  function toast(html: string): void {
    const t = $('#toast');
    t.innerHTML = html;
    t.classList.add('show');
    window.clearTimeout(toastTimer);
    toastTimer = window.setTimeout(() => t.classList.remove('show'), 2000);
  }
  function closePop(): void {
    popOpen = '';
    $('#overlay').classList.add('hidden');
    $('#overlay').innerHTML = '';
  }
  /** 팝업: title 은 금색 띠, body 는 HTML. data-close 단추 · 바깥을 누르면 닫는다 (must 면 바깥으로는 안 닫힌다) */
  function pop(id: string, title: string, body: string, must = false): HTMLElement {
    popOpen = id;
    const o = $('#overlay');
    o.innerHTML = `<div class="panel pop" role="dialog" aria-modal="true" data-pop="${id}"><h2>${title}</h2>${body}</div>`;
    o.classList.remove('hidden');
    o.dataset.must = must ? '1' : '';
    return o.firstElementChild as HTMLElement;
  }
  $('#overlay').addEventListener('click', (e) => {
    const t = e.target as HTMLElement;
    if ((t === e.currentTarget && !$('#overlay').dataset.must) || t.closest('[data-close]')) { d.sfx('button'); closePop(); }
  });
  const info = (title: string, lines: string[]) => pop('info', title, `<p>${lines.slice(0, 3).join('<br/>')}</p><button class="btn closex" data-close type="button">닫기</button>`);
  /** 크게 반짝일 일 (성장하는 순간) */
  const BIG = new Set(['merge', 'mergeAll', 'enhance', 'relic', 'master', 'rebirth', 'pick', 'feed', 'claim', 'ach', 'attend', 'equipBest']);
  const act = (a: Parameters<Store['do']>[0], args: unknown[] = [], sound = 'button') => {
    d.sfx(sound);
    const at = { ...lastTap() };
    const p = store.do(a, args);
    void p.then((ok) => { if (ok && (BIG.has(a) || a === 'train' || a === 'trade')) sparkle(at.x, at.y, BIG.has(a), a === 'train' ? '#9cf27a' : '#ffe27a'); });
    return p;
  };

  // ---------- 훈련 ----------
  /** 지금 골드로 몇 번 · 얼마 */
  function plan(s: IdleState, kind: 'atk' | 'hp' | 'crit'): { n: number; cost: number; one: number; max: boolean } {
    let n = s.train[kind];
    const one = kind === 'crit' ? critCost(n) : trainCost(n);
    const want = mult === 0 ? 100000 : mult;
    let cost = 0;
    let done = 0;
    while (done < want) {
      if (kind === 'crit' && n >= B.critMaxN) break;
      const c = kind === 'crit' ? critCost(n) : trainCost(n);
      if (cost + c > s.gold) break;
      cost += c;
      n++;
      done++;
    }
    return { n: done, cost, one, max: kind === 'crit' && s.train.crit >= B.critMaxN };
  }
  function trainHtml(s: IdleState): string {
    const rows = ([['atk', '공격', 'icons/stat_str.webp'], ['hp', '체력', 'icons/stat_vit.webp'], ['crit', '치명타', 'icons/stat_luk.webp']] as const).map(([k, name, icon]) => {
      const p = plan(s, k);
      const n = s.train[k];
      const step = Math.max(1, p.n);
      const now = k === 'crit' ? pct(critChance(s)) : `${Math.round(powi(B.trainRate, n) * 100).toLocaleString('ko-KR')}%`;
      const next = k === 'crit' ? pct(B.critBase + B.critPer * Math.min(B.critMaxN, n + step)) : `${Math.round(powi(B.trainRate, n + step) * 100).toLocaleString('ko-KR')}%`;
      const label = p.max ? '최대' : p.n ? `${coin()}${fmt(p.cost)}` : '골드 부족';
      return `<div class="card row"><img class="ico" alt="" src="${art(icon)}" /><div class="txt"><div class="name">${name} Lv.${n}</div>
        <div class="sub">${p.max ? now : `${now} → <b>${next}</b>${p.n ? '' : ` · ${fmt(p.one)}`}`}</div></div>
        <button class="btn gold" type="button" data-train="${k}" ${p.n ? '' : 'disabled'}>${label}</button></div>`;
    });
    const m = (v: number, t: string) => `<button class="btn ${mult === v ? 'gold' : ''}" type="button" data-mult="${v}">${t}</button>`;
    return `<div class="three">${m(1, '×1')}${m(10, '×10')}${m(0, '최대')}</div>${rows.join('')}`;
  }

  // ---------- 장비 ----------
  const better = (s: IdleState, i: number) => s.bag.some((it) => it[0] === i && itemScore(it) > (s.equip[i] ? itemScore(s.equip[i]!) : 0));
  /** 그 칸에서 합성할 수 있는 등급 (없으면 가장 많이 모은 등급과 개수) */
  function mergeOf(s: IdleState, i: number): { grade: number; n: number } {
    let best = { grade: 0, n: 0 };
    for (let g = 0; g < 5; g++) {
      let n = 0;
      for (const it of s.bag) if (it[0] === i && it[1] === g) n++;
      if (n >= 3) return { grade: g, n };
      if (n > best.n) best = { grade: g, n };
    }
    return best;
  }
  const canMergeAny = (s: IdleState) => [0, 1, 2, 3, 4, 5].some((i) => mergeOf(s, i).n >= 3);
  function gearHtml(s: IdleState): string {
    const slots = [0, 1, 2, 3, 4, 5].map((i) => {
      const it = s.equip[i];
      return `<button class="slot ${it ? `g${it[1]}` : 'empty'} ${i === slot ? 'sel' : ''}" type="button" data-slot="${i}" aria-label="${SLOT_NAME[i]}"><img alt="" src="${art(`items/${SLOT_ICON[i]}.webp`)}" />${s.enh[i] ? `<em>+${s.enh[i]}</em>` : ''}${better(s, i) ? '<i class="dot"></i>' : ''}</button>`;
    }).join('');
    const it = s.equip[slot];
    const kind = B.slotAtk[slot] > 0 ? '공격' : '체력';
    const lv = s.enh[slot];
    const name = it ? `<span class="t${it[1]}">${GRADE_NAME[it[1]]} ${SLOT_NAME[slot]}${lv ? ` +${lv}` : ''}</span> <small>${it[2]}단계</small>` : `${SLOT_NAME[slot]} 없음`;
    const sub = it ? `${kind} +${pct(slotValue(it, slot, lv))}${lv < B.enhMax ? ` → <b>+${pct(slotValue(it, slot, lv + 1))}</b>` : ''}` : '몬스터가 떨어뜨려요';
    const mg = mergeOf(s, slot);
    const enh = lv >= B.enhMax ? '최대' : !it ? '장비 없음' : s.gold < B.enhCost[lv] ? '골드 부족' : `${coin()}강화 ${fmt(B.enhCost[lv])}`;
    const counts = [0, 1, 2, 3, 4, 5].map((g) => [g, s.bag.filter((x) => x[0] === slot && x[1] === g).length]).filter((x) => x[1] > 0);
    return `<div class="slots">${slots}</div>
      <div class="card row"><img class="ico" alt="" src="${art(`items/${SLOT_ICON[slot]}.webp`)}" /><div class="txt"><div class="name">${name}</div><div class="sub">${sub}</div></div></div>
      <div class="two"><button class="btn" type="button" data-merge ${mg.n >= 3 ? '' : 'disabled'}>합성 ${Math.min(mg.n, 3)}/3</button>
        <button class="btn gold" type="button" data-enh ${it && lv < B.enhMax && s.gold >= B.enhCost[lv] ? '' : 'disabled'}>${enh}</button></div>
      <div class="two"><button class="btn" type="button" data-mergeall ${canMergeAny(s) ? '' : 'disabled'}>모두 합성</button>
        <button class="btn ${[0, 1, 2, 3, 4, 5].some((i) => better(s, i)) ? 'gold' : ''}" type="button" data-best ${[0, 1, 2, 3, 4, 5].some((i) => better(s, i)) ? '' : 'disabled'}>모두 좋은 것으로</button></div>
      <div class="bag">${counts.map(([g, n]) => `<span class="t${g}">${GRADE_NAME[g]} ${n}</span>`).join('')}</div>
      <div class="note">가방 ${s.bag.length}/${B.bagMax}</div>`;
  }

  // ---------- 기사 ----------
  function knightHtml(s: IdleState): string {
    const job = jobOf(s.level);
    const need = s.level >= B.maxLevel ? 0 : EXP[s.level - 1];
    const nextJob = B.jobLevel[job];
    const head = `<div class="head"><span>기사단 Lv.${s.level}</span><div class="pbar gold"><i style="width:${need ? Math.min(100, (s.exp / need) * 100) : 100}%"></i></div><small>${JOB_NAME[job]}${nextJob ? ` · Lv.${nextJob} 전직` : ''}</small><span class="amt"><img alt="기술서" src="${art(ICON.book)}" />${s.books}</span></div>`;
    const foe = stageElem(s.stage);
    const lead = leadElem(s);
    const cards = s.knights.map((k, i) => {
      const rec = STRONG[k] === foe;
      const skills = SKILLS[k].map(([id, name, lv]) => `<button type="button" class="${s.level >= lv ? '' : 'lock'}" data-skill="${esc(name)}|${lv}" aria-label="${esc(name)}"><img alt="" src="${art(`skills/${id}.webp`)}" /></button>`).join('');
      const kl = s.kl[ELEMS.indexOf(k)];
      return `<div class="card row"><button class="facebtn" type="button" data-look="${ELEMS.indexOf(k)}" aria-label="${ELEM_NAME[k]}의 기사 모습 바꾸기"><img class="face ${k === lead ? 'lead' : ''}" alt="" src="${faceUrl(k, s)}" /><i>⇄</i></button>
        <div class="txt"><div class="name"><img alt="" src="${art(`icons/el_${k}.webp`)}" style="width:16px;height:16px;vertical-align:-2px" /> ${ELEM_NAME[k]}의 기사${rec ? '<span class="tagrec">추천</span>' : ''}</div><div class="sub">${ROLE[k]}${kl ? ` · 수련 Lv.${kl}` : ''}</div><div class="skills">${skills}</div></div>
        <div class="col"><button class="btn small ${k !== lead && rec ? 'gold' : ''}" type="button" data-lead="${i}" ${k === lead ? 'disabled' : ''}>${k === lead ? '선봉 ✓' : '선봉으로'}</button>
        ${masterBtn(s, k)}</div></div>`;
    });
    const open = knightSlots(s);
    for (let i = s.knights.length; i < 4; i++) {
      cards.push(i < open
        ? `<div class="card row"><img class="ico" alt="" src="${art('icons/party.webp')}" /><div class="txt"><div class="name">새 기사</div><div class="sub">합류할 기사를 골라요</div></div><button class="btn gold" type="button" data-pick>기사 고르기</button></div>`
        : `<div class="card row"><img class="ico" alt="" src="${art('icons/lock.webp')}" /><div class="txt"><div class="name">빈 자리</div><div class="sub">${B.join[i]}스테이지를 깨면 합류</div></div></div>`);
    }
    if (!s.knights.length) cards.unshift(`<div class="card row"><img class="ico" alt="" src="${art('icons/skill.webp')}" /><div class="txt"><div class="name">견습기사</div><div class="sub">1스테이지를 깨면 원소를 골라요</div></div>
      <button class="btn small" type="button" data-look="4">${s.female[4] ? '여 → 남' : '남 → 여'}</button></div>`);
    return head + cards.join('') + `<div class="note"><span class="amt"><img alt="전투력" src="${art('items/weapon.webp')}" />${fmt(powerShown(s))}</span></div>`;
  }
  function pickPop(s: IdleState): void {
    let female = false;
    let chosen: Elem | null = null;
    const draw = () => {
      const cards = ELEMS.map((k) => `<button class="pick ${chosen === k ? 'sel' : ''}" type="button" data-el="${k}" ${s.knights.includes(k) ? 'disabled' : ''}>
        <img alt="" src="${art(`knights/${k}${female ? '_f' : ''}.webp`)}" /><b>${ELEM_NAME[k]}의 기사</b><small>${s.knights.includes(k) ? '함께하는 중' : ROLE[k]}</small></button>`).join('');
      const el = pop('pick', '기사 고르기', `<div class="picks">${cards}</div><div class="two"><button class="btn" type="button" data-sex>${female ? '여자 모습' : '남자 모습'}</button>
        <button class="btn gold" type="button" data-go ${chosen ? '' : 'disabled'}>${chosen ? '함께하기' : '기사를 골라요'}</button></div>`);
      el.addEventListener('click', (e) => {
        const t = (e.target as HTMLElement).closest<HTMLElement>('button');
        if (!t) return;
        if (t.dataset.el) { chosen = t.dataset.el as Elem; d.sfx('button'); draw(); }
        else if (t.dataset.sex !== undefined) { female = !female; d.sfx('button'); draw(); }
        else if (t.dataset.go !== undefined && chosen) { closePop(); void act('pick', [chosen, female], 'job_up'); }
      });
    };
    draw();
  }
  function leadPop(s: IdleState): void {
    if (!s.knights.length) { info('선봉', ['1스테이지를 깨고 첫 기사를 고르면', '선봉을 정할 수 있어요']); return; }
    const foe = stageElem(s.stage);
    const lead = leadElem(s);
    const rows = s.knights.map((k, i) => `<button class="pick ${k === lead ? 'sel' : ''}" type="button" data-i="${i}"><img alt="" src="${faceUrl(k, s)}" /><b>${ELEM_NAME[k]}${STRONG[k] === foe ? '<span class="tagrec">추천</span>' : ''}</b>
      <small>${STRONG[k] === foe ? '모두 공격 +30%' : STRONG[foe] === k ? '불리' : '보통'}</small></button>`).join('');
    const el = pop('lead', '선봉 고르기', `<p><img alt="" src="${art(`icons/el_${foe}.webp`)}" style="width:18px;height:18px;vertical-align:-3px" /> 이곳 몬스터는 ${ELEM_NAME[foe]} 원소</p><div class="picks">${rows}</div><button class="btn closex" data-close type="button">닫기</button>`);
    el.addEventListener('click', (e) => {
      const t = (e.target as HTMLElement).closest<HTMLElement>('[data-i]');
      if (t) { closePop(); void act('lead', [Number(t.dataset.i)]); }
    });
  }

  // ---------- 펫 ----------
  function petHtml(s: IdleState): string {
    const rows = REGIONS.map((r, i) => {
      const lv = s.pets[i];
      if (!lv) return `<div class="card row"><img class="petimg none" alt="" src="${art(`pets/${r.pet}_1.webp`)}" /><div class="txt"><div class="name">???</div><div class="sub">${r.name} 보스를 잡으면 만나요</div></div></div>`;
      const need = lv < 3 ? B.petFeed[lv - 1] : 0;
      const eff = `${PET_EFFECT[i]} +${pct(B.petRate[lv], 0)}${lv < 3 ? ` → <b>+${pct(B.petRate[lv + 1], 0)}</b>` : ''}`;
      const on = petShown()[i];
      return `<div class="card row pet"><button class="petpick ${on ? 'on' : ''}" type="button" data-show="${i}" aria-pressed="${on}" aria-label="${r.petName} 데리고 다니기"><img class="petimg" alt="" src="${art(`pets/${r.pet}_${lv}.webp`)}" /><i></i></button><div class="txt"><div class="name">${r.petName} ${lv}단계</div><div class="sub">${eff}</div></div>
        <button class="btn feed ${lv < 3 && s.food > 0 ? 'gold' : ''}" type="button" data-feed="${i}" ${lv < 3 && s.food > 0 ? '' : 'disabled'}>${lv >= 3 ? '다 자람' : `<img alt="먹이" src="${art(ICON.food)}" />${s.fed[i]}/${need}`}</button></div>`;
    });
    const tn = s.food >= B.foodPerBook * 10 ? 10 : 1;
    const can = s.food >= B.foodPerBook;
    const trade = `<div class="card row pet"><img class="ico" alt="" src="${art(ICON.book)}" /><div class="txt"><div class="name">먹이 바꾸기</div><div class="sub"><span class="amt"><img alt="먹이" src="${art(ICON.food)}" />${B.foodPerBook * tn}</span>→ <span class="amt"><img alt="기술서" src="${art(ICON.book)}" />${tn}</span></div></div><button class="btn feed ${can ? 'gold' : ''}" type="button" data-trade="${tn}" ${can ? '' : 'disabled'}>바꾸기</button></div>`;
    return `<div class="head"><span class="amt"><img alt="먹이" src="${art(ICON.food)}" />${s.food}</span></div>${rows.join('')}${trade}`;
  }

  // ---------- 환생 ----------
  function rebirthHtml(s: IdleState): string {
    const cleared = s.stage - 1;
    const ok = canRebirth(s);
    const need = Math.max(B.rebirthStage, s.rebirthAt + B.rebirthGap);
    const why = s.stones || s.rebirthAt ? `${need}스테이지를 깨면 다시 환생할 수 있어요` : `${need}스테이지를 깨면 열려요`;
    const b = (k: string, t: string, n: number) => `<button class="btn ${ok ? 'gold' : ''}" type="button" data-rebirth="${k}" ${ok ? '' : 'disabled'}>${t}${n ? ` ×${n}` : ''}</button>`;
    const cur = rebSub || (cleared >= B.rebirthStage || s.stones || s.rebirthAt ? 'rebirth' : 'relic');
    const seg = (id: string, name: string, dot: boolean) => `<button type="button" class="seg ${id === cur ? 'sel' : ''}" data-rsub="${id}">${name}${dot ? '<i class="dot"></i>' : ''}</button>`;
    const segs = `<div class="segs half">${seg('rebirth', '환생', ok)}${seg('relic', '유물', relicReady(s))}</div>`;
    if (cur === 'relic') return segs + relicHtml(s);
    return `${segs}<div class="card"><div class="stone"><img alt="" src="${art('icons/orb.webp')}" /><div><b>정령석 ${s.stones}</b><span>공격 · 체력 ${fmt(powi(2, s.stones))}배 → <b class="up">${fmt(powi(2, s.stones + 1))}배</b></span></div></div></div>
      <div class="note">${ok ? `지금 환생하면 ${stageName(rebirthStart(cleared))}에서 다시 시작해요` : why}</div>
      <div class="three">${b('gold', `<img alt="골드" src="${art('items/coin.webp')}" />+${pct(B.pickGold, 0)}`, s.picks.gold)}${b('exp', `<img alt="경험치" src="${art('icons/exp.webp')}" />+${pct(B.pickExp, 0)}`, s.picks.exp)}${b('gear', `<img alt="장비 확률" src="${art('items/box_epic.webp')}" />+${pct(B.pickGear, 0)}`, s.picks.gear)}</div>`;
  }
  function rebirthPop(s: IdleState, pick: string): void {
    const name = { gold: `골드 +${pct(B.pickGold, 0)}`, exp: `경험치 +${pct(B.pickExp, 0)}`, gear: `장비 확률 +${pct(B.pickGear, 0)}` }[pick] ?? '';
    const el = pop('rebirth', '환생', `<p class="bigt">정령석 +1</p><p><img alt="" src="${art(ICON.shard)}" style="width:18px;height:18px;vertical-align:-3px" /> 정령 조각 +${B.rebirthShards + Math.floor((s.stage - 1) / B.rebirthShardPer)}</p><p>공격 · 체력이 두 배가 되고 <b class="up">${name}</b><br/><small>${stageName(rebirthStart(s.stage - 1))}에서 다시 시작 · 골드와 훈련은 처음으로</small></p>
      <div class="two"><button class="btn" data-close type="button">그만두기</button><button class="btn gold" data-go type="button">환생하기</button></div>`);
    el.querySelector('[data-go]')!.addEventListener('click', () => { closePop(); void act('rebirth', [pick], 'job_up'); });
  }

  // ---------- 보상 ----------
  function idleHtml(s: IdleState): string {
    const p = s.pending;
    return `<p class="bigt">${dur(p.sec)}<small> / ${Math.round(idleCap(s) / 3600)}시간</small></p><div class="pbar gold"><i style="width:${Math.min(100, (p.sec / idleCap(s)) * 100)}%"></i></div>
      <div class="loot"><div><img alt="" src="${art('items/coin.webp')}" />${fmt(p.gold)}</div><div><img alt="" src="${art('icons/exp.webp')}" />${fmt(p.exp)}</div><div><img alt="" src="${art('items/box_epic.webp')}" />${p.gear.length}</div></div>
      <button class="btn gold big" type="button" data-claim>모두 받기</button>`;
  }
  function claimWire(el: HTMLElement): void {
    el.querySelector('[data-claim]')?.addEventListener('click', () => {
      const before = store.cur.level;
      closePop();
      void act('claim', [], 'coin').then((ok) => { if (ok && store.cur.level > before) toast(`기사단 Lv.${store.cur.level}`); });
    });
  }
  function idlePop(s: IdleState): void { claimWire(pop('idle', '쌓인 보상', idleHtml(s), true)); }
  function missionHtml(s: IdleState): string {
    const rows = MISSIONS.map((m) => {
      const need = B.missionNeed[m];
      const done = s.paid.includes(m);
      return `<div class="mis ${done ? 'done' : ''}"><span>${MISSION_NAME[m]}<div class="pbar gold"><i style="width:${Math.round(Math.min(1, s.mis[m] / need) * 100)}%"></i></div></span><b>${Math.min(s.mis[m], need)}/${need}</b><img alt="${done ? '받음' : ''}" src="${art('icons/happycoin.webp')}" /></div>`;
    }).join('');
    const pend = s.pending.sec > 0 ? idleHtml(s) : '';
    return `${pend}<div class="card">${rows}</div><div class="wallet"><span class="amt"><img alt="오늘 받은 해피코인" src="${art('icons/happycoin.webp')}" />${Math.min(s.paid.length, B.coinDay)} / ${B.coinDay}</span></div>`;
  }
  const more = startMore({ store, sfx: d.sfx, pop, toast, act, missionHtml, wireMission: claimWire, battle: d.battle, close: closePop });

  // ---------- 그리기 ----------
  function drawPanel(force = false): void {
    const s = store.cur;
    const html = tab === 'train' ? trainHtml(s) : tab === 'gear' ? gearHtml(s) : tab === 'knight' ? knightHtml(s) : tab === 'pet' ? petHtml(s) : rebirthHtml(s);
    const sig = tab + html;
    if (!force && sig === panelSig) return;
    panelSig = sig;
    $('#panel').innerHTML = html;
    // 방금 누른 단추의 줄: 다시 그려도 반짝이고, 오른 숫자가 통 튄다
    if (pressSel && performance.now() - pressAt < 600) {
      const el = $('#panel').querySelector<HTMLElement>(pressSel);
      (el?.closest<HTMLElement>('.row') ?? el?.closest<HTMLElement>('.card'))?.classList.add('jz-hit');
    }
  }
  let pressSel = '';
  let swapT = 0;
  let pressAt = 0;
  function setTab(t: Tab): void {
    tab = t;
    pressSel = '';
    bump($('#panel'), 'jz-swap');
    // 등장 연출은 탭을 바꾼 그때만: 표시를 남겨 두면 단추를 누르거나 숫자가 바뀌어 다시 그릴 때마다 목록 전체가 사라졌다 떠오른다
    window.clearTimeout(swapT);
    swapT = window.setTimeout(() => $('#panel').classList.remove('jz-swap'), 420);
    for (const b of document.querySelectorAll<HTMLElement>('#tabs .tab')) b.classList.toggle('sel', b.dataset.tab === t);
    $('#panel').scrollTop = 0;
    drawPanel(true);
  }
  const text = (sel: string, v: string) => { const el = $(sel); if (el.textContent !== v) el.textContent = v; };
  const rollGold = roller($('#vGold'), fmt);
  function refresh(): void {
    // 가려진 탭에서는 다시 그리지 않는다 (0.2초마다 탭 전체의 HTML 을 만들어 비교한다). 돌아오면 바로 한 번 그린다
    if (document.hidden) return;
    const s = store.cur;
    const now = store.now();
    rollGold(s.gold);
    text('#vStone', String(s.stones));
    text('#vLevel', `Lv.${s.level}`);
    text('#vSia', fmt(store.sia));
    text('#stageName', stageName(s.fight ? s.fight.stage : s.stage));
    const foe = stageElem(s.stage);
    const elIcon = $<HTMLImageElement>('#stageElem');
    if (elIcon.dataset.el !== foe) { elIcon.dataset.el = foe; elIcon.src = art(`icons/el_${foe}.webp`); }
    const fill = $('#stageFill');
    const bar = fill.parentElement!;
    if (s.fight) {
      // 보스: 남은 시간 (30초)
      bar.classList.add('boss');
      fill.style.width = `${Math.max(0, Math.min(100, (1 - (now - s.fight.start) / (s.fight.lim * 1000)) * 100))}%`;
    } else {
      bar.classList.remove('boss');
      fill.style.width = `${Math.min(100, ((s.kills + s.acc) / B.killsPerStage) * 100)}%`;
    }
    const lead = leadElem(s);
    const li = $<HTMLImageElement>('#leadIcon');
    const lsrc = lead ? art(`icons/el_${lead}.webp`) : art('icons/party.webp');
    if (li.dataset.src !== lsrc) { li.dataset.src = lsrc; li.src = lsrc; }
    $('#leadBtn').classList.toggle('gold', !!lead && STRONG[lead] !== foe && s.knights.some((k) => STRONG[k] === foe));
    const boss = $<HTMLButtonElement>('#bossBtn');
    // 언제든 도전할 수 있다. 금색은 '지금 할 일' (보스 스테이지) 일 때만
    boss.disabled = !!s.fight;
    boss.classList.toggle('gold', isBoss(s.stage) || !!s.fight);
    const bossHtml = s.fight ? '싸우는 중' : isBoss(s.stage) ? '보스 도전' : `보스 도전<br/><small>${10 - (s.stage % 10)}스테이지 앞</small>`;
    const bt = $('#bossText');
    if (bt.dataset.h !== bossHtml) { bt.dataset.h = bossHtml; bt.innerHTML = bossHtml; }
    const auto = $('#autoBtn');
    auto.classList.toggle('on', s.auto);
    text('#autoBtn b', s.auto ? '켬' : '끔');
    $('#offline').classList.toggle('hidden', !store.offline);
    const dots: [string, boolean][] = [
      ['#tabGear', [0, 1, 2, 3, 4, 5].some((i) => better(s, i)) || canMergeAny(s)],
      ['#tabKnight', s.knights.length < knightSlots(s) || masterReady(s)],
      ['#tabPet', s.food > 0 && s.pets.some((p) => p > 0 && p < 3)],
      ['#tabRebirth', canRebirth(s) || relicReady(s)],
    ];
    for (const [sel, on] of dots) $(`${sel} .dot`).classList.toggle('hidden', !on);
    drawPanel();
    more.tick(s, now, popOpen);

    // 알아서 뜨는 것: 쌓인 보상 → 새 기사 → 전직 → 보스 결과
    if (s.pending.sec < 60) idleShown = false;
    if (popOpen) return;
    if (s.pending.sec >= 60 && !idleShown) { idleShown = true; idlePop(s); return; }
    if (s.knights.length < knightSlots(s) && pickAsked !== s.knights.length) { pickAsked = s.knights.length; pickPop(s); return; }
    const job = jobOf(s.level);
    if (job > seenJob) {
      seenJob = job;
      d.sfx('job_up');
      pop('job', '전직', `<p class="bigt">${JOB_NAME[job]}</p><p>네 기사가 함께 전직했어요<br/><small>새 기술이 열렸어요</small></p><button class="btn gold big" data-close type="button">좋아요</button>`);
      return;
    }
    if (s.last && s.last.at !== seenFight) {
      seenFight = s.last.at;
      if (s.last.win && s.last.pet >= 0) {
        const r = REGIONS[s.last.pet];
        pop('pet', '새 펫', `<p><img alt="" src="${art(`pets/${r.pet}_1.webp`)}" style="width:120px;height:120px;object-fit:contain" /></p><p class="bigt">${r.petName}</p><p>${PET_EFFECT[s.last.pet]} +${pct(B.petRate[1], 0)}</p><button class="btn gold big" data-close type="button">좋아요</button>`);
      } else if (!s.last.win) toast(s.last.why === 'dead' ? '체력 훈련이 더 필요해요' : '공격이 조금 모자라요');
    }
  }

  // ---------- 누르기 ----------
  $('#tabs').addEventListener('click', (e) => {
    const b = (e.target as HTMLElement).closest<HTMLElement>('.tab');
    if (b) { d.sfx('button'); setTab(b.dataset.tab as Tab); }
  });
  $('#panel').addEventListener('click', (e) => {
    const t = (e.target as HTMLElement).closest<HTMLElement>('button');
    if (!t || (t as HTMLButtonElement).disabled) return;
    const s = store.cur;
    const ds = t.dataset;
    const dk = Object.keys(ds)[0];
    pressSel = dk ? `[data-${dk.replace(/[A-Z]/g, (c) => '-' + c.toLowerCase())}="${CSS.escape(ds[dk] ?? '')}"]` : '';
    pressAt = performance.now();
    if (ds.train) void act('train', [ds.train, mult], 'coin');
    else if (ds.mult !== undefined) { mult = Number(ds.mult); d.sfx('button'); drawPanel(true); }
    else if (ds.slot !== undefined) { slot = Number(ds.slot); d.sfx('button'); drawPanel(true); }
    else if (ds.merge !== undefined) void act('merge', [slot, mergeOf(s, slot).grade], 'levelup');
    else if (ds.mergeall !== undefined) void act('mergeAll', [], 'levelup');
    else if (ds.enh !== undefined) void act('enhance', [slot], 'levelup');
    else if (ds.best !== undefined) void act('equipBest', [], 'enter');
    else if (ds.lead !== undefined) void act('lead', [Number(ds.lead)]);
    else if (ds.look !== undefined) void act('look', [Number(ds.look), !s.female[Number(ds.look)]]);
    else if (ds.pick !== undefined) { d.sfx('button'); pickPop(s); }
    else if (ds.skill) { const [name, lv] = ds.skill.split('|'); d.sfx('button'); info(name, [s.level >= Number(lv) ? '전투 화면의 궁극기 버튼으로 써요' : `${lv}레벨에 열려요`]); }
    else if (ds.show !== undefined) { d.sfx('button'); togglePet(Number(ds.show)); drawPanel(true); }
    else if (ds.feed !== undefined) void act('feed', [Number(ds.feed)], 'potion');
    else if (ds.rebirth) { d.sfx('button'); rebirthPop(s, ds.rebirth); }
    else if (ds.trade) void act('trade', [Number(ds.trade)], 'coin');
    else if (ds.rsub) { rebSub = ds.rsub as 'rebirth' | 'relic'; d.sfx('button'); $('#panel').scrollTop = 0; drawPanel(true); }
    else if (ds.relic !== undefined) void act('relic', [Number(ds.relic)], 'levelup');
    else if (ds.autoult !== undefined) void act('autoUlt', [!s.autoUlt]);
    else if (ds.master !== undefined) void act('master', [Number(ds.master)], 'levelup');
  });
  $('#leadBtn').addEventListener('click', () => { d.sfx('button'); leadPop(store.cur); });
  $('#bossBtn').addEventListener('click', () => void act('boss', [], 'boss_appear'));
  $('#rewardBtn').addEventListener('click', () => { d.sfx('button'); more.hub('mission'); });
  $('#autoBtn').addEventListener('click', () => void act('auto', [!store.cur.auto]));
  $('#soundBtn').addEventListener('click', () => d.openSound());
  $('#rankBtn').addEventListener('click', () => { d.sfx('button'); d.openRanking(); });
  $('#curGold').addEventListener('click', () => info('골드', ['몬스터를 잡으면 얻어요', '훈련과 강화에 써요']));
  $('#curStone').addEventListener('click', () => info('정령석', ['환생하면 1개씩 얻어요', '1개마다 공격 · 체력이 두 배', '함께 받는 정령 조각으로 유물을 키워요']));
  $('#curLevel').addEventListener('click', () => info('기사단 레벨', ['네 기사가 함께 써요', '10 · 50 · 80레벨에 전직해요']));
  $('#curSia').addEventListener('click', () => info('해피코인', ['하루 임무 하나에 1개', `하루 ${B.coinDay}개까지 받아요`]));

  setTab('train');
  refresh();
  window.setInterval(refresh, 200);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) refresh(); });
}
/** 토스트만 따로 쓰는 곳 (해피코인 · 거절 알림) */
export function showToast(html: string): void {
  const t = document.querySelector<HTMLElement>('#toast');
  if (!t) return;
  t.innerHTML = html;
  t.classList.add('show');
  window.setTimeout(() => t.classList.remove('show'), 2200);
}
export const failText = (reason: string): string => FAIL[reason] ?? '잠시 뒤에 다시 해 주세요';
