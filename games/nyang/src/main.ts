import '../../../shared/canvas-guard.js'; // 휴대폰이 백그라운드에서 비운 2D 캔버스를 돌아올 때 되살린다 (맨 처음에 — 그림 캐시보다 먼저)
import './style.css';
import { LOCAL_MODE, getApi, localNeighbours } from './net/api';
import { enterLobby, loadAuth, loadSound, openWorldRanking, worldHome, type WorldUser } from './net/world';
import { showAdopt } from './ui/adopt';
import { josa, setSound, toast } from './ui/common';
import { showRoom } from './ui/room';
import { showGallery } from './ui/gallery';
import { showVisit } from './ui/home-visit';
import { catRoom, type NyangState } from './game/rules';

const app = document.getElementById('app')!;

function failed(msg: string) {
  app.innerHTML = `<div class="connecting">${msg}<br/><br/>
    <button class="btn primary" id="retry">다시 시도</button> <a class="btn" href="${worldHome()}">🌏 HAPPY WORLD로</a></div>`;
  app.querySelector('#retry')!.addEventListener('click', () => location.reload());
}

async function start() {
  app.innerHTML = '<div class="connecting">고양이에게 가는 중…</div>';
  // 개발용: ?local=1&gallery=1 → 털 색 × 자세 그림 확인
  if (LOCAL_MODE && new URLSearchParams(location.search).get('gallery') === '1') return showGallery(app);
  // 효과음 모듈(shared/sound.js)은 로그인 확인과 동시에 받아 둔다 (아래 loadSound() 는 같은 약속을 다시 쓴다. 실패하면 거기서 다시 시도)
  void loadSound().catch(() => undefined);
  let user: WorldUser | null = null;
  let apiP: ReturnType<typeof getApi> | null = null;
  try {
    if (!LOCAL_MODE) {
      const auth = await loadAuth();
      // 로그인 안 했으면 HAPPY WORLD 로그인 화면으로 갔다가 이 주소로 돌아온다 (게스트 플레이 없음).
      // 닫힌 게임 막기 · 한 계정 한 접속(user_sessions)도 requireLogin 이 한다
      user = await auth.requireLogin();
      auth.onSignedOut(() => location.replace(auth.loginUrl()));
      // 접속 인원 채널에 들어가는 데 1초쯤 걸린다 → 그 사이 API 모듈(Supabase)을 받아 둔다.
      // 상태 요청(api.state(true) = 들어옴 처리)은 정원 확인 뒤에 — 못 들어온 사람이 들어온 것으로 남지 않게
      apiP = getApi();
      apiP.catch(() => undefined); // 정원이 차서 그냥 끝나도 처리 안 된 거절이 남지 않게 (아래 await 에서 다시 받는다)
      // 접속 인원 (로비에 보인다). 정원이 차면 들어가지 않는다
      const lobby = await enterLobby(user);
      if (lobby?.full) {
        void lobby.leave();
        app.innerHTML = `<div class="connecting">지금은 시아집사에 사람이 너무 많아요.<br/>잠시 뒤 다시 와 주세요.<br/><br/><a class="btn" href="${worldHome()}">🌏 HAPPY WORLD로</a></div>`;
        return;
      }
    }
  } catch {
    return failed('HAPPY WORLD에 연결하지 못했어요.<br/>인터넷 연결을 확인하고 다시 시도해 주세요.');
  }
  // 효과음 · 배경음 모듈은 서버 상태와 함께 기다린다 (방이 열릴 때 배경음을 바로 틀 수 있게)
  const soundP = loadSound().then(setSound, () => setSound(null));
  const meId = user?.userId ?? null;
  const openRanking = LOCAL_MODE ? undefined : () => openWorldRanking(meId);
  try {
    const api = await (apiP ?? getApi());
    const { state, away } = await api.state(true);
    await soundP;
    /** 방 열기 · 더 입양하러 보호소로 (5단계: 첫 고양이 친밀도 CAT_NEED = 4 · 6 · 8) → 입양하면 새 고양이와 함께 방 */
    const openRoom = (st: NyangState, aw: number, fresh?: number, note?: string): void =>
      void showRoom(app, {
        api, state: st, away: aw, worldHome: worldHome(), fresh, openRanking, note,
        adoptMore: (cur) => showAdopt(app, api, (s2, slot) => openRoom(s2, 0, slot), { more: cur.cats.length, cancel: () => openRoom(cur, 0) }),
        released: afterRelease,
        visit: goVisit,
        // 테스트 모드에는 랭킹 창이 없어서 가짜 이웃 목록으로 구경 간다
        neighbours: LOCAL_MODE ? localNeighbours().map((x) => ({ userId: x.id, nickname: x.nickname, sub: '테스트 모드의 이웃' })) : undefined,
      });
    /** 놓아주기 뒤: 남은 고양이와 방으로 (빈자리가 생겼으면 입양 단추 안내), 한 마리도 없으면 보호소 */
    function afterRelease(st: NyangState, name: string) {
      const bye = `${josa(name, '이', '가')} 보호소로 돌아갔어요. 좋은 가족을 다시 만날 거예요`;
      if (!st.cats.length) {
        showAdopt(app, api, (s2, slot) => openRoom(s2, 0, slot));
        toast(`${bye}\n새 아기 고양이를 맞이해 볼까요?`, 3600);
        return;
      }
      const room = st.cats.length < Math.min(4, catRoom(st));
      openRoom(st, 0, undefined, room ? `${bye}\n빈자리가 생겼어요 — 아래 🐱 입양 단추로 새 가족을 맞이할 수 있어요` : bye);
    }
    /** 내 집 (고양이가 없으면 보호소). aw: 떠나 있던 초 (처음 들어올 때만) */
    const openHome = (st: NyangState, aw = 0) => (st.cats.length ? openRoom(st, aw) : showAdopt(app, api, (s2, slot) => openRoom(s2, 0, slot)));
    /** 이웃집 구경 (135) → ← 내 집으로 돌아오면 상태를 다시 받아 방을 연다 */
    let firstAway = away;
    function goVisit(userId: string) {
      void showVisit(app, {
        api, userId,
        back: async () => {
          app.innerHTML = '<div class="connecting">집으로 돌아가는 중…</div>';
          try {
            const r = await api.state(false);
            // 처음 들어오자마자 구경 갔으면, 돌아왔을 때 들어올 때의 마중 · 요약을 보여 준다
            const aw = firstAway;
            firstAway = 0;
            openHome(r.state, aw);
          } catch (e) {
            console.error(e);
            failed('고양이 집을 불러오지 못했어요.<br/>잠시 후 다시 시도해 주세요.');
          }
        },
      });
    }
    // 랭킹 창(로비 · 이 게임)의 [구경]으로 들어왔으면 그 집부터:  ?visit=<사용자 id> (한 번 — 주소에서 지운다)
    const want = new URLSearchParams(location.search).get('visit');
    if (want) {
      const u = new URL(location.href);
      u.searchParams.delete('visit');
      history.replaceState(null, '', u.href);
    }
    if (want && want !== meId) goVisit(want);
    else {
      firstAway = 0;
      openHome(state, away);
    }
  } catch (e) {
    console.error(e);
    failed('고양이 집을 불러오지 못했어요.<br/>잠시 후 다시 시도해 주세요.');
  }
}

void start();
