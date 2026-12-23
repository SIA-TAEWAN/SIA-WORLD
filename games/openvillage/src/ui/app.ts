/**
 * 오픈빌리지 화면: 위 상태 줄 · 땅(map.ts) · 아래 단추 줄 · 아래에서 올라오는 창(짓기 · 건물 · 주민 · 소식 · 규칙) · 튜토리얼 띠.
 * 상태는 늘 서버가 돌려준 것(Snapshot)을 그대로 보여 준다. 동작은 한 번에 하나씩 (queue).
 */
import {
  ALBA_WAGE, BUILDINGS, BUILDING_BY_ID, CONST, MIN, DECOS, DECO_BY_ID, LANDMARK_COIN, LANDMARK_DEV, MAX_LEVEL, MINIGAME_NAMES, MONSTERS, MONSTER_BY_ID, MONSTER_FEE, MONSTER_PLAYS,
  SALE_NAMES, STAGE_DEV, kstDay, kstWeek, STAGE_NAMES, VILLAGE_OWNER, TINTS, TROPHY_NEED, VILLAGERS, WEATHER_NAMES, GOLD_MONEY, MERCHANT_PRICE, homesAt, kstHour, weatherOf, type BuildingDef, type DecoDef,
} from '../../../../supabase/functions/_shared/openvillage/data.ts';
import {
  TUT_DONE, TUT_STEPS, ageOf, buildCost, buildMs, decoCost, defOf, decoOf, eventNow, fits, gap, heartsOf, inCoop, inLand, isReady, isWanted, itemAt, landmarkCap, landmarksOf, leftToday, myBuildings, pendingOf, rateOf,
  onSale, rebuildFits, saleOf, seoriPctFor, slotsLeft, upCost, type GameState, type Placed,
} from '../../../../supabase/functions/_shared/openvillage/rules.ts';
import { ApiError, reasonText, type Api, type Snapshot } from '../net/api';
import { loadSound, openWorldRanking, worldHome, zodiacFace, type SoundModule } from '../net/world';
import { monsterArt, thumb } from './art';
import { createMap, type MapView } from './map';
import { playMinigame } from './minigames';

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
const fmt = (n: number) => Math.floor(n).toLocaleString();
const dur = (ms: number) => {
  const m = Math.max(0, Math.ceil(ms / 60000));
  return m >= 60 ? `${Math.floor(m / 60)}시간${m % 60 ? ` ${m % 60}분` : ''}` : `${m}분`;
};
const costText = (c: { m: number; w: number; s: number }) =>
  [c.m ? `💰${fmt(c.m)}` : '', c.w ? `🪵${fmt(c.w)}` : '', c.s ? `🪨${fmt(c.s)}` : ''].filter(Boolean).join(' ') || '무료';

/** 서리 알림 채널 (없으면 알림 없이 — 30초마다 읽을 때 보인다) */
export interface HeistLink {
  sendHeist(n: { owner: string; item: string; until: number }): void;
  onHeist(cb: (n: { owner: string; item: string; until: number }) => void): () => void;
}

