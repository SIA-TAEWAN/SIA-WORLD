import './style.css';
import { ApiError, getApi } from './net/api';
import { LOCAL_MODE } from './net/local';
import { enterLobby, loadAuth, loadOwnedCharacters, worldHome, type WorldUser } from './net/world';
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
  let apiReady: ReturnType<typeof getApi> | null = null;
  let owned: Promise<string[] | null> | undefined;
  try {
    if (!LOCAL_MODE) {
      const auth = await loadAuth();
      // 로그인 안 했으면 HAPPY WORLD 로그인 화면으로 갔다가 이 주소로 돌아온다 (게스트 플레이 없음)
      user = await auth.requireLogin();
      auth.onSignedOut(() => location.replace(auth.loginUrl()));
      // 정원 판정을 기다리는 동안 미리 해 둔다: 서버 연결 준비 + 연 캐릭터 읽기 (읽기만 하는 것들 — 정원이 차서 못 들어가도 해가 없다).
      // 기록 읽기(입장 기록이 남는다) · 못 보낸 결과 다시 보내기는 정원 판정 뒤 boot 에서 한다
      apiReady = getApi(user.userId);
      apiReady.catch(() => undefined);
      owned = loadOwnedCharacters();
      // 접속 인원 (로비에 보인다). 정원이 차면 들어가지 않는다
      const lobby = await enterLobby(user);
      if (lobby?.full) {
        void lobby.leave();
        message(`지금은 시아열두길에 사람이 너무 많아요.<br/>잠시 뒤 다시 와 주세요.<br/><br/><a class="btn" href="${worldHome()}">🌏 HAPPY WORLD로</a>`);
        return;
      }
    }
    await boot(await (apiReady ?? getApi(user?.userId ?? 'local')), user, owned);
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
