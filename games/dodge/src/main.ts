import '../../../shared/canvas-guard.js'; // 휴대폰이 백그라운드에서 비운 2D 캔버스를 돌아올 때 되살린다 (맨 처음에 — 그림 캐시보다 먼저)
/**
 * 시아피구 시작: 로그인 → 접속 인원(정원) → 진행 불러오기 → 화면 (ui/app.ts). 못 이으면 연결 실패 화면.
 * 가로본능: 세로로 들면 '가로로 돌려주세요' 안내 (shared/orientation.js), 시작 버튼 터치 안에서 안드로이드 가로 잠금.
 */
import './style.css';
import { mountSeason } from '../../../shared/season.js';
import { LOCAL_MODE, getApi } from './net/api.ts';
import { enterLobby, exitLandscape, loadAuth, loadSound, mountLandscape, openWorldRanking, worldHome, type WorldUser } from './net/world.ts';
import { startApp } from './ui/app.ts';

mountSeason({ zIndex: 20, density: 0.8, when: () => !document.body.classList.contains('in-game') });
void mountLandscape();
// HAPPY WORLD(로비)로 나가는 링크: 가로 잠금 · 전체 화면을 풀어 로비가 다시 세로로 보이게
document.addEventListener('click', (e) => {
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
      user = await auth.requireLogin();
      auth.onSignedOut(() => location.replace(auth.loginUrl()));
    }
    // 접속 인원 채널에 들어가는 동안(구독 + 0.9초) 서버 모듈 · 소리 모듈을 같이 받아 둔다.
    // 진행(state)은 읽기만 할 때만 미리 받는다: 못 보낸 결과가 있으면 state() 가 그것부터 보내므로 정원 확인 뒤에 받는다
    const apiP = getApi(LOCAL_MODE, user?.userId ?? null);
    const early = apiP.then((a) => (a.pendingCount() ? null : a.state()));
    early.catch(() => {}); // 정원이 차서 그만둘 때 처리 안 된 실패로 남지 않게
    void loadSound().catch(() => null);
    if (user) {
      const lobby = await enterLobby(user);
      if (lobby?.full) {
        void lobby.leave();
        message(`지금은 시아피구에 사람이 너무 많아요.<br/>잠시 뒤 다시 와 주세요.<br/><br/><a class="btn" href="${worldHome()}">🌏 HAPPY WORLD로</a>`);
        return;
      }
    }
    const api = await apiP;
    const info = (await early) ?? (await api.state());
    boot.classList.add('hidden');
    document.getElementById('main')!.classList.remove('hidden');
    const params = new URLSearchParams(location.search);
    const localId = sessionStorage.getItem('siadodge:tab') ?? `t${Math.random().toString(36).slice(2, 8)}`;
    sessionStorage.setItem('siadodge:tab', localId);
    const me = user ? { id: user.userId, name: user.nickname } : { id: localId, name: params.get('name') ?? `손님${localId.slice(1, 4)}` };
    startApp({
      api, info, me, local: LOCAL_MODE, loadSound,
      openRanking: () => (user ? openWorldRanking(user.userId) : Promise.resolve(false)),
    });
  } catch {
    message(`HAPPY WORLD에 연결하지 못했어요.<br/>인터넷 연결을 확인하고 다시 시도해 주세요.<br/><br/>
      <button class="btn primary" id="retry">다시 시도</button> <a class="btn" href="${worldHome()}">🌏 HAPPY WORLD로</a>`);
    boot.querySelector('#retry')!.addEventListener('click', () => location.reload());
  }
}

void start();
