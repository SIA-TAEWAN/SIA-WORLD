// 시아스와이프 화면: 메인 → 게임(점수 띠 · 다음 타일 · 4×4 판 · 정령 마당) → 끝(타일 뒤집으며 점수) → 결과.
// 판은 기기에서 돌고(src/rules.ts = 서버와 같은 규칙), 끝나면 미는 방향 기록을 보내 서버가 다시 돌려 점수를 확정한다.
import * as SPR from '../../../pang/src/game/spirits.js';
import * as PangScene from '../../../pang/src/ui/scene.js';
import { COLOR, css } from '../../../../shared/theme.js';
import { mountSeason } from '../../../../shared/season.js';
import {
  canMove, encodeLog, move, newGame, slide, spawnCells, SIZE, SWIPE_RULES, tileScore,
  type Dir, type MoveEvent, type SwipeState,
} from '../rules.ts';
import { loadDuel, takeDuelParam, type DuelModule, type PuzzleLeagueModule } from '../net/world.ts';
import { ApiError, type SwipeApi, type SwipeInfo, type FinishResult, type LeagueStatus, type MissionView, type StartResult } from '../net/api.ts';
import { createMissionWatch, missionView, rowText, type MissionRow } from '../../../../supabase/functions/_shared/missions.ts';
import { addMove, emptyRunStats, MISSIONS, withState } from '../../../../supabase/functions/_shared/swipe/missions.ts';
import { createMissionStore, missionsHtml, renderHomeMissions } from '../../../../shared/missions-ui.js';
import { createFx } from './fx.ts';
import { bump as bumpEl, confetti, countUp, reduced } from './juice.ts';
import { rr, scoreTile, tile } from './tiles.ts';
import { crowned, decorateBoard, drawCrown, onTheme, spiritOf, theme } from './themes.ts';
import { boardArt, drawCellArt } from './art.ts';
import { openThemes } from './theme-shop.ts';
import { sameBump, sameBumpText } from './hint.ts';

const GOLD_LIGHT = css(COLOR.primaryLight), WHITE = css(COLOR.white);
/** 큰 글자 (시아팡팡 · 시아블록과 같은 분홍) */
const TEXT_PINK = '#FFB3C8';
/** 연달아 합친 횟수 → 칭찬 */
const PRAISE: Record<number, string> = { 4: '좋아요!', 7: '멋져요!', 10: '대단해요!' };
/** 마우스 쓰는 기기: 판 아래에 '방향키로 밀어요' 안내 */
const FINE = typeof matchMedia !== 'undefined' && matchMedia('(pointer: fine)').matches;
const HOWTO_KEY = 'sia:swipe:howto';
/** 1+1 · 2+2 안내를 이미 본 숫자들 ('1' · '2' · '12') */
const SAME_TIP_KEY = 'sia:swipe:tipSame';
/** 방향 → [x, y] */
const VEC: Record<Dir, [number, number]> = { 0: [0, -1], 1: [1, 0], 2: [0, 1], 3: [-1, 0] };
const KEYS: Record<string, Dir> = { ArrowUp: 0, ArrowRight: 1, ArrowDown: 2, ArrowLeft: 3, w: 0, d: 1, s: 2, a: 3, W: 0, D: 1, S: 2, A: 3 };
const ease = (t: number) => 1 - Math.pow(1 - Math.min(1, Math.max(0, t)), 3);

interface SoundModule {
  play(name: string, o?: { volume?: number; rate?: number; delay?: number }): void;
  playBgm(game: string, scene?: string): void;
  openSoundSettings(onClose?: () => void): HTMLElement;
}
export interface AppOpts {
  api: SwipeApi;
  info: SwipeInfo;
  /** 오늘의 미션 (불러오지 못했으면 null — 카드를 숨긴다) */
  missions: MissionView | null;
  local: boolean;
  /** 개발용 시작 판 (&big=1) */
  start?: readonly number[];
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

  // ---------- 소리 · 진동 ----------
  let snd: SoundModule | null = null;
  const sfx = (name: string, o?: { volume?: number; rate?: number; delay?: number }) => { try { snd?.play(name, o); } catch { /* 소리는 없어도 계속 */ } };
  let bgmScene = 'main';
  const bgm = (scene: string) => { bgmScene = scene; try { snd?.playBgm('swipe', scene); } catch { /* 배경음은 없어도 계속 */ } };
  opts.loadSound().then(m => { snd = m; bgm(bgmScene); }).catch(() => {});
  const openSound = () => { try { snd?.openSoundSettings(); } catch { /* 없음 */ } };
  const VIBE_KEY = 'sia:swipe:vibe';
  let vibeOn = (() => { try { return localStorage.getItem(VIBE_KEY) !== '0'; } catch { return true; } })();
  const vibe = (p: number | number[]) => { if (!vibeOn) return; try { navigator.vibrate?.(p); } catch { /* 막힌 기기 */ } };

  // ---------- 상태 ----------
  let phase: Phase = 'home';
  let G: SwipeState | null = null;
  let log: Dir[] = [];
  let runId = '', seed = 0;
  /** 지금 판이 오늘의 도전이면 그 날짜 (보통 판은 '') */
  let dailyDay = '';
  /** 지금 판이 퍼즐 주간리그 판이면 그 주 (보통 판은 '') — 한 번뿐인 도전이라 다시 하기 · 처음부터가 없다 */
  let leagueWeek = '';
  /** 이번 주 퍼즐 주간리그 (이번 주 게임이 시아스와이프일 때만, 테스트 모드는 늘 null) */
  let league: LeagueStatus | null = null;
  let leagueUi: PuzzleLeagueModule | null = null;
  /** 지금 판이 도전장 판이면 그 도전장 id (shared/duel.js — 한 번뿐이라 다시 하기 · 처음부터가 없고 최고 · 미션 · 해피코인도 없다) */
  let duelId = '';
  let duelUi: DuelModule | null = null;
  let bestAtStart = 0, passedBest = false;
  /** 내 기록에서 지금까지 만든 가장 큰 숫자 (넘으면 '처음 만났어요!') */
  let seenMax = 3;
  /**
   * 이 화면에서 지금까지 만든 가장 큰 숫자 (판이 바뀌어도 남는다).
   * 오늘의 판은 서버의 bestTile 을 올리지 않아서, 이것 없이는 오늘의 판마다 같은 숫자에 '처음 만났어요!' 가 되풀이된다
   */
  let seenEver = 3;
  /** 합치기가 이어진 민 횟수 (칭찬) */
  let streak = 0;
  let lastResult: FinishResult | null = null;

  // ---------- 🎯 오늘의 미션 (진행 · 보상은 서버 swipe_finish_verified → _mission_add('swipe')) ----------
  const misText = (m: MissionRow) => rowText(MISSIONS, m);
  const mis = createMissionStore({
    fetch: () => api.missions(),
    empty: day => missionView(MISSIONS, day, {}, [], false, 0, 0, []),
    onUpdate: () => { if (phase === 'home') renderHome(); },
  });
  mis.set(opts.missions);
  /** 판 중 달성 알림 (판을 시작할 때의 오늘 진행 + 이 판 통계) */
  let watch = createMissionWatch(MISSIONS, null, () => {});
  let runStats = emptyRunStats();