export function showApp(api: Api, first: Snapshot, link: HeistLink | null = null) {
  let snap = first;
  const gs = (): GameState => ({ me: snap.me, profile: snap.profile, world: snap.world });
  const nameOf = (id: string) => (id === snap.me ? '나' : id === VILLAGE_OWNER ? '마을' : snap.names[id] ?? '이웃');

  document.querySelector('#app')!.innerHTML = `
    <div class="ov">
      <header class="hud">
        <div class="pills">
          <span class="pill" id="pMoney" title="돈">💰 0</span><span class="pill" id="pWood" title="목재">🪵 0</span><span class="pill" id="pStone" title="돌">🪨 0</span>
          <span class="pill dev" id="pDev" title="발전도">⭐ 0</span><span class="pill coin" id="pCoin" title="해피코인">🪙 0</span>
        </div>
        <div class="today" id="today"></div>
      </header>
      <div class="tut hidden" id="tut"><span id="tutText"></span><button class="btn small hidden" id="tutGo">가게 찾기</button><button class="link" id="tutSkip">건너뛰기</button></div>
      <div class="alarm hidden" id="alarm"><span id="alarmText" data-nobrand></span><button class="btn small" id="alarmGo">잡으러 가기</button></div>
      <canvas id="map"></canvas>
      <div class="side">
        <button id="bWanted">📜<small>수배</small></button>
        <button id="bCoop" class="hidden">🎪<small>축제탑</small></button>
        <button id="bNear">🏘️<small>이웃</small></button>
      </div>
      <nav class="bar">
        <button id="bCollect">🌾<small>모두 수확</small></button>
        <button id="bHome">🏠<small>내 땅</small></button>
        <button id="bNews">📰<small>소식</small><i class="badge hidden" id="newsBadge"></i></button>
        <button id="bMon">👾<small>주민</small></button>
        <button id="bRank">🏆<small>랭킹</small></button>
        <button id="bHelp">❓<small>규칙</small></button>
        <button id="bSet">⚙️<small>설정</small></button>
        <a id="bWorld" href="${worldHome()}">🌏<small>월드</small></a>
      </nav>
      <div class="toast hidden" id="toast"></div>
    </div>`;
  const $ = <T extends HTMLElement>(s: string) => document.querySelector<T>(s)!;

  let sound: SoundModule | null = null;
  void loadSound().then((s) => {
    sound = s;
    s.playBgm('openvillage');
  }).catch(() => undefined);

  let toastTimer: ReturnType<typeof setTimeout> | undefined;
  const toast = (msg: string, ms = 2600) => {
    const t = $('#toast');
    t.textContent = msg;
    // 튜토리얼 띠가 보이면 그 아래에 (띠를 덮지 않게)
    const tut = $('#tut');
    t.style.top = tut.classList.contains('hidden') ? '' : `${Math.max(120, tut.offsetTop + tut.offsetHeight + 6)}px`;
    t.classList.remove('hidden');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => t.classList.add('hidden'), ms);
  };

  // ---- 동작: 한 번에 하나씩 ----
  let chain: Promise<unknown> = Promise.resolve();
  /** 서버가 'same device' 로 알바를 거절한 가게 id (같은 집 와이파이의 가족 등) — 이 화면에서는 [가게 찾기]가 다시 고르지 않는다 */
  const sameNetShops = new Set<string>();
  const act = (action: string, args: unknown[] = [], quiet = false): Promise<Snapshot | null> => {
    const run = chain.then(async () => {
      try {
        const s = await api.act(action, args);
        snap = s;
        refresh();
        return s;
      } catch (e) {
        if (e instanceof ApiError && e.message === 'need login') location.reload();
        if (e instanceof ApiError && e.message === 'same device' && action === 'alba' && typeof args[0] === 'string') sameNetShops.add(args[0]);
        if (quiet) return null;
        toast(reasonText(e));
        sound?.play('error');
        // 거절은 대개 화면의 땅이 낡아서 (그사이 남이 짓거나 털었음): 한 번 다시 읽는다 (이 줄 뒤에 차례를 기다린다)
        if (e instanceof ApiError && action !== 'state' && e.message !== 'busy_server') void act('state', [], true);
        return null;
      }
    });
    chain = run.catch(() => undefined);
    return run;
  };

  // ---- 땅 ----
  let map: MapView;
  map = createMap({
    canvas: $<HTMLCanvasElement>('#map'),
    world: () => snap.world,
    me: () => snap.me,
    now: () => api.now(),
    onTap: (x, y) => tapCell(x, y),
    monstersAt: (homeId) => snap.profile.monsters.filter((m) => m.home === homeId).map((m) => m.id),
    // 창 · 미니게임이 떠 있으면 주민은 멈춘다 (가려진 지도를 계속 다시 그리지 않게)
    paused: () => !!document.querySelector('.sheet-wrap, .mg-wrap'),
  });

  // ---- 위 상태 줄 · 튜토리얼 ----
  let newsSeen = Number(localStorage.getItem(`openvillage:newsSeen:${first.me}`) ?? 0);
  function refresh() {
    const p = snap.profile;
    $('#pMoney').textContent = `💰 ${fmt(p.money)}`;
    $('#pWood').textContent = `🪵 ${fmt(p.wood)}`;
    $('#pStone').textContent = `🪨 ${fmt(p.stone)}`;
    const nextStage = p.stage < 2 ? STAGE_DEV[p.stage + 1] : null;
    $('#pDev').textContent = `⭐ ${fmt(p.dev)} · ${STAGE_NAMES[p.stage]}${nextStage ? ` (다음 ${nextStage})` : ''}`;
    $('#pCoin').textContent = `🪙 ${fmt(snap.coins)}`;
    const t = api.now();
    $('#today').textContent = `${WEATHER_NAMES[weatherOf(t)]} · 오늘 할인: ${SALE_NAMES[saleOf(t)]} ${CONST.discount_pct}%${eventLine(t)}`;
    const tut = $('#tut');
    if (p.tut >= 0 && p.tut < TUT_DONE) {
      tut.classList.remove('hidden');
      $('#tutText').textContent = `🧭 ${p.tut + 1}/${TUT_DONE} ${tutText(p.tut, t)}`;
      // 3단계 '가게 찾기'(넓은 땅에서 알바할 곳을 찾아 준다) · 4단계 '규칙 보기'(❓ 버튼이 아래 창에 가려 있을 때가 많다)
      $('#tutGo').textContent = p.tut === 3 ? '가게 찾기' : '규칙 보기';
      $('#tutGo').classList.toggle('hidden', p.tut !== 3 && p.tut !== 4);
    } else tut.classList.add('hidden');
    $('#bCoop').classList.toggle('hidden', !snap.world.coop);
    $('#bWanted').classList.toggle('on', isWanted(snap.world, snap.me, t));
    const fresh = p.news.filter((n) => n.t > newsSeen).length;
    $('#newsBadge').textContent = String(fresh);
    $('#newsBadge').classList.toggle('hidden', fresh === 0);
    map.draw();
    sheetRefresh?.();
    watchJobs();
    watchHeists();
  }

  /** 오늘의 마을 이벤트 한 줄 (위치는 알려 주지 않는다 — 지도에서 찾는다) */
  function eventLine(t: number): string {
    const e = snap.world.event;
    if (!e || e.day !== kstDay(t)) return '';
    if (kstHour(t) < CONST.event_from_hour) return ` · ✨ 낮 ${CONST.event_from_hour}시에 마을에 무슨 일이 생겨요`;
    if (e.k === 'merchant') return snap.profile.tradeDay === e.day ? ' · 🧳 떠돌이 상인과 거래했어요' : ' · 🧳 오늘 마을 어딘가에 떠돌이 상인이!';
    return e.by === snap.me ? ' · 🌟 오늘의 황금 작물은 내가 찾았어요' : e.by ? ` · 🌟 황금 작물은 ${nameOf(e.by)}이(가) 가져갔어요` : ' · ✨ 오늘 마을 어딘가에 황금 작물이!';
  }

  // ---- 서리 현장 잡기: 내 건물을 누가 털고 있으면 위에 알림 (30초 안에 잡으면 벌금을 받는다) ----
  const heistLeft = (p: Placed, t: number) => (p.heist ? p.heist.at + CONST.heist_ms - t : 0);
  /** 이번 주 기록 한 줄 (그 사람의 털린 수 · 잡은 수) */
  const weekLine = (uid: string) => {
    const w = snap.world.week;
    const robbed = w.robbed[uid] ?? 0, caught = w.caught[uid] ?? 0, did = w.seori[uid] ?? 0;
    return robbed + caught + did > 0 ? `<p class="hint">이번 주 ${robbed}번 털림 · ${caught}번 잡음${did ? ` · 서리 ${did}번` : ''}</p>` : '';
  };
  let heistTimer: ReturnType<typeof setInterval> | undefined;
  let alarmItem: string | null = null;
  function watchHeists() {
    const t = api.now();
    const live = Object.values(snap.world.items).filter((p) => heistLeft(p, t) > 0);
    const mine = live.filter((p) => p.o === snap.me).sort((p, q) => heistLeft(p, t) - heistLeft(q, t))[0];
    alarmItem = mine?.id ?? null;
    $('#alarm').classList.toggle('hidden', !mine);
    if (mine) $('#alarmText').textContent = `🚨 ${nameOf(mine.heist!.by)}이(가) 내 ${defOf(mine)?.name ?? '건물'}을(를) 털고 있어요! (${Math.ceil(heistLeft(mine, t) / 1000)}초)`;
    if (live.length && !heistTimer) {
      // 서리 중인 건물이 있는 동안만 1초마다: 남은 초(알림 · 지도) + 끝나는 순간 한 번 다시 읽기
      heistTimer = setInterval(() => {
        const now = api.now();
        const items = Object.values(snap.world.items);
        const ended = items.some((p) => p.heist && heistLeft(p, now) <= 0);
        watchHeists();
        map.draw();
        if (ended && document.visibilityState === 'visible' && !document.querySelector('.mg-wrap')) void act('state', [], true);
      }, 1000);
    } else if (!live.length && heistTimer) {
      clearInterval(heistTimer);
      heistTimer = undefined;
    }
  }
  async function catchIt(id: string) {
    const it = snap.world.items[id];
    if (!it) return;
    map.center(it.x, it.y);
    const s = await act('catch', [id]);
    if (s) {
      const r = s.out.catch as { fine?: number; by?: string } | undefined;
      toast(`🚨 잡았다! ${r?.by ? `${nameOf(r.by)}에게서 ` : ''}벌금 💰${fmt(r?.fine ?? 0)} 을 받았어요`, 4000);
      sound?.play('coin');
    }
  }
  // 채널 알림: 내 건물이면 바로 한 번 읽어 온다 (알림이 없어도 30초 읽기에서 보인다)
  link?.onHeist((n) => {
    if (n.owner === snap.me && document.visibilityState === 'visible' && !document.querySelector('.mg-wrap')) void act('state', [], true);
  });

  /**
   * 튜토리얼 띠 글: 기다려야 하는 단계는 얼마나 남았는지와 그동안 무엇을 해도 되는지까지 (첫 논밭은 10분 넘게 걸린다 —
   * '수확해 보세요'만 보이면 무엇이 잘못됐는지 모른 채 기다리게 된다)
   */
  function tutText(step: number, t: number): string {
    if (step === 1) {
      const fields = myBuildings(snap.world, snap.me).filter((b) => defOf(b)!.kind === 'field');
      if (fields.length && !fields.some((b) => isReady(b))) {
        const end = Math.min(...fields.map((b) => b.job?.end ?? t));
        return `논밭 짓는 중 · ${end > t ? `${dur(end - t)} 뒤에` : '곧'} 수확할 수 있어요 (앱을 닫아도 공사는 계속돼요)`;
      }
      const ready = fields.filter((b) => isReady(b));
      if (ready.length && !ready.some((b) => pendingOf(snap.world, b, t) > 0)) {
        const mins = Math.min(...ready.map((b) => {
          const rate = rateOf(snap.world, b, t);
          return rate > 0 ? ((1 + b.taken) / rate) * 60 - (t - b.acc) / MIN : 1;
        }));
        return `논밭에 곡식이 자라는 중 · 약 ${dur(Math.max(1, mins) * MIN)} 뒤 💰방울이 뜨면 눌러 수확해요`;
      }
    }
    if (step === 3 && leftToday(snap.profile, t).alba <= 0) return '오늘 알바를 다 했어요 · 내일 다른 사람 가게에서 해 보세요';
    return TUT_STEPS[step];
  }
  /** 알바할 수 있는 이웃 가게 중 내 땅(없으면 가운데)에서 가장 가까운 것 */
  function nearestAlba(): Placed | null {
    const t = api.now();
    const mine = myBuildings(snap.world, snap.me)[0];
    const from = { x: mine?.x ?? 0, y: mine?.y ?? 0, s: 1 };
    const done = snap.profile.day === kstDay(t) ? snap.profile.albaDone : [];
    let best: Placed | null = null;
    let bestGap = Infinity;
    for (const p of Object.values(snap.world.items)) {
      const d = defOf(p);
      if (p.o === snap.me || !d?.alba || !isReady(p) || ageOf(snap.world, p.o, t) === 'ruin' || done.includes(p.id) || sameNetShops.has(p.id)) continue;
      const g = gap(from, { x: p.x, y: p.y, s: d.size });
      if (g < bestGap) {
        bestGap = g;
        best = p;
      }
    }
    return best;
  }

  // 공사가 끝나는 때에 맞춰 한 번 다시 읽는다 (30초 읽기만 기다리면 '곧 끝나요'가 오래 남는다).
  // 이미 물어본 끝 시각(asked)까지는 다시 묻지 않는다 (기기 · 서버 시각이 조금 달라도 되풀이하지 않게)
  let jobTimer: ReturnType<typeof setTimeout> | undefined;
  let asked = 0;
  function watchJobs() {
    clearTimeout(jobTimer);
    let next = Infinity;
    for (const p of Object.values(snap.world.items)) if (p.job && p.job.end > asked && p.job.end < next) next = p.job.end;
    if (!Number.isFinite(next)) return;
    jobTimer = setTimeout(() => {
      asked = next;
      if (document.visibilityState === 'visible' && !document.querySelector('.mg-wrap')) void act('state', [], true);
    }, Math.min(2 ** 31 - 1, Math.max(0, next - api.now()) + 500));
  }

  // ---- 아래 창 ----
  let sheetRefresh: (() => void) | null = null;
  const closeSheet = () => {
    document.querySelector('.sheet-wrap')?.remove();
    sheetRefresh = null;
    map.settle(); // 창에 가려져 올렸던 지도를 제자리로
    map.select(null);
  };
  function openSheet(title: string, render: (root: HTMLElement) => void) {
    closeSheet();
    const wrap = document.createElement('div');
    wrap.className = 'sheet-wrap';
    wrap.innerHTML = `<div class="sheet"><div class="sheet-head"><b>${title}</b><button class="x" aria-label="닫기">✕</button></div><div class="sheet-body"></div></div>`;
    (document.querySelector('#stage') ?? document.body).appendChild(wrap);
    wrap.addEventListener('click', (e) => {
      if (e.target === wrap) closeSheet();
    });
    wrap.querySelector('.x')!.addEventListener('click', closeSheet);
    const body = wrap.querySelector<HTMLElement>('.sheet-body')!;
    sheetRefresh = () => render(body);
    render(body);
  }
  /** 고른 칸이 아래 창에 가려지면 지도를 올린다 (창 높이는 offsetHeight — 올라오는 움직임의 transform 과 상관없이) */
  function revealUnderSheet(cell: { x: number; y: number; s: number }) {
    const sheet = document.querySelector<HTMLElement>('.sheet-wrap .sheet');
    if (!sheet) return;
    const sheetTop = sheet.parentElement!.getBoundingClientRect().bottom - sheet.offsetHeight;
    const mapBox = $('#map').getBoundingClientRect();
    const tut = $('#tut');
    const topCover = tut.classList.contains('hidden') ? 0 : Math.max(0, tut.getBoundingClientRect().bottom - mapBox.top);
    map.reveal(cell, Math.max(0, mapBox.bottom - sheetTop), topCover);
  }

  // ---- 칸 누르기 ----
  function tapCell(x: number, y: number) {
    // 오늘의 이벤트 칸 (그 칸에 무엇이 있어도 먼저)
    const ev = eventNow(snap.world, api.now());
    if (ev && ev.x === x && ev.y === y && !(ev.k === 'gold' && ev.by)) return void showEvent();
    const it = itemAt(snap.world, x, y);
    if (it) return showItem(it.id);
    if (inCoop(snap.world, x, y)) return showCoop();
    if (!inLand(snap.world, x, y)) return;
    map.select({ x, y, s: 1 });
    showBuild(x, y);
  }

  // ---- 짓기 창 ----
  type Tab = 'b0' | 'b1' | 'b2' | 'b3' | 'deco' | 'road' | 'trophy';
  let tab: Tab = 'b0';
  function showBuild(x: number, y: number) {
    openSheet(`짓기 (${x}, ${y})`, (root) => {
      const p = snap.profile;
      const t = api.now();
      const tabs: [Tab, string][] = [['b0', '🌾 농촌'], ['b1', '🏙️ 도심'], ['b2', '🚀 미래'], ['b3', '🗼 랜드마크'], ['deco', '🌸 장식'], ['road', '🛣️ 바닥'], ['trophy', '🏆 트로피']];
      const slots = slotsLeft(gs(), t);
      let list = '';
      if (tab === 'deco' || tab === 'road' || tab === 'trophy') {
        const near = myBuildings(snap.world, snap.me).some((q) => gap({ x, y, s: 1 }, { x: q.x, y: q.y, s: defOf(q)!.size }) <= CONST.deco_range);
        const have = new Set(Object.values(snap.world.items).filter((q) => q.o === snap.me).map((q) => q.t));
        list = DECOS.filter((d) => (tab === 'trophy' ? !!d.trophy : !d.trophy && d.road === (tab === 'road')))
          .map((d) => decoCard(d, t,
            d.trophy && !TROPHY_NEED[d.trophy].ok(snap.trophy) ? `${TROPHY_NEED[d.trophy].text} 필요`
              : d.trophy && have.has(d.id) ? '이미 놓았어요 (하나씩)'
                : !near ? '내 건물 2칸 안에만' : d.stage > p.stage ? `${STAGE_NAMES[d.stage]} 단계에 열려요` : !fits(snap.world, x, y, 1) ? '자리가 없어요' : null))
          .join('');
      } else {
        const stage = Number(tab.slice(1));
        const have = landmarksOf(snap.world, snap.me);
        list = BUILDINGS.filter((d) => d.stage === stage)
          .map((d) => {
            let why: string | null = null;
            if (d.kind === 'landmark') {
              if (have >= landmarkCap(p.dev)) why = `발전도 ${LANDMARK_DEV[Math.min(have, 2)]} 필요`;
              else if (Object.values(snap.world.items).some((q) => q.t === d.id || q.job?.to === d.id)) why = '이미 마을에 있어요';
            } else if (d.stage > p.stage) why = `발전도 ${STAGE_DEV[d.stage as 1 | 2]}에 열려요`;
            if (!why && !fits(snap.world, x, y, d.size)) why = `${d.size}×${d.size} 칸이 필요해요`;
            if (!why && slots <= 0) why = '공사 중인 것이 2개예요';
            return buildCard(d, t, why);
          })
          .join('');
      }
      root.innerHTML = `<div class="tabs">${tabs.map(([k, n]) => `<button class="${k === tab ? 'on' : ''}" data-tab="${k}">${n}</button>`).join('')}</div>
        <p class="hint">${tab === 'b3' ? `랜드마크는 종류마다 마을에 하나 · 해피코인 ${LANDMARK_COIN.join(' / ')}개 · 개수가 늘수록 하루 유지비` : tab === 'trophy' ? '다른 게임에서 조건을 채운 사람만 놓는 장식이에요 · 한 사람에 하나씩 · 내 건물 2칸 안' : tab === 'deco' || tab === 'road' ? '장식 · 바닥은 공사 없이 바로 놓여요 (내 건물 2칸 안)' : `동시 공사 ${CONST.build_slots - slots}/${CONST.build_slots} · 고른 칸이 왼쪽 위`}</p>
        <div class="cards">${list}</div>`;
      root.querySelectorAll<HTMLButtonElement>('[data-tab]').forEach((b) => b.addEventListener('click', () => {
        tab = b.dataset.tab as Tab;
        sheetRefresh?.();
      }));
      root.querySelectorAll<HTMLButtonElement>('[data-build]').forEach((b) => b.addEventListener('click', async () => {
        const d = BUILDING_BY_ID[b.dataset.build!];
        if (d.kind === 'landmark' && !confirm(`${d.name}을(를) 해피코인 ${LANDMARK_COIN[landmarksOf(snap.world, snap.me)]}개로 지을까요?`)) return;
        const s = await act('build', [d.id, x, y]);
        if (s) {
          closeSheet();
          toast(`${d.name} 공사를 시작했어요 (${dur(buildMs(d, t))})`);
          sound?.play('click');
        }
      }));
      root.querySelectorAll<HTMLButtonElement>('[data-deco]').forEach((b) => b.addEventListener('click', async () => {
        const d = DECO_BY_ID[b.dataset.deco!];
        if (await act('deco', [d.id, x, y])) {
          closeSheet();
          toast(`${d.name}을(를) 놓았어요`);
        }
      }));
    });
    map.select({ x, y, s: 1 });
    revealUnderSheet({ x, y, s: 1 });
  }
  function buildCard(d: BuildingDef, t: number, why: string | null): string {
    const c = buildCost(gs(), d, t);
    const sale = onSale(t, d);
    const effect = d.kind === 'public' || d.kind === 'landmark' ? `발전도 +${d.dev}` : d.kind === 'home' ? `주민 ${d.homes}명 · 시간당 💰${d.income}` : `시간당 ${d.res === 'wood' ? '🪵' : d.res === 'stone' ? '🪨' : '💰'}${d.income}`;
    const extra = d.guard ? ` · 서리 방어 ${d.guard.range}칸` : d.needs === 'parking' ? ' · 주차장 필요' : d.alba ? ` · 알바 ${MINIGAME_NAMES[d.alba]}` : '';
    return `<button class="card" data-build="${d.id}" ${why ? 'disabled' : ''}>${thumb(d.id)}<span class="nm">${d.name}${sale ? ' <em>할인</em>' : ''}<small>${d.size}×${d.size} · ${dur(buildMs(d, t))} · ${effect}${extra}</small></span>
      <span class="cost">${why ? `<small class="why">${why}</small>` : costText(c)}${d.kind === 'landmark' ? ' 🪙' : ''}</span></button>`;
  }
  function decoCard(d: DecoDef, t: number, why: string | null): string {
    const m = decoCost(d, t);
    return `<button class="card" data-deco="${d.id}" ${why ? 'disabled' : ''}>${thumb(d.id)}<span class="nm">${d.name}${m < d.money ? ' <em>할인</em>' : ''}<small>${d.road ? '도로에 맞닿은 가게 수입 +5%' : `발전도 +${d.dev}${d.trophy ? ` · ${TROPHY_NEED[d.trophy].text}` : ''}`}</small></span>
      <span class="cost">${why ? `<small class="why">${why}</small>` : costText({ m, w: 0, s: 0 })}</span></button>`;
  }

  // ---- 건물 창 ----
  function showItem(id: string) {
    const first = snap.world.items[id];
    if (!first) return;
    const d0 = defOf(first);
    openSheet(d0?.name ?? decoOf(first)?.name ?? '', (root) => {
      const it = snap.world.items[id];
      if (!it) return closeSheet();
      if (it.o === snap.me) mineSheet(root, it);
      else othersSheet(root, it);
    });
    // openSheet 가 고른 칸을 지우므로 그 뒤에
    map.select({ x: first.x, y: first.y, s: d0?.size ?? 1 });
    revealUnderSheet({ x: first.x, y: first.y, s: d0?.size ?? 1 });
  }

  function jobLine(it: Placed): string {
    if (!it.job) return '';
    const left = it.job.end - api.now();
    const what = it.job.k === 'up' ? `${it.lv + 1}단계로 강화 중` : it.job.k === 're' ? `${BUILDING_BY_ID[it.job.to!]?.name ?? ''}(으)로 재건축 중` : '짓는 중';
    return `<p class="job">🔨 ${what} · ${left > 0 ? `${dur(left)} 남음` : '곧 끝나요'}</p>`;
  }

  function mineSheet(root: HTMLElement, it: Placed) {
    const d = defOf(it);
    const t = api.now();
    if (!d) {
      const dd = decoOf(it)!;
      root.innerHTML = `<div class="info">${thumb(it.t)}<div><b>${dd.name}</b><small>${dd.road ? '바닥 · 도로' : `장식 · 발전도 +${it.dev}`}</small></div></div>
        <div class="acts"><button class="btn danger" id="del">치우기</button></div>`;
      root.querySelector('#del')!.addEventListener('click', async () => {
        if (!confirm(`${dd.name}을(를) 치울까요? (돌려받지 못하고, 발전도가 빠져요)`)) return;
        if (await act('demolish', [it.id])) closeSheet();
      });
      return;
    }
    const pend = d.income > 0 && isReady(it) ? pendingOf(snap.world, it, t) : 0;
    const rate = d.income > 0 && isReady(it) ? rateOf(snap.world, it, t) : 0;
    const unit = d.res === 'wood' ? '🪵' : d.res === 'stone' ? '🪨' : '💰';
    const canUp = isReady(it) && !it.job && it.lv < MAX_LEVEL && d.kind !== 'landmark';
    const upC = canUp ? upCost(d, it.lv + 1) : null;
    const living = snap.profile.monsters.filter((m) => m.home === it.id);
    const cap = homesAt(d, it.lv);
    const rebuildTo = BUILDINGS.filter((x) => x.kind !== 'landmark' && x.id !== d.id && x.stage >= d.stage && x.stage <= snap.profile.stage);
    root.innerHTML = `
      <div class="info">${thumb(it.t)}<div><b>${d.name} · ${it.lv}단계</b><small>${STAGE_NAMES[d.stage]} · ${d.size}×${d.size}${it.dev ? ` · 발전도 ${it.dev}` : ''}</small></div></div>
      ${jobLine(it)}
      ${heistLeft(it, t) > 0 ? `<p class="warn" data-nobrand>🚨 ${esc(nameOf(it.heist!.by))}이(가) 지금 털고 있어요 (${Math.ceil(heistLeft(it, t) / 1000)}초) <button class="btn small primary" id="catch">잡기</button></p>` : ''}
      ${d.income > 0 && isReady(it) ? `<p>시간당 ${unit}${rate.toFixed(1)} · 쌓인 것 ${unit}${fmt(pend)}${it.taken ? ` <span class="warn">(서리당함 −${fmt(it.taken)})</span>` : ''}</p>` : ''}
      ${d.kind === 'home' && isReady(it) ? `<p>주민 ${cap}명: ${residentsHtml(cap, living.map((m) => m.id))}</p>` : ''}
      <div class="acts">
        ${d.income > 0 ? `<button class="btn primary" id="get" ${pend > 0 ? '' : 'disabled'}>수확</button>` : ''}
        ${canUp ? `<button class="btn" id="up">강화 → ${it.lv + 1}단계<small>${costText(upC!)}</small></button>` : ''}
        ${isReady(it) && !it.job && d.kind !== 'landmark' && rebuildTo.length ? '<button class="btn" id="re">재건축</button>' : ''}
        ${d.kind === 'home' && isReady(it) ? '<button class="btn" id="mon">👾 몬스터 들이기</button>' : ''}
        <button class="btn danger" id="del">철거</button>
      </div>
      ${marksLine(it, t, true)}
      ${isWanted(snap.world, snap.me, t) && d.income > 0 ? '<p class="warn">📜 내가 수배 중이에요 — 이번 주 동안 내 건물은 2배로 털려요</p>' : ''}
      ${d.income > 0 ? weekLine(snap.me) : ''}
      <div class="tints"><small>꾸미기 (🪙${CONST.paint_coin})</small>${TINTS.map((c, i) => `<button class="tint ${i === it.tint ? 'on' : ''}" data-tint="${i}" style="background:${c || d.color}"></button>`).join('')}</div>
      <div class="re-list hidden">${rebuildTo.map((x) => {
        const ok = rebuildFits(gs(), it, x.size);
        return `<button class="card" data-re="${x.id}" ${ok ? '' : 'disabled'}>${thumb(x.id)}<span class="nm">${x.name}<small>${STAGE_NAMES[x.stage]} · ${x.size}×${x.size} · 발전도를 넘겨받아요</small></span><span class="cost">${ok ? costText(buildCost(gs(), x, t)) : '<small class="why">자리가 모자라요</small>'}</span></button>`;
      }).join('')}</div>`;
    root.querySelector('#catch')?.addEventListener('click', () => void catchIt(it.id));
    root.querySelector('#wipe')?.addEventListener('click', async () => {
      if (await act('wipe', [it.id])) toast('낙서를 지웠어요');
    });
    root.querySelector('#get')?.addEventListener('click', async () => {
      const s = await act('collect', [[it.id]]);
      if (s) toast(gotText(s.out.got));
    });
    root.querySelector('#up')?.addEventListener('click', async () => {
      if (await act('upgrade', [it.id])) toast('강화를 시작했어요');
    });
    root.querySelector('#re')?.addEventListener('click', () => root.querySelector('.re-list')!.classList.toggle('hidden'));
    root.querySelectorAll<HTMLButtonElement>('[data-re]').forEach((b) => b.addEventListener('click', async () => {
      const to = BUILDING_BY_ID[b.dataset.re!];
      if (!confirm(`${d.name}을(를) ${to.name}(으)로 재건축할까요? 발전도는 그대로 넘겨받고, 목재 · 돌 50% 를 돌려받아요.`)) return;
      if (await act('rebuild', [it.id, to.id])) toast('재건축을 시작했어요');
    }));
    root.querySelector('#mon')?.addEventListener('click', () => showMonsters(it.id));
    root.querySelector('#del')!.addEventListener('click', async () => {
      if (!confirm(`${d.name}을(를) 철거할까요? 이 건물로 얻은 발전도(${it.dev})가 빠져요. 재건축하면 발전도를 넘겨받아요.`)) return;
      if (await act('demolish', [it.id])) {
        closeSheet();
        toast('철거했어요');
      }
    });
    root.querySelectorAll<HTMLButtonElement>('[data-tint]').forEach((b) => b.addEventListener('click', async () => {
      const i = Number(b.dataset.tint);
      if (i === it.tint) return;
      if (!confirm(`해피코인 ${CONST.paint_coin}개로 색을 바꿀까요?`)) return;
      if (await act('paint', [it.id, i])) toast('색을 바꿨어요');
    }));
  }

  function residentsHtml(cap: number, monsters: string[]): string {
    const faces = monsters.map((m) => monsterFace(m));
    for (let i = faces.length; i < cap; i++) faces.push(`<img class="face" src="${zodiacFace(VILLAGERS[(i + cap) % VILLAGERS.length])}" alt="" />`);
    return `<span class="faces">${faces.join('')}</span>`;
  }
  function monsterFace(id: string): string {
    const url = monsterArt(id);
    const m = MONSTER_BY_ID[id];
    return url ? `<img class="face mon ${m?.rare ? 'rare' : ''}" src="${url}" alt="${m?.name ?? ''}" title="${m?.name ?? ''}" />` : `<span class="face mon ${m?.rare ? 'rare' : ''}" title="${m?.name ?? ''}">👾</span>`;
  }

  /** 건물에 남은 흔적 한 줄 (내 건물이면 [낙서 지우기]) */
  function marksLine(it: Placed, t: number, mine: boolean): string {
    const marks = it.marks ?? [];
    if (!marks.length) return '';
    const hearts = heartsOf(it, t), doodles = marks.filter((m) => m.k === 'doodle').length;
    const who = [...new Set(marks.map((m) => nameOf(m.by)))].map(esc).join(' · ');
    return `<p data-nobrand>${hearts ? `💗 하트 ${hearts}개${(defOf(it)?.income ?? 0) > 0 ? ` (수입 +${hearts * CONST.heart_pct}%)` : ''} ` : ''}${doodles ? `✏️ 낙서 ${doodles}개 ` : ''}<small class="hint">${who}</small>${mine && doodles ? ' <button class="btn small" id="wipe">낙서 지우기</button>' : ''}</p>`;
  }

  /** 마을 것: 함께 지은 축제탑 (기부자 이름 — 많이 낸 순) */
  function festivalSheet(root: HTMLElement, it: Placed) {
    const donors = Object.entries(it.donors ?? {}).sort((a, b) => b[1] - a[1]);
    root.innerHTML = `<div class="info">${thumb(it.t)}<div><b>마을 축제탑</b><small>모두가 함께 지은 마을의 것 · 2칸 안 가게 수입 +${CONST.park_pct}%</small></div></div>
      <p class="hint">철거 · 서리할 수 없어요. 함께 지은 사람들:</p>
      <ol class="donors" data-nobrand>${donors.map(([u, v]) => `<li><b>${esc(nameOf(u))}</b><span>💰 ${fmt(v)} 어치</span></li>`).join('') || '<li>기록이 없어요</li>'}</ol>`;
  }

  function othersSheet(root: HTMLElement, it: Placed) {
    if (it.o === VILLAGE_OWNER) return festivalSheet(root, it);
    const d = defOf(it);
    const t = api.now();
    const age = ageOf(snap.world, it.o, t);
    const left = leftToday(snap.profile, t);
    const ageText = age === 'ruin' ? '<span class="warn">폐가 (3일 넘게 비움 — 철거할 수 있어요)</span>' : age === 'old' ? '<span class="warn">낡음 (2일 넘게 비움)</span>' : '';
    const owner = `<small data-nobrand>${esc(nameOf(it.o))}님의 ${d ? `${it.lv}단계` : '장식'}</small>`;
    let acts = '';
    if (d && isReady(it) && d.alba && age !== 'ruin') {
      const done = snap.profile.albaDone.includes(it.id) && snap.profile.day === kstDay(t);
      acts += `<button class="btn primary" id="alba" ${left.alba > 0 && !done ? '' : 'disabled'}>알바 · ${MINIGAME_NAMES[d.alba]}<small>품삯 💰${Math.round(ALBA_WAGE[d.stage] / 2)}~${ALBA_WAGE[d.stage]} · 오늘 ${left.alba}번 남음</small></button>`;
    }
    if (d && isReady(it) && d.income > 0) {
      const pend = Math.max(0, pendingOf(snap.world, it, t) - Math.floor(it.bank));
      const pct = seoriPctFor(snap.world, it, t);
      const wantedTag = isWanted(snap.world, it.o, t) ? ' 📜 수배 2배' : '';
      // 복수 서리: 나를 턴 사람에게는 하루 횟수 · 같은 이웃 제한 없이 한 번
      const revenge = (snap.profile.revenge[it.o] ?? 0) > t;
      const busy = !!it.taken || !!it.heist;
      const can = !busy && pend > 0 && (revenge || (left.seori > 0 && !(snap.profile.day === kstDay(t) && snap.profile.seoriDone.includes(it.o))));
      acts += `<button class="btn" id="seori" ${can ? '' : 'disabled'}>${revenge ? '🔥 복수 서리' : '서리'}<small>${heistLeft(it, t) > 0 ? '누가 털고 있어요' : busy ? '이미 털림' : `약 ${fmt((pend * pct) / 100)} (${pct}%${wantedTag}) · ${CONST.heist_ms / 1000}초 걸려요`} · ${revenge && left.seori <= 0 ? '복수 한 번' : `오늘 ${left.seori}번 남음`}</small></button>`;
    }
    if (d && isReady(it) && age !== 'ruin') {
      // 흔적: 하트(수입 +2%, 7일) · 낙서(주인이 지운다)
      const marks = it.marks ?? [];
      const can = left.mark > 0 && marks.length < CONST.mark_max && !marks.some((m) => m.by === snap.me);
      const why = marks.some((m) => m.by === snap.me) ? '이미 남겼어요' : marks.length >= CONST.mark_max ? '가득 찼어요' : `오늘 ${left.mark}번 남음`;
      acts += `<button class="btn" data-mark="heart" ${can ? '' : 'disabled'}>💗 하트<small>수입 +${CONST.heart_pct}% · ${why}</small></button><button class="btn" data-mark="doodle" ${can ? '' : 'disabled'}>✏️ 낙서<small>장난 · ${why}</small></button>`;
    }
    if (age === 'ruin') {
      const fee = Math.ceil((it.spent.m * CONST.demolish_fee_pct) / 100);
      acts += `<button class="btn danger" id="del" ${left.demolish > 0 ? '' : 'disabled'}>철거<small>철거비 💰${fmt(fee)} · 목재 · 돌 50% · 오늘 ${left.demolish}번 남음</small></button>`;
    }
    root.innerHTML = `<div class="info">${thumb(it.t)}<div><b>${d?.name ?? decoOf(it)?.name ?? ''}</b>${owner}</div></div>
      ${ageText ? `<p>${ageText}</p>` : ''}${d ? jobLine(it) : ''}
      ${d?.kind === 'home' && isReady(it) ? `<p>주민 ${homesAt(d, it.lv)}명${it.rare ? ' · 희귀 주민이 살아요 (근처 서리 방어)' : ''}</p>` : ''}
      ${marksLine(it, t, false)}
      ${isWanted(snap.world, it.o, t) ? '<p class="warn">📜 수배 중! 지난 주 서리왕이에요 — 이번 주 동안 이 사람 건물은 2배로 털 수 있어요</p>' : ''}
      <div class="acts">${acts || '<p class="hint">이웃의 건물이에요</p>'}</div>
      ${d && d.income > 0 ? weekLine(it.o) : ''}`;
    root.querySelectorAll<HTMLButtonElement>('[data-mark]').forEach((b) => b.addEventListener('click', async () => {
      const k = b.dataset.mark!;
      if (await act('mark', [it.id, k])) {
        toast(k === 'heart' ? '💗 하트를 남겼어요 (주인에게 소식이 가요)' : '✏️ 낙서를 하고 왔어요 (주인에게 소식이 가요)');
        sound?.play('click');
      }
    }));
    root.querySelector('#alba')?.addEventListener('click', async () => {
      const score = await playMinigame(d!.alba!, d!.name);
      if (score === null) return;
      const s = await act('alba', [it.id, score]);
      if (s) {
        const a = s.out.alba as { wage?: number } | undefined;
        toast(`알바 품삯 💰${fmt(a?.wage ?? 0)} 을 받았어요${s.out.coinGot === false ? ' (해피코인은 받는 제한에 걸려 이번엔 못 받았어요)' : ''}`);
        sound?.play('coin');
      }
    });
    root.querySelector('#seori')?.addEventListener('click', async () => {
      if (!confirm(`서리할까요? ${CONST.heist_ms / 1000}초 걸려요 — 그 사이 주인에게 들키면 벌금(가져가려던 것의 ${CONST.catch_fine_pct}%)을 물어요.`)) return;
      const owner = it.o;
      const s = await act('seori', [it.id]);
      if (s) {
        const r = s.out.seori as { n?: number; res?: string; until?: number; revenge?: boolean } | undefined;
        const until = r?.until ?? api.now() + CONST.heist_ms;
        toast(`${r?.revenge ? '🔥 복수 서리' : '서리'} 시작! ${CONST.heist_ms / 1000}초 뒤에 ${r?.res === 'wood' ? '🪵' : r?.res === 'stone' ? '🪨' : '💰'}${fmt(r?.n ?? 0)} 을 가져와요 (들키면 벌금)`, 4000);
        link?.sendHeist({ owner, item: it.id, until });
        // 끝나는 때에 한 번 읽어 결과(성공 · 붙잡힘)를 알려 준다
        setTimeout(() => void act('state', [], true).then((done) => {
          const n = done?.profile.news[0];
          if (n && n.t >= until - CONST.heist_ms && /서리 성공|붙잡혔/.test(n.text)) {
            toast(n.text, 4000);
            sound?.play(n.text.includes('성공') ? 'coin' : 'error');
          }
        }), Math.max(0, until - api.now()) + 800);
      }
    });
    root.querySelector('#del')?.addEventListener('click', async () => {
      if (!confirm('이 폐가를 철거할까요? 주인은 쓴 비용의 30% 를 돌려받아요.')) return;
      const s = await act('demolish', [it.id]);
      if (s) {
        closeSheet();
        const r = s.out.demolish as { wood?: number; stone?: number } | undefined;
        toast(`철거했어요 · 🪵${r?.wood ?? 0} 🪨${r?.stone ?? 0}`);
      }
    });
  }

  const gotText = (g: unknown) => {
    const x = (g ?? {}) as { money?: number; wood?: number; stone?: number };
    const parts = [x.money ? `💰${fmt(x.money)}` : '', x.wood ? `🪵${fmt(x.wood)}` : '', x.stone ? `🪨${fmt(x.stone)}` : ''].filter(Boolean);
    return parts.length ? `수확: ${parts.join(' ')}` : '수확할 것이 없어요';
  };

  // ---- 주민 (몬스터) ----
  function showMonsters(homeId: string | null = null) {
    openSheet(homeId ? '몬스터 들이기' : '몬스터 주민', (root) => {
      const homes = myBuildings(snap.world, snap.me).filter((h) => defOf(h)!.kind === 'home' && isReady(h));
      const cards = MONSTERS.map((m) => {
        const mine = snap.profile.monsters.find((x) => x.id === m.id);
        const need = m.rare ? MONSTER_PLAYS.rare : MONSTER_PLAYS.common;
        const have = snap.plays[m.game] ?? 0;
        const fee = m.rare ? MONSTER_FEE.rare : MONSTER_FEE.common;
        const game = { defense: '시아디펜스', survival: '시아서바이벌', card: '시아카드배틀', dungeon: '시아던전' }[m.game] ?? m.game;
        const home = mine?.home ? snap.world.items[mine.home] : null;
        const status = mine ? (home ? `${defOf(home)?.name ?? '집'}에 살아요` : '집이 없어요') : have >= need ? `입주비 ${costText({ m: fee.money, w: fee.wood, s: fee.stone })}` : `${game} ${have}/${need}판`;
        const btn = homeId
          ? `<button class="btn small" data-in="${m.id}" ${mine || have >= need ? '' : 'disabled'}>${mine?.home === homeId ? '나가기' : '들이기'}</button>`
          : mine?.home ? `<button class="btn small" data-out="${m.id}">나가기</button>` : '';
        return `<div class="mon-card ${m.rare ? 'rare' : ''}">${monsterFace(m.id)}<span class="nm">${m.name}${m.rare ? ' <em>희귀</em>' : ''}<small>${status}</small></span>${btn}</div>`;
      }).join('');
      root.innerHTML = `<p class="hint">기본 주민(십이지)은 집이 차면 저절로 살아요. 몬스터는 그 게임을 한 판 수(일반 ${MONSTER_PLAYS.common} · 희귀 ${MONSTER_PLAYS.rare})로 입주해요. 희귀 주민은 근처 가게 수입 +5% · 서리 방어.</p>
        ${!homeId && !homes.length ? '<p class="hint">먼저 집(초가집 · 아파트 …)을 지어 주세요</p>' : ''}<div class="mons">${cards}</div>`;
      root.querySelectorAll<HTMLButtonElement>('[data-in]').forEach((b) => b.addEventListener('click', async () => {
        const mine = snap.profile.monsters.find((x) => x.id === b.dataset.in);
        const to = mine?.home === homeId ? null : homeId;
        if (await act('monster', [b.dataset.in, to])) toast(to ? '입주했어요' : '집에서 나왔어요');
      }));
      root.querySelectorAll<HTMLButtonElement>('[data-out]').forEach((b) => b.addEventListener('click', async () => {
        if (await act('monster', [b.dataset.out, null])) toast('집에서 나왔어요');
      }));
    });
  }

  // ---- 소식 ----
  function showNews() {
    newsSeen = Math.max(newsSeen, ...snap.profile.news.map((n) => n.t), 0);
    try {
      localStorage.setItem(`openvillage:newsSeen:${snap.me}`, String(newsSeen));
    } catch {
      /* 무시 */
    }
    refresh();
    openSheet('📰 소식', (root) => {
      const n = snap.profile.news;
      root.innerHTML = n.length
        ? `<ul class="news">${n.map((x, i) => `<li><small>${new Date(x.t).toLocaleString('ko-KR', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })}</small>${x.by && x.by !== '*' ? `<b data-nobrand>${esc(nameOf(x.by))}</b> · ` : ''}${esc(x.text)}${x.by ? ` <button class="link" data-go="${i}">보러 가기</button>` : ''}${x.rv && x.by && (snap.profile.revenge[x.by] ?? 0) > api.now() ? ` <button class="btn small" data-rv="${i}">🔥 복수하기</button>` : ''}</li>`).join('')}</ul>`
        : '<p class="hint">아직 소식이 없어요</p>';
      root.querySelectorAll<HTMLButtonElement>('[data-go]').forEach((b) => b.addEventListener('click', () => {
        const by = snap.profile.news[Number(b.dataset.go)]?.by;
        const target = Object.values(snap.world.items).find((p) => p.o === by && defOf(p));
        closeSheet();
        if (target) map.center(target.x, target.y);
        else toast('그 이웃의 건물이 없어요');
      }));
      // 복수하기: 그 도둑의 건물 중 지금 쌓인 것이 가장 많은 곳으로
      root.querySelectorAll<HTMLButtonElement>('[data-rv]').forEach((b) => b.addEventListener('click', () => {
        const by = snap.profile.news[Number(b.dataset.rv)]?.by;
        const t = api.now();
        const stock = (p: Placed) => (p.taken || p.heist ? -1 : pendingOf(snap.world, p, t) - Math.floor(p.bank));
        const target = Object.values(snap.world.items).filter((p) => p.o === by && isReady(p) && (defOf(p)?.income ?? 0) > 0).sort((p, q) => stock(q) - stock(p))[0];
        closeSheet();
        if (!target) return toast('그 이웃에게는 털 건물이 없어요');
        map.center(target.x, target.y);
        showItem(target.id);
      }));
    });
  }

  // ---- 하루 마을 이벤트: 황금 작물 · 떠돌이 상인 ----
  async function showEvent() {
    const ev = eventNow(snap.world, api.now());
    if (!ev) return;
    if (ev.k === 'gold') {
      const s = await act('grab');
      const r = s?.out.grab as { money?: number } | undefined;
      if (r) {
        toast(`🌟 황금 작물을 찾았어요! 💰${fmt(r.money ?? 0)}`, 4000);
        sound?.play('coin');
      }
      return;
    }
    map.select({ x: ev.x, y: ev.y, s: 1 });
    openSheet('🧳 떠돌이 상인', (root) => {
      const p = snap.profile;
      const done = p.tradeDay === kstDay(api.now());
      const deals: [string, string, string, number, number][] = [
        ['wood2stone', '🪵 → 🪨', '목재를 돌로 1:1', CONST.merchant_swap_max, p.wood],
        ['stone2wood', '🪨 → 🪵', '돌을 목재로 1:1', CONST.merchant_swap_max, p.stone],
        ['buywood', '💰 → 🪵', `목재 사기 (1개 💰${MERCHANT_PRICE} · ${CONST.merchant_discount_pct}% 싸게)`, CONST.merchant_buy_max, Math.floor(p.money / MERCHANT_PRICE)],
        ['buystone', '💰 → 🪨', `돌 사기 (1개 💰${MERCHANT_PRICE} · ${CONST.merchant_discount_pct}% 싸게)`, CONST.merchant_buy_max, Math.floor(p.money / MERCHANT_PRICE)],
      ];
      root.innerHTML = `<p class="hint">오늘 자정까지 마을에 머물러요. <b>하루 한 번</b>, 하나만 골라 거래할 수 있어요.${done ? ' <span class="warn">오늘은 이미 거래했어요.</span>' : ''}</p>
        <div class="cards">${deals.map(([k, icon, text, max, have]) => {
          const n = Math.min(max, have);
          return `<div class="card"><span class="thumb">${icon.split(' ')[0]}</span><span class="nm">${icon}<small>${text} · ${max}개까지</small></span>
            <span class="give">${[10, n].filter((v, i, arr) => v > 0 && v <= n && arr.indexOf(v) === i).map((v) => `<button class="btn small" data-trade="${k}" data-n="${v}" ${done ? 'disabled' : ''}>${v}개</button>`).join('') || '<small class="why">모자라요</small>'}</span></div>`;
        }).join('')}</div>`;
      root.querySelectorAll<HTMLButtonElement>('[data-trade]').forEach((b) => b.addEventListener('click', async () => {
        const s = await act('trade', [b.dataset.trade, Number(b.dataset.n)]);
        const r = s?.out.trade as { kind?: string; n?: number; cost?: number } | undefined;
        if (r) {
          toast(`🧳 거래했어요: ${r.kind === 'wood2stone' ? `🪵${r.n} → 🪨${r.n}` : r.kind === 'stone2wood' ? `🪨${r.n} → 🪵${r.n}` : `💰${fmt(r.cost ?? 0)} → ${r.kind === 'buywood' ? '🪵' : '🪨'}${r.n}`}`, 3500);
          sound?.play('coin');
        }
      }));
    });
    revealUnderSheet({ x: ev.x, y: ev.y, s: 1 });
  }

  // ---- 이웃 순위 (화면만): 내 건물에서 10칸 안에 건물이 있는 사람들 — 땅 위 발전도 합 (남이 철거해 남은 keep 은 뺀다) ----
  function showNeighbors() {
    openSheet('🏘️ 이웃 순위', (root) => {
      const w = snap.world;
      const all = Object.values(w.items).filter((p) => p.o !== VILLAGE_OWNER);
      const mine = all.filter((p) => p.o === snap.me && defOf(p));
      const box = (p: Placed) => ({ x: p.x, y: p.y, s: defOf(p)?.size ?? 1 });
      const near = new Set<string>([snap.me]);
      for (const p of all) {
        if (near.has(p.o) || !defOf(p)) continue;
        if (mine.some((m) => gap(box(m), box(p)) <= CONST.neighbor_range)) near.add(p.o);
      }
      const dev = new Map<string, number>();
      for (const p of all) if (near.has(p.o)) dev.set(p.o, (dev.get(p.o) ?? 0) + p.dev);
      if (!dev.has(snap.me)) dev.set(snap.me, 0);
      const rows = [...dev].sort((a, b) => b[1] - a[1] || (a[0] === snap.me ? -1 : 1));
      root.innerHTML = `<p class="hint">내 건물에서 ${CONST.neighbor_range}칸 안에 건물이 있는 이웃이에요. 발전도는 <b>땅 위 기준</b> (지금 서 있는 건물 · 장식의 합).</p>
        ${mine.length ? '' : '<p class="hint">먼저 건물을 지으면 이웃이 생겨요</p>'}
        <ol class="donors near" data-nobrand>${rows.map(([u, v]) => `<li class="${u === snap.me ? 'me' : ''}"><b>${esc(nameOf(u))}</b>${isWanted(w, u, api.now()) ? ' 📜' : ''}<span>⭐ ${fmt(v)}${u === snap.me ? '' : ` <button class="link" data-near="${esc(u)}">보러 가기</button>`}</span></li>`).join('')}</ol>
        ${rows.length <= 1 ? '<p class="hint">아직 가까운 이웃이 없어요</p>' : ''}`;
      root.querySelectorAll<HTMLButtonElement>('[data-near]').forEach((b) => b.addEventListener('click', () => {
        const theirs = all.filter((p) => p.o === b.dataset.near && defOf(p));
        // 내 건물에서 가장 가까운 그 이웃의 건물로
        const target = theirs.sort((p, q) => Math.min(...mine.map((m) => gap(box(m), box(p)))) - Math.min(...mine.map((m) => gap(box(m), box(q)))))[0];
        closeSheet();
        if (target) {
          map.center(target.x, target.y);
          showItem(target.id);
        }
      }));
    });
  }

  // ---- 수배판: 지난 주 서리왕 ----
  function showWanted() {
    openSheet('📜 도둑 수배판', (root) => {
      const t = api.now();
      const w = snap.world;
      const wanted = w.wanted && w.wanted.key === kstWeek(t) ? w.wanted : null;
      const top = Object.entries(w.week.seori).sort((a, b) => b[1] - a[1]).slice(0, 3);
      const topHtml = top.length
        ? `<ol class="donors" data-nobrand>${top.map(([u, n]) => `<li><b>${esc(nameOf(u))}</b><span>서리 ${n}번</span></li>`).join('')}</ol>`
        : '<p class="hint">이번 주에는 아직 서리한 사람이 없어요</p>';
      root.innerHTML = `${wanted
        ? `<div class="poster" data-nobrand><small>WANTED · 수배</small><b>${esc(wanted.uid === snap.me ? '나!' : nameOf(wanted.uid))}</b><span>지난 주 서리 ${wanted.n}번</span></div>
          <p>${wanted.uid === snap.me ? '내가 지난 주 서리왕이에요. 이번 주 동안 <b>내 건물은 2배로 털려요</b> — 허수아비 · CCTV 로 막고, 🚨 알림이 뜨면 바로 잡으세요!' : `이번 주 동안 이 사람의 건물을 서리하면 <b>${CONST.wanted_mul}배</b>로 가져와요 (최대 100%).`}</p>
          ${wanted.uid !== snap.me ? '<div class="acts"><button class="btn primary" id="goWanted">그 집 보러 가기</button></div>' : ''}`
        : '<p class="hint">이번 주에는 수배된 사람이 없어요.</p>'}
        <p class="hint">매주 월요일, 지난 주에 서리를 가장 많이 한 사람이 수배돼요. 이번 주 서리 순위:</p>${topHtml}`;
      root.querySelector('#goWanted')?.addEventListener('click', () => {
        const stock = (p: Placed) => (p.taken || p.heist ? -1 : pendingOf(w, p, t) - Math.floor(p.bank));
        const target = Object.values(w.items).filter((p) => p.o === wanted!.uid && defOf(p)).sort((p, q) => stock(q) - stock(p))[0];
        closeSheet();
        if (!target) return toast('그 사람의 건물이 없어요');
        map.center(target.x, target.y);
        showItem(target.id);
      });
    });
  }

  // ---- 함께 짓는 축제탑 ----
  function showCoop() {
    const c0 = snap.world.coop;
    if (!c0) return toast('지금은 함께 짓는 축제탑이 없어요');
    map.center(c0.x + 1, c0.y + 1);
    openSheet('🎪 함께 짓는 마을 축제탑', (root) => {
      const c = snap.world.coop;
      if (!c) {
        closeSheet();
        return toast('🎪 축제탑이 완성됐어요!', 4000);
      }
      const p = snap.profile;
      const rows: ['money' | 'wood' | 'stone', 'm' | 'w' | 's', string, number[]][] = [['money', 'm', '💰', [1000, 10000]], ['wood', 'w', '🪵', [10, 100]], ['stone', 's', '🪨', [10, 100]]];
      const total = Object.values(c.donors).reduce((a, b) => a + b, 0);
      const mine = c.donors[snap.me] ?? 0;
      const donors = Object.entries(c.donors).sort((a, b) => b[1] - a[1]).slice(0, 10);
      root.innerHTML = `<p class="hint">모두가 재료를 모아 짓는 마을의 탑이에요. 다 모이면 탑이 서고, <b>낸 비율만큼 발전도 ${CONST.coop_dev}</b> 을 나눠 받아요 (최소 1). 탑 근처 2칸 가게는 수입 +${CONST.park_pct}%.</p>
        ${rows.map(([kind, key, icon, steps]) => {
          const left = c.need[key] - c.got[key];
          const have = p[kind];
          const btn = (n: number, label: string) => `<button class="btn small" data-give="${kind}" data-n="${n}" ${left > 0 && have > 0 && n > 0 ? '' : 'disabled'}>${label}</button>`;
          return `<div class="coop-row"><span>${icon} ${fmt(c.got[key])} / ${fmt(c.need[key])}</span><i class="meter"><i style="width:${Math.min(100, (c.got[key] / Math.max(1, c.need[key])) * 100)}%"></i></i>
            <span class="give">${left > 0 ? steps.map((n) => btn(Math.min(n, have, left), `+${fmt(n)}`)).join('') + btn(Math.min(have, left), '모두') : '<small>다 모였어요</small>'}</span></div>`;
        }).join('')}
        <p>${mine ? `내 기부 💰 ${fmt(mine)} 어치 · 지금 완성되면 발전도 +${Math.max(1, Math.floor((mine * CONST.coop_dev) / Math.max(1, total)))}` : '아직 기부하지 않았어요'}</p>
        <ol class="donors" data-nobrand>${donors.map(([u, v]) => `<li><b>${esc(nameOf(u))}</b><span>💰 ${fmt(v)} 어치</span></li>`).join('')}</ol>`;
      root.querySelectorAll<HTMLButtonElement>('[data-give]').forEach((b) => b.addEventListener('click', async () => {
        const n = Number(b.dataset.n);
        if (b.textContent === '모두' && !confirm('가진 것을 필요한 만큼 모두 기부할까요?')) return;
        const s = await act('donate', [b.dataset.give, n]);
        const r = s?.out.donate as { n?: number; done?: boolean } | undefined;
        if (r) {
          toast(r.done ? '🎪 축제탑이 완성됐어요! 발전도는 소식으로 와요' : `기부했어요 (+${fmt(r.n ?? 0)})`, r.done ? 4000 : 2000);
          sound?.play(r.done ? 'coin' : 'click');
        }
      }));
    });
  }

  // ---- 규칙 ----
  function showHelp() {
    if (snap.profile.tut === 4) {
      void act('tutorial', ['rules']).then((s) => {
        // 첫걸음 끝: 받은 돈과 다음 목표 (띠가 사라지기만 하면 무엇을 받았는지 · 이제 무엇을 할지 모른다)
        if (s?.profile.tut === TUT_DONE) toast(`🎉 첫걸음 끝! 💰${fmt(CONST.tutorial_money)} 을 받았어요 · 다음 목표: 우물 · 정자 같은 공공 건물로 발전도 ${STAGE_DEV[1]} → 도심 건물이 열려요`, 6000);
      });
    }
    openSheet('❓ 오픈빌리지 규칙', (root) => {
      root.innerHTML = `<div class="help">
        <p><b>모두가 같이 쓰는 땅</b>에 각자 건물을 지어요. 공사를 시작하면 그 칸에 '공사 중' 울타리가 서고, 다른 사람은 그 칸에 지을 수 없어요.</p>
        <p><b>돈 버는 법</b>: 건물 수입 · 논밭 수확 · 다른 사람 가게 알바(하루 ${CONST.alba_per_day}번, 미니게임) · 서리 · 폐가 철거 자재 · 매일 첫 접속 💰${CONST.attend_money}.</p>
        <p><b>발전도</b>는 수입이 없는 건물(공공 · 장식)을 지어야 올라요. ${STAGE_DEV[1]} → 도심, ${STAGE_DEV[2]} → 미래, ${LANDMARK_DEV.join(' / ')} → 랜드마크 1 · 2 · 3개.</p>
        <p><b>가게 수입</b>: 3칸 안에 집이 없으면 50%. 주민 1명 +2%(희귀 +5%, 최대 50%), 도로에 맞닿으면 +5%, 2칸 안 공공 건물 +10%.</p>
        <p><b>강화</b>: 1 → 2 → 3단계 (수입 ×1.5 · ×2). <b>재건축</b>: 그 자리에서 같거나 더 높은 단계 건물로 — 발전도를 넘겨받아요.</p>
        <p><b>서리</b>: 남의 건물에 쌓인 것의 ${CONST.seori_pct}% (허수아비 35% · CCTV 25% · 희귀 주민 30%). 하루 ${CONST.seori_per_day}번, 같은 이웃은 하루 한 번. 가입 3일 동안은 서리를 하지도 당하지도 않아요.</p>
        <p><b>현장 잡기</b>: 서리는 ${CONST.heist_ms / 1000}초 걸려요. 그 사이 주인이 🚨 [잡으러 가기]를 누르면 없던 일이 되고, 도둑은 가져가려던 것의 ${CONST.catch_fine_pct}% 를 벌금으로 물어요. <b>복수 서리</b>: 서리당하면 하루 동안 그 사람에게 횟수 제한 없이 한 번 되갚을 수 있어요 (소식의 🔥 복수하기).</p>
        <p><b>수배판</b>: 매주 월요일, 지난 주 서리왕이 📜 수배돼요. 이번 주 동안 그 사람 건물은 ${CONST.wanted_mul}배로 털려요. 랭킹에서 이번 주 서리왕 · 잡기왕을 볼 수 있어요.</p>
        <p><b>흔적</b>: 이웃 건물에 💗 하트(그 건물 수입 +${CONST.heart_pct}%, 3개까지 · 7일)나 ✏️ 낙서(주인이 지워요)를 남길 수 있어요. 하루 ${CONST.mark_per_day}번.</p>
        <p><b>트로피 장식</b>: 시아피구 리그에서 우승하거나 시아공성전에서 별 · 대전 등급을 올리면, 짓기 창의 🏆 트로피에서 우승컵 · 깃발을 놓을 수 있어요 (한 사람에 하나씩).</p>
        <p><b>하루 이벤트</b>: 한국 시간 낮 ${CONST.event_from_hour}시 ~ 자정, 마을 어딘가에 ✨ 황금 작물(먼저 찾아 누른 한 사람이 💰${GOLD_MONEY.map((n) => fmt(n)).join(' / ')} — 농촌 / 도심 / 미래)이나 🧳 떠돌이 상인(목재 ↔ 돌 교환 ${CONST.merchant_swap_max}개, 싸게 사기 ${CONST.merchant_buy_max}개 · 하루 한 번)이 나타나요. 지도를 둘러보며 찾아보세요.</p>
        <p><b>이웃 순위</b>: 🏘️ 이웃 단추 — 내 건물에서 ${CONST.neighbor_range}칸 안의 이웃끼리 땅 위 발전도를 겨뤄요.</p>
        <p><b>마을 축제탑</b>: 땅이 반 넘게 차면 가운데 근처에 모두가 함께 짓는 탑 자리가 생겨요. 💰${fmt(CONST.coop_money)} · 🪵${fmt(CONST.coop_wood)} · 🪨${fmt(CONST.coop_stone)} 이 모이면 서고, 낸 비율만큼 발전도 ${CONST.coop_dev} 을 나눠 받아요.</p>
        <p><b>3일 규칙</b>: 3일 동안 들어오지 않으면 모든 건물이 폐가가 되어 누구나 철거할 수 있어요 (주인은 쓴 비용의 ${CONST.refund_pct}% 를 돌려받아요). 직접 철거하면 그 건물의 발전도가 빠져요.</p>
        <p>땅이 ${CONST.expand_pct}% 차면 바깥으로 한 줄씩 넓어져요. 요일마다 할인 ${CONST.discount_pct}%: 월 · 금 공공, 화 주거, 수 가게, 목 생산, 토 미래, 일 꾸미기 · 장식.</p></div>`;
    });
  }

  // ---- 단추 ----
  $('#bCollect').addEventListener('click', async () => {
    const t = api.now();
    const ids = myBuildings(snap.world, snap.me).filter((p) => defOf(p)!.income > 0 && pendingOf(snap.world, p, t) > 0).map((p) => p.id);
    if (!ids.length) return toast('수확할 것이 없어요');
    const s = await act('collect', [ids]);
    if (s) {
      toast(gotText(s.out.got));
      sound?.play('coin');
    }
  });
  $('#bHome').addEventListener('click', () => {
    const mine = myBuildings(snap.world, snap.me);
    if (!mine.length) return map.center(0, 0);
    const p = mine[Math.floor(Math.random() * mine.length)];
    map.center(p.x, p.y);
  });
  $('#bNews').addEventListener('click', showNews);
  $('#bMon').addEventListener('click', () => showMonsters(null));
  $('#bRank').addEventListener('click', async () => {
    if (api.kind === 'local' || !(await openWorldRanking(snap.me, 'openvillage'))) toast('랭킹은 로그인해서 볼 수 있어요');
  });
  $('#bHelp').addEventListener('click', showHelp);
  $('#bWanted').addEventListener('click', showWanted);
  $('#bCoop').addEventListener('click', showCoop);
  $('#bNear').addEventListener('click', showNeighbors);
  $('#bSet').addEventListener('click', () => {
    if (sound) sound.openSoundSettings();
  });
  $('#alarmGo').addEventListener('click', () => {
    if (alarmItem) void catchIt(alarmItem);
  });
  $('#tutSkip').addEventListener('click', () => void act('tutorial', ['skip']));
  $('#tutGo').addEventListener('click', () => {
    if (snap.profile.tut === 4) return showHelp();
    if (leftToday(snap.profile, api.now()).alba <= 0) return toast('오늘 알바를 다 했어요 · 내일 다시 해 보세요');
    const shop = nearestAlba();
    if (!shop) return toast('아직 알바할 수 있는 이웃 가게가 없어요 · 이웃이 가게를 지으면 할 수 있어요', 4000);
    map.center(shop.x, shop.y);
    showItem(shop.id);
  });

  // 처음: 내 건물 쪽으로 (없으면 가운데)
  const mine = myBuildings(snap.world, snap.me)[0];
  map.center(mine?.x ?? 0, mine?.y ?? 0);
  refresh();
  const news = snap.profile.news.filter((n) => n.t > newsSeen);
  if (news.length) toast(`새 소식 ${news.length}개: ${news[0].text}`);

  // 다른 사람이 지은 것 · 쌓이는 양: 30초마다 다시 읽는다 (창을 보고 있을 때만)
  const poll = setInterval(() => {
    if (document.visibilityState === 'visible' && !document.querySelector('.mg-wrap')) void act('state', [], true);
  }, 30_000);
  // 뒤로 가기 캐시(bfcache)에 들어갈 때는 타이머를 남긴다 (돌아오면 그대로 이어지고, 한 번 바로 다시 읽는다)
  window.addEventListener('pagehide', (e) => {
    if (e.persisted) return;
    clearInterval(poll);
    clearInterval(heistTimer);
    clearTimeout(jobTimer);
  });
  window.addEventListener('pageshow', (e) => {
    if (e.persisted) void act('state', [], true);
  });
}
