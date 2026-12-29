// 시아블럭스와이프 화면: 메인 → 게임(판 번호 · 움직임 · 남은 솜뭉치 · 판 · 되돌리기/처음부터) → 판 깨기 결과.
// 판은 기기에서 돌고(src/rules.ts = 서버와 같은 규칙), 깨면 끌기 기록을 보내 서버(bls-finish)가 다시 돌려 확정한다.
import { COLOR, css } from '../../../../shared/theme.js';
import { isXmas, mountSeason } from '../../../../shared/season.js';
import {
  applyMove, canStep, clone, cover, LEVELS, LOG_CAP, logOf, MOVE_CAP, movable, parseLevel, parseMoves, restart, spikeUp, stepIn, verifyRun,
  type BlsState, type Dir, type Move, type StepEvent,
} from '../rules.ts';
import { reach } from '../bot.ts';
import { ApiError, LEAGUE_GAME, makeReport, type BlsApi, type BlsInfo, type FinishResult, type LeagueStart, type LeagueStatus, type StartResult } from '../net/api.ts';
import type { PuzzleLeagueModule } from '../net/world.ts';
import { clearResume, loadResume, resumeFits, saveResume } from '../net/resume.ts';
import { createOwedClaimer } from '../net/owed.ts';
import type { MissionView } from '../net/api.ts';
import { createMissionWatch, missionView, rowText, type MissionRow } from '../../../../supabase/functions/_shared/missions.ts';
import { MISSIONS, runStats } from '../../../../supabase/functions/_shared/bls/missions.ts';
import { createMissionStore, missionsHtml, renderHomeMissions } from '../../../../shared/missions-ui.js';
import { artVersion, drawCrate, drawFluff, drawGate, drawPit, drawSpike, isSpike, margins, paintStatic, rgbOf } from './art.ts';
import { confetti, countUp, createFx, REDUCED, setNum } from './fx.ts';
import { drawLogo } from './logo.ts';
import { decorateBoard, theme, themeVersion } from './themes.ts';
import { openThemes } from './theme-shop.ts';
import { parHtml, parOf } from './par.ts';

const GOLD_LIGHT = css(COLOR.primaryLight);
const TEXT_PINK = '#FFB3C8';
const PRAISE = ['좋아요!', '멋져요!', '대단해요!'];
/** 마우스 쓰는 기기: 판 아래에 키 안내 */
const FINE = typeof matchMedia !== 'undefined' && matchMedia('(pointer: fine)').matches;
const XMAS = isXmas();
/** 구덩이가 손가락을 따라 한 칸 가는 시간 (초) · 자동 진행(&solve=1) 은 천천히 */
const STEP_T = 0.035, AUTO_T = 0.07;
/** 삼키는 · 닫히는 · 문에서 나오는 시간 (초) */
const FALL_T = 0.3, CLOSE_T = 0.5, COME_T = 0.25;
const DIR_VEC: Record<Dir, readonly [number, number]> = { u: [-1, 0], d: [1, 0], l: [0, -1], r: [0, 1] };

/** 배우는 판 · 새 장치가 처음 나오는 판의 안내 (판 번호 → 글). 장치 판은 판 데이터에서 찾는다 */
const TIPS = (() => {
  const m = new Map<number, string>([
    [1, '👆 구덩이를 끌어서 같은 색 솜뭉치를 모두 담아요!'],
    [2, '숫자만큼 담으면 구덩이가 사라져요<br/>다른 색 솜뭉치는 지나갈 수 없어요'],
    [3, '큰 구덩이는 자리가 넓어야 움직여요<br/>작은 구덩이로 먼저 길을 열어요'],
  ]);
  const first = (text: string, has: (l: (typeof LEVELS)[number]) => boolean) => { const l = LEVELS.find(has); if (l && !m.has(l.n)) m.set(l.n, text); };
  first('🚪 문 앞이 비면 솜뭉치가 하나씩 나와요', l => !!l.gates?.length);
  first('📦 나무 상자는 바로 옆에서 솜뭉치를 담으면 부서져요', l => l.rows.some(r => /[12]/.test(r)));
  first('↔️ 화살표 구덩이는 그 방향으로만 움직여요', l => l.pits.some(p => p.axis && p.color !== 'z'));
  first('🧊 언 구덩이는 다른 구덩이가 숫자만큼 사라지면 녹아요', l => l.pits.some(p => p.ice));
  first('▭ 회색 막대는 아무것도 담지 않아요. 밀어서 길을 비켜요', l => l.pits.some(p => p.color === 'z'));
  first('❓ 물음표 구덩이는 얼음이 녹아야 색을 알 수 있어요', l => l.pits.some(p => p.hide));
  first('🔺 가시는 한 번 끌 때마다 솟았다 내려갔다 해요', l => l.rows.some(r => /[v^]/.test(r)));
  return m;
})();

interface SoundModule {
  play(name: string, o?: { volume?: number; rate?: number; delay?: number }): void;
  playBgm(game: string, scene?: string): void;
  openSoundSettings(onClose?: () => void): HTMLElement;
}
export interface AppOpts {
  api: BlsApi;
  info: BlsInfo;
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

interface Drag { id: number; p: number; offR: number; offC: number; tr: number; tc: number; path: string; plan: string; planTo: string; ate: number; combo: number; next: number; at0: BlsState }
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
  let info = opts.info;

  // ---------- 소리 · 진동 ----------
  let snd: SoundModule | null = null;
  const sfx = (name: string, o?: { volume?: number; rate?: number; delay?: number }) => { try { snd?.play(name, o); } catch { /* 소리는 없어도 계속 */ } };
  let bgmScene = 'main';
  const bgm = (scene: string) => { bgmScene = scene; try { snd?.playBgm('bls', scene); } catch { /* 배경음은 없어도 계속 */ } };
  opts.loadSound().then(m => { snd = m; bgm(bgmScene); }).catch(() => {});
  const openSound = () => { try { snd?.openSoundSettings(); } catch { /* 없음 */ } };
  const VIBE_KEY = 'sia:bls:vibe';
  let vibeOn = store.get(VIBE_KEY) !== '0';
  const vibe = (p: number | number[]) => { if (!vibeOn) return; try { navigator.vibrate?.(p); } catch { /* 막힌 기기 */ } };

