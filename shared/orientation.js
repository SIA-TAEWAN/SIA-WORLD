/**
 * 가로본능 게임 공용: 가로 화면 처리. 게임 페이지가 실행 중에 불러온다 (빌드에 넣지 않는다 — pwa.js 와 같은 모듈을 함께 쓰려고).
 * 쓰는 게임: 시아탱크 · 시아산책 · 시아보글 · 시아대전 · 시아던전 · 시아요괴행 · 시아피구 · 시아공성전 (shared/games.js GROUPS 의 landscape).
 *
 *   const o = await import(new URL('shared/orientation.js', root).href);
 *   o.mountLandscape();                 // 한 줄: 세로로 들면 '가로로 돌려주세요' 안내 + 아이폰 홈 화면 추가 안내
 *   startBtn.onclick = () => { o.enterLandscape(); ... }   // 안드로이드: 전체 화면 + 가로 잠금 (터치 안에서 불러야 한다)
 *   o.exitLandscape();                  // 로비로 나갈 때: 잠금 · 전체 화면 풀기 (페이지를 떠날 때도 저절로)
 *
 *  - manifest 의 orientation 은 any 그대로 둔다 (로비·세로 게임은 세로로)
 *  - 화면을 CSS 로 90도 돌리지 않는다 (Phaser 터치 좌표가 꼬인다) — 세로면 안내 화면만 덮는다
 *  - 아이폰 사파리는 전체 화면 · 방향 잠금이 안 된다 → 안내 화면만. 홈 화면 앱이 아니면 주소창 때문에 좁으니 설치 안내를 한 번
 *  - 잠금 · 전체 화면은 실패해도 조용히 넘어간다 (게임은 그대로 진행)
 */
import { installState } from './pwa.js';

const UA = navigator.userAgent;
const isIOS = /iPhone|iPad|iPod/.test(UA) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
/** 손가락으로 쓰는 기기 (PC 창을 세로로 좁혔다고 안내를 띄우지 않게) */
const coarse = () => {
  try {
    return window.matchMedia('(pointer: coarse)').matches;
  } catch {
    return 'ontouchstart' in window;
  }
};
/** 전체 화면 + 가로 잠금을 시도할 기기: 손가락 기기이고 아이폰·아이패드가 아니며 전체 화면을 지원 */
const canLock = () => coarse() && !isIOS && !!document.documentElement.requestFullscreen;

const HINT_KEY = 'sia-world-landscape-install-hint';

let mounted = false;
let when = () => true;
/** 온 곳이 이 사이트가 아닐 때 '뒤로가기' 가 갈 곳 (기본: 본 로비) */
let home = new URL('../', import.meta.url).href;
let overlay = null;
let hintEl = null;
let hintTimer = 0;
let raf = 0;

/** 지금 화면이 세로인가 (창 크기 기준 — 아이폰 사파리의 screen.orientation 이 늦게 바뀌는 경우가 있어서) */
export function isPortrait() {
  return window.innerHeight > window.innerWidth;
}