  // 12월: 메뉴 화면(메인 · 결과 · 멈춤)에서만 눈
  mountSeason({ zIndex: 9, when: () => phase !== 'play' && phase !== 'dying' });

  // ---------- 판 크기 ----------
  const cv = $<HTMLCanvasElement>('board'), bx = cv.getContext('2d')!;
  const ncv = $<HTMLCanvasElement>('nextTile'), nx = ncv.getContext('2d')!;
  let dpr = 1, BW = 400, P = 8, C = 96, TS = 88, GAP = 4;
  const safeBottom = () => $('sab')?.offsetHeight ?? 0;
  let needRedraw = false;
  // 테마가 바뀌거나 그림이 늦게 오면 멈춰 있는 판도 다시 그린다
  onTheme(() => { needRedraw = true; });
  function resize() {
    needRedraw = true;
    dpr = window.devicePixelRatio || 1;
    // 짧은 화면(노트북 · 가로 폰): 판이 한 화면에 들어오게 너비를 줄인다 (판 아래 안내 줄 + 여백)
    const boardTop = cv.getBoundingClientRect().top + scrollY;
    const fit = Math.max(200, Math.floor(innerHeight - boardTop - 20 - (FINE ? 26 : 8) - 14 - safeBottom()));
    $('game').style.maxWidth = fit + 20 < 456 ? fit + 20 + 'px' : '';
    BW = cv.clientWidth || 400;
    P = BW * 0.025; C = (BW - P * 2) / SIZE; GAP = C * 0.045; TS = C - GAP * 2;
    cv.style.height = BW + 'px';
    cv.width = Math.round(BW * dpr); cv.height = Math.round(BW * dpr);
    layoutScene();
    drawNext();
  }
  new ResizeObserver(() => resize()).observe(cv);
  addEventListener('resize', resize);
  /** 칸 i 의 타일 왼쪽 위 (판 좌표) */
  const xy = (i: number): [number, number] => [P + (i % SIZE) * C + GAP, P + Math.floor(i / SIZE) * C + GAP];

  // ---------- 정령 마당 (시아팡팡 scene.js 그대로. 게임에는 영향 없음) ----------
  const scene = PangScene.create($('scene'), SPR);
  let sceneKinds = '';
  /** 판에 있는 정령들만 마당에 (새 정령이 생기면 다시 세운다) */
  function syncScene(force = false) {
    if (!G) return;
    const ks = [...new Set(G.board.filter(v => v).sort((a, b) => a - b).map(spiritOf))];
    const key = ks.join(',');
    if (!force && key === sceneKinds) return;
    // 이미 있는 정령 목록에 더해질 때만 다시 세운다 (합쳐져 사라지는 정령은 마당에 남겨 둔다)
    if (!force && sceneKinds && ks.every(k => sceneKinds.split(',').includes(k))) return;
    const all = force ? ks : [...new Set([...sceneKinds.split(',').filter(Boolean), ...ks])];
    sceneKinds = all.join(',');
    scene.setup(0, all);
    layoutScene();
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
    if (avail < 110) { wrap.classList.add('hidden'); scene.st.on = false; return; }
    const H = Math.min(240, Math.round(avail));
    $('scene').style.height = H + 'px';
    scene.resize($('scene').clientWidth || BW, H);
    scene.st.on = true;
  }

  // ---------- 화면 띠 ----------
  const fmt = (n: number) => Math.round(n).toLocaleString('ko-KR');
  function toast(msg: string, ms = 2200) {
    const t = $('toast'); t.textContent = msg; t.classList.add('on');
    clearTimeout((toast as unknown as { h?: number }).h);
    (toast as unknown as { h?: number }).h = window.setTimeout(() => t.classList.remove('on'), ms);
  }
  function renderHome() {
    $('coinPill').textContent = '🪙 ' + fmt(info.siaCoins);
    $('homeBest').textContent = fmt(info.best);
    $('homeTile').textContent = info.bestTile >= 3 ? fmt(info.bestTile) : '-';
    $('homeWeek').textContent = info.weekTop ? `${info.weekTop.name} · ${fmt(info.weekTop.score)}점` : '아직 없어요';
    renderHomeMissions($('homeMissions'), mis.today(), misText);
    renderLeague();
  }
  /** 홈의 퍼즐 주간리그 카드 (📅 오늘의 도전 아래) */
  function renderLeague() {
    const box = $('leagueBox');
    const card = league && leagueUi
      ? leagueUi.puzzleLeagueCard(league, 'swipe', { onStart: () => { sfx('click'); void startLeague(); }, isAdmin: opts.league?.isAdmin })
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
    try { ok = await leagueUi.confirmPuzzleLeague(league, 'swipe'); } catch { ok = false; }
    confirming = false;
    if (ok && phase === 'home') await startRun('league');
  }
  /** 점수 띠에 마지막으로 보낸 점수 (굴림의 출발점) */
  let hudScore = 0;
  function hud() {
    if (!G) return;
    $('bestLabel').textContent = duelId ? '⚔️ 도전장' : leagueWeek ? '🏆 리그' : dailyDay ? '📅 오늘' : '👑 최고';
    // 점수: 오르면 굴러 올라가며 톡 튄다 (내려가거나 새 판이면 바로)
    if (G.score > hudScore && hudScore > 0) { countUp($('scoreNum'), hudScore, G.score, fmt, 300); bumpEl($('scoreNum')); }
    else countUp($('scoreNum'), G.score, G.score, fmt);
    hudScore = G.score;
    $('bestNum').textContent = fmt(Math.max(bestAtStart, G.score));
    $('bestBox').classList.toggle('beat', passedBest);
  }
  /** 다음 타일 미리 보기: 1 · 2 · 3 은 그 타일, 보너스는 '+' 와 나올 수 있는 범위 */
  let nextPop = 0;
  function drawNext() {
    const W = ncv.clientWidth || 46, H = ncv.clientHeight || 46;
    if (ncv.width !== Math.round(W * dpr)) { ncv.width = Math.round(W * dpr); ncv.height = Math.round(H * dpr); }
    const x = nx;
    x.setTransform(dpr, 0, 0, dpr, 0, 0);
    x.clearRect(0, 0, W, H);
    if (!G) return;
    const s = Math.min(W, H) * (1 - Math.sin(nextPop * Math.PI) * 0.15);
    const ox = (W - s) / 2, oy = (H - s) / 2;
    if (G.nextHi) {
      rr(x, ox + 2, oy + 2, s - 4, s - 4, s * 0.18); x.fillStyle = css(COLOR.panelStrong); x.fill();
      x.lineWidth = 2; x.strokeStyle = css(COLOR.primaryDeep); x.stroke();
      x.fillStyle = css(COLOR.ink); x.textAlign = 'center'; x.textBaseline = 'middle';
      x.font = `${Math.round(s * 0.46)}px Jua, sans-serif`; x.fillText('+', W / 2, oy + s * 0.36);
      const range = G.nextHi > 6 ? `6~${G.nextHi}` : '6';
      x.font = `${Math.round(Math.min(s * 0.26, (s * 0.86) / (range.length * 0.55)))}px Jua, sans-serif`; x.fillText(range, W / 2, oy + s * 0.74);
    } else x.drawImage(tile(G.next, s, dpr), ox, oy, s, s);
  }
  function popup(html: string, bind?: (el: HTMLElement) => void) {
    const pop = $('pop'); pop.innerHTML = html; $('overlay').classList.remove('hidden');
    bind?.(pop);
    for (const b of pop.querySelectorAll('.btn')) b.addEventListener('click', () => sfx('click'), true);
    (pop.querySelector('.btn.primary') as HTMLElement | null)?.focus({ preventScroll: true });
  }
  const closePop = () => $('overlay').classList.add('hidden');
  const overlayOpen = () => !$('overlay').classList.contains('hidden');

