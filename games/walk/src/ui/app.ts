/**
 * 시아산책 화면: 처음(모험 · 끝없는 산책 · 랭킹 · 친구 · 상점) → 친구 고르기 → 지역 지도(12지역 × 3판, 별 · 최고 점수 · 목숨) →
 * 판(캔버스 + 점수 · 시간 · 진행 막대 + 조이스틱 · 점프 버튼) → 결과(점수 정산 · 별 / 실패 / 끝없는 산책 거리).
 * 판은 기기에서 돌고(규칙 = 서버와 같은 src/rules.ts), 끝나면 입력 기록을 보내 서버(walk-finish)가 다시 돌려 확정한다.
 * 📅 오늘의 도전: 끝없는 산책을 그날 모두 같은 길로 (누구나 · 목숨 없이, 기록은 오늘의 도전 순위에만).
 * 🎯 오늘의 미션: 처음 화면 카드(넓은 화면) · 위 띠 알약(누르면 창), 판 중 알림, 결과 창 (진행 · 보상은 서버 walk_finish_verified → _mission_add('walk')).
 */
import { GROUND_Y, REGIONS, STAGES, STAGE_COUNT, SUB, ZODIAC, createRun, quit, type EndWhy, type Run } from '../rules.ts';
import {
  ApiError, fmtCountdown, livesNow, makeReport, stageOpen,
  type DailyStatus, type FinishResult, type StartResult, type WalkApi, type WalkInfo,
} from '../net/api.ts';
import { createMissionWatch, missionView, rowText, type MissionRow } from '../../../../supabase/functions/_shared/missions.ts';
import { MISSIONS, runStats } from '../../../../supabase/functions/_shared/walk/missions.ts';
import { createMissionStore, missionsHtml, renderHomeMissions } from '../../../../shared/missions-ui.js';
import { enterLandscape, type BuyCharacterResult, type SoundModule } from '../net/world.ts';
import { faceUrl, fullUrl, preload, propUrl, regionUrl, sideUrl, walkArt, yokaiUrl } from '../assets.ts';
import { ANIMAL, LOOKS, NICK, lookOf } from './regions.ts';
import { Play } from './play.ts';

export interface AppOpts {
  api: WalkApi;
  info: WalkInfo;
  local: boolean;
  loadSound: () => Promise<SoundModule>;
  openRanking: () => Promise<boolean>;
}

type Screen = 'title' | 'select' | 'map' | 'play';
const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const fmt = (n: number) => Math.round(n).toLocaleString('ko-KR');
const esc = (s: string) => s.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
const stageName = (n: number) => `${Math.ceil(n / 3)}-${((n - 1) % 3) + 1}`;
const HERO_KEY = 'siawalk:hero';
/** 맨 처음 판의 조이스틱 · 점프 버튼 안내를 다 봤나 */
const GUIDE_KEY = 'siawalk:guided';
/** 판마다 빠짐 · 부딪힘 횟수 (화면이 센 것 — 결과 창의 '왜 졌는지') */
const missOf = new WeakMap<Run, { fall: number; hit: number; drum: number }>();
const store = {
  get(k: string) { try { return localStorage.getItem(k); } catch { return null; } },
  set(k: string, v: string) { try { localStorage.setItem(k, v); } catch { /* 저장 못 함 */ } },
};
const HEART = '<svg viewBox="0 0 24 22" aria-hidden="true"><path d="M12 21 C5 15 1 11.5 1 7 A5.5 5.5 0 0 1 12 4.2 A5.5 5.5 0 0 1 23 7 C23 11.5 19 15 12 21Z"/></svg>';
const STAR = (on: boolean) => `<i class="st${on ? ' on' : ''}">★</i>`;
const stars3 = (n: number) => [1, 2, 3].map(i => STAR(i <= n)).join('');
/** 지역 판 안내 (새로 나오는 것). 여러 줄이면 스테이지마다 돌아가며 (1스테이지 = 첫 줄) */
const TIPS: (string | string[])[] = [
  '점프 버튼을 길게 누르면 높이, 짧게 누르면 낮게 뛰어요',
  '높은 돌담은 점프를 길게 눌러 넘어요',
  ['꼬마 요괴에 닿지 않게 밑으로 지나거나 넘어요', '통나무 계단은 한 칸씩 짧게 뛰어 오르내려요'],
  '북을 밟으면 아주 높이 튀어 올라요',
  '덩굴에 뛰어 매달리고, 점프 버튼으로 놓아요',
  ['굴러오는 통나무를 보고 뛰어넘어요', '덩굴이 둘이면 날아가며 다음 덩굴을 잡아요'],
  '긴 연못은 걸으면서 길게 뛰어야 건너요 (서서 뛰면 제자리)',
  '움직이는 발판에 올라타요',
  '통통 튀는 공은 밑으로 지나거나 넘어요',
  '발판 위를 나는 요괴를 조심해요',
  '시간이 짧아요! 쉬지 말고 걸어요',
  '마지막 축제! 모든 장애물이 나와요',
];

