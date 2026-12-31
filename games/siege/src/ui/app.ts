/**
 * 시아공성전 화면 흐름: 메인 → (혼자하기 지도 | 1:1 대전 | 영웅 | 도감 | 랭킹) → 출전 준비 → 판(battle.ts) → 결과.
 * 1:1: 빠른 대전(짝짓기) · 친구 방(?room=코드) · AI 연습. 대기실에서 둘 다 준비 → 방장이 판을 연다 (net/room.ts).
 */
import {
  BOSS, DAILY_MODS, ECON, ENDLESS, FOE, HERO, HERO_IDS, MAX_HERO_LEVEL, MAX_UPGRADE, REGIONS, SIEGE_RULES, SIEGE_RULES_COMPAT, SKILLS, SKILL_IDS, STAGE, STAGES, START_HEROES,
  LEVEL_PCT, UPGRADE_KEYS, dailyDef, dailyScore, isSkill, levelCost, tierOf,
  type AiLevel, type Input, type MatchConfig, type Side, type SiegeResult, type SkillId,
} from '../rules.ts';
import {
  ApiError, LOCAL_FLAGS, rejectText, specialCfg, type PvpFinish, type ReplayRow, type SiegeApi, type SoloFinish, type SpecialFinish, type SpecialKind,
} from '../net/api.ts';
import { enterLandscape, type SoundModule } from '../net/world.ts';
import { Room, QuickSearch, botFactory, cleanRoomCode, isFullDeck, newRoomCode, openRoom, type RoomMeta } from '../net/room.ts';
import { faceUrl, foeUrl, fullUrl, regionUrl, preload, sideUrl } from '../assets.ts';
import {
  NICK, UPGRADE_INFO, clock, dailyLock, endlessLock, heroLockText, heroOpen, nextStage, regionLock, stageLock, type SiegeState,
} from '../progress.ts';
import { EMOTES, runBattle, type BattleEnd, type BattleMode } from './battle.ts';
import { $, calm, closePop, confetti, confirmPop, countUp, esc, openPop, rowBurst, showScreen, toast } from './dom.ts';
import { missionView, rowText, type MissionRow, type MissionView } from '../../../../supabase/functions/_shared/missions.ts';
import { MISSIONS } from '../../../../supabase/functions/_shared/siege/missions.ts';
import { createMissionStore, missionsHtml, renderHomeMissions } from '../../../../shared/missions-ui.js';

export interface AppOpts {
  api: SiegeApi;
  state: SiegeState;
  local: boolean;
  me: { id: string; name: string };
  roomCode: string | null;
  loadSound: () => Promise<SoundModule>;
  openRanking: () => Promise<boolean>;
}

type Prep =
  | { kind: 'solo'; stage: string }
  | { kind: 'ai'; level: AiLevel }
  | { kind: 'daily' }
  | { kind: 'endless' };

/** 다시 보기에 필요한 것 (판 설정 + 입력 목록) */
interface ReplayInfo {
  cfg: MatchConfig;
  inputs: Input[];
  me: Side;
  names: [string, string];
  bg: string;
  yokai: boolean;
}
/** 밴 단계: 고르는 시간 · 손님이 방장의 답을 기다리는 시간 (ms) */
const BAN_MS = 10_000;
/** 1:1 결과가 '상대 기록을 기다림'일 때 다시 묻는 간격 (결과 화면을 보는 동안만) */
const PVP_RECHECK_MS = [3000, 5000, 8000, 15000];
const BAN_GRACE_MS = 1_500;
const BAN_GUEST_WAIT_MS = 22_000;

const AI_NAME: Record<AiLevel, string> = { easy: '쉬움', normal: '보통', hard: '어려움' };

