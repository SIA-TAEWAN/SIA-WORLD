import { TANKS, TANK_IDS, RANDOM_TANK_IDS, WEAPONS, randomTank, tankOr, type TankChoice, type TankId } from '../game/data';
import { MAPS, MAP_IDS, RANDOM_MAP_IDS, type MapId } from '../data/maps';
import type { Difficulty, PlayerSetup } from '../game/types';
import { Rng, randomSeed } from '../game/rng';
import { SUDDEN_TURN } from '../game/sudden';
import { PERSONA_NAME, aiItems, personaOf } from '../ai/ai';
import type { MatchSummary } from '../scenes/GameScene';
import { escapeHtml } from './hud';
import { tankSvg } from './tankSvg';
import { save } from './storage';
import { sfx } from './sfx';
import { music } from './music';
import { TEAM_COLORS, TEAM_NAMES } from './teams';
import { closeGame, launchGame, nav, screen, state, toast, type Opponent } from './app';
import { renderShop as shopWidget } from './shop';
import { clientId, getAiRpc, getBackend, type AiSetup } from '../net';
import { aiGame } from '../game/replay';
import type { GameMode, WindMode } from '../game/match';
import { AiMatchRecorder, aiRanked, localPending, outcomeText, type AiOutcome } from '../net/aiRecord';
import { worldHome, openWorldRanking } from '../net/world';
import { showManualModal } from './manual';
import { setRanking, setTargetRanking, showRankingModal } from './rank';
import { RejectError, friendly, type TargetRun } from '../net/backend';
import { mapBgUrl } from './icons';
import { isTankOpen, onUnlockChange, refreshProgress } from '../game/unlock';
import { pressUnlock, type UnlockHooks } from './unlockBtn';
import { lockBadge, lockNote, lockTitle } from './lock';
import { fillResultMissions, mountMissionButton } from './missions';
import { offerReplay } from './replay';

// ---------- 1. 처음 화면 ----------
// 로그인하면 바로 대기실로 간다. 이 화면은 대기실에 못 들어갔을 때(서버 문제 등) 보인다.

export function showEntry() {
  const root = screen(
    `<div class="entry-card">
      <div class="logo">
        <div class="logo-tanks">${tankSvg('tiger', 84)}${tankSvg('rabbit', 84, true)}</div>
        <h1>시아탱크</h1>
        <p class="tagline">각도 · 파워 · 바람! 링크 하나로 한 판</p>
      </div>
      <p class="who"><b>${escapeHtml(state.name)}</b>님 환영해요!</p>
      <button class="btn big primary" id="lobby">대기실 입장</button>
      <button class="btn big" id="ai">AI와 1:1</button>
      <button class="btn" id="ranking">🏆 랭킹 보기</button>
      <button class="btn" id="manual">📖 게임 설명</button>
      <a class="btn" id="world" href="${worldHome()}">🌏 HAPPY WORLD로</a>
    </div>`,
    'entry',
  );
  root.querySelector('#ranking')!.addEventListener('click', async () => {
    sfx.click();
    try {
      const b = await getBackend();
      if (!b) throw new Error('no backend');
      const [pts, tg] = await Promise.all([b.getRanking(), b.getTargetRanking()]);
      setRanking(pts);
      setTargetRanking(tg);
      void openWorldRanking(clientId()).then((ok) => ok || showRankingModal(clientId()));
    } catch (e) {
      toast(friendly(e));
    }
  });
  root.querySelector('#manual')!.addEventListener('click', () => (sfx.click(), showManualModal()));
  root.querySelector('#ai')!.addEventListener('click', () => (sfx.click(), showSetup()));
  root.querySelector('#lobby')!.addEventListener('click', () => (sfx.click(), nav.lobby()));
}

// ---------- 2. AI 1:1 설정 + 상점 ----------

function stat(label: string, v: number, max: number, text: string) {
  return `<div class="stat"><span>${label}</span><i><b style="width:${Math.min(100, (v / max) * 100)}%"></b></i><em>${text}</em></div>`;
}

