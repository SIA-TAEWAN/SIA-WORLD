// 시아에이스: 타이틀 → 기체·난이도 고르기 → 스테이지 → 정산 → (다음 스테이지 | 타이틀).
// 모드 4개: 아케이드(1~12 · 이어하기 1회) · 스테이지 연습 · 보스 러시 · 끝없는 모드.
// HAPPY WORLD 연동 (121_ace.sql · 180_ace_verify.sql): 통합 로그인 · 진행(해금)과 최고 기록은 서버 · 판마다 해피코인 +1 · 고양이호는 해피코인 80개 · 랭킹은 공용 랭킹 창.
// 📅 오늘의 도전 (끝없는 모드 · 보통 · 그날의 기체 · 그날 모두 같은 씨앗, 기록은 오늘의 도전 순위에만) · 🎯 하루 미션 (20261208033418_ace_daily_missions.sql).
// 서버 판(아케이드 · 보스 러시 · 끝없는 모드)은 서버가 고른 씨앗으로 시작하고, 스텝마다 넣은 입력을 기록해 조각으로 보낸다 (ace-finish 가 다시 돌려 점수를 센다).
// 개발용: ?local=1 (로그인 없이 이 기기에만), &all=1 (모두 열림), ?stage=n, ?at=초, ?power=4, ?fps=1, ?stress=1, ?canvas=1, ?proto=1
// 시험 페이지(아티팩트)는 window.ACE_ALL = true: 로그인 없이 이 기기에만, 모두 열림.
import './style.css';
import './menu.css';
import Phaser from 'phaser';
import { BONUS, DIFFICULTY, H, W, type Difficulty, type Sim, type SimEvent } from './game/sim';
import { PROTO, type StageDef } from './data/waves';
import { ENDLESS_STAGE, RUSH_STAGE, STAGES } from './data/stages';
import { SHIPS, SHIP_ORDER, type ShipId } from './data/ships';
import { RUSH } from './data/bosses';
import { LAST_STAGE, MODES, PLAY_DIFFICULTIES, loadProgress, recordClear, saveProgress, shipOpen, unlockedBy } from './game/progress';
import { StageScene, shared, type HudState, type PlaybackHooks } from './scenes/StageScene';
import { Playback, checkReplay, type ReplaySource } from './game/playback';
import { ApiError, LIMITS, getApi, type AceApi, type ChunkAnswer, type DailyToday, type ReplayRow, type ReplayRun, type ServerMode } from './net/api';
import { createMissionWatch, kstDay, missionView, rowText, type MissionRow } from '../../../supabase/functions/_shared/missions.ts';
import { DAILY_DIFFICULTY, DAILY_MODE, MISSIONS, dailyShip } from '../../../supabase/functions/_shared/ace/missions.ts';
import { createMissionStore, missionsHtml, renderHomeMissions } from '../../../shared/missions-ui.js';
import { ChunkSender } from './net/chunks';
import { ACE_RULES, LogWriter, simOptions, type RunInfo, type RunResult } from '../../../supabase/functions/_shared/ace/replay.ts';
import { LOCAL_MODE } from './net/local';
import { COLOR, css } from './theme';
import { mountSeason } from '../../../shared/season.js';
/** 계절 꾸미기: 메뉴 화면에만 계절 것(눈 · 꽃잎 · 비눗방울 · 단풍)이 내린다 (싸우는 중에는 적 탄과 헷갈리지 않게 끈다) */
/** 끄면 캔버스를 숨기고 그리기도 건너뛴다 (when — 숨긴 캔버스에 매 프레임 그리지 않게) */
let menuOn = true;
mountSeason({ zIndex: 3, density: 0.8, when: () => menuOn });
const menuSnow = (on: boolean) => { menuOn = on; };
import { dailyOn, enterLobby, loadAuth, loadCharacters, loadSound, openWorldRanking, worldHome, type SoundModule, type WorldUser } from './net/world';
import { fixStaleTouches } from '../../../shared/phaser-touch.js';

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const params = new URLSearchParams(location.search);
const TEST_PAGE = (window as unknown as { ACE_ALL?: boolean }).ACE_ALL === true;
const OFFLINE = LOCAL_MODE || TEST_PAGE;
let ALL = TEST_PAGE || (LOCAL_MODE && params.get('all') === '1');
const PROTO_MODE = params.get('proto') === '1';
const progress = loadProgress();
let api: AceApi;
let me: WorldUser | null = null;
let siaCoins = 0;

type Mode = 'arcade' | 'practice' | 'rush' | 'endless';
/** 이번 판. rankScore = 랭킹에 올릴 점수 (아케이드 이어하기 전 점수, 화면 표시용 — 서버는 다시 돌려 센다).
 *  id = 서버 판 번호 (연습은 없음), info = 서버 판 설정 (씨앗), sender = 입력 기록 조각 보내기 */
const run = { mode: 'arcade' as Mode, stage: 1, rankScore: 0, continued: false, id: '' as string, info: null as RunInfo | null, sender: null as ChunkSender | null,
  /** 오늘의 도전 판이면 그날 'YYYY-MM-DD' */
  day: '',
  /** 하루 미션 판 중 알림용: 끝난 아케이드 스테이지들의 격추 · 보스 · 스텝 · 깬 수 */
  acc: { kills: 0, bosses: 0, frames: 0, clears: 0 } };
/** 오늘의 도전 메뉴 카드 (서버에서 못 받으면 null — 기체는 날짜로 계산) */
let dailyInfo: DailyToday | null = null;
/** 다시 볼 판 하나: 설정 · 규칙 판본 · 입력 기록 조각 · 저장된 결과 (+ 오늘의 도전 판이면 그날) */
type ReplayTake = ReplaySource & { day: string };
/** 다시 보기용: 이번 서버 판에서 보낸 입력 기록 조각을 (보내는 글자 그대로) 메모리에만 모아 둔다 — 어디에도 저장하지 않는다 */
let tape: { info: RunInfo; chunks: string[]; ticks: number } | null = null;
/** 방금 끝난 서버 판 (결과 창의 [🎬 다시 보기]). 새 판을 시작하거나 타이틀로 가면 버린다 */
let lastRun: ReplayTake | null = null;

const LOCK = '<svg class="lock" viewBox="0 0 24 24"><rect x="5" y="10" width="14" height="10" rx="2" fill="currentColor"/><path d="M8 10V7a4 4 0 0 1 8 0v3" fill="none" stroke="currentColor" stroke-width="2.5"/></svg>';
const face = (id: string) => shared(`images/zodiac/face/${id}.webp`);
const full = (id: string) => shared(`images/zodiac/full/${id}.webp`);
const shipArt = (id: string) => new URL(`art/ship-${id}.webp`, location.href).href;
const floorArt = (f: string) => new URL(`art/${f}.webp`, location.href).href;
const REASON: Record<string, string> = {
  'locked mode': '아직 열리지 않은 모드예요', 'locked ship': '아직 열리지 않은 기체예요', 'locked character': '고양이호는 해피코인으로 먼저 열어야 해요',
  'bad ship': '탈 수 없는 기체예요', 'bad stage': '그 스테이지는 할 수 없어요', 'too fast': '기록이 너무 빨라서 받지 않았어요',
  'bad score': '기록이 이상해서 받지 않았어요', 'bad run': '이 판은 이미 끝났어요', 'no run': '이 판은 이미 끝났어요', 'need login': '로그인이 필요해요', 'game closed': '지금은 닫혀 있는 게임이에요',
  'bad log': '기록을 확인하지 못했어요', 'too long': '기록을 확인하지 못했어요', 'bad result': '기록을 확인하지 못했어요',
  'too late': '너무 오래된 판이에요', 'already finished': '이 판은 이미 끝났어요', 'stale seq': '다른 곳에서 이어 보낸 판이에요',
  'old rules': '새 버전이 있어요 · 새로 고쳐 주세요',
};
const reasonText = (e: unknown) => (e instanceof ApiError ? REASON[e.message] ?? e.message : '서버에 연결하지 못했어요');

const app = $('app');
app.innerHTML = `
  <div class="hud hidden" id="hud">
    <div class="hud-top">
      <button class="btn iconbtn" id="pauseBtn" type="button" aria-label="멈춤">II</button>
      <span class="chip" id="stageChip"></span>
      <span class="chip wind hidden" id="windChip"></span>
      <span class="sp"></span>
      <span class="chip score" id="score">0</span>
    </div>
    <div class="panel bossbar hidden" id="bossbar">
      <div class="nm"><span id="bossName"></span><em id="bossTime"></em></div>
      <div class="gauge"><i id="bossHp"></i></div>
      <div class="ph" id="bossPh"></div>
    </div>
    <div class="cutin hidden" id="cutin"></div>
    <div class="hud-bot">
      <span class="chip"><img id="lifeFace" alt="">×<b id="lives">3</b></span>
      <span class="chip"><i class="mini p">P</i><b id="power">1</b></span>
      <span class="chip coin" id="coinChip"><i class="mini c"></i>×<b id="coin">0</b><small id="coinNext"></small></span>
      <span class="chip fps hidden" id="fps"></span>
    </div>
    <button class="bombbtn" id="bombBtn" type="button" aria-label="폭탄">💣<em id="bombs">2</em></button>
  </div>
  <div class="rp hidden" id="rp">
    <div class="rp-tag" id="rpTag">다시 보기 — 기록되지 않아요</div>
    <div class="rp-bar">
      <button class="btn sm" id="rpPause" type="button" aria-label="멈춤">⏸</button>
      <button class="btn sm" id="rpSpeed" type="button" aria-label="빠르기">1×</button>
      <button class="btn sm" id="rpNext" type="button">다음 스테이지로</button>
      <button class="btn sm" id="rpExit" type="button">나가기</button>
    </div>
  </div>
  <div class="weather hidden" id="weather"></div>
  <div class="coach hidden" id="coach">
    <div class="panel coach-card">
      <b>이렇게 해요</b>
      <div><span class="key">👆</span>화면 아무 데나 손가락을 대고 끌면 기체가 따라 움직여요</div>
      <div><span class="key">🔫</span>총은 저절로 쏴요. 움직이기만 하면 돼요</div>
      <div><span class="key">🔴</span>빨간 탄이나 적에 닿으면 목숨이 줄어요</div>
      <div><span class="key">💣</span><span>위험할 땐 <b data-bomb-where>왼쪽 아래</b> 폭탄! 탄이 모두 사라져요</span></div>
      <button class="btn primary" id="coachGo" type="button">시작 ▶</button>
      <small>화면 아무 데나 눌러도 시작해요</small>
    </div>
    <i class="coach-finger" aria-hidden="true">👆</i>
    <i class="coach-bomb" aria-hidden="true">💣 위험하면 여기!</i>
  </div>
  <div class="menu" id="menu"><div class="loading">불러오는 중…</div></div>
  <div class="overlay hidden" id="overlay"><div class="panel pop" id="pop"></div></div>
  <div class="overlay hidden" id="rpEnd"><div class="panel pop">
    <h3>다시 보기 끝</h3>
    <div class="chap" id="rpEndNote"></div>
    <div class="row"><button class="btn primary" id="rpAgain" type="button">한 번 더</button><button class="btn" id="rpLeave" type="button">나가기</button></div>
  </div></div>
  <div class="toast" id="toast"></div>`;

// 메뉴 화면은 9:16 판 밖 위아래 여백까지 쓴다 (판보다 키 큰 폰에서 알약 줄 · 미션 카드가 잘리지 않게, menu.css).
// 판 위 · 아래 여백을 재서 --gap-t · --gap-b 로 넘긴다
const menuGaps = () => {
  const st = $('stage'), r = st.getBoundingClientRect();
  st.style.setProperty('--gap-t', Math.max(0, Math.round(r.top)) + 'px');
  st.style.setProperty('--gap-b', Math.max(0, Math.round(innerHeight - r.bottom)) + 'px');
};
menuGaps(); window.addEventListener('resize', menuGaps);