export function startApp(o: AppOpts) {
  const { api } = o;
  let st = o.state;
  let cat = false;
  let snd: SoundModule | null = null;
  let bgmScene = 'main';
  let bgmGame = 'siege';
  const bgm = (scene: string, game = 'siege') => {
    bgmScene = scene;
    bgmGame = game;
    try {
      snd?.playBgm(game, scene);
    } catch { /* 배경음 없어도 계속 */ }
  };
  o.loadSound().then((m) => {
    snd = m;
    bgm(bgmScene, bgmGame);
  }).catch(() => {});
  const sfx = (n: string) => {
    try {
      snd?.play(n);
    } catch { /* 그대로 */ }
  };
  void api.catOwned().then((v) => {
    cat = v;
  });
  // 그림 미리 읽기 (옆모습 · 배경 첫 지역)
  preload([...HERO_IDS.map(sideUrl), regionUrl('r01')]);

  let deckIdx = 0;
  let editDecks = st.decks.map((d) => d.slice());
  let decksDirty = false;
  let selSlot = -1;
  let prep: Prep = { kind: 'solo', stage: '1-1' };

  // ---------- 🎯 오늘의 미션 (서버가 다시 돌린 판만 센다: siege-finish → _mission_add('siege'), AI 연습은 세지 않음) ----------
  const misText = (m: MissionRow) => rowText(MISSIONS, m);
  const mis = createMissionStore({
    fetch: () => api.missions(),
    empty: (day) => missionView(MISSIONS, day, {}, [], false, 0, 0, []),
    onUpdate: () => {
      if (!$('home').classList.contains('hidden')) renderHomeMissions($('homeMissions'), mis.today(), misText);
    },
  });
  void mis.refresh();
  /** 결과 창 미션 카드: 이 판을 센 값(mv) 또는 오늘 진행 */
  function showResultMissions(mv: MissionView | null) {
    const el = $('resMissions');
    if (mv) {
      mis.set(mv);
      if (mv.gained > 0) {
        sfx('coin');
        for (const id of mv.newly) {
          const m = mv.list.find((x) => x.id === id);
          if (m) toast(`🎯 미션 달성! ${misText(m)}`);
        }
      }
    }
    const v = mv ?? mis.today();
    el.innerHTML = v ? missionsHtml(mv ?? { ...v, gained: 0, newly: [] }, misText, { compact: true }) : '';
  }

  // ---------- 메인 ----------
  function renderHome() {
    $('hCoins').textContent = `🪙 ${st.coins}`;
    $('hStars').textContent = `⭐ ${st.totalStars}`;
    $('hTier').textContent = `${tierIcon(st.rating)} ${tierOf(st.rating).name} ${st.rating}`;
    $('soloNote').textContent = nextStage(st);
    const dl = dailyLock(st);
    const el = endlessLock(st);
    $('dailyBtn').classList.toggle('locked', !!dl);
    $('endlessBtn').classList.toggle('locked', !!el);
    $('dailyNote').textContent = dl ? `🔒 ${ECON.dailyRegion}지역 보스` : st.daily.best != null ? `최고 ${st.daily.best}점` : '오늘 아직 안 했어요';
    $('endlessNote').textContent = el ? `🔒 ${ECON.endlessRegion}지역 보스` : st.endlessBest > 0 ? `최고 ${clock(st.endlessBest)}` : '얼마나 버틸까요?';
    renderHomeMissions($('homeMissions'), mis.today(), misText);
    ($('hArtA') as HTMLImageElement).src = fullUrl('tiger');
    ($('hArtB') as HTMLImageElement).src = foeUrl('bigDokkaebi', true) ?? fullUrl('ox');
    const pend = api.pending();
    const pn = $('pendNote');
    pn.classList.toggle('hidden', !pend);
    if (pend) {
      pn.textContent = `보내지 못한 기록 ${pend}개 — 다시 보내는 중…`;
      void api.flush().then(async (n) => {
        if (n > 0) {
          st = await api.state();
          renderHome();
        } else pn.textContent = `보내지 못한 기록 ${api.pending()}개 — 인터넷이 이어지면 다시 보내요`;
      }).catch(() => {});
    }
  }
  function home() {
    showScreen('home');
    bgm('main');
    renderHome();
  }

  $('hSound').onclick = () => {
    try {
      snd?.openSoundSettings();
    } catch { toast('소리 설정을 열지 못했어요'); }
  };
  $('soloBtn').onclick = () => {
    enterLandscape();
    sfx('click');
    openMap();
  };
  $('pvpBtn').onclick = () => {
    enterLandscape();
    sfx('click');
    openPvp();
  };
  $('dailyBtn').onclick = () => {
    const lock = dailyLock(st);
    if (lock) return toast(lock);
    enterLandscape();
    sfx('click');
    openPrep({ kind: 'daily' });
  };
  $('endlessBtn').onclick = () => {
    const lock = endlessLock(st);
    if (lock) return toast(lock);
    enterLandscape();
    sfx('click');
    openPrep({ kind: 'endless' });
  };
  $('heroBtn').onclick = () => {
    sfx('click');
    openHeroes();
  };
  $('codexBtn').onclick = () => {
    sfx('click');
    openCodex();
  };
  $('rankBtn').onclick = async () => {
    sfx('click');
    if (!(await o.openRanking())) toast(o.local ? '테스트 모드에서는 랭킹이 없어요' : '랭킹을 열지 못했어요');
  };

  // ---------- 지도 ----------
  function openMap() {
    showScreen('map');
    $('mStars').textContent = `⭐ ${st.totalStars}`;
    $('mCoins').textContent = `🪙 ${st.coins}`;
    const box = $('regions');
    box.innerHTML = REGIONS.map((r) => {
      const lock = regionLock(st, r.no);
      const stages = [1, 2, 3].map((sub) => {
        const id = `${r.no}-${sub}`;
        const sl = stageLock(st, id);
        const stars = st.stages[id];
        const starTxt = stars == null ? '' : '★'.repeat(stars) + '☆'.repeat(3 - stars);
        return `<button class="stage${sl ? ' locked' : ''}${sub === 3 ? ' boss' : ''}${stars != null ? ' done' : ''}" type="button" data-stage="${id}" ${sl ? 'aria-disabled="true"' : ''}>
          <b>${sub === 3 ? '👹 ' : ''}${id}</b><small>${sl ? '🔒' : starTxt || '도전!'}</small></button>`;
      }).join('');
      const bg = regionUrl(r.bg);
      return `<div class="region${lock ? ' locked' : ''}" style="background-image:url('${bg}')">
        <div class="rhead"><span class="rno">${r.no}</span><b>${esc(r.name)}</b><img class="rboss" src="${foeUrl(r.boss, true) ?? ''}" alt="" /></div>
        ${lock ? `<div class="rlock">🔒 ${esc(lock)}</div>` : ''}
        <div class="rstages">${stages}</div></div>`;
    }).join('');
    box.onclick = (e) => {
      const b = (e.target as Element).closest<HTMLElement>('.stage');
      if (!b) return;
      const id = b.dataset.stage!;
      const lock = stageLock(st, id);
      if (lock) {
        toast(lock);
        return;
      }
      sfx('click');
      openPrep({ kind: 'solo', stage: id });
    };
    // 다음 판이 보이게
    const nx = box.querySelector<HTMLElement>(`[data-stage="${nextStage(st)}"]`)?.closest<HTMLElement>('.region');
    if (nx) box.scrollLeft = Math.max(0, nx.offsetLeft - 20);
  }
  $('mapBack').onclick = home;

  // ---------- 출전 준비 ----------
  /** 오늘의 도전 '정해진 덱' 이면 그 덱 (고칠 수 없다) */
  let fixedDeck: string[] | null = null;
  const foeFaces = (ids: string[]) => ids.map((id) => `<span class="foe" title="${esc(FOE[id].name)}"><img src="${foeUrl(id, false)}" alt="" /><small>${esc(FOE[id].name)}</small></span>`).join('');
  function openPrep(p: Prep) {
    prep = p;
    editDecks = st.decks.map((d) => d.slice());
    decksDirty = false;
    selSlot = -1;
    fixedDeck = null;
    showScreen('prep');
    $('heroInfo').textContent = '덱 칸을 누르고 아래 영웅을 눌러 바꿔요';
    $('pCoins').textContent = `🪙 ${st.coins}`;
    void api.catOwned().then((v) => {
      if (v !== cat) {
        cat = v;
        renderDeck();
      }
    });
    if (p.kind === 'solo') {
      const s = STAGE[p.stage];
      $('prepTitle').textContent = `${s.id} ${REGIONS[s.region - 1].name}`;
      const foes = s.pool.map(([id]) => id);
      $('prepInfo').innerHTML = `<b class="ptitle">${s.boss ? '👹 보스 성' : '🏯 요괴 성'}</b>
        <div class="foes">${foes.map((id) => `<span class="foe" title="${esc(FOE[id].name)}"><img src="${foeUrl(id, false)}" alt="" /><small>${esc(FOE[id].name)}</small></span>`).join('')}
        ${s.boss ? `<span class="foe boss"><img src="${foeUrl(s.boss, true)}" alt="" /><small>${esc(BOSS[s.boss].name)}</small></span>` : ''}</div>
        <p class="hint">${s.boss ? '1:30에 나오는 보스를 쓰러뜨려야 성문이 열려요' : '요괴 성을 무너뜨리면 승리!'}</p>
        <p class="hint starrule"><span>★ 승리</span><span>★★ 내 성 50%↑</span><span>★★★ 2분 안</span></p>
        <div class="mystars">${st.stages[s.id] != null ? `내 기록 ${'★'.repeat(st.stages[s.id])}${'☆'.repeat(3 - st.stages[s.id])}` : '첫 도전'}</div>`;
    } else if (p.kind === 'daily') {
      const def = dailyDef(st.daily.seed);
      const mod = DAILY_MODS.find((m) => m.id === def.mod)!;
      fixedDeck = def.deck;
      $('prepTitle').textContent = `오늘의 도전 · ${mod.name}`;
      const d = st.daily;
      $('prepInfo').innerHTML = `<b class="ptitle">${mod.icon} ${esc(mod.name)} <small>${esc(REGIONS[def.region - 1].name)}</small></b>
        <p class="hint">${esc(mod.desc)}<br/>모두 같은 조건: 영웅 Lv${def.level} · 강화 없음</p>
        <div class="foes">${foeFaces(def.stage.pool.map(([id]) => id))}</div>
        <p class="hint">점수 = 승리 10000 + 남은 성 체력 · 시간</p>
        <div class="bestrow"><div class="mystars">${d.best != null ? `오늘 최고 ${d.best}점` : '오늘 첫 도전'}<small>${d.plays > 0 ? `${d.plays}판 · ` : ''}${d.coins > 0 ? '오늘 엽전 받음' : `첫 판 🪙 ${ECON.dailyCoins}`}</small></div>
        <button class="btn small" type="button" id="dailyRankBtn">🏆 순위</button></div>`;
      $('dailyRankBtn').onclick = () => void openDailyRank();
      if (fixedDeck) $('heroInfo').textContent = '오늘은 모두 이 덱으로 겨뤄요';
    } else if (p.kind === 'endless') {
      $('prepTitle').textContent = '무한 방어';
      const left = Math.max(0, ECON.endlessDailyCap - st.endlessToday);
      $('prepInfo').innerHTML = `<b class="ptitle">♾️ 무한 방어</b>
        <p class="hint">끝없이 몰려오는 요괴를 오래 버텨요<br/>${ENDLESS.waveTicks / 20}초마다 더 세지고 · ${ENDLESS.bossEvery}물결마다 보스<br/>영웅 레벨 · 공통 강화 적용</p>
        <p class="hint">🪙 ${ECON.endlessTicksPerCoin / 20}초마다 엽전 1 · 오늘 ${left}개 남음</p>
        <div class="bestrow"><div class="mystars">${st.endlessBest > 0 ? `내 최고 ${clock(st.endlessBest)}` : '첫 도전'}</div>
        <button class="btn small" type="button" id="endRankBtn">🏆 랭킹</button></div>`;
      $('endRankBtn').onclick = async () => {
        if (!(await o.openRanking())) toast(o.local ? '테스트 모드에서는 랭킹이 없어요' : '랭킹을 열지 못했어요');
      };
    } else {
      $('prepTitle').textContent = `AI 연습 · ${AI_NAME[p.level]}`;
      $('prepInfo').innerHTML = `<b class="ptitle">🤖 AI 연습</b>
        <div class="seg" id="prepAi">${(['easy', 'normal', 'hard'] as AiLevel[]).map((l) => `<button type="button" data-lv="${l}" class="${l === p.level ? 'sel' : ''}">${AI_NAME[l]}</button>`).join('')}</div>
        <p class="hint">대전과 같은 규칙 (영웅 레벨 · 강화 없음)<br/>기록 · 엽전 없음</p>`;
      $('prepAi').onclick = (e) => {
        const b = (e.target as Element).closest<HTMLElement>('button');
        if (!b) return;
        prep = { kind: 'ai', level: b.dataset.lv as AiLevel };
        openPrep(prep);
      };
    }
    renderDeck();
    renderSkills('skillPick');
  }

  // ---------- 성 필살기 고르기 (출전 준비 · 대기실) ----------
  let skillSaving: Promise<unknown> | null = null;
  function renderSkills(boxId: string) {
    const box = $(boxId);
    box.innerHTML = `<div class="seg">${SKILL_IDS.map((id) => `<button type="button" data-skill="${id}" class="${id === st.skill ? 'sel' : ''}" title="${esc(SKILLS[id].desc)}">${SKILLS[id].icon} ${SKILLS[id].name}</button>`).join('')}</div>
      <small class="hint">${esc(SKILLS[st.skill].desc)}${SKILLS[st.skill].charge !== 100 ? ` (충전 ${SKILLS[st.skill].charge > 100 ? '느림' : '빠름'})` : ''}</small>`;
    box.onclick = (e) => {
      const b = (e.target as Element).closest<HTMLElement>('button[data-skill]');
      const id = b?.dataset.skill;
      if (!b || !isSkill(id) || id === st.skill) return;
      if (boxId === 'roomSkills' && room?.meta.ready) return toast('준비를 풀고 바꿔요', 1000);
      const before = st.skill;
      st = { ...st, skill: id };
      sfx('toggle');
      renderSkills(boxId);
      if (boxId === 'roomSkills' && room) {
        room.update({ skill: id });
        renderRoom();
      }
      const p = api.saveSkill(id).then((s) => {
        // 그 사이 다른 것을 또 골랐으면 그 값은 지키고 나머지만 새로
        st = { ...s, skill: st.skill };
      }).catch((err) => {
        st = { ...st, skill: before };
        toast(err instanceof ApiError ? rejectText(err.message) : '필살기를 저장하지 못했어요');
        if (document.getElementById(boxId)) renderSkills(boxId);
      }).finally(() => {
        if (skillSaving === p) skillSaving = null;
      });
      skillSaving = p;
    };
  }

  function renderDeck() {
    const deck = fixedDeck ?? editDecks[deckIdx];
    $('deckTabs').innerHTML = fixedDeck ? '<small class="hint">정해진 덱</small>' : [0, 1, 2].map((i) => `<button type="button" data-d="${i}" class="${i === deckIdx ? 'sel' : ''}">덱 ${i + 1}</button>`).join('');
    $('pool').classList.toggle('hidden', !!fixedDeck);
    const lvOf = (id: string) => (prep.kind === 'solo' || prep.kind === 'endless' ? st.levels[id] ?? 1 : prep.kind === 'daily' ? dailyDef(st.daily.seed).level : 1);
    $('deckSlots').innerHTML = deck.map((id, i) => {
      const h = HERO[id];
      const open = !!fixedDeck || heroOpen(st, id, cat);
      return `<button class="slot${i === selSlot ? ' sel' : ''}${open ? '' : ' locked'}" type="button" data-slot="${i}">
        <img src="${faceUrl(id)}" alt="" /><b class="cost">${h.cost}</b><span>${h.name}</span>${prep.kind !== 'ai' ? `<i class="lv">Lv${lvOf(id)}</i>` : ''}</button>`;
    }).join('');
    $('pool').innerHTML = HERO_IDS.map((id) => {
      const open = heroOpen(st, id, cat);
      const inDeck = deck.includes(id);
      return `<button class="hero${open ? '' : ' locked'}${inDeck ? ' in' : ''}" type="button" data-hero="${id}" title="${esc(HERO[id].name)}"><img src="${faceUrl(id)}" alt="" />${open ? '' : '<i class="lock">🔒</i>'}</button>`;
    }).join('');
    $('goBtn').toggleAttribute('disabled', !fixedDeck && !deck.every((id) => heroOpen(st, id, cat)));
  }

  function heroInfoHtml(id: string) {
    const h = HERO[id];
    const open = heroOpen(st, id, cat);
    const str = h.strong.map((x) => HERO[x]?.name ?? x).join(' · ') || '오래 싸우는 상황';
    const wk = h.weak.map((x) => HERO[x]?.name ?? x).join(' · ') || '없음';
    let html = `<b>${h.name}</b> <small>${NICK[id]} · ${h.roleName} · 기운 ${h.cost}</small><br/><span class="desc">${esc(h.desc)}</span><br/><small>💪 강함: ${esc(str)} · 😣 약함: ${esc(wk)}</small>`;
    if (!open) {
      html += `<br/><small class="locktxt">🔒 ${esc(heroLockText(id))}</small>`;
      if (id === 'cat') html += ` <button class="btn small" type="button" id="buyCat">🐱 해피코인 80개로 열기</button>`;
    }
    return html;
  }

  $('deckTabs').onclick = (e) => {
    const b = (e.target as Element).closest<HTMLElement>('button');
    if (!b) return;
    deckIdx = Number(b.dataset.d);
    selSlot = -1;
    renderDeck();
  };
  $('deckSlots').onclick = (e) => {
    const b = (e.target as Element).closest<HTMLElement>('.slot');
    if (!b) return;
    const i = Number(b.dataset.slot);
    if (fixedDeck) {
      $('heroInfo').innerHTML = heroInfoHtml(fixedDeck[i]);
      return;
    }
    selSlot = selSlot === i ? -1 : i;
    $('heroInfo').innerHTML = selSlot >= 0 ? `${heroInfoHtml(editDecks[deckIdx][i])} <small class="locktxt">👇 바꿀 영웅을 눌러요</small>` : '덱 칸을 누르고 아래 영웅을 눌러 바꿔요';
    bindBuyCat();
    renderDeck();
  };
  $('pool').onclick = (e) => {
    const b = (e.target as Element).closest<HTMLElement>('.hero');
    if (!b) return;
    const id = b.dataset.hero!;
    $('heroInfo').innerHTML = heroInfoHtml(id);
    bindBuyCat();
    if (!heroOpen(st, id, cat)) return;
    const deck = editDecks[deckIdx];
    if (selSlot < 0) {
      if (!deck.includes(id)) toast('바꿀 덱 칸을 먼저 눌러요', 1000);
      return;
    }
    const at = deck.indexOf(id);
    if (at >= 0) [deck[at], deck[selSlot]] = [deck[selSlot], deck[at]];
    else deck[selSlot] = id;
    decksDirty = true;
    selSlot = -1;
    sfx('toggle');
    renderDeck();
  };
  function bindBuyCat() {
    const b = document.getElementById('buyCat');
    if (!b) return;
    b.onclick = async () => {
      b.toggleAttribute('disabled', true);
      const r = await api.buyCat();
      toast(r.msg, 2200);
      if (r.ok) {
        cat = true;
        sfx('coin');
        $('heroInfo').innerHTML = heroInfoHtml('cat');
        renderDeck();
      } else b.toggleAttribute('disabled', false);
    };
  }
  async function saveDecksIfDirty() {
    if (!decksDirty) return true;
    try {
      st = await api.saveDecks(editDecks);
      decksDirty = false;
      return true;
    } catch (e) {
      toast(e instanceof ApiError ? rejectText(e.message) : '덱을 저장하지 못했어요');
      return false;
    }
  }
  $('prepBack').onclick = () => {
    void saveDecksIfDirty();
    if (prep.kind === 'solo') openMap();
    else if (prep.kind === 'ai') openPvp();
    else home();
  };
  let starting = false;
  $('goBtn').onclick = async () => {
    if (starting) return;
    enterLandscape();
    let deck = editDecks[deckIdx].slice();
    const mine = deck.every((id) => heroOpen(st, id, cat));
    // 정해진 덱의 날: 서버에는 내가 가진 덱을 보낸다 (판은 그날의 덱으로 바뀐다) — 내 덱에 잠긴 영웅이 있으면 처음 영웅 6명
    if (fixedDeck && !mine) deck = START_HEROES.slice();
    else if (!mine) return toast('잠긴 영웅이 덱에 있어요');
    starting = true;
    $('goBtn').toggleAttribute('disabled', true);
    // 서버가 판을 여는 동안 단추 글로 기다림을 알린다
    const goText = $('goBtn').textContent;
    $('goBtn').textContent = '준비 중…';
    try {
      await saveDecksIfDirty();
      await skillSaving;
      if (prep.kind === 'solo') await playSolo(prep.stage, deck);
      else if (prep.kind === 'ai') await playAi(prep.level, deck);
      else await playSpecial(prep.kind, deck);
    } finally {
      starting = false;
      $('goBtn').toggleAttribute('disabled', false);
      $('goBtn').textContent = goText;
    }
  };

  // ---------- 판 ----------
  async function playSolo(stage: string, deck: string[]) {
    let start;
    try {
      start = await api.start(stage, deck);
    } catch (e) {
      toast(e instanceof ApiError ? rejectText(e.message) : '서버에 이어지지 않았어요 — 잠시 뒤 다시 해 주세요');
      if (e instanceof ApiError) oldRules(e.message);
      return;
    }
    const s = STAGE[stage];
    const cfg: MatchConfig = { mode: 'solo', seed: start.seed, stage, decks: [deck, []], levels: start.levels, upgrades: start.upgrades, skills: [start.skill] };
    showScreen('');
    bgm('main');
    const end = await runBattle({ cfg, mode: { kind: 'solo', stage, region: s.region, boss: !!s.boss }, bg: s.bg, snd: () => snd, bgm: (x) => bgm(x) });
    showResult(end, { kind: 'solo', stage }, { cfg, inputs: end.inputs, me: 0, names: ['내 성', '요괴 성'], bg: s.bg, yokai: true });
    const fin = await api.finishSolo(start.run, end.inputs);
    if (fin?.state) st = fin.state;
    fillSoloReward(end, fin);
  }

  /** 오늘의 도전 · 무한 방어 */
  async function playSpecial(kind: SpecialKind, deck: string[]) {
    let start;
    try {
      start = await api.specialStart(kind, deck);
    } catch (e) {
      toast(e instanceof ApiError ? rejectText(e.message) : '서버에 이어지지 않았어요 — 잠시 뒤 다시 해 주세요');
      if (e instanceof ApiError) oldRules(e.message);
      return;
    }
    const cfg = specialCfg(kind, start, deck);
    const region = kind === 'daily' ? dailyDef(start.seed).region : REGIONS.length;
    const bg = kind === 'daily' ? REGIONS[region - 1].bg : ENDLESS.bg;
    showScreen('');
    bgm('main');
    const end = await runBattle({ cfg, mode: { kind: 'solo', stage: kind, region, boss: false, special: kind, label: kind === 'daily' ? dailyLabel(start.seed) : undefined }, bg, snd: () => snd, bgm: (x) => bgm(x) });
    showResult(end, { kind }, { cfg, inputs: end.inputs, me: 0, names: ['내 성', '요괴 성'], bg, yokai: true });
    const fin = await api.finishSpecial(start.run, end.inputs);
    if (fin?.state) st = fin.state;
    fillSpecialReward(fin);
  }

  const dailyLabel = (seed: number) => {
    const mod = DAILY_MODS.find((m) => m.id === dailyDef(seed).mod);
    return mod ? `${mod.icon} ${mod.name}` : '';
  };

  /** 다시 보기: 판 화면으로 갔다가 끝나면(나가면) back */
  async function watchReplay(rp: ReplayInfo, back: () => void) {
    // 보는 동안 재대결이 열려 판 화면이 겹치지 않게 '판 중'으로 둔다 (방장은 끝난 뒤 다시 확인, 손님은 방장이 다시 보내는 'go' 를 받는다)
    const wasPlaying = playing;
    playing = true;
    showScreen('');
    bgm('main');
    try {
      await runBattle({ cfg: rp.cfg, mode: { kind: 'replay', me: rp.me, names: rp.names, inputs: rp.inputs, yokai: rp.yokai }, bg: rp.bg, snd: () => snd, bgm: (x) => bgm(x) });
    } catch {
      $('battle').classList.add('hidden');
      document.body.classList.remove('in-game');
      toast('다시 보기를 열지 못했어요');
    }
    playing = wasPlaying;
    back();
    if (room && !playing) void maybeOpen();
  }

  async function playAi(level: AiLevel, deck: string[]) {
    // AI 덱: 해금한 영웅 수와 상관없이 처음 6 + 레벨에 따라 조금 섞는다
    const pool = level === 'easy' ? ['rat', 'ox', 'tiger', 'rabbit', 'dragon', 'snake'] : HERO_IDS.filter((id) => id !== 'cat');
    const seed = (Math.random() * 2 ** 31) >>> 0;
    const aiDeck = shuffle(pool.slice(), seed).slice(0, 6);
    // AI 의 성 필살기: 쉬움은 천둥 북, 나머지는 씨앗으로 하나
    const aiSkill: SkillId = level === 'easy' ? 'drum' : SKILL_IDS[(seed >>> 8) % SKILL_IDS.length];
    const cfg: MatchConfig = { mode: 'pvp', seed, decks: [deck, aiDeck], skills: [st.skill, aiSkill] };
    showScreen('');
    bgm('main');
    const bg = REGIONS[seed % 12].bg;
    const end = await runBattle({ cfg, mode: { kind: 'ai', level }, bg, snd: () => snd, bgm: (x) => bgm(x) });
    if (end.left) {
      openPvp();
      return;
    }
    showResult(end, { kind: 'ai', level }, { cfg, inputs: end.inputs, me: 0, names: ['내 성', `AI ${AI_NAME[level]}`], bg, yokai: false });
  }

  // ---------- 결과 ----------
  type ResultCtx = { kind: 'solo'; stage: string } | { kind: 'ai'; level: AiLevel } | { kind: 'pvp'; me: Side; names: [string, string] } | { kind: 'daily' } | { kind: 'endless' };
  let lastCtx: ResultCtx | null = null;
  let lastReplay: ReplayInfo | null = null;

  function showResult(end: BattleEnd, ctx: ResultCtx, rp: ReplayInfo | null) {
    lastCtx = ctx;
    lastReplay = rp && !end.void && rp.inputs.length ? rp : null;
    $('resReplay').classList.toggle('hidden', !lastReplay);
    showScreen('result');
    const r = end.result;
    const me: Side = ctx.kind === 'pvp' ? ctx.me : 0;
    const endless = ctx.kind === 'endless';
    const won = r.winner === me || endless;
    const draw = r.winner === -1;
    const band = $('resBand');
    band.className = `resband ${end.void ? 'draw' : won ? 'win' : draw ? 'draw' : 'lose'}`;
    $('resTitle').textContent = endless ? `${clock(r.ticks)} 버텼어요!` : end.void ? '무효' : won ? '승리!' : draw ? '무승부' : '패배';
    if (ctx.kind === 'solo' && won) {
      // 별이 하나씩 쾅 찍힌다
      $('resStars').innerHTML = [0, 1, 2].map((i) => `<i class="${i < r.stars ? 'on' : 'off'}" style="--i:${i}">${i < r.stars ? '★' : '☆'}</i>`).join('');
      if (!calm()) for (let i = 0; i < r.stars; i++) window.setTimeout(() => !$('result').classList.contains('hidden') && lastCtx === ctx && sfx('click'), 380 + i * 220);
    } else if (ctx.kind === 'daily') {
      $('resStars').innerHTML = `<b data-n="${dailyScore(r)}">${dailyScore(r)}</b>점`;
      countUp($('resStars').querySelector<HTMLElement>('b'), 900);
    } else $('resStars').textContent = endless ? `물결 ${r.wave ?? 1}` : '';
    if (won && !end.void) confetti($('result'), ctx.kind === 'solo' && r.stars === 3 ? 56 : 36);
    else $('result').querySelector('.cheer')?.remove();
    try {
      snd?.playBgm('common', won ? 'win' : 'lose');
    } catch { /* 그대로 */ }
    const opp = (1 - me) as Side;
    const oppName = ctx.kind === 'ai' ? `AI ${AI_NAME[ctx.level]}` : ctx.kind === 'pvp' ? ctx.names[opp] : '요괴 성';
    const bar = (s: Side, name: string, cls: string) => {
      const [hp, max] = r.castle[s];
      return `<div class="cline ${cls}"><span data-nobrand>${esc(name)}</span><div class="hpbar"><i style="width:${max ? ((hp / max) * 100).toFixed(1) : 0}%"></i><b>${hp} / ${max}</b></div></div>`;
    };
    $('resCastles').innerHTML = bar(me, '내 성', 'cme') + (endless ? '' : bar(opp, oppName, 'cfoe')) + `<small class="rtime">${endless ? '' : `⏱ ${Math.floor(r.ticks / 1200)}:${String(Math.floor((r.ticks % 1200) / 20)).padStart(2, '0')}${r.overtime ? ' (연장)' : ''}`}${r.quitBy != null && r.quitBy >= 0 ? `${endless ? '' : ' · '}${r.quitBy !== me ? '상대 항복' : ctx.kind === 'pvp' ? '항복' : '그만둠'}` : ''}</small>`;
    $('resTip').innerHTML = ctx.kind !== 'pvp' && !won && !draw && !end.void ? loseTip(r, me, end.inputs, ctx.kind === 'ai' || ctx.kind === 'daily', ctx.kind !== 'ai') : '';
    $('resMissions').innerHTML = '';
    $('resReward').innerHTML = ctx.kind === 'ai' ? '<small class="hint">AI 연습은 기록 · 엽전이 없어요</small>' : end.void ? '<small class="hint">기록되지 않았어요</small>' : '<small class="hint">기록 보내는 중…</small>';
    // 활약상
    const stats = r.heroes[me];
    const ids = Object.keys(stats).filter((id) => HERO[id]).sort((a, b) => score(stats[b]) - score(stats[a]));
    const mvp = me === 0 ? r.mvp[0] : ids[0] && score(stats[ids[0]]) > 0 ? ids[0] : null;
    $('resStats').innerHTML = `<tr><th></th><th>피해</th><th>성</th><th>처치</th><th>소환</th></tr>` + (ids.length
      ? ids.map((id) => {
        const s = stats[id];
        return `<tr class="${id === mvp ? 'mvp' : ''}"><td><img src="${faceUrl(id)}" alt="" />${HERO[id].name}${id === mvp ? ' <em>일등공신</em>' : ''}</td><td>${s.dmgUnits}</td><td>${s.dmgCastle}</td><td>${s.kills}</td><td>${s.summons}</td></tr>`;
      }).join('')
      : '<tr><td colspan="5" class="hint">소환한 영웅이 없어요</td></tr>');
    // 버튼
    const next = ctx.kind === 'solo' && won ? STAGES[STAGE[ctx.stage].index + 1] : null;
    $('resNext').classList.add('hidden');
    $('resNext').classList.remove('primary');
    $('resAgain').classList.add('primary');
    $('resNext').dataset.stage = next?.id ?? '';
    $('resAgain').textContent = ctx.kind === 'pvp' ? '⚔️ 재대결' : '다시하기 ▶';
    $('resMain').textContent = ctx.kind === 'pvp' ? '대기실로' : '🏠 메인으로';
    $('resAgain').toggleAttribute('disabled', ctx.kind === 'pvp' && !room);
  }
  /** 서버 규칙 판본이 바뀌었으면 새로고침을 권한다 */
  function oldRules(why?: string) {
    if (!why?.includes('old rules')) return;
    void confirmPop('새 버전이 나왔어요', '새로고침하면 바뀐 규칙으로 할 수 있어요.', '🔄 새로고침', '나중에').then((ok) => ok && location.reload());
  }
  const score = (s: { dmgUnits: number; dmgCastle: number; kills: number }) => s.dmgUnits + s.dmgCastle * 2 + s.kills * 30;

  /**
   * 졌을 때: 왜 졌는지 한 줄 + 다음에 해 볼 것 하나.
   * 서툰 사람 봇(아무 카드나 2~4초마다)으로 2-1 승률: 그대로 23 % · 단지 2번 키우면 70 % · + 천둥 북 83 % · 레벨 3 은 27 %
   * → 단지 → 북 → 자주 부르기 → 레벨 순서로 권한다.
   */
  function loseTip(r: SiegeResult, me: Side, inputs: readonly Input[], ai = false, yokai = !ai): string {
    const mine = inputs.filter((i) => i[1] === me);
    const n = (k: string) => mine.filter((i) => i[2] === k).length;
    const why = r.quitBy === me ? '그만두어서 졌어요' : r.castle[me][0] <= 0 ? (yokai ? '요괴가 내 성을 무너뜨렸어요' : '상대가 내 성을 무너뜨렸어요') : '시간 끝 — 성 체력이 더 많이 남은 쪽이 이겼어요';
    // AI 연습은 영웅 레벨이 적용되지 않으므로 레벨 대신 덱을 권한다
    const last = ai
      ? yokai ? '💡 요괴에 강한 영웅으로 <b>덱</b>을 바꿔 봐요' : '💡 상대 영웅에 강한 영웅으로 <b>덱</b>을 바꿔 봐요'
      : '💡 <b>🦸 영웅</b> 메뉴에서 레벨을 올려 봐요';
    const tip = n('jar') === 0
      ? '💡 기운이 남으면 <b>단지</b>부터 키워요 — 기운이 더 빨리 차요'
      : n('drum') === 0
        ? `💡 <b>${SKILLS[st.skill].name}</b>이 차면 바로 눌러요`
        : n('summon') < 12
          ? '💡 기운이 찰 때마다 바로 <b>영웅</b>을 불러요'
          : last;
    return `<span class="why">${why}</span><span class="tip">${tip}</span>`;
  }

  function fillSoloReward(end: BattleEnd, fin: SoloFinish | null) {
    const el = $('resReward');
    if (!fin) {
      el.innerHTML = '<small class="hint">기록을 보내지 못했어요 — 기기에 두었다가 다시 보내요</small>';
      return;
    }
    if (!fin.ok) {
      el.innerHTML = `<small class="hint">${esc(rejectText(fin.reason ?? ''))}</small>`;
      oldRules(fin.reason);
      return;
    }
    const bits = [`<div class="coins">🪙 <b class="cnt" data-n="${fin.coins}" data-pre="+">+${fin.coins}</b> <small>엽전</small></div>`];
    if (fin.firstClear) bits.push('<span class="tag">첫 클리어!</span>');
    if (fin.newStars > 0) bits.push(`<span class="tag">새 별 +${fin.newStars}</span>`);
    if (fin.unlocked && HERO[fin.unlocked]) bits.push(`<div class="unlock"><img src="${faceUrl(fin.unlocked)}" alt="" /> ${HERO[fin.unlocked].name} 영웅이 합류했어요!</div>`);
    if (fin.gotCoin) bits.push('<span class="tag">해피코인 +1</span>');
    if (fin.codexNew.length) bits.push(`<small class="hint">도감에 ${fin.codexNew.length}개가 새로 실렸어요</small>`);
    el.innerHTML = bits.join(' ');
    countUp(el.querySelector<HTMLElement>('.cnt'));
    showResultMissions(fin.missions);
    if (fin.unlocked) sfx('survChest');
    const nx = $('resNext');
    if (end.result.winner === 0 && nx.dataset.stage && !stageLock(st, nx.dataset.stage)) {
      // 이겼으면 '다음 판'이 큰 버튼 (다시하기는 옆의 보통 버튼)
      nx.classList.remove('hidden');
      nx.classList.add('primary');
      $('resAgain').classList.remove('primary');
      $('resAgain').textContent = '다시하기';
    }
  }

  function fillSpecialReward(fin: SpecialFinish | null) {
    const el = $('resReward');
    if (!fin) {
      el.innerHTML = '<small class="hint">기록을 보내지 못했어요 — 기기에 두었다가 다시 보내요</small>';
      return;
    }
    if (!fin.ok) {
      el.innerHTML = `<small class="hint">${esc(rejectText(fin.reason ?? ''))}</small>`;
      oldRules(fin.reason);
      return;
    }
    const daily = fin.kind === 'daily';
    const show = (v: number) => (daily ? `${v}점` : clock(v));
    const bits: string[] = [];
    if (fin.coins) bits.push(`<div class="coins">🪙 <b class="cnt" data-n="${fin.coins}" data-pre="+">+${fin.coins}</b> <small>엽전</small></div>`);
    if (fin.improved && fin.best > 0) bits.push(`<span class="tag">${daily ? '오늘 내 최고!' : '새 기록!'}</span>`);
    else if (fin.improved) { /* 0점 · 0초는 자랑할 기록이 아니다 */ }
    else bits.push(`<small class="hint">${daily ? '오늘 ' : ''}내 최고 ${show(fin.best)}</small>`);
    if (fin.place != null && fin.total != null && !o.local) bits.push(`<span class="tag">${daily ? '오늘 ' : ''}${fin.place}등 / ${fin.total}명</span>`);
    if (!fin.coins) bits.push(`<small class="hint">${daily ? '오늘의 도전 엽전은 하루 한 번이에요' : st.endlessToday >= ECON.endlessDailyCap ? '오늘 무한 방어 엽전은 다 받았어요' : '30초 안에 그만두면 엽전이 없어요'}</small>`);
    el.innerHTML = bits.join(' ');
    countUp(el.querySelector<HTMLElement>('.cnt'));
    if (fin.improved) sfx('survLevel');
  }

  function fillPvpReward(fin: PvpFinish | null, me?: Side, mine?: number) {
    const el = $('resReward');
    // 서버에 기록된 결과가 이 기기 결과와 다르면(예: 화면을 잠가 상대 기기가 나를 항복 처리) 서버 쪽으로 다시 그린다
    if (fin?.ok && fin.done && me !== undefined && fin.winner !== mine && fin.winner >= -1 && fin.winner <= 1) {
      const won = fin.winner === me, draw = fin.winner === -1;
      $('resBand').className = `resband ${won ? 'win' : draw ? 'draw' : 'lose'}`;
      $('resTitle').textContent = won ? '승리!' : draw ? '무승부' : '패배';
    }
    if (!fin) {
      el.innerHTML = '<small class="hint">기록을 보내지 못했어요 — 기기에 두었다가 다시 보내요</small>';
      return;
    }
    if (!fin.ok) {
      el.innerHTML = `<small class="hint">${esc(rejectText(fin.reason ?? ''))}</small>`;
      oldRules(fin.reason);
      return;
    }
    if (fin.disputed) {
      el.innerHTML = '<small class="hint">두 기기의 기록이 서로 달라 이 판은 기록하지 않았어요</small>';
      return;
    }
    if (fin.pending) {
      el.innerHTML = '<small class="hint">상대 기록을 기다리는 중이에요 — 확인되면 점수 · 엽전이 들어와요</small>';
      return;
    }
    const bits: string[] = [];
    if (fin.coins) bits.push(`<div class="coins">🪙 <b class="cnt" data-n="${fin.coins}" data-pre="+">+${fin.coins}</b> <small>엽전</small></div>`);
    if (fin.gotCoin) bits.push('<span class="tag">해피코인 +1</span>');
    if (fin.rating != null && fin.delta) bits.push(`<span class="tag">${fin.delta > 0 ? '+' : ''}${fin.delta}점 → ${fin.rating}</span>`);
    if (!bits.length) bits.push(o.local ? '<small class="hint">테스트 모드라 기록하지 않아요</small>' : '<small class="hint">기록했어요</small>');
    el.innerHTML = bits.join(' ');
    countUp(el.querySelector<HTMLElement>('.cnt'));
    if (o.local) return;
    // 처음 기록한 보고만 미션 값이 온다 — 나중 보고(상대가 먼저 기록)는 오늘 진행을 다시 받아 보인다
    if (fin.missions) showResultMissions(fin.missions);
    else void mis.refresh().then(() => showResultMissions(null));
  }

  $('resMain').onclick = () => {
    if (lastCtx?.kind === 'pvp' && room) {
      showScreen('room');
      renderRoom();
      return;
    }
    if (lastCtx?.kind === 'solo') openMap();
    else if (lastCtx?.kind === 'ai') openPvp();
    else home();
  };
  $('resReplay').onclick = () => {
    const rp = lastReplay;
    if (!rp) return;
    enterLandscape();
    void watchReplay(rp, () => showScreen('result'));
  };
  $('resNext').onclick = () => {
    const id = $('resNext').dataset.stage;
    if (id) openPrep({ kind: 'solo', stage: id });
  };
  $('resAgain').onclick = () => {
    enterLandscape();
    if (!lastCtx) return home();
    if (lastCtx.kind === 'solo') openPrep({ kind: 'solo', stage: lastCtx.stage });
    else if (lastCtx.kind === 'ai') openPrep({ kind: 'ai', level: lastCtx.level });
    else if (lastCtx.kind === 'pvp') askRematch();
    else openPrep({ kind: lastCtx.kind });
  };

  // ---------- 영웅 ----------
  function openHeroes() {
    showScreen('heroes');
    renderHeroes();
  }
  function renderHeroes() {
    $('eCoins').textContent = `🪙 ${st.coins}`;
    $('heroList').innerHTML = HERO_IDS.map((id) => {
      const h = HERO[id];
      const open = heroOpen(st, id, cat);
      const L = st.levels[id] ?? 1;
      const pct = 100 + LEVEL_PCT * (L - 1);
      const cost = L < MAX_HERO_LEVEL ? levelCost(L) : 0;
      return `<div class="hrow${open ? '' : ' locked'}" data-row="${id}">
        <img src="${faceUrl(id)}" alt="" />
        <div class="hmain"><b>${h.name} <small>${NICK[id]} · ${h.roleName}</small></b>
          <small>체력 ${Math.floor((h.hp * pct) / 100)} · 공격 ${Math.floor((h.atk * pct) / 100)} · 기운 ${h.cost}</small>
          ${open ? '' : `<small class="locktxt">🔒 ${esc(heroLockText(id))}</small>`}</div>
        <span class="lv">Lv ${L}</span>
        ${open ? (cost ? `<button class="btn small lvup" type="button" data-hero="${id}" ${st.coins < cost ? 'disabled' : ''}>⬆ 🪙${cost}</button>` : '<span class="maxtag">최고</span>') : id === 'cat' ? `<button class="btn small" type="button" data-cat="1">🐱 열기</button>` : ''}
      </div>`;
    }).join('');
    $('upList').innerHTML = UPGRADE_KEYS.map((k) => {
      const v = st.upgrades[k];
      const info = UPGRADE_INFO[k];
      const cost = v < MAX_UPGRADE ? ECON.upgradeStep * (v + 1) : 0;
      return `<div class="uprow" data-row="${k}"><span class="ic">${info.icon}</span><div class="hmain"><b>${info.name}</b><small>${info.per}씩 · ${v}/${MAX_UPGRADE}</small></div>
        ${cost ? `<button class="btn small" type="button" data-up="${k}" ${st.coins < cost ? 'disabled' : ''}>⬆ 🪙${cost}</button>` : '<span class="maxtag">최고</span>'}</div>`;
    }).join('');
  }
  $('heroList').onclick = async (e) => {
    const b = (e.target as Element).closest<HTMLButtonElement>('button');
    if (!b) return;
    if (b.dataset.cat) {
      const r = await api.buyCat();
      toast(r.msg, 2200);
      if (r.ok) cat = true;
      renderHeroes();
      return;
    }
    b.disabled = true;
    const id = b.dataset.hero!;
    let up = false;
    try {
      st = await api.levelUp(id);
      sfx('survLevel');
      up = true;
    } catch (err) {
      toast(err instanceof ApiError ? rejectText(err.message) : '레벨을 올리지 못했어요');
    }
    renderHeroes();
    if (up) rowBurst($('heroList').querySelector(`[data-row="${id}"]`), 'Lv +1');
  };
  $('upList').onclick = async (e) => {
    const b = (e.target as Element).closest<HTMLButtonElement>('button');
    if (!b) return;
    b.disabled = true;
    const key = b.dataset.up!;
    let up = false;
    try {
      st = await api.upgrade(key as never);
      sfx('survLevel');
      up = true;
    } catch (err) {
      toast(err instanceof ApiError ? rejectText(err.message) : '강화하지 못했어요');
    }
    renderHeroes();
    if (up) rowBurst($('upList').querySelector(`[data-row="${key}"]`), '+1');
  };
  $('heroBack').onclick = home;

  // ---------- 도감 ----------
  let codexTab = 'hero';
  function openCodex() {
    showScreen('codex');
    renderCodex();
  }
  function renderCodex() {
    for (const b of $('codexTabs').querySelectorAll<HTMLElement>('button')) b.classList.toggle('sel', b.dataset.tab === codexTab);
    let items: { id: string; name: string; img: string; seen: boolean }[];
    if (codexTab === 'hero') items = HERO_IDS.map((id) => ({ id, name: HERO[id].name, img: faceUrl(id), seen: heroOpen(st, id, cat) }));
    else if (codexTab === 'foe') items = Object.keys(FOE).map((id) => ({ id, name: FOE[id].name, img: foeUrl(id, false) ?? '', seen: st.codex.foes.includes(id) }));
    else items = REGIONS.map((r) => ({ id: r.boss, name: BOSS[r.boss].name, img: foeUrl(r.boss, true) ?? '', seen: st.codex.bosses.includes(r.boss) }));
    $('codexGrid').innerHTML = items.map((it) => `<button class="ctile${it.seen ? '' : ' unseen'}" type="button" data-id="${it.id}"><img src="${it.img}" alt="" /><small>${it.seen ? esc(it.name) : '???'}</small></button>`).join('');
    const n = items.filter((x) => x.seen).length;
    $('codexInfo').innerHTML = `<b class="ptitle">${codexTab === 'hero' ? '영웅' : codexTab === 'foe' ? '요괴' : '보스'} ${n} / ${items.length}</b><p class="hint">눌러서 자세히 봐요 · 그림자는 아직 못 만났어요</p>`;
  }
  $('codexTabs').onclick = (e) => {
    const b = (e.target as Element).closest<HTMLElement>('button');
    if (!b) return;
    codexTab = b.dataset.tab!;
    renderCodex();
  };
  $('codexGrid').onclick = (e) => {
    const b = (e.target as Element).closest<HTMLElement>('.ctile');
    if (!b) return;
    const id = b.dataset.id!;
    const seen = !b.classList.contains('unseen');
    const info = $('codexInfo');
    if (!seen) {
      info.innerHTML = `<b class="ptitle">???</b><p class="hint">${codexTab === 'hero' ? esc(heroLockText(id)) : '혼자하기에서 만나면 도감에 실려요'}</p>`;
      return;
    }
    if (codexTab === 'hero') info.innerHTML = `<div class="cbig"><img src="${fullUrl(id)}" alt="" /></div>${heroInfoHtml(id)}`;
    else if (codexTab === 'foe') {
      const f = FOE[id];
      info.innerHTML = `<div class="cbig"><img src="${foeUrl(id, false)}" alt="" /></div><b>${esc(f.name)}</b>${f.air ? ' <span class="tag">하늘</span>' : ''}<br/><span class="desc">${esc(f.desc)}</span><br/><small>잘 듣는 영웅: ${f.good.map((x) => HERO[x]?.name ?? x).join(' · ')}</small>`;
    } else {
      const bs = BOSS[id];
      const r = REGIONS.find((x) => x.boss === id)!;
      info.innerHTML = `<div class="cbig"><img src="${foeUrl(id, true)}" alt="" /></div><b>${esc(bs.name)}</b> <small>${r.no}지역 보스</small><br/><span class="desc">${esc(bs.desc)}</span>`;
    }
  };
  $('codexBack').onclick = home;

  // ---------- 1:1 대전 메뉴 ----------
  let aiLevel: AiLevel = 'normal';
  function openPvp() {
    showScreen('pvp');
    bgm('main');
    $('vTier').textContent = `${tierIcon(st.rating)} ${tierOf(st.rating).name} ${st.rating} · ${st.wins}승 ${st.losses}패`;
  }
  $('pvpBack').onclick = home;
  $('replayBtn').onclick = () => {
    sfx('click');
    void openReplays();
  };

  // ---------- 다시 보기 목록 (빠른 대전: 내 최근 대전 · 상위권 대전) ----------
  async function openReplays() {
    let list;
    try {
      list = await api.replayList();
    } catch (e) {
      toast(e instanceof ApiError ? rejectText(e.message) : '다시 보기 목록을 받지 못했어요');
      return;
    }
    const when = (at: string) => {
      const d = new Date(at);
      return Number.isNaN(d.getTime()) ? '' : `${d.getMonth() + 1}/${d.getDate()} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
    };
    const row = (r: ReplayRow) => {
      const mark = (s: number) => (r.winner === s ? '👑 ' : '');
      const old = r.rules !== SIEGE_RULES && !SIEGE_RULES_COMPAT.includes(r.rules);
      return `<button class="reprow" type="button" data-match="${esc(r.match)}" ${old ? 'disabled' : ''}>
        <span class="who" data-nobrand>${mark(0)}${esc(r.names[0])} <i>vs</i> ${mark(1)}${esc(r.names[1])}</span>
        <small>${r.place != null ? `${r.place}위 · ` : ''}${clock(r.ticks)} · ${when(r.at)}${old ? ' · 이전 버전' : ''}</small><b>▶</b></button>`;
    };
    const sec = (title: string, rows: ReplayRow[], empty: string) => `<b class="ptitle">${title}</b>${rows.length ? rows.map(row).join('') : `<p class="hint">${empty}</p>`}`;
    const { el } = openPop(`<h2>🎬 다시 보기</h2><div class="replist">
      ${sec('내 최근 대전', list.mine, o.local ? '테스트 모드: 이 기기에서 한 1:1 대전이 여기 보여요' : '빠른 대전을 하면 여기 보여요')}
      ${o.local ? '' : sec('상위권 대전', list.top, '아직 보관된 대전이 없어요')}</div>
      <div class="row2"><button class="btn" type="button" data-close>닫기</button></div>`, { wide: true });
    el.querySelector('.replist')!.addEventListener('click', async (e) => {
      const b = (e.target as Element).closest<HTMLButtonElement>('.reprow');
      if (!b || b.disabled) return;
      b.disabled = true;
      try {
        const d = await api.replayGet(b.dataset.match!);
        if (d.rules !== SIEGE_RULES && !SIEGE_RULES_COMPAT.includes(d.rules)) return toast('이전 버전의 대전이라 다시 볼 수 없어요');
        if (!isFullDeck(d.decks[0]) || !isFullDeck(d.decks[1]) || !d.inputs.length) return toast('다시 볼 수 없는 대전이에요');
        closePop();
        enterLandscape();
        const cfg: MatchConfig = { mode: 'pvp', seed: d.seed, decks: d.decks, skills: d.skills, bans: d.bans };
        void watchReplay({ cfg, inputs: d.inputs, me: d.me === 1 ? 1 : 0, names: d.names, bg: REGIONS[d.seed % 12].bg, yokai: false }, openPvp);
      } catch (err) {
        toast(err instanceof ApiError ? rejectText(err.message) : '다시 보기를 받지 못했어요');
      } finally {
        b.disabled = false;
      }
    });
  }

  // ---------- 오늘의 도전 순위 ----------
  async function openDailyRank() {
    let rk;
    try {
      rk = await api.dailyRanking();
    } catch (e) {
      toast(e instanceof ApiError ? rejectText(e.message) : '순위를 받지 못했어요');
      return;
    }
    const rows = rk.top.map((r) => `<div class="rankrow${r.me ? ' me' : ''}"><b>${r.place}</b><span data-nobrand>${esc(r.nickname)}</span><em>${r.score}점</em></div>`).join('');
    openPop(`<h2>🏆 오늘의 도전 순위</h2><p class="body">${esc(rk.day)} · ${rk.total}명${rk.mine ? ` · 나 ${rk.mine.place}등 (${rk.mine.score}점)` : ''}</p>
      <div class="ranklist">${rows || '<p class="hint">아직 기록이 없어요 — 첫 기록을 남겨 봐요!</p>'}</div>
      <div class="row2"><button class="btn" type="button" data-close>닫기</button></div>`, { wide: true });
  }

  $('aiLevels').onclick = (e) => {
    const b = (e.target as Element).closest<HTMLElement>('button');
    if (!b) return;
    aiLevel = b.dataset.lv as AiLevel;
    for (const x of $('aiLevels').querySelectorAll('button')) x.classList.toggle('sel', x === b);
  };
  $('aiBtn').onclick = () => {
    enterLandscape();
    openPrep({ kind: 'ai', level: aiLevel });
  };
  $('makeRoomBtn').onclick = () => {
    enterLandscape();
    void enterRoom(newRoomCode(), 'friend');
  };
  $('joinRoomBtn').onclick = () => {
    enterLandscape();
    const code = cleanRoomCode(($('roomCodeIn') as HTMLInputElement).value);
    if (code.length < 4) return toast('방 코드를 확인해 주세요');
    void enterRoom(code, 'friend');
  };
  $('quickBtn').onclick = () => {
    enterLandscape();
    void startQuick();
  };

  // ---------- 빠른 대전 ----------
  let quick: QuickSearch | null = null;
  let quickTimer = 0;
  async function startQuick() {
    if (quick) return;
    showScreen('room');
    room = null;
    $('roomTitle').textContent = '빠른 대전';
    $('roomCodePill').textContent = '상대 찾는 중';
    $('seats').innerHTML = seatHtml({ id: o.me.id, name: o.me.name, deck: st.decks[deckIdx], ready: true, at: 0, rating: st.rating, rules: 0 }, true) + '<div class="seat empty"><div class="spin">🔍</div><b>상대를 찾는 중…</b><small id="qCount"></small></div>';
    $('roomReady').classList.add('hidden');
    $('roomInvite').classList.add('hidden');
    $('roomAi').classList.add('hidden');
    renderRoomDecks();
    renderSkills('roomSkills');
    $('roomStatus').textContent = '점수가 비슷한 상대를 찾고 있어요';
    $('roomEmos').innerHTML = '';
    const q = new QuickSearch(o.local, { id: o.me.id, name: o.me.name, rating: st.rating }, (_opp, code) => {
      clearInterval(quickTimer);
      quick = null;
      toast('상대를 찾았어요!', 1200);
      sfx('turn');
      void enterRoom(code, 'quick');
    }, (n) => {
      const el = document.getElementById('qCount');
      if (el) el.textContent = `기다리는 사람 ${Math.max(0, n - 1)}명`;
    });
    quick = q;
    const t0 = Date.now();
    quickTimer = window.setInterval(() => {
      const s = Math.floor((Date.now() - t0) / 1000);
      $('roomStatus').textContent = s >= 30 ? `${s}초 — 점수 범위를 넓혀서 찾는 중` : `${s}초 — 점수가 비슷한 상대를 찾는 중`;
      if (s >= 60) $('roomAi').classList.remove('hidden');
    }, 1000);
    try {
      await q.start();
    } catch {
      if (quick !== q) return; // 이미 그만둔(또는 새로 시작한) 찾기
      clearInterval(quickTimer);
      quick = null;
      toast('대기열에 들어가지 못했어요 — 인터넷을 확인해 주세요');
      openPvp();
    }
  }
  async function stopQuick() {
    clearInterval(quickTimer);
    const q = quick;
    quick = null;
    await q?.stop();
  }

  // ---------- 대기실 ----------
  let room: Room | null = null;
  let roomMode: 'friend' | 'quick' = 'friend';
  let roomDeck = 0;
  /** 지금 판 (방장이 연 판 번호) */
  let match: { id: string; seed: number; decks: [string[], string[]]; names: [string, string] } | null = null;
  let playing = false;
  let goTimer = 0;
  /** 방장이 밴 결과('bs')를 다시 보내는 타이머 */
  let bsTimer = 0;
  let rematch = { me: '', peer: '' };
  let roomOff: (() => void)[] = [];
  /** 상대와 규칙 판본이 다르다는 안내를 이 방에서 이미 띄웠나 */
  let rulesTold = false;

  /**
   * 상대 기기의 규칙 판본이 내 SIEGE_RULES 와 다르면 판을 열지 않는다 (같은 입력이 기기마다 다른 결과 → 어긋남).
   * 빠른 대전은 pairUp 이 같은 판본끼리만 짝짓는다. 안내는 방마다 한 번.
   */
  function rulesDiffer(peer: RoomMeta): boolean {
    if (peer.rules === SIEGE_RULES) return false;
    if (!rulesTold) {
      rulesTold = true;
      void confirmPop('상대와 버전이 달라요', '둘 다 새로고침한 뒤 다시 들어와 주세요.', '🔄 새로고침', '나중에').then((ok) => ok && location.reload());
    }
    return true;
  }

  /** 들어가는 중에 나가면(leaveRoom) 바뀐다: 늦게 이어진 방에 말없이 앉아 있지 않게 */
  let entering = 0;
  async function enterRoom(code: string, mode: 'friend' | 'quick') {
    await leaveRoom();
    const turn = ++entering;
    roomMode = mode;
    roomDeck = deckIdx;
    showScreen('room');
    $('roomTitle').textContent = mode === 'quick' ? '빠른 대전' : '친구와 대전';
    $('roomCodePill').textContent = mode === 'quick' ? '상대를 찾았어요' : `방 코드 ${code}`;
    $('roomReady').classList.remove('hidden');
    $('roomInvite').classList.toggle('hidden', mode === 'quick');
    $('roomAi').classList.add('hidden');
    $('roomStatus').textContent = '방에 들어가는 중…';
    $('seats').innerHTML = '';
    const meta: RoomMeta = { id: o.me.id, name: o.me.name, deck: st.decks[roomDeck].slice(), ready: mode === 'quick', at: Date.now(), rating: st.rating, rules: SIEGE_RULES, skill: st.skill };
    rulesTold = false;
    try {
      const r = await openRoom(o.local, code, meta, LOCAL_FLAGS.bot && mode === 'friend' ? botFactory() : undefined);
      if (turn !== entering) { void r.leave(); return; }
      room = r;
    } catch {
      if (turn !== entering) return;
      toast('방에 들어가지 못했어요 — 다시 해 주세요');
      openPvp();
      return;
    }
    const r = room!;
    if (mode === 'friend') {
      const url = new URL(location.href);
      url.searchParams.set('room', code);
      history.replaceState(null, '', url.href);
    }
    roomOff.push(r.onPresence(() => {
      renderRoom();
      maybeOpen();
    }));
    roomOff.push(r.on((m) => {
      if (m.t === 'go') void onGo(m);
      else if (m.t === 'ls' && match && m.m === match.id) {
        clearInterval(goTimer);
        clearInterval(bsTimer);
      }
      else if (m.t === 'rm' && match && m.m === match.id) {
        rematch.peer = match.id;
        toast('상대가 재대결을 원해요!', 1500);
        maybeRematch();
      } else if (m.t === 'emo' && !playing) {
        const p = r.peer();
        if (p) toast(`${p.name}: ${EMOTES[Number(m.e)] ?? ''}`, 1200, true);
      } else if (m.t === 'bye' && !playing) renderRoom();
    }));
    if (mode === 'quick') {
      // 짝 맞추는 사이 다른 사람이 끼어들면 기기마다 짝이 엇갈려 혼자 남을 수 있다 → 15초 안에 상대가 안 보이면 다시 찾는다
      const t = window.setTimeout(() => {
        if (room !== r || playing || r.peer()) return;
        toast('상대가 들어오지 않아 다시 찾아요', 1500);
        void leaveRoom().then(() => startQuick());
      }, 15000);
      roomOff.push(() => clearTimeout(t));
    }
    renderRoom();
    void maybeOpen();
  }

  async function leaveRoom() {
    entering++;
    clearInterval(goTimer);
    clearInterval(bsTimer);
    roomOff.forEach((f) => f());
    roomOff = [];
    const r = room;
    room = null;
    match = null;
    rematch = { me: '', peer: '' };
    if (r) await r.leave();
    const url = new URL(location.href);
    if (url.searchParams.has('room')) {
      url.searchParams.delete('room');
      history.replaceState(null, '', url.href);
    }
  }

  function seatHtml(m: RoomMeta, me: boolean) {
    return `<div class="seat${me ? ' me' : ''}${m.ready ? ' ready' : ''}">
      <img class="av" src="${faceUrl(m.deck[0] ?? 'tiger')}" alt="" />
      <b data-nobrand>${esc(m.name)}</b><small>${tierIcon(m.rating)} ${tierOf(m.rating).name} ${m.rating}</small><small>${SKILLS[m.skill ?? 'drum'].icon} ${SKILLS[m.skill ?? 'drum'].name}</small>
      <div class="mini">${m.deck.map((id) => `<img src="${faceUrl(id)}" alt="" />`).join('')}</div>
      <span class="rtag">${m.ready ? '준비 완료' : '준비 중'}</span></div>`;
  }

  function renderRoomDecks() {
    $('roomDecks').innerHTML = st.decks.map((d, i) => `<button type="button" data-d="${i}" class="${i === roomDeck ? 'sel' : ''}"><span class="fc">${d.slice(0, 3).map((id) => `<img src="${faceUrl(id)}" alt="" />`).join('')}</span><small>덱 ${i + 1}</small></button>`).join('');
  }

  function renderRoom() {
    if (!room || playing) return;
    const r = room;
    const peer = r.peer();
    $('seats').innerHTML = seatHtml(r.meta, true) + (peer ? seatHtml(peer, false) : `<div class="seat empty"><div class="spin">⏳</div><b>친구를 기다리는 중</b><small>[링크로 초대]를 보내요</small></div>`);
    renderRoomDecks();
    renderSkills('roomSkills');
    $('roomReady').textContent = r.meta.ready ? '준비 풀기' : '준비!';
    $('roomReady').classList.toggle('primary', !r.meta.ready);
    $('roomStatus').textContent = !peer ? '상대가 들어오면 둘 다 [준비!]를 눌러요' : peer.rules !== SIEGE_RULES ? '상대와 버전이 달라요 — 둘 다 새로고침해 주세요' : r.meta.ready && peer.ready ? '곧 시작해요!' : r.meta.ready ? '상대가 준비하기를 기다려요' : '덱을 고르고 [준비!]를 눌러요';
    $('roomEmos').innerHTML = EMOTES.map((e, i) => `<button class="emo" type="button" data-e="${i}">${e}</button>`).join('');
  }

  $('roomDecks').onclick = (e) => {
    const b = (e.target as Element).closest<HTMLElement>('button');
    if (!b) return;
    roomDeck = Number(b.dataset.d);
    deckIdx = roomDeck;
    const deck = st.decks[roomDeck];
    if (!deck.every((id) => heroOpen(st, id, cat))) toast('잠긴 영웅이 있는 덱이에요', 1200);
    if (room && !room.meta.ready) room.update({ deck: deck.slice() });
    renderRoom();
    if (!room) renderRoomDecks();
  };
  $('roomReady').onclick = () => {
    if (!room) return;
    const deck = st.decks[roomDeck];
    if (!room.meta.ready && !deck.every((id) => heroOpen(st, id, cat))) return toast('덱에 잠긴 영웅이 있어요 — 다른 덱을 골라요');
    sfx('toggle');
    room.update({ ready: !room.meta.ready, deck: deck.slice(), skill: st.skill });
    renderRoom();
    maybeOpen();
  };
  $('roomInvite').onclick = async () => {
    if (!room) return;
    const url = new URL(location.href);
    url.searchParams.set('room', room.code);
    const link = url.href;
    try {
      if (navigator.share) await navigator.share({ title: '시아공성전 한 판!', text: '시아공성전 1:1 대전에 초대해요', url: link });
      else {
        await navigator.clipboard.writeText(link);
        toast('초대 링크를 복사했어요');
      }
    } catch {
      openPop(`<h2>초대 링크</h2><p class="body"><input class="linkbox" value="${esc(link)}" readonly /></p><div class="row2"><button class="btn primary" type="button" data-close>닫기</button></div>`);
    }
  };
  $('roomEmos').onclick = (e) => {
    const b = (e.target as Element).closest<HTMLElement>('.emo');
    if (!b || !room) return;
    room.send({ t: 'emo', m: '', e: Number(b.dataset.e) });
    toast(`나: ${EMOTES[Number(b.dataset.e)]}`, 900);
  };
  $('roomAi').onclick = async () => {
    await stopQuick();
    await leaveRoom();
    openPrep({ kind: 'ai', level: 'normal' });
  };
  $('roomLeave').onclick = async () => {
    await stopQuick();
    await leaveRoom();
    openPvp();
  };

  /** 방장: 둘 다 준비되면 판을 연다 */
  let opening = false;
  async function maybeOpen() {
    const r = room;
    if (!r || playing || opening || !r.isHost()) return;
    const peer = r.peer();
    if (!peer || !peer.ready || !r.meta.ready) return;
    if (rulesDiffer(peer)) return;
    // 내 덱도 같은 판정 (cleanMeta 가 상대 덱은 이미 걸렀다) — 덜 찬 덱으로 판을 열면 createSim 이 멈춘다
    if (!isFullDeck(r.meta.deck)) {
      toast('덱에 영웅 6명이 겹치지 않게 있어야 해요');
      r.update({ ready: false });
      renderRoom();
      return;
    }
    opening = true;
    try {
      await skillSaving;
      const skills: [SkillId, SkillId] = [r.meta.skill ?? 'drum', peer.skill ?? 'drum'];
      // 두 덱 · 필살기를 서버에 적어 둔다 (끝 기록은 그것으로 다시 돌린다). 상대 것은 대기실에 보인 값 — 손님이 들어올 때 같은 것을 내야 판이 선다
      const hostDeck = r.meta.deck.slice();
      const peerDeck = peer.deck.slice();
      const m = await api.pvpOpen(peer.id, roomMode, { deck: hostDeck, skill: skills[0], oppDeck: peerDeck, oppSkill: skills[1] });
      if (room !== r) return;
      // 밴 단계는 빠른 대전만 (테스트 모드 &ban=1 은 봇 방에서도)
      const ban = roomMode === 'quick' || LOCAL_FLAGS.ban;
      const go = { t: 'go', m: m.match, s: m.seed, d: [hostDeck, peerDeck], n: [r.meta.name, peer.name], mode: roomMode, k: skills, ban };
      r.send(go);
      clearInterval(goTimer);
      let n = 0;
      goTimer = window.setInterval(() => {
        if (++n > 20) clearInterval(goTimer);
        else r.send(go);
      }, 1500);
      void startMatch(0, String(m.match), m.seed, [hostDeck, peerDeck], [r.meta.name, peer.name], skills, ban);
    } catch (e) {
      toast(e instanceof ApiError ? rejectText(e.message) : '대전을 열지 못했어요 — 다시 준비해 주세요');
      r.update({ ready: false });
      renderRoom();
    } finally {
      opening = false;
    }
  }

  /** 손님: 방장이 연 판 */
  async function onGo(m: Record<string, unknown>) {
    const r = room;
    if (!r || r.isHost() || playing) return;
    if (!r.meta.ready) return; // 준비를 푼 손님은 끌려 들어가지 않는다 (방장은 들어오지 않은 판을 'not joined' 로 버린다)
    const id = String(m.m);
    if (match?.id === id) return;
    // 방장 기기가 보낸 값 — 모양을 맞춘 뒤에 쓴다 (없는 영웅 id · 글자가 아닌 이름으로 화면이 깨지지 않게)
    const deckOf = (v: unknown) => (Array.isArray(v) ? v : []).filter((x): x is string => typeof x === 'string' && HERO_IDS.includes(x)).slice(0, 6);
    const md = Array.isArray(m.d) ? m.d : [];
    const mn = Array.isArray(m.n) ? m.n : [];
    let decks: [string[], string[]] = [deckOf(md[0]), deckOf(md[1])];
    const names: [string, string] = [String(mn[0] ?? '').slice(0, 20), String(mn[1] ?? '').slice(0, 20)];
    // 6명 · 겹침 없음이 아니면 createSim 이 'bad deck' 을 던진다 → 들어가지 않는다 (siege-finish 의 isDeck 과 같은 판정)
    if (!isFullDeck(decks[0]) || !isFullDeck(decks[1])) return;
    const host = r.peer();
    if (host && rulesDiffer(host)) return;
    let seed = Number(m.s) >>> 0;
    const mk = Array.isArray(m.k) ? m.k : [];
    let skills: [SkillId, SkillId] = [isSkill(mk[0]) ? mk[0] : 'drum', isSkill(mk[1]) ? mk[1] : 'drum'];
    try {
      // 내 덱 · 필살기를 낸다: 방장이 서버에 적은 것과 다르면 서버가 받지 않는다 ('bad deck' · 'bad skill')
      const j = await api.pvpJoin(id, r.meta.deck.slice(), r.meta.skill ?? 'drum');
      if (!o.local && j.seed) seed = j.seed;
      // 판은 서버에 적힌 덱 · 필살기로 만든다 (끝 기록을 그것으로 다시 돌린다)
      if (j.decks) decks = j.decks;
      if (j.skills) skills = j.skills;
    } catch (e) {
      toast(e instanceof ApiError ? rejectText(e.message) : '대전에 들어가지 못했어요');
      r.update({ ready: false });
      renderRoom();
      return;
    }
    if (room !== r) return;
    // 밴은 빠른 대전만 (서버도 친구 대전의 밴은 받지 않는다)
    const ban = m.ban === true && (roomMode === 'quick' || o.local);
    void startMatch(1, id, seed, decks, names, skills, ban);
  }

  /**
   * 밴 단계 (빠른 대전): 상대 덱 6장 중 1장을 금지한다. 10초 안에 고르지 않으면 금지 없음.
   * 방장이 두 사람의 선택을 모아 'bs' 로 정한다 (net/room.ts 머리말). → [0편 덱의 금지 칸, 1편 덱의 금지 칸], 방을 나갔거나 방장의 답이 없으면 null
   */
  function banPhase(r: Room, me: Side, id: string, decks: [string[], string[]], names: [string, string]): Promise<[number, number] | null> {
    return new Promise((resolve) => {
      const opp = (1 - me) as Side;
      let mine = -1;
      let theirs = -1;
      let done = false;
      const t0 = Date.now();
      $('toast').classList.remove('on'); // '재대결을 원해요' 알림이 남은 시간을 가리지 않게
      const { el } = openPop(`<h2>🚫 금지할 영웅 1장</h2>
        <p class="body">상대 <b data-nobrand>${esc(names[opp])}</b> 덱 — 고른 영웅은 이번 판에 못 불러요</p>
        <div class="banrow">${decks[opp].map((h, i) => `<button class="bancard" type="button" data-b="${i}"><img src="${faceUrl(h)}" alt="" /><b class="cost">${HERO[h].cost}</b><span>${HERO[h].name}</span></button>`).join('')}</div>
        <p class="bantime" id="banTime"></p>`, { lock: true, wide: true });
      const offs: (() => void)[] = [];
      const say = () => {
        const left = Math.max(0, Math.ceil((BAN_MS - (Date.now() - t0)) / 1000));
        const t = el.querySelector('#banTime');
        if (t) t.textContent = mine >= 0 ? (left > 0 ? `골랐어요! 상대를 기다리는 중… ${left}초` : '곧 시작해요…') : left > 0 ? `${left}초 뒤 시작 (안 고르면 금지 없음)` : '곧 시작해요…';
      };
      const end = (v: [number, number] | null) => {
        if (done) return;
        done = true;
        offs.forEach((f) => f());
        closePop();
        resolve(v);
      };
      const clean = (v: unknown) => (Number.isInteger(v) && (v as number) >= 0 && (v as number) <= 5 ? (v as number) : -1);
      /** 방장: 정해서 알린다 (0편 덱의 금지 칸 = 손님이 고른 것, 1편 덱의 금지 칸 = 내가 고른 것) */
      const decide = () => {
        if (done) return;
        const b: [number, number] = [theirs, mine];
        const msg = { t: 'bs', m: id, b };
        r.send(msg);
        clearInterval(bsTimer);
        let n = 0;
        bsTimer = window.setInterval(() => {
          if (++n > 25 || room !== r) clearInterval(bsTimer);
          else r.send(msg);
        }, 1000);
        end(b);
      };
      el.querySelector('.banrow')!.addEventListener('click', (e) => {
        const b = (e.target as Element).closest<HTMLElement>('.bancard');
        if (!b || mine >= 0 || done || Date.now() - t0 > BAN_MS) return;
        mine = Number(b.dataset.b);
        b.classList.add('sel');
        el.querySelector('.banrow')!.classList.add('picked');
        sfx('toggle');
        say();
        if (me === 1) r.send({ t: 'bp', m: id, b: mine });
        else if (theirs >= 0) decide();
      });
      offs.push(r.on((m) => {
        if (m.m !== id) return;
        if (m.t === 'bp' && me === 0 && theirs < 0) {
          theirs = clean(m.b);
          if (mine >= 0) decide();
        } else if (m.t === 'bs' && me === 1) {
          const b = Array.isArray(m.b) ? m.b : [];
          end([clean(b[0]), clean(b[1])]);
        }
      }));
      const tick = window.setInterval(() => {
        if (room !== r) return end(null);
        say();
        const dt = Date.now() - t0;
        // 손님: 방장이 받았다고 할 때까지 내 선택을 다시 보낸다 / 방장: 시간이 다 되면 받은 것만으로 정한다
        if (me === 1 && mine >= 0) r.send({ t: 'bp', m: id, b: mine });
        if (me === 0 && dt > BAN_MS + BAN_GRACE_MS) decide();
        if (me === 1 && dt > BAN_GUEST_WAIT_MS) end(null);
      }, 1000);
      offs.push(() => clearInterval(tick));
      say();
    });
  }

  async function startMatch(me: Side, id: string, seed: number, decks: [string[], string[]], names: [string, string], skills: [SkillId, SkillId] = ['drum', 'drum'], ban = false) {
    const r = room;
    if (!r || playing) return;
    playing = true;
    match = { id, seed, decks, names };
    rematch = { me: '', peer: '' };
    let bans: [number, number] = [-1, -1];
    if (ban) {
      const b = await banPhase(r, me, id, decks, names);
      if (!b || room !== r) {
        // 방장의 답이 없었다 (또는 방을 나갔다) — 판을 시작하지 않는다. 방장 쪽 판은 'not joined' / 상대 없음으로 끝난다
        // 서버에는 이 기기에서 시작하지 못했다고 알린다 (상대가 혼자 '이겼다'고 보낸 것이 기록되지 않게)
        void api.voidPvp(id);
        playing = false;
        match = null;
        if (room === r) {
          toast('대전이 시작되지 않았어요 — 다시 준비해 주세요');
          r.update({ ready: false });
          showScreen('room');
          renderRoom();
        }
        return;
      }
      bans = b;
      const gone = bans[me];
      if (gone >= 0) toast(`상대가 ${HERO[decks[me][gone]].name} 영웅을 금지했어요`, 2200);
    }
    const cfg: MatchConfig = { mode: 'pvp', seed, decks, skills, bans };
    showScreen('');
    bgm('main');
    const mode: BattleMode = { kind: 'pvp', me, match: id, link: r.link(), names };
    let end: BattleEnd;
    try {
      end = await runBattle({ cfg, mode, bg: REGIONS[seed % 12].bg, snd: () => snd, bgm: (x) => bgm(x) });
    } catch {
      // 판을 만들지 못했다 (예: createSim 의 'bad deck') — 빈 화면에 갇히지 않게 대기실(방이 없으면 1:1 메뉴)로 돌아간다
      $('battle').classList.add('hidden');
      document.body.classList.remove('in-game');
      match = null;
      playing = false; // finally 보다 먼저 renderRoom 이 돌므로 여기서 푼다
      clearInterval(goTimer);
      void api.voidPvp(id);
      toast('대전을 시작하지 못했어요 — 덱을 확인하고 다시 준비해 주세요');
      if (room === r) {
        r.update({ ready: false });
        showScreen('room');
        renderRoom();
      } else openPvp();
      return;
    } finally {
      playing = false;
      clearInterval(goTimer);
    }
    r.update({ ready: false });
    showResult(end, { kind: 'pvp', me, names }, { cfg, inputs: end.inputs, me, names, bg: REGIONS[seed % 12].bg, yokai: false });
    if (end.void) {
      // 해시가 어긋난 판: 서버에도 무효로 알린다 (어느 한쪽의 보고만으로 기록되지 않게)
      void api.voidPvp(id);
      return;
    }
    let fin = await api.finishPvp(id, decks, end.inputs, { skills, bans, seed, names, me });
    if (fin?.state) st = fin.state;
    fillPvpReward(fin, me, end.result.winner);
    // 내 보고가 먼저 닿았다: 상대 보고가 오면 기록된다 — 결과 화면을 보는 동안 몇 번 다시 묻는다
    for (const wait of PVP_RECHECK_MS) {
      if (!fin?.ok || !fin.pending) break;
      await new Promise((res) => setTimeout(res, wait));
      if (match?.id !== id || playing || !$('result') || $('result').classList.contains('hidden')) break;
      const again = await api.pvpStatus(id);
      if (!again?.ok) continue;
      fin = again;
      if (fin.state) st = fin.state;
      if (!fin.pending) fillPvpReward(fin, me, end.result.winner);
    }
  }

  function askRematch() {
    const r = room;
    if (!r || !match) return toast('상대가 방을 나갔어요');
    if (!r.peer()) return toast('상대가 방을 나갔어요');
    rematch.me = match.id;
    r.send({ t: 'rm', m: match.id });
    $('resAgain').toggleAttribute('disabled', true);
    $('resAgain').textContent = '상대를 기다리는 중…';
    maybeRematch();
  }
  function maybeRematch() {
    const r = room;
    if (!r || !match || rematch.me !== match.id || rematch.peer !== match.id) return;
    // 재대결 = 같은 덱으로 둘 다 준비
    r.meta = { ...r.meta, ready: true };
    const peer = r.peer();
    if (peer) peer.ready = true;
    if (r.isHost()) void maybeOpen();
  }

  // ---------- 처음 ----------
  if (o.roomCode) {
    enterLandscape();
    void enterRoom(o.roomCode, 'friend');
  } else if (LOCAL_FLAGS.stage) {
    const id = LOCAL_FLAGS.stage;
    void playSolo(id, st.decks[0].filter((x) => heroOpen(st, x, cat)).length === 6 ? st.decks[0] : ['rat', 'ox', 'tiger', 'rabbit', 'dragon', 'snake']);
  } else if (LOCAL_FLAGS.ai) {
    void playAi(LOCAL_FLAGS.ai, st.decks[0]);
  } else if (LOCAL_FLAGS.bot) {
    home();
    void enterRoom(newRoomCode(), 'friend');
  } else home();

  // 다른 탭에서 돌아오면 메인 숫자 새로 (탭을 잠깐 오갈 때마다 묻지 않게 30초에 한 번)
  let stateAt = Date.now();
  document.addEventListener('visibilitychange', () => {
    if (document.hidden || $('home').classList.contains('hidden') || Date.now() - stateAt < 30_000) return;
    stateAt = Date.now();
    void api.state().then((s) => {
      st = s;
      renderHome();
    }).catch(() => {
      stateAt = 0; // 못 받았으면 다음에 돌아올 때 바로 다시
    });
  });
}

function tierIcon(rating: number) {
  const id = tierOf(rating).id;
  return ({ wood: '🪵', stone: '🪨', bronze: '🥉', silver: '🥈', gold: '🥇', jade: '💠', dragon: '🐉' } as Record<string, string>)[id] ?? '🏅';
}

function shuffle<T>(a: T[], seed: number): T[] {
  let s = seed >>> 0 || 1;
  for (let i = a.length - 1; i > 0; i--) {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    const j = s % (i + 1);
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

export type { SiegeResult };
