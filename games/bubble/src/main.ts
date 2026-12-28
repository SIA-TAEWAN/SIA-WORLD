/**
 * 시아보글: 타이틀 → 캐릭터 · 시작 지역 고르기 → 판 (Phaser PlayScene) → 결과.
 * 둘이 하기: 타이틀 → 방 목록 · 대기실 (./duo/ui.ts) → 판 (방장 기기가 엔진, 손님 기기는 입력 줄로 같은 엔진 — ./duo/session.ts) → 결과.
 * 화면 글자 · 버튼은 HTML(#app) — shared/brand.js 가 게임 이름을 닉네임으로 바꿀 수 있게. Phaser 캔버스(#game)는 그림만.
 * HAPPY WORLD 연동 (153_bubble.sql · bubble-finish): 통합 로그인 · 진행(해금)과 최고 점수는 서버 · 판마다 해피코인 +1 ·
 * 고양이는 해피코인 80개(3지역 클리어 후) · 랭킹은 공용 랭킹 창 '🫧 보글'.
 * 가로본능: shared/orientation.js (세로면 '가로로 돌려주세요', 시작 버튼을 누를 때 안드로이드 전체 화면 + 가로 잠금).
 * 테스트 모드 주소 값은 ./net/local.ts (?local=1 &region= &round= &seed= &bot=1 &coins= &lock=1 &duo=bot &item=).
 */
import './style.css';
import Phaser from 'phaser';
import { mountSeason } from '../../../shared/season.js';
import { guardGl } from '../../../shared/gl-guard.js';
import { CAT_NEED, FREE_LIFE_ROUNDS, LETTERS, REGION_CHAR, createGame, jumpToRound, type GameEvent, type GameState } from './rules.ts';
import { CHAR_IDS, CHAR_INFO, LETTER_COLORS, REGIONS } from './assets.ts';
import { BootScene } from './scenes/BootScene.ts';
import { TitleScene } from './scenes/TitleScene.ts';
import { PlayScene } from './scenes/PlayScene.ts';
import { Run, type Inputs } from './game/run.ts';
import { ChunkSender } from './game/chunks.ts';
import { Input, fireInfoOf } from './game/input.ts';
import { botInput, newBotMemo } from './bot.ts';
import { mountTouch, isTouchDevice } from './ui/touch.ts';
import { $, LOCK, closePop, esc, face, full, known, num, popOpen, popup, toast } from './ui/dom.ts';
import { ApiError, createLocalApi, createSupabaseApi, localCanBuyCat, reasonText, type BubbleApi, type BubbleInfo, type ChunkPlayer } from './net/api.ts';
import { LOCAL_BOT, LOCAL_COINS, LOCAL_DUO_BOT, LOCAL_LAG, LOCAL_LOCKED, LOCAL_MODE, LOCAL_REGION, LOCAL_ROUND, LOCAL_SEED, ROOM_PARAM, placeLocalItem } from './net/local.ts';
import { LocalChannel, SupaChannel } from './net/channel.ts';
import type { NetMsg } from './net/channel.ts';
import {
  buyCat, enterLandscape, enterLobby, exitLandscape, loadAuth, loadOwnedCharacters, loadSound, mountLandscape, openWorldRanking, worldHome, worldSupabaseInfo,
  type SoundModule, type WorldUser,
} from './net/world.ts';
import { createDuoUi, type DuoStart, type DuoUi } from './duo/ui.ts';
import { GAME_H, GAME_W, keepFit, RES } from './ui/dpr.ts';
import { GuestSession, HostSession } from './duo/session.ts';
import { debugEvent, debugLine } from './ui/debug.ts';
import { diag } from './net/diag.ts';
import { setupDiag } from './duo/diag-setup.ts';
import type { DuoRoom, ChannelFactory } from './duo/room.ts';
import { EMOTES, EMOTE_RECV_GAP_MS, EmoteGate, emoteChips, emoteText, readEmote } from './duo/emote.ts';
import { createMissionWatch, missionView, rowText, type MissionRow, type MissionView } from '../../../supabase/functions/_shared/missions.ts';
import { MISSIONS, MissionTally } from '../../../supabase/functions/_shared/bubble/missions.ts';
import { createMissionStore, missionsHtml } from '../../../shared/missions-ui.js';

// ---------------- 화면 틀 ----------------
const app = $('app');
app.innerHTML = `
  <div class="menu" id="menu"><div class="loading">불러오는 중…</div></div>
  <div class="play-ui hidden" id="playUi">
    <button class="iconbtn pause" id="pauseBtn" type="button" aria-label="멈춤">⏸</button>
    <button class="iconbtn chat hidden" id="chatBtn" type="button" aria-label="대화">💬</button>
    <div class="chips hidden" id="chips">${emoteChips()}</div>
    <div class="netwait hidden" id="netwait">방장을 기다리는 중…</div>
    <div class="coach hidden" id="coach" aria-live="polite"></div>
  </div>
  <div class="overlay hidden" id="overlay"><div class="panel pop" id="pop"></div></div>
  <div class="toast" id="toast"></div>`;

let menuOpen = true;
// 계절 꾸미기: 메뉴 화면에만 (판에서는 거품 · 적 탄과 헷갈리지 않게 끈다)
mountSeason({ zIndex: 3, density: 0.8, when: () => menuOpen });
// 가로본능: 세로로 들면 '가로로 돌려주세요'
void mountLandscape();
// HAPPY WORLD(로비)로 나가는 링크: 가로 잠금 · 전체 화면 풀기
document.addEventListener('click', (e) => {
  const a = e.target instanceof Element ? e.target.closest('a[href]') : null;
  if (a && (a as HTMLAnchorElement).href === worldHome()) exitLandscape();
}, true);

// ---------------- 소리 ----------------
let snd: SoundModule | null = null;
let bgmScene = 'main';
const sfx = (name: string, o?: { rate?: number; volume?: number }) => { try { snd?.play(name, o); } catch { /* 소리 없이 */ } };
function bgm(scene: string) { bgmScene = scene; try { snd?.playBgm('bubble', scene); } catch { /* 배경음 없이 */ } }
void loadSound().then((m) => { snd = m; bgm(bgmScene); }).catch(() => {});
window.addEventListener('pointerdown', () => bgm(bgmScene), { once: true });
function openSound(onClose?: () => void) { try { snd ? snd.openSoundSettings(onClose) : toast('소리 설정을 열지 못했어요'); } catch { toast('소리 설정을 열지 못했어요'); } }

// ---------------- 상태 ----------------
let api: BubbleApi;
let me: WorldUser | null = null;
let info: BubbleInfo;
let catOwned = false;
let pick = 'rat';
/** 시작 지역: 언제나 1 (테스트 모드 &region= 만 다르다) */
let region = 1;
let game: Phaser.Game;
let duoUi: DuoUi | null = null;
const input = new Input();
const touch = mountTouch(app, input);
let touchOn = isTouchDevice();
window.addEventListener('touchstart', () => { if (!touchOn) { touchOn = true; if (current) showTouch(true); } }, { passive: true, once: true });
const showTouch = (on: boolean) => {
  touch.classList.toggle('hidden', !(on && touchOn));
  play()?.setKeysHint(on && !touchOn);
};

/** 둘이 하기 판 (방장 · 손님 · 테스트 모드 봇 친구) */
interface DuoGame {
  role: 'host' | 'guest' | 'bot';
  me: number;
  names: string[];
  ids: string[];
  chars: string[];
  room: DuoRoom | null;
  host: HostSession | null;
  guest: GuestSession | null;
  /** 상대가 끊겼다 (방장: 고르는 중 · 혼자 계속) */
  lost: boolean;
  /** 방장이 보내 준 기록 (손님) · 서버 답 (방장) */
  rec: { ok: boolean; players: ChunkPlayer[]; duoRank: number | null; why?: string } | null;
  onRec: (() => void) | null;
  offMsg: (() => void) | null;
  timer: number;
}
interface Current {
  run: Run; sender: ChunkSender | null; id: string; characters: string[]; startRegion: number; quit: boolean; ended: boolean; bestBefore: number;
  duo: DuoGame | null;
}
let current: Current | null = null;
const play = () => (game?.scene.getScene('play') as PlayScene | undefined) ?? null;

const isOpen = (id: string) => (id === 'cat' ? catOwned : id === 'rat' || info.chars.includes(id));
const regionName = (n: number) => `${n}지역 · ${REGIONS[n - 1].name}`;