const intro = `<div class="intro">
  <div><span class="key">끌기</span>화면 어디든 드래그해서 움직여요 · 사격은 자동</div>
  <div><span class="key">꾹</span>손가락을 대고 있으면 아래 게이지가 차요. 1칸 이상에서 떼면 차지샷</div>
  <div><span class="key">💣</span><span><b data-bomb-where>왼쪽 아래</b> 버튼 · 적 탄을 모두 지우고 잠깐 무적 (⚙️ 설정에서 자리 바꾸기)</span></div>
  <div><span class="key">🪙</span>금화를 놓치지 않고 이어 먹으면 100 → 2,000점</div>
  <div><span class="key">PC</span>방향키·WASD 이동 · Shift 눌렀다 떼기 차지 · Space 폭탄 · Esc 멈춤</div>
</div>`;

let scene: StageScene;
let inGame = false;

// ---------------- 소리 (공용 shared/sound.js: 효과음 · 배경음 따로 켜고 끔. 못 불러오면 소리 없이) ----------------
let snd: SoundModule | null = null;
let bgmScene = 'main';
function sfx(name: string, o?: { volume?: number; rate?: number }) { try { snd?.play(name, o); } catch { /* 소리는 실패해도 게임은 계속 */ } }
/** 배경음: 타이틀·스테이지 main, 스테이지 보스 boss, 끝나면 win · lose (같은 곡이면 그대로) */
function bgm(scene: string) { bgmScene = scene; try { snd?.playBgm('ace', scene); } catch { /* 배경음은 없어도 게임은 계속 */ } }
// ---------------- 에이스 설정 (⚙️ 설정 창 · 멈춤 창에 같은 줄): 💣 폭탄 버튼 왼쪽/오른쪽 · 📳 진동 ----------------
const BOMB_SIDE_KEY = 'sia:ace:bombSide';
const VIBRATE_KEY = 'sia:ace:vibrate';
const canVibrate = typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function';
function readPref(k: string) { try { return localStorage.getItem(k); } catch { return null; } }
function savePref(k: string, v: string) { try { localStorage.setItem(k, v); } catch { /* 이번만 */ } }
/** 폭탄 버튼 자리 (기본 왼쪽 — 2026-12-13 사용자 요청: 오른손 엄지로 끌면서 왼손 엄지로 누르게) */
let bombSide: 'left' | 'right' = readPref(BOMB_SIDE_KEY) === 'right' ? 'right' : 'left';
let vibrateOn = readPref(VIBRATE_KEY) !== '0';
const bombWhere = () => (bombSide === 'left' ? '왼쪽 아래' : '오른쪽 아래');
function applyBombSide() {
  $('app').classList.toggle('bomb-left', bombSide === 'left');
  document.querySelectorAll<HTMLElement>('[data-bomb-where]').forEach(el => { el.textContent = bombWhere(); });
}
function setBombSide(v: 'left' | 'right') { bombSide = v; savePref(BOMB_SIDE_KEY, v); applyBombSide(); }
function setVibrate(on: boolean) { vibrateOn = on; savePref(VIBRATE_KEY, on ? '1' : '0'); if (on) buzz(30); }
/** 진동 (설정이 켜져 있고 기기가 될 때만) */
function buzz(p: number | number[]) { if (vibrateOn && canVibrate) try { navigator.vibrate(p); } catch { /* 안 되는 기기 */ } }
/** 설정 줄 HTML (공용 ⚙️ 창 · 멈춤 창이 같이 쓴다). cls = 버튼 묶음 클래스 */
function aceRows(row: string, seg: string, on: string) {
  const b = (k: string, v: string, label: string, sel: boolean) => `<button type="button" data-ace="${k}" data-v="${v}" class="${sel ? on : ''}" aria-pressed="${sel}">${label}</button>`;
  return `<div class="${row}" data-ace-row><span>💣 폭탄 버튼</span><div class="${seg}">${b('bomb', 'left', '왼쪽', bombSide === 'left')}${b('bomb', 'right', '오른쪽', bombSide === 'right')}</div></div>`
    + (canVibrate ? `<div class="${row}" data-ace-row><span>📳 진동</span><div class="${seg}">${b('vib', '1', '켜기', vibrateOn)}${b('vib', '0', '끄기', !vibrateOn)}</div></div>` : '');
}
/** 설정 줄 누르기 (on = 고른 버튼 클래스) */
function bindAceRows(root: HTMLElement, on: string) {
  root.querySelectorAll<HTMLButtonElement>('button[data-ace]').forEach(btn => btn.addEventListener('click', e => {
    e.stopPropagation();
    if (btn.dataset.ace === 'bomb') setBombSide(btn.dataset.v === 'right' ? 'right' : 'left');
    else setVibrate(btn.dataset.v === '1');
    const sib = btn.parentElement!.querySelectorAll<HTMLButtonElement>('button');
    sib.forEach(o => { o.classList.toggle(on, o === btn); o.setAttribute('aria-pressed', String(o === btn)); });
    sfx('click');
  }));
}
/** 공용 ⚙️ 설정 창 (shared/sound.js — 배경음 · 효과음) 아래에 에이스 줄을 붙인다. 공용 창은 누를 때마다 다시 그려서 그때마다 다시 붙인다 */
function openSound() {
  try {
    const dim = snd?.openSoundSettings();
    if (!dim) { aceSettingsPopup(); return; }
    const add = () => {
      if (dim.querySelector('[data-ace-row]')) return;
      const close = dim.querySelector('[data-close]');
      if (!close) return;
      close.insertAdjacentHTML('beforebegin', aceRows('sia-snd-row', 'sia-snd-seg', 'sel'));
      bindAceRows(dim, 'sel');
    };
    add();
    const mo = new MutationObserver(() => { if (!dim.isConnected) mo.disconnect(); else add(); });
    mo.observe(dim, { childList: true, subtree: true });
  } catch { aceSettingsPopup(); }
}
/** 소리 모듈을 못 불러왔을 때: 에이스 줄만 있는 작은 창 */
function aceSettingsPopup() {
  if (inGame && !scene.paused) return;
  popup(`<h3>⚙️ 설정</h3><div class="tools">${aceRows('acerow', 'seg two', 'on')}</div><div class="col"><button class="btn primary" id="setClose" type="button">닫기</button></div>`, el => {
    bindAceRows(el, 'on');
    el.querySelector('#setClose')!.addEventListener('click', () => { if (inGame && scene.sim.state === 'play') pauseMenu(); else closePop(); });
  });
}
void loadSound().then(m => { snd = m; bgm(bgmScene); }).catch(() => {});
// 첫 터치 전에는 소리가 나지 않으니, 첫 터치 때 배경음을 다시 건다
window.addEventListener('pointerdown', () => bgm(bgmScene), { once: true });
let stress = params.get('stress') === '1';
let showFps = params.get('fps') === '1';

// ---------------- 공통 ----------------
function popup(html: string, bind?: (el: HTMLElement) => void) {
  $('pop').innerHTML = html;
  $('overlay').classList.remove('hidden');
  applyBombSide();
  bind?.($('pop'));
  // 창 안 단추는 모두 누르는 소리 (따로 소리를 내는 단추는 뺀다)
  $('pop').querySelectorAll<HTMLButtonElement>('button:not(#replay):not([data-ace]):not(.rprow)').forEach(b => b.addEventListener('click', () => sfx('click')));
  // 결과 창의 [🎬 다시 보기] (withReplay): 방금 끝난 판을 처음부터 구경한다
  $('pop').querySelector('#replay')?.addEventListener('click', () => { sfx('click'); if (lastRun) void watchRun(lastRun, 'result'); });
  $('pop').querySelector<HTMLElement>('.btn.primary')?.focus({ preventScroll: true });
}
/** 판 끝 결과 창의 아래 줄: 방금 끝난 서버 판이 있으면 [🎬 다시 보기] 를 other 와 한 줄에 (창이 길어지지 않게), 없으면 other 만 */
const withReplay = (other: string) => (lastRun ? `<div class="row"><button class="btn" id="replay" type="button">🎬 다시 보기</button>${other}</div>` : other);
function closePop() { $('overlay').classList.add('hidden'); }
function toast(msg: string) {
  const t = $('toast'); t.textContent = msg; t.classList.add('on');
  clearTimeout((toast as unknown as { h: number }).h);
  (toast as unknown as { h: number }).h = window.setTimeout(() => t.classList.remove('on'), 2200);
}
let cutinTimer = 0;
function cutin(html: string, cls = '', ms = 1800) {
  const c = $('cutin');
  c.innerHTML = html; c.className = 'cutin ' + cls;
  void c.offsetWidth; c.classList.add('on');
  clearTimeout(cutinTimer);
  cutinTimer = window.setTimeout(() => c.classList.add('hidden'), ms);
}
// ---------------- 🎯 오늘의 미션 (진행 · 보상은 서버 ace_finish_verified → _mission_add('ace')) ----------------
const misText = (m: MissionRow) => rowText(MISSIONS, m);
const mis = createMissionStore({
  fetch: () => api.missions(),
  empty: day => missionView(MISSIONS, day, {}, [], false, 0, 0, []),
  onUpdate: () => renderHomeMissions(document.getElementById('homeMissions'), mis.today(), misText),
});
/** 판 중 알림 (서버 판만 — 연습은 base 가 null 이라 아무것도 안 한다) */
let watch = createMissionWatch(MISSIONS, null, () => {});
/** 지금 판의 미션 통계 (판 끝에야 느는 runs 는 빼고) */
function liveStats() {
  const s = scene.sim, a = run.acc;
  return { kills: a.kills + s.kills, bosses: a.bosses + s.bossKills, clears: a.clears, total: Math.floor(s.score), score: Math.floor(s.score), time: Math.floor((a.frames + s.frame) / 60) };
}

function mmss(sec: number) { const t = Math.floor(sec); return Math.floor(t / 60) + ':' + String(t % 60).padStart(2, '0'); }
function stageName(n: number) { return `${n}. ${STAGES[n - 1].name}`; }
function runLabel() {
  if (run.mode === 'rush') return `보스 러시 ${Math.max(1, scene?.sim?.rushIdx ?? 1)} / ${RUSH.length}`;
  if (run.mode === 'endless') return `${run.day ? '오늘의 도전' : '끝없는 모드'} ${mmss((scene?.sim?.frame ?? 0) / 60)}`;
  return stageName(run.stage);
}

// ---------------- 서버 기록 ----------------
/** 서버 상태를 화면 진행에 맞춘다 (해금 · 최고 기록은 서버가 기준) */
async function syncState() {
  // 오늘의 도전은 화면에서 꺼져 있는 동안(shared/daily.js DAILY_ON) 묻지 않는다. 테스트 모드는 기기에서 바로 나오니 그대로.
  // 산 캐릭터(고양이호)도 같이 묻는다 — 따로 한 번 더 기다리지 않게
  const daily = OFFLINE ? api.dailyToday() : dailyOn().then(on => (on ? api.dailyToday() : null));
  const cats = OFFLINE ? null : loadCharacters().then(c => c.loadOwnedCharacters('ace', true)).catch(() => null);
  const [s, d, m, owned] = await Promise.all([api.state(), daily.catch(() => null), api.missions().catch(() => null), cats]);
  if (d) dailyInfo = d;
  if (m) mis.set(m);
  progress.cleared = s.cleared;
  progress.allClear = s.allClear;
  progress.best = { ...s.best };
  progress.rushBest = s.rushBest;
  progress.endlessBest = s.endlessBest;
  siaCoins = s.siaCoins;
  if (s.admin) ALL = true;
  if (owned) progress.catOwned = owned.includes('cat'); // 못 읽으면 그대로
  saveProgress(progress);
}

/** 조각 답을 화면 진행에 (깬 스테이지 · 해피코인) */
function applyAnswer(r: ChunkAnswer) {
  siaCoins = r.siaCoins;
  if (r.cleared > progress.cleared) progress.cleared = r.cleared;
  if (r.cleared >= LAST_STAGE) progress.allClear = true;
  saveProgress(progress);
}

/** 지금까지 쌓인 입력 기록을 한 조각으로 서버에 (보내기는 뒤에서 · 연습이면 아무것도 안 함) */
function sendPiece() {
  if (replay) return;
  if (!run.id || !run.sender || !scene.rec) return;
  const { log, ticks } = scene.rec.take();
  if (tape) { tape.chunks.push(log); tape.ticks += ticks; }
  void run.sender.push({ log, ticks, final: false });
}

/**
 * 판 끝: 남은 기록을 마지막 조각으로 보내고 (판 번호를 비워서 두 번 보내지 않게) 서버 답을 기다린다.
 * 서버가 끝 조각까지 받았으면 true. 연습이면 false. 못 보냈으면 까닭을 알리고 false
 */
