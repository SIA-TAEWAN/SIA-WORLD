// HAPPY WORLD 프로필 · 칭호 표시.
//   openProfile(userId)        프로필 창: 닉네임 · 칭호 · 대표 캐릭터 · 기록 · 업적 · (내 것이면) 칭호 고르기 · 꾸미기 상점
//                              · (남의 것이면) 🚨 신고 (shared/support.js) · 🚫 차단 / 차단 풀기 (shared/blocks.js) — 둘 다 그때 받는다
//   mountLobbyProfile(...)     로비: 닉네임 알약에 칭호 · 꾸미기, 들어올 때 업적 확인 → '업적 달성!' 알림, 로비 배경 무늬
//   watchRankRows(table, meId) 랭킹 창: 줄이 그려질 때마다 화면에 나온 사람들의 칭호 · 꾸미기를 한 번에 받아(get_public_profiles) 붙이고,
//                              이름을 누르면 그 사람 프로필 (랭킹 RPC 는 그대로 — 줄의 data-uid, 없으면 닉네임으로 찾는다)
// 남의 닉네임 · 칭호 글자는 data-nobrand 아래 (shared/brand.js 가 '시아'를 내 닉네임으로 바꾸지 않게).
// 색은 shared/theme.css 값 그대로 적는다 (게임 화면의 랭킹 창에서도 열린다 — ranking-dialog.js 와 같은 까닭).
import { supabase } from './supabase.js';
import { VISIBLE_GAMES as GAMES, loadGameOpen } from './games.js'; // 숨긴 게임(hidden)의 기록 · 업적 칸은 내 프로필에도 없다
import { ALL_CHARACTER_IDS, fullUrl, faceUrl } from './characters.js';
import { ACHIEVEMENTS, RECORDS, titleOf, checkAchievements, setTitle, setProfileCharacter } from './achievements.js';
import { SLOTS, COSMETICS, nameParts, equipped, ensureCosmeticStyle, applyLobbyStyle, loadShop, buyCosmetic, equipCosmetic } from './shop.js';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** 차단 안내가 뜬 뒤 이만큼 지나야 '한 번 더' 를 확인으로 친다 (두 번 두드린 것이 안내 없이 차단이 되지 않게) */
const BLOCK_CONFIRM_MS = 500;
const fmt = (v) => Number(v ?? 0).toLocaleString('ko-KR');

// ---------- 공개 프로필 (칭호 · 꾸미기) 한 번에 받기 ----------
/** id → { id, nickname, title, character, style } (없는 사람은 null) */
const byId = new Map();
/** 닉네임 → 같은 것 */
const byNick = new Map();
let wantIds = new Set();
let wantNames = new Set();
let flushTimer = 0;
let waiters = [];
function remember(p) {
  if (!p || typeof p.id !== 'string') return;
  const v = { id: p.id, nickname: String(p.nickname ?? ''), title: p.title ?? null, character: p.character ?? null, style: p.style && typeof p.style === 'object' ? p.style : {} };
  byId.set(v.id, v);
  if (v.nickname) byNick.set(v.nickname, v);
}
async function flush() {
  flushTimer = 0;
  const ids = [...wantIds].slice(0, 200);
  const names = [...wantNames].slice(0, 200);
  wantIds = new Set([...wantIds].slice(200));
  wantNames = new Set([...wantNames].slice(200));
  const done = waiters;
  waiters = [];
  let ok = true;
  try {
    if (ids.length || names.length) {
      const { data, error } = await supabase.rpc('get_public_profiles', { p_ids: ids, p_names: names });
      if (error) throw error;
      (Array.isArray(data) ? data : []).forEach(remember);
      // 못 찾은 id 는 없는 사람으로 적어 둔다 (다시 묻지 않게)
      ids.forEach((id) => { if (!byId.has(id)) byId.set(id, null); });
      names.forEach((nm) => { if (!byNick.has(nm)) byNick.set(nm, null); });
    }
  } catch {
    ok = false; // 못 받으면 꾸미기 없이 (다음에 다시 묻는다)
  }
  if (wantIds.size || wantNames.size) flushTimer = window.setTimeout(flush, 0);
  done.forEach((f) => f(ok));
}
/** 아직 모르는 사람들을 받아 온다 (같은 순간의 요청은 하나로 묶는다). 못 받았으면 false 로 끝난다 */
export function loadPublicProfiles(ids = [], names = []) {
  for (const id of ids) if (UUID_RE.test(id) && !byId.has(id)) wantIds.add(id);
  for (const nm of names) if (nm && !byNick.has(nm)) wantNames.add(nm);
  if (!wantIds.size && !wantNames.size) return Promise.resolve(true);
  return /** @type {Promise<boolean>} */ (new Promise((res) => {
    waiters.push(res);
    if (!flushTimer) flushTimer = window.setTimeout(flush, 30);
  }));
}
/** 받아 둔 사람 (없으면 null) */
export const publicProfile = (id, nickname) => (id && byId.get(id)) || (nickname && byNick.get(nickname)) || null;
/** 내 칭호 · 꾸미기를 바꾼 뒤: 받아 둔 내 정보를 버린다 */
function forget(id) {
  const p = byId.get(id);
  byId.delete(id);
  if (p?.nickname) byNick.delete(p.nickname);
}

/** 프로필이 바뀌면(칭호 · 꾸미기 · 캐릭터) 알려 줄 곳 (로비 알약) */
const changeListeners = new Set();
const changed = (id) => { forget(id); changeListeners.forEach((f) => { try { f(); } catch { /* 무시 */ } }); };

