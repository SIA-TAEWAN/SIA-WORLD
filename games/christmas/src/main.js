// 크리스마스의꿈(다른 저장소 christmas-dream 의 웹 게임)을 여는 페이지: HAPPY WORLD 로그인 확인 · 접속 인원 · 가로 안내를 하고 게임을 불러온다.
// 게임과의 약속 (christmas-dream src/game/Site.ts): 게임을 불러오기 전에 두 함수를 둔다
//  - window.siaLeave(): 타이틀의 '나가기' → 로비의 미연시 묶음. 이것이 있으면 게임은 자기 카톡 처리 · 홈 화면 추가 · 서비스 워커를 끈다
//  - window.siaGame(game): 백그라운드에서 지워진 그림 되살리기 (shared/gl-guard.js)
// 저장은 이 브라우저의 localStorage 'cdream.*' 뿐이다. 랭킹 · 해피코인 · 게임 서버는 없다.
// '?local=1' (localhost 에서만): 로그인 없이 연다 (E2E)
const root = new URL('../../', location.href);
const shared = (f) => import(new URL(`shared/${f}`, root).href);
const $ = (id) => document.getElementById(id);
const local = /^(localhost|127\.0\.0\.1)$/.test(location.hostname) && new URLSearchParams(location.search).get('local') === '1';

$('retry').onclick = () => location.reload();
window.siaLeave = () => { location.href = $('worldLink').href; };

async function signIn() {
  const [auth, presence] = await Promise.all([shared('auth.js'), shared('presence.js')]);
  const user = await auth.requireLogin();
  auth.onSignedOut(() => location.replace(auth.loginUrl()));
  void presence.enterGame('christmas-lobby', user);
}

try {
  shared('orientation.js').then((o) => o.mountLandscape(), () => { /* 안내가 없어도 게임은 된다 */ });
  const guard = await shared('gl-guard.js');
  window.siaGame = (game) => { guard.guardGl(game); };
  if (!local) await signIn();
  await import(new URL(document.querySelector('script[data-game]').dataset.game, location.href).href);
  $('gate').hidden = true;
} catch (e) {
  console.error(e);
  $('note').textContent = '게임을 불러오지 못했어요. 인터넷을 확인하고 다시 해 주세요.';
  $('retry').hidden = false;
}