export function showSetup() {
  const root = screen(
    `<header class="bar">
      <button class="btn ghost" id="back">← 대기실로</button>
      <h2>AI 1:1 설정</h2>
      <div class="me">${escapeHtml(state.name)}</div>
    </header>
    <div class="setup-grid">
      <section class="card tanks-card">
        <h3>탱크 선택</h3>
        <div class="tank-list" id="tanks"></div>
      </section>
      <section class="card opp-card">
        <h3>상대</h3>
        <div class="seg" id="opp"></div>
        <div class="row" id="opp-tank-row"><span class="lbl">상대 탱크</span><div class="seg small" id="opp-tank"></div></div>
        <p class="rank-note" id="rank-note"></p>
        <div class="row" id="name2-row"><span class="lbl">2P 이름</span><input id="name2" maxlength="10" value="${escapeHtml(state.name2)}"/></div>
        <h3>맵</h3>
        <div class="maps" id="maps"></div>
        <div class="opt-row"><span class="lbl">게임 모드</span><div class="seg small" id="mode"></div></div>
        <div class="opt-row"><span class="lbl">게임 속도</span><div class="seg small" id="speed"></div></div>
        <div class="opt-row"><span class="lbl">바람 변화</span><div class="seg small" id="wind"></div></div>
        <div class="opt-row"><span class="lbl">서든데스</span><div class="seg small" id="sudden"></div></div>
      </section>
      <section class="card shop-card">
        <h3>아이템 상점 <small>매 판 1,000 포인트 · 3칸</small></h3>
        <div class="seg small" id="shop-tabs"></div>
        <div id="shop"></div>
      </section>
    </div>
    <footer class="start-bar"><button class="btn big primary" id="start">게임 시작 ▶</button></footer>`,
    'setup',
  );

  const $ = <T extends HTMLElement = HTMLElement>(s: string) => root.querySelector<T>(s)!;
  mountMissionButton(root.querySelector('header.bar h2'), true);

  const renderTanks = () => {
    const rnd = state.tank === 'random';
    const d = TANKS[rnd ? 'zodiac' : (state.tank as TankId)];
    $('#tanks').innerHTML = `<div class="zodiac-pick">${TANK_IDS.map((id) => {
      // 안 연 고양이는 그림을 보여 주되 자물쇠 (누르면 안내만)
      const lock = state.tank !== id && !isTankOpen(id);
      return `<button data-id="${id}" class="${state.tank === id ? 'sel' : ''} ${lock ? 'locked' : ''}" title="${lock ? lockTitle(id) : `${TANKS[id].name} (${TANKS[id].animal}) · ${TANKS[id].role}`}">${tankSvg(id, 46)}<span>${TANKS[id].name}</span>${lock ? lockBadge : ''}</button>`;
    }).join('')}<button data-id="random" class="rand ${rnd ? 'sel' : ''}" title="게임 시작 때 정해져요 · 10% 확률로 십이지신 '열두빛'"><span class="dice">🎲</span><span>랜덤</span></button></div>${lockNote()}
      ${rnd ? `<div class="tank-card sel"><div class="pic">${tankSvg('random', 92)}</div><div class="info"><div class="tn">랜덤 <small>게임을 시작할 때 정해져요</small></div><p>12지신 중 하나가 무작위로 나오고, <b>10% 확률</b>로 전설의 <b>십이지신 '열두빛'</b>(다른 탱크보다 20% 강함)이 나와요.</p></div></div>` : ''}
      <div class="tank-card sel" style="${rnd ? 'display:none' : ''}">
        <div class="pic">${tankSvg(state.tank, 92)}</div>
        <div class="info">
          <div class="tn">${d.name} <small>${d.animal} · ${d.role}</small></div>
          ${stat('체력', d.hp, 1000, `${d.hp}`)}
          ${stat('방어', d.defense, 0.25, `${Math.round(d.defense * 100)}%`)}
          ${stat('이동', d.move, 160, `${d.move}`)}
          ${stat('빠르기', 800 - d.delay, 300, `딜레이 ${d.delay}`)}
          <div class="angle">발사각 ${d.angleMin}–${d.angleMax}°</div>
          <ol class="wl">${d.weapons.map((w, i) => `<li class="${i === 2 ? 'ult' : ''}"><b>${i === 2 ? '필살' : i + 1}</b> ${WEAPONS[w].name} <small>${WEAPONS[w].desc}</small></li>`).join('')}</ol>
        </div>
      </div>`;
    root.querySelectorAll<HTMLElement>('.zodiac-pick button').forEach((b) =>
      b.addEventListener('click', () => {
        if (!isTankOpen(b.dataset.id!)) return; // 잠긴 칸은 아래 #tanks 클릭에서 (열기 버튼을 누른 것처럼)
        state.tank = b.dataset.id as TankChoice;
        save({ tank: state.tank });
        sfx.click();
        renderTanks();
      }),
    );
  };

  /** 전적 반영 안내: 지금 고른 설정이 반영되는 판인지 함께 알려 준다 */
  const renderRankNote = () => {
    const practice = state.map !== 'random' && !!MAPS[state.map].practice;
    const on = aiRanked(state.opponent, state.mode, practice);
    const el = $('#rank-note');
    el.classList.toggle('on', on);
    el.textContent = on
      ? '🏅 이 판은 전적과 해피코인에 반영돼요 (하루 30판까지) · 도중에 나가면 패배로 기록돼요'
      : '보통·어려움 AI 전은 전적과 해피코인에 반영돼요 (게임 모드 일반)';
  };

  const renderOpp = () => {
    const opts: [Opponent, string][] = [
      ['easy', 'AI 쉬움'],
      ['normal', 'AI 보통'],
      ['hard', 'AI 어려움'],
      ['local', '한 기기 2인'],
    ];
    $('#opp').innerHTML = opts.map(([v, l]) => `<button data-v="${v}" class="${state.opponent === v ? 'sel' : ''}">${l}</button>`).join('');
    $('#opp').querySelectorAll<HTMLElement>('button').forEach((b) =>
      b.addEventListener('click', () => {
        state.opponent = b.dataset.v as Opponent;
        save({ opponent: state.opponent });
        if (state.opponent !== 'local') state.shopFor = 0;
        sfx.click();
        renderOpp();
        renderShop();
      }),
    );
    $('#name2-row').style.display = state.opponent === 'local' ? '' : 'none';
    renderRankNote();
    const ot: (TankId | 'random')[] = ['random', ...RANDOM_TANK_IDS];
    $('#opp-tank').innerHTML = ot.map((v) => `<button data-v="${v}" class="${state.oppTank === v ? 'sel' : ''}">${v === 'random' ? '랜덤' : TANKS[v].name}</button>`).join('');
    $('#opp-tank').querySelectorAll<HTMLElement>('button').forEach((b) =>
      b.addEventListener('click', () => {
        state.oppTank = b.dataset.v as TankId | 'random';
        sfx.click();
        renderOpp();
      }),
    );
  };
  $<HTMLInputElement>('#name2').addEventListener('input', (e) => (state.name2 = (e.target as HTMLInputElement).value));

  const renderOpts = () => {
    $('#mode').innerHTML = (['easy', 'normal'] as const)
      .map((v) => `<button data-v="${v}" class="${state.mode === v ? 'sel' : ''}" title="${v === 'easy' ? '내가 쏜 탄이 적 쪽으로 휘어요 (AI 제외)' : ''}">${v === 'easy' ? '초보' : '일반'}</button>`)
      .join('');
    root.querySelectorAll<HTMLElement>('#mode button').forEach((b) =>
      b.addEventListener('click', () => {
        state.mode = b.dataset.v as 'easy' | 'normal';
        save({ mode: state.mode });
        sfx.click();
        renderOpts();
      }),
    );
    renderRankNote();
    $('#speed').innerHTML = [1, 1.5].map((v) => `<button data-v="${v}" class="${state.speed === v ? 'sel' : ''}">${v === 1 ? '보통 (1배)' : '빠르게 (1.5배)'}</button>`).join('');
    const winds = [['slow', '느리게 ±2'], ['normal', '보통 ±5'], ['fast', '빠르게 ±8']] as const;
    $('#wind').innerHTML = winds.map(([v, l]) => `<button data-v="${v}" class="${state.wind === v ? 'sel' : ''}">${l}</button>`).join('');
    $('#sudden').innerHTML = ([1, 0] as const)
      .map((v) => `<button data-v="${v}" class="${state.sudden === !!v ? 'sel' : ''}" title="${v ? `${SUDDEN_TURN}턴 뒤부터 턴마다 물이 차올라요` : ''}">${v ? `켬 (${SUDDEN_TURN}턴 뒤 물)` : '끔'}</button>`)
      .join('');
    root.querySelectorAll<HTMLElement>('#sudden button').forEach((b) =>
      b.addEventListener('click', () => {
        state.sudden = b.dataset.v === '1';
        sfx.click();
        save({ sudden: state.sudden });
        renderOpts();
      }),
    );
    root.querySelectorAll<HTMLElement>('#speed button').forEach((b) =>
      b.addEventListener('click', () => {
        state.speed = Number(b.dataset.v);
        sfx.click();
        renderOpts();
      }),
    );
    root.querySelectorAll<HTMLElement>('#wind button').forEach((b) =>
      b.addEventListener('click', () => {
        state.wind = b.dataset.v as typeof state.wind;
        sfx.click();
        renderOpts();
      }),
    );
  };

  const renderMaps = () => {
    const opts: (MapId | 'random')[] = [...MAP_IDS.filter((id) => !MAPS[id].practice), 'random']; // 백발백중은 뺐다 (2026-12-07)
    $('#maps').innerHTML = opts
      .map((id) => {
        const m = id === 'random' ? null : MAPS[id];
        // 맵 썸네일: SpriteCook 배경 그림 + 아래쪽을 어둡게 해서 흰 글자가 읽히게
        const bg = m ? `linear-gradient(#2a1a1040, #2a1a10b0), url(${new URL(mapBgUrl(id, true), location.href).href}) center / cover` : 'linear-gradient(135deg,#8ec5ff,#ffd38a)';
        return `<button class="map ${state.map === id ? 'sel' : ''}" data-id="${id}" style="--bg:${bg}">
          <span class="mn">${m ? m.name : '랜덤'}</span><small>${m ? m.desc : '셋 중 하나를 무작위로'}${m?.practice ? '<br><b>🐔 꼬꼬댁 · 깃털탄만 · 혼자 과녁 맞히기</b>' : m?.lockTank ? '<br><b>🐶 모두 멍뭉이 · 2번 땅파기탄만</b>' : ''}</small></button>`;
      })
      .join('');
    root.querySelectorAll<HTMLElement>('.map').forEach((b) =>
      b.addEventListener('click', () => {
        state.map = b.dataset.id as MapId | 'random';
        save({ map: state.map });
        sfx.click();
        renderMaps();
        renderRankNote();
      }),
    );
  };

  const renderShop = () => {
    const local = state.opponent === 'local';
    $('#shop-tabs').style.display = local ? '' : 'none';
    $('#shop-tabs').innerHTML = [state.name, state.name2 || '2P']
      .map((n, i) => `<button data-i="${i}" class="${state.shopFor === i ? 'sel' : ''}">${escapeHtml(n)}</button>`)
      .join('');
    $('#shop-tabs').querySelectorAll<HTMLElement>('button').forEach((b) =>
      b.addEventListener('click', () => {
        state.shopFor = Number(b.dataset.i);
        renderShop();
      }),
    );
    shopWidget($('#shop'), state.shop[state.shopFor], renderShop, false, 1000); // AI 대전 상점 예산은 항상 1,000
  };

  renderTanks();
  // 잠긴 고양이: 칸이나 아래 '해피코인 80개로 열기' 를 누르면 확인 글 → 한 번 더 누르면 산다. 열리면 골라 둔다
  const unlockHooks: UnlockHooks = {
    repaint: () => root.isConnected && renderTanks(),
    toast,
    opened: () => {
      state.tank = 'cat';
      save({ tank: state.tank });
    },
  };
  $('#tanks').addEventListener('click', (e) => {
    const t = e.target as HTMLElement;
    if (!t.closest('[data-unlock], .zodiac-pick button.locked')) return;
    sfx.click();
    void pressUnlock(unlockHooks);
  });
  // 다른 기기에서 열고 돌아와도 (화면이 다시 보일 때 다시 불러온다) 자물쇠를 바로 푼다
  const offUnlock = onUnlockChange(() => (root.isConnected ? renderTanks() : offUnlock()));
  // 잠긴 동안 구매 조건 진행을 다시 읽는다 (판을 하고 돌아오면 숫자가 늘어 있다)
  void refreshProgress();
  renderOpp();
  renderMaps();
  renderOpts();
  renderShop();
  // 닉네임 앞 랭킹 구름을 위해 랭킹만 불러온다 (AI 대전 포인트는 1,000 고정)
  void getBackend()
      .then((b) => Promise.all([b?.getRanking().then(setRanking), b?.getTargetRanking().then(setTargetRanking)]))
      .catch(() => undefined);
  $('#back').addEventListener('click', () => (sfx.click(), nav.lobby()));
  $('#start').addEventListener('click', () => {
    sfx.click();
    if (state.opponent === 'local') {
      const n2 = state.name2.trim();
      if (n2.length < 2 || n2 === state.name) {
        toast('2P 이름은 2~10자로, 1P와 다르게 정해주세요');
        return;
      }
      state.name2 = n2;
    }
    // 백발백중은 서버가 씨앗을 정한 판으로 (끝나면 서버가 다시 돌려 점수를 정한다)
    if (state.map !== 'random' && MAPS[state.map].practice) void startPractice();
    // 전적에 반영되는 AI 판도 서버가 씨앗을 정한다 (끝나면 서버가 AI 까지 다시 돌려 승패를 정한다 · 187)
    else if (aiRanked(state.opponent, state.mode, false)) void startAi();
    else startGame();
  });
}