// ---------- 공통 CSS ----------
const STYLE_ID = 'sia-profile-style';
const CSS = `
.sia-prof-dim { position: fixed; inset: 0; z-index: 1100; display: grid; place-items: center; box-sizing: border-box;
  grid-template: minmax(0, 1fr) / minmax(0, 1fr); background: rgba(42, 26, 16, 0.55);
  padding: calc(12px + env(safe-area-inset-top, 0px)) calc(12px + env(safe-area-inset-right, 0px)) calc(12px + env(safe-area-inset-bottom, 0px)) calc(12px + env(safe-area-inset-left, 0px));
  font-family: 'Jua', 'Apple SD Gothic Neo', 'Malgun Gothic', system-ui, sans-serif; overscroll-behavior: contain; }
.sia-prof { box-sizing: border-box; width: min(460px, 100%); max-height: 100%; min-height: 0; display: flex; flex-direction: column;
  background: #fff8e8; color: #2a1a10; border: 4px solid #2a1a10; border-radius: 28px; box-shadow: 0 8px 0 #2a1a10; padding: 14px; }
.sia-prof * { box-sizing: border-box; }
.sia-prof button { font: inherit; color: #2a1a10; cursor: pointer; }
.sia-prof .pf-head { position: relative; display: flex; align-items: center; gap: 12px; padding: 12px; border: 3px solid #2a1a10; border-radius: 20px; min-width: 0; }
/* 프로필 무늬(cos-card-*)를 달지 않았으면 하늘색 */
.sia-prof .pf-head:not([class*='cos-card-']) { background: #9fd6ff; }
.sia-prof .pf-char { flex: 0 0 auto; width: 84px; height: 96px; display: grid; place-items: end center; }
.sia-prof .pf-char img { max-width: 100%; max-height: 100%; object-fit: contain; filter: drop-shadow(0 3px 0 rgba(42, 26, 16, .25)); }
.sia-prof .pf-id { flex: 1; min-width: 0; display: flex; flex-direction: column; align-items: flex-start; gap: 4px; }
.sia-prof .pf-id .sia-title { font-size: 13px; padding: 1px 10px; }
.sia-prof .pf-name { max-width: 100%; display: flex; align-items: baseline; min-width: 0; font-size: 24px; line-height: 1.15;
  background: #fff8e8; border: 3px solid #2a1a10; border-radius: 12px; padding: 2px 10px; }
.sia-prof .pf-name .sia-nick-line { display: flex; min-width: 0; max-width: 100%; }
.sia-prof .pf-name .sia-nick { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.sia-prof .pf-sub { font-size: 13px; color: #2a1a10; background: #fff8e8; border: 2px solid #2a1a10; border-radius: 999px; padding: 0 8px; max-width: 100%;
  overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.sia-prof .pf-acts { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 2px; }
.sia-prof .pf-acts button, .sia-prof .pf-small { font-size: 13px; background: #fff; border: 2px solid #2a1a10; border-radius: 12px; padding: 3px 9px;
  box-shadow: 0 2px 0 #2a1a10; white-space: nowrap; }
/* 남의 프로필의 신고 · 차단 단추: 손가락으로 누를 만하게 40px */
.sia-prof .pf-acts button.pf-safe { min-height: 40px; padding: 6px 12px; font-size: 14px; }
.sia-prof .pf-acts button.pf-safe[aria-busy='true'] { opacity: .55; }
.sia-prof .pf-tabs { display: flex; gap: 6px; margin: 10px 0 8px; }
.sia-prof .pf-tabs button { flex: 1; min-width: 0; font-size: 15px; background: #fff; border: 2px solid #2a1a10; border-radius: 12px; padding: 7px 4px; white-space: nowrap; }
.sia-prof .pf-tabs button.sel { background: #ffd34d; box-shadow: 0 3px 0 #2a1a10; }
.sia-prof .pf-body { flex: 1 1 auto; min-height: 120px; overflow-y: auto; -webkit-overflow-scrolling: touch; overscroll-behavior: contain;
  border-top: 2px dashed #e2d3b5; padding: 8px 2px 4px; }
.sia-prof .pf-close { flex: 0 0 auto; margin-top: 10px; font-size: 18px; background: #fff; border: 3px solid #2a1a10; border-radius: 16px; padding: 8px;
  box-shadow: 0 3px 0 #2a1a10; }
.sia-prof .pf-msg { text-align: center; color: #8a6a4a; font-size: 15px; padding: 16px 4px; }
.sia-prof .pf-msg.bad { color: #ff4d6d; }
.sia-prof .pf-tiles { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 6px; margin-bottom: 10px; }
@media (min-width: 480px) { .sia-prof .pf-tiles { grid-template-columns: repeat(4, minmax(0, 1fr)); } }
.sia-prof .pf-tile { background: #fff; border: 2px solid #2a1a10; border-radius: 12px; padding: 6px 8px; text-align: center; min-width: 0; }
.sia-prof .pf-tile small { display: block; font-size: 12px; color: #8a6a4a; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.sia-prof .pf-tile b { font-weight: normal; font-size: 18px; color: #f0a500; }
.sia-prof h4 { margin: 10px 2px 6px; font-size: 16px; font-weight: normal; }
.sia-prof .pf-games { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 6px; }
.sia-prof .pf-game { background: #fff; border: 2px solid #2a1a10; border-radius: 12px; padding: 6px 10px; min-width: 0; }
.sia-prof .pf-game > b { display: block; font-weight: normal; font-size: 15px; }
.sia-prof .pf-chips { display: flex; flex-wrap: wrap; gap: 4px; margin-top: 3px; }
.sia-prof .pf-chip { font-size: 13px; background: #fff4c2; border: 2px solid #e2d3b5; border-radius: 999px; padding: 0 8px; white-space: nowrap; }
.sia-prof .pf-chip em { font-style: normal; color: #f0a500; }
.sia-prof .pf-now { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; background: #fff4c2; border: 2px solid #2a1a10; border-radius: 12px;
  padding: 6px 10px; margin-bottom: 8px; font-size: 14px; }
.sia-prof .pf-now .sia-title { font-size: 13px; }
.sia-prof .pf-achs { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 6px; }
.sia-prof .pf-ach { display: grid; grid-template-columns: 38px minmax(0, 1fr) auto; align-items: center; gap: 8px; background: #fff;
  border: 2px solid #2a1a10; border-radius: 12px; padding: 6px 8px; }
.sia-prof .pf-ach.todo { border-color: #e2d3b5; }
.sia-prof .pf-ach.todo .ae { filter: grayscale(1); opacity: .5; }
.sia-prof .pf-ach .ae { width: 38px; height: 38px; display: grid; place-items: center; font-size: 22px; border-radius: 50%; border: 2px solid #2a1a10; background: #fff4c2; }
.sia-prof .pf-ach.todo .ae { border-color: #e2d3b5; background: #fff; }
.sia-prof .pf-ach .at { min-width: 0; }
.sia-prof .pf-ach .at b { display: block; font-weight: normal; font-size: 15px; overflow-wrap: anywhere; }
.sia-prof .pf-ach .at small { display: block; font-size: 12px; color: #8a6a4a; overflow-wrap: anywhere; word-break: keep-all; }
.sia-prof .pf-ach .bar { display: block; height: 8px; margin-top: 3px; background: #eee2c8; border-radius: 999px; overflow: hidden; }
.sia-prof .pf-ach .bar i { display: block; height: 100%; background: linear-gradient(90deg, #ffd34d, #f0a500); border-radius: 999px; }
.sia-prof .pf-ach .side { display: flex; flex-direction: column; align-items: flex-end; gap: 3px; max-width: 108px; }
.sia-prof .pf-ach .side .sia-title { max-width: 108px; }
.sia-prof .pf-ach .side button { font-size: 12px; background: #fff; border: 2px solid #2a1a10; border-radius: 10px; padding: 1px 8px; box-shadow: 0 2px 0 #2a1a10; white-space: nowrap; }
.sia-prof .pf-ach .side button.on { background: #ffd34d; }
.sia-prof .pf-ach .side .pg { font-size: 12px; color: #8a6a4a; white-space: nowrap; }
.sia-prof .pf-coins { display: flex; align-items: center; justify-content: space-between; gap: 8px; background: #fff; border: 3px solid #2a1a10;
  border-radius: 16px; padding: 6px 12px; margin-bottom: 4px; box-shadow: 0 3px 0 #2a1a10; }
.sia-prof .pf-coins b { font-weight: normal; font-size: 20px; color: #f0a500; }
.sia-prof .pf-coins small { color: #8a6a4a; font-size: 12px; text-align: right; }
.sia-prof .pf-items { display: grid; grid-template-columns: repeat(auto-fill, minmax(128px, 1fr)); gap: 6px; }
.sia-prof .pf-item { display: flex; flex-direction: column; gap: 4px; min-width: 0; background: #fff; border: 2px solid #e2d3b5; border-radius: 12px; padding: 6px; }
.sia-prof .pf-item.own { border-color: #2a1a10; }
.sia-prof .pf-item.on { border-color: #2a1a10; background: #fff4c2; box-shadow: inset 0 0 0 2px #ffd34d; }
.sia-prof .pf-item .pv { height: 44px; display: flex; align-items: center; justify-content: center; border-radius: 8px; border: 2px solid #e2d3b5;
  overflow: hidden; font-size: 13px; padding: 0 6px; min-width: 0; }
.sia-prof .pf-item .pv:not([class*='cos-']) { background: #fff8e8; }
.sia-prof .pf-item .pv .sia-nick-line { display: flex; min-width: 0; max-width: 100%; }
.sia-prof .pf-item .pv .sia-nick { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.sia-prof .pf-item .pv.rowpv { justify-content: flex-start; }
.sia-prof .pf-item .pv.rowpv.row-gold { background: #fff4c2; box-shadow: inset 4px 0 0 #ffd34d; }
.sia-prof .pf-item .pv.rowpv.row-sky { background: rgba(159, 214, 255, .35); box-shadow: inset 4px 0 0 #4aa8ff; }
.sia-prof .pf-item .pv.rowpv.row-twinkle { box-shadow: inset 4px 0 0 #ff4d6d; animation: sia-twinkle 1.6s ease-in-out infinite; }
.sia-prof .pf-item b { font-weight: normal; font-size: 14px; overflow-wrap: anywhere; }
.sia-prof .pf-item small { font-size: 11px; color: #8a6a4a; overflow-wrap: anywhere; word-break: keep-all; flex: 1; }
.sia-prof .pf-item button { font-size: 13px; background: #fff; border: 2px solid #2a1a10; border-radius: 10px; padding: 3px 4px; box-shadow: 0 2px 0 #2a1a10; }
.sia-prof .pf-item button.buy { background: linear-gradient(#ffe066, #f0a500); }
.sia-prof .pf-item button:disabled { opacity: .5; cursor: default; }
.sia-prof .pf-pick { display: grid; grid-template-columns: repeat(auto-fill, minmax(64px, 1fr)); gap: 6px; }
.sia-prof .pf-pick button { position: relative; background: #fff; border: 3px solid #e2d3b5; border-radius: 16px; padding: 4px; aspect-ratio: 1; }
.sia-prof .pf-pick button.sel { border-color: #2a1a10; background: #fff4c2; box-shadow: inset 0 0 0 3px #ffd34d; }
.sia-prof .pf-pick button:disabled { opacity: .45; cursor: default; }
.sia-prof .pf-pick img { width: 100%; height: 100%; object-fit: contain; border-radius: 50%; }
.sia-prof .pf-pick i { position: absolute; right: 2px; bottom: 0; font-style: normal; font-size: 14px; }
.sia-prof .pf-hint { min-height: 18px; margin: 6px 0 0; text-align: center; font-size: 13px; color: #8a6a4a; }
.sia-prof .pf-hint.bad { color: #ff4d6d; }
.sia-prof .pf-hint:empty { display: none; }
/* 랭킹 줄: 칭호 배지는 이름 위 한 줄 (긴 칭호 · 긴 닉네임도 줄 폭 안에서 … 로 줄인다) */
.sia-rank td.nm.sia-deco { word-break: normal; overflow-wrap: anywhere; }
.sia-rank td.nm .sia-title-line { display: block; max-width: 100%; min-width: 0; line-height: 1; margin-bottom: 2px; }
.sia-rank td.nm .sia-title { max-width: 100%; font-size: 11px; }
.sia-rank td.nm .sia-nick-line { display: inline; }
.sia-rank td.nm.sia-link { cursor: pointer; }
.sia-rank td.nm.sia-link > .sia-nick-line .sia-nick { text-decoration: underline dotted #e2d3b5; text-underline-offset: 3px; }
/* 로비 닉네임 알약: 칭호 한 줄 + 닉네임 한 줄 (넘치면 … ) */
#me.sia-me { display: inline-flex; flex-direction: column; align-items: flex-start; justify-content: center; gap: 1px; flex: 0 1 auto;
  min-width: 0; max-width: min(48vw, 260px); line-height: 1.15; padding: 4px 10px; text-align: left; }
#me.sia-me::after { content: none; }
/* 닉네임 알약이 있는 맨 위 줄: 로그아웃 단추는 줄바꿈 없이, 휴대폰 폭에서는 알약을 둘째 줄로 내려 칭호 · 닉네임이 잘리지 않게 */
.sia-top .btn.small { flex: 0 0 auto; white-space: nowrap; }
@media (max-width: 480px) {
  .sia-top { flex-wrap: wrap; row-gap: 6px; }
  .sia-top #me.sia-me { order: 3; max-width: 100%; flex-direction: row; align-items: center; gap: 6px; padding: 4px 12px; }
  .sia-top #me.sia-me .sia-title { flex: 0 1 auto; min-width: 0; }
  .sia-top #me.sia-me .sia-nick-line { flex: 0 1 auto; }
}
#me.sia-me .sia-title { font-size: 11px; max-width: 100%; }
#me.sia-me .sia-nick-line { display: flex; align-items: baseline; max-width: 100%; min-width: 0; }
#me.sia-me .sia-nick { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
/* 업적 달성 알림 */
.sia-ach-toast { position: fixed; left: 50%; top: calc(12px + env(safe-area-inset-top, 0px)); z-index: 1200; translate: -50% 0;
  width: max-content; max-width: calc(100% - 24px); display: flex; align-items: center; gap: 10px; cursor: pointer;
  background: #fff4c2; color: #2a1a10; border: 3px solid #2a1a10; border-radius: 16px; padding: 8px 14px; box-shadow: 0 4px 0 #2a1a10;
  font-family: 'Jua', 'Apple SD Gothic Neo', 'Malgun Gothic', system-ui, sans-serif; animation: sia-ach-pop .35s ease-out; }
.sia-ach-toast .ae { font-size: 30px; line-height: 1; }
.sia-ach-toast .tx { min-width: 0; }
.sia-ach-toast b { display: block; font-weight: normal; font-size: 13px; color: #ff4d6d; }
.sia-ach-toast span.nm { display: block; font-size: 17px; overflow-wrap: anywhere; word-break: keep-all; }
.sia-ach-toast small { display: block; font-size: 12px; color: #8a6a4a; }
@keyframes sia-ach-pop { from { transform: translateY(-12px) scale(.94); opacity: 0; } to { transform: none; opacity: 1; } }
@media (prefers-reduced-motion: reduce) { .sia-ach-toast { animation: none; } .sia-prof .pf-item .pv.rowpv.row-twinkle { animation: none; } }
/* 좁은 휴대폰(360px 등): 캐릭터 칸을 줄이고 닉네임 글자를 줄여 8자 닉네임 + 장식이 한 줄에 다 보이게 */
@media (max-width: 400px) { .sia-prof { padding: 12px; } .sia-prof .pf-head { gap: 8px; padding: 10px; } .sia-prof .pf-char { width: 64px; height: 80px; } .sia-prof .pf-name { font-size: 18px; padding: 2px 8px; } }
@media (max-height: 520px) { .sia-prof { padding: 10px; border-radius: 22px; } .sia-prof .pf-char { width: 60px; height: 68px; } .sia-prof .pf-name { font-size: 20px; } }
`;
function ensureStyle() {
  ensureCosmeticStyle();
  if (document.getElementById(STYLE_ID)) return;
  const st = document.createElement('style');
  st.id = STYLE_ID;
  st.textContent = CSS;
  document.head.append(st);
}

