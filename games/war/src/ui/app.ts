/**
 * 시아대전 화면 흐름: 처음(혼자 하기 · 이어하기 · 1:1 대전(ui/pvp.ts) · 랭킹 · 하는 법) → 진영 · 난이도 · 장군 고르기 →
 * 지도(Solo: 내 차례 명령 → 턴 끝 → AI 차례) ⇄ 전투(늘 실시간, 안에서 🤖 자동 켜고 끄기) · 요새 공격 · 열차 습격 · (AI 가 공격하면) 요새 지키기 · 열차 지키기
 * → 결과(war-finish 로 다시 돌려 확인, 별 · 해피코인).
 * 판은 기기에서 돌고(규칙 = 서버와 같은 src/rules.ts), 턴을 끝낼 때마다 · 막기를 끝낼 때마다 지금까지의 기록(acts)을 war_save 로 맡긴다 (이어하기).
 */
import {
  BUY, BattleAi, CAPITAL, DEF, FACTION_MAP, MAP, REGIONS, SIDE_NAME, SIDE_ZODIAC, Solo, TPS, WAR_RULES, WAR_RULES_OK, actionLimit, mixSeed, reachable, regionCount, total,
  type Army, type BattleConfig, type Difficulty, type Side, type SoloAct, type SoloSetup, type Terrain,
} from '../rules.ts';
import { ApiError, rejectText, type FinishResult, type WarApi, type WarInfo } from '../net/api.ts';
import { createMissionWatch, kstDay, missionView, rowText, type MissionRow, type MissionView } from '../../../../supabase/functions/_shared/missions.ts';
import { MISSIONS } from '../../../../supabase/functions/_shared/war/missions.ts';
import { createMissionStore, missionsHtml } from '../../../../shared/missions-ui.js';
import { enterLandscape, type BuyCharacterResult, type SoundModule } from '../net/world.ts';
import { MAP_ART, faceUrl, fullUrl, mountArt, preload, preloadWar, propUrl, watchEmojiArt } from '../assets.ts';
import { MapView } from './mapview.ts';
import { BattlePlay, TERRAIN_NAME } from './battle.ts';
import { ActionPlay } from './action.ts';
import { createPvp, type PvpMapHooks } from './pvp.ts';
import { REJOIN_MS } from '../net/rejoin.ts';
import { cutText, feedLine, openRecruit, renderMapInfo, seasonText } from './mapinfo.ts';
import { DRILLS, DRILL_LABEL, drillOf, drillScene, drillSeed, type Drill } from './drills.ts';

export interface AppOpts {
  api: WarApi;
  info: WarInfo;
  local: boolean;
  /** 테스트 모드 연습 화면 ('battle' | 'fort' | 'train' | 'fortdef' | 'traindef' | 'map') */
  tryScene: string | null;
  trySeed: number | null;
  loadSound: () => Promise<SoundModule>;
  openRanking: () => Promise<boolean>;
  /** 1:1 대전에서 쓰는 나 (로그인 사용자 · 테스트 모드는 탭마다 임시) */
  me: { id: string; name: string };
  /** 주소의 ?room= (초대 링크로 들어옴) */
  roomCode: string | null;
  /** 오늘의 미션 (받지 못했으면 null → 처음 화면 미션 버튼을 숨긴다) */
  missions: MissionView | null;
}

type Screen = 'title' | 'side' | 'pvp' | 'map' | 'battle' | 'action';
const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const esc = (s: string) => s.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
const DIFF_NAME: Record<Difficulty, string> = { easy: '쉬움', normal: '보통', hard: '어려움' };
const DIFFS: Difficulty[] = ['easy', 'normal', 'hard'];
const SEASON = ['봄', '여름', '가을', '겨울'];
const NAME: Record<string, string> = {
  rat: '쥐', ox: '소', tiger: '호랑이', rabbit: '토끼', dragon: '용', snake: '뱀', horse: '말', sheep: '양', monkey: '원숭이', rooster: '닭', dog: '개', pig: '돼지', cat: '고양이',
};
const forceText = (f: { inf: number; cav: number; art: number }) => `🔫${f.inf} 🐎${f.cav} 💣${f.art}`;
const turnText = (t: number) => `${Math.min(t, MAP.turns)}/${MAP.turns}턴 · ${Math.ceil(t / 4)}년 ${SEASON[(t - 1) % 4]}`;
const store = {
  get(k: string) { try { return localStorage.getItem(k); } catch { return null; } },
  set(k: string, v: string) { try { localStorage.setItem(k, v); } catch { /* 저장 못 함 */ } },
};

interface Game {
  g: Solo;
  run: string;
  general: string;
  setup: SoloSetup;
  logIdx: number;
}