async function endRun(): Promise<ChunkAnswer | null | false> {
  if (replay) return false;
  const sender = run.sender, rec = scene.rec;
  if (!run.id || !sender) return false;
  run.id = ''; run.info = null; run.sender = null; scene.rec = null;
  const { log, ticks } = rec ? rec.take() : { log: '', ticks: 0 };
  // 다시 보기용: 이 판의 기록을 메모리에 남긴다. 맞춰 볼 결과는 이 기기가 아는 스텝 수 · 점수, 서버 답이 오면 서버가 다시 돌린 결과로
  const kept = tape ? (lastRun = { info: tape.info, rules: ACE_RULES, chunks: [...tape.chunks, log], want: { ticks: tape.ticks + ticks, score: Math.floor(scene.sim.score) }, day: run.day }) : null;
  tape = null;
  await sender.push({ log, ticks, final: true });
  if (!sender.finished) {
    if (sender.stalled) await sender.retry();
    if (!sender.finished) { toast('기록을 보내지 못했어요 · ' + reasonText(sender.dead ?? new Error())); return false; }
  }
  // 끝 조각이 닿았는데 답만 잃은 경우('already finished')에는 last 가 없거나 앞 조각의 답이다 → 기록은 남은 것으로 치고 서버 상태만 다시 읽는다
  const r = sender.last;
  if (kept && r?.final && r.result) kept.want = r.result;
  if (r?.final && r.gotCoin) toast(`해피코인 +1 (모두 ${r.siaCoins.toLocaleString()}개)`);
  if (r?.final && r.missions) { mis.set(r.missions); watch.rebase(r.missions); if (r.missions.gained) sfx('coin'); }
  if (r?.final && r.daily && dailyInfo && dailyInfo.day === r.daily.day && !r.daily.late) dailyInfo = { ...dailyInfo, best: r.daily.best, place: r.daily.place, total: r.daily.total };
  await syncState().catch(() => {});
  return r?.final ? r : null;
}

/** 판 끝 답 → 결과 창 줄 (오늘의 도전 순위 · 오늘의 미션) */
function answerHtml(r: ChunkAnswer | null) {
  let out = '';
  const d = r?.daily;
  if (d?.late) out += '<div class="note">그날 오늘의 도전 정산이 끝나 기록되지 않았어요</div>';
  else if (d) out += `<div class="dailyline">📅 오늘의 도전 ${d.improved ? '<em>새 최고!</em> ' : ''}내 최고 <b>${(d.best ?? 0).toLocaleString()}</b>점 · <b>${d.place ?? '-'}</b>위 / ${d.total.toLocaleString()}명</div>`;
  if (r?.missions) out += missionsHtml(r.missions, misText, { compact: true });
  return out;
}

/** 결과 창의 '기록 확인 중…' 줄 번호 (판 끝마다 하나씩 · 앞 판의 늦은 답이 다음 결과 창에 쓰지 않게) */
let noteSeq = 0;
/** 결과 창의 '기록 확인 중…' 줄 (서버 판일 때만 · 바로 앞 finishRun 의 줄) */
const verifyNote = () => `<div class="note" id="verifyNote${noteSeq}">기록 확인 중…</div>`;
/** 판 끝을 보내고 그 판 결과 창의 '기록 확인 중…' 을 바꾼다 */
function finishRun() {
  if (replay) return;
  const id = 'verifyNote' + (++noteSeq);
  const note = (r: ChunkAnswer | null | false) => {
    const el = document.getElementById(id);
    if (!el) return;
    if (r === false) el.remove();
    else el.outerHTML = `<div class="note">기록을 남겼어요</div>${answerHtml(r)}`;
  };
  endRun().then(note, () => note(false));
}
// ---------------- 타이틀 ----------------
/** 화면을 옮길 때마다 올린다 (늦게 온 서버 응답이 옛 화면의 동작을 하지 않게) */
let viewSeq = 0;
function showTitle() {
  viewSeq++;
  inGame = false;
  // 방금 끝난 판의 [🎬 다시 보기] 는 결과 창에서만 (타이틀에서는 [🎬 지난 판 다시 보기] 목록으로)
  tape = null; lastRun = null;
  menuSnow(true);
  closePop();
  $('hud').classList.add('hidden');
  $('weather').className = 'weather hidden';
  $('coach').classList.add('hidden');
  scene?.setPaused(true);
  const open = SHIP_ORDER.filter(id => shipOpen(progress, id, ALL)).length;
  const today = kstDay(Date.now());
  const di = dailyInfo && dailyInfo.day >= today ? dailyInfo : null;
  const dShip = di?.ship ?? dailyShip(today);
  const mode = (ic: string, name: string, sub: string, right: string, ok: boolean, id: string, need: string) => ok
    ? `<button class="mode" type="button" data-mode="${id}"><span class="ic">${ic}</span><span class="tx">${name}<small>${sub}</small></span><span class="rt">${right}</span></button>`
    : `<button class="mode locked" type="button" data-need="${need}"><span class="ic">${LOCK}</span><span class="tx">${name}<small>${need}</small></span></button>`;
  $('menu').className = 'menu title';
  $('menu').innerHTML = `
    <div class="topbar"><a class="back" href="${worldHome()}">← HAPPY WORLD</a><span class="sp"></span><span class="pill coinpill">🪙 ${siaCoins.toLocaleString()}</span><button class="btn sm" id="rankBtn" type="button">🏆 랭킹</button></div>
    <div class="logo">시아에이스</div>
    <div class="sub">요괴 비행단을 막아라!</div>
    <div class="hero">
      <i class="cloud" style="left:4%;top:58%;width:24%;height:9%"></i><i class="cloud" style="right:2%;top:20%;width:20%;height:8%"></i>
      <img class="h-ship" src="${shipArt(progress.ship)}" alt="">
      <img class="h-foe a" src="${new URL('art/enemy-small-forest.webp', location.href).href}" alt=""><img class="h-foe b" src="${new URL('art/enemy-medium-fire.webp', location.href).href}" alt="">
    </div>
    <div class="modes">
      <button class="mode arcade" type="button" data-mode="arcade"><span class="ic">✈️</span><span class="tx">아케이드<small>스테이지 1~${LAST_STAGE} · 이어하기 1회</small></span><span class="rt">최고<b>${progress.best[progress.difficulty].toLocaleString()}</b></span></button>
      <button class="mode daily daily-entry" type="button" data-mode="daily"><span class="ic"><img src="${face(dShip)}" alt=""></span><span class="tx">📅 오늘의 도전<small>${SHIPS[dShip].name} · 끝없는 모드 보통 · 모두 같은 판</small></span><span class="rt">${di?.best != null ? `오늘 최고<b>${di.best.toLocaleString()}</b>${di.place ? `${di.place}위 / ${di.total}명` : ''}` : '하루 1등<b>🪙+50</b>'}</span></button>
      ${mode('🎯', '스테이지 연습', '깬 스테이지를 파워 최대로', `${ALL ? LAST_STAGE : progress.cleared}개 열림`, ALL || MODES.practice(progress), 'practice', '스테이지 1 먼저')}
      ${mode('👹', '보스 러시', `보스 ${RUSH.length}마리 연속 · 목숨 3`, progress.rushBest ? `최단<b>${mmss(progress.rushBest)}</b>` : '', ALL || MODES.bossRush(progress), 'rush', '아케이드 끝까지 먼저')}
      ${mode('♾️', '끝없는 모드', '점점 빨라지는 적 · 목숨 1', progress.endlessBest ? `최장<b>${mmss(progress.endlessBest)}</b>` : '', ALL || MODES.endless(progress), 'endless', '스테이지 6 먼저')}
    </div>
    <div class="pills"><span class="pill">✈️ 기체 ${open} / 13</span><button class="pill rppill" id="replayBtn" type="button">🎬 지난 판 다시 보기</button><button class="pill soundpill" id="soundBtn" type="button" aria-label="소리 설정">⚙️</button></div>
    <div class="panel sia-homemis hidden" id="homeMissions" aria-live="polite"></div>`;
  renderHomeMissions($('homeMissions'), mis.today(), misText);
  bgm('main');
  $('soundBtn').addEventListener('click', openSound);
  $('replayBtn').addEventListener('click', showReplays);
  $('menu').querySelectorAll<HTMLButtonElement>('.mode').forEach(b => b.addEventListener('click', () => {
    sfx('click');
    if (b.dataset.need) { toast(`${b.dataset.need} 깨야 열려요`); return; }
    if (b.dataset.mode === 'daily') { void startDaily(); return; }
    run.mode = b.dataset.mode as Mode;
    showSelect();
  }));
  $('rankBtn').addEventListener('click', async () => {
    if (!me) { toast(OFFLINE ? '시험 판에서는 랭킹을 볼 수 없어요' : '로그인이 필요해요'); return; }
    if (!(await openWorldRanking(me.userId))) toast('랭킹을 불러오지 못했어요');
  });
}

// ---------------- 기체 · 난이도 고르기 ----------------
function showSelect() {
  menuSnow(true);
  $('menu').className = 'menu select';
  let pick: ShipId = shipOpen(progress, progress.ship, ALL) ? progress.ship : 'dragon';
  let diff: Difficulty = progress.difficulty;
  const title = { arcade: '기체 고르기', practice: '연습 기체', rush: '보스 러시', endless: '끝없는 모드' }[run.mode];
  const render = () => {
    const s = SHIPS[pick];
    $('menu').innerHTML = `
      <div class="topbar"><button class="back" id="backBtn" type="button">← 뒤로</button><span class="sp"></span><span class="ttl">${title}</span><span class="sp"></span><span class="pill coinpill">🪙 ${siaCoins.toLocaleString()}</span></div>
      <div class="panel detail">
        <div class="top"><i class="cloud" style="left:5%;top:62%;width:22%;height:14%"></i><img class="d-ship" src="${shipArt(pick)}" alt=""><img class="d-pilot" src="${full(pick)}" alt=""></div>
        <div class="info">
          <h4>${s.name} <small>조종사 ${s.pilot} · ${s.animal}</small></h4>
          <div class="stats"><span>속도</span><div class="gauge"><i style="width:${s.speedLv * 25}%"></i></div><span>화력</span><div class="gauge"><i style="width:${s.power * 100}%"></i></div><span>범위</span><div class="gauge"><i style="width:${s.range * 100}%"></i></div></div>
          <div class="weap"><div>기본샷<small>${s.shotText}</small></div><div>차지샷<small>${s.chargeText}</small></div><div>폭탄<small>${s.bombText}</small></div></div>
        </div>
      </div>
      <div class="grid13">${SHIP_ORDER.map(id => {
        const ok = shipOpen(progress, id, ALL), u = SHIPS[id].unlock;
        return `<button type="button" class="cell${id === pick ? ' sel' : ''}${ok ? '' : ' lk'}" data-id="${id}" aria-label="${SHIPS[id].name}"><img src="${face(id)}" alt="">${!ok && u === 'buy' ? '<span class="cost">🪙80</span>' : ''}</button>`;
      }).join('')}</div>
      <div class="seg" style="grid-template-columns:repeat(${PLAY_DIFFICULTIES.length},1fr)">${PLAY_DIFFICULTIES.map(d => `<button type="button" data-d="${d}" class="${d === diff ? 'on' : ''}">${DIFFICULTY[d].label}<small>${d === 'normal' ? '기본' : '반격탄'} · 목숨 ${DIFFICULTY[d].lives}</small></button>`).join('')}</div>
      <button class="btn primary go" id="goBtn" type="button">${run.mode === 'practice' ? '스테이지 고르기 ▶' : '출격 ▶'}</button>`;
    $('backBtn').addEventListener('click', () => { sfx('click'); showTitle(); });
    $('menu').querySelectorAll<HTMLButtonElement>('.cell').forEach(b => b.addEventListener('click', () => {
      const id = b.dataset.id as ShipId, u = SHIPS[id].unlock;
      sfx('click');
      if (!shipOpen(progress, id, ALL)) {
        if (u === 'buy') askBuyCat(() => { pick = 'cat'; render(); });
        else toast(`아케이드 ${u}스테이지를 처음 깨면 열려요`);
        return;
      }
      pick = id; render();
    }));
    $('menu').querySelectorAll<HTMLButtonElement>('.seg button').forEach(b => b.addEventListener('click', () => { sfx('click'); diff = b.dataset.d as Difficulty; render(); }));
    $('goBtn').addEventListener('click', () => {
      sfx('click');
      progress.ship = pick; progress.difficulty = diff; saveProgress(progress);
      if (run.mode === 'practice') showPractice();
      else if (run.mode === 'rush') void startServerRun('rush', () => startScript(RUSH_STAGE, 3));
      else if (run.mode === 'endless') void startServerRun('endless', () => startScript(ENDLESS_STAGE, 1));
      else {
        const first = ALL ? Number(params.get('stage')) || 1 : 1;
        run.rankScore = 0; run.continued = false;
        void startServerRun('arcade', () => startStage(first, true), first);
      }
    });
  };
  render();
}

