/**
 * 이웃집 구경 (135, 시아마을 구경과 같은 방식): 다른 집사의 거실을 읽기 전용으로 본다.
 * 그 집의 가구 배치 · 벽지 · 바닥 · 창문 · 꽃병과 고양이들(털 색 · 성격 · 친밀도)을 내 방과 같은 그림(Furnishing · CatActor)과
 * 같은 고양이 머리(behavior.ts 의 think)로 그린다. 돌보기 · 상점 · 꾸미기는 없고, 서버에 쓰는 것은 👏 칭찬하기뿐이다.
 * 고양이를 누르면 이름 · 성격 · 친밀도 단계를 말풍선으로 보여 준다. 배고픔 · 감기 같은 상태는 보이지 않는다 (game/visit.ts 의 homeCat).
 * 받은 칭찬 알림 · 받은 칭찬 목록(openPraiseList)도 여기 있다 — room.ts 는 연결만.
 */
import { PERSONALITY, kstHour, loveLevel } from '../data/balance';
import { WINDOW_GLASS } from '../data/world.gen';
import { errorText, type NyangApi } from '../net/api';
import { levelsOf, type Cat, type Levels, type NyangState } from '../game/rules';
import { agoText, homeCat, praiseNotice, type Home, type PraiseInbox } from '../game/visit';
import { artImg, bgLayer, ratioOf, worldUrl } from './art';
import { freeSpot, think } from './behavior';
import { CatActor, catScale, type Spot2 } from './cat';
import { artUrl, coatDot, preloadColor, roomArtScale, setArtScale } from './catart';
import { esc, sfx, toast } from './common';
import { clamp, type CatView, type FurnView, type Prop, type RoomCtx, type TimeOfDay } from './ctx';
import { Furnishing, applyStyles, furnFoot } from './deco';
import { FloorGrid, findPath, type Rect } from './path';
import { foodBowl, litterBox, waterBowl } from './props';
import { isXmas, themeArt } from '../../../../shared/season.js';

const XMAS = isXmas();
/** 계절 꾸미기: 창밖 풍경이 계절 그림 (봄 벚꽃 · 여름 뭉게구름과 불꽃놀이 · 가을 단풍 · 겨울 눈; 아침은 낮, 해 질 녘은 밤 그림) · 방 왼쪽에 계절 소품 */
const ART = themeArt();
const SEASON_VIEW: Record<TimeOfDay, string> = { morning: `view-day-${ART.view}`, day: `view-day-${ART.view}`, dusk: `view-night-${ART.view}`, night: `view-night-${ART.view}` };
const SEASON_PROP = new URL('../../shared/' + ART.prop, location.href).href;

export interface VisitOpts {
  api: NyangApi;
  /** 구경할 집 (사용자 id) */
  userId: string;
  /** ← 내 집으로 */
  back: () => void;
}

/** 이웃집 화면을 연다. 집을 못 불러오면 알리고 back() */
export async function showVisit(root: HTMLElement, o: VisitOpts) {
  root.innerHTML = '<div class="connecting">이웃집에 가는 중…</div>';
  let home: Home;
  try {
    home = await o.api.visit(o.userId);
  } catch (e) {
    toast(errorText(e), 2600);
    return o.back();
  }
  mountVisit(root, o, home);
}