export function startApp(opts: AppOpts) {
  const { api } = opts;
  let info = opts.info;
  let screen: Screen = 'title';

  // ---------- 소리 · 진동 ----------
  let snd: SoundModule | null = null;
  const sfx = (name: string, o?: { volume?: number; rate?: number; delay?: number }) => { try { snd?.play(name, o); } catch { /* 소리 없어도 계속 */ } };
  let bgmScene = 'main';
  const bgm = (scene: string) => { if (scene === bgmScene && snd) return; bgmScene = scene; try { snd?.playBgm('war', scene); } catch { /* 배경음 없어도 계속 */ } };
  opts.loadSound().then(m => { snd = m; try { m.playBgm('war', bgmScene); } catch { /* 그대로 */ } }).catch(() => {});
  const openSound = (onClose?: () => void) => { try { snd ? snd.openSoundSettings(onClose) : onClose?.(); } catch { onClose?.(); } };
  const vibe = (p: number | number[]) => { try { navigator.vibrate?.(p); } catch { /* 막힌 기기 */ } };

  // ---------- 공통 ----------
  let toastH = 0;
  function toast(msg: string, ms = 2400) {
    const t = $('toast');
    t.textContent = msg;
    t.classList.add('on');
    clearTimeout(toastH);
    toastH = window.setTimeout(() => t.classList.remove('on'), ms);
  }
  function openPop(html: string, cls = ''): HTMLElement {
    const pop = $('pop');
    pop.className = `panel pop ${cls}`;
    pop.innerHTML = html;
    $('overlay').classList.remove('hidden');
    return pop;
  }
  const closePop = () => { $('overlay').classList.add('hidden'); $('overlay').querySelector('.cheer')?.remove(); };
  const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
  /** 색종이: 팝업 위로 떨어지고 스스로 사라진다 */
  function cheer(n = 44) {
    if (calm()) return;
    const ov = $('overlay');
    ov.querySelector('.cheer')?.remove();
    const box = document.createElement('div');
    box.className = 'cheer';
    const cols = ['var(--primary)', 'var(--pink)', 'var(--team-a)', 'var(--win)', 'var(--white)'];
    for (let i = 0; i < n; i++) {
      const el = document.createElement('i');
      el.style.cssText = `left:${(Math.random() * 100).toFixed(1)}%;background:${cols[i % cols.length]};animation-delay:${(0.1 + Math.random() * 0.9).toFixed(2)}s;animation-duration:${(1.6 + Math.random() * 1.2).toFixed(2)}s`;
      box.append(el);
    }
    ov.append(box);
    setTimeout(() => box.remove(), 4200);
  }
  /** 팝업 안 [data-n] 숫자가 0에서 올라간다 */
  function countUp(root: HTMLElement) {
    if (calm()) return;
    root.querySelectorAll<HTMLElement>('[data-n]').forEach((el, i) => {
      const end = Number(el.dataset.n);
      if (!Number.isFinite(end) || end <= 0) return;
      const t0 = performance.now() + 250 + i * 120;
      el.textContent = '0';
      const step = (t: number) => {
        if (!el.isConnected) return;
        const k = Math.min(1, Math.max(0, (t - t0) / 600));
        el.textContent = String(Math.round(end * (1 - (1 - k) ** 3)));
        if (k < 1) requestAnimationFrame(step);
      };
      requestAnimationFrame(step);
    });
  }
  const popOpen = () => !$('overlay').classList.contains('hidden');
  $('overlay').addEventListener('click', e => {
    if (e.target === $('overlay') && $('pop').classList.contains('dismiss')) closePop();
  });
  const onBtn = (pop: HTMLElement, id: string, fn: () => void) => pop.querySelector(`#${id}`)?.addEventListener('click', () => { sfx('click'); fn(); });

  function show(s: Screen) {
    screen = s;
    for (const id of ['title', 'side', 'pvp', 'map', 'battle', 'action'] as const) $(id).classList.toggle('hidden', id !== s);
    // 지도는 보일 때만 그린다 (전투 · 액션 화면 뒤에서 매 프레임 그리지 않게). 1:1 의 지도는 pvp.ts 가 같은 식으로 켜고 끈다
    mapView?.setActive(s === 'map');
    document.body.classList.toggle('in-game', s !== 'title' && s !== 'side' && s !== 'pvp');
    bgm(s === 'battle' || s === 'action' ? 'boss' : 'main');
  }
  const starHtml = (have: Difficulty[], fresh: Difficulty | null = null) =>
    DIFFS.map(d => `<i class="st${have.includes(d) ? ' on' : ''}${d === fresh ? ' new' : ''}" title="${DIFF_NAME[d]}">★</i>`).join('');

  // ---------- 고양이 ----------
  let catOwned = false;
  let catProg: { have: number; need: number } | null = null;
  const refreshCat = async () => {
    const [o, p] = await Promise.all([api.ownedCat().catch(() => null), api.catProgress().catch(() => null)]);
    if (o != null) catOwned = o;
    catProg = p;
  };
  void refreshCat().then(() => { if (screen === 'side') renderSide(); });

  // ---------- 오늘의 미션 (처음 화면 버튼 → 카드 창 · 결과 창 카드 · 판 중 알림) ----------
  const misText = (m: MissionRow) => rowText(MISSIONS, m);
  const mis = createMissionStore({
    fetch: () => api.missions(),
    empty: day => missionView(MISSIONS, day, {}, [], false, 0, 0, []),
    onUpdate: () => { if (screen === 'title') renderMisBtn(); },
  });
  mis.set(opts.missions);
  /** 서버가 돌려준 이 판의 미션 → 보관하고 결과 창 카드 HTML (없으면 '') */
  function missionCard(v: MissionView | null | undefined): string {
    if (!v) return '';
    mis.set(v);
    if (v.gained > 0) sfx('coin', { delay: 300 });
    return missionsHtml(v, misText, { compact: true });
  }
  function renderMisBtn() {
    const v = mis.today();
    $('misBtn').classList.toggle('hidden', !v);
    if (v) $('misNote').textContent = v.bonus ? '✅' : `${v.list.filter(m => m.done).length}/3`;
  }
  function openMissions() {
    const v = mis.today();
    if (!v) return;
    const pop = openPop(`${missionsHtml({ ...v, gained: 0, newly: [] }, misText)}
      <div class="popbtns"><button class="btn primary" id="misClose">닫기</button></div>`, 'dismiss misPop');
    onBtn(pop, 'misClose', closePop);
  }
  /** 판 중 알림: 판을 시작할 때의 오늘 진행 + 지금까지 전투 · 지역 (끝낸 판 · 승리 · 턴은 결과 창에서) */
  let watch: ReturnType<typeof createMissionWatch<string>> | null = null;
  function watchStart() {
    const v = mis.view;
    watch = createMissionWatch(MISSIONS, v && v.day === kstDay(Date.now()) ? v : null, m => toast(`🎯 미션 달성! ${misText(m)}`, 2600));
  }
  function watchGame(g: Solo) {
    const s = g.s;
    watch?.update({ battles: g.played + g.auto, regions: s.owner.filter(o => o === g.human).length });
  }

  // ---------- 처음 ----------
  mountArt();
  watchEmojiArt();
  // 지도 바탕 그림은 커서(1440×810) 첫 지도에서 늦게 뜬다 → 제목 화면에서 미리 받기
  if (MAP_ART) preload([propUrl(MAP_ART), propUrl('token')]);
  function renderTitle() {
    renderMisBtn();
    $('tCoins').textContent = `🪙 ${info.siaCoins.toLocaleString('ko-KR')}`;
    $('tStars').innerHTML = `<span class="stars" style="font-size:16px;letter-spacing:1px">${starHtml(info.stars)}</span>`;
    $('tBlue').setAttribute('src', fullUrl('tiger'));
    $('tRed').setAttribute('src', fullUrl('horse'));
    const sv = info.saved;
    $('resumeBtn').classList.toggle('hidden', !sv);
    if (sv) $('resumeNote').textContent = `${SIDE_NAME[sv.side]} · ${DIFF_NAME[sv.difficulty]}`;
    renderRejoin();
    const pend = api.pendingCount();
    $('pendingNote').textContent = pend ? `아직 못 보낸 기록 ${pend}개 — 다음에 다시 보낼게요` : '';
    $('pendingNote').classList.toggle('hidden', !pend);
  }
  /** 1:1 대전 중에 새로고침 · 닫았다 2분 안에 돌아왔다: '⚔️ 대전으로 돌아가기' (남은 초) */
  function renderRejoin() {
    const m = pvp.savedMatch();
    $('rejoinBtn').classList.toggle('hidden', !m);
    if (!m) return;
    const opp = m.start.players.find(p => p.id !== opts.me.id);
    const left = Math.max(0, Math.ceil((m.at + REJOIN_MS - Date.now()) / 1000));
    $('rejoinNote').textContent = `vs ${opp?.name ?? ''} · ${left}초 안에`;
  }
  setInterval(() => { if (screen === 'title') renderRejoin(); }, 1000);
  $('rejoinBtn').addEventListener('click', () => {
    sfx('click');
    const m = pvp.savedMatch();
    if (!m) { renderRejoin(); toast('대전이 이미 끝났어요'); return; }
    enterLandscape();
    void pvp.rejoin(m);
  });
  $('soloBtn').addEventListener('click', () => { sfx('click'); openSide(); });
  $('resumeBtn').addEventListener('click', () => { sfx('click'); enterLandscape(); void resume(); });
  $('pvpBtn').addEventListener('click', () => { sfx('click'); enterLandscape(); void pvp.open(); });
  $('rankBtn').addEventListener('click', () => { sfx('click'); void openRank(); });
  $('helpBtn').addEventListener('click', () => { sfx('click'); openHelp(); });
  $('drillBtn').addEventListener('click', () => { sfx('click'); openDrills(); });
  $('misBtn').addEventListener('click', () => { sfx('click'); openMissions(); });
  $('tSound').addEventListener('click', () => openSound());

  async function openRank() {
    if (await opts.openRanking()) return;
    const pop = openPop(`<h2>🏆 내 기록</h2>
      <p>별 <span class="stars">${starHtml(info.stars)}</span></p>
      <p>혼자 하기 승리 ${info.soloWins}번 · 어려움 최단 ${info.hardBest ? `${info.hardBest}턴` : '—'}</p>
      <p class="hint">랭킹은 로그인하면 볼 수 있어요 (1:1 대전 승수 · 어려움 최단 턴)</p>
      <div class="popbtns"><button class="btn" id="popClose">닫기</button></div>`, 'dismiss');
    onBtn(pop, 'popClose', closePop);
  }
  function openHelp() {
    const pop = openPop(`<h2>📖 하는 법</h2>
      <ol class="howto">
        <li><b>지도</b>: 내 부대를 누르고, 빛나는 이웃 지역을 눌러 옮겨요. 철도(갈색 선)는 두 칸까지.</li>
        <li>적 부대가 있는 곳에 들어가면 <b>전투</b>, 적 요새 🏰 에 들어가면 <b>요새 공격</b>!</li>
        <li>철도역 🚉 마다 차례마다 보급 열차가 돈 💰 ${MAP.moneyPerStation}을 실어 와요. <b>🎖️ 모병</b>으로 수도나 수도와 이어진 철도역에서 병사를 사요 (보병 2명 ${BUY[0].cost} · 기병 ${BUY[1].cost} · 포병 ${BUY[2].cost} · 새 부대 ${BUY[3].cost}).</li>
        <li><b>북쪽 산길</b>: 맨 위 줄(설원 · 고원)은 철도가 없는 느린 길이에요. 가운데가 막히면 돌아가는 길! ⛏️ <b>북쪽 광산</b>을 가지면 보급 때 💰+${MAP.mineMoney}.</li>
        <li>적 열차 길(철도) 위나 바로 옆에 내 부대가 있으면 <b>열차 습격</b>! 지도 위 안내 줄에 다음 적 열차가 나와요.</li>
        <li><b>계절</b>: 한 턴이 한 계절. 🌸 봄엔 강 다리가 약하고, 🍂 가을엔 수확 💰+${MAP.harvest}, ❄️ 겨울엔 산(고개 · 고원 · 광산) · 철도 두 칸 이동을 못 해요.</li>
        <li><b>보급선</b>: 수도에서 내 땅으로 이어지지 않은 부대(⚠️)는 모병을 못 받고 겨울마다 병사를 잃어요.</li>
        <li><b>배</b> ⛵: 바닷가 부대를 고르면 다른 바닷가가 파랗게 빛나요. 배를 타면 다음 내 차례 처음에 내려요 (적이 있으면 상륙 전투).</li>
        <li><b>요새 공격</b>: 점프로 통을 넘고, 엎드려 총알을 피하고, 주먹으로 개를 물리치며 깃발까지! <b>열차 습격</b>: 나란히 달리다 사다리에 맞춰 점프, 지붕을 넘어 기관차까지.</li>
        <li><b>지키기</b>: 적이 내 요새를 치거나 내 열차를 습격하면 30초 동안 막아요. 요새는 사다리 꼭대기에 온 적(<b>!</b>)을 주먹으로, 적이 몰린 사다리엔 [🛢️ 통]을 굴리고, 빨간 표시가 뜨면 비키거나 엎드려요. 열차는 올라오는 적을 주먹으로 떨어뜨리고, 기관차에 한 명도 닿지 않게!</li>
        <li><b>전투</b>: 직접 조종해요 — 보병 · 기병 · 포병 중 하나를 골라 움직여요. 보병은 멈춰서 쏘고, 기병은 돌진, 포병은 각도를 맞춰 발사!</li>
        <li>전장은 <b>4줄</b>이에요. ▲▼로 보병 · 기병을 한 줄씩 옮기고, 포병은 🎯 포탄이 떨어질 줄을 골라요 (그 줄 100% · 옆 줄 40%). 적 보병이 없는 줄로 기병이 달리면 적 포까지 닿아요.</li>
        <li>보병은 <b>모여</b>(명중 +25%, 포탄에 약함) · <b>흩어져</b>(포탄 피해 −50%, 명중 −15%), <b>일제 사격</b>(장전된 보병이 모두 쏨, 명중 +20%, 다음 장전 1.5배).</li>
        <li>[🤖 자동]을 켜면 부관이 대신 싸워요. 다만 <b>자동 전투 중에는 사격·장전 속도가 줄어들어요 (90%)</b>.</li>
        <li>진영 특성: 청군은 포 장전이 15% 빠르고 기병 돌진이 10% 느려요. 홍군은 기병 돌진이 10% 빨라요.</li>
        <li>적 수도 👑 를 차지하거나 적을 모두 없애면 승리. ${MAP.turns}턴이 지나면 지역(${REGIONS.length}곳 중)이 많은 쪽이 이겨요.</li>
        <li><b>연습</b>: 처음 화면의 [🥋 연습]에서 전투 · 요새 · 열차 장면을 몇 번이든 해 볼 수 있어요. 기록되지 않아요.</li>
      </ol>
      <div class="popbtns">${screen === 'title' ? '<button class="btn" id="helpDrill">🥋 연습해 보기</button>' : ''}<button class="btn primary" id="popClose">알겠어요</button></div>`, 'dismiss');
    onBtn(pop, 'popClose', closePop);
    onBtn(pop, 'helpDrill', () => { closePop(); openDrills(); });
  }

  // ---------- 진영 고르기 ----------
  let pickSide: Side = (Number(store.get('siawar:side')) === 1 ? 1 : 0) as Side;
  let pickDiff: Difficulty = (DIFFS.includes(store.get('siawar:diff') as Difficulty) ? store.get('siawar:diff') : 'normal') as Difficulty;
  let pickGen = info.general;
  const genOk = (id: string) => (id === 'cat' ? catOwned : (SIDE_ZODIAC[pickSide] as readonly string[]).includes(id));
  function openSide() {
    show('side');
    renderSide();
    void refreshCat().then(() => { if (screen === 'side') renderSide(); });
  }
  $('sideBack').addEventListener('click', () => { sfx('click'); show('title'); renderTitle(); });
  // 진영 특성 (지도)
  $('trait0').textContent = `🏭 산업: 보급 때 철도역 · 광산마다 💰+${FACTION_MAP.stationBonus[0]}`;
  $('trait1').textContent = `🐎 기마: 처음 부대마다 기병 +${FACTION_MAP.startCav[1]}${FACTION_MAP.supplyCut[1] ? ` · 보급 💰−${FACTION_MAP.supplyCut[1]}` : ''}`;
  for (const s of [0, 1] as Side[]) {
    $(`faces${s}`).innerHTML = SIDE_ZODIAC[s].map(id => `<img src="${faceUrl(id)}" alt="" />`).join('');
    $(`side${s}`).addEventListener('click', () => { sfx('click'); pickSide = s; renderSide(); });
  }
  function renderSide() {
    $('sCoins').textContent = `🪙 ${info.siaCoins.toLocaleString('ko-KR')}`;
    for (const s of [0, 1]) $(`side${s}`).classList.toggle('sel', s === pickSide);
    if (pickGen !== 'cat' && !genOk(pickGen)) pickGen = SIDE_ZODIAC[pickSide][0];
    if (pickGen === 'cat' && !catOwned) pickGen = SIDE_ZODIAC[pickSide][0];
    const diffs = $('diffs');
    diffs.innerHTML = DIFFS.map(d => `<button type="button" data-d="${d}" class="${d === pickDiff ? 'sel' : ''}">${DIFF_NAME[d]}<small>${info.stars.includes(d) ? '★ 이김' : '☆'}</small></button>`).join('');
    diffs.querySelectorAll<HTMLButtonElement>('button').forEach(b => b.addEventListener('click', () => { sfx('click'); pickDiff = b.dataset.d as Difficulty; renderSide(); }));
    const gens = $('gens');
    gens.innerHTML = [...SIDE_ZODIAC[pickSide], 'cat']
      .map(id => `<button type="button" class="gen${id === pickGen ? ' sel' : ''}${genOk(id) ? '' : ' locked'}" data-g="${id}" aria-label="${NAME[id]}"><img src="${faceUrl(id)}" alt="" />${genOk(id) ? '' : '<i class="lock">🔒</i>'}</button>`)
      .join('');
    gens.querySelectorAll<HTMLButtonElement>('button').forEach(b => b.addEventListener('click', () => {
      sfx('click');
      const id = b.dataset.g!;
      if (id === 'cat' && !catOwned) { focusCat = true; renderSide(); return; }
      focusCat = false;
      pickGen = id;
      renderSide();
    }));
    const gi = $('genInfo');
    if (focusCat && !catOwned) {
      const p = catProg;
      const can = !p || p.have >= p.need;
      gi.innerHTML = `🐱 고양이 장군 — 해피코인 80개 ${p ? `(조건: 혼자 하기 + 1:1 대전 ${p.need}승, 지금 ${p.have}승)` : ''}<br/>
        <button class="btn small" id="buyCat" type="button" ${can ? '' : 'disabled'}>🪙 80개로 열기</button>`;
      gi.querySelector('#buyCat')?.addEventListener('click', () => void buyCat());
    } else gi.textContent = `장군: ${NAME[pickGen] ?? pickGen} · ${SIDE_NAME[pickSide]} ${DIFF_NAME[pickDiff]}${info.saved ? ' (저장한 판은 새 판으로 바뀌어요)' : ''}`;
  }
  let focusCat = false;
  async function buyCat() {
    let r: BuyCharacterResult;
    try { r = await api.buyCat(); } catch { toast('연결을 확인해 주세요'); return; }
    if (r.ok) {
      catOwned = true;
      if (r.siaCoins != null) info.siaCoins = r.siaCoins;
      pickGen = 'cat';
      focusCat = false;
      sfx('coin');
      toast('🐱 고양이 장군이 왔어요!');
    } else toast(r.reason === 'coin' ? '해피코인이 모자라요' : r.reason === 'condition' ? `${r.need ?? 3}번 이기면 살 수 있어요` : r.reason === 'owned' ? '이미 있어요' : '살 수 없어요');
    renderSide();
  }
  let starting = false;
  $('goBtn').addEventListener('click', () => {
    if (starting) return;
    sfx('click');
    enterLandscape();
    starting = true;
    store.set('siawar:side', String(pickSide));
    store.set('siawar:diff', pickDiff);
    // 서버 답이 늦으면 (0.6초 넘게) 기다리는 중임을 알린다
    let waited = false;
    const slow = window.setTimeout(() => { waited = true; toast('⏳ 전장을 준비하는 중…', 20_000); }, 600);
    const waitOff = () => { clearTimeout(slow); if (waited) $('toast').classList.remove('on'); };
    api.start(pickDiff, pickSide, pickGen)
      .finally(waitOff)
      .then(st => {
        info.saved = null;
        info.general = pickGen;
        newGame({ seed: st.seed, difficulty: pickDiff, side: pickSide }, st.run, pickGen, []);
      })
      .catch(e => toast(e instanceof ApiError ? (e.message === 'locked character' ? '아직 열지 않은 장군이에요' : e.message === 'wrong side' ? '그 진영의 장군이 아니에요' : '시작할 수 없어요') : '연결을 확인해 주세요'))
      .finally(() => { starting = false; });
  });

  // ---------- 판 ----------
  let game: Game | null = null;
  let mapView: MapView | null = null;
  let battle: BattlePlay | null = null;
  let action: ActionPlay | null = null;
  let busy = false;

  function newGame(setup: SoloSetup, run: string, general: string, acts: SoloAct[]): boolean {
    let g: Solo;
    try {
      g = new Solo(setup);
      for (const a of acts) g.act(a);
    } catch {
      return false;
    }
    game = { g, run, general, setup, logIdx: g.s.log.length };
    watchStart();
    const me = setup.side;
    preloadWar([general, ...SIDE_ZODIAC[1 - me], ...SIDE_ZODIAC[me]]);
    mapView?.dispose();
    mapView = new MapView(g.s, me, general, {
      onSelect: renderPanel,
      move: (army, to) => { if (!askAttack(army, to)) doAct(['m', army, to]); },
      ship: (army, to) => { if (doAct(['h', army, to])) toast(`⛵ 배를 탔어요 — 다음 내 차례 처음에 ${REGIONS[to].name}에 내려요`, 2600); },
      hint: msg => toast(msg, 1800),
      sfx: n => sfx(n),
    });
    $('mBlue').classList.toggle('me', me === 0);
    $('mRed').classList.toggle('me', me === 1);
    $('mFeed').textContent = '';
    show('map');
    mapBanner(`${SIDE_NAME[me]} 출전! ${DIFF_NAME[setup.difficulty]}`);
    sfx('turn');
    setTimeout(proceed, 900);
    renderMapHud();
    return true;
  }

  let resuming = false;
  async function resume() {
    if (resuming) return;
    resuming = true;
    // 서버에 맡긴 가장 최근 기록 (war_load). 못 읽으면 처음 받은 것으로
    const got = await api.load().catch(() => undefined);
    const sv = got === undefined ? info.saved : got;
    resuming = false;
    if (!sv) { info.saved = null; renderTitle(); toast('이어 할 판이 없어요'); return; }
    // 다른 규칙 판본으로 저장한 판: 다시 돌리면 오류 없이 다른 판(이긴 전투가 진 전투로)이 될 수 있다 → 이어 하지 않는다.
    // 다만 아직 받아 주는 판본(WAR_RULES_OK, 규칙 6 = 예전 AI)은 그 판본 그대로 이어 간다 (저장 · 끝 기록도 그 판본으로)
    if (!WAR_RULES_OK.includes(sv.rules)) {
      toast('게임 규칙이 바뀌어 저장한 판을 이어 할 수 없어요 — 새로 시작해 주세요', 3500);
      info.saved = null;
      renderTitle();
      return;
    }
    if (!newGame({ seed: sv.seed, difficulty: sv.difficulty, side: sv.side, rules: sv.rules }, sv.run, sv.general, sv.acts)) {
      toast('저장한 판을 이어 하지 못했어요 (게임이 새 판본으로 바뀌었을 수 있어요) — 새로 시작해 주세요', 3500);
      info.saved = null;
      renderTitle();
    }
  }

  let bannerH = 0;
  function mapBanner(t: string, ms = 1300) {
    const el = $('mBanner');
    el.textContent = t;
    el.className = 'banner on small';
    clearTimeout(bannerH);
    bannerH = window.setTimeout(() => (el.className = 'banner'), ms);
  }

  function renderMapHud() {
    if (!game) return;
    const s = game.g.s;
    $('mTurn').textContent = turnText(s.turn);
    $('mBlue').textContent = `청군 💰${s.money[0]} · 🚩${regionCount(s, 0)}`;
    $('mRed').textContent = `홍군 💰${s.money[1]} · 🚩${regionCount(s, 1)}`;
    const myOrders = s.pending.k === 'orders' && s.pending.side === game.setup.side;
    const end = $<HTMLButtonElement>('endBtn');
    end.disabled = !myOrders || busy;
    const left = s.armies.filter(a => a.side === game!.setup.side && !a.moved).length;
    end.classList.toggle('glow', myOrders && left === 0);
    renderMapInfo(s, game.setup.side, myOrders && !busy);
    $('mHint').textContent = myOrders && !mapView?.sel ? (left ? '내 부대를 눌러 고르세요' : '모두 움직였어요 — 턴 끝 ▶') : '';
  }

  function renderPanel(a: Army | null) {
    const p = $('mPanel');
    if (!a || !game) { p.classList.add('hidden'); renderMapHud(); return; }
    p.classList.remove('hidden');
    p.classList.toggle('s1', a.side === 1);
    $<HTMLImageElement>('mPanelImg').src = faceUrl(game.general);
    $('mPanelName').textContent = `${REGIONS[a.region].name} 부대${a.moved ? ' 💤' : ''}`;
    $('mPanelForce').textContent = forceText(a) + cutText(game.g.s, a);
    const others = game.g.s.armies.filter(x => x.side === a.side && x.region === a.region && x.id !== a.id);
    $('mMerge').classList.toggle('hidden', !others.length);
    $('mSplit').classList.toggle('hidden', total(a) < 2);
    $('mHint').textContent = '';
  }
  $('mClose').addEventListener('click', () => { sfx('click'); mapView?.select(null); });
  $('mMerge').addEventListener('click', () => {
    if (pvpMap) { pvpMap.merge(); return; }
    if (!game || mapView?.sel == null) return;
    const a = game.g.s.armies.find(x => x.id === mapView!.sel)!;
    const b = game.g.s.armies.find(x => x.side === a.side && x.region === a.region && x.id !== a.id);
    if (b) { sfx('coin'); doAct(['g', a.id, b.id]); }
  });
  $('mSplit').addEventListener('click', () => { sfx('click'); if (pvpMap) { pvpMap.split(); return; } if (game && mapView?.sel != null) openSplit(mapView.sel); });
  $('endBtn').addEventListener('click', () => {
    if (pvpMap) { sfx('click'); pvpMap.end(); return; }
    if (!game || busy) return;
    sfx('click');
    mapView?.select(null);
    doAct(['e']);
  });
  $('mMenu').addEventListener('click', () => { sfx('click'); if (pvpMap) pvpMap.menu(); else openMapMenu(); });
  $('mBuy').addEventListener('click', () => {
    sfx('click');
    if (pvpMap) { pvpMap.recruit(); return; }
    if (!game || busy) return;
    const gm = game;
    const sel = mapView?.sel == null ? null : gm.g.s.armies.find(x => x.id === mapView!.sel)?.region ?? null;
    openRecruit({ openPop, closePop, onBtn, toast, sfx }, () => gm.g.s, gm.setup.side, (region, kind) => game === gm && doAct(['p', region, kind]), sel);
  });
  $('mClose').addEventListener('click', () => { if (pvpMap) pvpGame()?.deselect(); });

  function openSplit(id: number) {
    const a = game!.g.s.armies.find(x => x.id === id);
    if (!a) return;
    const f = { inf: Math.floor(a.inf / 2), cav: Math.floor(a.cav / 2), art: Math.floor(a.art / 2) };
    if (total(f) === 0) f.inf = Math.min(1, a.inf) || 0;
    const pop = openPop(`<h2>부대 나누기</h2><p class="hint">떼어 낼 병력을 정하세요 (새 부대는 같은 지역에)</p><div class="split" id="spl"></div>
      <div class="popbtns"><button class="btn" id="spNo">그만두기</button><button class="btn primary" id="spOk">나누기</button></div>`, 'dismiss');
    const rows: [keyof typeof f, string][] = [['inf', '🔫 보병'], ['cav', '🐎 기병'], ['art', '💣 포병']];
    const draw = () => {
      pop.querySelector('#spl')!.innerHTML = rows
        .map(([k, n]) => `<div class="srow"><span>${n}</span><button type="button" data-k="${k}" data-d="-1">−</button><b>${f[k]} / ${a[k]}</b><button type="button" data-k="${k}" data-d="1">+</button></div>`)
        .join('');
      pop.querySelectorAll<HTMLButtonElement>('#spl button').forEach(b => b.addEventListener('click', () => {
        const k = b.dataset.k as keyof typeof f;
        f[k] = Math.max(0, Math.min(a[k], f[k] + Number(b.dataset.d)));
        sfx('tick');
        draw();
      }));
      const ok = total(f) > 0 && total(f) < total(a);
      (pop.querySelector('#spOk') as HTMLButtonElement).disabled = !ok;
    };
    draw();
    onBtn(pop, 'spNo', closePop);
    onBtn(pop, 'spOk', () => {
      if (game!.g.s.armies.filter(x => x.side === a.side).length >= MAP.maxArmies) { toast(`부대는 ${MAP.maxArmies}개까지예요`); return; }
      closePop();
      doAct(['s', a.id, f.inf, f.cav, f.art]);
    });
  }

  function openMapMenu() {
    const pop = openPop(`<h2>메뉴</h2>
      <div class="popbtns" style="flex-direction:column">
        <button class="btn primary" id="mmBack">계속하기</button>
        <button class="btn" id="mmSound">⚙️ 소리 설정</button>
        <button class="btn" id="mmHelp">📖 하는 법</button>
        <button class="btn" id="mmSave">💾 저장하고 나가기</button>
        <button class="btn" id="mmResign">🏳️ 항복</button>
      </div>`, 'dismiss');
    onBtn(pop, 'mmBack', closePop);
    onBtn(pop, 'mmSound', () => { closePop(); openSound(); });
    onBtn(pop, 'mmHelp', openHelp);
    onBtn(pop, 'mmSave', () => void saveAndExit());
    onBtn(pop, 'mmResign', () => {
      const p2 = openPop(`<h2>항복할까요?</h2><p>이 판은 진 것으로 기록돼요 (해피코인 1개는 받아요).</p>
        <div class="popbtns"><button class="btn" id="rsNo">아니요</button><button class="btn primary" id="rsYes">항복</button></div>`, 'dismiss');
      onBtn(p2, 'rsNo', closePop);
      onBtn(p2, 'rsYes', () => { closePop(); doAct(['q']); });
    });
  }

  async function saveAndExit() {
    if (!game) return;
    closePop();
    const gm = game;
    const ok = await api.save(gm.run, gm.g.acts, gm.setup.rules);
    toast(ok ? '저장했어요 — 처음 화면에서 이어할 수 있어요' : '저장하지 못했어요 (마지막으로 저장한 턴부터 이어져요)');
    info.saved = { run: gm.run, difficulty: gm.setup.difficulty, side: gm.setup.side, general: gm.general, seed: gm.setup.seed, acts: [...gm.g.acts], savedAt: null, rules: gm.setup.rules ?? WAR_RULES };
    leaveGame();
  }

  function leaveGame() {
    $('mCoach').classList.add('hidden');
    mapView?.dispose();
    mapView = null;
    lastSeasonTurn = 0;
    battle?.dispose();
    battle = null;
    action?.dispose();
    action = null;
    game = null;
    show('title');
    renderTitle();
  }

  /** 사람의 결정 하나 → 규칙에 넣고 다음으로 (false = 할 수 없음) */
  function doAct(a: SoloAct): boolean {
    if (!game || drill) return false;
    const g = game.g;
    try {
      g.act(a);
    } catch {
      toast('그렇게 할 수 없어요');
      return false;
    }
    // 턴 끝 · 막기 뒤에 저장 (막기를 다시 하려고 나갔다 들어오지 못하게)
    if (a[0] === 'e' || a[0] === 'd') void api.save(game.run, g.acts, game.setup.rules);
    if (a[0] === 'm') sfx('step');
    if (!g.over) watchGame(g);
    proceed();
    return true;
  }
  function drainFeed(): { enemyMoved: boolean; myTurn: number | null } {
    const gm = game!;
    const log = gm.g.s.log;
    const feed = $('mFeed');
    let enemyMoved = false;
    let myTurn: number | null = null;
    for (; gm.logIdx < log.length; gm.logIdx++) {
      const e = log[gm.logIdx];
      if (e.k === 'turn') {
        if (e.side === gm.setup.side) myTurn = e.turn;
        else enemyMoved = true;
      }
      if (e.k === 'move' && e.side !== gm.setup.side) enemyMoved = true;
      if (e.k === 'capture' && e.side === gm.setup.side) sfx('goal', { volume: 0.6 });
      if (e.k === 'capture') mapView?.flashRegion(e.region, e.side);
      const line = feedLine(e);
      if (!line) continue;
      const div = document.createElement('div');
      div.className = `s${line[1]}`;
      div.textContent = line[0];
      feed.append(div);
      while (feed.children.length > 4) feed.firstElementChild!.remove();
      setTimeout(() => div.remove(), 6000);
    }
    return { enemyMoved, myTurn };
  }

  /** 지금 기다리는 결정에 맞는 화면 · 팝업 */
  function proceed() {
    if (!game) return;
    const gm = game;
    const g = gm.g;
    if (screen === 'battle' || screen === 'action') show('map');
    mapView?.setState(g.s);
    const { enemyMoved, myTurn } = drainFeed();
    renderMapHud();
    if (enemyMoved && screen === 'map') {
      // AI 차례가 지나갔다: 부대가 움직이는 걸 잠깐 보여 준다
      busy = true;
      if (mapView) mapView.locked = true;
      mapBanner(`${SIDE_NAME[g.enemy]} 차례…`, 1800);
      sfx('turn', { volume: 0.5 });
      renderMapHud();
      setTimeout(() => {
        if (game !== gm) return;
        busy = false;
        if (mapView) mapView.locked = false;
        next(myTurn);
      }, 2000);
      return;
    }
    next(myTurn);
  }

  let lastSeasonTurn = 0;
  function next(myTurn: number | null) {
    if (!game) return;
    const gm = game;
    const g = gm.g;
    renderMapHud();
    if (g.over) { void finishGame(); return; }
    const w = g.waiting;
    if (!w) return;
    if (screen !== 'map') show('map');
    if (w.k === 'orders') {
      if (myTurn !== null) {
        mapBanner(`내 차례 · ${turnText(myTurn)}`);
        sfx('turn');
        // 계절이 바뀐 첫 차례: 이번 계절 안내
        if (myTurn !== lastSeasonTurn) { lastSeasonTurn = myTurn; toast(seasonText(myTurn), 2600); }
      }
      mapCoach();
      return;
    }
    if (w.k === 'battle') return askBattle();
    if ((w.k === 'fort' || w.k === 'train') && g.defending) return askDefend();
    if (w.k === 'fort') {
      const pop = openPop(`<h2>🏰 요새 공격!</h2><p><b>${REGIONS[w.region].name}</b> 요새에 들어가요.${REGIONS[w.region].capital !== undefined ? ' <b>적 수도</b>라서 어려워요!' : ''}</p>
        <p class="hint">병사 한 명으로 ${Math.round(actionLimit(g.actionConfig()) / TPS)}초 안에 깃발까지 달려요. 실패하면 보병 ${MAP.fortFailInf}명을 잃고 돌아와요.</p>
        <p class="hint">점프로 통을 넘고, 엎드려 총알을 피하고, 주먹으로 개를 물리쳐요!</p>
        <div class="popbtns"><button class="btn primary" id="goFort">공격 시작!</button></div>`);
      onBtn(pop, 'goFort', () => { closePop(); startAction(); });
      return;
    }
    if (w.k === 'raid') {
      const pop = openPop(`<h2>🚂 적 열차!</h2><p>${SIDE_NAME[w.victim]} 보급 열차(💰${w.amount})가 <b>${REGIONS[w.region].name}</b> 가까이 지나가요.</p>
        <p class="hint">습격하면 달리는 열차 사다리에 뛰어올라 지붕을 넘어 기관차까지 가야 해요 (50초). 실패해도 잃는 건 없어요.</p>
        <div class="popbtns"><button class="btn" id="rdNo">보내 주기</button><button class="btn primary" id="rdGo">습격!</button></div>`);
      onBtn(pop, 'rdNo', () => { closePop(); doAct(['r', 0]); });
      onBtn(pop, 'rdGo', () => { closePop(); doAct(['r', 1]); });
      return;
    }
    if (w.k === 'train') startAction();
  }

  /**
   * 이 기기 첫 판의 첫 내 차례: 지도 안내 (부대 누르기 → 노랑 옮기기 · 빨강 전투, 숫자 = 병력, 턴 끝, 목표). 누르면 닫히고 다시 안 뜬다.
   * 처음 온 사람이 지도에서 무엇을 눌러야 하는지 · 무엇을 하면 이기는지 몰라서 (2026-12-10 첫 3분 검토).
   */
  function mapCoach() {
    if (store.get('siawar:mapHint') === '1' || !game) return;
    store.set('siawar:mapHint', '1');
    const el = $('mCoach');
    const foeCap = REGIONS[CAPITAL[game.g.enemy]];
    $('mCoachGoal').textContent = `🏆 목표: 적 수도 👑 ${foeCap.name}를 차지하면 승리! ${MAP.turns}턴이 끝나면 땅 🚩이 많은 쪽이 이겨요.`;
    el.classList.remove('hidden');
    // 안내를 누르거나 지도 어디를 눌러도 닫힌다 (지도 누름은 그대로 부대 고르기로 간다)
    $('map').addEventListener('pointerdown', () => el.classList.add('hidden'), { once: true, capture: true });
  }

  /**
   * 아직 혼자 하기를 이긴 적 없는 사람이 더 많은 적에게 쳐들어가려 하면 한 번 묻는다 (true = 물었음 → 대답을 기다린다).
   * 서툰 사람 봇은 6·3·1 로 6·5·1 을 치면 거의 진다 (보통 AI 5%, 부관 43%) — 처음 온 사람은 말 옆 숫자를 비교하지 않았다.
   */
  function askAttack(army: number, to: number): boolean {
    if (!game || info.soloWins > 0 || info.stars.length > 0) return false;
    const s = game.g.s;
    const a = s.armies.find(x => x.id === army);
    const foes = s.armies.filter(x => x.region === to && x.side !== game!.setup.side);
    if (!a || !foes.length) return false;
    const mine = total(a);
    const theirs = foes.reduce((n, f) => n + total(f), 0);
    const fort = !!REGIONS[to].fort;
    if ((fort ? Math.ceil(theirs * 1.3) : theirs) <= mine) return false;
    const pop = openPop(`<h2>⚔️ 적이 더 강해요</h2><p><b>${REGIONS[to].name}</b> — 나 <b>${mine}</b> : 적 <b>${theirs}</b>${fort ? ' (요새라 적이 30% 더 강해요)' : ''}</p>
      <p class="hint">지면 병력을 잃어요. 부대를 합치거나 🎖️ 모병으로 키운 뒤 싸우면 더 잘 이겨요.</p>
      <div class="popbtns"><button class="btn" id="atNo">그만두기</button><button class="btn primary" id="atGo">그래도 싸우기</button></div>`, 'dismiss');
    onBtn(pop, 'atNo', closePop);
    onBtn(pop, 'atGo', () => { closePop(); if (game) doAct(['m', army, to]); });
    return true;
  }

  /** AI 가 내 요새(수도)를 공격하거나 내 열차를 습격한다: 짧은 안내 → 막기 화면 → 결과 알림 */
  function askDefend() {
    const g = game!.g;
    const p = g.s.pending;
    if (p.k !== 'fort' && p.k !== 'train') return;
    const sec = Math.round(actionLimit(g.actionConfig()) / TPS);
    const pop = p.k === 'fort'
      ? openPop(`<h2>🛡️ 적이 요새를 공격해요!</h2><p><b>${REGIONS[p.region].name}</b>${REGIONS[p.region].capital !== undefined ? ' <b>내 수도</b>' : ''} 성벽을 지켜요.</p>
        <p class="hint">${sec}초 동안 버티면 막아 내요. 사다리 꼭대기에 온 적(<b>!</b>)은 주먹, 적이 몰린 사다리엔 🛢️ 통! 빨간 표시가 뜨면 비키거나 엎드려요.</p>
        <p class="hint">적이 ${DEF.fortdef.need[g.setup.difficulty]}명 넘어오면 요새를 빼앗겨요.${REGIONS[p.region].capital !== undefined ? ' 수도는 사다리가 하나 더 있어요!' : ''}</p>
        <div class="popbtns"><button class="btn primary" id="goDef">지키러 가기!</button></div>`)
      : openPop(`<h2>🛡️ 적이 열차를 습격해요!</h2><p>내 보급 열차(💰${p.amount})가 <b>${REGIONS[p.region].name}</b> 가까이 지나가요. 열차를 지켜요!</p>
        <p class="hint">${sec}초 동안 기관차를 지켜요. 사다리로 올라오는 적을 주먹으로 떨어뜨리고, 객차 사이는 점프, 신호 다리는 엎드려요.</p>
        <p class="hint">적 한 명이라도 기관차에 닿으면 돈을 빼앗겨요.</p>
        <div class="popbtns"><button class="btn primary" id="goDef">지키러 가기!</button></div>`);
    onBtn(pop, 'goDef', () => { closePop(); startAction(); });
  }

  function askBattle() {
    const gm = game!;
    const g = gm.g;
    const p = g.s.pending;
    if (p.k !== 'battle') return;
    // 전투는 고르기 없이 늘 실시간 전투 화면으로 (처음엔 직접 조종 — 안에서 🤖 자동을 켤 수 있다)
    const cfg = g.battleConfig();
    const me = gm.setup.side;
    startBattle(cfg, g.battleAi(), me, gm.general, (_won, log) => doAct(['b', 1, log]));
    $('bTerrain').textContent = `${REGIONS[p.region].name} · ${TERRAIN_NAME[p.terrain as Terrain]} 전투`;
  }

  function startBattle(cfg: BattleConfig, ai: BattleAi, me: Side, general: string, done: (won: boolean, log: string) => void) {
    show('battle');
    document.documentElement.style.setProperty('--me-color', me === 0 ? 'var(--team-a)' : 'var(--team-b)');
    document.documentElement.style.setProperty('--foe-color', me === 0 ? 'var(--team-b)' : 'var(--team-a)');
    battle = new BattlePlay(cfg, ai, me, general, {
      sfx, vibe, practice: !!drill,
      askRetreat: () => new Promise<boolean>(res => {
        const pop = openPop(`<h2>🏳️ 후퇴할까요?</h2><p>이 전투는 지고, 남은 병력은 살아서 물러나요.</p>
          <div class="popbtns"><button class="btn" id="rtNo">계속 싸우기</button><button class="btn primary" id="rtYes">후퇴</button></div>`);
        onBtn(pop, 'rtNo', () => { closePop(); res(false); });
        onBtn(pop, 'rtYes', () => { closePop(); res(true); });
      }),
      onPause: () => {
        const pop = openPop(`<h2>⏸ 멈춤</h2><div class="popbtns" style="flex-direction:column"><button class="btn primary" id="psGo">계속하기</button><button class="btn" id="psSnd">⚙️ 소리 설정</button>${drill ? '<button class="btn" id="psExit">연습 그만하기</button>' : ''}</div>`);
        onBtn(pop, 'psExit', () => { closePop(); leaveDrill(); });
        onBtn(pop, 'psGo', () => { closePop(); battle?.resume(); });
        onBtn(pop, 'psSnd', () => { closePop(); openSound(() => battle?.resume()); });
      },
      onEnd: (r, log) => {
        battle = null;
        done(r.winner === 0, log);
      },
    });
  }

  function startAction() {
    const gm = game!;
    const g = gm.g;
    const cfg = g.actionConfig();
    const kind = cfg.kind;
    if (kind === 'fortdef' || kind === 'traindef') {
      runAction(cfg, gm.setup.side, gm.general, (win, log) => {
        toast(win ? (kind === 'fortdef' ? '🛡️ 요새를 지켜 냈어요!' : '🛡️ 열차를 지켜 냈어요!') : kind === 'fortdef' ? '요새를 빼앗겼어요…' : '열차를 털렸어요…');
        doAct(['d', log]);
      });
      return;
    }
    runAction(cfg, gm.setup.side, gm.general, (_win, log) => doAct([kind === 'fort' ? 'f' : 't', log]));
  }

  function runAction(cfg: ReturnType<Solo['actionConfig']>, me: Side, general: string, done: (win: boolean, log: string) => void) {
    show('action');
    action = new ActionPlay(cfg, me, general, {
      sfx, vibe,
      onPause: () => {
        const pop = openPop(`<h2>⏸ 멈춤</h2><div class="popbtns" style="flex-direction:column"><button class="btn primary" id="psGo">계속하기</button><button class="btn" id="psSnd">⚙️ 소리 설정</button>${drill ? '<button class="btn" id="psExit">연습 그만하기</button>' : '<button class="btn" id="psQuit">포기하기 (실패)</button>'}</div>`);
        onBtn(pop, 'psExit', () => { closePop(); leaveDrill(); });
        onBtn(pop, 'psGo', () => { closePop(); action?.resume(); });
        onBtn(pop, 'psSnd', () => { closePop(); openSound(() => action?.resume()); });
        onBtn(pop, 'psQuit', () => { closePop(); action?.giveUp(); });
      },
      onEnd: (win, log) => {
        action = null;
        done(win, log);
      },
    });
  }

  // ---------- 끝 ----------
  async function finishGame() {
    if (!game || drill) return;
    const gm = game;
    const r = gm.g.result()!;
    mapView && (mapView.locked = true);
    const won = r.playerWon;
    const draw = r.winner === -1;
    sfx(won ? 'win' : 'lose');
    try { snd?.playBgm('common', won ? 'win' : 'lose'); } catch { /* 그대로 */ }
    openPop(`<div class="result"><div class="big pop${won ? ' win' : ' lose'}">${won ? '승리!' : draw ? '무승부' : '패배…'}</div><p>기록을 보내는 중…</p></div>`);
    if (won) cheer();
    let res: FinishResult | null = null;
    try { res = await api.finish(gm.run, gm.g.acts, gm.setup.rules); } catch { res = null; }
    if (game !== gm) return;
    const why = r.why === 'capital' ? (won ? '적 수도를 차지했어요!' : '수도를 빼앗겼어요') : r.why === 'wipe' ? (won ? '적 부대를 모두 물리쳤어요!' : '내 부대가 모두 사라졌어요')
      : r.why === 'resign' ? '항복했어요' : `${MAP.turns}턴이 끝나 지역 수로 정했어요 (청 ${r.regions[0]} : 홍 ${r.regions[1]})`;
    let extra = '';
    if (res && res.verified) {
      info.stars = res.stars;
      info.soloWins = res.soloWins;
      info.hardBest = res.hardBest;
      info.siaCoins = res.siaCoins;
      extra = `<div class="stars">${starHtml(res.stars, res.newStar ? res.difficulty : null)}</div>
        ${res.newStar ? `<p>⭐ ${DIFF_NAME[res.difficulty]} 첫 승리!</p>` : ''}
        ${res.newRecord ? `<p>🏅 어려움 최단 기록 ${res.turns}턴!</p>` : ''}
        ${res.gotCoin ? '<span class="coin">🪙 해피코인 +1</span>' : ''}${missionCard(res.missions)}`;
    } else if (res && !res.verified) {
      extra = `<p class="hint">${esc(rejectText(res.reason ?? ''))}</p>`;
    } else {
      extra = '<p class="hint">기록을 보내지 못했어요 — 다음에 다시 보낼게요</p>';
    }
    info.saved = null;
    const pop = openPop(`<div class="result"><div class="big${won ? '' : ' lose'}">${won ? '승리!' : draw ? '무승부' : '패배…'}</div>
      <p>${why}</p><p class="hint">${SIDE_NAME[r.side]} · ${DIFF_NAME[r.difficulty]} · <span data-n="${r.turns}">${r.turns}</span>턴 · 전투 <span data-n="${r.played + r.auto}">${r.played + r.auto}</span></p>${extra}</div>
      <div class="popbtns"><button class="btn" id="rsHome">처음으로</button><button class="btn primary" id="rsAgain">다시 하기</button></div>`);
    countUp(pop);
    onBtn(pop, 'rsHome', () => { closePop(); leaveGame(); });
    onBtn(pop, 'rsAgain', () => { closePop(); leaveGame(); openSide(); });
  }

  // ---------- 연습 (처음 화면 [🥋 연습]) ----------
  // 기록되지 않는 판: 서버 판(run)을 열지 않고 서버를 한 번도 부르지 않는다. 진짜 판(game)은 null 그대로라
  // 결정을 규칙에 넣는 곳 · 끝 기록 · 저장이 모두 첫 줄에서 돌아가고, 연습의 끝 콜백은 endDrill 뿐이다 (tests/drills.test.ts 가 이 구역을 지킨다).
  let drill: Drill | null = null;
  let drillN = 0;
  $('drillTag').textContent = DRILL_LABEL;
  function openDrills() {
    if (game || drill || screen !== 'title') return;
    const pop = openPop(`<h2>🥋 연습</h2><p class="drillnote">${DRILL_LABEL}</p>
      <div class="drills">${DRILLS.map(d => `<button type="button" class="drill" data-d="${d.id}"><b>${d.icon} ${d.name}</b><small>${d.teach}</small></button>`).join('')}
        <p class="drillhint">몇 번이든 할 수 있어요. 별 · 랭킹 · 미션 · 해피코인과는 상관없어요.</p></div>
      <div class="popbtns"><button class="btn" id="popClose">닫기</button></div>`, 'dismiss drillPop');
    onBtn(pop, 'popClose', closePop);
    pop.querySelectorAll<HTMLButtonElement>('.drill').forEach(b => b.addEventListener('click', () => {
      sfx('click');
      const d = drillOf(b.dataset.d ?? '');
      if (!d) return;
      closePop();
      enterLandscape();
      startDrill(d);
    }));
  }
  function startDrill(d: Drill) {
    if (game) return;
    drill = d;
    const side = pickSide;
    const general = genOk(pickGen) ? pickGen : SIDE_ZODIAC[side][0];
    preloadWar([general, ...SIDE_ZODIAC[0], ...SIDE_ZODIAC[1]]);
    const sc = drillScene(d.id, drillSeed(Date.now(), drillN++));
    if (sc.k === 'battle') {
      startBattle(sc.cfg, new BattleAi(1, 'normal', mixSeed(sc.cfg.seed, 1)), side, general, won => endDrill(d, won));
      $('bTerrain').textContent = `연습 · ${TERRAIN_NAME[sc.cfg.terrain]} 전투`;
    } else {
      runAction(sc.cfg, side, general, win => endDrill(d, win));
      // 액션 장면은 제목 알약의 둘째 줄에 적는다 (판 위에 띄우면 성벽 위 주인공을 가린다). 다음 장면이 제목을 새로 쓴다
      $('aTitle').innerHTML = `<span class="dstack"><span>${d.icon} ${d.name}</span><small>${DRILL_LABEL}</small></span>`;
    }
    // 전투는 [자동] · [후퇴] 사이에 띄운다 (첫 전투 도움말이 떠 있는 동안은 그 뒤에 가린다)
    $('drillTag').classList.toggle('hidden', sc.k !== 'battle');
  }
  /** 연습이 끝났다: 결과만 알려 주고 (어디에도 보내지 않는다) 다시 하기 · 연습 목록 · 처음으로 */
  function endDrill(d: Drill, win: boolean) {
    if (drill !== d) return;
    sfx(win ? 'win' : 'lose');
    const pop = openPop(`<div class="result"><div class="big${win ? '' : ' lose'}">${win ? '연습 성공!' : '연습 실패…'}</div>
      <p>${d.icon} ${d.name}</p><p class="drillnote">${DRILL_LABEL}</p></div>
      <div class="popbtns"><button class="btn" id="drHome">처음으로</button><button class="btn" id="drList">연습 목록</button><button class="btn primary" id="drAgain">다시 하기</button></div>`);
    onBtn(pop, 'drHome', () => { closePop(); leaveDrill(); });
    onBtn(pop, 'drList', () => { closePop(); leaveDrill(); openDrills(); });
    onBtn(pop, 'drAgain', () => { closePop(); startDrill(d); });
  }
  function leaveDrill() {
    drill = null;
    $('drillTag').classList.add('hidden');
    battle?.dispose();
    battle = null;
    action?.dispose();
    action = null;
    show('title');
    renderTitle();
  }

  // ---------- 테스트 모드 연습 ----------
  function practice(kind: string) {
    const seed = opts.trySeed ?? 7;
    const params = new URLSearchParams(location.search);
    const back = () => { show('title'); renderTitle(); };
    // 그림 확인용: &side=0|1 (내 진영) &general=<띠|cat>
    const side = (params.get('side') === '1' ? 1 : 0) as Side;
    const general = params.get('general') || SIDE_ZODIAC[side][0];
    preloadWar([general, ...SIDE_ZODIAC[0], ...SIDE_ZODIAC[1]]);
    if (kind === 'battle') {
      const terrain = (['field', 'forest', 'mountain', 'river'].includes(params.get('terrain') ?? '') ? params.get('terrain') : 'field') as Terrain;
      const base = MAP.baseForce;
      const cfg: BattleConfig = { seed, terrain, forces: [{ ...base }, { ...base }], defender: 1, fort: params.get('fort') === '1' };
      startBattle(cfg, new BattleAi(1, 'normal', mixSeed(seed, 1)), side, general, won => { toast(won ? '연습 전투 승리!' : '연습 전투 패배'); back(); });
    } else if (kind === 'fort' || kind === 'train' || kind === 'fortdef' || kind === 'traindef') {
      // &diff=easy|normal|hard · &capital=1 (수도 요새)
      const d = (DIFFS.includes(params.get('diff') as Difficulty) ? params.get('diff') : 'normal') as Difficulty;
      const capital = params.get('capital') === '1' && (kind === 'fort' || kind === 'fortdef');
      runAction({ kind, seed, difficulty: d, ...(capital ? { capital } : {}) }, side, general, win => { toast(win ? '성공!' : '실패'); back(); });
    } else if (kind === 'map') {
      newGame({ seed, difficulty: 'normal', side }, 'local-try', general, []);
    }
  }

  // ---------- 1:1 대전 ----------
  let pvpMap: PvpMapHooks | null = null;
  const pvp = createPvp({
    api, local: opts.local, me: opts.me,
    info: () => info,
    refreshInfo: async () => { try { const n = await api.state(); info = { ...n, saved: n.saved ?? info.saved }; } catch { /* 그대로 */ } },
    catOwned: () => catOwned,
    toast, openPop, closePop, popOpen, onBtn, sfx, vibe, bgm, openSound, openHelp, mapBanner, missionCard,
    show: s => show(s),
    playEndBgm: won => { try { snd?.playBgm('common', won ? 'win' : 'lose'); } catch { /* 그대로 */ } },
    backToTitle: () => { show('title'); renderTitle(); },
    setMapHooks: h => { pvpMap = h; },
  });
  const pvpGame = () => pvp.game();

  // 테스트 모드: 자동 점검 스크립트가 판 상태를 읽을 수 있게 (로그인 판에는 없음)
  if (opts.local) (window as unknown as Record<string, unknown>).__war = {
    game: () => game, map: () => mapView, duel: () => pvp.game(), battle: () => battle, action: () => action,
    reach: (id: number) => { const a = game?.g.s.armies.find(x => x.id === id); return a && game ? reachable(game.g.s, a).map(x => x[0]) : []; },
  };
  renderTitle();
  show('title');
  if (opts.tryScene) practice(opts.tryScene);
  else if (opts.roomCode) {
    // 판 중이던 방의 링크(새로고침 포함)로 들어오면 바로 대전으로 돌아간다
    const m = pvp.savedMatch();
    if (m && m.code === opts.roomCode) void pvp.rejoin(m);
    // 같은 계정의 다른 탭이 이 방에서 판을 하는 중: 들어가지 않는다 (그 탭이 닫히면 처음 화면에 돌아가기가 뜬다)
    else if (pvp.playingElsewhere(opts.roomCode)) toast('다른 탭에서 이 방의 대전을 하고 있어요', 3500);
    else void pvp.open(opts.roomCode);
  }
  // 다른 탭에서 돌아왔을 때: 팝업 없으면 지도 갱신
  document.addEventListener('visibilitychange', () => { if (!document.hidden && screen === 'map' && !popOpen()) renderMapHud(); });
}
