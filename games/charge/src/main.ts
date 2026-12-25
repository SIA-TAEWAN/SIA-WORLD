import './style.css';
import { stageOf } from './data/stages';
import { getApi } from './net/api';
import { LOCAL_MODE } from './net/local';
import { enterLobby, loadAuth, loadOwnedCharacters, worldHome, type WorldUser } from './net/world';
import { boot, showMain, startGame, type EarlyData } from './ui/app';
import { mountSeason } from '../../../shared/season.js';
import { reloadOnStaleChunk } from '../../../shared/stale-reload.js';

// 배포 뒤 열려 있던 탭: 판 화면 묶음의 옛 주소가 404 면 새로 고친다
reloadOnStaleChunk();

// 12월 꾸미기: 메뉴 화면에만 눈 (판 안에서는 끈다 — 결과 창이 뜨면 다시 내린다). 창(.overlay 50)보다는 아래
mountSeason({ zIndex: 30, density: 0.8, when: () => !document.querySelector('#app > #game') || !!document.querySelector('#app > .overlay .result') });

const params = new URLSearchParams(location.search);

function message(html: string) {
  const app = document.getElementById('app')!;
  app.innerHTML = `<div class="screen"><div class="connecting">${html}</div></div>`;
  return app;
}

async function start() {
  message('<div class="spinner"></div><p>불러오는 중…</p>');
  let user: WorldUser | null = null;
  let early: EarlyData | undefined;
  try {
    if (!LOCAL_MODE) {
      const auth = await loadAuth();
      // 로그인 안 했으면 HAPPY WORLD 로그인 화면으로 갔다가 이 주소로 돌아온다 (게스트 플레이 없음)
      user = await auth.requireLogin();
      auth.onSignedOut(() => location.replace(auth.loginUrl()));
      // 접속 인원 (로비에 보인다). 정원이 차면 들어가지 않는다
      // 채널에 들어가는 동안(구독 + 길어야 0.9초) 서버 연결과 기록 · 가진 캐릭터(읽기만 하는 요청)를 같이 받아 둔다 — 못 보낸 기록 올리기는 정원 확인 뒤 boot 에서 한다.
      // 관리자 계정은 charge_profile 이 시험용 코인을 맞추므로(쓰기) 전처럼 정원 확인 뒤에 받는다
      const admin = !!user.isAdmin;
      early = { profile: getApi(user.userId).then((a) => (admin ? null : a.loadProfile())), owned: loadOwnedCharacters() };
      early.profile.catch(() => {}); // 정원이 차서 그만둘 때 처리 안 된 실패로 남지 않게
      const lobby = await enterLobby(user);
      if (lobby?.full) {
        void lobby.leave();
        message(`지금은 시아돌격대에 사람이 너무 많아요.<br/>잠시 뒤 다시 와 주세요.<br/><br/><a class="btn" href="${worldHome()}">🌏 HAPPY WORLD로</a>`);
        return;
      }
    }
    await boot(await getApi(user?.userId ?? 'local'), user, early);
  } catch {
    const app = message(`HAPPY WORLD에 연결하지 못했어요.<br/>인터넷 연결을 확인하고 다시 시도해 주세요.<br/><br/>
      <button class="btn primary" id="retry">다시 시도</button> <a class="btn" href="${worldHome()}">🌏 HAPPY WORLD로</a>`);
    app.querySelector('#retry')!.addEventListener('click', () => location.reload());
    return;
  }
  // 개발용: ?local=1&stage=1-3 → 메뉴를 건너뛰고 바로 시작
  const st = LOCAL_MODE ? stageOf(params.get('stage') ?? '') : undefined;
  if (st) void startGame(st, false);
  else showMain();
}

void start();
