import './style.css';
import { getApi, type TowerState } from './net/api';
import { LOCAL_MODE } from './net/local';
import { enterLobby, loadAuth, worldHome, type WorldUser } from './net/world';
import { boot, showFirst } from './ui/app';
import { mountSeason } from '../../../shared/season.js';
import { reloadOnStaleChunk } from '../../../shared/stale-reload.js';

// 배포 뒤 열려 있던 탭: 판 화면 묶음의 옛 주소가 404 면 새로 고친다
reloadOnStaleChunk();

// 12월 꾸미기: 메뉴 화면에만 눈 (싸우는 중에는 끈다)
mountSeason({ zIndex: 40, density: 0.8, when: () => !document.querySelector('#game canvas') });

function message(html: string) {
  const app = document.getElementById('app')!;
  app.innerHTML = `<div class="screen"><div class="connecting">${html}</div></div>`;
  return app;
}

async function start() {
  message('<div class="spinner"></div><p>불러오는 중…</p>');
  let user: WorldUser | null = null;
  let apiP: ReturnType<typeof getApi> | null = null;
  let stateP: Promise<TowerState | null> | null = null;
  try {
    if (!LOCAL_MODE) {
      const auth = await loadAuth();
      // 로그인 안 했으면 HAPPY WORLD 로그인 화면으로 갔다가 이 주소로 돌아온다 (게스트 플레이 없음)
      user = await auth.requireLogin();
      auth.onSignedOut(() => location.replace(auth.loginUrl()));
      // 접속 인원 채널에 들어가는 데 1초쯤 걸린다 (구독 + 먼저 온 사람 기다리기) → 그 사이 API 와 내 상태를 함께 받아 둔다.
      // 단 못 보낸 층 기록이 기기에 남아 있으면 state() 가 그것부터 올리므로, 그때는 정원 확인 뒤에 부른다 (못 들어온 사람의 기록을 올리지 않게)
      apiP = getApi(user.userId);
      stateP = apiP.then((a) => (a.pending() ? null : a.state()));
      stateP.catch(() => undefined); // 정원이 차서 그냥 끝나도 처리 안 된 거절이 남지 않게 (아래 await 에서 다시 받는다)
      // 접속 인원 (로비에 보인다). 정원이 차면 들어가지 않는다
      const lobby = await enterLobby(user);
      if (lobby?.full) {
        void lobby.leave();
        message(`지금은 시아의탑에 사람이 너무 많아요.<br/>잠시 뒤 다시 와 주세요.<br/><br/><a class="btn" href="${worldHome()}">🌏 HAPPY WORLD로</a>`);
        return;
      }
    }
    const api = await (apiP ?? getApi(user?.userId ?? 'local'));
    await boot(api, user, (await stateP) ?? undefined);
  } catch {
    const app = message(`HAPPY WORLD에 연결하지 못했어요.<br/>인터넷 연결을 확인하고 다시 시도해 주세요.<br/><br/>
      <button class="btn primary" id="retry">다시 시도</button> <a class="btn" href="${worldHome()}">🌏 HAPPY WORLD로</a>`);
    app.querySelector('#retry')!.addEventListener('click', () => location.reload());
    return;
  }
  showFirst();
}

void start();