/** 고양이호 구매 (071 의 buy_character: 스테이지 5 클리어 + 해피코인 80개) */
function askBuyCat(done: () => void) {
  const ready = progress.cleared >= LIMITS.catNeed;
  popup(`<h3>고양이호</h3>
    <div class="chap">조종사 야옹이 · 반사되는 발톱탄 · 탄 흡수 후 반격 · 화면 정지 폭탄</div>
    <div class="unlock"><img src="${face('cat')}" alt=""><div>${ready ? '해피코인 80개로 열 수 있어요' : `아케이드 스테이지 ${LIMITS.catNeed}를 깨면 살 수 있어요`}<small>가진 해피코인 ${siaCoins.toLocaleString()}개 · 지금 깬 스테이지 ${progress.cleared}</small></div></div>
    <div class="col">${ready ? '<button class="btn primary" id="buy" type="button">🪙 80개로 열기</button>' : ''}<button class="btn" id="close" type="button">닫기</button></div>`, el => {
    el.querySelector('#close')!.addEventListener('click', closePop);
    el.querySelector('#buy')?.addEventListener('click', async e => {
      (e.currentTarget as HTMLButtonElement).disabled = true;
      if (OFFLINE) {
        if (siaCoins < 80) { toast('해피코인이 모자라요'); closePop(); return; }
        siaCoins -= 80; progress.catOwned = true; saveProgress(progress); closePop(); toast('고양이호를 열었어요!'); done(); return;
      }
      try {
        const m = await loadCharacters();
        const r = await m.buyCharacter('ace', 'cat');
        toast(m.buyMessage(r, 'cat'));
        if (r.ok || r.reason === 'owned') { progress.catOwned = true; saveProgress(progress); if (typeof r.siaCoins === 'number') siaCoins = r.siaCoins; closePop(); done(); }
        else closePop();
      } catch { toast('열지 못했어요. 잠시 후 다시 시도해 주세요'); closePop(); }
    });
  });
}

// ---------------- 스테이지 연습 지도 ----------------
function showPractice() {
  menuSnow(true);
  $('menu').className = 'menu practice';
  const open = ALL ? LAST_STAGE : progress.cleared;
  $('menu').innerHTML = `
    <div class="topbar"><button class="back" id="backBtn" type="button">← 뒤로</button><span class="sp"></span><span class="ttl">스테이지 연습</span><span class="sp"></span></div>
    <div class="pills"><span class="pill">파워 최대로 시작</span><span class="pill">해피코인 · 랭킹 없음</span></div>
    <div class="stgrid">${STAGES.map((st, i) => {
      const n = i + 1, ok = n <= open, best = progress.practice[n];
      const bg = `style="background-image:url(${floorArt(st.floor)})"`;   // 바다·구름은 그림이 없으면 .sea · .sky 바탕색이 보인다
      return `<button type="button" class="st ${ok ? 'done' : 'lk'}${st.sea === 'full' ? ' sea' : ''}${st.sky ? ' sky' : ''}" data-n="${n}" ${bg}><span class="nm"><b>${n}</b>${st.name}</span><span class="rec">${ok ? (best ? '최고 ' + best.toLocaleString() : '기록 없음') : '아케이드에서 깨면 열려요'}</span></button>`;
    }).join('')}</div>`;
  $('backBtn').addEventListener('click', () => { sfx('click'); showSelect(); });
  $('menu').querySelectorAll<HTMLButtonElement>('.st').forEach(b => b.addEventListener('click', () => {
    const n = +b.dataset.n!;
    sfx('click');
    if (n > open) { toast('아케이드에서 이 스테이지를 깨면 열려요'); return; }
    run.id = ''; run.info = null; run.sender = null; scene.rec = null;
    startStage(n, true);
  }));
}

// ---------------- 게임 ----------------
/** 서버에 판 시작을 알리고 (기체·모드 열림 확인) 시작 */
let starting = false;
async function startServerRun(mode: ServerMode, go: () => void, stage = 1) {
  if (starting) return;
  starting = true;
  const myView = viewSeq;
  $('app').classList.add('busy');
  try {
    const { run: id, seed } = await api.start(mode, progress.difficulty, progress.ship, stage);
    // 기다리는 사이 다른 화면으로 갔으면 시작하지 않는다 (그 판은 서버에서 하루 뒤 지워진다)
    if (myView !== viewSeq) return;
    run.day = '';
    beginServerRun(id, { mode, seed, ship: progress.ship, difficulty: progress.difficulty, firstStage: stage });
    go();
  } catch (e) {
    toast(reasonText(e));
  } finally {
    starting = false;
    $('app').classList.remove('busy');
  }
}

/** 서버 판 하나를 연다: 판 번호 · 설정 · 조각 보내기 · 입력 기록 · 미션 알림 */
function beginServerRun(id: string, info: RunInfo) {
  run.id = id;
  run.info = info;
  tape = { info, chunks: [], ticks: 0 };
  lastRun = null;
  run.acc = { kills: 0, bosses: 0, frames: 0, clears: 0 };
  const sender = run.sender = new ChunkSender(api, id);
  sender.onResult = applyAnswer;
  // 판 중간 조각이 끝내 안 가면 알린다 (판 끝에 한 번 더 보낸다)
  sender.onError = (e, fatal) => { if (fatal) toast('기록을 보내지 못했어요 · ' + reasonText(e)); };
  scene.rec = new LogWriter();
  watch = createMissionWatch(MISSIONS, mis.today(), m => { toast(`🎯 미션 달성! ${misText(m)}`); sfx('coin'); });
}

/** 📅 오늘의 도전: 끝없는 모드 · 보통 · 그날의 기체 (서버가 정한다 · 해금 없이) */
async function startDaily() {
  if (starting) return;
  starting = true;
  const myView = viewSeq;
  $('app').classList.add('busy');
  try {
    const d = await api.dailyStart();
    if (myView !== viewSeq) return;
    run.mode = 'endless';
    run.day = d.day;
    if (!dailyInfo || dailyInfo.day !== d.day) dailyInfo = { day: d.day, ship: d.ship, best: d.best, place: null, total: 0 };
    beginServerRun(d.run, { mode: DAILY_MODE, seed: d.seed, ship: d.ship, difficulty: DAILY_DIFFICULTY, firstStage: 1 });
    startScript(ENDLESS_STAGE, 1);
  } catch (e) {
    toast(reasonText(e));
  } finally {
    starting = false;
    $('app').classList.remove('busy');
  }
}

/** 스테이지 화면 모양만: 메뉴를 걷고 HUD · 날씨 · 바람 알약 · 목숨 얼굴 (실제 판과 다시 보기가 같이 쓴다) */
function showStage(st: Pick<Partial<StageDef>, 'fog' | 'snow' | 'lava' | 'wind'>, ship: ShipId) {
  $('menu').className = 'menu hidden';
  $('hud').classList.remove('hidden');
  $('bossbar').classList.add('hidden');
  $('weather').className = 'weather' + (st.fog ? ' fog' : st.snow ? ' snow' : st.lava ? ' lava' : ' hidden');
  $('windChip').classList.toggle('hidden', !st.wind);
  $<HTMLImageElement>('lifeFace').src = face(ship);
}

function enterGame(st: StageDef) {
  closePop();
  showStage(st, run.id && run.info ? run.info.ship : progress.ship);
  inGame = true;
  menuSnow(false);
  slowTicks = 0;
  bgm('main');
}

/** 아케이드 · 연습 스테이지. fresh = 새 판, 아니면 앞 스테이지에서 이어 간다 */
function startStage(n: number, fresh: boolean, carry?: ReturnType<Sim['carry']>) {
  run.stage = n;
  if (run.mode !== 'arcade') { run.continued = false; run.rankScore = 0; }
  const st = STAGES[n - 1];
  enterGame(st);
  $('stageChip').textContent = stageName(n);
  // 서버 판은 서버 씨앗으로 (ace-finish 가 같은 설정으로 다시 돌린다), 연습은 아무 씨앗
  scene.restartWith(run.info && run.id
    ? { ...simOptions(run.info, n, fresh ? undefined : carry), lives: undefined, stress: false }
    : { ship: progress.ship, difficulty: progress.difficulty, waves: PROTO_MODE ? PROTO : st, stage: n, carry: fresh ? undefined : carry, lives: undefined, stress, seed: (Math.random() * 2147483648) | 0 }, false);
  readyThen = () => {
    if (run.mode === 'practice' && fresh) scene.sim.power = 4;
    if (run.continued) scene.sim.continued = true;
    // 개발용 건너뛰기 · 파워는 연습에서만 (서버 판은 기록이 서버 다시 돌리기와 달라진다)
    const at = Number(params.get('at')), pw = Number(params.get('power'));
    if (ALL && !run.id && at > 0) scene.sim.skipTo(at);
    if (ALL && !run.id && pw >= 1 && pw <= 4) scene.sim.power = pw;
    const go = () => {
      scene.setPaused(false);
      if (document.hidden || !document.hasFocus()) pause();
      cutin(`<b>스테이지 ${n}</b><small>${st.name}</small>`, 'stage', 2200);
    };
    // 처음 하는 사람: 첫 아케이드 판은 짧은 안내를 띄우고 첫 터치에 시작 (한 번 보면 다시 안 나온다)
    if (run.mode === 'arcade' && !coachSeen()) showCoach(go); else go();
  };
}

// ---------------- 처음 하는 사람 안내 (첫 판 한 번) ----------------
const COACH_KEY = 'ace:coach';
function coachSeen() { try { return localStorage.getItem(COACH_KEY) === '1'; } catch { return true; } }
/** 판을 멈춘 채 안내를 띄우고, 화면 어디든 처음 누르거나(그 손가락으로 바로 끌기 시작) 키를 누르면 시작한다 */
function showCoach(go: () => void) {
  const el = $('coach');
  el.classList.remove('hidden');
  const start = (e: Event) => {
    // 안내를 닫는 그 입력이 폭탄으로 들어가 첫 틱에 폭탄을 쓰지 않게: 키(Space 등)는 Phaser 까지 안 보내고, 💣 버튼 누르기도 여기서 끝낸다.
    // 캔버스 터치는 그대로 보내야 처음 댄 손가락으로 바로 끈다
    if (e.type === 'keydown' || (e.target instanceof Element && e.target.closest('#bombBtn'))) {
      e.preventDefault();
      e.stopImmediatePropagation();
    }
    window.removeEventListener('pointerdown', start, true);
    window.removeEventListener('keydown', start, true);
    el.classList.add('hidden');
    try { localStorage.setItem(COACH_KEY, '1'); } catch { /* 이번만 */ }
    if (inGame) go();
  };
  // capture: 캔버스(Phaser)가 같은 터치를 받기 전에 판을 풀어서, 처음 댄 손가락으로 바로 끌 수 있게
  window.addEventListener('pointerdown', start, true);
  window.addEventListener('keydown', start, true);
}

