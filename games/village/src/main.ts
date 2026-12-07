import './style.css';
import { LOCAL_MODE, clockOffset, getApi } from './net/api';
import { LobbyFullError, enterLobby } from './net/lobby';
import { loadAuth, worldHome, worldSupabase, type WorldUser } from './net/world';
import { screen } from './ui/app';
import { prefetchArt, releaseArt } from './scenes/art-files';
import { mountSeason } from '../../../shared/season.js';

// 마을 화면(Phaser 가 든 큰 묶음)은 따로 나눠 지금 받기 시작한다 — 로그인 · 마을 읽기(서버 왕복)와 같이 받는다
const villageUi = import('./ui/village');
villageUi.catch(() => undefined);

// 12월 꾸미기: 싸움이 없는 마을이라 마을 화면에도 눈 (누를 곳이 많아 옅게). 건물을 놓는 중에만 끈다. 창(.sheet-wrap 40)보다는 아래
mountSeason({ zIndex: 30, density: 0.4, when: () => !document.querySelector('.place-bar:not(.hidden)') });

/** 테스트 모드(?local=1): 로그인 없이 임시 사용자 (?name= 으로 이름 지정) */
function localUser(): WorldUser {
  const name = new URLSearchParams(location.search).get('name')?.slice(0, 8) || '시아';
  return { userId: 'local', loginId: 'local', nickname: name };
}

function failed(msg: string) {
  const root = screen(
    `<div class="connecting">${msg}<br/><br/>
      <button class="btn primary" id="retry">다시 시도</button> <a class="btn" href="${worldHome()}">🌏 HAPPY WORLD로</a></div>`,
    'center',
  );
  root.querySelector('#retry')!.addEventListener('click', () => location.reload());
}

async function start() {
  screen('<div class="connecting"><div class="spinner"></div><p>마을로 가는 중…</p></div>', 'center');
  let user: WorldUser;
  try {
    if (LOCAL_MODE) user = localUser();
    else {
      const auth = await loadAuth();
      // 실시간 연결(정원 확인 채널)을 로그인 확인과 같이 미리 연다 (연결 왕복이 정원 확인을 기다리는 길에서 빠진다)
      void worldSupabase().then((sb) => sb.realtime.connect(), () => undefined);
      // 로그인 안 했으면 HAPPY WORLD 로그인 화면으로 갔다가 이 주소로 돌아온다 (게스트 플레이 없음)
      user = await auth.requireLogin();
      auth.onSignedOut(() => location.replace(auth.loginUrl()));
    }
  } catch {
    return failed('HAPPY WORLD에 연결하지 못했어요.<br/>인터넷 연결을 확인하고 다시 시도해 주세요.');
  }
  // 들어갈 수 있으면 마을 그림을 받기 시작한다 (정원 확인 · 마을 읽기를 기다리는 동안).
  // 마을 화면 묶음을 먼저 받는다: 같이 받으면 좁은 회선에서 둘 다 늦게 끝나 장면을 만들기 시작하는 때가 늦어진다
  let refused = false;
  const prefetch = () => void (refused || prefetchArt());
  void villageUi.then(prefetch, prefetch);
  const me = { id: user.userId, name: user.nickname };
  // 정원 확인과 마을 읽기를 같이 한다 (예전에는 정원 확인 → 마을 읽기 순서라 서버 왕복이 그만큼 더 걸렸다).
  // 마을은 서버에 있다: 못 읽으면 시작할 수 없다. 게임에 들어올 때 한 번만 entry = true (관리자 계정의 시험용 엽전 · 해피코인)
  const loading = getApi(me).then(async (api) => ({ api, first: await api.load(true) }));
  loading.catch(() => undefined);
  // 접속 인원 채널: 정원(최대 30명)을 확인한다. 마을에 있는 동안 채널에 남아 있는다 (연결이 안 되면 확인 없이 들어간다)
  if (!LOCAL_MODE) {
    try {
      // 들어온 시각은 서버 시각으로 (지난번에 잰 시계 차이): 시계가 늦은 기기가 먼저 온 사람보다 앞 순번이 되지 않게
      await enterLobby(await worldSupabase(), me, Date.now() + clockOffset());
    } catch (e) {
      if (e instanceof LobbyFullError) {
        // 못 들어가면 받던 그림을 끊는다
        refused = true;
        releaseArt();
        return failed(`지금은 사람이 가득 찼어요 (최대 ${e.max}명).<br/>잠시 후 다시 들어와 주세요.`);
      }
    }
  }
  try {
    const [{ api, first }, ui] = await Promise.all([loading, villageUi]);
    ui.showVillage(api, me, first);
  } catch {
    refused = true;
    releaseArt();
    failed('마을을 불러오지 못했어요.<br/>잠시 후 다시 시도해 주세요.');
  }
}

void start();
