// 시아트래픽 화면: 메인 → 게임(판 번호 · 하트 · 남은 친구 · 판(둘레에 길) · 처음부터) → 판 깨기 결과 / 판 실패.
// 판은 기기에서 돌고(src/rules.ts = 서버와 같은 규칙), 깨면 누르기 기록을 보내 서버(traffic-finish)가 다시 돌려 확정한다.
// 누르면 규칙에는 바로 반영하고(빠르게 연달아 눌러도 씹히지 않게), 걸어 나가기 · 부딪히기 연출은 따로 뒤따라간다.
import { COLOR, css } from '../../../../shared/theme.js';
import { mountSeason } from '../../../../shared/season.js';
import {
  HEARTS, LEVELS, dirFor, friendOf, heads, logOf, parseLevel, pieceAt, replay, restart, tap,
  type Dir, type TrafficState,
} from '../rules.ts';
import { nextTap } from '../bot.ts';
import { ApiError, LEAGUE_GAME, makeReport, type FinishResult, type LeagueStart, type LeagueStatus, type StartResult, type TrafficApi, type TrafficInfo } from '../net/api.ts';
import type { PuzzleLeagueModule } from '../net/world.ts';
import { clearResume, loadResume, resumeFits, saveResume } from '../net/resume.ts';
import { createOwedClaimer } from '../net/owed.ts';
import type { MissionView } from '../net/api.ts';
import { createMissionWatch, missionView, rowText, type MissionRow } from '../../../../supabase/functions/_shared/missions.ts';
import { MISSIONS, runStats } from '../../../../supabase/functions/_shared/traffic/missions.ts';
import { createMissionStore, missionsHtml, renderHomeMissions } from '../../../../shared/missions-ui.js';
import { drawDizzy, drawFriend, faceImg, onArtLoad, preloadFriends } from './art.ts';
import { geoOf, LEAD_SIZE, paintStatic, pushPiece, ROAD, VEC, type Geo, type Sprite } from './board.ts';
import { floorOf, preloadFloor } from './floors.ts';
import { createFx } from './fx.ts';
import { drawLogo } from './logo.ts';
import { decorateBoard, onThemeArt, theme, themeVersion } from './themes.ts';
import { openThemes } from './theme-shop.ts';
import { cleanBadgeHtml, cleanHomeText, cleanStats, loadMarks, markClear, saveMarks } from './clean.ts';

const GOLD_LIGHT = css(COLOR.primaryLight);
const TEXT_PINK = '#FFB3C8';
const PRAISE = ['좋아요!', '멋져요!', '대단해요!'];
/** 마우스 쓰는 기기: 판 아래에 키 안내 */
const FINE = typeof matchMedia !== 'undefined' && matchMedia('(pointer: fine)').matches;
/** 걸어 나가는 빠르기 (칸 / 초) · 부딪히러 가는 빠르기 · 튕겨 돌아오는 빠르기 */
/** 움직임 줄이기 설정: 화면만의 연출(들썩 · 색종이 · 숫자 톡)을 하지 않는다 */
const REDUCED = typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;
/** 출발할 때 폴짝 뛰는 시간 (초) */
const HOP_T = 0.2;
const CONFETTI = ['var(--primary)', 'var(--pink)', 'var(--sky-top)', 'var(--win)', 'var(--white)'];
/** 숫자 톡 (화면만) */
function bump(el: HTMLElement) {
  if (REDUCED || !el.animate) return;
  el.animate([{ transform: 'scale(1)' }, { transform: 'scale(1.35)' }, { transform: 'scale(1)' }], { duration: 240, easing: 'ease-out' });
}
/** 색종이 (판 깨기 창). 끝나면 스스로 지운다 */
function confetti(n: number) {
  if (REDUCED || typeof document === 'undefined' || !document.body.animate) return;
  for (const old of document.querySelectorAll('.confetti')) old.remove();
  const box = document.createElement('div'); box.className = 'confetti'; box.setAttribute('aria-hidden', 'true');
  const W = innerWidth, H = innerHeight;
  for (let i = 0; i < n; i++) {
    const c = document.createElement('i');
    c.style.background = CONFETTI[i % CONFETTI.length];
    if (i % 3 === 0) c.style.borderRadius = '50%';
    box.append(c);
    const x0 = W / 2 + (Math.random() - 0.5) * 80, y0 = H * 0.4;
    const dx = (Math.random() - 0.5) * Math.min(W, 480) * 0.95, up = 90 + Math.random() * 170, rot = (Math.random() - 0.5) * 900;
    c.animate([
      { transform: `translate(${x0}px,${y0}px) rotate(0deg) scale(.4)`, opacity: 1 },
      { transform: `translate(${x0 + dx * 0.7}px,${y0 - up}px) rotate(${rot * 0.5}deg) scale(1)`, opacity: 1, offset: 0.35, easing: 'ease-in' },
      { transform: `translate(${x0 + dx}px,${y0 + H * 0.5}px) rotate(${rot}deg) scale(.9)`, opacity: 0 },
    ], { duration: 1500 + Math.random() * 700, delay: Math.random() * 180, easing: 'cubic-bezier(.2,.7,.4,1)', fill: 'both' });
  }
  document.body.append(box);
  setTimeout(() => box.remove(), 2700);
}
const EXIT_V = 9, BUMP_V = 10, BACK_V = 6;
/** 부딪힌 뒤 멈춰 있는 시간 (초) */
const HIT_HOLD = 0.32;
/** 처음 바위 · 양쪽 친구가 나오는 판 (규칙 안내) */
const FIRST_ROCK = LEVELS.find(l => l.rocks > 0)?.n ?? 0;
const FIRST_BOTH = LEVELS.find(l => /\d\d[hv]\d/.test(l.map))?.n ?? 0;