function mountVisit(root: HTMLElement, o: VisitOpts, first: Home) {
  const api = o.api;
  let home = first;
  const now = () => api.now();
  const t0 = Math.floor(now());
  const cats: Cat[] = home.cats.map((c) => homeCat(c, t0));
  const state: NyangState = {
    profile: { coins: 0, seq: 0, visitAt: t0, bonusDay: -1, careDays: 0, siaDay: -1, siaToday: 0, siaDue: 0, siaPaid: 0, sia: 0, items: {}, furniture: [], pseq: 0, pots: 0, buySeq: 0, layout: { ...home.layout, vase: home.layout.vase ?? undefined }, photoSeq: 0, attic: {}, releaseDay: -1, released: 0, keepRoom: 0, keepTop: 0 },
    cats, pots: [], album: [],
  };
  const catOf = (slot: number) => cats.find((c) => c.slot === slot) ?? cats[0];
  const lv = new Map<number, Levels>(cats.map((c) => [c.slot, levelsOf(c, t0)]));

  root.innerHTML = `
    <div class="screen visiting">
      <header class="topbar visit-top" data-nobrand>
        <span class="vt-ico" aria-hidden="true">🏠</span>
        <span class="vt-tx"><small id="vtWho"></small><b id="vtSub"></b></span>
      </header>
      <main class="stage" id="stage">
      <div class="slide solo">
      <div class="room" id="room">
        <div class="wall">
          <div class="wall-art" id="wallArt"></div>
          <div class="window" id="window"><div class="sky"></div><div class="view" id="view"></div><div class="sun"></div><div class="panes"></div><img class="frame" id="winFrame" alt="" draggable="false"><i class="curtain l"></i><i class="curtain r"></i><i class="rod"></i></div>
          <div class="door" id="door"><i></i>${artImg('furniture-door-closed', '', 'art closed')}${artImg('furniture-door-open', '', 'art open')}</div>
          <div class="baseboard"></div>
        </div>
        <div class="floor"><div class="floor-art" id="floorArt"></div></div>
        <img class="season-prop" src="${SEASON_PROP}" alt="" draggable="false">${XMAS ? artImg('objects-gift-box', '', 'xmas-gift') : ''}
        <div class="prop" id="pLitter" aria-hidden="true"><div class="pic">${artImg('objects-litter-box', litterBox(0))}</div></div>
        <div class="prop present hidden" id="pPresent"></div>
        <div class="night" id="night"></div>
      </div>
      </div>
      </main>
      <footer class="tray visit-bar">
        <button class="btn" id="vBack" type="button">← 내 집으로</button>
        <button class="btn primary" id="vPraise" type="button"></button>
      </footer>
    </div>`;
  const $ = <T extends HTMLElement = HTMLElement>(sel: string) => root.querySelector<T>(sel)!;
  const room = $('#room');
  applyStyles(room, home.layout);
  bgLayer($('#wallArt'), 'wall');
  bgLayer($('#floorArt'), 'floor');
  const winFrame = $<HTMLImageElement>('#winFrame');
  winFrame.onload = () => $('#window').classList.add('art');
  winFrame.onerror = () => winFrame.remove();
  winFrame.src = worldUrl('window');
  {
    const [gx, gy, gw, gh] = WINDOW_GLASS;
    $('#view').style.cssText = `left:${gx * 100}%;top:${gy * 100}%;width:${gw * 100}%;height:${gh * 100}%`;
    const di = $('#door').querySelector<HTMLImageElement>('img.closed');
    if (di?.complete && di.naturalWidth) $('#door').classList.add('art');
    else di?.addEventListener('load', () => ($('#door').classList.add('art'), layout()));
  }
  const timeOfDay = (): TimeOfDay => {
    const h = kstHour(Math.floor(now()));
    return h >= 6 && h < 10 ? 'morning' : h >= 10 && h < 17 ? 'day' : h >= 17 && h < 20 ? 'dusk' : 'night';
  };
  let shownView = '';
  const paintTime = () => {
    const tod = timeOfDay();
    room.dataset.time = tod;
    if (tod === shownView) return;
    shownView = tod;
    $('#view').style.backgroundImage = `url("${artUrl(`art/world/${SEASON_VIEW[tod]}.webp`)}")`;
  };

  // ---------- 물건: 화장실 · 고양이마다 밥그릇 · 물그릇 (모두 가득 · 깨끗 — 그림만, 누를 수 없다) ----------
  const props: Record<'litter' | 'present', Prop> = {
    litter: { el: $('#pLitter'), at: { x: 0.625, y: 0.17 }, w: 0.27, ratio: ratioOf('objects-litter-box') },
    present: { el: $('#pPresent'), at: { x: 0.45, y: 0.5 }, w: 0.13, ratio: 50 / 60 },
  };
  const bowls = new Map<number, { food: Prop; water: Prop }>();
  cats.forEach((c, i) => {
    const n = cats.length;
    const x = 0.01 + ((i + 0.5) * 0.27) / n;
    const w = Math.min(0.17, 0.34 / n);
    const dot = n > 1 ? `<i class="bowl-dot" style="--dot:${coatDot(c.color, c.pattern)}"></i>` : '';
    const mk = (html: string, water: boolean) => {
      const el = document.createElement('div');
      el.className = `prop bowl${water ? ' water' : ''}`;
      el.setAttribute('aria-hidden', 'true');
      el.innerHTML = `<div class="pic">${html}</div>${dot}`;
      room.append(el);
      return el;
    };
    bowls.set(c.slot, {
      food: { el: mk(artImg('objects-bowl-food-full', foodBowl(1)), false), at: { x, y: 0.58 }, w, ratio: ratioOf('objects-bowl-food-full') },
      water: { el: mk(artImg('objects-bowl-water-full', waterBowl(1, false)), true), at: { x, y: 0.79 }, w, ratio: ratioOf('objects-bowl-water-full') },
    });
  });
  const furnish = new Furnishing(room);
  furnish.sync(home.layout.items, home.layout.vase ?? undefined, true);
  const furnOf = (id: string): FurnView | undefined => furnish.views.find((v) => v.id === id);

  // ---------- 고양이 ----------
  const views: CatView[] = cats.map((c) => ({ slot: c.slot, actor: new CatActor(room, c.color, c.pattern, { x: 0.5, y: 0.7 }), nextMeow: 0, scene: null, behavior: null, mate: null }));

  // ---------- 배치 (room.ts 의 layout 과 같은 자리) ----------
  let W = 300;
  let H = 400;
  let artScaleWas = 0;
  const floorRect = () => ({ left: W * 0.06, top: H * 0.47, width: W * 0.88, height: H * 0.46 });
  const toScreen = (p: Spot2) => {
    const f = floorRect();
    return { x: f.left + p.x * f.width, y: f.top + p.y * f.height };
  };
  const toFloor = (cx: number, cy: number): Spot2 => {
    const r = room.getBoundingClientRect();
    const f = floorRect();
    return { x: clamp((cx - r.left - f.left) / f.width, 0.03, 0.97), y: clamp((cy - r.top - f.top) / f.height, 0, 1.02) };
  };
  function placeProp(p: Prop) {
    const s = toScreen(p.at);
    const w = W * p.w * (0.9 + 0.2 * p.at.y);
    p.el.style.width = `${w}px`;
    p.el.style.height = `${w * p.ratio}px`;
    p.el.style.transform = `translate(${s.x - w / 2}px, ${s.y - w * p.ratio}px)`;
    p.el.style.zIndex = String(Math.round(s.y));
  }
  function layout() {
    if (!room.isConnected) return;
    W = room.clientWidth;
    H = room.clientHeight;
    if (!(W > 0 && H > 0)) return;
    const wallH = H * 0.44;
    const winW = Math.min(W * 0.36, (wallH * 0.74) / ratioOf('window'));
    const win = $('#window');
    win.style.width = `${winW}px`;
    win.style.height = `${winW * ratioOf('window')}px`;
    win.style.left = `${W * 0.45 - winW / 2}px`;
    win.style.top = `${wallH * 0.1}px`;
    {
      const door = $('#door');
      const di = door.querySelector<HTMLImageElement>('img.closed');
      const aspect = di && di.naturalWidth ? di.naturalWidth / di.naturalHeight : 0.49;
      door.style.top = '';
      door.style.height = '';
      const boxH = door.getBoundingClientRect().height;
      const free = room.getBoundingClientRect().right - W * 0.03 - (win.getBoundingClientRect().right + W * 0.03);
      if (door.classList.contains('art') && boxH > 0 && aspect * boxH * 1.036 > free && free > 0) {
        door.style.top = 'auto';
        door.style.height = `${free / (aspect * 1.036)}px`;
      }
    }
    const f = floorRect();
    const sc = catScale(W, H);
    for (const v of views) v.actor.floor = { ...f, scale: sc };
    const k = sc * 1.08 * (window.devicePixelRatio || 1) * 1.2;
    if (Math.abs(k - artScaleWas) > 0.05) {
      artScaleWas = k;
      setArtScale(k);
      for (const c of cats) void preloadColor(c.color, c.pattern, roomArtScale());
    }
    for (const p of Object.values(props)) placeProp(p);
    for (const b of bowls.values()) placeProp(b.food), placeProp(b.water);
    furnish.layout({ W, H, toScreen, floor: f, wallH });
    const box = furnOf('box') ?? furnish.views.find((v) => v.f.use === 'box');
    if (box) box.el.style.zIndex = String(Number(box.el.style.zIndex) + 3);
  }
  // 길 찾기: 내 방(room.ts)과 같이 가구 · 그릇 · 화장실 발자리를 막힌 칸으로 (방 크기가 바뀌면 다시 만든다)
  let grid: FloorGrid | null = null;
  const careRects = (): Rect[] => {
    const foot = (p: Prop, back: number): Rect => {
      const half = ((p.w * (0.9 + 0.2 * p.at.y)) / 0.88 / 2) * 0.8;
      return { x0: p.at.x - half, x1: p.at.x + half, y0: p.at.y - back, y1: p.at.y + 0.01 };
    };
    const rs = [...bowls.values()].flatMap((b) => [foot(b.food, 0.06), foot(b.water, 0.06)]);
    return [...rs, foot(props.litter, 0.12)];
  };
  const floorGrid = () => (grid ??= new FloorGrid([...furnish.views.map(furnFoot).filter((r): r is Rect => !!r), ...careRects()]));
  for (const v of views) v.actor.planner = (from, to, enter) => findPath(floorGrid(), from, to, enter);
  const ro = new ResizeObserver(() => ((grid = null), layout()));
  ro.observe(room);
  layout();
  paintTime();

  // ---------- 고양이 머리에 줄 자리 (읽기 전용: 돌보기 · 도감 · 상점 · 사진은 아무것도 하지 않는다) ----------
  const tray = document.createElement('div');
  const ctx: RoomCtx = {
    api, room,
    state: () => state,
    cat: catOf,
    levels: (slot) => lv.get(slot) ?? levelsOf(catOf(slot), Math.floor(now())),
    level: (slot) => loveLevel(catOf(slot).love).level,
    apply: () => undefined,
    rewards: () => undefined,
    now,
    W: () => W,
    H: () => H,
    toScreen, toFloor,
    props,
    bowl: (slot) => bowls.get(slot) ?? bowls.values().next().value!,
    furn: furnOf,
    furnUse: (use) => furnish.views.filter((v) => v.f.use === use),
    views,
    timeOfDay,
    saw: () => undefined,
    busy: () => false,
    setBusy: () => undefined,
    tray: () => tray,
    walkTo: (v, to, then, fast = false) => void (v.actor.act = { kind: 'walk', to, speed: fast ? 330 : 150, then }),
    freeFloor: (p) => !floorGrid().isBlocked(p),
    layoutProps: layout,
    openShop: () => undefined,
    giveTreat: () => undefined,
    treatSlot: () => views[0].slot,
    view: () => 'room',
    place: () => 'living',
    photo: () => undefined,
  };
  for (const v of views) v.actor.pos = freeSpot(ctx, 0.1, 0.9, 0.35, 0.92);

  // 고양이 누르기: 이름 · 성격 · 친밀도 단계 (쓰다듬기 · 정보 창은 내 집에서만)
  for (const v of views) {
    v.actor.hit.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      e.stopPropagation();
      const c = catOf(v.slot);
      v.actor.say(`${c.name} · ${PERSONALITY[c.personality].name} · Lv${loveLevel(c.love).level}`, 2200);
      sfx('nyangMeow', { rate: 1.1 + Math.random() * 0.3, volume: 0.6 });
    });
  }

  // ---------- 위 띠 · 아래 띠 ----------
  function paintBars() {
    $('#vtWho').textContent = `${home.nickname || '이웃'} 님의 집을 구경하는 중`;
    $('#vtSub').textContent = `🐱 ${home.cats.map((c) => c.name).join(' · ')} · 👏 ${home.praiseCount.toLocaleString('ko-KR')}`;
    const bt = $<HTMLButtonElement>('#vPraise');
    bt.disabled = home.mine || home.praised || home.praiseLeft <= 0;
    bt.textContent = home.mine ? '내 집이에요' : home.praised ? '오늘 칭찬했어요 👏' : home.praiseLeft <= 0 ? '오늘 칭찬을 다 했어요' : `👏 칭찬하기 (${home.praiseLeft}번 남음)`;
  }
  paintBars();
  let praising = false;
  $('#vPraise').addEventListener('click', async () => {
    if (praising || home.mine || home.praised || home.praiseLeft <= 0) return;
    praising = true;
    sfx('click');
    try {
      const r = await api.praise(home.userId);
      if (!alive) return;
      home = r.visit;
      paintBars();
      sfx('nyangGift', { volume: 0.6 });
      toast(`${home.nickname || '이웃'} 님의 집을 칭찬했어요! (오늘 ${home.praiseLeft}번 남음)`, 2600);
      // 고양이들이 좋아한다
      for (const v of views) if (!v.scene) v.actor.say(['냥!', '♥', '냐앙~'][v.slot % 3], 1400);
    } catch (e) {
      toast(errorText(e), 2400);
    } finally {
      praising = false;
    }
  });
  $('#vBack').addEventListener('click', () => {
    sfx('click');
    dispose();
    o.back();
  });

  // ---------- 매 장면 ----------
  let alive = true;
  let last = performance.now();
  let tickAt = 0;
  const boxed = new Set<FurnView>();
  const boxNear = (p: Spot2) => furnish.views.find((f) => f.f.use === 'box' && Math.abs(f.at.x - p.x) < 0.08 && Math.abs(f.at.y - p.y) < 0.1);
  function frame(t: number) {
    if (!alive) return;
    if (!room.isConnected) return dispose();
    const dt = Math.min(100, t - last);
    last = t;
    for (const v of views) {
      const a = v.actor;
      if (!v.scene && ((a.act.kind === 'idle' && t >= a.act.until) || (a.act.kind === 'pose' && t >= a.act.until))) think(ctx, v, t);
      a.update(t, dt);
      const box = a.sink > 0 && !v.scene ? boxNear(a.pos) : undefined;
      if (box?.front) {
        const z = Number(a.el.style.zIndex) || 0;
        box.el.style.zIndex = String(z - 2);
        box.front.style.zIndex = String(z + 5);
        boxed.add(box);
      }
    }
    for (const fv of furnish.views) if (fv.front && fv.front.classList.contains('on') !== boxed.has(fv)) fv.front.classList.toggle('on', boxed.has(fv));
    boxed.clear();
    if (t > tickAt) {
      tickAt = t + 2000;
      paintTime();
    }
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
  function dispose() {
    alive = false;
    ro.disconnect();
  }
}

