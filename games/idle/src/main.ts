import './style.css';
import { LOCAL_MODE } from './net/local';
import { isRegionBoss } from '../../../supabase/functions/_shared/idle/balance.ts';
import { ApiError, getApi } from './net/api';
import { enterLobby, loadAuth, loadSound, openWorldRanking, worldHome, type SoundModule, type WorldUser } from './net/world';
import { Store } from './game/store';
import { failText, showToast, startUi } from './ui/app';
import { art } from './util/fmt';
import { warmArt } from './util/warm';
import { celebrate, flyTo, startTaps } from './ui/juice';
import { synth, type SynName } from './util/synth';

const boot = document.querySelector<HTMLElement>('#boot')!;
function failed(msg: string): void {
  boot.classList.remove('hidden');
  document.querySelector('#app')!.classList.add('hidden');
  boot.innerHTML = `<div>${msg}<br/><button class="btn gold" id="retry" type="button">다시 시도</button><a class="btn quiet" href="${worldHome()}">로비로</a></div>`;
  boot.querySelector('#retry')!.addEventListener('click', () => location.reload());
}

/** 이 게임만 쓰는 소리 (public/sfx/idle, Scenario 로 만든 것) 를 못 받았을 때 대신 낼 원작 소리 */
const SFX_BACKUP: Record<string, string> = { 'idle/drop': 'enter', 'idle/drop_rare': 'enter', 'idle/merge': 'levelup' };

/** 같은 소리를 다시 내기까지 띄우는 간격 (ms; 없는 이름은 70). 오래 켜 두는 게임이라 잦은 소리일수록 넉넉히 */
const SFX_GAP: Record<string, number> = { hit: 85, crit: 160, kill_pop: 110, 'syn:thud': 260, 'syn:slam': 320, 'syn:boom': 900 };

/**
 * 효과음: 원작 소리 (public/sfx) 와 이 게임만 쓰는 소리 (public/sfx/idle), 코드로 만드는 낮은 울림 ('syn:' — util/synth.ts).
 * 🔊 효과음을 끄면 조용하다 (shared/sound.js 의 설정을 따른다). rate = 음높이 배율, vol = 음량 배율.
 */
function makeSfx(sound: SoundModule | null): (name: string, rate?: number, vol?: number) => void {
  const pool = new Map<string, HTMLAudioElement[]>();
  const last = new Map<string, number>();
  /** 파일을 못 받은 이름: 다음부터는 대신할 소리를 낸다 */
  const dead = new Set<string>();
  let unlocked = false;
  window.addEventListener('pointerdown', () => { unlocked = true; }, { once: true, capture: true });
  return function play(name, rate = 1, vol = 1): void {
    if (dead.has(name)) { if (SFX_BACKUP[name]) play(SFX_BACKUP[name]); return; }
    if (!unlocked || document.hidden || sound?.isMuted()) return;
    const now = performance.now();
    if (now - (last.get(name) ?? 0) < (SFX_GAP[name] ?? 70)) return; // 같은 소리가 겹쳐 시끄럽지 않게
    last.set(name, now);
    if (name.startsWith('syn:')) { synth(name.slice(4) as SynName, rate, vol); return; }
    let list = pool.get(name);
    if (!list) pool.set(name, (list = []));
    let a = list.find((x) => x.paused || x.ended);
    if (!a) {
      if (list.length >= 3) return;
      a = new Audio(new URL(`sfx/${name}.mp3`, document.baseURI).href);
      a.addEventListener('error', () => { dead.add(name); }, { once: true });
      list.push(a);
    }
    a.volume = Math.min(1, (name === 'hit' || name === 'kill_pop' || name === 'swing' ? 0.25 : 0.5) * vol);
    // 높이를 바꿀 때는 빠르기와 함께 바뀌게 둔다 (타격음은 그쪽이 자연스럽다)
    if (rate !== 1 || a.playbackRate !== 1) { (a as HTMLAudioElement & { preservesPitch?: boolean }).preservesPitch = false; a.playbackRate = Math.min(2, Math.max(0.5, rate)); }
    a.currentTime = 0;
    void a.play().catch(() => undefined);
  };
}

/** 전투 화면 (Phaser) 은 첫 화면 묶음에 넣지 않는다: 제목 화면은 HTML 이라 먼저 뜨고, 이것은 그동안 따로 받는다 */
const loadScene = (): Promise<typeof import('./battle/scene')> => import('./battle/scene');

