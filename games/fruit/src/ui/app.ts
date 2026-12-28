// 시아과일 화면: 메인 → 게임(점수 띠 · 물리 상자 · 진화 순서 고리) → 결과. 판 밖은 시아블록과 같은 흐름.
// 판은 기기에서 돌고(src/game/world.ts), 끝나면 떨어뜨린 기록과 점수를 보내 서버가 상식 검사 뒤 기록한다.
import { COLOR, css } from '../../../../shared/theme.js';
import { mountSeason } from '../../../../shared/season.js';
import { BOX_H, BOX_W, DROP_GAP, FRUIT_RULES, HANG_Y, LINE_Y, MAX_DROPS, TICKS, TOP, mergeStats, missionText, runStats } from '../rules.ts';
import { World, clampX, radiusOf, type MergeEvent } from '../game/world.ts';
import { ApiError, kstDay, missionView, type FruitApi, type FruitInfo, type FinishResult, type LeagueStatus, type MissionView, type StartResult, type RunReport } from '../net/api.ts';
import { loadDuel, takeDuelParam, type DuelModule, type PuzzleLeagueModule } from '../net/world.ts';
import { createMissionWatch, melonGainHtml, missionsHtml } from './missions.ts';
import { clearSprites, colorOf, drawFruit, fruitUrl, loadFruits, nameOf, rgbOf } from './art.ts';
import { createFx, loadFxArt, rgb } from './fx.ts';
import { drawLogo } from './logo.ts';
import { boxArtKey, decorateBox, drawBox, drawLine, loadThemeArt, theme } from './themes.ts';
import { openThemes } from './theme-shop.ts';

const GOLD_LIGHT = css(COLOR.primaryLight), WHITE = css(COLOR.white);
/** 큰 연쇄 · 수박 글자 (시아블록과 같은 분홍) */
const TEXT_PINK = '#FFB3C8';
/** 연쇄 단계: 2 · 3 · 5 · 8 연쇄에서 한 단계씩 오른다 (글자 색 · 칭찬 · 고리와 테두리 빛의 색 'r,g,b') */
const COMBO = [
  { col: WHITE, rgb: '255,255,255', praise: '' },
  { col: GOLD_LIGHT, rgb: rgb(COLOR.primaryLight), praise: '좋아요!' },
  { col: css(COLOR.accent), rgb: rgb(COLOR.accent), praise: '멋져요!' },
  { col: TEXT_PINK, rgb: rgb(COLOR.pink), praise: '과일 폭풍!' },
  // 8연쇄부터 글자는 무지개로 돈다 (col 은 쓰이지 않음) — 고리 · 테두리 빛은 무지개의 보라
  { col: TEXT_PINK, rgb: '190,140,255', praise: '과일 대폭발!' },
];
const comboTier = (chain: number) => (chain >= 8 ? 4 : chain >= 5 ? 3 : chain >= 3 ? 2 : chain >= 2 ? 1 : 0);
/** 연쇄 효과음이 올라가는 음계 (반음 수: 도 레 미 솔 라 도 레 미) — 2연쇄부터 한 칸씩 */
const COMBO_SCALE = [0, 2, 4, 7, 9, 12, 14, 16];
/** 수박 고리 색: 껍질 초록 · 속살 분홍 · 흰색 */
const MELON_RGB = [rgb(COLOR.win), rgb(COLOR.pink), '255,255,255'];
/** 합쳐져 생긴 과일의 '뽁' 등장 (틱) */
const POP_TICKS = 16;
/** 다음 과일을 놓을 수 있기까지 이만큼(틱, 0.15초) 남았을 때 누른 것만 미리 받아 둔다 — 그보다 일찍 누른 것은 버린다 */
const QUEUE_TICKS = 9;
/** 등장 크기: 작게 시작해 부풀었다가 한 번 출렁이고 제 크기로 (t 0~1). 큰 과일일수록 더 부푼다 */
const popScale = (t: number, level: number) => 1 - Math.pow(1 - t, 3) * 0.3 + Math.sin(t * Math.PI * 2.2) * (1 - t) * (0.16 + level * 0.012);
/** 끝날 때 과일이 위에서부터 회색으로 바뀌는 시간 (초) */
const DIE_SEC = 1.3;

interface SoundModule {
  play(name: string, o?: { volume?: number; rate?: number; delay?: number }): void;
  playBgm(game: string, scene?: string): void;
  openSoundSettings(onClose?: () => void): HTMLElement;
}
export interface AppOpts {
  api: FruitApi;
  info: FruitInfo;
  /** 오늘의 미션 (불러오지 못했으면 null — 카드를 숨긴다) */
  missions: MissionView | null;
  local: boolean;
  loadSound: () => Promise<SoundModule>;
  worldHome: () => string;
  openRanking: () => Promise<boolean>;
  /** 퍼즐 주간리그 (shared/puzzle-league.js). auto: 주소에 ?league=1 (로비 배너) — 도전 전이면 확인 창을 바로 연다 */
  league?: { auto: boolean; load: () => Promise<PuzzleLeagueModule>; meId: string | null; isAdmin: boolean };
}

type Phase = 'home' | 'play' | 'paused' | 'dying' | 'result';