const STYLE = `
.sia-rotate {
  position: fixed; inset: 0; z-index: var(--sia-rotate-z, 9000);
  display: grid; place-items: center; padding: 16px;
  background: linear-gradient(var(--sky-top, #4aa8ff), var(--sky-mid, #9fd6ff) 55%, var(--sky-bottom, #ffe9b8));
  font-family: 'Jua', 'Apple SD Gothic Neo', 'Malgun Gothic', system-ui, sans-serif;
  color: var(--ink, #2a1a10);
  touch-action: none; -webkit-user-select: none; user-select: none;
}
.sia-rotate[hidden] { display: none; }
.sia-rotate .card {
  width: min(340px, 100%); box-sizing: border-box; text-align: center;
  background: #fff8e8; border: 4px solid #2a1a10; border-radius: 28px; box-shadow: 0 8px 0 #2a1a10;
  padding: 22px 20px 20px;
}
.sia-rotate .pic { position: relative; height: 128px; margin-bottom: 6px; }
.sia-rotate .pic img { height: 112px; width: auto; position: absolute; left: 50%; bottom: 0; transform: translateX(-74%); }
.sia-rotate .phone {
  position: absolute; left: 50%; bottom: 10px; margin-left: 8px;
  width: 44px; height: 76px; box-sizing: border-box;
  background: #fff; border: 4px solid #2a1a10; border-radius: 10px; box-shadow: 0 4px 0 #2a1a10;
  transform-origin: 50% 70%; animation: sia-rotate-turn 2.4s ease-in-out infinite;
}
.sia-rotate .phone::before {
  content: ''; position: absolute; left: 4px; right: 4px; top: 6px; bottom: 12px; border-radius: 4px;
  background: linear-gradient(#4aa8ff, #9fd6ff);
}
.sia-rotate .phone::after {
  content: ''; position: absolute; left: 50%; bottom: 3px; width: 8px; height: 4px; margin-left: -4px;
  border-radius: 2px; background: #2a1a10;
}
@keyframes sia-rotate-turn {
  0%, 25% { transform: rotate(0deg); }
  55%, 85% { transform: rotate(-90deg); }
  100% { transform: rotate(0deg); }
}
@media (prefers-reduced-motion: reduce) { .sia-rotate .phone { animation: none; transform: rotate(-90deg); } }
.sia-rotate h2 {
  margin: 0; font-weight: normal; font-size: 22px; line-height: 1.3;
}
.sia-rotate p { margin: 8px 0 0; font-size: 14px; line-height: 1.45; color: #8a6a4a; }
.sia-rotate button {
  margin-top: 16px; width: 100%; font: inherit; font-size: 20px; color: #2a1a10; cursor: pointer;
  padding: 10px 16px; border: 3px solid #2a1a10; border-radius: 16px; box-shadow: 0 5px 0 #2a1a10;
  background: linear-gradient(#ffe066, #f0a500);
}
.sia-rotate button:active { transform: translateY(3px); box-shadow: 0 2px 0 #2a1a10; }
.sia-rotate button[hidden] { display: none; }
.sia-rotate button.back { margin-top: 12px; font-size: 18px; background: #fff; box-shadow: 0 4px 0 #2a1a10; }
.sia-rotate button.back:active { box-shadow: 0 1px 0 #2a1a10; }
.sia-rotate button:focus-visible { outline: 3px solid var(--sky-deep, #1f6fd1); outline-offset: 2px; }
.sia-land-hint {
  position: fixed; z-index: var(--sia-rotate-z, 9000);
  top: calc(8px + env(safe-area-inset-top)); left: 50%; transform: translateX(-50%);
  width: max-content; max-width: min(520px, calc(100vw - 32px - env(safe-area-inset-left) - env(safe-area-inset-right)));
  display: flex; align-items: center; gap: 10px; box-sizing: border-box;
  padding: 8px 10px 8px 14px; background: #fff8e8; color: #2a1a10;
  border: 3px solid #2a1a10; border-radius: 16px; box-shadow: 0 4px 0 #2a1a10;
  font-family: 'Jua', 'Apple SD Gothic Neo', 'Malgun Gothic', system-ui, sans-serif;
  animation: sia-land-hint-in 0.25s ease-out;
}
.sia-land-hint[hidden] { display: none; }
.sia-land-hint .ic { font-size: 22px; line-height: 1; }
.sia-land-hint b { display: block; font-weight: normal; font-size: 15px; }
.sia-land-hint small { display: block; font-size: 12px; color: #8a6a4a; margin-top: 1px; }
.sia-land-hint .x {
  flex: none; width: 32px; height: 32px; padding: 0; font: inherit; font-size: 16px; color: #2a1a10; cursor: pointer;
  background: #fff; border: 2px solid #2a1a10; border-radius: 10px; box-shadow: 0 2px 0 #2a1a10;
  position: relative;
}
/* 보이는 ✕ 는 32px 그대로, 누르는 자리만 44px (안내 카드의 오른쪽 여백 · 위아래까지) */
.sia-land-hint .x::after { content: ''; position: absolute; inset: -8px; }
@keyframes sia-land-hint-in { from { opacity: 0; transform: translate(-50%, -8px); } }
`;

