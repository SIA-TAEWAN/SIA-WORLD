// 게임 소식 팝업: 운영자 페이지(엘리멘탈 나이츠 운영자 페이지의 '해피월드')가 올린 그림을 첫 화면에 한 장씩 띄운다.
// 서버: game_news_list(game) → 지금 기간 안인 그 게임 소식 다음 'all' 소식, 각각 최신순 최대 20개 [{ id, path }].
//       숨김 · 닫음을 거른 뒤 앞에서 3장만 보인다
//       (20261218014428_admin_ops.sql). 그림은 Storage 공개 버킷 game-news 의 공개 주소.
// 로비는 로그인 뒤 showGameNews('lobby'), 게임은 shared/auth.js 의 requireLogin() 이 성공한 뒤 그 게임 id 로 부른다.
// 제목 · 글 없이 그림만. '일주일간 보지 않기' = 그 소식 id 를 7일 숨김 (새 소식은 id 가 달라 바로 보인다),
// '닫기' = 이 탭에서는 다시 띄우지 않는다 (카지노 방 ↔ 테이블처럼 페이지를 오가도 또 뜨지 않게).
// 숨김 · 닫음 기록은 계정마다 따로 둔다 (같은 기기의 다른 계정에 영향이 없게).
// 실패는 모두 조용히: 소식을 못 읽거나 그림이 깨지면 그 장은 건너뛰고, 게임 진행을 막지 않는다.
import { supabase, SUPABASE_URL } from './supabase.js';

const BUCKET = 'game-news';
const HIDE_KEY = 'sia:news-hide:'; // + 사용자 id. localStorage { [소식 id]: 숨김이 끝나는 시각(ms) }
const SEEN_KEY = 'sia:news-seen:'; // + 사용자 id. sessionStorage [소식 id] — 이 탭에서 이미 닫은 것
const WEEK = 7 * 24 * 60 * 60 * 1000;
const MAX = 3;
/** 게임 화면에서는 이 시간 안에 그림이 준비될 때만 띄운다 (그 뒤면 이미 놀고 있을 수 있다) */
const GAME_DEADLINE_MS = 6000;
/** 화면에 맞춘 그림 폭이 이보다 가늘면 줄이는 대신 그림 칸 안에서 위아래로 밀게 한다 (px) */
const SCROLL_BELOW = 260;

let running = false;

/** 그 소식 그림의 공개 주소 */
export function newsImageUrl(path) {
  return `${SUPABASE_URL}/storage/v1/object/public/${BUCKET}/${encodeURIComponent(path)}`;
}

function readJson(store, key, fallback) {
  try {
    const v = JSON.parse(store.getItem(key) ?? 'null');
    return v ?? fallback;
  } catch {
    return fallback;
  }
}
function writeJson(store, key, value) {
  try { store.setItem(key, JSON.stringify(value)); } catch { /* 저장 못 해도 계속 */ }
}
/** 숨김 목록 (끝난 것은 지운다) */
function hiddenMap(uid) {
  const raw = readJson(localStorage, HIDE_KEY + uid, {});
  const now = Date.now();
  const out = {};
  for (const [id, until] of Object.entries(raw && typeof raw === 'object' ? raw : {})) {
    if (Number(until) > now) out[id] = Number(until);
  }
  return out;
}
function hideForWeek(uid, id) {
  const m = hiddenMap(uid);
  m[id] = Date.now() + WEEK;
  writeJson(localStorage, HIDE_KEY + uid, m);
}
function seenList(uid) {
  const v = readJson(sessionStorage, SEEN_KEY + uid, []);
  return Array.isArray(v) ? v : [];
}
function markSeen(uid, id) {
  const v = seenList(uid);
  if (!v.includes(id)) writeJson(sessionStorage, SEEN_KEY + uid, [...v, id].slice(-30));
}

/** 로컬 시험(?local=1) 페이지에서는 아무것도 하지 않는다 (서버 없음) */
function isLocalMode() {
  try {
    return new URLSearchParams(location.search).get('local') === '1';
  } catch {
    return false;
  }
}

/** 그림 하나 미리 받기 (못 받으면 null, 너무 오래 걸려도 null) */
function loadImage(src, ms = 10000) {
  return new Promise((resolve) => {
    const img = new Image();
    img.decoding = 'async';
    let done = false;
    const finish = (v) => { if (!done) { done = true; clearTimeout(t); resolve(v); } };
    const t = setTimeout(() => finish(null), ms);
    img.onload = () => finish(img.naturalWidth > 0 ? img : null);
    img.onerror = () => finish(null);
    img.src = src;
  });
}

