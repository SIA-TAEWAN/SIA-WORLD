/**
 * 시아요괴행 화면들 (DOM): 처음 · 이야기 · 지도(맵 고르기) · 캐릭터 고르기(움직이는 미리 보기) · 도감 · 판 · 멈춤 · 결과 · 엔딩 · 랭킹.
 * 판 진행은 play.ts, 서버는 net/api.ts 만 쓴다.
 * 🎯 오늘의 미션: 처음 화면 위 띠 알약(누르면 창) · 판 중 알림 · 결과 창 (진행 · 보상은 서버 yokai_finish_verified → _mission_add('yokai')).
 */
import {
  BOSSES, CHARS, CHAR_IDS, FOES, IN_ATTACK, IN_UP, LIVES, MAPS, SUB, TICKS_PER_SEC, buildWorld, codexOf, createRun, meleeBox, shotSpec, step,
  type CharId, type MapDef, type Run,
} from '../rules.ts';
import {
  ApiError, DEV, DEV_RUN, makeReport, mapOpen, unlockOfMap,
  type FinishResult, type RankBoard, type RunReport, type StartResult, type YokaiApi, type YokaiInfo,
} from '../net/api.ts';
import { enterLandscape, type BuyCharacterResult, type SoundModule } from '../net/world.ts';
import { artFailed, bgUrl, faceUrl, fullUrl, img, onArt, ownStoryUrl, preload, regionUrl, sideUrl, storyUrl, type OwnStory, type StoryArt } from '../assets.ts';
import { FRAME, drawHero, heroArt } from './hero.ts';
import { ANIMAL, FOE_ART, KIND_TEXT, MAP_ZODIAC, NICK, themeOf } from './looks.ts';
import { drawFoeIcon, drawShotShape, drawSwing } from './scene.ts';
import { Play, fmtTime } from './play.ts';
import { applyControls, bindControls, controlsHtml, loadControls } from './controls.ts';
import { DRILL_LABEL, canDrill, drillSpots } from './drill.ts';
import { createMissionWatch, missionView, rowText, type MissionRow } from '../../../../supabase/functions/_shared/missions.ts';
import { MISSIONS, liveStats } from '../../../../supabase/functions/_shared/yokai/missions.ts';
import { createMissionStore, missionsHtml } from '../../../../shared/missions-ui.js';

export interface AppOpts {
  api: YokaiApi;
  info: YokaiInfo;
  local: boolean;
  loadSound(): Promise<SoundModule>;
  openRanking(): Promise<boolean>;
}

type Screen = 'title' | 'story' | 'map' | 'select' | 'codex' | 'play';
const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const esc = (s: string) => s.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
/** 받침에 맞는 조사 (글자가 한글이 아니면 받침 없음으로) */
const josa = (w: string, jong: string, no: string) => { const c = w.charCodeAt(w.length - 1) - 0xac00; return w + (c >= 0 && c < 11172 && c % 28 ? jong : no); };
const fmt = (n: number) => n.toLocaleString('ko-KR');
const store = {
  get(k: string): string | null { try { return localStorage.getItem(k); } catch { return null; } },
  set(k: string, v: string) { try { localStorage.setItem(k, v); } catch { /* 저장 못 함 */ } },
};
const HERO_KEY = 'siayokai:hero';
const STORY_KEY = 'siayokai:story';

/** 장면 그림: pic = 이 게임 그림 (public/art/story), old = 그것을 못 읽을 때 보이는 옛 그림 (시아던전 배경) */
interface Page { pic: OwnStory; old: StoryArt; text: string }
const STORY: Page[] = [
  { pic: 'story-1', old: 'title', text: '어느 보름달 밤, 요괴 왕 염라대왕이 이끄는 요괴 떼가 십이지 마을을 덮쳤어요.' },
  { pic: 'story-2', old: 'map', text: '마을 사람들은 모두 요괴 땅 열두 곳으로 끌려갔어요. 남은 건 십이지 영웅들뿐!' },
  { pic: 'story-3', old: 'room', text: '한 대만 맞아도 쓰러지는 험한 길이에요. 거품 방어막과 무기 구슬을 챙겨 요괴 왕에게 가요!' },
];
const ENDING: Page[] = [
  { pic: 'ending-1', old: 'ending-moon-roof', text: '염라대왕이 쓰러지자 요괴 땅을 덮던 어둠이 걷혔어요.' },
  { pic: 'ending-2', old: 'ending-moon-shrine', text: '마을 사람들이 모두 집으로 돌아왔어요. 고마워요, 십이지 영웅!' },
  { pic: 'ending-3', old: 'title', text: '끝 — 더 빠른 기록과 높은 점수에 도전해 보세요!' },
];