function build(zIndex) {
  const style = document.createElement('style');
  style.textContent = STYLE;
  document.head.append(style);
  const pic = new URL('images/zodiac/full/tiger.webp', import.meta.url).href;
  overlay = document.createElement('div');
  overlay.className = 'sia-rotate';
  overlay.hidden = true;
  overlay.setAttribute('role', 'dialog');
  overlay.setAttribute('aria-live', 'polite');
  overlay.style.setProperty('--sia-rotate-z', String(zIndex));
  overlay.innerHTML = `<div class="card">
      <div class="pic"><img src="${pic}" alt="" /><i class="phone"></i></div>
      <h2>📱 휴대폰을 가로로 돌려주세요</h2>
      <p>이 게임은 가로 화면으로 즐겨요.<br/>화면 회전 잠금이 켜져 있으면 꺼 주세요.</p>
      <button type="button" class="go" hidden>가로로 보기 ▶</button>
      <button type="button" class="back">← 뒤로가기</button>
    </div>`;
  const img = overlay.querySelector('img');
  img.addEventListener('error', () => img.remove());
  // 안드로이드: 이 버튼 터치 안에서 전체 화면 + 가로 잠금 (회전 잠금이 켜져 있어도 가로가 된다)
  overlay.querySelector('.go').addEventListener('click', () => enterLandscape());
  overlay.querySelector('.back').addEventListener('click', goBack);
  // 안내 화면 뒤의 게임은 눌리지 않게
  for (const ev of ['pointerdown', 'touchstart', 'mousedown', 'wheel']) overlay.addEventListener(ev, (e) => e.stopPropagation(), { passive: true });
  document.body.append(overlay);
  hintEl = document.createElement('div');
  hintEl.className = 'sia-land-hint';
  hintEl.hidden = true;
  hintEl.style.setProperty('--sia-rotate-z', String(zIndex));
  hintEl.innerHTML = `<span class="ic">📲</span><span><b>홈 화면에 추가하면 더 넓게 즐길 수 있어요</b>
      <small>사파리 공유 버튼 → '홈 화면에 추가' (주소창이 없어져요)</small></span>
      <button type="button" class="x" aria-label="안내 닫기">✕</button>`;
  hintEl.querySelector('.x').addEventListener('click', closeHint);
  document.body.append(hintEl);
}

/** 안내 화면의 '뒤로가기': 로비에서 왔으면 그 화면(묶음 목록)으로, 주소로 바로 들어왔으면 로비로 (home 을 받았으면 그곳으로) */
function goBack() {
  exitLandscape();
  let fromSite = false;
  try {
    fromSite = !!document.referrer && new URL(document.referrer).origin === location.origin;
  } catch {
    fromSite = false;
  }
  // 온 곳이 이 사이트면 한 칸 뒤로 (로비의 묶음 목록). 게임이 주소 기록을 넣어 둔 중이면(경기 중 등) 그 게임의 뒤로가기가 된다.
  // 예전엔 1.5초 뒤 로비로 다시 보냈는데, 느린 망 · 뒤로 캐시 복원 · 경기 중 멈춤 창에서 엉뚱하게 로비 첫 화면으로 밀어내 뺐다
  if (fromSite && history.length > 1) history.back();
  else location.href = home;
}

function hintSeen() {
  try {
    return localStorage.getItem(HINT_KEY) === '1';
  } catch {
    return false;
  }
}

function closeHint() {
  clearTimeout(hintTimer);
  if (hintEl) hintEl.hidden = true;
}

/** 아이폰 사파리(홈 화면 앱이 아님)를 가로로 들었을 때 한 번만 */
function maybeHint() {
  if (!hintEl || !hintEl.hidden || hintSeen()) return;
  let s;
  try {
    s = installState();
  } catch {
    return;
  }
  if (!s.ios || s.standalone || !s.iosSafari) return;
  try {
    localStorage.setItem(HINT_KEY, '1');
  } catch {
    /* 저장이 안 되면 이번 페이지에서만 한 번 */
  }
  hintEl.hidden = false;
  hintTimer = setTimeout(closeHint, 9000);
}