const CSS = `
.sia-news-dim {
  position: fixed; inset: 0; z-index: 8800;
  display: flex; align-items: center; justify-content: center;
  padding: max(12px, env(safe-area-inset-top)) max(12px, env(safe-area-inset-right)) max(12px, env(safe-area-inset-bottom)) max(12px, env(safe-area-inset-left));
  background: var(--dim, rgba(42, 26, 16, 0.55));
  font: 18px var(--font, 'Jua', 'Apple SD Gothic Neo', 'Malgun Gothic', system-ui, sans-serif);
  color: var(--ink, #2a1a10);
  -webkit-tap-highlight-color: transparent;
  animation: sia-news-in 180ms ease-out;
}
.sia-news-box {
  display: flex; flex-direction: column; align-items: center; gap: 10px;
  max-width: 100%; max-height: 100%;
  min-width: min(324px, 100%); /* 좁은 그림(작은 그림 · 아주 긴 그림)에도 두 단추가 같은 폭이 되는 너비 */
  padding: 10px;
  background: var(--panel, #fff8e8);
  border: 4px solid var(--outline, #2a1a10);
  border-radius: 28px;
  box-shadow: 0 8px 0 var(--outline, #2a1a10);
  margin-bottom: 8px;
}
.sia-news-pic {
  position: relative; display: block; min-height: 0;
  border: 3px solid var(--outline, #2a1a10);
  border-radius: 18px;
  overflow: hidden;
  background: var(--white, #fff);
}
.sia-news-pic img {
  display: block;
  /* 비율을 지키며 화면에 맞춘다: 가로는 화면 폭, 세로는 화면 높이에서 버튼 줄 · 여백을 뺀 만큼 */
  max-width: min(calc(100vw - 24px - 26px), 720px);
  max-height: calc(100vh - 24px - 34px - 8px - 10px - 52px);
  max-height: calc(100dvh - 24px - 34px - 8px - 10px - 52px);
  width: auto; height: auto;
}
/* 화면에 맞추면 글자를 못 읽을 만큼 가늘어지는 그림 (가로 화면의 세로 포스터 · 아주 긴 그림): 폭을 살리고 그림 칸 안에서 위아래로 민다 (showOne 의 fit) */
.sia-news-pic.scroll {
  overflow-y: auto; -webkit-overflow-scrolling: touch; overscroll-behavior: contain;
  max-height: calc(100vh - 24px - 34px - 8px - 10px - 52px);
  max-height: calc(100dvh - 24px - 34px - 8px - 10px - 52px);
}
/* 미는 그림은 휴대폰 세로 화면만한 폭까지만 (가로 화면에서 화면 폭 가득 키우면 포스터 머리만 크게 보인다) */
.sia-news-pic.scroll img { max-height: none; max-width: min(calc(100vw - 24px - 26px), 400px); }
.sia-news-count {
  position: absolute; top: 8px; right: 8px;
  padding: 2px 10px; border-radius: 999px;
  background: var(--outline, #2a1a10); color: var(--white, #fff);
  border: 2px solid var(--white, #fff);
  font-size: 14px; line-height: 20px;
}
.sia-news-btns { display: flex; gap: 10px; width: 100%; justify-content: center; }
.sia-news-btns button {
  flex: 1 1 0; max-width: 220px; min-height: 44px; padding: 6px 10px;
  font: inherit; font-size: 16px; white-space: nowrap; color: var(--ink, #2a1a10);
  border: 3px solid var(--outline, #2a1a10); border-radius: 16px;
  background: var(--white, #fff);
  box-shadow: 0 4px 0 var(--outline, #2a1a10);
  cursor: pointer; touch-action: manipulation;
  transition: transform var(--press-ms, 80ms), box-shadow var(--press-ms, 80ms);
}
.sia-news-btns button.main { background: linear-gradient(var(--primary-light, #ffe066), var(--primary-deep, #f0a500)); }
.sia-news-btns button:active { transform: translateY(3px); box-shadow: 0 1px 0 var(--outline, #2a1a10); }
.sia-news-btns button:focus-visible { outline: 3px solid var(--sky-deep, #1f6fd1); outline-offset: 2px; }
@keyframes sia-news-in { from { opacity: 0; } to { opacity: 1; } }
@media (prefers-reduced-motion: reduce) { .sia-news-dim { animation: none; } }
`;

function ensureStyle() {
  if (document.getElementById('sia-news-css')) return;
  const s = document.createElement('style');
  s.id = 'sia-news-css';
  s.textContent = CSS;
  document.head.append(s);
}