// ---------- 받은 칭찬 알림 · 목록 (room.ts 가 붙인다) ----------

export interface PraiseHost {
  api: NyangApi;
  /** 알림을 붙일 곳 (방 무대) */
  stage: HTMLElement;
  /** 그 집으로 구경 가기 (방을 닫고) */
  visit(userId: string): void;
  /** 지금 알림을 띄워도 되는지 (연출 · 꾸미기 중이 아니면) */
  calm(): boolean;
}

/** 들어왔을 때 받은 칭찬을 불러와 새 것이 있으면 무대 위에 한 줄 알림 — 누르면 답방(한 사람) · 목록(여러 사람), ✕ 는 다 봤음 */
export function mountPraiseNote(h: PraiseHost) {
  let inbox: PraiseInbox | null = null;
  const note = document.createElement('div');
  note.className = 'praise-note hidden';
  note.innerHTML = `<button class="pn-main" type="button"><em>👏</em><b data-nobrand></b><i class="tag"></i></button><button class="pn-x" type="button" aria-label="칭찬 알림 닫기">✕</button>`;
  h.stage.append(note);
  const seen = () => {
    // 화면에 보여 준 가장 최근 칭찬 시각까지만 '봤음' — 목록을 받은 같은 초에 온 칭찬을 못 본 채 지우지 않게
    const at = inbox ? (inbox.rows[0]?.at ?? inbox.seenAt) : undefined;
    inbox = null;
    clearTimeout(foldTimer);
    note.classList.add('hidden');
    if (at != null) void h.api.praiseSeen(at).catch(() => undefined);
  };
  // 6초 뒤 작은 👏 로 접기 (다시 불러오거나 접힌 것을 누르면 다시 펼치고 6초)
  let foldTimer = 0;
  const fold = () => {
    clearTimeout(foldTimer);
    note.classList.remove('mini');
    foldTimer = window.setTimeout(() => note.isConnected && note.classList.add('mini'), 6000);
  };
  note.querySelector('.pn-main')!.addEventListener('click', () => {
    if (note.classList.contains('mini')) {
      sfx('click');
      fold();
      return;
    }
    const n = praiseNotice(inbox);
    if (!n || !h.calm()) return;
    sfx('click');
    const box = inbox!;
    seen();
    if (n.visit) h.visit(n.visit);
    else openPraiseList(box, h.visit);
  });
  note.querySelector('.pn-x')!.addEventListener('click', () => {
    sfx('click');
    seen();
  });
  /** 마지막으로 알림을 받은 때 (ms) */
  let loadedAt = 0;
  const load = async () => {
    try {
      const r = await h.api.praiseInbox();
      loadedAt = Date.now();
      if (!note.isConnected) return;
      inbox = r;
      const n = praiseNotice(r);
      note.classList.toggle('hidden', !n);
      // 창 · 문 윗부분을 가리지 않게 6초 뒤 작은 👏 단추로 접는다 (누르면 그대로 답방 · 목록, 닫기는 펼쳤을 때)
      fold();
      if (n) {
        note.querySelector('.pn-main b')!.textContent = n.text;
        note.querySelector('.pn-main .tag')!.textContent = n.visit ? '구경 가기' : '모두 보기';
      }
    } catch {
      /* 알림은 다음에 */
    }
  };
  void load();
  // 화면으로 돌아왔을 때 다시 (방이 닫혀 알림이 떨어져 나가면 그만)
  const onVisible = () => {
    if (!note.isConnected) return document.removeEventListener('visibilitychange', onVisible);
    // 탭을 잠깐 오갈 때마다 묻지 않는다 (30초)
    if (document.visibilityState === 'visible' && Date.now() - loadedAt > 30_000) void load();
  };
  document.addEventListener('visibilitychange', onVisible);
}

