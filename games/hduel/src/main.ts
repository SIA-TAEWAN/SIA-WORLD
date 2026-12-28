import './style.css';
import { LOCAL_MODE } from './net/local';
import { ApiError, getApi, type Profile } from './net/api';
import { enterLobby, loadAuth, loadSound, openWorldRanking, worldHome, type SoundModule, type WorldUser } from './net/world';
import { showToast, startUi } from './ui/app';

const boot = document.querySelector<HTMLElement>('#boot')!;
function failed(msg: string): void {
  boot.classList.remove('hidden');
  document.querySelector('#app')!.classList.add('hidden');
  boot.innerHTML = `<div>${msg}<br/><button class="btn gold" id="retry" type="button">다시 시도</button><a class="btn" href="${worldHome()}">로비로</a></div>`;
  boot.querySelector('#retry')!.addEventListener('click', () => location.reload());
}

/**
 * 효과음: 원작 소리 (games/idle/public/sfx 를 빌드 때 가져온다) + 이 게임의 소리 (public/sfx — 맞대결 · 승패 징글 · 새 유닛 · 새 원소 기술).
 * 주소만 묶이고 파일은 처음 낼 때 받는다. 🔊 효과음을 끄면 조용하다.
 * 이름을 'a|b' 로 주면 a 가 없거나 못 받았을 때 b 를 낸다 (새 소리가 빠져도 예전 소리가 난다)
 */
const SFX = Object.fromEntries(Object.entries({
  ...import.meta.glob('../../idle/public/sfx/*.mp3', { eager: true, query: '?url', import: 'default' }) as Record<string, string>,
  ...import.meta.glob('../public/sfx/*.mp3', { eager: true, query: '?url', import: 'default' }) as Record<string, string>,
}).map(([k, v]) => [k.slice(k.lastIndexOf('/') + 1, -4), v]));
function makeSfx(sound: SoundModule | null): (name: string) => void {
  const pool = new Map<string, HTMLAudioElement[]>();
  const last = new Map<string, number>();
  let unlocked = false;
  window.addEventListener('pointerdown', () => { unlocked = true; }, { once: true, capture: true });
  const dead = new Set<string>(); // 받지 못한 소리
  return (names) => {
    const name = names.split('|').find((n) => SFX[n] && !dead.has(n)) ?? '';
    const url = SFX[name];
    if (!url || !unlocked || document.hidden || sound?.isMuted()) return;
    const now = performance.now();
    if (now - (last.get(name) ?? 0) < 90) return;
    last.set(name, now);
    let list = pool.get(name);
    if (!list) pool.set(name, (list = []));
    let a = list.find((x) => x.paused || x.ended);
    if (!a) {
      if (list.length >= 3) return;
      a = new Audio(url);
      a.addEventListener('error', () => dead.add(name), { once: true });
      a.volume = name === 'hit' || name === 'swing' || name === 'monster_die' ? 0.22 : 0.5;
      list.push(a);
    }
    a.currentTime = 0;
    void a.play().catch(() => undefined);
  };
}

async function start(): Promise<void> {
  let user: WorldUser = { userId: 'local', loginId: 'local', nickname: '시아' };
  let needLogin = (): void => undefined;
  // 로그인 확인을 기다리는 동안 소리 · API 모듈 · 글꼴을 함께 받는다 (하나씩 차례로 기다리지 않는다)
  const soundP = loadSound().catch(() => null);
  const apiP = getApi().catch(() => null);
  const fontP = Promise.race([Promise.all([document.fonts.load("16px 'Jua'"), document.fonts.load("400 16px 'Pretendard'", '★')]), new Promise((r) => setTimeout(r, 2500))]).catch(() => undefined);
  try {
    if (!LOCAL_MODE) {
      const auth = await loadAuth();
      user = await auth.requireLogin();
      auth.onSignedOut(() => location.replace(auth.loginUrl()));
      needLogin = () => location.replace(auth.loginUrl());
    }
  } catch {
    return failed('HAPPY WORLD에 연결하지 못했어요.');
  }
  let profile: Profile;
  let missions: unknown = null;
  const api = await apiP;
  if (!api) return failed('HAPPY WORLD에 연결하지 못했어요.');
  try {
    [profile, missions] = await Promise.all([api.state(), api.missions().catch(() => null), fontP]);
  } catch (e) {
    return failed(e instanceof ApiError && e.message === 'game closed' ? '지금은 닫혀 있는 게임이에요.' : '엘리멘탈 듀얼을 불러오지 못했어요.<br/>잠시 뒤에 다시 시도해 주세요.');
  }
  const sound = await soundP;
  if (!LOCAL_MODE) void enterLobby(user);
  boot.classList.add('hidden');
  document.querySelector('#app')!.classList.remove('hidden');
  document.querySelector('#worldLink')!.setAttribute('href', worldHome());
  startUi({
    api, profile, missions,
    sfx: makeSfx(sound),
    openSound: () => { sound?.openSoundSettings(); },
    openRanking: () => { if (LOCAL_MODE) showToast('테스트 모드에는 랭킹이 없어요'); else void openWorldRanking(user.userId).then((ok) => { if (!ok) showToast('랭킹을 불러오지 못했어요'); }); },
    bgm: (scene) => { sound?.playBgm('hduel', scene); },
    needLogin,
  });
  sound?.playBgm('hduel', 'main');
}

void start();
