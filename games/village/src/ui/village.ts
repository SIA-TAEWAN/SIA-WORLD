import Phaser from 'phaser';
import { ANGLER_TITLE, SEORI_TITLES, CAPPED, CONST, FISH, HALL_NEED, MASTER_TITLE, SPECIALTIES, isSpecialty, popularOf, tablePct, LAND_NEED, LAND_PRICE, LAND_SIZES, LEVEL_EXP, MARKET_LIMIT, NAME_RE, PRICES, RES_IDS, RES_NAME, STORAGE_CAP, VIEW_W, kstDay, lookOf, pricePct, seoriTitle, type FishId, type ResId } from '../data/balance';
import { BUILDING, BUILDINGS, NEEDS, ONLY_MONTH, PROP_TOTAL, isProp, isReward, recipeOf, recipesOf, upgradable, type BuildingType } from '../data/buildings';
import { GAMES, visibleMonuments, type GameStats } from '../data/monuments';
import { goalText, josa } from '../data/goals';
import { CAT_LAND_STAGE, CAT_PRICE, RATE_WORKERS, REQ, RESIDENT, RESIDENTS, affLevel, type ResidentId } from '../data/residents';
import {
  batchMax, buildSec, dirMax, houseCoinPct, charcoalFor, fishEnergy, isAngler, isMaster, lakeCount, tableKinds, inSeason, isRipe, limitOf, nextCost, recipeAt, ripeAt, ripenSec, upCost, busyCount, canHaveMore, canPay, capSec, countCap, countOf, effRate, feasting, goalStatus, landOpen, market, marketLimit, maxCount, nextUnlock, pavilionRange, payOf, ratePct, residentOf, residentPct, sellCoins, isFull, normalMax,
  newVillage, nextResident, praiseLeft, propLeft, sellLeft, siaOf, slotFree, slots, standing, storageCap, stored, storedMax, unitSec, upgradeGate, upgradeSec, workersAt, workplace, type Building, type Cost, type FishResult, type News, type SeoriLook, type VillageState,
} from '../game/rules';
import { makeShowcase } from '../data/showcase';
import { goalHint } from '../game/goal-hint';
import { ApiError, LOCAL_MODE, cleanFest, type FunAction, type RankRow, type Ranking, type VillageApi, type Visit } from '../net/api';
import { worldGameOpen, worldHome, zodiacFace, zodiacFull, zodiacSide } from '../net/world';
import { PRAISE_LIST_MAX, agoText, praiseNotice, type PraiseInbox } from '../game/praise';
import { VillageScene, type SceneData, type SceneHooks } from '../scenes/VillageScene';
import { flipOf, texKey } from '../scenes/art';
import { ART_SET, artFileUrl, artKeysFor, artUrls, prefetchArt, releaseArt } from '../scenes/art-files';
import { kstHour } from '../scenes/sky';
import { duration, esc, num, screen, sfx, sound, stage, toast } from './app';
import { DPR } from './dpr';
import { MATGO, css } from '../theme';
import { bump, calm, confetti, flyTo } from './fx';
import { artUrl, fishIcon, icon, menuIcon, specialsIcon, titleIcon } from './icons';
import { bonusOf, claimable, face, requestsPanel, residentsPanel, workersBox } from './people';
import { eventsPanel, eventsTodo, festMax, gainHtml, gainText, raidEndHtml, storyHtml, type EventTab, type EventsView } from './events';
import { FUN, GUEST, HEROES, QUARRELS, ROLE_NAME, STORIES, autoPosts, cleanGain, postOk, siegeCrewMax, siegeNext, siegeReady, siegeSetup, siegeSides, tripLost, type Gain, type Post, type SiegeResult } from '../game/fun';
import { fixStaleTouches } from '../../../../shared/phaser-touch.js';
import { guardGl } from '../../../../shared/gl-guard.js';

/** 길잡이 캐릭터: 첫 주민 찍찍이 (DESIGN.md: 어느 화면이든 캐릭터가 하나 이상) */
const GUIDE = 'rat';

/** 서버가 거절한 까닭 → 화면 문구 */
function reason(e: unknown, s: VillageState, ctx?: 'seori' | 'fish' | 'fun'): string {
  if (!(e instanceof ApiError)) return '서버에 연결하지 못했어요. 잠시 후 다시 해 주세요';
  // 같은 낱말이라도 서리 · 낚시에서는 다르게 (163 검토)
  if (ctx === 'seori' && e.message === 'self') return '내 마을은 서리할 수 없어요';
  if (ctx === 'fish' && e.message === 'storage full') return '물고기 칸이 가득해요. 장터에 팔거나 부탁 · 잔치에 써 주세요';
  if (ctx === 'fun' && e.message === 'not done') return '아직 받을 보상이 없어요';
  if (ctx === 'fun' && e.message === 'storage full') return '창고가 가득해서 받을 수 없어요';
  if (ctx === 'fun' && e.message === 'locked') return '마을 레벨이 더 올라야 해요';
  const map: Record<string, string> = {
    // 마을 일 (2026-12-15)
    'no guest': '손님이 이미 떠났어요',
    'no work now': '지금은 짓는 일이 없어요',
    'no story': '아직 들을 수 없는 이야기예요',
    'no quarrel': '다툼이 이미 풀렸어요',
    'no dog': '멍뭉이가 이사 와야 해요',
    'on guard': '멍뭉이가 이미 지키고 있어요',
    'on trip': '벌써 탐험을 떠났어요',
    'no place': '갈 수 없는 곳이에요',
    'bad crew': '함께할 주민을 다시 골라 주세요',
    'no trip': '탐험 간 주민이 없어요',
    'not back': '아직 돌아오지 않았어요',
    'bad stage': '아직 막을 수 없는 단계예요',
    'bad post': '주민을 세울 수 없는 자리가 있어요',
    'fest limit': `떡은 하루에 ${FUN.fest_day_cap}개까지 낼 수 있어요`,
    'fest min': `떡을 ${FUN.fest_min}개 이상 낸 마을만 받을 수 있어요`,
    'not enough': '자원이 모자라요',
    'no slot': `한 번에 ${slots(s)}개까지만 지을 수 있어요`,
    occupied: '다른 건물과 겹쳐요',
    'out of land': '땅 밖에는 놓을 수 없어요',
    locked: '아직 지을 수 없어요',
    limit: '지금 마을 레벨에서는 더 가질 수 없어요',
    'hall level': '마을 회관 레벨을 먼저 올려 주세요',
    'village level': '마을 레벨이 더 올라야 해요',
    busy: '지금은 바쁜 건물이에요',
    'max level': '이미 최고 레벨이에요',
    'no upgrade': '업그레이드할 수 없는 것이에요',
    'not done': '아직 목표를 다 하지 못했어요',
    'no market': '장터를 다 지어야 팔 수 있어요',
    'too few': '너무 적어서 엽전이 되지 않아요',
    'sell limit': '오늘 팔 수 있는 만큼을 넘어요',
    'bad count': '개수를 다시 정해 주세요',
    'cannot store': '마을 회관은 보관할 수 없어요',
    'not enough coin': '해피코인이 모자라요. 다른 게임을 한 판 할 때마다 1코인을 받아요',
    'max land': '땅을 끝까지 넓혔어요',
    'no feast': '잔치 마당을 다 지어야 잔치를 열 수 있어요',
    'feast active': '지금 잔치가 한창이에요',
    'already spent': '이미 산 것이에요',
    'no resident': '아직 이사 오지 않은 주민이에요',
    'no work': '이 주민은 배치하지 않아도 힘을 내요',
    'wrong building': '이 주민의 일터가 아니에요',
    'no request': '부탁이 이미 끝났어요',
    'no task': '없는 할 일이에요',
    claimed: '이미 받았어요',
    'bad name': '한글 · 영문 · 숫자로 12자까지 지을 수 있어요',
    self: '내 마을은 칭찬할 수 없어요',
    'no village': '없는 마을이에요',
    'already praised': '오늘은 이 마을을 이미 칭찬했어요',
    'praise limit': '칭찬은 하루에 다섯 번까지 할 수 있어요',
    'need login': '로그인이 필요해요',
    'game closed': '지금은 닫혀 있는 게임이에요',
    'not admin': '관리자만 할 수 있어요',
    'bad state': '전시 마을의 모양이 올바르지 않아요',
    'out of season': '지금은 살 수 없는 때예요 (12월에만)',
    'bad recipe': '이 건물에서 만들 수 없는 것이에요',
    // 163 서리
    'already raided': '오늘은 이 마을에서 이미 서리했어요',
    'seori limit': `서리는 하루에 ${CONST.seori_per_day}번까지 할 수 있어요`,
    'need coin': `엽전이 모자라요. 들키면 물어줄 만큼(${CONST.seori_need_coin}닢, 덫이 있는 마을은 ${CONST.seori_fine + FUN.snare_fine}닢)은 있어야 서리할 수 있어요`,
    'too small': `마을 레벨 ${CONST.seori_victim_level} 미만인 마을은 서리할 수 없어요`,
    'raided enough': '이 마을은 오늘 서리를 많이 당했어요. 내일 와요',
    'nothing to take': '가져갈 것이 없어요',
    'storage full': '내 창고가 가득해서 가져올 수 없어요',
    'no building': '없는 건물이에요',
    // 163 낚시
    'no energy': `낚시 기력이 없어요. ${CONST.fish_regen_sec / 60}분마다 1씩 차요`,
    'no cast': '던져 둔 찌가 없어요',
    'not ready': '다 지은 뒤에 할 수 있어요',
    // 163 특산품
    'need lake': '호수가 있어야 지을 수 있어요',
    'prop limit': `소품은 모두 합쳐 ${PROP_TOTAL}개까지 가질 수 있어요 (보관함에 든 것도 세요)`,
  };
  return map[e.message] ?? '지금은 할 수 없어요';
}

const COST_KEYS = ['rice', 'wood', 'stone', 'coin'] as const;
/** 도감 · 낚시 결과의 물고기 그림 (그림 파일이 생기기 전까지 이모지) */
const FISH_MARK: Record<FishId, string> = { crucian: '🐟', carp: '🎏', catfish: '🐡', goldfish: '🐠', smelt: '❄️', scale: '🐉' };
/** 물고기 그림 (못 불러오면 FISH_MARK 그림 글자) */
const fishArt = (id: FishId) => fishIcon(id, FISH_MARK[id]);
/** 서리 칭호 배지: 칭호 단계(1~3)에 맞는 그림 */
const seoriBadge = (wins: number) => titleIcon(`seori${Math.max(1, Math.min(3, SEORI_TITLES.filter((t) => wins >= t.wins).length))}` as 'seori1', '🧺');
const fishName = (id: FishId) => FISH.find((f) => f.id === id)?.name ?? '';
/** 가진 특산품의 합 (알약 하나) */
const specTotal = (r: Record<ResId, number>) => SPECIALTIES.reduce((n, k) => n + r[k], 0);
/** 값 표시 (모자란 것은 빨갛게) */
const costHtml = (c: Partial<Cost>, have?: Record<ResId, number>) =>
  COST_KEYS.filter((k) => (c[k] ?? 0) > 0)
    .map((k) => `<span class="cost ${have && have[k] < c[k]! ? 'lack' : ''}">${icon(k)}${num(c[k]!)}</span>`)
    .join('');
/** 해피코인 값 */
const siaHtml = (n: number, have: number) => (n > 0 ? `<span class="cost sia ${have < n ? 'lack' : ''}">${icon('sia')}${num(n)}</span>` : '');

declare global {
  interface Window {
    __village?: { state: VillageState; api: VillageApi; scene: VillageScene | null; game: Phaser.Game | null };
  }
}

type Tab = 'main' | 'deco' | 'special' | 'stored';
type Sheet = { kind: 'build'; tab: Tab } | { kind: 'building'; id: string } | { kind: 'residents' } | { kind: 'requests' } | { kind: 'ranking'; praise?: boolean; news?: boolean } | { kind: 'monuments' } | { kind: 'events'; tab: EventTab } | null;

