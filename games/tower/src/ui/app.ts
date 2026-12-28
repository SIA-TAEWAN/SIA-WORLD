/**
 * 시아의탑 화면: 처음 화면 · 캐릭터 만들기 · 탑(게임 화면 + HUD + 조작) · 메뉴 · 상점 · 쓰러짐 · 10층 돌파 · 100층 엔딩.
 * 진행 상태(ctx.data)는 늘 '서버가 마지막으로 준 것'. 층 하나는 서버가 연 판(tower_begin · 앞 층 tower-finish 의 run)으로 돌고,
 * 입력과 메뉴·상점의 일은 Recorder 로 적어 층이 끝날 때(깸 · 쓰러짐) 또는 메뉴·상점에서 바꾼 것을 저장할 때 tower-finish 로 보낸다 —
 * 서버가 같은 규칙으로 다시 돌려 나온 진행을 저장하고 돌려준다 (181_tower_verify.sql).
 */
import type Phaser from 'phaser';
import { endingBgUrl, enemySheet, orbIcons, preloadOrbIcons, tileSheet } from '../art/load';
import { FLOORS, ITEMS, LAST_READY, ORBS, SHARDS_TO_AWAKEN, TOTAL_FLOORS, ZONE_SIZE, enemyDef, expNeed, floorReady, floorRule, itemDef, orbDef, priceOf, statsAt, zoneData, type ItemId } from '../data';
import { clearFloor, climbAgain, clone, die, isLook, isReplay, sameLook, towerDone, type Look, type TowerData } from '../game/progress';
import { canAwaken, equippedOrb, interactLabel, interactTarget, maxHp, maxMp, plateLeft, type RunState, type SimEvent } from '../game/sim';
import { Recorder, countEvents, startRun, type RunEnd, type Seen } from '../game/replay';
import { createMissionWatch, missionView, rowText, type MissionRow } from '../../../../supabase/functions/_shared/missions.ts';
import { MISSIONS, liveStats } from '../../../../supabase/functions/_shared/tower/missions.ts';
import { createMissionStore, missionsHtml, renderHomeMissions } from '../../../../shared/missions-ui.js';
import { ApiError, type FinishResult, type RunTicket, type TowerApi, type TowerState } from '../net/api';
import { DEV_AWAKEN, DEV_COINS, DEV_ENDING, DEV_FLOOR, DEV_GOD, DEV_LEVEL, DEV_ORBS, DEV_RESET, DEV_SHARDS, LOCAL_MODE } from '../net/local';
import { loadSound, openWorldRanking, worldHome, type SoundModule, type WorldUser } from '../net/world';
import type { GameScene, SceneArt, SceneHooks } from '../scenes/GameScene';
import { COLOR } from '../theme';
import { createControls, potionSvg, type Controls } from './controls';
import { lookLayers, makePreview, stillImage } from './preview';
import { music, type BgmScene } from './music';
import { fixStaleTouches } from '../../../../shared/phaser-touch.js';
import { guardGl } from '../../../../shared/gl-guard.js';

interface Ctx {
  api: TowerApi;
  user: WorldUser | null;
  look: Look | null;
  data: TowerData;
  siaCoins: number;
  lookPrice: number;
  sound: SoundModule | null;
  /** 서버가 열어 둔 다음 판 (앞 층 tower-finish 의 답 — 다음 층 · 쓰러진 층 처음부터) */
  next: RunTicket | null;
  /** 보내는 중인 층 끝 기록 */
  finishing: Promise<FinishResult | null> | null;
}
let ctx!: Ctx;

