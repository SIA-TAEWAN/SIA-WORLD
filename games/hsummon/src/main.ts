import './style.css';
import { LOCAL_MODE } from './net/local';
import { ApiError, getApi, type Reply } from './net/api';
import { enterLobby, loadAuth, loadSound, openWorldRanking, worldHome, type SoundModule, type WorldUser } from './net/world';
import { showToast, startUi } from './ui/app';
import { UI } from './battle/looks';

const boot = document.querySelector<HTMLElement>('#boot')!;
if (UI.key) boot.style.setProperty('--key', `url("${UI.key}")`); // 불러오는 동안의 키 그림 (ASSETS.md)
function failed(msg: string): void {
  boot.classList.remove('hidden');
  document.querySelector('#app')!.classList.add('hidden');
  boot.innerHTML = `<div>${msg}<br/><button class="btn gold" id="retry" type="button">다시 시도</button><a class="btn" href="${worldHome()}">로비로</a></div>`;
  boot.querySelector('#retry')!.addEventListener('click', () => location.reload());
}

/** 효과음: 원작 소리 (games/idle/public/sfx 를 빌드 때 가져온다). 🔊 효과음을 끄면 조용하다 */
const SFX = Object.fromEntries(Object.entries(import.meta.glob('../../idle/public/sfx/*.mp3', { eager: true, query: '?url', import: 'default' }) as Record<string, string>)
  .map(([k, v]) => [k.slice(k.lastIndexOf('/') + 1, -4), v]));
function makeSfx(sound: SoundModule | null): (name: string) => void {
  const pool = new Map<string, HTMLAudioElement[]>();
  const last = new Map<string, number>();
  let unlocked = false;
  window.addEventListener('pointerdown', () => { unlocked = true; }, { once: true, capture: true });
  return (name) => {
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
  try {
    if (!LOCAL_MODE) {
      const auth = await loadAuth();
      // 로그인 안 했으면 HAPPY WORLD 로그인 화면으로 갔다가 돌아온다 (닫힌 게임이면 관리자만 들어온다)
      user = await auth.requireLogin();
      auth.onSignedOut(() => location.replace(auth.loginUrl()));
      needLogin = () => location.replace(auth.loginUrl());
    }
  } catch {
    return failed('HAPPY WORLD에 연결하지 못했어요.');
  }
  const sound = await loadSound().catch(() => null);
  const api = await getApi().catch(() => null);
  if (!api) return failed('HAPPY WORLD에 연결하지 못했어요.');
  let first: Reply;
  try {
    first = await api.act('ping');
    await Promise.race([document.fonts.load("700 16px 'Pretendard'"), new Promise((r) => setTimeout(r, 2500))]).catch(() => undefined);
  } catch (e) {
    return failed(e instanceof ApiError && e.message === 'game closed' ? '지금은 닫혀 있는 게임이에요.' : '해피소환사를 불러오지 못했어요.<br/>잠시 뒤에 다시 시도해 주세요.');
  }
  if (!LOCAL_MODE) void enterLobby(user);
  boot.classList.add('hidden');
  document.querySelector('#app')!.classList.remove('hidden');
  document.querySelector('#worldLink')!.setAttribute('href', worldHome());
  startUi({
    api, first,
    sfx: makeSfx(sound),
    openSound: () => { sound?.openSoundSettings(); },
    openRanking: () => { if (LOCAL_MODE) showToast('테스트 모드에는 랭킹이 없어요'); else void openWorldRanking(user.userId).then((ok) => { if (!ok) showToast('랭킹을 불러오지 못했어요'); }); },
    bgm: (scene) => { sound?.playBgm('hsummon', scene); },
    needLogin,
  });
  sound?.playBgm('hsummon', 'main');
}

void start();