// ---------------- 🎯 오늘의 미션 (진행 · 보상은 서버 bubble_finish_verified → _mission_add('bubble'), 20261208070354_bubble_missions.sql) ----------------
const misText = (m: MissionRow) => rowText(MISSIONS, m);
const mis = createMissionStore({
  fetch: () => api.missions(),
  empty: (day) => missionView(MISSIONS, day, {}, [], false, 0, 0, []),
  onUpdate: () => renderMisPill(),
});
/** 판 중 알림 (판을 시작할 때의 오늘 진행 + 이 판에서 내가 센 통계) */
let misWatch = createMissionWatch(MISSIONS, null, () => {});
let misTally: MissionTally | null = null;
/** 마지막으로 서버 답을 받았을 때의 내 판 통계 — 그 답의 진행에는 이미 들어 있으므로 알림에서는 그 뒤에 늘어난 만큼만 더한다 */
let misBase: Record<string, number> | null = null;
/** 판 통계 − 서버가 이미 센 몫 (하루 최대값 통계는 빼지 않는다) */
function misSince(mine: Record<string, number>): Record<string, number> {
  if (!misBase) return mine;
  const out: Record<string, number> = {};
  for (const k of Object.keys(mine)) out[k] = (MISSIONS.max as readonly string[]).includes(k) ? mine[k] : Math.max(0, mine[k] - (misBase[k] ?? 0));
  return out;
}
function renderMisPill() {
  const pill = document.getElementById('misPill');
  if (!pill) return;
  const v = mis.today();
  pill.classList.toggle('hidden', !v);
  if (v) pill.textContent = `🎯 ${v.list.filter((m) => m.done).length}/3`;
}
function openMissions() {
  const v = mis.today();
  if (!v) return;
  sfx('click');
  popup(`${missionsHtml({ ...v, gained: 0, newly: [] }, misText)}<div class="btns"><button class="btn" id="misClose" type="button">닫기</button></div>`,
    (el) => el.querySelector('#misClose')!.addEventListener('click', closePop));
}
/** 서버 답의 미션 진행 (방장 · 혼자: 조각마다) */
function takeMissions(v: MissionView | null) {
  if (!v) return;
  mis.set(v);
  misWatch.rebase(v);
  const now = misTally?.stats[current?.duo?.me ?? 0];
  misBase = now ? { ...now } : null;
  if (v.gained) sfx('coin');
  renderMisPill();
}
/** 결과 창 미션 칸: 이 판으로 깬 미션이 있으면 카드, 아니면 한 줄 */
function resultMissionsHtml(v: MissionView | null) {
  if (!v) return '';
  return v.newly.length ? missionsHtml(v, misText, { compact: true }) : `<div class="misline">🎯 오늘의 미션 ${v.list.filter((m) => m.done).length}/3</div>`;
}

// ---------------- 첫 판 안내 (혼자 하기, 한 번 끝까지 보면 다시 안 나온다) ----------------
const COACH_KEY = 'sia:bubble:coach';
/** 0 = 안 보임 · 1 = 거품으로 가두기 · 2 = 갇힌 거품 터뜨리기 */
let coachStep = 0;
const coachSeen = () => { try { return localStorage.getItem(COACH_KEY) === '1'; } catch { return true; } };
function coachShow(step: number) {
  coachStep = step;
  const el = $('coach');
  el.classList.toggle('hidden', step === 0);
  el.classList.toggle('tp', touchOn);
  if (step === 1) el.innerHTML = touchOn ? '<b>🫧 거품</b>을 눌러 요괴를 가둬요<br><small>왼쪽 아무 데나 엄지를 대고 좌우로 밀면 걸어요</small>'
    : '<b>Z · Space</b> 로 거품을 쏴서 요괴를 가둬요<br><small>← → 로 걷고 X · ↑ 로 점프</small>';
  else if (step === 2) el.innerHTML = '잘했어요! <b>갇힌 거품에 몸으로 닿으면</b> 톡! 터져요<br><small>높이 있으면 ⤒ 점프로 올라가요</small>';
}
function coachStart() {
  coachShow(!current?.duo && !LOCAL_BOT && !coachSeen() ? 1 : 0);
}
function coachEvent(e: GameEvent) {
  if (!coachStep || !('p' in e) || e.p !== 0) return;
  if (coachStep === 1 && e.t === 'trap') coachShow(2);
  else if (coachStep === 2 && e.t === 'pop' && e.enemies > 0) {
    coachShow(0);
    try { localStorage.setItem(COACH_KEY, '1'); } catch { /* 다음에 또 */ }
    toast('요괴를 모두 터뜨리면 다음 라운드예요!', 2600);
  }
}

/** 랭킹 열기: 서버 답을 기다리는 동안 누른 단추에 도는 고리 (style.css .wait), 두 번 눌러도 한 번만 */
async function openRankFrom(b: HTMLElement) {
  if (b.classList.contains('wait')) return;
  b.classList.add('wait');
  let ok = false;
  try { ok = await openWorldRanking(me?.userId ?? null); } finally { b.classList.remove('wait'); }
  if (!ok) toast('랭킹을 열지 못했어요');
}

// ---------------- 타이틀 ----------------
function setMenu(html: string, cls: string) {
  coachShow(0);
  menuOpen = true;
  $('playUi').classList.add('hidden');
  showTouch(false);
  const m = $('menu');
  m.className = `menu m-${cls}`;
  m.innerHTML = html;
  m.classList.remove('hidden');
  return m;
}

function topbar(back: 'world' | 'title', title = '') {
  const left = back === 'world'
    ? `<a class="back" href="${worldHome()}">← HAPPY WORLD</a>`
    : '<button class="back" type="button" data-back>← 뒤로</button>';
  return `<div class="topbar">${left}<span class="ttl">${title}</span><span class="sp"></span><span class="pill coin">🪙 ${info.siaCoins.toLocaleString()}</span></div>`;
}

function showTitle() {
  toTitleScene();
  bgm('main');
  const best = info.bestSolo > 0 ? `최고 점수 <b>${info.bestSolo.toLocaleString()}</b> · ${info.bestSoloRound}라운드${info.soloRank ? ` · ${info.soloRank}위` : ''}` : '십이지 친구들과 요괴를 거품에 가둬 보세요!';
  const m = setMenu(`
    ${topbar('world')}
    <div class="title-main">
      <div class="logo-wrap">
        <div class="logo">시아보글</div>
        <div class="sub">거품으로 요괴를 가두고 톡! 터뜨려요</div>
        <div class="bestline">${best}</div>
        <div class="regions">${REGIONS.map((r, i) => `<i class="${info.cleared.includes(i + 1) ? 'on' : i + 1 <= info.unlockedRegion ? 'open' : ''}" title="${i + 1}지역 ${r.name}"></i>`).join('')}</div>
      </div>
      <div class="menu-btns">
        <button class="btn primary big" id="solo" type="button">혼자 하기 ▶</button>
        <button class="btn" id="duo" type="button">둘이 하기 👫</button>
        <div class="row">
          <button class="btn" id="rankBtn" type="button">🏆 랭킹</button>
          <button class="btn" id="soundBtn" type="button">⚙️ 설정</button>
        </div>
        <button class="btn sm" id="howBtn" type="button">어떻게 해요?</button>
      </div>
    </div>`, 'title');
  // 🎯 오늘의 미션 알약 (해피코인 알약 앞, 누르면 창)
  const pill = document.createElement('button');
  pill.type = 'button';
  pill.id = 'misPill';
  pill.className = 'pill mispill hidden';
  pill.setAttribute('aria-label', '오늘의 미션');
  pill.addEventListener('click', openMissions);
  m.querySelector('.topbar .pill.coin')?.before(pill);
  if (mis.view) renderMisPill(); else void mis.refresh();
  m.querySelector('#solo')!.addEventListener('click', () => { sfx('click'); showSelect('solo'); });
  m.querySelector('#duo')!.addEventListener('click', () => {
    sfx('click');
    if (LOCAL_DUO_BOT) showSelect('bot');
    else void duoUi?.open();
  });
  m.querySelector('#rankBtn')!.addEventListener('click', (ev) => { sfx('click'); void openRankFrom(ev.currentTarget as HTMLElement); });
  m.querySelector('#soundBtn')!.addEventListener('click', () => openSound());
  m.querySelector('#howBtn')!.addEventListener('click', () => showHow());
}

function showHow(onClose?: () => void) {
  popup(`
    <h3>어떻게 해요?</h3>
    <div class="how">
      <div><span class="key">🫧</span>거품을 쏴서 요괴를 가둬요. 갇힌 거품에 몸으로 닿으면 톡! 터져요</div>
      <div><span class="key">연쇄</span>붙어 있는 거품은 함께 터져요. 한 번에 많이 터뜨릴수록 점수가 커져요</div>
      <div><span class="key">⤒</span>거품 위에서 점프를 누르고 있으면 거품을 밟고 올라가요</div>
      <div><span class="key">↓</span>바닥 구멍으로 떨어지면 위에서 다시 나와요</div>
      <div><span class="key">${LETTERS.map((ch, k) => `<b style="color:#${LETTER_COLORS[k].toString(16).padStart(6, '0')}">${ch}</b>`).join('')}</span>글자 거품 H·A·P·P·Y 다섯 개(P 두 개 따로)를 모으면 목숨 +1, 다음 라운드로</div>
      <div><span class="key">✚</span>같은 특수 거품을 5개 터뜨리면 십자가가 나와요 (대장전 빼고) · 🔥 불십자가: 그 라운드 동안 불꽃 발사 · 💧 물십자가: 대홍수로 요괴 모두 · ⚡ 천둥십자가: 5초 동안 번개 기둥. 사라진 요괴는 💎 다이아몬드(10,000점)를 남겨요</div>
      <div><span class="key">!</span>오래 걸리면 '서둘러!' 뒤에 저승사자가 와요</div>
      <div><span class="key">♥</span>목숨은 2개 · 1지역(라운드 1~8)은 연습이라 쓰러져도 목숨이 줄지 않아요 (저승사자에게 잡히면 줄어요)</div>
      <div><span class="key">👫</span>둘이 하기: 목숨은 따로예요. 다 잃으면 친구를 지켜봐요 · 1~0 키로 대화</div>
      <div><span class="key">📱</span>왼쪽 아무 데나 엄지를 대고 좌우로 밀면 이동 (조이스틱) · 오른쪽 ⤒ 점프 · 🫧 거품은 누르고 있으면 계속 쏴요</div>
      <div><span class="key">PC</span>← → 이동 · X / ↑ 점프 · Z / Space 거품 (누르고 있으면 계속) · Esc 멈춤</div>
    </div>
    <button class="btn primary" id="howOk" type="button">알겠어요</button>`, (el) => el.querySelector('#howOk')!.addEventListener('click', () => { closePop(); onClose?.(); }));
}

