import '../../../shared/canvas-guard.js'; // 휴대폰이 백그라운드에서 비운 2D 캔버스를 돌아올 때 되살린다 (맨 처음에 — 그림 캐시보다 먼저)
import './style.css';
import { getApi } from './net/api.ts';
import { LOCAL_COINS, LOCAL_MODE, LOCAL_SEED } from './net/local.ts';
import { applySavedTheme, applyTheme } from './ui/theme-shop.ts';
import { enterLobby, loadAuth, loadPuzzleLeague, loadSound, openWorldRanking, worldHome, type WorldUser } from './net/world.ts';
import { startApp } from './ui/app.ts';
import { drawLogo } from './ui/logo.ts';

const boot = document.getElementById('boot')!;
function message(html: string) {
  boot.classList.remove('hidden');
  document.getElementById('main')!.classList.add('hidden');
  boot.innerHTML = html;
}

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
    // 판 정보는 접속 인원 채널에 들어가는 동안(구독 + 0.9초 기다림) 같이 받아 둔다 (읽기만 하는 요청이라 정원이 차서 못 들어가도 괜찮다)
    // 테마는 꾸미기라서 불러오지 못해도 지난번 테마(없으면 기본)로 계속
    // 테마 · 미션은 불러오지 못해도 계속 (미션 카드는 숨김)
    const uid = user?.userId ?? null;
    const data = (async () => {
      const api = await getApi(LOCAL_MODE, uid, LOCAL_SEED, LOCAL_COINS);
      const [info, themes, missions] = await Promise.all([api.state(), api.themes().catch(() => null), api.missions().catch(() => null)]);
      return { api, info, themes, missions };
    })();
    data.catch(() => {}); // 정원이 차서 그만둘 때 처리 안 된 실패로 남지 않게
    if (user) {
      // 접속 인원 (로비에 보인다). 정원이 차면 들어가지 않는다
      const lobby = await enterLobby(user);
      if (lobby?.full) {
        void lobby.leave();
        message(`지금은 시아블록에 사람이 너무 많아요.<br/>잠시 뒤 다시 와 주세요.<br/><br/><a class="btn" href="${worldHome()}">🌏 HAPPY WORLD로</a>`);
        return;
      }
    }
    const { api, info, themes, missions } = await data;
    if (themes) applyTheme(themes.current);
    boot.classList.add('hidden');
    document.getElementById('main')!.classList.remove('hidden');
    drawLogo(document.getElementById('logoArt') as HTMLCanvasElement);
    const meId = user?.userId ?? null;
    // 퍼즐 주간리그: 로비 배너는 ?league=1 로 온다 (한 번 읽고 주소에서 뺀다 — 새로 고침에 확인 창이 또 뜨지 않게). 테스트 모드에는 없다
    const url = new URL(location.href);
    const leagueAuto = url.searchParams.get('league') === '1';
    if (leagueAuto) { url.searchParams.delete('league'); history.replaceState(history.state, '', url.href); }
    const league = LOCAL_MODE ? undefined : { auto: leagueAuto, load: loadPuzzleLeague, meId, isAdmin: !!user?.isAdmin };
    startApp({ api, info, missions, local: LOCAL_MODE, loadSound, worldHome, openRanking: () => (meId ? openWorldRanking(meId) : Promise.resolve(false)), league });
  } catch {
    message(`HAPPY WORLD에 연결하지 못했어요.<br/>인터넷 연결을 확인하고 다시 시도해 주세요.<br/><br/>
      <button class="btn primary" id="retry">다시 시도</button> <a class="btn" href="${worldHome()}">🌏 HAPPY WORLD로</a>`);
    boot.querySelector('#retry')!.addEventListener('click', () => location.reload());
  }
}

void start();
