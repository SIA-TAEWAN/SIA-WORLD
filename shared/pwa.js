/**
 * HAPPY WORLD 앱(PWA) 공용 모듈 — 로비와 모든 게임 페이지가 실행 중에 불러온다 (빌드에 넣지 않는다).
 *  - 사이트 최상위의 sw.js 를 최상위 범위로 등록하고, 새 판본을 자주 확인한다
 *  - 새 판본이 준비되면 '새 버전이 있어요 · 새로고침' 띠를 띄운다 (눌러야만 새로고침. 게임 중에 저절로 바뀌지 않는다)
 *    로비는 아래쪽, 게임 페이지는 아래 조작(조이스틱·버튼)을 덮지 않게 위쪽에 작은 알약으로
 *  - 로비용: 앱 설치 버튼(안드로이드·PC 크롬) / 홈 화면에 추가 안내(아이폰·아이패드 사파리) 상태
 *
 * 게임 페이지: <script type="module" src="../../shared/pwa.js" vite-ignore></script>  (vite-ignore: Vite 가 묶지 않게)
 * 로컬 개발 서버(localhost)에서는 등록하지 않고, 예전에 ?pwa=1 로 등록해 둔 워커도 지운다 (개발 중 파일이 캐시에 남지 않게).
 * 확인하려면 주소에 ?pwa=1 (이 탭에서는 계속 켜진다)
 */

/** 사이트 최상위 (이 파일은 shared/ 에 있다) */
const ROOT = new URL('../', import.meta.url);

// ---------- 서비스 워커 등록 · 새 판본 확인 ----------

/*
 * 안드로이드: viewport-fit=cover 를 뺀다.
 * 크롬(특히 홈 화면에 설치한 앱)은 이 값이 있으면 화면을 아래 기본 버튼 줄(홈·뒤로) 밑까지 그리는데,
 * 그 줄의 높이를 env(safe-area-inset-bottom) 으로 알려 주지 않는 경우가 있어 아래쪽 버튼이 가려졌다.
 * 노치 대응이 필요한 아이폰은 그대로 둔다 (안드로이드에는 이 값이 필요 없다)
 */
if (/Android/i.test(navigator.userAgent)) {
  const vp = document.querySelector('meta[name="viewport"]');
  if (vp && /viewport-fit\s*=\s*cover/i.test(vp.content)) {
    vp.content = vp.content.replace(/\s*,?\s*viewport-fit\s*=\s*cover/i, '');
  }
}

const UPDATE_EVERY_MS = 30 * 60 * 1000;
const UPDATE_GAP_MS = 60 * 1000;

const isLocal = /^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname);

function swAllowed() {
  if (!('serviceWorker' in navigator) || !window.isSecureContext) return false;
  if (!isLocal) return true;
  try {
    if (new URLSearchParams(location.search).get('pwa') === '1') sessionStorage.setItem('sia-pwa-dev', '1');
    return sessionStorage.getItem('sia-pwa-dev') === '1';
  } catch {
    return false;
  }
}

/** 이 페이지를 처음 열 때 이미 서비스 워커가 맡고 있었는지 (처음 설치 때의 controllerchange 는 무시) */
const hadController = !!navigator.serviceWorker?.controller;
/** 사용자가 띠를 눌러 새 판본으로 넘어가는 중 */
let wantReload = false;
let reloading = false;
let reg = null;
let lastCheck = 0;

function reloadOnce() {
  if (reloading) return;
  reloading = true;
  location.reload();
}

function checkUpdate() {
  if (!reg) return;
  lastCheck = Date.now();
  reg.update().catch(() => {});
}

/** 설치가 끝나 기다리는 워커를 지켜본다 */
function watchInstalling(worker) {
  if (!worker) return;
  worker.addEventListener('statechange', () => {
    // 이미 켜진 워커가 있을 때만 '업데이트' (처음 설치는 그냥 켜진다).
    // controller 가 아니라 reg.active 로 본다: 첫 설치 직후의 페이지는 controller 가 없을 수 있다
    if (worker.state === 'installed' && reg?.active && reg.active !== worker) showUpdateBanner();
  });
}

/** localhost 에서 ?pwa=1 없이 열었다: 예전에 등록해 둔 워커와 그 캐시를 지운다 */
async function unregisterLocal() {
  try {
    const regs = await navigator.serviceWorker.getRegistrations();
    await Promise.all(regs.map((r) => r.unregister()));
    if (regs.length && 'caches' in window) {
      for (const key of await caches.keys()) if (key.startsWith('sia-')) await caches.delete(key);
    }
  } catch {
    /* 지우지 못해도 개발에는 지장이 없다 */
  }
}