/** 보스 러시 · 끝없는 모드 */
function startScript(st: StageDef, lives: number) {
  run.continued = false; run.rankScore = 0;
  enterGame(st);
  $('stageChip').textContent = runLabel();
  scene.restartWith(run.info && run.id
    ? { ...simOptions(run.info, 1), carry: undefined, stress: false }
    : { ship: progress.ship, difficulty: progress.difficulty, waves: st, stage: 1, carry: undefined, lives, stress, seed: (Math.random() * 2147483648) | 0 }, false);
  readyThen = () => {
    scene.setPaused(false);
    if (document.hidden || !document.hasFocus()) pause();
    cutin(run.day && run.info
      ? `<b>📅 오늘의 도전</b><small>${SHIPS[run.info.ship].name} · 오늘 모두 같은 판</small>`
      : `<b>${st.name}</b><small>${run.mode === 'rush' ? `보스 ${RUSH.length}마리를 가장 빨리` : '얼마나 버틸 수 있을까?'}</small>`, 'stage', 2200);
  };
}
let readyThen: (() => void) | null = null;
let slowTicks = 0;
/** save = 사람이 직접 고른 것 (자동으로 켠 것은 이 판에만) */
function setLite(on: boolean, save = true) {
  scene.lite = on;
  slowTicks = 0;
  if (save) try { localStorage.setItem('ace:lite', on ? '1' : '0'); } catch { /* 이번 판만 */ }
}

function pause() {
  // 다시 보기 중에는 멈춤 창 (그만하기 · 설정) 이 아니라 다시 보기를 멈출 뿐이다
  if (replay) { replayPause(true); return; }
  if (!inGame || scene.paused || scene.sim.state !== 'play') return;
  scene.setPaused(true);
  pauseMenu();
}
/** 멈춤 창 (판은 이미 멈춘 상태) */
function pauseMenu() {
  const s = scene.hudState();
  popup(`<h3>잠깐 멈춤</h3>
    <div class="chap">${runLabel()} · ${mmss(s.seconds)} · ${s.score.toLocaleString()}점</div>${intro}
    <div class="tools">
      <div class="lbl">이동 감도</div>
      <div class="seg four" id="sens">${[0.8, 1, 1.25, 1.5].map(v => `<button type="button" data-v="${v}" class="${v === scene.sens ? 'on' : ''}">${v}×</button>`).join('')}</div>
      <div class="seg two"><button type="button" id="soundSet">⚙️ 소리</button><button type="button" id="liteBtn" class="${scene.lite ? 'on' : ''}">가벼운 화면</button></div>
      ${aceRows('acerow', 'seg two', 'on')}
      <div class="seg two"><button type="button" id="fpsBtn" class="${showFps ? 'on' : ''}">성능 보기</button>${ALL && !run.id ? `<button type="button" id="stressBtn" class="${stress ? 'on' : ''}">탄 400발 시험</button>` : ''}</div>
    </div>
    <div class="col">
      <button class="btn primary" id="resume" type="button">계속하기 ▶</button>
      <div class="row">${run.mode === 'practice' ? '<button class="btn" id="restart" type="button">처음부터</button>' : ''}<button class="btn" id="quit" type="button">그만하기</button></div>
    </div>
    ${run.mode !== 'practice' ? '<div class="note">그만두면 이 판은 기록·해피코인 없이 끝나요</div>' : ''}`, el => {
    el.querySelector('#resume')!.addEventListener('click', resume);
    el.querySelector('#restart')?.addEventListener('click', () => { closePop(); scene.newRun({ stress }); scene.sim.power = 4; scene.setPaused(false); });
    el.querySelector('#quit')!.addEventListener('click', () => { run.id = ''; run.info = null; run.sender = null; scene.rec = null; showTitle(); });
    el.querySelectorAll<HTMLButtonElement>('#sens button').forEach(b => b.addEventListener('click', () => {
      scene.sens = +b.dataset.v!;
      try { localStorage.setItem('ace:sens', b.dataset.v!); } catch { /* 저장 못 해도 이번 판은 그대로 */ }
      el.querySelectorAll('#sens button').forEach(o => o.classList.toggle('on', o === b));
    }));
    el.querySelector('#soundSet')!.addEventListener('click', openSound);
    bindAceRows(el, 'on');
    el.querySelector('#liteBtn')!.addEventListener('click', e => { setLite(!scene.lite); (e.currentTarget as HTMLElement).classList.toggle('on', scene.lite); });
    el.querySelector('#fpsBtn')!.addEventListener('click', e => { showFps = !showFps; (e.currentTarget as HTMLElement).classList.toggle('on', showFps); $('fps').classList.toggle('hidden', !showFps); });
    el.querySelector('#stressBtn')?.addEventListener('click', e => {
      stress = !stress; (e.currentTarget as HTMLElement).classList.toggle('on', stress);
      scene.sim.opt.stress = stress;
      if (stress) scene.sim.lives = Math.max(scene.sim.lives, 99);
    });
  });
}
function resume() { closePop(); scene.setPaused(false); }

/** 아케이드 · 연습에서 졌을 때: 어디까지 왔는지 · 왜 졌는지 한 줄 도움말 · 깨면 받는 것 (다시 할 이유) */
function overHelp(sim: Sim) {
  const n = run.stage, st = STAGES[n - 1], b = sim.boss;
  const stageBoss = b && b.def.kind === 'stage';
  const pct = stageBoss ? 100 : Math.min(99, Math.round(sim.stageT / (st.length * 60) * 100));
  const where = stageBoss
    ? `보스까지 왔어요! 보스 체력 <b>${Math.max(1, Math.round(b.hp / b.maxHp * 100))}%</b> 남음`
    : `스테이지 ${n}의 <b>${pct}%</b>까지 왔어요`;
  const tip = sim.bombs > 0
    ? `💣 폭탄 ${sim.bombs}개를 안 쓰고 남겼어요. 탄이 많을 땐 ${bombWhere()} 폭탄 버튼을 눌러요. 탄이 모두 사라져요`
    : '기체 가운데 작은 동그라미에만 탄이 안 닿으면 돼요. 크게 피하지 말고 조금씩 움직여요';
  const u = run.mode === 'arcade' && !ALL && n > progress.cleared ? unlockedBy(n) : null;
  const goal = u ? `<div class="goal"><img src="${face(u)}" alt=""><span>스테이지 ${n}을 깨면 <b>${SHIPS[u].name}</b> 열림${n === 1 ? ' · 스테이지 연습도 열려요' : ''}</span></div>` : '';
  return `<div class="far"><span>${where}</span><div class="gauge"><i style="width:${stageBoss ? 100 - Math.round(b.hp / b.maxHp * 100) : pct}%"></i></div></div>
    <div class="tip">${tip}</div>${goal}`;
}

function over(s: HudState) {
  if (replay) return;
  const sim = scene.sim;
  bgm('lose');
  sfx('lose');
  if (run.mode === 'endless' && run.day) {
    // 오늘의 도전: 점수가 기록 (높을수록 좋음). 순위 · 미션은 서버 답이 오면 '기록 확인 중…' 자리에
    const sec = Math.floor(sim.frame / 60), server = !!run.id, prev = dailyInfo?.day === run.day ? dailyInfo.best : null;
    const ship = run.info?.ship ?? progress.ship;
    finishRun();
    popup(`<h3>${prev == null || s.score > prev ? '오늘 최고!' : '끝났어요'}</h3>
      <div class="chap">📅 오늘의 도전 · ${SHIPS[ship].name} · ${mmss(sec)} · 격추 ${s.kills}</div>
      <div class="total">${s.score.toLocaleString()}</div>
      ${prev != null ? `<div class="note">오늘 최고 ${Math.max(prev, s.score).toLocaleString()}점</div>` : ''}${server ? verifyNote() : ''}
      <div class="col"><button class="btn primary" id="again" type="button">다시 도전 ▶</button>${withReplay('<button class="btn" id="toTitle" type="button">타이틀로</button>')}</div>`, el => {
      el.querySelector('#again')!.addEventListener('click', () => void startDaily());
      el.querySelector('#toTitle')!.addEventListener('click', showTitle);
    });
    return;
  }
  if (run.mode === 'endless') {
    const sec = Math.floor(sim.frame / 60), best = sec > progress.endlessBest, server = !!run.id;
    finishRun();
    popup(`<h3>${best ? '새 기록!' : '끝났어요'}</h3>
      <div class="chap">끝없는 모드 · 격추 ${s.kills} · ${s.score.toLocaleString()}점</div>
      <div class="total">${mmss(sec)}</div>
      <div class="note">최장 ${mmss(Math.max(sec, progress.endlessBest))} 버팀</div>${server ? verifyNote() : ''}
      <div class="col"><button class="btn primary" id="again" type="button">다시 하기 ▶</button>${withReplay('<button class="btn" id="toTitle" type="button">타이틀로</button>')}</div>`, el => {
      el.querySelector('#again')!.addEventListener('click', () => void startServerRun('endless', () => startScript(ENDLESS_STAGE, 1)));
      el.querySelector('#toTitle')!.addEventListener('click', showTitle);
    });
    return;
  }
  if (run.mode === 'rush') {
    const server = !!run.id;
    finishRun();
    popup(`<h3>격추당했어요</h3>
      <div class="chap">보스 러시 · ${sim.bossKills} / ${RUSH.length} 격파 · ${mmss(s.seconds)}</div>
      <div class="total">${s.score.toLocaleString()}</div>
      <div class="note">보스 러시 기록은 끝까지 깼을 때 시간으로 남아요</div>${server ? verifyNote() : ''}
      <div class="col"><button class="btn primary" id="again" type="button">다시 하기 ▶</button>${withReplay('<button class="btn" id="toTitle" type="button">타이틀로</button>')}</div>`, el => {
      el.querySelector('#again')!.addEventListener('click', () => void startServerRun('rush', () => startScript(RUSH_STAGE, 3)));
      el.querySelector('#toTitle')!.addEventListener('click', showTitle);
    });
    return;
  }
  if (run.mode === 'practice') {
    progress.practice[run.stage] = Math.max(progress.practice[run.stage] ?? 0, s.score);
    saveProgress(progress);
  }
  // 아케이드: 이어하기 1회 (점수는 0부터, 랭킹에는 이어하기 전 점수만)
  const canContinue = run.mode === 'arcade' && !run.continued;
  const server = run.mode === 'arcade' && !canContinue && !!run.id;
  if (server) finishRun();
  popup(`<h3>격추당했어요</h3>
    <div class="chap">${stageName(run.stage)} · ${mmss(s.seconds)} · 격추 ${s.kills}</div>
    <div class="total">${s.score.toLocaleString()}</div>${overHelp(sim)}${server ? verifyNote() : ''}
    <div class="note">${canContinue ? '이어하면 이 자리에서 다시 시작해요. 점수는 0부터, 랭킹에는 지금 점수가 남아요' : run.mode === 'arcade' ? `${DIFFICULTY[progress.difficulty].label} 최고 ${Math.max(progress.best[progress.difficulty], run.rankScore).toLocaleString()}` : '연습 기록이 남았어요'}</div>
    <div class="col">${canContinue ? '<button class="btn primary" id="cont" type="button">이어하기 (1회) ▶</button><button class="btn" id="giveUp" type="button">그만하기</button>'
      : `<button class="btn primary" id="again" type="button">${run.mode === 'arcade' ? '처음부터 다시 ▶' : '다시 하기 ▶'}</button>${withReplay('<button class="btn" id="toTitle" type="button">타이틀로</button>')}`}</div>`, el => {
    el.querySelector('#cont')?.addEventListener('click', () => {
      run.rankScore = s.score; run.continued = true;
      closePop();
      scene.continueRun();
      bgm(scene.sim.boss && scene.sim.boss.def.kind === 'stage' ? 'boss' : 'main');
      toast('이어하기! 점수는 0부터');
    });
    el.querySelector('#giveUp')?.addEventListener('click', () => { finishRun(); showTitle(); });
    el.querySelector('#again')?.addEventListener('click', () => {
      if (run.mode === 'arcade') { run.rankScore = 0; run.continued = false; void startServerRun('arcade', () => startStage(1, true)); }
      else startStage(run.stage, true);
    });
    el.querySelector('#toTitle')?.addEventListener('click', showTitle);
  });
}

/** 스테이지 클리어 색종이: 한 번 떨어지고 스스로 사라진다 (가벼운 화면에서는 없다) */
function confetti(n = 40) {
  if (scene.lite) return;
  const box = document.createElement('div');
  box.className = 'confetti';
  const cols = ['#ffd34d', '#ff8fa3', '#7fd4ff', '#8fe08a', '#c9a6ff', '#ffffff'];
  for (let i = 0; i < n; i++) {
    const c = document.createElement('i');
    c.style.cssText = `left:${Math.random() * 100}%;background:${cols[i % cols.length]};--dx:${Math.round((Math.random() - 0.5) * 120)}px;--r:${Math.round((Math.random() - 0.5) * 900)}deg;animation-delay:${(Math.random() * 0.7).toFixed(2)}s;animation-duration:${(1.6 + Math.random()).toFixed(2)}s`;
    box.appendChild(c);
  }
  $('overlay').parentElement!.appendChild(box);
  window.setTimeout(() => box.remove(), 3600);
}