// ---------------- 캐릭터 · 지역 고르기 ----------------
/** mode 'bot' = 테스트 모드 둘이 하기 (봇 친구) */
function showSelect(mode: 'solo' | 'bot' = 'solo') {
  toTitleScene();
  if (!isOpen(pick)) pick = 'rat';
  const render = () => {
    const card = (id: string) => {
      const open = isOpen(id);
      const need = id === 'cat' ? '🪙80' : `${REGION_CHAR.indexOf(id as (typeof REGION_CHAR)[number]) + 1}지역`;
      return `<button class="ch ${open ? '' : 'locked'} ${pick === id ? 'sel' : ''}" type="button" data-id="${id}" aria-label="${CHAR_INFO[id].nick}">
        <img src="${face(id)}" alt="">${open ? '' : `<span class="lk">${LOCK}<small>${need}</small></span>`}</button>`;
    };
    const c = CHAR_INFO[pick];
    const m = setMenu(`
      ${topbar('title', mode === 'bot' ? '둘이 하기 (봇 친구)' : '캐릭터 고르기')}
      <div class="select">
        <div class="grid">${CHAR_IDS.map(card).join('')}</div>
        <div class="pick panel">
          <img class="big" src="${full(pick)}" alt="">
          <div class="nm">${c.nick} <small>${c.name}</small></div>
          <div class="note">능력은 모두 같아요 · 거품 색과 소리만 달라요</div>
          <div class="reg">
            <div class="rn"><b>${regionName(region)}부터</b><small>${region === 1 ? '언제나 라운드 1부터 96까지' : `테스트: 라운드 ${(region - 1) * 8 + 1}부터`} · <span class="nb">깬 지역 ${info.cleared.length} / 12</span></small></div>
          </div>
          <button class="btn primary go" id="go" type="button">시작 ▶</button>
        </div>
      </div>`, 'select');
    m.querySelector('[data-back]')!.addEventListener('click', () => { sfx('click'); showTitle(); });
    m.querySelectorAll<HTMLElement>('.ch').forEach((b) => b.addEventListener('click', () => {
      const id = b.dataset.id!;
      sfx('click');
      if (!isOpen(id)) { lockedInfo(id, render); return; }
      pick = id;
      game.events.emit('bubble-lead', id);
      render();
    }));
    // 시작: 안드로이드 전체 화면 + 가로 잠금은 이 터치 안에서 바로
    m.querySelector('#go')!.addEventListener('click', () => { enterLandscape(); sfx('click'); void (mode === 'bot' ? startBotDuo(pick, region) : startRun(pick, region)); });
  };
  render();
  game.events.emit('bubble-lead', pick);
}

function lockedInfo(id: string, done: () => void) {
  if (id !== 'cat') {
    const n = REGION_CHAR.indexOf(id as (typeof REGION_CHAR)[number]) + 1;
    popup(`<div class="unlock"><img src="${face(id)}" alt=""><div><b>${CHAR_INFO[id].nick}</b><br>${n}지역 · ${REGIONS[n - 1].name}을 깨면 함께할 수 있어요</div></div>
      <button class="btn primary" id="ok" type="button">알겠어요</button>`, (el) => el.querySelector('#ok')!.addEventListener('click', closePop));
    return;
  }
  const have = info.cleared.length;
  const ready = api.local ? localCanBuyCat(info) : have >= CAT_NEED;
  popup(`<div class="unlock"><img src="${face('cat')}" alt=""><div><b>야옹이</b> <small>(고양이)</small><br>${ready ? '해피코인 80개로 열 수 있어요' : `지역 ${CAT_NEED}개를 깨면 살 수 있어요 (${have} / ${CAT_NEED})`}
      <small class="d">가진 해피코인 ${info.siaCoins.toLocaleString()}개</small></div></div>
    <div class="btns"><button class="btn" id="no" type="button">닫기</button>${ready ? '<button class="btn primary" id="buy" type="button">🪙 80 열기</button>' : ''}</div>`, (el) => {
    el.querySelector('#no')!.addEventListener('click', closePop);
    el.querySelector('#buy')?.addEventListener('click', async () => {
      if (api.local) {
        if (info.siaCoins < 80) { toast('해피코인이 모자라요'); return; }
        info.siaCoins -= 80; catOwned = true; closePop(); toast('야옹이를 열었어요!'); sfx('coin'); pick = 'cat'; done(); return;
      }
      const { r, text } = await buyCat();
      toast(text);
      if (r.ok || r.reason === 'owned') {
        catOwned = true;
        if (typeof r.siaCoins === 'number') info.siaCoins = r.siaCoins;
        sfx('coin');
        pick = 'cat';
        closePop();
        done();
      }
    });
  });
}

// ---------------- Phaser 루프 재우기 (혼자 하는 판) ----------------
/**
 * 혼자 하는 판의 멈춤 창 · 결과 창 동안은 Phaser 루프를 재운다 (가려진 판을 60fps 로 다시 그리지 않게).
 * 둘이 하기는 재우지 않는다 — 방장이 판을 계속 돌려야 한다. 깨우기는 계속하기 · 타이틀로 · 새 판 (wakeLoop)
 */
let resting = false, restQueued = false;
function restLoop() {
  if (!game) return;
  resting = true;
  if (restQueued) return;
  restQueued = true;
  // 멈춘 모습(어둡게 덮은 판) 한 장을 그린 뒤에 재운다
  game.events.once(Phaser.Core.Events.POST_RENDER, () => { restQueued = false; if (resting) game.loop.sleep(); });
}
function wakeLoop() {
  resting = false;
  if (!game || game.loop.running) return;
  play()?.skipTime(); // 잔 시간이 판 시간으로 들어가지 않게
  game.loop.resetDelta();
  game.loop.wake();
}
// 재운 채 탭으로 돌아오면 한 장만 다시 그린다 (휴대폰이 백그라운드에서 그림을 비웠다 되살린 뒤 빈 화면으로 남지 않게)
document.addEventListener('visibilitychange', () => { if (!document.hidden && resting && game && !game.loop.running) { wakeLoop(); restLoop(); } });

// ---------------- 판 ----------------
function toTitleScene() {
  if (!game) return;
  wakeLoop();
  const p = play();
  if (p) p.run = null;
  if (game.scene.isActive('play')) game.scene.stop('play');
  if (!game.scene.isActive('title')) game.scene.start('title');
}

let starting = false;
async function startRun(character: string, startRegion: number) {
  if (starting) return;
  starting = true;
  const go = document.getElementById('go') as HTMLButtonElement | null;
  if (go) { go.disabled = true; go.textContent = '여는 중…'; }
  try {
    const st = await api.start(character, startRegion);
    const s = createGame({ seed: st.seed, startRegion: st.startRegion, players: [{ character }] });
    if (LOCAL_MODE && LOCAL_ROUND) jumpToRound(s, LOCAL_ROUND);
    if (LOCAL_MODE) placeLocalItem(s);
    const run = new Run(s);
    current = { run, sender: new ChunkSender(api, st.run), id: st.run, characters: [character], startRegion: st.startRegion, quit: false, ended: false, bestBefore: info.bestSolo, duo: null };
    current.sender!.onError = (e, fatal) => { if (current && !current.ended && fatal) toast(`기록을 보내지 못했어요 · ${reasonText(e)}`, 3200); };
    current.sender!.onResult = (r) => takeMissions(r.missions);
    enterPlay();
  } catch (e) {
    toast(e instanceof ApiError ? reasonText(e) : '판을 열지 못했어요 · 인터넷 연결을 확인해 주세요', 3000);
    if (go) { go.disabled = false; go.textContent = '시작 ▶'; }
  } finally {
    starting = false;
  }
}