async function register() {
  if (!swAllowed()) {
    if (isLocal && 'serviceWorker' in navigator && window.isSecureContext) await unregisterLocal();
    return;
  }
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (wantReload) return reloadOnce();
    // 다른 탭에서 새 판본으로 넘어갔다 → 이 탭은 예전 화면 그대로. 띠만 띄우고 누르면 새로고침
    if (hadController) showUpdateBanner();
  });
  try {
    reg = await navigator.serviceWorker.register(new URL('sw.js', ROOT).href, {
      scope: ROOT.href,
      updateViaCache: 'none',
    });
  } catch {
    return;
  }
  lastCheck = Date.now();
  if (reg.waiting && reg.active) showUpdateBanner();
  watchInstalling(reg.installing);
  reg.addEventListener('updatefound', () => watchInstalling(reg.installing));
  setInterval(checkUpdate, UPDATE_EVERY_MS);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && Date.now() - lastCheck > UPDATE_GAP_MS) checkUpdate();
  });
  window.addEventListener('online', checkUpdate);
}

/** 띠를 눌렀다: 기다리는 워커가 있으면 넘어가게 하고 새 워커가 맡으면 한 번 새로고침 */
function applyUpdate() {
  const waiting = reg?.waiting;
  if (!waiting) return reloadOnce();
  wantReload = true;
  waiting.postMessage({ type: 'SKIP_WAITING' });
  // controllerchange 가 오지 않아도 (다른 탭이 먼저 넘겼다 등) 잠시 뒤 새로고침
  setTimeout(reloadOnce, 3000);
}

// ---------- '새 버전이 있어요' 띠 (DESIGN.md: 크림 판 + 갈색 외곽선 + 아래 두께) ----------

let banner = null;

/** 로비(사이트 최상위 index.html · 해피월드 카지노 cards/)인지. 아니면 게임 페이지 → 띠를 위쪽 작은 알약으로 */
function isLobby() {
  const p = location.pathname;
  return [ROOT.pathname, `${ROOT.pathname}index.html`, `${ROOT.pathname}cards/`, `${ROOT.pathname}cards/index.html`].includes(p);
}

function showUpdateBanner() {
  if (banner || reloading) return;
  const host = document.createElement('div');
  host.id = 'sia-pwa-update';
  // 게임 화면의 스타일과 섞이지 않게 그림자 DOM 안에 그린다
  const root = host.attachShadow({ mode: 'open' });
  root.innerHTML = `
    <style>
      :host { all: initial; pointer-events: none; }
      .bar {
        position: fixed; left: 50%; bottom: calc(14px + env(safe-area-inset-bottom, 0px)); transform: translateX(-50%);
        z-index: 2147483000; display: flex; align-items: stretch; max-width: calc(100% - 32px); box-sizing: border-box;
        pointer-events: auto;
        font-family: var(--font, 'Jua', 'Apple SD Gothic Neo', 'Malgun Gothic', system-ui, sans-serif);
        background: var(--panel, #fff8e8); color: var(--ink, #2a1a10);
        border: 3px solid var(--outline, #2a1a10); border-radius: 16px; box-shadow: 0 4px 0 var(--outline, #2a1a10);
        overflow: hidden; animation: up .25s ease-out;
      }
      @keyframes up { from { transform: translate(-50%, 16px); opacity: 0; } to { transform: translateX(-50%); opacity: 1; } }
      @keyframes down { from { transform: translate(-50%, -16px); opacity: 0; } to { transform: translateX(-50%); opacity: 1; } }
      /* 좁은 화면: 오른쪽 아래 ⚙️ 단추(44px)에 닿지 않게 띠를 왼쪽으로 조금 옮긴다 (게임 페이지의 위쪽 알약은 그대로) */
      @media (max-width: 420px) { .bar:not(.game) { left: calc(50% - 26px); max-width: calc(100% - 88px); } }
      /* 게임 페이지: 아래 조작을 덮지 않게 위쪽(안전 영역 아래)에 작은 알약 */
      .bar.game {
        bottom: auto; top: calc(8px + env(safe-area-inset-top, 0px));
        border-width: var(--line-thin, 2px); border-radius: var(--radius-pill, 999px);
        box-shadow: 0 3px 0 var(--outline, #2a1a10); animation-name: down;
      }
      .bar.game .go { padding: 6px 10px 6px 14px; font-size: 14px; }
      .bar.game .x { padding: 0 12px 0 10px; font-size: 14px; }
      @media (prefers-reduced-motion: reduce) { .bar { animation: none; } }
      button { font: inherit; color: inherit; background: none; border: 0; margin: 0; cursor: pointer; -webkit-tap-highlight-color: transparent; }
      .go { padding: 10px 14px 10px 16px; font-size: 16px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
      .go b { font-weight: normal; color: var(--sky-deep, #1f6fd1); text-decoration: underline; }
      .x { padding: 0 14px; font-size: 16px; color: var(--ink-soft, #8a6a4a); border-left: 2px solid var(--line-soft, #e2d3b5); }
      .go:active, .x:active { background: var(--panel-strong, #fff4c2); }
      button:focus-visible { outline: 3px solid var(--sky-deep, #1f6fd1); outline-offset: -3px; }
    </style>
    <div class="bar${isLobby() ? '' : ' game'}" role="status">
      <button class="go" type="button">새 버전이 있어요 · <b>새로고침</b></button>
      <button class="x" type="button" aria-label="닫기">✕</button>
    </div>`;
  root.querySelector('.go').addEventListener('click', applyUpdate);
  root.querySelector('.x').addEventListener('click', () => {
    host.remove();
    banner = null;
  });
  banner = host;
  (document.body ?? document.documentElement).append(host);
}

