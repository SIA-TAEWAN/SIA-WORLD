// 시아벌집 화면: 메인 → 게임(판 번호 · 턴 · 내 편:요괴 줄 · 벌집 판 · 되돌리기/처음부터) → 판 깨기 결과 / 실패 창.
// 판은 기기에서 돌고(src/rules.ts = 서버와 같은 규칙), 깨면 내 수 기록을 보내 서버(hive-finish)가 다시 돌려 확정한다.
// 한 턴: 친구 하나를 옆 빈 칸으로 → 그 둘레 요괴가 모두 내 편 → (요괴가 남았으면) 요괴 하나가 움직여 그 둘레 내 편을 뺏는다.
import { COLOR, css } from '../../../../shared/theme.js';
import { mountSeason } from '../../../../shared/season.js';
import {
  ALLY, EMPTY, FOE, LEVELS, OFF, ROCK, TOTEM, WISP, canMove, isDanger, isFoe, logOf, neighbor, parseLevel, parseMoves, replay, step, takesAt,
  type HiveState, type Move,
} from '../rules.ts';
import { ApiError, LEAGUE_GAME, makeReport, type FinishResult, type HiveApi, type HiveInfo, type LeagueStart, type LeagueStatus, type MissionView, type StartResult } from '../net/api.ts';
import type { PuzzleLeagueModule } from '../net/world.ts';
import { clearResume, loadResume, resumeFits, saveResume } from '../net/resume.ts';
import { createOwedClaimer } from '../net/owed.ts';
import { createMissionWatch, missionView, rowText, type MissionRow } from '../../../../supabase/functions/_shared/missions.ts';
import { MISSIONS, runStats } from '../../../../supabase/functions/_shared/hive/missions.ts';
import { createMissionStore, missionsHtml, renderHomeMissions } from '../../../../shared/missions-ui.js';
import {
  bossOf, decoImg, drawFoe, drawHero, drawPop, drawRock, drawSlash, drawTotem, floorImg, onArtLoad, preload, regionName, zodOf,
  type HeroFrame,
} from './art.ts';
import { createFx } from './fx.ts';
import { center, cellAt, fitR, layoutOf, type Layout } from './geom.ts';
import { drawLogo } from './logo.ts';
import { decorateBoard, paintBoard, paintTile, theme, themeVersion } from './themes.ts';
import { openThemes } from './theme-shop.ts';
import { parHtml, parOf } from './par.ts';

const GOLD_LIGHT = css(COLOR.primaryLight), WHITE = css(COLOR.white);
const TEXT_PINK = '#FFB3C8', TEXT_TEAL = '#8ED8CB';
const PRAISE = ['좋아요!', '멋져요!', '대단해요!', '최고예요!'];
/** 마우스 쓰는 기기: 판 아래에 키 안내 */
const FINE = typeof matchMedia !== 'undefined' && matchMedia('(pointer: fine)').matches;
/** 연출 시간 (초): 내 친구 한 칸 · 베기 · 요괴 한 칸 */
const HOP = 0.24, CUT = 0.42, FOE_WAIT = 0.12, FOE_HOP = 0.3;
/** 처음 나오는 칸 종류 안내 (판 번호는 판 목록에서 찾는다) */
const firstWith = (ch: string) => LEVELS.findIndex(l => l.rows.some(r => r.includes(ch))) + 1;
const FIRST_ROCK = firstWith('#'), FIRST_TOTEM = firstWith('s'), FIRST_WISP = firstWith('w');
const FAIL_TITLE: Record<string, string> = { wiped: '앗, 다 쓰러졌어요!', stuck: '꼼짝 못 해요!', time: '해가 졌어요!' };
const FAIL_TEXT: Record<string, string> = {
  wiped: '내 편이 모두 요괴에게 넘어갔어요',
  stuck: '움직일 수 있는 친구가 없어요',
  time: '정해진 턴 안에 요괴를 다 물리치지 못했어요',
};
/** 실패 창의 다음 판 요령 (왜 졌는지 → 무엇을 바꿀지) */
const FAIL_HOW: Record<string, string> = {
  wiped: '💡 빨간 칸(!)은 요괴가 바로 되뺏는 칸이에요. 미끼로 내줄 때만 들어가요',
  stuck: '💡 친구 옆에 빈 칸을 남겨 두면 갇히지 않아요',
  time: '💡 요괴는 베일 자리엔 오지 않아요. 친구 하나를 미끼로 내주면 다가와요',
};
/** 💡 힌트 버튼이 보이는 판 (1장: 처음 배우는 판들. 풀이기가 바로 푸는 작은 판이라 기다림 없음) */
const HINT_UPTO = 10;
/** 요괴가 처음 친구를 뺏을 때 '미끼' 요령을 알려 주는 판 */
const BAIT_UPTO = 5;

interface SoundModule {
  play(name: string, o?: { volume?: number; rate?: number; delay?: number }): void;
  playBgm(game: string, scene?: string): void;
  openSoundSettings(onClose?: () => void): HTMLElement;
}
export interface AppOpts {
  api: HiveApi;
  info: HiveInfo;
  /** 오늘의 미션 (불러오지 못했으면 null — 카드를 숨긴다) */
  missions: MissionView | null;
  local: boolean;
  /** 하던 판 기억 열쇠 (로그인 id, 테스트 모드 'local') */
  who: string;
  /** 풀이기 답으로 자동 진행 (&solve=1) */
  solve: boolean;
  /** 자동 진행이 일부러 지는 수를 둔다 (&solve=lose) */
  lose?: boolean;
  loadSound: () => Promise<SoundModule>;
  worldHome: () => string;
  openRanking: () => Promise<boolean>;
  /** 퍼즐 주간리그 화면 조각 (shared/puzzle-league.js). 테스트 모드 · 로그인 없음은 null = 리그 없음 */
  loadLeague?: (() => Promise<PuzzleLeagueModule>) | null;
  meId?: string | null;
  /** 주소에 ?league=1 (로비 배너): 처음에 리그 도전 확인 창을 연다 */
  leagueLink?: boolean;
}

