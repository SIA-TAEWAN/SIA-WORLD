// 시아블록 화면: 메인 → 게임(점수 띠 · 판 · 조각 3개 · 정령 마당) → 결과.
// 판은 기기에서 돌고(src/rules.ts = 서버와 같은 규칙), 끝나면 놓기 기록을 보내 서버가 다시 돌려 점수를 확정한다.
import * as SPR from '../../../pang/src/game/spirits.js';
import * as PangScene from '../../../pang/src/ui/scene.js';
import { COLOR, css } from '../../../../shared/theme.js';
import { mountSeason } from '../../../../shared/season.js';
import {
  BLOCK_RULES, canPlace, fitsAnywhere, missionText, newGame, place, previewLines, shapeOf, shapeSize, SIZE, SPIRITS,
  type BlockState, type Move, type PlaceEvent, type Shape,
} from '../rules.ts';
import { ApiError, kstDay, missionView, type BlockApi, type BlockInfo, type FinishResult, type LeagueStatus, type MissionView, type StartResult } from '../net/api.ts';
import { loadDuel, takeDuelParam, type DuelModule, type PuzzleLeagueModule } from '../net/world.ts';
import { createMissionWatch, missionsHtml } from './missions.ts';
import { createFx } from './fx.ts';
import { bump, confetti, countUp, reduced } from './juice.ts';
import { rr, tile } from './tiles.ts';
import { artVersion, boardArt, decorateBoard, theme } from './themes.ts';
import { openThemes } from './theme-shop.ts';
import { createTip } from './tip.ts';

const GOLD_LIGHT = css(COLOR.primaryLight), CREAM = css(COLOR.panelStrong), WHITE = css(COLOR.white);
/** 큰 콤보 · 판 비우기 글자 (시아팡팡과 같은 분홍) */
const TEXT_PINK = '#FFB3C8';
const PRAISE = ['', '', '좋아요', '멋져요', '대단해요'];
/** 마우스 쓰는 기기: 조각 아래에 1·2·3 키 번호를 보인다 */
const FINE = typeof matchMedia !== 'undefined' && matchMedia('(pointer: fine)').matches;

interface SoundModule {
  play(name: string, o?: { volume?: number; rate?: number; delay?: number }): void;
  playBgm(game: string, scene?: string): void;
  openSoundSettings(onClose?: () => void): HTMLElement;
}
export interface AppOpts {
  api: BlockApi;
  info: BlockInfo;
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

  // ---------- 소리 · 진동 ----------
  let snd: SoundModule | null = null;
  const sfx = (name: string, o?: { volume?: number; rate?: number; delay?: number }) => { try { snd?.play(name, o); } catch { /* 소리는 없어도 계속 */ } };
  let bgmScene = 'main';
  const bgm = (scene: string) => { bgmScene = scene; try { snd?.playBgm('block', scene); } catch { /* 배경음은 없어도 계속 */ } };
  opts.loadSound().then(m => { snd = m; bgm(bgmScene); }).catch(() => {});
  const openSound = () => { try { snd?.openSoundSettings(); } catch { /* 없음 */ } };
  const VIBE_KEY = 'sia:block:vibe';
  let vibeOn = (() => { try { return localStorage.getItem(VIBE_KEY) !== '0'; } catch { return true; } })();
  const vibe = (p: number | number[]) => { if (!vibeOn) return; try { navigator.vibrate?.(p); } catch { /* 막힌 기기 */ } };

  // ---------- 상태 ----------
  let phase: Phase = 'home';
  let G: BlockState | null = null;
  let log: Move[] = [];
  let runId = '', seed = 0;
  /** 지금 판이 오늘의 도전이면 그 날짜 (보통 판은 '') */
  let dailyDay = '';
  /** 지금 판이 퍼즐 주간리그 판이면 그 주 (보통 판은 '') — 한 번뿐인 도전이라 다시 하기 · 처음부터가 없다 */
  let leagueWeek = '';
  /** 이번 주 퍼즐 주간리그 (이번 주 게임이 시아블록일 때만, 테스트 모드는 늘 null) */
  let league: LeagueStatus | null = null;
  let leagueUi: PuzzleLeagueModule | null = null;
  /** 지금 판이 도전장 판이면 그 도전장 id (shared/duel.js — 한 번뿐이라 다시 하기 · 처음부터가 없고 최고 · 미션 · 해피코인도 없다) */
  let duelId = '';
  let duelUi: DuelModule | null = null;
  let bestAtStart = 0, passedBest = false;
  let dieT = 0;
  let lastResult: FinishResult | null = null;
  /** 판 중 미션 달성 알림 (판을 시작할 때의 오늘 진행 기준) */
  let watch = createMissionWatch(null, () => {});
  /** 처음 온 사람의 첫 판 안내 (한 번 보면 끝) */
  const tip = createTip($('tip'));

  // 계절 꾸미기: 메뉴 화면(메인 · 결과 · 멈춤)에서만 (시아스와이프와 같게)
  mountSeason({ zIndex: 9, when: () => phase !== 'play' && phase !== 'dying' });

  // ---------- 판 크기 ----------
  const cv = $<HTMLCanvasElement>('board'), bx = cv.getContext('2d')!;
  const tcv = $<HTMLCanvasElement>('tray'), tx = tcv.getContext('2d')!;
  const dcv = $<HTMLCanvasElement>('drag'), dx = dcv.getContext('2d')!;
  let dpr = 1, BW = 400, S = 50, TW = 400, TH = 150, TS = 26;
  /** 아래 안전 영역 (아이폰 홈 막대) */
  const safeBottom = () => $('sab')?.offsetHeight ?? 0;
  /** 캔버스 크기를 다시 정하면 그림이 지워진다 — 멈춤 · 결과 창 뒤에서도 한 번 다시 그리게 */
  let needRedraw = false;
  function resize() {
    needRedraw = true;
    dpr = window.devicePixelRatio || 1;
    // 짧은 화면(노트북 · 가로 폰): 판 + 조각 받침(≈ 판의 0.325 + 18)이 한 화면에 들어오게 판 너비를 줄인다.
    // 판 위쪽 위치는 판 크기와 상관없으니 지금 위치에서 바로 계산한다 (판 테두리 아래 10 + 받침 앞 간격 10 + 아래 여백)
    const boardTop = cv.getBoundingClientRect().top + scrollY;
    const fit = Math.max(180, Math.floor((innerHeight - boardTop - 20 - 18 - 14 - safeBottom()) / 1.325));
    $('game').style.maxWidth = fit + 20 < 456 ? fit + 20 + 'px' : '';
    BW = cv.clientWidth || 400; S = BW / SIZE;
    cv.style.height = BW + 'px';
    cv.width = Math.round(BW * dpr); cv.height = Math.round(BW * dpr);
    TW = tcv.clientWidth || BW;
    TS = Math.min(S * 0.52, (TW / 3 - 14) / 5);
    TH = Math.round(TS * 5 + 18);
    tcv.style.height = TH + 'px';
    tcv.width = Math.round(TW * dpr); tcv.height = Math.round(TH * dpr);
    // 끄는 층: CSS 크기를 픽셀과 같게 (100vh 는 주소창이 보일 때 innerHeight 보다 커서 그림이 어긋난다)
    dcv.style.width = innerWidth + 'px'; dcv.style.height = innerHeight + 'px';
    dcv.width = Math.round(innerWidth * dpr); dcv.height = Math.round(innerHeight * dpr);
    layoutScene();
  }
  new ResizeObserver(() => resize()).observe(cv);
  addEventListener('resize', resize);