/** 한 장 보여 주고 닫히면 끝난다. 'hide' | 'close' */
function showOne(img, index, total) {
  return new Promise((resolve) => {
    ensureStyle();
    const dim = document.createElement('div');
    dim.className = 'sia-news-dim';
    dim.setAttribute('data-nobrand', '');
    const box = document.createElement('div');
    box.className = 'sia-news-box';
    box.setAttribute('role', 'dialog');
    box.setAttribute('aria-modal', 'true');
    box.setAttribute('aria-label', '소식');
    const pic = document.createElement('div');
    pic.className = 'sia-news-pic';
    img.alt = '소식';
    img.draggable = false;
    pic.append(img);
    if (total > 1) {
      const n = document.createElement('span');
      n.className = 'sia-news-count';
      n.textContent = `${index + 1}/${total}`;
      pic.append(n);
    }
    const btns = document.createElement('div');
    btns.className = 'sia-news-btns';
    const hide = document.createElement('button');
    hide.type = 'button';
    hide.textContent = '일주일간 보지 않기';
    const close = document.createElement('button');
    close.type = 'button';
    close.className = 'main';
    close.textContent = '닫기';
    btns.append(hide, close);
    box.append(pic, btns);
    dim.append(box);
    // 팝업 안의 터치 · 키가 아래 게임으로 새지 않게
    const stop = (e) => e.stopPropagation();
    for (const t of ['pointerdown', 'pointerup', 'touchstart', 'touchend', 'mousedown', 'mouseup', 'click', 'wheel']) dim.addEventListener(t, stop);
    // 화면에 맞춘 폭이 SCROLL_BELOW 보다 가늘어지면(원래는 그보다 넓은 그림) 줄이지 않고 그림 칸 안에서 민다. 화면을 돌리면 다시 본다
    const fit = () => {
      const availW = Math.min(window.innerWidth - 50, 720);
      const availH = window.innerHeight - 128;
      const scale = Math.min(availW / img.naturalWidth, availH / img.naturalHeight, 1);
      pic.classList.toggle('scroll', img.naturalWidth * scale < SCROLL_BELOW && Math.min(img.naturalWidth, availW) >= SCROLL_BELOW);
    };
    fit();
    window.addEventListener('resize', fit);
    const done = (how) => {
      window.removeEventListener('resize', fit);
      dim.remove();
      resolve(how);
    };
    // 키는 팝업 안(초점이 있는 단추)에서 난 것만 받는다: Esc 로 닫고, 그 키가 아래 게임으로 올라가지 않게만 막는다
    dim.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.key === 'Escape') { e.preventDefault(); done('close'); }
    });
    hide.addEventListener('click', () => done('hide'));
    close.addEventListener('click', () => done('close'));
    dim.addEventListener('click', (e) => { if (e.target === dim) done('close'); });
    document.body.append(dim);
    // 키보드로 바로 닫을 수 있게 초점은 옮기되, 터치 화면에 초점 테두리는 그리지 않는다
    close.focus(/** @type {FocusOptions} */ ({ preventScroll: true, focusVisible: false }));
  });
}

/**
 * 그 게임('lobby' 또는 게임 id)의 소식을 한 장씩 띄운다. 다 닫히면 끝나는 Promise (실패해도 resolve).
 * opts.firstScreen: 게임 화면이면 true — 부른 뒤 사용자가 먼저 화면을 누르거나 키를 눌렀으면(이미 놀기 시작),
 *   또는 GAME_DEADLINE_MS 안에 그림이 준비되지 않으면 띄우지 않는다.
 * opts.userId: 숨김 · 닫음 기록을 둘 계정 (없으면 지금 세션의 사람).
 * opts.list: 시험용 — 서버 대신 이 목록 [{ id, path, src? }] 을 쓴다.
 */
export async function showGameNews(gameId, opts = {}) {
  if (running || typeof document === 'undefined') return;
  if (!gameId || gameId === 'knights' || (isLocalMode() && !opts.list)) return; // 엘리멘탈 나이츠는 자기 소식 창이 있다
  running = true;
  const started = Date.now();
  let touched = false;
  const onTouch = () => { touched = true; };
  if (opts.firstScreen) {
    window.addEventListener('pointerdown', onTouch, true);
    window.addEventListener('keydown', onTouch, true);
  }
  const stopWatch = () => {
    window.removeEventListener('pointerdown', onTouch, true);
    window.removeEventListener('keydown', onTouch, true);
  };
  try {
    let list = opts.list;
    if (!list) {
      const { data, error } = await supabase.rpc('game_news_list', { p_game: gameId });
      if (error || !Array.isArray(data)) return;
      list = data;
    }
    const uid = opts.userId ?? (await supabase.auth.getSession().then(({ data }) => data.session?.user?.id ?? '', () => ''));
    const hidden = hiddenMap(uid);
    const seen = seenList(uid);
    const todo = list
      .filter((n) => n && typeof n.id === 'string' && typeof n.path === 'string' && !hidden[n.id] && !seen.includes(n.id))
      .slice(0, MAX);
    if (!todo.length) return;
    // 그림을 모두 미리 받는다 (깨진 장은 건너뛴다)
    const imgs = await Promise.all(todo.map((n) => loadImage(n.src ?? newsImageUrl(n.path))));
    const ready = todo.map((n, i) => ({ n, img: imgs[i] })).filter((x) => x.img);
    if (!ready.length) return;
    if (opts.firstScreen && (touched || Date.now() - started > GAME_DEADLINE_MS)) return;
    stopWatch();
    for (let i = 0; i < ready.length; i++) {
      const how = await showOne(ready[i].img, i, ready.length);
      if (how === 'hide') hideForWeek(uid, ready[i].n.id);
      markSeen(uid, ready[i].n.id);
    }
  } catch {
    /* 소식은 덤: 무슨 일이 있어도 조용히 */
  } finally {
    stopWatch();
    running = false;
  }
}
