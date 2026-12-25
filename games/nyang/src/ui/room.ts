/**
 * 방 화면 (PRD 8장 1 · 2): 위 띠 · 방(벽 · 창 · 문 · 바닥 · 밥그릇 · 물그릇 · 화장실 · 방석 · 탁자 · 상자 · 선물) · 고양이 · 아래 도구 띠.
 * 돌보기: 사료 봉투 끌어다 기울이기 · 물그릇 누르기 · 화장실 누르기(확대 → 삽으로 퍼서 봉투에) · 고양이 문지르기(쓰다듬기) · 고양이 누르기(정보 창).
 * 3단계: 정보 창의 놀아 주기(play.ts) · 빗질 · 츄르(treats.ts), 선물 줍기, 문 앞 마중, 행동 여러 가지(behavior.ts), 바닥을 누르면 따라오기.
 * 4단계: 방을 옆으로 밀면 베란다 정원(veranda.ts), 상점 · 보관함(shop.ts), 사료 고르기(봉투를 누르면), 약 간식, SpriteCook 그림(art.ts — 실패하면 코드 그림).
 * 5단계: 꾸미기(deco.ts — 가구 배치 · 벽지 · 바닥 · 창문), 가구를 쓰는 고양이(behavior.ts), 추가 입양(첫 고양이 친밀도 CAT_NEED = 4 · 6 · 8),
 *   여러 마리: 밥그릇 · 물그릇은 고양이마다 '밥 자리'에 나란히(그릇 아래 털 색 점), 화장실은 하나에 모두의 똥을 합쳐 보이고 덩어리마다 주인이 있다.
 *   사진(album.ts — 아래 띠 📷 · 정보 창) · 앨범 · 행동 도감 — 베란다 · 상점 · 꾸미기 · 사진 · 앨범 · 랭킹은 아래 엄지 띠(.nav).
 * 다락방(두 번째 방, 첫 고양이 친밀도 CONST.attic_need 단계)은 attic.ts — 이 파일에는 연결만 (밥그릇 · 물그릇 · 화장실은 거실에만).
 * 상태는 서버가 준 기록을 서버 시각으로 풀어서(game/rules.ts) 보여 준다. 돌보기는 모두 api 를 거친다.
 */
import {
  BEHAVIOR, BEHAVIORS, CAT_NEED, CHURU, CHURU_IDS, CONST, FOOD, FOODS, FURNITURE_NAME, FURNITURE_OF, PERSONALITY, PLANT, SEED_IDS, SEED_NAME, SPOT_NAME, TOYS, TOY_IDS, kstDay, kstHour, loveLevel,
  type ChuruId, type FoodId, type ToyId,
} from '../data/balance';
import { WINDOW_GLASS } from '../data/world.gen';
import { DEV_ATTIC, errorText, type CareOut, type NyangApi } from '../net/api';
import { atticOpen, catRoom, hasToy, itemCount, layoutStyle, levelsOf, needs, potStage, potWet, spotKind, type Cat, type Levels, type NyangState, type Present } from '../game/rules';
import { captureRoom, flash, openAlbum, preloadCapture, setShot } from './album';
import { Furnishing, applyStyles, chooseVase, furnFoot, openDeco } from './deco';
import { artImg, bgLayer, preloadWorld, ratioOf, worldUrl, ico } from './art';
import { ATTIC_BTN_HTML, ATTIC_FLOOR_HTML, ATTIC_WALL_HTML, mountAttic } from './attic';
import { clearClaims, devAct, follow, freeSpot, think } from './behavior';
import { BOWL_AREA, BOWL_LIP, CatActor, bowlWidth, catScale, type Act, type Spot2 } from './cat';
import { FloorGrid, findPath, type Rect } from './path';
import { catArt, coatDot, coatName, photoPose, preloadColor, roomArtScale, setArtScale } from './catart';
import { buzz, esc, floatAt, getSound, josa, setVibe, sfx, toast, vibeOn } from './common';
import { flyCoins, loveBurst, setNum } from './fx';
import { clamp, type CatView, type FurnView, type Prop, type PropName, type RoomCtx, type TimeOfDay } from './ctx';
import { playGame } from './play';
import { blanket, foodBag, foodBowl, litterBox, presentIcon, scoop, toyIcon, trashBag, waterBowl, waterJug } from './props';
import { openShop } from './shop';
import { brushCat, giveChuru, giveTreat, refuseChuru } from './treats';
import { mountVeranda } from './veranda';
import { mountPraiseNote, openPeopleSheet } from './home-visit';
import { isXmas, themeArt } from '../../../../shared/season.js';
import { artUrl } from './catart';
/** 12월 꾸미기 (12월 1일~31일만): 소품(트리) 옆에 선물 상자 */
const XMAS = isXmas();
/** 계절 꾸미기: 창밖 풍경이 계절 그림 (봄 벚꽃 · 여름 뭉게구름과 불꽃놀이 · 가을 단풍 · 겨울 눈; 아침은 낮, 해 질 녘은 밤 그림) · 방 왼쪽에 계절 소품 */
const ART = themeArt();
const SEASON_VIEW: Record<TimeOfDay, string> = { morning: `view-day-${ART.view}`, day: `view-day-${ART.view}`, dusk: `view-night-${ART.view}`, night: `view-night-${ART.view}` };
const SEASON_PROP = new URL('../../shared/' + ART.prop, location.href).href;

/** 급한 돌보기가 없을 때의 기본 안내 (오늘 첫 돌보기 전) */
const IDLE_HINT = '고양이를 문지르면 쓰다듬어요 · 누르면 놀아 주기';
/** 사료 봉투 그림 (상점 사료는 봉투 위에 표시) */
/** 아래 띠의 베란다 단추 */
const GO_VERANDA_HTML = () => `${ico('plants-daisy-3', '🌱')}<small>베란다</small>`;
const bagArt = () => artImg('objects-food-bag', foodBag);
/** 밥그릇 · 물그릇 · 화장실 그림 (그림이 없으면 코드 그림) */
const foodArt = (level: number) => artImg(level > 0.02 ? 'objects-bowl-food-full' : 'objects-bowl-food-empty', foodBowl(level));
const waterArt = (level: number, spoiled: boolean) => artImg(level > 0.12 || spoiled ? 'objects-bowl-water-full' : 'objects-bowl-water-empty', waterBowl(level, spoiled));
const POOP_AT = [[30, 30], [56, 24], [43, 42], [68, 38]];
/** 화장실: 똥은 4개까지 그리고, 더 많으면 ×n 표 (여러 마리일 때 모두의 합) */
const litterArt = (poops: number) =>
  `<div class="litter-art">${artImg('objects-litter-box', litterBox(Math.min(4, poops)))}${POOP_AT.slice(0, Math.min(4, poops)).map(([x, y]) => `<span class="poop" style="left:${x}%;top:${y}%">${artImg('objects-poop', '<i class="poop-fb"></i>')}</span>`).join('')}${poops > 4 ? `<b class="poop-n">×${poops}</b>` : ''}</div>`;
/** 선물 그림: 엽전은 큰 엽전 그림(장식 글자) 대신 엽전 주머니, 가구는 선물 상자 (못 불러오면 코드 그림) */
const presentArt = (kind: string) =>
  kind === 'seed'
    ? artImg('objects-seed-packet', presentIcon(kind))
    : kind === 'toy'
      ? artImg('objects-yarn', presentIcon(kind))
      : kind === 'coin'
        ? artImg('objects-coin-pouch', presentIcon(kind))
        : artImg('objects-gift-box', presentIcon(kind));
/** 창밖 새: 날개 위 · 아래 두 칸을 번갈아 (못 불러오면 동그란 코드 새) */
const birdArt = (c: 'blue' | 'pink') =>
  `${artImg(`objects-bird-${c}-up`, '<b class="bird-fb"></b>', 'art up')}${artImg(`objects-bird-${c}-down`, '', 'art down')}`;
/** 창밖 풍경 (시간대) */

/** 들어올 때 요약 카드 · 문 앞 마중 (UI 기준 값) */
const SUMMARY_SEC = 3 * 3600;
const FOOD_KEY = 'siaNyang:food';
const GREET_SEC = 6 * 3600;

export interface RoomOpts {
  api: NyangApi;
  state: NyangState;
  away: number;
  worldHome: string;
  /** 입양하고 바로 들어왔을 때: 새 고양이 자리 */
  fresh?: number;
  /** 5단계: 고양이를 더 입양하러 (방을 닫고 보호소로) */
  adoptMore?: (state: NyangState) => void;
  /** 6단계: HAPPY WORLD 랭킹 창(집사 랭킹 탭). 로컬 모드에는 없다 → 못 열면 false */
  openRanking?: () => Promise<boolean>;
  /** 이웃집 구경 (135): 방을 닫고 그 집으로 (home-visit.ts). 받은 칭찬 알림에서 답방할 때 */
  visit?: (userId: string) => void;
  /** 테스트 모드: 랭킹 창 대신 아래 띠 🏘️ 이웃 목록 */
  neighbours?: { userId: string; nickname: string; sub: string }[];
  /** 놓아주기 뒤: 방을 닫고 남은 고양이로 다시 연다 (한 마리도 없으면 보호소). name = 떠난 고양이 */
  released?: (state: NyangState, name: string) => void;
  /** 방이 열린 뒤 한 번 띄울 알림 (놓아주기 뒤 빈자리 안내 등) */
  note?: string;
}