// ---------- 3. 게임 ----------

/** 백발백중: 서버에서 판(씨앗)을 받고 시작한다. 받지 못하면 기록 없이 한다 */
async function startPractice() {
  const btn = document.querySelector<HTMLButtonElement>('#start');
  if (btn) (btn.disabled = true), btn.classList.add('wait');
  let run: TargetRun | null = null;
  try {
    const b = await getBackend();
    if (b) run = await b.targetStart(state.opponent === 'local' ? 2 : 1);
  } catch (e) {
    toast(friendly(e) + ' (이번 판은 기록되지 않아요)');
  }
  if (btn && !btn.isConnected) return;
  if (btn) (btn.disabled = false), btn.classList.remove('wait');
  startGame(run);
}

/**
 * 전적에 반영되는 AI 판(보통 · 어려움 + 게임 모드 일반): 서버에 판을 열고(tank_ai_start) 서버가 정한 씨앗으로 시작한다.
 * 앞 판 결과를 먼저 올리느라 · 통신이 안 돼 씨앗을 받지 못하면 아무 씨앗으로 하고 기록되지 않는다 (결과 화면이 알려 준다)
 */
async function startAi() {
  const btn = document.querySelector<HTMLButtonElement>('#start');
  // 서버가 판(씨앗)을 여는 동안: 단추에 도는 고리 (style.css .btn.wait)
  if (btn) (btn.disabled = true), btn.classList.add('wait');
  const diff = state.opponent as 'normal' | 'hard';
  const setup: AiSetup = { tank: state.tank, items: [...state.shop[0]], oppTank: state.oppTank, map: state.map, wind: state.wind, sudden: state.sudden };
  const record = new AiMatchRecorder(getAiRpc(diff, setup), { store: pendingStore() });
  const seed = await record.seed();
  if (btn && !btn.isConnected) {
    // 기다리는 사이 화면을 떠났다: 연 판은 지운다
    void record.leave();
    return;
  }
  if (btn) (btn.disabled = false), btn.classList.remove('wait');
  startGame(null, { record, seed, setup });
}

