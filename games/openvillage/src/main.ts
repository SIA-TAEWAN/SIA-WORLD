import '../../../shared/canvas-guard.js'; // 휴대폰이 백그라운드에서 비운 2D 캔버스를 돌아올 때 되살린다 (맨 처음에 — 그림 캐시보다 먼저)
import './style.css';
import { LOCAL_MODE, getApi, reasonText } from './net/api';
import { LobbyFullError, enterLobby, onHeist, sendHeist } from './net/lobby';
import { loadAuth, worldHome, worldSupabase, type WorldUser } from './net/world';
import { showApp } from './ui/app';
import { mountSeason } from '../../../shared/season.js';

// 계절 꾸미기: 땅을 누를 곳이 많아 옅게. 창 · 미니게임이 떠 있을 때만 끈다
mountSeason({ zIndex: 30, density: 0.35, when: () => !document.querySelector('.sheet-wrap, .mg-wrap') });

const app = () => document.querySelector<HTMLElement>('#app')!;

/** 테스트 모드(?local=1): 로그인 없이 임시 사용자 (?name= 으로 이름 지정) */
function localUser(): WorldUser {
  const name = new URLSearchParams(location.search).get('name')?.slice(0, 8) || '시아';
  return { userId: 'local', loginId: 'local', nickname: name };
}

function failed(msg: string) {
  app().innerHTML = `<div class="screen center"><div class="connecting">${msg}<br/><br/>
    <button class="btn primary" id="retry">다시 시도</button> <a class="btn" href="${worldHome()}">🌏 HAPPY WORLD로</a></div></div>`;
  app().querySelector('#retry')!.addEventListener('click', () => location.reload());
}

async function start() {
  app().innerHTML = '<div class="screen center"><div class="connecting"><div class="spinner"></div><p>빌리지로 가는 중…</p></div></div>';
  let user: WorldUser;
  try {
    if (LOCAL_MODE) user = localUser();
    else {
      const auth = await loadAuth();
      user = await auth.requireLogin();
      auth.onSignedOut(() => location.replace(auth.loginUrl()));
    }
  } catch {
    return failed('HAPPY WORLD에 연결하지 못했어요.<br/>인터넷 연결을 확인하고 다시 시도해 주세요.');
  }
  let lobby: Awaited<ReturnType<typeof enterLobby>> = null;
  if (!LOCAL_MODE) {
    try {
      lobby = await enterLobby(await worldSupabase(), { id: user.userId, name: user.nickname }, Date.now());
    } catch (e) {
      if (e instanceof LobbyFullError) return failed(`지금은 사람이 가득 찼어요 (최대 ${e.max}명).<br/>잠시 후 다시 들어와 주세요.`);
    }
  }
  try {
    const api = await getApi(user.nickname);
    showApp(api, await api.act('state'), { sendHeist: (n) => sendHeist(lobby, n), onHeist });
  } catch (e) {
    failed(`빌리지를 불러오지 못했어요.<br/>${reasonText(e)}`);
  }
}

void start();