export function startApp(opts: AppOpts) {
  const { api } = opts;
  let info = opts.info;
  let infoAt = Date.now();
  let screen: Screen = 'title';
  let selectFrom: Screen = 'title';

  // ---------- 소리 · 진동 ----------
  let snd: SoundModule | null = null;
  const sfx = (name: string, o?: { volume?: number; rate?: number; delay?: number }) => { try { snd?.play(name, o); } catch { /* 소리 없어도 계속 */ } };
  let bgmScene = 'main';
  const bgm = (scene: string) => { bgmScene = scene; try { snd?.playBgm('walk', scene); } catch { /* 배경음 없어도 계속 */ } };
  opts.loadSound().then(m => { snd = m; bgm(bgmScene); }).catch(() => {});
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
  let hero = store.get(HERO_KEY) || info.character || 'rat';
  const fixHero = () => { if (!available(hero)) hero = available(info.character) ? info.character : 'rat'; };
  fixHero();
  void refreshCat().then(() => { const h = store.get(HERO_KEY); if (h && available(h)) hero = h; fixHero(); renderAll(); });
  // 메뉴 화면 뒤: 첫 지역 그림이 천천히 흐른다 (전체 주소 — CSS 변수 상대 url 함정 피함). 판 화면(in-game)에서는 숨김
  const menuBg = document.createElement('div');
  menuBg.className = 'menubg';
  menuBg.setAttribute('aria-hidden', 'true');
  menuBg.style.backgroundImage = `url("${regionUrl(LOOKS[0].bg)}")`;
  document.body.prepend(menuBg);
  preload([sideUrl(hero), regionUrl(LOOKS[0].bg), propUrl('goalFlag'), propUrl('bell'), propUrl('clock'), propUrl('log'), propUrl('pouch'), propUrl('treasure'), yokaiUrl('wisp'), ...(['drum', 'drum-hit', 'vine-anchor', 'plat-stone', 'plat-pillar', 'plat-raft', 'fence-low', 'fence-high', 'ball', 'goal-arch', 'goal-flag', 'checkpoint', 'checkpoint-on', 'mound', 'mound-basket', 'ground-grass', 'ground-grass-edge'] as const).map(walkArt)]);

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
  /** 서버의 규칙 판(WALK_RULES)이 이 탭과 다르다 (탭을 연 뒤 새 규칙이 배포됐다): 새로고침 안내 (맞고의 '새 버전' 창과 같은 방식) */
  const OUTDATED = '새 버전이 나왔어요 — 새로고침해 주세요';
  const reload = () => {
    // 캐시에 남은 예전 화면 파일을 다시 받지 않게 주소에 시각을 붙여 새로 연다
    const u = new URL(location.href);
    u.searchParams.set('v', String(Date.now()));
    location.replace(u.href);
  };
  function showOutdated() {
    const pop = openPop(`<h2>새 버전이 나왔어요</h2><p>새로고침해 주세요 · 목숨은 쓰지 않았어요</p>
      <div class="popbtns"><button class="btn primary" id="oReload" type="button">새로고침</button></div>`);
    pop.querySelector('#oReload')!.addEventListener('click', reload);
  }
  $('overlay').addEventListener('click', e => {
    if (e.target === $('overlay') && $('pop').classList.contains('dismiss')) closePop();
  });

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
    renderHomeMissions($('titleMis'), v, misText);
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

  // ---------- 📅 오늘의 도전 (오늘 내 기록) ----------
  let daily: DailyStatus | null = null;
  const refreshDaily = () => api.dailyStatus().then(d => { if (d) { daily = d; if (screen === 'title') renderTitle(); } }).catch(() => {});
  void refreshDaily();

  function show(s: Screen) {
    screen = s;
    for (const id of ['title', 'select', 'map', 'play'] as const) $(id).classList.toggle('hidden', id !== s);
    document.body.classList.toggle('in-game', s === 'play');
    if (s !== 'play') bgm('main');
  }

  const lives = () => (info.isAdmin ? { lives: info.maxLives, next: 0 } : livesNow(info, infoAt, Date.now()));
  function livesHtml(): string {
    if (info.isAdmin) return `<span class="hearts">${Array.from({ length: 5 }, () => `<i class="h on">${HEART}</i>`).join('')}</span><small>∞</small>`;
    const l = lives();
    const hs = Array.from({ length: info.maxLives }, (_, i) => `<i class="h${i < l.lives ? ' on' : ''}">${HEART}</i>`).join('');
    return `<span class="hearts" aria-label="목숨 ${l.lives}개">${hs}</span>${l.lives < info.maxLives ? `<small>+1 ${fmtCountdown(l.next)}</small>` : ''}`;
  }
  function renderLives() {
    $('tLives').innerHTML = livesHtml();
    $('mLives').innerHTML = livesHtml();
    const wait = document.getElementById('waitNum');
    if (wait) {
      const l = lives();
      if (l.lives > 0) { const go = document.getElementById('goWrap'); if (go) renderStagePopGo(); }
      else wait.textContent = fmtCountdown(l.next);
    }
  }
  setInterval(() => { if (screen !== 'play') renderLives(); }, 1000);
  const coinsText = () => `🪙 ${fmt(info.siaCoins)}`;

  // ---------- 처음 ----------
  function renderTitle() {
    $('tCoins').textContent = coinsText();
    renderLives();
    $('titleHeroImg').setAttribute('src', fullUrl(hero));
    $('titleHeroName').textContent = NICK[hero] ?? '';
    const badge = $('titleBadge');
    badge.textContent = info.title ? `🏅 ${info.title}` : '';
    badge.classList.toggle('hidden', !info.title);
    const eb = $<HTMLButtonElement>('endlessBtn');
    eb.classList.toggle('locked', !info.endlessOpen);
    $('endlessNote').textContent = info.endlessOpen ? (info.endlessBest ? `최고 ${fmt(info.endlessBest)}m` : '갈수록 빨라져요') : '🔒 36판을 모두 깨면';
    $('dailyNote').textContent = daily?.best != null ? `오늘 ${fmt(daily.best)}m${daily.place ? ` · ${fmt(daily.place)}위` : ''}` : '모두 같은 길 · 목숨 없이';
    renderMissions();
    const pn = $('pendingNote');
    const pend = api.pendingCount();
    pn.textContent = pend ? `아직 못 보낸 기록 ${pend}개 — 다음에 다시 보낼게요` : '';
    pn.classList.toggle('hidden', !pend);
  }
  $('advBtn').addEventListener('click', () => { sfx('click'); openMap(); });
  $('endlessBtn').addEventListener('click', () => {
    sfx('click');
    if (!info.endlessOpen) { toast('36판을 모두 깨면 끝없는 산책이 열려요'); return; }
    if (lives().lives < 1) { toast(`목숨이 없어요 · 다음 목숨까지 ${fmtCountdown(lives().next)}`); return; }
    enterLandscape();
    void begin(null);
  });
  $('dailyBtn').addEventListener('click', () => {
    sfx('click');
    // 안드로이드: 이 터치 안에서 전체 화면 + 가로 잠금 (목숨은 쓰지 않는다)
    enterLandscape();
    void begin(null, true);
  });
  $('rankBtn').addEventListener('click', () => { sfx('click'); void openRank(); });
  $('charBtn').addEventListener('click', () => { sfx('click'); openSelect('title', hero); });
  $('titleHero').addEventListener('click', () => { sfx('click'); openSelect('title', hero); });
  $('shopBtn').addEventListener('click', () => { sfx('click'); openSelect('title', 'cat'); });
  $('tSound').addEventListener('click', () => openSound());

  async function openRank() {
    if (await opts.openRanking()) return;
    // 테스트 모드: 이 기기 기록만
    const [a, e] = await Promise.all([api.rankings('adventure').catch(() => []), api.rankings('endless').catch(() => [])]);
    const rows = (list: { place: number; nickname: string; value: number }[], unit: string) =>
      list.length ? list.map(r => `<li><b>${r.place}</b><span data-nobrand>${esc(r.nickname)}</span><em>${fmt(r.value)}${unit}</em></li>`).join('') : '<li class="none">아직 기록이 없어요</li>';
    const pop = openPop(`<h2>🏆 랭킹</h2><div class="rankcols"><div><h3>모험 총점</h3><ol>${rows(a, '점')}</ol></div><div><h3>끝없는 산책</h3><ol>${rows(e, 'm')}</ol></div></div>
      <div class="popbtns"><button class="btn" id="popClose">닫기</button></div>`, 'dismiss');
    pop.querySelector('#popClose')!.addEventListener('click', closePop);
  }

  // ---------- 친구 고르기 ----------
  let focus = hero;
  function openSelect(from: Screen, id: string) {
    selectFrom = from;
    focus = id;
    show('select');
    renderSelect();
    void refreshCat().then(() => { if (screen === 'select') renderSelect(); });
  }
  $('selBack').addEventListener('click', () => { sfx('click'); if (selectFrom === 'map') openMap(); else { show('title'); renderTitle(); } });
  const ALL = [...ZODIAC, 'cat'] as string[];
  function renderSelect() {
    $('sCoins').textContent = coinsText();
    const grid = $('charGrid');
    grid.textContent = '';
    for (const id of ALL) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = `ch${id === focus ? ' sel' : ''}${available(id) ? '' : ' locked'}${id === hero ? ' cur' : ''}${id === 'cat' ? ' cat' : ''}`;
      b.innerHTML = `<img src="${faceUrl(id)}" alt="" /><span>${NICK[id]}</span>${available(id) ? '' : '<i class="lock">🔒</i>'}`;
      b.addEventListener('click', () => { sfx('click'); focus = id; renderSelect(); });
      grid.append(b);
    }
    const box = $('charInfo');
    const ok = available(focus);
    let cond = '';
    let buy = '';
    if (!ok) {
      if (focus === 'cat') {
        const have = catProg?.have ?? Math.floor(info.cleared / 3);
        const need = catProg?.need ?? 3;
        cond = `3지역(호랑이)까지 깨면 해피코인 80개로 데려올 수 있어요 <b>(${Math.min(have, need)}/${need}지역)</b>`;
        buy = `<button class="btn primary" id="buyCat" type="button" ${have >= need ? '' : 'disabled'}>🪙 80개로 데려오기</button>`;
      } else {
        const i = ZODIAC.indexOf(focus as (typeof ZODIAC)[number]);
        cond = `${i + 1}지역 '${LOOKS[i].name}'을 모두 깨면 함께 걸어요`;
      }
    }
    box.innerHTML = `<div class="bigpic${ok ? '' : ' locked'}"><img src="${fullUrl(focus)}" alt="" /></div>
      <div class="cname">${NICK[focus]} <small>${ANIMAL[focus]}</small></div>
      <p class="cdesc">${ok ? '모두 똑같이 걷고 뛰어요. 마음에 드는 친구와 산책해요!' : cond}</p>
      ${ok ? `<button class="btn primary" id="pickHero" type="button" ${focus === hero ? 'disabled' : ''}>${focus === hero ? '함께 걷는 중' : '이 친구로 ▶'}</button>` : buy}`;
    box.querySelector('#pickHero')?.addEventListener('click', () => {
      sfx('toggle');
      hero = focus;
      store.set(HERO_KEY, hero);
      preload([sideUrl(hero)]);
      if (selectFrom === 'map') openMap();
      else { show('title'); renderTitle(); }
    });
    box.querySelector('#buyCat')?.addEventListener('click', async e => {
      const btn = e.currentTarget as HTMLButtonElement;
      btn.disabled = true;
      const r: BuyCharacterResult = await api.buyCat().catch(() => ({ ok: false, reason: 'error' as const }));
      if (r.ok) {
        catOwned = true;
        if (typeof r.siaCoins === 'number') info.siaCoins = r.siaCoins;
        sfx('coin');
        toast('야옹이를 데려왔어요!');
      } else {
        toast(r.reason === 'coin' ? '해피코인이 모자라요' : r.reason === 'condition' ? '3지역까지 깨면 데려올 수 있어요' : r.reason === 'owned' ? '이미 함께하고 있어요' : '지금은 데려오지 못했어요. 잠시 뒤 다시 해 주세요');
        if (r.reason === 'owned') catOwned = true;
      }
      renderSelect();
    });
  }

  // ---------- 지역 지도 ----------
  function openMap() {
    show('map');
    renderMap();
    // 지금 할 판이 있는 지역으로
    const r = Math.min(REGIONS, Math.floor(Math.min(info.cleared, STAGE_COUNT - 1) / 3) + 1);
    const card = $('regions').children[r - 1] as HTMLElement | undefined;
    if (card) $('regions').scrollLeft = card.offsetLeft - 16;
  }
  $('mapBack').addEventListener('click', () => { sfx('click'); show('title'); renderTitle(); });
  $('mHero').addEventListener('click', () => { sfx('click'); openSelect('map', hero); });
  function renderMap() {
    $('mCoins').textContent = coinsText();
    $('mHero').innerHTML = `<img src="${faceUrl(hero)}" alt="" />${NICK[hero]}`;
    renderLives();
    const wrap = $('regions');
    wrap.textContent = '';
    const next = Math.min(STAGE_COUNT, info.cleared + 1);
    for (let r = 1; r <= REGIONS; r++) {
      const look = lookOf(r);
      const first = (r - 1) * 3 + 1;
      const open = stageOpen(info, first);
      const done = [0, 1, 2].every(k => (info.stars[String(first + k)] ?? 0) > 0);
      const card = document.createElement('div');
      card.className = `region${open ? '' : ' locked'}${done ? ' done' : ''}`;
      card.style.setProperty('--band', look.band);
      const pic = document.createElement('div');
      pic.className = 'rpic';
      pic.style.backgroundImage = `url("${regionUrl(look.bg)}")`;
      pic.innerHTML = `<span class="rnum">${r}</span><img class="rz" src="${faceUrl(look.zodiac)}" alt="" />${done ? '<span class="rdone">✔</span>' : ''}`;
      card.append(pic);
      const name = document.createElement('div');
      name.className = 'rname';
      name.textContent = `${ANIMAL[look.zodiac]} · ${look.name}`;
      card.append(name);
      const row = document.createElement('div');
      row.className = 'stages';
      for (let k = 0; k < 3; k++) {
        const n = first + k;
        const ok = stageOpen(info, n);
        const st = info.stars[String(n)] ?? 0;
        const b = document.createElement('button');
        b.type = 'button';
        b.className = `stage${ok ? '' : ' locked'}${st ? ' clear' : ''}${n === next && !st ? ' next' : ''}`;
        b.innerHTML = `<b>${ok ? k + 1 : '🔒'}</b><span class="s3">${stars3(st)}</span><small>${info.best[String(n)] ? fmt(info.best[String(n)]) : ok ? '도전!' : ''}</small>`;
        // 잠긴 판도 눌리게 둔다: 꺼 두면 눌러도 아무 일이 없어 왜 안 되는지 알 수 없다 → 까닭을 한 줄로
        if (!ok) b.setAttribute('aria-disabled', 'true');
        b.addEventListener('click', () => {
          sfx('click');
          if (!ok) { toast(open ? '🔒 앞 판을 먼저 깨면 열려요' : '🔒 앞 지역을 모두 깨면 열려요'); return; }
          openStagePop(n);
        });
        row.append(b);
      }
      card.append(row);
      if (!open) {
        const lk = document.createElement('div');
        lk.className = 'rlock';
        lk.textContent = '🔒 앞 지역 먼저';
        card.append(lk);
      }
      wrap.append(card);
    }
    const rk = info.rank ? ` · ${fmt(info.rank)}위` : '';
    $('mapTotal').textContent = `모험 총점 ${fmt(info.total)}점${rk} · 깬 판 ${Math.min(info.cleared, STAGE_COUNT)}/${STAGE_COUNT}`;
  }

  let popStage = 0;
  function openStagePop(n: number) {
    popStage = n;
    const def = STAGES[n - 1];
    const look = lookOf(def.region);
    const best = info.best[String(n)] ?? 0;
    const st = info.stars[String(n)] ?? 0;
    const pop = openPop(`<h2>${stageName(n)} <small>${esc(look.name)}</small></h2>
      <div class="sinfo"><span>⏱ ${def.limit}초</span><span class="s3 big">${stars3(st)}</span><span>${best ? `최고 ${fmt(best)}점` : '처음 도전'}</span></div>
      <p class="hint">★ 깨기 · ★★ 실수 없이 · ★★★ 실수 없이 + 금 복주머니</p>
      <div id="goWrap"></div>
      <div class="popbtns"><button class="btn" id="popClose" type="button">닫기</button></div>`, 'stagepop dismiss');
    pop.querySelector('#popClose')!.addEventListener('click', () => { sfx('click'); closePop(); });
    renderStagePopGo();
  }
  function renderStagePopGo() {
    const wrap = document.getElementById('goWrap');
    if (!wrap) return;
    const l = lives();
    if (l.lives < 1) {
      wrap.innerHTML = `<div class="wait">목숨이 없어요 · 다음 목숨까지 <b id="waitNum">${fmtCountdown(l.next)}</b></div>`;
      return;
    }
    wrap.innerHTML = `<button class="btn primary big" id="goBtn" type="button">출발 ▶ <small>${info.isAdmin ? '' : '목숨 1개'}</small></button>`;
    wrap.querySelector('#goBtn')!.addEventListener('click', () => {
      // 안드로이드: 이 터치 안에서 전체 화면 + 가로 잠금
      enterLandscape();
      void begin(popStage);
    });
  }

  // ---------- 판 ----------
  /** hidden = 페이지를 떠나며(pagehide) 보낸 판 (bfcache 로 돌아오면 치운다) */
  /** finishing = 끝난 판의 finish 답을 받아 반영하기까지 (다시 · 다음은 이걸 기다린 뒤 시작해야 다음 판이 열려 있고 목숨 수가 맞다) */
  /** day = 오늘의 도전 판이면 그날 (끝없는 산책과 같은 규칙, 그날 모두 같은 씨앗) */
  let playing: { start: StartResult; stage: number | null; day?: string; play: Play; sent: boolean; hidden?: boolean; finishing?: Promise<void> } | null = null;
  let starting = false;
  /** 판 시작을 보낼 때마다 +1: 늦게 온 finish 답이 그 뒤 시작으로 줄어든 목숨을 덮어쓰지 않게 */
  let startSeq = 0;

  // ---------- 처음 하는 친구 안내 ----------
  let tipH = 0;
  function showTip(text: string, ms: number) {
    const tip = $('tip');
    tip.textContent = `💡 ${text}`;
    tip.classList.remove('hidden');
    clearTimeout(tipH);
    tipH = window.setTimeout(() => tip.classList.add('hidden'), ms);
  }
  function hideTip() { clearTimeout(tipH); $('tip').classList.add('hidden'); }
  function showGuide(walk: boolean, jump: boolean) {
    $('gWalk').classList.toggle('hidden', !walk);
    $('gJump').classList.toggle('hidden', !jump);
    $('play').classList.toggle('guidewalk', walk);
  }

  /**
   * 판마다 틱 뒤에 부르는 안내 (화면만, 규칙과 상관없음):
   *  - 맨 처음 판: 조이스틱 '밀면 걸어요' → 걷기 시작하면 점프 버튼 '꾹 누르면 멀리' → 장애물 둘을 넘으면 끝 (기기에 한 번만)
   *  - 아직 못 깬 판: 처음 빠짐 · 걸림 · 부딪힘마다 그 까닭에 맞는 한 줄 (한 판에 종류마다 한 번)
   *  세는 빠짐 · 부딪힘은 결과 창의 '왜 졌는지'에도 쓴다 (missOf)
   */
  function guideFor(run: Run, stage: number | null): () => void {
    const s = run.s;
    const startX = run.world.startX * SUB;
    let step = stage != null && !store.get(GUIDE_KEY) ? 1 : 0;
    const teach = stage != null && !info.best[String(stage)];
    const told = new Set<string>();
    const count = { fall: 0, hit: 0, drum: 0 };
    missOf.set(run, count);
    let misses = 0;
    let stumbles = 0;
    showGuide(step === 1, false);
    const tell = (key: string, text: string) => {
      if (!teach || told.has(key)) return;
      told.add(key);
      showTip(text, 3800);
    };
    return () => {
      if (step === 1 && s.x - startX >= 48 * SUB) { step = 2; showGuide(false, true); }
      if (step === 2 && s.obsIdx >= 2) { step = 0; showGuide(false, false); store.set(GUIDE_KEY, '1'); }
      if (s.misses !== misses) {
        misses = s.misses;
        // 물 아래로 내려갔으면 빠짐, 아니면 위험물에 부딪힘
        if (s.y > GROUND_Y * SUB) { count.fall++; tell('fall', '걸으면서 점프를 꾹 길게 누르면 멀리 뛰어요'); }
        else { count.hit++; tell('hit', '요괴 · 통나무는 지나간 뒤에 가요 (멈춰서 기다려도 돼요)'); }
      }
      if (s.stumbles !== stumbles) {
        stumbles = s.stumbles;
        const o = run.world.obstacles[s.spoiled];
        // 북을 밟아야만 넘는 높은 담: 점프하면 북을 건너뛰어 더 걸린다
        if (o?.kind === 'drumwall') { count.drum++; tell('drumwall', '아주 높은 담은 점프하지 말고 걸어서 북을 밟아요'); }
        else if (o?.kind === 'wall' || o?.kind === 'wallpond') tell('wall', '높은 돌담은 점프를 끝까지 꾹 눌러요');
        else tell('fence', '울타리 조금 앞에서 점프를 길게 눌러요');
      }
    };
  }

  /** 시간이 다 된 판: 얼마나 왔고 무엇에 몇 번 걸렸는지 + 가장 많은 실수에 맞는 한 줄 */
  function whyLost(run: Run): string {
    const w = run.world;
    const s = run.s;
    const pct = Math.max(0, Math.min(99, Math.floor(((s.maxX - w.startX) * 100) / Math.max(1, w.goal - w.startX))));
    const c = missOf.get(run) ?? { fall: s.misses, hit: 0, drum: 0 };
    const parts = [`결승까지 <b>${pct}%</b> 왔어요`];
    if (c.fall) parts.push(`물에 빠짐 ${c.fall}번`);
    if (s.stumbles) parts.push(`걸림 ${s.stumbles}번`);
    if (c.hit) parts.push(`부딪힘 ${c.hit}번`);
    const most = Math.max(c.fall, s.stumbles, c.hit);
    const advice = !most ? '쉬지 말고 걸으면 시간이 넉넉해요'
      : most === c.fall ? '걸으면서 점프를 꾹 길게 누르면 멀리 뛰어요'
        : most === s.stumbles
          // 걸림의 절반 이상이 북 담이면 북 밟기 안내 (점프로는 못 넘는다)
          ? (c.drum * 2 >= s.stumbles ? '아주 높은 담은 점프하지 말고 걸어서 북을 밟아요' : '울타리 · 돌담은 조금 앞에서 길게 눌러 넘어요')
          : '요괴 · 통나무는 지나간 뒤에 가요';
    return `<p class="hint">${parts.join(' · ')}</p><p class="advice">💡 ${advice}</p>`;
  }

  /** 깬 판의 다음 목표 한 줄 (지역 끝 판을 깨면 새 친구 · 칭호, 끝 판이면 다음 지역) */
  function nextGoal(stage: number): string {
    const d = STAGES[stage - 1];
    const r = d.region;
    if (d.stage < 3) {
      if (info.cleared >= r * 3) return '';
      const z = ZODIAC[r - 1];
      const reward = (r === 1 ? "칭호 🏅 '첫걸음'" : `새 친구 <b>${NICK[z]}</b>(${ANIMAL[z]})`) + (r < REGIONS ? ` · ${r + 1}지역이 열려요` : '');
      return `<p class="goalline">🎁 ${r}-3까지 깨면 ${reward}</p>`;
    }
    if (stage >= STAGE_COUNT) return '';
    return `<p class="goalline">🗺️ 다음은 ${r + 1}지역 '${esc(LOOKS[r].name)}'</p>`;
  }

  /** 판 시작 (isDaily = 오늘의 도전). 시작하지 못했으면 false */
  async function begin(stage: number | null, isDaily = false): Promise<boolean> {
    if (starting) return false;
    starting = true;
    startSeq++;
    let start: StartResult;
    try {
      start = isDaily ? await api.dailyStart(hero) : await api.start(stage, hero);
    } catch (e) {
      starting = false;
      const why = e instanceof ApiError ? e.message : '';
      if (why === 'old rules') showOutdated();
      else if (why === 'no lives') toast('목숨이 없어요. 조금 기다려 주세요');
      else if (why === 'locked character' || why === 'bad character') { toast('아직 함께할 수 없는 친구예요'); hero = 'rat'; }
      else if (why.startsWith('locked')) toast('아직 열리지 않았어요');
      else toast('시작하지 못했어요. 인터넷 연결을 확인해 주세요');
      void refresh();
      return false;
    }
    starting = false;
    closePop();
    info.lives = start.lives;
    info.nextLife = start.nextLife;
    infoAt = Date.now();
    const run = stage == null ? createRun({ endless: true, seed: start.seed }) : createRun(STAGES[stage - 1]);
    show('play');
    const region = stage == null ? 12 : STAGES[stage - 1].region;
    bgm(region === 12 ? 'boss' : 'main');
    const day = isDaily ? (start.day ?? 'today') : undefined;
    // 오늘의 미션 판 중 알림: 이 판의 지금까지 통계 (서버 verify.ts 와 같은 셈)
    const w = createMissionWatch(MISSIONS, mis.today(), m => { toast(`🎯 미션 달성! ${misText(m)}`, 2600); sfx('coin', { delay: 200 }); });
    watch = w;
    const guide = guideFor(run, stage);
    const play = new Play(run, hero, {
      sfx, vibe, onEnd: log => void ended(log), onPause: () => pauseRun(),
      onStep: (jumps, ticks) => { w.update(runStats(run.world, run.s, jumps, ticks, !!run.s.result)); guide(); },
    });
    playing = { start, stage, day, play, sent: false };
    $('hStage').textContent = day ? '📅 오늘의 도전' : stage == null ? '끝없는 산책' : `${stageName(stage)} ${lookOf(region).name}`;
    $('hBestNum').textContent = `${fmt(day ? (start.dailyBest ?? 0) : info.endlessBest)}m`;
    $('hBestLabel').textContent = day ? '오늘 최고' : '최고';
    if (stage != null && (STAGES[stage - 1].stage === 1 || !info.best[String(stage)])) {
      const tips = TIPS[region - 1];
      showTip(typeof tips === 'string' ? tips : tips[(STAGES[stage - 1].stage - 1) % tips.length], 4200);
    } else hideTip();
    $('keyHint').classList.toggle('hidden', !matchMedia('(pointer: fine)').matches);
    play.start();
    if (opts.local) (window as unknown as { __walk?: unknown }).__walk = { feed: (log: string) => play.feed(log), run };
    return true;
  }

  function pauseRun() {
    const p = playing;
    if (!p || p.play.paused || p.play.finished) return;
    p.play.pause();
    const pop = openPop(`<h2>잠깐 쉬어요</h2>
      <div class="popbtns col"><button class="btn primary" id="pResume" type="button">계속하기 ▶</button>
      <button class="btn" id="pRetry" type="button">처음부터 다시 ${info.isAdmin || p.day ? '' : '<small>목숨 1개</small>'}</button>
      <button class="btn" id="pQuit" type="button">그만두기</button>
      <div class="popbtns pair"><button class="btn" id="pSound" type="button">⚙️ 소리</button><button class="btn" id="pGuide" type="button">📖 조작 안내</button></div></div>`, 'pausepop');
    pop.querySelector('#pResume')!.addEventListener('click', () => { sfx('click'); closePop(); p.play.start(); });
    pop.querySelector('#pSound')!.addEventListener('click', () => openSound());
    // 맨 처음 판의 조작 안내(밀면 걸어요 · 꾹 누르면 멀리)를 다시: 기억해 둔 표시를 지워 다음 모험 판에서 또 보여 준다
    pop.querySelector('#pGuide')!.addEventListener('click', () => {
      sfx('click');
      store.set(GUIDE_KEY, '');
      toast('조이스틱을 밀면 걷고, 점프는 꾹 누를수록 높이 뛰어요 · 다음 판에서 다시 알려 줘요', 3600);
    });
    pop.querySelector('#pQuit')!.addEventListener('click', () => { sfx('click'); void giveUp(false); });
    pop.querySelector('#pRetry')!.addEventListener('click', () => {
      sfx('click');
      if (!p.day && !info.isAdmin && lives().lives < 1) { toast('목숨이 없어요'); return; }
      enterLandscape();
      void giveUp(true);
    });
  }
  $('pauseBtn').addEventListener('click', () => pauseRun());

  /** 판 그만두기: 그때까지의 기록을 보낸다 (서버는 실패로 본다, 해피코인 1개) */
  async function giveUp(retry: boolean) {
    const p = playing;
    // 이미 보낸 판이면 그만 (그만두기 · 다시를 빨리 두 번 누르면 두 번 보내고 판을 둘 시작하던 것)
    if (!p || p.sent) return;
    const log = p.play.log.toString();
    quit(p.play.run);
    p.play.destroy();
    p.sent = true;
    const stage = p.stage;
    const seq = startSeq;
    const res = await api.giveUp(makeReport(p.start, log)).catch(() => null);
    applyResult(res, seq);
    playing = null;
    if (retry) {
      closePop();
      if (await begin(stage, !!p.day)) return;
      // 다시 시작하지 못했으면(인터넷 · 목숨) 멈춘 판 화면에 갇히지 않게 결과 창을 띄운다
    }
    showEnd(stage, res, p.play, 'quit', p.day);
  }

  // 페이지를 떠나면 (로비로 · 탭 닫기) 하던 판을 그만둔 것으로 보낸다 (기기에 먼저 적어 두고 보내 본다)
  addEventListener('pagehide', () => {
    const p = playing;
    if (!p || p.sent) return;
    p.sent = true;
    p.hidden = true;
    const log = p.play.log.toString();
    void (p.play.finished ? api.finish(makeReport(p.start, log)) : api.giveUp(makeReport(p.start, log))).catch(() => null);
  });

  // bfcache 로 되살아나면: 떠날 때 이미 보낸 판은 멈춘 채 남아 끝나도 결과가 안 나오므로 치우고 지도(끝없는 모드는 처음 화면)로
  addEventListener('pageshow', e => {
    const p = playing;
    if (!e.persisted || !p || !p.hidden) return;
    p.play.destroy();
    playing = null;
    closePop();
    if (p.stage == null) { show('title'); renderTitle(); } else openMap();
    void refresh();
  });

  async function ended(log: string) {
    const p = playing;
    if (!p || p.sent) return;
    p.sent = true;
    const s = p.play.run.s;
    const why = s.why;
    if (s.result === 1) bgm('win');
    else bgm('lose');
    // 결과 창을 먼저 (기기에서 센 점수), 서버 답은 오는 대로 채운다
    const pend = api.finish(makeReport(p.start, log)).catch(() => null);
    const seq = startSeq;
    p.finishing = pend.then(res => {
      applyResult(res, seq);
      if (playing === p) fillServer(p.stage, res, p.day);
    });
    showEnd(p.stage, undefined, p.play, why, p.day);
    await p.finishing;
  }

  /** seq = 보낼 때의 startSeq. 그 사이 새 판을 시작했으면 목숨은 시작 답(더 새것)을 그대로 둔다 */
  function applyResult(res: FinishResult | null | undefined, seq = startSeq) {
    if (!res || !res.verified) return;
    if (res.missions) {
      mis.set(res.missions);
      if (res.missions.gained) sfx('coin', { delay: 300 });
      // 결과를 기다리는 사이 새 판을 열었으면 그 판의 알림 기준도 서버 진행으로
      watch.rebase(res.missions);
    }
    if (res.daily && !res.daily.late && daily && res.daily.day === daily.day) daily = { ...daily, best: res.daily.best, place: res.daily.place, total: res.daily.total };
    else if (res.daily) void refreshDaily();
    if (seq === startSeq) {
      info.lives = res.lives;
      info.nextLife = res.nextLife;
      infoAt = Date.now();
    }
    info.cleared = Math.max(info.cleared, res.cleared);
    info.regions = res.regions;
    if (res.unlocked.length) info.unlocked = res.unlocked;
    if (res.title) info.title = res.title;
    info.total = res.total;
    info.endlessBest = res.endlessBest;
    info.siaCoins = res.siaCoins;
    if (res.stage != null) {
      info.best[String(res.stage)] = res.best;
      info.stars[String(res.stage)] = res.bestStars;
    }
    if (res.rank != null) info.rank = res.rank;
    if (res.endlessRank != null) info.endlessRank = res.endlessRank;
    info.endlessOpen = info.endlessOpen || info.cleared >= STAGE_COUNT;
  }

  /** 결과 창 (res undefined = 서버 답 기다리는 중). day = 오늘의 도전 판 */
  function showEnd(stage: number | null, res: FinishResult | null | undefined, play: Play, why: EndWhy, day?: string) {
    const s = play.run.s;
    const clear = s.result === 1;
    showGuide(false, false);
    hideTip();
    if (day) {
      const m = Math.max(0, Math.floor((s.maxX - play.run.world.startX) / 48));
      const cause = why === 'fence' ? '울타리에 걸렸어요' : why === 'fall' ? '물에 빠졌어요' : why === 'hit' ? '부딪혔어요' : why === 'time' ? '시간이 다 됐어요' : '';
      openPop(`<h2>📅 오늘의 도전</h2>
        ${cause ? `<p class="hint">${cause}</p>` : ''}
        <div class="bignum"><b>${fmt(m)}</b>m</div>
        <div class="notes" id="srvNotes"><span class="wait">기록 확인 중…</span></div>
        <div id="srvMis"></div>
        <div class="popbtns"><button class="btn" id="eHome" type="button">처음으로</button><button class="btn primary" id="eAgain" type="button">다시 ▶</button></div>`, 'endpop');
    } else if (stage == null) {
      const m = Math.max(0, Math.floor((s.maxX - play.run.world.startX) / 48));
      // 제목이 곧 끝난 까닭 (빠짐 · 부딪힘 · 울타리 · 시간 · 그만)
      const title = why === 'fence' ? '앗, 울타리에 걸렸어요!' : why === 'fall' ? '풍덩, 물에 빠졌어요!' : why === 'hit' ? '앗, 부딪혔어요!' : why === 'time' ? '시간이 다 됐어요' : '산책을 마쳤어요';
      openPop(`<h2>${title}</h2>
        <div class="bignum"><b>${fmt(m)}</b>m</div>
        <div class="notes" id="srvNotes"><span class="wait">기록 확인 중…</span></div>
        <div id="srvMis"></div>
        <div class="popbtns"><button class="btn" id="eHome" type="button">처음으로</button><button class="btn primary" id="eAgain" type="button">다시 ▶ ${info.isAdmin ? '' : '<small>목숨 1개</small>'}</button></div>`, 'endpop');
    } else if (clear) {
      openPop(`<h2>${stageName(stage)} 깼어요!</h2>
        <div class="s3 huge" id="eStars">${[1, 2, 3].map(() => STAR(false)).join('')}</div>
        <div class="tally">
          <div><span>넘기 · 아이템</span><b id="t1">0</b></div>
          <div><span>남은 시간 보너스</span><b id="t2">0</b></div>
          <div><span>실수 없이 보너스</span><b id="t3">0</b></div>
          <div class="sum"><span>합계</span><b id="t4">0</b></div>
        </div>
        ${nextGoal(stage)}
        <div class="notes" id="srvNotes"><span class="wait">기록 확인 중…</span></div>
        <div id="srvMis"></div>
        <div class="popbtns"><button class="btn" id="eMap" type="button">지도</button><button class="btn" id="eAgain" type="button">다시 ${info.isAdmin ? '' : '<small>목숨 1개</small>'}</button>${stage < STAGE_COUNT ? '<button class="btn primary" id="eNext" type="button">다음 ▶</button>' : ''}</div>`, 'endpop clear');
      tally(s.score - s.timeBonus - s.noMissBonus, s.timeBonus, s.noMissBonus, s.stars);
    } else {
      const title = why === 'time' ? '시간이 다 됐어요' : '그만뒀어요';
      openPop(`<h2>${title}</h2>
        ${why === 'time' ? whyLost(play.run) : '<p class="hint">언제든 다시 도전해요!</p>'}
        <div class="notes" id="srvNotes"><span class="wait">기록 확인 중…</span></div>
        <div id="srvMis"></div>
        <div class="popbtns"><button class="btn" id="eMap" type="button">지도</button><button class="btn primary" id="eAgain" type="button">다시 ▶ ${info.isAdmin ? '' : '<small>목숨 1개</small>'}</button></div>`, 'endpop fail');
    }
    const pop = $('pop');
    const leave = (to: Screen) => {
      play.destroy();
      playing = null;
      closePop();
      void refresh();
      if (to === 'map') openMap();
      else { show('title'); renderTitle(); }
    };
    pop.querySelector('#eMap')?.addEventListener('click', () => { sfx('click'); leave('map'); });
    pop.querySelector('#eHome')?.addEventListener('click', () => { sfx('click'); leave('title'); });
    let going = false;
    const again = (n: number | null) => {
      sfx('click');
      if (going) return;
      if (!day && lives().lives < 1) { toast(`목숨이 없어요 · 다음 목숨까지 ${fmtCountdown(lives().next)}`); return; }
      enterLandscape();
      // 끝난 판의 기록이 아직 가는 중이면 그 답(깬 판 · 목숨)을 받은 뒤 시작한다 (먼저 시작하면 다음 판이 'locked' 로 막히던 것)
      const mine = playing?.play === play;
      const wait = mine ? playing!.finishing : undefined;
      going = true;
      void (async () => {
        if (wait) await wait;
        // 기다리는 사이 지도 · 처음으로 나갔으면 시작하지 않는다
        if (mine && playing?.play !== play) { going = false; return; }
        play.destroy();
        if (mine) playing = null;
        await begin(n, !!day);
        going = false;
      })();
    };
    pop.querySelector('#eAgain')?.addEventListener('click', () => again(stage));
    pop.querySelector('#eNext')?.addEventListener('click', () => {
      const n = (stage ?? 0) + 1;
      if (!stageOpen({ cleared: Math.max(info.cleared, stage ?? 0), isAdmin: info.isAdmin }, n)) { leave('map'); return; }
      again(n);
    });
    if (res !== undefined) fillServer(stage, res, day);
  }

  function fillServer(stage: number | null, res: FinishResult | null, day?: string) {
    const box = document.getElementById('srvNotes');
    if (!box) return;
    // 오늘의 미션: 이 판으로 깬 미션이 있으면 카드, 아니면 한 줄
    const mb = document.getElementById('srvMis');
    if (mb) {
      const mv = res?.verified ? res.missions : null;
      if (mv && mv.newly.length) mb.innerHTML = missionsHtml(mv, misText, { compact: true });
      else if (mv) mb.innerHTML = `<div class="misline">🎯 오늘의 미션 ${mv.list.filter(m => m.done).length}/3</div>`;
      else mb.textContent = '';
    }
    if (!res) { box.innerHTML = '<span class="wait">기록을 보내지 못했어요 — 다음에 다시 보낼게요</span>'; return; }
    if (!res.verified && res.reason === 'old rules') {
      box.innerHTML = `<span class="bad">${OUTDATED}</span> <button class="btn" id="oReload" type="button">새로고침</button>`;
      box.querySelector('#oReload')!.addEventListener('click', reload);
      return;
    }
    if (!res.verified) { box.innerHTML = `<span class="bad">기록이 확인되지 않았어요 (${esc(res.reason ?? '')})</span>`; return; }
    const notes: string[] = [];
    if (day) {
      const d = res.daily;
      if (d?.late) notes.push('<span class="bad">그날 오늘의 도전 정산이 끝나 기록되지 않았어요</span>');
      else if (d) {
        if (d.improved) notes.push('<span class="tag">오늘 최고!</span>');
        notes.push(`<span>오늘 최고 ${d.best != null ? fmt(d.best) : 0}m</span>`);
        notes.push(`<span>${d.place ? fmt(d.place) + '위' : '-'} / ${fmt(d.total)}명</span>`);
      }
      if (res.gotCoin) notes.push('<span class="coin">🪙 해피코인 +1</span>');
      box.innerHTML = notes.join('');
      return;
    }
    if (res.newRecord) notes.push('<span class="tag">신기록!</span>');
    if (stage == null) {
      notes.push(`<span>최고 ${fmt(res.endlessBest)}m</span>`);
      if (res.endlessRank) notes.push(`<span>${fmt(res.endlessRank)}위</span>`);
    } else if (res.result === 'clear') {
      notes.push(`<span>최고 ${fmt(res.best)}점</span>`);
      if (res.lifeBack) notes.push(`<span class="life">${HEART} 목숨 +1</span>`);
      if (res.rank) notes.push(`<span>총점 ${fmt(res.total)} · ${fmt(res.rank)}위</span>`);
    }
    if (res.gotCoin) notes.push('<span class="coin">🪙 해피코인 +1</span>');
    if (res.newUnlock) notes.push(`<span class="tag pink">새 친구! ${NICK[res.newUnlock] ?? ''}</span>`);
    if (res.title && stage === 3 && res.result === 'clear') notes.push(`<span class="tag">🏅 ${esc(res.title)}</span>`);
    box.innerHTML = notes.join('');
  }

  /** 점수 정산: 하나씩 세어 올라간다 */
  function tally(base: number, time: number, noMiss: number, stars: number) {
    // 창 안의 칸을 처음에 잡아 둔다: 정산 중에 창 내용이 바뀌면(지도 → 다른 판, 다음 판 → 멈춤) 떨어진 칸이라 거기서 그만
    // (매번 id 로 찾으면 null 오류가 나거나 새 창 칸을 건드리고, 다음 판에서 별 소리가 울리던 것)
    const t4 = document.getElementById('t4');
    const starBox = document.getElementById('eStars');
    if (!t4 || !starBox) return;
    const steps: [HTMLElement | null, number][] = [[document.getElementById('t1'), base], [document.getElementById('t2'), time], [document.getElementById('t3'), noMiss]];
    // 창이 닫혀도(지도 · 다시 · 다음 → closePop 은 숨기기만) 그만: 다음 판 도중에 별 소리가 울리지 않게
    const alive = () => t4.isConnected && !$('overlay').classList.contains('hidden');
    let i = 0;
    let sum = 0;
    const next = () => {
      if (!alive()) return;
      if (i >= steps.length) {
        t4.textContent = fmt(sum);
        const st = starBox.querySelectorAll('.st');
        for (let k = 0; k < stars; k++) setTimeout(() => { if (!alive()) return; st[k]?.classList.add('on', 'popin'); sfx('pangPop', { rate: 1 + k * 0.15 }); }, k * 260);
        return;
      }
      const [el, v] = steps[i++];
      if (!el) return;
      const t0 = performance.now();
      const dur = v ? 500 : 120;
      const anim = (now: number) => {
        if (!alive()) return;
        const u = Math.min(1, (now - t0) / dur);
        el.textContent = fmt(v * u);
        t4.textContent = fmt(sum + v * u);
        if (u < 1) requestAnimationFrame(anim);
        else { sum += v; if (v) sfx('tick', { volume: 0.5 }); setTimeout(next, 120); }
      };
      requestAnimationFrame(anim);
    };
    setTimeout(next, 250);
  }

  async function refresh() {
    try {
      info = await api.state();
      infoAt = Date.now();
      fixHero();
      renderAll();
    } catch { /* 지난 값 그대로 */ }
  }

  function renderAll() {
    if (screen === 'title') renderTitle();
    else if (screen === 'map') renderMap();
    else if (screen === 'select') renderSelect();
  }

  show('title');
  renderTitle();
}