function startGame(run: TargetRun | null = null, ranked: { record: AiMatchRecorder; seed: number | null; setup: AiSetup } | null = null) {
  sfx.click();
  if (ranked) return launchAi(ranked.record, ranked.seed ?? randomSeed(), ranked.setup);
  const seed = run?.seed ?? randomSeed();
  const rng = new Rng(seed ^ 0xabcdef);
  const mapId: MapId = state.map === 'random' ? rng.pick(RANDOM_MAP_IDS) : state.map;
  const oppTank: TankId = state.oppTank === 'random' ? randomTank(() => rng.next()) : state.oppTank;
  const local = state.opponent === 'local';
  const diff = local ? null : (state.opponent as Difficulty);
  const setups: PlayerSetup[] = [
    { name: state.name, tank: state.tank === 'random' ? randomTank(Math.random, state.isAdmin) : state.tank, team: 0, ai: null, items: [...state.shop[0]] },
    {
      // 성격(신중형 · 공격형 · 변칙형)은 판 씨앗과 자리로 정해진다 (ai.ts personaOf)
      name: local ? state.name2 : `AI(${{ easy: '쉬움', normal: '보통', hard: '어려움' }[diff!]}·${PERSONA_NAME[personaOf({ seed }, 1)]})`,
      tank: oppTank,
      team: 1,
      ai: diff,
      items: local ? [...state.shop[1]] : aiItems(diff!, rng),
    },
  ];
  // 백발백중: AI 상대 없이 혼자 (2P는 둘이서)
  if (MAPS[mapId].practice && !local) setups.pop();
  // 한 기기 2인·AI 쉬움·초보 모드·백발백중은 서버에 알리지 않는다 (전적에 반영되는 AI 판은 startAi → launchAi)
  launch(setups, mapId, seed, { wind: state.wind, mode: state.mode, sudden: state.sudden ? SUDDEN_TURN : 0, fullUlt: state.isAdmin ? [0] : [] }, null, run);
}