  // ---------- 상태 ----------
  let phase: Phase = 'home';
  let G: BlsState | null = null;
  /** 끝난 움직임과 그 앞 상태 (되돌리기) */
  let hist: { st: BlsState; move: Move }[] = [];
  const movesNow = () => hist.map(h => h.move);
  let run: StartResult | null = null;
  let stage = 1;
  let lastResult: FinishResult | null = null;

  // ---------- 🎯 오늘의 미션 (깬 판만 센다: 서버 bls_finish_verified → _mission_add('bls')) ----------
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
  // 퍼즐 주간리그: 이번 주 리그 게임이 시아블럭스와이프일 때만 leagueSt. 리그 판은 run.league (시험 판처럼 진행 · 랭킹 · 해피코인 없음)
  let leagueMod: PuzzleLeagueModule | null = null;
  let leagueSt: LeagueStatus | null = null;
  /** 리그 판 시계: 서버가 처음 시작한 시각 (기기 시계 기준 ms) · 깼을 때 멈춘 값 */
  let leagueAt = 0, leagueStop: number | null = null, clockText = '';
  /** 하던 판 움직임 기억 열쇠: 리그 판은 보통 판 [이어서] 와 따로 */
  const resumeWho = (r: Pick<StartResult, 'league'> | null) => (r?.league ? `${who}:league` : who);
  /** 움직임을 기억하는 판: 보통 판 · 리그 판 (관리자 시험 판은 아님) */
  const keepsMoves = (r: StartResult | null) => !!r && (!r.test || !!r.league);

  // 연출 상태
  /** 구덩이 그림 위치 (줄 · 칸) · 숫자 튀기 · 들림 */
  let vr: number[] = [], vc: number[] = [], pops: number[] = [], lifts: number[] = [];
  /** 떨어지는 솜뭉치: 구덩이 안의 칸(줄 · 칸)에서 */
  let falls: { p: number; dr: number; dc: number; color: number; t: number }[] = [];
  /** 닫히는 구덩이 */
  let closing: { p: number; r: number; c: number; t: number }[] = [];
  /** 문에서 나오는 중인 칸 → 진행 0~1 과 들어온 방향 */
  let coming = new Map<number, { t: number; side: Dir }>();
  let shakes = new Map<number, number>();
  /** 가시 솟음 0~1 (칸마다) */
  let spikeV: number[] = [];
  let shake = 0, clearT = 0;
  /**
   * 끌고 있는 구덩이. (tr, tc) = 손가락이 바라는 왼쪽 위 자리(소수), plan = 거기로 가는 남은 길.
   * at0 = 끌기 전 상태 (아무것도 안 담고 제자리면 없던 일)
   */
  let drag: Drag | null = null;
  /** 자동 진행 (&solve=1) 남은 움직임 */
  let autoQ: Move[] = [], autoAt = 0;
  /** 풀이기 (개발용): 답 전체를 찾는 쪽만 &solve=1 일 때 쓴다 */
  let autoMoves: ((st: BlsState) => Move[] | null) | null = null;
  if (opts.solve) void import('../bot.ts').then(m => { autoMoves = m.autoMoves; });
  const timers: { at: number; fn: () => void }[] = [];
  const later = (sec: number, fn: () => void) => timers.push({ at: T0 + sec, fn });
  const fx = createFx();