const $ = <T extends HTMLElement = HTMLElement>(sel: string, root: ParentNode = document) => root.querySelector<T>(sel)!;
const app = () => document.getElementById('app')!;
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const nick = () => esc(ctx.user?.nickname ?? '테스트 대원');
const sfx = (name: string, opts?: { volume?: number; rate?: number }) => {
  try {
    ctx.sound?.play(name, opts);
  } catch {
    /* 소리는 없어도 된다 */
  }
};
const orbIcon = (id: string | null | undefined) => {
  const o = orbDef(id);
  if (!o) return '⚪';
  const url = orbIcons.get(o.id);
  return url ? `<img class="orb-img" src="${url}" alt="">` : o.icon;
};
const coinFmt = (n: number) => n.toLocaleString('ko-KR');
/** 움직임 줄이기 설정 (기기) */
const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
/** 숫자가 from 에서 to 까지 올라간다 (화면만 — 끝나면 정확히 to). 화면에서 사라진 요소는 그만둔다 */
function countUp(el: Element | null, from: number, to: number, fmt: (n: number) => string, ms = 700, delay = 0) {
  if (!el || from === to || calm()) return;
  el.textContent = fmt(from);
  const t0 = performance.now() + delay;
  const tick = (now: number) => {
    if (!el.isConnected) return;
    const k = Math.max(0, Math.min(1, (now - t0) / ms));
    el.textContent = fmt(Math.round(from + (to - from) * (1 - (1 - k) * (1 - k))));
    if (k < 1) requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}
/** 색종이 (보스층 돌파 카드 위로 한 번 떨어지고 사라진다) */
function confetti(parent: HTMLElement, n = 26) {
  if (calm()) return;
  const box = document.createElement('div');
  box.className = 'confetti';
  const colors = ['var(--primary)', 'var(--pink)', 'var(--team-a)', 'var(--win)', 'var(--white)'];
  for (let i = 0; i < n; i++) {
    const c = document.createElement('i');
    c.style.left = `${4 + ((i * 37) % 92)}%`;
    c.style.background = colors[i % colors.length];
    c.style.animationDelay = `${(i % 9) * 70}ms`;
    c.style.animationDuration = `${1300 + ((i * 53) % 700)}ms`;
    c.style.setProperty('--dx', `${((i * 29) % 80) - 40}px`);
    box.appendChild(c);
  }
  parent.appendChild(box);
  setTimeout(() => box.remove(), 3000);
}
/** 끝나는 연출을 다시 튼다 (class 를 뗐다 붙인다) */
function replay(el: Element | null, cls: string) {
  if (!el) return;
  el.classList.remove(cls);
  void (el as HTMLElement).offsetWidth;
  el.classList.add(cls);
}

export function toast(text: string, ms = 1800) {
  const el = document.createElement('div');
  el.className = 'toast';
  el.textContent = text;
  const stage = document.getElementById('stage')!;
  // 이미 떠 있는 알림 위로 쌓는다 (겹쳐서 앞의 글이 가려지지 않게)
  let up = 0;
  for (const t of stage.querySelectorAll<HTMLElement>('.toast')) up += t.offsetHeight + 8; // 두 줄짜리 알림도 겹치지 않게 실제 높이로
  if (up) el.style.bottom = `calc(30% + ${up}px)`;
  stage.appendChild(el);
  setTimeout(() => el.remove(), ms);
}

// ---------- 오늘의 미션 ----------
const misText = (m: Pick<MissionRow, 'stat' | 'need'>) => rowText(MISSIONS, m);
/** 오늘 미션 (처음 화면 카드 · 결과 창 · 층 중 알림). 처음에 받지 못하면 카드를 숨긴다 */
let mis: ReturnType<typeof createMissionStore> | null = null;
function paintHomeMissions() {
  const el = document.querySelector<HTMLElement>('.title-screen #homeMissions');
  if (el && mis) renderHomeMissions(el, mis.today(), misText);
}
/** 이 층에서 지금까지 센 사건 · 층 중 미션 알림 (newRun 이 층마다 새로) */
let floorSeen: Seen = { hurt: 0, chest: 0, boss: 0 };
let floorWatch = createMissionWatch(MISSIONS, null, () => undefined);
/** 서버가 준 미션 (층 끝 기록의 답) → 보관 · 보상 알림 */
function takeMissions(r: FinishResult | null) {
  if (!r?.missions || !mis) return;
  mis.set(r.missions);
  floorWatch.rebase(r.missions);
  if (r.missions.gained > 0) {
    toast(`🎯 미션 보상 해피코인 +${r.missions.gained}`, 2400);
    sfx('coin');
  }
}
/** 결과 창의 미션 카드 (답이 오면 채운다) */
function misSlot(r: FinishResult | null) {
  const v = r?.missions ?? null;
  return v ? missionsHtml(v, misText, { compact: true }) : '';
}

// ---------- 시작 ----------
/** first: 들어오며 미리 받아 둔 내 상태 (main.ts — 접속 인원 확인과 함께 읽는다). 없으면 여기서 읽는다 */
export async function boot(api: TowerApi, user: WorldUser | null, first?: TowerState) {
  if (LOCAL_MODE && DEV_RESET) localStorage.removeItem('siatower:local');
  const st = first ?? (await api.state());
  ctx = { api, user, look: st.look, data: st.data, siaCoins: st.siaCoins, lookPrice: st.lookPrice, sound: null, next: null, finishing: null };
  mis = createMissionStore({
    fetch: () => api.missions(),
    empty: (day: string) => missionView(MISSIONS, day, {}, [], false, 0, 0, []),
    onUpdate: paintHomeMissions,
  });
  void mis.refresh();
  if (LOCAL_MODE) {
    applyDev(ctx.data);
    api.devSet?.(ctx.data);
  }
  void loadSound()
    .then((m) => {
      ctx.sound = m;
      music.attach(m);
    })
    .catch(() => null);
  void preloadOrbIcons(ORBS.map((o) => o.id));
}

/** 개발용 주소 값 (?local=1&floor=5&lv=10&orbs=rat,ox …) — 기기 기록에 그대로 들어간다 */
function applyDev(d: TowerData) {
  if (DEV_FLOOR) {
    d.floor = DEV_FLOOR;
    d.best = Math.max(d.best, DEV_FLOOR - 1);
    d.checkpoint = Math.floor((DEV_FLOOR - 1) / 10) * 10 + 1;
    if (!DEV_LEVEL) d.level = Math.min(99, Math.max(d.level, DEV_FLOOR));
    if (!DEV_ORBS.length) {
      // 그 층 아래에서 받는 구슬 (2층 쥐 · 7층 소 · 12층 용 · 17층 뱀 …)
      for (const o of ORBS) if (o.floor < DEV_FLOOR) d.orbs[o.id] ||= 1;
      d.equipped ??= d.orbs.rat ? 'rat' : null;
    }
  }
  if (DEV_LEVEL) d.level = DEV_LEVEL;
  // &orbs=all · &awaken=all: 구슬 16개 모두 (아직 오를 수 없는 층의 구슬도 시험할 수 있게)
  const all = (list: string[]) => (list.includes('all') ? ORBS.map((o) => o.id) : list);
  for (const id of all(DEV_ORBS)) if (orbDef(id)) d.orbs[id] ||= 1;
  for (const id of all(DEV_AWAKEN)) if (orbDef(id)) {
    d.orbs[id] ||= 1;
    if (!d.awakened.includes(id)) d.awakened.push(id);
  }
  const firstDev = all(DEV_ORBS)[0] ?? all(DEV_AWAKEN)[0];
  if (firstDev && orbDef(firstDev)) d.equipped = firstDev;
  // &ending=1: 엔딩 화면 (탑을 다 오른 상태로)
  if (DEV_ENDING) {
    d.best = TOTAL_FLOORS;
    d.floor = TOTAL_FLOORS;
    d.checkpoint = TOTAL_FLOORS - ZONE_SIZE + 1;
    for (const o of ORBS) d.orbs[o.id] ||= 1;
    if (!DEV_LEVEL) d.level = Math.max(d.level, 97);
  }
  if (DEV_COINS) d.coins = DEV_COINS;
  if (DEV_SHARDS) d.shards = DEV_SHARDS;
  // 테스트 모드 기기 기록의 '깬 최고 층' 도 맞춘다 (서버처럼 층 건너뛰기를 막으므로)
  try {
    const row = JSON.parse(localStorage.getItem('siatower:local') ?? 'null');
    if (row && typeof row === 'object' && Number(row.best ?? 0) < d.best) localStorage.setItem('siatower:local', JSON.stringify({ ...row, best: d.best }));
  } catch {
    /* 기기 저장소가 없으면 그만 */
  }
}

/**
 * Phaser 와 게임 장면은 탑에 들어갈 때만 쓰니 따로 받는다 (처음 화면 · 캐릭터 만들기가 Phaser 없이 먼저 뜬다).
 * 처음 화면이 뜬 뒤 미리 받아 두어 '오르기' 를 누를 때 기다리지 않게 한다.
 */
type Engine = { Phaser: typeof Phaser; GameScene: typeof GameScene };
let engineP: Promise<Engine> | null = null;
let engine: Engine | null = null;
function loadEngine(): Promise<Engine> {
  engineP ??= Promise.all([import('phaser'), import('../scenes/GameScene')]).then(([p, s]) => (engine = { Phaser: p.default, GameScene: s.GameScene }));
  // 받지 못했으면(연결 끊김) 다음에 다시 받는다
  engineP.catch(() => (engineP = null));
  return engineP;
}
function preloadEngine() {
  const go = () => void loadEngine().catch(() => {});
  const ric = (window as unknown as { requestIdleCallback?: (f: () => void, o?: { timeout: number }) => void }).requestIdleCallback;
  if (ric) ric(go, { timeout: 1500 });
  else setTimeout(go, 300);
}

export function showFirst() {
  preloadEngine();
  if (!ctx.look) openCreator({ first: true, onDone: () => (LOCAL_MODE && DEV_FLOOR ? play() : LOCAL_MODE && DEV_ENDING ? endingScreen(title) : title()) });
  else if (LOCAL_MODE && DEV_ENDING) endingScreen(title);
  else if (LOCAL_MODE && DEV_FLOOR) play();
  else title();
}

// ---------- 처음 화면 ----------
let titlePreview: { destroy(): void } | null = null;
function title() {
  music.play('main');
  titlePreview?.destroy();
  const d = ctx.data;
  const ready = floorReady(d.floor);
  const done = towerDone(d);
  const pending = ctx.api.pending();
  const cps = Array.from({ length: TOTAL_FLOORS / ZONE_SIZE }, (_, i) => i * ZONE_SIZE + 1);
  app().innerHTML = `
    <div class="screen title-screen">
      <div class="bar">
        <a class="back" href="${worldHome()}">← HAPPY WORLD</a><span class="spacer"></span>
        <div class="pills"><span class="coins-pill" title="해피코인">🪙 ${coinFmt(ctx.siaCoins)}</span></div>
      </div>
      <div class="title"><h1>시아의탑</h1><p>꼭대기 100층, 소원을 들어주는 구슬을 찾아서</p></div>
      <div class="tower-hero card">
        <canvas class="hero-cv" width="128" height="160"></canvas>
        <div class="me-info">
          <b>${nick()}</b>
          <small>Lv ${d.level} · 엽전 ${coinFmt(d.coins)}냥 · 구슬 조각 ${d.shards}</small>
          <small>최고 ${d.best}층 · 체크포인트 ${d.checkpoint}층</small>
          <div class="lv"><i style="width:${Math.round((d.exp / expNeed(d.level)) * 100)}%"></i></div>
        </div>
      </div>
      <div class="menu-btns">
        ${done
          ? `${d.floor < TOTAL_FLOORS && !cps.includes(d.floor) ? `<button class="btn primary big" id="go">${d.floor}층부터 이어 오르기 ▶</button>` : ''}<div class="card done-card"><b>🏆 탑을 다 올랐어요!</b><p class="soft">소원 구슬에 소원을 빌었어요. 다시 오를 체크포인트를 골라요 (이미 깬 층은 경험치 절반)</p>
          <div class="cp-grid">${cps.map((f) => `<button class="btn small ${f === d.checkpoint ? 'on' : ''}" data-cp="${f}">${f}층</button>`).join('')}</div></div>
          <div class="row2"><button class="btn primary" id="last">100층 다시 ▶</button><button class="btn" id="ending">🌟 엔딩 다시 보기</button></div>`
          : ready ? `<button class="btn primary big" id="go">${d.floor}층부터 오르기 ▶</button>` : `<div class="card soon-card"><b>${d.floor}층부터는 아직 준비 중이에요</b><p class="soft">${d.checkpoint}층 체크포인트가 저장되어 있어요. 곧 열려요!</p></div>
          ${d.floor < d.checkpoint ? `<button class="btn big" id="to-cp">${d.checkpoint}층(체크포인트)으로 돌아가기</button>` : ''}
          <button class="btn big" id="replay">1층부터 다시 오르기 <small>경험치 절반</small></button>`}
        <div class="row2">
          <button class="btn" id="look">👕 외형 바꾸기</button>
          <button class="btn" id="rank">🏆 랭킹</button>
        </div>
        <div class="row2">
          <button class="btn" id="sound">⚙️ 소리 설정</button>
          <button class="btn" id="help">❓ 조작법</button>
        </div>
        <div class="card sia-homemis hidden" id="homeMissions" aria-live="polite"></div>
        ${pending ? `<p class="light center" id="pendingNote">보내지 못한 저장 ${pending}개 — 연결되면 다시 보내요</p>` : ''}
      </div>
    </div>`;
  if (ctx.look) titlePreview = makePreview($<HTMLCanvasElement>('.hero-cv'), ctx.look, 2);
  paintHomeMissions();
  $('#go', app())?.addEventListener('click', () => {
    sfx('click');
    play();
  });
  // 1층부터 다시 오르다 그만둘 때: 체크포인트로 돌아간다 (쓰러져도 그 층에 남으니 돌아갈 길)
  document.getElementById('to-cp')?.addEventListener('click', () => {
    sfx('click');
    // 서버에 그 층을 열어 두면 진행의 층도 바뀐다 (다른 기기에서도 체크포인트부터)
    if (starting || cur) return;
    starting = true;
    app().querySelectorAll<HTMLButtonElement>('.menu-btns button').forEach((b) => (b.disabled = true));
    void openRun(ctx.data.checkpoint)
      .finally(() => (starting = false))
      .then(() => title());
  });
  document.getElementById('replay')?.addEventListener('click', () => {
    sfx('click');
    play(1);
  });
  // 다 오른 뒤: 고른 체크포인트부터 (저장해 두고 오른다 — 다른 기기에서도 그 층부터)
  const climb = (cp: number) => {
    sfx('click');
    if (cp !== TOTAL_FLOORS && climbAgain(clone(ctx.data), cp)) return;
    play(cp);
  };
  app().querySelectorAll<HTMLButtonElement>('[data-cp]').forEach((b) => b.addEventListener('click', () => climb(Number(b.dataset.cp))));
  document.getElementById('last')?.addEventListener('click', () => climb(TOTAL_FLOORS));
  document.getElementById('ending')?.addEventListener('click', () => {
    sfx('click');
    endingScreen(title);
  });
  $('#look').addEventListener('click', () => {
    sfx('click');
    openCreator({ first: false, onDone: title, onCancel: title });
  });
  $('#rank').addEventListener('click', () => openRanking());
  // 배경음·효과음을 따로 켜고 끄는 공용 설정 창 (시아레이스와 같다)
  $('#sound').addEventListener('click', () => ctx.sound?.openSoundSettings());
  $('#help').addEventListener('click', () => helpBox());
  // 다시 보내기가 끝나면 안내를 지운다 (남은 것이 있으면 수만 고친다)
  if (pending)
    void ctx.api.resend().then((n) => {
      // 다른 기기가 더 진행해 못 보낸 저장을 버렸다 → 옛 진행으로 오르지 않게 서버 상태를 다시 불러온다
      // (시간이 넘어 실패로 보였지만 서버가 이미 받은 기록도 여기로 온다 — 서버 진행을 다시 불러올 뿐)
      if (ctx.api.takeStale()) return void reloadNewer('저장된 상태를 다시 불러왔어요');
      const el = document.getElementById('pendingNote');
      if (!el) return;
      if (!n) el.remove();
      else el.textContent = `보내지 못한 저장 ${n}개 — 연결되면 다시 보내요`;
    });
}

async function openRanking() {
  if (!ctx.user) return toast('테스트 모드에서는 랭킹을 볼 수 없어요');
  if (!(await openWorldRanking(ctx.user.userId))) toast('랭킹을 불러오지 못했어요');
}

function helpBox() {
  const ov = overlay(`
    <div class="card pop help">
      <h3>조작법</h3>
      <div class="rows">
        <div><span>이동</span><b><span class="keys"><span class="key">W</span><span class="key">A</span><span class="key">S</span><span class="key">D</span> · 방향키 · </span>왼쪽 조이스틱</b></div>
        <div><span>칼 3타 콤보</span><b><span class="keys"><span class="key">J</span> · <span class="key">Space</span> · </span>🗡️ (누르고 있으면 계속)</b></div>
        <div><span>구슬 스킬</span><b><span class="keys"><span class="key">K</span> · </span>🔮</b></div>
        <div><span>각성</span><b><span class="keys"><span class="key">L</span> · </span>✨</b></div>
        <div><span>상자·계단·상점</span><b><span class="keys"><span class="key">E</span> · </span>✋</b></div>
        <div><span>회복약</span><b><span class="keys"><span class="key">Q</span> · </span>🧪</b></div>
        <div><span>메뉴</span><b><span class="keys"><span class="key">I</span> · <span class="key">Esc</span> · </span>☰</b></div>
      </div>
      <p class="soft">전투방에 들어가면 문이 잠기고 적이 몇 무리씩 몰려와요. 모두 물리치면 열려요. 기본 공격을 맞히면 혼력이 차오르고, 싸움 밖에서는 체력·혼력이 천천히 회복돼요.</p>
      <p class="soft">퍼즐방: 발판은 시간 안에 모두 밟기, 스위치·덩굴은 쥐 구슬, 금 간 바위는 소 구슬, 화로는 용 구슬, 말뚝은 뱀 구슬. 더 높은 곳에서는 찬물·풍경·징·둥근 바위·뇌석·구름 덩이·쇠창살·거울·짙은 구름 — 그 층 아래에서 받은 구슬로 풀려요.</p>
      <button class="btn primary" data-close>알겠어요</button>
    </div>`);
  ov.querySelector('[data-close]')!.addEventListener('click', () => ov.remove());
}

function overlay(html: string, parent: HTMLElement = document.getElementById('stage')!) {
  const ov = document.createElement('div');
  ov.className = 'overlay';
  ov.innerHTML = html;
  parent.appendChild(ov);
  return ov;
}

// ---------- 캐릭터 만들기 ----------
const HAIR_NAMES = { m: ['짧은 머리', '삐죽 머리', '상투', '바가지 머리'], f: ['긴 생머리', '양갈래', '올림 머리', '단발'] };
const FACE_NAMES = ['동글', '방긋', '초롱', '다부진'];
const OUTFIT_NAMES = ['파랑 도포', '분홍 저고리', '노랑 조끼', '초록 무복'];
const STEPS = ['성별', '머리', '얼굴', '옷'] as const;

function openCreator(opts: { first: boolean; onDone(): void; onCancel?(): void; inGame?: boolean }) {
  titlePreview?.destroy();
  titlePreview = null;
  let look: Look = ctx.look ? { ...ctx.look } : { sex: 'm', hair: 0, face: 0, outfit: 0 };
  let stepNo = 0;
  let busy = false;
  const host = opts.inGame ? overlay('<div class="creator-wrap"></div>') : app();
  const root = opts.inGame ? (host.querySelector('.creator-wrap') as HTMLElement) : host;
  root.innerHTML = `
    <div class="screen creator">
      <div class="bar">
        ${opts.first ? '<span class="back-space"></span>' : '<button class="back" id="cancel">← 돌아가기</button>'}
        <h2>${opts.first ? '캐릭터 만들기' : '외형 바꾸기'}</h2>
        <div class="pills">${opts.first ? '' : `<span class="coins-pill">🪙 ${coinFmt(ctx.siaCoins)}</span>`}</div>
      </div>
      <div class="steps">${STEPS.map((s, i) => `<button class="step" data-step="${i}"><i>${i + 1}</i>${s}</button>`).join('')}</div>
      <div class="stage-card card">
        <canvas class="big-cv" width="192" height="240"></canvas>
        <b class="who">${nick()}</b>
      </div>
      <div class="card opts-card"><h3 class="opt-title"></h3><div class="opts"></div></div>
      <div class="grow"></div>
      <p class="soft center price-line"></p>
      <div class="creator-nav row2">
        <button class="btn" id="prev">◀ 이전</button>
        <button class="btn primary" id="next">다음 ▶</button>
      </div>
    </div>`;
  const preview = makePreview($<HTMLCanvasElement>('.big-cv', root), look, 3);
  const optBox = $('.opts', root);

  const render = () => {
    root.querySelectorAll<HTMLElement>('.step').forEach((b, i) => {
      b.classList.toggle('on', i === stepNo);
      b.classList.toggle('done', i < stepNo);
    });
    $('.opt-title', root).textContent = ['성별을 골라요', '머리 모양을 골라요', '얼굴을 골라요', '옷을 골라요'][stepNo];
    const items: { label: string; look: Look; on: boolean }[] = [];
    if (stepNo === 0) for (const sex of ['m', 'f'] as const) items.push({ label: sex === 'm' ? '남자' : '여자', look: { ...look, sex }, on: look.sex === sex });
    else
      for (let i = 0; i < 4; i++) {
        const l = { ...look, [['', 'hair', 'face', 'outfit'][stepNo]]: i } as Look;
        const label = stepNo === 1 ? HAIR_NAMES[look.sex][i] : stepNo === 2 ? FACE_NAMES[i] : OUTFIT_NAMES[i];
        items.push({ label, look: l, on: sameLook(l, look) });
      }
    optBox.className = `opts n${items.length}`;
    optBox.innerHTML = items.map((it, i) => `<button class="opt ${it.on ? 'on' : ''}" data-i="${i}"><canvas width="64" height="80"></canvas><b>${it.label}</b></button>`).join('');
    optBox.querySelectorAll<HTMLButtonElement>('.opt').forEach((b, i) => {
      void stillImage(b.querySelector('canvas')!, items[i].look, 1, stepNo === 1 ? 0 : 0);
      b.addEventListener('click', () => {
        sfx('click');
        look = items[i].look;
        preview.setLook(look);
        render();
      });
    });
    const last = stepNo === STEPS.length - 1;
    $<HTMLButtonElement>('#prev', root).disabled = stepNo === 0;
    const next = $<HTMLButtonElement>('#next', root);
    const same = sameLook(look, ctx.look);
    const pay = !opts.first && !!ctx.look && !same;
    next.innerHTML = !last ? '다음 ▶' : opts.first ? '이대로 시작 ▶' : same ? '그대로 두기' : `바꾸기 <small>해피코인 ${ctx.lookPrice}</small>`;
    next.disabled = busy || (last && pay && ctx.siaCoins < ctx.lookPrice);
    $('.price-line', root).innerHTML = opts.first
      ? `처음 만들기는 무료예요. 나중에 메뉴에서 해피코인 ${ctx.lookPrice}개로 바꿀 수 있어요`
      : pay
        ? ctx.siaCoins < ctx.lookPrice
          ? `<span class="warn">해피코인이 모자라요 (필요 ${ctx.lookPrice}개 · 가진 것 ${ctx.siaCoins}개)</span>`
          : `바꾸면 해피코인 ${ctx.lookPrice}개를 써요 · 가진 해피코인 ${ctx.siaCoins}개`
        : '지금 모습과 같아요';
  };
  const close = () => {
    preview.destroy();
    if (opts.inGame) host.remove();
  };
  root.querySelectorAll<HTMLElement>('.step').forEach((b, i) =>
    b.addEventListener('click', () => {
      if (i > stepNo && opts.first) return;
      stepNo = i;
      render();
    }),
  );
  $('#prev', root).addEventListener('click', () => {
    if (stepNo > 0) stepNo--;
    render();
  });
  $('#next', root).addEventListener('click', async () => {
    sfx('click');
    if (stepNo < STEPS.length - 1) {
      stepNo++;
      return render();
    }
    if (!opts.first && sameLook(look, ctx.look)) {
      close();
      return opts.onDone();
    }
    busy = true;
    render();
    try {
      const r = await ctx.api.setLook(look);
      ctx.look = isLook(r.look) ? r.look : look;
      ctx.siaCoins = r.siaCoins;
      if (r.paid) toast(`외형을 바꿨어요 (해피코인 ${ctx.lookPrice}개)`);
      close();
      opts.onDone();
    } catch (e) {
      busy = false;
      render();
      if (opts.first && e instanceof ApiError && e.message === 'not enough sia coins') {
        // 첫 만들기인데 서버엔 이미 외형이 있음 = 다른 기기에서 먼저 만들었다 → 그 캐릭터로 다시 읽는다 (이 화면엔 돌아가기가 없다)
        toast('다른 기기에서 이미 캐릭터를 만들었어요. 다시 불러올게요');
        setTimeout(() => location.reload(), 1500);
        return;
      }
      if (e instanceof ApiError && e.message === 'not enough sia coins') toast('해피코인이 모자라요');
      else toast('저장하지 못했어요. 연결을 확인하고 다시 눌러 주세요');
    }
  });
  document.getElementById('cancel')?.addEventListener('click', () => {
    close();
    (opts.onCancel ?? opts.onDone)();
  });
  render();
}

// ---------- 탑 ----------
interface Play {
  game: Phaser.Game;
  scene: GameScene | null;
  run: RunState;
  /** 이 층의 입력 · 메뉴 기록 (tower-finish 로 보낸다) */
  rec: Recorder;
  /** 서버가 연 이 층의 판 */
  ticket: RunTicket;
  controls: Controls;
  art: SceneArt;
  paused: boolean;
  dirty: boolean;
  miniKey: string;
  ended: boolean;
  /** 이 층을 시작할 때 레벨 (층을 깬 요약의 '레벨 업') */
  lv0: number;
}
let cur: Play | null = null;
/** 보스를 쓰러뜨린 때 (performance.now, 0 = 아님) · 그 뒤 터지는 연출이 끝나기까지 (ms) — 보스층 돌파 카드를 그만큼 늦춘다 */
let bossDownAt = 0;
const BOSS_SHOW_MS = 1500;
let gameWatch: ResizeObserver | null = null;

/** 들어갈 수 있는 구역의 적·테마 (그 구역 보스가 부르는 졸개도) */
const readyZones = () => FLOORS.zones.filter((z) => z.ready);
const themeOf = (floor: number) => zoneData(floor)?.theme ?? 'stone';
async function loadArt(look: Look): Promise<SceneArt & { themes: Record<string, HTMLCanvasElement> }> {
  const ids = [...new Set(readyZones().flatMap((z) => [...z.enemies, ...z.enemies.map((id) => enemyDef(id).split?.id ?? ''), z.elite, z.boss, ...(z.boss ? [enemyDef(z.boss).summon?.id ?? ''] : [])]).filter(Boolean))];
  const themes = [...new Set(readyZones().map((z) => z.theme))];
  const [layers, sheets, enemies] = await Promise.all([lookLayers(look), Promise.all(themes.map((t) => tileSheet(t))), Promise.all(ids.map(enemySheet))]);
  const byTheme = Object.fromEntries(themes.map((t, i) => [t, sheets[i]]));
  return { layers, tiles: byTheme[themeOf(ctx.data.floor)] ?? sheets[0], themes: byTheme, enemies: Object.fromEntries(ids.map((id, i) => [id, enemies[i]])) };
}
/** 층에 맞는 배경음: 보스층(10·20…100층)만 보스 곡, 나머지(쉼터 포함)는 시아의탑 곡 */
function floorTrack(floor: number): BgmScene {
  return floorRule(floor).kind === 'boss' ? 'boss' : 'main';
}

/**
 * 층 하나를 서버에 연다 (tower_begin) → 판. floor = 지금 층 말고 고를 때 (1층 · 체크포인트 · 다 오른 뒤).
 * 못 열면 null (안내는 여기서)
 */
async function openRun(floor: number | null = null): Promise<RunTicket | null> {
  try {
    const b = await ctx.api.begin(floor);
    ctx.data = b.data;
    ctx.siaCoins = b.siaCoins;
    ctx.next = null;
    return b.run;
  } catch (e) {
    if (e instanceof ApiError) {
      toast(e.message === 'bad floor' ? '그 층에서는 시작할 수 없어요' : e.message === 'old rules' ? '게임이 새 버전으로 바뀌었어요. 새로고침해 주세요' : '층을 열지 못했어요', e.message === 'old rules' ? 4000 : 2400);
      if (e.message === 'bad floor') void reloadNewer('저장된 상태를 다시 불러왔어요');
    } else toast(ctx.api.pending() ? '보내지 못한 기록이 있어요. 연결되면 다시 해 주세요' : '서버에 연결하지 못했어요. 잠시 뒤 다시 해 주세요', 2800);
    return null;
  }
}

/** play() 가 판을 여는 중 (버튼을 두 번 눌러 판 둘 · Phaser 둘이 생기지 않게) */
let starting = false;
async function play(floor: number | null = null) {
  if (starting || cur) return;
  if (!ctx.look) return showFirst();
  starting = true;
  try {
    await startPlay(floor);
  } finally {
    starting = false;
  }
}
async function startPlay(floor: number | null) {
  const look = ctx.look;
  if (!look) return;
  // 여는 동안 처음 화면 버튼을 모두 막는다 (체크포인트 · 100층 다시 · 이어 오르기 …)
  const btns = [...app().querySelectorAll<HTMLButtonElement>('.menu-btns button')].filter((b) => !b.disabled);
  btns.forEach((b) => (b.disabled = true));
  // Phaser 를 먼저 받고(보통은 처음 화면에서 이미 받아 두었다) 서버에 층을 연다 — 못 받으면 서버에 층을 열지 않는다
  const eng = await loadEngine().catch(() => null);
  if (!eng) {
    toast('게임을 불러오지 못했어요. 연결을 확인하고 다시 해 주세요', 2800);
    btns.forEach((b) => (b.disabled = false));
    return;
  }
  const ticket = await openRun(floor);
  if (!ticket) {
    btns.forEach((b) => (b.disabled = false));
    return;
  }
  const { Phaser, GameScene } = eng;
  // HUD 는 새로 그리니 '바뀔 때만 쓰기' 기억도 지운다 (안 그러면 같은 값인 칸이 빈 채로 남는다)
  hudCache.clear();
  titlePreview?.destroy();
  titlePreview = null;
  app().innerHTML = `
    <div class="play">
      <div id="game"></div>
      <div class="hud">
        <canvas id="mini" width="96" height="72"></canvas>
        <div class="hud-tr">
          <span class="hud-pill floor-pill"></span>
          <span class="hud-pill coin-pill"></span>
          <button class="icon-btn" id="menu" aria-label="메뉴">☰</button>
        </div>
        <div class="boss-bar hidden"><b></b><div class="gauge"><i></i></div></div>
        <div class="hud-bl">
          <div class="hud-name"><b class="lv-b"></b><span>${nick()}</span></div>
          <div class="hud-row">
            <div class="orb-slot"><span></span><i class="cd"></i></div>
            <div class="hud-bars">
              <div class="gauge hp"><i></i><em></em></div>
              <div class="gauge mp"><i></i><em></em></div>
              <div class="gauge exp"><i></i></div>
            </div>
          </div>
          <div class="hud-status"></div>
        </div>
        <div class="plate-timer hidden"></div>
        <div class="hud-note hidden"></div>
      </div>
    </div>`;
  const art = await loadArt(look);
  const controls = createControls($('.play'), { onMenu: () => openMenu() });
  $('#menu').addEventListener('click', () => openMenu());
  const game = new Phaser.Game({
    type: Phaser.AUTO,
    parent: 'game',
    pixelArt: true,
    roundPixels: true,
    backgroundColor: COLOR.inkSoft,
    scale: { mode: Phaser.Scale.RESIZE, width: '100%', height: '100%' },
    input: { keyboard: false, mouse: false, touch: false },
    banner: false,
    scene: [],
  });
  fixStaleTouches(game); // 아이폰: 놓친 손가락이 눌린 채 남아 화면이 안 눌리던 것 (shared/phaser-touch.js)
  // 휴대폰이 백그라운드에서 그림(타일 · 미니맵)을 지웠다 돌아와도 되살린다 (shared/gl-guard.js) — 미니맵은 다음 그리기에서 새로.
  // 다른 구역의 테마 타일은 아직 텍스처가 아니라 따로 지킨다 (구역이 바뀌는 층에서 startFloor 가 그 캔버스를 올린다)
  guardGl(game, {
    canvases: () => [document.getElementById('mini') as HTMLCanvasElement | null, ...Object.values(art.themes)],
    onRestored: () => {
      if (cur) cur.miniKey = '';
      // 메뉴가 열려 그리기가 자는 동안이면 되살린 그림으로 한 장만 그린다 (안 그러면 메뉴 뒤가 빈 화면으로 남는다)
      setTimeout(() => {
        if (cur?.game === game && !game.loop.running) game.loop.tick();
      }, 0);
    },
  });
  if (LOCAL_MODE) (window as unknown as { __towerGame?: typeof game }).__towerGame = game;
  // 화면을 돌리거나 창 크기가 바뀌면 그림판을 다시 맞춘다 (Phaser 가 창 크기 바뀜을 놓칠 때가 있다 — 시아열두길과 같은 방법)
  if (typeof ResizeObserver !== 'undefined') {
    gameWatch?.disconnect();
    gameWatch = new ResizeObserver(() => {
      game.scale.getParentBounds();
      game.scale.refresh();
      // 메뉴가 열려 그리기가 자는 동안이면 바뀐 크기로 한 장만 그린다 (그림판 크기가 바뀌면 그림이 지워진다)
      if (!game.loop.running) game.loop.tick();
    });
    gameWatch.observe(document.getElementById('game')!);
  }
  const { run, rec } = newRun(ticket);
  cur = { game, scene: null, run, rec, ticket, controls, art, paused: false, dirty: false, miniKey: '', ended: false, lv0: run.data.level };
  music.play(floorTrack(run.map.floor));
  game.scene.add('tower', GameScene, true, { run, hooks: hooks(), art });
  cur.scene = sceneOf();
  floorBanner(run.map.floor);
  // 가려진 탭에서는 멈춘다
  document.addEventListener('visibilitychange', onHidden);
  // 그림을 불러오는 사이에 이미 가렸으면 바뀜 알림이 다시 오지 않으니 지금 멈춘다 (장면은 시작할 때 hooks.paused 로 이어받는다)
  if (document.hidden) openMenu();
}
const onHidden = () => {
  if (document.hidden && cur && !cur.paused && !cur.ended) openMenu();
};

/** 물건 아이콘: 회복약(소)는 체력 색 물약 그림, 혼력 물약은 혼력 색 (나머지는 이모지 그대로) */
function itemIcon(it: { id: string; icon: string }): string {
  if (it.id === 'potionS') return potionSvg('var(--pink)');
  if (it.id === 'mana') return potionSvg('var(--team-a)');
  return it.icon;
}

/** 서버가 연 판으로 층을 만든다 (진행 ctx.data = 그 판의 처음 상태) */
function newRun(ticket: RunTicket): { run: RunState; rec: Recorder } {
  const run = startRun(ctx.data, ticket.seed, { god: DEV_GOD });
  floorSeen = { hurt: 0, chest: 0, boss: 0 };
  floorWatch = createMissionWatch(MISSIONS, mis?.today() ?? null, (m) => {
    toast(`🎯 미션 달성! ${misText(m)}`, 2400);
    sfx('coin');
  });
  return { run, rec: new Recorder(run) };
}

/** 앞 층 기록을 보낸 답에서 다음 판을 받는다 (아직 보내는 중이면 '기록 확인 중…'). 못 받았으면 다시 보내기 카드 → null */
async function nextRun(): Promise<RunTicket | null> {
  if (!ctx.next && ctx.finishing) {
    const ov = overlay('<div class="card pop checking"><div class="spinner"></div><p class="center">기록 확인 중…</p></div>');
    await ctx.finishing.catch(() => null);
    ov.remove();
  }
  if (ctx.next) {
    const t = ctx.next;
    ctx.next = null;
    return t;
  }
  if (cur && !reloading) sendFailCard();
  return null;
}

/** 층 끝 기록을 보내지 못했다: 다시 보내기 (보관해 두었으니 처음 화면으로 가도 다음에 보낸다) */
function sendFailCard() {
  setPaused(true);
  // 계단을 오르며 어두워진 화면 그대로면 고장처럼 보인다 → 층을 다시 밝히고 그 위에 카드를 띄운다
  sceneOf()?.fadeBack();
  const ov = overlay(`
    <div class="card pop result">
      <h2>기록을 보내지 못했어요</h2>
      <p class="center soft">이 층까지의 기록은 기기에 보관했어요. 연결되면 다시 보내고 이어서 올라요.</p>
      <div class="btns">
        <button class="btn primary big" id="resend">다시 보내기</button>
        <button class="btn" id="home">처음 화면</button>
      </div>
    </div>`);
  ov.querySelector('#resend')!.addEventListener('click', async (ev) => {
    const b = ev.currentTarget as HTMLButtonElement;
    b.disabled = true;
    b.textContent = '기록 확인 중…';
    const left = await ctx.api.resend();
    // 'stale run': 시간이 넘어 실패로 보였던 기록을 서버는 이미 받아 다음 판을 열었을 수 있다 (다른 기기가 더 오른 때도 같다).
    // 처음 화면으로 내쫓지 않고 서버에 저장된 진행으로 다음 판을 연다 (openRun 이 서버 진행을 받아 온다)
    const stale = ctx.api.takeStale();
    if (left) {
      b.disabled = false;
      b.textContent = '다시 보내기';
      return toast('아직 연결되지 않았어요', 2000);
    }
    // 보냈다 → 서버의 진행으로 다음 판을 연다
    const t = await openRun(null);
    if (!t) {
      if (stale) {
        ov.remove();
        return void reloadNewer('저장된 상태를 다시 불러왔어요');
      }
      b.disabled = false;
      b.textContent = '다시 보내기';
      return;
    }
    ov.remove();
    if (stale) toast('저장된 진행을 불러와 이어서 올라요', 2400);
    ctx.next = t;
    void startFloor();
  });
  ov.querySelector('#home')!.addEventListener('click', () => {
    ov.remove();
    leavePlay(title);
  });
}

async function startFloor() {
  if (!cur) return;
  const ticket = await nextRun();
  if (!ticket || !cur) return;
  const { run, rec } = newRun(ticket);
  cur.run = run;
  cur.rec = rec;
  cur.ticket = ticket;
  cur.ended = false;
  cur.miniKey = '';
  cur.lv0 = run.data.level;
  cur.controls.release();
  // 구역이 바뀌면 그 테마 타일
  const themes = (cur.art as SceneArt & { themes?: Record<string, HTMLCanvasElement> }).themes;
  const t = themes?.[themeOf(run.map.floor)];
  if (t) cur.art.tiles = t;
  music.play(floorTrack(run.map.floor));
  const sc = sceneOf();
  sc?.scene.restart({ run, hooks: hooks(), art: cur.art });
  setPaused(false);
  floorBanner(run.map.floor);
  // 층을 넘어가는 사이에 탭을 가렸으면 멈춘 채로 (onHidden 은 층을 넘어가는 동안 건너뛴다)
  if (document.hidden) openMenu();
}

function leavePlay(to: () => void) {
  music.play('main');
  document.removeEventListener('visibilitychange', onHidden);
  gameWatch?.disconnect();
  gameWatch = null;
  if (cur) {
    cur.controls.destroy();
    // 판마다 WebGL 컨텍스트가 남지 않게: Phaser 가 렌더러를 치운 뒤(다음 틱) 컨텍스트를 놓는다 (WebGL 일 때만)
    const game = cur.game;
    const r = game.renderer;
    const P = engine!.Phaser; // 판이 있으면 이미 받아 둔 것
    const gl = r instanceof P.Renderer.WebGL.WebGLRenderer ? r.gl : null;
    if (gl) {
      game.events.once(P.Core.Events.DESTROY, () =>
        setTimeout(() => {
          try {
            gl.getExtension('WEBGL_lose_context')?.loseContext();
          } catch {
            /* 이미 잃었거나 지원하지 않음 */
          }
        }, 0),
      );
    }
    // 메뉴를 연 채 나가면 그리기가 자고 있다 — Phaser 는 다음 돌리기에서 치우므로 깨워야 치워진다
    game.loop.wake();
    game.destroy(true);
    cur = null;
  }
  document.querySelectorAll('#stage > .overlay').forEach((o) => o.remove());
  to();
}

/**
 * 게임 장면. Phaser 는 그림판이 준비된 뒤에야 장면을 만든다 (scene.add 바로 뒤 getScene 은 null 일 수 있다 —
 * 그래서 쓸 때마다 다시 찾는다. 예전에는 null 로 남아 쓰러진 뒤·층을 깬 뒤 '다시' 가 멈췄다)
 */
function sceneOf(): GameScene | null {
  if (!cur) return null;
  cur.scene ??= (cur.game.scene.getScene('tower') as GameScene | null) ?? null;
  return cur.scene;
}

function setPaused(p: boolean) {
  if (!cur) return;
  cur.paused = p;
  const sc = sceneOf();
  if (sc) sc.paused = p;
  cur.controls.release();
  // 메뉴를 열며 재운 그리기를 깨운다 (자고 있지 않으면 아무 일도 없다)
  if (!p) cur.game.loop.wake();
}

function floorBanner(floor: number) {
  const z = zoneData(floor);
  const kind = floorRule(floor).kind;
  const boss = z?.boss ? enemyDef(z.boss).name : '???';
  const sub = kind === 'rest' ? '휴식층 · 상점과 샘' : kind === 'elite' ? '정예가 기다린다' : floor === TOTAL_FLOORS ? `탑의 꼭대기 · 마지막 보스 ${boss}` : kind === 'boss' ? `보스 · ${boss}` : (z?.name ?? '');
  const el = document.createElement('div');
  el.className = 'floor-banner';
  // 1층: 무엇을 하는 게임인지 한 줄 + 처음 한 번만 조작 안내
  const first = floor === 1;
  el.innerHTML = `<b>${floor}층</b><small>${esc(sub)}</small>${first ? '<small class="banner-tip">적을 물리치며 계단을 찾아 올라가요</small>' : ''}`;
  $('.play')?.appendChild(el);
  setTimeout(() => el.remove(), first ? 2800 : 1900);
  if (first) firstTips();
}

/** 처음 들어간 1층 첫 방: 조이스틱 · 🗡️ 버튼 안내 (기기마다 한 번 — localStorage) */
const TIPS_KEY = 'siatower:tips';
function firstTips() {
  try {
    if (localStorage.getItem(TIPS_KEY)) return;
    localStorage.setItem(TIPS_KEY, '1');
  } catch {
    return; // 저장할 수 없는 브라우저: 안내 없이
  }
  const play = $('.play');
  if (!play) return;
  const keys = matchMedia('(hover: hover) and (pointer: fine)').matches;
  const el = document.createElement('div');
  el.className = 'tips';
  el.innerHTML = keys
    ? '<p class="tip tip-mid"><span class="key">W</span><span class="key">A</span><span class="key">S</span><span class="key">D</span> 로 움직이고 <span class="key">J</span> 로 칼을 휘둘러요</p>'
    : '<p class="tip tip-move">여기를 끌어서 움직여요</p><p class="tip tip-atk">🗡️ 눌러서 공격!</p>';
  play.appendChild(el);
  // 화면을 처음 누르면 (조이스틱 · 버튼은 그대로 눌린다) 또는 9초 뒤 사라진다
  const off = () => {
    el.remove();
    play.removeEventListener('pointerdown', off, true);
  };
  play.addEventListener('pointerdown', off, true);
  setTimeout(off, 9000);
}

let noteTimer = 0;
function hudNote(text: string, ms = 2200) {
  const el = document.querySelector<HTMLElement>('.hud-note');
  if (!el) return;
  el.textContent = text;
  el.classList.remove('hidden');
  clearTimeout(noteTimer);
  noteTimer = window.setTimeout(() => el.classList.add('hidden'), ms);
}

function hooks(): SceneHooks {
  return {
    input: () => cur!.controls.input,
    consume: () => cur!.controls.consume(),
    step: (inp) => {
      if (!cur) return;
      cur.rec.step(inp);
      if (cur.rec.full && !cur.ended && !cur.run.over) tooLong();
    },
    onEvents: (evs, s) => {
      for (const ev of evs) onEvent(ev, s);
      countEvents(floorSeen, evs);
      floorWatch.update(liveStats(s, floorSeen));
    },
    onFrame: (s) => drawHud(s),
    paused: () => !!cur?.paused,
  };
}

const lastSfx = new Map<string, number>();
const sfxGap = (name: string, gap: number, opts?: { volume?: number; rate?: number }) => {
  const now = performance.now();
  if (now - (lastSfx.get(name) ?? -1e9) < gap) return;
  lastSfx.set(name, now);
  sfx(name, opts);
};

function onEvent(ev: SimEvent, s: RunState) {
  switch (ev.t) {
    case 'swing':
      sfxGap('twelveSlash', 60, { volume: 0.6, rate: ev.combo === 3 ? 0.8 : 1 });
      break;
    case 'hit':
      sfxGap('survPop', 50, { volume: 0.5 });
      break;
    case 'hurt':
      if (ev.dmg > 0) {
        sfxGap('twelveHurt', 120);
        try {
          navigator.vibrate?.(25);
        } catch {
          /* 진동이 없는 기기 */
        }
      }
      break;
    case 'kill':
      sfxGap('survSlash', 60);
      break;
    case 'level':
      sfx('twelveLevel');
      // 층을 깨며 오른 레벨은 층 요약 카드가 크게 보여 준다
      if (s.over !== 'clear') toast(`레벨 업! Lv ${ev.level}`);
      replay(document.querySelector('.lv-b'), 'lvup');
      replay(document.querySelector('.gauge.exp'), 'flash');
      break;
    case 'chest': {
      sfx('survChest');
      const items = ev.items.map((id) => itemDef(id)?.name ?? id);
      toast(`엽전 +${ev.coins}냥${items.length ? ` · ${items.join(' · ')}` : ''}${ev.shard ? ` · 구슬 조각 +${ev.shard}` : ''}`, 2400);
      break;
    }
    case 'orb':
      sfx('twelveRare');
      orbCutin(ev.id, ev.gain);
      break;
    case 'lock':
      sfx('tankBuild');
      hudNote('문이 잠겼다! 적을 모두 물리치자');
      break;
    case 'unlock':
      sfx('toggle');
      hudNote('문이 열렸어요');
      break;
    case 'gate':
      sfxGap('tankBuild', 300);
      hudNote('철문이 열렸어요!');
      break;
    case 'wave':
      sfx('survBossWarn', { volume: 0.4, rate: 1.4 });
      hudNote(`다음 무리가 몰려온다! (${ev.n}/${ev.total})`);
      break;
    case 'plate':
      sfxGap('tick', 80);
      if (ev.on < ev.all) hudNote(`발판 ${ev.on}/${ev.all} — 서둘러요!`, 1400);
      break;
    case 'plateReset':
      sfx('lose', { volume: 0.4, rate: 1.4 });
      break;
    case 'fire':
      sfxGap('survPop', 100, { rate: 0.6 });
      hudNote('화로에 불이 붙었어요');
      break;
    case 'grapple':
      sfx('boost', { volume: 0.5, rate: 0.8 });
      break;
    case 'parry':
      sfxGap('coin', 100, { rate: 1.3 });
      break;
    case 'rebirth':
      sfx('newRecord');
      toast('불사조의 힘으로 되살아났어요!', 2400);
      break;
    case 'rock':
      sfxGap('tankBoom', 200);
      break;
    case 'note':
      hudNote(ev.text);
      break;
    case 'shop':
      openShop();
      break;
    case 'fountain':
      sfx('tankHeal');
      toast('샘물을 마셨어요. 체력·혼력이 가득 찼어요');
      break;
    case 'skill':
      sfx(SKILL_SFX[ev.kind] ?? 'boost', { volume: 0.6 });
      break;
    case 'awaken': {
      sfx('cutin');
      const o = orbDef(ev.kind);
      if (o) hudNote(`${o.awaken.name}! ${o.awaken.desc}`);
      break;
    }
    case 'boss':
      sfx('survBossWarn');
      if (ev.phase === 1) bossCutin(s);
      else hudNote(ev.text ?? `${josa(s.boss?.def.name ?? '보스', '이', '가')} 화났다! 더 빨라졌어요`, 3000);
      break;
    case 'legend': {
      sfx('twelveRare');
      const o = orbDef(ev.id);
      hudNote(`${o?.name ?? '전설 구슬'}이 떠올랐어요! 받침대에서 받으세요`, 4000);
      break;
    }
    case 'ice':
      sfxGap('toggle', 120, { rate: 1.5, volume: 0.5 });
      break;
    case 'ring':
      sfxGap('coin', 60, { rate: 0.8 + ev.on * 0.2 });
      if (ev.on < ev.all) hudNote(`${ev.on}/${ev.all} 울렸어요 — 한꺼번에!`, 1200);
      break;
    case 'ringReset':
      sfxGap('lose', 400, { volume: 0.35, rate: 1.4 });
      break;
    case 'boulder':
      sfx('tankBoom', { volume: ev.fill ? 0.8 : 0.5, rate: 0.7 });
      break;
    case 'wind':
      sfxGap('boost', 300, { volume: 0.5, rate: 0.6 });
      hudNote(`바람이 ${ev.dx > 0 ? '오른쪽 →' : ev.dx < 0 ? '← 왼쪽' : ev.dy > 0 ? '아래 ↓' : '↑ 위'}${ev.dx > 0 ? '으' : ''}로 불어요!`, 2000);
      break;
    case 'eat':
      sfx('tankHeal', { rate: 0.6 });
      hudNote(`${s.boss?.def.name ?? '보스'}가 쇠붙이를 삼켜 체력이 찼어요! 쇠붙이를 먼저 부숴요`, 2500);
      break;
    case 'bossDown':
      sfx('survBossDown');
      bossDownAt = performance.now();
      hudNote(`${josa(s.boss?.def.name ?? '보스', '을', '를')} 쓰러뜨렸다!`, 2500);
      break;
    case 'drum':
      sfxGap('tankBoom', 80, { volume: 0.5, rate: 0.7 + ev.on * 0.15 });
      hudNote(ev.on < ev.all ? `${ev.on}/${ev.all} — 한꺼번에 모두!` : '모두 울렸다!', 1400);
      break;
    case 'bars':
      sfxGap('twelveSlash', 200, { rate: 0.6 });
      hudNote('쇠창살을 잘랐어요!');
      break;
    case 'fog':
      sfxGap('boost', 300, { volume: 0.4, rate: 0.7 });
      break;
    case 'wishRise':
      sfx('twelveRare');
      music.play('main'); // 마지막 보스를 쓰러뜨렸다 — 보스 곡을 내린다
      hudNote('소원 구슬이 떠올랐어요! 다가가 소원을 빌어요', 5000);
      break;
    case 'wish':
      sfx('newRecord');
      hudNote('소원을 빌었어요…', 3000);
      break;
    case 'item':
      sfx('tankHeal', { volume: 0.7 });
      break;
    case 'revive':
      sfx('newRecord');
      toast('부활 부적이 타올랐어요! 다시 일어섰어요', 2400);
      break;
    case 'status':
      hudNote(ev.kind === 'poison' ? '독에 걸렸어요 (정화 부적으로 풀 수 있어요)' : ev.kind === 'burn' ? '불에 데었어요 (정화 부적으로 풀 수 있어요)' : '몸이 느려졌어요 (정화 부적으로 풀 수 있어요)');
      break;
    case 'clear':
      onClear(s);
      break;
    case 'dead':
      onDead(s);
      break;
  }
}

/** 구슬 스킬 소리 (공용 효과음에서 빌린다 — ASSETS.md '소리') */
const SKILL_SFX: Record<string, string> = {
  rat: 'boost', ox: 'tankBoom', dragon: 'tankBoom', snake: 'twelveSlash', rabbit: 'boost', monkey: 'toggle', turtle: 'tankHeal', rooster: 'boost',
  sheep: 'tankHeal', dog: 'boost', tiger: 'tankBoom', phoenix: 'boost', horse: 'survSlash', pig: 'boost', whiteTiger: 'twelveSlash', blueDragon: 'tankBoom',
};

function orbCutin(id: string, gain: 'new' | 'awaken' | 'shard') {
  const o = orbDef(id);
  if (!o || !cur) return;
  setPaused(true);
  const ov = overlay(`
    <div class="card pop orb-pop">
      <div class="orb-big">${orbIcon(id)}</div>
      <h3>${gain === 'new' ? `${o.legend ? '전설의 ' : ''}${o.name}을 얻었어요!` : gain === 'awaken' ? `${o.name}이 각성했어요!` : '구슬 조각 +1'}</h3>
      ${gain === 'new' ? `<p><b>${o.basic.name}</b> <span class="key keys">K</span> 🔮<br><span class="soft">${esc(o.basic.desc)}</span></p>` : ''}
      ${gain === 'awaken' ? `<p><b>${o.awaken.name}</b> <span class="key keys">L</span> ✨<br><span class="soft">${esc(o.awaken.desc)} · ${esc(o.limit)}</span></p>` : ''}
      ${gain === 'shard' ? '<p class="soft">이미 각성한 구슬이라 조각으로 바뀌었어요</p>' : ''}
      ${cur.run.data.equipped === id && gain === 'new' ? '<p class="soft">바로 장착했어요. 메뉴에서 언제든 바꿀 수 있어요</p>' : ''}
      <button class="btn primary" data-close>좋아요</button>
    </div>`);
  ov.querySelector('[data-close]')!.addEventListener('click', () => {
    ov.remove();
    setPaused(false);
  });
}

function bossCutin(s: RunState) {
  const b = s.boss;
  if (!b) return;
  const el = document.createElement('div');
  el.className = 'cutin';
  el.innerHTML = `<b>${esc(b.def.name)}</b><small>Lv ${b.level}</small>`;
  $('.play')?.appendChild(el);
  setTimeout(() => el.remove(), 1500);
}

// ---------- HUD ----------
const hudCache = new Map<string, string>();
const hudSet = (key: string, v: string, apply: (v: string) => void) => {
  if (hudCache.get(key) === v) return;
  hudCache.set(key, v);
  apply(v);
};
function drawHud(s: RunState) {
  if (!cur) return;
  const p = s.p;
  const d = s.data;
  const pct = (a: number, b: number) => `${Math.max(0, Math.min(100, (a / b) * 100)).toFixed(1)}%`;
  hudSet('floor', String(s.map.floor), (v) => ($('.floor-pill').textContent = `${v}층`));
  hudSet('coins', String(d.coins), (v) => ($('.coin-pill').innerHTML = `<b>${coinFmt(Number(v))}</b>냥`));
  hudSet('lv', String(d.level), (v) => ($('.lv-b').textContent = `Lv ${v}`));
  hudSet('hp', `${Math.ceil(p.hp)}/${maxHp(s)}`, (v) => {
    $('.gauge.hp i').style.width = pct(p.hp, maxHp(s));
    $('.gauge.hp em').textContent = v;
  });
  hudSet('mp', `${Math.floor(p.mp)}/${maxMp(s)}`, (v) => {
    $('.gauge.mp i').style.width = pct(p.mp, maxMp(s));
    $('.gauge.mp em').textContent = v;
  });
  hudSet('exp', pct(d.exp, expNeed(d.level)), (v) => ($('.gauge.exp i').style.width = v));
  const orb = equippedOrb(s);
  // 구슬 그림이 늦게 오면 이모지로 남지 않게 '그림 있음' 도 키에 넣는다
  hudSet('orb', `${d.equipped}:${canAwaken(s)}:${orb && orbIcons.has(orb.id) ? 1 : 0}`, () => {
    $('.orb-slot span').innerHTML = orb ? orbIcon(orb.id) : '';
    $('.orb-slot').classList.toggle('empty', !orb);
    $('.orb-slot').classList.toggle('awake', canAwaken(s));
  });
  const cd = orb ? Math.min(1, p.skillCd / orb.basic.cd) : 0;
  hudSet('orbcd', cd.toFixed(2), (v) => ($('.orb-slot .cd').style.height = `${Number(v) * 100}%`));
  const sec = (n: number) => Math.ceil(n);
  const plate = plateLeft(s);
  const st = [
    p.poison > 0 ? '☠️ 독' : '', p.burn > 0 ? '🔥 화상' : '', p.slow > 0 ? '🐌 둔화' : '', p.gale > 0 ? `💨 질풍 ${sec(p.gale)}` : '', p.giant ? `🛡️ 거인 ${sec(p.giant.t)}` : '',
    p.shield ? `💧 보호막 ${Math.ceil(p.shield.hp)}` : '', p.barrier > 0 ? `🐢 결계 ${sec(p.barrier)}` : '', p.reflect > 0 ? `🔁 역류 ${sec(p.reflect)}` : '',
    p.blades > 0 ? `🪶 방벽 ${sec(p.blades)}` : '', p.blood > 0 ? `🩸 혈기 ${sec(p.blood)}` : '', p.tired > 0 ? `😮‍💨 탈진 ${sec(p.tired)}` : '',
    p.bolts > 0 ? `⚡ 낙뢰 ${sec(p.bolts)}` : '', p.storm > 0 ? `🌪️ 연타 ${p.stacks}` : '', p.rebirth > 0 ? '🔥 불사조' : '', p.root > 0 ? `❄️ 못 움직임 ${sec(p.root)}` : '',
  ].filter(Boolean);
  // 상태는 HUD 판 위쪽에 알약으로 (판 크기가 바뀌지 않게 — 게이지가 움직이지 않는다)
  hudSet('status', st.join('|'), () => ($('.hud-status').innerHTML = st.map((x) => `<span>${esc(x)}</span>`).join('')));
  // 발판 남은 시간: 화면 위 가운데에 크게
  hudSet('plate', plate > 0 ? String(sec(plate)) : '', (v) => {
    const el = $('.plate-timer');
    el.classList.toggle('hidden', !v);
    el.classList.toggle('low', !!v && Number(v) <= 3);
    if (v) el.textContent = `⏱️ 발판 ${v}초`;
  });
  // 보스 체력
  const b = s.boss && s.boss.alive && s.boss.active ? s.boss : null;
  hudSet('boss', b ? `${b.def.name}:${Math.ceil(b.hp)}` : '', () => {
    const bar = $('.boss-bar');
    bar.classList.toggle('hidden', !b);
    if (b) {
      $('.boss-bar b').textContent = `${b.def.name} Lv ${b.level}`;
      $('.boss-bar i').style.width = pct(b.hp, b.max);
      // 맞을 때마다 막대가 번쩍인다
      replay(bar.querySelector('.gauge'), 'flash');
    }
  });
  // 조작 버튼
  const it = interactTarget(s);
  cur.controls.update({
    skillIcon: orb ? orb.icon : '🔮',
    skillOn: !!orb && orb.implemented,
    skillCd: p.skillCd,
    skillMp: !!orb && p.mp >= orb.basic.mp,
    awakenOn: canAwaken(s),
    awakenCd: p.awakenCd,
    awakenMp: !!orb && p.mp >= orb.awaken.mp,
    interact: it ? interactLabel(it) : null,
    potions: d.items.potionS + d.items.potionL,
    manas: d.items.mana,
  });
  drawMini(s);
}

/** 미니맵: 들어간 방 · 지금 방 · 계단 (지도 두루마리를 쓴 층은 모든 방과 보물방) */
function drawMini(s: RunState) {
  const mapped = !!(s.map as { mapped?: boolean }).mapped;
  const key = `${s.room}:${[...s.visited].join(',')}:${s.locked.size}:${s.stairsShown}`;
  if (cur!.miniKey === key) return;
  cur!.miniKey = key;
  const cv = document.getElementById('mini') as HTMLCanvasElement | null;
  if (!cv) return;
  const g = cv.getContext('2d')!;
  g.clearRect(0, 0, cv.width, cv.height);
  const cols = Math.max(...s.map.rooms.map((r) => r.cx)) + 1;
  const rows = Math.max(...s.map.rooms.map((r) => r.cy)) + 1;
  const cw = Math.min(18, Math.floor((cv.width - 6) / cols));
  const ch = Math.min(14, Math.floor((cv.height - 6) / rows));
  const ox = Math.floor((cv.width - cw * cols) / 2);
  const oy = Math.floor((cv.height - ch * rows) / 2);
  const hex = (n: number) => `#${n.toString(16).padStart(6, '0')}`;
  const near = new Set<number>();
  for (const r of s.map.rooms) if (s.visited.has(r.id)) for (const o of s.map.rooms) if (Math.abs(o.cx - r.cx) + Math.abs(o.cy - r.cy) === 1 && r.doors.some((dd) => o.doors.some((od) => Math.abs(od.x - dd.x) + Math.abs(od.y - dd.y) === 1))) near.add(o.id);
  for (const r of s.map.rooms) {
    const seen = s.visited.has(r.id);
    if (!seen && !mapped && !near.has(r.id)) continue;
    const x = ox + r.cx * cw;
    const y = oy + r.cy * ch;
    g.fillStyle = hex(COLOR.outline);
    g.fillRect(x, y, cw - 1, ch - 1);
    g.fillStyle = hex(r.id === s.room ? COLOR.primary : seen ? COLOR.panel : COLOR.emptyLine);
    g.fillRect(x + 1, y + 1, cw - 3, ch - 3);
    const mark = r.kind === 'stairs' || (r.kind === 'boss' && s.stairsShown) ? '▲' : mapped && (r.kind === 'treasure' || r.kind === 'puzzle') ? '◆' : r.kind === 'shop' ? '$' : '';
    if (mark && (seen || mapped)) {
      g.fillStyle = hex(r.kind === 'stairs' || r.kind === 'boss' ? COLOR.teamA : COLOR.pink);
      g.font = `${Math.max(7, ch - 5)}px sans-serif`;
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillText(mark, x + cw / 2 - 0.5, y + ch / 2);
    }
  }
}

// ---------- 저장 (서버가 다시 돌려 본다) ----------
/**
 * 이 층의 기록을 tower-finish 로 보낸다 → 서버가 다시 돌린 진행을 받는다.
 * clear · dead: 층이 끝났다 (답에 다음 판이 온다 — startFloor 가 기다린다). save: 층 안에서 메뉴·상점에서 바꾼 것 (판은 그대로 이어진다)
 */
function finishRun(end: RunEnd): Promise<FinishResult | null> {
  if (!cur) return Promise.resolve(null);
  const log = cur.rec.log();
  const ticket = cur.ticket;
  if (end !== 'save') ctx.next = null;
  const p = (async () => {
    try {
      const r = await ctx.api.finish(ticket, end, log);
      if (!r) {
        toast('기록을 보내지 못했어요. 연결되면 다시 보낼게요', 2400);
        return null;
      }
      ctx.data = r.data;
      ctx.siaCoins = Number.isFinite(r.siaCoins) ? r.siaCoins : ctx.siaCoins;
      if (end !== 'save') ctx.next = r.run;
      if (r.gotCoin) toast('🪙 해피코인 +1 (처음 오른 층)', 2200);
      takeMissions(r);
      return r;
    } catch (e) {
      if (e instanceof ApiError && e.message === 'stale run') void reloadNewer();
      else if (e instanceof ApiError)
        void reloadNewer(e.message === 'old rules' ? '게임이 새 버전으로 바뀌었어요. 새로고침해 주세요' : '기록이 확인되지 않았어요. 저장된 상태를 다시 불러왔어요');
      else toast('기록을 보내지 못했어요', 2400);
      return null;
    }
  })();
  if (end !== 'save') ctx.finishing = p;
  return p;
}

/** 한 층에 너무 오래 (replay.ts MAX_TICKS): 메뉴·상점에서 바꾼 것과 층 안 진행을 저장하고 처음 화면으로 */
function tooLong() {
  if (!cur) return;
  cur.ended = true;
  setPaused(true);
  ctx.data = clone(cur.run.data);
  const saving = finishRun('save');
  toast('한 층에 너무 오래 머물렀어요. 이 층은 다음에 처음부터예요', 3200);
  void saving.finally(() => cur && leavePlay(title));
}

/** 다른 탭·기기에서 더 진행해 저장이 'old save' 로 거절됐다 → 서버 상태를 다시 불러 처음 화면으로 (못 보낸 저장은 api 가 버렸다) */
let reloading = false;
async function reloadNewer(msg = '다른 곳에서 더 진행했어요. 저장된 상태를 다시 불러왔어요') {
  if (reloading) return;
  reloading = true;
  try {
    const st = await ctx.api.state();
    ctx.data = st.data;
    ctx.look = st.look ?? ctx.look;
    ctx.siaCoins = st.siaCoins;
    ctx.lookPrice = st.lookPrice;
  } catch {
    /* 못 불러와도 처음 화면으로 — 다음에 들어올 때 다시 불러온다 */
  } finally {
    reloading = false;
  }
  if (cur) leavePlay(title);
  else {
    document.querySelectorAll('#stage > .overlay').forEach((o) => o.remove());
    title();
  }
  toast(msg, 3200);
}
/** 메뉴·상점에서 바꾼 것 저장 (층 안의 진행도 함께 — 층 번호는 그대로) */
function saveRunData() {
  if (!cur) return;
  ctx.data = clone(cur.run.data);
  void finishRun('save');
}

function onClear(s: RunState) {
  if (!cur || cur.ended) return;
  cur.ended = true;
  const bossAt = bossDownAt;
  bossDownAt = 0;
  const floor = s.map.floor;
  const data = clone(s.data);
  clearFloor(data, floor);
  ctx.data = data;
  sfx('goal');
  const saving = finishRun('clear');
  // 100층: 소원을 빌었다 — 엔딩
  if (floor >= TOTAL_FLOORS) {
    setPaused(true);
    return void setTimeout(() => leavePlay(() => endingScreen(title, saving)), 600);
  }
  // 보스층(10·20…): 체크포인트 저장 카드. 마지막 준비된 층이면 '준비 중' 안내
  if (floor >= LAST_READY || floor % ZONE_SIZE === 0) {
    // 보스가 터지는 연출(마지막 큰 폭발까지)이 끝난 뒤에 카드를 띄운다 — 보스 옆 계단을 바로 밟으면 카드가 폭발을 가리던 것
    const wait = bossAt ? bossAt + BOSS_SHOW_MS - performance.now() : 0;
    if (wait <= 0) return void mvpEnd(floor, saving, s);
    const mine = cur;
    return void setTimeout(() => {
      if (cur === mine) void mvpEnd(floor, saving, s);
    }, wait);
  }
  const el = document.createElement('div');
  el.className = 'floor-clear';
  // 이 층에서 한 것 요약 (처치 · 경험치 · 엽전, 레벨이 올랐으면 크게)
  const up = data.level > cur.lv0;
  el.innerHTML = `<b>${floor}층 돌파!</b>
    <div class="clear-sum"><span>처치 <i class="n-kill">${s.stats.kills}</i></span><span>경험치 +<i class="n-exp">${s.stats.exp}</i></span><span class="coin">+<i class="n-coin">${coinFmt(s.stats.coins)}</i>냥</span></div>
    ${up ? `<strong class="clear-lv">레벨 업! Lv ${data.level}</strong>` : ''}
    <small>계단을 올라요…</small>`;
  $('.play')?.appendChild(el);
  countUp(el.querySelector('.n-kill'), 0, s.stats.kills, String, 500, 150);
  countUp(el.querySelector('.n-exp'), 0, s.stats.exp, String, 600, 250);
  countUp(el.querySelector('.n-coin'), 0, s.stats.coins, coinFmt, 700, 350);
  setPaused(true);
  // 그사이 판을 떠났다가 새 판을 열었으면 그 판의 층을 건너뛰지 않게, 이 판일 때만 다음 층으로
  const mine = cur;
  // 계단을 오르기 직전 화면이 어두워지고, 다음 층이 밝아지며 열린다
  setTimeout(() => {
    if (cur && cur === mine) sceneOf()?.fadeOut();
  }, 1680);
  setTimeout(() => {
    el.remove();
    if (cur && cur === mine) startFloor();
  }, 2000);
}

async function mvpEnd(floor: number, saving: Promise<unknown>, s: RunState) {
  setPaused(true);
  music.play('win');
  const last = floor >= LAST_READY;
  const next = zoneData(floor + 1);
  const ov = overlay(`
    <div class="card pop result win">
      <h2>${floor}층 돌파!</h2>
      <p class="center">${s.boss ? `${esc(josa(s.boss.def.name, '을', '를'))} 쓰러뜨렸어요!` : '보스를 쓰러뜨렸어요!'}</p>
      <div class="rows">
        <div><span>체크포인트 저장</span><b>${ctx.data.checkpoint}층</b></div>
        <div><span>레벨</span><b>Lv <i class="n-lv">${ctx.data.level}</i></b></div>
        <div><span>엽전</span><b class="coin"><i class="n-coin">${coinFmt(ctx.data.coins)}</i>냥</b></div>
        <div><span>구슬 조각</span><b>${ctx.data.shards}</b></div>
      </div>
      <p class="soft center save-line">기록 확인 중…</p>
      <div class="mis-slot"></div>
      ${last
        ? `<div class="loot-big"><b>🏯 ${ctx.data.checkpoint}층부터는 아직 준비 중이에요</b><small>다음 구역이 열리면 체크포인트에서 이어서 올라요</small></div>
      <button class="btn primary big" data-close>처음 화면으로</button>`
        : `<div class="loot-big"><b>🏯 다음 구역 · ${esc(next?.name ?? '')}</b><small>${esc(next?.desc ?? '')}</small></div>
      <div class="btns"><button class="btn primary big" id="go-on">${floor + 1}층으로 ▶</button><button class="btn" data-close>처음 화면</button></div>`}
    </div>`);
  confetti(ov);
  countUp(ov.querySelector('.n-lv'), cur?.lv0 ?? ctx.data.level, ctx.data.level, String, 600, 350);
  countUp(ov.querySelector('.n-coin'), Math.max(0, ctx.data.coins - s.stats.coins), ctx.data.coins, coinFmt, 900, 450);
  ov.querySelector('[data-close]')!.addEventListener('click', () => {
    ov.remove();
    leavePlay(title);
  });
  ov.querySelector('#go-on')?.addEventListener('click', () => {
    ov.remove();
    startFloor();
  });
  const r = (await saving) as FinishResult | null;
  const slot = ov.querySelector('.mis-slot');
  if (slot) slot.innerHTML = misSlot(r);
  const line = ov.querySelector('.save-line');
  if (line) line.textContent = r ? '체크포인트를 저장했어요. 다른 기기에서도 이어서 할 수 있어요' : '저장하지 못했어요. 연결되면 다시 보낼게요';
}

function onDead(s: RunState) {
  if (!cur || cur.ended) return;
  cur.ended = true;
  sfx('lose');
  music.play('lose');
  const data = clone(s.data);
  const floor = s.map.floor;
  die(data, floor);
  ctx.data = data;
  const saving = finishRun('dead');
  const mine = cur;
  setTimeout(() => {
    if (!cur || cur !== mine) return;
    setPaused(true);
    const ov = overlay(`
      <div class="card pop result lose">
        <h2>쓰러졌어요…</h2>
        <p class="center">${floor}층에서 쓰러졌어요. 레벨·엽전·구슬은 그대로예요.</p>
        <div class="rows">
          <div><span>다시 시작</span><b>${data.floor}층 처음부터</b></div>
          <div><span>레벨</span><b>Lv ${data.level}</b></div>
          <div><span>엽전</span><b class="coin">${coinFmt(data.coins)}냥</b></div>
        </div>
        ${isReplay(data, data.floor) ? '<p class="soft center">이미 깬 층이라 경험치가 절반이에요</p>' : ''}
        <div class="mis-slot"></div>
        <div class="btns">
          <button class="btn primary big" id="again">${data.floor}층 다시 ▶</button>
          <button class="btn" id="home">처음 화면</button>
        </div>
      </div>`);
    void saving.then((r) => {
      const slot = ov.querySelector('.mis-slot');
      if (slot) slot.innerHTML = misSlot(r);
    });
    ov.querySelector('#again')!.addEventListener('click', () => {
      ov.remove();
      startFloor();
    });
    ov.querySelector('#home')!.addEventListener('click', () => {
      ov.remove();
      leavePlay(title);
    });
  }, 900);
}

// ---------- 메뉴 ----------
type Tab = 'orb' | 'bag' | 'stat' | 'set';
let menuTab: Tab = 'orb';
let menuOrb: string | null = null;
function openMenu() {
  if (!cur || cur.paused || cur.ended) return;
  setPaused(true);
  // 메뉴가 떠 있는 동안은 판이 멈춰 있어 다시 그릴 것이 없다 → Phaser 돌리기를 재운다 (닫을 때 setPaused(false) 가 깨운다).
  // 마지막에 그린 화면은 그대로 남는다. 화면 크기가 바뀌면 gameWatch 가 한 장만 다시 그린다
  cur.game.loop.sleep();
  cur.dirty = false;
  const ov = overlay('<div class="card pop menu"></div>');
  const box = ov.querySelector<HTMLElement>('.menu')!;
  const close = () => {
    ov.remove();
    if (cur?.dirty) saveRunData();
    setPaused(false);
  };
  const onKey = (ev: KeyboardEvent) => {
    // 메뉴가 열린 채 판을 떠났으면(leavePlay 가 창만 치움) 듣기를 그만둔다 — 남아 있으면 다음 I/Esc 를 먹는다
    if (!ov.isConnected) {
      window.removeEventListener('keydown', onKey, true);
      return;
    }
    if (ev.code === 'Escape' || ev.code === 'KeyI') {
      // 메뉴 위에 다른 창(외형 바꾸기·조작법·랭킹·소리 설정)이 떠 있으면 메뉴를 닫지 않는다 (뒤에서 게임이 다시 돌지 않게)
      const tops = document.querySelectorAll('.overlay, .sia-rank-dim, .sia-snd-dim');
      if (tops.length && tops[tops.length - 1] !== ov) return;
      ev.preventDefault();
      // 같은 키가 조작(controls 의 메뉴 키)까지 가서 닫자마자 다시 열리지 않게
      ev.stopImmediatePropagation();
      window.removeEventListener('keydown', onKey, true);
      close();
    }
  };
  window.addEventListener('keydown', onKey, true);
  ov.addEventListener('click', (ev) => {
    if (ev.target === ov) {
      window.removeEventListener('keydown', onKey, true);
      close();
    }
  });
  const render = () => {
    if (!cur) return;
    const s = cur.run;
    const d = s.data;
    const tabs: [Tab, string][] = [
      ['orb', '🔮 구슬'],
      ['bag', '🎒 소지품'],
      ['stat', '📜 능력치'],
      ['set', '⚙️ 설정'],
    ];
    let body = '';
    if (menuTab === 'orb') {
      const sel = orbDef(menuOrb ?? d.equipped ?? 'rat')!;
      menuOrb = sel.id; // 장착·각성 버튼이 화면에 보이는 칸을 쓰게 (빼기 뒤 null 로 아무 일도 안 하던 것)
      const have = !!d.orbs[sel.id];
      const awake = d.awakened.includes(sel.id);
      body = `
        <div class="orb-grid">${ORBS.map((o) => `<button class="orb-cell ${d.orbs[o.id] ? 'have' : ''} ${o.id === sel.id ? 'on' : ''} ${d.equipped === o.id ? 'eq' : ''} ${o.legend ? 'legend' : ''}" data-orb="${o.id}">${d.orbs[o.id] ? orbIcon(o.id) : '❔'}<small>${d.orbs[o.id] ? o.name.replace(' 구슬', '') : `${o.floor}층`}</small>${d.awakened.includes(o.id) ? '<em>각성</em>' : ''}</button>`).join('')}</div>
        <div class="orb-info">
          <h4>${have ? orbIcon(sel.id) : '❔'} ${have ? sel.name : '아직 모르는 구슬'} <small>${sel.element}${sel.legend ? ' · 전설' : ''}</small></h4>
          ${have || sel.implemented ? `<p><b>${sel.basic.name}</b> <small>혼력 ${sel.basic.mp}</small><br><span class="soft">${esc(sel.basic.desc)}</span></p>
          <p><b>각성 · ${sel.awaken.name}</b> <small>혼력 ${sel.awaken.mp} · 재사용 ${sel.awaken.cd}초</small><br><span class="soft">${esc(sel.awaken.desc)} · 제약: ${esc(sel.limit)}</span></p>` : `<p class="soft">${sel.floor}층 근처에서 얻을 수 있어요</p>`}

          <div class="row2">
            ${have ? (d.equipped === sel.id ? '<button class="btn small" id="unequip">빼기</button>' : '<button class="btn small primary" id="equip">장착하기</button>') : '<span></span>'}
            ${have && !awake ? `<button class="btn small" id="awaken" ${d.shards < SHARDS_TO_AWAKEN ? 'disabled' : ''}>각성 <small>조각 ${d.shards}/${SHARDS_TO_AWAKEN}</small></button>` : have ? '<span class="tag">각성함</span>' : ''}
          </div>
        </div>`;
    } else if (menuTab === 'bag') {
      const use: ItemId[] = ['potionS', 'potionL', 'mana', 'cleanse', 'map'];
      body = `
        ${use.map((id) => {
          const it = itemDef(id)!;
          return `<div class="shop-row"><span class="ic">${itemIcon(it)}</span><span>${it.name} <b class="cnt">×${d.items[id as keyof typeof d.items]}</b><small>${esc(it.desc)}</small></span><button class="btn small" data-use="${id}" ${d.items[id as keyof typeof d.items] > 0 ? '' : 'disabled'}>쓰기</button></div>`;
        }).join('')}
        <div class="shop-row"><span class="ic">${itemDef('revive')!.icon}</span><span>${itemDef('revive')!.name} <b class="cnt">×${d.items.revive}</b><small>쓰러지면 저절로 타올라요</small></span></div>
        <div class="shop-row"><span class="ic">🔹</span><span>구슬 조각 <b class="cnt">×${d.shards}</b><small>${SHARDS_TO_AWAKEN}개로 장착한 구슬을 각성 (구슬 탭)</small></span></div>`;
    } else if (menuTab === 'stat') {
      const st = statsAt(d.level);
      body = `
        <div class="rows">
          <div><span>레벨</span><b>Lv ${d.level}</b></div>
          <div><span>경험치</span><b>${d.exp} / ${expNeed(d.level)}</b></div>
          <div><span>체력</span><b>${Math.ceil(s.p.hp)} / ${st.hp}</b></div>
          <div><span>공격력</span><b>${st.atk}</b></div>
          <div><span>방어력</span><b>${st.def}</b></div>
          <div><span>혼력</span><b>${Math.floor(s.p.mp)} / ${st.mp}</b></div>
          <div><span>엽전</span><b class="coin">${coinFmt(d.coins)}냥</b></div>
          <div><span>최고 층 · 체크포인트</span><b>${d.best}층 · ${d.checkpoint}층</b></div>
          <div><span>쓰러진 횟수</span><b>${d.deaths}</b></div>
        </div>
        <p class="soft">레벨이 오를 때마다 체력 +25 · 공격력 +3 · 방어력 +2 · 혼력 +2</p>`;
    } else {
      body = `
        <div class="btns">
          <button class="btn" id="look">👕 외형 바꾸기 <small>해피코인 ${ctx.lookPrice}</small></button>
          <button class="btn" id="rank">🏆 랭킹</button>
          <button class="btn" id="sound">⚙️ 소리 설정</button>
          <button class="btn" id="help">❓ 조작법</button>
          <button class="btn" id="exit">🌏 HAPPY WORLD로 나가기</button>
        </div>
        <p class="soft center">층 안에서 나가면 이 층은 다음에 처음부터예요 (구슬·소지품 바꾼 것은 저장돼요)</p>`;
    }
    box.innerHTML = `
      <div class="menu-head"><h3>${s.map.floor}층 · 메뉴</h3><div class="head-btns"><button class="btn small" id="exit-top">🚪 로비로</button><button class="icon-btn" id="close" aria-label="닫기">✕</button></div></div>
      <div class="tabs4">${tabs.map(([k, n]) => `<button class="btn small ${k === menuTab ? 'on' : ''}" data-tab="${k}">${n}</button>`).join('')}</div>
      <div class="menu-body">${body}</div>`;
    box.querySelectorAll<HTMLButtonElement>('[data-tab]').forEach((b) => b.addEventListener('click', () => {
      sfx('click');
      menuTab = b.dataset.tab as Tab;
      render();
    }));
    $('#close', box).addEventListener('click', () => {
      window.removeEventListener('keydown', onKey, true);
      close();
    });
    box.querySelectorAll<HTMLButtonElement>('[data-orb]').forEach((b) => b.addEventListener('click', () => {
      menuOrb = b.dataset.orb!;
      render();
    }));
    box.querySelector('#equip')?.addEventListener('click', () => {
      const why = cur!.rec.cmd('equip', menuOrb ?? d.equipped);
      if (why) return toast(why);
      sfx('toggle');
      cur!.dirty = true;
      render();
    });
    box.querySelector('#unequip')?.addEventListener('click', () => {
      cur!.rec.cmd('equip', null);
      cur!.dirty = true;
      render();
    });
    box.querySelector('#awaken')?.addEventListener('click', () => {
      const id = menuOrb ?? d.equipped;
      if (!id) return;
      const why = cur!.rec.cmd('awaken', id);
      if (why) return toast(why);
      sfx('twelveRare');
      toast(`${orbDef(id)!.name} 각성! (${orbDef(id)!.awaken.name} · L)`);
      cur!.dirty = true;
      render();
    });
    box.querySelectorAll<HTMLButtonElement>('[data-use]').forEach((b) => b.addEventListener('click', () => {
      const why = cur!.rec.cmd('use', b.dataset.use as ItemId);
      if (why) return toast(why);
      sfx('tankHeal');
      if (b.dataset.use === 'map') toast(`${s.map.floor + 1}층의 방 배치가 밝혀졌어요`);
      cur!.dirty = true;
      render();
    }));
    box.querySelector('#look')?.addEventListener('click', () => {
      openCreator({
        first: false,
        inGame: true,
        onDone: async () => {
          if (cur && ctx.look) {
            const layers = await lookLayers(ctx.look);
            cur.art.layers = layers;
            sceneOf()?.setLayers(layers);
          }
          render();
        },
      });
    });
    box.querySelector('#rank')?.addEventListener('click', () => openRanking());
    box.querySelector('#sound')?.addEventListener('click', () => ctx.sound?.openSoundSettings());
    box.querySelector('#help')?.addEventListener('click', () => helpBox());
    // 로비(HAPPY WORLD)로 나가기: 위쪽 🚪 버튼은 어느 탭에서나 보인다 — 층 진행이 사라지니 한 번 묻는다
    box.querySelector('#exit-top')?.addEventListener('click', () => {
      const ask = overlay(`<div class="card pop ask-exit">
        <h3>🚪 로비로 나갈까요?</h3>
        <p class="soft">층 안에서 나가면 이 층은 다음에 처음부터예요<br/>(구슬·소지품 바꾼 것은 저장돼요)</p>
        <div class="row2"><button class="btn" id="ask-no">계속하기</button><button class="btn primary" id="ask-yes">나가기</button></div>
      </div>`);
      ask.querySelector('#ask-no')!.addEventListener('click', () => ask.remove());
      ask.querySelector('#ask-yes')!.addEventListener('click', () => {
        ask.remove();
        exitToWorld();
      });
    });
    box.querySelector('#exit')?.addEventListener('click', () => exitToWorld());
    const exitToWorld = () => {
      window.removeEventListener('keydown', onKey, true);
      const dirty = cur?.dirty;
      ov.remove();
      if (dirty && cur) {
        // 메뉴에서 바꾼 것만 남긴다: 저장한 뒤 나간다
        ctx.data = clone(cur.run.data);
        void finishRun('save').finally(() => (location.href = worldHome()));
      } else location.href = worldHome();
      leavePlay(() => app().innerHTML = '<div class="screen"><div class="connecting"><div class="spinner"></div><p>HAPPY WORLD로 가는 중…</p></div></div>');
    };
  };
  render();
}

// ---------- 상점 ----------
function openShop() {
  if (!cur) return;
  setPaused(true);
  let bought = false;
  const ov = overlay('<div class="card pop shop"></div>');
  const box = ov.querySelector<HTMLElement>('.shop')!;
  const close = () => {
    ov.remove();
    if (bought) saveRunData();
    setPaused(false);
  };
  const render = () => {
    const s = cur!.run;
    const d = s.data;
    const f = s.map.floor;
    box.innerHTML = `
      <div class="menu-head"><h3>🏮 휴식층 상점</h3><span class="coins-pill"><b>${coinFmt(d.coins)}</b>냥</span></div>
      <div class="shop-keeper"><canvas width="64" height="80"></canvas><p>어서 오시게. 탑을 오르려면 준비가 필요하지.</p></div>
      ${ITEMS.map((it) => {
        const price = priceOf(it.id, f);
        const owned = it.id === 'shard' ? d.shards : d.items[it.id as keyof typeof d.items];
        const limit = it.id === 'shard' && d.shopShard.includes(f) ? '이 층에서는 다 샀어요' : it.id === 'revive' && d.items.revive >= (it.max ?? 1) ? '1개만 지닐 수 있어요' : '';
        return `<div class="shop-row ${limit ? 'low' : ''}"><span class="ic">${itemIcon(it)}</span><span>${it.name} <b class="cnt">×${owned}</b><small>${limit || esc(it.desc)}</small></span><button class="btn small ${!limit && d.coins < price ? 'poor' : ''}" data-buy="${it.id}" data-price="${price}" ${limit ? 'disabled' : ''}><b class="price">${price}</b>냥</button></div>`;
      }).join('')}
      <button class="btn primary" id="bye">나가기</button>`;
    const kc = box.querySelector('canvas')!;
    void stillImage(kc, { sex: 'm', hair: 2, face: 1, outfit: 2 }, 1);
    box.querySelectorAll<HTMLButtonElement>('[data-buy]').forEach((b) => b.addEventListener('click', () => {
      // 엽전이 모자란 단추는 흐리게만 하고 눌리게 둔다: 눌렀을 때 얼마가 모자란지 알려 준다
      const short = Number(b.dataset.price) - cur!.run.data.coins;
      if (short > 0) {
        sfx('toggle');
        return toast(`엽전이 ${short}냥 모자라요`);
      }
      const why = cur!.rec.cmd('buy', b.dataset.buy as ItemId);
      if (why) return toast(why);
      sfx('coin');
      bought = true;
      render();
    }));
    $('#bye', box).addEventListener('click', close);
  };
  render();
}


// ---------- 엔딩 ----------
/**
 * 100층 소원 → 엔딩: 이야기 몇 줄이 차례로 떠오르고, 지나온 구역과 보스, 기록, 만든 이. 그림은 코드·글자로 (그림 담당 목록 — PRD '4차').
 * 탑을 다 오른 상태(best 100)는 서버 저장 그대로 (체크포인트 91 · 층 100 — 104 의 확인을 지킨다).
 */
function endingScreen(onDone: () => void, saving?: Promise<unknown>) {
  titlePreview?.destroy();
  titlePreview = null;
  music.play('win');
  const d = ctx.data;
  const name = nick();
  const orbCount = ORBS.filter((o) => d.orbs[o.id]).length;
  const lines = [
    '꼭대기 100층.',
    '어둑시니가 흩어지자, 소원을 들어주는 구슬이 조용히 떠올랐다.',
    `${esc(josa(ctx.user?.nickname ?? '테스트 대원', '은', '는'))} 구슬에 두 손을 얹고 소원을 빌었다.`,
    '무엇을 빌었는지는 아무도 모른다.',
    '다만 탑 아래로 구름이 걷히고, 지나온 백 개의 층이 별처럼 반짝였다.',
  ];
  const zones = FLOORS.zones.map((z) => `<div><span>${z.zone * ZONE_SIZE - ZONE_SIZE + 1}~${z.zone * ZONE_SIZE}층 · ${esc(z.name)}</span><b>${esc(z.boss ? enemyDef(z.boss).name : '')}</b></div>`).join('');
  app().innerHTML = `
    <div class="screen ending">
      <div class="stars">${Array.from({ length: 36 }, (_, i) => `<i style="left:${(i * 37) % 100}%;top:${(i * 53) % 100}%;animation-delay:${(i % 7) * 0.4}s"></i>`).join('')}</div>
      <div class="ending-bg"></div>
      <div class="ending-hero"><div class="wish-orb"></div><canvas class="hero-cv" width="128" height="160"></canvas></div>
      <div class="ending-lines">${lines.map((l, i) => `<p style="animation-delay:${0.6 + i * 1.6}s">${l}</p>`).join('')}</div>
      <div class="card ending-card" style="animation-delay:${0.6 + lines.length * 1.6}s">
        <h3>🏆 시아의탑을 다 올랐어요</h3>
        <div class="rows">
          <div><span>오른 사람</span><b>${name}</b></div>
          <div><span>레벨</span><b>Lv ${d.level}</b></div>
          <div><span>모은 구슬</span><b>${orbCount} / ${ORBS.length}</b></div>
          <div><span>쓰러진 횟수</span><b>${d.deaths}</b></div>
          <div><span>엽전</span><b class="coin">${coinFmt(d.coins)}냥</b></div>
        </div>
        <h4>지나온 탑</h4>
        <div class="rows small">${zones}</div>
        <p class="soft center save-line">${saving ? '기록 확인 중…' : '탑을 다 오른 기록이 저장되어 있어요'}</p>
        <p class="soft center">만든 곳 · HAPPY WORLD<br>고마워요, 끝까지 올라 줘서!</p>
        <button class="btn primary big" id="end-done">처음 화면으로</button>
      </div>
    </div>`;
  if (ctx.look) titlePreview = makePreview($<HTMLCanvasElement>('.ending .hero-cv'), ctx.look, 2);
  void endingBgUrl().then((u) => {
    const bg = document.querySelector<HTMLElement>('.ending .ending-bg');
    if (u && bg) bg.style.backgroundImage = `url("${u}")`;
  });
  $('#end-done').addEventListener('click', () => {
    sfx('click');
    titlePreview?.destroy();
    titlePreview = null;
    onDone();
  });
  void saving?.then((r) => {
    const line = document.querySelector('.ending .save-line');
    if (line) line.textContent = r ? '탑을 다 오른 기록을 저장했어요. 랭킹 맨 위에 100층으로 올라요' : ctx.api.pending() > 0 ? '저장하지 못했어요. 연결되면 다시 보낼게요' : '저장이 거절됐어요';
  });
}

/** 받침에 맞는 조사를 붙인다 (골렘을 · 이무기를) */
function josa(word: string, withFinal: string, without: string): string {
  const c = word.charCodeAt(word.length - 1);
  const has = c >= 0xac00 && c <= 0xd7a3 && (c - 0xac00) % 28 !== 0;
  return word + (has ? withFinal : without);
}