/** 전적에 반영되는 AI 판: 탱크 · 맵 · AI 아이템을 서버와 같은 규칙(replay.ts aiGame)으로 씨앗에서 정한다 */
function launchAi(record: AiMatchRecorder, seed: number, setup: AiSetup) {
  const diff = state.opponent as 'normal' | 'hard';
  const g = aiGame(
    { seed, difficulty: diff, ...setup, admin: state.isAdmin },
    { me: state.name, ai: `AI(${diff === 'hard' ? '어려움' : '보통'}·${PERSONA_NAME[personaOf({ seed }, 1)]})` },
  );
  launch(g.setups, g.mapId, seed, g.options, record, null);
}

function launch(
  setups: PlayerSetup[],
  mapId: MapId,
  seed: number,
  o: { wind?: WindMode; mode?: GameMode; sudden?: number; fullUlt?: number[] },
  record: AiMatchRecorder | null,
  run: TargetRun | null,
) {
  // 판이 끝나면 포인트·아이템 초기화
  state.shop = [[], []];

  launchGame({
    setups,
    mapId,
    seed,
    speed: state.speed,
    wind: o.wind ?? 'normal',
    mode: o.mode ?? 'normal',
    sudden: o.sudden ?? 0,
    // 관리자 계정은 AI 대전에서 필살기 게이지가 늘 가득 (1P = 나)
    fullUlt: o.fullUlt ?? [],
    onEnd: (s: MatchSummary) => {
      closeGame();
      // 반영되는 AI 판은 턴 기록을 올려 서버가 다시 돌려 승패를 정한다 (무승부는 기록 없이 마감 · 187). 중간에 나간 판은 onQuit 에서
      const meWon = s.players.some((p) => p.team === s.winner && p.mine);
      showResult(s, undefined, record ? (s.winner === -1 ? record.draw(s.log) : record.finish(meWon, s.log)) : null);
      // 방금 판 다시 보기 (보기만 — 결과 · 전적 · 보상과 상관없다). 백발백중에는 없다
      offerReplay(s.replay);
      if (s.practice) void recordTarget(s, run);
    },
    // 반영되는 판이 최소 시간(20초)을 넘겼으면 나가기 확인에 한 줄 덧붙인다 (GameScene 은 [확인]을 누른 순간 다시 물어 바뀌었으면 한 번 더 묻는다)
    quitNote: () => (record?.forfeitable() ? '지금 나가면 패배로 기록돼요.' : null),
    onQuit: () => {
      // 나가는 순간 최소 시간이 지난 판은 패배로 마감하고(tank_ai_forfeit), 아니면 서버에서 지운다 (기록 없음). 통신을 기다리지 않고 나간다
      if (record) void record.leave();
      closeGame();
      showSetup();
    },
  });
}