/** 테스트 모드: 봇 친구와 둘이 하기 (방 없이) */
async function startBotDuo(character: string, startRegion: number) {
  if (starting) return;
  starting = true;
  try {
    const partner = CHAR_IDS.find((id) => id !== character && id !== 'cat') ?? 'ox';
    const st = await api.start(character, startRegion, 'duo');
    api.partnerJoined(st.run, partner);
    const s = createGame({ seed: st.seed, startRegion: st.startRegion, players: [{ character }, { character: partner }] });
    if (LOCAL_ROUND) jumpToRound(s, LOCAL_ROUND);
    placeLocalItem(s);
    current = {
      run: new Run(s), sender: new ChunkSender(api, st.run), id: st.run, characters: [character, partner], startRegion: st.startRegion, quit: false, ended: false, bestBefore: info.bestDuo,
      duo: { role: 'bot', me: 0, names: ['나', '봇 친구'], ids: ['local-me', 'local-partner'], chars: [character, partner], room: null, host: null, guest: null, lost: false, rec: null, onRec: null, offMsg: null, timer: 0 },
    };
    current.sender!.onResult = (r) => takeMissions(r.missions);
    enterPlay();
  } catch (e) {
    toast(e instanceof ApiError ? reasonText(e) : '판을 열지 못했어요', 3000);
  } finally {
    starting = false;
  }
}

/** 둘이 하기 시작 (대기실에서 시작이 맞춰진 뒤 — duo/ui.ts) */
function beginDuo(g: DuoStart) {
  const players = g.chars.map((character) => ({ character }));
  const s = createGame({ seed: g.seed, startRegion: g.region, players });
  if (LOCAL_MODE && g.jump) jumpToRound(s, g.jump);
  const run = new Run(s);
  const duo: DuoGame = {
    role: g.role, me: g.me, names: g.names, ids: g.ids, chars: g.chars, room: g.room, host: null, guest: null, lost: false, rec: null, onRec: null, offMsg: null, timer: 0,
  };
  let sender: ChunkSender | null = null;
  if (g.role === 'host') {
    duo.host = new HostSession(g.room, g.run, run);
    sender = new ChunkSender(api, g.run);
    sender.onError = (e, fatal) => {
      diag.ev('chunkErr', { e: String((e as Error)?.message ?? e).slice(0, 80), fatal });
      if (current && !current.ended && fatal) toast(`기록을 보내지 못했어요 · ${reasonText(e)}`, 3200);
    };
    sender.onResult = (r) => takeMissions(r.missions);
  } else {
    const gs = new GuestSession(g.room, g.run, run, g.me);
    duo.guest = gs;
    // 게임 흐름 (지역 클리어 · 끝)은 확정 상태에서만 — 화면은 예측 판(gs.view)을 그린다
    run.onTick = (t) => { for (const e of t.events) onGameEvent(e, run.s); };
  }
  current = { run, sender, id: g.run, characters: [...g.chars], startRegion: g.region, quit: false, ended: false, bestBefore: info.bestDuo, duo };
  duo.offMsg = g.room.onMsg((m) => onDuoMsg(m));
  duo.timer = window.setInterval(() => watchDuo(), 400);
  // 진단 기록 (net/diag.ts): 판 시작 · 2초마다 판 숫자
  g.room.setPlaying(g.role, g.run);
  diag.ev('start', { role: g.role, run: g.run, seed: g.seed, region: g.region, chars: g.chars, me: g.me, fast: g.room.fast() ? 1 : 0 });
  diag.setProbe('game', () => duoProbe(duo));
  enterPlay();
}

function enterPlay() {
  const cur = current!;
  menuOpen = false;
  $('menu').classList.add('hidden');
  closePop();
  $('playUi').classList.remove('hidden');
  const duo = cur.duo;
  $('pauseBtn').textContent = duo ? '☰' : '⏸';
  $('playUi').classList.toggle('duo', !!duo);
  $('chatBtn').classList.toggle('hidden', !duo || duo.role === 'bot');
  $('chips').classList.add('hidden');
  $('netwait').classList.add('hidden');
  showTouch(true);
  input.clear();
  input.enabled = true;
  coachStart();
  // 하루 미션 판 중 알림: 확정 판의 사건으로 내 통계를 센다 (손님도 확정 판 run.onTick → onGameEvent)
  misTally = new MissionTally(cur.run.s.players.length);
  misBase = null;
  misWatch = createMissionWatch(MISSIONS, mis.today(), (m) => { toast(`🎯 미션 달성! ${misText(m)}`, 2600); sfx('coin'); });
  const memo = newBotMemo();
  const memo2 = newBotMemo();
  const read = () => (LOCAL_BOT ? botInput(cur.run.s, duo?.me ?? 0, memo) : input.read());
  // 거품 연사: 내 캐릭터가 다시 쏠 수 있는 틱을 본다 (손님은 예측 판의 내 캐릭터)
  input.fireInfo = duo?.role === 'guest'
    ? () => { const v = duo.guest!.view.s; return fireInfoOf(v, v.players[duo.me]); }
    : () => fireInfoOf(cur.run.s, cur.run.s.players[duo?.me ?? 0]);
  let inputs: () => Inputs = read;
  if (duo?.role === 'host') inputs = () => [read(), duo.host!.guestInput()];
  else if (duo?.role === 'bot') inputs = () => [read(), botInput(cur.run.s, 1, memo2)];
  const begin = () => {
    const sc = play()!;
    sc.begin(duo?.role === 'guest' ? duo.guest!.view : cur.run, {
      best: duo ? info.bestDuo : info.bestSolo,
      sfx, bgm,
      input: inputs,
      frame: duo?.role === 'guest' ? (d) => { duo.guest!.update(d); duo.guest!.frame(d, read); return true; } : undefined,
      duo: duo ? { me: duo.me, names: duo.names } : undefined,
      // 손님은 예측 판을 그리므로 게임 흐름은 확정 상태 쪽(run.onTick)에서
      event: duo?.role === 'guest' ? () => {} : (e, s) => onGameEvent(e, s),
      regionNote: (n) => {
        if (n === 1) return info.titles.includes('rat_master') ? null : "칭호 '쥐 대장'을 얻었어요!";
        const id = REGION_CHAR[n - 1];
        return isOpen(id) ? null : `${CHAR_INFO[id].nick}(${CHAR_INFO[id].name})와 함께할 수 있어요!`;
      },
    });
  };
  wakeLoop(); // 결과 창에서 재워 둔 루프 (장면을 다시 만들려면 돌아야 한다)
  if (game.scene.isActive('title')) game.scene.stop('title');
  // 장면이 만들어진 뒤 begin (start 가 바로 만들 수도 있어서 먼저 듣는다)
  const sc = play()!;
  sc.events.once('create', begin);
  if (game.scene.isActive('play')) sc.scene.restart();
  else game.scene.start('play');
}

function onGameEvent(e: GameEvent, s: GameState) {
  const cur = current;
  if (!cur) return;
  coachEvent(e);
  if (misTally) {
    misTally.addEvent(e, s);
    const mine = misTally.stats[cur.duo?.me ?? 0];
    if (mine) misWatch.update(misSince(mine));
  }
  if (e.t === 'regionClear') {
    if (cur.sender) {
      const { log, ticks } = cur.run.takeChunk();
      void cur.sender.push(log, ticks, false);
    }
    // 화면 진행도 바로 (서버 답을 기다리지 않는다 — 둘이 하기도 판에 있는 사람 모두 해금)
    if (e.region >= info.unlockedRegion && e.region < 12) info.unlockedRegion = e.region + 1;
    if (!info.cleared.includes(e.region)) info.cleared.push(e.region);
    if (e.region > 1 && !info.chars.includes(REGION_CHAR[e.region - 1])) info.chars.push(REGION_CHAR[e.region - 1]);
    if (e.region === 1 && !info.titles.includes('rat_master')) info.titles.push('rat_master');
  }
  if (e.t === 'over' || e.t === 'ending') {
    void endRun(e.t === 'ending' ? 'ending' : 'over', s);
  }
}

async function endRun(kind: 'over' | 'ending' | 'quit', s: GameState) {
  const cur = current;
  if (!cur || cur.ended) return;
  cur.ended = true;
  input.enabled = false;
  coachShow(0);
  cur.run.paused = true;
  const duo = cur.duo;
  if (duo) stopDuoGame(duo);
  if (duo) { diag.ev('runEnd', { kind, n: cur.run.n, round: s.round }); void diag.flush('runEnd'); }
  let sending: Promise<void> = Promise.resolve();
  if (cur.sender) {
    const { log, ticks } = cur.run.takeChunk();
    sending = cur.sender.push(log, ticks, true);
  }
  if (duo?.role === 'host') {
    duo.host!.flush();
    if (kind === 'quit') duo.room?.send({ t: 'end', r: cur.id, kind });
    // 기록 결과를 손님에게도
    void sending.then(() => {
      const snd = cur.sender!;
      duo.rec = snd.finished ? { ok: true, players: snd.last?.players ?? [], duoRank: snd.last?.duoRank ?? null }
        : { ok: false, players: [], duoRank: null, why: snd.dead ? reasonText(snd.dead) : '인터넷이 끊겨서 기록을 보내지 못했어요' };
      duo.room?.send({ t: 'rec', r: cur.id, ...duo.rec });
    });
  }
  if (duo && duo.role !== 'bot') duoUi?.ended();
  bgm(kind === 'ending' ? 'win' : 'lose');
  // 게임 오버 · 엔딩은 판 위 문구를 조금 보여 준 뒤 결과로
  if (kind !== 'quit') await new Promise((r) => setTimeout(r, kind === 'ending' ? 2600 : 1600));
  if (current !== cur) return;
  closePop();
  if (duo) showDuoResult(kind, s, sending);
  else showResult(kind, s, sending);
}