interface SoundModule {
  play(name: string, o?: { volume?: number; rate?: number; delay?: number }): void;
  playBgm(game: string, scene?: string): void;
  openSoundSettings(onClose?: () => void): HTMLElement;
}
export interface AppOpts {
  api: TrafficApi;
  info: TrafficInfo;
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

type Phase = 'home' | 'play' | 'paused' | 'clearing' | 'failing' | 'failed' | 'result';

/** 조각 하나의 연출 */
type Anim =
  | { kind: 'exit'; dir: Dir; t: number; total: number; dustT: number; edge: number; ex: number; ey: number; out: boolean }
  | { kind: 'bump'; dir: Dir; t: number; reach: number; goT: number; backT: number; hit: boolean; blocker: number | null; hx: number; hy: number };

const store = {
  get(k: string) { try { return localStorage.getItem(k); } catch { return null; } },
  set(k: string, v: string) { try { localStorage.setItem(k, v); } catch { /* 저장 못 함 */ } },
};
const lsStore = {
  getItem: (k: string) => store.get(k),
  setItem: (k: string, v: string) => store.set(k, v),
  removeItem: (k: string) => { try { localStorage.removeItem(k); } catch { /* 그대로 */ } },
};

/** 오늘 빼낸 친구들 (꾸미기만, 기기에만): 한국 날짜가 바뀌면 새로 */
const todayKey = (who: string) => `sia:traffic:today:${who}`;
const kstDay = () => new Date(Date.now() + 9 * 3600_000).toISOString().slice(0, 10);
/** 오늘 빼낸 친구들: ids = 얼굴 (뒤에서 200개만 기억), n = 오늘 빼낸 수 (얼굴 목록이 잘려도 그대로 센다) */
interface Today { ids: string[]; n: number }
function loadToday(who: string): Today {
  try {
    const v = JSON.parse(store.get(todayKey(who)) ?? 'null') as { day?: string; ids?: unknown; n?: unknown } | null;
    if (!v || v.day !== kstDay() || !Array.isArray(v.ids)) return { ids: [], n: 0 };
    const ids = v.ids.filter((s): s is string => typeof s === 'string' && s.length < 12).slice(-200);
    const n = typeof v.n === 'number' && Number.isFinite(v.n) ? Math.max(ids.length, Math.floor(v.n)) : ids.length;
    return { ids, n };
  } catch { return { ids: [], n: 0 }; }
}
function saveToday(who: string, t: Today) { store.set(todayKey(who), JSON.stringify({ day: kstDay(), ids: t.ids.slice(-200), n: t.n })); }

export function startApp(opts: AppOpts) {
  const { api, local, who } = opts;
  const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
  let info = opts.info;

  // ---------- 소리 · 진동 ----------
  let snd: SoundModule | null = null;
  const sfx = (name: string, o?: { volume?: number; rate?: number; delay?: number }) => { try { snd?.play(name, o); } catch { /* 소리는 없어도 계속 */ } };
  let bgmScene = 'main';
  const bgm = (scene: string) => { bgmScene = scene; try { snd?.playBgm('traffic', scene); } catch { /* 배경음은 없어도 계속 */ } };
  opts.loadSound().then(m => { snd = m; bgm(bgmScene); }).catch(() => {});
  const openSound = () => { try { snd?.openSoundSettings(); } catch { /* 없음 */ } };
  const VIBE_KEY = 'sia:traffic:vibe';
  let vibeOn = store.get(VIBE_KEY) !== '0';
  const vibe = (p: number | number[]) => { if (!vibeOn) return; try { navigator.vibrate?.(p); } catch { /* 막힌 기기 */ } };

  // ---------- 상태 ----------
  let phase: Phase = 'home';
  let G: TrafficState | null = null;
  let run: StartResult | null = null;
  let stage = 1;
  let lastResult: FinishResult | null = null;

  // ---------- 🎯 오늘의 미션 (깬 판만 센다: 서버 traffic_finish_verified → _mission_add('traffic')) ----------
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
  // 퍼즐 주간리그: 이번 주 리그 게임이 시아트래픽일 때만 leagueSt. 리그 판은 run.league (시험 판처럼 진행 · 랭킹 · 해피코인 없음).
  // 리그 판은 처음부터(🔄)가 없다 — 하트를 다 잃으면 기록 없이 이번 주 도전 끝
  let leagueMod: PuzzleLeagueModule | null = null;
  let leagueSt: LeagueStatus | null = null;
  /** 리그 판 시계: 서버가 처음 시작한 시각 (기기 시계 기준 ms) · 깼을 때 멈춘 값 */
  let leagueAt = 0, leagueStop: number | null = null, clockText = '';
  /** 하던 판 기록 기억 열쇠: 리그 판은 보통 판 [이어서] 와 따로 */
  const resumeWho = (r: Pick<StartResult, 'league'> | null) => (r?.league ? `${who}:league` : who);
  /** 누르기 기록을 기억하는 판: 보통 판 · 리그 판 (관리자 시험 판은 아님) */
  const keepsMoves = (r: StartResult | null) => !!r && (!r.test || !!r.league);
  /** 조각 번호 → 연출 */
  let anims = new Map<number, Anim>();
  /** 막은 조각 흔들림 */
  let wobble = new Map<number, number>();
  /** 화면에 보이는 하트 (부딪히는 순간에 줄어든다) */
  let shownHearts = HEARTS;
  /** 이번 판에서 나간 친구 (나간 차례, 줄마다 대장 하나) */
  let exited: string[] = [];
  let today = loadToday(who);
  /** 무충돌로 깬 판 (화면 · 이 기기에만, ui/clean.ts): 판마다 한 글자 */
  let cleanMarks = loadMarks(store, who);
  /** 판 깨기: 나간 친구들이 둘레 길을 한 바퀴 */
  let parade: { t: number; ids: string[]; dur: number } | null = null;
  let clearWait = 0;
  let shake = 0;
  /** 부딪히지 않고 이어서 빼낸 수 (화면 칭찬용, 기록에는 들어가지 않는다) */
  let streak = 0;
  /** 화면에 보이던 남은 친구 수 (줄어들 때 숫자가 톡) */
  let shownLeft = -1;
  let autoT = 0;
  const timers: { at: number; fn: () => void }[] = [];
  const later = (sec: number, fn: () => void) => timers.push({ at: T0 + sec, fn });
  const fx = createFx();
  const idOf = (i: number) => (G ? friendOf(stage, i, G.board.pieces[i].len) : 'tiger');

  // ---------- 판 크기 ----------
  const cv = $<HTMLCanvasElement>('board'), bx = cv.getContext('2d')!;
  let dpr = 1;
  let g: Geo = { S: 40, R: 36, W: 400, H: 400 };
  let staticCv: HTMLCanvasElement | null = null, staticKey = '', artV = 0;
  /** 멈춰 있는 화면(멈춤 · 결과 · 실패 창)에서는 판을 매 프레임 그리지 않는다: 다시 그려야 하면 true */
  let boardDirty = true;
  /** 메인 그림을 마지막으로 그린 걸음 칸 (바뀔 때만 다시 그린다. -1 = 다시 그리기) · 그때의 테마 판 */
  let logoKey = -1, drawnTheme = -1;
  const safeBottom = () => $('sab')?.offsetHeight ?? 0;
  function resize() {
    dpr = window.devicePixelRatio || 1;
    $('keyHint').classList.toggle('hidden', !FINE);
    if (!G) return;
    const { w, h } = G.board;
    const wrapW = Math.min($('game').clientWidth || 400, 456) - 20;
    const top = $('boardWrap').getBoundingClientRect().top + scrollY + 10;
    const below = 62 + ($('tip').offsetHeight ? $('tip').offsetHeight + 12 : 0) + (FINE ? 24 : 0) + 18 + safeBottom();
    const availH = Math.max(160, innerHeight - top - below);
    const S = Math.max(14, Math.floor(Math.min(wrapW / (w + ROAD * 2), availH / (h + ROAD * 2), 64)));
    g = geoOf(G.board, S);
    cv.style.width = g.W + 'px'; cv.style.height = g.H + 'px';
    const pw = Math.round(g.W * dpr), ph = Math.round(g.H * dpr);
    if (cv.width !== pw || cv.height !== ph) { cv.width = pw; cv.height = ph; }
    staticKey = '';
    boardDirty = true; logoKey = -1;
    layoutToday();
  }
  addEventListener('resize', resize);
  const redrawStatic = () => { artV++; boardDirty = true; logoKey = -1; };
  onThemeArt(redrawStatic);
  // 친구 그림(대원 시트)이 늦게 도착해도 멈춰 있는 판 · 메인 그림을 한 번 다시 그린다
  onArtLoad(() => { boardDirty = true; logoKey = -1; });

  function ensureStatic() {
    if (!G) return;
    const key = `${stage}:${g.S}:${dpr}:${themeVersion()}:${artV}`;
    if (staticCv && staticKey === key) return;
    if (!staticCv) staticCv = document.createElement('canvas');
    staticCv.width = Math.round(g.W * dpr); staticCv.height = Math.round(g.H * dpr);
    const x = staticCv.getContext('2d')!;
    x.setTransform(dpr, 0, 0, dpr, 0, 0);
    x.clearRect(0, 0, g.W, g.H);
    paintStatic(x, G.board, g, theme(), floorOf(stage), redrawStatic);
    staticKey = key;
  }

  // ---------- 오늘 빼낸 친구들 ----------
  function renderToday() {
    const row = $('todayFaces');
    row.textContent = '';
    for (const id of today.ids) row.append(faceImg(id, 24));
    $('todayNum').textContent = `${today.n.toLocaleString('ko-KR')}마리`;
    layoutToday();
  }
  /** 얼굴 크기 후보 (px): 판 아래 남은 높이에 다 들어가는 가장 큰 크기. 가장 작아도 넘치면 이 띠만 스크롤 (새 친구가 보이게 맨 아래로) */
  const TODAY_SIZES = [24, 20, 16], TODAY_GAP = 2;
  function layoutToday() {
    const wrap = $('todayWrap'), row = $('todayFaces');
    if (phase === 'home' || !today.n) { wrap.classList.add('hidden'); return; }
    wrap.classList.remove('hidden');
    row.style.maxHeight = '';
    const rowTop = row.getBoundingClientRect().top + scrollY;
    // 띠 아래 테두리 · 안쪽 여백 (얼굴 줄 아래로 남는 높이)
    const under = wrap.getBoundingClientRect().bottom - row.getBoundingClientRect().bottom;
    const avail = innerHeight - rowTop - under - 20 - safeBottom(); // 20 = 띠 그림자 · 아래 여백
    if (avail < TODAY_SIZES[TODAY_SIZES.length - 1]) { wrap.classList.add('hidden'); return; }
    const count = row.children.length, cw = row.clientWidth;
    const heightOf = (s: number) => {
      const perRow = Math.max(1, Math.floor((cw + TODAY_GAP) / (s + TODAY_GAP)));
      const rows = Math.ceil(count / perRow);
      return rows * s + (rows - 1) * TODAY_GAP;
    };
    const size = TODAY_SIZES.find((s) => heightOf(s) <= avail) ?? TODAY_SIZES[TODAY_SIZES.length - 1];
    row.style.setProperty('--fs', size + 'px');
    if (heightOf(size) > avail) {
      const rows = Math.max(1, Math.floor((avail + TODAY_GAP) / (size + TODAY_GAP)));
      row.style.maxHeight = rows * size + (rows - 1) * TODAY_GAP + 'px';
      row.scrollTop = row.scrollHeight;
    }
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
    $('homeClean').textContent = cleanHomeText(cleanStats(cleanMarks, info.cleared));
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
    // 관리자가 아니면 그 줄 전체를 숨긴다 (빈 줄이 여백 12px 을 차지해 홈이 조금 스크롤됐다)
    $('adminRow').classList.toggle('hidden', !info.isAdmin);
    renderLeague();
    renderHomeMissions($('homeMissions'), mis.today(), misText);
    drawLogo($<HTMLCanvasElement>('logoArt'), T0);
  }
  /** 홈의 퍼즐 주간리그 카드 (이번 주 리그 게임이 시아트래픽일 때만) */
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
    const hs = $('hearts');
    const spans = hs.querySelectorAll('span');
    spans.forEach((s, i) => {
      const on = i < shownHearts;
      if (!on && !s.classList.contains('off')) { s.classList.add('off', 'hbreak'); setTimeout(() => s.classList.remove('hbreak'), 500); }
      if (on) s.classList.remove('off', 'hbreak');
    });
    hs.setAttribute('aria-label', `하트 ${shownHearts}개`);
    $('leftNum').textContent = fmt(G.left);
    if (shownLeft >= 0 && G.left < shownLeft) bump($('leftNum'));
    shownLeft = G.left;
    $('restartBtn').toggleAttribute('disabled', !G.log.length || phase !== 'play');
    $('restartBtn').classList.toggle('hidden', !!run?.league);
  }
  /** 리그 판 HUD 줄: '🏆 리그 ⏱ 1:23' (서버 시작 시각부터, 깨면 멈춤) */
  function leagueClock() {
    const ms = Math.max(0, (leagueStop ?? Date.now()) - leagueAt);
    const sec = Math.floor(ms / 1000);
    return `🏆 리그 ⏱ ${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`;
  }
  function popup(html: string, bind?: (el: HTMLElement) => void) {
    const pop = $('pop'); pop.innerHTML = html; const ov = $('overlay'), wasShut = ov.classList.contains('hidden'); ov.classList.remove('hidden');
    if (wasShut) pop.scrollTop = 0; // 앞에 연 창을 내려 둔 자리가 남지 않게 (열린 채 다시 그릴 때는 그대로)
    pop.classList.remove('win-in', 'fail-in');
    bind?.(pop);
    for (const b of pop.querySelectorAll('.btn')) b.addEventListener('click', () => sfx('click'), true);
    (pop.querySelector('.btn.primary') as HTMLElement | null)?.focus({ preventScroll: true });
  }
  const closePop = () => $('overlay').classList.add('hidden');