/** 못 올린 AI 판 결과를 맡겨 두는 칸 (사용자별: 배구 siavolley:ai-pending:<uid> 와 같게).
 *  예전 칸(siatank:ai-pending, 사용자 구분 없음)에 남은 것은 지금 사용자 칸으로 옮긴다 (남의 판이면 서버가 'no match' 로 거절해 지워진다) */
function pendingStore() {
  const store = localPending(`siatank:ai-pending:${clientId()}`);
  const old = localPending('siatank:ai-pending');
  const left = old.get();
  if (left) {
    if (!store.get()) store.set(left);
    old.set(null);
  }
  return store;
}

// ---------- 4. 결과 ----------

/** 백발백중 점수를 내 기록에 올린다 */
export async function recordTarget(s: MatchSummary, run: TargetRun | null) {
  if (!run) return;
  if (!s.log) return void toast('이번 판 기록이 모자라 점수를 올리지 못했어요');
  toast('기록 확인 중…');
  try {
    const b = await getBackend();
    if (!b) return;
    const r = await b.finishTarget(run.id, s.log);
    setTargetRanking(await b.getTargetRanking());
    toast(`🎯 ${r.score}점 · 내 최고 ${r.best}점`);
  } catch (e) {
    // 서버가 거절했거나(다시 보내도 같다) 세 번 보내도 닿지 않았다
    toast(e instanceof RejectError ? '점수를 확인하지 못해 기록하지 않았어요' : '서버에 닿지 않아 점수를 올리지 못했어요');
  }
}