function pause(on: boolean) {
  const cur = current;
  if (!cur || cur.ended) return;
  // 둘이 하기는 멈추지 않는다 (메뉴만)
  if (cur.duo) { if (on) duoMenu(); else closePop(); return; }
  if (on === cur.run.paused) return;
  cur.run.paused = on;
  input.enabled = !on;
  input.clear();
  play()?.setPaused(on);
  if (on) restLoop(); else wakeLoop();
  if (!on) { closePop(); return; }
  sfx('click');
  popup(`
    <h3>멈춤</h3>
    <div class="col">
      <button class="btn primary" id="resume" type="button">계속하기 ▶</button>
      <button class="btn" id="psound" type="button">⚙️ 소리</button>
      <button class="btn" id="phow" type="button">어떻게 해요?</button>
      <button class="btn danger" id="quit" type="button">그만하기</button>
    </div>`, (el) => {
    el.querySelector('#resume')!.addEventListener('click', () => pause(false));
    el.querySelector('#psound')!.addEventListener('click', () => openSound());
    el.querySelector('#phow')!.addEventListener('click', () => showHow(() => { if (current?.run.paused) { current.run.paused = false; pause(true); } }));
    el.querySelector('#quit')!.addEventListener('click', () => confirmQuit());
  });
}

function confirmQuit() {
  popup(`
    <h3>그만할까요?</h3>
    <p class="msg">지금 점수로 판이 끝나요.<br>다음 판은 1라운드부터 다시 시작해요.</p>
    <div class="btns"><button class="btn" id="no" type="button">아니요</button><button class="btn danger" id="yes" type="button">그만하기</button></div>`, (el) => {
    el.querySelector('#no')!.addEventListener('click', () => { if (current) { current.run.paused = false; pause(true); } });
    el.querySelector('#yes')!.addEventListener('click', () => { closePop(); if (current) { current.quit = true; void endRun('quit', current.run.s); } });
  });
}

input.onPause = () => {
  if (!current || current.ended) return;
  if (current.duo) { if (popOpen()) closePop(); else duoMenu(); return; }
  pause(!current.run.paused);
};
$('pauseBtn').addEventListener('click', () => { if (current && !current.ended) pause(true); });
document.addEventListener('visibilitychange', () => { if (document.hidden && current && !current.ended && !current.duo) pause(true); });

// ---------------- 둘이 하기: 판 중 ----------------

/** 둘이 하기 메뉴: 판은 멈추지 않는다 */
function duoMenu() {
  const cur = current;
  if (!cur?.duo) return;
  const guest = cur.duo.role === 'guest';
  popup(`
    <h3>메뉴 <small class="d">판은 멈추지 않아요</small></h3>
    <div class="col">
      <button class="btn primary" id="resume" type="button">돌아가기 ▶</button>
      <button class="btn" id="psound" type="button">⚙️ 소리</button>
      <button class="btn danger" id="quit" type="button">${guest ? '판에서 나가기' : '그만하기'}</button>
    </div>`, (el) => {
    el.querySelector('#resume')!.addEventListener('click', closePop);
    el.querySelector('#psound')!.addEventListener('click', () => openSound());
    el.querySelector('#quit')!.addEventListener('click', () => {
      popup(`
        <h3>${guest ? '판에서 나갈까요?' : '그만할까요?'}</h3>
        <p class="msg">${guest ? '친구는 혼자 계속하거나 끝낼 수 있어요.' : '지금 점수로 둘의 판이 끝나요.'}</p>
        <div class="btns"><button class="btn" id="no" type="button">아니요</button><button class="btn danger" id="yes" type="button">${guest ? '나가기' : '그만하기'}</button></div>`, (e2) => {
        e2.querySelector('#no')!.addEventListener('click', closePop);
        e2.querySelector('#yes')!.addEventListener('click', () => {
          closePop();
          const c = current;
          if (!c?.duo) return;
          if (c.duo.role === 'guest') guestLeave('판에서 나왔어요');
          else { c.quit = true; void endRun('quit', c.run.s); }
        });
      });
    });
  });
}

function sendGameEmote(i: number) {
  const cur = current;
  if (!cur?.duo?.room || cur.ended) return;
  const text = emoteText(i);
  if (text === null || !duoUi?.sendEmote(i)) return;
  play()?.say(cur.duo.me, text);
}
$('chatBtn').addEventListener('click', () => { $('chips').classList.toggle('hidden'); });
$('chips').addEventListener('pointerdown', (e) => {
  const chip = (e.target as HTMLElement).closest<HTMLElement>('[data-emo]');
  if (!chip) return;
  e.preventDefault();
  sendGameEmote(Number(chip.dataset.emo));
  $('chips').classList.add('hidden');
});
window.addEventListener('keydown', (e) => {
  if (!current?.duo || current.ended || e.repeat) return;
  const m = /^Digit(\d)$/.exec(e.code);
  if (!m) return;
  const i = m[1] === '0' ? 9 : Number(m[1]) - 1;
  if (i < EMOTES.length) sendGameEmote(i);
});

const gameRecvGate = new EmoteGate(EMOTE_RECV_GAP_MS);
function onDuoMsg(m: NetMsg) {
  const cur = current;
  const duo = cur?.duo;
  if (!cur || !duo) return;
  const other = duo.ids[1 - duo.me];
  if (m.t === 'emo') {
    const i = readEmote(m, other);
    if (i >= 0 && !cur.ended && gameRecvGate.pass(performance.now())) { play()?.say(1 - duo.me, EMOTES[i]); sfx('toggle', { volume: 0.5 }); }
    return;
  }
  if (m.r !== cur.id) return;
  if (duo.role === 'guest' && m.from !== undefined && m.from !== other) return;
  switch (m.t) {
    case 'rec':
      if (duo.role === 'guest') {
        duo.rec = { ok: m.ok === true, players: Array.isArray(m.players) ? (m.players as ChunkPlayer[]) : [], duoRank: typeof m.duoRank === 'number' ? m.duoRank : null, why: typeof m.why === 'string' ? m.why : undefined };
        duo.onRec?.();
      }
      break;
    case 'end':
      if (duo.role === 'guest' && !cur.ended) void endRun('quit', cur.run.s);
      break;
    case 'abort':
      if (duo.role === 'guest' && !cur.ended) guestLeave('방장이 판을 열지 못했어요');
      break;
    case 'drop':
      if (duo.role === 'guest' && !cur.ended) guestLeave('연결이 끊겨서 이번 판에서 빠졌어요 · 친구 혼자 계속해요');
      break;
    case 'leave':
      if (duo.role === 'host' && !cur.ended && !duo.lost) partnerLost('친구가 판에서 나갔어요');
      break;
  }
}

/** 확인용: 최근 8초 동안 화면 한 장이 34ms(두 장) 넘게 걸린 횟수 · 가장 긴 간격 (보이는 탭에서만) */
const frameGaps: { at: number; ms: number }[] = [];
let frameLast = 0;
let frameOn = false;
/** 이 판 전체: 34ms 넘은 화면 수 · 가장 긴 간격 (판이 바뀌면 0) */
const frameRun = { slow: 0, max: 0 };
let frameRunOf: unknown = null;
function frameLoop(t: number) {
  if (document.hidden) frameLast = 0; // 숨긴 동안은 재지 않는다 (다시 보일 때 그 시간을 한 장으로 세지 않게)
  else {
    if (frameLast) { const ms = t - frameLast; if (ms > 34) { frameGaps.push({ at: t, ms }); frameRun.slow++; frameRun.max = Math.max(frameRun.max, ms); } }
    frameLast = t;
  }
  requestAnimationFrame(frameLoop);
}
function frameStats() {
  if (!frameOn) { frameOn = true; requestAnimationFrame(frameLoop); }
  const now = performance.now();
  while (frameGaps.length && now - frameGaps[0].at > 8000) frameGaps.shift();
  return { slow: frameGaps.length, max: Math.round(frameGaps.reduce((m, g) => Math.max(m, g.ms), 0)) };
}

/** 진단 기록 요약에 넣는 판 숫자 (2초마다, net/diag.ts) */
function duoProbe(duo: DuoGame): Record<string, unknown> {
  const c = current;
  if (!c || c.duo !== duo) return {};
  const fs = frameStats();
  const o: Record<string, unknown> = { tick: c.run.n, ps: c.run.paused ? 1 : 0, fs: fs.slow, fmax: fs.max, rd: c.run.s.round };
  const g = duo.guest;
  if (g) Object.assign(o, { vn: g.view.n, skip: g.skips, back: g.backs, desync: g.desyncs, dly: Math.round(g.track.delay * 10) / 10, lag: Math.round(g.track.lag * 10) / 10, stall: g.track.stalls, pmax: Math.round(g.predictMax * 10) / 10 });
  if (duo.host) Object.assign(o, { q: duo.host.queue.size, drain: duo.host.queue.drained });
  return o;
}

