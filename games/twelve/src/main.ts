import './style.css';
import { ApiError, getApi } from './net/api';
import { LOCAL_MODE } from './net/local';
import { enterLobby, loadAuth, worldHome, type WorldUser } from './net/world';
import { boot, showFirst } from './ui/app';
import { mountSeason } from '../../../shared/season.js';
import { reloadOnStaleChunk } from '../../../shared/stale-reload.js';

// 배포 뒤 열려 있던 탭: 판 화면 묶음의 옛 주소가 404 면 새로 고친다
reloadOnStaleChunk();

// 12월 꾸미기: 메뉴 · 결과 화면에만 눈 (싸우는 중에는 끈다)
mountSeason({ zIndex: 40, density: 0.8, when: () => !document.querySelector('#game canvas') || !!document.querySelector('.overlay .result') });

function message(html: string) {
  const app = document.getElementById('app')!;
  app.innerHTML = `<div class="screen"><div class="connecting">${html}</div></div>`;
  return app;
}

async function start() {
  message('<div class="spinner"></div><p>불러오는 중…</p>');
  let user: WorldUser | null = null;
  try {
    if (!LOCAL_MODE) {
      const auth = await loadAuth();
      // 로그인 안 했으면 HAPPY WORLD 로그인 화면으로 갔다가 이 주소로 돌아온다 (게스트 플레이 없음)
      user = await auth.requireLogin();
      auth.onSignedOut(() => location.replace(auth.loginUrl()));
      // 접속 인원 (로비에 보인다). 정원이 차면 들어가지 않는다
      const lobby = await enterLobby(user);
      if (lobby?.full) {
        void lobby.leave();
        message(`지금은 시아열두길에 사람이 너무 많아요.<br/>잠시 뒤 다시 와 주세요.<br/><br/><a class="btn" href="${worldHome()}">🌏 HAPPY WORLD로</a>`);
        return;
      }
    }
    await boot(await getApi(user?.userId ?? 'local'), user);
  } catch (e) {
    // 서버가 일부러 거절한 까닭이면 그대로 알린다 (닫힌 게임 · 로그인 풀림). 그 밖에는 연결 문제로 본다
    const why = e instanceof ApiError ? e.message : '';
    const text = why === 'game closed'
      ? '지금은 닫혀 있는 게임이에요.<br/>열리면 다시 와 주세요.'
      : why === 'need login'
        ? '로그인이 풀렸어요.<br/>HAPPY WORLD에서 다시 로그인해 주세요.'
        : 'HAPPY WORLD에 연결하지 못했어요.<br/>인터넷 연결을 확인하고 다시 시도해 주세요.';
    const app = message(`${text}<br/><br/>
      ${why === 'game closed' ? '' : '<button class="btn primary" id="retry">다시 시도</button> '}<a class="btn" href="${worldHome()}">🌏 HAPPY WORLD로</a>`);
    app.querySelector('#retry')?.addEventListener('click', () => location.reload());
    return;
  }
  showFirst();
}

void start();