export function startApp(opts: AppOpts) {
  const { api } = opts;
  let info = opts.info;
  let screen: Screen = 'title';
  applyControls();

  // ---------- 소리 · 진동 ----------
  let snd: SoundModule | null = null;
  const sfx = (name: string, o?: { volume?: number; rate?: number; delay?: number }) => { try { snd?.play(name, o); } catch { /* 소리 없어도 계속 */ } };
  let bgmScene = 'main';
  const bgm = (scene: string) => { if (scene === bgmScene && snd) return; bgmScene = scene; try { snd?.playBgm('yokai', scene); } catch { /* 배경음 없어도 계속 */ } };
  opts.loadSound().then(m => { snd = m; try { m.playBgm('yokai', bgmScene); } catch { /* 없음 */ } }).catch(() => {});
  const openSound = (onClose?: () => void) => { try { snd ? snd.openSoundSettings(onClose) : onClose?.(); } catch { onClose?.(); } };
  const vibe = (p: number | number[]) => { try { navigator.vibrate?.(p); } catch { /* 막힌 기기 */ } };

  // ---------- 캐릭터 ----------
  let catOwned = false;
  let catProg: { have: number; need: number } | null = null;
  const refreshCat = async () => {
    const [o, p] = await Promise.all([api.ownedCat().catch(() => null), api.catProgress().catch(() => null)]);
    if (o != null) catOwned = o;
    catProg = p;
  };
  const available = (id: string) => (id === 'cat' ? catOwned : info.unlocked.includes(id));
  let hero: string = DEV.char ?? store.get(HERO_KEY) ?? info.character ?? 'rat';
  const fixHero = () => { if (!DEV.char && !available(hero)) hero = available(info.character) ? info.character : 'rat'; };
  fixHero();
  void refreshCat().then(() => { const h = store.get(HERO_KEY); if (h && available(h) && !DEV.char) hero = h; fixHero(); renderAll(); });

  const menuBg = document.createElement('div');
  menuBg.className = 'menubg';
  menuBg.setAttribute('aria-hidden', 'true');
  /**
   * 배경 그림 값: 이 게임 그림 하나만. 못 읽었으면(artFailed) 그때 대신 쓸 그림으로 바꾼다.
   * (둘을 겹쳐 두면 브라우저가 가려진 뒤 그림까지 모두 받는다 — 지도 화면에서만 공용 지역 그림 12장)
   * img(own) 으로 같은 그림을 읽어 실패를 알아챈다 (같은 주소라 한 번만 받는다)
   */
  const bgCss = (own: string, fallback: string | null) => {
    img(own);
    return `url("${artFailed(own) && fallback ? fallback : own}")`;
  };
  const paintMenuBg = () => { menuBg.style.backgroundImage = bgCss(bgUrl('graveyard'), regionUrl(11)); };
  paintMenuBg();
  document.body.prepend(menuBg);
  /** 지도 카드를 그릴 때 못 읽은 맵 배경 수 (늘면 다시 그려 대신 쓸 그림으로) */
  let mapFails = 0;
  const mapFailCount = () => MAPS.filter((m: MapDef) => artFailed(bgUrl(m.theme))).length;
  let menuFell = false;
  onArt(() => {
    if (!menuFell && artFailed(bgUrl('graveyard'))) { menuFell = true; paintMenuBg(); }
    if (screen === 'map' && mapFailCount() !== mapFails) renderMap();
  });
  preload([sideUrl(hero), fullUrl(hero), bgUrl('graveyard'), ownStoryUrl('story-1')]);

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
  const closePop = () => $('overlay').classList.add('hidden');
  $('overlay').addEventListener('click', e => {
    if (e.target === $('overlay') && $('pop').classList.contains('dismiss')) closePop();
  });
  const reload = () => {
    const u = new URL(location.href);
    u.searchParams.set('v', String(Date.now()));
    location.replace(u.href);
  };
  function showOutdated() {
    const pop = openPop(`<h2>새 버전이 나왔어요</h2><p>새로고침해 주세요</p>
      <div class="popbtns"><button class="btn primary" id="oReload" type="button">새로고침</button></div>`);
    pop.querySelector('#oReload')!.addEventListener('click', reload);
  }

  function show(s: Screen) {
    screen = s;
    for (const id of ['title', 'story', 'map', 'select', 'codex', 'play'] as const) $(id).classList.toggle('hidden', id !== s);
    document.body.classList.toggle('in-game', s === 'play');
    if (s !== 'select') stopPreview();
    if (s !== 'play' && s !== 'story') bgm('main');
  }
  const heroName = (id: string) => `${NICK[id] ?? id}`;

  // ---------- 🎯 오늘의 미션 ----------
  const misText = (m: MissionRow) => rowText(MISSIONS, m);
  const mis = createMissionStore({
    fetch: () => api.missions(),
    empty: day => missionView(MISSIONS, day, {}, [], false, 0, 0, []),
    onUpdate: () => renderMissions(),
  });
  void mis.refresh();
  /** 판 중 달성 알림 (판을 시작할 때의 오늘 진행 + 이 판 통계) */
  let watch = createMissionWatch(MISSIONS, null, () => {});
  function renderMissions() {
    const v = mis.today();
    const pill = $<HTMLButtonElement>('tMis');
    pill.classList.toggle('hidden', !v);
    if (v) pill.textContent = `🎯 ${v.list.filter(m => m.done).length}/3`;
  }
  $('tMis').addEventListener('click', () => {
    sfx('click');
    const v = mis.today();
    if (!v) return;
    const pop = openPop(`${missionsHtml({ ...v, gained: 0, newly: [] }, misText)}
      <div class="popbtns"><button class="btn" id="popClose" type="button">닫기</button></div>`, 'mispop dismiss');
    pop.querySelector('#popClose')!.addEventListener('click', closePop);
  });
  const coinsHtml = () => `🪙 ${fmt(info.siaCoins)}`;

  // ---------- 처음 ----------
  const nextMap = () => {
    for (let n = 1; n <= MAPS.length; n++) if (!info.cleared.includes(n)) return mapOpen(info, n) ? n : null;
    return null;
  };
  function renderTitle() {
    $('tCoins').textContent = coinsHtml();
    $('tProgress').textContent = `⛩️ ${info.cleared.length} / ${MAPS.length}`;
    $<HTMLImageElement>('titleHeroImg').src = fullUrl(hero);
    $('titleHeroName').textContent = heroName(hero);
    const n = nextMap();
    $('contNote').textContent = n ? `${n}. ${MAPS[n - 1].name}` : info.cleared.length >= MAPS.length ? '모두 깼어요!' : '';
    $<HTMLButtonElement>('contBtn').disabled = !n;
    const pn = $('pendingNote');
    const pend = api.pendingCount();
    pn.classList.toggle('hidden', !pend);
    pn.textContent = pend ? `보내지 못한 기록 ${pend}개 — 인터넷이 이어지면 다시 보내요` : '';
    renderMissions();
  }
  $('advBtn').addEventListener('click', () => {
    sfx('click');
    if (!store.get(STORY_KEY)) { openStory(STORY, () => { store.set(STORY_KEY, '1'); openMap(); }); return; }
    openMap();
  });
  $('contBtn').addEventListener('click', () => {
    const n = nextMap();
    if (!n) return;
    sfx('click');
    selMap = n;
    openSelect('title');
  });
  $('charBtn').addEventListener('click', () => { sfx('click'); selMap = null; openSelect('title'); });
  $('titleHero').addEventListener('click', () => { sfx('click'); selMap = null; openSelect('title'); });
  $('codexBtn').addEventListener('click', () => { sfx('click'); openCodex(); });
  $('rankBtn').addEventListener('click', () => { sfx('click'); void openRank(null); });
  $('storyBtn').addEventListener('click', () => { sfx('click'); openStory(STORY, () => { show('title'); renderTitle(); }); });
  $('tSound').addEventListener('click', () => openSound());
  $('tPad').addEventListener('click', () => openControls());

  function openControls(onClose?: () => void) {
    // 멈춤 창에서 연 것(onClose 가 있다)은 바깥을 눌러 닫지 못한다 — 닫히면 멈춤 창으로 돌아갈 길이 없어 판이 멈춘 채 갇힌다
    const pop = openPop(`<h2>🎮 조작 설정</h2>${controlsHtml(loadControls())}
      <div class="popbtns">${onClose ? '' : '<button class="btn" id="cGuide" type="button">📖 첫 판 안내 다시 보기</button>'}<button class="btn primary" id="cOk" type="button">확인</button></div>`, onClose ? '' : 'dismiss');
    bindControls(pop);
    // 첫 판 안내(1맵에서 한 번 나오는 조작 설명)를 다시 보고 싶을 때: '봤음' 표시를 지운다
    pop.querySelector('#cGuide')?.addEventListener('click', () => {
      sfx('click');
      try { localStorage.removeItem('siayokai:guide'); } catch { /* 저장 못 함 */ }
      closePop();
      toast('1맵을 시작하면 조작 안내가 다시 나와요');
    });
    pop.querySelector('#cOk')!.addEventListener('click', () => { closePop(); onClose?.(); });
  }

  // ---------- 이야기 · 엔딩 ----------
  function openStory(pages: Page[], done: () => void) {
    show('story');
    let i = 0;
    /** 지금 장의 그림을 못 읽은 것으로 그렸는가 (못 읽은 것을 알게 되면 한 번 다시 그린다) */
    let fell = false;
    const draw = () => {
      const u = storyUrl(pages[i].old);
      const own = ownStoryUrl(pages[i].pic);
      $('storyPic').style.backgroundImage = bgCss(own, u ? new URL(u, location.href).href : null);
      fell = artFailed(own);
      $('storyText').textContent = pages[i].text;
      $('storyDots').innerHTML = pages.map((_, k) => `<i class="${k === i ? 'on' : ''}"></i>`).join('');
      $('storyNext').textContent = i === pages.length - 1 ? '시작! ▶' : '다음 ▶';
    };
    const off = onArt(() => { if (screen === 'story' && !fell && artFailed(ownStoryUrl(pages[i].pic))) draw(); });
    const finish = () => { off(); $('storyNext').onclick = null; $('storySkip').onclick = null; done(); };
    $('storyNext').onclick = () => { sfx('click'); if (++i >= pages.length) finish(); else draw(); };
    $('storySkip').onclick = () => { sfx('click'); finish(); };
    draw();
  }

  // ---------- 지도 ----------
  let selMap: number | null = null;
  function openMap() {
    show('map');
    renderMap();
    const n = nextMap() ?? 1;
    const card = $('maps').querySelector<HTMLElement>(`[data-map="${n}"]`);
    card?.scrollIntoView({ inline: 'center', block: 'nearest' });
  }
  function renderMap() {
    $('mCoins').textContent = coinsHtml();
    $('mHero').innerHTML = `<img src="${fullUrl(hero)}" alt="" />${esc(heroName(hero))}`;
    const box = $('maps');
    mapFails = mapFailCount();
    box.innerHTML = MAPS.map((m: MapDef) => {
      const n = m.id;
      const open = mapOpen(info, n);
      const done = info.cleared.includes(n);
      const b = info.best[String(n)];
      const look = themeOf(m.theme);
      const isNext = open && !done;
      const boss = m.bosses.map(id => BOSSES[id]?.name ?? id).join(' · ');
      return `<button type="button" class="mapcard${open ? '' : ' locked'}${done ? ' clear' : ''}${isNext ? ' next' : ''}" data-map="${n}" style="--band:${look.band}">
        <span class="mpic" style='background-image:${bgCss(bgUrl(m.theme), regionUrl(look.bg))}'><span class="mnum">${n}</span>${done ? '<span class="mdone">깸</span>' : ''}
          <img class="mz" src="${faceUrl(MAP_ZODIAC[n - 1])}" alt="" />${open ? '' : `<span class="mlock">🔒 ${n - 1}맵을 깨면</span>`}</span>
        <span class="mname">${esc(m.name)}</span>
        <span class="mboss">👹 ${esc(boss)}</span>
        <span class="mbest">${b?.ticks != null ? `⏱ ${fmtTime(b.ticks)} · ${fmt(b.score)}점` : open ? `⏳ 제한 ${Math.floor(m.limit / 60)}분${m.limit % 60 ? ` ${m.limit % 60}초` : ''}` : ''}</span>
      </button>`;
    }).join('');
    box.querySelectorAll<HTMLButtonElement>('.mapcard').forEach(el => el.addEventListener('click', () => {
      const n = Number(el.dataset.map);
      if (!mapOpen(info, n)) { sfx('error'); toast(`${n - 1}. ${josa(MAPS[n - 2].name, '을', '를')} 먼저 깨요`); return; }
      sfx('click');
      selMap = n;
      openSelect('map');
    }));
    $('mapTotal').textContent = `깬 맵 ${info.cleared.length} / ${MAPS.length} · 총점 ${fmt(info.total)}${info.totalRank ? ` · ${info.totalRank}위` : ''}`;
  }
  $('mapBack').addEventListener('click', () => { sfx('click'); show('title'); renderTitle(); });
  $('mHero').addEventListener('click', () => { sfx('click'); selMap = null; openSelect('map'); });

  // ---------- 캐릭터 고르기 ----------
  let selFrom: Screen = 'title';
  let selId = hero;
  let prevLv = 1;
  function openSelect(from: Screen) {
    selFrom = from;
    selId = hero;
    prevLv = 1;
    show('select');
    renderSelect();
  }
  $('selBack').addEventListener('click', () => {
    sfx('click');
    if (selFrom === 'map') openMap();
    else { show('title'); renderTitle(); }
  });
  function unlockText(id: string): string {
    const u = CHARS[id as CharId].unlock;
    if (u === 'buy') return '';
    if (typeof u === 'number') return `🔒 ${u}. ${josa(MAPS[u - 1].name, '을', '를')} 깨면 함께해요`;
    return '';
  }
  function renderSelect() {
    $('sCoins').textContent = coinsHtml();
    $('selTitle').textContent = selMap ? `${selMap}. ${MAPS[selMap - 1].name}` : '캐릭터 고르기';
    $('charGrid').innerHTML = (CHAR_IDS as readonly string[]).map(id => {
      const ok = available(id);
      return `<button type="button" class="ch${id === selId ? ' sel' : ''}${id === hero ? ' cur' : ''}${ok ? '' : ' locked'}${id === 'cat' ? ' cat' : ''}" data-id="${id}">
        <img src="${fullUrl(id)}" alt="" /><span>${esc(heroName(id))}</span>${ok ? '' : '<i class="lock">🔒</i>'}</button>`;
    }).join('');
    $('charGrid').querySelectorAll<HTMLButtonElement>('.ch').forEach(el => el.addEventListener('click', () => {
      sfx('click');
      selId = el.dataset.id!;
      renderSelect();
    }));
    const c = CHARS[selId as CharId];
    const ok = available(selId);
    $('charText').innerHTML = `<div class="cname">${esc(heroName(selId))} <small>${esc(ANIMAL[selId] ?? '')} · ${esc(c.weapon)}</small></div>
      <div class="cdesc"><span class="good">👍 ${esc(c.good)}</span><span class="bad">👎 ${esc(c.bad)}</span></div>
      <div class="cdesc small">무기 구슬: 2단계 ${esc(c.lv2)} · 3단계 ${esc(c.lv3)}</div>`;
    const act = $('charAct');
    // [🥋 연습] 이 함께 뜨는 낮은 화면에서는 패널 여백을 줄인다 (style.css .charinfo.drillon)
    $('charInfo').classList.toggle('drillon', ok && !!selMap && canDrill(info, selMap));
    if (ok) {
      act.innerHTML = selMap
        ? `<button class="btn primary" id="goBtn" type="button">이 캐릭터로 출발! ▶</button>${canDrill(info, selMap) ? '<button class="btn drillbtn" id="drillBtn" type="button">🥋 연습 <small>기록되지 않아요</small></button>' : ''}`
        : `<button class="btn primary" id="pickBtn" type="button">${selId === hero ? '✓ 함께하는 중' : '이 캐릭터로 정하기'}</button>`;
      act.querySelector('#goBtn')?.addEventListener('click', () => {
        sfx('click');
        setHero(selId);
        enterLandscape();
        void begin(selMap!, selId);
      });
      act.querySelector('#drillBtn')?.addEventListener('click', () => { sfx('click'); openDrill(selMap!, selId); });
      act.querySelector('#pickBtn')?.addEventListener('click', () => {
        sfx('click');
        setHero(selId);
        renderSelect();
        toast(`${josa(heroName(selId), '과', '와')} 함께해요!`);
      });
    } else if (selId === 'cat') {
      const have = catProg?.have ?? Math.min(info.cleared.length, info.catNeed);
      const need = catProg?.need ?? info.catNeed;
      const ready = have >= need;
      act.innerHTML = `<p class="cdesc">${ready ? '' : `🔒 맵 ${need}개를 깨면 살 수 있어요 (${have}/${need})`}</p>
        <button class="btn primary" id="buyBtn" type="button" ${ready ? '' : 'disabled'}>🐱 해피코인 80개로 함께하기</button>`;
      act.querySelector('#buyBtn')?.addEventListener('click', () => void buyCat());
    } else {
      act.innerHTML = `<p class="cdesc">${esc(unlockText(selId))}</p>`;
    }
    $('lvTabs').querySelectorAll<HTMLButtonElement>('button').forEach(b => b.classList.toggle('sel', Number(b.dataset.lv) === prevLv));
    startPreview(selId, prevLv);
  }
  $('lvTabs').addEventListener('click', e => {
    const b = (e.target as HTMLElement).closest<HTMLButtonElement>('button[data-lv]');
    if (!b) return;
    sfx('click');
    prevLv = Number(b.dataset.lv);
    $('lvTabs').querySelectorAll<HTMLButtonElement>('button').forEach(x => x.classList.toggle('sel', x === b));
    startPreview(selId, prevLv);
  });
  function setHero(id: string) {
    hero = id;
    store.set(HERO_KEY, id);
    preload([sideUrl(id)]);
  }
  async function buyCat() {
    sfx('click');
    let r: BuyCharacterResult;
    try { r = await api.buyCat(); } catch { r = { ok: false, reason: 'error' }; }
    if (r.ok) {
      catOwned = true;
      if (r.siaCoins != null) info.siaCoins = r.siaCoins;
      setHero('cat');
      sfx('yokaiLvUp');
      toast('야옹이가 함께해요!');
    } else {
      toast(r.reason === 'coin' ? '해피코인이 모자라요' : r.reason === 'condition' ? '맵을 더 깨야 해요' : r.reason === 'owned' ? '이미 함께하고 있어요' : '사지 못했어요. 다시 해 주세요');
      if (r.reason === 'owned') catOwned = true;
    }
    renderSelect();
  }

  // 미리 보기: 진짜 규칙으로 평평한 땅에서 공격만 (오른쪽으로 쏘다가 위로)
  const PREVIEW_MAP: MapDef = {
    id: 0, name: '미리 보기', theme: 'graveyard', region: 11, limit: 999, loot: '', bosses: ['dokkaebi'],
    sections: [
      [...Array(8).fill('.'.repeat(40)), '.....P........................K.........', '#'.repeat(40)],
      [...Array(8).fill('.'.repeat(40)), '..........K.............................', '#'.repeat(40)],
      [...Array(8).fill('.'.repeat(40)), 'R...................B..............D....', '#'.repeat(40)],
    ],
  };
  let prev: { run: Run; char: string; raf: number; t0: number; acc: number; lv: number } | null = null;
  function stopPreview() {
    if (prev) cancelAnimationFrame(prev.raf);
    prev = null;
  }
  function startPreview(char: string, lv: number) {
    stopPreview();
    let run: Run;
    try { buildWorld(PREVIEW_MAP); run = createRun(PREVIEW_MAP, char as CharId, 1, { lv, god: true }); } catch { return; }
    const p = { run, char, raf: 0, t0: performance.now(), acc: 0, lv };
    prev = p;
    const cv = $<HTMLCanvasElement>('prevCv');
    const ctx = cv.getContext('2d')!;
    heroArt(char);
    const look = themeOf('graveyard');
    const frame = (now: number) => {
      if (prev !== p) return;
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const W = cv.clientWidth || 300, H = cv.clientHeight || 170;
      if (cv.width !== Math.round(W * dpr)) { cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr); }
      p.acc += Math.min(0.1, (now - p.t0) / 1000);
      p.t0 = now;
      while (p.acc >= 1 / TICKS_PER_SEC) {
        p.acc -= 1 / TICKS_PER_SEC;
        const t = p.run.s.t % 240;
        const dirs = CHARS[char as CharId].dirs;
        step(p.run, t < 150 ? IN_ATTACK : t < 200 && dirs ? IN_ATTACK | IN_UP : 0, null);
        if (p.run.s.t > 2400 || p.run.s.result) { try { p.run = createRun(PREVIEW_MAP, char as CharId, 1, { lv: p.lv, god: true }); } catch { return; } }
      }
      const s = p.run.s;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const g = ctx.createLinearGradient(0, 0, 0, H);
      g.addColorStop(0, look.sky[0]); g.addColorStop(1, look.sky[1]);
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, W, H);
      const k = H / 150;
      const gy = H - 22;
      ctx.fillStyle = look.top; ctx.fillRect(0, gy, W, 6);
      ctx.fillStyle = look.fill; ctx.fillRect(0, gy + 6, W, H - gy);
      ctx.fillStyle = '#2A1A10'; ctx.fillRect(0, gy, W, 2);
      const hx = s.x / SUB, hy = s.y / SUB;
      ctx.setTransform(dpr * k, 0, 0, dpr * k, dpr * (54 - hx * k), dpr * (gy - hy * k));
      const L = CHARS[char as CharId].lv[s.lv - 1];
      drawHero(ctx, heroArt(char), hx, hy, 54, s.atkT > 0 ? FRAME.attack : FRAME.idle, s.face);
      for (const sh of s.shots) {
        const sp = shotSpec(char as CharId, sh);
        drawShotShape(ctx, char, sp.kind, sh.si, sh.tr === 1, sh.x / SUB, sh.y / SUB, sp.hw, sp.hh, sh.vx, sh.vy, sh.age, sh.lv);
      }
      if (s.melee && s.melee.t > 0 && L.melee) drawSwing(ctx, char, meleeBox(s, L.melee, s.melee.dir), 1 - s.melee.t / L.melee.active, s.face, s.melee.dir, s.lv, now / 1000);
      p.raf = requestAnimationFrame(frame);
    };
    p.raf = requestAnimationFrame(frame);
  }

  // ---------- 도감 ----------
  const foeMaps = new Map<string, number[]>();
  for (const m of MAPS) {
    try {
      const w = buildWorld(m);
      for (const f of w.foes) { const id = FOES[f.k].id; const l = foeMaps.get(id) ?? []; if (!l.includes(m.id)) l.push(m.id); foeMaps.set(id, l); }
      for (const b of m.bosses) { const l = foeMaps.get('boss:' + b) ?? []; if (!l.includes(m.id)) l.push(m.id); foeMaps.set('boss:' + b, l); }
    } catch { /* 맵 오류는 테스트가 잡는다 */ }
  }
  let codexSel = '';
  let codexOff: (() => void) | null = null;
  function openCodex() {
    show('codex');
    renderCodex();
    codexOff?.();
    codexOff = onArt(() => { if (screen === 'codex') paintCodex(); });
  }
  $('codexBack').addEventListener('click', () => { sfx('click'); codexOff?.(); codexOff = null; show('title'); renderTitle(); });
  const codexItems = () => [
    ...FOES.map(f => ({ key: f.id, id: f.id, boss: false, name: f.name })),
    ...Object.values(BOSSES).map(b => ({ key: 'boss:' + b.id, id: b.id, boss: true, name: b.name })),
  ];
  const seen = (it: { id: string; boss: boolean }) => (it.boss ? info.codex.boss : info.codex.foe).includes(it.id);
  function renderCodex() {
    const items = codexItems();
    const n = items.filter(seen).length;
    $('codexCount').textContent = `📖 ${n} / ${items.length}`;
    $('codexGrid').innerHTML = items.map(it => `<button type="button" class="cx${seen(it) ? '' : ' unseen'}${it.boss ? ' boss' : ''}${codexSel === it.key ? ' sel' : ''}" data-key="${it.key}">
      <canvas width="96" height="96" data-id="${it.id}" data-boss="${it.boss ? 1 : 0}"></canvas><span>${seen(it) ? esc(it.name) : '???'}</span></button>`).join('');
    $('codexGrid').querySelectorAll<HTMLButtonElement>('.cx').forEach(el => el.addEventListener('click', () => { sfx('click'); codexSel = el.dataset.key!; renderCodex(); }));
    paintCodex();
    const it = items.find(x => x.key === codexSel) ?? items.find(seen);
    const box = $('codexInfo');
    if (!it || !seen(it)) { box.innerHTML = `<p class="cdesc">${it ? '아직 만나지 못했어요' : '판에서 만난 요괴가 여기에 모여요'}</p>`; return; }
    const maps = (foeMaps.get(it.key) ?? []).map(m => `${m}. ${MAPS[m - 1].name}`).join(', ');
    if (it.boss) {
      const b = BOSSES[it.id];
      const kinds = [...new Set(b.patterns.map(p => ({ shoot: '쏘기', leap: '뛰어 찍기', charge: '돌진', rain: '떨어뜨리기', pillar: '기둥', wave: '충격파', summon: '부르기', sweep: '휘두르기' })[p.kind]))].join(' · ');
      box.innerHTML = `<div class="cname">👑 ${esc(b.name)}</div><div class="cdesc">체력 ${b.hp} · ${fmt(b.score)}점${b.fly ? ' · 날아다님' : ''}</div>
        <div class="cdesc small">공격: ${esc(kinds)}</div><div class="cdesc small">🗺️ ${esc(maps)}</div>`;
    } else {
      const f = FOES.find(x => x.id === it.id)!;
      box.innerHTML = `<div class="cname">${esc(f.name)}</div><div class="cdesc">${esc(KIND_TEXT[f.kind] ?? '')}</div>
        <div class="cdesc small">체력 ${f.hp} · ${fmt(f.score)}점</div><div class="cdesc small">🗺️ ${esc(maps || '—')}</div>`;
    }
  }
  /** 캔버스에서 그림이 있는(불투명) 곳의 사각형 */
  function alphaBox(c: CanvasRenderingContext2D, W: number, H: number): { x: number; y: number; w: number; h: number } | null {
    let d: Uint8ClampedArray;
    try { d = c.getImageData(0, 0, W, H).data; } catch { return { x: 0, y: 0, w: W, h: H }; }
    let x0 = W, y0 = H, x1 = -1, y1 = -1;
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      if (d[(y * W + x) * 4 + 3] > 8) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
    }
    return x1 < 0 ? null : { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
  }
  function paintCodex() {
    $('codexGrid').querySelectorAll<HTMLCanvasElement>('canvas').forEach(cv => {
      const ctx = cv.getContext('2d')!;
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, cv.width, cv.height);
      const boss = cv.dataset.boss === '1';
      const id = cv.dataset.id!;
      const isSeen = (boss ? info.codex.boss : info.codex.foe).includes(id);
      const h = boss ? 84 : (FOE_ART[id]?.sheet || FOE_ART[id]?.own ? 74 : 60);
      // 넓은 요괴(박쥐 날개 · 뱀 등)가 칸 밖으로 잘리지 않게: 넓은 판에 그린 뒤 그림이 있는 곳만 칸에 맞춰 줄인다
      const tmp = document.createElement('canvas');
      tmp.width = 384; tmp.height = 256;
      const tc = tmp.getContext('2d', { willReadFrequently: true })!;
      drawFoeIcon(tc, id, boss, 192, 250, h, !isSeen);
      const box = alphaBox(tc, tmp.width, tmp.height);
      if (!box) return;
      const M = 4, k = Math.min(1, (cv.width - M * 2) / box.w, (cv.height - M * 2) / box.h);
      const w = box.w * k, hh = box.h * k;
      ctx.drawImage(tmp, box.x, box.y, box.w, box.h, (cv.width - w) / 2, cv.height - M - hh, w, hh);
    });
  }

  // ---------- 랭킹 ----------
  let rankTab: number | null = null;
  async function openRank(map: number | null) {
    rankTab = map;
    const pop = openPop(`<h2>🏆 랭킹</h2>
      <div class="ranktabs"><button type="button" data-m="0">전체 점수</button>${MAPS.map(m => `<button type="button" data-m="${m.id}">${m.id}</button>`).join('')}</div>
      <div class="ranklist" id="rankList"><p class="wait">불러오는 중…</p></div>
      <div class="popbtns">${opts.local ? '' : '<button class="btn" id="rkWorld" type="button">HAPPY WORLD 랭킹</button>'}<button class="btn primary" id="rkOk" type="button">닫기</button></div>`, 'dismiss rankpop');
    pop.querySelector('#rkOk')!.addEventListener('click', closePop);
    pop.querySelector('#rkWorld')?.addEventListener('click', () => { closePop(); void opts.openRanking(); });
    pop.querySelectorAll<HTMLButtonElement>('.ranktabs button').forEach(b => b.addEventListener('click', () => { sfx('click'); void loadRank(Number(b.dataset.m) || null); }));
    await loadRank(map);
  }
  async function loadRank(map: number | null) {
    rankTab = map;
    document.querySelectorAll<HTMLButtonElement>('.ranktabs button').forEach(b => b.classList.toggle('sel', (Number(b.dataset.m) || null) === map));
    const list = document.getElementById('rankList');
    if (!list) return;
    list.innerHTML = '<p class="wait">불러오는 중…</p>';
    let board: RankBoard;
    try { board = await api.rankings(map, 50); } catch { if (rankTab === map) list.innerHTML = '<p class="wait">불러오지 못했어요</p>'; return; }
    if (rankTab !== map) return;
    const row = (r: RankBoard['rows'][number], me = false) => `<li class="${me ? 'me' : ''}"><b>${r.place}</b><span class="nm" data-nobrand>${esc(r.nickname)}</span>
      ${map ? `<img src="${fullUrl(r.character ?? 'rat')}" alt="" /><em>${fmtTime(r.ticks ?? 0)}</em><small>💀${r.deaths ?? 0}</small>` : `<em>${fmt(r.score ?? 0)}</em><small>⛩️${r.maps ?? 0}</small>`}</li>`;
    const title = map ? `${map}. ${MAPS[map - 1].name} — 가장 빨리 깬 순서` : '맵마다 최고 점수의 합';
    list.innerHTML = `<p class="hint">${esc(title)}</p>${board.rows.length ? `<ol>${board.rows.map(r => row(r, !!board.mine && r.userId === board.mine.userId)).join('')}</ol>` : '<p class="wait">아직 기록이 없어요</p>'}
      ${board.mine && !board.rows.some(r => r.userId === board.mine!.userId) ? `<ol class="mine">${row(board.mine, true)}</ol>` : ''}`;
  }

  // ---------- 판 ----------
  let playing: { start: StartResult; map: number; char: string; play: Play; sent: boolean; hidden?: boolean } | null = null;
  let starting = false;

  async function begin(map: number, char: string): Promise<boolean> {
    if (starting || drill) return false;
    starting = true;
    let start: StartResult;
    // 서버 답이 늦으면 (0.6초 넘게) 기다리는 중임을 알린다 — 단추를 눌렀는데 아무 일도 없어 보이지 않게
    let waited = false;
    const slow = window.setTimeout(() => { waited = true; toast('⏳ 맵을 준비하는 중…', 20_000); }, 600);
    const waitOff = () => { clearTimeout(slow); if (waited) $('toast').classList.remove('on'); };
    try {
      start = await api.start(map, char);
      waitOff();
    } catch (e) {
      waitOff();
      starting = false;
      const why = e instanceof ApiError ? e.message : '';
      if (why === 'old rules') showOutdated();
      else if (why === 'game closed') toast('지금은 문을 닫았어요');
      else if (why === 'locked character' || why === 'bad character') { toast('아직 함께할 수 없는 캐릭터예요'); setHero('rat'); }
      else if (why === 'locked map') toast('아직 열리지 않은 맵이에요');
      else toast('시작하지 못했어요. 인터넷 연결을 확인해 주세요');
      void refresh();
      return false;
    }
    starting = false;
    closePop();
    const run = createRun(start.map, start.character as CharId, start.seed, DEV_RUN ? { god: DEV.god, lv: DEV.lv || undefined, cp: DEV.cp || undefined } : {});
    show('play');
    bgm('main');
    // 오늘의 미션 판 중 알림: 이 판의 지금까지 통계 (서버 missions.ts 와 같은 셈, 판이 끝나야 정해지는 값은 결과 창에서)
    const w = createMissionWatch(MISSIONS, DEV_RUN ? null : mis.today(), m => { toast(`🎯 미션 달성! ${misText(m)}`, 2600); sfx('coin', { delay: 200 }); });
    watch = w;
    const play: Play = new Play(run, {
      sfx, vibe,
      onStep: ticks => w.update(liveStats(run.s, ticks)),
      onEnd: log => void ended(log),
      onPause: () => pauseRun(),
      onBoss: on => bgm(on ? 'boss' : 'main'),
    });
    play.speed = DEV.slow;
    playing = { start, map: start.map, char: start.character, play, sent: false };
    const def = MAPS[start.map - 1];
    $('hStage').textContent = `${def.id}. ${def.name}`;
    $('keyHint').classList.toggle('hidden', !matchMedia('(pointer: fine)').matches);
    play.start();
    if (opts.local) (window as unknown as { __yokai?: unknown }).__yokai = { feed: (log: string) => play.feed(log), run, play };
    return true;
  }

  const reportOf = (p: NonNullable<typeof playing>, log: string): RunReport => {
    const r = makeReport(p.start, log);
    if (DEV_RUN) {
      const s = p.play.run.s;
      r.dev = { result: s.result === 'clear' ? 'clear' : 'fail', why: s.why, score: s.score, ticks: p.play.log.ticks, deaths: s.deaths, codex: codexOf(s) };
    }
    return r;
  };

  function pauseRun() {
    const p = playing;
    if (!p || p.play.paused || p.play.finished) return;
    p.play.pause();
    const pop = openPop(`<h2>잠깐 쉬어요</h2>
      <div class="popbtns col"><button class="btn primary" id="pResume" type="button">계속하기 ▶</button>
      <button class="btn" id="pRetry" type="button">처음부터 다시</button>
      <div class="row"><button class="btn" id="pPad" type="button">🎮 조작</button><button class="btn" id="pSound" type="button">⚙️ 소리</button></div>
      <button class="btn" id="pQuit" type="button">그만두기</button></div>
      <p class="hint">그만두면 이 판은 실패로 기록돼요</p>`, 'pausepop');
    pop.querySelector('#pResume')!.addEventListener('click', () => { sfx('click'); closePop(); p.play.start(); });
    pop.querySelector('#pSound')!.addEventListener('click', () => openSound());
    pop.querySelector('#pPad')!.addEventListener('click', () => openControls(() => pauseAgain()));
    pop.querySelector('#pQuit')!.addEventListener('click', () => { sfx('click'); void giveUp(false); });
    pop.querySelector('#pRetry')!.addEventListener('click', () => { sfx('click'); enterLandscape(); void giveUp(true); });
  }
  const pauseAgain = () => {
    const p = playing;
    if (p && p.play.paused && !p.play.finished) { p.play.start(); pauseRun(); }
  };
  $('pauseBtn').addEventListener('click', () => (drill ? pauseDrill(drill) : pauseRun()));

  async function giveUp(retry: boolean) {
    const p = playing;
    if (!p || p.sent) return;
    const log = p.play.giveUp();
    p.play.destroy();
    p.sent = true;
    document.querySelectorAll<HTMLButtonElement>('.pausepop button').forEach(b => { b.disabled = true; });
    const res = await api.giveUp(reportOf(p, log)).catch(() => null);
    applyResult(res, p.play.run.s);
    playing = null;
    if (retry) {
      closePop();
      if (await begin(p.map, p.char)) return;
    }
    closePop();
    openMap();
  }

  addEventListener('pagehide', () => {
    const p = playing;
    if (!p || p.sent) return;
    p.sent = true;
    p.hidden = true;
    const log = p.play.finished ? p.play.log.toString() : p.play.giveUp();
    void (p.play.finished ? api.finish(reportOf(p, log)) : api.giveUp(reportOf(p, log))).catch(() => null);
  });
  addEventListener('pageshow', e => {
    const p = playing;
    if (!e.persisted || !p || !p.hidden) return;
    p.play.destroy();
    playing = null;
    closePop();
    openMap();
    void refresh();
  });

  async function ended(log: string) {
    const p = playing;
    if (!p || p.sent) return;
    p.sent = true;
    const clear = p.play.run.s.result === 'clear';
    bgm(clear ? 'win' : 'lose');
    showEnd(p, undefined);
    const res = await api.finish(reportOf(p, log)).catch(() => null);
    applyResult(res, p.play.run.s);
    if (playing === p) showEnd(p, res);
  }

  function applyResult(res: FinishResult | null | undefined, s: Parameters<typeof codexOf>[0]) {
    if (!res || !res.verified) return;
    info.cleared = res.cleared.length ? res.cleared : info.cleared;
    info.total = res.total;
    if (typeof res.siaCoins === 'number') info.siaCoins = res.siaCoins;
    if (res.totalRank != null) info.totalRank = res.totalRank;
    if (res.missions) {
      mis.set(res.missions);
      if (res.missions.gained) sfx('coin', { delay: 300 });
      // 결과를 기다리는 사이 새 판을 열었으면 그 판의 알림 기준도 서버 진행으로
      watch.rebase(res.missions);
    }
    if (res.unlocked && !info.unlocked.includes(res.unlocked)) info.unlocked = [...info.unlocked, res.unlocked];
    if (res.result === 'clear') {
      const b = info.best[String(res.map)] ?? { ticks: null, deaths: 0, character: null, score: 0 };
      if (res.bestTicks != null) b.ticks = res.bestTicks;
      b.score = Math.max(b.score, res.bestScore);
      info.best[String(res.map)] = b;
    }
    {
      const cx = codexOf(s);
      info.codex = { foe: [...new Set([...info.codex.foe, ...cx.foe])], boss: [...new Set([...info.codex.boss, ...cx.boss])] };
    }
  }

  /** 결과 창 (res undefined = 서버 답 기다리는 중) */
  function showEnd(p: NonNullable<typeof playing>, res: FinishResult | null | undefined) {
    const s = p.play.run.s;
    const clear = s.result === 'clear';
    const def = MAPS[p.map - 1];
    const notes: string[] = [];
    if (res === undefined) notes.push('<span class="wait">기록 보내는 중…</span>');
    else if (res === null) notes.push('<span class="bad">기록을 보내지 못했어요 — 나중에 다시 보내요</span>');
    else if (!res.verified) notes.push(`<span class="bad">기록이 인정되지 않았어요 (${esc(res.reason ?? '')})</span>`);
    else {
      if (res.newBestTime) notes.push('<span class="tag">⏱ 새 최단 기록!</span>');
      if (res.newBestScore) notes.push('<span class="tag">⭐ 새 최고 점수!</span>');
      if (res.unlocked) notes.push(`<span class="tag pink">🎉 ${esc(heroName(res.unlocked))} 함께해요!</span>`);
      if (res.coin) notes.push('<span class="coin">🪙 해피코인 +1</span>');
      if (res.mapRank) notes.push(`<span>🏆 이 맵 ${res.mapRank}위</span>`);
    }
    // 오늘의 미션: 이 판으로 깬 미션이 있으면 카드, 아니면 한 줄
    const mv = res?.verified ? res.missions : null;
    const misBox = mv && mv.newly.length ? missionsHtml(mv, misText, { compact: true })
      : mv ? `<div class="misline">🎯 오늘의 미션 ${mv.list.filter(m => m.done).length}/3</div>` : '';
    const deathTxt = s.deaths ? `💀 ${s.deaths}번` : '💀 0번 (노 데스!)';
    const body = clear
      ? `<h2>🎉 ${def.id}. ${esc(def.name)} 깼다!</h2>
        <div class="tally">
          <div><span>걸린 시간</span><b>${fmtTime(p.play.log.ticks)}</b></div>
          <div><span>쓰러진 횟수</span><b>${deathTxt}</b></div>
          <div><span>물리친 요괴 · 보물</span><b>${fmt(s.score - s.timeBonus - s.noDeathBonus)}</b></div>
          <div><span>남은 시간 보너스</span><b>+${fmt(s.timeBonus)}</b></div>
          ${s.noDeathBonus ? `<div><span>노 데스 보너스</span><b>+${fmt(s.noDeathBonus)}</b></div>` : ''}
          <div class="sum"><span>점수</span><b>${fmt(res?.verified ? res.score : s.score)}</b></div>
        </div>`
      : `<h2>${s.why === 'quit' ? '그만뒀어요' : '게임 오버'} <small>${def.id}. ${esc(def.name)}</small></h2>
        <div class="tally">
          <div><span>버틴 시간</span><b>${fmtTime(p.play.log.ticks)}</b></div>
          <div><span>쓰러진 횟수</span><b>💀 ${s.deaths}번</b></div>
          <div class="sum"><span>점수</span><b>${fmt(s.score)}</b></div>
        </div><p class="hint">이어하기는 몇 번이든 — 목숨 3개로 맵 처음부터</p>`;
    const last = p.map >= MAPS.length;
    const btns = clear
      ? `${last ? '<button class="btn primary" id="rEnding" type="button">🌕 엔딩 보기</button>' : `<button class="btn primary" id="rNext" type="button">다음 맵 ▶</button>`}
         <button class="btn" id="rRetry" type="button">다시하기</button><button class="btn" id="rMap" type="button">🗺️ 지도</button><button class="btn" id="rHome" type="button">처음으로</button>`
      : `<button class="btn primary" id="rRetry" type="button">이어하기 ▶</button><button class="btn" id="rMap" type="button">🗺️ 지도</button><button class="btn" id="rHome" type="button">처음으로</button>`;
    const pop = openPop(`${body}<div class="notes">${notes.join('')}</div>${misBox}<div class="popbtns">${btns}</div>`, clear ? 'endpop win' : 'endpop');
    const leave = () => { p.play.destroy(); if (playing === p) playing = null; };
    pop.querySelector('#rRetry')?.addEventListener('click', () => { sfx('click'); enterLandscape(); leave(); void begin(p.map, p.char).then(ok => { if (!ok) openMap(); }); });
    pop.querySelector('#rNext')?.addEventListener('click', () => {
      sfx('click');
      const n = p.map + 1;
      if (!mapOpen(info, n)) {
        toast('기록을 보내는 중이에요 — 잠시만요');
        void api.flush().catch(() => null).then(() => refresh()).then(() => {
          if (!mapOpen(info, n)) toast('기록을 아직 못 보냈어요 — 지도에서 다시 해 보세요');
        });
        return;
      }
      leave();
      closePop();
      selMap = n;
      openSelect('map');
    });
    pop.querySelector('#rMap')?.addEventListener('click', () => { sfx('click'); leave(); closePop(); openMap(); });
    pop.querySelector('#rHome')?.addEventListener('click', () => { sfx('click'); leave(); closePop(); show('title'); renderTitle(); });
    pop.querySelector('#rEnding')?.addEventListener('click', () => { sfx('click'); leave(); closePop(); openStory(ENDING, () => { show('title'); renderTitle(); }); });
    if (res && clear && res.newClear && unlockOfMap(p.map)) preload([fullUrl(unlockOfMap(p.map)!)]);
  }

  // ---------- 연습 (이미 깬 맵을 중간 지점 · 보스 방 앞에서 — 기록되지 않는다) ----------
  // 서버 판을 열지 않는다: 판 번호(run)가 없어 끝 보고를 만들 수 없고, 이 구역은 서버 통신을 하나도 쓰지 않는다 (tests/drill.test.ts 가 지킨다).
  // 끝 보고를 보내는 곳(판이 끝남 · 그만두기 · 화면을 떠남)은 모두 '진짜 판' 변수만 보는데, 연습 판은 drill 에만 담긴다.
  interface Drill { map: number; cp: number; char: string; play: Play }
  let drill: Drill | null = null;
  $('drillTag').textContent = DRILL_LABEL;
  /** 캐릭터 고르기의 [🥋 연습] (깬 맵에서만 보인다): 어디서 시작할지 고르기 */
  function openDrill(map: number, char: string) {
    if (!canDrill(info, map)) return;
    const def = MAPS[map - 1];
    const pop = openPop(`<h2>🥋 연습 <small>${def.id}. ${esc(def.name)}</small></h2>
      <p class="drillnote">${DRILL_LABEL}</p>
      <div class="drillspots">${drillSpots(map).map(s => `<button type="button" class="spot" data-cp="${s.cp}"><b>${esc(s.name)}</b><small>${esc(s.note)}</small></button>`).join('')}</div>
      <p class="hint">${esc(josa(heroName(char), '과', '와'))} 목숨 ${LIVES.start}개로 그 자리에서 시작해요. 기록 · 랭킹 · 미션 · 해피코인 · 도감과는 상관없어요.</p>
      <div class="popbtns"><button class="btn" id="popClose" type="button">닫기</button></div>`, 'dismiss drillpop');
    pop.querySelector('#popClose')!.addEventListener('click', closePop);
    pop.querySelectorAll<HTMLButtonElement>('.spot').forEach(b => b.addEventListener('click', () => {
      sfx('click');
      enterLandscape();
      beginDrill(map, Number(b.dataset.cp), char);
    }));
  }
  /** 연습 판 시작 (false = 시작하지 않음). 서버가 깼다고 알려 준 맵 · 그 맵에 있는 자리 · 지금 쓸 수 있는 캐릭터만 */
  function beginDrill(map: number, cp: number, char: string): boolean {
    if (playing || drill || starting) return false;
    closePop();
    if (!canDrill(info, map) || !drillSpots(map).some(s => s.cp === cp) || !available(char)) { toast('깬 맵만 연습할 수 있어요'); return false; }
    const run = createRun(map, char as CharId, Math.floor(Math.random() * 2147483647), { cp });
    show('play');
    bgm('main');
    const play: Play = new Play(run, {
      sfx, vibe,
      onEnd: () => endDrill(d),
      onPause: () => pauseDrill(d),
      onBoss: on => bgm(on ? 'boss' : 'main'),
    }, { guide: false });
    play.speed = DEV.slow;
    const d: Drill = { map, cp, char, play };
    drill = d;
    const def = MAPS[map - 1];
    $('hStage').textContent = `연습 · ${def.id}. ${def.name}`;
    $('drillTag').classList.remove('hidden');
    $('keyHint').classList.toggle('hidden', !matchMedia('(pointer: fine)').matches);
    play.start();
    if (opts.local) (window as unknown as { __yokai?: unknown }).__yokai = { feed: (log: string) => play.feed(log), run, play };
    return true;
  }
  function leaveDrill(d: Drill) {
    d.play.destroy();
    if (drill === d) drill = null;
    $('drillTag').classList.add('hidden');
  }
  const drillToMap = (d: Drill) => { leaveDrill(d); closePop(); openMap(); };
  const drillAgain = (d: Drill) => { enterLandscape(); leaveDrill(d); if (!beginDrill(d.map, d.cp, d.char)) openMap(); };
  /** 연습이 끝남 (목숨을 다 씀 · 깸): 이 기기 화면에만 알려 주고 지도로 돌아간다 — 어디에도 보내지 않는다 */
  function endDrill(d: Drill) {
    if (drill !== d) return;
    const s = d.play.run.s;
    const clear = s.result === 'clear';
    bgm(clear ? 'win' : 'lose');
    const def = MAPS[d.map - 1];
    const pop = openPop(`<h2>${clear ? '🎉 연습 성공!' : '연습 끝'} <small>${def.id}. ${esc(def.name)}</small></h2>
      <p class="drillnote">${DRILL_LABEL}</p>
      <div class="tally">
        <div><span>${clear ? '걸린 시간' : '버틴 시간'}</span><b>${fmtTime(d.play.log.ticks)}</b></div>
        <div><span>쓰러진 횟수</span><b>💀 ${s.deaths}번</b></div>
      </div>
      <div class="popbtns"><button class="btn" id="dMap" type="button">🗺️ 지도로</button><button class="btn primary" id="dAgain" type="button">한 번 더 ▶</button></div>`, clear ? 'endpop win drillpop' : 'endpop drillpop');
    pop.querySelector('#dMap')!.addEventListener('click', () => { sfx('click'); drillToMap(d); });
    pop.querySelector('#dAgain')!.addEventListener('click', () => { sfx('click'); drillAgain(d); });
  }
  /** 연습 멈춤 창 (⏸ · Esc · 탭 가림 · 세로로 듦). 창이 닫힌 채 멈춰 있으면 다시 띄운다 */
  function pauseDrill(d: Drill) {
    if (drill !== d || d.play.finished) return;
    if (d.play.paused && !$('overlay').classList.contains('hidden')) return;
    d.play.pause();
    const pop = openPop(`<h2>잠깐 쉬어요</h2>
      <p class="drillnote">${DRILL_LABEL}</p>
      <div class="popbtns col"><button class="btn primary" id="pResume" type="button">계속하기 ▶</button>
      <button class="btn" id="pRetry" type="button">그 자리에서 다시</button>
      <div class="row"><button class="btn" id="pPad" type="button">🎮 조작</button><button class="btn" id="pSound" type="button">⚙️ 소리</button></div>
      <button class="btn" id="pQuit" type="button">연습 그만하기</button></div>`, 'pausepop drillpop');
    pop.querySelector('#pResume')!.addEventListener('click', () => { sfx('click'); closePop(); d.play.start(); });
    pop.querySelector('#pSound')!.addEventListener('click', () => openSound());
    pop.querySelector('#pPad')!.addEventListener('click', () => openControls(() => pauseDrill(d)));
    pop.querySelector('#pQuit')!.addEventListener('click', () => { sfx('click'); drillToMap(d); });
    pop.querySelector('#pRetry')!.addEventListener('click', () => { sfx('click'); drillAgain(d); });
  }

  // ---------- 진행 다시 읽기 ----------
  async function refresh() {
    try { info = await api.state(); } catch { /* 그대로 */ }
    renderAll();
  }
  function renderAll() {
    if (screen === 'title') renderTitle();
    else if (screen === 'map') renderMap();
    else if (screen === 'select') renderSelect();
  }

  // 시작 화면
  show('title');
  renderTitle();
  if (DEV.map) { selMap = DEV.map; void begin(DEV.map, hero); }
}
