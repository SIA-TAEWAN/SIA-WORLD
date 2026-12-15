// 엘리멘탈 나이츠 브라우저판을 여는 페이지. 게임은 Godot 웹 빌드(assets/knights-<해시>.*)이고, 여기서 하는 일은
//  - HAPPY WORLD 로그인 확인 (닫힌 게임 · 다른 기기 로그인 포함)
//  - 게임이 읽는 window.EK_SIA_TOKEN 을 늘 새것으로: 게임 서버(sia-login)가 이 토큰으로 누구인지 확인한다
//  - 가로 화면 · 접속 인원 · 받는 동안의 진행 막대
// '?local=1' (localhost 에서만): 로그인 없이 게임 화면만 띄운다 (E2E)
const root = new URL('../../', location.href);
const shared = (f) => import(new URL(`shared/${f}`, root).href);
const $ = (id) => document.getElementById(id);
const local = /^(localhost|127\.0\.0\.1)$/.test(location.hostname) && new URLSearchParams(location.search).get('local') === '1';
const { exe, sizes } = JSON.parse($('game').textContent);

window.EK_SIA_TOKEN = '';
let landscape = null;
let started = false;

function note(text) {
  $('note').textContent = text;
}

function ready() {
  $('startBtn').disabled = false;
  $('startBtn').textContent = '시작';
}

async function signIn() {
  const [auth, { supabase }, presence] = await Promise.all([shared('auth.js'), shared('supabase.js'), shared('presence.js')]);
  const user = await auth.requireLogin();
  const keep = (session) => { window.EK_SIA_TOKEN = session?.access_token ?? ''; };
  supabase.auth.onAuthStateChange((_event, session) => keep(session));
  keep((await supabase.auth.getSession()).data.session);
  auth.onSignedOut(() => location.replace(auth.loginUrl()));
  void presence.enterGame('knights-lobby', user);
}

function loadEngine() {
  return new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = `${exe}.js`;
    s.onload = resolve;
    s.onerror = () => reject(new Error('engine'));
    document.head.append(s);
  });
}

async function start() {
  if (started) return;
  started = true;
  landscape?.enterLandscape(); // 터치 안에서 불러야 한다
  $('startBtn').disabled = true;
  $('startBtn').textContent = '받는 중…';
  $('bar').hidden = false;
  try {
    await loadEngine();
    const { Engine } = window;
    const missing = Engine.getMissingFeatures({ threads: false });
    if (missing.length) {
      note('이 브라우저에서는 열 수 없어요. 크롬이나 사파리를 최신으로 올려 주세요.');
      $('startBtn').textContent = '열 수 없어요';
      return;
    }
    const engine = new Engine({
      args: [], canvas: $('canvas'), canvasResizePolicy: 2, executable: exe, mainPack: `${exe}.pck`,
      experimentalVK: true, focusCanvas: true, gdextensionLibs: [], fileSizes: sizes,
    });
    await engine.startGame({
      onProgress: (now, total) => {
        const ratio = total > 0 ? Math.min(1, now / total) : 0;
        $('fill').style.width = `${Math.round(ratio * 100)}%`;
        $('startBtn').textContent = ratio >= 1 ? '여는 중…' : `받는 중 ${Math.round(ratio * 100)}%`;
      },
    });
    $('cover').hidden = true;
    $('canvas').focus();
  } catch (e) {
    console.error(e);
    fail('게임을 불러오지 못했어요. 인터넷을 확인하고 다시 해 주세요.');
  }
}

/** 엔진은 한 페이지에서 두 번 켤 수 없다 → 다시 하기는 새로고침 */
function fail(text) {
  $('cover').hidden = false;
  $('bar').hidden = true;
  note(text);
  $('startBtn').disabled = false;
  $('startBtn').textContent = '다시 불러오기';
  $('startBtn').onclick = () => location.reload();
}

$('startBtn').onclick = start;
// 휴대폰이 뒤에 있던 탭의 그래픽을 거둬 가면 게임이 되살리지 못한다
$('canvas').addEventListener('webglcontextlost', () => fail('화면이 꺼졌어요. 저장된 곳부터 다시 이어서 할 수 있어요.'));
document.addEventListener('contextmenu', (e) => e.preventDefault());

try {
  landscape = await shared('orientation.js');
  landscape.mountLandscape();
} catch {
  /* 안내가 없어도 게임은 된다 */
}
try {
  if (!local) await signIn();
  ready();
} catch (e) {
  console.error(e);
  fail('로그인을 확인하지 못했어요. 인터넷을 확인하고 다시 해 주세요.');
}
