import './style.css';
import { LOCAL_MODE, getApi, serverNow } from './net/api';
import { LOBBY_MAX, LobbyFullError, VolleyLobby } from './net/lobby';
import { cleanRoomCode, validRoomCode } from './net/room';
import { loadAuth, loadCharacterProgress, loadOwnedCharacters, worldHome, type WorldUser } from './net/world';
import { initUnlock } from './game/unlock';
import { loadChar, loadEngine, nav, screen, state, toast } from './ui/app';
import { enterRoom, showCharSelect, showLobby, showWaiting } from './ui/menus';
import { showResult } from './ui/result';
import { mountSeason } from '../../../shared/season.js';

// 12월 꾸미기: 메뉴 화면에만 눈 (경기 중에는 공과 헷갈리지 않게 끈다 — 경기 화면은 .screen.match). 창(.dim, 70)보다 아래
mountSeason({ zIndex: 65, density: 0.8, when: () => !document.querySelector('#app > .screen.match') });

nav.lobby = showLobby;
nav.select = showCharSelect;
nav.room = (code, title) => void enterRoom(code, title);
nav.waiting = showWaiting;
nav.match = (setup) =>
  void loadEngine().then(
    (m) => m.showMatch(setup),
    () => toast('경기 화면을 불러오지 못했어요. 새로 고침해 주세요', 3200),
  );
nav.result = showResult;

/** 테스트 모드(?local=1): 로그인 없이 탭마다 다른 플레이어 (?name= 으로 이름 지정) */
function localUser(): WorldUser {
  let id = '';
  try {
    id = sessionStorage.getItem('siavolley:cid') ?? '';
    if (!id) {
      id = crypto.randomUUID();
      sessionStorage.setItem('siavolley:cid', id);
    }
  } catch {
    id = crypto.randomUUID();
  }
  const name = new URLSearchParams(location.search).get('name')?.slice(0, 8) || `P${parseInt(id.slice(0, 4), 16) % 1000}`;
  return { userId: id, loginId: 'local', nickname: name };
}

async function start() {
  screen('<div class="connecting"><div class="spinner"></div><p>불러오는 중…</p></div>', 'center', null);
  let user: WorldUser;
  try {
    if (LOCAL_MODE) user = localUser();
    else {
      const auth = await loadAuth();
      // 로그인 안 했으면 HAPPY WORLD 로그인 화면으로 갔다가 이 주소(방 코드 포함)로 돌아온다 (AI 대전도 로그인 필수)
      user = await auth.requireLogin();
      auth.onSignedOut(() => location.replace(auth.loginUrl()));
    }
  } catch {
    const root = screen(
      `<div class="connecting">HAPPY WORLD에 연결하지 못했어요.<br/>인터넷 연결을 확인하고 다시 시도해 주세요.<br/><br/>
        <button class="btn primary" id="retry">다시 시도</button> <a class="btn" href="${worldHome()}">🌏 HAPPY WORLD로</a></div>`,
      'center',
      null,
    );
    root.querySelector('#retry')!.addEventListener('click', () => location.reload());
    return;
  }
  state.user = { id: user.userId, name: user.nickname };
  // 연 추가 캐릭터(고양이)를 불러온다: 저장된 캐릭터가 잠겨 있으면 기본 캐릭터로.
  // 대기실 입장(채널 연결 + 정원 확인)과 겹쳐서 받는다 — 캐릭터(state.char)는 첫 화면을 그리기 직전에 정한다.
  // (initUnlock 은 예외를 던지지 않는다: 서버를 못 읽으면 잠긴 것으로 시작)
  const unlockReady = initUnlock(loadOwnedCharacters, LOCAL_MODE, new URLSearchParams(location.search).get('cat'), loadCharacterProgress);
  unlockReady.catch(() => undefined);
  state.api = await getApi(user.userId);
  // 대기실 채널: 방 목록을 받고, 내가 들어간 방을 알린다 (연결을 기다리지 않는다)
  // 테스트 모드에서는 ?lobbymax=2 처럼 정원을 줄여 볼 수 있다
  const testMax = LOCAL_MODE ? Number(new URLSearchParams(location.search).get('lobbymax')) : 0;
  state.lobby = new VolleyLobby(state.api, state.user, testMax >= 1 ? Math.floor(testMax) : LOBBY_MAX, serverNow);
  try {
    // 정원(최대 30명)을 확인한다. 가득 찼으면 AI 대전도 할 수 없다 (시아탱크와 같게 대기실 자체가 정원)
    await state.lobby.enter();
  } catch (e) {
    if (!(e instanceof LobbyFullError)) throw e;
    const max = state.lobby.max;
    state.lobby = null;
    const root = screen(
      `<div class="connecting">지금은 사람이 가득 찼어요 (최대 ${max}명).<br/>잠시 후 다시 들어와 주세요<br/><br/>
        <button class="btn primary" id="retry">다시 시도</button> <a class="btn" href="${worldHome()}">🌏 HAPPY WORLD로</a></div>`,
      'center',
      null,
    );
    root.querySelector('#retry')!.addEventListener('click', () => location.reload());
    return;
  }
  await unlockReady;
  state.char = loadChar();
  // 주소에 방 코드가 있으면 바로 그 방으로 (친구가 보낸 방 링크)
  const code = cleanRoomCode(new URLSearchParams(location.search).get('room'));
  if (validRoomCode(code)) nav.room(code);
  else nav.lobby();
}

void start();