/** 대표 캐릭터를 아직 고르지 않은 사람: 사용자 id 로 정한 십이지 하나 (늘 같은 캐릭터) */
function defaultCharacter(id) {
  let h = 0;
  for (const c of String(id ?? '')) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return ALL_CHARACTER_IDS[h % 12];
}
const el = (tag, cls, text) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
};

// ---------- 랭킹 줄 ----------
/**
 * 랭킹 창의 표를 지켜보다가 줄이 새로 그려지면 칭호 · 꾸미기를 붙인다. 이름(td.nm)을 누르면 그 사람 프로필.
 * 줄의 사용자는 tr[data-uid] (없으면 이름 칸 글자 = 닉네임으로 찾는다). 지우는 함수를 돌려준다.
 */
export function watchRankRows(table, meId = null) {
  if (!table || typeof MutationObserver === 'undefined') return () => {};
  ensureStyle();
  let seq = 0;
  const run = async () => {
    const my = ++seq;
    const rows = [...table.querySelectorAll('tr')].filter((tr) => !tr.dataset.deco && tr.querySelector('td.nm'));
    if (!rows.length) return;
    const ids = [];
    const names = [];
    const who = rows.map((tr) => {
      const uid = tr.dataset.uid ?? '';
      const cell = /** @type {HTMLElement} */ (tr.querySelector('td.nm'));
      const text = cell.firstChild && cell.firstChild.nodeType === 3 ? String(cell.firstChild.nodeValue ?? '').trim() : '';
      if (UUID_RE.test(uid)) ids.push(uid);
      else if (!uid && text) names.push(text); // data-uid 가 비지 않았는데 uuid 가 아니면(예전 시아탱크 기록) 찾지 않는다
      return { tr, cell, uid: UUID_RE.test(uid) ? uid : '', text };
    });
    const ok = await loadPublicProfiles(ids, names);
    // 못 받았으면 줄에 표시를 남기지 않는다 (다음에 표가 바뀔 때 다시 붙인다)
    if (my !== seq || !ok) return;
    for (const w of who) {
      if (!w.tr.isConnected || w.tr.dataset.deco) continue;
      w.tr.dataset.deco = '1';
      const p = w.uid ? publicProfile(w.uid) : !w.tr.dataset.uid ? publicProfile(null, w.text) : null;
      if (!p) continue;
      decorateCell(w.cell, w.tr, p, meId);
    }
  };
  const mo = new MutationObserver(() => void run());
  mo.observe(table, { childList: true, subtree: true });
  void run();
  return () => mo.disconnect();
}
function decorateCell(cell, tr, p, meId) {
  const first = cell.firstChild;
  if (!first || first.nodeType !== 3) return;
  const { name, badge } = nameParts(String(first.nodeValue ?? '').trim() || p.nickname, p.style, titleOf(p.title));
  cell.replaceChild(name, first);
  if (badge) {
    const line = el('span', 'sia-title-line');
    line.append(badge);
    cell.insertBefore(line, name);
  }
  cell.classList.add('sia-deco', 'sia-link');
  const row = equipped(p.style, 'row');
  if (row) tr.classList.add(row);
  cell.setAttribute('role', 'button');
  cell.tabIndex = 0;
  cell.setAttribute('aria-label', `${p.nickname} 프로필 보기`);
  const open = (e) => { e.stopPropagation(); openProfile(p.id, { meId }); };
  cell.addEventListener('click', open);
  cell.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open(e); } });
}