// ---------- 앱 설치 (로비에서 쓴다) ----------

const IOS_HINT_KEY = 'sia-world-ios-install-hint-closed';
const installListeners = new Set();
/** 크롬이 준 설치 창 (beforeinstallprompt) */
let deferredPrompt = null;
let installed = false;

/** 홈 화면에 설치된 앱으로 열려 있는지 */
export function isStandalone() {
  try {
    if (window.matchMedia('(display-mode: standalone)').matches) return true;
    if (window.matchMedia('(display-mode: fullscreen)').matches) return true;
  } catch {
    /* 오래된 브라우저 */
  }
  return navigator.standalone === true;
}

const UA = navigator.userAgent;
/** 아이폰·아이패드 (아이패드OS 는 맥처럼 보이지만 터치가 된다) */
const isIOS = /iPhone|iPad|iPod/.test(UA) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
/** 아이폰·아이패드의 진짜 사파리 (크롬·파이어폭스·카카오톡 등 앱 안 브라우저는 뺀다) */
const isIOSSafari =
  isIOS &&
  /Safari\//.test(UA) &&
  !/CriOS|FxiOS|EdgiOS|OPiOS|OPT\/|YaBrowser|DuckDuckGo|KAKAOTALK|NAVER|DaumApps|Whale|Line\/|Instagram|FBAN|FBAV|FB_IAB|GSA\//i.test(UA);

/**
 * 메신저·SNS 앱 안의 브라우저 (여기서는 홈 화면 설치가 안 된다) → 'kakao' · 'other' · null
 * 카카오톡은 kakaotalk://web/openExternal 로 기본 브라우저(아이폰은 사파리)에서 바로 열 수 있다
 */
const IN_APP = /KAKAOTALK/i.test(UA)
  ? 'kakao'
  : /NAVER\(inapp|DaumApps|Line\/|Instagram|FBAN|FBAV|FB_IAB|everytimeApp|BAND\//i.test(UA)
    ? 'other'
    : null;

/** 지금 주소를 카카오톡 밖 기본 브라우저로 연다 (카카오톡 안에서만 의미가 있다) */
export function openInBrowser() {
  if (IN_APP !== 'kakao') return false;
  location.href = `kakaotalk://web/openExternal?url=${encodeURIComponent(location.href)}`;
  return true;
}

function iosHintClosed() {
  try {
    return localStorage.getItem(IOS_HINT_KEY) === '1';
  } catch {
    return false;
  }
}

/**
 * 지금 보여 줄 설치 안내: canInstall(설치 버튼) · iosHint(홈 화면에 추가 안내)
 * · inApp(앱 안 브라우저라 설치가 안 됨: 'kakao' 면 '브라우저로 열기' 버튼, 'other' 면 메뉴 안내) · ios(아이폰·아이패드)
 */
export function installState() {
  const standalone = isStandalone();
  return {
    standalone,
    canInstall: !standalone && !installed && !!deferredPrompt,
    iosHint: !standalone && isIOSSafari && !iosHintClosed(),
    inApp: standalone ? null : IN_APP,
    ios: isIOS,
    /** 진짜 사파리 (홈 화면에 추가할 수 있는 브라우저) — 가로본능 게임의 설치 안내(shared/orientation.js)가 쓴다 */
    iosSafari: isIOSSafari,
  };
}

function emitInstall() {
  const s = installState();
  for (const cb of installListeners) {
    try {
      cb(s);
    } catch {
      /* 화면 쪽 오류가 다른 구독을 막지 않게 */
    }
  }
}

/** 설치 안내 상태가 바뀔 때마다 부른다 (처음에도 한 번). 그만 들으려면 돌려준 함수를 부른다 */
export function onInstallChange(cb) {
  installListeners.add(cb);
  cb(installState());
  return () => installListeners.delete(cb);
}

/** 설치 창을 띄운다. 설치했으면 true */
export async function promptInstall() {
  const e = deferredPrompt;
  if (!e) return false;
  deferredPrompt = null;
  emitInstall();
  try {
    await e.prompt();
    const choice = await e.userChoice;
    return choice?.outcome === 'accepted';
  } catch {
    return false;
  }
}

/** 아이폰 '홈 화면에 추가하는 법' 안내를 닫고 다시 보이지 않게 */
export function dismissIosHint() {
  try {
    localStorage.setItem(IOS_HINT_KEY, '1');
  } catch {
    /* 저장 못 하면 이번에만 닫힌다 */
  }
  emitInstall();
}

window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault(); // 크롬 기본 띠 대신 로비의 '앱으로 설치' 버튼으로
  deferredPrompt = e;
  emitInstall();
});
window.addEventListener('appinstalled', () => {
  installed = true;
  deferredPrompt = null;
  emitInstall();
});
try {
  window.matchMedia('(display-mode: standalone)').addEventListener('change', emitInstall);
} catch {
  /* 오래된 브라우저 */
}

void register();
