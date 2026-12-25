import '../../../shared/canvas-guard.js'; // 휴대폰이 백그라운드에서 비운 2D 캔버스를 돌아올 때 되살린다 (맨 처음에 — 그림 캐시보다 먼저)
import './style.css';
import { getApi } from './net/api.ts';
import { LOCAL_COINS, LOCAL_LOSE, LOCAL_MODE, LOCAL_RESET, LOCAL_SOLVE, LOCAL_STAGE } from './net/local.ts';
import { applySavedTheme, applyTheme } from './ui/theme-shop.ts';
import { enterLobby, loadAuth, loadPuzzleLeague, loadSound, openWorldRanking, worldHome, type WorldUser } from './net/world.ts';
import { startApp } from './ui/app.ts';

const boot = document.getElementById('boot')!;
function message(html: string) {
  boot.classList.remove('hidden');
  document.getElementById('main')!.classList.add('hidden');
  boot.innerHTML = html;
}

// 불러오는 동안 지난번에 쓴 테마를 먼저 입혀 둔다
applySavedTheme();

async function start() {
  let user: WorldUser | null = null;
  try {
    if (!LOCAL_MODE) {
      const auth = await loadAuth();
      // 로그인 안 했으면 HAPPY WORLD 로그인 화면으로 갔다가 이 주소로 돌아온다 (게스트 플레이 없음)
      user = await auth.requireLogin();
      auth.onSignedOut(() => location.replace(auth.loginUrl()));
    }
    // 판 정보는 접속 인원 채널에 들어가는 동안(구독 + 길어야 0.9초) 같이 받아 둔다 (읽기만 하는 요청이라 정원이 차서 못 들어가도 괜찮다)
    // 다만 못 보낸 판이 있으면 state() 가 그것부터 올리므로(서버에 쓰기) 그때는 전처럼 정원 확인 뒤에 받는다
    // 테마 · 하루 미션은 불러오지 못해도 계속 (테마는 지난번 것, 미션 카드는 숨긴다)
    const uid = user?.userId ?? null;
    const data = (async () => {
      const api = await getApi(LOCAL_MODE, uid, { stage: LOCAL_STAGE, coins: LOCAL_COINS, reset: LOCAL_RESET });
      const info = api.pendingCount() ? null : api.state();
      info?.catch(() => {});
      return { api, info, themes: api.themes().catch(() => null), missions: api.missions().catch(() => null) };
    })();
    data.catch(() => {}); // 정원이 차서 그만둘 때 처리 안 된 실패로 남지 않게
    if (user) {
      // 접속 인원 (로비에 보인다). 정원이 차면 들어가지 않는다
      const lobby = await enterLobby(user);
      if (lobby?.full) {
        void lobby.leave();
        message(`지금은 시아벌집에 사람이 너무 많아요.<br/>잠시 뒤 다시 와 주세요.<br/><br/><a class="btn" href="${worldHome()}">🌏 HAPPY WORLD로</a>`);
        return;
      }
    }
    const { api, ...early } = await data;
    const [info, themes, missions] = await Promise.all([early.info ?? api.state(), early.themes, early.missions]);
    if (themes) applyTheme(themes.current);
    boot.classList.add('hidden');
    document.getElementById('main')!.classList.remove('hidden');
    const meId = user?.userId ?? null;
    startApp({
      api, info, missions, local: LOCAL_MODE, who: meId ?? 'local', solve: LOCAL_SOLVE || LOCAL_LOSE, lose: LOCAL_LOSE, loadSound, worldHome,
      openRanking: () => (meId ? openWorldRanking(meId) : Promise.resolve(false)),
      // 퍼즐 주간리그 (테스트 모드는 없음). ?league=1 = 로비 배너에서 들어옴 → 도전 확인 창을 바로 연다
      loadLeague: LOCAL_MODE || !meId ? null : loadPuzzleLeague, meId,
      leagueLink: new URLSearchParams(location.search).get('league') === '1',
    });
  } catch {
    message(`HAPPY WORLD에 연결하지 못했어요.<br/>인터넷 연결을 확인하고 다시 시도해 주세요.<br/><br/>
      <button class="btn primary" id="retry">다시 시도</button> <a class="btn" href="${worldHome()}">🌏 HAPPY WORLD로</a>`);
    boot.querySelector('#retry')!.addEventListener('click', () => location.reload());
  }
}

void start();
