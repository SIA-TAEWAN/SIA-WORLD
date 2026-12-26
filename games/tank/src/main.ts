import './style.css';
import { nav, prefetchEngine, screen, state } from './ui/app';
import { showEntry, showSetup } from './ui/offline';
import { showLobby } from './ui/online';
import { LOCAL_MODE, clientId, setPlayer } from './net';
import { enterLandscape, exitLandscape, loadAuth, loadCharacterProgress, loadOwnedCharacters, mountLandscape, worldHome, type WorldUser } from './net/world';
import { initUnlock, openTankOr } from './game/unlock';
import { mountSeason } from '../../../shared/season.js';

// 12월 꾸미기: 메뉴 화면에만 눈 (싸우는 중에는 포탄과 헷갈리지 않게 끈다 — 판 화면이면 body 에 in-game)
mountSeason({ zIndex: 20, density: 0.8, when: () => !document.body.classList.contains('in-game') });

// 가로본능: 시아탱크는 가로 화면 전용. 세로로 들면 '가로로 돌려주세요' 안내 (shared/orientation.js)
void mountLandscape();
// 안드로이드: '게임 시작 ▶' · '레디!'(#start) · 빠른 대전의 '상대 찾기'(#qk-go — 판은 통신으로 시작된다)를 누르는 그 터치 안에서 전체 화면 + 가로 잠금.
// HAPPY WORLD(로비)로 나가는 링크를 누르면 잠금 · 전체 화면을 풀어 로비가 다시 세로로 보이게 한다
document.addEventListener(
  'click',
  (e) => {
    const t = e.target instanceof Element ? e.target : null;
    if (!t) return;
    if (t.closest('.start-bar #start, #qk-go')) enterLandscape();
    const a = t.closest('a[href]');
    if (a && (a as HTMLAnchorElement).href === worldHome()) exitLandscape();
  },
  true,
);

nav.entry = showEntry;
nav.setup = showSetup;
nav.lobby = showLobby;

/** 테스트 모드(?local=1): 로그인 없이 탭마다 다른 플레이어 */
function localUser(): WorldUser {
  const id = clientId();
  return { userId: id, loginId: 'local', nickname: `P${parseInt(id.slice(0, 4), 16) % 1000}` };
}

async function start() {
  screen('<div class="connecting"><div class="spinner"></div><p>불러오는 중…</p></div>', 'center');
  let user: WorldUser;
  try {
    if (LOCAL_MODE) user = localUser();
    else {
      const auth = await loadAuth();
      // 로그인 안 했으면 HAPPY WORLD 로그인 화면으로 갔다가 이 주소(쿼리 포함)로 돌아온다
      user = await auth.requireLogin();
      // 다른 탭·로비에서 로그아웃하면 여기서도 로그인 화면으로
      auth.onSignedOut(() => location.replace(auth.loginUrl()));
    }
  } catch {
    const root = screen(
      `<div class="connecting">HAPPY WORLD에 연결하지 못했어요.<br/>인터넷 연결을 확인하고 다시 시도해 주세요.<br/><br/>
        <button class="btn primary" id="retry">다시 시도</button> <a class="btn" href="${worldHome()}">🌏 HAPPY WORLD로</a></div>`,
      'center',
    );
    root.querySelector('#retry')!.addEventListener('click', () => location.reload());
    return;
  }
  setPlayer(user.userId, user.nickname);
  state.name = user.nickname;
  state.isAdmin = !!user.isAdmin;
  // 연 추가 캐릭터(고양이)를 불러온다: 저장된 탱크가 잠긴 고양이면 기본 탱크로.
  // 대기실에 들어가는 것(채널 입장 + 정원 확인)과 함께 한다 — 차례로 하면 그만큼 첫 화면이 늦다. 대기실 화면은 이것이 끝난 뒤에 열린다 (showLobby)
  const unlocked = initUnlock(loadOwnedCharacters, LOCAL_MODE, new URLSearchParams(location.search).get('cat'), loadCharacterProgress).then(
    () => undefined,
    () => undefined,
  ).then(() => {
    state.tank = openTankOr(state.tank);
  });
  void showLobby(unlocked);
}

void start();
prefetchEngine();