// ---------- 로비 ----------
let lobby = null;
/**
 * 로비 닉네임 알약에 칭호 · 꾸미기를 그리고, 업적을 확인해 새로 깬 것을 알린다. 알약을 누르면 내 프로필.
 *   user: getCurrentUser() 결과, pill: 알약 버튼, onEditNickname: 프로필의 '✏️ 닉네임' 단추가 부를 함수 (로비의 닉네임 바꾸기 창),
 *   after: 이것이 끝난 뒤에 업적을 센다 (로비의 출석 받기 — 오늘 출석이 적힌 뒤에 세야 출석 업적이 그날 바로 열린다)
 */
export function mountLobbyProfile({ user, pill, onEditNickname, after = null }) {
  unmountLobbyProfile();
  if (!user || !pill) return;
  ensureStyle();
  const me = { user, pill, onEditNickname, alive: true, onClick: null, listener: null };
  lobby = me;
  const paint = () => {
    if (!me.alive) return;
    const p = publicProfile(user.userId);
    const { name, badge } = nameParts(user.nickname, p?.style, titleOf(p?.title), { suffix: '님' });
    pill.classList.add('sia-me', 'sia-on-dark');
    pill.parentElement?.classList.add('sia-top');
    pill.replaceChildren(...(badge ? [badge, name] : [name]));
    pill.title = '내 프로필';
    pill.setAttribute('aria-label', `내 프로필 (${user.nickname}님)`);
  };
  const refresh = async () => {
    await loadPublicProfiles([user.userId]);
    paint();
    const lobbyStyle = await myLobbyStyle();
    if (me.alive) applyLobbyStyle(lobbyStyle);
  };
  me.listener = () => void refresh();
  changeListeners.add(me.listener);
  me.onClick = (e) => { e.preventDefault(); e.stopImmediatePropagation(); openProfile(user.userId, { meId: user.userId, onEditNickname }); };
  pill.addEventListener('click', me.onClick, true);
  paint();
  void refresh();
  checkLobbyAchievements(me, after);
}
/** 업적 확인: 새로 깬 것은 하나씩 알림 (누르면 내 프로필의 업적 칸). after 가 끝난 뒤에 (출석 코인 등이 들어간 뒤) */
function checkLobbyAchievements(me, after) {
  const { user, onEditNickname } = me;
  void Promise.resolve(after).catch(() => {}).then(() => (me.alive ? checkAchievements() : null)).then((r) => {
    if (!r) return;
    if (!me.alive || !r.fresh.length) return;
    showAchievementToasts(r.fresh, () => openProfile(user.userId, { meId: user.userId, onEditNickname, tab: 'ach' }));
  }).catch(() => {});
}
/** 로비가 bfcache 에서 다시 보일 때: 그 사이 게임에서 깬 업적을 다시 확인한다 (after = 지갑 다시 읽기) */
export function recheckLobbyAchievements(after = null) {
  if (lobby?.alive) checkLobbyAchievements(lobby, after);
}
/** 로그아웃 등: 로비 알약 · 배경 무늬 · 알림을 거둔다 */
export function unmountLobbyProfile() {
  if (!lobby) return;
  lobby.alive = false;
  if (lobby.listener) changeListeners.delete(lobby.listener);
  if (lobby.onClick) lobby.pill.removeEventListener('click', lobby.onClick, true);
  lobby.pill.classList.remove('sia-me', 'sia-on-dark');
  lobby.pill.parentElement?.classList.remove('sia-top');
  lobby = null;
  applyLobbyStyle(null);
  toastQueue = [];
  toastOn = false;
  document.querySelector('.sia-ach-toast')?.remove();
}
/** 내 로비 배경 무늬는 공개 프로필에 실리지 않는다 → 상점 상태에서 */
async function myLobbyStyle() {
  try {
    return (await loadShop()).equip;
  } catch {
    return null;
  }
}