  // ---------- 규칙 안내 ----------
  function showHowto(onDone?: () => void) {
    popup(`<h3>어떻게 해요?</h3>
      <div class="howrow"><canvas data-how="1,2,3" aria-hidden="true"></canvas><p><b>1</b>과 <b>2</b>가 만나면 <b>3</b>!<br><small>1+1 · 2+2 는 안 붙어요</small></p></div>
      <div class="howrow"><canvas data-how="3,3,6" aria-hidden="true"></canvas><p>3부터는 <b>같은 숫자</b>끼리 합쳐 두 배</p></div>
      <div class="howrow"><canvas data-how="6,6,12" aria-hidden="true"></canvas><p>밀면 모든 타일이 <b>한 칸씩</b> 움직이고 새 타일이 들어와요</p></div>
      <div class="note">어느 쪽으로도 밀 수 없으면 끝! 판에 남은 큰 숫자가 점수가 돼요</div>
      <div class="col"><button class="btn primary" id="hOk">알겠어요</button></div>`, el => {
      for (const c of el.querySelectorAll<HTMLCanvasElement>('canvas[data-how]')) {
        const [a, b, r] = c.dataset.how!.split(',').map(Number);
        const s = 36, W = s * 3 + 40, H = s;
        const d = Math.min(2, dpr);
        c.width = W * d; c.height = H * d; c.style.width = W + 'px'; c.style.height = H + 'px';
        const x = c.getContext('2d')!; x.scale(d, d);
        x.drawImage(tile(a, s, d), 0, 0, s, s);
        x.drawImage(tile(b, s, d), s + 14, 0, s, s);
        x.drawImage(tile(r, s, d), s * 2 + 40, 0, s, s);
        x.fillStyle = css(COLOR.ink); x.font = '18px Jua, sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle';
        x.fillText('+', s + 7, s / 2); x.fillText('→', s * 2 + 27, s / 2);
      }
      el.querySelector('#hOk')!.addEventListener('click', () => {
        try { localStorage.setItem(HOWTO_KEY, '1'); } catch { /* 저장 못 함 */ }
        closePop(); onDone?.();
      });
    });
  }