function update() {
  raf = 0;
  if (!overlay) return;
  let active = false;
  try {
    active = !!when();
  } catch {
    active = false;
  }
  const show = active && coarse() && isPortrait();
  overlay.hidden = !show;
  overlay.querySelector('.go').hidden = !canLock();
  if (show) closeHint();
  else if (active && coarse() && !isPortrait()) maybeHint();
}

/** 화면 상태가 바뀔 수 있는 때마다 (돌리기 · 창 크기 · 다른 앱에서 돌아오기 · 전체 화면 풀림) 안내를 다시 맞춘다 */
export function refreshLandscape() {
  if (!mounted || raf) return;
  raf = requestAnimationFrame(update);
}

/**
 * 가로 안내를 붙인다 (한 번만, 다시 부르면 when 만 바꾼다).
 * when: 안내를 보일 때만 true (기본: 언제나). zIndex: 안내 화면 층 (기본 9000).
 * home: '뒤로가기' 가 갈 곳 (기본 본 로비. 고스톱은 카드 페이지)
 * @param {{ when?: () => boolean, zIndex?: number, home?: string }} [o]
 */
export function mountLandscape({ when: w, zIndex = 9000, home: h = '' } = {}) {
  if (h) home = h;
  if (w) when = w;
  if (mounted) return refreshLandscape();
  mounted = true;
  const go = () => {
    build(zIndex);
    update();
    const re = () => refreshLandscape();
    window.addEventListener('resize', re);
    window.addEventListener('orientationchange', re);
    try {
      screen.orientation?.addEventListener('change', re);
    } catch {
      /* 오래된 브라우저 */
    }
    document.addEventListener('fullscreenchange', re);
    document.addEventListener('webkitfullscreenchange', re);
    // 다른 앱에 갔다 오면 (안드로이드는 전체 화면 · 잠금이 풀려 있을 수 있다) 지금 방향으로 다시
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden) {
        re();
        // 돌아온 직후 창 크기가 늦게 바뀌는 기기가 있어서 한 번 더
        setTimeout(re, 400);
      }
    });
    // 페이지를 떠날 때 (로비로) 잠금 · 전체 화면을 푼다
    window.addEventListener('pagehide', () => exitLandscape());
  };
  if (document.body) go();
  else document.addEventListener('DOMContentLoaded', go, { once: true });
}

/**
 * 안드로이드: 전체 화면 → 가로 잠금. 버튼 터치 처리 안에서 바로 불러야 한다 (await 뒤에 부르면 브라우저가 막는다).
 * 아이폰 · PC 는 아무것도 하지 않는다. 실패해도 예외를 던지지 않는다.
 */
export function enterLandscape() {
  if (!canLock()) return;
  const lock = () => {
    try {
      const p = screen.orientation?.lock?.('landscape');
      if (p && typeof p.catch === 'function') p.catch(() => undefined).finally(refreshLandscape);
    } catch {
      /* 잠금 미지원 */
    }
  };
  try {
    if (document.fullscreenElement) {
      lock();
      return;
    }
    const p = document.documentElement.requestFullscreen({ navigationUI: 'hide' });
    if (p && typeof p.then === 'function') p.then(lock, () => undefined);
    else lock();
  } catch {
    /* 전체 화면 미지원: 손으로 돌리면 된다 */
  }
}

/** 가로 잠금 · 전체 화면을 푼다 (로비로 나갈 때). 실패해도 조용히 */
export function exitLandscape() {
  try {
    screen.orientation?.unlock?.();
  } catch {
    /* 잠그지 않았으면 오류 — 무시 */
  }
  try {
    if (document.fullscreenElement && document.exitFullscreen) document.exitFullscreen().catch(() => undefined);
  } catch {
    /* 무시 */
  }
}
