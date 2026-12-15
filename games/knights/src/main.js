// 엘리멘탈 나이츠 브라우저판을 여는 페이지. 게임은 Godot 웹 빌드(assets/knights-<해시>.*)이고, 여기서 하는 일은
//  - HAPPY WORLD 로그인 확인 (닫힌 게임 · 다른 기기 로그인 포함)
//  - 게임이 읽는 window.EK_SIA_TOKEN 을 늘 새것으로: 게임 서버(sia-login)가 이 토큰으로 누구인지 확인한다
//  - 처음 실행할 때 다운로드 창: 게임 파일을 이 기기에 받아 두고 (download.js), 다음부터는 바로 시작한다. 이 페이지에 들어와 '다운로드'를 눌러야만 받는다
//  - 가로 화면 · 접속 인원
// '?local=1' (localhost 에서만): 로그인 없이 게임 화면만 띄운다 (E2E)
const root = new URL('../../', location.href);
const shared = (f) => import(new URL(`shared/${f}`, root).href);
const $ = (id) => document.getElementById(id);
const local = /^(localhost|127\.0\.0\.1)$/.test(location.hostname) && new URLSearchParams(location.search).get('local') === '1';
const { exe, sizes, wire } = JSON.parse($('game').textContent);
const { createStore } = await import($('dlJs').href);
const store = createStore(['wasm', 'pck'].map((k) => ({ url: new URL(`${exe}.${k}`, location.href).href, size: sizes[`${exe}.${k}`], wire: wire[k],
  type: k === 'wasm' ? 'application/wasm' : 'application/octet-stream' })));
const MB = 1e6;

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

/** 처음이면(또는 게임이 새로 바뀌었으면) 다운로드 창, 이미 받아 두었으면 바로 '시작' */
async function offer() {
  if (await store.has()) {
    note('받아 둔 게임으로 바로 시작해요.');
    ready();
    return;
  }
  $('startBtn').hidden = true;
  $('dlText').textContent = `게임을 하려면 파일을 한 번 받아야 해요 (약 ${Math.round(store.total / MB)}MB). 와이파이에서 받는 것이 좋아요.`;
  $('dl').hidden = false;
  $('dlBtn').onclick = download;
  $('dlBtn').focus();
}

async function download() {
  $('dlBtn').hidden = true;
  $('dlText').textContent = '받는 중이에요. 이 화면을 켜 두세요.';
  const show = (got) => {
    const pct = Math.min(100, Math.floor((got / store.total) * 100));
    $('dlFill').style.width = `${pct}%`;
    $('dlBar').setAttribute('aria-valuenow', String(pct));
    $('dlNum').textContent = `${pct}% · ${Math.round(got / MB)} / ${Math.round(store.total / MB)}MB`;
  };
  show(0);
  try {
    await store.download(show);
  } catch (e) {
    console.warn('다운로드', e);
    $('dlText').textContent = '받다가 끊겼어요. 인터넷을 확인하고 다시 눌러 주세요.';
    $('dlBtn').textContent = '다시 받기';
    $('dlBtn').hidden = false;
    return;
  }
  // 소리와 가로 화면은 손으로 눌러야 켜진다 → 다 받은 뒤 한 번 누르고 시작
  $('dlText').textContent = '다 받았어요! 다음부터는 바로 시작할 수 있어요.';
  $('dlLater').hidden = true;
  $('dlGo').hidden = false;
  $('dlGo').onclick = start;
  $('dlGo').focus();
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
  $('dl').hidden = true;
  $('startBtn').hidden = false;
  $('startBtn').disabled = true;
  $('startBtn').textContent = '여는 중…';
  note('');
  try {
    await loadEngine();
    const { Engine } = window;
    const missing = Engine.getMissingFeatures({ threads: false });
    if (missing.length) {
      note('이 브라우저에서는 열 수 없어요. 크롬이나 사파리를 최신으로 올려 주세요.');
      $('startBtn').textContent = '열 수 없어요';
      return;
    }
    store.serve(); // 엔진이 받아 둔 파일을 읽게
    const engine = new Engine({
      args: [], canvas: $('canvas'), canvasResizePolicy: 2, executable: exe, mainPack: `${exe}.pck`,
      experimentalVK: true, focusCanvas: true, gdextensionLibs: [], fileSizes: sizes,
    });
    await engine.startGame({
      onProgress: (now, total) => {
        const ratio = total > 0 ? Math.min(1, now / total) : 0;
        $('startBtn').textContent = ratio >= 1 ? '여는 중…' : `여는 중 ${Math.round(ratio * 100)}%`;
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
  $('dl').hidden = true;
  $('startBtn').hidden = false;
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
  await offer();
} catch (e) {
  console.error(e);
  fail('로그인을 확인하지 못했어요. 인터넷을 확인하고 다시 해 주세요.');
}