  // ---------- 시작 · 끝 ----------
  function toHome() {
    phase = 'home'; G = null; drag = null; anim = null; queue = []; closePop();
    $('game').classList.add('hidden'); $('home').classList.remove('hidden');
    scene.st.on = false;
    bgm('main');
    renderHome();
    // 보관했던 판을 보내고 (이미 서버에 들어간 판이어도) 최고 점수 · 해피코인을 서버 값으로 다시 맞춘다
    void api.flush().finally(() => { void refreshInfo(); void mis.refresh(); void refreshLeague(); });
  }
  async function refreshInfo() {
    try { info = await api.state(); if (phase === 'home') renderHome(); } catch { /* 그대로 */ }
  }
  let starting = false;
  /** daily: 오늘의 도전 판 (그날 모두 같은 첫 판 · 숫자 순서 — 기록은 오늘의 도전 순위에만).
   *  'league': 퍼즐 주간리그 판 (그 주 모두 같은 시드, 한 번뿐 — 확인 창은 startLeague 가 먼저 연다) */
  async function startRun(kind: boolean | 'league' | { duel: string } = false) {
    const daily = kind === true, isLeague = kind === 'league', duel = typeof kind === 'object' ? kind.duel : '';
    if (starting) return;
    starting = true;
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
      toast(e instanceof ApiError && e.message === 'game closed' ? '지금은 닫힌 게임이에요' : 'HAPPY WORLD에 연결하지 못했어요. 다시 해 주세요');
      return;
    }
    starting = false;
    for (const b of btns) { b.disabled = false; b.classList.remove('wait'); }
    if (phase !== from) return;
    closePop();
    G = newGame(seed, opts.start); log = [];
    bestAtStart = best; passedBest = false; lastResult = null;
    seenMax = Math.max(3, seenEver, info.bestTile, ...G.board);
    runStats = emptyRunStats();
    // 하루 미션은 보통 판 · 오늘의 판만 센다 (리그 판은 서버가 미션에 넣지 않는다)
    watch = createMissionWatch(MISSIONS, leagueWeek || duelId ? null : mis.today(), m => { toast(`🎯 미션 달성! ${misText(m)}`, 2600); sfx('coin', { delay: 200 }); });
    hudScore = 0; partyDone = false;
    streak = 0; pops.clear(); glows.clear(); fx.clear(); drag = null; anim = null; queue = []; bump = null; flips = []; shake = 0;
    phase = 'play';
    $('home').classList.add('hidden'); $('game').classList.remove('hidden');
    resize(); hud(); drawNext();
    syncScene(true);
    bgm('main');
    sfx('swipeMove');
    let seen = false;
    try { seen = localStorage.getItem(HOWTO_KEY) === '1'; } catch { /* 처음처럼 */ }
    if (!seen) showHowto();
  }
  function showPause() {
    // 마지막 밀기는 이미 기기에 보관됐다 (keep) — 멈춤에서 나가도 기록되므로 멈추지 않고 끝 연출로 간다
    if (phase !== 'play' || G?.over) return;
    phase = 'paused'; drag = null; queue = [];
    popup(`<h3>멈춤</h3>
      <div class="info">지금 점수 <b>${fmt(G?.score ?? 0)}</b></div>
      <div class="col">
        <button class="btn primary" id="pResume">이어서</button>
        ${leagueWeek || duelId ? '' : '<button class="btn" id="pRestart">처음부터</button>'}
        <button class="btn" id="pHome">메인으로</button>
        <div class="row"><button class="btn" id="pSound">⚙️ 소리</button><button class="btn" id="pVibe">${vibeOn ? '📳 진동 켜짐' : '📴 진동 꺼짐'}</button></div>
      </div>
      <div class="note${leagueWeek || duelId ? ' bad' : ''}">${duelId ? '메인으로 나가면 이 도전장은 0점으로 끝나요' : leagueWeek ? '메인으로 나가면 이번 주 리그 도전이 기록 없이 끝나요' : '처음부터 · 메인으로 나가면 이 판은 기록되지 않아요'}</div>`, el => {
      // 멈춘 사이 마지막 밀기가 끝나 끝 연출(dying)로 넘어갔으면 판으로 되돌리지 않는다
      el.querySelector('#pResume')!.addEventListener('click', () => { closePop(); if (phase === 'paused') phase = 'play'; });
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
  document.addEventListener('visibilitychange', () => { if (document.hidden && phase === 'play' && !overlayOpen()) showPause(); });

  async function finishRun() {
    if (!G) return;
    phase = 'result';
    const st = G;
    const day = dailyDay, lg = leagueWeek || (duelId ? 'duel' : '');
    const localNew = !lg && st.score > bestAtStart;
    bgm(lg || localNew ? 'win' : 'lose');
    if (localNew) sfx('newRecord');
    renderResult(st, null, true);
    let res: FinishResult | null = null, why = '';
    try {
      res = await api.finish({ run: runId, seed, log: encodeLog(log), score: st.score, rules: SWIPE_RULES });
    } catch (e) {
      why = e instanceof ApiError ? e.message : 'error';
    }
    if (res?.missions) {
      mis.set(res.missions);
      if (res.missions.gained) sfx('coin', { delay: 300 });
      // 결과를 기다리는 사이 새 판을 열었으면 그 판의 알림 기준도 서버 진행으로
      if (G !== st) watch.rebase(res.missions);
    }
    if (lg) {
      // 리그 판: 최고 · 주간 기록 · 가장 큰 숫자는 그대로 (해피코인만). 리그 카드는 다시 읽는다
      if (res) info = { ...info, siaCoins: res.siaCoins };
      void refreshLeague();
    } else if (res) {
      info = { ...info, best: res.best, weekBest: res.weekBest, bestTile: Math.max(info.bestTile, res.bestTile), siaCoins: res.siaCoins };
      if (!day && (info.weekTop == null || res.weekBest > info.weekTop.score)) void refreshInfo();
    } else if (!why && !day) {
      // 보관만 한 판: 다시 보내면 들어갈 기록이라 기기에서만 먼저 올려 둔다
      info = { ...info, best: Math.max(info.best, st.score), weekBest: Math.max(info.weekBest, st.score), bestTile: Math.max(info.bestTile, st.maxTile) };
    }
    // 결과를 기다리는 사이 [다시 하기]로 새 판을 열었으면 그 판의 '최고 기록!' 기준도 새 최고로 (같은 종류의 판일 때)
    if ((phase as Phase) === 'play' && G !== st && !passedBest && dailyDay === day && !lg && !leagueWeek && !duelId) {
      // 오늘의 판: 서버가 순위에 둔 기록만 (검사에 걸린 판 · 정산이 끝나 기록되지 않은 판 · 거절된 판의 점수는 넣지 않는다)
      bestAtStart = Math.max(bestAtStart, day ? (res ? (res.daily?.best ?? bestAtStart) : why ? bestAtStart : st.score) : info.best);
    }
    if ((phase as Phase) === 'home') renderHome();
    if (phase !== 'result' || G !== st) return;
    lastResult = res;
    renderResult(st, res, false, why);
  }
  function renderResult(st: SwipeState, res: FinishResult | null, waiting: boolean, why = '') {
    if (duelId) { renderDuelResult(st, res, waiting, why); return; }
    if (leagueWeek) { renderLeagueResult(st, res, waiting, why); return; }
    const day = dailyDay;
    const newBest = res ? (day ? !!res.daily?.improved && res.verified : res.newBest) : !why && st.score > bestAtStart;
    // 오늘 최고: 서버가 순위에 둔 기록 (late · 검사에 걸린 판이면 이번 점수를 넣지 않는다). 거절된 판도 넣지 않는다
    const best = res ? (day ? (res.daily?.best ?? bestAtStart) : res.best) : why ? bestAtStart : Math.max(bestAtStart, st.score);
    let rankLine = '';
    if (waiting) rankLine = '<div class="note">기록을 확인하는 중…</div>';
    else if (res && !res.verified) rankLine = '<div class="note bad">기록이 서버 계산과 달라 랭킹에 넣지 않았어요</div>';
    else if (res && day && res.daily?.late) rankLine = '<div class="note bad">그날 오늘의 도전 정산이 끝나 기록되지 않았어요</div>';
    else if (res && day) rankLine = `<div class="ranks"><span>📅 오늘의 도전 <b>${res.daily?.place ? res.daily.place + '위' : '-'}</b></span><span>도전 <b>${fmt(res.daily?.total ?? 0)}명</b></span></div>`;
    else if (res) rankLine = `<div class="ranks"><span>전체 <b>${res.rank ? res.rank + '위' : '-'}</b></span><span>이번 주 <b>${res.weekRank ? res.weekRank + '위' : '-'}</b></span></div>`;
    else if (why === 'old rules') rankLine = '<div class="note bad">새 버전이 있어요. 새로고침하면 다음 판부터 기록돼요</div>';
    else if (why) rankLine = '<div class="note bad">이 판은 기록되지 않았어요</div>';
    else rankLine = '<div class="note">연결이 끊겨 기록을 보관했어요. 나중에 다시 보낼게요</div>';
    const coin = res?.gotCoin ? `<div class="coin">🪙 해피코인 +1 (모두 ${fmt(res.siaCoins)})</div>` : '';
    // 오늘의 미션: 서버가 이 판을 센 결과 (기다리는 중 · 안 센 판이면 지금까지 진행)
    const mv = waiting ? null : (res?.missions ?? (mis.today() ? { ...mis.today()!, gained: 0, newly: [] } : null));
    const misCard = mv ? missionsHtml(mv, misText, { compact: true }) : '';
    // 왜 끝났나 + 한 판 더 할 목표 (최고까지 남은 점수) — 화면 글만
    const goal = !waiting && !newBest && best > st.score ? `<div class="goal">${day ? '오늘 최고' : '최고 기록'}까지 <b>${fmt(best - st.score)}</b>점 남았어요!</div>` : '';
    popup(`<h3>${newBest ? (day ? '오늘 최고 기록!' : '최고 기록!') : day ? '오늘의 도전 끝' : '게임 끝'}</h3>
      <div class="why">어느 쪽으로도 더 밀 수 없어서 끝났어요</div>
      <div class="score ${newBest ? 'big' : ''}">${fmt(st.score)}</div>
      <div class="stats">
        <div><small>${day ? '오늘 최고' : '최고 점수'}</small><b>${fmt(best)}</b></div>
        <div><small>가장 큰 타일</small><b>${fmt(st.maxTile)}</b></div>
        <div><small>민 횟수</small><b data-roll="moves">${fmt(st.moves)}</b></div>
      </div>
      ${goal}${rankLine}${coin}${misCard}
      <div class="row"><button class="btn primary" id="rAgain">다시 하기</button></div>
      <div class="row"><button class="btn" id="rHome">메인</button><button class="btn" id="rRank">🏆 랭킹</button></div>`, el => {
      el.querySelector('#rAgain')!.addEventListener('click', () => void startRun(!!day));
      el.querySelector('#rHome')!.addEventListener('click', toHome);
      el.querySelector('#rRank')!.addEventListener('click', () => void waitOn(openRank()));
    });
    if (newBest && !waiting) ($('pop').querySelector('.score') as HTMLElement | null)?.classList.add('stamp');
    if (waiting) rollResult(st);
    // 최고 기록: 색종이 (한 판에 한 번)
    if (newBest && !partyDone) { partyDone = true; confetti($('overlay')); }
  }
  /** 결과 창이 처음 뜰 때: 점수 · 민 횟수가 굴러 올라간다 (기록 확인이 끝나 다시 그릴 때는 그대로) */
  function rollResult(st: SwipeState) {
    const pop = $('pop');
    countUp(pop.querySelector<HTMLElement>('.score'), 0, st.score, fmt, 700);
    countUp(pop.querySelector<HTMLElement>('[data-roll=moves]'), 0, st.moves, fmt, 500);
  }
  /** 퍼즐 주간리그 판의 결과: 리그 기록 · 순위만 (최고 기록 · 해피코인 · 주간 순위 없음). 다시 하기 = 보통 판 */
  function renderLeagueResult(st: SwipeState, res: FinishResult | null, waiting: boolean, why: string) {
    let line = '';
    if (waiting) line = '<div class="note">기록을 확인하는 중…</div>';
    else if (!res && why === 'old rules') line = '<div class="note bad">새 버전이 있어요. 이 판은 기록되지 않았어요</div>';
    else if (!res && why) line = '<div class="note bad">이 판은 기록되지 않았어요</div>';
    else if (!res) line = '<div class="note">연결이 끊겨 기록을 보관했어요. 나중에 다시 보낼게요</div>';
    popup(`<h3>🏆 리그 도전 끝</h3>
      <div class="score">${fmt(st.score)}</div>
      <div class="stats">
        <div><small>리그 순위</small><b>${res?.league?.recorded && res.league.place ? res.league.place + '위' : '-'}</b></div>
        <div><small>가장 큰 타일</small><b>${fmt(st.maxTile)}</b></div>
        <div><small>민 횟수</small><b data-roll="moves">${fmt(st.moves)}</b></div>
      </div>
      ${line}<div id="rLeague"></div>
      <div class="row"><button class="btn primary" id="rAgain">보통 판 하기</button></div>
      <div class="row"><button class="btn" id="rHome">메인</button><button class="btn" id="rRank">🏆 리그 순위</button></div>`, el => {
      const le = res && leagueUi ? leagueUi.puzzleLeagueResultEl('swipe', res.league) : null;
      const slot = el.querySelector('#rLeague')!;
      if (le) slot.replaceWith(le); else slot.remove();
      el.querySelector('#rAgain')!.addEventListener('click', () => void startRun());
      el.querySelector('#rHome')!.addEventListener('click', toHome);
      el.querySelector('#rRank')!.addEventListener('click', () => void openLeagueRank());
    });
    if (waiting) rollResult(st);
  }
  /** 도전장 판의 결과: 내 점수 + 승패 / 상대 기다리는 중 (shared/duel.js duelResultEl). 다시 하기 = 보통 판 */
  function renderDuelResult(st: SwipeState, res: FinishResult | null, waiting: boolean, why: string) {
    let line = '';
    if (waiting) line = '<div class="note">기록을 확인하는 중…</div>';
    else if (!res && why === 'old rules') line = '<div class="note bad">새 버전이 있어요. 이 판은 기록되지 않았어요</div>';
    else if (!res && why) line = '<div class="note bad">이 판은 기록되지 않았어요</div>';
    else if (!res) line = '<div class="note">연결이 끊겨 기록을 보관했어요. 나중에 다시 보낼게요</div>';
    popup(`<h3>⚔️ 도전장 끝</h3>
      <div class="score">${fmt(st.score)}</div>
      <div class="stats">
        <div><small>가장 큰 타일</small><b>${fmt(st.maxTile)}</b></div>
        <div><small>민 횟수</small><b data-roll="moves">${fmt(st.moves)}</b></div>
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
    if (waiting) rollResult(st);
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

  // ---------- 밀기 ----------
  /** 지금 움직이는 중인 밀기 (prev = 밀기 전 판) */
  let anim: { prev: number[]; ev: MoveEvent; t: number; dur: number } | null = null;
  /** 움직이는 동안 받아 둔 입력 (빠르게 연달아 밀어도 씹히지 않게) */
  let queue: Dir[] = [];
  /** 밀 수 없는 방향: 살짝 흔들림 */
  let bump: { d: Dir; t: number } | null = null;
  /** 합쳐진 칸 → 남은 튀어 오름 (1 → 0) */
  const pops = new Map<number, number>();
  /** 처음 만든 숫자 칸 → 남은 반짝임 */
  const glows = new Map<number, number>();
  let shake = 0;
  /** 이번 판 결과 창의 색종이를 이미 터뜨렸나 */
  let partyDone = false;
  const fx = createFx();

  function request(d: Dir) {
    if (phase !== 'play' || !G || overlayOpen()) return;
    if (anim) { if (queue.length < 3) queue.push(d); return; }
    doMove(d);
  }
  /** 1+1 · 2+2 를 합치려다 막힌 것 같으면 그 숫자마다 기기에서 한 번만 알려 준다 (2048 과 다른 점) */
  function sameTip(board: readonly number[], d: Dir, moved: ReadonlySet<number>) {
    if (log.length < 2) return;
    const v = sameBump(board, d, moved);
    if (!v) return;
    let shown = '';
    try { shown = localStorage.getItem(SAME_TIP_KEY) ?? ''; } catch { /* 처음처럼 */ }
    if (shown.includes(String(v))) return;
    try { localStorage.setItem(SAME_TIP_KEY, shown + v); } catch { /* 저장 못 함 */ }
    toast(sameBumpText(v), 3400);
  }
  function doMove(d: Dir, from = 0) {
    if (!G || phase !== 'play') return;
    if (!canMove(G.board, d)) {
      queue = [];
      bump = { d, t: 1 };
      sfx('swipeNope'); vibe([6, 30, 6]);
      sameTip(G.board, d, new Set());
      return;
    }
    const prev = G.board.slice();
    const { state, ev } = move(G, d);
    sameTip(prev, d, new Set(ev.slides.map(s => s.from)));
    G = state;
    log.push(d);
    addMove(runStats, ev);
    watch.update(withState(runStats, { ...state, over: false }));
    // 줄 서 있는 입력이 있으면 짧게 (손이 빠른 사람을 기다리게 하지 않는다)
    // from = 끌던 거리(칸 비율). 그 자리에서 이어지도록 ease(t) = from 인 t 에서 시작 (안 그러면 0.5칸 → 0.875칸으로 튄다)
    anim = { prev, ev, t: 1 - Math.cbrt(1 - Math.min(0.9, from)), dur: queue.length ? 0.07 : 0.12 };
    sfx('swipeMove', { rate: 0.9 + Math.random() * 0.2, volume: 0.7 });
    vibe(8);
    if (ev.over) {
      // 끝나는 연출 중에 앱을 닫아도 다음에 보낼 수 있게 바로 보관
      api.keep({ run: runId, seed, log: encodeLog(log), score: state.score, rules: SWIPE_RULES });
    }
  }
  /** 움직임이 끝났을 때: 합치기 연출 · 칭찬 · 다음 입력 */
  function landed(ev: MoveEvent) {
    if (!G) return;
    nextPop = 1;
    const T = (i: number): [number, number] => { const [x, y] = xy(i); return [x + TS / 2, y + TS / 2]; };
    let biggest = 0, bigAt = -1;
    for (const m of ev.merges) {
      pops.set(m.at, 1);
      const [X, Y] = T(m.at);
      const lv = Math.log2(m.v / 3);
      fx.burst(spiritOf(m.v), X, Y, Math.round(6 + lv * 2.5), TS * 0.9);
      if (m.v > biggest) { biggest = m.v; bigAt = m.at; }
    }
    // 합친 자리에서 오른 점수가 떠오른다 (큰 숫자일수록 크게). 처음 만든 숫자 칸은 '처음 만났어요!' 가 쓴다
    for (const m of ev.merges) {
      const gain = tileScore(m.v) - 2 * tileScore(m.v / 2);
      if (gain <= 0 || (m.at === bigAt && biggest > seenMax)) continue;
      const [X, Y] = T(m.at), lv = Math.log2(m.v / 3), sz = Math.min(30, 15 + lv * 2), half = String(gain).length * sz * 0.3 + 10;
      fx.text('+' + fmt(gain), Math.min(BW - half, Math.max(half, X)), Math.max(sz, Y - TS * 0.35), sz, lv >= 4 ? GOLD_LIGHT : WHITE, undefined, 1.5);
    }
    // 큰 숫자 하나를 합쳐도 판이 울린다 (24 부터, 클수록 세게)
    if (biggest >= 24 && !reduced()) shake = Math.max(shake, Math.min(8, 1 + Math.log2(biggest / 3) * 0.9));
    if (ev.merges.length) {
      streak++;
      sfx('swipeMerge', { rate: Math.min(2, 0.8 + Math.log2(biggest / 3) * 0.12), volume: 0.9 });
      const cnt: Record<string, number> = {};
      for (const m of ev.merges) { const k = spiritOf(m.v); cnt[k] = (cnt[k] ?? 0) + 1; }
      for (const k in cnt) scene.ability(k, Math.min(12, 2 + cnt[k] * 2));
    } else streak = 0;
    // 큰 '처음 만났어요!' (192 이상) 가 판 가운데를 쓰는 밀기에는 칭찬 글자를 겹쳐 띄우지 않는다
    const bigFirst = biggest > seenMax && biggest >= 192;
    if (ev.merges.length >= 3) {
      vibe([30, 30, 50]);
      shake = Math.max(shake, 6);
      sfx('blockCombo', { rate: 1.1, volume: 0.8 });
      if (!bigFirst) fx.text('정령 폭풍!', BW / 2, BW * 0.42, Math.min(BW * 0.13, 44), TEXT_PINK, 'praise');
      scene.cheer();
    } else if (PRAISE[streak] || (streak > 10 && streak % 5 === 0)) {
      if (!bigFirst) fx.text(PRAISE[streak] ?? '대단해요!', BW / 2, BW * 0.42, Math.min(BW * 0.1, 34), GOLD_LIGHT, 'praise');
      vibe(20);
    }
    // 처음 만든 숫자
    if (biggest > seenMax) {
      seenMax = biggest;
      seenEver = Math.max(seenEver, biggest);
      glows.set(bigAt, 1);
      const [X, Y] = T(bigAt);
      fx.sparkle(X, Y, 30 + Math.round(Math.log2(biggest / 3)) * 4, TS);
      sfx('swipeFirst', { delay: 60 });
      vibe([20, 40, 40]);
      scene.cheer();
      if (biggest >= 192) {
        fx.text(fmt(biggest), BW / 2, BW * 0.36, Math.min(BW * 0.24, 84), GOLD_LIGHT, 'first', 0.5);
        fx.text('처음 만났어요!', BW / 2, BW * 0.36 + Math.min(BW * 0.15, 54), Math.min(BW * 0.09, 30), WHITE, 'first2', 0.5);
      } else {
        // 가장자리 칸에서도 글자가 판 밖으로 잘리지 않게 가로 위치를 판 안으로
        const sz = Math.min(BW * 0.07, 22), half = 7 * sz * 0.55 + 6;
        fx.text('처음 만났어요!', Math.min(BW - half, Math.max(half, X)), Math.max(TS * 0.5, Y - TS * 0.6), sz, GOLD_LIGHT, 'first', 0.8);
      }
    }
    if (ev.spawn.bonus) {
      const [X, Y] = T(ev.spawn.at);
      fx.sparkle(X, Y, 14, TS * 0.6);
      sfx('swipeBonus');
    }
    syncScene();
    hud();
    if (!passedBest && bestAtStart > 0 && G.score > bestAtStart) {
      passedBest = true;
      sfx('newRecord', { delay: 150 });
      fx.text('최고 기록!', BW / 2, BW * 0.18, Math.min(BW * 0.12, 40), GOLD_LIGHT, 'best', 0.55);
      fx.sparkle(BW / 2, BW * 0.18, 40, TS);
      bgm('boss');
    }
    if (ev.over) {
      // 마지막 밀기가 움직이는 중에 멈췄으면 멈춤 창을 닫고 끝 연출을 보여 준다
      if (phase === 'paused') closePop();
      startDying();
    } else if (queue.length) doMove(queue.shift()!);
  }

  // ---------- 끝: 타일이 하나씩 뒤집히며 점수 ----------
  let flips: { i: number; v: number; at: number; done: boolean }[] = [];
  let dieT = 0, dieEnd = 0, shownTotal = 0;
  function startDying() {
    if (!G) return;
    phase = 'dying'; drag = null; queue = [];
    sfx('swipeOver', { delay: 200 });
    vibe([40, 60, 40]);
    const cells = G.board.map((v, i) => ({ i, v })).filter(c => c.v).sort((a, b) => a.v - b.v || a.i - b.i);
    const step = Math.min(0.13, 2.2 / Math.max(1, cells.length));
    flips = cells.map((c, n) => ({ i: c.i, v: c.v, at: 0.6 + n * step, done: false }));
    dieT = 0; shownTotal = 0;
    dieEnd = 0.6 + cells.length * step + 1.1;
  }
  function dying(dt: number) {
    dieT += dt;
    for (const f of flips) {
      if (f.done || dieT < f.at + 0.15) continue;
      f.done = true;
      const pts = tileScore(f.v);
      if (pts) {
        shownTotal += pts;
        $('scoreNum').textContent = fmt(shownTotal);
        bumpEl($('scoreNum'));
        const [x, y] = xy(f.i);
        sfx('swipeFlip', { rate: Math.min(2, 0.8 + Math.log2(f.v / 3) * 0.12), volume: 0.6 });
        if (f.v >= 48) fx.burst(spiritOf(f.v), x + TS / 2, y + TS / 2, 8, TS);
      }
    }
    if (dieT > dieEnd) { if (G) $('scoreNum').textContent = fmt(G.score); void finishRun(); }
  }

  // ---------- 손가락 · 마우스로 밀기 (끄는 동안 반쯤 따라오는 미리 보기) ----------
  interface Drag { id: number; x0: number; y0: number; t0: number; d: Dir | null; off: number }
  let drag: Drag | null = null;
  /** 손을 뗐는데 밀지 않았을 때: 제자리로 돌아가는 중 */
  let back: { d: Dir; off: number } | null = null;
  const area = $('boardWrap');
  area.addEventListener('pointerdown', e => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    if (phase !== 'play' || !G || overlayOpen()) return;
    e.preventDefault();
    drag = { id: e.pointerId, x0: e.clientX, y0: e.clientY, t0: performance.now(), d: null, off: 0 };
    try { area.setPointerCapture(e.pointerId); } catch { /* 그대로 */ }
  });
  area.addEventListener('pointermove', e => {
    if (!drag || e.pointerId !== drag.id || !G) return;
    const dx = e.clientX - drag.x0, dy = e.clientY - drag.y0;
    if (Math.hypot(dx, dy) < 8) { drag.d = null; drag.off = 0; return; }
    const d: Dir = Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 1 : 3) : dy > 0 ? 2 : 0;
    const along = Math.abs(dx) > Math.abs(dy) ? Math.abs(dx) : Math.abs(dy);
    drag.d = d;
    // 움직일 수 있는 방향이면 끈 거리만큼 반쯤 (한 칸의 절반까지), 아니면 아주 조금만
    drag.off = anim ? 0 : canMove(G.board, d) ? Math.min(C * 0.5, along * 0.5) : Math.min(C * 0.06, along * 0.08);
  });
  const release = (e: PointerEvent, cancel: boolean) => {
    if (!drag || e.pointerId !== drag.id) return;
    const dr = drag; drag = null;
    if (cancel) return;
    const dx = e.clientX - dr.x0, dy = e.clientY - dr.y0;
    const along = Math.max(Math.abs(dx), Math.abs(dy));
    // 아주 빠른 튕기기: pointermove 없이 바로 손을 떼면 뗀 자리로 방향을 정한다
    if (dr.d == null && Math.hypot(dx, dy) >= 8) dr.d = Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 1 : 3) : dy > 0 ? 2 : 0;
    if (dr.d == null) return;
    const fast = along > 18 && performance.now() - dr.t0 < 250;
    if (along > C * 0.3 || fast) {
      if (anim) request(dr.d);
      else if (G && canMove(G.board, dr.d)) doMove(dr.d, dr.off / C);
      else request(dr.d);
    } else if (dr.off > 0) back = { d: dr.d, off: dr.off };
  };
  area.addEventListener('pointerup', e => release(e, false));
  area.addEventListener('pointercancel', e => release(e, true));
  area.addEventListener('lostpointercapture', e => release(e, true));
  // 아이폰 사파리: 화면 왼쪽 · 오른쪽 끝에서 시작한 밀기는 브라우저 '뒤로 · 앞으로 가기'가 된다.
  // 판을 하는 동안 가장자리(EDGE px)에서 시작한 손가락은 기본 동작을 막는다 (버튼 · 링크는 그대로 눌리게). 포인터 이벤트는 그대로 온다
  const EDGE = 28;
  document.addEventListener('touchstart', e => {
    if (phase !== 'play' || overlayOpen() || e.touches.length !== 1) return;
    const t = e.touches[0];
    if (t.clientX > EDGE && t.clientX < innerWidth - EDGE) return;
    if ((e.target as Element | null)?.closest?.('button, a, input, select, label, [role="button"]')) return;
    e.preventDefault();
  }, { passive: false, capture: true });

  addEventListener('keydown', e => {
    if (document.querySelector('.sia-snd-dim')) return;   // 소리 설정 창이 열려 있으면 키는 그 창 몫
    if (starting) return;
    if (phase === 'paused' && (e.key === 'Escape' || e.key === 'p' || e.key === 'P')) { closePop(); phase = 'play'; e.preventDefault(); return; }
    if (phase === 'home' || overlayOpen()) return;
    if (e.key === 'Escape' || e.key === 'p' || e.key === 'P') { showPause(); e.preventDefault(); return; }
    const d = KEYS[e.key];
    if (d == null) return;
    e.preventDefault();
    request(d);
  });

  $('pauseBtn').addEventListener('click', () => { sfx('click'); showPause(); });
  $('startBtn').addEventListener('click', () => { sfx('click'); void startRun(); });
  $('dailyBtn').addEventListener('click', () => { sfx('click'); void startRun(true); });
  $('rankBtn').addEventListener('click', () => { sfx('click'); void waitOn(openRank()); });
  $('soundBtn').addEventListener('click', () => { sfx('click'); openSound(); });
  $('howBtn').addEventListener('click', () => { sfx('click'); showHowto(); });
  $('themeBtn').addEventListener('click', () => {
    sfx('click');
    void waitOn(openThemes({ api, popup, closePop, toast, sfx, onCoins: n => { info = { ...info, siaCoins: n }; renderHome(); } }));
  });
  if (FINE) $('keyHint').classList.remove('hidden');

  // ---------- 그리기 ----------
  function drawTileAt(x: CanvasRenderingContext2D, v: number, X: number, Y: number, scale = 1, grey = false) {
    const s = TS * scale;
    x.drawImage(tile(v, TS, dpr, grey), X + (TS - s) / 2, Y + (TS - s) / 2, s, s);
  }
  function drawBoard(T: number, k: number, dt: number) {
    if (!G) return;
    const x = bx;
    x.setTransform(dpr, 0, 0, dpr, 0, 0);
    x.clearRect(0, 0, BW, BW);
    const th = theme();
    x.fillStyle = th.board; x.fillRect(0, 0, BW, BW);
    // 받은 판 바닥 그림 (기본 테마: 별 · 구름이 있는 밤하늘). 빈 칸은 그 위에 비치게 옅게
    const floor = th.art && th.id === 'basic' ? boardArt() : null;
    if (floor) x.drawImage(floor, 0, 0, BW, BW);
    if (shake > 0.3) { x.translate((Math.random() - 0.5) * shake, (Math.random() - 0.5) * shake * 0.6); shake *= Math.pow(0.86, k); } else shake = 0;
    for (let i = 0; i < SIZE * SIZE; i++) {
      const [cx, cy] = xy(i);
      const alt = (i + Math.floor(i / SIZE)) % 2 > 0;
      // 파는 테마: 받은 빈 칸 그림 (못 읽으면 아래의 색 칸)
      if (th.art && !floor && drawCellArt(x, th.id, alt, cx, cy, TS)) continue;
      x.fillStyle = floor ? (alt ? 'rgba(255,255,255,0.09)' : 'rgba(255,255,255,0.13)') : alt ? th.cell : th.cellAlt;
      rr(x, cx, cy, TS, TS, TS * 0.16); x.fill();
      if (floor) { x.strokeStyle = 'rgba(255,255,255,0.16)'; x.lineWidth = 1.5; x.stroke(); }
      if (th.grid) { x.strokeStyle = th.grid; x.lineWidth = 1; x.stroke(); }
    }
    // 판 안쪽만 그린다 (새 타일이 판 밖에서 미끄러져 들어올 때)
    x.save(); rr(x, 0, 0, BW, BW, 12); x.clip();
    if (phase === 'dying' || phase === 'result') drawFlips(x);
    else if (anim) drawAnim(x, dt);
    else drawStill(x, T, k);
    x.restore();
    decorateBoard(x, BW, T);
    fx.draw(x, k);
  }
  /** 움직이는 중: 밀기 전 판의 타일이 한 칸씩 · 새 타일은 판 밖에서 들어온다 */
  function drawAnim(x: CanvasRenderingContext2D, dt: number) {
    const a = anim!;
    a.t += dt / a.dur;
    const e = ease(a.t);
    const [vx, vy] = VEC[a.ev.dir];
    const moving = new Map(a.ev.slides.map(s => [s.from, s]));
    for (let i = 0; i < a.prev.length; i++) if (a.prev[i] && !moving.has(i)) { const [X, Y] = xy(i); drawTileAt(x, a.prev[i], X, Y); }
    for (const s of a.ev.slides) {
      const [fx0, fy0] = xy(s.from), [tx, ty] = xy(s.to);
      drawTileAt(x, s.v, fx0 + (tx - fx0) * e, fy0 + (ty - fy0) * e);
    }
    const [sx, sy] = xy(a.ev.spawn.at);
    drawTileAt(x, a.ev.spawn.v, sx - vx * C * (1 - e), sy - vy * C * (1 - e));
    if (a.t >= 1) { const ev = a.ev; anim = null; landed(ev); }
  }
  function drawStill(x: CanvasRenderingContext2D, T: number, k: number) {
    if (!G) return;
    // 끄는 중 · 돌아가는 중 · 못 미는 방향 흔들림
    let d: Dir | null = null, off = 0;
    if (drag && drag.d != null && drag.off > 0) { d = drag.d; off = drag.off; }
    else if (back) { back.off *= Math.pow(0.7, k); d = back.d; off = back.off; if (off < 0.5) back = null; }
    let bumpOff = 0, bumpD: Dir | null = null;
    if (bump) { bump.t -= 0.08 * k; bumpD = bump.d; bumpOff = Math.sin(Math.max(0, 1 - bump.t) * Math.PI) * C * 0.07; if (bump.t <= 0) bump = null; }
    const movable = d != null && canMove(G.board, d);
    const moving = new Set(movable ? slide(G.board, d!).slides.map(s => s.from) : []);
    // 새 타일이 들어올 수 있는 칸을 흐리게
    if (movable && d != null) {
      const p = Math.min(1, off / (C * 0.5));
      const [vx, vy] = VEC[d];
      for (const at of spawnCells(G.board, d)) {
        const [X, Y] = xy(at);
        x.fillStyle = `rgba(255,250,220,${0.08 + p * 0.14})`; rr(x, X, Y, TS, TS, TS * 0.16); x.fill();
        // 보너스 타일은 위쪽 미리 보기처럼 범위만 알려 준다 — 실제 숫자를 그리지 않는다
        if (!G.nextHi) {
          x.globalAlpha = 0.2 + p * 0.25;
          drawTileAt(x, G.next, X - vx * (C - off), Y - vy * (C - off));
          x.globalAlpha = 1;
        }
      }
    }
    const glow = 0.5 + 0.5 * Math.sin(T * 8);
    for (let i = 0; i < G.board.length; i++) {
      const v = G.board[i];
      if (!v) continue;
      let [X, Y] = xy(i);
      if (moving.has(i) && d != null) { X += VEC[d][0] * off; Y += VEC[d][1] * off; }
      else if (d != null && !movable) { X += VEC[d][0] * off; Y += VEC[d][1] * off; }
      if (bumpD != null) { X += VEC[bumpD][0] * bumpOff; Y += VEC[bumpD][1] * bumpOff; }
      let sc = 1;
      const pp = pops.get(i);
      if (pp) { sc = 1 + Math.sin(pp * Math.PI) * 0.16; Y -= Math.sin(pp * Math.PI) * TS * 0.08; const nv = pp - 0.07 * k; if (nv <= 0) pops.delete(i); else pops.set(i, nv); }
      const gg = glows.get(i);
      if (gg) {
        x.save(); x.globalCompositeOperation = 'lighter';
        const g = x.createRadialGradient(X + TS / 2, Y + TS / 2, 0, X + TS / 2, Y + TS / 2, TS * 0.9);
        g.addColorStop(0, `rgba(255,240,160,${0.55 * gg * (0.6 + glow * 0.4)})`); g.addColorStop(1, 'rgba(255,240,160,0)');
        x.fillStyle = g; x.fillRect(X - TS * 0.4, Y - TS * 0.4, TS * 1.8, TS * 1.8); x.restore();
        sc *= 1 + Math.sin(Math.min(1, (1 - gg) * 3) * Math.PI) * 0.25;
        const nv = gg - 0.006 * k; if (nv <= 0) glows.delete(i); else glows.set(i, nv);
      }
      drawTileAt(x, v, X, Y, sc);
      if (crowned(v) && sc > 1.05) drawCrown(x, X + TS / 2, Y - TS * 0.02, TS * 0.12);
    }
  }
  /** 끝: 작은 숫자부터 하나씩 뒤집혀 그 타일 점수가 나온다 (1 · 2 는 회색) */
  function drawFlips(x: CanvasRenderingContext2D) {
    if (!G) return;
    const flipOf = new Map(flips.map(f => [f.i, f]));
    for (let i = 0; i < G.board.length; i++) {
      const v = G.board[i];
      if (!v) continue;
      const [X, Y] = xy(i);
      const f = flipOf.get(i);
      const p = f ? Math.min(1, Math.max(0, (dieT - f.at) / 0.3)) : 0;
      const sx = Math.abs(Math.cos(p * Math.PI));
      const backSide = p >= 0.5;
      const img = backSide ? (v >= 3 ? scoreTile(tileScore(v), TS, dpr) : tile(v, TS, dpr, true)) : tile(v, TS, dpr);
      x.save(); x.translate(X + TS / 2, Y + TS / 2); x.scale(Math.max(0.02, sx), 1 + (1 - sx) * 0.08);
      x.drawImage(img, -TS / 2, -TS / 2, TS, TS);
      x.restore();
    }
  }

  // ---------- 반복 ----------
  let last = performance.now(), T0 = 0, drewStill = false;
  function frame(now: number) {
    const dt = Math.min(0.05, (now - last) / 1000); last = now; T0 += dt;
    const k = dt * 60;
    if (G && phase !== 'home') {
      if (phase === 'dying') dying(dt);
      // 멈춤 · 결과 화면에서 연출이 다 끝나면 판은 그대로 두고 다시 그리지 않는다
      const still = (phase === 'paused' || phase === 'result') && !anim && !fx.busy() && shake === 0 && !pops.size && !glows.size;
      if (!still || !drewStill || needRedraw) { drawBoard(T0, k, dt); needRedraw = false; }
      drewStill = still;
      if (nextPop > 0) { nextPop = Math.max(0, nextPop - 0.08 * k); drawNext(); }
      if (scene.st.on) { scene.update(dt); scene.draw(); }
    }
    requestAnimationFrame(frame);
  }
  renderHome();
  bgm('main');
  void api.flush().then(n => { if (n) void refreshInfo(); });
  // 퍼즐 주간리그: 이번 주 시아스와이프면 카드. 로비 배너(?league=1)로 왔고 아직 도전 전이면 확인 창을 바로 연다 (확인 없이 시작하지 않는다)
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
  if (local) (window as unknown as Record<string, unknown>).__swipe = {
    get G() { return G; }, get phase() { return phase; }, get log() { return log; }, get texts() { return fx.texts; }, get result() { return lastResult; },
    swipe: request, startRun,
  };
}
