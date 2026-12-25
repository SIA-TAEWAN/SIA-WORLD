import './style.css';
import { LOCAL_MODE, devSetup, getApi } from './net/api';
import { loadMissions } from './ui/missions';
import { loadAuth, worldHome, type WorldUser } from './net/world';
import { LOBBY_MAX, LobbyFullError, SurvivalLobby } from './net/lobby';
import { loadChar, loadEngine, nav, refreshOwned, screen, setProfile, state, toast } from './ui/app';
import { showCodex } from './ui/codex';
import { showDaily } from './ui/daily';
import { showCharSelect, showMain, showMapSelect } from './ui/menus';
import { showResult } from './ui/result';
import { showUpgrade } from './ui/upgrade';
import { mountSeason } from '../../../shared/season.js';

// 12월 꾸미기: 메뉴 화면에만 눈 (싸우는 중에는 탄과 헷갈리지 않게 끈다 — 판 화면은 .screen.game). 창(.dim, 70)보다 아래
mountSeason({ zIndex: 65, density: 0.8, when: () => !document.querySelector('#app > .screen.game') });

/** 입장 때 프로필을 읽었나. 못 읽었으면(엽전 0·강화 없음으로 보인다) 메인 화면·판 시작 전에 다시 읽는다 */
let profileOk = false;
async function ensureProfile(): Promise<void> {
  if (profileOk || !state.api) return;
  try {
    setProfile(await state.api.loadProfile());
    profileOk = true;
  } catch {
    /* 다음 기회에 */
  }
}
nav.main = () => {
  showMain();
  void ensureProfile();
};
nav.select = showCharSelect;
nav.maps = showMapSelect;
nav.upgrade = showUpgrade;
nav.codex = showCodex;
nav.daily = showDaily;
// 개발용 테스트 설정(?upg=10&t=120)은 메뉴에서 시작한 판에도 그대로 적용한다
const dev = devSetup();
/** 판을 시작하기 전에 못 올린 결과를 보내며 기다리는 가장 긴 시간 */
const RESEND_WAIT_MS = 3000;
/** 게임 엔진 묶음을 받는 중인가 (그동안 시작 버튼을 여러 번 눌러도 판은 한 번만 시작한다) */
let starting = false;
nav.game = (setup) => {
  if (starting) return;
  starting = true;
  // 지난번에 올리지 못한 결과가 있으면 지금 올린다. 새 판을 열면 서버(survival_start)가 오래된 끝나지 않은 판을 치우므로
  // 보관한 판이 지워지기 전에 먼저 보내 본다 (통신이 느리면 RESEND_WAIT_MS 만 기다리고 시작한다)
  const sent = state.api
    ? Promise.race([state.api.resend().catch(() => 0), new Promise((r) => setTimeout(r, RESEND_WAIT_MS))])
    : Promise.resolve();
  void Promise.all([sent, ensureProfile()])
    .then(() => loadEngine())
    .then(
      // 오늘의 도전은 조건이 정해진 판이라 개발용 설정을 얹지 않는다
      (m) => m.showGame(setup.daily ? setup : { ...setup, upg: setup.upg ?? dev?.upg ?? undefined, startAt: setup.startAt ?? (dev?.t || undefined) }),
      () => toast('게임을 불러오지 못했어요. 다시 눌러 주세요', 3200),
    )
    .finally(() => (starting = false));
};
nav.result = showResult;

/** 테스트 모드(?local=1): 로그인 없이 임시 사용자 (?name= 으로 이름 지정) */
function localUser(): WorldUser {
  let id = '';
  try {
    id = sessionStorage.getItem('siasurvival:cid') ?? '';
    if (!id) {
      id = crypto.randomUUID();
      sessionStorage.setItem('siasurvival:cid', id);
    }
  } catch {
    id = crypto.randomUUID();
  }
  const name = new URLSearchParams(location.search).get('name')?.slice(0, 8) || `P${parseInt(id.slice(0, 4), 16) % 1000}`;
  return { userId: id, loginId: 'local', nickname: name };
}