  // ---------- 정령 마당 (시아팡팡 scene.js 그대로. 게임에는 영향 없음) ----------
  const scene = PangScene.create($('scene'), SPR);
  scene.setup(0, SPIRITS.slice());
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
    const H = Math.min(260, Math.round(avail));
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
    $('homeWeek').textContent = info.weekTop ? `${info.weekTop.name} · ${fmt(info.weekTop.score)}점` : '아직 없어요';
    const hm = $('homeMissions');
    const mv = todayMissions();
    hm.classList.toggle('hidden', !mv);
    if (mv) hm.innerHTML = missionsHtml({ ...mv, gained: 0, newly: [] });
    renderLeague();
  }
  /** 홈의 퍼즐 주간리그 카드 (📅 오늘의 도전 아래) */
  function renderLeague() {
    const box = $('leagueBox');
    const card = league && leagueUi
      ? leagueUi.puzzleLeagueCard(league, 'block', { onStart: () => { sfx('click'); void startLeague(); }, isAdmin: opts.league?.isAdmin })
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
    try { ok = await leagueUi.confirmPuzzleLeague(league, 'block'); } catch { ok = false; }
    confirming = false;
    if (ok && phase === 'home') await startRun('league');
  }
  /** 오늘 미션. 자정(한국 시간)을 넘겨 어제 것이면 오늘 빈 진행으로 보이고 서버 값을 다시 받는다 */
  let missionsAsked = '';
  function todayMissions(): MissionView | null {
    if (!missions) return null;
    const today = kstDay(Date.now());
    if (missions.day >= today) return missions;
    if (missionsAsked !== today) {
      missionsAsked = today;
      void api.missions().then(m => { missions = m; if (phase === 'home') renderHome(); }).catch(() => {});
    }
    return missionView(today, {}, [], false, 0, 0, []);
  }
  /** 점수 띠에 마지막으로 보낸 점수 (굴림의 출발점) */
  let hudScore = 0;
  function hud() {
    if (!G) return;
    $('bestLabel').textContent = duelId ? '⚔️ 도전장' : leagueWeek ? '🏆 리그' : dailyDay ? '📅 오늘' : '👑 최고';
    // 점수: 굴러 올라가며 톡 튄다 (새 판 · 움직임 줄이기는 바로)
    if (G.score !== hudScore) {
      const from = G.score > hudScore ? hudScore : G.score;
      hudScore = G.score;
      countUp($('scoreNum'), from, G.score, fmt, 320);
      if (from !== G.score) bump($('scoreNum'));
    } else if (!$('scoreNum').textContent) $('scoreNum').textContent = fmt(G.score);
    $('bestNum').textContent = fmt(Math.max(bestAtStart, G.score));
    $('bestBox').classList.toggle('beat', passedBest);
  }
  function popup(html: string, bind?: (el: HTMLElement) => void) {
    const pop = $('pop'); pop.innerHTML = html; $('overlay').classList.remove('hidden');
    bind?.(pop);
    for (const b of pop.querySelectorAll('.btn')) b.addEventListener('click', () => sfx('click'), true);
    (pop.querySelector('.btn.primary') as HTMLElement | null)?.focus({ preventScroll: true });
  }
  const closePop = () => $('overlay').classList.add('hidden');

  // ---------- 시작 · 끝 ----------
  function toHome() {
    phase = 'home'; G = null; drag = null; kb = null; closePop(); tip.stop();
    $('game').classList.add('hidden'); $('home').classList.remove('hidden');
    scene.st.on = false;
    bgm('main');
    renderHome();
    // 보관했던 판을 보내고 (이미 서버에 들어간 판이어도) 최고 점수 · 해피코인을 서버 값으로 다시 맞춘다
    void api.flush().finally(() => { void refreshInfo(); void refreshLeague(); });
  }
  async function refreshInfo() {
    const [s, m] = await Promise.allSettled([api.state(), api.missions()]);
    if (s.status === 'fulfilled') info = s.value;
    if (m.status === 'fulfilled') missions = m.value;
    if (phase === 'home') renderHome();
  }
  let starting = false;
  /** daily: 오늘의 도전 판 (그날 모두 같은 조각 순서 — 기록은 오늘의 도전 순위에만).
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
      // 리그 · 도전장: 한 번뿐인 판이라 '최고 기록!' 기준이 없다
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
    // 기다리는 사이 다른 화면(메인 등)으로 갔으면 판을 열지 않는다
    if (phase !== from) return;
    closePop();
    G = newGame(seed); log = [];
    // 리그 판은 하루 미션에 세지 않는다 (서버도 세지 않음)
    watch = createMissionWatch(isLeague || duel ? null : todayMissions(), m => { toast(`🎯 미션 달성! ${missionText(m)}`, 2600); sfx('coin', { delay: 200 }); });
    bestAtStart = best; passedBest = false; dieT = 0; lastResult = null;
    hudScore = 0; $('scoreNum').textContent = '0'; sweeps = []; partyDone = false;
    pops = []; lands.clear(); trayPop = [1, 1, 1].map(() => 0); fx.clear(); drag = null; kb = null; shake = 0;
    phase = 'play';
    $('home').classList.add('hidden'); $('game').classList.remove('hidden');
    resize(); hud(); tip.start();
    bgm('main');
    sfx('blockPick');
  }
  function showPause() {
    if (phase !== 'play') return;
    phase = 'paused'; drag = null; kb = null; tip.hold(false);
    popup(`<h3>멈춤</h3>
      <div class="info">지금 점수 <b>${fmt(G?.score ?? 0)}</b></div>
      <div class="col">
        <button class="btn primary" id="pResume">이어서</button>
        ${leagueWeek || duelId ? '' : '<button class="btn" id="pRestart">처음부터</button>'}
        <button class="btn" id="pHome">메인으로</button>
        <div class="row"><button class="btn" id="pSound">⚙️ 소리</button><button class="btn" id="pVibe">${vibeOn ? '📳 진동 켜짐' : '📴 진동 꺼짐'}</button></div>
      </div>
      <div class="note${leagueWeek || duelId ? ' bad' : ''}">${duelId ? '메인으로 나가면 이 도전장은 0점으로 끝나요' : leagueWeek ? '메인으로 나가면 이번 주 리그 도전이 기록 없이 끝나요' : '처음부터 · 메인으로 나가면 이 판은 기록되지 않아요'}</div>`, el => {
      el.querySelector('#pResume')!.addEventListener('click', () => { closePop(); phase = 'play'; });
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
      res = await api.finish({ run: runId, seed, log: log.slice(), score: st.score, rules: BLOCK_RULES });
    } catch (e) {
      why = e instanceof ApiError ? e.message : 'error';
    }
    // 화면을 떠났어도(메인 · 다시 하기) 최고 점수 · 해피코인은 먼저 맞춘다 (다음 판의 '최고 기록!' 기준)
    if (res && lg) {
      // 리그 판: 최고 · 주간 기록은 그대로 (결과의 best 0 을 믿지 않는다). 리그 카드는 메인으로 갈 때 다시 읽는다
      info = { ...info, siaCoins: res.siaCoins };
      void refreshLeague();
    } else if (lg) {
      void refreshLeague();
    } else if (res) {
      info = { ...info, best: res.best, weekBest: res.weekBest, siaCoins: res.siaCoins };
      if (res.missions) {
        missions = res.missions;
        // 결과를 기다리는 사이 새 판을 열었으면, 그 판의 알림도 이미 깬 미션은 건너뛰게
        if (G !== st) watch.rebase(res.missions);
      }
      if (!day && (info.weekTop == null || res.weekBest > info.weekTop.score)) void refreshInfo();
    } else if (!why && !day) {
      // 보관만 한 판: 다시 보내면 들어갈 기록이라 기기에서만 먼저 올려 둔다
      info = { ...info, best: Math.max(info.best, st.score), weekBest: Math.max(info.weekBest, st.score) };
    }
    // 결과를 기다리는 사이 [다시 하기]로 새 판을 열었으면 그 판의 '최고 기록!' 기준도 새 최고로
    if ((phase as Phase) === 'play' && G !== st && !passedBest && dailyDay === day && !lg && !leagueWeek && !duelId) {
      // 오늘의 판: 서버가 순위에 둔 기록만 (검사에 걸린 판 · 정산이 끝나 기록되지 않은 판 · 거절된 판의 점수는 넣지 않는다)
      bestAtStart = Math.max(bestAtStart, day ? (res ? (res.daily?.best ?? bestAtStart) : why ? bestAtStart : st.score) : info.best);
    }
    if ((phase as Phase) === 'home') renderHome();
    if (phase !== 'result' || G !== st) return;
    lastResult = res;
    renderResult(st, res, false, why);
  }
  function renderResult(st: BlockState, res: FinishResult | null, waiting: boolean, why = '') {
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
    else rankLine = '<div class="note">연결이 끊겨 기록을 보관했어요. 다음에 다시 보낼게요</div>';
    const coin = res?.gotCoin ? `<div class="coin">🪙 해피코인 +1 (모두 ${fmt(res.siaCoins)})</div>` : '';
    // 하루 미션: 서버가 이 판을 센 결과 (확인 못 한 판이면 지금까지의 진행)
    const mv = waiting ? null : (res?.missions ?? (missions ? { ...missions, gained: 0, newly: [] } : null));
    const mis = mv ? missionsHtml(mv, true) : '';
    // 왜 끝났나 + 한 판 더 할 목표 (최고까지 남은 점수) — 화면 글만
    const goal = !waiting && !newBest && best > st.score ? `<div class="goal">${day ? '오늘 최고' : '최고 기록'}까지 <b>${fmt(best - st.score)}</b>점 남았어요!</div>` : '';
    popup(`<h3>${newBest ? (day ? '오늘 최고 기록!' : '최고 기록!') : day ? '오늘의 도전 끝' : '게임 끝'}</h3>
      <div class="why">남은 조각을 놓을 자리가 없어서 끝났어요</div>
      <div class="score ${newBest ? 'big' : ''}">${fmt(st.score)}</div>
      <div class="stats">
        <div><small>${day ? '오늘 최고' : '최고 점수'}</small><b>${fmt(best)}</b></div>
        <div><small>지운 줄</small><b data-roll="lines">${fmt(st.lines)}</b></div>
        <div><small>최대 콤보</small><b data-roll="combo">${fmt(st.maxCombo)}</b></div>
      </div>
      ${goal}${rankLine}${coin}${mis}
      <div class="row"><button class="btn primary" id="rAgain">다시 하기</button></div>
      <div class="row"><button class="btn" id="rHome">메인</button><button class="btn" id="rRank">🏆 랭킹</button></div>`, el => {
      el.querySelector('#rAgain')!.addEventListener('click', () => void startRun(!!day));
      el.querySelector('#rHome')!.addEventListener('click', toHome);
      el.querySelector('#rRank')!.addEventListener('click', () => void waitOn(openRank()));
    });
    if (newBest && !waiting) { const sc = el('score'); sc?.classList.add('stamp'); }
    if (waiting) rollResult(st);
    // 최고 기록: 색종이 (한 판에 한 번). 기록 확인이 끝난 뒤에만 — 기기 어림으로 먼저 터뜨리면 서버가 거절한 판에도 터진다
    // (기기에서만 하는 판 · 연결이 끊겨 보관한 판은 답이 바로 와서 곧바로 터진다)
    if (newBest && !waiting && !partyDone) { partyDone = true; confetti($('overlay')); }
    if (mv?.gained) sfx('coin', { delay: 300 });
  }
  /** 결과 창이 처음 뜰 때: 점수 · 지운 줄 · 콤보가 굴러 올라간다 (기록 확인이 끝나 다시 그릴 때는 그대로) */
  function rollResult(st: BlockState) {
    countUp(el('score'), 0, st.score, fmt, 700);
    const pop = $('pop');
    countUp(pop.querySelector<HTMLElement>('[data-roll=lines]'), 0, st.lines, fmt, 500);
    countUp(pop.querySelector<HTMLElement>('[data-roll=combo]'), 0, st.maxCombo, fmt, 500);
  }
  /** 퍼즐 주간리그 판의 결과: 리그 기록 · 순위만 (최고 기록 · 해피코인 · 주간 순위 · 미션 없음). 다시 하기 = 보통 판 */
  function renderLeagueResult(st: BlockState, res: FinishResult | null, waiting: boolean, why: string) {
    let line = '';
    if (waiting) line = '<div class="note">기록을 확인하는 중…</div>';
    else if (!res && why === 'old rules') line = '<div class="note bad">새 버전이 있어요. 이 판은 기록되지 않았어요</div>';
    else if (!res && why) line = '<div class="note bad">이 판은 기록되지 않았어요</div>';
    else if (!res) line = '<div class="note">연결이 끊겨 기록을 보관했어요. 다음에 다시 보낼게요</div>';
    popup(`<h3>🏆 리그 도전 끝</h3>
      <div class="score">${fmt(st.score)}</div>
      <div class="stats">
        <div><small>리그 순위</small><b>${res?.league?.recorded && res.league.place ? res.league.place + '위' : '-'}</b></div>
        <div><small>지운 줄</small><b data-roll="lines">${fmt(st.lines)}</b></div>
        <div><small>최대 콤보</small><b data-roll="combo">${fmt(st.maxCombo)}</b></div>
      </div>
      ${line}<div id="rLeague"></div>
      <div class="row"><button class="btn primary" id="rAgain">보통 판 하기</button></div>
      <div class="row"><button class="btn" id="rHome">메인</button><button class="btn" id="rRank">🏆 리그 순위</button></div>`, el => {
      const le = res && leagueUi ? leagueUi.puzzleLeagueResultEl('block', res.league) : null;
      const slot = el.querySelector('#rLeague')!;
      if (le) slot.replaceWith(le); else slot.remove();
      el.querySelector('#rAgain')!.addEventListener('click', () => void startRun());
      el.querySelector('#rHome')!.addEventListener('click', toHome);
      el.querySelector('#rRank')!.addEventListener('click', () => void openLeagueRank());
    });
    if (waiting) rollResult(st);
  }
  /** 도전장 판의 결과: 내 점수 + 승패 / 상대 기다리는 중 (shared/duel.js duelResultEl). 다시 하기 = 보통 판 */
  function renderDuelResult(st: BlockState, res: FinishResult | null, waiting: boolean, why: string) {
    let line = '';
    if (waiting) line = '<div class="note">기록을 확인하는 중…</div>';
    else if (!res && why === 'old rules') line = '<div class="note bad">새 버전이 있어요. 이 판은 기록되지 않았어요</div>';
    else if (!res && why) line = '<div class="note bad">이 판은 기록되지 않았어요</div>';
    else if (!res) line = '<div class="note">연결이 끊겨 기록을 보관했어요. 다음에 다시 보낼게요</div>';
    popup(`<h3>⚔️ 도전장 끝</h3>
      <div class="score">${fmt(st.score)}</div>
      <div class="stats">
        <div><small>지운 줄</small><b data-roll="lines">${fmt(st.lines)}</b></div>
        <div><small>최대 콤보</small><b data-roll="combo">${fmt(st.maxCombo)}</b></div>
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
  const el = (cls: string) => $('pop').querySelector('.' + cls) as HTMLElement | null;
  async function openRank() {
    if (local) { toast('테스트 모드에서는 랭킹이 없어요'); return; }
    if (!(await opts.openRanking())) toast('랭킹을 불러오지 못했어요');
  }

  // ---------- 놓기 ----------
  /** 지워지는 칸 (차례로 튀어 오르며 사라짐) */
  let pops: { r: number; c: number; spirit: number; delay: number; t: number; burst: boolean }[] = [];
  /** 방금 놓인 칸 → 남은 눌림 (0~1) */
  const lands = new Map<number, number>();
  let trayPop = [0, 0, 0];
  let shake = 0;
  /** 지운 줄을 훑는 빛 (가로 row / 세로, i = 줄 번호, t 0→1) */
  let sweeps: { row: boolean; i: number; t: number }[] = [];
  /** 이번 판 결과 창의 색종이를 이미 터뜨렸나 */
  let partyDone = false;
  const fx = createFx();

  function doPlace(slot: number, r: number, c: number) {
    if (!G || phase !== 'play') return;
    const { state, ev } = place(G, slot, r, c);
    G = state;
    log.push([slot, r, c]);
    watch.place(ev, state);
    effects(ev);
    hud();
    tip.placed(ev.rows.length + ev.cols.length);
    if (ev.over) {
      phase = 'dying'; dieT = ev.cleared.length ? -0.5 : -0.2; drag = null; kb = null;
      tip.stop();
      // 끝나는 연출 중에 앱을 닫아도 다음에 보낼 수 있게 바로 보관
      api.keep({ run: runId, seed, log: log.slice(), score: state.score, rules: BLOCK_RULES });
    }
  }

  function effects(ev: PlaceEvent) {
    sfx('blockPlace', { rate: 0.9 + Math.random() * 0.15 });
    vibe(10);
    for (const [r, c] of ev.cells) lands.set(r * SIZE + c, 1);
    let sx = 0, sy = 0;
    for (const [r, c] of ev.cells) { sx += (c + 0.5) * S; sy += (r + 0.5) * S; }
    sx /= ev.cells.length; sy /= ev.cells.length;
    const n = ev.rows.length + ev.cols.length;
    /** 줄 지움 '+N' 글자의 높이 (콤보 글자가 비켜 가는 기준) */
    let labelY = -1;
    if (n) {
      for (const q of ev.cleared) {
        const delay = (ev.rows.includes(q.r) ? q.c : q.r) * 0.035;
        pops.push({ r: q.r, c: q.c, spirit: q.spirit, delay, t: 0, burst: false });
      }
      sfx('blockClear', { rate: Math.min(2, 1 + (n - 1) * 0.14 + Math.max(0, ev.combo - 1) * 0.06) });
      if (n >= 2) shake = Math.max(shake, 4 + n * 2);
      else if (!reduced()) shake = Math.max(shake, 2.5);
      // 지운 줄을 따라 빛이 훑고 지나간다
      if (!reduced()) {
        for (const r0 of ev.rows) sweeps.push({ row: true, i: r0, t: 0 });
        for (const c0 of ev.cols) sweeps.push({ row: false, i: c0, t: 0 });
      }
      // 정령 마당: 지운 줄에 있던 정령들이 기뻐한다 (콤보 3 이상이면 모두 뜀)
      const cnt: Record<string, number> = {};
      for (const q of ev.cleared) { const k = SPIRITS[q.spirit]; cnt[k] = (cnt[k] ?? 0) + 1; }
      for (const k in cnt) scene.ability(k, Math.min(12, cnt[k]));
      if (ev.combo >= 3) scene.cheer();
      const cx = ev.cols.length && !ev.rows.length ? (ev.cols[0] + 0.5) * S : sx;
      const cy = ev.rows.length ? (ev.rows[0] + 0.5) * S : sy;
      // 여러 줄일수록 글자가 커진다
      const lsize = Math.min(40, 22 + (n - 1) * 6);
      const label = '+' + fmt(ev.linePoints + ev.placePoints), half = label.length * lsize * 0.3 + 6;
      // 맨 윗줄: 글자가 떠오르며 판 위로 잘리지 않게 30px 더 내린다
      labelY = Math.max(S * 0.5 + 30, cy - S * 0.2);
      fx.text(label, Math.min(BW - half, Math.max(half, cx)), labelY, lsize, WHITE);
    } else {
      fx.text('+' + ev.placePoints, sx, sy - S * 0.3, 15, CREAM, undefined, 1.6);
    }
    if (ev.combo >= 2 && n) {
      const big = ev.combo >= 5, col = big ? TEXT_PINK : GOLD_LIGHT;
      vibe(big ? [40, 30, 60] : Math.min(50, 15 + ev.combo * 8));
      sfx('blockCombo', { rate: Math.min(1.6, 0.9 + ev.combo * 0.08), volume: 0.8 });
      const size = Math.min(BW * 0.24, 26 + (ev.combo - 1) * 8), sub = Math.min(32, 16 + ev.combo * 2);
      // '+N' 점수 글자와 겹치면 콤보·칭찬 글자를 판 아래쪽(또는 위쪽)으로 비킨다
      let comboY = BW * 0.38;
      const top = comboY - size * 0.6, bottom = comboY + size * 0.55 + sub * 1.2;
      if (labelY >= top - 14 && labelY <= bottom + 14) comboY = labelY < BW / 2 ? BW * 0.62 : BW * 0.22;
      fx.text(ev.combo + ' 콤보!', BW / 2, comboY, size, col, 'combo');
      fx.text(big ? '정령 폭풍!' : PRAISE[ev.combo] + '!', BW / 2, comboY + size * 0.55 + sub * 0.7, sub, col, 'praise');
    }
    if (ev.perfect) {
      sfx('blockPerfect');
      vibe([30, 40, 30, 40, 80]);
      fx.text('판 비우기!', BW / 2, BW * 0.7, Math.min(BW * 0.16, 48), TEXT_PINK, 'perfect', 0.6);
      fx.text('+' + fmt(ev.perfectPoints), BW / 2, BW * 0.7 + Math.min(BW * 0.12, 40), 28, GOLD_LIGHT, 'perfect2', 0.6);
      fx.sparkle(BW / 2, BW / 2, 60, S);
      scene.cheer();
    }
    if (G && !passedBest && bestAtStart > 0 && G.score > bestAtStart) {
      passedBest = true;
      sfx('newRecord', { delay: 150 });
      fx.text('최고 기록!', BW / 2, BW * 0.2, Math.min(BW * 0.13, 40), GOLD_LIGHT, 'best', 0.55);
      fx.sparkle(BW / 2, BW * 0.2, 40, S);
      bgm('boss');
    }
    if (ev.dealt) { trayPop = [1, 1, 1]; sfx('blockPick', { rate: 1.3, volume: 0.6, delay: 120 }); }
    if (ev.over) {
      sfx('blockOver', { delay: 450 });
      // 왜 끝났는지: 남은 조각을 놓을 곳이 없다 (받침의 흐린 조각과 같은 뜻)
      fx.text('놓을 곳이 없어요!', BW / 2, ev.cleared.length ? BW * 0.86 : BW / 2, Math.min(BW * 0.1, 34), WHITE, 'over', 0.45);
    }
  }

  // ---------- 끌어서 놓기 ----------
  interface Drag { slot: number; id: number; x: number; y: number; touch: boolean; grow: number; ghost: [number, number] | null; back?: { t: number; fx: number; fy: number } }
  let drag: Drag | null = null;
  /** 키보드: 고른 조각 · 위치 */
  let kb: { slot: number; r: number; c: number } | null = null;

  const slotCenter = (slot: number) => { const r = tcv.getBoundingClientRect(); return [r.left + (slot + 0.5) * (r.width / 3), r.top + r.height / 2]; };
  function slotAt(clientX: number): number { const r = tcv.getBoundingClientRect(); return Math.max(0, Math.min(2, Math.floor(((clientX - r.left) / r.width) * 3))); }
  /** 떠 있는 조각의 왼쪽 위 (화면 좌표). 손가락보다 위에 뜬다 */
  function pieceTopLeft(d: Drag, sh: Shape, cell: number): [number, number] {
    const { h, w } = shapeSize(sh);
    const lift = d.touch ? h * cell * 0.5 + S * 1.2 : 0;
    return [d.x - (w * cell) / 2, d.y - lift - (h * cell) / 2];
  }
  /** 가까운 칸으로 자석처럼: 놓을 수 있는 칸 가운데 0.8칸 안에서 가장 가까운 곳 */
  function snap(sh: Shape, left: number, top: number): [number, number] | null {
    if (!G) return null;
    const r = cv.getBoundingClientRect();
    const fxc = (left - r.left) / S, fyc = (top - r.top) / S;
    let best: [number, number] | null = null, bd = 0.8;
    for (let rr0 = Math.floor(fyc) - 1; rr0 <= Math.floor(fyc) + 2; rr0++) for (let cc = Math.floor(fxc) - 1; cc <= Math.floor(fxc) + 2; cc++) {
      if (!canPlace(G.board, sh, rr0, cc)) continue;
      const d = Math.hypot(rr0 - fyc, cc - fxc);
      if (d < bd) { bd = d; best = [rr0, cc]; }
    }
    return best;
  }
  function updateGhost() {
    if (!drag || !G) return;
    const p = G.tray[drag.slot]; if (!p) return;
    const sh = shapeOf(p);
    const [l, t] = pieceTopLeft(drag, sh, S);
    const g = snap(sh, l, t);
    if (g && (!drag.ghost || g[0] !== drag.ghost[0] || g[1] !== drag.ghost[1])) sfx('tick', { volume: 0.25, rate: 1.4 });
    drag.ghost = g;
  }
  tcv.addEventListener('pointerdown', e => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    // 제자리로 돌아가는 중이면 그 연출은 끝내고 새로 집는다
    if (drag?.back) drag = null;
    if (phase !== 'play' || !G || drag) return;
    const slot = slotAt(e.clientX);
    if (!G.tray[slot]) return;
    e.preventDefault();
    kb = null;
    drag = { slot, id: e.pointerId, x: e.clientX, y: e.clientY, touch: e.pointerType !== 'mouse', grow: 0, ghost: null };
    try { tcv.setPointerCapture(e.pointerId); } catch { /* 그대로 */ }
    tip.hold(true);
    sfx('blockPick');
    vibe(6);
    updateGhost();
  });
  tcv.addEventListener('pointermove', e => {
    if (!drag || drag.back || e.pointerId !== drag.id) return;
    drag.x = e.clientX; drag.y = e.clientY;
    updateGhost();
  });
  let nopeTold = 0;
  const release = (e: PointerEvent, cancel: boolean) => {
    if (!drag || drag.back || e.pointerId !== drag.id) return;
    tip.hold(false);
    drag.x = e.clientX; drag.y = e.clientY;
    if (!cancel) updateGhost();
    const g = cancel ? null : drag.ghost;
    if (g && phase === 'play') { const s = drag.slot; drag = null; doPlace(s, g[0], g[1]); return; }
    // 놓을 수 없는 자리: 제자리로 돌아간다
    const p = G?.tray[drag.slot];
    if (p) { const [l, t] = pieceTopLeft(drag, shapeOf(p), S); drag.back = { t: 0, fx: l, fy: t }; }
    else drag = null;
    const over = cv.getBoundingClientRect();
    if (!cancel && e.clientY < over.bottom + 10) {
      sfx('blockNope'); vibe([8, 30, 8]);
      // 왜 안 놓였는지 한 줄 (한 번 들어올 때 세 번까지만 — 익숙한 사람을 귀찮게 하지 않는다)
      if (nopeTold < 3) { nopeTold++; toast('그 자리엔 조각이 다 들어가지 않아요'); }
    }
  };
  tcv.addEventListener('pointerup', e => release(e, false));
  tcv.addEventListener('pointercancel', e => release(e, true));
  // 캡처만 풀리는 기기 (시스템 제스처 등): 끌던 조각을 제자리로
  tcv.addEventListener('lostpointercapture', e => release(e, true));

  // 키보드: 1·2·3 으로 조각 고르기 → 방향키로 옮기기 → Enter 놓기 (Esc 취소)
  addEventListener('keydown', e => {
    if (document.querySelector('.sia-snd-dim')) return;   // 소리 설정 창이 열려 있으면 키는 그 창 몫
    if (starting) return;   // 새 판을 여는 중 (서버 답을 기다리는 동안 옛 판으로 돌아가지 않게)
    if (phase === 'paused' && (e.key === 'Escape' || e.key === 'p' || e.key === 'P')) { closePop(); phase = 'play'; e.preventDefault(); return; }
    if (phase === 'home' || !$('overlay').classList.contains('hidden')) return;
    if (e.key === 'Escape' || e.key === 'p' || e.key === 'P') { if (kb) kb = null; else showPause(); e.preventDefault(); return; }
    if (phase !== 'play' || !G || drag) return;
    const n = ['1', '2', '3'].indexOf(e.key);
    if (n >= 0) {
      if (!G.tray[n]) { sfx('blockNope'); return; }
      const sh = shapeOf(G.tray[n]!), { h, w } = shapeSize(sh);
      let r = Math.floor((SIZE - h) / 2), c = Math.floor((SIZE - w) / 2);
      if (!canPlace(G.board, sh, r, c)) {
        let bd = Infinity;
        for (let rr0 = 0; rr0 <= SIZE - h; rr0++) for (let cc = 0; cc <= SIZE - w; cc++) if (canPlace(G.board, sh, rr0, cc)) { const d = Math.hypot(rr0 - r, cc - c); if (d < bd) { bd = d; r = rr0; c = cc; } }
        if (bd === Infinity) { r = Math.floor((SIZE - h) / 2); c = Math.floor((SIZE - w) / 2); }
      }
      kb = { slot: n, r, c }; sfx('blockPick'); e.preventDefault(); return;
    }
    if (!kb) return;
    const sh = shapeOf(G.tray[kb.slot]!), { h, w } = shapeSize(sh);
    const mv: Record<string, [number, number]> = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] };
    if (mv[e.key]) {
      kb.r = Math.max(0, Math.min(SIZE - h, kb.r + mv[e.key][0]));
      kb.c = Math.max(0, Math.min(SIZE - w, kb.c + mv[e.key][1]));
      sfx('tick', { volume: 0.3 }); e.preventDefault();
    } else if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      if (canPlace(G.board, sh, kb.r, kb.c)) { const k = kb; kb = null; doPlace(k.slot, k.r, k.c); }
      else { sfx('blockNope'); shake = 3; }
    }
  });

  $('pauseBtn').addEventListener('click', () => { sfx('click'); showPause(); });
  $('startBtn').addEventListener('click', () => { sfx('click'); void startRun(); });
  $('dailyBtn').addEventListener('click', () => { sfx('click'); void startRun(true); });
  $('rankBtn').addEventListener('click', () => { sfx('click'); void waitOn(openRank()); });
  $('soundBtn').addEventListener('click', () => { sfx('click'); openSound(); });
  $('themeBtn').addEventListener('click', () => {
    sfx('click');
    void waitOn(openThemes({ api, popup, closePop, toast, sfx, onCoins: n => { info = { ...info, siaCoins: n }; renderHome(); } }));
  });

  // ---------- 그리기 ----------
  /** 지금 끌거나 키보드로 고른 조각의 놓일 자리 + 지워질 줄 */
  function aim(): { sh: Shape; spirit: number; r: number; c: number; ok: boolean; rows: number[]; cols: number[] } | null {
    if (!G) return null;
    let slot = -1, r = 0, c = 0, ok = false;
    if (drag && !drag.back && drag.ghost) { slot = drag.slot; [r, c] = drag.ghost; ok = true; }
    else if (kb) { slot = kb.slot; r = kb.r; c = kb.c; }
    const p = slot >= 0 ? G.tray[slot] : null;
    if (!p) return null;
    const sh = shapeOf(p);
    if (kb) ok = canPlace(G.board, sh, r, c);
    const { rows, cols } = ok ? previewLines(G.board, sh, r, c) : { rows: [], cols: [] };
    return { sh, spirit: p.spirit, r, c, ok, rows, cols };
  }

  /** 빈 칸 64개 (테마 · 판 크기가 같으면 한 번 그려 두고 매 프레임 그림 한 장으로 붙인다) */
  let cellsCv: HTMLCanvasElement | null = null, cellsKey = '';
  function cellsImage(th: ReturnType<typeof theme>): HTMLCanvasElement {
    // 테마의 판 바탕 그림 위에 비치는 칸 (그림이 없으면 예전 그대로 한 색 판 + 두 색 칸)
    const pic = boardArt(th.id);
    const key = th.id + ':' + BW + ':' + dpr + ':' + artVersion();
    if (cellsCv && cellsKey === key) return cellsCv;
    const c = cellsCv ?? document.createElement('canvas');
    c.width = c.height = Math.round(BW * dpr);
    const x = c.getContext('2d')!;
    x.setTransform(dpr, 0, 0, dpr, 0, 0);
    x.clearRect(0, 0, BW, BW);
    if (pic) x.drawImage(pic, 0, 0, BW, BW);
    for (let r = 0; r < SIZE; r++) for (let cc = 0; cc < SIZE; cc++) {
      x.fillStyle = pic ? th.tint[(r + cc) % 2 ? 0 : 1] : (r + cc) % 2 ? th.cell : th.cellAlt;
      rr(x, cc * S + 1.5, r * S + 1.5, S - 3, S - 3, S * 0.18); x.fill();
      if (pic) { x.strokeStyle = th.id === 'basic' ? 'rgba(190,175,255,.16)' : th.id === 'wood' ? 'rgba(90,50,20,.22)' : 'rgba(255,255,255,.1)'; x.lineWidth = 1; x.stroke(); }
      if (th.grid) { x.strokeStyle = th.grid; x.lineWidth = 1; x.stroke(); }
    }
    cellsCv = c; cellsKey = key;
    return c;
  }
  function drawBoard(T: number, k: number) {
    if (!G) return;
    const x = bx;
    x.setTransform(dpr, 0, 0, dpr, 0, 0);
    x.clearRect(0, 0, BW, BW);
    const th = theme();
    x.fillStyle = th.board; x.fillRect(0, 0, BW, BW);
    if (shake > 0.3) { x.translate((Math.random() - 0.5) * shake, (Math.random() - 0.5) * shake * 0.6); shake *= Math.pow(0.86, k); } else shake = 0;
    x.drawImage(cellsImage(th), 0, 0, BW, BW);
    const a = aim();
    const lineSet = new Set<number>();
    if (a) { for (const rr0 of a.rows) for (let j = 0; j < SIZE; j++) lineSet.add(rr0 * SIZE + j); for (const cc of a.cols) for (let j = 0; j < SIZE; j++) lineSet.add(j * SIZE + cc); }
    const glow = 0.5 + 0.5 * Math.sin(T * 10);
    // 판 위 블록
    for (let r = 0; r < SIZE; r++) for (let c = 0; c < SIZE; c++) {
      const i = r * SIZE + c, v = G.board[i];
      if (!v) continue;
      const grey = phase === 'dying' || phase === 'result' ? dieT > r * 0.09 : false;
      // 지워질 줄 미리 보기: 끄는 조각의 정령 색으로 바뀌어 반짝인다
      const sp = lineSet.has(i) && a ? a.spirit : v - 1;
      let s = S;
      const ld = lands.get(i);
      if (ld) { s = S * (1 + Math.sin(ld * Math.PI) * 0.12); const nv = ld - 0.09 * k; if (nv <= 0) lands.delete(i); else lands.set(i, nv); }
      x.drawImage(tile(sp, S, dpr, grey), (c + 0.5) * S - s / 2, (r + 0.5) * S - s / 2, s, s);
    }
    // 놓일 자리 그림자
    if (a) {
      x.globalAlpha = a.ok ? 0.5 : 0.3;
      for (const [dr, dc] of a.sh.cells) {
        const r = a.r + dr, c = a.c + dc;
        if (a.ok) x.drawImage(tile(a.spirit, S, dpr), c * S, r * S, S, S);
        else { x.fillStyle = css(COLOR.lose); rr(x, c * S + 3, r * S + 3, S - 6, S - 6, S * 0.18); x.fill(); }
      }
      x.globalAlpha = 1;
      if (kb) {
        x.strokeStyle = a.ok ? WHITE : css(COLOR.lose); x.lineWidth = 3;
        for (const [dr, dc] of a.sh.cells) { rr(x, (a.c + dc) * S + 2, (a.r + dr) * S + 2, S - 4, S - 4, S * 0.18); x.stroke(); }
      }
      // 지워질 줄 반짝임
      if (lineSet.size) {
        x.save(); x.globalCompositeOperation = 'lighter';
        x.fillStyle = `rgba(255,250,220,${0.12 + glow * 0.22})`;
        for (const rr0 of a.rows) { rr(x, 1, rr0 * S + 1, BW - 2, S - 2, S * 0.2); x.fill(); }
        for (const cc of a.cols) { rr(x, cc * S + 1, 1, S - 2, BW - 2, S * 0.2); x.fill(); }
        x.restore();
      }
    }
    // 지운 줄 빛: 줄 전체가 번쩍 → 밝은 띠가 줄을 따라 지나간다
    if (sweeps.length) {
      sweeps = sweeps.filter(w => w.t < 1);
      x.save(); x.globalCompositeOperation = 'lighter';
      for (const w of sweeps) {
        w.t += 0.045 * k;
        const t = Math.min(1, w.t), fade = 1 - t;
        x.fillStyle = `rgba(255,250,220,${0.5 * fade * fade})`;
        if (w.row) { rr(x, 1, w.i * S + 1, BW - 2, S - 2, S * 0.2); x.fill(); } else { rr(x, w.i * S + 1, 1, S - 2, BW - 2, S * 0.2); x.fill(); }
        const band = S * 1.6, pos = -band + (BW + band * 2) * t;
        const g = w.row ? x.createLinearGradient(pos - band, 0, pos + band, 0) : x.createLinearGradient(0, pos - band, 0, pos + band);
        g.addColorStop(0, 'rgba(255,255,255,0)'); g.addColorStop(0.5, `rgba(255,255,255,${0.85 * fade})`); g.addColorStop(1, 'rgba(255,255,255,0)');
        x.fillStyle = g;
        if (w.row) x.fillRect(Math.max(0, pos - band), w.i * S + 2, Math.min(BW, pos + band) - Math.max(0, pos - band), S - 4);
        else x.fillRect(w.i * S + 2, Math.max(0, pos - band), S - 4, Math.min(BW, pos + band) - Math.max(0, pos - band));
      }
      x.restore();
    }
    decorateBoard(x, BW, T, false);
    // 지워지는 정령: 한 칸씩 차례로 튀어 오르며 사라짐
    pops = pops.filter(p => p.t < 1);
    for (const p of pops) {
      if (p.delay > 0) { p.delay -= k / 60; x.drawImage(tile(p.spirit, S, dpr), p.c * S, p.r * S, S, S); continue; }
      if (!p.burst) { p.burst = true; fx.burst(SPIRITS[p.spirit], (p.c + 0.5) * S, (p.r + 0.5) * S, 7, S); }
      p.t += 0.055 * k;
      const X = (p.c + 0.5) * S, Y = (p.r + 0.5) * S - Math.sin(Math.min(1, p.t * 1.4) * Math.PI) * S * 0.7 - p.t * S * 0.3;
      x.save(); x.globalAlpha = Math.max(0, 1 - p.t);
      x.translate(X, Y); const s = (1 + p.t * 0.35) * S / 50; x.scale(s, s);
      SPR.draw(x, SPIRITS[p.spirit], T * 1.5, null, null);
      x.restore();
    }
    fx.draw(x, k);
  }

  /** base = 칸 그림을 만들 크기 (판 S 또는 받침 TS 두 가지만 — 커지고 줄어드는 동안 그림을 새로 만들지 않고 늘려 그린다) */
  function drawPiece(x: CanvasRenderingContext2D, sh: Shape, spirit: number, left: number, top: number, cell: number, grey = false, base = S) {
    const img = tile(spirit, base, dpr, grey);
    for (const [r, c] of sh.cells) x.drawImage(img, left + c * cell, top + r * cell, cell, cell);
  }
  function drawTray(k: number) {
    const x = tx;
    x.setTransform(dpr, 0, 0, dpr, 0, 0);
    x.clearRect(0, 0, TW, TH);
    if (!G) return;
    const sw = TW / 3;
    for (let i = 0; i < 3; i++) {
      const p = G.tray[i];
      if (!p) continue;
      if (drag && drag.slot === i) continue;
      const sh = shapeOf(p), { h, w } = shapeSize(sh);
      const fits = fitsAnywhere(G.board, sh);
      let cell = TS;
      if (trayPop[i] > 0) { cell = TS * (1 - Math.sin(trayPop[i] * Math.PI) * 0.25 - trayPop[i] * 0.4); trayPop[i] = Math.max(0, trayPop[i] - 0.08 * k); }
      const left = (i + 0.5) * sw - (w * cell) / 2, top = TH / 2 - (h * cell) / 2;
      // 놓을 수 없는 조각은 흐리게
      x.globalAlpha = fits ? 1 : 0.4;
      drawPiece(x, sh, p.spirit, left, top, cell, !fits, TS);
      x.globalAlpha = 1;
      if (kb && kb.slot === i) { x.strokeStyle = WHITE; x.lineWidth = 3; rr(x, i * sw + 6, 4, sw - 12, TH - 8, 14); x.stroke(); }
      if (FINE) { x.font = '13px Jua, sans-serif'; x.textAlign = 'center'; x.fillStyle = css(COLOR.outline); x.globalAlpha = 0.35; x.fillText(String(i + 1), i * sw + 12, 14); x.globalAlpha = 1; }
    }
  }
  /** 끄는 층에 지난 프레임에 그린 게 있나 (없으면 지우지 않는다) */
  let dragDrawn = false;
  function drawDrag(k: number) {
    const x = dx;
    if (!dragDrawn && !drag) return;
    x.setTransform(dpr, 0, 0, dpr, 0, 0);
    x.clearRect(0, 0, innerWidth, innerHeight);
    dragDrawn = !!drag && !!G;
    if (!drag || !G) return;
    const p = G.tray[drag.slot];
    if (!p) { drag = null; return; }
    const sh = shapeOf(p), { h, w } = shapeSize(sh);
    if (drag.back) {
      // 제자리로 돌아가는 중
      drag.back.t += 0.12 * k;
      const t = Math.min(1, drag.back.t), e = 1 - Math.pow(1 - t, 3);
      const cell = S + (TS - S) * e;
      const [cx, cy] = slotCenter(drag.slot);
      const l = drag.back.fx + (cx - (w * cell) / 2 - drag.back.fx) * e, tp = drag.back.fy + (cy - (h * cell) / 2 - drag.back.fy) * e;
      drawPiece(x, sh, p.spirit, l, tp, cell);
      if (t >= 1) drag = null;
      return;
    }
    drag.grow = Math.min(1, drag.grow + 0.2 * k);
    const cell = TS + (S - TS) * drag.grow;
    let [l, t] = pieceTopLeft(drag, sh, cell);
    if (drag.ghost) {
      // 자석: 놓일 칸 쪽으로 살짝 당겨진다
      const r = cv.getBoundingClientRect();
      const gx = r.left + drag.ghost[1] * S, gy = r.top + drag.ghost[0] * S;
      l += (gx - l) * 0.45; t += (gy - t) * 0.45;
    }
    x.save(); x.shadowColor = 'rgba(0,0,0,0.35)'; x.shadowBlur = 12; x.shadowOffsetY = 6;
    drawPiece(x, sh, p.spirit, l, t, cell);
    x.restore();
  }

  // ---------- 반복 ----------
  let last = performance.now(), T0 = 0, drewStill = false;
  function frame(now: number) {
    const dt = Math.min(0.05, (now - last) / 1000); last = now; T0 += dt;
    const k = dt * 60;
    if (G && phase !== 'home') {
      if (phase === 'dying') {
        dieT += dt;
        if (dieT > SIZE * 0.09 + 0.7) void finishRun();
      }
      // 멈춤 · 결과 화면에서 연출이 다 끝나면 판은 그대로 두고 다시 그리지 않는다
      const still = (phase === 'paused' || phase === 'result') && !pops.length && !sweeps.length && !fx.busy() && !drag && shake === 0 && !lands.size;
      if (!still || !drewStill || needRedraw) { drawBoard(T0, k); drawTray(k); needRedraw = false; }
      drewStill = still;
      drawDrag(k);
      if (scene.st.on) { scene.update(dt); scene.draw(); }
    }
    requestAnimationFrame(frame);
  }
  renderHome();
  bgm('main');
  void api.flush().then(n => { if (n) void refreshInfo(); });
  // 퍼즐 주간리그: 이번 주 시아블록이면 카드. 로비 배너(?league=1)로 왔고 아직 도전 전이면 확인 창을 바로 연다 (확인 없이 시작하지 않는다)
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
  if (local) (window as unknown as Record<string, unknown>).__block = { get G() { return G; }, get phase() { return phase; }, get log() { return log; }, place: doPlace, startRun, get texts() { return fx.texts; }, get result() { return lastResult; }, get missions() { return missions; } };
}
