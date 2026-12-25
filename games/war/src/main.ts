import '../../../shared/canvas-guard.js'; // 휴대폰이 백그라운드에서 비운 2D 캔버스를 돌아올 때 되살린다 (맨 처음에 — 그림 캐시보다 먼저)
/**
 * 시아대전 시작: 로그인 → 접속 인원(정원) → 기록 불러오기 → 화면 (ui/app.ts). 못 이으면 연결 실패 화면.
 * 가로본능: 세로로 들면 '가로로 돌려주세요' 안내 (shared/orientation.js), 시작 버튼 터치 안에서 안드로이드 가로 잠금.
 */
import './style.css';
import { mountSeason } from '../../../shared/season.js';
import { LOCAL_CAT, LOCAL_COINS, LOCAL_MODE, LOCAL_RESET, LOCAL_SEED, LOCAL_TRY, getApi } from './net/api.ts';
import { enterLobby, exitLandscape, loadAuth, loadSound, mountLandscape, openWorldRanking, worldHome, type WorldUser } from './net/world.ts';
import { startApp } from './ui/app.ts';
import { cleanRoomCode } from './net/rooms.ts';

// 계절 꾸미기: 메뉴 화면에만 (지도 · 전투 · 액션 중에는 끈다 — 그때는 body 에 in-game)
mountSeason({ zIndex: 20, density: 0.8, when: () => !document.body.classList.contains('in-game') });
void mountLandscape();
// HAPPY WORLD(로비)로 나가는 링크: 가로 잠금 · 전체 화면을 풀어 로비가 다시 세로로 보이게
document.addEventListener('click', e => {
  const a = e.target instanceof Element ? e.target.closest('a[href]') : null;
  if (a && (a as HTMLAnchorElement).href === worldHome()) exitLandscape();
}, true);

/** 테스트 모드 1:1 대전의 나: 탭마다 임시 ID · 이름 (같은 브라우저의 두 탭이 서로 상대가 된다) */
function localMe(): { id: string; name: string } {
  let id = '';
  try { id = sessionStorage.getItem('siawar:pvp-id') ?? ''; } catch { /* 없음 */ }
  if (!/^[0-9a-f-]{36}$/.test(id)) {
    id = crypto.randomUUID();
    try { sessionStorage.setItem('siawar:pvp-id', id); } catch { /* 저장 못 함 */ }
  }
  return { id, name: `손님${parseInt(id.slice(0, 4), 16) % 100}` };
}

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
    const me = user ? { id: user.userId, name: user.nickname } : localMe();
    // 기록 불러오기(war_state)는 접속 인원 채널 들어가기와 동시에 (서버 왕복을 차례로 기다리지 않게). 정원이 차면 결과는 버린다
    const loaded = (async () => {
      const api = await getApi(LOCAL_MODE, user?.userId ?? null, { seed: LOCAL_SEED, coins: LOCAL_COINS, reset: LOCAL_RESET, cat: LOCAL_CAT, me: me.id, name: me.name });
      const [info, missions] = await Promise.all([api.state(), api.missions().catch(() => null)]);
      return { api, info, missions };
    })();
    loaded.catch(() => { /* 아래 await 에서 처리 (정원이 차서 그냥 끝나도 처리 안 된 거절로 남지 않게) */ });
    if (user) {
      const lobby = await enterLobby(user);
      if (lobby?.full) {
        void lobby.leave();
        message(`지금은 시아대전에 사람이 너무 많아요.<br/>잠시 뒤 다시 와 주세요.<br/><br/><a class="btn" href="${worldHome()}">🌏 HAPPY WORLD로</a>`);
        return;
      }
    }
    const { api, info, missions } = await loaded;
    boot.classList.add('hidden');
    document.getElementById('main')!.classList.remove('hidden');
    const meId = user?.userId ?? null;
    startApp({
      api, info, local: LOCAL_MODE, loadSound, tryScene: LOCAL_TRY, trySeed: LOCAL_SEED,
      me, missions,
      roomCode: cleanRoomCode(new URLSearchParams(location.search).get('room')) || null,
      openRanking: () => (meId ? openWorldRanking(meId) : Promise.resolve(false)),
    });
  } catch {
    message(`HAPPY WORLD에 연결하지 못했어요.<br/>인터넷 연결을 확인하고 다시 시도해 주세요.<br/><br/>
      <button class="btn primary" id="retry">다시 시도</button> <a class="btn" href="${worldHome()}">🌏 HAPPY WORLD로</a>`);
    boot.querySelector('#retry')!.addEventListener('click', () => location.reload());
  }
}

void start();