type Phase = 'home' | 'play' | 'paused' | 'clearing' | 'result' | 'lost';
/** 움직이는 그림 하나 (칸 from → to) */
interface Mover { look: 'hero' | 'foe' | 'wisp' | 'boss'; from: number; to: number; at: number; dur: number; dir: number }
/** 한 턴 전 상태 (되돌리기) */
interface Past { st: HiveState; boss: number }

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
  const bgm = (scene: string) => { bgmScene = scene; try { snd?.playBgm('hive', scene); } catch { /* 배경음은 없어도 계속 */ } };
  opts.loadSound().then(m => { snd = m; bgm(bgmScene); }).catch(() => {});
  const openSound = () => { try { snd?.openSoundSettings(); } catch { /* 없음 */ } };
  const VIBE_KEY = 'sia:hive:vibe';
  let vibeOn = store.get(VIBE_KEY) !== '0';
  const vibe = (p: number | number[]) => { if (!vibeOn) return; try { navigator.vibrate?.(p); } catch { /* 막힌 기기 */ } };

  // ---------- 상태 ----------
  let phase: Phase = 'home';
  /** 지금 판 (규칙 상태) · 처음 상태 · 내 수 · 되돌리기용 지난 상태 */
  let G: HiveState | null = null;
  let G0: HiveState | null = null;
  let moves: Move[] = [];
  let past: Past[] = [];
  let undos = 0;
  let run: StartResult | null = null;
  let stage = 1;
  let lastResult: FinishResult | null = null;

  // ---------- 🎯 오늘의 미션 (깬 판만 센다: 서버 hive_finish_verified → _mission_add('hive')) ----------
  const misText = (m: MissionRow) => rowText(MISSIONS, m);
  const mis = createMissionStore({
    fetch: () => api.missions(),
    empty: day => missionView(MISSIONS, day, {}, [], false, 0, 0, []),
    onUpdate: () => { if (phase === 'home') renderHome(); },
  });
  mis.set(opts.missions);
  let watch = createMissionWatch(MISSIONS, null, () => {});
  let finishing: Promise<void> | null = null;
  // 퍼즐 주간리그: 이번 주 리그 게임이 시아벌집일 때만 leagueSt. 리그 판은 run.league (시험 판처럼 진행 · 랭킹 · 해피코인 없음)
  let leagueMod: PuzzleLeagueModule | null = null;
  let leagueSt: LeagueStatus | null = null;
  let leagueAt = 0, leagueStop: number | null = null, clockText = '';
  const resumeWho = (r: Pick<StartResult, 'league'> | null) => (r?.league ? `${who}:league` : who);
  /** 수를 기억하는 판: 보통 판 · 리그 판 (관리자 시험 판은 아님) */
  const keepsMoves = (r: StartResult | null) => !!r && (!r.test || !!r.league);

  // ---------- 연출 상태 ----------
  /** 보이는 칸 (연출 중에는 규칙 상태보다 늦게 바뀐다) */
  let view: number[] = [];
  /** 친구가 바라보는 쪽 (칸 → 방향 0~5) · 요괴가 왼쪽을 보나 */
  let faces = new Map<number, number>();
  let foeLeft = new Map<number, boolean>();
  /** 대장(장 마지막 판) 이 있는 칸 (-1 = 없음 · 내 편이 됨) */
  let boss = -1;
  /** 그림에서 대장이 서 있는 칸 — 규칙의 boss 는 수를 두자마자 바뀌지만 그림(view)은 연출을 따라 늦게 바뀌므로 따로 둔다.
   *  (boss 로 그리면 대장이 움직이기 전 · 베이기 전에 일반 요괴 그림으로 바뀌어 보였다) */
  let viewBoss = -1;
  let mover: Mover | null = null;
  /** 칸 → 반짝임 시작 시각 · 맞는 모습 끝 시각 · 베기 / 펑 시작 시각 · 공격 자세 끝 시각 */
  const glows = new Map<number, number>();
  const hits = new Map<number, number>();
  let slashes: { cell: number; at: number }[] = [];
  let pops: { cell: number; at: number }[] = [];
  const attackUntil = new Map<number, number>();
  /** 판 흔들림 세기 (그릴 때마다 줄어든다) · 칸 → 내려앉은 시각 (눌렸다 펴지는 그림) · 진 순간 (판이 어두워진다, -1 = 아님) */
  let shake = 0;
  const lands = new Map<number, number>();
  let lostAt = -1;
  const CALM = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
  const rumble = (n: number) => { if (!CALM) shake = Math.max(shake, n); };
  /** 고른 친구 · 갈 수 있는 칸 (위험 · 벨 수) */
  let sel = -1;
  let targets: { to: number; dir: number; danger: boolean; take: number }[] = [];
  /** 연출 중 (입력 막기) */
  let busy = false;
  let clearT = 0;
  const timers: { at: number; fn: () => void }[] = [];
  const later = (sec: number, fn: () => void) => timers.push({ at: T0 + sec, fn });
  const fx = createFx();
  /** 풀이기 (bot.ts) 는 &solve=1 (개발용) 일 때만 따로 불러온다 — 첫 화면 번들에서 뺀다 */
  let autoMove: ((st: HiveState) => Move | null) | null = null;
  let autoAt = 0;
  let botMod: Promise<typeof import('../bot.ts')> | null = null;
  const loadBot = () => (botMod ??= import('../bot.ts'));
  if (opts.solve) void loadBot().then(m => { autoMove = opts.lose ? m.badMove : m.nextMove; });
  /** 💡 힌트가 가리키는 칸 (-1 = 없음) · 이 판에서 미끼 요령을 보였나 */
  let hintTo = -1;
  let baitShown = false;

  // ---------- 판 크기 ----------
  const cv = $<HTMLCanvasElement>('board'), bx = cv.getContext('2d')!;
  let dpr = 1;
  let L: Layout = layoutOf(1, 1, 30);
  let staticCv: HTMLCanvasElement | null = null, staticKey = '';
  /** 멈춘 화면(멈춤 · 결과 · 실패 창 뒤)을 한 번 더 그려야 한다: 크기 · 그림 · 테마가 바뀌었을 때 */
  let needRedraw = false;
  /** 멈춘 화면을 이미 한 번 그렸다 (그 뒤로는 같은 그림이라 건너뛴다) · 그때의 테마 */
  let drewStill = false, stillTheme = -1;
  /** 메인 화면 그림을 마지막으로 그린 때 (ms) */
  let logoAt = 0;
  const safeBottom = () => $('sab')?.offsetHeight ?? 0;
  function resize() {
    dpr = window.devicePixelRatio || 1;
    $('keyHint').classList.toggle('hidden', !FINE);
    if (!G) return;
    const { w, h } = G.geo;
    const wrapW = Math.min($('game').clientWidth || 400, 456) - 20;
    const top = $('boardWrap').getBoundingClientRect().top + scrollY + 10;
    const below = 62 + ($('tip').offsetHeight ? $('tip').offsetHeight + 12 : 0) + (FINE ? 24 : 0) + 18 + safeBottom();
    const availH = Math.max(200, innerHeight - top - below);
    L = layoutOf(w, h, fitR(w, h, wrapW, availH));
    cv.style.width = L.W + 'px'; cv.style.height = L.H + 'px';
    const pw = Math.round(L.W * dpr), ph = Math.round(L.H * dpr);
    if (cv.width !== pw || cv.height !== ph) { cv.width = pw; cv.height = ph; }
    staticKey = '';
    needRedraw = true;
  }
  addEventListener('resize', resize);
  onArtLoad(() => { staticKey = ''; needRedraw = true; });
  // 다른 앱에 다녀오면 휴대폰이 캔버스를 비웠을 수 있다 → 멈춘 화면도 한 번 다시 그린다
  document.addEventListener('visibilitychange', () => { if (!document.hidden) needRedraw = true; });

  /** 움직이지 않는 것: 판 바탕 · 구멍 칸 장식 · 모든 칸(빈 칸 색) · 바위 */
  function ensureStatic() {
    if (!G) return;
    const fl = floorImg(stage), dc = decoImg(stage);
    const key = `${stage}:${L.R}:${dpr}:${themeVersion()}:${fl ? 1 : 0}:${dc ? 1 : 0}`;
    if (staticCv && staticKey === key) return;
    if (!staticCv) staticCv = document.createElement('canvas');
    staticCv.width = Math.round(L.W * dpr); staticCv.height = Math.round(L.H * dpr);
    const x = staticCv.getContext('2d')!;
    x.setTransform(dpr, 0, 0, dpr, 0, 0);
    x.clearRect(0, 0, L.W, L.H);
    const th = theme();
    paintBoard(x, th, L.W, L.H, 14, L.R);
    const cells = G0!.cells;
    // 구멍 칸: 장 장식 그림 (기본 테마만, 칸마다 정해진 그림)
    if (th.floorArt && dc) {
      const cell = dc.naturalWidth / 4;
      cells.forEach((c, i) => {
        if (c !== OFF) return;
        const k = (i * 7 + stage * 3) % 13;
        if (k > 6) return;
        const [cx, cy] = center(L, i), s = L.R * 1.5;
        x.drawImage(dc, (k % 4) * cell, Math.floor(k / 4) * cell, cell, cell, cx - s / 2, cy - s * 0.6, s, s);
      });
    }
    cells.forEach((c, i) => {
      if (c === OFF) return;
      const [cx, cy] = center(L, i);
      if (c === ROCK) {
        paintTile(x, th, 'rock', cx, cy, L.R);
        drawRock(x, cx, cy, L.R * 0.9, th.look === 'gem', th.snow);
      } else paintTile(x, th, 'empty', cx, cy, L.R, fl);
    });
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
    $('homeChapter').textContent = done ? '' : regionName(info.stage);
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
    preload(Math.min(info.stage, LEVELS.length));
    drawLogo($<HTMLCanvasElement>('logoArt'), T0, Math.min(info.stage, LEVELS.length));
  }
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
  /** [도전하기] · [이어하기]: 한 번뿐이라 확인 창을 거친다 */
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
    $('chapterNum').textContent = run?.league ? leagueClock() : run?.test ? '시험 판' : regionName(stage);
    $('turnNum').textContent = `${G.turn}/${G.maxTurns}`;
    const a = count(view, c => c === ALLY), f = count(view, isFoe);
    $('allyNum').textContent = String(a);
    $('foeNum').textContent = String(f);
    $('tugFill').style.width = `${a + f ? Math.round((a / (a + f)) * 100) : 50}%`;
    const can = phase === 'play' && !busy;
    $('undoBtn').toggleAttribute('disabled', !past.length || !can);
    $('restartBtn').toggleAttribute('disabled', !moves.length || !can);
    $('hintBtn').classList.toggle('hidden', !hintOn());
    $('hintBtn').toggleAttribute('disabled', !can);
  }
  const count = (cells: readonly number[], f: (c: number) => boolean) => { let n = 0; for (const c of cells) if (f(c)) n++; return n; };
  /** 💡 힌트: 앞 판들(1장)의 보통 판만 (리그 판은 11판부터라 늘 빠진다) */
  const hintOn = () => !!run && !run.league && stage <= HINT_UPTO;
  function leagueClock() {
    const ms = Math.max(0, (leagueStop ?? Date.now()) - leagueAt);
    const sec = Math.floor(ms / 1000);
    return `🏆 리그 ⏱ ${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`;
  }
  function popup(html: string, bind?: (el: HTMLElement) => void) {
    const pop = $('pop'); pop.classList.remove('fresh'); pop.innerHTML = html; const ov = $('overlay'), wasShut = ov.classList.contains('hidden'); ov.classList.remove('hidden');
    if (wasShut) pop.scrollTop = 0; // 앞에 연 창을 내려 둔 자리가 남지 않게 (열린 채 다시 그릴 때는 그대로)
    bind?.(pop);
    for (const b of pop.querySelectorAll('.btn')) b.addEventListener('click', () => sfx('click'), true);
    (pop.querySelector('.btn.primary') as HTMLElement | null)?.focus({ preventScroll: true });
  }
  const closePop = () => $('overlay').classList.add('hidden');

  // ---------- 시작 · 끝 ----------
  function toHome() {
    phase = 'home'; G = null; G0 = null; run = null; sel = -1; targets = []; busy = false; timers.length = 0; closePop();
    $('game').classList.add('hidden'); $('home').classList.remove('hidden');
    bgm('main');
    renderHome();
    void (async () => { if (finishing) await finishing; await api.flush().catch(() => 0); await refreshInfo(); void mis.refresh(); await refreshLeague(); })();
  }
  async function refreshInfo() {
    try { info = await api.state(); noteLost(); if (phase === 'home') renderHome(); } catch { return; }
    claimOwed();
  }
  /** 다 깬 뒤 밀린 판 해피코인: 홈이 보이는 동안 60초에 하나씩 (net/owed.ts) */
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
    // 서버가 판을 여는 동안 [시작] 단추에 기다림 글 (끝나면 원래 글로)
    const sb = $('startBtn'), sbText = sb.textContent, WAIT = '판을 여는 중…';
    sb.textContent = WAIT;
    const unwait = () => { if (sb.textContent === WAIT) sb.textContent = sbText; };
    const from = phase;
    let r: StartResult;
    try {
      if (finishing) await finishing;
      r = league ? await api.leagueStart() : await api.start(testStage);
    } catch (e) {
      starting = false;
      for (const b of btns) b.disabled = false;
      unwait();
      if (league) { toast(leagueMod?.puzzleLeagueErrorText(e) ?? '리그 판을 시작하지 못했어요', 3500); void refreshLeague(); return; }
      if (e instanceof ApiError && e.message === 'all cleared') { info = { ...info, stage: info.lastStage + 1 }; showAllCleared(); return; }
      toast(e instanceof ApiError && e.message === 'no level' ? '없는 판이에요' : 'HAPPY WORLD에 연결하지 못했어요. 다시 해 주세요');
      return;
    }
    starting = false;
    for (const b of btns) b.disabled = false;
    unwait();
    if (phase !== from) return;
    const lv = LEVELS[r.stage - 1];
    if (!lv) { toast('새 판이 나왔어요. 새로 고침해 주세요'); info = { ...info, lastStage: Math.max(info.lastStage, r.stage) }; if (phase === 'home') renderHome(); return; }
    closePop();
    run = r; stage = r.stage;
    watch = createMissionWatch(MISSIONS, r.test ? null : mis.today(), m => { toast(`🎯 미션 달성! ${misText(m)}`, 2600); sfx('coin', { delay: 200 }); });
    preload(stage);
    G0 = parseLevel(lv.rows, lv.maxTurns);
    G = G0; moves = []; past = []; undos = 0;
    baitShown = false; $('hintBtn').classList.remove('nudge'); $('undoBtn').classList.remove('nudge');
    boss = bossOf(stage) ? G0.cells.findIndex(c => c === FOE) : -1;
    let resumed = false, stale = false;
    if (keepsMoves(r)) {
      const saved = loadResume(lsStore, resumeWho(r), stage);
      if (saved && resumeFits(saved, r)) {
        for (const m of parseMoves(saved.log) ?? []) {
          const s = step(G, m);
          if (!s) break;
          past.push({ st: G, boss });
          boss = bossAfter(boss, s.events);
          G = s.state; moves.push(m);
        }
        resumed = moves.length > 0;
      } else if (saved) { clearResume(lsStore, resumeWho(r)); stale = !r.league; }
    }
    const lr = r.league ? (r as LeagueStart) : null;
    if (lr) { leagueAt = Math.min(Date.now(), lr.startedAt || Date.now()); leagueStop = null; clockText = ''; }
    lastResult = null; fx.clear(); timers.length = 0;
    snapVisual();
    phase = 'play'; busy = false;
    $('home').classList.add('hidden'); $('game').classList.remove('hidden');
    // 안내 (처음 판들 · 바위 · 돌장승 · 도깨비불이 처음 나오는 판)
    const tip = $('tip');
    const tips: string[] = [];
    if (!r.test || r.league) {
      if (stage === 1) tips.push('👆 친구를 눌러 요괴 옆으로 한 칸!', '친구 둘레의 요괴가 모두 내 편이 돼요');
      // 2판은 미끼(빨간 칸으로 가서 일부러 내주기)로만 풀린다 — '빨간 칸 = 피하기'만 알려 주면 턴이 다 된다
      if (stage === 2) tips.push('👹 요괴도 한 칸 와서 옆 친구를 뺏어요 (빨간 칸)', '일부러 내주면 요괴가 다가와요. 그때 다시 베어요!');
      if (stage === FIRST_ROCK) tips.push('🪨 바위 칸에는 아무도 못 들어가요');
      if (stage === FIRST_TOTEM) tips.push('🗿 돌장승은 움직이지 않는 요괴예요. 옆으로 가면 내 편!');
      if (stage === FIRST_WISP) tips.push('🔥 도깨비불은 위험해도 늘 다가와요');
    }
    tip.innerHTML = tips.join('<br/>');
    tip.classList.toggle('hidden', !tips.length);
    resize(); hud();
    bgm(stage % 10 === 0 ? 'boss' : 'main');
    if (!resumed && (stage % 10 === 1 || stage === 1)) {
      later(0.15, () => {
        sfx('boxChapter');
        fx.text(regionName(stage), L.W / 2, L.H * 0.42, Math.min(L.W * 0.09, 34), GOLD_LIGHT, 'chapter', 0.45);
        fx.sparkle(L.W / 2, L.H * 0.42, 36, L.R * 2);
      });
    } else if (stage % 10 === 0 && !resumed) {
      later(0.15, () => { sfx('boxChapter'); fx.text('대장 요괴 등장!', L.W / 2, L.H * 0.42, Math.min(L.W * 0.1, 36), TEXT_TEAL, 'chapter', 0.5); });
    } else sfx('boxRestart', { volume: 0.6 });
    if (lr) toast(resumed ? '하던 수부터 이어서 해요 · 시간은 계속 흘러요' : lr.resume ? '이어서 해요 · 시간은 계속 흘러요' : '🏆 리그 도전 시작! 시간을 재요', 2600);
    else if (resumed) toast('하던 수부터 이어서 해요');
    else if (stale) toast('하던 판을 이어갈 수 없어서 처음부터 시작해요');
  }
  /** 대장 칸 따라가기: 대장이 움직이면 옮기고, 내 편이 되면 -1 */
  function bossAfter(b: number, ev: { took: number[]; foe: { from: number; to: number } | null }): number {
    if (b < 0) return b;
    if (ev.took.includes(b)) return -1;
    if (ev.foe && ev.foe.from === b) return ev.foe.to;
    return b;
  }
  /** 연출 상태를 지금 규칙 상태로 바로 맞춘다 */
  function snapVisual() {
    if (!G) return;
    view = G.cells.slice();
    viewBoss = boss;
    faces = new Map(); foeLeft = new Map();
    glows.clear(); hits.clear(); attackUntil.clear(); slashes = []; pops = [];
    mover = null; sel = -1; targets = []; hintTo = -1;
  }
  function showPause() {
    if (phase !== 'play') return;
    phase = 'paused';
    popup(`<h3>멈춤</h3>
      <div class="info">${fmt(stage)}판 · 턴 <b>${G?.turn ?? 0}/${G?.maxTurns ?? 0}</b> · 되돌리기 <b>${undos}</b></div>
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

  // ---------- 한 턴 ----------
  /** 친구 하나를 옮긴다: 내 칸 연출 → 베기 → 요괴 차례 연출 → 끝 검사 */
  function doMove(m: Move) {
    if (!G || phase !== 'play' || busy) return;
    const r = step(G, m);
    if (!r) return;
    const before = G;
    past.push({ st: G, boss });
    moves.push(m);
    G = r.state;
    const ev = r.events;
    const bossBefore = boss;
    boss = bossAfter(boss, ev);
    busy = true; sel = -1; targets = []; hintTo = -1;
    fx.drop('chapter'); // 판 이름 글자가 이번 턴 글자와 겹치지 않게
    if (run && keepsMoves(run)) saveResume(lsStore, resumeWho(run), stage, logOf(moves), run.run);
    hideTip(stage === 1 || stage === 2);
    // 1) 내 친구 한 칸
    view[ev.from] = EMPTY;
    faces.delete(ev.from);
    mover = { look: 'hero', from: ev.from, to: ev.to, at: T0, dur: HOP, dir: m.dir };
    sfx('boxStep', { volume: 0.7, rate: 0.9 + Math.random() * 0.2 });
    vibe(8);
    // 내 수 뒤 칸 (요괴가 움직이기 전)
    const mid = before.cells.slice();
    mid[ev.to] = ALLY; mid[ev.from] = EMPTY;
    for (const j of ev.took) mid[j] = ALLY;
    later(HOP, () => {
      mover = null;
      view[ev.to] = ALLY; faces.set(ev.to, m.dir);
      glows.set(ev.to, T0);
      land(ev.to);
      if (ev.took.length) {
        attackUntil.set(ev.to, T0 + CUT);
        for (const j of ev.took) { slashes.push({ cell: j, at: T0 }); hits.set(j, T0 + CUT * 0.6); }
        const n = ev.took.length;
        sfx('pangPop', { rate: 0.9 + n * 0.08 }); if (n >= 2) sfx('pangMake', { delay: 120 });
        vibe(n >= 3 ? [20, 30, 40] : 18);
        const [cx, cy] = center(L, ev.to);
        if (n >= 4) rumble(L.R * 0.3);
        if (n >= 2) fx.text(n >= 4 ? '싹쓸이!' : `${n}마리!`, cx, cy - L.R * 1.6, Math.min(L.R * (n >= 4 ? 1.5 : 1.2), 44), n >= 4 ? GOLD_LIGHT : TEXT_PINK, 'turn', 0.7);
        later(CUT * 0.6, () => {
          for (const j of ev.took) {
            view[j] = ALLY; faces.set(j, 1); glows.set(j, T0); hits.delete(j); foeLeft.delete(j);
            if (j === viewBoss) viewBoss = -1;
            const [x, y] = center(L, j);
            pops.push({ cell: j, at: T0 });
            fx.burst('255,143,177', x, y - L.R * 0.4, 10, L.R * 2);
          }
          if (bossBefore >= 0 && ev.took.includes(bossBefore)) {
            fx.drop('turn'); // 'N마리!' 가 대장 글자와 겹치지 않게
            fx.text('대장을 내 편으로!', L.W / 2, L.H * 0.3, Math.min(L.W * 0.09, 32), GOLD_LIGHT, 'boss', 0.6); sfx('boxIn');
            // 대장: 큰 별 무더기 + 번지는 고리 셋 + 번쩍 + 흔들림
            const [bx0, by0] = center(L, bossBefore);
            fx.burst('255,211,77', bx0, by0 - L.R * 0.4, 26, L.R * 2.6, 'star');
            fx.sparkle(bx0, by0 - L.R * 0.4, 30, L.R * 2);
            for (let q = 0; q < 3; q++) later(q * 0.09, () => fx.ring(bx0, by0 - L.R * 0.3, L.R * 0.5, L.R * (2.4 + q * 1.1), q === 1 ? '255,255,255' : '255,211,77', 7 - q * 2, 30));
            fx.flash('255,245,200', 0.45);
            rumble(L.R * 0.45);
            vibe([30, 30, 60]);
          }
          hud();
        });
      }
      hud();
    });
    const t1 = HOP + (ev.took.length ? CUT : 0.05);
    if (G.status === 'won') { later(t1, () => { busy = false; onSolved(); }); return; }
    let t2 = t1;
    const fm = ev.foe;
    if (fm) {
      const kind = mid[fm.from];
      const look: Mover['look'] = kind === WISP ? 'wisp' : fm.from === (ev.took.includes(bossBefore) ? -1 : bossBefore) ? 'boss' : 'foe';
      const [fx0] = center(L, fm.from), [fx1] = center(L, fm.to);
      later(t1 + FOE_WAIT, () => {
        view[fm.from] = EMPTY;
        foeLeft.delete(fm.from);
        if (fm.from === viewBoss) viewBoss = -1;
        mover = { look, from: fm.from, to: fm.to, at: T0, dur: FOE_HOP, dir: 0 };
        sfx('trafficGo', { volume: 0.6 });
      });
      later(t1 + FOE_WAIT + FOE_HOP, () => {
        mover = null;
        view[fm.to] = kind; foeLeft.set(fm.to, fx1 < fx0);
        if (look === 'boss') viewBoss = fm.to;
        glows.set(fm.to, T0);
        land(fm.to);
        if (fm.took.length) {
          for (const j of fm.took) { slashes.push({ cell: j, at: T0 }); hits.set(j, T0 + CUT * 0.6); }
          sfx('trafficThud'); vibe([30, 20, 30]);
          rumble(L.R * (fm.took.length >= 2 ? 0.34 : 0.24));
          fx.flash('110,200,190', 0.16);
          const [cx, cy] = center(L, fm.to);
          fx.text(fm.took.length >= 2 ? `앗! ${fm.took.length}마리 뺏겼어요` : '앗! 뺏겼어요', cx, cy - L.R * 1.6, Math.min(L.R * 1.05, 30), TEXT_TEAL, 'turn', 0.7);
          later(CUT * 0.6, () => {
            for (const j of fm.took) {
              view[j] = FOE; faces.delete(j); glows.set(j, T0); hits.delete(j); foeLeft.set(j, center(L, j)[0] > fx1);
              const [x, y] = center(L, j);
              fx.burst('110,200,190', x, y - L.R * 0.4, 8, L.R * 2);
            }
            hud();
          });
        }
        hud();
      });
      t2 = t1 + FOE_WAIT + FOE_HOP + (fm.took.length ? CUT : 0.05);
    }
    later(t2, () => {
      if (!G) return;
      view = G.cells.slice();
      viewBoss = boss;
      busy = false;
      hud();
      if (G.status === 'lost') onLost();
      else if (fm?.took.length && stage <= BAIT_UPTO && !baitShown) {
        // 처음 뺏긴 순간이 '미끼' 요령을 배우는 때: 요괴가 내 편 옆으로 왔다
        baitShown = true;
        toast('앗, 뺏겼어요! 요괴가 가까이 왔으니 옆으로 가서 다시 베어요', 3600);
      } else if (G.maxTurns - G.turn === 3) toast('⏰ 해가 지기까지 3턴 남았어요', 2200);
    });
    hud();
  }
  /** 처음 판 안내를 치우고 판을 다시 키운다 */
  function hideTip(when: boolean) {
    const tip = $('tip');
    if (!when || tip.classList.contains('hidden')) return;
    if (stage === 2 && moves.length < 2) return;
    tip.classList.add('hidden');
    resize();
  }
  function doUndo(fromLost = false) {
    if (!G || busy || !past.length) return;
    if (phase !== 'play' && !(fromLost && phase === 'lost')) return;
    const p = past.pop()!;
    moves.pop();
    G = p.st; boss = p.boss;
    undos++;
    $('undoBtn').classList.remove('nudge');
    snapVisual();
    phase = 'play';
    sfx('boxUndo'); vibe(6);
    if (run && keepsMoves(run)) saveResume(lsStore, resumeWho(run), stage, logOf(moves), run.run);
    hud();
  }
  /** 🔄 / R: 수가 있는 판은 2초 안에 한 번 더 눌러야 처음부터 (잘못 눌러 다 잃지 않게). sure = 바로 */
  let restartArmAt = 0;
  function doRestart(sure = false) {
    // 멈춤 창 · 실패 창의 [처음부터] 는 턴 연출 중이어도 바로: 남은 연출을 버린다 (이긴 수의 연출은 그대로 두어 판 깨기로 이어지게)
    if (sure && busy && G && G.status !== 'won' && (phase === 'play' || phase === 'lost')) {
      timers.length = 0; busy = false; mover = null; fx.clear();
    }
    if (!G || !G0 || busy) return;
    if (phase !== 'play' && phase !== 'lost') return;
    if (!moves.length && G.status === 'play') return;
    const now = performance.now();
    if (!sure && now - restartArmAt > 2000) {
      restartArmAt = now;
      toast('한 번 더 누르면 처음부터 다시 해요', 2000);
      return;
    }
    restartArmAt = 0;
    G = G0; moves = []; past = [];
    $('undoBtn').classList.remove('nudge');
    boss = bossOf(stage) ? G0.cells.findIndex(c => c === FOE) : -1;
    snapVisual();
    phase = 'play';
    sfx('boxRestart'); vibe(12);
    if (keepsMoves(run)) clearResume(lsStore, resumeWho(run));
    hud();
  }
  /** 칸에 내려앉았다: 살짝 눌렸다 펴지고 발밑에 먼지 */
  function land(i: number) {
    if (CALM) return;
    lands.set(i, T0);
    const [x, y] = center(L, i);
    fx.dust(x, y + L.R * 0.5, L.R * 2);
  }
  function onLost() {
    if (!G) return;
    phase = 'lost';
    sfx('trafficFail'); vibe([60, 40, 60]);
    // 창이 뜨기 전에 판이 먼저 반응한다: 덜컥 흔들리고 어두워진다
    lostAt = T0;
    rumble(L.R * 0.4);
    const reason = G.reason ?? 'wiped';
    // 앞 판에서 지면 💡 힌트 버튼을 눈에 띄게 (누르면 꺼진다)
    if (hintOn()) $('hintBtn').classList.add('nudge');
    later(0.8, () => {
      if (phase !== 'lost') return;
      popup(`<h3>${FAIL_TITLE[reason]}</h3>
        <div class="info">${FAIL_TEXT[reason]}</div>
        <div class="info">${fmt(stage)}판 · ${G!.turn}턴</div>
        <div class="failhow">${FAIL_HOW[reason]}${hintOn() ? '<br/>다시 하기 뒤 막히면 아래 💡 힌트를 눌러 보세요' : ''}</div>
        <div class="col">
          <button class="btn primary" id="fRetry">다시 하기</button>
          <button class="btn" id="fUndo">↩️ 되돌리기 한 번</button>
          <button class="btn" id="fHome">메인</button>
        </div>`, el => {
        el.querySelector('#fRetry')!.addEventListener('click', () => { closePop(); doRestart(true); });
        el.querySelector('#fUndo')!.addEventListener('click', () => { closePop(); doUndo(true); });
        el.querySelector('#fHome')!.addEventListener('click', toHome);
      });
    });
  }

  // ---------- 판 깨기 ----------
  function onSolved() {
    if (!G || !run) return;
    phase = 'clearing';
    clearT = 0;
    const st = G, r = run, mv = moves.slice();
    const report = makeReport(r, logOf(mv));
    api.keep(report);
    if (r.league) leagueStop = Date.now();
    if (keepsMoves(r)) clearResume(lsStore, resumeWho(r));
    const lv = LEVELS[r.stage - 1];
    const v = lv ? replay(lv, mv) : null;
    if (!r.test && lv && v) watch.update(runStats(lv, v));
    $('tip').classList.add('hidden');
    hud();
    finishing = (async () => {
      let res: FinishResult | null = null;
      try { res = await api.finish(report); } catch { res = null; }
      if (res && !res.test) {
        info = { ...info, stage: res.stage, cleared: res.cleared, siaCoins: res.siaCoins || info.siaCoins, pending: api.pendingCount() };
      } else if (!res && !r.test) {
        info = { ...info, stage: Math.max(info.stage, r.stage + 1), cleared: Math.max(info.cleared, r.stage), pending: api.pendingCount() };
      }
      if (res?.missions) {
        mis.set(res.missions);
        if (res.missions.gained) sfx('coin', { delay: 300 });
        if (G !== st) watch.rebase(res.missions);
      }
      if (G === st) lastResult = res;
      if (r.league) void refreshLeague();
      if (G === st && (phase as Phase) === 'result') renderResult(st, r, res, false);
      if ((phase as Phase) === 'home') renderHome();
    })().finally(() => { finishing = null; });
    // 연출: 모두 내 편! 친구들이 칼을 들고 기뻐한다
    later(0.1, () => {
      sfx('boxClear'); vibe([30, 40, 30, 40, 80]);
      bgm('win');
      st.cells.forEach((c, i) => {
        if (c !== ALLY) return;
        attackUntil.set(i, T0 + 1.2 + Math.random() * 0.4);
        const [x, y] = center(L, i);
        fx.burst('255,211,77', x, y - L.R * 0.5, 6, L.R * 2, 'star');
      });
      fx.sparkle(L.W / 2, L.H / 2, 50, L.R * 2);
      // 대장을 잡으며 끝난 판: 칭찬 글자를 '대장을 내 편으로!' 아래에 (겹치지 않게)
      const bossUp = fx.texts.some(t => t.tag === 'boss');
      fx.drop('turn');
      fx.text(PRAISE[Math.floor(Math.random() * PRAISE.length)], L.W / 2, L.H * (bossUp ? 0.66 : 0.4), Math.min(L.W * 0.15, 48), TEXT_PINK, 'praise', 0.55);
    });
  }
  function showResult() {
    if (!G || !run || phase !== 'clearing') return;
    phase = 'result';
    renderResult(G, run, lastResult, !!finishing);
    countStats();
  }
  /** 결과 창 숫자(data-n)를 0 에서 세어 올린다 — 창이 처음 뜰 때 한 번만 (기록 확인 뒤 다시 그릴 때는 그대로) */
  function countStats() {
    if (CALM) return;
    const pop = $('pop');
    pop.classList.add('fresh');
    pop.querySelectorAll<HTMLElement>('.stats b[data-n]').forEach((el, i) => {
      const to = Number(el.dataset.n), unit = el.dataset.unit ?? '';
      if (!(to > 0)) return;
      el.textContent = '0' + unit;
      const t0 = performance.now() + 120 + i * 90;
      const step = (now: number) => {
        if (!el.isConnected) return;
        const t = Math.max(0, Math.min(1, (now - t0) / 520));
        el.textContent = fmt(Math.round(to * (1 - (1 - t) ** 3))) + unit;
        if (t < 1) requestAnimationFrame(step);
      };
      requestAnimationFrame(step);
    });
  }
  /** 결과 숫자: 턴 · 내 편 처음→끝 · 한 번에 가장 많이 벤 수 · 되돌리기 */
  function statsHtml(r: StartResult, extra = '') {
    const lv = LEVELS[r.stage - 1];
    const v = lv ? replay(lv, moves) : null;
    return `<div class="stats four">
        ${extra}<div><small>턴</small><b${v ? ` data-n="${v.turns}"` : ''}>${v ? fmt(v.turns) : '-'}</b></div>
        <div><small>내 편</small><b>${v ? `${v.alliesStart}→${v.alliesEnd}` : '-'}</b></div>
        <div><small>한 번에 최고</small><b${v ? ` data-n="${v.maxTake}" data-unit="마리"` : ''}>${v ? fmt(v.maxTake) + '마리' : '-'}</b></div>
        ${extra ? '' : `<div><small>되돌리기</small><b>${fmt(undos)}</b></div>`}
      </div>`;
  }
  function renderResult(st: HiveState, r: StartResult, res: FinishResult | null, waiting: boolean) {
    if (r.league) { renderLeagueResult(r, res, waiting); return; }
    let line = '';
    if (r.test) line = '<div class="note">관리자 시험 판이라 진행 · 랭킹 · 해피코인에 들어가지 않아요</div>';
    else if (waiting) line = '<div class="note">기록을 보내는 중…</div>';
    else if (!res) line = '<div class="note">연결이 끊겨 기록을 보관했어요. 나중에 다시 보낼게요</div>';
    else if (!res.verified && (res.reason === 'old rules' || res.reason === 'new levels')) line = '<div class="note bad">새 버전이 있어요. 새로 고침해 주세요</div>';
    else if (!res.verified && (res.lost ?? 0) > 1) line = `<div class="note bad">기록 ${fmt(res.lost!)}개를 서버가 받지 않아 ${fmt(res.stage)}판부터 다시 해요</div>`;
    else if (!res.verified) line = '<div class="note bad">서버가 이 기록을 받지 않았어요</div>';
    else line = `<div class="ranks"><span>전체 <b>${res.rank ? res.rank + '위' : '-'}</b></span><span>이번 주 <b>${res.weekRank ? res.weekRank + '위' : '-'}</b></span></div>`;
    const coin = res?.verified && res.gotCoin ? `<div class="coin">🪙 해피코인 +1 (모두 ${fmt(res.siaCoins)})</div>` : '';
    const today = mis.today();
    const mv = r.test || waiting ? null : (res?.missions ?? (today ? { ...today, gained: 0, newly: [] } : null));
    const misCard = mv ? missionsHtml(mv, misText, { compact: true }) : '';
    const last = !r.test && r.stage >= LEVELS.length && !!res && (res.verified || res.stage > LEVELS.length);
    // 두 번째 목표 (화면에만): 이 판의 최소 턴과 견주기
    const lv = LEVELS[r.stage - 1];
    popup(`<h3>${fmt(r.stage)}판 깼어요!</h3>
      ${statsHtml(r)}
      ${lv ? parHtml(parOf(lv, st.turn)) : ''}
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
    if (opts.solve && !r.test && !last) later(1.6, () => { if (phase === 'result' && G === st) void startRun(); });
  }
  function renderLeagueResult(r: StartResult, res: FinishResult | null, waiting: boolean) {
    let line = '';
    if (waiting) line = '<div class="note">기록을 보내는 중…</div>';
    else if (!res) line = '<div class="note">연결이 끊겨 기록을 보관했어요. 다음에 들어올 때 다시 보낼게요</div>';
    else if (!res.verified && (res.reason === 'old rules' || res.reason === 'new levels')) line = '<div class="note bad">새 버전이 있어요. 새로 고침해 주세요</div>';
    else if (!res.verified && res.reason === 'too late') line = '<div class="note bad">시작한 지 너무 오래돼 기록되지 않았어요</div>';
    else if (!res.verified) line = '<div class="note bad">서버가 이 기록을 받지 않았어요</div>';
    const time = res?.league?.timeMs != null ? (leagueMod?.leagueTimeText(res.league.timeMs) ?? '') : '';
    popup(`<h3>🏆 리그 ${fmt(r.stage)}판 깼어요!</h3>
      ${statsHtml(r, `<div><small>시간</small><b>${time || '-'}</b></div>`)}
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
  }
  async function openRank() {
    if (local) { toast('테스트 모드에서는 랭킹이 없어요'); return; }
    if (!(await opts.openRanking())) toast('랭킹을 불러오지 못했어요');
  }

  // ---------- 고르기 · 옮기기 ----------
  function select(i: number) {
    if (!G) return;
    sel = i; hintTo = -1;
    targets = [];
    for (let d = 0; d < 6; d++) {
      const m = { from: i, dir: d };
      if (!canMove(G, m)) continue;
      const to = neighbor(G.geo, i, d);
      targets.push({ to, dir: d, danger: isDanger(G, m), take: takesAt(G.geo, G.cells, to).length });
    }
    if (!targets.length) { toast('이 친구는 옆에 빈 칸이 없어요'); sfx('boxBump'); sel = -1; return; }
    sfx('tick', { volume: 0.5 });
  }
  const canInput = () => !!G && phase === 'play' && !busy && $('overlay').classList.contains('hidden');
  let drag: { id: number; from: number } | null = null;
  const pointCell = (e: PointerEvent) => {
    const rc = cv.getBoundingClientRect();
    return cellAt(L, e.clientX - rc.left, e.clientY - rc.top, i => !!G && G.cells[i] !== OFF);
  };
  cv.addEventListener('pointerdown', e => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    if (!canInput() || !G) return;
    e.preventDefault();
    const i = pointCell(e);
    const t = targets.find(t => t.to === i);
    if (sel >= 0 && t) { doMove({ from: sel, dir: t.dir }); return; }
    if (i >= 0 && G.cells[i] === ALLY) {
      if (sel !== i) select(i);
      drag = { id: e.pointerId, from: i };
      try { cv.setPointerCapture(e.pointerId); } catch { /* 그대로 */ }
      return;
    }
    if (i >= 0 && isFoe(G.cells[i])) {
      const k = G.cells[i];
      toast(k === TOTEM ? '🗿 돌장승: 움직이지 않아요. 옆 칸으로 가면 내 편!' : k === WISP ? '🔥 도깨비불: 위험해도 늘 가까이 와요' : '요괴 옆 빈 칸으로 친구를 옮겨요', 1800);
    }
    // 친구를 고른 채 갈 수 없는 칸을 눌렀다: 왜 안 되는지 한 줄
    if (sel >= 0 && i >= 0 && (G.cells[i] === EMPTY || G.cells[i] === ROCK)) {
      toast(G.cells[i] === ROCK ? '🪨 바위 칸에는 못 들어가요' : '옆 칸으로만 옮길 수 있어요', 1600);
      sfx('boxBump');
    }
    sel = -1; targets = [];
  });
  const dragEnd = (e: PointerEvent, cancel: boolean) => {
    if (!drag || e.pointerId !== drag.id) return;
    const d = drag; drag = null;
    if (cancel || !canInput()) return;
    const i = pointCell(e);
    if (i < 0 || i === d.from || sel !== d.from) return;
    const t = targets.find(t => t.to === i);
    if (t) doMove({ from: d.from, dir: t.dir });
  };
  cv.addEventListener('pointerup', e => dragEnd(e, false));
  cv.addEventListener('pointercancel', e => dragEnd(e, true));

  // 키보드: Z/Backspace 되돌리기, R 처음부터, Esc/P 멈춤
  addEventListener('keydown', e => {
    if (document.querySelector('.sia-snd-dim')) return;
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (phase === 'paused' && (e.key === 'Escape' || e.key === 'p' || e.key === 'P')) { resumePlay(); e.preventDefault(); return; }
    if (phase !== 'play' || !$('overlay').classList.contains('hidden')) return;
    if (e.key === 'Escape' || e.key === 'p' || e.key === 'P') { showPause(); e.preventDefault(); return; }
    if (e.key === 'z' || e.key === 'Z' || e.key === 'Backspace') { e.preventDefault(); doUndo(); return; }
    if ((e.key === 'r' || e.key === 'R') && !e.repeat) { e.preventDefault(); doRestart(); }
  });

  /** 💡 힌트: 지금 상태에서 남은 턴 안에 깨는 풀이의 다음 수를 보여 준다 (친구를 골라 두고 갈 칸을 반짝) */
  let hinting = false;
  async function showHint() {
    if (!canInput() || !G || !hintOn() || hinting) return;
    $('hintBtn').classList.remove('nudge');
    hinting = true;
    const st = G;
    let m: Move | null = null;
    try { const b = await loadBot(); m = b.solveAny(st)?.moves[0] ?? null; } catch { m = null; }
    hinting = false;
    if (G !== st || !canInput()) return;
    if (!m) {
      toast(past.length ? '이대로는 깰 수 없어요. ↩️ 되돌리기로 돌아가 보세요' : '힌트를 찾지 못했어요', 2600);
      if (past.length) $('undoBtn').classList.add('nudge');
      return;
    }
    select(m.from);
    hintTo = neighbor(st.geo, m.from, m.dir);
    const t = targets.find(x => x.to === hintTo);
    sfx('tick');
    toast(t?.danger ? '💡 반짝이는 칸으로! 빨간 칸이지만 미끼가 돼요' : '💡 반짝이는 칸으로 옮겨 보세요', 2400);
  }
  $('hintBtn').addEventListener('click', () => void showHint());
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
        <p>🐾 친구(십이지)를 누르고, 옆 빈 칸을 눌러 <b>한 칸</b> 옮겨요. 끌어서 놓아도 돼요.</p>
        <p>⚔️ 옮긴 친구 <b>둘레의 요괴가 모두</b> 내 편이 돼요. 한 번에 여럿을 노려 보세요!</p>
        <p>👹 그다음 요괴 하나가 한 칸 움직여, 그 둘레의 내 편을 뺏어 가요.</p>
        <p>🟢 초록 칸은 안전, 🔴 빨간 칸은 요괴가 바로 되뺏는 칸이에요. 작은 숫자는 그 칸에서 벨 요괴 수예요.</p>
        <p>🎣 요괴는 베일 자리엔 오지 않아요. 친구 하나를 빨간 칸에 미끼로 내주면 요괴가 다가오고, 그 옆으로 가서 다시 벨 수 있어요.</p>
        <p>🏁 요괴를 모두 내 편으로 만들면 깨요. 내 편이 다 넘어가거나, 움직일 친구가 없거나, 턴이 다 되면 실패예요.</p>
        <p>🪨 바위엔 못 들어가요 · 🗿 돌장승은 움직이지 않아요 · 🔥 도깨비불은 늘 다가와요</p>
        <p>💡 ${HINT_UPTO}판까지는 힌트 버튼이 다음 수를 알려 줘요.</p>
        <p>↩️ 되돌리기는 내 수와 요괴 수를 함께 되돌려요. ⌨️ PC: Z 되돌리기, R 처음부터, Esc 멈춤</p>
        <p>📜 판은 1판부터 차례로 이어져요. 깬 판은 다시 할 수 없고, 못 깬 판은 다음에 그 판부터 해요.</p>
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

  // 계절 꾸미기: 메뉴 화면(메인 · 결과 · 멈춤)에서만
  mountSeason({ zIndex: 9, when: () => phase === 'home' || phase === 'paused' || phase === 'result' });

  // ---------- 그리기 ----------
  const ease = (t: number) => 1 - Math.pow(1 - Math.min(1, Math.max(0, t)), 2);
  function drawBoard(T: number, k: number) {
    if (!G) return;
    const x = bx, th = theme(), R = L.R;
    x.setTransform(dpr, 0, 0, dpr, 0, 0);
    x.clearRect(0, 0, L.W, L.H);
    ensureStatic();
    if (shake > 0.3) { x.translate((Math.random() - 0.5) * shake, (Math.random() - 0.5) * shake * 0.7); shake *= Math.pow(0.86, k); } else shake = 0;
    if (staticCv) x.drawImage(staticCv, 0, 0, L.W, L.H);
    // 내 편 · 요괴 칸 색
    view.forEach((c, i) => {
      if (c === ALLY || isFoe(c)) {
        const [cx, cy] = center(L, i);
        const g = glows.get(i);
        const glow = g != null ? Math.max(0, 0.6 - (T - g) * 1.6) : 0;
        paintTile(x, th, c === ALLY ? 'ally' : 'foe', cx, cy, R, null, glow);
      }
    });
    // 고른 친구 · 갈 수 있는 칸
    if (sel >= 0 && phase === 'play' && !busy) {
      const [sx, sy] = center(L, sel);
      x.save(); x.lineWidth = Math.max(2.5, R * 0.14); x.strokeStyle = GOLD_LIGHT;
      x.globalAlpha = 0.75 + 0.25 * Math.sin(T * 6);
      hexPathAt(x, sx, sy, R * 0.86); x.stroke(); x.restore();
      for (const t of targets) {
        const [cx, cy] = center(L, t.to);
        x.save();
        hexPathAt(x, cx, cy, R * 0.8);
        x.fillStyle = t.danger ? 'rgba(232,106,90,.55)' : 'rgba(76,184,106,.5)'; x.fill();
        x.lineWidth = Math.max(2, R * 0.08); x.strokeStyle = t.danger ? css(COLOR.lose) : css(COLOR.win); x.stroke();
        if (t.danger) {
          x.fillStyle = WHITE; x.font = `${Math.round(R * 0.7)}px sans-serif`; x.textAlign = 'center'; x.textBaseline = 'middle';
          x.fillText('!', cx, cy + R * 0.05);
        }
        if (t.to === hintTo) {
          // 💡 힌트 칸: 금빛 고리가 숨 쉬듯 커졌다 작아진다
          const pulse = 0.92 + 0.12 * Math.sin(T * 7);
          x.lineWidth = Math.max(3, R * 0.16); x.strokeStyle = GOLD_LIGHT;
          hexPathAt(x, cx, cy, R * pulse); x.stroke();
        }
        if (t.take > 0) {
          const bx2 = cx + R * 0.48, by = cy - R * 0.48, br = Math.max(7, R * 0.3);
          x.fillStyle = css(COLOR.primary); x.strokeStyle = css(COLOR.outline); x.lineWidth = 1.5;
          x.beginPath(); x.arc(bx2, by, br, 0, Math.PI * 2); x.fill(); x.stroke();
          x.fillStyle = css(COLOR.ink); x.font = `${Math.round(br * 1.3)}px Jua, sans-serif`; x.textAlign = 'center'; x.textBaseline = 'middle';
          x.fillText(String(t.take), bx2, by + br * 0.06);
        }
        x.restore();
      }
    }
    // 캐릭터 (위 줄부터 = 아래 줄이 앞)
    const zid = zodOf(stage);
    const items: { y: number; draw: () => void }[] = [];
    const heroS = R * 2.45, foeS = R * 1.9, footY = R * 0.55;
    view.forEach((c, i) => {
      if (c !== ALLY && !isFoe(c)) return;
      const [cx, cy] = center(L, i);
      const hit = (hits.get(i) ?? 0) > T;
      if (c === ALLY) {
        const atk = (attackUntil.get(i) ?? 0) > T;
        const frame: HeroFrame = atk ? 'attack' : sel === i ? (Math.floor(T * 6) % 2 ? 'walkA' : 'walkB') : 'stand';
        const dir = faces.get(i) ?? 1;
        const hop = phase === 'clearing' ? Math.abs(Math.sin(T * 7 + i)) * R * 0.25 : 0;
        // 가만히 있을 때 숨쉬기 (발을 붙인 채 아주 조금 늘었다 줄었다) · 막 내려앉았으면 눌렸다 펴진다
        const la = lands.get(i);
        const lt = la != null ? (T - la) / 0.22 : 1;
        const sq = lt < 1 ? Math.sin(lt * Math.PI) * 0.16 * (1 - lt * 0.5) : !CALM && phase === 'play' && !atk ? Math.sin(T * 2.4 + i * 1.7) * 0.018 : 0;
        items.push({ y: cy, draw: () => {
          if (!sq) return drawHero(x, zid, cx, cy + footY - hop, heroS, dir, frame, 1, hit ? 0.6 : 0);
          x.save(); x.translate(cx, cy + footY); x.scale(1 + sq, 1 - sq); x.translate(-cx, -(cy + footY));
          drawHero(x, zid, cx, cy + footY - hop, heroS, dir, frame, 1, hit ? 0.6 : 0);
          x.restore();
        } });
      } else if (c === TOTEM) {
        items.push({ y: cy, draw: () => drawTotem(x, cx, cy + footY, foeS * 1.05, hit) });
      } else {
        const look = c === WISP ? 'wisp' : i === viewBoss ? 'boss' : 'foe';
        const la = lands.get(i);
        const lt = la != null ? (T - la) / 0.22 : 1;
        const sq = lt < 1 ? Math.sin(lt * Math.PI) * 0.16 * (1 - lt * 0.5) : 0;
        items.push({ y: cy, draw: () => {
          if (!sq) return drawFoe(x, stage, look, cx, cy + footY, foeS, T, i * 1.3, hit, 1, foeLeft.get(i) ?? false);
          x.save(); x.translate(cx, cy + footY); x.scale(1 + sq, 1 - sq); x.translate(-cx, -(cy + footY));
          drawFoe(x, stage, look, cx, cy + footY, foeS, T, i * 1.3, hit, 1, foeLeft.get(i) ?? false);
          x.restore();
        } });
      }
    });
    if (mover) {
      const m = mover;
      const t = ease((T - m.at) / m.dur);
      const [x0, y0] = center(L, m.from), [x1, y1] = center(L, m.to);
      const mx = x0 + (x1 - x0) * t, my = y0 + (y1 - y0) * t;
      const arc = Math.sin(t * Math.PI) * R * 0.45;
      if (m.look === 'hero') items.push({ y: my, draw: () => drawHero(x, zid, mx, my + footY - arc, heroS, m.dir, t < 0.5 ? 'walkA' : 'walkB') });
      // 들썩임 박자는 떠난 칸 → 닿는 칸 값으로 이어 준다 (선 그림이 칸마다 i × 1.3 이라 0 으로 두면 떠날 때 · 닿을 때 높이가 툭 바뀐다)
      else items.push({ y: my, draw: () => drawFoe(x, stage, m.look as 'foe' | 'wisp' | 'boss', mx, my + footY - arc, foeS, T, (m.from + (m.to - m.from) * t) * 1.3, false, 1, x1 < x0) });
    }
    items.sort((a, b) => a.y - b.y);
    for (const it of items) it.draw();
    // 베기 · 펑
    if (slashes.length) slashes = slashes.filter(s => T - s.at < 0.45);
    for (const s of slashes) { const [cx, cy] = center(L, s.cell); drawSlash(x, cx, cy - R * 0.3, R, (T - s.at) / 0.45); }
    if (pops.length) pops = pops.filter(p => T - p.at < 0.5);
    for (const p of pops) { const [cx, cy] = center(L, p.cell); drawPop(x, cx, cy - R * 0.3, R, (T - p.at) / 0.5); }
    decorateBoard(x, L.W, L.H, T);
    // 졌을 때: 판이 서서히 어두워진다 (다시 하기 · 되돌리기로 풀린다)
    if (lostAt >= 0) {
      if (phase !== 'lost') lostAt = -1;
      else { x.fillStyle = `rgba(30,20,50,${Math.min(0.42, (T - lostAt) * 0.7)})`; x.fillRect(-20, -20, L.W + 40, L.H + 40); }
    }
    fx.draw(x, k);
    if (lands.size > 24) lands.clear();
  }
  function hexPathAt(x: CanvasRenderingContext2D, cx: number, cy: number, r: number) {
    x.beginPath();
    for (let q = 0; q < 6; q++) {
      const a = Math.PI / 6 + (q * Math.PI) / 3;
      const px = cx + r * Math.cos(a), py = cy + r * Math.sin(a);
      if (q) x.lineTo(px, py); else x.moveTo(px, py);
    }
    x.closePath();
  }

  // ---------- 반복 ----------
  let last = performance.now(), T0 = 0;
  function frame(now: number) {
    const dt = Math.min(0.05, (now - last) / 1000); last = now;
    const k = dt * 60;
    // 멈춤 중에는 연출 시계와 예약 연출을 세운다 (멈춤 창 뒤에서 턴이 끝나 실패 창이 뜨지 않게)
    if (phase !== 'paused') {
      T0 += dt;
      for (let i = timers.length - 1; i >= 0; i--) if (timers[i].at <= T0) { const t = timers[i]; timers.splice(i, 1); t.fn(); }
    }
    if (G && phase === 'play' && !busy && opts.solve && autoMove && T0 > autoAt) {
      const m = autoMove(G);
      autoAt = T0 + 0.35;
      if (m) doMove(m);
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
      // 멈춤 · 결과 · 실패 창이 판을 가리고 있고 남은 연출이 없으면 같은 그림이다 → 한 번만 그리고 쉰다 (창이 닫히거나 크기 · 그림 · 테마가 바뀌면 다시)
      const still = (phase === 'paused' || phase === 'result' || (phase === 'lost' && T0 - lostAt > 0.7)) && !$('overlay').classList.contains('hidden')
        && !fx.busy() && shake === 0 && !slashes.length && !pops.length && !mover;
      if (!still || !drewStill || needRedraw || stillTheme !== themeVersion()) { drawBoard(T0, k); needRedraw = false; stillTheme = themeVersion(); }
      drewStill = still;
    } else if (phase === 'home' && now - logoAt >= 50) {
      // 메인 그림은 느린 흔들림뿐이라 초당 20번이면 충분하다
      logoAt = now;
      drawLogo($<HTMLCanvasElement>('logoArt'), T0, Math.min(info.stage, LEVELS.length));
    }
    requestAnimationFrame(frame);
  }
  renderHome();
  claimOwed();
  noteLost();
  bgm('main');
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
    (window as unknown as Record<string, unknown>).__hive = {
      get G() { return G; }, get phase() { return phase; }, center: (i: number) => center(L, i), get stage() { return stage; }, get result() { return lastResult; }, get busy() { return busy; },
      move: (from: number, dir: number) => doMove({ from, dir }), undo: () => doUndo(true), restart: () => doRestart(true), startRun,
    };
  }
}