let toastQueue = [];
let toastOn = false;
function showAchievementToasts(ids, onOpen) {
  ensureStyle();
  // 한꺼번에 많이 깼으면(오랜만에 들어온 사람) 알림 하나로 묶는다
  toastQueue.push(...(ids.length > 3 ? [ids] : ids));
  if (toastOn) return;
  const next = () => {
    const id = toastQueue.shift();
    if (!id) { toastOn = false; return; }
    toastOn = true;
    const many = Array.isArray(id);
    const a = ACHIEVEMENTS[many ? id[0] : id];
    const t = el('div', 'sia-ach-toast');
    t.setAttribute('role', 'status');
    const tx = el('span', 'tx');
    tx.append(el('b', '', '🏅 업적 달성!'), el('span', 'nm', many ? `업적 ${id.length}개를 깼어요` : a.name),
      el('small', '', many ? `칭호 ${id.length}개를 얻었어요 · 눌러서 보기` : `칭호 「${a.title}」을 얻었어요 · 눌러서 보기`));
    t.append(el('span', 'ae', many ? '🏅' : a.emoji), tx);
    t.addEventListener('click', () => { t.remove(); toastQueue = []; toastOn = false; onOpen(); });
    document.body.append(t);
    window.setTimeout(() => {
      if (!t.isConnected) return; // 눌렀거나 로그아웃으로 거둔 알림
      t.remove();
      next();
    }, 3200);
  };
  next();
}

// ---------- 프로필 창 ----------
/** 지금 열린 프로필 창의 닫기 (새 창을 열 때 먼저 불러 body overflow · Esc 처리기를 되돌린다) */
/** @type {null | (() => void)} */
let closeOpenProfile = null;
/**
 * 프로필 창 열기.
 *   userId: 볼 사람, opts.meId: 내 id (같으면 칭호 고르기 · 꾸미기 · 캐릭터 바꾸기),
 *   opts.onEditNickname: 내 프로필의 '✏️ 닉네임' 단추 (없으면 단추를 숨긴다), opts.tab: 'rec' | 'ach' | 'shop'
 */