async function start(): Promise<void> {
  let user: WorldUser = { userId: 'local', loginId: 'local', nickname: '시아' };
  // 로그인 확인을 기다리는 동안 전투 화면 · 소리 · API 모듈 · 글꼴을 함께 받는다 (하나씩 차례로 기다리지 않는다)
  const sceneP = loadScene();
  sceneP.catch(() => undefined);
  const soundP = loadSound().catch(() => null);
  const apiP = getApi();
  apiP.catch(() => undefined);
  const fontP = Promise.race([Promise.all([document.fonts.load("16px 'Jua'"), document.fonts.load("400 16px 'Pretendard'", '★')]), new Promise((r) => setTimeout(r, 2500))]).catch(() => undefined);
  try {
    if (!LOCAL_MODE) {
      const auth = await loadAuth();
      // 로그인 안 했으면 HAPPY WORLD 로그인 화면으로 갔다가 돌아온다 (닫힌 게임이면 관리자만 들어온다)
      user = await auth.requireLogin();
      auth.onSignedOut(() => location.replace(auth.loginUrl()));
    }
  } catch {
    return failed('HAPPY WORLD에 연결하지 못했어요.');
  }
  let store: Store;
  try {
    const api = await apiP;
    const [first] = await Promise.all([api.act('ping'), fontP]);
    store = new Store(api, first, {
      change: () => undefined,
      coins: (n) => showToast(`<img alt="" src="${art('icons/happycoin.webp')}" />해피코인 +${n}`),
      fail: (reason) => {
        if (reason === 'need login' && !LOCAL_MODE) void loadAuth().then((a) => location.replace(a.loginUrl()));
        else showToast(failText(reason));
      },
    });
  } catch (e) {
    return failed(e instanceof ApiError && e.message === 'game closed' ? '지금은 닫혀 있는 게임이에요.' : '기사단을 불러오지 못했어요.<br/>잠시 뒤에 다시 시도해 주세요.');
  }
  const sound = await soundP;
  if (!LOCAL_MODE) void enterLobby(user);
  const sfx = makeSfx(sound);
  // 첫 화면에서 '게임 시작' 을 눌러야 들어간다 (전투 화면은 그 뒤에 만든다: 가려진 동안에는 크기를 알 수 없다)
  boot.classList.add('hidden');
  const startBtn = document.querySelector<HTMLElement>('#startBtn')!;
  startBtn.classList.remove('hidden');
  warmArt();
  await new Promise<void>((go) => startBtn.addEventListener('click', () => go(), { once: true }));
  // 전투 화면 모듈: 보통은 제목 화면을 보는 동안 이미 받았다. 못 받았으면 한 번 더 받아 본다
  let createBattle: typeof import('./battle/scene').createBattle;
  try { ({ createBattle } = await sceneP.catch(loadScene)); } catch { return failed('기사단을 불러오지 못했어요.<br/>잠시 뒤에 다시 시도해 주세요.'); }
  sfx('enter');
  const title = document.querySelector<HTMLElement>('#title')!;
  title.classList.add('out');
  window.setTimeout(() => title.remove(), 450);
  document.querySelector('#app')!.classList.remove('hidden');
  const stageEl = document.querySelector<HTMLElement>('#stage')!;
  startTaps();
  let winAt = -1e9;
  const battle = createBattle(document.querySelector<HTMLElement>('#stage')!, store, {
    sfx,
    loot: (fx, fy, n) => { const r = stageEl.getBoundingClientRect(); flyTo(art('items/coin.webp'), r.left + r.width * fx, r.top + r.height * fy, document.querySelector<HTMLElement>('#curGold'), n); },
    cheer: (kind, text) => {
      if (kind === 'level') celebrate('LEVEL UP', text, '#9fe8ff', stageEl);
      else if (kind === 'region') {
        // 보스를 이겨 새 지역으로 넘어가면 '승리!' 와 같은 순간에 온다 → 승리 연출이 끝난 뒤에 (글자 · 빛줄기가 겹치지 않게)
        // 새 펫 창이 떠 있으면 닫은 뒤에 (큰 글자가 창을 덮지 않게)
        const show = (left: number): void => {
          if (left > 0 && document.querySelector('#overlay:not(.hidden)')) { window.setTimeout(() => show(left - 1), 300); return; }
          celebrate(text, '새 지역', '#9cf27a', stageEl); sfx('job_up');
        };
        window.setTimeout(() => show(60), Math.max(0, winAt + 1300 - performance.now()));
      } else { winAt = performance.now(); celebrate(text, '', '#ffe27a', stageEl); }
    },
  });
  startUi({
    store,
    battle,
    sfx,
    openSound: () => { sound?.openSoundSettings(); },
    openRanking: () => { if (LOCAL_MODE) showToast('테스트 모드에는 랭킹이 없어요'); else void openWorldRanking(user.userId).then((ok) => { if (!ok) showToast('랭킹을 불러오지 못했어요'); }); },
  });
  // 배경음: 보스와 싸울 때는 boss, 그 밖에는 main (shared/audio/bgm/idle).
  // 지역 보스(20스테이지마다)와 던전에는 이 게임 폴더의 곡 (public/bgm/<region|dungeon>/main.mp3, Scenario 로 만든 것) 을 튼다.
  // 공통 재생기(shared/sound.js 의 playBgm)는 shared/audio/bgm/<game>/ 에서 곡을 찾으므로, 거기서 본 이 폴더의 길을 game 자리에 준다.
  // 파일이 있는지 먼저 확인하고 (머리만 받는다), 없으면 전처럼 boss · main 을 튼다.
  const OWN_BGM = '../../../games/idle/bgm/';
  const own = new Set<string>();
  for (const n of ['region', 'dungeon']) {
    void fetch(new URL(`bgm/${n}/main.mp3`, document.baseURI), { method: 'HEAD' })
      .then((r) => { if (r.ok && /audio|octet/.test(r.headers.get('content-type') ?? '')) own.add(n); })
      .catch(() => undefined);
  }
  let scene = '';
  const bgm = () => {
    const f = store.cur.fight;
    const inDungeon = document.body.classList.contains('indungeon') || !!document.querySelector('#overlay:not(.hidden) [data-pop="dungeon"]');
    const want = inDungeon && own.has('dungeon') ? 'dungeon' : f ? (isRegionBoss(f.stage) && own.has('region') ? 'region' : 'boss') : 'main';
    if (want === scene) return;
    scene = want;
    if (want === 'region' || want === 'dungeon') sound?.playBgm(OWN_BGM + want, 'main');
    else sound?.playBgm('idle', want);
  };
  bgm();
  window.setInterval(bgm, 500);
  document.querySelector('#worldLink')!.setAttribute('href', worldHome());
}

void start();
