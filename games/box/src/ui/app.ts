// 시아상자 화면: 메인 → 게임(판 번호 · 걸음 · 밀기 띠 · 판 · 되돌리기/처음부터 · 방향 버튼 · 정령 마당) → 판 깨기 결과.
// 판은 기기에서 돌고(src/rules.ts = 서버와 같은 규칙), 깨면 방향 기록을 보내 서버(box-finish)가 다시 돌려 확정한다.
import * as SPR from '../../../pang/src/game/spirits.js';
import * as PangScene from '../../../pang/src/ui/scene.js';
import { COLOR, css } from '../../../../shared/theme.js';
import { isXmas, mountSeason } from '../../../../shared/season.js';
import {
  deadSquares, DIRS, FLOOR, LEVELS, logCap, logOf, parseLevel, replay, restart, step, stuckBoxes, undo,
  type BoxState, type Dir,
} from '../rules.ts';
import { ApiError, LEAGUE_GAME, makeReport, type BoxApi, type BoxInfo, type FinishResult, type LeagueStart, type LeagueStatus, type StartResult } from '../net/api.ts';
import type { PuzzleLeagueModule } from '../net/world.ts';
import { clearResume, loadResume, resumeFits, saveResume } from '../net/resume.ts';
import { createOwedClaimer } from '../net/owed.ts';
import type { MissionView } from '../net/api.ts';
import { createMissionWatch, missionView, rowText, type MissionRow } from '../../../../supabase/functions/_shared/missions.ts';
import { MISSIONS, runStats } from '../../../../supabase/functions/_shared/box/missions.ts';
import { createMissionStore, missionsHtml, renderHomeMissions } from '../../../../shared/missions-ui.js';
import { boxKind, drawBox, drawPlayer, KINDS, nestGlow, paintStatic, playerKind } from './art.ts';
import { artVersion } from './sprites.ts';
import { confetti, countUp, createFx, REDUCED, setNum } from './fx.ts';
import { drawLogo } from './logo.ts';
import { decorateBoard, theme, themeVersion } from './themes.ts';
import { openThemes } from './theme-shop.ts';
import { parHtml, parOf } from './par.ts';

const GOLD_LIGHT = css(COLOR.primaryLight), WHITE = css(COLOR.white);
const TEXT_PINK = '#FFB3C8';
const PRAISE = ['좋아요!', '멋져요!', '대단해요!'];
/** 마우스 쓰는 기기: 판 아래에 키 안내 */
const FINE = typeof matchMedia !== 'undefined' && matchMedia('(pointer: fine)').matches;
const XMAS = isXmas();
/** 한 걸음 걷는 시간 (초) · 눌러서 가기는 조금 빠르게 */
const STEP_T = 0.24, PATH_T = 0.17;
/** 꾹 누르고 있으면 이만큼 뒤부터 이어서 걷는다 (초) */
const HOLD_DELAY = 0.28;
const DIR_VEC: Record<Dir, [number, number]> = { u: [-1, 0], d: [1, 0], l: [0, -1], r: [0, 1] };

interface SoundModule {
  play(name: string, o?: { volume?: number; rate?: number; delay?: number }): void;
  playBgm(game: string, scene?: string): void;
  openSoundSettings(onClose?: () => void): HTMLElement;
}
export interface AppOpts {
  api: BoxApi;
  info: BoxInfo;
  /** 오늘의 미션 (불러오지 못했으면 null — 카드를 숨긴다) */
  missions: MissionView | null;
  local: boolean;
  /** 하던 판 기억 열쇠 (로그인 id, 테스트 모드 'local') */
  who: string;
  /** 풀이기 답으로 자동 진행 (&solve=1) */
  solve: boolean;
  loadSound: () => Promise<SoundModule>;
  worldHome: () => string;
  openRanking: () => Promise<boolean>;
  /** 퍼즐 주간리그 화면 조각 (shared/puzzle-league.js). 테스트 모드 · 로그인 없음은 null = 리그 없음 */
  loadLeague?: (() => Promise<PuzzleLeagueModule>) | null;
  meId?: string | null;
  /** 주소에 ?league=1 (로비 배너): 처음에 리그 도전 확인 창을 연다 */
  leagueLink?: boolean;
}

type Phase = 'home' | 'play' | 'paused' | 'clearing' | 'result';

const store = {
  get(k: string) { try { return localStorage.getItem(k); } catch { return null; } },
  set(k: string, v: string) { try { localStorage.setItem(k, v); } catch { /* 저장 못 함 */ } },
};
const lsStore = {
  getItem: (k: string) => store.get(k),
  setItem: (k: string, v: string) => store.set(k, v),
  removeItem: (k: string) => { try { localStorage.removeItem(k); } catch { /* 그대로 */ } },
};