export function showRoom(root: HTMLElement, o: RoomOpts) {
  const api = o.api;
  let state = o.state;
  const now = () => api.now();
  const catOf = (slot: number): Cat => state.cats.find((c) => c.slot === slot) ?? state.cats[0];
  const lvCache = new Map<number, Levels>();
  const levels = (slot: number) => lvCache.get(slot) ?? levelsOf(catOf(slot), Math.floor(now()));
  let sheet: HTMLElement | null = null;
  /** 정보 창을 손가락으로 누르고 있는 중 */
  let sheetPress = false;
  let sheetSlot = 1;
  let busy = false;
  /** 놓아주기 요청 · 작별 중 (그사이 온 상태는 받지 않는다) */
  let releasing = false;
  let lastPetCall = 0;
  /** 봉투에 담긴 사료 (봉투를 누르면 바뀐다) */
  let food: FoodId = 'basic';

  root.innerHTML = `
    <div class="screen">
      <header class="topbar">
        <a class="back" href="${o.worldHome}" aria-label="HAPPY WORLD 로 돌아가기">←<span> HAPPY WORLD</span></a><span class="spacer"></span>
        <span class="pill" title="엽전"><i class="coin-ico"></i><b id="coins">0</b></span>
        <span class="pill" title="해피코인"><i class="sia-ico">S</i><b id="sia">0</b></span>
        <button class="btn iconbtn" id="setBtn" type="button" aria-label="설정">${ico('icons-gear', '⚙️')}</button>
      </header>
      <main class="stage" id="stage">
      <div class="slide" id="slide">
      <div class="room" id="room">
        <div class="wall">
          <div class="wall-art" id="wallArt"></div>
          <div class="window" id="window"><div class="sky"></div><div class="view" id="view"></div><div class="sun"></div><div class="flock" id="flock"><i class="bird">${birdArt('blue')}</i><i class="bird b2">${birdArt('pink')}</i></div><div class="panes"></div><img class="frame" id="winFrame" alt="" draggable="false"><i class="curtain l"></i><i class="curtain r"></i><i class="rod"></i></div>
          <div class="door" id="door"><i></i>${artImg('furniture-door-closed', '', 'art closed')}${artImg('furniture-door-open', '', 'art open')}</div>
          <div class="baseboard"></div>
          ${ATTIC_WALL_HTML}
        </div>
        <div class="floor"><div class="floor-art" id="floorArt"></div>${ATTIC_FLOOR_HTML}</div>
        <img class="season-prop" src="${SEASON_PROP}" alt="" draggable="false">${XMAS ? artImg('objects-gift-box', '', 'xmas-gift') : ''}
        <div class="prop" id="pLitter" role="button" aria-label="화장실"><div class="pic">${litterArt(0)}</div><span class="alert">!</span><span class="flies"><i></i><i></i></span></div>
        <div class="prop present hidden" id="pPresent" role="button" aria-label="선물"></div>
        <div class="night" id="night"></div>
      </div>
      <div class="veranda" id="veranda"></div>
      </div>
      </main>
      <footer class="tray" id="tray">
        <div class="tray-main" id="trayRoom">
          <div class="bagslot"><div class="bag" id="bag" aria-label="사료 봉투">${bagArt()}<b class="bag-tag hidden" id="bagTag"></b></div><small id="bagName">사료</small></div>
          <div class="hint" id="hint"></div>
          <button class="btn catbtn" id="catBtn" type="button"></button>
        </div>
        <div class="tray-main hidden" id="trayVeranda"></div>
        <div class="tray-scene hidden" id="trayScene"></div>
        <!-- 엄지가 닿는 아래 띠: 자주 쓰는 단추는 모두 여기 (위 띠에는 돌아가기 · 지갑 · 설정만) -->
        <nav class="nav" aria-label="메뉴">
          <!-- 입양 · 다락방 단추는 방(무대) 밖 여기에 — 방 오른쪽 위에 두면 키 큰 가구 · 캣타워 위 고양이를 가렸다 -->
          <button class="btn navbtn adoptbtn hidden" id="adoptBtn" type="button">${ico('icons-adopt', '🐱')}<small>입양</small></button>
          <button class="btn navbtn" id="goBtn" type="button">${GO_VERANDA_HTML()}</button>
          ${ATTIC_BTN_HTML}
          <button class="btn navbtn" id="shopBtn" type="button">${ico('icons-shop', '🛒')}<small>상점</small></button>
          <button class="btn navbtn" id="decoBtn" type="button">${ico('icons-deco', '🛋️')}<small>꾸미기</small></button>
          <button class="btn navbtn" id="camBtn" type="button">${ico('icons-camera', '📷')}<small>사진</small></button>
          <button class="btn navbtn" id="albumBtn" type="button">${ico('icons-album', '📖')}<small>앨범</small></button>
          ${o.openRanking ? `<button class="btn navbtn" id="rankBtn" type="button">${ico('icons-trophy', '🏆')}<small>랭킹</small></button>` : o.neighbours ? `<button class="btn navbtn" id="nbBtn" type="button">${ico('icons-village', '🏘️')}<small>이웃</small></button>` : ''}
        </nav>
      </footer>
    </div>`;
  const $ = <T extends HTMLElement = HTMLElement>(sel: string) => root.querySelector<T>(sel)!;
  const room = $('#room');
  // 화장실은 가운데 뒤 (격자 4 · 5 열, 0 줄 — 꾸미기에서 막힌 칸) · 선물은 빈 칸에
  const props: Record<PropName, Prop> = {
    litter: { el: $('#pLitter'), at: { x: 0.625, y: 0.17 }, w: 0.27, ratio: ratioOf('objects-litter-box') },
    present: { el: $('#pPresent'), at: { x: 0.45, y: 0.5 }, w: 0.13, ratio: 50 / 60 },
  };
  // ---------- 밥 자리: 고양이마다 밥그릇(뒤) · 물그릇(앞)을 나란히 (격자 0 ~ 2 열, 2 ~ 3 줄) ----------
  const bowls = new Map<number, { food: Prop; water: Prop; foodKey: number; waterKey: string }>();
  // 그릇은 밥 자리(바닥 0 ~ 2열 = x 0 ~ 0.375) 안에 나란히. 그릇 사이 간격(바닥 너비 0.88 × 칸) ≥ 그릇 너비가 되게
  // (2026-11-30: x1 0.28 · w 0.34/n 이면 4마리일 때 그릇 너비 0.087 > 간격 0.059 로 반쯤 겹쳤다 → x1 0.36 · w 0.27/n: 4마리 앞줄 0.072 < 간격 0.077, 3마리 0.095 < 0.103, 2마리 0.143 < 0.154)
  for (const c of state.cats) {
    const n = state.cats.length;
    const i = state.cats.indexOf(c);
    const x = BOWL_AREA.x0 + ((i + 0.5) * (BOWL_AREA.x1 - BOWL_AREA.x0)) / n;
    const w = bowlWidth(n);
    const dot = `<i class="bowl-dot" style="--dot:${coatDot(c.color, c.pattern)}"></i>`;
    const fEl = document.createElement('div');
    fEl.className = n > 1 ? 'prop bowl many' : 'prop bowl';
    fEl.setAttribute('role', 'button');
    fEl.setAttribute('aria-label', `${c.name} 밥그릇`);
    fEl.dataset.slot = String(c.slot);
    fEl.innerHTML = `<div class="pic">${foodArt(1)}</div>${n > 1 ? dot : ''}<span class="alert">!</span>`;
    const wEl = document.createElement('div');
    wEl.className = n > 1 ? 'prop bowl water many' : 'prop bowl water';
    wEl.setAttribute('role', 'button');
    wEl.setAttribute('aria-label', `${c.name} 물그릇`);
    wEl.dataset.slot = String(c.slot);
    wEl.innerHTML = `<div class="pic">${waterArt(1, false)}</div>${n > 1 ? dot : ''}<span class="alert">!</span><span class="flies"><i></i><i></i></span>`;
    room.append(fEl, wEl);
    bowls.set(c.slot, {
      food: { el: fEl, at: { x, y: BOWL_AREA.food }, w, ratio: ratioOf('objects-bowl-food-full') },
      water: { el: wEl, at: { x, y: BOWL_AREA.water }, w, ratio: ratioOf('objects-bowl-water-full') },
      foodKey: -1,
      waterKey: '',
    });
  }
  const bowlOf = (slot: number) => bowls.get(slot) ?? bowls.values().next().value!;
  /** 📷 고르기 (여러 마리일 때 찍을 고양이를 누르는 중) — 아래 띠 단추도 켜 보인다 */
  const setCamera = (on: boolean) => {
    room.classList.toggle('camera', on);
    root.querySelector('#camBtn')?.classList.toggle('on', on);
  };
  const furnish = new Furnishing(room);
  let decoOn = false;
  const furnOf = (id: string): FurnView | undefined => furnish.views.find((v) => v.id === id);

  // ---------- 고양이들 ----------
  const START = [{ x: 0.55, y: 0.7 }, { x: 0.72, y: 0.55 }, { x: 0.4, y: 0.9 }, { x: 0.85, y: 0.85 }];
  const views: CatView[] = state.cats.map((c, i) => ({
    slot: c.slot,
    actor: new CatActor(room, c.color, c.pattern, START[i % START.length]),
    nextMeow: 0,
    scene: null,
    behavior: null,
    mate: null,
  }));
  /** 감기 담요는 고양이마다 */
  const blankets = new Map<number, HTMLElement>();
  for (const v of views) {
    const b = document.createElement('div');
    b.className = 'blanket hidden';
    b.innerHTML = artImg('objects-blanket-cover', blanket);
    room.append(b);
    blankets.set(v.slot, b);
  }
  const main = views[0];
  const mainSlot = main.slot;
  const viewOf = (slot: number) => views.find((v) => v.slot === slot) ?? main;
  // 거실 ↔ 다락방 (개발용 &attic=1 이면 다락방에서 연다)
  const attic = mountAttic({
    root, room, views, state: () => state,
    canSwitch: () => !busy && !decoOn && view === 'room' && !greeting,
    freeCat: (v) => freeCat(v),
    later: (fn, ms) => later(fn, ms),
    // 방을 옮기면 가구 예약을 모두 푼다 (예약은 그 방 가구 id 기준)
    redraw: () => (clearClaims(ctx), setCamera(false), paintLayout(true), layout(), paint()),
    unblock: (v) => {
      const p = v.actor.pos;
      if (!freeFloor(p)) v.actor.pos = freeSpot(ctx, Math.max(0.05, p.x - 0.25), Math.min(0.95, p.x + 0.25), 0.55, 0.98);
    },
  }, DEV_ATTIC && atticOpen(state) ? 'attic' : 'living');
  /** 쏙 들어가는 상자 (장난감 상자 · 열린 트렁크) */
  const boxOf = () => furnOf('box') ?? furnish.views.find((v) => v.f.use === 'box');
  /** 고양이가 들어가 있는 상자 (발 자리 가까운 것) */
  const boxNear = (p: Spot2) => furnish.views.find((v) => v.f.use === 'box' && Math.abs(v.at.x - p.x) < 0.08 && Math.abs(v.at.y - p.y) < 0.1);
  const boxed = new Set<FurnView>();

  // ---------- 배치 ----------
  let W = 300;
  let H = 400;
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
  // 방 그림 (벽 · 바닥 · 창 — 못 불러오면 코드 그림 그대로)
  bgLayer($('#wallArt'), 'wall');
  bgLayer($('#floorArt'), 'floor');
  const winFrame = $<HTMLImageElement>('#winFrame');
  winFrame.onload = () => $('#window').classList.add('art');
  // 문 그림을 불러오면 코드 문(갈색 사각형 · 돌리기)을 끄고 닫힘 · 열림 그림을 바꿔 낀다
  {
    const di = $('#door').querySelector<HTMLImageElement>('img.closed');
    if (di) {
      if (di.complete && di.naturalWidth) $('#door').classList.add('art');
      else di.addEventListener('load', () => { $('#door').classList.add('art'); layout(); });
    }
  }
  winFrame.onerror = () => winFrame.remove();
  winFrame.src = worldUrl('window');
  {
    const v = $('#view');
    const [gx, gy, gw, gh] = WINDOW_GLASS;
    v.style.cssText = `left:${gx * 100}%;top:${gy * 100}%;width:${gw * 100}%;height:${gh * 100}%`;
    // 새는 창유리 안에서만 보이게 (창틀 그림은 overflow:visible 이라 새가 방 벽 위로 날아 나가던 것)
    $('#flock').style.cssText = v.style.cssText;
  }
  let shownView = '';
  let artScaleWas = 0;
  const geo = () => ({ W, H, toScreen, floor: floorRect(), wallH: H * 0.44 });
  function placeProp(p: Prop) {
    const s = toScreen(p.at);
    const w = W * p.w * (0.9 + 0.2 * p.at.y);
    p.el.style.width = `${w}px`;
    p.el.style.height = `${w * p.ratio}px`;
    p.el.style.transform = `translate(${s.x - w / 2}px, ${s.y - w * p.ratio}px)`;
    p.el.style.zIndex = String(Math.round(s.y));
  }
  function layout() {
    grid = null;
    if (!room.isConnected) return;
    W = room.clientWidth;
    H = room.clientHeight;
    // 창: 벽 가운데, 벽 높이 안에 들어가게 (그림 비율 그대로). 문은 오른쪽 (왼쪽 벽은 벽 가구 자리)
    const wallH = H * 0.44;
    // 창은 조금 왼쪽(가운데 0.45)·좁게(0.36) — 오른쪽 문 그림이 제 높이로 들어갈 자리를 남긴다
    const winW = Math.min(W * 0.36, (wallH * 0.74) / ratioOf('window'));
    const win = $('#window');
    win.style.width = `${winW}px`;
    win.style.height = `${winW * ratioOf('window')}px`;
    win.style.left = `${W * 0.45 - winW / 2}px`;
    win.style.top = `${wallH * 0.1}px`;
    // 문: 그림(문틀 포함)은 칸 높이에 맞춰 가로로 늘어난다 — 창 오른쪽 남은 자리보다 넓으면 높이를 줄여 창과 겹치지 않게
    {
      const door = $('#door');
      const di = door.querySelector<HTMLImageElement>('img.closed');
      const aspect = di && di.naturalWidth ? di.naturalWidth / di.naturalHeight : 0.49;
      door.style.top = '';
      door.style.height = '';
      const boxH = door.getBoundingClientRect().height;
      const room0 = room.getBoundingClientRect();
      const free = room0.right - W * 0.03 - (win.getBoundingClientRect().right + W * 0.03);
      const imgW = aspect * boxH * 1.036;
      if (door.classList.contains('art') && boxH > 0 && imgW > free && free > 0) {
        door.style.top = 'auto';
        door.style.height = `${free / (aspect * 1.036)}px`;
      }
    }
    attic.layout(W, wallH);
    const f = floorRect();
    // 방이 아직 0 크기면(숨겨진 동안 등) 배율을 바꾸지 않는다 — 0 배율이면 걷기 칸 계산이 NaN 이 되어 방이 멈췄다
    if (!(W > 0 && H > 0)) return;
    const sc = catScale(W, H);
    for (const v of views) v.actor.floor = { ...f, scale: sc };
    // 고양이 그림은 화면에 보이는 크기만큼만 (앞쪽은 1.08배 · 기기 픽셀 배율 · 여유 1.2)
    const k = sc * 1.08 * (window.devicePixelRatio || 1) * 1.2;
    if (Math.abs(k - artScaleWas) > 0.05) {
      artScaleWas = k;
      setArtScale(k);
      for (const c of state.cats) void preloadColor(c.color, c.pattern, roomArtScale());
    }
    for (const p of Object.values(props)) placeProp(p);
    for (const b of bowls.values()) {
      placeProp(b.food);
      placeProp(b.water);
    }
    furnish.layout(geo());
    // 상자 속 고양이보다 상자가 앞에
    const box = boxOf();
    if (box) box.el.style.zIndex = String(Number(box.el.style.zIndex) + 3);
    // 그릇을 덮는 가구는 그릇 뒤로 (고양이 4마리면 기본 방석이 4번째 물그릇을, 앞줄 털실 바구니가 물그릇을 덮었다 — 그릇이 보여야 돌본다)
    if (attic.place() === 'living' && bowls.size) {
      const furn = furnish.views.filter((v) => v.f.kind !== 'wall' && v.f.use !== 'rug').map((v) => ({ r: v.el.getBoundingClientRect(), z: Number(v.el.style.zIndex) || 0 }));
      for (const el of [...bowls.values()].flatMap((b) => [b.food.el, b.water.el])) {
        const b = el.getBoundingClientRect();
        const z0 = Number(el.style.zIndex) || 0;
        let z = z0;
        for (const f of furn) if (f.z >= z && b.left < f.r.right - 6 && b.right > f.r.left + 6 && b.top < f.r.bottom - 6 && b.bottom > f.r.top + 6) z = f.z + 1;
        if (z !== z0) el.style.zIndex = String(z);
      }
    }
  }
  // ---------- 길 찾기: 가구 · 그릇 · 화장실 발자리를 막힌 칸으로 (배치 · 방이 바뀌면 다시 만든다 — paint · layout 마다 버린다) ----------
  let grid: FloorGrid | null = null;
  /** 그릇 · 화장실 발자리 (거실에만) */
  const careRects = (): Rect[] => {
    if (attic.place() !== 'living') return [];
    const foot = (p: Prop, back: number): Rect => {
      const half = ((p.w * (0.9 + 0.2 * p.at.y)) / 0.88 / 2) * 0.8;
      return { x0: p.at.x - half, x1: p.at.x + half, y0: p.at.y - back, y1: p.at.y + 0.01 };
    };
    // 그릇은 줄마다 한 덩어리 (그릇 사이 좁은 틈으로 빠져나가지 않게)
    const row = (ps: Prop[]): Rect => ps.map((p) => foot(p, 0.06)).reduce((a, r) => ({ x0: Math.min(a.x0, r.x0), x1: Math.max(a.x1, r.x1), y0: a.y0, y1: a.y1 }));
    const bs = [...bowls.values()];
    return [row(bs.map((b) => b.food)), row(bs.map((b) => b.water)), foot(props.litter, 0.12)];
  };
  const floorGrid = () =>
    (grid ??= new FloorGrid([...furnish.views.map(furnFoot).filter((r): r is Rect => !!r), ...careRects()], {
      // 밥 자리 앞은 되도록 돌아서 (밥 먹으러 갈 때만 들어간다)
      soft: attic.place() === 'living' ? [{ rect: { x0: 0, x1: BOWL_ZONE.x1, y0: BOWL_ZONE.y0, y1: BOWL_ZONE.y1 }, cost: 4 }] : [],
    }));
  for (const v of views) v.actor.planner = (from, to, enter) => findPath(floorGrid(), from, to, enter);
  /**
   * 고양이가 머물러도 되는 바닥: 가구 · 그릇 · 화장실 발자리 밖, 거실이면 밥 자리 앞(그릇을 가려 누르기 힘들었다)도 피한다.
   * 밥 먹기 · 물 마시기 · 조르기만 밥 자리에 선다.
   */
  const BOWL_ZONE = { x1: BOWL_AREA.x1 + 0.12, y0: BOWL_AREA.food - 0.12, y1: BOWL_AREA.water + 0.1 };
  const freeFloor = (p: Spot2) =>
    !floorGrid().isBlocked(p) && !(attic.place() === 'living' && p.x < BOWL_ZONE.x1 && p.y > BOWL_ZONE.y0 && p.y < BOWL_ZONE.y1);
  const ro = new ResizeObserver(layout);
  ro.observe(room);
  layout();

  // ---------- 화면 공용 (ctx) ----------
  const trayMain = root.querySelector<HTMLElement>('.tray-main')!;
  const trayScene = $('#trayScene');
  const pendingSeen = new Set<string>();
  const timeOfDay = (): TimeOfDay => {
    const h = kstHour(Math.floor(now()));
    return h >= 6 && h < 10 ? 'morning' : h >= 10 && h < 17 ? 'day' : h >= 17 && h < 20 ? 'dusk' : 'night';
  };
  const walkTo = (v: CatView, to: Spot2, then?: Act, fast = false) => {
    v.actor.act = { kind: 'walk', to, speed: fast ? 330 : 150, then };
  };
  const ctx: RoomCtx = {
    api,
    room,
    state: () => state,
    cat: catOf,
    levels,
    level: (slot) => loveLevel(catOf(slot).love).level,
    apply,
    rewards,
    now,
    W: () => W,
    H: () => H,
    toScreen,
    toFloor,
    props,
    bowl: (slot) => bowlOf(slot),
    furn: furnOf,
    furnUse: (use) => furnish.views.filter((v) => v.f.use === use),
    views,
    timeOfDay,
    saw(v, id) {
      const c = catOf(v.slot);
      const key = `${v.slot}:${id}`;
      if (!BEHAVIOR[id] || c.seen.includes(id) || pendingSeen.has(key)) return;
      if (loveLevel(c.love).level < BEHAVIOR[id].level) return;
      pendingSeen.add(key);
      void api
        .seen(v.slot, id)
        .then((r) => {
          // 구경 가느라 방을 떠난 뒤 온 답은 버린다 (다음에 들어올 때 상태를 다시 받는다)
          if (!alive) return;
          apply(r);
          // 꾸미는 중에는 알리지 않는다 (도감에는 그대로 들어간다 — 꾸미기 줄의 취소 · 저장을 가리지 않게)
          if (r.added && !decoOn) {
            sfx('nyangGift', { volume: 0.5 });
            toast(`📖 처음 본 행동: ${BEHAVIOR[id].name}`);
          }
        })
        .catch(() => pendingSeen.delete(key));
    },
    busy: () => busy,
    setBusy: (b) => (busy = b),
    tray(html) {
      trayMain.classList.toggle('hidden', html != null);
      trayScene.classList.toggle('hidden', html == null);
      trayScene.innerHTML = html ?? '';
      return trayScene;
    },
    walkTo,
    freeFloor,
    layoutProps: layout,
    openShop: (tab) => openShop(ctx, tab),
    giveTreat: (kind) => void giveTreat(ctx, viewOf(sheetSlot), kind),
    treatSlot: () => viewOf(sheetSlot).slot,
    view: () => view,
    place: () => attic.place(),
    atticWindow: () => attic.windowAt(),
    photo: (v) => void takePhoto(v),
  };

  // ---------- 방 ↔ 베란다 (옆으로 밀기 · 단추) ----------
  let view: 'room' | 'veranda' = 'room';
  const stage = $('#stage');
  // 방 ↔ 베란다는 .slide 를 옮겨 넘긴다 — 무대 자체가 스크롤되면(키보드로 칸 옮기기 · focus 가 안쪽 단추를 보이게 할 때) 방과 베란다가 반씩 걸쳐 멈췄다
  stage.addEventListener('scroll', () => {
    if (stage.scrollLeft || stage.scrollTop) stage.scrollTo(0, 0);
  });
  const veranda = mountVeranda(ctx, $('#veranda'), $('#trayVeranda'));
  function go(to: 'room' | 'veranda') {
    if (to === view || busy || decoOn) return;
    view = to;
    stage.classList.toggle('at-veranda', to === 'veranda');
    $('#trayRoom').classList.toggle('hidden', to !== 'room');
    $('#trayVeranda').classList.toggle('hidden', to !== 'veranda');
    $('#goBtn').innerHTML = to === 'room' ? GO_VERANDA_HTML() : `${ico('icons-home', '🏠')}<small>방</small>`;
    $('#decoBtn').classList.toggle('hidden', to !== 'room');
    $('#roomBtn').classList.toggle('hidden', to !== 'room');
    setCamera(false);
    sfx('click');
    if (to === 'veranda') veranda.enter();
    else veranda.leave();
    paint();
  }
  $('#goBtn').addEventListener('click', () => go(view === 'room' ? 'veranda' : 'room'));
  $('#shopBtn').addEventListener('click', () => openShop(ctx));
  $('#albumBtn').addEventListener('click', () => openAlbum(ctx));
  $('#decoBtn').addEventListener('click', () => startDeco());
  $('#adoptBtn').addEventListener('click', () => {
    if (busy || !o.adoptMore) return;
    sfx('nyangMeow', { rate: 1.3 });
    dispose();
    o.adoptMore(state);
  });
  {
    // 옆으로 밀기: 고양이 · 물건을 누른 것이 아니면 (고양이 누르기는 stopPropagation)
    let sx = 0;
    let sy = 0;
    let st = 0;
    let on = false;
    stage.addEventListener('pointerdown', (e) => {
      const tg = e.target as HTMLElement;
      on = !tg.closest('.prop,.pot,.can,.cat');
      sx = e.clientX;
      sy = e.clientY;
      st = performance.now();
    });
    stage.addEventListener('pointerup', (e) => {
      if (!on) return;
      on = false;
      const dx = e.clientX - sx;
      const dy = e.clientY - sy;
      if (Math.abs(dx) > 70 && Math.abs(dy) < Math.abs(dx) * 0.6 && performance.now() - st < 800) go(dx < 0 ? 'veranda' : 'room');
    });
  }
  preloadWorld(['veranda', 'plants-pot-empty', 'objects-watering-can']);

  // ---------- 상태 그리기 ----------
  let lastPoops = -1;
  let lastPresent = '';
  /** 방 배치 · 무늬를 state 대로 (꾸미기 중에는 꾸미기가 미리 보기를 그린다) */
  function paintLayout(force = false) {
    if (decoOn) return;
    const pr = state.profile;
    applyStyles(room, { wall: layoutStyle(pr, 'wall'), floor: layoutStyle(pr, 'floor'), window: layoutStyle(pr, 'window') });
    // 배치가 바뀔 때만 다시 자리를 잡는다 (매 0.5초 paint 에서 레이아웃을 건드리지 않게)
    if (!furnish.sync(attic.items(), pr.layout.vase, force)) return;
    layout();
    // 선물은 빈 칸에 (가구와 겹치지 않게)
    const occ = new Set<string>();
    for (const it of attic.items()) {
      const fd = FURNITURE_OF[it.id];
      if (!fd || fd.kind === 'wall') continue;
      // 가구 칸 + 그림이 위로 솟는 앞 칸 (뒤 칸에 놓으면 그림 뒤에 묻혔다)
      const back = fd.use === 'tower' || fd.use === 'shelf' || fd.use === 'scratch' || fd.use === 'lamp' ? 2 : 1;
      for (let dx = 0; dx < fd.w; dx++) for (let dy = -back; dy < fd.h; dy++) occ.add(`${it.x + dx}_${it.y + dy}`);
    }
    const spot = [[3, 2], [4, 3], [3, 3], [5, 2], [4, 2], [5, 3], [6, 3], [4, 4], [5, 4], [6, 2], [7, 3], [7, 2]].find(([x, y]) => !occ.has(`${x}_${y}`)) ?? [3, 2];
    props.present.at = { x: (spot[0] + 0.5) / 8, y: (spot[1] + 0.9) / 5 };
    placeProp(props.present);
  }
  function paint() {
    grid = null;
    const t = Math.floor(now());
    lvCache.clear();
    for (const c of state.cats) lvCache.set(c.slot, levelsOf(c, t));
    paintLayout();
    const c = catOf(mainSlot);
    const lv = levels(mainSlot);
    const nd = needs(c, t);
    // 엽전 · 해피코인: 늘면 세어 올린다 (화면만)
    setNum($('#coins'), state.profile.coins);
    setNum($('#sia'), state.profile.sia);
    setHtml($('#catBtn'), views.length > 1
      ? `<span class="heart">♥</span> 고양이 <small>${views.length}마리</small>`
      : `<span class="heart">♥</span> ${esc(c.name)} <small>Lv${loveLevel(c.love).level}</small>`);
    // 그릇: 고양이마다
    const nds = new Map(state.cats.map((x) => [x.slot, needs(x, t)]));
    for (const x of state.cats) {
      const b = bowls.get(x.slot);
      if (!b) continue;
      const l = levels(x.slot);
      const n = nds.get(x.slot)!;
      const fl = Math.ceil((l.full / CONST.max) * 3);
      if (fl !== b.foodKey) {
        b.foodKey = fl;
        b.food.el.querySelector('.pic')!.innerHTML = foodArt(l.full / CONST.max);
      }
      const wk = `${Math.ceil((l.water / CONST.max) * 4)}:${l.spoiled}`;
      if (wk !== b.waterKey) {
        b.waterKey = wk;
        b.water.el.querySelector('.pic')!.innerHTML = waterArt(l.water / CONST.max, l.spoiled);
      }
      b.food.el.classList.toggle('need', n.food);
      b.water.el.classList.toggle('need', n.water);
      b.water.el.classList.toggle('spoiled', l.spoiled);
    }
    // 화장실: 하나에 모두의 똥
    const poops = state.cats.reduce((a, x) => a + levels(x.slot).poops, 0);
    if (poops !== lastPoops) {
      lastPoops = poops;
      props.litter.el.querySelector('.pic')!.innerHTML = litterArt(poops);
    }
    const litterNeed = [...nds.values()].some((n) => n.litter);
    props.litter.el.classList.toggle('need', litterNeed);
    props.litter.el.classList.toggle('dirty', state.cats.some((x) => levels(x.slot).poops >= 3));
    // 입양: 첫 고양이 친밀도 CAT_NEED (4 · 6 · 8) 단계
    $('#adoptBtn').classList.toggle('hidden', !(o.adoptMore && view === 'room' && state.cats.length < Math.min(4, catRoom(state))));
    // 선물: 고양이가 물어다 놓은 것 (마중 중에는 아직)
    const pc = state.cats.find((x) => x.present);
    const pk = pc?.present ? `${pc.slot}:${pc.present.kind}:${pc.present.id}` : '';
    if (pk !== lastPresent) {
      lastPresent = pk;
      props.present.el.innerHTML = pc?.present ? `<div class="pic">${presentArt(pc.present.kind)}</div><span class="sparkle">✦</span>` : '';
      props.present.el.dataset.slot = String(pc?.slot ?? '');
    }
    props.present.el.classList.toggle('hidden', !pk || greeting);
    for (const v of views) v.actor.sick = levels(v.slot).sick;
    for (const [slot, b] of blankets) b.classList.toggle('hidden', !levels(slot).curing);
    // 할 일 안내: 아픈 고양이 → 밥 → 물 → 화장실 → 선물 → 심심함 (여러 마리면 그 고양이 이름으로)
    const who = (k: 'food' | 'water' | 'mood') => state.cats.find((x) => nds.get(x.slot)![k]);
    const sickC = state.cats.find((x) => levels(x.slot).sick && !levels(x.slot).curing);
    const curingC = state.cats.find((x) => levels(x.slot).curing);
    const many = state.cats.length > 1;
    const fC = who('food');
    const wC = who('water');
    const mC = who('mood');
    const hint = sickC
      ? `${josa(sickC.name, '이', '가')} 감기 기운이 있어요. 모두 채우고 담요를 덮거나 츄르를 주세요`
      : curingC
        ? `${josa(curingC.name, '이', '가')} 담요를 덮고 쉬는 중이에요. 곧 나아요`
        : fC
          ? `${many ? `${fC.name} ` : ''}밥그릇이 비었어요 — 사료 봉투를 끌어다 기울여요`
          : wC
            ? levels(wC.slot).spoiled ? `${many ? `${wC.name} ` : ''}물이 상했어요 — 물그릇을 눌러 갈아 주세요` : `${many ? `${wC.name} ` : ''}물이 부족해요 — 물그릇을 눌러요`
            : litterNeed
              ? '화장실이 지저분해요 — 화장실을 눌러요'
              : pk
                ? `${josa(catOf(pc!.slot).name, '이', '가')} 선물을 물어 왔어요 — 눌러서 받아요`
                : mC
                  ? `${josa(mC.name, '이', '가')} 심심해해요 — 고양이를 눌러 놀아 주세요`
                  : IDLE_HINT;
    void nd;
    void lv;
    const ready = state.pots.filter((p) => potStage(p, t) === 3).length;
    $('#hint').textContent = hint === IDLE_HINT ? (ready ? `베란다에 다 자란 꽃이 ${ready}개 있어요 — 방을 옆으로 밀어요` : nextTodo(t)) : attic.hint(hint, !sickC && !curingC && !!(fC || wC || litterNeed));
    $('#goBtn').classList.toggle('ready', ready > 0 && view === 'room');
    const tod = timeOfDay();
    room.dataset.time = tod;
    if (shownView !== tod) {
      shownView = tod;
      for (const el of [$('#view'), ...attic.viewEls]) {
        el.style.backgroundImage = `url("${artUrl(`art/world/${SEASON_VIEW[tod]}.webp`)}")`;
      }
    }
    attic.paint();
    bgm();
    paintBag();
    veranda.paint();
    // 정보 창을 누르고 있는 동안은 다시 그리지 않는다 (상태 막대가 바뀌어도 누른 단추가 그대로)
    if (sheet && !sheetPress) paintSheet();
  }

  /** 배경음: 마지막으로 튼 곡 (시간대가 바뀌면 바꾼다) */
  let bgmScene = '';
  function bgm() {
    const snd = getSound();
    if (!snd || !alive) return;
    const sc = timeOfDay() === 'night' ? 'boss' : 'main';
    if (sc === bgmScene) return;
    bgmScene = sc;
    snd.playBgm('nyang', sc);
  }
  /**
   * 급한 돌보기가 없을 때 아래 안내 글 (첫 3분 검토 12-10: 예전엔 같은 한 줄만 계속 보여 다음에 뭘 할지 몰랐다).
   * 오늘 첫 돌보기 전에는 기본 안내 → 그다음 빗질 · 츄르 · 베란다 → 다 했으면 언제 다시 오면 되는지.
   */
  let todoKey = '';
  let todoText = '';
  function nextTodo(t: number): string {
    const day = kstDay(t);
    const key = `${applied}:${view}:${Math.floor(t / 60)}`;
    if (key === todoKey) return todoText;
    todoKey = key;
    todoText = (() => {
      if (state.profile.bonusDay < day) return IDLE_HINT;
      const well = state.cats.filter((x) => !levels(x.slot).sick);
      const many = state.cats.length > 1;
      const unbrushed = well.find((x) => x.brushDay !== day);
      if (unbrushed) return `${many ? `${unbrushed.name}에게 ` : ''}오늘 빗질을 아직 안 했어요 — 고양이를 눌러 빗질해요`;
      const churuHave = CHURU_IDS.some((id) => itemCount(state.profile, `churu:${id}`) > 0);
      const hungry = well.find((x) => (x.churuDay === day ? x.churuN : 0) < CONST.churu_day_max);
      if (churuHave && hungry) return `츄르가 있어요 — ${josa(hungry.name, '을', '를')} 눌러 츄르를 줘 보세요`;
      if (view === 'room') {
        const dry = state.pots.filter((p) => potStage(p, t) < 3 && !potWet(p, t)).length;
        if (dry) return `베란다 화분이 목말라요 — 방을 옆으로 밀어 물을 줘요`;
        const empty = state.profile.pots - state.pots.length;
        const seeds = SEED_IDS.some((id) => itemCount(state.profile, `seed:${id}`) > 0);
        if (empty > 0 && seeds) return '베란다 빈 화분에 씨앗을 심어 보세요 — 방을 옆으로 밀어요';
        if (empty > 0 && !state.pots.length && state.profile.coins >= PLANT.daisy.seed) return `상점에서 씨앗을 사서 베란다에 심어 보세요 (데이지 ${PLANT.daisy.seed}엽전)`;
      }
      // 다 했으면: 가장 먼저 다시 돌봐야 할 때 (밥 · 물 · 화장실 · 기분) — 다음에 올 이유
      let soon = Infinity;
      for (const x of well) {
        for (let dt = 600; dt <= 86400 && dt < soon; dt += 600) {
          const n = needs(x, t + dt);
          if (n.food || n.water || n.litter || n.mood) {
            soon = dt;
            break;
          }
        }
      }
      const when = soon === Infinity ? '' : soon < 3600 ? ` ${Math.round(soon / 600) * 10}분쯤 뒤에 또 챙겨 주세요` : ` 약 ${Math.round(soon / 3600)}시간 뒤에 또 챙겨 주세요`;
      return `할 일 끝!${when} · 쓰다듬기는 언제나 좋아요`;
    })();
    return todoText;
  }
  /** 고양이마다 마지막으로 본 친밀도 단계 (오르면 축하) */
  const shownLevel = new Map<number, number>();
  /** 마지막으로 본 고양이들 가운데 가장 높은 친밀도 단계 (씨앗이 열리는 기준) */
  let shownTop: number | null = null;
  /** 받은 상태 수 (늦게 온 refresh 답이 그사이 바뀐 상태를 덮지 않게) */
  let applied = 0;
  /** 서버 상태를 마지막으로 받은 때 (ms) — 화면으로 돌아올 때 30초 안이면 다시 묻지 않는다 */
  let lastReply = Date.now();
  function apply(r: { state: NyangState }) {
    // 방을 닫은 뒤 온 답 (사진 · 쓰다듬기 · 약) 은 버린다 — 다음 화면의 요소를 찾다 오류가 났다
    if (!alive) return;
    // 놓아주기 작별 중: 고양이 수가 바뀐 상태는 받지 않는다 (작별이 끝나면 방을 새 상태로 다시 연다)
    if (releasing) return;
    // 더 오래된 서버 시각의 상태는 버린다 (같은 초는 받는다)
    if (r.state.now != null && state.now != null && r.state.now < state.now) return;
    state = r.state;
    applied++;
    lastReply = Date.now();
    paint();
    levelUps();
  }
  /** 친밀도 단계가 오르면 축하 + 새로 열린 것 · 다음 목표 (첫 3분 검토 12-10: 예전엔 정보 창의 숫자만 조용히 바뀌었다) */
  function levelUps() {
    // 씨앗은 규칙상 고양이들 가운데 가장 높은 단계로 열린다 → 그 최고 단계가 오를 때만 알린다.
    // 다른 기기에서 진행한 상태가 통째로 오면 여러 단계가 한꺼번에 오를 수 있어 was < n <= lv 범위를 본다.
    const top = Math.max(0, ...state.cats.map((c) => loveLevel(c.love).level));
    const topWas = shownTop;
    shownTop = top;
    const lines: string[] = [];
    /** 이번에 오른 단계 가운데 가장 높은 것 (축하 그림은 한 번만) */
    let burstLv = 0;
    for (const c of state.cats) {
      const lv = loveLevel(c.love).level;
      const was = shownLevel.get(c.slot);
      shownLevel.set(c.slot, lv);
      if (was == null || lv <= was) continue;
      const up = (n: number) => was < n && n <= lv;
      const opened: string[] = [];
      // 놓아주기 전에 이미 열린 것(keepRoom)은 다시 알리지 않는다
      const keep = state.profile.keepRoom;
      if (c.slot === 1 && CAT_NEED.some((n) => n > keep && up(n))) opened.push('새 가족을 입양할 수 있어요');
      if (c.slot === 1 && CONST.attic_need > keep && up(CONST.attic_need)) opened.push('다락방이 열렸어요');
      const nextAdopt = c.slot === 1 ? CAT_NEED.find((n) => n > lv && n > keep) : undefined;
      const goal = opened.length ? opened.join(' · ') : nextAdopt ? `다음 목표: Lv${nextAdopt}부터 새 가족을 입양할 수 있어요` : '';
      const v = views.find((x) => x.slot === c.slot);
      if (v) {
        v.actor.say('더 좋아졌다옹!', 1800);
      }
      burstLv = Math.max(burstLv, lv);
      lines.push(`💗 ${josa(c.name, '과', '와')} 더 친해졌어요! 친밀도 Lv${lv}${goal ? ` — ${goal}` : ''}`);
    }
    if (topWas != null && top > topWas) {
      const seeds = SEED_IDS.filter((id) => Math.max(topWas, state.profile.keepTop) < PLANT[id].level && PLANT[id].level <= top).map((id) => SEED_NAME[id]);
      if (seeds.length) lines.push(`🌱 새 씨앗: ${seeds.join(' · ')}`);
    }
    if (!lines.length) return;
    // 여러 마리가 함께 올라도 소리 · 진동 · 알림은 한 번
    sfx('nyangHeart');
    buzz([10, 30, 10, 30]);
    if (burstLv) loveBurst(burstLv);
    later(() => toast(lines.join('\n'), 3400 + (lines.length - 1) * 1200), 1500);
  }
  function rewards(r: CareOut) {
    if (r.bonus) {
      setTimeout(() => toast(`하루 첫 돌보기 · 엽전 +${r.bonus}`), 300);
      const box = room.getBoundingClientRect();
      flyCoins(box.left + box.width / 2, box.top + box.height * 0.45, $('#coins').parentElement);
    }
    if (r.sia) {
      const s = toScreen({ x: 0.5, y: 0.2 });
      floatAt(room, s.x, s.y, '<i class="sia-ico">S</i> +1', 'float big');
      sfx('coin');
    }
  }

  // ---------- 매 장면 ----------
  let last = performance.now();
  let paintAt = 0;
  let alive = true;
  /** 한 장면에서 오류가 나도 다음 장면은 그린다 (예전엔 한 번 던지면 방 전체가 멈춰 다시 들어와야 했다) — 같은 오류는 한 번만 알린다 */
  let frameErr = '';
  /** 한 조각(고양이 하나 · 담요 · 다시 그리기)의 오류가 다른 조각을 막지 않게 따로 감싼다 */
  const guard = (fn: () => void) => {
    try {
      fn();
    } catch (e) {
      const msg = String(e);
      if (msg !== frameErr) {
        frameErr = msg;
        console.error('[nyang] frame', e);
      }
    }
  };
  function frame(t: number) {
    if (!alive) return;
    guard(() => frameStep(t));
    requestAnimationFrame(frame);
  }
  function frameStep(t: number) {
    const dt = Math.min(100, t - last);
    last = t;
    for (const v of views) guard(() => {
      const a = v.actor;
      a.front = v.scene === 'churu' || v.scene === 'brush' || v.scene === 'treat';
      if (!v.scene && ((a.act.kind === 'idle' && t >= a.act.until) || (a.act.kind === 'pose' && t >= a.act.until))) think(ctx, v, t);
      a.update(t, dt);
      // 상자 속 고양이: 상자 그림은 고양이 바로 뒤, 앞판만 오린 그림(front)은 고양이 앞 — 머리가 앞판 위로 보인다
      // (예전엔 상자 그림 전체를 고양이 앞에 두어, 고양이가 0.6배로 작아진 뒤로는 상자 안쪽 벽에 통째로 가려졌다)
      const box = a.sink > 0 && !v.scene ? boxNear(a.pos) : undefined;
      if (box?.front) {
        const z = Number(a.el.style.zIndex) || 0;
        box.el.style.zIndex = String(z - 2);
        box.front.style.zIndex = String(z + 5);
        boxed.add(box);
      }
    });
    for (const fv of furnish.views) if (fv.front && fv.front.classList.contains('on') !== boxed.has(fv)) fv.front.classList.toggle('on', boxed.has(fv));
    boxed.clear();
    for (const v of views) {
      if (!levels(v.slot).curing) continue;
      // 담요: 고양이 몸 위에
      // 해먹 · 소파 위(lift) · 상자 속(sink)이면 그만큼 올리고 내린다, 고양이 층 바로 앞에 (예전엔 발 자리 바닥에 깔려 가구 뒤로 숨었다)
      const a = v.actor;
      const sc = a.screen();
      const w = 400 * sc.s;
      const bl = blankets.get(v.slot)!;
      bl.style.visibility = a.vanish ? 'hidden' : '';
      bl.style.width = `${w}px`;
      bl.style.height = `${w * 0.58}px`;
      // 위 끝: 앉은 자세는 몸 절반(w*0.5), 식빵처럼 낮은 자세는 그림 키의 절반까지만 (얼굴을 덮지 않게)
      const foot = sc.y - a.liftPx();
      // (걷기처럼 프레임마다 머리 높이가 조금씩 다른 자세에서 담요가 들썩이지 않게: 확실히 낮은 자세만 줄인다)
      const low = a.artHeight() * 0.52;
      const rise = low < w * 0.42 ? low : w * 0.5;
      bl.style.transform = `translate(${sc.x - w / 2}px, ${foot - rise}px)`;
      bl.style.zIndex = String((Number(a.el.style.zIndex) || Math.round(sc.y)) + 1);
    }
    if (t > paintAt) {
      paintAt = t + 500;
      guard(paint);
    }
  }
  let greeting = false;
  /** 방이 닫히면 함께 지우는 타이머 (마중 연출 · 요약 카드) */
  const timers = new Set<number>();
  const later = (fn: () => void, ms: number) => {
    const id = window.setTimeout(() => {
      timers.delete(id);
      if (alive) fn();
    }, ms);
    timers.add(id);
  };
  /** 방이 닫히면 끝나지 않는 기다림 (연출이 거기서 멈춘다) */
  const wait = (ms: number) => new Promise<void>((ok) => later(ok, ms));
  paint();
  levelUps(); // 지금 단계를 기억만 한다 (들어올 때는 축하하지 않는다)

  // ---------- 밥 주기: 사료 봉투를 끌어다 밥그릇 위에서 기울인다 ----------
  const bag = $('#bag');
  /** 봉투를 끄는 중 (두 손가락으로 두 번 붓지 않게) */
  let bagDrag = false;
  bag.addEventListener('pointerdown', (e) => {
    if (busy || bagDrag || !e.isPrimary) return;
    // 밥그릇은 거실에만 — 다락방에서는 거실로 내려간다
    if (attic.place() === 'attic') {
      e.preventDefault();
      toast('밥그릇은 거실에 있어요 — 거실로 내려가요');
      return attic.switchTo('living');
    }
    bagDrag = true;
    e.preventDefault();
    bag.setPointerCapture(e.pointerId);
    const ghost = document.createElement('div');
    ghost.className = 'drag-bag';
    ghost.innerHTML = bagArt();
    document.body.append(ghost);
    bag.classList.add('lifted');
    let pour = 0;
    let lastT = performance.now();
    let over = false;
    let done = false;
    let raf = 0;
    let px = e.clientX;
    let py = e.clientY;
    let moved = false;
    const downAt = performance.now();
    const x0 = e.clientX;
    const y0 = e.clientY;
    const place = () => {
      ghost.style.transform = `translate(${px - 32}px, ${py - 60}px) rotate(${over ? -118 : -8}deg)`;
    };
    place();
    sfx('click');
    /** 지금 봉투 아래의 밥그릇 (여러 마리면 가장 가까운 것) */
    let tgt = bowlOf(mainSlot);
    let tgtSlot = mainSlot;
    let fullWarned = -1;
    const bowlBox = () => tgt.food.el.getBoundingClientRect();
    const tick = (t: number) => {
      const dt = t - lastT;
      lastT = t;
      if (over && !done) {
        if (levels(tgtSlot).full >= CONST.feed_full) {
          // 같은 끌기에서 다른(배고픈) 그릇으로 옮겨 붓도록 done 은 두지 않는다 — 알림만 그릇마다 한 번
          if (fullWarned !== tgtSlot) {
            fullWarned = tgtSlot;
            toast('밥그릇이 아직 가득해요');
          }
        } else {
          pour += dt;
          if (Math.random() < 0.6) {
            const b = bowlBox();
            const r = room.getBoundingClientRect();
            const k = document.createElement('i');
            k.className = 'kibble';
            k.style.left = `${px - r.left - 26 + Math.random() * 10}px`;
            k.style.top = `${py - r.top - 10}px`;
            k.style.setProperty('--fall', `${Math.max(10, b.top + b.height * 0.35 - py + 10)}px`);
            room.append(k);
            setTimeout(() => k.remove(), 500);
          }
          if (Math.random() < 0.35) sfx('nyangPour', { rate: 0.8 + Math.random() * 0.5 });
          if (Math.random() < 0.12) buzz(8);
          tgt.food.el.style.setProperty('--fill', String(Math.min(1, pour / 900)));
          if (pour >= 900) {
            done = true;
            void doFeed(tgtSlot);
          }
        }
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    const move = (ev: PointerEvent) => {
      px = ev.clientX;
      py = ev.clientY;
      if (Math.hypot(px - x0, py - y0) > 10) moved = true;
      // 봉투 주둥이(손가락 왼쪽 아래)에서 가장 가까운 밥그릇
      if (!over || !done) {
        let best = Infinity;
        for (const [slot, bw] of bowls) {
          const r = bw.food.el.getBoundingClientRect();
          const d = Math.hypot(px - 26 - (r.left + r.width / 2), py - (r.top - 40));
          if (d < best) {
            best = d;
            if (bw !== tgt && pour === 0) {
              tgt.food.el.classList.remove('target');
              tgt = bw;
              tgtSlot = slot;
              over = false;
            }
          }
        }
      }
      const b = bowlBox();
      const nowOver = px > b.left - 10 && px < b.right + 50 && py > b.top - 130 && py < b.bottom + 10;
      if (nowOver !== over) {
        over = nowOver;
        tgt.food.el.classList.toggle('target', over);
        if (over) buzz(12);
      }
      place();
    };
    const up = () => {
      bagDrag = false;
      cancelAnimationFrame(raf);
      bag.removeEventListener('pointermove', move);
      bag.removeEventListener('pointerup', up);
      bag.removeEventListener('pointercancel', up);
      tgt.food.el.classList.remove('target');
      tgt.food.el.style.removeProperty('--fill');
      bag.classList.remove('lifted');
      ghost.classList.add('back');
      const r = bag.getBoundingClientRect();
      ghost.style.transform = `translate(${r.left}px, ${r.top}px) rotate(0deg)`;
      setTimeout(() => ghost.remove(), 250);
      if (!done && over && pour > 0) toast('조금 더 기울여 주세요');
      // 끌지 않고 누르기만 했으면: 사료 고르기
      if (!moved && performance.now() - downAt < 400) chooseFood();
    };
    bag.addEventListener('pointermove', move);
    bag.addEventListener('pointerup', up);
    bag.addEventListener('pointercancel', up);
  });
  // ---------- 사료 고르기: 기본 사료(공짜) · 상점 사료(보관함) ----------
  try {
    const f = localStorage.getItem(FOOD_KEY);
    if (f && f in FOOD) food = f as FoodId;
  } catch {
    /* 저장이 막힌 기기 */
  }
  function paintBag() {
    if (food !== 'basic' && itemCount(state.profile, `food:${food}`) < 1) food = 'basic';
    const n = food === 'basic' ? 0 : itemCount(state.profile, `food:${food}`);
    $('#bagName').textContent = food === 'basic' ? '사료' : FOOD[food].name;
    const tag = $('#bagTag');
    tag.classList.toggle('hidden', !n);
    tag.textContent = String(n);
  }
  function chooseFood() {
    const owned = FOODS.filter((f) => f.price === 0 || itemCount(state.profile, `food:${f.id}`) > 0);
    if (owned.length < 2) return toast('사료 봉투를 끌어다 밥그릇 위에서 기울여요 · 다른 사료는 상점에서');
    const i = owned.findIndex((f) => f.id === food);
    food = owned[(i + 1) % owned.length].id;
    try {
      localStorage.setItem(FOOD_KEY, food);
    } catch {
      /* 저장이 막힌 기기 */
    }
    sfx('toggle');
    paintBag();
    toast(`${FOOD[food].name}${food === 'basic' ? ' (공짜)' : ` · ${itemCount(state.profile, `food:${food}`)}번 남음`} — ${FOOD[food].desc}`);
  }
  /**
   * 그릇 앞 (그릇 오른쪽에서 왼쪽을 보고 — 밥 자리는 방 왼쪽이라 고양이가 방 쪽에 선다).
   * 주둥이 끝이 그릇 가운데 · 뒤쪽 테두리에 오는 발 자리 — 발은 그릇 바닥보다 뒤라 그릇이 고양이 앞(턱 아래)에 그려진다.
   * (2026-12-01: 고정 거리 0.1 이던 때는 머리가 그릇 뒤에 묻히고 입이 그릇 왼쪽에 있었다)
   */
  const bowlSpot = (p: Prop, v: CatView, pose: 'eat' | 'drink'): Spot2 => {
    const b = toScreen(p.at);
    const w = W * p.w * (0.9 + 0.2 * p.at.y);
    // 발은 그릇 바닥보다 조금이라도 뒤 (그릇이 앞에 그려지게) — 발 자리가 그릇 칸 안이어도 walkTo 가 마지막에 들어간다 (enter)
    const at = v.actor.standForMouth(pose, { x: b.x, y: b.y - w * p.ratio * (1 - BOWL_LIP) }, p.at.y - 0.01);
    return { x: clamp(at.x, 0.03, 0.97), y: clamp(at.y, 0, 1) };
  };
  /** 연출 중이던 고양이를 놓아준다 (그루밍 · 숨기 등) */
  const freeCat = (v: CatView) => {
    v.actor.sink = 0;
    v.actor.lift = 0;
    v.actor.vanish = false;
    v.actor.forcePose = null;
    if (v.scene === 'social' || v.scene === 'furn') v.scene = null;
  };
  async function doFeed(slot: number) {
    busy = true;
    buzz([20, 30, 20]);
    const v = viewOf(slot);
    try {
      const r = await api.feed(slot, food);
      apply(r);
      rewards(r);
      sfx('nyangMeow', { rate: 1.2 });
      freeCat(v);
      v.actor.say('냠냠!', 1500);
      walkTo(v, bowlSpot(bowlOf(slot).food, v, 'eat'), { kind: 'pose', pose: 'eat', until: 0, ms: 7000, face: -1 }, true);
      const a = v.actor.act;
      if (a.kind === 'walk') a.arrive = () => ((v.behavior = 'eat'), ctx.saw(v, 'eat'));
    } catch (e) {
      toast(errorText(e));
    } finally {
      busy = false;
      bowlOf(slot).food.el.style.removeProperty('--fill');
    }
  }

  // ---------- 물 갈기: 물그릇을 누른다 ----------
  for (const [slot, bw] of bowls) bw.water.el.addEventListener('click', () => void doWater(slot));
  for (const bw of bowls.values()) bw.food.el.addEventListener('click', () => !busy && toast('사료 봉투를 끌어다 밥그릇 위에서 기울여요'));
  async function doWater(slot: number) {
    if (busy) return;
    const lv = levels(slot);
    if (lv.water >= CONST.water_fresh && !lv.spoiled) return toast('물이 아직 깨끗해요');
    busy = true;
    const v = viewOf(slot);
    const el = bowlOf(slot).water.el;
    el.classList.add('dump');
    sfx('nyangWater', { rate: 0.7 });
    buzz(15);
    const jug = document.createElement('div');
    jug.className = 'jug';
    jug.innerHTML = artImg('objects-water-pitcher', waterJug);
    const b = el.getBoundingClientRect();
    const rr = room.getBoundingClientRect();
    jug.style.left = `${b.left - rr.left - b.width * 0.55}px`;
    jug.style.top = `${b.top - rr.top - b.width * 0.75}px`;
    jug.style.width = `${b.width * 0.9}px`;
    room.append(jug);
    try {
      const r = await api.water(slot);
      await new Promise((ok) => setTimeout(ok, 450));
      el.classList.remove('dump');
      jug.classList.add('pour');
      sfx('nyangWater');
      buzz([10, 40, 10]);
      await new Promise((ok) => setTimeout(ok, 650));
      apply(r);
      rewards(r);
      freeCat(v);
      walkTo(v, bowlSpot(bowlOf(slot).water, v, 'drink'), { kind: 'pose', pose: 'drink', until: 0, ms: 4500, face: -1 }, true);
    } catch (e) {
      el.classList.remove('dump');
      toast(errorText(e));
    } finally {
      jug.remove();
      busy = false;
    }
  }

  // ---------- 똥 치우기: 화장실을 누르면 확대 ----------
  props.litter.el.addEventListener('click', () => {
    if (busy) return;
    if (!state.cats.some((c) => levels(c.slot).poops > 0)) return toast('화장실이 깨끗해요');
    openLitter();
  });
  function openLitter() {
    sfx('click');
    const dim = document.createElement('div');
    dim.className = 'dim';
    // 덩어리마다 주인 고양이 (퍼내면 그 고양이의 청결이 돌아온다)
    const owners: number[] = [];
    for (const c of state.cats) for (let i = 0; i < levels(c.slot).poops; i++) owners.push(c.slot);
    const n = owners.length;
    const SPOTS = [[30, 38], [62, 30], [44, 62], [72, 60], [20, 60], [54, 46], [80, 40], [36, 24], [66, 70], [24, 28], [48, 30], [78, 64], [14, 44], [58, 60], [40, 48], [86, 54]];
    dim.innerHTML = `<div class="litter-zoom panel" role="dialog" aria-label="화장실 치우기">
      <button class="btn iconbtn close" type="button" aria-label="닫기">✕</button>
      <h3>화장실 치우기</h3>
      <div class="sandbox"><div class="sand">${SPOTS.slice(0, n).map(([x, y], i) => `<div class="lump" data-i="${i}" data-slot="${owners[i]}" style="left:${x}%;top:${y}%">${artImg('objects-poop', '<i></i>')}</div>`).join('')}</div></div>
      <div class="tools"><div class="trash" aria-label="봉투">${artImg('objects-poop-bag', trashBag)}</div><p class="lhint">삽으로 덩어리를 떠서 봉투에 넣어요</p><div class="scoop" aria-label="모래 삽">${artImg('objects-scoop', scoop)}<i class="scoop-poop">${artImg('objects-poop', '')}</i></div></div>
    </div>`;
    document.body.append(dim);
    const close = () => {
      dim.remove();
      paint();
    };
    dim.querySelector('.close')!.addEventListener('click', close);
    dim.addEventListener('click', (e) => e.target === dim && close());
    const tool = dim.querySelector<HTMLElement>('.scoop')!;
    const trash = dim.querySelector<HTMLElement>('.trash')!;
    let carry: HTMLElement | null = null;
    let left = n;
    let working = false;
    tool.addEventListener('pointerdown', (e) => {
      if (working) return;
      e.preventDefault();
      tool.setPointerCapture(e.pointerId);
      tool.classList.add('lifted');
      const start = tool.getBoundingClientRect();
      const ox = e.clientX - start.left;
      const oy = e.clientY - start.top;
      const move = (ev: PointerEvent) => {
        tool.style.transform = `translate(${ev.clientX - ox - start.left}px, ${ev.clientY - oy - start.top}px) rotate(-12deg)`;
        const head = { x: ev.clientX - ox + start.width * 0.28, y: ev.clientY - oy + start.height * 0.45 };
        if (!carry) {
          for (const l of dim.querySelectorAll<HTMLElement>('.lump:not(.gone)')) {
            const b = l.getBoundingClientRect();
            if (Math.hypot(head.x - (b.left + b.width / 2), head.y - (b.top + b.height / 2)) < Math.max(34, b.width * 0.8)) {
              carry = l;
              l.classList.add('gone');
              tool.classList.add('full');
              sfx('nyangScoop');
              buzz(18);
              const sb = dim.querySelector<HTMLElement>('.sand')!;
              const sr = sb.getBoundingClientRect();
              for (let k = 0; k < 6; k++) floatAt(sb, b.left - sr.left + b.width / 2 + (Math.random() - 0.5) * 30, b.top - sr.top + b.height / 2, '', 'grain');
              break;
            }
          }
        } else {
          const tb = trash.getBoundingClientRect();
          trash.classList.toggle('open', head.x > tb.left - 20 && head.x < tb.right + 20 && head.y > tb.top - 30 && head.y < tb.bottom);
        }
      };
      const up = async () => {
        tool.removeEventListener('pointermove', move);
        tool.removeEventListener('pointerup', up);
        tool.removeEventListener('pointercancel', up);
        tool.classList.remove('lifted');
        const into = trash.classList.contains('open');
        trash.classList.remove('open');
        tool.style.transform = '';
        if (!carry) return;
        const lump = carry;
        if (!into) {
          lump.classList.remove('gone');
          tool.classList.remove('full');
          carry = null;
          return;
        }
        carry = null;
        tool.classList.remove('full');
        working = true;
        sfx('nyangDrop');
        buzz(25);
        trash.classList.add('gulp');
        setTimeout(() => trash.classList.remove('gulp'), 300);
        try {
          const r = await api.clean(Number(lump.dataset.slot) || mainSlot);
          apply(r);
          rewards(r);
          left--;
          if (r.gift) {
            const sb = dim.querySelector<HTMLElement>('.sand')!;
            floatAt(sb, lump.offsetLeft, lump.offsetTop, `<i class="coin-ico"></i> 엽전 +${r.gift}`, 'float gift');
            const lb = lump.getBoundingClientRect();
            flyCoins(lb.left + lb.width / 2, lb.top + lb.height / 2, $('#coins').parentElement, 4);
            sfx('nyangCoin');
            buzz([10, 30, 10]);
          }
          if (left <= 0) {
            dim.querySelector('.lhint')!.textContent = '깨끗해졌어요!';
            setTimeout(close, 900);
          }
        } catch (e) {
          toast(errorText(e));
          // 이미 치운 덩어리면 지우고, 통신 실패면 모래 위로 되돌린다
          if (e instanceof Error && e.message === 'no poop') lump.remove();
          else lump.classList.remove('gone');
        } finally {
          working = false;
        }
      };
      tool.addEventListener('pointermove', move);
      tool.addEventListener('pointerup', up);
      tool.addEventListener('pointercancel', up);
    });
  }

  // ---------- 선물 줍기 ----------
  props.present.el.addEventListener('click', async () => {
    if (busy) return;
    const slot = Number(props.present.el.dataset.slot) || mainSlot;
    busy = true;
    sfx('click');
    try {
      const pb = props.present.el.getBoundingClientRect();
      const r = await api.gift(slot);
      apply(r);
      showPresent(slot, r.present);
      if (r.present.kind === 'coin') flyCoins(pb.left + pb.width / 2, pb.top + pb.height / 2, $('#coins').parentElement, 6);
      const v = viewOf(slot);
      ctx.saw(v, 'present');
      v.actor.say('칭찬해 달라옹!', 1600);
      v.actor.act = { kind: 'pose', pose: 'beg', until: performance.now() + 1800 };
    } catch (e) {
      toast(errorText(e));
    } finally {
      busy = false;
    }
  });
  function presentText(g: Present): string {
    if (g.kind === 'coin') return `엽전 +${g.n}`;
    if (g.kind === 'seed') return `${SEED_NAME[g.id as keyof typeof SEED_NAME] ?? g.id} 씨앗 ${g.n}개`;
    if (g.kind === 'toy') return `${TOYS[g.id as ToyId]?.name ?? g.id} (장난감)`;
    return `${FURNITURE_NAME[g.id] ?? g.id} (가구)`;
  }
  function showPresent(slot: number, g: Present) {
    sfx('nyangGift');
    buzz([10, 30, 10]);
    const dim = document.createElement('div');
    dim.className = 'dim';
    const extra = g.kind === 'toy' ? '<p class="away">놀아 주기에서 쓸 수 있어요</p>' : g.kind === 'seed' ? '<p class="away">베란다 화분에 심을 수 있어요</p>' : g.kind === 'furniture' ? '<p class="away">꾸미기가 열리면 방에 놓을 수 있어요</p>' : '';
    dim.innerHTML = `<div class="summary panel gift-card" role="dialog" aria-label="선물">
      <div class="gift-ico">${presentArt(g.kind)}</div>
      <h3>${esc(josa(catOf(slot).name, '이', '가'))} 선물을 물어 왔어요!</h3>
      <p class="gift-what">${esc(presentText(g))}</p>${extra}
      <p class="tapto">눌러서 닫기</p></div>`;
    dim.addEventListener('click', () => dim.remove());
    document.body.append(dim);
  }

  /** 그 화면 점에 있는 돌보기 물건 (그림 테두리에서 12% 안쪽 — 고양이 그림이 위에 있어도 물건 누르기가 먼저) */
  function careAt(cx: number, cy: number): HTMLElement | null {
    const els = [...[...bowls.values()].flatMap((b) => [b.water.el, b.food.el]), props.litter.el, props.present.el];
    for (const el of els) {
      if (el.classList.contains('hidden')) continue;
      const r = el.getBoundingClientRect();
      if (!(r.width > 0)) continue;
      const ix = r.width * 0.12;
      const iy = r.height * 0.12;
      if (cx > r.left + ix && cx < r.right - ix && cy > r.top + iy && cy < r.bottom - iy) return el;
    }
    return null;
  }

  // 그릇 · 물그릇 · 화장실 · 선물 누르기가 그 위를 가린 고양이 · 가구보다 먼저 (고양이 · 달 조명 등이 그릇을 가려 밥 · 물 주기가 힘들었다)
  room.addEventListener(
    'pointerdown',
    (e) => {
      if (decoOn || room.classList.contains('camera') || !e.isPrimary) return;
      const tg = e.target as HTMLElement;
      if (!tg.closest('.cat,.furn')) return;
      const care = careAt(e.clientX, e.clientY);
      if (!care) return;
      e.preventDefault();
      e.stopPropagation();
      care.click();
    },
    true,
  );

  // ---------- 쓰다듬기 · 고양이 누르기 ----------
  for (const v of views) bindPet(v);
  function bindPet(v: CatView) {
    const cat = v.actor;
    cat.hit.addEventListener('pointerdown', (e) => {
      if (room.classList.contains('camera')) {
        e.preventDefault();
        e.stopPropagation();
        setCamera(false);
        return void takePhoto(v);
      }
      if (v.scene && v.scene !== 'social' && v.scene !== 'furn') return;
      e.preventDefault();
      e.stopPropagation();
      const freed = !!v.scene;
      if (v.scene) freeCat(v);
      cat.hit.setPointerCapture(e.pointerId);
      const x0 = e.clientX;
      const y0 = e.clientY;
      const t0 = performance.now();
      let moved = 0;
      let lx = x0;
      let ly = y0;
      let rubMs = 0;
      let hateMs = 0;
      let lastT = t0;
      let heartAt = 0;
      let petting = false;
      let punched = false;
      const before = cat.act;
      const move = (ev: PointerEvent) => {
        const d = Math.hypot(ev.clientX - lx, ev.clientY - ly);
        moved += d;
        lx = ev.clientX;
        ly = ev.clientY;
        const t = performance.now();
        const dt = Math.min(80, t - lastT);
        lastT = t;
        if (moved < 12 || punched) return;
        if (!petting) {
          petting = true;
          cat.act = { kind: 'pet' };
        }
        if (d < 1) return;
        const spot = cat.spotAt(ev.clientX, ev.clientY);
        const kind = spotKind(catOf(v.slot), spot);
        const rr = room.getBoundingClientRect();
        if (kind === 'hate') {
          hateMs += dt;
          cat.act = { kind: 'hold', pose: 'sit' };
          cat.shake = t + 120;
          if (hateMs > 1400) {
            punched = true;
            cat.act = { kind: 'pose', pose: 'pounce', until: t + 900 };
            cat.say('냥!', 1300, t);
            sfx('nyangPunch');
            buzz([30, 40, 30]);
            room.classList.add('bump');
            setTimeout(() => room.classList.remove('bump'), 300);
            floatAt(room, ev.clientX - rr.left, ev.clientY - rr.top, '🐾', 'float paw');
            toast(`${SPOT_NAME[spot]}는 싫어해요!`);
          }
          return;
        }
        hateMs = Math.max(0, hateMs - dt);
        cat.act = { kind: 'pet' };
        rubMs += dt;
        if (t > heartAt) {
          heartAt = t + (kind === 'like' ? 220 : 380);
          floatAt(room, ev.clientX - rr.left + (Math.random() - 0.5) * 30, ev.clientY - rr.top - 20, '♥', kind === 'like' ? 'float heart' : 'float heart small');
          sfx('nyangPurr', { volume: 0.7 });
          if (Math.random() < 0.3) buzz(6);
        }
        if (rubMs > 1200 && now() - lastPetCall >= CONST.pet_gap_sec + 0.5) {
          lastPetCall = now();
          rubMs = 0;
          void api
            .pet(v.slot, spot)
            .then((r) => {
              apply(r);
              rewards(r);
              if (r.love > 0) floatAt(room, ev.clientX - rr.left, ev.clientY - rr.top - 50, `친밀도 +${r.love}`, 'float love');
              if (r.kind === 'like') sfx('nyangHeart');
            })
            .catch(() => {
              /* 너무 잦음 · 통신 — 하트만 보여 준다 */
            });
        }
      };
      const up = () => {
        cat.hit.removeEventListener('pointermove', move);
        cat.hit.removeEventListener('pointerup', up);
        cat.hit.removeEventListener('pointercancel', up);
        if (punched) return;
        if (!petting && moved < 12 && performance.now() - t0 < 500) {
          // 가구 · 어울리기 연출에서 풀어 줬으면(또는 끝없는 hold 면) 그 자세로 되돌리지 않는다 — 되돌리면 think() 가 다시 돌지 않아 그대로 굳었다
          cat.act = freed || before.kind === 'hold' ? { kind: 'pose', pose: 'sit', until: performance.now() + 1500 } : before;
          openSheet(v.slot);
          return;
        }
        if (petting) {
          cat.act = { kind: 'pose', pose: 'blink', until: performance.now() + 1200 };
          if (Math.random() < 0.5) cat.say('골골…', 1300);
        }
      };
      cat.hit.addEventListener('pointermove', move);
      cat.hit.addEventListener('pointerup', up);
      cat.hit.addEventListener('pointercancel', up);
    });
  }
  $('#catBtn').addEventListener('click', () => openSheet(sheetSlot));

  // ---------- 바닥을 누르면: 친밀도 4단계부터 따라온다 ----------
  room.addEventListener('pointerdown', (e) => {
    const tgt = e.target as HTMLElement;
    if (busy || view !== 'room' || !(tgt === room || tgt.classList.contains('floor') || tgt.classList.contains('floor-art') || tgt.classList.contains('attic-floor'))) return;
    const rr = room.getBoundingClientRect();
    if (e.clientY - rr.top < floorRect().top - 10) return;
    const fl = toFloor(e.clientX, e.clientY);
    floatAt(room, e.clientX - rr.left, e.clientY - rr.top, '', 'tapdot');
    views.forEach((v, i) => {
      if (v.scene === 'social' || v.scene === 'furn' || v.actor.vanish) return;
      follow(ctx, v, i ? { x: clamp(fl.x + (i % 2 ? 0.1 : -0.1) * Math.ceil(i / 2), 0.03, 0.97), y: clamp(fl.y + 0.04 * i, 0, 1) } : fl);
    });
  });

  // ---------- 고양이 정보 창 ----------
  function openSheet(slot: number) {
    // 마중 중(문 앞 연출)에는 열지 않는다 — 그사이 츄르 · 놀이를 시작하면 마중이 끝날 때 연출 상태를 지웠다
    if (sheet || busy || greeting) return;
    sheetSlot = slot;
    sfx('nyangMeow', { rate: 1.15 });
    sheet = document.createElement('div');
    sheet.className = 'dim sheet-dim';
    sheet.innerHTML = `<div class="sheet panel" role="dialog" aria-label="고양이 정보"><div class="sheet-body"></div></div>`;
    document.body.append(sheet);
    sheetPress = false;
    sheet.addEventListener('pointerdown', () => (sheetPress = true));
    const release = () => (sheetPress = false);
    sheet.addEventListener('pointerup', release);
    sheet.addEventListener('pointercancel', release);
    sheet.addEventListener('pointerleave', release);
    sheet.addEventListener('click', (e) => {
      const el = e.target as HTMLElement;
      if (el === sheet || el.closest('[data-close]')) return closeSheet();
      if (el.closest('[data-back]')) return (sheetMode = 'main'), (releaseArmed = 0), paintSheet();
      if (el.closest('[data-release]')) return openRelease();
      if (el.closest('[data-release-go]')) return pressRelease();
      if (el.closest('[data-cure]')) return void doCure((el.closest('[data-cure]') as HTMLElement).dataset.cure ?? 'blanket');
      if (el.closest('[data-shop]')) {
        const tab = (el.closest('[data-shop]') as HTMLElement).dataset.shop as Parameters<typeof openShop>[1];
        closeSheet();
        return openShop(ctx, tab);
      }
      const chip = el.closest<HTMLElement>('[data-chip]');
      if (chip) {
        sheetSlot = Number(chip.dataset.chip);
        sheetMode = 'main';
        releaseArmed = 0;
        sfx('nyangMeow', { rate: 1.1 + Math.random() * 0.3 });
        return paintSheet();
      }
      if (el.closest('[data-photo]')) {
        const v = viewOf(sheetSlot);
        closeSheet();
        return void takePhoto(v);
      }
      const act = el.closest<HTMLElement>('[data-act]')?.dataset.act;
      if (act === 'play') return (sheetMode = 'toys'), paintSheet();
      if (act === 'churu') return chooseChuru();
      if (act === 'brush') return startBrush();
      const toy = el.closest<HTMLElement>('[data-toy]')?.dataset.toy as ToyId | undefined;
      if (toy) return startPlay(toy);
      const fl = el.closest<HTMLElement>('[data-flavor]')?.dataset.flavor as ChuruId | undefined;
      if (fl) return startChuru(fl);
    });
    sheetMode = 'main';
    releaseArmed = 0;
    paintSheet();
  }
  let sheetMode: 'main' | 'toys' | 'churu' | 'release' = 'main';
  function closeSheet() {
    sheet?.remove();
    sheet = null;
  }
  const today = () => kstDay(Math.floor(now()));
  /** 바뀐 때만 다시 그린다 (0.5초마다 그대로 다시 그리면 누르는 사이 단추가 바뀌어 눌림이 사라진다) */
  function setHtml(el: Element, html: string) {
    // artImg 는 부를 때마다 대체 그림 번호(data-fb)가 바뀐다 — 그 번호는 빼고 비교한다
    const key = html.replace(/ data-fb="\d+"/g, '');
    if ((el as HTMLElement).dataset.html === key) return;
    (el as HTMLElement).dataset.html = key;
    el.innerHTML = html;
  }
  function paintSheet() {
    if (!sheet) return;
    const c = catOf(sheetSlot);
    const lv = levels(sheetSlot);
    const p = PERSONALITY[c.personality];
    const l = loveLevel(c.love);
    const body = sheet.querySelector('.sheet-body')!;
    const chips = state.cats.length > 1
      ? `<div class="cat-chips">${state.cats.map((x) => `<button type="button" class="chip ${x.slot === sheetSlot ? 'sel' : ''}" data-chip="${x.slot}"><i style="--dot:${coatDot(x.color, x.pattern)}"></i>${esc(x.name)}</button>`).join('')}</div>`
      : '';
    const head = `<button class="btn iconbtn close" type="button" data-close aria-label="닫기">✕</button>${chips}<h3>${esc(c.name)}</h3>`;
    if (sheetMode === 'toys') {
      setHtml(body, `${head}<p class="likes">어떤 장난감으로 놀아 줄까요? (30초)</p>
        <div class="choices">${TOY_IDS.map((id) => {
          const own = hasToy(state.profile, id);
          const fav = p.toy === id;
          return `<button class="btn choice ${own ? '' : 'locked'}" type="button" ${own ? `data-toy="${id}"` : 'disabled'}>
            <span class="cico">${toyIcon(id)}</span><b>${TOYS[id].name}</b><small>${own ? TOYS[id].desc : '상점에서 살 수 있어요'}</small>${fav ? '<em class="fav">♥ 좋아해요</em>' : ''}</button>`;
        }).join('')}</div>
        ${TOY_IDS.some((id) => !hasToy(state.profile, id)) ? '<button class="btn wide" type="button" data-shop="toy">🛒 상점에서 장난감 보기</button>' : ''}
        <button class="btn wide" type="button" data-back>뒤로</button>`);
      return;
    }
    if (sheetMode === 'churu') {
      const n = c.churuDay === today() ? c.churuN : 0;
      setHtml(body, `${head}<p class="likes">어떤 맛을 줄까요? 오늘 ${n}/${CONST.churu_day_max}개 먹었어요</p>
        <div class="choices three">${CHURU_IDS.map((id) => {
          const have = itemCount(state.profile, `churu:${id}`);
          const fav = p.churu === id;
          return `<button class="btn choice ${have ? '' : 'locked'}" type="button" ${have ? `data-flavor="${id}"` : 'disabled'}>
            <span class="cico">${artImg(`objects-churu-${id}`, `<span class="churu-chip" style="--c:${CHURU[id].color}"></span>`, 'art churu-ico')}</span><b>${CHURU[id].name}</b><small>${have}개</small>${fav ? '<em class="fav">♥ 제일 좋아</em>' : ''}</button>`;
        }).join('')}</div>
        <button class="btn wide" type="button" data-shop="churu">🛒 츄르 사기 (해피코인 4개)</button>
        <button class="btn wide" type="button" data-back>뒤로</button>`);
      return;
    }
    if (sheetMode === 'release') {
      const photos = state.album.filter((a) => a.slot === c.slot).length;
      const usedToday = state.profile.releaseDay >= today();
      const armed = releaseArmed > performance.now();
      const pic = releaseArt.get(c.slot);
      setHtml(body, `${head}
        <div class="release-box">
          <div class="release-cat">${pic ? `<img src="${pic}" alt="">` : ''}</div>
          <p class="release-q"><b>${esc(josa(c.name, '을', '를'))}</b> 보호소로 돌려보낼까요?</p>
          <ul class="release-notes">
            <li>💔 친밀도(Lv${l.level})와 추억${photos ? `(사진 ${photos}장)` : ''}이 사라져요</li>
            <li>↩️ 되돌릴 수 없어요 · 놓아주기는 하루에 한 번이에요</li>
            <li>🏠 입양 자리 · 다락방 · 씨앗처럼 이미 열린 것은 그대로예요</li>
            ${c.present ? '<li class="warn">🎁 물어 온 선물이 있어요 — 먼저 받아 주세요</li>' : ''}
          </ul>
          ${usedToday
            ? '<p class="release-wait">오늘은 이미 놓아주었어요. 내일 다시 할 수 있어요</p>'
            : `<button class="btn wide release-go ${armed ? 'armed' : ''}" type="button" data-release-go>${armed ? `한 번 더 누르면 ${esc(josa(c.name, '과', '와'))} 작별해요` : '🕊️ 놓아주기'}</button>`}
          <button class="btn primary wide" type="button" data-back>더 함께 살래요</button>
        </div>`);
      return;
    }
    const bar = (name: string, ico: string, v: number, extra = '') =>
      `<div class="stat"><span>${ico} ${name}</span><div class="track"><i style="width:${Math.round((v / CONST.max) * 100)}%" class="${v < CONST.half ? 'low' : ''}"></i></div><em>${Math.round((v / CONST.max) * 100)}%${extra}</em></div>`;
    const brushed = c.brushDay === today();
    const churuN = c.churuDay === today() ? c.churuN : 0;
    const churuHave = CHURU_IDS.reduce((s, id) => s + itemCount(state.profile, `churu:${id}`), 0);
    const seenN = c.seen.filter((id) => BEHAVIOR[id]).length;
    setHtml(body, `${head}
      <div class="ai-head"><span class="tag">${coatName(c.color, c.pattern)}</span><span class="tag pink">${p.name}</span>${lv.sick ? `<span class="tag blue">${lv.curing ? '쉬는 중' : '감기 기운'}</span>` : ''}</div>
      <div class="love"><span>친밀도 <b>Lv${l.level}</b></span><div class="track"><i style="width:${l.need ? Math.round((l.have / l.need) * 100) : 100}%"></i></div><em>${l.need ? `${Math.floor((l.have / l.need) * 100)}%` : '최고'}</em></div>
      ${bar('배부름', ico('objects-bowl-food-full', '🍚'), lv.full)}
      ${bar('목마름', ico('objects-bowl-water-full', '💧'), lv.water, lv.spoiled ? ' · 상함' : '')}
      ${bar('청결', ico('icons-clean', '🧹'), lv.clean, lv.poops ? ` · 똥 ${lv.poops}` : '')}
      ${bar('기분', ico('icons-mood', '😺'), lv.mood)}
      <p class="likes">좋아하는 곳: ${p.likes.map((s) => SPOT_NAME[s]).join(' · ')} · 싫어하는 곳: ${p.dislikes.map((s) => SPOT_NAME[s]).join(' · ')}<br/>좋아하는 장난감: ${TOYS[p.toy].name} · 츄르: ${CHURU[p.churu].name} · 본 행동 ${seenN}/${BEHAVIORS.length}</p>
      ${lv.sick && !lv.curing ? `<button class="btn primary wide" data-cure="blanket" type="button">담요 덮어 주기</button>${itemCount(state.profile, 'medicine') ? `<button class="btn wide" data-cure="medicine" type="button">💊 약 간식 주기 (${itemCount(state.profile, 'medicine')}개)</button>` : ''}` : ''}
      <div class="acts">
        <button class="btn" data-act="play" type="button">${ico('objects-rod', '🎣')}<small>놀아 주기</small></button>
        <button class="btn ${brushed ? 'done' : ''}" data-act="brush" type="button">${ico('objects-brush', '🪮')}<small>${brushed ? '오늘 했어요' : '빗질'}</small></button>
        <button class="btn" data-photo type="button">${ico('icons-camera', '📷')}<small>사진</small></button>
        <button class="btn ${churuN >= CONST.churu_day_max || !churuHave ? 'done' : ''}" data-act="churu" type="button">${ico('objects-churu-tuna', '🍡')}<small>츄르 ${churuHave}</small></button>
      </div>
      ${o.released ? '<button class="release-link" type="button" data-release>보호소로 돌려보내기</button>' : ''}`);
  }

  // ---------- 놓아주기: 확인 (두 번 눌러야) → 인사하고 문으로 나간다 → 방을 다시 연다 ----------
  /** 두 번째 누름을 기다리는 끝 (performance.now, 0 = 아님) */
  let releaseArmed = 0;
  /** 확인 창의 고양이 그림 (자리마다 한 번 받아 둔다) */
  const releaseArt = new Map<number, string>();
  function openRelease() {
    const c = catOf(sheetSlot);
    sheetMode = 'release';
    releaseArmed = 0;
    sfx('nyangMeow', { rate: 0.85 });
    if (!releaseArt.has(c.slot))
      void catArt(c.color, 'sit', c.pattern).then((u) => {
        releaseArt.set(c.slot, u);
        if (sheet && sheetMode === 'release') paintSheet();
      }, () => undefined);
    paintSheet();
  }
  function pressRelease() {
    if (releasing) return;
    const t = performance.now();
    if (releaseArmed <= t) {
      // 첫 누름: 4초 안에 한 번 더
      releaseArmed = t + 4000;
      sfx('toggle');
      buzz(15);
      paintSheet();
      later(() => {
        if (releaseArmed && releaseArmed <= performance.now() && sheet && sheetMode === 'release') paintSheet();
      }, 4100);
      return;
    }
    releaseArmed = 0;
    void doRelease();
  }
  async function doRelease() {
    if (releasing || !o.released) return;
    releasing = true;
    const slot = sheetSlot;
    const c = catOf(slot);
    const v = viewOf(slot);
    const gone = state.album.filter((a) => a.slot === slot).map((a) => a.id);
    try {
      const r = await api.release(slot, gone);
      if (!alive) return;
      closeSheet();
      await farewell(v, c.name);
      dispose();
      o.released(r.state, c.name);
    } catch (e) {
      toast(errorText(e));
      paintSheet();
    } finally {
      releasing = false;
    }
  }
  /** 작별: 다른 고양이들이 배웅하고, 떠나는 고양이는 인사한 뒤 문으로 걸어 나간다 (그사이 아무것도 누르지 못한다) */
  async function farewell(v: CatView, name: string) {
    if (view !== 'room') go('room');
    if (attic.place() !== 'living') attic.switchTo('living');
    busy = true;
    setCamera(false);
    for (const x of views) freeCat(x);
    // 떠나는 고양이는 방 가운데 앞, 남는 고양이들은 왼쪽 아래에 한 줄로 (말풍선이 겹치지 않게 떨어져 선다)
    v.scene = 'greet';
    const a = v.actor;
    const others = views.filter((x) => x !== v);
    const SEND = [{ x: 0.16, y: 0.86 }, { x: 0.36, y: 0.94 }, { x: 0.12, y: 0.62 }];
    walkTo(v, { x: 0.64, y: 0.62 }, { kind: 'hold', pose: 'beg' }, true);
    others.forEach((x, i) => {
      x.scene = 'greet';
      walkTo(x, SEND[i % SEND.length], { kind: 'hold', pose: 'sit' }, true);
    });
    const met = performance.now() + 2500;
    while (performance.now() < met && [v, ...others].some((x) => (x.actor.act as Act).kind === 'walk')) await wait(60);
    for (const x of others) x.actor.facing = 1;
    a.facing = -1;
    a.say('고마웠다옹… 안녕!', 2000);
    sfx('nyangMeow', { rate: 0.8 });
    buzz(20);
    await wait(2100);
    // 배웅: 한 마리씩 차례로
    others.forEach((x, i) => later(() => x.actor.say(i ? '냥…' : `잘 가, ${name}…`, 1400), i * 650));
    await wait(Math.max(900, others.length * 650));
    const door = $('#door');
    door.classList.add('open');
    sfx('click');
    await wait(300);
    walkTo(v, { x: 0.88, y: 0.04 }, { kind: 'hold', pose: 'sit' });
    const until = performance.now() + 5000;
    while (performance.now() < until && (a.act as Act).kind === 'walk') await wait(60);
    a.facing = -1;
    a.say('냐앙~', 1000);
    await wait(700);
    a.el.classList.add('leaving');
    await wait(650);
    a.remove();
    door.classList.remove('open');
    sfx('click', { rate: 0.8 });
    await wait(500);
  }
  function startPlay(toy: ToyId) {
    const v = viewOf(sheetSlot);
    closeSheet();
    void playGame(ctx, v, toy);
  }
  function chooseChuru() {
    const c = catOf(sheetSlot);
    const n = c.churuDay === today() ? c.churuN : 0;
    if (n >= CONST.churu_day_max) {
      const v = viewOf(sheetSlot);
      closeSheet();
      refuseChuru(v);
      toast('츄르는 하루 2개까지만 먹어요');
      return;
    }
    if (!CHURU_IDS.some((id) => itemCount(state.profile, `churu:${id}`) > 0)) {
      closeSheet();
      toast('츄르가 없어요. 상점에서 해피코인으로 살 수 있어요');
      return openShop(ctx, 'churu');
    }
    sheetMode = 'churu';
    paintSheet();
  }
  function startChuru(flavor: ChuruId) {
    const v = viewOf(sheetSlot);
    closeSheet();
    void giveChuru(ctx, v, flavor);
  }
  function startBrush() {
    const c = catOf(sheetSlot);
    if (c.brushDay === today()) return toast(kstDay(c.adoptedAt) === today() && state.profile.releaseDay === today() ? '오늘 온 아이는 내일부터 빗질해 주세요' : '오늘은 벌써 빗질했어요. 내일 또 해 주세요');
    const v = viewOf(sheetSlot);
    closeSheet();
    void brushCat(ctx, v);
  }
  let curingReq = false;
  async function doCure(kind: string) {
    if (curingReq) return;
    curingReq = true;
    try {
      const slot = sheetSlot;
      const r = await api.cure(slot, kind);
      apply(r);
      sfx('tankHeal');
      buzz(20);
      toast(kind === 'medicine' ? '약 간식을 먹었어요. 2시간 뒤면 나아요' : '담요를 덮어 주었어요. 2시간 뒤면 나아요');
      viewOf(slot).actor.act = { kind: 'pose', pose: 'sleep', until: performance.now() + 15000 };
    } catch (e) {
      toast(errorText(e));
    } finally {
      curingReq = false;
    }
  }

  // ---------- 사진 (5단계): 찍은 순간의 화면 그대로 + 지금 하는 행동 · 자세 · 방향을 앨범에 ----------
  let shooting = false;
  /** 자세 · 걸음으로 고른 행동 (따로 하는 행동이 없을 때) */
  const plainBehavior = (a: CatActor) => (a.act.kind === 'walk' ? 'walk' : a.pose === 'sleep' ? 'sleep' : a.pose === 'loaf' ? 'loaf' : 'sit');
  function takePhoto(v: CatView) {
    const a = v.actor;
    if (a.vanish) return toast('숨숨집 속이라 보이지 않아요');
    const behavior = v.behavior === 'walk' ? plainBehavior(a) : v.behavior ?? plainBehavior(a);
    const mv = v.mate != null ? views.find((x) => x.slot === v.mate) : undefined;
    void shoot(room, v.slot, a, behavior, mv);
  }
  /** 베란다 📷: 따라와 있는 고양이를 베란다 화면째 찍는다. 없으면 불러 온다 */
  function takeVerandaPhoto() {
    const a = veranda.visitor();
    if (a) return void shoot($('#veranda'), views[0].slot, a, plainBehavior(a));
    const r = veranda.callCat();
    toast(r === 'coming' ? '고양이를 불렀어요. 오면 다시 찍어요' : r === 'sick' ? '감기 기운이라 베란다에 나오지 않아요' : '고양이가 지금은 바빠요. 조금 뒤에 찍어요');
    if (r === 'coming') sfx('click');
  }
  async function shoot(target: HTMLElement, slot: number, a: CatActor, behavior: string, mv?: CatView) {
    if (shooting) return;
    shooting = true;
    // 번쩍임보다 먼저 화면을 뜬다 (번쩍임은 captureRoom 이 뺀다). 앨범이 꽉 찼으면 뜨지 않는다
    const shot = state.album.length < CONST.album_max ? captureRoom(target).catch(() => null) : Promise.resolve(null);
    flash(target);
    sfx('click', { rate: 0.7 });
    buzz(20);
    try {
      const r = await api.photo(slot, behavior, photoPose(a.pose), a.facing, mv ? mv.slot : 0, mv ? photoPose(mv.actor.pose) : '');
      apply(r);
      // 그림은 기다리지 않는다 (아이폰은 몇 초). 올리기에 실패하면 다음 접속부터 다시 그린 사진으로 보인다
      // 사진이 있는지는 이 답의 앨범으로 본다 — 같은 초에 먼저 보낸 다른 동작의 답이 늦게 와 화면 상태(state)를 덮었어도 그림은 올린다
      void shot.then((img) => {
        if (!img || !r.state.album.some((p) => p.id === r.id)) return;
        setShot(r.id, URL.createObjectURL(img));
        return api.savePhotoImage(r.id, img);
      }).catch(() => undefined);
      toast(`📷 앨범에 넣었어요 (${r.state.album.length}/${CONST.album_max})${r.added ? ` · 📖 처음 본 행동: ${BEHAVIOR[behavior]?.name ?? ''}` : ''}`, 2400);
      if (r.added) sfx('nyangGift', { volume: 0.5 });
    } catch (e) {
      toast(errorText(e));
      if (e instanceof Error && e.message === 'album full') openAlbum(ctx);
    } finally {
      shooting = false;
    }
  }
  // 사진 모듈은 방이 열리고 조금 뒤에 받아 둔다 (첫 셔터가 기다리지 않게)
  later(preloadCapture, 3000);
  /** 아래 띠 📷: 한 마리면 바로, 여러 마리면 찍을 고양이를 누른다 */
  $('#camBtn').addEventListener('click', () => {
    if (busy) return;
    if (view === 'veranda') return takeVerandaPhoto();
    if (views.length === 1) return void takePhoto(main);
    setCamera(!room.classList.contains('camera'));
    if (room.classList.contains('camera')) {
      toast('찍을 고양이를 눌러요');
      sfx('click');
    }
  });

  // ---------- 꾸미기 (5단계) ----------
  function startDeco() {
    if (busy || decoOn) return;
    if (view !== 'room') go('room');
    decoOn = true;
    setCamera(false);
    openDeco({
      ctx, room, stage, furnish, geo, where: attic.place(),
      care: () => (attic.place() === 'living' ? ((r) => ({ bowls: [r[0], r[1]], litter: r[2] }))(careRects()) : null),
      preview(items, st) {
        furnish.sync(items, state.profile.layout.vase);
        applyStyles(room, st);
        layout();
      },
      done() {
        decoOn = false;
        paint();
        // 가구가 옮겨졌으니 연출 중인 고양이는 놓아준다
        for (const v of views) if (v.scene === 'furn' || v.scene === 'social') freeCat(v), (v.actor.act = { kind: 'idle', until: 0 });
      },
    });
  }
  // 꽃병 누르기 (꾸미기 밖): 꽃 꽂기
  room.addEventListener('click', (e) => {
    const f = (e.target as HTMLElement).closest<HTMLElement>('.furn');
    if (!f || decoOn || busy) return;
    if (f.dataset.furn === 'vase') chooseVase(ctx);
  });

  // ---------- 집사 랭킹 (HAPPY WORLD 랭킹 창) ----------
  root.querySelector('#rankBtn')?.addEventListener('click', async () => {
    sfx('click');
    if (!(await o.openRanking?.())) toast('랭킹을 열지 못했어요');
  });

  // ---------- 이웃집 구경 · 받은 칭찬 알림 (home-visit.ts) ----------
  const goVisit = (userId: string) => {
    if (!o.visit || busy || decoOn || greeting) return;
    dispose();
    o.visit(userId);
  };
  root.querySelector('#nbBtn')?.addEventListener('click', () => {
    sfx('click');
    openPeopleSheet('🏘️ 이웃집', o.neighbours ?? [], '이웃의 집에 놀러 가서 고양이들을 구경하고 칭찬해 보세요', goVisit);
  });
  if (o.visit) mountPraiseNote({ api, stage, visit: goVisit, calm: () => !busy && !decoOn && !greeting && !sheet });

  // ---------- 설정 (배경음 · 효과음 · 진동) ----------
  $('#setBtn').addEventListener('click', () => openSettings());
  function openSettings() {
    const snd = getSound();
    sfx('click');
    const dim = document.createElement('div');
    dim.className = 'dim';
    const seg = (k: string, on: boolean) =>
      `<div class="seg" data-k="${k}"><button type="button" data-v="1" class="${on ? 'sel' : ''}">켜기</button><button type="button" data-v="0" class="${on ? '' : 'sel'}">끄기</button></div>`;
    const paintSet = () => {
      dim.innerHTML = `<div class="settings panel" role="dialog" aria-label="설정"><h3>⚙️ 설정</h3>
        <div class="row"><span>🎵 배경음</span>${seg('bgm', snd?.isBgmOn() ?? true)}</div>
        <div class="row"><span>🔊 효과음</span>${seg('sfx', !(snd?.isMuted() ?? false))}</div>
        <div class="row"><span>📳 진동</span>${seg('vibe', vibeOn())}</div>
        <button class="btn wide" type="button" data-close>닫기</button></div>`;
    };
    paintSet();
    dim.addEventListener('click', (e) => {
      const el = e.target as HTMLElement;
      if (el === dim || el.closest('[data-close]')) return dim.remove();
      const b = el.closest<HTMLElement>('.seg button');
      if (!b) return;
      const on = b.dataset.v === '1';
      const k = b.parentElement!.dataset.k;
      if (k === 'bgm') snd?.setBgmOn(on);
      else if (k === 'sfx') snd?.setMuted(!on);
      else {
        setVibe(on);
        if (on) buzz(30);
      }
      sfx('toggle');
      paintSet();
    });
    document.body.append(dim);
  }

  // ---------- 서버와 맞추기 ----------
  const refresh = async () => {
    const was = applied;
    try {
      const r = await api.state(false);
      // 기다리는 동안 다른 돌보기 답이 왔으면 그쪽이 더 새 상태다
      if (applied === was) apply(r);
    } catch {
      /* 다음에 */
    }
  };
  // 숨겨진 동안은 묻지 않는다 (돌아오면 아래 onVisible 이 맞춘다)
  const timer = setInterval(() => { if (!document.hidden) void refresh(); }, 60_000);
  /** 화면이 숨겨진 때 (게임 시각) — 오래 떠나 있다 돌아오면 들어올 때처럼 선물 · 마중 · 요약 */
  let hiddenAt = 0;
  const onVisible = async () => {
    if (document.visibilityState === 'hidden') {
      hiddenAt = now();
      return;
    }
    const gone = hiddenAt ? now() - hiddenAt : 0;
    hiddenAt = 0;
    // 탭을 잠깐 오갈 때마다 묻지 않는다 — 마지막 답이 30초 안이면 그대로 둔다
    if (gone < SUMMARY_SEC) {
      if (Date.now() - lastReply > 30_000) void refresh();
      return;
    }
    try {
      const r = await api.state(true);
      if (!alive) return;
      apply(r);
      welcome(r.away);
    } catch {
      /* 다음에 */
    }
  };
  document.addEventListener('visibilitychange', onVisible);

  // ---------- 들어올 때 ----------
  // 들어올 때마다 고양이들은 방 안 아무 빈 바닥에서 시작한다 (가구와 겹치지 않게)
  for (const v of views) v.actor.pos = freeSpot(ctx, 0.1, 0.9, 0.35, 0.92);
  const c0 = catOf(mainSlot);
  if (o.fresh) {
    const nv = viewOf(o.fresh);
    const nc = catOf(o.fresh);
    nv.actor.say('냐앙!', 2000);
    toast(`${josa(nc.name, '이', '가')} 집에 왔어요!`);
    nv.actor.act = { kind: 'pose', pose: 'beg', until: performance.now() + 2500 };
    if (o.fresh === 1 && itemCount(state.profile, `churu:${PERSONALITY[c0.personality].churu}`) > 0)
      setTimeout(() => toast(`입양 선물로 ${CHURU[PERSONALITY[c0.personality].churu].name} 츄르 ${CONST.start_churu}개를 받았어요`, 2600), 2400);
    if (o.fresh > 1) {
      // 먼저 살던 고양이가 다가와 인사 (킁킁)
      const old = views.find((x) => x.slot !== o.fresh)!;
      nv.actor.pos = { x: 0.62, y: 0.6 };
      walkTo(old, { x: 0.78, y: 0.62 }, { kind: 'pose', pose: 'sit', until: 0, ms: 2500, face: -1 });
      setTimeout(() => old.actor.say('킁킁… 새 친구냥?', 2000), 1500);
    }
  } else welcome(o.away, false);
  if (o.note) later(() => toast(o.note!, 4200), o.fresh ? 2600 : 900);
  /** 들어올 때 · 오래 숨겨졌다 돌아왔을 때: 문 앞 마중 · 요약 카드 */
  function welcome(away: number, summary = true) {
    const calm = !busy && !decoOn && !sheet && view === 'room' && attic.place() === 'living' && views.every((v) => !v.scene || v.scene === 'social' || v.scene === 'furn');
    if (calm && !greeting && away >= GREET_SEC && !state.cats.every((c) => levels(c.slot).sick)) {
      for (const v of views) freeCat(v);
      void greet();
    }
    if (summary && (away >= SUMMARY_SEC || state.cats.some((c) => levels(c.slot).sick))) showSummary(away);
  }
  /** 오랜만이면 문이 열리고 고양이가 문 앞까지 달려와 맞이한다 (선물이 있으면 물어 와서 내려놓는다) */
  async function greet() {
    // 아프지 않은 고양이 모두가 문 앞(오른쪽)으로 달려온다 — 첫 고양이가 앞장
    const vs = views.filter((x) => !levels(x.slot).sick);
    const DOOR = [{ x: 0.86, y: 0.06 }, { x: 0.74, y: 0.14 }, { x: 0.94, y: 0.2 }, { x: 0.66, y: 0.24 }];
    greeting = true;
    vs.forEach((v) => {
      v.scene = 'greet';
      v.actor.pos = freeSpot(ctx, 0.1, 0.9, 0.35, 0.92);
      v.actor.act = { kind: 'pose', pose: 'sleep', until: Infinity };
    });
    const door = $('#door');
    await wait(500);
    door.classList.add('open');
    sfx('click');
    await wait(450);
    for (const v of vs) {
      v.actor.act = { kind: 'hold', pose: 'sit' };
      v.actor.say('!', 600);
    }
    sfx('nyangMeow', { rate: 1.3 });
    await wait(500);
    vs.forEach((v, i) => {
      v.actor.perky = true;
      later(() => walkTo(v, DOOR[i % DOOR.length], { kind: 'hold', pose: 'beg' }, true), i * 220);
    });
    // 마중 중에 밥·물을 주면 그 고양이는 그릇으로 가 'beg' 가 되지 않는다 → 6초까지만 기다린다
    const until = performance.now() + 6000;
    while (performance.now() < until && vs.some((v) => (v.actor.act as Act).kind !== 'hold' || (v.actor.act as { pose?: string }).pose !== 'beg')) await wait(50);
    // 그사이 밥 · 물로 다른 일을 시작한 고양이는 빼고
    for (const v of vs) {
      if (v.scene !== 'greet') continue;
      const a = v.actor;
      a.perky = false;
      a.facing = 1;
      a.setFx('sparkle');
      ctx.saw(v, 'greet');
      for (let i = 0; i < 4; i++)
        later(() => {
          const p = a.heartPoint();
          floatAt(room, p.x, p.y, '♥', 'float heart');
        }, i * 180);
    }
    vs[0]?.actor.say('냐앙~! 왔다옹!', 2200);
    if (vs[1]) later(() => vs[1].actor.say('냥냥!', 1600), 500);
    sfx('nyangMeow');
    buzz([10, 30, 10]);
    await wait(2300);
    for (const v of vs) v.actor.setFx('none');
    door.classList.remove('open');
    greeting = false;
    for (const v of vs) {
      if (v.scene !== 'greet') continue;
      v.scene = null;
      v.actor.act = { kind: 'pose', pose: 'sit', until: performance.now() + 1000 + Math.random() * 1500 };
    }
    const pc = state.cats.find((c) => c.present);
    if (pc) {
      // 물어 온 선물을 내려놓는다
      const v = viewOf(pc.slot);
      v.actor.say('선물이다옹!', 1600);
      walkTo(v, { x: props.present.at.x + 0.12, y: props.present.at.y + 0.02 }, { kind: 'pose', pose: 'sit', until: 0, ms: 3000, face: -1 });
    }
    paint();
  }
  if (o.away >= SUMMARY_SEC || state.cats.some((c) => levels(c.slot).sick)) showSummary(o.away);
  function showSummary(away: number) {
    const c = catOf(mainSlot);
    const lines: string[] = [];
    const many = state.cats.length > 1;
    let poops = 0;
    for (const x of state.cats) {
      const lv = levels(x.slot);
      const nm = many ? `${x.name}: ` : '';
      if (lv.sick) lines.push(`${nm}${lv.curing ? '담요를 덮고 쉬는 중이에요' : '감기 기운이 있어요 (에취!)'}`);
      if (lv.full < CONST.half) lines.push(`${nm}${lv.full === 0 ? '밥그릇이 텅 비었어요' : '밥이 얼마 안 남았어요'}`);
      if (lv.spoiled) lines.push(`${nm}물이 상했어요`);
      else if (lv.water < CONST.half) lines.push(`${nm}물이 거의 없어요`);
      if (lv.mood < CONST.half) lines.push(`${nm}심심해하고 있어요`);
      poops += lv.poops;
    }
    if (poops) lines.push(`화장실에 똥 ${poops}개`);
    if (state.cats.some((x) => x.present)) lines.push('선물을 물어 왔어요!');
    const t = Math.floor(now());
    const ready = new Map<string, number>();
    for (const p of state.pots) if (potStage(p, t) === 3) ready.set(p.plant, (ready.get(p.plant) ?? 0) + 1);
    for (const [id, n] of ready) lines.push(`${SEED_NAME[id as keyof typeof SEED_NAME]} ${n}개 수확할 수 있어요`);
    if (!lines.length) lines.push('모두 괜찮아요. 쓰다듬어 줄까요?');
    const h = Math.floor(away / 3600);
    const dim = document.createElement('div');
    dim.className = 'dim';
    dim.innerHTML = `<div class="summary panel" role="dialog" aria-label="요약">
      <h3>${many ? '고양이들이' : esc(josa(c.name, '이', '가'))} 집사를 기다렸어요</h3>
      ${away > 0 ? `<p class="away">${h >= 24 ? `${Math.floor(h / 24)}일 ${h % 24}시간` : `${h}시간`} 만이에요</p>` : ''}
      <ul>${lines.map((l) => `<li>${esc(l)}</li>`).join('')}</ul>
      <p class="tapto">눌러서 닫기</p></div>`;
    dim.addEventListener('click', () => dim.remove());
    // 마중을 먼저 보고 나서 카드
    later(() => document.body.append(dim), greeting ? 4200 : 0);
  }

  // 배경음: 밤에는 편안한 곡 (파일이 없으면 소리 없이). paint 가 시간대가 바뀔 때마다 부른다 — 마지막으로 튼 곡과 비교
  bgm();

  // 개발용 (?local=1): 콘솔에서 행동 시키기 · 장면 시간 재기
  if (api.kind === 'local') (window as unknown as { __nyang: unknown }).__nyang = { ctx, views, act: (slot: number, id: string) => devAct(ctx, viewOf(slot), id), clear: () => clearClaims(ctx), room: (to: 'living' | 'attic') => attic.switchTo(to), grid: () => floorGrid() };
  requestAnimationFrame(frame);
  function dispose() {
    alive = false;
    ro.disconnect();
    clearInterval(timer);
    for (const id of timers) clearTimeout(id);
    timers.clear();
    veranda.leave();
    document.removeEventListener('visibilitychange', onVisible);
  }
  return dispose;
}