/** 받은 칭찬 목록 (최근 20개, 줄마다 [구경]) — 여러 사람이 칭찬했을 때 알림에서 */
export function openPraiseList(inbox: PraiseInbox, visit: (userId: string) => void) {
  openPeopleSheet(
    '👏 받은 칭찬',
    inbox.rows.map((r) => ({ userId: r.userId, nickname: r.nickname, sub: agoText(r.at, inbox.now), fresh: r.fresh })),
    '구경 가서 답방해 보세요',
    visit,
  );
}

/** 사람 목록 창 (줄마다 닉네임 · 설명 · [구경]) */
export function openPeopleSheet(title: string, rows: { userId: string; nickname: string; sub: string; fresh?: boolean }[], note: string, visit: (userId: string) => void) {
  const dim = document.createElement('div');
  dim.className = 'dim sheet-dim';
  dim.innerHTML = `<div class="sheet panel people" role="dialog" aria-label="${esc(title)}">
    <h3>${esc(title)}</h3><p class="people-note">${esc(note)}</p>
    <div class="people-list">${rows.map((r) => `<div class="people-row"><span class="pp-tx"><b data-nobrand>${esc(r.nickname || '이웃')}</b>${r.fresh ? '<i class="tag">새</i>' : ''}<small>${esc(r.sub)}</small></span><button class="btn small" type="button" data-visit="${esc(r.userId)}">구경</button></div>`).join('') || '<p class="people-note">아직 없어요</p>'}</div>
    <button class="btn wide" type="button" data-close>닫기</button></div>`;
  dim.addEventListener('click', (e) => {
    const el = e.target as HTMLElement;
    if (el === dim || el.closest('[data-close]')) return dim.remove();
    const b = el.closest<HTMLElement>('[data-visit]');
    if (!b) return;
    sfx('click');
    dim.remove();
    visit(b.dataset.visit!);
  });
  document.body.append(dim);
}