export function startApp(opts: AppOpts) {
  const { api, local, who } = opts;
  const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
  // 서버 답을 기다리는 동안 방금 누른 단추에 도는 고리를 단다 (style.css .wait — 화면 표시만)
  let lastBtn: HTMLElement | null = null, lastBtnAt = 0;
  document.addEventListener('click', e => { lastBtn = (e.target as Element | null)?.closest?.('button') ?? null; lastBtnAt = performance.now(); }, true);
  const pressedBtn = (among?: HTMLElement[]) => lastBtn && performance.now() - lastBtnAt < 800 && lastBtn.isConnected && (!among || among.includes(lastBtn)) ? lastBtn : null;
  const waitOn = async <T>(p: Promise<T>): Promise<T> => { const b = pressedBtn(); b?.classList.add('wait'); try { return await p; } finally { b?.classList.remove('wait'); } };
  let info = opts.info;

  // ---------- 소리 · 진동 ----------
  let snd: SoundModule | null = null;
  const sfx = (name: string, o?: { volume?: number; rate?: number; delay?: number }) => { try { snd?.play(name, o); } catch { /* 소리는 없어도 계속 */ } };
  let bgmScene = 'main';
  const bgm = (scene: string) => { bgmScene = scene; try { snd?.playBgm('box', scene); } catch { /* 배경음은 없어도 계속 */ } };
  opts.loadSound().then(m => { snd = m; bgm(bgmScene); }).catch(() => {});
  const openSound = () => { try { snd?.openSoundSettings(); } catch { /* 없음 */ } };
  const VIBE_KEY = 'sia:box:vibe', PAD_KEY = 'sia:box:pad';
  let vibeOn = store.get(VIBE_KEY) !== '0';
  let padOn = store.get(PAD_KEY) === '1';
  const vibe = (p: number | number[]) => { if (!vibeOn) return; try { navigator.vibrate?.(p); } catch { /* 막힌 기기 */ } };

  // ---------- 상태 ----------
  let phase: Phase = 'home';
  let G: BoxState | null = null;
  let run: StartResult | null = null;
  let stage = 1;
  let lastResult: FinishResult | null = null;

  // ---------- 🎯 오늘의 미션 (깬 판만 센다: 서버 box_finish_verified → _mission_add('box')) ----------
  const misText = (m: MissionRow) => rowText(MISSIONS, m);
  const mis = createMissionStore({
    fetch: () => api.missions(),
    empty: day => missionView(MISSIONS, day, {}, [], false, 0, 0, []),
    onUpdate: () => { if (phase === 'home') renderHome(); },
  });
  mis.set(opts.missions);
  /** 판을 깬 순간의 달성 알림 (판을 시작할 때의 오늘 진행 + 이 판) */
  let watch = createMissionWatch(MISSIONS, null, () => {});
  let finishing: Promise<void> | null = null;
  // 퍼즐 주간리그: 이번 주 리그 게임이 시아상자일 때만 leagueSt. 리그 판은 run.league (시험 판처럼 진행 · 랭킹 · 해피코인 없음)
  let leagueMod: PuzzleLeagueModule | null = null;
  let leagueSt: LeagueStatus | null = null;
  /** 리그 판 시계: 서버가 처음 시작한 시각 (기기 시계 기준 ms) · 깼을 때 멈춘 값 */
  let leagueAt = 0, leagueStop: number | null = null, clockText = '';
  /** 하던 판 걸음 기억 열쇠: 리그 판은 보통 판 [이어서] 와 따로 */
  const resumeWho = (r: Pick<StartResult, 'league'> | null) => (r?.league ? `${who}:league` : who);
  /** 걸음을 기억하는 판: 보통 판 · 리그 판 (관리자 시험 판은 아님) */
  const keepsMoves = (r: StartResult | null) => !!r && (!r.test || !!r.league);

  // 연출 상태
  /** 정령 그림 위치 (칸 단위, 줄 · 칸) */
  let pr = 0, pc = 0, fromR = 0, fromC = 0, moveT = 1, moveDur = STEP_T;
  let facing: [number, number] = [0, 1];
  let pushPose = 0, bump = 0, shake = 0;
  /** 밀린 상자의 그림 이동: 도착 칸 → 출발 칸 */
  let boxAnim: { to: number; from: number } | null = null;
  /** 상자 칸 → 뚜껑 열림 (0~1) */
  let lids = new Map<number, number>();
  /** 막힌 상자 (붉게 깜빡임) */
  let stuck: number[] = [];
  /** 판 깨기 연출: 상자에서 튀어나와 뛰노는 정령 */
  let flyers: { k: string; x: number; y: number; y0: number; vx: number; vy: number; t: number; delay: number }[] = [];
  let clearT = 0;
  /** 눌러서 가기 표시 */
  let mark: { r: number; c: number; t: number; ok: boolean } | null = null;
  /** 입력 버퍼 (걷는 연출 중에 받아 둔 방향) */
  let queue: Dir[] = [];
  let queueFromPath = false;
  /** 꾹 누르기: 스와이프 · 방향 버튼 · (키는 브라우저 반복) */
  let hold: { dir: Dir; at: number } | null = null;
  /** 벽에 막힌 방향: 꾹 누르기 · 키 반복으로 계속 부딪히지 않게 (방향을 바꾸거나 새로 누를 때까지) */
  let wallDir: Dir | null = null;
  /** 걸음이 기록 상한의 90% 를 넘었다고 알렸나 */
  let capWarned = false;
  /** 자동 진행 (&solve=1) 남은 걸음 */
  let autoQ = '';
  /** 풀이기 (bot.ts) 는 &solve=1 (개발용) 일 때만 따로 불러온다 — 첫 화면 번들에서 뺀다 */
  let autoPath: ((st: BoxState) => string | null) | null = null;
  if (opts.solve) void import('../bot.ts').then(m => { autoPath = m.autoPath; });
  const timers: { at: number; fn: () => void }[] = [];
  const later = (sec: number, fn: () => void) => timers.push({ at: T0 + sec, fn });
  const fx = createFx();

  // ---------- 판 크기 ----------
  const cv = $<HTMLCanvasElement>('board'), bx = cv.getContext('2d')!;
  let dpr = 1, S = 40, BW = 400, BH = 400;
  let staticCv: HTMLCanvasElement | null = null, staticKey = '';
  const safeBottom = () => $('sab')?.offsetHeight ?? 0;
  function resize() {
    dpr = window.devicePixelRatio || 1;
    $('pad').classList.toggle('hidden', !padOn);
    $('keyHint').classList.toggle('hidden', !FINE);
    if (!G) { layoutScene(); return; }
    const { w, h } = G.board;
    const wrapW = Math.min($('game').clientWidth || 400, 456) - 20;
    const top = $('boardWrap').getBoundingClientRect().top + scrollY + 10;
    const below = 62 + ($('tip').offsetHeight ? $('tip').offsetHeight + 12 : 0) + (padOn ? 156 : 0) + (FINE ? 24 : 0) + 18 + safeBottom();
    const availH = Math.max(160, innerHeight - top - below);
    S = Math.max(16, Math.floor(Math.min(wrapW / w, availH / h, 60)));
    BW = w * S; BH = h * S;
    cv.style.width = BW + 'px'; cv.style.height = BH + 'px';
    const pw = Math.round(BW * dpr), ph = Math.round(BH * dpr);
    if (cv.width !== pw || cv.height !== ph) { cv.width = pw; cv.height = ph; }
    staticKey = '';
    layoutScene();
  }
  addEventListener('resize', resize);

  function ensureStatic() {
    if (!G) return;
    const key = `${stage}:${S}:${dpr}:${themeVersion()}:${artVersion()}`;
    if (staticCv && staticKey === key) return;
    if (!staticCv) staticCv = document.createElement('canvas');
    staticCv.width = Math.round(BW * dpr); staticCv.height = Math.round(BH * dpr);
    const x = staticCv.getContext('2d')!;
    x.setTransform(dpr, 0, 0, dpr, 0, 0);
    x.clearRect(0, 0, BW, BH);
    paintStatic(x, G.board, S, theme());
    staticKey = key;
  }

  // ---------- 정령 마당 (시아팡팡 scene.js 그대로. 게임에는 영향 없음) ----------
  const scene = PangScene.create($('scene'), SPR);
  /** 지금까지 상자에서 구해 낸 정령 수 (깬 판의 상자 합) */
  const rescued = () => LEVELS.slice(0, Math.max(0, info.cleared)).reduce((s, l) => s + l.boxes, 0);
  function setupScene() {
    const n = Math.max(1, Math.min(KINDS.length, rescued()));
    scene.setup(Math.floor((stage - 1) / 10) % 10, KINDS.slice(0, n));
  }
  $('scene').addEventListener('pointerdown', (e: PointerEvent) => {
    if (!scene.st.on) return;
    const r = $('scene').getBoundingClientRect();
    if (scene.tap(e.clientX - r.left, e.clientY - r.top)) { sfx('pangTap', { rate: 0.85 + Math.random() * 0.3 }); vibe(12); }
  });
  function layoutScene() {
    const wrap = $('sceneWrap');
    if (phase === 'home') return;
    wrap.classList.remove('hidden');
    const top = wrap.getBoundingClientRect().top + scrollY;
    const avail = innerHeight - top - 22 - safeBottom();
    if (avail < 96) { wrap.classList.add('hidden'); scene.st.on = false; return; }
    const H = Math.min(220, Math.round(avail));
    $('scene').style.height = H + 'px';
    scene.resize($('scene').clientWidth || 300, H);
    scene.st.on = true;
  }

  // ---------- 화면 띠 ----------
  const fmt = (n: number) => Math.round(n).toLocaleString('ko-KR');
  let toastH = 0;
  function toast(msg: string, ms = 2200) {
    const t = $('toast'); t.textContent = msg; t.classList.add('on');
    clearTimeout(toastH);
    toastH = window.setTimeout(() => t.classList.remove('on'), ms);
  }
  const allCleared = () => info.stage > info.lastStage;
  const needReload = () => info.lastStage > LEVELS.length && info.stage > LEVELS.length;
  function renderHome() {
    $('coinPill').textContent = '🪙 ' + fmt(info.siaCoins);
    const done = allCleared();
    $('homeStage').textContent = done ? '다 깼어요' : `${fmt(info.stage)}판`;
    $('homeChapter').textContent = done ? '' : `${Math.ceil(info.stage / 10)}장`;
    $('homeCleared').textContent = `${fmt(info.cleared)}판`;
    const wk = $('homeWeek');
    wk.textContent = '';
    if (info.weekTop) {
      const nm = document.createElement('span'); nm.dataset.nobrand = ''; nm.textContent = info.weekTop.name;
      wk.append(nm, ` · ${fmt(info.weekTop.cleared)}판`);
    } else wk.textContent = '아직 없어요';
    const resume = !done && !needReload() ? loadResume(lsStore, who, info.stage) : null;
    $('startBtn').textContent = resume ? `이어서 ${fmt(info.stage)}판` : '시작';
    $('startBtn').classList.toggle('hidden', done || needReload());
    $('allDone').classList.toggle('hidden', !done);
    $('reloadBox').classList.toggle('hidden', !needReload());
    $('pendingNote').classList.toggle('hidden', !info.pending);
    $('pendingNote').textContent = `깬 판 ${info.pending}개를 아직 보내지 못했어요. 나중에 다시 보낼게요`;
    $('adminBtn').classList.toggle('hidden', !info.isAdmin);
    renderLeague();
    renderHomeMissions($('homeMissions'), mis.today(), misText);
    drawLogo($<HTMLCanvasElement>('logoArt'), T0, playerKind(info.stage));
  }
  /** 홈의 퍼즐 주간리그 카드 (이번 주 리그 게임이 시아상자일 때만) */
  function renderLeague() {
    const box = $('leagueBox');
    const card = leagueMod && leagueSt ? leagueMod.puzzleLeagueCard(leagueSt, LEAGUE_GAME, { onStart: () => { sfx('click'); void startLeague(); }, isAdmin: info.isAdmin }) : null;
    box.replaceChildren(...(card ? [card] : []));
    box.classList.toggle('hidden', !card);
  }
  async function refreshLeague() {
    if (!opts.loadLeague) return;
    try {
      leagueMod ??= await opts.loadLeague();
      leagueSt = await api.leagueStatus();
    } catch { return; }
    if (phase === 'home') renderLeague();
  }
  /** [도전하기] · [이어하기]: 한 번뿐이라 확인 창을 거친다 (이어하기는 묻지 않는다) */
  async function startLeague() {
    if (!leagueMod || !leagueSt || starting || phase !== 'home') return;
    const chance = leagueMod.leagueChance(leagueSt);
    if (chance !== 'ready' && chance !== 'resume') return;
    if (!(await leagueMod.confirmPuzzleLeague(leagueSt, LEAGUE_GAME))) return;
    if (phase !== 'home') return;
    await startRun(undefined, true);
  }
  function hud() {
    if (!G) return;
    $('stageNum').textContent = `${fmt(stage)}판`;
    $('chapterNum').textContent = run?.league ? leagueClock() : run?.test ? '시험 판' : `${Math.ceil(stage / 10)}장`;
    setNum($('stepNum'), fmt(G.steps));
    setNum($('pushNum'), fmt(G.pushes));
    $('undoBtn').toggleAttribute('disabled', !G.log || phase !== 'play');
    $('restartBtn').toggleAttribute('disabled', !G.log || phase !== 'play');
  }
  /** 리그 판 HUD 줄: '🏆 리그 ⏱ 1:23' (서버 시작 시각부터, 깨면 멈춤) */
  function leagueClock() {
    const ms = Math.max(0, (leagueStop ?? Date.now()) - leagueAt);
    const sec = Math.floor(ms / 1000);
    return `🏆 리그 ⏱ ${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`;
  }
  function popup(html: string, bind?: (el: HTMLElement) => void) {
    const pop = $('pop'); pop.innerHTML = html; pop.classList.remove('fresh'); $('overlay').classList.remove('hidden');
    bind?.(pop);
    for (const b of pop.querySelectorAll('.btn')) b.addEventListener('click', () => sfx('click'), true);
    (pop.querySelector('.btn.primary') as HTMLElement | null)?.focus({ preventScroll: true });
  }
  const closePop = () => $('overlay').classList.add('hidden');

  // ---------- 시작 · 끝 ----------
  function toHome() {
    phase = 'home'; G = null; run = null; queue = []; hold = null; autoQ = ''; closePop();
    $('game').classList.add('hidden'); $('home').classList.remove('hidden');
    scene.st.on = false;
    bgm('main');
    renderHome();
    // 보관했던 판을 보내고 진행 · 해피코인을 서버 값으로 다시 맞춘다
    void (async () => { if (finishing) await finishing; await api.flush().catch(() => 0); await refreshInfo(); void mis.refresh(); await refreshLeague(); })();
  }
  async function refreshInfo() {
    try { info = await api.state(); noteLost(); if (phase === 'home') renderHome(); } catch { return; }
    claimOwed();
  }
  /** 다 깬 뒤 밀린 판 해피코인 (15초 · 하루 한도로 못 받았던 것): 홈이 보이는 동안 60초에 하나씩 (box_start 를 더 부르지 않으므로. 간격은 net/owed.ts) */
  const owed = createOwedClaimer({
    claim: () => api.claimOwed(),
    ready: () => phase === 'home' && allCleared() && !info.pending,
    visible: () => document.visibilityState === 'visible',
    onResult: r => {
      info = { ...info, siaCoins: r.siaCoins };
      if (phase === 'home') renderHome();
      if (r.paid) toast('밀린 해피코인 1개를 받았어요');
    },
  });
  const claimOwed = () => owed.kick();
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') claimOwed(); else owed.stop(); });
  /** 서버가 받지 않아 버린 보관 기록 알림 (한 번) */
  function noteLost() {
    if (!info.lost) return;
    toast(`기록 ${fmt(info.lost)}개를 서버가 받지 않아 ${fmt(info.stage)}판부터 다시 해요`, 4500);
    info = { ...info, lost: 0 };
  }
  let starting = false;
  async function startRun(testStage?: number, league = false) {
    if (starting) return;
    starting = true;
    const btns = [...$('pop').querySelectorAll<HTMLButtonElement>('button'), $<HTMLButtonElement>('startBtn')];
    for (const b of btns) b.disabled = true;
    pressedBtn(btns)?.classList.add('wait');
    const from = phase;
    let r: StartResult;
    try {
      // 앞 판 기록을 보내는 중이면 끝난 뒤에 (서버가 다음 판을 알게)
      if (finishing) await finishing;
      r = league ? await api.leagueStart() : await api.start(testStage);
    } catch (e) {
      starting = false;
      for (const b of btns) { b.disabled = false; b.classList.remove('wait'); }
      if (league) { toast(leagueMod?.puzzleLeagueErrorText(e) ?? '리그 판을 시작하지 못했어요', 3500); void refreshLeague(); return; }
      if (e instanceof ApiError && e.message === 'all cleared') { info = { ...info, stage: info.lastStage + 1 }; showAllCleared(); return; }
      toast(e instanceof ApiError && e.message === 'no level' ? '없는 판이에요' : 'HAPPY WORLD에 연결하지 못했어요. 다시 해 주세요');
      return;
    }
    starting = false;
    for (const b of btns) { b.disabled = false; b.classList.remove('wait'); }
    if (phase !== from) return;
    const lv = LEVELS[r.stage - 1];
    if (!lv) { toast('새 판이 나왔어요. 새로 고침해 주세요'); info = { ...info, lastStage: Math.max(info.lastStage, r.stage) }; if (phase === 'home') renderHome(); return; }
    closePop();
    run = r; stage = r.stage;
    watch = createMissionWatch(MISSIONS, r.test ? null : mis.today(), m => { toast(`🎯 미션 달성! ${misText(m)}`, 2600); sfx('coin', { delay: 200 }); });
    G = parseLevel(lv.rows);
    let resumed = false, stale = false;
    if (keepsMoves(r)) {
      // 리그 판은 따로 기억한다 (보통 판 [이어서] 걸음과 섞이지 않게). 리그 판 id 는 그 주 도전 하나라 같은 id 면 그 판
      const saved = loadResume(lsStore, resumeWho(r), stage);
      // 서버가 같은 판 id 를 다시 줬을 때만 (새 판이면 시작 시각이 새것이라 되살린 걸음으로 깨면 '너무 빠름')
      if (saved && resumeFits(saved, r)) { G = replay(G, saved.log); resumed = true; }
      else if (saved) { clearResume(lsStore, resumeWho(r)); stale = !r.league; }
    }
    const lr = r.league ? (r as LeagueStart) : null;
    if (lr) {
      // 시계는 보이기만 한다 (기록 시간은 서버가 잰다). 새로 시작한 판은 기기 시계로 0부터, 이어하기는 서버가 처음 시작한 때부터
      leagueAt = lr.resume ? Math.min(Date.now(), lr.startedAt) : Date.now();
      leagueStop = null; clockText = '';
    }
    lastResult = null; flyers = []; fx.clear(); queue = []; hold = null; autoQ = ''; mark = null; timers.length = 0;
    wallDir = null; capWarned = false;
    snapVisual();
    phase = 'play';
    $('home').classList.add('hidden'); $('game').classList.remove('hidden');
    setupScene();
    resize(); hud(); checkStuck(false);
    bgm(stage % 10 === 0 ? 'boss' : 'main');
    // 1 · 2판 안내
    const tip = $('tip');
    tip.innerHTML = stage === 1 && !r.test ? '👆 밀거나 눌러서 정령을 움직여요<br/>📦 상자를 빛나는 둥지에 넣으면 깨요!'
      : stage === 2 && !r.test ? '상자는 밀기만 할 수 있어요 (당기기 ✕)<br/>막히면 ↩️ 되돌리기!' : '';
    tip.classList.toggle('hidden', !tip.innerHTML);
    resize();
    // 장 시작 연출
    if (!resumed && !r.test && stage > 1 && (stage - 1) % 10 === 0) {
      later(0.15, () => {
        sfx('boxChapter');
        fx.text(`${Math.ceil(stage / 10)}장 시작!`, BW / 2, BH * 0.42, Math.min(BW * 0.16, 44), GOLD_LIGHT, 'chapter', 0.5);
        fx.sparkle(BW / 2, BH * 0.42, 40, S);
        scene.cheer();
      });
    } else sfx('boxRestart', { volume: 0.6 });
    if (lr) toast(resumed ? '하던 걸음부터 이어서 해요 · 시간은 계속 흘러요' : lr.resume ? '이어서 해요 · 시간은 계속 흘러요' : '🏆 리그 도전 시작! 시간을 재요', 2600);
    else if (resumed) toast('하던 걸음부터 이어서 해요');
    else if (stale) toast('하던 판을 이어갈 수 없어서 처음부터 시작해요');
  }
  /** 연출 위치를 지금 상태로 바로 맞춘다 */
  function snapVisual() {
    if (!G) return;
    pr = fromR = Math.floor(G.player / G.board.w); pc = fromC = G.player % G.board.w; moveT = 1;
    boxAnim = null; pushPose = 0; bump = 0;
    lids = new Map(G.boxes.map(b => [b, G!.board.goal[b] ? 1 : 0]));
  }
  function showPause() {
    if (phase !== 'play') return;
    phase = 'paused'; queue = []; hold = null;
    const padLabel = () => (padOn ? '🎮 방향 버튼 켜짐' : '🎮 방향 버튼 꺼짐');
    popup(`<h3>멈춤</h3>
      <div class="info">${fmt(stage)}판 · 걸음 <b>${fmt(G?.steps ?? 0)}</b> · 밀기 <b>${fmt(G?.pushes ?? 0)}</b></div>
      <div class="col">
        <button class="btn primary" id="pResume">이어서</button>
        <button class="btn" id="pRestart">처음부터</button>
        <button class="btn" id="pHome">메인으로</button>
        <div class="row"><button class="btn" id="pSound">⚙️ 소리</button><button class="btn" id="pVibe">${vibeOn ? '📳 진동 켜짐' : '📴 진동 꺼짐'}</button></div>
        <button class="btn" id="pPad">${padLabel()}</button>
      </div>
      <div class="note">${run?.league ? '🏆 리그 도전 중 · 메인으로 나가도 시간은 계속 흘러요. 다음에 이어서 해요' : '메인으로 나가도 이 판은 그대로예요. 다음에 이어서 해요'}</div>`, el => {
      el.querySelector('#pResume')!.addEventListener('click', resumePlay);
      el.querySelector('#pRestart')!.addEventListener('click', () => { resumePlay(); doRestart(); });
      el.querySelector('#pHome')!.addEventListener('click', toHome);
      el.querySelector('#pSound')!.addEventListener('click', openSound);
      el.querySelector('#pVibe')!.addEventListener('click', e => {
        vibeOn = !vibeOn; store.set(VIBE_KEY, vibeOn ? '1' : '0');
        (e.currentTarget as HTMLElement).textContent = vibeOn ? '📳 진동 켜짐' : '📴 진동 꺼짐';
        vibe(20);
      });
      el.querySelector('#pPad')!.addEventListener('click', e => {
        padOn = !padOn; store.set(PAD_KEY, padOn ? '1' : '0');
        (e.currentTarget as HTMLElement).textContent = padLabel();
        resize();
      });
    });
  }
  function resumePlay() { closePop(); if (phase === 'paused') phase = 'play'; hud(); }
  document.addEventListener('visibilitychange', () => { if (document.hidden && phase === 'play') showPause(); });

  function showAllCleared() {
    phase = phase === 'home' ? 'home' : 'result';
    bgm('win');
    popup(`<h3>모든 판을 깼어요!</h3>
      <div class="info">새 판이 나오면 이어서 할 수 있어요</div>
      <div class="info">깬 판 <b>${fmt(info.cleared)}</b>판</div>
      <div class="row"><button class="btn primary" id="aHome">메인</button><button class="btn" id="aRank">🏆 랭킹</button></div>`, el => {
      el.querySelector('#aHome')!.addEventListener('click', toHome);
      el.querySelector('#aRank')!.addEventListener('click', () => void waitOn(openRank()));
    });
  }

  // ---------- 판 깨기 ----------
  function onSolved() {
    if (!G || !run) return;
    phase = 'clearing'; queue = []; hold = null; autoQ = '';
    clearT = 0;
    const st = G, r = run;
    const report = makeReport(r, logOf(st));
    // 깨는 연출 전에 먼저 보관 (연출 중에 앱을 닫아도 다음에 보낼 수 있게)
    api.keep(report);
    if (r.league) leagueStop = Date.now();
    if (keepsMoves(r)) clearResume(lsStore, resumeWho(r));
    // 하루 미션은 보통 판만 (리그 판 · 시험 판은 test)
    if (!r.test && LEVELS[r.stage - 1]) watch.update(runStats(LEVELS[r.stage - 1], st));
    $('tip').classList.add('hidden');
    hud();
    const sending = (async () => {
      let res: FinishResult | null = null;
      try { res = await api.finish(report); } catch { res = null; }
      if (res && !res.test) {
        info = { ...info, stage: res.stage, cleared: res.cleared, siaCoins: res.siaCoins || info.siaCoins, pending: api.pendingCount() };
      } else if (!res && !r.test) {
        // 보관만 함: 다음 판은 기기에서 바로 이어서 (보낸 뒤에 서버 진행과 맞춤)
        info = { ...info, stage: Math.max(info.stage, r.stage + 1), cleared: Math.max(info.cleared, r.stage), pending: api.pendingCount() };
      }
      if (res?.missions) {
        mis.set(res.missions);
        if (res.missions.gained) sfx('coin', { delay: 300 });
        // 결과를 기다리는 사이 다음 판을 열었으면 그 판의 알림 기준도 서버 진행으로
        if (G !== st) watch.rebase(res.missions);
      }
      if (G === st) lastResult = res;
      // 리그 판: 결과의 stage · cleared 는 보통 진행 그대로라 info 에 넣지 않는다 (위 !res.test). 홈 카드만 새로
      if (r.league) void refreshLeague();
      if (G === st && (phase as Phase) === 'result') renderResult(st, r, res, false);
      if ((phase as Phase) === 'home') renderHome();
    })().finally(() => { if (finishing === sending) finishing = null; }); // 느린 앞 판이 뒤 판의 표시를 지우지 않게
    finishing = sending;
    // 연출: 모든 상자에서 정령이 튀어나와 뛰논다
    later(STEP_T + 0.15, () => {
      sfx('boxClear'); vibe([30, 40, 30, 40, 80]);
      bgm('win');
      const w = st.board.w;
      st.boxes.forEach((b, i) => {
        const X = (b % w + 0.5) * S, Y = (Math.floor(b / w) + 0.5) * S;
        const k = boxKind(stage, st.board.goals.indexOf(b) >= 0 ? st.board.goals.indexOf(b) : i);
        flyers.push({ k, x: X, y: Y - S * 0.2, y0: Y, vx: (Math.random() < 0.5 ? -1 : 1) * S * (0.02 + Math.random() * 0.03), vy: -S * (0.09 + Math.random() * 0.03), t: 0, delay: i * 0.08 });
        fx.burst(k, X, Y, 14, S);
      });
      fx.sparkle(BW / 2, BH / 2, 50, S);
      // 깨는 순간: 큰 고리 · 번쩍 · 흔들림
      fx.ring(BW / 2, BH / 2, Math.max(BW, BH) * 0.6); fx.ring(BW / 2, BH / 2, Math.max(BW, BH) * 0.35, '255,179,200'); fx.flash(0.3);
      if (!REDUCED) shake = Math.max(shake, 6);
      fx.text(PRAISE[Math.floor(Math.random() * PRAISE.length)], BW / 2, BH * 0.4, Math.min(BW * 0.17, 48), TEXT_PINK, 'praise', 0.55);
      scene.cheer();
      for (const k of new Set(st.boxes.map((_, i) => boxKind(stage, i)))) scene.ability(k, 4);
    });
  }
  /** 결과 창이 처음 뜰 때 한 번: 제목 도장 · 숫자 굴림 · 색종이 (기록 결과가 와서 다시 그릴 때는 조용히) */
  let feted: BoxState | null = null;
  function fete(st: BoxState) {
    if (feted === st) return;
    feted = st;
    const pop = $('pop');
    pop.classList.add('fresh');
    for (const b of pop.querySelectorAll<HTMLElement>('.stats b[data-n]')) countUp(b, Number(b.dataset.n), fmt);
    confetti($('overlay'));
  }
  function showResult() {
    if (!G || !run || phase !== 'clearing') return;
    phase = 'result';
    renderResult(G, run, lastResult, !!finishing);
  }
  function renderResult(st: BoxState, r: StartResult, res: FinishResult | null, waiting: boolean) {
    if (r.league) { renderLeagueResult(st, r, res, waiting); return; }
    let line = '';
    if (r.test) line = '<div class="note">관리자 시험 판이라 진행 · 랭킹 · 해피코인에 들어가지 않아요</div>';
    else if (waiting) line = '<div class="note">기록을 보내는 중…</div>';
    else if (!res) line = '<div class="note">연결이 끊겨 기록을 보관했어요. 나중에 다시 보낼게요</div>';
    else if (!res.verified && (res.reason === 'old rules' || res.reason === 'new levels')) line = '<div class="note bad">새 버전이 있어요. 새로 고침해 주세요</div>';
    else if (!res.verified && (res.lost ?? 0) > 1) line = `<div class="note bad">기록 ${fmt(res.lost!)}개를 서버가 받지 않아 ${fmt(res.stage)}판부터 다시 해요</div>`;
    else if (!res.verified) line = '<div class="note bad">서버가 이 기록을 받지 않았어요</div>';
    else line = `<div class="ranks"><span>전체 <b>${res.rank ? res.rank + '위' : '-'}</b></span><span>이번 주 <b>${res.weekRank ? res.weekRank + '위' : '-'}</b></span></div>`;
    const coin = res?.verified && res.gotCoin ? `<div class="coin">🪙 해피코인 +1 (모두 ${fmt(res.siaCoins)})</div>` : '';
    // 오늘의 미션: 서버가 이 판을 센 결과 (시험 판 · 기다리는 중이면 없음, 못 보낸 판이면 지금까지 진행)
    const today = mis.today();
    const mv = r.test || waiting ? null : (res?.missions ?? (today ? { ...today, gained: 0, newly: [] } : null));
    const misCard = mv ? missionsHtml(mv, misText, { compact: true }) : '';
    // 마지막 판: 서버가 받았을 때(또는 서버 진행이 이미 끝을 넘었을 때)만 '모두 깼어요'
    const last = !r.test && r.stage >= LEVELS.length && !!res && (res.verified || res.stage > LEVELS.length);
    // 두 번째 목표 (화면에만): 이 판의 최소 밀기 · 최소 걸음과 견주기
    const lv = LEVELS[r.stage - 1];
    popup(`<h3>${fmt(r.stage)}판 깼어요!</h3>
      <div class="stats">
        <div><small>판</small><b>${fmt(r.stage)}</b></div>
        <div><small>걸음</small><b data-n="${st.steps}">${fmt(st.steps)}</b></div>
        <div><small>밀기</small><b data-n="${st.pushes}">${fmt(st.pushes)}</b></div>
      </div>
      ${lv ? parHtml(parOf(lv, st)) : ''}
      ${line}${coin}${misCard}
      <div class="row"><button class="btn primary" id="rNext">${r.test ? '메인으로' : last ? '모두 깼어요' : '다음 판 ▶'}</button></div>
      <div class="row"><button class="btn${r.test ? ' hidden' : ''}" id="rHome">메인</button><button class="btn" id="rRank">🏆 랭킹</button></div>`, el => {
      el.querySelector('#rNext')!.addEventListener('click', () => {
        if (r.test) { toHome(); return; }
        if (last) { showAllCleared(); return; }
        void startRun();
      });
      el.querySelector('#rHome')!.addEventListener('click', toHome);
      el.querySelector('#rRank')!.addEventListener('click', () => void waitOn(openRank()));
    });
    fete(st);
    if (opts.solve && !r.test && !last) later(1.6, () => { if (phase === 'result' && G === st) void startRun(); });
  }
  /** 리그 판 결과: 다음 판 · 해피코인 · 순위(보통 랭킹) 없이 리그 기록 줄만 */
  function renderLeagueResult(st: BoxState, r: StartResult, res: FinishResult | null, waiting: boolean) {
    let line = '';
    if (waiting) line = '<div class="note">기록을 보내는 중…</div>';
    else if (!res) line = '<div class="note">연결이 끊겨 기록을 보관했어요. 다음에 들어올 때 다시 보낼게요</div>';
    else if (!res.verified && (res.reason === 'old rules' || res.reason === 'new levels')) line = '<div class="note bad">새 버전이 있어요. 새로 고침해 주세요</div>';
    else if (!res.verified && res.reason === 'too late') line = '<div class="note bad">시작한 지 너무 오래돼 기록되지 않았어요</div>';
    else if (!res.verified) line = '<div class="note bad">서버가 이 기록을 받지 않았어요</div>';
    const time = res?.league?.timeMs != null ? (leagueMod?.leagueTimeText(res.league.timeMs) ?? '') : '';
    popup(`<h3>🏆 리그 ${fmt(r.stage)}판 깼어요!</h3>
      <div class="stats">
        <div><small>시간</small><b>${time || '-'}</b></div>
        <div><small>걸음</small><b>${fmt(st.steps)}</b></div>
        <div><small>밀기</small><b>${fmt(st.pushes)}</b></div>
      </div>
      ${line}<div id="rLeague"></div>
      <div class="row"><button class="btn primary" id="rHome">메인</button><button class="btn" id="rRank">🏆 리그 순위</button></div>`, el => {
      const lg = res?.verified && leagueMod ? leagueMod.puzzleLeagueResultEl(LEAGUE_GAME, res.league ?? null) : null;
      if (lg) el.querySelector('#rLeague')!.replaceWith(lg);
      el.querySelector('#rHome')!.addEventListener('click', toHome);
      el.querySelector('#rRank')!.addEventListener('click', () => {
        if (!leagueMod) { toast('순위를 불러오지 못했어요'); return; }
        leagueMod.openPuzzleLeagueRanking(opts.meId ?? null).catch(() => toast('순위를 불러오지 못했어요'));
      });
    });
    fete(st);
  }
  async function openRank() {
    if (local) { toast('테스트 모드에서는 랭킹이 없어요'); return; }
    if (!(await opts.openRanking())) toast('랭킹을 불러오지 못했어요');
  }

  // ---------- 움직이기 ----------
  const animating = () => moveT < 1;
  function enqueue(d: Dir, max = 2) {
    if (phase !== 'play' || !G) return;
    if (queueFromPath) { queue = []; queueFromPath = false; }
    if (queue.length < max) queue.push(d);
  }
  /** 이 판 기록 길이 상한 (서버 verifyRun 과 같다) */
  const capNow = () => { const lv = LEVELS[stage - 1]; return lv ? logCap(lv) : Infinity; };
  function doStep(d: Dir, dur = STEP_T) {
    if (!G || phase !== 'play') return;
    const prev = G;
    if (G.log.length >= capNow()) {
      // 상한: 더 걸으면 깨도 서버가 받지 않는다 → 되돌리기 · 처음부터만
      queue = []; queueFromPath = false; hold = null; autoQ = '';
      bump = 1; sfx('boxBump'); vibe(8);
      toast('걸음이 너무 많아요. ↩️ 되돌리기나 🔄 처음부터로 다시 해 주세요', 3500);
      return;
    }
    const r = step(G, d);
    facing = DIR_VEC[d];
    if (!r.moved) {
      bump = 1; queue = []; queueFromPath = false;
      // 꾹 누른 채 벽에 막히면 그만 (방향을 바꾸거나 새로 누를 때까지 계속 부딪히지 않게)
      if (hold?.dir === d) hold = null;
      wallDir = d;
      sfx('boxBump'); vibe(8);
      return;
    }
    wallDir = null;
    G = r.state;
    const w = G.board.w;
    fromR = pr; fromC = pc;
    moveT = 0; moveDur = dur;
    if (r.pushed && r.box) {
      boxAnim = { to: r.box.to, from: r.box.from };
      const lid = lids.get(r.box.from) ?? 0; lids.delete(r.box.from); lids.set(r.box.to, lid);
      pushPose = 1;
      sfx('boxPush', { rate: 0.9 + Math.random() * 0.2 }); vibe(15);
      if (r.goalIn) {
        const to = r.box.to, gi = G.board.goals.indexOf(to), k = boxKind(stage, gi);
        later(dur, () => {
          sfx('boxIn'); vibe([20, 30, 25]);
          const X = (to % w + 0.5) * S, Y = (Math.floor(to / w) + 0.5) * S;
          fx.sparkle(X, Y - S * 0.2, 14, S * 0.7);
          fx.burst(k, X, Y - S * 0.2, 6, S);
          fx.ring(X, Y, S * 0.95);
          scene.ability(k, 3);
        });
      }
      if (r.goalOut) sfx('boxOut');
      if (stage === 1) hideTip();
    } else {
      boxAnim = null;
      sfx('boxStep', { volume: 0.5, rate: 0.9 + Math.random() * 0.25 });
    }
    void prev;
    if (stage === 2 && G.steps >= 8) hideTip();
    if (run && keepsMoves(run)) saveResume(lsStore, resumeWho(run), stage, logOf(G), run.run);
    const cap = capNow();
    if (G.log.length < cap * 0.85) capWarned = false;
    else if (!capWarned && G.log.length >= cap * 0.9 && !r.solved) {
      capWarned = true;
      toast('걸음이 아주 많아졌어요. 막혔다면 🔄 처음부터 해 보세요', 3500);
    }
    hud();
    checkStuck(true);
    if (r.solved) onSolved();
  }
  /** 처음 판 도움말을 치우고, 그 자리만큼 판을 다시 키운다 (resize 가 도움말 높이를 빼고 판 크기를 정하므로) */
  function hideTip() {
    const tip = $('tip');
    if (tip.classList.contains('hidden')) return;
    tip.classList.add('hidden');
    resize();
  }
  /**
   * 막힘 알림: 구석뿐 아니라 '죽은 칸'(벽을 따라 갈 곳 없는 칸 포함) 전체 — 다시는 둥지로 못 가는 상자.
   * 구석만 보면 서툰 봇 기준 1~30판 막힘의 32% 를 놓친다 (2 · 5 · 11 · 20판은 하나도 못 알림). 판마다 한 번만 계산.
   */
  const deadOf = new WeakMap<BoxState['board'], boolean[]>();
  function checkStuck(alert: boolean) {
    if (!G) return;
    let dead = deadOf.get(G.board);
    if (!dead) { dead = deadSquares(G.board); deadOf.set(G.board, dead); }
    const now = stuckBoxes(G, 'dead', dead);
    const fresh = now.some(b => !stuck.includes(b));
    stuck = now;
    $('stuckTip').classList.toggle('hidden', !stuck.length || phase === 'clearing');
    $('undoBtn').classList.toggle('nudge', stuck.length > 0);
    if (alert && fresh && stuck.length) { vibe([10, 40, 10]); }
  }
  function doUndo() {
    if (!G || phase !== 'play') return;
    queue = []; queueFromPath = false; autoQ = '';
    const u = undo(G);
    if (!u.undone || !u.dir) return;
    G = u.state;
    const w = G.board.w;
    fromR = pr; fromC = pc; moveT = 0; moveDur = STEP_T * 0.7;
    facing = DIR_VEC[u.dir];
    if (u.box) {
      boxAnim = { to: u.box.to, from: u.box.from };
      const lid = lids.get(u.box.from) ?? 0; lids.delete(u.box.from); lids.set(u.box.to, lid);
    } else boxAnim = null;
    void w;
    sfx('boxUndo'); vibe(6);
    wallDir = null;
    if (run && keepsMoves(run)) saveResume(lsStore, resumeWho(run), stage, logOf(G), run.run);
    hud(); checkStuck(false);
  }
  /** 🔄 / R 을 한 번 누른 때: 걸음이 있는 판은 2초 안에 한 번 더 눌러야 처음부터 (잘못 눌러 다 잃지 않게) */
  let restartArmAt = 0;
  function doRestart() {
    if (!G || phase !== 'play') return;
    queue = []; queueFromPath = false; autoQ = '';
    if (!G.log) return;
    const now = performance.now();
    if (now - restartArmAt > 2000) {
      restartArmAt = now;
      toast('한 번 더 누르면 처음부터 다시 해요', 2000);
      return;
    }
    restartArmAt = 0;
    G = restart(G);
    wallDir = null; capWarned = false;
    snapVisual();
    shake = 4;
    sfx('boxRestart'); vibe(12);
    if (keepsMoves(run)) clearResume(lsStore, resumeWho(run));
    hud(); checkStuck(false);
  }

  /** 눌렀는데 안 되는 까닭 한 줄 (같은 말은 한 번 들어올 때 세 번까지만 — 화면 글만) */
  const whyTold = new Map<string, number>();
  const whyNot = (msg: string) => { const n = whyTold.get(msg) ?? 0; if (n >= 3) return; whyTold.set(msg, n + 1); toast(msg); };
  /** 눌러서 가기: 상자를 밀지 않는 가장 짧은 길. 바로 옆 상자를 누르면 그 상자를 민다 */
  function tapCell(r: number, c: number) {
    if (!G || phase !== 'play') return;
    const { w, h } = G.board;
    if (r < 0 || c < 0 || r >= h || c >= w) return;
    const target = r * w + c;
    const pR = Math.floor(G.player / w), pC = G.player % w;
    if (target === G.player) return;
    if (G.boxes.includes(target)) {
      if (Math.abs(pR - r) + Math.abs(pC - c) === 1) {
        queue = []; queueFromPath = false;
        enqueue(r < pR ? 'u' : r > pR ? 'd' : c < pC ? 'l' : 'r');
        return;
      }
      mark = { r, c, t: 1, ok: false }; shake = 3; sfx('boxBump'); whyNot('상자는 바로 옆 칸에 서서 눌러야 밀어요'); return;
    }
    const path = G.board.cell[target] === FLOOR ? findPath(G, target) : null;
    if (path == null) { mark = { r, c, t: 1, ok: false }; shake = 3; sfx('boxBump'); vibe(8); if (G.board.cell[target] === FLOOR) whyNot('거기까지 가는 길이 막혀 있어요'); return; }
    mark = { r, c, t: 1, ok: true };
    queue = [...path] as Dir[]; queueFromPath = true;
    sfx('tick', { volume: 0.4 });
  }
  function findPath(st: BoxState, to: number): string | null {
    const { w, cell } = st.board;
    const n = cell.length, prev = new Int32Array(n).fill(-1), how: string[] = new Array(n);
    const occ = new Set(st.boxes);
    const q = [st.player]; prev[st.player] = st.player;
    for (let i = 0; i < q.length; i++) {
      const at = q[i];
      if (at === to) break;
      for (const d of ['u', 'd', 'l', 'r'] as Dir[]) {
        const nx = at + DIRS[d][0] * w + DIRS[d][1];
        if (nx < 0 || nx >= n || cell[nx] !== FLOOR || occ.has(nx) || prev[nx] >= 0) continue;
        prev[nx] = at; how[nx] = d; q.push(nx);
      }
    }
    if (prev[to] < 0) return null;
    let s = '';
    for (let i = to; i !== st.player; i = prev[i]) s = how[i] + s;
    return s;
  }

  // ---------- 입력: 밀기(스와이프) · 눌러서 가기 · 꾹 누르기 ----------
  let sw: { id: number; x0: number; y0: number; ax: number; ay: number; dir: Dir | null } | null = null;
  const swipeTh = () => Math.max(14, Math.min(28, S * 0.4));
  cv.addEventListener('pointerdown', e => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    if (phase !== 'play') return;
    e.preventDefault();
    sw = { id: e.pointerId, x0: e.clientX, y0: e.clientY, ax: e.clientX, ay: e.clientY, dir: null };
    try { cv.setPointerCapture(e.pointerId); } catch { /* 그대로 */ }
  });
  cv.addEventListener('pointermove', e => {
    if (!sw || e.pointerId !== sw.id || phase !== 'play') return;
    const dx = e.clientX - sw.ax, dy = e.clientY - sw.ay, th = swipeTh();
    if (Math.abs(dx) < th && Math.abs(dy) < th) return;
    const d: Dir = Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 'r' : 'l') : (dy > 0 ? 'd' : 'u');
    if (d !== sw.dir) {
      // 새 방향: 받아 둔 걸음은 버리고 이 방향으로
      queue = []; queueFromPath = false;
      enqueue(d);
      sw.dir = d;
      hold = { dir: d, at: T0 + HOLD_DELAY };
    } else if (Math.hypot(dx, dy) > th * 1.8) {
      if (wallDir !== d) enqueue(d, 1);
    } else return;
    sw.ax = e.clientX; sw.ay = e.clientY;
  });
  const swEnd = (e: PointerEvent, cancel: boolean) => {
    if (!sw || e.pointerId !== sw.id) return;
    const s = sw; sw = null; hold = null;
    if (cancel || s.dir) return;
    if (Math.hypot(e.clientX - s.x0, e.clientY - s.y0) > swipeTh()) return;
    const rc = cv.getBoundingClientRect();
    tapCell(Math.floor((e.clientY - rc.top) / S), Math.floor((e.clientX - rc.left) / S));
  };
  cv.addEventListener('pointerup', e => swEnd(e, false));
  cv.addEventListener('pointercancel', e => swEnd(e, true));
  cv.addEventListener('lostpointercapture', e => swEnd(e, true));

  // 방향 버튼 (꾹 누르면 이어서)
  for (const b of $('pad').querySelectorAll<HTMLButtonElement>('[data-dir]')) {
    const d = b.dataset.dir as Dir;
    b.addEventListener('pointerdown', e => {
      e.preventDefault();
      if (phase !== 'play') return;
      queue = []; queueFromPath = false; enqueue(d);
      hold = { dir: d, at: T0 + HOLD_DELAY };
      try { b.setPointerCapture(e.pointerId); } catch { /* 그대로 */ }
    });
    const end = () => { if (hold?.dir === d) hold = null; };
    b.addEventListener('pointerup', end); b.addEventListener('pointercancel', end); b.addEventListener('lostpointercapture', end);
    b.addEventListener('contextmenu', e => e.preventDefault());
  }

  // 키보드: 방향키 · WASD, Z/Backspace 되돌리기, R 처음부터, Esc/P 멈춤
  const KEYS: Record<string, Dir> = { ArrowUp: 'u', ArrowDown: 'd', ArrowLeft: 'l', ArrowRight: 'r', w: 'u', s: 'd', a: 'l', d: 'r', W: 'u', S: 'd', A: 'l', D: 'r' };
  addEventListener('keydown', e => {
    if (document.querySelector('.sia-snd-dim')) return;
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (phase === 'paused' && (e.key === 'Escape' || e.key === 'p' || e.key === 'P')) { resumePlay(); e.preventDefault(); return; }
    if (phase !== 'play' || !$('overlay').classList.contains('hidden')) return;
    if (e.key === 'Escape' || e.key === 'p' || e.key === 'P') { showPause(); e.preventDefault(); return; }
    const d = KEYS[e.key];
    if (d) {
      e.preventDefault();
      // 꾹 누르면 브라우저가 키를 반복한다: 앞 걸음이 끝났을 때만 받아 지나치지 않게
      if (e.repeat) { if (!queue.length && wallDir !== d) enqueue(d, 1); }
      else { if (queueFromPath) queue = []; enqueue(d, 3); }
      return;
    }
    if (e.key === 'z' || e.key === 'Z' || e.key === 'Backspace') { e.preventDefault(); doUndo(); return; }
    if ((e.key === 'r' || e.key === 'R') && !e.repeat) { e.preventDefault(); doRestart(); }
  });

  $('pauseBtn').addEventListener('click', () => { sfx('click'); showPause(); });
  $('undoBtn').addEventListener('click', () => doUndo());
  $('restartBtn').addEventListener('click', () => doRestart());
  $('startBtn').addEventListener('click', () => { sfx('click'); void startRun(); });
  $('rankBtn').addEventListener('click', () => { sfx('click'); void waitOn(openRank()); });
  $('soundBtn').addEventListener('click', () => { sfx('click'); openSound(); });
  $('reloadBtn').addEventListener('click', () => location.reload());
  $('howBtn').addEventListener('click', () => {
    sfx('click');
    popup(`<h3>어떻게 해요?</h3>
      <div class="howto in">
        <p>📦 정령을 움직여 상자를 밀어요. 모든 상자를 빛나는 <b>정령 둥지</b>에 넣으면 그 판을 깨요.</p>
        <p>🙅 상자는 <b>밀기만</b> 할 수 있어요. 당길 수 없고, 두 개를 한 번에 밀 수도 없어요.</p>
        <p>↩️ 막히면 <b>되돌리기</b>로 한 걸음씩 돌아가거나 🔄 <b>처음부터</b> 다시 해요.</p>
        <p>👆 판 위를 밀면 그쪽으로 한 칸, 꾹 누르고 있으면 계속 걸어요. 빈 칸을 누르면 그 칸까지 걸어가요.</p>
        <p>⌨️ PC: 방향키 · WASD, Z 되돌리기, R 처음부터</p>
        <p>🏁 판은 1판부터 차례로 이어져요. 깬 판은 다시 할 수 없고, 못 깬 판은 다음에 그 판부터 해요.</p>
      </div>
      <div class="col"><button class="btn primary" id="hClose">알겠어요</button></div>`, el => el.querySelector('#hClose')!.addEventListener('click', closePop));
  });
  $('adminBtn').addEventListener('click', () => {
    sfx('click');
    popup(`<h3>판 고르기</h3>
      <div class="info">관리자 시험 판 (1~${LEVELS.length}) · 진행 · 랭킹 · 해피코인에 들어가지 않아요</div>
      <input class="numin" id="aStage" type="number" inputmode="numeric" min="1" max="${LEVELS.length}" value="${Math.min(LEVELS.length, info.stage)}" aria-label="판 번호" />
      <div class="row"><button class="btn primary" id="aGo">시험하기</button><button class="btn" id="aClose">닫기</button></div>`, el => {
      const inp = el.querySelector<HTMLInputElement>('#aStage')!;
      const go = () => {
        const n = Math.floor(Number(inp.value));
        if (!(n >= 1 && n <= LEVELS.length)) { toast(`1~${LEVELS.length} 사이 번호를 넣어 주세요`); return; }
        void startRun(n);
      };
      el.querySelector('#aGo')!.addEventListener('click', go);
      inp.addEventListener('keydown', e => { if (e.key === 'Enter') go(); });
      el.querySelector('#aClose')!.addEventListener('click', closePop);
    });
  });
  $('themeBtn').addEventListener('click', () => {
    sfx('click');
    void waitOn(openThemes({ api, popup, closePop: () => { closePop(); renderHome(); }, toast, sfx, onCoins: n => { info = { ...info, siaCoins: n }; renderHome(); }, isHome: () => phase === 'home' }));
  });

  // 12월: 메뉴 화면(메인 · 결과 · 멈춤)에서만 눈
  mountSeason({ zIndex: 9, when: () => phase === 'home' || phase === 'paused' || phase === 'result' });

  // ---------- 그리기 ----------
  function drawBoard(T: number, k: number, dt: number) {
    if (!G) return;
    const x = bx, b = G.board, w = b.w;
    x.setTransform(dpr, 0, 0, dpr, 0, 0);
    x.clearRect(0, 0, BW, BH);
    if (shake > 0.3) { x.translate((Math.random() - 0.5) * shake, (Math.random() - 0.5) * shake * 0.6); shake *= Math.pow(0.85, k); } else shake = 0;
    ensureStatic();
    if (staticCv) x.drawImage(staticCv, 0, 0, BW, BH);
    const th = theme();
    // 정령 위치 (걷는 연출)
    if (moveT < 1) moveT = Math.min(1, moveT + dt / moveDur);
    const e = 1 - Math.pow(1 - moveT, 2);
    const tr = Math.floor(G.player / w), tc = G.player % w;
    pr = fromR + (tr - fromR) * e; pc = fromC + (tc - fromC) * e;
    if (moveT >= 1) { pr = tr; pc = tc; boxAnim = null; }
    if (!queue.length && !hold && moveT >= 1) pushPose = Math.max(0, pushPose - 0.08 * k);
    bump = Math.max(0, bump - 0.1 * k);
    // 빈 둥지 빛
    const occ = new Set(G.boxes);
    b.goals.forEach((g, i) => { if (!occ.has(g)) nestGlow(x, (g % w + 0.5) * S, (Math.floor(g / w) + 0.5) * S, S, T, i * 1.7); });
    // 눌러서 가기 표시
    if (mark) {
      mark.t -= 0.04 * k;
      if (mark.t <= 0) mark = null;
      else {
        x.save(); x.globalAlpha = mark.t; x.lineWidth = 3; x.strokeStyle = mark.ok ? WHITE : css(COLOR.lose);
        const rad = S * (0.3 + (1 - mark.t) * 0.15);
        x.beginPath(); x.arc((mark.c + 0.5) * S, (mark.r + 0.5) * S, rad, 0, Math.PI * 2); x.stroke(); x.restore();
      }
    }
    // 상자 · 정령 (아래 줄이 앞에 오게 줄 순서로)
    const warn = stuck.length ? 0.5 + 0.5 * Math.sin(T * 8) : 0;
    const items: { y: number; draw: () => void }[] = [];
    const inPlay = phase !== 'clearing' && phase !== 'result';
    G.boxes.forEach(bi => {
      let r = Math.floor(bi / w), c = bi % w;
      if (boxAnim && boxAnim.to === bi && moveT < 1) {
        const fr = Math.floor(boxAnim.from / w), fc = boxAnim.from % w;
        r = fr + (r - fr) * e; c = fc + (c - fc) * e;
      }
      const target = b.goal[bi] && !(boxAnim && boxAnim.to === bi && moveT < 1) ? 1 : 0;
      let lid = lids.get(bi) ?? target;
      lid += (target - lid) * Math.min(1, 0.16 * k);
      lids.set(bi, lid);
      const gi = b.goals.indexOf(bi);
      const kind = boxKind(stage, gi >= 0 ? gi : 0);
      // 깬 뒤 뚜껑 열기: 마지막 상자가 다 미끄러진 다음부터 (moveT < 1 이면 아직 미는 중)
      const hide = !inPlay && clearT > 0 && moveT >= 1;
      items.push({ y: r, draw: () => drawBox(x, th, (c + 0.5) * S, (r + 0.5) * S, S, hide ? 0.35 : lid, kind, T, stuck.includes(bi) ? warn : 0, XMAS) });
    });
    items.push({ y: pr + 0.01, draw: () => drawPlayer(x, playerKind(stage), (pc + 0.5) * S, (pr + 0.5) * S, S, T, facing, pushPose, moveT < 1 ? moveT : 0, bump, XMAS) });
    items.sort((a, c) => a.y - c.y);
    for (const it of items) it.draw();
    // 판 깨기: 튀어나온 정령들
    flyers = flyers.filter(f => f.t < 1);
    for (const f of flyers) {
      if (f.delay > 0) { f.delay -= dt; continue; }
      f.t += dt / 1.6;
      f.vy += S * 0.006 * k; f.x += f.vx * k; f.y += f.vy * k;
      // 상자 자리를 바닥 삼아 통통 뛰논다 (판 밖으로 나가지 않게)
      if (f.y > f.y0 && f.vy > 0) { f.y = f.y0; f.vy = -S * (0.07 + Math.random() * 0.04); }
      if (f.y < S * 0.35) { f.y = S * 0.35; f.vy = Math.abs(f.vy) * 0.3; }
      if (f.x < S * 0.4 || f.x > BW - S * 0.4) f.vx = -f.vx;
      x.save(); x.globalAlpha = Math.max(0, Math.min(1, (1 - f.t) * 2.5));
      x.translate(f.x, f.y); const s = (S * 0.8) / 50; x.scale(s, s);
      SPR.draw(x, f.k, T * 1.5, null, [Math.sign(f.vx) * 3, 0]);
      x.restore();
    }
    decorateBoard(x, BW, BH, T);
    fx.draw(x, k);
    fx.drawFlash(x, BW, BH, k);
  }

  // ---------- 반복 ----------
  let last = performance.now(), T0 = 0;
  function frame(now: number) {
    const dt = Math.min(0.05, (now - last) / 1000); last = now; T0 += dt;
    const k = dt * 60;
    for (let i = timers.length - 1; i >= 0; i--) if (timers[i].at <= T0) { const t = timers[i]; timers.splice(i, 1); t.fn(); }
    if (G && phase === 'play' && !animating()) {
      if (queue.length) {
        const fromPath = queueFromPath;
        const d = queue.shift()!;
        if (!queue.length) queueFromPath = false;
        doStep(d, fromPath ? PATH_T : STEP_T);
      } else if (hold && T0 >= hold.at) {
        doStep(hold.dir);
      } else if (opts.solve && autoPath) {
        if (!autoQ) autoQ = autoPath(G) ?? '';
        if (autoQ) { const d = autoQ[0] as Dir; autoQ = autoQ.slice(1); doStep(d, STEP_T); }
      }
    }
    if (phase === 'clearing') {
      clearT += dt;
      if (clearT > 1.9) showResult();
    }
    if (run?.league && G && phase !== 'home') {
      const t = leagueClock();
      if (t !== clockText) { clockText = t; $('chapterNum').textContent = t; }
    }
    if (G && phase !== 'home') {
      drawBoard(T0, k, dt);
      if (scene.st.on) { scene.update(dt); scene.draw(); }
    } else if (phase === 'home') {
      drawLogo($<HTMLCanvasElement>('logoArt'), T0, playerKind(info.stage));
    }
    requestAnimationFrame(frame);
  }
  renderHome();
  // 다 깬 채로 다시 연 사람도 밀린 코인을 받게 (refreshInfo 를 거치지 않아도)
  claimOwed();
  noteLost();
  bgm('main');
  // 보낸 것이 있거나 거절돼 버린 것이 있으면 (보관 수가 줄었으면) 서버 값으로 다시 맞춘다
  // 퍼즐 주간리그 카드 (+ ?league=1: 도전 확인 창 · 이어하기)
  if (opts.loadLeague) {
    void refreshLeague().then(() => {
      if (!opts.leagueLink) return;
      try { const u = new URL(location.href); u.searchParams.delete('league'); history.replaceState(history.state, '', u.href); } catch { /* 그대로 */ }
      if (phase === 'home' && leagueMod && leagueSt) {
        const c = leagueMod.leagueChance(leagueSt);
        if (c === 'ready' || c === 'resume') void startLeague();
      }
    });
  }
  const pendingAtBoot = api.pendingCount();
  void api.flush().then(n => { if (n || api.pendingCount() < pendingAtBoot) void refreshInfo(); }).catch(() => {});
  requestAnimationFrame(frame);
  if (local) {
    (window as unknown as Record<string, unknown>).__box = {
      get G() { return G; }, get phase() { return phase; }, get stage() { return stage; }, get result() { return lastResult; },
      step: (d: Dir) => doStep(d), undo: doUndo, restart: doRestart, startRun,
    };
  }
}