/** 판 도중 끊김 · 숨긴 탭 살피기 (0.4초마다) */
function watchDuo() {
  const cur = current;
  const duo = cur?.duo;
  if (!cur || !duo || cur.ended) return;
  const room = duo.room;
  const other = duo.ids[1 - duo.me];
  const here = !!room?.mates.some((m) => m.id === other);
  // 숨긴 탭: Phaser 가 멈추므로 여기서 판을 계속 돌린다 (방장: 손님 화면이 멈추지 않게 · 손님: 방장이 '끊겼다'고 보지 않게)
  if (document.hidden && !cur.run.paused) play()?.pump();
  const fs = frameStats();
  if (frameRunOf !== cur.run) { frameRunOf = cur.run; frameRun.slow = 0; frameRun.max = 0; }
  const g = duo.guest;
  const pm = g ? ` 예측=${g.ahead}틱/${g.predictMs.toFixed(1)}ms(판최대 ${g.predictMax.toFixed(1)}) 건너뜀=${g.skips} 뒤로=${g.backs}` : '';
  if (g) { diag.peak('pred', g.predictMs); diag.peak('ahead', g.ahead); g.predictMs = 0; }
  diag.peak('heard', (duo.host ?? duo.guest)?.lastHeard() ?? -1);
  if (duo.host) diag.peak('q', duo.host.queue.size);
  if (!here) diag.peak('gone', 1);
  const hq = duo.host ? ` 손님줄=${duo.host.queue.size} 줄임=${duo.host.queue.drained}` : '';
  debugLine(`${duo.role} 끊긴화면 8초=${fs.slow}/${fs.max}ms 판전체=${frameRun.slow}/${Math.round(frameRun.max)}ms${pm}${hq} here=${here} p2p=${room?.direct ?? '-'} fast=${room?.fast() ?? '-'} heard=${Math.round((duo.host ?? duo.guest)?.lastHeard() ?? -1)}ms n=${cur.run.n} paused=${cur.run.paused}${duo.guest ? ` 1P늦춤=${duo.guest.track.delay.toFixed(1)}/${duo.guest.track.lag.toFixed(1)}틱 멈춤=${duo.guest.track.stalls} 다시맞춤=${duo.guest.desyncs}` : ''}`);
  if (duo.role === 'host') {
    if (duo.lost) { if (cur.run.paused) duo.host!.hold(); return; }
    // 손님 Realtime 이 잠깐 다시 이어지는 동안 Presence 에서 빠져도, 소식(입력)이 오고 있으면 4초는 기다린다 (손님 쪽과 같은 여유)
    const quiet = duo.host!.lastHeard();
    if ((!here && quiet > 4000) || quiet > 12_000) { debugEvent(`손님 끊김 판정 here=${here} 조용=${Math.round(quiet)}ms`); diag.ev('judge', { who: 'guest', here, quiet: Math.round(quiet) }); partnerLost('친구와 연결이 끊겼어요'); }
  } else if (duo.role === 'guest') {
    const quiet = duo.guest!.lastHeard();
    $('netwait').classList.toggle('hidden', quiet < 2500);
    if ((!here && quiet > 4000) || quiet > 15_000) { debugEvent(`방장 끊김 판정 here=${here} 조용=${Math.round(quiet)}ms`); diag.ev('judge', { who: 'host', here, quiet: Math.round(quiet) }); hostLost(); }
  }
}

/** 방장: 손님이 끊겼다 → 혼자 계속 / 끝내기 */
function partnerLost(why: string) {
  debugEvent(`partnerLost: ${why}`);
  diag.ev('lost', { why });
  void diag.flush('lost');
  const cur = current;
  const duo = cur?.duo;
  if (!cur || !duo?.host) return;
  duo.lost = true;
  cur.run.paused = true;
  duo.host.flush();
  input.clear();
  popup(`
    <h3>${why}</h3>
    <p class="msg">혼자 계속할까요, 여기서 끝낼까요?<br><small>친구 캐릭터는 가만히 서 있어요 · 점수와 해피코인은 둘 다 받아요</small></p>
    <div class="btns"><button class="btn danger" id="end" type="button">끝내기</button><button class="btn primary" id="cont" type="button">혼자 계속 ▶</button></div>`, (el) => {
    el.querySelector('#cont')!.addEventListener('click', () => {
      closePop();
      if (current !== cur || cur.ended) return;
      duo.host!.drop();
      diag.ev('drop');
      duo.room?.send({ t: 'drop', r: cur.id });
      cur.run.paused = false;
    });
    el.querySelector('#end')!.addEventListener('click', () => { closePop(); if (current === cur) { cur.quit = true; void endRun('quit', cur.run.s); } });
  });
}

/** 손님: 방장과 끊겼다 → 판은 방장 기기에서만 이어질 수 있다 */
function hostLost() {
  const cur = current;
  if (!cur?.duo || cur.ended) return;
  guestLeave('방장과 연결이 끊겼어요');
}

/** 손님이 판에서 빠진다 (나가기 · 끊김 · 빠짐) */
function guestLeave(why: string) {
  debugEvent(`guestLeave: ${why}`);
  diag.ev('lost', { why });
  void diag.flush('lost');
  const cur = current;
  const duo = cur?.duo;
  if (!cur || !duo || cur.ended) return;
  cur.ended = true;
  input.enabled = false;
  duo.room?.send({ t: 'leave', r: cur.id, from: duo.ids[duo.me] });
  stopDuoGame(duo);
  duoUi?.ended();
  bgm('lose');
  popup(`
    <h3>${esc(why)}</h3>
    <p class="msg">판은 방장 기기가 이어 가요. 판이 끝나면 해피코인은 함께 받아요.</p>
    <button class="btn primary" id="ok" type="button">대기실로</button>`, (el) => el.querySelector('#ok')!.addEventListener('click', () => {
    closePop();
    leaveResult();
    if (duoUi?.inRoom) duoUi.back(); else void duoUi?.open();
  }));
}

/** 판 통신을 멈춘다 (방 메시지 구독은 결과 화면의 기록 'rec' 때문에 leaveResult 까지 둔다) */
function stopDuoGame(duo: DuoGame) {
  clearInterval(duo.timer);
  diag.setProbe('game', null);
  duo.room?.setPlaying(null);
  duo.host?.dispose();
  duo.guest?.dispose();
  if (duo.guest) duo.guest.sending = false;
  $('netwait').classList.add('hidden');
  $('chips').classList.add('hidden');
}

