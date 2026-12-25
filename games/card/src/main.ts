import './style.css';
import { preloadUi } from './art';
import { LOCAL_MODE } from './net/local';
import { enterLobby, loadAuth, worldHome, type WorldUser } from './net/world';
import { boot, showFirst } from './ui/app';
import { mountSeason } from '../../../shared/season.js';
import { reloadOnStaleChunk } from '../../../shared/stale-reload.js';

// 구글 글꼴 Jua 는 한글을 글자 범위별 파일로 나눠 준다. 캔버스(전투 화면) 글자는 그 파일을 받게 하지 못해서,
// 화면에 아직 안 나온 범위의 글자(예: '숫')는 기본 글꼴로 그려졌다 — 전투 화면·문구·카드 자료의 한글(빌드 때 모음, vite.config.ts)을 모두 미리 받는다
declare const __CARD_CANVAS_CHARS__: string;
const CANVAS_CHARS = typeof __CARD_CANVAS_CHARS__ === 'string' ? __CARD_CANVAS_CHARS__ : '';

// 배포 뒤 열려 있던 탭: 판 화면 묶음의 옛 주소가 404 면 새로 고친다
reloadOnStaleChunk();

// 12월 꾸미기: 메뉴 화면에만 눈 (전투 중에는 카드 위에 얹히지 않게 끈다)
mountSeason({ zIndex: 40, density: 0.8, when: () => !document.querySelector('#game canvas') });

function message(html: string) {
  const app = document.getElementById('app')!;
  app.innerHTML = `<div class="screen"><div class="connecting">${html}</div></div>`;
  return app;
}

async function start() {
  message('<div class="spinner"></div><p>불러오는 중…</p>');
  // 카드 틀·지도 칸 그림 · 글꼴은 로그인과 상관없어서 로그인 확인과 동시에 받기 시작한다 (아래에서 기다림)
  const uiArt = preloadUi();
  const font = (async () => {
    try {
      await Promise.race([document.fonts.load('20px Jua', CANVAS_CHARS || undefined), new Promise((r) => setTimeout(r, 2500))]);
    } catch {
      /* 글꼴 없이도 된다 */
    }
  })();
  let user: WorldUser | null = null;
  try {
    if (!LOCAL_MODE) {
      const auth = await loadAuth();
      // 로그인 안 했으면 HAPPY WORLD 로그인 화면으로 갔다가 이 주소로 돌아온다 (게스트 플레이 없음)
      user = await auth.requireLogin();
      auth.onSignedOut(() => location.replace(auth.loginUrl()));
    }
    // 접속 인원 (로비에 보인다) 채널에 들어가는 동안(구독 + 길어야 0.9초) 서버 상태(읽기만 하는 요청) · 효과음을 같이 받아 둔다.
    // 못 보낸 기록 올리기는 정원 확인 뒤에 한다 (boot 의 admitted)
    const lobby = user ? enterLobby(user) : null;
    boot(user, lobby ? lobby.then((l) => !l?.full) : undefined);
    // 정원이 차면 들어가지 않는다
    const l = await lobby;
    if (l?.full) {
      void l.leave();
      message(`지금은 시아카드배틀에 사람이 너무 많아요.<br/>잠시 뒤 다시 와 주세요.<br/><br/><a class="btn" href="${worldHome()}">🌏 HAPPY WORLD로</a>`);
      return;
    }
    // 글꼴이 준비된 뒤에 캔버스 글자를 그린다 · 카드 틀·지도 칸 그림 (못 읽으면 코드 그림)
    await Promise.all([font, uiArt]);
  } catch {
    const app = message(`HAPPY WORLD에 연결하지 못했어요.<br/>인터넷 연결을 확인하고 다시 시도해 주세요.<br/><br/>
      <button class="btn primary" id="retry">다시 시도</button> <a class="btn" href="${worldHome()}">🌏 HAPPY WORLD로</a>`);
    app.querySelector('#retry')!.addEventListener('click', () => location.reload());
    return;
  }
  showFirst();
}

void start();