export function startApp(opts: AppOpts) {
  const { api, local } = opts;
  const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
  // 서버 답을 기다리는 동안 방금 누른 단추에 도는 고리를 단다 (style.css .wait — 화면 표시만)
  let lastBtn: HTMLElement | null = null, lastBtnAt = 0;
  document.addEventListener('click', e => { lastBtn = (e.target as Element | null)?.closest?.('button') ?? null; lastBtnAt = performance.now(); }, true);
  const pressedBtn = (among?: HTMLElement[]) => lastBtn && performance.now() - lastBtnAt < 800 && lastBtn.isConnected && (!among || among.includes(lastBtn)) ? lastBtn : null;
  const waitOn = async <T>(p: Promise<T>): Promise<T> => { const b = pressedBtn(); b?.classList.add('wait'); try { return await p; } finally { b?.classList.remove('wait'); } };
  let info = opts.info;
  let missions = opts.missions;
  /** missions 를 바꿀 때마다 +1 — 늦게 온 옛 fruit_missions 응답이 새 값을 덮지 않게 */
  let misSeq = 0;
  const setMissions = (m: MissionView) => { missions = m; misSeq++; };

  // ---------- 소리 · 진동 ----------
  let snd: SoundModule | null = null;
  const sfx = (name: string, o?: { volume?: number; rate?: number; delay?: number }) => { try { snd?.play(name, o); } catch { /* 소리는 없어도 계속 */ } };
  let bgmScene = 'main';
  const bgm = (scene: string) => { bgmScene = scene; try { snd?.playBgm('fruit', scene); } catch { /* 배경음은 없어도 계속 */ } };
  opts.loadSound().then(m => { snd = m; bgm(bgmScene); }).catch(() => {});
  const openSound = () => { try { snd?.openSoundSettings(); } catch { /* 없음 */ } };
  const VIBE_KEY = 'sia:fruit:vibe';
  let vibeOn = (() => { try { return localStorage.getItem(VIBE_KEY) !== '0'; } catch { return true; } })();
  const vibe = (p: number | number[]) => { if (!vibeOn) return; try { navigator.vibrate?.(p); } catch { /* 막힌 기기 */ } };

  // ---------- 상태 ----------
  let phase: Phase = 'home';
  let W: World | null = null;
  let runId = '', seed = 0;
  /** 지금 판이 오늘의 도전이면 그 날짜 (보통 판은 '') */
  let dailyDay = '';
  /** 지금 판이 퍼즐 주간리그 판이면 그 주 (보통 판은 '') — 한 번뿐인 도전이라 다시 하기 · 처음부터가 없다 */
  let leagueWeek = '';
  /** 이번 주 퍼즐 주간리그 (이번 주 게임이 시아과일일 때만, 테스트 모드는 늘 null) */
  let league: LeagueStatus | null = null;
  let leagueUi: PuzzleLeagueModule | null = null;
  /** 지금 판이 도전장 판이면 그 도전장 id (shared/duel.js — 한 번뿐이라 다시 하기 · 처음부터가 없고 최고 · 미션 · 해피코인도 없다) */
  let duelId = '';
  let duelUi: DuelModule | null = null;
  let bestAtStart = 0, passedBest = false;
  let dieT = 0;
  let lastResult: FinishResult | null = null;
  /** 판 중 미션 달성 알림 · 수박 팡 보너스 미리 보기 (판을 시작할 때의 오늘 진행 기준) */
  let watch = createMissionWatch(null, () => {});
  /** 이번 판에 연출한 수박 팡 수 (한 틱에 둘이 터져도 하나씩 센다) */
  let popsSeen = 0;
  /** 떨어뜨릴 x (상자 논리 좌표) */
  let aimX = BOX_W / 2;
  /** 누르고 있는 손가락 */
  let aimId: number | null = null;
  /** 아직 못 놓을 때 눌러 둔 떨어뜨리기 (놓을 수 있게 되면 바로 — 기다림이 QUEUE_TICKS 이하로 남았을 때 누른 것만) */
  let queued = false;
  const keys = { left: false, right: false };
  let shake = 0;
  let acc = 0;
  const fx = createFx();

  // 계절 꾸미기: 메뉴 화면(메인 · 결과 · 멈춤)에서만
  mountSeason({ zIndex: 9, when: () => phase !== 'play' && phase !== 'dying' });

  // ---------- 판 크기 ----------
  const cv = $<HTMLCanvasElement>('board'), bx = cv.getContext('2d')!;
  const rcv = $<HTMLCanvasElement>('ring'), rx = rcv.getContext('2d')!;
  const ncv = $<HTMLCanvasElement>('nextCv'), nx = ncv.getContext('2d')!;
  const RING_H = 40;
  let dpr = 1, BW = 400, sc = 1;
  /** 아래 안전 영역 (아이폰 홈 막대) */
  const safeBottom = () => $('sab')?.offsetHeight ?? 0;
  /** 캔버스 크기를 다시 정하면 그림이 지워진다 — 멈춤 · 결과 창 뒤에서도 한 번 다시 그리게 */
  let needRedraw = false;
  function resize() {
    needRedraw = true;
    dpr = window.devicePixelRatio || 1;
    // 짧은 화면(노트북 · 가로 폰): 상자(너비 × 1.4) + 진화 고리가 한 화면에 들어오게 너비를 줄인다
    const boardTop = cv.getBoundingClientRect().top + scrollY;
    const fit = Math.max(150, Math.floor((innerHeight - boardTop - 20 - 10 - RING_H - 14 - safeBottom()) / (BOX_H / BOX_W)));
    $('game').style.maxWidth = fit + 20 < 456 ? fit + 20 + 'px' : '';
    BW = cv.clientWidth || 400; sc = BW / BOX_W;
    const BH = Math.round(BW * (BOX_H / BOX_W));
    cv.style.height = BH + 'px';
    const w = Math.round(BW * dpr), h = Math.round(BH * dpr);
    if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; clearSprites(); }
    const RW = rcv.clientWidth || BW;
    rcv.style.height = RING_H + 'px';
    rcv.width = Math.round(RW * dpr); rcv.height = Math.round(RING_H * dpr);
    ncv.width = ncv.height = Math.round(34 * dpr);
  }
  new ResizeObserver(() => resize()).observe(cv);
  addEventListener('resize', resize);

  // ---------- 화면 띠 ----------
  const fmt = (n: number) => Math.round(n).toLocaleString('ko-KR');
  function toast(msg: string, ms = 2200) {
    const t = $('toast'); t.textContent = msg; t.classList.add('on');
    clearTimeout((toast as unknown as { h?: number }).h);
    (toast as unknown as { h?: number }).h = window.setTimeout(() => t.classList.remove('on'), ms);
  }
  const fruitTag = (level: number) => `<span class="fruit"><img src="${fruitUrl(level)}" alt="" />${nameOf(level)}</span>`;
  function renderHome() {
    $('coinPill').textContent = '🪙 ' + fmt(info.siaCoins);
    $('homeBest').textContent = fmt(info.best);
    $('homeWeek').textContent = info.weekTop ? `${info.weekTop.name} · ${fmt(info.weekTop.score)}점` : '아직 없어요';
    // 도감: 지금까지 만든 가장 높은 과일
    const top = Math.max(0, Math.min(TOP, Math.floor(info.topFruit)));
    $('homeTop').innerHTML = top ? `${fruitTag(top)} <small>(${top}/${TOP})</small>` : '아직 없어요';
    const hm = $('homeMissions');
    const mv = todayMissions();
    hm.classList.toggle('hidden', !mv);
    if (mv) hm.innerHTML = missionsHtml({ ...mv, gained: 0, newly: [], melonGained: 0 });
    renderLeague();
    // 처음 온 친구(기록 0): 하는 법을 시작 단추 바로 아래로 (미션 카드 밑, 첫 화면 밖에 묻히지 않게)
    const how = $('howto'), first = info.best <= 0;
    const anchor = first ? $('startBtn') : $('home').querySelector<HTMLElement>('.topline')!;
    if (how.previousElementSibling !== anchor) anchor.after(how);
    how.classList.toggle('first', first);
  }
  /** 홈의 퍼즐 주간리그 카드 (📅 오늘의 도전 아래) */
  function renderLeague() {
    const box = $('leagueBox');
    const card = league && leagueUi
      ? leagueUi.puzzleLeagueCard(league, 'fruit', { onStart: () => { sfx('click'); void startLeague(); }, isAdmin: opts.league?.isAdmin })
      : null;
    box.replaceChildren(...(card ? [card] : []));
    box.classList.toggle('hidden', !card);
  }
  /** 리그 상태를 서버에서 다시 읽는다 (리그 게임이 아니면 null 이라 카드가 없다) */
  async function refreshLeague() {
    if (!opts.league) return;
    const st = await api.leagueStatus().catch(() => null);
    if (st && !leagueUi) leagueUi = await opts.league.load().catch(() => null);
    league = st;
    if (phase === 'home') renderLeague();
  }
  /** [도전하기]: 한 번뿐이라 꼭 확인 창을 거친다 */
  let confirming = false;
  async function startLeague() {
    if (!league || !leagueUi || confirming || starting || phase !== 'home') return;
    const chance = leagueUi.leagueChance(league);
    if (chance !== 'ready') { toast(chance === 'done' ? '이번 주 도전은 이미 했어요' : '이번 주 리그는 끝났어요'); return; }
    confirming = true;
    let ok = false;
    try { ok = await leagueUi.confirmPuzzleLeague(league, 'fruit'); } catch { ok = false; }
    confirming = false;
    if (ok && phase === 'home') await startRun('league');
  }
  /** 오늘 미션. 자정(한국 시간)을 넘겨 어제 것이면 오늘 빈 진행으로 보이고 서버 값을 다시 받는다 */
  let missionsAsked = '', missionsChecked = '';
  function todayMissions(): MissionView | null {
    if (!missions) return null;
    const today = kstDay(Date.now());
    // 서버가 오늘 다시 준 값이면 (기기 시계가 조금 빨라 날짜가 어긋나도) 그대로 믿는다
    if (missions.day >= today || missionsChecked === today) return missions;
    if (missionsAsked !== today) {
      missionsAsked = today;
      const seq = misSeq;
      void api.missions().then(m => { if (seq === misSeq) setMissions(m); missionsChecked = today; if (phase === 'home') renderHome(); }).catch(() => {});
    }
    return missionView(today, {}, [], false, 0, 0, []);
  }
  function hud() {
    if (!W) return;
    $('bestLabel').textContent = duelId ? '⚔️ 도전장' : leagueWeek ? '🏆 리그' : dailyDay ? '📅 오늘' : '👑 최고';
    scoreTo(W.score);
    $('bestNum').textContent = fmt(Math.max(bestAtStart, W.score));
    $('bestBox').classList.toggle('beat', passedBest);
  }
  // ---------- 숫자 연출 (화면만) ----------
  const CALM = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
  /** 숫자 칸을 from → to 로 세어 올린다 (줄거나 움직임 줄이기면 바로). 돌려주는 값 = 멈추는 함수 */
  function countUp(el: HTMLElement, from: number, to: number, ms: number): () => void {
    if (CALM || to <= from) { el.textContent = fmt(to); return () => undefined; }
    let raf = 0;
    const t0 = performance.now();
    const step = (now: number) => {
      const t = Math.min(1, (now - t0) / ms);
      el.textContent = fmt(from + (to - from) * (1 - (1 - t) ** 3));
      if (t < 1) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }
  /** 위 점수: 오르면 세어 올리며 통 튄다 */
  let scoreShown = 0, stopScore = () => undefined as void;
  function scoreTo(n: number) {
    if (n === scoreShown) return;
    const el = $('scoreNum'), from = scoreShown;
    scoreShown = n;
    stopScore();
    stopScore = countUp(el, from, n, 320);
    if (n > from && !CALM) { el.classList.remove('bump'); void el.offsetWidth; el.classList.add('bump'); }
  }
  /** 결과 창 점수: 판마다 처음 한 번만 0 에서 세어 올린다 (확인이 끝나 다시 그릴 때는 그대로) */
  let countedRun: World | null = null;
  function resultScore(w: World, stamp = false) {
    const el = $('pop').querySelector<HTMLElement>('.score');
    if (!el || countedRun === w) return;
    countedRun = w;
    if (stamp || CALM || w.score <= 0) return;
    el.classList.add('rise');
    countUp(el, 0, w.score, Math.min(1100, 400 + w.score / 4));
  }

  function popup(html: string, bind?: (el: HTMLElement) => void) {
    const pop = $('pop'); pop.innerHTML = html; $('overlay').classList.remove('hidden');
    bind?.(pop);
    for (const b of pop.querySelectorAll('.btn')) b.addEventListener('click', () => sfx('click'), true);
    (pop.querySelector('.btn.primary') as HTMLElement | null)?.focus({ preventScroll: true });
  }
  const closePop = () => $('overlay').classList.add('hidden');

  // ---------- 첫 판 안내 (말풍선, 화면만) ----------
  // 처음 하는 친구: ① 끌고 떼기 → ② 같은 과일끼리 합쳐짐 → ③ 처음 합쳐진 순간 '수박까지' + 아래 진화 고리 반짝. 한 번 다 보면 다시 안 나온다.
  // 점선 경고는 과일이 처음 선 위에 걸칠 때 판마다 한 번, 처음 3판까지
  const COACH_KEY = 'siafruit:coach', LINE_KEY = 'siafruit:lineTip', LINE_TIPS = 3;
  const getN = (k: string) => { try { return Number(localStorage.getItem(k)) || 0; } catch { return 0; } };
  const setN = (k: string, n: number) => { try { localStorage.setItem(k, String(n)); } catch { /* 저장 못 함 */ } };
  let coachStep: '' | 'drag' | 'merge' | 'merged' = '';
  let coachUntil = 0, lineTip = false, lineUntil = -1, coachKey = '';
  function coachSet(key: string, html = '', warn = false) {
    if (key === coachKey) return;
    coachKey = key;
    const c = $('coach');
    c.classList.toggle('hidden', !key);
    if (!key) return;
    c.innerHTML = html; c.classList.toggle('warn', warn);
  }
  function coachStart() {
    coachStep = getN(COACH_KEY) ? '' : 'drag';
    lineTip = getN(LINE_KEY) < LINE_TIPS; lineUntil = -1;
    coachSet(''); $('ring').classList.remove('hint');
  }
  function coachTick(w: World) {
    // 점선 경고: 걸친 동안 + 내려온 뒤 1초 더 (판마다 처음 걸친 때 한 번 센다)
    if (lineTip && w.danger > 0) {
      if (lineUntil < 0) setN(LINE_KEY, getN(LINE_KEY) + 1);
      lineUntil = w.tick + TICKS;
    }
    if (lineUntil >= 0 && w.tick <= lineUntil) { coachSet('line', '⚠️ <b>점선 위</b>에 2초 넘게 있으면 끝!', true); return; }
    if (coachStep === 'drag' && w.log.length > 0) coachStep = 'merge';
    if (coachStep === 'merge' && w.merges > 0) {
      coachStep = 'merged'; coachUntil = w.tick + 3 * TICKS;
      setN(COACH_KEY, 1);
      $('ring').classList.add('hint');
    }
    if (coachStep === 'merged' && w.tick > coachUntil) coachStep = '';
    if (coachStep === 'drag') coachSet('drag', '<span class="hand">👆</span>좌우로 끌어 자리를 정하고<br>손을 떼면 <b>떨어져요</b>');
    else if (coachStep === 'merge') coachSet('merge', '<b>같은 과일</b>끼리 닿으면<br>한 단계 큰 과일로 합쳐져요');
    else if (coachStep === 'merged') coachSet('merged', '합쳐졌어요! 아래 순서대로 커져요<br>🍉 <b>수박</b>까지 만들어 봐요');
    else coachSet('');
  }

  // ---------- 시작 · 끝 ----------
  const report = (w: World): RunReport => ({ run: runId, seed, log: w.log.slice(), score: w.score, merges: w.merges, maxChain: w.maxChain, topFruit: w.topFruit, pops: w.pops.slice(), rules: FRUIT_RULES });
  function dropWorld() { W?.destroy(); W = null; }
  function toHome() {
    phase = 'home'; dropWorld(); aimId = null; queued = false; closePop(); coachSet('');
    $('game').classList.add('hidden'); $('home').classList.remove('hidden');
    bgm('main');
    renderHome();
    // 보관했던 판을 보내고 (이미 서버에 들어간 판이어도) 최고 점수 · 해피코인을 서버 값으로 다시 맞춘다
    void api.flush().finally(() => { void refreshInfo(); void refreshLeague(); });
  }
  async function refreshInfo() {
    const seq = misSeq;
    const [s, m] = await Promise.allSettled([api.state(), api.missions()]);
    if (s.status === 'fulfilled') info = s.value;
    if (m.status === 'fulfilled' && seq === misSeq) setMissions(m.value);
    if (phase === 'home') renderHome();
  }
  let starting = false;
  /** daily: 오늘의 도전 판 (그날 모두 같은 과일 순서 — 기록은 오늘의 도전 순위에만).
   *  'league': 퍼즐 주간리그 판 (그 주 모두 같은 시드, 한 번뿐 — 확인 창은 startLeague 가 먼저 연다) */
  async function startRun(kind: boolean | 'league' | { duel: string } = false) {
    const daily = kind === true, isLeague = kind === 'league', duel = typeof kind === 'object' ? kind.duel : '';
    if (starting) return;
    starting = true;
    // 기다리는 동안 창의 다른 단추(메인으로 · 이어서)를 누르지 못하게
    const btns = [...$('pop').querySelectorAll<HTMLButtonElement>('button'), $<HTMLButtonElement>('startBtn'), $<HTMLButtonElement>('dailyBtn'), ...$('leagueBox').querySelectorAll<HTMLButtonElement>('button')];
    for (const b of btns) b.disabled = true;
    pressedBtn(btns)?.classList.add('wait');
    const from = phase;
    let best = info.best;
    try {
      const r: StartResult = duel ? await duelUi!.startDuel(duel) : isLeague ? await api.leagueStart() : daily ? await api.dailyStart() : await api.start();
      runId = r.run; seed = r.seed;
      dailyDay = daily ? (r.day ?? 'today') : '';
      leagueWeek = isLeague ? (r.league ?? 'league') : '';
      duelId = duel;
      if (daily) best = r.dailyBest ?? 0;
      // 리그: 한 번뿐인 판이라 '최고 기록!' 기준이 없다
      if (isLeague || duel) best = 0;
    } catch (e) {
      starting = false;
      for (const b of btns) { b.disabled = false; b.classList.remove('wait'); }
      if (duel) {
        toast(duelUi ? duelUi.duelErrorText(e) : '도전장 판을 시작하지 못했어요', 2800);
        return;
      }
      if (isLeague) {
        toast(leagueUi ? leagueUi.puzzleLeagueErrorText(e) : '리그 판을 시작하지 못했어요. 잠시 뒤 다시 해 주세요', 2800);
        void refreshLeague();
        return;
      }
      toast(e instanceof ApiError && e.message === 'game closed' ? '지금은 닫혀 있는 게임이에요' : 'HAPPY WORLD에 연결하지 못했어요. 다시 해 주세요');
      return;
    }
    starting = false;
    for (const b of btns) { b.disabled = false; b.classList.remove('wait'); }
    // 기다리는 사이 다른 화면(메인 등)으로 갔으면 판을 열지 않는다
    if (phase !== from) return;
    closePop();
    dropWorld();
    W = new World(seed);
    popsSeen = 0;
    // 리그 판은 하루 미션 · 수박 팡 보너스에 세지 않는다 (서버도 세지 않음 — 빈 watch 는 알림 · '+10 🪙' 이 없다)
    watch = createMissionWatch(isLeague || duel ? null : todayMissions(), m => { toast(`🎯 미션 달성! ${missionText(m)}`, 2600); sfx('coin', { delay: 200 }); });
    bestAtStart = best; passedBest = false; dieT = 0; lastResult = null;
    fx.clear(); aimId = null; queued = false; shake = 0; acc = 0; aimX = BOX_W / 2; keys.left = keys.right = false;
    phase = 'play';
    coachStart();
    $('home').classList.add('hidden'); $('game').classList.remove('hidden');
    resize(); hud();
    bgm('main');
    sfx('fruitPick');
  }
  const resume = () => { closePop(); phase = 'play'; acc = 0; };
  function showPause() {
    if (phase !== 'play') return;
    phase = 'paused'; aimId = null; queued = false; keys.left = keys.right = false;
    popup(`<h3>멈춤</h3>
      <div class="info">지금 점수 <b>${fmt(W?.score ?? 0)}</b></div>
      <div class="col">
        <button class="btn primary" id="pResume">이어서</button>
        ${leagueWeek || duelId ? '' : '<button class="btn" id="pRestart">처음부터</button>'}
        <button class="btn" id="pHome">메인으로</button>
        <div class="row"><button class="btn" id="pSound">⚙️ 소리</button><button class="btn" id="pVibe">${vibeOn ? '📳 진동 켜짐' : '📴 진동 꺼짐'}</button></div>
      </div>
      <div class="note${leagueWeek || duelId ? ' bad' : ''}">${duelId ? '메인으로 나가면 이 도전장은 0점으로 끝나요' : leagueWeek ? '메인으로 나가면 이번 주 리그 도전이 기록 없이 끝나요' : '처음부터 · 메인으로 나가면 이 판은 기록되지 않아요'}</div>`, el => {
      el.querySelector('#pResume')!.addEventListener('click', resume);
      el.querySelector('#pRestart')?.addEventListener('click', () => void startRun(!!dailyDay));
      el.querySelector('#pHome')!.addEventListener('click', toHome);
      el.querySelector('#pSound')!.addEventListener('click', openSound);
      el.querySelector('#pVibe')!.addEventListener('click', e => {
        vibeOn = !vibeOn;
        try { localStorage.setItem(VIBE_KEY, vibeOn ? '1' : '0'); } catch { /* 저장 못 함 */ }
        (e.currentTarget as HTMLElement).textContent = vibeOn ? '📳 진동 켜짐' : '📴 진동 꺼짐';
        vibe(20);
      });
    });
  }
  document.addEventListener('visibilitychange', () => { if (document.hidden && phase === 'play') showPause(); });

  async function finishRun() {
    if (!W) return;
    phase = 'result';
    const w = W;
    const day = dailyDay, lg = leagueWeek || (duelId ? 'duel' : '');
    const localNew = !lg && w.score > bestAtStart;
    bgm(lg || localNew ? 'win' : 'lose');
    if (localNew) sfx('newRecord');
    renderResult(w, null, true);
    let res: FinishResult | null = null, why = '';
    try {
      res = await api.finish(report(w));
    } catch (e) {
      why = e instanceof ApiError ? e.message : 'error';
    }
    // 화면을 떠났어도(메인 · 다시 하기) 최고 점수 · 해피코인은 먼저 맞춘다 (다음 판의 '최고 기록!' 기준)
    if (lg) {
      // 리그 판: 최고 · 주간 기록 · 도감 · 하루 미션은 그대로 (해피코인만). 리그 카드는 다시 읽는다
      if (res) info = { ...info, siaCoins: res.siaCoins };
      void refreshLeague();
    } else if (res) {
      info = { ...info, best: res.best, weekBest: res.weekBest, siaCoins: res.siaCoins, topFruit: Math.max(info.topFruit, res.topFruit) };
      if (res.missions) {
        setMissions(res.missions);
        // 결과를 기다리는 사이 새 판을 열었으면, 그 판의 알림 · 수박 보너스 미리 보기도 이 진행을 기준으로
        if (W !== w) watch.rebase(res.missions);
      }
      if (!day && (info.weekTop == null || res.weekBest > info.weekTop.score)) void refreshInfo();
    } else if (!why && !day) {
      // 보관만 한 판: 다시 보내면 들어갈 기록이라 기기에서만 먼저 올려 둔다
      info = { ...info, best: Math.max(info.best, w.score), weekBest: Math.max(info.weekBest, w.score), topFruit: Math.max(info.topFruit, w.topFruit) };
    }
    if (!res && !why && !lg) {
      // 보관만 한 판은 하루 미션 · 수박 보너스도 기기에서 미리 더해 둔다 (다음 판의 알림 · '+10 🪙' 이 겹치지 않게 — 서버 값이 오면 바뀐다)
      const mv = missions && missions.day === kstDay(Date.now()) ? missions : null;
      if (mv) {
        const run = runStats({ score: w.score, merges: w.merges, maxChain: w.maxChain, topFruit: w.topFruit, melons: w.pops.length }, true);
        setMissions({ ...mv, melons: Math.min(mv.melonMax, mv.melons + w.pops.length), list: mv.list.map(m => ({ ...m, have: mergeStats({ [m.stat]: m.have }, run)[m.stat] })) });
        if (W !== w) watch.rebase(missions!);
      }
    }
    // 결과를 기다리는 사이 [다시 하기]로 새 판을 열었으면 그 판의 '최고 기록!' 기준도 새 최고로 (같은 종류의 판일 때)
    if ((phase as Phase) === 'play' && W !== w && !passedBest && dailyDay === day && !lg && !leagueWeek && !duelId) {
      // 오늘의 판: 서버가 순위에 둔 기록만 (검사에 걸린 판 · 정산이 끝나 기록되지 않은 판 · 거절된 판의 점수는 넣지 않는다)
      bestAtStart = Math.max(bestAtStart, day ? (res ? (res.daily?.best ?? bestAtStart) : why ? bestAtStart : w.score) : info.best);
    }
    if ((phase as Phase) === 'home') renderHome();
    if (phase !== 'result' || W !== w) return;
    lastResult = res;
    renderResult(w, res, false, why);
  }
  function renderResult(w: World, res: FinishResult | null, waiting: boolean, why = '') {
    if (duelId) { renderDuelResult(w, res, waiting, why); resultScore(w); return; }
    if (leagueWeek) { renderLeagueResult(w, res, waiting, why); resultScore(w); return; }
    const day = dailyDay;
    const newBest = res ? (day ? !!res.daily?.improved && res.verified : res.newBest) : !why && w.score > bestAtStart;
    // 오늘 최고: 서버가 순위에 둔 기록 (late · 검사에 걸린 판이면 이번 점수를 넣지 않는다). 거절된 판도 넣지 않는다
    const best = res ? (day ? (res.daily?.best ?? bestAtStart) : res.best) : why ? bestAtStart : Math.max(bestAtStart, w.score);
    let rankLine = '';
    if (waiting) rankLine = '<div class="note">기록을 확인하는 중…</div>';
    else if (res && !res.verified) rankLine = '<div class="note bad">기록 검사에 걸려 랭킹에 넣지 않았어요</div>';
    else if (res && day && res.daily?.late) rankLine = '<div class="note bad">그날 오늘의 도전 정산이 끝나 기록되지 않았어요</div>';
    else if (res && day) rankLine = `<div class="ranks"><span>📅 오늘의 도전 <b>${res.daily?.place ? res.daily.place + '위' : '-'}</b></span><span>도전 <b>${fmt(res.daily?.total ?? 0)}명</b></span></div>`;
    else if (res) rankLine = `<div class="ranks"><span>전체 <b>${res.rank ? res.rank + '위' : '-'}</b></span><span>이번 주 <b>${res.weekRank ? res.weekRank + '위' : '-'}</b></span></div>`;
    else if (why === 'old rules') rankLine = '<div class="note bad">새 버전이 있어요. 새로고침하면 다음 판부터 기록돼요</div>';
    else if (why) rankLine = '<div class="note bad">이 판은 기록되지 않았어요</div>';
    else rankLine = '<div class="note">연결이 끊겨 기록을 보관했어요. 다음에 다시 보낼게요</div>';
    const coin = res?.gotCoin ? `<div class="coin">🪙 해피코인 +1 (모두 ${fmt(res.siaCoins)})</div>` : '';
    // 하루 미션 · 수박 보너스: 서버가 이 판을 센 결과 (확인 못 한 판이면 지금까지의 진행)
    const mv = waiting ? null : (res?.missions ?? (missions ? { ...missions, gained: 0, newly: [], melonGained: 0 } : null));
    // 버튼을 미션 카드 앞에 둔다: 작은 화면(375×667)에서 결과 창이 길어도 [다시 하기] · [메인] · [랭킹] 이 첫 화면에 보이게
    const melon = waiting ? '' : melonGainHtml(res?.missions ?? null);
    const mis = mv ? missionsHtml(mv, true) : '';
    // 왜 끝났나 (점선) + 한 판 더 할 목표: 최고까지 남은 점수, 최고를 넘었으면 이번 판에 못 만든 다음 과일
    const endWhy = w.log.length < MAX_DROPS ? '<div class="why">과일이 점선 위에 2초 넘게 있어서 끝났어요</div>' : '';
    const goal = waiting ? ''
      : !newBest && best > w.score ? `<div class="goal">${day ? '오늘 최고' : '최고 기록'}까지 <b>${fmt(best - w.score)}</b>점 남았어요!</div>`
      : w.topFruit < TOP ? `<div class="goal">다음 목표: ${fruitTag(w.topFruit + 1)} 만들기</div>` : '';
    popup(`<h3>${newBest ? (day ? '오늘 최고 기록!' : '최고 기록!') : day ? '오늘의 도전 끝' : '게임 끝'}</h3>${endWhy}
      <div class="score ${newBest ? 'big' : ''}">${fmt(w.score)}</div>
      <div class="topfruit"><small>이번 판 최고 과일</small>${fruitTag(w.topFruit)}</div>
      <div class="stats">
        <div><small>${day ? '오늘 최고' : '최고 점수'}</small><b>${fmt(best)}</b></div>
        <div><small>합친 횟수</small><b>${fmt(w.merges)}</b></div>
        <div><small>최대 연쇄</small><b>${fmt(w.maxChain)}</b></div>
      </div>
      ${goal}${rankLine}${coin}${melon}
      <div class="row"><button class="btn primary" id="rAgain">다시 하기</button></div>
      <div class="row"><button class="btn" id="rHome">메인</button><button class="btn" id="rRank">🏆 랭킹</button></div>
      ${mis}`, el => {
      el.querySelector('#rAgain')!.addEventListener('click', () => void startRun(!!day));
      el.querySelector('#rHome')!.addEventListener('click', toHome);
      el.querySelector('#rRank')!.addEventListener('click', () => void waitOn(openRank()));
    });
    if (newBest && !waiting) $('pop').querySelector('.score')?.classList.add('stamp');
    resultScore(w, newBest && !waiting);
    if (mv?.gained || res?.missions?.melonGained) sfx('coin', { delay: 300 });
  }
  /** 퍼즐 주간리그 판의 결과: 리그 기록 · 순위만 (최고 기록 · 해피코인 · 주간 순위 · 미션 · 수박 보너스 없음). 다시 하기 = 보통 판 */
  function renderLeagueResult(w: World, res: FinishResult | null, waiting: boolean, why: string) {
    let line = '';
    if (waiting) line = '<div class="note">기록을 확인하는 중…</div>';
    else if (!res && why === 'old rules') line = '<div class="note bad">새 버전이 있어요. 이 판은 기록되지 않았어요</div>';
    else if (!res && why) line = '<div class="note bad">이 판은 기록되지 않았어요</div>';
    else if (!res) line = '<div class="note">연결이 끊겨 기록을 보관했어요. 다음에 다시 보낼게요</div>';
    else if (!res.verified) line = '<div class="note bad">기록 검사에 걸려 리그에 넣지 않았어요</div>';
    popup(`<h3>🏆 리그 도전 끝</h3>
      <div class="score">${fmt(w.score)}</div>
      <div class="topfruit"><small>이번 판 최고 과일</small>${fruitTag(w.topFruit)}</div>
      <div class="stats">
        <div><small>리그 순위</small><b>${res?.league?.recorded && res.league.place ? res.league.place + '위' : '-'}</b></div>
        <div><small>합친 횟수</small><b>${fmt(w.merges)}</b></div>
        <div><small>최대 연쇄</small><b>${fmt(w.maxChain)}</b></div>
      </div>
      ${line}<div id="rLeague"></div>
      <div class="row"><button class="btn primary" id="rAgain">보통 판 하기</button></div>
      <div class="row"><button class="btn" id="rHome">메인</button><button class="btn" id="rRank">🏆 리그 순위</button></div>`, el => {
      const le = res && leagueUi ? leagueUi.puzzleLeagueResultEl('fruit', res.league) : null;
      const slot = el.querySelector('#rLeague')!;
      if (le) slot.replaceWith(le); else slot.remove();
      el.querySelector('#rAgain')!.addEventListener('click', () => void startRun());
      el.querySelector('#rHome')!.addEventListener('click', toHome);
      el.querySelector('#rRank')!.addEventListener('click', () => void openLeagueRank());
    });
  }
  /** 도전장 판의 결과: 내 점수 + 승패 / 상대 기다리는 중 (shared/duel.js duelResultEl). 다시 하기 = 보통 판 */
  function renderDuelResult(w: World, res: FinishResult | null, waiting: boolean, why: string) {
    let line = '';
    if (waiting) line = '<div class="note">기록을 확인하는 중…</div>';
    else if (!res && why === 'old rules') line = '<div class="note bad">새 버전이 있어요. 이 판은 기록되지 않았어요</div>';
    else if (!res && why) line = '<div class="note bad">이 판은 기록되지 않았어요</div>';
    else if (!res) line = '<div class="note">연결이 끊겨 기록을 보관했어요. 다음에 다시 보낼게요</div>';
    else if (!res.verified) line = '<div class="note bad">기록 검사에 걸려 0점으로 기록됐어요</div>';
    popup(`<h3>⚔️ 도전장 끝</h3>
      <div class="score">${fmt(w.score)}</div>
      <div class="topfruit"><small>이번 판 최고 과일</small>${fruitTag(w.topFruit)}</div>
      <div class="stats">
        <div><small>합친 횟수</small><b>${fmt(w.merges)}</b></div>
        <div><small>최대 연쇄</small><b>${fmt(w.maxChain)}</b></div>
      </div>
      ${line}<div id="rDuel"></div>
      <div class="row"><button class="btn primary" id="rAgain">보통 판 하기</button></div>
      <div class="row"><button class="btn" id="rHome">메인</button></div>`, el => {
      const de = res && duelUi ? duelUi.duelResultEl(res.duel ?? null) : null;
      const slot = el.querySelector('#rDuel')!;
      if (de) slot.replaceWith(de); else slot.remove();
      el.querySelector('#rAgain')!.addEventListener('click', () => void startRun());
      el.querySelector('#rHome')!.addEventListener('click', toHome);
    });
  }
  async function openLeagueRank() {
    try {
      if (!leagueUi) throw new Error('no league');
      await leagueUi.openPuzzleLeagueRanking(opts.league?.meId ?? null);
    } catch { toast('랭킹을 불러오지 못했어요'); }
  }
  async function openRank() {
    if (local) { toast('테스트 모드에서는 랭킹이 없어요'); return; }
    if (!(await opts.openRanking())) toast('랭킹을 불러오지 못했어요');
  }

  // ---------- 떨어뜨리기 ----------
  function tryDrop() {
    if (!W || phase !== 'play') return;
    // 기다리는 시간이 거의 끝났을 때 누른 것만 기억한다: 더블클릭 · 두 번 눌리는 마우스의 두 번째 클릭이 0.5초 뒤 하나 더 떨어지지 않게
    if (!W.canDrop()) { queued = W.wait * DROP_GAP <= QUEUE_TICKS; return; }
    queued = false;
    const f = W.drop(aimX);
    if (!f) return;
    sfx('fruitDrop', { rate: 1.25 - f.level * 0.07 });
    vibe(8);
  }
  function effects(ev: MergeEvent) {
    if (!W) return;
    const lv = ev.made ? ev.made.level : TOP;
    const r = radiusOf(lv);
    // 단계가 높을수록 음이 높아진다
    sfx('fruitMerge', { rate: Math.min(2, 0.8 + ev.level * 0.1), volume: Math.min(1, 0.6 + ev.level * 0.04) });
    vibe(Math.min(40, 8 + ev.level * 3));
    // 과즙 방울 + 파편 + 과일 색 고리 + 번쩍임 (큰 과일일수록 크게)
    fx.burst(rgbOf(ev.level), ev.x, ev.y, r, ev.level);
    const size = Math.min(34, 15 + ev.level * 1.6);
    // 수박 제목('수박 완성!' · '수박 팡!')이 뜨는 합치기는 점수를 제목 아래에 (제목 뒤에 가려지지 않게)
    const melonTitle = !ev.made ? 62 : ev.first && lv === TOP ? 58 : 0;
    const pointsY = BOX_H * 0.6 + melonTitle * 0.8;
    if (melonTitle) fx.text('+' + fmt(ev.points), BOX_W / 2, pointsY, size, WHITE, undefined, 1.3);
    else fx.text('+' + fmt(ev.points), Math.max(24, Math.min(BOX_W - 24, ev.x)), Math.max(LINE_Y * 0.5, ev.y - r - 6), size, WHITE, undefined, 1.3);
    if (ev.chain >= 2) comboFx(ev);
    if (ev.first && lv === TOP) {
      // 이번 판 첫 수박
      melonFx(ev.x, ev.y, '수박 완성!', 58, 1);
      sfx('fruitMelon');
      vibe([30, 40, 30, 40, 80]);
    } else if (!ev.made) {
      // 수박 둘이 합쳐져 사라짐
      melonFx(ev.x, ev.y, '수박 팡!', 62, 1.2);
      sfx('fruitMelon', { rate: 1.2 });
      // 수박 팡 보너스: 오늘 한도가 남았으면 '+10 🪙' (미리 셈 — 해피코인은 판이 끝나 서버가 받을 때)
      if (watch.melonPaid(++popsSeen)) {
        fx.after(14, () => fx.text(`+${missions?.melonCoin ?? 5} 🪙`, BOX_W / 2, pointsY + size + 6, 30, GOLD_LIGHT, 'melonCoin', 0.9));
        sfx('coin', { delay: 350 });
      }
      vibe([40, 40, 100]);
    } else if (ev.level >= 6) shake = Math.max(shake, ev.level - 2);
    if (!passedBest && bestAtStart > 0 && W.score > bestAtStart) {
      passedBest = true;
      sfx('newRecord', { delay: 150 });
      fx.text('최고 기록!', BOX_W / 2, BOX_H * 0.24, 42, GOLD_LIGHT, 'best', 0.55);
      fx.sparkle(BOX_W / 2, BOX_H * 0.24, 40);
      bgm('boss');
    }
  }
  /** 연쇄 연출: 수가 오를수록 글자가 커지고 색이 바뀌며 (금 → 주황 → 분홍 → 무지개), 3 · 5 · 8 연쇄에 들어설 때 한 번씩 더 터진다 */
  function comboFx(ev: MergeEvent) {
    const n = ev.chain, tier = comboTier(n), t = COMBO[tier];
    const cx = BOX_W / 2, cy = BOX_H * 0.36;
    // 음계를 한 칸씩 올라간다 (끝 음에서 멈춤)
    const rate = Math.pow(2, COMBO_SCALE[Math.min(COMBO_SCALE.length - 1, n - 2)] / 12) * 0.9;
    sfx('fruitChain', { rate, volume: 0.75 });
    const sz = Math.min(92, 30 + (n - 1) * 8), sub = Math.min(32, 16 + n * 2);
    fx.text(n + ' 연쇄!', cx, cy, sz, t.col, 'combo', 1, { rainbow: tier >= 4, wob: tier >= 3 });
    fx.text(t.praise, cx, cy + sz * 0.55 + sub * 0.7, sub, t.col, 'praise', 1, { rainbow: tier >= 4 });
    // 이어지는 동안: 합쳐진 자리에 별, 5연쇄부터 테두리가 빛난다
    if (tier >= 2) fx.sparkle(ev.x, ev.y, 4 + tier * 3, 0.7 + tier * 0.15);
    if (tier >= 3) { fx.glow(t.rgb, 0.7 + (tier - 3) * 0.3); vibe([40, 30, 60]); }
    // 문턱에 들어서는 순간
    if (n === 3) {
      fx.ring(cx, cy, 20, 150, t.rgb, 5, 26);
      fx.sparkle(cx, cy, 14, 1.1);
      shake = Math.max(shake, 5);
    } else if (n === 5) {
      // 문턱의 덧소리는 다른 소리로 (fruitChain 을 또 내면 소리 간격 제한에 걸려 다음 연쇄의 음이 빠진다)
      sfx('fruitBuy', { rate: 1, volume: 0.45, delay: 90 });
      fx.flash(t.rgb, 0.22);
      fx.ring(cx, cy, 20, 190, t.rgb, 7, 30);
      fx.after(6, () => fx.ring(cx, cy, 20, 230, '255,255,255', 3, 30));
      fx.sparkle(cx, cy, 26, 1.4);
      fx.confetti(30, BOX_H - 10, 12, 1.5); fx.confetti(BOX_W - 30, BOX_H - 10, 12, 1.5);
      shake = Math.max(shake, 9);
    } else if (n === 8) {
      sfx('fruitBuy', { rate: 1.34, volume: 0.5, delay: 90 });
      fx.flash('255,255,255', 0.4);
      for (let i = 0; i < 3; i++) fx.after(i * 7, () => fx.ring(cx, cy, 20, 200 + i * 50, COMBO[2 + i].rgb, 8 - i * 2, 32));
      fx.sparkle(cx, cy, 40, 1.7);
      fx.confetti(30, BOX_H - 10, 18, 1.7); fx.confetti(BOX_W - 30, BOX_H - 10, 18, 1.7); fx.confetti(cx, BOX_H - 10, 14, 1.9);
      shake = Math.max(shake, 14);
      vibe([40, 30, 40, 30, 90]);
    }
  }
  /** 수박 연출: 판이 흔들리고 번쩍, 고리 세 겹 + 반짝이가 세 번 터지고 색종이가 솟는다 */
  function melonFx(X: number, Y: number, title: string, size: number, power: number) {
    shake = Math.max(shake, 18 * power);
    fx.flash('255,255,255', 0.45);
    fx.glow(MELON_RGB[0], 1);
    const R = radiusOf(TOP);
    for (let i = 0; i < 3; i++) fx.after(i * 6, () => fx.ring(X, Y, R * 0.6, R * (1.9 + i * 0.7), MELON_RGB[i], 9 - i * 2, 34));
    fx.sparkle(X, Y, 44, 1.2 * power);
    fx.after(10, () => fx.sparkle(X, Y, 30, 1.7 * power));
    fx.after(22, () => { fx.sparkle(X, Y, 24, 2.1 * power); fx.confetti(X, Y, 26, 1.3 * power); });
    fx.confetti(40, BOX_H - 10, 14, 1.8); fx.confetti(BOX_W - 40, BOX_H - 10, 14, 1.8);
    fx.text(title, BOX_W / 2, BOX_H * 0.6, size, TEXT_PINK, 'melon', 0.5, { rainbow: true, wob: true });
  }
  /** 한 틱 진행 */
  function tick() {
    if (!W) return;
    if (keys.left !== keys.right) aimX += keys.left ? -5 : 5;
    aimX = clampX(aimX, W.cur);
    if (queued && W.canDrop()) tryDrop();
    const evs = W.step();
    for (const ev of evs) effects(ev);
    if (evs.length) { hud(); watch.update(W); }
    coachTick(W);
    if (W.over) {
      coachSet('');
      phase = 'dying'; dieT = 0; aimId = null; queued = false;
      sfx('fruitOver');
      vibe([80, 60, 200]);
      // 끝나는 연출 중에 앱을 닫아도 다음에 보낼 수 있게 바로 보관
      api.keep(report(W));
    }
  }

  // ---------- 조작 ----------
  const area = $('playArea');
  const toBoxX = (clientX: number) => { const r = cv.getBoundingClientRect(); return ((clientX - r.left) / (r.width || 1)) * BOX_W; };
  area.addEventListener('pointerdown', e => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    if (phase !== 'play' || !W || aimId !== null) return;
    e.preventDefault();
    aimId = e.pointerId;
    aimX = clampX(toBoxX(e.clientX), W.cur);
    try { area.setPointerCapture(e.pointerId); } catch { /* 그대로 */ }
  });
  area.addEventListener('pointermove', e => {
    if (phase !== 'play' || !W) return;
    // 마우스는 누르지 않아도 따라간다
    if (aimId === e.pointerId || (aimId === null && e.pointerType === 'mouse')) aimX = clampX(toBoxX(e.clientX), W.cur);
  });
  area.addEventListener('pointerup', e => {
    if (aimId !== e.pointerId) return;
    aimId = null;
    if (phase !== 'play' || !W) return;
    aimX = clampX(toBoxX(e.clientX), W.cur);
    tryDrop();
  });
  const cancel = (e: PointerEvent) => { if (aimId === e.pointerId) aimId = null; };
  area.addEventListener('pointercancel', cancel);
  area.addEventListener('lostpointercapture', cancel);

  // 키보드: ← → 로 옮기고 스페이스(또는 Enter · ↓)로 떨어뜨리기, Esc · P 멈춤
  addEventListener('keydown', e => {
    if (document.querySelector('.sia-snd-dim')) return;   // 소리 설정 창이 열려 있으면 키는 그 창 몫
    if (starting) return;   // 새 판을 여는 중
    if (phase === 'paused' && (e.key === 'Escape' || e.key === 'p' || e.key === 'P')) { resume(); e.preventDefault(); return; }
    if (phase === 'home' || !$('overlay').classList.contains('hidden')) return;
    if (e.key === 'Escape' || e.key === 'p' || e.key === 'P') { showPause(); e.preventDefault(); return; }
    if (phase !== 'play' || !W) return;
    if (e.key === 'ArrowLeft') { keys.left = true; e.preventDefault(); }
    else if (e.key === 'ArrowRight') { keys.right = true; e.preventDefault(); }
    else if (e.key === ' ' || e.key === 'Enter' || e.key === 'ArrowDown') { e.preventDefault(); if (!e.repeat) tryDrop(); }
  });
  addEventListener('keyup', e => { if (e.key === 'ArrowLeft') keys.left = false; else if (e.key === 'ArrowRight') keys.right = false; });
  addEventListener('blur', () => { keys.left = keys.right = false; });

  $('pauseBtn').addEventListener('click', () => { sfx('click'); showPause(); });
  $('startBtn').addEventListener('click', () => { sfx('click'); void startRun(); });
  $('dailyBtn').addEventListener('click', () => { sfx('click'); void startRun(true); });
  $('rankBtn').addEventListener('click', () => { sfx('click'); void waitOn(openRank()); });
  $('soundBtn').addEventListener('click', () => { sfx('click'); openSound(); });
  $('themeBtn').addEventListener('click', () => {
    sfx('click');
    void waitOn(openThemes({ api, popup, closePop, toast, sfx, onCoins: n => { info = { ...info, siaCoins: n }; renderHome(); }, canOpen: () => phase === 'home' && !starting }));
  });

  // ---------- 그리기 ----------
  /** 상자 바탕은 테마 · 크기가 바뀔 때만 다시 만든다 */
  let backCv: HTMLCanvasElement | null = null, backKey = '';
  function back(): HTMLCanvasElement {
    const key = theme().id + boxArtKey() + ':' + cv.width + 'x' + cv.height;
    if (backCv && backKey === key) return backCv;
    backCv ??= document.createElement('canvas');
    backCv.width = cv.width; backCv.height = cv.height;
    const x = backCv.getContext('2d')!;
    x.setTransform(dpr * sc, 0, 0, dpr * sc, 0, 0);
    drawBox(x, theme(), BOX_W, BOX_H);
    backKey = key;
    return backCv;
  }

  /** 과일이 처음 닿은 틱 (내려앉는 그림용) · 눌렸다 펴지는 길이 */
  const landedAt = new WeakMap<object, number>();
  const LAND_TICKS = 14;
  function drawBoard(T: number, k: number) {
    if (!W) return;
    const x = bx, w = W, px = dpr * sc;
    x.setTransform(1, 0, 0, 1, 0, 0);
    x.drawImage(back(), 0, 0);
    x.setTransform(px, 0, 0, px, 0, 0);
    if (shake > 0.3) { x.translate((Math.random() - 0.5) * shake, (Math.random() - 0.5) * shake * 0.6); shake *= Math.pow(0.86, k); } else shake = 0;
    const dead = phase === 'dying' || phase === 'result';
    // 끝이 가까우면 선이 빨갛게: 선 위에 걸친 과일(danger) 또는 선 바로 아래까지 쌓임
    let warn = w.danger > 0 ? 0.4 + w.danger * 0.6 : 0;
    if (!warn) for (const f of w.fruits.values()) if (f.landed && f.body.position.y - f.r < LINE_Y + 26) { warn = 0.25; break; }
    if (dead) warn = 1;
    fx.drawUnder(x, k);
    drawLine(x, T, warn);
    // 매달린 과일 + 떨어질 자리 안내 선
    if (!dead) {
      const r = radiusOf(w.cur), grow = 1 - w.wait;
      const X = clampX(aimX, w.cur);
      x.save();
      x.globalAlpha = 0.9 * grow;
      x.strokeStyle = theme().guide; x.lineWidth = 2.5; x.setLineDash([3, 9]); x.lineCap = 'round';
      x.beginPath(); x.moveTo(X, HANG_Y + r + 4); x.lineTo(X, BOX_H - 4); x.stroke();
      x.restore();
      if (grow > 0.05) { x.globalAlpha = Math.min(1, grow * 1.5); drawFruit(x, w.cur, X, HANG_Y, r * (0.5 + 0.5 * grow), px); x.globalAlpha = 1; }
    }
    // 과일
    for (const f of w.fruits.values()) {
      const p = f.body.position;
      // 합쳐져 생긴 과일은 살짝 커졌다 줄어든다
      const age = w.tick - f.born;
      // (판이 멈춘 동안에는 틱이 가지 않으므로 등장 연출을 그리지 않는다 — 부풀다 만 채 하얗게 굳어 보이지 않게)
      const fresh = f.merged && phase === 'play';
      const s = fresh && age < POP_TICKS ? popScale(age / POP_TICKS, f.level) : 1;
      const grey = dead && dieT * (BOX_H / DIE_SEC) > p.y - f.r;
      // 떨어뜨린 과일이 처음 닿는 순간: 먼지가 일고 살짝 눌렸다 펴진다 (그림만 — 물리와 무관)
      let squash = 0;
      if (f.landed && !f.merged && !CALM) {
        let at = landedAt.get(f);
        if (at === undefined) {
          landedAt.set(f, (at = w.tick));
          // 이미 놓여 있던 과일(이어 하기 · 다시 그리기)은 건너뛴다
          if (w.tick - f.born < 240 && phase === 'play') fx.dust(p.x, p.y + f.r, f.r);
          else landedAt.set(f, (at = -1e9));
        }
        const a = w.tick - at;
        if (a < LAND_TICKS) squash = Math.sin((a / LAND_TICKS) * Math.PI) * 0.13 * (1 - a / LAND_TICKS);
      }
      if (squash > 0.004) {
        x.save();
        x.translate(p.x, p.y + f.r); x.scale(1 + squash, 1 - squash); x.translate(-p.x, -(p.y + f.r));
        drawFruit(x, f.level, p.x, p.y, f.r * s, px, f.body.angle, grey);
        x.restore();
      } else drawFruit(x, f.level, p.x, p.y, f.r * s, px, f.body.angle, grey);
      // 갓 생긴 과일은 하얗게 빛나다 제 색으로
      if (fresh && age < 9) {
        x.globalAlpha = (1 - age / 9) * 0.6; x.fillStyle = WHITE;
        x.beginPath(); x.arc(p.x, p.y, f.r * s, 0, 7); x.fill(); x.globalAlpha = 1;
      }
    }
    decorateBox(x, T);
    fx.draw(x, k);
  }

  /** 하단 진화 순서 고리: 체리 → … → 수박. 이번 판에 나온 단계까지 밝게 */
  let ringKey = '';
  let ringTop = 0, ringPopLv = 0, ringPopAt = 0, ringPopEnd = false;
  function drawRing() {
    const top = W?.topFruit ?? 0;
    // 새 단계가 켜지는 순간: 그 동그라미가 통 튀고 고리가 번진다 (0.45초 동안은 매 프레임 다시 그린다)
    if (top > ringTop && ringTop > 0 && !CALM) { ringPopLv = top; ringPopAt = performance.now(); }
    ringTop = top;
    const popT = ringPopLv ? (performance.now() - ringPopAt) / 450 : 1;
    if (popT >= 1) ringPopLv = 0;
    const key = top + ':' + rcv.width;
    if (key === ringKey && !ringPopLv && !ringPopEnd) return;
    // 튀는 동안 그린 마지막 그림(조금 커진 채)을 한 번 더 제 크기로 고쳐 그린다
    ringPopEnd = !!ringPopLv;
    ringKey = key;
    const x = rx, RW = rcv.width / dpr;
    x.setTransform(dpr, 0, 0, dpr, 0, 0);
    x.clearRect(0, 0, RW, RING_H);
    // 동그라미 사이에 화살표(›) 자리를 남긴다
    const step = RW / TOP, r = Math.max(4, Math.min(RING_H / 2 - 5, step / 2 - 7));
    for (let lv = 1; lv <= TOP; lv++) {
      const X = (lv - 0.5) * step, Y = RING_H / 2 + 1, lit = lv <= top;
      const pop = lv === ringPopLv ? Math.sin(popT * Math.PI) * 0.45 * (1 - popT * 0.5) : 0;
      if (pop > 0) {
        x.globalAlpha = (1 - popT) * 0.9; x.strokeStyle = colorOf(lv); x.lineWidth = 3;
        x.beginPath(); x.arc(X, Y, Math.min(RING_H / 2 - 1.5, r + 3 + popT * 12), 0, 7); x.stroke();
        x.save(); x.translate(X, Y); x.scale(1 + pop, 1 + pop); x.translate(-X, -Y);
      }
      x.globalAlpha = lit ? 1 : 0.38;
      x.beginPath(); x.arc(X, Y, r + 3, 0, 7);
      x.fillStyle = lit ? 'rgba(255,255,255,.9)' : 'rgba(255,255,255,.5)'; x.fill();
      x.lineWidth = 2; x.strokeStyle = lit ? colorOf(lv) : 'rgba(90,60,40,.45)'; x.stroke();
      // 작게 보이는 고리 그림은 단계와 상관없이 같은 크기
      drawFruit(x, lv, X, Y + 1, r * 0.72, dpr, 0, !lit);
      if (pop > 0) x.restore();
      if (lv < TOP) { x.globalAlpha = 0.5; x.fillStyle = '#5a3c28'; x.font = '10px sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText('›', X + step / 2, Y); }
    }
    x.globalAlpha = 1;
  }
  let nextShown = 0;
  function drawNext() {
    if (!W || (W.next === nextShown && !needRedraw)) return;
    nextShown = W.next;
    nx.setTransform(dpr, 0, 0, dpr, 0, 0);
    nx.clearRect(0, 0, 34, 34);
    drawFruit(nx, W.next, 17, 19, 8 + W.next * 1.3, dpr);
  }

  // ---------- 반복 ----------
  let last = performance.now(), T0 = 0, drewStill = false;
  function frame(now: number) {
    const dt = Math.min(0.1, (now - last) / 1000); last = now; T0 += dt;
    const k = Math.min(3, dt * 60);
    if (W && phase !== 'home') {
      if (phase === 'play') {
        // 고정 스텝 (1/60초). 느린 기기에서는 한 프레임에 여러 틱, 판 안의 시계는 진짜 시간보다 빨리 가지 않는다
        acc = Math.min(acc + dt, 4 / TICKS);
        while (acc >= 1 / TICKS && (phase as Phase) === 'play') { acc -= 1 / TICKS; tick(); }
      } else if (phase === 'dying') {
        dieT += dt;
        if (dieT > DIE_SEC + 0.6) void finishRun();
      }
      // 멈춤 · 결과 화면에서 연출이 다 끝나면 판은 그대로 두고 다시 그리지 않는다
      const still = (phase === 'paused' || phase === 'result') && !fx.busy() && shake === 0;
      if (!still || !drewStill || needRedraw) { drawBoard(T0, k); if (needRedraw) ringKey = ''; drawRing(); drawNext(); needRedraw = false; }
      drewStill = still;
    }
    requestAnimationFrame(frame);
  }
  renderHome();
  bgm('main');
  void loadFruits().then(() => { clearSprites(); needRedraw = true; ringKey = ''; nextShown = 0; drawLogo($<HTMLCanvasElement>('logoArt')); });
  // 상자 안 · 화면 바탕 그림, 합쳐질 때 효과 그림 (못 불러오면 코드로 그린 것 그대로)
  void loadThemeArt().then(() => { needRedraw = true; });
  void loadFxArt();
  void api.flush().then(n => { if (n) void refreshInfo(); });
  // 퍼즐 주간리그: 이번 주 시아과일이면 카드. 로비 배너(?league=1)로 왔고 아직 도전 전이면 확인 창을 바로 연다 (확인 없이 시작하지 않는다)
  if (opts.league) {
    const auto = opts.league.auto;
    void refreshLeague().then(() => {
      if (auto && league && leagueUi?.leagueChance(league) === 'ready' && phase === 'home') void startLeague();
    });
  }
  requestAnimationFrame(frame);
  // 도전장: 로비 카드에서 ?duel=<id> 로 왔으면 확인 창 → 시작 (확인 없이 시작하지 않는다). 테스트 모드에는 없다
  const duelArg = local ? null : takeDuelParam();
  if (duelArg) {
    void (async () => {
      try {
        duelUi = await loadDuel();
        const d = await duelUi.getDuel(duelArg);
        const why = duelUi.duelBlockedText(d);
        if (why) { toast(why, 2800); return; }
        if (phase === 'home' && await duelUi.confirmDuel(d) && phase === 'home') await startRun({ duel: d.id });
      } catch (e) {
        toast(duelUi ? duelUi.duelErrorText(e) : '도전장을 불러오지 못했어요', 2800);
      }
    })();
  }
  if (local) (window as unknown as Record<string, unknown>).__fruit = { get W() { return W; }, get phase() { return phase; }, drop: (x: number) => { aimX = x; tryDrop(); }, startRun, fx, effects, get texts() { return fx.texts; }, get result() { return lastResult; }, get missions() { return missions; } };
}
