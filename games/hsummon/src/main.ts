import './style.css';
import { LOCAL_MODE } from './net/local';
import { ApiError, getApi, type Reply } from './net/api';
import { enterLobby, loadAuth, loadSound, openWorldRanking, worldHome, type WorldUser } from './net/world';
import { showToast, startUi } from './ui/app';
import { warmBattle } from './ui/fight';
import { initSfx, sfx } from './sfx';

const boot = document.querySelector<HTMLElement>('#boot')!;
function failed(msg: string): void {
  boot.classList.remove('hidden');
  document.querySelector('#app')!.classList.add('hidden');
  boot.innerHTML = `<div class="bootbox"><span>${msg}</span><span><button class="btn gold" id="retry" type="button">다시 시도</button><a class="btn quiet" href="${worldHome()}">로비로</a></span></div>`;
  boot.querySelector('#retry')!.addEventListener('click', () => location.reload());
}

async function start(): Promise<void> {
  let user: WorldUser = { userId: 'local', loginId: 'local', nickname: '시아' };
  let needLogin = (): void => undefined;
  // 소리 모듈 · 서버 연결 · 글꼴은 로그인 확인과 나란히 받는다 (하나씩 기다리지 않는다)
  const soundP = loadSound().catch(() => null);
  const apiP = getApi().catch(() => null);
  const fontP = Promise.race([document.fonts.load("16px 'Jua'"), new Promise((r) => setTimeout(r, 2500))]).catch(() => undefined);
  // 작은 설명 글의 글꼴은 기다리지 않고 미리 받기만 한다 (첫 화면이 뜬 뒤 늦게 바뀌는 일을 줄인다)
  void document.fonts.load("12px 'Pretendard'").catch(() => undefined);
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
  const api = await apiP;
  if (!api) return failed('HAPPY WORLD에 연결하지 못했어요.');
  let first: Reply;
  try {
    first = await api.act('ping');
    await fontP;
  } catch (e) {
    return failed(e instanceof ApiError && e.message === 'game closed' ? '지금은 닫혀 있는 게임이에요.' : '해피소환사를 불러오지 못했어요.<br/>잠시 뒤에 다시 시도해 주세요.');
  }
  // 스타일을 못 받았으면 꾸밈 없는 화면을 보여 주지 않는다: index.html 의 감시가 이미 띄운 '다시 시도' 화면 (꾸밈이 그 안에 적혀 있다) 을 그대로 둔다
  if ((window as Window & { __hsNoCss?: boolean }).__hsNoCss) return;
  const sound = await soundP;
  if (!LOCAL_MODE) void enterLobby(user);
  boot.classList.add('hidden');
  document.querySelector('#app')!.classList.remove('hidden');
  document.querySelector('#worldLink')!.setAttribute('href', worldHome());
  initSfx(sound);
  startUi({
    api, first,
    sfx,
    openSound: () => { sound?.openSoundSettings(); },
    openRanking: () => { if (LOCAL_MODE) showToast('테스트 모드에는 랭킹이 없어요'); else void openWorldRanking(user.userId).then((ok) => { if (!ok) showToast('랭킹을 불러오지 못했어요'); }); },
    bgm: (scene) => { sound?.playBgm('hsummon', scene); },
    needLogin,
  });
  sound?.playBgm('hsummon', 'main');
  // 화면이 떴다: index.html 의 '못 불러왔어요' 감시를 끈다
  (window as Window & { __hsUp?: boolean }).__hsUp = true;
  warmBattle();
}

// 시작하다 생긴 뜻밖의 오류도 빈 화면 · 끝없는 '불러오는 중' 대신 다시 시도 화면으로
start().catch(() => failed('해피소환사를 불러오지 못했어요.<br/>잠시 뒤에 다시 시도해 주세요.'));
