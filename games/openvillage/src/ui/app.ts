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
  josa, onSale, rebuildFits, saleOf, seoriPctFor, slotsLeft, upCost, type GameState, type Placed,
} from '../../../../supabase/functions/_shared/openvillage/rules.ts';
import { ApiError, reasonText, type Api, type Snapshot } from '../net/api';
import { loadSound, openWorldRanking, worldHome, zodiacFace, type SoundModule } from '../net/world';
import { monsterArt, thumb } from './art';
import { bump, confetti, countTo, flyTo, pop } from './fx';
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
      <div class="busy hidden" id="busy" role="status" aria-label="서버를 기다리는 중"></div>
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
    // (서리 알림도 창이 떠 있을 때는 위에 있다)
    const tops = [$('#tut'), $('#alarm')].filter((e) => !e.classList.contains('hidden') && e.offsetTop < 300).map((e) => e.offsetTop + e.offsetHeight + 6);
    t.style.top = tops.length ? `${Math.max(120, ...tops)}px` : '';
    t.classList.remove('hidden');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => t.classList.add('hidden'), ms);
  };
  /** 서버가 받아 준 동작: 한 줄 알림 + 딸깍 소리 */
  const done = (msg: string) => {
    toast(msg);
    sound?.play('click');
  };

  // ---- 동작: 한 번에 하나씩 ----
  let chain: Promise<unknown> = Promise.resolve();
  /** 서버가 'same device' 로 알바를 거절한 가게 id (같은 집 와이파이의 가족 등) — 이 화면에서는 [가게 찾기]가 다시 고르지 않는다 */
  const sameNetShops = new Set<string>();
  /** 서버 답이 늦을 때(0.4초 넘게) 위쪽에 흐르는 줄을 보여 준다 — 누른 것이 먹혔는지 알 수 있게. 조용한 다시 읽기(30초마다)는 빼고 센다 */
  let waiting = 0;
  let waitTimer = 0;
  const waitOn = () => {
    if (waiting++ === 0) waitTimer = window.setTimeout(() => $('#busy').classList.remove('hidden'), 400);
  };
  const waitOff = () => {
    if (--waiting > 0) return;
    clearTimeout(waitTimer);
    $('#busy').classList.add('hidden');
  };
  const act = (action: string, args: unknown[] = [], quiet = false): Promise<Snapshot | null> => {
    if (!quiet) waitOn();
    const run = chain.then(async () => {
      try {
        const s = await api.act(action, args);
        const prev = snap;
        snap = s;
        refresh();
        cheer(prev, s);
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
      } finally {
        if (!quiet) waitOff();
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
    rev: () => snap,
    me: () => snap.me,
    now: () => api.now(),
    onTap: (x, y) => tapCell(x, y),
    monstersAt: (homeId) => snap.profile.monsters.filter((m) => m.home === homeId).map((m) => m.id),
    // 창 · 미니게임이 떠 있으면 주민은 멈춘다 (가려진 지도를 계속 다시 그리지 않게)
    paused: () => !!document.querySelector('.sheet-wrap, .mg-wrap'),
  });

  // ---- 화면 효과 (규칙과 무관) ----
  /** 방금 끝난 내 공사: 건물이 통통 튀고 색종이 · 함께 짓던 축제탑이 완성되면 큰 색종이 */
  function cheer(prev: Snapshot, now: Snapshot) {
    let done = 0;
    for (const p of Object.values(now.world.items)) {
      if (p.o !== now.me || p.job || !prev.world.items[p.id]?.job) continue;
      map.celebrate(p.id);
      const at = map.spot(p.id);
      if (at && done < 3 && !document.querySelector('.mg-wrap')) confetti(at.x, at.y + 10);
      done += 1;
    }
    if (done && !document.querySelector('.mg-wrap')) sound?.play('goal');
    if (prev.world.coop && !now.world.coop) {
      confetti(0, 0, true);
      sound?.play('win');
    }
  }
  /** 위 상태 줄 숫자: 늘면 세어 올리고 통통 (처음 · 줄 때는 바로) */
  const shown: Record<string, number> = {};
  function hudNum(sel: string, v: number, text: (n: number) => string) {
    const el = $(sel);
    const from = shown[sel];
    shown[sel] = v;
    if (from === undefined || v <= from) return void countTo(el, v, v, text);
    countTo(el, from, v, text);
    bump(el);
  }
  /** 수확: 건물 위로 '+N' 이 뜨고 아이콘이 위 상태 줄로 날아간다. before = 수확 직전에 잰 건물별 쌓인 양 */
  function harvestFx(before: { id: string; n: number; res?: string }[]) {
    let i = 0;
    for (const b of before) {
      const at = map.spot(b.id);
      if (!at || b.n <= 0) continue;
      if (i >= 8) break;
      const icon = b.res === 'wood' ? '🪵' : b.res === 'stone' ? '🪨' : '💰';
      pop(at.x, at.y, `+${fmt(b.n)}`, i * 60);
      flyTo(at.x, at.y + 6, $(b.res === 'wood' ? '#pWood' : b.res === 'stone' ? '#pStone' : '#pMoney'), icon, i < 3 ? 3 : 1, i * 60);
      i += 1;
    }
  }
  /** 수확 직전에 잰 건물별 쌓인 양 (효과에만 쓴다 — 실제 양은 서버가 돌려준다) */
  const pendingNow = (ids: string[]) => {
    const t = api.now();
    return ids.map((id) => {
      const p = snap.world.items[id];
      return { id, n: p ? Math.floor(pendingOf(snap.world, p, t)) : 0, res: p ? defOf(p)?.res : undefined };
    });
  };

  // ---- 위 상태 줄 · 튜토리얼 ----
  let newsSeen = Number(localStorage.getItem(`openvillage:newsSeen:${first.me}`) ?? 0);
  function refresh() {
    const p = snap.profile;
    hudNum('#pMoney', p.money, (n) => `💰 ${fmt(n)}`);
    hudNum('#pWood', p.wood, (n) => `🪵 ${fmt(n)}`);
    hudNum('#pStone', p.stone, (n) => `🪨 ${fmt(n)}`);
    const nextStage = p.stage < 2 ? STAGE_DEV[p.stage + 1] : null;
    $('#pDev').textContent = `⭐ ${fmt(p.dev)} · ${STAGE_NAMES[p.stage]}${nextStage ? ` (다음 ${nextStage})` : ''}`;
    hudNum('#pCoin', snap.coins, (n) => `🪙 ${fmt(n)}`);
    const t = api.now();
    paintToday(t);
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
    // 서리 알림을 창 위로 올릴 때 쓸 상태 줄 높이
    $('.ov').style.setProperty('--hud-h', `${$('.hud').offsetHeight}px`);
    map.draw();
    sheetRefresh?.();
    watchJobs();
    watchHeists();
  }

  /** 오늘의 마을 이벤트: [칩 글, 눌렀을 때 문장] (위치는 알려 주지 않는다 — 지도에서 찾는다) */
  function eventChip(t: number): [string, string] | null {
    const e = snap.world.event;
    if (!e || e.day !== kstDay(t)) return null;
    if (kstHour(t) < CONST.event_from_hour) return [`⏰ ${CONST.event_from_hour}시`, `✨ 낮 ${CONST.event_from_hour}시에 마을에 무슨 일이 생겨요`];
    if (e.k === 'merchant') return snap.profile.tradeDay === e.day ? ['🧳 거래 끝', '🧳 떠돌이 상인과 거래했어요'] : ['🧳 상인!', '🧳 오늘 마을 어딘가에 떠돌이 상인이!'];
    return e.by === snap.me ? ['🌟 찾았어요', '🌟 오늘의 황금 작물은 내가 찾았어요'] : e.by ? ['🌟 끝', `🌟 황금 작물은 ${josa(nameOf(e.by), '이', '가')} 가져갔어요`] : ['🌟 황금 작물!', '✨ 오늘 마을 어딘가에 황금 작물이!'];
  }
  /** 오늘 줄: 날씨 · 할인 · 이벤트 칩 (한 줄). 칩을 누르면 문장으로 알려 준다 */
  let todayKey = '';
  const SALE_SHORT: Record<ReturnType<typeof saleOf>, string> = { public: '공공', home: '주거', shop: '가게', prod: '생산', future: '미래', deco: '꾸미기' };
  function paintToday(t: number) {
    const w = weatherOf(t), sale = saleOf(t), ev = eventChip(t);
    const wName = WEATHER_NAMES[w];
    const chips: [string, string, string][] = [
      ['w', w === 'rain' ? `🌧️ 밭 +${CONST.rain_pct}%` : wName, `오늘 날씨: ${wName}`],
      ['sale', `🏷️ ${SALE_SHORT[sale]} −${CONST.discount_pct}%`, `오늘 할인: ${SALE_NAMES[sale]} ${CONST.discount_pct}%`],
    ];
    if (ev) chips.push(['ev', ev[0], ev[1]]);
    const key = JSON.stringify(chips);
    if (key === todayKey) return;
    todayKey = key;
    const box = $('#today');
    box.replaceChildren(...chips.map(([k, label, say]) => {
      const b = document.createElement('button');
      b.className = `chip ${k}`;
      b.textContent = label;
      b.setAttribute('aria-label', say);
      b.onclick = () => toast(say);
      return b;
    }));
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
    if (mine) $('#alarmText').textContent = `🚨 ${josa(nameOf(mine.heist!.by), '이', '가')} 내 ${josa(defOf(mine)?.name ?? '건물', '을', '를')} 털고 있어요! (${Math.ceil(heistLeft(mine, t) / 1000)}초)`;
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
      toast(`🚨 잡았다! ${r?.by ? `${nameOf(r.by)}에게서 ` : ''}벌금 💰${fmt(r?.fine ?? 0)} 받았어요`, 4000);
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
        return `논밭 짓는 중 · ${end > t ? `${dur(end - t)} 남음` : '곧 끝나요'} (앱을 닫아도 계속 지어요)`;
      }
      const ready = fields.filter((b) => isReady(b));
      if (ready.length && !ready.some((b) => pendingOf(snap.world, b, t) > 0)) {
        const mins = Math.min(...ready.map((b) => {
          const rate = rateOf(snap.world, b, t);
          return rate > 0 ? ((1 + b.taken) / rate) * 60 - (t - b.acc) / MIN : 1;
        }));
        return `곡식이 자라는 중 · 약 ${dur(Math.max(1, mins) * MIN)} 뒤 💰 방울이 뜨면 눌러요`;
      }
    }
    if (step === 3 && leftToday(snap.profile, t).alba <= 0) return '오늘 알바는 다 했어요 · 내일 이웃 가게에서 해 보세요';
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
    openSheet('🔨 짓기', (root) => {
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
            d.trophy && !TROPHY_NEED[d.trophy].ok(snap.trophy) ? '조건을 못 채웠어요'
              : d.trophy && have.has(d.id) ? '이미 놓았어요'
                : !near ? '내 건물에서 멀어요' : d.stage > p.stage ? `발전도 ${STAGE_DEV[d.stage as 1 | 2]}에 열려요` : !fits(snap.world, x, y, 1) ? '자리가 없어요' : null))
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
            if (!why && !fits(snap.world, x, y, d.size)) why = `빈 ${d.size}×${d.size}칸이 필요해요`;
            if (!why && slots <= 0) why = `공사는 ${CONST.build_slots}개까지예요`;
            return buildCard(d, t, why);
          })
          .join('');
      }
      root.innerHTML = `<div class="tabs">${tabs.map(([k, n]) => `<button class="${k === tab ? 'on' : ''}" data-tab="${k}">${n}</button>`).join('')}</div>
        <p class="hint">${tab === 'b3' ? `종류마다 마을에 하나 · 🪙 ${LANDMARK_COIN.join(' / ')} · 많을수록 하루 유지비` : tab === 'trophy' ? '다른 게임에서 조건을 채우면 놓는 장식 · 한 사람 하나씩' : tab === 'road' ? `맞닿은 가게 수입 +${CONST.road_pct}% · 바로 놓여요 · 내 건물 ${CONST.deco_range}칸 안` : tab === 'deco' ? `공사 없이 바로 놓여요 · 내 건물 ${CONST.deco_range}칸 안` : `동시 공사 ${CONST.build_slots - slots}/${CONST.build_slots} · 큰 건물은 고른 칸이 왼쪽 위`}</p>
        <div class="cards">${list}</div>`;
      root.querySelectorAll<HTMLButtonElement>('[data-tab]').forEach((b) => b.addEventListener('click', () => {
        tab = b.dataset.tab as Tab;
        sheetRefresh?.();
      }));
      root.querySelectorAll<HTMLButtonElement>('[data-build]').forEach((b) => b.addEventListener('click', async () => {
        const d = BUILDING_BY_ID[b.dataset.build!];
        if (d.kind === 'landmark' && !confirm(`${josa(d.name, '을', '를')} 해피코인 ${LANDMARK_COIN[landmarksOf(snap.world, snap.me)]}개로 지을까요?`)) return;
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
          toast(`${josa(d.name, '을', '를')} 놓았어요`);
        }
      }));
    });
    map.select({ x, y, s: 1 });
    revealUnderSheet({ x, y, s: 1 });
  }
  /** 카드 설명 줄: 조각마다 줄이 갈리지 않게 */
  const segs = (parts: (string | false | null | undefined)[]) => parts.filter(Boolean).map((s) => `<i>${s}</i>`).join(' · ');
  function buildCard(d: BuildingDef, t: number, why: string | null): string {
    const c = buildCost(gs(), d, t);
    const sale = onSale(t, d);
    const effect = d.kind === 'public' || d.kind === 'landmark' ? `발전도 +${d.dev}` : `시간당 ${d.res === 'wood' ? '🪵' : d.res === 'stone' ? '🪨' : '💰'}${d.income}`;
    const extra = d.guard ? `서리 방어 ${d.guard.range}칸` : d.needs === 'parking' ? '주차장 필요' : d.alba ? `알바 ${MINIGAME_NAMES[d.alba]}` : '';
    // 랜드마크: 재료 + 해피코인 (지금 가진 개수에 따라)
    const coin = d.kind === 'landmark' ? `🪙${LANDMARK_COIN[Math.min(landmarksOf(snap.world, snap.me), LANDMARK_COIN.length - 1)]}` : '';
    const cost = [c.m || c.w || c.s || !coin ? costText(c) : '', coin].filter(Boolean).join(' ');
    return `<button class="card" data-build="${d.id}" ${why ? 'disabled' : ''}>${thumb(d.id)}<span class="nm"><b>${d.name}${sale ? ' <em>할인</em>' : ''}</b><small>${segs([`${d.size}×${d.size}`, dur(buildMs(d, t)), d.kind === 'home' && `주민 ${d.homes}명`, effect, extra])}</small></span>
      <span class="cost">${why ? `<small class="why">${why}</small>` : cost}</span></button>`;
  }
  function decoCard(d: DecoDef, t: number, why: string | null): string {
    const m = decoCost(d, t);
    return `<button class="card" data-deco="${d.id}" ${why ? 'disabled' : ''}>${thumb(d.id)}<span class="nm"><b>${d.name}${m < d.money ? ' <em>할인</em>' : ''}</b><small>${segs(d.road ? [`${STAGE_NAMES[d.stage]} 바닥`] : [`발전도 +${d.dev}`, d.trophy && TROPHY_NEED[d.trophy].text])}</small></span>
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
      if (it.o !== snap.me) return othersSheet(root, it);
      // 다시 읽을 때(30초마다)도 펼쳐 둔 재건축 목록은 그대로 둔다
      const open = !!root.querySelector('.re-list:not(.hidden)');
      mineSheet(root, it);
      if (open && !it.job) root.querySelector('.re-list')?.classList.remove('hidden');
    });
    // openSheet 가 고른 칸을 지우므로 그 뒤에
    map.select({ x: first.x, y: first.y, s: d0?.size ?? 1 });
    revealUnderSheet({ x: first.x, y: first.y, s: d0?.size ?? 1 });
  }

  function jobLine(it: Placed): string {
    if (!it.job) return '';
    const left = it.job.end - api.now();
    const what = it.job.k === 'up' ? `${it.lv + 1}단계로 강화 중` : it.job.k === 're' ? `${josa(BUILDING_BY_ID[it.job.to!]?.name ?? '새 건물', '으로', '로')} 재건축 중` : '짓는 중';
    return `<p class="job">🔨 ${what} · ${left > 0 ? `${dur(left)} 남음` : '곧 끝나요'}</p>`;
  }

  function mineSheet(root: HTMLElement, it: Placed) {
    const d = defOf(it);
    const t = api.now();
    if (!d) {
      const dd = decoOf(it)!;
      root.innerHTML = `<div class="info">${thumb(it.t)}<div><b>내 ${dd.road ? '바닥' : '장식'}</b><small>${dd.road ? `맞닿은 가게 수입 +${CONST.road_pct}%` : `발전도 +${it.dev}`}</small></div></div>
        <div class="acts"><button class="btn danger" id="del">치우기</button></div>`;
      root.querySelector('#del')!.addEventListener('click', async () => {
        if (!confirm(`${josa(dd.name, '을', '를')} 치울까요? 돈은 돌려받지 못해요${it.dev ? `. 발전도가 ${it.dev} 줄어요` : ''}.`)) return;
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
      <div class="info">${thumb(it.t)}<div><b>내 건물 · ${it.lv}단계</b><small>${STAGE_NAMES[d.stage]} · ${d.size}×${d.size}${it.dev ? ` · 발전도 +${it.dev}` : ''}</small></div></div>
      ${jobLine(it)}
      ${heistLeft(it, t) > 0 ? `<p class="warn" data-nobrand>🚨 ${esc(josa(nameOf(it.heist!.by), '이', '가'))} 털고 있어요! (${Math.ceil(heistLeft(it, t) / 1000)}초) <button class="btn small primary" id="catch">잡기</button></p>` : ''}
      ${d.income > 0 && isReady(it) ? `<p>시간당 ${unit}${+rate.toFixed(1)} · 쌓인 것 ${unit}${fmt(pend)}${it.taken ? ` <span class="warn">(털림 −${fmt(it.taken)})</span>` : ''}</p>` : ''}
      ${d.kind === 'home' && isReady(it) ? `<p>주민 ${cap}명 ${residentsHtml(cap, living.map((m) => m.id))}</p>` : ''}
      <div class="acts">
        ${d.income > 0 && isReady(it) ? `<button class="btn primary" id="get" ${pend > 0 ? '' : 'disabled'}>수확</button>` : ''}
        ${canUp ? `<button class="btn" id="up">강화 → ${it.lv + 1}단계<small>${costText(upC!)}</small></button>` : ''}
        ${isReady(it) && !it.job && d.kind !== 'landmark' && rebuildTo.length ? '<button class="btn" id="re">재건축</button>' : ''}
        ${d.kind === 'home' && isReady(it) ? '<button class="btn" id="mon">👾 몬스터 들이기</button>' : ''}
        <button class="btn danger" id="del">철거</button>
      </div>
      ${marksLine(it, t, true)}
      ${isWanted(snap.world, snap.me, t) && d.income > 0 ? `<p class="warn">📜 내가 수배 중 · 이번 주 내 건물은 ${CONST.wanted_mul}배로 털려요</p>` : ''}
      ${d.income > 0 ? weekLine(snap.me) : ''}
      <div class="tints"><small>꾸미기 (🪙${CONST.paint_coin})</small>${TINTS.map((c, i) => `<button class="tint ${i === it.tint ? 'on' : ''}" data-tint="${i}" style="background:${c || d.color}"></button>`).join('')}</div>
      <div class="re-list hidden"><p class="hint">발전도는 그대로 · 목재 · 돌 50% 돌려받아요</p>${rebuildTo.map((x) => {
        const ok = rebuildFits(gs(), it, x.size);
        return `<button class="card" data-re="${x.id}" ${ok ? '' : 'disabled'}>${thumb(x.id)}<span class="nm">${x.name}<small>${STAGE_NAMES[x.stage]} · ${x.size}×${x.size} · ${dur(buildMs(x, t))}</small></span><span class="cost">${ok ? costText(buildCost(gs(), x, t)) : '<small class="why">자리가 모자라요</small>'}</span></button>`;
      }).join('')}</div>`;
    root.querySelector('#catch')?.addEventListener('click', () => void catchIt(it.id));
    root.querySelector('#wipe')?.addEventListener('click', async () => {
      if (await act('wipe', [it.id])) done('낙서를 지웠어요');
    });
    root.querySelector('#get')?.addEventListener('click', async () => {
      const before = pendingNow([it.id]);
      const s = await act('collect', [[it.id]]);
      if (s) {
        toast(gotText(s.out.got));
        harvestFx(before);
        sound?.play('coin');
      }
    });
    root.querySelector('#up')?.addEventListener('click', async () => {
      if (await act('upgrade', [it.id])) done('강화를 시작했어요');
    });
    root.querySelector('#re')?.addEventListener('click', () => {
      const list = root.querySelector<HTMLElement>('.re-list')!;
      list.classList.toggle('hidden');
      if (!list.classList.contains('hidden')) list.scrollIntoView({ block: 'nearest' });
    });
    root.querySelectorAll<HTMLButtonElement>('[data-re]').forEach((b) => b.addEventListener('click', async () => {
      const to = BUILDING_BY_ID[b.dataset.re!];
      if (!confirm(`${josa(d.name, '을', '를')} ${josa(to.name, '으로', '로')} 재건축할까요? 발전도는 그대로, 목재 · 돌은 50% 돌려받아요.`)) return;
      if (await act('rebuild', [it.id, to.id])) done('재건축을 시작했어요');
    }));
    root.querySelector('#mon')?.addEventListener('click', () => showMonsters(it.id));
    root.querySelector('#del')!.addEventListener('click', async () => {
      if (!confirm(`${josa(d.name, '을', '를')} 철거할까요?${it.dev ? ` 발전도가 ${it.dev} 줄어요 (재건축하면 그대로예요).` : ''}`)) return;
      if (await act('demolish', [it.id])) {
        closeSheet();
        done('철거했어요');
      }
    });
    root.querySelectorAll<HTMLButtonElement>('[data-tint]').forEach((b) => b.addEventListener('click', async () => {
      const i = Number(b.dataset.tint);
      if (i === it.tint) return;
      if (!confirm(`해피코인 ${CONST.paint_coin}개로 색을 바꿀까요?`)) return;
      if (await act('paint', [it.id, i])) done('색을 바꿨어요');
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
    root.innerHTML = `<div class="info">${thumb(it.t)}<div><b>모두의 건물</b><small>2칸 안 가게 수입 +${CONST.park_pct}% · 철거 · 서리 못 해요</small></div></div>
      <p class="hint">함께 지은 사람들</p>
      <ol class="donors" data-nobrand>${donors.map(([u, v]) => `<li><b>${esc(nameOf(u))}</b><span>💰${fmt(v)}어치</span></li>`).join('') || '<li>기록이 없어요</li>'}</ol>`;
  }

  function othersSheet(root: HTMLElement, it: Placed) {
    if (it.o === VILLAGE_OWNER) return festivalSheet(root, it);
    const d = defOf(it);
    const t = api.now();
    const age = ageOf(snap.world, it.o, t);
    const left = leftToday(snap.profile, t);
    const ageText = age === 'ruin' ? '<span class="warn">🏚️ 폐가 · 3일 넘게 비워서 철거할 수 있어요</span>' : age === 'old' ? '<span class="warn">낡음 · 2일 넘게 비웠어요</span>' : '';
    const dd = decoOf(it);
    const what = d ? '건물' : dd?.road ? '바닥' : '장식';
    const unit = d?.res === 'wood' ? '🪵' : d?.res === 'stone' ? '🪨' : '💰';
    const owner = `<b data-nobrand>${esc(nameOf(it.o))}님의 ${what}</b><small>${d ? `${it.lv}단계 · ${STAGE_NAMES[d.stage]}` : it.dev ? `발전도 +${it.dev}` : ''}</small>`;
    let acts = '';
    if (d && isReady(it) && d.alba && age !== 'ruin') {
      const done = snap.profile.albaDone.includes(it.id) && snap.profile.day === kstDay(t);
      acts += `<button class="btn primary" id="alba" ${left.alba > 0 && !done ? '' : 'disabled'}>알바 · ${MINIGAME_NAMES[d.alba]}<small>품삯 💰${Math.round(ALBA_WAGE[d.stage] / 2)}~${ALBA_WAGE[d.stage]} · ${done ? '오늘 이미 했어요' : `오늘 ${left.alba}번 남음`}</small></button>`;
    }
    if (d && isReady(it) && d.income > 0) {
      const pend = Math.max(0, pendingOf(snap.world, it, t) - Math.floor(it.bank));
      const pct = seoriPctFor(snap.world, it, t);
      const wantedTag = isWanted(snap.world, it.o, t) ? ` (📜 ${CONST.wanted_mul}배)` : '';
      // 복수 서리: 나를 턴 사람에게는 하루 횟수 · 같은 이웃 제한 없이 한 번
      const revenge = (snap.profile.revenge[it.o] ?? 0) > t;
      const busy = !!it.taken || !!it.heist;
      const can = !busy && pend > 0 && (revenge || (left.seori > 0 && !(snap.profile.day === kstDay(t) && snap.profile.seoriDone.includes(it.o))));
      acts += `<button class="btn" id="seori" ${can ? '' : 'disabled'}>${revenge ? '🔥 복수 서리' : '서리'}<small>${heistLeft(it, t) > 0 ? (it.heist!.by === snap.me ? `내가 털고 있어요 (${Math.ceil(heistLeft(it, t) / 1000)}초)` : '누가 털고 있어요') : busy ? '이미 털렸어요' : pend <= 0 ? '쌓인 것이 없어요' : `약 ${unit}${fmt((pend * pct) / 100)}${wantedTag} · ${CONST.heist_ms / 1000}초`} · ${revenge && left.seori <= 0 ? '복수 한 번' : `오늘 ${left.seori}번 남음`}</small></button>`;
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
      acts += `<button class="btn danger" id="del" ${left.demolish > 0 ? '' : 'disabled'}>철거<small>철거비 💰${fmt(fee)} · 🪵🪨 절반 받아요 · 오늘 ${left.demolish}번 남음</small></button>`;
    }
    root.innerHTML = `<div class="info">${thumb(it.t)}<div>${owner}</div></div>
      ${ageText ? `<p>${ageText}</p>` : ''}${d ? jobLine(it) : ''}
      ${d?.kind === 'home' && isReady(it) ? `<p>주민 ${homesAt(d, it.lv)}명${it.rare ? ' · 희귀 주민 (근처 서리 방어)' : ''}</p>` : ''}
      ${marksLine(it, t, false)}
      ${d && d.income > 0 && isWanted(snap.world, it.o, t) ? `<p class="warn">📜 수배 중 · 이번 주는 ${CONST.wanted_mul}배로 털 수 있어요</p>` : ''}
      <div class="acts">${acts || `<p class="hint">${age === 'ruin' ? '' : d && !isReady(it) ? '아직 짓는 중이에요' : '구경만 할 수 있어요'}</p>`}</div>
      ${d && d.income > 0 ? weekLine(it.o) : ''}`;
    root.querySelectorAll<HTMLButtonElement>('[data-mark]').forEach((b) => b.addEventListener('click', async () => {
      const k = b.dataset.mark!;
      if (await act('mark', [it.id, k])) {
        toast(k === 'heart' ? '💗 하트를 남겼어요' : '✏️ 낙서를 남겼어요');
        sound?.play('click');
      }
    }));
    root.querySelector('#alba')?.addEventListener('click', async () => {
      const score = await playMinigame(d!.alba!, d!.name, (name) => sound?.play(name));
      if (score === null) return;
      const s = await act('alba', [it.id, score]);
      if (s) {
        const a = s.out.alba as { wage?: number } | undefined;
        toast(`알바 품삯 💰${fmt(a?.wage ?? 0)} 받았어요${s.out.coinGot === false ? ' (해피코인은 잠시 뒤 다음 알바부터 받아요)' : s.out.coinGot === true ? ' · 🪙+1' : ''}`);
        sound?.play('coin');
      }
    });
    root.querySelector('#seori')?.addEventListener('click', async () => {
      if (!confirm(`서리할까요? ${CONST.heist_ms / 1000}초 걸려요. 그 사이 주인에게 잡히면 벌금(가져가려던 것의 ${CONST.catch_fine_pct}%)을 내요.`)) return;
      const owner = it.o;
      const s = await act('seori', [it.id]);
      if (s) {
        const r = s.out.seori as { n?: number; res?: string; until?: number; revenge?: boolean } | undefined;
        const until = r?.until ?? api.now() + CONST.heist_ms;
        toast(`${r?.revenge ? '🔥 복수 서리' : '서리'} 시작! ${CONST.heist_ms / 1000}초 뒤 ${r?.res === 'wood' ? '🪵' : r?.res === 'stone' ? '🪨' : '💰'}${fmt(r?.n ?? 0)} 가져와요 (잡히면 벌금)`, 4000);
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
      if (!confirm(`이 폐가를 철거할까요? 주인은 쓴 비용의 ${CONST.refund_pct}%를 돌려받아요.`)) return;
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
    return parts.length ? `수확 ${parts.join(' ')}` : '수확할 것이 없어요';
  };

  // ---- 주민 (몬스터) ----
  function showMonsters(homeId: string | null = null) {
    openSheet(homeId ? '👾 몬스터 들이기' : '👾 몬스터 주민', (root) => {
      const homes = myBuildings(snap.world, snap.me).filter((h) => defOf(h)!.kind === 'home' && isReady(h));
      const cards = MONSTERS.map((m) => {
        const mine = snap.profile.monsters.find((x) => x.id === m.id);
        const need = m.rare ? MONSTER_PLAYS.rare : MONSTER_PLAYS.common;
        const have = snap.plays[m.game] ?? 0;
        const fee = m.rare ? MONSTER_FEE.rare : MONSTER_FEE.common;
        const game = { defense: '시아디펜스', survival: '시아서바이벌', card: '시아카드배틀', dungeon: '시아던전' }[m.game] ?? m.game;
        const home = mine?.home ? snap.world.items[mine.home] : null;
        const status = mine ? (home ? `${defOf(home)?.name ?? '집'}에 살아요` : '살 집을 기다려요') : have >= need ? `입주비 ${costText({ m: fee.money, w: fee.wood, s: fee.stone })}` : `${game} ${have}/${need}판`;
        const btn = homeId
          ? `<button class="btn small" data-in="${m.id}" ${mine || have >= need ? '' : 'disabled'}>${mine?.home === homeId ? '내보내기' : '들이기'}</button>`
          : mine?.home ? `<button class="btn small" data-out="${m.id}">내보내기</button>` : '';
        return `<div class="mon-card ${m.rare ? 'rare' : ''}">${monsterFace(m.id)}<span class="nm">${m.name}${m.rare ? ' <em>희귀</em>' : ''}<small>${status}</small></span>${btn}</div>`;
      }).join('');
      root.innerHTML = `<p class="hint">각 게임을 일반 ${MONSTER_PLAYS.common}판 · 희귀 ${MONSTER_PLAYS.rare}판 하면 들일 수 있어요<br/>${homeId ? '' : homes.length ? '내 집을 눌러 [몬스터 들이기] · ' : '먼저 초가집 같은 집을 지어 주세요 · '}희귀는 근처 가게 수입 +${CONST.rare_res_pct}% · 서리 방어</p>
        <div class="mons">${cards}</div>`;
      root.querySelectorAll<HTMLButtonElement>('[data-in]').forEach((b) => b.addEventListener('click', async () => {
        const mine = snap.profile.monsters.find((x) => x.id === b.dataset.in);
        const to = mine?.home === homeId ? null : homeId;
        if (await act('monster', [b.dataset.in, to])) done(to ? '입주했어요' : '집에서 내보냈어요');
      }));
      root.querySelectorAll<HTMLButtonElement>('[data-out]').forEach((b) => b.addEventListener('click', async () => {
        if (await act('monster', [b.dataset.out, null])) done('집에서 내보냈어요');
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
        ? `<ul class="news">${n.map((x, i) => `<li><small>${new Date(x.t).toLocaleString('ko-KR', { month: 'numeric', day: 'numeric', hour: 'numeric', minute: '2-digit' })}</small>${x.by && x.by !== '*' ? `<b data-nobrand>${esc(nameOf(x.by))}</b> · ` : ''}${esc(x.text)}${x.by ? ` <button class="link" data-go="${i}">보러 가기</button>` : ''}${x.rv && x.by && (snap.profile.revenge[x.by] ?? 0) > api.now() ? ` <button class="btn small" data-rv="${i}">🔥 복수하기</button>` : ''}</li>`).join('')}</ul>`
        : '<p class="hint empty">📭 아직 소식이 없어요</p>';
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
        const box = $('#map').getBoundingClientRect();
        confetti(box.left + box.width / 2, box.top + box.height / 2);
      }
      return;
    }
    map.select({ x: ev.x, y: ev.y, s: 1 });
    openSheet('🧳 떠돌이 상인', (root) => {
      const p = snap.profile;
      const done = p.tradeDay === kstDay(api.now());
      const deals: [string, string, string, number, number][] = [
        ['wood2stone', '🪵 → 🪨', '목재를 돌로 바꾸기', CONST.merchant_swap_max, p.wood],
        ['stone2wood', '🪨 → 🪵', '돌을 목재로 바꾸기', CONST.merchant_swap_max, p.stone],
        ['buywood', '💰 → 🪵', `목재 사기 · 1개 💰${MERCHANT_PRICE} (${CONST.merchant_discount_pct}% 할인)`, CONST.merchant_buy_max, Math.floor(p.money / MERCHANT_PRICE)],
        ['buystone', '💰 → 🪨', `돌 사기 · 1개 💰${MERCHANT_PRICE} (${CONST.merchant_discount_pct}% 할인)`, CONST.merchant_buy_max, Math.floor(p.money / MERCHANT_PRICE)],
      ];
      root.innerHTML = `<p class="hint">${done ? '<span class="warn">오늘은 이미 거래했어요 · 내일 또 만나요</span>' : '오늘 자정까지 · <b>하루 한 번</b>, 하나만 골라요'}</p>
        <div class="cards">${deals.map(([k, icon, text, max, have]) => {
          const n = Math.min(max, have);
          return `<div class="card"><span class="thumb">${icon.split(' ')[0]}</span><span class="nm"><b>${icon}</b><small>${text}</small></span>
            <span class="give">${[10, n].filter((v, i, arr) => v > 0 && v <= n && arr.indexOf(v) === i).map((v) => `<button class="btn small" data-trade="${k}" data-n="${v}" ${done ? 'disabled' : ''}>${v}개</button>`).join('') || '<small class="why">모자라요</small>'}</span></div>`;
        }).join('')}</div>`;
      root.querySelectorAll<HTMLButtonElement>('[data-trade]').forEach((b) => b.addEventListener('click', async () => {
        const s = await act('trade', [b.dataset.trade, Number(b.dataset.n)]);
        const r = s?.out.trade as { kind?: string; n?: number; cost?: number } | undefined;
        if (r) {
          toast(`🧳 거래 완료! ${r.kind === 'wood2stone' ? `🪵${r.n} → 🪨${r.n}` : r.kind === 'stone2wood' ? `🪨${r.n} → 🪵${r.n}` : `💰${fmt(r.cost ?? 0)} → ${r.kind === 'buywood' ? '🪵' : '🪨'}${r.n}`}`, 3500);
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
      root.innerHTML = `<p class="hint">내 건물 ${CONST.neighbor_range}칸 안 이웃 · 지금 땅 위에 있는 건물 · 장식의 발전도</p>
        <ol class="donors near" data-nobrand>${rows.map(([u, v]) => `<li class="${u === snap.me ? 'me' : ''}"><b>${esc(nameOf(u))}</b>${isWanted(w, u, api.now()) ? ' 📜' : ''}<span>⭐ ${fmt(v)}${u === snap.me ? '' : ` <button class="link" data-near="${esc(u)}">보러 가기</button>`}</span></li>`).join('')}</ol>
        ${!mine.length ? '<p class="hint empty">🏗️ 먼저 건물을 지으면 이웃이 생겨요</p>' : rows.length <= 1 ? '<p class="hint empty">🌱 아직 가까운 이웃이 없어요</p>' : ''}`;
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
        : '<p class="hint empty">😇 아직 서리한 사람이 없어요</p>';
      root.innerHTML = `${wanted
        ? `<div class="poster" data-nobrand><small>WANTED · 수배</small><b>${esc(wanted.uid === snap.me ? '나!' : nameOf(wanted.uid))}</b><span>지난주 서리 ${wanted.n}번</span></div>
          <p>${wanted.uid === snap.me ? `이번 주 <b>내 건물은 ${CONST.wanted_mul}배로 털려요.</b> 🚨 알림이 뜨면 바로 잡으세요!` : `이번 주 이 사람의 건물은 <b>${CONST.wanted_mul}배</b>로 털 수 있어요.`}</p>
          ${wanted.uid !== snap.me ? '<div class="acts"><button class="btn primary" id="goWanted">그 집 보러 가기</button></div>' : ''}`
        : '<p class="hint empty">🕊️ 이번 주에는 수배된 사람이 없어요</p>'}
        <p class="hint">매주 월요일, 지난주 서리왕이 수배돼요</p><p class="sub">이번 주 서리 순위</p>${topHtml}`;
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
    if (!c0) return toast('지금은 짓고 있는 축제탑이 없어요');
    map.center(c0.x + 1, c0.y + 1);
    openSheet('🎪 함께 짓는 축제탑', (root) => {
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
      root.innerHTML = `<p class="hint"><b>낸 만큼 발전도 ${CONST.coop_dev}</b> 나눔 · 완성되면 2칸 안 가게 수입 +${CONST.park_pct}%</p>
        ${rows.map(([kind, key, icon, steps]) => {
          const left = c.need[key] - c.got[key];
          const have = p[kind];
          const btn = (n: number, label: string) => `<button class="btn small" data-give="${kind}" data-n="${n}" ${left > 0 && have > 0 && n > 0 ? '' : 'disabled'}>${label}</button>`;
          return `<div class="coop-row"><span>${icon} ${fmt(c.got[key])} / ${fmt(c.need[key])}</span><i class="meter"><i style="width:${Math.min(100, (c.got[key] / Math.max(1, c.need[key])) * 100)}%"></i></i>
            <span class="give">${left > 0 ? steps.map((n) => btn(Math.min(n, have, left), `+${fmt(n)}`)).join('') + btn(Math.min(have, left), '모두') : '<small>다 모였어요</small>'}</span></div>`;
        }).join('')}
        <p>${mine ? `내 기부 💰${fmt(mine)}어치 · 지금 완성되면 발전도 +${Math.max(1, Math.floor((mine * CONST.coop_dev) / Math.max(1, total)))}` : '아직 기부하지 않았어요'}</p>
        <ol class="donors" data-nobrand>${donors.map(([u, v]) => `<li><b>${esc(nameOf(u))}</b><span>💰${fmt(v)}어치</span></li>`).join('')}</ol>`;
      root.querySelectorAll<HTMLButtonElement>('[data-give]').forEach((b) => b.addEventListener('click', async () => {
        const n = Number(b.dataset.n);
        if (b.textContent === '모두' && !confirm(`${{ money: '💰', wood: '🪵', stone: '🪨' }[b.dataset.give!] ?? ''}${fmt(n)} 모두 기부할까요?`)) return;
        const s = await act('donate', [b.dataset.give, n]);
        const r = s?.out.donate as { n?: number; done?: boolean } | undefined;
        if (r) {
          toast(r.done ? '🎪 축제탑 완성! 발전도는 📰 소식으로 와요' : `기부했어요 (+${fmt(r.n ?? 0)})`, r.done ? 4000 : 2000);
          // 완성 축하(색종이 · 소리)는 cheer 가 한다
          if (!r.done) sound?.play('click');
        }
      }));
    });
  }

  // ---- 규칙 ----
  function showHelp() {
    if (snap.profile.tut === 4) {
      void act('tutorial', ['rules']).then((s) => {
        // 첫걸음 끝: 받은 돈과 다음 목표 (띠가 사라지기만 하면 무엇을 받았는지 · 이제 무엇을 할지 모른다)
        if (s?.profile.tut === TUT_DONE) {
          toast(`🎉 첫걸음 끝! 💰${fmt(CONST.tutorial_money)} 받았어요 · 다음: 우물 · 정자를 지어 발전도 ${STAGE_DEV[1]} → 도심`, 6000);
          confetti(0, 0, true);
          sound?.play('win');
        }
      });
    }
    openSheet('❓ 규칙', (root) => {
      const row = (icon: string, title: string, text: string) => `<li><i>${icon}</i><div><b>${title}</b><span>${text}</span></div></li>`;
      root.innerHTML = `<ul class="help">${[
        row('🔨', '짓기', '모두가 같이 쓰는 땅이에요. 빈 칸을 눌러 지으면 그 칸은 내 자리!'),
        row('💰', '돈 벌기', `수확 · 이웃 가게 알바(하루 ${CONST.alba_per_day}번) · 서리 · 폐가 철거 · 매일 첫 접속 💰${CONST.attend_money}`),
        row('⭐', '발전도', `공공 건물 · 장식을 지으면 올라요. ${STAGE_DEV[1]} 도심 · ${STAGE_DEV[2]} 미래 · ${LANDMARK_DEV.join(' / ')} 랜드마크`),
        row('🏪', '가게 수입', `${CONST.res_range}칸 안에 집이 없으면 ${CONST.no_home_pct}% · 주민 1명 +${CONST.res_pct}% (희귀 +${CONST.rare_res_pct}%, 최대 ${CONST.res_max_pct}%) · 도로 +${CONST.road_pct}% · ${CONST.park_range}칸 안 공공 건물 +${CONST.park_pct}%`),
        row('⏫', '강화 · 재건축', `강화는 ${MAX_LEVEL}단계까지 (수입 ×1.5 · ×2). 재건축은 같거나 높은 단계로, 발전도는 그대로`),
        row('🥷', '서리', `이웃 건물에 쌓인 것의 ${CONST.seori_pct}%를 ${CONST.heist_ms / 1000}초 뒤 가져와요 (허수아비 35% · CCTV 25% · 희귀 주민 30%). 하루 ${CONST.seori_per_day}번 · 한 이웃에 하루 한 번 · 가입 3일 동안은 서로 못 해요`),
        row('🚨', '잡기 · 복수', `${CONST.heist_ms / 1000}초 안에 주인이 [잡기]를 누르면 없던 일이 되고, 도둑은 벌금 ${CONST.catch_fine_pct}%. 털렸다면 하루 동안 📰 소식에서 🔥 복수 한 번`),
        row('📜', '수배', `매주 월요일, 지난주 서리왕이 수배돼요. 그 주에는 ${CONST.wanted_mul}배로 털려요`),
        row('💗', '흔적', `이웃 건물에 하트(수입 +${CONST.heart_pct}%, 7일)나 낙서(주인이 지워요). 하루 ${CONST.mark_per_day}번 · 건물마다 ${CONST.mark_max}개`),
        row('✨', '하루 이벤트', `낮 ${CONST.event_from_hour}시 ~ 자정, 마을 어딘가에 황금 작물(먼저 누른 한 사람 💰${GOLD_MONEY.map((n) => fmt(n)).join(' / ')})이나 떠돌이 상인(하루 한 번 거래)`),
        row('🎪', '축제탑', `땅이 반 넘게 차면 함께 짓는 탑 자리가 생겨요. 💰${fmt(CONST.coop_money)} · 🪵${fmt(CONST.coop_wood)} · 🪨${fmt(CONST.coop_stone)} 모으면 완성 · 낸 만큼 발전도 ${CONST.coop_dev} 나눔`),
        row('🏘️', '이웃 순위', `${CONST.neighbor_range}칸 안 이웃끼리 땅 위 발전도 겨루기 (오른쪽 🏘️ 단추)`),
        row('🏆', '트로피 장식', '시아피구 리그 우승 · 시아공성전 별 · 대전 등급으로 여는 장식 (짓기 → 🏆 트로피)'),
        row('🏚️', '3일 규칙', `3일 동안 안 들어오면 폐가가 되어 누구나 철거할 수 있어요 (주인은 쓴 비용의 ${CONST.refund_pct}% 환급)`),
        row('📅', `요일 할인 ${CONST.discount_pct}%`, '월 · 금 공공 · 화 주거 · 수 가게 · 목 생산 · 토 미래 · 일 꾸미기 · 장식'),
        row('🗺️', '땅 넓어짐', `땅이 ${CONST.expand_pct}% 차면 바깥으로 한 줄씩 넓어져요`),
      ].join('')}</ul>`;
    });
  }

  // ---- 단추 ----
  $('#bCollect').addEventListener('click', async () => {
    const t = api.now();
    const ids = myBuildings(snap.world, snap.me).filter((p) => defOf(p)!.income > 0 && pendingOf(snap.world, p, t) > 0).map((p) => p.id);
    if (!ids.length) return toast('수확할 것이 없어요');
    const before = pendingNow(ids);
    const s = await act('collect', [ids]);
    if (s) {
      toast(gotText(s.out.got));
      harvestFx(before);
      sound?.play('coin');
    }
  });
  // 아래 줄 · 옆 단추: 누르는 소리 (수확 · 설정은 제 소리가 있다)
  document.querySelectorAll('.bar > button:not(#bCollect):not(#bSet), .side > button').forEach((b) => b.addEventListener('click', () => sound?.play('click')));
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
    if (leftToday(snap.profile, api.now()).alba <= 0) return toast('오늘 알바는 다 했어요 · 내일 다시 해 보세요');
    const shop = nearestAlba();
    if (!shop) return toast('알바할 이웃 가게가 아직 없어요 · 이웃이 가게를 지으면 할 수 있어요', 4000);
    map.center(shop.x, shop.y);
    showItem(shop.id);
  });

  // 처음: 내 건물 쪽으로 (없으면 가운데)
  const mine = myBuildings(snap.world, snap.me)[0];
  map.center(mine?.x ?? 0, mine?.y ?? 0);
  refresh();
  const news = snap.profile.news.filter((n) => n.t > newsSeen);
  if (news.length) toast(`📰 새 소식 ${news.length}개`);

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