/** 결과 화면 연출: 점수(피해) 숫자가 0에서 올라가고, 이겼으면 색종이. 움직임 줄이기 설정이면 그대로 둔다 */
function resultFx(root: HTMLElement, won: boolean) {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  root.querySelectorAll<HTMLElement>('.score td b').forEach((el, i) => {
    const end = Number((el.textContent ?? '').replace(/,/g, ''));
    if (!Number.isFinite(end) || end <= 0) return;
    const t0 = performance.now() + 350 + i * 110;
    el.textContent = '0';
    const step = (t: number) => {
      if (!el.isConnected) return;
      const k = Math.min(1, Math.max(0, (t - t0) / 750));
      el.textContent = Math.round(end * (1 - (1 - k) ** 3)).toLocaleString();
      if (k < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  });
  if (!won) return;
  const box = document.createElement('div');
  box.className = 'res-cheer';
  const cols = ['#ffd23a', '#ff5a8a', '#4aa8ff', '#6fdc8c', '#fff'];
  for (let i = 0; i < 40; i++) {
    const el = document.createElement('i');
    el.style.cssText = `left:${(Math.random() * 100).toFixed(1)}%;background:${cols[i % cols.length]};animation-delay:${(0.2 + Math.random() * 0.9).toFixed(2)}s;animation-duration:${(1.7 + Math.random() * 1.2).toFixed(2)}s`;
    box.append(el);
  }
  root.append(box);
  setTimeout(() => box.remove(), 4400);
}

/** 판 끝 상장 줄 (해당자가 없으면 빈 문자열) */
export function awardsHtml(s: MatchSummary): string {
  const list = (s.awards ?? [])
    .map((a) => {
      const names = a.holders.map((h) => s.players[h]?.name).filter((n): n is string => !!n);
      if (!names.length) return '';
      const mine = a.holders.some((h) => s.players[h]?.mine);
      return `<li class="${mine ? 'mine' : ''}"><span class="aw-ic">${a.icon}</span><span class="aw-t">${a.title}</span><b>${names.map(escapeHtml).join(' · ')}</b><small>${escapeHtml(a.text)}</small></li>`;
    })
    .join('');
  return list ? `<ul class="awards" aria-label="이번 판 상장">${list}</ul>` : '';
}

function showTargetResult(s: MatchSummary, act: ResultActions) {
  const players = [...s.players].sort((a, b) => b.damage - a.damage);
  const top = players[0];
  const root = screen(
    `<div class="result-card">
      <div class="trophy">🎯</div>
      <h2>${players.length > 1 ? `${escapeHtml(top.name)} 1등!` : `${top.damage.toLocaleString()}점!`}</h2>
      <p class="sub">백발백중 · 1층 200점 · 한 층 오를 때마다 +50점</p>
      <div class="result-body ${s.awards?.length ? 'two' : ''}">
      <table class="score">
        <thead><tr><th>순위</th><th>플레이어</th><th>맞힌 과녁</th><th>점수</th></tr></thead>
        <tbody>${players
          .map((p, i) => `<tr class="${i === 0 ? 'win' : ''}"><td>${i + 1}</td><td>${escapeHtml(p.name)}</td><td>${p.hits ?? 0}개</td><td><b>${p.damage.toLocaleString()}</b></td></tr>`)
          .join('')}</tbody>
      </table>
      ${awardsHtml(s)}
      </div>
      <div class="actions ${act.secondary ? '' : 'one'}">
        <button class="btn big primary" id="again">${act.primary}</button>
        ${act.secondary ? `<button class="btn" id="home">${act.secondary}</button>` : ''}
      </div>
      <p class="hint">최고 점수가 백발백중 랭킹에 올라가요</p>
    </div>`,
    'result',
  );
  root.querySelector('#again')!.addEventListener('click', act.onPrimary);
  if (act.onSecondary) root.querySelector('#home')?.addEventListener('click', act.onSecondary);
  resultFx(root, false);
}

export interface ResultActions {
  primary: string;
  onPrimary: () => void;
  /** 없으면 버튼 하나만 */
  secondary?: string;
  onSecondary?: () => void;
  /** 부제 줄 바로 아래에 넣을 것 (빠른 대전: 실력 점수 줄이 들어갈 칸 — 채워지면 부제 줄 자리를 차지한다. style.css .rate-box) */
  head?: string;
  /** 맨 아래 안내 글 (없으면 '다음 판에는 포인트 1,000이 새로 지급돼요') */
  hint?: string;
}

/** record: AI 전 전적 기록 (반영되는 판일 때만. 무승부 판은 record.draw()) */
export function showResult(s: MatchSummary, actions?: ResultActions, record: Promise<AiOutcome> | null = null): HTMLElement | null {
  const act: ResultActions = actions ?? { primary: '다시 하기', onPrimary: showSetup, secondary: '대기실로', onSecondary: () => nav.lobby() };
  music.keepResult(); // 판 끝의 승리·패배 곡을 결과 화면 동안 이어 간다
  if (s.practice) {
    showTargetResult(s, act);
    return null;
  }
  const winText = s.winner === -1 ? '무승부!' : `${TEAM_NAMES[s.winner]} 승리!`;
  const meWon = s.players.some((p) => p.team === s.winner && p.mine);
  const vsAi = true;
  const players = [...s.players].sort((a, b) => b.damage - a.damage);
  // 기록되지 않는 AI 판(쉬움 · 초보 모드)을 이겼으면: 다음 단계를 알려 준다 (AI 1:1 결과에서만 — 방 대전은 actions 를 준다)
  const nudge =
    !actions && !record && meWon && state.opponent !== 'local'
      ? state.mode === 'easy'
        ? '🎉 잘했어요! 익숙해지면 게임 모드 <b>일반</b> · AI <b>보통</b>으로 — 전적과 해피코인에 반영돼요'
        : '🎉 잘했어요! AI <b>보통</b>부터는 전적과 해피코인에 반영돼요'
      : !actions && !meWon && s.winner !== -1 && state.opponent !== 'local' && state.mode === 'normal'
        ? '💡 어렵다면 설정에서 게임 모드 <b>초보</b> — 내 탄이 적 쪽으로 휘어요'
        : '';
  const root = screen(
    `<div class="result-card">
      <div class="trophy">${s.winner === -1 ? '🤝' : vsAi ? (meWon ? '🏆' : '💥') : '🏆'}</div>
      <h2 style="color:${s.winner === -1 ? 'var(--cream)' : TEAM_COLORS[s.winner]}">${winText}</h2>
      <p class="sub">${vsAi ? (meWon ? '멋진 포격이었어요!' : '아깝다! 바람을 다시 계산해볼까요?') : ''} · ${s.turns}턴</p>
      ${act.head ?? ''}
      <div class="result-body ${s.awards?.length ? 'two' : ''}">
      <table class="score">
        <thead><tr><th>플레이어</th><th>팀</th><th>탱크</th><th>가한 피해</th></tr></thead>
        <tbody>${players
          .map(
            (p) => `<tr class="${p.team === s.winner ? 'win' : ''}"><td>${escapeHtml(p.name)}${p.alive ? '' : ' <small>💀</small>'}</td>
          <td><span class="team-dot" style="--c:${TEAM_COLORS[p.team]}"></span>${TEAM_NAMES[p.team]}</td>
          <td>${TANKS[tankOr(p.tank)].name}</td><td><b>${p.damage.toLocaleString()}</b></td></tr>`,
          )
          .join('')}</tbody>
      </table>
      ${awardsHtml(s)}
      </div>
      <div class="res-missions hidden" id="res-mis"></div>
      <div class="actions ${act.secondary ? '' : 'one'}">
        <button class="btn big primary" id="again">${act.primary}</button>
        ${act.secondary ? `<button class="btn" id="home">${act.secondary}</button>` : ''}
      </div>
      ${record ? `<p class="rec-line" id="rec">${s.winner === -1 ? '무승부는 전적에 기록되지 않아요' : '기록 확인 중…'}</p>` : ''}
      ${nudge ? `<p class="rec-line ok">${nudge}</p>` : ''}
      <p class="hint">${act.hint ?? `${record ? 'AI 전은 도중에 나가면 패배로 기록돼요 · ' : ''}다음 판에는 포인트 1,000이 새로 지급돼요`}</p>
    </div>`,
    'result',
  );
  root.querySelector('#again')!.addEventListener('click', act.onPrimary);
  if (act.onSecondary) root.querySelector('#home')?.addEventListener('click', act.onSecondary);
  resultFx(root, meWon);
  if (record) {
    const rec = root.querySelector<HTMLElement>('#rec')!;
    void record.then((o) => {
      if (!rec.isConnected) return;
      // 무승부를 알리지 못했으면 다음 판 시작 전에 다시 알린다 (기기에 맡겨 둠)
      rec.textContent = s.winner === -1 && o.state === 'failed' ? '무승부를 서버에 알리지 못했어요 · 다음 판을 시작할 때 다시 알려요' : outcomeText(o);
      rec.classList.toggle('ok', o.state === 'saved');
      // 하루 미션: 서버가 다시 돌려 센 판 (테스트 모드는 이 기기에서 판 요약으로)
      fillResultMissions(root.querySelector<HTMLElement>('#res-mis'), o.state === 'saved' || o.state === 'limit' ? o.missions : undefined, s);
    });
  }
  return root.querySelector<HTMLElement>('#res-mis');
}