export function showVillage(api: VillageApi, user: { id: string; name: string }, first: VillageState) {
  let state = first;
  let scene: VillageScene | null = null;
  let game: Phaser.Game | null = null;

  const root = screen(
    `<div class="field" id="field"></div>
    <header class="hud">
      <div class="hud-top">
        <a class="back" href="${worldHome()}" aria-label="HAPPY WORLD로">←</a>
        <div class="lv-box">
          <em class="lv" id="lv">1</em>
          <div class="lv-tx"><b id="vname" role="button" title="마을 이름 바꾸기" data-nobrand></b><div class="exp"><i id="expfill"></i><span id="exptx"></span></div></div>
        </div>
        <div class="pill sia" title="해피코인">${icon('sia')}<b id="sia">-</b></div>
      </div>
      <div class="res-row" id="res"></div>
      <button class="goal" id="goal"></button>
      <div class="praise-note hidden" id="praisenote">
        <button class="pn-main" id="praisego"><em>👏</em><b id="praisetx" data-nobrand></b><i class="tag" id="praisetag"></i></button>
        <button class="icon-btn" id="praisex" aria-label="칭찬 알림 닫기">✕</button>
      </div>
    </header>
    <div class="visit-top hidden" id="visittop" data-nobrand></div>
    <div class="visit-bar hidden" id="visitbar">
      <button class="btn" id="visitback">← 내 마을로</button><button class="btn primary" id="visitpraise">👏 칭찬하기</button>
    </div>
    <div class="place-bar hidden" id="placebar">
      <p id="placetx"></p>
      <div class="actions"><button class="btn" id="placeno">취소</button><button class="btn primary" id="placeok">여기에 놓기 ✔</button></div>
    </div>
    <div class="visit-top hidden" id="raidtop"></div>
    <div class="place-bar hidden" id="raidbar"></div>
    <button class="icon-btn sound" id="sound" aria-label="소리 설정"></button>
    <nav class="menu" id="menu">
      <button data-m="build"><em>${menuIcon('build', '🔨')}</em>짓기</button>
      <button data-m="residents"><em>${menuIcon('residents', '🐭')}</em>주민</button>
      <button data-m="requests"><em>${menuIcon('requests', '📜')}</em>부탁<i class="dot hidden" id="reqdot"></i></button>
      <button data-m="events"><em>${menuIcon('events', '🏮')}</em>마을 일<i class="dot hidden" id="evdot"></i></button>
      <button data-m="monuments"><em>${menuIcon('monuments', '🏯')}</em>기념물</button>
      <button data-m="ranking"><em>${menuIcon('ranking', '🏆')}</em>랭킹<i class="dot hidden" id="praisedot"></i></button>
    </nav>
    <div class="sheet-wrap hidden" id="sheetwrap"><div class="sheet" id="sheet"></div></div>`,
    'village',
  );
  const $ = <T extends HTMLElement = HTMLElement>(sel: string) => root.querySelector(sel) as T;
  const fieldEl = $('#field');

  // ───────────────────────── HUD ─────────────────────────

  /**
   * 자원 숫자 굴리기 (보여 주기만): 자원 줄은 통째로 다시 그리므로, 방금까지 보이던 값을 기억해 두었다가
   * 새로 그린 알약의 글자만 새 값까지 짧게 올린다 (내린다). 움직임 줄이기 설정이면 바로 바꾼다.
   */
  const rolls = new Map<string, { shown: number; from: number; to: number; t0: number }>();
  let rollRaf = 0;
  const ROLL_MS = 450;
  function rollPills() {
    const now = performance.now();
    const seen = new Set<string>();
    for (const pill of $('#res').querySelectorAll<HTMLElement>('.pill[data-res]')) {
      const k = pill.dataset.res!;
      const b = pill.querySelector('b');
      if (!b) continue;
      seen.add(k);
      const r = state.profile.resources;
      const to = k === 'spec' ? specTotal(r) : Math.floor(r[k as keyof typeof r] ?? 0);
      const o = rolls.get(k);
      if (!o || calm()) rolls.set(k, { shown: to, from: to, to, t0: now });
      else {
        if (o.to !== to) { o.from = o.shown; o.to = to; o.t0 = now; }
        if (o.shown !== o.to) b.textContent = num(o.shown);
      }
    }
    for (const k of rolls.keys()) if (!seen.has(k)) rolls.delete(k);
    if (!rollRaf && [...rolls.values()].some((o) => o.shown !== o.to)) rollRaf = requestAnimationFrame(rollStep);
  }
  function rollStep(now: number) {
    rollRaf = 0;
    let more = false;
    for (const [k, o] of rolls) {
      if (o.shown === o.to) continue;
      const u = Math.min(1, Math.max(0, (now - o.t0) / ROLL_MS));
      o.shown = u >= 1 ? o.to : Math.round(o.from + (o.to - o.from) * (1 - (1 - u) ** 3));
      const b = root.querySelector(`#res .pill[data-res="${k}"] b`);
      if (b) b.textContent = num(o.shown);
      if (o.shown !== o.to) more = true;
    }
    if (more) rollRaf = requestAnimationFrame(rollStep);
  }

  function paintHud() {
    const p = state.profile;
    $('#lv').textContent = String(p.level);
    $('#vname').textContent = p.name || `${user.name}네 마을`;
    const need = p.level >= CONST.max_level ? 0 : LEVEL_EXP[p.level - 1];
    $('#expfill').style.width = need ? `${Math.min(100, (p.exp / need) * 100)}%` : '100%';
    $('#exptx').textContent = need ? `${num(p.exp)} / ${num(need)}` : '최고 레벨';
    const cap = storageCap(state);
    // 특산품은 생긴 뒤에만 · 물고기는 호수가 생기거나 가진 뒤에만 보인다
    $('#res').innerHTML =
      RES_IDS.filter((k) => !isSpecialty(k) && (k !== 'fish' || p.resources.fish > 0 || lakeCount(state) > 0))
        .map((k) => `<div class="pill ${CAPPED.includes(k) && p.resources[k] >= cap ? 'full' : ''}" data-res="${k}" title="${RES_NAME[k]}">${icon(k)}<b>${num(p.resources[k])}</b></div>`)
        // 특산품 일곱 가지는 한 알약에 합쳐서 (163)
        .concat(specTotal(p.resources) > 0 ? [`<div class="pill" data-res="spec" title="특산품 (${SPECIALTIES.filter((k) => p.resources[k] > 0).map((k) => `${RES_NAME[k]} ${num(p.resources[k])}`).join(' · ')})">${specialsIcon()}<b>${num(specTotal(p.resources))}</b></div>`] : [])
        // 창고 · 번영도는 한 묶음 (좁은 화면에서 번영도만 혼자 다음 줄로 내려가지 않게)
        .join('') + `<div class="caps"><div class="cap">창고 ${num(cap)}</div><div class="cap pros" title="번영도">🏵 ${num(p.prosperity)}</div></div>` + (feasting(state, api.now()) ? `<div class="cap feast" id="feasttx"></div>` : '');
    rollPills();
    $('#sia').textContent = num(state.sia);
    const todo = claimable(state);
    $('#reqdot').textContent = String(todo);
    $('#reqdot').classList.toggle('hidden', todo === 0);
    tickHud();
    const g = goalStatus(state);
    const el = $('#goal');
    el.classList.toggle('done', !!g?.done);
    el.innerHTML = g
      ? `<img src="${zodiacFace(GUIDE)}" alt="" /><span class="g-tx"><small>마을 목표</small><b>${esc(goalText(g.def))}</b></span>
         <span class="g-side">${g.done ? '<i class="tag">보상 받기</i>' : g.def.kind === 'upgrade' ? '' : `<i class="g-n">${askWait(g.def.kind) ?? `${num(g.have)}/${num(g.def.n)}`}</i>`}<span class="g-rw">${costHtml(g.def)}${g.def.exp ? `<span class="cost">${icon('exp')}${g.def.exp}</span>` : ''}</span></span>`
      : `<img src="${zodiacFace(GUIDE)}" alt="" /><span class="g-tx"><small>마을 목표</small><b>목표를 모두 해냈어요! 마을을 마음껏 꾸며 보세요</b></span>`;
  }

  /**
   * 목표가 '부탁 들어주기'인데 부탁 칸이 모두 쉬는 중이면 다음 부탁까지 남은 분 (첫 3분 검토 12-10):
   * 처음 들어와 빨간 배지를 보고 부탁 셋을 먼저 들어주면, 그 목표에 왔을 때 20분 동안 새 부탁이 없다 — 멈춘 것이 아니라 기다리는 것임을 보여 준다
   */
  function askWait(kind: string): string | null {
    if (kind !== 'request' || state.residents.length === 0 || state.requests.length === 0 || state.requests.some((q) => q.state === 'open' && q.res !== '')) return null;
    const left = Math.min(...state.requests.map((q) => q.readyAt)) - api.now();
    return left > 0 ? `⏳ ${Math.ceil(left / 60000)}분 뒤` : null;
  }

  /** #evdot 에 써 둔 값 */
  let evShown = -1;
  /** 잔치의 남은 시간 */
  function tickHud() {
    const n = Object.values(eventsTodo(state, api.now())).reduce((a, b) => a + b, 0);
    // 값이 바뀔 때만 쓴다 (0.5초마다 같은 글자를 다시 쓰지 않는다)
    if (n !== evShown) {
      evShown = n;
      $('#evdot').textContent = String(n);
      $('#evdot').classList.toggle('hidden', n === 0);
    }
    const el = root.querySelector('#feasttx');
    if (!el) return;
    const left = state.profile.feastUntil - api.now();
    if (left <= 0) return paintHud();
    el.textContent = `🎉 잔치 +${state.profile.feastPct}% · ${duration(left / 1000)}`;
  }

  // ───────────────────────── 마을 이름 ─────────────────────────

  $('#vname').addEventListener('click', () => {
    // 구경 중에는 HUD 가 숨어 있다
    if (visiting) return;
    sfx('click');
    stage.querySelector('.dim')?.remove();
    const dim = document.createElement('div');
    dim.className = 'dim';
    dim.innerHTML = `<div class="dialog" role="dialog" aria-modal="true" aria-label="마을 이름">
      <h3>마을 이름</h3>
      <input class="name-in" maxlength="${CONST.name_max}" placeholder="${esc(user.name)}네 마을" />
      <p class="soft">한글 · 영문 · 숫자 · 띄어쓰기로 ${CONST.name_max}자까지. 랭킹과 구경하는 사람에게 보여요</p>
      <div class="actions"><button class="btn" data-close>취소</button><button class="btn primary" data-ok>바꾸기</button></div>
    </div>`;
    const input = dim.querySelector('input')!;
    input.value = state.profile.name;
    dim.addEventListener('click', (e) => {
      const el = e.target as HTMLElement;
      if (el === dim || el.closest('[data-close]')) return dim.remove();
      if (!el.closest('[data-ok]')) return;
      const name = input.value.trim().replace(/\s+/g, ' ');
      if (!NAME_RE.test(name) || name.length > CONST.name_max) return toast('한글 · 영문 · 숫자로 12자까지 지을 수 있어요');
      void act(() => api.rename(name), (s) => {
        sfx('win');
        dim.remove();
        apply(s);
      });
    });
    stage.append(dim);
    input.focus();
  });

  // ⚙️ 소리 설정: 배경음·효과음을 따로 켜고 끈다 (공용 창)
  $('#sound').textContent = '⚙️';
  $('#sound').title = '소리 설정';
  $('#sound').addEventListener('click', () => sound.openSettings());

  // ───────────────────────── 서버와 주고받기 (한 번에 하나씩, 온 순서대로 화면에 반영) ─────────────────────────

  let queue: Promise<unknown> = Promise.resolve();
  /**
   * 서버 일을 줄 세운다. 실패하면 까닭을 알리고 false.
   * 서버가 거절한 것(ApiError)이 아닌 실패(통신 오류 · 20초 시간 초과)는 서버에서는 됐을 수도 있으므로, 곧바로 다시 읽기를 줄에 넣어 서버 상태로 맞춘다.
   * 규칙 거절('not enough' · 'no request' …)도 대개 화면이 옛 상태라는 뜻이라 (다른 기기에서 한 일) 다시 읽는다 — 구경 중에는 내 마을을 읽지 않는다
   */
  function act<T>(job: () => Promise<T>, done?: (out: T) => void, quiet = false, resync = true, ctx?: 'seori' | 'fish' | 'fun'): Promise<boolean> {
    const run = queue.then(async () => {
      try {
        const out = await job();
        done?.(out);
        return true;
      } catch (e) {
        if (!quiet) {
          toast(reason(e, state, ctx), 2600);
          sfx('fold');
        }
        if (resync && (!(e instanceof ApiError) || !visiting)) void reload();
        return false;
      }
    });
    queue = run;
    return run;
  }

  /** 서버의 새 상태를 마지막으로 받은 때 · 받은 칭찬을 마지막으로 읽은 때 (화면으로 돌아올 때 30초 안이면 다시 묻지 않는다) */
  let lastReply = Date.now();
  let lastInbox = 0;
  const FRESH_MS = 30_000;
  /** 새 상태를 화면에 반영한다. 레벨업 · 완공을 알린다 */
  function apply(next: VillageState) {
    const prev = state;
    state = next;
    lastReply = Date.now();
    if (next.profile.news[0]?.t !== prev.profile.news[0]?.t) setTimeout(tellNews, 0);
    if (window.__village) window.__village.state = state;
    for (const b of next.buildings) {
      const old = prev.buildings.find((v) => v.id === b.id);
      if (old && (old.state === 'building' || old.state === 'upgrading') && b.state === 'done') {
        toast(old.state === 'building' ? `${BUILDING[b.type].name} 완성!` : `${BUILDING[b.type].name} 레벨 ${b.level}!`);
        sfx('villDone');
      }
    }
    // 새 주민 · 친밀도 단계
    for (const r of next.residents) {
      const d = RESIDENT[r.id];
      const old = prev.residents.find((v) => v.id === r.id);
      if (!old) {
        toast(`${d.nick}${josa(d.nick, '이', '가')} 이사 왔어요! 🎉`, 3000);
        sfx('villWelcome');
        if (!visiting) confetti(30);
        if (!visiting) scene?.cheer(r.id);
      } else if (affLevel(r.affinity) > affLevel(old.affinity)) {
        const lv = affLevel(r.affinity);
        toast(lv >= 5 && r.gifted && !old.gifted ? `${d.nick}${josa(d.nick, '과', '와')} 단짝이 됐어요! 선물이 보관함에 들어왔어요 🎁` : `${d.nick}${josa(d.nick, '과', '와')} 더 친해졌어요 (♥${lv})`, 3200);
        sfx('win');
        if (!visiting) scene?.cheer(r.id);
      }
    }
    // 마을 일: 새 손님 · 다툼
    const g = next.profile.fun.guest;
    const q = next.profile.fun.quarrel;
    const with2 = (id: ResidentId, a: string, b: string) => RESIDENT[id].nick + josa(RESIDENT[id].nick, a, b);
    if (g && g.id !== prev.profile.fun.guest?.id && !visiting) toast(`${GUEST[g.id].name}${josa(GUEST[g.id].name, '이', '가')} 마을에 찾아왔어요! [마을 일] → 손님`, 3200);
    else if (q && !prev.profile.fun.quarrel && !visiting) toast(`💢 ${with2(q.a, '과', '와')} ${with2(q.b, '이', '가')} ${QUARRELS[q.k].why} 다퉈요`, 3200);
    const fresh = next.monuments.filter((m) => !prev.monuments.includes(m));
    if (fresh.length) {
      toast(`새 기념물: ${fresh.map((m) => BUILDING[m].name).join(' · ')} — 보관함에 들어왔어요 🏯`, 3500);
      sfx('win');
    }
    paintHud();
    if (!visiting) scene?.refresh();
    paintSheet();
    if (next.profile.level > prev.profile.level) levelUp(prev.profile.level, next.profile.level);
  }

  // ───────────────────────── 기념물 (PRD 9장) ─────────────────────────

  let gameStats: GameStats | null = null;
  let statsFailed = false;
  /** 게임별 오픈 여부 (아직 못 읽었거나 못 불러왔으면 null → 기념물을 모두 보여 준다) */
  let gameOpen: Record<string, boolean> | null = null;
  /** 한 번만 읽는다 (못 읽었으면 [기념물]을 열 때 다시 해 본다. 테스트 모드는 서버가 없다 → 모두 보인다) */
  function loadGameOpen() {
    if (gameOpen || LOCAL_MODE) return;
    void worldGameOpen().then((o) => {
      if (!o) return;
      gameOpen = o;
      if (sheet?.kind === 'monuments') paintSheet();
    });
  }
  // 창을 열기 전에 미리 읽어 둔다 (닫힌 게임의 기념물이 잠깐 보였다 사라지지 않게)
  loadGameOpen();
  function monumentsPanel(): string {
    // 닫힌 게임의 기념물은 감춘다 (관리자 · 이미 받은 것은 그대로). 합계도 보이는 것만 센다
    const list = visibleMonuments(gameOpen, state.admin, state.monuments);
    const head = `<div class="sheet-head"><h3>${menuIcon('monuments', '🏯')} 기념물</h3><button class="icon-btn" data-close aria-label="닫기">✕</button></div>
      <p class="soft note">HAPPY WORLD 의 다른 게임에서 성과를 내면 열려요. 열린 기념물은 보관함으로 들어오고, 번영도가 크게 올라요 · <b>${list.filter((m) => state.monuments.includes(m.id)).length}</b> / ${list.length}</p>`;
    const groups = GAMES.map((g) => {
      const mine = list.filter((m) => m.game === g.id);
      if (!mine.length) return '';
      const rows = mine
        .map((m) => {
          const d = BUILDING[m.id];
          const open = state.monuments.includes(m.id);
          const b = state.buildings.find((v) => v.type === m.id);
          const have = Math.min(m.need, gameStats?.[m.stat] ?? 0);
          const side = !open ? `<span class="lock">🔒 ${gameStats && m.need > 1 ? `${num(have)} / ${num(m.need)}` : '잠김'}</span>`
            : b?.state === 'stored' ? `<button class="btn small primary" data-take="${b.id}">놓기</button>`
            : '<span class="lock on">마을에 세웠어요</span>';
          return `<div class="b-row mon ${open ? '' : 'shut'}">${art(m.id, 1)}
            <div class="b-tx"><b>${d.name} <small>🏵 +${d.points}</small></b><span class="soft">${m.cond}</span></div>${side}</div>`;
        })
        .join('');
      return `<h4 class="mon-game">${g.icon} ${g.name}</h4>${rows}`;
    }).join('');
    return `${head}${statsFailed ? '<p class="soft empty">기록을 불러오지 못했어요</p>' : ''}<div class="b-list">${groups}</div>`;
  }
  function openMonuments() {
    statsFailed = false;
    openSheet({ kind: 'monuments' });
    loadGameOpen();
    // 다른 서버 일과 같은 줄에서 (늦게 온 답이 그 뒤의 새 상태를 덮지 않게)
    void act(
      () => api.monuments(),
      (r) => {
        gameStats = r.stats;
        apply(r.state);
      },
      true,
    ).then((ok) => {
      if (ok) return;
      statsFailed = true;
      paintSheet();
    });
  }

  // ───────────────────────── 랭킹 · 다른 마을 구경 · 칭찬 ─────────────────────────

  let ranking: Ranking | null = null;
  let rankingFailed = false;
  /** 구경 중인 마을과, 장면이 그릴 수 있게 옮긴 모양 */
  let visiting: Visit | null = null;
  let viewState: VillageState | null = null;
  const villageName = (name: string, nick: string) => name || `${nick}네 마을`;

  function rankingPanel(praise: boolean, news = false): string {
    const head = `<div class="sheet-head"><h3>${news ? `${menuIcon('news', '📰')} 마을 소식` : praise ? '👏 받은 칭찬' : `${menuIcon('ranking', '🏆')} 번영도 랭킹`}</h3><button class="icon-btn" data-close aria-label="닫기">✕</button></div>
      <div class="seg wide"><button data-rtab="rank" class="${praise || news ? '' : 'sel'}">🏆 순위</button><button data-rtab="praise" class="${praise && !news ? 'sel' : ''}">👏 받은 칭찬</button><button data-rtab="news" class="${news ? 'sel' : ''}">${menuIcon('news', '📰')} 소식${freshNews() ? ` <i class="tag">${freshNews()}</i>` : ''}</button></div>`;
    if (news) return head + newsBody();
    if (praise) return head + praiseBody();
    if (rankingFailed) return `${head}<p class="soft empty">랭킹을 불러오지 못했어요</p>`;
    if (!ranking) return `${head}<p class="soft empty">불러오는 중…</p>`;
    const row = (r: Ranking['rows'][number]) => `<div class="r-row ${r.userId === user.id ? 'me' : ''}"><em class="r-pl ${r.place <= 3 ? `top${r.place}` : ''}">${r.place}</em>
        <div class="p-tx" data-nobrand><b>${esc(r.nickname)}</b><span class="soft">${esc(villageName(r.name, r.nickname))} · 레벨 ${r.level}</span></div>
        <span class="r-pt">🏵 ${num(r.prosperity)}</span>${r.userId === user.id ? '<span class="lock on">내 마을</span>' : `<button class="btn small" data-visit="${esc(r.userId)}">구경</button>`}</div>`;
    const adminRow = (r: RankRow) => `<div class="r-row ${r.userId === user.id ? 'me' : ''}"><em class="r-pl">👑</em>
        <div class="p-tx" data-nobrand><b>${esc(r.nickname)}</b><span class="soft">${esc(villageName(r.name, r.nickname))} · 레벨 ${r.level}</span></div>
        ${r.userId === user.id ? '<span class="lock on">내 마을</span>' : `<button class="btn small" data-visit="${esc(r.userId)}">구경</button>`}</div>`;
    const mine = ranking.mine;
    return `${head}<p class="soft note">${mine ? `내 순위 <b>${mine.place}위</b> / ${num(ranking.total)}곳 · 번영도 ${num(mine.prosperity)}` : state.admin ? '관리자는 랭킹에 나오지 않아요' : '아직 순위가 없어요'} · 건물 레벨 · 장식물 · 기념물 · 주민 친밀도 · 받은 칭찬을 더한 값이에요</p>
      ${ranking.admins.length ? `<h4>👑 관리자 마을 <small class="soft">랭킹에는 나오지 않아요</small></h4><div class="b-list">${ranking.admins.map(adminRow).join('')}</div><h4>🏆 순위</h4>` : ''}
      <div class="b-list">${mine && !ranking.rows.some((r) => r.userId === mine.userId) ? row(mine) : ''}${ranking.rows.map(row).join('') || '<p class="soft empty">아직 마을이 없어요</p>'}</div>`;
  }
  function openRanking() {
    ranking = null;
    rankingFailed = false;
    openSheet({ kind: 'ranking' });
    void api.ranking().then(
      (r) => {
        ranking = r;
        paintSheet();
      },
      () => {
        rankingFailed = true;
        paintSheet();
      },
    );
  }

  // ───────────────────────── 마을 소식 (163 서리): 누가 서리해 갔나 · [되갚아 주기] ─────────────────────────

  // 기기 하나를 여러 계정이 쓰면 섞이지 않게 사용자마다
  const NEWS_KEY = `siavillage:newsSeen:${user.id}`;
  const newsSeen = () => Number(localStorage.getItem(NEWS_KEY)) || 0;
  /** 마지막으로 소식을 본 뒤에 생긴 소식 수 */
  const freshNews = () => state.profile.news.filter((x) => x.t > newsSeen()).length;
  function newsText(x: News): string {
    const who = `<b data-nobrand>${esc(x.nick || '누군가')}</b>님이`;
    if (x.kind === 'caught') return `${who} 서리하다 들켜 엽전 ${num(x.n)}닢을 물어줬어요`;
    const name = x.res ? RES_NAME[x.res] : '무언가';
    return `${who} ${name}${josa(name, '을', '를')} ${num(x.n)}개 서리해 갔어요`;
  }
  function newsBody(): string {
    const now = api.now();
    const seen = newsSeen();
    const p = state.profile;
    const title = seoriTitle(p.seoriWins);
    const rows = p.news
      .map((x) => `<div class="r-row pr-row ${x.t > seen ? 'me' : ''}"><em class="r-pl">${x.kind === 'took' ? '🧺' : '🪙'}</em>
        <div class="p-tx"><span>${newsText(x)}${x.t > seen ? ' <i class="tag">새 소식</i>' : ''}</span><span class="soft">${agoText(x.t, now)}</span></div>
        ${x.who && x.who !== user.id ? `<button class="btn small" data-visit="${esc(x.who)}">${p.fun.grudges.some((g) => g.who === x.who && g.until > now) ? '되갚아 주기' : '구경'}</button>` : ''}</div>`)
      .join('');
    return `<p class="soft note">서리 성공 <b>${num(p.seoriWins)}번</b>${title ? ` · 칭호 ${seoriBadge(p.seoriWins)}<b>${title}</b>` : ''} · 다른 마을을 구경할 때 건물 위의 [서리]를 눌러요 (하루 ${CONST.seori_per_day}번). 자주 거두면 서리당할 것이 줄어요</p>
      <div class="b-list">${rows || '<p class="soft empty">아직 소식이 없어요</p>'}</div>`;
  }
  function openNews() {
    openSheet({ kind: 'ranking', news: true });
    // 본 것으로 적는다 ("새 소식" 표시는 판을 다시 열 때까지 남는다)
    const top = state.profile.news[0]?.t ?? 0;
    if (top > newsSeen()) localStorage.setItem(NEWS_KEY, String(top));
  }
  /** 들어왔을 때 새 소식이 있으면 한 번 알린다 */
  let newsToldAt = 0;
  function tellNews() {
    const x = state.profile.news[0];
    if (!x || x.t <= newsSeen() || x.t <= newsToldAt) return;
    newsToldAt = x.t;
    const n = freshNews();
    const tmp = document.createElement('div');
    tmp.innerHTML = newsText(x);
    toast(`📰 ${tmp.textContent}${n > 1 ? ` 외 ${n - 1}개 — [랭킹] → 소식` : ' — [랭킹] → 소식'}`, 4200);
  }

  // ───────────────────────── 받은 칭찬: 접속했을 때의 알림 · 목록 · 답방 ─────────────────────────

  let inbox: PraiseInbox | null = null;
  let inboxFailed = false;
  /** 알림을 눌렀거나 닫았다 (새로 읽을 때까지 다시 띄우지 않는다) */
  let noteOff = false;
  /** 읽기와 "다 봤음"은 보낸 순서대로 (다 봤다고 한 것이 늦게 온 옛 목록으로 되살아나지 않게) */
  let praiseJob: Promise<unknown> = Promise.resolve();
  const praiseOpen = () => sheet?.kind === 'ranking' && sheet.praise === true;
  function paintPraise() {
    const n = noteOff ? null : praiseNotice(inbox);
    $('#praisenote').classList.toggle('hidden', !n);
    $('#praisedot').classList.toggle('hidden', !n);
    if (!n) return;
    $('#praisedot').textContent = String(Math.min(99, n.count));
    $('#praisetx').textContent = n.text;
    $('#praisetag').textContent = n.visit ? '구경 가기' : '모두 보기';
  }
  function loadInbox(): Promise<unknown> {
    praiseJob = praiseJob
      .then(() => api.praiseInbox())
      .then(
        (r) => {
          inbox = r;
          lastInbox = Date.now();
          inboxFailed = false;
          noteOff = false;
        },
        () => {
          inboxFailed = true;
        },
      )
      .then(() => {
        paintPraise();
        if (praiseOpen()) paintSheet();
      });
    return praiseJob;
  }
  /** 다 봤음: 알림을 내리고 서버에 적는다 (목록의 "새 칭찬" 표시는 다음에 읽을 때까지 남는다) */
  function markSeen(box: PraiseInbox | null = inbox) {
    // 그사이 목록을 새로 읽었으면(더 새 칭찬이 있을 수 있다) 알림은 그대로 두고, 그때 본 것까지만 서버에 적는다
    const cur = box === inbox;
    const had = (!cur || !noteOff) && !!box && box.fresh > 0;
    if (cur) {
      noteOff = true;
      paintPraise();
    }
    // 본 시각 = 실제로 받은 목록의 가장 최근 칭찬 시각 (서버가 +1ms 해서 그 칭찬까지 본 것으로 친다).
    // 서버의 '지금'(box.now)을 보내면, 읽는 순간 아직 커밋되지 않은 칭찬(created_at 이 그보다 앞)이 본 것으로 묻힌다
    const at = box?.rows.length ? Math.max(...box.rows.map((r) => r.at)) : null;
    if (had && at !== null) praiseJob = praiseJob.then(() => api.praiseSeen(at)).catch(() => undefined);
  }
  function openPraises() {
    openSheet({ kind: 'ranking', praise: true });
    void loadInbox().then(() => markSeen());
  }
  function praiseBody(): string {
    if (!inbox) return `<p class="soft empty">${inboxFailed ? '받은 칭찬을 불러오지 못했어요' : '불러오는 중…'}</p>`;
    const now = api.now();
    const rows = inbox.rows
      .map((r) => `<div class="r-row pr-row ${r.fresh ? 'me' : ''}"><em class="r-pl">👏</em>
        <div class="p-tx" data-nobrand><b>${esc(r.nickname)}${r.fresh ? ' <i class="tag">새 칭찬</i>' : ''}</b><span class="soft">${esc(villageName(r.name, r.nickname))} · ${agoText(r.at, now)}</span></div>
        <button class="btn small" data-visit="${esc(r.userId)}">구경</button></div>`)
      .join('');
    return `<p class="soft note">지금까지 받은 칭찬 <b>${num(state.profile.praiseCount)}번</b> · 한 번에 번영도 +${CONST.praise_points} · 최근 ${PRAISE_LIST_MAX}개까지 보여요. 구경 가서 답방해 보세요</p>
      <div class="b-list">${rows || '<p class="soft empty">아직 받은 칭찬이 없어요.<br />다른 마을을 구경하고 먼저 칭찬해 보세요</p>'}</div>`;
  }
  $('#praisego').addEventListener('click', () => {
    const n = noteOff ? null : praiseNotice(inbox);
    if (!n || visiting || scene?.placing) return;
    sfx('click');
    if (!n.visit) return openPraises();
    // 구경이 성공한 뒤에 본 것으로 적는다 (통신 오류로 못 갔는데 알림만 사라지지 않게)
    const box = inbox;
    startVisit(n.visit, () => markSeen(box));
  });
  $('#praisex').addEventListener('click', () => {
    sfx('click');
    markSeen();
  });

  /**
   * 구경하는 마을을 장면이 그릴 수 있는 모양으로 (수확 방울 · 진행 막대는 뜨지 않는다 — 구경 중에는 서리 방울만).
   * 익는 건물(수박밭)은 서버가 준 쌓기 시작한 시각(accAt)을 그대로: 익었으면 익은 그림으로 보인다 (163 검토)
   */
  function toViewState(v: Visit): VillageState {
    const s = newVillage(api.now());
    s.profile.level = v.level;
    s.profile.landStage = v.landStage;
    s.profile.name = v.name;
    s.profile.prosperity = v.prosperity;
    s.buildings = v.buildings.map((b) => ({ id: b.id, type: b.type, level: b.level, x: b.x, y: b.y, state: b.state, finishAt: null, startAt: null, collectedAt: ripenSec(b.type) > 0 && b.accAt > 0 ? b.accAt : Number.MAX_SAFE_INTEGER, jobN: 0, banked: 0, accFrom: 0, ...(b.dir ? { dir: b.dir } : {}) }));
    s.residents = v.residents.map((r) => ({ id: r.id, affinity: r.affinity, building: r.building, gifted: false }));
    return s;
  }
  /** 구경 중인 마을의 서리 보기 (163) */
  let look: SeoriLook | null = null;
  const SEORI_SHORT: Record<string, string> = {
    'already raided': '오늘 서리함', 'seori limit': '오늘 서리 끝', 'need coin': '엽전 부족', 'too small': '서리 못 함', 'raided enough': '서리 못 함',
  };
  function loadLook(id: string) {
    void api.seoriLook(id).then(
      (l) => {
        if (visiting?.userId !== id) return;
        look = l;
        scene?.setSeori(l.block ? [] : l.items);
        paintVisit();
      },
      () => undefined,
    );
  }
  /** [서리] 방울을 눌렀다 */
  /** 서리를 보내 답을 기다리는 중 (한 마을은 하루 한 번: 그동안 다른 방울은 받지 않는다) */
  let seoriBusy = false;
  function doSeori(id: string) {
    const v = visiting;
    if (!v || !look || seoriBusy) return void scene?.harvested([id], {});
    if (look.block) {
      toast(reason(new ApiError(look.block), state, 'seori'), 2600);
      return void scene?.harvested([id], {});
    }
    // 누르자마자: 다른 [서리] 방울은 걷고 (같은 마을은 하루 한 번 — 여러 개 누르면 하나씩 차례로 가서 둘째부터 거절되던 것), 소리 · 글로 바로 알린다
    seoriBusy = true;
    scene?.setSeori(look.items.filter((x) => x.id === id));
    sfx('click');
    toast('🤫 살금살금 서리하는 중…', 1500);
    void act(() => api.seori(v.userId, id), (r) => {
      apply(r.state);
      const x = r.seori;
      if (x.ok) {
        sfx('villHarvest');
        toast(`🧺 서리 성공! ${RES_NAME[x.res]} ${num(x.n)}개를 몰래 가져왔어요${seoriTitle(r.state.profile.seoriWins) !== seoriTitle(r.state.profile.seoriWins - 1) ? ` · 칭호 「${seoriTitle(r.state.profile.seoriWins)}」` : ''}`, 3000);
      } else {
        sfx('fold');
        toast(`😳 들켰어요! ${v.nickname} 님에게 엽전 ${num(x.fine)}닢을 물어줬어요`, 3000);
      }
      if (visiting?.userId === r.visit.userId) {
        visiting = r.visit;
        viewState = toViewState(r.visit);
        scene?.refresh();
      }
    }, false, true, 'seori').finally(() => {
      seoriBusy = false;
      scene?.harvested([id], {});
      if (visiting?.userId === v.userId) loadLook(v.userId);
    });
  }
  function paintVisit() {
    const v = visiting;
    for (const sel of ['.hud', '#menu', '#sound']) $(sel).classList.toggle('hidden', !!v);
    $('#visittop').classList.toggle('hidden', !v);
    $('#visitbar').classList.toggle('hidden', !v);
    if (!v) return;
    $('#visittop').innerHTML = `<img src="${zodiacFace(GUIDE)}" alt="" /><span class="g-tx"><small>${esc(v.nickname)} 님의 마을을 구경하는 중</small><b>${esc(villageName(v.name, v.nickname))}</b></span>
      <span class="g-side"><i class="g-n">레벨 ${v.level}</i><i class="g-n">🏵 ${num(v.prosperity)}</i>${seoriTitle(v.seoriWins) ? `<i class="g-n">${seoriBadge(v.seoriWins)} ${seoriTitle(v.seoriWins)}</i>` : ''}${isAngler(v.fishDex) ? `<i class="g-n">${titleIcon('angler', '🎣')} ${ANGLER_TITLE}</i>` : ''}${isMaster(v.specDex) ? `<i class="g-n">${titleIcon('master', '🏺')} ${MASTER_TITLE}</i>` : ''}${
        !v.mine && look ? `<i class="g-n">${look.block ? SEORI_SHORT[look.block] ?? '서리 못 함' : `${look.back ? '😤 되갚기' : '서리'} ${look.chance}%${look.back ? '' : ` · ${look.left}번 남음`}`}</i>` : ''}</span>`;
    const bt = $<HTMLButtonElement>('#visitpraise');
    bt.disabled = v.mine || v.praised || v.praiseLeft <= 0;
    bt.textContent = v.mine ? '내 마을이에요' : v.praised ? '오늘 칭찬했어요 👏' : v.praiseLeft <= 0 ? '오늘 칭찬을 다 했어요' : `👏 칭찬하기 (${v.praiseLeft}번 남음)`;
  }
  function showVisit(v: Visit) {
    // 불러오는 사이에 요괴 습격을 열었으면 구경은 그만둔다
    if (scene?.raid) return;
    openSheet(null);
    if (scene?.placing) stopPlacing();
    const other = visiting?.userId !== v.userId;
    visiting = v;
    viewState = toViewState(v);
    if (other) {
      look = null;
      scene?.setSeori([]);
    }
    if (!v.mine) loadLook(v.userId);
    paintVisit();
    // 다른 마을: 주민은 그 마을 회관 앞에서 새로 나타난다 (앞 마을의 자리에서 걸어 들어오지 않게)
    if (other) scene?.switchVillage();
    scene?.refresh();
    scene?.fit();
  }
  function startVisit(id: string, then?: () => void) {
    const job = async () => {
      const v = await api.visit(id);
      // 그 마을의 건물 그림을 먼저 받는다 (늦어도 1.5초 — 넘으면 코드 그림으로 보였다가 받는 대로 바뀐다)
      if (scene) await scene.ensureArt(artKeysFor(v.buildings), 1500);
      return v;
    };
    void act(job, (v) => {
      showVisit(v);
      if (visiting) then?.();
    });
  }
  function endVisit() {
    visiting = null;
    viewState = null;
    look = null;
    scene?.setSeori(null);
    paintVisit();
    scene?.switchVillage();
    scene?.refresh();
    scene?.fit();
    // 구경하는 동안은 내 마을을 1분마다 읽지 않았다: 돌아오면 한 번
    void reload();
  }
  $('#visitback').addEventListener('click', () => {
    sfx('click');
    endVisit();
  });
  $('#visitpraise').addEventListener('click', () => {
    const v = visiting;
    const bt = $<HTMLButtonElement>('#visitpraise');
    if (!v || bt.disabled) return;
    bt.disabled = true; // 답을 기다리는 동안 두 번 누르지 않게 (paintVisit 이 상태에 맞게 다시 정한다)
    void act(() => api.praise(v.userId), (r) => {
      sfx('win');
      toast(`${v.nickname} 님의 마을을 칭찬했어요! 엽전 ${CONST.praise_coin}닢을 받았어요 (오늘 ${Math.max(0, praiseLeft(r.state, api.now()))}번 남음)`, 3000);
      apply(r.state);
      if (visiting?.userId === r.visit.userId) {
        visiting = r.visit;
        viewState = toViewState(r.visit);
        paintVisit();
        // 칭찬받은 마을의 주민이 다 같이 폴짝
        scene?.cheer();
      }
    }).finally(() => paintVisit());
  });

  /**
   * 서버 상태를 다시 읽는다 (게임에 들어올 때가 아니므로 entry = false). 이것이 실패해도 또 다시 읽지는 않는다.
   * 이미 줄에 선 다시 읽기가 있으면 그것을 같이 기다린다 (통신이 멈춘 동안 2초마다 다시 읽기가 쌓이지 않게)
   */
  let reloading: Promise<boolean> | null = null;
  const reload = (quiet = true): Promise<boolean> =>
    // 습격 싸움을 보는 동안은 읽지 않는다 (끝나면 그때의 새 상태를 넣는다)
    raidBusy || scene?.raid?.fighting ? Promise.resolve(true) : reloading ??
    (reloading = act(() => api.load(false), apply, quiet, false).finally(() => {
      reloading = null;
    }));

  // ───────────────────────── 수확 (끌면서 지나간 건물을 모아 한 번에 보낸다) ─────────────────────────

  let batch: string[] = [];
  let batchTimer: ReturnType<typeof setTimeout> | null = null;
  /**
   * 창고가 가득할 때: 넘친 양은 버린다 (서버 규칙). 거두기 전에 한 번 묻는다 — 끌어서 한꺼번에 거둘 때는 처음 넘치는 건물부터
   * 모은 것을 손을 뗄 때 한 번만 (넘치기 전에 모은 것은 그대로 보낸다).
   *   ask 넘치는 것을 모으는 중 (손을 떼면 묻는다) · asking 묻는 창이 떠 있다
   */
  let gate: 'none' | 'ask' | 'asking' = 'none';
  /** 보냈거나 보낼 수확이 창고에 넣을 양 (답이 와서 상태에 들어가면 지운다) */
  const planned = new Map<string, { res: ResId; n: number }>();

  /** 그 건물에 쌓인 것을 지금 거두면 넘쳐서 버려지는 양 (창고 용량이 있는 자원만. harvest: 닭의 첫 수확 보너스까지) */
  function lossOf(b: Building, harvesting: boolean): { res: ResId; have: number; lost: number; unripe?: boolean } | null {
    const res = b.state === 'working' ? recipeAt(b)?.out : BUILDING[b.type].product;
    const now = api.now();
    let have = stored(state, b, now);
    if (!res || have <= 0) return null;
    // 익지 않은 수박밭: 업그레이드 · 보관은 거두지 못하고 쌓인 것을 버린다
    if (!harvesting && b.state === 'done' && !isRipe(b, now)) return { res, have, lost: have, unripe: true };
    if (harvesting && b.state === 'done' && state.profile.roosterDay !== kstDay(now)) have += Math.floor((have * residentPct(state, 'rooster')) / 100);
    if (!CAPPED.includes(res)) return { res, have, lost: 0 };
    let room = storageCap(state) - state.profile.resources[res];
    for (const [id, p] of planned) if (id !== b.id && p.res === res) room -= p.n;
    return { res, have, lost: Math.max(0, have - Math.max(0, room)) };
  }

  /** 확인 창 하나 (다른 창이 덮어 지워지면 '아니요'로 본다) */
  function ask(title: string, html: string, okLabel: string): Promise<boolean> {
    return new Promise((resolve) => {
      stage.querySelector('.dim')?.remove();
      const dim = document.createElement('div');
      dim.className = 'dim';
      dim.innerHTML = `<div class="dialog" role="dialog" aria-modal="true" aria-label="${esc(title)}">
        <h3>${esc(title)}</h3><p>${html}</p>
        <div class="actions"><button class="btn" data-close>그만두기</button><button class="btn primary" data-ok>${esc(okLabel)}</button></div>
      </div>`;
      let over = false;
      const end = (yes: boolean) => {
        if (over) return;
        over = true;
        watch.disconnect();
        dim.remove();
        resolve(yes);
      };
      const watch = new MutationObserver(() => !dim.isConnected && end(false));
      dim.addEventListener('click', (e) => {
        const el = e.target as HTMLElement;
        if (el === dim || el.closest('[data-close]')) {
          sfx('click');
          end(false);
        } else if (el.closest('[data-ok]')) {
          sfx('click');
          end(true);
        }
      });
      stage.append(dim);
      watch.observe(stage, { childList: true });
    });
  }
  /** 모아 둔 수확을 보내면 넘쳐서 버려지는 양 (자원마다 모아서 센다) */
  function batchLoss(ids: string[]): number {
    const have = new Map<ResId, number>();
    for (const id of ids) {
      const p = planned.get(id);
      if (p && CAPPED.includes(p.res)) have.set(p.res, (have.get(p.res) ?? 0) + p.n);
    }
    let lost = 0;
    for (const [res, n] of have) {
      let room = storageCap(state) - state.profile.resources[res];
      for (const [id, p] of planned) if (!ids.includes(id) && p.res === res) room -= p.n;
      lost += Math.max(0, n - Math.max(0, room));
    }
    return lost;
  }

  /** 업그레이드 · 보관이 쌓인 것을 먼저 거둘 때 넘치면 묻는다 (넘치지 않으면 바로 true) */
  function askLoss(id: string, okLabel: string): Promise<boolean> {
    const b = state.buildings.find((v) => v.id === id);
    const o = b ? lossOf(b, false) : null;
    if (!o || o.lost <= 0) return Promise.resolve(true);
    if (o.unripe) return ask('아직 덜 익었어요', `쌓여 있던 ${RES_NAME[o.res]} ${num(o.have)}개는 아직 익지 않아 거두지 못하고 <b>버려져요</b>`, okLabel);
    return ask('창고가 가득해요', `쌓여 있던 ${RES_NAME[o.res]} ${num(o.have)}개를 먼저 거두는데, 창고가 가득해서 <b>${num(o.lost)}개</b>는 버려져요`, okLabel);
  }

  /** 거둔 건물마다 화면 자리와 자원 (많이 거둬도 6곳까지만) */
  function harvestSpots(ids: string[], per: Record<string, number>): { x: number; y: number; res: ResId }[] {
    const box = fieldEl.getBoundingClientRect();
    const out: { x: number; y: number; res: ResId }[] = [];
    for (const id of ids) {
      const b = state.buildings.find((v) => v.id === id);
      const res = b ? (b.state === 'working' ? recipeAt(b)?.out : BUILDING[b.type].product) : null;
      if (!b || !res || !(per[id] > 0) || !scene || out.length >= 6) continue;
      const d = BUILDING[b.type];
      const at = scene.cellToScreen(b.x + d.w / 2 - 0.5, b.y);
      if (at.x < 0 || at.y < 0 || at.x > box.width || at.y > box.height) continue;
      out.push({ x: box.left + at.x, y: box.top + at.y, res });
    }
    return out;
  }

  function flushHarvest() {
    if (batchTimer) clearTimeout(batchTimer);
    batchTimer = null;
    const ids = batch;
    batch = [];
    if (ids.length === 0) return;
    void act(
      () => api.harvest(ids),
      (r) => {
        // 거둔 건물의 자리 · 자원 (아이콘이 자원 줄로 날아간다 — 화면만)
        const from = harvestSpots(ids, r.harvest.per);
        apply(r.state);
        scene?.harvested(ids, r.harvest.per);
        from.forEach((f, i) => flyTo(f.x, f.y, () => $(`#res [data-res="${f.res}"]`) ?? $('#res [data-res="spec"]'), icon(f.res), i < 3 ? 3 : 1, i * 50));
        if (Object.keys(r.harvest.per).length > 0) sfx('villHarvest');
        if (r.harvest.lost > 0) toast(`창고가 가득 차서 ${num(r.harvest.lost)}개는 담지 못했어요`, 2800);
        else if (r.harvest.rooster > 0) toast(`${RESIDENT.rooster.nick} 덕분에 오늘의 첫 수확이 ${r.harvest.rooster}% 더 많아요! 🐔`, 2800);
      },
    ).then((ok) => {
      for (const id of ids) planned.delete(id);
      if (!ok) scene?.harvested(ids, {});
    });
  }

  // ───────────────────────── 아래 판 (짓기 메뉴 · 건물 관리) ─────────────────────────

  let sheet: Sheet = null;
  /** 새 부탁을 서버에 마지막으로 물어본 때 */
  let askedAt = 0;
  /** 가공에 넣을 개수 (건물 판에서 고른 값) */
  let craftN = 1;
  /** 고른 레시피 (레시피가 여럿인 건물. null 이면 건물에 저장된 것) */
  let craftPick: string | null = null;
  /** 업그레이드에 숯을 낼까 (가마터 · 한과방 · 양조장, 163) */
  let useCoal = true;
  /** 잔치에 물고기 · 상차림도 낼까 (따로 고른다, 163) */
  let feastFish = true;
  let feastTable = true;
  const wrap = $('#sheetwrap');
  const sheetEl = $('#sheet');
  /**
   * 건물 그림. 그림 파일이 있으면 파일 그대로 (장면이 아직 받지 않은 건물도 — 짓기 목록 · 기념물 · 보관함은 장면 밖이라 따로 받는다.
   * 서비스 워커 · 브라우저 캐시라 장면과 두 번 받지 않는다). 못 불러오면 장면의 코드 그림 (아래 error). 파일이 없는 건물은 Phaser 가 그린 코드 그림
   */
  const artCache = new Map<string, string>();
  function art(type: BuildingType, look: number, flip = false): string {
    const key = texKey(type, look);
    if (ART_SET.has(key)) return `<img class="b-art" src="${artFileUrl(key)}" data-art="${key}" alt="" loading="lazy" decoding="async"${flip ? ' style="transform:scaleX(-1)"' : ''} />`;
    let src = artCache.get(key);
    if (!src && scene?.textures.exists(key)) {
      src = scene.textures.getBase64(key);
      artCache.set(key, src);
    }
    return src ? `<img class="b-art" src="${src}" alt=""${flip ? ' style="transform:scaleX(-1)"' : ''} />` : '<span class="b-art"></span>';
  }

  // 건물 그림 파일을 못 불러왔으면 코드 그림으로 (예전처럼). error 는 거품이 일지 않아 잡는 단계에서 받는다
  sheetEl.addEventListener(
    'error',
    (e) => {
      const img = e.target;
      if (!(img instanceof HTMLImageElement) || !img.dataset.art) return;
      const key = img.dataset.art;
      delete img.dataset.art;
      const fb = scene?.artKey(key);
      if (fb && scene?.textures.exists(fb)) img.src = scene.textures.getBase64(fb);
      else img.replaceWith(Object.assign(document.createElement('span'), { className: 'b-art' }));
    },
    true,
  );

  /** 짓기 목록에서 마을 목표의 건물 줄을 짚는다 (가운데로 · 잠깐 빛나게) */
  function focusRow(type: BuildingType) {
    const row = sheetEl.querySelector<HTMLElement>(`.b-row[data-type="${type}"]`);
    if (!row) return;
    row.scrollIntoView({ block: 'center' });
    row.classList.add('hot');
  }

  function openSheet(s: Sheet) {
    if (s?.kind === 'building' && (sheet?.kind !== 'building' || sheet.id !== s.id)) {
      craftN = 0;
      craftPick = null;
    }
    sheet = s;
    paintSheet();
  }

  function paintSheet() {
    if (sheet?.kind === 'building') {
      const b = state.buildings.find((v) => v.id === (sheet as { id: string }).id);
      if (!b || b.state === 'stored') sheet = null;
    }
    wrap.classList.toggle('hidden', !sheet);
    if (!sheet) return;
    const top = sheetEl.scrollTop;
    sheetEl.innerHTML =
      sheet.kind === 'build' ? buildMenu(sheet.tab)
      : sheet.kind === 'residents' ? residentsPanel(state)
      : sheet.kind === 'requests' ? requestsPanel(state)
      : sheet.kind === 'ranking' ? rankingPanel(sheet.praise === true, sheet.news === true)
      : sheet.kind === 'monuments' ? monumentsPanel()
      : sheet.kind === 'events' ? eventsPanel(state, sheet.tab, api.now(), ev)
      : buildingPanel(state.buildings.find((b) => b.id === (sheet as { id: string }).id)!);
    sheetEl.scrollTop = top;
    markBusy();
    tickSheet();
  }

  /** 답을 기다리는 판의 일 (판을 다시 그려도 그 버튼은 막아 둔다) */
  const busy = new Set<string>();
  const busyKey = (d: DOMStringMap): string | null =>
    d.upgrade ? `upgrade:${d.upgrade}`
    : d.store ? `store:${d.store}`
    : d.craft ? `craft:${d.craft}`
    : d.sell ? `sell:${d.sell}`
    : d.assign ? `assign:${d.assign.split(':')[0]}`
    : d.rest ? `assign:${d.rest}`
    : d.done ? `req:${d.done}`
    : d.skip ? `req:${d.skip}`
    : d.daily ? `daily:${d.daily}`
    : d.expand !== undefined ? 'expand'
    : d.buycat !== undefined ? 'buycat'
    : d.feast !== undefined ? 'feast'
    : d.fish ? 'fish'
    : d.guest ? 'guest'
    : d.guard !== undefined ? 'guard'
    : d.tripgo !== undefined || d.tripback !== undefined ? 'trip'
    : d.quarrel ? 'quarrel'
    : d.festgive !== undefined || d.festclaim ? 'fest'
    : null;
  function markBusy() {
    if (busy.size === 0) return;
    for (const b of sheetEl.querySelectorAll<HTMLButtonElement>('button')) {
      const k = busyKey(b.dataset);
      if (k && busy.has(k)) b.disabled = true;
    }
  }
  /** 판의 버튼 하나로 서버 일을 한다: 답이 올 때까지 그 버튼(같은 일의 버튼)을 막는다 */
  function sheetAct<T>(bt: HTMLButtonElement, job: () => Promise<T>, done: (out: T) => void, ctx?: 'fun'): void {
    const key = busyKey(bt.dataset) ?? `btn:${Math.random()}`;
    if (busy.has(key)) return;
    busy.add(key);
    bt.disabled = true;
    markBusy();
    void act(job, done, false, true, ctx).finally(() => {
      busy.delete(key);
      paintSheet();
    });
  }

  function buildMenu(tab: Tab): string {
    const p = state.profile;
    const kept = state.buildings.filter((b) => b.state === 'stored');
    const tabs = ([['main', '건물'], ['deco', '장식'], ['special', '특별'], ['stored', `보관함${kept.length ? ` ${kept.length}` : ''}`]] as const)
      .map(([id, name]) => `<button data-tab="${id}" class="${tab === id ? 'sel' : ''}">${name}</button>`)
      .join('');
    let rows: string;
    if (tab === 'stored') {
      rows = kept.length
        ? kept
            .map((b) => `<div class="b-row">${art(b.type, lookOf(b.level))}
              <div class="b-tx"><b>${BUILDING[b.type].name}${upgradable(b.type) ? ` <small>레벨 ${b.level}</small>` : ''}</b><span class="soft">${BUILDING[b.type].desc}</span></div>
              <button class="btn small primary" data-take="${b.id}">놓기</button></div>`)
            .join('')
        : '<p class="soft empty">보관함이 비어 있어요. 건물이나 장식물을 누르고 [보관]을 누르면 여기에 들어와요</p>';
    } else {
      // 장식 탭에는 길도 함께. 특별 탭에는 해피코인으로 사는 것 (땅 넓히기 · 특별 건물)
      // 주민 선물 · 기념물은 지을 수 없다. 관리자도 여기서는 못 놓는다 (서버 village_build 는 선물 표시 · 기념물 기록을 남기지 않아 나중에 또 생긴다 → 전시 마을 [꾸미기]로)
      const list = BUILDINGS.filter((d) => d.id !== 'hall' && !isReward(d.id) && (tab === 'main' ? d.kind === 'main' : tab === 'special' ? d.kind === 'special' : d.kind === 'deco' || d.kind === 'road'));
      rows = (tab === 'special' ? landRow() : '') + list
        .map((d) => {
          const have = countOf(state, d.id);
          // 고양이를 산 마을은 주민 집 한 채 더 (countCap)
          const max = countCap(state, d.id);
          const next = nextUnlock(state, d.id);
          // 기간 한정(귤 상자 = 12월): 그 달이 아니면 살 수 없다 (서버 날짜. 관리자는 언제나)
          const season = state.admin || inSeason(d.id, api.now());
          const more = canHaveMore(state, d.id) && season;
          // 서버가 거절할 것을 미리 (덕장 → 호수 · 짓는 칸): 자리를 다 고른 뒤에야 거절되지 않게
          const need = NEEDS[d.id];
          const noNeed = !!need && !state.admin && !state.buildings.some((v) => v.type === need && standing(v));
          const noSlot = d.buildSec > 0 && !slotFree(state);
          let side: string;
          if (!season) side = `<span class="lock">🍊 ${ONLY_MONTH[d.id]}월에만</span>`;
          else if (more && noNeed) side = `<span class="lock">${BUILDING[need!].name}${josa(BUILDING[need!].name, '이', '가')} 있어야 해요</span>`;
          else if (more && noSlot) side = `<span class="lock">짓는 칸이 다 찼어요</span>`;
          else if (more) side = `<button class="btn small primary" data-build="${d.id}">${d.kind === 'deco' || d.kind === 'road' ? '놓기' : '짓기'}</button>`;
          else if (next !== null && next > p.level) side = `<span class="lock">🔒 마을 레벨 ${next}</span>`;
          else side = `<span class="lock">${isProp(d.id) && propLeft(state) <= 0 ? `소품 ${PROP_TOTAL}개를 다 가졌어요` : '모두 가졌어요'}</span>`;
          const total = d.cap > 0 ? d.cap : Math.max(max, have);
          // 소품은 종류마다의 제한 없이 모두 합쳐 PROP_TOTAL 개까지: 남은 몫을 보여 준다
          const count = state.admin ? `${have}개` : isProp(d.id) ? `${have}개 · 소품 ${propLeft(state)}개 더` : `${have}/${total}`;
          // 관리자: 개수 제한 · 값이 없다
          const costs = state.admin ? '<span class="cost pts">관리자 무료</span>' : `${siaHtml(d.sia, state.sia)}${costHtml(nextCost(state, d.id), p.resources)}`;
          return `<div class="b-row ${more ? '' : 'off'}" data-type="${d.id}">
            ${art(d.id, 1)}
            <div class="b-tx"><b>${d.name} <small>${count}</small></b><span class="soft">${d.desc}</span>
              <span class="costs">${costs}${d.buildSec ? `<span class="cost">${icon('time')}${duration(buildSec(state, d.id))}</span>` : ''}${d.points ? `<span class="cost pts">번영도 +${d.points}</span>` : ''}</span></div>
            ${side}
          </div>`;
        })
        .join('');
    }
    const note = tab === 'special' ? `<p class="soft sia-note">${icon('sia')} 해피코인 <b>${num(state.sia)}</b> · HAPPY WORLD 의 어느 게임이든 한 판을 끝낼 때마다 1코인을 받아요</p>` : '';
    // 관리자만: 마을을 다 자란 모습(전시 마을)으로 바꾼다
    const admin = state.admin && tab === 'special'
      ? `<div class="b-row"><span class="b-art land">전시</span><div class="b-tx"><b>전시 마을로 꾸미기 <small>관리자</small></b><span class="soft">모든 땅 · 모든 건물(최고 레벨) · 장식물 · 선물 · 기념물을 다 놓은 최종 모습으로 바꿔요. 지금 마을의 건물 · 주민은 사라져요</span></div>
          <button class="btn small primary" data-showcase>꾸미기</button></div>`
      : '';
    return `<div class="sheet-head"><h3>${menuIcon('build', '🔨')} 짓기</h3><span class="soft">${state.admin ? `짓는 중 ${busyCount(state)} · 제한 없음` : `짓는 중 ${busyCount(state)}/${slots(state)}`}</span><button class="icon-btn" data-close aria-label="닫기">✕</button></div>
      <div class="seg wide">${tabs}</div>${note}<div class="b-list">${admin}${rows}</div>`;
  }

  /** 땅 넓히기 (특별 탭의 첫 줄) */
  function landRow(): string {
    const p = state.profile;
    const stage = p.landStage;
    const size = LAND_SIZES[stage];
    if (stage >= LAND_SIZES.length - 1) return `<div class="b-row off"><span class="b-art land">${size}×${size}</span><div class="b-tx"><b>땅 넓히기</b><span class="soft">땅을 끝까지 넓혔어요</span></div><span class="lock">끝</span></div>`;
    const next = LAND_SIZES[stage + 1];
    const locked = !landOpen(state);
    const price = siaOf(state, LAND_PRICE[stage]);
    return `<div class="b-row ${locked ? 'off' : ''}"><span class="b-art land">${next}×${next}</span>
      <div class="b-tx"><b>땅 넓히기 <small>${stage}/6</small></b><span class="soft">${size}×${size} → ${next}×${next} 칸. 건물은 그 자리에 그대로 있어요</span>
        <span class="costs">${state.admin ? '<span class="cost pts">관리자 무료</span>' : siaHtml(price, state.sia)}</span></div>
      ${locked ? `<span class="lock">🔒 마을 레벨 ${LAND_NEED[stage]}</span>` : `<button class="btn small primary" data-expand ${state.sia < price ? 'disabled' : ''}>넓히기</button>`}</div>`;
  }

  /** 잔치 마당: 잔치 열기 */
  function feastBox(b: Building): string {
    const p = state.profile;
    const pct = CONST.feast_pct + CONST.feast_pct_per * (b.level - 1);
    if (feasting(state, api.now())) return `<p>🎉 잔치가 한창이에요! 마을 전체 생산 <b>+${p.feastPct}%</b></p><p class="live"><span data-live="feast"></span></p>`;
    if (b.state !== 'done') return `<p class="soft">다 지으면 떡 ${CONST.feast_cake}개로 잔치를 열 수 있어요</p>`;
    // 관리자는 떡을 내지 않는다 (063)
    const lack = !state.admin && p.resources.cake < CONST.feast_cake;
    const cake = state.admin ? '<span class="cost pts">관리자 무료</span>' : `<span class="cost ${lack ? 'lack' : ''}">${icon('cake')}${CONST.feast_cake}</span>`;
    // 물고기 (+ feast_fish_pct %p) · 상차림 (특산품 종류별 1개, 3 · 5 · 7가지 → + 5 · 10 · 15 %p)은 따로 고른다 (163)
    const showFish = state.admin || lakeCount(state) > 0 || p.resources.fish > 0;
    const fishLack = !state.admin && p.resources.fish < CONST.feast_fish;
    const kinds = tableKinds(state);
    const tp = tablePct(kinds.length);
    const showTable = state.admin || kinds.length > 0;
    const useFish = showFish && feastFish && !fishLack;
    const useTable = showTable && feastTable && tp > 0;
    const costs = state.admin
      ? '<span class="cost pts">관리자 무료</span>'
      : `${cake}${useFish ? `<span class="cost">${icon('fish')}${CONST.feast_fish}</span>` : ''}${useTable ? kinds.map((k) => `<span class="cost">${icon(k)}1</span>`).join('') : ''}`;
    const total = pct + (useFish ? CONST.feast_fish_pct : 0) + (useTable ? tp : 0);
    const opts = [
      showFish
        ? `<label class="soft"><input type="checkbox" data-feastopt="fish" ${useFish ? 'checked' : ''} ${fishLack ? 'disabled' : ''}> 물고기 ${CONST.feast_fish}마리도 (+${CONST.feast_fish_pct}%p)${fishLack ? ' — 물고기가 모자라요' : ''}</label>`
        : '',
      showTable
        ? `<label class="soft"><input type="checkbox" data-feastopt="table" ${useTable ? 'checked' : ''} ${tp === 0 ? 'disabled' : ''}> 상차림: 특산품 ${kinds.length}가지 1개씩 (${tp > 0 ? `+${tp}%p` : '세 가지 이상 있어야 해요'}) <small>(3 · 5 · 7가지 = +5 · 10 · 15%p)</small></label>`
        : '',
    ].filter(Boolean).join('');
    return `<div class="up-box"><div class="up-tx"><b>잔치 열기</b><span class="costs">${costs}<span class="cost">${icon('time')}하루</span></span>
        <span class="soft">${lack ? '떡이 모자라요 (방앗간에서 만들어요)' : `하루 동안 마을 전체 생산 +${total}%`}</span>${opts}</div>
      <button class="btn primary" data-feast="${useFish ? 'f' : ''}${useTable ? 't' : ''}" ${lack ? 'disabled' : ''}>잔치 열기</button></div>`;
  }

  /** 호수: 낚시 기력 · 물고기 도감 · 낚시하기 (163) */
  function lakeBox(b: Building): string {
    if (b.state !== 'done') return '<p class="soft">다 지으면 호수에서 낚시를 할 수 있어요</p>';
    const p = state.profile;
    const e = fishEnergy(state, api.now());
    const cells = FISH.map((f) => {
      const got = p.fishDex.includes(f.id);
      return `<span class="dex ${got ? 'got' : ''}"><i>${got ? fishArt(f.id) : '?'}</i><small>${got ? f.name : '???'}</small></span>`;
    }).join('');
    const none = !state.admin && e.n < 1;
    return `<p>🎣 낚시 기력 <b data-live="fishn">${e.n} / ${e.max}</b> <small class="soft" data-live="fishnext"></small></p>
      <p class="soft">찌가 흔들리면 바로 눌러요! 가진 물고기 ${num(p.resources.fish)}개 (장터 · 주민 부탁 · 잔치)${lakeCount(state) < 2 ? ` · 호수가 2개면 기력 최대 ${CONST.fish_energy2}` : ''}</p>
      <div class="dex-box"><b>물고기 도감 ${p.fishDex.length} / ${FISH.length}${isAngler(p.fishDex.length) ? ` · 칭호 ${titleIcon('angler', '🎣')}「${ANGLER_TITLE}」` : ' · 다 채우면 칭호 「강태공」과 낚시꾼 허수아비'}</b><div class="dex-row">${cells}</div></div>
      <button class="btn primary fish-go" data-fish="${b.id}" ${none ? 'disabled' : ''}>🎣 낚시하기</button>`;
  }

  // ───────────────────────── 낚시 (163): 찌 던지기 → 흔들리면 챔질 ─────────────────────────
  let fishing = false;
  /** 낚시하는 동안 오른 레벨: 낚시 창을 닫은 뒤에 레벨업 창을 띄운다 (낚시 창을 덮어 지우지 않게) */
  let levelWait: { from: number; to: number } | null = null;
  function startFishing(lakeId: string) {
    if (fishing) return;
    fishing = true;
    stage.querySelector('.dim')?.remove();
    const dim = document.createElement('div');
    dim.className = 'dim';
    dim.innerHTML = `<div class="dialog fish-box" role="dialog" aria-modal="true" aria-label="낚시">
      <h3>🎣 낚시</h3>
      <div class="pond-view" data-reel-area style="background-image:url('${artUrl('pond')}'), radial-gradient(ellipse at 50% 55%, var(--sky-mid), var(--team-a))"><span class="ripple"></span><span class="bobber"><img class="b-idle" src="${artUrl('bobber')}" alt="" draggable="false" onload="this.parentElement.classList.add('art')" onerror="this.remove()"><img class="b-bite" src="${artUrl('bobber-bite')}" alt="" draggable="false" onerror="this.remove()"></span></div>
      <p class="fish-say">찌를 던지는 중…</p>
      <div class="actions"><button class="btn" data-close>그만두기</button><button class="btn primary" data-reel disabled>챔질!</button></div>
    </div>`;
    stage.appendChild(dim);
    const say = dim.querySelector<HTMLElement>('.fish-say')!;
    const actions = dim.querySelector<HTMLElement>('.actions')!;
    let phase: 'cast' | 'wait' | 'bite' | 'reel' | 'done' = 'cast';
    let t0 = 0;
    let timers: ReturnType<typeof setTimeout>[] = [];
    const stop = () => {
      timers.forEach(clearTimeout);
      timers = [];
    };
    // 낚시 창이 어떻게 사라지든 (닫기 · 다른 창이 덮어 지움 · 화면 바뀜) 타이머를 멈추고 낚시를 끝낸다
    let ended = false;
    const end = () => {
      if (ended) return;
      ended = true;
      watch.disconnect();
      stop();
      fishing = false;
      flushLevel();
    };
    const watch = new MutationObserver(() => {
      if (!dim.isConnected) end();
    });
    watch.observe(stage, { childList: true });
    const close = () => {
      dim.remove();
      end();
      paintSheet();
    };
    const fail = (e: unknown) => {
      toast(reason(e, state, 'fish'), 2600);
      sfx('fold');
      if (!(e instanceof ApiError)) void reload();
      close();
    };
    const cast = () => {
      phase = 'cast';
      dim.classList.remove('biting', 'caught');
      dim.classList.add('casting');
      say.textContent = '찌를 던지는 중…';
      actions.innerHTML = '<button class="btn" data-close>그만두기</button><button class="btn primary" data-reel disabled>챔질!</button>';
      // 던지기는 줄(queue)에 선다: 먼저 보낸 수확 · 다시 읽기의 늦은 답이 기력을 쓴 상태를 덮지 않게
      const sent = queue.then(() => api.fishCast(lakeId));
      queue = sent.catch(() => undefined);
      sent.then((r) => {
        // 창을 닫았어도 서버는 기력을 썼다: 상태는 늘 받는다
        apply(r.state);
        if (!dim.isConnected) return;
        sfx('click');
        t0 = performance.now();
        phase = 'wait';
        dim.classList.remove('casting');
        say.textContent = '찌를 지켜봐요… 흔들리면 바로 눌러요!';
        dim.querySelector<HTMLButtonElement>('[data-reel]')!.disabled = false;
        timers.push(setTimeout(() => {
          if (phase !== 'wait') return;
          phase = 'bite';
          dim.classList.add('biting');
          say.textContent = '입질이다! 지금!';
          sfx('chip');
        }, r.bite));
        // 아무도 안 누르면 조금 뒤 놓친 것으로 거둔다 (찌를 서버에서 치운다)
        timers.push(setTimeout(() => reel(), r.bite + CONST.fish_window + 1200));
      }, fail);
    };
    const reel = () => {
      if (phase !== 'wait' && phase !== 'bite') return;
      const dt = Math.round(performance.now() - t0);
      const early = phase === 'wait';
      phase = 'reel';
      stop();
      dim.classList.remove('biting');
      dim.querySelector<HTMLButtonElement>('[data-reel]')!.disabled = true;
      say.textContent = '영차!';
      // 챔질은 줄(queue)을 기다리지 않고 바로 보낸다 (늦게 닿으면 놓친다)
      api.fishReel(dt).then((r) => {
        if (dim.isConnected) show(r.fish, early);
        apply(r.state);
      }, fail);
    };
    const show = (f: FishResult, early: boolean) => {
      phase = 'done';
      const name = fishName(f.fish);
      let html: string;
      if (f.ok) {
        sfx('win');
        dim.classList.add('caught');
        const lines = [`<b class="fish-got">${fishArt(f.fish)} ${name}</b>${f.dexNew ? ' <i class="tag">도감에 새로!</i>' : ''}`];
        if (f.fish === 'scale' && f.gifts.length > 0 && !(f.angler && f.gifts.length === 1)) lines.push('용왕의 비늘이에요! 희귀 장식 「용궁 석등」을 보관함에 넣었어요');
        if (f.n > 0) lines.push(`물고기 <b>${num(f.n)}</b>개를 얻었어요`);
        else if (f.fish !== 'scale' || f.gifts.length === 0) lines.push('창고가 가득해서 담지 못했어요');
        if (f.angler) lines.push(`도감 완성! 칭호 「${ANGLER_TITLE}」 · 「낚시꾼 허수아비」를 보관함에 넣었어요`);
        html = lines.join('<br/>');
      } else {
        sfx('fold');
        html = early ? '너무 일찍 당겼어요… 물고기가 놀라 달아났어요' : `아깝다! ${name}${josa(name, '이', '가')} 달아났어요`;
      }
      say.innerHTML = html;
      const e = fishEnergy(state, api.now());
      const can = state.admin || e.n > 0;
      actions.innerHTML = `<button class="btn" data-close>닫기</button><button class="btn primary" data-again ${can ? '' : 'disabled'}>${can ? `한 번 더 <small>(기력 ${e.n})</small>` : '기력이 없어요'}</button>`;
    };
    dim.addEventListener('pointerdown', (ev) => {
      const el = ev.target as HTMLElement;
      if (el.closest('[data-reel]') || el.closest('[data-reel-area]')) {
        ev.preventDefault();
        reel();
      }
    });
    dim.addEventListener('click', (ev) => {
      const el = ev.target as HTMLElement;
      if (el.closest('[data-close]') || (el === dim && phase === 'done')) {
        sfx('click');
        close();
      } else if (el.closest('[data-again]')) cast();
    });
    cast();
  }

  /** 장터: 오늘의 시세와 팔기 */
  function marketBox(): string {
    const now = api.now();
    const p = state.profile;
    const m = market(state);
    if (!m) return '<p class="soft">다 지으면 자원을 엽전으로 팔 수 있어요</p>';
    // 관리자는 하루 한도가 없고 판 자원이 줄지 않는다 (063)
    const left = state.admin ? Infinity : sellLeft(state, now);
    const day = kstDay(now);
    // 특산품은 가진 것 · 오늘의 인기 특산품만 (163)
    const hot = popularOf(day);
    const rows = PRICES.filter((v) => state.admin || !isSpecialty(v.res) || p.resources[v.res] > 0 || v.res === hot)
      .map((v) => {
        const pct = pricePct(day, v.idx);
        const have = p.resources[v.res];
        // 과일은 따로 센 과일·물고기 한도
        const left = state.admin ? Infinity : sellLeft(state, now, v.res);
        // 한도 안에서 팔 수 있는 가장 많은 개수
        let all = state.admin ? Math.min(have, 1000000) : have;
        while (all > 0 && sellCoins(state, v.res, all, now) > left) all = Math.floor(all * 0.9);
        const btn = (n: number, label: string) => {
          const coins = sellCoins(state, v.res, n, now);
          return `<button class="btn small" data-sell="${v.res}" data-n="${n}" ${n < 1 || (!state.admin && n > have) || coins < 1 || coins > left ? 'disabled' : ''}>${label}</button>`;
        };
        const unit = isSpecialty(v.res) ? 1 : 100;
        return `<div class="m-row">${icon(v.res)}<div class="m-tx"><b>${RES_NAME[v.res]} <small>${num(have)}개</small>${v.res === hot ? ` <i class="tag">🔥 오늘의 인기 +${CONST.popular_pct}%</i>` : ''}</b>
          <span class="cost ${pct >= 110 ? 'up' : pct <= 90 ? 'down' : ''}">${unit}개 = ${icon('coin')}${num(sellCoins(state, v.res, unit, now))} <small>${pct >= 110 ? '▲ 비싸요' : pct <= 90 ? '▼ 싸요' : '보통'}</small></span></div>
          ${btn(unit, `${unit}개`)}${btn(all, '전부')}</div>`;
      })
      .join('');
    const pig = residentPct(state, 'pig');
    const limit = state.admin
      ? '관리자 무료 · 하루 한도 없음 · 판 자원은 줄지 않아요'
      : `오늘 더 벌 수 있는 엽전 <b>${num(left)}</b> / ${num(marketLimit(state))} · 과일·물고기 따로 <b>${num(sellLeft(state, now, 'fruit'))}</b> / ${num(limitOf(state, 'fruit'))}`;
    return `<p>${limit} <small class="soft">(시세는 날마다 바뀌어요 · 오늘의 인기 특산품 ${RES_NAME[hot]})</small>${pig ? ` <small class="bonus">${RESIDENT.pig.nick} 값 +${pig}%</small>` : ''}</p><div class="m-list">${rows}</div>`;
  }

  /**
   * 방앗간 · 장독대: 재료를 넣고 만들기. 레시피가 여럿인 건물(장독대: 된장 · 과일청)은 고르는 단추가 있고,
   * 고른 레시피(craftPick, 판을 열 때 건물에 저장된 것)로 만든다 — 서버가 건물에 저장해 다음에도 그대로다
   */
  function craftBox(b: Building): string {
    const p = state.profile;
    const all = recipesOf(b.type);
    // 만드는 중이면 그 레시피, 아니면 고른 것
    const r = b.state === 'working' ? recipeAt(b)! : recipeOf(b.type, craftPick ?? b.recipe)!;
    const unit = unitSec(state, b, r.id);
    const pick = all.length > 1 && b.state === 'done'
      ? `<div class="seg wide">${all.map((v) => `<button data-recipe="${v.id}" class="${v.id === r.id ? 'sel' : ''}">${v.name}</button>`).join('')}</div>`
      : '';
    const recipe = `${pick}<p>${all.length > 1 ? `<b>${r.name}</b> ` : ''}${icon(r.in1)}${r.n1}${r.in2 ? ` + ${icon(r.in2)}${r.n2}` : ''} → ${icon(r.out)}1 <small class="soft">(하나에 ${duration(unit)})</small></p>`;
    const dex = isSpecialty(r.out) ? specDexHtml() : '';
    if (b.state === 'working') return `${recipe}<p class="live"><span data-live="job"></span></p>${dex}`;
    if (b.state !== 'done') return recipe + dex;
    // 관리자는 재료를 내지 않는다 (063)
    const afford = state.admin ? Infinity : Math.min(Math.floor(p.resources[r.in1] / r.n1), r.in2 ? Math.floor(p.resources[r.in2] / r.n2) : Infinity);
    const max = Math.min(batchMax(b.type, b.level, r.id), afford);
    if (craftN < 1 || craftN > max) craftN = Math.max(1, max);
    return `${recipe}<div class="up-box"><div class="up-tx"><b>${all.length > 1 ? r.name : RES_NAME[r.out]} 만들기${state.admin ? ' <small class="soft">관리자 무료</small>' : ''}</b>
        <span class="stepper"><button class="btn small" data-step="-1" ${craftN <= 1 ? 'disabled' : ''}>−</button><b>${craftN}개</b><button class="btn small" data-step="1" ${craftN >= max ? 'disabled' : ''}>+</button><button class="btn small" data-step="max" ${craftN >= max ? 'disabled' : ''}>최대</button></span>
        <span class="soft">${max < 1 ? '재료가 모자라요' : `한 번에 ${batchMax(b.type, b.level, r.id)}개까지 · ${duration(unit * craftN)}`}</span></div>
      <button class="btn primary" data-craft="${b.id}" ${max < 1 ? 'disabled' : ''}>만들기</button></div>${dex}`;
  }

  /** 특산품 도감 (163): 한 번씩 만든 특산품 · 다 채우면 칭호 팔도 명인 + 명인의 장터 가판 */
  function specDexHtml(): string {
    const got = state.profile.specDex;
    const cells = SPECIALTIES.map((k) => `<span class="dex ${got.includes(k) ? 'got' : ''}"><i>${got.includes(k) ? icon(k) : '?'}</i><small>${got.includes(k) ? RES_NAME[k] : '???'}</small></span>`).join('');
    return `<div class="dex-box"><b>특산품 도감 ${got.length} / ${SPECIALTIES.length}${isMaster(got.length) ? ` · 칭호 ${titleIcon('master', '🏺')}「${MASTER_TITLE}」` : ' · 다 만들면 칭호 「팔도 명인」과 명인의 장터 가판'}</b><div class="dex-row">${cells}</div></div>`;
  }

  /** 창고 한 채의 용량 (그 레벨에서. 찍찍이가 일하는 창고는 더 크다 — storageCap 과 같은 셈) */
  function storeCapOf(b: Building, level: number): number {
    const base = STORAGE_CAP[level - 1];
    return workplace(state, 'rat')?.id === b.id ? Math.floor((base * (100 + residentPct(state, 'rat'))) / 100) : base;
  }

  function buildingPanel(b: Building): string {
    const d = BUILDING[b.type];
    const p = state.profile;
    const lines: string[] = [];
    if (b.state === 'building' || b.state === 'upgrading') lines.push(`<p class="live"><span data-live="left"></span></p>`);
    if (d.product) {
      const pct = ratePct(state, b);
      // 보너스가 어디서 왔나: 그 건물에서 일하는 주민 · 정자 · 잔치
      const helpers = workersAt(state, b).filter((id) => RATE_WORKERS.includes(id));
      const byWorkers = helpers.reduce((n, id) => n + residentPct(state, id), 0);
      const bonus = [...helpers.map((id) => `${RESIDENT[id].nick} +${residentPct(state, id)}%`), pct - byWorkers > 0 ? `정자 +${pct - byWorkers}%` : '', feasting(state, api.now()) ? `잔치 중엔 거둘 때 +${p.feastPct}% 더` : '']
        .filter(Boolean)
        .join(' · ');
      lines.push(`<p>${icon(d.product)} 한 시간에 <b>${num(effRate(state, b))}</b>개${bonus ? ` <small class="bonus">${bonus}</small>` : ''} · 최대 ${capSec(state) / 3600}시간 분량까지 쌓여요</p>`);
      if (b.state === 'done') lines.push(`<p class="live">지금 쌓인 양 <b data-live="stored"></b></p>`);
      // 수박밭: 거둔 뒤 익는 시간
      if (ripenSec(b.type) > 0) lines.push(`<p class="live">🍉 거둔 뒤 ${ripenSec(b.type) / 3600}시간이 지나 익어야 거둘 수 있어요${b.state === 'done' ? ' · <b data-live="ripe"></b>' : ''}</p>`);
    }
    if (b.type === 'pavilion') lines.push(`<p>둘레 ${pavilionRange(state)}칸 안의 생산 건물이 <b>${CONST.pavilion_pct + CONST.pavilion_pct_per * (b.level - 1)}%</b> 더 만들어요${b.state === 'building' ? ' (다 지은 뒤부터)' : ''}</p>`);
    if (b.type === 'feast') lines.push(feastBox(b));
    if (b.type === 'lake') lines.push(lakeBox(b));
    if (b.type === 'shrine') lines.push(`<p>주민 부탁을 들어주면 오르는 친밀도가 <b>+${REQ.shrine_pct + REQ.shrine_pct_per * (b.level - 1)}%</b>${b.state === 'building' ? ' (다 지은 뒤부터)' : ''}</p><p class="soft">마을의 상징이에요 · 번영도 +${d.points}</p>`);
    if (b.type === 'jisin') lines.push(`<p>번영도 <b>+${d.points + CONST.jisin_points_per * (b.level - 1)}</b>${b.state === 'building' ? ' (다 지은 뒤부터)' : ''}</p><p class="soft">${d.desc}</p>`);
    if (b.type === 'storage') lines.push(`<p>창고 용량 <b>+${num(storeCapOf(b, b.level))}</b>${workplace(state, 'rat')?.id === b.id ? ` <small class="bonus">${RESIDENT.rat.nick} +${residentPct(state, 'rat')}%</small>` : ''}</p>`);
    if (b.type === 'hall') lines.push(`<p>창고 용량 <b>${num(storageCap(state))}</b> · 동시에 짓기 <b>${slots(state)}</b>개 · 다른 건물은 레벨 <b>${b.level}</b>까지</p>`);
    if (b.type === 'house') {
      const next = nextResident(state);
      const houses = state.buildings.filter((v) => v.type === 'house' && standing(v)).length;
      lines.push(`<p>주민 <b>${state.residents.length}</b>명이 살고 있어요 (집 ${houses}채)</p>`);
      const hp = houseCoinPct(state);
      lines.push(`<p>집을 한 레벨 올릴 때마다 새 부탁의 엽전 보상 +${REQ.house_coin_pct}% · 지금 <b>+${hp}%</b>${hp >= REQ.house_coin_max ? ' (최대)' : ` (최대 +${REQ.house_coin_max}%)`}</p>`);
      if (next) lines.push(`<p class="soft">다음 주민 ${next.nick}: ${p.level < next.level ? `마을 레벨 ${next.level}에 이사 와요` : houses <= state.residents.length ? '빈 집을 한 채 더 지으면 이사 와요' : '곧 이사 와요'}</p>`);
    }
    const workers = workersBox(state, b);
    if (workers) lines.push(`<div class="w-list">${workers}</div>`);
    if (b.type === 'market') lines.push(marketBox());
    if (recipeOf(b.type)) lines.push(craftBox(b));
    if (b.type !== 'pavilion' && b.type !== 'feast' && b.type !== 'shrine' && !upgradable(b.type)) lines.push(`<p class="soft">${d.desc}${d.points ? ` · 번영도 +${d.points}` : ''}</p>`);

    let up = '';
    if (b.state === 'done' && upgradable(b.type)) {
      if (b.level >= CONST.building_max_level) up = '<p class="up-note">최고 레벨이에요</p>';
      else {
        // 관리자는 레벨 조건 · 건설 슬롯 · 값이 없다
        // 숯으로 엽전 일부를 (163): 쓸 수 있는 만큼 (켜 두면)
        const coalCan = charcoalFor(state, b);
        const coal = useCoal ? coalCan : 0;
        const c0 = payOf(state, upCost(state, b));
        const c = { ...c0, coin: c0.coin - coal * CONST.charcoal_coin };
        const gate = upgradeGate(state, b);
        let block = '';
        if (gate === 'village level') block = `마을 레벨 ${HALL_NEED[b.level - 1]}${josa(String(HALL_NEED[b.level - 1]), '이', '가')} 되면 올릴 수 있어요`;
        else if (gate === 'hall level') block = '마을 회관 레벨을 먼저 올려 주세요';
        else if (!slotFree(state)) block = `짓는 중인 건물이 ${slots(state)}개예요`;
        else if (!canPay(p, c)) block = '자원이 모자라요';
        const gain = d.product
          ? ` · 한 시간에 ${num(Math.floor((effRate(state, { ...b, level: b.level + 1 }))))}개`
          : b.type === 'storage'
            ? ` · 용량 +${num(storeCapOf(b, b.level + 1))}`
            : b.type === 'market'
              ? ` · 하루 ${num(MARKET_LIMIT[b.level])}닢까지`
              : recipeOf(b.type)
                ? ` · 한 번에 ${batchMax(b.type, b.level + 1, b.recipe)}개, 더 빨리`
                : b.type === 'pavilion'
                  ? ` · 둘레 생산 +${CONST.pavilion_pct + CONST.pavilion_pct_per * b.level}%`
                  : b.type === 'feast'
                    ? ` · 잔치 생산 +${CONST.feast_pct + CONST.feast_pct_per * b.level}%`
                    : b.type === 'shrine'
                      ? ` · 친밀도 +${REQ.shrine_pct + REQ.shrine_pct_per * b.level}%`
                      : b.type === 'jisin'
                        ? ` · 번영도 +${d.points + CONST.jisin_points_per * b.level}`
                        : b.type === 'house'
                          ? houseCoinPct(state) < REQ.house_coin_max ? ` · 부탁 엽전 +${Math.min(REQ.house_coin_max, houseCoinPct(state) + REQ.house_coin_pct)}%` : ' · 부탁 엽전 보너스는 이미 최대'
                          : b.type === 'hall'
                            ? ` · 다른 건물 레벨 ${b.level + 1}까지`
                            : '';
        up = `<div class="up-box"><div class="up-tx"><b>레벨 ${b.level + 1}로 올리기</b><span class="costs">${state.admin ? '<span class="cost pts">관리자 무료</span>' : costHtml(c, p.resources)}<span class="cost">${icon('time')}${duration(upgradeSec(state, b.type, b.level))}</span></span>
          <span class="soft">${block || `레벨 ${b.level + 1}${gain}`}</span>
          ${coalCan > 0 ? `<label class="soft"><input type="checkbox" data-coal ${useCoal ? 'checked' : ''}> 숯으로 내기 (${icon('charcoal')}${coal || coalCan}개 = ${icon('coin')}${num((coal || coalCan) * CONST.charcoal_coin)})</label>` : ''}</div>
          <button class="btn primary" data-upgrade="${b.id}" ${block ? 'disabled' : ''}>업그레이드</button></div>`;
      }
    }
    const canStore = b.type !== 'hall' && b.state === 'done';
    // 장식 방향 고르기: 돌담은 가로 · 왼쪽 세로 · 오른쪽 세로, 다른 장식은 좌우 (dirMax)
    if (dirMax(b.type) > 0) {
      const dirs = b.type === 'stonewall' ? ['가로', '왼쪽 세로', '오른쪽 세로'] : ['◀ 원래 방향', '반대 방향 ▶'];
      up += `<div class="actions">${dirs.map((t, i) => `<button class="btn${(b.dir ?? 0) === i ? ' primary' : ''}" data-turn="${i}" aria-pressed="${(b.dir ?? 0) === i}">${t}</button>`).join('')}</div>`;
    }
    return `<div class="sheet-head">${art(b.type, b.state === 'building' ? 1 : lookOf(b.level), b.state !== 'building' && flipOf(b.type, b.dir))}<h3>${d.name}${upgradable(b.type) ? ` <small>레벨 ${b.level}</small>` : ''}</h3><button class="icon-btn" data-close aria-label="닫기">✕</button></div>
      <div class="b-info">${lines.join('')}</div>${up}
      <div class="actions"><button class="btn" data-move="${b.id}">옮기기</button><button class="btn" data-store="${b.id}" ${canStore ? '' : 'disabled'}>보관</button></div>`;
  }

  /** 시간에 따라 바뀌는 글자만 고친다 (버튼을 누르는 도중에 판 전체를 다시 그리지 않게) */
  function tickSheet() {
    if (sheet?.kind === 'requests') {
      // 새 부탁까지 남은 시간. 다 됐으면 서버에 묻는다 (새 부탁은 서버가 만든다)
      let due = false;
      for (const q of state.requests) {
        const el = sheetEl.querySelector(`[data-live="wait-${q.slot}"]`);
        if (!el) continue;
        const left = q.readyAt - api.now();
        el.textContent = left > 0 ? `${duration(left / 1000)} 뒤에 와요` : '곧 와요';
        if (left <= 0) due = true;
      }
      if (due && Date.now() - askedAt > 3000) {
        askedAt = Date.now();
        void reload();
      }
      return;
    }
    if (sheet?.kind === 'events') return tickEvents();
    if (sheet?.kind !== 'building') return;
    const b = state.buildings.find((v) => v.id === (sheet as { id: string }).id);
    if (!b) return;
    const now = api.now();
    const st = sheetEl.querySelector('[data-live="stored"]');
    if (st) {
      // 분모는 보통 최대(최대 시간 분량). 잔치·적어 둔 양으로 그보다 많이 쌓였을 때만 여유분까지 넣은 최대를 보인다
      const n = stored(state, b, now);
      const max = normalMax(state, b);
      st.textContent = `${num(n)} / ${num(n > max ? storedMax(state, b) : max)}${isFull(state, b, now) ? ' · 가득' : ''}`;
    }
    // 낚시 기력 (163): 차는 대로 숫자 · 다음까지 남은 시간 · 버튼
    const fn = sheetEl.querySelector('[data-live="fishn"]');
    if (fn) {
      const e = fishEnergy(state, now);
      fn.textContent = `${e.n} / ${e.max}`;
      const nx = sheetEl.querySelector('[data-live="fishnext"]');
      if (nx) nx.textContent = e.next > 0 ? `· 다음 1까지 ${duration((e.next - now) / 1000)}` : '';
      const go = sheetEl.querySelector<HTMLButtonElement>('[data-fish]');
      if (go && !busy.has('fish')) go.disabled = !state.admin && e.n < 1;
    }
    const rp = sheetEl.querySelector('[data-live="ripe"]');
    if (rp) rp.textContent = isRipe(b, now) ? '다 익었어요!' : `${duration((ripeAt(b) - now) / 1000)} 뒤에 익어요`;
    const fe = sheetEl.querySelector('[data-live="feast"]');
    if (fe) {
      // 잔치가 끝나면 판을 다시 그려 [잔치 열기] 를 보인다
      if (state.profile.feastUntil <= now) return paintSheet();
      fe.textContent = `${duration((state.profile.feastUntil - now) / 1000)} 남았어요`;
    }
    const left = sheetEl.querySelector('[data-live="left"]');
    if (left && b.finishAt !== null) left.textContent = `${b.state === 'building' ? '짓는 중' : `레벨 ${b.level + 1}로 올리는 중`} · ${b.finishAt > now ? `${duration((b.finishAt - now) / 1000)} 남음` : '곧 끝나요'}`;
    const job = sheetEl.querySelector('[data-live="job"]');
    if (job && b.finishAt !== null) {
      const rc = recipeAt(b)!;
      const out = recipesOf(b.type).length > 1 ? rc.name : RES_NAME[rc.out];
      job.textContent = b.finishAt > now ? `${out} ${b.jobN}개 만드는 중 · ${duration((b.finishAt - now) / 1000)} 남음` : `${out} ${b.jobN}개가 다 됐어요! 건물 위의 방울을 눌러 거두세요`;
    }
  }

  // 업그레이드 '숯으로 내기' (163)
  wrap.addEventListener('change', (e) => {
    const el = e.target as HTMLInputElement;
    if (el.dataset.feastopt === 'fish') feastFish = el.checked;
    else if (el.dataset.feastopt === 'table') feastTable = el.checked;
    else if (el.dataset.coal !== undefined) useCoal = el.checked;
    else return;
    paintSheet();
  });
  wrap.addEventListener('click', (e) => {
    const el = e.target as HTMLElement;
    if (el === wrap || el.closest('[data-close]')) {
      sfx('click');
      return openSheet(null);
    }
    const bt = el.closest('button') as HTMLButtonElement | null;
    if (!bt || bt.disabled) return;
    const d = bt.dataset;
    if (d.rtab) {
      sfx('click');
      sheetEl.scrollTop = 0;
      if (d.rtab === 'news') openNews();
      else if (d.rtab === 'praise') openPraises();
      else if (ranking) openSheet({ kind: 'ranking' });
      else openRanking();
    } else if (d.tab) {
      sfx('click');
      sheetEl.scrollTop = 0;
      openSheet({ kind: 'build', tab: d.tab as Tab });
    } else if (d.build) {
      sfx('click');
      startPlacing(d.build as BuildingType, null);
    } else if (d.move || d.take) {
      sfx('click');
      const b = state.buildings.find((v) => v.id === (d.move ?? d.take));
      if (b) startPlacing(b.type, b.id);
    } else if (d.upgrade) {
      const id = d.upgrade;
      void askLoss(id, '그래도 올리기').then((yes) => yes && sheetAct(bt, () => api.upgrade(id, useCoal && charcoalFor(state, state.buildings.find((v) => v.id === id)!) > 0), (s) => {
        sfx('villBuild');
        apply(s);
      }));
    } else if (d.turn && sheet?.kind === 'building') {
      const id = sheet.id;
      const dir = Number(d.turn) as 0 | 1 | 2;
      if ((state.buildings.find((v) => v.id === id)?.dir ?? 0) === dir) return;
      void sheetAct(bt, () => api.turn(id, dir), (s) => {
        sfx('click');
        apply(s);
      });
    } else if (d.store) {
      const id = d.store;
      void askLoss(id, '그래도 보관하기').then((yes) => yes && sheetAct(bt, () => api.store(id), (s) => {
        sfx('chip');
        toast('보관함에 넣었어요 ([짓기] → 보관함에서 다시 놓을 수 있어요)', 2600);
        apply(s);
      }));
    } else if (d.recipe) {
      sfx('click');
      craftPick = d.recipe;
      craftN = 0;
      paintSheet();
    } else if (d.step) {
      sfx('click');
      craftN = d.step === 'max' ? 9999 : craftN + Number(d.step);
      paintSheet();
    } else if (d.craft) {
      const id = d.craft;
      const n = craftN;
      const rc = state.buildings.find((v) => v.id === id);
      const pick = rc && recipesOf(rc.type).length > 1 ? recipeOf(rc.type, craftPick ?? rc.recipe)!.id : undefined;
      sheetAct(bt, () => api.craft(id, n, pick), (s) => {
        sfx('villBuild');
        apply(s);
      });
    } else if (d.sell) {
      const res = d.sell;
      const n = Number(d.n);
      sheetAct(bt, () => api.sell(res, n), (r) => {
        sfx('coin');
        toast(`${RES_NAME[res as ResId]} ${num(n)}개를 팔아 엽전 ${num(r.sold)}닢을 받았어요`);
        apply(r.state);
      });
    } else if (d.visit) {
      sfx('click');
      startVisit(d.visit);
    } else if (d.assign || d.rest) {
      const [rid, bid] = d.assign ? d.assign.split(':') : [d.rest!, null];
      sheetAct(bt, () => api.assign(rid, bid), (s) => {
        sfx('chip');
        const def = RESIDENT[rid as ResidentId];
        const at = bid ? s.buildings.find((v) => v.id === bid) : null;
        toast(at ? `${def.nick}${josa(def.nick, '이', '가')} ${BUILDING[at.type].name}에서 일해요 (${def.skill.replace('{n}', String(bonusOf(def.id, affLevel(residentOf(s, def.id)?.affinity ?? 0))))})` : `${def.nick}${josa(def.nick, '이', '가')} 쉬어요`, 2800);
        apply(s);
      });
    } else if (d.done) {
      const slot = Number(d.done);
      const q = state.requests.find((v) => v.slot === slot);
      sheetAct(bt, () => api.requestDone(slot), (r) => {
        sfx('villRequest');
        if (q?.resident) {
          toast(`${RESIDENT[q.resident].nick}: 고마워요! 엽전 ${num(q.coin)}닢 · 경험치 ${num(q.exp)}`, 2600);
          scene?.say(q.resident, '고마워요! ♥');
          scene?.cheer(q.resident);
        }
        apply(r.state);
      });
    } else if (d.skip) {
      const slot = Number(d.skip);
      sheetAct(bt, () => api.requestSkip(slot), (s) => {
        sfx('click');
        apply(s);
      });
    } else if (d.daily) {
      const slot = Number(d.daily);
      sheetAct(bt, () => api.dailyClaim(slot), (s) => {
        sfx('win');
        toast(slot === 3 ? '오늘의 할 일을 모두 끝냈어요! 추가 보상을 받았어요' : '보상을 받았어요');
        if (slot === 3) confetti();
        apply(s);
      });
    } else if (d.expand !== undefined) {
      sheetAct(bt, () => api.expand(), (s) => {
        sfx('win');
        const size = LAND_SIZES[s.profile.landStage];
        toast(`땅이 ${size}×${size} 칸으로 넓어졌어요!`, 2600);
        confetti();
        openSheet(null);
        apply(s);
      });
    } else if (d.buycat !== undefined) {
      // 고양이 열기 (071 buy_character): 한 번 더 묻고 산다. 조건 · 해피코인은 서버가 다시 본다
      void ask('야옹이 데려오기', `해피코인 <b>${CAT_PRICE}개</b>로 <b>야옹이</b>(13번째 주민)를 마을에 데려와요.<br/>빈 주민 집이 있으면 바로 이사 오고, 주민 집을 한 채 더 지을 수 있어요`, `해피코인 ${CAT_PRICE}개 쓰기`).then(
        (yes) => yes && sheetAct(bt, () => api.buyCat(), (r) => {
          const res = r.result;
          if (res.ok || res.reason === 'owned') {
            sfx('win');
            toast(res.ok ? `야옹이를 데려왔어요! 남은 해피코인 ${num(res.siaCoins ?? 0)}개` : '이미 데려왔어요', 3000);
          } else {
            sfx('click');
            toast(
              res.reason === 'condition' ? `땅을 ${CAT_LAND_STAGE}단계까지 넓히면 열 수 있어요 · 지금 ${res.have ?? 0}단계`
              : res.reason === 'coin' ? `해피코인이 모자라요 (${num(res.siaCoins ?? 0)} / ${CAT_PRICE})`
              : res.reason === 'login' ? '로그인이 필요해요. 다시 로그인한 뒤 열어 주세요'
              : res.reason === 'network' ? '연결이 불안정해 데려왔는지 확인하지 못했어요. 잠시 뒤 마을을 다시 읽어 볼게요 (다시 눌러도 해피코인이 두 번 빠지지 않아요)'
              : '야옹이를 데려오지 못했어요. 해피코인은 그대로예요. 잠시 후 다시 시도해 주세요',
              res.reason === 'network' ? 4200 : 2800,
            );
          }
          if (r.state) apply(r.state);
          else void reload();
          // 답을 못 받은 경우: 서버가 늦게 처리했을 수 있으니 조금 뒤 한 번 더 읽어 산 것을 반영한다
          if (res.reason === 'network') setTimeout(() => void reload(), 5000);
        }),
      );
    } else if (d.showcase !== undefined) {
      // 관리자만 (서버도 관리자가 아니면 'not admin' 으로 거절한다)
      void ask('전시 마을로 꾸미기', '마을을 <b>최종 모습</b>(모든 땅 · 모든 건물 최고 레벨 · 장식물 · 선물 · 기념물)으로 바꿔요.<br/>지금 마을의 건물 · 주민 · 부탁은 모두 사라지고 되돌릴 수 없어요', '꾸미기').then(
        (yes) => yes && sheetAct(bt, () => api.adminSetState(makeShowcase(api.now())), (s) => {
          sfx('win');
          toast('전시 마을로 꾸몄어요!', 2600);
          openSheet(null);
          apply(s);
        }),
      );
    } else if (d.fish) {
      sfx('click');
      startFishing(d.fish);
    } else if (d.feast !== undefined) {
      sheetAct(bt, () => api.feast(d.feast!.includes('f'), d.feast!.includes('t')), (s) => {
        sfx('win');
        toast('잔치가 열렸어요! 하루 동안 마을 전체 생산이 늘어나요', 2800);
        confetti();
        apply(s);
      });
    } else if (d.soon !== undefined) {
      sfx('click');
      toast('준비 중이에요');
    } else eventClick(bt, d);
  });

  // ───────────────────────── 마을 일 (2026-12-15: 손님 · 지키기 · 탐험 · 이야기 · 축제) ─────────────────────────

  const ev: EventsView = { tripTo: 'hill', crew: [], fest: null, festFailed: false, festN: 10 };
  function openEvents(tab?: EventTab) {
    const todo = eventsTodo(state, api.now());
    // 기다리는 일이 있는 탭부터
    const t = tab ?? (['guest', 'trip', 'story'] as const).find((k) => todo[k] > 0) ?? 'guard';
    openSheet({ kind: 'events', tab: t });
    if (t !== 'fest' || state.profile.level < FUN.fest_level) return;
    ev.festFailed = false;
    void api.festLook().then((f) => void (ev.fest = f), () => void (ev.festFailed = !ev.fest)).then(() => {
      if (sheet?.kind === 'events') paintSheet();
    });
  }
  /** 흐르는 시간 (손님이 떠나거나 탐험이 끝나면 다시 읽어 판을 그린다) */
  function tickEvents() {
    const f = state.profile.fun;
    const now = api.now();
    let over = false;
    for (const [key, until, tail] of [['guestleft', f.guest?.until ?? 0, ''], ['guestnext', f.guestNext, ''], ['guard', f.guardUntil, ''], ['trip', f.trip?.until ?? 0, ' 남았어요']] as const) {
      const el = sheetEl.querySelector(`[data-live="${key}"]`);
      if (!el) continue;
      if (until > now) el.textContent = duration((until - now) / 1000) + tail;
      else over = true;
    }
    const fill = sheetEl.querySelector<HTMLElement>('[data-live="tripbar"]');
    if (fill && f.trip) fill.style.width = `${Math.min(100, ((now - f.trip.from) / Math.max(1, f.trip.until - f.trip.from)) * 100)}%`;
    if (!over || Date.now() - askedAt < 3000) return;
    askedAt = Date.now();
    void reload();
  }
  /** 마을 일 하나를 보내고, 받은 것을 알린다 */
  function funAct(bt: HTMLButtonElement, name: FunAction, args: unknown[], done: (g: Gain, out: Record<string, unknown>) => void) {
    sheetAct(bt, () => api.fun(name, args), (r) => {
      if (r.out.fest) ev.fest = cleanFest(r.out.fest);
      holdLevel = true;
      apply(r.state);
      done(cleanGain(r.out.gain), r.out);
      holdLevel = false;
      flushLevel();
    }, 'fun');
  }
  /** 글 창 하나 (손님의 인사 · 이야기 · 탐험 결과 · 습격 결과). 바깥을 누르면 첫 버튼 */
  function tell(title: string, html: string, buttons: [string, (() => void) | null][] = [['좋아요', null]]) {
    stage.querySelector('.dim')?.remove();
    const dim = document.createElement('div');
    dim.className = 'dim';
    dim.innerHTML = `<div class="dialog ev-dialog" role="dialog" aria-modal="true" aria-label="${esc(title)}"><h3>${esc(title)}</h3>${html}
      <div class="actions">${buttons.map(([label], i) => `<button class="btn ${i === buttons.length - 1 ? 'primary' : ''}" data-i="${i}">${esc(label)}</button>`).join('')}</div></div>`;
    dim.addEventListener('click', (e) => {
      const el = e.target as HTMLElement;
      const b = el.closest<HTMLButtonElement>('[data-i]');
      if (!b && el !== dim) return;
      sfx('click');
      dim.remove();
      buttons[b ? Number(b.dataset.i) : 0][1]?.();
      flushLevel();
    });
    stage.append(dim);
  }
  /** 마을 일 판의 버튼 (events.ts 의 data-…) */
  function eventClick(bt: HTMLButtonElement, d: DOMStringMap) {
    if (d.etab) {
      sfx('click');
      sheetEl.scrollTop = 0;
      openEvents(d.etab as EventTab);
    } else if (d.guest) {
      const g = state.profile.fun.guest;
      if (!g) return;
      const name = GUEST[g.id].name;
      const pick = Number(d.guest);
      funAct(bt, 'guest_pick', [pick, g.id], (got, out) => {
        if (pick === 2) return toast(`${name}: 다음에 또 들를게요!`);
        sfx('villRequest');
        const say = String((out.gain as { say?: unknown } | undefined)?.say ?? '');
        tell(name, `<div class="ev-story"><img class="ev-who" src="${artUrl(`guest-${g.id}`)}" alt="" onerror="this.remove()" /><p>${esc(say)}</p></div>${gainHtml(got)}`);
      });
    } else if (d.guard !== undefined) {
      funAct(bt, 'guard_on', [], () => {
        sfx('villRequest');
        toast('멍뭉이: 멍! 이제부터 저한테 맡기세요!', 2800);
        scene?.say('dog', '멍! 내가 지킬게!');
      });
    } else if (d.trip) {
      sfx('click');
      ev.tripTo = d.trip;
      paintSheet();
    } else if (d.crew) {
      const id = d.crew as ResidentId;
      sfx('click');
      if (ev.crew.includes(id)) ev.crew = ev.crew.filter((x) => x !== id);
      else if (ev.crew.length < FUN.trip_crew) ev.crew = [...ev.crew, id];
      else toast(`${FUN.trip_crew}명까지 갈 수 있어요`);
      paintSheet();
    } else if (d.tripgo !== undefined) {
      funAct(bt, 'trip_go', [ev.tripTo, ev.crew], () => {
        sfx('villWelcome');
        toast('다녀올게요! 좋은 걸 찾아올게요 🎒', 2800);
        ev.crew = [];
      });
    } else if (d.tripback !== undefined) {
      const crew = state.profile.fun.trip?.crew ?? [];
      const lost = tripLost(state);
      const back = () => funAct(bt, 'trip_back', [], (got) => {
        sfx('villDone');
        tell('탐험에서 돌아왔어요', `<div class="ev-crew">${crew.map((id) => face(id)).join('')}</div>${gainHtml(got)}`);
        for (const id of crew) scene?.cheer(id);
      });
      if (lost.length === 0) back();
      else void ask('창고가 가득해요', `가져온 ${lost.map((x) => `${RES_NAME[x.res]} ${num(x.n)}개`).join(' · ')}는 들어갈 자리가 없어 버려져요. 창고를 비우고 맞이해도 돼요`, '그래도 맞이하기').then((yes) => yes && back());
    } else if (d.story) {
      const x = STORIES.find((v) => v.id === d.story);
      if (!x) return;
      sfx('click');
      tell(x.title, storyHtml(x));
      if (!state.profile.fun.stories.includes(x.id)) funAct(bt, 'story_read', [x.id], (got) => toast(`새 이야기를 들었어요 · ${gainText(got)}`, 2800));
    } else if (d.quarrel) {
      const q = state.profile.fun.quarrel;
      if (!q) return;
      const how = d.quarrel as 'a' | 'b' | 'cake';
      funAct(bt, 'quarrel_end', [how, q.a, q.b], (got) => {
        sfx('villRequest');
        const [a, b] = [RESIDENT[q.a].nick, RESIDENT[q.b].nick];
        toast(how === 'cake' ? `${a}${josa(a, '과', '와')} ${b}${josa(b, '이', '가')} 떡을 나눠 먹고 화해했어요 · ${gainText(got)}` : `${RESIDENT[q[how]].nick}: 역시 내 편이야! · ${gainText(got)}`, 3000);
        for (const id of how === 'cake' ? [q.a, q.b] : [q[how]]) scene?.cheer(id);
      });
    } else if (d.festn) {
      sfx('click');
      const max = festMax(state, api.now());
      ev.festN = Math.max(0, Math.min(max, Math.min(ev.festN, max) + Number(d.festn)));
      paintSheet();
    } else if (d.festgive !== undefined) {
      funAct(bt, 'fest_give', [Math.min(ev.festN, festMax(state, api.now()))], (_g, out) => {
        sfx('villRequest');
        toast(`축제에 떡 ${num(Number(out.gave) || 0)}개를 냈어요! 🏮`, 2600);
      });
    } else if (d.festclaim) {
      funAct(bt, 'fest_claim', [d.festclaim], (got) => {
        sfx('win');
        tell('축제 보상', gainHtml(got));
      });
    } else if (d.raid !== undefined) {
      sfx('click');
      openRaid(siegeNext(state));
    }
  }

  // ───────────────────────── 요괴 습격: 자리 잡기 → 서버가 결과를 정함 → 같은 싸움을 다시 본다 ─────────────────────────

  let raidStage = 0;
  /** 싸움을 보내고 답을 기다리는 중 */
  let raidBusy = false;
  let raidEnd: (() => void) | null = null;
  const raidTop = $('#raidtop');
  const raidBar = $('#raidbar');
  const SIDE_NAME = ['위쪽', '오른쪽', '아래쪽', '왼쪽'];
  function openRaid(stageNo: number) {
    if (!scene || visiting || scene.placing) return;
    openSheet(null);
    raidStage = stageNo;
    for (const sel of ['.hud', '#menu', '#sound']) $(sel).classList.add('hidden');
    raidTop.classList.remove('hidden');
    raidBar.classList.remove('hidden');
    paintRaidTop();
    const posts = autoPosts(state, stageNo);
    paintRaidBar(posts);
    let hitAt = 0;
    scene.startRaid(stageNo, posts, {
      fightTick(v) {
        raidTop.querySelector<HTMLElement>('.exp i')!.style.width = `${(v.hall / v.max) * 100}%`;
        raidTop.querySelector('.exp span')!.textContent = `마을 회관 ${num(v.hall)} / ${num(v.max)}`;
        raidTop.querySelector('#raidleft')!.textContent = `요괴 ${v.left}`;
      },
      fightEnd: () => raidEnd?.(),
      hit(kind) {
        // 소리는 0.12초에 한 번까지
        const t = performance.now();
        if (t - hitAt < 120) return;
        hitAt = t;
        sfx(kind === 'die' ? 'villHarvest' : kind === 'hall' ? 'fold' : 'chip', { volume: 0.4 });
      },
    });
  }
  function closeRaid() {
    raidEnd = null;
    raidTop.classList.add('hidden');
    raidBar.classList.add('hidden');
    for (const sel of ['.hud', '#menu', '#sound']) $(sel).classList.remove('hidden');
    scene?.endRaid();
    scene?.fit();
    flushLevel();
  }
  function paintRaidTop(fight = false) {
    const sides = siegeSides(raidStage).map((i) => SIDE_NAME[i]).join(' · ');
    raidTop.innerHTML = `<span class="g-tx"><small>👹 요괴 습격 ${raidStage}단계</small>${fight ? '<span class="exp hall"><i></i><span></span></span>' : `<b>${sides}에서 와요</b>`}</span>
      <span class="g-side ev-steps">${fight ? '<i class="g-n" id="raidleft"></i>' : `<button class="btn small" data-stage="-1" ${raidStage <= 1 ? 'disabled' : ''} aria-label="앞 단계">◀</button><button class="btn small" data-stage="1" ${raidStage >= siegeNext(state) ? 'disabled' : ''} aria-label="다음 단계">▶</button>`}</span>`;
  }
  function paintRaidBar(posts: Post[], picked: ResidentId | null = null) {
    const d = picked ? HEROES[picked] : null;
    raidBar.innerHTML = `<p>${picked && d ? `<b>${RESIDENT[picked].nick}</b> ${d.say} <small>(세울 칸을 눌러요)</small>` : `주민을 누르고 세울 칸을 눌러요 <small>${posts.length} / ${siegeCrewMax(state)}명</small>`}</p>
      <div class="ev-pickers raid">${siegeReady(state).map((id) => `<button class="${posts.some((p) => p.id === id) ? 'on' : ''} ${picked === id ? 'sel' : ''}" data-hero="${id}" aria-label="${RESIDENT[id].nick}">${face(id)}<small>${ROLE_NAME[HEROES[id].role]}</small></button>`).join('')}</div>
      <div class="actions"><button class="btn" data-raidno ${raidBusy ? 'disabled' : ''}>나가기</button><button class="btn" data-raidauto ${raidBusy ? 'disabled' : ''}>알아서</button><button class="btn primary" data-raidgo ${posts.length && !raidBusy ? '' : 'disabled'}>막아라!</button></div>`;
  }
  raidTop.addEventListener('click', (e) => {
    const b = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-stage]');
    if (!b || b.disabled || raidBusy) return;
    sfx('click');
    openRaid(raidStage + Number(b.dataset.stage));
  });
  raidBar.addEventListener('click', (e) => {
    const b = (e.target as HTMLElement).closest<HTMLButtonElement>('button');
    const raid = scene?.raid;
    if (!b || b.disabled || !raid || raidBusy) return;
    const d = b.dataset;
    sfx('click');
    if (raid.fighting) {
      if (d.skip !== undefined) raid.skip();
      else if (d.fast !== undefined) {
        raid.speed = raid.speed === 1 ? 2 : 1;
        b.textContent = `빠르기 ×${raid.speed}`;
      }
      return;
    }
    if (d.raidno !== undefined) return closeRaid();
    if (d.raidgo !== undefined) return raidFight();
    if (d.raidauto !== undefined) {
      raid.posts = autoPosts(state, raidStage);
      raid.picked = null;
    } else if (d.hero) {
      const id = d.hero as ResidentId;
      // 고른 주민을 한 번 더 누르면 뺀다
      if (raid.picked === id) {
        raid.posts = raid.posts.filter((p) => p.id !== id);
        raid.picked = null;
      } else if (raid.posts.some((p) => p.id === id) || raid.posts.length < siegeCrewMax(state)) raid.picked = id;
      else toast(`${siegeCrewMax(state)}명까지 싸울 수 있어요. 세워 둔 주민을 두 번 눌러 빼 주세요`);
    }
    raid.paintPosts();
    paintRaidBar(raid.posts, raid.picked);
  });
  function raidFight() {
    const raid = scene?.raid;
    if (!raid) return;
    raidBusy = true;
    raid.picked = null;
    raid.paintPosts();
    paintRaidBar(raid.posts);
    void act(() => api.fun('siege_fight', [raidStage, raid.posts.map((p) => [p.id, p.x, p.y])]), (r) => {
      const raw = r.out.gain as SiegeResult;
      const got = cleanGain(raw);
      paintRaidTop(true);
      raidBar.innerHTML = '<div class="actions"><button class="btn" data-skip>건너뛰기</button><button class="btn primary" data-fast>빠르기 ×1</button></div>';
      raidEnd = () => {
        raidEnd = null;
        sfx(raw.win ? 'win' : 'fold');
        apply(r.state);
        const next = siegeNext(state);
        const last = raw.stage >= FUN.siege_stages;
        tell(raw.win ? `${raw.stage}단계를 막았어요! 🎉` : '이번엔 졌어요', raidEndHtml({ ...got, win: raw.win, paid: raw.paid }, raid.down), [
          ['마을로', closeRaid],
          [raw.win ? (last ? '한 번 더' : `${next}단계 막기`) : '다시 막기', () => openRaid(raw.win ? next : raw.stage)],
        ]);
      };
      // 서버가 싸운 그때의 마을로 다시 돌린다 (전리품 경험치로 레벨이 올랐어도 같은 싸움이 되게 그때의 레벨 lv 를 넣는다)
      raid.start({ ...siegeSetup(r.state, raw.stage, raid.posts, raw.seed), level: raw.lv });
    }, false, true, 'fun').finally(() => {
      raidBusy = false;
      if (scene?.raid === raid && !raid.fighting) paintRaidBar(raid.posts);
    });
  }

  // ───────────────────────── 놓을 자리 고르기 ─────────────────────────

  const bar = $('#placebar');
  function startPlacing(type: BuildingType, movingId: string | null) {
    openSheet(null);
    const kept = movingId !== null && state.buildings.find((b) => b.id === movingId)?.state === 'stored';
    $('#placetx').innerHTML = `<b>${BUILDING[type].name}</b> ${movingId && !kept ? '옮길' : '놓을'} 칸을 눌러 주세요 <small>(끌어서 옮길 수도 있어요)</small>`;
    bar.classList.remove('hidden');
    $('#menu').classList.add('hidden');
    $('#sound').classList.add('hidden');
    scene?.startPlacing(type, movingId);
  }
  function stopPlacing() {
    bar.classList.add('hidden');
    $('#menu').classList.remove('hidden');
    $('#sound').classList.remove('hidden');
    scene?.stopPlacing();
  }
  $('#placeno').addEventListener('click', () => {
    sfx('click');
    stopPlacing();
  });
  $<HTMLButtonElement>('#placeok').addEventListener('click', () => {
    const p = scene?.placing;
    if (!p) return;
    if (!p.ok) {
      toast('여기에는 놓을 수 없어요');
      return;
    }
    const { type, movingId, x, y } = p;
    const kept = movingId !== null && state.buildings.find((b) => b.id === movingId)?.state === 'stored';
    const ok = $<HTMLButtonElement>('#placeok');
    ok.disabled = true;
    void act(
      () => (movingId ? (kept ? api.place(movingId, x, y) : api.move(movingId, x, y)) : api.build(type, x, y).then((r) => r.state)),
      (s) => {
        sfx(movingId ? 'chip' : 'villBuild');
        stopPlacing();
        apply(s);
        // 길은 이어서 놓는다 (더 놓을 수 있고 값이 있으면)
        if (!movingId && BUILDING[type].kind === 'road' && canHaveMore(s, type) && canPay(s.profile, payOf(s, nextCost(s, type)))) startPlacing(type, null);
      },
    ).finally(() => (ok.disabled = false));
  });

  // ───────────────────────── 메뉴 · 목표 ─────────────────────────

  $('#menu').addEventListener('click', (e) => {
    const b = (e.target as HTMLElement).closest('button');
    // 구경 중 · 자리 고르는 중에는 메뉴가 숨어 있다
    if (!b || visiting || scene?.placing) return;
    sfx('click');
    if (b.dataset.m === 'build') openSheet({ kind: 'build', tab: 'main' });
    else if (b.dataset.m === 'residents') openSheet({ kind: 'residents' });
    else if (b.dataset.m === 'requests') openSheet({ kind: 'requests' });
    // 랭킹 버튼에 새 칭찬 배지가 떠 있으면 받은 칭찬 탭을 연다 (배지를 보고 눌렀는데 순위만 보이지 않게)
    else if (b.dataset.m === 'ranking') (!noteOff && praiseNotice(inbox) ? openPraises : openRanking)();
    else if (b.dataset.m === 'monuments') openMonuments();
    else if (b.dataset.m === 'events') openEvents();
    else toast('준비 중이에요');
  });

  /** [보상 받기]를 보내고 답을 기다리는 중 (연타 막기) */
  let goalBusy = false;
  $('#goal').addEventListener('click', () => {
    const g = goalStatus(state);
    // 자리 고르는 중에는 판이 자리 고르기 막대 위에 열리지 않게 (메뉴 · 칭찬 알림과 같이)
    if (!g || visiting || goalBusy || scene?.placing) return;
    if (!g.done) {
      sfx('click');
      // 처음 온 사람이 무엇을 눌러야 하는지: 그 일을 하는 곳(짓기 목록의 그 건물 줄 · 건물 판 · 부탁 · 주민)을 열고 한 줄 도움말 (첫 3분 검토 12-10)
      const h = goalHint(state, g.def, api.now(), duration);
      if (h.go.to === 'build') {
        openSheet({ kind: 'build', tab: h.go.tab });
        if (h.go.focus) focusRow(h.go.focus);
      } else if (h.go.to === 'building') openSheet({ kind: 'building', id: h.go.id });
      else if (h.go.to === 'requests') openSheet({ kind: 'requests' });
      else if (h.go.to === 'residents') openSheet({ kind: 'residents' });
      toast(h.tip, 3200);
      return;
    }
    goalBusy = true;
    $('#goal').classList.add('busy');
    void act(() => api.claimGoal(), (s) => {
      sfx('villRequest');
      toast('목표 달성! 보상을 받았어요');
      confetti(36);
      bump($('#goal'), 'fx-pop');
      apply(s);
    }).finally(() => {
      goalBusy = false;
      $('#goal').classList.remove('busy');
    });
  });

  // ───────────────────────── 레벨업 ─────────────────────────

  /** 받은 것을 알리는 창이 뜨기 전에 레벨업 창이 먼저 뜨지 않게 */
  let holdLevel = false;
  /** 미뤄 둔 레벨업 창을 연다 (아직 때가 아니면 levelUp 이 다시 미룬다) */
  function flushLevel() {
    const lv = levelWait;
    levelWait = null;
    if (lv) levelUp(lv.from, lv.to);
  }
  function levelUp(from: number, to: number) {
    // 낚시 중이면 낚시 창을 닫은 뒤에 (두 번 오르면 처음 레벨부터 한 번에)
    // 습격의 결과 창도 마찬가지 (마을로 돌아온 뒤에)
    if (fishing || holdLevel || scene?.raid || stage.querySelector('.ev-dialog')) {
      levelWait = { from: Math.min(levelWait?.from ?? from, from), to: Math.max(levelWait?.to ?? to, to) };
      return;
    }
    sfx('villLevel');
    const opened: string[] = [];
    for (const d of BUILDINGS) {
      if (isReward(d.id)) continue;
      const more = maxCount(d.id, to) - maxCount(d.id, from);
      if (more <= 0) continue;
      if (maxCount(d.id, from) === 0) opened.push(`<li><b>${d.kind === 'main' ? '새 건물' : d.kind === 'special' ? '특별 건물' : '새 장식'}</b> ${d.name}</li>`);
      else opened.push(`<li>${d.name} +${more}${d.kind === 'deco' || d.kind === 'road' ? '개' : '채'}</li>`);
    }
    HALL_NEED.forEach((l, i) => {
      if (l > from && l <= to) opened.push(`<li>마을 회관 레벨 ${i + 2}</li>`);
    });
    for (const d of RESIDENTS) if (d.level > from && d.level <= to) opened.push(`<li><b>새 주민</b> ${d.nick} <small>(빈 주민 집이 있으면 이사 와요)</small></li>`);
    LAND_NEED.forEach((l, land) => {
      if (l > from && l <= to && land >= state.profile.landStage) opened.push(`<li>땅 넓히기 ${LAND_SIZES[land + 1]}×${LAND_SIZES[land + 1]} (해피코인)</li>`);
    });
    stage.querySelector('.dim')?.remove();
    const dim = document.createElement('div');
    dim.className = 'dim';
    dim.innerHTML = `<div class="dialog levelup" role="dialog" aria-modal="true">
      <div class="burst"><img src="${zodiacFull(GUIDE)}" alt="" /></div>
      <h3>마을 레벨 ${to}!</h3>
      ${opened.length ? `<p class="soft">이제 할 수 있어요</p><ul>${opened.join('')}</ul>` : '<p class="soft">마을이 한층 커졌어요</p>'}
      <div class="actions"><button class="btn primary" data-close>좋아요</button></div>
    </div>`;
    dim.addEventListener('click', (e) => {
      const el = e.target as HTMLElement;
      if (el === dim || el.closest('[data-close]')) {
        sfx('click');
        dim.remove();
      }
    });
    stage.append(dim);
  }

  // ───────────────────────── Phaser ─────────────────────────

  /** 지금 한국 시각 (서버 시각). 테스트 모드는 ?hour=21 로 정할 수 있다 */
  const hourParam = LOCAL_MODE ? new URLSearchParams(location.search).get('hour') : null;
  function hourNow(): number {
    return hourParam !== null && Number.isFinite(Number(hourParam)) ? Number(hourParam) : kstHour(api.now());
  }

  const hooks: SceneHooks = {
    state: () => viewState ?? state,
    now: () => api.now(),
    hour: hourNow,
    tapBuilding(id) {
      sfx('click');
      if (viewState) {
        // 구경 중: 보기만 한다
        const b = viewState.buildings.find((v) => v.id === id);
        if (b) toast(`${BUILDING[b.type].name}${upgradable(b.type) ? ` · 레벨 ${b.level}` : ''}`);
        return;
      }
      openSheet({ kind: 'building', id });
    },
    tapGround() {
      if (sheet) openSheet(null);
    },
    tapGuest() {
      if (visiting) return;
      sfx('click');
      openEvents('guest');
    },
    tapPost(x, y) {
      const raid = scene?.raid;
      if (!raid || raid.fighting || raidBusy) return;
      const at = raid.posts.find((p) => p.x === x && p.y === y);
      const id = raid.picked;
      if (at) raid.picked = at.id === id ? null : at.id;
      else if (!id) return;
      else if (!postOk(state, x, y)) return toast('여기에는 세울 수 없어요');
      else {
        raid.posts = [...raid.posts.filter((p) => p.id !== id), { id, x, y }];
        raid.picked = null;
      }
      sfx('chip');
      raid.paintPosts();
      paintRaidBar(raid.posts, raid.picked);
    },
    tapResident(id) {
      sfx('click');
      if (viewState) return scene?.say(id, RESIDENT[id].lines[Math.floor(Math.random() * RESIDENT[id].lines.length)]);
      const q = state.profile.fun.quarrel;
      if (q && q.until > api.now() && (q.a === id || q.b === id)) return openEvents('story');
      // 부탁이 있으면 부탁을 보여 주고, 없으면 한마디
      if (state.requests.some((q) => q.state === 'open' && q.resident === id)) return openSheet({ kind: 'requests' });
      const d = RESIDENT[id];
      const at = workplace(state, id);
      const lines = at ? [...d.lines, `${BUILDING[at.type].name} 일, 잘되고 있어요!`] : d.lines;
      scene?.say(id, lines[Math.floor(Math.random() * lines.length)]);
    },
    harvest(id) {
      // 구경 중: 방울은 [서리] (163)
      if (visiting) return doSeori(id);
      const b = state.buildings.find((v) => v.id === id);
      const o = b ? lossOf(b, true) : null;
      if (o) planned.set(id, { res: o.res, n: o.have });
      batch.push(id);
      sfx('chip');
      if (gate !== 'none') return;
      if (o && o.lost > 0) {
        // 처음 넘치는 건물: 앞서 모은 것은 보내고, 이것부터는 손을 뗄 때 묻는다
        const before = batch.slice(0, -1);
        batch = before;
        flushHarvest();
        batch = [id];
        gate = 'ask';
        return;
      }
      // 손을 떼지 않고 오래 끌어도 0.6초마다 보낸다
      batchTimer ??= setTimeout(flushHarvest, 600);
    },
    harvestEnd() {
      if (gate === 'asking') return;
      if (gate === 'none') return flushHarvest();
      gate = 'asking';
      const ids = batch;
      const lost = batchLoss(ids);
      const names = [...new Set(ids.map((x) => planned.get(x)?.res).filter((r): r is ResId => !!r && CAPPED.includes(r)))].map((r) => RES_NAME[r]).join(' · ');
      void ask('창고가 가득해요', `${names} 창고가 가득해서 <b>${num(lost)}개</b>는 버려져요. 그래도 거둘까요?`, '그래도 거두기').then((yes) => {
        gate = 'none';
        if (yes) return flushHarvest();
        const back = batch;
        batch = [];
        for (const x of back) planned.delete(x);
        scene?.harvested(back, {});
      });
    },
    placeChanged(p) {
      $('#placeok').classList.toggle('off', !p.ok);
    },
    due: () => void (visiting ? null : reload()),
    insets() {
      // 땅 위를 덮는 위 HUD(구경 중이면 구경 표시) 아래 끝과 아래 메뉴(구경 중이면 구경 버튼) 위 끝. 하나라도 못 재면 null
      const f = fieldEl.getBoundingClientRect();
      if (f.height < 1) return null;
      const box = (sel: string) => {
        const el = $(sel);
        if (!el || el.classList.contains('hidden')) return null;
        const r = el.getBoundingClientRect();
        return r.height > 0 ? r : null;
      };
      const topEl = box('.hud') ?? box('#visittop') ?? box('#raidtop');
      const botEl = box('#menu') ?? box('#visitbar') ?? box('#raidbar');
      if (!topEl || !botEl) return null;
      return { top: Math.max(0, topEl.bottom - f.top) / f.height, bottom: Math.max(0, f.bottom - botEl.top) / f.height };
    },
  };

  // 그림 불러오는 중 표시 (마을 땅 자리). 그림은 main.ts 가 로그인 · 마을 읽기 동안 미리 받기 시작했다 (art-files.ts)
  /** Phaser 를 띄운 뒤 장면이 다 될 때까지 기다리는 상한 (미리 받기 15초 뒤 장면이 남은 그림을 받는 몫까지) */
  const BOOT_WAIT_MS = 60000;
  let loadingEl: HTMLElement | null = document.createElement('div');
  loadingEl.className = 'field-loading';
  loadingEl.innerHTML = '<div class="spinner"></div><p>마을 그림 불러오는 중… <b>0%</b></p>';
  fieldEl.appendChild(loadingEl);
  // 장면이 생기기 전에는 아래 메뉴 · 목표 · 칭찬 알림을 누를 수 없다 (짓기 · 구경은 장면이 있어야 한다). ← HAPPY WORLD · ⚙️ 는 그대로
  root.classList.add('booting');
  /** 장면이 다 만들어지면 할 일 (?visit= 구경 등) */
  const afterReady: (() => void)[] = [];
  const ready = () => {
    releaseArt();
    loadingEl?.remove();
    loadingEl = null;
    root.classList.remove('booting');
    for (const f of afterReady.splice(0)) f();
  };
  const showLoading = (p: number) => {
    const b = loadingEl?.querySelector('b');
    if (b) b.textContent = `${Math.floor(Math.max(0, Math.min(1, p)) * 100)}%`;
  };
  // 장면을 띄우기 전에는 이 마을을 그릴 그림만 받는다 (땅 · 자연물 · 서 있는 건물의 지금 모습). 마을에 없는 건물(기념물 · 다른 모습 등)은 장면이 뜬 뒤 뒤에서
  const firstArt = artKeysFor(first.buildings);
  prefetchArt(firstArt);
  let urls: ReadonlyMap<string, string> | undefined;
  /** 미리 받은 몫 (0 ~ 1): 장면이 나머지를 받는 진행은 그 뒤에 잇는다 */
  let got = 0;
  const size = () => ({ w: Math.max(120, fieldEl.clientWidth), h: Math.max(120, fieldEl.clientHeight) });
  /** 장면을 못 만들면(오래된 기기 · 그림 처리 오류 · 끝나지 않는 그림 요청) 표시를 걷고 다시 시도를 보인다 */
  const bootFailed = () => {
    if (!loadingEl) return;
    loadingEl.innerHTML = '<p>마을을 그리지 못했어요.<br/><button class="btn primary" id="reboot">다시 시도</button></p>';
    loadingEl.classList.add('failed');
    loadingEl.querySelector('#reboot')?.addEventListener('click', () => location.reload());
  };
  const boot = () => {
    // 그림을 기다리는 사이 화면이 실패 화면으로 바뀌었으면(showVillage 가 중간에 던짐) 장면을 띄우지 않는다 (떼어진 땅에 떠도는 Phaser)
    if (!fieldEl.isConnected) return;
    try {
      start();
    } catch {
      bootFailed();
      return;
    }
    // preload · create 는 나중에 따로 돈다: 거기서 던지거나 그림 요청이 끝나지 않으면 onReady 가 오지 않으므로 상한을 둔다
    // (늦게라도 장면이 다 되면 ready 가 표시를 걷는다)
    setTimeout(() => {
      if (loadingEl && !loadingEl.classList.contains('failed')) bootFailed();
    }, BOOT_WAIT_MS);
  };
  const start = () => {
    const { w, h } = size();
    game = new Phaser.Game({
      type: Phaser.AUTO,
      parent: fieldEl,
      width: Math.round(w * DPR),
      height: Math.ceil(h * DPR), // 내림이면 아래에 1px 미만 틈이 남는다
      backgroundColor: css(MATGO.matDark),
      banner: false,
      audio: { noAudio: true },
      input: { keyboard: false, gamepad: false, activePointers: 3 },
      // 캔버스는 화면 크기 × 기기 픽셀 배율로 만들고 1/배율로 줄여 보여 준다 (휴대폰에서 선명하게)
      scale: { mode: Phaser.Scale.NONE, zoom: 1 / DPR, autoRound: true },
      render: { antialias: true },
      scene: [],
    });
    fixStaleTouches(game); // 아이폰: 놓친 손가락이 눌린 채 남아 화면이 안 눌리던 것 (shared/phaser-touch.js)
    guardGl(game); // 휴대폰이 백그라운드에서 지운 그림(캔버스 텍스처)을 돌아올 때 되살린다 (shared/gl-guard.js)
    const data: SceneData = {
      hooks, unit: (w * DPR) / VIEW_W, zodiacUrl: zodiacFull, sideUrl: zodiacSide, artUrls: urls, artKeys: firstArt,
      // 미리 받지 못한 그림은 장면이 받는다: 그 진행은 같은 표시에 (미리 받은 몫 다음)
      onProgress: (p) => showLoading(got + (1 - got) * p),
      onReady: ready,
    };
    game.scene.add('village', VillageScene, true, data);
    game.events.once('poststep', () => {
      scene = game!.scene.getScene('village') as VillageScene;
      if (window.__village) Object.assign(window.__village, { scene, game });
    });
    let last = `${w}x${h}`;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const ro = new ResizeObserver(() => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        const z = size();
        if (`${z.w}x${z.h}` === last || !game) return;
        last = `${z.w}x${z.h}`;
        game.scale.resize(Math.round(z.w * DPR), Math.ceil(z.h * DPR));
        scene?.setUnit((z.w * DPR) / VIEW_W);
      }, 150);
    });
    ro.observe(fieldEl);
  };
  const fonts = document.fonts?.load ? Promise.race([document.fonts.load('24px Jua'), new Promise((r) => setTimeout(r, 1200))]) : Promise.resolve();
  // 글꼴과 미리 받은 그림을 같이 기다린다 (그림을 못 받았으면 장면이 원래 주소로 다시 받는다)
  void Promise.all([fonts.catch(() => undefined), artUrls(firstArt, showLoading).then((a) => {
    urls = a.urls;
    got = a.got;
    showLoading(got);
  }, () => undefined)]).then(boot, boot);

  // ───────────────────────── 주기적으로 ─────────────────────────

  if (LOCAL_MODE) window.__village = { state, api, scene: null, game: null };
  // 배경음: 마을 곡 하나 (마을에는 보스·승패가 없다)
  sound.playBgm();
  // 랭킹 창(로비 · 다른 게임)의 [구경]으로 들어왔으면 그 마을부터 보여 준다:  ?visit=<사용자 id>
  const wantVisit = new URLSearchParams(location.search).get('visit');
  if (wantVisit && wantVisit !== user.id) afterReady.push(() => setTimeout(() => startVisit(wantVisit), 600));
  paintHud();
  // 받은 칭찬: 들어왔을 때 한 번, 그리고 화면으로 돌아왔을 때
  void loadInbox();
  // 163: 들어왔을 때 새 마을 소식(서리당함)이 있으면 한 번 알린다
  setTimeout(tellNews, 1500);
  // 판의 남은 시간 · 쌓인 양, 잔치의 남은 시간
  setInterval(() => {
    // 가려진 탭에서는 쉰다 (돌아오면 아래 visibilitychange 가 바로 한 번 맞춘다)
    if (document.hidden) return;
    tickSheet();
    tickHud();
  }, 500);
  // 다른 기기에서 한 일이나 놓친 완공을 반영한다: 1분마다, 그리고 화면으로 돌아왔을 때
  // 구경 중에는 내 마을을 읽지 않는다 (서리 · 칭찬이 그 뒤에 줄을 서서 늦어지지 않게. 돌아오면 다시 읽는다)
  setInterval(() => document.visibilityState === 'visible' && !visiting && void reload(), 60000);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible') return;
    tickSheet();
    tickHud();
    // 방금(30초 안) 서버 답을 받았으면 다시 묻지 않는다 (탭을 잠깐 오갈 때마다 두 번씩 묻던 것). 1분마다 읽기는 그대로
    const now = Date.now();
    if (now - lastReply > FRESH_MS) void reload();
    if (now - lastInbox > FRESH_MS) void loadInbox();
  });
}