  // ---------- 시작 · 끝 ----------
  function toHome() {
    phase = 'home'; G = null; run = null; anims = new Map(); parade = null; closePop();
    $('game').classList.add('hidden'); $('home').classList.remove('hidden');
    $('todayWrap').classList.add('hidden');
    bgm('main');
    renderHome();
    // 보관했던 판을 보내고 진행 · 해피코인을 서버 값으로 다시 맞춘다
    void (async () => { if (finishing) await finishing; await api.flush().catch(() => 0); await refreshInfo(); void mis.refresh(); await refreshLeague(); })();
  }
  async function refreshInfo() {
    try { info = await api.state(); noteLost(); if (phase === 'home') renderHome(); } catch { return; }
    claimOwed();
  }
  /** 다 깬 뒤 밀린 판 해피코인 (15초 · 하루 한도로 못 받았던 것): 홈이 보이는 동안 60초에 하나씩 (traffic_start 를 더 부르지 않으므로. 간격은 net/owed.ts) */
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
    const from = phase;
    // 서버 답이 늦으면(0.4초 넘게) 시작 단추에 기다림을 적는다 — 꺼진 단추만 보이면 멈춘 것처럼 보인다
    const startBtn = $('startBtn');
    const startText = startBtn.textContent;
    const WAIT_TEXT = '판 여는 중…';
    const waitT = setTimeout(() => { startBtn.textContent = WAIT_TEXT; }, 400);
    const waitOff = () => { clearTimeout(waitT); if (startBtn.textContent === WAIT_TEXT) startBtn.textContent = startText; };
    let r: StartResult;
    try {
      // 앞 판 기록을 보내는 중이면 끝난 뒤에 (서버가 다음 판을 알게)
      if (finishing) await finishing;
      r = league ? await api.leagueStart() : await api.start(testStage);
    } catch (e) {
      starting = false;
      waitOff();
      for (const b of btns) b.disabled = false;
      if (league) { toast(leagueMod?.puzzleLeagueErrorText(e) ?? '리그 판을 시작하지 못했어요', 3500); void refreshLeague(); return; }
      if (e instanceof ApiError && e.message === 'all cleared') { info = { ...info, stage: info.lastStage + 1 }; showAllCleared(); return; }
      toast(e instanceof ApiError && e.message === 'no level' ? '없는 판이에요' : 'HAPPY WORLD에 연결하지 못했어요. 다시 해 주세요');
      return;
    }
    starting = false;
    waitOff();
    for (const b of btns) b.disabled = false;
    if (phase !== from) return;
    const lv = LEVELS[r.stage - 1];
    if (!lv) { toast('새 판이 나왔어요. 새로 고침해 주세요'); info = { ...info, lastStage: Math.max(info.lastStage, r.stage) }; if (phase === 'home') renderHome(); return; }
    closePop();
    run = r; stage = r.stage;
    watch = createMissionWatch(MISSIONS, r.test ? null : mis.today(), m => { toast(`🎯 미션 달성! ${misText(m)}`, 2600); sfx('coin', { delay: 200 }); });
    G = parseLevel(lv.map, lv.w, lv.h);
    let resumed = false, stale = false;
    if (keepsMoves(r)) {
      // 리그 판은 따로 기억한다 (보통 판 [이어서] 기록과 섞이지 않게). 하트 · 부딪힌 수도 기록으로 되살아난다
      const saved = loadResume(lsStore, resumeWho(r), stage);
      // 서버가 같은 판 id 를 다시 줬을 때만 (새 판이면 시작 시각이 새것이라 되살린 기록으로 깨면 '너무 빠름')
      if (saved && resumeFits(saved, r)) { G = replay(G, saved.log); resumed = true; }
      else if (saved) { clearResume(lsStore, resumeWho(r)); stale = !r.league; }
    }
    const lr = r.league ? (r as LeagueStart) : null;
    if (lr) {
      // 시계는 보이기만 한다 (기록 시간은 서버가 잰다). 새로 시작한 판은 기기 시계로 0부터, 이어하기는 서버가 처음 시작한 때부터
      leagueAt = lr.resume ? Math.min(Date.now(), lr.startedAt) : Date.now();
      leagueStop = null; clockText = '';
    }
    resetVisual();
    phase = 'play';
    preloadFriends(G.board.pieces.map((_, i) => idOf(i)));
    preloadFloor(stage + 1);
    $('home').classList.add('hidden'); $('game').classList.remove('hidden');
    bgm(stage % 10 === 0 ? 'boss' : 'main');
    // 규칙 안내: 1판 · 2판 · 바위가 처음 나오는 판 · 양쪽 친구가 처음 나오는 판
    const tip = $('tip');
    tip.innerHTML = r.test ? ''
      : stage === 1 ? '👆 친구를 눌러서 판 밖으로 빼 주세요<br/>바라보는 쪽으로 걸어 나가요'
        : stage === 2 ? '💥 길이 막힌 친구를 누르면 부딪혀요 (하트 −1)<br/>앞이 빈 친구부터 빼 주세요'
          : stage === FIRST_ROCK ? '🪨 바위는 움직이지 않아요. 바위 쪽으로는 나갈 수 없어요'
            : stage === FIRST_BOTH ? '↔️ 양 끝에 대장이 있는 줄은 누른 쪽 대장이 보는 쪽으로 가요' : '';
    tip.classList.toggle('hidden', !tip.innerHTML);
    hud();
    resize();
    // 판 번호 · 바닥 이름
    const tag = $('floorTag');
    tag.textContent = `${fmt(stage)}판 · ${floorOf(stage).name}`;
    tag.classList.remove('on'); void tag.offsetWidth; tag.classList.add('on');
    // 장 시작 연출
    if (!resumed && !r.test && stage > 1 && (stage - 1) % 10 === 0) {
      later(0.15, () => {
        sfx('boxChapter');
        fx.text(`${Math.ceil(stage / 10)}장 시작!`, g.W / 2, g.H * 0.42, Math.min(g.W * 0.16, 44), GOLD_LIGHT, 'chapter', 0.5);
        fx.sparkle(g.W / 2, g.H * 0.42, 40, g.S);
      });
    } else sfx('boxRestart', { volume: 0.6 });
    if (lr) toast(resumed ? '하던 판부터 이어서 해요 · 시간은 계속 흘러요' : lr.resume ? '이어서 해요 · 시간은 계속 흘러요' : '🏆 리그 도전 시작! 시간을 재요', 2600);
    else if (resumed) toast('하던 판부터 이어서 해요');
    else if (stale) toast('하던 판을 이어갈 수 없어서 처음부터 시작해요');
  }
  /** 연출을 지금 상태로 바로 맞춘다 */
  function resetVisual() {
    anims = new Map(); wobble = new Map(); parade = null; clearWait = 0; shake = 0; autoT = 0; streak = 0; shownLeft = -1;
    lastResult = null; fx.clear(); timers.length = 0;
    shownHearts = G?.hearts ?? HEARTS;
    exited = G ? G.board.pieces.map((_, i) => i).filter(i => G!.gone[i]).map(idOf) : [];
  }
  function showPause() {
    if (phase !== 'play') return;
    phase = 'paused';
    popup(`<h3>멈춤</h3>
      <div class="info">${fmt(stage)}판 · 남은 친구 <b>${fmt(G?.left ?? 0)}</b> · 하트 <b>${shownHearts}</b></div>
      <div class="col">
        <button class="btn primary" id="pResume">이어서</button>
        ${run?.league ? '' : '<button class="btn" id="pRestart">처음부터</button>'}
        <button class="btn" id="pHome">메인으로</button>
        <div class="row"><button class="btn" id="pSound">⚙️ 소리</button><button class="btn" id="pVibe">${vibeOn ? '📳 진동 켜짐' : '📴 진동 꺼짐'}</button></div>
      </div>
      <div class="note">${run?.league ? '🏆 리그 도전 중 · 메인으로 나가도 시간은 계속 흘러요. 다음에 이어서 해요' : '메인으로 나가도 이 판은 그대로예요. 다음에 이어서 해요'}</div>`, el => {
      el.querySelector('#pResume')!.addEventListener('click', resumePlay);
      el.querySelector('#pRestart')?.addEventListener('click', () => { resumePlay(); doRestart(); });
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

  // ---------- 판 깨기 · 실패 ----------
  function onSolved() {
    if (!G || !run) return;
    phase = 'clearing';
    clearWait = 0;
    const st = G, r = run;
    const report = makeReport(r, logOf(st));
    // 깨는 연출 전에 먼저 보관 (연출 중에 앱을 닫아도 다음에 보낼 수 있게)
    api.keep(report);
    if (r.league) leagueStop = Date.now();
    if (keepsMoves(r)) clearResume(lsStore, resumeWho(r));
    // 하루 미션은 보통 판만 (리그 판 · 시험 판은 test)
    if (!r.test && LEVELS[r.stage - 1]) watch.update(runStats(LEVELS[r.stage - 1], st));
    // 무충돌 셈도 보통 판만 (다른 탭이 쓴 글자를 잃지 않게 다시 읽고 이 판 글자만 쓴다)
    if (!r.test) { cleanMarks = markClear(loadMarks(store, who), r.stage, st.bumps); saveMarks(store, who, cleanMarks); }
    hideTip();
    hud();
    finishing = (async () => {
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
    })().finally(() => { finishing = null; });
  }
  /** 나가는 연출이 끝나면: 친구들이 둘레 길을 한 바퀴 + 칭찬 */
  function startParade() {
    if (!G) return;
    const ids = exited.slice(0, 14);
    parade = { t: 0, ids, dur: 2.4 + ids.length * 0.06 };
    sfx('boxClear'); vibe([30, 40, 30, 40, 80]);
    bgm('win');
    fx.sparkle(g.W / 2, g.H / 2, 50, g.S);
    fx.text(PRAISE[Math.floor(Math.random() * PRAISE.length)], g.W / 2, g.H * 0.42, Math.min(g.W * 0.17, 48), TEXT_PINK, 'praise', 0.55);
    // 판에서 빼낸 친구 모두 (행진은 14마리까지만). 날짜가 바뀌었으면 어제 것은 버리고 오늘 것부터 (loadToday 가 날짜를 본다)
    if (run && !run.test) {
      const prev = loadToday(who);
      today = { ids: [...prev.ids, ...exited].slice(-200), n: prev.n + exited.length };
      saveToday(who, today);
      renderToday();
    }
  }
  function showResult() {
    if (!G || !run || phase !== 'clearing') return;
    phase = 'result';
    renderResult(G, run, lastResult, !!finishing);
    // 처음 뜰 때만: 도장 · 차례로 등장 · 색종이 (기록이 도착해 다시 그릴 때는 되풀이하지 않는다)
    $('pop').classList.add('win-in'); confetti(28);
  }
  function renderResult(st: TrafficState, r: StartResult, res: FinishResult | null, waiting: boolean) {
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
    popup(`<h3>${fmt(r.stage)}판 깼어요!</h3>
      <div class="faces" id="rFaces" aria-label="빼낸 친구들"></div>
      <div class="stats">
        <div><small>판</small><b>${fmt(r.stage)}</b></div>
        <div><small>누른 수</small><b>${fmt(st.taps)}</b></div>
        <div><small>부딪힘</small><b>${fmt(st.bumps)}</b></div>
      </div>
      ${cleanBadgeHtml(st.bumps, r.test || (res && !res.verified) ? null : cleanStats(cleanMarks, r.stage))}
      ${line}${coin}${misCard}
      <div class="row"><button class="btn primary" id="rNext">${last ? '모두 깼어요' : '다음 판 ▶'}</button></div>
      <div class="row"><button class="btn" id="rHome">메인</button><button class="btn" id="rRank">🏆 랭킹</button></div>`, el => {
      const fc = el.querySelector('#rFaces')!;
      exited.slice(0, 14).forEach((id, i) => { const f = faceImg(id, 30); f.style.animationDelay = `${0.15 + i * 0.04}s`; fc.append(f); });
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
  /** 리그 판 결과: 다음 판 · 해피코인 · 순위(보통 랭킹) 없이 리그 기록 줄만 */
  function renderLeagueResult(st: TrafficState, r: StartResult, res: FinishResult | null, waiting: boolean) {
    let line = '';
    if (waiting) line = '<div class="note">기록을 보내는 중…</div>';
    else if (!res) line = '<div class="note">연결이 끊겨 기록을 보관했어요. 다음에 들어올 때 다시 보낼게요</div>';
    else if (!res.verified && (res.reason === 'old rules' || res.reason === 'new levels')) line = '<div class="note bad">새 버전이 있어요. 새로 고침해 주세요</div>';
    else if (!res.verified && res.reason === 'too late') line = '<div class="note bad">시작한 지 너무 오래돼 기록되지 않았어요</div>';
    else if (!res.verified) line = '<div class="note bad">서버가 이 기록을 받지 않았어요</div>';
    const time = res?.league?.timeMs != null ? (leagueMod?.leagueTimeText(res.league.timeMs) ?? '') : '';
    popup(`<h3>🏆 리그 ${fmt(r.stage)}판 깼어요!</h3>
      <div class="faces" id="rFaces" aria-label="빼낸 친구들"></div>
      <div class="stats">
        <div><small>시간</small><b>${time || '-'}</b></div>
        <div><small>누른 수</small><b>${fmt(st.taps)}</b></div>
        <div><small>부딪힘</small><b>${fmt(st.bumps)}</b></div>
      </div>
      ${line}<div id="rLeague"></div>
      <div class="row"><button class="btn primary" id="rHome">메인</button><button class="btn" id="rRank">🏆 리그 순위</button></div>`, el => {
      const fc = el.querySelector('#rFaces')!;
      exited.slice(0, 14).forEach((id, i) => { const f = faceImg(id, 30); f.style.animationDelay = `${0.15 + i * 0.04}s`; fc.append(f); });
      const lg = res?.verified && leagueMod ? leagueMod.puzzleLeagueResultEl(LEAGUE_GAME, res.league ?? null) : null;
      if (lg) el.querySelector('#rLeague')!.replaceWith(lg);
      el.querySelector('#rHome')!.addEventListener('click', toHome);
      el.querySelector('#rRank')!.addEventListener('click', () => openLeagueRank());
    });
  }
  function openLeagueRank() {
    if (!leagueMod) { toast('순위를 불러오지 못했어요'); return; }
    leagueMod.openPuzzleLeagueRanking(opts.meId ?? null).catch(() => toast('순위를 불러오지 못했어요'));
  }
  /** 리그 판에서 하트를 다 잃음: 기록 없이 이번 주 도전 끝 (다시 하기 없음) */
  function showLeagueFail() {
    if (!G) return;
    phase = 'failed';
    bgm('lose');
    sfx('trafficFail');
    popup(`<h3>앗, 길이 꽉 막혔어요!</h3>
      <div class="info">하트를 모두 잃었어요</div>
      <div class="stats">
        <div><small>판</small><b>${fmt(stage)}</b></div>
        <div><small>남은 친구</small><b>${fmt(G.left)}</b></div>
        <div><small>부딪힘</small><b>${fmt(G.bumps)}</b></div>
      </div>
      <div class="pl-result-slot"></div>
      <div class="row"><button class="btn primary" id="fHome">메인</button><button class="btn" id="fRank">🏆 리그 순위</button></div>`, el => {
      const lg = leagueMod?.puzzleLeagueResultEl(LEAGUE_GAME, { recorded: false, late: false, finished: true });
      if (lg) el.querySelector('.pl-result-slot')!.replaceWith(lg);
      else el.querySelector('.pl-result-slot')!.textContent = '🏆 기록 없이 이번 주 도전 끝';
      el.querySelector('#fHome')!.addEventListener('click', toHome);
      el.querySelector('#fRank')!.addEventListener('click', () => openLeagueRank());
    });
  }
  function showFail() {
    if (!G || phase !== 'failing') return;
    if (run?.league) { showLeagueFail(); return; }
    phase = 'failed';
    bgm('lose');
    sfx('trafficFail');
    popup(`<h3>앗, 길이 꽉 막혔어요!</h3>
      <div class="info">하트를 모두 잃었어요 · ${fmt(stage)}판을 처음부터 다시 해요</div>
      <div class="stats">
        <div><small>판</small><b>${fmt(stage)}</b></div>
        <div><small>남은 친구</small><b>${fmt(G.left)}</b></div>
        <div><small>부딪힘</small><b>${fmt(G.bumps)}</b></div>
      </div>
      <div class="row"><button class="btn primary" id="fRetry">다시 하기</button><button class="btn" id="fHome">메인</button></div>`, el => {
      el.querySelector('#fRetry')!.addEventListener('click', () => {
        closePop();
        if (!G) return;
        G = restart(G); resetVisual(); phase = 'play';
        bgm(stage % 10 === 0 ? 'boss' : 'main');
        sfx('boxRestart'); hud();
      });
      el.querySelector('#fHome')!.addEventListener('click', toHome);
    });
    $('pop').classList.add('fail-in');
  }
  async function openRank() {
    if (local) { toast('테스트 모드에서는 랭킹이 없어요'); return; }
    if (!(await opts.openRanking())) toast('랭킹을 불러오지 못했어요');
  }

  // ---------- 누르기 ----------
  function doTap(piece: number, dir: Dir) {
    if (!G || phase !== 'play') return;
    // 튕겨 돌아오는 중인 줄은 무시 (같은 실수로 하트를 두 번 잃지 않게)
    if (anims.get(piece)?.kind === 'bump') return;
    const r = tap(G, piece, dir);
    if (r.result === 'invalid') return;
    G = r.state;
    const p = G.board.pieces[piece];
    if (run && keepsMoves(run)) {
      if (r.result === 'bump' && r.failed) {
        clearResume(lsStore, resumeWho(run));
        // 리그 판: 기록 없이 이번 주 도전 끝 (서버에는 보내지 않는다. 이 기기에서 이어하기를 막는다)
        if (run.league) { api.leagueFail(run as LeagueStart); leagueStop = Date.now(); }
      } else if (!(r.result === 'exit' && r.solved)) saveResume(lsStore, resumeWho(run), stage, logOf(G), run.run);
    }
    if (r.result === 'exit') {
      // 대장 머리가 판 가장자리를 넘는 곳 (거기서 반짝)
      const hd = heads(p).find(h => h.dir === dir) ?? heads(p)[0];
      const [dx, dy] = VEC[dir];
      const hx = hd.cell % G.board.w + 0.5, hy = Math.floor(hd.cell / G.board.w) + 0.5;
      anims.set(piece, { kind: 'exit', dir, t: 0, total: r.dist + p.len + ROAD + 1.6, dustT: 0, edge: r.dist + 0.5, ex: hx + dx * (r.dist + 0.5), ey: hy + dy * (r.dist + 0.5), out: false });
      exited.push(idOf(piece));
      // 이어서 빼내면 칭찬 숫자가 커진다 (화면만)
      streak++;
      if (streak >= 3 && !r.solved) fx.text(`×${streak}`, g.R + hx * g.S, g.R + (hy - 0.75) * g.S, Math.min(34, 16 + streak * 2), streak >= 6 ? TEXT_PINK : GOLD_LIGHT, 'streak', 1.5);
      sfx('trafficGo', { rate: 0.9 + Math.random() * 0.25 }); vibe(15);
      if (stage === 1) hideTip();
      if (r.solved) onSolved();
    } else {
      const reach = r.dist + 0.2;
      const hd = heads(p).find(h => h.dir === dir) ?? heads(p)[0];
      const [dx, dy] = VEC[dir];
      const w = G.board.w;
      anims.set(piece, {
        kind: 'bump', dir, t: 0, reach, goT: Math.max(0.08, reach / BUMP_V), backT: Math.max(0.16, reach / BACK_V), hit: false,
        blocker: r.blocker.piece, hx: hd.cell % w + 0.5 + dx * (r.dist + 0.5), hy: Math.floor(hd.cell / w) + 0.5 + dy * (r.dist + 0.5),
      });
      sfx('click', { volume: 0.5 });
      streak = 0;
      if (r.failed) phase = 'failing';
    }
    if (G.taps >= 3 && stage !== 1) hideTip();
    hud();
  }
  /** 안내 띠 숨기기: 띠가 차지하던 높이만큼 판을 다시 맞춘다 (연출은 칸 단위라 위치가 그대로 따라온다) */
  function hideTip() {
    const tip = $('tip');
    if (tip.classList.contains('hidden')) return;
    tip.classList.add('hidden');
    resize();
  }
  /** 부딪히는 순간 */
  function onHit(a: Extract<Anim, { kind: 'bump' }>) {
    // 안내 띠를 먼저 숨겨 판 크기를 맞춘 뒤 부딪힌 자리를 잰다 (이펙트가 새 크기 기준이 되게)
    if (stage === 2) hideTip();
    const X = g.R + a.hx * g.S, Y = g.R + a.hy * g.S;
    shownHearts = Math.max(0, shownHearts - 1);
    shake = 6;
    sfx('trafficThud'); sfx('trafficHeart', { delay: 80 }); vibe([25, 30, 40]);
    fx.burst('#FFD34D', X, Y, 10, g.S);
    // 깨진 하트 조각: 부딪힌 자리에서
    fx.heartBreak(X, Y - g.S * 0.3, g.S);
    if (a.blocker != null) wobble.set(a.blocker, 1);
    hud();
  }
  function doRestart() {
    if (!G || phase !== 'play' || run?.league) return;
    if (!G.log.length) return;
    G = restart(G);
    resetVisual();
    shake = 4;
    sfx('boxRestart'); vibe(12);
    if (keepsMoves(run)) clearResume(lsStore, resumeWho(run));
    hud();
  }

  /** 누른 자리 → 조각 (조각 칸 전체 + 이웃 칸 가장자리 조금까지 넉넉히) */
  function pieceFromPoint(px: number, py: number): { piece: number; dir: Dir } | null {
    if (!G) return null;
    const fxp = (px - g.R) / g.S, fyp = (py - g.R) / g.S;
    const c = Math.floor(fxp), r = Math.floor(fyp);
    const tryCell = (cc: number, rr: number) => {
      const i = pieceAt(G!, cc, rr);
      if (i < 0) return null;
      return { piece: i, dir: dirFor(G!.board.pieces[i], cc, rr) };
    };
    const hit = tryCell(c, r);
    if (hit) return hit;
    const m = 0.24, ox = fxp - c, oy = fyp - r;
    const near: [number, number, number][] = [
      [c - 1, r, ox], [c + 1, r, 1 - ox], [c, r - 1, oy], [c, r + 1, 1 - oy],
    ];
    near.sort((a, b) => a[2] - b[2]);
    for (const [cc, rr, d] of near) if (d < m) { const h = tryCell(cc, rr); if (h) return h; }
    return null;
  }
  cv.addEventListener('pointerdown', e => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    if (phase !== 'play') return;
    e.preventDefault();
    const rc = cv.getBoundingClientRect();
    const hit = pieceFromPoint(e.clientX - rc.left, e.clientY - rc.top);
    if (hit) doTap(hit.piece, hit.dir);
  });

  // 키보드: R 처음부터, Esc/P 멈춤
  addEventListener('keydown', e => {
    if (document.querySelector('.sia-snd-dim')) return;
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (phase === 'paused' && (e.key === 'Escape' || e.key === 'p' || e.key === 'P')) { resumePlay(); e.preventDefault(); return; }
    if (phase !== 'play' || !$('overlay').classList.contains('hidden')) return;
    if (e.key === 'Escape' || e.key === 'p' || e.key === 'P') { showPause(); e.preventDefault(); return; }
    if ((e.key === 'r' || e.key === 'R') && !e.repeat) { e.preventDefault(); doRestart(); }
  });

  $('pauseBtn').addEventListener('click', () => { sfx('click'); showPause(); });
  $('restartBtn').addEventListener('click', () => doRestart());
  $('startBtn').addEventListener('click', () => { sfx('click'); void startRun(); });
  $('rankBtn').addEventListener('click', () => { sfx('click'); void openRank(); });
  $('soundBtn').addEventListener('click', () => { sfx('click'); openSound(); });
  $('reloadBtn').addEventListener('click', () => location.reload());
  $('howBtn').addEventListener('click', () => {
    sfx('click');
    popup(`<h3>어떻게 해요?</h3>
      <div class="howto in">
        <p>🐯 판 위 친구들 줄을 눌러요. 줄은 <b>대장이 바라보는 쪽</b>으로 걸어서 판 밖으로 나가요.</p>
        <p>💥 가는 길에 다른 친구나 바위가 있으면 <b>부딪혀서</b> 제자리로 돌아오고 하트를 하나 잃어요.</p>
        <p>❤️ 하트는 판마다 3개. 다 잃으면 그 판을 처음부터 다시 해요.</p>
        <p>🪨 바위는 움직이지 않아요. ↔️ 양 끝에 대장이 있는 줄은 누른 쪽으로 가요 (가운데를 누르면 왼쪽 · 위).</p>
        <p>🔄 언제든 <b>처음부터</b> 다시 할 수 있어요 (되돌리기는 없어요).</p>
        <p>⌨️ PC: 클릭으로 빼고, R 처음부터, Esc 멈춤</p>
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

  // 12월: 메뉴 화면(메인 · 결과 · 멈춤 · 실패)에서만 눈
  mountSeason({ zIndex: 9, when: () => phase === 'home' || phase === 'paused' || phase === 'result' || phase === 'failed' });

  // ---------- 그리기 ----------
  function drawBoard(T: number, k: number, dt: number) {
    if (!G) return;
    const x = bx, b = G.board, fl = floorOf(stage);
    x.setTransform(dpr, 0, 0, dpr, 0, 0);
    x.clearRect(0, 0, g.W, g.H);
    if (shake > 0.3) { x.translate((Math.random() - 0.5) * shake, (Math.random() - 0.5) * shake * 0.6); shake *= Math.pow(0.85, k); } else shake = 0;
    ensureStatic();
    if (staticCv) x.drawImage(staticCv, 0, 0, g.W, g.H);
    const items: Sprite[] = [];
    const over: (() => void)[] = [];
    // 연출 진행
    for (const [i, a] of anims) {
      a.t += dt;
      if (a.kind === 'exit') {
        if (a.t * EXIT_V >= a.total) anims.delete(i);
      } else {
        if (!a.hit && a.t >= a.goT) { a.hit = true; onHit(a); }
        if (a.t >= a.goT + HIT_HOLD + a.backT) {
          anims.delete(i);
          if (phase === 'failing' && !hasAnim('bump')) later(0.25, showFail);
        }
      }
    }
    for (const [i, v] of wobble) { const n = v - dt * 3; if (n <= 0) wobble.delete(i); else wobble.set(i, n); }
    // 조각 (남은 것 + 나가는 중인 것)
    b.pieces.forEach((p, i) => {
      const a = anims.get(i);
      if (G!.gone[i] && a?.kind !== 'exit') return;
      const id = idOf(i);
      if (!a) {
        pushPiece(items, x, b, g, p, id, { bobPhase: i * 1.3, wobble: wobble.get(i) }, T, fl.shadow);
      } else if (a.kind === 'exit') {
        const off = Math.max(0, a.t * EXIT_V - 0.05);
        // 출발: 폴짝 (위로 늘었다 돌아온다)
        const hop = !REDUCED && a.t < HOP_T ? Math.sin((a.t / HOP_T) * Math.PI) : 0;
        pushPiece(items, x, b, g, p, id, { dir: a.dir, off, turn: true, walk: true, hop }, T, fl.shadow);
        // 판을 벗어나는 순간: 가장자리에서 반짝 + 고리
        if (!a.out && a.t * EXIT_V >= a.edge) {
          a.out = true;
          const X = g.R + a.ex * g.S, Y = g.R + a.ey * g.S;
          fx.sparkle(X, Y, 7, g.S); fx.burst('#FFD34D', X, Y, 6, g.S); fx.ring(X, Y, g.S);
        }
        // 먼지 💨 (꼬리 뒤)
        a.dustT -= dt;
        if (a.dustT <= 0 && off < a.total - 1) {
          a.dustT = 0.07;
          const [dx, dy] = VEC[a.dir];
          const tail = dx > 0 || dy > 0 ? p.cells[0] : p.cells[p.cells.length - 1];
          const X = g.R + (tail % b.w + 0.5 + dx * (off - 0.4)) * g.S, Y = g.R + (Math.floor(tail / b.w) + 0.5 + dy * (off - 0.4)) * g.S + g.S * 0.3;
          fx.dust(X, Y, -dx, -dy, g.S);
        }
      } else {
        let off: number, walk = false, attack = false;
        if (a.t < a.goT) { off = (a.t / a.goT) * a.reach; walk = true; }
        else if (a.t < a.goT + HIT_HOLD) { off = a.reach - 0.08 * Math.sin(((a.t - a.goT) / HIT_HOLD) * Math.PI); attack = true; }
        else { const u = Math.min(1, (a.t - a.goT - HIT_HOLD) / a.backT); off = a.reach * (1 - (1 - Math.pow(1 - u, 2))); walk = u < 1; }
        pushPiece(items, x, b, g, p, id, { dir: a.dir, off, turn: true, walk, attack }, T, fl.shadow);
        if (attack) {
          const hd = heads(p).find(h => h.dir === a.dir) ?? heads(p)[0];
          const [dx, dy] = VEC[a.dir];
          // 어지러움 별은 대장 머리 위. 아래(d)로 갈 때는 뒤 아기 얼굴에 겹치지 않게 조금 내린다
          const cx = g.R + (hd.cell % b.w + 0.5 + dx * off) * g.S, cy = g.R + (Math.floor(hd.cell / b.w) + 0.5 + dy * off) * g.S - g.S * LEAD_SIZE * 0.72 + (a.dir === 'd' ? g.S * 0.4 : 0);
          const left = 1 - (a.t - a.goT) / HIT_HOLD;
          over.push(() => drawDizzy(x, cx, cy, g.S, T, left * 3));
        }
      }
    });
    items.sort((a, c) => a.y - c.y);
    for (const it of items) it.draw();
    for (const f of over) f();
    // 판 깨기: 나간 친구들이 둘레 길을 한 바퀴
    if (parade) drawParade(x, T, dt);
    decorateBoard(x, g.W, g.H, T);
    fx.draw(x, k);
  }
  function drawParade(x: CanvasRenderingContext2D, T: number, dt: number) {
    if (!parade) return;
    parade.t += dt;
    const { W, H, R } = g;
    const L = R / 2, Tp = R / 2, Rt = W - R / 2, Bt = H - R / 2;
    const P = 2 * (Rt - L) + 2 * (Bt - Tp);
    const gap = R * 0.85, n = parade.ids.length;
    const speed = (P + n * gap) / parade.dur;
    const at = (s: number): [number, number, Dir] => {
      s = ((s % P) + P) % P;
      if (s < Rt - L) return [L + s, Tp, 'r'];
      s -= Rt - L;
      if (s < Bt - Tp) return [Rt, Tp + s, 'd'];
      s -= Bt - Tp;
      if (s < Rt - L) return [Rt - s, Bt, 'l'];
      s -= Rt - L;
      return [L, Bt - s, 'u'];
    };
    const list: Sprite[] = [];
    parade.ids.forEach((id, i) => {
      const s = speed * parade!.t - i * gap;
      if (s < 0 || s > P) return;
      const [px, py, d] = at(s);
      const a = Math.min(1, s / gap, (P - s) / gap);
      const fr = Math.floor(T * 9 + i) % 2 ? 'walkA' : 'walkB';
      list.push({ y: py, draw: () => drawFriend(x, id, px, py + R * 0.35, R * 1.35, { face: d, frame: fr }, 0.3, a) });
    });
    list.sort((a, c) => a.y - c.y);
    for (const s of list) s.draw();
  }

  /** 그 종류의 연출이 남아 있는가 (매 프레임 배열을 새로 만들지 않는다) */
  function hasAnim(kind: Anim['kind']) {
    for (const a of anims.values()) if (a.kind === kind) return true;
    return false;
  }

  // ---------- 반복 ----------
  let last = performance.now(), T0 = 0;
  function frame(now: number) {
    const dt = Math.min(0.05, (now - last) / 1000); last = now; T0 += dt;
    const k = dt * 60;
    for (let i = timers.length - 1; i >= 0; i--) if (timers[i].at <= T0) { const t = timers[i]; timers.splice(i, 1); t.fn(); }
    // 자동 진행 (&solve=1): 나가는 연출이 거의 끝나면 다음 조각
    if (G && phase === 'play' && opts.solve) {
      autoT -= dt;
      if (autoT <= 0) { autoT = 0.45; const t = nextTap(G); if (t) doTap(t.piece, t.dir); }
    }
    if (phase === 'clearing') {
      if (!parade) {
        if (!hasAnim('exit')) { clearWait += dt; if (clearWait > 0.15) startParade(); }
      } else if (parade.t > parade.dur + 0.2) showResult();
    }
    if (run?.league && G && phase !== 'home') {
      const t = leagueClock();
      if (t !== clockText) { clockText = t; $('chapterNum').textContent = t; }
    }
    if (G && phase !== 'home') {
      // 멈춤 · 결과 · 실패 창이 떠 있고 움직이는 것이 없으면 마지막 한 장만 그리고 쉰다 (크기 · 그림 · 테마가 바뀌면 다시 한 장)
      const still = (phase === 'paused' || phase === 'result' || phase === 'failed')
        && !anims.size && !wobble.size && !shake && !fx.busy() && (!parade || parade.t > parade.dur + 0.2);
      if (!still || boardDirty || drawnTheme !== themeVersion()) {
        drawnTheme = themeVersion();
        drawBoard(T0, k, dt);
        boardDirty = !still;
      }
    } else if (phase === 'home') {
      // 메인 그림은 걸음이 1/14초마다 바뀐다 → 그때만 다시 그린다 (매 프레임 그리지 않는다)
      const key = Math.floor(T0 * 14);
      if (key !== logoKey || drawnTheme !== themeVersion()) { logoKey = key; drawnTheme = themeVersion(); drawLogo($<HTMLCanvasElement>('logoArt'), T0); }
    }
    requestAnimationFrame(frame);
  }
  renderHome();
  // 다 깬 채로 다시 연 사람도 밀린 코인을 받게 (refreshInfo 를 거치지 않아도)
  claimOwed();
  renderToday();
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
    (window as unknown as Record<string, unknown>).__traffic = {
      get G() { return G; }, get phase() { return phase; }, get stage() { return stage; }, get result() { return lastResult; },
      tap: (piece: number, dir: Dir) => doTap(piece, dir), restart: doRestart, startRun,
    };
  }
}
