import './style.css';
import { LOCAL_MODE, getApi, reasonText } from './net/api';
import { LobbyFullError, enterLobby } from './net/lobby';
import { loadAuth, worldHome, worldSupabase, type WorldUser } from './net/world';
import { startApp } from './ui/app';
import { loadArt } from './ui/art';
import { mountSeason } from '../../../shared/season.js';

// 계절 꾸미기: 판 위에서는 끈다 (메뉴 화면에서만)
mountSeason({ zIndex: 30, density: 0.4, when: () => !!document.querySelector('.screen.home') && !document.querySelector('.sheet-wrap') });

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
  app().innerHTML = '<div class="screen center"><div class="connecting"><div class="spinner"></div><p>바둑판을 펴는 중…</p></div></div>';
  // 판 · 벽 · 말 받침 그림을 미리 읽는다 (로그인 · 정원 확인과 같이 진행, 첫 화면 전에 최대 1.5초만 기다린다)
  const artP = loadArt();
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
  // 첫 화면의 전적 · 열린 방(lobby)을 정원 확인(채널 연결 + 0.9초 기다림)과 동시에 미리 읽는다 — 서버 왕복 한 번을 기다리지 않게.
  // 초대 링크(?room=)로 왔으면 바로 방에 들어가므로 미리 읽지 않는다
  const apiP = getApi(user.userId, user.nickname);
  apiP.catch(() => undefined);
  const firstLobby = new URLSearchParams(location.search).get('room') ? undefined : apiP.then((a) => a.act('lobby'));
  firstLobby?.catch(() => undefined);
  if (!LOCAL_MODE) {
    try {
      await enterLobby(await worldSupabase(), { id: user.userId, name: user.nickname }, Date.now());
    } catch (e) {
      if (e instanceof LobbyFullError) return failed(`지금은 사람이 가득 찼어요 (최대 ${e.max}명).<br/>잠시 후 다시 들어와 주세요.`);
    }
  }
  try {
    const api = await apiP;
    await artP;
    await startApp(api, user, firstLobby);
  } catch (e) {
    failed(`시아벽바둑을 불러오지 못했어요.<br/>${reasonText(e)}`);
  }
}

void start();