async function start() {
  screen('<div class="connecting"><div class="spinner"></div><p>불러오는 중…</p></div>', 'center', null);
  let user: WorldUser;
  try {
    if (LOCAL_MODE) user = localUser();
    else {
      const auth = await loadAuth();
      // 로그인 안 했으면 HAPPY WORLD 로그인 화면으로 갔다가 이 주소로 돌아온다 (게스트 플레이 없음)
      user = await auth.requireLogin();
      auth.onSignedOut(() => location.replace(auth.loginUrl()));
    }
  } catch {
    const root = screen(
      `<div class="connecting">HAPPY WORLD에 연결하지 못했어요.<br/>인터넷 연결을 확인하고 다시 시도해 주세요.<br/><br/>
        <button class="btn primary" id="retry">다시 시도</button> <a class="btn" href="${worldHome()}">🌏 HAPPY WORLD로</a></div>`,
      'center',
      null,
    );
    root.querySelector('#retry')!.addEventListener('click', () => location.reload());
    return;
  }
  state.user = { id: user.userId, name: user.nickname };
  state.char = loadChar();
  // 이 게임에서 연 추가 캐릭터(고양이)는 로그인 직후부터 다른 것들과 함께 읽는다 (읽기만 — 예전엔 맨 끝에 따로 기다렸다)
  let ownedAt = Date.now();
  const ownedTask = refreshOwned(false).catch(() => undefined);
  try {
    state.api = await getApi(user.userId);
  } catch {
    state.api = null;
  }
  const api = state.api;
  // 보류했던 결과가 나중에(판 시작 직전·저장 성공 직후) 올라가면 새 프로필을 화면에 반영한다
  if (api) api.onProfile = setProfile;
  // 🎯 오늘의 미션: 메인 카드에 쓸 값을 미리 받아 둔다 (못 받으면 카드를 숨긴다)
  if (api) loadMissions();
  // 프로필(엽전·강화·해금·도감)은 접속 인원 확인(채널 입장 + 잠깐 기다림)과 함께 읽는다 (차례로 하면 그만큼 첫 화면이 늦다).
  // 정원 확인 전에는 읽기만 한다 — 지난번에 올리지 못한 판 결과는 들어온 것이 확인된 뒤에 보낸다 (못 들어온 사람의 결과를 올리지 않게)
  const profileTask = (async () => {
    if (!api) throw new Error('no api');
    return api.loadProfile();
  })();
  profileTask.catch(() => undefined); // 정원이 차서 끝날 때 처리되지 않은 실패로 남지 않게
  if (api) {
    // 접속 인원 채널: 정원(최대 30명)을 확인한다. 게임을 하는 동안에도 채널에 남아 있는다
    // 테스트 모드에서는 ?lobbymax=2 처럼 정원을 줄여 볼 수 있다
    const testMax = LOCAL_MODE ? Number(new URLSearchParams(location.search).get('lobbymax')) : 0;
    state.lobby = new SurvivalLobby(api, state.user, testMax >= 1 ? Math.floor(testMax) : LOBBY_MAX);
    try {
      await state.lobby.enter();
    } catch (e) {
      if (!(e instanceof LobbyFullError)) throw e;
      const max = state.lobby.max;
      state.lobby = null;
      const root = screen(
        `<div class="connecting">지금은 사람이 가득 찼어요 (최대 ${max}명).<br/>잠시 후 다시 들어와 주세요<br/><br/>
          <button class="btn primary" id="retry">다시 시도</button> <a class="btn" href="${worldHome()}">🌏 HAPPY WORLD로</a></div>`,
        'center',
        null,
      );
      root.querySelector('#retry')!.addEventListener('click', () => location.reload());
      return;
    }
  }
  // 프로필을 못 읽으면 처음 상태로 플레이는 할 수 있다 (그 판은 기록되지 않는다)
  try {
    setProfile(await profileTask);
    profileOk = true;
    // 올린 판마다 서버가 돌려준 새 프로필은 api.onProfile(setProfile)로 들어온다 — 그래서 읽은 프로필을 먼저 넣고 보낸다
    // 첫 화면은 기다리지 않는다 (보관한 판마다 왕복 한 번). 올린 판이 있으면 미션 카드도 다시 읽는다
    void api?.resend().catch(() => 0).then((sent) => {
      if (sent <= 0) return;
      toast(`지난번에 올리지 못한 결과 ${sent}판을 올렸어요`, 3200);
      loadMissions();
    });
  } catch {
    toast('서버에 연결하지 못했어요. 지금은 기록되지 않아요', 3600);
  }

  // 이 게임에서 연 추가 캐릭터(고양이). 마지막으로 고른 캐릭터가 잠긴 고양이면 기본 캐릭터로.
  // 답이 멈춰도 첫 화면을 4초 넘게 붙잡지 않는다 (늦게 오면 refreshOwned 가 그때 화면을 다시 그린다)
  await Promise.race([ownedTask, new Promise((r) => setTimeout(r, 4000))]);
  // 다른 기기·탭에서 고양이를 열고 이 탭으로 돌아오면 새로고침 없이 쓸 수 있게 다시 묻는다
  // (30초에 한 번만, 판을 하는 동안에는 묻지 않는다 — 판이 끝나고 돌아올 때 묻는다)
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible' || Date.now() - ownedAt < 30_000 || document.querySelector('#app canvas')) return;
    ownedAt = Date.now();
    void refreshOwned(true);
  });

  // 개발용 테스트 설정: ?local=1&map=field&char=tiger&upg=10&t=120 → 메뉴를 건너뛰고 그 상태로 바로 시작
  if (dev?.char) state.char = dev.char;
  if (dev?.auto) nav.game({ char: dev.char!, map: dev.map!, mode: dev.mode, upg: dev.upg ?? undefined, startAt: dev.t, seed: dev.seed ?? undefined });
  else nav.main();
}

void start();