/** 정산: 줄이 하나씩 찍히고 합계가 올라간다 */
function clear(sim: Sim) {
  if (replay) return;
  const t = sim.tally!;
  bgm('win');
  sfx('win');
  confetti();
  const rows: [string, string, boolean][] = [
    [`격추 <small>${t.kills}기</small>`, '', true],
    ['보스 격파', t.bossScore ? t.bossScore.toLocaleString() : '도망감', t.bossScore > 0],
    ['부위 파괴', t.partScore.toLocaleString(), t.partScore > 0],
    [`금화 최고 연속 <small>×${t.coinBest}</small>`, '', true],
    [`남은 폭탄 ${t.bombs} × ${BONUS.bomb.toLocaleString()}`, t.bombBonus.toLocaleString(), t.bombBonus > 0],
    ['노미스 보너스', t.noMiss ? t.noMissBonus.toLocaleString() : '—', t.noMiss],
  ];
  const tally = `<div class="tally">${rows.map(([a, b, ok], i) => `<div class="${ok ? '' : 'miss'}" style="animation-delay:${0.15 + i * 0.18}s"><span>${a}</span><b>${b}</b></div>`).join('')}</div>`;
  const countUp = (el: HTMLElement, value: number, fmt: (v: number) => string) => {
    const total = el.querySelector('#total')!, start = performance.now(), delay = 0.15 + rows.length * 0.18;
    const tick = (now: number) => {
      const k = Math.min(1, Math.max(0, (now - start) / 1000 - delay) / 1.4);
      total.textContent = fmt(Math.round(value * (1 - (1 - k) ** 3)));
      if (k < 1 && el.isConnected) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  };

  if (run.mode === 'rush') {
    const sec = Math.floor(t.frames / 60), full = sim.fled === 0, best = full && (!progress.rushBest || sec < progress.rushBest), server = !!run.id;
    finishRun();
    popup(`<h3>${full ? '보스 러시 완주!' : '보스 러시 끝'}</h3>
      <div class="chap">보스 ${RUSH.length}마리 · ${t.total.toLocaleString()}점</div>${tally}
      <div class="total" id="total">0:00</div>
      <div class="note">${!full ? `도망간 보스가 ${sim.fled}마리라 기록은 남지 않아요` : best ? '새 최단 기록!' : '최단 ' + mmss(progress.rushBest)}</div>${server ? verifyNote() : ''}
      <div class="col"><button class="btn primary" id="toTitle" type="button">타이틀로 ▶</button>${withReplay('')}</div>`, el => {
      el.querySelector('#toTitle')!.addEventListener('click', showTitle);
      countUp(el, sec, mmss);
    });
    return;
  }

  const n = run.stage, arcade = run.mode === 'arcade';
  const last = n >= LAST_STAGE;
  // 하루 미션 판 중 알림: 끝난 스테이지 값을 판 합계에 (다음 스테이지는 새 Sim)
  if (arcade && run.id) { run.acc.kills += sim.kills; run.acc.bosses += sim.bossKills; run.acc.frames += sim.frame; run.acc.clears++; }
  // 화면은 바로 (이 기기 진행으로 계산), 서버에는 스테이지 클리어를 알린다 (기체 해금은 서버 기준)
  const unlocked = arcade && !ALL ? recordClear(progress, n) : null;
  if (!arcade) progress.practice[n] = Math.max(progress.practice[n] ?? 0, t.total);
  saveProgress(progress);
  // 서버에는 이 스테이지까지의 입력 기록을 보낸다 (서버가 다시 돌려 깬 것을 확인하고 기체를 연다). 마지막 스테이지면 판 끝
  const server = arcade && !!run.id && last;
  if (arcade && run.id) { if (last) finishRun(); else sendPiece(); }
  const u = unlocked ? SHIPS[unlocked] : null;
  popup(`<h3>${arcade && last ? '요괴왕을 물리쳤어요!' : '스테이지 클리어!'}</h3>
    <div class="chap">${stageName(n)} · ${mmss(t.frames / 60)}</div>${tally}
    <div class="total" id="total">0</div>${server ? verifyNote() : ''}
    ${u ? `<div class="unlock"><img src="${face(u.id)}" alt=""><div>${u.name}가 열렸어요!<small>조종사 ${u.pilot} · ${u.shotText}</small></div><span class="tag">NEW</span></div>` : ''}
    ${arcade && n === LIMITS.catNeed && !progress.catOwned ? '<div class="note">고양이호를 해피코인 80개로 살 수 있어요 (기체 고르기에서)</div>' : ''}
    ${arcade && last ? `<div class="note">${run.continued ? `이어하기 전 점수 ${run.rankScore.toLocaleString()}점이 기록돼요` : '보스 러시가 열렸어요!'}</div>` : ''}
    <div class="col">${arcade && !last
      ? `<button class="btn primary" id="next" type="button">다음 스테이지 ▶</button><button class="btn" id="toTitle" type="button">여기서 끝내기</button>`
      : `<button class="btn primary" id="again" type="button">${arcade ? '타이틀로 ▶' : '다시 하기 ▶'}</button>${arcade ? withReplay('') : '<button class="btn" id="toMap" type="button">연습 지도로</button>'}`}</div>`, el => {
    el.querySelector('#next')?.addEventListener('click', () => startStage(n + 1, false, sim.carry()));
    el.querySelector('#again')?.addEventListener('click', () => (arcade ? showTitle() : startStage(n, true)));
    // 스테이지를 깬 뒤 끝내면 그 점수로 판을 마친다 (조각은 순서대로 가므로 이 스테이지 해금이 먼저 남는다)
    el.querySelector('#toTitle')?.addEventListener('click', () => { finishRun(); showTitle(); });
    el.querySelector('#toMap')?.addEventListener('click', () => { showTitle(); run.mode = 'practice'; showPractice(); });
    countUp(el, t.total, v => v.toLocaleString());
  });
}

/** 기체가 HUD 알약(멈춤 · 스테이지 · 점수 · 목숨 · 파워 · 코인 · 폭탄) 밑을 지나가면 그 알약을 흐리게 해 기체가 보이게 한다.
 *  알약 자리는 30번 그릴 때마다 다시 잰다 (글자가 바뀌면 폭이 달라진다). 판 좌표 → 화면: #stage 폭 / W */
const underHud = { els: [] as HTMLElement[], rects: [] as DOMRect[], n: 0, stage: null as DOMRect | null };
/** 기체 그림이 차지하는 판 좌표 반 폭 · 위 · 아래 (불꽃 포함) */
const SHIP_BOX = { half: 55, up: 58, down: 90 };
function shipUnderHud(x: number, y: number, shown: boolean) {
  const u = underHud;
  if (!u.els.length) u.els = [...document.querySelectorAll<HTMLElement>('#hud .hud-top > :not(.sp), #hud .hud-bot > .chip, #bombBtn, #rpTag, #rp .rp-bar > .btn')];
  if (u.n-- <= 0 || !u.stage) {
    u.n = 30;
    u.stage = $('stage').getBoundingClientRect();
    u.rects = u.els.map(e => e.getBoundingClientRect());
  }
  const k = u.stage.width / W, ox = u.stage.left, oy = u.stage.top;
  const l = ox + (x - SHIP_BOX.half) * k, r = ox + (x + SHIP_BOX.half) * k;
  const t = oy + (y - SHIP_BOX.up) * k, b = oy + (y + SHIP_BOX.down) * k;
  for (let i = 0; i < u.els.length; i++) {
    const e = u.rects[i];
    const hit = shown && e.width > 0 && l < e.right && r > e.left && t < e.bottom && b > e.top;
    if (u.els[i].classList.contains('under') !== hit) u.els[i].classList.toggle('under', hit);
  }
}

/** HUD 숫자가 바뀌면 통 튄다 (끝나는 움직임. 가벼운 화면에서는 없다) */
const hudSeen = { score: -1, power: -1, bombs: -1, at: 0 };
function bump(id: string) {
  const el = $(id);
  el.classList.remove('bump'); void el.offsetWidth; el.classList.add('bump');
}
function hud(s: HudState) {
  $('score').textContent = s.score.toLocaleString();
  $('lives').textContent = String(Math.max(0, s.lives));
  $('power').textContent = s.power >= 4 ? 'MAX' : String(s.power);
  $('bombs').textContent = String(s.bombs);
  if (!scene.lite) {
    // 점수는 쉴 새 없이 오르니 0.3초에 한 번만
    const now = performance.now();
    if (s.score > hudSeen.score && hudSeen.score >= 0 && now - hudSeen.at > 300) { hudSeen.at = now; bump('score'); }
    if (s.power !== hudSeen.power && hudSeen.power >= 0) bump('power');
    if (s.bombs !== hudSeen.bombs && hudSeen.bombs >= 0) bump('bombs');
  }
  hudSeen.score = s.score; hudSeen.power = s.power; hudSeen.bombs = s.bombs;
  $('bombBtn').classList.toggle('empty', s.bombs <= 0);
  $('coin').textContent = String(s.coinChain);
  $('coinNext').textContent = s.coinChain ? ' 다음 ' + s.nextCoin.toLocaleString() : '';
  const b = s.boss, bar = $('bossbar');
  bar.classList.toggle('hidden', !b);
  if (b) {
    $('bossName').textContent = (b.mid ? '중간 보스 · ' : '') + b.name;
    $('bossTime').textContent = '⏱ ' + mmss(b.left);
    $('bossTime').classList.toggle('low', b.left <= 15);
    $<HTMLElement>('bossHp').style.width = (b.hp * 100).toFixed(1) + '%';
    const ph = $('bossPh');
    if (ph.childElementCount !== b.phases) ph.innerHTML = '<i></i>'.repeat(b.phases);
    ph.querySelectorAll('i').forEach((i, k) => i.classList.toggle('off', k < b.phase));
  }
}

/**
 * 판에서 생긴 일의 소리 · 알림 (실제 판과 다시 보기가 같이 쓴다 — 기록 · 결과와 상관없는 것만).
 * mode = 그 판의 모드, label = 스테이지 알약 글자, live = 사람이 지금 하는 판 (진동 · 처음 하는 사람 도움말은 이때만)
 */
function eventFx(e: SimEvent, mode: Mode, live: boolean, label: () => string) {
  switch (e.t) {
    case 'kill':
      sfx(e.kind === 'small' ? 'survPop' : 'tankBoom', e.kind === 'small' ? { volume: 0.6 } : undefined);
      if (e.kind === 'medium' && live) buzz(15);
      break;
    case 'hit':
      sfx('survHurt');
      if (!live) break;
      buzz([40, 30, 60]);
      // 아직 스테이지 1도 못 깬 사람: 맞은 걸 알아차리게 (남은 목숨)
      if (progress.cleared === 0 && !ALL && scene.sim.lives > 0) toast(`앗, 맞았어요! 남은 목숨 ${scene.sim.lives}`);
      break;
    case 'shield': sfx('tankHeal'); break;
    case 'bomb': sfx('tankBigBoom'); if (live) buzz(50); if (e.kind === 'freeze') cutin('<b>정지!</b>', 'stage', 1200); break;
    case 'boom': sfx('tankBoom', { volume: 0.6 }); break;
    case 'charge': sfx(e.kind === 'laser' ? 'tankLaser' : 'tankBoom', { rate: 1 + e.cells * 0.1 }); break;
    case 'pick': sfx(e.kind === 'C' ? 'coin' : 'survLevel'); break;
    case 'partDown': sfx('tankBoom'); if (live) buzz(20); break;
    case 'phase': sfx('survBossWarn', { volume: 0.6 }); break;
    case 'extend': toast('목숨 +1!'); sfx('survLevel'); break;
    case 'bossIn':
      sfx('survBossWarn');
      if (!e.mid) bgm('boss');
      if (mode === 'rush') $('stageChip').textContent = label();
      cutin(`<small>${e.mid ? '중간 보스' : mode === 'rush' ? `보스 ${scene.sim.rushIdx} / ${RUSH.length}` : '경고!'}</small><b>${e.name}</b>`, e.mid ? '' : 'warn', 2200);
      break;
    case 'flee': if (!e.mid) bgm('main'); cutin(`<b>${e.mid ? '도망갔어요' : '보스가 도망갔어요'}</b><small>제한 시간이 지났어요</small>`); break;
    case 'bossDown': sfx('survBossDown'); if (live) buzz(e.mid ? [40, 40, 40] : [60, 40, 120]); if (!e.mid) { cutin('<b>격파!</b>', 'win', 1600); if (mode !== 'rush') bgm('main'); } break;
    case 'coinLost': $('coinChip').classList.remove('lost'); void $('coinChip').offsetWidth; $('coinChip').classList.add('lost'); break;
  }
}
function onEvent(e: SimEvent) { eventFx(e, run.mode, true, runLabel); }
/** 맞는 소리: 잡몹은 가볍게 · 보스는 묵직하게 (StageScene 이 75ms 에 한 번으로 줄여 부른다) */
function strikeSfx(boss: boolean) { sfx('logHit', boss ? { volume: 0.36, rate: 0.72 + Math.random() * 0.15 } : { volume: 0.26, rate: 1.05 + Math.random() * 0.25 }); }
/** 바람 고원: 지금 바람 방향을 알약에 */
function showWind() {
  const w = scene.sim.wind;
  if (scene.stage.wind) $('windChip').textContent = Math.abs(w) < 0.4 ? '🍃 잔잔' : w > 0 ? '🍃 바람 →' : '← 바람 🍃';
}

// ---------------- 다시 보기 (기록되지 않는다) ----------------
// 끝까지 한 내 판을 그 판의 입력 기록으로 이 기기에서 다시 돌려 구경만 한다 (결과 창의 [🎬 다시 보기] · 타이틀의 [🎬 지난 판 다시 보기]).
// 이 구역은 판을 시작하지도 끝내지도 않는다: 판 시작 · 끝 보고 · 조각 보내기 · 진행 저장 · 미션 · 해피코인 · 기록 · 기기 저장소를 쓰지 않는다
// (tests/replay-view.test.ts 가 이 구역을 훑어 확인한다 — 이 머리글을 바꾸지 말 것). 서버에는 읽기만 하는 replayList · replayGet 만 묻는다.
// 판은 StageScene 의 다시 보기 (startPlayback) 가 재생기 (game/playback.ts) 로 돌린다: 기록의 이어하기 · 스테이지 넘어가기는 저절로 지나가고,
// 실제 판의 결과 창 (이어하기 · 정산 · 결과) 은 뜨지 않는다. 실제 판 쪽 함수 (over · clear · sendPiece · endRun · finishRun) 도 replay 가 있으면 첫 줄에서 돌아간다.
type ReplayFrom = 'result' | 'list';
interface ReplayView {
  src: ReplayTake;
  from: ReplayFrom;
  /** 보여 주기 전에 화면 없이 끝까지 돌려 확인한 결과 (저장된 결과와 같다) */
  result: RunResult;
  /** 보는 사람이 멈췄다 · 기록이 끝났다 · '다음 스테이지로' 로 건너뛰는 중 */
  paused: boolean;
  ended: boolean;
  skipping: boolean;
  /** 결과 창에서 열었으면 나갈 때 되돌릴 그 판의 화면 (타이틀에서 열었으면 null — 타이틀을 다시 그린다) */
  back: { chip: string; weather: string; windOff: boolean; wind: string; face: string } | null;
}
/** 다시 보기 중이면 그 판 (아니면 null). 실제 판의 기록 · 결과 쪽 함수는 이것이 있으면 아무것도 하지 않는다 */
let replay: ReplayView | null = null;
/** 다시 볼 판을 받거나 확인하는 중 (그동안은 다른 것을 열지 않는다) */
let checking = false;
const REPLAY_SPEEDS = [1, 2, 4];
const REPLAY_NO = '이 판은 다시 볼 수 없어요';
const num = (v: unknown) => (Number.isFinite(Number(v)) ? Number(v) : 0);

/** 그 판을 게임에서 부르는 대로: 모드 · 난이도 · 기체 */
function replayName(info: RunInfo, day: string) {
  const mode = day ? '📅 오늘의 도전' : info.mode === 'arcade' ? '아케이드' : info.mode === 'rush' ? '보스 러시' : '끝없는 모드';
  return `${mode} · ${DIFFICULTY[info.difficulty].label} · ${SHIPS[info.ship].name}`;
}
/** 그 판의 결과 한 줄: 아케이드는 간 스테이지 · 랭킹 점수, 보스 러시는 격파 수 · 시간, 끝없는 모드 · 오늘의 도전은 버틴 시간 · 점수 */
function replayScore(info: RunInfo, r: RunResult) {
  if (info.mode === 'arcade') return `${stageName(Math.min(LAST_STAGE, Math.max(1, Math.floor(num(r.stage)))))} · ${num(r.rankScore).toLocaleString()}점`;
  if (info.mode === 'rush') return `${num(r.bossKills)} / ${RUSH.length} 격파 · ${mmss(num(r.seconds))}`;
  return `${mmss(num(r.seconds))} · ${num(r.score).toLocaleString()}점`;
}
function replayWhen(iso: string) {
  const d = new Date(iso);
  if (!iso || Number.isNaN(d.getTime())) return '';
  return `${d.getMonth() + 1}월 ${d.getDate()}일 ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}
/** 스테이지 알약 글자 (fresh = 장면을 아직 만드는 중: 판 처음 값으로) */
function replayLabel(fresh = false) {
  const rp = replay, sim = fresh ? null : scene.sim;
  if (!rp) return '';
  const mode = rp.src.info.mode;
  if (mode === 'rush') return `보스 러시 ${Math.max(1, sim?.rushIdx ?? 1)} / ${RUSH.length}`;
  if (mode === 'endless') return `${rp.src.day ? '오늘의 도전' : '끝없는 모드'} ${mmss((sim?.frame ?? 0) / 60)}`;
  return stageName(scene.options.stage ?? 1);
}

/** 타이틀의 [🎬 지난 판 다시 보기]: 끝까지 한 내 최근 판 목록 (서버에는 읽기만 묻는다) */
function showReplays() {
  if (replay || checking || starting) return;
  sfx('click');
  popup(`<h3 class="sm">🎬 지난 판 다시 보기</h3>
    <div class="rplist" id="rpList"><div class="note">불러오는 중…</div></div>
    <div class="note">끝까지 한 최근 판만 볼 수 있어요<br>다시 보기는 기록되지 않아요</div>
    <div class="col"><button class="btn" id="rpClose" type="button">닫기</button></div>`, el => {
    el.querySelector('#rpClose')!.addEventListener('click', closePop);
  });
  const box = $('rpList'), myView = viewSeq;
  const here = () => myView === viewSeq && box.isConnected;
  api.replayList().then(rows => {
    if (!here()) return;
    if (!rows.length) { box.innerHTML = '<div class="note">아직 다시 볼 판이 없어요</div>'; return; }
    box.innerHTML = rows.map((r, i) => {
      const info: RunInfo = { mode: r.mode, seed: 0, ship: r.ship, difficulty: r.difficulty, firstStage: r.firstStage };
      const old = r.rules !== ACE_RULES;
      return `<button class="rprow" type="button" data-i="${i}"${old ? ' disabled' : ''}><img src="${face(r.ship)}" alt="">
        <span class="tx">${replayName(info, r.daily ?? '')}<small>${replayScore(info, r.result)}</small><small>${replayWhen(r.finishedAt)}</small></span>${old ? '<em>이전 버전</em>' : ''}</button>`;
    }).join('');
    box.querySelectorAll<HTMLButtonElement>('.rprow').forEach(b => b.addEventListener('click', () => { sfx('click'); void pickReplay(rows[+b.dataset.i!]); }));
  }, () => { if (here()) box.innerHTML = '<div class="note">불러오지 못했어요</div>'; });
}

/** 목록에서 고른 판: 서버에서 그 판의 입력 기록을 받아 (읽기만) 다시 보기를 연다 */
async function pickReplay(row: ReplayRow) {
  if (replay || checking || starting || row.rules !== ACE_RULES) return;
  checking = true;
  const myView = viewSeq;
  $('app').classList.add('busy');
  let got: ReplayRun | null = null, why = '';
  try { got = await api.replayGet(row.id); } catch (e) { why = e instanceof ApiError ? REPLAY_NO : '불러오지 못했어요'; }
  checking = false;
  $('app').classList.remove('busy');
  if (myView !== viewSeq) return;
  if (!got) { toast(why); return; }
  await watchRun({
    info: { mode: got.mode, seed: got.seed, ship: got.ship, difficulty: got.difficulty, firstStage: got.firstStage },
    rules: got.rules, chunks: got.chunks, want: got.result, day: got.daily ?? '',
  }, 'list');
}

/**
 * 다시 보기를 연다. 먼저 화면 없이 처음부터 끝까지 돌려 본다 (checkReplay): 규칙 판본이 다르거나, 기록이 중간에 끊겼거나,
 * 저장된 결과와 다르게 나오면 열지 않는다 — 그대로 다시 볼 수 있는 판만 보여 준다
 */
async function watchRun(src: ReplayTake, from: ReplayFrom) {
  if (replay || checking || starting) return;
  checking = true;
  const myView = viewSeq;
  $('app').classList.add('busy');
  const result = await checkReplay(src, () => new Promise<boolean>(ok => window.setTimeout(() => ok(myView === viewSeq), 0)));
  checking = false;
  $('app').classList.remove('busy');
  if (myView !== viewSeq || replay) return;
  const view: ReplayView | null = result && {
    src, from, result, paused: false, ended: false, skipping: false,
    back: from === 'result' ? {
      chip: $('stageChip').textContent ?? '', weather: $('weather').className,
      windOff: $('windChip').classList.contains('hidden'), wind: $('windChip').textContent ?? '', face: $<HTMLImageElement>('lifeFace').src,
    } : null,
  };
  if (!view || !replayStart(view)) toast(REPLAY_NO);
}

/** 처음부터 보여 준다 (열 때 · [한 번 더]). 입력을 기록하는 판이 열려 있으면 장면이 받지 않는다 — false */
function replayStart(rp: ReplayView): boolean {
  let play: Playback;
  try { play = new Playback(rp.src.info, rp.src.chunks); } catch { return false; }
  if (!scene.startPlayback(play, replayHooks)) return false;
  replay = rp;
  rp.paused = false; rp.ended = false; rp.skipping = false;
  inGame = true;
  slowTicks = 0;
  menuSnow(false);
  closePop();
  $('coach').classList.add('hidden');
  $('rpEnd').classList.add('hidden');
  $('rp').classList.remove('hidden');
  $('app').classList.add('replaying');
  $('rpNext').classList.toggle('hidden', rp.src.info.mode !== 'arcade');
  showStage(scene.stage, rp.src.info.ship);
  $('stageChip').textContent = replayLabel(true);
  replayBar();
  bgm('main');
  return true;
}

/** 장면이 만들어졌다 (처음 · 스테이지가 넘어갈 때마다): 그 스테이지의 화면을 맞추고, 멈춰 두지 않았으면 이어서 보여 준다 */
function replayReady() {
  const rp = replay;
  if (!rp) return;
  rp.skipping = false;
  // 만드는 사이 앱이 뒤로 갔거나 창이 초점을 잃었으면 멈춘 채로 둔다 (실제 판의 시작과 같다 — ▶ 로 잇는다)
  if (document.hidden || !document.hasFocus()) rp.paused = true;
  const st = scene.stage, info = rp.src.info;
  showStage(st, info.ship);
  $('stageChip').textContent = replayLabel();
  replayBar();
  bgm('main');
  cutin(info.mode === 'arcade' ? `<b>스테이지 ${scene.options.stage ?? 1}</b><small>${st.name ?? ''}</small>`
    : `<b>${rp.src.day ? '📅 오늘의 도전' : st.name ?? ''}</b><small>${SHIPS[info.ship].name}</small>`, 'stage', 2200);
  if (!rp.paused) scene.setPaused(false);
}

/** 판에서 생긴 일: 소리 · 알림만 (진동 · 도움말 없이). 스테이지를 깬 것은 작은 글자로만 알린다 (정산 · 색종이 · 승리 음악 없음) */
function replayEvent(e: SimEvent) {
  const rp = replay;
  if (!rp) return;
  eventFx(e, rp.src.info.mode, false, replayLabel);
  if (e.t === 'clear' && rp.src.info.mode === 'arcade') cutin(`<b>스테이지 ${scene.options.stage ?? 1} 클리어</b>`, 'stage', 1200);
}

/** 기록의 이어하기를 지났다 (이어하기 창 없이 그 자리에서 이어진다) */
function replayResumed() {
  if (replay) toast('이어하기');
}

/** 기록 끝: 결과 창 · 승패 음악 없이 작은 창 하나 */
function replayEnd() {
  const rp = replay;
  if (!rp) return;
  rp.ended = true; rp.skipping = false;
  replayBar();
  bgm('main');
  $('rpEndNote').textContent = `${replayName(rp.src.info, rp.src.day)} · ${replayScore(rp.src.info, rp.result)}`;
  $('rpEnd').classList.remove('hidden');
  $('rpAgain').focus({ preventScroll: true });
}

const replayHooks: PlaybackHooks = { hud, ship: shipUnderHud, strike: strikeSfx, event: replayEvent, ready: replayReady, resumed: replayResumed, end: replayEnd };

/** 다음 스테이지가 있나 (아케이드에서 지금 보는 스테이지가 그 판의 마지막 스테이지가 아닐 때) */
function replayCanSkip(rp: ReplayView) {
  return rp.src.info.mode === 'arcade' && !rp.ended && !rp.skipping && (scene.options.stage ?? 1) < num(rp.result.stage);
}
/** 아래 조작 줄을 지금 상태로 */
function replayBar() {
  const rp = replay;
  if (!rp) return;
  const p = $('rpPause');
  p.textContent = rp.paused ? '▶' : '⏸';
  p.setAttribute('aria-label', rp.paused ? '계속' : '멈춤');
  $('rpSpeed').textContent = scene.speed + '×';
  $<HTMLButtonElement>('rpNext').disabled = !replayCanSkip(rp);
}
/** ⏸ / ▶ (on 을 주면 그 상태로). 장면을 만드는 중 · 건너뛰는 중이면 다 됐을 때 (replayReady) 이 값대로 이어 간다 */
function replayPause(on?: boolean) {
  const rp = replay;
  if (!rp || rp.ended) return;
  rp.paused = on ?? !rp.paused;
  replayBar();
  if (!rp.skipping) scene.setPaused(rp.paused);
}
/** 1× → 2× → 4× → 1× */
function replaySpeed() {
  const rp = replay;
  if (!rp || rp.ended) return;
  scene.speed = REPLAY_SPEEDS[(REPLAY_SPEEDS.indexOf(scene.speed) + 1) % REPLAY_SPEEDS.length];
  replayBar();
}
/** 다음 스테이지로: 다음 스테이지가 시작할 때까지 화면 없이 돌린다 (화면이 굳지 않게 조금씩 나눠서) */
function replaySkip() {
  const rp = replay;
  if (!rp || !replayCanSkip(rp)) return;
  rp.skipping = true;
  replayBar();
  scene.setPaused(true);
  const more = () => {
    // 그사이 나갔거나 다 됐으면 (다음 스테이지 장면 = replayReady, 기록 끝 = replayEnd) 그만
    if (replay !== rp || !rp.skipping) return;
    if (!scene.playSkip(3000)) window.setTimeout(more, 0);
  };
  more();
}
/** 나가기: 다시 보기를 닫고 연 곳 (결과 창 · 타이틀) 으로. 장면은 열기 전의 판으로 되돌린다 */
function replayExit() {
  const rp = replay;
  if (!rp) return;
  replay = null;
  $('rp').classList.add('hidden');
  $('rpEnd').classList.add('hidden');
  $('app').classList.remove('replaying');
  $('cutin').classList.add('hidden');
  scene.stopPlayback();
  if (!rp.back) { showTitle(); return; }
  // 방금 끝난 판의 결과 창으로: 그 판의 스테이지 알약 · 날씨 · 바람 · 얼굴을 되돌린다 (점수 · 목숨 · 보스 체력은 장면이 그 판을 다시 그리며 알려 준다)
  $('stageChip').textContent = rp.back.chip;
  $('weather').className = rp.back.weather;
  $('windChip').classList.toggle('hidden', rp.back.windOff);
  $('windChip').textContent = rp.back.wind;
  $<HTMLImageElement>('lifeFace').src = rp.back.face;
  $('overlay').classList.remove('hidden');
  bgm('main');
}
/** 0.5초마다 (다시 보기 중): 끝없는 모드의 시간 · 바람 방향 · 조작 줄 */
function replayTick() {
  const rp = replay;
  if (!rp) return;
  if (rp.src.info.mode === 'endless') $('stageChip').textContent = replayLabel();
  showWind();
  replayBar();
}
/** Esc = 멈춤 · 계속 */
function replayKey(e: KeyboardEvent) {
  if (e.key === 'Escape') replayPause();
}
/** 조작 줄 · 끝 창 버튼 (boot 에서 한 번) */
function bindReplay() {
  const on = (id: string, f: () => void) => $(id).addEventListener('click', () => { sfx('click'); f(); });
  on('rpPause', () => replayPause());
  on('rpSpeed', replaySpeed);
  on('rpNext', replaySkip);
  on('rpExit', replayExit);
  on('rpLeave', replayExit);
  on('rpAgain', () => { const rp = replay; if (rp?.ended && !replayStart(rp)) replayExit(); });
}

// ---------------- 시작 ----------------
function fail(html: string) {
  $('menu').className = 'menu title';
  $('menu').innerHTML = `<div class="loading">${html}</div>`;
}

async function boot() {
  // 로그인 · 접속 인원을 기다리는 동안 같이 받아 둔다: 캔버스 글자(P·B·떠오르는 점수)의 Jua 글꼴 (1.5초까지만, 못 읽어도 시작),
  // 공통 모듈 (서버 · 캐릭터 · 오늘의 도전 켜짐)
  const font = (async () => { try { await Promise.race([document.fonts.load('28px Jua'), new Promise(r => setTimeout(r, 1500))]); } catch { /* 기본 글꼴 */ } })();
  const apiP = getApi(OFFLINE, ALL);
  apiP.catch(() => {});
  if (!OFFLINE) { void loadCharacters().catch(() => null); void dailyOn(); }
  // 로그인 (시험 판 · ?local=1 은 로그인 없이 이 기기에만)
  try {
    if (!OFFLINE) {
      const auth = await loadAuth();
      // 로그인 안 했으면 HAPPY WORLD 로그인 화면으로 갔다가 이 주소로 돌아온다 (게스트 플레이 없음)
      me = await auth.requireLogin();
      auth.onSignedOut(() => location.replace(auth.loginUrl()));
    }
    // 서버 상태는 접속 인원 채널에 들어가는 동안(구독 + 0.9초 기다림) 같이 받는다 (읽기만 하는 요청이라 정원이 차서 못 들어가도 괜찮다)
    const data = apiP.then(async a => { api = a; await syncState(); });
    data.catch(() => {}); // 정원이 차서 그만둘 때 처리 안 된 실패로 남지 않게
    if (me) {
      // 접속 인원 (로비에 보인다). 정원이 차면 들어가지 않는다
      const lobby = await enterLobby(me);
      if (lobby?.full) {
        void lobby.leave();
        fail(`지금은 시아에이스에 사람이 너무 많아요.<br/>잠시 뒤 다시 와 주세요.<br/><br/><a class="btn" href="${worldHome()}">🌏 HAPPY WORLD로</a>`);
        return;
      }
    }
    await data;
  } catch {
    fail(`HAPPY WORLD에 연결하지 못했어요.<br/>인터넷 연결을 확인하고 다시 시도해 주세요.<br/><br/>
      <button class="btn primary" id="retry" type="button">다시 시도</button> <a class="btn" href="${worldHome()}">🌏 HAPPY WORLD로</a>`);
    document.getElementById('retry')?.addEventListener('click', () => location.reload());
    return;
  }
  await font;
  scene = new StageScene({
    hud, over, clear, event: onEvent, cut: sendPiece, ship: shipUnderHud, strike: strikeSfx,
    ready: () => { const f = readyThen; readyThen = null; f?.(); },
  }, { seed: 1, ship: progress.ship, difficulty: progress.difficulty, waves: STAGES[0], stage: 1, stress });
  // 테스트 모드(?local=1, localhost 에서만): 개발용 스크립트가 판을 들여다볼 수 있게 (연출 확인용)
  if (LOCAL_MODE) (window as unknown as { __ace?: StageScene }).__ace = scene;
  try { const v = Number(localStorage.getItem('ace:sens')); if (v > 0) scene.sens = v; } catch { /* 기본 감도 */ }
  const game = new Phaser.Game({
    type: params.get('canvas') === '1' ? Phaser.CANVAS : Phaser.AUTO,
    parent: 'game',
    width: W, height: H,
    backgroundColor: css(COLOR.skyMid),
    scale: { mode: Phaser.Scale.FIT, autoCenter: Phaser.Scale.CENTER_BOTH },
    fps: { target: 60 },
    input: { activePointers: 3 },
    render: { antialias: true, powerPreference: 'high-performance' },
    scene: [scene],
  });
  fixStaleTouches(game); // 아이폰: 놓친 손가락이 눌린 채 남아 화면이 안 눌리던 것 (shared/phaser-touch.js)
  applyBombSide();
  showTitle();
  // 폭탄 버튼: 누르는 순간 (드래그하는 손가락과 따로)
  $('bombBtn').addEventListener('pointerdown', e => { e.preventDefault(); e.stopPropagation(); scene.bomb(); });
  $('pauseBtn').addEventListener('click', pause);
  bindReplay();
  window.addEventListener('keydown', e => {
    if (replay) { replayKey(e); return; }
    if (e.key === 'Escape' && inGame) { if (scene.paused && !$('overlay').classList.contains('hidden') && scene.sim.state === 'play') resume(); else pause(); }
    if (inGame && (e.key === ' ' || e.key === 'Shift')) e.preventDefault();
  });
  // 앱이 뒤로 가면 자동으로 멈춤
  document.addEventListener('visibilitychange', () => { if (document.hidden) pause(); });
  window.addEventListener('blur', pause);
  // 가벼운 화면: 직접 켠 적이 있거나, 움직임 줄이기 설정이면 처음부터
  try { if (localStorage.getItem('ace:lite') === '1' || matchMedia('(prefers-reduced-motion: reduce)').matches) scene.lite = true; } catch { /* 기본 */ }
  // 9:16 판이 화면 위아래에 닿지 않으면(여백이 있으면) 노치 여백을 또 넣지 않는다
  const boxed = () => { const r = $('stage').getBoundingClientRect(); $('stage').classList.toggle('boxed', r.top > 24 && innerHeight - r.bottom > 24); };
  boxed(); window.addEventListener('resize', boxed);
  setInterval(() => {
    if (showFps) $('fps').textContent = `${Math.round(game.loop.actualFps)}fps · 탄 ${scene.sim?.ebCount ?? 0}`;
    if (!inGame || !scene.sim) return;
    // 느린 폰: 판 중에 4초 넘게 45fps 아래면 가벼운 화면으로 (멈춤 화면에서 다시 끌 수 있다). 다시 보기도 실제 판처럼 — 이번에만 (저장하지 않는다)
    if (!scene.paused && !scene.lite) {
      slowTicks = game.loop.actualFps < 45 ? slowTicks + 1 : 0;
      if (slowTicks >= 8) { setLite(true, false); toast('화면이 느려서 가벼운 화면으로 바꿨어요' + (replay ? '' : ' (멈춤에서 끌 수 있어요)')); }
    }
    // 다시 보기 중: 그 판의 알약만 고친다 (스테이지 알약 · 미션 알림은 실제 판의 것 — 아래로 가지 않는다)
    if (replay) { replayTick(); return; }
    if (run.mode === 'endless') $('stageChip').textContent = runLabel();
    // 하루 미션 알림 (서버 판만)
    if (run.id && scene.sim.state === 'play') watch.update(liveStats());
    showWind();
  }, 500);
  $('fps').classList.toggle('hidden', !showFps);
}

void boot();