  // ---------- 판 크기 ----------
  const cv = $<HTMLCanvasElement>('board'), bx = cv.getContext('2d')!;
  let dpr = 1, S = 40, BW = 400, BH = 400, ox = 0, oy = 0;
  let staticCv: HTMLCanvasElement | null = null, staticKey = '';
  const safeBottom = () => $('sab')?.offsetHeight ?? 0;
  function resize() {
    dpr = window.devicePixelRatio || 1;
    $('keyHint').classList.toggle('hidden', !FINE);
    if (!G) return;
    const { w, h } = G.board, m = margins(G.board);
    const uw = w + m.l + m.r, uh = h + m.t + m.b;
    const wrapW = Math.min($('game').clientWidth || 400, 456) - 4;
    $('boardWrap').style.marginTop = '0';
    const top = $('boardWrap').getBoundingClientRect().top + scrollY + 10;
    const below = 62 + ($('tip').offsetHeight ? $('tip').offsetHeight + 12 : 0) + (FINE ? 24 : 0) + 18 + safeBottom();
    const availH = Math.max(160, innerHeight - top - below);
    S = Math.max(16, Math.floor(Math.min(wrapW / uw, availH / uh, 68)));
    BW = Math.round(uw * S); BH = Math.round(uh * S); ox = Math.round(m.l * S); oy = Math.round(m.t * S);
    cv.style.width = BW + 'px'; cv.style.height = BH + 'px';
    // 남는 자리는 위아래로 나눠 판을 손이 닿기 좋은 가운데쯤에
    $('boardWrap').style.marginTop = Math.max(0, Math.round((availH - BH) * 0.4)) + 'px';
    const pw = Math.round(BW * dpr), ph = Math.round(BH * dpr);
    if (cv.width !== pw || cv.height !== ph) { cv.width = pw; cv.height = ph; }
    staticKey = '';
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
    x.translate(ox, oy);
    paintStatic(x, G.board, S, theme());
    staticKey = key;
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
    drawLogo($<HTMLCanvasElement>('logoArt'), T0);
  }
  /** 홈의 퍼즐 주간리그 카드 (이번 주 리그 게임이 시아블럭스와이프일 때만) */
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
    setNum($('moveNum'), fmt(hist.length));
    setNum($('leftNum'), fmt(G.fluffs));
    $('undoBtn').toggleAttribute('disabled', !hist.length || phase !== 'play');
    $('restartBtn').toggleAttribute('disabled', !hist.length || phase !== 'play');
  }
  /** 리그 판 HUD 줄: '🏆 리그 ⏱ 1:23' (서버 시작 시각부터, 깨면 멈춤) */
  function leagueClock() {
    const ms = Math.max(0, (leagueStop ?? Date.now()) - leagueAt);
    const sec = Math.floor(ms / 1000);
    return `🏆 리그 ⏱ ${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`;
  }
  function popup(html: string, bind?: (el: HTMLElement) => void) {
    const pop = $('pop'); pop.innerHTML = html; pop.classList.remove('fresh'); const ov = $('overlay'), wasShut = ov.classList.contains('hidden'); ov.classList.remove('hidden');
    if (wasShut) pop.scrollTop = 0; // 앞에 연 창을 내려 둔 자리가 남지 않게 (열린 채 다시 그릴 때는 그대로)
    bind?.(pop);
    for (const b of pop.querySelectorAll('.btn')) b.addEventListener('click', () => sfx('click'), true);
    (pop.querySelector('.btn.primary') as HTMLElement | null)?.focus({ preventScroll: true });
  }
  const closePop = () => $('overlay').classList.add('hidden');

  // ---------- 시작 · 끝 ----------
  function toHome() {
    phase = 'home'; G = null; run = null; hist = []; drag = null; autoQ = []; closePop();
    $('game').classList.add('hidden'); $('home').classList.remove('hidden');
    bgm('main');
    renderHome();
    // 보관했던 판을 보내고 진행 · 해피코인을 서버 값으로 다시 맞춘다
    void (async () => { if (finishing) await finishing; await api.flush().catch(() => 0); await refreshInfo(); void mis.refresh(); await refreshLeague(); })();
  }
  async function refreshInfo() {
    try { info = await api.state(); noteLost(); if (phase === 'home') renderHome(); } catch { return; }
    claimOwed();
  }
  /** 다 깬 뒤 밀린 판 해피코인 (15초 · 하루 한도로 못 받았던 것): 홈이 보이는 동안 60초에 하나씩 (bls_start 를 더 부르지 않으므로. 간격은 net/owed.ts) */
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
    // 서버가 판을 여는 동안: 단추를 잠그고 도는 고리를 보인다 (style.css .btn.wait)
    for (const b of btns) { b.disabled = true; b.classList.add('wait'); }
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
    G = parseLevel(lv); hist = []; drag = null;
    let resumed = false, stale = false;
    if (keepsMoves(r)) {
      // 리그 판은 따로 기억한다 (보통 판 [이어서] 와 섞이지 않게). 리그 판 id 는 그 주 도전 하나라 같은 id 면 그 판
      const saved = loadResume(lsStore, resumeWho(r), stage);
      // 서버가 같은 판 id 를 다시 줬을 때만 (새 판이면 시작 시각이 새것이라 되살린 기록으로 깨면 '너무 빠름')
      if (saved && resumeFits(saved, r)) {
        for (const move of parseMoves(saved.log) ?? []) { const next: BlsState | null = applyMove(G, move); if (!next) break; hist.push({ st: G, move }); G = next; }
        resumed = hist.length > 0;
      } else if (saved) { clearResume(lsStore, resumeWho(r)); stale = !r.league; }
    }
    const lr = r.league ? (r as LeagueStart) : null;
    if (lr) {
      // 시계는 보이기만 한다 (기록 시간은 서버가 잰다). 새로 시작한 판은 기기 시계로 0부터, 이어하기는 서버가 처음 시작한 때부터
      leagueAt = lr.resume ? Math.min(Date.now(), lr.startedAt) : Date.now();
      leagueStop = null; clockText = '';
    }
    lastResult = null; fx.clear(); autoQ = []; timers.length = 0;
    snapVisual();
    phase = 'play';
    $('home').classList.add('hidden'); $('game').classList.remove('hidden');
    resize(); hud(); checkStuck();
    bgm(stage % 10 === 0 ? 'boss' : 'main');
    const tip = $('tip');
    tip.innerHTML = r.test ? '' : TIPS.get(stage) ?? '';
    tip.classList.toggle('hidden', !tip.innerHTML);
    resize();
    // 장 시작 연출
    if (!resumed && !r.test && stage > 1 && (stage - 1) % 10 === 0) {
      later(0.15, () => {
        sfx('blsChapter');
        fx.text(`${Math.ceil(stage / 10)}장 시작!`, BW / 2, BH * 0.42, Math.min(BW * 0.16, 44), GOLD_LIGHT, 'chapter', 0.5);
        fx.sparkle(BW / 2, BH * 0.42, 40, S);
      });
    } else sfx('blsRestart', { volume: 0.6 });
    if (lr) toast(resumed ? '하던 데서 이어서 해요 · 시간은 계속 흘러요' : lr.resume ? '이어서 해요 · 시간은 계속 흘러요' : '🏆 리그 도전 시작! 시간을 재요', 2600);
    else if (resumed) toast('하던 데서 이어서 해요');
    else if (stale) toast('하던 판을 이어갈 수 없어서 처음부터 시작해요');
  }
  /** 연출 위치를 지금 상태로 바로 맞춘다 */
  function snapVisual() {
    if (!G) return;
    vr = G.pr.slice(); vc = G.pc.slice(); pops = vr.map(() => 0); lifts = vr.map(() => 0);
    falls = []; closing = []; coming = new Map(); shakes = new Map();
    spikeV = G.board.kind.map((_, i) => (spikeUp(G!, i) ? 1 : 0));
  }
  function showPause() {
    if (phase !== 'play') return;
    endDrag();
    if ((phase as Phase) !== 'play') return;
    phase = 'paused';
    popup(`<h3>멈춤</h3>
      <div class="info">${fmt(stage)}판 · 움직임 <b>${fmt(hist.length)}</b> · 남은 솜뭉치 <b>${fmt(G?.fluffs ?? 0)}</b></div>
      <div class="col">
        <button class="btn primary" id="pResume">이어서</button>
        <button class="btn" id="pRestart">처음부터</button>
        <button class="btn" id="pHome">메인으로</button>
        <div class="row"><button class="btn" id="pSound">⚙️ 소리</button><button class="btn" id="pVibe">${vibeOn ? '📳 진동 켜짐' : '📴 진동 꺼짐'}</button></div>
      </div>
      <div class="note">${run?.league ? '🏆 리그 도전 중 · 메인으로 나가도 시간은 계속 흘러요. 다음에 이어서 해요' : '메인으로 나가도 이 판은 그대로예요. 다음에 이어서 해요'}</div>`, el => {
      el.querySelector('#pResume')!.addEventListener('click', resumePlay);
      el.querySelector('#pRestart')!.addEventListener('click', () => { resumePlay(); doRestart(true); });
      el.querySelector('#pHome')!.addEventListener('click', toHome);
      el.querySelector('#pSound')!.addEventListener('click', openSound);
      el.querySelector('#pVibe')!.addEventListener('click', e => {
        vibeOn = !vibeOn; store.set(VIBE_KEY, vibeOn ? '1' : '0');
        (e.currentTarget as HTMLElement).textContent = vibeOn ? '📳 진동 켜짐' : '📴 진동 꺼짐';
        vibe(20);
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
      el.querySelector('#aRank')!.addEventListener('click', () => void openRank());
    });
  }

  // ---------- 판 깨기 ----------
  function onSolved() {
    if (!G || !run) return;
    phase = 'clearing'; drag = null; autoQ = [];
    clearT = 0;
    const st = G, r = run, lv = LEVELS[r.stage - 1];
    const report = makeReport(r, logOf(movesNow()));
    // 깨는 연출 전에 먼저 보관 (연출 중에 앱을 닫아도 다음에 보낼 수 있게)
    api.keep(report);
    if (r.league) leagueStop = Date.now();
    if (keepsMoves(r)) clearResume(lsStore, resumeWho(r));
    // 하루 미션은 보통 판만 (리그 판 · 시험 판은 test)
    if (!r.test && lv) { try { watch.update(runStats(lv, verifyRun(r.stage, report))); } catch { /* 알림만 못 함 */ } }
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
    // 연출: 마지막 구덩이가 닫힌 뒤 솜털 폭죽
    later(0.45, () => {
      sfx('blsClear'); vibe([30, 40, 30, 40, 80]);
      bgm('win');
      const cols = st.board.col.filter(c => c > 0);
      cols.forEach((c, i) => later(i * 0.09, () => fx.burst(rgbOf(c), BW * (0.2 + 0.6 * Math.random()), BH * (0.25 + 0.45 * Math.random()), 22, S)));
      fx.sparkle(BW / 2, BH / 2, 50, S);
      fx.ring(BW / 2, BH / 2, Math.max(BW, BH) * 0.6); fx.flash(0.3);
      if (!REDUCED) shake = Math.max(shake, 5);
      fx.text(PRAISE[Math.floor(Math.random() * PRAISE.length)], BW / 2, BH * 0.4, Math.min(BW * 0.17, 48), TEXT_PINK, 'praise', 0.55);
    });
  }
  /** 결과 창이 처음 뜰 때 한 번: 제목 도장 · 숫자 굴림 · 색종이 (기록 결과가 와서 다시 그릴 때는 조용히) */
  let feted: BlsState | null = null;
  function fete(st: BlsState) {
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
  function renderResult(st: BlsState, r: StartResult, res: FinishResult | null, waiting: boolean) {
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
    // 두 번째 목표 (화면에만): 이 판의 기준 움직임과 견주기
    const lv = LEVELS[r.stage - 1];
    popup(`<h3>${fmt(r.stage)}판 깼어요!</h3>
      <div class="stats">
        <div><small>판</small><b>${fmt(r.stage)}</b></div>
        <div><small>움직임</small><b data-n="${st.moves}">${fmt(st.moves)}</b></div>
        <div><small>솜뭉치</small><b data-n="${st.board.init.filter(c => c > 0).length + st.board.gates.reduce((a, g) => a + g.q.length, 0)}">${fmt(st.board.init.filter(c => c > 0).length + st.board.gates.reduce((a, g) => a + g.q.length, 0))}</b></div>
      </div>
      ${lv ? parHtml(parOf(lv, st.moves)) : ''}
      ${line}${coin}${misCard}
      <div class="row"><button class="btn primary" id="rNext">${last ? '모두 깼어요' : '다음 판 ▶'}</button></div>
      <div class="row"><button class="btn" id="rHome">메인</button><button class="btn" id="rRank">🏆 랭킹</button></div>`, el => {
      el.querySelector('#rNext')!.addEventListener('click', () => {
        if (r.test) { toHome(); return; }
        if (last) { showAllCleared(); return; }
        void startRun();
      });
      el.querySelector('#rHome')!.addEventListener('click', toHome);
      el.querySelector('#rRank')!.addEventListener('click', () => void openRank());
    });
    fete(st);
    if (opts.solve && !r.test && !last) later(1.6, () => { if (phase === 'result' && G === st) void startRun(); });
  }
  /** 리그 판 결과: 다음 판 · 해피코인 · 순위(보통 랭킹) 없이 리그 기록 줄만 */
  function renderLeagueResult(st: BlsState, r: StartResult, res: FinishResult | null, waiting: boolean) {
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
        <div><small>움직임</small><b>${fmt(st.moves)}</b></div>
        <div><small>솜뭉치</small><b>${fmt(st.board.init.filter(c => c > 0).length + st.board.gates.reduce((a, g) => a + g.q.length, 0))}</b></div>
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

  // ---------- 움직이기 (끌기) ----------
  const capped = () => hist.length >= MOVE_CAP || logOf(movesNow()).length >= LOG_CAP * 0.95;
  const remember = () => { if (run && keepsMoves(run)) saveResume(lsStore, resumeWho(run), stage, logOf(movesNow()), run.run); };
  const px = (r: number, c: number): [number, number] => [ox + c * S, oy + r * S];

  function beginDrag(id: number, p: number, offR: number, offC: number) {
    if (!G || phase !== 'play' || drag) return;
    if (G.ice[p] > 0) { shakes.set(-1 - p, 1); sfx('blsNope'); vibe(8); toast(`다른 구덩이가 ${G.ice[p]}개 더 사라지면 녹아요`); return; }
    if (capped()) { sfx('blsNope'); toast('움직임이 너무 많아요. 🔄 처음부터 다시 해 주세요', 3500); return; }
    drag = { id, p, offR, offC, tr: G.pr[p], tc: G.pc[p], path: '', plan: '', planTo: '', ate: 0, combo: 0, next: 0, at0: G };
    G = clone(G);
    sfx('blsGrab', { volume: 0.6 }); vibe(6);
  }
  /** 손가락이 바라는 자리로 가는 길: 닿는 자리 가운데 가장 가까운 곳까지 (멀리 돌아가는 길은 가지 않는다) */
  function planTo(st: BlsState, p: number, tr: number, tc: number): string {
    const w = st.board.w, R = Math.round(tr), C = Math.round(tc);
    const far = (pos: number) => Math.abs(Math.floor(pos / w) - R) + Math.abs((pos % w) - C);
    const now = far(st.pr[p] * w + st.pc[p]), rc = reach(st, p, false);
    let best = now, path = '';
    rc.pos.forEach((pos, i) => {
      const d = far(pos);
      if (d < best && rc.path[i].length <= (now - d) + 4) { best = d; path = rc.path[i]; }
    });
    return path;
  }
  /** 프레임마다: 손가락을 따라 한 칸씩 */
  function tickDrag() {
    while (drag && G && phase === 'play' && T0 >= drag.next) {
      const key = `${Math.round(drag.tr)},${Math.round(drag.tc)}`;
      if (drag.planTo !== key) { drag.planTo = key; drag.plan = planTo(G, drag.p, drag.tr, drag.tc); }
      if (!drag.plan) { drag.next = T0; return; }
      const d = drag.plan[0] as Dir;
      drag.plan = drag.plan.slice(1);
      drag.next = Math.max(drag.next, T0 - STEP_T) + STEP_T;
      if (!slide(d)) { drag.plan = ''; return; }
    }
  }
  /** 끌고 있는 구덩이를 한 칸. 막히면 false */
  function slide(d: Dir): boolean {
    if (!G || !drag) return false;
    // 한 번 끌기가 capped 가 남겨 둔 자리(5%)를 넘지 않게
    if (drag.path.length >= LOG_CAP * 0.05 - 2) { endDrag(); return true; }
    const p = drag.p, ev = stepIn(G, p, d);
    if (!ev) return false;
    drag.path += d;
    drag.ate += ev.ate.length;
    show(p, ev);
    if (G.solved || G.pr[p] < 0) endDrag();
    return true;
  }
  /** 한 칸 움직여 생긴 일을 연출로 */
  function show(p: number, ev: StepEvent) {
    if (!G) return;
    const b = G.board, w = b.w, def = b.pits;
    // 닫힌 구덩이는 자리가 지워졌으므로 간 길로 다시 센다
    const at0 = drag ? posAfter(drag.at0, p, drag.path) : [vr[p], vc[p]];
    for (const a of ev.ate) {
      const r = Math.floor(a.at / w), c = a.at % w;
      // 문에서 바로 떨어진 것은 그 칸을 덮은 구덩이가 삼킨다 (끌던 구덩이가 아닐 수도)
      const who = a.gate === undefined ? p : def.findIndex((_, i) => b.col[i] === a.color && (G!.pr[i] >= 0 || ev.closed.includes(i)) && b.cells[i].some(([dr, dc]) => { const [R, C] = i === p ? at0 : G!.pr[i] >= 0 ? [G!.pr[i], G!.pc[i]] : [vr[i], vc[i]]; return Math.round(R) + dr === r && Math.round(C) + dc === c; }));
      const q = who < 0 ? p : who, [R, C] = q === p ? at0 : [vr[q], vc[q]];
      falls.push({ p: q, dr: r - Math.round(R), dc: c - Math.round(C), color: a.color, t: 0 });
      pops[q] = 1;
      if (drag) sfx('blsEat', { rate: Math.min(2, 0.9 + drag.combo++ * 0.06) });
      const [X, Y] = px(r + 0.5, c + 0.5);
      // 담을 때마다 '+1', 한 번 끌어 이어 담으면 '×N' 이 커진다 (보이기만)
      const n = drag ? drag.combo : 1;
      later(FALL_T * 0.6, () => {
        fx.burst(rgbOf(a.color), X, Y, 5 + Math.min(6, n), S);
        if (n >= 2) fx.text(`×${n}`, X, Y - S * 0.45, S * Math.min(0.9, 0.46 + n * 0.04), GOLD_LIGHT, 'combo', 1.5);
        else fx.text('+1', X, Y - S * 0.45, S * 0.42, undefined, undefined, 1.8);
      });
    }
    if (ev.ate.length) vibe(10);
    for (const i of ev.closed) {
      const [R, C] = i === p ? at0 : [vr[i], vc[i]];
      closing.push({ p: i, r: R, c: C, t: -FALL_T * 0.8 });
      later(FALL_T * 0.8, () => {
        sfx('blsClose'); vibe([15, 25, 25]);
        const cs = b.cells[i];
        let mx = 0, my = 0;
        for (const [dr, dc] of cs) { const [X, Y] = px(R + dr + 0.5, C + dc + 0.5); mx += X / cs.length; my += Y / cs.length; fx.sparkle(X, Y, Math.ceil(12 / cs.length), S * 0.8); }
        // 구덩이가 닫히는 순간: 고리 · 번쩍 · 살짝 흔들림
        fx.ring(mx, my, S * 1.7, rgbOf(b.col[i]) || undefined); fx.ring(mx, my, S * 1.1);
        fx.flash(0.16);
        if (!REDUCED) shake = Math.max(shake, 3);
      });
    }
    for (const k of ev.crates) {
      const [X, Y] = px(Math.floor(k.at / w) + 0.5, k.at % w + 0.5);
      shakes.set(k.at, 1); sfx('blsCrate', { rate: 0.9 + Math.random() * 0.2 });
      fx.chips('201,138,69', X, Y, k.hp ? 5 : 14, S);
    }
    for (const g of ev.came) { coming.set(g.at, { t: 0, side: b.gates[g.gate].side }); sfx('blsGate', { volume: 0.7 }); }
    for (const i of ev.closed.length ? G.ice.map((_, j) => j) : []) if (b.pits[i].ice && (G.ice[i] > 0 || ev.thawed.includes(i))) pops[i] = 1;
    for (const i of ev.thawed) {
      later(FALL_T, () => sfx('blsThaw'));
      for (const [dr, dc] of b.cells[i]) { const [X, Y] = px(G.pr[i] + dr + 0.5, G.pc[i] + dc + 0.5); fx.chips('190,230,255', X, Y, 8, S); }
    }
    setNum($('leftNum'), fmt(G.fluffs));
  }
  /** at0 에서 path 만큼 간 왼쪽 위 자리 */
  const posAfter = (st: BlsState, p: number, path: string): [number, number] => {
    let r = st.pr[p], c = st.pc[p];
    for (const d of path) { r += DIR_VEC[d as Dir][0]; c += DIR_VEC[d as Dir][1]; }
    return [r, c];
  };
  /** 손을 뗌 · 구덩이가 닫힘 · 깸: 움직임 하나로 남긴다 */
  function endDrag() {
    if (!drag || !G) { drag = null; return; }
    const { p, at0, ate, path: went } = drag;
    let path = went;
    drag = null;
    if (!ate) {
      // 담은 것이 없으면 왔다 갔다 한 길 대신 가장 짧은 길로 (제자리면 없던 일)
      const rc = reach(at0, p, false), i = rc.pos.indexOf(G.pr[p] * G.board.w + G.pc[p]);
      path = i >= 0 ? rc.path[i] : path;
    }
    if (!path) { G = at0; return; }
    let done = applyMove(at0, { pit: p, path });
    // 짧은 길이 문에서 막 나온 솜뭉치에 걸리면 실제로 간 길 그대로
    if (!done) { path = went; done = applyMove(at0, { pit: p, path }); }
    if (!done) { G = at0; snapVisual(); return; } // 있을 수 없는 일: 기록과 어긋나면 끌기 전으로
    hist.push({ st: at0, move: { pit: p, path } });
    G = done;
    if (stage === 1) hideTip();
    sfx('blsDrop', { volume: 0.5 });
    if (G.solved) { onSolved(); return; }
    if (G.board.kind.some((_, i) => isSpike(G!.board, i))) sfx('blsSpike', { volume: 0.6 });
    remember(); hud(); checkStuck();
  }
  /** 처음 판 도움말을 치우고, 그 자리만큼 판을 다시 키운다 */
  function hideTip() {
    const tip = $('tip');
    if (tip.classList.contains('hidden')) return;
    tip.classList.add('hidden');
    resize();
  }
  /** 어느 구덩이도 못 움직이면 되돌리기를 알린다 */
  function checkStuck() {
    if (!G) return;
    const cov = cover(G), st = G;
    const stuck = !st.solved && !st.pr.some((_, p) => movable(st, p) && (['u', 'd', 'l', 'r'] as Dir[]).some(d => canStep(st, p, d, cov)));
    $('stuckTip').classList.toggle('hidden', !stuck);
    $('undoBtn').classList.toggle('nudge', stuck);
  }
  /** 끌던 것을 없던 일로 */
  function dropDrag() {
    if (!drag) return;
    G = drag.at0; drag = null;
    snapVisual(); hud();
  }
  function doUndo() {
    if (!G || phase !== 'play') return;
    if (drag) { dropDrag(); return; }
    const h = hist.pop();
    if (!h) return;
    autoQ = [];
    const from = [vr.slice(), vc.slice()], was = G;
    G = h.st;
    snapVisual();
    // 그대로 있던 구덩이는 제자리에서, 움직인 구덩이는 미끄러져 돌아온다
    G.pr.forEach((r, p) => { if (r >= 0 && was.pr[p] >= 0) { vr[p] = from[0][p]; vc[p] = from[1][p]; } });
    sfx('blsUndo'); vibe(6);
    remember(); hud(); checkStuck();
  }
  /** 🔄 / R 을 한 번 누른 때: 움직인 판은 2초 안에 한 번 더 눌러야 처음부터 (잘못 눌러 다 잃지 않게) */
  let restartArmAt = 0;
  function doRestart(sure = false) {
    if (!G || phase !== 'play') return;
    dropDrag();
    if (!hist.length) return;
    if (!sure && hist.length > 1 && performance.now() - restartArmAt > 2000) {
      restartArmAt = performance.now();
      toast('한 번 더 누르면 처음부터 시작해요');
      return;
    }
    restartArmAt = 0;
    G = restart(G); hist = []; autoQ = [];
    snapVisual();
    shake = 4;
    sfx('blsRestart'); vibe(12);
    if (keepsMoves(run)) clearResume(lsStore, resumeWho(run));
    hud(); checkStuck();
  }
  /** 자동 진행 (&solve=1): 움직임 하나를 천천히 */
  function playMove(m: Move) {
    if (!G || phase !== 'play' || drag) return;
    beginDrag(-1, m.pit, 0, 0);
    const d = drag as Drag | null;
    if (d) { d.next = Infinity; autoPathQ = m.path; autoAt = T0; }
  }
  let autoPathQ = '';
  function tickAuto() {
    if (!G || phase !== 'play') return;
    if (autoPathQ) {
      if (!drag) { autoPathQ = ''; return; }
      if (T0 < autoAt) return;
      autoAt = T0 + AUTO_T;
      slide(autoPathQ[0] as Dir);
      autoPathQ = autoPathQ.slice(1);
      if (!autoPathQ) { endDrag(); autoAt = T0 + 0.25; }
      return;
    }
    if (!opts.solve || !autoMoves || drag || T0 < autoAt) return;
    if (!autoQ.length) autoQ = autoMoves(G) ?? [];
    const m = autoQ.shift();
    if (m) playMove(m); else autoAt = T0 + 5;
  }

  // ---------- 입력: 끌기 ----------
  const boardAt = (e: PointerEvent) => { const rc = cv.getBoundingClientRect(); return { c: (e.clientX - rc.left - ox) / S, r: (e.clientY - rc.top - oy) / S }; };
  /** 그 자리의 구덩이. 살짝 빗나가도 (반 칸 안) 가장 가까운 것 */
  function pitAt(r: number, c: number): number {
    if (!G) return -1;
    let best = -1, bd = 0.45;
    G.pr.forEach((R, p) => {
      if (R < 0) return;
      for (const [dr, dc] of G!.board.cells[p]) {
        const d = Math.hypot(Math.max(0, R + dr - r, r - (R + dr + 1)), Math.max(0, G!.pc[p] + dc - c, c - (G!.pc[p] + dc + 1)));
        if (d < bd) { bd = d; best = p; }
      }
    });
    return best;
  }
  cv.addEventListener('pointerdown', e => {
    if ((e.pointerType === 'mouse' && e.button !== 0) || phase !== 'play' || drag || !G) return;
    const at = boardAt(e), p = pitAt(at.r, at.c);
    if (p < 0) return;
    e.preventDefault();
    beginDrag(e.pointerId, p, at.r - G.pr[p], at.c - G.pc[p]);
    if (drag) try { cv.setPointerCapture(e.pointerId); } catch { /* 그대로 */ }
  });
  cv.addEventListener('pointermove', e => {
    if (!drag || e.pointerId !== drag.id) return;
    const at = boardAt(e);
    drag.tr = at.r - drag.offR; drag.tc = at.c - drag.offC;
  });
  const dragEnd = (e: PointerEvent) => {
    if (!drag || e.pointerId !== drag.id) return;
    // 빠르게 튕기고 뗀 손가락도 끝까지 따라간다
    for (let i = 0; i < 40 && drag && G; i++) {
      const step = planTo(G, drag.p, drag.tr, drag.tc);
      if (!step || !slide(step[0] as Dir)) break;
    }
    endDrag();
  };
  cv.addEventListener('pointerup', dragEnd);
  cv.addEventListener('pointercancel', dragEnd);
  cv.addEventListener('lostpointercapture', dragEnd);

  // 키보드: Z/Backspace 되돌리기, R 처음부터, Esc/P 멈춤
  addEventListener('keydown', e => {
    if (document.querySelector('.sia-snd-dim')) return;
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const k = e.key.toLowerCase();
    if (phase === 'paused' && (k === 'escape' || k === 'p')) { resumePlay(); e.preventDefault(); return; }
    if (phase !== 'play' || !$('overlay').classList.contains('hidden')) return;
    if (k === 'escape' || k === 'p') { showPause(); e.preventDefault(); return; }
    if (k === 'z' || k === 'backspace') { e.preventDefault(); doUndo(); return; }
    if (k === 'r' && !e.repeat) { e.preventDefault(); doRestart(); }
  });

  $('pauseBtn').addEventListener('click', () => { sfx('click'); showPause(); });
  $('undoBtn').addEventListener('click', () => doUndo());
  $('restartBtn').addEventListener('click', () => doRestart());
  $('startBtn').addEventListener('click', () => { sfx('click'); void startRun(); });
  $('rankBtn').addEventListener('click', () => { sfx('click'); void openRank(); });
  $('soundBtn').addEventListener('click', () => { sfx('click'); openSound(); });
  $('reloadBtn').addEventListener('click', () => location.reload());
  $('howBtn').addEventListener('click', () => {
    sfx('click');
    popup(`<h3>어떻게 해요?</h3>
      <div class="howto in">
        <p>👆 구덩이를 끌면 손가락을 따라 움직여요. <b>같은 색</b> 솜뭉치 위로 지나가면 쏙 담겨요.</p>
        <p>🔢 구덩이의 <b>숫자</b>만큼 담으면 구덩이가 사라져 길이 넓어져요. 솜뭉치를 모두 담으면 그 판을 깨요.</p>
        <p>🚧 다른 색 솜뭉치 · 다른 구덩이 · 벽은 지나갈 수 없어요. 어느 구덩이부터 움직일지 생각해요.</p>
        <p>📦 나무 상자는 바로 옆에서 솜뭉치를 담으면 부서지고, 🧊 언 구덩이는 다른 구덩이가 숫자만큼 사라지면 녹아요.</p>
        <p>↩️ 막히면 <b>되돌리기</b>로 한 번씩 돌아가거나 🔄 <b>처음부터</b> 다시 해요. 시간 제한은 없어요.</p>
        <p>⌨️ PC: 마우스로 끌기, Z 되돌리기, R 처음부터</p>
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
    void openThemes({ api, popup, closePop: () => { closePop(); renderHome(); }, toast, sfx, onCoins: n => { info = { ...info, siaCoins: n }; renderHome(); }, isHome: () => phase === 'home' });
  });

  // 12월: 메뉴 화면(메인 · 결과 · 멈춤)에서만 눈
  mountSeason({ zIndex: 9, when: () => phase === 'home' || phase === 'paused' || phase === 'result' });

  // ---------- 그리기 ----------
  function drawBoard(T: number, k: number, dt: number) {
    if (!G) return;
    const st = G, x = bx, b = st.board, w = b.w, th = theme();
    x.setTransform(dpr, 0, 0, dpr, 0, 0);
    x.clearRect(0, 0, BW, BH);
    x.save();
    if (shake > 0.3) { x.translate((Math.random() - 0.5) * shake, (Math.random() - 0.5) * shake * 0.6); shake *= Math.pow(0.85, k); } else shake = 0;
    ensureStatic();
    if (staticCv) x.drawImage(staticCv, 0, 0, BW, BH);
    x.translate(ox, oy);
    b.kind.forEach((_, i) => {
      if (!isSpike(b, i)) return;
      spikeV[i] += ((spikeUp(st, i) ? 1 : 0) - spikeV[i]) * Math.min(1, 0.25 * k);
      drawSpike(x, i % w, Math.floor(i / w), S, spikeV[i]);
    });
    // 구덩이 자리: 정해진 칸으로 미끄러지고, 끄는 중이면 손가락 쪽으로 조금 더
    const cov = cover(st);
    for (let p = 0; p < vr.length; p++) {
      if (st.pr[p] < 0) continue;
      let r = st.pr[p], c = st.pc[p];
      if (drag?.p === p && drag.id >= 0) {
        const lean = (d: number, neg: Dir, pos: Dir) => { const v = Math.max(-0.5, Math.min(0.5, d)); return Math.abs(v) < 0.02 ? 0 : canStep(st, p, v < 0 ? neg : pos, cov) ? v : v * 0.14; };
        const dr = drag.tr - r, dc = drag.tc - c;
        // 한 번에 한 축만 (대각선으로는 못 들어가므로 모서리가 겹쳐 보이지 않게)
        if (Math.abs(dr) > Math.abs(dc)) r += lean(dr, 'u', 'd'); else c += lean(dc, 'l', 'r');
      }
      const e = Math.min(1, (drag?.p === p ? 0.5 : 0.35) * k);
      vr[p] += (r - vr[p]) * e; vc[p] += (c - vc[p]) * e;
      pops[p] = Math.max(0, pops[p] - 0.09 * k);
      lifts[p] += ((drag?.p === p ? 1 : 0) - lifts[p]) * Math.min(1, 0.3 * k);
    }
    for (const f of falls) f.t += dt / FALL_T;
    falls = falls.filter(f => f.t < 1);
    const pit = (p: number, r: number, c: number, left: number, close: number) => {
      const sh = shakes.get(-1 - p) ?? 0;
      drawPit(x, b.pits[p], b.cells[p], b.col[p], c * S + Math.sin(T * 60) * sh * 3, r * S, S, { left, ice: st.ice[p], lift: lifts[p], pop: pops[p], close, T }, () => {
        for (const f of falls) if (f.p === p) { x.globalAlpha = 1 - f.t * f.t * 0.7; drawFluff(x, f.color, (f.dc + 0.5) * S, (f.dr + 0.5 + f.t * 0.12) * S, S, dpr, { T, seed: 0, scale: 1 - f.t * 0.75 }); x.globalAlpha = 1; }
      });
    };
    for (const q of closing) { q.t += dt; pit(q.p, q.r, q.c, 0, Math.max(0, Math.min(1, q.t / CLOSE_T))); }
    closing = closing.filter(q => q.t < CLOSE_T);
    const order = st.pr.map((_, p) => p).filter(p => st.pr[p] >= 0).sort((a, c) => (drag?.p === a ? 1 : 0) - (drag?.p === c ? 1 : 0));
    for (const p of order) pit(p, vr[p], vc[p], st.left[p], 0);
    for (const [key, v] of shakes) { const n = v - 0.07 * k; if (n <= 0) shakes.delete(key); else shakes.set(key, n); }
    for (const [at, m] of coming) { m.t += dt / COME_T; if (m.t >= 1) coming.delete(at); }
    // 문 (판 밖) → 상자 · 솜뭉치 (위 줄부터)
    b.gates.forEach((g, i) => drawGate(x, g.at % w, Math.floor(g.at / w), g.side, g.q[st.out[i]] ?? null, g.q.length - st.out[i], S, dpr, T, i * 3));
    const hot = drag && b.col[drag.p];
    st.cell.forEach((v, i) => {
      if (!v) return;
      let r = Math.floor(i / w), c = i % w;
      if (v < 0) { drawCrate(x, th, c, r, S, -v, Math.sin(T * 60) * (shakes.get(i) ?? 0) * 3); return; }
      const m = coming.get(i);
      if (m) { const [dr, dc] = DIR_VEC[m.side], q = (1 - m.t) ** 2; r += dr * q; c += dc * q; }
      const happy = hot === v ? 1 : 0;
      const look: [number, number] | undefined = happy && drag ? [Math.max(-1, Math.min(1, vc[drag.p] - c)), Math.max(-1, Math.min(1, vr[drag.p] - r))] : undefined;
      drawFluff(x, v, (c + 0.5) * S, (r + 0.5) * S, S, dpr, { T, seed: i, happy, look, hat: XMAS && i % 7 === 3 });
    });
    x.restore();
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
    tickDrag();
    tickAuto();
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
    } else if (phase === 'home') {
      drawLogo($<HTMLCanvasElement>('logoArt'), T0);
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
    (window as unknown as Record<string, unknown>).__bls = {
      get G() { return G; }, get phase() { return phase; }, get stage() { return stage; }, get result() { return lastResult; },
      get moves() { return movesNow(); }, get geo() { return { S, ox, oy }; }, play: (m: Move) => playMove(m), undo: doUndo, restart: () => doRestart(), startRun,
    };
  }
}
