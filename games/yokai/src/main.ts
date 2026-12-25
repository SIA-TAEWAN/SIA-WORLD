import '../../../shared/canvas-guard.js'; // 휴대폰이 백그라운드에서 비운 2D 캔버스를 돌아올 때 되살린다 (맨 처음에 — 그림 캐시보다 먼저)
/**
 * 시아요괴행 시작: 로그인 → 접속 인원(정원) + 진행 불러오기(동시에) → 화면 (ui/app.ts). 못 이으면 연결 실패 화면.
 * 가로본능: 세로로 들면 '가로로 돌려주세요' 안내 (shared/orientation.js), 시작 버튼 터치 안에서 안드로이드 가로 잠금.
 */
import './style.css';
import { mountSeason } from '../../../shared/season.js';
import { LOCAL_ALL, LOCAL_COINS, LOCAL_MODE, LOCAL_RESET, getApi } from './net/api.ts';
import { enterLobby, exitLandscape, loadAuth, loadSound, mountLandscape, openWorldRanking, worldHome, type WorldUser } from './net/world.ts';
import { startApp } from './ui/app.ts';

// 계절 꾸미기: 메뉴 화면에만 (판을 하는 중에는 끈다 — 판 화면이면 body 에 in-game)
mountSeason({ zIndex: 20, density: 0.8, when: () => !document.body.classList.contains('in-game') });
void mountLandscape();
// HAPPY WORLD(로비)로 나가는 링크: 가로 잠금 · 전체 화면을 풀어 로비가 다시 세로로 보이게
document.addEventListener('click', e => {
  const a = e.target instanceof Element ? e.target.closest('a[href]') : null;
  if (a && (a as HTMLAnchorElement).href === worldHome()) exitLandscape();
}, true);

const boot = document.getElementById('boot')!;
function message(html: string) {
  boot.classList.remove('hidden');
  document.getElementById('main')!.classList.add('hidden');
  boot.innerHTML = html;
}

async function start() {
  let user: WorldUser | null = null;
  try {
    if (!LOCAL_MODE) {
      const auth = await loadAuth();
      // 로그인 안 했으면 HAPPY WORLD 로그인 화면으로 갔다가 이 주소로 돌아온다 (게스트 플레이 없음)
      user = await auth.requireLogin();
      auth.onSignedOut(() => location.replace(auth.loginUrl()));
    }
    // 소리 모듈은 화면과 함께 쓴다: 미리 받기 시작한다 (startApp 이 같은 약속을 쓴다)
    loadSound().catch(() => { /* 소리 없이 */ });
    // 진행 불러오기(yokai_state)는 접속 인원 채널 들어가기와 동시에 (서버 왕복을 차례로 기다리지 않게). 정원이 차면 결과는 버린다.
    // 못 보낸 판 결과가 있으면 state() 가 그것부터 올리므로, 그때는 정원 판정 뒤에 부른다 (못 들어온 사람이 결과를 올리지 않게)
    const apiReady = getApi(LOCAL_MODE, user?.userId ?? null, { all: LOCAL_ALL, coins: LOCAL_COINS, reset: LOCAL_RESET });
    apiReady.catch(() => { /* 아래 await 에서 처리 */ });
    const early = apiReady.then(api => (api.pendingCount() === 0 ? api.state() : null));
    early.catch(() => { /* 아래 await 에서 처리 (정원이 차서 그냥 끝나도 처리 안 된 거절로 남지 않게) */ });
    if (user) {
      const lobby = await enterLobby(user);
      if (lobby?.full) {
        void lobby.leave();
        message(`지금은 시아요괴행에 사람이 너무 많아요.<br/>잠시 뒤 다시 와 주세요.<br/><br/><a class="btn" href="${worldHome()}">🌏 HAPPY WORLD로</a>`);
        return;
      }
    }
    const api = await apiReady;
    const info = (await early) ?? (await api.state());
    boot.classList.add('hidden');
    document.getElementById('main')!.classList.remove('hidden');
    const meId = user?.userId ?? null;
    startApp({
      api, info, local: LOCAL_MODE, loadSound,
      openRanking: () => (meId ? openWorldRanking(meId) : Promise.resolve(false)),
    });
  } catch {
    message(`HAPPY WORLD에 연결하지 못했어요.<br/>인터넷 연결을 확인하고 다시 시도해 주세요.<br/><br/>
      <button class="btn primary" id="retry">다시 시도</button> <a class="btn" href="${worldHome()}">🌏 HAPPY WORLD로</a>`);
    boot.querySelector('#retry')!.addEventListener('click', () => location.reload());
  }
}

void start();