// ---------------- 결과 ----------------
/** 지금 보이는 혼자 하기 결과 화면의 번호 (showResult 마다 하나씩 올린다) */
let resultToken = 0;
/** 결과 점수가 0 에서 올라간다 (화면 글자만) */
function countUp(el: HTMLElement | null, to: number, ms = 900) {
  if (!el || to <= 0 || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
  const t0 = performance.now() + 200;
  const step = (now: number) => {
    if (!el.isConnected) return;
    const k = Math.max(0, Math.min(1, (now - t0) / ms));
    el.textContent = Math.round(to * (1 - (1 - k) * (1 - k))).toLocaleString();
    if (k < 1) requestAnimationFrame(step);
  };
  step(t0 - 200);
}

function showResult(kind: 'over' | 'ending' | 'quit', s: GameState, sending: Promise<void>) {
  const cur = current!;
  restLoop(); // 혼자 하는 판의 결과 창: 뒤의 판은 더 그리지 않는다

  const p = s.players[0];
  const head = kind === 'ending' ? '🎉 엔딩!' : kind === 'quit' ? '판을 마쳤어요' : '게임 오버';
  const cleared = s.regionsCleared;
  const m = setMenu(`
    ${topbar('title')}
    <div class="result">
      <div class="res-card panel">
        <div class="head ${kind}">${head}</div>
        <img class="hero" src="${full(cur.characters[0])}" alt="">
        <div class="score"><span id="resScore">${p.score.toLocaleString()}</span><small>점</small></div>
        <div class="line">라운드 ${s.round} · ${regionName(Math.ceil(s.round / 8))}</div>
        ${kind === 'ending' ? '<div class="line pink">96라운드를 모두 깼어요! 요괴 왕을 물리쳤어요</div>' : ''}
        ${kind === 'over' ? `<div class="line tip">${s.round <= FREE_LIFE_ROUNDS ? '1지역에서도 저승사자에게 잡히면 목숨이 줄어요 · ' : '요괴 · 탄 · 저승사자에 닿으면 목숨이 줄어요 · '}요괴는 거품에 가둔 뒤 몸으로 닿아 터뜨려요</div>` : ''}
        ${nextGoal(s)}
      </div>
      <div class="res-side">
        <div class="panel res-rec" id="rec"><div class="sending">기록을 보내는 중…</div></div>
        <div class="panel res-mis" id="resMis"></div>
        ${unlockBox(cleared)}
        <div class="btns">
          <button class="btn primary" id="again" type="button">다시 하기 ▶</button>
          <button class="btn" id="home" type="button">처음으로</button>
          <button class="btn" id="rank2" type="button">🏆</button>
        </div>
      </div>
    </div>`, 'resultv');
  countUp(m.querySelector<HTMLElement>('#resScore'), p.score);
  m.querySelector('[data-back]')!.addEventListener('click', () => { leaveResult(); showTitle(); });
  // 다시 하기 = 같은 캐릭터로 바로 새 판 (한 번 터치 — 캐릭터를 바꾸려면 '처음으로')
  m.querySelector('#again')!.addEventListener('click', (ev) => {
    const b = ev.currentTarget as HTMLButtonElement;
    if (b.disabled) return;
    enterLandscape();
    sfx('click');
    const ch = isOpen(cur.characters[0]) ? cur.characters[0] : 'rat';
    b.disabled = true;
    b.textContent = '여는 중…';
    leaveResult();
    pick = ch;
    void startRun(ch, region).finally(() => { b.disabled = false; b.textContent = '다시 하기 ▶'; });
  });
  m.querySelector('#home')!.addEventListener('click', () => { leaveResult(); showTitle(); });
  m.querySelector('#rank2')!.addEventListener('click', (ev) => { sfx('click'); void openRankFrom(ev.currentTarget as HTMLElement); });
  // 결과 화면마다 번호: '다시 하기'로 새 판이 바로 시작되므로, 늦게 온 앞 판의 기록이 새 판 결과 화면에 그려지지 않게
  const token = ++resultToken;
  const rec = () => (token === resultToken ? m.querySelector('#rec') as HTMLElement | null : null);
  const fill = () => {
    const el = rec();
    if (!el) return;
    const snd = cur.sender;
    if (snd?.finished) {
      const r = snd.last?.players[0];
      const newBest = r ? r.best > cur.bestBefore && r.best === p.score : false;
      el.innerHTML = `
        ${newBest ? '<div class="new">🏅 최고 기록!</div>' : ''}
        <div class="row"><span>최고 점수</span><b>${(r?.best ?? Math.max(p.score, cur.bestBefore)).toLocaleString()}</b></div>
        <div class="row"><span>혼자 랭킹</span><b>${r?.rank ? `${r.rank}위` : '-'}</b></div>
        <div class="row"><span>해피코인</span><b>${r?.gotCoin ? '+1 🪙' : '다음 판에 받아요'}</b></div>`;
      if (r?.gotCoin) sfx('coin');
      if (newBest) sfx('newRecord');
      const mb = m.querySelector('#resMis') as HTMLElement | null;
      if (mb) mb.innerHTML = resultMissionsHtml(snd.last?.missions ?? null);
      void refreshInfo();
    } else senderTrouble(el, snd, fill);
  };
  void sending.then(fill);
}

/** 결과 창 '다음 목표': 아직 안 깬 가장 앞 지역과 깨면 얻는 것 (한 판 더 할 이유) */
function nextGoal(s: GameState) {
  const n = REGIONS.findIndex((_, i) => !info.cleared.includes(i + 1)) + 1;
  if (n < 1) return '';
  const id = REGION_CHAR[n - 1];
  const prize = n === 1 ? "칭호 '쥐 대장'" : `${CHAR_INFO[id].nick}(${CHAR_INFO[id].name}) 열림`;
  const left = n === Math.ceil(s.round / 8) && s.round % 8 !== 0 ? ` · 대장까지 ${n * 8 - s.round}라운드` : '';
  return `<div class="line goal">🎯 다음 목표: ${n}지역 · ${REGIONS[n - 1].name} 깨기 → ${prize}${left}</div>`;
}

function unlockBox(cleared: number[]) {
  if (!cleared.length) return '';
  const unlocked = cleared.filter((n) => n > 1).map((n) => REGION_CHAR[n - 1]);
  return `<div class="panel res-unlock"><b>이번 판에 깬 지역</b><div class="chips">${cleared.map((n) => `<span class="chip">${n}지역</span>`).join('')}</div>
    ${unlocked.length ? `<div class="faces">${unlocked.map((id) => `<img src="${face(id)}" alt="" title="${CHAR_INFO[id].nick}">`).join('')}<span>새 친구!</span></div>` : ''}
    ${cleared.includes(1) ? "<div class=\"small\">칭호 '쥐 대장'</div>" : ''}</div>`;
}

function senderTrouble(el: HTMLElement, snd: ChunkSender | null, fill: () => void) {
  if (snd?.dead) {
    el.innerHTML = `<div class="err">기록을 보내지 못했어요<br><small>${esc(reasonText(snd.dead))}</small></div>`;
  } else if (snd?.stalled) {
    el.innerHTML = `<div class="err">인터넷이 끊겨서 기록을 보내지 못했어요</div><button class="btn sm" id="resend" type="button">다시 보내기</button>`;
    el.querySelector('#resend')!.addEventListener('click', () => {
      el.innerHTML = '<div class="sending">기록을 보내는 중…</div>';
      void snd.retry().then(fill);
    });
  }
}

/** 둘이 하기 결과: 두 사람 점수 · 팀 합 · 진짜 엔딩 */
function showDuoResult(kind: 'over' | 'ending' | 'quit', s: GameState, sending: Promise<void>) {
  const cur = current!;
  const duo = cur.duo!;
  const trueEnd = kind === 'ending' && s.ending === 'true';
  const head = trueEnd ? '🌟 진짜 엔딩!' : kind === 'ending' ? '🎉 엔딩!' : kind === 'quit' ? '판을 마쳤어요' : '게임 오버';
  const total = s.players.reduce((a, p) => a + p.score, 0);
  const who = (i: number) => `
    <div class="duo-p ${i === duo.me ? 'me' : ''}">
      <img src="${full(known(duo.chars[i], CHAR_IDS, 'rat'))}" alt="">
      <div class="nm" data-nobrand>${esc(duo.names[i] ?? '')}</div>
      <div class="sc">${s.players[i].score.toLocaleString()}</div>
    </div>`;
  const m = setMenu(`
    ${topbar('title')}
    <div class="result">
      <div class="res-card panel ${trueEnd ? 'true-end' : ''}">
        <div class="head ${kind}">${head}</div>
        <div class="duo-ps">${who(0)}<span class="plus">＋</span>${who(1)}</div>
        <div class="score"><span id="resScore">${total.toLocaleString()}</span><small>점 (둘이 합)</small></div>
        <div class="line">라운드 ${s.round} · ${regionName(Math.ceil(s.round / 8))}</div>
        ${trueEnd ? '<div class="line pink">둘이 함께 96라운드를 모두 깼어요!<br>요괴 왕이 사라지고 십이지 마을에 다시 아침이 와요</div>'
          : kind === 'ending' ? '<div class="line pink">96라운드를 모두 깼어요! 둘이 끝까지 함께 깨면 진짜 엔딩을 볼 수 있어요</div>' : ''}
      </div>
      <div class="res-side">
        <div class="panel res-rec" id="rec"><div class="sending">${duo.role === 'guest' ? '방장 기기가 기록을 보내는 중…' : '기록을 보내는 중…'}</div></div>
        <div class="panel res-mis" id="resMis"></div>
        ${unlockBox(s.regionsCleared)}
        <div class="btns">
          <button class="btn primary" id="again" type="button">다시 하기 ▶</button>
          <button class="btn" id="home" type="button">${duo.role === 'bot' ? '처음으로' : '나가기'}</button>
          <button class="btn" id="rank2" type="button">🏆</button>
        </div>
        ${duo.role === 'bot' ? '' : '<div class="small-note">다시 하기: 둘 다 누르면 같은 방에서 바로 시작해요</div>'}
      </div>
    </div>`, 'resultv');
  countUp(m.querySelector<HTMLElement>('#resScore'), total);
  const goBack = () => { leaveResult(); if (duo.role === 'bot') showTitle(); else void duoUi?.leave(); };
  m.querySelector('[data-back]')!.addEventListener('click', goBack);
  m.querySelector('#home')!.addEventListener('click', goBack);
  m.querySelector('#again')!.addEventListener('click', () => {
    leaveResult();
    if (duo.role === 'bot') showSelect('bot');
    else duoUi?.back(true);
  });
  m.querySelector('#rank2')!.addEventListener('click', (ev) => { sfx('click'); void openRankFrom(ev.currentTarget as HTMLElement); });
  const fill = () => {
    const el = m.querySelector('#rec') as HTMLElement | null;
    if (!el || current !== cur) return;
    if (duo.role === 'guest' && !duo.rec) return;
    if (duo.role !== 'guest' && !cur.sender?.finished) { senderTrouble(el, cur.sender, fill); return; }
    const rec = duo.role === 'guest' ? duo.rec! : { ok: true, players: cur.sender!.last?.players ?? [], duoRank: cur.sender!.last?.duoRank ?? null };
    // 방장: 처음에는 못 보냈다가 '다시 보내기'로 보냈으면 손님에게도 다시 알린다 (손님 화면이 '못 보냈어요'에 멈추지 않게)
    if (duo.role === 'host' && duo.rec && !duo.rec.ok) {
      duo.rec = rec;
      duo.room?.send({ t: 'rec', r: cur.id, ...rec });
    }
    if (!rec.ok) { el.innerHTML = `<div class="err">기록을 보내지 못했어요<br><small>${esc(rec.why ?? '')}</small></div>`; return; }
    const r = rec.players[duo.me];
    // 손님: rec 는 방장 기기가 보낸 값 — 숫자만 화면에 (문자열이 innerHTML 로 들어가지 않게)
    const best = num(r?.best);
    const duoRank = num(rec.duoRank);
    const newBest = best !== null ? best > cur.bestBefore && best === total : false;
    el.innerHTML = `
      ${newBest ? '<div class="new">🏅 둘이 최고 기록!</div>' : ''}
      <div class="row"><span>둘이 최고 점수</span><b>${(best ?? Math.max(total, cur.bestBefore)).toLocaleString()}</b></div>
      <div class="row"><span>둘이 랭킹</span><b>${duoRank ? `${duoRank}위` : '-'}</b></div>
      <div class="row"><span>해피코인</span><b>${r?.gotCoin ? '+1 🪙' : '다음 판에 받아요'}</b></div>`;
    if (r?.gotCoin) sfx('coin');
    if (newBest) sfx('newRecord');
    // 하루 미션: 방장은 서버 답, 손님은 방장이 보낸 rec 대신 서버에서 내 진행을 다시 읽는다 (서버가 방장 한 번으로 두 사람 모두 더했다)
    const mb = m.querySelector('#resMis') as HTMLElement | null;
    if (duo.role === 'guest') {
      void mis.refresh().then(() => { if (mb && current === cur) mb.innerHTML = resultMissionsHtml(mis.view); });
    } else if (mb) mb.innerHTML = resultMissionsHtml(cur.sender!.last?.missions ?? null);
    void refreshInfo();
  };
  if (duo.role === 'guest') {
    duo.onRec = fill;
    // 판 끝 기록이 오지 않으면 (방장이 끊김) 안내
    window.setTimeout(() => {
      const el = m.querySelector('#rec') as HTMLElement | null;
      if (el && !duo.rec && current === cur) el.innerHTML = '<div class="sending">기록은 방장 기기가 보내요.<br>잠시 뒤 랭킹에서 확인해 주세요</div>';
    }, 30_000);
    void refreshInfo();
  }
  void sending.then(fill);
  if (trueEnd) sfx('newRecord');
}

function leaveResult() {
  const duo = current?.duo;
  duo?.offMsg?.();
  if (duo) duo.offMsg = null;
  current = null;
}

async function refreshInfo() {
  try {
    const [st, owned] = await Promise.all([api.state(), api.local ? Promise.resolve(null) : loadOwnedCharacters(true)]);
    info = st;
    if (owned) catOwned = owned.includes('cat');
    const pill = document.querySelector('.topbar .coin');
    if (pill) pill.textContent = `🪙 ${info.siaCoins.toLocaleString()}`;
  } catch { /* 다음에 */ }
}

// ---------------- 시작 ----------------
function message(html: string) {
  const m = $('menu');
  m.className = 'menu boot';
  m.innerHTML = `<div class="connecting">${html}</div>`;
}

/** 테스트 모드 탭마다 다른 사람 */
function localMe(): { id: string; name: string } {
  let id = '';
  try { id = sessionStorage.getItem('sia:bubble:tab') ?? ''; } catch { /* 이번만 */ }
  if (!id) {
    id = `local-${Math.random().toString(36).slice(2, 8)}`;
    try { sessionStorage.setItem('sia:bubble:tab', id); } catch { /* 이번만 */ }
  }
  return { id, name: `테스트${parseInt(id.slice(-3), 36) % 100}` };
}

/**
 * 글꼴 → Phaser → 그림 불러오기(BootScene). 로그인 · 서버 확인과 동시에 시작한다 — 차례로 하면 서버 왕복이 끝난 뒤에야
 * 그림(캐릭터 시트 · 배경 · 요괴)을 받기 시작해 첫 화면이 그만큼 늦었다.
 */
async function bootGame(): Promise<void> {
  try { await Promise.race([document.fonts.load('28px Jua'), new Promise((r) => setTimeout(r, 1500))]); } catch { /* 기본 글꼴 */ }
  game = new Phaser.Game({
    type: Phaser.AUTO,
    parent: 'game',
    width: GAME_W * RES,
    height: GAME_H * RES,
    backgroundColor: '#4aa8ff',
    scale: { mode: Phaser.Scale.FIT, autoCenter: Phaser.Scale.CENTER_BOTH },
    // 조작은 HTML 버튼 · 키보드(Input) 로만 받는다 (Phaser 손가락 좌표는 쓰지 않는다)
    input: { keyboard: false, mouse: false, touch: false, gamepad: false },
    render: { antialias: true, roundPixels: false },
    scene: [BootScene, TitleScene, PlayScene],
  });
  guardGl(game, { onRestored: () => setTimeout(() => { try { if (!game.loop.running) game.loop.tick(); } catch { /* 이미 치운 화면 */ } }, 0) }); // 그리기가 자는 동안(멈춤 창) 되살아난 그림은 한 장 다시 그린다 · 휴대폰이 백그라운드에서 지운 그림(캔버스 텍스처)을 돌아올 때 되살린다 (shared/gl-guard.js)
  await new Promise<void>((r) => game.events.once('bubble-ready', () => r()));
}

/** 들어가지 못하고 멈출 때(정원 · 연결 실패): 미리 띄운 Phaser(타이틀 장면)를 끈다 — 안내 뒤에서 계속 그리지 않게 */
function stopBoot(booted: Promise<void>) {
  void booted.then(() => { try { game.destroy(true); } catch { /* 이미 없음 */ } }, () => undefined);
}

async function start() {
  const booted = bootGame();
  let channel: ChannelFactory;
  let who: { id: string; name: string };
  let early: Promise<{ a: BubbleApi; st: BubbleInfo; owned: string[] | null }> | null = null;
  try {
    if (LOCAL_MODE) {
      api = createLocalApi({ coins: LOCAL_COINS, locked: LOCAL_LOCKED, seed: LOCAL_SEED });
      who = localMe();
      channel = (name, key) => new LocalChannel(name, key, LOCAL_LAG);
      setupDiag({ local: true });
    } else {
      const auth = await loadAuth();
      me = await auth.requireLogin();
      auth.onSignedOut(() => location.replace(auth.loginUrl()));
      // 진행 · 산 캐릭터는 접속 인원 채널에 들어가는 동안(구독 + 0.9초 기다림) 같이 받아 둔다 (읽기만 하는 요청이라 정원이 차서 못 들어가도 괜찮다)
      const sbInfo = worldSupabaseInfo();
      early = sbInfo.then(({ sb }) => {
        const a = createSupabaseApi(sb);
        return Promise.all([a.state(), loadOwnedCharacters(true)]).then(([st, owned]) => ({ a, st, owned }));
      });
      early.catch(() => {}); // 정원이 차서 그만둘 때 처리 안 된 실패로 남지 않게
      const lobby = await enterLobby(me);
      if (lobby?.full) {
        void lobby.leave();
        message(`지금은 시아보글에 사람이 너무 많아요.<br/>잠시 뒤 다시 와 주세요.<br/><br/><a class="btn" href="${worldHome()}">🌏 HAPPY WORLD로</a>`);
        stopBoot(booted);
        return;
      }
      const { sb, url, key } = await sbInfo;
      setupDiag({ local: false, sb, url, key });
      who = { id: me.userId, name: me.nickname };
      channel = (name, key) => new SupaChannel(sb, name, key);
    }
    let st: BubbleInfo, owned: string[] | null;
    if (early) { const e = await early; api = e.a; st = e.st; owned = e.owned; } else { st = await api.state(); owned = null; }
    info = st;
    // 언제나 1지역부터 (2026-12-02). &region= 은 테스트 모드에서만
    region = LOCAL_MODE ? Math.min(LOCAL_REGION ?? 1, info.unlockedRegion) : 1;
    if (!api.local) catOwned = !!owned?.includes('cat');
  } catch (e) {
    message(`HAPPY WORLD에 연결하지 못했어요.<br/>${e instanceof ApiError ? esc(reasonText(e)) : '인터넷 연결을 확인하고 다시 시도해 주세요.'}<br/><br/>
      <button class="btn primary" id="retry" type="button">다시 시도</button> <a class="btn" href="${worldHome()}">🌏 HAPPY WORLD로</a>`);
    document.getElementById('retry')?.addEventListener('click', () => location.reload());
    stopBoot(booted);
    return;
  }
  duoUi = createDuoUi({
    me: who, api, channel, info: () => info, isOpen, pick: () => pick, setPick: (id) => { pick = id; }, setMenu, topbar, sfx,
    showTitle: () => { showTitle(); }, lockedInfo, beginGame: beginDuo, enterLandscape, jump: LOCAL_MODE ? LOCAL_ROUND : null, startRegion: LOCAL_MODE ? (LOCAL_REGION ?? 1) : 1,
  });
  await booted;
  // 화면을 돌리거나 전체 화면 · 주소창이 바뀔 때 캔버스를 다시 맞춘다 (ui/dpr.ts keepFit)
  keepFit(game);
  (window as unknown as { __bubble?: unknown }).__bubble = LOCAL_MODE ? {
    get state() { return current?.run.s ?? null; }, get sender() { return current?.sender ?? null; }, get duo() { return current?.duo ?? null; },
  } : undefined;
  // 초대 링크(?room=코드): 바로 그 방으로 (주소에서는 지운다 — 새로 고침해도 다시 들어가지 않게)
  if (ROOM_PARAM) {
    const u = new URL(location.href);
    u.searchParams.delete('room');
    history.replaceState(null, '', u.href);
    void duoUi.openCode(ROOM_PARAM);
    return;
  }
  showTitle();
}

void start();
