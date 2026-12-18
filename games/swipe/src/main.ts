import '../../../shared/canvas-guard.js'; // 휴대폰이 백그라운드에서 비운 2D 캔버스를 돌아올 때 되살린다 (맨 처음에 — 그림 캐시보다 먼저)
import './style.css';
import { getApi } from './net/api.ts';
import { BIG_START, LOCAL_BIG, LOCAL_COINS, LOCAL_MODE, LOCAL_SEED } from './net/local.ts';
import { applySavedTheme, applyTheme } from './ui/theme-shop.ts';
import { enterLobby, loadAuth, loadPuzzleLeague, loadSound, openWorldRanking, worldHome, type WorldUser } from './net/world.ts';
import { startApp } from './ui/app.ts';
import { drawLogo } from './ui/logo.ts';
import { loadArt } from './ui/art.ts';
import { theme } from './ui/themes.ts';

const boot = document.getElementById('boot')!;
function message(html: string) {
  boot.classList.remove('hidden');
  document.getElementById('main')!.classList.add('hidden');
  boot.innerHTML = html;
}

applySavedTheme();
// 타일 · 판 그림을 미리 읽는다 (로그인 · 기록 읽기와 같이 진행, 첫 화면 전에 최대 1.5초만 기다린다)
const artP = loadArt(theme().id);

async function start() {
  let user: WorldUser | null = null;
  try {
    let lobbyP: ReturnType<typeof enterLobby> | null = null;
    if (!LOCAL_MODE) {
      const auth = await loadAuth();
      // 로그인 안 했으면 HAPPY WORLD 로그인 화면으로 갔다가 이 주소로 돌아온다 (게스트 플레이 없음)
      user = await auth.requireLogin();
      auth.onSignedOut(() => location.replace(auth.loginUrl()));
      // 접속 인원 (로비에 보인다). 정원 확인(구독 + 0.9초 기다림)과 내 기록 읽기를 동시에 한다 — 정원이 차면 읽은 것은 버린다
      lobbyP = enterLobby(user);
    }
    const startBoard = LOCAL_BIG ? BIG_START : undefined;
    const uid = user?.userId ?? null;
    const dataP = (async () => {
      const api = await getApi(LOCAL_MODE, uid, LOCAL_SEED, LOCAL_COINS, startBoard);
      // 테마 · 하루 미션은 불러오지 못해도 계속 (테마는 지난번 것, 미션 카드는 숨긴다)
      const [info, themes, missions] = await Promise.all([api.state(), api.themes().catch(() => null), api.missions().catch(() => null)]);
      return { api, info, themes, missions };
    })();
    dataP.catch(() => {}); // 정원 확인을 기다리는 동안 실패해도 처리 안 된 거절로 보이지 않게 (아래 await 에서 그대로 잡힌다)
    if (lobbyP) {
      const lobby = await lobbyP;
      if (lobby?.full) {
        void lobby.leave();
        message(`지금은 시아스와이프에 사람이 너무 많아요.<br/>잠시 뒤 다시 와 주세요.<br/><br/><a class="btn" href="${worldHome()}">🌏 HAPPY WORLD로</a>`);
        return;
      }
    }
    const { api, info, themes, missions } = await dataP;
    if (themes) applyTheme(themes.current);
    // 서버가 알려 준 테마가 지난번과 다르면 그 그림도 잠깐 기다린다
    await Promise.all([artP, loadArt(theme().id, 800)]);
    boot.classList.add('hidden');
    document.getElementById('main')!.classList.remove('hidden');
    const logo = document.getElementById('logoArt') as HTMLCanvasElement;
    drawLogo(logo);
    // 글꼴(Jua)이 늦게 오면 숫자를 다시 그린다
    void document.fonts?.ready.then(() => drawLogo(logo));
    const meId = user?.userId ?? null;
    // 퍼즐 주간리그: 로비 배너는 ?league=1 로 온다 (한 번 읽고 주소에서 뺀다 — 새로 고침에 확인 창이 또 뜨지 않게). 테스트 모드에는 없다
    const url = new URL(location.href);
    const leagueAuto = url.searchParams.get('league') === '1';
    if (leagueAuto) { url.searchParams.delete('league'); history.replaceState(history.state, '', url.href); }
    const league = LOCAL_MODE ? undefined : { auto: leagueAuto, load: loadPuzzleLeague, meId, isAdmin: !!user?.isAdmin };
    startApp({ api, info, missions, local: LOCAL_MODE, start: startBoard, loadSound, worldHome, openRanking: () => (meId ? openWorldRanking(meId) : Promise.resolve(false)), league });
  } catch {
    message(`HAPPY WORLD에 연결하지 못했어요.<br/>인터넷 연결을 확인하고 다시 시도해 주세요.<br/><br/>
      <button class="btn primary" id="retry">다시 시도</button> <a class="btn" href="${worldHome()}">🌏 HAPPY WORLD로</a>`);
    boot.querySelector('#retry')!.addEventListener('click', () => location.reload());
  }
}

void start();
