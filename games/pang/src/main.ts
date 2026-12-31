import '../../../shared/canvas-guard.js'; // 휴대폰이 백그라운드에서 비운 2D 캔버스를 돌아올 때 되살린다 (맨 처음에 — 그림 캐시보다 먼저)
import './style.css';
import { getApi } from './net/api';
import { loadLeagueModule, wantsLeague, type LeagueHooks } from './net/league';
import { LOCAL_MODE } from './net/local';
import { enterLobby, loadAuth, loadSound, openWorldRanking, worldHome, type WorldUser } from './net/world';
import { startApp } from './ui/app.js';
import { applySavedTheme, applyTheme } from './ui/theme-shop.js';

const boot = document.getElementById('boot')!;
function message(html: string) {
  boot.classList.remove('hidden');
  document.getElementById('main')!.classList.add('hidden');
  boot.innerHTML = html;
}

applySavedTheme();

/** 시작 화면에 필요한 것: API + 내 상태 · 테마 · 하루 미션 (테마 · 미션은 불러오지 못해도 계속 — 테마는 지난번 것, 미션 카드는 숨긴다) */
async function loadData(uid?: string) {
  const api = await getApi(LOCAL_MODE, uid);
  // 지난번에 못 보낸 결과를 먼저 (아래에서 읽는 별 · 목숨 · 미션에 들어가게). 답이 늦으면 3초만 기다리고 시작한다 (보내기는 뒤에서 이어진다)
  if (api.flush) await Promise.race([api.flush().catch(() => 0), new Promise((r) => setTimeout(r, 3000))]);
  const [state, themes, missions] = await Promise.all([api.state(), api.themes().catch(() => null), api.missions().catch(() => null)]);
  return { api, state, themes, missions };
}

async function start() {
  let user: WorldUser | null = null;
  let data: ReturnType<typeof loadData> | null = null;
  try {
    if (!LOCAL_MODE) {
      const auth = await loadAuth();
      // 로그인 안 했으면 HAPPY WORLD 로그인 화면으로 갔다가 이 주소로 돌아온다 (게스트 플레이 없음)
      user = await auth.requireLogin();
      auth.onSignedOut(() => location.replace(auth.loginUrl()));
      // 접속 인원 채널에 들어가는 데 1초쯤 걸린다 (구독 + 먼저 온 사람 기다리기) → 그 사이 상태를 함께 받아 둔다
      data = loadData(user?.userId);
      data.catch(() => undefined);   // 정원이 차서 그냥 끝나도 처리 안 된 거절이 남지 않게 (아래 await 에서 다시 받는다)
      // 접속 인원 (로비에 보인다). 정원이 차면 들어가지 않는다
      const lobby = await enterLobby(user);
      if (lobby?.full) {
        void lobby.leave();
        message(`지금은 시아팡팡에 사람이 너무 많아요.<br/>잠시 뒤 다시 와 주세요.<br/><br/><a class="btn" href="${worldHome()}">🌏 HAPPY WORLD로</a>`);
        return;
      }
    }
    const { api, state, themes, missions } = await (data ?? loadData());
    if (themes) applyTheme(themes.current);
    boot.classList.add('hidden');
    document.getElementById('main')!.classList.remove('hidden');
    const meId = user?.userId ?? null;
    // 퍼즐 주간리그: 로그인했을 때만 (테스트 모드에는 리그가 없다)
    const league: LeagueHooks | null = user ? { mod: loadLeagueModule, isAdmin: user.isAdmin === true || state.admin, arrival: wantsLeague(location.search) } : null;
    startApp({ api, state, missions, local: LOCAL_MODE, loadSound, worldHome, league, openRanking: () => (meId ? openWorldRanking(meId) : Promise.resolve(false)) });
  } catch {
    message(`HAPPY WORLD에 연결하지 못했어요.<br/>인터넷 연결을 확인하고 다시 시도해 주세요.<br/><br/>
      <button class="btn primary" id="retry">다시 시도</button> <a class="btn" href="${worldHome()}">🌏 HAPPY WORLD로</a>`);
    boot.querySelector('#retry')!.addEventListener('click', () => location.reload());
  }
}

void start();