export function openProfile(userId, { meId = null, onEditNickname = null, tab = 'rec' } = {}) {
  if (!UUID_RE.test(String(userId ?? ''))) return;
  ensureStyle();
  closeOpenProfile?.();
  document.querySelector('.sia-prof-dim')?.remove();
  const dim = el('div', 'sia-prof-dim');
  const box = el('div', 'sia-prof');
  box.setAttribute('role', 'dialog');
  box.setAttribute('aria-modal', 'true');
  box.setAttribute('aria-label', '프로필');
  const head = el('div', 'pf-head');
  // 머리 아래 한 줄: 남의 프로필에서 차단 · 신고 단추의 안내 (비어 있으면 자리도 없다)
  const headHint = el('p', 'pf-hint');
  headHint.setAttribute('role', 'status');
  const tabs = el('div', 'pf-tabs');
  const body = el('div', 'pf-body');
  const closeBtn = el('button', 'pf-close', '닫기');
  closeBtn.type = 'button';
  box.append(head, headHint, tabs, body, closeBtn);
  dim.append(box);
  document.body.append(dim);
  body.append(el('p', 'pf-msg', '불러오는 중…'));
  const prevOverflow = document.body.style.overflow;
  document.body.style.overflow = 'hidden';
  let closed = false;
  /** 남의 프로필의 '차단' 단추가 '한 번 더' 를 기다리는 시간 */
  let blockTimer = 0;
  const close = () => {
    if (closeOpenProfile === close) closeOpenProfile = null;
    if (closed) return; // 두 번 닫아도 overflow 를 덮어쓰지 않게
    closed = true;
    dim.remove();
    window.removeEventListener('keydown', onKey, true);
    window.clearTimeout(blockTimer);
    document.body.style.overflow = prevOverflow;
  };
  closeOpenProfile = close;
  // Esc 는 이 창만 닫는다 (뒤에 열린 랭킹 창은 그대로).
  // 이 창 위에 문의 · 신고 창이 떠 있으면([data-sia-modal] — shared/support.js) 그 창이 닫히게 양보한다
  const onKey = (e) => {
    if (e.key !== 'Escape' || document.querySelector('[data-sia-modal]')) return;
    e.stopImmediatePropagation();
    close();
  };
  window.addEventListener('keydown', onKey, true);
  closeBtn.addEventListener('click', close);
  dim.addEventListener('click', (e) => { if (e.target === dim) close(); });
  closeBtn.focus();

  const st = { prof: null, list: [], shop: null, open: null, tab, picking: false, hint: '', hintBad: false, blocked: false, blockArmed: false, blockArmedAt: 0, blockWait: false, blockBusy: false };
  const mine = () => !!st.prof?.me;

  // ----- 남의 프로필: 🚨 신고 · 🚫 차단 -----
  // shared/blocks.js · shared/support.js 는 남의 프로필을 열었을 때 · 단추를 눌렀을 때 받는다 (모든 게임의 랭킹 창이 이 파일을 받으므로 처음부터 싣지 않는다)
  /** @type {Promise<typeof import('./blocks.js')> | null} */
  let blocksMod = null;
  const loadBlocksMod = () => {
    if (!blocksMod) {
      blocksMod = import('./blocks.js');
      blocksMod.catch(() => { blocksMod = null; }); // 못 받았으면 다음에 다시
    }
    return blocksMod;
  };
  const sayHead = (text, bad = false) => { headHint.textContent = text; headHint.classList.toggle('bad', bad); };
  const disarmBlock = () => { window.clearTimeout(blockTimer); st.blockArmed = false; };
  /** 차단: 처음 누르면 무엇이 가려지는지 알려 주고, 한 번 더 누르면 차단한다. 풀기는 한 번에 */
  async function toggleBlock() {
    const p = st.prof;
    if (!p || p.me || st.blockBusy || st.blockWait) return;
    let m;
    // 차단 모듈을 받는 동안의 두 번째 누름은 버린다: 둘 다 기다렸다가 차례로 이어지면 첫 누름이 '안내', 둘째가 '확인' 이 되어 안내 없이 차단된다
    st.blockWait = true;
    try {
      m = await loadBlocksMod();
    } catch {
      return sayHead('잠시 후 다시 눌러 주세요', true);
    } finally {
      st.blockWait = false;
    }
    if (closed) return;
    // 안내가 뜨자마자 이어진 누름(두 번 두드리기)도 확인으로 치지 않는다 — 안내를 볼 틈은 있어야 한다
    if (st.blockArmed && Date.now() - st.blockArmedAt < BLOCK_CONFIRM_MS) return;
    if (!st.blocked && !st.blockArmed) {
      st.blockArmed = true;
      st.blockArmedAt = Date.now();
      blockTimer = window.setTimeout(() => { disarmBlock(); if (dim.isConnected) { sayHead(''); paintHead(); } }, 8000);
      sayHead(`차단하면 ${m.BLOCK_HIDES}에서 이 사람이 보이지 않고, ${m.BLOCK_STOPS}. 한 번 더 누르면 차단해요`);
      return paintHead();
    }
    disarmBlock();
    st.blockBusy = true;
    paintHead();
    try {
      if (st.blocked) {
        await m.unblockUser(p.id);
        st.blocked = false;
        sayHead('차단을 풀었어요');
      } else {
        await m.blockUser(p.id);
        st.blocked = true;
        sayHead('차단했어요 (로비의 🚫 차단 목록에서도 풀 수 있어요)');
      }
    } catch (e) {
      sayHead(e instanceof Error && e.message ? e.message : '잠시 후 다시 시도해 주세요', true);
    }
    st.blockBusy = false;
    if (dim.isConnected) paintHead();
  }
  function openReport() {
    const p = st.prof;
    if (!p || p.me) return;
    import('./support.js').then((m) => m.openSupport({ kind: 'report', target: { id: p.id, name: p.nickname } }),
      () => sayHead('신고 창을 불러오지 못했어요. 잠시 후 다시 눌러 주세요', true));
  }

  const load = async () => {
    const { data, error } = await supabase.rpc('get_profile', { p_user: userId });
    if (error || !data) throw new Error('profile');
    st.prof = data;
    // 남의 프로필이면 이미 차단한 사람인지 알아 둔다 ('차단 풀기' 로 보이게). 못 읽으면 '차단' 그대로 — 눌러도 서버가 같은 결과를 준다
    if (!data.me) {
      void loadBlocksMod().then(async (m) => {
        await m.loadBlocks();
        if (!dim.isConnected || st.blockBusy || st.blocked || !m.isBlocked(data.id)) return;
        // 목록을 읽기 전에 '차단' 을 한 번 눌러 둔 채였다면 그 물음은 거둔다 ('한 번 더' 가 차단 풀기로 바뀌지 않게)
        if (st.blockArmed) { disarmBlock(); sayHead(''); }
        st.blocked = true;
        paintHead();
      }, () => {});
    }
    st.list = Array.isArray(data.list) ? data.list.filter((a) => ACHIEVEMENTS[a.id]) : [];
    /** @type {Promise<unknown>[]} */
    const jobs = [loadGameOpen().then((m) => (st.open = m)).catch(() => (st.open = Object.fromEntries(GAMES.map((g) => [g.id, g.open]))))];
    if (data.me) {
      jobs.push(loadShop().then((s) => (st.shop = s)).catch(() => {}));
    }
    await Promise.all(jobs);
  };
  const gameShown = (id) => !id || !!st.open?.[id];

  function paintHead() {
    const p = st.prof;
    head.className = 'pf-head' + (equipped(p.style, 'card') ? ` cos-${equipped(p.style, 'card')}` : '');
    const ch = el('div', 'pf-char');
    const img = el('img');
    img.alt = '';
    img.src = fullUrl(p.character || defaultCharacter(p.id));
    ch.append(img);
    const id = el('div', 'pf-id');
    const { name, badge } = nameParts(p.nickname, p.style, titleOf(p.title));
    const nm = el('div', 'pf-name');
    nm.append(name);
    if (badge) id.append(badge);
    id.append(nm);
    const earned = (p.earned ?? []).filter((a) => ACHIEVEMENTS[a.id]).length;
    id.append(el('span', 'pf-sub', `🥇 1등 ${fmt(p.firsts)}개 · 🏅 업적 ${earned}개`));
    if (p.me) {
      const acts = el('div', 'pf-acts');
      if (onEditNickname) {
        const b = el('button', '', '✏️ 닉네임');
        b.type = 'button';
        b.addEventListener('click', () => { close(); onEditNickname(); });
        acts.append(b);
      }
      const c = el('button', '', st.picking ? '↩ 돌아가기' : '🐾 캐릭터');
      c.type = 'button';
      c.addEventListener('click', () => { st.picking = !st.picking; paint(); });
      acts.append(c);
      id.append(acts);
    } else {
      // 남의 프로필: 운영자에게 신고 · 내 화면에서 가리기
      const acts = el('div', 'pf-acts');
      const rep = el('button', 'pf-safe', '🚨 신고');
      rep.type = 'button';
      rep.dataset.act = 'report';
      rep.addEventListener('click', openReport);
      const blk = el('button', 'pf-safe', st.blockArmed ? '한 번 더' : st.blocked ? '차단 풀기' : '🚫 차단');
      blk.type = 'button';
      blk.dataset.act = 'block';
      if (st.blockBusy) blk.setAttribute('aria-busy', 'true'); // 기다리는 동안 또 눌러도 toggleBlock 이 무시한다 (초점을 잃지 않게 disabled 는 쓰지 않는다)
      blk.addEventListener('click', () => void toggleBlock());
      acts.append(rep, blk);
      id.append(acts);
    }
    // 다시 그려도 누르던 단추에 초점이 남게 ('한 번 더' 를 키보드로도 누를 수 있게)
    const focused = /** @type {HTMLElement | null} */ (head.contains(document.activeElement) ? document.activeElement : null)?.dataset.act;
    head.replaceChildren(ch, id);
    if (focused) /** @type {HTMLElement | null} */ (head.querySelector(`[data-act="${focused}"]`))?.focus();
  }
  function paintTabs() {
    const list = [['rec', '📊 기록'], ['ach', '🏅 업적'], ...(mine() ? [['shop', '🎨 꾸미기']] : [])];
    if (!list.some(([k]) => k === st.tab)) st.tab = 'rec';
    tabs.replaceChildren(...list.map(([k, label]) => {
      const b = el('button', k === st.tab && !st.picking ? 'sel' : '', label);
      b.type = 'button';
      b.addEventListener('click', () => { st.tab = k; st.picking = false; st.hint = ''; paint(); body.scrollTop = 0; });
      return b;
    }));
  }
  function hintEl() {
    const h = el('p', 'pf-hint' + (st.hintBad ? ' bad' : ''), st.hint);
    h.setAttribute('role', 'status');
    return h;
  }
  const say = (text, bad = false) => { st.hint = text; st.hintBad = bad; };

  function paintRecords() {
    const p = st.prof;
    const s = p.stats ?? {};
    const tiles = el('div', 'pf-tiles');
    const tile = (label, value) => { const t = el('div', 'pf-tile'); t.append(el('small', '', label), el('b', '', value)); return t; };
    if (p.me) {
      tiles.append(tile('🌟 해피코인', st.shop ? fmt(st.shop.siaCoins) : '-'), tile('📅 출석', `${fmt(s.days)}일`), tile('🎮 끝낸 판', fmt(s.plays)), tile('🥇 1등', `${fmt(p.firsts)}개`));
    } else {
      tiles.append(tile('🥇 1등', `${fmt(p.firsts)}개`), tile('🏅 업적', `${(p.earned ?? []).filter((a) => ACHIEVEMENTS[a.id]).length}개`));
    }
    // 주간리그 우승 수 (퍼즐 주간리그 + 예전 카지노 주간리그 — 게임 하나의 기록이 아니다)
    if (Number(s.league_wins) > 0) tiles.append(tile('🏅 주간리그 우승', `${fmt(s.league_wins)}번`));
    const ul = el('ul', 'pf-games');
    for (const g of GAMES) {
      const chips = RECORDS.filter((r) => r.game === g.id && Number(s[r.key]) > 0).map((r) => [r.label, r.fmt(Number(s[r.key]))]);
      if (p.me && Number(s['plays_' + g.id]) > 0) chips.push(['🎮 판 수', fmt(s['plays_' + g.id])]);
      if (!chips.length || (!gameShown(g.id) && !p.me)) continue;
      const li = el('li', 'pf-game');
      li.append(el('b', '', g.name));
      const box2 = el('span', 'pf-chips');
      for (const [label, v] of chips) {
        const c = el('span', 'pf-chip', `${label} `);
        c.append(el('em', '', v));
        box2.append(c);
      }
      li.append(box2);
      ul.append(li);
    }
    const h = el('h4', '', '🎮 게임별 기록');
    body.replaceChildren(tiles, h, ul.childElementCount ? ul : el('p', 'pf-msg', '아직 기록이 없어요'));
  }

  function paintAchievements() {
    const p = st.prof;
    const earnedAt = new Map((p.earned ?? []).map((a) => [a.id, a.at]));
    const parts = [];
    if (p.me) {
      const now = el('div', 'pf-now');
      now.append('지금 칭호');
      const t = titleOf(p.title);
      if (t) {
        const { badge } = nameParts('', p.style, t);
        now.append(badge);
        const off = el('button', 'pf-small', '떼기');
        off.type = 'button';
        off.addEventListener('click', () => void pickTitle(null));
        now.append(off);
      } else now.append(el('span', '', '없음 · 깬 업적에서 골라 달아요'));
      parts.push(now, hintEl());
    }
    // 내 것: 서버 목록(진행도) · 남의 것: 깬 업적만
    const rows = p.me && st.list.length
      ? st.list.map((a) => ({ id: a.id, game: a.game, have: Number(a.have) || 0, need: Number(a.need) || 1, done: earnedAt.has(a.id) || !!a.at }))
      : [...earnedAt.keys()].filter((id) => ACHIEVEMENTS[id]).map((id) => ({ id, game: null, have: 1, need: 1, done: true }));
    const groups = new Map();
    for (const r of rows) {
      if (!r.done && !gameShown(r.game)) continue; // 닫힌 게임은 깬 것만
      const key = r.game ?? '';
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(r);
    }
    const order = ['', ...GAMES.map((g) => g.id)];
    const done = rows.filter((r) => r.done).length;
    parts.push(el('h4', '', p.me ? `🏅 업적 ${done} / ${rows.filter((r) => r.done || gameShown(r.game)).length}` : `🏅 깬 업적 ${done}개`));
    if (!rows.length) parts.push(el('p', 'pf-msg', '아직 깬 업적이 없어요'));
    for (const key of [...groups.keys()].sort((a, b) => order.indexOf(a) - order.indexOf(b))) {
      if (p.me) parts.push(el('h4', '', key ? (GAMES.find((g) => g.id === key)?.name ?? key) : '🌍 사이트'));
      const ul = el('ul', 'pf-achs');
      for (const r of groups.get(key)) {
        const a = ACHIEVEMENTS[r.id];
        const li = el('li', 'pf-ach ' + (r.done ? 'done' : 'todo'));
        const tx = el('span', 'at');
        tx.append(el('b', '', a.name), el('small', '', a.desc));
        if (p.me && !r.done) {
          const bar = el('span', 'bar');
          const fill = el('i');
          fill.style.width = `${Math.max(0, Math.min(100, Math.round((r.have / r.need) * 100)))}%`;
          bar.append(fill);
          tx.append(bar);
        }
        const side = el('span', 'side');
        if (r.done) {
          const { badge } = nameParts('', p.style, a.title);
          side.append(badge);
          if (p.me) {
            const on = p.title === r.id;
            const b = el('button', on ? 'on' : '', on ? '달고 있음' : '달기');
            b.type = 'button';
            b.disabled = on;
            b.addEventListener('click', () => void pickTitle(r.id));
            side.append(b);
          }
        } else {
          side.append(el('span', 'pg', `${fmt(r.have)} / ${fmt(r.need)}`));
          side.append(el('span', 'pg', `🔒 「${a.title}」`));
        }
        li.append(el('span', 'ae', a.emoji), tx, side);
        ul.append(li);
      }
      parts.push(ul);
    }
    body.replaceChildren(...parts);
  }
  async function pickTitle(id) {
    try {
      const t = await setTitle(id);
      st.prof.title = t ?? null;
      say(t ? `칭호 「${titleOf(t)}」을 달았어요` : '칭호를 뗐어요');
      changed(userId);
    } catch {
      say('바꾸지 못했어요. 잠시 후 다시 시도해 주세요', true);
    }
    if (dim.isConnected) paint();
  }

  /** 두 번 눌러야 사는 단추 (잘못 눌러 코인을 쓰지 않게) */
  let armed = { id: '', timer: 0 };
  function paintShop() {
    const s = st.shop;
    if (!s) { body.replaceChildren(el('p', 'pf-msg bad', '상점을 불러오지 못했어요')); return; }
    const p = st.prof;
    const coins = el('div', 'pf-coins');
    const left = el('span', '', '🌟 ');
    left.append(el('b', '', fmt(s.siaCoins)));
    coins.append(left, el('small', '', '해피코인으로 사는 꾸미기 · 사면 바로 달아요'));
    const parts = [coins, hintEl()];
    for (const slot of SLOTS) {
      parts.push(el('h4', '', `${slot.icon} ${slot.name}`));
      const grid = el('div', 'pf-items');
      for (const [id, c] of Object.entries(COSMETICS)) {
        if (c.slot !== slot.id) continue;
        const price = Number(s.prices[id]) || 0;
        const own = s.owned.includes(id);
        const on = s.equip[slot.id] === id;
        const card = el('div', 'pf-item' + (own ? ' own' : '') + (on ? ' on' : ''));
        card.append(preview(id, c, p), el('b', '', c.name), el('small', '', c.desc));
        const b = el('button');
        b.type = 'button';
        if (on) {
          b.textContent = '떼기';
          b.addEventListener('click', () => void wear(slot.id, null));
        } else if (own) {
          b.textContent = '달기';
          b.addEventListener('click', () => void wear(slot.id, id));
        } else {
          b.className = 'buy';
          const poor = s.siaCoins < price;
          b.textContent = armed.id === id ? `정말 살까요? (🌟${price})` : poor ? `🌟 ${price} · 코인 부족` : `🌟 ${price} 사기`;
          b.disabled = poor;
          b.addEventListener('click', () => {
            if (armed.id !== id) {
              clearTimeout(armed.timer);
              armed = { id, timer: window.setTimeout(() => { armed = { id: '', timer: 0 }; if (dim.isConnected && st.tab === 'shop') paint(); }, 3500) };
              paint();
              return;
            }
            clearTimeout(armed.timer);
            armed = { id: '', timer: 0 };
            void buy(id);
          });
        }
        card.append(b);
        grid.append(card);
      }
      parts.push(grid);
    }
    body.replaceChildren(...parts);
  }
  function preview(id, c, p) {
    const pv = el('div', 'pv');
    if (c.slot === 'name' || c.slot === 'emoji') {
      // 그 꾸미기만 단 모습 (닉네임 색 미리보기에 장식을 같이 그리면 좁은 칸에서 닉네임이 잘린다)
      const style = { [c.slot]: id };
      pv.append(nameParts(p.nickname, style, '').name);
    } else if (c.slot === 'badge') {
      pv.append(nameParts('', { badge: id }, titleOf(p.title) || '칭호').badge);
    } else if (c.slot === 'row') {
      pv.classList.add('rowpv', id);
      pv.append(el('span', '', '1  '), nameParts(p.nickname, { name: equipped(p.style, 'name') }, '').name);
    } else if (c.slot === 'card') {
      pv.classList.add(`cos-${id}`);
    } else if (c.slot === 'lobby') {
      pv.classList.add('cos-swatch', `cos-${id}`);
    }
    return pv;
  }
  let busy = false;
  async function buy(id) {
    if (busy) return;
    busy = true;
    try {
      const r = await buyCosmetic(id);
      st.shop = r;
      if (r.ok) {
        st.prof.style = r.equip;
        say(`「${COSMETICS[id].name}」을 샀어요! 바로 달았어요`);
        changed(userId);
        // 로비 지갑의 해피코인 숫자도 맞춘다 (index.html 이 'sia:coins' 를 듣는다)
        window.dispatchEvent(new CustomEvent('sia:coins', { detail: { userId, siaCoins: r.siaCoins } }));
      } else say(r.reason === 'owned' ? '이미 가지고 있어요' : '해피코인이 모자라요', true);
    } catch {
      say('사지 못했어요. 잠시 후 다시 시도해 주세요', true);
    }
    busy = false;
    if (dim.isConnected) paint();
  }
  async function wear(slot, id) {
    if (busy) return;
    busy = true;
    try {
      const r = await equipCosmetic(slot, id);
      st.shop = { ...st.shop, ...r };
      st.prof.style = r.equip;
      say(id ? `「${COSMETICS[id].name}」을 달았어요` : '뗐어요');
      changed(userId);
    } catch {
      say('바꾸지 못했어요. 잠시 후 다시 시도해 주세요', true);
    }
    busy = false;
    if (dim.isConnected) paint();
  }

  function paintPicker() {
    const p = st.prof;
    const now = p.character || defaultCharacter(p.id);
    const grid = el('div', 'pf-pick');
    for (const id of ALL_CHARACTER_IDS) {
      const locked = id === 'cat' && !p.cat;
      const b = el('button', id === now ? 'sel' : '');
      b.type = 'button';
      b.disabled = locked;
      b.setAttribute('aria-label', id);
      const img = el('img');
      img.alt = '';
      img.src = faceUrl(id);
      b.append(img);
      if (locked) b.append(el('i', '', '🔒'));
      b.addEventListener('click', async () => {
        try {
          p.character = await setProfileCharacter(id);
          say('대표 캐릭터를 바꿨어요');
          st.picking = false;
          changed(userId);
        } catch {
          say('바꾸지 못했어요', true);
        }
        if (dim.isConnected) paint();
      });
      grid.append(b);
    }
    body.replaceChildren(el('h4', '', '🐾 프로필에 보일 캐릭터'), grid, el('p', 'pf-hint', p.cat ? '' : '고양이는 아무 게임에서나 열면 고를 수 있어요'));
  }

  function paint() {
    if (!st.prof) return;
    paintHead();
    paintTabs();
    if (st.picking) paintPicker();
    else if (st.tab === 'ach') paintAchievements();
    else if (st.tab === 'shop') paintShop();
    else paintRecords();
  }
  load().then(paint).catch(() => {
    if (!dim.isConnected) return;
    body.replaceChildren(el('p', 'pf-msg bad', '프로필을 불러오지 못했어요'));
  });
  // 이름 · 칭호 글자는 brand.js 가 바꾸지 않게 (남의 닉네임) — 게임 이름(기록 칸 제목)은 내 닉네임 이름으로 바뀌어도 된다
  head.dataset.nobrand = '';
  return close;
}

/** 다른 모듈이 쓰는 이름 (meId 와 함께 프로필 열기) */
export { defaultCharacter };
